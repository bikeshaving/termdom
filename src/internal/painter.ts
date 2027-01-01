import {
	type BackgroundImage,
	readBackgroundImages,
	renderBackgroundImage,
} from "./backgrounds.ts";
import {
	type BorderPaint,
	type Caret,
	CellGrid,
	CellPainter,
	type CellStyle,
	type LineStyle,
} from "./cells.ts";
import {reduceMath} from "./cssmath.ts";
import {
	type Cascade,
	declaredPseudoProperties,
	type Edge,
	getBoxModel,
	getCellBorderWidths,
	getCellMargins,
	getCellPadding,
	getComputedValue,
	getDeclaredDisplay,
	getFieldBackground,
	getLengthContext,
	getLineMargins,
	getMarkerContent,
	getPseudoStyleGroup,
	getStyleGroup,
	getTabSize,
	getUsedOverflow,
	getWhiteSpace,
	hasPseudoRules,
	OPPOSITE_EDGE,
	type PseudoStyleGroup,
	resolveBorderSides,
	sharesBorderRow,
	type StyleGroup,
} from "./cssom.ts";
import * as CSSValues from "./cssvalues.ts";
import {
	flatIsConnected,
	flatParentElement,
	flowContent,
	forEachHighlightedText,
	getBackgroundBitmap,
	getCanvasTextRuns,
	getDocumentRange,
	getFocusedElement,
	getScrollOffset,
	getShadowRoot,
	getTextControlSelectionRange,
	getTopLayer,
	hasSystemFocus,
	HTMLElement,
	isBodyElement,
	isDocumentElement,
	renderedTopLayer,
	takesTextCursor,
	type Window,
} from "./dom.ts";
import {
	getSelectionRecord,
	getTextControlValueText,
} from "./dom/textcontrols.ts";
import {getEditingCaretPoint} from "./editing.ts";
import type {Framebuffer} from "./framebuffer.ts";
import type {Gradient} from "./gradients.ts";
import {
	applyTextTransform,
	type Box,
	type ClipRect,
	collectStackingLayers,
	type Display,
	forEachSelectionSpan,
	fullWidthFixedRows,
	getExtentFrame,
	getLayoutNode,
	getLineAlignOffset,
	getLineStart,
	getMathBox,
	getOverflowClipRect,
	getPositionedClip,
	getRelativeOffset,
	getRun,
	hasItemParent,
	hoistedToLayer,
	INSET_EDGES,
	isAtomicInline,
	isStackingContext,
	type Layout,
	paintExtent,
	type PreparedFragment,
	prepareTextFragments,
	renderTextFragment,
	scrolledAncestorRows,
	snapToClusters,
	type StackingLayers,
} from "./layout.ts";
import {
	getComputedHeight,
	getComputedWidth,
	type LayoutNode,
} from "./layoutsolver.ts";
import {loadGradients, loadMathML} from "./lazy.ts";
import type {InlineBlockLeaf, Lines} from "./lines.ts";
import type {MathCell} from "./mathml.ts";
import {isReplacedBox, renderReplaced} from "./replaced.ts";
import {implementsInterface} from "./slots.ts";
import type {ClusterWidths} from "./text.ts";
import {getLocalName, getNodeType, isMathRoot, nodeContains} from "./tree.ts";
import {getCellSize} from "./units.ts";

function resolveFontWeight(weight: string): {bold: boolean; dim: boolean} {
	const number = CSSValues.parseFontWeight(weight);
	return {bold: number >= 600, dim: number <= 300};
}

function parseOpacity(value: string): number {
	const parsed = CSSValues.parseSignedUnitValue(value);
	const opacity = parsed === null
		? 1
		: typeof parsed === "number" ? parsed : parsed.percentage / 100;
	return Math.min(1, Math.max(0, opacity));
}

// Canvas is the terminal's own background. Highlight is inverse.
function getBackgroundFill(
	value: string,
): number | "default" | "inverse" | null {
	if (!value || value === "initial" || CSSValues.isTransparentColor(value)) {
		return null;
	}
	if (CSSValues.isCanvasColor(value)) {
		return "default";
	}
	if (CSSValues.isHighlightColor(value)) {
		return "inverse";
	}
	return CSSValues.numberFromCSSColor(value);
}

function getGradient(element: Element): Gradient | null {
	const image = getComputedValue(element, "background-image");
	const gradient = image !== "none"
		? loadGradients().parseGradient(image)
		: null;
	return gradient &&
		loadGradients().resolveGradientLengths(gradient, (length, vertical) =>
			reduceMath(length, getLengthContext(element, vertical)),
		);
}

const paintStyles = new WeakMap<object, PaintStyle>();

interface PaintStyle {
	display: string;
	visible: boolean;
	// 0 draws nothing of the box or what it holds, though they keep their
	// place and take pointer events. Between 0 and 1 it fades their
	// backgrounds, and their text and lines draw whole.
	opacity: number;
	fg: number | undefined;
	bg: number | undefined;
	fill: number | "default" | "inverse" | null;
	// Whether the fill is Field, which shades from what the box stands on,
	// so it is taken where the box is painted rather than kept with the
	// style other boxes share.
	field: boolean;
	gradient: Gradient | null;
	images: BackgroundImage[] | null;
	border: BorderPaint | null;
	outlineColor: number | undefined | null;
	textTransform: string;
	whiteSpace: string;
	tabSize: number;
	cell: CellStyle;
	// An atomic inline or a box out of flow, which an ancestor's text
	// decoration does not reach.
	undecorated: boolean;
	// The insets of a relatively positioned box, or "".
	offset: string;
	contentInsetX: number;
	contentInsetY: number;
	// What else the painter reads from the element's style, so two paint
	// styles that match paint alike.
	others: string;
	// The counters the element sets, which number markers and content
	// after it, not its own cells.
	counters: string;
}

const PAINTED_ELSEWHERE = [
	"z-index",
	"position",
	"isolation",
	"text-overflow",
	"list-style-type",
	"list-style-position",
	"list-style-image",
	"outline-offset",
	"caret-color",
	"caret-shape",
	"caret-animation",
	"direction",
	"text-align",
	"text-indent",
	"overflow-x",
	"overflow-y",
	"contain",
	"clip-path",
];

/**
 * Whether the element paints as it did under the style key it had, so a
 * restyle that changed nothing it draws repaints no rows. False when the
 * old style was never painted to compare, and "whole" when its counters
 * changed, which renumber what comes after it.
 */
export function paintsAsBefore(
	painter: Painter,
	element: Element,
	key: object,
): boolean | "whole" {
	const before = paintStyles.get(key);
	if (before === undefined || painter.cascade.getStyleKey(element) === null) {
		return false;
	}
	const after = getPaintStyle(painter, element);
	if (before.counters !== after.counters) {
		return "whole";
	}
	if (
		before !== after &&
		(isDocumentElement(element) || isBodyElement(element)) &&
		(before.fill !== after.fill ||
			before.gradient !== after.gradient ||
			before.images !== after.images ||
			before.display !== after.display)
	) {
		return "whole";
	}
	return before === after;
}

// The text cells of a box or one of its pseudo-elements: color, weight,
// style and lines.
function readTextCell(element: Element, pseudo = ""): CellStyle {
	const color = getComputedValue(element, "color", pseudo);
	const decoration = CSSValues.parseTextDecorationLine(
		getComputedValue(element, "text-decoration-line", pseudo),
	);
	const {bold, dim} = resolveFontWeight(
		getComputedValue(element, "font-weight", pseudo),
	);
	return {
		fg: color && color !== "initial" && !CSSValues.isHighlightColor(color)
			? CSSValues.numberFromCSSColor(color)
			: undefined,
		bold,
		dim,
		italic: getComputedValue(element, "font-style", pseudo) === "italic",
		underline: decoration.underline,
		underlineStyle:
			getComputedValue(
				element,
				"text-decoration-style",
				pseudo,
			) ===
			"double"
				? "double"
				: undefined,
		strikethrough: decoration.lineThrough,
		invisible:
			CSSValues.parseColor(color)?.alpha === 0 &&
			!showsTransparentText(element, pseudo),
	};
}

// Transparent text that is drawn some other way: clipped to its own or a
// transparent ancestor's background, which here has no gradient to show,
// so it keeps the default color; or through a shadow, drawn as the text.
function showsTransparentText(element: Element, pseudo: string): boolean {
	if (getComputedValue(element, "text-shadow", pseudo) !== "none") {
		return true;
	}
	for (
		let node: Element | null = element, own = pseudo;
		node !== null;
		node = flatParentElement(node), own = ""
	) {
		if (
			CSSValues.mentions(getComputedValue(node, "background-clip", own), "text")
		) {
			return true;
		}
		const color = CSSValues.parseColor(getComputedValue(node, "color", own));
		if (color === null || color.alpha !== 0) {
			return false;
		}
	}
	return false;
}

function readPaintStyle(element: Element): PaintStyle {
	const text = readTextCell(element);
	const fg = text.fg as number | undefined;
	const backgroundColor = getComputedValue(element, "background-color");
	// Canvas clears the box to the terminal's default background, opaque in
	// every theme. Highlight fills it with inverse.
	const isCanvasBg =
		Boolean(backgroundColor) && CSSValues.isCanvasColor(backgroundColor);
	const isHighlightBox =
		Boolean(backgroundColor) && CSSValues.isHighlightColor(backgroundColor);
	const field = CSSValues.isFieldColor(backgroundColor ?? "");
	const bg = field
		? getFieldBackground(element)
		: backgroundColor &&
		!isCanvasBg &&
		backgroundColor !== "initial" &&
		!CSSValues.isTransparentColor(backgroundColor) &&
		!CSSValues.isHighlightColor(backgroundColor)
			? CSSValues.numberFromCSSColor(backgroundColor)
			: undefined;
	const fill = bg != null || isCanvasBg || isHighlightBox
		? isCanvasBg ? "default" : isHighlightBox ? "inverse" : bg!
		: null;
	const sides = resolveBorderSides(element);
	// Unauthored, a border is the terminal's default foreground, because
	// no theme-safe color exists. A transparent side keeps its space and
	// paints no glyph.
	const sideFor = (
		line: LineStyle["style"] | undefined,
		prop: string,
	): LineStyle | undefined => {
		if (!line) {
			return undefined;
		}
		const borderColor = getComputedValue(element, prop);
		if (CSSValues.isTransparentColor(borderColor)) {
			return undefined;
		}
		return {
			style: line,
			color:
				borderColor &&
				borderColor !== "currentcolor" &&
				borderColor !== "currentColor"
					? CSSValues.numberFromCSSColor(borderColor)
					: fg,
		};
	};
	const border: BorderPaint = {
		top: sideFor(sides.top, "border-top-color"),
		right: sideFor(sides.right, "border-right-color"),
		bottom: sideFor(sides.bottom, "border-bottom-color"),
		left: sideFor(sides.left, "border-left-color"),
		topLeft: sides.topLeft,
		topRight: sides.topRight,
		bottomRight: sides.bottomRight,
		bottomLeft: sides.bottomLeft,
	};
	// An outline repaints a bordered box's ring in its color. A borderless
	// box gets an overline along its top row and an underline along its
	// bottom row.
	const outlineStyle = getComputedValue(element, "outline-style");
	let outlineColor: number | undefined | null = null;
	if (
		outlineStyle &&
		outlineStyle !== "none" &&
		CSSValues.parseBorderWidthValue(
			getComputedValue(element, "outline-width"),
		) !==
		0
	) {
		const outline = getComputedValue(element, "outline-color")
			.trim()
			.toLowerCase();
		const hasColor =
			Boolean(outline) &&
			outline !== "auto" &&
			outline !== "currentcolor" &&
			outline !== "invert" &&
			!CSSValues.isHighlightColor(outline);
		// `auto`, the initial value and what `outline: 1px solid` leaves,
		// takes the element's own color, as a border's currentcolor does.
		outlineColor = hasColor ? CSSValues.numberFromCSSColor(outline) : fg;
	}
	const gradient = getGradient(element);
	const images = readBackgroundImages(element);
	const model = getBoxModel(element);
	return {
		others: PAINTED_ELSEWHERE.map((property) =>
			getComputedValue(element, property),
		).join("\0"),
		counters: ["counter-reset", "counter-increment", "counter-set"]
			.map((property) => getComputedValue(element, property))
			.join("\0"),
		// Whole cells, as layout rounds the content edge.
		contentInsetX: Math.round(model.paddingLeft + model.borderLeftWidth),
		contentInsetY: Math.round(model.paddingTop + model.borderTopWidth),
		display: getDeclaredDisplay(element),
		undecorated:
			isAtomicInline(getDeclaredDisplay(element) as Display) ||
			["absolute", "fixed"].includes(getComputedValue(element, "position")),
		visible: getComputedValue(element, "visibility") === "visible",
		opacity: parseOpacity(getComputedValue(element, "opacity")),
		fg,
		bg,
		fill,
		field,
		gradient,
		images,
		border: border.top || border.right || border.bottom || border.left
			? border
			: null,
		outlineColor,
		textTransform: getComputedValue(element, "text-transform"),
		whiteSpace: getWhiteSpace(element),
		tabSize: getTabSize(element),
		offset: getComputedValue(element, "position") === "relative"
			? INSET_EDGES.map((edge) => getComputedValue(element, edge)).join(" ")
			: "",
		cell: {
			...text,
			// A gradient or an image gives every cell its own background, so
			// naming one here would repaint the run flat under the text. An undefined
			// background leaves each cell the color they put there.
			// A translucent one is blended once, by the fill, and the text
			// sits on what that left.
			bg:
				gradient === null &&
				images === null &&
				(bg === undefined || bg < CSSValues.TRANSPARENCY_UNIT)
					? bg
					: undefined,
			// The background alone carries inverse. color: HighlightText alone
			// resolves to nothing, so an author color does not defeat it.
			inverse: isHighlightBox || undefined,
		},
	};
}

