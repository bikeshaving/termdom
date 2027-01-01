import type {RuleFiling} from "./css/ruleindex.ts";
import * as CSSTree from "./csstree.ts";
import {serializeCSSIdentifier, serializeCSSString} from "./cssvalues.ts";
import {defineDefaults} from "./defaults.ts";
import {
	Document,
	DocumentFragment,
	Element,
	getClassTokens,
	getHeadingLevel,
	getMeterLevel,
	getPartNames,
	getRangeMatch,
	getShadowHost,
	getSlotOf,
	getUserValidityMatch,
	getValidityMatch,
	hasCustomState,
	hasFocus,
	hasFocusWithin,
	installMembers,
	isActive,
	isActuallyDisabled,
	isCheckedControl,
	isDefaultControl,
	isDefinedElement,
	isFocusVisible,
	isFormAssociatedCustom,
	isFullscreenElement,
	isHovered,
	isHTMLNode,
	isIndeterminateControl,
	isInQuirksMode,
	isMeterValue,
	isModalDialog,
	isOpenElement,
	isPlaceholderShown,
	isShowingPopover,
	isTargetElement,
	Node,
	READONLY_INPUT_TYPES,
	REQUIRED_INPUT_TYPES,
} from "./dom.ts";
import {createStaticNodeList} from "./dom/collections.ts";
import {domError} from "./dom/errors.ts";
import {copyString, splitOnASCIIWhitespace, toASCIILowercase} from "./text.ts";
import {
	CDATA_SECTION_NODE,
	DOCUMENT_NODE,
	ELEMENT_NODE,
	getAttributeList,
	getAttributeValue,
	getDirectionality,
	getElementChildren,
	getFirstChildNode,
	getLocalName,
	getNamespace,
	getNextSiblingNode,
	getNodeType,
	getParentNode,
	getPreviousSiblingNode,
	getRoot,
	hasAttributeByName,
	HTML_NAMESPACE,
	isElement,
	isShadowRoot,
	nextInTree,
	parentElement,
	SVG_NAMESPACE,
	TEXT_NODE,
	XLINK_NAMESPACE,
	XML_NAMESPACE,
} from "./tree.ts";

// CSS Selectors: the language, and the matcher a selector compiles to.
// css-tree parses the selector. It is checked against the pseudo-classes
// and pseudo-elements this engine knows and compiled into one closure per
// compound selector. The closures read the node's structure and the
// document state around it: which element the pointer is over, which has
// focus, what a shadow root's host is, whether a dialog is modal. A bug
// in a pseudo-class is a bug in one function rather than in generated
// source.
// Matching runs right to left, from the subject compound outwards, which
// makes a long descendant selector cheap: the first compound that fails
// ends the walk.

// What the default sheet's rules test of a control's used appearance
// (css-ui-4 §7.2): its native look, which is there until the page draws
// its own, and its primitive one, under appearance: none; whether the
// page shows its focus; and whether a button holds nothing to draw. Only
// a user-agent sheet's selector may name them.
const INTERNAL_PSEUDO_CLASSES: ReadonlySet<string> = new Set([
	"-termdom-blank-button",
	"-termdom-native-appearance",
	"-termdom-page-focus-style",
	"-termdom-primitive-appearance",
]);

let readUsedAppearance: (element: Element) => string | null = () => null;

/** The cascade's answer to what appearance a control is drawn with. */
export function setUsedAppearanceReader(
	read: (element: Element) => string | null,
): void {
	readUsedAppearance = read;
}

// Whether a page rule that tests focus styles the element with something
// the terminal paints.
let readPageFocusStyle: (element: Element) => boolean = () => false;

/** The cascade's answer to whether the page shows an element's focus. */
export function setPageFocusStyleReader(
	read: (element: Element) => boolean,
): void {
	readPageFocusStyle = read;
}

/**
 * Whether `element` is a button with nothing in it to draw: no element and
 * no text but white space. Its look is all the page's, so a page whose
 * border and background the terminal cannot show leaves nothing on the
 * screen.
 */
export function isBlankButton(
	element: Pick<Element, "localName" | "namespaceURI" | "firstChild">,
): boolean {
	if (
		element.localName !== "button" ||
		element.namespaceURI !== "http://www.w3.org/1999/xhtml"
	) {
		return false;
	}
	for (let child = element.firstChild;
		child !== null;
		child = child.nextSibling) {
		if (
			child.nodeType === 1 ||
			(child.nodeType === 3 && /[^\t\n\f\r ]/.test(child.nodeValue!))
		) {
			return false;
		}
	}
	return true;
}

const INTERNAL_PREFIX = "-termdom-";

// How many selectors were checked or parsed, and how many times an element was
// matched against a rule or the whole index. Counted for tests of what a
// change costs.
let styleSteps = 0;

export function countStyleStep(): void {
	styleSteps++;
}

export function getStyleSteps(): number {
	return styleSteps;
}

/**
 * Whether a selector's text names a pseudo-class no page may use, read
 * as the compiler reads it: the name after each colon not escaped, with
 * its own escapes decoded, so `:\-termdom-x` and `:\2d termdom-x` count
 * and the class `.a\:-termdom-x` does not.
 */
export function namesInternalPseudoClass(text: string): boolean {
	if (import.meta.litest) {
		countStyleStep();
	}
	// Without an escape, the prefix can only be written out.
	if (!/\\|-termdom-/i.test(text)) {
		return false;
	}
	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (char === "\\") {
			index++;
			continue;
		}
		if (char !== ":") {
			continue;
		}
		let name = "";
		let at = index + 1;
		while (at < text.length && name.length < INTERNAL_PREFIX.length) {
			const next = text[at];
			if (next === "\\") {
				const hex = /^[0-9a-fA-F]{1,6}[ \t\n\r\f]?/.exec(
					text.slice(at + 1, at + 8),
				);
				if (hex) {
					const code = parseInt(hex[0], 16);
					name += code === 0 || code > 0x10ffff
						? "\ufffd"
						: String.fromCodePoint(code);
					at += 1 + hex[0].length;
				} else {
					name += text[at + 1] ?? "";
					at += 2;
				}
			} else if (/[\w\-\u0080-\uffff]/.test(next)) {
				name += next;
				at++;
			} else {
				break;
			}
		}
		if (toASCIILowercase(name) === INTERNAL_PREFIX) {
			return true;
		}
	}
	return false;
}

// A selector naming anything else does not parse, which makes
// `:gibberish` invalid rather than merely unmatched.
const PSEUDO_CLASSES: ReadonlySet<string> = new Set([
	"-moz-meter-optimum",
	"-moz-meter-sub-optimum",
	"-moz-meter-sub-sub-optimum",
	"-termdom-blank-button",
	"-termdom-native-appearance",
	"-termdom-page-focus-style",
	"-termdom-primitive-appearance",
	"active",
	"any-link",
	"autofill",
	"blank",
	"buffering",
	"checked",
	"closed",
	"current",
	"default",
	"defined",
	"dir",
	"disabled",
	"empty",
	"enabled",
	"first",
	"first-child",
	"first-of-type",
	"focus",
	"focus-visible",
	"focus-within",
	"fullscreen",
	"future",
	"has",
	"heading",
	"host",
	"host-context",
	"hover",
	"in-range",
	"high-value",
	"indeterminate",
	"invalid",
	"is",
	"lang",
	"last-child",
	"last-of-type",
	"left",
	"low-value",
	"link",
	"local-link",
	"modal",
	"muted",
	"not",
	"nth-child",
	"nth-col",
	"nth-last-child",
	"nth-last-col",
	"nth-last-of-type",
	"nth-of-type",
	"only-child",
	"only-of-type",
	"open",
	"optimal-value",
	"optional",
	"out-of-range",
	"past",
	"paused",
	"picture-in-picture",
	"placeholder-shown",
	"playing",
	"popover-open",
	"read-only",
	"read-write",
	"required",
	"right",
	"root",
	"scope",
	"seeking",
	"stalled",
	"state",
	"target",
	"target-current",
	"target-within",
	"user-invalid",
	"user-valid",
	"valid",
	"visited",
	"volume-locked",
	"where",
	"window-inactive",
]);

const PSEUDO_ELEMENTS: ReadonlySet<string> = new Set([
	"-moz-meter-bar",
	"-moz-progress-bar",
	"-webkit-meter-bar",
	"-webkit-meter-even-less-good-value",
	"-webkit-meter-optimum-value",
	"-webkit-meter-suboptimum-value",
	"-webkit-progress-bar",
	"-webkit-progress-value",
	"after",
	"backdrop",
	"before",
	"checkmark",
	"column",
	"cue",
	"cue-region",
	"details-content",
	"file-selector-button",
	"first-letter",
	"first-line",
	"grammar-error",
	"highlight",
	"marker",
	"part",
	"picker",
	"picker-icon",
	"placeholder",
	"scroll-button",
	"scroll-marker",
	"scroll-marker-group",
	"selection",
	"slider-fill",
	"slider-thumb",
	"slider-track",
	"slotted",
	"spelling-error",
	"target-text",
	"view-transition",
	"view-transition-group",
	"view-transition-image-pair",
	"view-transition-new",
	"view-transition-old",
]);

// Written only in functional form: `::part(name)`, never a bare
// `::part`.
const FUNCTIONAL_PSEUDO_ELEMENTS: ReadonlySet<string> = new Set([
	"highlight",
	"part",
	"picker",
	"scroll-button",
	"slotted",
	"view-transition-group",
	"view-transition-image-pair",
	"view-transition-new",
	"view-transition-old",
]);

/** May also be written with one colon, per CSS 2. */
const LEGACY_PSEUDO_ELEMENTS: ReadonlySet<string> = new Set([
	"after",
	"before",
	"first-letter",
	"first-line",
]);

export function isLegacyPseudoElement(name: string): boolean {
	return LEGACY_PSEUDO_ELEMENTS.has(name);
}

const FUNCTIONAL_PSEUDO_CLASSES: ReadonlySet<string> = new Set([
	"dir",
	"has",
	"heading",
	"host",
	"host-context",
	"is",
	"lang",
	"not",
	"nth-child",
	"nth-col",
	"nth-last-child",
	"nth-last-col",
	"nth-last-of-type",
	"nth-of-type",
	"state",
	"where",
]);

export function getChildren(
	node: CSSTree.SelectorNode,
): CSSTree.SelectorNode[] {
	const children = node.children;
	if (!children) {
		return [];
	}
	return Array.isArray(children) ? children : children.toArray();
}

/**
 * The identifier the source escapes spell, ASCII-lowercased.
 * `::\000041fter` and `::AFTER` are both `::after`. An escape is part of
 * the spelling, not of the name.
 */
export function pseudoName(name: string): string {
	return toASCIILowercase(CSSTree.ident.decode(name));
}

/** The namespaces a selector's prefixes resolve against. */
export interface SelectorNamespaces {
	default: string | null;
	prefixes: Map<string, string>;
}

/** A selector this engine rejects, thrown from compilation. */
export class SelectorError extends Error {}

function matchNothing(): boolean {
	return false;
}

export interface MatchState {

	// Each parent's element children, gathered once per query, with each
	// child's index and the children by type. :nth-child and the of-type
	// tests read a candidate's siblings, and without the index a query over
	// a long list counted through the same siblings once per candidate.
	siblings: SiblingIndexes;

	// The siblings each `of S` list keeps, apart from the indexes, since
	// an attribute that changes which siblings match S leaves their order.
	filteredSiblings: FilteredSiblingIndexes;

	// The node `:scope` refers to, or null when the selector uses none.
	scope: Node | null;

	// The shadow root the selector was written inside, for `:host`.
	shadow: Node | null;

	// The node a relative selector inside `:has()` is anchored to.
	anchor: Node | null;

	// The caller's store of `:has()` answers, by anchor and argument.
	hasResults: AnswerStore | null;

	// Every answer given that is kept, for a caller that asks each again
	// when the document changes to learn whether it changed.
	asked: AnswerStore | null;
}

const DID_NOT_MATCH = 1;
const DID_MATCH = 2;

// Filed for an anchor given an answer that cannot be asked again alone.
const NOT_KEPT: CompiledComplex[] = [];

// A `:has()` argument, or the head of a complex selector that keeps its
// answers.
type AnswerKey = CompiledComplex[] | CompiledComplex;

interface AnswerSet {
	answers: ReadonlyMap<AnswerKey, number>;
	// The set each further answer makes of this one, by the answer. Null for
	// a set that belongs to one element.
	next: Map<AnswerKey, AnswerSet[]> | null;
}

const MAX_SHARED_SETS = 256;

/**
 * What each key answered of an element: whether it matched, whether it did
 * not. A page asks thousands of elements the same few keys and most answer
 * alike, so elements with the same answers share one set.
 */
export class AnswerStore {
	sets: WeakMap<Element, AnswerSet>;
	empty: AnswerSet;
	shared: number;

	constructor() {
		this.sets = new WeakMap();
		this.empty = {answers: new Map(), next: new Map()};
		this.shared = 0;
	}

	has(element: Element): boolean {
		return this.sets.has(element);
	}

	getAll(element: Element): ReadonlyMap<AnswerKey, number> {
		return (this.sets.get(element) ?? this.empty).answers;
	}

	get(element: Element, key: AnswerKey): number {
		return this.sets.get(element)?.answers.get(key) ?? 0;
	}

	set(element: Element, key: AnswerKey, answer: number): void {
		const set = this.sets.get(element) ?? this.empty;
		if (set.answers.get(key) === answer) {
			return;
		}
		if (set.next === null) {
			(set.answers as Map<AnswerKey, number>).set(key, answer);
			return;
		}
		let nexts = set.next.get(key);
		let next = nexts?.[answer];
		if (next === undefined) {
			const shares = this.shared < MAX_SHARED_SETS;
			next = {
				answers: new Map(set.answers).set(key, answer),
				next: shares ? new Map() : null,
			};
			if (shares) {
				this.shared++;
				if (nexts === undefined) {
					nexts = [];
					set.next.set(key, nexts);
				}
				nexts[answer] = next;
			}
		}
		this.sets.set(element, next);
	}

	delete(element: Element): void {
		this.sets.delete(element);
	}
}

/** Each parent's element children, as a caller keeps them across matches. */
export type SiblingIndexes = WeakMap<Node, SiblingIndex>;
export type FilteredSiblingIndexes = WeakMap<
	SiblingIndex,
	Map<CompiledComplex[], FilteredSiblings>
>;

type Predicate = (element: Element, state: MatchState) => boolean;

export type Combinator = " " | ">" | "+" | "~";

/** A pseudo-class, with the selectors it takes compiled. */
export interface CompiledPseudoClass {
	name: string;

	// `:not(.a, .b)`, `:has(> .b)` and `:nth-child(2n of .a)` hold
	// selectors. `:hover` and `:lang(en)` hold none.
	args: CompiledComplex[] | null;
}

/** A pseudo-element, as a style rule for one is written. */
export interface CompiledPseudoElement {
	name: string;

	// What it names, as `::part(label)` names `label`, or null.
	argument: string | null;

	// The pseudo-classes written after it, which the pseudo-element itself
	// must match: `::part(inner):dir(rtl)`.
	after: CompiledCompound | null;

	// What `::slotted()` selects among the elements assigned to the slot,
	// or null.
	selects: CompiledSelector | null;
}

export interface CompiledCompound {

	// What is tested after the type, ids and classes below.
	tests: Predicate[];

	// The element the compound really describes, when a pseudo-element
	// moves the subject. `slot::slotted(span)` selects the span and
	// describes the slot. `host::part(x)` selects the part and describes the
	// host. The combinator to the left steps from what this returns.
	origin: ((element: Element, state: MatchState) => Element | null) | null;

	originTests: Predicate[];

	// May match a featureless shadow host.
	host: boolean;

	// The compound's own simple selectors, none inside an argument. The
	// type is the lowercase local name, null for none or `*`, and an
	// attribute is the lowercase local name a mutation reports. `local` is
	// the type as written, and `namespace` is undefined for any.
	tag: string | null;
	local: string | null;
	namespace: string | null | undefined;
	ids: string[];
	classes: string[];
	attributes: string[];
	pseudoClasses: CompiledPseudoClass[];

	// What each test reads of its element, kept under test alone.
	reads?: string[];
	originReads?: string[];

	// Null for a compound of names alone, whose places are quick to work out.
	siblingPlaces: SiblingPlaces | null;

	// The `::part()` or `::slotted()` the compound selects through.
	pseudoElement: CompiledPseudoElement | null;
}

export interface CompiledComplex {
	compounds: CompiledCompound[];

	// Joins compound `index` to compound `index + 1`.
	combinators: Combinator[];

	// Ids, then classes, then types, packed so a greater number is the
	// greater weight.
	specificity: number;

