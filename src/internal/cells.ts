/**
 * The screen's cells and drawing into them: a grid of glyphs, colors and
 * attributes, and the painter that draws text, boxes and lines on it.
 */
import {
	blendColor,
	getColorAlpha,
	toCellColor,
	TRANSPARENCY_UNIT,
} from "./cssvalues.ts";
import {
	decodePlaceholder,
	encodePlaceholder,
	isPlaceholderChar,
	type KittyImages,
} from "./kitty.ts";
import {
	type ClusterWidths,
	getGraphemes,
	isUnwritable,
	PRINTABLE_ASCII,
	TABLE_WIDTHS,
} from "./text.ts";

export interface CellStyle {
	fg?: number | null;
	bg?: number | null;
	bold?: boolean;
	italic?: boolean;
	underline?: boolean;

	underlineStyle?: "solid" | "double";
	strikethrough?: boolean;
	inverse?: boolean;
	dim?: boolean;
	blink?: boolean;
	overline?: boolean;
	// Text in a fully transparent color keeps its cells and draws nothing
	// in them, so what is under it shows.
	invisible?: boolean;
	// Whether the element's color-scheme is dark, where the terminal's own
	// color is a light one on any background.
	darkScheme?: boolean;
}

// The channels and COLOR_SET, which tells black from no color.
const COLOR_MASK = 0x1ffffff;
const BLACK = toCellColor(0);

const ATTR_FLAGS = {
	Bold: 1 << 0,
	Italic: 1 << 1,
	Underline: 1 << 2,
	// SGR 4:2. Emission sends plain 4 first so a terminal that ignores 4:2
	// keeps a single underline. tmux collapses the pair and Apple Terminal
	// drops the result, so the UA sheet never uses it. Authors may.
	DoubleUnderline: 1 << 3,
	Strikethrough: 1 << 4,
	Overline: 1 << 5,
	Inverse: 1 << 6,
	Blink: 1 << 7,
	Dim: 1 << 8,
} as const;

const FG_GROUP =
	ATTR_FLAGS.Bold |
	ATTR_FLAGS.Italic |
	ATTR_FLAGS.Underline |
	ATTR_FLAGS.DoubleUnderline |
	ATTR_FLAGS.Strikethrough |
	ATTR_FLAGS.Overline;
const BG_GROUP = ATTR_FLAGS.Inverse | ATTR_FLAGS.Blink | ATTR_FLAGS.Dim;

export const ATTR = {
	...ATTR_FLAGS,
	FGGroup: FG_GROUP,
	BGGroup: BG_GROUP,
	StyleMask: FG_GROUP | BG_GROUP,
	WidthShift: 9,
	WidthMask: 0x1f << 9,
	WidthWide: 0x1f,
} as const;

function packAttrs(style: CellStyle | undefined): number {
	if (!style) {
		return 0;
	}
	let attrs = 0;
	if (style.bold) {
		attrs |= ATTR.Bold;
	}
	if (style.italic) {
		attrs |= ATTR.Italic;
	}
	if (style.underline) {
		attrs |= ATTR.Underline;
		if (style.underlineStyle === "double") {
			attrs |= ATTR.DoubleUnderline;
		}
	}
	if (style.strikethrough) {
		attrs |= ATTR.Strikethrough;
	}
	if (style.overline) {
		attrs |= ATTR.Overline;
	}
	if (style.inverse) {
		attrs |= ATTR.Inverse;
	}
	if (style.blink) {
		attrs |= ATTR.Blink;
	}
	if (style.dim) {
		attrs |= ATTR.Dim;
	}
	return attrs;
}

// At or above this a char-plane value indexes internedGraphemes. Below
// it the value is the code point. Zero is the empty cell.
const CHAR_INTERNED = 0x8000_0000;

// Clusters of more than one code point, referenced by index so a cell
// stays one uint32. Append-only: an id refers to the same cluster for
// the life of the process, so a value copied between grids stays valid.
const internedGraphemes: string[] = [""];
const internedIds = new Map<string, number>();

function internGrapheme(grapheme: string): number {
	let id = internedIds.get(grapheme);
	if (id === undefined) {
		id = internedGraphemes.length;
		internedGraphemes.push(grapheme);
		internedIds.set(grapheme, id);
	}
	return id;
}

function decodeGrapheme(char: number): string {
	return char >= CHAR_INTERNED
		? internedGraphemes[char - CHAR_INTERNED]
		: isPlaceholderChar(char)
			? decodePlaceholder(char)
			: String.fromCodePoint(char);
}

// A cluster terminals draw at different widths: an emoji with a variation
// selector, a skin tone, a ZWJ sequence or a flag. Under a multiplexer the
// width the engine measures is the multiplexer's, and the terminal outside
// it may draw the cluster wider or narrower.
const disputedIds = new Map<number, boolean>();

const BORDER_EDGE_STYLE = {
	// Style values (bits 3-0)
	None: 0b0000,
	Dotted: 0b0001,
	Dashed: 0b0010,
	Solid: 0b0011,
	Groove: 0b0100,
	Ridge: 0b0101,
	Inset: 0b0110,
	Outset: 0b0111,
	Double: 0b1000,
	Hidden: 0b1111,

	// Flags (bit 4+)
	// Set on the edges that meet in a corner cell whose radius rounds it,
	// and on nothing else. The runs between corners are the same line either
	// way.
	Rounded: 0b00010000,
} as const;

const BORDER_MASK = {
	Top: 0x000000ff,
	Right: 0x0000ff00,
	Bottom: 0x00ff0000,
	Left: 0xff000000,
	Edge: 0xff,
	Style: 0b00001111,
} as const;

const BORDER_SHIFT = {Top: 0, Right: 8, Bottom: 16, Left: 24} as const;

const BORDER_EDGE_MASKS = [
	BORDER_MASK.Top,
	BORDER_MASK.Right,
	BORDER_MASK.Bottom,
	BORDER_MASK.Left,
];

function getBorderEdge(border: number, mask: number): number {
	const shift = Math.log2(mask & -mask);
	return (border & mask) >> shift;
}

function setBorderEdge(
	border: number,
	mask: number,
	edgeValue: number,
): number {
	const shift = Math.log2(mask & -mask);
	return (border & ~mask) | ((edgeValue << shift) & mask);
}

function getEdgeStyle(edgeValue: number): number {
	return edgeValue & BORDER_MASK.Style;
}

function getEdgePresence(edgeValue: number): boolean {
	const style = edgeValue & BORDER_MASK.Style;
	return style !== BORDER_EDGE_STYLE.None && style !== BORDER_EDGE_STYLE.Hidden;
}

function getEdgeRounded(edgeValue: number): boolean {
	return (edgeValue & BORDER_EDGE_STYLE.Rounded) !== 0;
}

export const LINE_STYLES = [
	"solid",
	"double",
	"dashed",
	"dotted",
	"groove",
	"ridge",
	"inset",
	"outset",
	"hidden",
] as const;

/**
 * A border line: the CSS keyword and its color, or the terminal's
 * default foreground when absent. A cap says how an end finishes. By
 * default it stops at the end cell's center, so another line's
 * half-stroke joins with it into a corner or a tee. "square" projects
 * through the cell for a free end. "round" curves the glyph where two
 * capped ends meet.
 */
export interface LineStyle {
	style: (typeof LINE_STYLES)[number];
	color?: number | null;
	startCap?: "round" | "square";
	endCap?: "round" | "square";
	// What becomes of text already in its cells, which it otherwise replaces:
	// "keep" leaves it as it is, and "mark" colors the cells behind it.
	overText?: "keep" | "mark";
	// As in CellStyle.
	darkScheme?: boolean;
}