interface Rect {
	left: number;
	top: number;
	width: number;
	height: number;
}

interface Origin {
	x: number;
	y: number;
}

interface TextFragment {
	rect: Rect;
	column: number;
	startOffset: number;
	endOffset: number;
	visualBase: "ltr" | "rtl" | null;
}

// What a frame keeps of each pool for the next: a screen's worth, not a
// whole document a static print painted at once.
const KEPT_RECORDS = 4096;

// Where an edge's rect is worked out, which the boxes it covers copy.
const EDGE_RECT: Rect = {left: 0, top: 0, width: 0, height: 0};
const INSIDE_EDGE_RECT: Rect = {left: 0, top: 0, width: 0, height: 0};

// The spaces a line hangs past its end are in the fragment's data, for the
// caret, but not in its rect, and drawing them would cover what lies past
// the box. Right to left, the end of the line is its left.
function withoutHangingSpaces(
	text: string,
	fragment: TextFragment,
	clusterWidths: ClusterWidths,
): string {
	let excess = clusterWidths.measure(text) - Math.round(fragment.rect.width);
	if (fragment.visualBase === "rtl") {
		let start = 0;
		while (excess > 0 && text[start] === " ") {
			start++;
			excess--;
		}
		return text.slice(start);
	}
	let end = text.length;
	while (excess > 0 && text[end - 1] === " ") {
		end--;
		excess--;
	}
	return text.slice(0, end);
}

interface PainterRun {
	texts: Map<Text, TextFragment[]>;
	boxes: Map<Element, Rect[]>;
	leaves: Map<Element, {rect: Rect; leaf: InlineBlockLeaf}>;
	// What resolving the run works from: the line each box's last rect is
	// on.
	boxLines: Map<Element, number>;
}

// A run is painted before the next one at its depth is resolved, and an
// inline-block in it paints its own runs one deeper, so the maps of one
// run a depth are reused, cleared once it is painted so they hold no
// node past it. Clearing a map makes it a new table, so an empty one is
// left as it is.
const runs: PainterRun[] = [];
let runDepth = 0;

function takeRun(): PainterRun {
	runs[runDepth] ??= {
		texts: new Map(),
		boxes: new Map(),
		leaves: new Map(),
		boxLines: new Map(),
	};
	return runs[runDepth++];
}

function releaseRun(run: PainterRun): void {
	clearMap(run.texts);
	clearMap(run.boxes);
	clearMap(run.leaves);
	clearMap(run.boxLines);
	runDepth--;
}

function clearMap(map: Map<unknown, unknown>): void {
	if (map.size > 0) {
		map.clear();
	}
}

function unionRect(rects: Rect[]): Rect {
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	for (let index = 0; index < rects.length; index++) {
		const rect = rects[index];
		left = Math.min(left, rect.left);
		top = Math.min(top, rect.top);
		right = Math.max(right, rect.left + rect.width);
		bottom = Math.max(bottom, rect.top + rect.height);
	}
	return {left, top, width: right - left, height: bottom - top};
}

/**
 * Each registered highlight's share of the text nodes it covers, for one
 * frame. A share is an index into the arrays, and a text node's shares
 * chain through next in paint order, from the first its entry in heads
 * names. last holds the end of the chain at the index of its first, and
 * owners the text node of each share. The entries in heads are kept from
 * frame to frame, so a text node highlighted in both is not added again,
 * and an entry is this frame's while its share is below count and owned
 * by its text node.
 */
interface HighlightRuns {
	heads: Map<Text, number>;
	owners: Array<Text | null>;
	pseudos: string[];
	from: Int32Array;
	to: Int32Array;
	next: Int32Array;
	last: Int32Array;
	count: number;
}

function createHighlightRuns(capacity: number): HighlightRuns {
	return {
		heads: new Map(),
		owners: [],
		pseudos: [],
		from: new Int32Array(capacity),
		to: new Int32Array(capacity),
		next: new Int32Array(capacity),
		last: new Int32Array(capacity),
		count: 0,
	};
}

function growHighlightRuns(runs: HighlightRuns): void {
	const grown = createHighlightRuns(runs.from.length * 2);
	grown.from.set(runs.from);
	grown.to.set(runs.to);
	grown.next.set(runs.next);
	grown.last.set(runs.last);
	runs.from = grown.from;
	runs.to = grown.to;
	runs.next = grown.next;
	runs.last = grown.last;
}

function addHighlightRun(
	runs: HighlightRuns,
	textNode: Text,
	pseudo: string,
	from: number,
	to: number,
): void {
	if (runs.count === runs.from.length) {
		growHighlightRuns(runs);
	}
	const index = runs.count++;
	runs.owners[index] = textNode;
	runs.pseudos[index] = pseudo;
	runs.from[index] = from;
	runs.to[index] = to;
	runs.next[index] = -1;
	const head = runs.heads.get(textNode);
	if (head === undefined || head >= index || runs.owners[head] !== textNode) {
		runs.heads.set(textNode, index);
		runs.last[index] = index;
	} else {
		runs.next[runs.last[head]] = index;
		runs.last[head] = index;
	}
}

// Arrays a frame with much highlighted text grew past the kept size go
// back to it once a frame needs no more than that.
function clearHighlightRuns(runs: HighlightRuns): number {
	const previous = runs.count;
	if (runs.from.length > KEPT_RECORDS && previous <= KEPT_RECORDS) {
		Object.assign(runs, createHighlightRuns(KEPT_RECORDS));
	}
	runs.count = 0;
	return previous;
}

// Drops the entries of text nodes this frame did not highlight, and the
// last frame's text nodes past this frame's shares.
function sweepHighlightRuns(runs: HighlightRuns, previous: number): void {
	const {heads, owners, count} = runs;
	heads.forEach((head, textNode) => {
		if (head >= count || owners[head] !== textNode) {
			heads.delete(textNode);
		}
	});
	for (let index = count; index < previous && index < owners.length; index++) {
		owners[index] = null;
	}
}

export class Painter {
	window: Window;
	document: Document;
	layout: Layout;
	cascade: Cascade;
	framebuffer: Framebuffer;
	topLayer: Set<Element>;
	// Each list marker paints at most once per frame.
	renderedOutsideMarkers: WeakSet<Element>;
	// Paint extents are cached in unscrolled rows of a frame: the
	// document's, or an inline-block's own root's. The band is culled
	// against them in the frame being painted, which a scrolled subtree
	// paints this many rows higher than it counts.
	frame: LayoutNode;
	scrolledRows: number;
	highlightedText: HighlightRuns;
	highlightStyles: Map<Element, Map<string, HighlightPaint | null>>;
	// Where this frame painted each text, for the overflow markers drawn
	// after it, which would otherwise ask layout to place it again.
	paintedText: Map<Text, TextFragment[]>;
	// Each element's opacity under its ancestors', as looked up this frame.
	opacities: Map<Element, number>;
	decorated: Map<Element, CellStyle>;
	// What the document's selection holds this frame, when it holds any.
	selectedRange: Range | null;
	// The rects and text fragments this frame's runs resolved to, kept for
	// the next frame's, as nothing holds one past the frame it was made in.
	rects: Rect[];
	rectsTaken: number;
	fragments: TextFragment[];
	fragmentsTaken: number;
	// The root, or the body standing in for it, whose background color
	// fills the whole screen, as a browser paints it across the canvas.
	canvasElement: Element | null;
	// The document rows that color fills, down to the screen's bottom row
	// when the page is drawn in the flow under what came before it, or
	// null for every row the frame has.
	canvasRows: number | null;
	// The floats met in the block formatting contexts being painted, each
	// with where it paints, painted once its context's boxes have been.
	floats: Array<LayoutNode | Origin>;
	floatsOpen: boolean;

	constructor(
		document: Document,
		layout: Layout,
		cascade: Cascade,
		framebuffer: Framebuffer,
	) {
		this.renderedOutsideMarkers = new WeakSet<Element>();
		this.frame = layout.initialBlock;
		this.scrolledRows = 0;
		this.highlightedText = createHighlightRuns(64);
		this.highlightStyles = new Map();
		this.paintedText = new Map();
		this.opacities = new Map();
		this.decorated = new Map();
		this.selectedRange = null;
		this.rects = [];
		this.rectsTaken = 0;
		this.fragments = [];
		this.fragmentsTaken = 0;
		this.canvasElement = null;
		this.canvasRows = null;
		this.floats = [];
		this.floatsOpen = false;
		this.window = document.defaultView as unknown as Window;
		this.document = document;
		this.layout = layout;
		this.cascade = cascade;
		this.framebuffer = framebuffer;
		this.topLayer = getTopLayer(document) as unknown as Set<Element>;
	}
}

/**
 * The buffer rows a journalled element scroll covers, or null when the
 * terminal cannot shift them. DECSTBM margins are horizontal, so a row
 * shift is the region's full width or nothing. Content overlapping the
 * shift is dragged along and the diff repairs it. A box narrower than the
 * terminal shifts only when repairing what lies beside it costs less than
 * repainting the box.
 */
export function resolveRowShift(
	painter: Painter,
	regionHeight: number,
	record: {element: Element; delta: number} | null,
): {delta: number; top: number; end: number} | null {
	const framebuffer = painter.framebuffer;
	const layout = painter.layout;
	if (
		record === null ||
		record.delta === 0 ||
		// One row shift per frame. The document scroll's region already
		// contains this box.
		framebuffer.journal.frameScrollRows !== 0 ||
		!record.element.isConnected
	) {
		return null;
	}
	const rect = layout.getRect(record.element);
	if (rect === null) {
		return null;
	}

	// The scroll port is the padding box.
	const border = getCellBorderWidths(record.element);
	const across = getScreenLeft(painter, record.element, rect);
	const left = across + border.left;
	const right = across + rect.width - border.right;

	// Layout rows are document rows. Buffer rows are the document
	// scroll's. A fixed box is laid out in viewport rows and the paint
	// cancels the document scroll for it.
	const lift = layout.isInFixedSpace(record.element)
		? 0
		: framebuffer.scrollRow;
	const top = Math.max(0, Math.round(rect.top + border.top) - lift);
	const end = Math.min(
		regionHeight,
		Math.round(rect.top + rect.height - border.bottom) - lift,
	);
	if (end - top <= Math.abs(record.delta)) {
		return null;
	}
	const delta = record.delta;
	if (
		(left > 0 || right < framebuffer.cols) &&
		!framebuffer.insetShiftPays({delta, top, end, left, right})
	) {
		return null;
	}
	return {delta, top, end};
}

// The screen column a box starts at.
function getScreenLeft(
	painter: Painter,
	element: Element,
	rect: DOMRect,
): number {
	return painter.layout.isInFixedSpace(element)
		? rect.left
		: rect.left - painter.framebuffer.scrollCol;
}

/** The buffer rows a shift leaves empty. */
export function getExposedRows(
	{delta, top, end}: {delta: number; top: number; end: number},
): [number, number] {
	return delta > 0 ? [end - delta, end] : [top, top - delta];
}

/**
 * The buffer rows to paint after the terminal shifted the page's: those it
 * exposed, those it left alone, and each fixed box's, with the ones it was
 * shifted to. Undefined when something else stays put. Sticky boxes report
 * their own.
 */