	// The pseudo-element a style rule styles, read when compiled with
	// `pseudoElements`. The compounds select the element it belongs to.
	pseudoElement: CompiledPseudoElement | null;

	// Whether `:host` or `:host-context()` is written in it, at any depth,
	// which only matches with the shadow root it was written in.
	host: boolean;

	// Whether matching an element depends only on its own and its ancestors'
	// names, attributes, hover and focus. If so, a change to the page can only
	// create a match on the changed nodes or inside them.
	namesOnly: boolean;

	// The selector up to each compound that keeps the answers it gives: one
	// a rule tests by where an element stands, to style what is under it.
	heads: CompiledComplex[] | null;

	// The keys a rule with it is indexed under, or null until a rule asks. A
	// sheet parsed again reuses the compiled selector, and so these.
	filing: RuleFiling | null;
}

/** A compiled selector list, ready to match against an element. */
export type CompiledSelector = CompiledComplex[];

// CSS Syntax closes an unterminated string, function or block at end of
// file rather than rejecting it, so `[align="center"` and
// `::slotted(foo` are both selectors. css-tree needs them closed.
function closeAtEndOfInput(text: string): string {
	const open: string[] = [];
	let quote = "";
	let dangling = false;
	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (char === "\\") {
			// An escape with nothing left to escape stands for U+FFFD, so the
			// name it is part of is still a name and the selector is still a
			// selector.
			dangling = index === text.length - 1;
			index++;
			continue;
		}
		if (quote !== "") {
			if (char === quote) {
				quote = "";
			}
		} else if (char === '"' || char === "'") {
			quote = char;
		} else if (char === "(") {
			open.push(")");
		} else if (char === "[") {
			open.push("]");
		} else if (char === ")" || char === "]") {
			if (open[open.length - 1] === char) {
				open.pop();
			}
		}
	}
	if (open.length === 0 && quote === "" && !dangling) {
		return text;
	}
	return (text + (dangling ? "\uFFFD" : "") + quote + open.reverse().join(""));
}

// `div,` and a bare `,` both contain an empty selector. css-tree drops
// the empty one and parses the rest, but a selector list that cannot be
// parsed is not a selector list.
function hasEmptySelector(text: string): boolean {
	return splitAtCommas(text).includes("");
}

// The parts between commas outside brackets and strings, empty ones too.
function splitAtCommas(text: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let quote = "";
	let start = 0;
	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (char === "\\") {
			index++;
		} else if (quote !== "") {
			if (char === quote) {
				quote = "";
			}
		} else if (char === '"' || char === "'") {
			quote = char;
		} else if (char === "(" || char === "[") {
			depth++;
		} else if (char === ")" || char === "]") {
			depth--;
		} else if (char === "," && depth === 0) {
			parts.push(text.slice(start, index).trim());
			start = index + 1;
		}
	}
	parts.push(text.slice(start).trim());
	return parts;
}

interface CompileOptions {

	// Null leaves the prefixes unresolved: the selector is checked for
	// shape and every prefix is accepted. A grammar check wants that; a
	// match does not.
	namespaces?: SelectorNamespaces | null;

	// The DOM's own query methods accept `a::before` and match nothing with
	// it. The cascade sets this: a selector ending with a pseudo-element
	// selects the element the pseudo-element belongs to, and records the
	// pseudo-element, and its `::slotted()` and `::part()` match for real.
	pseudoElements?: boolean;

	// Allow the selector to open with a combinator, as `@scope` does.
	relative?: boolean;

	// A user-agent sheet's selector, which may name the internal
	// pseudo-classes.
	internal?: boolean;

	// `&` is allowed inside a style rule and nowhere else. It selects
	// nothing on its own; the rule it is nested in gives it something to
	// refer to.
	nesting?: boolean;
}

interface Compiling {
	namespaces: SelectorNamespaces | null;
	pseudoElements: boolean;
	nesting: boolean;
	internal: boolean;
	nested?: boolean;
	// How many functional pseudo-classes the selector is inside.
	depth?: number;
}

// Checks shape only. A prefix means whatever the sheet declares, which
// is not this check's concern, and `&` is allowed where a rule encloses
// it.
const GRAMMAR_ONLY: CompileOptions = {
	namespaces: null,
	pseudoElements: true,
	nesting: true,
	// Whose sheet the text is from is not this check's to know.
	internal: true,
	// `@scope` lets a rule open with a combinator. Anywhere else such a
	// rule parses as a selector and then selects nothing, since there is no
	// root for it to be relative to.
	relative: true,
};

// Normalizes newlines and replaces every null and lone surrogate with
// U+FFFD (CSS Syntax 3).
function preprocess(text: string): string {
	if (!/[\0\r\f\uD800-\uDFFF]/.test(text)) {
		return text;
	}
	return text
		.replace(/\r\n?|\f/g, "\n")
		.replace(/\0/g, "\uFFFD")
		.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g, "\uFFFD")
		.replace(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");
}

function parseSelectorAST(text: string): CSSTree.SelectorNode | null {
	const source = preprocess(String(text));
	if (source.trim() === "" || hasEmptySelector(source)) {
		return null;
	}
	let list: CSSTree.SelectorNode;
	try {
		list = CSSTree.parse(closeAtEndOfInput(source), {
			context: "selectorList",
			onParseError(error: Error) {
				throw error;
			},
		}) as unknown as CSSTree.SelectorNode;
	} catch (_err) {
		return null;
	}
	return list.type === "SelectorList" ? list : null;
}

/**
 * A style rule's selectors, checked for their shape and compiled. They match
 * as they are where no namespace is declared and none has a `|` or a `&`.
 */
export interface SelectorList {
	text: string;
	selectors: readonly CompiledSelector[];
}

// By text, since a sheet repeats its selectors and a page may load a sheet
// twice. Null for text that is not a selector list.
const selectorLists = new Map<string, SelectorList | null>();

/**
 * Returns null when the text does not parse, including when it uses a
 * pseudo this engine does not know, since an unknown pseudo makes the
 * whole selector invalid. Prefixes are checked for shape only. Whether
 * `svg|circle` names a declared namespace is for whoever knows the
 * declarations.
 */
export function parseSelectorList(text: string): SelectorList | null {
	let list = selectorLists.get(text);
	if (list === undefined) {
		const own = copyString(text);
		list = null;
		const tree = parseSelectorAST(own);
		if (tree !== null) {
			try {
				list = {
					text: own,
					selectors: compileList(
						tree,
						GRAMMAR_ONLY,
					).map((complex) => [complex]),
				};
			} catch (_err) {
				// Outside the grammar.
			}
		}
		if (selectorLists.size > 16384) {
			selectorLists.clear();
		}
		selectorLists.set(own, list);
	}
	return list;
}

function compileList(
	list: CSSTree.SelectorNode,
	options: CompileOptions,
): CompiledSelector {
	const compiling: Compiling = {
		namespaces: options.namespaces === undefined
			? {default: null, prefixes: new Map()}
			: options.namespaces,
		pseudoElements: options.pseudoElements ?? false,
		nesting: options.nesting ?? false,
		internal: options.internal ?? false,
	};
	const compiled: CompiledComplex[] = [];
	for (const selector of getChildren(list)) {
		if (selector.type !== "Selector") {
			throw new SelectorError("a selector list holds selectors");
		}
		compiled.push(
			compileComplex(selector, compiling, options.relative ?? false),
		);
	}
	if (compiled.length === 0) {
		throw new SelectorError("a selector list selects something");
	}
	return fitToLength(compiled);
}

const NONE: never[] = [];
if (import.meta.litest) {
	Object.freeze(NONE);
}

// A list grown by push keeps room for more than most of a selector's lists
// ever hold, and most hold nothing.
function fitToLength<T>(list: T[]): T[] {
	return list.length === 0 ? NONE : list.slice();
}

function createCompound(): CompiledCompound {
	return {
		tests: [],
		origin: null,
		originTests: [],
		host: false,
		siblingPlaces: null,
		tag: null,
		local: null,
		namespace: undefined,
		ids: [],
		classes: [],
		attributes: [],
		pseudoClasses: [],
		pseudoElement: null,
	};
}

// The compound a relative selector hangs from: the element `:has()` was
// asked about. That can be a featureless shadow host, asked as :host.
const ANCHOR_COMPOUND: CompiledCompound = {
	...createCompound(),
	tests: [
		(element: Element, state: MatchState): boolean =>
			element === state.anchor,
	],
	host: true,
};

// The anchor of a `:has()` argument written with no combinator of its
// own, which reaches down from it.
const IMPLIED_ANCHOR: CompiledCompound = {...ANCHOR_COMPOUND};

/** Whether the selector opens with a combinator, as a relative one may. */
export function opensWithCombinator(complex: CompiledComplex): boolean {
	return complex.compounds[0] === ANCHOR_COMPOUND;
}

/** Whether the selector is written with a combinator. */
function writesCombinator(complex: CompiledComplex): boolean {
	return complex.combinators.length >
		(complex.compounds[0] === IMPLIED_ANCHOR ? 1 : 0);
}

function mentionsScope(node: CSSTree.SelectorNode): boolean {
	if (
		node.type === "PseudoClassSelector" &&
		pseudoName(String(node.name ?? "")) === "scope"
	) {
		return true;
	}
	return getChildren(node).some(mentionsScope);
}

// `anchored` is for an argument of :has(), which with no combinator of its
// own reaches down from the anchor. An @scope rule's relative reading
// matches where it stands and is limited by its root elsewhere.
function compileComplex(
	selector: CSSTree.SelectorNode,
	outer: Compiling,
	relative: boolean,
	anchored = false,
): CompiledComplex {
	const written = getChildren(selector);
	if (written.length === 0) {
		throw new SelectorError("a selector selects something");
	}
	// A style rule's own selector may end with the pseudo-element it styles.
	// Anywhere else a pseudo-element selects nothing.
	const trailing = outer.pseudoElements && !outer.nested
		? findTrailingPseudoElement(written)
		: -1;
	const compiling = trailing === -1 && outer.pseudoElements
		? {...outer, pseudoElements: false}
		: outer;
	const parts = trailing === -1 ? written : written.slice(0, trailing);
	const compounds: CompiledCompound[] = [];
	const combinators: Combinator[] = [];
	let pending: CSSTree.SelectorNode[] = [];
	let started = false;
	// `:has(span + span)` is `:has(:scope span + span)`.
	if (anchored && parts[0].type !== "Combinator") {
		compounds.push(IMPLIED_ANCHOR);
		combinators.push(" ");
		started = true;
	}
	for (const [index, part] of parts.entries()) {
		if (part.type !== "Combinator") {
			pending.push(part);
			continue;
		}
		const combinator = String(part.name ?? " ").trim() || " ";
		if (combinator !== " " && !"> + ~".includes(combinator)) {
			throw new SelectorError(`unknown combinator ${combinator}`);
		}
		if (index === 0) {
			// A relative selector opens with a combinator and is anchored to
			// whatever the caller says. Anywhere else that is a parse error.
			if (!relative || started) {
				throw new SelectorError("a selector may not open with a combinator");
			}
			compounds.push(ANCHOR_COMPOUND);
			combinators.push(combinator as Combinator);
			started = true;
			continue;
		}
		if (pending.length === 0) {
			throw new SelectorError("two combinators in a row");
		}
		if (pending.some((part) => part.type === "PseudoElementSelector")) {
			throw new SelectorError("no combinator follows a pseudo-element");
		}
		compounds.push(compileCompound(pending, compiling));
		combinators.push(combinator as Combinator);
		pending = [];
		started = true;
	}
	if (pending.length === 0 && trailing === -1) {
		throw new SelectorError("a combinator joins two compounds");
	}
	compounds.push(compileCompound(pending, compiling));
	const pseudoElement = trailing === -1
		? null
		: compileTrailingPseudoElement(
			written[trailing],
			written.slice(trailing + 1),
			compiling,
		);
	const after = pseudoElement?.after ?? null;
	return {
		compounds: fitToLength(compounds),
		combinators: fitToLength(combinators),
		specificity: getSpecificity(selector),
		pseudoElement,
		host: (after === null ? compounds : [...compounds, after]).some(
			(compound) => compound.pseudoClasses.some(({name, args}) =>
				name.startsWith("host") || args?.some((inner) => inner.host)),
		),
		namesOnly:
			pseudoElement === null &&
			!combinators.some(isSiblingCombinator) &&
			compounds.every(asksNamesOnly),
		heads: null,
		filing: null,
	};
}

// Adding or removing nodes and changing attributes never puts an element in
// one of these states. When the pointer or focus moves, :has() rules that use
// them are checked separately.
const POINTED_STATES = new Set(["hover", "active", "focus", "focus-visible"]);

// A list in `:not()`, `:is()` or `:where()` asks the element's own names
// where nothing in it steps to another element.
function asksNamesOnly(compound: CompiledCompound): boolean {
	return compound.origin === null &&
		compound.pseudoClasses.every(({name, args}) =>
			POINTED_STATES.has(name) ||
				((name === "not" || name === "is" || name === "where") &&
					args !== null &&
					args.every((inner) =>
						inner.namesOnly && inner.compounds.length === 1)));
}

// selectors-4 §17: ids, then classes/attributes/pseudo-classes, then
// types/pseudo-elements.
type Specificity = [number, number, number];

// Their weight is their most specific argument's. The name itself
// counts nothing.
const ARGUMENT_WEIGHTED_PSEUDO_CLASSES = new Set(["has", "is", "not"]);

// Weigh as a class AND add their most specific argument's weight.
const COMPOUND_WEIGHTED_PSEUDO_CLASSES = new Set([
	"host",
	"host-context",
	"nth-child",
	"nth-last-child",
]);

function getSpecificity(selector: CSSTree.SelectorNode): number {
	const [ids, classes, types] = getSelectorSpecificity(selector);
	return (ids * 2 ** 16 + classes) * 2 ** 16 + types;
}

function getListSpecificity(list: CSSTree.SelectorNode): Specificity {
	let most: Specificity = [0, 0, 0];
	for (const selector of getChildren(list)) {
		const weight = getSelectorSpecificity(selector);
		if (
			weight[0] > most[0] ||
			(weight[0] === most[0] &&
				(weight[1] > most[1] || (weight[1] === most[1] && weight[2] > most[2])))
		) {
			most = weight;
		}
	}
	return most;
}

function getSelectorSpecificity(selector: CSSTree.SelectorNode): Specificity {
	const total: Specificity = [0, 0, 0];
	const add = (weight: Specificity): void => {
		total[0] += weight[0];
		total[1] += weight[1];
		total[2] += weight[2];
	};
	const argumentWeight = (node: CSSTree.SelectorNode): Specificity => {
		for (const child of getChildren(node)) {
			if (child.type === "SelectorList") {
				return getListSpecificity(child);
			}
			if (child.type === "Selector") {
				return getSelectorSpecificity(child);
			}
			if (child.type === "Nth" && child.selector) {
				return getListSpecificity(child.selector);
			}
		}
		return [0, 0, 0];
	};
	for (const part of getChildren(selector)) {
		switch (part.type) {
			case "IdSelector":
				total[0]++;
				break;
			case "ClassSelector":
			case "AttributeSelector":
				total[1]++;
				break;
			// The universal selector weighs nothing, in any namespace.
			case "TypeSelector": {
				const name = String(part.name ?? "");
				if (!name.endsWith("*")) {
					total[2]++;
				}
				break;
			}
			// `::slotted(.a)` and `::part(name)`: the pseudo-element weighs as
			// an element, and a compound argument adds to that.
			case "PseudoElementSelector":
				total[2]++;
				add(argumentWeight(part));
				break;
			case "PseudoClassSelector": {
				const name = pseudoName(String(part.name ?? ""));
				// `:before` is the CSS 2 spelling of a pseudo-element, and
				// weighs as one.
				if (isLegacyPseudoElement(name)) {
					total[2]++;
					break;
				}
				// `:where()` contributes nothing at all, arguments included.
				if (name === "where") {
					break;
				}
				if (ARGUMENT_WEIGHTED_PSEUDO_CLASSES.has(name)) {
					add(argumentWeight(part));
					break;
				}
				total[1]++;
				if (COMPOUND_WEIGHTED_PSEUDO_CLASSES.has(name)) {
					add(argumentWeight(part));
				}
				break;
			}
		}
	}
	return total;
}

