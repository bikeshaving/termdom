/**
 * The HTML Sanitizer API (HTML §8.6): the Sanitizer interface, and what its
 * rules say of each parsed node and attribute.
 */
import {
	GLOBAL_EVENT_HANDLERS,
	WINDOW_EVENT_HANDLERS,
} from "../../generated/htmlidl.ts";
import {
	_,
	declareSealedRoot,
	implementsInterface,
	type internals,
} from "../slots.ts";
import {
	COMMENT_NODE,
	ELEMENT_NODE,
	getNodeType,
	HTML_NAMESPACE,
	MATHML_NAMESPACE,
	SVG_NAMESPACE,
	XLINK_NAMESPACE,
} from "../tree.ts";
import {seal} from "../webidl.ts";

/** An element's or attribute's name, or a processing instruction's target. */
interface Name {
	key: string;
	name: string;
	namespace: string | null;
}

type Names = Map<string, Name>;

/** An element, with the attributes it alone allows or removes. */
interface ElementName extends Name {
	attributes: Names | null;
	removeAttributes: Names | null;
}

/** Names that are the only ones allowed, or the only ones removed. */
interface List<T extends Name = Name> {
	allow: boolean;
	names: Map<string, T>;
}

/** What a SanitizerConfig says, read and checked. */
interface Rules {
	elements: List<Name | ElementName>;

	/** The elements replaced with their children, null until one is named. */
	replaced: Names | null;
	attributes: List;
	processingInstructions: List;
	comments: boolean;
	dataAttributes: boolean;
	javascriptURLs: boolean;
}

/** lib.dom's, with the members HTML has added since. */
interface SanitizerConfig extends globalThis.SanitizerConfig {
	processingInstructions?: SanitizerPI[];
	removeProcessingInstructions?: SanitizerPI[];
	javascriptURLs?: boolean;
}

type SanitizerPI = string | {target: string};

/** The options of the methods that parse markup, safe and unsafe alike. */
export interface SetHTMLOptions {
	sanitizer?: globalThis.Sanitizer |
		SanitizerConfig |
		globalThis.SanitizerPresets;
}

// Each element HTML lets through by default, followed by the attributes it
// lets through on that element alone.
const DEFAULT_ELEMENTS: ReadonlyArray<[string, readonly string[]]> = [
	[
		HTML_NAMESPACE,
		[
			"a href hreflang type",
			"abbr",
			"address",
			"article",
			"aside",
			"b",
			"bdi",
			"bdo",
			"blockquote cite",
			"body",
			"br",
			"caption",
			"cite",
			"code",
			"col span",
			"colgroup span",
			"data value",
			"dd",
			"del cite datetime",
			"dfn",
			"div",
			"dl",
			"dt",
			"em",
			"figcaption",
			"figure",
			"footer",
			"h1",
			"h2",
			"h3",
			"h4",
			"h5",
			"h6",
			"head",
			"header",
			"hgroup",
			"hr",
			"html",
			"i",
			"ins cite datetime",
			"kbd",
			"li value",
			"main",
			"mark",
			"menu",
			"nav",
			"ol reversed start type",
			"p",
			"pre",
			"q",
			"rp",
			"rt",
			"ruby",
			"s",
			"samp",
			"search",
			"section",
			"small",
			"span",
			"strong",
			"sub",
			"sup",
			"table",
			"tbody",
			"td colspan headers rowspan",
			"tfoot",
			"th abbr colspan headers rowspan scope",
			"thead",
			"time datetime",
			"title",
			"tr",
			"u",
			"ul",
			"var",
			"wbr",
		],
	],
	[
		MATHML_NAMESPACE,
		[
			"a href hreflang type",
			"math",
			"merror",
			"mfrac",
			"mi",
			"mmultiscripts",
			"mn",
			"mo fence form largeop lspace maxsize minsize movablelimits rspace separator stretchy symmetric",
			"mover accent",
			"mpadded depth height lspace voffset width",
			"mphantom",
			"mprescripts",
			"mroot",
			"mrow",
			"ms",
			"mspace depth height width",
			"msqrt",
			"mstyle",
			"msub",
			"msubsup",
			"msup",
			"mtable",
			"mtd columnspan rowspan",
			"mtext",
			"mtr",
			"munder accentunder",
			"munderover accent accentunder",
			"semantics",
		],
	],
	[
		SVG_NAMESPACE,
		[
			"a href hreflang type",
			"circle cx cy pathLength r",
			"defs",
			"desc",
			"ellipse cx cy pathLength rx ry",
			"foreignObject height width x y",
			"g",
			"line pathLength x1 x2 y1 y2",
			"marker markerHeight markerUnits markerWidth orient preserveAspectRatio refX refY viewBox",
			"metadata",
			"path d pathLength",
			"polygon pathLength points",
			"polyline pathLength points",
			"rect height pathLength rx ry width x y",
			"svg height preserveAspectRatio viewBox width x y",
			"text dx dy lengthAdjust rotate textLength x y",
			"textPath lengthAdjust method path side spacing startOffset textLength",
			"title",
			"tspan dx dy lengthAdjust rotate textLength x y",
		],
	],
];