const LINE_BITS: Record<LineStyle["style"], number> = {
	solid: BORDER_EDGE_STYLE.Solid,
	double: BORDER_EDGE_STYLE.Double,
	dashed: BORDER_EDGE_STYLE.Dashed,
	dotted: BORDER_EDGE_STYLE.Dotted,
	groove: BORDER_EDGE_STYLE.Groove,
	ridge: BORDER_EDGE_STYLE.Ridge,
	inset: BORDER_EDGE_STYLE.Inset,
	outset: BORDER_EDGE_STYLE.Outset,
	hidden: BORDER_EDGE_STYLE.Hidden,
};

const BOX_DRAWING: Record<
	string,
	{
		horizontal: string;
		vertical: string;
		topLeft: string;
		topRight: string;
		bottomLeft: string;
		bottomRight: string;
		topTee: string;
		bottomTee: string;
		leftTee: string;
		rightTee: string;
		cross: string;
	}
> = {
	dashed: {
		horizontal: "╌",
		vertical: "┆",
		topLeft: "┌",
		topRight: "┐",
		bottomLeft: "└",
		bottomRight: "┘",
		topTee: "┬",
		bottomTee: "┴",
		leftTee: "┤",
		rightTee: "├",
		cross: "┼",
	},
	dotted: {
		horizontal: "┄",
		vertical: "┊",
		topLeft: "┌",
		topRight: "┐",
		bottomLeft: "└",
		bottomRight: "┘",
		topTee: "┬",
		bottomTee: "┴",
		leftTee: "┤",
		rightTee: "├",
		cross: "┼",
	},
	double: {
		horizontal: "═",
		vertical: "║",
		topLeft: "╔",
		topRight: "╗",
		bottomLeft: "╚",
		bottomRight: "╝",
		topTee: "╦",
		bottomTee: "╩",
		leftTee: "╣",
		rightTee: "╠",
		cross: "╬",
	},
	heavy: {
		horizontal: "━",
		vertical: "┃",
		topLeft: "┏",
		topRight: "┓",
		bottomLeft: "┗",
		bottomRight: "┛",
		topTee: "┳",
		bottomTee: "┻",
		leftTee: "┫",
		rightTee: "┣",
		cross: "╋",
	},
	light: {
		horizontal: "─",
		vertical: "│",
		topLeft: "┌",
		topRight: "┐",
		bottomLeft: "└",
		bottomRight: "┘",
		topTee: "┬",
		bottomTee: "┴",
		leftTee: "┤",
		rightTee: "├",
		cross: "┼",
	},
};

// Only the light stroke has rounded glyphs. Double and heavy corners
// stay square because no character bends them.
const ROUNDED_CORNERS: Readonly<Record<string, string>> = {
	"┌": "╭",
	"┐": "╮",
	"└": "╰",
	"┘": "╯",
};

function getBorderChar(borderEncoding: number): string {
	const topEdge = getBorderEdge(borderEncoding, BORDER_MASK.Top);
	const rightEdge = getBorderEdge(borderEncoding, BORDER_MASK.Right);
	const bottomEdge = getBorderEdge(borderEncoding, BORDER_MASK.Bottom);
	const leftEdge = getBorderEdge(borderEncoding, BORDER_MASK.Left);

	const hasTop = getEdgePresence(topEdge);
	const hasRight = getEdgePresence(rightEdge);
	const hasBottom = getEdgePresence(bottomEdge);
	const hasLeft = getEdgePresence(leftEdge);

	if (!hasTop && !hasRight && !hasBottom && !hasLeft) {
		return " ";
	}

	let dominantStyle = -Infinity;
	if (hasTop) {
		dominantStyle = Math.max(dominantStyle, getEdgeStyle(topEdge));
	}
	if (hasRight) {
		dominantStyle = Math.max(dominantStyle, getEdgeStyle(rightEdge));
	}
	if (hasBottom) {
		dominantStyle = Math.max(dominantStyle, getEdgeStyle(bottomEdge));
	}
	if (hasLeft) {
		dominantStyle = Math.max(dominantStyle, getEdgeStyle(leftEdge));
	}
	const hasRounded =
		(hasTop && getEdgeRounded(topEdge)) ||
		(hasRight && getEdgeRounded(rightEdge)) ||
		(hasBottom && getEdgeRounded(bottomEdge)) ||
		(hasLeft && getEdgeRounded(leftEdge));

	// Solid is the light stroke, and so are ridge, inset and outset. A
	// terminal draws one weight of line, so the three shaded keywords use
	// the glyphs their unshaded relative uses.
	let charSet = BOX_DRAWING.light;
	switch (dominantStyle) {
		case BORDER_EDGE_STYLE.Double:
			charSet = BOX_DRAWING.double;
			break;
		case BORDER_EDGE_STYLE.Dashed:
			charSet = BOX_DRAWING.dashed;
			break;
		case BORDER_EDGE_STYLE.Dotted:
			charSet = BOX_DRAWING.dotted;
			break;
		case BORDER_EDGE_STYLE.Groove:
			charSet = BOX_DRAWING.heavy;
			break;
	}

	const count =
		(hasTop ? 1 : 0) +
		(hasRight ? 1 : 0) +
		(hasBottom ? 1 : 0) +
		(hasLeft ? 1 : 0);

	if (count === 4) {
		return charSet.cross; // ┼
	}

	if (count === 3) {
		if (!hasTop) {
			return charSet.topTee; // ┬
		}
		if (!hasBottom) {
			return charSet.bottomTee; // ┴
		}
		if (!hasLeft) {
			return charSet.rightTee; // ├
		}
		return charSet.leftTee; // ┤
	}

	// A corner takes its rounded form where one exists. The character set
	// is still the border style's (a rounded dashed box keeps its dashes
	// and bends only the four cells where the strokes turn), and a style
	// whose corner has no rounded glyph stays square. See ROUNDED_CORNERS.
	const corner = hasRight && hasBottom
		? charSet.topLeft // ┌
		: hasLeft && hasBottom
				? charSet.topRight // ┐
				: hasRight && hasTop
					? charSet.bottomLeft // └
					: hasLeft && hasTop
						? charSet.bottomRight // ┘
						: null;
	if (corner !== null) {
		return hasRounded ? (ROUNDED_CORNERS[corner] ?? corner) : corner;
	}

	return hasLeft || hasRight
		? charSet.horizontal // ─
		: charSet.vertical; // │
}

// Which neighbour to look at for each edge of a cell, rows and columns
// away, and which of that neighbour's edges would run into this one.
const REACHES: ReadonlyArray<{
	mask: number;
	rows: number;
	cols: number;
	from: number;
}> = [
	{mask: BORDER_MASK.Top, rows: -1, cols: 0, from: BORDER_MASK.Bottom},
	{mask: BORDER_MASK.Bottom, rows: 1, cols: 0, from: BORDER_MASK.Top},
	{mask: BORDER_MASK.Left, rows: 0, cols: -1, from: BORDER_MASK.Right},
	{mask: BORDER_MASK.Right, rows: 0, cols: 1, from: BORDER_MASK.Left},
];

/**
 * Parallel typed-array planes indexed by `row * cols + col`. A color of
 * 0 is the terminal's default, not black. It is the sentinel the diff
 * writes as 39/49. A char of 0 is an empty cell, including the column a
 * two-column glyph covers. The glyph's width text control steps the emitter
 * over it.
 */