function compileCompound(
	parts: CSSTree.SelectorNode[],
	compiling: Compiling,
): CompiledCompound {
	const compound = createCompound();
	// A type selector is only a type selector when written first.
	for (const [index, part] of parts.entries()) {
		if (part.type === "TypeSelector" && index !== 0) {
			throw new SelectorError("a type selector opens its compound");
		}
	}
	for (const part of parts) {
		compileSimple(part, compound, compiling);
		if (import.meta.litest) {
			const reads = (compound.reads ??= []);
			while (reads.length < compound.tests.length) {
				reads.push(getTestRead(part, compound));
			}
		}
	}
	// CSS Namespaces 2: a default namespace applies to a compound that
	// names no type, so with an HTML default declared, `.card` selects no
	// SVG element. A featureless host is outside all of that.
	const declared = compiling.namespaces?.default ?? null;
	if (
		declared !== null &&
		!compound.host &&
		!parts.some((part) => part.type === "TypeSelector")
	) {
		compound.namespace = declared;
	}
	compound.tests = fitToLength(compound.tests);
	compound.originTests = fitToLength(compound.originTests);
	compound.ids = fitToLength(compound.ids);
	compound.classes = fitToLength(compound.classes);
	compound.attributes = fitToLength(compound.attributes);
	compound.pseudoClasses = fitToLength(compound.pseudoClasses);
	return isPlainCompound(compound) ? new PlainCompound(compound) : compound;
}

const PLAIN_COMPOUND = {
	origin: null,
	originTests: NONE,
	host: false,
	siblingPlaces: null,
	namespace: undefined,
	attributes: NONE,
	pseudoClasses: NONE,
	pseudoElement: null,
};

function isPlainCompound(compound: CompiledCompound): boolean {
	for (const key in PLAIN_COMPOUND) {
		const field = key as keyof typeof PLAIN_COMPOUND;
		if (compound[field] !== PLAIN_COMPOUND[field]) {
			return false;
		}
	}
	return true;
}

// Most compounds are a type, ids and classes, and read the rest from the
// prototype.
interface PlainCompound extends CompiledCompound {}

class PlainCompound {
	constructor(compound: CompiledCompound) {
		this.tests = compound.tests;
		this.tag = compound.tag;
		this.local = compound.local;
		this.ids = compound.ids;
		this.classes = compound.classes;
		if (import.meta.litest) {
			this.reads = compound.reads;
		}
	}
}

defineDefaults(PlainCompound, PLAIN_COMPOUND);

// Text that would start an identifier (css-syntax-3 §4.3.10): a name
// start, a hyphen before one, a second hyphen or an escape, or an escape.
const STARTS_IDENTIFIER =
	/^(?:-?(?:[A-Za-z_\u0080-\u{10FFFF}]|\\[^\n\r\f])|--)/u;

function compileSimple(
	part: CSSTree.SelectorNode,
	compound: CompiledCompound,
	compiling: Compiling,
): void {
	switch (part.type) {
		case "TypeSelector":
			compileType(String(part.name ?? ""), compound, compiling);
			return;
		case "IdSelector": {
			const raw = String(part.name ?? "");
			const id = CSSTree.ident.decode(raw);
			// `#000` is a hash, but only a hash spelled as an identifier is an
			// id selector (css-syntax-3 §4.3.1).
			if (id === "" || !STARTS_IDENTIFIER.test(raw)) {
				throw new SelectorError("an id selector names an id");
			}
			compound.ids.push(id);
			return;
		}
		case "ClassSelector": {
			const name = CSSTree.ident.decode(String(part.name ?? ""));
			if (name === "") {
				throw new SelectorError("a class selector names a class");
			}
			compound.classes.push(name);
			return;
		}
		case "AttributeSelector":
			compileAttribute(part, compound, compiling);
			return;
		case "PseudoClassSelector":
			compilePseudoClass(part, compound, compiling);
			return;
		case "PseudoElementSelector":
			if (compiling.nested) {
				throw new SelectorError(
					"a pseudo-element cannot appear inside a pseudo-class",
				);
			}
			compilePseudoElement(part, compound, compiling);
			return;
		case "NestingSelector":
			if (!compiling.nesting) {
				throw new SelectorError("a nesting selector needs a rule around it");
			}
			compound.tests.push(matchNothing);
			return;
		default:
			throw new SelectorError(`unreadable selector part ${part.type}`);
	}
}

interface QualifiedName {

	// Null for no namespace, undefined for any.
	namespace: string | null | undefined;

	// Null for `*`.
	local: string | null;
}

function qualifiedName(
	name: string,
	namespaces: SelectorNamespaces | null,
	attribute: boolean,
): QualifiedName {
	const bar = name.lastIndexOf("|");
	if (bar === -1) {
		const local = CSSTree.ident.decode(name);
		return {
			// An attribute with no prefix is in no namespace. An element with
			// no prefix is in the default namespace the sheet declared.
			namespace: attribute ? null : (namespaces?.default ?? undefined),
			local: local === "*" ? null : local,
		};
	}
	const prefix = name.slice(0, bar);
	const rest = name.slice(bar + 1);
	const local = rest === "*" ? null : CSSTree.ident.decode(rest);
	if (prefix === "*") {
		return {namespace: undefined, local};
	}
	if (prefix === "") {
		return {namespace: null, local};
	}
	if (namespaces === null) {
		return {namespace: undefined, local};
	}
	const uri = namespaces.prefixes.get(CSSTree.ident.decode(prefix));
	if (uri === undefined) {
		throw new SelectorError(`no namespace is declared for ${prefix}`);
	}
	return {namespace: uri, local};
}

function compileType(
	name: string,
	compound: CompiledCompound,
	compiling: Compiling,
): void {
	const {namespace, local} = qualifiedName(name, compiling.namespaces, false);
	compound.tag = local === null ? null : toASCIILowercase(local);
	compound.local = local;
	compound.namespace = namespace;
}

// Whether the element has the compound's type, ids and classes.
function matchNames(compound: CompiledCompound, element: Element): boolean {
	const {local, namespace, ids, classes} = compound;
	if (namespace !== undefined && getNamespace(element) !== namespace) {
		return false;
	}
	if (local !== null && !matchType(compound, element)) {
		return false;
	}
	for (let index = 0; index < ids.length; index++) {
		if (import.meta.litest) {
			noteTestRead(element, `#${ids[index]}`);
		}
		const before = readBefore(element, "id");
		const value = before === undefined
			? getAttributeValue(element, "id")
			: before;
		if (!isSameId(element, value, ids[index])) {
			return false;
		}
	}
	for (let index = 0; index < classes.length; index++) {
		if (import.meta.litest) {
			noteTestRead(element, `.${classes[index]}`);
		}
		if (!hasClass(element, classes[index])) {
			return false;
		}
	}
	return true;
}

// ASCII case-insensitive against an HTML element in an HTML document,
// case-sensitive everywhere else. That keeps `feGaussianBlur` selectable
// and lets `DIV` match a `div`.
function matchType(compound: CompiledCompound, element: Element): boolean {
	const local = compound.local!;
	const elementLocal = getLocalName(element);
	return elementLocal === local ||
		(elementLocal.length === local.length &&
			getNamespace(element) === HTML_NAMESPACE &&
			isHTMLNode(element) &&
			toASCIILowercase(elementLocal) === compound.tag);
}

/** Whether the element has the class, in any case on a quirks-mode page. */
export function hasClass(element: Element, name: string): boolean {
	const tokens = getClassTokens(element);
	return tokens.has(name) ||
		(isInQuirksMode(element) && hasFoldedToken(tokens, name));
}

/** Whether the element has the id, in any case on a quirks-mode page. */
export function hasId(element: Element, id: string): boolean {
	return isSameId(element, getAttributeValue(element, "id"), id);
}

function isSameId(element: Element, value: string | null, id: string): boolean {
	return value === id || (
		value !== null &&
		isInQuirksMode(element) &&
		toASCIILowercase(value) === toASCIILowercase(id)
	);
}

function hasFoldedToken(tokens: Iterable<string>, name: string): boolean {
	const folded = toASCIILowercase(name);
	for (const token of tokens) {
		if (toASCIILowercase(token) === folded) {
			return true;
		}
	}
	return false;
}

// Compared case-insensitively on an HTML element in an HTML document
// when the selector does not state its own case sensitivity.
const CASE_INSENSITIVE_ATTRIBUTES: ReadonlySet<string> = new Set([
	"accept",
	"accept-charset",
	"align",
	"alink",
	"axis",
	"bgcolor",
	"charset",
	"checked",
	"clear",
	"codetype",
	"color",
	"compact",
	"declare",
	"defer",
	"dir",
	"direction",
	"disabled",
	"enctype",
	"face",
	"frame",
	"frameborder",
	"hreflang",
	"http-equiv",
	"lang",
	"language",
	"link",
	"media",
	"method",
	"multiple",
	"nohref",
	"noresize",
	"noshade",
	"nowrap",
	"readonly",
	"rel",
	"rev",
	"rules",
	"scope",
	"scrolling",
	"selected",
	"shape",
	"target",
	"text",
	"type",
	"valign",
	"valuetype",
	"vlink",
]);

const ATTRIBUTE_OPERATORS = new Set(["=", "~=", "|=", "^=", "$=", "*="]);

// The attribute values, in no namespace, read in place of some elements'
// own while a restyle asks what a selector matched before a batch of
// changes to them.
let attributesBefore: ReadonlyMap<object, ReadonlyMap<string, string | null>> |
	null = null;

// The nodes matching reads and what it reads of each, in turn, while a
// test traces them. Of a node: `.name`, `#name` and `@name` for a class,
// an id and an attribute, `:name` for a state, `empty`, and for where its
// children stand, `kids:start` and `kids:end` for a child's count from
// either end, `kids:prev` and `kids:next` for the one beside it. `under:` goes
// before what a :has() reads below the node, `after:` before what one
// reads of its later siblings and below them, and `child:` before what
// an `of S` list reads of its children.
let matchReads: unknown[] | null = null;

// Where a match read the document beyond the element matched: above it,
// its earlier siblings, under it or its later siblings, as a :has()
// does, and the siblings an `of S` list counts. READ_FILTERED is for the
// classes and ids above it alone, which the ancestor filter read to
// reject a rule, and READ_ELSEWHERE for an element at none of these.
// Whatever a match within the match read counts too, so two places
// together may stand for anywhere.
export const READ_ABOVE = 1;
export const READ_BEFORE = 2;
export const READ_UNDER = 4;
export const READ_AFTER = 8;
export const READ_SIBLINGS = 16;
export const READ_FILTERED = 32;
export const READ_ELSEWHERE = 64;

let placesRead = 0;

/** The places read since the last call, which starts the count again. */
export function takePlacesRead(): number {
	const read = placesRead;
	placesRead = 0;
	return read;
}

export function addPlacesRead(places: number): void {
	if (import.meta.litest) {
		placesRead |= places;
	}
}

/** Makes `reads` the list matches note their reads in, and returns the one it replaces. */
export function beginMatchReads(reads: unknown[] | null): unknown[] | null {
	const outer = matchReads;
	matchReads = reads;
	return outer;
}

export function endMatchReads(outer: unknown[] | null): void {
	matchReads = outer;
}

// What the simple selector a compound's test was compiled from reads.
function getTestRead(
	part: CSSTree.SelectorNode,
	compound: CompiledCompound,
): string {
	switch (part.type) {
		case "AttributeSelector":
			return `@${compound.attributes.at(-1)}`;
		case "PseudoClassSelector":
			return `:${pseudoName(String(part.name ?? ""))}`;
		default:
			return "";
	}
}

function noteTestRead(element: Element, read: string | undefined): void {
	if (matchReads === null || read === undefined || read === "") {
		return;
	}
	if (read[0] !== ":") {
		matchReads.push(element, read);
		return;
	}
	for (const each of getOwnReads(read.slice(1))) {
		matchReads.push(
			each.startsWith("kids:") ? getParentNode(element) ?? element : element,
			each,
		);
	}
}

function addNamedReads(list: CompiledComplex[], reads: Set<string>): void {
	for (const complex of list) {
		for (const compound of complex.compounds) {
			for (const id of compound.ids) {
				reads.add(`#${id}`);
			}
			for (const name of compound.classes) {
				reads.add(`.${name}`);
			}
			for (const read of compound.reads ?? []) {
				if (read !== "") {
					reads.add(read);
				}
			}
			for (const {args} of compound.pseudoClasses) {
				if (args !== null) {
					addNamedReads(args, reads);
				}
			}
		}
	}
}

// What an argument reads of the nodes it is matched against, filed on
// the one node a change to any of them is looked up from.
function noteArgumentReads(
	node: Node,
	prefix: string,
	list: CompiledComplex[],
): void {
	if (matchReads === null || list.length === 0) {
		return;
	}
	const reads = new Set<string>(prefix === "child:" ? [] : ["*"]);
	addNamedReads(list, reads);
	for (const read of reads) {
		matchReads.push(node, `${prefix}${read}`);
	}
}

/** Runs `read` with the attributes the elements had before. */
export function readingAttributesBefore<T>(
	values: ReadonlyMap<object, ReadonlyMap<string, string | null>>,
	read: () => T,
): T {
	const outer = attributesBefore;
	attributesBefore = values;
	try {
		return read();
	} finally {
		attributesBefore = outer;
	}
}

// What the element's attribute was before, or undefined when it is read
// as it is.
function readBefore(element: Element, name: string): string | null | undefined {
	return attributesBefore === null
		? undefined
		: attributesBefore.get(element)?.get(name);
}

function compileAttribute(
	part: CSSTree.SelectorNode,
	compound: CompiledCompound,
	compiling: Compiling,
): void {
	const qualified = (part.name as {name?: string} | undefined)?.name;
	const {namespace, local} = qualifiedName(
		String(qualified ?? ""),
		compiling.namespaces,
		true,
	);
	if (local === null) {
		throw new SelectorError("an attribute selector names an attribute");
	}
	const folded = toASCIILowercase(local);
	compound.attributes.push(folded);
	const flags = part.flags == null ? "" : toASCIILowercase(String(part.flags));
	if (flags !== "" && flags !== "i" && flags !== "s") {
		throw new SelectorError(`unknown attribute flag ${flags}`);
	}
	// Read the attribute the way HTML reads a name. An HTML element in an
	// HTML document lowercases its attribute names.
	const read = (element: Element): string | null => {
		if (namespace == null) {
			const before = readBefore(element, folded);
			if (before !== undefined) {
				return before;
			}
		}
		const fold =
			getNamespace(element) === HTML_NAMESPACE && isHTMLNode(element);
		const attributes = getAttributeList(element);
		for (let index = 0; index < attributes.length; index++) {
			const attribute = attributes[index];
			if (namespace !== undefined && attribute.namespace !== namespace) {
				continue;
			}
			const name = attribute.localName;
			if (
				name === local ||
				(fold &&
					name.length === local.length &&
					toASCIILowercase(name) === folded)
			) {
				return attribute.value;
			}
		}
		return null;
	};
	const operator = part.matcher ?? null;
	if (operator === null) {
		compound.tests.push((element) => read(element) !== null);
		return;
	}
	if (!ATTRIBUTE_OPERATORS.has(operator)) {
		throw new SelectorError(`unknown attribute operator ${operator}`);
	}
	const raw = part.value;
	let wanted: string;
	if (raw && raw.type === "String") {
		wanted = String(raw.value ?? "");
	} else if (raw && raw.type === "Identifier") {
		wanted = CSSTree.ident.decode(String(raw.name ?? ""));
	} else {
		throw new SelectorError("an attribute selector compares to one value");
	}
	const foldedWanted = toASCIILowercase(wanted);
	compound.tests.push((element) => {
		const value = read(element);
		if (value === null) {
			return false;
		}
		const insensitive =
			flags === "i" ||
			(flags === "" &&
				getNamespace(element) === HTML_NAMESPACE &&
				isHTMLNode(element) &&
				CASE_INSENSITIVE_ATTRIBUTES.has(folded));
		const subject = insensitive ? toASCIILowercase(value) : value;
		const target = insensitive ? foldedWanted : wanted;
		switch (operator) {
			case "=":
				return subject === target;
			case "~=":
				// A value with whitespace in it, or an empty value, is in no
				// list.
				if (target === "" || /[\t\n\f\r ]/.test(target)) {
					return false;
				}
				return splitOnASCIIWhitespace(subject).includes(target);
			case "|=":
				return subject === target || subject.startsWith(`${target}-`);
			case "^=":
				return target !== "" && subject.startsWith(target);
			case "$=":
				return target !== "" && subject.endsWith(target);
			default:
				return target !== "" && subject.includes(target);
		}
	});
}

