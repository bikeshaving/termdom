import {evaluateMath, type MathExpression} from "./cssmath.ts";
import type * as CSSValues from "./cssvalues.ts";
import {defineDefaults} from "./defaults.ts";
import {defineFlags, getFlagBits} from "./flags.ts";

// `normal` means whatever the mode says, which is stretch for grid items and
// flex lines (css-align-3).
export type Align =
	"auto" |
	"flex-start" |
	"center" |
	"flex-end" |
	"stretch" |
	"baseline" |
	"space-between" |
	"space-around" |
	"space-evenly" |
	"normal";

export type Justify =
	"flex-start" |
	"center" |
	"flex-end" |
	"space-between" |
	"space-around" |
	"space-evenly" |
	"normal" |
	"stretch";

export type Wrap = "nowrap" | "wrap" | "wrap-reverse";

export type FlexDirection = "column" | "column-reverse" | "row" | "row-reverse";

export type Gutter = "column" | "row";

type DisplayType =
	"flex" |
	"none" |
	"block" |
	"table" |
	"table-row-group" |
	"table-header-group" |
	"table-footer-group" |
	"table-row" |
	"table-cell" |
	"table-caption" |
	"grid";

// `fixed` is contained by the viewport however deep it is, so no
// ancestor between may claim it. A fixed box some ancestor contains is
// given `absolute` instead. `sticky` flows as static does and is shifted
// only when its position is read.
export type PositionType =
	"static" | "relative" | "absolute" | "fixed" | "sticky";

function isOutOfFlowType(positionType: PositionType): boolean {
	return positionType === "absolute" || positionType === "fixed";
}

export function isContainingBlock(style: Style): boolean {
	return style.positionType !== "static" || style.containsPositioned;
}

export type FloatType = "none" | "left" | "right";

export type ClearType = "none" | "left" | "right" | "both";

export type AvailableSpace = "indefinite" | "definite" | "shrink-to-fit";

type Edges<T> = {left: T; top: T; right: T; bottom: T};

export type Edge = keyof Edges<unknown>;

// css-sizing-3 §5 keywords, stored beside a width of `auto` rather than
// as a unit of it, so min/max, percentages and flex arithmetic still
// read auto.
export type Sizing = "none" | "min-content" | "max-content" | "fit-content";

export interface Size {
	width: number;
	height: number;
	// For text: the whole columns its lines broke to, whether one ended
	// where nothing forced it to, and how many columns the widest takes.
	// Another place for the box matters only to text these say it would
	// break differently.
	columns?: number;
	wrapped?: boolean;
	lineColumns?: number;
	// The left edge text beside floats was measured at. The room a float leaves
	// is part of the width, and rounds by its own edges.
	floatLeft?: number;
	// Whether the content resolved a percentage against the width given,
	// so that measured at another request it would not be the same.
	widthDependent?: boolean;
}

// `placing` is true for the measurement that places the box and
// false for the sizing probes before it. Only the placing one may keep
// its line breaks.
// left is the absolute left edge of the content box, unrounded, as the
// box was last placed, so text can break against the whole columns it is
// drawn across. NaN before the box is first placed.
export type Measure = (
	this: LayoutNode,
	width: number,
	widthSpace: AvailableSpace,
	placing: boolean,
	left: number,
) => Size;

// The origin of CSS 2 §10.3.7's hypothetical box, in the containing
// block's border-box coordinates. Null means the containing block's
// alignment places it.
type StaticPosition = (
	containingBlock: LayoutNode,
	width: number,
	height: number,
) => {left: number; top: number; across: ContentAlign} | null;

// The padding box of a containing block that has no layout node of its
// own to lay the box out from, an inline-level one, in the border-box
// coordinates of the node that does. Null means that node is the block.
type ContainingArea = (node: LayoutNode) => PaddingArea | null;

type PaddingArea = {left: number; top: number; width: number; height: number};

// NaN is the undefined length everywhere below. 0 is a length.
const UNDEFINED_VALUE: CSSValues.Value = Object.freeze({
	unit: "undefined",
	value: NaN,
});
const AUTO_VALUE: CSSValues.Value = Object.freeze({unit: "auto", value: NaN});

// How far a transform moves a box, in cells plus a percentage of the box's
// own size along each axis.
export interface Translation {
	x: number;
	y: number;
	xPercent: number;
	yPercent: number;
}

export const NO_TRANSLATION: Translation = Object.freeze({
	x: 0,
	y: 0,
	xPercent: 0,
	yPercent: 0,
});

type Length =
	number |
	"auto" |
	{percentage: number; math?: MathExpression} |
	undefined |
	null;

export function resolveValue(
	value: CSSValues.Value,
	ownerSize: number,
): number {
	switch (value.unit) {
		case "cell":
			return value.value;
		case "percent":
			if (Number.isNaN(ownerSize)) {
				return NaN;
			}
			return value.math
				? evaluateMath(value.math, ownerSize)
				: (value.value * ownerSize) / 100;
		default:
			return NaN;
	}
}

function resolveMargin(value: CSSValues.Value, ownerWidth: number): number {
	if (value.unit === "auto") {
		return 0;
	}
	const resolved = resolveValue(value, ownerWidth);
	return !Number.isNaN(resolved) ? resolved : 0;
}

function isRow(axis: FlexDirection): boolean {
	return axis === "row" || axis === "row-reverse";
}

function isReverse(axis: FlexDirection): boolean {
	return (axis === "row-reverse" || axis === "column-reverse");
}

function getCrossAxis(axis: FlexDirection): FlexDirection {
	return isRow(axis) ? "column" : "row";
}

function getLeadingEdge(axis: FlexDirection): Edge {
	switch (axis) {
		case "row":
			return "left";
		case "row-reverse":
			return "right";
		case "column":
			return "top";
		default:
			return "bottom";
	}
}

function getTrailingEdge(axis: FlexDirection): Edge {
	switch (axis) {
		case "row":
			return "right";
		case "row-reverse":
			return "left";
		case "column":
			return "bottom";
		default:
			return "top";
	}
}

export interface Style {
	// Whether any length is a percentage. Null while the style can change.
	percent: boolean | null;
	// The booleans below defineFlags holds, as bits.
	flags: number;
	flexDirection: FlexDirection;
	justifyContent: Justify;
	alignContent: Align;
	alignItems: Align;
	alignSelf: Align;
	positionType: PositionType;
	flexWrap: Wrap;
	displayType: DisplayType;
	// Whether the box clips what overflows it, so its scrollable overflow
	// stops at its own edges (css-overflow-3 §2.2).
	clipsOverflow: boolean;
	// Whether the box is a scroll container: an axis hidden, auto or scroll.
	scrollContainer: boolean;
	// Whether a static box contains its positioned descendants anyway, as
	// containment, a transform or a filter makes it.
	containsPositioned: boolean;
	// Where a transform draws the box, away from where layout put it. The
	// box and what it holds paint and take pointer events there, and
	// nothing around them moves.
	translate: Translation;

	gap: {column: number; row: number};

	// A flex container reads neither. Its inline axis is justify-content's
	// (css-align-3 §6). Grid only.
	justifyItems: Align;
	justifySelf: Align;

	gridTemplateColumns: CSSValues.TrackList;
	gridTemplateRows: CSSValues.TrackList;
	gridTemplateAreas: CSSValues.GridAreaMap | null;
	gridAutoColumns: CSSValues.TrackSize[];
	gridAutoRows: CSSValues.TrackSize[];

	gridAutoFlowColumn: boolean;
	gridAutoFlowDense: boolean;

	gridRowStart: CSSValues.GridPlacement;
	gridRowEnd: CSSValues.GridPlacement;
	gridColumnStart: CSSValues.GridPlacement;
	gridColumnEnd: CSSValues.GridPlacement;

	colSpan: number;
	rowSpan: number;
	borderCollapse: boolean;
	tableLayoutFixed: boolean;
	// A caption below its table's grid (caption-side: bottom).
	captionBelow: boolean;
	// A <col> or <colgroup>, which gives its columns a width and has no box.
	tableColumn: boolean;

	// Children's margins are contained. None collapses through this box's
	// edges (css2 §8.3.1, §9.4.1).
	blockFormattingContext: boolean;

	// The side a floated box floats to, and the sides a box clears.
	floatType: FloatType;
	clearType: ClearType;

	flexGrow: number;
	order: number;
	flexShrink: number;
	flexBasis: CSSValues.Value;
	basisSizing: Sizing;

	margin: Edges<CSSValues.Value>;
	position: Edges<CSSValues.Value>;
	padding: Edges<CSSValues.Value>;
	border: Edges<number>;
	// Padding and border the node's measure counts in the size it returns,
	// which the node holds none of. They floor the box's size on each axis,
	// as its own padding and border would, and take no space inside it.
	measuredEdgesRow: number;
	measuredEdgesColumn: number;
	// The row equal padding above and below loses to rounding, which a box
	// taller than one row inside gets back.
	paddingRemainder: number;

	width: CSSValues.Value;
	widthSizing: Sizing;
	height: CSSValues.Value;
	minWidth: CSSValues.Value;
	minHeight: CSSValues.Value;
	maxWidth: CSSValues.Value;
	maxHeight: CSSValues.Value;

	// width / height in cells on both axes, so 1 makes a 10-wide box 10
	// rows tall. NaN is auto.
	aspectRatio: number;
}

interface GridTracks {
	// Used track sizes in the implicit grid's order, which is what
	// getComputedStyle reports for grid-template-*.
	columns: number[];
	rows: number[];
	// How many of those tracks are before the explicit grid's first line.
	columnOffset: number;
	rowOffset: number;
}

// The margins escaping a box's top and bottom edges, each stored as its
// largest positive and most negative member (css2 §8.3.1). The block
// container above reads them to place the box.
interface MarginCollapse {
	readonly topPositive: number;
	readonly topNegative: number;
	readonly bottomPositive: number;
	readonly bottomNegative: number;
	// Whether the box has no height and nothing at either vertical edge. Its
	// neighbours' margins pass through it (css2 §8.3.1).
	readonly through: boolean;
}

const NO_EDGES: Readonly<Edges<number>> = Object.freeze({
	left: 0,
	top: 0,
	right: 0,
	bottom: 0,
});

const NO_COLLAPSE: MarginCollapse = Object.freeze({
	topPositive: 0,
	topNegative: 0,
	bottomPositive: 0,
	bottomNegative: 0,
	through: false,
});

class LayoutResult {
	declare left: number;
	declare top: number;
	declare width: number;
	declare height: number;
	// NO_EDGES for the many boxes with none.
	declare margin: Readonly<Edges<number>>;
	declare padding: Readonly<Edges<number>>;
	declare computedFlexBasis: number;

	// css-flexbox-1 §4.5, along the parent's main axis.
	declare automaticMinimumSize: number;

	// Null when not a grid container.
	declare grid: GridTracks | null;

	// NO_COLLAPSE for the many boxes nothing escapes.
	declare collapse: MarginCollapse;

	// The margins that go with each cached result, in the order of the cache's
	// entries. Null when nothing escapes under any of them.
	declare collapses: MarginCollapse[] | null;

	constructor() {
		this.left = 0;
		this.top = 0;
		this.width = NaN;
		this.height = NaN;
		this.margin = NO_EDGES;
		this.padding = NO_EDGES;
	}
}

defineDefaults(LayoutResult, {
	computedFlexBasis: NaN,
	automaticMinimumSize: NaN,
	grid: null,
	collapse: NO_COLLAPSE,
	collapses: null,
});

// Returns `last` if it holds the same edges.
function getEdges(
	left: number,
	top: number,
	right: number,
	bottom: number,
	last: Readonly<Edges<number>>,
): Readonly<Edges<number>> {
	if (left === 0 && top === 0 && right === 0 && bottom === 0) {
		return NO_EDGES;
	}
	return last.left === left &&
		last.top === top &&
			last.right === right &&
		last.bottom === bottom
		? last
		: {left, top, right, bottom};
}

// A node's cached results, a block of entries in its pool. The first is
// the full layout's, and the sizing results follow, by slot and oldest
// first within one.
const ENTRY = 9;
const AVAILABLE_WIDTH = 0;
const AVAILABLE_HEIGHT = 1;
const WIDTH_SPACE = 2;
const HEIGHT_SPACE = 3;
const OWNER_WIDTH = 4;
const OWNER_HEIGHT = 5;
const WIDTH = 6;
const HEIGHT = 7;
const SLOT = 8;
// The full layout's entry has no slot, and counts the sizing results here.
const SIZE_COUNT = SLOT;

const INDEFINITE = 0;
const DEFINITE = 1;
const SHRINK_TO_FIT = 2;
// Of the first entry, before the node is placed.
const NOT_PLACED = -1;

const MIN_POOL = 256;

// The cached results of every node of one document, in one array. Blocks
// are taken from the end. When the array fills, it grows by half, unless a
// quarter of it is known to be dead or it has grown well past what was live
// when it was last compacted. Then the blocks of the nodes the document can
// still reach are copied into a fresh one, which drops the blocks of nodes
// that are gone or outgrew theirs. A node the walk misses loses its results,
// which costs a measurement and never a wrong answer.
export class CachePool {
	data: Float64Array;
	used: number;
	dead: number;
	live: number;
	generation: number;
	liveNodes: (() => Iterable<LayoutNode>) | null;

	constructor(liveNodes: (() => Iterable<LayoutNode>) | null = null) {
		this.data = new Float64Array(ENTRY * MIN_POOL);
		this.used = 0;
		this.dead = 0;
		this.live = 0;
		this.generation = 0;
		this.liveNodes = liveNodes;
	}
}

const sharedPool = new CachePool();

function hasCache(node: LayoutNode): boolean {
	return (
		node.cacheCapacity > 0 && node.cacheGeneration === node.pool.generation
	);
}

function getCachedSizeCount(node: LayoutNode): number {
	return hasCache(node) ? node.pool.data[node.cacheAt * ENTRY + SIZE_COUNT] : 0;
}

function dropCachedResults(node: LayoutNode): void {
	node.hasCachedLayout = false;
	node.forgotAnswer = false;
	if (hasCache(node)) {
		clearEntries(node);
	}
}

function clearEntries(node: LayoutNode): void {
	const at = node.cacheAt * ENTRY;
	node.pool.data[at + SIZE_COUNT] = 0;
	node.pool.data[at + WIDTH_SPACE] = NOT_PLACED;
	if (node.result.collapses !== null) {
		node.result.collapses = null;
	}
}

// Keeps the node's margins with the cache entry about to be written at
// `index`, which takes the place of `replaced` entries.
function keepCollapse(node: LayoutNode, index: number, replaced: 0 | 1): void {
	const {result} = node;
	if (result.collapses === null) {
		if (result.collapse === NO_COLLAPSE) {
			return;
		}
		result.collapses =
			new Array<MarginCollapse>(getCachedSizeCount(node) + 1).fill(NO_COLLAPSE);
	}
	result.collapses.splice(index, replaced, result.collapse);
}

function isSameCollapse(a: MarginCollapse, b: MarginCollapse): boolean {
	return a === b || (
		a.topPositive === b.topPositive &&
		a.topNegative === b.topNegative &&
		a.bottomPositive === b.bottomPositive &&
		a.bottomNegative === b.bottomNegative &&
		a.through === b.through
	);
}

function compactPool(pool: CachePool, needed: number): void {
	const old = pool.data;
	const previous = pool.generation;
	const live: LayoutNode[] = [];
	let entries = 0;
	for (const node of pool.liveNodes?.() ?? []) {
		if (
			node.pool === pool &&
			node.cacheCapacity > 0 &&
			node.cacheGeneration === previous
		) {
			node.cacheGeneration = previous + 1;
			live.push(node);
			entries += node.cacheCapacity;
		}
	}
	const capacity = Math.max(MIN_POOL, Math.ceil(1.5 * (entries + needed)));
	const data = new Float64Array(capacity * ENTRY);
	let used = 0;
	for (const node of live) {
		data.set(
			old.subarray(
				node.cacheAt * ENTRY,
				(node.cacheAt + node.cacheCapacity) * ENTRY,
			),
			used * ENTRY,
		);
		node.cacheAt = used;
		used += node.cacheCapacity;
	}
	pool.data = data;
	pool.used = used;
	pool.dead = 0;
	pool.live = used;
	pool.generation = previous + 1;
}

function growPool(pool: CachePool, needed: number): void {
	if (pool.dead * 4 >= pool.used || pool.used > 2 * pool.live + 1024) {
		compactPool(pool, needed);
		return;
	}
	const grown = new Float64Array(ENTRY * Math.ceil(1.5 * (pool.used + needed)));
	grown.set(pool.data);
	pool.data = grown;
}

/** Gives the node's block back to its pool. */
export function releaseCache(node: LayoutNode): void {
	if (hasCache(node)) {
		node.pool.dead += node.cacheCapacity;
	}
	node.cacheCapacity = 0;
}

// Gives the node a block of at least `entries` entries, carrying over the
// results it holds.
function reserveCache(node: LayoutNode, entries: number): void {
	if (hasCache(node) && node.cacheCapacity >= entries) {
		return;
	}
	const pool = node.pool;
	const capacity = Math.max(
		entries,
		Math.ceil((hasCache(node) ? node.cacheCapacity : 0) * 1.5),
	);
	if ((pool.used + capacity) * ENTRY > pool.data.length) {
		growPool(pool, capacity);
	}
	const at = pool.used;
	pool.used += capacity;
	if (hasCache(node)) {
		pool.data.copyWithin(
			at * ENTRY,
			node.cacheAt * ENTRY,
			(node.cacheAt + node.cacheCapacity) * ENTRY,
		);
		pool.dead += node.cacheCapacity;
	} else {
		node.hasCachedLayout = false;
		node.forgotAnswer ||= node.cacheCapacity > 0;
	}
	const kept = hasCache(node);
	node.cacheAt = at;
	node.cacheCapacity = capacity;
	node.cacheGeneration = pool.generation;
	if (!kept) {
		clearEntries(node);
	}
}

function getSpaceCode(space: AvailableSpace): number {
	return space === "indefinite"
		? INDEFINITE
		: space === "definite" ? DEFINITE : SHRINK_TO_FIT;
}

// Undefined constraints are NaN, and NaN !== NaN.
function isSameConstraint(a: number, b: number): boolean {
	return a === b || (Number.isNaN(a) && Number.isNaN(b));
}

function isMatchingConstraints(
	cache: Float64Array,
	at: number,
	availableWidth: number,
	availableHeight: number,
	widthSpace: number,
	heightSpace: number,
	ownerWidth: number,
	ownerHeight: number,
	ownerFree: boolean,
): boolean {
	return (
		cache[at + WIDTH_SPACE] === widthSpace &&
		cache[at + HEIGHT_SPACE] === heightSpace &&
		isSameConstraint(cache[at + AVAILABLE_WIDTH], availableWidth) &&
		isSameConstraint(cache[at + AVAILABLE_HEIGHT], availableHeight) &&
		(ownerFree ||
			(isSameConstraint(cache[at + OWNER_WIDTH], ownerWidth) &&
				isSameConstraint(cache[at + OWNER_HEIGHT], ownerHeight)))
	);
}

const LENGTH_FIELDS = [
	"flexBasis",
	"width",
	"height",
	"minWidth",
	"minHeight",
	"maxWidth",
	"maxHeight",
] as const;

const EDGE_FIELDS = ["margin", "position", "padding"] as const;

// Track lists nest their lengths, so they are walked, and only a grid
// container's are read.
const TRACK_FIELDS = [
	"gridTemplateColumns",
	"gridTemplateRows",
	"gridAutoColumns",
	"gridAutoRows",
] as const;

function hasPercent(value: unknown, depth: number): boolean {
	if (typeof value !== "object" || value === null || depth > 3) {
		return false;
	}
	if ((value as {unit?: unknown}).unit === "percent") {
		return true;
	}
	for (const key in value) {
		if (hasPercent((value as Record<string, unknown>)[key], depth + 1)) {
			return true;
		}
	}
	return false;
}

// Whether a style resolves any length against the owner: a percentage
// anywhere in it. Only the fields that hold lengths are looked in.
function usesPercent(style: Style): boolean {
	return style.percent ?? hasPercentLength(style);
}

function hasPercentLength(style: Style): boolean {
	return (
		LENGTH_FIELDS.some((field) => style[field].unit === "percent") ||
			EDGE_FIELDS.some((field) => {
				const {left, top, right, bottom} = style[field];
				return left.unit === "percent" ||
					top.unit === "percent" ||
					right.unit === "percent" ||
					bottom.unit === "percent";
			}) ||
			(style.displayType === "grid" &&
				TRACK_FIELDS.some((field) => hasPercent(style[field], 1)))
	);
}

// A block or flex box is its children's owner, so only its own style reads
// the one it has. A grid or a table hands its owner on.
function isOwnerFree(node: LayoutNode): boolean {
	if (usesPercent(node.style)) {
		return false;
	}
	const {displayType} = node.style;
	if (displayType === "block" || displayType === "flex") {
		return true;
	}
	const children = node.children;
	for (let index = 0; index < children.length; index++) {
		const child = children[index];
		if (!child.ownerFree || isOutOfFlowType(child.style.positionType)) {
			return false;
		}
	}
	return true;
}

// The cache reuse rules, after Yoga. Beyond an identical request, a
// cached size satisfies a `definite` request of that same size, a
// `shrink-to-fit` bound over an unbounded result that fits it, and a tighter
// `shrink-to-fit` bound the result still fits. Sizing only. A full layout
// placed children against its request.
function isCachedSizeValid(
	cachedSpace: number,
	cachedAvailable: number,
	cachedComputed: number,
	mode: number,
	available: number,
): boolean {
	if (cachedSpace === mode && isSameConstraint(cachedAvailable, available)) {
		return true;
	}
	// A size measured under a narrower request than it came out at broke its
	// lines for that request, and at its own width they would break fewer.
	if (
		mode === DEFINITE &&
		available === cachedComputed &&
		(cachedSpace === INDEFINITE || !(cachedAvailable < cachedComputed))
	) {
		return true;
	}
	if (mode === SHRINK_TO_FIT) {
		if (cachedSpace === INDEFINITE) {
			return cachedComputed <= available;
		}
		if (cachedSpace === SHRINK_TO_FIT) {
			return cachedAvailable > available && cachedComputed <= available;
		}
	}
	return false;
}

// Text breaks into the same lines at any width between the widest line
// it broke into and the bound it broke against, since each line ended at
// a word that did not fit the bound. So a measured box's size under such
// a bound, or with none, gives its height at a definite width in that
// range, and the definite width is its own.
// A box whose cached width is the width its text broke to. A replaced box
// scales with the width it is given, and a max-width can cut the cached
// width below the width the text broke at.
function isTextBrokenAtItsWidth(node: LayoutNode): boolean {
	return node.measure !== null &&
		node.measuresText &&
		node.style.maxWidth.unit === "undefined";
}

function isSameBreakWidth(
	cachedSpace: number,
	cachedAvailable: number,
	cachedComputed: number,
	mode: number,
	available: number,
): boolean {
	if (mode !== DEFINITE || available < cachedComputed) {
		return false;
	}
	return cachedSpace === INDEFINITE ||
		(cachedSpace === SHRINK_TO_FIT && available <= cachedAvailable);
}

function isMinContent(mode: AvailableSpace, available: number): boolean {
	return mode === "shrink-to-fit" && available === 0;
}

// Set while boxes are laid out only for their width, as a table finds its
// columns and a shrink-to-fit block its widest child. No height is read
// then, so a block or a table stops once it knows its width, and what is
// cached under it carries no height.
let widthOnly = false;

// What a size laid out for its width alone has for a height.
const NO_HEIGHT = -1;

// Where FloatContext.place put the last float: its margin box's left and
// top in the context.
let placedLeft = 0;
let placedTop = 0;

// The floats beside the run being measured.
let lineFloats: LineFloats | null = null;

// Where placeFloat and placeBesideFloats put a box: its border box's
// left and top in the content box of the block that holds it.
let floatLeftOut = NaN;
let floatTopOut = 0;

// The block formatting context the next layoutNode lays its box out in,
// for a block or a run that joins its parent's, and where the box's
// border box is in the context's coordinates. Taken by that call alone.
let pendingFloatRoot: LayoutNode | null = null;
let pendingFloatLeft = 0;
let pendingFloatTop = 0;

function isReachedByFloats(): boolean {
	const floats = pendingFloatRoot === null ? null : pendingFloatRoot.floats;
	return floats !== null && floats.count > 0 && floats.lowest > pendingFloatTop;
}

// The same for the block or run layoutNodeImpl is laying out, read and
// cleared as its layout begins.
let activeFloatRoot: LayoutNode | null = null;
let takenFloatRoot: LayoutNode | null = null;
let activeFloatLeft = 0;
let activeFloatTop = 0;

// Whether the layout in progress skipped a height somewhere below the
// node it is laying out. A node with nothing skipped under it has a real
// height, probe or not, and caches it.
let heightSkipped = false;

// What a probe skips is what it was asked not to find, and the box that
// asked reads only its width.
function measureBlockChildWidth(
	child: LayoutNode,
	innerWidth: number,
	innerHeight: number,
): void {
	const outer = widthOnly;
	const skippedAbove = heightSkipped;
	widthOnly = true;
	try {
		layoutBlockChild(child, innerWidth, false, NaN, innerHeight, false);
	} finally {
		widthOnly = outer;
		heightSkipped = skippedAbove;
	}
}

function measureCellWidth(
	cell: LayoutNode,
	minContent: boolean,
	ownerWidth: number,
	ownerHeight: number,
): void {
	const outer = widthOnly;
	const skippedAbove = heightSkipped;
	widthOnly = true;
	try {
		layoutNode(
			cell,
			minContent ? 0 : NaN,
			NaN,
			minContent ? "shrink-to-fit" : "indefinite",
			"indefinite",
			ownerWidth,
			ownerHeight,
			false,
		);
	} finally {
		widthOnly = outer;
		heightSkipped = skippedAbove;
	}
}

// Answers kept per query shape. A table measures what it holds at every
// width its parent tries, and a nested table at every width each of those
// gives it.
const CACHE_SLOT_DEPTH = 4;

// One cache slot per query shape, after Taffy, so the probes one pass makes
// of a child (min-content, max-content, fixed) never evict each other. A
// slot holds the last CACHE_SLOT_DEPTH answers, oldest first.
function getCacheSlot(
	availableWidth: number,
	availableHeight: number,
	widthSpace: AvailableSpace,
	heightSpace: AvailableSpace,
): number {
	const knownWidth = widthSpace === "definite";
	const knownHeight = heightSpace === "definite";
	if (knownWidth && knownHeight) {
		return 0;
	}
	if (knownWidth) {
		return 1 + (isMinContent(heightSpace, availableHeight) ? 1 : 0);
	}
	if (knownHeight) {
		return 3 + (isMinContent(widthSpace, availableWidth) ? 1 : 0);
	}
	return (
		5 +
		(isMinContent(widthSpace, availableWidth) ? 2 : 0) +
		(isMinContent(heightSpace, availableHeight) ? 1 : 0)
	);
}

const NO_CHILDREN: LayoutNode[] = Object.freeze([]) as unknown as LayoutNode[];

const NODE_FLAGS = [
	"stale",
	"selfStale",
	"hasCachedLayout",
	"widthDependent",
	"ownerFree",
	"measuresText",
	"settled",
	"childrenPlaced",
	"movedSinceExtents",
	"keptChildren",
	"lostChild",
	"floatShaped",
	"holdsFloats",
	"forgotAnswer",
];
const NEW_NODE_FLAGS = getFlagBits(NODE_FLAGS, [
	"stale",
	"selfStale",
	"measuresText",
	"movedSinceExtents",
]);

export class LayoutNode {
	declare measureFn: Measure | null;
	// What the measure reads its box from, for a measure every node shares
	// rather than one each. Null once the layout stops measuring the node.
	declare measureSubject: object | null;
	declare staticPositionFn: StaticPosition | null;
	declare containingArea: ContainingArea | null;
	declare currentStyle: Style;
	// How many absolutely or fixed positioned boxes the subtree holds, this
	// one included, kept as boxes join, leave and change position. A search
	// for the boxes a container places skips a subtree that holds none.
	declare outOfFlowCount: number;
	// How many floats the subtree holds, this box included, kept as the
	// out-of-flow count is. A block with none, in a context with none
	// beside it, lays out as though floats did not exist.
	declare floatCount: number;

	declare result: LayoutResult;
	declare children: LayoutNode[];
	declare parent: LayoutNode | null;
	// The booleans below defineFlags holds, as bits.
	declare flags: number;
	declare stale: boolean;
	// Whether the node itself changed, rather than only something under it,
	// which leaves its stale ancestors' own requests and children as they
	// were.
	declare selfStale: boolean;

	// One sizing result per query shape (getCacheSlot), so a placing pass's
	// several probes of one child keep their own. `stale` invalidates both.
	// A block in the pool, none until a result is first cached. Clearing
	// keeps the block for the next results.
	declare pool: CachePool;
	declare cacheAt: number;
	declare cacheCapacity: number;
	declare cacheGeneration: number;
	declare hasCachedLayout: boolean;

	// Whether the subtree's size depends on the width it is offered other
	// than through where its lines break: a percentage that resolves
	// against it, or that an unbounded probe takes as auto. Such a size is
	// reused only for the request it answered.
	declare widthDependent: boolean;

	// A baseline-aligned table cell's content moves down this far, to its
	// row's baseline. Set by the table before the cell is placed.
	declare cellBaselineShift: number;
	// Whether nothing in the subtree resolves a percentage against the
	// owner's size, so a cached result holds whatever that size is. Set by
	// a full layout, and false until one.
	declare ownerFree: boolean;

	// Null for a node no DOM node owns: an anonymous run, an independent
	// formatting context, the viewport. Stored on the node rather than in a map
	// because it is read during paint culling and every child sweep, and a node
	// that left the tree cannot go stale.
	declare owner: object | null;

	// Whether the measure lays out text, whose trailing edge rounds up so
	// it never gets less room than it measured. A replaced box fills the
	// width it is given, and rounds both edges as a block does.
	declare measuresText: boolean;

	// Whether roundToGrid has placed the children from the node's current raw
	// position since the node was last laid out. Their rounded results stand
	// while it has.
	declare childrenPlaced: boolean;
	// Whether the last roundToGrid left the children as they were.
	declare settled: boolean;
	// Whether a roundToGrid since the last paint extents moved the box. A
	// solve rounds more than once, and a later pass finds settled what an
	// earlier one moved, so the extents read this, which only they clear.
	declare movedSinceExtents: boolean;
	// The box's place in its parent and its size in whole cells, which
	// roundToGrid writes from result and nothing else does. Layout reads
	// only result, which only layout writes, so no value it reads was ever
	// rounded. rawAbsoluteLeft sums result's left edges down from the root:
	// the text in a box breaks against the columns it says the box is drawn
	// across.
	declare snappedLeft: number;
	declare snappedTop: number;
	declare snappedWidth: number;
	declare snappedHeight: number;
	declare rawAbsoluteLeft: number;
	declare rawAbsoluteTop: number;
	// Whether the last layout of a block laid out only its stale children
	// and left the rest where they were, so rounding visits those alone.
	declare keptChildren: boolean;
	// Whether an answer it gave since it was last laid out again is no longer
	// in its cache.
	declare forgotAnswer: boolean;
	// What the last measure broke the box's text to: the width it was
	// given, and the Size fields that say whether another edge would break
	// it differently.
	declare measuredWidth: number;
	declare measured: Size | null;
	// Whether a child left since the last paint extents, whose rows then
	// show nothing it painted.
	declare lostChild: boolean;
	// Those children, some of which can be back.
	declare lostChildren: LayoutNode[] | null;
	// The rows the box paints and where its overflow reaches, as the last
	// paint extents found them. Layout's to read and write.
	declare extent: object | undefined;
	// What the box was last styled with. Layout's to read and write.
	declare styling: object | null;
	// Called when the tree this node roots goes stale. The root of a box's
	// own formatting context tells the box, whose measure lays it out.
	declare onStale: (() => void) | null;
	// The floats of the block formatting context this box roots, from the
	// first one placed in it.
	declare floats: FloatContext | null;
	// Whether the last layout met floats of the context around the box, or
	// placed floats in it. Neither is in what the cache is keyed by, so the
	// box answers from no cache until a layout finds it clear of both, except
	// as floatShape allows.
	declare floatShaped: boolean;
	declare holdsFloats: boolean;
	// The floats beside the box in its placed layout, which stands while they
	// are the same. Null when it can't be kept that way: the box holds a
	// float, clears one, or reads the rows above its top.
	declare floatShape: FloatShape | null;

	constructor(pool: CachePool = sharedPool) {
		this.flags = NEW_NODE_FLAGS;
		this.children = NO_CHILDREN;
		this.parent = null;
		this.pool = pool;
		this.cacheAt = 0;
		this.cacheCapacity = 0;
		this.cacheGeneration = 0;
		this.owner = null;
		this.snappedLeft = 0;
		this.snappedTop = 0;
		this.snappedWidth = 0;
		this.snappedHeight = 0;
		this.rawAbsoluteLeft = NaN;
		this.rawAbsoluteTop = NaN;
		this.extent = undefined;
		this.lostChildren = null;
		this.styling = null;
		this.currentStyle = getDefaultStyle();
		this.result = new LayoutResult();
	}

	// Replaced whole by a restyle or written in place, with invalidate()
	// after either. Only a replacement can change the position type.
	get style(): Style {
		return this.currentStyle;
	}

	// A child's size depends on what its parent lays it out as, a row in
	// a table or a box in a block, so another display drops what the
	// children kept.
	set style(style: Style) {
		const change =
			Number(isOutOfFlowType(style.positionType)) -
			Number(isOutOfFlowType(this.currentStyle.positionType));
		const relaid = style.displayType !== this.currentStyle.displayType;
		const floats =
			Number(style.floatType !== "none") -
			Number(this.currentStyle.floatType !== "none");
		this.currentStyle = style;
		if (change !== 0) {
			countOutOfFlow(this, change);
		}
		if (floats !== 0) {
			countFloats(this, floats);
		}
		if (relaid) {
			for (const child of this.children) {
				child.stale = true;
				child.selfStale = true;
			}
			this.invalidate();
		}
	}

	get holdsOutOfFlow(): boolean {
		return this.outOfFlowCount > 0;
	}

	get measure(): Measure | null {
		return this.measureFn;
	}

	set measure(fn: Measure | null) {
		this.measureFn = fn;
		this.invalidate();
	}

	get staticPosition(): StaticPosition | null {
		return this.staticPositionFn;
	}

	set staticPosition(fn: StaticPosition | null) {
		this.staticPositionFn = fn;
		this.invalidate();
	}

	removeChild(child: LayoutNode): void {
		const index = this.children.indexOf(child);
		if (index !== -1) {
			this.children.splice(index, 1);
			child.parent = null;
			this.lostChild = true;
			if (child.extent !== undefined) {
				(this.lostChildren ??= []).push(child);
			}
			this.selfStale = true;
			if (child.outOfFlowCount !== 0) {
				countOutOfFlow(this, -child.outOfFlowCount);
			}
			if (child.floatCount !== 0) {
				countFloats(this, -child.floatCount);
			}
			invalidateAncestors(this);
		}
	}

	invalidate(): void {
		this.stale = true;
		this.selfStale = true;
		invalidateAncestors(this);
	}

	performLayout(ownerWidth: number, ownerHeight: number): void {
		// A root laid out inside another's width probe, as an inline-block's
		// content is, keeps what it lays out, heights and all.
		const outer = widthOnly;
		const skippedAbove = heightSkipped;
		widthOnly = false;
		try {
			layOutRoot(this, ownerWidth, ownerHeight);
		} finally {
			widthOnly = outer;
			heightSkipped = skippedAbove;
		}
	}
}

// Few nodes hold these, so the rest read them here.
defineDefaults(LayoutNode, {
	measureFn: null,
	measureSubject: null,
	measuredWidth: NaN,
	measured: null,
	outOfFlowCount: 0,
	floatCount: 0,
	staticPositionFn: null,
	containingArea: null,
	cellBaselineShift: 0,
	onStale: null,
	floats: null,
	floatShape: null,
});

defineFlags(LayoutNode.prototype, NODE_FLAGS);