export function getRowsAfterPageScroll(
	painter: Painter,
	shift: {delta: number; top: number; end: number},
	regionHeight: number,
): Array<[number, number]> | undefined {
	const {layout} = painter;
	const canvas = findCanvasElement(painter);
	const style = canvas === null ? null : getPaintStyle(painter, canvas);
	if (
		renderedTopLayer(painter.document).length > 0 ||
		(style !== null && (style.gradient !== null || style.images !== null))
	) {
		return undefined;
	}
	const rows = [getExposedRows(shift)];
	if (shift.top > 0) {
		rows.push([0, shift.top]);
	}
	if (shift.end < regionHeight) {
		rows.push([shift.end, regionHeight]);
	}
	for (const element of layout.positionedElements) {
		const node = getLayoutNode(layout, element);
		if (node?.style.positionType !== "fixed" || !flatIsConnected(element)) {
			continue;
		}
		const extent = paintExtent(node, layout.initialBlock);
		if (extent === undefined) {
			return undefined;
		}
		if (extent.fixed) {
			rows.push(
				[extent.top, extent.bottom],
				[extent.top - shift.delta, extent.bottom - shift.delta],
			);
		}
	}
	return rows;
}

/**
 * Whether a frame can paint only the rows a box's scroll exposed, and
 * those that changed, the rest carried by the shift: the shift spans the
 * width, and nothing over the shifted rows stays put while the box's
 * content moves. A gradient or an image in the background stays put too,
 * and so does an outline around the box or one it is in.
 */
export function rowShiftCarriesPaint(
	painter: Painter,
	element: Element,
	shift: {top: number; end: number},
): boolean {
	const layout = painter.layout;
	const framebuffer = painter.framebuffer;
	if (renderedTopLayer(painter.document).length > 0) {
		return false;
	}
	const rect = layout.getRect(element);
	if (rect === null) {
		return false;
	}
	const border = getCellBorderWidths(element);
	const left = getScreenLeft(painter, element, rect);
	if (
		left + border.left > 0 ||
		left + rect.width - border.right < framebuffer.cols
	) {
		return false;
	}
	const around = new Set<Element>();
	for (
		let box: Element | null = element;
		box !== null;
		box = flatParentElement(box)
	) {
		// An outline is drawn on its box's edge rows, so it stays put, as a
		// focus ring does while the box it rings scrolls under it.
		const style = getPaintStyle(painter, box);
		if (
			style.gradient !== null ||
			style.images !== null ||
			style.outlineColor !== null
		) {
			return false;
		}
		around.add(box);
	}
	for (const positioned of layout.positionedElements) {
		if (around.has(positioned) || !flatIsConnected(positioned)) {
			continue;
		}
		let inside = false;
		for (
			let box = flatParentElement(positioned);
			box !== null;
			box = flatParentElement(box)
		) {
			if (box === element) {
				inside = true;
				break;
			}
		}
		if (inside) {
			// What is positioned in the box moves with its content, unless it
			// sticks or is placed against something outside it.
			const position = getComputedValue(positioned, "position");
			if (position === "relative" || position === "static") {
				continue;
			}
			return false;
		}
		const box = layout.getRect(positioned);
		if (box === null) {
			continue;
		}
		const lift = layout.isInFixedSpace(positioned) ? 0 : framebuffer.scrollRow;
		const top = Math.round(box.top) - lift;
		const bottom = Math.round(box.top + box.height) - lift;
		if (bottom > shift.top && top < shift.end) {
			return false;
		}
	}
	// Nor does a box beside one the scrolled box sits in, pulled over its
	// rows by a negative margin or moved there by a transform.
	const lift = framebuffer.scrollRow;
	for (
		let node = getLayoutNode(layout, element);
		node !== null && node.parent !== null;
		node = node.parent
	) {
		const siblings = node.parent.children;
		for (let index = 0; index < siblings.length; index++) {
			const extent = siblings[index] === node
				? undefined
				: paintExtent(siblings[index], layout.initialBlock);
			if (
				extent !== undefined &&
				extent.bottom > extent.top &&
				extent.bottom - lift > shift.top &&
				extent.top - lift < shift.end
			) {
				return false;
			}
		}
	}
	return true;
}

/**
 * The rows a document scroll shifts: the region, less the full-width
 * fixed bars at its top and bottom edges, which stay where they are on
 * screen. Null when no bar trims it.
 */
export function resolveDocumentScrollBand(
	painter: Painter,
	regionHeight: number,
	delta: number,
): {delta: number; top: number; end: number} | null {
	const bars = fullWidthFixedRows(painter.layout, painter.framebuffer.cols);
	if (bars.length === 0) {
		return null;
	}
	let top = 0;
	let end = regionHeight;
	for (let trimmed = true; trimmed;) {
		trimmed = false;
		for (const [barTop, barBottom] of bars) {
			if (barTop <= top && barBottom > top) {
				top = barBottom;
				trimmed = true;
			}
			if (barTop < end && barBottom >= end) {
				end = barTop;
				trimmed = true;
			}
		}
	}
	if ((top === 0 && end === regionHeight) || end - top <= Math.abs(delta)) {
		return null;
	}
	return {delta, top, end};
}

export function paint(painter: Painter, ctx: CellPainter): void {
	clearMap(painter.paintedText);
	clearMap(painter.opacities);
	clearMap(painter.decorated);
	clearMap(painter.highlightStyles);
	// A frame with no rows to paint, one asked for in case input changed
	// something, lets go of the last frame's and does no more.
	if (ctx.bands.length === 0) {
		sweepHighlightRuns(
			painter.highlightedText,
			clearHighlightRuns(painter.highlightedText),
		);
		painter.selectedRange = null;
		return;
	}
	collectHighlightedText(painter);
	painter.rectsTaken = 0;
	painter.fragmentsTaken = 0;
	if (painter.rects.length > KEPT_RECORDS) {
		painter.rects.length = KEPT_RECORDS;
	}
	if (painter.fragments.length > KEPT_RECORDS) {
		painter.fragments.length = KEPT_RECORDS;
	}
	painter.selectedRange = getSelectedRange(painter.window);
	const layers = collectStackingLayers(painter.layout, painter.topLayer);
	const root = painter.layout.getPaintRoot();
	const rendered = renderedTopLayer(painter.document) as unknown as Element[];
	const canvas = painter.canvasElement = findCanvasElement(painter);
	const canvasFill = canvas === null
		? null
		: getPaintStyle(painter, canvas).fill;
	for (const [top, bottom] of ctx.bands) {
		ctx.bandTop = top;
		ctx.bandBottom = bottom;
		const fillBottom = painter.canvasRows === null
			? bottom
			: Math.min(bottom, painter.canvasRows);
		if (canvasFill !== null && fillBottom > top) {
			const clip = ctx.clipRect;
			ctx.clipRect = null;
			ctx.drawRect(
				-ctx.columnOffset,
				top - ctx.rowOffset,
				ctx.cols,
				fillBottom - top,
				canvasFill,
			);
			ctx.clipRect = clip;
		}
		paintBand(painter, ctx, root, rendered, layers);
	}
}

// The root's background is the canvas's. A root <html> with none takes
// its body's, as CSS Backgrounds says.
function findCanvasElement(painter: Painter): Element | null {
	const document = painter.document;
	const html = document.documentElement as Element | null;
	if (html === null) {
		return null;
	}
	const htmlStyle = getPaintStyle(painter, html);
	if (htmlStyle.display === "none") {
		return null;
	}
	if (htmlStyle.fill !== null || htmlStyle.gradient !== null) {
		return html;
	}
	const body = document.body as Element | null;
	if (body === null || getLocalName(html) !== "html") {
		return null;
	}
	const bodyStyle = getPaintStyle(painter, body);
	return bodyStyle.display !== "none" &&
			(bodyStyle.fill !== null || bodyStyle.gradient !== null)
		? body
		: null;
}

/**
 * Checks a frame that repainted only some rows against one painted
 * whole, for tests. A frame that differs throws, naming the cells.
 */
export function checkPartialFrame(
	painter: Painter,
	ctx: CellPainter,
	previousCaret: Caret | null,
): void {
	const whole = new CellPainter(
		new CellGrid(ctx.rows, ctx.cols, ctx.grid.clusterWidths),
		ctx.rowOffset,
		ctx.columnOffset,
	);
	whole.backdrop = ctx.backdrop;
	whole.graphics = ctx.graphics;
	whole.layers = ctx.layers === null
		? null
		: new Uint32Array(ctx.layers.length);
	paint(painter, whole);
	ctx.grid.settleGlyphs();
	whole.grid.settleGlyphs();
	const differences: string[] = [];
	const a = ctx.grid;
	const b = whole.grid;
	for (let index = 0; index < a.cluster.length; index++) {
		if (
			a.cluster[index] !== b.cluster[index] ||
			a.fg[index] !== b.fg[index] ||
			a.bg[index] !== b.bg[index] ||
			a.attrs[index] !== b.attrs[index] ||
			a.border[index] !== b.border[index] ||
			(a.border[index] !== 0 &&
				ctx.layers !== null &&
				ctx.layers[index] !== whole.layers![index])
		) {
			differences.push(
				`row ${Math.floor(index / ctx.cols)} col ${index % ctx.cols}`,
			);
		}
	}
	const caret = ctx.getCaret(previousCaret);
	if (JSON.stringify(caret) !== JSON.stringify(whole.caret)) {
		differences.push(
			`caret ${JSON.stringify(caret)}, whole ${JSON.stringify(whole.caret)}`,
		);
	}
	if (differences.length > 0) {
		throw new Error(
			`A frame repainting rows ${JSON.stringify(ctx.bands)} differs from ` +
				`a whole one at ${differences.slice(0, 8).join(", ")}`,
		);
	}
}

function paintBand(
	painter: Painter,
	ctx: CellPainter,
	root: Element,
	rendered: Element[],
	layers: StackingLayers,
): void {
	painter.renderedOutsideMarkers = new WeakSet<Element>();
	painter.frame = painter.layout.initialBlock;
	painter.scrolledRows = 0;
	renderStackingContext(painter, root, ctx, layers);
	for (const element of rendered) {
		const previousClip = ctx.clipRect;
		const previousRowOffset = ctx.rowOffset;
		const previousColumnOffset = ctx.columnOffset;
		ctx.clipRect = null;
		if (painter.layout.isInFixedSpace(element)) {
			ctx.rowOffset += painter.framebuffer.scrollRow;
			ctx.columnOffset += painter.framebuffer.scrollCol;
		}
		// Entered from outside its ancestor chain, so seed the culling
		// shift.
		painter.scrolledRows = scrolledAncestorRows(painter.layout, element);
		try {
			renderBackdrop(element, ctx);
			renderStackingContext(painter, element, ctx, layers);
		} finally {
			ctx.clipRect = previousClip;
			ctx.rowOffset = previousRowOffset;
			ctx.columnOffset = previousColumnOffset;
			painter.scrolledRows = 0;
		}
	}
}

// The paint style of every element that shares its values, held once
// for each set of values, so two alike are one object.
const PAINT_STYLE: StyleGroup<PaintStyle> = {
	name: "paint",
	read: readPaintStyle,
};

function getPaintStyle(painter: Painter, element: Element): PaintStyle {
	const key = painter.cascade.getStyleKey(element);
	const known = key === null ? undefined : paintStyles.get(key);
	if (known !== undefined) {
		return known;
	}
	const style = getStyleGroup(element, PAINT_STYLE);
	if (key !== null) {
		paintStyles.set(key, style);
	}
	return style;
}

// Whatever the ::backdrop rules resolve to, the UA sheet's included.
function renderBackdrop(element: Element, ctx: CellPainter): void {
	const fill = getBackgroundFill(
		getComputedValue(element, "background-color", "::backdrop"),
	);
	if (fill === null) {
		return;
	}
	// The viewport in document coordinates.
	ctx.drawRect(-ctx.columnOffset, -ctx.rowOffset, ctx.cols, ctx.rows, fill);
}

// CSS layer order: the root's box, negative-z contexts, in-flow
// content, the positioned z:auto/0 layer, positive-z contexts. A z:auto
// member does not isolate. Its own positioned descendants sit in this
// context's buckets.
function renderStackingContext(
	painter: Painter,
	root: Element,
	ctx: CellPainter,
	layers: StackingLayers,
): void {
	const outer = ctx.layer;
	ctx.layer = getLayerNumber(root);
	try {
		renderContextLayers(painter, root, ctx, layers);
	} finally {
		ctx.layer = outer;
	}
}

// A number for each stacking context, the same one every frame.
const layerNumbers = new WeakMap<Element, number>();
let lastLayerNumber = 0;

function getLayerNumber(root: Element): number {
	let number = layerNumbers.get(root);
	if (number === undefined) {
		number = ++lastLayerNumber >>> 0;
		layerNumbers.set(root, number);
	}
	return number;
}