// The pseudo-classes that take no argument and test the element alone,
// or with the match state.
const PSEUDO_CLASS_TESTS: Readonly<Record<string, Predicate>> = {
	scope: (element, state) => element === state.scope,
	root: (element) => {
		const parent = getParentNode(element);
		return parent !== null && getNodeType(parent) === DOCUMENT_NODE;
	},
	empty: isEmpty,
	"first-child": (element) => getPreviousElement(element) === null,
	"last-child": (element) => getNextElement(element) === null,
	"only-child": (element) =>
		getPreviousElement(element) === null && getNextElement(element) === null,
	"first-of-type": (element, state) =>
		getOfTypeIndex(element, false, state) === 1,
	"last-of-type": (element, state) =>
		getOfTypeIndex(element, true, state) === 1,
	"only-of-type": (element, state) =>
		getOfTypeIndex(element, false, state) === 1 &&
		getOfTypeIndex(element, true, state) === 1,
	link: isHyperlink,
	"any-link": isHyperlink,
	// A terminal has never recorded a visited link, and answering would
	// leak history even if it had.
	visited: matchNothing,
	target: (element) => isTargetElement(element),
	hover: (element) => isHovered(element),
	// Between a mouse press and its release, which a terminal's mouse
	// reporting sends apart.
	active: (element) => isActive(element),
	focus: (element) => hasFocus(element),
	"focus-visible": (element) => isFocusVisible(element),
	"focus-within": (element) => hasFocusWithin(element),
	// A dialog shown modally, or an element in fullscreen.
	modal: (element) =>
		isModalDialog(element) || isFullscreenElement(element),
	"popover-open": (element) => isShowingPopover(element),
	"-termdom-native-appearance": (element) =>
		readUsedAppearance(element) === "native",
	"-termdom-primitive-appearance": (element) =>
		readUsedAppearance(element) === "primitive",
	"-termdom-page-focus-style": (element) => readPageFocusStyle(element),
	"-termdom-blank-button": (element) => isBlankButton(element),
	fullscreen: (element) => isFullscreenElement(element),
	defined: (element) => isDefinedElement(element),
	open: (element) => isOpenElement(element),
	closed: (element) => canOpen(element) && !isOpenElement(element),
	checked: (element) => isCheckedControl(element),
	indeterminate: (element) => isIndeterminateControl(element),
	"low-value": (element) => isMeterValue(element, "low"),
	"high-value": (element) => isMeterValue(element, "high"),
	"optimal-value": (element) => getMeterLevel(element) === "optimum",
	"-moz-meter-optimum": (element) =>
		getMeterLevel(element) === "optimum",
	"-moz-meter-sub-optimum": (element) =>
		getMeterLevel(element) === "suboptimum",
	"-moz-meter-sub-sub-optimum": (element) =>
		getMeterLevel(element) === "even-less-good",
	"placeholder-shown": (element) => isPlaceholderShown(element),
	default: (element) => isDefaultControl(element),
	disabled: (element) => isActuallyDisabled(element),
	enabled: (element) =>
		isDisableable(element) && !isActuallyDisabled(element),
	valid: (element) => getValidityMatch(element) === "valid",
	invalid: (element) => getValidityMatch(element) === "invalid",
	"user-valid": (element) => getUserValidityMatch(element) === "valid",
	"user-invalid": (element) =>
		getUserValidityMatch(element) === "invalid",
	"in-range": (element) => getRangeMatch(element) === "in",
	"out-of-range": (element) => getRangeMatch(element) === "out",
	required: (element) =>
		isRequirable(element) && getAttributeValue(element, "required") !== null,
	optional: (element) =>
		isRequirable(element) && getAttributeValue(element, "required") === null,
	"read-only": (element) => !isMutable(element),
	"read-write": isMutable,
};

// The states few elements are in, which many rules ask for. Each is a bit, by
// its place here.
const RARE_STATES: ReadonlyArray<[string, (element: Element) => boolean]> = [
	["visited", matchNothing],
	["hover", isHovered],
	["active", isActive],
	["focus", hasFocus],
	["focus-visible", isFocusVisible],
	["focus-within", hasFocusWithin],
];

/** The rare states an element is in, as bits. */
export function getRareStates(element: Element): number {
	let states = 0;
	for (let index = 0; index < RARE_STATES.length; index++) {
		if (RARE_STATES[index][1](element)) {
			states |= 1 << index;
		}
	}
	return states;
}

/** The rare states an element must be in to match the compound, as bits. */
export function getRequiredStates(compound: CompiledCompound): number {
	let states = 0;
	for (const {name} of compound.pseudoClasses) {
		const index = RARE_STATES.findIndex(([state]) => state === name);
		if (index !== -1) {
			states |= 1 << index;
		}
	}
	return states;
}

function compilePseudoClass(
	part: CSSTree.SelectorNode,
	compound: CompiledCompound,
	compiling: Compiling,
): void {
	const name = pseudoName(String(part.name ?? ""));
	const args = getChildren(part);
	const pseudoClass: CompiledPseudoClass = {name, args: null};
	compound.pseudoClasses.push(pseudoClass);
	if (LEGACY_PSEUDO_ELEMENTS.has(name) && !PSEUDO_CLASSES.has(name)) {
		compilePseudoElement(part, compound, compiling);
		return;
	}
	if (
		!PSEUDO_CLASSES.has(name) ||
		(INTERNAL_PSEUDO_CLASSES.has(name) && !compiling.internal)
	) {
		throw new SelectorError(`unknown pseudo-class :${name}`);
	}
	if (!FUNCTIONAL_PSEUDO_CLASSES.has(name) && args.length !== 0) {
		throw new SelectorError(`:${name} takes no argument`);
	}
	if (
		FUNCTIONAL_PSEUDO_CLASSES.has(name) && args.length === 0 && name !== "host"
	) {
		throw new SelectorError(`:${name} takes an argument`);
	}
	switch (name) {
		case "is":
		case "where": {
			const inner = compileForgiving(args, compiling);
			pseudoClass.args = inner;
			compound.tests.push((element, state) =>
				inner.some((complex) => matchComplex(complex, element, state, false)),
			);
			return;
		}
		case "not": {
			const inner = compileArgumentList(args, compiling, false);
			pseudoClass.args = inner;
			compound.tests.push(
				(element, state) =>
					!inner.some((complex) =>
						matchComplex(complex, element, state, false),
					),
			);
			return;
		}
		case "has": {
			const inner = compileArgumentList(args, compiling, true, true);
			pseudoClass.args = inner;
			// Without :scope, whose meaning changes with each query, the
			// answer depends only on the anchor and the document, so a caller
			// can keep it for as long as the document is unchanged.
			const cacheable = !args.some(mentionsScope);
			compound.tests.push((element, state) =>
				hasMatch(inner, element, state, cacheable),
			);
			return;
		}
		case "host":
		case "host-context": {
			compound.host = true;
			const inner = args.length === 0
				? null
				: compileArgumentList(args, compiling, false);
			pseudoClass.args = inner;
			const context = name === "host-context";
			compound.tests.push((element, state) => {
				const shadow = state.shadow;
				if (shadow === null || getShadowHost(shadow) !== element) {
					return false;
				}
				if (inner === null) {
					return true;
				}
				const outer = {...state, shadow: null};
				if (!context) {
					return inner.some((complex) =>
						matchComplex(complex, element, outer, false),
					);
				}
				// Every element above the host is tried, with no step to show.
				if (import.meta.litest) {
					placesRead |= READ_ABOVE;
				}
				for (
					let node: Element | null = element;
					node !== null;
					node = parentElement(node)
				) {
					if (
						inner.some((complex) => matchComplex(complex, node!, outer, false))
					) {
						return true;
					}
				}
				return false;
			});
			return;
		}
		case "nth-child":
		case "nth-last-child":
		case "nth-of-type":
		case "nth-last-of-type":
			compound.tests.push(compileNth(pseudoClass, args, compiling));
			return;
		case "lang":
			compound.tests.push(compileLang(args));
			return;
		case "dir":
			compound.tests.push(compileDir(args));
			return;
		case "heading": {
			// Bare, any heading. With arguments, a heading at one of the
			// listed levels (selectors-5 §7.4).
			if (args.length === 0) {
				compound.tests.push((element) => getHeadingLevel(element) !== null);
				return;
			}
			const levels = getIntegerArguments(args, "heading");
			compound.tests.push((element) => {
				const level = getHeadingLevel(element);
				return level !== null && levels.includes(level);
			});
			return;
		}
		case "state": {
			const wanted = getIdentifierArgument(args, "state");
			compound.tests.push((element) => hasCustomState(element, wanted));
			return;
		}
		default:
			// A pseudo-class the table leaves out names a state this user agent
			// never enters: a media element's buffering, a page box's side, a
			// spatial navigation target, and autofill.
			compound.tests.push(PSEUDO_CLASS_TESTS[name] ?? matchNothing);
	}
}

// An identifier is what the argument has to be written as: `1` is a
// number however it is read. What its escapes spell is another matter,
// and can be anything, so `a\.b` names "a.b".
const CSS_IDENTIFIER =
	/^(?:--|-?(?:[a-zA-Z_\u0080-\uFFFF]|\\[^\n]))(?:[\w\u0080-\uFFFF-]|\\[^\n])*$/;

/** The name a `::part()`, `::highlight()` or `:state()` was written with. */
function getIdentifierArgument(
	args: CSSTree.SelectorNode[],
	name: string,
): string {
	const text = args
		.map((argument) =>
			argument.type === "Raw"
				? String((argument as {value?: string}).value ?? "")
				: argument.type === "Identifier" ? String(argument.name ?? "") : " ",
		)
		.join("")
		.trim();
	if (!CSS_IDENTIFIER.test(text)) {
		throw new SelectorError(`:${name} takes one identifier`);
	}
	return CSSTree.ident.decode(text);
}

/** One or more identifiers, as `::part(option highlighted)` is written. */
function getIdentifierListArgument(
	args: CSSTree.SelectorNode[],
	name: string,
): string[] {
	const words = args
		.map((argument) =>
			argument.type === "Raw"
				? String((argument as {value?: string}).value ?? "")
				: argument.type === "Identifier" ? String(argument.name ?? "") : " ",
		)
		.join("")
		.trim()
		.split(/\s+/);
	if (!words.every((word) => CSS_IDENTIFIER.test(word))) {
		throw new SelectorError(`::${name} takes identifiers`);
	}
	return words.map((word) => CSSTree.ident.decode(word));
}

/** A comma-separated list of integers, as `:heading(1, 2)` is written. */
function getIntegerArguments(
	args: CSSTree.SelectorNode[],
	name: string,
): number[] {
	const text = args
		.map((argument) =>
			argument.type === "Raw"
				? String((argument as {value?: string}).value ?? "")
				: CSSTree.generate(argument as never),
		)
		.join("");
	const items = text.split(",").map((item) => item.trim());
	if (items.some((item) => !/^\+?\d+$/.test(item))) {
		throw new SelectorError(`:${name} takes a list of integers`);
	}
	return items.map(Number);
}

// How deep functional pseudo-classes nest, which is deeper than rules do.
const MAX_SELECTOR_DEPTH = 64;

// What the arguments of a functional pseudo-class compile under.
function nest(compiling: Compiling): Compiling {
	const depth = (compiling.depth ?? 0) + 1;
	if (depth > MAX_SELECTOR_DEPTH) {
		throw new SelectorError("a selector nests only so deep");
	}
	return {...compiling, nested: true, depth};
}

/** Drops the branches that do not parse. */
function compileForgiving(
	args: CSSTree.SelectorNode[],
	compiling: Compiling,
): CompiledComplex[] {
	const compiled: CompiledComplex[] = [];
	const inside = nest(compiling);
	for (const argument of args) {
		const selectors = argument.type === "SelectorList"
			? getChildren(argument)
			: [argument];
		for (const selector of selectors) {
			if (selector.type !== "Selector") {
				continue;
			}
			try {
				compiled.push(compileComplex(selector, inside, false));
			} catch (_err) {
				// A forgiving selector list keeps the branches it can parse.
			}
		}
	}
	return compiled;
}

/** One bad branch invalidates the whole list. */
function compileArgumentList(
	args: CSSTree.SelectorNode[],
	compiling: Compiling,
	relative: boolean,
	anchored = false,
): CompiledComplex[] {
	const compiled: CompiledComplex[] = [];
	const inside = nest(compiling);
	for (const argument of args) {
		const selectors = argument.type === "SelectorList"
			? getChildren(argument)
			: [argument];
		for (const selector of selectors) {
			if (selector.type !== "Selector") {
				throw new SelectorError("a selector list holds selectors");
			}
			compiled.push(compileComplex(selector, inside, relative, anchored));
		}
	}
	if (compiled.length === 0) {
		throw new SelectorError("a selector list selects something");
	}
	return compiled;
}

function compilePseudoElement(
	part: CSSTree.SelectorNode,
	compound: CompiledCompound,
	compiling: Compiling,
): CompiledPseudoElement {
	const name = pseudoName(String(part.name ?? ""));
	if (!PSEUDO_ELEMENTS.has(name)) {
		throw new SelectorError(`unknown pseudo-element ::${name}`);
	}
	const args = getChildren(part);
	if (!FUNCTIONAL_PSEUDO_ELEMENTS.has(name)) {
		if (args.length !== 0) {
			throw new SelectorError(`::${name} takes no argument`);
		}
	} else if (args.length === 0) {
		throw new SelectorError(`::${name} takes an argument`);
	}
	const pseudoElement: CompiledPseudoElement = {
		name,
		argument: null,
		after: null,
		selects: null,
	};
	if (name === "slotted" || name === "part") {
		let test: Predicate;
		if (name === "slotted") {
			const inner = compileArgumentList(args, compiling, false);
			pseudoElement.selects = inner;
			test = (element, state) =>
				getSlotOf(element) !== null &&
				inner.some((complex) => matchComplex(complex, element, state, false));
		} else {
			const wanted = getIdentifierListArgument(args, "part");
			pseudoElement.argument = wanted.join(" ");
			test = (element) => {
				const names = getPartNames(element);
				return wanted.every((part) => names.includes(part));
			};
		}
		if (!compiling.pseudoElements) {
			compound.tests.push(matchNothing);
			return pseudoElement;
		}
		// The slotted element, or the part, is what the compound selects. What
		// is written before it describes the slot it landed in, or the host
		// whose tree the part lives in.
		compound.originTests = compound.tests;
		compound.tests = [test];
		if (import.meta.litest) {
			compound.originReads = compound.reads;
			compound.reads = [];
		}
		compound.pseudoElement = pseudoElement;
		compound.origin = name === "slotted"
			? (element) => getSlotOf(element)
			: (element) => getShadowHost(getRoot(element));
		return pseudoElement;
	}
	if (FUNCTIONAL_PSEUDO_ELEMENTS.has(name)) {
		pseudoElement.argument = getIdentifierArgument(args, name);
	}
	if (name === "picker" && pseudoElement.argument !== "select") {
		throw new SelectorError("::picker names the select it belongs to");
	}
	// Every other pseudo-element names a box the tree has no node for, so a
	// query over the tree never selects one.
	compound.tests.push(matchNothing);
	return pseudoElement;
}

// The pseudo-element a style rule's selector ends with, which only
// pseudo-classes may follow, read apart from the compound it is written
// on. The rule styles that pseudo-element of what the rest selects.
function compileTrailingPseudoElement(
	part: CSSTree.SelectorNode,
	after: CSSTree.SelectorNode[],
	compiling: Compiling,
): CompiledPseudoElement {
	const pseudoElement = compilePseudoElement(part, createCompound(), {
		...compiling,
		pseudoElements: false,
	});
	if (after.length > 0) {
		pseudoElement.after = compileCompound(after, compiling);
	}
	return pseudoElement;
}

function findTrailingPseudoElement(parts: CSSTree.SelectorNode[]): number {
	let index = parts.length - 1;
	while (index >= 0 && parts[index].type === "PseudoClassSelector") {
		index--;
	}
	return index >= 0 && parts[index].type === "PseudoElementSelector"
		? index
		: -1;
}

function compileNth(
	pseudoClass: CompiledPseudoClass,
	args: CSSTree.SelectorNode[],
	compiling: Compiling,
): Predicate {
	const name = pseudoClass.name;
	const nth = args.find((argument) => argument.type === "Nth");
	if (!nth) {
		throw new SelectorError(`:${name} takes an An+B`);
	}
	const step = readAnPlusB(nth.nth ?? null);
	const filter = nth.selector
		? compileArgumentList([nth.selector], compiling, false)
		: null;
	if (filter !== null && !name.endsWith("child")) {
		throw new SelectorError(`:${name} takes no "of" selector`);
	}
	pseudoClass.args = filter;
	const fromEnd = name === "nth-last-child" || name === "nth-last-of-type";
	const ofType = name === "nth-of-type" || name === "nth-last-of-type";
	return (element, state) => {
		if (getNodeType(element) !== ELEMENT_NODE) {
			return false;
		}
		let index: number;
		let count: number;
		if (filter !== null) {
			const counted = getFilteredSiblings(element, filter, state);
			index = counted.index.get(element) ?? -1;
			count = counted.elements.length;
		} else if (ofType) {
			const siblings = getTypeSiblings(element, state);
			index = siblings.indexOf(element);
			count = siblings.length;
		} else {
			const siblings = getSiblingIndex(element, state);
			index = siblings.index.get(element) ?? -1;
			count = siblings.elements.length;
		}
		if (index === -1) {
			return false;
		}
		return matchesAnPlusB(step, (fromEnd ? count - index - 1 : index) + 1);
	};
}