function layOutRoot(
	node: LayoutNode,
	ownerWidth: number,
	ownerHeight: number,
): void {
	const width = resolveValue(node.style.width, ownerWidth);
	const height = resolveValue(node.style.height, ownerHeight);

	let availableWidth = !Number.isNaN(width) ? width : ownerWidth;
	let widthSpace: AvailableSpace = !Number.isNaN(availableWidth)
		? "definite"
		: "indefinite";
	// A sizing keyword on a root turns the owner's width from the used
	// width into a probe: zero for min-content, a ceiling for fit-content,
	// and no request at all for max-content.
	if (Number.isNaN(width) && node.style.widthSizing !== "none") {
		if (node.style.widthSizing === "min-content") {
			availableWidth = 0;
			widthSpace = "shrink-to-fit";
		} else if (node.style.widthSizing === "max-content") {
			availableWidth = NaN;
			widthSpace = "indefinite";
		} else if (!Number.isNaN(availableWidth)) {
			widthSpace = "shrink-to-fit";
		}
	}
	const availableHeight = !Number.isNaN(height) ? height : ownerHeight;

	// Text measured at an edge it did not land on breaks again where it
	// landed. A box placed at a whole cell, as most are, never does.
	const heightSpace = !Number.isNaN(availableHeight)
		? "definite"
		: "indefinite";
	for (let pass = 0; pass < 3; pass++) {
		if (
			!node.stale ||
			!hasCache(node) ||
			!isMatchingConstraints(
				node.pool.data,
				node.cacheAt * ENTRY,
				availableWidth,
				availableHeight,
				getSpaceCode(widthSpace),
				getSpaceCode(heightSpace),
				ownerWidth,
				ownerHeight,
				false,
			) ||
			!settleStale(node)
		) {
			layoutNode(
				node,
				availableWidth,
				availableHeight,
				widthSpace,
				heightSpace,
				ownerWidth,
				ownerHeight,
				true,
			);
		}
		const misplaced: LayoutNode[] = [];
		roundToGrid(node, 0, 0, misplaced);
		if (misplaced.length === 0) {
			break;
		}
		if (pass < 2) {
			for (const box of misplaced) {
				box.invalidate();
			}
		}
	}
	node.stale = false;
	node.selfStale = false;
}

// What a node kept was for the parent it was laid out under.
export function insertChild(
	layoutNode: LayoutNode,
	child: LayoutNode,
	index: number,
): void {
	child.parent = layoutNode;
	child.stale = true;
	child.selfStale = true;
	layoutNode.selfStale = true;
	if (layoutNode.children === NO_CHILDREN) {
		layoutNode.children = [child];
	} else {
		layoutNode.children.splice(index, 0, child);
	}
	if (child.outOfFlowCount !== 0) {
		countOutOfFlow(layoutNode, child.outOfFlowCount);
	}
	if (child.floatCount !== 0) {
		countFloats(layoutNode, child.floatCount);
	}
	invalidateAncestors(layoutNode);
}

// Searches from the tail. Callers mostly ask about the child they just
// appended.
export function getChildIndex(
	layoutNode: LayoutNode,
	child: LayoutNode,
): number {
	return layoutNode.children.lastIndexOf(child);
}

export function getComputedGridTracks(
	layoutNode: LayoutNode,
	rows: boolean,
): {sizes: number[]; offset: number} | null {
	const {grid} = layoutNode.result;
	if (grid === null) {
		return null;
	}
	return rows
		? {sizes: grid.rows, offset: grid.rowOffset}
		: {sizes: grid.columns, offset: grid.columnOffset};
}

export function getComputedWidth(layoutNode: LayoutNode): number {
	return layoutNode.snappedWidth;
}

export function getComputedHeight(layoutNode: LayoutNode): number {
	return layoutNode.snappedHeight;
}

// The values and edge records nodes share. Most boxes have one of a few
// margins, paddings, insets, borders and gaps, nearly all zero or unset,
// and a node's style is never written once the node holds it. So a
// finished record's edges are swapped for one object per distinct set,
// where every part is itself shared: a number, or a value this table
// names. A record holding a one-off value keeps its own, which keeps the
// table to the sets actually in use. What is shared is frozen, so a write
// meant for one node throws rather than reaching every node that shares
// it.
const sharedIds = new WeakMap<object, number>();
let nextSharedId = 0;
const sharedRecords = new Map<string, object>();
// A page that animates a length makes a set of edges per frame. The table
// starts over past this, and the records nodes hold stay theirs.
const SHARED_RECORDS = 4096;
sharedIds.set(UNDEFINED_VALUE, ++nextSharedId);
sharedIds.set(AUTO_VALUE, ++nextSharedId);

// A style's values are never written to once built, so one object serves
// every node with the same whole number of cells or percent. Those are
// nearly all of them: a margin of 0, a padding of 1, a width of 50%.
const INTERNED_LIMIT = 1024;
const internedCells: CSSValues.Value[] = [];
const internedPercents: CSSValues.Value[] = [];

function internValue(
	interned: CSSValues.Value[],
	unit: CSSValues.Value["unit"],
	value: number,
): CSSValues.Value {
	if (!Number.isInteger(value) || value < 0 || value >= INTERNED_LIMIT) {
		return {unit, value};
	}
	let shared = interned[value];
	if (shared === undefined) {
		shared = Object.freeze({unit, value});
		interned[value] = shared;
		sharedIds.set(shared, ++nextSharedId);
	}
	return shared;
}

function getSharedKey(value: unknown): string | null {
	if (typeof value === "number") {
		return `${value}`;
	}
	const id = typeof value === "object" && value !== null
		? sharedIds.get(value)
		: undefined;
	return id === undefined ? null : `#${id}`;
}

// Siblings and cousins mostly style alike, a list's items or a table's
// cells, so a finished record is first checked against the last few
// shared of its kind, field by field, before it is keyed.
const RECENT_RECORDS = 16;
const recentRecords = new Map<string, {records: object[]; next: number}>();

function isSameRecord(a: object, b: object): boolean {
	for (const name in b) {
		if (
			!Object.is(
				(a as Record<string, unknown>)[name],
				(b as Record<string, unknown>)[name],
			)
		) {
			return false;
		}
	}
	return true;
}

function findRecentRecord<T extends object>(kind: string, record: T): T | null {
	const recent = recentRecords.get(kind);
	if (recent !== undefined) {
		for (let index = 0; index < recent.records.length; index++) {
			const candidate = recent.records[index];
			if (isSameRecord(candidate, record)) {
				return candidate as T;
			}
		}
	}
	return null;
}

function rememberRecentRecord(kind: string, record: object): void {
	let recent = recentRecords.get(kind);
	if (recent === undefined) {
		recent = {records: [], next: 0};
		recentRecords.set(kind, recent);
	}
	recent.records[recent.next] = record;
	recent.next = (recent.next + 1) % RECENT_RECORDS;
}

function shareRecord<T extends object>(kind: string, record: T): T {
	const recent = findRecentRecord(kind, record);
	if (recent !== null) {
		return recent;
	}
	let key = kind;
	for (const value of Object.values(record)) {
		const part = getSharedKey(value);
		if (part === null) {
			return record;
		}
		key += `,${part}`;
	}
	let shared = sharedRecords.get(key);
	if (shared === undefined) {
		if (sharedRecords.size >= SHARED_RECORDS) {
			sharedRecords.clear();
		}
		shared = Object.freeze(record);
		sharedRecords.set(key, shared);
	}
	rememberRecentRecord(kind, shared);
	return shared as T;
}

/** Shares a finished style's edge records with every style that has the same. */
function shareStyleEdges(style: Style): void {
	style.margin = shareRecord("margin", style.margin);
	style.padding = shareRecord("padding", style.padding);
	style.position = shareRecord("position", style.position);
	style.border = shareRecord("border", style.border);
	style.gap = shareRecord("gap", style.gap);
	style.translate = shareRecord("translate", style.translate);
}

export function toValue(input: Length): CSSValues.Value {
	if (input == null) {
		return UNDEFINED_VALUE;
	}
	if (typeof input === "object") {
		return input.math
			? {unit: "percent", value: 0, math: input.math}
			: internValue(internedPercents, "percent", input.percentage);
	}
	if (typeof input === "number") {
		return Number.isNaN(input)
			? UNDEFINED_VALUE
			: internValue(internedCells, "cell", input);
	}
	return AUTO_VALUE;
}

const AUTO_PLACEMENT: CSSValues.GridPlacement = Object.freeze({
	span: false,
	index: null,
	name: null,
});

/** The `auto` track size: the initial value of grid-auto-rows/columns. */
const AUTO_TRACK: CSSValues.TrackSize = Object.freeze({
	min: Object.freeze({kind: "auto"}),
	max: Object.freeze({kind: "auto"}),
});

const EMPTY_TRACK_LIST: CSSValues.TrackList = Object.freeze({
	parts: Object.freeze([]) as unknown as CSSValues.TrackList["parts"],
	endNames: Object.freeze([]) as unknown as CSSValues.TrackList["endNames"],
});

const AUTO_TRACKS: CSSValues.TrackSize[] =
	Object.freeze([AUTO_TRACK]) as unknown as CSSValues.TrackSize[];

// Browser defaults, not Yoga's: row direction, align-content stretch,
// flex-shrink 1.
export function createStyle(): Style {
	return new LayoutStyle();
}

class LayoutStyle {
	constructor() {
		this.flags = 0;
		this.flexDirection = "row";
		this.justifyContent = "flex-start";
		this.alignContent = "stretch";
		this.alignItems = "stretch";
		this.positionType = "relative";
		this.displayType = "flex";
		this.translate = NO_TRANSLATION;

		this.gap = {column: 0, row: 0};

		this.floatType = "none";
		this.clearType = "none";

		this.flexGrow = NaN;
		this.flexShrink = NaN;
		this.flexBasis = AUTO_VALUE;
		this.basisSizing = "none";

		this.margin = {
			left: UNDEFINED_VALUE,
			top: UNDEFINED_VALUE,
			right: UNDEFINED_VALUE,
			bottom: UNDEFINED_VALUE,
		};
		this.position = {
			left: UNDEFINED_VALUE,
			top: UNDEFINED_VALUE,
			right: UNDEFINED_VALUE,
			bottom: UNDEFINED_VALUE,
		};
		this.padding = {
			left: UNDEFINED_VALUE,
			top: UNDEFINED_VALUE,
			right: UNDEFINED_VALUE,
			bottom: UNDEFINED_VALUE,
		};
		this.border = {left: 0, top: 0, right: 0, bottom: 0};

		this.width = AUTO_VALUE;
		this.widthSizing = "none";
		this.height = AUTO_VALUE;
		this.minWidth = UNDEFINED_VALUE;
		this.minHeight = UNDEFINED_VALUE;
		this.maxWidth = UNDEFINED_VALUE;
		this.maxHeight = UNDEFINED_VALUE;
		this.percent = null;
	}
}

interface LayoutStyle extends Style {}

// Few styles change these, so the rest read them here.
const RARE_STYLES: Partial<Style> = {
	justifyItems: "normal",
	justifySelf: "auto",
	gridTemplateColumns: EMPTY_TRACK_LIST,
	gridTemplateRows: EMPTY_TRACK_LIST,
	gridTemplateAreas: null,
	gridAutoColumns: AUTO_TRACKS,
	gridAutoRows: AUTO_TRACKS,
	gridRowStart: AUTO_PLACEMENT,
	gridRowEnd: AUTO_PLACEMENT,
	gridColumnStart: AUTO_PLACEMENT,
	gridColumnEnd: AUTO_PLACEMENT,
	colSpan: 1,
	rowSpan: 1,
	order: 0,
	measuredEdgesRow: 0,
	measuredEdgesColumn: 0,
	paddingRemainder: 0,
	aspectRatio: NaN,
	alignSelf: "auto",
	flexWrap: "nowrap",
};
defineDefaults(LayoutStyle, RARE_STYLES);

defineFlags(LayoutStyle.prototype, [
	"clipsOverflow",
	"scrollContainer",
	"containsPositioned",
	"gridAutoFlowColumn",
	"gridAutoFlowDense",
	"borderCollapse",
	"tableLayoutFixed",
	"captionBelow",
	"tableColumn",
	"blockFormattingContext",
]);

const DEFAULT_STYLE: Style = createStyle();
shareStyleEdges(DEFAULT_STYLE);
DEFAULT_STYLE.percent = false;
Object.freeze(DEFAULT_STYLE);

function isSameNumber(a: number, b: number): boolean {
	return a === b || (Number.isNaN(a) && Number.isNaN(b));
}

function isSameStyle(a: Style, b: Style): boolean {
	return (
		a.displayType === b.displayType &&
		a.flags === b.flags &&
		a.width === b.width &&
		a.height === b.height &&
		a.positionType === b.positionType &&
		a.margin === b.margin &&
		a.padding === b.padding &&
		a.border === b.border &&
		a.measuredEdgesRow === b.measuredEdgesRow &&
		a.measuredEdgesColumn === b.measuredEdgesColumn &&
		a.paddingRemainder === b.paddingRemainder &&
		a.position === b.position &&
		a.gap === b.gap &&
		a.flexDirection === b.flexDirection &&
		a.justifyContent === b.justifyContent &&
		a.alignContent === b.alignContent &&
		a.alignItems === b.alignItems &&
		a.alignSelf === b.alignSelf &&
		a.flexWrap === b.flexWrap &&
		a.translate === b.translate &&
		a.justifyItems === b.justifyItems &&
		a.justifySelf === b.justifySelf &&
		a.gridTemplateColumns === b.gridTemplateColumns &&
		a.gridTemplateRows === b.gridTemplateRows &&
		a.gridTemplateAreas === b.gridTemplateAreas &&
		a.gridAutoColumns === b.gridAutoColumns &&
		a.gridAutoRows === b.gridAutoRows &&
		a.gridRowStart === b.gridRowStart &&
		a.gridRowEnd === b.gridRowEnd &&
		a.gridColumnStart === b.gridColumnStart &&
		a.gridColumnEnd === b.gridColumnEnd &&
		a.colSpan === b.colSpan &&
		a.rowSpan === b.rowSpan &&
		a.floatType === b.floatType &&
		a.clearType === b.clearType &&
		a.order === b.order &&
		a.flexBasis === b.flexBasis &&
		a.basisSizing === b.basisSizing &&
		a.widthSizing === b.widthSizing &&
		a.minWidth === b.minWidth &&
		a.minHeight === b.minHeight &&
		a.maxWidth === b.maxWidth &&
		a.maxHeight === b.maxHeight &&
		isSameNumber(a.flexGrow, b.flexGrow) &&
		isSameNumber(a.flexShrink, b.flexShrink) &&
		isSameNumber(a.aspectRatio, b.aspectRatio)
	);
}

/** A frozen style equal to the finished style, shared when one was recent. */
export function shareStyle(style: Style): Style {
	shareStyleEdges(style);
	const recent = recentRecords.get("style");
	if (recent !== undefined) {
		const records = recent.records as Style[];
		for (let index = 0; index < records.length; index++) {
			const candidate = records[index];
			if (isSameStyle(candidate, style)) {
				return candidate;
			}
		}
	}
	const shared = copyChanged(style);
	shared.percent = hasPercentLength(shared);
	Object.freeze(shared);
	rememberRecentRecord("style", shared);
	return shared;
}

// Copies a style without the rare fields that were set to their defaults.
function copyChanged(style: Style): Style {
	const copy = new LayoutStyle();
	for (const key of Object.keys(style)) {
		const name = key as keyof typeof RARE_STYLES;
		if (!(key in RARE_STYLES && Object.is(style[name], RARE_STYLES[name]))) {
			copy[name] = style[name] as never;
		}
	}
	return copy;
}

function getDefaultStyle(): Style {
	return DEFAULT_STYLE;
}

function clearCollapse(result: LayoutResult): void {
	if (result.collapse !== NO_COLLAPSE) {
		result.collapse = NO_COLLAPSE;
	}
}

function countFloats(start: LayoutNode, change: number): void {
	for (let node: LayoutNode | null = start; node; node = node.parent) {
		node.floatCount += change;
	}
}

function countOutOfFlow(start: LayoutNode, change: number): void {
	for (let node: LayoutNode | null = start; node; node = node.parent) {
		node.outOfFlowCount += change;
	}
}

function invalidateAncestors(start: LayoutNode): void {
	let node = start;
	for (;;) {
		node.stale = true;
		if (node.parent === null) {
			break;
		}
		node = node.parent;
	}
	node.onStale?.();
}

function resolveFlexGrow(node: LayoutNode): number {
	if (!node.parent) {
		return 0;
	}
	return !Number.isNaN(node.style.flexGrow) ? node.style.flexGrow : 0;
}

function resolveFlexShrink(node: LayoutNode): number {
	if (!node.parent) {
		return 0;
	}
	if (!Number.isNaN(node.style.flexShrink)) {
		return node.style.flexShrink;
	}
	return 1;
}

function resolveFlexBasis(
	node: LayoutNode,
	mainAxis: FlexDirection,
): CSSValues.Value {
	const basis = node.style.flexBasis;
	if (basis.unit !== "auto" && basis.unit !== "undefined") {
		return basis;
	}
	if (node.style.basisSizing !== "none") {
		return UNDEFINED_VALUE;
	}
	return isRow(mainAxis) ? node.style.width : node.style.height;
}

function getAlignSelf(parent: LayoutNode, child: LayoutNode): Align {
	const align = child.style.alignSelf === "auto"
		? parent.style.alignItems
		: child.style.alignSelf;
	// css-align-3 §4.2.
	return align === "normal" ? "stretch" : align;
}

// Whether a flex item fills its line across. Auto margins take that space
// instead, and a width keyword names a width of its own.
function stretchesAcross(node: LayoutNode, child: LayoutNode): boolean {
	if (getAlignSelf(node, child) !== "stretch") {
		return false;
	}
	const cross = getCrossAxis(node.style.flexDirection);
	const {margin, widthSizing} = child.style;
	return margin[getLeadingEdge(cross)].unit !== "auto" &&
		margin[getTrailingEdge(cross)].unit !== "auto" &&
		!(isRow(cross) && widthSizing !== "none");
}

// A cell grid has no font metrics, so a text run's baseline is the top
// of its first row. A box takes its first in-flow child's baseline
// (css-flexbox-1 §8.5), and an empty one its content edge. Not
// flex-start: leading border and padding push the first row down, and
// this compensates for them.
// Where a box's first line sits below its border edge, read from its
// styles alone, so a box only measured, and not yet placed, has one.
function getFirstLineOffset(node: LayoutNode, ownerWidth: number): number {
	const top = getEdgePaddingAndBorder(node, "top", ownerWidth);
	if (node.measure !== null) {
		return top;
	}
	for (const child of node.children) {
		if (
			child.style.displayType === "none" ||
			isOutOfFlowType(child.style.positionType)
		) {
			continue;
		}
		return (
			top +
			resolveMargin(child.style.margin.top, ownerWidth) +
			getFirstLineOffset(child, ownerWidth)
		);
	}
	return top;
}

function getBaselineWithinBorderBox(
	node: LayoutNode,
	ownerWidth: number,
): number {
	const contentTop = getEdgePaddingAndBorder(node, "top", ownerWidth);

	for (const child of node.children) {
		if (child.style.displayType === "none") {
			continue;
		}
		if (isOutOfFlowType(child.style.positionType)) {
			continue;
		}
		return child.result.top + getBaselineWithinBorderBox(child, ownerWidth);
	}

	return contentTop;
}

// The row gap separates rows, so it is the gap along the column axis,
// and vice versa.
function getAxisGap(node: LayoutNode, axis: FlexDirection): number {
	return isRow(axis) ? node.style.gap["column"] : node.style.gap["row"];
}

function getAxisMargin(
	node: LayoutNode,
	axis: FlexDirection,
	ownerWidth: number,
): number {
	return (
		resolveMargin(node.style.margin[getLeadingEdge(axis)], ownerWidth) +
		resolveMargin(node.style.margin[getTrailingEdge(axis)], ownerWidth)
	);
}

function getEdgePaddingAndBorder(
	node: LayoutNode,
	edge: Edge,
	ownerWidth: number,
): number {
	const padding = resolveValue(node.style.padding[edge], ownerWidth);
	return (
		(!Number.isNaN(padding) ? Math.max(padding, 0) : 0) +
		node.style.border[edge]
	);
}

function getAxisPaddingAndBorder(
	node: LayoutNode,
	axis: FlexDirection,
	ownerWidth: number,
): number {
	return (
		getEdgePaddingAndBorder(node, getLeadingEdge(axis), ownerWidth) +
		getEdgePaddingAndBorder(node, getTrailingEdge(axis), ownerWidth)
	);
}

function isStyleDimensionDefined(
	node: LayoutNode,
	axis: FlexDirection,
	ownerSize: number,
): boolean {
	const value = isRow(axis) ? node.style.width : node.style.height;
	if (value.unit === "auto" || value.unit === "undefined") {
		return false;
	}
	if (value.unit === "cell" && value.value < 0) {
		return false;
	}
	if (
		value.unit === "percent" && (value.value < 0 || Number.isNaN(ownerSize))
	) {
		return false;
	}
	return true;
}

function boundAxisWithinMinMax(
	node: LayoutNode,
	axis: FlexDirection,
	value: number,
	axisSize: number,
): number {
	const min = resolveValue(
		isRow(axis) ? node.style.minWidth : node.style.minHeight,
		axisSize,
	);
	const max = resolveValue(
		isRow(axis) ? node.style.maxWidth : node.style.maxHeight,
		axisSize,
	);

	let bounded = value;
	if (!Number.isNaN(max) && max >= 0 && bounded > max) {
		bounded = max;
	}
	if (!Number.isNaN(min) && min >= 0 && bounded < min) {
		bounded = min;
	}
	return bounded;
}

// Floored at padding+border. A box never goes below its own chrome.
function boundAxis(
	node: LayoutNode,
	axis: FlexDirection,
	value: number,
	axisSize: number,
	ownerWidth: number,
): number {
	const measuredEdges = isRow(axis)
		? node.style.measuredEdgesRow
		: node.style.measuredEdgesColumn;
	return Math.max(
		boundAxisWithinMinMax(node, axis, value, axisSize),
		getAxisPaddingAndBorder(node, axis, ownerWidth) + measuredEdges,
	);
}

function constrainMaxSizeForMode(
	node: LayoutNode,
	axis: FlexDirection,
	ownerAxisSize: number,
	ownerWidth: number,
	mode: {value: number; mode: AvailableSpace},
): void {
	const {style} = node;
	let max = resolveValue(
		isRow(axis) ? style.maxWidth : style.maxHeight,
		ownerAxisSize,
	);
	if (Number.isNaN(max)) {
		return;
	}
	const min = resolveValue(
		isRow(axis) ? style.minWidth : style.minHeight,
		ownerAxisSize,
	);
	max = (min > max ? min : max) + getAxisMargin(node, axis, ownerWidth);

	if (mode.mode === "definite" || mode.mode === "shrink-to-fit") {
		// A max caps the size without making it indefinite. Downgrading
		// `definite` to `shrink-to-fit` tells an empty box it is
		// shrink-wrapped, and it collapses to zero instead of taking the size
		// flex just resolved for it.
		mode.value = !Number.isNaN(mode.value) ? Math.min(mode.value, max) : max;
	} else {
		mode.value = max;
		mode.mode = "shrink-to-fit";
	}
}

function layoutWithinMax(
	child: LayoutNode,
	width: {value: number; mode: AvailableSpace},
	height: {value: number; mode: AvailableSpace},
	ownerWidth: number,
	ownerHeight: number,
	placing: boolean,
): void {
	constrainMaxSizeForMode(child, "row", ownerWidth, ownerWidth, width);
	constrainMaxSizeForMode(child, "column", ownerHeight, ownerWidth, height);
	layoutNode(
		child,
		width.value,
		height.value,
		width.mode,
		height.mode,
		ownerWidth,
		ownerHeight,
		placing,
	);
}

function resolveNodeMargins(node: LayoutNode, ownerWidth: number): void {
	const {margin} = node.style;
	node.result.margin = getEdges(
		resolveMargin(margin.left, ownerWidth),
		resolveMargin(margin.top, ownerWidth),
		resolveMargin(margin.right, ownerWidth),
		resolveMargin(margin.bottom, ownerWidth),
		node.result.margin,
	);
}

function setMeasuredWidth(
	node: LayoutNode,
	width: number,
	ownerWidth: number,
): void {
	node.result.width = boundAxis(node, "row", width, ownerWidth, ownerWidth);
	node.result.height = NO_HEIGHT;
	heightSkipped = true;
}

function setMeasuredSize(
	node: LayoutNode,
	width: number,
	height: number,
	ownerWidth: number,
	ownerHeight: number,
): void {
	node.result.width = boundAxis(node, "row", width, ownerWidth, ownerWidth);
	node.result.height = boundAxis(
		node,
		"column",
		height,
		ownerHeight,
		ownerWidth,
	);
}

function layoutMeasuredContent(
	node: LayoutNode,
	availableWidth: number,
	availableHeight: number,
	widthSpace: AvailableSpace,
	heightSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
	placing: boolean,
): void {
	const floatRoot = activeFloatRoot;
	const floatLeft = activeFloatLeft;
	const floatTop = activeFloatTop;
	activeFloatRoot = null;
	const paddingBorderRow = getAxisPaddingAndBorder(node, "row", ownerWidth);
	const paddingBorderColumn = getAxisPaddingAndBorder(
		node,
		"column",
		ownerWidth,
	);
	const marginRow = getAxisMargin(node, "row", ownerWidth);
	const marginColumn = getAxisMargin(node, "column", ownerWidth);

	const innerWidth = !Number.isNaN(availableWidth)
		? Math.max(0, availableWidth - marginRow - paddingBorderRow)
		: NaN;

	if (
		widthSpace === "definite" &&
		heightSpace === "definite" &&
		// Only on a sizing pass. The measure also breaks the text into the
		// lines that get painted, and skipping it on the placing pass left a
		// stretched item painting the lines of its last probe, the min-content
		// one.
		!placing
	) {
		setMeasuredSize(
			node,
			availableWidth - marginRow,
			availableHeight - marginColumn,
			ownerWidth,
			ownerHeight,
		);
		return;
	}

	// A max-width caps where the text breaks, whatever the request, as
	// constrainMaxSizeForMode caps it for the callers that call it. The
	// probes of grid tracks and table columns ask with no width at all, and
	// text broken wider than the box is drawn would come out a line short.
	let breakWidth = innerWidth;
	let breakSpace = widthSpace;
	const maxWidth = resolveValue(node.style.maxWidth, ownerWidth);
	if (!Number.isNaN(maxWidth) && maxWidth >= 0) {
		const maxInner = Math.max(0, maxWidth - paddingBorderRow);
		if (Number.isNaN(breakWidth)) {
			breakWidth = maxInner;
			breakSpace = "shrink-to-fit";
		} else if (breakWidth > maxInner) {
			breakWidth = maxInner;
		}
	}

	const floats = floatRoot === null ? null : floatRoot.floats;
	const outerLineFloats = lineFloats;
	lineFloats = floats !== null && floats.count > 0 && floats.lowest > floatTop
		? new LineFloats(
			floats,
			floatLeft + node.style.border.left + node.result.padding.left,
			floatTop + node.style.border.top + node.result.padding.top,
		)
		: null;
	let measured: Size;
	try {
		measured = node.measure!(
			breakWidth,
			breakSpace,
			placing,
			getContentLeft(node),
		);
	} finally {
		lineFloats = outerLineFloats;
	}
	// What the placed lines were measured at, which a probe leaves while
	// that layout stands.
	if (placing || !node.hasCachedLayout) {
		node.measuredWidth = breakWidth;
		node.measured = measured;
	}

	const width = widthSpace === "definite"
		? availableWidth - marginRow
		: measured.width + paddingBorderRow;
	const height = heightSpace === "definite"
		? availableHeight - marginColumn
		: withPaddingRemainder(node, measured.height) + paddingBorderColumn;

	// Not clamped to an `shrink-to-fit` request. An unbreakable word overflows,
	// and a box claiming less than it occupies made min-content zero and let
	// a long word paint over its neighbour.
	setMeasuredSize(node, width, height, ownerWidth, ownerHeight);
}

// One line keeps equal rows around it, as a button's label does.
function withPaddingRemainder(node: LayoutNode, contentHeight: number): number {
	return Math.round(contentHeight) > 1
		? contentHeight + node.style.paddingRemainder
		: contentHeight;
}

// The content's height in a box `height` tall. The row given back is
// padding, so a stretched child doesn't fill it.
function getInnerHeight(
	node: LayoutNode,
	height: number,
	paddingBorderColumn: number,
): number {
	const inner = Math.max(0, height - paddingBorderColumn);
	const content = inner - node.style.paddingRemainder;
	return Math.round(content) > 1 ? content : inner;
}

function layoutEmptyContainer(
	node: LayoutNode,
	availableWidth: number,
	availableHeight: number,
	widthSpace: AvailableSpace,
	heightSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
): void {
	const paddingBorderRow = getAxisPaddingAndBorder(node, "row", ownerWidth);
	const paddingBorderColumn = getAxisPaddingAndBorder(
		node,
		"column",
		ownerWidth,
	);
	const marginRow = getAxisMargin(node, "row", ownerWidth);
	const marginColumn = getAxisMargin(node, "column", ownerWidth);

	const width = widthSpace === "indefinite" || widthSpace === "shrink-to-fit"
		? paddingBorderRow
		: availableWidth - marginRow;
	const height = heightSpace === "indefinite" || heightSpace === "shrink-to-fit"
		? paddingBorderColumn
		: availableHeight - marginColumn;

	setMeasuredSize(node, width, height, ownerWidth, ownerHeight);
}

// Whether an item's basis is its flex-basis, not its size or its content.
function hasStatedBasis(
	child: LayoutNode,
	mainAxis: FlexDirection,
	innerMain: number,
	mainOwnerSize: number,
): boolean {
	return !Number.isNaN(innerMain) &&
		!Number.isNaN(
			resolveValue(resolveFlexBasis(child, mainAxis), mainOwnerSize),
		);
}

// css-flexbox-1 §9.2.
function computeFlexBasisForChild(
	node: LayoutNode,
	child: LayoutNode,
	width: number,
	widthSpace: AvailableSpace,
	height: number,
	heightSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
): void {
	const mainAxis = node.style.flexDirection;
	const mainIsRow = isRow(mainAxis);
	const mainAxisSize = mainIsRow ? width : height;
	const mainAxisOwnerSize = mainIsRow ? ownerWidth : ownerHeight;

	const basis = resolveFlexBasis(child, mainAxis);
	const resolvedBasis = resolveValue(basis, mainAxisOwnerSize);

	const rowDimDefined = isStyleDimensionDefined(child, "row", ownerWidth);
	const columnDimDefined = isStyleDimensionDefined(
		child,
		"column",
		ownerHeight,
	);

	if (hasStatedBasis(child, mainAxis, mainAxisSize, mainAxisOwnerSize)) {
		child.result.computedFlexBasis = Math.max(
			resolvedBasis,
			getAxisPaddingAndBorder(child, mainAxis, ownerWidth),
		);
		return;
	}

	const sizedByContent = child.style.basisSizing !== "none";
	if (mainIsRow && rowDimDefined && !sizedByContent) {
		child.result.computedFlexBasis = Math.max(
			resolveValue(child.style.width, ownerWidth),
			getAxisPaddingAndBorder(child, "row", ownerWidth),
		);
		return;
	}

	if (!mainIsRow && columnDimDefined && !sizedByContent) {
		child.result.computedFlexBasis = Math.max(
			resolveValue(child.style.height, ownerHeight),
			getAxisPaddingAndBorder(child, "column", ownerWidth),
		);
		return;
	}

	layoutItemForContent(
		node,
		child,
		width,
		widthSpace,
		height,
		heightSpace,
		ownerWidth,
		ownerHeight,
	);

	child.result.computedFlexBasis = Math.max(
		mainIsRow ? child.result.width : child.result.height,
		getAxisPaddingAndBorder(child, mainAxis, ownerWidth),
	);
}

// Lays the item out as its content sizes it along the main axis, at the size
// it takes across it.
function layoutItemForContent(
	node: LayoutNode,
	child: LayoutNode,
	width: number,
	widthSpace: AvailableSpace,
	height: number,
	heightSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
): void {
	const mainIsRow = isRow(node.style.flexDirection);
	const childWidth = {value: NaN, mode: "indefinite" as AvailableSpace};
	const childHeight = {value: NaN, mode: "indefinite" as AvailableSpace};

	const marginRow = getAxisMargin(child, "row", ownerWidth);
	const marginColumn = getAxisMargin(child, "column", ownerWidth);

	const {basisSizing} = child.style;
	const basisKeyword =
		mainIsRow && applyWidthKeyword(basisSizing, childWidth, width);
	if (!basisKeyword && isStyleDimensionDefined(child, "row", ownerWidth)) {
		childWidth.value = resolveValue(child.style.width, ownerWidth) + marginRow;
		childWidth.mode = "definite";
	}
	if (mainIsRow && isStyleDimensionDefined(child, "column", ownerHeight)) {
		childHeight.value =
			resolveValue(child.style.height, ownerHeight) + marginColumn;
		childHeight.mode = "definite";
	}

	// css-flexbox-1 §9.2.3: an item's content-based basis is its max-content
	// size, which no size it is offered can shorten.
	const keyword =
		!basisKeyword &&
		Number.isNaN(childWidth.value) &&
		applyWidthKeyword(child.style.widthSizing, childWidth, width);
	if (
		!keyword &&
		Number.isNaN(childWidth.value) &&
		!Number.isNaN(width) &&
		!mainIsRow
	) {
		childWidth.value = width;
		childWidth.mode = "shrink-to-fit";
	}
	if (Number.isNaN(childHeight.value) && !Number.isNaN(height) && mainIsRow) {
		childHeight.value = height;
		childHeight.mode = "shrink-to-fit";
	}

	// A container that wraps stretches its items to their lines, once the lines
	// have their sizes.
	const stretch =
		node.style.flexWrap === "nowrap" && stretchesAcross(node, child);
	if (
		!mainIsRow &&
		!Number.isNaN(width) &&
		widthSpace === "definite" &&
		stretch &&
		childWidth.mode !== "definite"
	) {
		childWidth.value = width;
		childWidth.mode = "definite";
	}
	if (
		mainIsRow &&
		!Number.isNaN(height) &&
		heightSpace === "definite" &&
		stretch &&
		childHeight.mode !== "definite"
	) {
		childHeight.value = height;
		childHeight.mode = "definite";
	}

	layoutWithinMax(
		child,
		childWidth,
		childHeight,
		ownerWidth,
		ownerHeight,
		false,
	);
}

interface FlexLine {
	items: LayoutNode[];
	sizeConsumed: number;
	crossDim: number;
	mainDim: number;
}

// css-flexbox-1 §9.3: the items in order, broken into lines where a
// wrapping container's main size runs out.
function collectFlexLines(
	node: LayoutNode,
	inFlow: LayoutNode[],
	innerMain: number,
	itemOwnerWidth: number,
	itemOwnerHeight: number,
): FlexLine[] {
	const mainAxis = node.style.flexDirection;
	const mainOwnerSize = isRow(mainAxis) ? itemOwnerWidth : itemOwnerHeight;
	const wrap = node.style.flexWrap !== "nowrap";
	const mainGap = getAxisGap(node, mainAxis);
	const lines: FlexLine[] = [];
	let index = 0;
	while (index < inFlow.length) {
		const line: FlexLine = {
			items: [],
			sizeConsumed: 0,
			crossDim: 0,
			mainDim: 0,
		};

		for (; index < inFlow.length; index++) {
			const child = inFlow[index];
			const childMarginMain = getAxisMargin(child, mainAxis, itemOwnerWidth);
			const basis = clampFlexMain(
				child,
				mainAxis,
				child.result.computedFlexBasis,
				mainOwnerSize,
				itemOwnerWidth,
			);

			const precedingGap = line.items.length > 0 ? mainGap : 0;

			if (
				wrap &&
				!Number.isNaN(innerMain) &&
				line.items.length > 0 &&
				line.sizeConsumed + precedingGap + basis + childMarginMain > innerMain
			) {
				break;
			}

			line.sizeConsumed += precedingGap + basis + childMarginMain;
			line.items.push(child);
		}

		lines.push(line);
		if (line.items.length === 0) {
			break;
		}
	}
	return lines;
}

const EDGES: readonly Edge[] = ["left", "top", "right", "bottom"];