function renderContextLayers(
	painter: Painter,
	root: Element,
	ctx: CellPainter,
	layers: StackingLayers,
): void {
	const bucket = layers.get(root);
	if (!bucket) {
		paintEntry(painter, root, ctx);
		return;
	}
	const contextClip = ctx.clipRect;
	const clips = new Map<Element, ClipRect | null>();
	// A context in fixed space was entered with the scroll cancelled.
	const fixedRoot = painter.layout.isInFixedSpace(root);
	const paintMember = (element: Element) => {
		// A layer member paints from its stacking context, not through its
		// ancestors, so one inside a transparent ancestor is skipped here.
		const parent = flatParentElement(element);
		if (parent !== null && getOpacity(painter, parent) === 0) {
			return;
		}
		const previousClip = ctx.clipRect;
		const previousLayer = ctx.layer;
		const previousRowOffset = ctx.rowOffset;
		const previousColumnOffset = ctx.columnOffset;
		const previousScrolled = painter.scrolledRows;
		// Entered from its stacking context, not its ancestor chain.
		painter.scrolledRows = scrolledAncestorRows(painter.layout, element);
		// Fixed space cancels the document scroll for the whole subtree. An
		// absolute box inside a fixed bar moves with it.
		if (!fixedRoot && painter.layout.isInFixedSpace(element)) {
			ctx.rowOffset = previousRowOffset + painter.framebuffer.scrollRow;
			ctx.columnOffset = previousColumnOffset + painter.framebuffer.scrollCol;
		}
		try {
			// Most members lie outside the band, so the clip is found only for
			// one that paints in it, or has members of its own that may.
			if (!layers.has(element) && isEntryCulled(painter, element, ctx)) {
				return;
			}
			ctx.clipRect = getPositionedClip(
				painter.layout,
				element,
				root,
				contextClip,
				false,
				clips,
			);
			if (isStackingContext(element)) {
				renderStackingContext(painter, element, ctx, layers);
			} else {
				paintEntry(painter, element, ctx);
			}
		} finally {
			ctx.layer = previousLayer;
			ctx.clipRect = previousClip;
			ctx.rowOffset = previousRowOffset;
			ctx.columnOffset = previousColumnOffset;
			painter.scrolledRows = previousScrolled;
		}
	};
	const paintNegative = (): void => {
		for (const element of bucket.neg) {
			paintMember(element);
		}
	};
	if (getLayoutNode(painter.layout, root) === null) {
		// An inline's own text is painted with the lines it is in.
		paintNegative();
	} else {
		paintEntry(painter, root, ctx, paintNegative);
	}
	for (const element of bucket.zero) {
		paintMember(element);
	}
	for (const element of bucket.pos) {
		paintMember(element);
	}
}

// The element's opacity under those of its flat tree ancestors.
function getOpacity(painter: Painter, element: Element): number {
	let opacity = painter.opacities.get(element);
	if (opacity === undefined) {
		const parent = flatParentElement(element);
		opacity =
			getPaintStyle(painter, element).opacity *
			(parent === null ? 1 : getOpacity(painter, parent));
		painter.opacities.set(element, opacity);
	}
	return opacity;
}

// The element's text cell under the lines its ancestors draw through it
// (css-text-decor-3 §2.1). A descendant adds lines and removes none.
function getDecoratedCell(painter: Painter, element: Element): CellStyle {
	let cell = painter.decorated.get(element);
	if (cell === undefined) {
		const style = getPaintStyle(painter, element);
		cell = style.cell;
		// The text sits on what its box's faded fill left.
		if (cell.bg !== undefined && getOpacity(painter, element) < 1) {
			cell = {...cell, bg: undefined};
		}
		const parent = style.undecorated ? null : flatParentElement(element);
		if (parent !== null) {
			const over = getDecoratedCell(painter, parent);
			const underline = over.underline && !cell.underline;
			if (underline || (over.strikethrough && !cell.strikethrough)) {
				cell = {
					...cell,
					underline: cell.underline || over.underline,
					underlineStyle: underline ? over.underlineStyle : cell.underlineStyle,
					strikethrough: cell.strikethrough || over.strikethrough,
				};
			}
		}
		painter.decorated.set(element, cell);
	}
	return cell;
}

function paintEntry(
	painter: Painter,
	element: Element,
	ctx: CellPainter,
	afterOwnBox?: () => void,
): void {
	const layout = painter.layout;
	const node = getLayoutNode(layout, element);
	if (node === null) {
		return;
	}
	const rect = layout.getRect(element);
	if (rect === null) {
		return;
	}
	const paint = () =>
		paintBlock(
			painter,
			element,
			node,
			{x: rect.x, y: rect.y},
			ctx,
			afterOwnBox,
		);
	// A box an inline-block lays out has its extents counted from that
	// box's own root, so the band is counted from there too, as it is when
	// the inline-block paints its content.
	const frame = getExtentFrame(node);
	const extent = frame === undefined ? undefined : paintExtent(node, frame);
	if (
		frame === undefined || extent === undefined || frame === layout.initialBlock
	) {
		paint();
		return;
	}
	paintInFrame(painter, frame, extent.origin - Math.round(rect.y), paint);
}

// Whether paintEntry would paint nothing, the band being clear of the
// rows its box paints.
function isEntryCulled(
	painter: Painter,
	element: Element,
	ctx: CellPainter,
): boolean {
	const node = getLayoutNode(painter.layout, element);
	if (node === null) {
		return true;
	}
	const frame = getExtentFrame(node);
	return (
		(frame === undefined ||
			paintExtent(node, frame) === undefined ||
			frame === painter.layout.initialBlock) &&
		isOutsideViewport(painter, ctx, node, element)
	);
}

// Paint with the band counted in another frame's rows.
function paintInFrame(
	painter: Painter,
	frame: LayoutNode,
	scrolledRows: number,
	paint: () => void,
): void {
	const previousFrame = painter.frame;
	const previousScrolled = painter.scrolledRows;
	painter.frame = frame;
	painter.scrolledRows = scrolledRows;
	try {
		paint();
	} finally {
		painter.frame = previousFrame;
		painter.scrolledRows = previousScrolled;
	}
}

function isOutsideViewport(
	painter: Painter,
	ctx: CellPainter,
	node: LayoutNode,
	element: Element | null,
): boolean {
	const extent = paintExtent(node, painter.frame);
	if (extent === undefined) {
		return false;
	}
	const top = -ctx.rowOffset + painter.scrolledRows + ctx.bandTop;
	const bottom = top + ctx.bandBottom - ctx.bandTop;
	if (extent.bottom > top && extent.top < bottom) {
		return false;
	}
	// A broken inline paints boxes outside its own layout subtree, so its
	// extent says nothing about them.
	return element === null || !painter.layout.getBox(element)?.broken;
}

function paintBlock(
	painter: Painter,
	element: Element,
	node: LayoutNode,
	origin: Origin,
	ctx: CellPainter,
	afterOwnBox?: () => void,
): void {
	if (isOutsideViewport(painter, ctx, node, element)) {
		// A fixed box in the layer may still be in view.
		afterOwnBox?.();
		return;
	}
	const style = getPaintStyle(painter, element);
	if (style.display === "none" || style.opacity === 0) {
		return;
	}
	const rect: Rect = {
		left: origin.x,
		top: origin.y,
		width: getComputedWidth(node),
		height: getComputedHeight(node),
	};
	paintBox(painter, element, style, [rect], rect, ctx);
	if (style.visible) {
		renderOutsideMarker(painter, element, style, rect, ctx);
	}
	paintCaret(painter, element, style, ctx);

	// The negative-z layer goes here, after the box and before its content.
	if (afterOwnBox) {
		afterOwnBox();
	}

	paintInside(painter, element, style, rect, ctx, node);
}

/** What a box holds, then the outline over it. */
function paintInside(
	painter: Painter,
	element: Element,
	style: PaintStyle,
	rect: Rect,
	ctx: CellPainter,
	content: LayoutNode | InlineBlockLeaf,
): void {
	if (isReplacedBox(element)) {
		paintReplaced(element, style, rect, ctx);
		paintOutline(element, style, rect, ctx);
		return;
	}

	// The math engine laid the whole subtree out into one box of cells.
	if (isMathRoot(element)) {
		if (style.visible) {
			renderMath(painter, element, rect, ctx);
		}
		paintOutline(element, style, rect, ctx);
		return;
	}
	paintContent(painter, element, style, rect, ctx, content);
	strokeSharedBorders(painter, element, style, rect, ctx);
	paintOutline(element, style, rect, ctx);
}

// What a box lays its content out as: its layout node's children, or the
// lines of the inline-block it is.
function paintContent(
	painter: Painter,
	element: Element,
	style: PaintStyle,
	rect: Rect,
	ctx: CellPainter,
	content: LayoutNode | InlineBlockLeaf,
): void {
	const layout = painter.layout;
	const isRoot = isDocumentElement(element) || isBodyElement(element);
	const scrolledRows = isRoot ? 0 : getScrollOffset(element, "top");
	const scrolledCols = isRoot ? 0 : getScrollOffset(element, "left");
	const origin: Origin = {
		x: rect.left - scrolledCols,
		y: rect.top - scrolledRows,
	};

	// Overflow clips descendants, never the element's own box.
	const previousClip = ctx.clipRect;
	const previousScrolled = painter.scrolledRows;
	const overflowX = getUsedOverflow(element, "x");
	ctx.clipRect = getOverflowClipRect(
		element,
		rect,
		overflowX,
		getUsedOverflow(element, "y"),
		previousClip,
	);
	painter.scrolledRows = previousScrolled + scrolledRows;
	try {
		const box = layout.getBox(element);
		const context = box?.independentFormattingContext ?? null;
		const own = box?.fragments ? ownLeaf(box.fragments, element) : null;
		if (own !== null && own.breakResult) {
			paintLines(
				painter,
				own.breakResult,
				flowContent(element),
				element,
				element,
				{x: origin.x + style.contentInsetX, y: origin.y + style.contentInsetY},
				ctx,
			);
		} else if (own === null && box?.fragments) {
			// A blockified inline reserved padding and border in its box
			// that its lines count from the inside of, and aligns them by
			// its own text-align.
			const inset = style.display === "inline" && hasItemParent(element);
			paintLines(
				painter,
				box.fragments,
				flowContent(element),
				element,
				inset ? element : box.container,
				{
					x: origin.x + (inset ? style.contentInsetX : 0),
					y: origin.y + (inset ? style.contentInsetY : 0),
				},
				ctx,
			);
		} else if (context !== null) {
			// The box lays its content out from 0, so what the viewport shows
			// of it is counted from where it paints, not from the document.
			const top = origin.y + style.contentInsetY;
			const outerFrame = painter.frame;
			const outerScrolled = painter.scrolledRows;
			painter.frame = context;
			painter.scrolledRows = -top;
			try {
				paintNodes(
					painter,
					context,
					{x: origin.x + style.contentInsetX, y: top},
					ctx,
				);
			} finally {
				painter.frame = outerFrame;
				painter.scrolledRows = outerScrolled;
			}
		} else if (!("type" in content)) {
			paintNodes(painter, content, origin, ctx);
		} else if (content.breakResult) {
			const model = content.boxModel;
			paintLines(
				painter,
				content.breakResult,
				flowContent(element),
				element,
				element,
				{
					x: origin.x + model.paddingLeft + model.borderLeftWidth,
					y: origin.y + model.paddingTop + model.borderTopWidth,
				},
				ctx,
			);
		}
		if (overflowX !== "visible") {
			paintOverflowMarkers(painter, element, ctx);
		}
	} finally {
		ctx.clipRect = previousClip;
		painter.scrolledRows = previousScrolled;
	}
}

// The text an element's own lines hold: its inline content, not what a
// nested block or inline-block lays out in lines of its own.
function getOwnLineText(element: Element, found: Text[] = []): Text[] {
	for (const child of flowContent(element)) {
		if (getNodeType(child) === child.TEXT_NODE) {
			found.push(child as Text);
		} else if (
			getNodeType(child) === child.ELEMENT_NODE &&
			getComputedValue(child as Element, "display") === "inline"
		) {
			getOwnLineText(child as Element, found);
		}
	}
	return found;
}

// What text-overflow puts at each edge a line overflows: nothing for
// clip, an ellipsis, or a string. One value is for the end edge, the
// right or, in a right-to-left box, the left (css-ui-3). Two are for the
// line-left edge and then the line-right, and a string is its own
// marker, as css-overflow-4 drafts it and Firefox ships it.
function getOverflowMarkers(
	element: Element,
): {left: string; right: string} | null {
	const value = getComputedValue(element, "text-overflow");
	if (value === "" || value === "clip") {
		return null;
	}
	const markers = CSSValues.getOverflowMarks(value);
	if (markers.length === 2) {
		return {left: markers[0], right: markers[1]};
	}
	const rtl = getComputedValue(element, "direction") === "rtl";
	return rtl
		? {left: markers[0] ?? "", right: ""}
		: {left: "", right: markers[0] ?? ""};
}