const DEFAULT_ATTRIBUTES =
	"dir lang title alignment-baseline baseline-shift clip-path clip-rule " +
	"color color-interpolation cursor direction display displaystyle " +
	"dominant-baseline fill fill-opacity fill-rule font-family font-size " +
	"font-size-adjust font-stretch font-style font-variant font-weight " +
	"letter-spacing marker-end marker-mid marker-start mathbackground " +
	"mathcolor mathsize opacity paint-order pointer-events scriptlevel " +
	"shape-rendering stop-color stop-opacity stroke stroke-dasharray " +
	"stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit " +
	"stroke-opacity stroke-width text-anchor text-decoration text-overflow " +
	"text-rendering transform transform-origin unicode-bidi vector-effect " +
	"visibility white-space word-spacing writing-mode";

// What removeUnsafe() removes, and a safe parse drops whatever its rules.
const UNSAFE_ELEMENTS: Names = new Map([
	...splitNames("base embed frame iframe object script", HTML_NAMESPACE),
	...splitNames("script use", SVG_NAMESPACE),
]);
const UNSAFE_ATTRIBUTES = splitNames(
	[...GLOBAL_EVENT_HANDLERS, ...WINDOW_EVENT_HANDLERS].join(" "),
	null,
);

const NON_REPLACEABLE_ELEMENTS: Names = new Map([
	...splitNames("html", HTML_NAMESPACE),
	...splitNames("svg", SVG_NAMESPACE),
	...splitNames("math", MATHML_NAMESPACE),
]);

// The elements each attribute navigates from, besides href on all of MathML.
const NAVIGATING_ELEMENTS: ReadonlyMap<string, Names> = new Map([
	[
		getKey("href", null),
		new Map([
			...splitNames("a area", HTML_NAMESPACE),
			...splitNames("a", SVG_NAMESPACE),
		]),
	],
	[getKey("href", XLINK_NAMESPACE), splitNames("a", SVG_NAMESPACE)],
	[getKey("action", null), splitNames("form", HTML_NAMESPACE)],
	[getKey("formaction", null), splitNames("button input", HTML_NAMESPACE)],
]);
const ANIMATING_ELEMENTS = splitNames(
	"animate animateTransform set",
	SVG_NAMESPACE,
);

function getKey(name: string, namespace: string | null): string {
	return `${name} ${namespace ?? ""}`;
}

function createName(name: string, namespace: string | null): Name {
	return {key: getKey(name, namespace), name, namespace};
}

function splitNames(names: string, namespace: string | null): Names {
	return new Map(
		names.split(" ").filter(Boolean)
			.map((name) => [getKey(name, namespace), createName(name, namespace)]),
	);
}

function filterNames(names: Names, keeps: (name: Name) => boolean): Names {
	return new Map([...names].filter(([_key, name]) => keeps(name)));
}

function haveCommonName(a: ReadonlyMap<string, Name>, b: Names): boolean {
	return [...b.keys()].some((key) => a.has(key));
}

function haveSameNames(a: Names | null, b: Names | null): boolean {
	return a === null || b === null
		? a === b
		: a.size === b.size && [...a.keys()].every((key) => b.has(key));
}

function isDataAttribute({name, namespace}: Name): boolean {
	return namespace === null && /^data-[^A-Z\0\t\n\f\r />=]+$/.test(name);
}

/** The elements that have attributes of their own. */
function listElementNames({elements}: Rules): ElementName[] {
	return elements.allow ? [...elements.names.values()] as ElementName[] : [];
}