// Whether a column's in-flow item takes a percentage of its width for its own
// width or edges.
function readsOwnerWidth(item: LayoutNode): boolean {
	const {style} = item;
	if (style.displayType === "none" || isOutOfFlowType(style.positionType)) {
		return false;
	}
	const {margin, padding} = style;
	return style.width.unit === "percent" ||
		style.minWidth.unit === "percent" ||
		style.maxWidth.unit === "percent" ||
		EDGES.some((edge) =>
			margin[edge].unit === "percent" || padding[edge].unit === "percent");
}

// The content width of a row that is not given one (css-flexbox-1 §9.9.1):
// what its items would take with nothing to fit, or where that is more than
// the row is offered, the offer, but never less than they need.
function getRowContentWidth(
	node: LayoutNode,
	innerWidth: number,
	innerHeight: number,
	widthSpace: AvailableSpace,
	heightSpace: AvailableSpace,
): number {
	const gap = getAxisGap(node, "row");
	const wrap = node.style.flexWrap !== "nowrap";
	const items: LayoutNode[] = [];
	for (const child of node.children) {
		if (
			child.style.displayType !== "none" &&
			!isOutOfFlowType(child.style.positionType)
		) {
			resolveNodeMargins(child, NaN);
			items.push(child);
		}
	}
	const gaps = gap * Math.max(0, items.length - 1);
	if (!isMinContent(widthSpace, innerWidth)) {
		let most = gaps;
		for (const child of items) {
			computeFlexBasisForChild(
				node,
				child,
				innerWidth,
				widthSpace,
				innerHeight,
				heightSpace,
				NaN,
				innerHeight,
			);
			most +=
				getRowContribution(node, child, innerHeight, heightSpace, false) +
				getAxisMargin(child, "row", NaN);
		}
		if (Number.isNaN(innerWidth) || most <= innerWidth) {
			return most;
		}
	}
	let least = wrap ? 0 : gaps;
	for (const child of items) {
		const width =
			getRowContribution(node, child, innerHeight, heightSpace, true) +
			getAxisMargin(child, "row", NaN);
		least = wrap ? Math.max(least, width) : least + width;
	}
	return Math.max(least, innerWidth);
}

// What an item adds to its row's min-content or max-content width: its own,
// no more than its flex-basis if it cannot grow and no less if it cannot
// shrink. For its max-content width its basis has been computed.
function getRowContribution(
	node: LayoutNode,
	child: LayoutNode,
	innerHeight: number,
	heightSpace: AvailableSpace,
	minContent: boolean,
): number {
	const flexBasis = resolveFlexBasis(child, "row");
	const stated = resolveValue(flexBasis, NaN);
	let width = resolveValue(child.style.width, NaN);
	if (Number.isNaN(width)) {
		if (minContent && child.style.widthSizing !== "max-content") {
			layoutNode(
				child,
				0,
				innerHeight,
				"shrink-to-fit",
				Number.isNaN(innerHeight) ? "indefinite" : heightSpace,
				NaN,
				innerHeight,
				false,
			);
			width = child.result.width;
		} else {
			width =
				Number.isNaN(stated) &&
				!minContent &&
				child.style.basisSizing === "none" &&
				child.style.widthSizing !== "fit-content"
					? child.result.computedFlexBasis
					: getMaxContentMainSize(child, "row", NaN, innerHeight);
		}
	}
	if (!Number.isNaN(stated)) {
		if (resolveFlexGrow(child) === 0 && stated < width) {
			const minimum = getAutoMinimumMainSize(
				node,
				child,
				NaN,
				innerHeight,
				heightSpace,
				NaN,
				innerHeight,
			);
			width = Number.isNaN(minimum) ? stated : Math.max(stated, minimum);
		}
		if (resolveFlexShrink(child) === 0) {
			width = Math.max(width, stated);
		}
	}
	return Math.max(
		boundAxisWithinMinMax(child, "row", width, NaN),
		getAxisPaddingAndBorder(child, "row", NaN),
	);
}

// An automatic minimum below the item's basis, not found yet. Being negative,
// it floors nothing.
const UNKNOWN_MINIMUM = -1;

// css-flexbox-1 §9.2-9.7.
function layoutFlexbox(
	node: LayoutNode,
	availableWidth: number,
	availableHeight: number,
	widthSpace: AvailableSpace,
	heightSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
	placing: boolean,
): void {
	const mainAxis = node.style.flexDirection;
	const cross = getCrossAxis(mainAxis);
	const mainIsRow = isRow(mainAxis);
	const wrap = node.style.flexWrap !== "nowrap";

	const paddingBorderRow = getAxisPaddingAndBorder(node, "row", ownerWidth);
	const paddingBorderColumn = getAxisPaddingAndBorder(
		node,
		"column",
		ownerWidth,
	);
	const marginRow = getAxisMargin(node, "row", ownerWidth);
	const marginColumn = getAxisMargin(node, "column", ownerWidth);

	const leadingPaddingBorderMain = getEdgePaddingAndBorder(
		node,
		getLeadingEdge(mainAxis),
		ownerWidth,
	);
	const leadingPaddingBorderCross = getEdgePaddingAndBorder(
		node,
		getLeadingEdge(cross),
		ownerWidth,
	);

	const paddingBorderMain = mainIsRow ? paddingBorderRow : paddingBorderColumn;
	const paddingBorderCross = mainIsRow ? paddingBorderColumn : paddingBorderRow;

	const innerWidth = !Number.isNaN(availableWidth)
		? Math.max(0, availableWidth - marginRow - paddingBorderRow)
		: NaN;
	const innerHeight = !Number.isNaN(availableHeight)
		? getInnerHeight(node, availableHeight - marginColumn, paddingBorderColumn)
		: NaN;

	if (mainIsRow && widthSpace !== "definite") {
		const width = boundAxis(
			node,
			"row",
			getRowContentWidth(
				node,
				innerWidth,
				innerHeight,
				widthSpace,
				heightSpace,
			) + paddingBorderRow,
			ownerWidth,
			ownerWidth,
		);
		if (widthOnly && !placing) {
			setMeasuredWidth(node, width, ownerWidth);
			return;
		}
		layoutFlexbox(
			node,
			width + marginRow,
			availableHeight,
			"definite",
			heightSpace,
			ownerWidth,
			ownerHeight,
			placing,
		);
		return;
	}

	// The items' containing block is the container's content box
	// (css-flexbox-1 §4), so their percentages resolve against it. While the
	// width is being found, a percentage of it is cyclic and counts as auto
	// (css-sizing-3 §5.2.1), and the items are laid out again in the width
	// found.
	const cyclic =
		widthSpace !== "definite" &&
		node.children.some((child) => readsOwnerWidth(child));
	const itemOwnerWidth = cyclic ? NaN : innerWidth;
	const itemOwnerHeight = innerHeight;

	const innerMain = mainIsRow ? innerWidth : innerHeight;
	const innerCross = mainIsRow ? innerHeight : innerWidth;
	const crossSpace = mainIsRow ? heightSpace : widthSpace;
	const mainSpace = mainIsRow ? widthSpace : heightSpace;

	const mainGap = getAxisGap(node, mainAxis);
	const crossGap = getAxisGap(node, cross);

	const inFlow: LayoutNode[] = [];
	for (let childIndex = 0; childIndex < node.children.length; childIndex++) {
		const child = node.children[childIndex];
		if (child.style.displayType === "none") {
			zeroLayout(child);
			continue;
		}
		resolveNodeMargins(child, itemOwnerWidth);

		if (isOutOfFlowType(child.style.positionType)) {
			continue;
		}

		computeFlexBasisForChild(
			node,
			child,
			innerWidth,
			widthSpace,
			innerHeight,
			heightSpace,
			itemOwnerWidth,
			itemOwnerHeight,
		);
		if (startsAboveMinimum(node, child, innerMain, itemOwnerWidth)) {
			child.result.automaticMinimumSize = UNKNOWN_MINIMUM;
		} else {
			setAutoMinimum(
				node,
				child,
				innerMain,
				innerCross,
				crossSpace,
				itemOwnerWidth,
				itemOwnerHeight,
			);
		}
		inFlow.push(child);
	}

	// Order-modified document order. The sort is stable.
	if (inFlow.some((child) => child.style.order !== 0)) {
		inFlow.sort((a, b) => a.style.order - b.style.order);
	}

	const lines = collectFlexLines(
		node,
		inFlow,
		innerMain,
		itemOwnerWidth,
		itemOwnerHeight,
	);

	let totalCrossDim = 0;
	let maxMainDim = 0;

	for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
		const line = lines[lineIndex];
		const lineGap = mainGap * Math.max(0, line.items.length - 1);
		const mainForItems = !Number.isNaN(innerMain)
			? innerMain - lineGap
			: innerMain;

		resolveFlexibleLengths(
			line,
			node,
			mainForItems,
			mainSpace,
			innerCross,
			crossSpace,
			itemOwnerWidth,
			itemOwnerHeight,
		);

		for (let childIndex = 0; childIndex < line.items.length; childIndex++) {
			const child = line.items[childIndex];
			layoutFlexItem(
				node,
				child,
				innerWidth,
				innerHeight,
				innerCross,
				crossSpace,
				itemOwnerWidth,
				itemOwnerHeight,
				placing,
			);
		}

		// A container sized to its content has no main size to justify
		// within until its lines are measured, so they start packed.
		positionMainAxis(
			node,
			line,
			mainSpace === "definite" ? mainForItems : NaN,
			leadingPaddingBorderMain,
			mainGap,
			itemOwnerWidth,
			placing,
		);

		let lineCross = 0;
		for (let childIndex = 0; childIndex < line.items.length; childIndex++) {
			const child = line.items[childIndex];
			const childCross =
				(isRow(cross) ? child.result.width : child.result.height) +
				getAxisMargin(child, cross, itemOwnerWidth);
			lineCross = Math.max(lineCross, childCross);
		}
		// A single line in a definite cross size is that size, even where an
		// item overflows it (css-flexbox-1 §9.4 step 15). An `shrink-to-fit`
		// bound treated as definite becomes the container's content size,
		// then its basis above.
		if (!wrap && !Number.isNaN(innerCross) && crossSpace === "definite") {
			lineCross = innerCross;
		}
		line.crossDim = lineCross;

		totalCrossDim += lineCross;
		maxMainDim = Math.max(maxMainDim, line.mainDim);
	}

	totalCrossDim += crossGap * Math.max(0, lines.length - 1);

	const measuredMain = mainIsRow
		? widthSpace === "definite"
			? Math.max(availableWidth - marginRow, paddingBorderRow)
			: boundAxis(
				node,
				mainAxis,
				maxMainDim + paddingBorderMain,
				ownerWidth,
				ownerWidth,
			)
		: heightSpace === "definite"
			? Math.max(availableHeight - marginColumn, paddingBorderColumn)
			: boundAxis(
				node,
				mainAxis,
				withPaddingRemainder(node, maxMainDim) + paddingBorderMain,
				ownerHeight,
				ownerWidth,
			);

	const crossIsRow = isRow(cross);
	const crossExactly = crossIsRow
		? widthSpace === "definite"
		: heightSpace === "definite";
	const crossAvailable = Math.max(
		crossIsRow ? availableWidth - marginRow : availableHeight - marginColumn,
		paddingBorderCross,
	);

	const measuredCross = crossExactly
		? crossAvailable
		: boundAxis(
			node,
			cross,
			(crossIsRow ? totalCrossDim : withPaddingRemainder(node, totalCrossDim)) +
				paddingBorderCross,
			crossIsRow ? ownerWidth : ownerHeight,
			ownerWidth,
		);

	if (mainIsRow) {
		node.result.width = measuredMain;
		node.result.height = measuredCross;
	} else {
		node.result.height = measuredMain;
		node.result.width = measuredCross;
	}

	// An item that fits its content fits it to the width found, where that is
	// more than was offered.
	const outgrown =
		crossIsRow &&
		widthSpace === "shrink-to-fit" &&
		node.result.width - paddingBorderRow > innerWidth &&
		inFlow.some((child) => !stretchesAcross(node, child));
	if (cyclic || outgrown) {
		if (widthOnly && !placing) {
			setMeasuredWidth(node, node.result.width, ownerWidth);
			return;
		}
		layoutFlexbox(
			node,
			node.result.width + marginRow,
			availableHeight,
			"definite",
			heightSpace,
			ownerWidth,
			ownerHeight,
			placing,
		);
		return;
	}

	if (!placing) {
		return;
	}

	// A minimum or a maximum can leave its size over or under its content's,
	// and the lines are justified within what it came to.
	if (mainSpace !== "definite") {
		const innerMeasured = mainIsRow
			? measuredMain - paddingBorderMain
			: getInnerHeight(node, measuredMain, paddingBorderColumn);
		for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
			const line = lines[lineIndex];
			if (innerMeasured !== line.mainDim) {
				positionMainAxis(
					node,
					line,
					innerMeasured - mainGap * Math.max(0, line.items.length - 1),
					leadingPaddingBorderMain,
					mainGap,
					itemOwnerWidth,
					true,
				);
			}
		}
	}

	const innerWidthFinal = node.result.width - paddingBorderRow;
	const innerHeightFinal = getInnerHeight(
		node,
		node.result.height,
		paddingBorderColumn,
	);
	const containerInnerCross = crossIsRow ? innerWidthFinal : innerHeightFinal;

	// A single line is as tall as the container came to, its minimum and
	// maximum included, so its items align within that (css-flexbox-1
	// §9.4 step 8).
	if (!wrap && lines.length === 1) {
		lines[0].crossDim = containerInnerCross;
		totalCrossDim = containerInnerCross;
	}

	positionCrossAxis(
		node,
		lines,
		containerInnerCross,
		totalCrossDim,
		leadingPaddingBorderCross,
		itemOwnerWidth,
		itemOwnerHeight,
	);

	if (isReverse(mainAxis)) {
		const containerInnerMain = mainIsRow ? innerWidthFinal : innerHeightFinal;
		mirrorWithinContentBox(
			lines,
			mainAxis,
			containerInnerMain,
			leadingPaddingBorderMain,
		);
	}
	if (node.style.flexWrap === "wrap-reverse") {
		mirrorWithinContentBox(
			lines,
			cross,
			containerInnerCross,
			leadingPaddingBorderCross,
		);
	}

	for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
		const line = lines[lineIndex];
		for (let childIndex = 0; childIndex < line.items.length; childIndex++) {
			offsetRelative(line.items[childIndex], innerWidthFinal, innerHeightFinal);
		}
	}

	placeOutOfFlow(node);
}

// `position: relative` moves a box after flow placement, without moving
// anything else.
function offsetRelative(
	child: LayoutNode,
	innerWidth: number,
	innerHeight: number,
): void {
	if (child.style.positionType === "relative") {
		child.result.left += getRelativeOffset(child, "row", innerWidth);
		child.result.top += getRelativeOffset(child, "column", innerHeight);
	}
}

function placeOutOfFlow(node: LayoutNode): void {
	const absolute = getOutOfFlowDescendants(node, false);
	for (let childIndex = 0; childIndex < absolute.length; childIndex++) {
		const child = absolute[childIndex];
		layoutAbsoluteChild(node, child);
	}
	if (node.parent === null) {
		const fixed = getOutOfFlowDescendants(node, true);
		for (let childIndex = 0; childIndex < fixed.length; childIndex++) {
			const child = fixed[childIndex];
			layoutAbsoluteChild(node, child);
		}
	}
}

// An out-of-flow box hangs from the node that places it: a fixed one from
// the root, and an absolute one from its containing block, or with none, from
// the root element, which the root holds.
function getOutOfFlowDescendants(
	node: LayoutNode,
	viewport: boolean,
): LayoutNode[] {
	const found: LayoutNode[] = [];
	const root = node.parent === null;
	if (node.outOfFlowCount === 0 || (!root && !isContainingBlock(node.style))) {
		return found;
	}
	const wanted = viewport ? "fixed" : "absolute";
	for (let index = 0; index < node.children.length; index++) {
		const child = node.children[index];
		if (child.style.displayType === "none") {
			continue;
		}
		if (child.style.positionType === wanted) {
			found.push(child);
		}
		if (!root || viewport || isContainingBlock(child.style)) {
			continue;
		}
		for (let under = 0; under < child.children.length; under++) {
			const {style} = child.children[under];
			if (style.positionType === wanted && style.displayType !== "none") {
				found.push(child.children[under]);
			}
		}
	}
	if (import.meta.litest) {
		const reached: LayoutNode[] = [];
		collectOutOfFlow(node, viewport, reached);
		if (reached.length !== found.length) {
			throw new Error(
				`${reached.length - found.length} ${wanted} boxes hang too deep`,
			);
		}
	}
	return found;
}

// Every out-of-flow box a containing block reaches, however deep, for tests.
function collectOutOfFlow(
	parent: LayoutNode,
	viewport: boolean,
	found: LayoutNode[],
): void {
	const wanted = viewport ? "fixed" : "absolute";
	for (const child of parent.children) {
		if (child.style.displayType === "none" || !child.holdsOutOfFlow) {
			continue;
		}
		if (child.style.positionType === wanted) {
			found.push(child);
		}
		if (viewport || !isContainingBlock(child.style)) {
			collectOutOfFlow(child, viewport, found);
		}
	}
}

function getRelativeOffset(
	node: LayoutNode,
	axis: FlexDirection,
	axisSize: number,
): number {
	const leading = resolveValue(
		node.style.position[getLeadingEdge(axis)],
		axisSize,
	);
	if (!Number.isNaN(leading)) {
		return leading;
	}

	const trailing = resolveValue(
		node.style.position[getTrailingEdge(axis)],
		axisSize,
	);
	if (!Number.isNaN(trailing)) {
		return -trailing;
	}

	return 0;
}

// The item's border-box size along the main axis with nothing to fit:
// its max-content size there.
function getMaxContentMainSize(
	child: LayoutNode,
	mainAxis: FlexDirection,
	ownerWidth: number,
	ownerHeight: number,
): number {
	layoutNode(
		child,
		NaN,
		NaN,
		"indefinite",
		"indefinite",
		ownerWidth,
		ownerHeight,
		false,
	);
	return isRow(mainAxis) ? child.result.width : child.result.height;
}

// Each line being flexed keeps its items' base sizes, targets, frozen
// flags and clamp directions in four runs of one buffer, a buffer for each
// depth of flex lines resolved inside one another's measuring.
const flexScratch: Float64Array[] = [];
let flexDepth = 0;

// css-flexbox-1 §9.7.
function resolveFlexibleLengths(
	line: FlexLine,
	node: LayoutNode,
	innerMain: number,
	mainSpace: AvailableSpace,
	innerCross: number,
	crossSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
): void {
	const count = line.items.length;
	let scratch = flexScratch[flexDepth];
	if (scratch === undefined || scratch.length < count * 4) {
		scratch = new Float64Array(Math.max(64, count * 8));
		flexScratch[flexDepth] = scratch;
	}
	flexDepth++;
	try {
		flexLine(
			line,
			node,
			innerMain,
			mainSpace,
			innerCross,
			crossSpace,
			ownerWidth,
			ownerHeight,
			scratch,
		);
	} finally {
		flexDepth--;
	}
}

// The automatic minimum floors every clamp, not only the hypothetical
// size. An item at least a cell long shrinks to no less than one, or
// items squeezed below a cell each would round to none and drop out of
// the middle of the line; the line overflows instead, as with
// min-height: auto. Its own max still bounds it.
function clampFlexMain(
	child: LayoutNode,
	mainAxis: FlexDirection,
	value: number,
	mainOwnerSize: number,
	ownerWidth: number,
): number {
	const basis = child.result.computedFlexBasis;
	const whole = !Number.isNaN(basis) && value < 1
		? Math.max(value, Math.min(1, basis))
		: value;
	const bounded = boundAxisWithinMinMax(child, mainAxis, whole, mainOwnerSize);
	const minimum = child.result.automaticMinimumSize;
	return Math.max(
		bounded,
		getAxisPaddingAndBorder(child, mainAxis, ownerWidth),
		Number.isNaN(minimum) ? 0 : minimum,
	);
}

function commitFlexTargets(
	items: LayoutNode[],
	scratch: Float64Array,
	target: number,
): void {
	for (let i = 0; i < items.length; i++) {
		items[i].result.computedFlexBasis = scratch[target + i];
	}
}

function getFlexFactor(
	child: LayoutNode,
	mainAxis: FlexDirection,
	growing: boolean,
	base: number,
	ownerWidth: number,
): number {
	if (growing) {
		return resolveFlexGrow(child);
	}
	// By the content it holds, not its padding and border.
	const content = base - getAxisPaddingAndBorder(child, mainAxis, ownerWidth);
	return resolveFlexShrink(child) * Math.max(0, content);
}

function flexLine(
	line: FlexLine,
	node: LayoutNode,
	innerMain: number,
	mainSpace: AvailableSpace,
	innerCross: number,
	crossSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
	scratch: Float64Array,
): void {
	const mainAxis = node.style.flexDirection;
	const mainOwnerSize = isRow(mainAxis) ? ownerWidth : ownerHeight;

	// Free space is measured against an unfrozen item's BASE size, never
	// the size it was last given, or each pass counts the space it took
	// twice. Kept by item index: a line can hold hundreds of items, and this
	// runs for every probe of it.
	const items = line.items;
	const count = items.length;
	const base = 0;
	const target = count;
	const frozen = count * 2;
	// Which way a pass's clamp moved each unfrozen item: 1 up to its
	// minimum, -1 down to its maximum.
	const clamped = count * 3;

	for (let i = 0; i < count; i++) {
		const flexBase = items[i].result.computedFlexBasis;
		scratch[base + i] = flexBase;
		scratch[target + i] = clampFlexMain(
			items[i],
			mainAxis,
			flexBase,
			mainOwnerSize,
			ownerWidth,
		);
		scratch[frozen + i] = 0;
	}

	if (Number.isNaN(innerMain)) {
		commitFlexTargets(items, scratch, target);
		return;
	}

	// §9.7.3: grow or shrink is decided once, from the outer hypothetical
	// sizes.
	let hypotheticalTotal = 0;
	for (let i = 0; i < count; i++) {
		hypotheticalTotal +=
			scratch[target + i] + getAxisMargin(items[i], mainAxis, ownerWidth);
	}
	let growing = innerMain - hypotheticalTotal > 0;

	// Growing needs a definite main size. Under `shrink-to-fit` the container
	// shrink-wraps, around its items' max-content sizes rather than their
	// bases (§9.9.1): an item a zero basis would grow from takes its content,
	// as an icon button's label in a fit-content toolbar does. When they
	// overflow the bound, they shrink to it.
	if (growing && mainSpace !== "definite") {
		let contentTotal = 0;
		for (let i = 0; i < count; i++) {
			if (resolveFlexGrow(items[i]) > 0) {
				const content = clampFlexMain(
					items[i],
					mainAxis,
					getMaxContentMainSize(items[i], mainAxis, ownerWidth, ownerHeight),
					mainOwnerSize,
					ownerWidth,
				);
				if (content > scratch[target + i]) {
					scratch[base + i] = content;
					scratch[target + i] = content;
				}
			}
			contentTotal +=
				scratch[target + i] + getAxisMargin(items[i], mainAxis, ownerWidth);
		}
		if (contentTotal <= innerMain) {
			commitFlexTargets(items, scratch, target);
			return;
		}
		growing = false;
	}

	if (!growing) {
		// Items at their bases, in a line they exactly fill, stay there.
		let settled = hypotheticalTotal === innerMain;
		for (let i = 0; i < count && settled; i++) {
			settled = scratch[base + i] === scratch[target + i];
		}
		if (settled) {
			commitFlexTargets(items, scratch, target);
			return;
		}
		for (let i = 0; i < count; i++) {
			if (
				items[i].result.automaticMinimumSize === UNKNOWN_MINIMUM &&
				resolveFlexShrink(items[i]) > 0
			) {
				setAutoMinimum(
					node,
					items[i],
					innerMain,
					innerCross,
					crossSpace,
					ownerWidth,
					ownerHeight,
				);
			}
		}
	}

	// §9.7.4.a: an item whose base is already past its clamp in the flexing
	// direction is inflexible.
	for (let i = 0; i < count; i++) {
		const factor = growing
			? resolveFlexGrow(items[i])
			: resolveFlexShrink(items[i]);
		if (
			factor === 0 ||
			(growing && scratch[base + i] > scratch[target + i]) ||
			(!growing && scratch[base + i] < scratch[target + i])
		) {
			scratch[frozen + i] = 1;
		}
	}

	// §9.7.4: each pass freezes at least one item.
	let initialFree = 0;
	for (let guard = 0; guard <= count; guard++) {
		let unfrozen = 0;
		for (let i = 0; i < count; i++) {
			unfrozen += scratch[frozen + i] === 0 ? 1 : 0;
		}
		if (unfrozen === 0) {
			break;
		}

		let used = 0;
		for (let i = 0; i < count; i++) {
			used +=
				(scratch[frozen + i] === 1 ? scratch[target + i] : scratch[base + i]) +
				getAxisMargin(items[i], mainAxis, ownerWidth);
		}
		let remaining = innerMain - used;

		let totalFactor = 0;
		let declaredFactor = 0;
		for (let i = 0; i < count; i++) {
			if (scratch[frozen + i] === 0) {
				totalFactor += getFlexFactor(
					items[i],
					mainAxis,
					growing,
					scratch[base + i],
					ownerWidth,
				);
				declaredFactor += growing
					? resolveFlexGrow(items[i])
					: resolveFlexShrink(items[i]);
			}
		}
		if (totalFactor === 0) {
			break;
		}
		if (guard === 0) {
			initialFree = remaining;
		}
		// Factors that add up to less than 1 share only that part of the space.
		if (
			declaredFactor < 1 &&
			Math.abs(initialFree * declaredFactor) < Math.abs(remaining)
		) {
			remaining = initialFree * declaredFactor;
		}

		let violation = 0;
		for (let i = 0; i < count; i++) {
			scratch[clamped + i] = 0;
			if (scratch[frozen + i] === 1) {
				continue;
			}
			const unclamped =
				scratch[base + i] +
				(remaining *
					getFlexFactor(
						items[i],
						mainAxis,
						growing,
						scratch[base + i],
						ownerWidth,
					)) / totalFactor;
			const bounded = clampFlexMain(
				items[i],
				mainAxis,
				unclamped,
				mainOwnerSize,
				ownerWidth,
			);
			scratch[target + i] = bounded;
			violation += bounded - unclamped;
			scratch[clamped + i] = bounded > unclamped
				? 1
				: bounded < unclamped ? -1 : 0;
		}

		// §9.7.4.e: freeze by the sign of the total violation. Freezing both
		// directions strands the space an over-clamped item gave back.
		const freezing = violation === 0 ? 0 : violation > 0 ? 1 : -1;
		for (let i = 0; i < count; i++) {
			if (
				scratch[frozen + i] === 0 &&
				(freezing === 0 || scratch[clamped + i] === freezing)
			) {
				scratch[frozen + i] = 1;
			}
		}
		if (freezing === 0) {
			break;
		}
	}

	commitFlexTargets(items, scratch, target);
}

// Whether the item's basis is its content's width, which is never under the
// content's minimum. Only a line that shrinks needs that minimum found.
function startsAboveMinimum(
	node: LayoutNode,
	child: LayoutNode,
	innerMain: number,
	ownerWidth: number,
): boolean {
	const mainAxis = node.style.flexDirection;
	return isRow(mainAxis) &&
		Number.isNaN(child.style.aspectRatio) &&
		!hasStatedBasis(child, mainAxis, innerMain, ownerWidth);
}

function setAutoMinimum(
	node: LayoutNode,
	child: LayoutNode,
	innerMain: number,
	innerCross: number,
	crossSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
): void {
	// Finding the minimum lays the child out, which clobbers its basis.
	const basis = child.result.computedFlexBasis;
	child.result.automaticMinimumSize = getAutoMinimumMainSize(
		node,
		child,
		innerMain,
		innerCross,
		crossSpace,
		ownerWidth,
		ownerHeight,
	);
	child.result.computedFlexBasis = basis;
}

// css-flexbox-1 §4.5: min-width/height `auto` floors a flex item at
// its min-content size, or it shrinks to nothing and its text paints
// over its neighbour. NaN when a specified minimum wins, or it is a scroll
// container, whose automatic minimum is zero.
function getAutoMinimumMainSize(
	node: LayoutNode,
	child: LayoutNode,
	innerMain: number,
	innerCross: number,
	crossSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
): number {
	const mainAxis = node.style.flexDirection;
	const mainIsRow = isRow(mainAxis);
	const mainOwnerSize = mainIsRow ? ownerWidth : ownerHeight;

	const specifiedMin = mainIsRow ? child.style.minWidth : child.style.minHeight;
	if (specifiedMin.unit !== "undefined" && specifiedMin.unit !== "auto") {
		return NaN;
	}

	if (child.style.scrollContainer) {
		return NaN;
	}

	const max = resolveValue(
		mainIsRow ? child.style.maxWidth : child.style.maxHeight,
		mainOwnerSize,
	);
	// A column item's min-content height is its content's height at the width
	// it takes, which is its basis when nothing else sets one.
	if (
		!mainIsRow &&
		!hasStatedBasis(child, mainAxis, innerMain, mainOwnerSize) &&
		!isStyleDimensionDefined(child, "column", ownerHeight)
	) {
		const basis = child.result.computedFlexBasis;
		return Number.isNaN(max) ? basis : Math.min(basis, max);
	}

	if (mainIsRow) {
		// The cross axis keeps its real size.
		layoutNode(
			child,
			0,
			innerCross,
			"shrink-to-fit",
			Number.isNaN(innerCross) ? "indefinite" : crossSpace,
			ownerWidth,
			ownerHeight,
			false,
		);
	} else {
		layoutItemForContent(
			node,
			child,
			innerCross,
			crossSpace,
			innerMain,
			"indefinite",
			ownerWidth,
			ownerHeight,
		);
	}

	let floor = mainIsRow ? child.result.width : child.result.height;

	// Never past a specified size or the item's own maximum.
	const size = mainIsRow ? child.style.width : child.style.height;
	const specified = resolveValue(size, mainOwnerSize);
	if (!Number.isNaN(specified)) {
		floor = Math.min(floor, specified);
	}

	if (!Number.isNaN(max)) {
		floor = Math.min(floor, max);
	}

	return floor;
}

function layoutFlexItem(
	node: LayoutNode,
	child: LayoutNode,
	innerWidth: number,
	innerHeight: number,
	innerCross: number,
	crossSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
	placing: boolean,
): void {
	const mainAxis = node.style.flexDirection;
	const cross = getCrossAxis(mainAxis);
	const mainIsRow = isRow(mainAxis);

	const mainSize = child.result.computedFlexBasis;

	const crossDimDefined = isStyleDimensionDefined(
		child,
		cross,
		isRow(cross) ? ownerWidth : ownerHeight,
	);

	const childWidth = {value: NaN, mode: "indefinite" as AvailableSpace};
	const childHeight = {value: NaN, mode: "indefinite" as AvailableSpace};

	const marginMainForChild = getAxisMargin(child, mainAxis, ownerWidth);
	const marginCrossForChild = getAxisMargin(child, cross, ownerWidth);

	if (mainIsRow) {
		childWidth.value = mainSize + marginMainForChild;
		childWidth.mode = "definite";
	} else {
		childHeight.value = mainSize + marginMainForChild;
		childHeight.mode = "definite";
	}

	const crossTarget = crossDimDefined
		? resolveValue(
			isRow(cross) ? child.style.width : child.style.height,
			isRow(cross) ? ownerWidth : ownerHeight,
		)
		: NaN;

	if (!Number.isNaN(crossTarget)) {
		// Unclamped, `min-width` did nothing on a column container's items.
		const bounded = boundAxisWithinMinMax(
			child,
			cross,
			crossTarget,
			innerCross,
		);
		if (isRow(cross)) {
			childWidth.value = bounded + marginCrossForChild;
			childWidth.mode = "definite";
		} else {
			childHeight.value = bounded + marginCrossForChild;
			childHeight.mode = "definite";
		}
	} else if (
		!mainIsRow &&
		applyWidthKeyword(child.style.widthSizing, childWidth, innerWidth)
	) {
		// Only an auto width stretches.
	} else if (
		node.style.flexWrap === "nowrap" &&
		stretchesAcross(node, child) &&
		!Number.isNaN(innerCross) &&
		crossSpace === "definite"
	) {
		// Only against a definite cross size. Stretching to a bound makes every
		// item's basis the whole container. positionCrossAxis stretches the
		// rest.
		if (isRow(cross)) {
			childWidth.value = innerCross;
			childWidth.mode = "definite";
		} else {
			childHeight.value = innerCross;
			childHeight.mode = "definite";
		}
	} else {
		const available = isRow(cross) ? innerWidth : innerHeight;
		if (!Number.isNaN(available)) {
			if (isRow(cross)) {
				childWidth.value = available;
				childWidth.mode = "shrink-to-fit";
			} else {
				childHeight.value = available;
				childHeight.mode = "shrink-to-fit";
			}
		}
	}

	layoutWithinMax(
		child,
		childWidth,
		childHeight,
		ownerWidth,
		ownerHeight,
		placing,
	);
}

function stretchFlexItem(
	node: LayoutNode,
	child: LayoutNode,
	targetCross: number,
	ownerWidth: number,
	ownerHeight: number,
): void {
	const mainAxis = node.style.flexDirection;
	const cross = getCrossAxis(mainAxis);
	const mainIsRow = isRow(mainAxis);

	const mainSize = mainIsRow ? child.result.width : child.result.height;
	const marginMain = getAxisMargin(child, mainAxis, ownerWidth);
	const marginCross = getAxisMargin(child, cross, ownerWidth);

	const width = mainIsRow ? mainSize + marginMain : targetCross + marginCross;
	const height = mainIsRow ? targetCross + marginCross : mainSize + marginMain;

	layoutNode(
		child,
		width,
		height,
		"definite",
		"definite",
		ownerWidth,
		ownerHeight,
		true,
	);
}

// A share of free space, with an exact half a cell nudged down so that it
// rounds to the lower cell when the grid is snapped. The cell left over then
// goes after what is placed: centered in an odd space, a box sits a cell left
// of the middle. The share stays a fraction, so two nested halves add up to a
// cell.
function roundTiesDown(value: number): number {
	const fraction = value - Math.floor(value);
	return Math.abs(fraction - 0.5) < 1e-6 ? value - 1e-6 : value;
}

function positionMainAxis(
	node: LayoutNode,
	line: FlexLine,
	innerMain: number,
	leadingPaddingBorderMain: number,
	mainGap: number,
	ownerWidth: number,
	placing: boolean,
): void {
	const mainAxis = node.style.flexDirection;
	const mainIsRow = isRow(mainAxis);

	let contentMain = 0;
	for (let childIndex = 0; childIndex < line.items.length; childIndex++) {
		const child = line.items[childIndex];
		contentMain +=
			(mainIsRow ? child.result.width : child.result.height) +
			getAxisMargin(child, mainAxis, ownerWidth);
	}

	const free = !Number.isNaN(innerMain) ? innerMain - contentMain : 0;

	// Auto margins take the free space before justify-content does.
	let autoMarginCount = 0;
	for (let childIndex = 0; childIndex < line.items.length; childIndex++) {
		const child = line.items[childIndex];
		if (child.style.margin[getLeadingEdge(mainAxis)].unit === "auto") {
			autoMarginCount++;
		}
		if (child.style.margin[getTrailingEdge(mainAxis)].unit === "auto") {
			autoMarginCount++;
		}
	}

	let leading = 0;
	let between = 0;

	if (autoMarginCount > 0 && free > 0) {
		// Handled per-child below.
	} else {
		({leading, between} = distributeSpace(
			getContentAlign(node.style.justifyContent),
			free,
			line.items.length,
		));
	}

	const autoShare = autoMarginCount > 0 && free > 0
		? free / autoMarginCount
		: 0;

	// The free space handed out so far, kept apart from the items' own
	// sizes. Ties round down, so a cell left over goes after the items, and
	// the later gaps of space-between are the wider ones.
	let shared = leading;
	let cursor = leadingPaddingBorderMain;
	for (let childIndex = 0; childIndex < line.items.length; childIndex++) {
		const child = line.items[childIndex];
		const leadingAuto =
			child.style.margin[getLeadingEdge(mainAxis)].unit === "auto";
		const trailingAuto =
			child.style.margin[getTrailingEdge(mainAxis)].unit === "auto";

		if (leadingAuto) {
			shared += autoShare;
		}

		cursor += resolveMargin(
			child.style.margin[getLeadingEdge(mainAxis)],
			ownerWidth,
		);

		if (placing) {
			const at = cursor + (free > 0 ? roundTiesDown(shared) : shared);
			if (mainIsRow) {
				child.result.left = at;
			} else {
				child.result.top = at;
			}
		}

		cursor += mainIsRow ? child.result.width : child.result.height;
		cursor += resolveMargin(
			child.style.margin[getTrailingEdge(mainAxis)],
			ownerWidth,
		);

		if (trailingAuto) {
			shared += autoShare;
		}
		shared += between;
		cursor += mainGap;
	}

	line.mainDim = contentMain + mainGap * Math.max(0, line.items.length - 1);
}