interface AnPlusB {
	a: number;
	b: number;
}

function readAnPlusB(node: CSSTree.SelectorNode | null): AnPlusB {
	if (node === null) {
		throw new SelectorError("An+B is a step and an offset");
	}
	if (node.type === "Identifier") {
		const keyword = toASCIILowercase(String(node.name ?? ""));
		if (keyword === "odd") {
			return {a: 2, b: 1};
		}
		if (keyword === "even") {
			return {a: 2, b: 0};
		}
		throw new SelectorError(`${keyword} is not an An+B`);
	}
	if (node.type !== "AnPlusB") {
		throw new SelectorError("An+B is a step and an offset");
	}
	const a = node.a == null ? 0 : readStep(node.a);
	const b = node.b == null ? 0 : Number(node.b);
	if (!Number.isFinite(a) || !Number.isFinite(b)) {
		throw new SelectorError("An+B counts in whole numbers");
	}
	return {a, b};
}

// `n`, `+n` and `-n` all mean a step of one.
function readStep(text: string): number {
	const trimmed = text.trim();
	if (trimmed === "" || trimmed === "+") {
		return 1;
	}
	if (trimmed === "-") {
		return -1;
	}
	return Number(trimmed);
}

function matchesAnPlusB(step: AnPlusB, position: number): boolean {
	if (step.a === 0) {
		return position === step.b;
	}
	const times = (position - step.b) / step.a;
	return Number.isInteger(times) && times >= 0;
}

// What `:link` and `:any-link` match: an `a` or `area` with an href. A
// `link` element points somewhere too, but HTML leaves it out.
// HTML's a and area with an href, and SVG's a with an href or the older
// xlink:href.
function isHyperlink(element: Element): boolean {
	const name = getLocalName(element);
	if (getNamespace(element) === HTML_NAMESPACE) {
		return (
			(name === "a" || name === "area") &&
			getAttributeValue(element, "href") !== null
		);
	}
	return (
		getNamespace(element) === SVG_NAMESPACE &&
		name === "a" &&
		(hasAttributeByName(element, "href") ||
			element.hasAttributeNS(XLINK_NAMESPACE, "href"))
	);
}

const DISABLEABLE = new Set([
	"button",
	"fieldset",
	"input",
	"optgroup",
	"option",
	"select",
	"textarea",
]);

function isDisableable(element: Element): boolean {
	return (
		(getNamespace(element) === HTML_NAMESPACE &&
			DISABLEABLE.has(getLocalName(element))) || isFormAssociatedCustom(element)
	);
}

function isRequirable(element: Element): boolean {
	if (getNamespace(element) !== HTML_NAMESPACE) {
		return false;
	}
	const name = getLocalName(element);
	if (name === "select" || name === "textarea") {
		return true;
	}
	if (name !== "input") {
		return false;
	}
	// The type property, which an unknown type reads as text.
	return REQUIRED_INPUT_TYPES.has((element as unknown as {type: string}).type);
}

// `:read-write`: a text control the user can type into, or anything an
// editing host contains.
function isMutable(element: Element): boolean {
	if (getNamespace(element) === HTML_NAMESPACE) {
		const name = getLocalName(element);
		if (name === "input" || name === "textarea") {
			const type = name === "input"
				? (element as unknown as {type: string}).type
				: "text";
			if (READONLY_INPUT_TYPES.has(type)) {
				return (
					getAttributeValue(element, "readonly") === null &&
					!isActuallyDisabled(element)
				);
			}
		}
	}
	for (
		let node: Element | null = element;
		node !== null;
		node = parentElement(node)
	) {
		const editable = getAttributeValue(node, "contenteditable");
		if (editable === null) {
			continue;
		}
		const value = toASCIILowercase(editable);
		if (value === "" || value === "true" || value === "plaintext-only") {
			return true;
		}
		if (value === "false") {
			return false;
		}
	}
	return false;
}

// The elements `:open` and `:closed` apply to.
function canOpen(element: Element): boolean {
	if (getNamespace(element) !== HTML_NAMESPACE) {
		return false;
	}
	const name = getLocalName(element);
	return (
		name === "details" ||
		name === "dialog" ||
		name === "select" ||
		name === "input"
	);
}

function isEmpty(element: Element): boolean {
	for (
		let child = getFirstChildNode(element);
		child !== null;
		child = getNextSiblingNode(child)
	) {
		if (getNodeType(child) === ELEMENT_NODE) {
			return false;
		}
		if (
			(getNodeType(child) === TEXT_NODE ||
				getNodeType(child) === CDATA_SECTION_NODE) &&
				(child.nodeValue ?? "") !== ""
		) {
			return false;
		}
	}
	return true;
}

// RFC 4647 extended filtering: `:lang(en)` matches `en-GB`, and a `*`
// in a range matches any run of subtags.
function compileLang(args: CSSTree.SelectorNode[]): Predicate {
	const ranges: string[] = [];
	for (const argument of args) {
		if (argument.type === "Operator") {
			continue;
		}
		if (argument.type === "String") {
			ranges.push(String(argument.value ?? ""));
		} else if (argument.type === "Identifier") {
			ranges.push(CSSTree.ident.decode(String(argument.name ?? "")));
		} else if (argument.type === "Raw") {
			for (const piece of String(
				(argument as {value?: string}).value ?? "",
			).split(",")) {
				const text = piece.trim();
				if (text !== "") {
					ranges.push(CSSTree.ident.decode(text));
				}
			}
		} else {
			throw new SelectorError(":lang takes language ranges");
		}
	}
	if (ranges.length === 0) {
		throw new SelectorError(":lang takes language ranges");
	}
	const folded = ranges.map((range) => toASCIILowercase(range));
	return (element) => {
		const language = getElementLanguage(element);
		if (language === null) {
			return false;
		}
		const tag = toASCIILowercase(language);
		return folded.some((range) => rangeMatchesTag(range, tag));
	};
}

// The nearest declaration above the element.
function getLanguageParent(node: Element): Element | null {
	const parent = getParentNode(node);
	if (parent === null) {
		return null;
	}
	return isElement(parent) ? parent : getShadowHost(parent);
}

// The nearest lang attribute, climbing out of a shadow tree into its host
// when the tree names none (HTML §3.2.6.2).
function getElementLanguage(element: Element): string | null {
	for (
		let node: Element | null = element;
		node !== null;
		node = getLanguageParent(node)
	) {
		const attributes = getAttributeList(node);
		for (let index = 0; index < attributes.length; index++) {
			const attribute = attributes[index];
			const namespace = attribute.namespace;
			if (
				attribute.localName === "lang" &&
				(namespace === null || namespace === XML_NAMESPACE)
			) {
				return attribute.value;
			}
		}
	}
	return null;
}

function rangeMatchesTag(range: string, tag: string): boolean {
	const wanted = range.split("-");
	const have = tag.split("-");
	if (wanted[0] !== "*" && wanted[0] !== have[0]) {
		return false;
	}
	let index = 1;
	for (let part = 1; part < wanted.length; part++) {
		const subtag = wanted[part];
		if (subtag === "*") {
			continue;
		}
		while (index < have.length && have[index] !== subtag) {
			// A range's subtag may skip over a tag's subtag, but never over a
			// singleton, which starts a private or extension sequence.
			if (have[index].length === 1) {
				return false;
			}
			index++;
		}
		if (index >= have.length) {
			return false;
		}
		index++;
	}
	return true;
}

function compileDir(args: CSSTree.SelectorNode[]): Predicate {
	const wanted = toASCIILowercase(getIdentifierArgument(args, "dir"));
	return (element) =>
		getNodeType(element) === ELEMENT_NODE &&
		getDirectionality(element) === wanted;
}

// How matching leftwards from a compound came out. A failure may rule
// out every earlier sibling or every ancestor, which ends the walk over
// them.
const MATCHES = 0;
const FAILS_HERE = 1;
const FAILS_ALL_SIBLINGS = 2;
const FAILS_ALL_ANCESTORS = 3;
type MatchResult =
	typeof MATCHES |
	typeof FAILS_HERE |
	typeof FAILS_ALL_SIBLINGS |
	typeof FAILS_ALL_ANCESTORS;

// Matches right to left.
function matchComplex(
	complex: CompiledComplex,
	element: Element,
	state: MatchState,
	featureless: boolean,
): boolean {
	return (
		matchFrom(
			complex,
			complex.compounds.length - 1,
			element,
			state,
			featureless,
		) === MATCHES
	);
}

// The element the compound describes when it matches, which the
// combinator to its left steps from, or null.
function matchCompound(
	compound: CompiledCompound,
	element: Element,
	state: MatchState,
	featureless: boolean,
): Element | null {
	if (featureless && !compound.host) {
		return null;
	}
	if (getNodeType(element) !== ELEMENT_NODE) {
		return null;
	}
	if (compound.origin === null && !matchNames(compound, element)) {
		return null;
	}
	const tests = compound.tests;
	for (let at = 0; at < tests.length; at++) {
		if (import.meta.litest) {
			noteTestRead(element, compound.reads?.[at]);
		}
		if (!tests[at](element, state)) {
			return null;
		}
	}
	if (compound.origin === null) {
		return element;
	}
	const origin = compound.origin(element, state);
	if (origin === null || !matchNames(compound, origin)) {
		return null;
	}
	const originTests = compound.originTests;
	for (let at = 0; at < originTests.length; at++) {
		if (import.meta.litest) {
			noteTestRead(origin, compound.originReads?.[at]);
		}
		if (!originTests[at](origin, state)) {
			return null;
		}
	}
	return origin;
}

// What a compound reads of where an element stands among its siblings.
export const SIBLING_BEFORE = 1;
export const SIBLINGS_BEFORE = 2;
export const SIBLING_AFTER = 4;
export const SIBLINGS_AFTER = 8;
export const NO_CHILDREN = 16;
// A sibling combinator in an argument, a combinator in one that is not
// :has()'s, and a sibling combinator in one of :has()'s own.
export const ARGUMENT_SIBLING = 32;
export const ARGUMENT_COMBINATOR = 64;
export const HAS_SIBLING = 128;
// A count of the siblings matching a selector, as :nth-child(2 of .a)
// makes, one from the end, and one made inside an argument.
export const COUNTS_MATCHING = 256;
export const COUNTS_MATCHING_FROM_END = 512;
export const COUNTS_IN_ARGUMENT = 1024;
// A compound, at any depth, that selects through ::slotted() or ::part()
// or ends with a pseudo-element.
export const THROUGH_PSEUDO_ELEMENT = 2048;
// A combinator written in an argument of :has().
export const HAS_COMBINATOR = 4096;
// A compound, at any depth, that selects through ::slotted().
export const THROUGH_SLOTTED = 8192;

// The pseudo-classes whose arguments are asked of the element itself, an
// argument of one compound with the compound's own keys.
const ASKED_OF_ELEMENT = new Set(["is", "where", "not"]);

const SIBLING_READS: Readonly<Record<string, number>> = {
	"first-child": SIBLING_BEFORE,
	"last-child": SIBLING_AFTER,
	"only-child": SIBLING_BEFORE | SIBLING_AFTER,
	"nth-child": SIBLINGS_BEFORE,
	"nth-last-child": SIBLINGS_AFTER,
	"first-of-type": SIBLINGS_BEFORE,
	"nth-of-type": SIBLINGS_BEFORE,
	"last-of-type": SIBLINGS_AFTER,
	"nth-last-of-type": SIBLINGS_AFTER,
	"only-of-type": SIBLINGS_BEFORE | SIBLINGS_AFTER,
	empty: NO_CHILDREN,
};

/**
 * A compound that holds a :has(), in a selector or an argument of one.
 * `keys` has a key of each way its element can match, or is null when a
 * way has none. `own` is whether that element is the one the compound
 * around it matches. `after` is whether an argument starts with a sibling
 * combinator, `descends` whether it then steps down, and `above` whether
 * one holds a selector with a combinator, or a :has() of its own.
 * `stylesSiblings` is for a sibling combinator after the compound,
 * `counted` for one in an `of S` list, and `untestable` for one whose
 * compound means something only in its tree.
 */
export interface HasHeld extends NamesRead {
	keys: string[] | null;
	own: boolean;
	after: boolean;
	descends: boolean;
	above: boolean;
	stylesSiblings: boolean;
	counted: boolean;
	untestable: boolean;
	states: string[];
}

/**
 * One way a compound can match: keys that name its element, every key the
 * element then has, with `:host` for a shadow host and `:root` for the
 * root, and whether its siblings were read.
 */
export interface MatchWay {
	keys: string[];
	required: string[];
	reads: boolean;
}

/**
 * What matching a compound reads of where elements stand, from a run of
 * its tests that takes every way each can come out. `ways` is null past
 * a bound. `others` are the keys of each other element an argument's
 * combinators lead to and read the siblings of, null for one with none.
 * `described` is false when the keys are of a host or a slot the element
 * is reached through.
 */
export interface SiblingPlaces extends NamesRead {
	// The keys tested on the compound's own element: its own, first, and
	// those of an :is() or :not() argument of one compound. And the keys
	// tested on any other element, but for those a :has() argument's own
	// compounds name, which its anchors answer for.
	self: string[];
	beyond: string[];
	// The keys named in a :has() or `of S` argument, at any depth.
	kept: string[];
	// The pseudo-classes tested anywhere but inside :has(), and those of
	// them tested on an element other than the compound's: in an argument
	// before its last compound, or in one not asked of the element, as an
	// `of S` list.
	outside: string[];
	away: string[];
	// The :has()es the compound holds, at any depth.
	held: HasHeld[];
	// Under test, every read a match can make, by where the node read
	// stands from the compound's element.
	reads: PlacedRead[];
	bits: number;
	ways: MatchWay[] | null;
	others: Array<string[] | null>;
	described: boolean;
	// What is read of the elements before a sibling combinator inside an
	// argument that is not :has()'s, and of the siblings a count matches.
	anchors: NamesRead;
	counted: NamesRead;
}

/**
 * Where a node a match reads stands from the element matched: the element
 * itself, an ancestor or a host above it, a sibling before it, what is
 * under it or after it among its siblings, which only a :has() on it
 * reads, any sibling, which an `of S` list reads, the slot it is assigned
 * to or what is above that, and anywhere else. `under-left` and
 * `after-left` are for a node reached by a step up from one under or
 * after the element, which may be under it still or above it.
 */
export type ReadPlace =
	"self" |
	"above" |
	"before" |
	"under" |
	"after" |
	"siblings" |
	"slot" |
	"anywhere" |
	"under-left" |
	"after-left";

/**
 * A read of a node at a place: `.name`, `#name` and `@name` for a class,
 * an id and an attribute, `:name` for a state, `kids:` and `empty` for
 * where the node stands among its siblings and whether it has children,
 * and `*` for whatever comes or goes there.
 */
export interface PlacedRead {
	place: ReadPlace;
	read: string;
}

// The pseudo-classes whose arguments are asked of the element itself, or
// for :has() of what is under it or after it.
const ARGUMENTS_READ = new Set([
	"is",
	"where",
	"not",
	"host",
	"host-context",
	"has",
]);

const PLACE_READS: Readonly<Record<string, readonly string[]>> = {
	"first-child": ["kids:prev"],
	"last-child": ["kids:next"],
	"only-child": ["kids:prev", "kids:next"],
	"nth-child": ["kids:start"],
	"nth-last-child": ["kids:end"],
	"first-of-type": ["kids:start"],
	"nth-of-type": ["kids:start"],
	"last-of-type": ["kids:end"],
	"nth-last-of-type": ["kids:end"],
	"only-of-type": ["kids:start", "kids:end"],
	empty: ["empty"],
};

/**
 * What a pseudo-class reads of the element it is tested on, its arguments
 * aside: where it stands, or the state by name.
 */
export function getOwnReads(name: string): readonly string[] {
	return PLACE_READS[name] ??
		(ARGUMENTS_READ.has(name) || name === "root" || name === "scope"
			? []
			: [`:${name}`]);
}