/** Has `list` allow `name` or not, and returns whether that changed it. */
function setAllowed<T extends Name>(
	list: List<T>,
	name: T,
	allow: boolean,
): boolean {
	if (list.allow !== allow) {
		return list.names.delete(name.key);
	}
	if (list.names.has(name.key)) {
		return false;
	}
	list.names.set(name.key, name);
	return true;
}

function removeElement(rules: Rules, name: Name): boolean {
	const wasReplaced = rules.replaced?.delete(name.key) ?? false;
	return setAllowed(rules.elements, name, false) || wasReplaced;
}

function removeAttribute(rules: Rules, name: Name): boolean {
	let changed = setAllowed(rules.attributes, name, false);
	for (const element of listElementNames(rules)) {
		changed = element.attributes?.delete(name.key) || changed;
		element.removeAttributes?.delete(name.key);
	}
	return changed;
}

function createDefaultRules(): Rules {
	const elements: ElementName[] = DEFAULT_ELEMENTS.flatMap(
		([namespace, lines]) => lines.map((line) => {
			const [name] = line.split(" ", 1);
			return {
				...createName(name, namespace),
				attributes: splitNames(line.slice(name.length), null),
				removeAttributes: null,
			};
		}),
	);
	return {
		elements: {
			allow: true,
			names: new Map(elements.map((element) => [element.key, element])),
		},
		replaced: null,
		attributes: {allow: true, names: splitNames(DEFAULT_ATTRIBUTES, null)},
		processingInstructions: {allow: true, names: new Map()},
		comments: false,
		dataAttributes: false,
		javascriptURLs: false,
	};
}

// What the methods sanitize by when a page gives them no sanitizer. No
// script can reach it.
const DEFAULT_RULES = createDefaultRules();

// ---------------------------------------------------------------------------
// Reading a SanitizerConfig.

function check(valid: boolean, problem: string): void {
	if (!valid) {
		throw new TypeError(`The sanitizer configuration ${problem}`);
	}
}

function isObject(value: unknown): value is object {
	return (typeof value === "object" && value !== null) ||
		typeof value === "function";
}

/** Reads a string, or the member of a dictionary that stands for it. */
function readName(
	value: unknown,
	namespace: string | null,
	member: "name" | "target" = "name",
): Name {
	if (value != null && !isObject(value)) {
		return createName(String(value), namespace);
	}
	const dictionary = (value ?? {}) as Record<string, unknown>;
	const name = dictionary[member];
	const given = member === "name" ? dictionary.namespace : undefined;
	check(name !== undefined, `has an entry with no ${member}`);
	return createName(
		String(name),
		given === undefined
			? namespace
			: given === null ? null : String(given) || null,
	);
}

function readElementName(value: unknown): Name {
	return readName(value, HTML_NAMESPACE);
}

function readAttributeName(value: unknown): Name {
	return readName(value, null);
}

function readTarget(value: unknown): Name {
	return readName(value, null, "target");
}

function readNames<T extends Name>(
	value: unknown,
	read: (value: unknown) => T,
	allowsRepeats = false,
): Map<string, T> {
	if (value === undefined) {
		return new Map();
	}
	check(isObject(value), "has a list that is not a sequence");
	const names = [...(value as Iterable<unknown>)].map(read);
	const byKey = new Map(names.map((name) => [name.key, name]));
	check(allowsRepeats || byKey.size === names.length, "repeats a name");
	return byKey;
}

function readElement(value: unknown, allowsRepeats = false): ElementName {
	const name = readElementName(value);
	const {attributes, removeAttributes} = value as Record<string, unknown>;
	const allowsAll = attributes === undefined && removeAttributes === undefined;
	return {
		...name,
		attributes: attributes === undefined
			? null
			: readNames(attributes, readAttributeName, allowsRepeats),
		removeAttributes: removeAttributes === undefined && !allowsAll
			? null
			: readNames(removeAttributes, readAttributeName, allowsRepeats),
	};
}

/**
 * Reads the Sanitizer constructor's argument, or a `sanitizer` option. What
 * a config leaves out is allowed only when `permissive`.
 */