function positionCrossAxis(
	node: LayoutNode,
	lines: FlexLine[],
	containerInnerCross: number,
	totalCrossDim: number,
	leadingPaddingBorderCross: number,
	ownerWidth: number,
	ownerHeight: number,
): void {
	const mainAxis = node.style.flexDirection;
	const cross = getCrossAxis(mainAxis);
	const crossIsRow = isRow(cross);
	const crossGap = getAxisGap(node, cross);

	const freeCross = !Number.isNaN(containerInnerCross)
		? containerInnerCross - totalCrossDim
		: 0;

	let lineLeading = 0;
	let lineBetween = 0;
	const lineCount = lines.length;

	switch (node.style.alignContent) {
		case "flex-end":
			lineLeading = freeCross;
			break;
		case "center":
			lineLeading = freeCross / 2;
			break;
		case "space-between":
			if (lineCount > 1) {
				lineBetween = Math.max(freeCross, 0) / (lineCount - 1);
			}
			break;
		case "space-around":
			if (lineCount > 0) {
				lineBetween = Math.max(freeCross, 0) / lineCount;
				lineLeading = lineBetween / 2;
			}
			break;
		case "space-evenly":
			if (lineCount > 0) {
				lineBetween = Math.max(freeCross, 0) / (lineCount + 1);
				lineLeading = lineBetween;
			}
			break;
	}

	const stretchPerLine =
		(node.style.alignContent === "stretch" ||
			node.style.alignContent === "normal") && lineCount > 0 && freeCross > 0
			? freeCross / lineCount
			: 0;

	let cursor = leadingPaddingBorderCross + lineLeading;

	for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
		const line = lines[lineIndex];
		const lineCross = line.crossDim + stretchPerLine;

		// The furthest baseline goes flush and the rest are pushed down to it.
		// Row containers only. A column's cross axis is horizontal, and
		// baseline degenerates to flex-start.
		let maxBaseline = 0;
		const lineHasBaseline =
			!crossIsRow &&
			line.items.some((child) => getAlignSelf(node, child) === "baseline");
		if (lineHasBaseline) {
			for (let childIndex = 0; childIndex < line.items.length; childIndex++) {
				const child = line.items[childIndex];
				if (getAlignSelf(node, child) !== "baseline") {
					continue;
				}
				const childBaseline =
					resolveMargin(child.style.margin[getLeadingEdge(cross)], ownerWidth) +
					getBaselineWithinBorderBox(child, ownerWidth);
				maxBaseline = Math.max(maxBaseline, childBaseline);
			}
		}

		for (let childIndex = 0; childIndex < line.items.length; childIndex++) {
			const child = line.items[childIndex];
			const align = getAlignSelf(node, child);
			const leadingMargin = resolveMargin(
				child.style.margin[getLeadingEdge(cross)],
				ownerWidth,
			);
			const trailingMargin = resolveMargin(
				child.style.margin[getTrailingEdge(cross)],
				ownerWidth,
			);

			const leadingAuto =
				child.style.margin[getLeadingEdge(cross)].unit === "auto";
			const trailingAuto =
				child.style.margin[getTrailingEdge(cross)].unit === "auto";

			// Auto margins opt out of stretching. They absorb the space
			// instead.
			const crossDimDefined = isStyleDimensionDefined(
				child,
				cross,
				crossIsRow ? ownerWidth : ownerHeight,
			);
			if (!crossDimDefined && stretchesAcross(node, child)) {
				// css-flexbox-1 §9.4: stretched, but no wider than its max.
				const targetCross = boundAxisWithinMinMax(
					child,
					cross,
					lineCross - leadingMargin - trailingMargin,
					containerInnerCross,
				);
				const currentCross = crossIsRow
					? child.result.width
					: child.result.height;
				if (!approximatelyEqual(currentCross, targetCross)) {
					stretchFlexItem(node, child, targetCross, ownerWidth, ownerHeight);
				}
			}

			const childCross = crossIsRow ? child.result.width : child.result.height;
			const availableCross =
				lineCross - childCross - leadingMargin - trailingMargin;

			let offset: number;
			if (leadingAuto && trailingAuto) {
				offset = roundTiesDown(Math.max(availableCross, 0) / 2);
			} else if (trailingAuto) {
				offset = 0;
			} else if (leadingAuto) {
				offset = Math.max(availableCross, 0);
			} else {
				switch (align) {
					// A cell left over goes after the item, as on the main axis.
					case "center":
						offset = availableCross > 0
							? roundTiesDown(availableCross / 2)
							: availableCross / 2;
						break;
					case "flex-end":
						offset = availableCross;
						break;
					case "baseline":
						if (crossIsRow) {
							offset = 0;
						} else {
							const childBaseline =
								leadingMargin + getBaselineWithinBorderBox(child, ownerWidth);
							offset = maxBaseline - childBaseline;
						}
						break;
					default:
						offset = 0;
				}
			}

			const position = cursor + leadingMargin + offset;
			if (crossIsRow) {
				child.result.left = position;
			} else {
				child.result.top = position;
			}
		}

		cursor += lineCross + lineBetween + crossGap;
	}
}

// Positions are border-box relative but offset by the leading padding,
// so the mirror is taken in content-box coordinates and shifted back.
function mirrorWithinContentBox(
	lines: FlexLine[],
	axis: FlexDirection,
	innerSize: number,
	leadingPaddingBorder: number,
): void {
	const axisIsRow = isRow(axis);

	for (const line of lines) {
		for (const child of line.items) {
			const childSize = axisIsRow ? child.result.width : child.result.height;
			const start = axisIsRow ? child.result.left : child.result.top;

			const relative = start - leadingPaddingBorder;
			const mirrored = innerSize - relative - childSize;
			const position = leadingPaddingBorder + mirrored;

			if (axisIsRow) {
				child.result.left = position;
			} else {
				child.result.top = position;
			}
		}
	}
}

// Where an out-of-flow box's margin box starts in the flex or grid container
// it left, as though it were the only item (css-flexbox-1 §4.1,
// css-grid-2 §9.2).
export function getItemStaticPosition(
	container: LayoutNode,
	width: number,
	height: number,
	style: Style,
	containing: boolean,
): {left: number; top: number; across: ContentAlign} {
	const {border, flexDirection, flexWrap} = container.style;
	const isGrid = container.style.displayType === "grid";
	// The area a grid gives a box it contains reaches its padding edges.
	const padding = isGrid && containing ? NO_EDGES : container.result.padding;
	const spareWidth =
		container.result.width -
		border.left -
		border.right -
		padding.left -
		padding.right -
		width;
	const spareHeight =
		container.result.height -
		border.top -
		border.bottom -
		padding.top -
		padding.bottom -
		height;
	let across: ContentAlign;
	let down: ContentAlign;
	if (isGrid) {
		const {justifyItems, alignItems} = container.style;
		across = getContentAlign(
			style.justifySelf === "auto" ? justifyItems : style.justifySelf,
		);
		down = getContentAlign(
			style.alignSelf === "auto" ? alignItems : style.alignSelf,
		);
	} else {
		let main = getContentAlign(container.style.justifyContent);
		if (main === "space-around" || main === "space-evenly") {
			main = "center";
		}
		let cross = getContentAlign(
			style.alignSelf === "auto" ? container.style.alignItems : style.alignSelf,
		);
		if (flexDirection.endsWith("-reverse")) {
			main = reverseAlign(main);
		}
		if (flexWrap === "wrap-reverse") {
			cross = reverseAlign(cross);
		}
		across = isRow(flexDirection) ? main : cross;
		down = isRow(flexDirection) ? cross : main;
	}
	return {
		left: border.left + padding.left + getSoleOffset(across, spareWidth),
		top: border.top + padding.top + getSoleOffset(down, spareHeight),
		across,
	};
}

function reverseAlign(align: ContentAlign): ContentAlign {
	return align === "center" ? "center" : align === "end" ? "start" : "end";
}

function getSoleOffset(align: ContentAlign, spare: number): number {
	switch (align) {
		case "center":
			return spare > 0 ? roundTiesDown(spare / 2) : spare / 2;
		case "end":
			return spare;
		default:
			return 0;
	}
}

// The room from where a box would have been to the edge of its containing
// block, or to both edges for one that centers there (css-position-3 §4.1).
function getStaticRoom(
	position: ReturnType<StaticPosition> | undefined,
	blockLeft: number,
	blockWidth: number,
): number {
	if (!position) {
		return blockWidth;
	}
	const before = Math.max(0, position.left - blockLeft);
	const after = Math.max(0, blockLeft + blockWidth - position.left);
	switch (position.across) {
		case "end":
			return before;
		case "center":
			return Math.min(before, after) * 2;
		default:
			return after;
	}
}

// CSS 2 §10.3.7: an axis with no inset takes the static position.
function layoutAbsoluteChild(
	node: LayoutNode,
	child: LayoutNode,
	gridArea: PaddingArea | null = null,
): void {
	const area = gridArea ?? child.containingArea?.(node) ?? null;
	const leftBefore = child.result.left;
	const topBefore = child.result.top;
	const parentWidth = node.result.width;
	const parentHeight = node.result.height;

	const borderLeft = node.style.border.left;
	const borderTop = node.style.border.top;
	const borderRight = node.style.border.right;
	const borderBottom = node.style.border.bottom;

	// The parent's padding box, or the grid area a placed child was given
	// (css-grid-2 §9.2).
	const blockLeft = area ? area.left : borderLeft;
	const blockTop = area ? area.top : borderTop;
	const blockWidth = area ? area.width : parentWidth - borderLeft - borderRight;
	const blockHeight = area
		? area.height
		: parentHeight - borderTop - borderBottom;

	const left = resolveValue(child.style.position.left, blockWidth);
	const top = resolveValue(child.style.position.top, blockHeight);
	const right = resolveValue(child.style.position.right, blockWidth);
	const bottom = resolveValue(child.style.position.bottom, blockHeight);

	const marginLeft = resolveMargin(child.style.margin.left, blockWidth);
	const marginTop = resolveMargin(child.style.margin.top, blockWidth);
	const marginRight = resolveMargin(child.style.margin.right, blockWidth);
	const marginBottom = resolveMargin(child.style.margin.bottom, blockWidth);

	// Auto margins between two insets center the box in the space they
	// leave rather than stretch it. That is what centers a modal dialog.
	const autoLeft = child.style.margin.left.unit === "auto";
	const autoRight = child.style.margin.right.unit === "auto";
	const autoTop = child.style.margin.top.unit === "auto";
	const autoBottom = child.style.margin.bottom.unit === "auto";
	const shrinkAcross =
		!Number.isNaN(left) && !Number.isNaN(right) && autoLeft && autoRight;
	const shrinkDown =
		!Number.isNaN(top) && !Number.isNaN(bottom) && autoTop && autoBottom;

	const childWidth = {value: NaN, mode: "indefinite" as AvailableSpace};
	const childHeight = {value: NaN, mode: "indefinite" as AvailableSpace};

	if (isStyleDimensionDefined(child, "row", blockWidth)) {
		childWidth.value =
			resolveValue(child.style.width, blockWidth) + marginLeft + marginRight;
		childWidth.mode = "definite";
	} else if (
		child.style.widthSizing === "min-content" ||
		child.style.widthSizing === "max-content"
	) {
		applyWidthKeyword(child.style.widthSizing, childWidth, NaN);
	} else if (shrinkAcross) {
		childWidth.value = blockWidth - left - right;
		childWidth.mode = "shrink-to-fit";
	} else if (
		!Number.isNaN(left) &&
		!Number.isNaN(right) &&
		child.style.widthSizing === "none"
	) {
		childWidth.value = blockWidth - left - right - marginLeft - marginRight;
		childWidth.mode = "definite";
	} else if (!Number.isNaN(blockWidth)) {
		childWidth.value = blockWidth;
		if (Number.isNaN(left) && Number.isNaN(right)) {
			childWidth.value = getStaticRoom(
				gridArea === null ? child.staticPosition?.(node, 0, 0) : null,
				blockLeft,
				blockWidth,
			);
		} else {
			childWidth.value -=
				(Number.isNaN(left) ? 0 : left) + (Number.isNaN(right) ? 0 : right);
			childWidth.value = Math.max(0, childWidth.value);
		}
		childWidth.mode = "shrink-to-fit";
	}

	if (isStyleDimensionDefined(child, "column", blockHeight)) {
		childHeight.value =
			resolveValue(child.style.height, blockHeight) + marginTop + marginBottom;
		childHeight.mode = "definite";
	} else if (shrinkDown) {
		childHeight.value = blockHeight - top - bottom;
		childHeight.mode = "shrink-to-fit";
	} else if (!Number.isNaN(top) && !Number.isNaN(bottom)) {
		childHeight.value = blockHeight - top - bottom - marginTop - marginBottom;
		childHeight.mode = "definite";
	}

	layoutWithinMax(
		child,
		childWidth,
		childHeight,
		blockWidth,
		blockHeight,
		true,
	);

	const staticPosition =
		gridArea === null &&
		((Number.isNaN(left) && Number.isNaN(right)) ||
			(Number.isNaN(top) && Number.isNaN(bottom)))
			? (child.staticPosition?.(
				node,
				child.result.width + marginLeft + marginRight,
				child.result.height + marginTop + marginBottom,
			) ?? null)
			: null;

	if (shrinkAcross) {
		const free = blockWidth - left - right - child.result.width;
		child.result.left = blockLeft + left + Math.max(free, 0) / 2;
	} else if (!Number.isNaN(left)) {
		child.result.left = blockLeft + left + marginLeft;
	} else if (!Number.isNaN(right)) {
		child.result.left =
			blockLeft + blockWidth - child.result.width - right - marginRight;
	} else if (staticPosition) {
		child.result.left = staticPosition.left + marginLeft;
	} else {
		const free = blockWidth - child.result.width;
		// A grid aligns an out-of-flow box by its own justify-self.
		const align = gridArea ? getGridSelfAlign(node, child, true) : "flex-start";
		if (align === "center") {
			child.result.left = blockLeft + free / 2;
		} else if (align === "flex-end") {
			child.result.left = blockLeft + free;
		} else {
			child.result.left = blockLeft + marginLeft;
		}
	}

	if (shrinkDown) {
		const free = blockHeight - top - bottom - child.result.height;
		child.result.top = blockTop + top + Math.max(free, 0) / 2;
	} else if (!Number.isNaN(top)) {
		child.result.top = blockTop + top + marginTop;
	} else if (!Number.isNaN(bottom)) {
		child.result.top =
			blockTop + blockHeight - child.result.height - bottom - marginBottom;
	} else if (staticPosition) {
		child.result.top = staticPosition.top + marginTop;
	} else {
		const free = blockHeight - child.result.height;
		const align = gridArea
			? getGridSelfAlign(node, child, false)
			: "flex-start";
		if (align === "center") {
			child.result.top = blockTop + free / 2;
		} else if (align === "flex-end") {
			child.result.top = blockTop + free;
		} else {
			child.result.top = blockTop + marginTop;
		}
	}

	// Placed in the containing block's space, but read relative to the
	// parent, which is rarely the containing block, so subtract the boxes
	// between.
	if (child.parent !== node) {
		let offsetLeft = 0;
		let offsetTop = 0;
		for (
			let between: LayoutNode | null = child.parent;
			between !== null && between !== node;
			between = between.parent
		) {
			offsetLeft += between.result.left;
			offsetTop += between.result.top;
		}
		child.result.left -= offsetLeft;
		child.result.top -= offsetTop;
	}
	// A parent that kept its other children where they were rounds this one.
	if (child.result.left !== leftBefore || child.result.top !== topBefore) {
		child.childrenPlaced = false;
	}
}

function zeroLayout(node: LayoutNode): void {
	node.result.left = 0;
	node.result.top = 0;
	node.result.width = 0;
	node.result.height = 0;
	node.result.computedFlexBasis = 0;
	clearCollapse(node.result);
	for (const child of node.children) {
		zeroLayout(child);
	}
}

interface TableCell {
	node: LayoutNode;
	row: number;
	column: number;
	colSpan: number;
	rowSpan: number;
	minWidth: number;
	maxWidth: number;

	// A block in a row, which is no cell, stands in the anonymous cell
	// that wraps it (css-tables-3 §3.3): it fills the cell up to its own
	// width limits, and its auto margins center it there.
	anonymous: boolean;
	// What the anonymous cell wraps: a run of consecutive non-cells in the
	// row, which share the one cell and stack in it (CSS 2.1 §17.2.1). A
	// cell's own node alone otherwise.
	run: LayoutNode[];
	// The height the cell asks of its row, margins included.
	height: number;
}

interface TableRow {
	// Null for the anonymous row around cells a table or a group holds
	// with no row between (CSS 2.1 §17.2.1, rule 2). Its cells are then
	// the table's or the group's children.
	node: LayoutNode | null;
	group: LayoutNode | null;
	cells: LayoutNode[];
}

// Visual order: header groups first and footer groups last, wherever they
// were written.
// A positioned box hangs from its containing block wherever it sits in
// the tree, and takes no cell of the table it is in.
function getInFlowCells(row: LayoutNode): LayoutNode[] {
	return row.children.some((cell) => isOutOfFlowType(cell.style.positionType))
		? row.children.filter((cell) => !isOutOfFlowType(cell.style.positionType))
		: row.children;
}

function collectTableRows(table: LayoutNode): {
	rows: TableRow[];
	captions: LayoutNode[];
	groups: LayoutNode[];
} {
	const captions: LayoutNode[] = [];
	const groups: LayoutNode[] = [];
	const header: TableRow[] = [];
	const body: TableRow[] = [];
	const footer: TableRow[] = [];

	// Consecutive children that are no proper child of a table or a
	// group share one anonymous row. An element only: the white space
	// between them is dropped (rule 1).
	let anonymous: TableRow | null = null;
	const collectStray = (
		child: LayoutNode,
		group: LayoutNode | null,
		into: TableRow[],
	) => {
		if (!isAnonymousRowContent(child)) {
			zeroLayout(child);
			return;
		}
		if (anonymous === null) {
			anonymous = {node: null, group, cells: []};
			into.push(anonymous);
		}
		anonymous.cells.push(child);
	};

	const collectGroup = (group: LayoutNode, into: TableRow[]) => {
		groups.push(group);
		anonymous = null;
		for (const child of group.children) {
			if (isOutOfFlowType(child.style.positionType)) {
				continue;
			}
			if (child.style.displayType === "table-row") {
				anonymous = null;
				into.push({node: child, group, cells: getInFlowCells(child)});
			} else {
				collectStray(child, group, into);
			}
		}
		anonymous = null;
	};

	for (const child of table.children) {
		if (
			child.style.displayType === "none" ||
			isOutOfFlowType(child.style.positionType)
		) {
			// A positioned child is its containing block's to lay out, and
			// zeroing it here would wipe what that layout placed.
			if (!isOutOfFlowType(child.style.positionType)) {
				zeroLayout(child);
			}
			continue;
		}

		const type = child.style.displayType;
		if (
			type === "table-caption" ||
			type === "table-header-group" ||
			type === "table-footer-group" ||
			type === "table-row-group" ||
			type === "table-row"
		) {
			anonymous = null;
		}
		switch (type) {
			case "table-caption":
				captions.push(child);
				break;
			case "table-header-group":
				collectGroup(child, header);
				break;
			case "table-footer-group":
				collectGroup(child, footer);
				break;
			case "table-row-group":
				collectGroup(child, body);
				break;
			case "table-row":
				body.push({node: child, group: null, cells: getInFlowCells(child)});
				break;
			default:
				collectStray(child, null, body);
				break;
		}
	}

	return {rows: [...header, ...body, ...footer], captions, groups};
}

function isStrayTablePart(node: LayoutNode): boolean {
	const type = node.style.displayType;
	const parent = node.parent?.style.displayType;
	if (
		type === "table-row-group" ||
		type === "table-header-group" ||
		type === "table-footer-group"
	) {
		return parent !== "table";
	}
	return (
		type === "table-row" &&
		parent !== "table" &&
		parent !== "table-row-group" &&
		parent !== "table-header-group" &&
		parent !== "table-footer-group"
	);
}

// A cell, or an element an anonymous cell would wrap. A column is
// neither, and a row or a group closes the anonymous row.
function isAnonymousRowContent(node: LayoutNode): boolean {
	return node.style.displayType === "table-cell" ||
		isAnonymousCellContent(node);
}

// The blocks an anonymous cell wraps, one below another, with the
// margins that meet between them collapsed as a block's children's do.
// Measured, or placed at the cell's left and top. Returns the height they
// take, margins included.
function stackAnonymousCell(
	run: LayoutNode[],
	cellWidth: number,
	cellLeft: number,
	cellTop: number,
	placing: boolean,
): number {
	let height = 0;
	let below = 0;
	run.forEach((node, index) => {
		resolveNodeMargins(node, cellWidth);
		layoutBlockChild(node, cellWidth, true, cellWidth, NaN, placing);
		if (placing) {
			node.result.left = cellLeft + getBlockLeft(node, cellWidth);
		}
		const top = node.result.margin.top;
		const gap = index === 0 ? top : Math.max(below, top);
		node.result.top = cellTop + height + gap;
		height += gap + node.result.height;
		below = node.result.margin.bottom;
	});
	return height + below;
}

// Anything in a row but a cell: an element, a run of text, and a row,
// a group or a table, which the anonymous cell then holds in a table of
// its own (CSS2 §17.2.1). The white space between a row's cells never
// reaches a table as a run (css-tables-3 §3.3).
function isAnonymousCellContent(node: LayoutNode): boolean {
	const type = node.style.displayType;
	const owner = node.owner as {nodeType?: number} | null;
	return (owner?.nodeType === 1 || owner?.nodeType === 3) &&
		type !== "none" &&
		type !== "table-cell" &&
		!isOutOfFlowType(node.style.positionType);
}

// A rowspan reserves its slots in the rows below.
function buildTableGrid(rows: TableRow[]): {
	cells: TableCell[];
	columnCount: number;
} {
	const cells: TableCell[] = [];
	// The cells that reach into rows below their own, as the columns they
	// take and the last row they reach. A cell is never listed slot by slot:
	// colspan=1000 with rowspan=65534 is 65 million slots.
	let spanning: Array<{start: number; end: number; lastRow: number}> = [];
	let columnCount = 0;

	rows.forEach((row, rowIndex) => {
		let column = 0;
		let open: TableCell | null = null;
		// Those that reach this row, by column. A row's cells are placed left
		// to right, so one walk over them serves the whole row.
		spanning = spanning.filter((span) => span.lastRow >= rowIndex);
		const reaching = [...spanning].sort((a, b) => a.start - b.start);
		let next = 0;

		for (const node of row.cells) {
			const anonymous = isAnonymousCellContent(node);
			if (node.style.displayType !== "table-cell" && !anonymous) {
				zeroLayout(node);
				continue;
			}
			if (anonymous && open !== null) {
				open.run.push(node);
				continue;
			}

			for (; next < reaching.length && reaching[next].start <= column; next++) {
				column = Math.max(column, reaching[next].end);
			}

			const colSpan = Math.max(1, node.style.colSpan);
			const rowSpan = Math.max(1, node.style.rowSpan);

			if (rowSpan > 1) {
				spanning.push({
					start: column,
					end: column + colSpan,
					lastRow: rowIndex + rowSpan - 1,
				});
			}

			const cell: TableCell = {
				node,
				row: rowIndex,
				column,
				colSpan,
				rowSpan,
				minWidth: 0,
				maxWidth: 0,
				anonymous,
				run: [node],
				height: 0,
			};
			cells.push(cell);
			open = anonymous ? cell : null;

			column += colSpan;
			columnCount = Math.max(columnCount, column);
		}
	});

	return {cells, columnCount};
}

function getIntrinsicCellWidth(
	cell: LayoutNode,
	minContent: boolean,
	ownerWidth: number,
	ownerHeight: number,
): number {
	measureCellWidth(cell, minContent, ownerWidth, ownerHeight);
	return cell.result.width;
}

function distributeAcross(
	widths: number[],
	from: number,
	count: number,
	extra: number,
): void {
	if (extra <= 0) {
		return;
	}
	const share = extra / count;
	for (let i = 0; i < count; i++) {
		widths[from + i] += share;
	}
}

// To the rows of auto height, or to all when every one has a height, in
// proportion to their heights, or evenly when they have none.
function distributeRowHeight(
	heights: number[],
	fixed: boolean[],
	extra: number,
): void {
	const autoRows: number[] = [];
	for (let i = 0; i < heights.length; i++) {
		if (!fixed[i]) {
			autoRows.push(i);
		}
	}
	const receivers = autoRows.length > 0
		? autoRows
		: Array.from({length: heights.length}, (_, i) => i);

	let weight = 0;
	for (const i of receivers) {
		weight += heights[i];
	}
	for (const i of receivers) {
		heights[i] += weight > 0
			? (extra * heights[i]) / weight
			: extra / receivers.length;
	}
}

interface TrackLines {
	// Whether any cell ends (or starts) at line i, and whether every one
	// that does has a border there.
	ends: boolean[];
	endsBordered: boolean[];
	starts: boolean[];
	startsBordered: boolean[];
}

function getTrackLines(count: number): TrackLines {
	return {
		ends: new Array<boolean>(count).fill(false),
		endsBordered: new Array<boolean>(count).fill(true),
		starts: new Array<boolean>(count).fill(false),
		startsBordered: new Array<boolean>(count).fill(true),
	};
}

function markTrackLine(
	lines: TrackLines,
	line: number,
	border: number,
	ending: boolean,
): void {
	if (line < 0 || line >= lines.ends.length) {
		return;
	}
	if (ending) {
		lines.ends[line] = true;
		lines.endsBordered[line] &&= border > 0;
	} else {
		lines.starts[line] = true;
		lines.startsBordered[line] &&= border > 0;
	}
}

function sharesTrackLine(lines: TrackLines, line: number): number {
	return lines.ends[line] &&
			lines.endsBordered[line] &&
			lines.starts[line] &&
			lines.startsBordered[line]
		? 1
		: 0;
}

// CSS 2.1 §17.5.2.1: the cols and then the cells of the first row size
// the columns, and what any cell holds does not. A column neither sizes
// gets an equal share of what the sized ones leave, and a table wider
// than its columns spreads the rest over all of them.
function resolveFixedColumnWidths(
	cells: TableCell[],
	columns: CSSValues.Value[],
	columnCount: number,
	available: number,
): number[] {
	const widths = new Array<number>(columnCount).fill(NaN);
	for (const cell of cells) {
		if (cell.row !== 0 || cell.anonymous) {
			continue;
		}
		const width = resolveValue(cell.node.style.width, available);
		if (!Number.isNaN(width)) {
			for (let i = 0; i < cell.colSpan; i++) {
				widths[cell.column + i] = Math.max(0, width) / cell.colSpan;
			}
		}
	}
	for (let i = 0; i < Math.min(columns.length, columnCount); i++) {
		const width = resolveValue(columns[i], available);
		if (!Number.isNaN(width)) {
			widths[i] = Math.max(0, width);
		}
	}

	let sized = 0;
	let unsized = 0;
	for (const width of widths) {
		if (!Number.isNaN(width)) {
			sized += width;
		} else {
			unsized++;
		}
	}

	const left = Math.max(0, available - sized);
	for (let i = 0; i < columnCount; i++) {
		if (unsized > 0) {
			if (Number.isNaN(widths[i])) {
				widths[i] = left / unsized;
			}
		} else {
			widths[i] += left / columnCount;
		}
	}
	return widths;
}

// A plain percentage, which a column takes as a share of the table. One
// mixed with a length in calc() resolves as a length does.
function getColumnPercent(value: CSSValues.Value): number {
	return value.unit === "percent" && !value.math
		? Math.max(0, value.value)
		: NaN;
}

// The width each <col> gives its columns. A <colgroup>'s goes to those of
// its <col>s that set none, or to its own span when it holds none.
function collectColumnWidths(table: LayoutNode): CSSValues.Value[] {
	const widths: CSSValues.Value[] = [];
	const add = (width: CSSValues.Value, span: number) => {
		for (let i = 0; i < span; i++) {
			widths.push(width);
		}
	};
	for (const child of table.children) {
		if (!child.style.tableColumn) {
			continue;
		}
		const cols = child.children.filter((col) => col.style.tableColumn);
		if (cols.length === 0) {
			add(child.style.width, child.style.colSpan);
		}
		for (const col of cols) {
			add(
				col.style.width.unit === "auto" ? child.style.width : col.style.width,
				col.style.colSpan,
			);
		}
	}
	return widths;
}

// CSS 2.1 §17.5.2.2 and css-tables-3 §3.9.3. `available` already includes
// the cells collapsed borders overlap away.
function resolveColumnWidths(
	cells: TableCell[],
	columns: CSSValues.Value[],
	columnCount: number,
	available: number,
	widthIsDefinite: boolean,
	ownerWidth: number,
	ownerHeight: number,
): number[] {
	const mins = new Array<number>(columnCount).fill(0);
	const maxs = new Array<number>(columnCount).fill(0);
	// Surplus goes to the auto columns. Otherwise `<td style="width:8ch">`
	// is inflated by the slack it was meant to give away.
	const fixed = new Array<boolean>(columnCount).fill(false);
	// The largest percentage of a cell or col in each column.
	const percents = new Array<number>(columnCount).fill(0);
	const cellPercents = new Array<number>(cells.length).fill(0);

	const lengthBasis = widthIsDefinite ? available : NaN;
	cells.forEach((cell, index) => {
		// An anonymous cell is as wide as the widest block it wraps.
		cell.minWidth = 0;
		cell.maxWidth = 0;
		for (const node of cell.run) {
			const percent = getColumnPercent(node.style.width);
			const styleWidth = Number.isNaN(percent)
				? resolveValue(node.style.width, lengthBasis)
				: NaN;
			const minWidth = getIntrinsicCellWidth(
				node,
				true,
				ownerWidth,
				ownerHeight,
			);
			let maxWidth: number;
			if (!Number.isNaN(styleWidth)) {
				// css-tables-3 §3.9.2: a cell's width is the width it would
				// like. The column still shrinks to its content's minimum when
				// the table has less room.
				maxWidth = Math.max(styleWidth, minWidth);
				if (cell.colSpan === 1) {
					fixed[cell.column] = true;
				}
			} else {
				maxWidth = getIntrinsicCellWidth(node, false, ownerWidth, ownerHeight);
				if (!Number.isNaN(percent)) {
					cellPercents[index] = Math.max(cellPercents[index], percent);
				}
			}
			cell.minWidth = Math.max(cell.minWidth, minWidth);
			cell.maxWidth = Math.max(cell.maxWidth, maxWidth);
		}

		if (cell.colSpan === 1) {
			mins[cell.column] = Math.max(mins[cell.column], cell.minWidth);
			maxs[cell.column] = Math.max(maxs[cell.column], cell.maxWidth);
			percents[cell.column] = Math.max(
				percents[cell.column],
				cellPercents[index],
			);
		}
	});

	for (let i = 0; i < Math.min(columns.length, columnCount); i++) {
		const percent = getColumnPercent(columns[i]);
		const width = resolveValue(columns[i], lengthBasis);
		if (!Number.isNaN(percent)) {
			percents[i] = Math.max(percents[i], percent);
		} else if (!Number.isNaN(width)) {
			maxs[i] = Math.max(width, mins[i]);
			fixed[i] = true;
		}
	}

	// A spanning cell widens its columns only by what it needs beyond them.
	for (const cell of cells) {
		if (cell.colSpan === 1) {
			continue;
		}

		let spanMin = 0;
		let spanMax = 0;
		for (let i = 0; i < cell.colSpan; i++) {
			spanMin += mins[cell.column + i];
			spanMax += maxs[cell.column + i];
		}

		distributeAcross(mins, cell.column, cell.colSpan, cell.minWidth - spanMin);
		distributeAcross(maxs, cell.column, cell.colSpan, cell.maxWidth - spanMax);
	}

	for (let i = 0; i < columnCount; i++) {
		maxs[i] = Math.max(maxs[i], mins[i]);
	}

	// A spanning cell's percentage, less what its columns already have,
	// goes to those that have none in proportion to their max-content.
	cells.forEach((cell, index) => {
		if (cell.colSpan === 1 || cellPercents[index] === 0) {
			return;
		}
		let left = cellPercents[index];
		let weight = 0;
		const open: number[] = [];
		for (let i = cell.column; i < cell.column + cell.colSpan; i++) {
			if (percents[i] > 0) {
				left -= percents[i];
			} else {
				open.push(i);
				weight += maxs[i];
			}
		}
		if (left <= 0) {
			return;
		}
		for (const i of open) {
			percents[i] = weight > 0 ? (left * maxs[i]) / weight : left / open.length;
		}
	});

	// Past 100% in all, the later columns lose theirs.
	let percentLeft = 100;
	for (let i = 0; i < columnCount; i++) {
		percents[i] = Math.min(percents[i], percentLeft);
		percentLeft -= percents[i];
	}

	const totalMin = mins.reduce((sum, w) => sum + w, 0);
	const preferred = getPreferredTableWidth(maxs, percents, available);

	// An indefinite width shrink-wraps, as `<table>` does in a browser.
	const target = widthIsDefinite
		? available
		: Math.min(
			Math.max(totalMin, !Number.isNaN(available) ? available : preferred),
			preferred,
		);

	const widths = new Array<number>(columnCount).fill(0);
	const others: number[] = [];
	for (let i = 0; i < columnCount; i++) {
		if (percents[i] === 0) {
			others.push(i);
		}
	}

	if (others.length === columnCount) {
		fitColumns(widths, others, mins, maxs, fixed, target);
	} else if (target <= totalMin) {
		for (let i = 0; i < columnCount; i++) {
			widths[i] = mins[i];
		}
	} else {
		fitPercentColumns(widths, others, mins, maxs, fixed, percents, target);
	}

	// Left as fractions. Every box's edges round where they land on the
	// grid, so the cells tile the table wherever it starts.
	return widths;
}

// The width that gives every percentage column its max-content as its
// share, and the other columns theirs in what the percentages leave. With
// 100% taken and other content beside it, no width does, and the table
// takes all it is given, as in browsers.
function getPreferredTableWidth(
	maxs: number[],
	percents: number[],
	available: number,
): number {
	let preferred = 0;
	let percentSum = 0;
	let otherMax = 0;
	for (let i = 0; i < maxs.length; i++) {
		preferred += maxs[i];
		if (percents[i] > 0) {
			preferred = Math.max(preferred, (maxs[i] * 100) / percents[i]);
			percentSum += percents[i];
		} else {
			otherMax += maxs[i];
		}
	}
	if (percentSum > 0 && percentSum < 100) {
		preferred = Math.max(preferred, (otherMax * 100) / (100 - percentSum));
	} else if (percentSum >= 100 && otherMax > 0 && !Number.isNaN(available)) {
		preferred = Math.max(preferred, available);
	}
	return preferred;
}

// css-tables-3 §3.9.3: each percentage column takes its share of the
// table, but not less than its min-content, and the others share what is
// left. With too little for every share, the percentage columns grow from
// their min-content together while the others keep theirs.
function fitPercentColumns(
	widths: number[],
	others: number[],
	mins: number[],
	maxs: number[],
	fixed: boolean[],
	percents: number[],
	target: number,
): void {
	const count = widths.length;
	let minTotal = 0;
	let shareTotal = 0;
	for (let i = 0; i < count; i++) {
		minTotal += mins[i];
		widths[i] = percents[i] > 0
			? Math.max(mins[i], (percents[i] * target) / 100)
			: mins[i];
		shareTotal += widths[i];
	}
	if (target < shareTotal) {
		const ratio = (target - minTotal) / (shareTotal - minTotal);
		for (let i = 0; i < count; i++) {
			widths[i] = mins[i] + (widths[i] - mins[i]) * ratio;
		}
		return;
	}
	let left = target;
	let percentSum = 0;
	for (let i = 0; i < count; i++) {
		if (percents[i] > 0) {
			left -= widths[i];
			percentSum += percents[i];
		}
	}
	if (others.length > 0) {
		fitColumns(widths, others, mins, maxs, fixed, left);
		return;
	}
	for (let i = 0; i < count; i++) {
		widths[i] += (left * percents[i]) / percentSum;
	}
}