/** Where a node at `inner` from an element that is at `outer` stands. */
export function composePlaces(outer: ReadPlace, inner: ReadPlace): ReadPlace {
	if (outer === "self") {
		return inner;
	}
	if (inner === "self") {
		return outer;
	}
	switch (outer) {
		case "above":
			return inner === "above" ? "above" : "anywhere";
		case "before":
			return inner === "above" || inner === "before" || inner === "siblings"
				? inner
				: "anywhere";
		case "siblings":
			return inner === "above"
				? "above"
				: inner === "before" || inner === "siblings" ? "siblings" : "anywhere";
		case "under":
			return inner === "under" || inner === "after" || inner === "before"
				? "under"
				: inner === "above" || inner.endsWith("-left")
					? "under-left"
					: "anywhere";
		case "after":
			return inner === "under" || inner === "after"
				? "after"
				: inner === "above" || inner.endsWith("-left")
					? "after-left"
					: "anywhere";
		case "slot":
			return inner === "above" ? "slot" : "anywhere";
		case "under-left":
		case "after-left":
			return inner === "above" ? outer : "anywhere";
		default:
			return "anywhere";
	}
}

function addReadsFrom(
	target: PlacedRead[],
	outer: ReadPlace,
	reads: PlacedRead[],
): void {
	for (const {place, read} of reads) {
		target.push({place: composePlaces(outer, place), read});
	}
}

/** What matching the selector reads, by where it stands from the element asked. */
export function placeSelectorReads(complex: CompiledComplex): PlacedRead[] {
	return getArgumentPlaces(complex, false).reads;
}

/** The class, id and attribute keys tests read, and the pseudo-classes, at any depth. */
export interface NamesRead {
	names: string[];
	tested: string[];
}

function addNamesRead(target: NamesRead, read: NamesRead): void {
	target.names.push(...read.names);
	target.tested.push(...read.tested);
}

const MAX_MATCH_WAYS = 32;

export function isSiblingCombinator(
	combinator: Combinator | undefined,
): boolean {
	return combinator === "+" || combinator === "~";
}

// The keys every way has one of, or null when some way has none.
export function getNamingKeys(places: SiblingPlaces): string[] | null {
	if (!places.described || places.ways === null) {
		return null;
	}
	const keys: string[] = [];
	for (const way of places.ways) {
		if (way.keys.length === 0) {
			return null;
		}
		keys.push(...way.keys);
	}
	return keys;
}