// A line that runs past a clipped edge ends there in the marker
// text-overflow asks for, in the box's own text style, covering the cells
// it needs.
function paintOverflowMarkers(
	painter: Painter,
	element: Element,
	ctx: CellPainter,
): void {
	const clip = ctx.clipRect;
	const markers = getOverflowMarkers(element);
	if (clip === null || markers === null) {
		return;
	}
	const cell = getDecoratedCell(painter, element);
	const rows = new Map<number, {left: number; right: number}>();
	for (const text of getOwnLineText(element)) {
		const fragments =
			painter.paintedText.get(text) ?? painter.layout.lineFragments(text);
		for (const fragment of fragments) {
			if (fragment.endOffset <= fragment.startOffset) {
				continue;
			}
			const row = Math.round(fragment.rect.top);
			const span = rows.get(row) ?? {left: Infinity, right: -Infinity};
			span.left = Math.min(span.left, Math.round(fragment.rect.left));
			span.right = Math.max(
				span.right,
				Math.round(fragment.rect.left + fragment.rect.width),
			);
			rows.set(row, span);
		}
	}
	for (const [row, span] of rows) {
		if (row < clip.top || row >= clip.bottom) {
			continue;
		}
		if (markers.left !== "" && span.left < clip.left) {
			ctx.drawText(markers.left, clip.left, row, cell);
		}
		if (
			markers.right !== "" &&
			span.right > clip.right &&
			Number.isFinite(clip.right)
		) {
			const width = ctx.measureText(markers.right).width;
			ctx.drawText(markers.right, clip.right - width, row, cell);
		}
	}
}

function ownLeaf(lines: Lines, element: Element): InlineBlockLeaf | null {
	if (lines.count !== 1 || lines.leaves.length !== 1) {
		return null;
	}
	const leaf = lines.getInlineBlock(0);
	return leaf?.node === element ? leaf : null;
}

function paintNodes(
	painter: Painter,
	node: LayoutNode,
	origin: Origin,
	ctx: CellPainter,
): void {
	const layout = painter.layout;
	const children = visibleChildren(painter, ctx, node);
	// css2 Appendix E step 5: a formatting context's floats paint over the
	// backgrounds of its blocks, wherever in it they came from.
	const outerOpen = painter.floatsOpen;
	const ownsFloats = !outerOpen || node.style.blockFormattingContext;
	const floatsFrom = painter.floats.length;
	painter.floatsOpen = true;
	for (let index = 0; index < children.length; index++) {
		const child = children[index];
		const owner = child.owner as Node | null;
		const childOrigin = {
			x: origin.x + child.snappedLeft,
			y: origin.y + child.snappedTop,
		};
		// An anonymous table paints nothing of its own, only its parts.
		if (owner === null) {
			paintNodes(painter, child, childOrigin, ctx);
			continue;
		}
		// A box laid out as one run paints as that run, so its opacity is
		// asked of it here. A run an inline box heads is its container's,
		// and the inline box answers for itself as it paints.
		if (getNodeType(owner) === owner.ELEMENT_NODE) {
			const style = getPaintStyle(painter, owner as Element);
			if (style.opacity === 0 && style.display !== "inline") {
				continue;
			}
		}
		const run = getRun(layout, child);
		if (run !== null) {
			paintRun(painter, run, childOrigin, ctx);
		} else if (
			getNodeType(owner) === owner.ELEMENT_NODE &&
			(implementsInterface(owner, HTMLElement) ||
				isMathRoot(owner) ||
				isReplacedBox(owner as Element)) &&
			!hoistedToLayer(layout, owner as Element)
		) {
			if (child.style.floatType !== "none") {
				painter.floats.push(child, childOrigin);
			} else {
				paintBlock(painter, owner as Element, child, childOrigin, ctx);
			}
		}
	}
	if (ownsFloats) {
		const floats = painter.floats;
		const end = floats.length;
		for (let at = floatsFrom; at < end; at += 2) {
			const float = floats[at] as LayoutNode;
			paintBlock(
				painter,
				float.owner as Element,
				float,
				floats[at + 1] as Origin,
				ctx,
			);
		}
		floats.length = floatsFrom;
	}
	painter.floatsOpen = outerOpen;
}

function visibleChildren(
	painter: Painter,
	ctx: CellPainter,
	node: LayoutNode,
): LayoutNode[] {
	const layout = painter.layout;
	const children = node.children;
	const top = -ctx.rowOffset + painter.scrolledRows + ctx.bandTop;
	const bottom = top + ctx.bandBottom - ctx.bandTop;
	const extent = paintExtent(node, painter.frame);
	const owner = node.owner as Node | null;
	if (
		extent === undefined ||
		!extent.rowOrdered ||
		node.measure !== null ||
		(owner !== null &&
			getNodeType(owner) === owner.ELEMENT_NODE &&
			layout.getBox(owner as Element)?.holdsFragments === true)
	) {
		return children;
	}
	let lo = 0;
	let hi = children.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		const childExtent = paintExtent(children[mid], painter.frame);
		if (childExtent !== undefined && childExtent.bottom <= top) {
			lo = mid + 1;
		} else {
			hi = mid;
		}
	}
	const visible: LayoutNode[] = [];
	for (let i = lo; i < children.length; i++) {
		const childExtent = paintExtent(children[i], painter.frame);
		if (childExtent !== undefined && childExtent.top >= bottom) {
			break;
		}
		visible.push(children[i]);
	}
	return visible;
}

// Whether a negative margin lays the box's edge over what is beside it:
// its own, a neighbour's toward it, or that of a box around it whose
// edge is the same edge.
function isLaidOver(element: Element, edge: Edge): boolean {
	const before = edge === "top" || edge === "left";
	for (let box: Element | null = element; box !== null;) {
		const own = getCellMargins(box)[edge];
		if (typeof own === "number" && own < 0) {
			return true;
		}
		const beside = before ? box.previousElementSibling : box.nextElementSibling;
		const toward = beside === null
			? 0
			: getCellMargins(beside)[OPPOSITE_EDGE[edge]];
		if (typeof toward === "number" && toward < 0) {
			return true;
		}
		const parent: Element | null = flatParentElement(box);
		if (
			parent === null ||
			getCellBorderWidths(parent)[edge] !== 0 ||
			getCellPadding(parent)[edge] !== 0
		) {
			return false;
		}
		box = parent;
	}
	return false;
}

// The sides whose stroke joins the border under it: those a margin laid
// there. A box that only overflows onto another covers it.
function getJoinedSides(
	element: Element,
	border: BorderPaint,
): Partial<Record<Edge, boolean>> | null {
	let sides: Partial<Record<Edge, boolean>> | null = null;
	for (const edge of ["top", "right", "bottom", "left"] as const) {
		if (border[edge] && isLaidOver(element, edge)) {
			sides ??= {};
			sides[edge] = true;
		}
	}
	return sides;
}

function paintBox(
	painter: Painter,
	element: Element,
	style: PaintStyle,
	fragments: Rect[],
	rect: Rect,
	ctx: CellPainter,
): void {
	if (!style.visible) {
		return;
	}
	const opacity = getOpacity(painter, element);
	if (style.fill !== null && element !== painter.canvasElement) {
		const joined = fragments.length === 1 && style.border !== null
			? getJoinedSides(element, style.border)
			: null;
		const fill = style.field ? getFieldBackground(element) : style.fill;
		for (const fragment of fragments) {
			ctx.drawRect(
				Math.round(fragment.left),
				Math.round(fragment.top),
				Math.round(fragment.width),
				Math.round(fragment.height),
				typeof fill === "number" && fill !== 0 && opacity < 1
					? CSSValues.fadeColor(fill, opacity)
					: fill,
				joined,
				fragments.length === 1 ? style.border : null,
			);
		}
	}
	// Over the flat fill, which a stop that is not opaque blends with.
	if (style.gradient !== null) {
		const cell = painter.framebuffer.cellPixels;
		for (const fragment of fragments) {
			loadGradients().renderGradient(
				ctx,
				style.gradient,
				fragment,
				cell.height / cell.width,
				getCellSize(painter.document),
				opacity,
			);
		}
	}
	if (style.images !== null && ctx.graphics?.images) {
		paintBackgroundImages(painter, element, style.images, fragments, ctx);
	}
	if (style.border !== null) {
		ctx.drawBox(
			Math.round(rect.left),
			Math.round(rect.top),
			Math.round(rect.width),
			Math.round(rect.height),
			style.border,
		);
	}
}

function paintBackgroundImages(
	painter: Painter,
	element: Element,
	images: BackgroundImage[],
	fragments: Rect[],
	ctx: CellPainter,
): void {
	const border = getCellBorderWidths(element);
	const model = getBoxModel(element);
	const boxes = {
		"border-box": {left: 0, top: 0, right: 0, bottom: 0},
		"padding-box": border,
		"content-box": {
			left: border.left + Math.round(model.paddingLeft),
			top: border.top + Math.round(model.paddingTop),
			right: border.right + Math.round(model.paddingRight),
			bottom: border.bottom + Math.round(model.paddingBottom),
		},
	};
	// The first is on top.
	for (let index = images.length - 1; index >= 0; index--) {
		const image = images[index];
		const bitmap = getBackgroundBitmap(painter.document, image.url);
		if (bitmap === null) {
			continue;
		}
		for (const fragment of fragments) {
			const left = Math.round(fragment.left);
			const top = Math.round(fragment.top);
			renderBackgroundImage(
				ctx,
				element,
				image,
				bitmap,
				{
					left,
					top,
					width: Math.round(fragment.left + fragment.width) - left,
					height: Math.round(fragment.top + fragment.height) - top,
				},
				boxes,
			);
		}
	}
}

// A child that shares its parent's thin border row painted over it. The
// parent strokes its top and bottom again over the cells the child left
// blank, so the line shows across the child's padding and not its text.
function strokeSharedBorders(
	painter: Painter,
	element: Element,
	style: PaintStyle,
	rect: Rect,
	ctx: CellPainter,
): void {
	const border = style.border;
	if (border === null || !style.visible || (!border.top && !border.bottom)) {
		return;
	}
	const x = Math.round(rect.left);
	const y = Math.round(rect.top);
	const right = x + Math.round(rect.width);
	const bottom = y + Math.round(rect.height) - 1;
	const covers = (child: Element, row: number): boolean => {
		const box = painter.layout.getRect(child);
		return box !== null &&
			Math.round(box.y) <= row &&
			row < Math.round(box.y + box.height);
	};
	const shared = {top: false, bottom: false};
	for (let child = element.firstElementChild;
		child;
		child = child.nextElementSibling) {
		shared.top ||=
			Boolean(border.top) && sharesBorderRow(child, "top") && covers(child, y);
		shared.bottom ||=
			Boolean(border.bottom) &&
			sharesBorderRow(child, "bottom") &&
			covers(child, bottom);
	}
	if (!shared.top && !shared.bottom) {
		return;
	}
	const cap = (adjacent: LineStyle | undefined, corner: "round" | undefined) =>
		adjacent ? corner : "square";
	for (const [side, row, start, end] of [
		[border.top, y, border.topLeft, border.topRight],
		[border.bottom, bottom, border.bottomLeft, border.bottomRight],
	] as const) {
		if (side) {
			ctx.drawLine(x, row, right, row, {
				...side,
				startCap: cap(border.left, start),
				endCap: cap(border.right, end),
				blankOnly: true,
			});
		}
	}
}

// A borderless outline is an overline and an underline on each of the
// box's fragments, so an inline broken across lines is marked along
// its own text on each line and not across the union of them.
function paintOutline(
	element: Element,
	style: PaintStyle,
	rect: Rect,
	ctx: CellPainter,
	fragments?: readonly Rect[],
): void {
	// A box paints only the rows it covers, which is what its extent
	// says, so one with no height has no row to ring.
	if (
		!style.visible || style.outlineColor === null || Math.round(rect.height) < 1
	) {
		return;
	}
	const color = style.outlineColor;
	const sides = resolveBorderSides(element);
	if (sides.top || sides.right || sides.bottom || sides.left) {
		const ring =
			(line: LineStyle["style"] | undefined): LineStyle | undefined =>
				line && {style: line, color};
		ctx.drawBox(
			Math.round(rect.left),
			Math.round(rect.top),
			Math.round(rect.width),
			Math.round(rect.height),
			{
				top: ring(sides.top),
				right: ring(sides.right),
				bottom: ring(sides.bottom),
				left: ring(sides.left),
				topLeft: sides.topLeft,
				topRight: sides.topRight,
				bottomRight: sides.bottomRight,
				bottomLeft: sides.bottomLeft,
			},
		);
	} else {
		for (const fragment of fragments ?? [rect]) {
			if (Math.round(fragment.height) < 1) {
				continue;
			}
			ctx.drawDecoration(
				Math.round(fragment.left),
				Math.round(fragment.top),
				Math.round(fragment.width),
				{overline: true, fg: color},
			);
			ctx.drawDecoration(
				Math.round(fragment.left),
				Math.round(fragment.top + fragment.height) - 1,
				Math.round(fragment.width),
				{underline: true, fg: color},
			);
		}
	}
}