// From min-content toward max-content together, and past it on the auto
// columns.
function fitColumns(
	widths: number[],
	columns: number[],
	mins: number[],
	maxs: number[],
	fixed: boolean[],
	target: number,
): void {
	let totalMin = 0;
	let totalMax = 0;
	for (const i of columns) {
		totalMin += mins[i];
		totalMax += maxs[i];
	}

	if (target >= totalMax) {
		// Before the cannot-fit case. With totalMin === totalMax that case
		// would give the surplus to the fixed columns too.
		const extra = target - totalMax;
		const autoColumns = columns.filter((i) => !fixed[i]);
		// Every column is fixed. Spread it anyway rather than come up short.
		const receivers = autoColumns.length > 0 ? autoColumns : columns;

		let weight = 0;
		for (const i of receivers) {
			weight += maxs[i];
		}

		for (const i of columns) {
			widths[i] = maxs[i];
		}
		for (const i of receivers) {
			widths[i] += weight > 0
				? (extra * maxs[i]) / weight
				: extra / receivers.length;
		}
	} else if (target <= totalMin) {
		// The table overflows rather than let a word paint over the next cell.
		for (const i of columns) {
			widths[i] = mins[i];
		}
	} else {
		// css-tables-3 §3.9.3's min-content-specified guess: the columns a
		// width was given for reach it before the auto columns grow past
		// their min-content, and grow toward it first when there is less.
		let specified = 0;
		for (const i of columns) {
			specified += fixed[i] ? maxs[i] : mins[i];
		}
		const growing = target < specified
			? columns.filter((i) => fixed[i])
			: columns.filter((i) => !fixed[i]);
		const from = target < specified ? totalMin : specified;
		let room = 0;
		for (const i of growing) {
			room += maxs[i] - mins[i];
		}
		const ratio = room > 0 ? (target - from) / room : 0;
		const grows = new Set(growing);
		for (const i of columns) {
			widths[i] = grows.has(i)
				? mins[i] + (maxs[i] - mins[i]) * ratio
				: target < specified || !fixed[i] ? mins[i] : maxs[i];
		}
	}
}

// CSS 2.1 §17: a column's width is decided by every cell in it, across
// rows, which a flex row per <tr> cannot express.
function layoutTable(
	node: LayoutNode,
	availableWidth: number,
	availableHeight: number,
	widthSpace: AvailableSpace,
	heightSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
	placing: boolean,
): void {
	const paddingBorderRow = getAxisPaddingAndBorder(node, "row", ownerWidth);
	const paddingBorderColumn = getAxisPaddingAndBorder(
		node,
		"column",
		ownerWidth,
	);
	const marginRow = getAxisMargin(node, "row", ownerWidth);
	const marginColumn = getAxisMargin(node, "column", ownerWidth);

	const leftPaddingBorder = getEdgePaddingAndBorder(node, "left", ownerWidth);
	const topPaddingBorder = getEdgePaddingAndBorder(node, "top", ownerWidth);

	const {rows, captions, groups} = collectTableRows(node);
	const {cells, columnCount} = buildTableGrid(rows);

	// Collapsed borders share the one cell both neighbours draw a border
	// in. Where either side has none there is nothing to share, and the
	// neighbours keep their own cells.
	const collapse = node.style.borderCollapse;
	// Per line between tracks: whether every cell ending there has a border
	// on it, whether every cell starting there does, and whether any does.
	const columnLines = getTrackLines(columnCount + 1);
	const rowLines = getTrackLines(rows.length + 1);
	if (collapse) {
		for (const cell of cells) {
			const {border} = cell.node.style;
			markTrackLine(
				columnLines,
				cell.column + cell.colSpan,
				border.right,
				true,
			);
			markTrackLine(columnLines, cell.column, border.left, false);
			markTrackLine(rowLines, cell.row + cell.rowSpan, border.bottom, true);
			markTrackLine(rowLines, cell.row, border.top, false);
		}
	}
	// Entry j is the overlap before column j, summed from the first.
	const columnOverlaps = new Array<number>(columnCount).fill(0);
	for (let j = 1; j < columnCount; j++) {
		columnOverlaps[j] = columnOverlaps[j - 1] + sharesTrackLine(columnLines, j);
	}
	const columnOverlap = columnCount > 0 ? columnOverlaps[columnCount - 1] : 0;
	// The line below row `above` against the line above row `below`, which
	// are the same line unless empty rows lie between them.
	const rowOverlap = (above: number, below: number): number =>
		collapse &&
			rowLines.endsBordered[above + 1] &&
			rowLines.ends[above + 1] &&
			rowLines.startsBordered[below] &&
			rowLines.starts[below]
			? 1
			: 0;

	const innerWidth = !Number.isNaN(availableWidth)
		? Math.max(0, availableWidth - marginRow - paddingBorderRow)
		: NaN;

	const widthIsDefinite =
		widthSpace === "definite" && !Number.isNaN(innerWidth);

	// Fixed layout needs the table's own width, so a table whose width is
	// auto is laid out automatically whatever it asks for.
	const columns = collectColumnWidths(node);
	const columnWidths =
		node.style.tableLayoutFixed &&
			widthIsDefinite &&
			isStyleDimensionDefined(node, "row", ownerWidth)
			? resolveFixedColumnWidths(
				cells,
				columns,
				columnCount,
				innerWidth + columnOverlap,
			)
			: resolveColumnWidths(
				cells,
				columns,
				columnCount,
				!Number.isNaN(innerWidth) ? innerWidth + columnOverlap : NaN,
				widthIsDefinite,
				ownerWidth,
				ownerHeight,
			);

	const columnEdges = new Array<number>(columnCount + 1).fill(0);
	for (let i = 0; i < columnCount; i++) {
		columnEdges[i + 1] = columnEdges[i] + columnWidths[i];
	}

	const columnStart = (index: number) =>
		columnEdges[index] - columnOverlaps[index];
	const spanWidth = (index: number, span: number) =>
		columnEdges[index + span] -
		columnEdges[index] -
		(columnOverlaps[index + span - 1] - columnOverlaps[index]);

	const contentWidth = Math.max(0, columnEdges[columnCount] - columnOverlap);
	if (widthOnly && widthSpace !== "definite" && !placing) {
		setMeasuredWidth(node, contentWidth + paddingBorderRow, ownerWidth);
		return;
	}

	// A caption sits above the grid or below it, as wide as it, in the
	// order the captions come on each side (css2 §17.4.1).
	let captionHeight = 0;
	let captionAboveHeight = 0;
	for (const caption of captions) {
		layoutNode(
			caption,
			contentWidth,
			NaN,
			"definite",
			"indefinite",
			ownerWidth,
			ownerHeight,
			placing,
		);
		caption.result.left = leftPaddingBorder;
		if (!caption.style.captionBelow) {
			caption.result.top = topPaddingBorder + captionAboveHeight;
			captionAboveHeight += caption.result.height;
		}
		captionHeight += caption.result.height;
	}

	const rowHeights = new Array<number>(rows.length).fill(0);
	const fixedRows = new Array<boolean>(rows.length).fill(false);

	// A cell's percentage height is of the table's, and is auto while the
	// table's height is its content's (css2 §10.5), whatever the table
	// sits in. Email builders put height="100%" on every module's cell.
	const tableHeight =
		heightSpace === "definite" &&
			isStyleDimensionDefined(node, "column", ownerHeight)
			? Math.max(0, availableHeight - marginColumn - paddingBorderColumn)
			: NaN;

	// Measured, not placed: the pass below places each cell once, at its
	// row's height. Placing here as well laid every cell out twice, which
	// doubled the work at each level of nested tables.
	for (const cell of cells) {
		const width = spanWidth(cell.column, cell.colSpan);
		if (cell.anonymous) {
			cell.height = stackAnonymousCell(cell.run, width, 0, 0, false);
		} else {
			layoutNode(
				cell.node,
				width,
				NaN,
				"definite",
				"indefinite",
				ownerWidth,
				ownerHeight,
				false,
			);
			// css2 §17.5.3: a cell's height is the least its row takes.
			if (isStyleDimensionDefined(cell.node, "column", tableHeight)) {
				cell.node.result.height = Math.max(
					cell.node.result.height,
					resolveValue(cell.node.style.height, tableHeight),
				);
				if (cell.rowSpan === 1) {
					fixedRows[cell.row] = true;
				}
			}
			cell.height = cell.node.result.height;
		}

		if (cell.rowSpan === 1) {
			rowHeights[cell.row] = Math.max(rowHeights[cell.row], cell.height);
		}
	}

	// CSS 2.1 §17.5.3: the baseline-aligned cells of a row line up their
	// first lines, each moved down to the lowest of them, and the row grows
	// by what that takes.
	const baselines = new Map<TableCell, number>();
	const rowBaselines = new Array<number>(rows.length).fill(-1);
	for (const cell of cells) {
		if (cell.rowSpan !== 1 || cell.node.style.alignContent !== "baseline") {
			continue;
		}
		const baseline = getFirstLineOffset(cell.node, ownerWidth);
		baselines.set(cell, baseline);
		rowBaselines[cell.row] = Math.max(rowBaselines[cell.row], baseline);
	}
	for (const [cell, baseline] of baselines) {
		const shift = rowBaselines[cell.row] - baseline;
		rowHeights[cell.row] = Math.max(rowHeights[cell.row], cell.height + shift);
		if (cell.node.cellBaselineShift !== shift) {
			// Its content moves, which a layout cached for its size would not.
			cell.node.cellBaselineShift = shift;
			cell.node.hasCachedLayout = false;
		}
	}

	for (const cell of cells) {
		if (cell.rowSpan === 1) {
			continue;
		}

		let covered = 0;
		for (let i = 0; i < cell.rowSpan && cell.row + i < rows.length; i++) {
			covered += rowHeights[cell.row + i];
			if (i > 0) {
				covered -= rowOverlap(cell.row + i - 1, cell.row + i);
			}
		}

		const deficit = cell.height - covered;
		if (deficit > 0) {
			const last = Math.min(cell.row + cell.rowSpan - 1, rows.length - 1);
			rowHeights[last] += deficit;
		}
	}

	// A zero-height row (an empty <tr>) shares no border, so it must not
	// consume an overlap, or every later row would move up one.
	const rowTops = new Array<number>(rows.length).fill(0);
	const stackRows = (): number => {
		let cursor = 0;
		let previousVisible = -1;
		for (let i = 0; i < rows.length; i++) {
			if (rowHeights[i] <= 0) {
				rowTops[i] = cursor;
				continue;
			}
			if (previousVisible >= 0) {
				cursor -= rowOverlap(previousVisible, i);
			}
			rowTops[i] = cursor;
			cursor += rowHeights[i];
			previousVisible = i;
		}
		return Math.max(0, cursor);
	};

	let gridHeight = stackRows();
	// css2 §17.5.3: a table taller than its rows gives them the rest.
	if (heightSpace === "definite" && rows.length > 0) {
		const innerHeight = availableHeight - marginColumn - paddingBorderColumn;
		const extra = innerHeight - captionHeight - gridHeight;
		if (extra > 0) {
			distributeRowHeight(rowHeights, fixedRows, extra);
			gridHeight = stackRows();
		}
	}

	const rowStart = (index: number) => rowTops[index];
	const spanHeight = (index: number, span: number) => {
		const last = Math.min(index + span, rows.length) - 1;
		return rowTops[last] + rowHeights[last] - rowTops[index];
	};
	const contentHeight = captionHeight + gridHeight;
	let captionBelowTop = topPaddingBorder + captionAboveHeight + gridHeight;
	for (const caption of captions) {
		if (caption.style.captionBelow) {
			caption.result.top = captionBelowTop;
			captionBelowTop += caption.result.height;
		}
	}

	// CSS 2.1 §17.5.2 and §17.5.3: a table's width and height are the least
	// it takes, and it grows to hold its columns and rows.
	const width = widthSpace === "definite"
		? Math.max(availableWidth - marginRow, contentWidth + paddingBorderRow)
		: contentWidth + paddingBorderRow;
	const height = heightSpace === "definite"
		? Math.max(
			availableHeight - marginColumn,
			contentHeight + paddingBorderColumn,
		)
		: contentHeight + paddingBorderColumn;

	setMeasuredSize(node, width, height, ownerWidth, ownerHeight);

	// Rows and groups are sized here, never through layoutNode, so their
	// independence from the owner is read off their cells here too. A table
	// that never counted as independent was measured afresh for every
	// owner size, at every level of nesting.
	for (const row of rows) {
		if (row.node !== null) {
			row.node.ownerFree = isOwnerFree(row.node);
		}
	}
	for (const group of groups) {
		group.ownerFree = isOwnerFree(group);
	}

	if (!placing) {
		return;
	}

	// Positions are parent-relative: a cell within its row, a row within
	// its group.
	const gridTop = topPaddingBorder + captionAboveHeight;

	// A group spans its own rows, which are consecutive, and a row in one
	// is placed from the group's top.
	const firstRows = new Map<LayoutNode, number>();
	const lastRows = new Map<LayoutNode, number>();
	rows.forEach((row, index) => {
		if (row.group !== null) {
			if (!firstRows.has(row.group)) {
				firstRows.set(row.group, index);
			}
			lastRows.set(row.group, index);
		}
	});
	for (const group of groups) {
		const first = firstRows.get(group);
		group.childrenPlaced = false;
		group.result.left = leftPaddingBorder;
		group.result.width = contentWidth;
		group.result.top = gridTop + (first === undefined ? 0 : rowStart(first));
		group.result.height = first === undefined
			? 0
			: spanHeight(first, lastRows.get(group)! - first + 1);
	}

	const rowLeft = (row: TableRow) => row.group ? 0 : leftPaddingBorder;
	const rowTop = (row: TableRow, index: number) =>
		row.group
			? rowStart(index) - rowStart(firstRows.get(row.group)!)
			: gridTop + rowStart(index);

	rows.forEach((row, index) => {
		if (row.node === null) {
			return;
		}
		row.node.childrenPlaced = false;
		row.node.result.left = rowLeft(row);
		row.node.result.top = rowTop(row, index);
		row.node.result.width = contentWidth;
		row.node.result.height = rowHeights[index];
	});

	for (const cell of cells) {
		const cellWidth = spanWidth(cell.column, cell.colSpan);
		const cellHeight = spanHeight(cell.row, cell.rowSpan);
		// A cell of an anonymous row is placed in the row's parent.
		const row = rows[cell.row];
		const left = row.node === null ? rowLeft(row) : 0;
		const top = row.node === null ? rowTop(row, cell.row) : 0;

		if (cell.anonymous) {
			stackAnonymousCell(
				cell.run,
				cellWidth,
				left + columnStart(cell.column),
				top,
				true,
			);
			continue;
		}

		// The last measure of the cell's text is the one whose line breaks
		// paint.
		layoutNode(
			cell.node,
			cellWidth,
			cellHeight,
			"definite",
			"definite",
			ownerWidth,
			ownerHeight,
			true,
		);

		cell.node.result.left = left + columnStart(cell.column);
		cell.node.result.top = top;
	}

	// A positioned table or part of one contains the absolute boxes in it,
	// as any positioned box does. The table lays its groups and rows out
	// itself, so it lays out theirs too.
	for (const part of [node, ...groups, ...rows.map((row) => row.node)]) {
		if (part === null || (part !== node && !isContainingBlock(part.style))) {
			continue;
		}
		for (const child of getOutOfFlowDescendants(part, false)) {
			layoutAbsoluteChild(part, child);
		}
	}
}

// css-grid-2 §12.2.
interface GridTrack {
	size: CSSValues.TrackSize;
	base: number;

	// Infinity until §12.5 gives an intrinsic or flexible track one.
	growthLimit: number;

	// Infinity without fit-content().
	fitContentLimit: number;

	// §12.5.1: the limit was set from a content contribution one step ago,
	// so the next distribution grows past it.
	infinitelyGrowable: boolean;

	// Scratch for one distribution pass.
	planned: number;
	position: number;

	// An auto-fit track no item took.
	collapsed: boolean;
}

interface GridItem {
	node: LayoutNode;

	// As authored. A null start is still to be auto-placed.
	column: {start: number | null; span: number};
	row: {start: number | null; span: number};

	// Track indices once the implicit grid is normalized to start at 0.
	columnStart: number;
	columnEnd: number;
	rowStart: number;
	rowEnd: number;
}

function trackLength(
	breadth: CSSValues.TrackBreadth,
	ownerSize: number,
): number {
	if (breadth.kind !== "length") {
		return NaN;
	}
	return resolveValue(breadth.value, ownerSize);
}

// A percentage against an indefinite size behaves as auto (css-grid-2 §7.2.1).
function isIntrinsicBreadth(
	breadth: CSSValues.TrackBreadth,
	ownerSize: number,
): boolean {
	return breadth.kind !== "flex" &&
		Number.isNaN(trackLength(breadth, ownerSize));
}

// CSS Grid lets an engine clamp the lines and spans it resolves, as
// browsers do, and none past these fits a terminal.
const MAX_GRID_LINES = 10000;
const MAX_GRID_SPAN = 1000;

// A placed item's area: where it starts and ends on the major axis, then
// on the minor one.
type Area = [number, number, number, number];

// The most cells an item is listed by when it is placed.
const LISTED_AREA_CELLS = 64;

// For counting repeat(auto-fill) repetitions.
function getDefiniteTrackSize(
	size: CSSValues.TrackSize,
	ownerSize: number,
): number {
	const max = trackLength(size.max, ownerSize);
	if (!Number.isNaN(max)) {
		return Math.max(0, max);
	}
	const min = trackLength(size.min, ownerSize);
	return !Number.isNaN(min) ? Math.max(0, min) : 0;
}

function createTrack(size: CSSValues.TrackSize, ownerSize: number): GridTrack {
	const min = trackLength(size.min, ownerSize);
	const max = trackLength(size.max, ownerSize);
	const base = !Number.isNaN(min) ? Math.max(0, min) : 0;
	const limit = !Number.isNaN(max) ? Math.max(0, max) : Infinity;
	let fitContentLimit = Infinity;
	if (size.fitContent) {
		const clamp = resolveValue(size.fitContent, ownerSize);
		if (!Number.isNaN(clamp)) {
			fitContentLimit = Math.max(0, clamp);
		}
	}
	return {
		size,
		base,
		growthLimit: Math.max(limit, base),
		fitContentLimit,
		infinitelyGrowable: false,
		planned: 0,
		position: 0,
		collapsed: false,
	};
}

interface ExpandedTracks {
	sizes: CSSValues.TrackSize[];

	// Line i, for i in [0, sizes.length].
	lineNames: string[][];
	autoFit: {start: number; count: number} | null;
}

// css-grid-2 §7.2.3.2: an auto-fill/auto-fit repeat with no definite
// space repeats once.
function expandTrackList(
	list: CSSValues.TrackList,
	availableSpace: number,
	gap: number,
	ownerSize: number,
): ExpandedTracks {
	const sizes: CSSValues.TrackSize[] = [];
	const lineNames: string[][] = [];
	let autoFit: ExpandedTracks["autoFit"] = null;

	const autoPart = list.parts.find(
		(part) => part.type === "repeat" && typeof part.repeat.count !== "number",
	);

	let repetitions = 1;
	if (autoPart && autoPart.type === "repeat") {
		let fixedSum = 0;
		let fixedCount = 0;
		for (const part of list.parts) {
			if (part === autoPart) {
				continue;
			}
			if (part.type === "track") {
				fixedSum += getDefiniteTrackSize(part.track.size, ownerSize);
				fixedCount++;
				continue;
			}
			const count = typeof part.repeat.count === "number"
				? part.repeat.count
				: 1;
			for (const track of part.repeat.tracks) {
				fixedSum += count * getDefiniteTrackSize(track.size, ownerSize);
				fixedCount += count;
			}
		}
		let repeatSum = 0;
		for (const track of autoPart.repeat.tracks) {
			repeatSum += getDefiniteTrackSize(track.size, ownerSize);
		}
		const perRepetition = repeatSum + autoPart.repeat.tracks.length * gap;
		if (!Number.isNaN(availableSpace) && perRepetition > 0) {
			// n repetitions and the fixed tracks together take
			//   fixedSum + n*repeatSum + (fixedCount + n*repeatTracks - 1)*gap
			// which must not exceed the space; solved for n.
			const room = availableSpace - fixedSum - fixedCount * gap + gap;
			repetitions = Math.max(
				1,
				Math.min(Math.floor(room / perRepetition), MAX_GRID_LINES),
			);
		}
	}

	let pending: string[] = [];
	const emit = (track: CSSValues.TrackListTrack) => {
		lineNames.push(pending.concat(track.names));
		pending = [];
		sizes.push(track.size);
	};

	for (const part of list.parts) {
		if (part.type === "track") {
			emit(part.track);
			continue;
		}
		const repeat = part.repeat;
		const count = typeof repeat.count === "number" ? repeat.count : repetitions;
		const start = sizes.length;
		for (let i = 0; i < count; i++) {
			for (const track of repeat.tracks) {
				emit(track);
			}
			pending = pending.concat(repeat.endNames);
		}
		if (repeat.count === "auto-fit") {
			autoFit = {start, count: sizes.length - start};
		}
	}
	lineNames.push(pending.concat(list.endNames));

	return {sizes, lineNames, autoFit};
}

// An area `foo` names its edges foo-start and foo-end on both axes
// (css-grid-2 §7.3).
function getAreaLineNames(areas: CSSValues.GridAreaMap): {
	columns: Map<string, number[]>;
	rows: Map<string, number[]>;
} {
	const columns = new Map<string, number[]>();
	const rows = new Map<string, number[]>();
	const bounds = new Map<
		string,
		{top: number; left: number; bottom: number; right: number}
	>();

	areas.rows.forEach((row, rowIndex) => {
		row.forEach((name, columnIndex) => {
			if (name === null) {
				return;
			}
			const found = bounds.get(name);
			if (!found) {
				bounds.set(name, {
					top: rowIndex,
					left: columnIndex,
					bottom: rowIndex + 1,
					right: columnIndex + 1,
				});
				return;
			}
			found.top = Math.min(found.top, rowIndex);
			found.left = Math.min(found.left, columnIndex);
			found.bottom = Math.max(found.bottom, rowIndex + 1);
			found.right = Math.max(found.right, columnIndex + 1);
		});
	});

	for (const [name, box] of bounds) {
		addLineName(columns, `${name}-start`, box.left);
		addLineName(columns, `${name}-end`, box.right);
		addLineName(rows, `${name}-start`, box.top);
		addLineName(rows, `${name}-end`, box.bottom);
	}
	return {columns, rows};
}

function addLineName(
	into: Map<string, number[]>,
	name: string,
	line: number,
): void {
	const lines = into.get(name);
	if (!lines) {
		into.set(name, [line]);
		return;
	}
	if (!lines.includes(line)) {
		lines.push(line);
		lines.sort((a, b) => a - b);
	}
}

function collectLineNames(
	expanded: ExpandedTracks,
	fromAreas: Map<string, number[]>,
): Map<string, number[]> {
	const names = new Map<string, number[]>();
	expanded.lineNames.forEach((line, index) => {
		for (const name of line) {
			addLineName(names, name, index);
		}
	});
	for (const [name, lines] of fromAreas) {
		for (const line of lines) {
			addLineName(names, name, line);
		}
	}
	return names;
}

type ResolvedLine =
	{kind: "auto"} |
	{kind: "line"; index: number} |
	{kind: "span"; count: number} |
	{kind: "spanName"; name: string; count: number};

// Outside the explicit grid every implicit line matches the name
// (css-grid-2 §8.3), so a placement on a missing name stays definite.
function getNamedLine(
	names: Map<string, number[]>,
	name: string,
	index: number,
	explicitCount: number,
): number {
	const matches = names.get(name) ?? [];
	if (index > 0) {
		if (matches.length >= index) {
			return matches[index - 1];
		}
		return explicitCount + (index - matches.length);
	}
	const from = matches.length + index;
	if (from >= 0) {
		return matches[from];
	}
	return from;
}

function resolveGridLine(
	placement: CSSValues.GridPlacement,
	names: Map<string, number[]>,
	explicitCount: number,
	edge: "start" | "end",
): ResolvedLine {
	const index = placement.index === null
		? null
		: Math.max(-MAX_GRID_LINES, Math.min(placement.index, MAX_GRID_LINES));
	if (placement.span) {
		const count = Math.max(1, Math.min(index ?? 1, MAX_GRID_SPAN));
		if (placement.name !== null) {
			return {kind: "spanName", name: placement.name, count};
		}
		return {kind: "span", count};
	}
	if (placement.name !== null) {
		// A bare name is tried first as an area's edge on the side it is
		// written on.
		if (index === null) {
			const edgeName = `${placement.name}-${edge}`;
			if (names.has(edgeName)) {
				return {
					kind: "line",
					index: getNamedLine(names, edgeName, 1, explicitCount),
				};
			}
		}
		return {
			kind: "line",
			index: getNamedLine(names, placement.name, index ?? 1, explicitCount),
		};
	}
	if (index === null) {
		return {kind: "auto"};
	}
	return {
		kind: "line",
		index: index > 0 ? index - 1 : explicitCount + index + 1,
	};
}

function getSpanName(
	names: Map<string, number[]>,
	name: string,
	count: number,
	from: number,
	forward: boolean,
): number {
	const matches = names.get(name) ?? [];
	const ordered = forward
		? matches.filter((line) => line > from)
		: matches.filter((line) => line < from).reverse();
	if (ordered.length >= count) {
		return ordered[count - 1];
	}
	const shortfall = count - ordered.length;
	const last = ordered.length > 0 ? ordered[ordered.length - 1] : from;
	return forward ? last + shortfall : last - shortfall;
}

// css-grid-2 §8.3. A null start is left for auto-placement, with its span.
function pairGridLines(
	startLine: ResolvedLine,
	endLine: ResolvedLine,
	names: Map<string, number[]>,
): {start: number | null; span: number} {
	const start = startLine;
	let end = endLine;

	// Two spans: the end one is dropped.
	if (
		(start.kind === "span" || start.kind === "spanName") &&
		(end.kind === "span" || end.kind === "spanName")
	) {
		end = {kind: "auto"};
	}

	if (start.kind === "line" && end.kind === "line") {
		let first = start.index;
		let last = end.index;
		if (last < first) {
			const swap = first;
			first = last;
			last = swap;
		}
		if (last === first) {
			last = first + 1;
		}
		return {start: first, span: last - first};
	}

	if (start.kind === "line") {
		if (end.kind === "span") {
			return {start: start.index, span: end.count};
		}
		if (end.kind === "spanName") {
			const line = getSpanName(names, end.name, end.count, start.index, true);
			return {start: start.index, span: Math.max(1, line - start.index)};
		}
		return {start: start.index, span: 1};
	}

	if (end.kind === "line") {
		if (start.kind === "span") {
			return {start: end.index - start.count, span: start.count};
		}
		if (start.kind === "spanName") {
			const line = getSpanName(
				names,
				start.name,
				start.count,
				end.index,
				false,
			);
			return {start: line, span: Math.max(1, end.index - line)};
		}
		return {start: end.index - 1, span: 1};
	}

	const span = start.kind === "span" || start.kind === "spanName"
		? start.count
		: end.kind === "span" || end.kind === "spanName" ? end.count : 1;
	return {start: null, span: Math.max(1, span)};
}

// Where a dense search put an item: the tracks it was held to on the
// axis it did not search, its spans, and the position.
interface DensePlacement {
	from: number;
	to: number;
	majorSpan: number;
	minorSpan: number;
	major: number;
	minor: number;
}

// The furthest position an earlier search of the same kind reached with
// an item this one would cover wherever it went, or null. That search
// was turned away from every position before it, and what turned it
// away is still there, so this one starts where that one ended.
function findDenseStart(
	placements: DensePlacement[],
	from: number,
	to: number,
	majorSpan: number,
	minorSpan: number,
): DensePlacement | null {
	let start: DensePlacement | null = null;
	for (const placed of placements) {
		if (
			from <= placed.from &&
			to >= placed.to &&
			majorSpan >= placed.majorSpan &&
			minorSpan >= placed.minorSpan &&
			(start === null ||
				placed.major > start.major ||
				(placed.major === start.major && placed.minor > start.minor))
		) {
			start = placed;
		}
	}
	return start;
}

// css-grid-2 §8.5, over a major and a minor axis so that grid-auto-flow:
// column is the same walk with the two swapped.
function autoPlaceItems(
	items: GridItem[],
	explicitColumns: number,
	explicitRows: number,
	flowColumn: boolean,
	dense: boolean,
): void {
	const major = (item: GridItem) => (flowColumn ? item.column : item.row);
	const minor = (item: GridItem) => (flowColumn ? item.row : item.column);
	const explicitMinor = flowColumn ? explicitRows : explicitColumns;

	let minorBase = 0;
	let majorBase = 0;
	for (let index = 0; index < items.length; index++) {
		const item = items[index];
		const min = minor(item).start;
		const maj = major(item).start;
		if (min !== null) {
			minorBase = Math.min(minorBase, min);
		}
		if (maj !== null) {
			majorBase = Math.min(majorBase, maj);
		}
	}

	// §8.5 step 3. An auto minor position still widens the axis by its
	// span, or the item could never be placed.
	let minorEnd = minorBase + explicitMinor;
	for (const item of items) {
		const line = minor(item);
		if (line.start !== null) {
			minorEnd = Math.max(minorEnd, line.start + line.span);
		} else {
			minorEnd = Math.max(minorEnd, minorBase + line.span);
		}
	}

	// An item of a few cells is listed cell by cell, which finds the cell a
	// neighbor wants at once. A larger one is kept as its area alone: an
	// item from line 1 to line 10000 both ways covers 100 million cells.
	const occupied = new Set<string>();
	const areas: Area[] = [];
	const largeAreas: Area[] = [];
	const occupy = (item: GridItem) => {
		const maj = major(item);
		const min = minor(item);
		const area: Area = [
			maj.start!,
			maj.start! + maj.span,
			min.start!,
			min.start! + min.span,
		];
		areas.push(area);
		if (maj.span * min.span > LISTED_AREA_CELLS) {
			largeAreas.push(area);
			return;
		}
		for (let a = 0; a < maj.span; a++) {
			for (let b = 0; b < min.span; b++) {
				occupied.add(`${maj.start! + a}:${min.start! + b}`);
			}
		}
	};
	// The placed item in the way of one at this position, or one of its
	// cells, or null where the position is free. The search goes on past
	// where what is in the way ends, since every position before that
	// meets it again.
	const findBlocker = (
		majorStart: number,
		majorSpan: number,
		minorStart: number,
		minorSpan: number,
	): Area | null => {
		const overlaps = ([a0, a1, b0, b1]: Area) =>
			majorStart < a1 &&
			a0 < majorStart + majorSpan &&
			minorStart < b1 &&
			b0 < minorStart + minorSpan;
		if (majorSpan * minorSpan > LISTED_AREA_CELLS) {
			return areas.find(overlaps) ?? null;
		}
		const large = largeAreas.find(overlaps);
		if (large !== undefined) {
			return large;
		}
		for (let a = 0; a < majorSpan; a++) {
			for (let b = 0; b < minorSpan; b++) {
				if (occupied.has(`${majorStart + a}:${minorStart + b}`)) {
					return [
						majorStart + a,
						majorStart + a + 1,
						minorStart + b,
						minorStart + b + 1,
					];
				}
			}
		}
		return null;
	};

	// §8.5 step 1.
	for (const item of items) {
		if (major(item).start !== null && minor(item).start !== null) {
			occupy(item);
		}
	}

	// §8.5 step 2.
	const rowCursors = new Map<number, number>();
	// A dense search starts over at the first cell for each item, and
	// again passes every item placed since. Where an earlier one ended
	// spares a later one that walk: without it, thousands of items take
	// a search for each that grows with their number squared.
	const denseInRows: DensePlacement[] = [];
	for (const item of items) {
		const maj = major(item);
		const min = minor(item);
		if (maj.start === null || min.start !== null) {
			continue;
		}
		const to = maj.start + maj.span;
		const from = dense
			? findDenseStart(denseInRows, maj.start, to, maj.span, min.span)
				?.minor ?? minorBase
			: (rowCursors.get(maj.start) ?? minorBase);
		let position = from;
		for (
			let blocker = findBlocker(maj.start, maj.span, position, min.span);
			blocker !== null;
			blocker = findBlocker(maj.start, maj.span, position, min.span)
		) {
			position = blocker[3];
		}
		min.start = position;
		if (dense) {
			denseInRows.push({
				from: maj.start,
				to,
				majorSpan: maj.span,
				minorSpan: min.span,
				major: 0,
				minor: position,
			});
		} else {
			rowCursors.set(maj.start, position + min.span);
		}
		occupy(item);
		minorEnd = Math.max(minorEnd, position + min.span);
	}

	// §8.5 step 4.
	let cursorMajor = majorBase;
	let cursorMinor = minorBase;
	const denseInColumns: DensePlacement[] = [];
	const denseAnywhere: DensePlacement[] = [];
	for (const item of items) {
		const maj = major(item);
		const min = minor(item);
		if (maj.start !== null) {
			continue;
		}
		if (dense) {
			const start = min.start !== null
				? findDenseStart(
					denseInColumns,
					min.start,
					min.start + min.span,
					maj.span,
					min.span,
				)
				: findDenseStart(denseAnywhere, 0, 0, maj.span, min.span);
			cursorMajor = start?.major ?? majorBase;
			cursorMinor = start?.minor ?? minorBase;
		}
		if (min.start !== null) {
			if (!dense && min.start < cursorMinor) {
				cursorMajor++;
			}
			if (!dense) {
				cursorMinor = min.start;
			}
			for (
				let blocker = findBlocker(cursorMajor, maj.span, min.start, min.span);
				blocker !== null;
				blocker = findBlocker(cursorMajor, maj.span, min.start, min.span)
			) {
				cursorMajor = blocker[1];
			}
			maj.start = cursorMajor;
			if (dense) {
				denseInColumns.push({
					from: min.start,
					to: min.start + min.span,
					majorSpan: maj.span,
					minorSpan: min.span,
					major: cursorMajor,
					minor: minorBase,
				});
			}
			occupy(item);
			continue;
		}
		// An item wider than the whole minor axis still gets a row of its own.
		const span = Math.min(min.span, Math.max(1, minorEnd - minorBase));
		// Where the first of the items in the way of this row ends. A row
		// searched from its start, and found full, stays full up to there.
		let fullUntil = cursorMinor === minorBase ? Infinity : cursorMajor + 1;
		for (;;) {
			if (cursorMinor + span > minorEnd) {
				cursorMajor = Number.isFinite(fullUntil) ? fullUntil : cursorMajor + 1;
				cursorMinor = minorBase;
				fullUntil = Infinity;
				continue;
			}
			const blocker = findBlocker(cursorMajor, maj.span, cursorMinor, min.span);
			if (blocker === null) {
				break;
			}
			fullUntil = Math.min(fullUntil, blocker[1]);
			cursorMinor = blocker[3];
		}
		maj.start = cursorMajor;
		min.start = cursorMinor;
		occupy(item);
		if (dense) {
			denseAnywhere.push({
				from: 0,
				to: 0,
				majorSpan: maj.span,
				minorSpan: min.span,
				major: cursorMajor,
				minor: cursorMinor,
			});
		} else {
			cursorMinor += min.span;
		}
	}
}

interface TrackSizing {
	node: LayoutNode;
	tracks: GridTrack[];
	items: GridItem[];
	columns: boolean;

	// NaN when the container is indefinite.
	availableSpace: number;
	gap: number;
	ownerSize: number;
	ownerWidth: number;
	ownerHeight: number;

	// The row pass measures an item's height at the width its columns
	// resolved to.
	columnSizes: number[] | null;
	columnGap: number;
	stretchesAutoTracks: boolean;