export class CellGrid {
	readonly rows: number;
	readonly cols: number;
	readonly cluster: Uint32Array;
	readonly fg: Uint32Array;
	readonly bg: Uint32Array;
	readonly attrs: Uint16Array;
	readonly border: Uint32Array;
	// What the cells' text is measured by.
	readonly clusterWidths: ClusterWidths;

	constructor(rows: number, cols: number, clusterWidths = TABLE_WIDTHS) {
		this.clusterWidths = clusterWidths;
		this.rows = rows;
		this.cols = cols;
		const size = rows * cols;
		this.cluster = new Uint32Array(size);
		this.fg = new Uint32Array(size);
		this.bg = new Uint32Array(size);
		this.attrs = new Uint16Array(size);
		this.border = new Uint32Array(size);
	}

	setCell(
		index: number,
		grapheme: string,
		style?: CellStyle,
		background?: number,
		width = getGraphemeColumns(grapheme, this.clusterWidths),
	): void {
		this.cluster[index] = encodeGrapheme(grapheme);
		this.fg[index] = (style?.fg ?? 0) & COLOR_MASK;
		this.bg[index] = background !== undefined
			? background
			: (style?.bg ?? 0) & COLOR_MASK;
		this.attrs[index] =
			packAttrs(style) |
			((width < ATTR.WidthWide ? width : ATTR.WidthWide) << ATTR.WidthShift);
		this.border[index] = 0;
		if (width > 1) {
			this.settleWide(index, width);
		}
	}

	/** The kitty image placeholder for the cell at `row`, `col` of its image. */
	setPlaceholder(
		index: number,
		row: number,
		col: number,
		style: CellStyle,
	): void {
		this.cluster[index] = encodePlaceholder(row, col);
		this.fg[index] = (style.fg ?? 0) & COLOR_MASK;
		this.bg[index] = (style.bg ?? 0) & COLOR_MASK;
		this.attrs[index] = packAttrs(style) | (1 << ATTR.WidthShift);
		this.border[index] = 0;
	}

	setBorderCell(index: number, border: number, style?: CellStyle): void {
		// A border strokes. It does not fill. The cell keeps the background the
		// fills beneath it painted, unless the caller specifies one.
		const bg = style?.bg != null ? style.bg & COLOR_MASK : this.bg[index];
		this.cluster[index] = 0x20;
		this.fg[index] = (style?.fg ?? 0) & COLOR_MASK;
		this.bg[index] = bg;
		this.attrs[index] =
			(packAttrs(style) & ~ATTR.DoubleUnderline) | (1 << ATTR.WidthShift);
		this.border[index] = border;
	}

	clear(): void {
		this.cluster.fill(0);
		this.fg.fill(0);
		this.bg.fill(0);
		this.attrs.fill(0);
		this.border.fill(0);
	}

	clearRange(start: number, end: number): void {
		if (end <= start) {
			return;
		}
		this.cluster.fill(0, start, end);
		this.fg.fill(0, start, end);
		this.bg.fill(0, start, end);
		this.attrs.fill(0, start, end);
		this.border.fill(0, start, end);
	}

	moveRange(dest: number, srcStart: number, srcEnd: number): void {
		this.cluster.copyWithin(dest, srcStart, srcEnd);
		this.fg.copyWithin(dest, srcStart, srcEnd);
		this.bg.copyWithin(dest, srcStart, srcEnd);
		this.attrs.copyWithin(dest, srcStart, srcEnd);
		this.border.copyWithin(dest, srcStart, srcEnd);
	}

	copyFrom(
		source: CellGrid,
		{to, start, end}: {to: number; start: number; end: number},
	): void {
		this.cluster.set(source.cluster.subarray(start, end), to);
		this.fg.set(source.fg.subarray(start, end), to);
		this.bg.set(source.bg.subarray(start, end), to);
		this.attrs.set(source.attrs.subarray(start, end), to);
		this.border.set(source.border.subarray(start, end), to);
	}

	clone(): CellGrid {
		const copy = new CellGrid(this.rows, this.cols, this.clusterWidths);
		copy.copyFrom(this, {to: 0, start: 0, end: this.rows * this.cols});
		return copy;
	}

	getBottomRows(rows: number): CellGrid {
		const kept = new CellGrid(rows, this.cols, this.clusterWidths);
		kept.copyFrom(this, {
			to: 0,
			start: (this.rows - rows) * this.cols,
			end: this.rows * this.cols,
		});
		return kept;
	}

	/**
	 * Settles each wide glyph something was painted into after it, in the given
	 * rows. A character or border there blanks the glyph, as half of one cannot
	 * be drawn. A fill does not, and is dropped from the glyph's cells.
	 */
	settleGlyphs(ranges: Array<[number, number]> = [[0, this.rows]]): void {
		const {cols, cluster, attrs, border} = this;
		for (let at = 0; at < ranges.length; at++) {
			const end = ranges[at][1] * cols;
			for (let index = ranges[at][0] * cols; index < end; index++) {
				if (cluster[index] <= 0x7e || border[index] !== 0) {
					continue;
				}
				const width = this.getWidth(index);
				const last = Math.min(index + width, index - (index % cols) + cols);
				for (let covered = index + 1; covered < last; covered++) {
					if (cluster[covered] > 0x20 || border[covered] !== 0) {
						cluster[index] = 0x20;
						attrs[index] =
							(attrs[index] & ~ATTR.WidthMask) | (1 << ATTR.WidthShift);
						break;
					}
				}
				if (cluster[index] !== 0x20) {
					this.settleWide(index, width);
				}
			}
		}
	}

	/**
	 * A grid's lines joined where they touch and drawn as their glyphs, so
	 * the grid copies into another without joining what is there.
	 */
	settleBorders(layers: Uint32Array | null = null): void {
		this.joinBorders(undefined, null, null, layers);
		const {border, cluster} = this;
		for (let index = 0; index < border.length; index++) {
			if (border[index] > 0) {
				cluster[index] = encodeGrapheme(getBorderChar(border[index]));
				border[index] = 0;
			}
		}
	}

	/**
	 * Joins the borders that touch, and returns them as painted, before
	 * joining, which a frame painted over this one starts from. They are
	 * written into `spare` when it fits. Given the rows a frame repainted and
	 * the borders the last frame joined, only those rows and their neighbours
	 * join again.
	 */
	joinBorders(
		ranges: Array<[number, number]> = [[0, this.rows]],
		joinedBefore: Uint32Array | null = null,
		spare: Uint32Array | null = null,
		layers: Uint32Array | null = null,
	): Uint32Array {
		const {cols, border} = this;
		let painted: Uint32Array;
		if (spare !== null && spare.length === border.length) {
			spare.set(border);
			painted = spare;
		} else {
			painted = border.slice();
		}
		if (joinedBefore !== null) {
			border.set(joinedBefore);
			for (let index = 0; index < ranges.length; index++) {
				const from = ranges[index][0] * cols;
				border.set(painted.subarray(from, ranges[index][1] * cols), from);
			}
		}
		for (let index = 0; index < ranges.length; index++) {
			for (let row = ranges[index][0]; row < ranges[index][1]; row++) {
				this.joinRow(painted, row, layers);
			}
		}
		return painted;
	}

	setBlank(index: number): void {
		this.cluster[index] = 0x20;
		this.fg[index] = 0;
		this.bg[index] = 0;
		this.attrs[index] = 1 << ATTR.WidthShift;
		this.border[index] = 0;
	}

