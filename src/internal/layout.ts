import {toLinearLength} from "./cssmath.ts";
import {
	beginStyleReads,
	createStyleReadLog,
	endStyleReads,
	establishesFixedContainingBlock,
	FLOATING,
	getBoxFlag,
	getBoxModel,
	getCellBlockSize,
	getCellBorderWidths,
	getCellMargins,
	getCellPadding,
	getComputedValue,
	getDeclaredDisplay,
	getElementDefaults,
	getWhiteSpace as getElementWhiteSpace,
	getFixedContainingBlock,
	getLineMargins,
	getPaddingRemainder,
	getSharedValues,
	getStyleGroup,
	getStyleReadLog,
	getTabSize,
	getThinBorderFloor,
	getUsedOverflow,
	hasLayoutOrPaintContainment,
	isSettledForLayout,
	MAX_RESTYLED,
	OUT_OF_FLOW,
	readCellLength,
	readStyleAgain,
	replayStyleReads,
	settleBeforeLayout,
	type StyleGroup,
	toCellLength,
	toWholeCells,
	usedValuesChanged,
} from "./cssom.ts";
import * as CSSValues from "./cssvalues.ts";
import {defineDefaults} from "./defaults.ts";
import {
	type Element as DOMElement,
	flatChildren,
	flatDescendants,
	flatIsConnected,
	flatParentElement,
	flowContent,
	flowNext,
	getDocumentRange,
	getPseudoHost,
	getPseudoName,
	getScrollOffset,
	getShadowRoot,
	isBodyElement,
	isConnectedNode,
	isDocumentElement,
	isEarlierFlatSibling,
	isInFlatTree,
	isModalDialog,
	isShadowIncludingAncestor,
	isUAShadowTree,
	pseudoElementCount,
	renderedTopLayer,
	setScrollOffset,
	type Window,
} from "./dom.ts";
import {DOMRectList} from "./dom/geometry.ts";
import {getAddedNodes, getRemovedNodes} from "./dom/observers.ts";
import {defineFlags} from "./flags.ts";
import {
	type Align,
	type AvailableSpace,
	CachePool,
	type ClearType,
	createStyle,
	type Edge,
	type FlexDirection,
	type FloatAnchor,
	type FloatType,
	getChildIndex,
	getComputedGridTracks,
	getComputedHeight,
	getComputedWidth,
	getDrawnColumns,
	getItemStaticPosition,
	getLineFloats,
	type Gutter,
	insertChild,
	isContainingBlock,
	type Justify,
	LayoutNode,
	type LineFloats,
	MAX_FLOAT_MOVES,
	NO_TRANSLATION,
	type PositionType,
	releaseCache,
	resolveValue,
	setFloatAnchorReader,
	shareStyle,
	type Size,
	type Sizing,
	type Style,
	toValue,
	type Translation,
	type Wrap,
} from "./layoutsolver.ts";
import {loadMathML} from "./lazy.ts";
import {forEachLineBreak} from "./linebreak.ts";
import {
	drawsSameLines,
	type EdgeLeaf,
	type InlineBlockLeaf,
	type Leaf,
	type Line,
	Lines,
	type Segment,
} from "./lines.ts";
import {
	createInvariantError,
	getElementLabel,
	getEnvVar,
	writeTraceFile,
} from "./litest.ts";
import type {MathBox} from "./mathml.ts";
import {getReplacedSize, isReplacedBox, measureReplaced} from "./replaced.ts";
import {implementsInterface} from "./slots.ts";
import {_} from "./slots.ts";
import {
	type ClusterWidths,
	getParagraphDirection,
	graphemeSegmenter,
	hasRTL,
	toVisualOrder,
} from "./text.ts";
import {
	getAttributeValue,
	getCharacterData,
	getDefaultView,
	getHTMLLocalName,
	getLocalName,
	getNodeType,
	getOwnerDocument,
	getParentOrHost,
	isMathRoot,
	isShadowRoot,
} from "./tree.ts";
import {getCellSize, pxFromCells, UNIT_CELL} from "./units.ts";

type Position = "static" | "relative" | "absolute" | "fixed" | "sticky";

// The most cols or rows a textarea attribute can ask for, far past a terminal.
const MAX_TEXTAREA_SIZE = 1000;

const POSITIONS = new Set<string>([
	"static",
	"relative",
	"absolute",
	"fixed",
	"sticky",
]);

// A fixed box an ancestor contains is laid out, scrolled and clipped as
// an absolute one in that ancestor.
function getPosition(element: Element): Position {
	const value = getComputedValue(element, "position");
	if (value === "fixed" && getFixedContainingBlock(element) !== null) {
		return "absolute";
	}
	return POSITIONS.has(value) ? (value as Position) : "static";
}

const POSITIONED = new Set(["relative", "absolute", "fixed", "sticky"]);

// For the questions a fixed box answers the same whether or not an ancestor
// contains it, which takes a walk to tell.
function hasPosition(element: Element, among: ReadonlySet<string>): boolean {
	return among.has(getComputedValue(element, "position"));
}

export function isPositioned(element: Element): boolean {
	return hasPosition(element, POSITIONED);
}

// Unless an ancestor contains it, fixed is approximated as absolute
// against the initial containing block.
function isOutOfFlow(node: Node): boolean {
	if (getNodeType(node) !== node.ELEMENT_NODE) {
		return false;
	}
	return getBoxFlag(node as Element, OUT_OF_FLOW);
}

// display:contents generates no box. The UA sheet gives slots this, so
// a slot vanishes from layout while its projected content flows
// through.
function isDisplayContents(node: Node): boolean {
	return getLayoutDisplay(node as Element) === "contents";
}

export type Display =
	"none" |
	"contents" |
	"block" |
	"inline" |
	"inline-block" |
	"inline-flex" |
	"inline-grid" |
	"inline-table" |
	"flex" |
	"grid" |
	"list-item" |
	"table" |
	"table-row" |
	"table-row-group" |
	"table-header-group" |
	"table-footer-group" |
	"table-column" |
	"table-column-group" |
	"table-cell" |
	"table-caption";

// An unimplemented display lays out as a block.
const DISPLAYS = new Set<string>([
	"none",
	"contents",
	"block",
	"inline",
	"inline-block",
	"inline-flex",
	"inline-grid",
	"inline-table",
	"flex",
	"grid",
	"list-item",
	"table",
	"table-row",
	"table-row-group",
	"table-header-group",
	"table-footer-group",
	"table-column",
	"table-column-group",
	"table-cell",
	"table-caption",
]);

const TABLE_PARTS = new Set<Display>([
	"table-row",
	"table-row-group",
	"table-header-group",
	"table-footer-group",
	"table-cell",
	"table-caption",
	"table-column",
	"table-column-group",
]);

const BLOCKIFIED_TABLE_PARTS = new Set<Display>([
	"table-header-group",
	"table-footer-group",
	"table-row-group",
	"table-caption",
	"table-row",
	"table-cell",
]);

// What a layout pass has worked out about the elements it meets. Styles and
// the tree are settled before it starts, so each answer holds until it ends.
interface PassAnswers {
	kinds: Map<Element, number>;
	boxParents: Map<Node, Element | null>;
}

let passAnswers: PassAnswers | null = null;

// The low bits of a kind are the display's place in DISPLAY_LIST, from 1.
const DISPLAY_BITS = 31;
const BLOCKIFIED_READ = 32;
const BLOCKIFIED = 64;
const RUN_READ = 128;
const RUN = 256;
const DISPLAY_LIST = [...DISPLAYS] as Display[];
const DISPLAY_PLACES = new Map(
	DISPLAY_LIST.map((display, index) => [display, index + 1]),
);

// Answers a yes or no question once per pass. A measurement that is logging
// the styles it reads has to read them, so it is answered afresh.
function answerOnce(
	element: Element,
	read: number,
	yes: number,
	ask: (element: Element) => boolean,
): boolean {
	const kinds = passAnswers === null || getStyleReadLog() !== null
		? null
		: passAnswers.kinds;
	if (kinds === null) {
		return ask(element);
	}
	const kind = kinds.get(element) ?? 0;
	if ((kind & read) !== 0) {
		const answer = (kind & yes) !== 0;
		if (import.meta.litest) {
			if (answer !== ask(element)) {
				throw createInvariantError(
					`A pass's answer changed at ${getElementLabel(element)}`,
				);
			}
		}
		return answer;
	}
	const answer = ask(element);
	kinds.set(element, (kinds.get(element) ?? 0) | read | (answer ? yes : 0));
	return answer;
}

// display has two axes (css-display-3 §2), and blockification (§2.7) changes
// only the OUTER one. An absolutely positioned inline-grid sits on rows of its
// own and is still a grid inside. So the outer question (is this box on a line)
// goes through `isInlineLevel`, which reads the USED display, and the inner
// ones (hasItemChildren, isGridDisplay, isFlexContainer,
// establishesIndependentFormattingContext) read the display the rules
// declare, before blockification, whose inner axis is the same. `none` and
// `contents` are on neither axis and are used as declared.
function getLayoutDisplay(element: Element): Display {
	const kinds = passAnswers === null ? null : passAnswers.kinds;
	if (kinds === null) {
		return readLayoutDisplay(element);
	}
	const kind = kinds.get(element) ?? 0;
	if ((kind & DISPLAY_BITS) !== 0) {
		const answer = DISPLAY_LIST[(kind & DISPLAY_BITS) - 1];
		if (import.meta.litest) {
			if (answer !== readLayoutDisplay(element)) {
				throw createInvariantError(
					`A pass's display changed at ${getElementLabel(element)}`,
				);
			}
		}
		return answer;
	}
	const display = readLayoutDisplay(element);
	// These two depend on styles a measurement logs.
	if (!isDocumentElement(element) && !isReplacedBox(element)) {
		kinds.set(element, kind | DISPLAY_PLACES.get(display)!);
	}
	return display;
}

function readLayoutDisplay(element: Element): Display {
	// The root is on no line and in no container, so the one thing its
	// blockification changes is its own, and layout reads it computed.
	const value = isDocumentElement(element)
		? getComputedValue(element, "display")
		: getDeclaredDisplay(element);
	if (value === "block" || value === "none" || value === "contents") {
		return value;
	}
	if (value === "inline math") {
		return "inline-block";
	}
	// An image or a canvas on a line sits there whole, as an inline-block
	// does, though its computed display stays inline. One made a part of a
	// table is used as an inline (css-display-3 §2.4).
	if (
		(value === "inline" || TABLE_PARTS.has(value as Display)) &&
		isReplacedBox(element)
	) {
		return "inline-block";
	}
	if (value === "block math" || value === "math") {
		return "block";
	}
	return DISPLAYS.has(value) ? (value as Display) : "block";
}

function applyTableContainer(style: Style, element: Element): void {
	style.displayType = "table";
	style.borderCollapse =
		getComputedValue(element, "border-collapse") === "collapse";
	style.tableLayoutFixed =
		getComputedValue(element, "table-layout") === "fixed";
}

// A box that sits on a line whole, measured as one opaque unit.
export function isAtomicInline(display: Display): boolean {
	return display === "inline-block" ||
		display === "inline-flex" ||
		display === "inline-grid" ||
		display === "inline-table";
}

// About a display value. For a node, ask isInlineLevel.
function isInlineDisplay(display: Display): boolean {
	return display === "inline" || isAtomicInline(display);
}

function isFlexContainer(element: Element): boolean {
	const display = getLayoutDisplay(element);
	return display === "flex" || display === "inline-flex";
}

// Each child gets a box of its own, blockified. No inline run gathers
// across them (css-display-3 §2.7).
function hasItemChildren(display: Display): boolean {
	return display === "flex" ||
		display === "inline-flex" ||
		isGridDisplay(display);
}

function isGridDisplay(display: Display): boolean {
	return display === "grid" || display === "inline-grid";
}

// The element whose box holds this node's box. display: contents
// generates no box, so its children belong to the nearest ancestor
// that does (css-display-3 §2.5).
function getBoxParentElement(node: Node): Element | null {
	if (passAnswers === null) {
		return findBoxParentElement(node);
	}
	const {boxParents} = passAnswers;
	let parent = boxParents.get(node);
	if (parent === undefined) {
		parent = findBoxParentElement(node);
		boxParents.set(node, parent);
	} else if (import.meta.litest) {
		if (parent !== findBoxParentElement(node)) {
			throw createInvariantError(
				`A pass's box parent changed at ${node.nodeName}`,
			);
		}
	}
	return parent;
}

function findBoxParentElement(node: Node): Element | null {
	let parent = flatParentElement(node);
	while (parent !== null && isDisplayContents(parent)) {
		parent = flatParentElement(parent);
	}
	return parent;
}

// A line break is never an item. It stays in the text around it, whose item
// it breaks.
export function hasItemParent(element: Element): boolean {
	if (getHTMLLocalName(element) === "br") {
		return false;
	}
	const parent = getBoxParentElement(element);
	return parent !== null && hasItemChildren(getLayoutDisplay(parent));
}

// A box blockified where it stands, as a flex or grid item or a float is,
// sized by its own width and laying its content out in its own box.
export function isBlockifiedInPlace(element: Element): boolean {
	return hasItemParent(element) || getFloatType(element) !== "none";
}

// css-display-3 §2.7.
function isBlockified(element: Element): boolean {
	return answerOnce(element, BLOCKIFIED_READ, BLOCKIFIED, readBlockified);
}

function readBlockified(element: Element): boolean {
	return isOutOfFlow(element) ||
		hasItemParent(element) ||
		getFloatType(element) !== "none";
}

// css2 §9.7: neither an absolutely positioned box nor a flex or grid item
// floats (css-flexbox-1 §3), and the root and body hold the page. The
// flow-relative sides follow the containing block's direction.
export function getFloatType(element: Element): FloatType {
	if (!getBoxFlag(element, FLOATING)) {
		return "none";
	}
	if (
		isDocumentElement(element) ||
		getHTMLLocalName(element) === "body" ||
		isOutOfFlow(element) ||
		hasItemParent(element)
	) {
		return "none";
	}
	const display = getLayoutDisplay(element);
	if (display === "none" || display === "contents") {
		return "none";
	}
	const side = toPhysicalSide(element, getComputedValue(element, "float"));
	return side === "left" ? "left" : "right";
}

function toPhysicalSide(element: Element, value: string): string {
	if (value !== "inline-start" && value !== "inline-end") {
		return value;
	}
	const parent = getBoxParentElement(element);
	const rtl = parent !== null && getTextStyle(parent).direction === "rtl";
	return (value === "inline-start") !== rtl ? "left" : "right";
}

function getClearType(element: Element): ClearType {
	const value = getComputedValue(element, "clear");
	if (value === "none" || value === "") {
		return "none";
	}
	if (value === "both") {
		return "both";
	}
	const side = toPhysicalSide(element, value);
	return side === "left" || side === "right" ? side : "none";
}

// An inline box, whose content flows on the lines of the run it heads or
// joins. A blockified inline holding a block, and one taken out of flow,
// is a block container instead, and lays its content out on lines of its
// own. A flex or grid item holding only inline content still measures as a
// run, headed by itself in its container's.
function isInlineBox(element: Element): boolean {
	return getLayoutDisplay(element) === "inline" && isMeasuredAsRun(element);
}

function getUsedDisplay(element: Element): Display {
	const display = getLayoutDisplay(element);
	if (!isInlineDisplay(display)) {
		return display;
	}
	return isBlockified(element) ? "block" : display;
}

function isInlineLevel(node: Node): boolean {
	if (getNodeType(node) === node.TEXT_NODE) {
		return true;
	}
	if (getNodeType(node) !== node.ELEMENT_NODE) {
		return false;
	}
	return isInlineDisplay(getUsedDisplay(node as Element));
}

// Computed display, not used. A flex item's inline-block is
// blockified off its line but still measures its content as one unit
// under a root of its own, and the used display would take that root away.
function establishesIndependentFormattingContext(element: Element): boolean {
	return isAtomicInline(getLayoutDisplay(element));
}

// A blockified inline holding block-level content is a block
// container. Measured as a run, its content would end at the first
// block inside it. One holding only inline content still measures as a
// run, which is what gives a flex item its intrinsic size.
function isMeasuredAsRun(element: Element): boolean {
	return answerOnce(element, RUN_READ, RUN, readMeasuredAsRun);
}

function readMeasuredAsRun(element: Element): boolean {
	if (isOutOfFlow(element) || getFloatType(element) !== "none") {
		return false;
	}
	const display = getLayoutDisplay(element);
	if (!isInlineDisplay(display)) {
		return false;
	}
	if (isAtomicInline(display)) {
		return true;
	}
	if (isInlineLevel(element)) {
		return true;
	}
	return !hasBlockLevelBox(element);
}

// An inline holding block-level content is broken apart (CSS2 §9.2.1.1).
function isSplitAroundBlock(element: Element): boolean {
	if (isOutOfFlow(element) || getFloatType(element) !== "none") {
		return false;
	}
	if (getLayoutDisplay(element) !== "inline") {
		return false;
	}
	// A flex or grid item is already a block container. Splitting it would
	// hand its own children to the container as items of their own.
	const parent = getBoxParentElement(element);
	if (parent && hasItemChildren(getLayoutDisplay(parent))) {
		return false;
	}
	return hasBlockLevelBox(element, false);
}

function hasBlockLevelBox(element: Element, withFloats = true): boolean {
	const content = flowContent(element);
	for (let index = 0; index < content.length; index++) {
		const child = content[index];
		if (getNodeType(child) !== child.ELEMENT_NODE) {
			continue;
		}
		const childElement = child as Element;
		if (isOutOfFlow(childElement)) {
			continue;
		}
		// A float is a block an inline box holds without breaking around it.
		if (getFloatType(childElement) !== "none") {
			if (withFloats) {
				return true;
			}
			continue;
		}
		const display = getLayoutDisplay(childElement);
		// An atomic inline contains its own blocks without splitting.
		if (display === "none" || isAtomicInline(display)) {
			continue;
		}
		if (display === "inline") {
			if (hasBlockLevelBox(childElement, withFloats)) {
				return true;
			}
			continue;
		}
		return true;
	}
	return false;
}

// pre-line is absent: it collapses spaces and tabs, keeping only newlines
// (css-text-3 §4.1.1).
function isSpacePreserving(whiteSpace: string): boolean {
	return (
		whiteSpace === "pre" ||
		whiteSpace === "pre-wrap" ||
		whiteSpace === "break-spaces"
	);
}

// css-text-3 §4.1.1 names the characters that collapse. A no-break
// space and the fixed-width spaces are content, whatever white-space
// says.
// U+2028, U+2029 and U+0085 force a line break under every white-space
// (css-text-3 §5.1), and a newline does under pre-line. The collapsible
// spaces on either side of one are removed, as §4.1.1 has it for a
// segment break, so a run that holds one renders as the break alone.
const COLLAPSIBLE_RUN =
	/[ \t\n\r\f]*[\u2028\u2029\u0085][ \t\n\r\f]*|[ \t\n\r\f]+/g;
const PRE_LINE_RUN =
	/[ \t\r\f]*[\n\u2028\u2029\u0085][ \t\r\f]*|[ \t\r\f]+/g;
const COLLAPSIBLE_ONLY = /^[ \t\n\r\f]*$/;
const SEPARATOR = /[\u2028\u2029\u0085]/;
const FORCED_BREAK = /[\n\u2028\u2029\u0085]/;
const TRAILING_BREAKS = /[\n\u2028\u2029\u0085]+$/;
const NOT_SEPARATORS = /[^\u2028\u2029\u0085]/g;
const NOT_FORCED_BREAKS = /[^\n\u2028\u2029\u0085]/g;

// Whether rendering would change anything: two collapsible characters
// in a row, one that is not already the space it collapses to, or one
// beside a forced break.
const COLLAPSES =
	/[ \t\n\r\f][ \t\n\r\f\u2028\u2029\u0085]|[\u2028\u2029\u0085][ \t\n\r\f]|[\t\n\r\f]/;
const PRE_LINE_COLLAPSES =
	/[ \t\r\f][ \t\r\f\n\u2028\u2029\u0085]|[\n\u2028\u2029\u0085][ \t\r\f]|[\t\r\f]/;

// Stateful (`g`). Reset lastIndex before scanning.
function getCollapsiblePattern(whiteSpace: string): RegExp {
	return whiteSpace === "pre-line" ? PRE_LINE_RUN : COLLAPSIBLE_RUN;
}

// What a collapsible run keeps: its forced break, or else one space.
function getForcedBreak(whiteSpace: string): RegExp {
	return whiteSpace === "pre-line" ? FORCED_BREAK : SEPARATOR;
}

// The one definition of white-space rendering. The breaker records data
// ranges per fragment through it and the painter renders them back
// through it. The two agree because rendering a range equals the range
// of the rendering whenever the range begins and ends on a rendered
// character, which is how fragment offsets are defined.
function renderWhiteSpace(data: string, whiteSpace: string): string {
	if (isSpacePreserving(whiteSpace)) {
		return data;
	}
	// Most text renders as itself. Checking first skips building an equal
	// string.
	const collapses = whiteSpace === "pre-line" ? PRE_LINE_COLLAPSES : COLLAPSES;
	if (!collapses.test(data)) {
		return data;
	}
	const kept = getForcedBreak(whiteSpace);
	return data.replace(
		getCollapsiblePattern(whiteSpace),
		(run) => run[run.search(kept)] ?? " ",
	);
}

// offsets[i] is the data offset rendered code unit i came from. Null
// means verbatim. Dense on purpose: one lookup beats a run-table search
// everywhere the breaker needs it.
function renderWhiteSpaceOffsets(
	data: string,
	whiteSpace: string,
): {text: string; offsets: Int32Array | null} {
	if (isSpacePreserving(whiteSpace)) {
		return {text: data, offsets: null};
	}
	const collapses = whiteSpace === "pre-line" ? PRE_LINE_COLLAPSES : COLLAPSES;
	if (!collapses.test(data)) {
		return {text: data, offsets: null};
	}
	const pattern = getCollapsiblePattern(whiteSpace);
	const kept = getForcedBreak(whiteSpace);
	pattern.lastIndex = 0;
	let text = "";
	const offsets = new Int32Array(data.length);
	let last = 0;
	let match: RegExpExecArray | null;
	const keep = (end: number): void => {
		for (let i = last, at = text.length; i < end; i++) {
			offsets[at++] = i;
		}
		text += data.slice(last, end);
	};
	while ((match = pattern.exec(data))) {
		keep(match.index);
		// Each run's one space maps to the run's first character, and a
		// forced break to itself.
		const forced = match[0].search(kept);
		offsets[text.length] = match.index + Math.max(forced, 0);
		text += forced === -1 ? " " : match[0][forced];
		last = match.index + match[0].length;
	}
	keep(data.length);
	return {text, offsets: offsets.slice(0, text.length)};
}

function getDataOffset(offsets: Int32Array | null, index: number): number {
	return offsets === null ? index : offsets[index];
}

// A verbatim rendering needs a real mapping once shifted.
function shiftRenderedOffsets(
	offsets: Int32Array | null,
	by: number,
	length: number,
): Int32Array {
	if (offsets !== null) {
		return offsets.subarray(by);
	}
	const identity = new Int32Array(length);
	for (let i = 0; i < length; i++) {
		identity[i] = i + by;
	}
	return identity;
}

// A fragment's tab stops count from the start of its line, so the
// fragment's column there is what a preserved tab expands against.
interface TabStops {
	tabSize: number;
	column: number;
	clusterWidths: ClusterWidths;
}

// Applied at paint time, and read back by innerText. Case never changes
// a cell width, so it cannot change wrapping.
export function applyTextTransform(text: string, transform: string): string {
	switch (transform) {
		case "capitalize":
			return text.replace(
				/\p{L}[\p{L}\p{M}]*/gu,
				(word) => (word[0]?.toUpperCase() ?? "") + word.slice(1),
			);
		case "lowercase":
			return text.toLowerCase();
		case "uppercase":
			return text.toUpperCase();
		default:
			return text;
	}
}

/** The characters one line fragment paints, in the line's visual order. */
export function renderTextFragment(
	data: string,
	whiteSpace: string,
	startOffset: number,
	endOffset: number,
	visualBase?: "ltr" | "rtl" | null,
	tabs?: TabStops,
): string {
	let text = renderWhiteSpace(data.slice(startOffset, endOffset), whiteSpace);
	if (
		tabs !== undefined && text.includes("\t") && isSpacePreserving(whiteSpace)
	) {
		text = expandTabRun(text, null, tabs).text;
	}
	return visualBase ? toVisualOrder(text, visualBase) : text;
}

// Text is as large as its font makes it, and at font-size 0 that is
// nothing. Pages hide a label's text with it, and mail the spaces between
// its inline-block columns.
function isZeroSized(text: Text): boolean {
	const parent = flatParentElement(text);
	return parent !== null &&
		CSSValues.parsePixels(getComputedValue(parent, "font-size")) === 0;
}

// White space renders nothing where the run it would open has no
// content to sit beside (css2 §9.4.2 with css-text-3 §4.1.1).
function shouldCollapseWhitespaceTextNode(textNode: Text): boolean {
	const data = getCharacterData(textNode);
	if (!data || !COLLAPSIBLE_ONLY.test(data)) {
		return false;
	}

	const parent = textNode.parentElement;
	if (!parent) {
		return false;
	}

	// Under the preserving values a space is content. A card's blank
	// middle row is three spaces, and this is what makes it a row. Under
	// pre-line a newline is a forced break and keeps its line.
	const {whiteSpace} = getTextStyle(parent);
	if (isSpacePreserving(whiteSpace)) {
		return false;
	}
	if (whiteSpace === "pre-line" && textNode.textContent.includes("\n")) {
		return false;
	}

	// Inside an inline box the space is on a line with content, and is a
	// space.
	if (
		isInlineDisplay(getLayoutDisplay(parent)) &&
		(isAtomicInline(getLayoutDisplay(parent)) || isInlineBox(parent))
	) {
		return false;
	}

	// A comment generates no box, so it is never what the space sits next
	// to.
	const rendered = (
		node: Node | null,
		step: (from: Node) => Node | null,
	): Node | null => {
		let current = node;
		while (current && getNodeType(current) === current.COMMENT_NODE) {
			current = step(current);
		}
		return current;
	};
	const prevSibling = rendered(
		textNode.previousSibling,
		(from) => from.previousSibling,
	);
	const nextSibling = rendered(
		textNode.nextSibling,
		(from) => from.nextSibling,
	);

	// USED display. An out-of-flow box takes no part in the flow, and
	// white space beside one has nothing to sit next to, as if it were not
	// written.
	const isBlockLevel = (node: Node | null): boolean => {
		if (!node || getNodeType(node) !== node.ELEMENT_NODE) {
			return false;
		}
		return !isInlineDisplay(getUsedDisplay(node as Element));
	};

	if (isBlockLevel(prevSibling) && isBlockLevel(nextSibling)) {
		return true;
	}
	if (isBlockLevel(prevSibling) && !nextSibling) {
		return true;
	}
	if (!prevSibling && isBlockLevel(nextSibling)) {
		return true;
	}
	return !prevSibling && !nextSibling;
}

// css-flexbox-1 §4: an anonymous item of collapsible white space is not
// rendered, or multi-line markup's indentation eats gap and
// justify-content space. Nor is one in a table, a row group or a row
// (CSS2 §17.2.1, rule 1), so any run left there has content, which an
// anonymous cell holds.
function isSuppressedWhitespace(text: Text): boolean {
	const parent = getBoxParentElement(text);
	if (!parent) {
		return false;
	}
	const display = getLayoutDisplay(parent);
	if (!hasItemChildren(display) && !isTableInternal(display)) {
		return false;
	}
	if (isSpacePreserving(getTextStyle(parent).whiteSpace)) {
		return false;
	}
	for (let node: Node | null = text; node; node = node.nextSibling) {
		if (getNodeType(node) === node.TEXT_NODE) {
			if (!COLLAPSIBLE_ONLY.test((node as Text).data)) {
				return false;
			}
			continue;
		}
		if (getNodeType(node) !== node.ELEMENT_NODE) {
			continue;
		}
		// USED display. A blockified item opens a box of its own
		// rather than joining the run. A display:none child does not interrupt
		// it.
		const siblingDisplay = getUsedDisplay(node as Element);
		if (siblingDisplay === "none") {
			continue;
		}
		// An inline sibling gives the run content. A block-level one ends it.
		if (isInlineDisplay(siblingDisplay)) {
			return false;
		}
		break;
	}
	return true;
}

// A value this engine does not implement falls back rather than
// reaching the solver as something it cannot read.
const DIRECTIONS = new Set<string>([
	"row",
	"row-reverse",
	"column",
	"column-reverse",
]);

const WRAPS = new Set<string>(["nowrap", "wrap", "wrap-reverse"]);

function parseFlexDirection(value: string): FlexDirection {
	return DIRECTIONS.has(value) ? (value as FlexDirection) : "row";
}

function parseFlexWrap(value: string): Wrap {
	return WRAPS.has(value) ? (value as Wrap) : "nowrap";
}

const EDGES = ["top", "right", "bottom", "left"] as const;

// A flex or grid item declared inline-block, inline-flex, inline-grid or
// inline-table is measured as a run, and the run's measure returns its
// border-box size. Its layout node must not add padding and border again,
// so the node holds none, though the box has them.
function getMaskedEdges(element: Element): readonly Edge[] {
	return isAtomicInline(getLayoutDisplay(element)) &&
		hasItemParent(element) &&
		!isOutOfFlow(element) &&
		!isReplacedBox(element) &&
		!isMathRoot(element)
		? EDGES
		: [];
}

const GRID_PLACEMENTS = [
	["gridRowStart", "grid-row-start"],
	["gridRowEnd", "grid-row-end"],
	["gridColumnStart", "grid-column-start"],
	["gridColumnEnd", "grid-column-end"],
] as const;

// A block-level box in a container with a legacy alignment (a <center>,
// an align attribute) lines up as its margins would put it, were the
// margins toward that side auto (HTML §15.3.3, "align descendants").
function applyLegacyAlignment(
	style: Style,
	element: Element,
	display: Display,
	parentIsFlex: boolean,
): void {
	if (parentIsFlex || isInlineDisplay(display) || isOutOfFlow(element)) {
		return;
	}
	const parent = getBoxParentElement(element);
	const legacy = parent === null
		? null
		: CSSValues.getLegacyAlignment(getTextStyle(parent).textAlign);
	if (
		legacy === null ||
		getComputedValue(element, "margin-left") === "auto" ||
		getComputedValue(element, "margin-right") === "auto"
	) {
		return;
	}
	if (legacy !== "left") {
		style.margin.left = toValue("auto");
	}
	if (legacy !== "right") {
		style.margin.right = toValue("auto");
	}
}

// Left unset, never pinned to 0. min-width auto is a flex item's
// content-based minimum, and 0 lets it shrink under its own text. A length
// in content-box sizing gets the box's edges, as width and height do.
function applyMinMax(style: Style, element: Element): void {
	style.minWidth = readMinMax(element, "min-width", false);
	style.minHeight = readMinMax(element, "min-height", true);
	style.maxWidth = readMinMax(element, "max-width", false);
	style.maxHeight = readMinMax(element, "max-height", true);
	// A scroll container's content scrolls rather than sizes it, so its
	// automatic minimum is zero (css-flexbox-1 §4.5, css-grid-2 §6.6).
	if (isScrollContainer(element)) {
		for (const key of ["minWidth", "minHeight"] as const) {
			if (style[key].unit === "auto" || style[key].unit === "undefined") {
				style[key] = toValue(0);
			}
		}
	}
	// An outside marker sits on a line of the item's own, so an item with
	// nothing on its lines still has the one the marker needs.
	if (
		getLayoutDisplay(element) === "list-item" &&
		getComputedValue(element, "height") === "auto" &&
		getComputedValue(element, "list-style-position") !== "inside" &&
		getComputedValue(element, "list-style-type") !== "none"
	) {
		const box = getBoxModel(element);
		const line =
			1 +
			box.paddingTop +
			box.paddingBottom +
			box.borderTopWidth +
			box.borderBottomWidth;
		const min = style.minHeight;
		if (!(min.unit === "cell" && min.value >= line)) {
			style.minHeight = toValue(line);
		}
	}
}

const ROWLESS_INPUTS = new Set([
	"checkbox",
	"radio",
	"range",
	"color",
	"hidden",
	"file",
	"image",
]);

// Whether the box shows a row of its own: text, children, or a control's
// value. An image or an empty box is whatever size it is given.
function holdsRow(element: Element): boolean {
	if (isReplacedBox(element)) {
		return false;
	}
	const name = getHTMLLocalName(element);
	if (name === "input") {
		const type = (getAttributeValue(element, "type") ?? "").toLowerCase();
		return !ROWLESS_INPUTS.has(type);
	}
	return name === "textarea" ||
		name === "select" ||
		element.firstChild !== null;
}

/**
 * A height or max-height in rows. One that leaves no row between a box's
 * thin borders, for a box with a row to show, makes room for it.
 */
function getUsedBlockSize(
	element: Element,
	property: "height" | "max-height",
): ReturnType<typeof getCellBlockSize> {
	const rows = getCellBlockSize(element, property);
	if (typeof rows !== "number" || rows < 1) {
		return rows;
	}
	const floor = getThinBorderFloor(element);
	return floor > rows && holdsRow(element) ? floor : rows;
}

function readMinMax(
	element: Element,
	property: string,
	vertical: boolean,
): CSSValues.Value {
	const value = vertical
		? property === "max-height"
			? getUsedBlockSize(element, "max-height")
			: getCellBlockSize(element, "min-height")
		: toCellLength(
			CSSValues.parseUnitValue(getComputedValue(element, property)),
			false,
			element,
		);
	return toValue(
		typeof value === "number"
			? value + getContentBoxEdges(element, vertical)
			: value,
	);
}

const INSET_EDGES = ["left", "top", "right", "bottom"] as const;

// The part of `translate` and `transform` that moves the box, which is the
// part a grid of cells can draw. A rotation, scale or skew draws the box
// as it is.
function getTranslation(element: Element): Translation {
	const translate = getComputedValue(element, "translate");
	const transform = getComputedValue(element, "transform");
	const translates = translate !== "" && translate !== "none";
	const transforms = transform !== "" && transform !== "none";
	if (!translates && !transforms) {
		return NO_TRANSLATION;
	}
	const translation = {x: 0, y: 0, xPercent: 0, yPercent: 0};
	if (translates) {
		const [x, y] = CSSValues.splitComponents(translate);
		addTranslation(translation, element, x, false, "");
		addTranslation(translation, element, y, true, "");
	}

	if (transforms) {
		for (const {name, args: values} of CSSValues.parseFunctionList(transform)) {
			switch (name) {
				case "translate":
				case "translate3d":
					addTranslation(translation, element, values[0], false, "");
					addTranslation(translation, element, values[1], true, "");
					break;
				case "translatex":
					addTranslation(translation, element, values[0], false, "");
					break;
				case "translatey":
					addTranslation(translation, element, values[0], true, "");
					break;
				case "matrix":
					addTranslation(translation, element, values[4], false, "px");
					addTranslation(translation, element, values[5], true, "px");
					break;
				case "matrix3d":
					addTranslation(translation, element, values[12], false, "px");
					addTranslation(translation, element, values[13], true, "px");
					break;
			}
		}
	}

	return translation.x === 0 &&
		translation.y === 0 &&
		translation.xPercent === 0 &&
		translation.yPercent === 0
		? NO_TRANSLATION
		: translation;
}

function addTranslation(
	translation: Translation,
	element: Element,
	value: string | undefined,
	vertical: boolean,
	unit: string,
): void {
	if (value === undefined) {
		return;
	}
	const length = readCellLength(element, value + unit, vertical);
	const linear = length === null
		? null
		: typeof length === "number"
			? {length, percent: 0}
			: length.math
				? toLinearLength(length.math)
				: {length: 0, percent: length.percentage};
	if (linear !== null) {
		translation[vertical ? "y" : "x"] += linear.length;
		translation[vertical ? "yPercent" : "xPercent"] += linear.percent;
	}
}

// `auto` is a declaration only an absolute box acts on ("wherever the
// box would have been"). A relative or fixed box takes no offset on that
// edge.
function applyInsets(
	style: Style,
	element: Element,
	edges: readonly Edge[],
	autoWhenUnset: boolean,
): void {
	for (const edge of edges) {
		const value = toCellLength(
			CSSValues.parseSignedUnitValue(getComputedValue(element, edge)),
			edge === "top" || edge === "bottom",
			element,
		);
		if (value !== null) {
			style.position[edge] = toValue(value);
		} else if (autoWhenUnset) {
			const declared = getComputedValue(element, edge);
			if (declared === "auto" || !declared) {
				style.position[edge] = toValue("auto");
			}
		}
	}
}

// A table cell's vertical-align, as the align-content that places its
// content in the row (css-align-3 §5.1). Any value but these four aligns
// a cell at the baseline (CSS 2.1 §17.5.4).
function getCellAlignment(verticalAlign: string): Align {
	switch (verticalAlign) {
		case "top":
			return "flex-start";
		case "middle":
			return "center";
		case "bottom":
			return "flex-end";
		default:
			return "baseline";
	}
}

// safe/unsafe make no difference on whole cells (the item overflows
// either way). first/last baseline both name the one baseline a cell
// grid has.
const ALIGNMENT_CONSTANTS: Record<string, Align> = {
	normal: "normal",
	stretch: "stretch",
	center: "center",
	baseline: "baseline",
	start: "flex-start",
	end: "flex-end",
	"flex-start": "flex-start",
	"flex-end": "flex-end",
	"self-start": "flex-start",
	"self-end": "flex-end",
	left: "flex-start",
	right: "flex-end",
	"space-between": "space-between",
	"space-around": "space-around",
	"space-evenly": "space-evenly",
};

const JUSTIFY_CONTENT_CONSTANTS: Record<string, Justify> = {
	normal: "normal",
	stretch: "stretch",
	center: "center",
	start: "flex-start",
	end: "flex-end",
	"flex-start": "flex-start",
	"flex-end": "flex-end",
	left: "flex-start",
	right: "flex-end",
	"space-between": "space-between",
	"space-around": "space-around",
	"space-evenly": "space-evenly",
};

function getAlignmentConstant(value: string, fallback: Align): Align {
	if (!value || value === "auto") {
		return fallback;
	}
	const constant = ALIGNMENT_CONSTANTS[CSSValues.parseAlignmentKeyword(value)];
	return constant === undefined ? fallback : constant;
}

// A solver lays flex items out by the flex axes alone, so where one runs
// backwards the keywords that name the writing direction change ends.
function toFlexAlignment(value: string, reversed: boolean): string {
	if (!reversed) {
		return value;
	}
	const keyword = CSSValues.parseAlignmentKeyword(value);
	switch (keyword) {
		case "start":
		case "self-start":
		case "left":
			return "flex-end";
		case "end":
		case "self-end":
		case "right":
			return "flex-start";
		default:
			return keyword;
	}
}

function getJustifyContentConstant(value: string): Justify {
	const constant =
		JUSTIFY_CONTENT_CONSTANTS[CSSValues.parseAlignmentKeyword(value)];
	return constant === undefined ? "normal" : constant;
}

// A track's lengths in cells along its axis. The parsed lists are shared,
// so these are copies.
function toCellValue(
	value: CSSValues.Value,
	vertical: boolean,
	element: Element,
): CSSValues.Value {
	if (value.math) {
		return toValue(
			toCellLength({percentage: 0, math: value.math}, vertical, element),
		);
	}
	return value.unit === "cell"
		? toValue(toCellLength(value.value, vertical, element) as number)
		: value;
}

function toCellBreadth(
	breadth: CSSValues.TrackBreadth,
	vertical: boolean,
	element: Element,
): CSSValues.TrackBreadth {
	return breadth.kind === "length"
		? {kind: "length", value: toCellValue(breadth.value, vertical, element)}
		: breadth;
}

function toCellTrackSize(
	size: CSSValues.TrackSize,
	vertical: boolean,
	element: Element,
): CSSValues.TrackSize {
	return {
		min: toCellBreadth(size.min, vertical, element),
		max: toCellBreadth(size.max, vertical, element),
		...(size.fitContent
			? {fitContent: toCellValue(size.fitContent, vertical, element)}
			: {}),
	};
}

function toCellTrackList(
	list: CSSValues.TrackList,
	vertical: boolean,
	element: Element,
): CSSValues.TrackList {
	if (getCellSize(element) === UNIT_CELL) {
		return list;
	}
	const track = (entry: CSSValues.TrackListTrack) => ({
		names: entry.names,
		size: toCellTrackSize(entry.size, vertical, element),
	});
	return {
		endNames: list.endNames,
		parts: list.parts.map((part) =>
			part.type === "track"
				? {type: "track", track: track(part.track)}
				: {
					type: "repeat",
					repeat: {...part.repeat, tracks: part.repeat.tracks.map(track)},
				},
		),
	};
}

function applyFlexContainer(style: Style, element: Element): void {
	style.flexDirection = parseFlexDirection(
		getComputedValue(element, "flex-direction"),
	);
	style.flexWrap = parseFlexWrap(getComputedValue(element, "flex-wrap"));
	const mainReversed = style.flexDirection.endsWith("-reverse");
	const crossReversed = style.flexWrap === "wrap-reverse";
	let justify = getComputedValue(element, "justify-content");
	// Left and right are not along a column, and count as start there.
	if (
		style.flexDirection.startsWith("column") &&
		["left", "right"].includes(CSSValues.parseAlignmentKeyword(justify))
	) {
		justify = "start";
	}
	style.justifyContent = getJustifyContentConstant(
		toFlexAlignment(justify, mainReversed),
	);
	style.alignItems = getAlignmentConstant(
		toFlexAlignment(getComputedValue(element, "align-items"), crossReversed),
		"stretch",
	);
	style.alignContent = getAlignmentConstant(
		toFlexAlignment(getComputedValue(element, "align-content"), crossReversed),
		"normal",
	);
}

function applyGridContainer(style: Style, element: Element): void {
	const columns = CSSValues.parseTrackList(
		getComputedValue(element, "grid-template-columns"),
	);
	if (columns) {
		style.gridTemplateColumns = toCellTrackList(columns, false, element);
	}
	const rows = CSSValues.parseTrackList(
		getComputedValue(element, "grid-template-rows"),
	);
	if (rows) {
		style.gridTemplateRows = toCellTrackList(rows, true, element);
	}
	style.gridTemplateAreas = CSSValues.parseGridAreas(
		getComputedValue(element, "grid-template-areas"),
	);
	const autoColumns = CSSValues.parseTrackSizeList(
		getComputedValue(element, "grid-auto-columns"),
	);
	if (autoColumns && autoColumns.length > 0) {
		style.gridAutoColumns = autoColumns.map((size) =>
			toCellTrackSize(size, false, element),
		);
	}
	const autoRows = CSSValues.parseTrackSizeList(
		getComputedValue(element, "grid-auto-rows"),
	);
	if (autoRows && autoRows.length > 0) {
		style.gridAutoRows = autoRows.map((size) =>
			toCellTrackSize(size, true, element),
		);
	}

	const flow = CSSValues.parseGridAutoFlow(
		getComputedValue(element, "grid-auto-flow"),
	);
	style.gridAutoFlowColumn = flow.column;
	style.gridAutoFlowDense = flow.dense;

	style.justifyContent = getJustifyContentConstant(
		getComputedValue(element, "justify-content"),
	);
	style.alignContent = getAlignmentConstant(
		getComputedValue(element, "align-content"),
		"normal",
	);
	style.alignItems = getAlignmentConstant(
		getComputedValue(element, "align-items"),
		"normal",
	);
	style.justifyItems = getAlignmentConstant(
		getComputedValue(element, "justify-items"),
		"normal",
	);
}

function getWidthSizingConstant(value: string): Sizing {
	switch (value) {
		case "min-content":
		case "max-content":
		case "fit-content":
			return value;
		default:
			return "none";
	}
}

// The solver sizes border boxes, so a content-box width gets its edges
// added (css-sizing-3 §5.1). These are the edges the box model resolved,
// so a none/hidden side or a percentage edge adds nothing.
function getContentBoxEdges(element: Element, vertical: boolean): number {
	if (getComputedValue(element, "box-sizing") !== "content-box") {
		return 0;
	}
	const box = getBoxModel(element);
	if (vertical) {
		return (
			box.paddingTop +
			box.paddingBottom +
			box.borderTopWidth +
			box.borderBottomWidth
		);
	}
	return (
		box.paddingLeft +
		box.paddingRight +
		box.borderLeftWidth +
		box.borderRightWidth
	);
}

interface Styling {
	// The layout pass that last styled the node. A node re-added within
	// the pass that styled it is not styled again.
	pass: number;
	// The text style the node measured with. A restyle that keeps it keeps
	// the measurement.
	measureKey: TextStyle;
	// The display layout read, which the style record does not tell apart:
	// a block and an inline-block, or a box and display: contents, style
	// alike and lay out differently.
	display: Display;
}

function getStyling(node: LayoutNode): Styling | null {
	return node.styling as Styling | null;
}

interface Extent {
	// The root its rows are counted from: the document's, or the one an
	// inline-block lays its own content out under, whose rows start at 0.
	frame: LayoutNode;
	// The box's own top, in absolute rows of its frame, and its left edge
	// and size, which a repaint compares to find what moved.
	origin: number;
	left: number;
	width: number;
	height: number;
	// Whether its rows stay put when the document scrolls.
	fixed: boolean;
	// The rows the subtree can paint, in rows of its frame. Absolutely
	// positioned children push it outside the box.
	top: number;
	bottom: number;
	// Whether the children's extents never move up, top or bottom, in
	// document order, so a binary search can find the ones on some rows. A
	// positioned child need not follow that order, nor a display:none one,
	// whose result.top is never updated, so it is false with either.
	rowOrdered: boolean;
	// Where the box and its scrollable overflow reach, from the box's own
	// origin: its border box, and past it the lines it measures and the
	// boxes it holds, unless it clips them (css-overflow-3 §2.2). A fixed
	// box moves with the viewport, so it is no one's overflow.
	overflowRight: number;
	overflowBottom: number;
	// For a box that clips, where its content reaches from its own origin:
	// what it scrolls through. Null when the box's own lines are not broken
	// yet.
	scroll: {right: number; bottom: number} | null;
	// How far relative positioning moves what is on the box's own lines, to
	// tell when it changes. Empty when nothing on them is positioned so.
	shifts: string;
}

// Written after every solve, and read by the painter's row culling for
// every child, so the records are kept and rewritten rather than remade.
// A subtree roundToGrid left alone keeps its record while its top holds.
function getStoredExtent(node: LayoutNode): Extent | undefined {
	return node.extent as Extent | undefined;
}

// The rows of the fixed boxes in a subtree that left, which its own rows
// name as if they scrolled with the document.
function damageFixedRows(layout: Layout, node: LayoutNode): void {
	const extent = getStoredExtent(node);
	if (extent === undefined) {
		return;
	}
	if (extent.fixed) {
		pushDamage(layout, extent.top, extent.bottom, true);
		return;
	}
	for (let index = 0; index < node.children.length; index++) {
		damageFixedRows(layout, node.children[index]);
	}
	const lost = node.lostChildren;
	for (let index = 0; lost !== null && index < lost.length; index++) {
		damageFixedRows(layout, lost[index]);
	}
}

// Adds the rows of the children that left the box. False when they are not
// known, and all of the box's own may have changed.
function damageLostRows(
	layout: Layout,
	node: LayoutNode,
	frame: LayoutNode,
): boolean {
	const lost = node.lostChildren!;
	for (let index = 0; index < lost.length; index++) {
		damageFixedRows(layout, lost[index]);
	}
	for (let index = 0; index < lost.length; index++) {
		const child = lost[index];
		if (child.parent === node) {
			continue;
		}
		const extent = getStoredExtent(child)!;
		if (
			child.parent !== null ||
			extent.frame !== frame ||
			node.style.clipsOverflow ||
			child.style.positionType === "sticky"
		) {
			return false;
		}
		addDamage(layout, node, extent.top, extent.bottom, extent.fixed);
	}
	node.lostChildren = null;
	return true;
}

// A pseudo-element is restyled with its host.
function isRestyledForPaint(layout: Layout, node: LayoutNode): boolean {
	const element = node.owner as Element | null;
	return element !== null &&
		layout.restyledForPaint.has(getPseudoHost(element) ?? element);
}

function computePaintExtents(
	layout: Layout,
	node: LayoutNode,
	originLeft: number,
	originTop: number,
	settled = false,
	fixed = false,
	frame = node,
): Extent {
	const top = originTop + node.snappedTop;
	const left = originLeft + node.snappedLeft;
	let extent = getStoredExtent(node);
	// A box rounding left alone, with nothing under it laid out again, keeps
	// its record while it holds its place and size, though its parent was
	// laid out again around it. A box that measured its lines again was laid
	// out again, so it moved since the last extents. A child that left takes
	// rows with it, so a box that lost one does not keep its record.
	if (
		extent !== undefined &&
		extent.origin === top &&
		extent.frame === frame &&
		(settled || (node.settled &&
				!node.movedSinceExtents &&
				!node.lostChild &&
				// A percentage offset follows the container's size.
				extent.shifts === "" &&
				extent.left === left &&
				extent.width === getComputedWidth(node) &&
				extent.height === getComputedHeight(node)))
	) {
		return extent;
	}
	fixed ||= node.style.positionType === "fixed";
	let moved = false;
	// The record is kept on a frame that repaints whole too, which paints
	// these lines, so a later frame compares against what is on the screen.
	const measured = node.measure === null
		? undefined
		: getMeasuredLines(layout, node);
	const subject = node.measureSubject as MeasureSubject | null;
	// Lines align within the box they ended up in, which can be narrower than
	// the space they were broken in.
	if (measured !== undefined && subject?.kind === "run") {
		const {width, padding} = node.result;
		const {border} = node.style;
		measured.containerWidth =
			width - padding.left - padding.right - border.left - border.right;
	}
	const reaches: Array<[number, number]> = [];
	const shifts = measured === undefined
		? ""
		: addLineReaches(layout, measured, getRunEnd(layout, node), 0, reaches);
	if (layout.collecting) {
		const shifted =
			extent === undefined || extent.origin !== top || extent.left !== left;
		const resized =
			extent !== undefined &&
			(extent.width !== getComputedWidth(node) ||
				extent.height !== getComputedHeight(node));
		moved =
			(node.lostChildren !== null &&
				extent !== undefined &&
				!damageLostRows(layout, node, frame)) ||
			((shifted || resized) &&
				(isRestyledForPaint(layout, node) || paintsOwnBox(layout, node))) ||
			(node.measure !== null &&
				(shifted ||
					(extent !== undefined && extent.shifts !== shifts) ||
					(!settled &&
						(!node.settled || node.movedSinceExtents) &&
						!isSameLines(node, subject?.painted ?? undefined, measured))));
	}
	if (measured !== undefined && subject !== null) {
		subject.painted = measured;
	}
	// The rows from here down are the ones that changed.
	let changedFrom = -Infinity;
	if (moved && layout.collecting && extent !== undefined) {
		if (
			node.lostChildren === null &&
			extent.origin === top &&
			extent.left === left &&
			extent.width === getComputedWidth(node) &&
			node.measure === null &&
			!isRestyledForPaint(layout, node) &&
			isPlainBox(layout, node)
		) {
			changedFrom =
				Math.floor(
					top +
					Math.min(extent.height, getComputedHeight(node)) -
					node.style.border.bottom,
				) - 1;
		}
		addDamage(
			layout,
			node,
			Math.max(extent.top, changedFrom),
			extent.bottom,
			extent.fixed,
		);
	}
	node.lostChild = false;
	node.lostChildren = null;
	if (extent === undefined) {
		extent = {
			frame,
			origin: top,
			left: 0,
			width: 0,
			height: 0,
			fixed,
			top,
			bottom: top,
			rowOrdered: true,
			overflowRight: 0,
			overflowBottom: 0,
			scroll: null,
			shifts: "",
		};
		node.extent = extent;
	}
	let highest = top;
	let lowest = top + getComputedHeight(node);
	let right = getComputedWidth(node);
	let bottom = getComputedHeight(node);
	const lines = node.style.clipsOverflow ? undefined : measured;
	if (lines !== undefined) {
		right = Math.max(
			right,
			node.style.border.left + node.result.padding.left + lines.maxLineWidth,
		);
		// An inline-block on a line paints its content, which can reach past
		// its own box and the line.
		const contentTop = top + node.style.border.top + node.result.padding.top;
		// Lines past a box too short for them, a stretched flex item of no
		// height, still paint.
		lowest = Math.max(lowest, contentTop + lines.totalHeight);
		bottom = Math.max(bottom, contentTop - top + lines.totalHeight);
		for (const [reach, overflow] of reaches) {
			highest = Math.min(highest, contentTop + reach);
			lowest = Math.max(lowest, contentTop + overflow);
			bottom = Math.max(bottom, contentTop - top + overflow);
		}
	}
	const clips = node.style.clipsOverflow;
	let scrollRight = 0;
	let scrollBottom: number | null = 0;
	if (clips && node.measure !== null) {
		const own = getMeasuredLines(layout, node);
		if (own === undefined) {
			scrollBottom = null;
		} else {
			scrollRight =
				node.style.border.left + node.result.padding.left + own.maxLineWidth;
			scrollBottom =
				node.style.border.top + node.result.padding.top + own.totalHeight;
		}
	}
	let rowOrdered = true;
	let previousTop = -Infinity;
	let previousBottom = -Infinity;
	for (let childIndex = 0; childIndex < node.children.length; childIndex++) {
		const child = node.children[childIndex];
		const childExtent = computePaintExtents(
			layout,
			child,
			left,
			top,
			settled || (node.settled && !node.movedSinceExtents),
			fixed,
			frame,
		);
		if (childExtent.top < previousTop || childExtent.bottom < previousBottom) {
			rowOrdered = false;
		}
		previousTop = childExtent.top;
		previousBottom = childExtent.bottom;
		if (clips && scrollBottom !== null && child.style.displayType !== "none") {
			scrollRight = Math.max(
				scrollRight,
				child.snappedLeft + childExtent.overflowRight,
			);
			scrollBottom = Math.max(
				scrollBottom,
				child.snappedTop + childExtent.overflowBottom,
			);
		}
		if (
			child.style.positionType !== "static" ||
			child.style.displayType === "none"
		) {
			rowOrdered = false;
		}
		if (childExtent.top < highest) {
			highest = childExtent.top;
		}
		if (childExtent.bottom > lowest) {
			lowest = childExtent.bottom;
		}
		if (
			!node.style.clipsOverflow &&
			child.style.displayType !== "none" &&
			child.style.positionType !== "fixed"
		) {
			right = Math.max(right, child.snappedLeft + childExtent.overflowRight);
			bottom = Math.max(bottom, child.snappedTop + childExtent.overflowBottom);
		}
	}
	node.movedSinceExtents = false;
	extent.frame = frame;
	extent.origin = top;
	extent.left = left;
	extent.width = getComputedWidth(node);
	extent.height = getComputedHeight(node);
	extent.fixed = fixed;
	extent.top = highest;
	extent.bottom = lowest;
	if (moved && layout.collecting) {
		addDamage(layout, node, Math.max(highest, changedFrom), lowest, fixed);
	}
	extent.shifts = shifts;
	extent.rowOrdered = rowOrdered;
	extent.overflowRight = right;
	extent.overflowBottom = bottom;
	extent.scroll = clips && scrollBottom !== null
		? {right: scrollRight, bottom: scrollBottom}
		: null;
	return extent;
}

// Most boxes are not moved by relative positioning, and share this.
const NO_SHIFT: {readonly x: number; readonly y: number} = Object.freeze({
	x: 0,
	y: 0,
});

// Adds the rows painted by what can reach past these lines, from the top
// of the lines: each inline-block, as far as what it lays out does, and
// whatever relative positioning moves. Returns how far each is moved.
// `end` is the box the lines are in.
function addLineReaches(
	layout: Layout,
	lines: Lines,
	end: Element | null,
	from: number,
	reaches: Array<[number, number]>,
): string {
	let shifts = "";
	let parent: Element | null = null;
	let parentShift = NO_SHIFT;
	for (let line = 0; line < lines.count; line++) {
		const lineTop = from + lines.getY(line);
		const segmentEnd = lines.getEnd(line);
		for (let segment = lines.getStart(line); segment < segmentEnd; segment++) {
			const type = lines.getType(segment);
			const node = lines.getNode(segment);
			const box = type === "text" || type === "br"
				? flatParentElement(node)
				: node as Element;
			if (box !== parent) {
				parent = box;
				parentShift = sumRelativeOffsets(layout, box, end);
			}
			const {x, y} = parentShift;
			if (parentShift !== NO_SHIFT) {
				shifts += `${segment}:${x},${y};`;
			}
			const leaf = lines.getInlineBlock(segment);
			if (leaf === null) {
				if (y !== 0) {
					reaches.push([lineTop + y, lineTop + lines.getLineHeight(line) + y]);
				}
				continue;
			}
			const boxTop = lineTop + lines.getDY(segment) + y;
			if (y !== 0) {
				reaches.push([boxTop, boxTop + lines.getHeight(segment)]);
			}
			const top =
				boxTop + leaf.boxModel.borderTopWidth + leaf.boxModel.paddingTop;
			const context = layout.boxes.get(leaf.node)?.independentFormattingContext;
			const extent = context ? getStoredExtent(context) : undefined;
			if (extent !== undefined) {
				reaches.push([top + extent.top, top + extent.bottom]);
			} else if (leaf.breakResult !== undefined) {
				reaches.push([top, top + leaf.breakResult.totalHeight]);
				const inner = addLineReaches(
					layout,
					leaf.breakResult,
					leaf.node,
					top,
					reaches,
				);
				if (inner !== "") {
					shifts += `${segment}(${inner})`;
				}
			}
		}
	}
	return shifts;
}

// A layout style made for elements of one style, and what it read outside
// that style.
interface KeptLayoutStyle {
	display: Display;
	// The flex-direction and flex-wrap of the parent, or "grid", or "" outside
	// both.
	parent: string;
	flexBasis: string;
	style: Style;
	// Whether the painter finds the box among the positioned ones.
	positioned: boolean;
}

// Where an element's shared values hold the layout styles made from them.
const LAYOUT_STYLES = {
	name: "layout-styles",
	read: (): KeptLayoutStyle[] => [],
};

// These read no attribute, and only a flex or grid parent.
const KEPT_DISPLAYS = new Set<Display>([
	"none",
	"block",
	"inline",
	"inline-block",
	"inline-flex",
	"inline-grid",
	"flex",
	"grid",
	"list-item",
]);

function getLayoutStyle(
	element: Element,
	positionedElements?: Set<Element>,
): Style {
	const display = getLayoutDisplay(element);
	const values =
		getStyleReadLog() === null &&
		KEPT_DISPLAYS.has(display) &&
		!isReplacedBox(element) &&
		getFloatType(element) === "none"
			? getSharedValues(element)
			: null;
	if (values === null) {
		return makeLayoutStyle(element, positionedElements);
	}
	const boxParent = getBoxParentElement(element);
	// The root's overflow decides whether the body's goes to the viewport.
	if (boxParent === null || isDocumentElement(boxParent)) {
		return makeLayoutStyle(element, positionedElements);
	}
	const item = hasItemChildren(getLayoutDisplay(boxParent));
	const parent = !item
		? ""
		: isFlexContainer(boxParent)
		? `${getComputedValue(boxParent, "flex-direction")} ${
			getComputedValue(boxParent, "flex-wrap")
		}`
		: "grid";
	const flexBasis = item ? getComputedValue(element, "flex-basis") : "";
	const kept = values.getGroup(LAYOUT_STYLES);
	if (kept !== undefined) {
		for (let index = 0; index < kept.length; index++) {
			const each = kept[index];
			if (
				each.display === display &&
				each.parent === parent &&
				each.flexBasis === flexBasis &&
				(item || !hasLegacyAlignment(boxParent))
			) {
				if (each.positioned) {
					positionedElements?.add(element);
				} else {
					positionedElements?.delete(element);
				}
				if (import.meta.litest) {
					if (!isSameValue(each.style, makeLayoutStyle(element))) {
						throw createInvariantError(
							`A kept layout style differs at ${getElementLabel(element)}`,
						);
					}
				}
				return each.style;
			}
		}
	}
	const positioned = new Set<Element>();
	const style = makeLayoutStyle(element, positioned);
	if (positioned.size > 0) {
		positionedElements?.add(element);
	} else {
		positionedElements?.delete(element);
	}
	if ((item || !hasLegacyAlignment(boxParent)) && isOwnStyle(element, style)) {
		const made = {
			display,
			parent,
			flexBasis,
			style,
			positioned: positioned.size > 0,
		};
		if (kept === undefined) {
			values.setGroup(LAYOUT_STYLES, [made]);
		} else {
			kept.push(made);
		}
	}
	return style;
}

function hasLegacyAlignment(parent: Element | null): boolean {
	return parent !== null &&
		CSSValues.getLegacyAlignment(getTextStyle(parent).textAlign) !== null;
}

// Whether a layout style came from the element's own style and its parent's
// kind alone. A thin border, and a row of padding against one, also read the
// boxes around it and what it holds, and a fixed box its ancestors.
function isOwnStyle(element: Element, style: Style): boolean {
	return style.positionType !== "fixed" &&
		getComputedValue(element, "position") !== "fixed" &&
		!getBoxModel(element).overlapMargins &&
		getThinBorderFloor(element) === 0 &&
		!isWholeRow(style.padding.top) &&
		!isWholeRow(style.padding.bottom);
}

function isWholeRow(padding: CSSValues.Value): boolean {
	return padding.unit === "cell" && padding.value >= 1;
}

function makeLayoutStyle(
	element: Element,
	positionedElements?: Set<Element>,
): Style {
	const style = createStyle();
	styleLayoutNodeProperties(element, style, positionedElements);
	return shareStyle(style);
}

function styleLayoutNode(
	element: Element,
	layoutNode: LayoutNode,
	positionedElements?: Set<Element>,
	pass = 0,
): void {
	layoutNode.style = getLayoutStyle(element, positionedElements);
	const styling: Styling = {
		pass,
		measureKey: getTextStyle(element),
		display: getLayoutDisplay(element),
	};
	layoutNode.styling = styling;
	layoutNode.invalidate();
}

// A block-level image or canvas with an auto width is as wide as it is
// on a line, by its natural size, its height and its minimum and maximum
// through its natural ratio, and does not stretch to its container (CSS 2
// §10.3.4). Its height then follows from the used width in its measure,
// after max-width has clamped it. In a grid, `normal` self-alignment is
// `start` for a box with a ratio.
function sizeReplacedBox(
	element: Element,
	style: Style,
	display: Display,
): void {
	// On a line, an atomic inline sizes itself; a flex or grid item is
	// blockified and sizes here.
	if (isAtomicInline(display) && !isBlockifiedInPlace(element)) {
		return;
	}
	const width = CSSValues.parseUnitValue(getComputedValue(element, "width"));
	if (width == null) {
		const box = getBoxModel(element);
		const horizontal =
			box.paddingLeft +
			box.paddingRight +
			box.borderLeftWidth +
			box.borderRightWidth;
		const contentWidth = getReplacedSize(element).width;
		style.width = toValue(Math.round(contentWidth) + horizontal);
	}
	const parent = flatParentElement(element);
	if (parent !== null && isGridDisplay(getLayoutDisplay(parent))) {
		if (style.alignSelf === "auto" || style.alignSelf === "normal") {
			style.alignSelf = "flex-start";
		}
		if (style.justifySelf === "auto" || style.justifySelf === "normal") {
			style.justifySelf = "flex-start";
		}
	}
}

// What lays text out beyond the style record: where it breaks, how wide
// it is, and where a line sits in its box.
interface TextStyle {
	whiteSpace: string;
	direction: string;
	wordBreak: string;
	overflowWrap: string;
	textIndent: string;
	textAlign: string;
	textTransform: string;
	letterSpacing: string;
	tabSize: string;
	listStyleType: string;
	listStylePosition: string;
	verticalAlign: string;
	lineHeightRows: number;
}

const TEXT_STYLE: StyleGroup<TextStyle> = {
	name: "text",
	read: (element) => ({
		whiteSpace: getElementWhiteSpace(element),
		direction: getComputedValue(element, "direction"),
		wordBreak: getComputedValue(element, "word-break"),
		overflowWrap: getComputedValue(element, "overflow-wrap"),
		textIndent: getComputedValue(element, "text-indent"),
		textAlign: getComputedValue(element, "text-align"),
		textTransform: getComputedValue(element, "text-transform"),
		letterSpacing: getComputedValue(element, "letter-spacing"),
		tabSize: getComputedValue(element, "tab-size"),
		listStyleType: getComputedValue(element, "list-style-type"),
		listStylePosition: getComputedValue(element, "list-style-position"),
		verticalAlign: getComputedValue(element, "vertical-align"),
		lineHeightRows: getLineHeightRows(
			getComputedValue(element, "line-height"),
			getComputedValue(element, "font-size"),
		),
	}),
};

function getTextStyle(element: Element): TextStyle {
	return getStyleGroup(element, TEXT_STYLE);
}

// A box's aspect ratio, margins, padding and borders, in cells.
function applyBoxEdges(style: Style, element: Element): void {
	const ratio = CSSValues.parseAspectRatio(
		getComputedValue(element, "aspect-ratio"),
	);
	// The ratio is of CSS pixels, and layout's is of cells.
	const cell = getCellSize(element);
	style.aspectRatio = ratio !== undefined && Number.isFinite(ratio) && ratio > 0
		? (ratio * cell.height) / cell.width
		: NaN;

	// A blockified inline, a flex item or a positioned span, keeps its
	// padding, margin and border like any block (css-display-3 §2.7).
	const padding = getCellPadding(element);
	style.paddingRemainder = getPaddingRemainder(element);
	const borders = getCellBorderWidths(element);
	const margins = getCellMargins(element);
	for (let index = 0; index < EDGES.length; index++) {
		const edge = EDGES[index];
		const property = `margin-${edge}`;
		style.margin[edge] = toValue(
			margins[edge] ??
			(getComputedValue(element, property) === "auto" ? "auto" : undefined),
		);
		style.padding[edge] = toValue(padding[edge]);
		style.border[edge] = borders[edge] > 0 ? borders[edge] : 0;
	}
}

// The solver's display type for an element's node, and the container
// properties its display brings.
function applyDisplayType(
	style: Style,
	element: Element,
	display: Display,
	position: Position,
): void {
	const outOfFlow = position === "absolute" || position === "fixed";
	const floated = getFloatType(element) !== "none";
	// An absolutely positioned or floated part of a table is a block (css2
	// §9.7). It leaves the table, and lays out as any such box does.
	if ((outOfFlow || floated) && BLOCKIFIED_TABLE_PARTS.has(display)) {
		style.displayType = "block";
	} else if (
		display === "none" ||
		display === "table-column" ||
		display === "table-column-group"
	) {
		// Columns carry style, not a box of their own.
		style.displayType = "none";
		if (display !== "none") {
			style.tableColumn = true;
			const span = (element as {span?: number}).span ?? 1;
			style.colSpan = Math.max(1, Math.floor(span) || 1);
		}
	} else if (display === "grid" || display === "inline-grid") {
		style.displayType = "grid";
		applyGridContainer(style, element);
	} else if (display === "flex" || display === "inline-flex") {
		style.displayType = "flex";
		applyFlexContainer(style, element);
	} else if (display === "table" || display === "inline-table") {
		applyTableContainer(style, element);
		// An inline-table's own node is its run's. The table is its context
		// root.
		if (display === "inline-table" && !floated) {
			style.displayType = "block";
		}
	} else if (
		display === "table-header-group" ||
		display === "table-footer-group" ||
		display === "table-row-group" ||
		display === "table-caption" ||
		display === "table-row"
	) {
		style.displayType = display;
		style.captionBelow =
			display === "table-caption" &&
			getComputedValue(element, "caption-side") === "bottom";
	} else if (display === "table-cell") {
		style.displayType = "table-cell";
		style.alignContent = getCellAlignment(getTextStyle(element).verticalAlign);
		// The reflected properties carry HTML's ranges. rowspan 0 ("to the end
		// of the row group") is not implemented. Such a cell covers one row.
		const cell = element as {colSpan?: number; rowSpan?: number};
		style.colSpan = Math.max(1, Math.floor(cell.colSpan ?? 1) || 1);
		style.rowSpan = Math.max(1, Math.floor(cell.rowSpan ?? 1) || 1);
	} else {
		style.displayType = "block";
	}
}

function getItemValue(
	element: Element,
	inItem: boolean,
	property: string,
	initial: string,
): string {
	return inItem ? getComputedValue(element, property) : initial;
}

// Fills a fresh record, so a property the element no longer declares
// falls back to its initial value rather than to the last restyle's.
function styleLayoutNodeProperties(
	element: Element,
	style: Style,
	positionedElements?: Set<Element>,
): void {
	const document = getOwnerDocument(element);
	const window = document && getDefaultView(document);
	if (!window) {
		throw new Error("Element must have an ownerDocument with defaultView");
	}

	const display = getLayoutDisplay(element);
	const overflowX = getUsedOverflow(element, "x");
	const overflowY = getUsedOverflow(element, "y");
	style.clipsOverflow = overflowX !== "visible" || overflowY !== "visible";
	style.scrollContainer =
		isScrollingOverflow(overflowX) || isScrollingOverflow(overflowY);
	// A blockified inline's width applies like any block's.
	const parentIsFlex = hasItemParent(element);
	const inlineBox = display === "inline" && !isBlockified(element);
	// An inline box has no size, ratio, margin, padding or border of its
	// own: the record's initial values stand, and the edges are zero.
	if (inlineBox) {
		for (const edge of EDGES) {
			style.margin[edge] = toValue(0);
			style.padding[edge] = toValue(0);
		}
	} else if (isAtomicInline(display) && !isBlockified(element)) {
		applyMinMax(style, element);
	} else {
		const widthValue = getComputedValue(element, "width");
		const width = toCellLength(
			CSSValues.parseUnitValue(widthValue),
			false,
			element,
		);
		style.width = toValue(
			typeof width === "number"
				? width + getContentBoxEdges(element, false)
				: (width ?? "auto"),
		);
		style.widthSizing = getWidthSizingConstant(widthValue);

		const height = getUsedBlockSize(element, "height");
		style.height = toValue(
			typeof height === "number"
				? height + getContentBoxEdges(element, true)
				: (height ?? "auto"),
		);

		applyMinMax(style, element);
	}

	if (!inlineBox) {
		applyBoxEdges(style, element);
		applyLegacyAlignment(style, element, display, parentIsFlex);
	}

	const masked = getMaskedEdges(element);
	for (const edge of masked) {
		style.padding[edge] = toValue(0);
		style.border[edge] = 0;
		if (edge === "top" || edge === "bottom") {
			style.paddingRemainder = 0;
		}
	}
	if (masked.length > 0) {
		const box = getBoxModel(element);
		style.measuredEdgesRow =
			(box.paddingLeft || 0) +
			(box.paddingRight || 0) +
			(box.borderLeftWidth || 0) +
			(box.borderRightWidth || 0);
		style.measuredEdgesColumn =
			(box.paddingTop || 0) +
			(box.paddingBottom || 0) +
			(box.borderTopWidth || 0) +
			(box.borderBottomWidth || 0);
	}

	// Item properties are consulted only inside a flex or grid container,
	// which is what CSS says of them. Outside one they are read as their
	// initial values without asking the cascade, which is most elements.
	const grow = CSSValues.parseCSSNumber(
		getItemValue(element, parentIsFlex, "flex-grow", "0"),
	);
	style.flexGrow = grow !== null && grow >= 0 ? grow : NaN;
	style.order =
		CSSValues.parseCSSInteger(
			getItemValue(element, parentIsFlex, "order", "0"),
		) ?? 0;
	const shrink = CSSValues.parseCSSNumber(
		getItemValue(element, parentIsFlex, "flex-shrink", "1"),
	);
	style.flexShrink = shrink !== null && shrink >= 0 ? shrink : NaN;

	// A basis runs along the container's main axis.
	const flexBasisText = getItemValue(
		element,
		parentIsFlex,
		"flex-basis",
		"auto",
	);
	const flexBasis = toCellLength(
		CSSValues.parseUnitValue(flexBasisText),
		parentIsFlex &&
		getComputedValue(getBoxParentElement(element)!, "flex-direction")
			.startsWith("column"),
		element,
	);
	style.basisSizing = flexBasisText === "content"
		? "max-content"
		: getWidthSizingConstant(flexBasisText);
	style.flexBasis = toValue(
		flexBasis ?? (flexBasisText === "auto" ? "auto" : undefined),
	);

	style.alignSelf = getAlignmentConstant(
		toFlexAlignment(
			getItemValue(element, parentIsFlex, "align-self", "auto"),
			parentIsFlex &&
				getComputedValue(getBoxParentElement(element)!, "flex-wrap") ===
				"wrap-reverse",
		),
		"auto",
	);
	style.justifySelf = getAlignmentConstant(
		getItemValue(element, parentIsFlex, "justify-self", "auto"),
		"auto",
	);
	if (isReplacedBox(element) && !inlineBox) {
		sizeReplacedBox(element, style, display);
	}

	for (let index = 0; index < GRID_PLACEMENTS.length; index++) {
		const [key, property] = GRID_PLACEMENTS[index];
		const placement = CSSValues.parseGridPlacement(
			getItemValue(element, parentIsFlex, property, "auto"),
		);
		if (placement) {
			style[key] = placement;
		}
	}

	// The gap shorthand is expanded in the cascade. The longhands are
	// enough, and only a flex or grid container has a gap.
	if (hasItemChildren(display)) {
		const rowGap = toCellLength(
			CSSValues.parseUnitValue(getComputedValue(element, "row-gap")),
			true,
			element,
		);
		// Whole rows, as a vertical margin is, so equal gaps draw equal.
		if (typeof rowGap === "number") {
			style.gap.row = Math.max(0, toWholeCells(rowGap));
		}

		const columnGap = toCellLength(
			CSSValues.parseUnitValue(getComputedValue(element, "column-gap")),
			false,
			element,
		);
		if (typeof columnGap === "number") {
			style.gap.column = Math.max(0, columnGap);
		}
	}

	const position = getPosition(element);
	applyDisplayType(style, element, display, position);

	// Only block and list-item join the formatting context around them
	// (css2 §8.3.1, §9.4.1). BODY is the box the document scroll measures the
	// document by, so margins stop there rather than escaping into the
	// viewport. Layout and paint containment give a box its own context
	// (css-contain-2 §3.2).
	style.floatType = getFloatType(element);
	style.clearType = style.floatType !== "none" || !isInlineLevel(element)
		? getClearType(element)
		: "none";
	style.blockFormattingContext =
		style.floatType !== "none" ||
		isDocumentElement(element) ||
		getHTMLLocalName(element) === "body" ||
		(display !== "block" && display !== "list-item") ||
		getComputedValue(element, "overflow") !== "visible" ||
		isOutOfFlow(element) ||
		hasLayoutOrPaintContainment(element) ||
		parentIsFlex;

	style.containsPositioned = establishesFixedContainingBlock(element);
	style.translate = getTranslation(element);
	// How the stacking-context painter finds positioned and isolated boxes
	// without an O(document) sweep per frame.
	if (positionedElements) {
		if (position !== "static" || isIsolated(element)) {
			positionedElements.add(element);
		} else {
			positionedElements.delete(element);
		}
	}
	if (position === "absolute") {
		style.positionType = "absolute";
		applyInsets(style, element, INSET_EDGES, true);
	} else if (position === "relative") {
		style.positionType = "relative";
		// Only the start-edge offsets apply. right/bottom alone do not move it.
		applyInsets(style, element, INSET_EDGES.slice(0, 2), false);
	} else if (position === "fixed") {
		// The viewport contains it, and the document scroll is what keeps it
		// still.
		style.positionType = "fixed";
		applyInsets(style, element, INSET_EDGES, false);
	} else if (position === "sticky") {
		style.positionType = "sticky";
		applyInsets(style, element, INSET_EDGES, false);
	} else {
		style.positionType = "static";
	}
}

// Only an out-of-flow box is asked where it would have been, so only it
// carries the static-position function.
function styleNode(
	layout: Layout,
	element: Element,
	layoutNode: LayoutNode,
): void {
	const wasHidden = layoutNode.style.displayType === "none";
	styleLayoutNode(element, layoutNode, layout.positionedElements, layout.pass);
	if (layoutNode.style.positionType === "sticky") {
		(layout.stickyElements ??= new Set()).add(element);
	}
	if (getBoxModel(element).overlapMargins) {
		layout.overlapElements.set(element, null);
	} else {
		layout.overlapElements.delete(element);
	}
	const context = layout.boxes.get(element)?.independentFormattingContext;
	if (context) {
		styleContextRoot(element, context);
	}
	// Turning on display:none makes the whole subtree box-less, and every
	// path that restyles a box passes through here.
	if (!wasHidden && layoutNode.style.displayType === "none") {
		dropHiddenContent(layout, element);
	}
	if (isOutOfFlow(element)) {
		// The parent closes up where the box was in flow.
		if (!layoutNode.staticPosition) {
			layoutNode.parent?.invalidate();
		}
		layoutNode.staticPosition = (containingBlock, width, height) =>
			getStaticPosition(layout, element, containingBlock, width, height);
		layoutNode.containingArea = (node) =>
			getInlineContainingArea(layout, element, node);
	} else if (layoutNode.staticPosition) {
		layoutNode.staticPosition = null;
		layoutNode.containingArea = null;
	}
}

// `node` is a DOM node's principal box. `anonymous` is one contiguous
// run of inline-level flow children of a block container (CSS2
// §9.2.1.1), belonging to no DOM node at all. `table` is the anonymous
// table around table parts a container that is no table holds (CSS2
// §17.2.1).
type BoxKind = "node" | "anonymous" | "table";

// A box either is LAID OUT (it has a layout node the solver sized) or
// is a run MEMBER whose geometry lives in the break result of the run
// around it. `getOwnLayoutNode` tells them apart. Identity outlives derivation:
// a principal box is its node's, an anonymous box is its ordinal among
// its container's runs, and a rebuild syncs against the boxes it
// replaces. That is what lets layout nodes and fragments be keyed by
// box.
// What a principal box lays out of its own: nothing, as only an anonymous
// box holds members, which are a list of its own once a run takes it.
const NO_MEMBERS: Node[] = Object.freeze([]) as unknown as Node[];

export class Box {
	declare readonly kind: BoxKind;

	// Null for an anonymous box.
	declare readonly node: Node | null;
	declare parent: Box | null;

	// The nodes an anonymous box lays out. Owned, never re-derived by a
	// walk. A walk would have to decide where the run ends, which the
	// derivation already decided, from a node that may since have left the
	// tree.
	declare members: Node[];

	// Null until a derivation has run, which is not the same as none.
	declare children: Box[] | null;
	declare heads: Heads | null;
	// The anonymous table each of a container's children falls in, for
	// those that fall in one. The children stay in the container's list,
	// in order, and their layout nodes hang from the table's.
	declare tables: Map<Box, Box> | null;

	// An inline broken around a block-level box lays out none of its own
	// content. The fragments and the block between them are the container's
	// boxes (css2 §9.2.1.1). Written by the container's enumeration.
	declare broken: boolean;

	// Holds fragments a broken inline handed over, so children no longer
	// correspond to the child nodes it was written with.
	declare holdsFragments: boolean;
	// The booleans above defineFlags holds, as bits.
	declare flags: number;

	// An anonymous box's own layout node. A principal box's lives in
	// nodeMap. Use getOwnLayoutNode rather than either store.
	declare layoutNode: LayoutNode | null;

	// The element an anonymous box's layout node took its style from. Null
	// while a text node heads the run.
	declare styledFrom: Element | null;

	// The root an atomic inline's own children lay out under. The run
	// measures the box as one opaque unit, so only the box's own measurement
	// can lay them out, relative to its content edge.
	declare independentFormattingContext: LayoutNode | null;

	// The lines of the last PLACING measurement. A probe at another width
	// never becomes what the painter sees.
	declare fragments: Lines | null;

	constructor(kind: BoxKind, node: Node | null, parent: Box | null = null) {
		this.kind = kind;
		this.node = node;
		this.parent = parent;
		this.children = null;
		this.heads = null;
	}

	// The node that opens the box, and so where its styles, if any, come
	// from.
	get head(): Node {
		return this.node ?? this.members[0];
	}

	get container(): Element {
		return this.parent!.node as Element;
	}
}

// Few boxes of an element or text hold these, so the rest read them here.
defineDefaults(Box, {
	members: NO_MEMBERS,
	tables: null,
	flags: 0,
	layoutNode: null,
	styledFrom: null,
	independentFormattingContext: null,
	fragments: null,
});

defineFlags(Box.prototype, ["broken", "holdsFragments"]);

function isSameNodeList(before: Node[], now: Node[]): boolean {
	if (before.length !== now.length) {
		return false;
	}
	for (let index = 0; index < now.length; index++) {
		if (before[index] !== now[index]) {
			return false;
		}
	}
	return true;
}

// The one builder of boxes. Nothing else creates one. Inline content
// lays out in anonymous boxes, one per contiguous run of inline-level
// flow children (CSS2 §9.2.1.1), each a measuring leaf. `heads` maps
// every flow child to the box it falls under, so membership is a lookup
// rather than a walk back through siblings. Box-less elements
// (display:none, out of flow) take no run position and map to the box
// open around them, so nested content still resolves. Redone when a
// mutation drops the container from derivedContainers. The boxes
// themselves are synced, not remade.
function getContainerBox(layout: Layout, container: Element): Box {
	const box = getPrincipalBox(layout, container);
	if (box.children && layout.derivedContainers.has(container)) {
		return box;
	}

	const heads: Array<Node | Box> = [];
	const children: Box[] = [];
	// Matched by ordinal. Only a change to the NUMBER of runs creates or
	// drops a box.
	const previous: Box[] = [];
	const oldChildren = box.children ?? [];
	for (let index = 0; index < oldChildren.length; index++) {
		const child = oldChildren[index];
		if (child.kind === "anonymous") {
			previous.push(child);
		}
	}
	let runCount = 0;
	// The membership each reused box had before this rebuild.
	const opened = new Map<Box, Node[]>();
	let run: Box | null = null;
	box.holdsFragments = false;
	const splitsText = hasItemChildren(getLayoutDisplay(container));
	const flow = flowChildren(layout, container);
	for (let index = 0; index < flow.length; index++) {
		const child = flow[index];
		if (getNodeType(child) === child.ELEMENT_NODE) {
			const element = child as Element;
			if (getLayoutDisplay(element) === "none" || isOutOfFlow(element)) {
				// Named here so the one path that builds a box reaches them.
				// Neither joins the run around it.
				const own = getPrincipalBox(layout, child, box);
				// Text on either side of one in a flex or grid container is two
				// items.
				if (splitsText && getLayoutDisplay(element) !== "none") {
					run = null;
				}
				heads.push(child, run ?? own);
				children.push(own);
				continue;
			}
			// A float is a box of its own that the run around it flows past,
			// so the run goes on after it.
			if (getFloatType(element) !== "none") {
				const own = getPrincipalBox(layout, child, box);
				heads.push(child, own);
				children.push(own);
				continue;
			}
			// Blockification is included in this check. A flex or grid item is
			// a box of its own, and the run ends at it like any block-level
			// box.
			if (!isInlineLevel(element)) {
				const own = getPrincipalBox(layout, child, box);
				heads.push(child, own);
				children.push(own);
				run = null;
				continue;
			}
		} else if (getNodeType(child) !== child.TEXT_NODE) {
			continue;
		} else if (isSuppressedWhitespace(child as Text)) {
			continue;
		}
		if (run === null) {
			run = previous[runCount] ?? new Box("anonymous", null, box);
			opened.set(run, run.members);
			run.members = [];
			runCount++;
			children.push(run);
		}
		run.members.push(child);
		heads.push(child, run);
	}

	// A box whose membership changed measures differently at the same
	// width, and nothing about the space it is offered says so. So may one
	// whose members left and came back.
	for (const [reused, before] of opened) {
		const now = reused.members;
		if (
			!isSameNodeList(before, now) || now.some((node) => isNew(layout, node))
		) {
			reused.layoutNode?.invalidate();
		}
	}

	// Runs the container no longer has.
	for (let i = runCount; i < previous.length; i++) {
		dropAnonymousBox(layout, previous[i]);
	}
	const tables = wrapStrayTableParts(container, box, children);
	if (tables !== box.tables) {
		box.tables = tables;
	}

	// The walk flattens a dissolved element and never names it, so a box
	// it held under an earlier display would outlive the change. A display:
	// contents flip left the old box in place, holding rows nothing removed.
	dropSteppedOver(layout, container);

	for (let index = 0; index < children.length; index++) {
		const child = children[index];
		if (child.kind === "anonymous") {
			child.members = fitToLength(child.members);
		}
	}
	box.children = fitToLength(children);
	box.heads = packHeads(heads);
	layout.derivedContainers.add(container);
	return box;
}

// Which box each flow child of a container falls under. Most containers
// hold a few children, kept as node and box in turn, which costs a
// fraction of a map. A container with more keeps a map, so a lookup
// stays one step.
type Heads = Array<Node | Box> | Map<Node, Box>;

const LISTED_HEADS = 8;

function packHeads(pairs: Array<Node | Box>): Heads {
	if (pairs.length <= LISTED_HEADS * 2) {
		return fitToLength(pairs);
	}
	const heads = new Map<Node, Box>();
	for (let i = 0; i < pairs.length; i += 2) {
		heads.set(pairs[i] as Node, pairs[i + 1] as Box);
	}
	return heads;
}

function getHead(heads: Heads, node: Node): Box | undefined {
	if (!Array.isArray(heads)) {
		return heads.get(node);
	}
	for (let i = 0; i < heads.length; i += 2) {
		if (heads[i] === node) {
			return heads[i + 1] as Box;
		}
	}
	return undefined;
}

// A list grown by push keeps room for many more entries than most of
// what layout keeps ever holds, so a list that is kept is copied to its
// length.
function fitToLength<T>(list: T[]): T[] {
	return list.slice();
}

// Consecutive table parts in a container that is no table, row group
// or row share one anonymous table, with the white space and the boxless
// elements between them (CSS2 §17.2.1, rule 3). The table's own layout
// wraps a cell or stray content in the anonymous row and cell around it.
// Matched by ordinal, as runs are.
function wrapStrayTableParts(
	container: Element,
	box: Box,
	children: Box[],
): Map<Box, Box> | null {
	const previous = box.tables === null ? [] : [...new Set(box.tables.values())];
	const display = getLayoutDisplay(container);
	let tables: Map<Box, Box> | null = null;
	let count = 0;
	if (
		!hasItemChildren(display) &&
		!isTableInternal(display) &&
		display !== "table-column-group"
	) {
		let table: Box | null = null;
		let between: Box[] = [];
		for (let childIndex = 0; childIndex < children.length; childIndex++) {
			const child = children[childIndex];
			if (child.kind === "node" && isTablePart(child.node!)) {
				if (table === null) {
					table = previous[count] ?? new Box("table", null, box);
					count++;
				}
				tables ??= new Map();
				for (const each of [...between, child]) {
					tables.set(each, table);
				}
				between = [];
			} else if (table !== null && isPassedOver(container, child)) {
				between.push(child);
			} else {
				table = null;
				between = [];
			}
		}
	}
	for (let i = count; i < previous.length; i++) {
		dropTableBox(previous[i]);
	}
	return tables;
}

function isTablePart(node: Node): boolean {
	return getNodeType(node) === node.ELEMENT_NODE &&
		!isOutOfFlow(node) &&
		TABLE_PARTS.has(getUsedDisplay(node as Element));
}

function isTableInternal(display: Display): boolean {
	return display === "table" ||
		display === "inline-table" ||
		display === "table-row" ||
		display === "table-row-group" ||
		display === "table-header-group" ||
		display === "table-footer-group";
}

// What stays inside an anonymous table between two of its parts: white
// space, which renders nothing there, and elements that take no place.
function isPassedOver(container: Element, child: Box): boolean {
	if (child.kind === "anonymous") {
		return !isSpacePreserving(getTextStyle(container).whiteSpace) &&
			child.members.every((member) =>
				getNodeType(member) === member.TEXT_NODE &&
				COLLAPSIBLE_ONLY.test((member as Text).data),
			);
	}
	const node = child.node;
	return node !== null &&
		getNodeType(node) === node.ELEMENT_NODE &&
		(getLayoutDisplay(node as Element) === "none" || isOutOfFlow(node));
}

// The parts go back under the container, or another table, when it next
// places them.
function dropTableBox(box: Box): void {
	const wrapper = box.layoutNode;
	if (wrapper !== null) {
		wrapper.parent?.removeChild(wrapper);
		box.layoutNode = null;
	}
}

function getPrincipalBox(
	layout: Layout,
	node: Node,
	parent: Box | null = null,
): Box {
	let box = layout.boxes.get(node);
	if (!box) {
		box = new Box("node", node);
		layout.boxes.set(node, box);
	}
	if (parent) {
		box.parent = parent;
	}
	return box;
}

function getContainerLayoutNode(
	layout: Layout,
	container: Element,
): LayoutNode | undefined {
	return (
		layout.boxes.get(container)?.independentFormattingContext ??
		layout.nodeMap.get(container)
	);
}

// The children are severed first. They belong to other DOM nodes, which
// keep pointing at them.
function dropLayoutNode(layout: Layout, node: Node): void {
	const layoutNode = layout.nodeMap.get(node);
	if (!layoutNode) {
		return;
	}
	layoutNode.parent?.removeChild(layoutNode);
	while (layoutNode.children.length > 0) {
		const child = layoutNode.children[0];
		layoutNode.removeChild(child);
		// Its containing block may get another node, to hang from.
		if (child.owner !== null && isOutOfFlow(child.owner as Node)) {
			(layout.hungEarly ??= []).push(child.owner as Element);
		}
	}
	stopMeasuring(layoutNode);
	untrackNode(layout, node);
}

// Whether the node is still the kind of box the element generates: lines of
// its own, a replaced box, a math root, boxes of its own, or hidden. Measuring
// again fixes none of them. An image that loads after showing its alt text
// becomes replaced, and one whose alt text goes does too.
function isBoxKindMatch(element: Element, layoutNode: LayoutNode): boolean {
	const hidden = getLayoutDisplay(element) === "none";
	const subject = layoutNode.measureSubject as MeasureSubject | null;
	let kind: MeasureSubject["kind"] | null = null;
	if (!hidden && isReplacedBox(element)) {
		kind = "replaced";
	} else if (!hidden && isMathRoot(element)) {
		kind = "math";
	} else if (!hidden && isMeasuredAsRun(element)) {
		kind = "run";
	}
	return (
		kind === (subject?.kind ?? null) &&
		hidden === (layoutNode.style.displayType === "none")
	);
}

function dropAnonymousBox(layout: Layout, box: Box): void {
	const layoutNode = box.layoutNode;
	box.layoutNode = null;
	box.fragments = null;
	if (!layoutNode) {
		return;
	}
	layoutNode.parent?.removeChild(layoutNode);
	stopMeasuring(layoutNode);
	layout.anonymousBoxes.delete(layoutNode);
	layoutNode.owner = null;
	releaseCache(layoutNode);
}

function getBox(layout: Layout, node: Node): Box | null {
	const entry = getBoxEntry(layout, node);
	return entry?.kind === "anonymous" ? entry : null;
}

function getBoxEntry(layout: Layout, node: Node): Box | null {
	if (!flatIsConnected(node)) {
		return null;
	}

	if (getNodeType(node) === node.ELEMENT_NODE) {
		const element = node as Element;
		// USED display. An out-of-flow element heads no run and joins none.
		// When run invalidation gave it a bare layout node, later rebuilds
		// skipped its full build and its pseudo-only content vanished on a
		// class flip.
		if (!isInlineLevel(element)) {
			return null;
		}
	} else if (getNodeType(node) !== node.TEXT_NODE) {
		return null;
	}

	const container = getRunContainer(layout, node);
	if (!container) {
		return getPrincipalBox(layout, node);
	}
	const heads = getContainerBox(layout, container).heads!;
	// Up to whichever ancestor the container counts among its flow
	// children.
	for (let current: Node = node; current !== container;) {
		const entry = getHead(heads, current);
		if (entry) {
			return entry;
		}
		const parent = getBoxParentElement(current);
		if (!parent) {
			return getPrincipalBox(layout, current);
		}
		current = parent;
	}
	return getPrincipalBox(layout, node);
}

function getOwnLayoutNode(layout: Layout, box: Box): LayoutNode | null {
	if (box.kind !== "node") {
		return box.layoutNode;
	}
	return box.node === null ? null : (layout.nodeMap.get(box.node) ?? null);
}

// `entry` is the node's box entry, for a caller that has looked it up.
function runLayoutNode(
	layout: Layout,
	node: Node,
	entry: Box | null = getBoxEntry(layout, node),
): LayoutNode | undefined {
	if (entry?.kind === "anonymous") {
		return entry.head === node ? (entry.layoutNode ?? undefined) : undefined;
	}
	return layout.nodeMap.get(node);
}

function runBreakResult(
	layout: Layout,
	node: Node,
	entry: Box | null = getBoxEntry(layout, node),
): Lines | undefined {
	if (entry?.kind === "anonymous") {
		return entry.head === node ? (entry.fragments ?? undefined) : undefined;
	}
	return layout.boxes.get(node)?.fragments ?? undefined;
}

// Bring a container's layout children into line with its box list.
// Positions are counted, not searched. A box sits after every earlier
// box of the container that reached the layout tree.
function syncContainerRuns(layout: Layout, container: Element): void {
	layout.dirtyRunContainers.delete(container);
	if (
		getLayoutDisplay(container) === "none" ||
		isHiddenByAncestor(layout, container)
	) {
		// The only pass that ever visits a hidden container.
		dropHiddenContent(layout, container);
		return;
	}
	// A broken inline's fragments are the CONTAINER's boxes (CSS2
	// §9.2.1.1). Taking them here would steal them from the container that
	// places them.
	if (isSplitAroundBlock(container)) {
		return;
	}

	const containerFlex = getContainerLayoutNode(layout, container);
	if (!containerFlex || containerFlex.measure) {
		// One box holds all of it, except an out-of-flow box, which no box
		// list names and no run walk finds. This is the derivation that reaches
		// it.
		if (containerFlex || getBox(layout, container)) {
			dropRunContent(layout, container);
		}
		return;
	}

	const containerBox = getContainerBox(layout, container);
	const children = containerBox.children!;
	let index = 0;
	let table: Box | null = null;
	let partIndex = 0;
	for (let entryIndex = 0; entryIndex < children.length; entryIndex++) {
		const entry = children[entryIndex];
		const wrapping = containerBox.tables?.get(entry) ?? null;
		if (wrapping !== table) {
			if (table !== null) {
				dropUnplacedParts(table.layoutNode!, partIndex);
			}
			table = wrapping;
			partIndex = 0;
			if (table !== null) {
				placeTableBox(containerFlex, table, index);
				index++;
			}
		}
		if (table !== null) {
			const wrapper = table.layoutNode!;
			if (entry.kind === "anonymous") {
				dropAnonymousBox(layout, entry);
				continue;
			}
			const node = entry.node!;
			const kept = layout.nodeMap.get(node);
			if (kept?.parent !== wrapper || isTouched(layout, node)) {
				addNode(layout, node, wrapper, null);
			}
			const layoutNode = layout.nodeMap.get(node);
			if (!isOutOfFlow(node) && layoutNode?.parent === wrapper) {
				if (wrapper.children[partIndex] !== layoutNode) {
					wrapper.removeChild(layoutNode);
					insertChild(wrapper, layoutNode, partIndex);
				}
				partIndex++;
			}
			continue;
		}
		if (entry.kind === "anonymous") {
			let layoutNode = entry.layoutNode;
			// A flex or grid item measured as a run is that item's box. In a
			// block, a run is an anonymous box, which takes nothing from the
			// element it starts with.
			const styledFrom =
				getNodeType(entry.head) === entry.head.ELEMENT_NODE &&
				hasItemChildren(getLayoutDisplay(container))
					? (entry.head as Element)
					: null;
			// A run that changes hands starts fresh rather than keeping the
			// last head's margins and flex factors.
			if (layoutNode && entry.styledFrom !== styledFrom) {
				dropAnonymousBox(layout, entry);
				layoutNode = null;
			}
			if (!layoutNode) {
				layoutNode = new LayoutNode(layout.cachePool);
				entry.layoutNode = layoutNode;
				if (styledFrom !== entry.styledFrom) {
					entry.styledFrom = styledFrom;
				}
				if (styledFrom) {
					styleLayoutNode(styledFrom, layoutNode, layout.positionedElements);
				}
				setMeasure(layoutNode, {layout, kind: "run", box: entry});
				layout.anonymousBoxes.set(layoutNode, entry);
				layoutNode.owner = entry.head;
			} else if (layoutNode.owner !== entry.head) {
				layoutNode.owner = entry.head;
			}
			if (containerFlex.children[index] !== layoutNode) {
				layoutNode.parent?.removeChild(layoutNode);
				insertChild(containerFlex, layoutNode, index);
			}
			index++;
			syncRunMembers(layout, entry);
			// A float an inline box holds is the container's box, after the
			// run it came from.
			const floats = getNestedFloats(entry);
			for (let at = 0; at < floats.length; at++) {
				addNode(layout, floats[at], containerFlex, null);
				const floatNode = layout.nodeMap.get(floats[at]);
				if (floatNode && floatNode.parent === containerFlex) {
					if (containerFlex.children[index] !== floatNode) {
						containerFlex.removeChild(floatNode);
						insertChild(containerFlex, floatNode, index);
					}
					index++;
				}
			}
			continue;
		}
		// A box a fresh build would have made differently is remade, and one
		// whose own box changed is re-derived onto its node. The rest keep
		// their nodes and only move into place.
		const node = entry.node!;
		const kept = layout.nodeMap.get(node);
		if (kept?.parent !== containerFlex || isTouched(layout, node)) {
			addNode(layout, node, containerFlex, null);
		}
		// An out-of-flow box hangs from its containing block, which the build
		// above hoisted it to, and takes no place among the boxes counted here.
		if (isOutOfFlow(node)) {
			continue;
		}
		const layoutNode = layout.nodeMap.get(node);
		if (layoutNode && layoutNode.parent === containerFlex) {
			// DOM siblings know nothing of the anonymous boxes between them, so
			// the position is decided here, with the whole list available.
			if (containerFlex.children[index] !== layoutNode) {
				containerFlex.removeChild(layoutNode);
				insertChild(containerFlex, layoutNode, index);
			}
			index++;
		}
	}

	if (table !== null) {
		dropUnplacedParts(table.layoutNode!, partIndex);
	}

	// Children the box list does not name, left past its end by the
	// reordering above. A node that moved under a display:none ancestor is
	// never re-placed, and a container that kept it would go on laying it
	// out.
	for (let i = containerFlex.children.length - 1; i >= index; i--) {
		const child = containerFlex.children[i];
		const node = child.owner as Node | undefined;
		if (node && isOutOfFlow(node)) {
			continue;
		}
		containerFlex.removeChild(child);
	}
}

function placeTableBox(
	containerFlex: LayoutNode,
	table: Box,
	index: number,
): void {
	let wrapper = table.layoutNode;
	if (!wrapper) {
		wrapper = new LayoutNode(containerFlex.pool);
		const style = createStyle();
		style.displayType = "table";
		wrapper.style = style;
		table.layoutNode = wrapper;
	}
	if (containerFlex.children[index] !== wrapper) {
		wrapper.parent?.removeChild(wrapper);
		insertChild(containerFlex, wrapper, index);
	}
}

function dropUnplacedParts(wrapper: LayoutNode, count: number): void {
	for (let i = wrapper.children.length - 1; i >= count; i--) {
		const child = wrapper.children[i];
		const node = child.owner as Node | undefined;
		if (node && isOutOfFlow(node)) {
			continue;
		}
		wrapper.removeChild(child);
	}
}

const NO_FLOATS: Element[] = Object.freeze([]) as unknown as Element[];

// The floats inside a run's inline boxes, in order. One inside an atomic
// inline belongs to that box's own formatting context.
function getNestedFloats(run: Box): Element[] {
	let found: Element[] | null = null;
	const visit = (element: Element): void => {
		for (const child of flowContent(element)) {
			if (getNodeType(child) !== child.ELEMENT_NODE) {
				continue;
			}
			const childElement = child as Element;
			if (isOutOfFlow(childElement)) {
				continue;
			}
			if (getFloatType(childElement) !== "none") {
				(found ??= []).push(childElement);
				continue;
			}
			if (getLayoutDisplay(childElement) === "inline") {
				visit(childElement);
			}
		}
	};
	for (const member of run.members) {
		if (
			getNodeType(member) === member.ELEMENT_NODE &&
			getLayoutDisplay(member as Element) === "inline" &&
			!isOutOfFlow(member)
		) {
			visit(member as Element);
		}
	}
	return found ?? NO_FLOATS;
}

// One run measures the members as a single unit, so no box under them
// is laid out. This is also the only path that finds an out-of-flow box
// written among them.
function syncRunMembers(layout: Layout, run: Box): void {
	for (const member of run.members) {
		if (getNodeType(member) !== member.ELEMENT_NODE) {
			continue;
		}
		const element = member as Element;
		if (isOutOfFlow(element)) {
			addNode(layout, element, null);
			continue;
		}
		// Whether it lays its content out under a root of its own follows
		// its display as it is now. A root it keeps is restyled with it.
		if (
			needsContextRoot(element) !==
			Boolean(getPrincipalBox(layout, element).independentFormattingContext)
		) {
			syncIndependentFormattingContext(layout, element);
		}
		// A member is measured by its run, and has no box of its own for a
		// node to describe. One left from an earlier shape answers for where
		// the element was.
		dropLayoutNode(layout, element);
		dropRunContent(layout, element);
	}
}

function getRunContainer(layout: Layout, node: Node): Element | null {
	const parent = getBoxParentElement(node);
	if (!parent) {
		return null;
	}
	const startsOwnRun =
		getNodeType(node) === node.ELEMENT_NODE && !isInlineBox(node as Element);
	return getRunContainerFromParent(layout, parent, startsOwnRun);
}

// getRunContainer for a node whose box parent is known without the
// node. This is how a removed node, with no parent left to climb from,
// is handled.
function getRunContainerFromParent(
	layout: Layout,
	box: Element,
	startsOwnRun: boolean,
): Element | null {
	for (
		let current: Element | null = box;
		current;
		current = getBoxParentElement(current)
	) {
		// A float holds its content as a block does, whatever its display.
		if (isOutOfFlow(current) || getFloatType(current) !== "none") {
			return current;
		}
		// An inline box is transparent. Its content belongs to the run around
		// it.
		if (isInlineBox(current)) {
			continue;
		}
		const display = getLayoutDisplay(current);
		if (isAtomicInline(display)) {
			// An atomic inline nested in one starts a run there rather than
			// joining the run its host is in.
			if (
				layout.boxes.get(current)?.independentFormattingContext || startsOwnRun
			) {
				return current;
			}
			continue;
		}
		return current;
	}
	return null;
}

function isReachableFrom(from: LayoutNode | null, target: LayoutNode): boolean {
	for (let node = from; node !== null; node = node.parent) {
		if (node === target) {
			return true;
		}
	}
	return false;
}

// `known` is the anonymous run box holding the node, or null when the
// node has a box of its own, from a caller that has the container's box
// list in hand. Undefined asks for it, which climbs to the container.
// `shownAncestors` is set by a parent adding its own children, having
// been shown itself.
function addNode(
	layout: Layout,
	node: Node,
	parentLayoutNode: LayoutNode | null = null,
	known?: Box | null,
	shownAncestors = false,
): void {
	// Fresh builds never descend past a display:none boundary, and rebuild
	// sweeps must not bring descendants back in under it.
	if (!shownAncestors && isHiddenByAncestor(layout, node)) {
		dropLayoutNode(layout, node);
		if (getNodeType(node) === node.ELEMENT_NODE) {
			dropHiddenContent(layout, node as Element);
		}
		return;
	}

	// A rebuild must not resurrect a stale box from an earlier display
	// value. A display:contents element's children re-add as the box
	// parent's own.
	if (getNodeType(node) === node.ELEMENT_NODE && isDisplayContents(node)) {
		dropLayoutNode(layout, node);
		// The container learns of the dissolved children only by enumerating.
		const container = getRunContainer(layout, node);
		if (container) {
			layout.derivedContainers.delete(container);
			layout.dirtyRunContainers.add(container);
		}
		return;
	}
	// An out-of-flow box hangs from its containing block, as a build from
	// nothing hangs it, whose ancestors are not yet joined to the root.
	if (isOutOfFlow(node)) {
		const containingBlock = getPosition(node as Element) === "fixed"
			? layout.initialBlock
			: getContainingBlockLayoutNode(layout, node as Element);
		if (containingBlock) {
			parentLayoutNode = containingBlock;
		}
	}

	// A measure-function node owns no layout children. Inserting under one
	// leaves a node the flex engine never lays out, with extent 0..0, which
	// paint culling reads as nothing to draw. An <input> alone inside an
	// inline-block painted nothing while the same input beside a letter of
	// text painted fine.
	if (parentLayoutNode?.measure) {
		const stale = layout.nodeMap.get(node);
		if (stale && stale.parent === parentLayoutNode) {
			parentLayoutNode.removeChild(stale);
			stopMeasuring(stale);
			untrackNode(layout, node);
		}
		return;
	}

	if (layout.nodeMap.has(node)) {
		const existingLayoutNode = layout.nodeMap.get(node)!;
		// A node left from when this content was block-level is dropped, so
		// the anonymous box is the only thing measuring it.
		if (
			isInlineLevel(node) &&
			(known !== undefined ? known : getBox(layout, node))
		) {
			dropLayoutNode(layout, node);
			if (getNodeType(node) === node.ELEMENT_NODE) {
				addElementNode(layout, node as Element, parentLayoutNode, known);
			} else {
				addTextNode(layout, node as Text, parentLayoutNode, known);
			}
			return;
		}
		// Reuse is only sound while the node is the same KIND of box. A run
		// member flipped out of flow keeps a run measure that skips out-of-flow
		// boxes, measures 0x0, and silently vanishes.
		if (existingLayoutNode && getNodeType(node) === node.ELEMENT_NODE) {
			const element = node as Element;
			if (!isBoxKindMatch(element, existingLayoutNode)) {
				dropLayoutNode(layout, node);
				addElementNode(layout, element, parentLayoutNode);
				return;
			}
			// Whatever moved the node may also have restyled it, unless this
			// pass already styled it.
			if (getStyling(existingLayoutNode)?.pass !== layout.pass) {
				styleNode(layout, element, existingLayoutNode);
			}
			// A kept box is re-derived exactly as if built from scratch.
			if (isMeasuredAsRun(element)) {
				syncIndependentFormattingContext(layout, element);
				dropRunContent(layout, element);
			}
		}
		if (existingLayoutNode && parentLayoutNode) {
			const currentParent = existingLayoutNode.parent;
			if (currentParent !== parentLayoutNode) {
				if (currentParent) {
					currentParent.removeChild(existingLayoutNode);
				}
				// Appended. The container's box list decides the order.
				insertChild(
					parentLayoutNode,
					existingLayoutNode,
					parentLayoutNode.children.length,
				);
				const container = getRunContainer(layout, node);
				if (container) {
					layout.dirtyRunContainers.add(container);
				}
			}
		}
		return;
	}

	if (getNodeType(node) === node.ELEMENT_NODE) {
		addElementNode(layout, node as Element, parentLayoutNode, known);
	} else if (getNodeType(node) === node.TEXT_NODE) {
		addTextNode(layout, node as Text, parentLayoutNode, known);
	}
}

function addElementNode(
	layout: Layout,
	element: Element,
	parentLayoutNode: LayoutNode | null = null,
	known?: Box | null,
): void {
	const display = getLayoutDisplay(element);
	const asRun = isMeasuredAsRun(element);

	if (asRun) {
		const box = known !== undefined ? known : getBox(layout, element);
		if (box) {
			invalidateBox(layout, box);
			layout.dirtyRunContainers.add(box.container);
			syncIndependentFormattingContext(layout, element);
			dropRunContent(layout, element);
			return;
		}
		// No anonymous box holds it (a flex container's blockified
		// children). Its own box lays it out below.
	}

	// Appended. The container's box list decides the order.
	const flexIndex = parentLayoutNode?.children.length ?? 0;

	let layoutNode = layout.nodeMap.get(element);
	if (!layoutNode) {
		layoutNode = new LayoutNode(layout.cachePool);
		trackNode(layout, element, layoutNode);
	}

	styleNode(layout, element, layoutNode);

	if (display === "none") {
		if (layoutNode && parentLayoutNode) {
			placeChild(parentLayoutNode, layoutNode, flexIndex);
		}
		return;
	} else if (isReplacedBox(element)) {
		layoutNode.measuresText = false;
		setMeasure(layoutNode, {layout, kind: "replaced", element});
		if (parentLayoutNode) {
			placeChild(parentLayoutNode, layoutNode, flexIndex);
		}
		return;
	} else if (isMathRoot(element)) {
		setMeasure(layoutNode, {layout, kind: "math", element});
		if (parentLayoutNode) {
			placeChild(parentLayoutNode, layoutNode, flexIndex);
		}
		return;
	} else if (asRun) {
		setMeasure(layoutNode, {
			layout,
			kind: "run",
			box: getPrincipalBox(layout, element),
		});

		if (layoutNode && parentLayoutNode) {
			placeChild(parentLayoutNode, layoutNode, flexIndex);
		}

		syncIndependentFormattingContext(layout, element);
		dropRunContent(layout, element);
		return;
	}

	// A independent formatting context left behind would go on claiming the
	// same children.
	dropIndependentFormattingContext(getPrincipalBox(layout, element));

	// Only DIRECT children. A broken inline's boxes reach the tree through
	// this container's own box reconciliation. The container's box list
	// says which run each child falls in, so no child climbs to find out.
	// An out-of-flow child heads no run whatever the list says of it.
	const heads = flatIsConnected(element)
		? getContainerBox(layout, element).heads
		: null;
	for (const child of flowContent(element)) {
		if (
			getNodeType(child) === child.ELEMENT_NODE ||
			getNodeType(child) === child.TEXT_NODE
		) {
			let known: Box | null | undefined;
			const entry = heads === null ? undefined : getHead(heads, child);
			if (entry !== undefined && !isOutOfFlow(child)) {
				known = entry.kind === "anonymous" ? entry : null;
			}
			addNode(layout, child, layoutNode, known, true);
		}
	}

	// Here rather than in performLayout's drain. A container built from
	// inside a measure is laid out the moment the measure returns, with no
	// drain in between.
	if (layout.dirtyRunContainers.has(element)) {
		syncContainerRuns(layout, element);
	}

	if (layoutNode && parentLayoutNode) {
		placeChild(parentLayoutNode, layoutNode, flexIndex);
		// The index counted DOM siblings, which know nothing of the anonymous
		// boxes between them. The container's box list decides the order.
		const container = getRunContainer(layout, element);
		if (container) {
			layout.dirtyRunContainers.add(container);
		}
	}
}

function addTextNode(
	layout: Layout,
	text: Text,
	parentLayoutNode: LayoutNode | null = null,
	known?: Box | null,
): void {
	if (!parentLayoutNode) {
		return;
	}

	if (isSuppressedWhitespace(text)) {
		return;
	}

	const box = known !== undefined ? known : getBox(layout, text);
	if (box) {
		invalidateBox(layout, box);
		layout.dirtyRunContainers.add(box.container);
		return;
	}

	let layoutNode = layout.nodeMap.get(text);
	if (!layoutNode) {
		layoutNode = new LayoutNode(layout.cachePool);
		trackNode(layout, text, layoutNode);
	}

	setMeasure(layoutNode, {
		layout,
		kind: "run",
		box: getPrincipalBox(layout, text),
	});

	insertChild(parentLayoutNode, layoutNode, parentLayoutNode.children.length);
}

// Sees THROUGH an inline wrapping block-level content (CSS2 §9.2.1.1).
// <p><span>a<div>b</div>c</span></p> gives the paragraph THREE boxes.
// The wrapper is yielded before its children because it heads the first
// fragment's run. <a href><div>card</div></a> is this shape. Without the
// split, everything from the block onward rendered as nothing.
function flowChildren(
	layout: Layout,
	container: Element,
	into: Node[] = [],
	root = container,
): Node[] {
	const content = flowContent(container);
	for (let index = 0; index < content.length; index++) {
		const child = content[index];
		into.push(child);
		if (getNodeType(child) !== child.ELEMENT_NODE) {
			continue;
		}
		// Written on the way past. Paint culling asks per element per frame,
		// and re-walking an inline's subtree there costs every off-screen row.
		const splits = isSplitAroundBlock(child as Element);
		getPrincipalBox(layout, child).broken = splits;
		if (splits) {
			getPrincipalBox(layout, root).holdsFragments = true;
			flowChildren(layout, child as Element, into, root);
		}
	}
	return into;
}

// The box each independent formatting context's root lays content out
// for, which places the root's rows on a line of its own frame.
const contextHosts = new WeakMap<LayoutNode, Element>();

// An inline-grid, inline-flex or inline-table always lays its own content
// out, because a line cannot contain one piecemeal. An inline-block does
// so only once it holds a block-level box. Never a plain inline: it is
// broken instead, and taking its content here would steal back the
// container's boxes. Only a run's measure lays the root out, so a box no
// run measures, as an out-of-flow one, lays its content out on its own
// node.
function needsContextRoot(element: Element): boolean {
	const display = getLayoutDisplay(element);
	return (
		establishesIndependentFormattingContext(element) &&
		isMeasuredAsRun(element) &&
		(display === "inline-grid" ||
			display === "inline-flex" ||
			display === "inline-table" ||
			hasBlockLevelBox(element))
	);
}

// An inline-block is measured as ONE unit by its run, and a run ends at
// a block-level box, so block content inside it is laid out by the box's
// own measurement. Only the run that placed the box knows its content
// edge.
function syncIndependentFormattingContext(
	layout: Layout,
	element: Element,
): void {
	const box = getPrincipalBox(layout, element);
	if (!needsContextRoot(element)) {
		if (box.independentFormattingContext) {
			dropIndependentFormattingContext(box);
			if (isMeasuredAsRun(element)) {
				dropRunContent(layout, element);
			}
			hangOutOfFlowDescendants(layout, element);
		}
		return;
	}

	let root = box.independentFormattingContext;
	const isNew = root === null;
	if (!root) {
		root = new LayoutNode(layout.cachePool);
		box.independentFormattingContext = root;
		contextHosts.set(root, element);
		// A change inside, a restyle no run records, leaves the box's
		// measure answering with the old size unless the box hears of it.
		root.onStale = () => {
			layout.staleHosts.add(element);
		};
	}
	// Kept through a change of display, from inline-block to inline-flex,
	// it lays its content out as the new one does.
	styleContextRoot(element, root);

	for (const child of flowContent(element)) {
		if (getNodeType(child) === child.ELEMENT_NODE) {
			// The box's children have it as their parent, as a container's
			// enumeration gives them: a blockified inline among them paints
			// its own lines from it.
			getPrincipalBox(layout, child, box);
			addNode(layout, child, root);
		} else if (getNodeType(child) === child.TEXT_NODE) {
			addNode(layout, child, root);
		}
	}
	if (isNew) {
		hangOutOfFlowDescendants(layout, element);
	}

	// The measure laying this root out may be running right now. Its boxes
	// have to be in it before that measure returns.
	if (layout.dirtyRunContainers.has(element)) {
		syncContainerRuns(layout, element);
	}
}

// The root IS the box's formatting context, so it gets the display and
// the grid or table container properties, from the element as it is now.
// The element's own node is the run's.
function styleContextRoot(element: Element, root: LayoutNode): void {
	const display = getLayoutDisplay(element);
	const style = createStyle();
	style.blockFormattingContext = true;
	style.displayType = "block";
	if (display === "inline-table") {
		applyTableContainer(style, element);
	} else if (display === "inline-grid" || display === "inline-flex") {
		// The root holds the box's content, so it lays its children out as
		// the box would: an inline-flex box's children are flex items, not
		// blocks stacked in turn.
		if (display === "inline-grid") {
			style.displayType = "grid";
			applyGridContainer(style, element);
		} else {
			style.displayType = "flex";
			applyFlexContainer(style, element);
		}
		const gaps: Array<[string, Gutter]> = [
			["row-gap", "row"],
			["column-gap", "column"],
		];
		for (const [property, gutter] of gaps) {
			const gap = toCellLength(
				CSSValues.parseUnitValue(getComputedValue(element, property)),
				gutter === "row",
				element,
			);
			// Whole rows, as the box's own node rounds its row gap.
			style.gap[gutter] = typeof gap !== "number"
				? 0
				: Math.max(0, gutter === "row" ? toWholeCells(gap) : gap);
		}
	}
	root.style = style;
	root.invalidate();
}

function dropIndependentFormattingContext(box: Box): void {
	const root = box.independentFormattingContext;
	if (!root) {
		return;
	}
	box.independentFormattingContext = null;
	// The children stay tracked in nodeMap, so only the root is dropped.
	while (root.children.length > 0) {
		root.removeChild(root.children[0]);
	}
}

// Layout never descends past a display:none boundary, so a node built
// while the subtree was visible goes on returning stale geometry from
// getRect until dropped.
function dropHiddenContent(layout: Layout, element: Element): void {
	dropContainerBoxes(layout, element);
	const box = layout.boxes.get(element);
	if (box) {
		dropIndependentFormattingContext(box);
	}
	for (const child of flatChildren(element)) {
		dropLayoutNode(layout, child);
		if (getNodeType(child) === child.ELEMENT_NODE) {
			dropHiddenContent(layout, child as Element);
		}
	}
}

// A box list left in place is what the next read uses.
function dropContainerBoxes(layout: Layout, element: Element): void {
	const box = layout.boxes.get(element);
	if (box?.children) {
		for (const child of box.children) {
			if (child.kind === "anonymous") {
				dropAnonymousBox(layout, child);
			}
		}
		for (const table of new Set(box.tables?.values())) {
			dropTableBox(table);
		}
		if (box.tables !== null) {
			box.tables = null;
		}
		box.children = null;
		box.heads = null;
	}
	layout.dirtyRunContainers.delete(element);
}

// A run measures everything inside it as one unit, so no box in there
// keeps a layout node. One left over is laid out a second time, in a
// box the tree no longer has. Boxes the run does not measure are left
// alone: out-of-flow boxes (hoisted instead) and atomic inlines with
// independent formatting contexts.
function dropRunContent(layout: Layout, element: Element): void {
	if (layout.boxes.get(element)?.independentFormattingContext) {
		return;
	}
	dropContainerBoxes(layout, element);
	const broken = isSplitAroundBlock(element);
	for (let node = flowNext(element, element, false); node !== null;) {
		if (getNodeType(node) === node.ELEMENT_NODE) {
			const child = node as Element;
			if (isOutOfFlow(child)) {
				addNode(layout, child, null);
				node = flowNext(node, element, true);
				continue;
			}
			// The container that holds the run places it, as it does a block
			// the inline is broken around.
			if (
				getFloatType(child) !== "none" ||
				(broken && !isInlineLevel(child) && !isDisplayContents(child))
			) {
				node = flowNext(node, element, true);
				continue;
			}
			if (layout.boxes.get(child)?.independentFormattingContext) {
				// It keeps what it lays out, and not the node it had as an item.
				dropLayoutNode(layout, node);
				node = flowNext(node, element, true);
				continue;
			}
			dropContainerBoxes(layout, child);
		}
		dropLayoutNode(layout, node);
		node = flowNext(node, element, false);
	}
}

// Retire the boxes of elements the enumeration saw THROUGH: dissolved
// ones, and inline boxes, which a block inside breaks. A dissolved one
// generates no box, and one left in place is laid out from a shape the
// container no longer has. The walk descends where the enumeration
// does, into every inline box, since one that held a block before this
// derivation may hold none now.
function dropSteppedOver(layout: Layout, parent: Element): void {
	const children = flatChildren(parent);
	for (let childIndex = 0; childIndex < children.length; childIndex++) {
		const child = children[childIndex];
		if (getNodeType(child) !== child.ELEMENT_NODE) {
			continue;
		}
		const element = child as Element;
		const dissolves = isDisplayContents(element);
		if (!dissolves && !isInlineBox(element)) {
			continue;
		}
		// addNode drops the box of a box-less element.
		if (dissolves && layout.nodeMap.has(element)) {
			addNode(layout, element, null);
		}
		dropSteppedOver(layout, element);
	}
}

// The element an out-of-flow box is placed in, or null when only the viewport
// contains it.
function getContainingElement(element: Element): Element | null {
	if (getComputedValue(element, "position") === "fixed") {
		return getFixedContainingBlock(element);
	}
	let block = flatParentElement(element);
	while (
		block !== null &&
		getPosition(block) === "static" &&
		!establishesFixedContainingBlock(block)
	) {
		block = flatParentElement(block);
	}
	return block;
}

// The hoist that makes absolute positioning containing-block-correct
// (the solver's absolute type only knows its parent) and frees an
// absolute box from a measure-function subtree. Paint order is
// unaffected. The stacking-context painter never uses flex order for
// positioned boxes.
function getContainingBlockLayoutNode(
	layout: Layout,
	element: Element,
): LayoutNode | null {
	let early = false;
	for (
		let ancestor = getContainingElement(element);
		ancestor;
		ancestor = getContainingElement(ancestor)
	) {
		const layoutNode = layout.nodeMap.get(ancestor);
		// A measure-function node cannot take flex children, so a
		// positioned inline-block cannot serve, and the hoist keeps
		// climbing. One blockified in place holds them in the root its
		// content lays out under.
		if (layoutNode && !layoutNode.measure) {
			return layoutNode;
		}
		const context = isBlockifiedInPlace(ancestor)
			? layout.boxes.get(ancestor)?.independentFormattingContext
			: null;
		if (context) {
			return context;
		}
		if (layoutNode === undefined && !early) {
			early = true;
			(layout.hungEarly ??= []).push(element);
		}
	}
	return layout.nodeMap.get(layout.rootElement) ?? null;
}

// Whether an ancestor shows none of what is in it: one with no box, or one
// that draws something else.
function isHiddenByAncestor(layout: Layout, node: Node): boolean {
	const memo = layout.inPass ? (layout.hiddenElements ??= new Map()) : null;
	const unknown: Element[] = [];
	let hidden = false;
	for (
		let ancestor = flatParentElement(node);
		ancestor;
		ancestor = flatParentElement(ancestor)
	) {
		const known = memo?.get(ancestor);
		if (known !== undefined) {
			hidden = known;
			break;
		}
		unknown.push(ancestor);
		if (getLayoutDisplay(ancestor) === "none" || isReplacedBox(ancestor)) {
			hidden = true;
			break;
		}
	}
	if (memo !== null) {
		for (const element of unknown) {
			memo.set(element, hidden);
		}
		if (hidden && getNodeType(node) === node.ELEMENT_NODE) {
			memo.set(node as Element, true);
		}
	}
	return hidden;
}

function getLayoutRoot(node: LayoutNode): LayoutNode {
	let root = node;
	while (root.parent !== null) {
		root = root.parent;
	}
	return root;
}

// Coordinates under an independent formatting context start at the box
// that owns it: the ancestor whose root the node was laid out under, not
// the nearest one. An out-of-flow descendant hangs from its containing block
// instead.
function getDocumentPosition(
	layout: Layout,
	layoutNode: LayoutNode,
): {x: number; y: number} {
	const position = getAbsolutePosition(layout, layoutNode);
	const origin = getContextOrigin(layout, getLayoutRoot(layoutNode));
	return origin === null
		? position
		: {x: position.x + origin.x, y: position.y + origin.y};
}

// Where the content of the box that owns a formatting context starts, or null
// for the document's own. Kept until something moves, since a page reads the
// rects of everything in a row one after another.
function getContextOrigin(
	layout: Layout,
	root: LayoutNode,
): {x: number; y: number} | null {
	const host = contextHosts.get(root);
	if (host === undefined) {
		return null;
	}
	const known = layout.inPass ? undefined : layout.contextOrigins?.get(root);
	if (known !== undefined) {
		return known;
	}
	const rect = layout.getRect(host);
	if (rect === null) {
		return null;
	}
	const box = getBoxModel(host);
	const origin = {
		x: rect.x + box.borderLeftWidth + box.paddingLeft,
		y: rect.y + box.borderTopWidth + box.paddingTop,
	};
	if (!layout.inPass) {
		(layout.contextOrigins ??= new Map()).set(root, origin);
	}
	return origin;
}

// A node already under this parent is MOVED. A build that reaches the
// same element twice would otherwise hold it twice and lay its box out
// twice.
function placeChild(
	parent: LayoutNode,
	child: LayoutNode,
	index: number,
): void {
	if (child.parent === parent) {
		if (getChildIndex(parent, child) === index) {
			return;
		}
		parent.removeChild(child);
	}
	insertChild(parent, child, index);
}

function trackNode(
	layout: Layout,
	domNode: Node,
	layoutNode: LayoutNode,
): void {
	layout.nodeMap.set(domNode, layoutNode);
	layoutNode.owner = domNode;
}

function untrackNode(layout: Layout, domNode: Node): void {
	const layoutNode = layout.nodeMap.get(domNode);
	if (layoutNode) {
		layoutNode.owner = null;
		forgetReads(layoutNode);
		releaseCache(layoutNode);
	}
	// The lines are the product of the layout node that is being removed,
	// and would describe a box that no longer exists.
	const box = layout.boxes.get(domNode);
	if (box?.fragments) {
		box.fragments = null;
	}
	layout.nodeMap.delete(domNode);
	if (getNodeType(domNode) === domNode.ELEMENT_NODE) {
		layout.positionedElements.delete(domNode as Element);
		layout.overlapElements.delete(domNode as Element);
	}
}

// The first flat-tree child that can start an inline run. A UA shadow
// tree's <style> would otherwise end leaf collection at position zero.
function flatFirstRenderableChild(element: Element): Node | null {
	for (const child of flowContent(element)) {
		if (
			getNodeType(child) === child.ELEMENT_NODE &&
			(getLayoutDisplay(child as Element) === "none" || isOutOfFlow(child))
		) {
			continue;
		}
		return child;
	}
	return null;
}

// Then the flex algorithm, not the element's own CSS width, owns its
// used width.
function isRowFlexItem(element: Element): boolean {
	const parent = getBoxParentElement(element);
	if (!parent) {
		return false;
	}
	if (!isFlexContainer(parent)) {
		return false;
	}
	const direction = getComputedValue(parent, "flex-direction") || "row";
	return direction === "row" || direction === "row-reverse";
}

// Both sets, because they mean different things. Dropping derivation
// says the ENUMERATION is wrong. Dirtying says only that the layout
// children must be synced against it, which is what the far commoner
// change needs. Sites that only dirty would otherwise rebuild a correct
// enumeration per mutation.
function invalidateContainerDerivation(
	layout: Layout,
	container: Element,
): void {
	layout.derivedContainers.delete(container);
	layout.dirtyRunContainers.add(container);
}

function invalidateBoxDerivation(layout: Layout, node: Node): void {
	touch(layout, node);
	const container = getRunContainer(layout, node);
	if (container) {
		invalidateContainerDerivation(layout, container);
	}
}

// For an inline, this is the block container around it. An inline's
// children belong to the run the inline is on.
function invalidateChildDerivation(layout: Layout, parent: Element): void {
	let box: Element | null = parent;
	while (box && isDisplayContents(box)) {
		box = getBoxParentElement(box);
	}
	if (!box) {
		return;
	}
	// What a box holds decides whether it measures its content as a run or
	// lays out boxes of its own, so the box itself is derived again.
	touch(layout, box);
	invalidateContainerDerivation(layout, box);
	const container = getRunContainerFromParent(layout, box, false);
	if (container) {
		invalidateContainerDerivation(layout, container);
	}
}

function invalidateSubtreeDerivation(layout: Layout, node: Node): void {
	invalidateBoxDerivation(layout, node);
	if (getNodeType(node) !== node.ELEMENT_NODE) {
		return;
	}
	invalidateChildDerivation(layout, node as Element);
	// A subtree layout has never seen holds no enumeration to unsettle.
	// Anything that HAS been laid out is reachable from its own record.
	if (!layout.nodeMap.has(node) && !layout.boxes.get(node)?.children) {
		return;
	}
	// The flat tree, not the flow. Which elements dissolve is the cascade's
	// question, and marking one that generates no box costs nothing.
	for (const child of flatDescendants(node)) {
		touch(layout, child);
		if (getNodeType(child) === child.ELEMENT_NODE) {
			invalidateContainerDerivation(layout, child as Element);
			// An element that turned to display: contents has no box.
			if (isDisplayContents(child as Element)) {
				dropLayoutNode(layout, child);
			}
		}
	}
}

// `dirtied` holds the containers whose boxes this batch has dirtied, which
// each node on the same line would dirty again.
function invalidateSubtree(
	layout: Layout,
	node: Node,
	dirtied: Set<Element> | null = null,
): void {
	const hasBoxes = !isNew(layout, node);
	if (hasBoxes) {
		invalidateSubtreeDerivation(layout, node);
	}
	// An inline can start or stop holding a block, which splits its line.
	if (getNodeType(node) === node.ELEMENT_NODE && isInlineLevel(node)) {
		invalidateLineHolder(layout, node as Element);
	}
	if (hasBoxes) {
		invalidateNode(layout, node, dirtied);
	}
}

function touch(layout: Layout, node: Node): void {
	const touched = layout.touched;
	if (touched !== "all") {
		touched.add(node);
	}
}

function isTouched(layout: Layout, node: Node): boolean {
	const touched = layout.touched;
	return touched === "all" || touched.has(node);
}

// A container whose own display changed can make items of its children,
// or stop, and their boxes are derived again.
function touchChildren(layout: Layout, element: Element): void {
	for (const child of flatChildren(element)) {
		touch(layout, child);
		if (
			getNodeType(child) === child.ELEMENT_NODE &&
			isDisplayContents(child as Element)
		) {
			touchChildren(layout, child as Element);
		}
	}
}

function invalidateInlineRun(
	layout: Layout,
	node: Node,
	dirtied: Set<Element> | null,
): void {
	// A container already to be derived again keeps the boxes it had, and
	// the derivation reuses them in order. Those are made dirty as they
	// stand. Deriving the container here, for each of its children a sheet
	// edit restyles, made giving or taking a ::before from n buttons or
	// spans on a line cost n squared.
	const pending = flatIsConnected(node) ? getRunContainer(layout, node) : null;
	if (pending !== null && !layout.derivedContainers.has(pending)) {
		if (dirtied === null || !dirtied.has(pending)) {
			dirtied?.add(pending);
			invalidateBoxes(layout, layout.boxes.get(pending)?.children ?? []);
		}
		layout.dirtyRunContainers.add(pending);
		dropLayoutNode(layout, node);
		return;
	}
	const entry = getBoxEntry(layout, node);
	if (!entry) {
		return;
	}
	if (entry.kind === "anonymous") {
		invalidateContainerBoxes(layout, entry.container);
		layout.dirtyRunContainers.add(entry.container);
		// A node left over from an earlier shape of the container measures the
		// same content a second time, in a box the container no longer has.
		dropLayoutNode(layout, node);
		return;
	}
	const container = getRunContainer(layout, entry.node!);
	if (container) {
		invalidateContainerBoxes(layout, container);
	}
	layout.nodeMap.get(entry.node!)?.invalidate();
}

function invalidateNode(
	layout: Layout,
	node: Node,
	dirtied: Set<Element> | null = null,
): void {
	layout.invalidatedNodes.add(node);
	touch(layout, node);

	if (isInlineLevel(node)) {
		invalidateInlineRun(layout, node, dirtied);
		// The blocks that split it, or that an inline-block lays out, have boxes
		// of their own.
		const box = layout.boxes.get(node);
		if (box?.broken || box?.independentFormattingContext) {
			invalidateNodeChildren(layout, node as Element, dirtied);
		}
	} else if (getNodeType(node) === node.ELEMENT_NODE) {
		const layoutNode = layout.nodeMap.get(node);
		if (layoutNode) {
			// The re-add sweep puts a node back under its parent element, and
			// the root element has none, so the root stays where it is.
			const parent = layoutNode.parent;
			if (parent && !isDocumentElement(node)) {
				parent.removeChild(layoutNode);
			}

			if (!node.isConnected || node.ownerDocument !== layout.window.document) {
				stopMeasuring(layoutNode);
				untrackNode(layout, node);
			} else {
				// Kept for performLayout's re-add sweep, but restyled. A
				// list's padding-left is derived from its items' markers, and
				// reusing the node as-is kept the stale gutter.
				styleNode(layout, node as Element, layoutNode);

				// Sever its children too. The flat-tree child set may have
				// changed wholesale (attachShadow on a host already rendering
				// its light children), and stale children keep painting.
				// Survivors reattach through the re-add sweep. The rest stay
				// tracked but detached. A run of generated content has no node
				// for the sweep to add, so the container places it.
				if (layoutNode.children.length > 0) {
					layout.dirtyRunContainers.add(node as Element);
				}
				while (layoutNode.children.length > 0) {
					const childLayoutNode = layoutNode.children[0];
					layoutNode.removeChild(childLayoutNode);
					const childDOMNode = childLayoutNode.owner as Node | undefined;
					if (childDOMNode) {
						dropBreakResultCache(layout, childDOMNode);
					}
				}
			}
		}

		invalidateNodeChildren(layout, node as Element, dirtied);
	}
}

function invalidateNodeChildren(
	layout: Layout,
	element: Element,
	dirtied: Set<Element> | null,
): void {
	const content = flowContent(element);
	for (let index = 0; index < content.length; index++) {
		const child = content[index];
		invalidateNode(layout, child, dirtied);
	}
}

function dropBreakResultCache(layout: Layout, node: Node): void {
	const entry = getBoxEntry(layout, node);
	if (entry?.kind === "anonymous") {
		invalidateBox(layout, entry);
	} else if (entry) {
		// Dirtying the measure is what drops the lines. A clean node keeps
		// both.
		markRunMeasureDirty(layout, entry.node!);
	}
}

// Drop an anonymous box's lines and dirty the measure that refills them,
// including, under an independent formatting context, the box whose measure is
// the only thing that ever lays that content out.
function invalidateBox(
	layout: Layout,
	box: Box,
	done: Set<object> | null = null,
): void {
	// Invalidating a node adds the box that lays its root out to staleHosts.
	if (box.layoutNode) {
		box.layoutNode.invalidate();
		return;
	}
	const host = getEnclosingIndependentFormattingContext(layout, box.container);
	if (host) {
		invalidateEnclosingMeasure(layout, host, done);
	}
}

// A DOM question, not a flex-tree one. A box whose layout node is
// momentarily detached would report that it is in no tree at all,
// leaving the only measure that ever runs it un-dirtied.
function getEnclosingIndependentFormattingContext(
	layout: Layout,
	from: Element | null,
): Element | null {
	for (let current = from; current; current = getBoxParentElement(current)) {
		if (layout.boxes.get(current)?.independentFormattingContext) {
			return current;
		}
	}
	return null;
}

// Every box, not just the one that changed. What reshapes one commonly
// reshapes the others, and a cleared result on a clean node is never
// recomputed: the box lays out at the right rect and paints nothing.
function invalidateContainerBoxes(layout: Layout, container: Element): void {
	invalidateBoxes(layout, getContainerBox(layout, container).children!);
}

function invalidateBoxes(layout: Layout, boxes: readonly Box[]): void {
	for (let index = 0; index < boxes.length; index++) {
		const entry = boxes[index];
		if (entry.kind === "anonymous") {
			invalidateBox(layout, entry);
		} else if (entry.fragments) {
			markRunMeasureDirty(layout, entry.node!);
		}
	}
}

// Dirty the measure that contains a node without touching the tree's
// shape. A nested inline-block is a run head only inside its parent's
// measurement, and manufacturing a layout node for it would insert a
// child under a measure-function node. Walks to the nearest ancestor
// that owns one. In a batch, `done` holds the boxes already dirtied, and the
// parents of the nodes in none, which every other child of theirs shares.
function invalidateEnclosingMeasure(
	layout: Layout,
	node: Node,
	done: Set<object> | null = null,
): void {
	// A restyle may have given the node a box or taken one away. The
	// container's box list is what records that.
	const runContainer = getRunContainer(layout, node);
	if (runContainer) {
		layout.dirtyRunContainers.add(runContainer);
	}
	// The box may be an ANCESTOR's. A node inside a run member is not
	// itself a member, and the climb below would walk straight past its
	// box.
	let entry = getBoxEntry(layout, node);
	// An inline-block laid out as an item measures its own content.
	if (entry === null && layout.nodeMap.get(node)?.measure) {
		markRunMeasureDirty(layout, node, done);
		return;
	}
	const parent = entry === null ? getBoxParentElement(node) : null;
	if (done !== null) {
		const shared = entry ?? parent;
		if (shared === null || done.has(shared)) {
			return;
		}
		done.add(shared);
	}
	for (
		let ancestor = parent;
		ancestor && entry === null;
		ancestor = getBoxParentElement(ancestor)
	) {
		entry = getBoxEntry(layout, ancestor);
		// A block lays its own content out, though an inline further up may
		// hold the block.
		if (entry === null && layout.nodeMap.has(ancestor)) {
			break;
		}
	}
	if (entry?.kind === "anonymous") {
		if (entry.layoutNode) {
			invalidateBox(layout, entry, done);
			return;
		}
		// A run with no layout node is measured INSIDE another run. The
		// measure to drop is that outer one, up through the container.
		if (entry.container !== node) {
			invalidateEnclosingMeasure(layout, entry.container, done);
			return;
		}
	} else if (entry) {
		if (layout.nodeMap.get(entry.node!)?.measure) {
			markRunMeasureDirty(layout, entry.node!, done);
			return;
		}
	}
	let current = parent ?? getBoxParentElement(node);
	while (current) {
		// An ancestor that is itself a run member is measured by its box, and
		// everything nested inside it with it. The climb ends here.
		const enclosing = getBoxEntry(layout, current);
		if (enclosing?.kind === "anonymous" && enclosing.layoutNode) {
			invalidateBox(layout, enclosing, done);
			return;
		}
		if (layout.nodeMap.has(current)) {
			markRunMeasureDirty(layout, current, done);
			return;
		}
		current = getBoxParentElement(current);
	}
}

// Under an independent formatting context, dirtying just the run invalidates it
// forever. Nothing above the box ever visits those nodes, so the cleared break
// result is never rebuilt and the run paints nothing.
function markRunMeasureDirty(
	layout: Layout,
	runHead: Node,
	done: Set<object> | null = null,
): void {
	const layoutNode = layout.nodeMap.get(runHead);
	if (!layoutNode) {
		return;
	}
	if (layoutNode.measure) {
		layoutNode.invalidate();
		return;
	}
	const host = getEnclosingIndependentFormattingContext(
		layout,
		getBoxParentElement(runHead),
	);
	if (host) {
		invalidateEnclosingMeasure(layout, host, done);
	}
}

function getEdgeWidth(leaf: EdgeLeaf): number {
	return Math.max(0, leaf.margin + leaf.border + leaf.padding);
}

// A blockified inline lays its edges out in its own box.
function hasInlineEdges(element: Element): boolean {
	return getLayoutDisplay(element) === "inline" && !isBlockified(element);
}

function pushEdge(
	leafNodes: Leaf[],
	element: Element,
	side: "start" | "end",
): void {
	const box = getBoxModel(element);
	const left =
		(side === "start") === (getTextStyle(element).direction !== "rtl");
	const leaf: EdgeLeaf = {
		type: "edge",
		node: element,
		side,
		margin: getLineMargins(element)[left ? "marginLeft" : "marginRight"],
		border: left ? box.borderLeftWidth : box.borderRightWidth,
		padding: left ? box.paddingLeft : box.paddingRight,
	};
	if (getEdgeWidth(leaf) > 0) {
		leafNodes.push(leaf);
	}
}

// The inline boxes a step of the walk from `from` to `next` leaves, inner
// first, up to and including `root`.
function pushExitedEdges(
	leafNodes: Leaf[],
	from: Node,
	next: Node | null,
	root: Node,
): void {
	const inside = new Set<Node>();
	for (let node: Node | null = next;
		node !== null;
		node = flatParentElement(node)) {
		inside.add(node);
		if (node === root) {
			break;
		}
	}
	for (
		let node: Node | null = from;
		node !== null && !inside.has(node);
		node = node === root ? null : flatParentElement(node)
	) {
		if (
			getNodeType(node) === node.ELEMENT_NODE && hasInlineEdges(node as Element)
		) {
			pushEdge(leafNodes, node as Element, "end");
		}
	}
}

interface ProcessedContent {
	items: Array<
		{
			leafNode: Leaf;
			start: number;
			end: number;
			processedContent?: string;

			// Back to offsets in the leaf's raw data. Null where the two are equal.
			dataOffsets?: Int32Array | null;
		}
	>;
	text: string;

	// Entry i is the cell width of text[0..i), so a range measures as one
	// subtraction. An inline-block's whole box sits on its placeholder
	// character. A fragment of a grapheme cluster carries none of its
	// width.
	getPrefixWidths: Float64Array;

	// Whether any text keeps the spaces that end its lines.
	keepsEndSpaces: boolean;
}

interface BreakPoint {
	position: number;
	required: boolean;
}

// A DOMRect's geometry as plain numbers, for the readers inside the
// engine. getRects turns it into a DOMRect.
interface LineRect {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly left: number;
	readonly top: number;
}

function createLineRect(
	x: number,
	y: number,
	width: number,
	height: number,
): LineRect {
	return {
		x,
		y,
		width,
		height,
		left: Math.min(x, x + width),
		top: Math.min(y, y + height),
	};
}

// One laid-out line of a text node. The raw-data range begins and ends
// on a rendered character, so renderTextFragment over it reproduces the
// painted characters.
interface LineFragment {
	rect: LineRect;

	// Cells from the start of the line box, where a preserved tab's stops
	// count from.
	column: number;

	// Data offset of the line's first character / caret slot.
	startOffset: number;

	// Data offset of the caret slot AFTER the line's last character.
	endOffset: number;
	visualBase: "ltr" | "rtl" | null;
}

interface TextFragmentEntry {
	line: number;
	x: number;
	column: number;
	width: number;
	startOffset: number;
	endOffset: number;
	visualBase: "ltr" | "rtl" | null;
	ord: number;

	// An inline box's edge, indexed under its element. It widens the rects
	// of the boxes it is in, and carries no text.
	edge?: EdgeLeaf;
}

// A line requested over an ELEMENT merges the fragments of every text
// node it covers, so its offsets are a range of the run, not of one
// node's data.
interface RectText {
	rect: LineRect;
	column: number;
	startOffset: number;
	endOffset: number;
	visualBase: "ltr" | "rtl" | null;
}

function getWhiteSpace(textNode: Text): string {
	const parent = flatParentElement(textNode);
	return parent ? getTextStyle(parent).whiteSpace : "normal";
}

function getInlineBlockWidth(leaf: InlineBlockLeaf): number {
	return (
		leaf.contentWidth +
		leaf.boxModel.paddingLeft +
		leaf.boxModel.paddingRight +
		leaf.boxModel.borderLeftWidth +
		leaf.boxModel.borderRightWidth +
		leaf.marginLeft +
		leaf.marginRight
	);
}

function getPrefixWidths(
	items: ProcessedContent["items"],
	text: string,
	clusterWidths: ClusterWidths,
): Float64Array {
	const widths = new Float64Array(text.length + 1);
	for (let index = 0; index < items.length; index++) {
		const item = items[index];
		if (item.leafNode.type === "text") {
			clusterWidths.measureClusters(
				text.slice(item.start, item.end),
				widths,
				item.start,
			);
		} else if (item.leafNode.type === "inline-block") {
			// The placeholder stands for the whole margin box. A <br>'s newline
			// stands for nothing.
			widths[item.end - 1] = getInlineBlockWidth(item.leafNode);
		} else if (item.leafNode.type === "edge") {
			widths[item.end - 1] = getEdgeWidth(item.leafNode);
		}
	}

	let total = 0;
	for (let i = 0; i < text.length; i++) {
		const cell = widths[i];
		widths[i] = total;
		total += cell;
	}
	widths[text.length] = total;
	return widths;
}

// The lines a run that holds floats last broke into, placing or not.
// Its floats are placed from them.
const floatHolderLines = new WeakMap<Box, Lines>();
// Where the last float was met, on which lines, for the next float of the
// same run to search on from.
let lastAnchor: {lines: Lines; float: Node; line: number; segment: number} |
	null = null;
let lastRunBreak: Lines | null = null;

function readRunFloatAnchor(
	run: LayoutNode,
	float: LayoutNode,
): FloatAnchor | null {
	const subject = run.measureSubject as MeasureSubject | null;
	const element = float.owner as Node | null;
	if (subject === null || subject.kind !== "run" || element === null) {
		return null;
	}
	const lines = floatHolderLines.get(subject.box) ?? subject.box.fragments;
	if (lines === null) {
		return null;
	}
	if (lines.count === 0) {
		return {top: 0, height: 0, used: 0};
	}
	// A run's floats are asked for in document order, and a later float is
	// met no earlier than one before it, so the search starts where the
	// last one on these same lines ended.
	let fromLine = 0;
	let fromSegment = 0;
	if (
		lastAnchor !== null &&
		lastAnchor.lines === lines &&
		(lastAnchor.float.compareDocumentPosition(element) &
			element.DOCUMENT_POSITION_FOLLOWING) !== 0
	) {
		fromLine = lastAnchor.line;
		fromSegment = lastAnchor.segment;
	}
	for (let line = fromLine; line < lines.count; line++) {
		const end = lines.getEnd(line);
		for (
			let segment = Math.max(fromSegment, lines.getStart(line));
			segment < end;
			segment++
		) {
			if (followsNode(element, lines, segment)) {
				lastAnchor = {lines, float: element, line, segment};
				return {
					top: lines.getY(line),
					height: lines.getLineHeight(line),
					used: lines.getX(segment),
				};
			}
		}
	}
	lastAnchor = {
		lines,
		float: element,
		line: lines.count,
		segment: lines.leaves.length,
	};
	// After everything: on the last line, or on the one a break ending it
	// opens.
	const last = lines.count - 1;
	const top = lines.getY(last);
	const height = lines.getLineHeight(last);
	return endsInForcedBreak(lines, last)
		? {top: top + height, height, used: 0}
		: {top, height, used: lines.getLineWidth(last)};
}

function endsInForcedBreak(lines: Lines, line: number): boolean {
	const segment = lines.getEnd(line) - 1;
	if (segment < lines.getStart(line)) {
		return false;
	}
	const type = lines.getType(segment);
	if (type === "br") {
		return true;
	}
	if (type !== "text") {
		return false;
	}
	const text = lines.getNode(segment) as Text;
	const parent = text.parentElement;
	if (parent === null) {
		return false;
	}
	const {whiteSpace} = getTextStyle(parent);
	const rest = text.data.slice(lines.getDataEnd(segment));
	if (SEPARATOR.test(rest)) {
		return true;
	}
	return (isSpacePreserving(whiteSpace) || whiteSpace === "pre-line") &&
		rest.includes("\n");
}

// Whether a piece of a line comes after a node taken out of the lines.
function followsNode(node: Node, lines: Lines, segment: number): boolean {
	const piece = lines.getNode(segment);
	const position = node.compareDocumentPosition(piece);
	if (position & node.DOCUMENT_POSITION_CONTAINS) {
		return lines.getEdge(segment)?.side === "end";
	}
	if (position & node.DOCUMENT_POSITION_DISCONNECTED) {
		return followsInFlatTree(piece, node);
	}
	return (position & node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

// Whether a node comes after another that shares no DOM tree with it, as
// generated content and the content of a shadow tree do not.
function followsInFlatTree(node: Node, other: Node): boolean {
	const path = [other];
	for (let up = flatParentElement(other); up; up = flatParentElement(up)) {
		path.push(up);
	}
	for (let child = node; ;) {
		const parent = flatParentElement(child);
		if (parent === null) {
			return false;
		}
		const at = path.indexOf(parent);
		if (at > 0) {
			const name = getPseudoName(child);
			if (name !== null) {
				return name === "::after";
			}
			const children = flatChildren(parent);
			return children.indexOf(child) > children.indexOf(path[at - 1]);
		}
		child = parent;
	}
}

setFloatAnchorReader(readRunFloatAnchor);

// Set while a run is measured when its content's size depends on the
// width the run is given other than through where its lines break.
let readsLineWidth = false;

// Only the placing measurement's lines become the box's. A probe's are
// a result about a box nothing was laid out in, and painting them
// rendered a stretched item at its narrowest.
function measureInlineRun(
	layout: Layout,
	box: Box,
	width: number,
	widthSpace: AvailableSpace,
	placing: boolean,
	left: number,
): Size {
	const outer = readsLineWidth;
	// The block the lines are indented in: the run's container, or for a
	// box measured as a run of its own, the box's element.
	const block = box.parent !== null
		? box.container
		: box.node !== null && getNodeType(box.node) === box.node.ELEMENT_NODE
		? (box.node as Element)
		: box.node === null ? null : flatParentElement(box.node);
	readsLineWidth =
		block !== null && CSSValues.mentions(getTextStyle(block).textIndent, "%");
	const lineFloats = getLineFloats();
	const breakResult = breakNodes(
		layout,
		box,
		width,
		widthSpace,
		left,
		lineFloats,
	);
	const widthDependent = readsLineWidth;
	lastRunBreak = breakResult;
	readsLineWidth = outer || widthDependent;
	if (Number.isFinite(width)) {
		breakResult.containerWidth = width;
	}
	if (placing) {
		box.fragments = breakResult;
	}

	// css2 §10.3.5: shrink-to-fit is the lesser of the preferred width and
	// the space offered, so text that had to wrap takes all the space, not
	// its longest line, and text that fits the space's cells takes no more
	// than the space.
	const columns = widthSpace !== "indefinite" && width > 0
		? getDrawnColumns(left, width)
		: undefined;
	const lineColumns = Math.round(breakResult.maxLineWidth);
	let used = breakResult.maxLineWidth;
	if (widthSpace === "shrink-to-fit" && columns !== undefined) {
		if (lineColumns <= Math.ceil(width)) {
			used = Math.min(used, width);
		}
		if (breakResult.wrapped) {
			used = Math.max(used, width);
		}
	}
	return {
		width: used,
		height: breakResult.totalHeight,
		columns,
		wrapped: breakResult.wrapped,
		lineColumns,
		floatLeft: lineFloats === null ? undefined : left,
		widthDependent,
	};
}

// The <math> element a node is inside, itself included.
function getEnclosingMath(layout: Layout, node: Node): Element | null {
	if (!layout.laidOutMath) {
		return null;
	}
	for (
		let element: Element | null = getNodeType(node) === node.ELEMENT_NODE
			? (node as Element)
			: node.parentElement; element !== null; element = element.parentElement
	) {
		if (isMathRoot(element)) {
			return element;
		}
	}
	return null;
}

// A <math> element is laid out whole by the math engine. The block and
// inline engines see only its size, and never descend into it.
function measureMath(layout: Layout, element: Element): MathBox {
	const box = loadMathML().layoutMath(
		element,
		!isInlineDisplay(getUsedDisplay(element)),
	);
	layout.mathBoxes.set(element, box);
	layout.laidOutMath = true;
	return box;
}

// The members are the box's own, so nothing here decides where a run
// ends, and a member that has left the tree is not among them.
function collectLeafNodes(
	layout: Layout,
	source: Box,
	availableWidth: number,
	availableWidthMode: AvailableSpace = "indefinite",
): Leaf[] {
	const leafNodes: Leaf[] = [];
	if (source.kind === "anonymous") {
		for (let index = 0; index < source.members.length; index++) {
			const member = source.members[index];
			// A broken inline heads the run of its first fragment, and its
			// content is among the members on its own. Walking into it too
			// would lay that content out twice.
			if (
				getNodeType(member) === member.ELEMENT_NODE &&
				layout.boxes.get(member as Element)?.broken
			) {
				continue;
			}
			collectLeaves(
				layout,
				member,
				member,
				false,
				leafNodes,
				availableWidth,
				availableWidthMode,
			);
		}
		return leafNodes;
	}

	const node = source.node!;
	const parentElement = getBoxParentElement(node);
	if (!parentElement) {
		return leafNodes;
	}

	// A run starting inside an inline box carries on past its end.
	// `<span>a<div/>b</span>c` puts "b" and "c" on one line, so the walk
	// cannot stop at </span>. The climb stops at an out-of-flow inline,
	// which is blockified and lays its own content out.
	const parentDisplay = getLayoutDisplay(parentElement);
	let traversalRoot: Node;
	if (
		hasItemChildren(parentDisplay) && getNodeType(node) === node.ELEMENT_NODE
	) {
		traversalRoot = node;
	} else {
		let root: Element = parentElement;
		for (
			let ancestor = getBoxParentElement(root);
			ancestor && isInlineBox(root);
			ancestor = getBoxParentElement(root)
		) {
			root = ancestor;
		}
		traversalRoot = root;
	}

	// Text directly inside a flex container is an anonymous item that ends
	// at the first element, every element child being an item of its own.
	const stopsAtFlexItems =
		hasItemChildren(parentDisplay) && getNodeType(node) === node.TEXT_NODE;

	collectLeaves(
		layout,
		traversalRoot,
		node,
		stopsAtFlexItems,
		leafNodes,
		availableWidth,
		availableWidthMode,
	);
	return leafNodes;
}

const ATOMIC_WIDTH_PROPERTIES = [
	"width",
	"min-width",
	"max-width",
	"margin-left",
	"margin-right",
	"padding-left",
	"padding-right",
];

function hasPercentage(
	element: Element,
	properties: readonly string[],
): boolean {
	return properties.some((property) =>
		CSSValues.mentions(getComputedValue(element, property), "%"),
	);
}

// How many times a measure has laid out an atomic inline's own content.
// A probe that did leaves that content at the probe's width, so the box
// it measured cannot keep the layout it was placed with.
let contextLayouts = 0;

// An atomic inline's leaf: its box laid out at the size the run offers,
// with min/max and its explicit dimensions applied.
function measureAtomicInline(
	layout: Layout,
	element: Element,
	availableWidth: number,
	availableWidthMode: AvailableSpace,
): Leaf {
	const ownBox = getPrincipalBox(layout, element);
	// An inline-block nested in another inline is a run member, and
	// addElementNode is never called on one. This is the first
	// moment its block content is known to need a root, or to need none.
	if (
		needsContextRoot(element) !== Boolean(ownBox.independentFormattingContext)
	) {
		syncIndependentFormattingContext(layout, element);
	}

	noteLineOverlap(layout, element);
	const boxModel = {...getBoxModel(element)};
	// A flex or grid item's margins are its layout node's, around the run.
	const {marginLeft, marginRight} = getMaskedEdges(element).length > 0
		? {marginLeft: 0, marginRight: 0}
		: getLineMargins(element);
	const inItem = hasItemParent(element);
	const percentBase = getHeightPercentBase(element);
	const usedHeight = toRows(getUsedBlockSize(element, "height"), percentBase);
	if (typeof usedHeight === "number") {
		boxModel.height = usedHeight;
	}

	// getBoxModel carries only absolute widths. A percentage
	// resolves here against the run's available width, which is
	// what lets `input { width: 100% }` fill its container instead
	// of collapsing to a void element's zero. An intrinsic probe's
	// width is not the container's, so the percentage is auto there
	// (css-sizing-3 §5.2.1), as it is for an indefinite width, and a
	// text input or select takes the width its attributes give.
	if (boxModel.width === undefined) {
		const widthValue = CSSValues.parseUnitValue(
			getComputedValue(element, "width"),
		);
		if (
			widthValue !== null &&
			typeof widthValue === "object" &&
			availableWidthMode === "definite" &&
			Number.isFinite(availableWidth) &&
			availableWidth < Number.MAX_SAFE_INTEGER
		) {
			boxModel.width = Math.max(
				0,
				CSSValues.resolvePercentage(
					toCellLength(widthValue, false, element) as typeof widthValue,
					availableWidth,
				),
			);
		} else if (widthValue !== null && typeof widthValue === "object") {
			const fallback = getElementDefaults(element)?.width;
			const width = fallback === undefined
				? null
				: toCellLength(CSSValues.parseUnitValue(fallback), false, element);
			if (typeof width === "number") {
				boxModel.width = width;
			}
		}
	}

	const horizontalBoxSpace =
		boxModel.paddingLeft +
		boxModel.paddingRight +
		boxModel.borderLeftWidth +
		boxModel.borderRightWidth;
	const verticalBoxSpace =
		boxModel.paddingTop +
		boxModel.paddingBottom +
		boxModel.borderTopWidth +
		boxModel.borderBottomWidth;
	// What comes off a declared size or bound to reach the content box.
	const borderBox = getComputedValue(element, "box-sizing") === "border-box";
	const horizontalInset = borderBox ? horizontalBoxSpace : 0;
	const verticalInset = borderBox ? verticalBoxSpace : 0;

	let contentWidth = Number.MAX_SAFE_INTEGER;
	let contentHeight = Number.MAX_SAFE_INTEGER;
	let contentWidthMode: AvailableSpace = "indefinite";
	let contentHeightMode: AvailableSpace = "indefinite";

	// A sizing keyword picks the probe the content is measured under.
	// An auto width fits its content to the line, as fit-content
	// does, wherever the line's width is known.
	const declaredSizing = boxModel.width === undefined
		? getWidthSizingConstant(getComputedValue(element, "width"))
		: "none";
	let widthSizing =
		declaredSizing === "none" &&
			boxModel.width === undefined &&
			getHTMLLocalName(element) !== "textarea" &&
			Number.isFinite(availableWidth) &&
			availableWidth < Number.MAX_SAFE_INTEGER
			? "fit-content"
			: declaredSizing;
	if (boxModel.width !== undefined) {
		contentWidth = Math.max(0, boxModel.width - horizontalInset);
		contentWidthMode = "definite";
	} else if (widthSizing === "min-content") {
		contentWidth = 0;
		contentWidthMode = "shrink-to-fit";
	} else if (
		widthSizing === "fit-content" &&
		Number.isFinite(availableWidth) &&
		availableWidth < Number.MAX_SAFE_INTEGER
	) {
		// The content's widest line, capped at the space the line
		// offers less the box's own edges (css2 §10.3.9, §10.3.5).
		contentWidth = Math.max(
			0,
			availableWidth - horizontalBoxSpace - marginLeft - marginRight,
		);
		contentWidthMode = "shrink-to-fit";
	} else if (getHTMLLocalName(element) === "textarea") {
		// cols sizes the CONTENT box (spec default 20). The UA
		// sheet carries no width for it. A constant that pre-baked
		// the UA chrome could not be undone by an author's `border:
		// none`.
		const cols = parseInt(getAttributeValue(element, "cols") ?? "", 10);
		contentWidth = Number.isFinite(cols) && cols > 0
			? Math.min(cols, MAX_TEXTAREA_SIZE)
			: 20;
		contentWidthMode = "definite";
	}

	// A flex or grid container owns its item's used width, stretched or
	// flexed, and a `definite` request is that width. On a row flex
	// item's main axis a `shrink-to-fit` request below the CSS width is
	// an intrinsic probe wanting the CONTENT's minimum, not the basis.
	// Elsewhere a `definite` request describes the container, and a
	// definite-width inline-block in a narrow block overflows rather
	// than re-wrapping.
	let offerOwnsWidth = false;
	if (Number.isFinite(availableWidth) && inItem) {
		const offered = Math.max(0, availableWidth - horizontalBoxSpace);
		if (availableWidthMode === "definite") {
			contentWidth = offered;
			contentWidthMode = "definite";
			offerOwnsWidth = true;
		} else if (
			availableWidthMode === "shrink-to-fit" &&
			offered < contentWidth &&
			isRowFlexItem(element)
		) {
			contentWidth = offered;
			contentWidthMode = "shrink-to-fit";
			offerOwnsWidth = true;
			if (widthSizing === "none") {
				widthSizing = "fit-content";
			}
		}
	}

	// max-width caps the width the content BREAKS at, not just the
	// reported box. Otherwise it wraps at its natural width and
	// overflows the capped box. A percentage resolves against the
	// run's available width, or `max-width: 100%` (every text
	// control's value part) broke at its natural width and
	// overflowed its text control. An item's container has applied it already.
	const maxWidthValue = toCellLength(
		CSSValues.parseUnitValue(getComputedValue(element, "max-width")),
		false,
		element,
	);
	let maxWidthCap: number | undefined;
	if (typeof maxWidthValue === "number") {
		maxWidthCap = maxWidthValue;
	} else if (
		maxWidthValue &&
		"percentage" in maxWidthValue &&
		!inItem &&
		!(availableWidth === 0 && availableWidthMode === "shrink-to-fit") &&
		Number.isFinite(availableWidth) &&
		availableWidth < Number.MAX_SAFE_INTEGER
	) {
		maxWidthCap = CSSValues.resolvePercentage(maxWidthValue, availableWidth);
	}
	if (maxWidthCap !== undefined) {
		const cap = Math.max(0, maxWidthCap - horizontalInset);
		if (cap < contentWidth) {
			contentWidth = cap;
			if (contentWidthMode === "indefinite") {
				contentWidthMode = "shrink-to-fit";
			}
			// A max-content probe fits under the cap too, or its height is
			// that of lines the capped box never holds.
			if (widthSizing === "none" && boxModel.width === undefined) {
				widthSizing = "fit-content";
			}
		}
	}

	// This leaf IS where an inline-block's box gets its size (the
	// layout node only reports the whole run), so min/max apply here.
	// Values are of the box box-sizing names. Convert to content-box.
	let minWidthValue = toCellLength(
		CSSValues.parseUnitValue(getComputedValue(element, "min-width")),
		false,
		element,
	);
	if (
		minWidthValue !== null &&
		typeof minWidthValue === "object" &&
		"percentage" in minWidthValue &&
		!inItem &&
		!(availableWidth === 0 && availableWidthMode === "shrink-to-fit") &&
		Number.isFinite(availableWidth) &&
		availableWidth < Number.MAX_SAFE_INTEGER
	) {
		minWidthValue = CSSValues.resolvePercentage(minWidthValue, availableWidth);
	}

	const maxHeight = toRows(
		getUsedBlockSize(element, "max-height"),
		percentBase,
	);
	const minHeight = toRows(
		getCellBlockSize(element, "min-height"),
		percentBase,
	);
	const boundHeight = (height: number): number => {
		const most = typeof maxHeight === "number"
			? Math.min(height, maxHeight - verticalInset)
			: height;
		return Math.max(
			0,
			typeof minHeight === "number"
				? Math.max(most, minHeight - verticalInset)
				: most,
		);
	};
	if (boxModel.height !== undefined) {
		contentHeight = boundHeight(boxModel.height - verticalInset);
		contentHeightMode = "definite";
	}

	// The COMPOSED first child. A shadow host renders its shadow
	// content, and measuring the light children sized it to zero.
	const independentFormattingContext = ownBox.independentFormattingContext;
	let inlineBlockResult: Lines | undefined;
	let finalContentWidth: number;
	let finalContentHeight: number;

	if (independentFormattingContext) {
		// Laid out here because nothing above the box will. NaN
		// shrinks the axis to fit. A sizing keyword on the root
		// turns a passed width into the matching probe, and results are kept
		// by probe, so a new keyword drops none of them.
		independentFormattingContext.style.widthSizing = widthSizing;
		independentFormattingContext.performLayout(
			contentWidthMode === "definite" ||
				(widthSizing !== "none" && contentWidthMode === "shrink-to-fit")
				? contentWidth
				: Number.NaN,
			contentHeightMode === "definite" ? contentHeight : Number.NaN,
		);
		computePaintExtents(layout, independentFormattingContext, 0, 0);
		contextLayouts++;
		finalContentWidth = getComputedWidth(independentFormattingContext);
		finalContentHeight = getComputedHeight(independentFormattingContext);
	} else {
		const contentStart = flatFirstRenderableChild(element);
		const box = contentStart === null
			? null
			: getPrincipalBox(layout, contentStart);
		const readsOuterWidth = readsLineWidth;
		let widthFound = false;
		let widths = box === null || contentWidthMode === "definite"
			? undefined
			: layout.contentWidths?.get(box);
		readsLineWidth = false;
		if (box !== null && widths === undefined) {
			inlineBlockResult = breakNodes(
				layout,
				box,
				contentWidth,
				contentWidthMode,
			);
			if (readsLineWidth && contentWidthMode !== "definite") {
				widths = {
					widest: breakNodes(
						layout,
						box,
						Number.MAX_SAFE_INTEGER,
						"indefinite",
					).maxLineWidth,
					narrowest: null,
				};
				if (layout.inPass) {
					(layout.contentWidths ??= new Map()).set(box, widths);
				}
			}
		}
		// A percentage of a width its content sets counts as auto in finding
		// that width, and is of the width found (css-sizing-3 §5.2.1).
		if (box !== null && widths !== undefined) {
			if (contentWidthMode === "indefinite") {
				contentWidth = widths.widest;
			} else {
				widths.narrowest ??=
					breakNodes(layout, box, 0, "shrink-to-fit").maxLineWidth;
				contentWidth = Math.min(
					widths.widest,
					Math.max(contentWidth, widths.narrowest),
					Math.max(0, (maxWidthCap ?? Infinity) - horizontalInset),
				);
			}
			if (typeof minWidthValue === "number") {
				contentWidth = Math.max(contentWidth, minWidthValue - horizontalInset);
			}
			contentWidthMode = "definite";
			inlineBlockResult = breakNodes(
				layout,
				box,
				contentWidth,
				contentWidthMode,
			);
			widthFound = true;
		}
		readsLineWidth = readsOuterWidth;
		finalContentWidth = widthFound
			? contentWidth
			: inlineBlockResult?.maxLineWidth ?? 0;
		finalContentHeight = inlineBlockResult?.totalHeight ?? 0;
		// Shrink-to-fit is the lesser of the preferred width and the
		// space offered, so content that had to wrap takes all the
		// space, not its longest line (css2 §10.3.5).
		if (
			contentStart &&
			widthSizing === "fit-content" &&
			contentWidthMode === "shrink-to-fit" &&
			inlineBlockResult !== undefined &&
			inlineBlockResult.count > 1 &&
			finalContentWidth < contentWidth
		) {
			const preferred = breakNodes(
				layout,
				getPrincipalBox(layout, contentStart),
				Number.MAX_SAFE_INTEGER,
				"indefinite",
			).maxLineWidth;
			finalContentWidth = Math.max(
				finalContentWidth,
				Math.min(preferred, contentWidth),
			);
		}
	}

	// A definite offer to a flex or grid item is its used width, which its
	// lines align within.
	if (offerOwnsWidth && contentWidthMode === "definite") {
		finalContentWidth = contentWidth;
	}

	// And the REPORTED box. Content that cannot wrap (a single-line
	// text control's pre text) overflows and is clipped rather than
	// stretching the box, or the text control's horizontal scroll
	// has nothing to window.
	if (maxWidthCap !== undefined) {
		finalContentWidth = Math.min(
			finalContentWidth,
			Math.max(0, maxWidthCap - horizontalInset),
		);
	}

	// An input whose UA parts are all empty text still occupies a row.
	if (!element.firstChild && finalContentHeight === 0) {
		finalContentHeight = 1;
	}

	// rows floor the content height (spec default 2). A floor, not
	// a height: the text control grows with its content, where a
	// browser would scroll inside a fixed box. cols fix the
	// reported width. The box is attribute-sized however short the
	// value is.
	if (getHTMLLocalName(element) === "textarea") {
		if (boxModel.height === undefined) {
			const rows = parseInt(getAttributeValue(element, "rows") ?? "", 10);
			finalContentHeight = Math.max(
				finalContentHeight,
				Number.isFinite(rows) && rows > 0
					? Math.min(rows, MAX_TEXTAREA_SIZE)
					: 2,
			);
		}
		if (boxModel.width === undefined && !offerOwnsWidth) {
			finalContentWidth = contentWidth;
		}
	}

	if (typeof minWidthValue === "number") {
		finalContentWidth = Math.max(
			finalContentWidth,
			minWidthValue - horizontalInset,
		);
	}

	// Explicit dimensions win, unless the request owned the width
	// above. An intrinsic probe's result must be the content's.
	// max-width still caps a width, and min-width floors both
	// (css2 §10.4).
	if (boxModel.width !== undefined && !offerOwnsWidth) {
		let width = boxModel.width;
		if (maxWidthCap !== undefined) {
			width = Math.min(width, maxWidthCap);
		}
		if (typeof minWidthValue === "number") {
			width = Math.max(width, minWidthValue);
		}
		finalContentWidth = Math.max(0, width - horizontalInset);
	}
	finalContentHeight = boxModel.height === undefined
		? boundHeight(finalContentHeight)
		: contentHeight;

	// Its lines align within the box it ended up in, as text-align
	// asks, not within the space they were broken in.
	if (inlineBlockResult !== undefined) {
		inlineBlockResult.containerWidth = finalContentWidth;
	}
	// And a flex or grid box's items within the box a minimum made of it.
	if (independentFormattingContext) {
		const wider =
			finalContentWidth > getComputedWidth(independentFormattingContext);
		const taller =
			finalContentHeight > getComputedHeight(independentFormattingContext);
		// A row is as wide as its min-content width, whatever it is offered,
		// so a maximum or the width of its item is given to it as its own.
		const capped =
			(maxWidthCap !== undefined || offerOwnsWidth) &&
			finalContentWidth < getComputedWidth(independentFormattingContext);
		if (wider || taller || capped) {
			// The width is the used one now, not a ceiling to fit under.
			independentFormattingContext.style.widthSizing = "none";
			independentFormattingContext.performLayout(
				finalContentWidth,
				taller || contentHeightMode === "definite"
					? finalContentHeight
					: Number.NaN,
			);
			computePaintExtents(layout, independentFormattingContext, 0, 0);
			contextLayouts++;
		}
	}
	const lineWidth =
		finalContentWidth + horizontalBoxSpace + marginLeft + marginRight;
	// A width of its own, or content with room to spare, leaves a wider line
	// nothing to change.
	const fits =
		contentWidthMode === "indefinite" ||
		finalContentWidth < contentWidth ||
		(inlineBlockResult !== undefined &&
			inlineBlockResult.sameFrom <= finalContentWidth);
	return {
		type: "inline-block",
		node: element,
		sameFrom: inItem || readsLineWidth
			? Infinity
			: boxModel.width !== undefined ? -Infinity : fits ? lineWidth : Infinity,
		sameAt:
			inItem &&
				!readsLineWidth &&
				boxModel.width === undefined &&
				widthSizing === "none" &&
				contentWidthMode === "indefinite"
				? lineWidth
				: undefined,
		breakResult: inlineBlockResult,
		boxModel,
		marginLeft,
		marginRight,
		contentWidth: finalContentWidth,
		contentHeight: finalContentHeight,
	};
}

function collectLeaves(
	layout: Layout,
	root: Node,
	start: Node,
	stopsAtFlexItems: boolean,
	leafNodes: Leaf[],
	availableWidth: number,
	availableWidthMode: AvailableSpace,
): void {
	let cursor: Node | null = start;
	while (cursor !== null) {
		const node: Node = cursor;
		if (stopsAtFlexItems && getNodeType(node) === node.ELEMENT_NODE) {
			break;
		}

		let skipChildren = false;
		if (getNodeType(node) === node.TEXT_NODE) {
			const textNode = node as Text;

			const content = getCharacterData(textNode);
			if (
				content &&
				!shouldCollapseWhitespaceTextNode(textNode) &&
				!isZeroSized(textNode)
			) {
				leafNodes.push({type: "text", node: textNode, content});
			}
		} else if (getNodeType(node) === node.ELEMENT_NODE) {
			const element = node as Element;
			const display = getLayoutDisplay(element);
			// A box sized whole on the line takes a percentage of the line's
			// width however it is sized, and with no width takes it as auto.
			if (
				isAtomicInline(display) &&
				hasPercentage(element, ATOMIC_WIDTH_PROPERTIES)
			) {
				readsLineWidth = true;
			}

			if (
				display === "none" ||
				isOutOfFlow(element) ||
				getFloatType(element) !== "none"
			) {
				// Neither occupies run space nor interrupts the run. Before the
				// display branches, or an absolute inline span measures into
				// the run it left.
				skipChildren = true;
			} else if (getHTMLLocalName(element) === "br") {
				leafNodes.push({type: "br", node: element as HTMLBRElement});
			} else if (
				isAtomicInline(display) &&
				(isReplacedBox(element) || isMathRoot(element))
			) {
				const box = isReplacedBox(element)
					? getReplacedSize(
						element,
						availableWidth,
						getHeightPercentBase(element),
					)
					: measureMath(layout, element);
				const margins = getLineMargins(element);
				noteLineOverlap(layout, element);
				leafNodes.push({
					type: "inline-block",
					node: element,
					boxModel: getBoxModel(element),
					marginLeft: margins.marginLeft,
					marginRight: margins.marginRight,
					contentWidth: box.width,
					contentHeight: box.height,
					sameFrom: -Infinity,
				});
				skipChildren = true;
			} else if (isAtomicInline(display)) {
				leafNodes.push(
					measureAtomicInline(
						layout,
						element,
						availableWidth,
						availableWidthMode,
					),
				);
				// The children were measured inside the box above.
				skipChildren = true;
			} else if (display === "inline") {
				if (hasInlineEdges(element)) {
					noteLineOverlap(layout, element);
					pushEdge(leafNodes, element, "start");
				}
			} else {
				// A block-level box broke the inline that holds it. The
				// fragments on either side are members of their own.
				break;
			}
		}
		cursor = flowNext(node, root, skipChildren);
		pushExitedEdges(leafNodes, node, cursor, root);
	}
}

// A run's leaves, its text with white space processed, and where its
// lines may break: the same at every width unless an atomic inline in it
// sizes against the width. A pass that measures a run more than once,
// as a table's min- and max-content probes do, splits it once, and each
// measure replays the style reads the split made, so it is invalidated
// as though it had read them itself.
interface SplitText {
	leafNodes: Leaf[];
	styleElement: Element;
	processedContent: ProcessedContent;
	breaks: ReturnType<typeof findBreakPoints>;
	nowrap: boolean;
	nowrapLeaf: boolean;
	wordBreak: string;
	overflowWrap: string;
}

interface SplitRun extends SplitText {
	// The part of the measure's log that holds the reads.
	reads: Array<Element | string>;
	readsFrom: number;
	readsTo: number;
}

function splitRun(
	layout: Layout,
	source: Box,
	width: number,
	widthSpace: AvailableSpace,
): SplitRun | null {
	const known = layout.splitRuns?.get(source);
	if (known !== undefined) {
		replayStyleReads(known.reads, known.readsFrom, known.readsTo);
		return known;
	}
	const log = getStyleReadLog();
	const readsFrom = log === null ? 0 : log.runStart;
	const split = readSplitRun(layout, source, width, widthSpace);
	const reads = log === null ? null : log.reads;
	if (split === null) {
		return null;
	}
	const run = {
		...split,
		reads: reads ?? [],
		readsFrom,
		readsTo: reads?.length ?? 0,
	};
	if (
		layout.inPass &&
		reads !== null &&
		run.leafNodes.every((leaf) => leaf.type !== "inline-block")
	) {
		(layout.splitRuns ??= new WeakMap()).set(source, run);
	}
	return run;
}

function readSplitRun(
	layout: Layout,
	source: Box,
	width: number,
	widthSpace: AvailableSpace,
): SplitText | null {
	// An `indefinite` request is indefinite (NaN), so percentages in
	// the content cannot resolve. Any definite request, an `shrink-to-fit` 0
	// included, resolves them.
	const leafNodes = collectLeafNodes(
		layout,
		source,
		widthSpace === "indefinite" ? NaN : width,
		widthSpace,
	);
	if (leafNodes.length === 0) {
		return null;
	}
	// Text properties come from what opens the box. A text node styles
	// from its flat-tree parent.
	const opener = source.head;
	const styleElement = getNodeType(opener) === opener.TEXT_NODE
		? flatParentElement(opener)!
		: (opener as Element);
	const {whiteSpace, wordBreak, overflowWrap} = getTextStyle(styleElement);
	const processedContent = processWhitespace(layout, leafNodes);
	const blockNowrap = isNowrap(
		getTextStyle(getLineBlock(source) ?? styleElement).whiteSpace,
	);
	const nowrapLeaf = hasNowrapLeaf(processedContent);
	const nowrap =
		blockNowrap && processedContent.items.every(({leafNode}) =>
			leafNode.type !== "text" || isNowrap(getWhiteSpace(leafNode.node)),
		);
	let breaks = findBreakPoints(
		processedContent,
		whiteSpace || "normal",
		nowrap,
	);
	if (!nowrap && (blockNowrap || nowrapLeaf)) {
		breaks = withoutBreaksInsideNowrap(processedContent, breaks);
	}
	// An <input> is one line, whatever its value holds.
	if (SEPARATOR.test(processedContent.text) && isInInput(styleElement)) {
		const {text} = processedContent;
		breaks = breaks.filter(({position}) =>
			position >= text.length || !SEPARATOR.test(text[position - 1]),
		);
	}
	return {
		leafNodes,
		styleElement,
		processedContent,
		breaks,
		nowrap,
		nowrapLeaf,
		wordBreak,
		overflowWrap,
	};
}

// The block that a run's lines are in.
function getLineBlock(source: Box): Element | null {
	return source.styledFrom ??
		(source.parent ? source.container : flatParentElement(source.head));
}

// A run's lines, the request they answered, and the part of the measure's
// log that holds the reads they were made from.
interface BrokenRun {
	lines: Lines;
	width: number;
	widthSpace: AvailableSpace;
	maxWidth: number;
	readsLineWidth: boolean;
	reads: Array<Element | string>;
	readsFrom: number;
	readsTo: number;
}

// The widths of a run's longest line with no room short, and with none to
// spare. The second is null until it is asked for.
interface ContentWidths {
	widest: number;
	narrowest: number | null;
}

// Breaks a run into lines. A pass asks for the same run at several widths,
// and one that has room for every line as it last broke breaks it the same.
// Only the last answer is kept, as an inline-block's own content is left laid
// out the way it was last measured.
function breakNodes(
	layout: Layout,
	source: Box,
	width: number,
	widthSpace: AvailableSpace,
	left = NaN,
	lineFloats: LineFloats | null = null,
): Lines {
	// A width of 0 is a real constraint, the min-content probe. Treated as
	// unlimited it returned max-content, making min-content zero
	// everywhere. A line fits the whole columns its box is drawn across,
	// since its pieces are drawn at whole columns too: a fraction of a
	// margin does not wrap the word after it, and a box 30.5 cells wide
	// drawn across 30 columns does not take a line of 31.
	const maxWidth = widthSpace === "indefinite"
		? Number.MAX_SAFE_INTEGER
		: width > 0 ? getDrawnColumns(left, width) + 0.4999 : width;
	const log = getStyleReadLog();
	if (!layout.inPass || log === null || lineFloats !== null) {
		layout.brokenRuns?.delete(source);
		return breakRun(layout, source, width, widthSpace, maxWidth, lineFloats);
	}
	const known = layout.brokenRuns?.get(source);
	const only = known?.lines.leaves.length === 1 ? known.lines.leaves[0] : null;
	if (
		known !== undefined &&
		((known.widthSpace === widthSpace &&
			Object.is(known.width, width) &&
			known.maxWidth === maxWidth) ||
			(known.lines.sameFrom <= maxWidth &&
				(widthSpace === "indefinite" || known.lines.sameFrom <= width)) ||
			(widthSpace === "definite" &&
				only !== null &&
				"type" in only &&
				only.type === "inline-block" &&
				only.sameAt === width))
	) {
		replayStyleReads(known.reads, known.readsFrom, known.readsTo);
		readsLineWidth ||= known.readsLineWidth;
		return known.lines.copy();
	}
	const readsFrom = log.runStart;
	const outerReadsWidth = readsLineWidth;
	readsLineWidth = false;
	const lines = breakRun(layout, source, width, widthSpace, maxWidth, null);
	if (!lines.wrapped && !readsLineWidth && !outerReadsWidth) {
		let sameFrom = lines.maxLineWidth;
		for (const leaf of lines.leaves) {
			if ("type" in leaf && leaf.type === "inline-block") {
				sameFrom = Math.max(sameFrom, leaf.sameFrom);
			}
		}
		lines.sameFrom = sameFrom;
	}
	if (log.reads !== null) {
		(layout.brokenRuns ??= new Map()).set(source, {
			lines,
			width,
			widthSpace,
			maxWidth,
			readsLineWidth,
			reads: log.reads,
			readsFrom,
			readsTo: log.reads.length,
		});
	}
	readsLineWidth ||= outerReadsWidth;
	return lines;
}

function breakRun(
	layout: Layout,
	source: Box,
	width: number,
	widthSpace: AvailableSpace,
	maxWidth: number,
	lineFloats: LineFloats | null,
): Lines {
	const split = splitRun(layout, source, width, widthSpace);
	if (split === null) {
		return new Lines();
	}
	const {
		styleElement,
		processedContent,
		breaks,
		nowrap,
		wordBreak,
		overflowWrap,
	} = split;

	// overflow-wrap: break-word does NOT shrink min-content (the word still
	// measures whole at the `shrink-to-fit` 0 probe), while anywhere and
	// break-all do. word-break: break-word is overflow-wrap: anywhere
	// whatever overflow-wrap says (css-text-3 §5.2).
	const breakAnywhere =
		!nowrap &&
		!split.nowrapLeaf &&
		(wordBreak === "break-all" ||
			wordBreak === "break-word" ||
			overflowWrap === "anywhere" ||
			(overflowWrap === "break-word" && maxWidth > 0));
	// The base direction is the block's the lines are in, not whatever
	// opens them (css-writing-modes-3 §2.4), unless the run is an item's own
	// box. Undeclared, the first strong character wins (UAX #9 §P2), which
	// is what makes an Arabic string in an undeclared <div> come out right.
	// That is how such a string usually arrives.
	const block = getLineBlock(source) ?? styleElement;
	const declared = getTextStyle(block).direction;
	const base: "ltr" | "rtl" = declared === "rtl"
		? "rtl"
		: declared === "ltr" ? "ltr" : getParagraphDirection(processedContent.text);

	const {lines, wrapped, height} = buildLines(
		layout,
		processedContent,
		breaks,
		maxWidth,
		breakAnywhere,
		block,
		base,
		widthSpace === "indefinite" ? null : lineFloats,
	);

	return new Lines(lines, processedContent.text, height, wrapped);
}

// A preserved tab advances to the next tab stop, measured in cells from
// the start of its line across every leaf on it (css-text-3 §5.2). Each
// space it becomes maps back to the tab's own data offset.
function expandTabRun(text: string, offsets: Int32Array | null, {
	tabSize,
	column,
	clusterWidths,
}: TabStops): {text: string; offsets: Int32Array; column: number} {
	const mapped: number[] = [];
	let expanded = "";
	let lineStart = 0;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (char === "\t") {
			column += clusterWidths.measure(expanded.slice(lineStart));
			const count = tabSize > 0 ? tabSize - (column % tabSize) : 0;
			for (let k = 0; k < count; k++) {
				expanded += " ";
				mapped.push(getDataOffset(offsets, i));
			}
			column += count;
			lineStart = expanded.length;
		} else {
			if (FORCED_BREAK.test(char)) {
				column = 0;
				lineStart = expanded.length + 1;
			}
			expanded += char;
			mapped.push(getDataOffset(offsets, i));
		}
	}
	column += clusterWidths.measure(expanded.slice(lineStart));
	return {text: expanded, offsets: Int32Array.from(mapped), column};
}

// Collapsing leaves already rendered their tabs as spaces, so only the
// preserving ones expand, at the column the leaves before them reached.
function expandTabs(
	items: ProcessedContent["items"],
	clusterWidths: ClusterWidths,
): string {
	let text = "";
	let column = 0;
	for (const item of items) {
		const leaf = item.leafNode;
		const start = text.length;
		let content = item.processedContent;
		if (content === undefined) {
			content = leaf.type === "br" ? "\n" : "\uFFFC";
		} else if (
			leaf.type === "text" &&
			content.includes("\t") &&
			isSpacePreserving(getWhiteSpace(leaf.node))
		) {
			const expanded = expandTabRun(content, item.dataOffsets ?? null, {
				tabSize: getTextTabSize(leaf.node),
				column,
				clusterWidths,
			});
			item.processedContent = expanded.text;
			item.dataOffsets = expanded.offsets;
			column = expanded.column;
			text += expanded.text;
			item.start = start;
			item.end = text.length;
			continue;
		}
		let newline = content.length - 1;
		while (newline >= 0 && !FORCED_BREAK.test(content[newline])) {
			newline--;
		}
		column = newline === -1
			? column + clusterWidths.measure(content)
			: clusterWidths.measure(content.slice(newline + 1));
		text += content;
		item.start = start;
		item.end = text.length;
	}
	return text;
}

function getTextTabSize(textNode: Text): number {
	return getTabSize(flatParentElement(textNode));
}

// Made once: a regular expression literal is a new object each time it
// runs, and this runs for every text node measured.
const LEADING_SPACES = /^[ \t\r\f]*/;
const TRAILING_SPACES = /[ \t\r\f]*$/;

function processWhitespace(
	layout: Layout,
	leafNodes: Leaf[],
): ProcessedContent {
	const items: ProcessedContent["items"] = [];
	let text = "";

	for (let leafIndex = 0; leafIndex < leafNodes.length; leafIndex++) {
		const leaf = leafNodes[leafIndex];
		const start = text.length;

		if (leaf.type === "text" && leaf.content) {
			const leafWhiteSpace = getWhiteSpace(leaf.node);
			const rendered = renderWhiteSpaceOffsets(
				getCharacterData(leaf.node),
				leafWhiteSpace,
			);
			let processed = rendered.text;
			let dataOffsets = rendered.offsets;

			// Boundary whitespace collapses only where this leaf's white-space
			// collapses at all. Under the preserving values a run of
			// single-space spans is as wide as it has spans.
			if (
				leafIndex > 0 &&
				processed.length > 0 &&
				!isSpacePreserving(leafWhiteSpace)
			) {
				// An inline box's edges do not separate its spaces from the
				// ones around it (css-text-3 §4.1.1).
				let prevItem: (typeof items)[number] | undefined;
				for (let i = items.length - 1; i >= 0 && prevItem === undefined; i--) {
					if (items[i].leafNode.type !== "edge") {
						prevItem = items[i];
					}
				}
				if (prevItem && prevItem.leafNode.type === "text") {
					// A space after a forced break opens its line, like one
					// after a space.
					const prevEndsWithSpace =
						prevItem.end > prevItem.start &&
						(text[prevItem.end - 1] === " " ||
							SEPARATOR.test(text[prevItem.end - 1]));
					const thisStartsWithSpace = processed[0] === " ";

					if (prevEndsWithSpace && thisStartsWithSpace) {
						processed = processed.substring(1);
						dataOffsets = shiftRenderedOffsets(
							dataOffsets,
							1,
							processed.length,
						);
					}
				} else if (prevItem?.leafNode.type === "br" && processed[0] === " ") {
					// A line a <br> opens starts on its content, not a space.
					processed = processed.substring(1);
					dataOffsets = shiftRenderedOffsets(dataOffsets, 1, processed.length);
				}
			}

			text += processed;

			items.push({
				leafNode: leaf,
				start,
				end: text.length,
				processedContent: processed,
				dataOffsets,
			});
		} else if (leaf.type === "br") {
			// Nor does the line it ends close on one.
			const prevItem = items.at(-1);
			const prevText = prevItem === undefined
				? undefined
				: prevItem.processedContent;
			if (
				prevItem !== undefined &&
				prevText !== undefined &&
				prevText.endsWith(" ") &&
				prevItem.end === text.length &&
				prevItem.leafNode.type === "text" &&
				!isSpacePreserving(getWhiteSpace(prevItem.leafNode.node))
			) {
				prevItem.processedContent = prevText.slice(0, -1);
				prevItem.dataOffsets = shiftRenderedOffsets(
					prevItem.dataOffsets ?? null,
					0,
					prevItem.processedContent.length,
				);
				prevItem.end--;
				text = text.slice(0, -1);
			}
			const at = text.length;
			text += "\n";
			items.push({leafNode: leaf, start: at, end: text.length});
		} else if (leaf.type === "inline-block" || leaf.type === "edge") {
			text += "\uFFFC";
			items.push({leafNode: leaf, start, end: text.length});
		}
	}

	if (text.includes("\t")) {
		text = expandTabs(items, layout.clusterWidths);
	}

	// The spaces a run opens and closes on sit at a line's edge, and
	// css-text-3 §4.1.1 removes them there.
	if (text.length > 0) {
		// A `pre` leaf keeps its own spaces and ONLY its own. Asking whether
		// anything in the run preserves spaces spared both edges, and
		// `   <b class="pre">x</b>` opened on a space no browser draws.
		let guardStart = text.length;
		let guardEnd = 0;
		for (let index = 0; index < items.length; index++) {
			const item = items[index];
			const leaf = item.leafNode;
			if (leaf.type === "text" && isSpacePreserving(getWhiteSpace(leaf.node))) {
				guardStart = Math.min(guardStart, item.start);
				guardEnd = Math.max(guardEnd, item.end);
			}
		}

		// Never the newline a <br> contributes. That is a forced break, and
		// trimming it dropped the blank line `<br>text` opens with.
		const leading = text.match(LEADING_SPACES)?.[0].length || 0;
		const trailing = text.match(TRAILING_SPACES)?.[0].length || 0;
		const trimStart = Math.min(leading, guardStart);
		const trimmedEnd = Math.max(text.length - trailing, guardEnd);

		if (trimStart > 0 || trimmedEnd < text.length) {
			text = text.slice(trimStart, trimmedEnd);

			// Each leaf's text is trimmed by exactly what its offsets moved.
			// Shifting the offsets alone sliced the untrimmed string at trimmed
			// positions, and "<br> abcdef" rendered " abcde".
			for (const item of items) {
				const clampedStart = Math.min(
					Math.max(item.start, trimStart),
					trimmedEnd,
				);
				const clampedEnd = Math.min(Math.max(item.end, trimStart), trimmedEnd);
				if (item.processedContent !== undefined) {
					item.processedContent = item.processedContent.slice(
						clampedStart - item.start,
						clampedEnd - item.start,
					);
					item.dataOffsets = shiftRenderedOffsets(
						item.dataOffsets ?? null,
						clampedStart - item.start,
						item.processedContent.length,
					);
				}
				item.start = clampedStart - trimStart;
				item.end = clampedEnd - trimStart;
			}
		}
	}

	const keepsEndSpaces = items.some((item) => {
		if (item.leafNode.type !== "text") {
			return false;
		}
		const whiteSpace = getWhiteSpace(item.leafNode.node);
		return whiteSpace === "pre" || whiteSpace === "break-spaces";
	});
	return {
		items,
		text,
		getPrefixWidths: getPrefixWidths(items, text, layout.clusterWidths),
		keepsEndSpaces,
	};
}

// `pre` keeps a line whole as `nowrap` does.
function isNowrap(whiteSpace: string): boolean {
	return whiteSpace === "nowrap" || whiteSpace === "pre";
}

// A box on a line is part of the text its parent styles.
function getLeafWhiteSpace(leaf: Leaf): string {
	return leaf.type === "text"
		? getWhiteSpace(leaf.node)
		: getTextStyle(flatParentElement(leaf.node)!).whiteSpace;
}

function hasNowrapLeaf(content: ProcessedContent): boolean {
	const items = content.items;
	for (let index = 0; index < items.length; index++) {
		if (isNowrap(getLeafWhiteSpace(items[index].leafNode))) {
			return true;
		}
	}
	return false;
}

// white-space applies to the text it styles, not to the line (css-text-3
// §5.1). A nowrap span keeps its own text whole, and the text around it
// still breaks, at the span's edges too.
function withoutBreaksInsideNowrap(
	content: ProcessedContent,
	breaks: BreakPoint[],
): BreakPoint[] {
	const nowrapAt = new Uint8Array(content.text.length);
	for (const {leafNode, start, end} of content.items) {
		if (isNowrap(getLeafWhiteSpace(leafNode))) {
			nowrapAt.fill(1, start, end);
		}
	}
	return breaks.filter(({position, required}) =>
		required ||
		position >= content.text.length ||
		!(nowrapAt[position - 1] === 1 && nowrapAt[position] === 1),
	);
}

function isInInput(element: Element): boolean {
	for (
		let current: Element | null = element;
		current !== null;
		current = flatParentElement(current)
	) {
		if (getHTMLLocalName(current) === "input") {
			return true;
		}
	}
	return false;
}

function findBreakPoints(
	content: ProcessedContent,
	whiteSpace: string,
	nowrap: boolean,
): BreakPoint[] {
	// A nowrap run still breaks where the content demands (a newline under
	// `pre`, a <br>). Dropping every break point collapsed a three-line pre
	// block onto one line.
	if (nowrap) {
		const forced = new Set<number>();
		if (whiteSpace === "pre" || whiteSpace === "pre-wrap") {
			for (let i = content.text.indexOf("\n"); i !== -1;) {
				forced.add(i + 1);
				i = content.text.indexOf("\n", i + 1);
			}
		}
		// U+2028, U+2029 and U+0085 force a break under every white-space.
		for (let i = 0; i < content.text.length; i++) {
			const code = content.text.charCodeAt(i);
			if (code === 0x2028 || code === 0x2029 || code === 0x85) {
				forced.add(i + 1);
			}
		}
		for (const item of content.items) {
			if (item.leafNode.type === "br" && item.end < content.text.length) {
				forced.add(item.end);
			}
		}
		return [
			...[...forced]
				.sort((a, b) => a - b)
				.map((position) => ({position, required: true})),
			{position: content.text.length, required: false},
		];
	}

	// The breaks are the text's, found without the edges. One falls after
	// the edges that close boxes and before those that open them, so each
	// edge stays on the line of the content it borders.
	const edges = content.items.filter((item) => item.leafNode.type === "edge");
	let text = content.text;
	let toContent: ((position: number) => number) | null = null;
	if (edges.length > 0) {
		const positions: number[] = [];
		text = "";
		let edge = 0;
		for (let i = 0; i < content.text.length; i++) {
			if (edge < edges.length && edges[edge].start === i) {
				edge++;
				continue;
			}
			positions.push(i);
			text += content.text[i];
		}
		positions.push(content.text.length);
		const opens = new Set(
			edges
				.filter((item) => (item.leafNode as EdgeLeaf).side === "start")
				.map((item) => item.start),
		);
		toContent = (position) => {
			let at = positions[position];
			while (at > 0 && opens.has(at - 1)) {
				at--;
			}
			return position === text.length ? content.text.length : at;
		};
	}

	const breaks: BreakPoint[] = [];
	forEachLineBreak(text, (at, required) => {
		breaks.push({position: toContent === null ? at : toContent(at), required});
	});

	return breaks;
}

function buildLines(
	layout: Layout,
	content: ProcessedContent,
	breaks: BreakPoint[],
	fullWidth: number,
	breakAnywhere: boolean,
	block: Element,
	base: "ltr" | "rtl" = "ltr",
	lineFloats: LineFloats | null = null,
): {lines: Line[]; wrapped: boolean; height: number} {
	const lines: Line[] = [];
	let wrapped = false;
	const blockRows = getTextStyle(block).lineHeightRows;
	const rowsByElement = new Map<Element, number>([[block, blockRows]]);
	let currentY = 0;
	let lineStart = 0;
	// Break positions ascend, so a line's candidates are a suffix of the
	// array. The cursor only moves forward.
	let cursor = 0;
	// The first required break at or after each index, so a line finds a
	// forced break in its span without walking the candidates.
	const nextRequired = new Int32Array(breaks.length + 1);
	nextRequired[breaks.length] = breaks.length;
	for (let i = breaks.length - 1; i >= 0; i--) {
		nextRequired[i] = breaks[i].required ? i : nextRequired[i + 1];
	}

	while (lineStart < content.text.length) {
		while (cursor < breaks.length && breaks[cursor].position <= lineStart) {
			cursor++;
		}

		// A line taller than a row is broken again against the floats beside
		// all of its rows, once.
		let queryRows = blockRows;
		let bestBreak: number;
		let lineNodes: Segment[];
		let lineHeight = 0;
		let textTop = 0;
		let leading = 0;
		let maxWidth: number;
		let lineLeft: number;
		let available: number;
		let bestBreakWidth: number;
		for (let attempt = 0; ; attempt++) {
			bestBreak = lineStart;

			// css2 §9.5: floats beside the line shorten it, and a line too short
			// for even its first unbreakable piece moves down until the piece
			// fits or no float is beside it.
			maxWidth = fullWidth;
			lineLeft = 0;
			available = NaN;
			if (lineFloats !== null && fullWidth > 0) {
				const columns = Math.floor(fullWidth);
				const firstEnd = cursor < breaks.length
					? breaks[cursor].position
					: content.text.length;
				const first = breakAnywhere
					? Math.min(1, measureText(content, lineStart, firstEnd))
					: measureText(
						content,
						lineStart,
						firstEnd - getHangingSpaces(content, lineStart, firstEnd),
					);
				for (let moves = 0; ; moves++) {
					if (!lineFloats.room(currentY, queryRows, columns)) {
						lineLeft = 0;
						available = NaN;
						maxWidth = fullWidth;
						break;
					}
					lineLeft = lineFloats.lineLeft;
					available = lineFloats.lineRight - lineFloats.lineLeft;
					maxWidth = available + 0.4999;
					if (first <= maxWidth && available > 0) {
						break;
					}
					const next = moves < MAX_FLOAT_MOVES
						? lineFloats.next(currentY, queryRows)
						: lineFloats.floats.lowest - lineFloats.top;
					if (!(next > currentY) || !Number.isFinite(next)) {
						break;
					}
					currentY = Math.ceil(next - 0.0001);
				}
			}

			// Widths rise with position. Bisect for the last fitting candidate.
			let low = cursor;
			let high = breaks.length - 1;
			let lastFitting = cursor - 1;
			while (low <= high) {
				const mid = (low + high) >> 1;
				const end = breaks[mid].position;
				const hang = getHangingSpaces(content, lineStart, end);
				if (measureText(content, lineStart, end - hang) <= maxWidth) {
					lastFitting = mid;
					low = mid + 1;
				} else {
					high = mid - 1;
				}
			}

			// A required break ends the line however much room is left.
			const required = nextRequired[cursor];
			const chosen = required <= lastFitting ? required : lastFitting;
			if (chosen >= cursor) {
				bestBreak = breaks[chosen].position;
			}

			// No break opportunity fits. The line takes the whole unbreakable unit
			// and overflows, as a browser lets a long word escape its box.
			if (bestBreak === lineStart && !breakAnywhere) {
				bestBreak = cursor < breaks.length
					? breaks[cursor].position
					: content.text.length;
			}

			if (bestBreak === lineStart) {
				let pos = lineStart + 1;
				while (pos <= content.text.length) {
					let crossesInlineBlock = false;
					for (let slot = 0; slot < content.items.length; slot++) {
						const item = content.items[slot];
						if (item.leafNode.type === "inline-block") {
							if (pos > item.start && pos < item.end) {
								pos = item.end;
								crossesInlineBlock = true;
								break;
							}
						}
					}

					if (crossesInlineBlock) {
						continue;
					}

					const width = measureText(content, lineStart, pos);
					if (width > maxWidth && pos > lineStart + 1) {
						pos--;
						break;
					}
					pos++;
				}
				bestBreak = Math.min(pos, content.text.length);
			}

			const hang = getHangingSpaces(content, lineStart, bestBreak);
			bestBreakWidth = measureText(content, lineStart, bestBreak - hang);
			lineNodes = getNodesInRange(
				content.items,
				lineStart,
				bestBreak,
				layout.clusterWidths,
			);
			const last = lineNodes[lineNodes.length - 1];
			if (hang > 0 && last?.leaf.type === "text") {
				last.width = Math.max(0, last.width - hang);
			}

			if (lineNodes.length > 0) {
				({lineHeight, textTop} = placeOnLine(layout, lineNodes));

				// css2 §10.8.1: a line is as tall as the line-height of its block
				// and of the text on it, with the leading split above and below.
				// The odd row goes below.
				let rows = blockRows;
				for (let slot = 0; slot < lineNodes.length; slot++) {
					const node = lineNodes[slot];
					if (node.leaf.type !== "text") {
						continue;
					}
					const element = flatParentElement(node.leaf.node);
					if (element === null) {
						continue;
					}
					let own = rowsByElement.get(element);
					if (own === undefined) {
						own = getTextStyle(element).lineHeightRows;
						rowsByElement.set(element, own);
					}
					rows = Math.max(rows, own);
				}
				leading = Math.max(0, rows - lineHeight);
			}
			if (
				lineFloats === null ||
				attempt > 0 ||
				lineNodes.length === 0 ||
				lineHeight + leading <= queryRows ||
				!lineFloats.room(
					currentY,
					lineHeight + leading,
					Math.floor(fullWidth),
				) ||
				(lineFloats.lineLeft === lineLeft &&
					lineFloats.lineRight - lineFloats.lineLeft === available)
			) {
				break;
			}
			queryRows = lineHeight + leading;
		}

		if (lineNodes.length > 0) {
			// Visual order here rather than at paint time, so hit-testing and
			// selection read the coordinates the user is looking at.
			const visualBase = toVisualLine(layout, lineNodes, bestBreakWidth, base);

			lines.push({
				segments: lineNodes,
				y: currentY + Math.floor(leading / 2),
				height: lineHeight,
				width: bestBreakWidth,
				textTop,
				left: lineLeft,
				available,
				visualBase,
			});

			currentY += lineHeight + leading;
		}

		if (
			bestBreak < content.text.length &&
			!FORCED_BREAK.test(content.text[bestBreak - 1])
		) {
			wrapped = true;
		}
		lineStart = bestBreak;
	}

	// A control of one line taller than the line holds it in the middle,
	// as a browser's does.
	if (lines.length === 1) {
		const spare = getControlRows(block) - currentY;
		if (spare > 0) {
			lines[0].y += Math.floor(spare / 2);
			currentY += spare;
		}
	}

	return {lines, wrapped, height: currentY};
}

const ONE_LINE_CONTROLS = new Set(["button", "input", "select"]);

// The rows a one-line control's own height leaves its line, or 0.
function getControlRows(element: Element): number {
	// A flex or grid control places its items itself.
	if (
		!ONE_LINE_CONTROLS.has(getHTMLLocalName(element) as string) ||
		hasItemChildren(getLayoutDisplay(element))
	) {
		return 0;
	}
	const height = getCellBlockSize(element, "height");
	const minHeight = getCellBlockSize(element, "min-height");
	const outer = Math.max(
		typeof height === "number" ? height : 0,
		typeof minHeight === "number" ? minHeight : 0,
	);
	const box = getBoxModel(element);
	return outer -
		box.paddingTop -
		box.paddingBottom -
		box.borderTopWidth -
		box.borderBottomWidth;
}

// css2 §10.8: each box on a line is placed by its vertical-align, text on
// the line's baseline and an atomic inline with its baseline on it, and
// the line is as tall as what reaches furthest above the baseline and
// below it. In whole rows: text is a row, with the baseline its bottom.
function placeOnLine(
	layout: Layout,
	segments: Segment[],
): {lineHeight: number; textTop: number} {
	let above = 1;
	let below = 0;
	const atomics: Array<{
		segment: Segment;
		height: number;
		baseline: number;
		align: string;
	}> = [];
	for (let index = 0; index < segments.length; index++) {
		const segment = segments[index];
		if (segment.leaf.type !== "inline-block") {
			continue;
		}
		const leaf = segment.leaf;
		const height = Math.round(
			leaf.contentHeight +
				leaf.boxModel.paddingTop +
				leaf.boxModel.paddingBottom +
				leaf.boxModel.borderTopWidth +
				leaf.boxModel.borderBottomWidth,
		);
		const align = getTextStyle(leaf.node).verticalAlign;
		// `middle` puts the box's middle on the text's row. Of two middle
		// rows it is the upper, as the middle of the text is below the
		// middle of its row (css2 §10.8.1).
		const baseline = align === "middle"
			? Math.max(1, Math.ceil(height / 2))
			: getAtomicBaseline(layout, leaf, height);
		atomics.push({segment, height, baseline, align});
		if (align !== "top" && align !== "bottom") {
			above = Math.max(above, baseline);
			below = Math.max(below, height - baseline);
		}
	}
	let lineHeight = above + below;
	for (const {height} of atomics) {
		lineHeight = Math.max(lineHeight, height);
	}
	for (const {segment, height, baseline, align} of atomics) {
		segment.height = height;
		segment.dy = align === "top"
			? 0
			: align === "bottom" ? lineHeight - height : above - baseline;
	}
	return {lineHeight, textTop: above - 1};
}

// The rows from an atomic inline's top through the row its baseline is
// the bottom of (css2 §10.8.1): an inline-table's, an inline-grid's or an
// inline-flex's first line, an inline-block's last when it shows its
// content past its edges, and otherwise, a replaced box's included, its
// bottom edge.
function getAtomicBaseline(
	layout: Layout,
	leaf: InlineBlockLeaf,
	height: number,
): number {
	const element = leaf.node;
	const display = getLayoutDisplay(element);
	const first =
		display === "inline-table" ||
		display === "inline-grid" ||
		display === "inline-flex";
	if (
		isReplacedBox(element) ||
		(!first &&
			(getComputedValue(element, "overflow-x") !== "visible" ||
				getComputedValue(element, "overflow-y") !== "visible"))
	) {
		return height;
	}
	const inset = leaf.boxModel.borderTopWidth + leaf.boxModel.paddingTop;
	const context = layout.boxes.get(element)?.independentFormattingContext;
	const line = context
		? getLineInTree(layout, context, first)
		: leaf.breakResult === undefined || leaf.breakResult.count === 0
		? null
		: leaf.breakResult.getY(first ? 0 : leaf.breakResult.count - 1);
	return line === null
		? height
		: Math.min(height, Math.max(1, Math.round(inset + line + 1)));
}

// The top of the first or last line laid out in a tree, from its root's
// top, depth first through the boxes in flow.
function getLineInTree(
	layout: Layout,
	node: LayoutNode,
	first: boolean,
): number | null {
	const children = first ? node.children : [...node.children].reverse();
	for (const child of children) {
		if (
			child.style.displayType === "none" ||
			child.style.positionType === "absolute" ||
			child.style.positionType === "fixed"
		) {
			continue;
		}
		const lines = child.measure === null
			? undefined
			: getMeasuredLines(layout, child);
		const line = lines !== undefined && lines.count > 0
			? lines.getY(first ? 0 : lines.count - 1) +
				child.style.border.top +
				child.result.padding.top
			: getLineInTree(layout, child, first);
		if (line !== null) {
			return child.snappedTop + line;
		}
	}
	return null;
}

// The rows a line-height asks for: as many as it is times the text's font
// size, rounded down, and at least one. A terminal draws every glyph one row
// tall whatever its size, so the ratio is what carries the spacing the
// author set: 1.5 is one row and 2 is two, at any font size and any cell.
// One that resolves to no length (normal, or a font size the engine cannot
// measure) is one row.
function getLineHeightRows(value: string, fontSizeValue: string): number {
	const fontSize = CSSValues.parsePixels(fontSizeValue) ?? NaN;
	const length = CSSValues.parseUnitValue(value);
	const ratio =
		CSSValues.parseCSSNumber(value) ??
		(typeof length === "number" ? length / fontSize : NaN);
	return ratio >= 2 && Number.isFinite(ratio) ? Math.floor(ratio) : 1;
}

// css-text-3 §4.1.3: the spaces that end a line hang, so they neither keep
// it from fitting nor count toward its width or its last segment's. They
// stay in the segment's data range, where the caret and selection walk.
// `pre` and `break-spaces` keep theirs. A line of nothing but spaces keeps
// one, so it still has a box.
function getHangingSpaces(
	content: ProcessedContent,
	start: number,
	end: number,
): number {
	let count = 0;
	while (end - count - 1 > start && content.text[end - count - 1] === " ") {
		count++;
	}
	if (count === 0 || !content.keepsEndSpaces) {
		return count;
	}
	for (const item of content.items) {
		if (
			item.leafNode.type === "text" &&
			item.start < end &&
			item.end > end - count
		) {
			const whiteSpace = getWhiteSpace(item.leafNode.node);
			if (whiteSpace === "pre" || whiteSpace === "break-spaces") {
				return 0;
			}
		}
	}
	return count;
}

function measureText(
	content: ProcessedContent,
	start: number,
	end: number,
): number {
	return content.getPrefixWidths[end] - content.getPrefixWidths[start];
}

// Both halves are needed. Each segment's characters reorder (bidi.ts,
// through text.ts), and in an RTL paragraph the segments mirror across the
// line.
// Reordering stays within each leaf. Whole-line reordering would merge
// and re-split segments, losing the leaf identity painting, hit-testing
// and selection key on.
function someSegmentHasRTL(segments: Segment[]): boolean {
	for (let index = 0; index < segments.length; index++) {
		if (hasRTL(segments[index].processedText)) {
			return true;
		}
	}
	return false;
}

function toVisualLine(
	layout: Layout,
	segments: Segment[],
	lineWidth: number,
	base: "ltr" | "rtl",
): "ltr" | "rtl" | null {
	if (layout.terminalReordersText) {
		return null;
	}
	// The common case pays one scan.
	if (base === "ltr" && !someSegmentHasRTL(segments)) {
		return null;
	}

	for (const segment of segments) {
		if (segment.leaf.type === "text") {
			segment.processedText = toVisualOrder(segment.processedText, base);
		}
	}

	if (base === "rtl") {
		for (const segment of segments) {
			segment.x = lineWidth - segment.x - segment.width;
			// Shaping is not length-preserving (a lam-alef pair collapses into
			// one glyph). Pin the RIGHT edge, the RTL flush edge, and let the
			// spare cell fall on the left, where an RTL reader expects ragged.
			if (segment.leaf.type === "text") {
				const shaped = layout.clusterWidths.measure(segment.processedText);
				const delta = segment.width - shaped;
				if (delta > 0) {
					segment.x += delta;
					segment.width = shaped;
				}
			}
		}
	}
	return base;
}

// justify is not implemented. It would redistribute space during
// breaking, not shift an already-broken line.
export function getLineAlignOffset(
	container: Element | null,
	containerWidth: number | undefined,
	lineWidth: number,
): number {
	if (!container || containerWidth === undefined) {
		return 0;
	}
	const {direction, textAlign} = getTextStyle(container);
	const rtl = direction === "rtl";
	// A line too long for its box is start-aligned, whatever text-align
	// says, and overflows at its end edge (css-text-3 §7.1). In a
	// right-to-left paragraph that edge is the left.
	// Whole cells: a line starts at a column. Centered, the odd cell goes
	// before the line.
	if (lineWidth > containerWidth) {
		return rtl ? Math.round(containerWidth - lineWidth) : 0;
	}
	const align = CSSValues.getLineAlignment(textAlign);
	if (align === "center") {
		return Math.max(0, Math.round((containerWidth - lineWidth) / 2));
	}
	if (align === "right") {
		return Math.max(0, Math.round(containerWidth - lineWidth));
	}
	if (align === "left") {
		return 0;
	}
	// `start` and `end` name the reading direction's ends, trading sides
	// in an RTL paragraph. An undeclared alignment is `start`.
	const atRightEdge = align === "end" ? !rtl : rtl;
	return atRightEdge ? Math.max(0, Math.round(containerWidth - lineWidth)) : 0;
}

// Added on top of text-align's offset rather than shrinking the line
// box as a browser would. Indent with center/right is rare enough not
// to matter.
export function getLineIndent(
	isFirstLine: boolean,
	container: Element | null,
	containerWidth: number | undefined,
): number {
	if (!isFirstLine || !container) {
		return 0;
	}
	const parsed = toCellLength(
		CSSValues.parseUnitValue(getTextStyle(container).textIndent),
		false,
		container,
	);
	if (parsed === null) {
		return 0;
	}
	if (typeof parsed === "number") {
		return parsed;
	}
	return containerWidth === undefined
		? 0
		: CSSValues.resolvePercentage(parsed, containerWidth);
}

function findInlineBlockSegment(
	lines: Lines,
	element: Element,
): {line: number; segment: number; leaf: InlineBlockLeaf} | null {
	for (let line = 0; line < lines.count; line++) {
		const end = lines.getEnd(line);
		for (let segment = lines.getStart(line); segment < end; segment++) {
			const leaf = lines.getInlineBlock(segment);
			if (leaf?.node === element) {
				return {line, segment, leaf};
			}
		}
	}
	return null;
}

// Where a line's boxes start across its container: past the floats on
// its left, text-align's offset within the room they leave, and the first
// line's indent, as the painter places them.
export function getLineStart(
	container: Element | null,
	lines: Lines,
	line: number,
): number {
	const available = lines.getAvailable(line);
	return (
		lines.getLeft(line) +
		getLineAlignOffset(
			container,
			Number.isNaN(available) ? lines.containerWidth : available,
			lines.getLineWidth(line),
		) +
		getLineIndent(line === 0, container, lines.containerWidth)
	);
}

// The element whose scroll offsets a box carries as its own: any but html
// and body, whose scroll is the document's and is applied once at paint.
function getScrollOwner(node: LayoutNode): Element | null {
	const owner = node.owner as Node | undefined;
	if (!owner || getNodeType(owner) !== owner.ELEMENT_NODE) {
		return null;
	}
	const element = owner as Element;
	return isRootBox(element) ? null : element;
}

function scrollsContent(node: LayoutNode): boolean {
	const element = getScrollOwner(node);
	return element !== null && isScrollContainer(element);
}

// A sticky box is laid out in flow and then moved, as far as the box it
// flows in allows, to keep its insets against the scrollport of the
// nearest scroller above it, or against the viewport when there is none.
function getStickyShift(
	layout: Layout,
	node: LayoutNode,
): {x: number; y: number} {
	const parent = node.parent;
	if (parent === null) {
		return {x: 0, y: 0};
	}
	// The box's position in the scroller's own coordinates, carrying the
	// shifts of the sticky boxes between.
	let x = 0;
	let y = 0;
	let scroller: LayoutNode | null = null;
	let current = node;
	for (; current.parent !== null; current = current.parent) {
		x += current.snappedLeft;
		y += current.snappedTop;
		if (current !== node && current.style.positionType === "sticky") {
			const shift = getStickyShift(layout, current);
			x += shift.x;
			y += shift.y;
		}
		if (scrollsContent(current.parent)) {
			scroller = current.parent;
			break;
		}
	}
	// Past an inline-block's own root the walk goes on from the
	// inline-block, which places the root's rows in its own frame. Both it
	// and the scroller are read where they are drawn, and the scroller's
	// own offset undone, so the position counts as the scroller's do. The
	// inline-block can be the scroller itself.
	let crossedScroller: Element | null = null;
	let crossedRect: DOMRect | null = null;
	if (scroller === null && current !== layout.initialBlock) {
		const host = contextHosts.get(current);
		const hostRect = host === undefined ? null : layout.getRect(host);
		if (host === undefined || hostRect === null) {
			return {x: 0, y: 0};
		}
		const hostBox = getBoxModel(host);
		x += hostRect.x + hostBox.borderLeftWidth + hostBox.paddingLeft;
		y += hostRect.y + hostBox.borderTopWidth + hostBox.paddingTop;
		for (
			let outer: Element | null = host;
			outer !== null;
			outer = flatParentElement(outer)
		) {
			if (isScrollContainer(outer) && !isRootBox(outer)) {
				crossedRect = layout.getRect(outer);
				crossedScroller = crossedRect === null ? null : outer;
				break;
			}
		}
		if (crossedScroller !== null) {
			x -= crossedRect!.x;
			y -= crossedRect!.y;
			if (crossedScroller !== host) {
				x += getScrollOffset(crossedScroller, "left");
				y += getScrollOffset(crossedScroller, "top");
			}
		}
	}
	let portLeft: number;
	let portTop: number;
	let portWidth: number;
	let portHeight: number;
	if (crossedScroller !== null) {
		const box = getBoxModel(crossedScroller);
		portLeft =
			(box.borderLeftWidth || 0) + getScrollOffset(crossedScroller, "left");
		portTop =
			(box.borderTopWidth || 0) + getScrollOffset(crossedScroller, "top");
		portWidth =
			crossedRect!.width -
			(box.borderLeftWidth || 0) -
			(box.borderRightWidth || 0);
		portHeight =
			crossedRect!.height -
			(box.borderTopWidth || 0) -
			(box.borderBottomWidth || 0);
	} else if (scroller === null) {
		// CSS pixels: a whole number of cells.
		const window = layout.window;
		const cell = getCellSize(window.document);
		// The viewport stays put under what is in a fixed box.
		const fixed = layout.isInFixedSpace(node.owner as Element);
		portLeft = fixed ? 0 : window.scrollX / cell.width;
		portTop = fixed ? 0 : window.scrollY / cell.height;
		portWidth = layout.initialBlock.snappedWidth;
		portHeight = layout.initialBlock.style.height.value;
	} else {
		const element = scroller.owner as Element;
		const box = getBoxModel(element);
		portLeft = (box.borderLeftWidth || 0) + getScrollOffset(element, "left");
		portTop = (box.borderTopWidth || 0) + getScrollOffset(element, "top");
		portWidth =
			scroller.snappedWidth -
			(box.borderLeftWidth || 0) -
			(box.borderRightWidth || 0);
		portHeight =
			scroller.snappedHeight -
			(box.borderTopWidth || 0) -
			(box.borderBottomWidth || 0);
	}
	// The box the sticky one flows in bounds the shift: its content box,
	// or everything it scrolls when it is the scroller itself.
	const parentX = x - node.snappedLeft;
	const parentY = y - node.snappedTop;
	const owner = parent.owner as Node | undefined;
	const edges = owner && getNodeType(owner) === owner.ELEMENT_NODE
		? getBoxModel(owner as Element)
		: null;
	let left = parentX + (edges?.borderLeftWidth || 0);
	let top = parentY + (edges?.borderTopWidth || 0);
	let right = parentX + parent.snappedWidth - (edges?.borderRightWidth || 0);
	let bottom = parentY + parent.snappedHeight - (edges?.borderBottomWidth || 0);
	const scrolled = parent === scroller
		? layout.getScrollExtent(owner as Element)
		: crossedScroller !== null && contextHosts.get(parent) === crossedScroller
			? layout.getScrollExtent(crossedScroller)
			: null;
	if (scrolled !== null) {
		if (parent !== scroller) {
			const {paddingLeft, paddingTop} = getBoxModel(crossedScroller!);
			left -= paddingLeft;
			top -= paddingTop;
		}
		right = left + scrolled.width;
		bottom = top + scrolled.height;
	} else {
		left += edges?.paddingLeft || 0;
		top += edges?.paddingTop || 0;
		right -= edges?.paddingRight || 0;
		bottom -= edges?.paddingBottom || 0;
	}
	return {
		x: stickyShiftAlong(
			x,
			node.snappedWidth,
			portLeft,
			portWidth,
			left,
			right,
			resolveValue(node.style.position.left, portWidth),
			resolveValue(node.style.position.right, portWidth),
		),
		y: stickyShiftAlong(
			y,
			node.snappedHeight,
			portTop,
			portHeight,
			top,
			bottom,
			resolveValue(node.style.position.top, portHeight),
			resolveValue(node.style.position.bottom, portHeight),
		),
	};
}

// The start inset pushes the box down the axis, the end inset pulls it
// back, and neither takes it past the container's edges.
function stickyShiftAlong(
	position: number,
	size: number,
	portStart: number,
	portSize: number,
	containerStart: number,
	containerEnd: number,
	startInset: number,
	endInset: number,
): number {
	let shift = 0;
	if (!Number.isNaN(startInset)) {
		const wanted = portStart + startInset;
		if (position < wanted) {
			shift = Math.min(wanted - position, containerEnd - (position + size));
		}
	}
	if (!Number.isNaN(endInset)) {
		const wanted = portStart + portSize - endInset - size;
		if (position + shift > wanted) {
			shift = Math.max(wanted - position, containerStart - position);
		}
	}
	return Math.round(shift);
}

// A scroller or a sticky box that moves the boxes it contains.
interface Mover {
	scroller: Element | null;
	sticky: LayoutNode | null;
	outer: Mover | null;
}

// What moves a box when something scrolls. The scrollers in its containing
// block chain move it by their scroll offsets, and a sticky box in that
// chain, itself included, is shifted to hold its insets. An in-flow box is
// contained by its parent, so every ancestor is in the chain. An absolute
// box is contained by the nearest positioned or containing ancestor, so the
// scrollers below that leave it alone. A fixed box is contained by the
// viewport, so none of them move it. `known` has the answers for the boxes
// already asked about.
function getMovers(
	layout: Layout,
	node: LayoutNode,
	known: Map<LayoutNode, Mover | null>,
): Mover | null {
	let movers = known.get(node);
	if (movers !== undefined) {
		return movers;
	}
	const type: PositionType = node.style.positionType;
	let next: LayoutNode | null = type === "fixed" ? null : node.parent;
	if (type === "absolute") {
		while (
			next !== null && next.parent !== null && !isContainingBlock(next.style)
		) {
			next = next.parent;
		}
	}
	movers = null;
	if (next !== null) {
		const addScroller = (element: Element): void => {
			if (isScrollContainer(element) && !isRootBox(element)) {
				movers = {scroller: element, sticky: null, outer: movers ?? null};
			}
		};
		// An inline-block scrolls what is under its own root.
		const owner = contextHosts.get(next) ?? next.owner as Node | undefined;
		// A positioned box on a line has no node to hang an absolute box from, so
		// that hangs further out. What moves the box on the line moves it too.
		const crossed: Element[] = [];
		let block = type === "absolute"
			? getContainingElement(node.owner as Element)
			: null;
		while (
			block !== null && block !== owner && getPosition(block) !== "fixed"
		) {
			crossed.push(block);
			block = getPosition(block) === "absolute"
				? getContainingElement(block)
				: flatParentElement(block);
		}
		if (block === null || block === owner) {
			movers = getMovers(layout, next, known);
			if (owner && getNodeType(owner) === owner.ELEMENT_NODE) {
				addScroller(owner as Element);
			}
		}
		for (const element of crossed) {
			addScroller(element);
			const sticky = layout.nodeMap.get(element);
			if (sticky !== undefined && getPosition(element) === "sticky") {
				movers = {scroller: null, sticky, outer: movers};
			}
		}
	}
	if (type === "sticky") {
		movers = {scroller: null, sticky: node, outer: movers};
	}
	known.set(node, movers);
	return movers;
}

// How far scrolling moves a box from where it is laid out.
function getScrollShift(
	layout: Layout,
	layoutNode: LayoutNode,
): {x: number; y: number} {
	const known = layout.inPass ? new Map() : (layout.movers ??= new Map());
	const movers = getMovers(layout, layoutNode, known);
	if (import.meta.litest) {
		const fresh = getMovers(layout, layoutNode, new Map());
		for (
			let kept = movers, made = fresh;
			kept !== made;
			kept = kept.outer, made = made.outer
		) {
			if (
				kept === null ||
				made === null ||
				kept.scroller !== made.scroller ||
				kept.sticky !== made.sticky
			) {
				throw createInvariantError("A box kept what moved it before");
			}
		}
	}
	let x = 0;
	let y = 0;
	for (let mover = movers; mover !== null; mover = mover.outer) {
		if (mover.sticky !== null) {
			const shift = getStickyShift(layout, mover.sticky);
			x += shift.x;
			y += shift.y;
		} else {
			x -= getScrollOffset(mover.scroller!, "left");
			y -= getScrollOffset(mover.scroller!, "top");
		}
	}
	return {x, y};
}

// Document-space geometry: the layout position under what scrolling has
// done to it. Applied in this one function so paint, getRect,
// hit-testing and Range geometry all inherit it at once. In whole cells,
// or, for a solve still running, as layout writes it and without scrolling,
// which doesn't change a layout.
function getAbsolutePosition(
	layout: Layout,
	layoutNode: LayoutNode,
	solving = false,
): {x: number; y: number} {
	let x = 0;
	let y = 0;
	for (
		let current: LayoutNode | null = layoutNode;
		current;
		current = current.parent
	) {
		x += solving ? current.result.left : current.snappedLeft;
		y += solving ? current.result.top : current.snappedTop;
	}
	if (solving) {
		return {x, y};
	}
	const shift = getScrollShift(layout, layoutNode);
	return {x: x + shift.x, y: y + shift.y};
}

function getBreakResultTextIndex(
	layout: Layout,
	breakResult: Lines,
): Map<Node, TextFragmentEntry[]> {
	let index = layout.rectTextIndices.get(breakResult);
	if (index) {
		return index;
	}
	index = new Map();
	let ord = 0;
	// `within` is the line of the run that an inline-block's own lines are on.
	const visit = (lines: Lines, baseX: number, within: number | null): void => {
		for (let line = 0; line < lines.count; line++) {
			const end = lines.getEnd(line);
			for (let segment = lines.getStart(line); segment < end; segment++) {
				const x = lines.getX(segment);
				const block = lines.getInlineBlock(segment);
				if (block !== null) {
					if (block.breakResult !== undefined) {
						visit(
							block.breakResult,
							baseX + x + block.boxModel.paddingLeft,
							within ?? line,
						);
					}
					continue;
				}
				const node = lines.getNode(segment);
				const edge = lines.getEdge(segment);
				let entries = index!.get(node);
				if (!entries) {
					index!.set(node, (entries = []));
				}
				entries.push({
					line: within ?? line,
					x: baseX + x,
					column: x,
					width: lines.getWidth(segment),
					startOffset: lines.getDataStart(segment),
					endOffset: lines.getDataEnd(segment),
					visualBase: edge === null && lines.getType(segment) === "text"
						? lines.getVisualBase(line)
						: null,
					ord: ord++,
					edge: edge ?? undefined,
				});
			}
		}
	};
	visit(breakResult, 0, null);
	layout.rectTextIndices.set(breakResult, index);
	return index;
}

// Children are probed in REVERSE tree order (last-painted wins).
// Children that paint in a layer are skipped. Their context probes them.
function hitTestInFlow(
	layout: Layout,
	element: Element,
	x: number,
	y: number,
	layerRoot = false,
	// Paint extents are unscrolled document rows, so only an unscrolled
	// element culls by them. A box in flow scrolls with its parent.
	unscrolledAbove = scrolledAncestorRows(layout, element) === 0,
): Element | null {
	if (getNodeType(element) !== 1) {
		return null;
	}
	if (getComputedValue(element, "display") === "none") {
		return null;
	}
	// A display:contents element has no box to contain the point, and a
	// broken inline covers only its fragments, so neither gates the
	// descent.
	const boxless = isDisplayContents(element);
	let contained = false;
	if (!boxless) {
		// The paint extent says whether any row of the subtree is at the point,
		// and costs far less than the rects. A box measured on a line is covered
		// by the line's extent, but for one that relative positioning moves, or
		// an inline that may hold one. With no extent counted in document rows,
		// nothing is ruled out.
		const isSplit = isSplitAroundBlock(element);
		if (unscrolledAbove && !isSplit) {
			const node =
				getLayoutNode(layout, element) ??
				(getLayoutDisplay(element) !== "inline" &&
					getPosition(element) !== "relative"
					? getBox(layout, element)?.layoutNode
					: undefined);
			const extent = node ? paintExtent(node, layout.initialBlock) : undefined;
			if (extent !== undefined && (y < extent.top || y >= extent.bottom)) {
				return null;
			}
		}
		try {
			contained = isPointInRects(x, y, layout.getRects(element));
		} catch (_err) {
			return null;
		}
		// A box that does not clip may have a child lying outside it, which
		// the pointer can still reach.
		if (
			!contained &&
			!isSplit &&
			(getUsedOverflow(element, "x") !== "visible" ||
				getUsedOverflow(element, "y") !== "visible")
		) {
			return null;
		}
	}
	const unscrolled =
		unscrolledAbove &&
		(getScrollOffset(element, "top") === 0 || isRootBox(element));
	// Floats paint over the blocks of their formatting context, or of the
	// layer they paint in, so they take the point first.
	const context = boxless ? undefined : getContainerLayoutNode(layout, element);
	if (
		context !== undefined &&
		((context.floats !== null && context.floats.count > 0) ||
			(layerRoot && context.floatCount !== 0))
	) {
		const hit = hitTestFloats(layout, element, x, y, unscrolled);
		if (hit) {
			return hit;
		}
	}
	// A plain vertical stack knows which children reach the row, so a
	// long list is not walked whole for every pointer move.
	const candidates = contained && isOnClippingEdge(layout, element, x, y)
		? []
		: unscrolled
		? getVisibleChildren(layout, element, y, y + 1) ??
			getChildrenOnRow(layout, element, y)
		: null;
	const children: Element[] = [];
	for (const child of candidates ?? flowContent(element)) {
		if (getNodeType(child) !== 1) {
			continue;
		}
		if (hoistedToLayer(layout, child as Element)) {
			continue;
		}
		children.push(child as Element);
	}
	for (let i = children.length - 1; i >= 0; i--) {
		const hit = hitTestInFlow(layout, children[i], x, y, false, unscrolled);
		if (hit) {
			return hit;
		}
	}
	// pointer-events: none lets the point through to what is behind, while
	// a descendant that sets it back to auto still takes it. So does a box
	// that is not visible, and a visible descendant of it.
	return contained &&
		getComputedValue(element, "pointer-events") !== "none" &&
		getComputedValue(element, "visibility") === "visible"
		? element
		: null;
}

// The floats of a formatting context, last painted first, through the
// blocks and inline boxes that join it.
function hitTestFloats(
	layout: Layout,
	element: Element,
	x: number,
	y: number,
	unscrolled: boolean,
): Element | null {
	const content = flowContent(element);
	for (let index = content.length - 1; index >= 0; index--) {
		const child = content[index];
		if (
			getNodeType(child) !== child.ELEMENT_NODE ||
			hoistedToLayer(layout, child as Element)
		) {
			continue;
		}
		const childElement = child as Element;
		if (getFloatType(childElement) !== "none") {
			const hit = hitTestInFlow(layout, childElement, x, y, false, unscrolled);
			if (hit) {
				return hit;
			}
			continue;
		}
		const node = layout.nodeMap.get(childElement);
		if (node !== undefined) {
			if (
				node.style.blockFormattingContext ||
				node.measure !== null ||
				node.floatCount === 0
			) {
				continue;
			}
			const extent = unscrolled
				? paintExtent(node, layout.initialBlock)
				: undefined;
			if (extent !== undefined && (y < extent.top || y >= extent.bottom)) {
				continue;
			}
		} else if (getLayoutDisplay(childElement) !== "inline") {
			continue;
		}
		const hit = hitTestFloats(layout, childElement, x, y, unscrolled);
		if (hit) {
			return hit;
		}
	}
	return null;
}

// Whether a point in a box that clips is outside what it shows: on its
// border, where what it holds is cut away and the box itself is hit.
function isOnClippingEdge(
	layout: Layout,
	element: Element,
	x: number,
	y: number,
): boolean {
	const overflowX = getUsedOverflow(element, "x");
	const overflowY = getUsedOverflow(element, "y");
	if (!isClippingOverflow(overflowX) && !isClippingOverflow(overflowY)) {
		return false;
	}
	const clip = getOverflowClipRect(
		element,
		layout.getRect(element),
		overflowX,
		overflowY,
		null,
	);
	return clip !== null &&
		!(x >= clip.left && x < clip.right && y >= clip.top && y < clip.bottom);
}

// Where a node starts in the tree of `root` while that is being solved. A node
// in an atomic inline's own tree is reached through the line that holds the
// inline.
function getSolvingOrigin(
	layout: Layout,
	node: LayoutNode,
	root: LayoutNode,
): {x: number; y: number} | null {
	const origin = getAbsolutePosition(layout, node, true);
	const ownRoot = getLayoutRoot(node);
	if (ownRoot === root) {
		return origin;
	}
	const host = contextHosts.get(ownRoot);
	const hostNode = host === undefined ? undefined : layout.nodeMap.get(host);
	if (host !== undefined && hostNode !== undefined) {
		const hostOrigin = getSolvingOrigin(layout, hostNode, root);
		const box = getBoxModel(host);
		return hostOrigin === null
			? null
			: {
				x: origin.x + hostOrigin.x + box.borderLeftWidth + box.paddingLeft,
				y: origin.y + hostOrigin.y + box.borderTopWidth + box.paddingTop,
			};
	}
	const content = host === undefined
		? null
		: getAtomicContent(layout, host, root);
	return content === null
		? null
		: {x: origin.x + content.x, y: origin.y + content.y};
}

// Whether the lines in the box are kept in the line that holds it.
function isLaidOutInLine(layout: Layout, container: Element): boolean {
	return isAtomicInline(getLayoutDisplay(container)) &&
		!layout.nodeMap.has(container) &&
		!layout.boxes.get(container)?.independentFormattingContext;
}

// The lines of the container that hold the node, and where they start in the
// tree of `root`.
function getSolvedLines(
	layout: Layout,
	container: Element,
	node: Node,
	root: LayoutNode,
): {x: number; y: number; lines: Lines | null} | null {
	if (isLaidOutInLine(layout, container)) {
		return getAtomicContent(layout, container, root);
	}
	const run = getEntryIn(getContainerBox(layout, container), container, node);
	if (run?.kind !== "anonymous" || !run.layoutNode || !run.fragments) {
		return null;
	}
	const origin = getSolvingOrigin(layout, run.layoutNode, root);
	return origin && {...origin, lines: run.fragments};
}

// Where the content of an atomic inline starts in the tree of `root`, and its
// lines, where it has no tree of its own.
function getAtomicContent(
	layout: Layout,
	host: Element,
	root: LayoutNode,
): {x: number; y: number; lines: Lines | null} | null {
	const container = getRunContainer(layout, host);
	if (container === null) {
		return null;
	}
	const around = getSolvedLines(layout, container, host, root);
	const lines = around?.lines;
	const placed = lines ? findInlineBlockSegment(lines, host) : null;
	if (!around || !lines || placed === null) {
		return null;
	}
	const {line, segment, leaf} = placed;
	const {boxModel} = leaf;
	return {
		x:
			around.x +
			getLineStart(container, lines, line) +
			lines.getX(segment) +
			boxModel.borderLeftWidth +
			boxModel.paddingLeft,
		y:
			around.y +
			lines.getY(line) +
			lines.getDY(segment) +
			boxModel.borderTopWidth +
			boxModel.paddingTop,
		lines: leaf.breakResult ?? null,
	};
}

// CSS 2 §10.3.7, read from the flow the box left: after the previous
// box of a block container, or at the inline position in the line it
// would have joined. Called during the containing block's layout, so its own offset
// is not final, but it appears in both sums and cancels in the
// difference.
function getStaticPosition(
	layout: Layout,
	element: Element,
	containingBlock: LayoutNode,
	width: number,
	height: number,
): ReturnType<NonNullable<LayoutNode["staticPosition"]>> {
	const container = getRunContainer(layout, element);
	if (!container) {
		return null;
	}
	const root = getLayoutRoot(containingBlock);
	if (isLaidOutInLine(layout, container)) {
		const content = getAtomicContent(layout, container, root);
		if (content === null) {
			return null;
		}
		const origin = getAbsolutePosition(layout, containingBlock, true);
		const cursor = getCursorBefore(content.lines, container, element);
		return {
			left: content.x - origin.x + cursor.x,
			top: content.y - origin.y + cursor.y,
			across: "start",
		};
	}
	const containerNode = getContainerLayoutNode(layout, container);
	if (!containerNode) {
		return null;
	}

	const origin = getSolvingOrigin(
		layout,
		containerNode,
		getLayoutRoot(containingBlock),
	);
	if (origin === null) {
		return null;
	}
	const containingOrigin = getAbsolutePosition(layout, containingBlock, true);
	const offsetLeft = origin.x - containingOrigin.x;
	const offsetTop = origin.y - containingOrigin.y;
	if (hasItemChildren(getLayoutDisplay(container))) {
		const position = getItemStaticPosition(
			containerNode,
			width,
			height,
			layout.nodeMap.get(element)!.style,
			containerNode === containingBlock,
		);
		return {
			left: offsetLeft + position.left,
			top: offsetTop + position.top,
			across: position.across,
		};
	}
	const contentLeft =
		containerNode.style.border.left + containerNode.result.padding.left;
	const contentTop =
		containerNode.style.border.top + containerNode.result.padding.top;

	const box = getContainerBox(layout, container);
	const children = box.children!;
	const entry = getEntryIn(box, container, element);

	// In an inline formatting context: the position the line had reached.
	if (entry?.kind === "anonymous") {
		const runNode = entry.layoutNode;
		if (runNode) {
			const cursor = getCursorBefore(entry.fragments, container, element);
			let left = offsetLeft + cursor.x;
			let top = offsetTop + cursor.y;
			for (
				let node: LayoutNode | null = runNode;
				node !== null && node !== containerNode;
				node = node.parent
			) {
				left += node.result.left;
				top += node.result.top;
			}
			return {left, top, across: "start"};
		}
	}

	// A block container: after the last IN-FLOW box that took a position.
	const index = children.indexOf(entry ?? getPrincipalBox(layout, element));
	for (let i = index - 1; i >= 0; i--) {
		const previous = children[i];
		// A table part takes its place in the anonymous table around it.
		const previousNode = getOwnLayoutNode(
			layout,
			box.tables?.get(previous) ?? previous,
		);
		if (
			!previousNode ||
			previousNode.parent !== containerNode ||
			(previous.node !== null && isOutOfFlow(previous.node)) ||
			previousNode.style.floatType !== "none"
		) {
			continue;
		}
		return {
			left: offsetLeft + contentLeft,
			top:
				offsetTop +
				previousNode.result.top +
				(!Number.isNaN(previousNode.result.height)
					? previousNode.result.height
					: 0) +
				previousNode.result.margin.bottom,
			across: "start",
		};
	}
	return {
		left: offsetLeft + contentLeft,
		top: offsetTop + contentTop,
		across: "start",
	};
}

// The container's entry a node is in: its own box, or the run it flows in.
function getEntryIn(box: Box, container: Element, node: Node): Box | null {
	for (let current: Node = node; current !== container;) {
		const found = getHead(box.heads!, current);
		if (found) {
			return found;
		}
		const parent = getBoxParentElement(current);
		if (!parent) {
			return null;
		}
		current = parent;
	}
	return null;
}

// CSS 2 §10.1: a positioned inline-level box contains the absolute boxes
// in it. A run measures it with no node to lay them out from, so they
// hang from an outer node and take its padding box from the lines that
// placed it, during that node's solve: an atomic inline's own box, or the
// bounding box of an inline's first and last boxes.
function getInlineContainingArea(
	layout: Layout,
	element: Element,
	node: LayoutNode,
): {left: number; top: number; width: number; height: number} | null {
	if (getPosition(element) === "fixed") {
		return null;
	}
	const block = getContainingElement(element);
	if (
		block === null ||
		layout.nodeMap.get(block) === node ||
		!isInlineDisplay(getLayoutDisplay(block))
	) {
		return null;
	}
	// A flex or grid item, or a float, is placed by its own node, which
	// measures its content as one unit and so cannot hold them: they hang
	// from the root its content lays out under, at its content edge, or
	// with no such root, from an outer node.
	if (isBlockifiedInPlace(block)) {
		const box = getBoxModel(block);
		if (layout.boxes.get(block)?.independentFormattingContext === node) {
			return {
				left: -box.paddingLeft,
				top: -box.paddingTop,
				width: node.result.width + box.paddingLeft + box.paddingRight,
				height: node.result.height + box.paddingTop + box.paddingBottom,
			};
		}
		const blockNode = layout.nodeMap.get(block);
		const origin = blockNode === undefined
			? null
			: getSolvingOrigin(layout, blockNode, getLayoutRoot(node));
		if (blockNode === undefined || origin === null) {
			return null;
		}
		const nodeOrigin = getAbsolutePosition(layout, node, true);
		return {
			left: origin.x - nodeOrigin.x + box.borderLeftWidth,
			top: origin.y - nodeOrigin.y + box.borderTopWidth,
			width: Math.max(
				0,
				blockNode.result.width - box.borderLeftWidth - box.borderRightWidth,
			),
			height: Math.max(
				0,
				blockNode.result.height - box.borderTopWidth - box.borderBottomWidth,
			),
		};
	}
	const container = getRunContainer(layout, block);
	if (!container) {
		return null;
	}
	const origin = getSolvedLines(layout, container, block, getLayoutRoot(node));
	const lines = origin?.lines;
	if (!origin || !lines) {
		return null;
	}
	const atomic = isAtomicInline(getLayoutDisplay(block));
	let first = -1;
	let last = -1;
	const isIn = (node: Node): boolean =>
		atomic ? node === block : block.contains(node);
	for (let line = 0; line < lines.count; line++) {
		const end = lines.getEnd(line);
		for (let segment = lines.getStart(line); segment < end; segment++) {
			if (isIn(lines.getNode(segment))) {
				if (first < 0) {
					first = line;
				}
				last = line;
				break;
			}
		}
	}
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	// An empty inline is a box of no width where the line had reached.
	if (first < 0) {
		if (atomic) {
			return null;
		}
		const cursor = getInlineCursorBefore(lines, container, block);
		left = right = cursor.x;
		top = cursor.y;
		bottom = cursor.y + 1;
	}
	for (const line of first < 0 ? [] : new Set([first, last])) {
		const start = getLineStart(container, lines, line);
		const end = lines.getEnd(line);
		for (let segment = lines.getStart(line); segment < end; segment++) {
			if (!isIn(lines.getNode(segment))) {
				continue;
			}
			// Only an atomic inline has a height of its own. Text takes a row.
			const height = lines.getHeight(segment);
			const y =
				lines.getY(line) +
				(height > 0 ? lines.getDY(segment) : lines.getTextTop(line));
			const x = start + lines.getX(segment);
			left = Math.min(left, x);
			right = Math.max(right, x + lines.getWidth(segment));
			top = Math.min(top, y);
			bottom = Math.max(bottom, y + (height > 0 ? height : 1));
		}
	}
	// The padding box: inside an atomic inline's border.
	const border = atomic
		? findInlineBlockSegment(lines, block)!.leaf.boxModel
		: null;
	const nodeOrigin = getAbsolutePosition(layout, node, true);
	left += origin.x - nodeOrigin.x + (border?.borderLeftWidth ?? 0);
	top += origin.y - nodeOrigin.y + (border?.borderTopWidth ?? 0);
	right += origin.x - nodeOrigin.x - (border?.borderRightWidth ?? 0);
	bottom += origin.y - nodeOrigin.y - (border?.borderBottomWidth ?? 0);
	return {
		left,
		top,
		width: Math.max(0, right - left),
		height: Math.max(0, bottom - top),
	};
}

// An inline box with no text of its own still has a box on each line
// its atomic inlines sit on, as wide as they are, on the line's text row.
function getAtomicContentRects(layout: Layout, element: Element): DOMRect[] {
	const run = getBox(layout, element);
	const container = getRunContainer(layout, element);
	const lines = run?.fragments;
	if (!run?.layoutNode || !lines || !container) {
		return [];
	}
	const origin = getAbsolutePosition(layout, run.layoutNode);
	const rects: DOMRect[] = [];
	for (let line = 0; line < lines.count; line++) {
		let left = Infinity;
		let right = -Infinity;
		const end = lines.getEnd(line);
		for (let segment = lines.getStart(line); segment < end; segment++) {
			const node = lines.getInlineBlock(segment)?.node;
			if (node !== undefined && node !== element && element.contains(node)) {
				const x = lines.getX(segment);
				left = Math.min(left, x);
				right = Math.max(right, x + lines.getWidth(segment));
			}
		}
		if (left <= right) {
			const start = getLineStart(container, lines, line);
			rects.push(
				new layout.domRect(
					origin.x + start + left,
					origin.y + lines.getY(line) + lines.getTextTop(line),
					right - left,
					1,
				),
			);
		}
	}
	return rects;
}

const ZERO_OFFSET = {x: 0, y: 0};

// How far the run's line had advanced when it reached a node that
// generates no box in it, relative to the run's box.
function getInlineCursorBefore(
	lines: Lines | null,
	container: Element | null,
	element: Element,
): {x: number; y: number} {
	if (!lines) {
		return ZERO_OFFSET;
	}
	// Lines count from where floats, alignment and indent start them.
	let cursor = ZERO_OFFSET;
	for (let line = 0; line < lines.count; line++) {
		const start = getLineStart(container, lines, line);
		const y = lines.getY(line) + lines.getTextTop(line);
		if (line === 0) {
			cursor = {x: start, y};
		}
		const end = lines.getEnd(line);
		for (let segment = lines.getStart(line); segment < end; segment++) {
			if (followsNode(element, lines, segment)) {
				return cursor;
			}
			cursor = {
				x:
					start +
					lines.getX(segment) +
					lines.getWidth(segment) +
					(lines.getInlineBlock(segment)?.marginRight ?? 0),
				y,
			};
		}
	}
	return cursor;
}

// Where an out-of-flow box would have started among the lines that hold what
// is before it. A block would have started a line of its own.
function getCursorBefore(
	lines: Lines | null,
	container: Element,
	element: Element,
): {x: number; y: number} {
	return getDeclaredDisplay(element).startsWith("inline")
		? getInlineCursorBefore(lines, container, element)
		: {x: 0, y: getLinesBottomBefore(lines, element)};
}

// Where the lines that come before a node end.
function getLinesBottomBefore(lines: Lines | null, element: Element): number {
	let bottom = 0;
	for (let line = 0; lines !== null && line < lines.count; line++) {
		const start = lines.getStart(line);
		if (start === lines.getEnd(line) || followsNode(element, lines, start)) {
			break;
		}
		bottom = lines.getY(line) + lines.getLineHeight(line);
	}
	return bottom;
}

function getNodesInRange(
	items: ProcessedContent["items"],
	start: number,
	end: number,
	clusterWidths: ClusterWidths,
): Segment[] {
	const nodes: Segment[] = [];
	let x = 0;

	for (let index = 0; index < items.length; index++) {
		const item = items[index];
		if (item.start >= end || item.end <= start) {
			continue;
		}

		const itemStart = Math.max(item.start, start);
		const itemEnd = Math.min(item.end, end);

		if (itemStart < itemEnd) {
			let width = 0;
			if (item.leafNode.type === "text" && item.processedContent) {
				const relativeStart = itemStart - item.start;
				const relativeEnd = itemEnd - item.start;
				// A forced break is a break, never a glyph. A literal \n
				// reaching the painter would feed the terminal a raw line feed,
				// shifting every later cell of the frame.
				const portion = item.processedContent
					.slice(relativeStart, relativeEnd)
					.replace(TRAILING_BREAKS, "");
				width = clusterWidths.measure(portion);

				// The data range that renders back to `portion`. An empty
				// fragment still reports where it sits, since that is a blank
				// line's caret slot.
				const offsets = item.dataOffsets ?? null;
				const dataStart = relativeStart < item.processedContent.length
					? getDataOffset(offsets, relativeStart)
					: item.leafNode.node.data.length;
				const dataEnd = portion.length > 0
					? getDataOffset(offsets, relativeStart + portion.length - 1) + 1
					: dataStart;

				nodes.push({
					leaf: item.leafNode,
					x,
					width,
					processedText: portion,
					dataStart,
					dataEnd,
					dy: 0,
					height: 0,
				});
			} else if (item.leafNode.type === "inline-block") {
				// The placeholder advances by the margin box, so the line fits it
				// whole; the segment is the border box, which is what a rect,
				// a paint and a nested offset are of.
				const {marginLeft, marginRight} = item.leafNode;
				width = getInlineBlockWidth(item.leafNode);
				nodes.push({
					leaf: item.leafNode,
					x: x + marginLeft,
					width: width - marginLeft - marginRight,
					processedText: "",
					dataStart: 0,
					dataEnd: 0,
					dy: 0,
					height: 0,
				});
			} else if (item.leafNode.type === "edge") {
				width = getEdgeWidth(item.leafNode);
				nodes.push({
					leaf: item.leafNode,
					x,
					width,
					processedText: "",
					dataStart: 0,
					dataEnd: 0,
					dy: 0,
					height: 0,
				});
			} else if (item.leafNode.type === "br") {
				nodes.push({
					leaf: item.leafNode,
					x,
					width: 0,
					processedText: "",
					dataStart: 0,
					dataEnd: 0,
					dy: 0,
					height: 0,
				});
			}

			x += width;
		}
	}

	return nodes;
}

function isPointInRects(
	x: number,
	y: number,
	...rects: Array<DOMRect | DOMRect[] | DOMRectList>
): boolean {
	const allRects = rects.flat();
	return allRects.some((rect) => {
		if (Array.isArray(rect) || implementsInterface(rect, DOMRectList)) {
			return isPointInRects(x, y, ...rect);
		}
		return (
			x >= rect.x &&
			x < rect.x + rect.width &&
			y >= rect.y &&
			y < rect.y + rect.height
		);
	});
}

function layoutRect(engine: Layout, element: Element): DOMRect | null {
	return element.isConnected ? engine.getRect(element) : null;
}

// Every box of the document's tree and of the formatting contexts boxes
// in it lay out for themselves.
function forEachLayoutNode(
	layout: Layout,
	visit: (node: LayoutNode) => void,
): void {
	const walk = (node: LayoutNode): void => {
		visit(node);
		for (const child of node.children) {
			walk(child);
		}
		const owner = node.owner as Node | null;
		if (owner !== null && getNodeType(owner) === owner.ELEMENT_NODE) {
			const context = layout.boxes.get(owner as Element)
				?.independentFormattingContext;
			if (context) {
				walk(context);
			}
		}
	};
	walk(layout.initialBlock);
}

// Every layout node the document can reach: its trees, the detached
// nodes it keeps for the re-add sweep, and the trees of its independent
// formatting contexts.
function getLiveLayoutNodes(layout: Layout): LayoutNode[] {
	const pending: LayoutNode[] = [layout.initialBlock];
	for (const [node, layoutNode] of layout.nodeMap) {
		pending.push(layoutNode);
		const root = layout.boxes.get(node)?.independentFormattingContext;
		if (root) {
			pending.push(root);
		}
	}
	for (const layoutNode of layout.anonymousBoxes.keys()) {
		pending.push(layoutNode);
	}
	const seen = new Set<LayoutNode>();
	while (pending.length > 0) {
		const node = pending.pop()!;
		if (!seen.has(node)) {
			seen.add(node);
			// Not a spread, which would put every child on the stack at once.
			for (const child of node.children) {
				pending.push(child);
			}
		}
	}
	return [...seen];
}

// How many mutation records wait for a layout before they are read anyway.
const MAX_RECORDS = 1000;

export class Layout {
	// Under test: each live node's result as the last pass left it, which
	// nothing but a pass may write.
	declare resultsAfterPass: Map<LayoutNode, string> | null;
	// A read of the frame as painted, as input hit-tests it, rather than of
	// the document as it is now.
	readingPainted: boolean;
	// A box scrolled since the rows sticky boxes are painted on were taken.
	scrolled: boolean;
	// How wide the terminal draws text, which a page's frames share with it,
	// and how many advances were known when text was last measured.
	clusterWidths: ClusterWidths;
	measuredAdvances: number;
	// Under TERMDOM_TRACE: what each pass marked and what it changed.
	declare trace: LayoutTrace | null | undefined;
	domRect: typeof DOMRect;
	rootElement: Element;
	window: Window;

	// The terminal-sized root every box hangs from. It has no DOM node.
	initialBlock: LayoutNode;

	// The cached results of every layout node of the document.
	cachePool: CachePool;

	// Not every node has one. A run member is measured by the run around
	// it and owns none, which is what getOwnLayoutNode checks.
	nodeMap: Map<Node, LayoutNode>;

	invalidatedNodes: Set<Node>;

	// The nodes whose own box changed since the last pass: invalidated,
	// re-derived, or under a subtree that was. A container's sync builds and
	// styles these and only moves its other children into place. Everything,
	// after an invalidation of the whole layout.
	touched: Set<Node> | "all";

	// A SUPERSET hint. An element whose position went static without a
	// restyle reaching its node is still listed, so every reader checks
	// isPositioned too and uses the set only for the enumeration it saves.
	// An isolated box is listed too, since it paints in a layer. The paint
	// side's grouping is O(positioned), never O(document).
	positionedElements: Set<Element>;

	// Every element with a sticky box, and maybe some that no longer have one.
	stickyElements: Set<Element> | null;

	// The elements whose margins depend on the borders around them, each with
	// the outermost box its margins read, or null where that is not known.
	overlapElements: Map<Element, Overlap | null>;
	// What changed since those were last read.
	overlapChanges: Set<Node> | null;

	// The out-of-flow boxes to hang again once every box is built: those hung
	// while a positioned ancestor had no node, and those whose node was dropped
	// from under them.
	hungEarly: Element[] | null;

	// The terminal reorders bidirectional text itself (negotiateBidi), so
	// lines stay logical. One reordering is correct and two is backwards
	// again.
	terminalReordersText: boolean;

	// Each text node's last rendering, keyed by the data and white-space it
	// was rendered under. One run is broken once per width the sizing pass
	// tries, and the rendering is the same every time.

	// Per break result, each text node's placed fragments in segment order.
	// Keyed on the break result object. Re-breaking builds a fresh object,
	// so entries can never go stale.
	rectTextIndices: WeakMap<object, Map<Node, TextFragmentEntry[]>>;

	// The identity a derivation syncs against. A container rebuilt
	// around a node finds the box the node already had, with its layout
	// node and fragments.
	boxes: WeakMap<Node, Box>;

	// Each <math> element's last laid-out box. Written by whichever
	// measurement placed the element and read back by the painter.
	mathBoxes: WeakMap<Element, MathBox>;
	// Whether any <math> was ever laid out, so a page without one never
	// searches an element's ancestors for it.
	laidOutMath: boolean;

	// The reverse of Box.layoutNode, and the registry the sweeps that must
	// reach every box (resize, pruning, disposal) walk. Strong, because
	// boxes a re-derivation drops must still be dropped.
	anonymousBoxes: Map<LayoutNode, Box>;
	// The nodes that left the document since the last layout.
	departed: Set<Node> | null;
	// The nodes that left a slot since then or went to another, and the
	// children of elements that became shadow hosts. They may be in the
	// document but not drawn.
	unslotted: Set<Node> | null;

	// Containers whose enumeration still describes their children. A
	// mutation drops the ones it disturbs, so flipping a class on one row
	// of a long list re-enumerates that row and not the boxes around it. An
	// unbounded change drops the set. Weak, because a container listed here
	// may be the last thing holding a removed subtree.
	derivedContainers: WeakSet<Element>;

	// Containers whose box list may not match their layout children.
	// Reconciled once per pass however many mutations dirtied them.
	dirtyRunContainers: Set<Element>;

	// Collected rather than acted on. The cascade announces these
	// mid-invalidation, while descendants still hold the styles they are
	// about to lose, and every question layout would ask is about styles
	// that have not finished arriving.
	restyled: Set<Element>;

	// The nodes invalidated with their subtrees since the last pass. Finding
	// the box around one reads its ancestors' styles, which wait until then
	// to be settled.
	changedSubtrees: Set<Node>;
	// What changed since the last pass, for the next one to read.
	records: MutationRecord[] | null;
	// The slots given other nodes since the last pass, each with false, and the
	// nodes given another slot, with true. A slot can be both.
	slotted: Map<Node, boolean> | null;
	// The nodes those records added, during the pass.
	added: Set<Node> | null;

	// Geometry moved since the last painted frame.
	geometryMoved: boolean;
	// Null once anything changes that could reorder them.
	stackingLayers: StackingLayers | null;
	// Where the content of each box that owns a formatting context starts, as
	// read since anything moved.
	contextOrigins: Map<LayoutNode, {x: number; y: number}> | null;
	// Whether the last pass found nothing to do and no box has changed since.
	clean: boolean;
	// Counts layout passes, so a node styled in this pass is not styled
	// again when a container re-adds it.
	pass: number;
	// What moves each box asked about since the last pass, or null.
	movers: Map<LayoutNode, Mover | null> | null;
	// Whether a pass is under way. The two memos below are made by the
	// first lookup that needs one, as most passes find nothing to do.
	inPass: boolean;
	// Whether each element looked up during a pass is hidden, by its own
	// display or an ancestor's, which no pass can change. Null between
	// passes.
	hiddenElements: Map<Element, boolean> | null;
	// The runs split in the pass under way, by the box they lay out.
	splitRuns: WeakMap<Box, SplitRun> | null;
	// How each run last broke in the pass under way.
	brokenRuns: Map<Box, BrokenRun> | null;
	// For the content of an inline-block that reads the width it is in, what
	// this pass found that width between.
	contentWidths: Map<Box, ContentWidths> | null;
	// Counts the passes that solved the tree, so a reader can tell whether
	// geometry changed since it last looked.
	solves: number;
	// The rows the next frame repaints, [top, bottom, fixed] in document
	// rows, or in viewport rows for a box in fixed space. Every row
	// repaints when wholeDamage is set. collecting is set while the paint
	// extents of the document, not of a box's own formatting context, are
	// written, which is when moved boxes add their rows.
	damage: Array<[number, number, boolean]>;
	wholeDamage: boolean;
	collecting: boolean;
	// Elements whose style changed with no layout change, and whether the
	// selection moved. Their rows are found once layout is current.
	restyledForPaint: Map<Element, object | null>;
	// Every element restyled since the last layout, for the measures that
	// read it.
	restyledSinceLayout: Set<Element>;
	// Boxes whose own formatting context went stale, so that their measure,
	// which lays it out, is answered again.
	staleHosts: Set<Element>;
	selectionMoved: boolean;
	// The rows each sticky box painted at the last solve, shift included.
	// A shift moves a box's rows with no change to its rect, and only a
	// solve or a scroll changes one, so a solve compares them.
	stickyRows: Map<LayoutNode, StickyRows>;
	// The rows the selection covered at the last frame, from its ends.
	selectionRows: [number, number] | null;

	constructor(
		window: Window,
		width: number,
		height: number,
		clusterWidths: ClusterWidths,
	) {
		this.clusterWidths = clusterWidths;
		this.readingPainted = false;
		this.scrolled = false;
		this.measuredAdvances = clusterWidths.advances.size;
		this.geometryMoved = false;
		this.stackingLayers = null;
		this.contextOrigins = null;
		this.clean = false;
		this.pass = 0;
		this.movers = null;
		this.inPass = false;
		this.hiddenElements = null;
		this.splitRuns = null;
		this.brokenRuns = null;
		this.contentWidths = null;
		this.solves = 0;
		this.damage = [];
		this.wholeDamage = true;
		this.collecting = false;
		this.restyledForPaint = new Map();
		this.restyledSinceLayout = new Set();
		this.staleHosts = new Set();
		this.selectionMoved = false;
		this.stickyRows = new Map();
		this.selectionRows = null;
		this.positionedElements = new Set<Element>();
		this.stickyElements = null;
		this.overlapElements = new Map<Element, Overlap | null>();
		this.overlapChanges = null;
		this.hungEarly = null;
		this.terminalReordersText = false;
		this.rectTextIndices =
			new WeakMap<object, Map<Node, TextFragmentEntry[]>>();
		this.boxes = new WeakMap<Node, Box>();
		this.mathBoxes = new WeakMap<Element, MathBox>();
		this.laidOutMath = false;
		this.derivedContainers = new WeakSet<Element>();
		this.anonymousBoxes = new Map<LayoutNode, Box>();
		this.departed = null;
		this.unslotted = null;
		this.dirtyRunContainers = new Set<Element>();
		this.restyled = new Set<Element>();
		this.changedSubtrees = new Set<Node>();
		this.records = null;
		this.slotted = null;
		this.added = null;
		this.window = window;
		this.domRect = window.DOMRect;
		this.rootElement = window.document.documentElement;
		this.nodeMap = new Map<Node, LayoutNode>();
		this.invalidatedNodes = new Set<Node>();
		this.touched = new Set<Node>();

		// The initial containing block is a formatting context of its own, so
		// the root element's margins stay inside it rather than escaping to
		// nothing.
		this.cachePool = new CachePool(() => getLiveLayoutNodes(this));
		const root = new LayoutNode(this.cachePool);
		root.style = createStyle();
		root.style.displayType = "block";
		root.style.blockFormattingContext = true;
		root.style.width = toValue(width);
		root.style.height = toValue(height);
		this.initialBlock = root;
	}

	/** The block the document lays out in: the terminal's size, in cells. */
	get initialContainingBlock(): {width: number; height: number} {
		return {
			width: this.initialBlock.style.width.value,
			height: this.initialBlock.style.height.value,
		};
	}

	get moved(): boolean {
		return this.geometryMoved;
	}

	// Whether any box exists yet. Until one does, there is nothing to
	// invalidate, and the first build reads everything as it is then.
	get built(): boolean {
		return this.nodeMap.size > 0;
	}

	// The engine keeps no copy of the size. The root it sizes here is the
	// copy, and the document holds the one everything else reads.
	resize(width: number, height: number): void {
		if (import.meta.litest) {
			noteLayoutChange(this, "resize");
		}
		const root = this.initialBlock;
		root.style.width = toValue(width);
		root.style.height = toValue(height);
		root.invalidate();
		// The first pass lays out at whatever size is set by then.
		if (!this.built) {
			this.invalidateFrame();
			return;
		}

		invalidateMeasuredNodes(this);
		this.invalidateFrame();
		this.performLayout();
	}

	// Whether a pass would find nothing to do.
	isClean(): boolean {
		const document = this.rootElement.ownerDocument;
		return this.clean &&
			this.measuredAdvances === this.clusterWidths.advances.size &&
			this.records === null &&
			this.slotted === null &&
			this.restyled.size === 0 &&
			this.restyledSinceLayout.size === 0 &&
			this.overlapChanges === null &&
			this.staleHosts.size === 0 &&
			(document === null || isSettledForLayout(document));
	}

	performLayout(): void {
		const clean = this.isClean();
		if (clean && !import.meta.litest) {
			return;
		}
		let traced: TracedPass | null = null;
		if (import.meta.litest) {
			checkResultsKept(this);
			traced = beginTracedPass(this);
		}
		this.clean = true;
		this.movers = null;
		applyRecords(this);
		this.inPass = true;
		try {
			const outer = passAnswers;
			passAnswers = null;
			try {
				this.runLayoutPass();
			} finally {
				passAnswers = outer;
			}
		} finally {
			this.inPass = false;
			if (this.geometryMoved) {
				this.stackingLayers = null;
			}
			this.added = null;
			this.hiddenElements = null;
			this.splitRuns = null;
		this.brokenRuns = null;
		this.contentWidths = null;
		if (import.meta.litest) {
			if (traced !== null) {
				endTracedPass(this, traced);
			}
		}
		}
		if (import.meta.litest) {
			if (clean && !this.clean) {
				throw createInvariantError("A layout taken to be clean had work to do");
			}
			// Each node's result, which costs a walk of the tree, under the
			// trace alone.
			if (getLayoutTrace(this) !== null) {
				this.resultsAfterPass = getResults(this);
			}
		}
	}

	runLayoutPass(): void {
		if (this.rootElement.ownerDocument !== null) {
			settleBeforeLayout(this.rootElement.ownerDocument);
		}
		passAnswers = {kinds: new Map(), boxParents: new Map()};
		this.pass++;
		if (this.measuredAdvances !== this.clusterWidths.advances.size) {
			this.measuredAdvances = this.clusterWidths.advances.size;
			if (this.built) {
				invalidateTextMeasurement(this);
			}
		}
		// Built on the first pass, not at construction. The engine is
		// constructed before the cascade that provides display exists.
		if (!this.nodeMap.has(this.rootElement)) {
			// Box lists a rect read derived before now name what was there
			// then.
			if (!this.built) {
				this.boxes = new WeakMap<Node, Box>();
			}
			addNode(this, this.rootElement, this.initialBlock);
		}
		if (this.changedSubtrees.size > 0) {
			const dirtied = new Set<Element>();
			for (const node of this.changedSubtrees) {
				invalidateSubtree(this, node, dirtied);
			}
			this.changedSubtrees.clear();
		}
		// The cascade has finished for this frame, so the boxes it unsettled
		// can be resolved against the current styles.
		restyleOverlaps(this);
		applyRestyles(this);
		flushStaleHosts(this);
		if (import.meta.litest) {
			markTracedPass(this);
		}
		// Every mutation path dirties the tree on its way in, so a clean tree
		// cannot be hiding a disconnection, and even the pruning sweep below is
		// not worth paying.
		if (
			!this.initialBlock.stale &&
			this.departed === null &&
			this.invalidatedNodes.size === 0 &&
			this.dirtyRunContainers.size === 0
		) {
			this.unslotted = null;
			this.recordStickyRows();
			return;
		}
		this.clean = false;

		// Callers may run synchronously after a DOM removal, before the
		// MutationObserver microtask, and a detached run head measured then has
		// no parent to collect leaves from.
		pruneDisconnectedNodes(this);

		for (const node of this.invalidatedNodes) {
			if (isConnectedNode(node) && isRendered(this, node)) {
				// It hangs from its containing block, whatever its parent is.
				if (isOutOfFlow(node)) {
					addNode(this, node);
					continue;
				}
				// The flat-tree BOX parent. A shadow root's direct child has no
				// parentElement, and attaching under a display:contents element
				// strands the child in an orphan subtree.
				let parent = getBoxParentElement(node);
				while (parent) {
					const parentLayoutNode = getContainerLayoutNode(this, parent);
					if (parentLayoutNode) {
						addNode(this, node, parentLayoutNode);
						break;
					}
					// Climbing past an inline box lands the content in the
					// run's own container, as a sibling of the line it belongs
					// to. A broken inline's fragments really are the
					// container's boxes.
					if (isInlineLevel(parent) && !this.boxes.get(parent)?.broken) {
						break;
					}
					parent = getBoxParentElement(parent);
				}
			}
		}
		this.invalidatedNodes.clear();

		const synced = syncDirtyRuns(this);
		this.touched = new Set<Node>();
		invalidateStaleMeasures(this, synced);

		// The boxes added above may have joined a box's own formatting
		// context, whose box is measured again in the runs around it.
		flushStaleHosts(this);
		syncDirtyRuns(this);

		// Syncing the runs builds the last of the containing blocks.
		const early = this.hungEarly;
		if (early !== null) {
			this.hungEarly = null;
			for (const element of early) {
				if (this.nodeMap.has(element) && flatIsConnected(element)) {
					addNode(this, element);
				}
			}
			flushStaleHosts(this);
			syncDirtyRuns(this);
			this.hungEarly = null;
		}
		this.added = null;

		// A clean root means the previous layout is still exact. Recomputing
		// would be a full-tree relayout per frame for an animation repainting
		// one span.
		if (!this.initialBlock.stale) {
			this.recordStickyRows();
			return;
		}

		// The root's own size is the request. The terminal is the viewport, so
		// html can size to its content and still resolve percentages and
		// viewport units against it.
		if (import.meta.litest) {
			markTracedPass(this);
		}
		const root = this.initialBlock;
		root.performLayout(root.style.width.value, root.style.height.value);
		// A context that went stale while the solve ran and was not laid out
		// after, as one whose box's measure was already answered, is laid out
		// now. One its own measure rebuilt is laid out already.
		// A box laid out under a root of its own may build what it holds
		// while the solve measures it, and the runs that adds are synced too.
		for (
			let pass = 0;
			pass < 2 &&
			(this.staleHosts.size > 0 || this.dirtyRunContainers.size > 0);
			pass++
		) {
			const hosts = [...this.staleHosts];
			this.staleHosts.clear();
			let again = false;
			for (const host of hosts) {
				const context = this.boxes.get(host)?.independentFormattingContext;
				if (host.isConnected && context?.stale) {
					invalidateHost(this, host);
					again = true;
				}
			}
			invalidateStaleMeasures(this, syncDirtyRuns(this));
			if (!again && !root.stale) {
				break;
			}
			syncDirtyRuns(this);
			root.performLayout(root.style.width.value, root.style.height.value);
		}
		this.staleHosts.clear();
		this.collecting = !this.wholeDamage;
		computePaintExtents(this, root, 0, 0);
		damageShiftedStickyBoxes(this);
		this.collecting = false;
		this.solves++;
		this.contextOrigins = null;
	}

	// A scroll moved what it holds, with no layout.
	noteScroll(): void {
		this.scrolled = true;
		this.contextOrigins = null;
		this.clean = false;
	}

	// Reads the frame the terminal shows, which a pointer was aimed at, as
	// it stands before the next pass.
	readAsPainted<T>(read: () => T): T {
		const outer = this.readingPainted;
		this.readingPainted = true;
		try {
			return read();
		} finally {
			this.readingPainted = outer;
		}
	}

	// Notes the nodes with boxes among those that left the document.
	nodesDeparted(nodes: Iterable<Node>): void {
		for (const node of nodes) {
			if (this.nodeMap.has(node) || this.boxes.get(node)?.children) {
				(this.departed ??= new Set()).add(node);
			}
		}
	}

	// A scroll moves a sticky box with no layout pass, so the rows each
	// was last painted on are taken again at a pass after one, solved or
	// not.
	recordStickyRows(): void {
		if (this.stickyRows.size === 0 || !this.scrolled) {
			return;
		}
		this.collecting = !this.wholeDamage;
		damageShiftedStickyBoxes(this);
		this.collecting = false;
	}

	dispose(): void {
		// What each measure read is kept on the elements it read, which
		// outlive the layout.
		forEachLayoutNode(this, forgetReads);
		for (const node of this.nodeMap.values()) {
			forgetReads(node);
		}
		for (const node of this.anonymousBoxes.keys()) {
			forgetReads(node);
		}
		// The maps are not the only owners: every box hangs from the root,
		// holding a style record and a measure closure, so the tree goes too.
		const root = this.initialBlock;
		while (root.children.length > 0) {
			root.removeChild(root.children[0]);
		}
		this.nodeMap = new Map();
		this.invalidatedNodes = new Set();
		this.anonymousBoxes = new Map();
		this.dirtyRunContainers = new Set();
		this.records = null;
		this.slotted = null;
		this.unslotted = null;
		this.overlapChanges = null;
		this.added = null;
	}

	gridTracks(element: Element, rows: boolean): number[] | null {
		const layoutNode = getContainerLayoutNode(this, element);
		if (!layoutNode) {
			return null;
		}
		return getComputedGridTracks(layoutNode, rows)?.sizes ?? null;
	}

	/** How far across the document reaches, at least the viewport's width. */
	documentPaintWidth(): number {
		const root = this.nodeMap.get(this.rootElement);
		const extent = root ? getStoredExtent(root) : undefined;
		return Math.max(
			this.initialBlock.snappedWidth,
			extent ? Math.ceil(root!.snappedLeft + extent.overflowRight) : 0,
		);
	}

	// The root box's height extended to cover top-layer boxes, which
	// contribute nothing to the flow's height. A picker opening at the
	// bottom edge must still get rows to paint into, and a modal's
	// ::backdrop takes the whole viewport. Reserving less lets the frame's
	// last rows push the terminal past its bottom, a physical scroll no
	// bookkeeping records. The root, not body's scroll height: an inline
	// body's box measures one line however many rows its hoisted block
	// children paint.
	documentPaintHeight(): number {
		const root = this.rootElement;
		const rootRect = this.getRect(root);
		let height = Math.max(
			rootRect ? Math.ceil(rootRect.height) : 0,
			getDocumentOverflowBottom(this),
		);
		const rendered =
			renderedTopLayer(root.ownerDocument!) as unknown as Element[];
		for (const element of rendered) {
			if (isModalDialog(element)) {
				height = Math.max(height, this.initialBlock.style.height.value);
			}
			const rect = this.getRect(element);
			if (rect) {
				height = Math.max(height, Math.ceil(rect.bottom));
			}
		}
		return height;
	}

	contentRect(element: Element): DOMRect | null {
		if (import.meta.litest) {
			checkLayoutCurrent(this, "contentRect");
		}
		const rect = this.getRect(element);
		if (!rect) {
			return null;
		}
		// A box of its own has its border and padding in the solver's
		// result. A box inside a run has only the cascade's.
		const node = this.nodeMap.get(element);
		let left: number;
		let top: number;
		let right: number;
		let bottom: number;
		// Edges its measure counts in its size are not on its node.
		if (node !== undefined && getMaskedEdges(element).length === 0) {
			const {border} = node.style;
			const {result} = node;
			left = border.left + result.padding.left;
			top = border.top + result.padding.top;
			right = border.right + result.padding.right;
			bottom = border.bottom + result.padding.bottom;
		} else {
			const box = getBoxModel(element);
			left = (box.borderLeftWidth || 0) + (box.paddingLeft || 0);
			top = (box.borderTopWidth || 0) + (box.paddingTop || 0);
			right = (box.borderRightWidth || 0) + (box.paddingRight || 0);
			bottom = (box.borderBottomWidth || 0) + (box.paddingBottom || 0);
		}
		return new this.domRect(
			rect.x + left,
			rect.y + top,
			Math.max(0, rect.width - left - right),
			Math.max(0, rect.height - top - bottom),
		);
	}

	// What scrollWidth/scrollHeight report and scroll offsets clamp
	// against. Null for a box the tree does not decompose into child boxes,
	// and callers must not clamp against that.
	getScrollExtent(element: Element): {width: number; height: number} | null {
		if (import.meta.litest) {
			checkLayoutCurrent(this, "getScrollExtent");
		}
		return measureScrollExtent(this, element);
	}

	offsetSize(element: Element): {width: number; height: number} {
		const rect = layoutRect(this, element);
		return {
			width: Math.round(rect?.width ?? 0),
			height: Math.round(rect?.height ?? 0),
		};
	}

	offsetPosition(element: Element): {top: number; left: number} {
		const rect = layoutRect(this, element);
		if (!rect) {
			return {top: 0, left: 0};
		}
		const parent = this.offsetParent(element);
		const parentRect = parent ? layoutRect(this, parent) : null;
		// A body with no position is only where the search stops, so what it
		// holds is measured from the page's corner, as browsers do.
		if (
			parent === null ||
			parentRect === null ||
			(getLocalName(parent) === "body" &&
				getComputedValue(parent, "position") === "static")
		) {
			return {top: Math.round(rect.top), left: Math.round(rect.left)};
		}
		const border = getCellBorderWidths(parent);
		return {
			top: Math.round(rect.top - parentRect.top - border.top),
			left: Math.round(rect.left - parentRect.left - border.left),
		};
	}

	// CSSOM View's offsetParent: the nearest flat-tree ancestor that
	// contains positioned boxes, the body, or a table cell or table,
	// skipping one the element cannot see from its own tree (a slotted
	// node's ancestors inside the shadow tree). A fixed box no ancestor
	// contains has viewport offsets and so no offsetParent, and a fixed
	// ancestor the element cannot see ends the walk with null. An element
	// with no box has none, which is how scripts tell that it is hidden.
	offsetParent(element: Element): Element | null {
		if (!element.isConnected || !isInFlatTree(element)) {
			return null;
		}
		const document = this.window.document;
		const body = document.body ?? null;
		const display = getLayoutDisplay(element);
		if (
			element === body ||
			element === document.documentElement ||
			display === "none" ||
			display === "contents" ||
			isHiddenByAncestor(this, element)
		) {
			return null;
		}
		if (
			getComputedValue(element, "position") === "fixed" &&
			getFixedContainingBlock(element) === null
		) {
			return null;
		}
		for (
			let ancestor = flatParentElement(element);
			ancestor !== null;
			ancestor = flatParentElement(ancestor)
		) {
			const position = getComputedValue(ancestor, "position");
			if (!isShadowIncludingAncestor(ancestor, element)) {
				if (position === "fixed") {
					return null;
				}
				continue;
			}
			const name = getLocalName(ancestor);
			if (
				(position !== "" && position !== "static") ||
				establishesFixedContainingBlock(ancestor) ||
				ancestor === body ||
				name === "td" ||
				name === "th" ||
				name === "table"
			) {
				return ancestor;
			}
		}
		return null;
	}

	clientSize(element: Element): {width: number; height: number} {
		const box = getContentBoxSize(this, element);
		return {
			width: Math.round(box?.width ?? 0),
			height: isRootBox(element)
				? this.initialBlock.style.height.value
				: Math.round(box?.height ?? 0),
		};
	}

	// A box the tree does not decompose (an inline, a run member) has no
	// readable extent and falls back to its client size.
	scrollSize(element: Element): {width: number; height: number} {
		const extent = element.isConnected ? this.getScrollExtent(element) : null;
		const box = getContentBoxSize(this, element);
		return {
			width: extent?.width ?? Math.round(box?.width ?? 0),
			height: isRootBox(element)
				? getDocumentContentHeight(this)
				: (extent?.height ?? Math.round(box?.height ?? 0)),
		};
	}

	// A visible axis does not scroll and pins to 0. hidden scrolls
	// programmatically, as in a browser. Null where the layout cannot
	// determine the extent, which must not be clamped against.
	scrollRange(element: Element, axis: "left" | "top"): number | null {
		if (
			!isScrollingOverflow(getUsedOverflow(element, axis === "top" ? "y" : "x"))
		) {
			return 0;
		}
		const extent = this.getScrollExtent(element);
		const size = extent === null
			? null
			: axis === "top" ? extent.height : extent.width;
		const rect = this.getRect(element);
		if (size === null || !rect) {
			return null;
		}
		// The extent reaches the far padding edge, as scrollHeight does, so
		// the port it scrolls in is the padding box, as clientHeight is.
		const border = this.nodeMap.get(element)?.style.border;
		const box = getBoxModel(element);
		const port = axis === "top"
			? rect.height -
				(border?.top ?? box.borderTopWidth) -
				(border?.bottom ?? box.borderBottomWidth)
			: rect.width -
				(border?.left ?? box.borderLeftWidth) -
				(border?.right ?? box.borderRightWidth);
		return Math.max(0, size - Math.round(port));
	}

	// Innermost first. Each scroll moves the element in every outer port's
	// coordinates, so the rect is re-read per level. What remains is the
	// screen's to reveal.
	alignmentDelta(
		start: number,
		end: number,
		portStart: number,
		portEnd: number,
		align: ScrollLogicalPosition,
	): number {
		return getAlignmentDelta(start, end, portStart, portEnd, align);
	}

	revealInScrollPorts(
		element: Element,
		block: ScrollLogicalPosition = "nearest",
		inline: ScrollLogicalPosition = "nearest",
	): void {
		revealRectInScrollPorts(
			this,
			element,
			() => this.getRect(element),
			block,
			inline,
		);
	}

	/** Scrolls every port around a caret so the caret shows, nearest first. */
	revealCaret(node: Node, offset: number): void {
		const box = getNodeType(node) === node.ELEMENT_NODE
			? (node as Element)
			: flatParentElement(node);
		if (box === null) {
			return;
		}
		revealRectInScrollPorts(
			this,
			box,
			() => {
				const caret = this.getCaretRect(node, offset);
				if (caret !== null) {
					return new this.domRect(caret.x, caret.y, 1, 1);
				}
				const content = this.contentRect(box);
				return content === null
					? null
					: new this.domRect(content.x, content.y, 1, 1);
			},
			"nearest",
			"nearest",
		);
	}

	// What clips the element between it and `root`, or the viewport: the
	// overflow of the boxes that contain it, and not the root's own.
	getClipWithin(element: Element, root: Element | null): ClipRect | null {
		const top = root ?? element.ownerDocument.documentElement;
		return top === null
			? null
			: getPositionedClip(this, element, top, null, root !== null);
	}

	getRect(element: Element): DOMRect | null {
		if (import.meta.litest) {
			checkLayoutCurrent(this, "getRect");
		}
		const display = getLayoutDisplay(element);

		// The layout node a hidden element keeps is a placeholder holding its
		// slot, not a box (CSSOM View §4).
		if (display === "none") {
			return null;
		}

		// An element inside <math> covers the cells that render its text.
		const math = getEnclosingMath(this, element);
		if (math !== null && math !== element) {
			const rects = getMathNodeRects(this, math, element);
			return rects.length === 0 ? null : unionRects(this, rects);
		}

		// A blockified box's layout node is the truth, not the text
		// union the run machinery below reports, but only once one has been
		// built.
		const blockified =
			isBlockifiedByLayout(element) && this.nodeMap.has(element);

		if (!blockified && isInlineDisplay(display)) {
			if (isAtomicInline(display)) {
				const rect = findInlineBlock(this, element)?.rect ?? null;
				if (rect) {
					return rect;
				}
			}

			if (display === "inline" && holdsBlock(element)) {
				const rects = getSplitInlineRects(this, element)
					.filter((rect) => rect.width !== 0 && rect.height !== 0);
				if (rects.length > 0) {
					return unionRects(this, rects);
				}
			}

			const rectTexts = getRectTexts(this, element);
			if (rectTexts.length > 0) {
				const rects: LineRect[] = rectTexts.map((rectText) => rectText.rect);
				if (display === "inline") {
					rects.push(...getAtomicContentRects(this, element));
				}
				return unionRects(this, rects);
			}
			if (display === "inline") {
				const atomic = getAtomicContentRects(this, element);
				if (atomic.length > 0) {
					return unionRects(this, atomic);
				}
			}

			// Nothing on a line and nothing to show is no box at all.
			if (!isInFlatTree(element) || isHiddenByAncestor(this, element)) {
				return null;
			}

			// An empty inline gets a zero-width rect at its position, as in a
			// browser. The block fallback below would give it the layout node's
			// width, which for an empty inline is its containing block's.
			// inline-block keeps the fallback, since its node IS its box.
			if (display === "inline") {
				const elementLayoutNode = runLayoutNode(this, element);
				if (elementLayoutNode) {
					const position = getAbsolutePosition(this, elementLayoutNode);
					return new this.domRect(position.x, position.y, 0, 0);
				}
				// An empty inline that does not open its run still has a place:
				// the cursor the line had reached, so the span in
				// `<div>ab<span></span>cd</div>` sits at 2.
				const run = getBox(this, element);
				if (run?.layoutNode) {
					const origin = getAbsolutePosition(this, run.layoutNode);
					const cursor = getInlineCursorBefore(
						run.fragments,
						run.parent !== null ? run.container : null,
						element,
					);
					return new this.domRect(
						origin.x + cursor.x,
						origin.y + cursor.y,
						0,
						0,
					);
				}
				// Removed, or never laid out.
				return null;
			}
		}

		const layoutNode =
			this.nodeMap.get(element) ?? runLayoutNode(this, element);

		if (!layoutNode) {
			return null;
		}

		const {x, y} = getDocumentPosition(this, layoutNode);

		return new this.domRect(
			x,
			y,
			getComputedWidth(layoutNode),
			getComputedHeight(layoutNode),
		);
	}

	getRects(node: Node): DOMRect[] {
		if (import.meta.litest) {
			checkLayoutCurrent(this, "getRects");
		}
		const math = getEnclosingMath(this, node);
		if (math !== null && math !== node) {
			return getMathNodeRects(this, math, node);
		}
		// Everything but true inline content is an atomic box with one rect,
		// inline-block included. An <input> has no text runs at all, and
		// returning none made it invisible to elementFromPoint.
		if (getNodeType(node) === node.ELEMENT_NODE) {
			const element = node as Element;
			if (getUsedDisplay(element) !== "inline") {
				const rect = this.getRect(element);
				return rect ? [rect] : [];
			}
		}

		if (
			getNodeType(node) === node.ELEMENT_NODE && holdsBlock(node as Element)
		) {
			return getSplitInlineRects(this, node as Element);
		}
		// One rect per text run per line it spans.
		const rects = getRectTexts(this, node).map(({rect}) =>
			new this.domRect(rect.x, rect.y, rect.width, rect.height),
		);
		return rects.length === 0 && getNodeType(node) === node.ELEMENT_NODE
			? getAtomicContentRects(this, node as Element)
			: rects;
	}

	// What Range.getClientRects reports, and what the painter reads for the
	// caret and selection. A collapsed range yields one zero-width caret
	// rect. A spanning range yields a rect per contiguous selected run per
	// line.
	getRangeRects(range: Range): DOMRect[] {
		if (!range.collapsed) {
			return getRangeSpans(this, range).map((run) => run.rect);
		}
		const caret = this.getCaretRect(range.startContainer, range.startOffset);
		return caret === null ? [] : [caret];
	}

	/**
	 * The zero-width rect of a caret at the point. Between two nodes, and in
	 * a text node that shows nothing, it stands at the margin edge of the
	 * inline box before it, or else at the start of the one after it.
	 */
	getCaretRect(node: Node, offset: number): DOMRect | null {
		if (getNodeType(node) === node.TEXT_NODE) {
			const shown = this.getRects(node).length > 0;
			return (shown
				? getCaretRectInFragment(this, node as Text, offset)
				: null) ??
				getCaretRectBetween(this, node.previousSibling, node.nextSibling) ??
				getCaretRectInFragment(this, node as Text, offset);
		}
		const next = node.childNodes[offset];
		if (next !== undefined && isLineBreak(next)) {
			return this.getRects(next)[0] ?? null;
		}
		const between = getCaretRectBetween(
			this,
			offset > 0 ? node.childNodes[offset - 1] : null,
			next ?? null,
		);
		if (between !== null) {
			return between;
		}
		const point = textPointAt(node, offset);
		return point === null
			? null
			: getCaretRectInFragment(this, point[0], point[1]);
	}

	// One text node's share of the work above. A highlight narrows its
	// ranges to the node it is painting over, and has no live range to
	// hand getRangeSpans.
	getTextSpans(
		textNode: Text,
		from: number,
		to: number,
		prepared?: PreparedFragment[],
	): Array<{rect: DOMRect; text: string}> {
		return to > from
			? getSelectionSpans(this, textNode, from, to, prepared)
			: [];
	}

	// The text a text node's boxes show, in logical order, as innerText
	// reads it: white space processed, case transformed, and a preserved
	// newline between two lines kept. A soft wrap is no break, and the
	// space it swallowed is a space again.
	// The one-line text of a <math> element, for innerText. The DOM asks
	// here rather than importing the MathML layout, which reads the DOM.
	getMathText(element: Element): string {
		return loadMathML().linearizeMath(element);
	}

	getRenderedText(textNode: Text): string {
		const data = textNode.data;
		const whiteSpace = getWhiteSpace(textNode);
		const keepsBreaks =
			isSpacePreserving(whiteSpace) || whiteSpace === "pre-line";
		let text = "";
		let previous: number | null = null;
		for (const fragment of this.lineFragments(textNode)) {
			if (previous !== null) {
				const gap = data.slice(previous, fragment.startOffset);
				const breaks = gap.replace(
					keepsBreaks ? NOT_FORCED_BREAKS : NOT_SEPARATORS,
					"",
				);
				if (breaks.length > 0) {
					text += breaks;
				} else if (gap.length > 0 && !text.endsWith(" ")) {
					text += " ";
				}
			}
			text += renderWhiteSpace(
				data.slice(fragment.startOffset, fragment.endOffset),
				whiteSpace,
			);
			previous = fragment.endOffset;
		}
		const parent = flatParentElement(textNode);
		return parent === null
			? text
			: applyTextTransform(text, getComputedValue(parent, "text-transform"));
	}

	// The one place laid-out lines get their data ranges. Range geometry,
	// the caret, the painter and textarea navigation all read them here.
	// Two lines exist that no layout fragment produces (the row after a
	// value's final newline, and the sole row of an empty value) because a
	// caret rests on both.
	lineFragments(textNode: Text): LineFragment[] {
		const data = textNode.data;
		const lines: LineFragment[] = getRectTexts(this, textNode);
		// The caret's row after a final Enter: one line below the last, at the
		// same left edge.
		if (lines.length > 0 && FORCED_BREAK.test(data.charAt(data.length - 1))) {
			const last = lines[lines.length - 1].rect;
			lines.push({
				rect: new this.domRect(last.x, last.y + last.height, 0, last.height),
				column: 0,
				startOffset: data.length,
				endOffset: data.length,
				visualBase: null,
			});
		}
		// Empty text's one line sits at the containing block's content-box
		// origin, where a caret rests in an empty text control. An inline
		// parent is passed over: empty, it has no line of its own to place
		// the text on.
		if (lines.length === 0) {
			for (
				let parent = flatParentElement(textNode);
				parent;
				parent = flatParentElement(parent)
			) {
				if (isInlineBox(parent)) {
					continue;
				}
				const content = this.contentRect(parent);
				if (content) {
					lines.push({
						rect: new this.domRect(
							Math.round(content.x),
							Math.round(content.y),
							0,
							this.getRect(parent)!.height || 1,
						),
						column: 0,
						startOffset: 0,
						endOffset: 0,
						visualBase: null,
					});
				}
				break;
			}
		}
		return lines;
	}

	// Where a point lands in text: in the painted line under root that is
	// nearest by row, of the lines that near the one nearest by column to
	// its own cells, and of those the first in the tree, then at the offset
	// in it by column, where landing past the last character means after
	// it. Painted leaves out text that is not visible, and what a box clips
	// away. Without clampToNearestLine only a line on the point's row is
	// taken.
	caretPositionFromPoint(
		x: number,
		y: number,
		root: Node,
		clampToNearestLine = false,
	): {node: Text; offset: number} | null {
		// Math has no text runs. Its cells know what text they render.
		const math = getEnclosingMath(this, root);
		if (math !== null) {
			const origin = getMathOrigin(this, math);
			return origin === null
				? null
				: loadMathML().findMathPosition(
					getMathBox(this, math),
					x - origin.x,
					y - origin.y,
				);
		}
		return findCaret(
			this,
			root,
			x,
			y,
			clampToNearestLine,
			getNodeType(root) === root.ELEMENT_NODE
				? getRootClip(this, root as Element, x, y)
				: null,
		);
	}

	// Painting starts at the body, unless its content sits in the root's boxes:
	// a body that is inline, inline-block or display: contents, or was removed.
	getPaintRoot(): Element {
		const body = this.window.document.body as Element | null;
		const display = body && getDeclaredDisplay(body);
		return display === null ||
			display === "contents" ||
			display.startsWith("inline")
			? this.rootElement
			: body!;
	}

	/** A document point in the space the element's boxes are laid out in. */
	getPointInSpaceOf(
		element: Element,
		x: number,
		y: number,
	): {x: number; y: number} {
		if (!this.isInFixedSpace(element)) {
			return {x, y};
		}
		const cell = getCellSize(this.window.document);
		return {
			x: x - this.window.scrollX / cell.width,
			y: y - this.window.scrollY / cell.height,
		};
	}

	// The inverse of the paint order collectStackingLayers produces. A
	// positioned box is probed at its CONTEXT, not through its parents, so a
	// box hanging outside its parent's rect is still clickable.
	hitTest(
		root: Element,
		x: number,
		y: number,
		topLayer: Set<Element>,
		scroll: DocumentScroll,
	): Element | null {
		const layers = collectStackingLayers(this, topLayer);
		const paintRoot = root === this.window.document.documentElement
			? this.getPaintRoot()
			: root;
		for (const element of [...topLayer].reverse()) {
			if (!flatIsConnected(element)) {
				continue;
			}
			const fixed = this.isInFixedSpace(element);
			const hit = hitTestContext(
				this,
				element,
				fixed ? x - scroll.scrollCol : x,
				fixed ? y - scroll.scrollRow : y,
				layers,
				scroll,
			);
			if (hit) {
				return hit;
			}
		}
		return hitTestContext(this, paintRoot, x, y, layers, scroll);
	}

	// The observer drain calls this once per mutation batch. The cascade calls
	// it for style changes no record describes. Every entry that moves geometry
	// announces it here, and the pass itself moves nothing unannounced.
	invalidateFrame(whole = true): void {
		const document = this.rootElement.ownerDocument;
		if (document === null) {
			return;
		}
		usedValuesChanged(document);
		this.geometryMoved = true;
		this.stackingLayers = null;
		this.contextOrigins = null;
		this.clean = false;
		if (whole) {
			this.wholeDamage = true;
		}
	}

	// A node re-enumerates its whole subtree, because run membership may
	// have changed. No node means an UNBOUNDED change (a stylesheet
	// reparse, a shadow attachment, the bidi flip), and the record of what
	// is derived is dropped whole.
	invalidate(node?: Node): void {
		// Before the first pass nothing is derived, and that pass builds the
		// whole tree from the styles as they are then. Walking the tree now,
		// as attaching a page to its terminal does, matched every rule
		// against every element for nothing.
		if (!this.nodeMap.has(this.rootElement)) {
			this.invalidateFrame();
			return;
		}
		if (node === undefined) {
			// Every box re-derives, and takes its style as it does. The root
			// element is no container's box, so it is restyled on its own.
			this.derivedContainers = new WeakSet<Element>();
			this.restyled.add(this.rootElement);
			this.touched = "all";
			this.invalidateFrame();
			return;
		}
		if (this.inPass) {
			invalidateSubtree(this, node);
		} else {
			this.changedSubtrees.add(node);
		}
		this.repaint(node);
	}

	/** Has the next frame paint the node's rows, whatever moved in them. */
	repaint(node: Node): void {
		const element = getNodeType(node) === node.ELEMENT_NODE
			? node as Element
			: flatParentElement(node);
		const {restyledForPaint} = this;
		// The root's and body's backgrounds cover rows neither box has.
		if (
			element === null ||
			element === this.rootElement ||
			element === element.ownerDocument.body ||
			restyledForPaint.size >= MAX_RESTYLED
		) {
			this.invalidateFrame();
			return;
		}
		restyledForPaint.set(element, null);
		this.invalidateFrame(false);
	}

	handleMutations(mutations: MutationRecord[]): void {
		if (!this.built) {
			return;
		}
		if (import.meta.litest) {
			for (const record of mutations) {
				noteLayoutChange(
					this,
					record.type === "attributes"
						? "attribute"
						: record.type === "childList" ? "children" : "text",
				);
			}
		}
		const records = (this.records ??= []);
		for (const record of mutations) {
			records.push(record);
			this.noteOverlapChange(record.target);
		}
		if (records.length > MAX_RECORDS) {
			applyRecords(this);
		}
	}

	// The slot was given other nodes, and `moved` are those that weren't in it.
	slotChanged(slot: Element, moved: Node[]): void {
		if (!this.built) {
			return;
		}
		const slotted = (this.slotted ??= new Map());
		slotted.set(slot, slotted.get(slot) ?? false);
		this.noteOverlapChange(slot);
		for (const node of moved) {
			slotted.set(node, true);
		}
		// The slot itself may be in no slot.
		this.slotsLeft(moved);
	}

	// The nodes left the slot they were in, for another or for none.
	slotsLeft(nodes: readonly Node[]): void {
		if (this.built) {
			for (const node of nodes) {
				(this.unslotted ??= new Set()).add(node);
			}
		}
	}

	// Whatever measured the element measured it under the style that is
	// gone, and nothing about the space it was offered says so.
	// Deliberately over-approximate: a change that moves no geometry costs
	// a re-measurement, and one that moves geometry is never missed.
	styleInvalidated(element: Element): void {
		if (!this.built) {
			return;
		}
		if (import.meta.litest) {
			noteLayoutChange(this, "style");
		}
		this.restyled.add(element);
		this.noteOverlapChange(element);
	}

	noteOverlapChange(node: Node): void {
		if (this.overlapElements.size > 0) {
			(this.overlapChanges ??= new Set()).add(node);
		}
	}

	// A chain reaching a fixed box puts the geometry in viewport space
	// rather than document space.
	// Read from the boxes, whose position type is a field, rather than
	// from every ancestor's computed style. A box laid out in an
	// inline-block's own context has no parent past it, and the elements
	// answer from there.
	isInFixedSpace(element: Element): boolean {
		let box: Element | null = element;
		while (box !== null && !this.nodeMap.has(box)) {
			box = flatParentElement(box);
		}
		let node = box === null ? undefined : this.nodeMap.get(box);
		for (; node !== undefined; node = node.parent ?? undefined) {
			if (node.style.positionType === "fixed") {
				return true;
			}
			if (node.parent === null && node !== this.initialBlock) {
				break;
			}
		}
		if (node === undefined) {
			return false;
		}
		for (let el: Element | null = element; el; el = flatParentElement(el)) {
			if (getPosition(el) === "fixed") {
				return true;
			}
		}
		return false;
	}

	/** The principal box of an element, or null before its container derived one. */
	getBox(element: Element): Box | null {
		return this.boxes.get(element) ?? null;
	}
}

// An inline box split around a block-level box in its flow, as
// <a><img style="display:block"></a> is.
function holdsBlock(element: Element): boolean {
	for (const child of flatChildren(element)) {
		if (getNodeType(child) !== child.ELEMENT_NODE || isOutOfFlow(child)) {
			continue;
		}
		const display = getLayoutDisplay(child as Element);
		if (display === "none") {
			continue;
		}
		if (display === "inline" || display === "contents") {
			if (holdsBlock(child as Element)) {
				return true;
			}
		} else if (!isInlineDisplay(display)) {
			return true;
		}
	}
	return false;
}

// A split inline's fragments on either side of a block, and the block-level
// boxes between them, in tree order (cssom-view-1 §6.1).
function getSplitInlineRects(layout: Layout, element: Element): DOMRect[] {
	const rects: DOMRect[] = [];
	for (const child of flatChildren(element)) {
		if (getNodeType(child) === child.ELEMENT_NODE && isOutOfFlow(child)) {
			continue;
		}
		if (getNodeType(child) === child.ELEMENT_NODE && isDisplayContents(child)) {
			rects.push(...getSplitInlineRects(layout, child as Element));
		} else {
			rects.push(...layout.getRects(child));
		}
	}
	return rects;
}

export function adoptTerminalReordering(layout: Layout): void {
	if (layout.terminalReordersText) {
		layout.invalidate();
		return;
	}
	layout.terminalReordersText = true;
	// Every measured line was built for the other contract.
	invalidateTextMeasurement(layout);
}

export function invalidateTextMeasurement(layout: Layout): void {
	layout.invalidate();
	invalidateMeasuredNodes(layout);
}

// What a measure returned was for another width or another text contract.
function invalidateMeasuredNodes(layout: Layout): void {
	for (const layoutNode of getLiveLayoutNodes(layout)) {
		if (layoutNode.measureSubject !== null) {
			layoutNode.invalidate();
		}
	}
}

// A sticky box's extent holds its descendants', so its rows before and
// after cover everything its shift moved. One that stays where it was reports
// what changed in it as any box does. One an inline-block lays out
// moves only within the box it flows in, inside the inline-block, so the
// inline-block's rows cover it.
function damageShiftedStickyBoxes(layout: Layout): void {
	layout.scrolled = false;
	const before = layout.stickyRows;
	const after = new Map<LayoutNode, StickyRows>();
	for (const element of layout.stickyElements ?? []) {
		const node = layout.nodeMap.get(element);
		if (node?.style.positionType !== "sticky") {
			layout.stickyElements!.delete(element);
			continue;
		}
		const rows = getStickyRows(layout, node);
		if (rows === "unknown") {
			layout.wholeDamage = true;
			layout.collecting = false;
			continue;
		}
		if (rows === null) {
			continue;
		}
		after.set(node, rows);
		const old = before.get(node);
		if (
			old === undefined ||
			old.top !== rows.top ||
			old.fixed !== rows.fixed ||
			old.shift !== rows.shift
		) {
			pushDamage(layout, rows.top, rows.bottom, rows.fixed);
			// One that has just turned sticky was painted unshifted.
			const {shift} = rows;
			const painted =
				old ?? {...rows, top: rows.top - shift, bottom: rows.bottom - shift};
			pushDamage(layout, painted.top, painted.bottom, painted.fixed);
		}
		before.delete(node);
	}
	for (const old of before.values()) {
		pushDamage(layout, old.top, old.bottom, old.fixed);
	}
	layout.stickyRows = after;
}

interface StickyRows {
	top: number;
	bottom: number;
	fixed: boolean;
	shift: number;
}

// The document rows a sticky box paints on, and its shift. Null for one
// that shows nowhere, and "unknown" for one whose rows no extent in the
// document's rows covers.
function getStickyRows(
	layout: Layout,
	node: LayoutNode,
): StickyRows | null | "unknown" {
	let root: LayoutNode = node;
	for (; root.parent !== null; root = root.parent) {
		if (root.style.displayType === "none") {
			return null;
		}
	}
	if (root === layout.initialBlock) {
		const extent = paintExtent(node, layout.initialBlock);
		if (extent === undefined) {
			return null;
		}
		const moved = getScrollShift(layout, node).y;
		return {
			top: extent.top + moved,
			bottom: extent.bottom + moved,
			fixed: isInFixedSpace(node),
			shift: getStickyShift(layout, node).y,
		};
	}
	const host = contextHosts.get(root);
	if (host === undefined || !host.isConnected) {
		return null;
	}
	const shift = getStickyShift(layout, node).y;
	const hostNode =
		getLayoutNode(layout, host) ?? getBox(layout, host)?.layoutNode;
	const extent = hostNode
		? paintExtent(hostNode, layout.initialBlock)
		: undefined;
	if (!hostNode || extent === undefined) {
		return "unknown";
	}
	const moved = getScrollShift(layout, hostNode).y;
	return {
		top: extent.top + moved,
		bottom: extent.bottom + moved,
		fixed: isInFixedSpace(hostNode),
		shift,
	};
}

function isInFixedSpace(node: LayoutNode): boolean {
	for (let current: LayoutNode | null = node;
		current;
		current = current.parent) {
		if (current.style.positionType === "fixed") {
			return true;
		}
	}
	return false;
}

export function framePainted(layout: Layout): void {
	layout.geometryMoved = false;
	layout.damage = [];
	layout.wholeDamage = false;
	layout.restyledForPaint.clear();
	layout.selectionMoved = false;
}

// This many ranges are merged where they touch, and a frame whose ranges stay
// apart repaints whole. It bounds what a document never painted keeps.
const MAX_DAMAGE = 64;

function addDamage(
	layout: Layout,
	node: LayoutNode,
	top: number,
	bottom: number,
	fixed: boolean,
): void {
	const shift = getScrollShift(layout, node).y;
	pushDamage(layout, top + shift, bottom + shift, fixed);
}

function pushDamage(
	layout: Layout,
	top: number,
	bottom: number,
	fixed: boolean,
): void {
	if (!layout.collecting || bottom <= top) {
		return;
	}
	const {damage} = layout;
	if (damage.length >= MAX_DAMAGE) {
		mergeDamage(damage);
		if (damage.length > MAX_DAMAGE / 2) {
			layout.wholeDamage = true;
			layout.collecting = false;
			layout.damage = [];
			return;
		}
	}
	damage.push([top, bottom, fixed]);
}

// Joins the ranges that touch, in place.
function mergeDamage(damage: Array<[number, number, boolean]>): void {
	damage.sort((a, b) => Number(a[2]) - Number(b[2]) || a[0] - b[0]);
	let count = 0;
	for (let index = 0; index < damage.length; index++) {
		const range = damage[index];
		const last = count === 0 ? null : damage[count - 1];
		if (last !== null && last[2] === range[2] && range[0] <= last[1]) {
			last[1] = Math.max(last[1], range[1]);
		} else {
			damage[count++] = range;
		}
	}
	damage.length = count;
}

function isSameLines(
	node: LayoutNode,
	a: Lines | undefined,
	b: Lines | undefined,
): boolean {
	if (a === b) {
		return true;
	}
	if (
		a === undefined ||
		b === undefined ||
		(a.containerWidth !== b.containerWidth && !isStartAligned(node))
	) {
		return false;
	}
	return drawsSameLines(a, b);
}

// Whether a box's lines start at its left edge whatever width they broke
// against, so that width alone moves none of them.
function isStartAligned(node: LayoutNode): boolean {
	const owner = node.owner as Node | null;
	const element = owner === null
		? null
		: getNodeType(owner) === owner.ELEMENT_NODE
		? (owner as Element)
		: flatParentElement(owner);
	if (element === null || getTextStyle(element).direction === "rtl") {
		return false;
	}
	const align = CSSValues.getLineAlignment(getTextStyle(element).textAlign);
	return align !== "center" &&
		align !== "right" &&
		align !== "end" &&
		!CSSValues.mentions(getTextStyle(element).textIndent, "%");
}

// Whether a box that only grew or shrank downward draws its other rows as it
// did: a flat fill, borders at its sides, a clip.
function isPlainBox(layout: Layout, node: LayoutNode): boolean {
	const element = node.owner as Element | null;
	return element !== null &&
		getNodeType(element) === element.ELEMENT_NODE &&
		!isReplacedBox(element) &&
		!isMathRoot(element) &&
		!layout.getBox(element)?.fragments &&
		getComputedValue(element, "background-image") === "none" &&
		getComputedValue(element, "outline-style") === "none" &&
		getComputedValue(element, "box-shadow") === "none" &&
		getComputedValue(element, "display") !== "list-item";
}

// Whether a box draws anything of its own that its size or place decides:
// a fill, a border, an outline, a marker, a clip. One that draws nothing
// changes no cell by moving, and what it holds reports its own moves.
function paintsOwnBox(layout: Layout, node: LayoutNode): boolean {
	const owner = node.owner as Node | null;
	// A run paints its lines from its origin, whatever its size.
	if (owner === null || getRun(layout, node) !== null) {
		return false;
	}
	if (getNodeType(owner) !== owner.ELEMENT_NODE) {
		return false;
	}
	const element = owner as Element;
	const style = node.style;
	if (
		style.clipsOverflow ||
		style.border.top !== 0 ||
		style.border.right !== 0 ||
		style.border.bottom !== 0 ||
		style.border.left !== 0 ||
		(style.displayType !== "block" &&
			style.displayType !== "flex" &&
			style.displayType !== "grid") ||
		isReplacedBox(element) ||
		isMathRoot(element) ||
		layout.getBox(element)?.fragments
	) {
		return true;
	}
	const fill = getComputedValue(element, "background-color");
	return !(fill === "transparent" || fill === "rgba(0, 0, 0, 0)") ||
		getComputedValue(element, "background-image") !== "none" ||
		getComputedValue(element, "outline-style") !== "none" ||
		getComputedValue(element, "box-shadow") !== "none" ||
		getComputedValue(element, "clip-path") !== "none" ||
		getComputedValue(element, "display") === "list-item";
}

// The tree is one: every child names the node that holds it, no node is
// held twice, and every node that hangs from another is reachable from
// the root, so no box is laid out where nothing paints it. A box belongs
// to a connected element that generates one.
function checkTreeShape(layout: Layout): string[] {
	const problems: string[] = [];
	const seen = new Set<LayoutNode>();
	const name = (node: LayoutNode): string => {
		const owner = node.owner as Node | null;
		return owner === null
			? "anonymous"
			: getNodeType(owner) === owner.ELEMENT_NODE
			? getElementLabel(owner as Element)
			: "#text";
	};
	const visit = (node: LayoutNode): void => {
		if (seen.has(node)) {
			problems.push(`${name(node)} held twice`);
		}
		seen.add(node);
		for (const child of node.children) {
			if (child.parent !== node) {
				problems.push(`${name(child)} names another parent`);
			}
			visit(child);
		}
	};
	// The root, and the formatting context of every box that lays its own
	// content out, which a run measures and no parent holds.
	visit(layout.initialBlock);
	const document = layout.rootElement.ownerDocument!;
	for (const each of flatDescendants(document.documentElement!)) {
		if (getNodeType(each) !== each.ELEMENT_NODE) {
			continue;
		}
		const context = layout.boxes.get(each as Element)
			?.independentFormattingContext;
		if (context && !seen.has(context)) {
			visit(context);
		}
	}
	for (const [domNode, node] of layout.nodeMap) {
		if (node.parent !== null && !seen.has(node)) {
			problems.push(`${name(node)} hangs where the root cannot reach`);
		}
		if (node.parent === null && !seen.has(node) && flatIsConnected(domNode)) {
			problems.push(`${name(node)} is held by no box`);
		}
		if (
			seen.has(node) &&
			getNodeType(domNode) === domNode.ELEMENT_NODE &&
			isOutOfFlow(domNode) &&
			getPosition(domNode as Element) !== "fixed"
		) {
			const containingBlock = getContainingBlockLayoutNode(
				layout,
				domNode as Element,
			);
			if (
				containingBlock !== null &&
				!isReachableFrom(node.parent, containingBlock)
			) {
				problems.push(
					`${name(node)} hangs out of its containing block's reach`,
				);
			}
		}
		if (
			seen.has(node) &&
			getNodeType(domNode) === domNode.ELEMENT_NODE &&
			isDisplayContents(domNode as Element)
		) {
			problems.push(`${name(node)} has a box and generates none`);
		}
		if (seen.has(node) && !flatIsConnected(domNode)) {
			problems.push(`${name(node)} has a box and is not in the document`);
		}
	}
	return problems;
}

/**
 * Checks each frame's layout against a solve from nothing, for tests:
 * every box where a layout of the same document, built new with nothing
 * kept, would place it. Run at every frame, not every solve, since a
 * change that wrongly asks for no solve leaves the last one standing. A
 * box placed elsewhere throws, naming the boxes.
 */
export function checkLayoutFromScratch(layout: Layout): void {
	const shape = checkTreeShape(layout);
	if (shape.length > 0) {
		throw createInvariantError(
			`The layout tree is malformed: ${shape.slice(0, 8).join("; ")}`,
		);
	}
	const document = layout.window.document;
	const elements = getCheckedNodes(document);
	const rectText = (rect: DOMRect | null): string =>
		rect === null ? "none" : `${rect.x},${rect.y} ${rect.width}x${rect.height}`;
	// Each element's box and scroll extent, and each text's line boxes.
	const describe = (from: Layout): string[] => elements.map((node) => {
		if (getNodeType(node) !== node.ELEMENT_NODE) {
			return from.getRects(node).map(rectText).join(" ");
		}
		const element = node as Element;
		const extent = from.getScrollExtent(element);
		return rectText(from.getRect(element)) +
			(extent === null ? "" : ` scroll ${extent.width}x${extent.height}`);
	});
	const before = describe(layout);
	const {width, height} = layout.initialContainingBlock;
	const scratch = new Layout(
		layout.window,
		width,
		height,
		layout.clusterWidths,
	);
	scratch.terminalReordersText = layout.terminalReordersText;
	scratch.trace = null;
	let after: string[];
	try {
		scratch.performLayout();
		after = describe(scratch);
	} finally {
		scratch.dispose();
	}
	const differences: string[] = [];
	for (let index = 0; index < elements.length; index++) {
		if (before[index] !== after[index]) {
			const node = elements[index];
			const element = getNodeType(node) === node.ELEMENT_NODE
				? node as Element
				: null;
			differences.push(
				`${
					element === null ? "#text" : getElementLabel(element)
				} ${before[index]}, from nothing ${after[index]}`,
			);
		}
	}
	if (differences.length > 0) {
		throw createInvariantError(
			`A layout differs from one from nothing at ${
				differences.slice(0, 8).join("; ")
			}`,
		);
	}
}

// Drained rather than iterated. Building a box a broken inline handed
// over reaches containers of its own.
function syncDirtyRuns(layout: Layout): Set<Element> {
	const synced = new Set<Element>();
	while (layout.dirtyRunContainers.size > 0) {
		const containers = [...layout.dirtyRunContainers];
		layout.dirtyRunContainers.clear();
		for (const container of containers) {
			if (synced.has(container) || !isRendered(layout, container)) {
				continue;
			}
			synced.add(container);
			syncContainerRuns(layout, container);
		}
	}
	return synced;
}

// The elements and texts of the document and of every shadow tree in it,
// in tree order with each shadow tree after its host.
function getCheckedNodes(root: Node): Node[] {
	const nodes: Node[] = [];
	const visit = (parent: Node): void => {
		for (const child of parent.childNodes) {
			const type = getNodeType(child);
			if (type === child.TEXT_NODE) {
				nodes.push(child);
			} else if (type === child.ELEMENT_NODE) {
				nodes.push(child);
				const shadow = getShadowRoot(child as Element);
				if (shadow !== null) {
					visit(shadow);
				}
				visit(child);
			}
		}
	};
	visit(root);
	return nodes;
}

// A read of layout between passes finds what the last pass left, which
// must describe the document as it is, unless it asks for the frame as
// painted.
function checkLayoutCurrent(layout: Layout, read: string): void {
	if (
		layout.inPass ||
		layout.readingPainted ||
		!layout.built ||
		!(layout.initialBlock.stale ||
			layout.invalidatedNodes.size > 0 ||
			layout.dirtyRunContainers.size > 0 ||
			layout.records !== null ||
			layout.slotted !== null ||
			layout.restyled.size > 0)
	) {
		return;
	}
	const pending = [
		layout.initialBlock.stale ? "root" : "",
		layout.invalidatedNodes.size > 0 ? "nodes" : "",
		layout.dirtyRunContainers.size > 0 ? "runs" : "",
		layout.records !== null ? "records" : "",
		layout.slotted !== null ? "slots" : "",
		layout.restyled.size > 0 ? "restyled" : "",
	].filter(Boolean).join(" ");
	const trace = getLayoutTrace(layout);
	if (trace !== null) {
		noteLayoutMiss(trace, `stale read\t${read}\t${pending}`);
		return;
	}
	throw createInvariantError(
		`A ${read} read layout with work pending: ${pending}`,
	);
}

// What the trace keeps across passes: each element's geometry at the
// last pass's end, the changes heard since, and the counts written out.
interface LayoutTrace {
	geometry: WeakMap<Element, string>;
	changes: Set<string>;
	counts: Map<string, number>;
	// By the mode of the element read, each distinct set of style reads.
	readSets: Map<string, Map<string, number>>;
	examples: Map<string, string[]>;
	passes: {count: number};
	pass: TracedPass | null;
}

interface TracedPass {
	marked: Set<Element>;
	// The boxes whose subtree the solve visits, which places what is in it.
	visited: Set<Element>;
	log: ReturnType<typeof createStyleReadLog>;
	outer: ReturnType<typeof beginStyleReads>;
}

function getLayoutTrace(layout: Layout): LayoutTrace | null {
	if (layout.trace === undefined) {
		// The counts are the process's, which every page adds to.
		const scope = globalThis as {
			termdomLayoutCounts?: Map<string, number>;
			termdomLayoutReadSets?: Map<string, Map<string, number>>;
			termdomLayoutPasses?: {count: number};
			termdomLayoutExamples?: Map<string, string[]>;
		};
		layout.trace = getEnvVar("TERMDOM_TRACE")
			? {
				geometry: new WeakMap(),
				changes: new Set(),
				counts: (scope.termdomLayoutCounts ??= new Map()),
				readSets: (scope.termdomLayoutReadSets ??= new Map()),
				passes: (scope.termdomLayoutPasses ??= {count: 0}),
				examples: (scope.termdomLayoutExamples ??= new Map()),
				pass: null,
			}
			: null;
	}
	return layout.trace;
}

function noteLayoutChange(layout: Layout, change: string): void {
	getLayoutTrace(layout)?.changes.add(change);
}

function noteLayoutExample(
	trace: LayoutTrace,
	kind: string,
	example: string,
): void {
	const examples = trace.examples.get(kind) ?? [];
	if (examples.length < 12) {
		examples.push(example);
		trace.examples.set(kind, examples);
	}
}

function noteLayoutMiss(trace: LayoutTrace, key: string): void {
	trace.counts.set(key, (trace.counts.get(key) ?? 0) + 1);
}

function describeLayoutMode(element: Element): string {
	const display = getLayoutDisplay(element);
	return isOutOfFlow(element) ? `${display} out-of-flow` : display;
}

// In the document's space, so a scroll, which moves boxes on the screen
// and sticky boxes with it and lays out nothing, changes none of it.
function describeGeometry(layout: Layout, element: Element): string {
	const rect = layout.getRect(element);
	const extent = layout.getScrollExtent(element);
	// The shift the layout gives the box for scrolling, taken from the node
	// it is placed by, its own or its nearest box's, and from the box that
	// lays out each formatting context it is in.
	const shift = {x: 0, y: 0};
	for (let from: Element | undefined = element; from !== undefined;) {
		let node: LayoutNode | undefined;
		for (
			let at: Element | null = from;
			at !== null && node === undefined;
			at = flatParentElement(at)
		) {
			node =
				layout.nodeMap.get(at) ?? getBox(layout, at)?.layoutNode ?? undefined;
		}
		if (node === undefined) {
			break;
		}
		const each = getScrollShift(layout, node);
		shift.x += each.x;
		shift.y += each.y;
		let root = node;
		while (root.parent !== null) {
			root = root.parent;
		}
		from = contextHosts.get(root);
	}
	const position = rect === null
		? "none"
		: `${rect.x - shift.x},${rect.y - shift.y} ${rect.width}x${rect.height}`;
	return position +
		(extent === null ? "" : ` ${extent.width}x${extent.height}`);
}

// Marked: the pass is to derive, restyle or lay out the element's own box
// again, or the run it is measured in.
function isMarked(layout: Layout, element: Element): boolean {
	if (
		layout.invalidatedNodes.has(element) ||
		layout.restyled.has(element) ||
		layout.dirtyRunContainers.has(element) ||
		isTouched(layout, element)
	) {
		return true;
	}
	const node = layout.nodeMap.get(element);
	if (node !== undefined) {
		return node.selfStale;
	}
	const container = getRunContainer(layout, element);
	return container !== null &&
		(layout.dirtyRunContainers.has(container) ||
			layout.nodeMap.get(container)?.stale === true);
}

function beginTracedPass(layout: Layout): TracedPass | null {
	const trace = getLayoutTrace(layout);
	if (trace === null || !layout.built) {
		return null;
	}
	const log = createStyleReadLog();
	const traced: TracedPass = {
		marked: new Set(),
		visited: new Set(),
		log,
		outer: beginStyleReads(log),
	};
	trace.pass = traced;
	return traced;
}

// What the pass is to do, once the restyles it applies are marked.
function markTracedPass(layout: Layout): void {
	const traced = layout.trace?.pass;
	if (traced == null) {
		return;
	}
	for (const node of getCheckedNodes(layout.window.document)) {
		if (getNodeType(node) !== node.ELEMENT_NODE) {
			continue;
		}
		if (isMarked(layout, node as Element)) {
			traced.marked.add(node as Element);
		}
		if (layout.nodeMap.get(node)?.stale) {
			traced.visited.add(node as Element);
		}
	}
}

// Each element the pass left: latent where it was marked and came out
// the same, live where it changed with nothing above it or itself
// marked, carried where it changed with a marked box above it.
function endTracedPass(layout: Layout, traced: TracedPass): void {
	endStyleReads(traced.outer);
	const trace = layout.trace!;
	trace.pass = null;
	const changes = [...trace.changes].sort().join("+") || "none";
	trace.changes.clear();
	for (const node of getCheckedNodes(layout.window.document)) {
		if (getNodeType(node) !== node.ELEMENT_NODE) {
			continue;
		}
		const element = node as Element;
		const now = describeGeometry(layout, element);
		const before = trace.geometry.get(element);
		trace.geometry.set(element, now);
		if (before === undefined) {
			continue;
		}
		const changed = before !== now;
		let kind: string;
		if (traced.marked.has(element)) {
			kind = changed ? "relaid" : "latent";
		} else if (!changed) {
			continue;
		} else {
			kind = "live";
			for (
				let above: Element | null = element;
				above !== null;
				above = getBoxParentElement(above)
			) {
				if (traced.marked.has(above) || traced.visited.has(above)) {
					kind = "carried";
					break;
				}
			}
		}
		noteLayoutMiss(
			trace,
			`${kind}\t${describeLayoutMode(element)}\t${changes}`,
		);
		if (kind === "live") {
			noteLayoutExample(
				trace,
				kind,
				`${getElementLabel(element)} ${before} to ${now} under ${
					getBoxParentElement(element)?.localName
				}`,
			);
		}
	}
	const reads = traced.log.reads ?? [];
	const byElement = new Map<Element, Set<string>>();
	for (let index = 0; index + 2 < reads.length; index += 3) {
		const element = reads[index] as Element;
		let set = byElement.get(element);
		if (set === undefined) {
			byElement.set(element, set = new Set());
		}
		set.add(reads[index + 1] as string);
	}
	for (const [element, set] of byElement) {
		const mode = element.isConnected ? describeLayoutMode(element) : "gone";
		let sets = trace.readSets.get(mode);
		if (sets === undefined) {
			trace.readSets.set(mode, sets = new Map());
		}
		const text = [...set].sort().join(",");
		sets.set(text, (sets.get(text) ?? 0) + 1);
	}
	const passes = ++trace.passes.count;
	if ((passes & (passes - 1)) === 0) {
		writeLayoutTrace(trace);
	}
}

function writeLayoutTrace(trace: LayoutTrace): void {
	writeTraceFile(
		"layout",
		() =>
			JSON.stringify({
				counts: [...trace.counts],
				readSets: [...trace.readSets].map(([mode, sets]) => [mode, [...sets]]),
				examples: [...trace.examples],
			}),
		trace.passes.count === 1,
	);
}

function getResultText(node: LayoutNode): string {
	const {left, top, width, height} = node.result;
	return `${left},${top} ${width}x${height}`;
}

function getResults(layout: Layout): Map<LayoutNode, string> {
	const results = new Map<LayoutNode, string>();
	for (const node of getLiveLayoutNodes(layout)) {
		results.set(node, getResultText(node));
	}
	return results;
}

// Only a pass writes a node's result.
function checkResultsKept(layout: Layout): void {
	const kept = layout.resultsAfterPass;
	if (kept == null) {
		return;
	}
	const written: string[] = [];
	for (const [node, result] of kept) {
		const now = getResultText(node);
		if (now !== result) {
			written.push(`${describeOwner(node)} ${result} then ${now}`);
		}
	}
	if (written.length > 0) {
		throw createInvariantError(
			`A layout result was written between passes at ${
				written.slice(0, 8).join("; ")
			}`,
		);
	}
}

function describeOwner(node: LayoutNode): string {
	const owner = node.owner as Node | null;
	return owner !== null && getNodeType(owner) === owner.ELEMENT_NODE
		? (owner as Element).localName
		: "box";
}

// A formatting context a box lays out for itself hangs off that box's
// measure, not off the tree, so a sync that changed one leaves the tree
// clean. Its box is measured again, and the tree with it.
function invalidateStaleMeasures(
	layout: Layout,
	synced: ReturnType<typeof syncDirtyRuns>,
): void {
	for (const container of synced) {
		const host = getEnclosingIndependentFormattingContext(layout, container);
		if (
			host !== null &&
			host.isConnected &&
			layout.boxes.get(host)!.independentFormattingContext!.stale
		) {
			invalidateEnclosingMeasure(layout, host);
		}
	}
}

// A box whose own formatting context went stale lays it out again in its
// measure, which is what is invalidated.
function flushStaleHosts(layout: Layout): void {
	if (layout.staleHosts.size === 0) {
		return;
	}
	for (const host of layout.staleHosts) {
		invalidateHost(layout, host);
	}
	layout.staleHosts.clear();
}

// The box's own node when it has one, a block in a flex or grid
// container, and the run that measures it when it sits on a line.
function invalidateHost(layout: Layout, host: Element): void {
	if (!host.isConnected) {
		return;
	}
	layout.nodeMap.get(host)?.invalidate();
	invalidateEnclosingMeasure(layout, host);
}

// The rows the selection paints on, or null when an end has no caret
// position to measure: those of its two ends, and of what lies between
// them in the tree, which beside another column is not all between them
// on the page.
function getSelectionRows(layout: Layout): [number, number] | null {
	const selection = layout.window.document.getSelection();
	const range = selection === null ? null : getDocumentRange(selection);
	if (range === null) {
		return null;
	}
	const start = layout.getCaretRect(range.startContainer, range.startOffset);
	const end = layout.getCaretRect(range.endContainer, range.endOffset);
	if (start === null || end === null) {
		return null;
	}
	let top = Math.min(start.y, end.y);
	let bottom = Math.max(
		start.y + Math.max(start.height, 1),
		end.y + Math.max(end.height, 1),
	);
	const add = (node: Node): void => {
		if (getNodeType(node) === node.ELEMENT_NODE) {
			const rows = getBoxRows(layout, node as Element);
			if (rows !== null) {
				top = Math.min(top, rows.top);
				bottom = Math.max(bottom, rows.bottom);
			}
		} else if (getNodeType(node) === node.TEXT_NODE) {
			for (const {rect} of layout.lineFragments(node as Text)) {
				top = Math.min(top, rect.y);
				bottom = Math.max(bottom, rect.y + Math.max(rect.height, 1));
			}
		}
	};
	// The first node wholly after the start, and the last wholly before
	// the end, then every sibling on from each up to where the two meet.
	const common = range.commonAncestorContainer;
	const boundary = (container: Node, offset: number): Node | null =>
		getNodeType(container) === container.TEXT_NODE
			? container
			: container.childNodes[offset] ?? null;
	let from: Node | null = range.startContainer;
	if (getNodeType(from) !== from.TEXT_NODE) {
		const child = boundary(from, range.startOffset);
		if (child !== null) {
			add(child);
		}
		from = child ?? from;
	}
	let to: Node | null = range.endContainer;
	if (getNodeType(to) !== to.TEXT_NODE) {
		const child = range.endOffset > 0
			? to.childNodes[range.endOffset - 1] ?? null
			: null;
		if (child !== null) {
			add(child);
		}
		to = child ?? to;
	}
	for (; from !== null && from !== common && from.parentNode !== common;
		from = from.parentNode) {
		for (let node = from.nextSibling; node !== null; node = node.nextSibling) {
			add(node);
		}
	}
	for (; to !== null && to !== common && to.parentNode !== common;
		to = to.parentNode) {
		for (let node = to.previousSibling;
			node !== null;
			node = node.previousSibling) {
			add(node);
		}
	}
	if (from !== null && to !== null && from !== common && to !== common) {
		for (let node = from.nextSibling;
			node !== null && node !== to;
			node = node.nextSibling) {
			add(node);
		}
	}
	return [Math.floor(top), Math.ceil(bottom)];
}

/**
 * The buffer rows the next frame must repaint, merged into bands, or
 * undefined when every row must. offset turns document rows into buffer
 * rows, as the frame's viewport offset does, and beside is how many rows
 * past each change a band reaches. scrolled holds the buffer rows a scroll
 * leaves to paint, undefined for all, and pageRows is how many rows the page
 * scrolled.
 */
export function takeDamageBands(
	layout: Layout,
	offset: number,
	paintsAsBefore: (element: Element, key: object) => boolean | "whole",
	beside: number,
	scrolled: Array<[number, number]> | undefined,
	pageRows: number,
): Array<[number, number]> | undefined {
	const selectionRows = getSelectionRows(layout);
	const previousSelection = layout.selectionRows;
	layout.selectionRows = selectionRows;
	if (layout.wholeDamage || scrolled === undefined) {
		return undefined;
	}
	const rows: Array<[number, number]> = [];
	const damage = layout.damage;
	for (let index = 0; index < damage.length; index++) {
		const [top, bottom, fixed] = damage[index];
		addRows(rows, offset, pageRows, top, bottom, fixed);
	}
	let stuck: Map<Element, Element[]> | null = null;
	for (const [element, key] of layout.restyledForPaint) {
		if (!flatIsConnected(element)) {
			continue;
		}
		const same = key === null ? false : paintsAsBefore(element, key);
		if (same === "whole") {
			return undefined;
		}
		if (same) {
			continue;
		}
		stuck ??= collectStuckBoxes(layout);
		for (const drawn of [
			...withPseudoElements([element]),
			...(stuck.get(element) ?? []),
		]) {
			if (!addElementRows(layout, rows, offset, pageRows, drawn)) {
				return undefined;
			}
		}
	}
	if (layout.selectionMoved) {
		if (selectionRows === null || previousSelection === null) {
			return undefined;
		}
		for (const [top, bottom] of [previousSelection, selectionRows]) {
			addRows(rows, offset, pageRows, top, bottom, false);
			addRows(rows, offset, pageRows, top, bottom, true);
		}
	}
	// A scrolled frame shifts rows its damage does not name, and a row
	// beside a change there can change too, so the bands take the rows
	// beside each. The rows become the bands in place.
	for (let index = 0; index < rows.length; index++) {
		rows[index][0] -= beside;
		rows[index][1] += beside;
	}
	rows.push(...scrolled);
	rows.sort(byTop);
	let bands = 0;
	for (let index = 0; index < rows.length; index++) {
		const [from, to] = rows[index];
		if (bands > 0 && from <= rows[bands - 1][1]) {
			rows[bands - 1][1] = Math.max(rows[bands - 1][1], to);
		} else {
			rows[bands] = rows[index];
			bands++;
		}
	}
	rows.length = bands;
	return rows;
}

// The fixed and sticky boxes each element holds, whose rows are not among
// its own.
function collectStuckBoxes(layout: Layout): Map<Element, Element[]> {
	const stuck = new Map<Element, Element[]>();
	for (const element of layout.positionedElements) {
		const position = getPosition(element);
		if (position !== "fixed" && position !== "sticky") {
			continue;
		}
		for (
			let box = flatParentElement(element);
			box !== null;
			box = flatParentElement(box)
		) {
			const held = stuck.get(box);
			if (held === undefined) {
				stuck.set(box, [element]);
			} else {
				held.push(element);
			}
		}
	}
	return stuck;
}

// The rows an element and what it holds paint, but for its stuck boxes.
// False when they are not known.
function addElementRows(
	layout: Layout,
	rows: Array<[number, number]>,
	offset: number,
	pageRows: number,
	element: Element,
): boolean {
	let box: Element | null = element;
	while (box !== null && !layout.nodeMap.has(box)) {
		box = flatParentElement(box);
	}
	let node = box === null ? undefined : layout.nodeMap.get(box);
	// A box an inline-block lays out in its own context has rows counted
	// from that context. The inline-block's own rows hold them.
	while (
		box !== null &&
		node !== undefined &&
		getExtentFrame(node) !== layout.initialBlock
	) {
		box = getEnclosingIndependentFormattingContext(
			layout,
			getBoxParentElement(box),
		);
		node = box === null ? undefined : layout.nodeMap.get(box);
	}
	const extent = node === undefined
		? undefined
		: paintExtent(node, layout.initialBlock);
	if (node === undefined || extent === undefined) {
		return false;
	}
	const shift = getScrollShift(layout, node).y;
	addRows(
		rows,
		offset,
		pageRows,
		extent.top + shift,
		extent.bottom + shift,
		isInFixedSpace(node),
	);
	return true;
}

// A page scroll moves what a fixed box last painted along with the page, so
// those rows need painting too.
function addRows(
	rows: Array<[number, number]>,
	offset: number,
	pageRows: number,
	top: number,
	bottom: number,
	fixed: boolean,
): void {
	rows.push(fixed ? [top, bottom] : [top + offset, bottom + offset]);
	if (fixed && pageRows !== 0) {
		rows.push([top - pageRows, bottom - pageRows]);
	}
}

function byTop(a: [number, number], b: [number, number]): number {
	return a[0] - b[0];
}

// Membership gates. A positioned inline run member owns no box of its
// own, and no layer would ever paint it, so it stays with its run.
export function hoistedToLayer(layout: Layout, element: Element): boolean {
	return isLayerMember(element) && layout.positionedElements.has(element);
}

// The children whose paint extent could intersect rows [top, bottom),
// found by binary search. Culling a long list cost O(total children)
// per frame instead of O(visible). Null when the search cannot be
// trusted (children[] not sorted by extent top), in which case callers
// walk every child.
function getVisibleChildren(
	layout: Layout,
	element: Element,
	top: number,
	bottom: number,
): Node[] | null {
	const layoutNode = layout.nodeMap.get(element);
	const extent = layoutNode && paintExtent(layoutNode, layout.initialBlock);
	if (
		!layoutNode ||
		// A measure-function leaf never decomposes into layout children, so
		// empty children[] means "not decomposed," not "nothing to paint."
		layoutNode.measure !== null ||
		!extent?.rowOrdered ||
		layoutNode.style.displayType !== "block" ||
		// Cheap proxy for "every DOM child has exactly one children[]
		// entry". A run member owns no layout node, and a pseudo-element is a
		// box-tree child with no childNodes entry. Uncounted, an element
		// whose one child is text and whose ::before heads the run collides
		// at one and one, and the fast path paints the pseudo alone.
		element.childNodes.length + pseudoElementCount(element) !==
		layoutNode.children.length ||
		// A host's childNodes are its LIGHT children, unrelated to the
		// composed ones the layout tree holds. The counts collide by
		// accident. Hosts always take the walker.
		getShadowRoot(element) !== null ||
		// A broken inline's boxes are children[] entries whose DOM node
		// lives a level DOWN. `<span>a<div/><span>c</span></span>d<input>`
		// collides at three and three, and the fast path dropped the text
		// and the input after the fragments.
		layout.boxes.get(element)?.holdsFragments === true
	) {
		return null;
	}

	const children = layoutNode.children;
	let lo = 0;
	let hi = children.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (getStoredExtent(children[mid])!.bottom <= top) {
			lo = mid + 1;
		} else {
			hi = mid;
		}
	}

	const result: Node[] = [];
	for (let i = lo; i < children.length; i++) {
		const child = children[i];
		if (getStoredExtent(child)!.top >= bottom) {
			break;
		}
		const domNode = child.owner as Node | undefined;
		if (domNode) {
			result.push(domNode);
		}
	}
	return result;
}

// The element's children with something on the row, from the boxes and lines
// under its node. Null when what they reach is not known.
function getChildrenOnRow(
	layout: Layout,
	element: Element,
	row: number,
): Node[] | null {
	const node = layout.nodeMap.get(element);
	const found = new Set<Node>();
	return node !== undefined && addBoxesOnRow(layout, node, row, element, found)
		? flowContent(element).filter((child) => found.has(child))
		: null;
}

// Adds what is on the row in the node's lines, or among its children, and the
// boxes each is in, up to `end`.
function addBoxesOnRow(
	layout: Layout,
	node: LayoutNode,
	row: number,
	end: Element,
	found: Set<Node>,
): boolean {
	const add = (from: Node): void => {
		for (
			let box: Node | null = from;
			box !== null && box !== end && !found.has(box);
			box = flatParentElement(box)
		) {
			found.add(box);
		}
	};
	if (node.measure === null) {
		return node.children.every((child) => {
			if (child.style.displayType === "none") {
				return true;
			}
			const extent = paintExtent(child, layout.initialBlock);
			if (extent === undefined) {
				return false;
			}
			if (!extent.fixed && (row < extent.top || row >= extent.bottom)) {
				return true;
			}
			const owner = child.owner as Node | null;
			if (owner !== null && layout.nodeMap.get(owner) === child) {
				add(owner);
				return true;
			}
			return child.measure !== null &&
				addBoxesOnRow(layout, child, row, end, found);
		});
	}
	const extent = paintExtent(node, layout.initialBlock);
	const subject = node.measureSubject as MeasureSubject | null;
	const lines = subject?.kind === "run"
		? getMeasuredLines(layout, node)
		: undefined;
	// Relative positioning moves what it holds off its line.
	if (extent === undefined || lines === undefined || extent.shifts !== "") {
		return false;
	}
	const top = extent.origin + node.style.border.top + node.result.padding.top;
	for (let line = 0; line < lines.count; line++) {
		const from = top + lines.getY(line);
		const isOnRow = row >= from && row < from + lines.getLineHeight(line);
		const segmentEnd = lines.getEnd(line);
		for (let segment = lines.getStart(line); segment < segmentEnd; segment++) {
			// An inline-block can reach past its line.
			if (!isOnRow && lines.getInlineBlock(segment) === null) {
				continue;
			}
			const box = lines.getNode(segment);
			// The line of a box on its own says nothing of what is in the box.
			if (box === end) {
				return false;
			}
			add(box);
		}
	}
	return true;
}

/** The cells a <math> element paints, laid out if no pass has yet. */
export function getMathBox(layout: Layout, element: Element): MathBox {
	return layout.mathBoxes.get(element) ?? measureMath(layout, element);
}

// Where a <math> element's cells start, in document coordinates: its
// content box, with the cells placed in it by text-align.
function getMathOrigin(
	layout: Layout,
	element: Element,
): {x: number; y: number} | null {
	const rect = layout.getRect(element);
	if (rect === null) {
		return null;
	}
	const box = getMathBox(layout, element);
	const model = getBoxModel(element);
	const contentWidth =
		Math.round(rect.width) -
		model.borderLeftWidth -
		model.borderRightWidth -
		model.paddingLeft -
		model.paddingRight;
	return {
		x:
			Math.round(rect.left) +
			model.borderLeftWidth +
			model.paddingLeft +
			loadMathML().getMathAlignOffset(
				contentWidth - box.width,
				getComputedValue(element, "text-align"),
			),
		y: Math.round(rect.top) + model.borderTopWidth + model.paddingTop,
	};
}

// The rectangles of the cells inside a <math> element that render a
// node's text, in document coordinates.
function getMathNodeRects(
	layout: Layout,
	math: Element,
	node: Node,
): DOMRect[] {
	const origin = getMathOrigin(layout, math);
	if (origin === null) {
		return [];
	}
	return loadMathML()
		.getMathCellRects(getMathBox(layout, math), node)
		.map((rect) =>
			new layout.domRect(
				origin.x + rect.x,
				origin.y + rect.y,
				rect.width,
				rect.height,
			),
		);
}

// Paint extents are cached in unscrolled layout rows, so viewport culling
// of a scrolled subtree compares against the viewport moved by this amount
// rather than recomputing extents per scroll.
export function scrolledAncestorRows(layout: Layout, element: Element): number {
	const layoutNode =
		layout.nodeMap.get(element) ?? getBox(layout, element)?.layoutNode;
	return layoutNode ? -getScrollShift(layout, layoutNode).y : 0;
}

// The text lets a caller repaint the run in the selection style.
// getRangeRects is this without the text.
function getRangeSpans(
	layout: Layout,
	range: Range,
): Array<{rect: DOMRect; text: string}> {
	if (range.collapsed) {
		return [];
	}
	const runs: Array<{rect: DOMRect; text: string}> = [];
	for (const textNode of rangeTextNodes(layout, range)) {
		const from = range.startContainer === textNode ? range.startOffset : 0;
		const to = range.endContainer === textNode
			? range.endOffset
			: textNode.data.length;
		if (to > from) {
			runs.push(...getSelectionSpans(layout, textNode, from, to));
		}
	}
	return runs;
}

// Widens the range to the offsets the cells above cover, since a cell
// holds a whole cluster.
export function snapToClusters(
	prepared: PreparedFragment[],
	range: {from: number; to: number},
): void {
	const {from, to} = range;
	let start = from;
	let end = to;
	for (let index = 0; index < prepared.length; index++) {
		const {fragment, text, offsets, clusters: clusterStarts} = prepared[index];
		if (offsets === null) {
			const first = Math.max(0, from - fragment.startOffset);
			const last = Math.min(text.length, to - fragment.startOffset);
			if (first < last) {
				start = Math.min(start, fragment.startOffset + clusterStarts.at(first));
				const after = clusterStarts.after(last);
				end = Math.max(
					end,
					after < text.length
						? fragment.startOffset + after
						: fragment.endOffset,
				);
			}
			continue;
		}
		for (let i = 0; i < text.length; i++) {
			const dataOffset = fragment.startOffset + getDataOffset(offsets, i);
			if (dataOffset < from || dataOffset >= to) {
				continue;
			}
			const before = clusterStarts.at(i);
			start = Math.min(
				start,
				fragment.startOffset + getDataOffset(offsets, before),
			);
			const after = clusterStarts.after(i + 1);
			end = Math.max(
				end,
				after < text.length
					? fragment.startOffset + getDataOffset(offsets, after)
					: fragment.endOffset,
			);
		}
	}
	range.from = start;
	range.to = end;
}

/** What each stacking context paints in its layers. */
export type StackingLayers = Map<
	Element,
	{neg: Element[]; zero: Element[]; pos: Element[]}
>;

// Positioned elements under their nearest stacking-context ancestor,
// bucketed into the CSS paint layers: negative-z, z:auto/0, positive-z.
// Walks only the positioned registry, so O(positioned x depth) per
// frame, never O(document). The painter walks these forward and
// hit-testing in reverse.
export function collectStackingLayers(
	layout: Layout,
	topLayer: Set<Element>,
): StackingLayers {
	const known = layout.stackingLayers;
	if (known !== null) {
		if (import.meta.litest) {
			layout.stackingLayers = null;
			checkStackingLayers(known, collectStackingLayers(layout, topLayer));
		}
		return known;
	}
	const layers: StackingLayers = new Map();
	// A stray frame can fire after the window is torn down.
	const body = layout.window.document?.body;
	if (!body) {
		return layers;
	}
	// Members share most of their ancestors: the context each one is in,
	// found once.
	const contexts = new Map<Element, Element>();
	const zIndices = new Map<Element, number | "auto">();
	// A context with no box of its own, as an inline is, is not registered,
	// and is a member once something is found in it.
	const members = new Set(layout.positionedElements);
	for (const element of members) {
		if (!flatIsConnected(element) || element === body) {
			continue;
		}
		// Painted above everything.
		if (topLayer.has(element)) {
			continue;
		}
		// The registry is a superset. Re-check before trusting membership.
		if (!isLayerMember(element)) {
			continue;
		}
		let root: Element = body;
		const climbed: Element[] = [];
		for (
			let ancestor = flatParentElement(element);
			ancestor;
			ancestor = flatParentElement(ancestor)
		) {
			const known = contexts.get(ancestor);
			if (known !== undefined) {
				root = known;
				break;
			}
			if (isStackingContext(ancestor) || topLayer.has(ancestor)) {
				root = ancestor;
				break;
			}
			climbed.push(ancestor);
		}
		for (const ancestor of climbed) {
			contexts.set(ancestor, root);
		}
		let bucket = layers.get(root);
		if (!bucket) {
			bucket = {neg: [], zero: [], pos: []};
			layers.set(root, bucket);
			members.add(root);
		}
		const z = isPositioned(element) ? getZIndexValue(element) : "auto";
		zIndices.set(element, z);
		if (z === "auto" || z === 0) {
			bucket.zero.push(element);
		} else if (z < 0) {
			bucket.neg.push(element);
		} else {
			bucket.pos.push(element);
		}
	}
	// Each member's flat tree ancestors, outermost first, and itself.
	const paths = new Map<Element, Element[]>();
	const getPath = (element: Element): Element[] => {
		let path = paths.get(element);
		if (path === undefined) {
			path = [];
			for (
				let box: Element | null = element;
				box !== null;
				box = flatParentElement(box)
			) {
				path.push(box);
			}
			paths.set(element, path.reverse());
		}
		return path;
	};
	// Paint follows the flat tree, where slotted content stands at its slot.
	const treeOrder = (a: Element, b: Element) => {
		if (a === b) {
			return 0;
		}
		const pathA = getPath(a);
		const pathB = getPath(b);
		let depth = 0;
		while (depth < pathA.length && pathA[depth] === pathB[depth]) {
			depth++;
		}
		if (depth === pathA.length || depth === pathB.length) {
			return pathA.length - pathB.length;
		}
		return isEarlierFlatSibling(pathA[depth], pathB[depth]) ? -1 : 1;
	};
	for (const bucket of layers.values()) {
		const byZ = (a: Element, b: Element) => {
			const za = zIndices.get(a) as number;
			const zb = zIndices.get(b) as number;
			return za !== zb ? za - zb : treeOrder(a, b);
		};
		bucket.neg.sort(byZ);
		bucket.zero.sort(treeOrder);
		bucket.pos.sort(byZ);
	}
	layout.stackingLayers = layers;
	return layers;
}

// For tests: throws if layers kept from before are not what the page has now.
function checkStackingLayers(kept: StackingLayers, now: StackingLayers): void {
	const isSame = (a: Element[], b: Element[]): boolean =>
		a.length === b.length && a.every((element, index) => element === b[index]);
	for (const root of new Set([...kept.keys(), ...now.keys()])) {
		const was = kept.get(root);
		const is = now.get(root);
		if (
			was === undefined ||
			is === undefined ||
			!isSame(was.neg, is.neg) ||
			!isSame(was.zero, is.zero) ||
			!isSame(was.pos, is.pos)
		) {
			throw createInvariantError(
				`The layers kept for ${root.localName} are out of date`,
			);
		}
	}
}

/**
 * The viewport rows covered by fixed boxes as wide as the viewport, as
 * [top, bottom) pairs: a header or a status bar the document scrolls
 * under.
 */
export function fullWidthFixedRows(
	layout: Layout,
	cols: number,
): Array<[number, number]> {
	const rows: Array<[number, number]> = [];
	for (const element of layout.positionedElements) {
		if (
			!flatIsConnected(element) ||
			getPosition(element) !== "fixed" ||
			!layout.isInFixedSpace(element)
		) {
			continue;
		}
		const rect = layout.getRect(element);
		if (
			rect === null ||
			rect.height <= 0 ||
			Math.round(rect.left) > 0 ||
			Math.round(rect.left + rect.width) < cols
		) {
			continue;
		}
		rows.push([Math.round(rect.top), Math.round(rect.top + rect.height)]);
	}
	return rows;
}

/** The layout node an element's principal box was laid out as, if any. */
export function getLayoutNode(
	layout: Layout,
	element: Element,
): LayoutNode | null {
	return layout.nodeMap.get(element) ?? null;
}

/** The rows a node's subtree can paint, in document rows. */
// The extent, when its rows are counted in the frame the caller counts
// in. Rows of another frame mean nothing there, so there is none.
export function paintExtent(
	node: LayoutNode,
	frame: LayoutNode,
): Extent | undefined {
	const extent = getStoredExtent(node);
	return extent?.frame === frame ? extent : undefined;
}

// The root a node's extent counts from, once it has one.
export function getExtentFrame(node: LayoutNode): LayoutNode | undefined {
	return getStoredExtent(node)?.frame;
}

/**
 * The box whose lines a layout node lays out, when it is a run's. Null
 * for a principal box's node.
 */
export function getRun(layout: Layout, node: LayoutNode): Box | null {
	const owner = node.owner as Node | null;
	if (owner === null) {
		return null;
	}
	const box = getBox(layout, owner);
	return box !== null && box.layoutNode === node ? box : null;
}

// "auto" stays distinct from 0. It paints in the same layer but does
// NOT form a context.
function getZIndexValue(element: Element): number | "auto" {
	const zIndex = getComputedValue(element, "z-index");
	if (!zIndex || zIndex === "auto") {
		return "auto";
	}
	return CSSValues.parseCSSInteger(zIndex) ?? "auto";
}

// Fixed, sticky, positioned with a non-auto z-index, or isolated.
// opacity/transform/filter have no terminal meaning. The root context belongs to <body>, the paint
// root.
export function isStackingContext(element: Element): boolean {
	if (isBodyElement(element)) {
		return true;
	}
	if (isIsolated(element)) {
		return true;
	}
	const position = getComputedValue(element, "position");
	return position === "fixed" ||
		position === "sticky" ||
		(isPositioned(element) && getZIndexValue(element) !== "auto");
}

// Isolated by isolation, or by layout or paint containment, which forms a
// stacking context too (css-contain-2 §3.2, §3.3).
function isIsolated(element: Element): boolean {
	return getComputedValue(element, "isolation") === "isolate" ||
		hasLayoutOrPaintContainment(element) ||
		CSSValues.mentions(getComputedValue(element, "clip-path"), "inset(");
}

// What paints in its stacking context's layers rather than in flow: a
// positioned box, and an isolated one, which paints as a positioned box
// with z-index 0 would (CSS 2 Appendix E), so its own layers paint with
// it. Its z-index applies only if it is positioned.
function isLayerMember(element: Element): boolean {
	return isPositioned(element) ||
		(!isBodyElement(element) && isIsolated(element));
}

// The one place that legitimately holds the computed and used display
// at once, because it checks whether they disagree.
function isBlockifiedByLayout(element: Element): boolean {
	return isInlineDisplay(getLayoutDisplay(element)) && isBlockified(element);
}

function unionRects(layout: Layout, rects: readonly LineRect[]): DOMRect {
	if (rects.length === 0) {
		return new layout.domRect();
	}
	// Rects with no area count only when no rect has any, and then the first
	// is the answer, as in Chromium.
	if (rects.every((rect) => rect.width === 0 || rect.height === 0)) {
		const [{x, y, width, height}] = rects;
		return new layout.domRect(x, y, width, height);
	}
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	for (const rect of rects) {
		if (rect.width === 0 || rect.height === 0) {
			continue;
		}
		left = Math.min(left, rect.x);
		top = Math.min(top, rect.y);
		right = Math.max(right, rect.x + rect.width);
		bottom = Math.max(bottom, rect.y + rect.height);
	}
	return new layout.domRect(left, top, right - left, bottom - top);
}

// Drops the boxes of what left the document, and of what left the flat tree
// when a slot let it go.
function pruneDisconnectedNodes(layout: Layout): void {
	const {unslotted} = layout;
	const gone = layout.departed ?? new Set<Node>();
	layout.departed = null;
	layout.unslotted = null;
	for (const node of unslotted ?? []) {
		if (isConnectedNode(node) && !isInFlatTree(node)) {
			addWithContent(node, gone);
		}
	}
	for (const node of gone) {
		// It may have come back, or be in a slot that did not leave with it. One
		// moved to another document is gone from this one.
		const shown = getPseudoHost(node) ?? node;
		if (
			node === layout.rootElement ||
			(isConnectedNode(shown) && isRendered(layout, shown))
		) {
			continue;
		}
		for (const box of layout.boxes.get(node)?.children ?? []) {
			if (box.kind === "anonymous") {
				dropAnonymousBox(layout, box);
			}
		}
		const layoutNode = layout.nodeMap.get(node);
		if (layoutNode !== undefined) {
			layoutNode.parent?.removeChild(layoutNode);
			stopMeasuring(layoutNode);
			untrackNode(layout, node);
		}
		layout.invalidatedNodes.delete(node);
	}
	if (import.meta.litest) {
		for (const node of layout.nodeMap.keys()) {
			if (!flatIsConnected(node)) {
				throw createInvariantError(`${node.nodeName} left and kept its box`);
			}
		}
		for (const box of layout.anonymousBoxes.values()) {
			if (!flatIsConnected(box.container)) {
				throw createInvariantError(
					`${box.container.nodeName} left and kept a line's box`,
				);
			}
		}
	}
}

// Whether the node is in the flat tree of the layout's document, or is a
// pseudo-element of one that is.
function isRendered(layout: Layout, target: Node): boolean {
	for (let node: Node | null = target; node !== null;) {
		if (isConnectedNode(node)) {
			return node.ownerDocument === layout.window.document &&
				isInFlatTree(node);
		}
		node = flatParentElement(node) as Node | null;
	}
	return false;
}

// Adds the node and all it holds: what is under it, its pseudo-elements, and
// what is in its shadow trees and their slots.
function addWithContent(top: Node, into: Set<Node>): void {
	const waiting: Node[] = [top];
	for (let node = waiting.pop(); node !== undefined; node = waiting.pop()) {
		if (into.has(node)) {
			continue;
		}
		into.add(node);
		for (const child of node.childNodes) {
			waiting.push(child);
		}
		if (getNodeType(node) === node.ELEMENT_NODE) {
			const {shadowRoot, pseudoElements} = _(node as DOMElement);
			if (shadowRoot !== null) {
				waiting.push(shadowRoot);
			}
			if (pseudoElements !== null) {
				waiting.push(...Object.values(pseudoElements));
			}
			if (getHTMLLocalName(node as Element) === "slot") {
				waiting.push(...(node as HTMLSlotElement).assignedNodes());
			}
		}
	}
}

// Nothing here builds a box. A restyle says only that the boxes around
// an element may no longer match the enumeration, and what the element
// now generates is derived where every box is derived.
// Measures are dropped after every restyle has dropped its enumerations,
// as handleMutations does with records.
function addMeasureReader(element: Element, node: LayoutNode): void {
	const slots = _(element as DOMElement);
	const readers = slots.measureReaders;
	if (readers === null) {
		slots.measureReaders = node;
	} else if (readers instanceof Set) {
		readers.add(node);
	} else if (readers !== node) {
		slots.measureReaders = new Set([readers, node]);
	}
}

function removeMeasureReader(element: Element, node: LayoutNode): void {
	const slots = _(element as DOMElement);
	const readers = slots.measureReaders;
	if (readers === node) {
		slots.measureReaders = null;
	} else if (readers instanceof Set) {
		readers.delete(node);
	}
}

// What a node measures: a run's lines, a replaced element or a math root.
type MeasureSubject =
	(RunSubject | ElementSubject) & {
		// The style values the measure last read, as element, read and value in
		// turn. Its result is a function of what it read, so it stands until one
		// of those reads differently.
		reads: Array<Element | string> | null;
		// The lines painted at the last paint extents, to tell a box laid out
		// again into the same lines from one whose text changed.
		painted: Lines | null;
	};

interface RunSubject {
	layout: Layout;
	kind: "run";
	box: Box;
}

interface ElementSubject {
	layout: Layout;
	kind: "replaced" | "math";
	element: Element;
}

function setMeasure(
	node: LayoutNode,
	subject: RunSubject | ElementSubject,
): void {
	const before = node.measureSubject as MeasureSubject | null;
	const reads = before?.reads ?? null;
	const painted = before?.painted ?? null;
	const {layout} = subject;
	// An image that showed its alt text has no lines once it stops.
	if (before?.kind === "run" && subject.kind !== "run") {
		before.box.fragments = null;
	}
	node.measureSubject = subject.kind === "run"
		? {layout, kind: subject.kind, box: subject.box, reads, painted}
		: {layout, kind: subject.kind, element: subject.element, reads, painted};
	node.measure = measureRecordingReads;
}

function stopMeasuring(node: LayoutNode): void {
	forgetReads(node);
	node.measureSubject = null;
}

function measureByKind(
	subject: MeasureSubject,
	width: number,
	widthSpace: AvailableSpace,
	placing: boolean,
	left: number,
): Size {
	switch (subject.kind) {
		case "run":
			return measureInlineRun(
				subject.layout,
				subject.box,
				width,
				widthSpace,
				placing,
				left,
			);
		case "replaced":
			return measureReplaced(subject.element, width, widthSpace);
		case "math": {
			const box = measureMath(subject.layout, subject.element);
			return {width: box.width, height: box.height};
		}
	}
}

// Every node's measure, called on the node. The readers are registered
// once the measure has returned, and only while the layout still measures
// the box: a measure can drop its own box on the way, and a reader dropped
// would be held by every element it read.
function measureRecordingReads(
	this: LayoutNode,
	width: number,
	widthSpace: AvailableSpace,
	placing: boolean,
	left: number,
): Size {
	const node = this;
	const subject = node.measureSubject as MeasureSubject;
	const contextLayoutsBefore = contextLayouts;
	const log = createStyleReadLog();
	const outer = beginStyleReads(log);
	let size: Size;
	lastRunBreak = null;
	try {
		size = measureByKind(subject, width, widthSpace, placing, left);
	} finally {
		endStyleReads(outer);
	}
	if (subject.kind === "run" && lastRunBreak !== null) {
		if (node.holdsFloats) {
			floatHolderLines.set(subject.box, lastRunBreak);
		} else {
			floatHolderLines.delete(subject.box);
		}
	}
	lastRunBreak = null;
	const reads = log.reads!;
	if (!placing && contextLayouts !== contextLayoutsBefore) {
		node.hasCachedLayout = false;
	}
	const current = node.measureSubject as MeasureSubject | null;
	if (current === null) {
		return size;
	}
	const previous = current.reads;
	if (previous === null || !isSameReaders(previous, reads)) {
		forgetReads(node);
		for (let i = 0; i < reads.length; i += 3) {
			if (reads[i] !== reads[i - 3]) {
				addMeasureReader(reads[i] as Element, node);
			}
		}
	}
	current.reads = fitToLength(reads);
	return size;
}

// Whether two lists of reads name their elements in one order, so the
// readers registered for the first serve the second.
function isSameReaders(
	before: Array<Element | string>,
	after: Array<Element | string>,
): boolean {
	let i = 0;
	let j = 0;
	for (;;) {
		while (i < before.length && before[i] === before[i - 3]) {
			i += 3;
		}
		while (j < after.length && after[j] === after[j - 3]) {
			j += 3;
		}
		if (i >= before.length || j >= after.length) {
			return i >= before.length && j >= after.length;
		}
		if (before[i] !== after[j]) {
			return false;
		}
		i += 3;
		j += 3;
	}
}

// A box that leaves takes its reads with it, so no element it read keeps
// it.
function forgetReads(node: LayoutNode): void {
	const subject = node.measureSubject as MeasureSubject | null;
	if (subject !== null && subject.reads !== null) {
		const {reads} = subject;
		for (let i = 0; i < reads.length; i += 3) {
			if (reads[i] !== reads[i - 3]) {
				removeMeasureReader(reads[i] as Element, node);
			}
		}
		subject.reads = null;
	}
}

// Every measure that read the elements and would read one differently
// now measures again. Each box is gone over once for all the elements it
// read: a run of n restyled inline-blocks read each of them, and going
// over its reads for each element cost n squared.
function invalidateMeasureReaders(elements: Iterable<Element>): void {
	const byNode = new Map<LayoutNode, Set<Element>>();
	for (const element of elements) {
		const readers = _(element as DOMElement).measureReaders;
		if (readers === null) {
			continue;
		}
		for (const node of readers instanceof Set ? readers : [readers]) {
			let read = byNode.get(node);
			if (read === undefined) {
				byNode.set(node, (read = new Set()));
			}
			read.add(element);
		}
	}
	for (const [node, restyled] of byNode) {
		const reads = (node.measureSubject as MeasureSubject | null)?.reads;
		const found = new Set<Element>();
		let stale = false;
		if (reads) {
			for (let i = 0; i < reads.length; i += 3) {
				const element = reads[i] as Element;
				if (!restyled.has(element)) {
					continue;
				}
				found.add(element);
				if (
					!stale &&
					readStyleAgain(element, reads[i + 1] as string) !== reads[i + 2]
				) {
					stale = true;
				}
			}
		}
		if (stale) {
			node.invalidate();
		}
		// A box that no longer reads an element stops being its reader.
		for (const element of restyled) {
			if (!found.has(element)) {
				removeMeasureReader(element, node);
			}
		}
	}
}

// A box on a line has no node to style, so the run that reads its margins
// notes that they depend on the boxes around it.
function noteLineOverlap(layout: Layout, element: Element): void {
	if (
		getBoxModel(element).overlapMargins && !layout.overlapElements.has(element)
	) {
		layout.overlapElements.set(element, null);
	}
}

// What an element with no layout node of its own, an inline in its
// container's lines, was last restyled to, as a node's styling records
// it, its style shared as a node's is. A restyle that leaves everything
// layout reads as it was, an inherited color, keeps the lines it is in.
// The first restyle has no record to compare and rebuilds them. Only an
// inline is recorded: an element waiting for its first box has none.
const inlineStylings = new WeakMap<
	Element,
	{style: Style; measureKey: TextStyle; display: string}
>();

type CellMargins = ReturnType<typeof getCellMargins>;

// The margins a box laid over another's border was last given, and the
// outermost element they were read from.
interface Overlap {
	outermost: Element;
	margins: CellMargins;
}

// A box laid over another's border moves when that border comes or goes,
// though its own style is as it was. Its margins read nothing outside one box
// around it, so they stand where nothing in that box changed.
function restyleOverlaps(layout: Layout): void {
	const changes = layout.overlapChanges;
	if (changes === null) {
		return;
	}
	layout.overlapChanges = null;
	const holders = new Set<Node>();
	for (const change of changes) {
		for (
			let node: Node | null = isShadowRoot(change) ? change.host : change;
			node !== null && !holders.has(node);
			node = flatParentElement(node) as Node | null
		) {
			holders.add(node);
		}
	}
	for (const [element, known] of layout.overlapElements) {
		if (known !== null && !holders.has(known.outermost)) {
			continue;
		}
		const layoutNode = layout.nodeMap.get(element);
		if (!flatIsConnected(element)) {
			if (layoutNode === undefined) {
				layout.overlapElements.delete(element);
			}
			continue;
		}
		// A border shared with the parent also reads the box around that. A box
		// out of flow reads only itself and what it holds.
		const read = {levels: isOutOfFlow(element) ? 0 : 2};
		const margins = getCellMargins(element, read);
		let box = element;
		for (; read.levels > 0; read.levels--) {
			box = flatParentElement(box) ?? box;
		}
		layout.overlapElements.set(element, {outermost: box, margins});
		// A box on a line has no node to hold its margins.
		const moved = layoutNode === undefined
			? known === null || EDGES.some((edge) =>
				typeof margins[edge] === "number" &&
				margins[edge] !== known.margins[edge],
			)
			: EDGES.some((edge) =>
				typeof margins[edge] === "number" &&
				margins[edge] !== layoutNode.style.margin[edge].value,
			);
		if (moved) {
			inlineStylings.delete(element);
			layout.restyled.add(element);
		}
	}
}

// Every record's enumerations are dropped before any measure is found.
// Finding one derives its container again, so a pass that changes many
// children of one container would otherwise derive it once for each of them.
function applyRecords(layout: Layout): void {
	const {records, slotted} = layout;
	if (records === null && slotted === null) {
		return;
	}
	layout.records = null;
	layout.slotted = null;
	// The tree and its styles stand still while the records are read.
	const outer = passAnswers;
	passAnswers = {kinds: new Map(), boxParents: new Map()};
	try {
		readRecords(layout, records ?? [], slotted);
	} finally {
		passAnswers = outer;
	}
}

function readRecords(
	layout: Layout,
	records: readonly MutationRecord[],
	slotted: Layout["slotted"],
): void {
	const arrived = new Set<Node>();
	for (const record of records) {
		if (record.type === "childList") {
			for (const node of getAddedNodes(record)) {
				if (node.isConnected && !layout.added?.has(node)) {
					arrived.add(node);
				}
			}
		}
	}
	for (const node of arrived) {
		if (!isNew(layout, getParentOrHost(node), arrived)) {
			(layout.added ??= new Set()).add(node);
		}
		// One in no slot is not among what the drop above it reaches.
		if (isUnderAny(node, arrived) && isInFlatTree(node)) {
			continue;
		}
		// A box that left the document may have changed while it was out,
		// where no record follows it, so it is built again like a new one.
		dropLayoutNode(layout, node);
		if (getNodeType(node) === node.ELEMENT_NODE) {
			dropHiddenContent(layout, node as Element);
		}
	}
	const measured = new Set<Node>();
	for (const record of records) {
		// What changed in a new subtree is read when its boxes are built.
		if (!isNew(layout, record.target)) {
			invalidateForRecord(layout, record, measured);
		}
	}
	for (const [node, moved] of slotted ?? []) {
		if (!node.isConnected || isNew(layout, node)) {
			continue;
		}
		if (moved) {
			invalidateSubtreeDerivation(layout, node);
			// An absolute box keeps its place and is drawn in another order.
			layout.repaint(node);
		} else {
			invalidateChildDerivation(layout, node as Element);
		}
		measured.add(node);
	}
	const done = new Set<object>();
	for (const node of measured) {
		invalidateEnclosingMeasure(layout, node, done);
	}
}

// Whether the node came into the document since the last pass. `arrived` holds
// more nodes that did.
function isNew(
	layout: Layout,
	node: Node | null,
	arrived: ReadonlySet<Node> | null = null,
): boolean {
	const {added} = layout;
	if (added === null && arrived === null) {
		return false;
	}
	for (let at = node; at !== null; at = getParentOrHost(at)) {
		if (added?.has(at) || arrived?.has(at)) {
			return true;
		}
	}
	return false;
}

// Whether the node is under one of these in the flat tree.
function isUnderAny(node: Node, tops: ReadonlySet<Node>): boolean {
	for (
		let at = flatParentElement(node); at !== null; at = flatParentElement(at)
	) {
		if (tops.has(at)) {
			return true;
		}
	}
	return false;
}

// Whether the build of the parent's boxes makes the element's, or the element
// is hidden and has none. A block in an inline splits the line around them,
// which that build doesn't see.
function isBuiltWithParent(layout: Layout, element: Element): boolean {
	if (!isNew(layout, element)) {
		return false;
	}
	// Asked first, since a hidden element needs no style.
	if (isHiddenByAncestor(layout, element)) {
		return true;
	}
	const parent = getBoxParentElement(element);
	return parent === null || !isInlineBox(parent) || isInlineLevel(element);
}

// Restyles the boxes whose padding may share a border's row, or stop, once
// `element` is styled: its own children, and those of its children, which it
// may stretch to a set height.
function restyleRowSharers(
	layout: Layout,
	element: Element,
	before: Style,
	after: Style,
): void {
	if (
		before.border.top === after.border.top &&
		before.border.bottom === after.border.bottom &&
		before.displayType === after.displayType &&
		before.flexDirection === after.flexDirection &&
		before.alignItems === after.alignItems &&
		before.alignSelf === after.alignSelf &&
		isSameValue(before.height, after.height) &&
		isSameValue(before.padding, after.padding)
	) {
		return;
	}
	const restyleChildren = (parent: Element): void => {
		for (const child of flatChildren(parent)) {
			if (
				getNodeType(child) === child.ELEMENT_NODE && layout.nodeMap.has(child)
			) {
				layout.restyled.add(child as Element);
			}
		}
	};
	if (hasRowBorder(before) || hasRowBorder(after)) {
		restyleChildren(element);
	}
	for (const child of flatChildren(element)) {
		const childNode = layout.nodeMap.get(child);
		if (childNode !== undefined && hasRowBorder(childNode.style)) {
			restyleChildren(child as Element);
		}
	}
}

function hasRowBorder({border}: Style): boolean {
	return border.top > 0 || border.bottom > 0;
}

// The elements and their pseudo-elements, which restyle with them.
function withPseudoElements(elements: Iterable<Element>): Element[] {
	const all: Element[] = [];
	for (const element of elements) {
		all.push(element);
		const {pseudoElements} = _(element as DOMElement);
		if (pseudoElements !== null) {
			all.push(...Object.values(pseudoElements));
		}
	}
	return all;
}

function applyRestyles(layout: Layout): void {
	if (layout.restyledSinceLayout.size === 0 && layout.restyled.size === 0) {
		return;
	}
	// What a measure read is checked first, whatever the restyle changed,
	// a property the cascade calls paint-only included.
	invalidateMeasureReaders(
		withPseudoElements(layout.restyledSinceLayout).filter(flatIsConnected),
	);
	layout.restyledSinceLayout.clear();
	const measured = new Set<Element>();
	const rebuilt: Element[] = [];
	while (layout.restyled.size > 0) {
		const restyled = withPseudoElements(layout.restyled);
		layout.restyled.clear();
		for (let index = 0; index < restyled.length; index++) {
			const element = restyled[index];
			if (isBuiltWithParent(layout, element) || !isRendered(layout, element)) {
				continue;
			}
			// The body's used overflow follows the root's, which decides
			// whether the body's goes to the viewport.
			if (element === layout.rootElement) {
				const body = element.ownerDocument?.body;
				if (body && body.parentNode === element) {
					layout.restyled.add(body);
				}
			}
			const layoutNode = layout.nodeMap.get(element);
			// A box that starts or stops being positioned starts or stops
			// containing its absolute descendants. An inline had no node to
			// hang them from.
			if (
				layoutNode === undefined
					? !isInlineLevel(element) && getPosition(element) !== "static"
					: layoutNode.style.positionType !== getPosition(element) ||
						layoutNode.style.containsPositioned !==
							establishesFixedContainingBlock(element)
			) {
				invalidateOutOfFlowDescendants(layout, element);
			}
			const probe = layoutNode === undefined ? null : probeLayoutStyle(element);
			if (probe !== null) {
				// A restyle that left every property layout reads as it was (a
				// color, a decoration) changes no box and no measurement, and
				// rebuilding would restyle every descendant for nothing. A
				// child whose own style changed is in this set itself.
				const styling = getStyling(layoutNode!);
				const measureKey = styling?.measureKey;
				const sameDisplay = getLayoutDisplay(element) === styling?.display;
				if (
					probe.measureKey === measureKey &&
					sameDisplay &&
					isSameValue(probe.style, layoutNode!.style)
				) {
					continue;
				}
				restyleRowSharers(layout, element, layoutNode!.style, probe.style);
				// An item's alignment and basis follow its container's axes.
				if (
					probe.style.flexWrap !== layoutNode!.style.flexWrap ||
					probe.style.flexDirection !== layoutNode!.style.flexDirection
				) {
					for (const child of flowContent(element)) {
						if (
							getNodeType(child) === child.ELEMENT_NODE &&
							layout.nodeMap.has(child)
						) {
							layout.restyled.add(child as Element);
						}
					}
				}
				// The same kind of box as before takes its parent's box list as
				// it stands: the node reads its new style, and only a display
				// or measurement change re-derives its own children.
				// A display the style record cannot tell apart, block for
				// inline-block, still changes the box the parent derives, as
				// does a block that starts or stops floating.
				if (
					sameDisplay &&
					isBoxKindMatch(element, layoutNode!) &&
					!isDisplayContents(element) &&
					probe.style.positionType === layoutNode!.style.positionType &&
					(probe.style.floatType === "none") ===
						(layoutNode!.style.floatType === "none")
				) {
					const displayChanged =
						probe.style.displayType !== layoutNode!.style.displayType;
					const measureChanged = probe.measureKey !== measureKey;
					styleNode(layout, element, layoutNode!);
					if (displayChanged || measureChanged) {
						touchChildren(layout, element);
						invalidateChildDerivation(layout, element);
						if (layout.boxes.get(element)?.children) {
							invalidateContainerBoxes(layout, element);
							layout.dirtyRunContainers.add(element);
						}
					}
					continue;
				}
			}
			if (layoutNode === undefined && keepsInlineStyling(element)) {
				continue;
			}
			invalidateBoxDerivation(layout, element);
			measured.add(element);
			touchChildren(layout, element);
			invalidateChildDerivation(layout, element);
			// Null for one with no node of its own, which was in a run before the
			// restyle, whole or in pieces, or was hidden.
			const wasKind = layoutNode === undefined
				? null
				: getPlacementKind(layoutNode.style);
			const nowKind = getElementPlacementKind(element);
			// A box that joins a run is measured by the run, which no node
			// left from its block-level box is part of. With display: contents it
			// has no box at all.
			if (
				layoutNode !== undefined &&
				(nowKind === "inline" || nowKind === "contents")
			) {
				dropLayoutNode(layout, element);
			}
			// What its parent holds decides whether the parent measures its
			// content as a run, as a grid item of inline content does until a
			// child turns block, and the parent's container derives that. A
			// box placed as it was changes nothing of it.
			const parent = getBoxParentElement(element);
			if (parent !== null && wasKind !== nowKind) {
				invalidateChildDerivation(layout, parent);
				const container = getBoxParentElement(parent);
				if (container !== null) {
					invalidateChildDerivation(layout, container);
				}
				if (isInlineLevel(parent)) {
					invalidateLineHolder(layout, parent);
				}
			}
			// The root is no container's box, so no container derives it again
			// with the display it has now.
			if (element === layout.rootElement && layoutNode !== undefined) {
				styleNode(layout, element, layoutNode);
			}
			rebuilt.push(element);
			if (layout.boxes.get(element)?.children) {
				invalidateContainerBoxes(layout, element);
				// An element that becomes a flex container, or stops being one,
				// holds a different set of boxes than it did.
				layout.dirtyRunContainers.add(element);
			}
		}
	}
	// Whether an element lays its content out under a root of its own follows
	// its display, and a node kept through the change keeps no root it no longer
	// has. This styles its children, so those restyled too come first.
	for (const element of rebuilt) {
		syncIndependentFormattingContext(layout, element);
	}
	const done = new Set<object>();
	for (const element of measured) {
		invalidateEnclosingMeasure(layout, element, done);
	}
}

// How a box with a node of its own is placed among its parent's: out of
// flow, floated, in flow as a block, or not at all.
function getPlacementKind(
	style: Style,
): "none" | "out of flow" | "float" | "block" {
	if (style.displayType === "none") {
		return "none";
	}
	return style.positionType === "absolute" || style.positionType === "fixed"
		? "out of flow"
		: style.floatType !== "none" ? "float" : "block";
}

// As getPlacementKind, from the element's computed style, where a box in a
// run has no node to hold one.
function getElementPlacementKind(
	element: Element,
): "none" | "contents" | "inline" | "out of flow" | "float" | "block" {
	if (getLayoutDisplay(element) === "none") {
		return "none";
	}
	if (isDisplayContents(element)) {
		return "contents";
	}
	return isInlineLevel(element)
		? "inline"
		: isOutOfFlow(element)
		? "out of flow"
		: getComputedValue(element, "float") !== "none" ? "float" : "block";
}

// What an element holds has moved under another root, so an out-of-flow box
// among it may have to hang from another node. The box itself is as it was.
function hangOutOfFlowDescendants(layout: Layout, element: Element): void {
	for (const child of flatChildren(element)) {
		if (getNodeType(child) !== child.ELEMENT_NODE) {
			continue;
		}
		if (layout.nodeMap.has(child) && isOutOfFlow(child)) {
			addNode(layout, child);
		}
		hangOutOfFlowDescendants(layout, child as Element);
	}
}

// The box an out-of-flow descendant hangs from, and for a fixed one its
// position type, depend on every ancestor between, so an element that
// starts or stops containing them sends each back to be placed again. One
// with no node yet hangs from nothing.
function invalidateOutOfFlowDescendants(
	layout: Layout,
	element: Element,
): void {
	for (const child of flatChildren(element)) {
		if (getNodeType(child) !== child.ELEMENT_NODE) {
			continue;
		}
		if (layout.nodeMap.has(child) && isOutOfFlow(child)) {
			layout.restyled.add(child as Element);
			invalidateNode(layout, child);
		}
		invalidateOutOfFlowDescendants(layout, child as Element);
	}
}

function keepsInlineStyling(element: Element): boolean {
	const display = getLayoutDisplay(element);
	// A float or a positioned box is no inline, whatever its display.
	if (display !== "inline" || !isInlineLevel(element)) {
		inlineStylings.delete(element);
		return false;
	}
	const probe = probeLayoutStyle(element);
	const {style} = probe;
	const known = inlineStylings.get(element);
	inlineStylings.set(element, {style, measureKey: probe.measureKey, display});
	return known !== undefined &&
		known.measureKey === probe.measureKey &&
		(known.style === style || isSameValue(style, known.style));
}

// The element's layout style recomputed from the cascade, to compare
// with what the element's node holds.
function probeLayoutStyle(element: Element): {
	style: Style;
	measureKey: TextStyle;
} {
	return {style: getLayoutStyle(element), measureKey: getTextStyle(element)};
}

function isSameValue(a: unknown, b: unknown): boolean {
	if (a === b) {
		return true;
	}
	if (
		typeof a !== "object" || typeof b !== "object" || a === null || b === null
	) {
		return Number.isNaN(a as number) && Number.isNaN(b as number);
	}
	if (Array.isArray(a) !== Array.isArray(b)) {
		return false;
	}
	const keysA = Object.keys(a);
	const keysB = Object.keys(b);
	if (keysA.length !== keysB.length) {
		return false;
	}
	for (let keyIndex = 0; keyIndex < keysA.length; keyIndex++) {
		const key = keysA[keyIndex];
		if (
			!isSameValue(
				(a as Record<string, unknown>)[key],
				(b as Record<string, unknown>)[key],
			)
		) {
			return false;
		}
	}
	return true;
}

// Nothing here builds a box. A mutation says only which containers no
// longer hold the boxes their enumeration names, and which nodes' measures
// to drop once every record has said so.
// The first and last boxes in a bordered one may share its border's rows, so
// those that become the first or last, or stop being it, are restyled.
function restyleBesideChange(layout: Layout, record: MutationRecord): void {
	const holder = record.type === "characterData"
		? record.target.parentNode
		: record.target;
	const style = holder && layout.nodeMap.get(holder)?.style;
	if (!style || !hasRowBorder(style)) {
		return;
	}
	let before = record.type === "characterData"
		? record.target.previousSibling
		: record.previousSibling;
	let after = record.type === "characterData"
		? record.target.nextSibling
		: record.nextSibling;
	while (before && getNodeType(before) !== before.ELEMENT_NODE) {
		before = before.previousSibling;
	}
	while (after && getNodeType(after) !== after.ELEMENT_NODE) {
		after = after.nextSibling;
	}
	for (const beside of [before, after]) {
		if (beside && layout.nodeMap.has(beside)) {
			layout.restyled.add(beside as Element);
		}
	}
}

function invalidateForRecord(
	layout: Layout,
	record: MutationRecord,
	measured: Set<Node>,
): void {
	// A record on a shadow root describes the HOST's flat-tree children.
	const target =
		getNodeType(record.target) ===
		record.target.DOCUMENT_FRAGMENT_NODE
			? (record.target as ShadowRoot).host
			: record.target;
	if (record.type === "attributes") {
		// Which rules now match is the cascade's to announce, through
		// styleInvalidated, and it does so for every attribute change. Only
		// an attribute layout reads for itself dirties anything here.
		if (record.attributeName === "rows" || record.attributeName === "cols") {
			invalidateBoxDerivation(layout, target);
			invalidateChildDerivation(layout, target as Element);
		}
		return;
	}
	restyleBesideChange(layout, record);
	if (record.type === "characterData") {
		invalidateBoxDerivation(layout, target);
		measured.add(target);
		return;
	}
	measured.add(target);
	// A tree that has left the document holds no boxes. Inserted again, it
	// is derived whole from the record that brings it back.
	if (!isConnectedNode(target)) {
		return;
	}
	// The removed nodes are already detached, so the container is reached
	// through the target rather than through them.
	if (getNodeType(target) === target.ELEMENT_NODE) {
		invalidateChildDerivation(layout, target as Element);
		// A box in a line that lays out under a root of its own while it
		// holds a block lets the root go once it holds none.
		if (
			layout.boxes.get(target)?.independentFormattingContext &&
			!needsContextRoot(target as Element)
		) {
			syncIndependentFormattingContext(layout, target as Element);
		}
	}
	// A member gaining or losing a descendant changes no box list (the
	// member is still there, holding more or less), so the box measuring it
	// is notified directly, above. A node inserted again may have changed
	// while out of the document, where no record follows it, so the measure
	// holding it is dropped too.
	for (const node of getAddedNodes(record)) {
		invalidateSubtreeDerivation(layout, node);
		measured.add(node);
	}
	// A block added under an inline splits it, and one taken from a split
	// inline may join it again, so the box holding its line lays out boxes
	// rather than one line or the other way, as a restyle that turns an
	// inline block would have it, and that box's parent derives it again.
	if (getNodeType(target) === target.ELEMENT_NODE && isInlineLevel(target)) {
		let split = false;
		for (
			let inline: Element | null = target as Element;
			inline !== null && isInlineLevel(inline);
			inline = getBoxParentElement(inline)
		) {
			split ||= layout.boxes.get(inline)?.broken === true;
		}
		const splits = getAddedNodes(record).some((node) =>
			getNodeType(node) === node.ELEMENT_NODE && !isInlineLevel(node));
		if (splits || (split && getRemovedNodes(record).length > 0)) {
			invalidateLineHolder(layout, target as Element);
		}
	}
}

// The box holding the line an inline is in, past every inline around it,
// lays out boxes or one line by whether a block splits the inline, and
// its parent derives which.
function invalidateLineHolder(layout: Layout, inline: Element): void {
	let holder: Element | null = inline;
	while (holder !== null && isInlineLevel(holder)) {
		holder = getBoxParentElement(holder);
	}
	if (holder !== null) {
		// A split inline draws no outline or border of its own.
		layout.repaint(holder);
		invalidateBoxDerivation(layout, holder);
		const parent = getBoxParentElement(holder);
		if (parent !== null) {
			invalidateChildDerivation(layout, parent);
		}
	}
}

// The nodes under root in the flat tree where a point can place the
// caret. A form control's UA shadow tree holds the control's value, and
// pseudo-elements hold generated text, so neither is walked.
function *caretChildren(root: Node): Generator<Node> {
	const shadow = getNodeType(root) === root.ELEMENT_NODE
		? getShadowRoot(root as Element)
		: null;
	const children = shadow !== null && isUAShadowTree(shadow)
		? Array.from(root.childNodes)
		: flatChildren(root);
	const block =
		getNodeType(root) === root.ELEMENT_NODE &&
		!isInlineLevel(root) &&
		!isDisplayContents(root);
	for (let index = 0; index < children.length; index++) {
		const child = children[index];
		if (
			getPseudoHost(child) === null &&
			!(block && collapsesAway(children, index))
		) {
			yield child;
		}
	}
}

// What a box offers a point: its own lines' text, through the inline boxes
// and the boxless elements that hold it, and the boxes among them.
function addCaretItems(root: Node, items: Array<Text | Element>): void {
	if (getNodeType(root) === root.TEXT_NODE) {
		items.push(root as Text);
		return;
	}
	for (const child of caretChildren(root)) {
		if (getNodeType(child) === child.TEXT_NODE) {
			items.push(child as Text);
		} else if (getNodeType(child) === child.ELEMENT_NODE) {
			const element = child as Element;
			if (getLayoutDisplay(element) === "none") {
				continue;
			}
			if (isDisplayContents(element) || isInlineBox(element)) {
				addCaretItems(element, items);
			} else {
				items.push(element);
			}
		}
	}
}

// A line of text, or a box that may hold some, by how far from the point:
// exactly for a line once its columns are measured, and for a box no
// farther than its nearest line can be.
interface CaretCandidate {
	rows: number;
	columns: number;
	// Where it comes in tree order: under which box, and where among what
	// that box offers.
	parent: CaretCandidate | null;
	depth: number;
	order: number;
	box: Element | null;
	text: Text | null;
	fragment: LineFragment | null;
	measured: boolean;
	offset: number;
	clip: ClipRect | null;
}

function distanceFrom(at: number, start: number, size: number): number {
	return at < start
		? start - at
		: at >= start + size ? at - (start + size) + 1 : 0;
}

function compareCaretCandidates(a: CaretCandidate, b: CaretCandidate): number {
	if (a.rows !== b.rows) {
		return a.rows - b.rows;
	}
	if (a.columns !== b.columns) {
		return a.columns - b.columns;
	}
	let first = a;
	let second = b;
	while (first.depth > second.depth) {
		first = first.parent!;
	}
	while (second.depth > first.depth) {
		second = second.parent!;
	}
	if (first === second) {
		return a.depth - b.depth;
	}
	while (first.parent !== second.parent) {
		first = first.parent!;
		second = second.parent!;
	}
	return first.order - second.order;
}

function pushCaretCandidate(
	heap: CaretCandidate[],
	candidate: CaretCandidate,
): void {
	let index = heap.length;
	heap.push(candidate);
	while (index > 0) {
		const above = (index - 1) >> 1;
		if (compareCaretCandidates(heap[above], candidate) <= 0) {
			break;
		}
		heap[index] = heap[above];
		index = above;
	}
	heap[index] = candidate;
}

function popCaretCandidate(heap: CaretCandidate[]): CaretCandidate {
	const least = heap[0];
	const last = heap.pop()!;
	const length = heap.length;
	if (length > 0) {
		let index = 0;
		for (;;) {
			let below = 2 * index + 1;
			if (below >= length) {
				break;
			}
			if (
				below + 1 < length &&
				compareCaretCandidates(heap[below + 1], heap[below]) < 0
			) {
				below++;
			}
			if (compareCaretCandidates(last, heap[below]) <= 0) {
				break;
			}
			heap[index] = heap[below];
			index = below;
		}
		heap[index] = last;
	}
	return least;
}

// Text that is not painted is nowhere a point can land. Visibility
// inherits, so the element a text is in tells for it.
function isVisibleText(text: Text): boolean {
	const parent = flatParentElement(text);
	return parent === null ||
		getComputedValue(parent, "visibility") === "visible";
}

// What a box offers, each with its distance from the point, where a line
// off the point's row or a box whose rows do not hold it is offered only
// to a search that clamps.
function addCaretCandidates(
	layout: Layout,
	heap: CaretCandidate[],
	root: Node,
	parent: CaretCandidate | null,
	x: number,
	y: number,
	clamp: boolean,
	clip: ClipRect | null,
): void {
	const items: Array<Text | Element> = [];
	addCaretItems(root, items);
	const depth = parent === null ? 0 : parent.depth + 1;
	let order = 0;
	for (const item of items) {
		if (getNodeType(item) === item.TEXT_NODE) {
			const text = item as Text;
			if (!isVisibleText(text)) {
				continue;
			}
			for (const fragment of layout.lineFragments(text)) {
				// White space that collapsed away is given its block's empty
				// line, which is no line of text to land on.
				if (fragment.endOffset === 0 && text.data !== "") {
					continue;
				}
				const rect = fragment.rect;
				// A line with no text on it is one only where the caret has a
				// place of its own there: in a control's value, which is asked
				// for itself, and on the empty line a kept line break leaves.
				if (
					fragment.endOffset === fragment.startOffset &&
					text !== root &&
					!isBlankLine(text, fragment)
				) {
					continue;
				}
				const height = Math.max(1, rect.height);
				const rows = distanceFrom(y, rect.y, height);
				// An empty line is a caret slot in a control's value. In
				// document text it renders nothing and owns no position.
				if (
					!clamp && (rows > 0 || fragment.endOffset <= fragment.startOffset)
				) {
					continue;
				}
				if (
					clip !== null && !isInClip(clip, rect.x, rect.y, rect.width, height)
				) {
					continue;
				}
				pushCaretCandidate(heap, {
					rows,
					// Left of the line it is this far. Right of it is measured
					// if the line comes up.
					columns: Math.max(0, rect.x - x),
					parent,
					depth,
					order: order++,
					box: null,
					text,
					fragment,
					measured: false,
					offset: 0,
					clip,
				});
			}
			continue;
		}
		const box = item as Element;
		const extent = getBoxRows(layout, box);
		if (extent === null) {
			continue;
		}
		const rows = distanceFrom(y, extent.top, extent.bottom - extent.top);
		// An absolute or fixed box is clipped by the boxes that contain it,
		// which the box it is found in may not be.
		if (
			(!clamp && rows > 0) ||
			(clip !== null &&
				!isOutOfFlow(box) &&
				(extent.bottom <= clip.top || extent.top >= clip.bottom))
		) {
			continue;
		}
		pushCaretCandidate(heap, {
			rows,
			columns: 0,
			parent,
			depth,
			order: order++,
			box,
			text: null,
			fragment: null,
			measured: false,
			offset: 0,
			clip,
		});
	}
}

function isBlankLine(text: Text, fragment: LineFragment): boolean {
	const whiteSpace = getWhiteSpace(text);
	const before = text.data.charAt(fragment.startOffset - 1);
	if (SEPARATOR.test(before)) {
		return true;
	}
	return before === "\n" &&
		(isSpacePreserving(whiteSpace) || whiteSpace === "pre-line");
}

// Boxes keep the search from reading every line: a box is no nearer than
// its rows, so the nearest is taken first, a box for what it offers, until
// a line comes up measured, which no line not yet reached is nearer than.
function findCaret(
	layout: Layout,
	root: Node,
	x: number,
	y: number,
	clamp: boolean,
	clip: ClipRect | null,
): {node: Text; offset: number} | null {
	const heap: CaretCandidate[] = [];
	addCaretCandidates(layout, heap, root, null, x, y, clamp, clip);
	while (heap.length > 0) {
		const candidate = popCaretCandidate(heap);
		const box = candidate.box;
		if (box !== null) {
			// Nothing a box clips away is taken through it.
			addCaretCandidates(
				layout,
				heap,
				box,
				candidate,
				x,
				y,
				clamp,
				getContentClip(
					layout,
					box,
					isOutOfFlow(box)
						? getPositionedClip(layout, box, root as Element, clip)
						: intersectClips(candidate.clip, getClipPropertyRect(layout, box)),
				),
			);
			continue;
		}
		const text = candidate.text!;
		if (candidate.measured) {
			return {node: text, offset: candidate.offset};
		}
		const found = getOffsetInFragment(
			layout,
			text,
			getWhiteSpace(text),
			candidate.fragment!,
			x,
		);
		candidate.columns = found.distance;
		candidate.offset = found.offset;
		candidate.measured = true;
		pushCaretCandidate(heap, candidate);
	}
	return null;
}

function isInClip(
	clip: ClipRect,
	x: number,
	y: number,
	width: number,
	height: number,
): boolean {
	return y + height > clip.top &&
		y < clip.bottom &&
		x + Math.max(1, width) > clip.left &&
		x < clip.right;
}

// What a search under root is kept to. A point in what the boxes around
// root show is not given what they clip away, and a point in root's own
// box, its border too, is not given what root clips. A point outside asks
// for a line by its row, as a caret moving to a line scrolled out of view
// does.
function getRootClip(
	layout: Layout,
	root: Element,
	x: number,
	y: number,
): ClipRect | null {
	const around = getPositionedClip(
		layout,
		root,
		root.ownerDocument!.documentElement,
		null,
	);
	if (
		around !== null &&
		!(x >= around.left &&
			x < around.right &&
			y >= around.top &&
			y < around.bottom)
	) {
		return null;
	}
	const rect = layout.getRect(root);
	return rect !== null &&
		x >= rect.x &&
		x < rect.x + rect.width &&
		y >= rect.y &&
		y < rect.y + rect.height
		? getContentClip(layout, root, around)
		: around;
}

// What a box's content is painted within: the clip the box is under, and
// its own padding box on each axis it clips.
function getContentClip(
	layout: Layout,
	box: Element,
	clip: ClipRect | null,
): ClipRect | null {
	const overflowX = getUsedOverflow(box, "x");
	const overflowY = getUsedOverflow(box, "y");
	return isClippingOverflow(overflowX) || isClippingOverflow(overflowY)
		? getOverflowClipRect(box, layout.getRect(box), overflowX, overflowY, clip)
		: clip;
}

// The rows a box's subtree paints, or its own where its layout node
// counts none in the document's frame.
function getBoxRows(
	layout: Layout,
	box: Element,
): {top: number; bottom: number} | null {
	const rows = layout.isInFixedSpace(box) ? null : getSubtreeRows(layout, box);
	if (rows !== null) {
		return rows;
	}
	const rect = layout.getRect(box);
	return rect === null
		? null
		: {top: rect.y, bottom: rect.y + Math.max(1, rect.height)};
}

/**
 * The search this one replaced, kept for tests to compare with: of every
 * line of text under root on the point's row the nearest by column, and
 * with clampToNearestLine, failing those, the nearest line by row.
 */
export function caretPositionByWalk(
	layout: Layout,
	x: number,
	y: number,
	root: Node,
	clampToNearestLine = false,
): {node: Text; offset: number} | null {
	let best: {node: Text; offset: number; distance: number} | null = null;
	let nearest: {node: Text; fragment: LineFragment; rows: number} | null = null;
	const visit = (node: Node): void => {
		if (getNodeType(node) !== node.TEXT_NODE) {
			for (const child of caretChildren(node)) {
				visit(child);
			}
			return;
		}
		const textNode = node as Text;
		const whiteSpace = getWhiteSpace(textNode);
		for (const fragment of layout.lineFragments(textNode)) {
			if (fragment.endOffset === 0 && textNode.data !== "") {
				continue;
			}
			const rect = fragment.rect;
			const height = Math.max(1, rect.height);
			if (y < rect.y || y >= rect.y + height) {
				if (clampToNearestLine) {
					const rows = y < rect.y ? rect.y - y : y - (rect.y + height) + 1;
					if (!nearest || rows < nearest.rows) {
						nearest = {node: textNode, fragment, rows};
					}
				}
				continue;
			}
			if (!clampToNearestLine && fragment.endOffset <= fragment.startOffset) {
				continue;
			}
			const found = getOffsetInFragment(
				layout,
				textNode,
				whiteSpace,
				fragment,
				x,
			);
			if (!best || found.distance < best.distance) {
				best = {node: textNode, offset: found.offset, distance: found.distance};
			}
		}
	};
	visit(root);
	const chosen = best as {node: Text; offset: number} | null;
	if (chosen !== null) {
		return {node: chosen.node, offset: chosen.offset};
	}
	const near = nearest as {node: Text; fragment: LineFragment} | null;
	if (near === null) {
		return null;
	}
	return {
		node: near.node,
		offset: getOffsetInFragment(
			layout,
			near.node,
			getWhiteSpace(near.node),
			near.fragment,
			x,
		).offset,
	};
}

// White space alone between the block boxes of a block container, which
// generates no box and shows nothing (css-text-3 §4.1.1).
function collapsesAway(children: ArrayLike<Node>, index: number): boolean {
	const text = children[index];
	if (
		getNodeType(text) !== text.TEXT_NODE ||
		!/^[ \t\n\r\f]+$/.test((text as Text).data) ||
		isSpacePreserving(getWhiteSpace(text as Text)) ||
		getWhiteSpace(text as Text) === "pre-line"
	) {
		return false;
	}
	const isBlockBox = (node: Node | undefined) =>
		node === undefined ||
		(getNodeType(node) === node.ELEMENT_NODE &&
			!isInlineLevel(node) &&
			!isOutOfFlow(node) &&
			!isDisplayContents(node) &&
			getLayoutDisplay(node as Element) !== "none" &&
			getComputedValue(node as Element, "float") === "none");
	return isBlockBox(children[index - 1]) && isBlockBox(children[index + 1]);
}

// The document rows an element's subtree can paint, where its box counts
// them in the document's own frame: none under an inline-block's own root.
function getSubtreeRows(
	layout: Layout,
	element: Element,
): {top: number; bottom: number} | null {
	const node = layout.nodeMap.get(element);
	const extent = node && paintExtent(node, layout.initialBlock);
	if (!extent) {
		return null;
	}
	const shift = getScrollShift(layout, node!);
	return {top: extent.top + shift.y, bottom: extent.bottom + shift.y};
}

// Where a run head's lines count from. An atomic inline heading a run
// styled from it, as a flex or grid item's is, has the run's layout node,
// which the container's layout placed at the head's own margin edge,
// while the segments count from its margin box: its own segment sits one
// margin in. Every other head's node is where its lines start. A head
// whose own box holds the lines, as a flex item's of only text does,
// scrolls them by its own offsets.
function getRunOrigin(
	layout: Layout,
	runHead: Node,
	headLayoutNode: LayoutNode,
): {x: number; y: number} {
	const position = getDocumentPosition(layout, headLayoutNode);
	if (getNodeType(runHead) !== runHead.ELEMENT_NODE) {
		return position;
	}
	const head = runHead as Element;
	const anonymous = layout.anonymousBoxes.get(headLayoutNode);
	if (anonymous !== undefined && anonymous.styledFrom !== head) {
		return position;
	}
	if (isAtomicInline(getLayoutDisplay(head))) {
		if (anonymous !== undefined) {
			position.x -= getLineMargins(head).marginLeft;
		}
		return position;
	}
	// html and body report the document scroll, which is applied elsewhere.
	if (isRootBox(head)) {
		return position;
	}
	position.x -= getScrollOffset(head, "left");
	position.y -= getScrollOffset(head, "top");
	return position;
}

// Whether a percentage of the element's height resolves (css2 §10.5).
function hasDefiniteHeight(element: Element): boolean {
	const height = getComputedValue(element, "height");
	if (CSSValues.parseUnitValue(height) === null) {
		return false;
	}
	if (!CSSValues.mentions(height, "%") || isOutOfFlow(element)) {
		return true;
	}
	const parent = getBoxParentElement(element);
	return parent === null || hasDefiniteHeight(parent);
}

// What a percentage in the heights of a box on a line is taken of: the content
// height in rows of the box the line is in. NaN where that height follows its
// content, or the box has no percentage to take.
function getHeightPercentBase(element: Element): number {
	if (hasItemParent(element)) {
		return NaN;
	}
	for (const property of ["height", "min-height", "max-height"] as const) {
		const size = getCellBlockSize(element, property);
		if (size !== null && typeof size === "object") {
			return getContainerHeight(element);
		}
	}
	return NaN;
}

// Read from what is declared, since a line is measured before the box around
// it has its size. The displays are read as values, for the measure to note.
function getContainerHeight(element: Element): number {
	let block = flatParentElement(element);
	while (block !== null) {
		const display = getComputedValue(block, "display");
		if (display !== "contents" && display !== "inline") {
			break;
		}
		block = flatParentElement(block);
	}
	if (block === null) {
		return NaN;
	}
	let outer: number | null = null;
	const read = (size: ReturnType<typeof getCellBlockSize>): number => {
		if (size !== null && typeof size === "object" && outer === null) {
			outer = isOutOfFlow(block) ? NaN : getContainerHeight(block);
		}
		const rows = toRows(size, outer ?? NaN);
		return typeof rows === "number" ? rows : NaN;
	};
	const height = read(getUsedBlockSize(block, "height"));
	if (Number.isNaN(height)) {
		return NaN;
	}
	const most = read(getUsedBlockSize(block, "max-height"));
	const least = read(getCellBlockSize(block, "min-height"));
	const box = getBoxModel(block);
	const inset = getComputedValue(block, "box-sizing") === "border-box"
		? box.paddingTop +
			box.paddingBottom +
			box.borderTopWidth +
			box.borderBottomWidth
		: 0;
	return Math.max(
		0,
		Math.max(
			Number.isNaN(most) ? height : Math.min(height, most),
			Number.isNaN(least) ? 0 : least,
		) - inset,
	);
}

// A size with a percentage of `base` in whole rows. One of no known base is
// returned as it is.
function toRows(
	size: ReturnType<typeof getCellBlockSize>,
	base: number,
): ReturnType<typeof getCellBlockSize> {
	return size !== null && typeof size === "object" && !Number.isNaN(base)
		? toWholeCells(CSSValues.resolvePercentage(size, base))
		: size;
}

// The content box as the solver sized it, before it snapped to cells.
function getUnsnappedContentSize(
	layout: Layout,
	element: Element,
): {width: number; height: number} | null {
	const node = layout.nodeMap.get(element);
	if (node === undefined || getMaskedEdges(element).length > 0) {
		return layout.contentRect(element);
	}
	const {border} = node.style;
	const {result} = node;
	return {
		width:
			result.width -
			border.left -
			border.right -
			result.padding.left -
			result.padding.right,
		height:
			result.height -
			border.top -
			border.bottom -
			result.padding.top -
			result.padding.bottom,
	};
}

/**
 * How far `left` and `top` move a relatively positioned box in a run, in
 * cells. A percentage is of the content box of the block or atomic inline
 * around it, and of a height that is not definite is zero (css2 §9.4.3).
 */
export function getRelativeOffset(
	layout: Layout,
	element: Element,
): {x: number; y: number} {
	const left = toCellLength(
		CSSValues.parseSignedUnitValue(getComputedValue(element, "left")),
		false,
		element,
	);
	const top = toCellLength(
		CSSValues.parseSignedUnitValue(getComputedValue(element, "top")),
		true,
		element,
	);
	const offset = {
		x: typeof left === "number" ? left : 0,
		y: typeof top === "number" ? top : 0,
	};
	const leftPercent = left !== null && typeof left === "object" ? left : null;
	const topPercent = top !== null && typeof top === "object" ? top : null;
	if (leftPercent === null && topPercent === null) {
		return offset;
	}
	let block = getBoxParentElement(element);
	while (block !== null && getLayoutDisplay(block) === "inline") {
		block = getBoxParentElement(block);
	}
	const content = block && getUnsnappedContentSize(layout, block);
	if (!content) {
		return offset;
	}
	if (leftPercent !== null) {
		offset.x = Math.round(
			CSSValues.resolvePercentage(leftPercent, content.width),
		);
	}
	if (topPercent !== null && hasDefiniteHeight(block!)) {
		offset.y = Math.round(
			CSSValues.resolvePercentage(topPercent, content.height),
		);
	}
	return offset;
}

// How far relative positioning moves a box in a run, from it and the boxes
// between it and `end`.
function sumRelativeOffsets(
	layout: Layout,
	box: Element | null,
	end: Node | null,
): {readonly x: number; readonly y: number} {
	let shift = NO_SHIFT;
	for (
		let ancestor = box;
		ancestor !== null && ancestor !== end;
		ancestor = flatParentElement(ancestor)
	) {
		if (getPosition(ancestor) === "relative") {
			const {x, y} = getRelativeOffset(layout, ancestor);
			shift = {x: shift.x + x, y: shift.y + y};
		}
	}
	return shift;
}

// The box a run's lines are in, which moves with the run's layout node: its
// container, or a head the node is styled from.
function getRunEnd(layout: Layout, runNode: LayoutNode): Element | null {
	const anonymous = layout.anonymousBoxes.get(runNode);
	if (anonymous !== undefined) {
		return anonymous.styledFrom ?? anonymous.container;
	}
	const owner = runNode.owner as Node | null;
	return owner !== null && getNodeType(owner) === owner.ELEMENT_NODE
		? (owner as Element)
		: null;
}

function getRunShift(
	layout: Layout,
	node: Node,
	runNode: LayoutNode,
): {readonly x: number; readonly y: number} {
	const box = getNodeType(node) === node.ELEMENT_NODE
		? (node as Element)
		: flatParentElement(node);
	return sumRelativeOffsets(layout, box, getRunEnd(layout, runNode));
}

// Three depths, only the first direct. The box heads its own run (ask
// the flex tree); it is a MEMBER of a run headed elsewhere, whose
// segment.x is run-relative and must be anchored at the head's
// position; or it sits inside ANOTHER inline-block, with its coordinates
// only in a break result nested under that box's leaf. Without
// descending there, `<div style="display:inline-block"><input></div>`
// paints nothing. `lines` is what it holds, unless it is laid out under a root
// of its own.
function findInlineBlock(
	layout: Layout,
	element: Element,
): {rect: DOMRect; lines: Lines | undefined} | null {
	// Climb to the nearest run actually laid out on its own. One measured
	// inside an inline-block publishes no break result, and its head may
	// still hold a stale layout node parked at 0,0. The climb goes OUTWARD. A
	// box's position is read from the run that PLACED it, never a run
	// inside it, which would return the coordinates of the very frame being
	// resolved. A stale enumeration can name a head that has since moved in
	// here, walking in a circle.
	const isInside = (node: Node): boolean => {
		let current: Node | null = node;
		while (current !== null && current !== element) {
			current = flatParentElement(current);
		}
		return current !== null;
	};
	let runHead: Node = element;
	let headLayoutNode: LayoutNode | undefined;
	let breakResult: Lines | undefined;
	for (;;) {
		let entry = getBoxEntry(layout, runHead);
		const head = entry?.head ?? null;
		if (head !== null && head !== runHead && !isInside(head)) {
			runHead = head;
			entry = getBoxEntry(layout, head);
		}
		headLayoutNode = runLayoutNode(layout, runHead, entry);
		breakResult = runBreakResult(layout, runHead, entry);
		if (headLayoutNode && breakResult) {
			break;
		}
		const parent = getBoxParentElement(runHead);
		if (!parent) {
			return null;
		}
		runHead = parent;
	}

	const runPosition = getRunOrigin(layout, runHead, headLayoutNode);
	let originX = runPosition.x;
	let originY = runPosition.y;

	// Outermost first. Each hop's offsets are expressed in the frame the
	// previous hop established. The run head itself is in the chain when it
	// is an inline-block.
	const enclosing: Element[] = [];
	for (
		let ancestor = flatParentElement(element);
		ancestor;
		ancestor = flatParentElement(ancestor)
	) {
		enclosing.unshift(ancestor);
		if (ancestor === runHead) {
			break;
		}
	}
	let descended = false;
	const headsOwnBox =
		getNodeType(runHead) === runHead.ELEMENT_NODE &&
		!layout.anonymousBoxes.get(headLayoutNode);
	// Whose text-align governs the run's lines: the run head's when the run
	// is in its own box, as a blockified flex item's is, and the block
	// container's otherwise.
	let alignContainer: Element | null = headsOwnBox
		? runHead as Element
		: flatParentElement(runHead);
	for (const ancestor of enclosing) {
		if (!establishesIndependentFormattingContext(ancestor)) {
			continue;
		}
		const hop = findInlineBlockSegment(breakResult, ancestor);
		if (!hop) {
			continue;
		}
		// Border and padding both occupy cells. A run headed in its own box
		// starts at its head's origin.
		originX +=
			(ancestor === runHead && headsOwnBox
				? 0
				: getLineStart(alignContainer, breakResult, hop.line) +
					breakResult.getX(hop.segment)) +
			hop.leaf.boxModel.paddingLeft +
			hop.leaf.boxModel.borderLeftWidth;
		originY +=
			breakResult.getY(hop.line) +
			breakResult.getDY(hop.segment) +
			hop.leaf.boxModel.paddingTop +
			hop.leaf.boxModel.borderTopWidth;
		if (hop.leaf.breakResult) {
			originX -= getScrollOffset(ancestor, "left");
			originY -= getScrollOffset(ancestor, "top");
			breakResult = hop.leaf.breakResult;
			alignContainer = ancestor;
			descended = true;
		}
	}

	const target = findInlineBlockSegment(breakResult, element);
	if (!target) {
		return null;
	}

	// Once the walk descends into a nested measurement, any layout node the
	// box still holds belongs to a layout it is no longer part of. The run
	// a box heads in a block is not its box.
	const ownLayoutNode = descended ? undefined : runLayoutNode(layout, element);
	const anonymous = ownLayoutNode && layout.anonymousBoxes.get(ownLayoutNode);
	const lines = target.leaf.breakResult;
	const width = breakResult.getWidth(target.segment);
	const height = breakResult.getHeight(target.segment);
	if (ownLayoutNode && (!anonymous || anonymous.styledFrom === element)) {
		const {x, y} = getDocumentPosition(layout, ownLayoutNode);
		return {rect: new layout.domRect(x, y, width, height), lines};
	}
	const shift = getRunShift(layout, element, headLayoutNode);
	const rect = new layout.domRect(
		originX +
		getLineStart(alignContainer, breakResult, target.line) +
			breakResult.getX(target.segment) +
			shift.x,
		originY +
			breakResult.getY(target.line) +
			breakResult.getDY(target.segment) +
			shift.y,
		width,
		height,
	);
	return {rect, lines};
}

function rangeTextNodes(layout: Layout, range: Range): Text[] {
	const root = range.commonAncestorContainer;
	if (getNodeType(root) === root.TEXT_NODE) {
		return [root as Text];
	}
	const nodes: Text[] = [];
	const walker = layout.window.document.createTreeWalker(
		root,
		layout.window.NodeFilter.SHOW_TEXT,
	);
	let node: Node | null;
	while ((node = walker.nextNode())) {
		if (range.intersectsNode(node)) {
			nodes.push(node as Text);
		}
	}
	return nodes;
}

// A point in an element names the seam between two children. The
// caret shows at the end of the text the seam follows, else at the start
// of the text it precedes.
function textPointAt(node: Node, offset: number): [Text, number] | null {
	const children = node.childNodes;
	const before = offset > 0 ? lastTextIn(children[offset - 1]) : null;
	if (before !== null) {
		return [before, before.data.length];
	}
	const after = offset < children.length ? firstTextIn(children[offset]) : null;
	return after === null ? null : [after, 0];
}

function isLineBreak(node: Node): boolean {
	return getNodeType(node) === node.ELEMENT_NODE &&
		getHTMLLocalName(node as Element) === "br";
}

function firstTextIn(node: Node): Text | null {
	if (getNodeType(node) === node.TEXT_NODE) {
		return node as Text;
	}
	for (let child = node.firstChild; child !== null; child = child.nextSibling) {
		const text = firstTextIn(child);
		if (text !== null) {
			return text;
		}
	}
	return null;
}

function lastTextIn(node: Node): Text | null {
	if (getNodeType(node) === node.TEXT_NODE) {
		return node as Text;
	}
	for (let child = node.lastChild;
		child !== null;
		child = child.previousSibling) {
		const text = lastTextIn(child);
		if (text !== null) {
			return text;
		}
	}
	return null;
}

// The caret between two siblings, either of which may be missing or show
// nothing, as an empty text node or collapsed white space does. A block
// box ends the search on its side.
function getCaretRectBetween(
	layout: Layout,
	before: Node | null,
	after: Node | null,
): DOMRect | null {
	for (let node = before; node !== null; node = node.previousSibling) {
		if (getNodeType(node) === node.TEXT_NODE) {
			const text = node as Text;
			const rect = getCaretRectInFragment(layout, text, text.data.length);
			if (rect !== null) {
				return rect;
			}
			continue;
		}
		if (isLineBreak(node) || !isInlineLevel(node)) {
			break;
		}
		const rect = layout.getRects(node).at(-1);
		if (rect !== undefined) {
			const x =
				Math.round(rect.right) + getLineMargins(node as Element).marginRight;
			return new layout.domRect(x, Math.round(rect.y), 0, rect.height);
		}
	}
	for (let node = after; node !== null; node = node.nextSibling) {
		if (getNodeType(node) === node.TEXT_NODE) {
			const rect = getCaretRectInFragment(layout, node as Text, 0);
			if (rect !== null) {
				return rect;
			}
			continue;
		}
		if (isLineBreak(node) || !isInlineLevel(node)) {
			break;
		}
		const rect = layout.getRects(node)[0];
		if (rect !== undefined) {
			const x =
				Math.round(rect.left) - getLineMargins(node as Element).marginLeft;
			return new layout.domRect(x, Math.round(rect.y), 0, rect.height);
		}
	}
	return null;
}

function getCaretRectInFragment(
	layout: Layout,
	textNode: Text,
	offset: number,
): DOMRect | null {
	const lines = layout.lineFragments(textNode);
	if (lines.length === 0) {
		return null;
	}
	// A caret exactly on a soft-wrap boundary belongs to the next line's
	// start.
	let lineIndex = lines.length - 1;
	for (let i = 0; i < lines.length; i++) {
		if (offset <= lines[i].endOffset) {
			const next = lines[i + 1];
			if (next && next.startOffset <= offset) {
				continue;
			}
			lineIndex = i;
			break;
		}
	}
	const line = lines[lineIndex];
	// The data up to the offset, rendered the way the line renders it.
	const before = renderTextFragment(
		textNode.data,
		getWhiteSpace(textNode),
		line.startOffset,
		Math.max(line.startOffset, Math.min(offset, line.endOffset)),
		null,
		{
			tabSize: getTextTabSize(textNode),
			column: line.column,
			clusterWidths: layout.clusterWidths,
		},
	);
	const x = Math.round(line.rect.x) + layout.clusterWidths.measure(before);
	return new layout.domRect(x, Math.round(line.rect.y), 0, line.rect.height);
}

// The distance is zero when the point landed on the line, which is what
// picks between two lines painted on the same row.
function getOffsetInFragment(
	layout: Layout,
	textNode: Text,
	whiteSpace: string,
	fragment: LineFragment,
	x: number,
): {offset: number; distance: number} {
	let {text, offsets} = renderWhiteSpaceOffsets(
		textNode.data.slice(fragment.startOffset, fragment.endOffset),
		whiteSpace,
	);
	if (text.includes("\t") && isSpacePreserving(whiteSpace)) {
		({text, offsets} = expandTabRun(text, offsets, {
			tabSize: getTextTabSize(textNode),
			column: fragment.column,
			clusterWidths: layout.clusterWidths,
		}));
	}
	let cellX = fragment.rect.x;
	let index = 0;
	for (const {segment} of graphemeSegmenter.segment(text)) {
		if (cellX >= x) {
			break;
		}
		const width = layout.clusterWidths.measure(segment);
		if (cellX + width > x) {
			break;
		}
		cellX += width;
		index += segment.length;
	}
	const distance = x < fragment.rect.x
		? fragment.rect.x - x
		: x >= cellX && index === text.length ? x - cellX : 0;
	return {
		offset: index < text.length
			? fragment.startOffset + getDataOffset(offsets, index)
			: fragment.endOffset,
		distance,
	};
}

// The cluster boundaries of a string: where the cluster holding an
// index starts, and where the first cluster at or after an index starts.
interface ClusterStarts {
	at(index: number): number;
	after(index: number): number;
}

// Printable ASCII and tabs, where each character is a cluster of its own.
// A CR before an LF joins it in one cluster, so neither is here.
const SINGLE_CHARACTER_CLUSTERS = /^[\x20-\x7e\t]*$/;

class SingleCharacterClusters implements ClusterStarts {
	length: number;

	constructor(length: number) {
		this.length = length;
	}

	at(index: number): number {
		return Math.max(0, Math.min(index, this.length - 1));
	}

	after(index: number): number {
		return Math.max(0, Math.min(index, this.length));
	}
}

function getClusterStarts(text: string): ClusterStarts {
	if (SINGLE_CHARACTER_CLUSTERS.test(text)) {
		return new SingleCharacterClusters(text.length);
	}
	const starts: number[] = [];
	for (const {index} of graphemeSegmenter.segment(text)) {
		starts.push(index);
	}
	// The first start past an index.
	const past = (index: number): number => {
		let low = 0;
		let high = starts.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (starts[middle] > index) {
				high = middle;
			} else {
				low = middle + 1;
			}
		}
		return low;
	};
	return {
		at(index) {
			const found = past(index);
			return found === 0 ? 0 : starts[found - 1];
		},
		after(index) {
			const found = past(index - 1);
			return found < starts.length ? starts[found] : text.length;
		},
	};
}

// A text node's line fragments with their white space processed, once
// for each run of the node a frame paints over it. `shown` has its
// preserved tabs expanded to the spaces the cells hold.
export interface PreparedFragment {
	fragment: LineFragment;
	text: string;
	offsets: Int32Array | null;
	clusters: ClusterStarts;
	shown: {text: string; offsets: Int32Array | null; clusters: ClusterStarts};
}

export function prepareTextFragments(
	layout: Layout,
	textNode: Text,
): PreparedFragment[] {
	const whiteSpace = getWhiteSpace(textNode);
	const expandsTabs = isSpacePreserving(whiteSpace);
	return layout.lineFragments(textNode).map((fragment) => {
		// A collapsing run makes column and offset diverge.
		const {text, offsets} = renderWhiteSpaceOffsets(
			textNode.data.slice(fragment.startOffset, fragment.endOffset),
			whiteSpace,
		);
		const clusters = getClusterStarts(text);
		let shown = {text, offsets, clusters};
		if (expandsTabs && text.includes("\t")) {
			const expanded = expandTabRun(text, offsets, {
				tabSize: getTextTabSize(textNode),
				column: fragment.column,
				clusterWidths: layout.clusterWidths,
			});
			shown = {...expanded, clusters: getClusterStarts(expanded.text)};
		}
		return {fragment, text, offsets, clusters, shown};
	});
}

// The text is included because the only way to restyle a cell is to
// redraw its glyph.
function getSelectionSpans(
	layout: Layout,
	textNode: Text,
	from: number,
	to: number,
	prepared = prepareTextFragments(layout, textNode),
): Array<{rect: DOMRect; text: string}> {
	const runs: Array<{rect: DOMRect; text: string}> = [];
	forEachSelectionSpan(
		layout.clusterWidths,
		from,
		to,
		prepared,
		(text, x, y, width, height) => {
			runs.push({rect: new layout.domRect(x, y, width, height), text});
		},
	);
	return runs;
}

// getSelectionSpans for a painter, which draws each run as it is found.
export function forEachSelectionSpan(
	clusterWidths: ClusterWidths,
	from: number,
	to: number,
	prepared: PreparedFragment[],
	visit: (
		text: string,
		x: number,
		y: number,
		width: number,
		height: number,
	) => void,
): void {
	for (let index = 0; index < prepared.length; index++) {
		const {fragment, shown} = prepared[index];
		if (fragment.endOffset <= from || fragment.startOffset >= to) {
			continue;
		}
		const {text, offsets, clusters: clusterStarts} = shown;
		// A cell holds a whole cluster, so a run that starts or ends inside
		// one takes the cluster whole. Measured off a cluster boundary, a run
		// landed inside the span of the glyph before it.
		if (offsets === null) {
			const first = Math.max(0, from - fragment.startOffset);
			const last = Math.min(text.length, to - fragment.startOffset);
			if (first < last) {
				visitSelectionRun(
					clusterWidths,
					fragment,
					text,
					clusterStarts.at(first),
					clusterStarts.after(last),
					visit,
				);
			}
			continue;
		}
		let runStart = -1;
		for (let i = 0; i <= text.length; i++) {
			const dataOffset = i < text.length
				? fragment.startOffset + getDataOffset(offsets, i)
				: -1;
			const selected = dataOffset >= from && dataOffset < to;
			if (selected && runStart === -1) {
				runStart = clusterStarts.at(i);
			} else if (!selected && runStart !== -1) {
				i = clusterStarts.after(i);
				visitSelectionRun(clusterWidths, fragment, text, runStart, i, visit);
				runStart = -1;
			}
		}
	}
}

function visitSelectionRun(
	clusterWidths: ClusterWidths,
	fragment: LineFragment,
	text: string,
	start: number,
	end: number,
	visit: (
		text: string,
		x: number,
		y: number,
		width: number,
		height: number,
	) => void,
): void {
	const x =
		Math.round(fragment.rect.x) + clusterWidths.measure(text.slice(0, start));
	const run = text.slice(start, end);
	visit(
		// Painted order. A selected run of a bidirectional line reverses
		// just as the line it sits on did.
		fragment.visualBase ? toVisualOrder(run, fragment.visualBase) : run,
		x,
		Math.round(fragment.rect.y),
		clusterWidths.measure(run),
		fragment.rect.height,
	);
}

// Edges, not origin and size. An unclipped axis is +-Infinity, and an
// edge computed from an infinite origin and size is NaN.
export type ClipRect = {
	left: number;
	top: number;
	right: number;
	bottom: number;
};

function isClippingOverflow(value: string): boolean {
	return (
		value === "hidden" ||
		value === "clip" ||
		value === "auto" ||
		value === "scroll"
	);
}

// The clip is the padding box, so scrolled-out content does not paint
// over the border glyphs. Its edges round as the box's own border and
// fill do, so a child flush with the box keeps its first column. An axis
// that stays visible is unbounded, per axis.
export function getOverflowClipRect(
	element: Element,
	rect: {left: number; top: number; width: number; height: number} | null,
	overflowX: string,
	overflowY: string,
	parent: ClipRect | null,
): ClipRect | null {
	if (!rect) {
		return parent;
	}
	const clipsX = isClippingOverflow(overflowX);
	const clipsY = isClippingOverflow(overflowY);
	if (!clipsX && !clipsY) {
		return parent;
	}

	const border = getCellBorderWidths(element);
	const x = Math.round(rect.left);
	const y = Math.round(rect.top);
	const left = clipsX ? x + border.left : -Infinity;
	const right = clipsX ? x + Math.round(rect.width) - border.right : Infinity;
	const top = clipsY ? y + border.top : -Infinity;
	const bottom = clipsY
		? y + Math.round(rect.height) - border.bottom
		: Infinity;

	if (!parent) {
		return {left, top, right, bottom};
	}
	return {
		left: Math.max(parent.left, left),
		top: Math.max(parent.top, top),
		right: Math.min(parent.right, right),
		bottom: Math.min(parent.bottom, bottom),
	};
}

// css-masking-1 §6.1: `clip` cuts an absolutely positioned box to a
// rectangle measured from its border box's top left corner, `auto`
// standing for that edge of the box. A rectangle that encloses nothing,
// as the visually hidden pattern's rect(1px, 1px, 1px, 1px) does, paints
// nothing and takes no clicks.
function getClipPropertyRect(
	layout: Layout,
	element: Element,
): ClipRect | null {
	return intersectClips(
		getClipRect(layout, element),
		getInsetClipRect(layout, element),
	);
}

// clip-path's inset(): the border box cut in from each edge, the four
// written as a margin's are (css-shapes-1 §3.1). Its corners are square
// here, and the other shapes are not rectangles, so they clip nothing.
function getInsetClipRect(layout: Layout, element: Element): ClipRect | null {
	const value = getComputedValue(element, "clip-path");
	const inset = CSSValues.mentions(value, "inset(")
		? CSSValues.parseFunctionList(value).find(({name}) => name === "inset")
		: undefined;
	const rect = inset === undefined ? null : layout.getRect(element);
	if (rect === null) {
		return null;
	}
	const words = CSSValues.splitComponents(inset!.args[0] ?? "");
	const round = words.indexOf("round");
	const parts = round === -1 ? words : words.slice(0, round);
	if (parts.length < 1 || parts.length > 4) {
		return null;
	}
	const edge = (index: number, vertical: boolean): number => {
		const parsed = readCellLength(element, parts[index], vertical);
		return typeof parsed === "number"
			? parsed
			: parsed === null
				? 0
				: CSSValues.resolvePercentage(
					parsed,
					vertical ? rect.height : rect.width,
				);
	};
	const right = parts.length > 1 ? 1 : 0;
	return {
		top: rect.top + edge(0, true),
		right: rect.left + rect.width - edge(right, false),
		bottom: rect.top + rect.height - edge(parts.length > 2 ? 2 : 0, true),
		left: rect.left + edge(parts.length > 3 ? 3 : right, false),
	};
}

function getClipRect(layout: Layout, element: Element): ClipRect | null {
	const value = getComputedValue(element, "clip");
	const args = CSSValues.mentions(value, "rect(")
		? CSSValues.parseFunctionList(value)[0]?.args
		: undefined;
	if (args === undefined) {
		return null;
	}
	const position = getComputedValue(element, "position");
	if (position !== "absolute" && position !== "fixed") {
		return null;
	}
	const rect = layout.getRect(element);
	// The oldest pages wrote it without commas.
	const parts = args.length === 1 ? CSSValues.splitComponents(args[0]) : args;
	if (rect === null || parts.length !== 4) {
		return null;
	}
	const edge = (part: string, vertical: boolean, auto: number): number => {
		const cells = readCellLength(element, part, vertical);
		return typeof cells === "number" ? cells : auto;
	};
	return {
		top: rect.top + edge(parts[0], true, 0),
		right: rect.left + edge(parts[1], false, rect.width),
		bottom: rect.top + edge(parts[2], true, rect.height),
		left: rect.left + edge(parts[3], false, 0),
	};
}

function intersectClips(
	a: ClipRect | null,
	b: ClipRect | null,
): ClipRect | null {
	if (a === null || b === null) {
		return a ?? b;
	}
	return {
		left: Math.max(a.left, b.left),
		top: Math.max(a.top, b.top),
		right: Math.min(a.right, b.right),
		bottom: Math.min(a.bottom, b.bottom),
	};
}

// The overflow of the ancestors in the box's containing block chain
// clips it (css-overflow-3 §3). A relative or sticky box is contained by
// its parent, so every scroller around it clips it. An absolute box skips
// to its nearest positioned or containing ancestor, and a fixed box to
// its nearest containing ancestor or the viewport. A chain that reaches
// the context root takes the clip the root is painted under from there.
// A chain that skips the root, as a fixed box inside a z-indexed bar
// does, goes on past it to a top layer element or the viewport, and the
// root's clip does not apply.
//
// What clips from an ancestor on up is the same for every box in the
// context, and is kept in `known`.
export function getPositionedClip(
	layout: Layout,
	element: Element,
	contextRoot: Element,
	contextClip: ClipRect | null,
	insideRoot = false,
	known: Map<Element, ClipRect | null> = new Map(),
): ClipRect | null {
	const containers: Element[] = [];
	const clips: Array<ClipRect | null> = [];
	let clip: ClipRect | null = null;
	let position = getComputedValue(element, "position");
	let topLayer: Element[] | null = null;
	for (
		let ancestor = flatParentElement(element);
		ancestor !== null;
		ancestor = flatParentElement(ancestor)
	) {
		const skipped =
			(position === "fixed" ||
			(position === "absolute" && !isPositioned(ancestor))) &&
			!establishesFixedContainingBlock(ancestor);
		const isTop = topLayer !== null && topLayer.includes(ancestor);
		if (skipped) {
			if (isTop) {
				break;
			}
			if (ancestor === contextRoot) {
				topLayer = renderedTopLayer(element.ownerDocument) as Element[];
			}
			continue;
		}
		if (insideRoot && ancestor === contextRoot) {
			break;
		}
		const above = known.get(ancestor);
		if (above !== undefined) {
			clip = above;
			break;
		}
		position = getComputedValue(ancestor, "position");
		const overflowX = getUsedOverflow(ancestor, "x");
		const overflowY = getUsedOverflow(ancestor, "y");
		containers.push(ancestor);
		clips.push(
			isClippingOverflow(overflowX) || isClippingOverflow(overflowY)
				? getOverflowClipRect(
					ancestor,
					layout.getRect(ancestor),
					overflowX,
					overflowY,
					null,
				)
				: null,
		);
		if (ancestor === contextRoot) {
			clip = contextClip;
			break;
		}
		if (isTop) {
			break;
		}
	}
	for (let index = containers.length - 1; index >= 0; index--) {
		clip = intersectClips(clips[index], clip);
		known.set(containers[index], clip);
	}
	return intersectClips(getClipPropertyRect(layout, element), clip);
}

interface DocumentScroll {
	scrollCol: number;
	scrollRow: number;
}

// The point is in the space `root` is laid out in, the viewport's for a root
// in a fixed box and the document's for any other.
function hitTestContext(
	layout: Layout,
	root: Element,
	x: number,
	y: number,
	layers: StackingLayers,
	scroll: DocumentScroll,
	contextClip: ClipRect | null = null,
): Element | null {
	const bucket = layers.get(root) ?? null;
	const fixedRoot = layout.isInFixedSpace(root);
	const clips = new Map<Element, ClipRect | null>();
	const probeMember = (element: Element): Element | null => {
		// A fixed box's layout lives in viewport space, and fixed-space is a
		// property of the chain. An absolute box inside a fixed bar lives there
		// too.
		const fixed = !fixedRoot && layout.isInFixedSpace(element);
		const probeX = fixed ? x - scroll.scrollCol : x;
		const probeY = fixed ? y - scroll.scrollRow : y;
		// Most members are nowhere near the point, so the clip is found only
		// for one that is, unless it has members of its own to pass it to.
		const holdsMembers = layers.has(element);
		const hit = holdsMembers
			? null
			: hitTestInFlow(layout, element, probeX, probeY, true);
		if (!holdsMembers && hit === null) {
			return null;
		}
		// Clipped as the painter clips it, so a box cut out of view takes
		// no clicks.
		const clip = getPositionedClip(
			layout,
			element,
			root,
			contextClip,
			false,
			clips,
		);
		if (
			clip &&
			!(probeX >= clip.left &&
				probeX < clip.right &&
				probeY >= clip.top &&
				probeY < clip.bottom)
		) {
			return null;
		}
		return holdsMembers
			? hitTestContext(layout, element, probeX, probeY, layers, scroll, clip)
			: hit;
	};
	// Topmost first, the reverse of the order they paint in.
	const probeMembers = (members: readonly Element[]): Element | null => {
		for (let i = members.length - 1; i >= 0; i--) {
			const hit = probeMember(members[i]);
			if (hit) {
				return hit;
			}
		}
		return null;
	};
	return (bucket && (probeMembers(bucket.pos) ?? probeMembers(bucket.zero))) ??
		hitTestInFlow(layout, root, x, y, true) ??
		(bucket && probeMembers(bucket.neg));
}

// Nothing outside layout may reason about processed text. Geometry
// consumers read getRects, getRangeRects or lineFragments, whose
// fragments carry data offsets a consumer can render for itself.
function getRectTexts(layout: Layout, node: Node): RectText[] {
	let entry: Box | null | undefined;
	if (getNodeType(node) === node.ELEMENT_NODE) {
		const element = node as Element;
		const display = getLayoutDisplay(element);

		if (!isInlineDisplay(display)) {
			return [];
		}

		// A broken inline is a member of no run. Its fragments each know the
		// run they sit on, and the block between them belongs to the container
		// (CSS2 §9.2.1.1).
		if (isSplitAroundBlock(element)) {
			const fragments: RectText[] = [];
			const walk = (parent: Element): void => {
				for (const child of Array.from(parent.childNodes) as Node[]) {
					if (getNodeType(child) === child.TEXT_NODE) {
						fragments.push(...getRectTexts(layout, child));
					} else if (
						getNodeType(child) === child.ELEMENT_NODE &&
						// USED display. An out-of-flow child's box is no part
						// of the fragments this inline was broken into.
						isInlineDisplay(getUsedDisplay(child as Element))
					) {
						walk(child as Element);
					}
				}
			};
			walk(element);
			return fragments;
		}

		// An atomic inline heading its own run has its box from
		// findInlineBlock, which getRect asks first. When that finds no
		// segment for the box, the run's lines hold none either.
		if (isAtomicInline(display)) {
			entry = getBoxEntry(layout, element);
			if (entry?.head === element && runBreakResult(layout, element, entry)) {
				return [];
			}
		}
	}

	if (entry === undefined) {
		entry = getBoxEntry(layout, node);
	}
	const runHead = entry?.head ?? null;
	if (!runHead) {
		return [];
	}
	if (runHead !== node) {
		entry = getBoxEntry(layout, runHead);
	}

	let breakResult = runBreakResult(layout, runHead, entry);
	if (!breakResult) {
		return [];
	}

	const layoutNode = runLayoutNode(layout, runHead, entry);
	if (!layoutNode) {
		return [];
	}

	let {x: containerX, y: containerY} = getRunOrigin(
		layout,
		runHead,
		layoutNode,
	);

	// getDocumentPosition gives the border box, and a blockified inline flex
	// item heading its own run reserved padding and border in it (the
	// parentIsFlex exception) that its text sits inside, as the painter
	// insets it. A normal inline's box model is cleared, an inline-block's
	// offset is getDocumentPosition's, and a block's run head is a text node
	// with no box.
	if (getNodeType(runHead) === runHead.ELEMENT_NODE) {
		const runHeadElement = runHead as Element;
		if (
			getLayoutDisplay(runHeadElement) === "inline" &&
			hasItemParent(runHeadElement)
		) {
			const runHeadBox = getBoxModel(runHeadElement);
			containerX += runHeadBox.paddingLeft + runHeadBox.borderLeftWidth;
			containerY += runHeadBox.paddingTop + runHeadBox.borderTopWidth;
		}
	}

	// A run an element heads in its own box, as a blockified flex item
	// does, starts at that element's origin, as the painter draws it. One
	// it heads in an anonymous box of its parent's lines sits in them.
	const headsOwnBox =
		getNodeType(runHead) === runHead.ELEMENT_NODE &&
		!layout.anonymousBoxes.get(layoutNode);
	let currentBreakResult = breakResult;
	let accumulatedOffsetX = 0;
	let accumulatedOffsetY = 0;
	// Whose text-align governs these lines: the run head's when the run is
	// in its own box, and the block container's otherwise, until the walk
	// descends into an inline-block's nested breakResult, a fresh
	// formatting context with its own alignment.
	let alignContainer: Element | null = headsOwnBox
		? runHead as Element
		: flatParentElement(runHead);

	// The flat-tree parents that establish an independent formatting
	// context, taken outermost first, since each nested breakResult is
	// found in the one its parent's hop descended into. A UA shadow tree's
	// UA shadow text has no parentElement chain to its host, and the walk
	// would stop at the shadow boundary. The box the run is in has already
	// placed the run.
	const container = getBoxParentElement(runHead);
	let enclosing: Element[] | null = null;
	for (
		let current = node;
		current !== runHead && flatParentElement(current);
		current = flatParentElement(current)!
	) {
		const parent = flatParentElement(current)!;
		if (parent === container) {
			break;
		}
		if (establishesIndependentFormattingContext(parent)) {
			(enclosing ??= []).push(parent);
		}
	}
	for (let depth = (enclosing?.length ?? 0) - 1; depth >= 0; depth--) {
		const parent = enclosing![depth];
		// A text control's windowed value shifts its content by its own
		// scroll, so the caret stays in view, independent of whether its
		// segment is found below.
		accumulatedOffsetX -= getScrollOffset(parent as Element, "left");
		accumulatedOffsetY -= getScrollOffset(parent as Element, "top");
		const hop = findInlineBlockSegment(currentBreakResult, parent);
		if (hop === null) {
			continue;
		}
		// To the CONTENT edge. Border and padding occupy cells.
		const {line, segment, leaf} = hop;
		accumulatedOffsetX +=
			(parent === runHead && headsOwnBox
				? 0
				: getLineStart(alignContainer, currentBreakResult, line) +
					currentBreakResult.getX(segment)) +
			leaf.boxModel.paddingLeft +
			leaf.boxModel.borderLeftWidth;
		accumulatedOffsetY +=
			currentBreakResult.getY(line) +
			currentBreakResult.getDY(segment) +
			leaf.boxModel.paddingTop +
			leaf.boxModel.borderTopWidth;
		if (leaf.breakResult) {
			currentBreakResult = leaf.breakResult;
			alignContainer = parent;
		}
	}

	containerX += accumulatedOffsetX;
	containerY += accumulatedOffsetY;
	breakResult = currentBreakResult;

	const shift = getRunShift(layout, node, layoutNode);
	containerX += shift.x;
	containerY += shift.y;

	// Without the index every text node's lookup scanned every segment of
	// its run. Painting a run of N boxes cost O(N^2) segment visits per
	// frame.
	const index = getBreakResultTextIndex(layout, breakResult);

	// The fragments in line order, and in run order on a line. A text
	// node's own entries are usually in that order already.
	let entries: TextFragmentEntry[];
	if (getNodeType(node) === node.TEXT_NODE || isLineBreak(node)) {
		const own = index.get(node);
		if (own === undefined) {
			return [];
		}
		entries = own;
		for (let i = 1; i < own.length; i++) {
			if (compareFragmentEntries(own[i - 1], own[i]) > 0) {
				entries = own.slice().sort(compareFragmentEntries);
				break;
			}
		}
	} else {
		const targetTextNodes = new Set<Node>();
		targetTextNodes.add(node);
		for (
			let found = flowNext(node, node, false);
			found !== null;
			found = flowNext(found, node, false)
		) {
			if (
				getNodeType(found) === found.TEXT_NODE ||
				getNodeType(found) === found.ELEMENT_NODE
			) {
				targetTextNodes.add(found);
			}
		}
		entries = [];
		for (const textNode of targetTextNodes) {
			const own = index.get(textNode);
			if (own !== undefined) {
				for (let i = 0; i < own.length; i++) {
					entries.push(own[i]);
				}
			}
		}
		entries.sort(compareFragmentEntries);
	}

	const rectTexts: RectText[] = [];
	for (let start = 0; start < entries.length;) {
		const lineIndex = entries[start].line;
		let end = start + 1;
		while (end < entries.length && entries[end].line === lineIndex) {
			end++;
		}
		let minX = Infinity;
		let maxX = -Infinity;
		let first: TextFragmentEntry | null = null;
		let last: TextFragmentEntry | null = null;
		for (let i = start; i < end; i++) {
			const targetText = entries[i];
			let {x, width} = targetText;
			// The node's own margin is outside its box. A descendant's is
			// inside it.
			const edge = targetText.edge;
			if (edge !== undefined && edge.node === node) {
				const margin = Math.max(0, edge.margin);
				x += edge.side === "start" ? margin : 0;
				width = Math.max(0, width - margin);
			}
			minX = Math.min(minX, x);
			maxX = Math.max(maxX, x + width);
			if (edge === undefined) {
				first ??= targetText;
				last = targetText;
			}
		}
		first ??= entries[start];
		last ??= entries[end - 1];

		const lineStart = getLineStart(
			alignContainer,
			currentBreakResult,
			lineIndex,
		);

		rectTexts.push({
			rect: createLineRect(
				containerX + minX + lineStart,
				containerY +
					breakResult.getY(lineIndex) +
					breakResult.getTextTop(lineIndex),
				maxX - minX,
				1,
			),
			column: first.column,
			startOffset: first.startOffset,
			endOffset: last.endOffset,
			visualBase: first.visualBase,
		});
		start = end;
	}

	return rectTexts;
}

function compareFragmentEntries(
	a: TextFragmentEntry,
	b: TextFragmentEntry,
): number {
	return a.line - b.line || a.ord - b.ord;
}

function getDocumentContentHeight(engine: Layout): number {
	const bodyRect = engine.getRect(engine.rootElement.ownerDocument?.body);
	return Math.max(
		bodyRect ? Math.ceil(bodyRect.height) : 0,
		getDocumentOverflowBottom(engine),
	);
}

// The bottom of the viewport's scrollable overflow (css-overflow-3 §2.2):
// how far down the in-flow and absolutely positioned boxes reach, past
// the root's own box. A box that clips its content reaches no further
// than itself, and a fixed box moves with the viewport, not in it.
function getDocumentOverflowBottom(engine: Layout): number {
	const root = engine.nodeMap.get(engine.rootElement);
	const extent = root ? getStoredExtent(root) : undefined;
	return extent ? Math.ceil(root!.snappedTop + extent.overflowBottom) : 0;
}

function measureScrollExtent(
	layout: Layout,
	element: Element,
): {width: number; height: number} | null {
	const layoutNode = layout.nodeMap.get(element);
	if (!layoutNode) {
		return measureInlineScrollExtent(layout, element);
	}
	if (layoutNode.style.displayType === "none") {
		return null;
	}
	const border = layoutNode.style.border;
	const result = layoutNode.result;
	let right = 0;
	let bottom = 0;
	const extent = layoutNode.style.clipsOverflow
		? getStoredExtent(layoutNode)
		: undefined;
	if (extent !== undefined) {
		// The layout pass found it.
		if (extent.scroll === null) {
			return null;
		}
		({right, bottom} = extent.scroll);
	} else {
		if (layoutNode.measure !== null) {
			// Its own lines are its content.
			const lines = getMeasuredLines(layout, layoutNode);
			if (lines === undefined) {
				return null;
			}
			right = border.left + result.padding.left + lines.maxLineWidth;
			bottom = border.top + result.padding.top + lines.totalHeight;
		}
		for (const child of layoutNode.children) {
			// A display:none placeholder holds a stale layout.
			if (child.style.displayType === "none") {
				continue;
			}
			// One the last solve never reached has nothing to report.
			const reach = getStoredExtent(child);
			if (reach === undefined) {
				continue;
			}
			right = Math.max(right, child.snappedLeft + reach.overflowRight);
			bottom = Math.max(bottom, child.snappedTop + reach.overflowBottom);
		}
	}
	const clientWidth = getComputedWidth(layoutNode) - border.left - border.right;
	const clientHeight =
		getComputedHeight(layoutNode) - border.top - border.bottom;
	return {
		width: Math.round(
			Math.max(clientWidth, right - border.left + result.padding.right),
		),
		height: Math.round(
			Math.max(clientHeight, bottom - border.top + result.padding.bottom),
		),
	};
}

// The extent of a box that sits on a line, an inline-block among them, whose
// content is lines of its own or is laid out under a root of its own.
function measureInlineScrollExtent(
	layout: Layout,
	element: Element,
): {width: number; height: number} | null {
	const client = getContentBoxSize(layout, element);
	if (client === null || !isAtomicInline(getLayoutDisplay(element))) {
		return null;
	}
	let right = 0;
	let bottom = 0;
	const root = layout.boxes.get(element)?.independentFormattingContext;
	if (root) {
		for (const child of root.children) {
			const reach = child.style.displayType === "none"
				? undefined
				: getStoredExtent(child);
			if (reach !== undefined) {
				right = Math.max(right, child.snappedLeft + reach.overflowRight);
				bottom = Math.max(bottom, child.snappedTop + reach.overflowBottom);
			}
		}
	} else {
		const lines = findInlineBlock(layout, element)?.lines;
		if (lines === undefined) {
			return null;
		}
		right = lines.maxLineWidth;
		bottom = lines.totalHeight;
	}
	const box = getBoxModel(element);
	return {
		width: Math.round(
			Math.max(client.width, box.paddingLeft + right + box.paddingRight),
		),
		height: Math.round(
			Math.max(client.height, box.paddingTop + bottom + box.paddingBottom),
		),
	};
}

// The lines a measured node broke: an anonymous run's, or those of the
// element whose own box is the run.
function getMeasuredLines(layout: Layout, node: LayoutNode): Lines | undefined {
	const anonymous = layout.anonymousBoxes.get(node);
	if (anonymous !== undefined) {
		return anonymous.fragments ?? undefined;
	}
	return node.owner === null
		? undefined
		: runBreakResult(layout, node.owner as Node);
}

function getContentBoxSize(
	engine: Layout,
	element: Element,
): {width: number; height: number} | null {
	const rect = layoutRect(engine, element);
	if (!rect) {
		return null;
	}
	const box = getBoxModel(element);
	return {
		width: rect.width - box.borderLeftWidth - box.borderRightWidth,
		height: rect.height - box.borderTopWidth - box.borderBottomWidth,
	};
}

// html and body scroll the document itself: one viewport, however
// reached.
function isRootBox(element: Element): boolean {
	return isDocumentElement(element) || isBodyElement(element);
}

// Document-relative rects on both sides: the element wherever its
// current offsets put it, against the scroller's padding box.
// How far a scroll port moves to show [start, end) at the given place in
// [portStart, portEnd). "nearest" moves the least, and not at all when the
// span is already in view.
function getAlignmentDelta(
	start: number,
	end: number,
	portStart: number,
	portEnd: number,
	align: ScrollLogicalPosition,
): number {
	if (align === "start") {
		return start - portStart;
	}
	if (align === "end") {
		return end - portEnd;
	}
	if (align === "center") {
		return (start + end) / 2 - (portStart + portEnd) / 2;
	}
	// "nearest" (CSSOM View): a box that overhangs both edges stays put, and
	// one that overhangs one edge lines that edge up if it fits, or the
	// other edge if it does not.
	const fits = end - start <= portEnd - portStart;
	if (start < portStart && end > portEnd) {
		return 0;
	}
	if (start < portStart) {
		return fits ? start - portStart : end - portEnd;
	}
	if (end > portEnd) {
		return fits ? end - portEnd : start - portStart;
	}
	return 0;
}

// Innermost port first. Each scroll moves the target in every outer
// port's coordinates, so the rect is read again for each.
function revealRectInScrollPorts(
	engine: Layout,
	element: Element,
	getRect: () => DOMRect | null,
	block: ScrollLogicalPosition,
	inline: ScrollLogicalPosition,
): void {
	for (
		let ancestor = flatParentElement(element);
		ancestor && !isRootBox(ancestor);
		ancestor = flatParentElement(ancestor)
	) {
		if (isScrollContainer(ancestor)) {
			revealInPort(engine, getRect(), ancestor, block, inline);
		}
	}
}

function revealInPort(
	engine: Layout,
	rect: DOMRect | null,
	scroller: Element,
	block: ScrollLogicalPosition,
	inline: ScrollLogicalPosition,
): void {
	const scrollerRect = engine.getRect(scroller);
	if (!rect || !scrollerRect) {
		return;
	}
	const box = getBoxModel(scroller);
	const portTop = scrollerRect.top + (box.borderTopWidth || 0);
	const portBottom = scrollerRect.bottom - (box.borderBottomWidth || 0);
	const portLeft = scrollerRect.left + (box.borderLeftWidth || 0);
	const portRight = scrollerRect.right - (box.borderRightWidth || 0);
	const down = Math.round(
		getAlignmentDelta(rect.top, rect.bottom, portTop, portBottom, block),
	);
	// The offsets are cells here, and scrollTop is CSS pixels.
	if (down !== 0) {
		setScrollOffset(
			scroller,
			"top",
			scroller.scrollTop + pxFromCells(down, true, scroller),
		);
	}
	const across = Math.round(
		getAlignmentDelta(rect.left, rect.right, portLeft, portRight, inline),
	);
	if (across !== 0) {
		setScrollOffset(
			scroller,
			"left",
			scroller.scrollLeft + pxFromCells(across, false, scroller),
		);
	}
}

function isScrollingOverflow(overflow: string): boolean {
	return overflow === "auto" || overflow === "scroll" || overflow === "hidden";
}

// Whether either axis clips its content into a scroll port.
function isScrollContainer(element: Element): boolean {
	return isScrollingOverflow(getUsedOverflow(element, "x")) ||
		isScrollingOverflow(getUsedOverflow(element, "y"));
}