	// How much a baseline-aligned item will be pushed down to meet its
	// row's furthest baseline (§12.5 step 1). Without it the row is sized a
	// cell short. Null on the column pass.
	baselineShims: Map<LayoutNode, number> | null;

	// The item whose row contribution was found last, and that. An auto row
	// asks for it twice, and it has only one: the height at the item's width.
	measuredItem: GridItem | null;
	measuredHeight: number;
}

function getItemTrackRange(
	sizing: TrackSizing,
	item: GridItem,
): [number, number] {
	return sizing.columns
		? [item.columnStart, item.columnEnd]
		: [item.rowStart, item.rowEnd];
}

function getTrackSpan(
	sizes: number[],
	gap: number,
	start: number,
	end: number,
): number {
	let total = 0;
	for (let i = start; i < end && i < sizes.length; i++) {
		total += sizes[i];
	}
	return total + gap * Math.max(0, end - start - 1);
}

function isStatedSize(
	node: LayoutNode,
	axis: FlexDirection,
	ownerSize: number,
): boolean {
	const value = isRow(axis) ? node.style.width : node.style.height;
	return value.unit !== "percent" &&
		isStyleDimensionDefined(node, axis, ownerSize);
}

function getGridItemContribution(
	sizing: TrackSizing,
	item: GridItem,
	minContent: boolean,
): number {
	if (!sizing.columns && sizing.measuredItem === item) {
		return sizing.measuredHeight;
	}
	const child = item.node;
	const {ownerHeight} = sizing;
	// Percentages are of the grid area, known once the columns are.
	const ownerWidth = sizing.columns
		? NaN
		: getTrackSpan(
			sizing.columnSizes!,
			sizing.columnGap,
			item.columnStart,
			item.columnEnd,
		);
	const marginRow = getAxisMargin(child, "row", ownerWidth);
	// A width or height the item states is its contribution on that axis,
	// as it is the size the item is laid out at (css-grid-2 §6.6). A
	// percentage is of the grid area, which these sizes are finding.
	const width = isStatedSize(child, "row", ownerWidth)
		? boundAxisWithinMinMax(
			child,
			"row",
			resolveValue(child.style.width, ownerWidth),
			ownerWidth,
		) + marginRow
		: NaN;
	if (sizing.columns) {
		const space = {value: width, mode: "definite" as AvailableSpace};
		if (
			Number.isNaN(width) &&
			(child.style.widthSizing === "fit-content" ||
				!applyWidthKeyword(child.style.widthSizing, space, NaN))
		) {
			space.value = minContent ? 0 : NaN;
			space.mode = minContent ? "shrink-to-fit" : "indefinite";
		}
		layoutNode(
			child,
			space.value,
			NaN,
			space.mode,
			"indefinite",
			ownerWidth,
			ownerHeight,
			false,
		);
		return child.result.width + marginRow;
	}
	// The row is not known, so a percentage of it does not count.
	const height = isStatedSize(child, "column", NaN)
		? boundAxisWithinMinMax(
			child,
			"column",
			resolveValue(child.style.height, NaN),
			NaN,
		) + getAxisMargin(child, "column", ownerWidth)
		: NaN;
	const space = {value: width, mode: "definite" as AvailableSpace};
	if (Number.isNaN(width)) {
		space.value = ownerWidth;
		applyWidthKeyword(child.style.widthSizing, space, space.value);
	}
	layoutNode(
		child,
		space.value,
		height,
		space.mode,
		Number.isNaN(height) ? "indefinite" : "definite",
		ownerWidth,
		NaN,
		false,
	);
	sizing.measuredItem = item;
	sizing.measuredHeight =
		child.result.height +
		getAxisMargin(child, "column", sizing.ownerWidth) +
		(sizing.baselineShims?.get(child) ?? 0);
	return sizing.measuredHeight;
}

/** The items of each row that align by baseline, where two or more do. */
function getBaselineGroups(node: LayoutNode, items: GridItem[]): GridItem[][] {
	const rows = new Map<number, GridItem[]>();
	for (const item of items) {
		if (getGridSelfAlign(node, item.node, false) !== "baseline") {
			continue;
		}
		const group = rows.get(item.rowStart);
		if (group) {
			group.push(item);
		} else {
			rows.set(item.rowStart, [item]);
		}
	}
	return [...rows.values()].filter((group) => group.length > 1);
}

// css-grid-2 §10.1, over this engine's baseline (getBaselineWithinBorderBox).
function measureBaselineShims(
	node: LayoutNode,
	items: GridItem[],
	columnSizes: number[],
	columnGap: number,
	ownerWidth: number,
	ownerHeight: number,
): Map<LayoutNode, number> {
	const shims = new Map<LayoutNode, number>();
	for (const group of getBaselineGroups(node, items)) {
		const baselines = new Map<GridItem, number>();
		let furthest = 0;
		for (const item of group) {
			layoutNode(
				item.node,
				getTrackSpan(columnSizes, columnGap, item.columnStart, item.columnEnd),
				NaN,
				"definite",
				"indefinite",
				ownerWidth,
				ownerHeight,
				false,
			);
			const baseline =
				resolveMargin(item.node.style.margin.top, ownerWidth) +
				getBaselineWithinBorderBox(item.node, ownerWidth);
			baselines.set(item, baseline);
			furthest = Math.max(furthest, baseline);
		}
		for (const item of group) {
			shims.set(item.node, furthest - baselines.get(item)!);
		}
	}
	return shims;
}

// css-grid-2 §6.6 and §12.4: an item's specified minimum size, or where
// that is auto, its content-based minimum, which a fixed max on the one
// track the item sits in caps.
function spansFlexibleTrack(
	sizing: TrackSizing,
	start: number,
	end: number,
): boolean {
	for (let index = start; index < end; index++) {
		if (sizing.tracks[index].size.max.kind === "flex") {
			return true;
		}
	}
	return false;
}

function getMinimumContribution(
	sizing: TrackSizing,
	item: GridItem,
	start: number,
	end: number,
): number {
	const child = item.node;
	const axis = sizing.columns ? "row" : "column";
	if (isStatedSize(child, axis, NaN)) {
		return getGridItemContribution(sizing, item, true);
	}
	const specified = resolveValue(
		sizing.columns ? child.style.minWidth : child.style.minHeight,
		NaN,
	);
	// The automatic minimum across a flexible track is 0 (css-grid-2 §6.6).
	const minimum =
		Number.isNaN(specified) &&
			end - start > 1 &&
			spansFlexibleTrack(sizing, start, end)
			? 0
			: specified;
	if (!Number.isNaN(minimum)) {
		return (
			Math.max(
				minimum,
				getAxisPaddingAndBorder(child, axis, sizing.ownerWidth),
			) + getAxisMargin(child, axis, sizing.ownerWidth)
		);
	}
	const minContent = getGridItemContribution(sizing, item, true);
	if (end - start === 1) {
		const max = trackLength(sizing.tracks[start].size.max, sizing.ownerSize);
		if (!Number.isNaN(max)) {
			return Math.min(minContent, Math.max(0, max));
		}
	}
	return minContent;
}

const EPSILON = 0.0001;

// css-grid-2 §12.6.
function distributeExtraSpace(
	tracks: GridTrack[],
	indices: number[],
	space: number,
	toLimits: boolean,
	affected: (track: GridTrack) => boolean,
	beyondLimit: (track: GridTrack) => boolean,
): void {
	if (!(space > EPSILON)) {
		return;
	}
	const receivers = indices.filter((index) => affected(tracks[index]));
	if (receivers.length === 0) {
		return;
	}

	for (const index of receivers) {
		tracks[index].planned = 0;
	}

	const getStart = (track: GridTrack) =>
		toLimits
			? track.growthLimit === Infinity ? track.base : track.growthLimit
			: track.base;
	// A growth limit has nothing to grow toward unless it is infinitely
	// growable, and then only up to a fit-content() clamp (§12.5.1).
	const getLimit = (track: GridTrack) =>
		toLimits
			? Math.min(
				track.infinitelyGrowable ? Infinity : track.growthLimit,
				track.fitContentLimit,
			)
			: track.growthLimit;

	let remaining = space;
	const frozen = new Set<number>();
	while (remaining > EPSILON && frozen.size < receivers.length) {
		const open = receivers.filter((index) => !frozen.has(index));
		const share = remaining / open.length;
		let used = 0;
		for (const index of open) {
			const track = tracks[index];
			const limit = getLimit(track);
			const room = limit === Infinity
				? Infinity
				: Math.max(0, limit - getStart(track) - track.planned);
			const growth = Math.min(share, room);
			track.planned += growth;
			used += growth;
			if (growth < share - EPSILON) {
				frozen.add(index);
			}
		}
		remaining -= used;
		if (used <= EPSILON) {
			break;
		}
	}

	if (remaining > EPSILON) {
		const open = receivers.filter((index) => beyondLimit(tracks[index]));
		if (open.length > 0) {
			const share = remaining / open.length;
			for (const index of open) {
				tracks[index].planned += share;
			}
		}
	}

	for (const index of receivers) {
		const track = tracks[index];
		if (toLimits) {
			const from = getStart(track);
			track.growthLimit = Math.min(from + track.planned, track.fitContentLimit);
			if (track.growthLimit < track.base) {
				track.growthLimit = track.base;
			}
		} else {
			track.base += track.planned;
			if (track.growthLimit !== Infinity && track.growthLimit < track.base) {
				track.growthLimit = track.base;
			}
		}
		track.planned = 0;
	}
}

// css-grid-2 §12.5.
// Grows the flexible tracks `affected` names among those an item spans until
// they hold its contribution.
function growFlexibleTracks(
	sizing: TrackSizing,
	start: number,
	end: number,
	contribution: number,
	affected: (track: GridTrack) => boolean,
): void {
	const {tracks} = sizing;
	let space = contribution - sizing.gap * (end - start - 1);
	let factors = 0;
	for (let index = start; index < end; index++) {
		const {base, size} = tracks[index];
		space -= base;
		if (size.max.kind === "flex" && affected(tracks[index])) {
			factors += size.max.factor;
		}
	}
	if (space <= EPSILON || factors <= 0) {
		return;
	}
	for (let index = start; index < end; index++) {
		const {max} = tracks[index].size;
		if (max.kind === "flex" && affected(tracks[index])) {
			tracks[index].base += (space * max.factor) / factors;
		}
	}
}

function resolveIntrinsicTrackSizes(sizing: TrackSizing): void {
	const {tracks, items, ownerSize} = sizing;

	const intrinsicMin = (track: GridTrack) =>
		isIntrinsicBreadth(track.size.min, ownerSize);
	const intrinsicMax = (track: GridTrack) =>
		isIntrinsicBreadth(track.size.max, ownerSize);
	const contentMin = (track: GridTrack) =>
		track.size.min.kind === "min-content";
	const maxContentMin = (track: GridTrack) =>
		track.size.min.kind === "max-content";

	const limits = new Array<number>(tracks.length).fill(-Infinity);
	for (let position = 0; position < items.length; position++) {
		const item = items[position];
		const [start, end] = getItemTrackRange(sizing, item);
		if (end - start !== 1) {
			continue;
		}
		const track = tracks[start];
		if (track.collapsed) {
			continue;
		}
		if (!intrinsicMin(track) && !intrinsicMax(track)) {
			continue;
		}

		if (intrinsicMin(track)) {
			const kind = track.size.min.kind;
			const floor = kind === "min-content"
				? getGridItemContribution(sizing, item, true)
				: kind === "max-content"
						? getGridItemContribution(sizing, item, false)
						: getMinimumContribution(sizing, item, start, end);
			track.base = Math.max(track.base, floor);
		}
		if (intrinsicMax(track)) {
			const limit = track.size.max.kind === "min-content"
				? getGridItemContribution(sizing, item, true)
				: getGridItemContribution(sizing, item, false);
			limits[start] = Math.max(limits[start], limit);
		}
	}
	tracks.forEach((track, index) => {
		if (track.collapsed || !intrinsicMax(track)) {
			return;
		}
		if (limits[index] === -Infinity) {
			return;
		}
		track.growthLimit = Math.min(limits[index], track.fitContentLimit);
		if (track.growthLimit < track.base) {
			track.growthLimit = track.base;
		}
	});

	const spanning = items
		.filter((item) => {
			const [start, end] = getItemTrackRange(sizing, item);
			return end - start > 1 && !spansFlexibleTrack(sizing, start, end);
		})
		.sort((a, b) => {
			const [aStart, aEnd] = getItemTrackRange(sizing, a);
			const [bStart, bEnd] = getItemTrackRange(sizing, b);
			return aEnd - aStart - (bEnd - bStart);
		});

	for (const item of spanning) {
		const [start, end] = getItemTrackRange(sizing, item);
		const indices: number[] = [];
		for (let i = start; i < end; i++) {
			if (!tracks[i].collapsed) {
				indices.push(i);
			}
		}
		if (indices.length === 0) {
			continue;
		}
		const gaps = sizing.gap * Math.max(0, indices.length - 1);
		const baseSum = indices.reduce((sum, i) => sum + tracks[i].base, 0);
		// Re-summed per step. A sum taken before an earlier step grew a track
		// would count the same space twice.
		const limitSum = () => indices.reduce(
			(sum, i) =>
				sum +
				(tracks[i].growthLimit === Infinity
					? tracks[i].base
					: tracks[i].growthLimit),
			0,
		);

		const minContent = getGridItemContribution(sizing, item, true);
		const maxContent = getGridItemContribution(sizing, item, false);
		const minimum = getMinimumContribution(sizing, item, start, end);

		// 1. intrinsic minimums
		distributeExtraSpace(
			tracks,
			indices,
			minimum - baseSum - gaps,
			false,
			intrinsicMin,
			intrinsicMax,
		);
		// 2. content-based minimums
		distributeExtraSpace(
			tracks,
			indices,
			minContent - indices.reduce((sum, i) => sum + tracks[i].base, 0) - gaps,
			false,
			contentMin,
			intrinsicMax,
		);
		// 3. max-content minimums
		distributeExtraSpace(
			tracks,
			indices,
			maxContent - indices.reduce((sum, i) => sum + tracks[i].base, 0) - gaps,
			false,
			maxContentMin,
			intrinsicMax,
		);
		// 4. intrinsic maximums
		const wasInfinite = indices.map(
			(index) => tracks[index].growthLimit === Infinity,
		);
		distributeExtraSpace(
			tracks,
			indices,
			minContent - limitSum() - gaps,
			true,
			intrinsicMax,
			intrinsicMax,
		);
		// A limit this step made finite is the item's contribution, not the
		// author's size, so the next step may grow past it.
		indices.forEach((index, at) => {
			tracks[index].infinitelyGrowable =
				wasInfinite[at] && tracks[index].growthLimit !== Infinity;
		});
		// 5. max-content maximums, `auto` among them (css-grid-2 §7.2.3).
		const maxContentMax = (track: GridTrack) =>
			track.size.max.kind === "max-content" || track.size.max.kind === "auto";
		distributeExtraSpace(
			tracks,
			indices,
			maxContent - limitSum() - gaps,
			true,
			maxContentMax,
			maxContentMax,
		);
		for (const index of indices) {
			tracks[index].infinitelyGrowable = false;
		}
	}

	// Across a flexible track only the flexible ones grow, by flex factor
	// (css-grid-2 §12.5 step 4).
	for (let position = 0; position < items.length; position++) {
		const item = items[position];
		const [start, end] = getItemTrackRange(sizing, item);
		if (end - start < 2 || !spansFlexibleTrack(sizing, start, end)) {
			continue;
		}
		growFlexibleTracks(
			sizing,
			start,
			end,
			getMinimumContribution(sizing, item, start, end),
			intrinsicMin,
		);
		growFlexibleTracks(
			sizing,
			start,
			end,
			getGridItemContribution(sizing, item, true),
			contentMin,
		);
		growFlexibleTracks(
			sizing,
			start,
			end,
			getGridItemContribution(sizing, item, false),
			maxContentMin,
		);
	}

	for (const track of tracks) {
		if (track.growthLimit === Infinity) {
			track.growthLimit = track.base;
		}
	}
}

// css-grid-2 §12.7.1: freeze every flexible track whose base exceeds its
// share, and divide again.
function findFrSize(
	tracks: GridTrack[],
	indices: number[],
	spaceToFill: number,
): number {
	const inflexible = new Set<number>();
	for (;;) {
		let leftover = spaceToFill;
		let factorSum = 0;
		for (const index of indices) {
			const track = tracks[index];
			if (track.size.max.kind !== "flex" || inflexible.has(index)) {
				leftover -= track.base;
			} else {
				factorSum += track.size.max.factor;
			}
		}
		// A total below 1 leaves space unclaimed. `0.5fr` takes half of `1fr`.
		const hypothetical = leftover / Math.max(1, factorSum);
		if (factorSum <= 0) {
			return 0;
		}

		let restart = false;
		for (const index of indices) {
			const track = tracks[index];
			if (track.size.max.kind !== "flex" || inflexible.has(index)) {
				continue;
			}
			if (track.base > hypothetical * track.size.max.factor + EPSILON) {
				inflexible.add(index);
				restart = true;
			}
		}
		if (!restart) {
			return Math.max(0, hypothetical);
		}
	}
}

// css-grid-2 §12.3.
function sizeTracks(sizing: TrackSizing): void {
	const {tracks, availableSpace, gap} = sizing;
	const live = tracks.filter((track) => !track.collapsed).length;
	const gaps = gap * Math.max(0, live - 1);

	resolveIntrinsicTrackSizes(sizing);

	// §12.6.
	if (!Number.isNaN(availableSpace)) {
		let used = gaps;
		for (const track of tracks) {
			used += track.base;
		}
		let free = availableSpace - used;
		if (free > EPSILON) {
			const open = tracks.filter(
				(track) => !track.collapsed && track.growthLimit > track.base + EPSILON,
			);
			const frozen = new Set<GridTrack>();
			while (free > EPSILON && frozen.size < open.length) {
				const growing = open.filter((track) => !frozen.has(track));
				const share = free / growing.length;
				let taken = 0;
				for (const track of growing) {
					const room = track.growthLimit - track.base;
					const growth = Math.min(share, room);
					track.base += growth;
					taken += growth;
					if (growth < share - EPSILON) {
						frozen.add(track);
					}
				}
				free -= taken;
				if (taken <= EPSILON) {
					break;
				}
			}
		}
	} else {
		for (const track of tracks) {
			if (track.growthLimit > track.base) {
				track.base = track.growthLimit;
			}
		}
	}

	// §12.7.
	const flexIndices: number[] = [];
	tracks.forEach((track, index) => {
		if (!track.collapsed && track.size.max.kind === "flex") {
			flexIndices.push(index);
		}
	});
	if (flexIndices.length > 0) {
		const all = tracks
			.map((_, index) => index)
			.filter((index) => !tracks[index].collapsed);
		let frSize: number;
		if (!Number.isNaN(availableSpace)) {
			frSize = findFrSize(tracks, all, availableSpace - gaps);
		} else {
			// §12.7.1, indefinite: the largest any one flexible track demands.
			frSize = 0;
			for (const index of flexIndices) {
				const factor = (tracks[index].size.max as {factor: number}).factor;
				frSize = Math.max(frSize, tracks[index].base / Math.max(factor, 1));
			}
			for (const item of sizing.items) {
				const [start, end] = getItemTrackRange(sizing, item);
				let spansFlex = false;
				for (let i = start; i < end; i++) {
					if (tracks[i].size.max.kind === "flex") {
						spansFlex = true;
					}
				}
				if (!spansFlex) {
					continue;
				}
				const indices: number[] = [];
				for (let i = start; i < end; i++) {
					if (!tracks[i].collapsed) {
						indices.push(i);
					}
				}
				const contribution = getGridItemContribution(sizing, item, false);
				frSize = Math.max(
					frSize,
					findFrSize(
						tracks,
						indices,
						contribution - gap * Math.max(0, indices.length - 1),
					),
				);
			}
		}
		for (const index of flexIndices) {
			const factor = (tracks[index].size.max as {factor: number}).factor;
			tracks[index].base = Math.max(tracks[index].base, frSize * factor);
		}
	}

	// §12.8.
	if (sizing.stretchesAutoTracks && !Number.isNaN(availableSpace)) {
		const stretchable = tracks.filter(
			(track) => !track.collapsed && track.size.max.kind === "auto",
		);
		if (stretchable.length > 0) {
			let used = gaps;
			for (const track of tracks) {
				used += track.base;
			}
			const free = availableSpace - used;
			if (free > EPSILON) {
				const share = free / stretchable.length;
				for (const track of stretchable) {
					track.base += share;
				}
			}
		}
	}
}

// `normal` and `stretch` give the free space to the tracks (css-align-3 §12.8).
type ContentAlign =
	"start" |
	"center" |
	"end" |
	"space-between" |
	"space-around" |
	"space-evenly" |
	"stretch";

function getContentAlign(value: Justify | Align): ContentAlign {
	switch (value) {
		case "flex-end":
			return "end";
		case "center":
		case "space-between":
		case "space-around":
		case "space-evenly":
		case "stretch":
			return value;
		case "normal":
			return "stretch";
		default:
			return "start";
	}
}

/** The room before the first of `count` things, and that added between. */
function distributeSpace(
	align: ContentAlign,
	free: number,
	count: number,
): {leading: number; between: number} {
	const shared = Math.max(free, 0);
	switch (align) {
		case "center":
			return {leading: free / 2, between: 0};
		case "end":
			return {leading: free, between: 0};
		case "space-between":
			return {leading: 0, between: count > 1 ? shared / (count - 1) : 0};
		case "space-around":
			return {
				leading: count > 0 ? shared / count / 2 : 0,
				between: count > 0 ? shared / count : 0,
			};
		case "space-evenly":
			return {leading: shared / (count + 1), between: shared / (count + 1)};
		default:
			return {leading: 0, between: 0};
	}
}

// `normal` on a grid item means stretch (css-align-3 §4.2).
function getGridSelfAlign(
	container: LayoutNode,
	item: LayoutNode,
	inline: boolean,
): Align {
	const own = inline ? item.style.justifySelf : item.style.alignSelf;
	const fallback = inline
		? container.style.justifyItems
		: container.style.alignItems;
	const value = own === "auto" ? fallback : own;
	return value === "auto" || value === "normal" ? "stretch" : value;
}

function positionTracks(
	tracks: GridTrack[],
	free: number,
	gap: number,
	align: ContentAlign,
): void {
	const {leading, between} = distributeSpace(
		align,
		free,
		tracks.filter((track) => !track.collapsed).length,
	);

	let cursor = leading;
	for (const track of tracks) {
		track.position = cursor;
		if (track.collapsed) {
			continue;
		}
		cursor += track.base + gap + between;
	}
}

function layoutGridItem(
	node: LayoutNode,
	item: GridItem,
	areaLeft: number,
	areaTop: number,
	areaWidth: number,
	areaHeight: number,
	placing: boolean,
): void {
	// The area is the item's containing block (css-grid-2 §6.4).
	const ownerWidth = areaWidth;
	const ownerHeight = areaHeight;
	const child = item.node;
	const justify = getGridSelfAlign(node, child, true);
	const align = getGridSelfAlign(node, child, false);

	const autoLeft = child.style.margin.left.unit === "auto";
	const autoRight = child.style.margin.right.unit === "auto";
	const autoTop = child.style.margin.top.unit === "auto";
	const autoBottom = child.style.margin.bottom.unit === "auto";

	const marginRow = getAxisMargin(child, "row", ownerWidth);
	const marginColumn = getAxisMargin(child, "column", ownerWidth);

	const childWidth = {value: NaN, mode: "indefinite" as AvailableSpace};
	const childHeight = {value: NaN, mode: "indefinite" as AvailableSpace};

	if (isStyleDimensionDefined(child, "row", ownerWidth)) {
		childWidth.value =
			boundAxisWithinMinMax(
				child,
				"row",
				resolveValue(child.style.width, ownerWidth),
				areaWidth,
			) + marginRow;
		childWidth.mode = "definite";
	} else if (
		applyWidthKeyword(
			child.style.widthSizing,
			childWidth,
			Math.max(0, areaWidth),
		)
	) {
		// Only an auto width stretches.
	} else if (justify === "stretch" && !autoLeft && !autoRight) {
		// The request includes the item's margins, which the box subtracts
		// itself.
		childWidth.value = Math.max(0, areaWidth);
		childWidth.mode = "definite";
	} else {
		childWidth.value = Math.max(0, areaWidth);
		childWidth.mode = "shrink-to-fit";
	}

	if (isStyleDimensionDefined(child, "column", ownerHeight)) {
		childHeight.value =
			boundAxisWithinMinMax(
				child,
				"column",
				resolveValue(child.style.height, ownerHeight),
				areaHeight,
			) + marginColumn;
		childHeight.mode = "definite";
	} else if (align === "stretch" && !autoTop && !autoBottom) {
		childHeight.value = Math.max(0, areaHeight);
		childHeight.mode = "definite";
	} else {
		childHeight.value = Math.max(0, areaHeight);
		childHeight.mode = "shrink-to-fit";
	}

	layoutWithinMax(
		child,
		childWidth,
		childHeight,
		ownerWidth,
		ownerHeight,
		placing,
	);

	if (!placing) {
		return;
	}

	const freeX = areaWidth - child.result.width - marginRow;
	const freeY = areaHeight - child.result.height - marginColumn;

	child.result.left =
		areaLeft +
		getAlignmentOffset(justify, freeX, autoLeft, autoRight) +
		resolveMargin(child.style.margin.left, ownerWidth);
	child.result.top =
		areaTop +
		getAlignmentOffset(align, freeY, autoTop, autoBottom) +
		resolveMargin(child.style.margin.top, ownerWidth);
}

// Auto margins take the space before alignment does (css-align-3 §5.3).
function getAlignmentOffset(
	align: Align,
	free: number,
	leadingAuto: boolean,
	trailingAuto: boolean,
): number {
	if (leadingAuto && trailingAuto) {
		return Math.max(free, 0) / 2;
	}
	if (leadingAuto) {
		return Math.max(free, 0);
	}
	if (trailingAuto) {
		return 0;
	}
	switch (align) {
		case "center":
			return free / 2;
		case "flex-end":
			return free;
		default:
			return 0;
	}
}

// css-grid-2 §10.1.
function alignGridBaselines(
	node: LayoutNode,
	items: GridItem[],
	ownerWidth: number,
): void {
	for (const group of getBaselineGroups(node, items)) {
		let furthest = 0;
		for (const item of group) {
			furthest = Math.max(
				furthest,
				getBaselineWithinBorderBox(item.node, ownerWidth),
			);
		}
		for (const item of group) {
			item.node.result.top +=
				furthest - getBaselineWithinBorderBox(item.node, ownerWidth);
		}
	}
}

function snapTrackSizes(tracks: GridTrack[], gap: number): number[] {
	const sizes = new Array<number>(tracks.length).fill(0);
	let edge = 0;
	tracks.forEach((track, index) => {
		const next = edge + track.base;
		sizes[index] = roundValue(next, false) - roundValue(edge, false);
		edge = track.collapsed ? next : next + gap;
	});
	return sizes;
}

function buildTracks(
	count: number,
	base: number,
	template: ExpandedTracks,
	autoSizes: CSSValues.TrackSize[],
	ownerSize: number,
): GridTrack[] {
	const tracks: GridTrack[] = [];
	let implicit = 0;
	for (let i = 0; i < count; i++) {
		const line = base + i;
		const explicit = line >= 0 && line < template.sizes.length;
		const size = explicit
			? template.sizes[line]
			: autoSizes[implicit++ % autoSizes.length];
		tracks.push(createTrack(size, ownerSize));
	}
	return tracks;
}

// css-grid-2 §7.2.3.2.
function collapseAutoFit(
	tracks: GridTrack[],
	template: ExpandedTracks,
	base: number,
	occupiedTracks: Set<number>,
): void {
	if (!template.autoFit) {
		return;
	}
	for (let i = 0; i < template.autoFit.count; i++) {
		const index = template.autoFit.start + i - base;
		if (index < 0 || index >= tracks.length) {
			continue;
		}
		if (occupiedTracks.has(index)) {
			continue;
		}
		tracks[index].collapsed = true;
		tracks[index].base = 0;
		tracks[index].growthLimit = 0;
	}
}

function getTrackTotal(tracks: GridTrack[], gap: number): number {
	let total = 0;
	let live = 0;
	for (const track of tracks) {
		if (track.collapsed) {
			continue;
		}
		total += track.base;
		live++;
	}
	return total + gap * Math.max(0, live - 1);
}

// A line has two positions once tracks are spread by justify-content or
// a gap. An area takes the inner pair, so the space between tracks
// stays between them.
function getLineStart(tracks: GridTrack[], line: number): number {
	if (tracks.length === 0) {
		return 0;
	}
	if (line >= tracks.length) {
		const last = tracks[tracks.length - 1];
		return last.position + last.base;
	}
	return tracks[Math.max(0, line)].position;
}

function getLineEnd(tracks: GridTrack[], line: number): number {
	if (tracks.length === 0) {
		return 0;
	}
	const track = tracks[Math.min(Math.max(0, line - 1), tracks.length - 1)];
	return track.position + track.base;
}

// css-grid-2 §12.1. Columns before rows, because a row contribution is
// a height, and a paragraph's height depends on where it wraps.
function layoutGrid(
	node: LayoutNode,
	availableWidth: number,
	availableHeight: number,
	widthSpace: AvailableSpace,
	heightSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
	placing: boolean,
): void {
	const paddingBorderRow = getAxisPaddingAndBorder(node, "row", ownerWidth);
	const paddingBorderColumn = getAxisPaddingAndBorder(
		node,
		"column",
		ownerWidth,
	);
	const marginRow = getAxisMargin(node, "row", ownerWidth);
	const marginColumn = getAxisMargin(node, "column", ownerWidth);
	const contentLeft = getEdgePaddingAndBorder(node, "left", ownerWidth);
	const contentTop = getEdgePaddingAndBorder(node, "top", ownerWidth);

	const innerWidth = !Number.isNaN(availableWidth)
		? Math.max(0, availableWidth - marginRow - paddingBorderRow)
		: NaN;
	const innerHeight = !Number.isNaN(availableHeight)
		? getInnerHeight(node, availableHeight - marginColumn, paddingBorderColumn)
		: NaN;

	const columnGap = node.style.gap["column"];
	const rowGap = node.style.gap["row"];

	const definiteWidth = widthSpace === "definite" && !Number.isNaN(innerWidth);
	const definiteHeight =
		heightSpace === "definite" && !Number.isNaN(innerHeight);

	const children: LayoutNode[] = [];
	for (const child of node.children) {
		if (child.style.displayType === "none") {
			zeroLayout(child);
			continue;
		}
		resolveNodeMargins(child, ownerWidth);
		if (isOutOfFlowType(child.style.positionType)) {
			continue;
		}
		children.push(child);
	}
	// Auto-placement runs in order-modified document order (css-grid-2 §8.5).
	if (children.some((child) => child.style.order !== 0)) {
		children.sort((a, b) => a.style.order - b.style.order);
	}

	const areas = node.style.gridTemplateAreas;
	const fromAreas = areas
		? getAreaLineNames(areas)
		: {columns: new Map<string, number[]>(), rows: new Map<string, number[]>()};

	const columnTemplate = expandTrackList(
		node.style.gridTemplateColumns,
		definiteWidth ? innerWidth : NaN,
		columnGap,
		innerWidth,
	);
	const rowTemplate = expandTrackList(
		node.style.gridTemplateRows,
		definiteHeight ? innerHeight : NaN,
		rowGap,
		innerHeight,
	);

	const explicitColumns = Math.max(
		columnTemplate.sizes.length,
		areas ? areas.columnCount : 0,
	);
	const explicitRows = Math.max(
		rowTemplate.sizes.length,
		areas ? areas.rows.length : 0,
	);

	const columnNames = collectLineNames(columnTemplate, fromAreas.columns);
	const rowNames = collectLineNames(rowTemplate, fromAreas.rows);

	const items: GridItem[] = children.map((child) => ({
		node: child,
		column: pairGridLines(
			resolveGridLine(
				child.style.gridColumnStart,
				columnNames,
				explicitColumns,
				"start",
			),
			resolveGridLine(
				child.style.gridColumnEnd,
				columnNames,
				explicitColumns,
				"end",
			),
			columnNames,
		),
		row: pairGridLines(
			resolveGridLine(
				child.style.gridRowStart,
				rowNames,
				explicitRows,
				"start",
			),
			resolveGridLine(child.style.gridRowEnd, rowNames, explicitRows, "end"),
			rowNames,
		),
		columnStart: 0,
		columnEnd: 0,
		rowStart: 0,
		rowEnd: 0,
	}));

	autoPlaceItems(
		items,
		explicitColumns,
		explicitRows,
		node.style.gridAutoFlowColumn,
		node.style.gridAutoFlowDense,
	);

	// Normalized so that track 0 is the start-most track.
	let columnBase = 0;
	let rowBase = 0;
	let columnLast = explicitColumns;
	let rowLast = explicitRows;
	for (const item of items) {
		columnBase = Math.min(columnBase, item.column.start!);
		rowBase = Math.min(rowBase, item.row.start!);
		columnLast = Math.max(columnLast, item.column.start! + item.column.span);
		rowLast = Math.max(rowLast, item.row.start! + item.row.span);
	}
	const columnCount = Math.max(0, columnLast - columnBase);
	const rowCount = Math.max(0, rowLast - rowBase);
	for (const item of items) {
		item.columnStart = item.column.start! - columnBase;
		item.columnEnd = item.columnStart + item.column.span;
		item.rowStart = item.row.start! - rowBase;
		item.rowEnd = item.rowStart + item.row.span;
	}

	const occupiedColumns = new Set<number>();
	const occupiedRows = new Set<number>();
	for (const item of items) {
		for (let i = item.columnStart; i < item.columnEnd; i++) {
			occupiedColumns.add(i);
		}
		for (let i = item.rowStart; i < item.rowEnd; i++) {
			occupiedRows.add(i);
		}
	}

	const inlineAlign = getContentAlign(node.style.justifyContent);
	const blockAlign = getContentAlign(node.style.alignContent);

	const sizeColumns = (space: number): GridTrack[] => {
		const tracks = buildTracks(
			columnCount,
			columnBase,
			columnTemplate,
			node.style.gridAutoColumns,
			innerWidth,
		);
		collapseAutoFit(tracks, columnTemplate, columnBase, occupiedColumns);
		sizeTracks({
			node,
			tracks,
			items,
			columns: true,
			availableSpace: space,
			gap: columnGap,
			ownerSize: innerWidth,
			ownerWidth,
			ownerHeight,
			columnSizes: null,
			columnGap,
			stretchesAutoTracks: inlineAlign === "stretch",
			baselineShims: null,
			measuredItem: null,
			measuredHeight: 0,
		});
		return tracks;
	};

	let columnTracks = sizeColumns(definiteWidth ? innerWidth : NaN);
	let columnsTotal = getTrackTotal(columnTracks, columnGap);
	// A shrink-to-fit grid that overflows its bound is re-sized against it.
	if (
		widthSpace === "shrink-to-fit" &&
		!Number.isNaN(innerWidth) &&
		columnsTotal > innerWidth + EPSILON
	) {
		columnTracks = sizeColumns(innerWidth);
		columnsTotal = getTrackTotal(columnTracks, columnGap);
	}
	// A minimum that makes the grid wider than its columns is the space
	// they are sized in, as a width would be (css-grid-2 §12.1).
	if (widthSpace !== "definite") {
		const minimum =
			boundAxis(
				node,
				"row",
				columnsTotal + paddingBorderRow,
				ownerWidth,
				ownerWidth,
			) - paddingBorderRow;
		if (minimum > columnsTotal + EPSILON) {
			columnTracks = sizeColumns(minimum);
			columnsTotal = getTrackTotal(columnTracks, columnGap);
		}
	}

	const columnSizes = columnTracks.map((track) => track.base);
	const baselineShims = measureBaselineShims(
		node,
		items,
		columnSizes,
		columnGap,
		ownerWidth,
		ownerHeight,
	);

	const sizeRows = (space: number): GridTrack[] => {
		const tracks = buildTracks(
			rowCount,
			rowBase,
			rowTemplate,
			node.style.gridAutoRows,
			innerHeight,
		);
		collapseAutoFit(tracks, rowTemplate, rowBase, occupiedRows);
		sizeTracks({
			node,
			tracks,
			items,
			columns: false,
			availableSpace: space,
			gap: rowGap,
			ownerSize: innerHeight,
			ownerWidth,
			ownerHeight,
			columnSizes,
			columnGap,
			stretchesAutoTracks: blockAlign === "stretch",
			baselineShims,
			measuredItem: null,
			measuredHeight: 0,
		});
		return tracks;
	};

	let rowTracks = sizeRows(definiteHeight ? innerHeight : NaN);
	let rowsTotal = getTrackTotal(rowTracks, rowGap);
	if (
		heightSpace === "shrink-to-fit" &&
		!Number.isNaN(innerHeight) &&
		rowsTotal > innerHeight + EPSILON
	) {
		rowTracks = sizeRows(innerHeight);
		rowsTotal = getTrackTotal(rowTracks, rowGap);
	}

	const width = widthSpace === "definite"
		? availableWidth - marginRow
		: boundAxis(
			node,
			"row",
			columnsTotal + paddingBorderRow,
			ownerWidth,
			ownerWidth,
		);
	const height = heightSpace === "definite"
		? availableHeight - marginColumn
		: boundAxis(
			node,
			"column",
			withPaddingRemainder(node, rowsTotal) + paddingBorderColumn,
			ownerHeight,
			ownerWidth,
		);

	setMeasuredSize(node, width, height, ownerWidth, ownerHeight);

	if (!placing) {
		return;
	}

	const usedInnerWidth = Math.max(0, node.result.width - paddingBorderRow);
	const usedInnerHeight = getInnerHeight(
		node,
		node.result.height,
		paddingBorderColumn,
	);

	// A minimum that made the grid taller than its rows is the space they
	// are sized in, as a height would be (css-grid-2 §12.1).
	if (heightSpace !== "definite" && usedInnerHeight > rowsTotal + EPSILON) {
		rowTracks = sizeRows(usedInnerHeight);
		rowsTotal = getTrackTotal(rowTracks, rowGap);
	}

	positionTracks(
		columnTracks,
		usedInnerWidth - columnsTotal,
		columnGap,
		inlineAlign,
	);
	positionTracks(rowTracks, usedInnerHeight - rowsTotal, rowGap, blockAlign);

	// Snapped by rounding the EDGES, as roundToGrid rounds the boxes, so the
	// reported sizes tile the container.
	node.result.grid = {
		columns: snapTrackSizes(columnTracks, columnGap),
		rows: snapTrackSizes(rowTracks, rowGap),
		columnOffset: -columnBase || 0,
		rowOffset: -rowBase || 0,
	};

	for (const item of items) {
		const areaLeft = getLineStart(columnTracks, item.columnStart);
		const areaRight = getLineEnd(columnTracks, item.columnEnd);
		const areaTop = getLineStart(rowTracks, item.rowStart);
		const areaBottom = getLineEnd(rowTracks, item.rowEnd);

		layoutGridItem(
			node,
			item,
			contentLeft + areaLeft,
			contentTop + areaTop,
			Math.max(0, areaRight - areaLeft),
			Math.max(0, areaBottom - areaTop),
			true,
		);
	}

	alignGridBaselines(node, items, ownerWidth);

	for (const item of items) {
		offsetRelative(item.node, usedInnerWidth, usedInnerHeight);
	}

	for (const child of getOutOfFlowDescendants(node, false)) {
		layoutAbsoluteChild(
			node,
			child,
			getAbsoluteGridArea(
				node,
				child,
				columnTracks,
				rowTracks,
				columnNames,
				rowNames,
				explicitColumns,
				explicitRows,
				columnBase,
				rowBase,
				contentLeft,
				contentTop,
			),
		);
	}
}