function paintCaret(
	painter: Painter,
	element: Element,
	style: PaintStyle,
	ctx: CellPainter,
): void {
	if (
		!style.visible ||
		element !== getFocusedElement(painter.document) ||
		!hasSystemFocus(painter.document)
	) {
		return;
	}
	const record = getSelectionRecord(element);
	if (record === null) {
		renderEditingCaret(painter, element, ctx);
		return;
	}
	// A control with a value but no text to edit, a checkbox or a select,
	// shows focus as an outline instead. A selection shows as its
	// highlight, with no caret, as in a browser.
	if (!takesTextCursor(element) || record.start !== record.end) {
		return;
	}
	const focus = record.direction === "backward" ? record.start : record.end;
	const node = getTextControlValueText(element) ?? getGlyphText(element);
	let caret: {x: number; y: number} | null = null;
	if (node && node.data.length > 0) {
		const range = element.ownerDocument.createRange();
		range.setStart(node, Math.min(focus, node.data.length));
		range.collapse(true);
		const rects = painter.layout.getRangeRects(range);
		if (rects.length > 0) {
			caret = {x: Math.round(rects[0].x), y: Math.round(rects[0].y)};
		}
	}
	// An empty field's caret is where its line would start, so a centered
	// field's sits in the middle, as its text will. The last column holds
	// it at the end edge, since it can't stand past the box.
	if (caret === null) {
		const content = painter.layout.contentRect(element);
		if (content) {
			const width = Math.round(content.width);
			const offset = Math.min(
				getLineAlignOffset(element, width, 0),
				Math.max(0, width - 1),
			);
			caret = {x: Math.round(content.x) + offset, y: Math.round(content.y)};
		}
	}
	if (caret !== null) {
		setCaretAt(painter, element, ctx, caret.x, caret.y);
	}
}

// A caret in fixed space, as a fullscreen element is, moves with the
// boxes there, which are painted against the document scroll.
function setCaretAt(
	painter: Painter,
	element: Element,
	ctx: CellPainter,
	x: number,
	y: number,
): void {
	const lift = painter.layout.isInFixedSpace(element)
		? painter.framebuffer.scrollRow
		: 0;
	ctx.setCaret(x, y + lift, getCursorShape(element), getCursorColor(element));
}

// css-ui-4 §6.2: the shapes the terminal's cursor can take, as the
// blinking DECSCUSR style. caret-animation: manual holds it steady, the
// style after it. auto is a bar, as a browser draws it in text.
const CURSOR_SHAPES: Readonly<Record<string, number>> = {
	auto: 5,
	block: 1,
	underscore: 3,
	bar: 5,
};

function getCursorShape(element: Element): number {
	const shape = CURSOR_SHAPES[getComputedValue(element, "caret-shape")];
	if (shape === undefined) {
		return 0;
	}
	return getComputedValue(element, "caret-animation") === "manual"
		? shape + 1
		: shape;
}

// A color the terminal can take for its cursor, or null to leave its own:
// for a system color, which names the terminal's colors, and one it could
// not show. auto is the text's color, as in a browser, so a bar caret
// shows on a field the page made light under a dark terminal's cursor.
function getCursorColor(element: Element): number | null {
	let value = getComputedValue(element, "caret-color");
	if (value === "auto" || value.toLowerCase() === "currentcolor") {
		value = getComputedValue(element, "color");
	}
	const parsed = CSSValues.parseColor(value);
	return parsed === null || parsed.alpha === 0 ? null : parsed.color;
}

// A run's lines, from the box that broke them. The origin is the run's
// layout node's; an atomic inline heading a run styled from it has that
// node at its margin edge while its segment counts from its margin box.
function paintRun(
	painter: Painter,
	box: Box,
	origin: Origin,
	ctx: CellPainter,
): void {
	const lines = box.fragments;
	if (lines === null) {
		return;
	}
	const head = box.head;
	let x = origin.x;
	if (
		box.styledFrom === head &&
		isAtomicInline(getPaintStyle(painter, head as Element).display as Display)
	) {
		x -= getLineMargins(head as Element).marginLeft;
	}
	paintLines(
		painter,
		lines,
		box.members,
		box.container,
		box.container,
		{x, y: origin.y},
		ctx,
	);
}

function paintLines(
	painter: Painter,
	lines: Lines,
	members: readonly Node[],
	container: Element,
	alignContainer: Element,
	origin: Origin,
	ctx: CellPainter,
): void {
	const run = takeRun();
	try {
		resolveRun(painter, run, lines, container, alignContainer, origin);
		for (let index = 0; index < members.length; index++) {
			paintMember(painter, members[index], run, ctx);
		}
	} finally {
		releaseRun(run);
	}
}

function paintMember(
	painter: Painter,
	node: Node,
	run: PainterRun,
	ctx: CellPainter,
): void {
	if (getNodeType(node) === node.TEXT_NODE) {
		paintText(painter, node as Text, run, ctx);
		return;
	}
	if (getNodeType(node) !== node.ELEMENT_NODE) {
		return;
	}
	const element = node as Element;
	const leaf = run.leaves.get(element);
	if (leaf !== undefined) {
		paintAtomic(painter, element, leaf.leaf, leaf.rect, ctx);
		return;
	}
	if (hoistedToLayer(painter.layout, element)) {
		return;
	}
	paintInline(painter, element, run, ctx);
}

function paintInline(
	painter: Painter,
	element: Element,
	run: PainterRun,
	ctx: CellPainter,
): void {
	const style = getPaintStyle(painter, element);
	if (style.display === "none" || style.opacity === 0) {
		return;
	}
	const fragments = run.boxes.get(element) ?? [];
	const rect = fragments.length > 0 ? unionRect(fragments) : null;
	if (rect !== null) {
		paintBox(painter, element, getBorderless(style), fragments, rect, ctx);
		paintInlineBorder(style, fragments, ctx);
		paintCaret(painter, element, style, ctx);
	}
	const children = flowContent(element);
	for (let index = 0; index < children.length; index++) {
		paintMember(painter, children[index], run, ctx);
	}
	if (rect !== null) {
		paintOutline(element, style, rect, ctx, fragments);
	}
}

// An inline box paints its border on its own, beside the box.
const borderlessStyles = new WeakMap<PaintStyle, PaintStyle>();

function getBorderless(style: PaintStyle): PaintStyle {
	if (style.border === null) {
		return style;
	}
	let borderless = borderlessStyles.get(style);
	if (borderless === undefined) {
		borderless = {...style, border: null};
		borderlessStyles.set(style, borderless);
	}
	return borderless;
}

// An inline box is one row of text, with no rows above and below it for
// a top and a bottom border to take. Its sides close the first fragment
// on the left and the last on the right.
function paintInlineBorder(
	style: PaintStyle,
	fragments: Rect[],
	ctx: CellPainter,
): void {
	if (!style.visible || style.border === null) {
		return;
	}
	const first = fragments[0];
	const last = fragments[fragments.length - 1];
	if (style.border.left) {
		ctx.drawBox(
			Math.round(first.left),
			Math.round(first.top),
			1,
			Math.round(first.height),
			{left: style.border.left},
		);
	}
	if (style.border.right) {
		ctx.drawBox(
			Math.round(last.left + last.width) - 1,
			Math.round(last.top),
			1,
			Math.round(last.height),
			{right: style.border.right},
		);
	}
}

// An image's or a canvas's pixels, cells or alt text in its content box.
// Pixels that are partly transparent blend over the element's own
// background where it has one.
function paintReplaced(
	element: Element,
	style: PaintStyle,
	rect: Rect,
	ctx: CellPainter,
): void {
	if (!style.visible) {
		return;
	}
	renderReplaced(
		element,
		rect,
		ctx,
		style.cell,
		style.bg === undefined ? null : style.bg,
		getCanvasTextRuns(element),
	);
}

function paintAtomic(
	painter: Painter,
	element: Element,
	leaf: InlineBlockLeaf,
	rect: Rect,
	ctx: CellPainter,
): void {
	const style = getPaintStyle(painter, element);
	if (style.display === "none" || style.opacity === 0) {
		return;
	}
	paintBox(painter, element, style, [rect], rect, ctx);
	if (style.visible) {
		renderOutsideMarker(painter, element, style, rect, ctx);
	}
	paintCaret(painter, element, style, ctx);

	paintInside(painter, element, style, rect, ctx, leaf);
}

// Most nodes in a run are not moved by relative positioning, and share
// this.
const NO_SHIFT: Origin = Object.freeze({x: 0, y: 0});

interface LineTextSpan {
	node: Text | null;
	left: number;
	right: number;
	column: number;
	start: number;
	end: number;
	visualBase: "ltr" | "rtl" | null;
}

// The text a line spans, a record per node in the order the line meets
// them, reused for each line. A record lets go of its node once the line
// is resolved, so none holds a node past the run. A run resolves its lines
// one at a time and never inside another's.
const lineTextSpans: LineTextSpan[] = [];

// How far relative positioning moves a node in a run, from the boxes
// between it and the run's container.
function getShift(painter: Painter, container: Element, node: Node): Origin {
	let x = 0;
	let y = 0;
	for (
		let ancestor = getNodeType(node) === node.ELEMENT_NODE
			? (node as Element)
			: flatParentElement(node);
		ancestor !== null && ancestor !== container;
		ancestor = flatParentElement(ancestor)
	) {
		if (getPaintStyle(painter, ancestor).offset !== "") {
			const offset = getRelativeOffset(painter.layout, ancestor);
			x += offset.x;
			y += offset.y;
		}
	}
	return x === 0 && y === 0 ? NO_SHIFT : {x, y};
}

function resolveRun(
	painter: Painter,
	run: PainterRun,
	lines: Lines,
	container: Element,
	alignContainer: Element,
	origin: Origin,
): void {
	for (let line = 0; line < lines.count; line++) {
		const lineX = origin.x + getLineStart(alignContainer, lines, line);
		const lineY = origin.y + lines.getY(line);
		const textTop = lines.getTextTop(line);
		let spanCount = 0;
		const segmentEnd = lines.getEnd(line);
		for (let segment = lines.getStart(line); segment < segmentEnd; segment++) {
			const node = lines.getNode(segment);
			const x = lines.getX(segment);
			const width = lines.getWidth(segment);
			const block = lines.getInlineBlock(segment);
			const edge = lines.getEdge(segment);
			if (lines.getType(segment) === "text") {
				let span: LineTextSpan | undefined;
				for (let at = 0; at < spanCount; at++) {
					if (lineTextSpans[at].node === node) {
						span = lineTextSpans[at];
						break;
					}
				}
				const left = lineX + x;
				const right = left + width;
				if (span === undefined) {
					if (spanCount === lineTextSpans.length) {
						lineTextSpans.push({
							node: null,
							left: 0,
							right: 0,
							column: 0,
							start: 0,
							end: 0,
							visualBase: null,
						});
					}
					span = lineTextSpans[spanCount++];
					span.node = node as Text;
					span.left = left;
					span.right = right;
					span.column = x;
					span.start = lines.getDataStart(segment);
					span.end = lines.getDataEnd(segment);
					span.visualBase = lines.getVisualBase(line);
				} else {
					span.left = Math.min(span.left, left);
					span.right = Math.max(span.right, right);
					span.end = lines.getDataEnd(segment);
				}
			} else if (block !== null) {
				const shift = getShift(painter, container, node);
				const rect = takeRect(
					painter,
					lineX + x + shift.x,
					lineY + lines.getDY(segment) + shift.y,
					width,
					lines.getHeight(segment),
				);
				run.leaves.set(block.node, {rect, leaf: block});
				coverAncestors(painter, run, node, container, lineY, rect);
			} else if (edge !== null) {
				// The margin is outside the box it edges and inside the ones
				// around it.
				const shift = getShift(painter, container, node);
				const rect = EDGE_RECT;
				rect.left = lineX + x + shift.x;
				rect.top = lineY + textTop + shift.y;
				rect.width = width;
				rect.height = 1;
				coverAncestors(painter, run, node, container, lineY, rect);
				const margin = Math.max(0, edge.margin);
				const inside = INSIDE_EDGE_RECT;
				inside.left = edge.side === "start" ? rect.left + margin : rect.left;
				inside.top = rect.top;
				inside.width = Math.max(0, rect.width - margin);
				inside.height = rect.height;
				coverBox(painter, run, edge.node, lineY, inside);
			}
		}
		for (let at = 0; at < spanCount; at++) {
			const span = lineTextSpans[at];
			const textNode = span.node as Text;
			span.node = null;
			const shift = getShift(painter, container, textNode);
			const fragment = takeFragment(painter);
			const rect = fragment.rect;
			rect.left = span.left + shift.x;
			rect.top = lineY + textTop + shift.y;
			rect.width = span.right - span.left;
			rect.height = 1;
			fragment.column = span.column;
			fragment.startOffset = span.start;
			fragment.endOffset = span.end;
			fragment.visualBase = span.visualBase;
			let fragments = run.texts.get(textNode);
			if (fragments === undefined) {
				run.texts.set(textNode, (fragments = []));
			}
			fragments.push(fragment);
			coverAncestors(painter, run, textNode, container, lineY, rect);
		}
	}
}

