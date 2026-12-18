import {
	CSS_AT_RULE_DESCRIPTORS,
	CSS_INITIAL_VALUES,
	CSS_LONGHANDS,
	CSS_PROPERTIES,
	CSS_SHORTHANDS,
} from "../generated/cssproperties.ts";
import {
	addPlacesRead,
	ARGUMENT_COMBINATOR,
	ARGUMENT_SIBLING,
	beginMatchReads,
	type Combinator,
	type CompiledComplex,
	type CompiledCompound,
	type CompiledSelector,
	compileSelector,
	compileSelectors,
	endMatchReads,
	type FilteredSiblingIndexes,
	getKeysOfWays,
	getSiblingPlaces,
	HAS_NOT_KEPT,
	HAS_SIBLING,
	hasArgumentMatches,
	type HasResults,
	isBlankButton,
	matchesCompiled,
	matchesCompound,
	namesInternalPseudoClass,
	namespacePrefixesDeclared,
	NO_CHILDREN,
	opensWithCombinator,
	parsePseudoElementArgument,
	parseSelectorList,
	READ_ABOVE,
	READ_AFTER,
	READ_BEFORE,
	READ_ELSEWHERE,
	READ_FILTERED,
	READ_SIBLINGS,
	READ_UNDER,
	readingAttributesBefore,
	resolveNestedSelector,
	selectAllCompiled,
	type SelectorNamespaces,
	serializeSelectorList,
	setPageFocusStyleReader,
	setUsedAppearanceReader,
	SIBLING_AFTER,
	SIBLING_BEFORE,
	type SiblingIndexes,
	type SiblingPlaces,
	SIBLINGS_AFTER,
	SIBLINGS_BEFORE,
	splitSelectorList,
	takePlacesRead,
	writesCombinator,
} from "./cssselectors.ts";
import * as CSSTree from "./csstree.ts";
import * as CSSValues from "./cssvalues.ts";
import {
	appendChildNode,
	beginReactions,
	constructInternal,
	dispatchAsUserAgent,
	Document as DOMDocument,
	type Element as DOMElement,
	HTMLElement as DOMHTMLElement,
	HTMLStyleElement as DOMHTMLStyleElement,
	MathMLElement as DOMMathMLElement,
	type Node as DOMNode,
	ShadowRoot as DOMShadowRoot,
	SVGElement as DOMSVGElement,
	dropPseudoElement,
	endReactions,
	ensurePseudoElement,
	flatChildren,
	flatParentElement,
	flushLayout,
	flushStyle,
	getAddedNodes,
	getClassTokens,
	getEarliestRevision,
	getFullscreenElement,
	getHighlightRegistry,
	getPseudoHost,
	getPseudoName,
	getRemovedNodes,
	getShadowRoot,
	getSlotOf,
	getTopLayer,
	getValueTokens,
	hasStyleTrees,
	isButtonInput,
	isConnectedNode,
	isDocumentElement,
	isShadowRoot,
	isUAShadowTree,
	pseudoElement,
	pseudoElementCount,
	readingClassesBefore,
	releaseRemovedNodes,
	reobserveShadowRoot,
	requestRender,
	setAttributeByName,
	takeStyleTrees,
	TransitionEvent,
	type Window,
} from "./dom.ts";
import {LINE_STYLES, type LineStyle} from "./framebuffer.ts";
import {
	getPresentationalHints,
	isHintAttribute,
	isLayoutHintAttribute,
	isScriptedDocument,
} from "./hints.ts";
import type {Layout} from "./layout.ts";
import {createInvariantError} from "./litest.ts";
import {
	_,
	_maybe,
	adopt as adoptSlots,
	declareSealedRoot,
	getOwner,
	implementsInterface,
	type internals,
	type Slots,
	type Step,
} from "./slots.ts";
import {
	getStringWidth,
	splitOnASCIIWhitespace,
	toASCIILowercase,
} from "./text.ts";
import {clearTimeout, queueMicrotask, setTimeout} from "./timers.ts";
import {
	ELEMENT_NODE,
	getAttributeList,
	getAttributeValue,
	getDefaultView,
	getDocumentExchange,
	getHTMLLocalName,
	getLocalName,
	getNamespace,
	getNodeType,
	getOwnerDocument,
	hasAttributeByName,
	HTML_NAMESPACE,
	MATHML_NAMESPACE,
	nextInTree,
	nodeContains,
} from "./tree.ts";
import {cellsFromPx, getCellSize, pxFromCells, UNIT_CELL} from "./units.ts";
import {UA_CONTROL_STYLES, UA_STYLES} from "./useragent.ts";
import {
	getActiveRealm,
	isInRealm,
	runInRealm,
	seal,
	windowMember,
} from "./webidl.ts";

// Per-element defaults that are STATE, not stylesheet: the fullscreen
// element's viewport block, a select sized to its widest option label so
// the text control never jumps, the size attribute driving an input's width.
// Everything expressible as CSS lives in UA_STYLES.
export function getElementDefaults(
	element: Element,
): Record<string, string> | undefined {
	if (getNamespace(element) === MATHML_NAMESPACE) {
		return getMathMLDefaults(element);
	}
	if (getNamespace(element) !== HTML_NAMESPACE) {
		return undefined;
	}
	const name = getLocalName(element);
	const document = getOwnerDocument(element);
	if (document !== null && getFullscreenElement(document) === element) {
		const window = getDefaultView(document);
		if (window) {
			return {
				position: "fixed",
				top: "0px",
				left: "0px",
				width: `${window.innerWidth}px`,
				height: `${window.innerHeight}px`,
				"background-color": "Canvas",
			};
		}
	}
	if (name === "select") {
		const select = element as HTMLSelectElement;
		let widest = 0;
		for (const option of select.options) {
			widest = Math.max(widest, getStringWidth(option.label));
		}
		return {width: `${widest + 2}ch`};
	}
	if (name === "input") {
		const input = element as HTMLInputElement;
		if (
			input.type === "checkbox" ||
			input.type === "radio" ||
			input.type === "range" ||
			isButtonInput(input)
		) {
			return undefined;
		}
		// A text input's width is attribute state: size columns when the
		// attribute is set, the spec's 20 otherwise. It lives here rather than
		// in the sheet so the attribute can override the default without a
		// width the sheet cannot express (there is no attr() length).
		const size = parseInt(getAttributeValue(input, "size") ?? "", 10);
		return {width: `${Number.isFinite(size) && size > 0 ? size : 20}ch`};
	}
	return undefined;
}

// MathML Core's presentational hints: mathcolor, mathbackground and
// displaystyle map onto color, background-color and math-style.
function getMathMLDefaults(
	element: Element,
): Record<string, string> | undefined {
	let defaults: Record<string, string> | undefined;
	const color = getAttributeValue(element, "mathcolor");
	if (color !== null && color.trim() !== "") {
		(defaults ??= {}).color = color.trim();
	}
	const background = getAttributeValue(element, "mathbackground");
	if (background !== null && background.trim() !== "") {
		(defaults ??= {})["background-color"] = background.trim();
	}
	const displaystyle = toASCIILowercase(
		getAttributeValue(element, "displaystyle")?.trim() ?? "",
	);
	if (displaystyle === "true" || displaystyle === "false") {
		(defaults ??= {})["math-style"] = displaystyle === "true"
			? "normal"
			: "compact";
	}
	return defaults;
}

function getInitialStyle(element: Element | null, property: string): string {
	const elementDefaults = element ? getElementDefaults(element) : null;
	if (elementDefaults && elementDefaults[property]) {
		return elementDefaults[property];
	}
	return getInitialValueFor(element, property);
}

// A cell's height is the medium font size: one line of text is one row.
function getInitialValueFor(node: Node | null, property: string): string {
	return property === "font-size"
		? `${getCellSize(node).height}px`
		: CSSValues.getInitialValue(property);
}

/**
 * A length the engine reads, in whole cells along its axis. A percentage
 * stays one, for the caller to resolve against a basis in cells.
 */
export function toCellLength(
	value: CSSValues.UnitValue,
	vertical: boolean,
	node: Node,
): CSSValues.UnitValue {
	if (typeof value === "number") {
		return cellsFromPx(value, vertical, node);
	}
	const factor = value?.math ? cellsFromPx(1, vertical, node) : 1;
	return value?.math && factor !== 1
		? {percentage: 0, math: CSSValues.scaleLengthMath(value.math, factor)}
		: value;
}

// A border a terminal draws is a line of glyphs, so a border that is
// there at all is at least one cell.
export function toCellBorder(
	value: CSSValues.UnitValue,
	vertical: boolean,
	node: Node,
): CSSValues.UnitValue {
	if (typeof value !== "number" || value <= 0) {
		return value;
	}
	const cell = getCellSize(node);
	return (vertical ? cell.height : cell.width) === 1
		? value
		: Math.max(1, Math.round(cellsFromPx(value, vertical, node)));
}

// No terminal is wider than this, and every tab pads out to its stop in
// spaces, so a bigger value only buys work.
const MAX_TAB_SIZE = 256;

/**
 * How many cells a tab stop spans: a count of spaces, each a cell, or a
 * length measured across. 8 where the value is neither.
 */
export function getTabSize(element: Element | null): number {
	if (element === null) {
		return 8;
	}
	const value = getComputedValue(element, "tab-size").trim();
	if (/^\d+(?:\.\d+)?$/.test(value)) {
		return Math.min(parseFloat(value), MAX_TAB_SIZE);
	}
	const length = toCellLength(CSSValues.parseUnitValue(value), false, element);
	return typeof length === "number" && length >= 0
		? Math.min(Math.round(length), MAX_TAB_SIZE)
		: 8;
}

/** A length in whole cells, an exact half rounding toward zero. */
export function toWholeCells(cells: number): number {
	return Math.sign(cells) * Math.ceil(Math.abs(cells) - 0.5);
}

// The `medium` border width, in CSS pixels. A wider negative margin moves
// a box, where one this thin lays its border on the next.
const MAX_OVERLAP_MARGIN = 3;

type Edge = "top" | "right" | "bottom" | "left";

/**
 * An element's margins in cells, or what toCellLength gives a side it
 * cannot resolve yet. A vertical margin is whole rows, so the same margin
 * draws the same gap. A page lays one border over another with a negative
 * margin the border's width, so where a thin border is a cell, such a
 * margin is one too.
 */
export function getCellMargins(
	element: Element,
): Record<Edge, ReturnType<typeof toCellLength>> {
	return {
		top: readMargin(element, "top", true),
		right: readMargin(element, "right", false),
		bottom: readMargin(element, "bottom", true),
		left: readMargin(element, "left", false),
	};
}

function readMargin(
	element: Element,
	edge: Edge,
	vertical: boolean,
): ReturnType<typeof toCellLength> {
	const px = CSSValues.parseSignedUnitValue(
		getComputedValue(element, `margin-${edge}`),
	);
	if (
		typeof px === "number" &&
		px < 0 &&
		px >= -MAX_OVERLAP_MARGIN &&
		isThinBorder(-px, vertical, element)
	) {
		return -1;
	}
	if (
		px === 0 &&
		(edge === "top" || edge === "bottom") &&
		sharesBorderRow(element, edge)
	) {
		return -1;
	}
	const margin = toCellLength(px, vertical, element);
	return vertical && typeof margin === "number" ? toWholeCells(margin) : margin;
}

// Whether a box's height is set, by itself or by a flex row of a set
// height that stretches it.
function hasDefiniteRows(element: Element): boolean {
	if (typeof getCellBlockSize(element, "height") === "number") {
		return true;
	}
	const row = flatParentElement(element);
	if (
		row === null ||
		!/flex/.test(getComputedValue(row, "display")) ||
		getComputedValue(row, "flex-direction").startsWith("column") ||
		typeof getCellBlockSize(row, "height") !== "number"
	) {
		return false;
	}
	const align = getComputedValue(element, "align-self");
	const items = getComputedValue(row, "align-items");
	return (align === "auto" || align === "normal" || align === "stretch") &&
		(align === "stretch" || items === "normal" || items === "stretch");
}

/**
 * Whether a box lays its padding on `edge` into the row of the thin
 * border its parent has there. The border is a row where the page
 * counted it as a pixel, so in a parent of a set height the box would
 * overflow by that row, as GitHub's sign-up field drew its text on its
 * wrapper's bottom border. With a row of padding of its own on that
 * side, the box and the border share the row, and the parent strokes
 * the border again over what the box left blank there.
 */
export function sharesBorderRow(
	element: Element,
	edge: "top" | "bottom",
): boolean {
	const padding = readPadding(element, edge, true);
	if (typeof padding !== "number" || toWholeCells(padding) < 1) {
		return false;
	}
	const parent = flatParentElement(element);
	if (
		parent === null ||
		getCellSize(element).height === 1 ||
		!hasDefiniteRows(parent) ||
		readPadding(parent, edge, true) !== 0
	) {
		return false;
	}
	const border = readBorderEdge(parent, edge, true);
	if (!border.thin || border.cells !== 1) {
		return false;
	}
	const position = getComputedValue(element, "position");
	if (
		position === "absolute" ||
		position === "fixed" ||
		getComputedValue(element, "float") !== "none"
	) {
		return false;
	}
	// Every item of a flex row meets its top and bottom. Otherwise only
	// the first box meets the top, and the last the bottom.
	const display = getComputedValue(parent, "display");
	if (
		/flex/.test(display) &&
		!getComputedValue(parent, "flex-direction").startsWith("column")
	) {
		return true;
	}
	const step = edge === "top" ? "previousSibling" : "nextSibling";
	for (let node = element[step]; node !== null; node = node[step]) {
		if (node.nodeType === 1) {
			return false;
		}
		if (node.nodeType === 3 && /[^\t\n\f\r ]/.test(node.nodeValue!)) {
			return false;
		}
	}
	return true;
}

/** A vertical size in whole rows, as a vertical margin is. */
export function getCellBlockSize(
	element: Element,
	property: "height" | "min-height" | "max-height",
): ReturnType<typeof toCellLength> {
	const size = toCellLength(
		CSSValues.parseUnitValue(getComputedValue(element, property)),
		true,
		element,
	);
	return typeof size === "number" ? toWholeCells(size) : size;
}

/**
 * The rows a border-box takes to show one row between its thin top and
 * bottom borders, which are rows where the page counted them as a pixel
 * each. 0 for a box with neither.
 */
export function getThinBorderFloor(element: Element): number {
	if (getCellSize(element).height === 1) {
		return 0;
	}
	const top = readBorderEdge(element, "top", true);
	const bottom = readBorderEdge(element, "bottom", true);
	if (
		!(top.thin || bottom.thin) ||
		getComputedValue(element, "box-sizing") !== "border-box"
	) {
		return 0;
	}
	const padding = getCellPadding(element);
	return (
		top.cells +
		bottom.cells +
		(typeof padding.top === "number" ? padding.top : 0) +
		(typeof padding.bottom === "number" ? padding.bottom : 0) +
		1
	);
}

/**
 * An element's padding in cells, or what toCellLength gives a side it
 * cannot resolve yet. Equal opposite sides stay equal: each is a whole
 * number of cells, an exact half rounding down.
 */
export function getCellPadding(
	element: Element,
): Record<Edge, ReturnType<typeof toCellLength>> {
	const padding = {
		top: readPadding(element, "top", true),
		right: readPadding(element, "right", false),
		bottom: readPadding(element, "bottom", true),
		left: readPadding(element, "left", false),
	};
	if (typeof padding.top === "number" && padding.top === padding.bottom) {
		padding.top = padding.bottom = toWholeCells(padding.top);
	}
	if (typeof padding.left === "number" && padding.left === padding.right) {
		padding.left = padding.right = toWholeCells(padding.left);
	}
	return padding;
}

function readPadding(
	element: Element,
	edge: Edge,
	vertical: boolean,
): ReturnType<typeof toCellLength> {
	return toCellLength(
		CSSValues.parseUnitValue(getComputedValue(element, `padding-${edge}`)),
		vertical,
		element,
	);
}

// Under half a cell, where a cell is measured in pixels: a cell only for
// its line to show.
function isThinBorder(px: number, vertical: boolean, node: Node): boolean {
	const cell = getCellSize(node);
	return (
		(vertical ? cell.height : cell.width) !== 1 &&
		cellsFromPx(px, vertical, node) < 0.5
	);
}

function readBorderEdge(
	element: Element,
	edge: Edge,
	vertical: boolean,
): {cells: number; thin: boolean} {
	// The used width is 0 when the side's style is none or hidden
	// (css-backgrounds §3.3). `border-style: none` must release the space.
	const style = getComputedValue(element, `border-${edge}-style`);
	if (!style || style === "none" || style === "hidden") {
		return {cells: 0, thin: false};
	}
	const px = CSSValues.parseBorderWidthValue(
		getComputedValue(element, `border-${edge}-width`),
	);
	if (typeof px !== "number" || px <= 0) {
		return {cells: 0, thin: false};
	}
	const thin = isThinBorder(px, vertical, element);
	// A thin border with no line to show takes no cells.
	if (
		thin &&
		CSSValues.isTransparentColor(
			getComputedValue(element, `border-${edge}-color`),
		)
	) {
		return {cells: 0, thin: false};
	}
	return {cells: toCellBorder(px, vertical, element) as number, thin};
}

/** An element's border widths in cells, 0 for a side that has none. */
export function getCellBorderWidths(element: Element): Record<Edge, number> {
	return {
		top: readBorderEdge(element, "top", true).cells,
		right: readBorderEdge(element, "right", false).cells,
		bottom: readBorderEdge(element, "bottom", true).cells,
		left: readBorderEdge(element, "left", false).cells,
	};
}

// The entry point for every read of the cascade from a node, including
// reads deep inside the cascade itself that have no Cascade in
// hand.
const documentCascades = new WeakMap<object, Cascade>();

/**
 * Computed values a reader takes together, typed as it uses them. A group
 * is read once for all the elements that share resolved values and held
 * once for all that come out alike, so two alike are one object, frozen.
 * `read` reads the element's shared values and what is the same across
 * its document, such as the cell size: never a value the element keeps
 * its own, and never another element.
 */
export interface StyleGroup<T extends object> {
	readonly name: string;
	read(element: Element): T;
}

// A group read is recorded as one read, by the group it is.
const GROUP_READ = "group:";
const styleGroups = new Map<string, StyleGroup<object>>();
// Each group's read, made once: every measure that reads the group keeps
// it among its reads.
const groupReads = new Map<StyleGroup<object>, string>();

function getGroupRead(group: StyleGroup<object>): string {
	let read = groupReads.get(group);
	if (read === undefined) {
		read = GROUP_READ + group.name;
		groupReads.set(group, read);
		styleGroups.set(group.name, group);
	}
	return read;
}

const internedGroups = new Map<StyleGroup<object>, Map<string, object>>();
// How many values are being resolved, one inside another, at the moment.
let valueDepth = 0;
const groupIds = new WeakMap<object, string>();
let nextGroupId = 0;

/**
 * Every style value read while a log is active: the element, what was
 * read, and the value, in turn. A computation that caches its result
 * records what it read, and is invalidated when any of it reads
 * differently. Reads come in runs on one element, so a read already in
 * the element's run takes the new value.
 */
export interface StyleReadLog {
	// Null for a log that records nothing.
	reads: Array<Element | string> | null;
	runStart: number;
	// A shared group's element, whose own values the group may not read.
	sharedElement: Element | null;
	sharedDepth: number;
	sharedGroup: string;
}

let readLog: StyleReadLog | null = null;

const UNRECORDED_READS: StyleReadLog = {
	reads: null,
	runStart: 0,
	sharedElement: null,
	sharedDepth: 0,
	sharedGroup: "",
};

export function createStyleReadLog(): StyleReadLog {
	return {
		reads: [],
		runStart: 0,
		sharedElement: null,
		sharedDepth: 0,
		sharedGroup: "",
	};
}

/** Makes `log` the active one, and returns the one it replaces. */
export function beginStyleReads(log: StyleReadLog): StyleReadLog | null {
	const outer = readLog;
	readLog = log;
	return outer;
}

export function endStyleReads(outer: StyleReadLog | null): void {
	readLog = outer;
}

function noteStyleRead(element: Element, read: string, value: string): void {
	const log = readLog;
	if (log === null) {
		return;
	}
	// What resolving the element's values reads, of its parent or of its
	// children, is theirs to read. The group's own reads are the element's.
	if (
		log.sharedElement === element &&
		valueDepth === log.sharedDepth &&
		!read.startsWith(GROUP_READ) &&
		(read.includes("|") || isOwnProperty(read))
	) {
		throw new Error(`The ${log.sharedGroup} group read ${read}, not shared`);
	}
	const reads = log.reads;
	if (reads === null) {
		return;
	}
	if (reads[log.runStart] !== element) {
		log.runStart = reads.length;
	}
	for (let index = log.runStart; index < reads.length; index += 3) {
		if (reads[index + 1] === read) {
			reads[index + 2] = value;
			return;
		}
	}
	reads.push(element, read, value);
}

export function getStyleGroup<T extends object>(
	element: Element,
	group: StyleGroup<T>,
): T {
	const value = readStyleGroup(element, group);
	noteStyleRead(
		element,
		getGroupRead(group as StyleGroup<object>),
		getGroupId(value),
	);
	return value;
}

function readStyleGroup<T extends object>(
	element: Element,
	group: StyleGroup<T>,
): T {
	const host = getPseudoHost(element);
	if (host !== null) {
		return readPseudoGroup(host, element, group);
	}
	const document = getOwnerDocument(element);
	const cascade = document ? documentCascades.get(document) : undefined;
	if (cascade === undefined || cascade.getStyleKey(element) === null) {
		return readUnsharedGroup(element, group);
	}
	const values = computedSlotsFor(cascade, element).resolved;
	let value = values.getGroup(group);
	if (value === undefined) {
		value = readSharedGroup(element, group);
		values.setGroup(group, value);
	}
	return value;
}

// A pseudo-element node's groups are read from its host's declaration for
// it, whose resolved values are replaced when they go stale.
function readPseudoGroup<T extends object>(
	host: Element,
	element: Element,
	group: StyleGroup<T>,
): T {
	const document = getOwnerDocument(host);
	const cascade = document ? documentCascades.get(document) : undefined;
	if (cascade === undefined || isTransitioning(cascade, host)) {
		return readUnsharedGroup(element, group);
	}
	const slots = _(
		getPseudoDeclaration(cascade, host, getPseudoName(element) as string),
	);
	if (!cascade.currentDeclarations.has(slots)) {
		slots._syncResolved();
	}
	let value = slots.resolved.getGroup(group);
	if (value === undefined) {
		value = readUnsharedGroup(element, group);
		slots.resolved.setGroup(group, value);
	}
	return value;
}

/**
 * Values an element's rules give a pseudo-element it has no node for,
 * such as `::highlight(name)`, read together. The group is held with
 * the element's declaration for that pseudo-element, and read again
 * when its values are replaced.
 */
export interface PseudoStyleGroup<T extends object> {
	readonly name: string;
	read(cascade: Cascade, element: Element, pseudoElement: string): T;
}

export function getPseudoStyleGroup<T extends object>(
	cascade: Cascade,
	element: Element,
	pseudoElement: string,
	group: PseudoStyleGroup<T>,
): T {
	parseStylesheetsIfStale(cascade);
	// Read under a recorder, each value is recorded as its own read.
	if (readLog !== null || cascade.activeTransitions.size > 0) {
		return group.read(cascade, element, pseudoElement);
	}
	const slots = _(getPseudoDeclaration(cascade, element, pseudoElement));
	if (!cascade.currentDeclarations.has(slots)) {
		slots._syncResolved();
	}
	let value = slots.resolved.getGroup(group);
	if (value === undefined) {
		const outer = beginStyleReads(UNRECORDED_READS);
		try {
			value = group.read(cascade, element, pseudoElement);
		} finally {
			endStyleReads(outer);
		}
		value = internGroup(group as unknown as StyleGroup<T>, value);
		slots.resolved.setGroup(group, value);
	}
	return value;
}

function readUnsharedGroup<T extends object>(
	element: Element,
	group: StyleGroup<T>,
): T {
	const outer = beginStyleReads(UNRECORDED_READS);
	let value: T;
	try {
		value = group.read(element);
	} finally {
		endStyleReads(outer);
	}
	return internGroup(group, value);
}

function readSharedGroup<T extends object>(
	element: Element,
	group: StyleGroup<T>,
): T {
	const outer = beginStyleReads({
		reads: null,
		runStart: 0,
		sharedElement: element,
		sharedDepth: valueDepth,
		sharedGroup: group.name,
	});
	let value: T;
	try {
		value = group.read(element);
	} finally {
		endStyleReads(outer);
	}
	return internGroup(group, value);
}

// Fields alike when they serialize alike, with NaN, the infinities and
// undefined spelled as no string can be.
function getGroupKey(group: object): string {
	return JSON.stringify(group, spellUnserializable);
}

function spellUnserializable(_key: string, value: unknown): unknown {
	return value === undefined ||
		(typeof value === "number" && !Number.isFinite(value))
		? {"": String(value)}
		: value;
}

function internGroup<T extends object>(group: StyleGroup<T>, value: T): T {
	let interned = internedGroups.get(group as StyleGroup<object>);
	if (interned === undefined) {
		interned = new Map();
		internedGroups.set(group as StyleGroup<object>, interned);
	}
	const key = getGroupKey(value);
	const held = interned.get(key) as T | undefined;
	if (held !== undefined) {
		return held;
	}
	if (interned.size > 4096) {
		interned.clear();
	}
	interned.set(key, freezeDeep(value));
	return value;
}

function freezeDeep<T>(value: T): T {
	if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const field of Object.values(value)) {
			freezeDeep(field);
		}
	}
	return value;
}

function getGroupId(group: object): string {
	let id = groupIds.get(group);
	if (id === undefined) {
		id = String(nextGroupId++);
		groupIds.set(group, id);
	}
	return id;
}

/** The element's style key, as its document's cascade gives it. */
export function getStyleKey(element: Element): object | null {
	const document = getOwnerDocument(element);
	const cascade = document ? documentCascades.get(document) : undefined;
	return cascade?.getStyleKey(element) ?? null;
}

const BOX_MODEL: StyleGroup<CSSValues.BoxModel> = {
	name: "box-model",
	read: readBoxModel,
};

/**
 * An element's margins, borders and padding, in cells. Shared and frozen,
 * so a caller copies it to change it.
 */
export function getBoxModel(element: Element): CSSValues.BoxModel {
	return getStyleGroup(element, BOX_MODEL);
}

function readBoxModel(element: Element): CSSValues.BoxModel {
	// The engine's own read: the cascade's declaration directly, without
	// the author path's resolved-value work.
	const length = (property: string, vertical: boolean, signed = false) =>
		toCellLength(
			signed
				? CSSValues.parseSignedUnitValue(getComputedValue(element, property))
				: CSSValues.parseUnitValue(getComputedValue(element, property)),
			vertical,
			element,
		);
	const widthValue = length("width", false);
	const heightValue = getCellBlockSize(element, "height");

	const {
		top: paddingTop,
		right: paddingRight,
		bottom: paddingBottom,
		left: paddingLeft,
	} = getCellPadding(element);

	const {
		top: marginTop,
		right: marginRight,
		bottom: marginBottom,
		left: marginLeft,
	} = getCellMargins(element);

	const {
		top: borderTopWidth,
		right: borderRightWidth,
		bottom: borderBottomWidth,
		left: borderLeftWidth,
	} = getCellBorderWidths(element);

	return {
		width: typeof widthValue === "number" ? widthValue : undefined,
		height: typeof heightValue === "number" ? heightValue : undefined,
		paddingTop: typeof paddingTop === "number" ? paddingTop : 0,
		paddingRight: typeof paddingRight === "number" ? paddingRight : 0,
		paddingBottom: typeof paddingBottom === "number" ? paddingBottom : 0,
		paddingLeft: typeof paddingLeft === "number" ? paddingLeft : 0,
		marginTop: typeof marginTop === "number" ? marginTop : 0,
		marginRight: typeof marginRight === "number" ? marginRight : 0,
		marginBottom: typeof marginBottom === "number" ? marginBottom : 0,
		marginLeft: typeof marginLeft === "number" ? marginLeft : 0,
		borderTopWidth,
		borderRightWidth,
		borderBottomWidth,
		borderLeftWidth,
	};
}

// What list-style-type spells, quoted the way a content value is
// written. Null outside a list.
function getDefaultMarkerContent(hostElement: Element): string | null {
	const marker = getDefaultMarker(hostElement);
	return marker === null ? null : `"${marker}"`;
}

function getDefaultMarker(hostElement: Element): string | null {
	const listParent = hostElement.parentElement;
	if (!listParent) {
		return null;
	}
	const marker = getListMarker(hostElement, listParent);
	return marker ? CSSValues.withMarkerSeparator(marker) : null;
}

// What a list numbers: an li, or anything an author styled as one. A
// parent of any kind can hold them; ol's start and reversed read as
// absent on any other.
function isListItem(element: Element): boolean {
	return (
		(getLocalName(element) === "li" &&
			getNamespace(element) === HTML_NAMESPACE) ||
		getComputedValue(element, "display") === "list-item"
	);
}

interface ListNumbering {
	items: Element[];
	ordinals: Map<Element, number>;
}

// A list's items and their numbers are worked out once and kept until
// something in the list changes, since every item asks for its own.
// `<ol start>` sets where counting begins, `<ol reversed>` counts down,
// and a `<li value>` resets the counter mid-list and carries forward.
function getListNumbering(listParent: Element): ListNumbering {
	const cascade = documentCascades.get(listParent.ownerDocument);
	if (cascade !== undefined) {
		settleAll(cascade);
	}
	const kept = cascade?.listNumberings.get(listParent);
	if (kept) {
		return kept;
	}
	const items = Array.from(listParent.children).filter(isListItem);
	const reversed = hasAttributeByName(listParent, "reversed");
	const start = parseInt(getAttributeValue(listParent, "start") ?? "", 10);
	let counter = Number.isFinite(start) ? start : reversed ? items.length : 1;
	const ordinals = new Map<Element, number>();
	for (const item of items) {
		const value = parseInt(getAttributeValue(item, "value") ?? "", 10);
		if (Number.isFinite(value)) {
			counter = value;
		}
		ordinals.set(item, counter);
		counter += reversed ? -1 : 1;
	}
	const numbering = {items, ordinals};
	cascade?.listNumberings.set(listParent, numbering);
	return numbering;
}

function getListItems(listParent: Element): Element[] {
	return getListNumbering(listParent).items;
}

function getListNestingDepth(element: Element): number {
	let depth = 0;
	for (
		let parent = element.parentElement; parent; parent = parent.parentElement
	) {
		if (isListElement(parent)) {
			depth++;
		}
	}
	return depth;
}

/** Lists whose gutter is being measured, to stop re-entrant computation. */
const listGutterInProgress = new WeakSet<Element>();

/** Minimum gutter a UL/OL reserves for its markers, in cells. */
const DEFAULT_LIST_GUTTER = 4;

// Markers are right-aligned against the content edge, so the gutter
// must fit the widest one, measured from the resolved ::marker content
// in cells. The default marker misses `::marker { content: ">>>>>> " }`,
// and .length undercounts a wide-character marker.
function getListGutterWidth(listElement: Element): number {
	if (listGutterInProgress.has(listElement)) {
		return DEFAULT_LIST_GUTTER;
	}
	listGutterInProgress.add(listElement);
	try {
		const cascade = documentCascades.get(listElement.ownerDocument);

		let widest = 0;
		for (const child of Array.from(listElement.children)) {
			if (getHTMLLocalName(child) !== "li") {
				continue;
			}
			const marker = cascade
				? getMarkerContent(cascade, child)
				: CSSValues.withMarkerSeparator(getListMarker(child, listElement));
			if (!marker) {
				continue;
			}
			widest = Math.max(widest, getStringWidth(marker));
		}
		return Math.max(DEFAULT_LIST_GUTTER, widest);
	} finally {
		listGutterInProgress.delete(listElement);
	}
}

const CSSNamespace = {
	escape(ident: string): string {
		if (arguments.length === 0) {
			throw typeError("escape requires an identifier");
		}
		return CSSValues.serializeCSSIdentifier(String(ident));
	},
	supports(conditionOrProperty: string, value?: string): boolean {
		if (arguments.length === 0) {
			throw typeError("supports requires a condition or a property");
		}
		return arguments.length === 1
			? cssSupports(conditionOrProperty)
			: cssSupports(conditionOrProperty, value);
	},
};
// A namespace object's class string is its name, and is not writable.
Object.defineProperty(CSSNamespace, Symbol.toStringTag, {
	value: "CSS",
	writable: false,
	enumerable: false,
	configurable: true,
});

function supportsCondition(text: string): boolean {
	let nodes: CSSTree.SupportsNode[];
	try {
		const ast = CSSTree.parse(text, {
			context: "atrulePrelude",
			atrule: "supports",
			positions: true,
		}) as unknown as {children?: {toArray(): CSSTree.SupportsNode[]} | null};
		nodes = ast.children ? ast.children.toArray() : [];
	} catch (_err) {
		return false;
	}
	if (nodes.length !== 1 || nodes[0].type !== "Condition") {
		return false;
	}
	return supportsConditionMatches(nodes[0], text);
}

// What an @supports rule's condition answers, which nothing can change
// while the engine runs, so each condition is asked once.
const supportsAnswers = new Map<string, boolean>();

function supportsRuleMatches(rule: CSSSupportsRule): boolean {
	const condition = rule.conditionText;
	let answer = supportsAnswers.get(condition);
	if (answer === undefined) {
		answer = supportsCondition(condition);
		if (supportsAnswers.size >= 512) {
			supportsAnswers.clear();
		}
		supportsAnswers.set(condition, answer);
	}
	return answer;
}

// css-conditional-3's grammar is narrow: `not` opens its own condition,
// a joined condition uses `and` throughout or `or` throughout, and
// operands and joiners alternate. A condition outside that grammar
// supports nothing.
function supportsConditionMatches(
	condition: CSSTree.SupportsNode,
	source: string,
): boolean {
	let matches: boolean | null = null;
	let joiner: string | null = null;
	let negate = false;
	let awaited = true;
	for (const part of condition.children?.toArray() ?? []) {
		if (part.type === "Identifier") {
			const word = toASCIILowercase(part.name ?? "");
			if (word === "not") {
				if (matches !== null || negate || !awaited) {
					return false;
				}
				negate = true;
				continue;
			}
			if ((word !== "and" && word !== "or") || awaited) {
				return false;
			}
			if (joiner !== null && joiner !== word) {
				return false;
			}
			joiner = word;
			awaited = true;
			continue;
		}
		if (!awaited || (joiner !== null && matches === null)) {
			return false;
		}
		let operand = supportsOperandMatches(part, source);
		if (negate) {
			operand = !operand;
		}
		matches = matches === null
			? operand
			: joiner === "or" ? matches || operand : matches && operand;
		awaited = false;
	}
	// A negated operand is a whole condition, so nothing may be joined to
	// it.
	if (awaited || matches === null || (negate && joiner !== null)) {
		return false;
	}
	return matches;
}

// A condition of any other shape (font-format(), font-tech()) is not
// supported.
function supportsOperandMatches(
	part: CSSTree.SupportsNode,
	source: string,
): boolean {
	const getSlice = (
		node: CSSTree.SupportsNode | null | undefined,
	): string | null =>
		node?.loc ? source.slice(node.loc.start.offset, node.loc.end.offset) : null;
	if (part.type === "Condition") {
		return supportsConditionMatches(part, source);
	}
	if (part.type === "SupportsDeclaration") {
		const value = getSlice(part.declaration?.value);
		return (
			value !== null &&
			CSSValues.supportsDeclaration(part.declaration?.property ?? "", value)
		);
	}
	// `selector(...)` asks whether a selector parses, which is exactly what
	// the cascade's own selector parser decides.
	if (part.type === "FeatureFunction" && part.feature === "selector") {
		const selector = getSlice(part.value);
		return selector !== null &&
			parseSelectorList(selector) !== null &&
			!namesInternalPseudoClass(selector);
	}
	return false;
}

// The one-argument form parses its text as a condition, and failing
// that, as a condition with the parentheses left off. That is
// css-conditional-3's pair of steps.
function cssSupports(conditionOrProperty: string, value?: string): boolean {
	if (value === undefined) {
		const condition = String(conditionOrProperty).trim();
		return supportsCondition(condition) || supportsCondition(`(${condition})`);
	}
	return CSSValues.supportsDeclaration(conditionOrProperty, value);
}

// The highlight registry belongs to one document, so each window gets a
// CSS of its own. A namespace object's members are its own properties,
// class string included, so they are copied rather than inherited.
function createCSSNamespace(document: Document): typeof CSSNamespace {
	const namespace =
		Object.defineProperties({}, Object.getOwnPropertyDescriptors(
			CSSNamespace,
		)) as typeof CSSNamespace;
	Object.defineProperty(namespace, "highlights", {
		value: getHighlightRegistry(document),
		enumerable: true,
	});
	return namespace;
}

const inlineStyles = new WeakMap<Element, CSSStyleDeclaration>();

// Declarations are stored as longhands. A shorthand write expands and a
// shorthand read reconstructs. An element-owned block and the `style`
// attribute are one store seen from two sides: a property write
// serializes through setAttribute, so attribute invalidation fires
// either way, and an attribute write reparses on the next read, detected
// by the text differing from what this object last serialized.
interface CSSStyleDeclarationSlots {
	// Set on what getComputedStyle() hands a page: a plain declaration
	// that reads through to the engine's own computed one.
	computedView?: CSSStyleDeclaration;
	element: Element | null;
	parentRule: CSSRule | null;
	onChange: (() => void) | null;
	// The at-rule whose descriptors CSSStyleDeclaration block holds, or empty for a block
	// of CSS properties. Only an at-rule's own grammar can validate its
	// descriptors.
	descriptors: string;
	keyframe: boolean;
	declarations: CSSValues.CSSDeclaration[];
	// `all` expands to every longhand there is, and a scan per lookup would
	// make serializing such a block cubic in its size.
	byName: Map<string, CSSValues.CSSDeclaration> | null;
	// The `style` attribute text CSSStyleDeclaration object last serialized or parsed.
	attributeText: string | null;
	// The declarations attributeText serialized, by count and last entry,
	// or -1 when it was parsed, so one appended can be written after it.
	serializedLength: number;
	serializedLast: CSSValues.CSSDeclaration | null;
	// The declarations expanded to longhands for the cascade.
	block: CSSValues.DeclarationBlock | null;
	// How many numeric index properties currently name a declaration.
	indexed: number;
	_sync: Step<CSSStyleDeclaration["_sync"]>;
}

const NO_DECLARATIONS: CSSValues.CSSDeclaration[] =
	Object.freeze([]) as unknown as CSSValues.CSSDeclaration[];

// A page repeats its style attributes, a mail client's in the hundreds,
// and what one parses to follows from its text alone. Each element gets
// its own copies, which setProperty writes to.
const PARSED_STYLE_TEXTS = 1024;
const parsedStyleTexts = new Map<string, readonly CSSValues.CSSDeclaration[]>();

interface CSSStyleDeclaration {
	readonly [internals]: CSSStyleDeclarationSlots;
}

class CSSStyleDeclaration {
	[index: number]: string;
	constructor(
		owner: {
			element?: Element;
			parentRule?: CSSRule;
			onChange?: () => void;
			descriptors?: string;
			keyframe?: boolean;
		} = {},
	) {
		seal(this, new.target, CSSStyleDeclaration);
		const slots = _(this);
		slots.declarations = NO_DECLARATIONS;
		slots.byName = null;
		slots.attributeText = null;
		slots.serializedLength = -1;
		slots.serializedLast = null;
		slots.block = null;
		slots.indexed = 0;
		slots.element = owner.element ?? null;
		slots.parentRule = owner.parentRule ?? null;
		slots.onChange = owner.onChange ?? null;
		slots.descriptors = owner.descriptors ?? "";
		slots.keyframe = Boolean(owner.keyframe);
	}

	get parentRule(): CSSRule | null {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.parentRule;
		}
		return slots.parentRule;
	}

	get length(): number {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.length;
		}
		slots._sync!();
		return slots.declarations.length;
	}

	get cssText(): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.cssText;
		}
		slots._sync!();
		return serializeDeclarations(this);
	}

	set cssText(text: string) {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			slots.computedView.cssText = text;
			return;
		}
		slots._sync!();
		slots.declarations = NO_DECLARATIONS;
		slots.byName?.clear();
		for (const declaration of CSSValues.parseDeclarationText(text ?? "")) {
			if (!isSupportedDeclaration(this, declaration.name)) {
				continue;
			}
			applyDeclaration(
				this,
				declaration.name,
				declaration.value,
				declaration.important,
				true,
			);
		}
		flushStyleAttribute(this);
	}

	item(index: number): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.item(index);
		}
		slots._sync!();
		return slots.declarations[index]?.name ?? "";
	}

	[Symbol.iterator](): IterableIterator<string> {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView[Symbol.iterator]();
		}
		slots._sync!();
		return slots.declarations.map((entry) => entry.name)[Symbol.iterator]();
	}

	getPropertyValue(property: string): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.getPropertyValue(property);
		}
		slots._sync!();
		const name = CSSValues.normalizePropertyName(property);
		const declared = findDeclaration(this, name);
		if (declared) {
			return CSSValues.readPendingValue(declared.value) === null
				? toAuthorValue(declared.value)
				: "";
		}
		const longhands = CSSValues.getLonghands(name);
		return longhands ? getShorthandValue(this, name, longhands) : "";
	}

	getPropertyPriority(property: string): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.getPropertyPriority(property);
		}
		slots._sync!();
		const name = CSSValues.normalizePropertyName(property);
		const declared = findDeclaration(this, name);
		if (declared) {
			return declared.important ? "important" : "";
		}
		const longhands = CSSValues.getLonghands(name);
		if (
			longhands &&
			longhands.every((longhand) => findDeclaration(this, longhand)?.important)
		) {
			return "important";
		}
		return "";
	}

	setProperty(property: string, value: string, priority?: string): void {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			slots.computedView.setProperty(property, value, priority);
			return;
		}
		slots._sync!();
		const name = CSSValues.normalizePropertyName(property);
		if (!isSupportedDeclaration(this, name)) {
			return;
		}
		// `[LegacyNullToEmptyString]`: null means the empty value, which
		// removes the declaration. Every other value is stringified, and
		// `undefined` stringifies to a value no property accepts, so the call
		// does nothing.
		const text = CSSValues.serializeCSSValue(
			value === null ? "" : String(value),
			name,
		);
		if (text === "") {
			this.removeProperty(name);
			return;
		}
		const priorityText = toASCIILowercase(String(priority ?? ""));
		if (priorityText !== "" && priorityText !== "important") {
			return;
		}
		if (applyDeclaration(this, name, text, priorityText === "important")) {
			flushStyleAttribute(this);
		}
	}

	removeProperty(property: string): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.removeProperty(property);
		}
		slots._sync!();
		const name = CSSValues.normalizePropertyName(property);
		const previous = this.getPropertyValue(name);
		let changed = removeDeclaration(this, name);
		for (const longhand of CSSValues.getLonghands(name) ?? []) {
			changed = removeDeclaration(this, longhand) || changed;
		}
		if (changed) {
			flushStyleAttribute(this);
		}
		return previous;
	}

	/**
	 * Reparse the `style` attribute if it changed since this object last wrote
	 * it.
	 */
	_sync?(this: Slots<CSSStyleDeclaration>): void {
		const slots = this;
		if (!slots.element) {
			return;
		}
		const text = getAttributeValue(slots.element, "style") ?? "";
		if (text === slots.attributeText) {
			return;
		}
		slots.attributeText = text;
		slots.serializedLength = -1;
		slots.declarations = NO_DECLARATIONS;
		slots.byName?.clear();
		const parsed = parsedStyleTexts.get(text);
		if (parsed !== undefined) {
			if (parsed.length > 0) {
				slots.declarations = parsed.map((entry) => ({...entry}));
				slots.byName ??= new Map();
				for (const entry of slots.declarations) {
					slots.byName.set(entry.name, entry);
				}
			}
		} else {
			for (const declaration of CSSValues.parseDeclarationText(text)) {
				applyDeclaration(
					getOwner(this),
					declaration.name,
					declaration.value,
					declaration.important,
					true,
				);
			}
			if (parsedStyleTexts.size >= PARSED_STYLE_TEXTS) {
				parsedStyleTexts.clear();
			}
			parsedStyleTexts.set(
				text,
				Object.freeze(
					slots.declarations.map((entry) => Object.freeze({...entry})),
				),
			);
		}
		invalidateDeclaration(getOwner(this));
	}
}

declareSealedRoot(CSSStyleDeclaration);

const EMPTY_DECLARATIONS: CSSValues.DeclarationBlock = Object.freeze({
	declarations: Object.freeze(Object.create(null)),
	important: Object.freeze(Object.create(null)),
	order: Object.freeze(Object.create(null)),
});

function getDeclarationBlock(
	style: CSSStyleDeclaration,
): CSSValues.DeclarationBlock {
	const styleSlots = _(style);
	styleSlots._sync!();
	if (styleSlots.declarations.length === 0) {
		return EMPTY_DECLARATIONS;
	}
	if (styleSlots.block) {
		return styleSlots.block;
	}

	const declarations: Record<string, string> = Object.create(null);
	const important: Record<string, boolean> = Object.create(null);
	const order: Record<string, number> = Object.create(null);
	const importantValues: Record<string, string> = Object.create(null);
	let undecomposed = false;
	styleSlots.declarations.forEach((entry, index) => {
		declarations[entry.name] = entry.value;
		order[entry.name] = index;
		if (entry.important) {
			important[entry.name] = true;
			importantValues[entry.name] = entry.value;
		}
		if (CSSValues.getLonghands(entry.name) !== undefined) {
			undecomposed = true;
		}
	});

	// A shorthand this engine does not decompose reaches the cascade as
	// whatever longhands it can name, with its importance applied to each.
	if (undecomposed) {
		for (const property of Object.keys(
			CSSValues.expandShorthands(importantValues),
		)) {
			important[property] = true;
		}
		styleSlots.declarations.forEach((entry, index) => {
			const expanded = CSSValues.expandShorthands({[entry.name]: entry.value});
			for (const property in expanded) {
				order[property] = index;
			}
		});
		styleSlots.block = {
			declarations: CSSValues.expandShorthands(declarations),
			important,
			order,
		};
	} else {
		styleSlots.block = {declarations, important, order};
	}
	// The block parse is the one path both the attribute and setProperty
	// forms of an inline transition come through.
	const document = styleSlots.element?.ownerDocument;
	const cascade = document ? documentCascades.get(document) : undefined;
	if (cascade && startsTransitions(styleSlots.block)) {
		cascade.transitionsExist = true;
	}
	return styleSlots.block;
}

// Only a duration or delay can make a transition run, so the property
// list alone does not open the sticky gate.
function startsTransitions(block: CSSValues.DeclarationBlock): boolean {
	return Boolean(
		block.declarations["transition-duration"] ||
		block.declarations["transition-delay"],
	);
}

// Reconstructs shorthands and keeps priority.
// An empty custom property, held as a space, reads as the empty string.
function toAuthorValue(value: string): string {
	return value === CSSValues.EMPTY_CUSTOM_VALUE ? "" : value;
}

function serializeDeclarations(block: CSSStyleDeclaration): string {
	const parts: string[] = [];
	const serialized = new Set<string>();
	// A shorthand this block cannot express is unexpressible at every one
	// of its longhands, because the declarations do not change during the
	// walk.
	const unserializable = new Set<string>();
	const blockSlots = _(block);
	// A longhand pending its shorthand's substitution has no value of its
	// own to write, so the shorthand is written where its first longhand
	// is, and the longhands declared since, which override it, after it.
	const pendingShorthands = new Map<string, string>();
	for (const declaration of blockSlots.declarations) {
		const pending = CSSValues.readPendingValue(declaration.value);
		if (pending !== null) {
			pendingShorthands.set(pending.shorthand, pending.value);
		}
	}
	for (const declaration of blockSlots.declarations) {
		if (serialized.has(declaration.name)) {
			continue;
		}
		const pendingShorthand = pendingShorthands.size === 0
			? undefined
			: CSSValues.getShorthands(declaration.name)
				.find((shorthand) => pendingShorthands.has(shorthand));
		if (pendingShorthand !== undefined) {
			const priority = declaration.important ? " !important" : "";
			parts.push(
				`${pendingShorthand}: ${
					pendingShorthands.get(pendingShorthand)
				}${priority};`,
			);
			const longhands = new Set(CSSValues.getLonghands(pendingShorthand));
			for (const other of blockSlots.declarations) {
				if (
					longhands.has(other.name) &&
					CSSValues.readPendingValue(other.value) === null
				) {
					parts.push(
						`${CSSValues.serializePropertyName(other.name)}: ${other.value}${
							other.important ? " !important" : ""
						};`,
					);
				}
			}
			for (const longhand of longhands) {
				serialized.add(longhand);
			}
			continue;
		}
		let text = "";
		for (const shorthand of CSSValues.getShorthands(declaration.name)) {
			if (unserializable.has(shorthand)) {
				continue;
			}
			const longhands = CSSValues.getLonghands(shorthand)!;
			// A shorthand covering more properties than the block holds cannot
			// be serialized from it, and `all` covers hundreds.
			if (longhands.length > blockSlots.declarations.length) {
				continue;
			}
			const value = getShorthandValue(block, shorthand, longhands);
			if (!value) {
				unserializable.add(shorthand);
				continue;
			}
			const important = findDeclaration(block, longhands[0])!.important;
			text = `${shorthand}: ${value}${important ? " !important" : ""};`;
			for (const longhand of longhands) {
				serialized.add(longhand);
			}
			break;
		}
		if (!text) {
			const priority = declaration.important ? " !important" : "";
			text = `${CSSValues.serializePropertyName(declaration.name)}: ${
				toAuthorValue(declaration.value)
			}${priority};`;
			serialized.add(declaration.name);
		}
		parts.push(text);
	}
	return parts.join(" ");
}

// Serializes to the `style` attribute, which is what invalidation
// observes.
function flushStyleAttribute(declaration: CSSStyleDeclaration): void {
	invalidateDeclaration(declaration);
	const declarationSlots = _(declaration);
	const element = declarationSlots.element;
	if (element) {
		const declarations = declarationSlots.declarations;
		const last = declarations.at(-1);
		declarationSlots.attributeText = appendsToSerialized(declaration)
			? `${
				declarations.length === 1 ? "" : `${declarationSlots.attributeText} `
			}${CSSValues.serializePropertyName(last!.name)}: ${last!.value}${
				last!.important ? " !important" : ""
			};`
			: serializeDeclarations(declaration);
		declarationSlots.serializedLength = declarations.length;
		declarationSlots.serializedLast = last ?? null;
		// The members that get here are [CEReactions], so an observed
		// style attribute's callback runs before they return.
		beginReactions();
		try {
			setAttributeByName(element, "style", declarationSlots.attributeText);
		} finally {
			endReactions();
		}
	}
	declarationSlots.onChange?.();
}

// Whether the block is what it last serialized with one declaration after,
// and that declaration serializes the same at the end of a block as on its
// own: no shorthand covers it and it waits on no shorthand's value.
function appendsToSerialized(declaration: CSSStyleDeclaration): boolean {
	const {declarations, serializedLength, serializedLast} = _(declaration);
	const last = declarations.at(-1);
	return last !== undefined &&
		serializedLength === declarations.length - 1 &&
		(serializedLength === 0 ||
			declarations[serializedLength - 1] === serializedLast) &&
		CSSValues.getShorthands(last.name).length === 0 &&
		CSSValues.getLonghands(last.name) === undefined &&
		CSSValues.readPendingValue(last.value) === null;
}

function invalidateDeclaration(declaration: CSSStyleDeclaration): void {
	const declarationSlots = _(declaration);
	declarationSlots.block = null;
	const declarations = declarationSlots.declarations;
	for (let i = declarations.length; i < declarationSlots.indexed; i++) {
		delete declaration[i];
	}
	for (let i = 0; i < declarations.length; i++) {
		if (
			i >= declarationSlots.indexed || declaration[i] !== declarations[i].name
		) {
			declaration[i] = declarations[i].name;
		}
	}
	declarationSlots.indexed = declarations.length;
}

function findDeclaration(
	declaration: CSSStyleDeclaration,
	property: string,
): CSSValues.CSSDeclaration | undefined {
	return _(declaration).byName?.get(property);
}

const KEYFRAME_EXCLUDED = /^animation(?:-|$)/;

const DESCRIPTOR_NAMES = new Map(
	Object.entries(CSS_AT_RULE_DESCRIPTORS)
		.map(([atRule, descriptors]) => [atRule, new Set(descriptors)] as const),
);

function isSupportedDeclaration(
	declaration: CSSStyleDeclaration,
	name: string,
): boolean {
	// A keyframe's block is one step of an animation, and the animation's
	// own properties describe the whole rather than the step.
	const declarationSlots = _(declaration);
	if (declarationSlots.keyframe && KEYFRAME_EXCLUDED.test(name)) {
		return false;
	}
	if (declarationSlots.descriptors) {
		// An at-rule's block holds its own descriptors. One this engine has no
		// descriptor list for accepts whatever it is given, which keeps
		// @font-feature-values' feature blocks working.
		const names = DESCRIPTOR_NAMES.get(declarationSlots.descriptors);
		return names ? names.has(name) : name !== "";
	}

	return CSSValues.isSupportedProperty(name);
}

// A declaration that changes the value moves to the END of the block.
// Restating one unchanged leaves it in place.
function storeDeclaration(
	declaration: CSSStyleDeclaration,
	name: string,
	value: string,
	important: boolean,
	cascade = false,
): boolean {
	const declared = findDeclaration(declaration, name);
	if (declared) {
		// Parsing a block is a cascade in miniature. A normal declaration does
		// not displace an important one already there.
		if (cascade && declared.important && !important) {
			return false;
		}
		if (declared.value === value && declared.important === important) {
			return false;
		}
		removeDeclaration(declaration, name);
	}
	const entry = {name, value, important};
	const declarationSlots = _(declaration);
	if (declarationSlots.declarations === NO_DECLARATIONS) {
		declarationSlots.declarations = [];
	}
	declarationSlots.declarations.push(entry);
	(declarationSlots.byName ??= new Map()).set(name, entry);
	return true;
}

function removeDeclaration(
	declaration: CSSStyleDeclaration,
	name: string,
): boolean {
	const declarationSlots = _(declaration);
	const index = declarationSlots.declarations.findIndex(
		(entry) => entry.name === name,
	);
	if (index === -1) {
		return false;
	}
	declarationSlots.declarations.splice(index, 1);
	declarationSlots.byName?.delete(name);
	return true;
}

function applyDeclaration(
	declaration: CSSStyleDeclaration,
	name: string,
	value: string,
	important: boolean,
	cascade = false,
): boolean {
	// A declaration whose value does not parse is not stored at all, so a
	// shorthand with one bad component is dropped whole rather than leaving
	// its good components behind.
	if (!CSSValues.isValidDeclaration(name, value, _(declaration).descriptors)) {
		return false;
	}
	const expanded = CSSValues.expandShorthandValue(name, value);
	// A shorthand this engine does not decompose (`font: menu`, a system
	// font) is stored whole, and still covers its longhands: any declared
	// on their own are dropped, as the standard's set-a-declaration does.
	let changed = false;
	if (!expanded) {
		for (const longhand of CSSValues.getLonghands(name) ?? []) {
			if (
				cascade &&
				findDeclaration(declaration, longhand)?.important &&
				!important
			) {
				continue;
			}
			changed = removeDeclaration(declaration, longhand) || changed;
		}
		return storeDeclaration(declaration, name, value, important, cascade) ||
			changed;
	}
	changed = removeDeclaration(declaration, name);
	for (const longhand of CSSValues.getLonghands(name)!) {
		if (longhand in expanded) {
			continue;
		}
		if (
			cascade && findDeclaration(declaration, longhand)?.important && !important
		) {
			continue;
		}
		changed = removeDeclaration(declaration, longhand) || changed;
	}
	for (const [longhand, longhandValue] of Object.entries(expanded)) {
		changed =
			storeDeclaration(
				declaration,
				longhand,
				longhandValue,
				important,
				cascade,
			) || changed;
	}
	return changed;
}

// Returns "" when the longhands do not agree on one value.
function getShorthandValue(
	declaration: CSSStyleDeclaration,
	shorthand: string,
	longhands: readonly string[],
): string {
	let important: boolean | null = null;
	for (const longhand of longhands) {
		const declared = findDeclaration(declaration, longhand);
		if (!declared) {
			return "";
		}
		if (important === null) {
			important = declared.important;
		} else if (important !== declared.important) {
			return "";
		}
	}
	return CSSValues.serializeShorthandValue(
		shorthand,
		longhands,
		(longhand) => findDeclaration(declaration, longhand)!.value,
	);
}

// A [LegacyNullToEmptyString] CSSOMString: null is empty, undefined is
// "undefined", and a value with no string conversion, such as a Symbol,
// throws.
function toNullableString(value: unknown): string {
	return value === null ? "" : `${value as string}`;
}

// Reflects every property in the index as an IDL attribute, which is
// what separates it from an at-rule's descriptor blocks. `cssFloat`
// exists on a style rule's block and not on an @page's.
class CSSStyleProperties extends CSSStyleDeclaration {}

for (const property of CSS_PROPERTIES) {
	const descriptor: PropertyDescriptor = {
		get(this: CSSStyleDeclaration) {
			return this.getPropertyValue(property);
		},
		set(this: CSSStyleDeclaration, value: unknown) {
			this.setProperty(property, toNullableString(value));
		},
		configurable: true,
		enumerable: true,
	};
	const names = [CSSValues.camelCaseProperty(property)];
	if (property.startsWith("-webkit-")) {
		names.push(CSSValues.camelCaseProperty(property, true));
	}
	if (property !== names[0]) {
		names.push(property);
	}
	if (property === "float") {
		names.push("cssFloat");
	}
	for (const [index, name] of names.entries()) {
		Object.defineProperty(CSSStyleProperties.prototype, name, {
			...descriptor,
			enumerable: index === 0,
		});
	}
}

const pageViews = new WeakMap<Element, Map<string, CSSStyleProperties>>();

// The engine resolves a computed style through classes of its own, which
// a page must not find in a prototype chain. What a page gets is a plain
// CSSStyleProperties that reads through to the engine's, one per element
// and pseudo-element, so asking again returns the same object. A restyle
// gives the element a new declaration, and the view reads through to it.
function getPageView(
	source: CSSStyleDeclaration,
	element: Element,
	pseudoElement: string,
): CSSStyleProperties {
	let views = pageViews.get(element);
	if (views === undefined) {
		views = new Map();
		pageViews.set(element, views);
	}
	let view = views.get(pseudoElement);
	if (view === undefined) {
		view = createIndexedView();
		seal(view, CSSStyleProperties, CSSStyleDeclaration);
		views.set(pseudoElement, view);
	}
	_(view).computedView = source;
	return view;
}

// The array index a property key names, or -1.
function toArrayIndex(key: string | symbol): number {
	if (typeof key !== "string" || key === "") {
		return -1;
	}
	const code = key.charCodeAt(0);
	if (code < 48 || code > 57) {
		return -1;
	}
	const index = Number(key);
	return String(index) === key && index < 4294967295 ? index : -1;
}

// A computed style has several hundred indices, one per property, and a
// page asks for the styles of elements it has just made. Defining each as
// a property took most of a getComputedStyle call, so the view answers
// them as Web IDL's legacy platform objects do (§3.9): an index below the
// length is a read-only property holding that item, read when asked, and
// no index can be written or defined.
class IndexedViewHandler implements ProxyHandler<CSSStyleProperties> {
	view!: CSSStyleProperties;

	supported(key: string | symbol): number {
		const index = toArrayIndex(key);
		return index !== -1 && index < this.view.length ? index : -1;
	}

	get(
		object: CSSStyleProperties,
		key: string | symbol,
		receiver: unknown,
	): unknown {
		const index = this.supported(key);
		return index === -1
			? Reflect.get(object, key, receiver)
			: this.view.item(index);
	}

	getOwnPropertyDescriptor(
		object: CSSStyleProperties,
		key: string | symbol,
	): PropertyDescriptor | undefined {
		const index = this.supported(key);
		return index === -1
			? Reflect.getOwnPropertyDescriptor(object, key)
			: {
				value: this.view.item(index),
				writable: false,
				enumerable: true,
				configurable: true,
			};
	}

	has(object: CSSStyleProperties, key: string | symbol): boolean {
		return this.supported(key) !== -1 || Reflect.has(object, key);
	}

	set(
		object: CSSStyleProperties,
		key: string | symbol,
		value: unknown,
		receiver: unknown,
	): boolean {
		return toArrayIndex(key) === -1 &&
			Reflect.set(object, key, value, receiver);
	}

	defineProperty(
		object: CSSStyleProperties,
		key: string | symbol,
		descriptor: PropertyDescriptor,
	): boolean {
		return toArrayIndex(key) === -1 &&
			Reflect.defineProperty(object, key, descriptor);
	}

	deleteProperty(object: CSSStyleProperties, key: string | symbol): boolean {
		const index = toArrayIndex(key);
		return index === -1
			? Reflect.deleteProperty(object, key)
			: index >= this.view.length;
	}

	ownKeys(object: CSSStyleProperties): Array<string | symbol> {
		const keys: Array<string | symbol> = [];
		for (let index = 0, end = this.view.length; index < end; index++) {
			keys.push(String(index));
		}
		return [...keys, ...Reflect.ownKeys(object)];
	}

	preventExtensions(): boolean {
		return false;
	}
}

function createIndexedView(): CSSStyleProperties {
	const handler = new IndexedViewHandler();
	// eslint-disable-next-line no-restricted-globals
	handler.view = new Proxy(
		Object.create(CSSStyleProperties.prototype) as CSSStyleProperties,
		handler,
	);
	return handler.view;
}

// An error thrown out of a stylesheet has to be the document's own
// DOMException. A sheet reaches its document through its owner node. A
// constructed sheet has none, and uses the realm whose bindings are
// running, the one its methods came from.
function getSheetView(
	sheet: CSSStyleSheet | null | undefined,
): object | undefined {
	const owner = sheet ? sheet.ownerNode : null;
	const document = owner === null ? null : owner.ownerDocument;
	return document === null ? undefined : (document.defaultView ?? undefined);
}

function typeError(message: string, sheet?: CSSStyleSheet | null): TypeError {
	const view = getSheetView(sheet) ?? getActiveRealm()?.global;
	const Constructor =
		(view as unknown as {TypeError?: typeof TypeError} | undefined)
			?.TypeError ?? TypeError;
	return new Constructor(message);
}

function domException(
	message: string,
	name: string,
	sheet?: CSSStyleSheet | null,
): DOMException {
	const view = getSheetView(sheet) ?? getActiveRealm()?.global;
	const Exception =
		(view as unknown as {DOMException?: typeof DOMException} | undefined)
			?.DOMException ?? DOMException;
	return new Exception(message, name);
}

// Registered per sheet rather than exposed on it, so a rule can reach
// its sheet's consumer without the sheet exposing a method authors
// should not see.
const sheetNotifiers = new WeakMap<CSSStyleSheet, (added?: CSSRule) => void>();

// A rule tells its sheet when it changes, and a rule being built changes
// as it is filled in. Those changes are the sheet's own construction, so
// they reach no one: told per rule, a shadow root's sheet re-ran its
// root's restyle once for every rule, from inside the parse that restyle
// had started.
const sheetsBeingBuilt = new WeakSet<CSSStyleSheet>();

// The rules no style is read from: a page that adds its @keyframes one
// at a time had every sheet parsed again, and the document restyled,
// for each.
function stylesNothing(rule: CSSRule): boolean {
	return (
		implementsInterface(rule, CSSKeyframesRule) ||
		implementsInterface(rule, CSSFontFaceRule) ||
		implementsInterface(rule, CSSPageRule) ||
		implementsInterface(rule, CSSCounterStyleRule) ||
		implementsInterface(rule, CSSPropertyRule) ||
		implementsInterface(rule, CSSFontPaletteValuesRule) ||
		implementsInterface(rule, CSSFontFeatureValuesRule)
	);
}

// Counts every change to any sheet's rules, so what was read of a sheet
// is known to be what it holds.
let sheetVersion = 0;

// `added` is the rule the change put among the sheet's others, when
// that is all the change was.
function sheetChanged(
	sheet: CSSStyleSheet | null | undefined,
	added?: CSSRule,
): void {
	sheetVersion++;
	if (sheet && !sheetsBeingBuilt.has(sheet)) {
		sheetNotifiers.get(sheet)?.(added);
	}
}

function buildRules<T>(sheet: CSSStyleSheet | null, build: () => T): T {
	if (sheet === null || sheetsBeingBuilt.has(sheet)) {
		return build();
	}
	sheetsBeingBuilt.add(sheet);
	try {
		return build();
	} finally {
		sheetsBeingBuilt.delete(sheet);
	}
}

interface IndexedCollection {
	readonly length: number;
	item(index: number): unknown;
	[index: number]: unknown;
}

// How many index properties a list has defined on itself, kept in its
// record.
interface IndexedSlots {
	indexCount?: number;
}

function indexedSlots(list: object): IndexedSlots {
	return _(list) as IndexedSlots;
}

// Provides `list[0]` alongside `list.item(0)`, reading through item() so
// the values stay live. Accessors beat a Proxy: every non-index read of
// a proxied list pays the get trap, and each method read pays a bind.
function syncIndexed(collection: object, items?: readonly unknown[]): void {
	const list = collection as IndexedCollection;
	const previous = indexedSlots(list).indexCount ?? 0;
	const length = items ? items.length : list.length;
	for (let index = previous; index < length; index++) {
		Object.defineProperty(list, index, {
			get: items
				? (): unknown => items[index]
				: (): unknown => list.item(index) ?? undefined,
			enumerable: true,
			configurable: true,
		});
	}
	for (let index = length; index < previous; index++) {
		delete list[index];
	}
	indexedSlots(list).indexCount = length;
}

export interface MediaListSlots {
	// Mutated in place, so a list an author holds stays current.
	media: string[];
	onChange: (() => void) | null;
}

export interface MediaList {
	readonly [internals]: MediaListSlots;
}

/** The media queries a sheet or an `@media` rule applies under. */
export class MediaList implements globalThis.MediaList {
	[index: number]: string;

	constructor(mediaText = "", onChange?: () => void) {
		seal(this, new.target, MediaList);
		const slots = _(this);
		slots.media = [];
		slots.onChange = onChange ?? null;
		parseMediaText(this, mediaText);
	}

	get mediaText(): string {
		return _(this).media.join(", ");
	}

	set mediaText(text: string) {
		parseMediaText(this, text);
		_(this).onChange?.();
	}

	get length(): number {
		return _(this).media.length;
	}

	item(index: number): string | null {
		return _(this).media[index] ?? null;
	}

	// Parsed as a SINGLE media query. A comma-separated list parses to
	// nothing and the call does nothing.
	appendMedium(medium: string): void {
		if (arguments.length === 0) {
			throw typeError("appendMedium requires a medium");
		}
		const text = CSSValues.stripCSSComments(String(medium));
		if (
			text.trim() === "" || CSSValues.splitMediaQueryList(text).length !== 1
		) {
			return;
		}
		const query = CSSValues.readMediaQuery(text);
		const slots = _(this);
		if (slots.media.includes(query)) {
			return;
		}
		slots.media.push(query);
		syncIndexed(this);
		slots.onChange?.();
	}

	deleteMedium(medium: string): void {
		if (arguments.length === 0) {
			throw typeError("deleteMedium requires a medium");
		}
		const text = CSSValues.stripCSSComments(String(medium));
		const query = CSSValues.splitMediaQueryList(text).length === 1
			? CSSValues.readMediaQuery(text)
			: "";
		const slots = _(this);
		const kept = slots.media.filter((entry) => entry !== query);
		if (kept.length === slots.media.length) {
			throw domException(`No such medium: ${medium}`, "NotFoundError");
		}
		slots.media.length = 0;
		slots.media.push(...kept);
		syncIndexed(this);
		slots.onChange?.();
	}

	[Symbol.iterator](): ArrayIterator<string> {
		return _(this).media[Symbol.iterator]();
	}

	toString(): string {
		return this.mediaText;
	}
}

declareSealedRoot(MediaList);

function parseMediaText(list: MediaList, text: string): void {
	const listSlots = _(list);
	listSlots.media.length = 0;
	const stripped = CSSValues.stripCSSComments(String(text ?? ""));
	if (stripped.trim() !== "") {
		for (const query of CSSValues.splitMediaQueryList(stripped)) {
			listSlots.media.push(CSSValues.readMediaQuery(query));
		}
	}
	syncIndexed(list);
}

// Stored beside the rule so deleting one can cut the link. A removed
// rule belongs to no stylesheet, and reports that. The removed rule
// itself has no parent rule either. The rules inside it keep theirs.
const ruleSheets = new WeakMap<CSSRule, CSSStyleSheet | null>();

function detachRule(rule: CSSRule): void {
	_(rule).parentRule = null;
	detachFromSheet(rule);
}

function detachFromSheet(rule: CSSRule): void {
	ruleSheets.set(rule, null);
	const group = rule as {cssRules?: CSSRuleList};
	if (group.cssRules) {
		for (const child of Array.from(group.cssRules)) {
			detachFromSheet(child);
		}
	}
}

const RULE_TYPES = {
	STYLE_RULE: 1,
	CHARSET_RULE: 2,
	IMPORT_RULE: 3,
	MEDIA_RULE: 4,
	FONT_FACE_RULE: 5,
	PAGE_RULE: 6,
	KEYFRAMES_RULE: 7,
	KEYFRAME_RULE: 8,
	NAMESPACE_RULE: 10,
	COUNTER_STYLE_RULE: 11,
	SUPPORTS_RULE: 12,
	FONT_FEATURE_VALUES_RULE: 14,
} as const;

interface CSSRuleSlots {
	parentRule: CSSRule | null;
}

interface CSSRule {
	readonly [internals]: CSSRuleSlots;
}

abstract class CSSRule {
	static readonly STYLE_RULE = RULE_TYPES.STYLE_RULE;
	static readonly CHARSET_RULE = RULE_TYPES.CHARSET_RULE;
	static readonly IMPORT_RULE = RULE_TYPES.IMPORT_RULE;
	static readonly MEDIA_RULE = RULE_TYPES.MEDIA_RULE;
	static readonly FONT_FACE_RULE = RULE_TYPES.FONT_FACE_RULE;
	static readonly PAGE_RULE = RULE_TYPES.PAGE_RULE;
	static readonly KEYFRAMES_RULE = RULE_TYPES.KEYFRAMES_RULE;
	static readonly KEYFRAME_RULE = RULE_TYPES.KEYFRAME_RULE;
	static readonly NAMESPACE_RULE = RULE_TYPES.NAMESPACE_RULE;
	static readonly COUNTER_STYLE_RULE = RULE_TYPES.COUNTER_STYLE_RULE;
	static readonly SUPPORTS_RULE = RULE_TYPES.SUPPORTS_RULE;
	static readonly FONT_FEATURE_VALUES_RULE =
		RULE_TYPES.FONT_FEATURE_VALUES_RULE;

	constructor(
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		seal(this, new.target, CSSRule);
		ruleSheets.set(this, parentStyleSheet);
		_(this).parentRule = parentRule;
	}

	abstract get type(): number;
	abstract get cssText(): string;

	get parentRule(): CSSRule | null {
		return _(this).parentRule;
	}

	get parentStyleSheet(): CSSStyleSheet | null {
		return ruleSheets.get(this) ?? null;
	}
}

declareSealedRoot(CSSRule);

for (const [name, value] of Object.entries(RULE_TYPES)) {
	Object.defineProperty(CSSRule.prototype, name, {value, enumerable: true});
}

function notifyRule(rule: CSSRule): void {
	sheetChanged(rule.parentStyleSheet);
}

interface CSSGroupingRuleSlots extends CSSRuleSlots {
	rules: CSSRule[];
	ruleList: CSSRuleList;
}

interface CSSGroupingRule {
	readonly [internals]: CSSGroupingRuleSlots;
}

abstract class CSSGroupingRule extends CSSRule {
	constructor(
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule);
		const slots = _(this);
		slots.rules = [];
		slots.ruleList = createRuleList(slots.rules);
		if (build) {
			slots.rules.push(...build(this));
			syncIndexed(slots.ruleList);
		}
	}

	get cssRules(): CSSRuleList {
		return _(this).ruleList;
	}

	insertRule(text: string, index = 0): number {
		if (arguments.length === 0) {
			throw typeError(
				"insertRule requires a rule",
				this.parentStyleSheet ?? undefined,
			);
		}
		const slots = _(this);
		if (index > slots.rules.length) {
			throw domException(
				`Cannot insert at index ${index}`,
				"IndexSizeError",
				this.parentStyleSheet,
			);
		}
		const inserted = parseRuleText(text, this.parentStyleSheet, this);
		if (
			implementsInterface(inserted, CSSImportRule) ||
			implementsInterface(inserted, CSSNamespaceRule)
		) {
			throw domException(
				"Only a stylesheet may hold that rule",
				"HierarchyRequestError",
				this.parentStyleSheet,
			);
		}
		slots.rules.splice(index, 0, inserted);
		syncIndexed(slots.ruleList);
		notifyRule(this);
		return index;
	}

	deleteRule(index: number): void {
		if (arguments.length === 0) {
			throw typeError(
				"deleteRule requires an index",
				this.parentStyleSheet ?? undefined,
			);
		}
		const slots = _(this);
		if (index >= slots.rules.length) {
			throw domException(
				`Cannot delete at index ${index}`,
				"IndexSizeError",
				this.parentStyleSheet,
			);
		}
		detachRule(slots.rules[index]);
		slots.rules.splice(index, 1);
		syncIndexed(slots.ruleList);
		notifyRule(this);
	}
}

function serializeGroupRules(group: CSSGroupingRule): string {
	return Array.from(group.cssRules)
		.map((rule) => `\n  ${rule.cssText.replace(/\n/g, "\n  ")}`)
		.join("");
}

abstract class CSSConditionRule extends CSSGroupingRule {
	abstract get conditionText(): string;
}

// Avoids the serialize-and-reparse a cssText assignment would run. The
// filters are the cssText setter's.
function assignDeclarations(
	block: CSSStyleDeclaration,
	declarations: readonly CSSValues.CSSDeclaration[],
): void {
	for (const declaration of declarations) {
		if (!isSupportedDeclaration(block, declaration.name)) {
			continue;
		}
		const {name, value, important} = declaration;
		applyDeclaration(block, name, value, important, true);
	}
	flushStyleAttribute(block);
}

interface CSSStyleRuleSlots extends CSSGroupingRuleSlots {
	selectors: CSSTree.SelectorNode;
	selectorText: string | null;
	style: CSSStyleDeclaration;
}

interface CSSStyleRule {
	readonly [internals]: CSSStyleRuleSlots;
}

class CSSStyleRule extends CSSGroupingRule {
	constructor(
		selectors: CSSTree.SelectorNode,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		const slots = _(this);
		slots.selectorText = null;
		slots.selectors = selectors;
		slots.style = new CSSStyleProperties({
			parentRule: this,
			onChange: () => notifyRule(this),
		});
		if (typeof block === "string") {
			slots.style.cssText = block;
		} else {
			assignDeclarations(slots.style, block);
		}
	}

	get type(): number {
		return RULE_TYPES.STYLE_RULE;
	}

	// Serialized on first read, because whether `*|E` keeps its prefix
	// depends on `@namespace` rules that are only in place once parsing
	// finishes.
	get selectorText(): string {
		const slots = _(this);
		return (
			slots.selectorText ??= serializeSelectorList(
				slots.selectors,
				getSheetNamespaces(this.parentStyleSheet),
			)
		);
	}

	/** A selector that does not parse leaves the rule unchanged. */
	set selectorText(selector: string) {
		const selectors = parseSelectorList(selector);
		if (!selectors) {
			return;
		}
		const slots = _(this);
		slots.selectors = selectors;
		slots.selectorText = null;
		notifyRule(this);
	}

	get style(): CSSStyleDeclaration {
		return _(this).style;
	}

	/** `[PutForwards=cssText]`: assigning a block assigns its text. */
	set style(text: string) {
		_(this).style.cssText = String(text);
	}

	get cssText(): string {
		const declarations = _(this).style.cssText;
		const nested = serializeGroupRules(this);
		const selector = this.selectorText;
		if (nested) {
			return `${selector} { ${declarations}${nested}\n}`;
		}
		return declarations ? `${selector} { ${declarations} }` : `${selector} { }`;
	}
}

// A sheet opens with @layer statements, then @import rules, then
// @namespace rules, and either of the last two anywhere else is dropped,
// as css-cascade-5 and css-namespaces-3 place them.
const PRELUDE_LAYERS = 0;
const PRELUDE_IMPORTS = 1;
const PRELUDE_NAMESPACES = 2;
const PRELUDE_OVER = 3;

function getPreludeStage(rule: CSSRule): number {
	if (implementsInterface(rule, CSSLayerStatementRule)) {
		return PRELUDE_LAYERS;
	}
	if (implementsInterface(rule, CSSImportRule)) {
		return PRELUDE_IMPORTS;
	}
	if (implementsInterface(rule, CSSNamespaceRule)) {
		return PRELUDE_NAMESPACES;
	}
	return PRELUDE_OVER;
}

function getSheetNamespaces(
	sheet: CSSStyleSheet | null,
): SelectorNamespaces | undefined {
	if (!sheet) {
		return undefined;
	}
	const namespaces: SelectorNamespaces = {default: null, prefixes: new Map()};
	const rules = _(sheet).rules;
	for (let index = 0; index < rules.length; index++) {
		const rule = rules[index];
		if (getPreludeStage(rule) === PRELUDE_OVER) {
			break;
		}
		if (!(implementsInterface(rule, CSSNamespaceRule))) {
			continue;
		}
		if (rule.prefix === "") {
			namespaces.default = rule.namespaceURI;
		} else {
			namespaces.prefixes.set(
				CSSTree.ident.decode(rule.prefix),
				rule.namespaceURI,
			);
		}
	}
	return namespaces;
}

// One class per at-rule that declares descriptors. A descriptor is
// named only inside its own at-rule, so `src` exists on
// CSSFontFaceDescriptors and nothing else.

const DESCRIPTOR_BLOCKS = new Map<string, typeof CSSStyleDeclaration>();

for (const [atRule, descriptors] of Object.entries(CSS_AT_RULE_DESCRIPTORS)) {
	const name = `CSS${atRule.slice(1).replace(
		/(?:^|-)([a-z])/g,
		(_, letter: string) => letter.toUpperCase(),
	)}Descriptors`;
	const block = class extends CSSStyleDeclaration {};
	Object.defineProperty(block, "name", {value: name, configurable: true});
	Object.defineProperty(block.prototype, Symbol.toStringTag, {
		value: name,
		configurable: true,
	});
	for (const descriptor of descriptors) {
		const attribute = CSSValues.camelCaseProperty(descriptor);
		for (const [index, key] of [attribute, descriptor].entries()) {
			if (index === 1 && key === attribute) {
				continue;
			}
			Object.defineProperty(block.prototype, key, {
				get(this: CSSStyleDeclaration) {
					return this.getPropertyValue(descriptor);
				},
				set(this: CSSStyleDeclaration, value: unknown) {
					this.setProperty(descriptor, toNullableString(value));
				},
				configurable: true,
				enumerable: index === 0,
			});
		}
	}
	DESCRIPTOR_BLOCKS.set(atRule, block);
}

interface CSSDeclarationBlockOwnerSlots extends CSSRuleSlots {
	style: CSSStyleDeclaration;
}

interface CSSDeclarationBlockOwner extends CSSRule {
	readonly [internals]: CSSDeclarationBlockOwnerSlots;
}

// The block an at-rule with descriptors holds: @font-face, @page, a
// keyframe, @counter-style, @property and @font-palette-values each call
// this from their constructor.
function initDeclarationBlock(
	rule: CSSDeclarationBlockOwner,
	atRule: string,
	block: string | readonly CSSValues.CSSDeclaration[],
): void {
	const Block =
		(atRule ? DESCRIPTOR_BLOCKS.get(atRule) : undefined) ?? CSSStyleProperties;
	const ruleSlots = _(rule);
	ruleSlots.style = new Block({
		parentRule: rule,
		onChange: () => notifyRule(rule),
		// A descriptor block declares descriptors, not CSS properties, so
		// the property index does not restrict what it may hold.
		descriptors: atRule,
		keyframe: implementsInterface(rule, CSSKeyframeRule),
	});
	if (typeof block === "string") {
		ruleSlots.style.cssText = block;
	} else {
		assignDeclarations(ruleSlots.style, block);
	}
}

function declarationBlockText(
	prelude: string,
	style: CSSStyleDeclaration,
): string {
	const declarations = style.cssText;
	return declarations ? `${prelude} { ${declarations} }` : `${prelude} { }`;
}

interface CSSFontFaceRule {
	readonly [internals]: CSSDeclarationBlockOwnerSlots;
}

/** `@font-face`: the descriptors of a font this terminal will never load. */
class CSSFontFaceRule extends CSSRule {
	constructor(
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		super(parentStyleSheet, parentRule);
		initDeclarationBlock(this, "@font-face", block);
	}

	get type(): number {
		return RULE_TYPES.FONT_FACE_RULE;
	}

	get style(): CSSStyleDeclaration {
		return _(this).style;
	}

	/** `[PutForwards=cssText]`: assigning a block assigns its text. */
	set style(text: string) {
		_(this).style.cssText = String(text);
	}

	get cssText(): string {
		return declarationBlockText("@font-face", _(this).style);
	}
}

// Declarations that follow a nested rule, or sit in a conditional rule
// nested in a style rule. They apply with the enclosing style rule's
// selectors, in the place they were written.
interface CSSNestedDeclarationsSlots extends CSSRuleSlots {
	style: CSSStyleProperties;
}

interface CSSNestedDeclarations {
	readonly [internals]: CSSNestedDeclarationsSlots;
}

class CSSNestedDeclarations extends CSSRule {
	constructor(
		block: readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		super(parentStyleSheet, parentRule);
		const slots = _(this);
		slots.style = new CSSStyleProperties({
			parentRule: this,
			onChange: () => notifyRule(this),
		});
		assignDeclarations(slots.style, block);
	}

	get type(): number {
		return 0;
	}

	get style(): CSSStyleDeclaration {
		return _(this).style;
	}

	/** `[PutForwards=cssText]`: assigning a block assigns its text. */
	set style(text: string) {
		_(this).style.cssText = String(text);
	}

	get cssText(): string {
		return _(this).style.cssText;
	}
}

Object.defineProperty(CSSNestedDeclarations.prototype, Symbol.toStringTag, {
	value: "CSSNestedDeclarations",
	configurable: true,
});

interface CSSPageRuleSlots extends CSSDeclarationBlockOwnerSlots {
	selectorText: string;
}

interface CSSPageRule {
	readonly [internals]: CSSPageRuleSlots;
}

/** `@page`: the page selector and its descriptors. */
class CSSPageRule extends CSSRule {
	constructor(
		selectorText: string,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		super(parentStyleSheet, parentRule);
		initDeclarationBlock(this, "@page", block);
		_(this).selectorText = CSSValues.serializePageSelector(selectorText);
	}

	get type(): number {
		return RULE_TYPES.PAGE_RULE;
	}

	get selectorText(): string {
		return _(this).selectorText;
	}

	set selectorText(selector: string) {
		_(this).selectorText = CSSValues.serializePageSelector(String(selector));
		notifyRule(this);
	}

	get style(): CSSStyleDeclaration {
		return _(this).style;
	}

	/** `[PutForwards=cssText]`: assigning a block assigns its text. */
	set style(text: string) {
		_(this).style.cssText = String(text);
	}

	get cssText(): string {
		const slots = _(this);
		return declarationBlockText(
			slots.selectorText ? `@page ${slots.selectorText}` : "@page",
			slots.style,
		);
	}
}

// A named at-rule with a descriptor block, `@counter-style x { ... }`
// and the like: the name is the prelude and the block holds the
// descriptors.
interface CSSNamedRuleSlots extends CSSDeclarationBlockOwnerSlots {
	name: string;
}

interface CSSNamedRule extends CSSDeclarationBlockOwner {
	readonly [internals]: CSSNamedRuleSlots;
}

function initNamedRule(
	rule: CSSNamedRule,
	atRule: string,
	name: string,
	block: string | readonly CSSValues.CSSDeclaration[],
): void {
	initDeclarationBlock(rule, atRule, block);
	_(rule).name = name.trim();
}

interface CSSCounterStyleRule {
	readonly [internals]: CSSNamedRuleSlots;
}

/** `@counter-style`: a counter's name and the descriptors that define it. */
class CSSCounterStyleRule extends CSSRule {
	constructor(
		name: string,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		initNamedRule(this, "@counter-style", name, block);
	}

	get type(): number {
		return RULE_TYPES.COUNTER_STYLE_RULE;
	}

	get name(): string {
		return _(this).name;
	}

	set name(name: string) {
		const text = String(name).trim();
		if (!text) {
			return;
		}
		_(this).name = text;
		notifyRule(this);
	}

	get cssText(): string {
		const slots = _(this);
		return declarationBlockText(`@counter-style ${slots.name}`, slots.style);
	}
}

interface CSSPropertyRule {
	readonly [internals]: CSSNamedRuleSlots;
}

/** `@property`: a custom property's registration. */
class CSSPropertyRule extends CSSRule {
	constructor(
		name: string,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		initNamedRule(this, "@property", name, block);
	}

	get type(): number {
		return 0;
	}

	get name(): string {
		return _(this).name;
	}

	get syntax(): string {
		return _(this).style.getPropertyValue("syntax");
	}

	get inherits(): boolean {
		return _(this).style.getPropertyValue("inherits") === "true";
	}

	get initialValue(): string | null {
		return _(this).style.getPropertyValue("initial-value") || null;
	}

	get cssText(): string {
		const slots = _(this);
		return declarationBlockText(`@property ${slots.name}`, slots.style);
	}
}

interface CSSFontPaletteValuesRule {
	readonly [internals]: CSSNamedRuleSlots;
}

/** `@font-palette-values`: a palette's name and its descriptors. */
class CSSFontPaletteValuesRule extends CSSRule {
	constructor(
		name: string,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		initNamedRule(this, "@font-palette-values", name, block);
	}

	get type(): number {
		return 0;
	}

	get name(): string {
		return _(this).name;
	}

	get fontFamily(): string {
		return _(this).style.getPropertyValue("font-family");
	}

	get basePalette(): string {
		return _(this).style.getPropertyValue("base-palette");
	}

	get overrideColors(): string {
		return _(this).style.getPropertyValue("override-colors");
	}

	get cssText(): string {
		const slots = _(this);
		return declarationBlockText(
			`@font-palette-values ${slots.name}`,
			slots.style,
		);
	}
}

interface CSSKeyframeRuleSlots extends CSSDeclarationBlockOwnerSlots {
	keyText: string;
}

interface CSSKeyframeRule {
	readonly [internals]: CSSKeyframeRuleSlots;
}

/** One keyframe of an `@keyframes` rule: its offsets and its declarations. */
class CSSKeyframeRule extends CSSRule {
	constructor(
		keyText: string,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		super(parentStyleSheet, parentRule);
		initDeclarationBlock(this, "", block);
		_(this).keyText = CSSValues.serializeKeyText(keyText);
	}

	get type(): number {
		return RULE_TYPES.KEYFRAME_RULE;
	}

	get keyText(): string {
		return _(this).keyText;
	}

	set keyText(text: string) {
		const serialized = CSSValues.serializeKeyText(String(text));
		if (!serialized) {
			throw domException(
				`Cannot parse keyText: ${text}`,
				"SyntaxError",
				this.parentStyleSheet,
			);
		}
		_(this).keyText = serialized;
		notifyRule(this);
	}

	get style(): CSSStyleDeclaration {
		return _(this).style;
	}

	/** `[PutForwards=cssText]`: assigning a block assigns its text. */
	set style(text: string) {
		_(this).style.cssText = String(text);
	}

	get cssText(): string {
		const slots = _(this);
		return declarationBlockText(slots.keyText, slots.style);
	}
}

interface CSSMediaRuleSlots extends CSSGroupingRuleSlots {
	media: MediaList;
}

interface CSSMediaRule {
	readonly [internals]: CSSMediaRuleSlots;
}

/** `@media`: the rules that apply when the viewport matches. */
class CSSMediaRule extends CSSConditionRule {
	constructor(
		mediaText: string,
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		_(this).media = new MediaList(mediaText, () => notifyRule(this));
	}

	get type(): number {
		return RULE_TYPES.MEDIA_RULE;
	}

	get media(): MediaList {
		return _(this).media;
	}

	/** `[PutForwards=mediaText]`: assigning a media list assigns its text. */
	set media(text: string) {
		_(this).media.mediaText = String(text);
	}

	/** Read-only. The media list behind it is what an author sets. */
	get conditionText(): string {
		return _(this).media.mediaText;
	}

	get cssText(): string {
		return `@media ${this.conditionText} {${serializeGroupRules(this)}\n}`;
	}
}

// The text of a condition rule this engine keeps as authored:
// `@supports` and `@container`.
function conditionRuleText(
	atKeyword: string,
	conditionText: string,
	rule: CSSGroupingRule,
): string {
	const condition = conditionText ? ` ${conditionText}` : "";
	return `${atKeyword}${condition} {${serializeGroupRules(rule)}\n}`;
}

/** `@supports`: its rules apply, since what this engine supports it renders. */
interface CSSSupportsRuleSlots extends CSSGroupingRuleSlots {
	conditionText: string;
}

interface CSSSupportsRule {
	readonly [internals]: CSSSupportsRuleSlots;
}

class CSSSupportsRule extends CSSConditionRule {
	constructor(
		conditionText: string,
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		_(this).conditionText = conditionText.trim();
	}

	get type(): number {
		return RULE_TYPES.SUPPORTS_RULE;
	}

	get conditionText(): string {
		return _(this).conditionText;
	}

	get cssText(): string {
		return conditionRuleText("@supports", _(this).conditionText, this);
	}
}

interface CSSContainerRuleSlots extends CSSGroupingRuleSlots {
	conditionText: string;
	containerName: string;
	containerQuery: string;
}

interface CSSContainerRule {
	readonly [internals]: CSSContainerRuleSlots;
}

/** `@container`: parsed, with no container query engine behind it. */
class CSSContainerRule extends CSSConditionRule {
	constructor(
		conditionText: string,
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		const slots = _(this);
		slots.conditionText = conditionText.trim();
		// The prelude does not change for this rule, so its parts are read
		// once here.
		const parts = CSSValues.getContainerParts(this.conditionText);
		slots.containerName = parts.name;
		slots.containerQuery = parts.query;
	}

	get type(): number {
		return 0;
	}

	get conditionText(): string {
		return _(this).conditionText;
	}

	get cssText(): string {
		return conditionRuleText("@container", _(this).conditionText, this);
	}

	get containerName(): string {
		return _(this).containerName;
	}

	get containerQuery(): string {
		return _(this).containerQuery;
	}
}

interface CSSScopeRuleSlots extends CSSGroupingRuleSlots {
	prelude: string;
	scopeStart: string | null;
	scopeEnd: string | null;
}

interface CSSScopeRule {
	readonly [internals]: CSSScopeRuleSlots;
}

/** `@scope`: parsed, and its rules apply unscoped. */
class CSSScopeRule extends CSSGroupingRule {
	constructor(
		prelude: string,
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		const slots = _(this);
		slots.prelude = prelude.trim();
		// The prelude does not change for this rule, so its parts are read
		// once here.
		const limits = CSSValues.getScopeLimits(slots.prelude);
		slots.scopeStart = limits.start;
		slots.scopeEnd = limits.end;
	}

	get type(): number {
		return 0;
	}

	get start(): string | null {
		return _(this).scopeStart;
	}

	get end(): string | null {
		return _(this).scopeEnd;
	}

	get cssText(): string {
		const slots = _(this);
		const prelude = slots.prelude ? ` ${slots.prelude}` : "";
		return `@scope${prelude} {${serializeGroupRules(this)}\n}`;
	}
}

/** `@starting-style`: parsed, and its rules never apply. */
class CSSStartingStyleRule extends CSSGroupingRule {
	get type(): number {
		return 0;
	}

	get cssText(): string {
		return `@starting-style {${serializeGroupRules(this)}\n}`;
	}
}

interface CSSLayerBlockRuleSlots extends CSSGroupingRuleSlots {
	name: string;
}

interface CSSLayerBlockRule {
	readonly [internals]: CSSLayerBlockRuleSlots;
}

/** `@layer name { ... }`: its rules cascade in source order. */
class CSSLayerBlockRule extends CSSGroupingRule {
	constructor(
		name: string,
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		_(this).name = name;
	}

	get type(): number {
		return 0;
	}

	get name(): string {
		return _(this).name;
	}

	get cssText(): string {
		const slots = _(this);
		const name = slots.name ? ` ${slots.name}` : "";
		return `@layer${name} {${serializeGroupRules(this)}\n}`;
	}
}

interface CSSLayerStatementRuleSlots extends CSSRuleSlots {
	names: string[];
}

interface CSSLayerStatementRule {
	readonly [internals]: CSSLayerStatementRuleSlots;
}

/** `@layer a, b;`: the layer order, declared without a block. */
class CSSLayerStatementRule extends CSSRule {
	constructor(
		names: readonly string[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		super(parentStyleSheet, parentRule);
		_(this).names = [...names];
	}

	get type(): number {
		return 0;
	}

	get nameList(): readonly string[] {
		return _(this).names;
	}

	get cssText(): string {
		return `@layer ${_(this).names.join(", ")};`;
	}
}

interface CSSNamespaceRuleSlots extends CSSRuleSlots {
	prefix: string;
	namespaceURI: string;
}

interface CSSNamespaceRule {
	readonly [internals]: CSSNamespaceRuleSlots;
}

/** `@namespace`: a prefix bound to a namespace URI. */
class CSSNamespaceRule extends CSSRule {
	constructor(
		prefix: string,
		namespaceURI: string,
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		const slots = _(this);
		slots.prefix = prefix;
		slots.namespaceURI = namespaceURI;
	}

	get type(): number {
		return RULE_TYPES.NAMESPACE_RULE;
	}

	get prefix(): string {
		return _(this).prefix;
	}

	get namespaceURI(): string {
		return _(this).namespaceURI;
	}

	get cssText(): string {
		const slots = _(this);
		const prefix = slots.prefix ? `${slots.prefix} ` : "";
		return `@namespace ${prefix}url(${CSSValues.serializeCSSString(slots.namespaceURI)});`;
	}
}

// There is no network behind a terminal document. Nothing is fetched,
// the rule declares nothing, and its styleSheet is null.
interface CSSImportRuleSlots extends CSSRuleSlots {
	href: string;
	media: MediaList;
	layerName: string | null;
	supportsText: string | null;
}

interface CSSImportRule {
	readonly [internals]: CSSImportRuleSlots;
}

class CSSImportRule extends CSSRule {
	constructor(
		href: string,
		mediaText: string,
		layerName: string | null,
		supportsText: string | null,
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		const slots = _(this);
		slots.href = href;
		slots.media = new MediaList(mediaText);
		slots.layerName = layerName;
		slots.supportsText = supportsText;
	}

	get type(): number {
		return RULE_TYPES.IMPORT_RULE;
	}

	get href(): string {
		return _(this).href;
	}

	get media(): MediaList {
		return _(this).media;
	}

	/** `[PutForwards=mediaText]`: assigning a media list assigns its text. */
	set media(text: string) {
		_(this).media.mediaText = String(text);
	}

	get layerName(): string | null {
		return _(this).layerName;
	}

	get supportsText(): string | null {
		return _(this).supportsText;
	}

	get styleSheet(): CSSStyleSheet | null {
		return null;
	}

	get cssText(): string {
		const slots = _(this);
		let out = `@import url(${CSSValues.serializeCSSString(slots.href)})`;
		if (slots.layerName !== null) {
			out += slots.layerName ? ` layer(${slots.layerName})` : " layer";
		}
		if (slots.supportsText !== null) {
			out += ` supports(${slots.supportsText})`;
		}
		const media = slots.media.mediaText;
		if (media) {
			out += ` ${media}`;
		}
		return `${out};`;
	}
}

interface CSSFontFeatureValuesRuleSlots extends CSSRuleSlots {
	fontFamily: string;
	blocks: Map<string, CSSStyleDeclaration>;
}

interface CSSFontFeatureValuesRule {
	readonly [internals]: CSSFontFeatureValuesRuleSlots;
}

/** `@font-feature-values`: a font family and the feature blocks it names. */
class CSSFontFeatureValuesRule extends CSSRule {
	constructor(
		fontFamily: string,
		node: CSSTree.StyleSheetNode,
		source: string,
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		const slots = _(this);
		slots.blocks = new Map<string, CSSStyleDeclaration>();
		slots.fontFamily = fontFamily.trim();
		for (const child of CSSValues.getNodes(node.block ?? {})) {
			if (child.type !== "Atrule" || !child.name) {
				continue;
			}
			const block = new CSSStyleDeclaration({
				parentRule: this,
				onChange: () => notifyRule(this),
				descriptors: "@font-feature-values",
			});
			assignDeclarations(block, CSSValues.getBlockDeclarations(child, source));
			slots.blocks.set(toASCIILowercase(child.name), block);
		}
	}

	get type(): number {
		return RULE_TYPES.FONT_FEATURE_VALUES_RULE;
	}

	get fontFamily(): string {
		return _(this).fontFamily;
	}

	set fontFamily(family: string) {
		_(this).fontFamily = String(family).trim();
		notifyRule(this);
	}

	get annotation(): CSSStyleDeclaration {
		return getFeatureBlock(this, "annotation");
	}

	get ornaments(): CSSStyleDeclaration {
		return getFeatureBlock(this, "ornaments");
	}

	get stylistic(): CSSStyleDeclaration {
		return getFeatureBlock(this, "stylistic");
	}

	get swash(): CSSStyleDeclaration {
		return getFeatureBlock(this, "swash");
	}

	get characterVariant(): CSSStyleDeclaration {
		return getFeatureBlock(this, "character-variant");
	}

	get styleset(): CSSStyleDeclaration {
		return getFeatureBlock(this, "styleset");
	}

	get cssText(): string {
		const blocks: string[] = [];
		const slots = _(this);
		for (const [name, block] of slots.blocks) {
			const declarations = block.cssText;
			if (declarations) {
				blocks.push(`\n  @${name} { ${declarations} }`);
			}
		}
		return `@font-feature-values ${slots.fontFamily} {${blocks.join("")}\n}`;
	}
}

function getFeatureBlock(
	rule: CSSFontFeatureValuesRule,
	name: string,
): CSSStyleDeclaration {
	const ruleSlots = _(rule);
	let block = ruleSlots.blocks.get(name);
	if (!block) {
		block = new CSSStyleDeclaration({
			parentRule: rule,
			onChange: () => notifyRule(rule),
			descriptors: "@font-feature-values",
		});
		ruleSlots.blocks.set(name, block);
	}
	return block;
}

interface CSSKeyframesRuleSlots extends CSSRuleSlots {
	name: string;
	rules: CSSRule[];
	ruleList: CSSRuleList;
}

interface CSSKeyframesRule {
	readonly [internals]: CSSKeyframesRuleSlots;
}

/** `@keyframes`: its name and the keyframes it holds. */
class CSSKeyframesRule extends CSSRule {
	constructor(
		name: string,
		parentStyleSheet: CSSStyleSheet | null,
		build?: (rule: CSSKeyframesRule) => CSSRule[],
	) {
		super(parentStyleSheet, null);
		const slots = _(this);
		slots.rules = [];
		slots.name = name.trim();
		slots.ruleList = createRuleList(slots.rules);
		if (build) {
			slots.rules.push(...build(this));
			syncIndexed(slots.ruleList);
		}
		syncIndexed(this, slots.rules);
	}

	get type(): number {
		return RULE_TYPES.KEYFRAMES_RULE;
	}

	get name(): string {
		return _(this).name;
	}

	set name(name: string) {
		_(this).name = String(name);
		notifyRule(this);
	}

	get cssRules(): CSSRuleList {
		return _(this).ruleList;
	}

	get length(): number {
		return _(this).rules.length;
	}

	get cssText(): string {
		const slots = _(this);
		const frames = slots.rules.map((rule) => `\n  ${rule.cssText}`).join("");
		const name = CSSValues.serializeKeyframesName(slots.name);
		return `@keyframes ${name} {${frames}\n}`;
	}

	// Text that is not one keyframe appends nothing, and throws nothing.
	appendRule(text: string): void {
		let rule: CSSRule;
		try {
			rule = parseRuleText(
				`@keyframes k { ${text} }`,
				this.parentStyleSheet,
				this,
			);
		} catch (_err) {
			return;
		}
		const slots = _(this);
		if (
			implementsInterface(rule, CSSKeyframesRule) &&
			rule.cssRules.length === 1 &&
			isOneRule(String(text))
		) {
			slots.rules.push(...Array.from(rule.cssRules));
			syncIndexed(slots.ruleList);
			syncIndexed(this, slots.rules);
			notifyRule(this);
		}
	}

	deleteRule(select: string): void {
		const key = CSSValues.serializeKeyText(String(select));
		const slots = _(this);
		for (let index = slots.rules.length - 1; index >= 0; index--) {
			if ((slots.rules[index] as CSSKeyframeRule).keyText !== key) {
				continue;
			}
			detachRule(slots.rules[index]);
			slots.rules.splice(index, 1);
			syncIndexed(slots.ruleList);
			syncIndexed(this, slots.rules);
			notifyRule(this);
			return;
		}
	}

	findRule(select: string): CSSKeyframeRule | null {
		const key = CSSValues.serializeKeyText(String(select));
		const slots = _(this);
		for (let index = slots.rules.length - 1; index >= 0; index--) {
			const rule = slots.rules[index] as CSSKeyframeRule;
			if (rule.keyText === key) {
				return rule;
			}
		}
		return null;
	}
}

interface CSSRuleListSlots {
	rules: readonly CSSRule[];
}

interface CSSRuleList {
	readonly [internals]: CSSRuleListSlots;
}

/** The rules of a stylesheet or a grouping rule. */
class CSSRuleList {
	constructor(rules: readonly CSSRule[]) {
		seal(this, new.target, CSSRuleList);
		_(this).rules = rules;
	}

	get length(): number {
		return _(this).rules.length;
	}

	item(index: number): CSSRule | null {
		return _(this).rules[index] ?? null;
	}

	[Symbol.iterator](): IterableIterator<CSSRule> {
		return _(this).rules[Symbol.iterator]();
	}
}

declareSealedRoot(CSSRuleList);

function createRuleList(rules: readonly CSSRule[]): CSSRuleList {
	const list = new CSSRuleList(rules);
	syncIndexed(list);
	return list;
}

interface StyleSheetListSlots {
	sheets: readonly CSSStyleSheet[];
}

interface StyleSheetList {
	readonly [internals]: StyleSheetListSlots;
}

/** The stylesheets of a document or a shadow root. */
class StyleSheetList {
	constructor(sheets: readonly CSSStyleSheet[]) {
		seal(this, new.target, StyleSheetList);
		_(this).sheets = sheets;
	}

	get length(): number {
		return _(this).sheets.length;
	}

	item(index: number): CSSStyleSheet | null {
		return _(this).sheets[index] ?? null;
	}

	[Symbol.iterator](): IterableIterator<CSSStyleSheet> {
		return _(this).sheets[Symbol.iterator]();
	}
}

declareSealedRoot(StyleSheetList);

/** Only a constructed sheet may be adopted, per spec. */
const constructedSheets = new WeakSet<CSSStyleSheet>();

// The rules belong to this object. The cascade reads them rather than
// re-parsing text, so every mutation path reaches the render through the
// same invalidation a `<style>` text change does.
interface CSSStyleSheetSlots {
	rules: CSSRule[];
	ruleList: CSSRuleList;
	media: MediaList;
	ownerNode: Element | null;
	ownerRule: CSSRule | null;
	constructed: boolean;
	disabled: boolean;
	href: string | null;
	title: string | null;
	// The owner node's text CSSStyleSheet sheet last parsed.
	text: string | null;
	// Text whose rules this sheet takes on first being read, so a copy
	// of a shared sheet costs a parse only once it is used.
	pendingText: string | null;
	// How many batches of records had been delivered when it was parsed.
	textReadAfter: number;
	// Tells the sheet apart in the key of the roots that hold it.
	serial: number;
	_sync: Step<CSSStyleSheet["_sync"]>;
}

// The batches of mutation records delivered to any cascade.
let deliveredBatches = 0;

let sheetSerial = 0;

interface CSSStyleSheet {
	readonly [internals]: CSSStyleSheetSlots;
}

class CSSStyleSheet {
	// A sheet with an owner element is one the document parsed:
	// replace(Sync) is refused on it, and its rules follow the element's
	// text. The exposed constructor takes options only, so authors can only
	// make the constructed kind.
	constructor(
		options: {media?: string; title?: string; disabled?: boolean} = {},
		ownerNode: Element | null = null,
	) {
		seal(this, new.target, CSSStyleSheet);
		const slots = _(this);
		slots.rules = [];
		slots.ownerRule = null;
		slots.text = null;
		slots.pendingText = null;
		slots.textReadAfter = -1;
		slots.serial = sheetSerial++;
		slots.ownerNode = ownerNode;
		slots.constructed = ownerNode === null;
		if (slots.constructed) {
			constructedSheets.add(this);
		}
		slots.href = ownerNode?.getAttribute("href") ?? null;
		slots.title = ownerNode?.getAttribute("title") ?? options.title ?? null;
		slots.disabled = Boolean(options.disabled);
		slots.media = new MediaList(
			ownerNode?.getAttribute("media") ?? options.media ?? "",
			() => sheetChanged(this),
		);
		slots.ruleList = createRuleList(slots.rules);
	}

	get cssRules(): CSSRuleList {
		const slots = _(this);
		slots._sync!();
		return slots.ruleList;
	}

	// The legacy alias every engine still supports.
	get rules(): CSSRuleList {
		return this.cssRules;
	}

	get type(): string {
		return "text/css";
	}

	get href(): string | null {
		return _(this).href;
	}

	get title(): string | null {
		return _(this).title;
	}

	// A <style> taken out of the document takes its sheet with it.
	get ownerNode(): Element | null {
		const owner = _(this).ownerNode;
		return owner !== null && !owner.isConnected ? null : owner;
	}

	get ownerRule(): CSSRule | null {
		return _(this).ownerRule;
	}

	get parentStyleSheet(): CSSStyleSheet | null {
		return _(this).ownerRule?.parentStyleSheet ?? null;
	}

	get media(): MediaList {
		return _(this).media;
	}

	/** `[PutForwards=mediaText]`: assigning a media list assigns its text. */
	set media(text: string) {
		_(this).media.mediaText = String(text);
	}

	get disabled(): boolean {
		return _(this).disabled;
	}

	set disabled(disabled: boolean) {
		const value = Boolean(disabled);
		const slots = _(this);
		if (value === slots.disabled) {
			return;
		}
		slots.disabled = value;
		sheetChanged(this);
	}

	insertRule(text: string, index = 0): number {
		if (arguments.length === 0) {
			throw typeError("insertRule requires a rule", this);
		}
		const slots = _(this);
		slots._sync!();
		if (index > slots.rules.length) {
			throw domException(
				`Cannot insert at index ${index}`,
				"IndexSizeError",
				this,
			);
		}
		const inserted = parseRuleText(text, this, null);
		// A constructed sheet cannot import another. `@import` is not a rule it
		// accepts.
		if (implementsInterface(inserted, CSSImportRule) && slots.constructed) {
			throw domException(
				"A constructed stylesheet holds no @import rule",
				"SyntaxError",
				this,
			);
		}
		checkRuleOrder(this, inserted, index);
		slots.rules.splice(index, 0, inserted);
		syncIndexed(slots.ruleList);
		if (stylesNothing(inserted)) {
			return index;
		}
		sheetChanged(
			this,
			implementsInterface(inserted, CSSStyleRule) ||
				implementsInterface(inserted, CSSMediaRule) ||
				implementsInterface(inserted, CSSSupportsRule) ||
				implementsInterface(inserted, CSSContainerRule)
				? inserted
				: undefined,
		);
		return index;
	}

	deleteRule(index: number): void {
		if (arguments.length === 0) {
			throw typeError("deleteRule requires an index", this);
		}
		const slots = _(this);
		slots._sync!();
		if (index >= slots.rules.length) {
			throw domException(
				`Cannot delete at index ${index}`,
				"IndexSizeError",
				this,
			);
		}
		const removed = slots.rules[index];
		// Removing a namespace declaration would change the meaning of
		// selectors already parsed against it, so a sheet holding any other
		// rule keeps it.
		if (
			implementsInterface(removed, CSSNamespaceRule) &&
			slots.rules.some((other) =>
				!(
					implementsInterface(other, CSSImportRule) ||
					implementsInterface(other, CSSNamespaceRule)
				))
		) {
			throw domException(
				"A @namespace rule cannot be removed from a sheet that holds other rules",
				"InvalidStateError",
				this,
			);
		}
		detachRule(removed);
		slots.rules.splice(index, 1);
		syncIndexed(slots.ruleList);
		if (!stylesNothing(removed)) {
			sheetChanged(this);
		}
	}

	// The legacy IE spellings, defined in terms of the modern pair.
	addRule(selector = "undefined", block = "", index?: number): number {
		this.insertRule(`${selector} { ${block} }`, index ?? this.cssRules.length);
		return -1;
	}

	removeRule(index = 0): void {
		_(this)._sync!();
		if (index >= this.cssRules.length) {
			throw domException(
				`Cannot delete at index ${index}`,
				"IndexSizeError",
				this,
			);
		}
		this.deleteRule(index);
	}

	replaceSync(text: string): void {
		const slots = _(this);
		if (!slots.constructed) {
			throw domException(
				"replaceSync is only allowed on a constructed stylesheet",
				"NotAllowedError",
				this,
			);
		}
		// An adopted sheet cannot import another. `@import` is dropped rather
		// than parsed, per the constructable-stylesheet rules.
		for (const rule of slots.rules) {
			detachRule(rule);
		}
		slots.rules.length = 0;
		slots.pendingText = null;
		slots.rules.push(
			...parseRules(String(text ?? ""), this, null).filter(
				(rule) => !(implementsInterface(rule, CSSImportRule)),
			),
		);
		syncIndexed(slots.ruleList);
		sheetChanged(this);
	}

	replace(text: string): Promise<CSSStyleSheet> {
		try {
			this.replaceSync(text);
		} catch (error) {
			return Promise.reject(error);
		}
		return Promise.resolve(this);
	}

	// Reparse the owner element's text if it changed.
	_sync?(this: Slots<CSSStyleSheet>): void {
		const slots = this;
		if (slots.pendingText !== null) {
			const text = slots.pendingText;
			slots.pendingText = null;
			slots.rules.push(
				...parseRules(text, getOwner(this), null).filter(
					(rule) => !(implementsInterface(rule, CSSImportRule)),
				),
			);
			syncIndexed(slots.ruleList);
			return;
		}
		const node = slots.ownerNode;
		if (!node || getHTMLLocalName(node as Element) !== "style") {
			return;
		}
		const text = node.textContent ?? "";
		if (text === slots.text) {
			return;
		}
		slots.text = text;
		slots.textReadAfter = deliveredBatches;
		slots.rules.length = 0;
		slots.rules.push(...parseRules(text, getOwner(this), null));
		syncIndexed(slots.ruleList);
	}
}

declareSealedRoot(CSSStyleSheet);

// `@import` must precede every rule except another `@import`, and
// `@namespace` every rule except those two. A `@namespace` also needs a
// sheet holding nothing else, because a selector parsed before the
// declaration cannot use it.
function checkRuleOrder(
	sheet: CSSStyleSheet,
	rule: CSSRule,
	index: number,
): void {
	const hierarchy = (): never => {
		throw domException(
			"That rule cannot stand at that index",
			"HierarchyRequestError",
			sheet,
		);
	};
	const prelude = (other: CSSRule): boolean =>
		implementsInterface(other, CSSImportRule) ||
		implementsInterface(other, CSSNamespaceRule);
	const sheetSlots = _(sheet);
	const {rules} = sheetSlots;
	if (implementsInterface(rule, CSSImportRule)) {
		const before = rules.slice(0, index);
		if (before.some((other) => !(implementsInterface(other, CSSImportRule)))) {
			hierarchy();
		}
		return;
	}
	if (implementsInterface(rule, CSSNamespaceRule)) {
		const before = rules.slice(0, index);
		const after = rules.slice(index);
		if (before.some((other) => !prelude(other))) {
			hierarchy();
		}
		if (after.some((other) => implementsInterface(other, CSSImportRule))) {
			hierarchy();
		}
		if (sheetSlots.rules.some((other) => !prelude(other))) {
			throw domException(
				"A @namespace rule needs a sheet of nothing but @import and @namespace rules",
				"InvalidStateError",
				sheet,
			);
		}
		return;
	}
	// An @import or @namespace stands only among a sheet's first rules,
	// with nothing but @layer statements between them. Reading every rule
	// after the index cost a sheet of thousands its length at each insert
	// near its start.
	for (let at = index; at < rules.length; at++) {
		if (prelude(rules[at])) {
			hierarchy();
		}
		if (!implementsInterface(rules[at], CSSLayerStatementRule)) {
			return;
		}
	}
}

// While the cascade parses every sheet, the trees of the texts it has
// read, which building rules only reads, so a page that links a sheet
// more than once parses its text once. Dropped when the parse ends.
let sharedSheetTrees: Map<
	string,
	{children: {toArray(): CSSTree.StyleSheetNode[]}}
> | null = null;

function parseRules(
	text: string,
	sheet: CSSStyleSheet | null,
	parentRule: CSSRule | null,
): CSSRule[] {
	let ast = sharedSheetTrees?.get(text);
	if (ast === undefined) {
		try {
			// Values parse to nodes in this one pass. A value outside its
			// grammar falls back to a Raw node rather than an error, so the
			// sheet keeps what a raw-text parse would keep. Positions are on
			// because the value TEXT serializes from the authored source, not
			// from the parsed spelling.
			ast = CSSTree.syntax.parse(text, {
				parseValue: true,
				parseAtrulePrelude: false,
				parseRulePrelude: false,
				parseCustomProperty: false,
				positions: true,
			}) as never;
		} catch (_err) {
			return [];
		}
		sharedSheetTrees?.set(text, ast!);
	}
	return buildRules(sheet, () =>
		convertRules(ast.children.toArray(), text, sheet, parentRule),
	);
}

// Whether the text is a single qualified rule, with no at-rule or stray
// tokens beside it.
function isOneRule(text: string): boolean {
	let nodes: CSSTree.StyleSheetNode[];
	try {
		nodes = (CSSTree.syntax.parse(text, {
			parseValue: false,
			parseAtrulePrelude: false,
			parseRulePrelude: false,
			parseCustomProperty: false,
			onParseError(error: Error) {
				throw error;
			},
		}) as never as {children: {toArray(): CSSTree.StyleSheetNode[]}})
			.children.toArray();
	} catch (_err) {
		return false;
	}
	return nodes.length === 1 && nodes[0].type === "Rule";
}

function parseRuleText(
	text: string,
	sheet: CSSStyleSheet | null,
	parentRule: CSSRule | null,
): CSSRule {
	const source = String(text ?? "");
	let ast: {children: {toArray(): CSSTree.StyleSheetNode[]}};
	try {
		ast = CSSTree.syntax.parse(source, {
			parseValue: false,
			parseAtrulePrelude: false,
			parseRulePrelude: false,
			parseCustomProperty: false,
			onParseError(error: Error) {
				throw error;
			},
		}) as never;
	} catch (_err) {
		throw domException(`Cannot parse rule: ${source}`, "SyntaxError", sheet);
	}
	const nodes = ast.children.toArray();
	if (nodes.length !== 1) {
		throw domException(`Cannot parse rule: ${source}`, "SyntaxError", sheet);
	}
	const rule = buildRules(sheet, () =>
		convertRule(nodes[0], source, sheet, parentRule, getSheetNamespaces(sheet)),
	);
	if (!rule) {
		throw domException(`Cannot parse rule: ${source}`, "SyntaxError", sheet);
	}
	return rule;
}

// An @namespace applies only to the rules that follow it, so the
// namespace map is built during the walk rather than read from a sheet
// still being built.
function convertRules(
	nodes: readonly CSSTree.StyleSheetNode[],
	source: string,
	sheet: CSSStyleSheet | null,
	parentRule: CSSRule | null,
	namespaces: SelectorNamespaces = {default: null, prefixes: new Map()},
): CSSRule[] {
	const rules: CSSRule[] = [];
	// Declarations among rules nested in a style rule, directly or in a
	// conditional rule inside one, are gathered into runs.
	const nestedContext = isInStyleRule(parentRule);
	let run: CSSTree.StyleSheetNode[] = [];
	const closeRun = (): void => {
		if (run.length > 0) {
			rules.push(
				new CSSNestedDeclarations(
					CSSValues.getDeclarations(run, source),
					sheet,
					parentRule,
				),
			);
			run = [];
		}
	};
	let stage = PRELUDE_LAYERS;
	for (const node of nodes) {
		if (node.type === "Declaration") {
			if (nestedContext) {
				run.push(node);
			}
			continue;
		}
		closeRun();
		const rule = convertRule(node, source, sheet, parentRule, namespaces);
		if (!rule) {
			continue;
		}
		const ruleStage = getPreludeStage(rule);
		if (ruleStage !== PRELUDE_LAYERS && ruleStage !== PRELUDE_OVER) {
			if (parentRule !== null || ruleStage < stage) {
				continue;
			}
			stage = ruleStage;
		} else if (stage !== PRELUDE_LAYERS || ruleStage === PRELUDE_OVER) {
			stage = PRELUDE_OVER;
		}
		if (implementsInterface(rule, CSSNamespaceRule)) {
			if (rule.prefix === "") {
				namespaces.default = rule.namespaceURI;
			} else {
				namespaces.prefixes.set(
					CSSTree.ident.decode(rule.prefix),
					rule.namespaceURI,
				);
			}
		}
		rules.push(rule);
	}
	closeRun();
	return rules;
}

// Rules nested deeper than this are dropped, so a sheet cannot recurse
// the converter off the stack.
const MAX_RULE_DEPTH = 32;

function isTooDeep(parentRule: CSSRule | null): boolean {
	let depth = 0;
	for (let rule = parentRule; rule !== null; rule = rule.parentRule) {
		if (++depth >= MAX_RULE_DEPTH) {
			return true;
		}
	}
	return false;
}

function isInStyleRule(rule: CSSRule | null): boolean {
	for (let current = rule; current !== null; current = current.parentRule) {
		if (implementsInterface(current, CSSStyleRule)) {
			return true;
		}
	}
	return false;
}

function convertRule(
	node: CSSTree.StyleSheetNode,
	source: string,
	sheet: CSSStyleSheet | null,
	parentRule: CSSRule | null,
	namespaces?: SelectorNamespaces,
): CSSRule | null {
	if (isTooDeep(parentRule)) {
		return null;
	}
	if (node.type === "Rule") {
		const prelude = CSSValues.getPreludeText(node);
		const selectors = parseSelectorList(prelude);
		if (!selectors) {
			return null;
		}
		// A prefix no @namespace declared names no namespace, and a selector
		// using one does not parse.
		if (
			prelude.includes("|") && !namespacePrefixesDeclared(prelude, namespaces)
		) {
			return null;
		}
		// The declarations before the first nested rule are the rule's own.
		// Any that follow a nested rule keep their place among the rules as
		// nested declarations (css-nesting-1 §3.2).
		const items = CSSValues.getNodes(node.block ?? {});
		const split = items.findIndex(
			(item) => item.type === "Rule" || item.type === "Atrule",
		);
		const own = split === -1 ? items : items.slice(0, split);
		const nested = split === -1 ? [] : items.slice(split);
		return new CSSStyleRule(
			selectors,
			CSSValues.getDeclarations(own, source),
			sheet,
			parentRule,
			(rule) => convertRules(nested, source, sheet, rule, namespaces),
		);
	}
	if (node.type !== "Atrule") {
		return null;
	}
	const prelude = CSSValues.getPreludeText(node);
	switch (toASCIILowercase(node.name ?? "")) {
		// A charset rule is not exposed in a sheet's rule list, per CSSOM.
		case "charset":
			return null;
		case "container":
			return new CSSContainerRule(prelude, sheet, parentRule, (group) =>
				convertRules(
					CSSValues.getNodes(node.block ?? {}),
					source,
					sheet,
					group,
					namespaces,
				),
			);
		case "counter-style":
			return new CSSCounterStyleRule(
				prelude,
				CSSValues.getBlockDeclarations(node, source),
				sheet,
			);
		case "font-face":
			return new CSSFontFaceRule(
				CSSValues.getBlockDeclarations(node, source),
				sheet,
				parentRule,
			);
		case "font-feature-values":
			return new CSSFontFeatureValuesRule(prelude, node, source, sheet);
		case "font-palette-values":
			return new CSSFontPaletteValuesRule(
				prelude,
				CSSValues.getBlockDeclarations(node, source),
				sheet,
			);
		case "import":
			return convertImportRule(prelude, sheet);
		case "keyframes":
		case "-webkit-keyframes":
			return new CSSKeyframesRule(prelude, sheet, (rule) =>
				CSSValues.getNodes(node.block ?? {})
					.filter(
						(frame) =>
							frame.type === "Rule" &&
							CSSValues.serializeKeyText(CSSValues.getPreludeText(frame)) !==
								"",
					)
					.map((frame) =>
						new CSSKeyframeRule(
							CSSValues.getPreludeText(frame),
							CSSValues.getBlockDeclarations(frame, source),
							sheet,
							rule,
						),
					),
			);
		case "layer": {
			const names = CSSValues.getLayerNames(prelude);
			if (!names) {
				return null;
			}
			if (!node.block) {
				// `@layer;` orders nothing and names nothing to order.
				return names.length === 0
					? null
					: new CSSLayerStatementRule(names, sheet, parentRule);
			}
			// A block opens one layer. A list of names is only valid in the
			// statement form.
			if (names.length > 1) {
				return null;
			}
			return new CSSLayerBlockRule(names[0] ?? "", sheet, parentRule, (group) =>
				convertRules(
					CSSValues.getNodes(node.block ?? {}),
					source,
					sheet,
					group,
					namespaces,
				),
			);
		}
		case "media":
			return new CSSMediaRule(prelude, sheet, parentRule, (group) =>
				convertRules(
					CSSValues.getNodes(node.block ?? {}),
					source,
					sheet,
					group,
					namespaces,
				),
			);
		case "namespace":
			return convertNamespaceRule(prelude, sheet);
		case "page":
			return new CSSPageRule(
				prelude,
				CSSValues.getBlockDeclarations(node, source),
				sheet,
				parentRule,
			);
		case "property":
			return new CSSPropertyRule(
				prelude,
				CSSValues.getBlockDeclarations(node, source),
				sheet,
			);
		case "scope":
			return new CSSScopeRule(prelude, sheet, parentRule, (group) =>
				convertRules(
					CSSValues.getNodes(node.block ?? {}),
					source,
					sheet,
					group,
					namespaces,
				),
			);
		case "starting-style":
			return new CSSStartingStyleRule(sheet, parentRule, (group) =>
				convertRules(
					CSSValues.getNodes(node.block ?? {}),
					source,
					sheet,
					group,
					namespaces,
				),
			);
		case "supports":
			return new CSSSupportsRule(prelude, sheet, parentRule, (group) =>
				convertRules(
					CSSValues.getNodes(node.block ?? {}),
					source,
					sheet,
					group,
					namespaces,
				),
			);
		default:
			return null;
	}
}

// A prefix keeps its authored spelling, which is what it serializes
// back as and what a selector's prefix is decoded against. Null drops
// the at-rule.
function convertNamespaceRule(
	prelude: string,
	sheet: CSSStyleSheet | null,
): CSSNamespaceRule | null {
	let nodes: CSSTree.NamespacePreludeNode[];
	try {
		const ast = CSSTree.parse(prelude, {
			context: "atrulePrelude",
			atrule: "namespace",
		}) as unknown as {children?: {toArray(): CSSTree.NamespacePreludeNode[]} |
			null;};
		nodes = ast.children ? ast.children.toArray() : [];
	} catch (_err) {
		return null;
	}
	let index = 0;
	let prefix = "";
	if (nodes[index]?.type === "Identifier") {
		prefix = nodes[index].name ?? "";
		index++;
	}
	const uri = nodes[index];
	if (
		nodes.length !== index + 1 || (uri.type !== "Url" && uri.type !== "String")
	) {
		return null;
	}
	return new CSSNamespaceRule(prefix, uri.value ?? "", sheet);
}

// The supports condition and the media list keep their authored text,
// sliced at their nodes' positions. Null for a prelude outside the
// grammar.
function convertImportRule(
	prelude: string,
	sheet: CSSStyleSheet | null,
): CSSImportRule | null {
	const text = prelude.trim();
	let nodes: CSSTree.ImportPreludeNode[];
	try {
		const ast = CSSTree.parse(text, {
			context: "atrulePrelude",
			atrule: "import",
			positions: true,
		}) as unknown as {
			children?: {toArray(): CSSTree.ImportPreludeNode[]} | null;
		};
		nodes = ast.children ? ast.children.toArray() : [];
	} catch (_err) {
		return null;
	}
	const getSlice = (node: CSSTree.ImportPreludeNode): string =>
		node.loc ? text.slice(node.loc.start.offset, node.loc.end.offset) : "";
	const head = nodes[0];
	if (!head || (head.type !== "Url" && head.type !== "String")) {
		return null;
	}
	const href = head.value ?? "";
	let index = 1;

	let layerName: string | null = null;
	let node: CSSTree.ImportPreludeNode | undefined = nodes[index];
	if (
		node &&
		(node.type === "Identifier" || node.type === "Function") &&
		toASCIILowercase(node.name ?? "") === "layer"
	) {
		const layer = (node.children?.toArray() ?? []).find(
			(child) => child.type === "Layer",
		);
		if (node.type === "Function" && !layer) {
			// `layer()` takes a layer name and nothing else, so a name outside
			// the grammar invalidates the prelude. The bare word `layer` means
			// the anonymous layer.
			return null;
		}
		layerName = layer?.name ?? "";
		index++;
	}

	let supportsText: string | null = null;
	node = nodes[index];
	if (
		node?.loc &&
		node.type === "Function" &&
		toASCIILowercase(node.name ?? "") === "supports"
	) {
		// The slice spans the function: its name, its parentheses and the
		// condition between them. A function whose parenthesis never closes is
		// recovered ending at the text, with no `)` to leave off.
		const spelled = getSlice(node);
		const opened = (node.name ?? "").length + 1;
		supportsText = (
			spelled.endsWith(")") ? spelled.slice(opened, -1) : spelled.slice(opened)
		).trim();
		index++;
	}

	let mediaText = "";
	node = nodes[index];
	if (node) {
		if (node.type !== "MediaQueryList") {
			return null;
		}
		mediaText = getSlice(node);
		index++;
	}
	if (index !== nodes.length) {
		return null;
	}
	return new CSSImportRule(href, mediaText, layerName, supportsText, sheet);
}

// Assigning a rule's text does nothing, as in every engine, but the
// attribute exists, so every rule type gets the setter alongside the
// serialization its own class defines.
for (const type of [
	CSSStyleRule,
	CSSMediaRule,
	CSSSupportsRule,
	CSSContainerRule,
	CSSScopeRule,
	CSSStartingStyleRule,
	CSSLayerBlockRule,
	CSSLayerStatementRule,
	CSSNamespaceRule,
	CSSImportRule,
	CSSFontFaceRule,
	CSSNestedDeclarations,
	CSSPageRule,
	CSSCounterStyleRule,
	CSSPropertyRule,
	CSSFontPaletteValuesRule,
	CSSKeyframeRule,
	CSSFontFeatureValuesRule,
	CSSKeyframesRule,
]) {
	// The getter may live on a base class, so the chain is walked to find
	// it.
	let prototype: object | null = type.prototype;
	let descriptor: PropertyDescriptor | undefined;
	while (prototype && !descriptor) {
		descriptor = Object.getOwnPropertyDescriptor(prototype, "cssText");
		prototype = Object.getPrototypeOf(prototype);
	}
	if (!descriptor?.get) {
		continue;
	}
	Object.defineProperty(type.prototype, "cssText", {...descriptor, set() {}});
}

const elementSheets = new WeakMap<Element, CSSStyleSheet>();

const adoptedSheets = new WeakMap<Node, CSSStyleSheet[]>();

function getSheet(element: Element): CSSStyleSheet {
	let sheet = elementSheets.get(element);
	if (!sheet) {
		sheet = new CSSStyleSheet({}, element);
		sheetNotifiers.set(sheet, (added) => {
			const cascade = getTreeCascade(element);
			if (!cascade) {
				return;
			}
			// A shadow sheet's change syncs its root. Only a document
			// sheet's change rebuilds the document cascade.
			const root = element.getRootNode();
			if (isShadowRoot(root)) {
				syncShadowRoot(cascade, root);
			} else if (added === undefined || !cascade.ruleAdded(sheet!, added)) {
				cascade.stylesheetEdited();
			}
			requestSheetFrame(cascade);
		});
		elementSheets.set(element, sheet);
	}
	return sheet;
}

// A <style>'s child list IS its stylesheet. Changing it replaces the
// rules even when the resulting text is the same.
function reparseOwnerText(sheet: CSSStyleSheet): void {
	_(sheet).text = null;
}

// What `styleSheets` lists. An adopted sheet belongs to no element and
// is not included.
function getDeclaredStyleSheets(root: Document | ShadowRoot): CSSStyleSheet[] {
	return Array.from(root.querySelectorAll("style"), getSheet);
}

// A `<link>` never resolves to a sheet, because there is no network
// behind a terminal document.
function getDocumentStyleSheets(document: Document): CSSStyleSheet[] {
	return [
		...getDeclaredStyleSheets(document),
		...(adoptedSheets.get(document) ?? []),
	];
}

function getShadowStyleSheets(root: ShadowRoot): CSSStyleSheet[] {
	return [...getDeclaredStyleSheets(root), ...(adoptedSheets.get(root) ?? [])];
}

function getTreeCascade(tree: Node): Cascade | undefined {
	const document = getNodeType(tree) === tree.DOCUMENT_NODE
		? (tree as Document)
		: getOwnerDocument(tree);
	return document ? documentCascades.get(document) : undefined;
}

function checkAdoptable(tree: Node, sheet: unknown): CSSStyleSheet {
	if (!(implementsInterface(sheet, CSSStyleSheet))) {
		throw typeError("adoptedStyleSheets takes CSSStyleSheet objects");
	}
	if (!constructedSheets.has(sheet)) {
		throw domException(
			"Can't adopt a stylesheet that was not constructed",
			"NotAllowedError",
			sheet,
		);
	}
	sheetNotifiers.set(sheet, () => syncAdoptedSheets(tree, true));
	return sheet;
}

// A constructed sheet has no consumer until something adopts it.
function adopt(target: Node, sheets: unknown): void {
	const adopted = Array.from(sheets as Iterable<unknown>)
		.map((sheet) => checkAdoptable(target, sheet));
	// One array per tree, replaced in place, so the observable array an
	// author already holds is the same object after a whole reassignment.
	let list = adoptedSheets.get(target);
	if (!list) {
		adoptedSheets.set(target, (list = []));
	}
	list.length = 0;
	for (const [index, sheet] of adopted.entries()) {
		defineIndex(list, index, sheet);
	}
}

// A plain assignment consults the prototype chain, so an accessor
// installed at Array.prototype[1] would run with the backing list as its
// receiver, handing an author the list and swallowing the write.
// Defining the property writes with no chain lookup.
function defineIndex(
	list: CSSStyleSheet[],
	index: number | string,
	sheet: unknown,
): boolean {
	return Reflect.defineProperty(list, index, {
		value: sheet,
		writable: true,
		enumerable: true,
		configurable: true,
	});
}

const adoptedProxies = new WeakMap<Node, CSSStyleSheet[]>();

// The list an author holds is the list the cascade reads. push, splice
// and an indexed write all take effect the same as a whole reassignment.
function observableAdopted(
	target: Node,
	list: CSSStyleSheet[],
): CSSStyleSheet[] {
	let proxy = adoptedProxies.get(target);
	if (proxy) {
		return proxy;
	}
	const changed = (): void => {
		syncAdoptedSheets(target, false);
	};
	// Assignment to arbitrary indices of adoptedStyleSheets must be
	// observed.
	// eslint-disable-next-line no-restricted-globals
	proxy = new Proxy(list, {
		set(array, property, value) {
			if (typeof property === "string" && /^\d+$/.test(property)) {
				checkAdoptable(target, value);
				const defined = defineIndex(array, property, value);
				if (defined) {
					changed();
				}
				return defined;
			}
			const ok = Reflect.set(array, property, value);
			if (ok) {
				changed();
			}
			return ok;
		},
		deleteProperty(array, property) {
			// No notification here. An array method that deletes an index
			// (`pop`, `shift`) writes the new length right after, and the
			// cascade must not read the list between the two.
			return Reflect.deleteProperty(array, property);
		},
	});
	adoptedProxies.set(target, proxy);
	return proxy;
}

// Every CSSOM interface names itself, as any platform object does.
for (const [name, type] of Object.entries({
	CSSStyleSheet,
	StyleSheetList,
	CSSRuleList,
	CSSRule,
	CSSStyleRule,
	CSSGroupingRule,
	CSSConditionRule,
	CSSMediaRule,
	CSSSupportsRule,
	CSSContainerRule,
	CSSImportRule,
	CSSNamespaceRule,
	CSSKeyframesRule,
	CSSKeyframeRule,
	CSSFontFaceRule,
	CSSPageRule,
	CSSCounterStyleRule,
	CSSPropertyRule,
	CSSFontPaletteValuesRule,
	CSSFontFeatureValuesRule,
	CSSLayerBlockRule,
	CSSLayerStatementRule,
	CSSScopeRule,
	CSSStartingStyleRule,
	MediaList,
	CSSStyleDeclaration,
	CSSStyleProperties,
})) {
	Object.defineProperty(
		(type as {prototype: object}).prototype,
		Symbol.toStringTag,
		{value: name, configurable: true},
	);
}

// Each text parsed once, into a sheet no page or embedder can reach, so
// its rules never change and every TermDOM given that text reads them.
const sharedUASheets = new Map<string, CSSStyleSheet>();

function getSharedUASheet(text: string): CSSStyleSheet {
	let sheet = sharedUASheets.get(text);
	if (sheet === undefined) {
		sheet = new CSSStyleSheet();
		sheet.replaceSync(text);
		sharedUASheets.set(text, sheet);
	}
	return sheet;
}

/**
 * A TermDOM's user-agent sheet, which its documents and frames share.
 * They read the shared parse of its text until the sheet an embedder
 * holds is changed, and that sheet from then on.
 */
export interface UserAgentStyles {
	text: string;
	shared: CSSStyleSheet;
	exposed: CSSStyleSheet | null;
	changed: boolean;
	cascades: Set<Cascade>;
}

export function createUserAgentStyles(text = UA_STYLES): UserAgentStyles {
	return {
		text,
		shared: getSharedUASheet(text),
		exposed: null,
		changed: false,
		cascades: new Set(),
	};
}

/**
 * The sheet an embedder holds. It is constructed, so it takes no
 * @import, and has no constructor document, so no tree can adopt it.
 */
export function getUserAgentStyleSheet(styles: UserAgentStyles): CSSStyleSheet {
	if (styles.exposed === null) {
		const sheet = styles.exposed = new CSSStyleSheet();
		constructedSheets.delete(sheet);
		_(sheet).pendingText = styles.text;
		sheetNotifiers.set(sheet, () => {
			styles.changed = true;
			for (const cascade of styles.cascades) {
				cascade.stylesheetEdited();
				requestSheetFrame(cascade);
			}
		});
	}
	return styles.exposed;
}

function getUserAgentSheet(styles: UserAgentStyles): CSSStyleSheet {
	return styles.changed ? styles.exposed! : styles.shared;
}

// TermDOM's own sheet makes list items only of the elements the marker
// gates test by tag. Any other sheet's rules are gated as a page's are.
function hasOwnUASheet(cascade: Cascade): boolean {
	return getUserAgentSheet(cascade.userAgentStyles) ===
		getSharedUASheet(UA_STYLES);
}

let readingOtherUASheet = false;

// A pseudo-element's declaration resolves through a view whose element
// is the pseudo-element's own node, so there is one copy of the
// measurement arithmetic.
interface MeasuredSlots {
	element: Element;
	cascade: Cascade | null;
	_computedValue(property: string): string;
}

interface MeasuredDeclaration {
	readonly [internals]: MeasuredSlots;
	getPropertyValue(property: string): string;
}

/**
 * The COMPUTED value: what the cascade says before any box exists. This
 * is not what getComputedStyle returns (getResolvedStyle is that). A used
 * value here would feed layout its own output, and this is called
 * thousands of times a frame, so it must never take a branch that needs
 * layout. Asked about a pseudo-element by name, it returns the bare
 * declarations (empty means no rule reached it). Asked about a
 * pseudo-element's NODE, it returns declarations completed with initial
 * values, so a box has a `display` to lay out from.
 */
export function getComputedValue(
	element: Element,
	property: string,
	pseudoElement = "",
): string {
	const value = readComputedValue(element, property, pseudoElement);
	if (readLog !== null) {
		noteStyleRead(
			element,
			pseudoElement === "" ? property : `${pseudoElement}|${property}`,
			value,
		);
	}
	return value;
}

/** Reads recorded earlier, as element, read and value in turn, read again. */
export function replayStyleReads(reads: ReadonlyArray<Element | string>): void {
	if (readLog === null) {
		return;
	}
	for (let i = 0; i < reads.length; i += 3) {
		noteStyleRead(
			reads[i] as Element,
			reads[i + 1] as string,
			reads[i + 2] as string,
		);
	}
}

/** What a recorded read reads now. */
export function readStyleAgain(element: Element, read: string): string {
	if (read.startsWith(GROUP_READ)) {
		const group = styleGroups.get(read.slice(GROUP_READ.length));
		return group ? getGroupId(readStyleGroup(element, group)) : "";
	}
	const bar = read.indexOf("|");
	return bar === -1
		? readComputedValue(element, read, "")
		: readComputedValue(element, read.slice(bar + 1), read.slice(0, bar));
}

// Layout reads many properties of one element in a row. The last
// element's declaration is kept with the cache it came from, so those
// reads skip the lookups. Dropping an element's declaration forgets it.
const lastRead: {
	element: Element | null;
	cache: object | null;
	slots: Slots<ComputedStyleDeclaration> | null;
} = {element: null, cache: null, slots: null};

function clearLastRead(): void {
	lastRead.element = null;
	lastRead.cache = null;
	lastRead.slots = null;
}

function forgetLastRead(element: Element): void {
	if (lastRead.element === element) {
		clearLastRead();
	}
}

function readComputedValue(
	element: Element,
	property: string,
	pseudoElement: string,
): string {
	if (
		pseudoElement === "" &&
		lastRead.element === element &&
		lastRead.cache === lastRead.slots!.cascade!.computedStyleCache &&
		lastRead.slots!.cascade!.document === getOwnerDocument(element)
	) {
		if (import.meta.litest) {
			if (lastRead.slots!.cascade!.unsettled.has(element)) {
				throw createInvariantError(
					`An unsettled style was read: <${getLocalName(element)}>`,
				);
			}
		}
		return lastRead.slots!._computedValue(property);
	}
	// A pseudo-element node's style is its host's declaration for the
	// pseudo-element it fills. It matches no selector of its own.
	const host = getPseudoHost(element);
	if (host !== null) {
		const name = getPseudoName(element) as string;
		const hostDocument = getOwnerDocument(host);
		const cascade = hostDocument
			? documentCascades.get(hostDocument)
			: undefined;
		return cascade
			? getPseudoDeclaration(cascade, host, name).nodeValue(property)
			: getComputedValue(host, property, name);
	}
	const document = getOwnerDocument(element);
	if (!document) {
		return "";
	}
	const cascade = documentCascades.get(document);
	if (!cascade) {
		return "";
	}
	if (pseudoElement) {
		return _(
			getPseudoDeclaration(cascade, element, pseudoElement),
		)._computedValue(property);
	}
	const slots = computedSlotsFor(cascade, element);
	lastRead.element = element;
	lastRead.cache = cascade.computedStyleCache;
	lastRead.slots = slots;
	return slots._computedValue(property);
}

// A box with nothing to contain or transform: no box at all, or a plain
// inline one. Containment also skips table parts other than cells and
// ruby parts (css-contain-2 §3.2, css-transforms-1's transformable
// element).
const BOXLESS_DISPLAYS = new Set([
	"none",
	"contents",
	"inline",
	"table-column",
	"table-column-group",
]);
const UNCONTAINED_DISPLAYS = new Set([
	"table-row",
	"table-row-group",
	"table-header-group",
	"table-footer-group",
	"ruby-base",
	"ruby-text",
	"ruby-base-container",
	"ruby-text-container",
]);
const PAINT_CONTAINMENT = new Set(["paint", "content", "strict"]);
const LAYOUT_OR_PAINT_CONTAINMENT = new Set([
	"layout",
	"paint",
	"content",
	"strict",
]);
const FIXED_CONTAINING_PROPERTIES = [
	"transform",
	"translate",
	"rotate",
	"scale",
	"perspective",
	"filter",
	"backdrop-filter",
];
// A will-change naming a property whose other values would make the box a
// containing block makes it one now.
const FIXED_CONTAINING_WILL_CHANGE = new Set([
	...FIXED_CONTAINING_PROPERTIES,
	"contain",
]);

function hasContainment(element: Element, kinds: Set<string>): boolean {
	const display = getComputedValue(element, "display");
	if (BOXLESS_DISPLAYS.has(display) || UNCONTAINED_DISPLAYS.has(display)) {
		return false;
	}
	const contain = getComputedValue(element, "contain");
	if (contain === "none") {
		return false;
	}
	for (const keyword of contain.split(" ")) {
		if (kinds.has(keyword)) {
			return true;
		}
	}
	return false;
}

export function hasLayoutOrPaintContainment(element: Element): boolean {
	return hasContainment(element, LAYOUT_OR_PAINT_CONTAINMENT);
}

// A longhand left unset takes the shorthand's value.
function getOwnOverflow(element: Element, axis: "x" | "y"): string {
	return (
		getComputedValue(element, axis === "x" ? "overflow-x" : "overflow-y") ||
		getComputedValue(element, "overflow")
	);
}

function hasVisibleOverflow(element: Element): boolean {
	return (
		getOwnOverflow(element, "x") === "visible" &&
		getOwnOverflow(element, "y") === "visible"
	);
}

// The element whose overflow the viewport takes: the root, or the body
// when the root's is visible on both axes. That element's own overflow is
// then visible (css-overflow-3 §3.3).
function getViewportOverflowElement(document: Document): Element | null {
	const root = document.documentElement as Element | null;
	if (root === null) {
		return null;
	}
	if (!hasVisibleOverflow(root)) {
		return root;
	}
	const body = document.body as Element | null;
	return body !== null && !hasVisibleOverflow(body) ? body : null;
}

export function getViewportOverflow(
	document: Document,
	axis: "x" | "y",
): string {
	const element = getViewportOverflowElement(document);
	return element === null ? "visible" : getOwnOverflow(element, axis);
}

// The root and its children, whose used overflow follows the root's and
// the body's rather than their own style alone.
export function mayGiveViewportOverflow(element: Element): boolean {
	const parent = element.parentNode;
	if (parent === null) {
		return false;
	}
	const document = getOwnerDocument(element);
	return (
		document !== null &&
		(parent === document || parent === document.documentElement)
	);
}

export function givesViewportOverflow(element: Element): boolean {
	return (
		mayGiveViewportOverflow(element) &&
		getViewportOverflowElement(getOwnerDocument(element)!) === element
	);
}

// Paint containment clips as overflow: clip would, on each axis overflow
// leaves visible (css-contain-2 §3.4).
export function getUsedOverflow(element: Element, axis: "x" | "y"): string {
	if (givesViewportOverflow(element)) {
		return "visible";
	}
	const overflow = getOwnOverflow(element, axis);
	return overflow === "visible" && hasContainment(element, PAINT_CONTAINMENT)
		? "clip"
		: overflow;
}

// Layout or paint containment, a transform, a perspective or a filter
// makes a box the containing block for every positioned descendant, fixed
// ones included, as does a will-change naming one of them, whether or not
// the box is positioned itself (css-contain-2 §3.2 and §3.4,
// css-transforms-1, filter-effects-1, css-will-change-1).
export function establishesFixedContainingBlock(element: Element): boolean {
	if (BOXLESS_DISPLAYS.has(getComputedValue(element, "display"))) {
		return false;
	}
	if (hasLayoutOrPaintContainment(element)) {
		return true;
	}
	for (let index = 0; index < FIXED_CONTAINING_PROPERTIES.length; index++) {
		const property = FIXED_CONTAINING_PROPERTIES[index];
		const value = getComputedValue(element, property);
		if (value !== "" && value !== "none") {
			return true;
		}
	}
	const willChange = getComputedValue(element, "will-change");
	if (willChange === "auto") {
		return false;
	}
	for (const name of willChange.split(",")) {
		if (FIXED_CONTAINING_WILL_CHANGE.has(toASCIILowercase(name.trim()))) {
			return true;
		}
	}
	return false;
}

// The flat-tree ancestor a fixed box is placed in, or null for the
// viewport. The top layer always belongs to the viewport (css-position-4).
export function getFixedContainingBlock(element: Element): Element | null {
	if (getTopLayer(element.ownerDocument).has(element as DOMElement)) {
		return null;
	}
	for (
		let ancestor = flatParentElement(element);
		ancestor;
		ancestor = flatParentElement(ancestor)
	) {
		if (establishesFixedContainingBlock(ancestor)) {
			return ancestor;
		}
	}
	return null;
}

// Writing a computed style is an error, not a no-op. It throws the
// document's own DOMException, since one from another global is not
// what an author catches.
function readOnlyDeclaration(element?: Element): DOMException {
	const document = element ? element.ownerDocument : null;
	const view = document ? document.defaultView : null;
	const Exception =
		(view as unknown as {DOMException?: typeof DOMException} | null)
			?.DOMException ?? DOMException;
	return new Exception(
		"A computed style declaration is read-only",
		"NoModificationAllowedError",
	);
}

// Resolve to the USED track sizes, not the sizing functions the author
// wrote (css-grid-2 §7.2).
const USED_TRACK_PROPERTIES = new Set([
	"grid-template-columns",
	"grid-template-rows",
]);

// `auto` here means a minimum only some boxes have.
const MIN_SIZE_PROPERTIES = new Set(["min-width", "min-height"]);

// `auto` on these means the element's own color, and the resolved value
// CSSOM reports is that used color.
const AUTO_COLOR_PROPERTIES = new Set(["caret-color", "outline-color"]);

// The properties whose resolved value is the used value, per CSSOM.
// Everything else resolves to its computed value.
const USED_VALUE_PROPERTIES = new Set([
	"border-bottom-width",
	"border-left-width",
	"border-right-width",
	"border-top-width",
	"bottom",
	"height",
	"left",
	"margin-bottom",
	"margin-left",
	"margin-right",
	"margin-top",
	"padding-bottom",
	"padding-left",
	"padding-right",
	"padding-top",
	"right",
	"top",
	"width",
]);

// Style sharing. An element's computed values follow from its matched
// rules, the few attributes resolution reads itself, its tag, and the
// values its flat-tree parent passes down. Elements alike in all of those resolve every
// property alike, so they share one table of resolved values, filled as
// any of them reads. Every other attribute reaches style only through a
// selector or a presentational hint, and both are among the rules, so
// two comments that differ only in their ids and links still share.
// The values a parent passes down hold the tables of its children, and
// go with them. The page-facing declaration stays per element: its used values
// read the element's own boxes.
// The inline style, a text input's type and size, a list item's value,
// and the direction and language the element states.
const KEYED_ATTRIBUTES = ["style", "type", "size", "value", "dir", "lang"];
const ruleIds = new WeakMap<CascadedRule, number>();
let nextRuleId = 0;
const ruleIndexes = new WeakMap<Cascade, RuleIndex>();
const childTables = new WeakMap<object, Map<string, ResolvedValues>>();
const treeTables = new WeakMap<
	ShadowRoot,
	Map<object, Map<string, ResolvedValues>>
>();

// Counters count elements in document order, so a block that sets them,
// or calls counter() or counters() in its content, gives each element its
// own values.
function usesCounters(
	block: {readonly declarations: Readonly<Record<string, string>>},
): boolean {
	const {declarations} = block;
	return Boolean(
		declarations["counter-reset"] ||
		declarations["counter-increment"] ||
		declarations["counter-set"] ||
		readsCounters(declarations.content ?? ""),
	);
}

function readsCounters(content: string): boolean {
	for (const node of CSSValues.getCSSValueChildren(content) ?? []) {
		if (node.type === "Function" && /^counters?$/i.test(node.name!)) {
			return true;
		}
	}
	return false;
}

// One rule per set of hints, so elements with the same attributes share
// their computed values as they would with the same rules.
const hintRules = new Map<string, CascadedRule>();

function getHintRule(element: Element): CascadedRule | null {
	const hints = getPresentationalHints(element);
	if (hints === null) {
		return null;
	}
	const key = JSON.stringify(hints);
	let rule = hintRules.get(key);
	if (rule === undefined) {
		const properties = Object.keys(hints);
		rule = {
			block: {
				declarations: hints,
				important: Object.create(null),
				order: Object.assign(
					Object.create(null),
					Object.fromEntries(properties.map((name, i) => [name, i])),
				),
			},
			origin: "author",
			layerRank: -1,
		};
		if (hintRules.size > 1024) {
			hintRules.clear();
		}
		hintRules.set(key, rule);
	}
	return rule;
}

function getRuleId(rule: CascadedRule): number {
	let id = ruleIds.get(rule);
	if (id === undefined) {
		id = usesCounters(rule.block) ? -1 : ++nextRuleId;
		ruleIds.set(rule, id);
	}
	return id;
}

// An element whose values read more than those inputs keeps its own: the
// fullscreen element, a select sized by its options, a list whose gutter
// its markers size and whose marker type its depth picks, a dir=auto
// element directed by its text, and MathML, which reads its ancestors.
const UNSHARED_ELEMENTS = new Set(["select", "ul", "ol"]);

const OWN_LONGHANDS = new Set(["display", "flex-basis"]);
const TABLE_DISPLAY = /^(?:inline-)?table$/;

// A shorthand is its element's own when any longhand it covers is, as
// `flex` and `all` are.
const OWN_PROPERTIES = new Set([
	...OWN_LONGHANDS,
	...Object.keys(CSS_SHORTHANDS).filter((shorthand) =>
		CSSValues.getLonghands(shorthand)?.some((longhand) =>
			OWN_LONGHANDS.has(longhand))),
]);

function isOwnProperty(property: string): boolean {
	return OWN_PROPERTIES.has(property);
}

// Each supported property's place in a table of resolved values, given in
// the order the engine first reads them, so the properties read most sit
// at the front and a table need not reach the rest. An element's own
// properties come first, as its own table holds only them.
const propertyPlaces = new Map<string, number>();
const placedProperties: string[] = [];

function getPropertyPlace(property: string): number {
	let place = propertyPlaces.get(property);
	if (place === undefined) {
		if (property.startsWith("--") || !CSSValues.isSupportedProperty(property)) {
			return -1;
		}
		place = placedProperties.length;
		placedProperties.push(property);
		propertyPlaces.set(property, place);
	}
	return place;
}

for (const property of OWN_PROPERTIES) {
	getPropertyPlace(property);
}

// The places below this hold an element's own properties.
const OWN_PLACES =
	placedProperties.length === OWN_PROPERTIES.size &&
		placedProperties.every((property) => OWN_PROPERTIES.has(property))
		? OWN_PROPERTIES.size
		: -1;

/**
 * Resolved values by property: a supported property's value at its
 * place, and a custom property's by its name. The style groups read from
 * them are held with them, each group followed by its value.
 */
class ResolvedValues {
	readonly values: Array<string | undefined>;
	custom: Map<string, string> | null;
	size: number;
	groups: object[] | null;
	// For shared values, what they were filed by: the element's name, rules
	// and keyed attributes, under what its parent passes down or, for an
	// element that reads more of its parent, the parent's values.
	key: string | null;
	under: PassedToken | ResolvedValues | null;

	// Sized for the properties placed so far, which most tables read.
	constructor(sized = false) {
		this.values = sized ? new Array(placedProperties.length) : [];
		this.custom = null;
		this.size = 0;
		this.groups = null;
		this.key = null;
		this.under = null;
	}

	getGroup<T extends object>(
		group: StyleGroup<T> | PseudoStyleGroup<T>,
	): T | undefined {
		const groups = this.groups;
		if (groups !== null) {
			for (let index = 0; index < groups.length; index += 2) {
				if (groups[index] === group) {
					return groups[index + 1] as T;
				}
			}
		}
		return undefined;
	}

	setGroup(group: object, value: object): void {
		(this.groups ??= []).push(group, value);
	}

	get(property: string): string | undefined {
		const place = propertyPlaces.get(property);
		return place === undefined
			? this.custom?.get(property)
			: this.values[place];
	}

	set(property: string, value: string): void {
		const place = getPropertyPlace(property);
		if (place === -1) {
			this.custom ??= new Map();
			const size = this.custom.size;
			this.custom.set(property, value);
			this.size += this.custom.size - size;
		} else {
			if (this.values[place] === undefined) {
				this.size++;
			}
			this.values[place] = value;
		}
	}

	*keys(): IterableIterator<string> {
		const values = this.values;
		for (let place = 0; place < values.length; place++) {
			if (values[place] !== undefined) {
				yield placedProperties[place];
			}
		}
		if (this.custom !== null) {
			yield *this.custom.keys();
		}
	}
}

// What an element passes down: its parent's values, with what its own
// rules and inline style declare for inherited properties written over
// them. Elements that pass down the same values get the same token, so
// their children share whatever else about the elements differs, such as
// a width or a background. Null for an element a transition is moving.
const passedTokens = new WeakMap<ResolvedValues, PassedToken>();

interface PassedToken {
	readonly id: number;
	// The inherited values the element's own declarations set, over what
	// `base` passes, or null for an element that passes down more than
	// those.
	readonly signature: string | null;
	readonly base: PassedToken | null;
}

let nextPassedId = 0;

// What the root's values are filed under.
const ROOT_TOKEN: PassedToken = {id: 0, signature: null, base: null};

// Whether two tokens stand for the same values. A token made after the
// tokens were dropped is another object than the one before it.
function isSameToken(a: PassedToken, b: PassedToken): boolean {
	for (;;) {
		// The top of a shadow tree that declares nothing passes what is
		// passed to it, as a slot does to what it was given.
		while (a.signature === "" && a.base !== null) {
			a = a.base;
		}
		while (b.signature === "" && b.base !== null) {
			b = b.base;
		}
		if (a === b) {
			return true;
		}
		if (
			a.signature === null ||
			a.signature !== b.signature ||
			a.base === null ||
			b.base === null
		) {
			return false;
		}
		a = a.base;
		b = b.base;
	}
}

// Whether two shared tables hold the same values: one table, or two filed
// by the same key under tokens that pass the same.
function holdSameValues(a: ResolvedValues, b: ResolvedValues): boolean {
	if (a === b) {
		return true;
	}
	if (
		a.key === null || a.key !== b.key || a.under === null || b.under === null
	) {
		return false;
	}
	return a.under === b.under ||
		(!(a.under instanceof ResolvedValues) &&
			!(b.under instanceof ResolvedValues) &&
			isSameToken(a.under, b.under));
}

function getPassedValues(
	cascade: Cascade,
	element: Element,
	values: ResolvedValues,
): PassedToken | null {
	let token = passedTokens.get(values);
	if (token !== undefined) {
		return token;
	}
	const parent = flatParentElement(element);
	let base: PassedToken | null = null;
	if (parent !== null) {
		const parentValues = getResolvedValues(cascade, parent);
		base = parentValues && getPassedValues(cascade, parent, parentValues);
		if (base === null) {
			return null;
		}
	}
	const slots = computedSlotsFor(cascade, element);
	// The top of a shadow tree takes a token of its own, so the tables
	// under it go with the tree's and not with the host's.
	const scope = element.parentNode;
	if (!isShareable(element)) {
		token = {id: ++nextPassedId, signature: null, base};
	} else {
		const names = getDeclaredInheritedNames(slots);
		let declared = "";
		for (const name of names) {
			declared += `\0${name}=${slots._baseValue(name)}`;
		}
		if (scope !== null && isShadowRoot(scope)) {
			token = {id: ++nextPassedId, signature: declared, base};
		} else if (names.length === 0 && base !== null) {
			token = base;
		} else {
			const signature = (base === null ? "" : `${base.id}`) + declared;
			token = cascade.passedTokens.get(signature);
			if (token === undefined) {
				token = {id: ++nextPassedId, signature: declared, base};
				if (cascade.passedTokens.size > 4096) {
					cascade.passedTokens.clear();
				}
				cascade.passedTokens.set(signature, token);
			}
		}
	}
	passedTokens.set(values, token);
	return token;
}

function getDeclaredInheritedNames(
	slots: Slots<ComputedStyleDeclaration>,
): string[] {
	const names = new Set<string>();
	const blocks = [
		...slots.cssRules.map((rule) => rule.block),
		getInlineDeclarations(getOwner(slots)),
	];
	for (let index = 0; index < blocks.length; index++) {
		const block = blocks[index];
		for (const name of Object.keys(block.declarations)) {
			if (CSSValues.isInheritedProperty(name)) {
				names.add(name);
			}
		}
	}
	// A table resets a legacy alignment it would otherwise pass down.
	if (TABLE_DISPLAY.test(getDeclaredDisplay(slots.element))) {
		names.add("text-align");
	}
	return [...names].sort();
}

// Whether a rule or the inline style sets a property that does not
// inherit to `inherit`, which reads the parent's value for it.
const resetInheritors = new WeakMap<object, boolean>();

function inheritsReset(
	element: Element,
	rules: readonly CascadedRule[],
): boolean {
	for (let index = 0; index < rules.length; index++) {
		if (blockInheritsReset(rules[index].block)) {
			return true;
		}
	}
	return blockInheritsReset(readInlineBlock(element));
}

function blockInheritsReset(
	block: {readonly declarations: Readonly<Record<string, string>>},
): boolean {
	let inherits = resetInheritors.get(block);
	if (inherits === undefined) {
		inherits = Object.entries(block.declarations).some(([name, value]) =>
			value.trim() === "inherit" && !CSSValues.isInheritedProperty(name));
		resetInheritors.set(block, inherits);
	}
	return inherits;
}

// What a dropped style resolved, held rather than copied, and read with
// readDroppedValue: its own values over the shared ones. Dropping a style
// happens on every restyle, and a transition reads this only when one is
// declared.
interface DroppedValues {
	own: ResolvedValues | null;
	resolved: ResolvedValues;
}

function readDroppedValue(
	dropped: DroppedValues,
	property: string,
): string | undefined {
	return dropped.own?.get(property) ?? dropped.resolved.get(property);
}

function getAllResolved(slots: Slots<ComputedStyleDeclaration>): Set<string> {
	return new Set([...slots.resolved.keys(), ...slots.own.keys()]);
}

function isShareable(element: Element): boolean {
	return (
		getNamespace(element) === HTML_NAMESPACE &&
		!UNSHARED_ELEMENTS.has(getLocalName(element)) &&
		getAttributeValue(element, "dir") !== "auto" &&
		getFullscreenElement(getOwnerDocument(element)!) !== element &&
		getPseudoHost(element) === null
	);
}

// The parent's resolved values, current, or null for a parent a
// transition is moving, whose values are its own.
function getResolvedValues(
	cascade: Cascade,
	element: Element,
): ResolvedValues | null {
	// Making the style can start a transition, so whether one is moving
	// the element is asked after: a child's values filed under what the
	// parent will pass once the transition ends held the color it started
	// from, for every child to read when it ended.
	const values = computedSlotsFor(cascade, element).resolved;
	return cascade.getStyleKey(element) === null ? null : values;
}

function getSharedResolved(
	cascade: Cascade,
	element: Element,
	rules: readonly CascadedRule[],
): ResolvedValues {
	if (!isShareable(element)) {
		return new ResolvedValues(true);
	}
	let key = getLocalName(element);
	// Counted, as a frozen rule list's iterator leaves its optimized loop
	// at every end.
	for (let index = 0; index < rules.length; index++) {
		const id = getRuleId(rules[index]);
		if (id === -1) {
			return new ResolvedValues(true);
		}
		key += `,${id}`;
	}
	for (let index = 0; index < KEYED_ATTRIBUTES.length; index++) {
		const name = KEYED_ATTRIBUTES[index];
		const value = getAttributeValue(element, name);
		if (value !== null) {
			key += `\0${name}=${value}`;
		}
	}
	const parent = flatParentElement(element);
	let table: Map<string, ResolvedValues>;
	let under: PassedToken | ResolvedValues = ROOT_TOKEN;
	if (parent === null) {
		table = cascade.sharedRoot;
		if (table.size > 256) {
			table.clear();
		}
	} else {
		const parentValues = getResolvedValues(cascade, parent);
		if (parentValues === null) {
			return new ResolvedValues(true);
		}
		// An element that inherits a property no element inherits by itself
		// reads more of its parent than the parent passes down, so it keeps
		// to the tables under the parent's own values.
		const passed = inheritsReset(element, rules)
			? parentValues
			: getPassedValues(cascade, parent, parentValues);
		if (passed === null) {
			return new ResolvedValues(true);
		}
		under = passed;
		if (import.meta.litest) {
			// What it passes moves with time, and the table would outlive it.
			if (isTransitioning(cascade, parent)) {
				throw createInvariantError(
					"A style was shared under a parent in transition",
				);
			}
		}
		// The top of a shadow tree keeps its tables on the tree, so they go
		// with it. The host's values outlive the tree.
		const scope = element.parentNode;
		if (scope !== null && isShadowRoot(scope)) {
			let byParent = treeTables.get(scope);
			if (byParent === undefined) {
				byParent = new Map();
				treeTables.set(scope, byParent);
			}
			table = byParent.get(passed) ?? new Map();
			byParent.set(passed, table);
		} else {
			table = childTables.get(passed) ?? new Map();
			childTables.set(passed, table);
		}
		// Bounded as the root's is: each child with an inline style of its
		// own adds a table.
		if (table.size > 256) {
			table.clear();
		}
	}
	let shared = table.get(key);
	if (shared === undefined) {
		shared = new ResolvedValues(true);
		shared.key = key;
		shared.under = under;
		table.set(key, shared);
	}
	return shared;
}

// LIVE: the object an author holds stays valid across class changes and
// sheet replacements, because it re-resolves rather than being replaced.
interface ComputedStyleDeclarationSlots extends CSSStyleDeclarationSlots {
	element: Element;
	cssRules: CascadedRule[];
	cascade: Cascade | null;
	// The cascade's revision when the style was made: it describes the
	// document as of every write before that one, and of none after.
	madeAt: number;
	// The places its rules were matched by reading, as READ_ABOVE and the
	// others.
	placesRead: number;
	inlineBlock: CSSValues.DeclarationBlock | null;
	// Computed strings, memoized once per property per resolution, ""
	// results included. An inherited property re-resolved on every read
	// would re-walk the whole ancestor chain, thousands of times per
	// keystroke. The declaration is discarded wholesale on invalidation, so
	// the memo needs no invalidation of its own.
	resolved: ResolvedValues;
	// The values that read the parent for more than what it passes down,
	// memoized for this element alone, so the shared ones follow from the
	// parent's inherited values: display, blockified inside a flex or grid
	// container, and flex-basis, whose lengths run along the container.
	// Made anew whenever the declaration is resolved again, so it is also
	// what the painter keys its styles by: the resolved values may be
	// shared, and a restyle that finds the same shared values still asks
	// for the paint style to be derived again.
	own: ResolvedValues;
	custom: string[] | null;
	_usedValue: Step<ComputedStyleDeclaration["_usedValue"]>;
	_baseValue: Step<ComputedStyleDeclaration["_baseValue"]>;
	_syncResolved: Step<ComputedStyleDeclaration["_syncResolved"]>;
	_computedValue: Step<ComputedStyleDeclaration["_computedValue"]>;
}

// What a declaration the cascade resolves holds until it takes the values
// it shares. Nothing reads or writes it.
const UNRESOLVED = new ResolvedValues();

// How many substitutions have been cut at the longest chain. A value
// resolved while this moved is not one to keep: read by itself, its own
// chain may be short enough.
let substitutionCuts = 0;

// An element to be matched again before its style is read. `since` is
// the revision of the change it was left for: a style made at or after it
// says nothing of what is under the element. `under` when a rule that may
// match it otherwise reaches what is under it.
// `stale` when its style is dropped whatever its rules come to, and
// `notified` whether layout was told of that. `notifyLayout` and `boxes`
// are as restyleInherited takes them.
interface UnsettledStyle {
	since: number;
	under: boolean;
	stale: boolean;
	notified: boolean;
	notifyLayout: boolean;
	boxes: boolean;
}

interface ComputedStyleDeclaration {
	readonly [internals]: ComputedStyleDeclarationSlots;
}

class ComputedStyleDeclaration extends CSSStyleProperties {
	constructor(
		element: Element,
		cssRules: CascadedRule[] = [],
		cascade?: Cascade,
	) {
		super();
		const slots = _(this);
		slots.cascade = null;
		slots.resolved = cascade ? UNRESOLVED : new ResolvedValues(true);
		slots.own = new ResolvedValues();
		slots.custom = null;
		slots.element = element;
		slots.cssRules = cssRules;
		slots.inlineBlock = null;
		slots.madeAt = 0;
		slots.placesRead = 0;
		if (cascade) {
			slots.cascade = cascade;
			slots.madeAt = cascade.revision;
			cascade.currentDeclarations.add(slots);
			slots.resolved = getSharedResolved(cascade, element, cssRules);
		}
	}

	override get length(): number {
		return CSS_LONGHANDS.length + getCustomNames(this).length;
	}

	override get cssText(): string {
		return "";
	}

	override set cssText(_text: string) {
		throw readOnlyDeclaration(_(this).element);
	}

	override get parentRule(): CSSRule | null {
		return null;
	}

	// Fully lazy. Most elements are only ever asked a handful of
	// properties. The composition walker asks each element only `display`.
	override getPropertyValue(property: string): string {
		// A legacy alias reads as the property it names.
		property = CSSValues.normalizePropertyName(property);
		if (!CSSValues.isSupportedProperty(property)) {
			return "";
		}
		// The author's read describes the DOM as it currently is. The engine
		// reads through getComputedValue, which does not flush, because style
		// is resolved from inside layout, which a flush would re-enter.
		const slots = _(this);
		if (slots.cascade) {
			flushCascadeStyle(slots.cascade);
			settleAbove(slots.cascade, slots.element);
		}
		const current = slots.cascade?.currentDeclarations;
		if (current !== undefined && !current.has(slots)) {
			slots._syncResolved();
		}
		// A flow-relative longhand resolves as the physical longhand it maps
		// to: same slot, same measurement, same result.
		property = toPhysicalProperty(this, property);
		if (slots.cascade && USED_VALUE_PROPERTIES.has(property)) {
			return slots._usedValue(property);
		}
		if (slots.cascade && MIN_SIZE_PROPERTIES.has(property)) {
			return getResolvedMinSize(this, slots._computedValue(property));
		}
		if (slots.cascade && USED_TRACK_PROPERTIES.has(property)) {
			const tracks = usedGridTracks(
				slots.cascade,
				slots.element,
				property === "grid-template-rows",
			);
			if (tracks) {
				return tracks.length > 0
					? tracks.map(CSSValues.getUsedLength).join(" ")
					: "none";
			}
		}
		const longhands = CSSValues.getLonghands(property);
		if (longhands) {
			return CSSValues.resolveShorthand(property, longhands, (longhand) =>
				this.getPropertyValue(longhand),
			);
		}
		let computed = slots._computedValue(property);
		if (import.meta.litest) {
			if (slots.cascade) {
				checkReadFromScratch(slots.cascade, slots.element, property, computed);
			}
		}
		if (AUTO_COLOR_PROPERTIES.has(property) && computed === "auto") {
			computed = slots._computedValue("color");
		}
		// A system color computes as its keyword, and reads back as the color
		// it stands for here.
		if (slots.cascade && CSSValues.isColorProperty(property)) {
			if (CSSValues.isFieldColor(computed)) {
				const shade = getFieldBackground(slots.element, false);
				return `rgb(${(shade >> 16) & 0xff}, ${(shade >> 8) & 0xff}, ${shade & 0xff})`;
			}
			return CSSValues.resolveSystemColor(
				computed,
				getColorScheme(slots.element.ownerDocument),
				getTerminalBackground(slots.element.ownerDocument),
			) ?? computed;
		}
		return toAuthorValue(computed);
	}

	override setProperty(): void {
		throw readOnlyDeclaration(_(this).element);
	}

	override removeProperty(): string {
		throw readOnlyDeclaration(_(this).element);
	}

	override getPropertyPriority(): string {
		return "";
	}

	// Every supported longhand in the property index's order, then the
	// custom properties in effect, which have no place in that index.
	override item(index: number): string {
		return (
			CSS_LONGHANDS[index] ??
			getCustomNames(this)[index - CSS_LONGHANDS.length] ??
			""
		);
	}

	override [Symbol.iterator](): IterableIterator<string> {
		return [...CSS_LONGHANDS, ...getCustomNames(this)][Symbol.iterator]();
	}

	// Measured through the same flush a geometry read takes, and memoized
	// behind it, so a property-heavy caller measures once per layout. The
	// memo belongs to the cascade, which lets a flush drop every one.
	_usedValue(this: Slots<ComputedStyleDeclaration>, property: string): string {
		const slots = this;
		const cascade = slots.cascade!;
		const used = getUsedValues(cascade, getOwner(this));
		const memoized = used.get(property);
		if (memoized !== undefined) {
			return memoized;
		}

		const computed = slots._computedValue(property);
		const value = measureUsedValue(getOwner(this), property, computed);
		used.set(property, value);
		return value;
	}

	// The cascade's value before a running transition overrides it, meaning
	// the after-change style. An interpolated value moves every frame and
	// must never enter the memo.
	_baseValue(this: Slots<ComputedStyleDeclaration>, property: string): string {
		const place = propertyPlaces.get(property);
		const values = (place === undefined || OWN_PLACES === -1
			? isOwnProperty(property)
			: place < OWN_PLACES)
			? this.own
			: this.resolved;
		let value = place === undefined
			? values.custom?.get(property)
			: values.values[place];
		if (value === undefined) {
			const cuts = substitutionCuts;
			value = resolveBaseValue(this, property);
			if (cuts === substitutionCuts) {
				values.set(property, value);
			}
		}
		return value;
	}

	// Reads call this only when the cascade no longer vouches for this
	// declaration. It runs under every property read of every element.
	_syncResolved(this: Slots<ComputedStyleDeclaration>): void {
		const slots = this;
		if (!slots.cascade) {
			return;
		}
		// Before the work, because resolving below reads back through this
		// declaration.
		slots.cascade.currentDeclarations.add(this);
		slots.madeAt = slots.cascade.revision;
		slots.cssRules = getCascadeRules(slots.cascade, slots.element);
		slots.placesRead = slots.cascade.placesRead;
		slots.inlineBlock = null;
		slots.custom = null;
		storeTransitionFallback(
			slots.cascade,
			slots.element,
			"",
			slots.own,
			slots.resolved,
		);
		slots.resolved = getSharedResolved(
			slots.cascade,
			slots.element,
			slots.cssRules,
		);
		slots.own = new ResolvedValues();
		dropUsedValues(slots.cascade, getOwner(this));
		// The re-resolution is a style change event. Whatever changed against
		// the last snapshot starts, retargets or cancels transitions.
		processTransitionStyle(slots.cascade, slots.element, slots, "");
	}

	_computedValue(
		this: Slots<ComputedStyleDeclaration>,
		property: string,
	): string {
		const slots = this;
		const current = slots.cascade?.currentDeclarations;
		if (current !== undefined && !current.has(this)) {
			slots._syncResolved();
		}
		const value = slots._baseValue(property);
		const cascade = slots.cascade;
		if (cascade !== null && cascade.activeTransitions.size > 0) {
			const transitional = getTransitionValue(
				cascade,
				slots.element,
				"",
				property,
			);
			if (transitional !== null) {
				return transitional;
			}
		}
		return value;
	}
}

function getDeclaredCustomNames(
	slots: Slots<ComputedStyleDeclaration>,
): string[] {
	const names: string[] = [];
	for (const rule of slots.cssRules) {
		for (const name of Object.keys(rule.block.declarations)) {
			if (name.startsWith("--") && !names.includes(name)) {
				names.push(name);
			}
		}
	}
	for (const name of Object.keys(
		getInlineDeclarations(getOwner(slots)).declarations,
	)) {
		if (name.startsWith("--") && !names.includes(name)) {
			names.push(name);
		}
	}
	return names;
}

// The cascade's declaration, interned, and absolutized against this
// element when the interned entry says only an element can resolve it.
function getAbsolutizedValue(
	declaration: ComputedStyleDeclaration,
	property: string,
): string {
	let entry = CSSValues.getComputedEntry(
		property,
		resolvePropertyValue(declaration, property),
	);
	if (entry.schemed) {
		entry = CSSValues.getComputedEntry(
			property,
			CSSValues.resolveLightDark(
				entry.value,
				getUsedColorScheme(_(declaration).element) === "dark",
			),
		);
	}
	if (!entry.contextual) {
		return entry.value;
	}
	const absolute = CSSValues.absolutizeLengths(
		entry.value,
		getLengthContext(declaration, property),
	);
	// Two radii that differ as written (`1ch 1px`) can measure the same
	// cell, and a corner whose radii agree states one of them.
	return CSSValues.collapseRadius(property, absolute);
}

// Whether a property's lengths run down the page. A font's size and a
// line's height are heights, and a flex basis runs along its container.
const VERTICAL_LENGTH = /(?:^|-)(?:top|bottom|height|block|rows?)(?:-|$)/;

function isVerticalLength(element: Element, property: string): boolean {
	if (property === "flex-basis") {
		const parent = flatParentElement(element);
		return parent !== null &&
			getComputedValue(parent, "flex-direction").startsWith("column");
	}
	return (
		VERTICAL_LENGTH.test(property) ||
		property === "row-gap" ||
		property === "line-height" ||
		property === "font-size" ||
		property === "vertical-align"
	);
}

// `font-size` measures against the PARENT's font size, so it is the one
// property whose own computed value is not in its own context.
function getLengthContext(
	declaration: ComputedStyleDeclaration,
	property: string,
): CSSValues.LengthContext {
	const own = property === "font-size";
	const declarationSlots = _(declaration);
	const parent = own ? flatParentElement(declarationSlots.element) : null;
	const initial = getCellSize(declarationSlots.element).height;
	const font = CSSValues.getFontSize(
		own
			? parent ? getComputedValue(parent, "font-size") : ""
			: declarationSlots._computedValue("font-size"),
		initial,
	);
	const root = getRootFontSize(declaration, own);
	const cascade = declarationSlots.cascade;
	const block = cascade ? cascade.layout.initialContainingBlock : null;
	const cell = getCellSize(declarationSlots.element);
	const vertical = isVerticalLength(declarationSlots.element, property);
	return {
		font,
		root,
		cellWidth: cell.width,
		cellAlong: vertical ? cell.height : cell.width,
		vertical,
		// Every line is drawn one row tall, so a line is a cell's height
		// whatever line-height says.
		line: cell.height,
		viewportWidth: block ? block.width * cell.width : 0,
		viewportHeight: block ? block.height * cell.height : 0,
		readsViewport: cascade?.noteViewportRead,
		// A percentage is font-relative on exactly two properties. On
		// `font-size` it is a share of the parent's, on `line-height` of this
		// element's own. Everywhere else it stays a percentage until used.
		percent: CSSValues.isFontRelativePercentage(property) ? font / 100 : null,
	};
}

/**
 * A length a property holds inside a value the cascade keeps as written
 * (a gradient's stops), in CSS pixels against the element as its
 * computed lengths are, along one axis. Null for what is not a length.
 */
export function resolveLength(
	element: Element,
	length: number,
	unit: string,
	vertical: boolean,
): number | null {
	if (toASCIILowercase(unit) === "px") {
		return length;
	}
	const document = element.ownerDocument;
	const cascade = document ? documentCascades.get(document) : undefined;
	const block = cascade ? cascade.layout.initialContainingBlock : null;
	const cell = getCellSize(element);
	const root = document?.documentElement;
	const font = CSSValues.getFontSize(
		getComputedValue(element, "font-size"),
		cell.height,
	);
	const text = CSSValues.absolutizeLengths(`${length}${unit}`, {
		font,
		root: CSSValues.getFontSize(
			root ? getComputedValue(root, "font-size") : "",
			cell.height,
		),
		cellWidth: cell.width,
		cellAlong: vertical ? cell.height : cell.width,
		vertical,
		line: cell.height,
		viewportWidth: block ? block.width * cell.width : 0,
		viewportHeight: block ? block.height * cell.height : 0,
		readsViewport: cascade?.noteViewportRead,
		percent: null,
	});
	const match = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)px$/i.exec(text);
	return match ? parseFloat(match[1]) : null;
}

function getRootFontSize(
	declaration: ComputedStyleDeclaration,
	ownFontSize: boolean,
): number {
	const declarationSlots = _(declaration);
	const root = declarationSlots.element.ownerDocument?.documentElement;
	// `rem` in the root's own font-size means the initial value, not the
	// value being computed.
	return CSSValues.getFontSize(
		!root || (ownFontSize && root === declarationSlots.element)
			? ""
			: root === declarationSlots.element
				? declarationSlots._computedValue("font-size")
				: getComputedValue(root, "font-size"),
		getCellSize(declarationSlots.element).height,
	);
}

function toPhysicalProperty(
	declaration: ComputedStyleDeclaration,
	property: string,
): string {
	if (!CSSValues.isFlowRelative(property)) {
		return property;
	}
	return (
		CSSValues.getPhysicalProperty(
			property,
			_(declaration)._computedValue("direction"),
		) ?? property
	);
}

const INSET_PROPERTIES = new Set(["top", "right", "bottom", "left"]);

function measureUsedValue(
	declaration: MeasuredDeclaration,
	property: string,
	computed: string,
): string {
	// A border with no style draws nothing and takes no space, whatever
	// width it declares.
	if (property.startsWith("border-") && property.endsWith("-width")) {
		const style = _(declaration)._computedValue(
			`${property.slice(0, -"-width".length)}-style`,
		);
		if (!style || style === "none" || style === "hidden") {
			return "0px";
		}
	}
	const inset = INSET_PROPERTIES.has(property);
	// An inset only applies to a positioned box. On a static one it stays as
	// declared.
	const position = inset ? declaration.getPropertyValue("position") : "";
	if (inset && position === "static") {
		return computed;
	}

	const rect = getUsedRect(_(declaration).cascade!, _(declaration).element);
	// No box (display:none, or a tree layout never reached), so the
	// computed value is the result, exactly as CSSOM says.
	if (!rect) {
		return computed;
	}

	if (inset) {
		return getUsedInset(declaration, property, computed, rect, position);
	}

	if (property === "width" || property === "height") {
		const vertical = property === "height";
		const border = vertical ? rect.height : rect.width;
		// The used value of width is the box box-sizing names, so a
		// border-box element reads its border box (css-sizing-3 §3.1).
		if (_(declaration)._computedValue("box-sizing") === "border-box") {
			return CSSValues.getUsedLength(Math.max(0, border));
		}
		const edges =
			getEdgeLength(
				declaration,
				vertical ? "border-top-width" : "border-left-width",
			) +
			getEdgeLength(
				declaration,
				vertical ? "border-bottom-width" : "border-right-width",
			) +
			getEdgeLength(declaration, vertical ? "padding-top" : "padding-left") +
			getEdgeLength(declaration, vertical ? "padding-bottom" : "padding-right");
		// The content box as drawn, on whole cells.
		const cell = pxFromCells(1, vertical, _(declaration).element);
		return CSSValues.getUsedLength(
			Math.max(0, Math.round((border - edges) / cell) * cell),
		);
	}

	// An `auto` margin is whatever space the box was given: the distance
	// between its border box and its containing block's content edge.
	if (computed === "auto" && property.startsWith("margin-")) {
		return CSSValues.getUsedLength(getAutoMargin(declaration, property, rect));
	}

	// Every other used length is already absolute in this engine's own
	// unit, so the computed value carries it. Only a percentage still has to
	// be resolved, against the containing block's width.
	if (computed.endsWith("%")) {
		const basis = getContainingWidth(declaration);
		if (basis === null) {
			return computed;
		}
		return CSSValues.getUsedLength((parseFloat(computed) / 100) * basis);
	}
	return computed || "0px";
}

const OPPOSITE_INSET: Record<string, string> = {
	top: "bottom",
	bottom: "top",
	left: "right",
	right: "left",
};

// A declared inset resolves as written. `auto` is the one that has to be
// measured, to whatever distance the box ended up at.
function getUsedInset(
	declaration: MeasuredDeclaration,
	property: string,
	computed: string,
	rect: DOMRect,
	position: string,
): string {
	const block = getContainingBlockBox(declaration, position);
	if (!block) {
		return computed;
	}
	const vertical = property === "top" || property === "bottom";
	const basis = vertical ? block.height : block.width;
	const own = CSSValues.getInsetLength(computed, basis);
	if (own !== null) {
		return CSSValues.getUsedLength(own);
	}
	// A sticky box keeps its `auto`. It names an edge that constrains
	// nothing, not a distance.
	if (position === "sticky") {
		return computed;
	}

	const opposite = OPPOSITE_INSET[property];
	const other = CSSValues.getInsetLength(
		_(declaration)._computedValue(opposite),
		basis,
	);
	// A relatively positioned box is offset from where it already was, so
	// an `auto` inset is the negative of its opposite, and zero when both
	// are auto, which moves the box nowhere.
	if (position === "relative") {
		return CSSValues.getUsedLength(other === null ? 0 : -other);
	}

	// Out of flow: the box hangs in its containing block, so the used inset
	// is the distance from that block's edge to the box's margin edge. That
	// is the far side of the box when the opposite inset placed it, and its
	// static position when neither did.
	const start = vertical ? "margin-top" : "margin-left";
	const end = vertical ? "margin-bottom" : "margin-right";
	if (other !== null) {
		const size =
			(vertical ? rect.height : rect.width) +
			getEdgeLength(declaration, start) +
			getEdgeLength(declaration, end);
		return CSSValues.getUsedLength(basis - other - size);
	}
	switch (property) {
		case "top":
			return CSSValues.getUsedLength(
				rect.y - getEdgeLength(declaration, start) - block.y,
			);
		case "left":
			return CSSValues.getUsedLength(
				rect.x - getEdgeLength(declaration, start) - block.x,
			);
		case "bottom":
			return CSSValues.getUsedLength(
				block.y +
				block.height -
				(rect.y + rect.height + getEdgeLength(declaration, end)),
			);
		default:
			return CSSValues.getUsedLength(
				block.x +
				block.width -
				(rect.x + rect.width + getEdgeLength(declaration, end)),
			);
	}
}

// The padding box of the block an out-of-flow box hangs from, the
// scrollport a sticky box is constrained by, and otherwise the content
// box of the box this one flows in.
function getContainingBlockBox(
	declaration: MeasuredDeclaration,
	position: string,
): DOMRect | null {
	if (position === "fixed") {
		const block = getFixedContainingBlock(_(declaration).element);
		return block
			? getUsedBoxRect(declaration, block, false)
			: getViewportBox(declaration);
	}
	if (position === "absolute") {
		for (
			let ancestor = flatParentElement(_(declaration).element);
			ancestor;
			ancestor = flatParentElement(ancestor)
		) {
			const ancestorPosition = getComputedValue(ancestor, "position");
			if (
				(ancestorPosition && ancestorPosition !== "static") ||
				establishesFixedContainingBlock(ancestor)
			) {
				return getUsedBoxRect(declaration, ancestor, false);
			}
		}
		return getViewportBox(declaration);
	}
	if (position === "sticky") {
		for (
			let ancestor = flatParentElement(_(declaration).element);
			ancestor;
			ancestor = flatParentElement(ancestor)
		) {
			const overflow = getComputedValue(ancestor, "overflow");
			if (overflow && overflow !== "visible") {
				return getUsedBoxRect(declaration, ancestor, true);
			}
		}
	}
	const parent = flatParentElement(_(declaration).element);
	return parent
		? getUsedBoxRect(declaration, parent, true)
		: getViewportBox(declaration);
}

function getUsedBoxRect(
	declaration: MeasuredDeclaration,
	element: Element,
	content: boolean,
): DOMRect | null {
	const rect = getUsedRect(_(declaration).cascade!, element);
	if (!rect) {
		return null;
	}
	const edge = (name: string): number =>
		parseFloat(getComputedValue(element, name)) || 0;
	let top = edge("border-top-width");
	let left = edge("border-left-width");
	let bottom = edge("border-bottom-width");
	let right = edge("border-right-width");
	if (content) {
		top += edge("padding-top");
		left += edge("padding-left");
		bottom += edge("padding-bottom");
		right += edge("padding-right");
	}
	return new (rect.constructor as typeof DOMRect)(
		rect.x + left,
		rect.y + top,
		rect.width - left - right,
		rect.height - top - bottom,
	);
}

// The initial containing block: the grid itself.
function getViewportBox(declaration: MeasuredDeclaration): DOMRect | null {
	const block = _(declaration).cascade!.layout.initialContainingBlock;
	const rect = getUsedRect(_(declaration).cascade!, _(declaration).element);
	if (!rect) {
		return null;
	}
	return new (rect.constructor as typeof DOMRect)(
		0,
		0,
		pxFromCells(block.width, false, _(declaration).element),
		pxFromCells(block.height, true, _(declaration).element),
	);
}

const ITEM_DISPLAYS = new Set(["flex", "grid", "inline-flex", "inline-grid"]);

// `auto` means the automatic minimum only a flex or grid item, or an
// aspect-ratio box, actually has. Anywhere else it resolves to 0px.
function getResolvedMinSize(
	declaration: ComputedStyleDeclaration,
	computed: string,
): string {
	if (computed !== "auto") {
		return computed;
	}
	// A box that was never generated has no automatic minimum, whatever
	// else its style says.
	const declarationSlots = _(declaration);
	for (
		let element: Element | null = declarationSlots.element;
		element;
		element = flatParentElement(element)
	) {
		if (getComputedValue(element, "display") === "none") {
			return "0px";
		}
	}
	if (declarationSlots._computedValue("aspect-ratio") !== "auto") {
		return "auto";
	}
	const parent = flatParentElement(declarationSlots.element);
	const display = parent ? getComputedValue(parent, "display") : "";
	return ITEM_DISPLAYS.has(display) ? "auto" : "0px";
}

// As layout drew it: a whole number of cells, given back in CSS pixels, so
// it measures against the rects it is subtracted from.
function getEdgeLength(
	declaration: MeasuredDeclaration,
	property: string,
): number {
	return toDrawnEdge(
		_(declaration).element,
		property,
		parseFloat(declaration.getPropertyValue(property)) || 0,
	);
}

function toDrawnEdge(element: Element, property: string, px: number): number {
	const vertical = /-(?:top|bottom)(?:-|$)/.test(property);
	const border = /^border-(top|right|bottom|left)-width$/.exec(property);
	if (border) {
		return pxFromCells(
			getCellBorderWidths(element)[border[1] as "top"],
			vertical,
			element,
		);
	}
	if (property.startsWith("border-")) {
		return pxFromCells(
			toCellBorder(px, vertical, element) as number,
			vertical,
			element,
		);
	}
	const paired = property.startsWith("padding-")
		? getCellPadding(element)[
			property.slice("padding-".length) as "top" | "right" | "bottom" | "left"
		]
		: undefined;
	const cells = typeof paired === "number"
		? paired
		: toCellLength(px, vertical, element);
	return pxFromCells(cells as number, vertical, element);
}

// The space an `auto` margin actually took, measured from the two
// boxes.
function getAutoMargin(
	declaration: MeasuredDeclaration,
	property: string,
	rect: DOMRect,
): number {
	const parent = flatParentElement(_(declaration).element);
	const parentRect = parent
		? getUsedRect(_(declaration).cascade!, parent)
		: null;
	if (!parent || !parentRect) {
		return 0;
	}
	const edge = (name: string): number =>
		toDrawnEdge(parent, name, parseFloat(getComputedValue(parent, name)) || 0);
	const left = parentRect.x + edge("border-left-width") + edge("padding-left");
	const top = parentRect.y + edge("border-top-width") + edge("padding-top");
	const right =
		parentRect.x +
		parentRect.width -
		edge("border-right-width") -
		edge("padding-right");
	const bottom =
		parentRect.y +
		parentRect.height -
		edge("border-bottom-width") -
		edge("padding-bottom");
	switch (property) {
		case "margin-left":
			return Math.max(0, rect.x - left);
		case "margin-top":
			return Math.max(0, rect.y - top);
		case "margin-right":
			return Math.max(0, right - (rect.x + rect.width));
		default:
			return Math.max(0, bottom - (rect.y + rect.height));
	}
}

function getContainingWidth(declaration: MeasuredDeclaration): number | null {
	const parent = flatParentElement(_(declaration).element);
	if (!parent) {
		return null;
	}
	const rect = getUsedRect(_(declaration).cascade!, parent);
	return rect ? rect.width : null;
}

// The block a style attribute's text parses to, which the elements that
// share the text share until a script reads one's style, which then has
// its own.
const inlineBlocks = new Map<string, CSSValues.DeclarationBlock>();

function readInlineBlock(element: Element): CSSValues.DeclarationBlock {
	const style = inlineStyles.get(element);
	if (style !== undefined) {
		return getDeclarationBlock(style);
	}
	const text = getAttributeValue(element, "style");
	if (text === null) {
		return EMPTY_DECLARATIONS;
	}
	let block = inlineBlocks.get(text);
	if (block === undefined) {
		block = getDeclarationBlock(new CSSStyleProperties({element}));
		if (inlineBlocks.size >= PARSED_STYLE_TEXTS) {
			inlineBlocks.clear();
		}
		inlineBlocks.set(text, block);
	}
	return block;
}

// The cascade gets the expanded block, so a shorthand's `!important`
// covers every longhand it declares.
function getInlineDeclarations(
	declaration: ComputedStyleDeclaration,
): CSSValues.DeclarationBlock {
	const declarationSlots = _(declaration);
	let block = declarationSlots.inlineBlock;
	if (block === null) {
		block = readInlineBlock(declarationSlots.element);
		declarationSlots.inlineBlock = block;
	}
	return block;
}

function resolveFromParent(
	declaration: ComputedStyleDeclaration,
	property: string,
): string | null {
	const parent = flatParentElement(_(declaration).element);
	if (!parent) {
		return null;
	}
	return getComputedValue(parent, property) || null;
}

// css-variables-1 lets a UA call a substituted value too long and make it
// invalid, so a chain where each property doubles the last cannot run out
// of time or memory. Each custom property keeps its own copy, so the cap
// sits well under what browsers allow, and still fits an inline image.
const MAX_SUBSTITUTED_LENGTH = 64 * 1024;
// The longest chain of custom properties each naming the next.
const MAX_SUBSTITUTION_DEPTH = 256;

// The custom properties being substituted, innermost last. One that comes
// back to a property on this stack closes a cycle, and every property from
// there up is in it.
const substitutingProperties: Array<{
	declaration: ComputedStyleDeclaration;
	name: string;
	cyclic: boolean;
}> = [];

// A custom property's value with its own var() substituted. A property in
// a cycle, past the longest chain, or whose value would be too long is the
// guaranteed-invalid value, as an empty string.
function substituteCustomProperty(
	declaration: ComputedStyleDeclaration,
	name: string,
	value: string,
): string {
	if (substitutingProperties.length >= MAX_SUBSTITUTION_DEPTH) {
		substitutionCuts++;
		return "";
	}
	const entry = {declaration, name, cyclic: false};
	substitutingProperties.push(entry);
	let substituted: string | null;
	try {
		substituted = substituteVar(declaration, value);
	} finally {
		substitutingProperties.pop();
	}
	if (entry.cyclic || substituted === null) {
		return "";
	}
	return substituted || CSSValues.EMPTY_CUSTOM_VALUE;
}

// Null where the value is invalid at computed-value time: a var() names
// nothing and has no fallback, or the result is too long. Each custom
// property named is read as its element's computed value, which is
// substituted once and kept, so a chain costs one pass per property.
function substituteVar(
	declaration: ComputedStyleDeclaration,
	value: string,
): string | null {
	if (!value.includes("var(")) {
		return value;
	}

	let out = "";
	let i = 0;
	while (i < value.length) {
		const start = value.indexOf("var(", i);
		if (start === -1) {
			out += value.slice(i);
			break;
		}
		out += value.slice(i, start);

		let parenDepth = 1;
		let j = start + 4;
		for (; j < value.length && parenDepth > 0; j++) {
			if (value[j] === "(") {
				parenDepth++;
			} else if (value[j] === ")") {
				parenDepth--;
			}
		}
		const inner = value.slice(start + 4, j - 1);
		const commaIndex = inner.indexOf(",");
		const name = (
			commaIndex === -1 ? inner : inner.slice(0, commaIndex)
		).trim();
		const fallback = commaIndex === -1
			? undefined
			: inner.slice(commaIndex + 1).trim();

		let resolved: string | null = null;
		if (name.startsWith("--")) {
			const at = substitutingProperties.findIndex((entry) =>
				entry.declaration === declaration && entry.name === name);
			if (at === -1) {
				const base = _(declaration)._baseValue(name);
				resolved = base === CSSValues.EMPTY_CUSTOM_VALUE ? "" : base || null;
			} else {
				for (let k = at; k < substitutingProperties.length; k++) {
					substitutingProperties[k].cyclic = true;
				}
			}
		}
		if (resolved === null && fallback !== undefined) {
			resolved = substituteVar(declaration, fallback);
		}
		if (resolved === null) {
			return null;
		}
		out += resolved;
		if (out.length > MAX_SUBSTITUTED_LENGTH) {
			return null;
		}
		i = j;
	}
	return out.length > MAX_SUBSTITUTED_LENGTH ? null : out;
}

/**
 * The white-space keyword layout lays an element's text out by, from the
 * two longhands, the nearest keyword where no keyword stands for them.
 */
export function getWhiteSpace(element: Element): string {
	return CSSValues.getLayoutWhiteSpace(
		getComputedValue(element, "white-space-collapse"),
		getComputedValue(element, "text-wrap-mode"),
	);
}

const declaredDisplays = new WeakMap<ComputedStyleDeclaration, string>();

/**
 * The display an element's rules give it, before blockification. Layout
 * blockifies for itself, as the used value, since an inline item still
 * measures its content as lines. Everything else reads the computed
 * display, blockified.
 */
export function getDeclaredDisplay(element: Element): string {
	const document = getOwnerDocument(element);
	const cascade = document ? documentCascades.get(document) : undefined;
	if (getPseudoHost(element) !== null || cascade === undefined) {
		return getComputedValue(element, "display");
	}
	const declaration = cascade.declarationFor(element);
	let display = declaredDisplays.get(declaration);
	if (display === undefined) {
		display = CSSValues.getComputedEntry(
			"display",
			resolveCascadedValue(declaration, "display") ||
				getInitialStyle(null, "display"),
		).value;
		declaredDisplays.set(declaration, display);
	}
	return display;
}

// css-display-3 §2.7: the root element, an absolutely positioned or
// floated box, and a flex or grid item are block-level whatever their
// display says, and their computed display says so. The root's contents
// is a block too, since the root has no parent to hand its children to.
function blockifyDisplay(element: Element | null, display: string): string {
	if (element === null || display === "none") {
		return display;
	}
	if (isDocumentElement(element)) {
		return display === "contents"
			? "block"
			: CSSValues.getBlockifiedDisplay(display);
	}
	const position = getComputedValue(element, "position");
	let parent = flatParentElement(element);
	while (
		parent !== null && getComputedValue(parent, "display") === "contents"
	) {
		parent = flatParentElement(parent);
	}
	if (
		position === "absolute" ||
		position === "fixed" ||
		getComputedValue(element, "float") !== "none" ||
		(parent !== null && ITEM_DISPLAYS.has(getComputedValue(parent, "display")))
	) {
		return CSSValues.getBlockifiedDisplay(display);
	}
	return display;
}

const CURRENT_COLOR = /\bcurrentcolor\b/gi;

// What the cascade leaves, with var() substituted, `currentcolor`
// replaced by the color it names, and display blockified.
function resolvePropertyValue(
	declaration: ComputedStyleDeclaration,
	property: string,
): string {
	const value = resolveCascadedValue(declaration, property);
	const declarationSlots = _(declaration);
	if (property === "font-weight") {
		return computeFontWeight(declarationSlots.element, value);
	}
	// Every browser resets a legacy alignment at a table, so a centered
	// table's cells start their text where they would anywhere else.
	if (
		property === "text-align" &&
		CSSValues.getLegacyAlignment(value) !== null &&
		TABLE_DISPLAY.test(getDeclaredDisplay(declarationSlots.element))
	) {
		return "start";
	}
	// css2 §9.7: an absolutely positioned box does not float.
	if (property === "float" && value !== "" && value !== "none") {
		const position = getComputedValue(declarationSlots.element!, "position");
		if (position === "absolute" || position === "fixed") {
			return "none";
		}
	}
	return property === "display"
		? blockifyDisplay(
			declarationSlots.element,
			value || getInitialStyle(null, "display"),
		)
		: value;
}

// css-fonts-4 §2.2: a weight computes to a number. `bolder` and `lighter`
// step from the parent's weight by the specification's table.
function computeFontWeight(element: Element | null, value: string): string {
	const keyword = toASCIILowercase(value.trim());
	if (keyword === "normal") {
		return "400";
	}
	if (keyword === "bold") {
		return "700";
	}
	if (keyword !== "bolder" && keyword !== "lighter") {
		return value;
	}
	const parent = element === null ? null : flatParentElement(element);
	const inherited = parent === null
		? 400
		: CSSValues.parseFontWeight(getComputedValue(parent, "font-weight"));
	if (keyword === "bolder") {
		return inherited < 350 ? "400" : inherited < 550 ? "700" : "900";
	}
	return inherited < 550 ? "100" : inherited < 750 ? "400" : "700";
}

function resolveCascadedValue(
	declaration: ComputedStyleDeclaration,
	property: string,
): string {
	const raw = resolvePropertyValueRaw(declaration, property);
	const pending = raw ? CSSValues.readPendingValue(raw) : null;
	if (pending !== null) {
		return resolvePendingValue(declaration, property, pending);
	}
	// A custom property holds the tokens it was given. Substituting it into
	// a property with its own grammar re-serializes them in that property's
	// spelling.
	let value = raw;
	if (raw.includes("var(")) {
		if (property.startsWith("--")) {
			value = substituteCustomProperty(declaration, property, raw);
		} else {
			const substituted = substituteVar(declaration, raw);
			value = substituted === null
				? ""
				: CSSValues.serializeCSSValue(substituted, property);
		}
	}
	// `currentcolor` is the element's own color, which is what a resolved
	// value reports, alone or inside a color-mix(). On `color` itself it
	// means the parent's.
	if (
		CSSValues.isColorProperty(property) &&
		toASCIILowercase(value).includes("currentcolor")
	) {
		// The COMPUTED color, on the engine's own read path. The author path
		// flushes, from inside the resolution of a style that layout is waiting
		// on.
		const current = property === "color"
			? (resolveFromParent(declaration, "color") ?? "")
			: _(declaration)._computedValue("color");
		if (toASCIILowercase(value) === "currentcolor") {
			return current;
		}
		// A color-mix() mixes a system color as the color it reads back as,
		// and the root's `currentcolor` as the initial color.
		const mixed =
			CSSValues.resolveSystemColor(
				current || "canvastext",
				getColorScheme(_(declaration).element.ownerDocument),
				getTerminalBackground(_(declaration).element.ownerDocument),
			) ?? current;
		return value.replace(CURRENT_COLOR, mixed);
	}
	return value;
}

// The shorthand is split once its variables are substituted, and the
// longhand takes its part. One that does not split is invalid, as a
// longhand whose substitution fails is.
function resolvePendingValue(
	declaration: ComputedStyleDeclaration,
	property: string,
	pending: {shorthand: string; value: string},
): string {
	const substituted = substituteVar(declaration, pending.value);
	if (
		substituted === null ||
		substituted.trim() === "" ||
		substituted.includes("var(")
	) {
		return "";
	}
	const parts =
		CSSValues.expandShorthandValue(pending.shorthand, substituted) ?? {};
	// A flow-relative shorthand splits into flow-relative longhands, and
	// the property asked for is the physical one each fills.
	const name = property in parts
		? property
		: Object.keys(parts)
			.find((part) => fillsSlot(_(declaration), property, part));
	const value = name === undefined ? undefined : parts[name];
	return value === undefined
		? ""
		: CSSValues.serializeCSSValue(value, property);
}

// Where each property is declared last without !important in a list of
// matched rules, and which rules declare anything !important, so a
// property's cascaded value is looked up rather than scanned for across
// every rule. Lists are shared, so elements matching the same rules
// share one index.
interface RuleListIndex {
	lastNormal: Map<string, number>;
	withImportant: number[];
}

const ruleListIndexes = new WeakMap<readonly CascadedRule[], RuleListIndex>();

function getRuleListIndex(rules: readonly CascadedRule[]): RuleListIndex {
	let index = ruleListIndexes.get(rules);
	if (index === undefined) {
		index = {lastNormal: new Map(), withImportant: []};
		for (let at = 0; at < rules.length; at++) {
			const rule = rules[at];
			let important = false;
			for (const name in rule.block.declarations) {
				if (rule.block.important[name]) {
					important = true;
				} else {
					index.lastNormal.set(name, at);
				}
			}
			if (important) {
				index.withImportant.push(at);
			}
		}
		ruleListIndexes.set(rules, index);
	}
	return index;
}

// Whether a declaration of `name` fills `property`'s slot, reading the
// direction only for a flow-relative name.
function fillsSlot(
	declarationSlots: Slots<ComputedStyleDeclaration>,
	property: string,
	name: string,
): boolean {
	return name === property ||
		CSSValues.getPhysicalProperty(
			name,
			declarationSlots._computedValue("direction"),
		) === property;
}

// The name a block declares the property's slot under, with the given
// importance, the last in the block's order when it declares several.
function getDeclaredSlotName(
	block: CSSValues.DeclarationBlock,
	names: readonly string[],
	important: boolean,
	declarationSlots: Slots<ComputedStyleDeclaration>,
	property: string,
): string | null {
	let winner: string | null = null;
	let winningOrder = -1;
	for (let index = 0; index < names.length; index++) {
		const name = names[index];
		if (block.declarations[name] === undefined) {
			continue;
		}
		if (Boolean(block.important[name]) !== important) {
			continue;
		}
		const order = block.order[name] ?? 0;
		if (
			order < winningOrder ||
			(names.length > 1 && !fillsSlot(declarationSlots, property, name))
		) {
			continue;
		}
		winner = name;
		winningOrder = order;
	}
	return winner;
}

// An empty custom property's space is its value, not white space.
function trimDeclared(value: string): string {
	return value === CSSValues.EMPTY_CUSTOM_VALUE ? value : value.trim();
}

function resolvePropertyValueRaw(
	declaration: ComputedStyleDeclaration,
	property: string,
): string {
	// A physical property and its flow-relative names are ONE cascade slot
	// (css-logical-1 §2.1). The slot widens to both inline edges and narrows
	// by `direction` only once a block actually declares one of them.
	const names = CSSValues.getSlotCandidates(property);
	const declarationSlots = _(declaration);

	const inline = getInlineDeclarations(declaration);
	const inlineName = getDeclaredSlotName(
		inline,
		names,
		false,
		declarationSlots,
		property,
	);
	const inlineValue = inlineName !== null
		? trimDeclared(inline.declarations[inlineName])
		: "";
	const inlineImportantName = getDeclaredSlotName(
		inline,
		names,
		true,
		declarationSlots,
		property,
	);
	const inlineImportantValue = inlineImportantName !== null
		? trimDeclared(inline.declarations[inlineImportantName])
		: "";

	// 1 & 2. Inline style and stylesheet rules, with an !important tier above
	// the normal cascade. The parsed rules are pre-sorted by specificity and
	// source order, so within each tier the last match wins.
	let ruleValue = "";
	let importantRuleValue = "";
	// `!important` reverses the origin and layer order (css-cascade-5 §6.1,
	// §6.4.4): a UA declaration beats an author one, the EARLIEST layer
	// wins, and unlayered declarations, which win the normal cascade, lose
	// to every layer. The rules arrive UA first and earliest layer first, so
	// the first origin and layer to declare the property keeps it, and
	// later rules only tie it within that same origin and layer.
	let importantOrigin = false;
	let importantLayer = 0;
	let importantInner = false;
	const rules = declarationSlots.cssRules;
	const index = getRuleListIndex(rules);
	let winner = -1;
	for (let position = 0; position < names.length; position++) {
		const name = names[position];
		const at = index.lastNormal.get(name);
		if (
			at !== undefined &&
			at > winner &&
			(names.length === 1 || fillsSlot(declarationSlots, property, name))
		) {
			winner = at;
		}
	}
	if (winner !== -1) {
		const rule = rules[winner];
		ruleValue = rule.block.declarations[
			getDeclaredSlotName(rule.block, names, false, declarationSlots, property)!
		];
	}
	for (let position = 0; position < index.withImportant.length; position++) {
		const at = index.withImportant[position];
		const rule = rules[at];
		const importantName = getDeclaredSlotName(
			rule.block,
			names,
			true,
			declarationSlots,
			property,
		);
		if (importantName === null) {
			continue;
		}
		const inner =
			rule.scope !== undefined &&
			isFromInnerTree(rule, declarationSlots.element.getRootNode());
		if (
			importantRuleValue === "" ||
			((rule.origin === "ua") === importantOrigin &&
				rule.layerRank === importantLayer &&
				inner === importantInner)
		) {
			importantRuleValue = rule.block.declarations[importantName];
			importantOrigin = (rule.origin === "ua");
			importantLayer = rule.layerRank;
			importantInner = inner;
		}
	}

	// An important declaration from a tree the element hosts or is slotted
	// into beats the element's own, inline ones included (css-cascade-5 §6.1).
	const declared =
		(importantInner ? importantRuleValue : "") ||
		inlineImportantValue ||
		importantRuleValue ||
		inlineValue ||
		ruleValue;
	// A CSS-wide keyword on the winning declaration decides the value there:
	// `inherit` takes the parent's whether or not the property inherits,
	// `initial` takes the property's initial value, and the rest send
	// resolution on to the defaults below, as though nothing were declared.
	if (declared === "inherit") {
		return resolveFromParent(declaration, property) ?? "";
	}
	if (declared === "initial") {
		return getInitialValueFor(declarationSlots.element, property);
	}
	if (declared !== "" && !CSSValues.isCSSWideKeyword(declared)) {
		return declared;
	}

	// 3. The UA's own per-element defaults, such as strong's bold, which
	// take precedence over anything inherited.
	const element = declarationSlots.element;
	const isList =
		getNamespace(element) === HTML_NAMESPACE &&
		(getLocalName(element) === "ul" || getLocalName(element) === "ol");

	// A list's marker gutter is sized to its widest marker rather than
	// taken from the static table, so it has to be resolved first.
	if (property === "padding-left" && isList) {
		return `${getListGutterWidth(declarationSlots.element)}ch`;
	}

	// The UA default marker type depends on nesting depth, exactly as a
	// browser's `ul ul { list-style-type: circle }` rules do. Resolving it
	// here rather than inheriting means an author value on an outer list
	// does not leak into a nested one, while an author rule that matches
	// the nested list still wins because step 2 already returned it.
	if (property === "list-style-type" && isList) {
		if (getLocalName(element) === "ol") {
			return "decimal";
		}
		const bullets = ["disc", "circle", "square"];
		const depth = getListNestingDepth(declarationSlots.element);
		return bullets[Math.min(depth, bullets.length - 1)];
	}

	const elementDefaults = getElementDefaults(declarationSlots.element);
	if (elementDefaults && elementDefaults[property]) {
		return elementDefaults[property];
	}

	// 4. What the element inherits: its flat-tree parent's computed value,
	// which already holds whatever the parent inherited in turn. A custom
	// property always inherits; there is no fixed list of names.
	// Inheritance crosses the shadow boundary (host to shadow child) and
	// reaches slotted content through its slot, exactly as in a browser.
	if (
		CSSValues.isInheritedProperty(property) &&
		!CSSValues.isPropagatedProperty(property)
	) {
		const document = getOwnerDocument(declarationSlots.element);
		const parent = document && getDefaultView(document)
			? flatParentElement(declarationSlots.element)
			: null;
		const parentValue = parent ? getComputedValue(parent, property) : "";
		if (parentValue) {
			return parentValue;
		}
	}

	// 5. The property's initial value.
	return getInitialValueFor(declarationSlots.element, property);
}

const NO_CUSTOM_NAMES: string[] = Object.freeze([]) as unknown as string[];

// This element's own custom properties and every ancestor's, since a
// custom property inherits.
function getCustomNames(computed: ComputedStyleDeclaration): string[] {
	const computedSlots = _(computed);
	if (computedSlots.cascade) {
		settleAbove(computedSlots.cascade, computedSlots.element);
	}
	const current = computedSlots.cascade?.currentDeclarations;
	if (current !== undefined && !current.has(computedSlots)) {
		computedSlots._syncResolved();
	}
	if (computedSlots.custom) {
		return computedSlots.custom;
	}
	const names = new Set<string>();
	for (
		let element: Element | null = computedSlots.element;
		element;
		element = flatParentElement(element)
	) {
		const declaration = computedSlots.cascade?.declarationFor(element);
		const slots = _maybe(declaration);
		for (const name of slots ? getDeclaredCustomNames(slots) : []) {
			names.add(name);
		}
	}
	computedSlots.custom = names.size === 0 ? NO_CUSTOM_NAMES : [...names];
	return computedSlots.custom;
}

// A flat declaration set: the matched rules plus what the
// pseudo-element inherits from its originating element. LIVE, for the
// same reason an element's declaration is.
interface PseudoStyleDeclarationSlots extends CSSStyleDeclarationSlots {
	pseudoDeclarations: Record<string, string>;
	resolved: ResolvedValues;
	// Absent on the engine's own reads (the ::selection and ::marker
	// painters), which want the cascade's declarations and never a used
	// value. Their declarations are passed in whole and are not the
	// cascade's to recompute.
	element: Element | null;
	pseudoElement: string;
	cascade: Cascade | null;
	nodeResolved: ResolvedValues;
	boxView: MeasuredDeclaration | null;
	_syncResolved: Step<PseudoStyleDeclaration["_syncResolved"]>;
	_baseValue: Step<PseudoStyleDeclaration["_baseValue"]>;
	_usedValue: Step<PseudoStyleDeclaration["_usedValue"]>;
	_computedValue: Step<PseudoStyleDeclaration["_computedValue"]>;
}

interface PseudoStyleDeclaration {
	readonly [internals]: PseudoStyleDeclarationSlots;
}

class PseudoStyleDeclaration extends CSSStyleProperties {
	constructor(
		declarations: Record<string, string>,
		element?: Element,
		cascade?: Cascade,
		pseudoElement = "",
	) {
		super();
		const slots = _(this);
		slots.resolved = new ResolvedValues();
		slots.nodeResolved = new ResolvedValues();
		slots.boxView = null;
		slots.pseudoDeclarations = declarations;
		slots.element = element ?? null;
		slots.pseudoElement = pseudoElement;
		slots.cascade = cascade ?? null;
		if (cascade) {
			cascade.currentDeclarations.add(slots);
		}
	}

	override get length(): number {
		return CSS_LONGHANDS.length;
	}

	override get cssText(): string {
		return "";
	}

	override set cssText(_text: string) {
		throw readOnlyDeclaration(_(this).element ?? undefined);
	}

	// The style of the NODE a pseudo-element generates: the declarations
	// completed with initial values, so a box is never laid out without a
	// `display`.
	nodeValue(property: string): string {
		const slots = _(this);
		const current = slots.cascade?.currentDeclarations;
		if (current !== undefined && !current.has(slots)) {
			slots._syncResolved();
		}
		let value = slots.nodeResolved.get(property);
		if (value === undefined) {
			value =
				slots._baseValue(property) ||
				CSSValues.getComputedValueEntry(
					property,
					getInitialStyle(null, property),
				);
			slots.nodeResolved.set(property, value);
		}
		const transitional = getPseudoTransitionValue(this, property);
		return transitional ?? value;
	}

	override getPropertyValue(property: string): string {
		const slots = _(this);
		if (slots.cascade) {
			flushCascadeStyle(slots.cascade);
			if (slots.element !== null) {
				settleAbove(slots.cascade, slots.element);
			}
		}
		const computed =
			slots._computedValue(property) ||
			CSSValues.getComputedValueEntry(
				property,
				getInitialStyle(null, property),
			);
		if (slots.cascade && USED_VALUE_PROPERTIES.has(property)) {
			return slots._usedValue(property, computed);
		}
		return computed;
	}

	override setProperty(): void {
		throw readOnlyDeclaration(_(this).element ?? undefined);
	}

	override removeProperty(): string {
		throw readOnlyDeclaration(_(this).element ?? undefined);
	}

	override getPropertyPriority(): string {
		return "";
	}

	override item(index: number): string {
		return CSS_LONGHANDS[index] ?? "";
	}

	_syncResolved(this: Slots<PseudoStyleDeclaration>): void {
		// Before the work, because resolving below reads back through this
		// declaration.
		const slots = this;
		slots.cascade?.currentDeclarations.add(this);
		if (slots.cascade && slots.element && slots.pseudoElement) {
			slots.pseudoDeclarations = pseudoDeclarationsFor(
				slots.cascade,
				slots.element,
				slots.pseudoElement,
			);
			storeTransitionFallback(
				slots.cascade,
				slots.element,
				slots.pseudoElement,
				null,
				slots.resolved,
			);
		}
		slots.resolved = new ResolvedValues();
		slots.nodeResolved = new ResolvedValues();
		if (slots.cascade && slots.element && slots.pseudoElement) {
			processTransitionStyle(
				slots.cascade,
				slots.element,
				slots,
				slots.pseudoElement,
			);
		}
	}

	// The cascade's declarations alone, with no transition overriding them.
	_baseValue(this: Slots<PseudoStyleDeclaration>, property: string): string {
		let value = this.resolved.get(property);
		if (value === undefined) {
			const cuts = substitutionCuts;
			value = resolvePseudoBaseValue(this, property);
			if (cuts === substitutionCuts) {
				this.resolved.set(property, value);
			}
		}
		return value;
	}

	// Measured from the node the composition pass gave the pseudo-element,
	// through the same arithmetic as an element's metrics. A pseudo-element
	// never given a node uses the percentage resolution below, against the
	// box it would be in.
	_usedValue(
		this: Slots<PseudoStyleDeclaration>,
		property: string,
		computed: string,
	): string {
		const slots = this;
		const originating = slots.element;
		const cascade = slots.cascade;
		if (originating && cascade) {
			// Flush before the node lookup. The composition pass that runs
			// under the flush is what creates a pseudo-element's node, so a
			// lookup taken first would report "no box" for a box one render
			// away.
			getUsedRect(cascade, originating);
			const node = pseudoElement<Element>(originating, slots.pseudoElement);
			if (node) {
				return measureUsedValue(
					getBoxView(getOwner(this), node),
					property,
					computed,
				);
			}
		}
		if (!computed.endsWith("%")) {
			return computed;
		}
		const display = getOwner(this).getPropertyValue("display");
		if (display === "none" || display === "contents") {
			return computed;
		}
		// An originating element with `display: contents` generates no box of
		// its own, so its pseudo-elements go in the box its parent makes, the
		// same box its children go in.
		let host: Element | null = slots.element;
		while (host && getComputedValue(host, "display") === "contents") {
			host = flatParentElement(host);
		}
		const box = host && contentBox(slots.cascade!, host);
		if (!box) {
			return computed;
		}
		// Every percentage except the block-axis sizes resolves against the
		// containing block's width, including in the block direction.
		const vertical =
			property === "height" || property === "top" || property === "bottom";
		const basis = vertical ? box.height : box.width;
		return CSSValues.getUsedLength((parseFloat(computed) / 100) * basis);
	}

	// The engine's read. An empty result means no rule reached the
	// pseudo-element, which is what the ::selection and ::marker painters
	// check.
	_computedValue(
		this: Slots<PseudoStyleDeclaration>,
		property: string,
	): string {
		const slots = this;
		const current = slots.cascade?.currentDeclarations;
		if (current !== undefined && !current.has(this)) {
			slots._syncResolved();
		}
		const value = slots._baseValue(property);
		const transitional = getPseudoTransitionValue(getOwner(this), property);
		return transitional ?? value;
	}
}

// The same cascade with the pseudo-element's own node in place of the
// element. One view per node: composition may drop a node and make
// another, and a view naming the old one would measure a rect no layout
// has.
function getBoxView(
	declaration: PseudoStyleDeclaration,
	node: Element,
): MeasuredDeclaration {
	const declarationSlots = _(declaration);
	let view = declarationSlots.boxView;
	if (!view || _(view).element !== node) {
		const measured = {
			getPropertyValue: (property: string): string =>
				declaration.getPropertyValue(property),
		};
		adoptSlots(measured, {
			element: node,
			cascade: declarationSlots.cascade,
			_computedValue: (property: string): string =>
				declaration.nodeValue(property),
		});
		view = measured as MeasuredDeclaration;
		declarationSlots.boxView = view;
	}
	return view;
}

// A declaration of nothing, which CSSOM specifies for a bad pseudo
// argument.
interface EmptyStyleDeclarationSlots extends CSSStyleDeclarationSlots {
	element: Element | null;
}

interface EmptyStyleDeclaration {
	readonly [internals]: EmptyStyleDeclarationSlots;
}

class EmptyStyleDeclaration extends CSSStyleProperties {
	constructor(element?: Element) {
		super();
		_(this).element = element ?? null;
	}

	override get length(): number {
		return 0;
	}

	override get cssText(): string {
		return "";
	}

	override set cssText(_text: string) {
		throw readOnlyDeclaration(_(this).element ?? undefined);
	}

	override getPropertyValue(): string {
		return "";
	}

	override getPropertyPriority(): string {
		return "";
	}

	override setProperty(): void {
		throw readOnlyDeclaration(_(this).element ?? undefined);
	}

	override removeProperty(): string {
		throw readOnlyDeclaration(_(this).element ?? undefined);
	}

	override item(): string {
		return "";
	}
}

for (const property of CSS_PROPERTIES) {
	const camelCase = CSSValues.camelCaseProperty(property);
	for (const name of new Set([property, camelCase])) {
		for (const prototype of [
			ComputedStyleDeclaration.prototype,
			PseudoStyleDeclaration.prototype,
		] as object[]) {
			if (name in prototype) {
				continue;
			}
			Object.defineProperty(prototype, name, {
				get(this: ComputedStyleDeclaration | PseudoStyleDeclaration) {
					return this.getPropertyValue(property);
				},
				configurable: true,
			});
		}
	}
}

interface BorderSides {
	top?: LineStyle["style"];
	right?: LineStyle["style"];
	bottom?: LineStyle["style"];
	left?: LineStyle["style"];
	topLeft?: "round";
	topRight?: "round";
	bottomRight?: "round";
	bottomLeft?: "round";
}

const LINE_KEYWORDS = new Set<string>(LINE_STYLES);

export function resolveBorderSides(element: Element): BorderSides {
	const cells = getCellBorderWidths(element);
	return {
		top: getBorderSide(element, "top", cells),
		right: getBorderSide(element, "right", cells),
		bottom: getBorderSide(element, "bottom", cells),
		left: getBorderSide(element, "left", cells),
		topLeft: getRoundedCorner(element, "top-left"),
		topRight: getRoundedCorner(element, "top-right"),
		bottomRight: getRoundedCorner(element, "bottom-right"),
		bottomLeft: getRoundedCorner(element, "bottom-left"),
	};
}

function getBorderSide(
	element: Element,
	side: "top" | "right" | "bottom" | "left",
	cells: Record<"top" | "right" | "bottom" | "left", number>,
): LineStyle["style"] | undefined {
	const width =
		getComputedValue(element, `border-${side}-width`) ||
		getComputedValue(element, "border-width");
	const style =
		getComputedValue(element, `border-${side}-style`) ||
		getComputedValue(element, "border-style");
	const parsed = CSSValues.parseBorderWidthValue(width);
	const widthValue = typeof parsed === "number" ? parsed : NaN;
	if (isNaN(widthValue) || widthValue <= 0 || !style || style === "none") {
		return undefined;
	}
	if (cells[side] === 0) {
		return undefined;
	}
	// An unknown style keyword draws as solid rather than not at all.
	return LINE_KEYWORDS.has(style) ? (style as LineStyle["style"]) : "solid";
}

// Rounded when the radius is nonzero on BOTH axes, as a browser squares
// off a collapsed ellipse. A cell grid has one size of curve.
function getRoundedCorner(
	element: Element,
	corner: string,
): "round" | undefined {
	const radii = getComputedValue(element, `border-${corner}-radius`)
		.split(CSSValues.WHITESPACE_RUN);
	let any = false;
	for (let index = 0; index < radii.length; index++) {
		const radius = radii[index];
		if (radius === "") {
			continue;
		}
		if (!(parseFloat(radius) > 0)) {
			return undefined;
		}
		any = true;
	}
	return any ? "round" : undefined;
}

// Keyed by the COMPUTED list-style-type, not the parent's tag name. A
// ul can be decimal, an ol disc, either none.
function getListMarker(listItem: Element, listParent: Element): string {
	const listStyleType = getComputedValue(listItem, "list-style-type");

	if (!listStyleType || listStyleType === "none") {
		return "";
	}

	const bullet = CSSValues.getBulletMarker(listStyleType);
	if (bullet) {
		return bullet;
	}

	if (CSSValues.isCounterStyle(listStyleType)) {
		const ordinal = getListNumbering(listParent).ordinals.get(listItem);
		if (ordinal === undefined) {
			return "";
		}
		return `${CSSValues.formatOrdinal(ordinal, listStyleType)}.`;
	}

	return "";
}

const INHERITED_LONGHANDS: ReadonlySet<string> = new Set(
	CSS_PROPERTIES.filter((name) =>
		CSSValues.isInheritedProperty(name) &&
		CSSValues.getLonghands(name) === undefined,
	),
);

// What a value read finds missing from the memo, apart from the lookup,
// which runs for every read: a closure in the lookup would make each call
// allocate a scope for it.
function resolveBaseValue(
	slots: Slots<ComputedStyleDeclaration>,
	property: string,
): string {
	const longhands = CSSValues.getLonghands(property);
	valueDepth++;
	try {
		return longhands
			? CSSValues.resolveShorthand(property, longhands, (longhand) =>
				slots._baseValue(longhand),
			)
			: getAbsolutizedValue(
				getOwner(slots),
				toPhysicalProperty(getOwner(slots), property),
			);
	} finally {
		valueDepth--;
	}
}

function resolvePseudoBaseValue(
	slots: Slots<PseudoStyleDeclaration>,
	property: string,
): string {
	const longhands = CSSValues.getLonghands(property);
	return longhands && slots.pseudoDeclarations[property] === undefined
		? CSSValues.serializeShorthandValue(property, longhands, (longhand) =>
			slots._baseValue(longhand) || CSS_INITIAL_VALUES[longhand] || "")
		: getPseudoComputedValue(slots, property);
}

function getPseudoComputedValue(
	slots: Slots<PseudoStyleDeclaration>,
	property: string,
): string {
	const entry = CSSValues.getComputedEntry(
		property,
		readPseudoDeclared(slots, property) ?? "",
	);
	if (!entry.schemed) {
		return entry.value;
	}
	const element = slots.element;
	const own = readPseudoDeclared(slots, "color-scheme");
	const scheme = own
		? toUsedColorScheme(own, element?.ownerDocument ?? null)
		: element ? getUsedColorScheme(element) : "light";
	const dark = scheme === "dark";
	return CSSValues.getComputedValueEntry(
		property,
		CSSValues.resolveLightDark(entry.value, dark),
	);
}

// A pseudo-element INHERITS from its originating element. Rule
// declarations win, and an inherited property they leave out is read
// from the element when asked, not copied for every restyle. Longhands
// only: a shorthand's value is its longhands'.
function readPseudoDeclared(
	slots: Slots<PseudoStyleDeclaration>,
	property: string,
): string | undefined {
	const declared = slots.pseudoDeclarations[property];
	if (
		declared ||
		slots.cascade === null ||
		slots.element === null ||
		!slots.pseudoElement
	) {
		return declared;
	}
	if (!INHERITED_LONGHANDS.has(property)) {
		return declared;
	}
	return _(slots.cascade.declarationFor(slots.element))
		._computedValue(property) || declared;
}

// One selector of a style rule, compiled with the rule's declarations
// and where the cascade sorts it. A CSSStyleRule whose list holds n
// selectors makes n of these.
interface ParsedCSSRule {

	// Compiled against the namespaces the sheet declared, once, at parse,
	// and read relative to a scoping root, which is what
	// `@scope { > .a { } }` writes. Outside an @scope a selector opening
	// with a combinator selects nothing, and no rule is made for it. A rule
	// is matched through this and never through its text.
	selector: CompiledSelector;

	block: CSSValues.DeclarationBlock;

	// Cascade ORIGIN, the tier above specificity. Every author rule beats
	// every UA rule, which lets `input::placeholder { color }` beat the UA
	// sheet's gray despite that selector's higher specificity.
	origin: "ua" | "author";

	// The tree scope whose stylesheet declared this rule. Undefined for
	// document rules. A rule only ever matches elements of its own tree,
	// which is the cascade's encapsulation boundary in both directions.
	scope?: Node;

	// The document's sheet that holds this rule, itself or through an
	// @import. Document rules that tie in the cascade rank by it.
	documentSheet?: CSSStyleSheet;
	// Where the sheet's rule it came from is among the sheet's.
	order?: number;

	// Dot-joined through every enclosing @layer. Null for a rule in no
	// layer.
	layer: string | null;

	// Layers in declaration order, then every unlayered rule last, which
	// wins the normal cascade. Filled in once the whole order is known.
	layerRank: number;

	// The @scope conditions the rule was declared inside, outermost first.
	// Absent for a rule no @scope encloses, which is in scope everywhere.
	scopes?: readonly CSSValues.ScopeCondition[];
}

// What the cascade reads of a matched rule. A presentational hint has
// these and no selector or layer.
type CascadedRule = Pick<
	ParsedCSSRule,
	"block" | "origin" | "layerRank" | "scope"
>;

function getComplex(rule: ParsedCSSRule): CompiledComplex {
	return rule.selector.list[0];
}

// The pseudo-element the rule styles, as getComputedStyle() names it,
// `::before` or `::part(label)`, any pseudo-element, not only the ones
// this engine gives a box. A rule for `::highlight(x)` still has to be
// visible through getComputedStyle.
function getPseudoElement(rule: ParsedCSSRule): string | undefined {
	const pseudo = getComplex(rule).pseudoElement;
	if (pseudo === null) {
		return undefined;
	}
	return pseudo.argument === null
		? `::${pseudo.name}`
		: `::${pseudo.name}(${pseudo.argument})`;
}

// A pseudo-element of a part, as `input::part(label)::before` is. It
// originates on the part element, inside the host's shadow tree.
function isOfPart(rule: ParsedCSSRule): boolean {
	const complex = getComplex(rule);
	const subject = complex.compounds[complex.compounds.length - 1];
	return subject.pseudoElement?.name === "part";
}

// A rule that selects through `::slotted()` styles the elements assigned
// to a slot in its tree, which live outside it.
function isOfSlotted(rule: ParsedCSSRule): boolean {
	return getComplex(rule).pseudoElement?.name === "slotted";
}

// `:host` reaches outside the tree its stylesheet belongs to. So does
// `::slotted()`, which isOfSlotted finds.
function reachesHost(rule: ParsedCSSRule): boolean {
	return rule.scope !== undefined && getComplex(rule).host;
}

// Every rule is tried against every element, so this check keeps a
// document of divs from running the selector engine over a sheet's worth
// of rules about summaries and legends. Undefined when any element could
// match, and for a subject that selects through a pseudo-element, whose
// names describe another element.
function getSubjectTag(rule: ParsedCSSRule): string | undefined {
	const complex = getComplex(rule);
	const subject = complex.compounds[complex.compounds.length - 1];
	return subject.pseudoElement === null
		? (getRequiredTag(subject) ?? undefined)
		: undefined;
}

// `:where(svg)` requires its name as `svg` does.
function getRequiredTag(compound: CompiledCompound): string | null {
	if (compound.tag !== null) {
		return compound.tag;
	}
	for (let index = 0; index < compound.pseudoClasses.length; index++) {
		const {name, args} = compound.pseudoClasses[index];
		if (
			(name === "is" || name === "where") &&
			args.length === 1 &&
			args[0].compounds.length === 1
		) {
			return getRequiredTag(args[0].compounds[0]);
		}
	}
	return null;
}

function isScopeRootMatch(
	element: Element,
	condition: CSSValues.ScopeCondition,
	outer: Element | null,
): boolean {
	if (condition.roots === null) {
		return element === condition.owner;
	}
	// Relative to the enclosing scope's root, which is what `:scope` refers
	// to.
	return outer
		? condition.rootsInOuter.some((root) => isSelectedBy(element, root, outer))
		: condition.roots.some((root) => isSelectedBy(element, root, element));
}

// Inside the root with no scoping limit between the two. The root is
// always in its own scope.
function isInScope(
	element: Element,
	root: Element,
	condition: CSSValues.ScopeCondition,
): boolean {
	let node: Element | null = element;
	for (; node && node !== root; node = node.parentElement) {
		if (condition.limits.some((limit) => isSelectedBy(node!, limit, root))) {
			return false;
		}
	}
	return node === root;
}

// The cascade types its nodes as the platform's interfaces and the
// matcher as this DOM's own classes. They are the same objects under two
// names, cast here.
function isSelectedBy(
	element: Element,
	selector: CompiledSelector | CompiledCompound,
	scope: Node,
	shadow: Node | null = null,
): boolean {
	const cascade = documentCascades.get(getOwnerDocument(element) as object);
	const options = {
		scope: scope as unknown as DOMNode,
		shadow: shadow as DOMNode | null,
		hasResults: cascade === undefined
			? null
			: (cascade.hasResults ??= new WeakMap()),
		hasAsked: cascade === undefined ? null : cascade.hasAsked,
		siblings: cascade === undefined
			? null
			: (cascade.siblingIndexesForMatching ??= new WeakMap()),
		filteredSiblings: cascade === undefined
			? null
			: (cascade.filteredSiblingsForMatching ??= new WeakMap()),
	};
	const subject = element as unknown as DOMElement;
	return "list" in selector
		? matchesCompiled(subject, selector, options)
		: matchesCompound(subject, selector, options);
}

const NO_RULES: readonly ParsedCSSRule[] = Object.freeze([]);

// The styles are the pseudo-element's, as computePseudoElementStyle
// gives them.
function shouldCreatePseudoElement(
	cascade: Cascade,
	element: Element,
	pseudoType: string,
	styles: Readonly<Record<string, string>>,
): boolean {
	if (pseudoType === "::marker") {
		const computedStyle = cascade.declarationFor(element);
		const display = _(computedStyle)._computedValue("display");
		const listStylePosition =
			_(computedStyle)._computedValue("list-style-position") || "outside";

		if (display === "list-item" && listStylePosition !== "outside") {
			return true;
		}
	}

	const content = styles.content;
	return !!(content && content !== "none" && content !== "normal");
}

// The pseudo-elements this engine gives a node of their own.
const PSEUDO_ELEMENT_NAMES = ["::before", "::after", "::marker"];

// If no pseudo rule names this element's type and it has no
// pseudo-element to reconsider, attaching would find none, at the cost of
// one matches() call per rule. Counters are built when a content value
// first reads them.
function mayHavePseudoElements(cascade: Cascade, element: Element): boolean {
	if (cascade.pseudoElementsPending) {
		return false;
	}
	const tags = getPseudoSubjects(cascade);
	return tags === null ||
		tags.has(toASCIILowercase(getLocalName(element))) ||
		hasAttributeByName(element, "part") ||
		pseudoElementCount(element) > 0 ||
		isListItemBlock(readInlineBlock(element));
}

// The entry point for mutations.
function attachPseudoElementsToElement(
	cascade: Cascade,
	element: Element,
): void {
	if (!mayHavePseudoElements(cascade, element)) {
		return;
	}

	const candidates = getPseudoCandidates(cascade, element);
	for (let index = 0; index < PSEUDO_ELEMENT_NAMES.length; index++) {
		const pseudoType = PSEUDO_ELEMENT_NAMES[index];
		attachPseudoElementToElementForType(
			cascade,
			element,
			pseudoType,
			candidates.get(pseudoType) ?? NO_RULES,
		);
	}
}

// The ::marker alone, which a restyle that leaves ::before and ::after
// as they were still reconsiders, since the marker reads the
// list-style-position its element inherits.
function attachMarkerToElement(cascade: Cascade, element: Element): void {
	if (mayHavePseudoElements(cascade, element)) {
		attachPseudoElementToElementForType(cascade, element, "::marker");
	}
}

const FOCUS_STATES = ["focus", "focus-within", "focus-visible"];
const FOCUS_WITHIN = ["focus-within"];

function isListElement(element: Element): boolean {
	const name = getHTMLLocalName(element);
	return name === "ul" || name === "ol";
}

function isStyleElement(element: Element): boolean {
	return (
		getHTMLLocalName(element) === "style" ||
		(getHTMLLocalName(element) === "link" &&
			getAttributeValue(element, "rel") === "stylesheet")
	);
}

// Whether an <li> is among the element's descendants.
function holdsListItem(element: Element): boolean {
	const root = element as unknown as DOMNode;
	for (
		let next = nextInTree(root, root);
		next !== null;
		next = nextInTree(next, root)
	) {
		if (
			getNodeType(next) === ELEMENT_NODE &&
			getHTMLLocalName(next as unknown as Element) === "li"
		) {
			return true;
		}
	}
	return false;
}

// The list's padding-left is a function of its items' markers and
// their ordinals. Only the NEAREST list is affected.
// TODO(box-tree): the gutter is a layout question answered here in the
// cascade. Computing it during block layout deletes this.
function mutationChangesListItems(mutation: MutationRecord): boolean {
	const target = mutation.target;
	if (
		getNodeType(target) === ELEMENT_NODE && isListElement(target as Element)
	) {
		return true;
	}
	for (const list of [getAddedNodes(mutation), getRemovedNodes(mutation)]) {
		for (const node of list) {
			if (getNodeType(node) !== ELEMENT_NODE) {
				continue;
			}
			if (
				getHTMLLocalName(node as Element) === "li" ||
				holdsListItem(node as Element)
			) {
				return true;
			}
		}
	}
	return false;
}

// What the last full parse found in the rules, for the hot paths to read
// without walking them. A parse replaces it whole.
interface RuleSummary {
	// What each tree's sibling selectors can reach, by the tree whose
	// sheets declared them: the document, or a shadow root. A rule matches
	// only in its own tree (css-scoping-1 §3.3), so `* + *` in a shadow
	// root restyles nothing in the document.
	siblingRuleIndexes: Map<Node, SiblingRuleIndex>;
	uaSiblingRuleIndex: SiblingRuleIndex | undefined;
	// What roots' sheets came to, filed in this summary, until any sheet
	// changes.
	rootRules: {version: number; bySheets: Map<string, RootRules>};

	// The keys whose change can affect an element's DESCENDANTS: those a
	// selector tests left of a combinator (`.editing .view`), and those on
	// rules declaring an inherited property. Collected loosely. A false
	// positive only widens the invalidation.
	reachingClasses: Set<string>;
	// The classes, ids and attributes tested by a rule that declares more
	// than paint. A change to a key none of these name decides nothing
	// layout reads.
	classesBeyondPaint: Set<string>;
	idsBeyondPaint: Set<string>;
	attributesBeyondPaint: Set<string>;
	reachingIds: Set<string>;
	reachingAttributes: Set<string>;
	// For an attribute tested on a compound whose element its keys tell,
	// in place of reachingAttributes: that element, and the subjects the
	// rule can style under it, null when it can style any descendant.
	attributeReaches: Map<string, AttributeReach[]>;

	// Whether any of those keys is a STATE pseudo-class (`:checked ~`),
	// which is driven by attributes not in the sets above. While this is
	// set, a change to any state attribute invalidates widely.
	reachingStates: boolean;
	// The pseudo-classes whose change on one element can restyle its
	// descendants: tested on a compound that is not the subject, or on a
	// rule that sets an inherited property. And those tested before a
	// sibling combinator, which can restyle its later siblings.
	descendantPseudoClasses: Map<string, StateAnchor[]>;
	// For each class a rule tests above its subject, the subjects that
	// rule can style, or null when it can style any descendant: its subject
	// could be anyone, or it sets something they inherit.
	classSubjects: Map<string, StateAnchor[] | null>;
	siblingPseudoClasses: Map<string, StateAnchor[]>;

	// Rule-existence gates, read with the cascade's pseudoRulesByType:
	// whether any rule sets or uses counters, and whether an author rule
	// makes a list item.
	counterRulesExist: boolean;
	listItemRulesExist: boolean;
	// Whether an author rule may set list-style-position to anything but
	// outside, the one position whose marker has no node of its own.
	insideMarkerRulesExist: boolean;
	// Whether an author rule styles a ::marker, whose content can widen
	// the gutter of the list its item is in.
	markerRulesExist: boolean;

	// Whether any rule is scoped, which is what adds proximity to the sort.
	scopedRulesExist: boolean;

	// The keys whose change on an element can give a DESCENDANT's ::before
	// or ::after other content: those a rule that may give content tests
	// anywhere but on its subject's own compound, as `.open .x::before`
	// tests `.open`, each also folded to lowercase for a quirks-mode page.
	// Null when any key can, as a scoped rule's roots are not read here.
	pseudoContentKeys: Set<string> | null;
	// The inherited values such a rule's content may read: the custom
	// properties its var() names, `quotes` for a quote, and `content` for
	// content that inherits. By each, the keys of the rules declaring it,
	// null when those cannot be listed. And by each custom property, the
	// custom properties its own values name.
	pseudoContentInputs: Set<string>;
	inputKeys: Map<string, Set<string> | null>;
	customPropertyReads: Map<string, Set<string>>;

	// What each tree's rules ask of the cascade, by the tree whose sheets
	// declared them, as siblingRuleIndexes keeps it.
	scopeRules: Map<Node, ScopeRules>;
}

function createRuleSummary(): RuleSummary {
	return {
		siblingRuleIndexes: new Map(),
		uaSiblingRuleIndex: undefined,
		rootRules: {version: -1, bySheets: new Map()},
		reachingClasses: new Set(),
		classesBeyondPaint: new Set(),
		idsBeyondPaint: new Set(),
		attributesBeyondPaint: new Set(),
		reachingIds: new Set(),
		reachingAttributes: new Set(),
		attributeReaches: new Map(),
		reachingStates: false,
		descendantPseudoClasses: new Map(),
		classSubjects: new Map(),
		siblingPseudoClasses: new Map(),
		counterRulesExist: false,
		listItemRulesExist: false,
		insideMarkerRulesExist: false,
		markerRulesExist: false,
		scopedRulesExist: false,
		pseudoContentKeys: new Set(),
		pseudoContentInputs: new Set(),
		inputKeys: new Map(),
		customPropertyReads: new Map(),
		scopeRules: new Map(),
	};
}

// The buttons whose used appearance was settled while they held nothing.
const blankAppearances = new WeakSet<Element>();

export class Cascade {
	// Each element's computed declaration, as its slots.
	computedStyleCache: WeakMap<Element, Slots<ComputedStyleDeclaration>>;

	// The matched rule lists shareRuleList last shared, oldest replaced
	// first.
	recentRuleLists: CascadedRule[][];
	nextRecentRuleList: number;

	// The slots of every declaration resolved against the current cascade.
	// Dropping one, or replacing the set, sends it back through
	// _syncResolved on its next read. Weak, so a declaration nobody holds
	// costs nothing.
	currentDeclarations: WeakSet<object>;

	// Nothing else tracks a shadow tree's sheets, so a parse walks these.
	shadowRoots: Set<ShadowRoot>;

	// The root of the shared tables, emptied by a full parse: every key holds
	// rule ids, which a parse renews, so nothing under the old root is reached
	// again.
	sharedRoot: Map<string, ResolvedValues>;
	// The tokens of the values parents pass down, by what those values are,
	// emptied with the root, and when a shadow tree's sheets change, so the
	// tables under them go too.
	passedTokens: Map<string, PassedToken>;
	// The ancestor filter each element's children share, by the element,
	// dropped with every mutation.
	ancestorFilters: WeakMap<Element, Uint32Array>;
	pseudoElementStyleCache: WeakMap<
		Element,
		Map<string, PseudoStyleDeclaration>
	>;

	parsedRules: ParsedCSSRule[];
	// Whether trees' rules were appended after the rest, so the list is in
	// cascade order only within each tree's: see appendScopedRules.
	rulesAppended: boolean;
	// The trees a rule in parsedRules is scoped to.
	scopedTrees: WeakSet<Node>;
	stylesheetsDirty: boolean;
	parsing: boolean;
	// Every rule was read again since the boxes were last built from the
	// root.
	boxesPredateParse: boolean;
	// Sheets edited through the CSSOM since the last layout.
	sheetsEdited: boolean;
	// Rules put among their sheets' others since the last parse, which
	// are read alone.
	appendedRules: CSSRule[];
	// The shadow roots registered or changed since styles were last read,
	// read together at the next read: each read alone merged its rules
	// into every other root's, and a feed adding posts of a hundred
	// components each did that a hundred times.
	rootsPending: Set<ShadowRoot> | null;
	// Whether a batch of records is being handled, and whether the :has()
	// answers were dropped since its changes, so the elements it restyles
	// share what is asked again.
	batching: boolean;
	answersCurrent: boolean;
	unsettled: Map<Element, UnsettledStyle>;
	// What tests trace of matching, or null. Set and read under test alone.
	declare trace: MatchTrace | null;
	// Whether a read is being checked against one from nothing, under
	// test alone.
	declare checkingRead: boolean;
	// How many replacements of styles are under way, under test alone:
	// nothing else writes a style over another.
	declare replacing: number;
	// The places the last match of an element's rules read.
	placesRead: number;
	// Counts the writes to the document, each record carrying the count
	// as of its write, and each style the count as of its making.
	revision: number;
	// The revision of the earliest write among the records being handled,
	// and Infinity outside a batch. A style made at or after it may be of
	// the document as changed, and is no style from before the change.
	changedSince: number;
	// Where each rule of a document sheet is among the sheet's: greater
	// for a later one.
	ruleOrders: WeakMap<CSSRule, number>;
	lastOrder: number;
	// Every element holding a pseudo-element node, so a sheet change
	// reconsiders them without walking the document.
	pseudoHosts: Set<Element>;
	// Whether every element's pseudo-elements wait for the first layout
	// pass to be attached.
	pseudoElementsPending: boolean;
	summary: RuleSummary;

	// Rule-existence gates. Attaching pseudo-elements and initializing
	// counters both build full computed-style declarations per element per
	// mutation. A document with no such rules must not pay that, and this,
	// with the summary's gates, lets the hot paths decide "could any rule
	// apply" with a few matches() calls.
	pseudoRulesByType: Map<string, ParsedCSSRule[]>;
	// The elements whose generated content reads a counter, with the
	// content of each such pseudo-element and the text it came to. A
	// counter one element changes renumbers the content of others, which
	// nothing restyles. A change forgets the counts after it in tree order
	// and notes the elements among them that read a counter it changes in
	// staleCounterUsers, or, past a few such changes, sets countersStale to
	// count everything again for those. Of those, the ones whose text then
	// differs restyle.
	counterUsers: Map<Element, Map<string, CounterRead>>;
	staleCounterUsers: Set<Element>;
	// The names whose counts a recount of everything can change, null for
	// every name.
	staleCounterNames: Set<string> | null;
	countsForgotten: number;
	countersStale: boolean;
	// Each element's counters where its subtree starts and where it ends,
	// the inputs they were counted from, and whether any were counted.
	counterSets: WeakMap<Element, CounterStart>;
	counterEnds: WeakMap<Element, CounterEnd>;
	counterKeys: WeakMap<Element, string>;
	countersCounted: boolean;
	// Elements restyled since the counts were made, whose inputs are
	// compared with their keys before counts are read again.
	uncheckedCounters: Set<Element>;
	// The flat tree's elements the counts walked, kept until a node moves.
	flatTree: FlatElementTree | null;
	// Each list's items and their numbers, dropped when its items, their
	// display or its numbering attributes change.
	listNumberings: WeakMap<Element, ListNumbering>;

	// The document's own sheets as the last parse read them, in order, or
	// null before the first. A style element that joined since is read on
	// the next style computation, which lets a sheet appended right before
	// the first paint apply with no MutationObserver attached.
	documentSheets: CSSStyleSheet[] | null;

	// The transition gate is STICKY. It opens the first time anything
	// declares a transition and never closes, so a document with none pays
	// two checks per style change event. Snapshots live in a WeakMap. Only
	// elements with RUNNING transitions are in the strong map the tick
	// iterates.
	transitionsExist: boolean;
	transitionSnapshots: WeakMap<Element, Map<string, Map<string, string>>>;

	// A dropped declaration's resolved values, kept as the before-change
	// style for a transition declared and retargeted in one style change,
	// the case the snapshot cannot cover. These are the original maps, not
	// copies. The declaration replacing its memo is what makes the old map
	// safe to hold.
	transitionFallback: WeakMap<Element, Map<string, DroppedValues>>;

	// The styles each whole-cascade drop let go of, newest first, which a
	// rebuilt style takes its transitions' before-change values from. An
	// entry goes once its style is rebuilt, and a drop lets go of the drops
	// a finished layout pass has rebuilt the rendered styles of.
	droppedStyles: DroppedStyles[];

	activeTransitions: Map<
		Element,
		Map<string, Map<string, CSSValues.RunningTransition>>
	>;

	// Elements with no running transition on them or above them, until a
	// transition starts or a node moves.
	steadyElements: WeakMap<Element, true>;

	// The timeline instant a frame's reads interpolate against.
	transitionClock: number;
	transitionTimer: ReturnType<typeof setTimeout> | null;
	transitionEvents: QueuedTransitionEvent[];
	transitionFlushQueued: boolean;

	// Fixed for the window's lifetime, so held directly.
	document: Document;
	window: Window;
	layout: Layout;

	flushing: boolean;

	// The used values measured behind the last flush, held here rather
	// than on the declarations so a cascade rebuild drops them all at once.
	usedValues: WeakMap<object, Map<string, string>>;

	// `:has()` answers, which go stale exactly when computed styles do, so
	// they are dropped wherever a computed style is.
	hasResults: HasResults | null;

	// Each parent's element children, with each child's index, for the
	// selectors that count siblings. Kept until the tree changes, as a
	// rule asking an element's index once per element counted through its
	// siblings each time.
	siblingIndexesForMatching: SiblingIndexes | null;
	// And the siblings each `of S` list keeps, which an attribute change can
	// change, so they are dropped with any change.
	filteredSiblingsForMatching: FilteredSiblingIndexes | null;

	// What each anchor answered the :has() compounds last, as a string of
	// 0s and 1s in their order, so a change under an anchor that leaves
	// every answer the same restyles nothing.
	hasAsked: HasResults;

	// Set by the layout engine when geometry changed under the used values.
	usedStale: boolean;

	// What each control is drawn with, by the styles as they stand: its
	// native appearance, a devolved one or its primitive one.
	usedAppearances: WeakMap<Element, UsedAppearance>;
	// The controls being worked out, for which no rule's test of the
	// answer holds yet.
	resolvingAppearances: Set<Element>;
	// What each control restyled since the last layout was drawn with, to
	// compare once the styles have settled, and whether every control was.
	staleAppearances: Map<Element, UsedAppearance>;
	appearancesBefore: WeakMap<Element, UsedAppearance> | null;
	// What each media condition the rules were read under answered, and
	// whether a style ever read the viewport's size.
	mediaResults: Map<string, boolean>;
	viewportRead: boolean;
	noteViewportRead: () => void;

	// Every cascade layer, in the order its name was first declared. A
	// nested layer's path is dot-joined, the name `@layer a.b` writes for
	// itself.
	layerPaths: string[];
	anonymousLayers: number;

	// Where an unlayered rule sorts: after every layer, and so above them.
	unlayeredRank: number;

	// The element types a pseudo rule originates on, uppercased. Null when
	// a rule reaches any type, as a counter rule does through the scope
	// chain.
	pseudoSubjectTags: Set<string> | null | undefined;

	userAgentStyles: UserAgentStyles;

	constructor(
		window: Window,
		layout: Layout,
		userAgentStyles: UserAgentStyles,
	) {
		this.computedStyleCache = new WeakMap<
			Element,
			Slots<ComputedStyleDeclaration>
		>();
		this.currentDeclarations = new WeakSet<object>();
		this.recentRuleLists = [];
		this.nextRecentRuleList = 0;
		this.shadowRoots = new Set<ShadowRoot>();
		this.sharedRoot = new Map();
		this.passedTokens = new Map();
		this.ancestorFilters = new WeakMap();
		this.pseudoElementStyleCache = new WeakMap<
			Element,
			Map<string, PseudoStyleDeclaration>
		>();
		this.parsedRules = [];
		this.scopedTrees = new WeakSet();
		this.stylesheetsDirty = false;
		this.boxesPredateParse = false;
		this.sheetsEdited = false;
		this.appendedRules = [];
		this.rootsPending = null;
		this.batching = false;
		this.answersCurrent = false;
		this.unsettled = new Map();
		if (import.meta.litest) {
			this.trace = createMatchTrace();
			this.checkingRead = false;
			this.replacing = 0;
		}
		this.placesRead = 0;
		this.revision = 0;
		this.changedSince = Infinity;
		this.rulesAppended = false;
		this.ruleOrders = new WeakMap();
		this.lastOrder = 0;
		this.parsing = false;
		this.pseudoHosts = new Set();
		this.pseudoElementsPending = false;
		this.summary = createRuleSummary();
		this.pseudoRulesByType = new Map<string, ParsedCSSRule[]>();
		this.counterUsers = new Map();
		this.staleCounterUsers = new Set();
		this.staleCounterNames = new Set();
		this.countsForgotten = 0;
		this.countersStale = false;
		this.counterSets = new WeakMap();
		this.counterEnds = new WeakMap();
		this.counterKeys = new WeakMap();
		this.countersCounted = false;
		this.uncheckedCounters = new Set();
		this.flatTree = null;
		this.listNumberings = new WeakMap();
		this.hasAsked = new WeakMap();
		this.documentSheets = null;
		this.flushing = false;
		this.usedValues = new WeakMap();
		this.hasResults = null;
		this.siblingIndexesForMatching = null;
		this.filteredSiblingsForMatching = null;
		this.usedStale = true;
		this.usedAppearances = new WeakMap();
		this.resolvingAppearances = new Set();
		this.staleAppearances = new Map();
		this.appearancesBefore = null;
		this.mediaResults = new Map();
		this.viewportRead = false;
		this.noteViewportRead = () => {
			this.viewportRead = true;
		};
		this.layerPaths = [];
		this.anonymousLayers = 0;
		this.unlayeredRank = 0;
		this.transitionsExist = false;
		this.transitionSnapshots = new WeakMap();
		this.transitionFallback = new WeakMap();
		this.droppedStyles = [];
		this.activeTransitions = new Map();
		this.steadyElements = new WeakMap();
		this.transitionClock = 0;
		this.transitionTimer = null;
		this.transitionEvents = [];
		this.transitionFlushQueued = false;
		this.window = window;
		this.layout = layout;
		this.document = window.document;
		this.userAgentStyles = userAgentStyles;
		userAgentStyles.cascades.add(this);

		documentCascades.set(this.document, this);
		installWindowMembers(this);
		parseStylesheets(this);
	}

	registerShadowRoot(root: ShadowRoot): void {
		if (this.shadowRoots.has(root)) {
			return;
		}
		this.shadowRoots.add(root);
		noteShadowHost(this, root.host);
		// Incrementally. Rebuilding every sheet per UA shadow tree upgrade made
		// a document of n UA shadow trees reparse everything n times.
		syncShadowRoot(this, root);
	}

	// A slot took other nodes, which now inherit through it.
	slotsChanged(): void {
		noteFlatTreeChange(this);
	}

	// A root filled with its content after it registered, as a declarative
	// shadow root is, has sheets its registration did not see.
	syncShadowRoot(root: ShadowRoot): void {
		if (this.shadowRoots.has(root)) {
			syncShadowRoot(this, root);
		} else {
			this.registerShadowRoot(root);
		}
	}

	getComputedValue(element: Element, property: string): string {
		return getComputedValue(element, property);
	}

	getBoxModel(element: Element): CSSValues.BoxModel {
		return getBoxModel(element);
	}

	// Focus is not a mutation, and nothing else invalidates. The cached
	// declarations of the two moved elements hold rule sets matched BEFORE
	// the move, so a :focus rule would never apply or stop applying.
	handleFocusChange(...elements: Array<Element | null>): void {
		// The whole flat-tree chain can observe focus (:focus-within,
		// :host(:focus)), so every element on it goes stale together.
		const changed = new Set<Element>();
		let traced: TracedChange[] | null = null;
		for (const element of elements) {
			for (
				let node: Element | null = element; node; node = flatParentElement(node)
			) {
				changed.add(node);
			}
		}
		// Above the elements, only :focus-within changes, but for a shadow
		// host, which matches :focus while its tree holds the focus.
		for (const node of changed) {
			invalidateForState(
				this,
				node,
				elements.includes(node) || getShadowRoot(node) !== null
					? FOCUS_STATES
					: FOCUS_WITHIN,
			);
		}
		if (import.meta.litest) {
			if (this.trace !== null) {
				traced = getTracedStateChanges(this.trace, changed, FOCUS_STATES);
				for (const change of traced) {
					// The focus moved before the cascade heard.
					change.at = Infinity;
					if (
						!elements.includes(change.node as Element) &&
						getShadowRoot(change.node as Element) === null
					) {
						change.reads = new Set([":focus-within"]);
					}
				}
			}
		}
		if (FOCUS_STATES.some((state) => hasStateRules(this, state))) {
			restyleHasStateAnchors(this, changed);
		}
		if (import.meta.litest) {
			if (traced !== null) {
				this.trace!.unchecked.push(...traced);
			}
		}
	}

	// State no attribute or tree records changed: a checkbox was checked, a
	// custom element defined, a popover shown. `states` names the
	// pseudo-classes that read it. A rule can test the state on the element
	// itself, on an ancestor of what it styles, or before a sibling
	// combinator, so the element's subtree and its later siblings restyle.
	// One that tests it inside :has() restyles the anchors it reaches.
	handleStateChange(element: Element, states: readonly string[]): void {
		let traced: TracedChange[] | null = null;
		if (import.meta.litest) {
			if (this.trace !== null) {
				traced = getTracedStateChanges(this.trace, [element], states);
				for (const change of traced) {
					change.at = Infinity;
				}
			}
		}
		invalidateForState(this, element, states);
		if (states.some((state) => hasStateRules(this, state))) {
			restyleHasStateAnchors(this, [element]);
		}
		// No mutation record describes the change, so the frame that decides
		// whether anything needs painting is notified here. The elements
		// restyled name their rows.
		this.layout.invalidateFrame(false);
		if (import.meta.litest) {
			if (traced !== null) {
				this.trace!.unchecked.push(...traced);
			}
		}
	}

	// The same staleness a focus move leaves, scoped to the symmetric
	// difference of the two flat-tree chains. The shared ancestors above the
	// fork were hovered before and are hovered still.
	// `apply` moves the state, after the :has() anchors it can reach have
	// said what they answer before it.
	handleHoverChange(
		previous: Element | null,
		next: Element | null,
		apply: () => void,
	): void {
		chainStateChange(this, previous, next, "hover", apply);
	}

	// The same for the element a mouse button is held down on, which with
	// its ancestors is :active.
	handleActiveChange(
		previous: Element | null,
		next: Element | null,
		apply: () => void,
	): void {
		chainStateChange(this, previous, next, "active", apply);
	}

	handleMutations(mutations: MutationRecord[]): void {
		this.batching = true;
		this.answersCurrent = false;
		try {
			this.changedSince = getEarliestRevision(mutations);
			this.listNumberings = new WeakMap();
			this.flatTree = null;
			this.steadyElements = new WeakMap();
			// Siblings keep their order through an attribute change, which can
			// change only which of them an `of S` list keeps. Nor does one move an
			// element under other ancestors, so only a class or id changes the
			// filters, and only those it is in.
			if (mutations.some((mutation) => mutation.type === "childList")) {
				this.siblingIndexesForMatching = null;
				this.ancestorFilters = new WeakMap();
			} else {
				for (let index = 0; index < mutations.length; index++) {
					const {attributeName, target} = mutations[index];
					if (attributeName === "class" || attributeName === "id") {
						dropFiltersUnder(this, target as Element);
					}
				}
			}
			this.filteredSiblingsForMatching = null;
			// Attaching pseudo-elements below takes candidate rules and then reads
			// styles, which would parse a sheet that left out from under them. A
			// sheet only added is left to restyle what its rules match.
			const sheets = this.documentSheets;
			if (
				sheets !== null &&
				hasStyleTrees(this.document as unknown as DOMDocument) &&
				findAddedSheets(sheets, getDocumentStyleSheets(this.document)) === null
			) {
				parseStylesheetsIfStale(this);
			}
			const batch = createMutationBatch();
			invalidateHasAnchors(this, batch, mutations);
			for (const mutation of mutations) {
				if (mutation.type === "childList") {
					handleChildListMutation(this, batch, mutation);
				} else if (mutation.type === "attributes") {
					handleAttributeMutation(this, batch, mutation);
				} else if (mutation.type === "characterData") {
					const owner = mutation.target.parentElement;
					if (owner !== null && getHTMLLocalName(owner) === "style") {
						noteStyleText(batch, owner);
					}
					if (owner !== null) {
						noteButtonChildren(this, batch, owner);
					}
				}
			}
			for (const button of batch.buttons) {
				if (isBlankButton(button) !== blankAppearances.has(button)) {
					markStale(this, button);
				}
			}
			if (batch.classWalks.size > 0) {
				restyleForClassChanges(this, batch, mutations);
			}
			if (batch.slotMoved) {
				for (const root of batch.rootsChanged) {
					invalidateAssigned(this, root.host as Element);
				}
			}
			for (const root of batch.rootsToSync) {
				syncShadowRoot(this, root);
			}
			syncPendingRoots(this);

			for (const [parent, from] of batch.changedParents) {
				invalidateChildren(
					this,
					parent,
					from,
					batch.changedChildren.get(parent)!,
				);
			}
			// What left the document is let go: elements given a pseudo-element,
			// and shadow roots with their rules. A host connected again registers
			// its root on the way in.
			if (batch.removedElements) {
				for (const element of this.unsettled.keys()) {
					if (!element.isConnected) {
						settle(this, element);
					}
				}
				for (const host of this.pseudoHosts) {
					if (!host.isConnected) {
						this.pseudoHosts.delete(host);
					}
				}
				for (const user of this.counterUsers.keys()) {
					if (!user.isConnected) {
						this.counterUsers.delete(user);
					}
				}
				const gone = new Set<ShadowRoot>();
				for (const root of this.shadowRoots) {
					if (!root.host.isConnected) {
						this.shadowRoots.delete(root);
						gone.add(root);
					}
				}
				forgetShadowRoots(this, gone);
				releaseRemovedNodes(this.document);
			}
			if (batch.sheetTextChanged) {
				this.syncStylesheets();
			} else if (batch.sheetsMoved) {
				parseStylesheetsIfStale(this);
				// A sheet that left or moved was parsed with all the others, here
				// or by a read before the batch, and the boxes are built again as
				// syncStylesheets() builds them. Appended sheets restyle what
				// their rules match.
				const body = this.document.body;
				if (this.boxesPredateParse && body) {
					this.boxesPredateParse = false;
					this.layout.invalidate(body);
				}
			}
			deliveredBatches++;
		} finally {
			this.batching = false;
			this.answersCurrent = false;
			this.changedSince = Infinity;
		}
		if (import.meta.litest) {
			if (this.trace !== null) {
				checkReadersRestyled(this, getTracedChanges(mutations));
			}
		}
	}

	// Public because window.matchMedia uses the SAME evaluator @media
	// does, so a stylesheet and a script can never disagree. A query that
	// does not parse is `not all`, and the rest of its list still counts.
	mediaQueryMatches(mediaText: string): boolean {
		const text = mediaText.trim();
		if (!text) {
			return true;
		}
		const queries = CSSValues.parseMediaQueryList(text);
		if (queries) {
			return queries.some((query) => mediaQueryNodeMatches(this, query));
		}
		return CSSValues.splitMediaQueryList(text).some((piece) => {
			const parsed = CSSValues.parseMediaQueryList(piece);
			return parsed?.length === 1 && mediaQueryNodeMatches(this, parsed[0]);
		});
	}

	// A length in CSS pixels, its relative units as a media query's, as
	// an image's sizes attribute holds them. Null for what is not one.
	mediaLength(value: string): number | null {
		const text = value.trim();
		return text === "0" ? 0 : resolveMediaLength(this, text, false);
	}

	getWhiteSpace(element: Element): string {
		return getWhiteSpace(element);
	}

	// Called from the DOM's own attribute change algorithms, so classList,
	// className and the parser invalidate the same way setAttribute does.
	attributeChanged(element: Element, localName: string): void {
		if (localName === "style" || localName === "class" || localName === "id") {
			invalidateElement(this, element);
		}
	}

	// user-select, with `auto` resolved through the parent per css-ui-4.
	// `text`, `all` and `contain` all behave as plain isSelectable. Nothing
	// implements the shapes `all` and `contain` ask for yet.
	isSelectable(element: Node): boolean {
		let current = element as Element | null;
		while (current) {
			const value = getComputedValue(current, "user-select");
			if (value === "none") {
				return false;
			}
			if (value !== "auto" && value !== "") {
				return true;
			}
			current = flatParentElement(current);
		}
		return true;
	}

	// The internal read path: no pseudo parsing, no being-rendered check, no
	// resolved-value branch. Called thousands of times per frame, so it does
	// the least it can.
	declarationFor(element: Element): ComputedStyleDeclaration {
		return getOwner(computedSlotsFor(this, element));
	}

	/**
	 * One object per resolved style, the same until the element's style
	 * changes. Null for a pseudo-element and while a transition runs.
	 */
	getStyleKey(element: Element): object | null {
		if (getPseudoHost(element) !== null || isTransitioning(this, element)) {
			return null;
		}
		const declarationSlots = computedSlotsFor(this, element);
		if (!this.currentDeclarations.has(declarationSlots)) {
			declarationSlots._syncResolved();
		}
		return declarationSlots.own;
	}

	// A size change can flip a media condition the rules were read under,
	// and a viewport unit a kept style resolved. Before the first layout
	// nothing else has read the size.
	viewportResized(): void {
		if (
			this.layout.built ||
			this.viewportRead ||
			getFullscreenElement(this.document as unknown as DOMDocument) !== null ||
			[...this.mediaResults].some(([text, matched]) =>
				this.mediaQueryMatches(text) !== matched)
		) {
			this.syncStylesheets();
		}
	}

	syncStylesheets(): void {
		// A sheet materializing its rules under the parse in progress
		// notifies once per rule; that parse reads them.
		if (this.parsing) {
			return;
		}
		parseStylesheets(this);

		// Boxes may have been built under the pre-parse styles, such as a
		// subtree a .view{display:none} in the same batch hides. Rebuild from
		// the root. Stylesheet changes are rare.
		const body = this.document.body;
		this.boxesPredateParse = false;
		if (body) {
			this.layout.invalidate(body);
		}
	}

	// A rule inserted or deleted through the CSSOM, often one of many in a
	// row: the sheets parse at the next read, and the boxes are rebuilt
	// once, before the next layout.
	// False where the rule cannot be read alone, and the sheets parse again.
	ruleAdded(sheet: CSSStyleSheet, rule: CSSRule): boolean {
		if (this.parsing) {
			return true;
		}
		if (
			this.stylesheetsDirty ||
			this.documentSheets === null ||
			!this.documentSheets.includes(sheet)
		) {
			return false;
		}
		this.appendedRules.push(rule);
		return true;
	}

	stylesheetEdited(): void {
		if (this.parsing) {
			return;
		}
		this.stylesheetsDirty = true;
		this.sheetsEdited = true;
		dropCache(this);
		this.layout.invalidateFrame();
	}
}

const LIST_NUMBERING_ATTRIBUTES = new Set([
	"start",
	"value",
	"reversed",
	"type",
]);

// What one batch of records has done, for the work that waits until
// the batch ends.
interface MutationBatch {

	// A root's sheets sync once a batch, after its records: each sync
	// restyles the whole tree, and a page that fills its sheets a rule at
	// a time sent a record per rule.
	rootsToSync: Set<ShadowRoot>;

	// Buttons whose children changed, checked once after the batch for
	// whether they now hold something to draw.
	buttons: Set<Element>;

	// A <style> whose text changed holds other rules than the cascade
	// read. One that joined or left a tree is caught up with alone.
	sheetTextChanged: boolean;
	sheetsMoved: boolean;
	removedElements: boolean;

	// Each parent whose children came or went, with the first child a
	// forward sibling test could see differently: the one after the
	// change, null for every child, or undefined for none.
	changedParents: Map<Element, Element | null | undefined>;
	// For each parent, the records of children that came or went, read
	// only when a sibling rule asks.
	changedChildren: Map<Element, MutationRecord[]>;

	// Every record describes the tree as the batch left it, so a subtree
	// invalidated once is not walked again for a later record, as a page
	// setting hundreds of custom properties on <html> one at a time sent
	// a record for each.
	invalidated: Map<Element, boolean>;
	// The subtrees whose walk reconsidered each element's ::before and
	// ::after too, as invalidated keeps them.
	reattached: Map<Element, boolean>;
	// Elements whose class change can restyle what is under them, with
	// whether layout is told, walked once the batch's records are read.
	classWalks: Map<Element, boolean>;
	// The siblings restyled for a change to one before them.
	laterSiblings: Set<Element>;
	earlierSiblings: Set<Element>;
	// Whether a slot came or went, and the shadow trees whose nodes did:
	// what each host holds is assigned again.
	slotMoved: boolean;
	rootsChanged: Set<ShadowRoot>;
}

function createMutationBatch(): MutationBatch {
	return {
		rootsToSync: new Set(),
		buttons: new Set(),
		sheetTextChanged: false,
		sheetsMoved: false,
		removedElements: false,
		changedParents: new Map(),
		changedChildren: new Map(),
		invalidated: new Map(),
		reattached: new Map(),
		classWalks: new Map(),
		laterSiblings: new Set(),
		earlierSiblings: new Set(),
		slotMoved: false,
		rootsChanged: new Set(),
	};
}

// With `reattach` false, the descendants' ::before and ::after are left
// as they were, as invalidateSubtree leaves them.
function invalidateOnce(
	cascade: Cascade,
	batch: MutationBatch,
	element: Element,
	notifyLayout = true,
	reattach = true,
): void {
	if (!isInvalidatedUnder(batch.invalidated, element, notifyLayout)) {
		batch.invalidated.set(element, notifyLayout);
		if (notifyLayout && reattach) {
			batch.reattached.set(element, true);
		}
		invalidateSubtree(cascade, element, notifyLayout, reattach);
	} else if (notifyLayout) {
		reattachUncovered(cascade, batch, element, reattach);
	}
}

// An element restyled with a subtree the batch walked earlier, for a
// change of its own. A walk that left ::before and ::after as they were
// reconsidered them for its own change only, so they are reconsidered
// here for this one: the element's, and with `descendants`, those of the
// elements under it.
function reattachUncovered(
	cascade: Cascade,
	batch: MutationBatch,
	element: Element,
	descendants: boolean,
): void {
	if (isInvalidatedUnder(batch.reattached, element, true)) {
		return;
	}
	if (!descendants) {
		attachPseudoElementsToElement(cascade, element);
		return;
	}
	batch.reattached.set(element, true);
	reattachSubtree(cascade, element);
}

function reattachSubtree(cascade: Cascade, element: Element): void {
	for (
		let node: Element | null = element;
		node !== null;
		node = nextElementUnder(node, element)
	) {
		attachPseudoElementsToElement(cascade, node);
		const root = getShadowRoot(node);
		for (
			let child = root?.firstElementChild ?? null;
			child !== null;
			child = child.nextElementSibling
		) {
			reattachSubtree(cascade, child as Element);
		}
	}
}

// A shadow sheet's sync stays inside its root.
function noteStyleText(batch: MutationBatch, style: Element): void {
	const sheet = getSheet(style);
	// A sheet that read this text since the last batch read it after the
	// change this record is of, and may hold rules inserted since.
	if (
		_(sheet).textReadAfter !== deliveredBatches ||
		_(sheet).text !== (style.textContent ?? "")
	) {
		reparseOwnerText(sheet);
	}
	const root = style.getRootNode();
	if (isShadowRoot(root)) {
		batch.rootsToSync.add(root);
	} else {
		batch.sheetTextChanged = true;
	}
}

// A sheet that joined a tree. Null for one whose tree is not known to
// be a shadow tree. A <style> whose text changed while it was out of
// the document, where no record follows it, is parsed again.
function noteSheetMoved(batch: MutationBatch, style: Element | null): void {
	if (style !== null && getHTMLLocalName(style) === "style") {
		const parsed = _(getSheet(style)).text;
		if (parsed !== null && parsed !== (style.textContent ?? "")) {
			noteStyleText(batch, style);
			return;
		}
	}
	const root = style?.getRootNode();
	if (root !== undefined && isShadowRoot(root)) {
		batch.rootsToSync.add(root);
	} else {
		batch.sheetsMoved = true;
	}
}

// A :has() anchor sits above what changed it, or before it among its
// siblings for :has(+ x) and :has(~ x), and the rule can style the
// anchor's descendants too, and its later siblings when a + or ~ follows
// the :has(). So each such element a :has() could be tested on restyles,
// with everything under it.
function invalidateHasAnchors(
	cascade: Cascade,
	batch: MutationBatch,
	mutations: MutationRecord[],
): void {
	const walk = createHasAnchorWalk(cascade, batch);
	if (walk === null) {
		return;
	}
	// The siblings a walk went back over. A walk from one goes back over
	// all before it, so a later walk that reaches it stops: n children
	// appended one at a time walked n squared siblings.
	const walkedBack = new Set<Element>();
	let named: HasNames | null | undefined;
	for (const mutation of mutations) {
		const start = getNodeType(mutation.target) === ELEMENT_NODE
			? (mutation.target as Element)
			: mutation.target.parentElement;
		if (mutation.type === "attributes") {
			named = named === undefined ? getHasNames(cascade) : named;
			if (named !== null && !changesHasAnswer(mutation, named)) {
				continue;
			}
		}
		// The anchors under the change are not checked one by one, so the
		// answers they last gave are dropped with their styles.
		if (
			walk.reachesAbove &&
			mutation.type === "attributes" &&
			start !== null &&
			!walk.under(start)
		) {
			forgetHasAnswersUnder(cascade, start);
			invalidateOnce(cascade, batch, start);
		}
		if (start !== null) {
			walk.from(start);
		}
		// A child that comes or goes changes what :has(+ x) and :has(~ x)
		// answer on the children before it.
		if (walk.siblings && mutation.type === "childList") {
			let before = mutation.previousSibling;
			while (before !== null && getNodeType(before) !== ELEMENT_NODE) {
				before = before.previousSibling;
			}
			for (
				let element = before as Element | null;
				element !== null && !walkedBack.has(element);
				element = element.previousElementSibling
			) {
				walkedBack.add(element);
				walk.visit(element);
			}
		}
	}
}

// The classes and attributes the compounds holding a :has() name, in
// their arguments and themselves, folded to lowercase.
interface HasNames {
	classes: ReadonlySet<string>;
	attributes: ReadonlySet<string>;
}

// Null when a :has() is where its compound is not kept to ask.
function getHasNames(cascade: Cascade): HasNames | null {
	const classes = new Set<string>();
	const attributes = new Set<string>();
	for (const rules of cascade.summary.scopeRules.values()) {
		if (rules.hasUntestable) {
			return null;
		}
		for (const compound of rules.hasCompounds.keys()) {
			for (const nested of getNestedCompounds(compound)) {
				for (const name of nested.classes) {
					classes.add(toASCIILowercase(name));
				}
				for (const name of nested.attributes) {
					attributes.add(toASCIILowercase(name));
				}
			}
		}
	}
	return {classes, attributes};
}

// Whether an attribute's change could change what a :has() answers. A
// class no :has() names cannot, nor a data-* attribute or a style none
// reads, and no pseudo-class reads those. An anchor asked for the first
// time answers as changed, so a class toggled on a leaf restyled every
// ancestor a :has() could be tested on, and so the page.
function changesHasAnswer(mutation: MutationRecord, named: HasNames): boolean {
	// Folded as the names are: outside HTML an attribute keeps its case.
	const name = toASCIILowercase(mutation.attributeName!);
	if (mutation.attributeNamespace !== null || named.attributes.has(name)) {
		return true;
	}
	if (name !== "class") {
		return name !== "style" && !name.startsWith("data-");
	}
	const before = getValueTokens(mutation.oldValue ?? "");
	const after = getClassTokens(mutation.target as Element);
	for (const token of before) {
		if (!after.has(token) && named.classes.has(toASCIILowercase(token))) {
			return true;
		}
	}
	for (const token of after) {
		if (!before.has(token) && named.classes.has(toASCIILowercase(token))) {
			return true;
		}
	}
	return false;
}

interface HasAnchorWalk {
	reachesAbove: boolean;
	siblings: boolean;
	// Each element a :has() could be tested on is visited once, and
	// restyled when it answers otherwise than before.
	visit(element: Element): void;
	// The anchors a change on `start` can reach: its ancestors, and the
	// earlier siblings :has(+ x) and :has(~ x) are tested on.
	from(start: Element): void;
	// Each anchor under `root`, which an argument reaching above its anchor
	// can answer otherwise for. False, visiting none, when any element can
	// be an anchor, as asking each would match its whole subtree.
	under(root: Element): boolean;
}

function createHasAnchorWalk(
	cascade: Cascade,
	batch: MutationBatch,
): HasAnchorWalk | null {
	if (!someScopeRules(cascade, (rules) => rules.hasAnchors.size > 0)) {
		return null;
	}
	const siblings = someScopeRules(cascade, (rules) => rules.hasSiblings);
	const siblingsDescend = someScopeRules(
		cascade,
		(rules) => rules.hasSiblingsDescend,
	);
	const stylesSiblings = someScopeRules(
		cascade,
		(rules) => rules.hasStylesSiblings,
	);
	const reachesAbove = someScopeRules(
		cascade,
		(rules) => rules.hasReachesAbove,
	);
	const anchors = new Set<Element>();
	const visit = (element: Element, above = false): void => {
		if (anchors.has(element) || !couldAnchorHas(cascade, element, above)) {
			return;
		}
		anchors.add(element);
		if (hasAnswersChanged(cascade, element)) {
			invalidateOnce(cascade, batch, element);
			// What a slot's ::slotted() styles is what it was given.
			if (getHTMLLocalName(element) === "slot") {
				for (const child of flatChildren(element)) {
					if (getNodeType(child as unknown as Node) === ELEMENT_NODE) {
						invalidateOnce(cascade, batch, child as unknown as Element);
					}
				}
			}
			for (
				let later = stylesSiblings ? element.nextElementSibling : null;
				later !== null;
				later = later.nextElementSibling
			) {
				invalidateOnce(cascade, batch, later);
			}
		}
	};
	const from = (start: Element): void => {
		for (
			let ancestor: Element | null = start;
			ancestor;
			ancestor = flatParentElement(ancestor)
		) {
			const earlier = siblings && (siblingsDescend || ancestor === start);
			for (
				let element: Element | null = ancestor;
				element !== null;
				element = earlier ? element.previousElementSibling : null
			) {
				visit(element);
			}
		}
	};
	const under = (root: Element): boolean => {
		const keys = new Set<string>();
		for (const rules of cascade.summary.scopeRules.values()) {
			for (const key of rules.hasAnchorsAbove) {
				keys.add(key);
			}
		}
		if (keys.has("*")) {
			return false;
		}
		const walkTree = (top: Element): void => {
			for (
				let node: Element | null = top;
				node !== null;
				node = nextElementUnder(node, top)
			) {
				if (hasAnchorKey(node, keys)) {
					visit(node, true);
				}
				const shadow = getShadowRoot(node);
				for (
					let child = shadow?.firstElementChild ?? null;
					child !== null;
					child = child.nextElementSibling
				) {
					walkTree(child as Element);
				}
			}
		};
		walkTree(root);
		return true;
	};
	return {reachesAbove, siblings, visit, from, under};
}

// The attributes an element's generated content reads with attr(), by
// element, so a change to one restyles it.
const attributeReaders = new WeakMap<Element, Set<string>>();

// A button whose children change may now hold something to draw, or
// nothing, which decides its appearance and its label. It is checked
// once a batch, however many records touched it.
function noteButtonChildren(
	cascade: Cascade,
	batch: MutationBatch,
	owner: Element,
): void {
	if (
		cascade.usedAppearances.has(owner) && getHTMLLocalName(owner) === "button"
	) {
		batch.buttons.add(owner);
	}
}

// A host's children, which its slots are given: a slot that came, went
// or was renamed changes what each inherits from and which ::slotted()
// rules reach it, and through a child that is a slot, what that one was
// given. What is under each only inherits.
function invalidateAssigned(cascade: Cascade, host: Element): void {
	for (
		let child = host.firstElementChild;
		child !== null;
		child = child.nextElementSibling
	) {
		restyleSlotted(cascade, child);
	}
}

function restyleSlotted(cascade: Cascade, element: Element): void {
	if (getHTMLLocalName(element) === "slot") {
		forEachAssigned(element, (assigned) => {
			markStale(cascade, assigned);
		});
	}
	restyleInherited(cascade, element);
	if (getHTMLLocalName(element) === "slot") {
		forEachAssigned(element, (assigned) => {
			restyleInherited(cascade, assigned);
		});
	}
}

function holdsSlot(node: DOMNode): boolean {
	for (
		let next: DOMNode | null = node;
		next !== null;
		next = nextInTree(next, node)
	) {
		if (
			getNodeType(next) === ELEMENT_NODE &&
			getHTMLLocalName(next as unknown as Element) === "slot"
		) {
			return true;
		}
	}
	return false;
}

function noteSlotsMoved(
	cascade: Cascade,
	batch: MutationBatch,
	mutation: MutationRecord,
): void {
	if (cascade.shadowRoots.size === 0) {
		return;
	}
	const root = mutation.target.getRootNode();
	if (isShadowRoot(root)) {
		batch.rootsChanged.add(root);
	}
	if (batch.slotMoved) {
		return;
	}
	for (const nodes of [getAddedNodes(mutation), getRemovedNodes(mutation)]) {
		for (const node of nodes) {
			if (holdsSlot(node as unknown as DOMNode)) {
				batch.slotMoved = true;
				return;
			}
		}
	}
}

function handleChildListMutation(
	cascade: Cascade,
	batch: MutationBatch,
	mutation: MutationRecord,
): void {
	noteButtonChildren(cascade, batch, mutation.target as Element);
	noteSlotsMoved(cascade, batch, mutation);
	// A <style>'s children ARE its stylesheet text.
	if (getHTMLLocalName(mutation.target as Element) === "style") {
		noteStyleText(batch, mutation.target as Element);
	}
	// A list's gutter is derived from its items' markers, so a
	// change to the ITEMS invalidates the list: a wider marker added
	// later overran the gutter the original items set. A change
	// inside an item's content moves no marker.
	if (mutationChangesListItems(mutation)) {
		invalidateEnclosingList(cascade, mutation);
	}

	for (const node of getAddedNodes(mutation)) {
		if (getNodeType(node) === ELEMENT_NODE) {
			const element = node as Element;
			if (isStyleElement(element)) {
				noteSheetMoved(
					batch,
					getHTMLLocalName(element) === "style" ? element : null,
				);
			} else {
				// A detached tree's pseudo-elements and shadow roots wait
				// for the record that brings it into the document. Its
				// styles still answer getComputedStyle.
				const connected = isConnectedNode(element);
				// Moved, its counters change what follows where it is now.
				if (connected && cascade.countersCounted && !cascade.countersStale) {
					const names = getDeclaredCounters(cascade, element);
					if (names.size > 0) {
						forgetCountsFrom(
							cascade,
							flatParentElement(element),
							element,
							names,
						);
					}
				}
				const elements: Element[] = [];
				// What a shadow tree holds was styled where the host was too,
				// and inherits from it.
				const inShadow = new Set<Element>();
				const collect = (top: DOMNode, shadowed: boolean): void => {
					for (
						let next: DOMNode | null = top;
						next !== null;
						next = nextInTree(next, top)
					) {
						if (getNodeType(next) !== ELEMENT_NODE) {
							continue;
						}
						const each = next as unknown as Element;
						elements.push(each);
						if (shadowed) {
							inShadow.add(each);
						}
						const shadow = getShadowRoot(each);
						for (
							let child = shadow?.firstElementChild ?? null;
							child !== null;
							child = child.nextElementSibling
						) {
							collect(child as unknown as DOMNode, true);
						}
					}
				};
				collect(element as unknown as DOMNode, false);
				for (const each of elements) {
					// A sheet brought in inside what was added, a <style>
					// in an added <head>, is synced as one added alone.
					if (each !== element && !inShadow.has(each) && isStyleElement(each)) {
						noteSheetMoved(batch, each);
					}
					markStale(cascade, each);
					if (connected) {
						attachPseudoElementsToElement(cascade, each);
						registerConnectedShadowRoots(cascade, each);
					}
				}
			}
		}
	}

	for (const node of getRemovedNodes(mutation)) {
		if (getNodeType(node) === ELEMENT_NODE) {
			const element = node as Element;
			if (isStyleElement(element)) {
				batch.sheetsMoved = true;
			}
			batch.removedElements = true;
			if (cascade.countersCounted && !cascade.countersStale) {
				const names = getDeclaredCounters(cascade, element);
				if (names.size > 0) {
					forgetCountsWhereRemoved(cascade, mutation, names);
				}
			}
		}
	}
	// A child that came or went changes what `li + li`,
	// `:first-child` and `:empty` match on the children around it
	// and on the parent, none of which the mutation names. Once
	// per parent per batch: appending n children one at a time
	// is n records against the same parent.
	if (
		getNodeType(mutation.target) === ELEMENT_NODE &&
		getSiblingRuleIndex(cascade, mutation.target as Element)?.reachesSiblings
	) {
		const parent = mutation.target as Element;
		const from = getFirstChildAfterChange(mutation);
		batch.changedParents.set(
			parent,
			batch.changedParents.has(parent)
				? earlierChild(batch.changedParents.get(parent), from)
				: from,
		);
		const records = batch.changedChildren.get(parent);
		if (records === undefined) {
			batch.changedChildren.set(parent, [mutation]);
		} else {
			records.push(mutation);
		}
	}
}

function handleAttributeMutation(
	cascade: Cascade,
	batch: MutationBatch,
	mutation: MutationRecord,
): void {
	const element = mutation.target as Element;
	// A value written over itself changes no style.
	if (
		mutation.oldValue !== null &&
		mutation.oldValue === getAttributeValue(element, mutation.attributeName!)
	) {
		return;
	}
	if (attributeReaders.get(element)?.has(mutation.attributeName!)) {
		markStale(cascade, element);
	}
	if (
		mutation.attributeName === "name" && getHTMLLocalName(element) === "slot"
	) {
		const root = element.getRootNode();
		if (isShadowRoot(root)) {
			invalidateAssigned(cascade, root.host as Element);
		}
	}
	// A <style>'s media is its sheet's, and decides whether its rules
	// apply at all.
	if (
		mutation.attributeName === "media" && getHTMLLocalName(element) === "style"
	) {
		const sheet = getSheet(element);
		parseMediaText(_(sheet).media, getAttributeValue(element, "media") ?? "");
		const root = element.getRootNode();
		if (isShadowRoot(root)) {
			batch.rootsToSync.add(root);
		} else {
			batch.sheetTextChanged = true;
		}
	}
	// A list's numbering reads these, and renumbers markers that
	// belong to other elements than the one changed.
	if (
		LIST_NUMBERING_ATTRIBUTES.has(mutation.attributeName!) &&
		(getLocalName(element) === "ol" || getLocalName(element) === "li")
	) {
		noteRestyledCounters(cascade, element);
		cascade.layout.invalidateFrame();
	}
	// A change to keys whose rules declare only paint properties
	// leaves every box where it was. The styles are dropped so the
	// next read resolves them, and layout is not told.
	// Under a subtree the batch has already restyled and told layout
	// of, there is nothing left to work out.
	const covered = isInvalidatedUnder(batch.invalidated, element, true);
	const notifyLayout =
		covered ||
		!isPaintOnlyChange(
			cascade,
			element,
			mutation.attributeName!,
			mutation.oldValue,
		);
	// Only a change the sheets USE that way reaches descendants.
	// When no rule tests the class outside its own subject and none
	// declares an inherited property, descendant styles are
	// unchanged.
	const subjects = !covered && mutation.attributeName === "class"
		? classChangeSubjects(cascade, element, mutation.oldValue)
		: null;
	if (covered) {
		// Restyled with the subtree it is in.
		reattachUncovered(
			cascade,
			batch,
			element,
			attributeReachesPseudoContent(
				cascade,
				element,
				mutation.attributeName!,
				mutation.oldValue,
			),
		);
	} else if (subjects !== null) {
		markStale(cascade, element, notifyLayout);
		attachPseudoElementsToElement(cascade, element);
		if (subjects.length > 0) {
			// The flat tree, where a box's children are: a host's are
			// its shadow tree's, a form control's included.
			for (const descendant of flatDescendants(element)) {
				const parent = flatParentElement(descendant);
				if (
					subjects.some(
						(anchor) =>
							couldAnchor(descendant, anchor) ||
							// A display change blockifies the changed element's
							// own children, and those of anyone else it anchors.
							(anchor.children === true &&
								parent !== null &&
								(parent === element || couldAnchor(parent, anchor))),
					)
				) {
					if (getDeclaredDisplay(descendant) === "contents") {
						// Its children are the boxes the display is over.
						restyleInherited(cascade, descendant, {notifyLayout, boxes: true});
						continue;
					}
					markStale(cascade, descendant, notifyLayout);
					attachPseudoElementsToElement(cascade, descendant);
				}
			}
		}
	} else if (
		attributeReachesDescendants(
			cascade,
			element,
			mutation.attributeName!,
			mutation.oldValue,
		)
	) {
		if (
			mutation.attributeName === "class" &&
			getOwnerDocument(element)?.compatMode !== "BackCompat"
		) {
			markStale(cascade, element, notifyLayout);
			attachPseudoElementsToElement(cascade, element);
			batch.classWalks.set(
				element,
				(batch.classWalks.get(element) ?? false) || notifyLayout,
			);
		} else if (mutation.attributeName === "style") {
			// No rule selects by what an inline style declares, which reaches
			// below only through what the element passes down.
			restyleInherited(cascade, element, {notifyLayout});
		} else {
			invalidateOnce(
				cascade,
				batch,
				element,
				notifyLayout,
				attributeReachesPseudoContent(
					cascade,
					element,
					mutation.attributeName!,
					mutation.oldValue,
				),
			);
		}
	} else {
		markStale(cascade, element, notifyLayout);
		attachPseudoElementsToElement(cascade, element);
	}
	// Each element restyled names its rows for the frame.
	if (!notifyLayout) {
		cascade.layout.invalidateFrame(false);
	}
	// `.on ~ .light` matches a FOLLOWING sibling whose cached
	// styles know nothing of this change.
	const siblingIndex = getSiblingRuleIndex(cascade, element);
	if (
		changeReachesLaterSiblings(
			cascade,
			siblingIndex,
			element,
			mutation.attributeName!,
			mutation.oldValue,
		)
	) {
		// :nth-last-child(n of S) counts the siblings after its element.
		for (
			let sibling = siblingIndex!.anchorsFromEnd
				? element.previousElementSibling
				: null;
			sibling && !batch.earlierSiblings.has(sibling);
			sibling = sibling.previousElementSibling
		) {
			batch.earlierSiblings.add(sibling);
			invalidateSibling(cascade, sibling);
		}
		// Each walk runs to the last sibling, so one that meets a sibling an
		// earlier walk of the batch reached stops there: a batch that changed
		// every child of a parent walked them n squared times.
		for (
			let sibling = element.nextElementSibling;
			sibling && !batch.laterSiblings.has(sibling);
			sibling = sibling.nextElementSibling
		) {
			batch.laterSiblings.add(sibling);
			invalidateSibling(cascade, sibling);
		}
	}
	invalidateSlotted(cascade, element);
}

// What a slot's ::slotted() rules select changes with the slot.
function invalidateSlotted(cascade: Cascade, element: Element): void {
	if (
		!cascade.pseudoRulesByType.has("::slotted") ||
		getNamespace(element) !== HTML_NAMESPACE ||
		getLocalName(element) !== "slot"
	) {
		return;
	}
	for (const child of flatChildren(element)) {
		if (
			getNodeType(child as unknown as Node) === ELEMENT_NODE &&
			getPseudoHost(child as unknown as Element) === null
		) {
			restyleSlotted(cascade, child as unknown as Element);
		}
	}
}

// A dirty sheet list parses first, so a value read between frames still
// describes the current document.
export function hoverRulesExist(cascade: Cascade): boolean {
	parseStylesheetsIfStale(cascade);
	return someScopeRules(cascade, (rules) => rules.hover);
}

// The slots of the declaration, which the cache holds, so a read of a
// computed value looks nothing up.
function computedSlotsFor(
	cascade: Cascade,
	element: Element,
): Slots<ComputedStyleDeclaration> {
	if (cascade.unsettled.size > 0) {
		settleAbove(cascade, element);
		if (import.meta.litest) {
			for (
				let at: Element | null = element;
				at !== null;
				at = flatParentElement(at)
			) {
				if (cascade.unsettled.has(at)) {
					throw createInvariantError(
						`An unsettled style was read: <${getLocalName(element)}> under <${
							getLocalName(at)
						}>`,
					);
				}
			}
		}
	}
	return cascade.computedStyleCache.get(element) ??
		buildComputedSlots(cascade, element);
}

// The element and those it inherits from are matched again where a
// change left that for the next read, the outermost first, as each
// resolves from the one above it.
function settleAbove(cascade: Cascade, element: Element): void {
	if (cascade.unsettled.size === 0) {
		return;
	}
	let unsettled: Element[] | null = null;
	for (
		let at: Element | null = element; at !== null; at = flatParentElement(at)
	) {
		if (cascade.unsettled.has(at)) {
			(unsettled ??= []).push(at);
		}
	}
	if (unsettled !== null) {
		for (let index = unsettled.length - 1; index >= 0; index--) {
			settle(cascade, unsettled[index]);
		}
	}
}

function settle(cascade: Cascade, element: Element): void {
	const waiting = cascade.unsettled.get(element);
	if (waiting === undefined) {
		return;
	}
	if (import.meta.litest) {
		cascade.replacing++;
	}
	try {
		// One that left is styled again if it comes back.
		if (!element.isConnected) {
			dropStyle(cascade, element, false);
			cascade.unsettled.delete(element);
		} else if (waiting.stale && !waiting.under) {
			dropStyle(cascade, element, false);
		} else {
			restyleInherited(cascade, element, {
				notifyLayout: waiting.notifyLayout,
				soft: true,
				under: waiting.under,
				boxes: waiting.boxes,
				settling: true,
			});
		}
	} finally {
		if (import.meta.litest) {
			cascade.replacing--;
		}
	}
}

// Before what reads styles other than through the elements a style
// inherits from: layout, and a list's numbers. Counts are checked again
// for each element as it restyles.
function settleAll(cascade: Cascade): void {
	for (const element of cascade.unsettled.keys()) {
		settleAbove(cascade, element);
		settle(cascade, element);
	}
}

// Apart from the lookup above, which runs for every value read: the
// closures here would otherwise make each call allocate a scope for them.
function buildComputedSlots(
	cascade: Cascade,
	element: Element,
): Slots<ComputedStyleDeclaration> {
	parseStylesheetsIfStale(cascade);
	// Reading the sheets restyles what their rules reach, which can make
	// this element's style or leave one above it to be matched again.
	settleAbove(cascade, element);
	const made = cascade.computedStyleCache.get(element);
	if (made !== undefined) {
		return made;
	}
	const rules = getCascadeRules(cascade, element);
	const places = cascade.placesRead;
	const fresh = createComputedSlots(cascade, element, rules);
	fresh.placesRead = places;
	installComputedSlots(cascade, element, fresh);
	return fresh;
}

function createComputedSlots(
	cascade: Cascade,
	element: Element,
	rules: CascadedRule[],
): Slots<ComputedStyleDeclaration> {
	return _(
		isInRealm(null)
			? new ComputedStyleDeclaration(element, rules, cascade)
			: runInRealm(null, () =>
				new ComputedStyleDeclaration(element, rules, cascade)),
	);
}

function installComputedSlots(
	cascade: Cascade,
	element: Element,
	fresh: Slots<ComputedStyleDeclaration>,
): void {
	if (import.meta.litest) {
		if (
			cascade.replacing === 0 &&
			(cascade.computedStyleCache.has(element) ||
				cascade.unsettled.has(element))
		) {
			throw createInvariantError(
				`A style was written outside a replacement: <${
					getLocalName(element)
				}>${cascade.unsettled.has(element) ? " unsettled" : ""}`,
			);
		}
	}
	cascade.computedStyleCache.set(element, fresh);
	for (let index = 0; index < cascade.droppedStyles.length; index++) {
		const {styles} = cascade.droppedStyles[index];
		const dropped = styles.get(element);
		if (dropped !== undefined) {
			styles.delete(element);
			if (cascade.transitionsExist) {
				storeTransitionFallback(
					cascade,
					element,
					"",
					dropped.own,
					dropped.resolved,
				);
			}
			break;
		}
	}
	// Building a fresh declaration is the other form of the style change
	// event _syncResolved sees.
	processTransitionStyle(cascade, element, fresh, "");
}

/**
 * The declarations a pseudo-element's own rules set on this element, by
 * property, or null when no rule reaching it declares one. Unlike
 * getComputedValue, this does not fill in the originating element's
 * inherited values.
 */
export function declaredPseudoProperties(
	cascade: Cascade,
	element: Element,
	pseudoElement: string,
): Readonly<Record<string, string>> | null {
	parseStylesheetsIfStale(cascade);
	const declared = computePseudoElementStyle(cascade, element, pseudoElement);
	for (const _name in declared) {
		return declared;
	}
	return null;
}

/** The text a list item's marker draws, or null when it draws none. */
export function getMarkerContent(
	cascade: Cascade,
	hostElement: Element,
): string | null {
	if (!hostElement || getNodeType(hostElement) !== hostElement.ELEMENT_NODE) {
		return null;
	}

	const computedStyle = cascade.declarationFor(hostElement);
	const display = _(computedStyle)._computedValue("display");

	if (display !== "list-item") {
		return null;
	}

	const styles = computePseudoElementStyle(cascade, hostElement, "::marker");
	const content = styles.content;

	if (!content || content === "none" || content === "normal") {
		return getDefaultMarker(hostElement);
	}

	return evaluateContent(cascade, hostElement, "::marker", content);
}

// The document is being torn down.
export function dispose(cascade: Cascade): void {
	cascade.userAgentStyles.cascades.delete(cascade);
	// The last read holds its element, and through the declaration the
	// cascade and its document, past the document's end.
	if (lastRead.slots?.cascade === cascade) {
		clearLastRead();
	}
	cascade.computedStyleCache = new WeakMap();
	cascade.unsettled.clear();
	cascade.droppedStyles = [];
	cascade.hasResults = null;
	cascade.pseudoElementStyleCache = new WeakMap();
	forgetCounters(cascade);
	if (cascade.transitionTimer !== null) {
		clearTimeout(cascade.transitionTimer);
		cascade.transitionTimer = null;
	}
	cascade.activeTransitions.clear();
	cascade.transitionEvents = [];
}

// Null for a box that generated no grid. The resolved value then stays
// the computed track list, as CSSOM says.
function usedGridTracks(
	cascade: Cascade,
	element: Element,
	rows: boolean,
): number[] | null {
	if (!getUsedRect(cascade, element)) {
		return null;
	}
	return cascade.layout.gridTracks(element, rows)
		?.map((size) => pxFromCells(size, rows, element),
		) ?? null;
}

// Re-parse ONE shadow root's sheets in place. Only trees the root's
// rules can reach restyle. A pending full rebuild covers this root.
// An element arriving connected brings its shadow tree, and any nested in
// it, back into the cascade: one it registered on attach is let go when it
// leaves the document.
function registerConnectedShadowRoots(
	cascade: Cascade,
	element: Element,
): void {
	const root = getShadowRoot(element) as ShadowRoot | null;
	if (root === null || !element.isConnected || cascade.shadowRoots.has(root)) {
		return;
	}
	reobserveShadowRoot(root);
	cascade.registerShadowRoot(root);
	for (const child of root.querySelectorAll("*")) {
		registerConnectedShadowRoots(cascade, child);
	}
}

// What one tree's rules ask of the cascade.
interface ScopeRules {

	// The engine reads this to decide whether the terminal must report
	// pointer motion. A sheet that never tests :hover cannot show it, and
	// motion reporting has a per-cell cost.
	hover: boolean;

	// What an element must have for a :has() to be tested on it: an id as
	// "#id", a class as ".class", a local name, or "*" for anything. A
	// change inside an element that has none of them leaves every :has()
	// as it was.
	hasAnchors: Set<string>;

	// Whether a :has() argument starts with + or ~, which an element's
	// earlier siblings can match from, and not only its ancestors. And
	// whether one then steps down, as :has(+ .a .b) does, so the earlier
	// siblings of an ancestor of a change can answer otherwise too.
	hasSiblings: boolean;
	hasSiblingsDescend: boolean;

	// Whether a compound with a :has() is followed by + or ~, so the rule
	// styles the anchor's later siblings and what they hold.
	hasStylesSiblings: boolean;

	// Whether a :has() argument holds a complex selector inside a
	// pseudo-class, as :has(:is(.a .b)) does, which can test elements
	// above the anchor. A change to one of those restyles its subtree.
	hasReachesAbove: boolean;
	// The anchors of those.
	hasAnchorsAbove: Set<string>;

	// The pseudo-classes named anywhere inside a :has() argument. A change
	// to one of those states can restyle an anchor's whole subtree, far
	// from the element whose state changed.
	hasStates: Set<string>;

	// Every compound a :has() is written in, with the key an element needs
	// for the compound to match it and the ancestor bits of the compounds
	// left of it in the rule, and whether one can't be tested on its own.
	hasCompounds: Map<CompiledCompound, HasCompoundGate>;
	hasUntestable: boolean;
	// Counts the compounds added, which an answer kept from before one
	// does not cover.
	hasVersion: number;
}

function getScopeRules(cascade: Cascade, scope: Node | undefined): ScopeRules {
	const key = scope ?? cascade.document;
	let rules = cascade.summary.scopeRules.get(key);
	if (rules === undefined) {
		rules = {
			hover: false,
			hasAnchors: new Set(),
			hasSiblings: false,
			hasSiblingsDescend: false,
			hasStylesSiblings: false,
			hasReachesAbove: false,
			hasAnchorsAbove: new Set(),
			hasStates: new Set(),
			hasCompounds: new Map(),
			hasUntestable: false,
			hasVersion: 0,
		};
		cascade.summary.scopeRules.set(key, rules);
	}
	return rules;
}

function someScopeRules(
	cascade: Cascade,
	test: (rules: ScopeRules) => boolean,
): boolean {
	for (const rules of cascade.summary.scopeRules.values()) {
		if (test(rules)) {
			return true;
		}
	}
	return false;
}

function hasStateRules(cascade: Cascade, state: string): boolean {
	return someScopeRules(cascade, (rules) => rules.hasStates.has(state));
}

function hasPseudoClassNamed(
	compound: CompiledCompound,
	name: string,
): boolean {
	for (const pseudoClass of compound.pseudoClasses) {
		if (pseudoClass.name === name) {
			return true;
		}
	}
	return false;
}

// What the :has()es in a selector ask of the cascade, at any depth. A
// compound holding a pseudo-element or :host, or a second :has(), only
// means something in its tree, and is not tested on its own. A trailing
// pseudo-element is restyled with the subject it belongs to. A selector
// argument's subject is the element the compound around it tests, so a
// :has() there with no name of its own is anchored by that compound's.
function noteHasRules(
	cascade: Cascade,
	rules: ScopeRules,
	complex: CompiledComplex,
	subjectKey = "*",
	outer = true,
): void {
	const after = complex.pseudoElement?.after ?? null;
	const compounds = after === null
		? complex.compounds
		: [...complex.compounds, after];
	for (let index = 0; index < compounds.length; index++) {
		const compound = compounds[index];
		const key = getAnchorKey(compound);
		const anchorKey = key === "*" && index === complex.compounds.length - 1
			? subjectKey
			: key;
		if (hasPseudoClassNamed(compound, "has")) {
			const names = getPseudoClassNames(getNestedCompounds(compound));
			const next = complex.combinators[
				complex.combinators.length === complex.compounds.length
					? index + 1
					: index
			];
			if (isSiblingCombinator(next)) {
				rules.hasStylesSiblings = true;
			}
			rules.hasAnchors.add(anchorKey);
			if (
				compound.pseudoElement !== null ||
				index >= complex.compounds.length ||
				names.some((name) => name.startsWith("host"))
			) {
				rules.hasUntestable = true;
			} else {
				// An anchor with no ancestor the rule names is matched by none of
				// it, whatever the :has() answers. An argument's ancestors are
				// relative to its anchor, so it has none.
				const bits =
					outer &&
						complex.combinators.length === complex.compounds.length - 1
						? getAncestorBits({
							...complex,
							compounds: complex.compounds.slice(0, index + 1),
							combinators: complex.combinators.slice(0, index),
						}) ?? null
						: null;
				const known = rules.hasCompounds.get(compound);
				if (known === undefined) {
					rules.hasCompounds.set(compound, {key: anchorKey, bits});
					rules.hasVersion++;
				} else if (known.key !== anchorKey || known.bits !== bits) {
					rules.hasCompounds.set(compound, {key: "*", bits: null});
				}
			}
		}
		for (const {name, args} of compound.pseudoClasses) {
			for (const argument of args) {
				if (name === "has") {
					if (isSiblingCombinator(argument.combinators[0])) {
						rules.hasSiblings = true;
						if (
							!argument.combinators.every(isSiblingCombinator) ||
							argument.compounds.some(holdsComplexArgument)
						) {
							rules.hasSiblingsDescend = true;
						}
					}
					for (const inner of argument.compounds) {
						if (holdsComplexArgument(inner)) {
							rules.hasReachesAbove = true;
							rules.hasAnchorsAbove.add(anchorKey);
						}
						for (const state of getPseudoClassNames(
							getNestedCompounds(inner),
						)) {
							rules.hasStates.add(state);
						}
					}
				}
				noteHasRules(
					cascade,
					rules,
					argument,
					name === "has" || name.startsWith("host") ? "*" : anchorKey,
					false,
				);
			}
		}
	}
}

// What decides, without running a :has() compound, that it cannot match
// an element: a tag, id or class the element lacks, or one of the
// compounds left of it in the rule no ancestor of the element answers.
interface HasCompoundGate {
	key: string;
	bits: Uint32Array | null;
}

function getAnchorKey(compound: CompiledCompound): string {
	const required = getRequiredKeys(compound);
	return required.ids.length > 0
		? `#${required.ids[0]}`
		: required.classes.length > 0
		? `.${required.classes[0]}`
		: (required.tag ?? "*");
}

function holdsComplexArgument(compound: CompiledCompound): boolean {
	return compound.pseudoClasses.some(({args}) =>
		args.some(
			(argument) =>
				argument.compounds.length > 1 ||
			argument.compounds.some(holdsComplexArgument),
		));
}

// The rules that reach an element: the document's, its own tree's, and
// those of the tree it hosts and the tree it is slotted into. A page of
// components has a set for each, and no other's is asked about it.
function getReachingScopeRules(
	cascade: Cascade,
	element: Element,
): ScopeRules[] {
	const scopeRules = cascade.summary.scopeRules;
	const reaching: ScopeRules[] = [];
	for (
		const tree of [
			cascade.document,
			element.getRootNode(),
			getShadowRoot(element),
			element.parentElement && getShadowRoot(element.parentElement),
		]
	) {
		const rules = tree ? scopeRules.get(tree as Node) : undefined;
		if (rules !== undefined && !reaching.includes(rules)) {
			reaching.push(rules);
		}
	}
	return reaching;
}

// Whether the element has a tag, id or class among the keys.
function hasAnchorKey(element: Element, keys: ReadonlySet<string>): boolean {
	if (keys.has(toASCIILowercase(getLocalName(element)))) {
		return true;
	}
	const id = getAttributeValue(element, "id");
	if (id !== null && keys.has(`#${id}`)) {
		return true;
	}
	for (const name of getClassTokens(element)) {
		if (keys.has(`.${name}`)) {
			return true;
		}
	}
	return false;
}

function couldAnchorHas(
	cascade: Cascade,
	element: Element,
	above = false,
): boolean {
	const tag = toASCIILowercase(getLocalName(element));
	const id = getAttributeValue(element, "id");
	return getReachingScopeRules(cascade, element).some((rules) => {
		const anchors = above ? rules.hasAnchorsAbove : rules.hasAnchors;
		if (anchors.size === 0) {
			return false;
		}
		if (
			anchors.has("*") ||
			anchors.has(tag) ||
			(id !== null && anchors.has(`#${id}`))
		) {
			return true;
		}
		for (const className of element.classList) {
			if (anchors.has(`.${className}`)) {
				return true;
			}
		}
		return false;
	});
}

// Each :has() answer the cascade has given is asked again where the
// document changes, and what the answer styled restyles where it is
// another. These are the answers given, so an anchor never asked styled
// nothing by one: asking every anchor above a change every :has() of the
// page, and restyling for each first answer, was half of a large page's
// load.
function forgetHasAnswers(cascade: Cascade): void {
	cascade.hasAsked = new WeakMap();
	// An answer kept here is given again without being filed there.
	cascade.hasResults = null;
}

// The answers of a subtree that restyles whole, its shadow trees with it.
// The rest of the document keeps its own, which nothing else would file
// again.
function forgetHasAnswersUnder(cascade: Cascade, top: Element): void {
	cascade.hasResults = null;
	for (
		let node: Element | null = top;
		node !== null;
		node = nextElementUnder(node, top)
	) {
		cascade.hasAsked.delete(node as unknown as DOMElement);
		const shadow = getShadowRoot(node);
		for (
			let child = shadow?.firstElementChild ?? null;
			child !== null;
			child = child.nextElementSibling
		) {
			forgetHasAnswersUnder(cascade, child as Element);
		}
	}
}

// Whether the element answers any :has() otherwise than it last did.
function hasAnswersChanged(cascade: Cascade, element: Element): boolean {
	if (getReachingScopeRules(cascade, element).some((rules) =>
		rules.hasUntestable)) {
		return true;
	}
	const asked = cascade.hasAsked.get(element as unknown as DOMElement);
	if (asked === undefined) {
		return false;
	}
	if (import.meta.litest) {
		if (cascade.trace !== null) {
			cascade.trace.asked.set(element, ++cascade.trace.clock);
		}
	}
	let changed = false;
	for (const [inner, answer] of asked) {
		if (inner === HAS_NOT_KEPT) {
			changed = true;
		} else if (
			hasArgumentMatches(inner, element as unknown as DOMElement) !== answer
		) {
			asked.set(inner, !answer);
			changed = true;
		}
	}
	return changed;
}

// In place rather than by a full parse, which renews every rule's id and
// leaves no shared table reusable. The root's rules go, and so does what
// they asked for.
// The roots left the document together, and their rules go in one pass:
// one pass each cost a feed that drops posts of a hundred components
// each the cascade's whole length a hundred times.
function forgetShadowRoots(
	cascade: Cascade,
	roots: ReadonlySet<ShadowRoot>,
): void {
	if (roots.size === 0) {
		return;
	}
	for (const root of roots) {
		cascade.rootsPending?.delete(root);
		cascade.summary.siblingRuleIndexes.delete(root);
		cascade.summary.scopeRules.delete(root);
	}
	dropScopedRules(cascade, roots);
	// The answers given stay: no element outside the tree is styled again
	// to file them.
	cascade.hasResults = null;
}

// The trees' rules, wherever the cascade files them: the pseudo-element
// rules are filed twice.
function dropScopedRules(
	cascade: Cascade,
	roots: ReadonlySet<ShadowRoot>,
): void {
	const keeps = (rule: ParsedCSSRule): boolean =>
		rule.scope === undefined || !roots.has(rule.scope as ShadowRoot);
	cascade.parsedRules = cascade.parsedRules.filter(keeps);
	for (const [type, rules] of cascade.pseudoRulesByType) {
		const kept = rules.filter(keeps);
		if (kept.length === 0) {
			cascade.pseudoRulesByType.delete(type);
		} else if (kept.length !== rules.length) {
			cascade.pseudoRulesByType.set(type, kept);
		}
	}
	// Rebuilt on the next match, which may not come soon after a removal.
	ruleIndexes.delete(cascade);
}

// The root's sheets are read at the next read of a style, as an inserted
// rule is, with every root that changed since.
function syncShadowRoot(cascade: Cascade, root: ShadowRoot): void {
	(cascade.rootsPending ??= new Set()).add(root);
}

// The rules a root's sheets come to, as the first root that held those
// sheets read them, with the summaries of them it filed.
interface RootRules {
	rules: ParsedCSSRule[];
	scopeRules: ScopeRules | undefined;
	siblingIndex: SiblingRuleIndex | undefined;
	scoped: boolean;
}

// A root's sheets. Roots that hold the same sheets, as every instance
// of a component adopting them does, have the same rules and the same
// summaries of them, so the first is parsed and the rest take copies of
// its rules scoped to themselves. A feed of 845 components over 40
// shared sheets parsed every sheet once for each component, and its
// components arrive a few at a time.
function parseRootSheets(cascade: Cascade, root: ShadowRoot): void {
	const sheets = getShadowStyleSheets(root);
	// A root's own <style> is no other root's, so a key holding one would
	// file rules nothing reads.
	const key =
		isUAShadowTree(root) || !sheets.every((sheet) =>
			_(sheet).ownerNode === null && sharesAcrossRoots(sheet))
			? null
			: sheets
				.map((sheet) =>
					`${_(sheet).serial}${sheet.disabled ? "!" : ""}@${sheet.media.mediaText}`,
				).join(" ");
	const {summary} = cascade;
	let kept = summary.rootRules;
	if (kept.version !== sheetVersion) {
		kept = summary.rootRules = {version: sheetVersion, bySheets: new Map()};
	}
	const known = key === null ? undefined : kept.bySheets.get(key);
	if (known === undefined) {
		const start = cascade.parsedRules.length;
		for (const sheet of sheets) {
			parseStyleSheet(cascade, sheet, root);
		}
		if (key !== null) {
			kept.bySheets.set(key, {
				rules: cascade.parsedRules.slice(start)
					.map((rule) => ({...rule, scope: undefined})),
				scopeRules: summary.scopeRules.get(root),
				siblingIndex: summary.siblingRuleIndexes.get(root),
				scoped: cascade.scopedTrees.has(root),
			});
		}
		return;
	}
	if (known.scopeRules !== undefined) {
		summary.scopeRules.set(root, known.scopeRules);
	}
	if (known.siblingIndex !== undefined) {
		summary.siblingRuleIndexes.set(root, known.siblingIndex);
	}
	if (known.scoped) {
		cascade.scopedTrees.add(root);
	}
	for (const rule of known.rules) {
		cascade.parsedRules.push({...rule, scope: root});
	}
}

// Whether a sheet's rules are the same in every root that holds it. An
// unnamed layer is a layer of its own each time it is read.
function sharesAcrossRoots(
	container: CSSStyleSheet | CSSGroupingRule,
): boolean {
	for (const rule of container.cssRules) {
		if (implementsInterface(rule, CSSLayerBlockRule) && !rule.name) {
			return false;
		}
		if (
			implementsInterface(rule, CSSGroupingRule) && !sharesAcrossRoots(rule)
		) {
			return false;
		}
	}
	return true;
}

// The roots a mutation batch gathered, read in one pass.
function syncPendingRoots(cascade: Cascade): void {
	const roots = cascade.rootsPending;
	cascade.rootsPending = null;
	if (roots !== null && roots.size > 0) {
		syncShadowRoots(cascade, roots);
	}
}

// The roots' sheets are read again, and their rules filed among the rest
// in one merge.
function syncShadowRoots(
	cascade: Cascade,
	roots: ReadonlySet<ShadowRoot>,
): void {
	if (cascade.stylesheetsDirty || cascade.documentSheets === null) {
		cascade.stylesheetsDirty = true;
		return;
	}
	// A root's first sheets, as a component adopts them, drop nothing, so
	// what the other rules filled is kept.
	const dropped = new Set<ShadowRoot>();
	for (const root of roots) {
		if (cascade.scopedTrees.delete(root)) {
			dropped.add(root);
		}
		treeTables.delete(root);
		cascade.summary.siblingRuleIndexes.delete(root);
		cascade.summary.scopeRules.delete(root);
	}
	if (dropped.size > 0) {
		dropScopedRules(cascade, dropped);
		// The shared tables' keys hold the ids of the rules dropped above,
		// and tables a token reaches outlive the elements that filled them.
		cascade.passedTokens = new Map();
	}
	const before = cascade.parsedRules.length;
	const read: ShadowRoot[] = [];
	for (const root of roots) {
		const start = cascade.parsedRules.length;
		parseRootSheets(cascade, root);
		if (cascade.parsedRules.length !== start || dropped.has(root)) {
			read.push(root);
		}
	}
	if (cascade.parsedRules.length !== before) {
		if (rankRules(cascade, before)) {
			sortRulesForCascade(cascade);
		} else {
			appendScopedRules(cascade, before);
		}
	}
	// A tree's rules select its own elements, the parts of the trees under
	// them, its host and what its slots were given, and each is given its
	// pseudo-elements as it is restyled. The rest of what the host holds
	// only inherits. A tree inside another read here restyles with it:
	// nested components restyled each level's subtree once per level above
	// it.
	const trees = new Set(read);
	for (const root of read) {
		const host = root.host as Element | null;
		if (host !== null && isUnderTrees(host, trees)) {
			continue;
		}
		if (host !== null) {
			markStale(cascade, host);
		}
		for (const child of root.children) {
			invalidateSubtree(cascade, child, true, true, true);
		}
		// The tree was restyled above, which leaves what inherits through
		// it or beside it: what its slots were given, and the children no
		// slot took.
		if (host !== null) {
			attachPseudoElementsToElement(cascade, host);
			for (const slot of root.querySelectorAll("slot")) {
				forEachAssigned(slot, (assigned) => {
					restyleInherited(cascade, assigned);
				});
			}
			for (
				let child = host.firstElementChild;
				child !== null;
				child = child.nextElementSibling
			) {
				if (flatParentElement(child) === host) {
					restyleInherited(cascade, child as Element);
				}
			}
		}
	}
}

// Whether the element is in one of the trees, or in a tree under one.
function isUnderTrees(
	element: Element,
	trees: ReadonlySet<ShadowRoot>,
): boolean {
	for (
		let root = element.getRootNode();
		isShadowRoot(root);
		root = root.host.getRootNode()
	) {
		if (trees.has(root)) {
			return true;
		}
	}
	return false;
}

// The elements a slot was given, and through one that is a slot itself,
// the elements that one was given.
function forEachAssigned(
	slot: Element,
	visit: (assigned: Element) => void,
): void {
	for (const child of flatChildren(slot)) {
		if (
			getNodeType(child as unknown as Node) !== ELEMENT_NODE ||
			child.parentNode === (slot as unknown as typeof child.parentNode) ||
			flatParentElement(child) !== slot
		) {
			continue;
		}
		const assigned = child as unknown as Element;
		visit(assigned);
		if (getHTMLLocalName(assigned) === "slot") {
			forEachAssigned(assigned, visit);
		}
	}
}

// The rules of trees that had none, from `start` on, stay after the
// rest, in cascade order among themselves, and are filed in the index
// where they are. Merged among the others, each root's few rules moved
// every rule and every filed position after them: a feed whose
// components arrive a few at a time did that hundreds of times. A
// candidate list holding a tree's rules is put in cascade order when it
// is made, which the rules' positions alone no longer give.
function appendScopedRules(cascade: Cascade, start: number): void {
	const rules = cascade.parsedRules;
	const fresh = rules.slice(start).sort(compareRules);
	for (let at = 0; at < fresh.length; at++) {
		rules[start + at] = fresh[at];
	}
	cascade.rulesAppended = true;
	const index = ruleIndexes.get(cascade);
	if (index !== undefined && index.rules === rules && index.length === start) {
		for (let position = start; position < rules.length; position++) {
			index.ancestorBits.push(fileRule(index, position, rules[position]));
		}
		index.length = rules.length;
	}
	filePseudoRules(cascade, fresh, compareRules);
}

// Everything restyles, as it does when a stylesheet changes.
function restyleAll(cascade: Cascade): void {
	dropCache(cascade);
	forgetHasAnswers(cascade);
	const root = cascade.document.documentElement;
	if (root) {
		cascade.layout.invalidate(root);
	} else {
		cascade.layout.invalidateFrame();
	}
}

// A content value's text: its strings, what counter() and counters()
// stand for where the pseudo-element is, and what attr() reads of the
// element (CSS 2 §12.2).
function evaluateContent(
	cascade: Cascade,
	element: Element,
	pseudoType: string,
	content: string,
): string {
	let names: Set<string> | null = null;
	const text = CSSValues.unquoteContent(content, (name, args) => {
		if (name === "attr") {
			const attribute = toASCIILowercase(args.trim());
			let read = attributeReaders.get(element);
			if (read === undefined) {
				attributeReaders.set(element, (read = new Set()));
			}
			read.add(attribute);
			return getAttributeValue(element, attribute) ?? "";
		}
		if (name !== "counter" && name !== "counters") {
			return null;
		}
		const [counterName, ...rest] = splitArguments(args);
		(names ??= new Set()).add(counterName);
		const counters = getCounters(cascade, element, pseudoType);
		const values = counters
			.filter((counter) => counter.name === counterName)
			.map((counter) => counter.value);
		if (values.length === 0) {
			values.push(0);
		}
		if (name === "counter") {
			return CSSValues.formatCounterValue(values.at(-1)!, rest[0] || "decimal");
		}
		const separator = CSSValues.unquoteContent(rest[0] ?? "\"\"");
		return values
			.map((value) => CSSValues.formatCounterValue(value, rest[1] || "decimal"))
			.join(separator);
	});
	if (names !== null) {
		let read = cascade.counterUsers.get(element);
		if (read === undefined) {
			cascade.counterUsers.set(element, (read = new Map()));
		}
		read.set(pseudoType, {content, text, names});
	}
	return text;
}

interface CounterRead {
	content: string;
	text: string;
	names: ReadonlySet<string>;
}

// Whether the element's generated content reads a counter of `names`,
// null standing for every name.
function readsCounterNames(
	cascade: Cascade,
	element: Element,
	names: ReadonlySet<string> | null,
): boolean {
	const read = cascade.counterUsers.get(element);
	if (read === undefined) {
		return false;
	}
	if (names === null) {
		return true;
	}
	for (const each of read.values()) {
		for (const name of each.names) {
			if (names.has(name)) {
				return true;
			}
		}
	}
	return false;
}

// The counter names a key resets, steps or sets, added to `names`.
function addCounterKeyNames(key: string | null, names: Set<string>): void {
	if (key === null) {
		return;
	}
	for (const [, pairs] of key.matchAll(/(?:reset|increment|set):([^;|]*)/g)) {
		const tokens = pairs.split(" ");
		for (let index = 0; index + 1 < tokens.length; index += 2) {
			names.add(tokens[index]);
		}
	}
}

function isHiddenKey(key: string | null): boolean {
	return key === "hidden" || key?.startsWith("hidden|") === true;
}

function noteStaleCounterNames(
	cascade: Cascade,
	names: ReadonlySet<string> | null,
): void {
	cascade.countersStale = true;
	if (names === null) {
		cascade.staleCounterNames = null;
	} else if (cascade.staleCounterNames !== null) {
		for (const name of names) {
			cascade.staleCounterNames.add(name);
		}
	}
}

// Commas outside a string part a function's arguments.
function splitArguments(args: string): string[] {
	const parts: string[] = [];
	let current = "";
	let quote: string | null = null;
	for (let index = 0; index < args.length; index++) {
		const char = args[index];
		if (quote !== null) {
			current += char;
			if (char === "\\") {
				current += args[++index] ?? "";
			} else if (char === quote) {
				quote = null;
			}
		} else if (char === "\"" || char === "'") {
			quote = char;
			current += char;
		} else if (char === ",") {
			parts.push(current.trim());
			current = "";
		} else {
			current += char;
		}
	}
	parts.push(current.trim());
	return parts;
}

function flatDescendants(element: Element): Element[] {
	return addFlatDescendants(element, []);
}

function addFlatDescendants(element: Element, found: Element[]): Element[] {
	for (const child of flatChildren(element)) {
		if (getNodeType(child) === ELEMENT_NODE) {
			found.push(child as Element);
			addFlatDescendants(child as Element, found);
		}
	}
	return found;
}

// The descendants a change to these states on the element can restyle:
// none, as an empty list, those the subjects name, or any, as null.
function getStateSubjects(
	cascade: Cascade,
	element: Element,
	states: readonly string[],
): {subjects: StateAnchor[]; passes: boolean} | null {
	parseStylesheetsIfStale(cascade);
	const subjects: StateAnchor[] = [];
	let passes = false;
	for (const state of states) {
		for (const anchor of cascade.summary.descendantPseudoClasses.get(state) ??
			[]) {
			if (
				couldAnchor(element, anchor) &&
				(anchor.ancestorBits === undefined ||
					hasAncestorBits(
						getAncestorFilter(cascade, element),
						anchor.ancestorBits,
					))
			) {
				if (anchor.passes) {
					passes = true;
				} else if (anchor.reach == null) {
					return null;
				} else {
					subjects.push(anchor.reach);
				}
			}
		}
	}
	return {subjects, passes};
}

// Each element under `root`, its shadow trees' included, that a subject
// names, or that is a child of one whose display blockifies it.
function restyleSubjectsUnder(
	cascade: Cascade,
	root: Element,
	subjects: readonly StateAnchor[],
): void {
	// The subjects that pass down what their rule sets, walked once every
	// subject under the root has been restyled for itself.
	const passing: Element[] = [];
	const visit = (top: Element, self: boolean): void => {
		for (
			let node: Element | null = top;
			node !== null;
			node = nextElementUnder(node, top)
		) {
			if (node !== root || !self) {
				const parent = flatParentElement(node);
				const named = subjects.filter(
					(subject) =>
						couldAnchor(node!, subject) ||
					(subject.children === true &&
						parent !== null &&
						(parent === root || couldAnchor(parent, subject))),
				);
				if (named.some((subject) =>
					subject.subtree === true && subject.selects === true)) {
					invalidateSubtree(cascade, node);
					node = lastElementUnder(node);
					continue;
				}
				if (named.some((subject) => subject.subtree === true)) {
					passing.push(node);
				} else if (named.length > 0) {
					markStale(cascade, node);
					attachPseudoElementsToElement(cascade, node);
				}
			}
			const shadow = getShadowRoot(node);
			for (
				let child = shadow?.firstElementChild ?? null;
				child !== null;
				child = child.nextElementSibling
			) {
				visit(child as Element, false);
			}
		}
	};
	visit(root, true);
	for (const node of passing) {
		restyleInherited(cascade, node);
	}
}

// The keys a later sibling needs to be styled through a state the element
// changed, each a sibling combinator's next compound's, or null for any
// sibling, or an empty list for none.
function getSiblingTargets(
	cascade: Cascade,
	element: Element,
	states: readonly string[],
): RequiredKeys[] | null {
	parseStylesheetsIfStale(cascade);
	const targets: RequiredKeys[] = [];
	for (const state of states) {
		for (const anchor of cascade.summary.siblingPseudoClasses.get(state) ??
			[]) {
			if (couldAnchor(element, anchor)) {
				if (anchor.siblingTarget === undefined) {
					return null;
				}
				targets.push(anchor.siblingTarget);
			}
		}
	}
	return targets;
}

function pseudoDeclarationsFor(
	cascade: Cascade,
	element: Element,
	pseudoElement: string,
): Record<string, string> {
	const declarations: Record<string, string> = {
		...computePseudoElementStyle(cascade, element, pseudoElement),
	};
	const hostStyleSlots = _(cascade.declarationFor(element));
	// A pseudo-element of a flex or grid container is one of its items,
	// and an item's display isBlockified, including the initial `inline`.
	if (ITEM_DISPLAYS.has(hostStyleSlots._computedValue("display"))) {
		declarations.display = CSSValues.getBlockifiedDisplay(
			declarations.display || getInitialStyle(null, "display"),
		);
	}
	return declarations;
}

const RECENT_RULE_LISTS = 16;

// Siblings and cousins mostly match alike, a list's items or a table's
// cells, so a finished list is checked against the last few the cascade
// shared and held once. What is shared is frozen. A list holding a shadow
// tree's rule keeps its own, since the cascade outlives the tree.
function isSameRuleList(
	recent: readonly CascadedRule[],
	rules: readonly CascadedRule[],
): boolean {
	if (recent.length !== rules.length) {
		return false;
	}
	for (let index = 0; index < rules.length; index++) {
		if (recent[index] !== rules[index]) {
			return false;
		}
	}
	return true;
}

function shareRuleList(
	cascade: Cascade,
	rules: CascadedRule[],
): CascadedRule[] {
	const recents = cascade.recentRuleLists;
	for (let index = 0; index < recents.length; index++) {
		if (isSameRuleList(recents[index], rules)) {
			return recents[index];
		}
	}
	for (let index = 0; index < rules.length; index++) {
		if (rules[index].scope !== undefined) {
			return rules;
		}
	}
	const shared = Object.freeze(rules.slice()) as CascadedRule[];
	cascade.recentRuleLists[cascade.nextRecentRuleList] = shared;
	cascade.nextRecentRuleList =
		(cascade.nextRecentRuleList + 1) % RECENT_RULE_LISTS;
	return shared;
}

function getCascadeRules(cascade: Cascade, element: Element): CascadedRule[] {
	parseStylesheetsIfStale(cascade);
	let outerReads: unknown[] | null = null;
	if (import.meta.litest) {
		if (cascade.trace !== null) {
			outerReads = beginMatchReads((cascade.trace.reads = []));
		}
	}
	const outerPlaces = takePlacesRead();
	const rules = getMatchingRules(cascade, element);
	cascade.placesRead = takePlacesRead();
	addPlacesRead(outerPlaces);
	if (import.meta.litest) {
		if (cascade.trace !== null) {
			const reads = cascade.trace.reads!;
			cascade.trace.reads = outerReads;
			endMatchReads(outerReads);
			fileMatchReads(cascade.trace, element, reads);
			checkReadsNamed(cascade.trace, element, reads, cascade.placesRead);
			if (cascade.trace.candidates !== null) {
				cascade.trace.labels.set(
					element,
					getCandidateReads(cascade.trace.candidates, cascade.trace.readSets),
				);
			}
		}
	}
	const hints = getHintRule(element);
	if (hints === null) {
		return shareRuleList(cascade, rules);
	}
	// Author level, zero specificity, ahead of the author rules and layers
	// of the element's own tree (HTML §15.1).
	const root = element.getRootNode() as unknown as Node;
	let at = 0;
	while (
		at < rules.length &&
		(rules[at].origin === "ua" || isFromInnerTree(rules[at], root))
	) {
		at++;
	}
	return shareRuleList(cascade, [
		...rules.slice(0, at),
		hints,
		...rules.slice(at),
	]);
}

// A state changed on the element. The element restyles. Its subtree and
// its shadow tree do when a rule tests the state above what it styles,
// as :hover .x or :host(:focus) do, or sets something they inherit.
// Its later siblings do when a rule tests it before + or ~.
function invalidateForState(
	cascade: Cascade,
	element: Element,
	states: readonly string[],
): void {
	const reach = getStateSubjects(cascade, element, states);
	const subjects = reach === null ? null : reach.subjects;
	if (reach !== null && reach.passes) {
		// The subjects first, as each matches other rules than its style
		// holds.
		if (reach.subjects.length > 0) {
			restyleSubjectsUnder(cascade, element, reach.subjects);
		}
		restyleInherited(cascade, element);
	} else if (subjects !== null && subjects.length > 0) {
		markStale(cascade, element);
		attachPseudoElementsToElement(cascade, element);
		restyleSubjectsUnder(cascade, element, subjects);
	} else if (subjects === null) {
		invalidateSubtree(cascade, element);
		const shadowRoot = getShadowRoot(element);
		if (shadowRoot) {
			for (const descendant of shadowRoot.querySelectorAll("*")) {
				markStale(cascade, descendant);
			}
		}
	} else {
		markStale(cascade, element);
		attachPseudoElementsToElement(cascade, element);
	}
	const targets = getSiblingTargets(cascade, element, states);
	if (targets === null || targets.length > 0) {
		invalidateLaterSiblings(cascade, element, targets);
	}
	invalidateSlotted(cascade, element);
}

// Every author-facing style read goes through this flush, so a value
// read right after a DOM change describes it. It settles style only: a
// value that is measured lays out first through getUsedRect. The
// engine's own reads never flush. Not re-entrant: layout and paint
// resolve styles as they run, and asking for the flush from inside it
// would compute it inside itself.
function flushCascadeStyle(cascade: Cascade): void {
	if (cascade.flushing) {
		return;
	}
	cascade.flushing = true;
	try {
		if (flushStyle(cascade.document)) {
			cascade.usedValues = new WeakMap();
		}
	} finally {
		cascade.flushing = false;
	}
}

/**
 * Checks each frame's styles against styles resolved from nothing, for
 * tests: every value an element's cached style has served must be what
 * the cascade resolves with every cache dropped. A value served
 * otherwise throws, naming it.
 */
export function checkStylesFromScratch(cascade: Cascade): void {
	// As layout does before it reads a style.
	if (cascade.appendedRules.length > 0 || cascade.rootsPending !== null) {
		parseStylesheetsIfStale(cascade);
	}
	if (import.meta.litest) {
		if (cascade.trace !== null && cascade.trace.unchecked.length > 0) {
			checkReadersRestyled(cascade, []);
		}
	}
	settleAll(cascade);
	// What layout reads: a control whose appearance changed restyles its
	// parts as layout begins.
	settleAppearances(cascade);
	const elements: Element[] =
		[...cascade.document.querySelectorAll("*")] as Element[];
	for (const root of cascade.shadowRoots) {
		elements.push(...root.querySelectorAll("*") as unknown as Element[]);
	}
	const before = new Map<Element, Map<string, string>>();
	for (const element of elements) {
		const slots = cascade.computedStyleCache.get(element);
		// A transition's values move with time, and resolving again would
		// restart it.
		if (slots === undefined || cascade.activeTransitions.has(element)) {
			continue;
		}
		const values = new Map<string, string>();
		for (const property of getAllResolved(slots)) {
			values.set(property, getComputedValue(element, property));
		}
		before.set(element, values);
	}
	const differences: string[] = [];
	styleFromNothing(cascade, () => {
		for (const [element, values] of before) {
			for (const [property, value] of values) {
				const now = getComputedValue(element, property);
				if (now !== value) {
					differences.push(
						`${element.localName}${element.id ? `#${element.id}` : ""} ` +
							`${property} ${JSON.stringify(value)}, from nothing ${
								JSON.stringify(now)
							}`,
					);
				}
			}
		}
	});
	if (differences.length > 0) {
		throw createInvariantError(
			`A style differs from one from nothing at ${
				differences.slice(0, 8).join("; ")
			}`,
		);
	}
}

// Runs `read` with every cache of styles empty, and puts the caches back
// after, so a check observes and changes nothing a page could see.
function styleFromNothing(cascade: Cascade, read: () => void): void {
	const kept = {
		currentDeclarations: cascade.currentDeclarations,
		usedValues: cascade.usedValues,
		computedStyleCache: cascade.computedStyleCache,
		droppedStyles: cascade.droppedStyles,
		unsettled: cascade.unsettled,
		hasResults: cascade.hasResults,
		hasAsked: cascade.hasAsked,
		pseudoElementStyleCache: cascade.pseudoElementStyleCache,
		listNumberings: cascade.listNumberings,
		counterSets: cascade.counterSets,
		counterEnds: cascade.counterEnds,
		counterKeys: cascade.counterKeys,
		countersCounted: cascade.countersCounted,
		countersStale: cascade.countersStale,
		staleCounterNames: cascade.staleCounterNames,
		uncheckedCounters: cascade.uncheckedCounters,
		sharedRoot: cascade.sharedRoot,
		passedTokens: cascade.passedTokens,
		usedAppearances: cascade.usedAppearances,
		appearancesBefore: cascade.appearancesBefore,
	};
	// Emptied by the drop, where the others are replaced.
	cascade.unsettled = new Map();
	dropCache(cascade);
	cascade.droppedStyles = [];
	cascade.sharedRoot = new Map();
	cascade.passedTokens = new Map();
	// The answers this styling is given are not ones the page's was.
	cascade.hasAsked = new WeakMap();
	clearLastRead();
	try {
		read();
	} finally {
		Object.assign(cascade, kept);
		clearLastRead();
	}
}

// A style read by the page is what styling from nothing comes to then,
// whatever was written and read before it. The frame's check sees only
// the styles standing at a frame, and only as of the frame's time.
function checkReadFromScratch(
	cascade: Cascade,
	element: Element,
	property: string,
	value: string,
): void {
	if (
		cascade.checkingRead ||
		cascade.batching ||
		cascade.layout.inPass ||
		cascade.appendedRules.length > 0 ||
		cascade.rootsPending !== null ||
		getPseudoHost(element) !== null ||
		!element.isConnected ||
		isTransitioning(cascade, element)
	) {
		return;
	}
	cascade.checkingRead = true;
	let now = value;
	try {
		styleFromNothing(cascade, () => {
			now = getComputedValue(element, property);
		});
	} finally {
		cascade.checkingRead = false;
	}
	if (now !== value) {
		throw createInvariantError(
			`A style read differs from one from nothing at ${
				element.localName
			}${element.id ? `#${element.id}` : ""} ${property} ${
				JSON.stringify(value)
			}, from nothing ${JSON.stringify(now)}`,
		);
	}
}

interface DroppedStyles {
	styles: WeakMap<Element, Slots<ComputedStyleDeclaration>>;
	pseudoStyles: WeakMap<Element, Map<string, PseudoStyleDeclaration>>;
	// The layout pass the drop came in, or the one running then.
	pass: number;
}

function dropCache(cascade: Cascade): void {
	// Every computed style ever handed out re-resolves on its next read.
	cascade.appearancesBefore ??= cascade.usedAppearances;
	cascade.usedAppearances = new WeakMap();
	cascade.siblingIndexesForMatching = null;
	cascade.filteredSiblingsForMatching = null;
	cascade.currentDeclarations = new WeakSet<object>();
	cascade.usedValues = new WeakMap();
	const {layout} = cascade;
	cascade.droppedStyles = [
		{
			styles: cascade.computedStyleCache,
			pseudoStyles: cascade.pseudoElementStyleCache,
			pass: layout.pass,
		},
		...cascade.droppedStyles.filter(({pass}) =>
			pass === layout.pass || (layout.inPass && pass === layout.pass - 1),
		),
	];
	cascade.computedStyleCache = new WeakMap();
	cascade.unsettled.clear();
	cascade.hasResults = null;
	cascade.pseudoElementStyleCache = new WeakMap();
	cascade.listNumberings = new WeakMap();
	forgetCounters(cascade);
}

// The box a child's or a pseudo-element's percentage resolves against,
// measured behind the same flush a rect read takes.
function contentBox(cascade: Cascade, element: Element): DOMRect | null {
	if (!getUsedRect(cascade, element)) {
		return null;
	}
	return toPxRect(cascade.layout.contentRect(element), element);
}

// The descendants a class change can restyle, as the subjects of the
// rules that test the classes that came or went, or null when the change
// needs the general answer: any descendant, or an old value unknown.
function classChangeSubjects(
	cascade: Cascade,
	element: Element,
	oldValue: string | null,
): StateAnchor[] | null {
	if (oldValue === null || cascade.summary.reachingAttributes.has("class")) {
		return null;
	}
	const anchors: StateAnchor[] = [];
	for (const reach of cascade.summary.attributeReaches.get("class") ?? []) {
		if (couldAnchor(element, reach.anchor)) {
			if (reach.subjects === null) {
				return null;
			}
			anchors.push(reach.subjects);
		}
	}
	const before = getValueTokens(oldValue);
	const after = getClassTokens(element);
	for (const token of after) {
		if (!before.has(token) && !addClassSubjects(cascade, token, anchors)) {
			return null;
		}
	}
	for (const token of before) {
		if (!after.has(token) && !addClassSubjects(cascade, token, anchors)) {
			return null;
		}
	}
	return anchors;
}

// Whether the subjects of a class that came or went can be listed.
function addClassSubjects(
	cascade: Cascade,
	token: string,
	anchors: StateAnchor[],
): boolean {
	const subjects = cascade.summary.classSubjects.get(token);
	if (subjects === null) {
		return false;
	}
	if (subjects !== undefined) {
		for (let index = 0; index < subjects.length; index++) {
			anchors.push(subjects[index]);
		}
	}
	return true;
}

// A state that follows one element and its flat-tree ancestors, :hover or
// :active, moved from one chain to another. Only the elements on one
// chain and not the other changed.
function chainStateChange(
	cascade: Cascade,
	previous: Element | null,
	next: Element | null,
	state: string,
	apply: () => void,
): void {
	const getChain = (element: Element | null): Set<Element> => {
		const chain = new Set<Element>();
		for (
			let node: Element | null = element; node; node = flatParentElement(node)
		) {
			chain.add(node);
		}
		return chain;
	};
	const previousChain = getChain(previous);
	const nextChain = getChain(next);
	const changed = new Set<Element>();
	for (const node of previousChain) {
		if (!nextChain.has(node)) {
			changed.add(node);
		}
	}
	for (const node of nextChain) {
		if (!previousChain.has(node)) {
			changed.add(node);
		}
	}
	const hasRules = hasStateRules(cascade, state);
	let traced: TracedChange[] | null = null;
	if (import.meta.litest) {
		if (cascade.trace !== null) {
			traced = getTracedStateChanges(cascade.trace, changed, [state]);
		}
	}
	apply();
	for (const node of changed) {
		invalidateForState(cascade, node, [state]);
	}
	if (hasRules) {
		restyleHasStateAnchors(cascade, changed);
	}
	if (import.meta.litest) {
		if (traced !== null) {
			cascade.trace!.unchecked.push(...traced);
		}
	}
}

// A state a :has() argument tests changed on these elements. Its anchors
// are found as a mutation's are. An argument reaching above its anchor
// can answer otherwise anywhere.
function restyleHasStateAnchors(
	cascade: Cascade,
	changed: Iterable<Element>,
): void {
	const walk = createHasAnchorWalk(cascade, createMutationBatch());
	if (walk === null) {
		return;
	}
	const set = new Set(changed);
	for (const element of set) {
		walk.from(element);
		// Each subtree once: the anchors under the topmost changed element
		// cover those under the rest.
		if (walk.reachesAbove) {
			const parent = flatParentElement(element);
			if ((parent === null || !set.has(parent)) && !walk.under(element)) {
				restyleAll(cascade);
				return;
			}
		}
	}
}

// Whether this attribute change can affect a DESCENDANT's style, by a
// rule that matches one or a value they inherit. An inline style always
// can, because what it declares is not known until parsed.
function attributeReachesDescendants(
	cascade: Cascade,
	element: Element,
	name: string,
	oldValue: string | null,
): boolean {
	if (isHintAttribute(element, name)) {
		return true;
	}
	if (name === "style") {
		if (oldValue === null) {
			return true;
		}
		return inlineChangeReachesDescendants(
			oldValue,
			getAttributeValue(element, "style") ?? "",
		);
	}
	if (name === "class") {
		if (attributeReaches(cascade, element, "class")) {
			return true;
		}
		if (cascade.summary.reachingClasses.size === 0) {
			return false;
		}
		// With no old value, the classes that LEFT cannot be known.
		if (oldValue === null) {
			return hasAttributeByName(element, "class");
		}
		// Only the classes that came or went can have changed a match.
		const before = getValueTokens(oldValue);
		const after = getClassTokens(element);
		for (const token of after) {
			if (!before.has(token) && cascade.summary.reachingClasses.has(token)) {
				return true;
			}
		}
		for (const token of before) {
			if (!after.has(token) && cascade.summary.reachingClasses.has(token)) {
				return true;
			}
		}
		return false;
	}
	if (name === "id") {
		if (attributeReaches(cascade, element, "id")) {
			return true;
		}
		if (oldValue !== null && cascade.summary.reachingIds.has(oldValue)) {
			return true;
		}
		const id = getAttributeValue(element, "id");
		return id !== null && cascade.summary.reachingIds.has(id);
	}
	if (attributeReaches(cascade, element, name)) {
		return true;
	}
	return cascade.summary.reachingStates && CSSValues.isStateAttribute(name);
}

// The flush runs once per change, not once per read. A caller reading
// four properties off two hundred elements pays one flush, not eight
// hundred. Nothing under the flush can call back into this.
// In CSS pixels, the unit every used value is reported in.
function getUsedRect(cascade: Cascade, element: Element): DOMRect | null {
	if (cascade.usedStale) {
		flushLayout(cascade.document);
		cascade.usedStale = false;
		cascade.usedValues = new WeakMap();
	}
	return toPxRect(cascade.layout.getRect(element), element);
}

function toPxRect(rect: DOMRect | null, node: Node): DOMRect | null {
	if (rect === null || getCellSize(node) === UNIT_CELL) {
		return rect;
	}
	return new (rect.constructor as typeof DOMRect)(
		pxFromCells(rect.x, false, node),
		pxFromCells(rect.y, true, node),
		pxFromCells(rect.width, false, node),
		pxFromCells(rect.height, true, node),
	);
}

// A pseudo-element's declaration, on the same internal read path.
function getPseudoDeclaration(
	cascade: Cascade,
	element: Element,
	pseudoElement: string,
): PseudoStyleDeclaration {
	settleAbove(cascade, element);
	const cached = cascade.pseudoElementStyleCache
		.get(element)?.get(pseudoElement);
	if (cached) {
		return cached;
	}
	const declarations = pseudoDeclarationsFor(cascade, element, pseudoElement);
	const declaration = isInRealm(null)
		? new PseudoStyleDeclaration(declarations, element, cascade, pseudoElement)
		: runInRealm(null, () =>
			new PseudoStyleDeclaration(declarations, element, cascade, pseudoElement),
		);
	// The cache is fetched HERE, not before the work. Resolving the host's
	// style can reparse the stylesheets, which replaces every cache on this
	// cascade, and a map fetched before that would be orphaned.
	let elementCache = cascade.pseudoElementStyleCache.get(element);
	if (!elementCache) {
		elementCache = new Map();
		cascade.pseudoElementStyleCache.set(element, elementCache);
	}
	elementCache.set(pseudoElement, declaration);
	for (const {pseudoStyles} of cascade.droppedStyles) {
		const dropped = pseudoStyles.get(element)?.get(pseudoElement);
		if (dropped !== undefined) {
			pseudoStyles.get(element)!.delete(pseudoElement);
			storeTransitionFallback(
				cascade,
				element,
				pseudoElement,
				null,
				_(dropped).resolved,
			);
			break;
		}
	}
	processTransitionStyle(cascade, element, _(declaration), pseudoElement);
	return declaration;
}

// A registered highlight name is a DOMString, so the escapes a selector
// spells it with are not part of it: `::highlight(a\.b)` and
// CSS.highlights.set("a.b", ...) name the same highlight.
function unescapeHighlightName(pseudoElement: string): string {
	const written = pseudoElement.match(/^::highlight\((.*)\)$/);
	if (written === null) {
		return pseudoElement;
	}
	return `::highlight(${CSSTree.ident.decode(written[1].trim())})`;
}

// The pseudo-elements a page styles a built-in control's parts through,
// by the part names its UA shadow tree gives them. Author shadow trees
// are not eligible: their parts are theirs to style from inside. A gauge
// takes css-forms-1's names, and the prefixed names WebKit and Firefox
// ship as aliases, as css-forms-1 §4.10 asks.
const PART_PSEUDOS: Readonly<Record<
	string,
	Readonly<Record<string, readonly string[]>>
>> = {
	"*": {
		placeholder: ["::placeholder"],
		selection: ["::selection"],
		"details-content": ["::details-content"],
	},
	select: {picker: ["::picker(select)"], indicator: ["::picker-icon"]},
	input: {
		track: ["::slider-track"],
		fill: ["::slider-fill"],
		thumb: ["::slider-thumb"],
	},
	progress: {
		track: ["::slider-track", "::-webkit-progress-bar"],
		bar: ["::slider-fill", "::-webkit-progress-value", "::-moz-progress-bar"],
	},
	meter: {
		track: ["::slider-track", "::-webkit-meter-bar"],
		bar: ["::slider-fill", "::-moz-meter-bar"],
		optimum: ["::-webkit-meter-optimum-value"],
		suboptimum: ["::-webkit-meter-suboptimum-value"],
		"even-less-good": ["::-webkit-meter-even-less-good-value"],
	},
};

const PART_PSEUDO_NAMES = new Set(
	Object.values(PART_PSEUDOS).flatMap((names) => Object.values(names).flat()),
);

// True for a pseudo-element the tree needs a node of its own for. The
// rest -- ::placeholder, ::selection, ::part() and ::highlight() --
// style boxes that already exist.
function generatesPseudoElement(
	pseudoElement: string | undefined,
): pseudoElement is string {
	return Boolean(
		pseudoElement &&
		pseudoElement !== "::placeholder" &&
		pseudoElement !== "::selection" &&
		pseudoElement !== "::details-content" &&
		!PART_PSEUDO_NAMES.has(pseudoElement) &&
		!pseudoElement.startsWith("::part(") &&
		!pseudoElement.startsWith("::highlight("),
	);
}

// Only a rule that sets content makes a pseudo-element. With a few, the
// walk is driven from those rules, so it costs what the sheets ask for
// rather than what the document holds. With more, each element is tried
// once against the rules its host could match.
const RULE_DRIVEN_PSEUDO_RULES = 16;

function attachPseudoElementsToDocument(cascade: Cascade): void {
	const pseudoRulesByType = new Map<string, ParsedCSSRule[]>();
	let count = 0;
	for (const rule of cascade.parsedRules) {
		if (
			generatesPseudoElement(getPseudoElement(rule)) && mayGiveContent(rule)
		) {
			const rules = pseudoRulesByType.get(getPseudoElement(rule)!) || [];
			rules.push(rule);
			pseudoRulesByType.set(getPseudoElement(rule)!, rules);
			count++;
		}
	}

	if (count > RULE_DRIVEN_PSEUDO_RULES) {
		const elements: Element[] = [...cascade.document.querySelectorAll("*")];
		for (const root of cascade.shadowRoots) {
			elements.push(...root.querySelectorAll("*"));
		}
		for (const element of elements) {
			const candidates = getPseudoCandidates(cascade, element);
			for (const pseudoType of pseudoRulesByType.keys()) {
				attachPseudoElementToElementForType(
					cascade,
					element,
					pseudoType,
					candidates.get(pseudoType) ?? NO_RULES,
				);
			}
		}
	} else {
		attachPseudoElementsFromRules(cascade, pseudoRulesByType);
	}

	// A ::marker needs no rule to exist, since list-style-type gives it
	// content on its own, so the items are found by tag, by inline style,
	// and by every rule that declares the display.
	const likely = '[style*="list-item"], li, summary';
	const listItems = new Set<Element>(cascade.document.querySelectorAll(likely));
	for (const root of cascade.shadowRoots) {
		for (const element of root.querySelectorAll(likely)) {
			listItems.add(element);
		}
	}
	const ownUASheet = hasOwnUASheet(cascade);
	for (const rule of cascade.parsedRules) {
		if (
			rule.block.declarations["display"] === "list-item" &&
			(rule.origin !== "ua" || !ownUASheet)
		) {
			const scope = (rule.scope ?? cascade.document) as Node;
			for (const element of selectForRule(scope, rule)) {
				listItems.add(element);
			}
		}
	}
	for (const element of listItems) {
		if (!markerMayBeInside(cascade, element)) {
			continue;
		}
		const computedStyle = cascade.declarationFor(element);
		const display = _(computedStyle)._computedValue("display");
		const listStylePosition =
			_(computedStyle)._computedValue("list-style-position") || "outside";

		if (display === "list-item" && listStylePosition !== "outside") {
			attachPseudoElementToElementForType(cascade, element, "::marker");
		}
	}
}

function attachPseudoElementsFromRules(
	cascade: Cascade,
	pseudoRulesByType: Map<string, ParsedCSSRule[]>,
): void {
	for (const [pseudoType, rules] of pseudoRulesByType) {
		const matchingElements = new Set<Element>();

		for (const rule of rules) {
			// Within the rule's own tree scope. A :host rule reaches the one
			// element outside it.
			const scope = (rule.scope ?? cascade.document) as Node;
			for (const element of selectForRule(scope, rule)) {
				matchingElements.add(element);
			}
			// A ::part() rule reaches into the trees below, and a UA rule
			// matches in every tree.
			if (isOfPart(rule) || rule.origin === "ua") {
				for (const root of cascade.shadowRoots) {
					for (const element of selectForRule(root, rule)) {
						matchingElements.add(element);
					}
				}
			}
			const host = reachesHost(rule)
				? ((rule.scope as ShadowRoot).host as Element | null)
				: null;
			if (host && ruleSelectorMatches(host, rule)) {
				matchingElements.add(host);
			}
		}

		for (const element of matchingElements) {
			attachPseudoElementToElementForType(cascade, element, pseudoType);
		}
	}
}

// Everything an element's counters are computed from: whether it shows,
// and what it, its ::before and its ::after reset, step and set. The key
// that says when to count again is made from these, and counting applies
// them, so the two cannot disagree.
interface CounterInputs {
	hidden: boolean;
	own: CounterEffects;
	before: CounterEffects | null;
	after: CounterEffects | null;
}

function readCounterInputs(cascade: Cascade, element: Element): CounterInputs {
	const candidates = cascade.summary.counterRulesExist
		? getPseudoCandidates(cascade, element)
		: null;
	return {
		hidden:
			_(cascade.declarationFor(element))._computedValue("display") === "none",
		own: getElementCounterEffects(cascade, element),
		before: getPseudoCounterEffects(cascade, element, "::before", candidates),
		after: getPseudoCounterEffects(cascade, element, "::after", candidates),
	};
}

// Null for an element that changes no counter. Such an element passes on
// what it inherits, so adding or removing it leaves every other
// element's counters as they were.
function getCounterKey(inputs: CounterInputs): string | null {
	const parts: string[] = [];
	if (inputs.hidden) {
		parts.push("hidden");
	}
	const own = describeCounterEffects(inputs.own);
	if (own !== "") {
		parts.push(own);
	}
	if (inputs.before !== null) {
		parts.push(`::before ${describeCounterEffects(inputs.before)}`);
	}
	if (inputs.after !== null) {
		parts.push(`::after ${describeCounterEffects(inputs.after)}`);
	}
	return parts.length === 0 ? null : parts.join("|");
}

// An element restyled is checked when counts are next read, by when it is
// styled again anyway.
function noteRestyledCounters(cascade: Cascade, element: Element): void {
	if (cascade.countersCounted && !cascade.countersStale) {
		cascade.uncheckedCounters.add(element);
	}
}

// A host that takes a shadow tree renders other children. What it held
// that counted or read a count renumbers what follows; otherwise only its
// own counts are made again, and its shadow tree's elements are checked
// as they are restyled.
function noteShadowHost(cascade: Cascade, host: Element): void {
	cascade.flatTree = null;
	cascade.steadyElements = new WeakMap();
	if (!cascade.countersCounted || cascade.countersStale) {
		return;
	}
	const held: Element[] = [];
	for (
		let node: Element | null = host;
		node !== null;
		node = nextElementUnder(node, host)
	) {
		held.push(node);
	}
	if (held.some((each) =>
		each !== host &&
			(cascade.counterUsers.has(each) ||
				changesCounters(cascade.counterKeys.get(each) ?? null)),
	)) {
		forgetCountsFrom(cascade, flatParentElement(host), host);
		return;
	}
	for (const each of held) {
		cascade.counterSets.delete(each);
		cascade.counterEnds.delete(each);
	}
}

function checkCounterChanges(cascade: Cascade): void {
	for (const element of cascade.uncheckedCounters) {
		cascade.uncheckedCounters.delete(element);
		if (element.isConnected) {
			noteCounterChange(cascade, element);
		}
	}
}

// Whether an element restyled now computes its counters from other
// inputs than they were counted with. One that only shows or hides,
// with nothing under it that changes a counter or reads one, leaves
// every count as it was, except that what is under it was counted as
// hidden or shown.
function noteCounterChange(cascade: Cascade, element: Element): void {
	if (!cascade.countersCounted || cascade.countersStale) {
		return;
	}
	const before = cascade.counterKeys.get(element) ?? null;
	const after = getCounterKey(readCounterInputs(cascade, element));
	if (before === after) {
		return;
	}
	const changes = changesCounters(before) || changesCounters(after);
	const shows = isHiddenKey(before) !== isHiddenKey(after);
	const under = changes && !shows ? null : flatDescendants(element);
	if (
		under === null || changes || [element, ...under].some((each) =>
			cascade.counterUsers.has(each) ||
			changesCounters(cascade.counterKeys.get(each) ?? null),
		)
	) {
		// What follows the element reads other values only of the counters
		// it or, as it shows or hides, what is under it changes.
		const names = new Set<string>();
		addCounterKeyNames(before, names);
		addCounterKeyNames(after, names);
		if (shows) {
			for (const each of under!) {
				addCounterKeyNames(cascade.counterKeys.get(each) ?? null, names);
			}
		}
		forgetCountsFrom(cascade, flatParentElement(element), element, names);
	} else {
		for (const each of under) {
			cascade.counterSets.delete(each);
			cascade.counterEnds.delete(each);
		}
	}
	if (after === null) {
		cascade.counterKeys.delete(element);
	} else {
		cascade.counterKeys.set(element, after);
	}
}

function changesCounters(key: string | null): boolean {
	return key !== null && key !== "hidden";
}

// The counters a subtree's elements change, which renumber what comes
// after it.
function getDeclaredCounters(cascade: Cascade, root: Element): Set<string> {
	const names = new Set<string>();
	for (const element of [root, ...flatDescendants(root)]) {
		addCounterKeyNames(cascade.counterKeys.get(element) ?? null, names);
	}
	return names;
}

function forgetCountsWhereRemoved(
	cascade: Cascade,
	mutation: MutationRecord,
	names: ReadonlySet<string>,
): void {
	const parent = mutation.target as Element;
	if (
		getNodeType(parent) !== ELEMENT_NODE ||
		getShadowRoot(parent) !== null ||
		getHTMLLocalName(parent) === "slot"
	) {
		noteStaleCounterNames(cascade, names);
		return;
	}
	let next =
		mutation.nextSibling === null ||
			mutation.nextSibling.parentNode === parent
			? mutation.nextSibling
			: parent.firstChild;
	while (next !== null && getNodeType(next) !== ELEMENT_NODE) {
		next = next.nextSibling;
	}
	forgetCountsFrom(cascade, parent, next as Element | null, names);
}

// A change this many times in a batch counts everything again, rather
// than forget what follows each.
const FORGOTTEN_TAILS = 8;

/**
 * Forgets the counts a change at `child` among the flat children of
 * `parent`, or after the last of them when null, can reach: from there
 * on in tree order, and where each ancestor ends. Those before it are
 * made from what came before. A reversed list numbers from its count of
 * items, so a change among them starts at the list. What reads a count
 * is read again where it reads one of `names`, or any when null.
 */
function forgetCountsFrom(
	cascade: Cascade,
	parent: Element | null,
	child: Element | null,
	names: ReadonlySet<string> | null = null,
): void {
	if (
		parent !== null &&
		getHTMLLocalName(parent) === "ol" &&
		hasAttributeByName(parent, "reversed") &&
		!hasAttributeByName(parent, "start")
	) {
		child = parent;
		parent = flatParentElement(parent);
	}
	const forget = (element: Element, start: boolean, read: boolean): void => {
		if (start) {
			cascade.counterSets.delete(element);
		}
		cascade.counterEnds.delete(element);
		if (read && cascade.counterUsers.has(element)) {
			cascade.staleCounterUsers.add(element);
		}
	};
	if (
		parent === null ||
		!parent.isConnected || ++cascade.countsForgotten > FORGOTTEN_TAILS
	) {
		noteStaleCounterNames(cascade, names);
		return;
	}
	let siblings = flatElementChildren(parent);
	let index = child === null ? siblings.length : siblings.indexOf(child);
	if (index === -1) {
		noteStaleCounterNames(cascade, names);
		return;
	}
	for (let at: Element | null = parent; at !== null;) {
		for (const sibling of siblings.slice(index)) {
			forget(sibling, true, readsCounterNames(cascade, sibling, names));
			for (const each of flatDescendants(sibling)) {
				forget(each, true, readsCounterNames(cascade, each, names));
			}
		}
		forget(at, false, readsCounterNames(cascade, at, names));
		const up = flatParentElement(at) as Element | null;
		if (up !== null) {
			siblings = flatElementChildren(up);
			index = siblings.indexOf(at) + 1;
		}
		at = up;
	}
}

function flatElementChildren(parent: Element): Element[] {
	return flatChildren(parent).filter((child) =>
		getNodeType(child) === ELEMENT_NODE,
	) as Element[];
}

/**
 * Elements moved in the flat tree with no change of their own, as a slot
 * takes other nodes or a host takes a shadow root, inherit their counters
 * from elsewhere, so the counts are made again.
 */
function noteFlatTreeChange(cascade: Cascade): void {
	cascade.flatTree = null;
	cascade.steadyElements = new WeakMap();
	if (cascade.countersCounted) {
		noteStaleCounterNames(cascade, null);
	}
}

// The content that read a forgotten count is made again from the new
// counts, and restyles where its text changed.
function refreshCounters(cascade: Cascade): void {
	checkCounterChanges(cascade);
	let users: Element[];
	const names = cascade.staleCounterNames;
	if (cascade.countersStale && names === null) {
		forgetCounters(cascade);
		users = [...cascade.counterUsers.keys()];
	} else if (cascade.countersStale) {
		// The keys still say what each element was counted with.
		cascade.countersStale = false;
		cascade.staleCounterNames = new Set();
		cascade.flatTree = null;
		cascade.counterSets = new WeakMap();
		cascade.counterEnds = new WeakMap();
		users = [...cascade.counterUsers.keys()].filter((user) =>
			cascade.staleCounterUsers.has(user) ||
			readsCounterNames(cascade, user, names),
		);
	} else if (cascade.staleCounterUsers.size > 0) {
		users = [...cascade.staleCounterUsers];
	} else {
		cascade.countsForgotten = 0;
		return;
	}
	cascade.staleCounterUsers.clear();
	cascade.countsForgotten = 0;
	for (const element of users) {
		const read = cascade.counterUsers.get(element);
		cascade.counterUsers.delete(element);
		if (read === undefined || !element.isConnected) {
			continue;
		}
		let changed = false;
		for (const [pseudoType, {content, text}] of read) {
			if (evaluateContent(cascade, element, pseudoType, content) !== text) {
				changed = true;
			}
		}
		if (changed) {
			markStale(cascade, element);
			attachPseudoElementsToElement(cascade, element);
		}
	}
}

function forgetCounters(cascade: Cascade): void {
	cascade.countersStale = false;
	cascade.staleCounterNames = new Set();
	cascade.countersCounted = false;
	cascade.uncheckedCounters = new Set();
	cascade.flatTree = null;
	cascade.counterSets = new WeakMap();
	cascade.counterEnds = new WeakMap();
	cascade.counterKeys = new WeakMap();
}

interface CounterEntry {
	name: string;
	// The box that made the counter, and the node holding it, whose other
	// children are its siblings. A pseudo-element is held by its host.
	origin: object;
	holder: Node | null;
	value: number;
}

// The counters an element's own properties leave, those its ::before
// leaves, which its first child starts from, and whether it shows.
interface CounterStart {
	own: readonly CounterEntry[];
	inner: readonly CounterEntry[];
	hidden: boolean;
	// What its ::after resets, steps and sets, counted where it ends.
	after: CounterEffects | null;
}

// What its ::after reads, if it has one, and what the subtree leaves,
// ::after included, which the next sibling takes its values from.
interface CounterEnd {
	after: readonly CounterEntry[] | null;
	end: readonly CounterEntry[];
	unchanged: readonly CounterEntry[] | null;
}

interface CounterEffects {
	resets: Array<[string, number]>;
	increments: Array<[string, number]>;
	sets: Array<[string, number]>;
}

const NO_EFFECTS: CounterEffects = Object.freeze({
	resets: Object.freeze([]) as unknown as CounterEffects["resets"],
	increments: Object.freeze([]) as unknown as CounterEffects["increments"],
	sets: Object.freeze([]) as unknown as CounterEffects["sets"],
});

const NO_COUNTERS: readonly CounterEntry[] = Object.freeze([]);

/**
 * The counters in scope where an element's content reads them, innermost
 * last (css-lists-3 §4.4): the element's own for its ::marker, after its
 * ::before for its ::before, and after its last child for its ::after.
 * A box inherits the counters of its parent and of its previous sibling,
 * at the values the box before it in tree order left, then applies its
 * own counter-reset, counter-increment and counter-set. ::before is its
 * host's first child and ::after its last.
 *
 * By induction on tree order, a box's counters begin with its parent's,
 * and so with those of every ancestor: it starts from its parent's and
 * appends, and only ever removes a counter one of its siblings made. The
 * box before B in tree order is B's previous sibling, or one of that
 * sibling's descendants, or B's parent, so its counters begin with the
 * ones B inherits, at the values B inherits them with. Inheriting is
 * cutting that list to the length of the previous sibling's, or the
 * parent's.
 */
function getCounters(
	cascade: Cascade,
	element: Element,
	pseudoType: string | null,
): readonly CounterEntry[] {
	if (pseudoType === "::after") {
		countCounters(cascade, element, "end");
		const counted = cascade.counterEnds.get(element)!;
		return counted.after ??
			(counted.unchanged !== null &&
					hasGeneratedContent(cascade, element, "::after")
				? counted.unchanged
				: NO_COUNTERS);
	}
	countCounters(cascade, element, "start");
	const start = cascade.counterSets.get(element)!;
	return pseudoType === "::before" ? start.inner : start.own;
}

// What each count is made from comes first in tree order, so it is
// counted first, from a stack rather than by recursion, since a long
// list asks through every item before.
function countCounters(
	cascade: Cascade,
	element: Element,
	part: "start" | "end",
): void {
	checkCounterChanges(cascade);
	const tree = (cascade.flatTree ??= createFlatElementTree());
	const isCounted = ([each, which]: [Element, "start" | "end"]) =>
		which === "start"
			? cascade.counterSets.has(each)
			: cascade.counterEnds.has(each);
	const stack: Array<[Element, "start" | "end"]> = [[element, part]];
	while (stack.length > 0) {
		const top = stack.at(-1)!;
		if (isCounted(top)) {
			stack.pop();
			continue;
		}
		const [each, which] = top;
		const needs: Array<[Element, "start" | "end"]> = [];
		if (which === "start") {
			const sibling = tree.getPreviousSibling(each);
			const parent = tree.getParent(each);
			if (sibling !== null) {
				needs.push([sibling, "start"], [sibling, "end"]);
			} else if (parent !== null) {
				needs.push([parent, "start"]);
			}
		} else {
			needs.push([each, "start"]);
			const last = tree.getLastChild(each);
			if (last !== null) {
				needs.push([last, "start"], [last, "end"]);
			}
		}
		const missing = needs.filter((need) => !isCounted(need));
		if (missing.length > 0) {
			stack.push(...missing);
			continue;
		}
		stack.pop();
		if (which === "start") {
			countStart(cascade, each, tree);
		} else {
			countEnd(cascade, each, tree);
		}
	}
}

// The flat tree's elements, which counters are inherited through, as a
// shadow tree's content is its host's and a slot's assigned nodes are
// its own. Each parent's children are listed once a count.
interface FlatElementTree {
	getParent(element: Element): Element | null;
	getPreviousSibling(element: Element): Element | null;
	getLastChild(element: Element): Element | null;
}

function createFlatElementTree(): FlatElementTree {
	const children = new Map<Element, Element[]>();
	const indices = new Map<Element, number>();
	const getChildList = (parent: Element): Element[] => {
		let list = children.get(parent);
		if (list === undefined) {
			list = [];
			for (const child of flatChildren(parent)) {
				if (getNodeType(child) === ELEMENT_NODE) {
					indices.set(child as Element, list.length);
					list.push(child as Element);
				}
			}
			children.set(parent, list);
		}
		return list;
	};
	return {
		getParent: (element) => flatParentElement(element) as Element | null,
		getPreviousSibling: (element) => {
			const parent = flatParentElement(element) as Element | null;
			if (parent === null) {
				return null;
			}
			const list = getChildList(parent);
			const index = indices.get(element) ?? -1;
			return index > 0 ? list[index - 1] : null;
		},
		getLastChild: (element) => getChildList(element).at(-1) ?? null,
	};
}

function inherit(
	base: readonly CounterEntry[],
	preceding: readonly CounterEntry[],
): readonly CounterEntry[] {
	return preceding.length === base.length
		? preceding
		: preceding.slice(0, base.length);
}

function countStart(
	cascade: Cascade,
	element: Element,
	tree: FlatElementTree,
): void {
	cascade.countersCounted = true;
	const sibling = tree.getPreviousSibling(element);
	const parent = tree.getParent(element);
	const parentStart = parent === null ? null : cascade.counterSets.get(parent)!;
	const inherited = sibling !== null
		? inherit(
			cascade.counterSets.get(sibling)!.own,
			cascade.counterEnds.get(sibling)!.end,
		)
		: parentStart?.inner ?? NO_COUNTERS;
	const inputs = readCounterInputs(cascade, element);
	const key = getCounterKey(inputs);
	if (key !== null) {
		cascade.counterKeys.set(element, key);
	} else {
		cascade.counterKeys.delete(element);
	}
	const hidden = parentStart?.hidden === true || inputs.hidden;
	if (key === null || hidden) {
		cascade.counterSets.set(element, {
			own: inherited,
			inner: inherited,
			hidden,
			after: null,
		});
		return;
	}
	const own = applyCounters(inputs.own, inherited, element, element.parentNode);
	cascade.counterSets.set(element, {
		own,
		inner: inputs.before === null
			? own
			: applyCounters(inputs.before, own, {}, element),
		hidden,
		after: inputs.after,
	});
}

function countEnd(
	cascade: Cascade,
	element: Element,
	tree: FlatElementTree,
): void {
	const start = cascade.counterSets.get(element)!;
	const last = tree.getLastChild(element);
	const base = last === null ? start.inner : cascade.counterSets.get(last)!.own;
	const preceding = last === null
		? start.inner
		: cascade.counterEnds.get(last)!.end;
	if (
		!start.hidden && start.after === null && preceding.length === base.length
	) {
		cascade.counterEnds.set(element, {
			after: null,
			end: preceding,
			unchanged: preceding,
		});
		return;
	}
	const after =
		start.hidden ||
			!hasGeneratedContent(cascade, element, "::after")
			? null
			: applyCounters(
				start.after ?? NO_EFFECTS,
				inherit(base, preceding),
				{},
				element,
			);
	cascade.counterEnds.set(element, {
		after,
		end: after ?? preceding,
		unchanged: null,
	});
}

function describeCounterEffects(effects: CounterEffects): string {
	const describe = (pairs: Array<[string, number]>) =>
		pairs.map(([name, value]) => `${name} ${value}`).join(" ");
	return effects.resets.length === 0 &&
			effects.increments.length === 0 &&
			effects.sets.length === 0
		? ""
		: `reset:${describe(effects.resets)};increment:${
			describe(effects.increments)
		};set:${describe(effects.sets)}`;
}

function readCounterEffects(
	read: (property: string) => string | undefined,
): CounterEffects {
	const declared = (property: string, fallback: number) => {
		const value = read(property);
		return value && value !== "none"
			? CSSValues.getCounterPairs(value, fallback)
			: [];
	};
	return {
		resets: declared("counter-reset", 0),
		increments: declared("counter-increment", 1),
		sets: declared("counter-set", 0),
	};
}

// An element's own counter-reset, counter-increment and counter-set,
// with the list-item counter HTML's lists keep: a list resets it, an
// item steps it, and an item's value sets it.
function getElementCounterEffects(
	cascade: Cascade,
	element: Element,
): CounterEffects {
	const slots = _(cascade.declarationFor(element));
	const declares =
		cascade.summary.counterRulesExist || usesCounters(readInlineBlock(element));
	const effects = readCounterEffects((property) =>
		declares ? (slots._computedValue(property) ?? undefined) : undefined,
	);
	const names = (pairs: Array<[string, number]>) => pairs.map(([name]) => name);
	const tag = getHTMLLocalName(element);
	if (
		(tag === "ol" || tag === "ul") &&
		!names(effects.resets).includes("list-item")
	) {
		effects.resets.push(["list-item", getListStart(element)]);
	}
	if (tag === "li") {
		const list = element.parentElement;
		if (!names(effects.increments).includes("list-item")) {
			effects.increments.push([
				"list-item",
				list !== null &&
					getHTMLLocalName(list) === "ol" &&
					hasAttributeByName(list, "reversed")
					? -1
					: 1,
			]);
		}
		const value = parseInt(getAttributeValue(element, "value") ?? "", 10);
		if (Number.isFinite(value) && !names(effects.sets).includes("list-item")) {
			effects.sets.push(["list-item", value]);
		}
	}
	return effects;
}

// A pseudo-element's counter properties, when it generates a box and
// sets any: a ::before or ::after with no content is no box. They are
// not inherited, so only a candidate rule declaring one can give it any.
// The candidates are the element's, by pseudo-element, as
// getPseudoCandidates files them, and null when no rule uses counters.
function getPseudoCounterEffects(
	cascade: Cascade,
	element: Element,
	type: string,
	candidates: ReadonlyMap<string, readonly ParsedCSSRule[]> | null,
): CounterEffects | null {
	const rules = candidates?.get(type) ?? NO_RULES;
	const counting = narrowCandidates(
		rules,
		"counters",
		declaresCounterProperties,
	);
	const root = element.getRootNode() as unknown as Node;
	if (
		!counting.some(
			(rule) =>
				hostAncestorsCouldMatch(cascade, element, rule) &&
				isRuleMatch(element, rule, root),
		)
	) {
		return null;
	}
	const style = computePseudoElementStyle(cascade, element, type, rules);
	if (!showsGeneratedContent(style)) {
		return null;
	}
	const effects = readCounterEffects((property) => style[property]);
	return describeCounterEffects(effects) === "" ? null : effects;
}

function declaresCounterProperties(rule: ParsedCSSRule): boolean {
	const {declarations} = rule.block;
	return declarations["counter-reset"] !== undefined ||
		declarations["counter-increment"] !== undefined ||
		declarations["counter-set"] !== undefined ||
		declarations.all !== undefined;
}

// Content is not inherited, so a pseudo-element no candidate rule may
// give content to has none.
function hasGeneratedContent(
	cascade: Cascade,
	element: Element,
	type: string,
): boolean {
	if (!(cascade.pseudoRulesByType.get(type)?.length)) {
		return false;
	}
	const rules = getPseudoCandidates(cascade, element).get(type) ?? NO_RULES;
	if (narrowCandidates(rules, "content", mayGiveContent).length === 0) {
		return false;
	}
	return showsGeneratedContent(
		computePseudoElementStyle(cascade, element, type, rules),
	);
}

function showsGeneratedContent(
	style: Readonly<Record<string, string>>,
): boolean {
	const content = style.content;
	return content !== undefined &&
		content !== "none" &&
		content !== "normal" &&
		style.display !== "none";
}

// A reset makes a counter, in place of one of the same name a sibling
// made. A step or a set reaches the innermost of the name, made here at
// zero if there is none.
function applyCounters(
	effects: CounterEffects,
	inherited: readonly CounterEntry[],
	origin: object,
	holder: Node | null,
): readonly CounterEntry[] {
	const counters = [...inherited];
	const instantiate = (name: string, value: number): number => {
		const index = counters.findIndex((counter) =>
			counter.name === name &&
			(counter.origin === origin || counter.holder === holder),
		);
		if (index !== -1) {
			counters.splice(index, 1);
		}
		counters.push({name, origin, holder, value});
		return counters.length - 1;
	};
	const innermost = (name: string): number => {
		const index = findInnermost(counters, name);
		return index === -1 ? instantiate(name, 0) : index;
	};
	for (const [name, value] of effects.resets) {
		instantiate(name, value);
	}
	for (const [name, step] of effects.increments) {
		const index = innermost(name);
		counters[index] = {...counters[index], value: counters[index].value + step};
	}
	for (const [name, value] of effects.sets) {
		const index = innermost(name);
		counters[index] = {...counters[index], value};
	}
	return counters;
}

function findInnermost(
	counters: readonly CounterEntry[],
	name: string,
): number {
	for (let index = counters.length - 1; index >= 0; index--) {
		if (counters[index].name === name) {
			return index;
		}
	}
	return -1;
}

// One before the first item's number, so the first step gives it.
function getListStart(list: Element): number {
	if (getHTMLLocalName(list) !== "ol") {
		return 0;
	}
	const reversed = hasAttributeByName(list, "reversed");
	const start = parseInt(getAttributeValue(list, "start") ?? "", 10);
	if (reversed) {
		return (Number.isFinite(start) ? start : getListItems(list).length) + 1;
	}
	return (Number.isFinite(start) ? start : 1) - 1;
}

function getUsedValues(
	cascade: Cascade,
	declaration: object,
): Map<string, string> {
	let values = cascade.usedValues.get(declaration);
	if (!values) {
		values = new Map();
		cascade.usedValues.set(declaration, values);
	}
	return values;
}

function dropUsedValues(cascade: Cascade, declaration: object): void {
	cascade.usedValues.delete(declaration);
}

// In a document, and reachable through the flat tree it composes. A
// light-DOM child its host never slots has no computed style to report.
function isBeingRendered(element: Element): boolean {
	// Walk out through every shadow root the element is under. A tree whose
	// outermost root is the document is composed into the rendering. One
	// that ends in a bare fragment is not.
	let node: Node = element;
	for (let depth = 0; depth < 32; depth++) {
		const root = node.getRootNode();
		if (root === element.ownerDocument) {
			break;
		}
		const host = (root as ShadowRoot).host;
		if (!host) {
			return false;
		}
		node = host;
	}
	// A light-DOM child an open shadow root never slots is outside the flat
	// tree. A closed root is this engine's own UA shadow tree internals, whose
	// parts the UA shadow tree itself reads styles for.
	for (
		let child: Element | null = element; child; child = child.parentElement
	) {
		const parent = child.parentElement;
		if (
			parent?.shadowRoot &&
			parent.shadowRoot.mode === "open" &&
			!(child as HTMLElement).assignedSlot
		) {
			return false;
		}
	}
	return true;
}

// What window.getComputedStyle returns: CSSOM's RESOLVED value, which
// is computed for most properties and used for the ones that need
// layout. The platform method is misnamed, and this is the one place the
// engine uses that name.
function getResolvedStyle(
	cascade: Cascade,
	element: Element,
	pseudoElt?: string | null,
): globalThis.CSSStyleDeclaration {
	flushCascadeStyle(cascade);
	parseStylesheetsIfStale(cascade);
	// An element out of the document, or out of the flat tree it composes,
	// has no style to report. Only an author read comes through here.
	if (!isBeingRendered(element)) {
		return runInRealm(null, () =>
			new EmptyStyleDeclaration(element),
		) as unknown as globalThis.CSSStyleDeclaration;
	}

	let pseudoElement = "";
	if (pseudoElt) {
		const parsed = parsePseudoElementArgument(String(pseudoElt));
		// ::part() and ::slotted() name other elements, which have styles of
		// their own, so the element has no such pseudo-element to report.
		if (
			parsed === null ||
			parsed.startsWith("::part(") ||
			parsed.startsWith("::slotted(")
		) {
			return runInRealm(null, () =>
				new EmptyStyleDeclaration(element),
			) as unknown as globalThis.CSSStyleDeclaration;
		}
		pseudoElement = unescapeHighlightName(parsed);
	}

	if (pseudoElement) {
		return getPseudoDeclaration(
			cascade,
			element,
			pseudoElement,
		) as unknown as globalThis.CSSStyleDeclaration;
	}

	return cascade.declarationFor(
		element,
	) as unknown as globalThis.CSSStyleDeclaration;
}

function getPseudoTransitionValue(
	declaration: PseudoStyleDeclaration,
	property: string,
): string | null {
	const declarationSlots = _(declaration);
	const cascade = declarationSlots.cascade;
	if (
		cascade === null ||
		declarationSlots.element === null ||
		cascade.activeTransitions.size === 0
	) {
		return null;
	}
	return getTransitionValue(
		cascade,
		declarationSlots.element,
		declarationSlots.pseudoElement,
		property,
	);
}

// A transitioning value reaches the element's descendants through
// inheritance, so the subtree under each transitioning element is what
// the style cache cannot hold.
function isTransitioning(cascade: Cascade, element: Element): boolean {
	const active = cascade.activeTransitions;
	if (active.size === 0) {
		return false;
	}
	const steady = cascade.steadyElements;
	let node: Element | null = element;
	while (node !== null && !steady.has(node)) {
		if (active.has(node)) {
			return true;
		}
		node = flatParentElement(node);
	}
	for (let each = element; each !== node; each = flatParentElement(each)!) {
		steady.set(each, true);
	}
	return false;
}

interface QueuedTransitionEvent {
	element: Element;
	type: string;
	propertyName: string;
	elapsedTime: number;
	pseudoElement: string;
}

// Only properties something read are here, which is enough: a value
// nothing computed has nothing to transition from. Runs regardless of
// the sticky gate, because the write declaring an element's first
// transition lands AFTER the invalidation that drops the values it
// transitions from.
function storeTransitionFallback(
	cascade: Cascade,
	element: Element,
	pseudo: string,
	own: ResolvedValues | null,
	resolved: ResolvedValues,
): void {
	if ((own === null || own.size === 0) && resolved.size === 0) {
		return;
	}
	let byPseudo = cascade.transitionFallback.get(element);
	if (!byPseudo) {
		byPseudo = new Map();
		cascade.transitionFallback.set(element, byPseudo);
	}
	byPseudo.set(pseudo, {
		own: own !== null && own.size > 0 ? own : null,
		resolved,
	});
}

// One style change event: compare the new base values against the last
// snapshot; start, retarget or cancel; store the new snapshot. The early
// returns are all each style change in a transition-free document pays.
function processTransitionStyle(
	cascade: Cascade,
	element: Element,
	values: CSSValues.BaseValues,
	pseudo: string,
): void {
	const active = cascade.activeTransitions.get(element)?.get(pseudo);
	if (!cascade.transitionsExist && !active) {
		// An inline transition written right before this event may not have
		// parsed yet.
		if (!startsTransitions(readInlineBlock(element))) {
			return;
		}
		cascade.transitionsExist = true;
	}
	const candidates = CSSValues.getMatchedTransitions(values);
	let snapshots = cascade.transitionSnapshots.get(element);
	const previous = snapshots?.get(pseudo);
	const fallbacks = cascade.transitionFallback.get(element);
	const fallback = fallbacks?.get(pseudo);
	if (fallback) {
		fallbacks!.delete(pseudo);
	}
	if (!candidates && !active && !previous) {
		return;
	}
	const now = performance.now();
	const names = new Set<string>([
		...(candidates?.keys() ?? []),
		...(active?.keys() ?? []),
	]);
	const snapshot = new Map<string, string>();
	for (const property of names) {
		const after = CSSValues.getTransitionBase(values, property);
		const timing = candidates?.get(property);
		if (timing !== undefined) {
			snapshot.set(property, after);
		}
		const running = active?.get(property);
		if (running) {
			if (timing === undefined) {
				cancelTransition(cascade, element, pseudo, property, now);
				continue;
			}
			if (after === running.to) {
				continue;
			}
			const current = CSSValues.getCurrentTransitionValue(running, now);
			cancelTransition(cascade, element, pseudo, property, now);
			if (current === after) {
				continue;
			}
			// A change back toward where an unfinished transition came from
			// plays in the portion already covered (css-transitions-1 §3).
			let duration = timing.duration;
			let factor = 1;
			if (after === running.reversingAdjustedStartValue) {
				const progress = CSSValues.getTransitionProgress(running, now);
				factor = Math.min(
					Math.max(
						progress * running.reversingShorteningFactor +
						(1 - running.reversingShorteningFactor),
						0,
					),
					1,
				);
				duration *= factor;
			}
			startTransition(cascade, element, pseudo, property, {
				from: current,
				to: after,
				timing: {...timing, duration},
				now,
				reversingAdjustedStartValue: running.to,
				reversingShorteningFactor: factor,
			});
			continue;
		}
		// An element styled for the first time transitions nothing. The
		// fallback's raw entries store "no declaration" as the empty string,
		// and the snapshot stores the initial value explicitly.
		const raw =
			previous?.get(property) ??
			(fallback === undefined
				? undefined
				: readDroppedValue(fallback, property));
		const before = raw === ""
			? CSSValues.getComputedValueEntry(
				property,
				CSS_INITIAL_VALUES[property] ?? "",
			)
			: raw;
		if (before === undefined || before === after || timing === undefined) {
			continue;
		}
		startTransition(cascade, element, pseudo, property, {
			from: before,
			to: after,
			timing,
			now,
			reversingAdjustedStartValue: before,
			reversingShorteningFactor: 1,
		});
	}
	if (candidates) {
		if (!snapshots) {
			snapshots = new Map();
			cascade.transitionSnapshots.set(element, snapshots);
		}
		snapshots.set(pseudo, snapshot);
	} else if (previous) {
		snapshots!.delete(pseudo);
	}
}

function startTransition(
	cascade: Cascade,
	element: Element,
	pseudo: string,
	property: string,
	options: {
		from: string;
		to: string;
		timing: CSSValues.TransitionTiming;
		now: number;
		reversingAdjustedStartValue: string;
		reversingShorteningFactor: number;
	},
): void {
	let byPseudo = cascade.activeTransitions.get(element);
	if (!byPseudo) {
		byPseudo = new Map();
		cascade.activeTransitions.set(element, byPseudo);
		cascade.steadyElements = new WeakMap();
	}
	let transitions = byPseudo.get(pseudo);
	if (!transitions) {
		transitions = new Map();
		byPseudo.set(pseudo, transitions);
	}
	const {timing, now} = options;
	const transition: CSSValues.RunningTransition = {
		property,
		from: options.from,
		to: options.to,
		start: now,
		delay: timing.delay,
		duration: timing.duration,
		easing: CSSValues.parseEasing(timing.easing),
		started: timing.delay <= 0,
		reversingAdjustedStartValue: options.reversingAdjustedStartValue,
		reversingShorteningFactor: options.reversingShorteningFactor,
	};
	transitions.set(property, transition);
	cascade.transitionClock = now;
	// A negative delay starts partway in, which is what elapsedTime
	// reports.
	const elapsed = Math.min(Math.max(-timing.delay, 0), timing.duration) / 1000;
	queueTransitionEvent(
		cascade,
		element,
		"transitionrun",
		property,
		elapsed,
		pseudo,
	);
	if (transition.started) {
		queueTransitionEvent(
			cascade,
			element,
			"transitionstart",
			property,
			elapsed,
			pseudo,
		);
	}
	scheduleTransitionTick(cascade);
}

function cancelTransition(
	cascade: Cascade,
	element: Element,
	pseudo: string,
	property: string,
	now: number,
): void {
	const byPseudo = cascade.activeTransitions.get(element);
	const transitions = byPseudo?.get(pseudo);
	const transition = transitions?.get(property);
	if (!transition || !transitions || !byPseudo) {
		return;
	}
	transitions.delete(property);
	if (transitions.size === 0) {
		byPseudo.delete(pseudo);
	}
	if (byPseudo.size === 0) {
		cascade.activeTransitions.delete(element);
	}
	const elapsed = Math.min(
		Math.max((now - transition.start - transition.delay) / 1000, 0),
		transition.duration / 1000,
	);
	queueTransitionEvent(
		cascade,
		element,
		"transitioncancel",
		property,
		elapsed,
		pseudo,
	);
}

// Interpolates against the cascade's clock rather than the wall clock.
// The clock moves once per tick, so a frame's reads agree with each
// other and with what the painter draws.
function getTransitionValue(
	cascade: Cascade,
	element: Element,
	pseudo: string,
	property: string,
): string | null {
	const transitions = cascade.activeTransitions.get(element)?.get(pseudo);
	const transition = transitions ? transitions.get(property) : undefined;
	if (!transition) {
		return null;
	}
	return CSSValues.getCurrentTransitionValue(
		transition,
		cascade.transitionClock,
	);
}

function queueTransitionEvent(
	cascade: Cascade,
	element: Element,
	type: string,
	propertyName: string,
	elapsedTime: number,
	pseudoElement: string,
): void {
	cascade.transitionEvents.push({
		element,
		type,
		propertyName,
		elapsedTime,
		pseudoElement,
	});
	if (cascade.transitionFlushQueued) {
		return;
	}
	cascade.transitionFlushQueued = true;
	// Style change events run under layout, and a listener can mutate the
	// DOM, so dispatch waits for the stack that queued it to unwind.
	queueMicrotask(() => flushTransitionEvents(cascade));
}

function flushTransitionEvents(cascade: Cascade): void {
	cascade.transitionFlushQueued = false;
	if (cascade.transitionEvents.length === 0) {
		return;
	}
	const queued = cascade.transitionEvents;
	cascade.transitionEvents = [];
	for (const item of queued) {
		const event = constructInternal(() =>
			new TransitionEvent(item.type, {
				bubbles: true,
				cancelable: item.type === "transitionend",
				propertyName: item.propertyName,
				elapsedTime: item.elapsedTime,
				pseudoElement: item.pseudoElement,
			}),
		);
		dispatchAsUserAgent(item.element, event);
	}
}

function scheduleTransitionTick(cascade: Cascade): void {
	if (
		cascade.transitionTimer !== null || cascade.activeTransitions.size === 0
	) {
		return;
	}
	cascade.transitionTimer = setTimeout(() => {
		cascade.transitionTimer = null;
		tickTransitions(cascade);
	}, 16);
}

// Promote delayed transitions, finish elapsed ones, cancel those whose
// element left the document, then invalidate so the next read returns
// the new interpolated values.
function tickTransitions(cascade: Cascade): void {
	const now = performance.now();
	cascade.transitionClock = now;
	for (const [element, byPseudo] of [...cascade.activeTransitions]) {
		const disconnected = !element.isConnected;
		// What inherits a moving value moves with it.
		let inherited = false;
		let paintOnly = true;
		for (const [pseudo, transitions] of [...byPseudo]) {
			for (const [property, transition] of [...transitions]) {
				if (pseudo === "" && CSSValues.isInheritedProperty(property)) {
					inherited = true;
					paintOnly &&= isPaintOnlyProperty(property);
				}
				if (disconnected) {
					cancelTransition(cascade, element, pseudo, property, now);
					continue;
				}
				if (!transition.started && now >= transition.start + transition.delay) {
					transition.started = true;
					queueTransitionEvent(
						cascade,
						element,
						"transitionstart",
						property,
						Math.min(Math.max(-transition.delay, 0), transition.duration) /
						1000,
						pseudo,
					);
				}
				if (now >= transition.start + transition.delay + transition.duration) {
					transitions.delete(property);
					queueTransitionEvent(
						cascade,
						element,
						"transitionend",
						property,
						transition.duration / 1000,
						pseudo,
					);
				}
			}
			if (transitions.size === 0) {
				byPseudo.delete(pseudo);
			}
		}
		if (byPseudo.size === 0) {
			cascade.activeTransitions.delete(element);
		}
		markStale(cascade, element);
		if (inherited && !disconnected) {
			for (const descendant of flatDescendants(element)) {
				markStale(cascade, descendant, !paintOnly);
			}
		}
	}
	cascade.layout.invalidateFrame(false);
	flushTransitionEvents(cascade);
	// A window no engine set up has no requestAnimationFrame, and its reads
	// interpolate on their own.
	const raf = (
		cascade.window as {requestAnimationFrame?: (cb: () => void) => number}
	).requestAnimationFrame;
	if (typeof raf === "function") {
		raf.call(cascade.window, () => {});
	}
	scheduleTransitionTick(cascade);
}

const UNCONDITIONAL: CSSValues.RuleContext = {layer: null, scopes: []};

// The document notes each tree a <style> joins or leaves, so this is
// cheap enough to poll on every computed-style read. That catches a sheet
// appended in the same tick, before the mutation observer delivers.
function parseStylesheetsIfStale(cascade: Cascade): void {
	syncPendingRoots(cascade);
	if (cascade.stylesheetsDirty || cascade.documentSheets === null) {
		parseStylesheets(cascade);
		return;
	}
	if (cascade.parsing) {
		return;
	}
	if (cascade.appendedRules.length > 0 && !readAppendedRules(cascade)) {
		parseStylesheets(cascade);
		return;
	}
	const trees = takeStyleTrees(cascade.document as unknown as DOMDocument);
	if (trees === null) {
		return;
	}
	for (const tree of trees) {
		if (tree === (cascade.document as unknown as Node)) {
			if (!appendDocumentSheets(cascade)) {
				parseStylesheets(cascade);
				return;
			}
		} else if (cascade.shadowRoots.has(tree as unknown as ShadowRoot)) {
			syncShadowRoot(cascade, tree as unknown as ShadowRoot);
		}
	}
}

function parseDocumentSheet(cascade: Cascade, sheet: CSSStyleSheet): void {
	if (sheet.disabled || !readMedia(cascade, sheet.media.mediaText)) {
		return;
	}
	for (const rule of sheet.cssRules) {
		parseDocumentRule(cascade, sheet, rule, ++cascade.lastOrder);
	}
}

function parseDocumentRule(
	cascade: Cascade,
	sheet: CSSStyleSheet,
	rule: CSSRule,
	order: number,
): void {
	cascade.ruleOrders.set(rule, order);
	const start = cascade.parsedRules.length;
	parseRule(cascade, rule, undefined, undefined, UNCONDITIONAL);
	const rules = cascade.parsedRules;
	for (let index = start; index < rules.length; index++) {
		rules[index].documentSheet = sheet;
		rules[index].order = order;
	}
}

// A number for a rule put among a sheet's others, between those of the
// rules around it that have one, or null when none is left between them.
// A rule without one was inserted after this one, and is placed by it.
function getOrderBetween(
	cascade: Cascade,
	sheet: CSSStyleSheet,
	rule: CSSRule,
): number | null {
	const rules = _(sheet).rules;
	const at = rules.indexOf(rule);
	if (at === -1) {
		return null;
	}
	let before: number | undefined;
	for (let index = at - 1; index >= 0 && before === undefined; index--) {
		before = cascade.ruleOrders.get(rules[index]);
	}
	let after: number | undefined;
	for (let index = at + 1;
		index < rules.length && after === undefined;
		index++) {
		after = cascade.ruleOrders.get(rules[index]);
	}
	if (before === undefined) {
		return after === undefined ? 0 : after - 1;
	}
	if (after === undefined) {
		return before + 1;
	}
	const order = (before + after) / 2;
	return before < order && order < after ? order : null;
}

// Whole numbers again for a sheet's rules, in the order they have. Rules
// inserted one after another at one place halve the room between two
// numbers, and some fifty of them use it up: parsing every sheet again
// then, and restyling the page, cost a sheet of thousands of rules a
// second for every fifty inserted.
function renumberRules(cascade: Cascade, sheet: CSSStyleSheet): void {
	const renumbered = new Map<number, number>();
	let next = 0;
	for (const rule of _(sheet).rules) {
		const order = cascade.ruleOrders.get(rule);
		if (order !== undefined) {
			renumbered.set(order, ++next);
			cascade.ruleOrders.set(rule, next);
		}
	}
	for (const rule of cascade.parsedRules) {
		if (rule.documentSheet === sheet && rule.order !== undefined) {
			rule.order = renumbered.get(rule.order) ?? rule.order;
		}
	}
}

// The sheets in `sheets` that `parsed` does not hold, or null when one of
// `parsed` left or moved. A page that keeps a <style> in its body and
// appends more to its head adds each one before that body style.
function findAddedSheets(
	parsed: CSSStyleSheet[],
	sheets: CSSStyleSheet[],
): CSSStyleSheet[] | null {
	const old = new Set(parsed);
	const added: CSSStyleSheet[] = [];
	let next = 0;
	for (const sheet of sheets) {
		if (sheet === parsed[next]) {
			next++;
		} else if (old.has(sheet)) {
			return null;
		} else {
			added.push(sheet);
		}
	}
	return next === parsed.length ? added : null;
}

// The sheets the last parse read that have left, when none of them can
// have ranked the others' rules, as a layer or an @import, which may hold
// one, can. Null where the whole parse is needed.
function findRemovedSheets(
	parsed: CSSStyleSheet[],
	sheets: CSSStyleSheet[],
): Set<CSSStyleSheet> | null {
	const now = new Set(sheets);
	const removed = new Set<CSSStyleSheet>();
	for (const sheet of parsed) {
		if (!now.has(sheet)) {
			if (!holdsOnlyStyleRules(sheet)) {
				return null;
			}
			removed.add(sheet);
		}
	}
	return removed;
}

// Whether the rules hold nothing but style rules and the conditions
// around them, which rank nothing but themselves.
function holdsOnlyStyleRules(
	container: CSSStyleSheet | CSSGroupingRule,
): boolean {
	for (const rule of container.cssRules) {
		// A style rule's nested rules may declare a layer too.
		const grouping =
			implementsInterface(rule, CSSStyleRule) ||
			implementsInterface(rule, CSSMediaRule) ||
			implementsInterface(rule, CSSSupportsRule) ||
			implementsInterface(rule, CSSContainerRule);
		if (grouping) {
			if (!holdsOnlyStyleRules(rule as CSSGroupingRule)) {
				return false;
			}
		} else if (!implementsInterface(rule, CSSNestedDeclarations)) {
			return false;
		}
	}
	return true;
}

// The rules of sheets that left the document go, and what they matched
// restyles, found while they are still filed. A virtual list whose rows
// each bring a <style> parsed every sheet again for each row it dropped.
function dropDocumentSheets(
	cascade: Cascade,
	removed: ReadonlySet<CSSStyleSheet>,
): void {
	const from = (rule: ParsedCSSRule): boolean =>
		rule.documentSheet !== undefined && removed.has(rule.documentSheet);
	const dropped = cascade.parsedRules.filter(from);
	if (dropped.length === 0) {
		return;
	}
	// Found while the rules are filed, and restyled once they are gone:
	// giving an element its pseudo-elements reads its style.
	const found = findWhereRulesMatch(cascade, dropped);
	cascade.parsedRules = cascade.parsedRules.filter((rule) => !from(rule));
	for (const [type, rules] of cascade.pseudoRulesByType) {
		const kept = rules.filter((rule) => !from(rule));
		if (kept.length === 0) {
			cascade.pseudoRulesByType.delete(type);
		} else if (kept.length !== rules.length) {
			cascade.pseudoRulesByType.set(type, kept);
		}
	}
	ruleIndexes.delete(cascade);
	cascade.sharedRoot = new Map();
	cascade.passedTokens = new Map();
	cascade.pseudoSubjectTags = undefined;
	cascade.hasResults = null;
	// Whether hover is tracked at all follows the rules left. The other
	// flags a dropped rule set only cost a little until the next parse.
	getScopeRules(cascade, undefined).hover = cascade.parsedRules.some((rule) =>
		rule.scope === undefined && namesHover(rule));
	if (found === null) {
		dropCache(cascade);
		forgetHasAnswers(cascade);
		cascade.layout.invalidate();
		return;
	}
	for (const [element, under] of found) {
		if (under) {
			invalidateSubtree(cascade, element);
		} else {
			markStale(cascade, element);
			attachPseudoElementsToElement(cascade, element);
		}
	}
	if (found.length > 0) {
		cascade.layout.invalidateFrame(false);
	}
}

function namesHover(rule: ParsedCSSRule): boolean {
	const complex = getComplex(rule);
	const written: CompiledCompound[] = [];
	for (let index = 0; index < complex.compounds.length; index++) {
		written.push(...getWrittenCompounds(complex, index));
	}
	return getPseudoClassNames(written).includes("hover");
}

// What the rules match, as restyleForFreshRules finds it, or null for
// every element.
function findWhereRulesMatch(
	cascade: Cascade,
	rules: readonly ParsedCSSRule[],
): Array<[Element, boolean]> | null {
	const top = cascade.document.documentElement;
	if (top === null) {
		return [];
	}
	if (cascade.pseudoElementsPending) {
		return null;
	}
	const joined = new Set(rules);
	const holds = getKeyHolderTest(cascade, rules);
	const found: Array<[Element, boolean]> = [];
	restyleWhereRulesMatch(
		cascade,
		top,
		null,
		{
			among: (candidates) => candidates.filter((rule) => joined.has(rule)),
			matches: (element, rule, select) => select(element, rule),
			earlier: () => null,
			couldMatch: holds === null
				? undefined
				: (element, host) => holds(element) || (host !== null && holds(host)),
		},
		true,
		found,
	);
	return found;
}

// Sheets added among the ones the last parse read are read alone, and
// their rules ranked among the others by where their sheets are. A sheet
// that left or moved, or one that declares a layer the others may have
// ranked, needs the whole parse.
function appendDocumentSheets(cascade: Cascade): boolean {
	const sheets = getDocumentStyleSheets(cascade.document);
	const removed = findRemovedSheets(cascade.documentSheets!, sheets);
	if (removed === null) {
		return false;
	}
	if (removed.size > 0) {
		dropDocumentSheets(cascade, removed);
		cascade.documentSheets = cascade.documentSheets!.filter((sheet) =>
			!removed.has(sheet));
	}
	const added = findAddedSheets(cascade.documentSheets!, sheets);
	if (added === null) {
		return false;
	}
	if (added.length === 0) {
		return true;
	}
	const layers = cascade.layerPaths.length;
	const anonymousLayers = cascade.anonymousLayers;
	const before = cascade.parsedRules.length;
	for (const sheet of added) {
		parseDocumentSheet(cascade, sheet);
	}
	if (
		cascade.layerPaths.length !== layers ||
		cascade.anonymousLayers !== anonymousLayers
	) {
		return false;
	}
	cascade.documentSheets = sheets;
	fileFreshDocumentRules(cascade, before);
	return true;
}

// Rules a page inserts among a sheet's others, as a library that
// writes its styles a rule at a time does, are read alone and filed among the
// rest as an added sheet's are. Each read between two inserts parsed
// every sheet again.
function readAppendedRules(cascade: Cascade): boolean {
	const appended = cascade.appendedRules;
	cascade.appendedRules = [];
	const sheets = new Set(cascade.documentSheets!);
	const layers = cascade.layerPaths.length;
	const anonymousLayers = cascade.anonymousLayers;
	const before = cascade.parsedRules.length;
	for (const rule of appended) {
		const sheet = rule.parentStyleSheet;
		if (sheet === null || !sheets.has(sheet)) {
			return false;
		}
		if (sheet.disabled || !readMedia(cascade, sheet.media.mediaText)) {
			continue;
		}
		let order = getOrderBetween(cascade, sheet, rule);
		if (order === null) {
			renumberRules(cascade, sheet);
			order = getOrderBetween(cascade, sheet, rule);
		}
		if (order === null) {
			return false;
		}
		parseDocumentRule(cascade, sheet, rule, order);
	}
	if (
		cascade.layerPaths.length !== layers ||
		cascade.anonymousLayers !== anonymousLayers
	) {
		return false;
	}
	fileFreshDocumentRules(cascade, before);
	return true;
}

// The document rules from `before` on are ranked and filed among the
// others, by where their sheets are, and what they match is restyled.
function fileFreshDocumentRules(cascade: Cascade, before: number): void {
	const sheets = cascade.documentSheets!;
	const fresh = cascade.parsedRules.slice(before);
	if (fresh.length === 0) {
		return;
	}
	const positions = new Map(sheets.map((sheet, index) => [sheet, index]));
	const compare = (a: ParsedCSSRule, b: ParsedCSSRule): number =>
		compareRules(a, b) ||
		(a.documentSheet && b.documentSheet
			? positions.get(a.documentSheet)! - positions.get(b.documentSheet)! ||
				a.order! - b.order!
			: 0);
	if (rankRules(cascade, before)) {
		cascade.parsedRules.sort(compare);
		cascade.rulesAppended = false;
		fileRulesByPseudoElement(cascade);
	} else {
		fileFreshRules(cascade, before, compare);
	}
	cascade.sharedRoot = new Map();
	cascade.passedTokens = new Map();
	cascade.pseudoSubjectTags = undefined;
	restyleForFreshRules(cascade, fresh);
}

// In order, so that the greater of two verdicts covers both.
const UNTOUCHED = 0;
const RESTYLED_PSEUDO = 1;
const RESTYLED = 2;
const RESTYLED_UNDER = 3;
// With everything under it matched again: a rule through a pseudo-element
// may style another element there, a part or what a slot was given.
const RESTYLED_THROUGH = 4;

function styledThroughPseudo(complex: CompiledComplex): boolean {
	return complex.pseudoElement !== null ||
		complex.compounds.some((compound) => compound.pseudoElement !== null);
}

// Which rules a walk asks about, and how it learns whether one matches.
interface RuleChange {
	among(rules: readonly ParsedCSSRule[]): readonly ParsedCSSRule[];
	matches(
		element: Element,
		rule: ParsedCSSRule,
		select: (element: Element, rule: ParsedCSSRule) => boolean,
	): boolean;
	// The element's candidates as they were, when its own keys changed.
	earlier(element: Element, host: Element | null): CandidateLists | null;
	// False when none of the change's rules is among the element's
	// candidates, so an element no restyle reaches from above is not judged.
	couldMatch?(element: Element, host: Element | null): boolean;
}

interface CandidateLists {
	own: readonly ParsedCSSRule[];
	pseudo: readonly ParsedCSSRule[];
}

function getCandidateLists(
	cascade: Cascade,
	element: Element,
	host: Element | null,
): CandidateLists {
	return {
		own: getCandidateRules(cascade, element, host).rules,
		pseudo: getPseudoCandidates(cascade, element).get("")!,
	};
}

// Rules that joined the others restyle the elements they match, as
// themselves or through a pseudo-element, and everything under one where
// a value they set can reach: an inherited one, or a display that
// blockifies the children. Under an element restyled alone, a child that
// may inherit a property no element inherits by itself restyles too.
function restyleForFreshRules(
	cascade: Cascade,
	fresh: readonly ParsedCSSRule[],
): void {
	const top = cascade.document.documentElement;
	if (top === null) {
		return;
	}
	// Every element waits to be restyled and given its pseudo-elements.
	if (cascade.pseudoElementsPending) {
		dropCache(cascade);
		forgetHasAnswers(cascade);
		cascade.layout.invalidate();
		return;
	}
	const joined = new Set(fresh);
	const holds = getKeyHolderTest(cascade, fresh);
	const restyled = restyleWhereRulesMatch(
		cascade,
		top,
		null,
		{
			among: (rules) => rules.filter((rule) => joined.has(rule)),
			matches: (element, rule, select) => select(element, rule),
			earlier: () => null,
			couldMatch: holds === null
				? undefined
				: (element, host) => holds(element) || (host !== null && holds(host)),
		},
		true,
	);
	if (restyled === null) {
		return;
	}
	if (restyled) {
		cascade.layout.invalidateFrame(false);
	}
}

// Whether an element holds the name, id, class or attribute one of the
// document's rules is filed under, as fileRule files them, which for a
// pseudo-element's rule are its host's. Null when one is filed where every
// element looks, or the index folds case.
function getKeyHolderTest(
	cascade: Cascade,
	rules: readonly ParsedCSSRule[],
): ((element: Element) => boolean) | null {
	if (cascade.document.compatMode === "BackCompat") {
		return null;
	}
	const ids = new Set<string>();
	const classes = new Set<string>();
	const attributes = new Set<string>();
	const tags = new Set<string>();
	let root = false;
	for (const rule of rules) {
		const key = getSubjectKey(rule);
		if (key !== undefined) {
			if (key === ":root") {
				root = true;
			} else if (key[0] === "#") {
				ids.add(key.slice(1));
			} else if (key[0] === ".") {
				classes.add(key.slice(1));
			} else {
				attributes.add(key);
			}
			continue;
		}
		const tag = getSubjectTag(rule);
		const alternatives = tag === undefined
			? getSubjectTagAlternatives(getComplex(rule))
			: [tag];
		if (alternatives === null) {
			return null;
		}
		for (const name of alternatives) {
			tags.add(name);
		}
	}
	return (element) => {
		if (tags.size > 0) {
			const tag = getLocalName(element);
			if (tags.has(tag) || tags.has(toASCIILowercase(tag))) {
				return true;
			}
		}
		if (ids.size > 0) {
			const id = getIdValue(element);
			if (id !== null && ids.has(id)) {
				return true;
			}
		}
		if (classes.size > 0) {
			for (const name of getClassTokens(element)) {
				if (classes.has(name)) {
					return true;
				}
			}
		}
		if (attributes.size > 0) {
			const list = getAttributeList(element);
			for (let index = 0; index < list.length; index++) {
				if (attributes.has(getAttributeKey(list[index].extra.localName))) {
					return true;
				}
			}
		}
		return root && isDocumentElement(element);
	};
}

// Restyles what under `top` the change's rules match. Null when that was
// everything. Given `found`, it restyles nothing and lists what it would,
// with whether what is under each goes too.
function restyleWhereRulesMatch(
	cascade: Cascade,
	top: Element,
	topHost: Element | null,
	change: RuleChange,
	notifyLayout: boolean,
	found?: Array<[Element, boolean]>,
): boolean | null {
	const amongByList = new Map<
		readonly ParsedCSSRule[],
		readonly ParsedCSSRule[]
	>();
	const among = (rules: readonly ParsedCSSRule[]): readonly ParsedCSSRule[] => {
		let kept = amongByList.get(rules);
		if (kept === undefined) {
			kept = change.among(rules);
			amongByList.set(rules, kept);
		}
		return kept;
	};
	const resetInheritors = new Map<readonly ParsedCSSRule[], boolean>();
	const mayInheritReset = (rules: readonly ParsedCSSRule[]): boolean => {
		let inherits = resetInheritors.get(rules);
		if (inherits === undefined) {
			inherits = rules.some((rule) => blockInheritsReset(rule.block));
			resetInheritors.set(rules, inherits);
		}
		return inherits;
	};
	// Whether a child takes, by `inherit`, one of the values its parent's
	// restyle could have changed.
	const inheritsChanged = (
		element: Element,
		rules: readonly ParsedCSSRule[],
		changed: ReadonlySet<string>,
	): boolean => {
		const inline = readInlineBlock(element);
		if (!mayInheritReset(rules) && !blockInheritsReset(inline)) {
			return false;
		}
		const takes = (block: CSSValues.DeclarationBlock): boolean => {
			if (!blockInheritsReset(block)) {
				return false;
			}
			for (const [property, value] of Object.entries(block.declarations)) {
				if (
					value.trim() === "inherit" &&
					(changed.has("all") ||
						getLonghandNames(property).some((name) => changed.has(name)))
				) {
					return true;
				}
			}
			return false;
		};
		return takes(inline) || rules.some((rule) => takes(rule.block));
	};
	const reach = (rule: ParsedCSSRule): number => {
		for (const property in rule.block.declarations) {
			if (property === "all" || CSSValues.isInheritedProperty(property)) {
				return RESTYLED_UNDER;
			}
		}
		return RESTYLED;
	};
	// A display blockifies the children, and through one whose display is
	// contents, theirs. A slot's children are the nodes it was given.
	const isSlot = (element: Element): boolean =>
		getHTMLLocalName(element) === "slot";
	// A rule through a shadow host's part, or the host itself, is taken as
	// matching, as the cascade decides those past the selector. What the
	// rules that matched declare is added to `changed`.
	const judgeLists = (
		element: Element,
		lists: CandidateLists,
		parentChanged: ReadonlySet<string> | null,
		changed: Set<string>,
	): number => {
		let verdict = UNTOUCHED;
		if (
			parentChanged !== null &&
			inheritsChanged(element, lists.own, parentChanged)
		) {
			verdict = RESTYLED_UNDER;
		} else if (parentChanged?.has("display")) {
			verdict = RESTYLED;
			if (getDeclaredDisplay(element) === "contents") {
				if (isSlot(element)) {
					verdict = RESTYLED_UNDER;
				} else {
					changed.add("display");
				}
			}
		}
		for (const rule of among(lists.own)) {
			if (
				getComplex(rule).pseudoElement !== null ||
				change.matches(element, rule, isRuleMatch)
			) {
				const reached = reach(rule);
				if (
					reached === RESTYLED_UNDER && styledThroughPseudo(getComplex(rule))
				) {
					return RESTYLED_THROUGH;
				}
				verdict = Math.max(verdict, reached);
				if (getComplex(rule).pseudoElement === null) {
					for (const property in rule.block.declarations) {
						for (const name of getLonghandNames(property)) {
							changed.add(name);
						}
					}
					if ("display" in rule.block.declarations && isSlot(element)) {
						verdict = RESTYLED_UNDER;
					}
				}
			}
		}
		if (verdict !== UNTOUCHED) {
			return verdict;
		}
		for (const rule of among(lists.pseudo)) {
			if (
				isOfPart(rule) ||
				reachesHost(rule) ||
				change.matches(element, rule, ruleSelectorMatches)
			) {
				return RESTYLED_PSEUDO;
			}
		}
		return UNTOUCHED;
	};
	const judge = (
		element: Element,
		host: Element | null,
		parentChanged: ReadonlySet<string> | null,
		changed: Set<string>,
	): number => {
		if (
			parentChanged === null &&
			change.couldMatch !== undefined &&
			!change.couldMatch(element, host)
		) {
			return UNTOUCHED;
		}
		const verdict = judgeLists(
			element,
			getCandidateLists(cascade, element, host),
			parentChanged,
			changed,
		);
		const earlier = verdict === RESTYLED_THROUGH
			? null
			: change.earlier(element, host);
		const before = earlier === null
			? UNTOUCHED
			: judgeLists(element, earlier, parentChanged, changed);
		return Math.max(verdict, before);
	};
	// Each with its shadow host, and what its parent's restyle could have
	// changed, null when it was not restyled.
	const stack: Array<[Element, Element | null, ReadonlySet<string> | null]> = [
		[top, topHost, null],
	];
	let restyled = false;
	// The elements whose restyle reaches what is under them through what
	// they pass down, walked once every element has been judged: an
	// element under one keeps the rules it matched unless it was restyled
	// for itself.
	const passing: Element[] = [];
	const pushChildren = (
		parent: ParentNode,
		host: Element | null,
		changed: ReadonlySet<string> | null,
	): void => {
		for (
			let child = parent.lastElementChild;
			child !== null;
			child = child.previousElementSibling
		) {
			stack.push([child as Element, host, changed]);
		}
	};
	while (stack.length > 0) {
		const [element, host, parentChanged] = stack.pop()!;
		const changed = new Set<string>();
		const verdict = judge(element, host, parentChanged, changed);
		restyled ||= verdict !== UNTOUCHED;
		if (found !== undefined) {
			if (verdict >= RESTYLED_UNDER) {
				found.push([element, true]);
				continue;
			}
			if (verdict !== UNTOUCHED) {
				found.push([element, false]);
			}
		} else if (
			// Everything restyles, as cheaply as a full parse leaves it.
			element === cascade.document.documentElement && verdict >= RESTYLED_UNDER
		) {
			dropCache(cascade);
			cascade.layout.invalidate(element);
			attachPseudoElements(cascade);
			return null;
		}
		if (found === undefined && verdict === RESTYLED_THROUGH) {
			invalidateSubtree(cascade, element, notifyLayout);
			continue;
		}
		if (found === undefined && verdict === RESTYLED_UNDER) {
			passing.push(element);
			pushChildren(element, host, null);
			const shadow = getShadowRoot(element);
			if (shadow !== null) {
				pushChildren(shadow, element, null);
			}
			continue;
		}
		if (found === undefined && verdict !== UNTOUCHED) {
			markStale(cascade, element, notifyLayout);
			if (notifyLayout) {
				attachPseudoElementsToElement(cascade, element);
			}
		}
		// What a pseudo-element without a node of its own paints, such as an
		// outside marker, is compared with nothing the element held.
		if (
			verdict === RESTYLED_PSEUDO &&
			cascade.layout.restyledForPaint.has(element)
		) {
			cascade.layout.restyledForPaint.set(element, null);
		}
		const passed = verdict === RESTYLED ? changed : null;
		pushChildren(element, host, passed);
		const shadow = getShadowRoot(element);
		if (shadow !== null) {
			pushChildren(shadow, element, passed);
		}
	}
	// A slot's display is contents, so the boxes made of what it was given
	// follow the display above it.
	for (const element of passing) {
		restyleInherited(cascade, element, {notifyLayout, boxes: isSlot(element)});
	}
	return restyled;
}

// The longhands a declared property sets, itself when it is one.
function getLonghandNames(property: string): readonly string[] {
	const longhands = CSSValues.getLonghands(property);
	if (longhands === undefined) {
		return [property];
	}
	return longhands.flatMap((longhand) =>
		longhand === property ? [longhand] : getLonghandNames(longhand));
}

// What a rule's selector, and the roots of its scopes, test of classes.
interface ClassTests {
	// The classes it names, in arguments too.
	classes: ReadonlySet<string>;
	// Whether it reads the class attribute some other way, as `[class]`
	// in an argument does, or through something not listed here, as a scope
	// root may.
	opaque: boolean;
	// The compounds of its own that test `[class]`, with what else each
	// requires of its element: a class change on an element none could be,
	// or that none answers otherwise for, changes nothing it matches.
	byAttribute: ReadonlyArray<{
		compound: CompiledCompound;
		required: RequiredKeys;
	}>;
	// The classes named in a :has() or `of S` argument, whose answers are
	// kept from the classes elements have now.
	kept: ReadonlySet<string>;
}

const ruleClassTests = new WeakMap<ParsedCSSRule, ClassTests>();

function getClassTests(rule: ParsedCSSRule): ClassTests {
	let tests = ruleClassTests.get(rule);
	if (tests !== undefined) {
		return tests;
	}
	const complex = getComplex(rule);
	const classes = new Set<string>();
	const kept = new Set<string>();
	const byAttribute: Array<
		{compound: CompiledCompound; required: RequiredKeys}
	> = [];
	// A :has() argument's own compounds test what is under or beside the
	// anchor, whose class changes its anchors answer for.
	const ofHas = new Set<CompiledCompound>();
	let opaque = rule.scopes !== undefined;
	for (let index = 0; index < complex.compounds.length; index++) {
		const own = complex.compounds[index];
		const onOwn = new Set<CompiledCompound>([own]);
		collectSameElementCompounds(own, onOwn);
		let ownByAttribute = false;
		for (const compound of getWrittenCompounds(complex, index)) {
			for (const name of compound.classes) {
				classes.add(name);
			}
			if (compound.attributes.includes("class")) {
				if (onOwn.has(compound)) {
					if (!ownByAttribute) {
						ownByAttribute = true;
						byAttribute.push({compound: own, required: getRequiredKeys(own)});
					}
				} else if (!ofHas.has(compound)) {
					opaque = true;
				}
			}
			opaque ||= compound.pseudoElement?.name === "slotted";
			for (const {name, args} of compound.pseudoClasses) {
				if (name === "has" || (name.startsWith("nth-") && args.length > 0)) {
					for (const argument of args) {
						for (const inner of argument.compounds) {
							if (name === "has") {
								ofHas.add(inner);
							}
							for (const nested of getNestedCompounds(inner)) {
								for (const className of nested.classes) {
									kept.add(className);
								}
							}
						}
					}
				}
			}
		}
	}
	tests = {classes, opaque, kept, byAttribute};
	ruleClassTests.set(rule, tests);
	return tests;
}

// The compounds :is(), :where() and :not() arguments of one compound
// test on the element it does: those with no combinator.
function collectSameElementCompounds(
	compound: CompiledCompound,
	into: Set<CompiledCompound>,
): void {
	for (const {name, args} of compound.pseudoClasses) {
		if (
			name !== "is" && name !== "where" && name !== "not" && name !== "matches"
		) {
			continue;
		}
		for (const argument of args) {
			if (
				argument.compounds.length === 1 && argument.combinators.length === 0
			) {
				const inner = argument.compounds[0];
				if (inner.pseudoElement === null) {
					into.add(inner);
					collectSameElementCompounds(inner, into);
				}
			}
		}
	}
}

// Whether the element could be the one a compound requires, by what no
// batch of changes gives or takes: its name, and being the root.
function couldRequire(element: Element, required: RequiredKeys): boolean {
	return (required.tag === null || required.tag === getLocalName(element)) &&
		(!required.root || element === element.ownerDocument.documentElement);
}

// What a rule requires above its subject, for a change whose rules are
// not known one by one.
interface AncestorRequirement {
	bits: Uint32Array | undefined;
	classes: ReadonlySet<string>;
	ids: boolean;
}

const ruleAncestorRequirements = new WeakMap<
	ParsedCSSRule,
	AncestorRequirement
>();

function getAncestorRequirement(rule: ParsedCSSRule): AncestorRequirement {
	let requirement = ruleAncestorRequirements.get(rule);
	if (requirement === undefined) {
		const complex = getComplex(rule);
		const classes = new Set<string>();
		let ids = false;
		for (let index = 0; index < complex.compounds.length - 1; index++) {
			if (isSiblingCombinator(complex.combinators[index])) {
				continue;
			}
			const required = getRequiredKeys(complex.compounds[index]);
			ids ||= required.ids.length > 0;
			for (const name of required.classes) {
				classes.add(toASCIILowercase(name));
			}
		}
		requirement = {
			bits: complex.pseudoElement !== null || complex.host || rule.scopes
				? undefined
				: getAncestorBits(complex),
			classes,
			ids,
		};
		ruleAncestorRequirements.set(rule, requirement);
	}
	return requirement;
}

// Restyles what under each element whose classes the batch changed a rule
// testing those classes matches now or matched before. Before is every
// such element's first class list in the batch, together, since one
// rule can test two of them.
function restyleForClassChanges(
	cascade: Cascade,
	batch: MutationBatch,
	mutations: readonly MutationRecord[],
): void {
	const earlier = new Map<Element, ReadonlySet<string>>();
	// Every attribute the batch changed, as it was, since a compound can
	// test a class and another attribute changed with it.
	const earlierValues = new Map<Element, Map<string, string | null>>();
	for (const mutation of mutations) {
		const target = mutation.target as Element;
		if (
			mutation.type !== "attributes" || mutation.attributeNamespace !== null
		) {
			continue;
		}
		const name = mutation.attributeName!;
		let values = earlierValues.get(target);
		if (values === undefined) {
			values = new Map();
			earlierValues.set(target, values);
		}
		if (!values.has(name)) {
			values.set(name, mutation.oldValue);
		}
		if (name === "class" && !earlier.has(target)) {
			earlier.set(target, getValueTokens(mutation.oldValue ?? ""));
		}
	}
	const current = new Map<Element, ReadonlySet<string>>();
	const batchChanged = new Set<string>();
	let idsChanged = false;
	for (const values of earlierValues.values()) {
		idsChanged ||= values.has("id");
	}
	for (const [element, before] of earlier) {
		const after = getClassTokens(element);
		current.set(element, after);
		for (const token of before) {
			if (!after.has(token)) {
				batchChanged.add(token);
			}
		}
		for (const token of after) {
			if (!before.has(token)) {
				batchChanged.add(token);
			}
		}
	}
	// Every class read sees the batch's elements as they were, at no cost
	// per element: swapping each one's tokens in and out cost the batch's
	// size for every answer asked, quadratic over a batch.
	const asBefore = <T>(read: () => T): T => readingClassesBefore(earlier, () =>
		readingAttributesBefore(earlierValues, read));
	const foldedChanged = new Set(
		[...batchChanged].map((token) => toASCIILowercase(token)),
	);
	// A rule that reads classes some way not followed here, as
	// `:nth-child(2 of [class])` does, may match anything it could reach:
	// an element with what the rule requires above it, now or, where the
	// batch changed one of those, before. A page with ten such rules under
	// a class nothing had restyled wholly at each class change on <body>.
	const couldReach = (candidate: Element, rule: ParsedCSSRule): boolean => {
		const requirement = getAncestorRequirement(rule);
		if (requirement.bits === undefined || (requirement.ids && idsChanged)) {
			return true;
		}
		for (const name of requirement.classes) {
			if (foldedChanged.has(name)) {
				return true;
			}
		}
		return hasAncestorBits(
			getAncestorFilter(cascade, candidate),
			requirement.bits,
		);
	};
	for (const [element, notifyLayout] of batch.classWalks) {
		if (
			!element.isConnected ||
			isInvalidatedUnder(batch.invalidated, element, notifyLayout)
		) {
			continue;
		}
		const before = earlier.get(element)!;
		const after = current.get(element)!;
		const changed = [...before, ...after].filter((token) =>
			before.has(token) !== after.has(token));
		if (changed.length === 0) {
			continue;
		}
		const root = element.getRootNode();
		const answers = new Map<CompiledCompound, boolean>();
		const answersOtherwise = (compound: CompiledCompound): boolean => {
			let otherwise = answers.get(compound);
			if (otherwise === undefined) {
				const match = (): boolean =>
					matchesCompound(element as unknown as DOMElement, compound, {
						hasResults: null,
						hasAsked: cascade.hasAsked,
					});
				otherwise = match() !== asBefore(match);
				answers.set(compound, otherwise);
			}
			return otherwise;
		};
		restyleWhereRulesMatch(
			cascade,
			element,
			isShadowRoot(root) ? root.host : null,
			{
				among: (rules) => rules.filter((rule) => {
					const tests = getClassTests(rule);
					return tests.opaque ||
						changed.some((token) => tests.classes.has(token)) ||
						tests.byAttribute.some(({compound, required}) =>
							couldRequire(element, required) && answersOtherwise(compound));
				}),
				// What `[class]` matched before is asked with the class
				// attribute as it was.
				matches: (candidate, rule, select) => {
					const tests = getClassTests(rule);
					return (tests.opaque && couldReach(candidate, rule)) ||
						[...tests.kept].some((token) => batchChanged.has(token)) ||
						select(candidate, rule) ||
						asBefore(() => select(candidate, rule));
				},
				earlier: (candidate, host) =>
					earlier.has(candidate)
						? asBefore(() => getCandidateLists(cascade, candidate, host))
						: null,
			},
			notifyLayout,
		);
	}
}

// Whether a batch already invalidated the element's subtree, as itself
// or under an ancestor, with layout told when this asks for that. The
// walk up is the one invalidateSubtree walks down: parents, and from a
// shadow root to its host.
function isInvalidatedUnder(
	invalidated: Map<Element, boolean>,
	element: Element,
	notifyLayout: boolean,
): boolean {
	if (invalidated.size === 0) {
		return false;
	}
	for (let at: Element | null = element; at !== null;) {
		const notified = invalidated.get(at);
		if (notified !== undefined && (notified || !notifyLayout)) {
			return true;
		}
		const parent: Node | null = at.parentNode;
		at = parent !== null && isShadowRoot(parent)
			? parent.host as Element
			: at.parentElement as Element | null;
	}
	return false;
}

// Descendants and the hosted shadow tree too, since inheritance crosses
// that boundary. With `reattach` false, for a change pseudoContentReached
// rules out, the descendants keep their ::before and ::after. Only each
// ::marker, and the ::before and ::after of those whose content reads
// counters, which the change may renumber, are reconsidered.
function invalidateSubtree(
	cascade: Cascade,
	element: Element,
	notifyLayout = true,
	reattach = true,
	// Whether the host's children were walked already, as they are when
	// the walk came to a shadow tree through its host.
	slottedWalked = false,
): void {
	// A paint-only change cannot create or remove a pseudo-element, since
	// `content` is not a paint property, so the attachment pass is skipped
	// with layout.
	for (
		let node: Element | null = element;
		node !== null;
		node = nextElementUnder(node, element)
	) {
		markStale(cascade, node, notifyLayout);
		if (notifyLayout) {
			if (reattach || node === element || cascade.counterUsers.has(node)) {
				attachPseudoElementsToElement(cascade, node);
			} else {
				attachMarkerToElement(cascade, node);
			}
		}
		// Closed and UA shadow trees inherit as an open one does.
		const root = getShadowRoot(node);
		for (
			let child = root?.firstElementChild ?? null;
			child !== null;
			child = child.nextElementSibling
		) {
			invalidateSubtree(
				cascade,
				child as Element,
				notifyLayout,
				reattach,
				true,
			);
		}
		// And what a slot was given inherits through the slot. Walked again,
		// slotted content was visited once for each shadow tree above it.
		if (!slottedWalked && getHTMLLocalName(node) === "slot") {
			for (const child of flatChildren(node)) {
				if (
					getNodeType(child as unknown as Node) === ELEMENT_NODE &&
					child.parentNode !== (node as unknown as typeof child.parentNode)
				) {
					invalidateSubtree(
						cascade,
						child as unknown as Element,
						notifyLayout,
						reattach,
					);
				}
			}
		}
	}
}

// The element's style resolved again under `rules`, or null when that is
// the style it holds: the same shared values, and the same values of its
// own among those something read.
function computeChangedStyle(
	cascade: Cascade,
	element: Element,
	before: Slots<ComputedStyleDeclaration>,
	rules: CascadedRule[],
): Slots<ComputedStyleDeclaration> | null {
	const fresh = createComputedSlots(cascade, element, rules);
	// It stands where the style before it stood: the caller walks what is
	// under the element for whatever differs, so the one after is as good
	// to compare a later restyle with.
	fresh.madeAt = before.madeAt;
	fresh.placesRead = before.placesRead;
	if (
		!cascade.currentDeclarations.has(before) ||
		!holdSameValues(before.resolved, fresh.resolved) ||
		isTransitioning(cascade, element)
	) {
		return fresh;
	}
	// Its own values read the cache for the element, so the fresh style
	// stands in it while they resolve.
	const cache = cascade.computedStyleCache;
	let same = true;
	cache.set(element, fresh);
	forgetLastRead(element);
	for (const property of OWN_LONGHANDS) {
		const was = before.own.get(property);
		if (was !== undefined && fresh._baseValue(property) !== was) {
			same = false;
			break;
		}
	}
	forgetLastRead(element);
	if (cascade.computedStyleCache !== cache) {
		return fresh;
	}
	cache.set(element, before);
	return same ? null : fresh;
}

// Whether the style passes other values down than the one before it, or
// makes other boxes of its children.
function changesInheritance(
	before: Slots<ComputedStyleDeclaration>,
	fresh: Slots<ComputedStyleDeclaration>,
): boolean {
	return fresh.resolved !== before.resolved || changesDisplay(before, fresh);
}

function changesDisplay(
	before: Slots<ComputedStyleDeclaration>,
	fresh: Slots<ComputedStyleDeclaration>,
): boolean {
	const was = before.own.get("display");
	// One never read of this style may have been read of the one before
	// it, and boxes made by it.
	return was === undefined
		? !holdSameValues(before.resolved, fresh.resolved)
		: fresh._baseValue("display") !== was;
}

// The elements that inherit from the element: its children, but those a
// slot took, the top of its shadow tree, and what a slot was given.
function forEachInheritor(
	element: Element,
	visit: (child: Element) => void,
): void {
	for (
		let child = element.firstElementChild;
		child !== null;
		child = child.nextElementSibling
	) {
		if (flatParentElement(child) === element) {
			visit(child as Element);
		}
	}
	const root = getShadowRoot(element);
	for (
		let child = root?.firstElementChild ?? null;
		child !== null;
		child = child.nextElementSibling
	) {
		visit(child as Element);
	}
	if (getHTMLLocalName(element) === "slot") {
		for (const child of flatChildren(element)) {
			if (
				getNodeType(child as unknown as Node) === ELEMENT_NODE &&
				child.parentNode !== (element as unknown as typeof child.parentNode) &&
				flatParentElement(child) === element
			) {
				visit(child as unknown as Element);
			}
		}
	}
}

interface InheritedRestyle {
	notifyLayout: boolean;
	reattach: boolean;
	// The elements restyled, kept while some element's content reads a
	// counter.
	restyled: Set<Element> | null;
}

// The element restyles for a change of its own that reaches what is under
// it only through what it passes down: a value they inherit, or a display
// that makes other boxes of its children. Each element under it keeps the
// rules it matched, and one whose style comes to what it was keeps that
// style, with everything under it. With `soft`, the element itself is
// matched again and kept when nothing came of it: when its style is next
// read, and until then the style is marked unsettled. Marking it again
// costs nothing, where a list matched every item again for each one
// appended.
function restyleInherited(
	cascade: Cascade,
	element: Element,
	{
		notifyLayout = true,
		reattach = true,
		soft = false,
		under = true,
		boxes = false,
		settling = false,
	}: {
		notifyLayout?: boolean;
		reattach?: boolean;
		soft?: boolean;
		// Whether anything under the element is reached at all.
		under?: boolean;
		// Whether the boxes made of the element's children may have changed
		// though its own style has not, as under a display above an element
		// whose display is contents.
		boxes?: boolean;
		// Whether the soft restyle is the read it waited for.
		settling?: boolean;
	} = {},
): void {
	parseStylesheetsIfStale(cascade);
	// As dropping a style does, before anything is matched: once in a
	// batch, whose changes are all made before any element is restyled.
	// The answers a waiting element is given were asked since it was left.
	if (!settling && !cascade.answersCurrent) {
		cascade.hasResults = null;
		cascade.answersCurrent = cascade.batching;
	}
	let before = cascade.computedStyleCache.get(element);
	let waiting = cascade.unsettled.get(element);
	// A style made since the change it is compared across says nothing of
	// what is under the element, which is walked as under one never read.
	if (
		before !== undefined &&
		before.madeAt >= Math.min(cascade.changedSince, waiting?.since ?? Infinity)
	) {
		before = undefined;
	}
	let fresh: Slots<ComputedStyleDeclaration> | null = null;
	// Layout has read the styles of the pass it is in.
	if (before !== undefined && !settling && !cascade.layout.inPass) {
		if (!soft) {
			markStale(cascade, element, notifyLayout);
			waiting = cascade.unsettled.get(element);
		}
		if (waiting === undefined) {
			// Outside a batch the change is the one being heard of now, and
			// every style made from here on is of the document after it.
			cascade.unsettled.set(element, {
				since: cascade.batching ? cascade.changedSince : ++cascade.revision,
				under,
				stale: false,
				notified: false,
				notifyLayout,
				boxes,
			});
		} else {
			waiting.under ||= under;
			waiting.notifyLayout ||= notifyLayout;
			waiting.boxes ||= boxes;
		}
		if (import.meta.litest) {
			if (cascade.trace !== null) {
				cascade.trace.restyled.add(element);
			}
		}
		clearLastRead();
		return;
	}
	if (import.meta.litest) {
		if (!settling) {
			cascade.replacing++;
			try {
				restyleInherited(cascade, element, {
					notifyLayout,
					reattach,
					soft,
					under,
					boxes,
					settling: true,
				});
			} finally {
				cascade.replacing--;
			}
			return;
		}
	}
	let stale = false;
	if (waiting !== undefined) {
		cascade.unsettled.delete(element);
		under ||= waiting.under;
		stale = waiting.stale;
	}
	if (soft && before !== undefined && !stale) {
		const rules = getCascadeRules(cascade, element);
		const places = cascade.placesRead;
		fresh = computeChangedStyle(cascade, element, before, rules);
		// The match is this one, whichever style stands for it.
		(fresh ?? before).placesRead = places;
		if (fresh === null && !pseudoRulesTestSiblings(cascade, element)) {
			return;
		}
	}
	const cache = cascade.computedStyleCache;
	dropStyle(cascade, element, notifyLayout);
	if (
		fresh !== null &&
		cascade.computedStyleCache === cache &&
		!cache.has(element)
	) {
		installComputedSlots(cascade, element, fresh);
	}
	if (notifyLayout) {
		attachPseudoElementsToElement(cascade, element);
	}
	if (!under) {
		return;
	}
	const restyle: InheritedRestyle = {
		notifyLayout,
		reattach,
		restyled: notifyLayout && cascade.counterUsers.size > 0 ? new Set() : null,
	};
	let display = true;
	if (before !== undefined && cascade.computedStyleCache === cache) {
		const after = computedSlotsFor(cascade, element);
		if (!boxes && !changesInheritance(before, after)) {
			return;
		}
		display = boxes || changesDisplay(before, after);
	}
	forEachInheritor(element, (child) => {
		restyleInheritor(cascade, child, display, restyle);
	});
	// A counter the element changed renumbers the content of those under
	// it that read one, whatever their styles came to.
	if (restyle.restyled !== null) {
		for (const user of [...cascade.counterUsers.keys()]) {
			if (!restyle.restyled.has(user) && isFlatDescendant(user, element)) {
				attachPseudoElementsToElement(cascade, user);
			}
		}
	}
}

function isFlatDescendant(element: Element, ancestor: Element): boolean {
	for (
		let node = flatParentElement(element);
		node !== null;
		node = flatParentElement(node)
	) {
		if (node === ancestor) {
			return true;
		}
	}
	return false;
}

// `display` says whether the boxes the parent makes of its children may
// have changed, which passes through an element whose display is contents.
function restyleInheritor(
	cascade: Cascade,
	element: Element,
	display: boolean,
	restyle: InheritedRestyle,
): void {
	const before = cascade.computedStyleCache.get(element);
	let passesDisplay = true;
	// A style the cascade no longer vouches for matched its rules before
	// they changed.
	if (
		before !== undefined &&
		cascade.currentDeclarations.has(before) &&
		!(cascade.unsettled.size > 0 && cascade.unsettled.get(element)?.stale)
	) {
		const fresh = computeChangedStyle(
			cascade,
			element,
			before,
			before.cssRules,
		);
		if (fresh === null) {
			if (
				!display ||
				computedSlotsFor(cascade, element)._baseValue("display") !== "contents"
			) {
				return;
			}
		} else {
			const cache = cascade.computedStyleCache;
			dropStyle(cascade, element, restyle.notifyLayout);
			if (cascade.computedStyleCache === cache && !cache.has(element)) {
				installComputedSlots(cascade, element, fresh);
				passesDisplay =
					changesDisplay(before, fresh) ||
					(display && fresh._baseValue("display") === "contents");
			}
			reattachInheritor(cascade, element, restyle);
		}
	} else {
		dropStyle(cascade, element, restyle.notifyLayout);
		reattachInheritor(cascade, element, restyle);
	}
	forEachInheritor(element, (child) => {
		restyleInheritor(cascade, child, passesDisplay, restyle);
	});
}

function reattachInheritor(
	cascade: Cascade,
	element: Element,
	restyle: InheritedRestyle,
): void {
	restyle.restyled?.add(element);
	if (!restyle.notifyLayout) {
		return;
	}
	if (restyle.reattach || cascade.counterUsers.has(element)) {
		attachPseudoElementsToElement(cascade, element);
	} else {
		attachMarkerToElement(cascade, element);
	}
}

// Whether a rule for one of the element's pseudo-elements reads its
// siblings or children, so that it may match otherwise while the
// element's own names stay as they are.
function pseudoRulesTestSiblings(cascade: Cascade, element: Element): boolean {
	if (cascade.pseudoRulesByType.size === 0) {
		return false;
	}
	// A rule through a part reaches only an element that is one.
	if (hasAttributeByName(element, "part")) {
		return true;
	}
	const candidates = getPseudoCandidates(cascade, element).get("")!;
	// Filed with the names of the pseudo-elements, which "~" is not.
	return narrowCandidates(candidates, "~", (rule) => {
		const complex = getComplex(rule);
		return complex.host ||
			rule.scopes !== undefined ||
			isOfSlotted(rule) ||
			complex.compounds.some((_compound, index) =>
				testsSiblings(complex, index, getWrittenCompounds(complex, index)));
	}).length > 0;
}

// The last element in tree order under `node`, or `node` itself.
function lastElementUnder(node: Element): Element {
	let last = node;
	while (last.lastElementChild !== null) {
		last = last.lastElementChild as Element;
	}
	return last;
}

// The element after `node` in tree order, never leaving `root`. A walk
// rather than a query, which would build a list of the whole subtree.
function nextElementUnder(node: Element, root: Element): Element | null {
	const first = node.firstElementChild;
	if (first !== null) {
		return first as Element;
	}
	for (let at: Element | null = node; at !== null && at !== root;) {
		const next = at.nextElementSibling;
		if (next !== null) {
			return next as Element;
		}
		at = at.parentElement as Element | null;
	}
	return null;
}

function invalidateElement(cascade: Cascade, element: Element): void {
	// A style change can flip display: contents, which moves the node's
	// flat-tree BOX parent, so every box enumeration is stale. A change
	// layout sees repaints what it moves. The element's own rows repaint
	// for one it does not.
	cascade.layout.invalidateFrame(false);
	markStale(cascade, element, false);
}

// Whether the element had pseudo-element styles, which become the
// before-change styles of their transitions.
function dropPseudoStyles(cascade: Cascade, element: Element): boolean {
	const dropped = cascade.pseudoElementStyleCache.get(element);
	if (dropped === undefined) {
		return false;
	}
	for (const [name, declaration] of dropped) {
		cascade.currentDeclarations.delete(_(declaration));
		storeTransitionFallback(
			cascade,
			element,
			name,
			null,
			_(declaration).resolved,
		);
	}
	cascade.pseudoElementStyleCache.delete(element);
	return true;
}

// The style an element painted under, kept until the next frame compares
// it with the new one. A pseudo-element's style is not compared.
function recordRestyle(
	cascade: Cascade,
	element: Element,
	dropped: Slots<ComputedStyleDeclaration> | undefined,
	hadPseudoStyles: boolean,
): void {
	if (cascade.layout.built) {
		cascade.layout.restyledSinceLayout.add(element);
	}
	// Past this many, the next frame repaints whole rather than compare
	// them, and a document that never paints keeps no more.
	if (cascade.layout.restyledForPaint.size >= 256) {
		cascade.layout.restyledForPaint.clear();
		cascade.layout.invalidateFrame();
		return;
	}
	const document = getOwnerDocument(element);
	const body = document?.body as Element | null | undefined;
	if (!cascade.layout.restyledForPaint.has(element)) {
		const key = dropped && !hadPseudoStyles ? dropped.own : null;
		cascade.layout.restyledForPaint.set(element, key);
		// The root's or the body's background is the canvas's, past the rows
		// of its box, and with no style to compare it may have changed.
		if (
			key === null &&
			dropped &&
			(element === body || element === document!.documentElement)
		) {
			cascade.layout.invalidateFrame();
		}
	}
	// The body's used overflow follows the root's, whatever its own style.
	if (
		body &&
		element === document!.documentElement &&
		!cascade.layout.restyledForPaint.has(body)
	) {
		cascade.layout.restyledForPaint.set(body, cascade.getStyleKey(body));
	}
}

// A child that came or went can change what the element's other
// children match, and the element itself through :empty. Their
// descendants only follow when a sheet tests siblings outside a subject
// or inherits through one.
// Only a child a sibling-tested compound could name restyles, with its
// subtree when such a rule reaches descendants.
// The parent, and its children from `from` on, or all of them when a
// test counts from the end. `li:nth-child(2n)` and `li + li` see only
// what comes before a child, so a child appended changes none of them.
function invalidateChildren(
	cascade: Cascade,
	element: Element,
	from: Element | null | undefined,
	records: readonly MutationRecord[],
): void {
	const index = getSiblingRuleIndex(cascade, element);
	if (index !== undefined && namesSibling(index.empty, element)) {
		invalidateSibling(cascade, element);
	}
	let child = from === null || index !== undefined
		? element.firstElementChild
		: from ?? null;
	if (from !== null && index !== undefined) {
		const fromEnd = index.fromEnd;
		const counts =
			fromEnd.universal ||
			fromEnd.keys.size > 0 ||
			namesUnder(fromEnd, element);
		// The child before the earliest change, past what it added, is the
		// only one before it whose following siblings changed.
		let before: Element | null = null;
		if (hasAnyKey(index.lastChild)) {
			const added = new Set<Node>();
			for (const record of records) {
				for (const node of getAddedNodes(record)) {
					added.add(node);
				}
			}
			before = from === undefined
				? element.lastElementChild
				: from.previousElementSibling;
			while (before !== null && added.has(before)) {
				before = before.previousElementSibling;
			}
		}
		const restyle = (element: Element): void => {
			restyleSibling(
				cascade,
				index,
				element,
				namesSibling(index.fromEndDescendants, element),
			);
		};
		if (before !== null && namesSibling(index.lastChild, before as Element)) {
			restyle(before as Element);
		}
		if (!counts) {
			child = from ?? null;
		}
		for (; child && child !== from; child = child.nextElementSibling) {
			if (namesSibling(fromEnd, child as Element)) {
				restyle(child as Element);
			}
		}
	}
	// A child that could be no compound before a sibling combinator came or
	// went: the children after it test only where they stand, but for the
	// one right after the change, which has another sibling before it.
	// Reddit's feed restyled every post, with its subtree, for each post
	// it dropped, under `:not([hidden]) ~ :not([hidden])` and the like.
	const after = index !== undefined
		? getChildrenAfterChanges(index, element, records)
		: null;
	if (index !== undefined && after !== null) {
		for (; child; child = child.nextElementSibling) {
			if (after.has(child as Element)) {
				invalidateSibling(cascade, child as Element);
			} else if (namesSibling(index.structural, child as Element)) {
				restyleSibling(
					cascade,
					index,
					child as Element,
					namesSibling(index.structuralDescendants, child as Element),
				);
			}
		}
		return;
	}
	for (; child; child = child.nextElementSibling) {
		invalidateSibling(cascade, child as Element);
	}
}

// Whether the keys name anything.
function hasAnyKey(keys: SiblingKeys): boolean {
	return keys.universal ||
		keys.keys.size > 0 ||
		keys.parentKeys.size > 0 ||
		keys.ancestorKeys.size > 0;
}

// The children right after each change, whose sibling before them is now
// another, when no child that came or went could be the compound before a
// sibling combinator. Null when one could, or when where a change fell
// can't be told. A child that left may have changed since, or just before,
// so its own keys say nothing of what it was: only the parent's can rule
// it out.
function getChildrenAfterChanges(
	index: SiblingRuleIndex,
	parent: Element,
	records: readonly MutationRecord[],
): Set<Element> | null {
	const after = new Set<Element>();
	for (const record of records) {
		for (const node of getAddedNodes(record)) {
			if (
				getNodeType(node) === ELEMENT_NODE &&
				namesSibling(index.anchors, node as Element, parent)
			) {
				return null;
			}
		}
		const anchors = index.anchors;
		if (
			(anchors.universal ||
				anchors.keys.size > 0 ||
				namesUnder(anchors, parent)) &&
			getRemovedNodes(record).some((node) => getNodeType(node) === ELEMENT_NODE)
		) {
			return null;
		}
		const from = getFirstChildAfterChange(record);
		const next = getFirstChildAtOrAfter(record.nextSibling, parent);
		if (from === null || next === null) {
			return null;
		}
		for (const child of [from, next]) {
			if (child) {
				after.add(child);
			}
		}
	}
	return after;
}

// The first element child after a childList record's change, read from
// the tree the batch left, or null when that can't be told.
function getFirstChildAfterChange(
	mutation: MutationRecord,
): Element | null | undefined {
	const before = mutation.previousSibling;
	if (before === null || before.parentNode !== mutation.target) {
		return null;
	}
	for (let node = before.nextSibling; node; node = node.nextSibling) {
		if (getNodeType(node) === ELEMENT_NODE) {
			return node as Element;
		}
	}
	return undefined;
}

// The first element child at or after `node`, undefined when there is
// none, and null when `node` is no longer the parent's.
function getFirstChildAtOrAfter(
	node: Node | null,
	parent: Element,
): Element | null | undefined {
	if (node !== null && node.parentNode !== parent) {
		return null;
	}
	for (let at = node; at !== null; at = at.nextSibling) {
		if (getNodeType(at) === ELEMENT_NODE) {
			return at as Element;
		}
	}
	return undefined;
}

function earlierChild(
	a: Element | null | undefined,
	b: Element | null | undefined,
): Element | null | undefined {
	if (a === null || b === null) {
		return null;
	}
	if (a === undefined || b === undefined) {
		return a ?? b;
	}
	return a.compareDocumentPosition(b) & 4 ? a : b;
}

// `:focus ~ .card` and `:hover + label` match siblings AFTER the element
// whose state changed, and their cached styles know nothing of it.
// With `targets`, only the siblings that have one's keys.
function invalidateLaterSiblings(
	cascade: Cascade,
	element: Element,
	targets: readonly RequiredKeys[] | null = null,
): void {
	if (!getSiblingRuleIndex(cascade, element)?.reachesSiblings) {
		return;
	}
	for (
		let sibling = element.nextElementSibling;
		sibling;
		sibling = sibling.nextElementSibling
	) {
		if (
			targets === null ||
			targets.some((keys) => hasRequiredKeys(sibling!, keys))
		) {
			invalidateSibling(cascade, sibling);
		}
	}
}

function invalidateSibling(cascade: Cascade, element: Element): void {
	const index = getSiblingRuleIndex(cascade, element);
	if (index === undefined || !namesSibling(index.tested, element)) {
		return;
	}
	restyleSibling(
		cascade,
		index,
		element,
		namesSibling(index.descendants, element),
	);
}

// A sibling-tested compound could name the element, whose own names are
// as they were: it is matched again, and restyles when that comes to
// another style. With `under`, a rule of such a compound reaches what is
// under the element, by selecting there or through what the element
// passes down.
function restyleSibling(
	cascade: Cascade,
	index: SiblingRuleIndex,
	element: Element,
	under: boolean,
): void {
	if (under && namesSibling(index.selectsUnder, element)) {
		invalidateSubtree(cascade, element);
	} else {
		restyleInherited(cascade, element, {soft: true, under});
	}
}

interface SiblingRuleIndex {
	// Whether a selector can reach OUTSIDE a mutated element's subtree, to
	// its following siblings. The string tests are deliberately loose. A
	// false positive only widens the rebuild.
	reachesSiblings: boolean;
	// The elements a sibling-tested compound could name, so a change among
	// an element's children restyles only the children such a compound
	// could name. Of those, the ones whose subtree restyles with them: the
	// compound is not the subject, or its rule sets a property descendants
	// inherit. And the ones a rule counting from the end tests, as
	// :last-child does, whose match changes when a child after them comes
	// or goes.
	tested: SiblingKeys;
	descendants: SiblingKeys;
	// Of those, the ones a rule selects under, where the rest only pass
	// down what the rule declares.
	selectsUnder: SiblingKeys;
	fromEnd: SiblingKeys;
	// Compounds testing only whether nothing follows them, :last-child and
	// :only-child: of the children before a change, only the one right
	// before it can change.
	lastChild: SiblingKeys;
	// Of the compounds counting from the end, those whose subtree restyles
	// with them.
	fromEndDescendants: SiblingKeys;
	// Of those, the ones tested by where they stand among their siblings,
	// as :first-child and :nth-child() test, or by an argument reading
	// them, and the ones of those whose subtree restyles with them. Every
	// other compound is tested through a sibling combinator, and a child
	// that comes or goes changes it only if it could be the compound
	// before that combinator, which `anchors` describes, or if it comes
	// right after the change.
	structural: SiblingKeys;
	structuralDescendants: SiblingKeys;
	anchors: SiblingKeys;
	// The class, id and attribute keys of every compound before a sibling
	// combinator, the `.on` of `.on ~ .light`, whose change on one element
	// changes what its later siblings match. Universal when that can't be
	// told from keys: one with a pseudo-class the keys do not decide, or an
	// `of S` that counts siblings. With a pseudo-class a state attribute
	// flips, as :checked, any such attribute is a key.
	anchorKeys: Set<string>;
	anchorsUniversal: boolean;
	anchorStates: boolean;
	// For each rule that counts siblings `of S`, what it requires above the
	// siblings counted: any attribute may be one S reads, but only on an
	// element with those above it.
	anchorsUnder: Uint32Array[];
	// Whether a rule counts `of S` from the end, so that a change to one
	// sibling changes what those before it match too.
	anchorsFromEnd: boolean;
	// What a compound testing :empty could name, the one test of an
	// element its children coming or going can change.
	empty: SiblingKeys;
}

// The index of the tree whose rules could match the element: its shadow
// root's, or the document's. The UA sheet's rules match in every tree, so
// each tree's index starts from theirs.
function getSiblingRuleIndex(
	cascade: Cascade,
	element: Element,
): SiblingRuleIndex | undefined {
	const root = element.getRootNode();
	return cascade.summary.siblingRuleIndexes.get(
		isShadowRoot(root) ? root : cascade.document,
	) ?? cascade.summary.uaSiblingRuleIndex;
}

function getOrCreateSiblingRuleIndex(
	cascade: Cascade,
	scope: Node | undefined,
): SiblingRuleIndex {
	const key = scope ?? cascade.document;
	let index = cascade.summary.siblingRuleIndexes.get(key);
	if (index === undefined) {
		const ua = cascade.summary.uaSiblingRuleIndex;
		index = copySiblingRuleIndex(ua);
		cascade.summary.siblingRuleIndexes.set(key, index);
	}
	return index;
}

function copySiblingRuleIndex(
	index: SiblingRuleIndex | undefined,
): SiblingRuleIndex {
	return {
		reachesSiblings: index?.reachesSiblings ?? false,
		tested: copySiblingKeys(index?.tested),
		descendants: copySiblingKeys(index?.descendants),
		selectsUnder: copySiblingKeys(index?.selectsUnder),
		fromEnd: copySiblingKeys(index?.fromEnd),
		lastChild: copySiblingKeys(index?.lastChild),
		fromEndDescendants: copySiblingKeys(index?.fromEndDescendants),
		structural: copySiblingKeys(index?.structural),
		structuralDescendants: copySiblingKeys(index?.structuralDescendants),
		anchors: copySiblingKeys(index?.anchors),
		anchorKeys: new Set(index?.anchorKeys),
		anchorsUniversal: index?.anchorsUniversal ?? false,
		anchorStates: index?.anchorStates ?? false,
		anchorsUnder: [...index?.anchorsUnder ?? []],
		anchorsFromEnd: index?.anchorsFromEnd ?? false,
		empty: copySiblingKeys(index?.empty),
	};
}

// The tag, class, id and attribute keys an element a compound names must
// have one of, or that its parent must have one of, as `.list >
// :not(:last-child)` names only children of `.list`. Universal when the
// compound could name any element.
interface SiblingKeys {
	keys: KeySet;
	parentKeys: KeySet;
	universal: boolean;
	// Keys some ancestor of the parent has, for a compound whose nearest
	// written relation above is a descendant combinator.
	ancestorKeys: KeySet;
}

// Keys written `tag`, `.class`, `#id` and `[attribute]`, held by kind
// without the mark, so an element is looked up by its own names.
interface KeySet {
	tags: Set<string>;
	classes: Set<string>;
	ids: Set<string>;
	attributes: Set<string>;
	size: number;
}

function copyKeySet(keys: KeySet | undefined): KeySet {
	return {
		tags: new Set(keys?.tags),
		classes: new Set(keys?.classes),
		ids: new Set(keys?.ids),
		attributes: new Set(keys?.attributes),
		size: keys?.size ?? 0,
	};
}

function addKey(keys: KeySet, key: string): void {
	const kind = key[0];
	const set = kind === "."
		? keys.classes
		: kind === "#" ? keys.ids : kind === "[" ? keys.attributes : keys.tags;
	const name = set === keys.tags
		? key
		: set === keys.attributes ? key.slice(1, -1) : key.slice(1);
	if (!set.has(name)) {
		set.add(name);
		keys.size++;
	}
}

function copySiblingKeys(keys: SiblingKeys | undefined): SiblingKeys {
	return {
		keys: copyKeySet(keys?.keys),
		parentKeys: copyKeySet(keys?.parentKeys),
		universal: keys?.universal ?? false,
		ancestorKeys: copyKeySet(keys?.ancestorKeys),
	};
}

// Whether an attribute change could change what a sibling-tested
// compound makes of the element, and so what its later siblings match.
// Only a class, id or attribute such a compound names can: `.on ~ .light`
// cares about `on`, and `summary:first-of-type` about no attribute at all.
function changeReachesLaterSiblings(
	cascade: Cascade,
	index: SiblingRuleIndex | undefined,
	element: Element,
	attributeName: string,
	oldValue: string | null,
): boolean {
	if (index === undefined || !index.reachesSiblings) {
		return false;
	}
	if (
		index.anchorsUniversal ||
		(index.anchorStates && CSSValues.isStateAttribute(attributeName))
	) {
		return true;
	}
	if (index.anchorsUnder.length > 0) {
		const filter = getAncestorFilter(cascade, element);
		if (index.anchorsUnder.some((bits) => hasAncestorBits(filter, bits))) {
			return true;
		}
	}
	const keys = index.anchorKeys;
	if (attributeName === "class") {
		// `[class*="on"] ~ p` reads every class.
		if (keys.has("[class]")) {
			return true;
		}
		const before = getValueTokens(oldValue ?? "");
		const after = getClassTokens(element);
		for (const token of before) {
			if (!after.has(token) && keys.has(`.${token}`)) {
				return true;
			}
		}
		for (const token of after) {
			if (!before.has(token) && keys.has(`.${token}`)) {
				return true;
			}
		}
		return false;
	}
	if (attributeName === "id") {
		const id = getAttributeValue(element, "id");
		return (oldValue !== null && keys.has(`#${oldValue}`)) ||
			(id !== null && keys.has(`#${id}`)) ||
			keys.has("[id]");
	}
	const local = attributeName.slice(attributeName.indexOf(":") + 1);
	return keys.has(`[${local}]`) || keys.has(`[${toASCIILowercase(local)}]`);
}

// Whether a compound the keys describe could name the element.
// As a child of `parent`, the element's own unless a batch moved it on.
function namesSibling(
	keys: SiblingKeys,
	element: Element,
	parent: Element | null = element.parentElement,
): boolean {
	if (keys.universal || hasSiblingKey(keys.keys, element)) {
		return true;
	}
	return parent !== null && namesUnder(keys, parent);
}

// Whether the keys could name a child of `parent` through the parent or
// its ancestors.
function namesUnder(keys: SiblingKeys, parent: Element): boolean {
	if (keys.parentKeys.size > 0 && hasSiblingKey(keys.parentKeys, parent)) {
		return true;
	}
	if (keys.ancestorKeys.size > 0) {
		for (
			let ancestor: Element | null = parent;
			ancestor !== null;
			ancestor = ancestor.parentElement
		) {
			if (hasSiblingKey(keys.ancestorKeys, ancestor)) {
				return true;
			}
		}
	}
	return false;
}

function hasSiblingKey(keys: KeySet, element: Element): boolean {
	if (keys.size === 0) {
		return false;
	}
	if (keys.tags.size > 0 && keys.tags.has(getLocalName(element))) {
		return true;
	}
	if (keys.classes.size > 0) {
		for (const name of getClassTokens(element)) {
			if (keys.classes.has(name)) {
				return true;
			}
		}
	}
	if (keys.ids.size > 0) {
		const id = getAttributeValue(element, "id");
		if (id !== null && keys.ids.has(id)) {
			return true;
		}
	}
	if (keys.attributes.size > 0) {
		const attributes = getAttributeList(element);
		for (let index = 0; index < attributes.length; index++) {
			const name = attributes[index]._qualifiedName;
			if (keys.attributes.has(name.slice(name.indexOf(":") + 1))) {
				return true;
			}
		}
	}
	return false;
}

/**
 * What a control is drawn with (css-ui-4 §7.2). "native" is the look the
 * default sheet gives it, "primitive" what appearance: none leaves, and
 * "devolved" a control the page gave a border or a background of its
 * own. Null for an element that is no control.
 */
export type UsedAppearance = "native" | "devolved" | "primitive";

// The controls that can have a native appearance (HTML §15.5.1), and
// whether a border or background from the page takes it away. HTML has
// meter and progress devolve too. Here they keep their bars, as a
// checkbox keeps its mark, until appearance: none.
function getWidgetKind(element: Element): "devolves" | "keeps" | null {
	if (getNamespace(element) !== HTML_NAMESPACE) {
		return null;
	}
	switch (getLocalName(element)) {
		case "button":
		case "select":
		case "textarea":
			return "devolves";
		case "meter":
		case "progress":
			return "keeps";
		case "input": {
			const type = toASCIILowercase(getAttributeValue(element, "type") ?? "");
			return type === "checkbox" || type === "radio" || type === "range"
				? "keeps"
				: "devolves";
		}
		default:
			return null;
	}
}

// css-ui-4 §7.2.1. A block holds a shorthand, `all` included, as the
// longhands it sets.
const APPEARANCE_DISABLING = new Set([
	"background-color",
	"background-image",
	"background-attachment",
	"background-position",
	"background-position-x",
	"background-position-y",
	"background-clip",
	"background-origin",
	"background-size",
	"border-image-source",
	"border-image-slice",
	"border-image-width",
	"border-image-outset",
	"border-image-repeat",
	"border-top-left-radius",
	"border-top-right-radius",
	"border-bottom-right-radius",
	"border-bottom-left-radius",
	"border-start-start-radius",
	"border-start-end-radius",
	"border-end-start-radius",
	"border-end-end-radius",
]);
for (
	const side of [
		"top",
		"right",
		"bottom",
		"left",
		"block-start",
		"block-end",
		"inline-start",
		"inline-end",
	]
) {
	for (const part of ["color", "style", "width"]) {
		APPEARANCE_DISABLING.add(`border-${side}-${part}`);
	}
}

const NOT_DISABLING = 0;
const DISABLING = 1;
const DISABLING_WITH_REVERT = 2;
const disablingBlocks = new WeakMap<object, number>();

function getBlockDisabling(block: CSSValues.DeclarationBlock): number {
	let disabling = disablingBlocks.get(block);
	if (disabling === undefined) {
		disabling = NOT_DISABLING;
		for (const name in block.declarations) {
			if (!APPEARANCE_DISABLING.has(name)) {
				continue;
			}
			if (isRevert(block.declarations[name])) {
				disabling = DISABLING_WITH_REVERT;
				break;
			}
			disabling = DISABLING;
		}
		disablingBlocks.set(block, disabling);
	}
	return disabling;
}

function isRevert(value: string): boolean {
	const keyword = toASCIILowercase(value.trim());
	return keyword === "revert" || keyword === "revert-layer";
}

// Whether the page's own declarations, cascaded among themselves, leave
// a value for a property that disables native appearance, once a revert
// has gone back to the user agent's and a revert-layer to the layer
// before (css-ui-4 §7.2.1). The value itself is not looked at.
function disablesNativeAppearance(
	rules: readonly ParsedCSSRule[],
	inline: CSSValues.DeclarationBlock,
): boolean {
	let reverts = false;
	let disables = false;
	const blocks: Array<{block: CSSValues.DeclarationBlock; layer: number}> = [];
	for (let index = 0; index < rules.length; index++) {
		const rule = rules[index];
		if (rule.origin !== "author") {
			continue;
		}
		const disabling = getBlockDisabling(rule.block);
		if (disabling !== NOT_DISABLING) {
			disables = true;
			reverts ||= disabling === DISABLING_WITH_REVERT;
			blocks.push({block: rule.block, layer: rule.layerRank});
		}
	}
	const disabling = getBlockDisabling(inline);
	if (disabling !== NOT_DISABLING) {
		disables = true;
		reverts ||= disabling === DISABLING_WITH_REVERT;
		// A style attribute is above every layer.
		blocks.push({block: inline, layer: Infinity});
	}
	if (!disables || !reverts) {
		return disables;
	}
	// Each property's declarations, later ones winning as the rules are
	// ordered, an important one over a normal one and from the earliest
	// layer first.
	const declared = new Map<
		string,
		Array<{value: string; rank: number; layer: number; important: boolean}>
	>();
	for (let order = 0; order < blocks.length; order++) {
		const {block, layer} = blocks[order];
		for (const name in block.declarations) {
			const important = block.important[name] === true;
			if (!APPEARANCE_DISABLING.has(name)) {
				continue;
			}
			let list = declared.get(name);
			if (list === undefined) {
				declared.set(name, (list = []));
			}
			list.push({
				value: toASCIILowercase(block.declarations[name].trim()),
				important,
				layer,
				rank: important
					? (layer === Infinity ? 3e9 : 2e9 - layer)
					: layer === Infinity ? 1e9 : layer,
			});
		}
	}
	for (const list of declared.values()) {
		let from = list;
		while (from.length > 0) {
			let winner = from[0];
			for (let index = 1; index < from.length; index++) {
				if (from[index].rank >= winner.rank) {
					winner = from[index];
				}
			}
			if (winner.value === "revert") {
				break;
			}
			if (winner.value !== "revert-layer") {
				return true;
			}
			const {layer, important} = winner;
			from = from.filter((each) =>
				each.layer !== layer || each.important !== important);
		}
	}
	return false;
}

/** The appearance a control is drawn with, or null for what is none. */
export function getUsedAppearance(element: Element): UsedAppearance | null {
	const kind = getWidgetKind(element);
	if (kind === null) {
		return null;
	}
	const document = getOwnerDocument(element);
	const cascade = document ? documentCascades.get(document) : undefined;
	if (cascade === undefined) {
		return null;
	}
	settleAbove(cascade, element);
	let used = cascade.usedAppearances.get(element);
	if (used !== undefined) {
		return used;
	}
	// A rule that tests the answer is not among the rules that decide it.
	if (cascade.resolvingAppearances.has(element)) {
		return null;
	}
	parseStylesheetsIfStale(cascade);
	cascade.resolvingAppearances.add(element);
	if (import.meta.litest) {
		if (cascade.trace !== null) {
			cascade.trace.reads?.push(element, "appearance");
		}
	}
	let rules: ParsedCSSRule[];
	try {
		rules = getMatchingRules(cascade, element);
	} finally {
		cascade.resolvingAppearances.delete(element);
		if (import.meta.litest) {
			if (cascade.trace !== null) {
				cascade.trace.reads?.push(element, "appearance read");
			}
		}
	}
	const read = (): string => _(new ComputedStyleDeclaration(element, rules))
		._computedValue("appearance");
	const appearance = isInRealm(null) ? read() : runInRealm(null, read);
	// A button with nothing in it keeps its brackets, as an image the
	// terminal cannot draw keeps its alt text.
	used = appearance === "none"
		? "primitive"
		: kind === "devolves" &&
				!isBlankButton(element) &&
				disablesNativeAppearance(rules, readInlineBlock(element))
		? "devolved"
		: "native";
	cascade.usedAppearances.set(element, used);
	if (isBlankButton(element)) {
		blankAppearances.add(element);
	} else {
		blankAppearances.delete(element);
	}
	return used;
}

setUsedAppearanceReader(getUsedAppearance);

// What the terminal paints. A page rule that tests focus and sets one of
// these shows the focus itself. A box-shadow ring, a transform or an
// opacity is not drawn, so a page that shows focus only by those keeps
// the outline.
const FOCUS_PAINTED =
	/^(?:color|background(?:-color|-image)?|border(?:-[a-z-]+)?|outline(?:-[a-z-]+)?|text-decoration(?:-[a-z-]+)?|font-weight|font-style)$/;

const FOCUS_PSEUDO_CLASSES =
	new Set(["focus", "focus-visible", "focus-within"]);

// Whether a rule's selector tests focus, and its block sets something the
// terminal paints.
const showsFocus = new WeakMap<ParsedCSSRule, boolean>();

function ruleShowsFocus(rule: ParsedCSSRule): boolean {
	let shows = showsFocus.get(rule);
	if (shows === undefined) {
		const complex = getComplex(rule);
		shows =
			complex.pseudoElement === null &&
			complex.compounds.some((_compound, index) =>
				getPseudoClassNames(getWrittenCompounds(complex, index))
					.some((name) => FOCUS_PSEUDO_CLASSES.has(name))) &&
			Object.keys(rule.block.declarations)
				.some((property) => FOCUS_PAINTED.test(property));
		showsFocus.set(rule, shows);
	}
	return shows;
}

const checkingFocusStyle = new Set<Element>();

/**
 * Whether a page rule that tests focus matches the element and sets
 * something the terminal paints: the page shows the element's focus, and
 * the default sheet's outline gives way to it.
 */
export function hasPageFocusStyle(element: Element): boolean {
	const document = getOwnerDocument(element);
	const cascade = document ? documentCascades.get(document) : undefined;
	if (cascade === undefined || checkingFocusStyle.has(element)) {
		return false;
	}
	parseStylesheetsIfStale(cascade);
	const root = element.getRootNode();
	const host = isShadowRoot(root) ? root.host : null;
	checkingFocusStyle.add(element);
	try {
		const {rules} = getCandidateRules(cascade, element, host);
		for (const rule of rules) {
			if (
				rule.origin === "author" &&
				ruleShowsFocus(rule) &&
				isRuleMatch(element, rule, root as unknown as Node)
			) {
				return true;
			}
		}
		return false;
	} finally {
		checkingFocusStyle.delete(element);
	}
}

setPageFocusStyleReader(hasPageFocusStyle);

const WIDGET_SELECTOR = "button, input, select, textarea, meter, progress";

// A control whose used appearance changed is drawn by other rules: its
// own, its pseudo-elements' and those of the parts inside it. A change
// that seemed to touch paint alone, a background from the page, moves
// boxes when the brackets it replaces go.
function settleAppearances(cascade: Cascade): void {
	const before = cascade.appearancesBefore;
	if (before === null && cascade.staleAppearances.size === 0) {
		return;
	}
	const stale = [...cascade.staleAppearances];
	cascade.staleAppearances.clear();
	cascade.appearancesBefore = null;
	// The first layout builds every box from the styles as they are.
	if (!cascade.layout.built) {
		return;
	}
	if (before !== null) {
		const roots: ParentNode[] = [cascade.document, ...cascade.shadowRoots];
		for (const root of roots) {
			for (const control of root.querySelectorAll(WIDGET_SELECTOR)) {
				const was = before.get(control);
				if (was !== undefined) {
					stale.push([control, was]);
				}
			}
		}
	}
	for (const [control, was] of stale) {
		if (!control.isConnected || getUsedAppearance(control) === was) {
			continue;
		}
		markStale(cascade, control);
		attachPseudoElementsToElement(cascade, control);
		const shadow = getShadowRoot(control);
		if (shadow !== null) {
			for (const part of shadow.querySelectorAll("*")) {
				markStale(cascade, part);
				attachPseudoElementsToElement(cascade, part);
			}
		}
		cascade.layout.invalidateFrame();
	}
}

// The element's style is dropped before it is next read, whatever its
// rules come to. Layout, paint and the counters hear of it now.
function markStale(
	cascade: Cascade,
	element: Element,
	notifyLayout = true,
): void {
	const style = cascade.computedStyleCache.get(element);
	// Layout has read the styles of the pass it is in.
	if (style === undefined || cascade.layout.inPass) {
		if (import.meta.litest) {
			cascade.replacing++;
		}
		try {
			dropStyle(cascade, element, notifyLayout);
		} finally {
			if (import.meta.litest) {
				cascade.replacing--;
			}
		}
		return;
	}
	if (notifyLayout) {
		cascade.layout.styleInvalidated(element);
	}
	if (import.meta.litest) {
		if (cascade.trace !== null) {
			cascade.trace.restyled.add(element);
		}
	}
	recordRestyle(
		cascade,
		element,
		style,
		cascade.pseudoElementStyleCache.has(element),
	);
	const waiting = cascade.unsettled.get(element);
	if (waiting === undefined) {
		cascade.unsettled.set(element, {
			since: cascade.batching ? cascade.changedSince : ++cascade.revision,
			under: false,
			stale: true,
			notified: notifyLayout,
			notifyLayout,
			boxes: false,
		});
	} else {
		waiting.stale = true;
		waiting.notified ||= notifyLayout;
	}
	forgetLastRead(element);
	cascade.hasResults = null;
	cascade.counterSets.delete(element);
	cascade.counterEnds.delete(element);
	cascade.listNumberings.delete(element);
	const parent = element.parentElement;
	if (parent) {
		cascade.listNumberings.delete(parent);
	}
	noteRestyledCounters(cascade, element);
}

function dropStyle(
	cascade: Cascade,
	element: Element,
	notifyLayout = true,
): void {
	if (import.meta.litest) {
		if (cascade.replacing === 0) {
			throw createInvariantError(
				`A style was dropped outside a replacement: <${
					getLocalName(element)
				}>`,
			);
		}
	}
	if (import.meta.litest) {
		// One left stale was counted as it was left.
		if (
			cascade.trace !== null &&
			cascade.computedStyleCache.has(element) &&
			!cascade.unsettled.get(element)?.stale
		) {
			cascade.trace.restyled.add(element);
		}
	}
	// Layout heard of a style left stale as it was left.
	let notified = false;
	const waiting = cascade.unsettled.get(element);
	if (waiting !== undefined && waiting.stale) {
		notified = waiting.notified;
		if (waiting.under) {
			waiting.stale = false;
		} else {
			cascade.unsettled.delete(element);
		}
	}
	// Layout measured the element under the style being dropped, and is
	// told unless the caller knows nothing layout reads changed.
	if (notifyLayout && !notified) {
		cascade.layout.styleInvalidated(element);
	}
	// A computed style an author still holds is the one this cache handed
	// out, so it is told the cascade changed rather than merely dropped.
	const dropped = cascade.computedStyleCache.get(element);
	recordRestyle(
		cascade,
		element,
		dropped,
		cascade.pseudoElementStyleCache.has(element),
	);
	if (dropped) {
		cascade.currentDeclarations.delete(dropped);
		storeTransitionFallback(
			cascade,
			element,
			"",
			dropped.own,
			dropped.resolved,
		);
	}
	cascade.computedStyleCache.delete(element);
	forgetLastRead(element);
	cascade.hasResults = null;
	const appearance = cascade.usedAppearances.get(element);
	if (appearance !== undefined) {
		cascade.usedAppearances.delete(element);
		if (!cascade.staleAppearances.has(element)) {
			cascade.staleAppearances.set(element, appearance);
		}
	}
	dropPseudoStyles(cascade, element);
	cascade.counterSets.delete(element);
	cascade.counterEnds.delete(element);
	cascade.listNumberings.delete(element);
	const parent = element.parentElement;
	if (parent) {
		cascade.listNumberings.delete(parent);
		// A list's gutter is as wide as its items' markers, which a restyle
		// of an item can change where a rule styles them.
		if (
			(notifyLayout || notified) &&
			cascade.summary.markerRulesExist &&
			isListElement(parent) &&
			cascade.computedStyleCache.has(parent)
		) {
			dropStyle(cascade, parent);
		}
	}
	noteRestyledCounters(cascade, element);
}

// Properties the painter reads and layout never does. A rule declaring
// only these moves nothing when it starts or stops matching.
const PAINT_ONLY_PROPERTIES = new Set([
	"color",
	"background",
	"background-color",
	"background-image",
	"background-position",
	"background-position-x",
	"background-position-y",
	"background-repeat",
	"background-size",
	"background-attachment",
	"background-clip",
	"background-origin",
	"border-color",
	"border-top-color",
	"border-right-color",
	"border-bottom-color",
	"border-left-color",
	"border-block-color",
	"border-inline-color",
	"outline",
	"outline-color",
	"outline-style",
	"outline-width",
	"outline-offset",
	"text-decoration",
	"text-decoration-line",
	"text-decoration-color",
	"text-decoration-style",
	"text-decoration-thickness",
	"font-weight",
	"font-style",
	"caret-color",
	"accent-color",
	"cursor",
	"visibility",
	"opacity",
	"user-select",
	"pointer-events",
]);

function isPaintOnlyProperty(property: string): boolean {
	return PAINT_ONLY_PROPERTIES.has(property);
}

// Whether every rule an attribute change can turn on or off declares
// paint properties only. The style attribute can declare anything; a
// key no rule tests changes nothing at all.
// Only a property that inherits, or display or all, which reshape the
// children, can change a descendant's style. A height or a margin
// written inline changes the element alone.
function inlineChangeReachesDescendants(
	before: string,
	after: string,
): boolean {
	const read = (text: string): Map<string, string> => {
		const values = new Map<string, string>();
		for (const declaration of CSSValues.parseDeclarationText(text)) {
			values.set(
				declaration.name,
				`${declaration.value}${declaration.important ? "!" : ""}`,
			);
		}
		return values;
	};
	const was = read(before);
	const now = read(after);
	for (const property of new Set([...was.keys(), ...now.keys()])) {
		if (was.get(property) === now.get(property)) {
			continue;
		}
		if (
			property === "all" ||
			property === "display" ||
			CSSValues.isInheritedProperty(property)
		) {
			return true;
		}
	}
	return false;
}

function isPaintOnlyChange(
	cascade: Cascade,
	element: Element,
	name: string,
	oldValue: string | null,
): boolean {
	if (
		name === "style" ||
		isLayoutHintAttribute(element, name) ||
		(cascade.summary.reachingStates && CSSValues.isStateAttribute(name))
	) {
		return false;
	}
	if (cascade.summary.attributesBeyondPaint.has(name)) {
		return false;
	}
	if (name === "class") {
		if (oldValue !== null) {
			for (const token of getValueTokens(oldValue)) {
				if (!classPaintsOnly(cascade, token)) {
					return false;
				}
			}
		}
		for (const token of getClassTokens(element)) {
			if (!classPaintsOnly(cascade, token)) {
				return false;
			}
		}
	} else if (name === "id") {
		const id = getAttributeValue(element, "id");
		return idPaintsOnly(cascade, oldValue) && idPaintsOnly(cascade, id);
	}
	return true;
}

function classPaintsOnly(cascade: Cascade, token: string): boolean {
	return token === "" || !cascade.summary.classesBeyondPaint.has(token);
}

function idPaintsOnly(cascade: Cascade, id: string | null): boolean {
	return id === null || id === "" || !cascade.summary.idsBeyondPaint.has(id);
}

// The list's padding-left is a function of its items' markers and
// their ordinals. Only the NEAREST list is affected. See
// mutationChangesListItems for why this lives in the cascade.
function invalidateEnclosingList(
	cascade: Cascade,
	mutation: MutationRecord,
): void {
	const target = mutation.target;
	let element: Element | null =
		getNodeType(target) ===
		cascade.window.Node.ELEMENT_NODE
			? (target as Element)
			: target.parentElement;

	for (; element; element = element.parentElement) {
		if (!isListElement(element)) {
			continue;
		}
		if (!couldChangeMarkers(element, mutation)) {
			return;
		}

		markStale(cascade, element);
		cascade.layout.invalidate(element);
		for (const item of Array.from(element.children)) {
			markStale(cascade, item);
		}
		return;
	}
}

// Whether a list's markers, and so its gutter, can be what the change
// touched: an item has a marker, or one came or went that has or could
// have one. A list of results styled as blocks has none to renumber,
// and restyling all of it for each item added cost a page its frames.
function couldChangeMarkers(list: Element, mutation: MutationRecord): boolean {
	for (const item of list.children) {
		if (pseudoElement(item, "::marker") !== null) {
			return true;
		}
	}
	for (const nodes of [getAddedNodes(mutation), getRemovedNodes(mutation)]) {
		for (const node of nodes) {
			if (getNodeType(node) !== ELEMENT_NODE) {
				continue;
			}
			const element = node as Element;
			if (
				pseudoElement(element, "::marker") !== null ||
				holdsListItem(element) ||
				(element.isConnected &&
					getComputedValue(element, "display").includes("list-item"))
			) {
				return true;
			}
		}
	}
	return false;
}

// Every style cached against the previous rule set is dropped. A
// declaration built before this parse was resolved against rules that
// no longer describe the cascade, and nothing else would tell it.
function parseStylesheets(cascade: Cascade): void {
	// Materializing a sheet's rules notifies the sheet once per rule, and
	// each notification asked for a parse from inside this one. The parse
	// under way reads those rules itself.
	if (cascade.parsing) {
		return;
	}
	cascade.parsing = true;
	try {
		parseStylesheetsNow(cascade);
	} finally {
		cascade.parsing = false;
	}
}

function parseStylesheetsNow(cascade: Cascade): void {
	const outer = sharedSheetTrees;
	sharedSheetTrees ??= new Map();
	try {
		parseAllStylesheets(cascade);
	} finally {
		sharedSheetTrees = outer;
	}
}

const rankedLayers = new WeakMap<Cascade, string>();

function parseAllStylesheets(cascade: Cascade): void {
	const document = cascade.document;
	cascade.parsedRules = [];
	cascade.scopedTrees = new WeakSet();
	rankedLayers.delete(cascade);
	cascade.summary = createRuleSummary();
	cascade.sharedRoot = new Map();
	cascade.passedTokens = new Map();
	cascade.pseudoRulesByType = new Map();
	cascade.pseudoSubjectTags = undefined;
	forgetHasAnswers(cascade);
	cascade.stylesheetsDirty = false;
	cascade.appendedRules = [];
	cascade.ruleOrders = new WeakMap();
	cascade.lastOrder = 0;
	cascade.layerPaths = [];
	cascade.anonymousLayers = 0;
	takeStyleTrees(document as unknown as DOMDocument);

	// Origin ordering, not source order, keeps the UA sheet beneath every
	// author rule.
	readingOtherUASheet = !hasOwnUASheet(cascade);
	try {
		parseStyleSheet(
			cascade,
			getUserAgentSheet(cascade.userAgentStyles),
			undefined,
			true,
		);
	} finally {
		readingOtherUASheet = false;
	}
	parseStyleSheet(
		cascade,
		getSharedUASheet(UA_CONTROL_STYLES),
		undefined,
		true,
	);
	const uaIndex = cascade.summary.siblingRuleIndexes.get(document);
	if (uaIndex !== undefined) {
		cascade.summary.uaSiblingRuleIndex = copySiblingRuleIndex(uaIndex);
	}

	cascade.documentSheets = getDocumentStyleSheets(document);
	for (const sheet of cascade.documentSheets) {
		parseDocumentSheet(cascade, sheet);
	}
	// Every root's sheets are read below.
	cascade.rootsPending = null;

	// Disconnected roots parse too. attach-populate-connect is the standard
	// order, and a scope-gated rule matches nothing until its tree renders.
	for (const root of cascade.shadowRoots) {
		parseRootSheets(cascade, root);
	}

	const layerRanks = rankLayers(cascade);
	for (const rule of cascade.parsedRules) {
		rule.layerRank = rule.layer === null
			? cascade.unlayeredRank
			: (layerRanks.get(rule.layer) ?? cascade.unlayeredRank);
	}

	sortRulesForCascade(cascade);
	dropCache(cascade);
	cascade.boxesPredateParse = cascade.layout.built;
	// Only now, because invalidated layout re-derives boxes by asking the
	// cascade for display, and the result must come from the rules just
	// parsed.
	cascade.layout.invalidate();
	attachPseudoElements(cascade);
}

// Origin first (UA below every author rule, later wins), then layer,
// then specificity, then the order the rules were read in, which a stable
// sort keeps, where every document sheet comes before every shadow
// tree's, even one appended after the trees' were read.
function compareRules(a: ParsedCSSRule, b: ParsedCSSRule): number {
	if ((a.origin === "ua") !== (b.origin === "ua")) {
		return a.origin === "ua" ? -1 : 1;
	}
	if (a.layerRank !== b.layerRank) {
		return a.layerRank - b.layerRank;
	}
	if (getComplex(a).specificity !== getComplex(b).specificity) {
		return getComplex(a).specificity - getComplex(b).specificity;
	}
	if ((a.scope === undefined) !== (b.scope === undefined)) {
		return a.scope === undefined ? -1 : 1;
	}
	return 0;
}

function sortRulesForCascade(cascade: Cascade): void {
	cascade.rulesAppended = false;
	cascade.parsedRules.sort(compareRules);
	fileRulesByPseudoElement(cascade);
}

// The rules from `start` on were read after the rest, which are in
// cascade order and ranked as they were, so only they are sorted, and
// they are merged in after any earlier rule they tie with.
function fileFreshRules(
	cascade: Cascade,
	start: number,
	compare = compareRules,
): void {
	const rules = cascade.parsedRules;
	// The merge below needs the rules before `start` in cascade order. A
	// stable sort keeps what ties in the order it has.
	if (cascade.rulesAppended) {
		cascade.rulesAppended = false;
		const head = rules.slice(0, start).sort(compareRules);
		for (let at = 0; at < start; at++) {
			rules[at] = head[at];
		}
		ruleIndexes.delete(cascade);
	}
	const fresh = rules.slice(start).sort(compare);
	// The old position each fresh rule goes in before: past every earlier
	// rule it ties with.
	const at = new Int32Array(fresh.length);
	let from = 0;
	for (let order = 0; order < fresh.length; order++) {
		let low = from;
		let high = start;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (compare(rules[middle], fresh[order]) <= 0) {
				low = middle + 1;
			} else {
				high = middle;
			}
		}
		at[order] = from = low;
	}
	const merged: ParsedCSSRule[] = [];
	let taken = 0;
	for (let order = 0; order < fresh.length; order++) {
		while (taken < at[order]) {
			merged.push(rules[taken++]);
		}
		merged.push(fresh[order]);
	}
	while (taken < start) {
		merged.push(rules[taken++]);
	}
	const index = ruleIndexes.get(cascade);
	if (index !== undefined && index.rules === rules && index.length === start) {
		shiftRuleIndex(index, merged, fresh, at);
	}
	cascade.parsedRules = merged;
	filePseudoRules(cascade, fresh, compare);
}

// Only the lists the fresh rules join, in cascade order, are merged
// again.
function filePseudoRules(
	cascade: Cascade,
	fresh: readonly ParsedCSSRule[],
	compare: (a: ParsedCSSRule, b: ParsedCSSRule) => number,
): void {
	const freshByType = new Map<string, ParsedCSSRule[]>();
	for (const rule of fresh) {
		const pseudoElement = getPseudoElement(rule);
		if (pseudoElement !== undefined) {
			const byType = freshByType.get(pseudoElement);
			if (byType) {
				byType.push(rule);
			} else {
				freshByType.set(pseudoElement, [rule]);
			}
		}
	}
	for (const [type, added] of freshByType) {
		const old = cascade.pseudoRulesByType.get(type) ?? [];
		const filed: ParsedCSSRule[] = [];
		let at = 0;
		for (const rule of added) {
			while (at < old.length && compare(old[at], rule) <= 0) {
				filed.push(old[at++]);
			}
			filed.push(rule);
		}
		while (at < old.length) {
			filed.push(old[at++]);
		}
		cascade.pseudoRulesByType.set(type, filed);
	}
}

// Ranks every rule by its layer, and says whether a rule before `start`
// moved, which a new layer ranked between the old ones does.
function rankRules(cascade: Cascade, start: number): boolean {
	const layerRanks = rankLayers(cascade);
	// With the layers as they were ranked last, the earlier rules keep
	// their ranks.
	const layers = cascade.layerPaths.join("\0");
	const from = rankedLayers.get(cascade) === layers ? start : 0;
	rankedLayers.set(cascade, layers);
	let moved = false;
	const rules = cascade.parsedRules;
	for (let index = from; index < rules.length; index++) {
		const rule = rules[index];
		const rank = rule.layer === null
			? cascade.unlayeredRank
			: (layerRanks.get(rule.layer) ?? cascade.unlayeredRank);
		if (index < start && rule.layerRank !== rank) {
			moved = true;
		}
		rule.layerRank = rank;
	}
	return moved;
}

// The pseudo-element rules are filed again in cascade order.
function fileRulesByPseudoElement(cascade: Cascade): void {
	cascade.pseudoRulesByType = new Map();
	for (const rule of cascade.parsedRules) {
		const pseudoElement = getPseudoElement(rule);
		if (pseudoElement === undefined) {
			continue;
		}
		const byType = cascade.pseudoRulesByType.get(pseudoElement);
		if (byType) {
			byType.push(rule);
		} else {
			cascade.pseudoRulesByType.set(pseudoElement, [rule]);
		}
	}
}

// Declare a layer and every layer its path nests inside.
function declareLayer(
	cascade: Cascade,
	outer: string | null,
	name: string,
): string {
	const path = outer === null ? name : `${outer}.${name}`;
	const segments = path.split(".");
	for (let depth = 1; depth <= segments.length; depth++) {
		const prefix = segments.slice(0, depth).join(".");
		if (!cascade.layerPaths.includes(prefix)) {
			cascade.layerPaths.push(prefix);
		}
	}
	return path;
}

// A layer's OWN rules sort after every layer nested inside it, the same
// relation unlayered rules have to layers, one level down. The important
// cascade reads the same order backwards.
function rankLayers(cascade: Cascade): Map<string, number> {
	const nested = new Map<string, string[]>();
	for (const path of cascade.layerPaths) {
		const dot = path.lastIndexOf(".");
		const outer = dot === -1 ? "" : path.slice(0, dot);
		const siblings = nested.get(outer);
		if (siblings) {
			siblings.push(path);
		} else {
			nested.set(outer, [path]);
		}
	}
	const ranks = new Map<string, number>();
	let next = 0;
	const rank = (path: string): void => {
		for (const inner of nested.get(path) ?? []) {
			rank(inner);
		}
		if (path !== "") {
			ranks.set(path, next++);
		}
	};
	rank("");
	cascade.unlayeredRank = next;
	return ranks;
}

// A disabled sheet and an unmatched @media contribute nothing.
// @supports contributes, since what this engine supports it renders. A
// grouping rule this walk has no branch for is walked THROUGH: a rule
// that applies too widely is one an author can see, and one that
// vanishes with the whole at-rule is not.
function readMedia(cascade: Cascade, text: string): boolean {
	const matches = cascade.mediaQueryMatches(text);
	cascade.mediaResults.set(text, matches);
	return matches;
}

function parseStyleSheet(
	cascade: Cascade,
	container: CSSStyleSheet | CSSGroupingRule,
	scope?: Node,
	uaOrigin?: boolean,
	context: CSSValues.RuleContext = UNCONDITIONAL,
): void {
	if (implementsInterface(container, CSSStyleSheet)) {
		if (container.disabled) {
			return;
		}
		if (!readMedia(cascade, container.media.mediaText)) {
			return;
		}
	}
	for (const rule of container.cssRules) {
		parseRule(cascade, rule, scope, uaOrigin, context);
	}
}

function parseRule(
	cascade: Cascade,
	rule: CSSRule,
	scope: Node | undefined,
	uaOrigin: boolean | undefined,
	context: CSSValues.RuleContext,
): void {
	{
		if (implementsInterface(rule, CSSStyleRule)) {
			parseStyleRule(cascade, rule, scope, uaOrigin, context);
		} else if (implementsInterface(rule, CSSMediaRule)) {
			if (readMedia(cascade, rule.conditionText)) {
				parseStyleSheet(cascade, rule, scope, uaOrigin, context);
			}
		} else if (implementsInterface(rule, CSSSupportsRule)) {
			if (supportsRuleMatches(rule)) {
				parseStyleSheet(cascade, rule, scope, uaOrigin, context);
			}
		} else if (implementsInterface(rule, CSSLayerStatementRule)) {
			// `@layer a, b;` declares layer order and nothing else.
			for (const name of rule.nameList) {
				declareLayer(cascade, context.layer, name);
			}
		} else if (implementsInterface(rule, CSSLayerBlockRule)) {
			// An unnamed block opens a layer nothing else can name or reach.
			const layer = rule.name
				? declareLayer(cascade, context.layer, rule.name)
				: declareLayer(
					cascade,
					context.layer,
					`\0${cascade.anonymousLayers++}`,
				);
			parseStyleSheet(cascade, rule, scope, uaOrigin, {...context, layer});
		} else if (implementsInterface(rule, CSSScopeRule)) {
			parseStyleSheet(cascade, rule, scope, uaOrigin, {
				...context,
				scopes: [...context.scopes, readScopeCondition(rule)],
			});
		} else if (implementsInterface(rule, CSSStartingStyleRule)) {
			// `@starting-style` declares the style a box starts a transition
			// FROM, a moment nothing here gives a rule. A rule inside it would
			// have no moment to stop applying and would style the box
			// permanently, so it never reaches the cascade.
			return;
		} else if (implementsInterface(rule, CSSGroupingRule)) {
			parseStyleSheet(cascade, rule, scope, uaOrigin, context);
		}
	}
}

// Media Queries 4 evaluates with three values: true, false and unknown
// (null here). A feature this engine does not know, a value outside a
// feature's grammar, or text in parentheses that is no feature is
// unknown. `not` keeps unknown unknown, and a whole query that comes out
// unknown does not match.
type MediaResult = boolean | null;

// Only `all` and `screen` name this screen, so `print`, `speech` and
// the deprecated types match nothing.
function mediaQueryNodeMatches(
	cascade: Cascade,
	query: CSSTree.MediaQueryNode,
): boolean {
	const type = toASCIILowercase(query.mediaType ?? "");
	let result: MediaResult = type === "" || type === "all" || type === "screen";
	if (result && query.condition) {
		result = mediaConditionMatches(cascade, query.condition);
	}
	if (result !== null && toASCIILowercase(query.modifier ?? "") === "not") {
		result = !result;
	}
	return result === true;
}

function mediaConditionMatches(
	cascade: Cascade,
	condition: CSSTree.MediaConditionNode,
): MediaResult {
	let result: MediaResult | undefined;
	let disjunction = false;
	let negate = false;
	for (const part of CSSValues.getMediaConditionParts(condition)) {
		if (part.type === "Identifier") {
			const word = toASCIILowercase(part.name ?? "");
			if (word === "not") {
				negate = true;
			} else if (word === "and" || word === "or") {
				disjunction = word === "or";
			} else {
				return null;
			}
			continue;
		}
		let operand = mediaOperandMatches(cascade, part);
		if (negate) {
			operand = operand === null ? null : !operand;
			negate = false;
		}
		if (result === undefined) {
			result = operand;
		} else if (disjunction) {
			result = result === true || operand === true
				? true
				: result === null || operand === null ? null : false;
		} else {
			result = result === false || operand === false
				? false
				: result === null || operand === null ? null : true;
		}
	}
	return result === undefined ? null : result;
}

function mediaOperandMatches(
	cascade: Cascade,
	part: CSSTree.MediaConditionNode,
): MediaResult {
	if (part.type === "Condition") {
		return mediaConditionMatches(cascade, part);
	}
	if (part.type === "Feature") {
		return mediaFeatureMatches(cascade, part);
	}
	if (part.type === "FeatureRange") {
		return mediaFeatureRangeMatches(cascade, part);
	}
	return null;
}

type MediaRangeKind = "length" | "height" | "ratio" | "resolution" | "integer";

// The terminal's, for a document a TermDOM draws.
// The documents whose embedder asked for reduced motion.
const reducedMotionDocuments = new WeakSet<globalThis.Document>();

export function setReducedMotion(
	document: globalThis.Document,
	reduce: boolean,
): void {
	if (reduce) {
		reducedMotionDocuments.add(document);
	} else {
		reducedMotionDocuments.delete(document);
	}
}

/**
 * The element's used color scheme (CSS Color Adjust 1 §2.2): the
 * preferred one if its color-scheme supports it, else the one it does
 * support, and light where it names neither, as `normal` does.
 */
export function getUsedColorScheme(element: Element): "light" | "dark" {
	return toUsedColorScheme(
		getComputedValue(element, "color-scheme"),
		element.ownerDocument,
	);
}

function toUsedColorScheme(
	colorScheme: string,
	document: globalThis.Document | null,
): "light" | "dark" {
	const light = /(?:^|\s)light(?:\s|$)/.test(colorScheme);
	const dark = /(?:^|\s)dark(?:\s|$)/.test(colorScheme);
	if (light && dark) {
		return getColorScheme(document);
	}
	return dark ? "dark" : "light";
}

function getColorScheme(
	document: globalThis.Document | null,
): "light" | "dark" {
	return getDocumentExchange(document)?.colorScheme ?? "light";
}

function getTerminalBackground(
	document: globalThis.Document | null,
): number | null {
	return getDocumentExchange(document)?.terminalBackground ?? null;
}

// The background a field stands on: the nearest opaque one an ancestor
// paints, or null where it is the terminal's own.
function getFieldBackdrop(element: Element): number | null {
	for (
		let ancestor = flatParentElement(element);
		ancestor !== null;
		ancestor = flatParentElement(ancestor)
	) {
		const value = getComputedValue(ancestor, "background-color");
		if (CSSValues.isCanvasColor(value)) {
			return null;
		}
		const parsed = CSSValues.parseColor(value);
		if (parsed !== null && parsed.alpha === 1) {
			return parsed.color;
		}
	}
	return null;
}

/**
 * The color Field paints behind this element: a step from what it stands
 * on, a page's white as a terminal's own dark, toward the other end.
 */
export function getFieldBackground(element: Element, ansi?: boolean): number {
	const document = element.ownerDocument;
	return CSSValues.getFieldShade(
		getColorScheme(document),
		getFieldBackdrop(element) ?? getTerminalBackground(document),
		ansi ?? getDocumentExchange(document)?.framebuffer.colorDepth === "ansi",
	);
}

// What a range feature measures on this terminal. Its px are cells.
const MEDIA_RANGE_FEATURES: Record<
	string,
	{kind: MediaRangeKind; value(window: Window): number}
> = {
	width: {kind: "length", value: (window) => window.innerWidth},
	height: {kind: "height", value: (window) => window.innerHeight},
	"device-width": {kind: "length", value: (window) => window.screen.width},
	"device-height": {kind: "height", value: (window) => window.screen.height},
	"aspect-ratio": {
		kind: "ratio",
		value: (window) => window.innerWidth / window.innerHeight,
	},
	"device-aspect-ratio": {
		kind: "ratio",
		value: (window) => window.screen.width / window.screen.height,
	},
	resolution: {kind: "resolution", value: (window) => window.devicePixelRatio},
	// A palette's entries are full RGB, so an indexed terminal still has 8
	// bits a component; what tells it apart is the size of its index.
	color: {kind: "integer", value: () => 8},
	"color-index": {
		kind: "integer",
		value: (window) =>
			window.screen.colorDepth === 24 ? 0 : 2 ** window.screen.colorDepth,
	},
	monochrome: {kind: "integer", value: () => 0},
};
Object.setPrototypeOf(MEDIA_RANGE_FEATURES, null);

// What a discrete feature is on this terminal, among the values its
// grammar allows. `falsy` is the value the boolean context reads as
// false. A terminal reports the pointer it has, and no preference a
// person has not given it.
const MEDIA_DISCRETE_FEATURES: Record<
	string,
	{values: readonly string[]; falsy?: string; value(window: Window): string}
> = {
	orientation: {
		values: ["portrait", "landscape"],
		value: (window) =>
			window.innerHeight >= window.innerWidth ? "portrait" : "landscape",
	},
	hover: {values: ["none", "hover"], falsy: "none", value: () => "hover"},
	"any-hover": {values: ["none", "hover"], falsy: "none", value: () => "hover"},
	pointer: {
		values: ["none", "coarse", "fine"],
		falsy: "none",
		value: () => "fine",
	},
	"any-pointer": {
		values: ["none", "coarse", "fine"],
		falsy: "none",
		value: () => "fine",
	},
	scan: {values: ["interlace", "progressive"], value: () => "progressive"},
	update: {
		values: ["none", "slow", "fast"],
		falsy: "none",
		value: () => "fast",
	},
	"overflow-block": {
		values: ["none", "scroll", "paged"],
		falsy: "none",
		value: () => "scroll",
	},
	"overflow-inline": {
		values: ["none", "scroll"],
		falsy: "none",
		value: () => "scroll",
	},
	// Only true color reaches sRGB; a palette of 256 or 16 matches none.
	"color-gamut": {
		values: ["srgb", "p3", "rec2020"],
		falsy: "",
		value: (window) => window.screen.colorDepth === 24 ? "srgb" : "",
	},
	"dynamic-range": {values: ["standard", "high"], value: () => "standard"},
	"video-dynamic-range": {
		values: ["standard", "high"],
		value: () => "standard",
	},
	"display-mode": {
		values: [
			"browser",
			"fullscreen",
			"standalone",
			"minimal-ui",
			"picture-in-picture",
		],
		value: () => "browser",
	},
	// Whether the embedder runs the page's scripts, as the scripting option
	// and the policy say.
	scripting: {
		values: ["none", "initial-only", "enabled"],
		falsy: "none",
		value: (window) =>
			isScriptedDocument(window.document as unknown as Document)
				? "enabled"
				: "none",
	},
	"forced-colors": {
		values: ["none", "active"],
		falsy: "none",
		value: () => "none",
	},
	"inverted-colors": {
		values: ["none", "inverted"],
		falsy: "none",
		value: () => "none",
	},
	// Light unless the terminal's background is dark, which a person
	// chose when they chose it.
	"prefers-color-scheme": {
		values: ["light", "dark"],
		value: (window) => getColorScheme(window.document),
	},
	"prefers-contrast": {
		values: ["no-preference", "more", "less", "custom"],
		falsy: "no-preference",
		value: () => "no-preference",
	},
	"prefers-reduced-motion": {
		values: ["no-preference", "reduce"],
		falsy: "no-preference",
		value: (window) =>
			reducedMotionDocuments.has(window.document) ? "reduce" : "no-preference",
	},
	"prefers-reduced-transparency": {
		values: ["no-preference", "reduce"],
		falsy: "no-preference",
		value: () => "no-preference",
	},
	"prefers-reduced-data": {
		values: ["no-preference", "reduce"],
		falsy: "no-preference",
		value: () => "no-preference",
	},
};
Object.setPrototypeOf(MEDIA_DISCRETE_FEATURES, null);

// `em` and `rem` in a media query are the initial font size, one cell
// tall.
function getMediaLength(
	cascade: Cascade,
	node: CSSTree.ValueNode,
	vertical: boolean,
): number | null {
	if (node.type === "Number") {
		return parseFloat(node.value ?? "") === 0 ? 0 : null;
	}
	if (node.type !== "Dimension" && node.type !== "Function") {
		return null;
	}
	return resolveMediaLength(
		cascade,
		CSSTree.generate(node as unknown as CSSTree.CSSTreeNode),
		vertical,
	);
}

function resolveMediaLength(
	cascade: Cascade,
	value: string,
	vertical: boolean,
): number | null {
	const window = cascade.window;
	const cell = getCellSize(cascade.document);
	const text = CSSValues.absolutizeLengths(value, {
		font: cell.height,
		root: cell.height,
		cellWidth: cell.width,
		cellAlong: vertical ? cell.height : cell.width,
		vertical,
		line: cell.height,
		viewportWidth: window.innerWidth,
		viewportHeight: window.innerHeight,
		percent: null,
	});
	const match = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)px$/i.exec(text);
	return match ? parseFloat(match[1]) : null;
}

function getMediaValue(
	cascade: Cascade,
	kind: MediaRangeKind,
	node: CSSTree.ValueNode | null | undefined,
): number | null {
	if (!node) {
		return null;
	}
	switch (kind) {
		case "length":
			return getMediaLength(cascade, node, false);
		case "height":
			return getMediaLength(cascade, node, true);
		case "integer":
			return node.type === "Number" && /^[+-]?\d+$/.test(node.value ?? "")
				? parseInt(node.value ?? "", 10)
				: null;
		case "ratio": {
			if (node.type === "Number") {
				const value = parseFloat(node.value ?? "");
				return value >= 0 ? value : null;
			}
			if (
				node.type !== "Ratio" ||
				node.left?.type !== "Number" ||
				(node.right && node.right.type !== "Number")
			) {
				return null;
			}
			const left = parseFloat(node.left.value ?? "");
			const right = node.right ? parseFloat(node.right.value ?? "") : 1;
			if (!(left >= 0 && right >= 0)) {
				return null;
			}
			// A degenerate ratio, 0/0, equals nothing.
			return left === 0 && right === 0 ? NaN : left / right;
		}
		case "resolution": {
			const value = parseFloat(node.value ?? "");
			if (node.type !== "Dimension" || !(value >= 0)) {
				return null;
			}
			switch (toASCIILowercase(node.unit ?? "")) {
				case "dppx":
				case "x":
					return value;
				case "dpi":
					return value / 96;
				case "dpcm":
					return (value * 2.54) / 96;
				default:
					return null;
			}
		}
	}
}

function compareMedia(
	left: number,
	comparison: string | null | undefined,
	right: number,
): boolean {
	switch (comparison) {
		case "<":
			return left < right;
		case "<=":
			return left <= right;
		case ">":
			return left > right;
		case ">=":
			return left >= right;
		default:
			return left === right;
	}
}

function mediaFeatureMatches(
	cascade: Cascade,
	feature: CSSTree.MediaConditionNode,
): MediaResult {
	const window = cascade.window;
	const name = toASCIILowercase(feature.name ?? "");
	const value = feature.value ?? null;
	const discrete = MEDIA_DISCRETE_FEATURES[name];
	if (discrete) {
		const actual = discrete.value(window);
		if (value === null) {
			return actual !== discrete.falsy;
		}
		const wanted = value.type === "Identifier"
			? toASCIILowercase(value.name ?? "")
			: "";
		return discrete.values.includes(wanted) ? wanted === actual : null;
	}
	// A terminal draws on a cell grid, but its px are those cells, so it
	// is the bitmap device the rest of CSS already measures.
	if (name === "grid") {
		if (value === null) {
			return false;
		}
		return value.type === "Number" && /^[01]$/.test(value.value ?? "")
			? value.value === "0"
			: null;
	}
	const bound = name.startsWith("min-")
		? ">="
		: name.startsWith("max-") ? "<=" : null;
	const range = MEDIA_RANGE_FEATURES[bound === null ? name : name.slice(4)];
	if (!range || (bound !== null && value === null)) {
		return null;
	}
	const actual = range.value(window);
	if (value === null) {
		return actual !== 0;
	}
	const wanted = getMediaValue(cascade, range.kind, value);
	return wanted === null ? null : compareMedia(actual, bound, wanted);
}

// The feature name is in the middle of a two-sided range, and on either
// side of the value in a one-sided one.
function mediaFeatureRangeMatches(
	cascade: Cascade,
	range: CSSTree.MediaConditionNode,
): MediaResult {
	const named = (node: CSSTree.ValueNode | null | undefined): string =>
		node?.type === "Identifier" ? toASCIILowercase(node.name ?? "") : "";
	const window = cascade.window;
	if (range.right) {
		const feature = MEDIA_RANGE_FEATURES[named(range.middle)];
		if (!feature) {
			return null;
		}
		const low = getMediaValue(cascade, feature.kind, range.left);
		const high = getMediaValue(cascade, feature.kind, range.right);
		if (low === null || high === null) {
			return null;
		}
		const actual = feature.value(window);
		return (
			compareMedia(low, range.leftComparison, actual) &&
			compareMedia(actual, range.rightComparison, high)
		);
	}
	const leftName = named(range.left);
	const feature = MEDIA_RANGE_FEATURES[leftName || named(range.middle)];
	if (!feature) {
		return null;
	}
	const wanted = getMediaValue(
		cascade,
		feature.kind,
		leftName ? range.middle : range.left,
	);
	if (wanted === null) {
		return null;
	}
	const actual = feature.value(window);
	return leftName
		? compareMedia(actual, range.leftComparison, wanted)
		: compareMedia(wanted, range.leftComparison, actual);
}

function readScopeCondition(rule: CSSScopeRule): CSSValues.ScopeCondition {
	const namespaces = getSheetNamespaces(rule.parentStyleSheet);
	const start = rule.start;
	const owner = rule.parentStyleSheet?.ownerNode ?? null;
	return {
		roots: start === null ? null : compileSelectors(start, {namespaces}),
		rootsInOuter: start === null
			? []
			: compileSelectors(start, {namespaces, relative: true}),
		limits: rule.end
			? compileSelectors(rule.end, {namespaces, relative: true})
			: [],
		owner: owner ? owner.parentElement : null,
	};
}

// `parent` is the selector list of the rule this one is nested in, which
// its own selectors are resolved against.
function parseStyleRule(
	cascade: Cascade,
	styleRule: CSSStyleRule,
	scope?: Node,
	uaOriginSheet?: boolean,
	context: CSSValues.RuleContext = UNCONDITIONAL,
	parent: string | null = null,
): void {
	// Each selector of the list is matched and weighed on its own.
	// `#a::before, #b` is one pseudo rule and one ordinary rule.
	const block = getDeclarationBlock(styleRule.style);
	const namespaces = getSheetNamespaces(styleRule.parentStyleSheet);
	const selectors = splitSelectorList(styleRule.selectorText)
		.map((selector) =>
			parent === null ? selector : resolveNestedSelector(selector, parent),
		);
	// One selector a page may not write makes its whole list invalid.
	const internal = uaOriginSheet || (scope != null && isUAShadowTree(scope));
	for (const selector of selectors) {
		if (!internal && selectors.some(namesInternalPseudoClass)) {
			break;
		}
		parseSelector(
			cascade,
			selector,
			block,
			scope,
			uaOriginSheet,
			namespaces,
			context,
		);
	}
	parseNestedRules(
		cascade,
		styleRule,
		selectors.join(", "),
		scope,
		uaOriginSheet,
		context,
	);
}

// The rules nested in a style rule, and in the conditional rules nested
// in it, resolved against the style rule's selectors.
function parseNestedRules(
	cascade: Cascade,
	container: CSSGroupingRule,
	parent: string,
	scope: Node | undefined,
	uaOriginSheet: boolean | undefined,
	context: CSSValues.RuleContext,
): void {
	for (const rule of container.cssRules) {
		if (rule instanceof CSSNestedDeclarations) {
			const block = getDeclarationBlock(rule.style);
			const namespaces = getSheetNamespaces(rule.parentStyleSheet);
			for (const selector of splitSelectorList(parent)) {
				parseSelector(
					cascade,
					selector,
					block,
					scope,
					uaOriginSheet,
					namespaces,
					context,
				);
			}
		} else if (implementsInterface(rule, CSSStyleRule)) {
			parseStyleRule(cascade, rule, scope, uaOriginSheet, context, parent);
		} else if (implementsInterface(rule, CSSMediaRule)) {
			if (readMedia(cascade, rule.conditionText)) {
				parseNestedRules(cascade, rule, parent, scope, uaOriginSheet, context);
			}
		} else if (implementsInterface(rule, CSSSupportsRule)) {
			if (supportsRuleMatches(rule)) {
				parseNestedRules(cascade, rule, parent, scope, uaOriginSheet, context);
			}
		} else if (implementsInterface(rule, CSSLayerBlockRule)) {
			const layer = rule.name
				? declareLayer(cascade, context.layer, rule.name)
				: declareLayer(
					cascade,
					context.layer,
					`\0${cascade.anonymousLayers++}`,
				);
			parseNestedRules(cascade, rule, parent, scope, uaOriginSheet, {
				...context,
				layer,
			});
		}
	}
}

// The element a compound's state is tested on, as far as its keys tell:
// it has every key the compound names outside an argument. A compound
// whose arguments hold combinators describes other elements too, and could
// be anyone. :host tests only a shadow host, and :host-context the
// ancestors of one.
interface StateAnchor {
	anyElement: boolean;
	host: boolean;
	// Whether the element's children restyle with it, as a display change
	// blockifies them.
	children?: boolean;
	// For a state tested above a rule's subject, the descendants it can
	// restyle, or null for any.
	reach?: StateAnchor | null;
	// Whether the element's descendants restyle with it, as what it
	// inherits, and whether its rule may style another element under it,
	// as one through a part does.
	subtree?: boolean;
	selects?: boolean;
	// For a state tested on a rule's subject: the rule reaches below it
	// only through what the subject passes down.
	passes?: boolean;
	tag: string | null;
	classes: string[];
	ids: string[];
	attributes: string[];
	// For a compound that names nothing of its own but an :is() or
	// :where() of several, as `:is(.a, .b):hover`, the keys of each: the
	// element has one of them.
	anyOf?: RequiredKeys[];
	// The ancestor filter bits of the compounds left of it in the rule.
	ancestorBits?: Uint32Array;
	// For a state before a sibling combinator, the keys of the compound
	// after it, which a later sibling must have to be styled through it.
	siblingTarget?: RequiredKeys;
}

function getStateAnchor(nested: CompiledCompound[]): StateAnchor {
	const names = getPseudoClassNames(nested);
	const keys = getRequiredKeys(nested[0]);
	const anchor: StateAnchor = {
		anyElement:
			writesNestedCombinator(nested) || names.includes("host-context"),
		host: names.includes("host"),
		...keys,
	};
	if (!namesAnyKey(keys)) {
		const anyOf = getAlternativeKeys(nested[0]);
		if (anyOf !== null) {
			anchor.anyOf = anyOf;
		}
	}
	return anchor;
}

function namesAnyKey(keys: RequiredKeys): boolean {
	return keys.tag !== null ||
		keys.classes.length > 0 ||
		keys.ids.length > 0 ||
		keys.attributes.length > 0;
}

// The keys of each argument of the compound's first :is() or :where() of
// several, by its last compound, which is the element's own, or null when
// one names none.
function getAlternativeKeys(compound: CompiledCompound): RequiredKeys[] | null {
	for (const {name, args} of compound.pseudoClasses) {
		if ((name === "is" || name === "where") && args.length > 1) {
			const keys = args.map((argument) =>
				getRequiredKeys(argument.compounds.at(-1)!));
			return keys.every(namesAnyKey) ? keys : null;
		}
	}
	return null;
}

const LOGICAL_PSEUDO_CLASSES = new Set([
	"is",
	"where",
	"matches",
	"not",
	"-moz-any",
	"-webkit-any",
]);

interface PseudoClassPlaces {
	// Tested on an element other than the one the compound matches: in an
	// argument's compounds before its last, or in an argument that is not a
	// logical one, as `of S`. `.r:focus:not(.e .r:active)` tests both on the
	// element itself.
	elsewhere: Set<string>;
	// Tested anywhere but inside :has(), whose anchors restyle for the
	// states it tests.
	outsideHas: Set<string>;
}

function getPseudoClassPlaces(roots: CompiledCompound[]): PseudoClassPlaces {
	const places: PseudoClassPlaces = {
		elsewhere: new Set(),
		outsideHas: new Set(),
	};
	const visit = (
		compound: CompiledCompound,
		away: boolean,
		inHas: boolean,
	): void => {
		for (const {name, args} of compound.pseudoClasses) {
			if (!inHas) {
				places.outsideHas.add(name);
				if (away) {
					places.elsewhere.add(name);
				}
			}
			const logical = LOGICAL_PSEUDO_CLASSES.has(name);
			for (const argument of args) {
				const last = argument.compounds.length - 1;
				for (let index = 0; index <= last; index++) {
					visit(
						argument.compounds[index],
						away || !logical || index < last,
						inHas || name === "has",
					);
				}
			}
		}
	};
	for (const root of roots) {
		visit(root, false, false);
	}
	return places;
}

// A selector testing one of these on an ancestor affects the ancestor's
// descendants when the attribute behind it changes, and no attribute
// NAME in the selector reveals that.
const STATE_PSEUDO_CLASSES = new Set([
	"-moz-meter-optimum",
	"-moz-meter-sub-optimum",
	"-moz-meter-sub-sub-optimum",
	"any-link",
	"checked",
	"heading",
	"high-value",
	"closed",
	"default",
	"defined",
	"disabled",
	"enabled",
	"in-range",
	"indeterminate",
	"invalid",
	"link",
	"low-value",
	"open",
	"optimal-value",
	"optional",
	"out-of-range",
	"placeholder-shown",
	"popover-open",
	"read-only",
	"read-write",
	"required",
	"target",
	"valid",
	"visited",
]);

const STRUCTURAL_PSEUDO_CLASS = /^(?:nth-|first-|last-|only-|empty)/;

// What these test of an element its keys, its place among its siblings or
// a state no attribute holds decide, so a change to an attribute the
// selector does not name leaves it as it was. :is() and :not() name their
// arguments' keys with their own.
const KEYED_PSEUDO_CLASSES = new Set([
	"is",
	"where",
	"matches",
	"not",
	"-moz-any",
	"-webkit-any",
	"hover",
	"active",
	"focus",
	"focus-within",
	"focus-visible",
	"root",
	"scope",
]);

function isSiblingCombinator(combinator: Combinator | undefined): boolean {
	return combinator === "+" || combinator === "~";
}

// The compound and the compounds in its arguments, at any depth. A class
// inside :not() or :is() is tested on the element the compound matches,
// or on one it leads to.
function getNestedCompounds(compound: CompiledCompound): CompiledCompound[] {
	const nested = [compound];
	for (const {args} of compound.pseudoClasses) {
		for (const argument of args) {
			for (const inner of argument.compounds) {
				nested.push(...getNestedCompounds(inner));
			}
		}
	}
	return nested;
}

// The compounds written in the arguments, at any depth, that are inside
// a :has().
function addCompoundsUnder(
	found: Set<CompiledCompound>,
	args: CompiledComplex[],
	inside: boolean,
): void {
	for (const argument of args) {
		for (const compound of argument.compounds) {
			if (inside) {
				found.add(compound);
			}
			for (const {name, args: inner} of compound.pseudoClasses) {
				addCompoundsUnder(found, inner, inside || name === "has");
			}
		}
	}
}

// What compound `index` of a selector names, the pseudo-classes written
// after the pseudo-element it ends with included.
function getWrittenCompounds(
	complex: CompiledComplex,
	index: number,
): CompiledCompound[] {
	const nested = getNestedCompounds(complex.compounds[index]);
	const after = complex.pseudoElement?.after ?? null;
	if (index === complex.compounds.length - 1 && after !== null) {
		nested.push(...getNestedCompounds(after));
	}
	return nested;
}

function getPseudoClassNames(nested: CompiledCompound[]): string[] {
	const names: string[] = [];
	for (let index = 0; index < nested.length; index++) {
		const compound = nested[index];
		for (const pseudoClass of compound.pseudoClasses) {
			names.push(pseudoClass.name);
		}
	}
	return names;
}

// The class, id and attribute keys the compounds name, as `.name`,
// `#name` and `[name]`.
function getNamedKeys(nested: CompiledCompound[]): string[] {
	const keys: string[] = [];
	for (const compound of nested) {
		for (const name of compound.classes) {
			keys.push(`.${name}`);
		}
		for (const name of compound.ids) {
			keys.push(`#${name}`);
		}
		for (const name of compound.attributes) {
			keys.push(`[${name}]`);
		}
	}
	return keys;
}

// Whether an argument holds a combinator, and so describes elements
// other than the one the compound matches.
function writesNestedCombinator(nested: CompiledCompound[]): boolean {
	return writesArgumentCombinator(nested, true);
}

function writesCombinatorOutsideHas(nested: CompiledCompound[]): boolean {
	return writesArgumentCombinator(nested, false);
}

function writesArgumentCombinator(
	nested: CompiledCompound[],
	insideHas: boolean,
): boolean {
	for (const compound of nested) {
		for (const pseudoClass of compound.pseudoClasses) {
			if (!insideHas && pseudoClass.name === "has") {
				continue;
			}
			for (const argument of pseudoClass.args) {
				if (writesCombinator(argument)) {
					return true;
				}
			}
		}
	}
	return false;
}

// Whether the keys the compounds name can fail to name the element: some
// of them sit inside :not(), or inside an argument with combinators of its
// own, where they describe another element. `:not(.b ~ *)` matches
// elements with no class at all.
function describesAnyElement(nested: CompiledCompound[]): boolean {
	return writesNestedCombinator(nested) ||
		getPseudoClassNames(nested).includes("not");
}

// Whether matching compound `index` reads the element's siblings or
// children: it follows a sibling combinator, or tests a tree-structural
// pseudo-class or :empty, or holds an argument with a sibling combinator.
function testsSiblings(
	complex: CompiledComplex,
	index: number,
	nested: CompiledCompound[],
): boolean {
	return isSiblingCombinator(complex.combinators[index - 1]) ||
		testsSiblingsWhereItStands(nested);
}

// Whether a compound tests its siblings itself, by a pseudo-class or an
// argument, rather than through the combinator before it.
function testsSiblingsWhereItStands(nested: CompiledCompound[]): boolean {
	for (const compound of nested) {
		for (const pseudoClass of compound.pseudoClasses) {
			if (STRUCTURAL_PSEUDO_CLASS.test(pseudoClass.name)) {
				return true;
			}
			for (const argument of pseudoClass.args) {
				for (const combinator of argument.combinators) {
					if (isSiblingCombinator(combinator)) {
						return true;
					}
				}
			}
		}
	}
	return false;
}

interface RequiredKeys {
	tag: string | null;
	classes: string[];
	ids: string[];
	attributes: string[];
	root: boolean;
}

// The keys the element a compound matches must have, and whether it must
// be the root: the compound's own, and those of the last compound of a
// lone argument of :is() or :where(), which tests the element itself, as
// nesting writes `.nav a:hover` as `:is(.nav a):hover`. With alternatives,
// nothing one of them names is required of the element.
function getRequiredKeys(compound: CompiledCompound): RequiredKeys {
	const required: RequiredKeys = {
		tag: compound.tag,
		classes: [...compound.classes],
		ids: [...compound.ids],
		attributes: [...compound.attributes],
		root: false,
	};
	for (const {name, args} of compound.pseudoClasses) {
		if (name === "root") {
			required.root = true;
		} else if ((name === "is" || name === "where") && args.length === 1) {
			const inner = getRequiredKeys(args[0].compounds.at(-1)!);
			required.tag ??= inner.tag;
			required.classes.push(...inner.classes);
			required.ids.push(...inner.ids);
			required.attributes.push(...inner.attributes);
			required.root ||= inner.root;
		}
	}
	return required;
}

function addStateAnchor(
	anchors: Map<string, StateAnchor[]>,
	name: string,
	anchor: StateAnchor,
): void {
	const list = anchors.get(name);
	if (list === undefined) {
		anchors.set(name, [anchor]);
	} else {
		list.push(anchor);
	}
}

function couldAnchor(element: Element, anchor: StateAnchor): boolean {
	if (anchor.anyElement) {
		return true;
	}
	if (anchor.host && getShadowRoot(element) === null) {
		return false;
	}
	return hasRequiredKeys(element, anchor) &&
		(anchor.anyOf === undefined ||
			anchor.anyOf.some((keys) => hasRequiredKeys(element, keys)));
}

function hasRequiredKeys(
	element: Element,
	keys: Omit<RequiredKeys, "root">,
): boolean {
	return (
		(keys.tag === null || keys.tag === getLocalName(element)) &&
		keys.classes.every((name) => getClassTokens(element).has(name)) &&
		keys.ids.every((id) => element.id === id) &&
		keys.attributes.every((name) => hasAttributeByName(element, name))
	);
}

// What sibling-tested compound `index` could name: the keys the element
// must have, as `.day:not(:last-child)` must have `.day`, or the keys its
// parent must have when it has none of its own, or failing those, the
// keys it names anywhere, which describe it unless :not() can turn them
// on another element. A combinator inside an argument other than :has()'s
// tests the siblings of other elements, as `:is(.p + .c .e)` tests those
// of `.c`, which are named by what the argument requires of them. A
// :has() argument's combinators start from the element itself: the
// siblings `.a:has(+ .b)` reads are those of an `.a`, and what lies under
// or above it is the :has() anchors' to restyle.
function addSiblingKeys(
	target: SiblingKeys,
	complex: CompiledComplex,
	nested: CompiledCompound[],
	index: number,
): void {
	if (writesCombinatorOutsideHas(nested)) {
		if (!addArgumentSiblingKeys(target, complex, index)) {
			target.universal = true;
		}
		return;
	}
	const own = getSiblingRequiredKeys(complex.compounds[index]);
	if (own.length > 0) {
		for (const key of own) {
			addKey(target.keys, key);
		}
		return;
	}
	const insideHas = new Set<CompiledCompound>();
	for (const {name, args} of complex.compounds[index].pseudoClasses) {
		addCompoundsUnder(insideHas, args, name === "has");
	}
	// What a :has() argument names is under the element or after it, and
	// describes neither it nor its siblings.
	const written = nested.filter((compound) => !insideHas.has(compound));
	const keys = getNamedKeys(written);
	const tags = written.flatMap((compound) => compound.tag ?? []);
	if (!describesAnyElement(nested) && (tags.length > 0 || keys.length > 0)) {
		for (const key of [...tags, ...keys]) {
			addKey(target.keys, key);
		}
		return;
	}
	// Siblings share a parent, so the relation above is the one before
	// the run of sibling combinators the compound ends.
	let above = index;
	while (above > 0 && isSiblingCombinator(complex.combinators[above - 1])) {
		above--;
	}
	const relation = above > 0 ? complex.combinators[above - 1] : undefined;
	const parent = relation === ">"
		? getSiblingRequiredKeys(complex.compounds[above - 1])
		: [];
	if (parent.length > 0) {
		for (const key of parent) {
			addKey(target.parentKeys, key);
		}
		return;
	}
	if (addArgumentSiblingKeys(target, complex, index)) {
		return;
	}
	const ancestor = relation === " "
		? getSiblingRequiredKeys(complex.compounds[above - 1])
		: [];
	if (ancestor.length > 0) {
		for (const key of ancestor) {
			addKey(target.ancestorKeys, key);
		}
		return;
	}
	target.universal = true;
}

// The compound before a sibling combinator, by what it requires of its
// own element, or failing that by its parent's or an ancestor's: never by
// keys inside an argument, as `:has(.x)` names a descendant and `:is(.a,
// :lang(en))` an alternative that needs none.
function addAnchorKeys(
	target: SiblingKeys,
	complex: CompiledComplex,
	index: number,
): void {
	const own = getSiblingRequiredKeys(complex.compounds[index]);
	if (own.length > 0) {
		for (const key of own) {
			addKey(target.keys, key);
		}
		return;
	}
	let above = index;
	while (above > 0 && isSiblingCombinator(complex.combinators[above - 1])) {
		above--;
	}
	const relation = above > 0 ? complex.combinators[above - 1] : undefined;
	const scope = relation === ">" || relation === " "
		? getSiblingRequiredKeys(complex.compounds[above - 1])
		: [];
	for (const key of scope) {
		addKey(relation === ">" ? target.parentKeys : target.ancestorKeys, key);
	}
	if (scope.length === 0) {
		target.universal = true;
	}
}

// The keys of each element whose siblings compound `index` reads through
// its arguments, as `:is(td:first-child, .x)` reads only a td's. False
// when one of them has none, or the compound itself follows a sibling
// combinator or may match through a host or a pseudo-element.
function addArgumentSiblingKeys(
	target: SiblingKeys,
	complex: CompiledComplex,
	index: number,
): boolean {
	const compound = complex.compounds[index];
	if (
		isSiblingCombinator(complex.combinators[index - 1]) ||
		compound.origin !== null ||
		compound.pseudoElement !== null ||
		compound.host ||
		getPseudoClassNames([compound]).some((name) => name.startsWith("host"))
	) {
		return false;
	}
	const keys: string[] = [];
	if (!collectSiblingKeys(keys, compound, [])) {
		return false;
	}
	for (const key of keys) {
		addKey(target.keys, key);
	}
	return keys.length > 0;
}

// `named` is what the element the compound matches is known to have when
// the compound requires nothing itself: the keys of the compound whose
// argument it ends.
function collectSiblingKeys(
	keys: string[],
	compound: CompiledCompound,
	named: string[],
): boolean {
	const own = getSiblingRequiredKeys(compound);
	const self = own.length > 0 ? own : named;
	for (const {name, args} of compound.pseudoClasses) {
		const reads =
			STRUCTURAL_PSEUDO_CLASS.test(name) ||
			(name === "has" && args.some((argument) =>
				argument.combinators.some(isSiblingCombinator)));
		if (reads) {
			if (self.length === 0) {
				return false;
			}
			keys.push(...self);
		}
		if (name === "has") {
			continue;
		}
		for (const argument of args) {
			const last = argument.compounds.length - 1;
			for (let i = 0; i <= last; i++) {
				const inner = argument.compounds[i];
				const known = i === last ? self : [];
				if (isSiblingCombinator(argument.combinators[i - 1])) {
					const required = getSiblingRequiredKeys(inner);
					const names = required.length > 0 ? required : known;
					if (names.length === 0) {
						return false;
					}
					keys.push(...names);
				}
				if (!collectSiblingKeys(keys, inner, known)) {
					return false;
				}
			}
		}
	}
	return true;
}

// What the pseudo-classes of a compound before a sibling combinator ask of
// an attribute change on it.
function fileAnchorPseudoClasses(
	index: SiblingRuleIndex,
	nested: CompiledCompound[],
): void {
	for (const name of getPseudoClassNames(nested)) {
		if (STATE_PSEUDO_CLASSES.has(name)) {
			index.anchorStates = true;
		} else if (
			// A :has() asks about what is under its element or after it, and
			// what its arguments read is filed with them, name by name. A page
			// with hundreds of `.a:has(.b) + .c` rules restyled every later
			// sibling, and what is under it, at each attribute change.
			name !== "has" &&
			!KEYED_PSEUDO_CLASSES.has(name) &&
			!STRUCTURAL_PSEUDO_CLASS.test(name)
		) {
			index.anchorsUniversal = true;
		}
	}
}

// The anchors of the sibling combinators inside a compound's arguments,
// the `.b` of `:not(.b ~ *)`, as a rule's own anchors are filed.
function addArgumentAnchors(
	index: SiblingRuleIndex,
	compound: CompiledCompound,
): void {
	for (const {name, args} of compound.pseudoClasses) {
		if (name === "has") {
			continue;
		}
		for (const argument of args) {
			for (let i = 0; i < argument.compounds.length; i++) {
				const inner = argument.compounds[i];
				if (isSiblingCombinator(argument.combinators[i])) {
					const nested = getNestedCompounds(inner);
					fileAnchorPseudoClasses(index, nested);
					for (const key of getNamedKeys(nested)) {
						index.anchorKeys.add(key);
					}
				}
				addArgumentAnchors(index, inner);
			}
		}
	}
}

// The keys getRequiredKeys finds, in the form namesSibling reads, for a
// compound that describes the element it matches. One that selects
// through a pseudo-element, or may match a featureless host, gives none.
function getSiblingRequiredKeys(compound: CompiledCompound): string[] {
	if (
		compound.origin !== null ||
		compound.pseudoElement !== null ||
		compound.host ||
		getPseudoClassNames([compound]).some((name) => name.startsWith("host"))
	) {
		return [];
	}
	const required = getRequiredKeys(compound);
	return [
		...(required.tag === null ? [] : [required.tag]),
		...required.classes.map((name) => `.${name}`),
		...required.ids.map((name) => `#${name}`),
		...required.attributes.map((name) => `[${name}]`),
	];
}

// What a rule with a compound that tests siblings asks of a change among
// an element's children, filed by the names its compounds could have.
function fileSiblingRule(
	index: SiblingRuleIndex,
	complex: CompiledComplex,
	compounds: CompiledCompound[][],
	written: CompiledCompound[],
	siblingTested: boolean[],
	inherits: boolean,
	throughPseudo: boolean,
): void {
	const count = compounds.length;
	index.reachesSiblings = true;
	const countsOf = (compound: CompiledCompound): boolean =>
		compound.pseudoClasses.some((pseudoClass) =>
			pseudoClass.name.startsWith("nth-") && pseudoClass.args.length > 0);
	if (written.some(countsOf)) {
		index.anchorsFromEnd ||= written.some((compound) =>
			compound.pseudoClasses.some(
				(pseudoClass) =>
					pseudoClass.name.startsWith("nth-last-") &&
				pseudoClass.args.length > 0,
			));
		// The siblings counted have the ancestors of the first compound
		// that counts them, which the compounds before it name. One
		// counted inside an argument, as in `:is(:nth-child(1 of .b) i)`,
		// is above the rule's compounds, under none of them.
		const first = compounds.findIndex((nested) => nested.some(countsOf));
		const inArgument = written.some((compound) =>
			countsOf(compound) && !complex.compounds.includes(compound));
		const above = first === -1 || complex.host || inArgument
			? undefined
			: getAncestorBits({
				...complex,
				compounds: complex.compounds.slice(0, first + 1),
				combinators: complex.combinators.slice(0, first),
			});
		if (above !== undefined) {
			index.anchorsUnder.push(above);
		} else {
			// With nothing required above, an element's change counts where
			// it changes one of the names or states `S` reads.
			for (const compound of written) {
				for (const {name, args} of compound.pseudoClasses) {
					if (!name.startsWith("nth-")) {
						continue;
					}
					for (const argument of args) {
						const counted = argument.compounds.flatMap(getNestedCompounds);
						fileAnchorPseudoClasses(index, counted);
						for (const key of getNamedKeys(counted)) {
							index.anchorKeys.add(key);
						}
					}
				}
			}
		}
	}
	// The anchor of a sibling combinator inside :not() or :is(), the
	// `.b` of `:not(.b ~ *)`, sits before no combinator of the rule's own.
	for (const compound of complex.compounds) {
		addArgumentAnchors(index, compound);
	}
	for (let i = 0; i < count; i++) {
		if (!isSiblingCombinator(complex.combinators[i])) {
			continue;
		}
		const nested = compounds[i];
		addAnchorKeys(index.anchors, complex, i);
		fileAnchorPseudoClasses(index, nested);
		for (const key of getNamedKeys(nested)) {
			index.anchorKeys.add(key);
		}
	}
	// A compound counting from the end, and those after it across
	// sibling combinators, change with a child added after them.
	let countsFromEnd = false;
	for (let i = 0; i < count; i++) {
		const nested = compounds[i];
		const carried: boolean =
			countsFromEnd && isSiblingCombinator(complex.combinators[i - 1]);
		const fromEndNames = getPseudoClassNames(nested).filter((name) =>
			/^(?:last-|only-|nth-last-)/.test(name));
		const hasSiblingArgument = nested.some((compound) =>
			compound.pseudoClasses.some((pseudoClass) =>
				pseudoClass.name === "has" && pseudoClass.args.some((argument) =>
					argument.combinators.some(isSiblingCombinator))));
		countsFromEnd = carried || fromEndNames.length > 0 || hasSiblingArgument;
		const lastOnly =
			!carried &&
			!hasSiblingArgument &&
			fromEndNames.length > 0 &&
			fromEndNames.every(
				(name) => name === "last-child" || name === "only-child",
			);
		if (!siblingTested[i]) {
			continue;
		}
		addSiblingKeys(index.tested, complex, nested, i);
		if (getPseudoClassNames(nested).includes("empty")) {
			addSiblingKeys(index.empty, complex, nested, i);
		}
		const selectsUnder =
			i < count - 1 || throughPseudo || writesCombinatorOutsideHas(nested);
		const reachesUnder = selectsUnder || inherits;
		if (reachesUnder) {
			addSiblingKeys(index.descendants, complex, nested, i);
		}
		if (selectsUnder) {
			addSiblingKeys(index.selectsUnder, complex, nested, i);
		}
		// After a compound that tests where it stands, or one that itself
		// follows a sibling combinator, the anchor can change its match
		// with no change to its own keys, as `i:first-child + u` and `.a
		// + i + u` do when something before `i` comes or goes.
		const chained =
			i > 0 &&
			isSiblingCombinator(complex.combinators[i - 1]) &&
			(testsSiblingsWhereItStands(compounds[i - 1]) ||
				(i > 1 && isSiblingCombinator(complex.combinators[i - 2])));
		if (chained || testsSiblingsWhereItStands(nested)) {
			addSiblingKeys(index.structural, complex, nested, i);
			if (reachesUnder) {
				addSiblingKeys(index.structuralDescendants, complex, nested, i);
			}
		}
		if (countsFromEnd) {
			addSiblingKeys(
				lastOnly ? index.lastChild : index.fromEnd,
				complex,
				nested,
				i,
			);
			if (reachesUnder) {
				addSiblingKeys(index.fromEndDescendants, complex, nested, i);
			}
		}
	}
}

const READS_WHERE_IT_STANDS =
	SIBLING_BEFORE |
	SIBLINGS_BEFORE |
	SIBLING_AFTER |
	SIBLINGS_AFTER |
	NO_CHILDREN |
	ARGUMENT_SIBLING;

// As fileSiblingRule files a rule, from what a run of each compound's
// tests reads and the keys each way it can match has.
function fileSiblingReads(
	index: SiblingRuleIndex,
	complex: CompiledComplex,
	inherits: boolean,
	throughPseudo: boolean,
): void {
	const count = complex.compounds.length;
	const places = complex.compounds.map((compound, at) => {
		const own = getSiblingPlaces(compound);
		const after = at === count - 1
			? complex.pseudoElement?.after ?? null
			: null;
		if (after !== null) {
			// Asked of the pseudo-element, whose keys are not the element's.
			const asked = getSiblingPlaces(after);
			own.bits |= asked.bits;
			own.others.push(...asked.others);
			if (asked.ways === null || asked.ways.some((way) => way.reads)) {
				for (const way of own.ways ?? []) {
					way.reads = true;
				}
			}
		}
		return own;
	});
	for (let at = 0; at < count; at++) {
		if (isSiblingCombinator(complex.combinators[at])) {
			addKeysOfAnchor(index.anchors, complex, places, at);
		}
	}
	let countsFromEnd = false;
	for (let at = 0; at < count; at++) {
		const bits = places[at].bits;
		const follows = isSiblingCombinator(complex.combinators[at - 1]);
		const carried: boolean = countsFromEnd && follows;
		const fromEnd = (bits & (SIBLING_AFTER | SIBLINGS_AFTER)) !== 0;
		const besideHas = (bits & HAS_SIBLING) !== 0;
		countsFromEnd = carried || fromEnd || besideHas;
		const lastOnly =
			!carried && !besideHas && fromEnd && (bits & SIBLINGS_AFTER) === 0;
		const stands = (bits & READS_WHERE_IT_STANDS) !== 0;
		if (!follows && !stands) {
			continue;
		}
		const add = (target: SiblingKeys): void =>
			addKeysOfReader(target, complex, places, at);
		add(index.tested);
		if ((bits & NO_CHILDREN) !== 0) {
			add(index.empty);
		}
		const selectsUnder =
			at < count - 1 || throughPseudo || (bits & ARGUMENT_COMBINATOR) !== 0;
		const reachesUnder = selectsUnder || inherits;
		if (reachesUnder) {
			add(index.descendants);
		}
		if (selectsUnder) {
			add(index.selectsUnder);
		}
		const chained =
			at > 0 &&
			follows &&
			((places[at - 1].bits & READS_WHERE_IT_STANDS) !== 0 ||
				(at > 1 && isSiblingCombinator(complex.combinators[at - 2])));
		if (chained || stands) {
			add(index.structural);
			if (reachesUnder) {
				add(index.structuralDescendants);
			}
		}
		if (countsFromEnd) {
			add(lastOnly ? index.lastChild : index.fromEnd);
			if (reachesUnder) {
				add(index.fromEndDescendants);
			}
		}
	}
}

// The keys of the compound above the run of sibling combinators compound
// `at` ends, as its parent's or an ancestor's, or failing those any
// element.
function addKeysAbove(
	target: SiblingKeys,
	complex: CompiledComplex,
	places: SiblingPlaces[],
	at: number,
): void {
	let above = at;
	while (above > 0 && isSiblingCombinator(complex.combinators[above - 1])) {
		above--;
	}
	const keys = above > 0 ? getKeysOfWays(places[above - 1]) : null;
	if (keys === null) {
		target.universal = true;
		return;
	}
	const kept = complex.combinators[above - 1] === ">"
		? target.parentKeys
		: target.ancestorKeys;
	for (const key of keys) {
		addKey(kept, key);
	}
}

// The elements whose siblings matching compound `at` reads: the others
// its arguments lead to, and its own on each way that reads them.
function addKeysOfReader(
	target: SiblingKeys,
	complex: CompiledComplex,
	places: SiblingPlaces[],
	at: number,
): void {
	const {ways, others, described} = places[at];
	for (const keys of others) {
		if (keys === null) {
			target.universal = true;
			return;
		}
		for (const key of keys) {
			addKey(target.keys, key);
		}
	}
	if (ways === null || !described) {
		addKeysAbove(target, complex, places, at);
		return;
	}
	let reading = isSiblingCombinator(complex.combinators[at - 1])
		? ways
		: ways.filter((way) => way.reads);
	// What only a :has() argument reads is under the element or after it.
	if (reading.length === 0 && others.length === 0) {
		reading = ways;
	}
	if (reading.some((way) => way.keys.length === 0)) {
		addKeysAbove(target, complex, places, at);
		return;
	}
	for (const way of reading) {
		for (const key of way.keys) {
			addKey(target.keys, key);
		}
	}
}

function addKeysOfAnchor(
	target: SiblingKeys,
	complex: CompiledComplex,
	places: SiblingPlaces[],
	at: number,
): void {
	const keys = getKeysOfWays(places[at]);
	if (keys === null) {
		addKeysAbove(target, complex, places, at);
		return;
	}
	for (const key of keys) {
		addKey(target.keys, key);
	}
}

// Where the keys filed from the reads differ from those filed by hand,
// noted by field and by which names more, for TERMDOM_INDEX to hold.
function noteIndexDifferences(
	hand: SiblingRuleIndex,
	derived: SiblingRuleIndex,
	complex: CompiledComplex,
): void {
	const scope = globalThis as {
		process?: {
			env?: Record<string, string | undefined>;
			pid?: number;
			getBuiltinModule?: (id: string) => unknown;
			on?: (name: string, listener: () => void) => void;
		};
		termdomIndexNotes?: Map<
			string,
			{count: number; hand: string; derived: string}
		>;
	};
	const env = scope.process === undefined ? undefined : scope.process.env;
	const path = env?.TERMDOM_INDEX;
	if (!path) {
		return;
	}
	const text = (keys: SiblingKeys): string =>
		keys.universal
			? "*"
			: [
				...[...keys.keys.tags],
				...[...keys.keys.classes].map((name) => `.${name}`),
				...[...keys.keys.ids].map((name) => `#${name}`),
				...[...keys.keys.attributes].map((name) => `[${name}]`),
				...(["parentKeys", "ancestorKeys"] as const).flatMap((field) =>
					[
						...[...keys[field].tags],
						...[...keys[field].classes].map((name) => `.${name}`),
						...[...keys[field].ids].map((name) => `#${name}`),
						...[...keys[field].attributes].map((name) => `[${name}]`),
					].map((key) => `${field === "parentKeys" ? ">" : ">>"}${key}`),
				),
			].sort().join(" ");
	const holds = (wide: string, narrow: string): boolean => {
		if (wide === "*") {
			return true;
		}
		if (narrow === "*") {
			return false;
		}
		const names = new Set(wide.split(" "));
		return narrow.split(" ").every((key) => key === "" || names.has(key));
	};
	const fields = [
		"tested",
		"empty",
		"descendants",
		"selectsUnder",
		"structural",
		"structuralDescendants",
		"fromEnd",
		"lastChild",
		"fromEndDescendants",
		"anchors",
	] as const;
	const notes = (scope.termdomIndexNotes ??= new Map());
	let fresh = false;
	for (const field of fields) {
		const byHand = text(hand[field]);
		const byReads = text(derived[field]);
		const kind = byHand === byReads
			? "equal"
			: holds(byReads, byHand)
			? "looser"
			: holds(byHand, byReads) ? "tighter" : "other";
		const key = `${kind}\t${field}\t${
			kind === "equal" ? "" : describeComplex(complex)
		}`;
		const note = notes.get(key);
		if (note === undefined) {
			notes.set(key, {count: 1, hand: byHand, derived: byReads});
			fresh = true;
		} else {
			note.count++;
			fresh ||= (note.count & (note.count - 1)) === 0;
		}
	}
	// Written as it grows: the process may not end well.
	if (fresh) {
		const fs = scope.process!.getBuiltinModule?.("node:fs") as
			{writeFileSync(path: string, text: string): void} | undefined;
		fs?.writeFileSync(
			`${path}.${scope.process!.pid}.json`,
			JSON.stringify([...notes], null, "\t"),
		);
	}
}

// A key reaches descendants two ways: tested on a NON-SUBJECT compound,
// or on a rule declaring an INHERITED property. In neither position, it
// changes nothing but the element's own box.
function indexReachingKeys(
	cascade: Cascade,
	complex: CompiledComplex,
	compounds: CompiledCompound[][],
	written: CompiledCompound[],
	names: string[],
	declarations: Record<string, string>,
	scope: Node | undefined,
): void {
	let inherits = false;
	let blockifies = false;
	let paintsOnly = true;
	for (const property in declarations) {
		// `display` is not inherited but reaches descendants anyway. A flex
		// container isBlockified its children (css-display-3 §2.7).
		if (property === "display") {
			blockifies = true;
		} else if (
			!inherits &&
			(property === "all" || CSSValues.isInheritedProperty(property))
		) {
			inherits = true;
		}
		if (paintsOnly && !PAINT_ONLY_PROPERTIES.has(property)) {
			paintsOnly = false;
		}
	}
	const subjectInherits = inherits;
	inherits ||= blockifies;
	const count = compounds.length;
	const throughPseudo = styledThroughPseudo(complex);
	const siblingTested: boolean[] = [];
	let testsAnySiblings = false;
	for (let i = 0; i < count; i++) {
		const tested = testsSiblings(complex, i, compounds[i]);
		siblingTested.push(tested);
		testsAnySiblings ||= tested;
	}
	if (testsAnySiblings) {
		const index = getOrCreateSiblingRuleIndex(cascade, scope);
		fileSiblingRule(
			index,
			complex,
			compounds,
			written,
			siblingTested,
			inherits,
			throughPseudo,
		);
		if (import.meta.litest) {
			const hand = copySiblingRuleIndex(undefined);
			fileSiblingRule(
				hand,
				complex,
				compounds,
				written,
				siblingTested,
				inherits,
				throughPseudo,
			);
			const derived = copySiblingRuleIndex(undefined);
			fileSiblingReads(derived, complex, inherits, throughPseudo);
			noteIndexDifferences(hand, derived, complex);
		}
	}
	if (!paintsOnly) {
		const summary = cascade.summary;
		for (const compound of written) {
			for (const name of compound.classes) {
				summary.classesBeyondPaint.add(name);
			}
			for (const name of compound.ids) {
				summary.idsBeyondPaint.add(name);
			}
			for (const name of compound.attributes) {
				summary.attributesBeyondPaint.add(name);
			}
		}
	}
	const last = inherits ? count : count - 1;
	const compoundNames: string[][] = [];
	// The descendants a state above the subject can restyle: those the
	// subject's keys name, or any when they cannot tell.
	const subject = getStateAnchor(compounds[count - 1]);
	const subjectCompound = complex.compounds[count - 1];
	const stateReach: StateAnchor | null =
		subject.anyElement ||
		getSiblingRequiredKeys(subjectCompound).length === 0
			? null
			: {
				...subject,
				children: blockifies,
				subtree: subjectInherits,
				selects: throughPseudo,
			};
	for (let i = 0; i < count; i++) {
		const nested = compounds[i];
		const nestedNames = names.length === 0
			? names
			: getPseudoClassNames(nested);
		compoundNames.push(nestedNames);
		if (nestedNames.length === 0) {
			continue;
		}
		// A compound with a combinator inside an argument describes other
		// elements too, so what it tests can reach anywhere, from anyone.
		const inner = writesNestedCombinator(nested);
		// An element none of the compounds left of this one could be above
		// is matched by none of the rule, whatever its state.
		const ancestorBits = complex.pseudoElement === null && !complex.host
			? getAncestorBits({
				...complex,
				compounds: complex.compounds.slice(0, i + 1),
				combinators: complex.combinators.slice(0, i),
			})
			: undefined;
		const anchor = getStateAnchor(nested);
		const after = complex.pseudoElement?.after;
		const places = getPseudoClassPlaces(
			i === count - 1 && after
				? [complex.compounds[i], after]
				: [complex.compounds[i]],
		);
		const ownAnchor = inner
			? {...anchor, anyElement: nestedNames.includes("host-context")}
			: anchor;
		for (const name of nestedNames) {
			if (!places.outsideHas.has(name)) {
				continue;
			}
			// A state only ever tested on the matched element reaches no
			// further than the compound's keys say.
			const reachesAny = inner && places.elsewhere.has(name);
			const named = reachesAny ? anchor : ownAnchor;
			if (i < last || reachesAny) {
				addStateAnchor(cascade.summary.descendantPseudoClasses, name, {
					...named,
					ancestorBits: ancestorBits ?? undefined,
					reach: i < count - 1 && !reachesAny ? stateReach : null,
					passes: i === count - 1 && !reachesAny && !throughPseudo,
				});
			}
			if (isSiblingCombinator(complex.combinators[i]) || reachesAny) {
				// The sibling is the next compound's only when no other sibling
				// combinator follows it.
				const target =
					reachesAny ||
						isSiblingCombinator(complex.combinators[i + 1])
						? null
						: getRequiredKeys(complex.compounds[i + 1]);
				addStateAnchor(
					cascade.summary.siblingPseudoClasses,
					name,
					target !== null && namesAnyKey(target)
						? {...named, siblingTarget: target}
						: named,
				);
			}
		}
	}
	let reach: StateAnchor | null | undefined;
	for (let i = 0; i < last; i++) {
		const nested = compounds[i];
		for (const compound of nested) {
			if (
				reach === undefined &&
				(compound.classes.length > 0 || compound.attributes.length > 0)
			) {
				const subject = getStateAnchor(compounds[count - 1]);
				reach = subjectInherits || subject.anyElement
					? null
					: {...subject, children: blockifies};
			}
			for (const name of compound.classes) {
				cascade.summary.reachingClasses.add(name);
				const subjects = cascade.summary.classSubjects.get(name);
				if (reach == null || subjects === null) {
					cascade.summary.classSubjects.set(name, null);
				} else if (subjects === undefined) {
					cascade.summary.classSubjects.set(name, [reach]);
				} else {
					subjects.push(reach);
				}
			}
			for (const name of compound.ids) {
				cascade.summary.reachingIds.add(name);
			}
			for (const name of compound.attributes) {
				addReachingAttribute(cascade, nested, name, reach ?? null);
			}
		}
		if (compoundNames[i].some((name) => STATE_PSEUDO_CLASSES.has(name))) {
			cascade.summary.reachingStates = true;
		}
	}
}

interface AttributeReach {
	anchor: StateAnchor;
	subjects: StateAnchor | null;
}

// An attribute tested on the element a compound matches reaches only from
// an element with the compound's tag, and with its classes and ids but for
// the one the attribute is. Attributes the compound needs are left out,
// since one batch can change them with this one. One tested through
// :has() or a pseudo-element, or past a combinator, could be on any
// element.
function addReachingAttribute(
	cascade: Cascade,
	nested: CompiledCompound[],
	name: string,
	subjects: StateAnchor | null,
): void {
	const anchor = getStateAnchor(nested);
	if (
		anchor.anyElement ||
		getPseudoClassNames(nested).includes("has") ||
		nested.some((compound) =>
			compound.origin !== null || compound.pseudoElement !== null)
	) {
		cascade.summary.reachingAttributes.add(name);
		return;
	}
	const reach: AttributeReach = {
		anchor: {
			...anchor,
			classes: name === "class" ? [] : anchor.classes,
			ids: name === "id" ? [] : anchor.ids,
			attributes: [],
		},
		subjects,
	};
	const reaches = cascade.summary.attributeReaches.get(name);
	if (reaches === undefined) {
		cascade.summary.attributeReaches.set(name, [reach]);
	} else {
		reaches.push(reach);
	}
}

// Whether a change to the attribute on the element can reach its
// descendants by a rule that tests it.
function attributeReaches(
	cascade: Cascade,
	element: Element,
	name: string,
): boolean {
	if (cascade.summary.reachingAttributes.has(name)) {
		return true;
	}
	const reaches = cascade.summary.attributeReaches.get(name);
	return reaches !== undefined &&
		reaches.some(({anchor}) => couldAnchor(element, anchor));
}

// What a rule adds to the summary pseudoContentReached reads.
function indexPseudoContentKeys(
	cascade: Cascade,
	complex: CompiledComplex,
	compounds: CompiledCompound[][],
	written: CompiledCompound[],
	declarations: Record<string, string>,
	scoped: boolean,
): void {
	const summary = cascade.summary;
	let keys: string[] | undefined;
	for (const property in declarations) {
		const custom = property.startsWith("--");
		const inputs = property === "all"
			? ["quotes", "content"]
			: custom || property === "quotes" || property === "content"
			? [property]
			: [];
		for (const input of inputs) {
			keys ??= getNamedKeys(written);
			addInputKeys(summary, input, scoped ? null : keys);
		}
		if (custom) {
			const names = getVarNames(declarations[property]);
			if (names === null) {
				summary.pseudoContentKeys = null;
			} else if (names.length > 0) {
				let reads = summary.customPropertyReads.get(property);
				if (reads === undefined) {
					summary.customPropertyReads.set(property, (reads = new Set()));
				}
				for (const name of names) {
					reads.add(name);
				}
			}
		}
	}
	if (
		complex.pseudoElement === null ||
		(declarations.content === undefined && declarations.all === undefined)
	) {
		return;
	}
	const content = declarations.content ?? "";
	if (declarations.all !== undefined) {
		summary.pseudoContentInputs.add("quotes");
		summary.pseudoContentInputs.add("content");
	}
	if (/^\s*inherit\s*$/i.test(content)) {
		summary.pseudoContentInputs.add("content");
	}
	if (/(?:open|close)-quote/i.test(content)) {
		summary.pseudoContentInputs.add("quotes");
	}
	const names = getVarNames(content);
	if (names === null || scoped) {
		summary.pseudoContentKeys = null;
		return;
	}
	for (const name of names) {
		summary.pseudoContentInputs.add(name);
	}
	if (summary.pseudoContentKeys === null) {
		return;
	}
	// The subject's own compound tests the element whose pseudo-element it
	// is, unless it selects through ::part() or ::slotted(), or is :host.
	const last = compounds.length - 1;
	const ownCompound =
		complex.compounds[last].pseudoElement === null && !complex.host;
	for (const [index, nested] of compounds.entries()) {
		const tested = index === last && ownCompound ? nested.slice(1) : nested;
		for (const key of getNamedKeys(tested)) {
			summary.pseudoContentKeys.add(key);
			summary.pseudoContentKeys.add(toASCIILowercase(key));
		}
	}
}

function addInputKeys(
	summary: RuleSummary,
	input: string,
	keys: readonly string[] | null,
): void {
	let declaring = summary.inputKeys.get(input);
	if (declaring === null) {
		return;
	}
	if (keys === null) {
		summary.inputKeys.set(input, null);
		return;
	}
	if (declaring === undefined) {
		summary.inputKeys.set(input, (declaring = new Set()));
	}
	for (const key of keys) {
		declaring.add(key);
		declaring.add(toASCIILowercase(key));
	}
}

// The custom properties a value's var() calls name, or null when one is
// written with an escape, whose name is not read here.
function getVarNames(value: string): string[] | null {
	const names: string[] = [];
	for (const [, name] of value.matchAll(/var\(\s*([^\s,)]*)/gi)) {
		if (name.includes("\\")) {
			return null;
		}
		names.push(name);
	}
	return names;
}

// Whether a change to these keys on an element can give one of its
// descendants' ::before or ::after other content, or take it away. A
// key is `.name`, `#name` or `[name]`, folded to lowercase on a
// quirks-mode page. Content is not inherited, so only a rule testing the
// key above or beside its subject can, or one declaring an inherited
// value the content reads, or a custom property such a value names.
function pseudoContentReached(
	cascade: Cascade,
	keys: readonly string[],
): boolean {
	const summary = cascade.summary;
	const tested = summary.pseudoContentKeys;
	if (tested === null || keys.some((key) => tested.has(key))) {
		return true;
	}
	const inputs = [...summary.pseudoContentInputs];
	const seen = new Set(inputs);
	for (let index = 0; index < inputs.length; index++) {
		const declaring = summary.inputKeys.get(inputs[index]);
		if (
			declaring === null ||
			(declaring !== undefined && keys.some((key) => declaring.has(key)))
		) {
			return true;
		}
		for (const name of summary.customPropertyReads.get(inputs[index]) ?? []) {
			if (!seen.has(name)) {
				seen.add(name);
				inputs.push(name);
			}
		}
	}
	return false;
}

// Whether a change to the attribute can give the element's descendants'
// ::before or ::after other content. Only a class change is told apart,
// and only with its old value, which names the classes that left.
function attributeReachesPseudoContent(
	cascade: Cascade,
	element: Element,
	name: string,
	oldValue: string | null,
): boolean {
	if (name !== "class" || oldValue === null) {
		return true;
	}
	const quirks = getOwnerDocument(element)?.compatMode === "BackCompat";
	const before = getValueTokens(oldValue);
	const after = getClassTokens(element);
	const keys = ["[class]"];
	for (const token of after) {
		if (!before.has(token)) {
			keys.push(`.${quirks ? toASCIILowercase(token) : token}`);
		}
	}
	for (const token of before) {
		if (!after.has(token)) {
			keys.push(`.${quirks ? toASCIILowercase(token) : token}`);
		}
	}
	return pseudoContentReached(cascade, keys);
}

function parseSelector(
	cascade: Cascade,
	selector: string,
	block: CSSValues.DeclarationBlock,
	scope?: Node,
	uaOriginSheet?: boolean,
	namespaces?: SelectorNamespaces,
	context: CSSValues.RuleContext = UNCONDITIONAL,
): void {
	if (startsTransitions(block)) {
		cascade.transitionsExist = true;
	}
	const layer = context.layer;
	let compiled: CompiledSelector;
	try {
		compiled = compileSelector(selector, {
			namespaces,
			relative: true,
			pseudoElements: true,
			internal: uaOriginSheet || (scope != null && isUAShadowTree(scope)),
		});
	} catch (_err) {
		// Only the shape of a sheet's selector was checked when the rule was
		// parsed. A prefix no `@namespace` declared is rejected here.
		return;
	}
	const complex = compiled.list[0];
	// Outside an @scope, a selector opening with a combinator has nothing to
	// be relative to, and selects nothing.
	if (context.scopes.length === 0 && opensWithCombinator(complex)) {
		return;
	}
	// A :has() rule reads DOWN the tree, the one relational direction the
	// per-target invalidation cannot see, so its anchors enable the
	// ancestor sweep only for documents that need it.
	const rules = getScopeRules(cascade, scope);
	noteHasRules(cascade, rules, complex);
	const compounds: CompiledCompound[][] = [];
	const written: CompiledCompound[] = [];
	for (let index = 0; index < complex.compounds.length; index++) {
		const nested = getWrittenCompounds(complex, index);
		compounds.push(nested);
		written.push(...nested);
	}
	const pseudoClasses = getPseudoClassNames(written);
	if (pseudoClasses.includes("hover")) {
		rules.hover = true;
	}
	let scopes: readonly CSSValues.ScopeCondition[] | undefined;
	if (context.scopes.length > 0) {
		scopes = context.scopes;
		cascade.summary.scopedRulesExist = true;
	}
	indexReachingKeys(
		cascade,
		complex,
		compounds,
		written,
		pseudoClasses,
		block.declarations,
		scope,
	);
	indexPseudoContentKeys(
		cascade,
		complex,
		compounds,
		written,
		block.declarations,
		context.scopes.length > 0,
	);
	if (usesCounters(block)) {
		cascade.summary.counterRulesExist = true;
	}
	const origin = uaOriginSheet || (scope != null && isUAShadowTree(scope))
		? "ua"
		: "author";
	// The UA sheet's own `li { display: list-item }` is covered by the tag
	// tests that read this flag. Set by the UA sheet too, the flag was
	// always on, and every element paid for a ::marker it could not have.
	const gated = origin === "author" || readingOtherUASheet;
	if (gated && isListItemBlock(block)) {
		cascade.summary.listItemRulesExist = true;
	}
	if (gated && mayPlaceMarkerInside(block)) {
		cascade.summary.insideMarkerRulesExist = true;
	}
	if (origin === "author" && complex.pseudoElement?.name === "marker") {
		cascade.summary.markerRulesExist = true;
	}
	if (scope != null) {
		cascade.scopedTrees.add(scope);
	}
	cascade.parsedRules.push({
		selector: compiled,
		block,
		origin,
		scope,
		layer,
		layerRank: 0,
		scopes,
	});
}

// Positions in the rule list, filed by what a rule's subject requires.
interface RuleBuckets {
	id: number;
	keyed: Map<string, number[]>;
	// The rest by the element name their subject requires, so a span never
	// tries the rules for inputs and table cells.
	tagged: Map<string, number[]>;
	unkeyedPositions: number[];
	// A pseudo-element's rules apart, filed by what their subject requires
	// of the host, since they match through the host and style no element
	// outside a shadow tree. A rule through ::part() or :host stays unkeyed.
	pseudoKeyed: Map<string, number[]>;
	pseudoTagged: Map<string, number[]>;
	pseudoUnkeyedPositions: number[];
}

function createRuleBuckets(id: number): RuleBuckets {
	return {
		id,
		keyed: new Map(),
		tagged: new Map(),
		unkeyedPositions: [],
		pseudoKeyed: new Map(),
		pseudoTagged: new Map(),
		pseudoUnkeyedPositions: [],
	};
}

// Farther from any element than any scoping root can be.
const UNSCOPED = Number.MAX_SAFE_INTEGER;

// The parsed rules filed by the id or class their rightmost compound
// requires, as a browser's rule set files them, so an element tries only
// the rules that could match it. Rebuilt when the rule list changes.
interface RuleIndex extends RuleBuckets {
	rules: ParsedCSSRule[];
	length: number;
	// A shadow tree's rules apart, by the tree: they reach its elements,
	// its host and what is slotted into it, and no other tree's elements
	// try them.
	scoped: Map<Node, RuleBuckets>;
	// A quirks-mode document matches ids and classes without regard to
	// case, so its rules are filed, and looked up, by the lowercase key.
	quirks: boolean;
	// By position, the bits, in an element's ancestor filter, of the names,
	// ids and classes the rule's compounds left of a descendant or child
	// combinator require, so an element whose ancestors have none of one is
	// ruled out without running the selector. Undefined when the rule
	// requires nothing of its ancestors, or reads them some other way.
	ancestorBits: Array<Uint32Array | undefined>;
	// Candidates by the name, id and classes that chose them, since elements
	// alike in those, like an editor's lines, try the same rules.
	candidates: Map<string, CandidateRules>;
}

// The rules an element could match, in cascade order, with the ancestor
// bits of each.
interface CandidateRules {
	rules: ParsedCSSRule[];
	ancestorBits: Array<Uint32Array | undefined>;
	// What matching against them can read, once asked.
	reads?: CandidateReads;
}

// Where a node a match reads stands from the element matched: the element
// itself, an ancestor or a host above it, a sibling before it, what is
// under it or after it among its siblings, which only a :has() on it
// reads, any sibling, which an `of S` list reads, the slot it is assigned
// to or what is above that, and anywhere else. `under-left` and
// `after-left` are for a node reached by a step up from one under or
// after the element, which may be under it still or above it.
type ReadPlace =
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

// What matching an element against a list of candidate rules can read of
// the document, by where the node read stands: `.name`, `#name` and
// `@name` for a class, an id and an attribute, `:name` for a state, and
// `kids:` and `empty` for where a node other than the element stands
// among its siblings. `places` holds those the element's own place is
// read by. Derived from the selectors alone, as matchFrom reads them, so
// it holds whatever a match of any element with these candidates reads.
interface CandidateReads {
	above: Set<string>;
	before: Set<string>;
	under: Set<string>;
	after: Set<string>;
	siblings: Set<string>;
	slot: Set<string>;
	anywhere: Set<string>;
	places: Set<string>;
}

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

function addRead(reads: CandidateReads, place: ReadPlace, read: string): void {
	if (place === "self") {
		if (read.startsWith("kids:") || read === "empty") {
			reads.places.add(read);
		}
		return;
	}
	if (place === "under-left" || place === "after-left") {
		reads[place === "under-left" ? "under" : "after"].add(read);
		reads.above.add(read);
		return;
	}
	// A slot's tree ends at its host, which is above the element.
	if (place === "slot") {
		reads.above.add(read);
	}
	reads[place].add(read);
}

// `relative` while the steps are a :has() argument's own, which stay
// under the element or after it.
function getPlaceBefore(place: ReadPlace, relative: boolean): ReadPlace {
	switch (place) {
		case "self":
		case "before":
			return "before";
		case "under":
		case "siblings":
			return place;
		case "after":
			return relative ? "after" : "anywhere";
		default:
			return "anywhere";
	}
}

function getPlaceAbove(place: ReadPlace, relative: boolean): ReadPlace {
	switch (place) {
		case "self":
		case "before":
		case "siblings":
			return "above";
		case "under":
			return relative ? "under" : "under-left";
		case "after":
			return relative ? "after" : "after-left";
		default:
			return place;
	}
}

// `relative` for a :has() argument, whose first compound is the anchor.
function addComplexReads(
	reads: CandidateReads,
	complex: CompiledComplex,
	place: ReadPlace,
	relative = false,
): void {
	for (let index = complex.compounds.length - 1; index >= 0; index--) {
		if (!relative || index > 0) {
			addCompoundReads(reads, complex.compounds[index], place);
		}
		if (index === 0) {
			break;
		}
		const combinator = complex.combinators[index - 1];
		if (combinator === "+" || combinator === "~") {
			addRead(reads, place, combinator === "+" ? "kids:prev" : "kids:start");
			place = getPlaceBefore(place, relative);
		} else {
			place = getPlaceAbove(place, relative);
		}
	}
}

function addCompoundReads(
	reads: CandidateReads,
	compound: CompiledCompound,
	place: ReadPlace,
): void {
	const through = compound.pseudoElement;
	if (through !== null && through.selects !== null) {
		for (const each of through.selects.list) {
			addComplexReads(reads, each, place);
		}
	}
	if (through !== null && through.after !== null) {
		addCompoundReads(reads, through.after, place);
	}
	// What is written before ::slotted() or ::part() is tested of the slot
	// or the host.
	if (compound.origin !== null && place === "self") {
		place = through !== null && through.name === "slotted" ? "slot" : "above";
	}
	for (const id of compound.ids) {
		addRead(reads, place, `#${id}`);
	}
	for (const name of compound.classes) {
		addRead(reads, place, `.${name}`);
	}
	for (const name of compound.attributes) {
		addRead(reads, place, `@${name}`);
	}
	for (const {name, args} of compound.pseudoClasses) {
		const places = PLACE_READS[name];
		if (places !== undefined) {
			for (const each of places) {
				addRead(reads, place, each);
			}
		}
		switch (name) {
			case "is":
			case "where":
			case "matches":
			case "not":
			case "host":
				for (const argument of args) {
					addComplexReads(reads, argument, place);
				}
				break;
			case "host-context":
				for (const argument of args) {
					addComplexReads(reads, argument, place);
					addComplexReads(reads, argument, "above");
				}
				break;
			case "has":
				for (const argument of args) {
					const across =
						argument.combinators[0] === "+" || argument.combinators[0] === "~";
					const below = place !== "self"
						? "anywhere"
						: across ? "after" : "under";
					// Whatever comes or goes there, named or not.
					addRead(reads, below, "*");
					addComplexReads(reads, argument, below, true);
				}
				break;
			case "nth-child":
			case "nth-last-child":
				for (const argument of args) {
					addComplexReads(
						reads,
						argument,
						place === "self" ? "siblings" : "anywhere",
					);
				}
				break;
			case "root":
			case "scope":
				break;
			default:
				if (places === undefined) {
					addRead(reads, place, `:${name}`);
				}
		}
	}
}

// What matching against the candidates can read, worked out once for
// each list. `held` keeps one for all the lists that read the same.
function getCandidateReads(
	candidates: CandidateRules,
	held: Map<string, CandidateReads>,
): CandidateReads {
	if (candidates.reads !== undefined) {
		return candidates.reads;
	}
	let reads: CandidateReads = {
		above: new Set(),
		before: new Set(),
		under: new Set(),
		after: new Set(),
		siblings: new Set(),
		slot: new Set(),
		anywhere: new Set(),
		places: new Set(),
	};
	for (const rule of candidates.rules) {
		const complex = getComplex(rule);
		const pseudo = complex.pseudoElement;
		// As getMatchingRules matches each: a ::slotted() rule against the
		// slot, any other rule through a pseudo-element against the host.
		const place = pseudo === null
			? "self"
			: pseudo.name === "slotted" ? "slot" : "above";
		addComplexReads(reads, complex, place);
		if (pseudo !== null && pseudo.selects !== null) {
			for (const each of pseudo.selects.list) {
				addComplexReads(reads, each, "self");
			}
		}
		if (pseudo !== null && pseudo.after !== null) {
			addCompoundReads(reads, pseudo.after, "self");
		}
		for (const condition of rule.scopes ?? []) {
			for (const selector of [
				...condition.roots ?? [],
				...condition.rootsInOuter,
				...condition.limits,
			]) {
				for (const each of selector.list) {
					addComplexReads(reads, each, "above");
				}
			}
		}
	}
	const text = getReadsText(reads);
	const same = held.get(text);
	if (same === undefined) {
		held.set(text, reads);
	} else {
		reads = same;
	}
	candidates.reads = reads;
	return reads;
}

function getReadsText(reads: CandidateReads): string {
	let text = "";
	for (const [place, names] of Object.entries(reads)) {
		text += `${place}=${[...names as Set<string>].sort().join(" ")};`;
	}
	return text;
}

/**
 * How much the candidate lists the document has made read of it: the
 * lists, the distinct sets of reads among them, the reads those hold and
 * their length as text, and how many styles noted each place read.
 */
export function getCandidateReadCounts(
	document: globalThis.Document,
): Record<string, number> {
	const cascade = documentCascades.get(document as unknown as Document)!;
	const counts: Record<string, number> = {
		lists: 0,
		rules: 0,
		distinct: 0,
		reads: 0,
		characters: 0,
		largest: 0,
	};
	const distinct = new Map<string, CandidateReads>();
	for (const candidates of getRuleIndex(cascade, false).candidates.values()) {
		const reads = getCandidateReads(candidates, distinct);
		counts.lists++;
		counts.rules += candidates.rules.length;
		for (const [place, names] of Object.entries(reads)) {
			counts[place] = (counts[place] ?? 0) + (names.size > 0 ? 1 : 0);
		}
	}
	for (const [text, reads] of distinct) {
		let size = 0;
		for (const names of Object.values(reads)) {
			size += (names as Set<string>).size;
		}
		counts.reads += size;
		counts.characters += text.length;
		counts.largest = Math.max(counts.largest, size);
	}
	counts.distinct = distinct.size;
	const elements = [...document.querySelectorAll("*")];
	for (const root of cascade.shadowRoots) {
		elements.push(...root.querySelectorAll("*"));
	}
	const names = [
		"above",
		"before",
		"under",
		"after",
		"siblings",
		"filtered",
		"elsewhere",
	];
	for (const element of elements) {
		const slots = cascade.computedStyleCache.get(element as unknown as Element);
		if (slots === undefined) {
			continue;
		}
		counts.styles = (counts.styles ?? 0) + 1;
		if (slots.placesRead === 0) {
			counts.readNoPlace = (counts.readNoPlace ?? 0) + 1;
		}
		for (let bit = 0; bit < names.length; bit++) {
			if ((slots.placesRead & (1 << bit)) !== 0) {
				const name = `read ${names[bit]}`;
				counts[name] = (counts[name] ?? 0) + 1;
			}
		}
	}
	return counts;
}

// ":root" when the rightmost compound must be the root, or else the id or
// a class it requires, as "#id" or ".class", or with neither and no
// element name, an attribute, as "[name]", which files the rule where only
// elements with it look. Undefined when it requires none of them.
function getSubjectKey(rule: ParsedCSSRule): string | undefined {
	const complex = getComplex(rule);
	const required = getRequiredKeys(
		complex.compounds[complex.compounds.length - 1],
	);
	return required.root
		? ":root"
		: required.ids.length > 0
		? `#${required.ids[0]}`
		: required.classes.length > 0
		? `.${required.classes[0]}`
		: required.tag === null && required.attributes.length > 0
		? `[${required.attributes[0]}]`
		: undefined;
}

const MAX_CANDIDATE_LISTS = 4096;

// The names one of which a subject like `:where(td, th)` requires, or
// null when it requires none of a list.
function getSubjectTagAlternatives(complex: CompiledComplex): string[] | null {
	const subject = complex.compounds[complex.compounds.length - 1];
	if (subject.pseudoElement !== null) {
		return null;
	}
	for (const {name, args} of subject.pseudoClasses) {
		if ((name !== "is" && name !== "where") || args.length < 2) {
			continue;
		}
		const tags: string[] = [];
		for (const argument of args) {
			const tag = argument.compounds.length === 1
				? getRequiredTag(argument.compounds[0])
				: null;
			if (tag === null) {
				break;
			}
			tags.push(tag);
		}
		if (tags.length === args.length) {
			return tags;
		}
	}
	return null;
}

// What a selector is filed under, which the index is built from each time
// the rules change.
const ruleFilings = new WeakMap<
	CompiledComplex,
	{
		ancestorBits: Uint32Array | undefined;
		subjectKey: string | undefined;
		subjectTag: string | undefined;
	}
>();

// Files the rule at a position, and returns its ancestor bits.
function fileRule(
	index: RuleIndex,
	position: number,
	rule: ParsedCSSRule,
): Uint32Array | undefined {
	const complex = getComplex(rule);
	const pseudo = complex.pseudoElement !== null;
	const host = reachesHost(rule);
	let filing = ruleFilings.get(complex);
	if (filing === undefined) {
		filing = {
			ancestorBits: getAncestorBits(complex),
			subjectKey: getSubjectKey(rule),
			subjectTag: getSubjectTag(rule),
		};
		ruleFilings.set(complex, filing);
	}
	const bits = pseudo || host || rule.scopes ? undefined : filing.ancestorBits;
	let filed: RuleBuckets = index;
	if (rule.scope !== undefined) {
		let scoped = index.scoped.get(rule.scope);
		if (scoped === undefined) {
			scoped = createRuleBuckets(index.scoped.size + 1);
			index.scoped.set(rule.scope, scoped);
		}
		filed = scoped;
	}
	// A ::slotted() rule styles the element it is tried on, and its
	// names describe the slot, so it is filed under no name.
	if (isOfSlotted(rule)) {
		filed.unkeyedPositions.push(position);
		return bits;
	}
	// A :host rule matches through the tree's host, so it is not filed
	// under the element.
	if (host || isOfPart(rule)) {
		(pseudo ? filed.pseudoUnkeyedPositions : filed.unkeyedPositions)
			.push(position);
		return bits;
	}
	const subjectKey = filing.subjectKey;
	const key = subjectKey === undefined
		? filing.subjectTag
		: index.quirks && subjectKey[0] !== "[" && subjectKey !== ":root"
			? toASCIILowercase(subjectKey)
			: subjectKey;
	if (key === undefined) {
		const tags = getSubjectTagAlternatives(complex);
		if (tags === null) {
			(pseudo ? filed.pseudoUnkeyedPositions : filed.unkeyedPositions)
				.push(position);
			return bits;
		}
		const tagged = pseudo ? filed.pseudoTagged : filed.tagged;
		for (const tag of tags) {
			const bucket = tagged.get(tag);
			if (bucket === undefined) {
				tagged.set(tag, [position]);
			} else if (bucket.at(-1) !== position) {
				bucket.push(position);
			}
		}
		return bits;
	}
	const buckets = subjectKey === undefined
		? pseudo ? filed.pseudoTagged : filed.tagged
		: pseudo ? filed.pseudoKeyed : filed.keyed;
	const bucket = buckets.get(key);
	if (bucket === undefined) {
		buckets.set(key, [position]);
	} else {
		bucket.push(position);
	}
	return bits;
}

// The index after rules joined the list it was built from: every position
// moved past the ones that went in before it, and the fresh rules filed.
// `at` is the old position each fresh rule went in before.
function shiftRuleIndex(
	index: RuleIndex,
	merged: ParsedCSSRule[],
	fresh: ParsedCSSRule[],
	at: Int32Array,
): void {
	const start = index.length;
	const moved = new Int32Array(start);
	for (let position = 0, before = 0; position < start; position++) {
		while (before < at.length && at[before] <= position) {
			before++;
		}
		moved[position] = position + before;
	}
	const move = (positions: number[]): void => {
		for (let at = 0; at < positions.length; at++) {
			positions[at] = moved[positions[at]];
		}
	};
	for (const filed of [index, ...index.scoped.values()]) {
		move(filed.unkeyedPositions);
		move(filed.pseudoUnkeyedPositions);
		for (
			const buckets of [
				filed.keyed,
				filed.tagged,
				filed.pseudoKeyed,
				filed.pseudoTagged,
			]
		) {
			for (const positions of buckets.values()) {
				move(positions);
			}
		}
	}
	const bits: Array<Uint32Array | undefined> = new Array(merged.length);
	for (let position = 0; position < start; position++) {
		bits[moved[position]] = index.ancestorBits[position];
	}
	// A candidate list kept is one the fresh rules cannot join: theirs are
	// under trees no list was made with.
	if (fresh.some((rule) =>
		rule.scope === undefined || index.scoped.has(rule.scope),
	)) {
		index.candidates = new Map();
	}
	index.rules = merged;
	index.length = merged.length;
	index.ancestorBits = bits;
	for (let order = 0; order < fresh.length; order++) {
		const position = at[order] + order;
		bits[position] = fileRule(index, position, fresh[order]);
	}
}

function getRuleIndex(cascade: Cascade, quirks: boolean): RuleIndex {
	const rules = cascade.parsedRules;
	let index = ruleIndexes.get(cascade);
	if (
		index !== undefined &&
		index.rules === rules &&
		index.length === rules.length &&
		index.quirks === quirks
	) {
		return index;
	}
	index = {
		...createRuleBuckets(0),
		rules,
		length: rules.length,
		quirks,
		scoped: new Map(),
		ancestorBits: [],
		candidates: new Map(),
	};
	for (let position = 0; position < rules.length; position++) {
		index.ancestorBits.push(fileRule(index, position, rules[position]));
	}
	ruleIndexes.set(cascade, index);
	return index;
}

function getIdValue(element: Element): string | null {
	const attributes = getAttributeList(element);
	for (let index = 0; index < attributes.length; index++) {
		const attribute = attributes[index];
		if (
			attribute.extra.localName === "id" && attribute.extra.namespace === null
		) {
			return attribute.extra.value;
		}
	}
	return null;
}

// The rules an element could match, in the order they were parsed, which
// the cascade's order of appearance relies on.
// The rules that could match the element, in cascade order: its own,
// and with a host given, the pseudo-element rules that could match
// through that host.
function getCandidateRules(
	cascade: Cascade,
	element: Element | null,
	host: Element | null = null,
): CandidateRules {
	const subject = (element ?? host)!;
	const quirks = subject.ownerDocument?.compatMode === "BackCompat";
	const index = getRuleIndex(cascade, quirks);
	// The document's rules, and those of the trees that reach the element:
	// its own, the one it hosts, and the one it is slotted into.
	const filed: RuleBuckets[] = [index];
	if (index.scoped.size > 0) {
		for (
			const tree of element === null
				? [host!.getRootNode(), getShadowRoot(host!)]
				: [
					element.getRootNode(),
					getShadowRoot(element),
					element.parentElement && getShadowRoot(element.parentElement),
					host && host.getRootNode(),
				]
		) {
			const scoped = tree ? index.scoped.get(tree as Node) : undefined;
			if (scoped !== undefined && !filed.includes(scoped)) {
				filed.push(scoped);
			}
		}
	}
	let key = "";
	for (const buckets of filed) {
		if (buckets !== index) {
			key += `@${buckets.id} `;
		}
		if (element !== null) {
			key += getCandidateKey(element, quirks, buckets.keyed);
		}
		if (host !== null) {
			key += ` ::${getCandidateKey(host, quirks, buckets.pseudoKeyed)} `;
		}
	}
	let candidates = index.candidates.get(key);
	if (candidates !== undefined) {
		return candidates;
	}
	const positions = new Set<number>();
	for (const buckets of filed) {
		if (element !== null) {
			addCandidatePositions(
				positions,
				element,
				quirks,
				buckets.unkeyedPositions,
				buckets.tagged,
				buckets.keyed,
			);
		}
		if (host !== null) {
			addCandidatePositions(
				positions,
				host,
				quirks,
				buckets.pseudoUnkeyedPositions,
				buckets.pseudoTagged,
				buckets.pseudoKeyed,
			);
		}
	}
	const sorted = Int32Array.from(positions).sort();
	// A tree's rules may stand after rules they go before: see
	// appendScopedRules.
	if (filed.length > 1 && cascade.rulesAppended) {
		const order = Array.from(sorted).sort((a, b) =>
			compareRules(index.rules[a], index.rules[b]) || a - b);
		sorted.set(order);
	}
	candidates = {
		rules: Array.from(sorted, (position) => index.rules[position]),
		ancestorBits: Array.from(
			sorted,
			(position) => index.ancestorBits[position],
		),
	};
	if (index.candidates.size < MAX_CANDIDATE_LISTS) {
		index.candidates.set(key, candidates);
	}
	return candidates;
}

// The name, and only the id and classes some rule is filed under, so a
// table of rows with ids of their own still shares one candidate list.
function getCandidateKey(
	element: Element,
	quirks: boolean,
	keyed: Map<string, number[]>,
): string {
	const ownId = getIdValue(element);
	const id = quirks && ownId !== null ? toASCIILowercase(ownId) : ownId;
	let key = getLocalName(element);
	if (id !== null && keyed.has(`#${id}`)) {
		key += ` #${id}`;
	}
	for (const name of getClassTokens(element)) {
		const token = `.${quirks ? toASCIILowercase(name) : name}`;
		if (keyed.has(token)) {
			key += ` ${token}`;
		}
	}
	const attributes = getAttributeList(element);
	for (let index = 0; index < attributes.length; index++) {
		const attribute = attributes[index];
		const token = getAttributeKey(attribute.extra.localName);
		if (keyed.has(token)) {
			key += ` ${token}`;
		}
	}
	if (isDocumentElement(element)) {
		key += " :root";
	}
	return key;
}

// By name, as a page writes a few names many times. A name the map
// cannot hold is spelled each time.
const attributeKeys = new Map<string, string>();

function getAttributeKey(localName: string): string {
	let key = attributeKeys.get(localName);
	if (key === undefined) {
		key = `[${toASCIILowercase(localName)}]`;
		if (attributeKeys.size < 1024) {
			attributeKeys.set(localName, key);
		}
	}
	return key;
}

function addCandidatePositions(
	positions: Set<number>,
	element: Element,
	quirks: boolean,
	unkeyed: readonly number[],
	tagged: Map<string, number[]>,
	keyed: Map<string, number[]>,
): void {
	for (const position of unkeyed) {
		positions.add(position);
	}
	// A foreign element's name keeps its case, and a type selector may
	// still match it lowercased, as isRuleMatch allows.
	const tag = getLocalName(element);
	const lower = toASCIILowercase(tag);
	for (const name of lower === tag ? [tag] : [tag, lower]) {
		for (const position of tagged.get(name) ?? []) {
			positions.add(position);
		}
	}
	const ownId = getIdValue(element);
	if (ownId !== null) {
		const id = quirks ? toASCIILowercase(ownId) : ownId;
		for (const position of keyed.get(`#${id}`) ?? []) {
			positions.add(position);
		}
	}
	for (const name of getClassTokens(element)) {
		const token = quirks ? toASCIILowercase(name) : name;
		for (const position of keyed.get(`.${token}`) ?? []) {
			positions.add(position);
		}
	}
	for (const attribute of getAttributeList(element)) {
		for (
			const position of keyed.get(getAttributeKey(attribute.extra.localName)) ??
				[]
		) {
			positions.add(position);
		}
	}
	if (isDocumentElement(element)) {
		for (const position of keyed.get(":root") ?? []) {
			positions.add(position);
		}
	}
}

// An element's ancestor filter: two bits for the name, id and each class
// of every ancestor, a shadow tree's host and its own ancestors included,
// folded to lowercase. A key whose bits are missing is on no ancestor.
// Folding and shared bits only let more rules through to their selectors.
// Mutations drop every filter, as they drop what else the cascade holds.
const FILTER_WORDS = 8;
const EMPTY_FILTER = new Uint32Array(FILTER_WORDS);

function getAncestorFilter(cascade: Cascade, element: Element): Uint32Array {
	const above = getFilterParent(element);
	return above === null ? EMPTY_FILTER : getChildFilter(cascade, above);
}

// The element a filter takes keys from above `element`: its parent, or a
// shadow tree's host.
function getFilterParent(element: Element): Element | null {
	const parent: Node | null = element.parentNode;
	return parent === null
		? null
		: isShadowRoot(parent)
		? parent.host as Element
		: getNodeType(parent) === ELEMENT_NODE ? parent as Element : null;
}

// What every child of `parent` has above it, which its children share
// rather than each keep a copy of: the parent's own keys over its
// ancestors'.
function getChildFilter(cascade: Cascade, parent: Element): Uint32Array {
	const filters = cascade.ancestorFilters;
	const chain: Element[] = [];
	let filter: Uint32Array | undefined;
	for (let at: Element | null = parent; at !== null; at = getFilterParent(at)) {
		filter = filters.get(at);
		if (filter !== undefined) {
			break;
		}
		chain.push(at);
	}
	for (let i = chain.length - 1; i >= 0; i--) {
		const at = chain[i];
		const next = new Uint32Array(filter ?? EMPTY_FILTER);
		addFilterKey(next, `<${toASCIILowercase(getLocalName(at))}`);
		const id = getIdValue(at);
		if (id !== null) {
			addFilterKey(next, `#${toASCIILowercase(id)}`);
		}
		for (const name of getClassTokens(at)) {
			addFilterKey(next, `.${toASCIILowercase(name)}`);
		}
		filters.set(at, next);
		filter = next;
	}
	return filter!;
}

// A filter is kept only with its parent's, so where an element has none,
// nothing under it has one.
function dropFiltersUnder(cascade: Cascade, element: Element): void {
	if (!cascade.ancestorFilters.delete(element)) {
		return;
	}
	for (
		let child = element.firstElementChild;
		child !== null;
		child = child.nextElementSibling
	) {
		dropFiltersUnder(cascade, child as Element);
	}
	const shadow = getShadowRoot(element);
	if (shadow !== null) {
		for (
			let child = shadow.firstElementChild;
			child !== null;
			child = child.nextElementSibling
		) {
			dropFiltersUnder(cascade, child as Element);
		}
	}
}

function addFilterKey(filter: Uint32Array, key: string): void {
	const hash = hashFilterKey(key);
	filter[(hash & 255) >>> 5] |= 1 << (hash & 31);
	filter[((hash >>> 8) & 255) >>> 5] |= 1 << ((hash >>> 8) & 31);
}

// FNV-1a.
function hashFilterKey(key: string): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < key.length; i++) {
		hash ^= key.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

function hasAncestorBits(filter: Uint32Array, bits: Uint32Array): boolean {
	for (let i = 0; i < FILTER_WORDS; i++) {
		if ((bits[i] & ~filter[i]) !== 0) {
			return false;
		}
	}
	return true;
}

// The keys a selector's compounds require of the subject's ancestors: a
// compound followed by a descendant or child combinator matches an
// ancestor of the compound after it, and that compound is the subject,
// one of its ancestors, or a sibling of one, so an ancestor of the
// subject either way. One followed by a sibling combinator need not be.
function getAncestorBits(complex: CompiledComplex): Uint32Array | undefined {
	const bits = new Uint32Array(FILTER_WORDS);
	let any = false;
	for (let i = 0; i < complex.compounds.length - 1; i++) {
		if (isSiblingCombinator(complex.combinators[i])) {
			continue;
		}
		const {tag, ids, classes} = getRequiredKeys(complex.compounds[i]);
		if (tag !== null) {
			addFilterKey(bits, `<${toASCIILowercase(tag)}`);
			any = true;
		}
		for (const id of ids) {
			addFilterKey(bits, `#${toASCIILowercase(id)}`);
			any = true;
		}
		for (const name of classes) {
			addFilterKey(bits, `.${toASCIILowercase(name)}`);
			any = true;
		}
	}
	return any ? bits : undefined;
}

// What tests trace of matching, to find the elements a change failed to
// restyle: which elements' matches read what of which nodes.
interface MatchTrace {
	// Counts matches, changes and :has() answers asked again, so each is
	// before or after another.
	clock: number;
	// The list the match under way notes its reads in.
	reads: unknown[] | null;
	// When each element was last matched.
	matched: WeakMap<Element, number>;
	// By node and what was read of it, the elements whose match read it,
	// with when and for which rule.
	readers: WeakMap<Node, Map<string, Map<Element, TracedRead>>>;
	// When each :has() anchor was last asked again.
	asked: WeakMap<Element, number>;
	// The styles already noted as missed.
	missed: WeakSet<object>;
	// The readers noted as unmarked in the check running.
	unmarked: WeakSet<Element>;
	// The candidates of the match being traced.
	candidates: CandidateRules | null;
	// One set of reads for all the candidate lists that read the same.
	readSets: Map<string, CandidateReads>;
	// The reads each element's last match could make.
	labels: WeakMap<Element, CandidateReads>;
	// The elements whose style was dropped or left to be matched again
	// since the last check.
	restyled: Set<Element>;
	// The changes of state not yet checked. A state can change while the
	// records of other changes wait, so each is checked with the records
	// handled next, or at the frame.
	unchecked: TracedChange[];
}

type TracedRead = [at: number, rule: ParsedCSSRule | null];

interface TracedChange {
	node: Node;
	kind: "attribute" | "state" | "children" | "text";
	// What of the node changed, named as a match's reads are.
	reads: Set<string>;
	// The attribute changed, where a pseudo-class may read it.
	attribute?: string;
	at: number;
	record: MutationRecord | null;
	text: string;
}

function createMatchTrace(): MatchTrace | null {
	const env = (globalThis as {process?: {env?: Record<
		string,
		string | undefined
	>;};}).process?.env;
	if (!env?.TERMDOM_TRACE) {
		return null;
	}
	return {
		clock: 0,
		reads: null,
		matched: new WeakMap(),
		readers: new WeakMap(),
		asked: new WeakMap(),
		missed: new WeakSet(),
		unmarked: new WeakSet(),
		candidates: null,
		readSets: new Map(),
		labels: new WeakMap(),
		restyled: new Set(),
		unchecked: [],
	};
}

function fileMatchReads(
	trace: MatchTrace,
	element: Element,
	reads: unknown[],
): void {
	const at = ++trace.clock;
	trace.matched.set(element, at);
	let rule: ParsedCSSRule | null = null;
	for (let index = 0; index < reads.length; index += 2) {
		const node = reads[index] as Node;
		const read = reads[index + 1] as string;
		if (read === "rule") {
			rule = node as unknown as ParsedCSSRule;
			continue;
		}
		if (read === "appearance" || read === "appearance read") {
			continue;
		}
		let byRead = trace.readers.get(node);
		if (byRead === undefined) {
			trace.readers.set(node, (byRead = new Map()));
		}
		let readers = byRead.get(read);
		if (readers === undefined) {
			byRead.set(read, (readers = new Map()));
		}
		readers.set(element, [at, rule]);
	}
}

function stepsAbove(node: Node): Node | null {
	const parent = node.parentNode as Node | null;
	return parent ?? (isShadowRoot(node) ? node.host as unknown as Node : null);
}

// A rule the ancestor filter rejects reads, of the document, only the
// classes and ids above the element. Matched anyway, it names them.
function traceFilteredRule(
	cascade: Cascade,
	element: Element,
	rule: ParsedCSSRule,
	root: Node,
): void {
	const reads = cascade.trace!.reads!;
	const from = reads.length;
	const kept = {hasAsked: cascade.hasAsked, hasResults: cascade.hasResults};
	cascade.hasAsked = new WeakMap();
	cascade.hasResults = null;
	// What this match reads is no place the page's match read.
	const places = takePlacesRead();
	let matches: boolean;
	try {
		matches = isRuleMatch(element, rule, root);
	} finally {
		Object.assign(cascade, kept);
		takePlacesRead();
		addPlacesRead(places);
	}
	const read = reads.splice(from);
	for (let index = 0; index < read.length; index += 2) {
		const name = read[index + 1] as string;
		if (name[0] !== "." && name[0] !== "#") {
			continue;
		}
		for (
			let above = stepsAbove(element as unknown as Node);
			above !== null;
			above = stepsAbove(above)
		) {
			if (above === read[index]) {
				reads.push(above, name);
				break;
			}
		}
	}
	if (matches) {
		throw createInvariantError(
			"The ancestor filter rejected a rule that matches",
		);
	}
}

// The rules the element matches now, asked without a trace or an answer
// kept.
function matchUntraced(cascade: Cascade, element: Element): ParsedCSSRule[] {
	const trace = cascade.trace!;
	const kept = {hasAsked: cascade.hasAsked, hasResults: cascade.hasResults};
	const reads = trace.reads;
	trace.reads = null;
	const outer = beginMatchReads(null);
	cascade.hasAsked = new WeakMap();
	cascade.hasResults = null;
	try {
		return getMatchingRules(cascade, element);
	} finally {
		Object.assign(cascade, kept);
		trace.reads = reads;
		endMatchReads(outer);
	}
}

function holdsRules(
	slots: Slots<ComputedStyleDeclaration>,
	rules: ParsedCSSRule[],
): ParsedCSSRule | null | undefined {
	const held = slots.cssRules.filter((rule) => "selector" in rule) as
		ParsedCSSRule[];
	for (let index = 0; index < Math.max(held.length, rules.length); index++) {
		if (held[index] !== rules[index]) {
			return held[index] ?? rules[index] ?? null;
		}
	}
	return undefined;
}

function describeComplex(complex: CompiledComplex, relative = false): string {
	let text = "";
	complex.compounds.forEach((compound, index) => {
		if (index > 0) {
			const combinator = complex.combinators[index - 1];
			text += combinator === " " ? " " : ` ${combinator} `;
		}
		if (relative && index === 0) {
			return;
		}
		text +=
			(compound.tag === null ? "" : "t") +
			"#i".repeat(compound.ids.length) +
			".c".repeat(compound.classes.length) +
			"[a]".repeat(compound.attributes.length) +
			compound.pseudoClasses.map((pseudoClass) =>
				`:${pseudoClass.name}` + (pseudoClass.args.length > 0
					? `(${
						pseudoClass.args.map((argument) =>
							describeComplex(argument, pseudoClass.name === "has"))
							.join(", ")
					})`
					: "")).join("") +
			(compound.pseudoElement === null
				? ""
				: `::${compound.pseudoElement.name}`) || "*";
	});
	return text.trim() +
		(complex.pseudoElement === null ? "" : `::${complex.pseudoElement.name}`);
}

function describeElement(element: Element): string {
	return `${element.localName}${element.id ? `#${element.id}` : ""}${
		[...element.classList].map((name) => `.${name}`).join("")
	}`;
}

const STATES_NO_ATTRIBUTE_SETS = new Set([
	":hover",
	":active",
	":focus",
	":focus-visible",
	":focus-within",
	":empty",
	":first-child",
	":last-child",
	":only-child",
	":nth-child",
	":nth-last-child",
	":first-of-type",
	":last-of-type",
	":only-of-type",
	":nth-of-type",
	":nth-last-of-type",
]);

function changeReaches(
	change: TracedChange,
	read: string,
	prefix: string,
): boolean {
	switch (change.kind) {
		case "children":
			return prefix === ""
				? read.startsWith("kids:") || read === "empty"
				: prefix !== "child:" && read === "*";
		case "text":
			return read === (prefix === "" ? "empty" : ":empty");
		case "state":
			return change.reads.has(read);
		default:
			return change.reads.has(read) ||
				(change.attribute !== undefined &&
					attributeReachesPseudoClass(change.attribute, read));
	}
}

// Whether a change to the attribute can change what the pseudo-class
// makes of its element, as the rules are filed: a state by an attribute
// a state depends on, and one neither keys nor place decide by any.
function attributeReachesPseudoClass(attribute: string, read: string): boolean {
	if (read[0] !== ":" || STATES_NO_ATTRIBUTE_SETS.has(read)) {
		return false;
	}
	const name = read.slice(1);
	if (KEYED_PSEUDO_CLASSES.has(name)) {
		return false;
	}
	return !STATE_PSEUDO_CLASSES.has(name) ||
		CSSValues.isStateAttribute(attribute);
}

// Whether a child that came or went changes where the reader stands, as
// the test that read it counts.
function standsWhereChanged(
	record: MutationRecord,
	read: string,
	reader: Element,
): boolean {
	if (read === "empty" || reader.parentNode !== record.target) {
		return true;
	}
	const {previousSibling, nextSibling, target} = record;
	if (
		(previousSibling !== null && previousSibling.parentNode !== target) ||
		(nextSibling !== null && nextSibling.parentNode !== target)
	) {
		return true;
	}
	switch (read) {
		case "kids:end":
			return nextSibling === null ||
				(reader.compareDocumentPosition(nextSibling) & 4) !== 0;
		case "kids:start":
			return previousSibling === null ||
				(previousSibling.compareDocumentPosition(reader) & 4) !== 0;
		case "kids:prev":
			// Only the element right after the change has another before it.
			for (let node = nextSibling; node !== null; node = node.nextSibling) {
				if (getNodeType(node) === ELEMENT_NODE) {
					return node === reader;
				}
			}
			return false;
		default:
			for (
				let node = previousSibling; node !== null; node = node.previousSibling
			) {
				if (getNodeType(node) === ELEMENT_NODE) {
					return node === reader;
				}
			}
			return false;
	}
}

function forEachReader(
	trace: MatchTrace,
	change: TracedChange,
	visit: (
		reader: Element,
		read: string,
		traced: TracedRead,
		anchor: Element | null,
	) => void,
): void {
	const visitAt = (node: Node, prefix: string): void => {
		const byRead = trace.readers.get(node);
		if (byRead === undefined) {
			return;
		}
		for (const [read, readers] of byRead) {
			const prefixed = /^(?:under|after|child):/.exec(read)?.[0] ?? "";
			if (
				prefixed !== prefix ||
				!changeReaches(change, read.slice(prefix.length), prefix)
			) {
				continue;
			}
			for (const [reader, traced] of readers) {
				if (
					prefix === "" &&
					change.kind === "children" &&
					!standsWhereChanged(change.record!, read, reader)
				) {
					continue;
				}
				visit(
					reader,
					read,
					traced,
					prefix === "under:" || prefix === "after:" ? node as Element : null,
				);
			}
		}
	};
	const {node} = change;
	visitAt(node, "");
	const parent = node.parentNode as Node | null;
	if (parent !== null && change.kind !== "children") {
		visitAt(parent, "child:");
	}
	if (change.kind === "children") {
		visitAt(node, "under:");
		// Those before where the child came or went have it after them.
		const next = change.record!.nextSibling;
		for (
			let child = node.firstChild;
			child !== null && child !== next;
			child = child.nextSibling
		) {
			visitAt(child as Node, "after:");
		}
	}
	for (
		let above: Node | null = node; above !== null; above = stepsAbove(above)
	) {
		if (above !== node) {
			visitAt(above, "under:");
		}
		for (
			let before = above.previousSibling;
			before !== null;
			before = before.previousSibling
		) {
			visitAt(before as Node, "after:");
		}
	}
}

function noteMiss(
	kind: string,
	rule: ParsedCSSRule | null,
	read: string,
	text: string,
	reader: Element,
): void {
	const scope = globalThis as {
		process?: {
			env?: Record<string, string | undefined>;
			pid?: number;
			getBuiltinModule?: (id: string) => unknown;
		};
		termdomMisses?: Map<string, {count: number; examples: string[]}>;
	};
	const misses = (scope.termdomMisses ??= new Map());
	const shape = rule === null ? "?" : describeComplex(getComplex(rule));
	const key = `${kind}\t${shape}\t${
		read.replace(/[.#@][^:]*$/, (name) => name[0])
	}`;
	let miss = misses.get(key);
	if (miss === undefined) {
		misses.set(key, (miss = {count: 0, examples: []}));
	}
	miss.count++;
	if (kind !== "latent" && miss.examples.length < 4) {
		miss.examples.push(`${text} -> ${describeElement(reader)}`);
	}
	if ((miss.count & (miss.count - 1)) !== 0) {
		return;
	}
	const fs = scope.process!.getBuiltinModule?.("node:fs") as
		{writeFileSync(path: string, text: string): void} | undefined;
	fs?.writeFileSync(
		`${scope.process!.env!.TERMDOM_TRACE}.${scope.process!.pid}.json`,
		JSON.stringify([...misses], null, "\t"),
	);
	if (kind === "live" && scope.process!.env!.TERMDOM_TRACE_THROW) {
		throw createInvariantError(`Not restyled: ${key} ${text}`);
	}
}

const ARGUMENT_CLASSES = new Set([
	"is",
	"where",
	"matches",
	"not",
	"has",
	"host",
	"host-context",
	"root",
	"scope",
]);

// A read as a list of candidates names it: a pseudo-class by what it
// reads of the document.
function getNamedReads(read: string): readonly string[] {
	if (read[0] !== ":") {
		return [read];
	}
	const name = read.slice(1);
	if (name === "empty") {
		return ["empty"];
	}
	return PLACE_READS[name] ?? (ARGUMENT_CLASSES.has(name) ? [] : [read]);
}

function countPlaces(places: number): number {
	let count = 0;
	for (let rest = places & ~READ_FILTERED; rest !== 0; rest &= rest - 1) {
		count++;
	}
	return count;
}

// Every read a match made of the document, as traced, is one the
// candidates' reads name at the place the node stands from the element,
// and one of a place the match noted reading. A restyle that asks the two
// what a change reaches is right only while this holds.
function checkReadsNamed(
	trace: MatchTrace,
	element: Element,
	reads: unknown[],
	places: number,
): void {
	const named = trace.candidates === null
		? null
		: getCandidateReads(trace.candidates, trace.readSets);
	if (named === null) {
		return;
	}
	// One no longer in the document is styled for nobody to see.
	if (!element.isConnected) {
		return;
	}
	const own = element as unknown as Node;
	const parent = own.parentNode as Node | null;
	const slot = getSlotOf(element as unknown as DOMElement) as unknown as
		Node | null;
	let rule: ParsedCSSRule | null = null;
	let depth = 0;
	for (let index = 0; index < reads.length; index += 2) {
		const node = reads[index] as Node;
		let read = reads[index + 1] as string;
		if (read === "rule") {
			rule = node as unknown as ParsedCSSRule;
			continue;
		}
		// An element's appearance is read as a whole, by matching every
		// rule of its own, and what follows from it is restyled when it
		// changes: its reads are no reads of this match's candidates.
		if (read === "appearance" || read === "appearance read") {
			depth += read === "appearance" ? 1 : -1;
			continue;
		}
		if (depth > 0) {
			continue;
		}
		// Where the node stands, the places whose reads may name it there,
		// and the places a match that read it noted.
		let stands: string;
		let sets: Array<Set<string>>;
		let noted: number;
		const prefix = /^(under|after|child):/.exec(read);
		const kids = read.startsWith("kids:");
		if (prefix !== null) {
			read = read.slice(prefix[0].length);
			if (prefix[1] === "child") {
				// With no parent, the list is filed on the element.
				const beside = node === (parent ?? own);
				stands = beside ? "siblings" : "anywhere";
				// Filed as one list, whichever of it is read above a sibling.
				sets = beside ? [named.siblings, named.above] : [];
				noted = READ_SIBLINGS;
			} else {
				stands = node === own ? prefix[1] : "anywhere";
				sets = node === own
					? [prefix[1] === "under" ? named.under : named.after]
					: [];
				noted = prefix[1] === "under" ? READ_UNDER : READ_AFTER;
			}
		} else if (node === own) {
			// With no parent, where it stands is filed on the element.
			if (!kids || parent === null) {
				continue;
			}
			stands = "under";
			sets = [named.under];
			noted = READ_UNDER;
		} else if (kids && node === parent) {
			stands = "places";
			sets = [named.places, named.before, named.after, named.siblings];
			noted = READ_BEFORE | READ_AFTER | READ_SIBLINGS;
			// Where the element itself stands is read with no step taken.
			if (named.places.has(read)) {
				continue;
			}
		} else if (stepsFrom(own, node)) {
			stands = "above";
			sets = [named.above];
			noted =
				READ_ABOVE | (read[0] === "." || read[0] === "#" ? READ_FILTERED : 0);
		} else if (stepsFrom(node, own)) {
			stands = "under";
			sets = [named.under];
			noted = READ_UNDER;
		} else if (node.parentNode === parent && parent !== null) {
			const before =
				(own.compareDocumentPosition(node) &
					own.DOCUMENT_POSITION_PRECEDING) !==
				0;
			stands = before ? "before" : "after";
			sets = [before ? named.before : named.after, named.siblings];
			noted = (before ? READ_BEFORE : READ_AFTER) | READ_SIBLINGS;
		} else if (slot !== null && (node === slot || stepsFrom(slot, node))) {
			stands = "slot";
			sets = [named.slot];
			noted = READ_ELSEWHERE;
		} else if (parent !== null && stepsFrom(node, parent)) {
			const before =
				(own.compareDocumentPosition(node) &
					own.DOCUMENT_POSITION_PRECEDING) !==
				0;
			stands = before ? "anywhere" : "after";
			sets = before ? [] : [named.after];
			noted = before ? 0 : READ_AFTER;
		} else {
			stands = "anywhere";
			sets = [];
			noted = 0;
		}
		sets.push(named.anywhere);
		const text = `${describeElement(element)} of ${
			(node as unknown as Element).localName ?? "#"
		}`;
		for (const each of read === "*" ? [] : getNamedReads(read)) {
			if (!sets.some((reads) => reads.has(each))) {
				noteMiss("unnamed", rule, `${stands}:${each}`, text, element);
			}
		}
		if (
			(places & noted) === 0 &&
			(places & READ_ELSEWHERE) === 0 &&
			countPlaces(places) < 2
		) {
			noteMiss("unnoted", rule, `${stands}:${read}`, text, element);
		}
	}
}

// Whether `above` is reached from `node` by steps to a parent or, from a
// shadow root, to its host.
function stepsFrom(node: Node, above: Node): boolean {
	for (
		let each = stepsAbove(node); each !== null; each = stepsAbove(each)
	) {
		if (each === above) {
			return true;
		}
	}
	return false;
}

function getTracedChanges(mutations: MutationRecord[]): TracedChange[] {
	const changes: TracedChange[] = [];
	for (const record of mutations) {
		const at = (_(record as never) as {tracedAt?: number}).tracedAt ?? Infinity;
		if (record.type === "childList") {
			changes.push({
				node: record.target,
				kind: "children",
				reads: new Set(),
				at,
				record,
				text: `children of ${
					getNodeType(record.target) === ELEMENT_NODE ? describeElement(record.target as Element) : "root"
				} +${record.addedNodes.length} -${record.removedNodes.length}`,
			});
		} else if (record.type === "characterData") {
			const parent = record.target.parentNode;
			if (parent !== null) {
				changes.push({
					node: parent,
					kind: "text",
					reads: new Set(),
					at,
					record,
					text: "text",
				});
			}
		} else {
			const element = record.target as Element;
			const name = toASCIILowercase(record.attributeName!);
			const now = getAttributeValue(element, record.attributeName!);
			if (record.attributeNamespace !== null || record.oldValue === now) {
				continue;
			}
			const reads = new Set([`@${name}`]);
			if (name === "class") {
				const before = getValueTokens(record.oldValue ?? "");
				const after = getClassTokens(element);
				for (const token of before) {
					if (!after.has(token)) {
						reads.add(`.${token}`);
					}
				}
				for (const token of after) {
					if (!before.has(token)) {
						reads.add(`.${token}`);
					}
				}
			} else if (name === "id") {
				reads.add(`#${record.oldValue}`).add(`#${now}`);
			}
			changes.push({
				node: element,
				kind: "attribute",
				attribute:
					name === "class" ||
						name === "style" ||
						name.startsWith("data-")
						? undefined
						: name,
				reads,
				at,
				record,
				text: `${name} of ${describeElement(element)} from ${
					JSON.stringify(record.oldValue)
				}`,
			});
		}
	}
	return changes;
}

function getTracedStateChanges(
	trace: MatchTrace,
	elements: Iterable<Element>,
	states: readonly string[],
): TracedChange[] {
	const at = ++trace.clock;
	return Array.from(elements, (node) => ({
		node,
		kind: "state" as const,
		reads: new Set(states.map((state) => `:${state}`)),
		at,
		record: null,
		text: `${states.join(" ")} of ${describeElement(node)}`,
	}));
}

// Whether any of the sets names what the change changed.
function namesChange(
	sets: ReadonlyArray<Set<string>>,
	change: TracedChange,
): boolean {
	for (const names of sets) {
		if (names.size === 0) {
			continue;
		}
		if (change.kind === "children") {
			return true;
		}
		if (change.kind === "text") {
			if (names.has("empty")) {
				return true;
			}
			continue;
		}
		for (const read of change.reads) {
			if (names.has(read)) {
				return true;
			}
		}
		if (change.attribute !== undefined) {
			for (const name of names) {
				if (attributeReachesPseudoClass(change.attribute, name)) {
					return true;
				}
			}
		}
	}
	return false;
}

// Whether a change reaches an element's match, as the reads its
// candidates name say: the marker to be, which asks nothing of how the
// change is handled today. For a child that came or went, the change is
// of whatever stands where the child does.
function marksReader(
	element: Element,
	reads: CandidateReads,
	change: TracedChange,
): boolean {
	const own = element as unknown as Node;
	const node = change.node;
	const parent = own.parentNode as Node | null;
	const within = change.kind === "children" || change.kind === "text";
	if (node === own) {
		// What comes under the element comes under whatever above it
		// reads there too.
		return within
			? reads.places.has("empty") ||
				namesChange([reads.under, reads.anywhere], change)
			: true;
	}
	const slot = getSlotOf(element as unknown as DOMElement) as unknown as
		Node | null;
	if (slot !== null && (node === slot || stepsFrom(slot, node))) {
		if (namesChange([reads.slot], change)) {
			return true;
		}
	}
	if (stepsFrom(node, own)) {
		return namesChange([reads.under, reads.anywhere], change);
	}
	if (stepsFrom(own, node)) {
		if (!within) {
			return namesChange([reads.above, reads.anywhere], change);
		}
		if (node !== parent) {
			// A sibling of something above the element, or under one.
			if (reads.anywhere.size > 0) {
				return true;
			}
			if (change.kind === "text") {
				return false;
			}
			let below = own;
			while (below.parentNode !== node && stepsAbove(below) !== node) {
				below = stepsAbove(below)!;
			}
			for (const read of reads.above) {
				if (
					read.startsWith("kids:") &&
					standsWhereChanged(change.record!, read, below as unknown as Element)
				) {
					return true;
				}
			}
			return false;
		}
		// A sibling of the element.
		if (change.kind === "text") {
			return false;
		}
		for (const read of reads.places) {
			if (
				read !== "empty" && standsWhereChanged(change.record!, read, element)
			) {
				return true;
			}
		}
		const next = change.record!.nextSibling;
		const before =
			next !== null &&
			next.parentNode === node &&
			(next === own ||
				(next.compareDocumentPosition(own) &
					own.DOCUMENT_POSITION_FOLLOWING) !==
					0);
		// A sibling on the other side counts the children from the end the
		// change is at.
		const across = before
			? reads.after.has("kids:start") || reads.after.has("kids:prev")
			: reads.before.has("kids:end") || reads.before.has("kids:next");
		return across ||
			namesChange([
				before ? reads.before : reads.after,
				reads.siblings,
				reads.anywhere,
			], change);
	}
	if (parent !== null && node.parentNode === parent) {
		const before =
			(own.compareDocumentPosition(node) & own.DOCUMENT_POSITION_PRECEDING) !==
			0;
		if (within) {
			return namesChange(
				before ? [reads.anywhere] : [reads.after, reads.anywhere],
				change,
			);
		}
		return namesChange([
			before ? reads.before : reads.after,
			reads.siblings,
			reads.anywhere,
		], change);
	}
	if (
		parent !== null &&
		stepsFrom(node, parent) &&
		(own.compareDocumentPosition(node) & own.DOCUMENT_POSITION_FOLLOWING) !== 0
	) {
		return namesChange([reads.after, reads.anywhere], change);
	}
	return namesChange([reads.anywhere], change);
}

// The elements the changes mark, among those with a style to match
// again, and how many against how many were restyled for them, by the
// kinds of change.
function getMarkedReaders(
	cascade: Cascade,
	trace: MatchTrace,
	changes: TracedChange[],
	elements: Element[],
): {marked: Set<Element>; styled: Set<Element>} {
	const marked = new Set<Element>();
	const styled = new Set<Element>();
	let restyled = 0;
	for (const element of elements) {
		const reads = trace.labels.get(element);
		const dropped = trace.restyled.has(element);
		if (
			reads === undefined ||
			(!dropped && !cascade.computedStyleCache.has(element))
		) {
			continue;
		}
		styled.add(element);
		if (dropped) {
			restyled++;
		}
		for (const change of changes) {
			if (marksReader(element, reads, change)) {
				marked.add(element);
				break;
			}
		}
	}
	trace.restyled.clear();
	const scope = globalThis as {
		process?: {
			env?: Record<string, string | undefined>;
			pid?: number;
			getBuiltinModule?: (id: string) => unknown;
			on?: (name: string, listener: () => void) => void;
		};
		termdomMarks?: Map<string, Record<string, number>>;
	};
	const marks = (scope.termdomMarks ??= new Map());
	const kinds = [...new Set(changes.map((change) => change.kind))].sort();
	const key = `${(globalThis as {termdomPhase?: string}).termdomPhase ?? ""} ${
		kinds.join("+")
	}`;
	let counts = marks.get(key);
	if (counts === undefined) {
		marks.set(
			key,
			(counts = {checks: 0, changes: 0, styled: 0, marked: 0, restyled: 0}),
		);
	}
	counts.checks++;
	counts.changes += changes.length;
	counts.styled += styled.size;
	counts.marked += marked.size;
	counts.restyled += restyled;
	// Written as the process ends, and before in case it does not end well.
	const write = (): void => {
		const fs = scope.process!.getBuiltinModule?.("node:fs") as
			{writeFileSync(path: string, text: string): void} | undefined;
		fs?.writeFileSync(
			`${scope.process!.env!.TERMDOM_TRACE}.${scope.process!.pid}.marks`,
			JSON.stringify([...marks], null, "\t"),
		);
	};
	if (marks.size === 1 && counts.checks === 1) {
		scope.process!.on?.("exit", write);
	}
	if ((counts.checks & (counts.checks - 1)) === 0) {
		write();
	}
	return {marked, styled};
}

// Every element whose match read what changed was restyled, matched
// again or left to be, or it is noted as missed: live when it matches
// other rules than its style holds, latent when the same. Then, for what
// the trace does not follow, every style still holds the rules its
// element matches.
function checkReadersRestyled(cascade: Cascade, changes: TracedChange[]): void {
	const trace = cascade.trace;
	if (
		trace === null ||
		cascade.parsing ||
		cascade.stylesheetsDirty ||
		cascade.appendedRules.length > 0 ||
		cascade.rootsPending !== null
	) {
		return;
	}
	const standing = (
		element: Element,
	): Slots<ComputedStyleDeclaration> | undefined => {
		const slots = cascade.computedStyleCache.get(element);
		return slots !== undefined &&
			element.isConnected &&
			cascade.currentDeclarations.has(slots) &&
			!cascade.unsettled.has(element)
			? slots
			: undefined;
	};
	changes = [...trace.unchecked, ...changes];
	trace.unchecked = [];
	const elements: Element[] =
		[...cascade.document.querySelectorAll("*")] as Element[];
	for (const root of cascade.shadowRoots) {
		elements.push(...root.querySelectorAll("*") as unknown as Element[]);
	}
	const {marked, styled} = getMarkedReaders(cascade, trace, changes, elements);
	const noted = new Set<Element>();
	for (const change of changes) {
		forEachReader(trace, change, (reader, read, [at, rule], anchor) => {
			if (trace.matched.get(reader) !== at || at > change.at) {
				return;
			}
			// Every reader the trace knows of is one the reads mark. The
			// trace files where a child stands on its parent, and cannot tell
			// a reader under the parent which child that was.
			if (
				!marked.has(reader) &&
				styled.has(reader) &&
				!trace.unmarked.has(reader) &&
				!(read.startsWith("kids:") && reader.parentNode !== change.node)
			) {
				trace.unmarked.add(reader);
				noteMiss("unmarked", rule, read, change.text, reader);
			}
			if (anchor !== null && (trace.asked.get(anchor) ?? 0) > change.at) {
				return;
			}
			const slots = standing(reader);
			if (slots === undefined || noted.has(reader)) {
				return;
			}
			noted.add(reader);
			if (trace.missed.has(slots)) {
				return;
			}
			const differs = holdsRules(slots, matchUntraced(cascade, reader));
			if (differs !== undefined) {
				trace.missed.add(slots);
			}
			noteMiss(
				differs === undefined ? "latent" : "live",
				rule,
				read,
				change.text,
				reader,
			);
		});
	}
	trace.unmarked = new WeakSet();
	for (const element of elements) {
		const slots = standing(element);
		if (slots === undefined || noted.has(element) || trace.missed.has(slots)) {
			continue;
		}
		const differs = holdsRules(slots, matchUntraced(cascade, element));
		if (differs !== undefined && changes.length > 0) {
			trace.missed.add(slots);
			noteMiss("live", differs, "untraced", changes[0].text, element);
		}
	}
}

function getMatchingRules(cascade: Cascade, element: Element): ParsedCSSRule[] {
	// A UA shadow part IS the element its part pseudo styles. The host's
	// ::placeholder rules cascade onto the [part="placeholder"] span.
	const root = element.getRootNode();
	const partPseudos = getPartPseudos(element, root as unknown as Node);
	const rootNode = root as unknown as Node;
	const shadowHost = isShadowRoot(root) ? root.host : null;
	let partNames: string[] | null = null;
	let crossing = false;
	const filter = getAncestorFilter(cascade, element);
	const listed = getCandidateRules(cascade, element, shadowHost);
	const {rules: candidates, ancestorBits} = listed;
	let places = 0;
	const matched: ParsedCSSRule[] = [];
	for (let index = 0; index < candidates.length; index++) {
		const rule = candidates[index];
		if (import.meta.litest) {
			if (cascade.trace !== null) {
				cascade.trace.reads?.push(rule, "rule");
			}
		}
		const pseudo = getComplex(rule).pseudoElement;
		if (pseudo !== null) {
			// The rule's compounds describe the slot, and its argument the
			// element assigned to it.
			if (pseudo.name === "slotted") {
				const slot = getSlotOf(element as unknown as DOMElement) as
					Element | null;
				if (slot !== null) {
					places |= READ_ELSEWHERE;
				}
				if (
					slot !== null &&
					pseudo.after === null &&
					slot.getRootNode() === rule.scope &&
					isSelectedBy(element, pseudo.selects!, element) &&
					isRuleMatch(slot, rule)
				) {
					matched.push(rule);
					crossing = true;
				}
				continue;
			}
			if (shadowHost === null) {
				continue;
			}
			places |= READ_ABOVE;
			// ::part(name) matches the shadow's HOST, and its declarations
			// cascade onto the part element. This is the standard CSS Shadow
			// Parts crossing. A built-in control's parts are the UA's, as in
			// every browser, and a page reaches them only through the
			// pseudo-elements above.
			if (pseudo.name === "part") {
				partNames ??= (getAttributeValue(element, "part") ?? "")
					.split(CSSValues.WHITESPACE_RUN)
					.filter(Boolean);
				const names = partNames;
				if (
					(rule.origin === "ua" || !isUAShadowTree(root)) &&
					splitOnASCIIWhitespace(pseudo.argument!)
						.every((name) => names.includes(name)) &&
					isRuleMatch(shadowHost, rule) &&
					(pseudo.after === null ||
						isSelectedBy(element, pseudo.after, element))
				) {
					matched.push(rule);
				}
			} else if (
				partPseudos.includes(getPseudoElement(rule)!) &&
				isRuleMatch(shadowHost, rule)
			) {
				matched.push(rule);
			}
			continue;
		}
		const bits = ancestorBits[index];
		if (import.meta.litest) {
			if (
				cascade.trace !== null &&
				cascade.trace.reads !== null &&
				bits !== undefined &&
				!hasAncestorBits(filter, bits)
			) {
				traceFilteredRule(cascade, element, rule, rootNode);
			}
		}
		if (bits !== undefined && !hasAncestorBits(filter, bits)) {
			places |= READ_FILTERED;
			continue;
		}
		// A scope's root is looked for up from the element.
		if (rule.scopes) {
			places |= READ_ABOVE;
		}
		if (isRuleMatch(element, rule, rootNode)) {
			matched.push(rule);
			crossing ||= isFromInnerTree(rule, rootNode);
		}
	}
	if (places !== 0) {
		addPlacesRead(places);
	}
	if (import.meta.litest) {
		// Again, as a match within this one left its own.
		if (cascade.trace !== null) {
			cascade.trace.candidates = listed;
		}
	}
	// Scope proximity sorts between specificity and order of appearance
	// (css-cascade-6 §3.1.3), and unlike either it depends on THIS element.
	// The sort is stable, so a comparison that only compares proximity
	// leaves every other tier as it was.
	if (!cascade.summary.scopedRulesExist) {
		return crossing ? putInnerTreesFirst(matched, rootNode) : matched;
	}
	const proximity = new Map(
		matched.map(
			(rule) =>
				[
					rule,
					rule.scopes ? getScopeProximity(element, rule) : UNSCOPED,
				] as const,
		),
	);
	matched.sort((a, b) => {
		if ((a.origin === "ua") !== (b.origin === "ua")) {
			return 0;
		}
		if (a.layerRank !== b.layerRank) {
			return 0;
		}
		if (getComplex(a).specificity !== getComplex(b).specificity) {
			return 0;
		}
		return proximity.get(b)! - proximity.get(a)!;
	});
	return crossing ? putInnerTreesFirst(matched, rootNode) : matched;
}

// An author rule from a shadow tree the element hosts or is slotted into,
// which is inside the element's own tree, loses the normal cascade to the own
// tree's author rules before layers or specificity are compared
// (css-cascade-5 §6.1, Context), so it goes ahead of them. The UA's rules
// come first and keep their order.
function putInnerTreesFirst(
	rules: ParsedCSSRule[],
	root: Node,
): ParsedCSSRule[] {
	const inner: ParsedCSSRule[] = [];
	const own: ParsedCSSRule[] = [];
	let at = 0;
	while (at < rules.length && rules[at].origin === "ua") {
		at++;
	}
	for (let index = at; index < rules.length; index++) {
		const rule = rules[index];
		(isFromInnerTree(rule, root) ? inner : own).push(rule);
	}
	return [...rules.slice(0, at), ...inner, ...own];
}

function isFromInnerTree(rule: CascadedRule, root: Node): boolean {
	return rule.origin !== "ua" &&
		rule.scope !== undefined &&
		rule.scope !== root;
}

function ruleSelectorMatches(
	element: Element,
	rule: ParsedCSSRule,
	root?: Element,
): boolean {
	// A selector opening with a combinator is read from a scoping root, and
	// selects nothing without one.
	if (root === undefined && opensWithCombinator(getComplex(rule))) {
		return false;
	}
	return isSelectedBy(
		element,
		rule.selector,
		root ?? element,
		ruleShadow(rule),
	);
}

function selectForRule(root: Node, rule: ParsedCSSRule): Element[] {
	if (opensWithCombinator(getComplex(rule))) {
		return [];
	}
	// Asked this way, an element the rule passes over for its :has() has
	// that answer kept, as one styled by the rule has.
	const document = getNodeType(root) === root.DOCUMENT_NODE
		? root
		: getOwnerDocument(root as unknown as Element);
	return selectAllCompiled(root as unknown as DOMNode, rule.selector, {
		scope: root as unknown as DOMNode,
		shadow: ruleShadow(rule) as DOMNode | null,
		hasAsked: documentCascades.get(document as object)?.hasAsked ?? null,
	}) as unknown as Element[];
}

function ruleShadow(rule: ParsedCSSRule): Node | null {
	return (reachesHost(rule) ? rule.scope : null) ?? null;
}

function matchesRule(element: Element, rule: ParsedCSSRule): boolean {
	if (!rule.scopes) {
		return ruleSelectorMatches(element, rule);
	}
	return getScopingRoot(element, rule) !== null;
}

// Only called for a rule that matches. One out of scope everywhere has
// already been filtered out.
function getScopeProximity(element: Element, rule: ParsedCSSRule): number {
	const root = getScopingRoot(element, rule);
	if (!root) {
		return UNSCOPED;
	}
	let generations = 0;
	for (
		let node: Element | null = element;
		node && node !== root;
		node = node.parentElement
	) {
		generations++;
	}
	return generations;
}

// Read outermost first, each condition taking the HIGHEST root it can
// (which constrains the roots inside it least). The innermost takes the
// NEAREST, which the selector and proximity are measured from.
function getScopingRoot(element: Element, rule: ParsedCSSRule): Element | null {
	const conditions = rule.scopes!;
	let outer: Element | null = null;
	for (let index = 0; index < conditions.length; index++) {
		const condition = conditions[index];
		const innermost = index === conditions.length - 1;
		let found: Element | null = null;
		for (
			let candidate: Element | null = element;
			candidate;
			candidate = candidate.parentElement
		) {
			if (outer && candidate !== outer && !nodeContains(outer, candidate)) {
				break;
			}
			if (!isScopeRootMatch(candidate, condition, outer)) {
				continue;
			}
			if (!isInScope(element, candidate, condition)) {
				continue;
			}
			if (innermost) {
				if (!ruleSelectorMatches(element, rule, candidate)) {
					continue;
				}
				// The nearest root the rule reaches the element from.
				found = candidate;
				break;
			}
			found = candidate;
		}
		if (!found) {
			return null;
		}
		outer = found;
	}
	return outer;
}

function getPartPseudos(element: Element, root: Node): string[] {
	if (!isUAShadowTree(root)) {
		return [];
	}
	const part = getAttributeValue(element, "part");
	if (part === null) {
		return [];
	}
	const host = getHTMLLocalName((root as unknown as ShadowRoot).host) ?? "";
	const pseudos: string[] = [];
	for (const name of part.split(CSSValues.WHITESPACE_RUN)) {
		pseudos.push(
			...(PART_PSEUDOS["*"][name] ?? PART_PSEUDOS[host]?.[name] ?? []),
		);
	}
	return pseudos;
}

// A rule matches only elements of the tree its stylesheet belongs to,
// plus the one deliberate crossing: :host. getMatchingRules tries a
// ::slotted() rule on the slot.
function isRuleMatch(
	element: Element,
	rule: ParsedCSSRule,
	elementRoot?: Node,
): boolean {
	// The cheapest rejections come first. One identity check rejects a
	// UA shadow tree's whole sheet for every element outside it.
	const root = elementRoot ?? element.getRootNode();
	if (rule.scope !== undefined && rule.scope !== root) {
		// A :host rule's subject is outside the tree it was written in.
		if (!reachesHost(rule) || element !== (rule.scope as ShadowRoot).host) {
			return false;
		}
	} else if (getSubjectTag(rule) !== undefined && !reachesHost(rule)) {
		const local = getLocalName(element);
		// A foreign element's local name keeps its case (feGaussianBlur), so
		// the rejection fires only when neither reading matches. The matcher
		// decides the case sensitivity a selector really has.
		if (
			local !== getSubjectTag(rule) &&
			toASCIILowercase(local) !== getSubjectTag(rule)
		) {
			return false;
		}
	}
	if (rule.scope) {
		return matchesRule(element, rule);
	}
	// The selector itself checks the host the part belongs to. A built-in
	// control's parts are the UA's alone.
	if (isOfPart(rule)) {
		return (rule.origin === "ua" || !isUAShadowTree(root)) &&
			matchesRule(element, rule);
	}
	// UA document rules apply in EVERY tree scope, as a browser's own UA
	// sheet styles shadow trees.
	if (rule.origin === "ua") {
		return matchesRule(element, rule);
	}
	// Author document rules match everything outside shadow trees,
	// detached elements included, because styles resolve before insertion.
	return !isShadowRoot(root) && matchesRule(element, rule);
}

// What a pseudo-element no rule matches declares.
const NO_PSEUDO_DECLARATIONS: Readonly<Record<string, string>> = Object.freeze(
	Object.create(null),
);

// Up to this many rules of one pseudo-element type cost less to match
// than finding the element's candidates, and past it a sheet of keyed
// rules, one per icon class, matches fewer through the candidates.
const TYPED_PSEUDO_RULES = 16;

// The rules given are the element's candidates for the pseudo-element,
// as getPseudoCandidates files them.
function computePseudoElementStyle(
	cascade: Cascade,
	element: Element,
	pseudoElement: string,
	rules?: readonly ParsedCSSRule[],
): Readonly<Record<string, string>> {
	const typed = cascade.pseudoRulesByType.get(pseudoElement);
	if (typed === undefined) {
		return NO_PSEUDO_DECLARATIONS;
	}
	const pseudoRoot = element.getRootNode() as unknown as Node;
	// The rules filed under the type and the candidates are both in cascade
	// order, and a rule of the type that is not a candidate cannot match,
	// so either list finds the matching rules in one order. A few rules of
	// the type are matched as they are, and many through the candidates.
	const candidates =
		rules ??
		(typed.length <= TYPED_PSEUDO_RULES
			? typed
			: getPseudoCandidates(cascade, element).get(pseudoElement) ?? NO_RULES);
	const matchingRules: ParsedCSSRule[] = [];
	for (let index = 0; index < candidates.length; index++) {
		const rule = candidates[index];
		if (
			hostAncestorsCouldMatch(cascade, element, rule) &&
			isRuleMatch(element, rule, pseudoRoot)
		) {
			matchingRules.push(rule);
		}
	}
	if (matchingRules.length === 0) {
		return NO_PSEUDO_DECLARATIONS;
	}

	// A pseudo-element's declarations are a flat record, not a per-property
	// cascade, so a flow-relative declaration fills BOTH names of its slot
	// as it lands, and a later rule declaring either name overwrites in
	// turn.
	const computedStyle: Record<string, string> = Object.create(null);
	let direction: string | null = null;
	for (const rule of matchingRules) {
		for (const name of getNamesInOrder(rule.block)) {
			const value = rule.block.declarations[name];
			computedStyle[name] = value;
			if (!CSSValues.hasSlotAliases(name)) {
				continue;
			}
			direction ??= computedSlotsFor(cascade, element)
				._computedValue("direction");
			for (const other of CSSValues.getSlotNames(name, direction)) {
				computedStyle[other] = value;
			}
		}
	}

	return computedStyle;
}

// A block's declared names in the order they were declared, a block
// being a few names long.
function getNamesInOrder(block: CSSValues.DeclarationBlock): string[] {
	const names = Object.keys(block.declarations);
	for (let index = 1; index < names.length; index++) {
		const name = names[index];
		const order = block.order[name] ?? 0;
		let at = index;
		while (at > 0 && (block.order[names[at - 1]] ?? 0) > order) {
			names[at] = names[at - 1];
			at--;
		}
		names[at] = name;
	}
	return names;
}

// The styles are the pseudo-element's, as computePseudoElementStyle
// gives them.
function getPseudoContent(
	cascade: Cascade,
	hostElement: Element,
	pseudoType: string,
	styles: Readonly<Record<string, string>>,
): string | null {
	let content = styles.content;

	if (pseudoType === "::marker") {
		const computedStyle = cascade.declarationFor(hostElement);
		const display = _(computedStyle)._computedValue("display");

		if (display === "list-item") {
			const listStylePosition =
				_(computedStyle)._computedValue("list-style-position") || "outside";

			if (listStylePosition === "outside") {
				return null;
			}

			if (!content || content === "none" || content === "normal") {
				content = getDefaultMarkerContent(hostElement) ?? content;
			}
		}
	}

	if (!content || content === "none" || content === "normal") {
		return null;
	}

	return evaluateContent(cascade, hostElement, pseudoType, content);
}

// Before the first layout pass nothing reads the nodes, and a page whose
// sheets arrive one by one would otherwise attach them all for each.
function attachPseudoElements(cascade: Cascade): void {
	if (cascade.layout.pass === 0) {
		cascade.pseudoElementsPending = true;
		return;
	}
	attachEveryPseudoElement(cascade);
}

/**
 * What waits for a layout pass: the pseudo-elements before the first, and
 * the content whose counts the changes since the last made stale.
 */
export function settleBeforeLayout(document: Document): void {
	const cascade = documentCascades.get(document);
	if (cascade === undefined) {
		return;
	}
	if (cascade.appendedRules.length > 0 || cascade.rootsPending !== null) {
		parseStylesheetsIfStale(cascade);
	}
	if (cascade.sheetsEdited) {
		cascade.sheetsEdited = false;
		parseStylesheetsIfStale(cascade);
		const body = cascade.document.body;
		cascade.boxesPredateParse = false;
		if (body) {
			cascade.layout.invalidate(body);
		}
	}
	settleAll(cascade);
	if (cascade.pseudoElementsPending) {
		attachEveryPseudoElement(cascade);
	}
	settleAppearances(cascade);
	refreshCounters(cascade);
}

function attachEveryPseudoElement(cascade: Cascade): void {
	cascade.pseudoElementsPending = false;
	// Preserve identity, never clear wholesale. Layout keys a
	// pseudo-element's boxes by node instance, and a fresh node per sync
	// orphans every mapped one.
	if (!cascade.document.documentElement) {
		return;
	}
	for (const element of [...cascade.pseudoHosts]) {
		if (element.isConnected && pseudoElementCount(element) > 0) {
			attachPseudoElementsToElement(cascade, element);
		} else {
			cascade.pseudoHosts.delete(element);
		}
	}

	attachPseudoElementsToDocument(cascade);
}

function getPseudoSubjects(cascade: Cascade): Set<string> | null {
	if (cascade.pseudoSubjectTags !== undefined) {
		return cascade.pseudoSubjectTags;
	}
	if (cascade.summary.counterRulesExist || cascade.summary.listItemRulesExist) {
		return (cascade.pseudoSubjectTags = null);
	}
	// A list carries the one counter no rule declares, and its items carry
	// the markers that counter numbers. A details' summary is a list item
	// by the UA sheet, for its disclosure marker.
	const tags = new Set(["OL", "UL", "LI", "SUMMARY"]);
	// Only the pseudo-elements this function attaches. ::marker reaches
	// list items, handled above, and ::placeholder, ::selection and ::part
	// live on nodes the UA shadow tree trees already hold.
	for (const type of ["::before", "::after"]) {
		for (const rule of cascade.pseudoRulesByType.get(type) ?? []) {
			if (isOfPart(rule) || !mayGiveContent(rule)) {
				continue;
			}
			const tag = getSubjectTag(rule);
			if (tag === undefined) {
				return (cascade.pseudoSubjectTags = null);
			}
			tags.add(toASCIILowercase(tag));
		}
	}
	return (cascade.pseudoSubjectTags = tags);
}

// A few matches() calls instead of building the full pseudo-element
// declaration just to discover `content` is "none". Over-matching is
// safe. The win is the early false for a document with no pseudo rules
// beyond the UA button brackets.
function pseudoRuleCouldMatch(
	cascade: Cascade,
	element: Element,
	pseudoType: string,
	rules: readonly ParsedCSSRule[],
): boolean {
	if (pseudoType === "::marker") {
		// Markers exist only on display:list-item boxes, and only one inside
		// the box is a node.
		const name = getHTMLLocalName(element);
		return (
			(name === "li" ||
				name === "summary" ||
				isListItemBlock(readInlineBlock(element)) ||
				(cascade.summary.listItemRulesExist &&
					anyRuleMatches(cascade, element, "list-item", isListItemRule))) &&
			markerMayBeInside(cascade, element)
		);
	}
	if (!cascade.pseudoRulesByType.has(pseudoType)) {
		return false;
	}
	// Rules that repeat a selector share its matcher, and one that missed
	// misses again.
	const missed = new Set<CompiledSelector>();
	const candidates = narrowCandidates(rules, "content", mayGiveContent);
	for (let index = 0; index < candidates.length; index++) {
		const rule = candidates[index];
		if (
			(!reachesHost(rule) && missed.has(rule.selector)) ||
			!subjectCouldMatch(element, rule) ||
			!hostAncestorsCouldMatch(cascade, element, rule)
		) {
			continue;
		}
		if (ruleSelectorMatches(element, rule)) {
			return true;
		}
		if (!reachesHost(rule)) {
			missed.add(rule.selector);
		}
	}
	return false;
}

// A list item's list-style-position is inside where its style attribute
// or a rule of its own may say so, or else where its parent's is, as it
// inherits. A page's rules seldom set it, so the parent's style, which
// its items share, is built only when one does.
function markerMayBeInside(cascade: Cascade, element: Element): boolean {
	if (
		getHTMLLocalName(element) === "summary" ||
		mayPlaceMarkerInside(readInlineBlock(element)) ||
		(cascade.summary.insideMarkerRulesExist &&
			anyRuleMatches(cascade, element, "marker-position", setsMarkerPosition))
	) {
		return true;
	}
	const parent = flatParentElement(element);
	if (parent === null) {
		return false;
	}
	if (!cascade.summary.insideMarkerRulesExist) {
		return mayInheritInsideMarker(parent);
	}
	return _(cascade.declarationFor(parent))._computedValue(
		"list-style-position",
	) !== "outside";
}

// With no author rule for it, list-style-position is inside only where a
// style attribute or the UA sheet's summary sets it.
function mayInheritInsideMarker(element: Element): boolean {
	for (
		let at: Element | null = element; at !== null; at = flatParentElement(at)
	) {
		if (
			getHTMLLocalName(at) === "summary" ||
			mayPlaceMarkerInside(readInlineBlock(at))
		) {
			return true;
		}
	}
	return false;
}

function isListItemBlock(block: CSSValues.DeclarationBlock): boolean {
	return block.declarations.display === "list-item";
}

function isListItemRule(rule: ParsedCSSRule): boolean {
	return isListItemBlock(rule.block);
}

// Whether the block may put its markers inside: it declares a
// list-style-position other than outside, or `all`.
function mayPlaceMarkerInside(block: CSSValues.DeclarationBlock): boolean {
	const position = block.declarations["list-style-position"];
	return (position !== undefined && position !== "outside") ||
		block.declarations.all !== undefined;
}

function setsMarkerPosition(rule: ParsedCSSRule): boolean {
	return mayPlaceMarkerInside(rule.block);
}

// A candidate list keeps the same rules until they change, so the few that
// a test named `name` keeps are found once per list, not once per element.
const narrowedCandidates = new WeakMap<
	readonly ParsedCSSRule[],
	Map<string, ParsedCSSRule[]>
>();

function narrowCandidates(
	candidates: readonly ParsedCSSRule[],
	name: string,
	keep: (rule: ParsedCSSRule) => boolean,
): ParsedCSSRule[] {
	let byName = narrowedCandidates.get(candidates);
	if (byName === undefined) {
		narrowedCandidates.set(candidates, (byName = new Map()));
	}
	let kept = byName.get(name);
	if (kept === undefined) {
		byName.set(name, (kept = candidates.filter(keep)));
	}
	return kept;
}

// The pseudo-element rules that could match through the host, by the
// pseudo-element each styles, in cascade order. A candidate list is filed
// in one pass the first time it is asked, under the names narrowCandidates
// keeps by, with the whole list under "".
function getPseudoCandidates(
	cascade: Cascade,
	host: Element,
): ReadonlyMap<string, readonly ParsedCSSRule[]> {
	const candidates = getCandidateRules(cascade, null, host).rules;
	let byName = narrowedCandidates.get(candidates);
	if (byName === undefined) {
		narrowedCandidates.set(candidates, (byName = new Map()));
	}
	if (!byName.has("")) {
		byName.set("", candidates);
		for (const rule of candidates) {
			const type = getPseudoElement(rule)!;
			const kept = byName.get(type);
			if (kept === undefined) {
				byName.set(type, [rule]);
			} else {
				kept.push(rule);
			}
		}
	}
	return byName;
}

// Whether a rule for the element itself, not one of its pseudo-elements,
// that `wanted` picks matches it. `name` names the test.
function anyRuleMatches(
	cascade: Cascade,
	element: Element,
	name: string,
	wanted: (rule: ParsedCSSRule) => boolean,
): boolean {
	const candidates = narrowCandidates(
		getCandidateRules(cascade, element).rules,
		name,
		(rule) => getPseudoElement(rule) === undefined && wanted(rule),
	);
	for (const rule of candidates) {
		if (
			subjectCouldMatch(element, rule) && ruleSelectorMatches(element, rule)
		) {
			return true;
		}
	}
	return false;
}

// A pseudo-element rule's compounds describe its host, whose ancestor
// filter rules it out as an element's rules are, unless the compounds
// describe a shadow host or a slot.
const hostAncestorBits = new WeakMap<ParsedCSSRule, Uint32Array | null>();

function hostAncestorsCouldMatch(
	cascade: Cascade,
	element: Element,
	rule: ParsedCSSRule,
): boolean {
	let bits = hostAncestorBits.get(rule);
	if (bits === undefined) {
		const complex = getComplex(rule);
		bits = isOfPart(rule) || isOfSlotted(rule) || complex.host || rule.scopes
			? null
			: getAncestorBits(complex) ?? null;
		hostAncestorBits.set(rule, bits);
	}
	return bits === null ||
		hasAncestorBits(getAncestorFilter(cascade, element), bits);
}

// The tag the rule's subject requires rules most elements out without
// running the selector, as the id or class it requires did when the rule
// was filed among the element's candidates. A rule through ::part()
// reaches only an element with a part attribute, and its compounds name
// the host. One through :host names the host too.
function subjectCouldMatch(element: Element, rule: ParsedCSSRule): boolean {
	if (isOfPart(rule)) {
		return hasAttributeByName(element, "part");
	}
	if (reachesHost(rule)) {
		return true;
	}
	const tag = getSubjectTag(rule);
	if (tag === undefined) {
		return true;
	}
	const local = getLocalName(element);
	return local === tag || toASCIILowercase(local) === tag;
}

// A ::before or ::after exists only while its content is something, and
// content is not inherited, so only a rule that sets it can make one. The
// common reset `*, ::before, ::after { box-sizing: border-box }` matches
// every element's and makes none.
function mayGiveContent(rule: ParsedCSSRule): boolean {
	return rule.block.declarations.content !== undefined ||
		rule.block.declarations.all !== undefined;
}

// The rules given are the element's candidates for the pseudo-element,
// as getPseudoCandidates files them, found when not given.
function attachPseudoElementToElementForType(
	cascade: Cascade,
	element: Element,
	pseudoType: string,
	rules?: readonly ParsedCSSRule[],
): void {
	// The test below reads no candidates for a ::marker, so they are found
	// past it.
	if (pseudoType !== "::marker") {
		rules ??= getPseudoCandidates(cascade, element).get(pseudoType) ?? NO_RULES;
	}
	// An attached pseudo-element still takes the full path, so a rule that
	// STOPPED matching removes it.
	if (
		!pseudoRuleCouldMatch(cascade, element, pseudoType, rules ?? NO_RULES) &&
		!pseudoElement(element, pseudoType)
	) {
		return;
	}

	if (pseudoType === "::marker") {
		const computedStyle = cascade.declarationFor(element);
		const display = _(computedStyle)._computedValue("display");
		const listStylePosition =
			_(computedStyle)._computedValue("list-style-position") || "outside";

		if (display !== "list-item" || listStylePosition === "outside") {
			removePseudoElement(cascade, element, "::marker");
			return;
		}
	}

	const styles = computePseudoElementStyle(cascade, element, pseudoType, rules);
	const content = shouldCreatePseudoElement(
		cascade,
		element,
		pseudoType,
		styles,
	)
		? getPseudoContent(cascade, element, pseudoType, styles)
		: null;
	const existing = pseudoElement<Element>(element, pseudoType);

	// Node identity is stable. Layout keys the pseudo-element's boxes by
	// instance, and a fresh node per attach would orphan the mapped one.
	// Only the text changes.
	if (content === null) {
		if (existing) {
			removePseudoElement(cascade, element, pseudoType);
		}
		return;
	}
	if (existing) {
		const text = existing.firstChild as Text;
		if (text.data !== content) {
			text.data = content;
			cascade.layout.invalidate(element);
		}
		return;
	}
	const node = ensurePseudoElement<Element>(element, pseudoType);
	cascade.pseudoHosts.add(element);
	appendChildNode(node, element.ownerDocument.createTextNode(content));
	cascade.layout.invalidate();
	cascade.layout.invalidate(element);
}

function removePseudoElement(
	cascade: Cascade,
	element: Element,
	pseudoType: string,
): void {
	if (!pseudoElement(element, pseudoType)) {
		return;
	}
	dropPseudoElement(element, pseudoType);
	cascade.layout.invalidate();
	cascade.layout.invalidate(element);
}

/** The CSSOM interfaces a window exposes, by name. */
export const CSSOM_INTERFACES = {
	CSSStyleSheet,
	StyleSheetList,
	CSSRuleList,
	CSSRule,
	CSSStyleRule,
	CSSGroupingRule,
	CSSConditionRule,
	CSSMediaRule,
	CSSSupportsRule,
	CSSImportRule,
	CSSKeyframesRule,
	CSSKeyframeRule,
	CSSNamespaceRule,
	CSSPageRule,
	CSSFontFaceRule,
	CSSCounterStyleRule,
	CSSPropertyRule,
	CSSFontPaletteValuesRule,
	CSSFontFeatureValuesRule,
	CSSContainerRule,
	CSSLayerBlockRule,
	CSSLayerStatementRule,
	CSSScopeRule,
	CSSStartingStyleRule,
	MediaList,
	CSSStyleDeclaration,
	CSSStyleProperties,
};

// The window's getComputedStyle and CSS namespace, which read this
// cascade.
function installWindowMembers(cascade: Cascade): void {
	const window = cascade.window;
	window.getComputedStyle = windowMember(
		window,
		"getComputedStyle",
		(
			element: Element,
			pseudoElt?: string | null,
		): globalThis.CSSStyleDeclaration =>
			getPageView(
				getResolvedStyle(cascade, element, pseudoElt) as unknown as
					CSSStyleDeclaration,
				element,
				pseudoElt ?? "",
			) as unknown as globalThis.CSSStyleDeclaration,
	) as typeof window.getComputedStyle;
	Object.assign(window, {CSS: createCSSNamespace(cascade.document)});
}

/** The element's inline style declaration, one per element for its lifetime. */
export function getInlineStyle(
	element: Element,
): globalThis.CSSStyleDeclaration {
	let style = inlineStyles.get(element);
	if (!style) {
		style = new CSSStyleProperties({element});
		inlineStyles.set(element, style);
	}
	return style as unknown as globalThis.CSSStyleDeclaration;
}

/** The sheets a tree declares, as document.styleSheets lists them. */
// A shadow root out of the document has no sheets, as its <style>s
// have none.
export function getStyleSheets(
	tree: Document | ShadowRoot,
): globalThis.StyleSheetList {
	const list = new StyleSheetList(
		isShadowRoot(tree) && !tree.isConnected ? [] : getDeclaredStyleSheets(tree),
	);
	syncIndexed(list);
	return list as unknown as globalThis.StyleSheetList;
}

/** The tree's adopted sheets, as the observable array the setter replaces. */
export function getAdoptedStyleSheets(tree: Node): globalThis.CSSStyleSheet[] {
	let list = adoptedSheets.get(tree);
	if (!list) {
		adoptedSheets.set(tree, (list = []));
	}
	return observableAdopted(tree, list) as unknown as globalThis.CSSStyleSheet[];
}

export function adoptStyleSheets(tree: Node, sheets: unknown): void {
	adopt(tree, sheets);
	syncAdoptedSheets(tree, false);
}

// A shadow tree's sheets are its own to catch up on, and one not yet
// registered, whose host is not connected, reads them when it registers. The document's adopted
// sheets come after its others, so ones appended to the list are read
// alone, as an appended <style> is. A sheet whose rules changed is read
// again with the rest.
function syncAdoptedSheets(tree: Node, rulesChanged: boolean): void {
	const cascade = getTreeCascade(tree);
	if (cascade === undefined) {
		return;
	}
	if (isShadowRoot(tree)) {
		if (cascade.shadowRoots.has(tree) || tree.host.isConnected) {
			cascade.syncShadowRoot(tree);
			requestSheetFrame(cascade);
		}
		return;
	}
	if (
		rulesChanged ||
		cascade.stylesheetsDirty ||
		cascade.documentSheets === null ||
		cascade.parsing ||
		!appendDocumentSheets(cascade)
	) {
		cascade.syncStylesheets();
	}
	requestSheetFrame(cascade);
}

// No record describes a sheet changed through the CSSOM, so the frame
// that paints what it restyled is asked for here, from a microtask, as a
// record's delivery asks for one.
function requestSheetFrame(cascade: Cascade): void {
	if (!cascade.layout.built) {
		return;
	}
	cascade.layout.invalidateFrame(false);
	const document = cascade.document;
	queueMicrotask(() => requestRender(document));
}

/**
 * The layout engine moved geometry, so the used values measured under it are
 * stale.
 */
export function usedValuesChanged(document: object): void {
	const cascade = documentCascades.get(document);
	if (cascade !== undefined) {
		cascade.usedStale = true;
	}
}

const inlineStyle: PropertyDescriptor = {
	get(this: Element): globalThis.CSSStyleDeclaration {
		return getInlineStyle(this);
	},
	set(this: Element, value: unknown): void {
		getInlineStyle(this).cssText = value == null ? "" : `${value}`;
	},
	configurable: true,
	enumerable: true,
};
for (const type of [DOMHTMLElement, DOMSVGElement, DOMMathMLElement]) {
	Object.defineProperty(type.prototype, "style", inlineStyle);
}

const treeSheets: PropertyDescriptorMap = {
	styleSheets: {
		get(this: DOMDocument | DOMShadowRoot): globalThis.StyleSheetList {
			return getStyleSheets(this);
		},
		configurable: true,
		enumerable: true,
	},
	adoptedStyleSheets: {
		get(this: DOMDocument | DOMShadowRoot): globalThis.CSSStyleSheet[] {
			return getAdoptedStyleSheets(this);
		},
		set(this: DOMDocument | DOMShadowRoot, value: unknown): void {
			adoptStyleSheets(this, value);
		},
		configurable: true,
		enumerable: true,
	},
};
Object.defineProperties(DOMDocument.prototype, treeSheets);
Object.defineProperties(DOMShadowRoot.prototype, treeSheets);

Object.defineProperty(DOMHTMLStyleElement.prototype, "sheet", {
	// Null out of the document, as in a browser.
	get(this: DOMHTMLStyleElement): globalThis.CSSStyleSheet | null {
		return this.isConnected
			? (getSheet(this) as unknown as globalThis.CSSStyleSheet)
			: null;
	},
	configurable: true,
	enumerable: true,
});