	copyCell(index: number, source: CellGrid, sourceIndex: number): void {
		this.cluster[index] = source.cluster[sourceIndex];
		this.fg[index] = source.fg[sourceIndex];
		this.bg[index] = source.bg[sourceIndex];
		this.attrs[index] = source.attrs[sourceIndex];
		this.border[index] = source.border[sourceIndex];
	}

	equalsCell(index: number, other: CellGrid, otherIndex: number): boolean {
		return (
			this.cluster[index] === other.cluster[otherIndex] &&
			this.fg[index] === other.fg[otherIndex] &&
			this.bg[index] === other.bg[otherIndex] &&
			(this.attrs[index] & ATTR.StyleMask) ===
			(other.attrs[otherIndex] & ATTR.StyleMask) &&
			this.border[index] === other.border[otherIndex]
		);
	}

	getWidth(index: number): number {
		const width = (this.attrs[index] & ATTR.WidthMask) >>> ATTR.WidthShift;
		return width === ATTR.WidthWide
			? this.clusterWidths.measure(decodeGrapheme(this.cluster[index]))
			: width;
	}

	getGlyph(index: number): string {
		const border = this.border[index];
		return border > 0
			? getBorderChar(border)
			: decodeGrapheme(this.cluster[index]);
	}

	/** Whether terminals draw the cell's cluster at different widths. */
	isDisputed(index: number): boolean {
		const char = this.cluster[index];
		if (char < CHAR_INTERNED) {
			return false;
		}
		let disputed = disputedIds.get(char);
		if (disputed === undefined) {
			disputed = false;
			for (const piece of decodeGrapheme(char)) {
				const code = piece.codePointAt(0)!;
				if (
					code === 0xfe0f ||
					code === 0x200d ||
					(code >= 0x1f3fb && code <= 0x1f3ff) ||
					(code >= 0x1f1e6 && code <= 0x1f1ff)
				) {
					disputed = true;
					break;
				}
			}
			disputedIds.set(char, disputed);
		}
		return disputed;
	}

	/** A cell's glyph, colors and attributes, or null for an empty cell. */
	getCell(
		index: number,
	): {
		char: string;
		fg: number;
		bg: number;
		bold: boolean;
		italic: boolean;
		underline: boolean;
		strikethrough: boolean;
		dim: boolean;
		inverse: boolean;
	} | null {
		if (this.cluster[index] === 0) {
			return null;
		}
		const attrs = this.attrs[index];
		return {
			char: this.getGlyph(index),
			fg: this.fg[index],
			bg: this.bg[index],
			bold: (attrs & ATTR.Bold) !== 0,
			italic: (attrs & ATTR.Italic) !== 0,
			underline: (attrs & (ATTR.Underline | ATTR.DoubleUnderline)) !== 0,
			strikethrough: (attrs & ATTR.Strikethrough) !== 0,
			dim: (attrs & ATTR.Dim) !== 0,
			inverse: (attrs & ATTR.Inverse) !== 0,
		};
	}

	/**
	 * A terminal draws a wide glyph over the columns after its own, so the
	 * grid holds nothing there, as the screen does. A fill painted under the
	 * glyph would otherwise stay in its second column, and when the glyph
	 * goes, a frame painting the same fill there again skips a cell the
	 * terminal blanked when the glyph was overwritten.
	 */
	settleWide(index: number, width: number): void {
		const end = Math.min(
			index + width,
			index - (index % this.cols) + this.cols,
		);
		for (let covered = index + 1; covered < end; covered++) {
			this.cluster[covered] = 0;
			this.border[covered] = 0;
		}
	}

	// Copies a cell from a grid measured by other widths. A glyph wider here
	// covers the blank cells after it, and before anything else it is cut to
	// its base character, or to a space where that is too wide as well.
	copyMeasured(index: number, source: CellGrid, from: number): void {
		this.copyCell(index, source, from);
		const code = source.cluster[from];
		if (code <= 0x7e || source.border[from] !== 0 || isPlaceholderChar(code)) {
			return;
		}
		let glyph = decodeGrapheme(code);
		let width = this.clusterWidths.measure(glyph);
		if (!source.hasRoom(from, width)) {
			glyph = String.fromCodePoint(glyph.codePointAt(0)!);
			width = this.clusterWidths.measure(glyph);
			if (!source.hasRoom(from, width)) {
				glyph = " ";
				width = 1;
			}
			this.cluster[index] = encodeGrapheme(glyph);
		}
		this.attrs[index] =
			(this.attrs[index] & ~ATTR.WidthMask) |
			(Math.min(width, ATTR.WidthWide) << ATTR.WidthShift);
	}

	// Whether a glyph `width` columns wide covers only its own cells and
	// blank ones after them.
	hasRoom(index: number, width: number): boolean {
		const end = index + width;
		if (end > index - (index % this.cols) + this.cols) {
			return false;
		}
		for (let at = index + Math.max(1, this.getWidth(index)); at < end; at++) {
			if (this.cluster[at] > 0x20 || this.border[at] !== 0) {
				return false;
			}
		}
		return true;
	}

	joinRow(painted: Uint32Array, row: number, layers: Uint32Array | null): void {
		const {rows, cols, border} = this;
		for (let col = 0; col < cols; col++) {
			const index = row * cols + col;
			const own = painted[index];
			if (own === 0) {
				continue;
			}
			let joined = border[index];
			for (let at = 0; at < REACHES.length; at++) {
				const {mask, from} = REACHES[at];
				if ((own & mask) !== 0) {
					continue;
				}
				const neighbourRow = row + REACHES[at].rows;
				const neighbourCol = col + REACHES[at].cols;
				if (
					neighbourRow < 0 ||
					neighbourRow >= rows ||
					neighbourCol < 0 ||
					neighbourCol >= cols
				) {
					continue;
				}
				const neighbour = neighbourRow * cols + neighbourCol;
				const edge = getBorderEdge(painted[neighbour], from);
				if (
					!getEdgePresence(edge) ||
					(layers !== null && layers[neighbour] !== layers[index])
				) {
					continue;
				}
				joined = meetEdges(joined, setBorderEdge(0, mask, edge));
			}

			border[index] = joined;
		}
	}
}

function meetEdges(existing: number, incoming: number): number {
	let met = 0;
	for (let index = 0; index < BORDER_EDGE_MASKS.length; index++) {
		const mask = BORDER_EDGE_MASKS[index];
		const here = getBorderEdge(existing, mask);
		const there = getBorderEdge(incoming, mask);
		if (!getEdgePresence(here)) {
			met = setBorderEdge(met, mask, there);
		} else if (!getEdgePresence(there)) {
			met = setBorderEdge(met, mask, here);
		} else {
			met = setBorderEdge(
				met,
				mask,
				getEdgeStyle(there) > getEdgeStyle(here) ? there : here,
			);
		}
	}

	return met;
}

function encodeGrapheme(grapheme: string): number {
	const code = grapheme.codePointAt(0)!;
	if (grapheme.length === (code > 0xffff ? 2 : 1)) {
		return code;
	}
	return CHAR_INTERNED | internGrapheme(grapheme);
}

function getGraphemeColumns(
	grapheme: string,
	clusterWidths: ClusterWidths,
): number {
	// Printable ASCII is the common case and always 1, so skip the tests
	// measuring starts with.
	const code = grapheme.charCodeAt(0);
	if (grapheme.length === 1 && code >= 0x20 && code <= 0x7e) {
		return 1;
	}
	return clusterWidths.measure(grapheme);
}