function takeRect(
	painter: Painter,
	left: number,
	top: number,
	width: number,
	height: number,
): Rect {
	let rect = painter.rects[painter.rectsTaken];
	if (rect === undefined) {
		rect = {left, top, width, height};
		painter.rects.push(rect);
	} else {
		rect.left = left;
		rect.top = top;
		rect.width = width;
		rect.height = height;
	}
	painter.rectsTaken++;
	return rect;
}

function takeFragment(painter: Painter): TextFragment {
	let fragment = painter.fragments[painter.fragmentsTaken];
	if (fragment === undefined) {
		fragment = {
			rect: {left: 0, top: 0, width: 0, height: 0},
			column: 0,
			startOffset: 0,
			endOffset: 0,
			visualBase: null,
		};
		painter.fragments.push(fragment);
	}
	painter.fragmentsTaken++;
	return fragment;
}

function coverAncestors(
	painter: Painter,
	run: PainterRun,
	node: Node,
	container: Element,
	lineY: number,
	rect: Rect,
): void {
	for (
		let ancestor = flatParentElement(node);
		ancestor !== null && ancestor !== container;
		ancestor = flatParentElement(ancestor)
	) {
		coverBox(painter, run, ancestor, lineY, rect);
	}
}

// A run's lines are resolved top to bottom, so a box already on this line
// has its last rect there.
function coverBox(
	painter: Painter,
	run: PainterRun,
	element: Element,
	lineY: number,
	rect: Rect,
): void {
	const rects = run.boxes.get(element);
	if (rects === undefined) {
		run.boxes.set(element, [
			takeRect(painter, rect.left, rect.top, rect.width, rect.height),
		]);
		run.boxLines.set(element, lineY);
	} else if (run.boxLines.get(element) !== lineY) {
		rects.push(takeRect(painter, rect.left, rect.top, rect.width, rect.height));
		run.boxLines.set(element, lineY);
	} else {
		const known = rects[rects.length - 1];
		const left = Math.min(known.left, rect.left);
		const right = Math.max(known.left + known.width, rect.left + rect.width);
		known.left = left;
		known.width = right - left;
	}
}

function paintText(
	painter: Painter,
	textNode: Text,
	run: PainterRun,
	ctx: CellPainter,
): void {
	const fragments = run.texts.get(textNode);
	if (fragments === undefined || !textNode.data) {
		return;
	}
	painter.paintedText.set(textNode, fragments);
	// The flat-tree parent. Slotted text inherits through the slot, not
	// the host.
	const parentElement = flatParentElement(textNode);
	if (!parentElement) {
		return;
	}
	const style = getPaintStyle(painter, parentElement);
	if (!style.visible) {
		return;
	}
	const cell = getDecoratedCell(painter, parentElement);
	const {clusterWidths} = ctx.grid;
	let painted = false;
	for (let index = 0; index < fragments.length; index++) {
		const fragment = fragments[index];
		if (fragment.endOffset <= fragment.startOffset) {
			continue;
		}
		let text = renderTextFragment(
			textNode.data,
			style.whiteSpace,
			fragment.startOffset,
			fragment.endOffset,
			fragment.visualBase,
			{tabSize: style.tabSize, column: fragment.column, clusterWidths},
		);
		text = withoutHangingSpaces(text, fragment, clusterWidths);
		if (!text) {
			continue;
		}
		painted = true;
		const drawn = applyTextTransform(text, style.textTransform);
		// Transparent text keeps its lines.
		const lined =
			cell.invisible === true &&
			(cell.underline === true || cell.strikethrough === true);
		ctx.drawText(
			lined ? " ".repeat(clusterWidths.measure(drawn)) : drawn,
			Math.round(fragment.rect.left),
			Math.round(fragment.rect.top),
			lined ? {...cell, invisible: false} : cell,
		);
	}
	if (painted) {
		renderTextHighlights(painter, textNode, cell, style.textTransform, ctx);
	}
}

function renderOutsideMarker(
	painter: Painter,
	element: Element,
	style: PaintStyle,
	rect: Rect,
	ctx: CellPainter,
): void {
	if (style.display !== "list-item") {
		return;
	}

	const listStylePosition =
		getComputedValue(element, "list-style-position") || "outside";

	if (listStylePosition !== "outside") {
		return;
	}

	if (painter.renderedOutsideMarkers.has(element)) {
		return;
	}
	painter.renderedOutsideMarkers.add(element);

	const markerContent = getMarkerContent(painter.cascade, element);
	if (!markerContent) {
		return;
	}

	// Cells, not code units. "日本 " is 3 characters and 5 cells.
	const markerWidth = ctx.measureText(markerContent).width;

	const markerTextStyle = getMarkerTextStyle(painter, element);

	// Outside the content box, as css-lists-3 §3.3 places it. A marker
	// that would start before the first column is clipped away whole,
	// as a browser clips it at the viewport.
	const model = getBoxModel(element);
	const markerX =
		Math.round(rect.left + model.borderLeftWidth + model.paddingLeft) -
		markerWidth;
	if (markerX < 0) {
		return;
	}
	ctx.drawText(markerContent, markerX, Math.round(rect.top), markerTextStyle);
}

// A marker's text style, by the object its element's style keeps until it
// changes, while a ::marker rule exists. A marker no rule styles takes its
// item's. A marker takes no background, inverse, double underline or
// line-through.
const markerTextStyles = new WeakMap<object, CellStyle>();

function getMarkerTextStyle(painter: Painter, element: Element): CellStyle {
	if (!hasPseudoRules(painter.cascade, "::marker")) {
		return toMarkerStyle(getPaintStyle(painter, element).cell);
	}
	const key = painter.cascade.getStyleKey(element);
	const known = key === null ? undefined : markerTextStyles.get(key);
	if (known !== undefined) {
		return known;
	}
	const style = toMarkerStyle(readTextCell(element, "::marker"));
	if (key !== null) {
		markerTextStyles.set(key, style);
	}
	return style;
}

function toMarkerStyle({
	fg,
	bold,
	dim,
	italic,
	underline,
}: CellStyle): CellStyle {
	return {fg, bold, dim, italic, underline};
}

// A focused editing host parks the cursor at the document selection's
// focus, the way a focused text control parks it at its own, and shows
// none while the selection holds text.
function renderEditingCaret(
	painter: Painter,
	element: Element,
	ctx: CellPainter,
): void {
	const point = getEditingCaretPoint(painter.document);
	if (
		point === null ||
		!nodeContains(element, point.node) ||
		painter.document.getSelection()?.isCollapsed === false
	) {
		return;
	}
	const rect = painter.layout.getCaretRect(point.node, point.offset);
	if (rect !== null) {
		setCaretAt(painter, element, ctx, Math.round(rect.x), Math.round(rect.y));
		return;
	}
	const box = getNodeType(point.node) === point.node.ELEMENT_NODE
		? (point.node as Element)
		: (flatParentElement(point.node) ?? element);
	const content = painter.layout.contentRect(box);
	if (content) {
		setCaretAt(
			painter,
			element,
			ctx,
			Math.round(content.x),
			Math.round(content.y),
		);
	}
}

// Blits the math box into the content box, placed by text-align when the
// content box is wider (a block-level <math> is centered by the UA sheet).
function renderMath(
	painter: Painter,
	element: Element,
	rect: Rect,
	ctx: CellPainter,
): void {
	const box = getMathBox(painter.layout, element);
	const boxModel = getBoxModel(element);
	const contentWidth =
		Math.round(rect.width) -
		boxModel.borderLeftWidth -
		boxModel.borderRightWidth -
		boxModel.paddingLeft -
		boxModel.paddingRight;
	const left =
		Math.round(rect.left) +
		boxModel.borderLeftWidth +
		boxModel.paddingLeft +
		loadMathML().getMathAlignOffset(
			contentWidth - box.width,
			getComputedValue(element, "text-align"),
		);
	const top =
		Math.round(rect.top) + boxModel.borderTopWidth + boxModel.paddingTop;
	const selections = new Map<Text, MathSelection | null>();
	for (let row = 0; row < box.height; row++) {
		let x = left;
		for (const cell of box.cells[row]) {
			const style = getMathCellStyle(painter, cell, selections);
			if (!loadMathML().isBlankCell(cell) || style !== cell.style) {
				ctx.drawText(cell.text, x, top + row, style ?? undefined);
			}
			x += cell.width;
		}
	}
}

interface MathSelection {
	from: number;
	to: number;
	paint: HighlightPaint;
}

// A cell's style under the highlights and the selection over the text
// it renders, as a run of text gets in renderTextHighlights.
function getMathCellStyle(
	painter: Painter,
	cell: MathCell,
	selections: Map<Text, MathSelection | null>,
): CellStyle | null {
	const source = cell.source;
	if (source === undefined) {
		return cell.style;
	}
	const parent = flatParentElement(source.node);
	if (parent === null) {
		return cell.style;
	}
	let style = cell.style;
	const covers = (from: number, to: number): boolean =>
		from <= source.offset && source.offset < to;
	const runs = painter.highlightedText;
	for (
		let run = runs.heads.get(source.node) ?? -1;
		run !== -1;
		run = runs.next[run]
	) {
		if (covers(runs.from[run], runs.to[run])) {
			const paint = getHighlightStyle(painter, parent, runs.pseudos[run]);
			if (paint !== null) {
				style = foldHighlight(style ?? {}, paint);
			}
		}
	}
	let selection = selections.get(source.node);
	if (selection === undefined) {
		const selected = getPaintSelectionRange(painter, source.node);
		const paint = selected && readSelectionStyle(selected.selectionParent);
		selection = selected && paint ? {...selected, paint} : null;
		selections.set(source.node, selection);
	}
	if (selection !== null && covers(selection.from, selection.to)) {
		style = foldHighlight(style ?? {}, selection.paint);
	}
	return style;
}

function getGlyphText(element: Element): Text | null {
	const root = getShadowRoot(element);
	const glyph = root ? root.querySelector('[part="glyph"]') : null;
	return (glyph?.firstChild as Text | null) ?? null;
}

// A focused control's own selection when the node renders its value
// (the document selection cannot see inside a control), else the
// document's, narrowed to this node's offsets.
function getSelectedRange(window: Window): Range | null {
	const selection = window.getSelection();
	return !selection || selection.isCollapsed
		? null
		: getDocumentRange(selection);
}

function getPaintSelectionRange(
	painter: Painter,
	textNode: Text,
): {from: number; to: number; selectionParent: Element} | null {
	const textControl = getTextControlSelectionRange(painter.document, textNode);
	if (textControl) {
		const {range} = textControl;
		if (range.endOffset <= range.startOffset) {
			return null;
		}
		// ::selection resolves on the text control, not the shadow value span.
		return {
			from: range.startOffset,
			to: range.endOffset,
			selectionParent: textControl.textControl,
		};
	}

	const documentRange = painter.selectedRange;
	if (documentRange === null || !documentRange.intersectsNode(textNode)) {
		return null;
	}
	const selectionParent = flatParentElement(textNode);
	if (!selectionParent) {
		return null;
	}
	if (!painter.cascade.isSelectable(selectionParent)) {
		return null;
	}
	// ::selection resolves per parent.
	const from = documentRange.startContainer === textNode
		? documentRange.startOffset
		: 0;
	const to = documentRange.endContainer === textNode
		? documentRange.endOffset
		: textNode.data.length;
	if (to <= from) {
		return null;
	}
	return {from, to, selectionParent};
}