function readRules(value: unknown, permissive: boolean): Rules {
	if (value === undefined || (value !== null && !isObject(value))) {
		if (value !== undefined && String(value) !== "default") {
			throw new TypeError(`"${String(value)}" is not a sanitizer preset`);
		}
		return createDefaultRules();
	}
	const {
		attributes,
		comments = permissive,
		dataAttributes = attributes !== undefined && permissive,
		elements,
		javascriptURLs = permissive,
		processingInstructions,
		removeAttributes,
		removeElements,
		removeProcessingInstructions,
		replaceWithChildrenElements,
	} = (value ?? {}) as Partial<Record<keyof SanitizerConfig, unknown>>;
	check(
		(elements === undefined || removeElements === undefined) &&
		(attributes === undefined || removeAttributes === undefined) &&
		(processingInstructions === undefined ||
			removeProcessingInstructions === undefined),
		"both allows and removes one kind of thing",
	);
	check(
		attributes !== undefined ||
		(value as SanitizerConfig | null)?.dataAttributes === undefined,
		"has dataAttributes without attributes",
	);
	const rules: Rules = {
		elements: elements === undefined
			? {allow: false, names: readNames(removeElements, readElementName)}
			: {
				allow: true,
				names: readNames(elements, (element) => readElement(element)),
			},
		replaced: replaceWithChildrenElements === undefined
			? null
			: readNames(replaceWithChildrenElements, readElementName),
		attributes: {
			allow: attributes !== undefined,
			names: readNames(
				attributes === undefined ? removeAttributes : attributes,
				readAttributeName,
			),
		},
		processingInstructions: {
			allow:
				processingInstructions !== undefined ||
				(removeProcessingInstructions === undefined && !permissive),
			names: readNames(
				processingInstructions === undefined
					? removeProcessingInstructions
					: processingInstructions,
				readTarget,
			),
		},
		comments: Boolean(comments),
		dataAttributes: Boolean(dataAttributes),
		javascriptURLs: Boolean(javascriptURLs),
	};
	checkRules(rules);
	return rules;
}

/** Throws if two lists speak of the same thing. */
function checkRules(rules: Rules): void {
	const {attributes, dataAttributes, replaced} = rules;
	if (replaced !== null) {
		check(
			!haveCommonName(replaced, NON_REPLACEABLE_ELEMENTS),
			"replaces an element that cannot be replaced with its children",
		);
		check(
			!haveCommonName(rules.elements.names, replaced),
			"both replaces an element and allows or removes it",
		);
	}
	const elements = listElementNames(rules);
	for (const element of elements) {
		const allowed: Names = element.attributes ?? new Map();
		const removed: Names = element.removeAttributes ?? new Map();
		check(
			!haveCommonName(attributes.names, allowed),
			"lists an attribute both for an element and for all of them",
		);
		if (attributes.allow) {
			check(
				[...removed.keys()].every((key) => attributes.names.has(key)),
				"removes an attribute from an element that does not allow it",
			);
		} else {
			check(
				element.attributes === null || element.removeAttributes === null,
				"both allows and removes attributes of one element",
			);
			check(
				!haveCommonName(attributes.names, removed),
				"removes an attribute both from an element and from all of them",
			);
		}
	}
	if (dataAttributes) {
		check(
			![attributes.names, ...elements.map((element) => element.attributes)]
				.some((names) => [...names?.values() ?? []].some(isDataAttribute)),
			"lists a data attribute that dataAttributes already allows",
		);
	}
}

// ---------------------------------------------------------------------------
// The interface.