// Default-ignorable characters (Unicode §5.21) that ride along in the
// cluster before them. Measured, they have no width, but a terminal that
// gives one a cell opens a gap after every letter they follow. A joiner
// stays where it joins emoji.
const INVISIBLE_IN_CLUSTER =
	/\u034F|\u200C|\u17B4|\u17B5|\u200D(?!\p{Extended_Pictographic})/gu;
// Tag characters spell a flag after U+1F3F4, ended by the cancel tag,
// and nothing anywhere else.
const TAGS = /[\u{E0000}-\u{E007F}]/gu;
const TAG_FLAG = /^\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}$/u;

function getCellText(cluster: string): string {
	const text = cluster.replace(INVISIBLE_IN_CLUSTER, "");
	return TAG_FLAG.test(text) ? text : text.replace(TAGS, "");
}

// A pixel as a cell color, over `under` where there is a color there, or
// null for one too transparent to show.
function readPixel(
	pixels: Uint8ClampedArray,
	at: number,
	under: number | null,
): number | null {
	const alpha = pixels[at + 3] / 255;
	const color = (pixels[at] << 16) | (pixels[at + 1] << 8) | pixels[at + 2];
	if (under === null || alpha === 1) {
		return alpha < 0.5 ? null : toCellColor(color);
	}
	if (alpha === 0) {
		return null;
	}
	const mix = (shift: number): number =>
		Math.round(
			((color >> shift) & 0xff) * alpha +
				((under >> shift) & 0xff) * (1 - alpha),
		) << shift;
	return toCellColor(mix(16) | mix(8) | mix(0));
}

// By the quarters filled: 1 and 2 are the upper left and right, 4 and 8 the
// lower.
const QUARTER_BLOCKS = " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█";

/** How far each corner of a box curves, in columns and rows. */
export interface CornerRadii {
	topLeft: {x: number; y: number};
	topRight: {x: number; y: number};
	bottomRight: {x: number; y: number};
	bottomLeft: {x: number; y: number};
}

/** Draws into a grid, within the rows, columns and clip it is given. */
export class CellPainter {
	grid: CellGrid;
	rows: number;
	cols: number;
	// What a document row and column are moved by to give the screen's.
	rowOffset: number;
	columnOffset: number;
	// Where a focused text control wants the real cursor. IME composition anchors
	// there, so an inverse-cell caret is not enough for text entry.
	caret: Caret | null;
	// The overflow:hidden clip in document (row, col) space. An edge is
	// +-Infinity on an axis that is not clipped. Null when none is active.
	clipRect: {left: number; top: number; right: number; bottom: number} | null;
	// The terminal's own background as packed RGB, where it has said, for
	// a translucent color painted where nothing else is.
	backdrop: number | null;
	// The terminal's, or null where that is not known.
	colorScheme: "light" | "dark" | null;
	// The buffer rows a frame repaints, [top, bottom) for each band. Rows
	// outside them keep what the last frame painted. One band of every row
	// for a full frame.
	bands: Array<[number, number]>;
	// The band being painted. Writes outside it are dropped.
	bandTop: number;
	bandBottom: number;
	// Whether the frame started from the last one.
	partial: boolean;
	// Where images go when the terminal draws them in pixels. Null for
	// half blocks.
	graphics: KittyImages | null;
	// The layer being painted. Borders join only within a layer.
	layer: number;
	// Which layer stroked the border in each cell. Null where every border
	// is of one layer.
	layers: Uint32Array | null;

	constructor(grid: CellGrid, rowOffset = 0, columnOffset = 0) {
		this.caret = null;
		this.clipRect = null;
		this.backdrop = null;
		this.colorScheme = null;
		this.bands = [[0, grid.rows]];
		this.bandTop = 0;
		this.bandBottom = grid.rows;
		this.partial = false;
		this.graphics = null;
		this.layer = 0;
		this.layers = null;
		this.grid = grid;
		this.rows = grid.rows;
		this.cols = grid.cols;
		this.rowOffset = rowOffset;
		this.columnOffset = columnOffset;
	}

	/**
	 * The caret a frame shows: the one it painted, or, on a row a frame that
	 * repainted some rows left alone, the one the last frame showed.
	 */
	getCaret(previous: Caret | null): Caret | null {
		if (!this.partial || this.caret !== null || previous === null) {
			return this.caret;
		}
		const row = previous.row + this.rowOffset;
		return this.bands.some(([top, end]) => row >= top && row < end)
			? null
			: previous;
	}

	setCaret(x: number, y: number, shape = 0, color: number | null = null): void {
		this.caret = {col: x + this.columnOffset, row: y, shape, color};
	}

	/**
	 * The part of a rectangle that can be drawn, its edges rounded up and
	 * held as small integers: a cell's index is whole, and stepping a number
	 * held as a double makes a new one each step.
	 */
	clip(
		x: number,
		y: number,
		width: number,
		height: number,
	): {left: number; top: number; right: number; bottom: number} {
		const {clipRect, rowOffset, columnOffset} = this;
		const firstRow = Math.max(
			this.bandTop - rowOffset,
			clipRect?.top ?? -Infinity,
		);
		const endRow = Math.min(
			this.bandBottom - rowOffset,
			clipRect?.bottom ?? Infinity,
		);
		const firstCol = Math.max(-columnOffset, clipRect?.left ?? -Infinity);
		const endCol = Math.min(
			this.cols - columnOffset,
			clipRect?.right ?? Infinity,
		);
		return {
			left: Math.ceil(Math.min(Math.max(x, firstCol), endCol)) | 0,
			top: Math.ceil(Math.min(Math.max(y, firstRow), endRow)) | 0,
			right: Math.ceil(Math.min(x + width, endCol)) | 0,
			bottom: Math.ceil(Math.min(y + height, endRow)) | 0,
		};
	}

	clearRect(x: number, y: number, width: number, height: number): void {
		const {left, top, right, bottom} = this.clip(x, y, width, height);
		for (let row = top; row < bottom; row++) {
			const start = (row + this.rowOffset) * this.cols + this.columnOffset;
			this.grid.clearRange(start + left, start + right);
		}
	}

	/** The cell at (x, y), or null for an empty one or one out of reach. */
	getCell(x: number, y: number): ReturnType<CellGrid["getCell"]> {
		const index = this.getIndex(y, x);
		return index < 0 ? null : this.grid.getCell(index);
	}

	drawRect(
		x: number,
		y: number,
		width: number,
		height: number,
		background: number | null | undefined | "default" | "inverse",
		strokes?: Edges | null,
		border?: Edges | null,
	): void {
		if (background == null) {
			return;
		}

		const {left, top, right, bottom} = this.clip(x, y, width, height);
		// "default" clears the cells to the terminal's own background (CSS's
		// Canvas system color), which still OVERWRITES whatever was painted
		// underneath with an opaque box in the theme's color, whatever that
		// theme is. "inverse" fills with SGR inverse instead. That is the
		// Highlight/HighlightText system-color pair, swapping each cell's
		// colors with no assumption about what they are.
		if (
			background !== "inverse" &&
			(background === "default" || background < TRANSPARENCY_UNIT)
		) {
			const bg = background === "default" ? 0 : background & COLOR_MASK;
			const {rowOffset, columnOffset} = this;
			const cols = this.cols | 0;
			const grid = this.grid;
			const attrs = 1 << ATTR.WidthShift;
			// A border the box strokes next joins the one already in its cell,
			// as it does for a box with no fill, so that one stays.
			const keepTop = strokes?.top ? y : -1;
			const keepBottom = strokes?.bottom ? y + height - 1 : -1;
			const keepLeft = strokes?.left ? x : -1;
			const keepRight = strokes?.right ? x + width - 1 : -1;
			for (let row = top; row < bottom; row++) {
				const start = ((row + rowOffset) | 0) * cols + columnOffset;
				const kept = row === keepTop || row === keepBottom;
				for (let index = start + left; index < start + right; index++) {
					grid.cluster[index] = 0x20;
					grid.fg[index] = 0;
					grid.bg[index] = bg;
					grid.attrs[index] = attrs;
					const col = index - start;
					if (!kept && col !== keepLeft && col !== keepRight) {
						grid.border[index] = 0;
					}
				}
			}
			return;
		}

		const style: CellStyle = background === "inverse"
			? {inverse: true}
			: {bg: background};
		for (let row = top; row < bottom; row++) {
			for (let col = left; col < right; col++) {
				// An edge the box strokes shows its own line and not what is under it.
				const stroked =
					(row === y && border?.top && !strokes?.top) ||
					(row === y + height - 1 && border?.bottom && !strokes?.bottom) ||
					(col === x && border?.left && !strokes?.left) ||
					(col === x + width - 1 && border?.right && !strokes?.right);
				if (
					background === "inverse" ||
					stroked ||
					!this.tintCell(row, col, background)
				) {
					this.setCell(row, col, " ", style);
				}
			}
		}
	}