/**
 * What a `::highlight()` rule can change about a cell. A property it does
 * not declare is absent here, so the layer under it shows through.
 *
 * CSS keeps font-weight and font-style out of highlights because they
 * change the width of text. In cells they change nothing but the paint,
 * so a highlight may set them here.
 */
interface HighlightPaint {
	fg?: number;
	bg?: number;
	inverse?: boolean;
	bold?: boolean;
	dim?: boolean;
	italic?: boolean;
	underline?: boolean;
	strikethrough?: boolean;
}

// What one element's `::highlight()` rules declare, with its colors
// parsed. A property a rule declares and this leaves undefined clears the
// one it would inherit.
interface HighlightDeclaration {
	declared: boolean;
	color: boolean;
	fg: number | undefined;
	background: boolean;
	bg: number | undefined;
	inverse: boolean | undefined;
	weight: boolean;
	bold: boolean | undefined;
	dim: boolean | undefined;
	italic: boolean | undefined;
	decoration: boolean;
	underline: boolean | undefined;
	strikethrough: boolean | undefined;
}

const HIGHLIGHT_DECLARATION: PseudoStyleGroup<HighlightDeclaration> = {
	name: "highlight",
	read: readHighlightDeclaration,
};

function readHighlightDeclaration(
	cascade: Cascade,
	element: Element,
	pseudo: string,
): HighlightDeclaration {
	const declared = declaredPseudoProperties(cascade, element, pseudo);
	const result: HighlightDeclaration = {
		declared: declared !== null,
		color: false,
		fg: undefined,
		background: false,
		bg: undefined,
		inverse: undefined,
		weight: false,
		bold: undefined,
		dim: undefined,
		italic: undefined,
		decoration: false,
		underline: undefined,
		strikethrough: undefined,
	};
	if (declared === null) {
		return result;
	}
	if ("color" in declared) {
		const color = getComputedValue(element, "color", pseudo);
		result.color = true;
		result.fg = color && !CSSValues.isHighlightColor(color)
			? CSSValues.numberFromCSSColor(color)
			: undefined;
	}
	if ("background-color" in declared) {
		const background = getComputedValue(element, "background-color", pseudo);
		result.background = true;
		if (CSSValues.isHighlightColor(background)) {
			result.inverse = true;
		} else if (
			background &&
			!CSSValues.isTransparentColor(background) &&
			!CSSValues.isCanvasColor(background)
		) {
			result.bg = CSSValues.numberFromCSSColor(background);
		}
	}
	if ("font-weight" in declared) {
		const {bold, dim} = resolveFontWeight(
			getComputedValue(element, "font-weight", pseudo),
		);
		result.weight = true;
		result.bold = bold;
		result.dim = dim;
	}
	if ("font-style" in declared) {
		result.italic =
			getComputedValue(element, "font-style", pseudo) === "italic";
	}
	if ("text-decoration-line" in declared) {
		const decoration = CSSValues.parseTextDecorationLine(
			getComputedValue(element, "text-decoration-line", pseudo),
		);
		result.decoration = true;
		result.underline = decoration.underline || undefined;
		result.strikethrough = decoration.lineThrough || undefined;
	}
	return result;
}

/**
 * What `::highlight(name)` paints on this element, each property taken
 * from the nearest flat-tree ancestor whose rules declare it. Null when
 * none of them do, since an unstyled name paints nothing.
 */
function readHighlightStyle(
	painter: Painter,
	element: Element,
	pseudo: string,
): HighlightPaint | null {
	const own = getPseudoStyleGroup(
		painter.cascade,
		element,
		pseudo,
		HIGHLIGHT_DECLARATION,
	);
	const parent = flatParentElement(element);
	const inherited = parent === null
		? null
		: getHighlightStyle(painter, parent, pseudo);
	if (!own.declared) {
		return inherited;
	}
	const paint: HighlightPaint = {...inherited};
	if (own.color) {
		paint.fg = own.fg;
	}
	if (own.background) {
		paint.bg = own.bg;
		paint.inverse = own.inverse;
	}
	if (own.weight) {
		paint.bold = own.bold;
		paint.dim = own.dim;
	}
	if (own.italic !== undefined) {
		paint.italic = own.italic;
	}
	if (own.decoration) {
		paint.underline = own.underline;
		paint.strikethrough = own.strikethrough;
	}
	return paint;
}

// Everything comes from ::selection rules. The UA sheet's Highlight
// pair is what makes an unstyled selection inverse at all, and an
// author color of either half means the terminal's inverse is not what
// the author asked for.
function readSelectionStyle(element: Element): HighlightPaint | null {
	const fg = getComputedValue(element, "color", "::selection");
	const bg = getComputedValue(element, "background-color", "::selection");
	const decoration = CSSValues.parseTextDecorationLine(
		getComputedValue(element, "text-decoration-line", "::selection"),
	);
	const paint: HighlightPaint = {};
	if (decoration.underline) {
		paint.underline = true;
	}
	if (decoration.lineThrough) {
		paint.strikethrough = true;
	}
	if (!fg && !bg) {
		return paint.underline || paint.strikethrough ? paint : null;
	}
	const fgAuthored = Boolean(fg) && !CSSValues.isHighlightColor(fg);
	const bgAuthored = Boolean(bg) && !CSSValues.isHighlightColor(bg);
	if (!fgAuthored && !bgAuthored) {
		paint.inverse = true;
		return paint;
	}
	if (fgAuthored) {
		paint.fg = CSSValues.numberFromCSSColor(fg);
	}
	if (bgAuthored) {
		paint.bg = CSSValues.numberFromCSSColor(bg);
	}
	return paint;
}

// Per element and highlight pseudo-element, for the frame. A highlight
// over many text nodes resolves its style on the few elements they share.
function getHighlightStyle(
	painter: Painter,
	element: Element,
	pseudo: string,
): HighlightPaint | null {
	let byName = painter.highlightStyles.get(element);
	if (byName === undefined) {
		byName = new Map<string, HighlightPaint | null>();
		painter.highlightStyles.set(element, byName);
	}
	let paint = byName.get(pseudo);
	if (paint === undefined) {
		paint = readHighlightStyle(painter, element, pseudo);
		byName.set(pseudo, paint);
	}
	return paint;
}

/**
 * One highlight layer over the style under it. A background of the
 * layer's own is the whole background, so it turns off the inverse under
 * it, which would otherwise swap the colors this layer named.
 */
function foldHighlight(base: CellStyle, paint: HighlightPaint): CellStyle {
	return {
		...base,
		fg: paint.fg ?? base.fg,
		bg: paint.bg ?? base.bg,
		inverse: paint.inverse ?? (paint.bg === undefined ? base.inverse : false),
		bold: paint.bold ?? base.bold,
		dim: paint.dim ?? base.dim,
		italic: paint.italic ?? base.italic,
		underline: paint.underline || base.underline,
		strikethrough: paint.strikethrough || base.strikethrough,
		invisible: base.invisible && paint.fg === undefined,
	};
}

interface HighlightLayer {
	from: number;
	to: number;
	paint: HighlightPaint;
}

// The offsets where the covering layers change, so each run of cells
// every layer agrees on is drawn once rather than once per layer.
function getHighlightSegments(
	layers: HighlightLayer[],
): Array<[number, number]> {
	const edges: number[] = [];
	for (const layer of layers) {
		edges.push(layer.from, layer.to);
	}
	edges.sort((a, b) => a - b);
	let unique = 0;
	for (let i = 0; i < edges.length; i++) {
		if (i === 0 || edges[i] !== edges[unique - 1]) {
			edges[unique++] = edges[i];
		}
	}
	edges.length = unique;
	const segments: Array<[number, number]> = [];
	for (let i = 0; i + 1 < edges.length; i++) {
		const covered = layers.some(
			(layer) => layer.from <= edges[i] && layer.to >= edges[i + 1],
		);
		if (covered) {
			segments.push([edges[i], edges[i + 1]]);
		}
	}
	return segments;
}

// Every text node a registered highlight covers, in the order the
// painter folds the styles in. Built once a frame: a text node with no
// entry here has no highlight over it.
// A run holds its highlight's pseudo-element, `::highlight(name)`, written
// once for each highlight the frame visits.
function collectHighlightedText(painter: Painter): void {
	const runs = painter.highlightedText;
	const previous = clearHighlightRuns(runs);
	let lastName: string | null = null;
	let pseudo = "";
	forEachHighlightedText(painter.document, (name, textNode, from, to) => {
		if (name !== lastName) {
			lastName = name;
			pseudo = `::highlight(${name})`;
		}
		addHighlightRun(runs, textNode as Text, pseudo, from, to);
	});
	sweepHighlightRuns(runs, previous);
}

function getHighlightLayer(
	from: number,
	to: number,
	paint: HighlightPaint,
	prepared: PreparedFragment[],
): HighlightLayer {
	const layer = {from, to, paint};
	snapToClusters(prepared, layer);
	return layer;
}

// Past this many layers on one text node, the scan in
// renderTextHighlights costs more than sorting the edges.
const SWEPT_HIGHLIGHT_LAYERS = 32;

// Redraws the highlighted runs over the base pass, one draw per run of
// cells the same layers cover, the selection included.
function renderTextHighlights(
	painter: Painter,
	textNode: Text,
	textStyle: CellStyle,
	textTransform: string,
	ctx: CellPainter,
): void {
	const runs = painter.highlightedText;
	const head = runs.heads.get(textNode);
	const selected = getPaintSelectionRange(painter, textNode);
	if (head === undefined && selected === null) {
		return;
	}
	const layers: HighlightLayer[] = [];
	const parent = flatParentElement(textNode);
	let prepared: PreparedFragment[] | null = null;
	if (parent !== null && head !== undefined) {
		for (let run = head; run !== -1; run = runs.next[run]) {
			const paint = getHighlightStyle(painter, parent, runs.pseudos[run]);
			if (paint !== null) {
				prepared ??= prepareTextFragments(painter.layout, textNode);
				layers.push(
					getHighlightLayer(runs.from[run], runs.to[run], paint, prepared),
				);
			}
		}
	}
	if (selected !== null) {
		const paint = readSelectionStyle(selected.selectionParent);
		if (paint !== null) {
			prepared ??= prepareTextFragments(painter.layout, textNode);
			layers.push(
				getHighlightLayer(selected.from, selected.to, paint, prepared),
			);
		}
	}
	if (layers.length === 0) {
		return;
	}
	if (layers.length > SWEPT_HIGHLIGHT_LAYERS) {
		const segments = getHighlightSegments(layers);
		for (let i = 0; i < segments.length; i++) {
			const [from, to] = segments[i];
			drawHighlightSegment(
				layers,
				from,
				to,
				textStyle,
				textTransform,
				prepared!,
				ctx,
			);
		}
		return;
	}
	// Few layers: the next edge past each one is found by a scan of the
	// layers, which builds and sorts no list of edges.
	let from = layers[0].from;
	for (let i = 1; i < layers.length; i++) {
		from = Math.min(from, layers[i].from);
	}
	for (;;) {
		let to = Infinity;
		for (let i = 0; i < layers.length; i++) {
			const layer = layers[i];
			if (layer.from > from && layer.from < to) {
				to = layer.from;
			}
			if (layer.to > from && layer.to < to) {
				to = layer.to;
			}
		}
		if (to === Infinity) {
			return;
		}
		drawHighlightSegment(
			layers,
			from,
			to,
			textStyle,
			textTransform,
			prepared!,
			ctx,
		);
		from = to;
	}
}

function drawHighlightSegment(
	layers: HighlightLayer[],
	from: number,
	to: number,
	textStyle: CellStyle,
	textTransform: string,
	prepared: PreparedFragment[],
	ctx: CellPainter,
): void {
	let style = textStyle;
	for (let i = 0; i < layers.length; i++) {
		const layer = layers[i];
		if (layer.from <= from && layer.to >= to) {
			style = foldHighlight(style, layer.paint);
		}
	}
	if (style === textStyle) {
		return;
	}
	// Transparent text under a highlight with no color of its own shows
	// the highlight's fill in its cells and no glyphs.
	const blank =
		style.invisible === true && (style.bg != null || style.inverse === true);
	const shown = blank ? {...style, invisible: false} : style;
	const {clusterWidths} = ctx.grid;
	forEachSelectionSpan(clusterWidths, from, to, prepared, (text, x, y) => {
		const drawn = applyTextTransform(text, textTransform);
		ctx.drawText(
			blank ? " ".repeat(clusterWidths.measure(drawn)) : drawn,
			x,
			y,
			shown,
		);
	});
}
