/**
 * Kinds of elements. An element's kind is its parent's kind and its own
 * names: its tag, and the ids, classes, attribute names and language that
 * rules mention. Most rules match all the elements of a kind or none, so
 * they are matched against the first and the rest take its answer.
 */
import type {Cascade, ParsedCSSRule} from "../cssom.ts";
import {type CompiledComplex, forEachCompound} from "../cssselectors.ts";
import {toASCIILowercase} from "../text.ts";
import {
	getAttributeList,
	getNamespace,
	getNodeType,
	HTML_NAMESPACE,
} from "../tree.ts";
import {getCandidateKey, getRuleFiling, getRuleIndex} from "./ruleindex.ts";

export class Kind {
	/** The kinds of the children of its elements, by their names. */
	children: Map<string, Kind> | null;

	/** The rules that could match it, in cascade order. Null until asked. */
	rules: ParsedCSSRule[] | null;

	/** 1 for a rule each element must be tested for. Null if none must. */
	tested: Uint8Array | null;

	/**
	 * By pseudo-element, true if a rule gives every element content, and
	 * otherwise the rules each element must be tested for.
	 */
	content: Map<string, true | ParsedCSSRule[]> | null;

	constructor() {
		this.children = null;
		this.rules = null;
		this.tested = null;
		this.content = null;
	}
}

/** The kinds of the document's own elements under one set of rules. */
export interface KindTable {
	/** Stands for the document. */
	root: Kind;

	/** The kinds of elements with children, each kept only if its parent's is. */
	kinds: WeakMap<Element, Kind>;
	size: number;

	/** The names rules mention, as the rule index writes its keys. */
	names: Record<string, true | undefined>;
	classKeys: WeakMap<ReadonlySet<string>, string>;

	/** The element last asked about, which is often asked about again. */
	last: Element | null;
	lastKind: Kind | null;
}

// A page can make each of its elements a kind, and a script can go on making
// more. Past this many the table starts over.
const MAX_KINDS = 20000;

const LANGUAGE = ":lang";

export function getKindTable(cascade: Cascade): KindTable {
	const index = getRuleIndex(cascade, false);
	return index.kinds ??= createKindTable(index.rules);
}

function createKindTable(rules: readonly ParsedCSSRule[]): KindTable {
	const names: KindTable["names"] = Object.create(null);
	for (let index = 0; index < rules.length; index++) {
		for (const complex of rules[index].selector) {
			addNames(names, complex);
		}
	}
	return {
		root: new Kind(),
		kinds: new WeakMap(),
		size: 0,
		names,
		classKeys: new WeakMap(),
		last: null,
		lastKind: null,
	};
}

function addNames(names: KindTable["names"], complex: CompiledComplex): void {
	forEachCompound(complex, ({ids, classes, attributes, pseudoClasses}) => {
		for (const id of ids) {
			names[`#${id}`] = true;
		}
		for (const name of classes) {
			names[`.${name}`] = true;
		}
		for (const name of attributes) {
			names[`[${name}]`] = true;
		}
		for (const {name} of pseudoClasses) {
			if (name === "link" || name === "any-link") {
				names["[href]"] = true;
			} else if (name === "lang") {
				names[LANGUAGE] = true;
			}
		}
	});
}

const ELEMENT_NODE = 1;
const DOCUMENT_NODE = 9;

/**
 * The kind of an element in the document's own tree, or null for one
 * elsewhere, or one that names alone don't describe.
 */
export function getKind(table: KindTable, element: Element): Kind | null {
	if (element === table.last) {
		return table.lastKind;
	}
	if (table.size >= MAX_KINDS) {
		table.root = new Kind();
		table.kinds = new WeakMap();
		table.size = 0;
	}
	const unknown: Element[] = [];
	let kind: Kind | undefined;
	let at = element;
	while ((kind = table.kinds.get(at)) === undefined) {
		unknown.push(at);
		const parent = at.parentNode;
		if (parent === null) {
			return null;
		}
		const type = getNodeType(parent);
		if (type === DOCUMENT_NODE) {
			kind = table.root;
			break;
		}
		if (type !== ELEMENT_NODE) {
			return null;
		}
		at = parent as Element;
	}
	for (let index = unknown.length - 1; index >= 0; index--) {
		const label = getLabel(table, unknown[index]);
		if (label === null) {
			return null;
		}
		const children: Map<string, Kind> = (kind.children ??= new Map());
		let child = children.get(label);
		if (child === undefined) {
			children.set(label, (child = new Kind()));
			table.size++;
		}
		kind = child;
		if (index > 0) {
			table.kinds.set(unknown[index], kind);
		}
	}
	table.last = element;
	table.lastKind = kind;
	return kind;
}

// The names an element adds to its parent's kind. Null if an attribute or the
// element itself has a namespace or capitals, which the label leaves out.
function getLabel(table: KindTable, element: Element): string | null {
	if (getNamespace(element) !== HTML_NAMESPACE) {
		return null;
	}
	let language = "";
	const attributes = getAttributeList(element);
	for (let index = 0; index < attributes.length; index++) {
		const {localName, namespace, value} = attributes[index];
		if (namespace !== null || toASCIILowercase(localName) !== localName) {
			return null;
		}
		if (localName === "lang" && table.names[LANGUAGE]) {
			language = ` ${LANGUAGE} ${value}`;
		}
	}
	return getCandidateKey(element, false, table.names, table.classKeys) +
		language;
}

/** Whether a changed attribute can change the kind of its element. */
export function isNamed(table: KindTable, attribute: string): boolean {
	return attribute === "class" ||
		attribute === "id" ||
		attribute === "lang" ||
		table.names[`[${toASCIILowercase(attribute)}]`] !== undefined;
}

/** Forgets the kinds of an element and of what is under it. */
export function forgetKinds(table: KindTable, element: Element): void {
	table.last = null;
	table.lastKind = null;
	if (!table.kinds.delete(element)) {
		return;
	}
	for (
		let child = element.firstElementChild;
		child !== null;
		child = child.nextElementSibling
	) {
		forgetKinds(table, child);
	}
}

/**
 * Whether the rule matches every element of a kind or none. The value of an
 * attribute is no part of a kind, but the lack of one is.
 */
export function isSettledByKind(
	complex: CompiledComplex,
	element: Element,
): boolean {
	const {valued} = getRuleFiling(complex);
	return valued !== null && (valued.length === 0 || !getAttributeList(element)
		.some(({localName}) => valued.includes(localName)));
}