	/**
	 * A rectangle with its corners cut to an ellipse, by quarters of a cell.
	 * A quarter is filled where its center is inside the curve, and the rest
	 * of the cell keeps the background it had.
	 */
	drawRoundedRect(
		x: number,
		y: number,
		width: number,
		height: number,
		background: number,
		{topLeft, topRight, bottomRight, bottomLeft}: CornerRadii,
	): void {
		const isInside = (col: number, row: number): boolean => {
			for (const [radius, across, down] of [
				[topLeft, col, row],
				[topRight, width - col, row],
				[bottomRight, width - col, height - row],
				[bottomLeft, col, height - row],
			] as const) {
				if (across < radius.x && down < radius.y) {
					return Math.hypot(1 - across / radius.x, 1 - down / radius.y) <= 1;
				}
			}
			return true;
		};
		const getQuarters = (col: number, row: number): number =>
			(isInside(col + 0.25, row + 0.25) ? 1 : 0) +
			(isInside(col + 0.75, row + 0.25) ? 2 : 0) +
			(isInside(col + 0.25, row + 0.75) ? 4 : 0) +
			(isInside(col + 0.75, row + 0.75) ? 8 : 0);

		const above = Math.ceil(Math.max(topLeft.y, topRight.y));
		const below = height - Math.ceil(Math.max(bottomLeft.y, bottomRight.y));
		if (below > above) {
			this.drawRect(x, y + above, width, below - above, background);
		}
		const clip = this.clip(x, y, width, height);
		for (let row = clip.top - y; row < clip.bottom - y; row++) {
			if (row >= above && row < below) {
				row = below - 1;
				continue;
			}
			// Only the columns that show: a box can be millions wide.
			let start = clip.left - x;
			let end = clip.right - x;
			const cut = (col: number): boolean => {
				const quarters = getQuarters(col, row);
				if (quarters !== 15 && quarters !== 0) {
					const index = this.getIndex(y + row, x + col);
					const fg = index >= 0 && background >= TRANSPARENCY_UNIT
						? this.blendOver(index, background)
						: background;
					// A corner of the color behind it would only be copied as text.
					if (
						index >= 0 &&
						this.grid.cluster[index] !== 0 &&
						this.grid.bg[index] === (fg & COLOR_MASK)
					) {
						this.drawRect(x + col, y + row, 1, 1, background);
					} else {
						this.setCell(y + row, x + col, QUARTER_BLOCKS[quarters], {fg});
					}
				}
				return quarters !== 15;
			};
			while (start < end && cut(start)) {
				start++;
			}
			while (end > start && cut(end - 1)) {
				end--;
			}
			this.drawRect(x + start, y + row, end - start, 1, background);
		}
	}

	drawText(text: string, x: number, y: number, style?: CellStyle): void {
		if (style?.invisible) {
			return;
		}
		let currentX = x;
		const end = this.cols - this.columnOffset;

		if (PRINTABLE_ASCII.test(text)) {
			for (let i = 0; i < text.length; i++) {
				if (currentX + 1 > end) {
					break;
				}
				this.setCell(y, currentX, text[i], style);
				currentX++;
			}
			return;
		}

		const graphemes = getGraphemes(text);
		for (let index = 0; index < graphemes.length; index++) {
			const char = graphemes[index];
			// Never write a control char to a cell. A cell is a column, and a
			// control byte must be rejected before it takes one, or it survives
			// to the output as a raw escape byte (injection from untrusted
			// text).
			if (isUnwritable(char.codePointAt(0)!)) {
				continue;
			}

			const width = this.grid.clusterWidths.measure(char);

			// A soft hyphen or a lone format character has no width and takes
			// no cell. A cell holding one would send every walk over the row
			// backwards.
			if (width === 0) {
				continue;
			}
			if (currentX + width > end) {
				break;
			}

			this.setCell(
				y,
				currentX,
				char.length > 1 ? getCellText(char) : char,
				style,
			);
			currentX += width;
		}
	}

	/** One character at (x, y), in the `width` cells it already has there. */
	drawCharacter(
		text: string,
		x: number,
		y: number,
		width: number,
		style: CellStyle,
	): void {
		const index = this.getIndex(y, x);
		const char = getGraphemes(text)[0];
		if (index >= 0 && !isUnwritable(char.codePointAt(0)!)) {
			this.grid.setCell(index, getCellText(char), style, undefined, width);
		}
	}

	/**
	 * Another grid's cells with its top left at (x, y). An empty cell
	 * leaves what is under it, one with no background takes the
	 * background under it, and one in the default foreground takes
	 * `fallback.fg`. A glyph narrower here than in its own grid leaves
	 * blanks in its colors.
	 */
	drawGrid(source: CellGrid, x: number, y: number, fallback?: CellStyle): void {
		const grid = this.grid;
		const fg = (fallback?.fg ?? 0) & COLOR_MASK;
		const sameWidths = source.clusterWidths === grid.clusterWidths;
		for (let row = 0; row < source.rows; row++) {
			let covered = 0;
			for (let col = 0; col < source.cols; col++) {
				const from = row * source.cols + col;
				if (col < covered || source.cluster[from] === 0) {
					continue;
				}
				const index = this.getIndex(y + row, x + col);
				if (index < 0) {
					continue;
				}
				const under = grid.cluster[index] !== 0 ? grid.bg[index] : 0;
				if (sameWidths) {
					grid.copyCell(index, source, from);
				} else {
					grid.copyMeasured(index, source, from);
				}
				const width = grid.getWidth(index);
				grid.settleWide(index, width);
				covered = col + width;
				const end = col + source.getWidth(from);
				for (let left = covered; left < end; left++) {
					const blank = this.getIndex(y + row, x + left);
					if (blank >= 0) {
						const below = grid.cluster[blank] !== 0 ? grid.bg[blank] : 0;
						grid.setBlank(blank);
						grid.fg[blank] = source.fg[from] || fg;
						grid.bg[blank] = source.bg[from] || below;
						grid.attrs[blank] |= source.attrs[from] & ~ATTR.WidthMask;
					}
				}
				if (grid.fg[index] === 0) {
					grid.fg[index] = fg;
				}
				if (grid.bg[index] === 0) {
					grid.bg[index] = under;
				}
			}
		}
	}