// An id every way the compound can match has, or failing that a class,
// or the tag. Failing those one of each way, or null when a way has none.
function getGateKeys(places: SiblingPlaces): string[] | null {
	if (places.ways === null) {
		return null;
	}
	const gate = (keys: string[]): string | undefined =>
		keys.find((each) => each.startsWith("#")) ??
		keys.find((each) => each.startsWith(".")) ??
		keys.find((each) => /^[^:[]/.test(each));
	const ways = places.ways;
	const shared = gate(
		ways[0].required.filter((key) =>
			ways.every((way) => way.required.includes(key))),
	);
	if (shared !== undefined) {
		return [shared];
	}
	const keys: string[] = [];
	for (const {required} of ways) {
		const key = gate(required);
		if (key === undefined) {
			return null;
		}
		keys.push(key);
	}
	return keys;
}

export function countOwnKeys(compound: CompiledCompound): number {
	return compound.classes.length +
		compound.ids.length +
		compound.attributes.length;
}

function waysReadSiblings(places: SiblingPlaces): boolean {
	return places.ways === null || places.ways.some((way) => way.reads);
}

function markWaysRead(places: SiblingPlaces): void {
	if (places.ways !== null) {
		for (const way of places.ways) {
			way.reads = true;
		}
	}
}

// The last compound is the element the argument is asked of. Each one
// before it is another element. `relative` for an argument of :has(),
// whose own compounds are under its element or after it, where only
// what their arguments lead to can be anywhere.
function getArgumentPlaces(
	argument: CompiledComplex,
	relative: boolean,
): SiblingPlaces {
	const last = argument.compounds.length - 1;
	const places = copySiblingPlaces(getSiblingPlaces(argument.compounds[last]));
	if (isSiblingCombinator(argument.combinators[last - 1])) {
		markWaysRead(places);
	}
	// Each compound's reads from where it stands: for :has(), under the
	// element or after it, and otherwise a step before or above the last
	// for each combinator.
	if (relative) {
		places.beyond.push(
			...places.self.slice(countOwnKeys(argument.compounds[last])),
		);
	}
	const own = places.reads;
	const reads: PlacedRead[] = [];
	let place: ReadPlace = "self";
	const stood: ReadPlace[] = [];
	if (import.meta.litest) {
		if (relative) {
			place = isSiblingCombinator(argument.combinators[0]) ? "after" : "under";
			reads.push({place, read: "*"});
		}
		if (!relative || last > 0) {
			addReadsFrom(reads, place, own);
		}
		places.reads = reads;
		for (let index = last; index > 0; index--) {
			const combinator = argument.combinators[index - 1];
			if (isSiblingCombinator(combinator)) {
				reads.push({
					place,
					read: combinator === "+" ? "kids:prev" : "kids:start",
				});
			}
			if (!relative) {
				place = composePlaces(
					place,
					isSiblingCombinator(combinator) ? "before" : "above",
				);
			}
			stood[index - 1] = place;
		}
	}
	for (let index = 0; index < last; index++) {
		const other = getSiblingPlaces(argument.compounds[index]);
		if (import.meta.litest && (!relative || index > 0)) {
			addReadsFrom(reads, stood[index], other.reads);
		}
		for (const held of other.held) {
			places.held.push({
				...held,
				own: false,
				stylesSiblings:
					held.stylesSiblings ||
					(held.own && isSiblingCombinator(argument.combinators[index])),
			});
		}
		places.beyond.push(
			...other.beyond,
			...relative
				? other.self.slice(countOwnKeys(argument.compounds[index]))
				: other.self,
		);
		places.kept.push(...other.kept);
		places.outside.push(...other.outside);
		places.away.push(...other.outside);
		places.bits |= other.bits;
		places.others.push(...other.others);
		addNamesRead(places, other);
		addNamesRead(places.anchors, other.anchors);
		addNamesRead(places.counted, other.counted);
		if (isSiblingCombinator(argument.combinators[index])) {
			addNamesRead(places.anchors, other);
		}
		if (
			!relative &&
			(isSiblingCombinator(argument.combinators[index - 1]) ||
				waysReadSiblings(other))
		) {
			places.others.push(getNamingKeys(other));
		}
	}
	for (const combinator of argument.combinators) {
		if (isSiblingCombinator(combinator)) {
			places.bits |= ARGUMENT_SIBLING;
		}
	}
	return places;
}

/**
 * What a selector's trailing pseudo-element asks of the element it
 * selects: the pseudo-classes written after it, and what ::slotted()
 * selects among the elements assigned to the slot, as :is() would ask it.
 */
export function getAskedPlaces(
	pseudo: CompiledPseudoElement | null,
): SiblingPlaces | null {
	if (pseudo === null || (pseudo.after === null && pseudo.selects === null)) {
		return null;
	}
	const after = pseudo.after ?? createCompound();
	if (pseudo.selects === null) {
		return getSiblingPlaces(after);
	}
	const places = copySiblingPlaces(
		getSiblingPlaces({
			...after,
			pseudoClasses: [
				{name: "is", args: pseudo.selects},
				...after.pseudoClasses,
			],
		}),
	);
	places.bits |= THROUGH_PSEUDO_ELEMENT | THROUGH_SLOTTED;
	return places;
}

const NO_NAMES: NamesRead = {names: NONE, tested: NONE};

// Most of a compound's lists are empty, and a sheet has thousands of
// compounds.
function fitPlaces(places: SiblingPlaces): SiblingPlaces {
	const shareNames = (read: NamesRead): NamesRead =>
		read.names.length === 0 && read.tested.length === 0 ? NO_NAMES : read;
	return {
		...places,
		self: fitToLength(places.self),
		beyond: fitToLength(places.beyond),
		kept: fitToLength(places.kept),
		outside: fitToLength(places.outside),
		away: fitToLength(places.away),
		held: fitToLength(places.held),
		reads: fitToLength(places.reads),
		others: fitToLength(places.others),
		names: fitToLength(places.names),
		tested: fitToLength(places.tested),
		anchors: shareNames(places.anchors),
		counted: shareNames(places.counted),
	};
}

// A compound with no pseudo keeps no places of its own, to save memory, and
// is asked for them several times in a row as its rule is filed.
let lastPlainCompound: CompiledCompound | null = null;
let lastPlainPlaces: SiblingPlaces | null = null;

// Shared by every caller, which copies it to add to it.
export function getSiblingPlaces(compound: CompiledCompound): SiblingPlaces {
	if (compound === lastPlainCompound) {
		return lastPlainPlaces!;
	}
	let places = compound.siblingPlaces;
	if (places === null) {
		places = computeSiblingPlaces(compound);
		if (compound.pseudoClasses.length > 0 || compound.pseudoElement !== null) {
			places = compound.siblingPlaces = fitPlaces(places);
		} else {
			lastPlainCompound = compound;
			lastPlainPlaces = places;
		}
		if (import.meta.litest) {
			const freeze = (value: object): void => {
				for (const each of Object.values(value)) {
					if (typeof each === "object" && each !== null) {
						freeze(each);
					}
				}
				Object.freeze(value);
			};
			freeze(places);
		}
	}
	return places;
}

export function copySiblingPlaces(places: SiblingPlaces): SiblingPlaces {
	const copyNames = (names: NamesRead): NamesRead => ({
		names: [...names.names],
		tested: [...names.tested],
	});
	return {
		...places,
		self: [...places.self],
		beyond: [...places.beyond],
		kept: [...places.kept],
		outside: [...places.outside],
		away: [...places.away],
		held: places.held.map((held) => ({
			...held,
			names: [...held.names],
			tested: [...held.tested],
			keys: held.keys === null ? null : [...held.keys],
			states: [...held.states],
		})),
		reads: [...places.reads],
		ways: places.ways === null
			? null
			: places.ways.map((way) => ({
				keys: [...way.keys],
				required: [...way.required],
				reads: way.reads,
			})),
		others: places.others.map((keys) => keys === null ? null : [...keys]),
		names: [...places.names],
		tested: [...places.tested],
		anchors: copyNames(places.anchors),
		counted: copyNames(places.counted),
	};
}

// The places of a compound with no pseudo-class or pseudo-element, but for
// its keys.
const NAMES_ONLY: SiblingPlaces = {
	self: NONE,
	beyond: NONE,
	kept: NONE,
	outside: NONE,
	away: NONE,
	held: NONE,
	reads: NONE,
	bits: 0,
	ways: NONE,
	others: NONE,
	described: true,
	names: NONE,
	tested: NONE,
	anchors: NO_NAMES,
	counted: NO_NAMES,
};

function getSelfRead(key: string): PlacedRead {
	return {
		place: "self",
		read: key.startsWith("[") ? `@${key.slice(1, -1)}` : key,
	};
}

function computeSiblingPlaces(compound: CompiledCompound): SiblingPlaces {
	const keys: string[] = [];
	if (compound.tag !== null) {
		keys.push(compound.tag);
	}
	for (const name of compound.classes) {
		keys.push(`.${name}`);
	}
	for (const name of compound.ids) {
		keys.push(`#${name}`);
	}
	for (const name of compound.attributes) {
		keys.push(`[${name}]`);
	}
	if (compound.pseudoClasses.length === 0 && compound.pseudoElement === null) {
		const own = compound.tag === null ? keys : keys.slice(1);
		return {
			...NAMES_ONLY,
			self: own,
			names: own,
			reads: import.meta.litest ? own.map(getSelfRead) : NONE,
			ways: [{keys, required: keys, reads: false}],
			described: !compound.host,
		};
	}
	const places: SiblingPlaces = {
		self: compound.tag === null ? [...keys] : keys.slice(1),
		beyond: [],
		kept: [],
		outside: [],
		away: [],
		held: [],
		reads: [],
		bits:
			(compound.origin !== null || compound.pseudoElement !== null
				? THROUGH_PSEUDO_ELEMENT
				: 0) |
			(compound.pseudoElement?.name === "slotted" ? THROUGH_SLOTTED : 0),
		ways: [{keys, required: [...keys], reads: false}],
		others: [],
		described:
			compound.origin === null &&
			compound.pseudoElement === null &&
			!compound.host,
		names: compound.tag === null ? [...keys] : keys.slice(1),
		tested: [],
		anchors: {names: [], tested: []},
		counted: {names: [], tested: []},
	};
	if (import.meta.litest) {
		for (const key of places.names) {
			places.reads.push(getSelfRead(key));
		}
	}
	let asked: HasHeld | undefined;
	for (const {name, args} of compound.pseudoClasses) {
		places.tested.push(name);
		places.outside.push(name);
		const read = SIBLING_READS[name];
		if (read !== undefined) {
			places.bits |= read;
			markWaysRead(places);
		}
		if (name.startsWith("host")) {
			places.described = false;
		}
		if ((name === "host" || name === "root") && places.ways !== null) {
			for (const way of places.ways) {
				way.required.push(`:${name}`);
			}
		}
		if (import.meta.litest) {
			for (const each of getOwnReads(name)) {
				places.reads.push({place: "self", read: each});
			}
		}
		if (args === null || args.length === 0) {
			continue;
		}
		const inner = args.map((argument) =>
			getArgumentPlaces(argument, name === "has"));
		if (import.meta.litest) {
			// An `of S` list is asked of the siblings, and :host-context()
			// of the host and of what is above it.
			const counted = name === "nth-child" || name === "nth-last-child";
			if (counted || ARGUMENTS_READ.has(name)) {
				for (const each of inner) {
					addReadsFrom(places.reads, counted ? "siblings" : "self", each.reads);
					if (name === "host-context") {
						addReadsFrom(places.reads, "above", each.reads);
					}
				}
			}
		}
		const counts = name.startsWith("nth-");
		for (let index = 0; index < inner.length; index++) {
			const each = inner[index];
			places.kept.push(...each.kept);
			if (name === "has" || counts) {
				places.kept.push(...each.names);
			}
			places.beyond.push(...each.beyond);
			if (name === "has") {
				continue;
			}
			const lone = args[index].compounds;
			if (
				ASKED_OF_ELEMENT.has(name) &&
				lone.length === 1 &&
				lone[0].pseudoElement === null
			) {
				places.self.push(...each.self);
			} else {
				places.beyond.push(...each.self);
			}
		}
		if (name !== "has") {
			for (const each of inner) {
				places.outside.push(...each.outside);
				places.away.push(
					...ASKED_OF_ELEMENT.has(name) ? each.away : each.outside,
				);
			}
		}
		for (const each of inner) {
			for (const held of each.held) {
				places.held.push({
					...held,
					own:
						held.own && !counts && name !== "has" && !name.startsWith("host"),
					counted: held.counted || counts,
				});
			}
		}
		if (name === "has") {
			if (args.some(writesCombinator)) {
				places.bits |= HAS_COMBINATOR;
			}
			asked ??= {
				keys: null,
				own: true,
				after: false,
				descends: false,
				above: false,
				stylesSiblings: false,
				counted: false,
				untestable: compound.pseudoElement !== null,
				states: [],
				names: [],
				tested: [],
			};
			for (let index = 0; index < inner.length; index++) {
				const each = inner[index];
				const above =
					(each.bits & ARGUMENT_COMBINATOR) !== 0 || each.held.length > 0;
				asked.above ||= above;
				if (isSiblingCombinator(args[index].combinators[0])) {
					asked.after = true;
					asked.descends ||=
						above || !args[index].combinators.every(isSiblingCombinator);
				}
				asked.states.push(...each.tested);
			}
		}
		if (counts) {
			places.bits |= name.startsWith("nth-last-")
				? COUNTS_MATCHING | COUNTS_MATCHING_FROM_END
				: COUNTS_MATCHING;
		}
		for (let index = 0; index < inner.length; index++) {
			const each = inner[index];
			if ((each.bits & COUNTS_MATCHING) !== 0) {
				places.bits |= COUNTS_IN_ARGUMENT;
			}
			places.bits |= each.bits;
			if (name !== "has" && args[index].combinators.length > 0) {
				places.bits |= ARGUMENT_COMBINATOR;
			}
			addNamesRead(places, each);
			addNamesRead(places.counted, each.counted);
			if (counts) {
				addNamesRead(places.counted, each);
			}
			if (name !== "has") {
				addNamesRead(places.anchors, each.anchors);
			}
		}
		if (name === "has") {
			// Its arguments start from the element: what they name is under
			// it or after it.
			if (args.some((argument) =>
				argument.combinators.some(isSiblingCombinator))) {
				places.bits |= HAS_SIBLING;
				markWaysRead(places);
			}
		}
		for (const each of inner) {
			places.others.push(...each.others);
		}
		if (name === "has") {
			continue;
		}
		if (
			name === "is" ||
			name === "where" ||
			name === "nth-child" ||
			name === "nth-last-child"
		) {
			// The element matches one argument, with the keys of its way,
			// which name it where it has none of its own or there is no
			// other argument.
			const ways: MatchWay[] = [];
			for (const each of inner) {
				places.described &&= each.described;
				if (places.ways === null || each.ways === null) {
					places.ways = null;
					break;
				}
				for (const outer of places.ways) {
					for (const way of each.ways) {
						ways.push({
							keys: inner.length === 1 && !name.startsWith("nth-")
								? [...outer.keys, ...way.keys]
								: outer.keys.length > 0 ? outer.keys : way.keys,
							required: [...outer.required, ...way.required],
							reads: outer.reads || way.reads,
						});
					}
				}
			}
			if (places.ways !== null) {
				places.ways = ways.length > MAX_MATCH_WAYS ? null : ways;
			}
			continue;
		}
		// What :not() reads is read whichever way the element matched, and
		// names nothing the element has.
		if (inner.some(waysReadSiblings)) {
			markWaysRead(places);
		}
	}
	const selects = compound.pseudoElement?.selects ?? null;
	if (selects !== null) {
		// Asked of the element assigned to the slot, which the compound's
		// own keys describe nothing of.
		for (const argument of selects) {
			const each = getArgumentPlaces(argument, false);
			addNamesRead(places, each);
			addNamesRead(places.anchors, each.anchors);
			addNamesRead(places.counted, each.counted);
			places.outside.push(...each.outside);
			places.away.push(...each.outside);
			places.beyond.push(...each.self, ...each.beyond);
			places.kept.push(...each.kept);
			places.others.push(...each.others);
			places.bits |= each.bits;
			if (argument.combinators.length > 0) {
				places.bits |= ARGUMENT_COMBINATOR;
			}
			for (const held of each.held) {
				places.held.push({...held, own: false});
			}
		}
	}
	if (asked !== undefined) {
		asked.names = places.names;
		asked.tested = places.tested;
		asked.untestable ||= places.tested.some((name) =>
			name.startsWith("host"));
		places.held.push(asked);
	}
	// A :has() asked of this element is keyed by the innermost compound
	// around it that names a key on every way.
	let gate: string[] | null | undefined;
	for (const held of places.held) {
		if (held.own && held.keys === null) {
			if (gate === undefined) {
				gate = getGateKeys(places);
			}
			held.keys = gate;
		}
	}
	if (import.meta.litest) {
		const through = compound.pseudoElement;
		// What is written before ::slotted() or ::part() is tested of the
		// slot or the host.
		if (compound.origin !== null) {
			const own = places.reads;
			places.reads = [];
			addReadsFrom(
				places.reads,
				through !== null && through.name === "slotted" ? "slot" : "above",
				own,
			);
		}
		if (through !== null && through.selects !== null) {
			for (const each of through.selects) {
				places.reads.push(...placeSelectorReads(each));
			}
		}
		if (through !== null && through.after !== null) {
			places.reads.push(...getSiblingPlaces(through.after).reads);
		}
	}
	return places;
}

function matchFrom(
	complex: CompiledComplex,
	index: number,
	element: Element,
	state: MatchState,
	featureless: boolean,
): MatchResult {
	const result = matchStep(complex, index, element, state, featureless);
	const head = complex.heads?.[index];
	if (head !== undefined && !featureless) {
		fileAnswer(state, element, head, result === MATCHES);
	}
	return result;
}

function fileAnswer(
	state: MatchState,
	element: Element,
	key: CompiledComplex[] | CompiledComplex,
	matched: boolean,
): void {
	const {asked} = state;
	// An answer about the document as it was is not one it gives now.
	if (asked === null || attributesBefore !== null) {
		return;
	}
	asked.set(
		element,
		key,
		asked.get(element, key) | (matched ? DID_MATCH : DID_NOT_MATCH),
	);
}

function matchStep(
	complex: CompiledComplex,
	index: number,
	element: Element,
	state: MatchState,
	featureless: boolean,
): MatchResult {
	const subject = matchCompound(
		complex.compounds[index],
		element,
		state,
		featureless,
	);
	if (subject === null) {
		return FAILS_HERE;
	}
	if (index === 0) {
		return MATCHES;
	}
	const combinator = complex.combinators[index - 1];
	// Most of the elements a walk passes lack the next compound's names.
	const next = complex.compounds[index - 1];
	const named = complex.heads === null && next.origin === null ? next : null;
	if (import.meta.litest) {
		placesRead |= combinator === "+" || combinator === "~"
			? READ_BEFORE
			: READ_ABOVE;
	}
	switch (combinator) {
		case ">": {
			const step = getParentStep(subject, state);
			if (step === null) {
				return FAILS_ALL_ANCESTORS;
			}
			const result = matchFrom(
				complex,
				index - 1,
				step,
				state,
				getParentNode(subject) !== step,
			);
			return result === MATCHES || result === FAILS_ALL_ANCESTORS
				? result
				: FAILS_ALL_SIBLINGS;
		}
		case "+": {
			if (import.meta.litest) {
				matchReads?.push(getParentNode(subject) ?? subject, "kids:prev");
			}
			const sibling = getPreviousStep(subject, state);
			return sibling === null
				? FAILS_ALL_SIBLINGS
				: matchFrom(complex, index - 1, sibling, state, false);
		}
		case "~": {
			if (import.meta.litest) {
				matchReads?.push(getParentNode(subject) ?? subject, "kids:start");
			}
			for (
				let sibling = getPreviousStep(subject, state);
				sibling !== null;
				sibling = getPreviousElement(sibling)
			) {
				if (named !== null && !matchNames(named, sibling)) {
					continue;
				}
				const result = matchFrom(complex, index - 1, sibling, state, false);
				if (result !== FAILS_HERE) {
					return result;
				}
			}
			return FAILS_ALL_SIBLINGS;
		}
		default: {
			let below = subject;
			for (
				let step = getParentStep(subject, state);
				step !== null;
				below = step, step = getParentStep(step, state)
			) {
				if (named !== null && !matchNames(named, step)) {
					continue;
				}
				const result = matchFrom(
					complex,
					index - 1,
					step,
					state,
					getParentNode(below) !== step,
				);
				if (result === MATCHES || result === FAILS_ALL_ANCESTORS) {
					return result;
				}
			}
			return FAILS_ALL_ANCESTORS;
		}
	}
}

// In a shadow tree the step up ends at the featureless host. Nothing above
// the host is in the tree the selector was written for. The host is the
// one step that is not the element's parent node. Returns no object, as a
// page's rules take millions of steps to restyle it.
function getParentStep(element: Element, state: MatchState): Element | null {
	if (state.shadow !== null && getShadowHost(state.shadow) === element) {
		return null;
	}
	const parent = getParentNode(element);
	if (parent === null) {
		return null;
	}
	if (isElement(parent)) {
		return parent;
	}
	// A selector written in a shadow tree can reach the host above it, and
	// the host is featureless. Only `:host` and its two functional forms can
	// match it.
	if (state.shadow !== null && parent === state.shadow) {
		return getShadowHost(parent);
	}
	return null;
}

// The host is the root of its shadow tree, so it has no siblings there.
function getPreviousStep(element: Element, state: MatchState): Element | null {
	return state.shadow !== null && getShadowHost(state.shadow) === element
		? null
		: getPreviousElement(element);
}

// The search space is the anchor's subtree for a selector reaching
// down, and its following siblings' subtrees for one reaching across.
// That is why `li:has(~ li.x)` never counts the `li.x` it was asked
// about.
function hasMatch(
	inner: CompiledComplex[],
	element: Element,
	state: MatchState,
	cacheable: boolean,
): boolean {
	// Asked of the host from inside its shadow tree, :has() searches that
	// tree, and the answer is not the one a light-tree rule would get.
	const hostOfShadow =
		state.shadow !== null && getShadowHost(state.shadow) === element;
	if (import.meta.litest) {
		noteArgumentReads(
			element,
			"under:",
			inner.filter((complex) => !isSiblingCombinator(complex.combinators[0])),
		);
		noteArgumentReads(
			element,
			"after:",
			inner.filter((complex) => isSiblingCombinator(complex.combinators[0])),
		);
	}
	if (import.meta.litest) {
		for (const complex of inner) {
			const first = complex.combinators[0];
			placesRead |= first === "+" || first === "~" ? READ_AFTER : READ_UNDER;
		}
	}
	const store = cacheable && !hostOfShadow ? state.hasResults : null;
	const known = store?.get(element, inner) ?? 0;
	if (known !== 0) {
		return known === DID_MATCH;
	}
	const result = findHasMatch(inner, element, state);
	fileAnswer(
		state,
		element,
		cacheable && !hostOfShadow ? inner : NOT_KEPT,
		result,
	);
	store?.set(element, inner, result ? DID_MATCH : DID_NOT_MATCH);
	return result;
}

/**
 * Whether any answer the element gave is another now: those of its
 * `:has()` arguments, or of its heads. The answers kept are then the ones
 * it gives now, with those asking came to need, of it or of an element
 * above it. `touched` is what came and what was given other names, where
 * nothing else changed since but children that went.
 */
export function answersChanged(
	element: Element,
	asked: AnswerStore,
	of: "has" | "heads",
	options: MatchOptions,
	touched: TouchedElements | null = null,
): boolean {
	const state = createMatchState(options);
	let changed = false;
	for (const [key, given] of asked.getAll(element)) {
		const isHas = Array.isArray(key);
		if (isHas !== (of === "has") || key === NOT_KEPT) {
			continue;
		}
		const matches = !isHas
			? matchComplex(key, element, state, false)
			: given === DID_NOT_MATCH &&
				touched !== null &&
				key.every((complex) => complex.namesOnly)
				? matchesTouched(key, element, state, touched)
				: findHasMatch(key, element, state);
		const now = matches ? DID_MATCH : DID_NOT_MATCH;
		if (given !== now) {
			asked.set(element, key, now);
			changed = true;
		}
	}
	// Read last, since asking again can file it.
	return changed || (of === "has" && asked.get(element, NOT_KEPT) !== 0);
}

/**
 * The elements a change touched, by each node above them, and null for each
 * of them. None is under another.
 */
export type TouchedElements = Map<globalThis.Node, Element[] | null>;

function matchesTouched(
	inner: CompiledComplex[],
	anchor: Element,
	state: MatchState,
	touched: TouchedElements,
): boolean {
	// What else was touched under the anchor is not listed where the anchor
	// is in one of these.
	for (
		let node: globalThis.Node | null = anchor;
		node !== null;
		node = node.parentNode
	) {
		if (touched.get(node) === null) {
			return findHasMatch(inner, anchor, state);
		}
	}
	const inside: MatchState = {...state, anchor};
	return touched.get(anchor)?.some((root) =>
		inner.some(
			(complex) =>
				matchComplex(complex, root, inside, false) ||
			matchesUnder(root, complex, inside),
		),
	) ?? false;
}

function findHasMatch(
	inner: CompiledComplex[],
	element: Element,
	state: MatchState,
): boolean {
	// The anchor is what a leading combinator hangs from. `:scope` is not
	// changed: inside `:has()` it still refers to whatever the query scoped
	// to.
	const inside: MatchState = {...state, anchor: element};
	const hostOfShadow =
		state.shadow !== null && getShadowHost(state.shadow) === element;
	for (let index = 0; index < inner.length; index++) {
		const complex = inner[index];
		const leading = complex.combinators[0] ?? " ";
		if (hostOfShadow) {
			// The host is the shadow tree's root, which has no siblings.
			if (
				leading !== "+" &&
				leading !== "~" &&
				matchesUnder(state.shadow as Node, complex, inside)
			) {
				return true;
			}
		} else if (leading === "+" || leading === "~") {
			// Each + takes one step, and a ~ any number, before the argument
			// steps down, if it does.
			const down = complex.combinators.findIndex((combinator) =>
				!isSiblingCombinator(combinator));
			const across = down === -1
				? complex.combinators
				: complex.combinators.slice(0, down);
			let steps = across.includes("~") ? Infinity : across.length;
			for (
				let sibling = getNextElement(element);
				sibling !== null && steps > 0;
				sibling = getNextElement(sibling), steps--
			) {
				if (
					down === -1
						? matchComplex(complex, sibling, inside, false)
						: matchesUnder(sibling, complex, inside)
				) {
					return true;
				}
			}
		} else if (matchesUnder(element, complex, inside)) {
			return true;
		}
	}
	return false;
}

export interface SiblingIndex {
	elements: Element[];
	index: Map<Element, number>;
	byType: Map<string, Element[]>;
}

interface FilteredSiblings {
	elements: Element[];
	index: Map<Element, number>;
	// What `:scope` and a relative selector meant when it was filtered.
	scope: Node | null;
	anchor: Node | null;
}

function getSiblingIndex(element: Element, state: MatchState): SiblingIndex {
	const parent = getParentNode(element);
	const key = parent ?? element;
	let siblings = state.siblings.get(key);
	if (siblings === undefined) {
		const elements = parent === null ? [element] : getElementChildren(parent);
		siblings = {
			elements,
			index: new Map(elements.map((child, i) => [child, i])),
			byType: new Map(),
		};
		state.siblings.set(key, siblings);
	}
	return siblings;
}

// The element's siblings that match an `of S` list, in order.
function getFilteredSiblings(
	element: Element,
	filter: CompiledComplex[],
	state: MatchState,
): FilteredSiblings {
	const siblings = getSiblingIndex(element, state);
	if (import.meta.litest) {
		placesRead |= READ_SIBLINGS;
		noteArgumentReads(getParentNode(element) ?? element, "child:", filter);
	}
	let filtered = state.filteredSiblings.get(siblings);
	if (filtered === undefined) {
		filtered = new Map();
		state.filteredSiblings.set(siblings, filtered);
	}
	let counted = filtered.get(filter);
	if (
		counted === undefined ||
		counted.scope !== state.scope ||
		counted.anchor !== state.anchor
	) {
		const elements = siblings.elements.filter((sibling) =>
			filter.some((complex) => matchComplex(complex, sibling, state, false)),
		);
		counted = {
			elements,
			index: new Map(elements.map((child, i) => [child, i])),
			scope: state.scope,
			anchor: state.anchor,
		};
		filtered.set(filter, counted);
	}
	return counted;
}

// The siblings of the element's type and namespace, in order.
function getTypeSiblings(element: Element, state: MatchState): Element[] {
	const siblings = getSiblingIndex(element, state);
	const key = `${getNamespace(element) ?? ""}|${getLocalName(element)}`;
	let ofType = siblings.byType.get(key);
	if (ofType === undefined) {
		ofType = siblings.elements.filter(
			(sibling) =>
				getLocalName(sibling) === getLocalName(element) &&
				getNamespace(sibling) === getNamespace(element),
		);
		siblings.byType.set(key, ofType);
	}
	return ofType;
}

function getPreviousElement(element: Element): Element | null {
	for (let node = getPreviousSiblingNode(element);
		node !== null;
		node = getPreviousSiblingNode(node)) {
		if (isElement(node)) {
			return node;
		}
	}
	return null;
}

function getNextElement(element: Element): Element | null {
	for (let node = getNextSiblingNode(element);
		node !== null;
		node = getNextSiblingNode(node)) {
		if (isElement(node)) {
			return node;
		}
	}
	return null;
}

function getOfTypeIndex(
	element: Element,
	fromEnd: boolean,
	state: MatchState,
): number {
	const siblings = getTypeSiblings(element, state);
	const index = siblings.indexOf(element);
	if (index === -1) {
		return 0;
	}
	return fromEnd ? siblings.length - index : index + 1;
}

// Keyed by text and the namespaces it was compiled against. A selector
// is compiled once and matched against everything.
const compiled = new Map<string, CompiledSelector | SelectorError>();

function getCacheKey(text: string, options: CompileOptions): string {
	const namespaces = options.namespaces;
	const map = namespaces == null
		? "-"
		: [...namespaces.prefixes]
			.map(([prefix, uri]) => `${prefix}=${uri}`)
			.sort()
			.join(" ");
	return `${namespaces?.default ?? ""} ${map} ${
		options.pseudoElements ? "p" : ""
	}${options.relative ? "r" : ""}${options.nesting ? "n" : ""}${
		options.internal ? "i" : ""
	} ${text}`;
}

/**
 * Throws a SelectorError for anything this engine rejects. The result is
 * cached, and so is the rejection.
 */
export function compileSelector(
	text: string,
	options: CompileOptions = {},
): CompiledSelector {
	const key = getCacheKey(text, options);
	let entry = compiled.get(key);
	if (entry === undefined) {
		try {
			const list = parseSelectorAST(text);
			if (list === null) {
				throw new SelectorError(`'${text}' is not a selector`);
			}
			entry = compileList(list, options);
		} catch (error) {
			entry = error instanceof SelectorError
				? error
				: new SelectorError(String((error as Error).message));
		}
		if (compiled.size > 8192) {
			compiled.clear();
		}
		compiled.set(key, entry);
	}
	if (entry instanceof SelectorError) {
		throw entry;
	}
	return entry;
}

export interface MatchOptions {

	// The node `:scope` refers to.
	scope?: Node | null;

	// The shadow root the selector was written in, for `:host`.
	shadow?: Node | null;

	// Where `:has()` answers are kept between matches, by a caller that
	// drops them whenever the document changes.
	hasResults?: AnswerStore | null;

	// Where every answer given that is kept is filed.
	asked?: AnswerStore | null;

	// Where each parent's children are kept between matches, by a caller
	// that drops them whenever the tree changes.
	siblings?: SiblingIndexes | null;

	// Where the siblings `of S` lists keep are, by a caller that drops them
	// whenever the document changes.
	filteredSiblings?: FilteredSiblingIndexes | null;
}

interface QueryOptions extends CompileOptions, MatchOptions {}

export function createMatchState(options: MatchOptions): MatchState {
	return {
		scope: options.scope ?? null,
		shadow: options.shadow ?? null,
		// A relative selector hangs from the scoping root, which is also what
		// `:scope` refers to. Inside `:has()` both become the anchor instead.
		anchor: options.scope ?? null,
		siblings: options.siblings ?? new WeakMap(),
		filteredSiblings: options.filteredSiblings ?? new WeakMap(),
		hasResults: options.hasResults ?? null,
		asked: options.asked ?? null,
	};
}

export function matchesCompiled(
	element: Element,
	selector: CompiledSelector,
	state: MatchState,
): boolean {
	for (let index = 0; index < selector.length; index++) {
		if (matchComplex(selector[index], element, state, false)) {
			return true;
		}
	}
	return false;
}

/**
 * Whether the element matches a selector, where its type, ids and classes
 * alone tell, or null where they don't.
 */
export function matchesNames(
	element: Element,
	selector: CompiledSelector,
): boolean | null {
	const {compounds, heads} = selector[0];
	const subject = compounds[compounds.length - 1];
	if (selector.length !== 1 || heads !== null || subject.origin !== null) {
		return null;
	}
	if (!matchNames(subject, element)) {
		return false;
	}
	return compounds.length === 1 && subject.tests.length === 0 ? true : null;
}

/** Whether the element matches one compound, with no combinator. */
export function matchesCompound(
	element: Element,
	compound: CompiledCompound,
	state: MatchState,
): boolean {
	return matchCompound(compound, element, state, false) !== null;
}

/** In tree order. */
export function selectAllCompiled(
	root: Node,
	selector: CompiledSelector,
	options: MatchOptions = {},
): Element[] {
	const state = createMatchState(options);
	const found: Element[] = [];
	for (
		let node = nextInTree(root, root);
		node !== null;
		node = nextInTree(node, root)
	) {
		if (isElement(node) && matchesCompiled(node, selector, state)) {
			found.push(node);
		}
	}
	return found;
}

export function matchesSelector(
	element: Element,
	text: string,
	options: QueryOptions = {},
): boolean {
	return matchesCompiled(
		element,
		compileSelector(text, options),
		createMatchState(options),
	);
}

export function selectAll(
	root: Node,
	text: string,
	options: QueryOptions = {},
): Element[] {
	return selectAllCompiled(root, compileSelector(text, options), options);
}

export function selectFirst(
	root: Node,
	text: string,
	options: QueryOptions = {},
): Element | null {
	const selector = compileSelector(text, options);
	const state = createMatchState(options);
	for (
		let node = nextInTree(root, root);
		node !== null;
		node = nextInTree(node, root)
	) {
		if (isElement(node) && matchesCompiled(node, selector, state)) {
			return node;
		}
	}
	return null;
}

export function closestSelector(
	element: Element,
	text: string,
	options: QueryOptions = {},
): Element | null {
	const selector = compileSelector(text, options);
	const state = createMatchState(options);
	for (
		let node: Element | null = element;
		node !== null;
		node = parentElement(node)
	) {
		if (matchesCompiled(node, selector, state)) {
			return node;
		}
	}
	return null;
}

// The walk follows the links a node already has rather than recursing,
// so a deep tree costs no stack and a wide one allocates nothing.
function matchesUnder(
	root: Node,
	complex: CompiledComplex,
	state: MatchState,
): boolean {
	for (
		let node = nextInTree(root, root);
		node !== null;
		node = nextInTree(node, root)
	) {
		if (isElement(node) && matchComplex(complex, node, state, false)) {
			return true;
		}
	}
	return false;
}

function serializeIdentifierSource(name: string): string {
	return serializeCSSIdentifier(CSSTree.ident.decode(name));
}

function serializeQualifiedName(
	name: string,
	namespaces: SelectorNamespaces | undefined,
	attribute = false,
): string {
	const bar = name.lastIndexOf("|");
	const local = bar === -1 ? name : name.slice(bar + 1);
	const prefix = bar === -1 ? null : name.slice(0, bar);
	const localText = local === "*" ? "*" : serializeIdentifierSource(local);
	if (prefix === null) {
		return localText;
	}
	// A prefix is written only where it says something an unprefixed name
	// does not. `*|E` means "any namespace", which is what `E` already means
	// with no default namespace declared, and a prefix bound to the default
	// namespace resolves to the same namespace `E` does.
	const declared = namespaces?.default ?? null;
	if (prefix === "*") {
		return declared === null && !attribute ? localText : `*|${localText}`;
	}
	if (prefix === "") {
		// `|E` means "no namespace", which a bare `E` never means, whether or
		// not a default namespace was declared, so the bar stays. An attribute
		// is the exception: an unprefixed attribute is already in no namespace,
		// so `[|attr]` and `[attr]` are the same selector.
		return attribute ? localText : `|${localText}`;
	}
	const decoded = CSSTree.ident.decode(prefix);
	if (
		!attribute &&
		declared !== null &&
		namespaces?.prefixes.get(decoded) === declared
	) {
		return localText;
	}
	return `${serializeCSSIdentifier(decoded)}|${localText}`;
}

export function serializeSelectorText(
	list: SelectorList,
	namespaces?: SelectorNamespaces,
): string {
	return serializeSelectorList(parseSelectorAST(list.text)!, namespaces);
}

function serializeSelectorList(
	list: CSSTree.SelectorNode,
	namespaces?: SelectorNamespaces,
): string {
	return getChildren(list)
		.map((selector) => serializeSelector(selector, namespaces))
		.join(", ");
}

function serializeSelector(
	selector: CSSTree.SelectorNode,
	namespaces: SelectorNamespaces | undefined,
): string {
	let out = "";
	const parts = getChildren(selector);
	for (const [index, part] of parts.entries()) {
		// A universal selector adds nothing to the compound around it, so it is
		// written only when it stands alone.
		if (part.type === "TypeSelector") {
			const text = serializeQualifiedName(part.name as string, namespaces);
			const next = parts[index + 1];
			const alone = !next || next.type === "Combinator";
			if (text === "*" && !alone) {
				continue;
			}
			out += text;
			continue;
		}
		out += serializeSimpleSelector(part, namespaces);
	}
	// A nested selector may open with a combinator, which serializes
	// without the space that would separate it from a compound before it.
	return out.trimStart();
}

function serializeSimpleSelector(
	node: CSSTree.SelectorNode,
	namespaces: SelectorNamespaces | undefined,
): string {
	switch (node.type) {
		case "TypeSelector":
			return serializeQualifiedName(node.name as string, namespaces);
		case "ClassSelector":
			return `.${serializeIdentifierSource(node.name as string)}`;
		case "IdSelector":
			return `#${serializeIdentifierSource(node.name as string)}`;
		case "NestingSelector":
			return "&";
		case "Combinator": {
			const name = node.name as string;
			return name === " " ? " " : ` ${name} `;
		}
		case "AttributeSelector": {
			const name = node.name as {name: string};
			let out = `[${serializeQualifiedName(name.name, undefined, true)}`;
			if (node.matcher && node.value) {
				const value = node.value.type === "String"
					? (node.value.value ?? "")
					: (node.value.name ?? "");
				out += `${node.matcher}${serializeCSSString(value)}`;
				if (node.flags) {
					out += ` ${toASCIILowercase(node.flags)}`;
				}
			}
			return `${out}]`;
		}
		case "PseudoClassSelector":
		case "PseudoElementSelector": {
			// A CSS 2 pseudo-element may be written with one colon. It
			// serializes with two, the spelling every pseudo-element has.
			const decoded = pseudoName(node.name as string);
			const element =
				node.type === "PseudoElementSelector" || isLegacyPseudoElement(decoded);
			const colons = element ? "::" : ":";
			const name = serializeCSSIdentifier(decoded);
			const args = getChildren(node);
			if (args.length === 0) {
				return `${colons}${name}`;
			}
			const text = args
				.map((argument) => serializeSelectorArgument(argument, namespaces))
				.join(", ");
			return `${colons}${name}(${text})`;
		}
		default:
			return "";
	}
}

function serializeSelectorArgument(
	node: CSSTree.SelectorNode,
	namespaces: SelectorNamespaces | undefined,
): string {
	switch (node.type) {
		case "SelectorList":
			return serializeSelectorList(node, namespaces);
		case "Selector":
			return serializeSelector(node, namespaces);
		case "Nth": {
			const nth = node.nth
				? serializeSelectorArgument(node.nth, namespaces)
				: "";
			const of = node.selector
				? ` of ${serializeSelectorList(node.selector, namespaces)}`
				: "";
			return `${nth}${of}`;
		}
		case "AnPlusB":
			return serializeAnPlusB(node.a ?? null, node.b ?? null);
		case "Identifier": {
			// `even` and `odd` are An+B written in words.
			const word = toASCIILowercase((node.name as string) ?? "");
			if (word === "even") {
				return "2n";
			}
			if (word === "odd") {
				return "2n+1";
			}
			return serializeIdentifierSource((node.name as string) ?? "");
		}
		case "String":
			return serializeCSSString(node.value?.value ?? "");
		case "Raw": {
			const text = String((node as {value?: string}).value ?? "").trim();
			// An argument that is one identifier (`::highlight(name)`,
			// `:lang(ja)`) serializes as the identifier its escapes spell.
			// Anything else the parser passed through whole stays as written.
			return /^-?(?:[-\w\u0080-\uFFFF]|\\[^\n])+$/.test(text) &&
				!/^-?\d/.test(text)
				? serializeIdentifierSource(text)
				: text;
		}
		default:
			return "";
	}
}

// The one spelling CSSOM writes: `2n`, `2n+1`, `-n+5`, `10`.
function serializeAnPlusB(a: string | null, b: string | null): string {
	if (a === null) {
		return String(Number(b ?? 0));
	}
	const step = Number(a);
	let out = step === 1 ? "n" : step === -1 ? "-n" : `${step}n`;
	const offset = Number(b ?? 0);
	if (offset > 0) {
		out += `+${offset}`;
	} else if (offset < 0) {
		out += `${offset}`;
	}
	return out;
}

// "" means the argument names no pseudo-element and is ignored, which
// is how getComputedStyle(el, "before") returns the element's own
// style. Null means it names something that is not a pseudo-element, and
// the result is an empty declaration.
export function parsePseudoElementArgument(text: string): string | null {
	if (!text.startsWith(":")) {
		return "";
	}
	const double = text.startsWith("::");
	let name = text.slice(double ? 2 : 1);
	// CSS tokenization closes a function left open at the end of the input,
	// so `::highlight( name ` names the same pseudo-element as
	// `::highlight(name)`. Anything after the name that is not inside a
	// function is a trailing token, and a trailing token is not part of the
	// selector.
	let open = 0;
	for (let index = 0; index < name.length; index++) {
		const char = name[index];
		if (char === "\\") {
			index++;
		} else if (char === "(") {
			open++;
		} else if (char === ")") {
			open--;
		} else if (char === "," && open === 0) {
			// A comma outside the arguments starts a second selector, and a
			// list of selectors names no single pseudo-element.
			return null;
		}
	}
	if (open > 0) {
		name += ")".repeat(open);
	} else if (name !== name.trimEnd()) {
		return null;
	}
	// One colon is the CSS 2 spelling, which only the four CSS 2
	// pseudo-elements accept.
	if (!double && !isLegacyPseudoElement(pseudoName(name))) {
		return null;
	}
	const selector = `*::${name}`;
	if (parseSelectorList(selector) === null) {
		return null;
	}
	// One pseudo-element, not a list of them.
	const list = getChildren(parseSelectorAST(selector)!);
	if (list.length !== 1) {
		return null;
	}
	const compound = getChildren(list[0] ?? {type: ""});
	const pseudo = compound[compound.length - 1];
	if (
		compound.length !== 2 || !pseudo || pseudo.type !== "PseudoElementSelector"
	) {
		return null;
	}
	return serializeSimpleSelector(pseudo, undefined);
}

// A nested rule's selector, made absolute against the rule it is nested
// in (css-nesting-1 §3). Each `&` stands for the parent's whole list, as
// :is() does, which also gives it the list's specificity. A selector with
// no `&` reaches down from the parent, or across from it when it opens
// with a combinator.
export function resolveNestedSelector(
	selector: string,
	parent: string,
): string {
	const replacement = `:is(${parent})`;
	let out = "";
	let found = false;
	let quote = "";
	let brackets = 0;
	for (let index = 0; index < selector.length; index++) {
		const char = selector[index];
		if (char === "\\") {
			out += selector.slice(index, index + 2);
			index++;
			continue;
		}
		if (quote) {
			if (char === quote) {
				quote = "";
			}
		} else if (char === '"' || char === "'") {
			quote = char;
		} else if (char === "[") {
			brackets++;
		} else if (char === "]") {
			brackets--;
		} else if (char === "&" && brackets === 0) {
			out += replacement;
			found = true;
			continue;
		}
		out += char;
	}
	if (found) {
		return out;
	}
	return `${replacement} ${selector.trim()}`;
}

export function splitSelectorList(text: string): string[] {
	return splitAtCommas(text).filter(Boolean);
}

// A prefix no `@namespace` declared names no namespace, and a selector
// using one does not parse. The prefixes stay in the selector, and the
// matcher resolves them against the sheet's map.
export function namespacePrefixesDeclared(
	selector: string,
	namespaces: SelectorNamespaces | undefined,
): boolean {
	try {
		compileSelector(selector, {namespaces, pseudoElements: true});
		return true;
	} catch (_err) {
		return false;
	}
}

// A selector this engine cannot read selects nothing and is dropped.
export function compileSelectors(
	text: string,
	options: {namespaces?: SelectorNamespaces; relative?: boolean},
): CompiledSelector[] {
	const compiled: CompiledSelector[] = [];
	for (const selector of splitSelectorList(text)) {
		try {
			compiled.push(compileSelector(selector, options));
		} catch (_err) {
			// A prelude sliced out of its at-rule has passed no grammar check.
		}
	}
	return compiled;
}

// A query's `:scope` is the node, and its `:host` the host of the shadow
// tree the node is in.
function getQueryOptions(node: Node): MatchOptions {
	const root = getRoot(node);
	return {scope: node, shadow: isShadowRoot(root) ? root : null};
}

// A selector the matcher rejects becomes a SyntaxError, per the DOM.
function runQuery<N extends Node, T>(
	run: (node: N, selectors: string, options: MatchOptions) => T,
	node: Node,
	selectors: string,
): T {
	try {
		return run(node as N, String(selectors), getQueryOptions(node));
	} catch (error) {
		throw error instanceof SelectorError
			? domError("SyntaxError", error.message)
			: error;
	}
}

class ElementSelectorMembers extends Node {
	matches(selectors: string): boolean {
		return runQuery(matchesSelector, this, selectors);
	}

	webkitMatchesSelector(selectors: string): boolean {
		return runQuery(matchesSelector, this, selectors);
	}

	closest(selectors: string): Element | null {
		return runQuery(closestSelector, this, selectors);
	}
}

class ParentSelectorMembers extends Node {
	querySelector(selectors: string): Element | null {
		return runQuery(selectFirst, this, selectors);
	}

	querySelectorAll(selectors: string): globalThis.NodeList {
		return createStaticNodeList(runQuery(selectAll, this, selectors));
	}
}

installMembers(Element.prototype, ElementSelectorMembers);
for (const type of [Document, DocumentFragment, Element]) {
	installMembers(type.prototype, ParentSelectorMembers);
}