function compareStrings(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function sortNames<T extends Name>(names: ReadonlyMap<string, T>): T[] {
	return [...names.values()].sort(
		(a, b) =>
			compareStrings(a.namespace ?? "", b.namespace ?? "") ||
			compareStrings(a.name, b.name),
	);
}

function toConfigNames(
	names: Names,
): Array<{name: string; namespace: string | null}> {
	return sortNames(names).map(({name, namespace}) => ({name, namespace}));
}

function setFlag(
	rules: Rules,
	flag: "comments" | "dataAttributes" | "javascriptURLs",
	allow: unknown,
): boolean {
	const changed = rules[flag] !== Boolean(allow);
	rules[flag] = Boolean(allow);
	return changed;
}

interface SanitizerSlots {
	rules: Rules;
}

export interface Sanitizer {
	readonly [internals]: SanitizerSlots;
}

export class Sanitizer implements globalThis.Sanitizer {
	constructor(configuration?: SanitizerConfig | globalThis.SanitizerPresets) {
		seal(this, new.target, Sanitizer);
		_(this).rules = readRules(configuration, true);
	}

	get(): SanitizerConfig {
		const {rules} = _(this);
		const {attributes, elements, processingInstructions, replaced} = rules;
		const targets = sortNames(processingInstructions.names)
			.map(({name}) => ({target: name}));
		return {
			...(attributes.allow
				? {
					attributes: toConfigNames(attributes.names),
					dataAttributes: rules.dataAttributes,
				}
				: {removeAttributes: toConfigNames(attributes.names)}),
			comments: rules.comments,
			...(elements.allow
				? {
					elements: (sortNames(elements.names) as ElementName[]).map(
						(element) => ({
							name: element.name,
							namespace: element.namespace,
							...(element.attributes &&
								{attributes: toConfigNames(element.attributes)}),
							...(element.removeAttributes &&
								{removeAttributes: toConfigNames(element.removeAttributes)}),
						}),
					),
				}
				: {removeElements: toConfigNames(elements.names)}),
			javascriptURLs: rules.javascriptURLs,
			...(processingInstructions.allow
				? {processingInstructions: targets}
				: {removeProcessingInstructions: targets}),
			...(replaced && {replaceWithChildrenElements: toConfigNames(replaced)}),
		};
	}

	allowElement(allowed: globalThis.SanitizerElementWithAttributes): boolean {
		const {rules} = _(this);
		const {attributes, elements} = rules;
		const element = readElement(allowed, true);
		if (
			!elements.allow &&
			(element.attributes !== null || element.removeAttributes!.size > 0)
		) {
			return false;
		}
		const wasReplaced = rules.replaced?.delete(element.key) ?? false;
		if (!elements.allow) {
			return setAllowed(elements, element, true) || wasReplaced;
		}
		// What the lists for every element already decide is left to them.
		element.attributes &&= filterNames(
			element.attributes,
			(name) =>
				!attributes.names.has(name.key) &&
				!(rules.dataAttributes && isDataAttribute(name)) &&
				(attributes.allow || !element.removeAttributes?.has(name.key)),
		);
		if (!attributes.allow && element.attributes !== null) {
			element.removeAttributes = null;
		}
		element.removeAttributes &&= filterNames(
			element.removeAttributes,
			(name) => attributes.names.has(name.key) === attributes.allow,
		);
		const current = elements.names.get(element.key) as ElementName | undefined;
		if (
			current !== undefined &&
			haveSameNames(current.attributes, element.attributes) &&
			haveSameNames(current.removeAttributes, element.removeAttributes)
		) {
			return wasReplaced;
		}
		elements.names.set(element.key, element);
		return true;
	}

	removeElement(element: globalThis.SanitizerElement): boolean {
		return removeElement(_(this).rules, readElementName(element));
	}

	replaceElementWithChildren(element: globalThis.SanitizerElement): boolean {
		const {rules} = _(this);
		const name = readElementName(element);
		if (
			NON_REPLACEABLE_ELEMENTS.has(name.key) || rules.replaced?.has(name.key)
		) {
			return false;
		}
		rules.elements.names.delete(name.key);
		rules.replaced ??= new Map();
		rules.replaced.set(name.key, name);
		return true;
	}

	allowAttribute(attribute: globalThis.SanitizerAttribute): boolean {
		const {rules} = _(this);
		const name = readAttributeName(attribute);
		if (
			(rules.dataAttributes && isDataAttribute(name)) ||
			!setAllowed(rules.attributes, name, true)
		) {
			return false;
		}
		if (rules.attributes.allow) {
			for (const element of listElementNames(rules)) {
				element.attributes?.delete(name.key);
			}
		}
		return true;
	}

	removeAttribute(attribute: globalThis.SanitizerAttribute): boolean {
		return removeAttribute(_(this).rules, readAttributeName(attribute));
	}

	allowProcessingInstruction(pi: SanitizerPI): boolean {
		return setAllowed(
			_(this).rules.processingInstructions,
			readTarget(pi),
			true,
		);
	}

	removeProcessingInstruction(pi: SanitizerPI): boolean {
		return setAllowed(
			_(this).rules.processingInstructions,
			readTarget(pi),
			false,
		);
	}

	setComments(allow: boolean): boolean {
		return setFlag(_(this).rules, "comments", allow);
	}

	setDataAttributes(allow: boolean): boolean {
		const {rules} = _(this);
		if (!rules.attributes.allow || !setFlag(rules, "dataAttributes", allow)) {
			return false;
		}
		if (rules.dataAttributes) {
			const isOther = (name: Name): boolean => !isDataAttribute(name);
			rules.attributes.names = filterNames(rules.attributes.names, isOther);
			for (const element of listElementNames(rules)) {
				element.attributes &&= filterNames(element.attributes, isOther);
			}
		}
		return true;
	}

	setJavascriptURLs(allow: boolean): boolean {
		return setFlag(_(this).rules, "javascriptURLs", allow);
	}

	removeUnsafe(): boolean {
		const {rules} = _(this);
		let changed = setFlag(rules, "javascriptURLs", false);
		for (const name of UNSAFE_ELEMENTS.values()) {
			changed = removeElement(rules, name) || changed;
		}
		for (const name of UNSAFE_ATTRIBUTES.values()) {
			changed = removeAttribute(rules, name) || changed;
		}
		return changed;
	}
}

declareSealedRoot(Sanitizer);

// ---------------------------------------------------------------------------
// Judging what was parsed.

/** What a parse keeps. A safe one keeps nothing unsafe, whatever the rules. */
export interface MarkupFilter {
	rules: Rules;
	safe: boolean;
}

/** The filter a `sanitizer` option asks for, or null for none. */
export function createMarkupFilter(
	sanitizer: unknown,
	safe: boolean,
): MarkupFilter | null {
	if (sanitizer === undefined) {
		return safe ? {rules: DEFAULT_RULES, safe} : null;
	}
	const rules = implementsInterface(sanitizer, Sanitizer)
		? _(sanitizer).rules
		: readRules(sanitizer, !safe);
	return {rules, safe};
}

export function judgeNode({
	rules,
	safe,
}: MarkupFilter, node: globalThis.Node): "keep" |
	"remove" |
	"replace" {
	const type = getNodeType(node);
	if (type === COMMENT_NODE) {
		return rules.comments ? "keep" : "remove";
	}
	if (type !== ELEMENT_NODE) {
		return "keep";
	}
	const {localName, namespaceURI} = node as globalThis.Element;
	const key = getKey(localName, namespaceURI);
	if (safe && UNSAFE_ELEMENTS.has(key)) {
		return "remove";
	}
	if (rules.replaced?.has(key)) {
		return "replace";
	}
	return rules.elements.names.has(key) === rules.elements.allow
		? "keep"
		: "remove";
}

export function keepsAttribute(
	{rules, safe}: MarkupFilter,
	element: globalThis.Element,
	{localName, namespaceURI, value}: globalThis.Attr,
): boolean {
	const key = getKey(localName, namespaceURI);
	const elementKey = getKey(element.localName, element.namespaceURI);
	if (safe && UNSAFE_ATTRIBUTES.has(key)) {
		return false;
	}
	if (
		(safe || !rules.javascriptURLs) &&
		runsScript(elementKey, element.namespaceURI, key, value)
	) {
		return false;
	}
	const {attributes} = rules;
	const {attributes: allowed = null, removeAttributes: removed = null} =
		(rules.elements.names.get(elementKey) ?? {}) as Partial<ElementName>;
	if (removed?.has(key)) {
		return false;
	}
	if (allowed?.has(key)) {
		return true;
	}
	if (!attributes.allow) {
		return allowed === null && !attributes.names.has(key);
	}
	return attributes.names.has(key) ||
		(rules.dataAttributes &&
			namespaceURI === null &&
			localName.startsWith("data-"));
}

/** Whether an attribute is a javascript: URL, or animates one into place. */
function runsScript(
	elementKey: string,
	elementNamespace: string | null,
	key: string,
	value: string,
): boolean {
	if (key === getKey("attributeName", null)) {
		return ANIMATING_ELEMENTS.has(elementKey) &&
			(value === "href" || value === "xlink:href");
	}
	const navigates =
		NAVIGATING_ELEMENTS.get(key)?.has(elementKey) ||
		(elementNamespace === MATHML_NAMESPACE &&
			(key === getKey("href", null) ||
				key === getKey("href", XLINK_NAMESPACE)));
	return navigates &&
		URL.canParse(value) &&
		new URL(value).protocol === "javascript:";
}