	/**
	 * Two pixels as one cell, the upper over the lower, by their offsets in
	 * RGBA `pixels`. A pixel at least half opaque shows; a partly transparent
	 * one is first blended over `under`, the cell's own background unless
	 * given, when there is a color there.
	 *
	 * Two colors go in the lower half block, not the upper, because a
	 * terminal that draws block characters from the font shows the font's
	 * glyph, and Menlo's and SF Mono's both sit low in the cell: the upper
	 * one leaves the cell's top in the wrong color and runs past the middle.
	 * The background fills whatever the glyph leaves, so with the lower half
	 * block only the seam is off. Terminals that draw the blocks themselves
	 * show either one exactly.
	 */
	drawHalfBlock(
		pixels: Uint8ClampedArray,
		upper: number,
		lower: number,
		x: number,
		y: number,
		under?: number | null,
	): void {
		if (under === undefined) {
			const {cluster, bg} = this.grid;
			const index = this.getIndex(y, x);
			under = index >= 0 && cluster[index] !== 0 ? bg[index] || null : null;
		}
		const top = readPixel(pixels, upper, under);
		const bottom = readPixel(pixels, lower, under);
		if (top === null && bottom === null) {
			return;
		}
		if (top === null) {
			this.setCell(y, x, "▄", {fg: bottom});
		} else if (bottom === null) {
			this.setCell(y, x, "▀", {fg: top});
		} else if (top === bottom) {
			this.setCell(y, x, " ", {bg: top});
		} else {
			this.setCell(y, x, "▄", {fg: bottom, bg: top});
		}
	}

	/** An image's pixels, `cols` across and two for each of `rows` down. */
	drawImage(
		pixels: Uint8ClampedArray,
		x: number,
		y: number,
		cols: number,
		rows: number,
		under?: number | null,
	): void {
		for (let row = 0; row < rows; row++) {
			for (let col = 0; col < cols; col++) {
				const upper = (row * 2 * cols + col) * 4;
				this.drawHalfBlock(
					pixels,
					upper,
					upper + cols * 4,
					x + col,
					y + row,
					under,
				);
			}
		}
	}

	drawDecoration(x: number, y: number, width: number, style: CellStyle): void {
		// An edge across existing glyphs, which drawText cannot draw because it
		// overwrites. The style's fg is the row's default. A cell with its own
		// (::selection, ::placeholder, an authored color) keeps it.
		const grid = this.grid;
		const edgeBit =
			(style.underline ? ATTR.Underline : 0) |
			(style.overline ? ATTR.Overline : 0);
		if (edgeBit === 0) {
			return;
		}
		for (let col = x; col < x + width; col++) {
			const index = this.getIndex(y, col);
			if (index < 0) {
				continue;
			}
			// Another box's border stays.
			if (grid.border[index] !== 0) {
				continue;
			}
			if (grid.cluster[index] !== 0) {
				let attrs = grid.attrs[index] | edgeBit;
				if (style.dim !== undefined) {
					attrs = style.dim ? attrs | ATTR.Dim : attrs & ~ATTR.Dim;
				}
				grid.attrs[index] = attrs;
				// A blank cell's fg colors only the edge, as over a field's fill.
				if (
					grid.cluster[index] === 0x20 && (grid.fg[index] & COLOR_MASK) === 0
				) {
					grid.fg[index] = (style.fg ?? 0) & COLOR_MASK;
				}
			} else {
				grid.cluster[index] = 0x20;
				grid.fg[index] = (style.fg ?? 0) & COLOR_MASK;
				grid.bg[index] = 0;
				grid.attrs[index] =
					edgeBit | (style.dim ? ATTR.Dim : 0) | (1 << ATTR.WidthShift);
			}
		}
	}

	drawLine(
		x1: number,
		y1: number,
		x2: number,
		y2: number,
		line: LineStyle,
	): void {
		// Axis-aligned, half-open. The stroke runs from the start cell toward
		// the end coordinate and stops short of it, so a one-cell vertical is
		// (x, y, x, y + 1) and equal points stroke nothing. That is also what
		// disambiguates the axis of a one-cell line.
		if ((x1 !== x2 && y1 !== y2) || (x1 === x2 && y1 === y2)) {
			return;
		}
		const bits = LINE_BITS[line.style];
		if (bits === 0) {
			return;
		}
		const style: CellStyle | undefined = line.color != null
			? {fg: line.color, darkScheme: line.darkScheme}
			: undefined;
		const rounded = BORDER_EDGE_STYLE.Rounded;

		// Each cell records which way the stroke LEAVES it, and an end cell
		// keeps only its inward half. The stroke enters and stops at center.
		// Two lines meeting in a cell then join into the corner, the tee or the
		// cross without either knowing the other exists. A "square" cap
		// projects through its cell instead, for a free end. A "round" cap is
		// recorded on the half-stroke, which is how a corner cell learns it
		// curves.
		if (y1 === y2) {
			const a = Math.min(x1, x2);
			const b = Math.max(x1, x2) - 1;
			const capA = x1 <= x2 ? line.startCap : line.endCap;
			const capB = x1 <= x2 ? line.endCap : line.startCap;
			const firstCol = Math.max(a, -this.columnOffset);
			const lastCol = Math.min(b, this.cols - 1 - this.columnOffset);
			for (let col = firstCol; col <= lastCol; col++) {
				let toRight = col < b || capB === "square" ? bits : 0;
				let toLeft = col > a || capA === "square" ? bits : 0;
				if (col === a && capA === "round") {
					toRight |= rounded;
				}
				if (col === b && capB === "round") {
					toLeft |= rounded;
				}
				this.setBorderCell(
					col,
					y1,
					(toRight << BORDER_SHIFT.Right) | (toLeft << BORDER_SHIFT.Left),
					style,
					line.overText,
				);
			}
		} else {
			const a = Math.min(y1, y2);
			const b = Math.max(y1, y2) - 1;
			const capA = y1 <= y2 ? line.startCap : line.endCap;
			const capB = y1 <= y2 ? line.endCap : line.startCap;
			// Rows outside the band can't be written, so skip them up front.
			const firstRow = Math.max(a, this.bandTop - this.rowOffset);
			const lastRow = Math.min(b, this.bandBottom - 1 - this.rowOffset);
			for (let row = firstRow; row <= lastRow; row++) {
				let down = row < b || capB === "square" ? bits : 0;
				let up = row > a || capA === "square" ? bits : 0;
				if (row === a && capA === "round") {
					down |= rounded;
				}
				if (row === b && capB === "round") {
					up |= rounded;
				}
				this.setBorderCell(
					x1,
					row,
					(down << BORDER_SHIFT.Bottom) | (up << BORDER_SHIFT.Top),
					style,
					line.overText,
				);
			}
		}
	}

	drawBox(
		x: number,
		y: number,
		width: number,
		height: number,
		sides: BorderPaint,
	): void {
		if (width < 1 || height < 1) {
			return;
		}
		const r = x + width - 1;
		const b = y + height - 1;
		const cap = (
			adjacent: LineStyle | undefined,
			corner: "round" | undefined,
		): "round" | "square" | undefined => (adjacent ? corner : "square");

		// Verticals first. A corner cell's glyph spans two sides but holds one
		// color, and the horizontal side's wins, which is the closest a cell
		// gets to the browser's diagonal miter.
		if (sides.left) {
			this.drawLine(x, y, x, b + 1, {
				...sides.left,
				startCap: cap(sides.top, sides.topLeft),
				endCap: cap(sides.bottom, sides.bottomLeft),
			});
		}
		if (sides.right) {
			this.drawLine(r, y, r, b + 1, {
				...sides.right,
				startCap: cap(sides.top, sides.topRight),
				endCap: cap(sides.bottom, sides.bottomRight),
			});
		}
		if (sides.top) {
			this.drawLine(x, y, r + 1, y, {
				...sides.top,
				startCap: cap(sides.left, sides.topLeft),
				endCap: cap(sides.right, sides.topRight),
			});
		}
		// A 1-row box's bottom shares the top's row, and the top already drew
		// it.
		if (sides.bottom && !(b === y && sides.top)) {
			this.drawLine(x, b, r + 1, b, {
				...sides.bottom,
				startCap: cap(sides.left, sides.bottomLeft),
				endCap: cap(sides.right, sides.bottomRight),
			});
		}
	}