// css-grid-2 §9.2: an absolutely positioned grid child placed on lines
// is contained by that area, with an `auto` line meaning the padding
// edge. Null when all four are auto, meaning the padding box.
function getAbsoluteGridArea(
	node: LayoutNode,
	child: LayoutNode,
	columnTracks: GridTrack[],
	rowTracks: GridTrack[],
	columnNames: Map<string, number[]>,
	rowNames: Map<string, number[]>,
	explicitColumns: number,
	explicitRows: number,
	columnBase: number,
	rowBase: number,
	contentLeft: number,
	contentTop: number,
): {left: number; top: number; width: number; height: number} | null {
	const style = child.style;
	const placed =
		style.gridColumnStart !== AUTO_PLACEMENT ||
		style.gridColumnEnd !== AUTO_PLACEMENT ||
		style.gridRowStart !== AUTO_PLACEMENT ||
		style.gridRowEnd !== AUTO_PLACEMENT;
	if (!placed) {
		return null;
	}

	const paddingLeft = node.style.border.left;
	const paddingTop = node.style.border.top;
	const paddingRight = Math.max(0, node.result.width - node.style.border.right);
	const paddingBottom = Math.max(
		0,
		node.result.height - node.style.border.bottom,
	);

	const edge = (
		placement: CSSValues.GridPlacement,
		names: Map<string, number[]>,
		explicitCount: number,
		tracks: GridTrack[],
		base: number,
		leading: number,
		fallback: number,
		which: "start" | "end",
	): number => {
		if (placement === AUTO_PLACEMENT) {
			return fallback;
		}
		const line = resolveGridLine(placement, names, explicitCount, which);
		if (line.kind !== "line") {
			return fallback;
		}
		const at = which === "start" ? getLineStart : getLineEnd;
		return leading + at(tracks, line.index - base);
	};

	const left = edge(
		style.gridColumnStart,
		columnNames,
		explicitColumns,
		columnTracks,
		columnBase,
		contentLeft,
		paddingLeft,
		"start",
	);
	const right = edge(
		style.gridColumnEnd,
		columnNames,
		explicitColumns,
		columnTracks,
		columnBase,
		contentLeft,
		paddingRight,
		"end",
	);
	const top = edge(
		style.gridRowStart,
		rowNames,
		explicitRows,
		rowTracks,
		rowBase,
		contentTop,
		paddingTop,
		"start",
	);
	const bottom = edge(
		style.gridRowEnd,
		rowNames,
		explicitRows,
		rowTracks,
		rowBase,
		contentTop,
		paddingBottom,
		"end",
	);

	return {
		left: Math.min(left, right),
		top: Math.min(top, bottom),
		width: Math.abs(right - left),
		height: Math.abs(bottom - top),
	};
}

// The most floats one block formatting context places beside its content.
// One past it is drawn where it would start, at its side's edge, and
// takes no room from lines or later floats.
const MAX_FLOATS = 1000;

// The most floats a box keeps to know its layout by.
const MAX_SHAPE_FLOATS = 16;

// The floats beside a box when it was laid out, from its border box's left
// and top: each one's top, bottom and the edge facing the content. Those on
// the left come first, and `lefts` is where they end.
interface FloatShape {
	edges: number[];
	lefts: number;
}

// The most steps a float, a line or a box takes down past floats before it
// goes below them all.
export const MAX_FLOAT_MOVES = 64;

// The most times one run breaks again to find where its next float is met.
// Past it, the later floats are met on the lines of the last break, and
// the run still breaks once more around them all. Each break reads every
// line and asks the floats of each, so unbounded, a paragraph of floats
// cost the cube of its length.
const MAX_RUN_BREAKS = MAX_FLOAT_MOVES;

// A float that has no height still holds rule 5's top. A query for no
// height asks about the row at its top.
const NO_HEIGHT_QUERY = 1e-6;

// The floats of one block formatting context, in its root's content-box
// coordinates and whole cells (css2 §9.5). Each side lists its floats'
// margin boxes as top, bottom and the edge facing the content, in the
// order placed, which is also order of top (rule 5).
export class FloatContext {
	left: number[];
	right: number[];
	// Floats placed since the root's layout began, kept or rolled back.
	placements: number;
	lastTop: number;
	lowestLeft: number;
	lowestRight: number;
	// The highest row asked about since layoutNode last reset it. Clearance
	// asks about every row.
	highestRead: number;
	// The room the last query found.
	roomLeft: number;
	roomRight: number;
	// Whether any float reached the rows of the last query, narrowing the
	// room or not, and the edges of those floats, outside [lo, hi] or not.
	floatBeside: boolean;
	floatsLeft: number;
	floatsRight: number;

	constructor() {
		this.left = [];
		this.right = [];
		this.placements = 0;
		this.lastTop = -Infinity;
		this.lowestLeft = -Infinity;
		this.lowestRight = -Infinity;
		this.highestRead = Infinity;
		this.roomLeft = 0;
		this.roomRight = 0;
		this.floatBeside = false;
		this.floatsLeft = -Infinity;
		this.floatsRight = Infinity;
	}

	get count(): number {
		return (this.left.length + this.right.length) / 3;
	}

	get lowest(): number {
		return Math.max(this.lowestLeft, this.lowestRight);
	}

	// The floats that end below top, from left and top, or null when there
	// are too many to keep.
	readShape(left: number, top: number): FloatShape | null {
		if (this.count >= MAX_FLOATS) {
			return null;
		}
		const edges: number[] = [];
		let lefts = 0;
		for (let side = 0; side < 2; side++) {
			const list = side === 0 ? this.left : this.right;
			for (let i = 0; i < list.length; i += 3) {
				if (list[i + 1] > top) {
					edges.push(list[i] - top, list[i + 1] - top, list[i + 2] - left);
				}
			}
			if (edges.length > MAX_SHAPE_FLOATS * 3) {
				return null;
			}
			if (side === 0) {
				lefts = edges.length;
			}
		}
		return {edges, lefts};
	}

	matchesShape(shape: FloatShape, left: number, top: number): boolean {
		if (this.count >= MAX_FLOATS) {
			return false;
		}
		const {edges} = shape;
		let at = 0;
		for (let side = 0; side < 2; side++) {
			const list = side === 0 ? this.left : this.right;
			const end = side === 0 ? shape.lefts : edges.length;
			for (let i = 0; i < list.length; i += 3) {
				if (list[i + 1] <= top) {
					continue;
				}
				if (
					at >= end ||
					edges[at] !== list[i] - top ||
					edges[at + 1] !== list[i + 1] - top ||
					edges[at + 2] !== list[i + 2] - left
				) {
					return false;
				}
				at += 3;
			}
			if (at !== end) {
				return false;
			}
		}
		return true;
	}

	reset(): void {
		this.left.length = 0;
		this.right.length = 0;
		this.placements = 0;
		this.lastTop = -Infinity;
		this.lowestLeft = -Infinity;
		this.lowestRight = -Infinity;
	}

	mark(): FloatMark {
		return {
			left: this.left.length,
			right: this.right.length,
			lastTop: this.lastTop,
			lowestLeft: this.lowestLeft,
			lowestRight: this.lowestRight,
		};
	}

	rollback(mark: FloatMark | null): void {
		if (mark === null) {
			const placements = this.placements;
			this.reset();
			this.placements = placements;
			return;
		}
		this.left.length = mark.left;
		this.right.length = mark.right;
		this.lastTop = mark.lastTop;
		this.lowestLeft = mark.lowestLeft;
		this.lowestRight = mark.lowestRight;
	}

	// The room between the floats whose margin boxes reach rows
	// [top, top + height), within [lo, hi]. Whether any float narrowed it.
	room(top: number, height: number, lo: number, hi: number): boolean {
		this.highestRead = Math.min(this.highestRead, top);
		const bottom = top + (height > 0 ? height : NO_HEIGHT_QUERY);
		const left = lo;
		const right = hi;
		let floatsLeft = -Infinity;
		let floatsRight = Infinity;
		let met = false;
		const lefts = this.left;
		for (let i = 0; i < lefts.length; i += 3) {
			if (lefts[i] >= bottom) {
				break;
			}
			if (lefts[i + 1] > top && lefts[i + 1] > lefts[i]) {
				met = true;
				floatsLeft = Math.max(floatsLeft, lefts[i + 2]);
			}
		}
		const rights = this.right;
		for (let i = 0; i < rights.length; i += 3) {
			if (rights[i] >= bottom) {
				break;
			}
			if (rights[i + 1] > top && rights[i + 1] > rights[i]) {
				met = true;
				floatsRight = Math.min(floatsRight, rights[i + 2]);
			}
		}
		this.roomLeft = Math.max(left, floatsLeft);
		this.roomRight = Math.min(right, floatsRight);
		this.floatBeside = met;
		this.floatsLeft = floatsLeft;
		this.floatsRight = floatsRight;
		return floatsLeft > left || floatsRight < right;
	}

	// The first row below top where a float that reaches rows
	// [top, top + height) ends, or Infinity when none does.
	nextBottom(top: number, height: number): number {
		this.highestRead = Math.min(this.highestRead, top);
		const bottom = top + (height > 0 ? height : NO_HEIGHT_QUERY);
		let next = Infinity;
		for (let side = 0; side < 2; side++) {
			const list = side === 0 ? this.left : this.right;
			for (let i = 0; i < list.length; i += 3) {
				if (list[i] >= bottom) {
					break;
				}
				if (list[i + 1] > top && list[i + 1] < next) {
					next = list[i + 1];
				}
			}
		}
		return next;
	}

	clearBottom(clear: ClearType): number {
		if (clear !== "none") {
			this.highestRead = -Infinity;
		}
		let bottom = -Infinity;
		if (clear === "left" || clear === "both") {
			bottom = this.lowestLeft;
		}
		if (clear === "right" || clear === "both") {
			bottom = Math.max(bottom, this.lowestRight);
		}
		return bottom;
	}

	// Rules 1 to 9 of css2 §9.5.1 for a margin box of whole cells: as high
	// as minTop, the earlier floats and the room beside them allow, then as
	// far to its side as it goes. Writes placedLeft and placedTop.
	place(
		side: FloatType,
		width: number,
		height: number,
		minTop: number,
		lo: number,
		hi: number,
	): void {
		// A negative margin box is placed by its outer edge and takes no room.
		const placedWidth = width;
		width = Math.max(0, width);
		let top = Math.max(roundValue(minTop, false), this.lastTop);
		lo = roundValue(lo, false);
		hi = Math.max(lo, roundValue(hi, false));
		if (this.count >= MAX_FLOATS) {
			placedLeft = side === "left" ? lo : hi - placedWidth;
			placedTop = top;
			if (side === "left") {
				this.lowestLeft = Math.max(this.lowestLeft, top + height);
			} else {
				this.lowestRight = Math.max(this.lowestRight, top + height);
			}
			return;
		}
		// Rule 3: no overlap with a float on the other side, wherever it is.
		// Rule 7: past the containing block's far edge only with no float
		// on its own side beside it.
		for (let moves = 0; ; moves++) {
			this.room(top, height, lo, hi);
			if (!this.floatBeside) {
				break;
			}
			if (side === "left") {
				const right = this.roomLeft + width;
				if (
					right <= this.floatsRight &&
					(this.floatsLeft === -Infinity || right <= hi)
				) {
					break;
				}
			} else {
				const left = this.roomRight - width;
				if (
					left >= this.floatsLeft &&
					(this.floatsRight === Infinity || left >= lo)
				) {
					break;
				}
			}
			const next = moves < MAX_FLOAT_MOVES
				? this.nextBottom(top, height)
				: this.lowest;
			if (!(next > top) || next === Infinity) {
				break;
			}
			top = next;
		}
		placedLeft = side === "left" ? this.roomLeft : this.roomRight - placedWidth;
		placedTop = top;
		const bottom = top + height;
		if (side === "left") {
			this.left.push(top, bottom, placedLeft + width);
			this.lowestLeft = Math.max(this.lowestLeft, bottom);
		} else {
			this.right.push(top, bottom, this.roomRight - width);
			this.lowestRight = Math.max(this.lowestRight, bottom);
		}
		this.lastTop = top;
		this.placements++;
	}
}

interface FloatMark {
	left: number;
	right: number;
	lastTop: number;
	lowestLeft: number;
	lowestRight: number;
}

// The room floats leave the lines of one run, from its content box's left
// edge, in whole columns: a line starts at the first column clear of the
// floats on its left and ends before the first one a float on its right
// takes.
export class LineFloats {
	floats: FloatContext;
	left: number;
	top: number;
	lineLeft: number;
	lineRight: number;

	constructor(floats: FloatContext, left: number, top: number) {
		this.floats = floats;
		this.left = left;
		this.top = top;
		this.lineLeft = 0;
		this.lineRight = 0;
	}

	// Whether floats narrow rows [top, top + height) of a run `width`
	// columns wide. Writes lineLeft and lineRight.
	room(top: number, height: number, width: number): boolean {
		const narrowed = this.floats.room(
			this.top + top,
			height,
			this.left,
			this.left + width,
		);
		if (!narrowed) {
			this.lineLeft = 0;
			this.lineRight = width;
			return false;
		}
		this.lineLeft = Math.max(
			0,
			Math.ceil(this.floats.roomLeft - this.left - 0.0001),
		);
		this.lineRight = Math.max(
			this.lineLeft,
			Math.min(width, Math.floor(this.floats.roomRight - this.left + 0.0001)),
		);
		return true;
	}

	// The first row below top where a float beside rows [top, top + height)
	// ends.
	next(top: number, height: number): number {
		return this.floats.nextBottom(this.top + top, height) - this.top;
	}
}

/** The floats beside the run being measured, or null. */
export function getLineFloats(): LineFloats | null {
	return lineFloats;
}

/**
 * Where a float that a run's content holds was met in the run's last
 * measured lines: the top and height of that line and the columns of it
 * before the float, from the run's content box.
 */
export interface FloatAnchor {
	top: number;
	height: number;
	used: number;
}

let readFloatAnchor:
	((run: LayoutNode, float: LayoutNode) => FloatAnchor | null) | null = null;

export function setFloatAnchorReader(
	reader: (run: LayoutNode, float: LayoutNode) => FloatAnchor | null,
): void {
	readFloatAnchor = reader;
}

// A set of adjoining margins, stored as its largest positive and most
// negative member. That is enough to compute the used value and to
// merge two sets, so a set crosses a box edge as two numbers rather
// than as the margins in it.
interface MarginSet {
	positive: number;
	negative: number;
}

function marginSet(): MarginSet {
	return {positive: 0, negative: 0};
}

function addMargin(set: MarginSet, margin: number): void {
	if (margin > set.positive) {
		set.positive = margin;
	}
	if (margin < set.negative) {
		set.negative = margin;
	}
}

function mergeMarginSet(set: MarginSet, other: MarginSet): void {
	if (other.positive > set.positive) {
		set.positive = other.positive;
	}
	if (other.negative < set.negative) {
		set.negative = other.negative;
	}
}

function resetMarginSet(set: MarginSet): void {
	set.positive = 0;
	set.negative = 0;
}

function getCollapsedMargin(set: MarginSet): number {
	return set.positive + set.negative;
}

// The child's own margin, plus what escapes its edge.
function readCollapseTop(child: LayoutNode, into: MarginSet): void {
	resetMarginSet(into);
	addMargin(into, child.result.margin.top);
	into.positive = Math.max(into.positive, child.result.collapse.topPositive);
	into.negative = Math.min(into.negative, child.result.collapse.topNegative);
}

function readCollapseBottom(child: LayoutNode, into: MarginSet): void {
	resetMarginSet(into);
	addMargin(into, child.result.margin.bottom);
	into.positive = Math.max(into.positive, child.result.collapse.bottomPositive);
	into.negative = Math.min(into.negative, child.result.collapse.bottomNegative);
}

function isShrinkToFitWidth(node: LayoutNode): boolean {
	return (
		node.style.displayType === "table" ||
		isStrayTablePart(node) ||
		node.style.widthSizing !== "none"
	);
}

// The space a width keyword asks its box to be laid out in, where `width` is
// offered. False for a box with none.
function applyWidthKeyword(
	sizing: Sizing,
	space: {value: number; mode: AvailableSpace},
	width: number,
): boolean {
	switch (sizing) {
		case "none":
			return false;
		case "min-content":
			space.value = 0;
			space.mode = "shrink-to-fit";
			return true;
		case "max-content":
			space.value = NaN;
			space.mode = "indefinite";
			return true;
		default:
			space.value = width;
			space.mode = Number.isNaN(width) ? "indefinite" : "shrink-to-fit";
			return true;
	}
}

function layoutBlockChild(
	child: LayoutNode,
	contentWidth: number,
	fill: boolean,
	ownerWidth: number,
	ownerHeight: number,
	placing: boolean,
): void {
	const marginRow = getAxisMargin(child, "row", ownerWidth);
	const marginColumn = getAxisMargin(child, "column", ownerWidth);

	const childWidth = {value: NaN, mode: "indefinite" as AvailableSpace};
	const childHeight = {value: NaN, mode: "indefinite" as AvailableSpace};

	if (isStyleDimensionDefined(child, "row", ownerWidth)) {
		childWidth.value =
			boundAxisWithinMinMax(
				child,
				"row",
				resolveValue(child.style.width, ownerWidth),
				ownerWidth,
			) + marginRow;
		childWidth.mode = "definite";
	} else if (
		!Number.isNaN(child.style.aspectRatio) &&
		child.style.aspectRatio > 0 &&
		isStyleDimensionDefined(child, "column", ownerHeight)
	) {
		// A transferred width beats fill. The box is as wide as its ratio
		// says, not as wide as the container (css-sizing-4 §5).
		const transferred =
			resolveValue(child.style.height, ownerHeight) * child.style.aspectRatio;
		childWidth.value =
			boundAxisWithinMinMax(child, "row", transferred, ownerWidth) + marginRow;
		childWidth.mode = "definite";
	} else if (
		!applyWidthKeyword(child.style.widthSizing, childWidth, contentWidth) &&
		!Number.isNaN(contentWidth)
	) {
		// A non-filling child's `shrink-to-fit` request is already fit-content.
		childWidth.value = contentWidth;
		childWidth.mode = fill ? "definite" : "shrink-to-fit";
	}

	if (isStyleDimensionDefined(child, "column", ownerHeight)) {
		childHeight.value =
			resolveValue(child.style.height, ownerHeight) + marginColumn;
		childHeight.mode = "definite";
	}

	layoutWithinMax(
		child,
		childWidth,
		childHeight,
		ownerWidth,
		ownerHeight,
		placing,
	);
}

// Collapsible white space between two blocks produces no line, so the
// margins on either side of it keep adjoining (css2 §9.4.2, §8.3.1).
function hasNoLineBox(child: LayoutNode): boolean {
	return child.measure !== null && child.result.height === 0;
}

// Where a block's border box starts in its container's content box, by
// its margins, an auto one taking the room left.
function getBlockLeft(child: LayoutNode, contentWidth: number): number {
	const leading = child.result.margin.left;
	const free =
		contentWidth - child.result.width - leading - child.result.margin.right;
	const leadingAuto = child.style.margin.left.unit === "auto";
	if (!leadingAuto || free <= 0) {
		return leading;
	}
	return leading + (child.style.margin.right.unit === "auto" ? free / 2 : free);
}

function getMarginBoxWidth(child: LayoutNode): number {
	return Math.max(
		0,
		roundValue(
			child.result.width + child.result.margin.left + child.result.margin.right,
			false,
		),
	);
}

function getMarginBoxHeight(child: LayoutNode): number {
	return Math.max(
		0,
		roundValue(
			child.result.height +
			child.result.margin.top +
			child.result.margin.bottom,
			false,
		),
	);
}

function isBesideFloats(child: LayoutNode): boolean {
	return child.style.blockFormattingContext ||
		(child.measure !== null && !child.measuresText);
}

// Where a block's margins will put it before it is laid out: an auto
// margin's share is known only of a box whose width is.
function getEstimatedLeft(child: LayoutNode, contentWidth: number): number {
	const leading = child.result.margin.left;
	if (
		child.style.margin.left.unit !== "auto" ||
		!isStyleDimensionDefined(child, "row", contentWidth)
	) {
		return leading;
	}
	const free =
		contentWidth -
		leading -
		child.result.margin.right -
		boundAxisWithinMinMax(
			child,
			"row",
			resolveValue(child.style.width, contentWidth),
			contentWidth,
		);
	return leading +
		Math.max(free, 0) / (child.style.margin.right.unit === "auto" ? 2 : 1);
}

// Lays an in-flow child out, joining root's formatting context with its
// border box at left and top there, or rooting its own when root is null.
function layOutInFlow(
	root: LayoutNode | null,
	child: LayoutNode,
	left: number,
	top: number,
	contentWidth: number,
	innerHeight: number,
	placing: boolean,
): void {
	if (root !== null) {
		pendingFloatRoot = root;
		pendingFloatLeft = left;
		pendingFloatTop = top;
	}
	layoutBlockChild(
		child,
		contentWidth,
		!isShrinkToFitWidth(child),
		contentWidth,
		innerHeight,
		placing,
	);
}

function layOutFloat(
	root: LayoutNode,
	child: LayoutNode,
	minTop: number,
	originLeft: number,
	originTop: number,
	contentWidth: number,
	innerHeight: number,
	placing: boolean,
): void {
	layoutBlockChild(
		child,
		contentWidth,
		false,
		contentWidth,
		innerHeight,
		placing,
	);
	placeFloat(root, child, minTop, originLeft, originTop, contentWidth);
}

// css2 §9.5.1 rule 6: a float a run holds goes on the line it was met on
// when it fits beside what came before it there, and below that line when
// not. The run, at left and top in root's context, then breaks again
// around them. The index past the floats placed.
function placeAnchoredFloats(
	root: LayoutNode,
	inFlow: LayoutNode[],
	runIndex: number,
	lefts: number[],
	tops: number[],
	left: number,
	top: number,
	originLeft: number,
	originTop: number,
	contentWidth: number,
	innerHeight: number,
	placing: boolean,
): number {
	const run = inFlow[runIndex];
	const contentTop = top + run.style.border.top + run.result.padding.top;
	let breaks = 0;
	let end = runIndex + 1;
	for (; end < inFlow.length && inFlow[end].style.floatType !== "none"; end++) {
		const float = inFlow[end];
		resolveNodeMargins(float, contentWidth);
		layoutBlockChild(
			float,
			contentWidth,
			false,
			contentWidth,
			innerHeight,
			placing,
		);
		// The floats placed before this one may have moved its line. Past
		// MAX_FLOATS, one takes no room, and moves none.
		if (
			end > runIndex + 1 &&
			breaks < MAX_RUN_BREAKS &&
			(root.floats?.count ?? 0) < MAX_FLOATS
		) {
			layOutInFlow(root, run, left, top, contentWidth, innerHeight, placing);
			breaks++;
		}
		const anchor = readFloatAnchor === null
			? null
			: readFloatAnchor(run, float);
		let minTop = contentTop;
		if (anchor !== null) {
			minTop += anchor.top;
			const floats = root.floats ??= new FloatContext();
			floats.room(
				minTop,
				getMarginBoxHeight(float),
				originLeft,
				originLeft + contentWidth,
			);
			const room = floats.roomRight - floats.roomLeft - anchor.used;
			if (anchor.used > 0 && room < getMarginBoxWidth(float)) {
				minTop += anchor.height;
			}
		}
		placeFloat(
			root,
			float,
			minTop - originTop,
			originLeft,
			originTop,
			contentWidth,
		);
		lefts[end] = floatLeftOut;
		tops[end] = floatTopOut;
	}
	layOutInFlow(root, run, left, top, contentWidth, innerHeight, placing);
	return end;
}

// A float's margin box, of whole cells, placed in its formatting
// context's floats no higher than minTop, from the content box of the
// block that holds it, at originLeft and originTop in the context.
function placeFloat(
	root: LayoutNode,
	child: LayoutNode,
	minTop: number,
	originLeft: number,
	originTop: number,
	contentWidth: number,
): void {
	const floats = root.floats ??= new FloatContext();
	floats.place(
		child.style.floatType,
		roundValue(
			child.result.width + child.result.margin.left + child.result.margin.right,
			false,
		),
		getMarginBoxHeight(child),
		Math.max(originTop + minTop, floats.clearBottom(child.style.clearType)),
		originLeft,
		originLeft + contentWidth,
	);
	floatLeftOut = placedLeft - originLeft + child.result.margin.left;
	floatTopOut = placedTop - originTop + child.result.margin.top;
}

// css2 §9.4.1: a box that roots another formatting context, a table or a
// replaced box goes where its border box meets no float: narrowed to the
// room beside them, its margins counted from the container's edges, or
// moved down past them while it does not fit. The top it lands at, and
// floatLeftOut its left, or NaN where no float is beside it.
function placeBesideFloats(
	child: LayoutNode,
	floats: FloatContext,
	top: number,
	originLeft: number,
	originTop: number,
	contentWidth: number,
	innerHeight: number,
	placing: boolean,
): number {
	const marginLeft = child.result.margin.left;
	const marginRight = child.result.margin.right;
	const fill = !isShrinkToFitWidth(child);
	let request = contentWidth;
	for (let moves = 0; ; moves++) {
		const narrowed = floats.room(
			originTop + top,
			child.result.height,
			originLeft,
			originLeft + contentWidth,
		);
		const left = narrowed
			? Math.max(floats.roomLeft - originLeft, marginLeft)
			: marginLeft;
		const right = narrowed
			? Math.min(floats.roomRight - originLeft, contentWidth - marginRight)
			: contentWidth - marginRight;
		const wanted = narrowed
			? Math.max(0, right - left) + marginLeft + marginRight
			: contentWidth;
		if (wanted !== request) {
			request = wanted;
			layoutBlockChild(
				child,
				request,
				fill,
				contentWidth,
				innerHeight,
				placing,
			);
			if (moves < MAX_FLOAT_MOVES) {
				continue;
			}
		}
		if (!narrowed) {
			floatLeftOut = NaN;
			return top;
		}
		if (child.result.width <= right - left + 0.0001 && right > left) {
			// An auto margin takes its share of the room beside the floats.
			const free = right - left - child.result.width;
			floatLeftOut = child.style.margin.left.unit === "auto" && free > 0
				? left + (child.style.margin.right.unit === "auto" ? free / 2 : free)
				: left;
			return top;
		}
		const next = moves < MAX_FLOAT_MOVES
			? floats.nextBottom(originTop + top, child.result.height)
			: floats.lowest;
		if (!(next - originTop > top) || next === Infinity) {
			floatLeftOut = left;
			return top;
		}
		top = next - originTop;
	}
}

// What a block's loop over its children carries from one to the next,
// for the loop that places them among floats.
interface BlockFlow {
	// The formatting context the block joins, null for its own, and where
	// its content box is in it.
	root: LayoutNode | null;
	left: number;
	top: number;
	cursor: number;
	collecting: boolean;
	placedContent: boolean;
	// Content-box lefts, NaN where the margins place the box.
	lefts: number[] | null;
}

function createBlockFlow(
	root: LayoutNode | null,
	left: number,
	top: number,
): BlockFlow {
	return {
		root,
		left,
		top,
		cursor: 0,
		collecting: false,
		placedContent: false,
		lefts: null,
	};
}

// The context layoutNode handed the block it is laying out, if any.
function takeBlockFlow(): BlockFlow | null {
	const root = activeFloatRoot;
	if (root === null) {
		return null;
	}
	activeFloatRoot = null;
	return createBlockFlow(root, activeFloatLeft, activeFloatTop);
}

// layoutBlock's loop over its in-flow children when floats are in reach:
// its floats, the boxes they push aside and the lines beside them. Apart
// from layoutBlock so that a page without floats lays out with its frames
// as small as they were.
function layOutAmongFloats(
	node: LayoutNode,
	inFlow: LayoutNode[],
	tops: number[],
	flow: BlockFlow,
	contentWidth: number,
	innerHeight: number,
	placing: boolean,
	escapingTop: MarginSet,
	adjoining: MarginSet,
	childTop: MarginSet,
	childBottom: MarginSet,
): void {
	// A block that joins the formatting context around it places its
	// floats in that context's root, from its own content box's place
	// there. Content-box lefts, NaN where the margins place the box.
	const ownsFloats = flow.root === null || node.style.blockFormattingContext;
	const root = ownsFloats ? node : flow.root!;
	const originLeft = ownsFloats ? 0 : flow.left;
	const originTop = ownsFloats ? 0 : flow.top;
	let {cursor, collecting, placedContent, lefts} = flow;
	if (ownsFloats && node.floats !== null) {
		node.floats.reset();
	}
	const placementsBefore = root.floats === null ? 0 : root.floats.placements;
	let anchoredUntil = 0;

	for (let i = 0; i < inFlow.length; i++) {
		const child = inFlow[i];
		resolveNodeMargins(child, contentWidth);
		if (child.style.floatType !== "none") {
			if (i < anchoredUntil) {
				continue;
			}
			lefts ??= new Array<number>(inFlow.length).fill(NaN);
			layOutFloat(
				root,
				child,
				collecting ? cursor : cursor + getCollapsedMargin(adjoining),
				originLeft,
				originTop,
				contentWidth,
				innerHeight,
				placing,
			);
			lefts[i] = floatLeftOut;
			tops[i] = floatTopOut;
			continue;
		}

		// A table, a replaced box or another formatting context's root keeps
		// clear of the floats beside it (css2 §9.4.1). Anything else joins
		// this context, and its lines and floats with it.
		const beside = isBesideFloats(child);
		const estimatedLeft = getEstimatedLeft(child, contentWidth);
		const estimatedTop = collecting
			? cursor
			: cursor +
				Math.max(adjoining.positive, child.result.margin.top, 0) +
				Math.min(adjoining.negative, child.result.margin.top, 0);
		const mark = root.floats !== null && !beside ? root.floats.mark() : null;
		// Clearance is from the floats before the box, not those in it.
		const clearTo = root.floats === null || child.style.clearType === "none"
			? -Infinity
			: root.floats.clearBottom(child.style.clearType) - originTop;
		if (child.measure !== null && child.measuresText) {
			child.holdsFloats =
				i + 1 < inFlow.length && inFlow[i + 1].style.floatType !== "none";
		}
		layOutInFlow(
			beside ? null : root,
			child,
			originLeft + estimatedLeft,
			originTop + estimatedTop,
			contentWidth,
			innerHeight,
			placing,
		);
		if (child.measure !== null && child.holdsFloats) {
			lefts ??= new Array<number>(inFlow.length).fill(NaN);
			anchoredUntil = placeAnchoredFloats(
				root,
				inFlow,
				i,
				lefts,
				tops,
				originLeft + estimatedLeft,
				originTop + estimatedTop,
				originLeft,
				originTop,
				contentWidth,
				innerHeight,
				placing,
			);
		}

		const floats = root.floats;
		readCollapseTop(child, childTop);
		if (child.result.collapse.through || hasNoLineBox(child)) {
			readCollapseBottom(child, childBottom);
			mergeMarginSet(childTop, childBottom);
			// An empty box that clears floats ends below them, and the
			// margins above it no longer meet those below (css2 §9.5.2).
			if (clearTo > -Infinity) {
				const clear = clearTo;
				const hypothetical = collecting
					? cursor
					: cursor +
						Math.max(adjoining.positive, childTop.positive) +
						Math.min(adjoining.negative, childTop.negative);
				if (clear > hypothetical) {
					collecting = false;
					tops[i] = clear;
					cursor = clear;
					placedContent = true;
					if (
						!beside &&
						floats !== null &&
						(child.floatShaped || child.holdsFloats) &&
						clear !== estimatedTop
					) {
						floats.rollback(mark);
						layOutInFlow(
							root,
							child,
							originLeft + getBlockLeft(child, contentWidth),
							originTop + clear,
							contentWidth,
							innerHeight,
							placing,
						);
					}
					resetMarginSet(adjoining);
					readCollapseBottom(child, adjoining);
					continue;
				}
			}
			if (collecting) {
				mergeMarginSet(escapingTop, childTop);
				tops[i] = cursor;
			} else {
				mergeMarginSet(adjoining, childTop);
				tops[i] = cursor + getCollapsedMargin(adjoining);
			}
			if (
				!beside &&
				floats !== null &&
				child.holdsFloats &&
				tops[i] !== estimatedTop
			) {
				floats.rollback(mark);
				layOutInFlow(
					root,
					child,
					originLeft + getBlockLeft(child, contentWidth),
					originTop + tops[i],
					contentWidth,
					innerHeight,
					placing,
				);
			}
			continue;
		}

		let top = collecting
			? cursor
			: cursor +
				Math.max(adjoining.positive, childTop.positive) +
				Math.min(adjoining.negative, childTop.negative);
		// Clearance, or floats that leave no room, take the box past the
		// margins above it, which then adjoin nothing below.
		let separated = false;
		if (clearTo > top) {
			top = clearTo;
			separated = true;
		}
		if (beside && floats !== null && floats.count > 0) {
			const placed = placeBesideFloats(
				child,
				floats,
				top,
				originLeft,
				originTop,
				contentWidth,
				innerHeight,
				placing,
			);
			separated ||= placed > top;
			top = placed;
			if (!Number.isNaN(floatLeftOut)) {
				lefts ??= new Array<number>(inFlow.length).fill(NaN);
				lefts[i] = floatLeftOut;
			}
		}
		if (collecting && !separated) {
			mergeMarginSet(escapingTop, childTop);
		}
		collecting = false;
		tops[i] = top;

		// The box was laid out from where its margins were thought to put
		// it, and its floats and lines placed from there.
		if (
			!beside &&
			floats !== null &&
			(child.floatShaped || child.holdsFloats) &&
			(top !== estimatedTop ||
				getBlockLeft(child, contentWidth) !== estimatedLeft)
		) {
			floats.rollback(mark);
			layOutInFlow(
				root,
				child,
				originLeft + getBlockLeft(child, contentWidth),
				originTop + top,
				contentWidth,
				innerHeight,
				placing,
			);
		}

		resetMarginSet(adjoining);
		cursor = tops[i] + child.result.height;
		placedContent = true;
		readCollapseBottom(child, adjoining);
	}
	if (!ownsFloats) {
		node.holdsFloats =
			root.floats !== null && root.floats.placements > placementsBefore;
	} else {
		node.holdsFloats = false;
	}
	flow.cursor = cursor;
	flow.collecting = collecting;
	flow.placedContent = placedContent;
	flow.lefts = lefts;
}

// One running set of adjoining margins. It starts open at the top edge
// when nothing separates the container's margin from its first child's.
// Those margins escape, and the container above applies them. A border,
// padding or a formatting context closes the set, and content under it
// spends it as a gap. A self-collapsing child never closes it.
function layoutBlock(
	node: LayoutNode,
	availableWidth: number,
	availableHeight: number,
	widthSpace: AvailableSpace,
	heightSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
	placing: boolean,
): void {
	const flow = takeBlockFlow();
	const paddingBorderRow = getAxisPaddingAndBorder(node, "row", ownerWidth);
	const paddingBorderColumn = getAxisPaddingAndBorder(
		node,
		"column",
		ownerWidth,
	);
	const marginRow = getAxisMargin(node, "row", ownerWidth);
	const marginColumn = getAxisMargin(node, "column", ownerWidth);
	const leftPaddingBorder = getEdgePaddingAndBorder(node, "left", ownerWidth);
	const topPaddingBorder = getEdgePaddingAndBorder(node, "top", ownerWidth);

	const inFlow: LayoutNode[] = [];
	for (let childIndex = 0; childIndex < node.children.length; childIndex++) {
		const child = node.children[childIndex];
		if (child.style.displayType === "none") {
			zeroLayout(child);
			continue;
		}
		resolveNodeMargins(child, ownerWidth);
		if (isOutOfFlowType(child.style.positionType)) {
			continue;
		}
		inFlow.push(child);
	}

	const innerWidth = !Number.isNaN(availableWidth)
		? Math.max(0, availableWidth - marginRow - paddingBorderRow)
		: NaN;
	// The children's containing block is the content box (css2 §10.1),
	// so their percentages resolve against it: a width they can read
	// before it is known is not definite.
	const innerHeight = heightSpace === "definite"
		? getInnerHeight(node, availableHeight - marginColumn, paddingBorderColumn)
		: NaN;

	// The width is resolved before the children lay out, min/max included,
	// so each is measured once at the width it keeps.
	// While the width is being found, a child's percentage of it is
	// cyclic and counts as auto (css-sizing-3 §5.2.1). Read against the
	// probe, `width: 100%` would make every probe a definite width of its
	// own and lay nested tables out again for each.
	let borderBoxWidth: number;
	if (widthSpace === "definite") {
		borderBoxWidth = availableWidth - marginRow;
	} else {
		// Floats since the last clear share a line with what follows them,
		// and those after a run with the run's own, so their widths add up
		// toward the max-content width. Each stands alone in min-content.
		const minContent = isMinContent(widthSpace, availableWidth);
		let widest = 0;
		let leftFloats = 0;
		let rightFloats = 0;
		let lineContent = 0;
		for (let childIndex = 0; childIndex < inFlow.length; childIndex++) {
			const child = inFlow[childIndex];
			measureBlockChildWidth(child, innerWidth, innerHeight);
			const width = child.result.width + getAxisMargin(child, "row", NaN);
			if (minContent) {
				widest = Math.max(widest, width);
				continue;
			}
			const clear = child.style.clearType;
			if (clear === "left" || clear === "both") {
				leftFloats = 0;
			}
			if (clear === "right" || clear === "both") {
				rightFloats = 0;
			}
			if (child.style.floatType !== "none") {
				if (child.style.floatType === "left") {
					leftFloats += width;
				} else {
					rightFloats += width;
				}
				widest = Math.max(widest, leftFloats + rightFloats + lineContent);
				continue;
			}
			lineContent = child.measure !== null && child.measuresText ? width : 0;
			widest = Math.max(widest, leftFloats + rightFloats + width);
		}
		borderBoxWidth = widest + paddingBorderRow;
	}
	borderBoxWidth = boundAxis(
		node,
		"row",
		borderBoxWidth,
		ownerWidth,
		ownerWidth,
	);
	const contentWidth = Math.max(0, borderBoxWidth - paddingBorderRow);
	if (widthOnly && widthSpace !== "definite" && !placing) {
		setMeasuredWidth(node, borderBoxWidth, ownerWidth);
		return;
	}

	const openTop =
		!node.style.blockFormattingContext &&
		getEdgePaddingAndBorder(node, "top", ownerWidth) === 0;
	const openBottom =
		!node.style.blockFormattingContext &&
		getEdgePaddingAndBorder(node, "bottom", ownerWidth) === 0 &&
		heightSpace !== "definite" &&
		!isStyleDimensionDefined(node, "column", ownerHeight);

	const escapingTop = marginSet();
	const escapingBottom = marginSet();
	const adjoining = marginSet();
	const childTop = marginSet();
	const childBottom = marginSet();

	// Content-box tops, parallel to `inFlow`.
	const tops = new Array<number>(inFlow.length).fill(0);
	let collecting = openTop;
	let cursor = 0;
	let placedContent = false;

	let lefts: number[] | null = null;
	if (flow !== null || node.floatCount > 0) {
		const among = flow ?? createBlockFlow(null, 0, 0);
		among.cursor = cursor;
		among.collecting = collecting;
		among.placedContent = placedContent;
		among.left += leftPaddingBorder;
		among.top += topPaddingBorder;
		layOutAmongFloats(
			node,
			inFlow,
			tops,
			among,
			contentWidth,
			innerHeight,
			placing,
			escapingTop,
			adjoining,
			childTop,
			childBottom,
		);
		cursor = among.cursor;
		placedContent = among.placedContent;
		lefts = among.lefts;
	} else {
		if (node.floats !== null) {
			node.floats.reset();
		}
		node.holdsFloats = false;
		for (let i = 0; i < inFlow.length; i++) {
			const child = inFlow[i];
			resolveNodeMargins(child, contentWidth);
			layoutBlockChild(
				child,
				contentWidth,
				!isShrinkToFitWidth(child),
				contentWidth,
				innerHeight,
				placing,
			);

			readCollapseTop(child, childTop);
			if (child.result.collapse.through || hasNoLineBox(child)) {
				readCollapseBottom(child, childBottom);
				mergeMarginSet(childTop, childBottom);
				if (collecting) {
					mergeMarginSet(escapingTop, childTop);
					tops[i] = cursor;
				} else {
					mergeMarginSet(adjoining, childTop);
					tops[i] = cursor + getCollapsedMargin(adjoining);
				}
				continue;
			}

			if (collecting) {
				mergeMarginSet(escapingTop, childTop);
				collecting = false;
				tops[i] = cursor;
			} else {
				mergeMarginSet(adjoining, childTop);
				tops[i] = cursor + getCollapsedMargin(adjoining);
			}
			resetMarginSet(adjoining);
			cursor = tops[i] + child.result.height;
			placedContent = true;
			readCollapseBottom(child, adjoining);
		}
	}

	let contentHeight: number;
	if (openBottom) {
		mergeMarginSet(escapingBottom, adjoining);
		contentHeight = cursor;
	} else {
		contentHeight = cursor + getCollapsedMargin(adjoining);
	}
	// css2 §10.6.7: a formatting context's root holds its floats.
	if (
		node.floats !== null && (flow === null || node.style.blockFormattingContext)
	) {
		contentHeight = Math.max(contentHeight, node.floats.lowest);
	}

	const height = heightSpace === "definite"
		? availableHeight - marginColumn
		: withPaddingRemainder(node, Math.max(0, contentHeight)) +
			paddingBorderColumn;

	setMeasuredSize(node, borderBoxWidth, height, ownerWidth, ownerHeight);

	// Nothing at either edge and nothing between. The box is a gap its
	// neighbours' margins pass through, and its two escaping sets are one.
	const selfCollapsing =
		openTop && openBottom && !placedContent && node.result.height === 0;
	if (selfCollapsing) {
		mergeMarginSet(escapingTop, escapingBottom);
		mergeMarginSet(escapingBottom, escapingTop);
	}
	node.result.collapse =
		!selfCollapsing &&
			escapingTop.positive === 0 &&
		escapingTop.negative === 0 &&
			escapingBottom.positive === 0 &&
		escapingBottom.negative === 0
			? NO_COLLAPSE
			: {
				topPositive: escapingTop.positive,
				topNegative: escapingTop.negative,
				bottomPositive: escapingBottom.positive,
				bottomNegative: escapingBottom.negative,
				through: selfCollapsing,
			};

	if (!placing) {
		return;
	}

	// A table cell taller than its content places the content by its
	// vertical-align, which is align-content on a block.
	const innerHeightFinal = getInnerHeight(
		node,
		node.result.height,
		paddingBorderColumn,
	);
	const spare = innerHeightFinal - contentHeight;
	const alignShift = node.style.displayType !== "table-cell"
		? 0
		: node.style.alignContent === "baseline"
			? node.cellBaselineShift
			: spare <= 0
				? 0
				: node.style.alignContent === "center"
					? Math.floor(spare / 2)
					: node.style.alignContent === "flex-end" ? spare : 0;

	for (let i = 0; i < inFlow.length; i++) {
		const child = inFlow[i];
		child.result.left =
			leftPaddingBorder + (
				lefts !== null && !Number.isNaN(lefts[i])
					? lefts[i]
					: getBlockLeft(child, contentWidth)
			);
		child.result.top = topPaddingBorder + tops[i] + alignShift;
	}

	const innerWidthFinal = node.result.width - paddingBorderRow;
	for (let childIndex = 0; childIndex < inFlow.length; childIndex++) {
		offsetRelative(inFlow[childIndex], innerWidthFinal, innerHeightFinal);
	}

	placeOutOfFlow(node);
}

// What a layout writes into its cache entry, filled just before the
// writes. They follow at once and lay nothing out, so one record serves
// every layout in turn, and the values stay in locals of known type.
interface CacheEntry {
	availableWidth: number;
	availableHeight: number;
	widthCode: number;
	heightCode: number;
	ownerWidth: number;
	ownerHeight: number;
	width: number;
	height: number;
}

const cacheEntry: CacheEntry = {
	availableWidth: 0,
	availableHeight: 0,
	widthCode: 0,
	heightCode: 0,
	ownerWidth: 0,
	ownerHeight: 0,
	width: 0,
	height: 0,
};

function writeCacheEntry(
	cache: Float64Array,
	at: number,
	slot: number,
	entry: CacheEntry,
): void {
	cache[at + AVAILABLE_WIDTH] = entry.availableWidth;
	cache[at + AVAILABLE_HEIGHT] = entry.availableHeight;
	cache[at + WIDTH_SPACE] = entry.widthCode;
	cache[at + HEIGHT_SPACE] = entry.heightCode;
	cache[at + OWNER_WIDTH] = entry.ownerWidth;
	cache[at + OWNER_HEIGHT] = entry.ownerHeight;
	cache[at + WIDTH] = entry.width;
	cache[at + HEIGHT] = entry.height;
	cache[at + SLOT] = slot;
}

function hasWidthDependentChild(node: LayoutNode): boolean {
	const children = node.children;
	for (let index = 0; index < children.length; index++) {
		const child = children[index];
		if (child.widthDependent || usesPercent(child.style)) {
			return true;
		}
	}
	return false;
}

// A sizing result goes among the entries of its slot, in place of one
// under the same constraints, or else after them. A full slot drops its
// oldest entry.
function storeSizeEntry(
	node: LayoutNode,
	entry: CacheEntry,
	slot: number,
): void {
	reserveCache(node, Math.max(getCachedSizeCount(node) + 2, 3));
	// Making room can drop the node's cache.
	const count = getCachedSizeCount(node);
	const cache = node.pool.data;
	const base = node.cacheAt * ENTRY;
	let start = 1;
	while (start <= count && cache[base + start * ENTRY + SLOT] < slot) {
		start++;
	}
	let end = start;
	while (end <= count && cache[base + end * ENTRY + SLOT] === slot) {
		end++;
	}
	let index = start;
	while (
		index < end &&
		!isMatchingConstraints(
			cache,
			base + index * ENTRY,
			entry.availableWidth,
			entry.availableHeight,
			entry.widthCode,
			entry.heightCode,
			entry.ownerWidth,
			entry.ownerHeight,
			false,
		)
	) {
		index++;
	}
	if (index < end) {
		keepCollapse(node, index, 1);
		writeCacheEntry(cache, base + index * ENTRY, slot, entry);
	} else if (end - start < CACHE_SLOT_DEPTH) {
		cache.copyWithin(
			base + (end + 1) * ENTRY,
			base + end * ENTRY,
			base + (count + 1) * ENTRY,
		);
		keepCollapse(node, end, 0);
		writeCacheEntry(cache, base + end * ENTRY, slot, entry);
		cache[base + SIZE_COUNT] = count + 1;
	} else {
		cache.copyWithin(
			base + start * ENTRY,
			base + (start + 1) * ENTRY,
			base + end * ENTRY,
		);
		keepCollapse(node, end, 0);
		node.result.collapses?.splice(start, 1);
		writeCacheEntry(cache, base + (end - 1) * ENTRY, slot, entry);
		node.forgotAnswer = true;
	}
}

// The entry point for every mode and every probe.
function layoutNode(
	node: LayoutNode,
	availableWidth: number,
	availableHeight: number,
	widthSpace: AvailableSpace,
	heightSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
	placing: boolean,
): void {
	// Floats beside the box, or in it, decide its layout and are not in
	// what its cache is keyed by. Without either, it joins no context.
	const reached = isReachedByFloats();
	const floats = pendingFloatRoot === null ? null : pendingFloatRoot.floats;
	const floatLeft = pendingFloatLeft;
	const floatTop = pendingFloatTop;
	if (floats !== null) {
		floats.highestRead = Math.min(floats.highestRead, floatTop);
	}
	const floatBound =
		reached ||
		node.floatShaped ||
		node.holdsFloats ||
		(pendingFloatRoot !== null && node.floatCount > 0);
	takenFloatRoot = pendingFloatRoot;
	pendingFloatRoot = null;
	// A container may lay out a descendant without laying out the boxes
	// between, as a table does its cells, so every box above it rounds again.
	for (
		let above = node.parent;
		above !== null && above.childrenPlaced;
		above = above.parent
	) {
		above.childrenPlaced = false;
	}
	// css-sizing-4 §5: the open axis follows a settled (`definite`) one
	// through the ratio. With both settled the ratio yields. Margins come
	// off the settled request and back onto the derived one. min/max on the
	// derived axis still clamp in setMeasuredSize.
	const ratio = node.style.aspectRatio;
	if (!Number.isNaN(ratio) && ratio > 0) {
		const marginRow = getAxisMargin(node, "row", ownerWidth);
		const marginColumn = getAxisMargin(node, "column", ownerWidth);
		if (
			widthSpace === "definite" &&
			heightSpace !== "definite" &&
			!Number.isNaN(availableWidth)
		) {
			availableHeight = (availableWidth - marginRow) / ratio + marginColumn;
			heightSpace = "definite";
		} else if (
			heightSpace === "definite" &&
			widthSpace !== "definite" &&
			!Number.isNaN(availableHeight)
		) {
			availableWidth = (availableHeight - marginColumn) * ratio + marginRow;
			widthSpace = "definite";
		}
	}

	// A clean node under a request it has already satisfied restores its
	// size and skips its whole subtree. A full layout satisfies a sizing
	// query. A sizing result never satisfies a layout query, since it
	// placed no children.
	const widthCode = getSpaceCode(widthSpace);
	const heightCode = getSpaceCode(heightSpace);
	// A box that holds no float lays out the same beside the same floats.
	const sameFloats =
		reached &&
		placing &&
		node.floatCount === 0 &&
		!node.holdsFloats &&
		node.floatShape !== null &&
		floats!.matchesShape(node.floatShape, floatLeft, floatTop);
	if (!node.stale && (!floatBound || sameFloats)) {
		const cache = node.pool.data;
		const base = node.cacheAt * ENTRY;
		const count = getCachedSizeCount(node);
		let hit = -1;
		if (
			node.hasCachedLayout &&
			hasCache(node) &&
			isMatchingConstraints(
				cache,
				base,
				availableWidth,
				availableHeight,
				widthCode,
				heightCode,
				ownerWidth,
				ownerHeight,
				node.ownerFree,
			)
		) {
			hit = base;
		} else if (!placing) {
			// Margins are outside the size a measurement returns, so both
			// requests are reduced to their content side before being compared.
			const marginRow = getAxisMargin(node, "row", ownerWidth);
			const marginColumn = getAxisMargin(node, "column", ownerWidth);
			for (
				let at = base + ENTRY; at <= base + count * ENTRY; at += ENTRY
			) {
				if (
					(node.ownerFree ||
						(isSameConstraint(cache[at + OWNER_WIDTH], ownerWidth) &&
							isSameConstraint(cache[at + OWNER_HEIGHT], ownerHeight))) &&
					cache[at + WIDTH] >= 0 &&
					(cache[at + HEIGHT] >= 0 || widthOnly) &&
					(node.widthDependent
						? cache[at + WIDTH_SPACE] === widthCode &&
							isSameConstraint(cache[at + AVAILABLE_WIDTH], availableWidth)
						: isCachedSizeValid(
							cache[at + WIDTH_SPACE],
							cache[at + AVAILABLE_WIDTH] - marginRow,
							cache[at + WIDTH],
							widthCode,
							availableWidth - marginRow,
						) || (
							isTextBrokenAtItsWidth(node) &&
							isSameBreakWidth(
								cache[at + WIDTH_SPACE],
								cache[at + AVAILABLE_WIDTH] - marginRow,
								cache[at + WIDTH],
								widthCode,
								availableWidth - marginRow,
							)
						)) &&
					isCachedSizeValid(
						cache[at + HEIGHT_SPACE],
						cache[at + AVAILABLE_HEIGHT] - marginColumn,
						cache[at + HEIGHT],
						heightCode,
						availableHeight - marginColumn,
					)
				) {
					hit = at;
					break;
				}
			}
		}
		if (hit !== -1) {
			if (widthCode === DEFINITE && cache[hit + WIDTH_SPACE] !== DEFINITE) {
				setMeasuredSize(
					node,
					availableWidth - getAxisMargin(node, "row", ownerWidth),
					cache[hit + HEIGHT],
					ownerWidth,
					ownerHeight,
				);
			} else {
				node.result.width = cache[hit + WIDTH];
				node.result.height = cache[hit + HEIGHT];
			}
			if (cache[hit + HEIGHT] === NO_HEIGHT) {
				node.result.height = NO_HEIGHT;
				heightSkipped = true;
			}
			const {collapses} = node.result;
			if (collapses !== null) {
				node.result.collapse = collapses[(hit - base) / ENTRY];
			}
			return;
		}
	}

	// A stale box asked only its size, under the request it was last placed
	// under, is most often placed under it next. Placed now, it answers both.
	placing ||=
		node.stale &&
		!floatBound &&
		!widthOnly &&
		node.measure === null &&
		node.hasCachedLayout &&
		hasCache(node) &&
		isMatchingConstraints(
			node.pool.data,
			node.cacheAt * ENTRY,
			availableWidth,
			availableHeight,
			widthCode,
			heightCode,
			ownerWidth,
			ownerHeight,
			node.ownerFree,
		);

	node.keptChildren = false;

	// Whatever dirtied the node invalidated every cached result.
	if (node.stale || floatBound) {
		dropCachedResults(node);
	}

	// Columns that wrap break where their items' heights add up, so how
	// wide they come out takes those heights.
	const outer = widthOnly;
	const skippedAbove = heightSkipped;
	widthOnly &&= !(
		node.style.displayType === "flex" &&
		node.style.flexWrap !== "nowrap" &&
		(node.style.flexDirection === "column" ||
			node.style.flexDirection === "column-reverse")
	);
	heightSkipped = false;
	let skipped = true;
	// Nothing laid out since the context was taken, unless the box is
	// not bound to it and needs none.
	activeFloatRoot = floatBound ? takenFloatRoot : null;
	activeFloatLeft = pendingFloatLeft;
	activeFloatTop = pendingFloatTop;
	takenFloatRoot = null;
	const readAbove = floats === null ? Infinity : floats.highestRead;
	if (floats !== null) {
		floats.highestRead = Infinity;
	}
	if (node.floatShape !== null) {
		node.floatShape = null;
	}
	try {
		layoutNodeImpl(
			node,
			availableWidth,
			availableHeight,
			widthSpace,
			heightSpace,
			ownerWidth,
			ownerHeight,
			placing,
		);
		skipped = heightSkipped;
		activeFloatRoot = null;
		node.floatShaped = reached;
		if (
			reached &&
			placing &&
			node.floatCount === 0 &&
			!node.holdsFloats &&
			floats!.highestRead >= floatTop
		) {
			node.floatShape = floats!.readShape(floatLeft, floatTop);
		}
	} finally {
		if (floats !== null) {
			floats.highestRead = Math.min(floats.highestRead, readAbove);
		}
		widthOnly = outer;
		heightSkipped = skippedAbove || skipped;
	}

	// Nothing lays out a child that generates no box, so its flags are
	// cleared here, or it would hold its ancestors stale for good. A child
	// that starts to generate one is invalidated by the change.
	for (let childIndex = 0; childIndex < node.children.length; childIndex++) {
		const child = node.children[childIndex];
		if (child.style.displayType === "none") {
			child.stale = false;
			child.selfStale = false;
		}
	}
	node.ownerFree = isOwnerFree(node);
	node.widthDependent = node.measure !== null
		? node.measured?.widthDependent === true
		: hasWidthDependentChild(node);
	// An entry already in the slot is written over rather than replaced. A
	// node laid out every frame would otherwise leave one behind each time.
	const entry = cacheEntry;
	entry.availableWidth = availableWidth;
	entry.availableHeight = availableHeight;
	entry.widthCode = widthCode;
	entry.heightCode = heightCode;
	entry.ownerWidth = ownerWidth;
	entry.ownerHeight = ownerHeight;
	entry.width = node.result.width;
	entry.height = skipped ? NO_HEIGHT : node.result.height;
	if (placing) {
		reserveCache(node, 1);
		const at = node.cacheAt * ENTRY;
		node.forgotAnswer ||=
			node.pool.data[at + WIDTH_SPACE] !== NOT_PLACED &&
			!isMatchingConstraints(
				node.pool.data,
				at,
				availableWidth,
				availableHeight,
				widthCode,
				heightCode,
				ownerWidth,
				ownerHeight,
				false,
			);
		keepCollapse(node, 0, 1);
		writeCacheEntry(node.pool.data, at, getCachedSizeCount(node), entry);
		node.hasCachedLayout = true;
	} else {
		// A sizing pass that ran wrote its own results over the subtree the
		// last full layout placed, so that layout no longer stands. A
		// measured box has no subtree, and a probe leaves the lines it
		// placed, so its layout stands while nothing in it resolves against
		// the owner, which the probe may have offered another size.
		if (node.measure === null || !node.ownerFree) {
			node.hasCachedLayout = false;
		}
		storeSizeEntry(
			node,
			entry,
			getCacheSlot(availableWidth, availableHeight, widthSpace, heightSpace),
		);
	}
	node.stale = false;
	node.selfStale = false;
}

// What of a child its container depends on besides the sizes it answers with:
// its margins, and as bits, the two flags the container's own cache reuse is
// derived from.
const WIDTH_DEPENDENT = 1;
const OWNER_FREE = 2;

function readSiblingState(node: LayoutNode): number[] {
	const {margin} = node.result;
	return [
		margin.left,
		margin.top,
		margin.right,
		margin.bottom,
		(node.widthDependent ? WIDTH_DEPENDENT : 0) |
			(node.ownerFree ? OWNER_FREE : 0),
	];
}

function getAvailableSpace(code: number): AvailableSpace {
	return code === INDEFINITE
		? "indefinite"
		: code === DEFINITE ? "definite" : "shrink-to-fit";
}

// Lays out what changed under a node from the bottom up, and answers whether
// the node's own layout stands. A layout follows from what its children answer
// when asked their sizes, so where every child that changed gives the answers
// it gave before, nothing in the node or above it moves. A node with one that
// answers otherwise is asked again what it was asked.
function settleStale(node: LayoutNode): boolean {
	if (
		node.selfStale ||
		node.measure !== null ||
		!node.hasCachedLayout ||
		!hasCache(node) ||
		node.floatShaped ||
		node.holdsFloats ||
		(node.floatCount !== 0 && !node.style.blockFormattingContext)
	) {
		return false;
	}
	if (!settleStaleChildren(node)) {
		return node.parent !== null && answersAsBefore(node);
	}
	node.stale = false;
	node.keptChildren = true;
	placeOutOfFlow(node);
	return true;
}

function settleStaleChildren(node: LayoutNode): boolean {
	const {children} = node;
	const {displayType, alignItems} = node.style;
	if (
		(displayType !== "block" &&
			displayType !== "flex" &&
			displayType !== "grid") || (node.floats !== null && node.floats.count > 0)
	) {
		return false;
	}
	for (let index = 0; index < children.length; index++) {
		const {style, selfStale} = children[index];
		// A grid places an absolute box by its tracks, which it does not keep.
		if (
			isOutOfFlowType(style.positionType) ? displayType === "grid" : selfStale
		) {
			return false;
		}
	}
	for (let index = 0; index < children.length; index++) {
		const child = children[index];
		if (!child.stale || isOutOfFlowType(child.style.positionType)) {
			continue;
		}
		// A baseline is read from the boxes in the child, not asked for.
		if (
			alignItems === "baseline" ||
			child.style.alignSelf === "baseline" ||
			!settleStale(child)
		) {
			return false;
		}
	}
	return true;
}

// Asks a node everything it was asked since it was last laid out, its placing
// last, up to the first answer that is not what it was.
function answersAsBefore(node: LayoutNode): boolean {
	if (node.forgotAnswer) {
		return false;
	}
	const base = node.cacheAt * ENTRY;
	const asked = node.pool.data.slice(
		base,
		base + (getCachedSizeCount(node) + 1) * ENTRY,
	);
	const before = readSiblingState(node);
	const {result} = node;
	const {left, top, collapses} = result;
	const outer = widthOnly;
	const skippedAbove = heightSkipped;
	try {
		for (let at = asked.length - ENTRY; at >= 0; at -= ENTRY) {
			widthOnly = asked[at + HEIGHT] === NO_HEIGHT;
			layoutNode(
				node,
				asked[at + AVAILABLE_WIDTH],
				asked[at + AVAILABLE_HEIGHT],
				getAvailableSpace(asked[at + WIDTH_SPACE]),
				getAvailableSpace(asked[at + HEIGHT_SPACE]),
				asked[at + OWNER_WIDTH],
				asked[at + OWNER_HEIGHT],
				at === 0,
			);
			if (
				result.width !== asked[at + WIDTH] || (!widthOnly && (
					result.height !== asked[at + HEIGHT] ||
					!isSameCollapse(
						result.collapse,
						collapses?.[at / ENTRY] ?? NO_COLLAPSE,
					)
				))
			) {
				return false;
			}
		}
	} finally {
		widthOnly = outer;
		heightSkipped = skippedAbove;
		result.left = left;
		result.top = top;
	}
	return readSiblingState(node).every((value, index) =>
		Object.is(value, before[index]),
	);
}

function layoutNodeImpl(
	node: LayoutNode,
	availableWidth: number,
	availableHeight: number,
	widthSpace: AvailableSpace,
	heightSpace: AvailableSpace,
	ownerWidth: number,
	ownerHeight: number,
	placing: boolean,
): void {
	node.childrenPlaced = false;
	node.result.padding = getEdges(
		getPadding(node, "left", ownerWidth),
		getPadding(node, "top", ownerWidth),
		getPadding(node, "right", ownerWidth),
		getPadding(node, "bottom", ownerWidth),
		node.result.padding,
	);

	resolveNodeMargins(node, ownerWidth);

	// Only block layout writes this, so every other mode must clear it.
	clearCollapse(node.result);

	// A box that stopped being a grid container must stop reporting them.
	if (node.style.displayType !== "grid" && node.result.grid !== null) {
		node.result.grid = null;
	}

	if (node.style.displayType === "none") {
		zeroLayout(node);
		return;
	}

	if (node.measure) {
		layoutMeasuredContent(
			node,
			availableWidth,
			availableHeight,
			widthSpace,
			heightSpace,
			ownerWidth,
			ownerHeight,
			placing,
		);
		return;
	}

	if (node.style.displayType === "grid") {
		layoutGrid(
			node,
			availableWidth,
			availableHeight,
			widthSpace,
			heightSpace,
			ownerWidth,
			ownerHeight,
			placing,
		);
		return;
	}

	// A row group or a row whose parent cannot hold it is wrapped in an
	// anonymous table (CSS 2.1 §17.2.1, rule 3). That table has no style of
	// its own, so the box lays out as the table it would be wrapped in.
	if (node.style.displayType === "table" || isStrayTablePart(node)) {
		layoutTable(
			node,
			availableWidth,
			availableHeight,
			widthSpace,
			heightSpace,
			ownerWidth,
			ownerHeight,
			placing,
		);
		return;
	}

	// A cell and a caption are block containers for their own content.
	if (
		node.style.displayType === "block" ||
		node.style.displayType === "table-cell" ||
		node.style.displayType === "table-caption"
	) {
		layoutBlock(
			node,
			availableWidth,
			availableHeight,
			widthSpace,
			heightSpace,
			ownerWidth,
			ownerHeight,
			placing,
		);
		return;
	}

	const hasInFlowChild = node.children.some(
		(child) =>
			child.style.displayType !== "none" &&
			!isOutOfFlowType(child.style.positionType),
	);

	if (!hasInFlowChild && node.children.length === 0) {
		layoutEmptyContainer(
			node,
			availableWidth,
			availableHeight,
			widthSpace,
			heightSpace,
			ownerWidth,
			ownerHeight,
		);
		return;
	}

	layoutFlexbox(
		node,
		availableWidth,
		availableHeight,
		widthSpace,
		heightSpace,
		ownerWidth,
		ownerHeight,
		placing,
	);
}

function getPadding(node: LayoutNode, edge: Edge, ownerWidth: number): number {
	const padding = resolveValue(node.style.padding[edge], ownerWidth);
	return !Number.isNaN(padding) ? Math.max(padding, 0) : 0;
}

// Snap to whole cells from rounded absolute EDGES, not rounded widths:
// 26.67 x 3 rounded separately is 81 columns in an 80-column terminal. A
// position is the difference of two rounded edges too, so text inside a
// fractional padding starts where a marker beside it ends. A leaf that
// measures text ceils its trailing edge so the text never gets less room
// than it measured. A node not laid out since, under the same origin,
// keeps the children it rounded before.
function roundToGrid(
	node: LayoutNode,
	parentLeft: number,
	parentTop: number,
	misplaced: LayoutNode[],
): void {
	const width = !Number.isNaN(node.result.width) ? node.result.width : 0;
	const height = !Number.isNaN(node.result.height) ? node.result.height : 0;
	const {translate} = node.style;
	let absLeft =
		parentLeft +
		node.result.left +
		translate.x +
		(translate.xPercent * width) / 100;
	let absTop =
		parentTop +
		node.result.top +
		translate.y +
		(translate.yPercent * height) / 100;
	// A box taken out of flow rounds from the cell it lands on, so that
	// where it is put never changes how large it and its contents are.
	if (isOutOfFlowType(node.style.positionType)) {
		absLeft = roundValue(absLeft, false);
		absTop = roundValue(absTop, false);
	}
	const still =
		absLeft === node.rawAbsoluteLeft && absTop === node.rawAbsoluteTop;
	const kept = node.keptChildren && still;
	node.keptChildren = false;
	node.rawAbsoluteLeft = absLeft;
	node.rawAbsoluteTop = absTop;
	if (node.measure !== null && breaksElsewhere(node)) {
		misplaced.push(node);
	}
	const isText = node.measure !== null && node.measuresText;

	// Whole cells, held as small integers so V8 keeps them unboxed in every
	// node and in the extents made from it.
	node.snappedLeft = toCells(
		roundValue(absLeft, false) - roundValue(parentLeft, false),
	);
	node.snappedTop = toCells(
		roundValue(absTop, false) - roundValue(parentTop, false),
	);
	node.snappedWidth = toCells(
		roundValue(absLeft + width, isText) - roundValue(absLeft, isText),
	);
	node.snappedHeight = toCells(
		roundValue(absTop + height, isText) - roundValue(absTop, isText),
	);

	node.settled = still && node.childrenPlaced;
	if (node.settled) {
		return;
	}
	node.movedSinceExtents = true;
	node.childrenPlaced = true;
	// Only a child laid out again had its origin forgotten. The others are
	// where they were and would round as they did, settled.
	for (let childIndex = 0; childIndex < node.children.length; childIndex++) {
		const child = node.children[childIndex];
		if (!kept || !child.childrenPlaced) {
			roundToGrid(child, absLeft, absTop, misplaced);
		} else {
			child.settled = true;
		}
	}
}

function getContentLeft(node: LayoutNode): number {
	return node.rawAbsoluteLeft +
		node.style.border.left +
		node.result.padding.left;
}

// Whether text measured before its box landed where it did would break
// into other lines there: its lines don't fit the columns it is drawn across
// or was measured with, or it wrapped and may fit more of them.
function breaksElsewhere(node: LayoutNode): boolean {
	const measured = node.measured;
	if (measured === null || measured.columns === undefined) {
		return false;
	}
	const left = getContentLeft(node);
	const {floatLeft} = measured;
	if (floatLeft !== undefined) {
		const from = Number.isNaN(floatLeft) ? 0 : floatLeft;
		return !approximatelyEqual((left - from) % 1, 0);
	}
	const columns = getDrawnColumns(left, node.measuredWidth);
	return columns !== measured.columns &&
		(measured.wrapped === true ||
			measured.lineColumns! > Math.min(columns, measured.columns));
}

/**
 * How many columns a width starting at an unrounded edge is drawn
 * across, as roundToGrid snaps a box's edges to the nearest cell. An edge
 * not yet known is taken to be at a whole cell.
 */
export function getDrawnColumns(left: number, width: number): number {
	if (Number.isNaN(left)) {
		return roundValue(width, false);
	}
	return roundValue(left + width, false) - roundValue(left, false);
}

function roundValue(value: number, forceCeil: boolean): number {
	if (Number.isNaN(value)) {
		return value;
	}

	const fraction = value - Math.floor(value);

	if (approximatelyEqual(fraction, 0)) {
		return value - fraction;
	}
	if (approximatelyEqual(fraction, 1)) {
		return value - fraction + 1;
	}
	if (forceCeil) {
		return value - fraction + 1;
	}
	// Round half up.
	return value - fraction + (fraction >= 0.5 ? 1 : 0);
}

const CELL_LIMIT = 0x3fffffff;

function toCells(value: number): number {
	if (value > CELL_LIMIT) {
		return CELL_LIMIT;
	}
	if (value < -CELL_LIMIT) {
		return -CELL_LIMIT;
	}
	return value | 0;
}

function approximatelyEqual(a: number, b: number): boolean {
	return Math.abs(a - b) < 0.0001;
}