	/** A cell's place in the grid, or -1 for one that is not to be drawn. */
	getIndex(row: number, col: number): number {
		const terminalRow = row + this.rowOffset;
		const terminalCol = col + this.columnOffset;
		if (
			terminalRow < this.bandTop ||
			terminalRow >= this.bandBottom ||
			terminalCol < 0 ||
			terminalCol >= this.cols
		) {
			return -1;
		}
		const clip = this.clipRect;
		if (
			clip !== null &&
			(col < clip.left ||
				col >= clip.right ||
				row < clip.top ||
				row >= clip.bottom)
		) {
			return -1;
		}
		return terminalRow * this.cols + terminalCol;
	}

	setCell(row: number, col: number, char: string, style?: CellStyle): void {
		const index = this.getIndex(row, col);
		if (index < 0) {
			return;
		}

		const grid = this.grid;

		// A style that names no background of its own takes the one already in
		// the cell. Text painted over a filled box sits ON the fill rather than
		// punching a default-colored hole through it. A Highlight fill is
		// inverse, which the text keeps unless it says otherwise.
		let bgColor: number | undefined;
		let inverted = false;
		if (style && style.bg == null && grid.cluster[index] !== 0) {
			bgColor = grid.bg[index];
			inverted =
				style.inverse === undefined && (grid.attrs[index] & ATTR.Inverse) !== 0;
		} else if (style?.bg != null && style.bg >= TRANSPARENCY_UNIT) {
			bgColor = this.blendOver(index, style.bg);
		}

		grid.setCell(
			index,
			char,
			inverted ? {...style, inverse: true} : style,
			bgColor,
		);
		if (char !== " " && !style?.darkScheme) {
			this.contrastText(index);
		}
	}

	// In a dark terminal, text in the terminal's own color is black on a light
	// background, as it is in a browser where the page is not a dark one.
	contrastText(index: number): void {
		const {grid} = this;
		if (
			this.colorScheme === "dark" &&
			grid.fg[index] === 0 &&
			grid.bg[index] !== 0 &&
			(grid.attrs[index] & ATTR.Inverse) === 0 &&
			getContrastingColor(grid.bg[index]) === BLACK
		) {
			grid.fg[index] = BLACK;
		}
	}

	// A translucent color over what the cell already shows, or over the
	// terminal's background where nothing is painted. A terminal that has not
	// said what its background is keeps it for a faint tint, and takes the
	// color for a strong one.
	blendOver(index: number, color: number): number {
		const grid = this.grid;
		const under = grid.cluster[index] !== 0 ? grid.bg[index] : 0;
		if (under !== 0) {
			return blendColor(color, under);
		}
		if (this.backdrop !== null) {
			return blendColor(color, this.backdrop);
		}
		return getColorAlpha(color) < 0.5 ? 0 : color & COLOR_MASK;
	}

	// Lays a translucent color over a cell and the glyph in it. False where
	// there is no glyph to keep, or the colors to blend with are not known.
	tintCell(row: number, col: number, color: number): boolean {
		const index = this.getIndex(row, col);
		if (index < 0) {
			return true;
		}
		const grid = this.grid;
		const cluster = grid.cluster[index];
		// An image's placeholder names the image in its color.
		if (cluster === 0 || isPlaceholderChar(cluster)) {
			return false;
		}
		const under = grid.bg[index] || this.backdrop;
		if (under === null) {
			return false;
		}
		// No terminal is asked for its default foreground, which stands out from
		// its background.
		const over = grid.fg[index] || getContrastingColor(under);
		const inverse = (grid.attrs[index] & ATTR.Inverse) !== 0;
		grid.attrs[index] &= ~ATTR.Inverse;
		grid.bg[index] = blendColor(color, inverse ? over : under) & COLOR_MASK;
		grid.fg[index] = blendColor(color, inverse ? under : over) & COLOR_MASK;
		return true;
	}

	// Shows a line over a character as the color behind it, or as inverse
	// video where the line is in the terminal's own color.
	markText(index: number, color: number): void {
		const grid = this.grid;
		if ((color & COLOR_MASK) === 0) {
			grid.attrs[index] |= ATTR.Inverse;
		} else {
			grid.attrs[index] &= ~ATTR.Inverse;
			grid.bg[index] = color & COLOR_MASK;
			grid.fg[index] = getContrastingColor(color);
		}
	}

	setBorderCell(
		x: number,
		y: number,
		borderEncoding: number,
		style?: CellStyle,
		overText?: LineStyle["overText"],
	): void {
		// A box whose extent touches an exposed row still stamps its whole
		// outline. The gate drops the strokes on carried-over rows (a top border
		// row carrying a legend, say), which keep what the seeded grid holds.
		const index = this.getIndex(y, x);
		if (index < 0) {
			return;
		}

		const grid = this.grid;
		if (overText !== undefined && isText(grid.cluster[index])) {
			if (overText === "mark") {
				this.markText(index, style?.fg ?? 0);
			}
			return;
		}

		// Two boxes sharing a cell union their edges, so a shared wall becomes a
		// tee or a cross rather than the later box's corner. A box in another
		// layer covers the cell instead.
		const existing = grid.border[index];
		const layers = this.layers;
		grid.setBorderCell(
			index,
			grid.cluster[index] !== 0 &&
				existing > 0 &&
				(layers === null || layers[index] === this.layer)
				? meetEdges(existing, borderEncoding)
				: borderEncoding,
			style,
		);
		if (!style?.darkScheme) {
			this.contrastText(index);
		}
		if (layers !== null) {
			layers[index] = this.layer;
		}
	}
}

// Whether a cell shows a character, not a blank or part of a picture.
function isText(cluster: number): boolean {
	return cluster > 0x20 &&
		!(cluster >= 0x2580 && cluster <= 0x259f) &&
		!isPlaceholderChar(cluster);
}

/**
 * Where the caret is, its column the screen's, and how the terminal draws
 * its cursor there: the DECSCUSR style (0 leaves the terminal's own) and a
 * color as 0xRRGGBB (null leaves the terminal's own).
 */
export interface Caret {
	col: number;
	row: number;
	shape: number;
	color: number | null;
}

interface Edges {
	top?: unknown;
	right?: unknown;
	bottom?: unknown;
	left?: unknown;
}

export interface BorderPaint {
	top?: LineStyle;
	right?: LineStyle;
	bottom?: LineStyle;
	left?: LineStyle;
	topLeft?: "round";
	topRight?: "round";
	bottomRight?: "round";
	bottomLeft?: "round";
}

function getContrastingColor(color: number): number {
	const luma =
		((color >> 16) & 0xff) * 0.299 +
		((color >> 8) & 0xff) * 0.587 +
		(color & 0xff) * 0.114;
	return luma < 128 ? toCellColor(0xffffff) : BLACK;
}
