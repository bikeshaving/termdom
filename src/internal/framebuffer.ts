import {
	blendColor,
	getColorAlpha,
	toCellColor,
	TRANSPARENCY_UNIT,
} from "./cssvalues.ts";
import type {ColorDepth, Exchange} from "./exchange.ts";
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
	isWidthUncertain,
	PRINTABLE_ASCII,
	TABLE_WIDTHS,
} from "./text.ts";

function rgbTo256(color: number): number {
	const r = (color >> 16) & 0xff;
	const g = (color >> 8) & 0xff;
	const b = color & 0xff;

	if (r === g && g === b) {
		if (r < 8) {
			return 0;
		}
		if (r > 248) {
			return 15;
		}
		return Math.round(((r - 8) / 247) * 23) + 232;
	}

	const r6 = Math.round((r / 255) * 5);
	const g6 = Math.round((g / 255) * 5);
	const b6 = Math.round((b / 255) * 5);
	return 16 + 36 * r6 + 6 * g6 + b6;
}

// The 16 SGR colors as xterm draws them by default.
export const ANSI_PALETTE = [
	0x000000,
	0xcd0000,
	0x00cd00,
	0xcdcd00,
	0x0000ee,
	0xcd00cd,
	0x00cdcd,
	0xe5e5e5,
	0x7f7f7f,
	0xff0000,
	0x00ff00,
	0xffff00,
	0x5c5cff,
	0xff00ff,
	0x00ffff,
	0xffffff,
];

function ansiFromRGB(color: number): number {
	const r = (color >> 16) & 0xff;
	const g = (color >> 8) & 0xff;
	const b = color & 0xff;
	let nearest = 0;
	let best = Infinity;
	for (let index = 0; index < ANSI_PALETTE.length; index++) {
		const entry = ANSI_PALETTE[index];
		const dr = r - ((entry >> 16) & 0xff);
		const dg = g - ((entry >> 8) & 0xff);
		const db = b - (entry & 0xff);
		const distance = dr * dr + dg * dg + db * db;
		if (distance < best) {
			best = distance;
			nearest = index;
		}
	}
	return nearest;
}

function getColorParameters(
	color: number,
	isFg: boolean,
	colorDepth: ColorDepth,
): string {
	switch (colorDepth) {
		case "rgb": {
			const r = (color >> 16) & 0xff;
			const g = (color >> 8) & 0xff;
			const b = color & 0xff;
			return `${isFg ? 38 : 48};2;${r};${g};${b}`;
		}
		case "256":
			return `${isFg ? 38 : 48};5;${rgbTo256(color)}`;
		case "ansi": {
			const index = ansiFromRGB(color);
			return index < 8
				? String((isFg ? 30 : 40) + index)
				: String((isFg ? 90 : 100) + index - 8);
		}
	}
}

type StyleAttribute =
	"bold" |
	"dim" |
	"italic" |
	"blink" |
	"inverse" |
	"strikethrough" |
	"overline";

type StyleAttributes = {[K in StyleAttribute]?: boolean};

type UnderlineStyle = "none" | "single" | "double";

interface StyleSpan {
	fg?: number | null;
	bg?: number | null;
	attributes?: StyleAttributes;
	underline?: UnderlineStyle;
}

function getUnderlineCodes(style: UnderlineStyle): string[] {
	switch (style) {
		case "none":
			return ["24"];
		case "single":
			return ["4"];
		case "double":
			// Plain 4 first. A terminal that ignores 4:2 still draws a line,
			// and a later plain 4 downgrades double to single (ECMA-48, and
			// tmux).
			return ["4", "4:2"];
	}
}

class FrameWriter {
	colorDepth: ColorDepth;

	out: string;

	// The style escapes this writer has written, as getStyleDiff keys them.
	escapes: Map<number, Map<number, Map<number, string>>>;
	escapeCount: number;

	constructor(colorDepth: ColorDepth) {
		this.colorDepth = colorDepth;
		this.out = "";
		this.escapes = new Map();
		this.escapeCount = 0;
	}

	take(): string {
		const taken = this.out;
		this.out = "";
		return taken;
	}

	carriageReturn(): this {
		this.out += "\r";
		return this;
	}

	newLine(rows = 1): this {
		this.out += "\r\n".repeat(rows);
		return this;
	}

	cursorTo(row: number, col: number): this {
		this.out += `\x1b[${row};${col}H`;
		return this;
	}

	cursorForward(columns: number): this {
		this.out += `\x1b[${columns}C`;
		return this;
	}

	cursorDown(rows: number): this {
		this.out += `\x1b[${rows}B`;
		return this;
	}

	saveCursor(): this {
		this.out += "\x1b7";
		return this;
	}

	restoreCursor(): this {
		this.out += "\x1b8";
		return this;
	}

	eraseToLineEnd(): this {
		this.out += "\x1b[K";
		return this;
	}

	eraseBelow(): this {
		this.out += "\x1b[J";
		return this;
	}

	/**
	 * Origin mode goes off first. Another program can leave it on, and it
	 * measures cursor moves from the top margin.
	 */
	setScrollRegion(top: number, bottom: number): this {
		this.out += `\x1b[?6l\x1b[${top};${bottom}r`;
		return this;
	}

	resetScrollRegion(): this {
		this.out += "\x1b[r";
		return this;
	}

	deleteLines(count: number): this {
		this.out += `\x1b[${count}M`;
		return this;
	}

	insertLines(count: number): this {
		this.out += `\x1b[${count}L`;
		return this;
	}

	resetStyle(): this {
		this.out += "\x1b[0m";
		return this;
	}

	style(run: StyleSpan): this {
		const escape = createStyleEscape(run, this.colorDepth);
		this.out += escape;
		return this;
	}

	text(glyphs: string): this {
		if (
			glyphs.length === 1
				? glyphs >= " " && glyphs <= "~"
				: PRINTABLE_ASCII.test(glyphs)
		) {
			this.out += glyphs;
			return this;
		}
		let safe = "";
		// Text is the document's own. A control byte in it would end the
		// sequence around it and hand the rest of the string to the terminal as
		// commands.
		for (const char of glyphs) {
			if (isUnwritable(char.codePointAt(0)!)) {
				continue;
			}
			safe += char;
		}
		this.out += safe;
		return this;
	}
}

/** DEC 2026: the terminal shows the frame at once rather than as it arrives. */
function wrapSynchronized(frame: string): string {
	return `\x1b[?2026h${frame}\x1b[?2026l`;
}

function createStyleEscape(run: StyleSpan, colorDepth: ColorDepth): string {
	const codes: string[] = [];
	if (run.fg !== undefined) {
		codes.push(
			run.fg === null ? "39" : getColorParameters(run.fg, true, colorDepth),
		);
	}
	if (run.bg !== undefined) {
		codes.push(
			run.bg === null ? "49" : getColorParameters(run.bg, false, colorDepth),
		);
	}

	const wanted = run.attributes;
	const state = (name: StyleAttribute, on: string, off: string) => {
		const want = wanted?.[name];
		if (want !== undefined) {
			codes.push(want ? on : off);
		}
	};

	// Bold and dim share the code that turns them off, so it goes before
	// either is turned on.
	if (wanted?.bold === false || wanted?.dim === false) {
		codes.push("22");
	}
	if (wanted?.bold === true) {
		codes.push("1");
	}
	if (wanted?.dim === true) {
		codes.push("2");
	}
	state("italic", "3", "23");
	if (run.underline) {
		codes.push(...getUnderlineCodes(run.underline));
	}
	state("blink", "5", "25");
	state("inverse", "7", "27");
	state("strikethrough", "9", "29");
	state("overline", "53", "55");

	return codes.length === 0 ? "" : `\x1b[${codes.join(";")}m`;
}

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
}

interface TextMetrics {
	width: number;
}

// The channels and COLOR_SET, which tells black from no color.
const COLOR_MASK = 0x1ffffff;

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

const ATTR = {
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

function isDisputedCell(char: number): boolean {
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
	// Stroked only where no text is: over a box laid into the border's row.
	blankOnly?: boolean;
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
	if (dominantStyle <= 0) {
		dominantStyle = -Infinity;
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

	if (hasLeft || hasRight) {
		return charSet.horizontal; // ─
	}
	if (hasTop || hasBottom) {
		return charSet.vertical; // │
	}

	return " ";
}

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
			settleWide(this, index, width);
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
}

export function clearGrid(grid: CellGrid): void {
	grid.cluster.fill(0);
	grid.fg.fill(0);
	grid.bg.fill(0);
	grid.attrs.fill(0);
	grid.border.fill(0);
}

export function clearRange(grid: CellGrid, start: number, end: number): void {
	if (end <= start) {
		return;
	}
	grid.cluster.fill(0, start, end);
	grid.fg.fill(0, start, end);
	grid.bg.fill(0, start, end);
	grid.attrs.fill(0, start, end);
	grid.border.fill(0, start, end);
}

function moveRange(
	grid: CellGrid,
	dest: number,
	srcStart: number,
	srcEnd: number,
): void {
	grid.cluster.copyWithin(dest, srcStart, srcEnd);
	grid.fg.copyWithin(dest, srcStart, srcEnd);
	grid.bg.copyWithin(dest, srcStart, srcEnd);
	grid.attrs.copyWithin(dest, srcStart, srcEnd);
	grid.border.copyWithin(dest, srcStart, srcEnd);
}

function copyGridFrom(
	grid: CellGrid,
	source: CellGrid,
	{to, start, end}: {to: number; start: number; end: number},
): void {
	grid.cluster.set(source.cluster.subarray(start, end), to);
	grid.fg.set(source.fg.subarray(start, end), to);
	grid.bg.set(source.bg.subarray(start, end), to);
	grid.attrs.set(source.attrs.subarray(start, end), to);
	grid.border.set(source.border.subarray(start, end), to);
}

export function cloneGrid(grid: CellGrid): CellGrid {
	const copy = new CellGrid(grid.rows, grid.cols, grid.clusterWidths);
	copyGridFrom(copy, grid, {to: 0, start: 0, end: grid.rows * grid.cols});
	return copy;
}

function bottomRows(grid: CellGrid, rows: number): CellGrid {
	const kept = new CellGrid(rows, grid.cols, grid.clusterWidths);
	copyGridFrom(kept, grid, {
		to: 0,
		start: (grid.rows - rows) * grid.cols,
		end: grid.rows * grid.cols,
	});
	return kept;
}

/**
 * A terminal draws a wide glyph over the columns after its own, so the
 * grid holds nothing there, as the screen does. A fill painted under the
 * glyph would otherwise stay in its second column, and when the glyph
 * goes, a frame painting the same fill there again skips a cell the
 * terminal blanked when the glyph was overwritten.
 */
function settleWide(grid: CellGrid, index: number, width: number): void {
	const end = Math.min(index + width, index - (index % grid.cols) + grid.cols);
	for (let covered = index + 1; covered < end; covered++) {
		grid.cluster[covered] = 0;
		grid.border[covered] = 0;
	}
}

/**
 * Settles each wide glyph something was painted into after it, in the given
 * rows. A character or border there blanks the glyph, as half of one cannot
 * be drawn. A fill does not, and is dropped from the glyph's cells.
 */
export function settleGlyphs(
	grid: CellGrid,
	ranges: Array<[number, number]> = [[0, grid.rows]],
): void {
	const {cols, cluster, attrs, border} = grid;
	for (let at = 0; at < ranges.length; at++) {
		const end = ranges[at][1] * cols;
		for (let index = ranges[at][0] * cols; index < end; index++) {
			if (cluster[index] <= 0x7e || border[index] !== 0) {
				continue;
			}
			const width = widthAt(grid, index);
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
				settleWide(grid, index, width);
			}
		}
	}
}

function setBlank(grid: CellGrid, index: number): void {
	grid.cluster[index] = 0x20;
	grid.fg[index] = 0;
	grid.bg[index] = 0;
	grid.attrs[index] = 1 << ATTR.WidthShift;
	grid.border[index] = 0;
}

function setFrom(
	grid: CellGrid,
	index: number,
	source: CellGrid,
	sourceIndex: number,
): void {
	grid.cluster[index] = source.cluster[sourceIndex];
	grid.fg[index] = source.fg[sourceIndex];
	grid.bg[index] = source.bg[sourceIndex];
	grid.attrs[index] = source.attrs[sourceIndex];
	grid.border[index] = source.border[sourceIndex];
}

// Copies a cell from a grid measured by other widths. A glyph wider here
// covers the blank cells after it, and before anything else it is cut to
// its base character, or to a space where that is too wide as well.
function setMeasured(
	grid: CellGrid,
	index: number,
	source: CellGrid,
	from: number,
): void {
	setFrom(grid, index, source, from);
	const code = source.cluster[from];
	if (code <= 0x7e || source.border[from] !== 0 || isPlaceholderChar(code)) {
		return;
	}
	let glyph = decodeGrapheme(code);
	let width = grid.clusterWidths.measure(glyph);
	if (!hasRoom(source, from, width)) {
		glyph = String.fromCodePoint(glyph.codePointAt(0)!);
		width = grid.clusterWidths.measure(glyph);
		if (!hasRoom(source, from, width)) {
			glyph = " ";
			width = 1;
		}
		grid.cluster[index] = encodeGrapheme(glyph);
	}
	grid.attrs[index] =
		(grid.attrs[index] & ~ATTR.WidthMask) |
		(Math.min(width, ATTR.WidthWide) << ATTR.WidthShift);
}

// Whether a glyph `width` columns wide covers only its own cells and
// blank ones after them.
function hasRoom(grid: CellGrid, index: number, width: number): boolean {
	const end = index + width;
	if (end > index - (index % grid.cols) + grid.cols) {
		return false;
	}
	for (let at = index + Math.max(1, widthAt(grid, index)); at < end; at++) {
		if (grid.cluster[at] > 0x20 || grid.border[at] !== 0) {
			return false;
		}
	}
	return true;
}

function widthAt(grid: CellGrid, index: number): number {
	const width = (grid.attrs[index] & ATTR.WidthMask) >>> ATTR.WidthShift;
	return width === ATTR.WidthWide
		? grid.clusterWidths.measure(decodeGrapheme(grid.cluster[index]))
		: width;
}

function equalCells(
	grid: CellGrid,
	index: number,
	other: CellGrid,
	otherIndex: number,
): boolean {
	return (
		grid.cluster[index] === other.cluster[otherIndex] &&
		grid.fg[index] === other.fg[otherIndex] &&
		grid.bg[index] === other.bg[otherIndex] &&
		(grid.attrs[index] & ATTR.StyleMask) ===
		(other.attrs[otherIndex] & ATTR.StyleMask) &&
		grid.border[index] === other.border[otherIndex]
	);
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

/**
 * A grid's lines joined where they touch and drawn as their glyphs, so
 * the grid copies into another without joining what is there.
 */
export function settleBorders(
	grid: CellGrid,
	layers: Uint32Array | null = null,
): void {
	joinTouchingBorders(grid, undefined, null, null, layers);
	const {border, cluster} = grid;
	for (let index = 0; index < border.length; index++) {
		if (border[index] > 0) {
			cluster[index] = encodeGrapheme(getBorderChar(border[index]));
			border[index] = 0;
		}
	}
}

/** A cell's glyph, colors and attributes, or null for an empty cell. */
export function readCell(
	grid: CellGrid,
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
	if (grid.cluster[index] === 0) {
		return null;
	}
	const attrs = grid.attrs[index];
	const border = grid.border[index];
	return {
		char: border > 0
			? getBorderChar(border)
			: decodeGrapheme(grid.cluster[index]),
		fg: grid.fg[index],
		bg: grid.bg[index],
		bold: (attrs & ATTR.Bold) !== 0,
		italic: (attrs & ATTR.Italic) !== 0,
		underline: (attrs & (ATTR.Underline | ATTR.DoubleUnderline)) !== 0,
		strikethrough: (attrs & ATTR.Strikethrough) !== 0,
		dim: (attrs & ATTR.Dim) !== 0,
		inverse: (attrs & ATTR.Inverse) !== 0,
	};
}

// Returns the borders as painted, before joining, which a frame painted
// over this one starts from, written into `spare` when it fits: the last
// frame's, which its own start has read. Given the rows a frame repainted
// and the borders the last frame joined, only those rows and their
// neighbours join again, and the rest keep what the last frame joined.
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

function joinTouchingBorders(
	grid: CellGrid,
	ranges: Array<[number, number]> = [[0, grid.rows]],
	joinedBefore: Uint32Array | null = null,
	spare: Uint32Array | null = null,
	layers: Uint32Array | null = null,
): Uint32Array {
	const {cols, border} = grid;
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
			joinRow(grid, painted, row, layers);
		}
	}
	return painted;
}

function joinRow(
	grid: CellGrid,
	painted: Uint32Array,
	row: number,
	layers: Uint32Array | null,
): void {
	const {rows, cols, border} = grid;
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

function getGridLine(grid: CellGrid, row: number, writer: FrameWriter): string {
	const rowStart = row * grid.cols;
	// A file should not be padded out to the terminal width, so stop at the
	// last cell that actually holds something.
	let lastCol = -1;
	for (let col = grid.cols - 1; col >= 0; col--) {
		if (grid.cluster[rowStart + col] !== 0) {
			lastCol = col;
			break;
		}
	}

	let previous = -1;
	for (let col = 0; col <= lastCol; col++) {
		const index = rowStart + col;
		// An empty cell has no style. Written under the previous cell's
		// background, a gap between two boxes would take the left one's color.
		if (grid.cluster[index] === 0) {
			if (previous !== -1) {
				writer.resetStyle();
				previous = -1;
			}
			writer.text(" ");
			continue;
		}

		getStyleDiff(grid, index, previous, writer);

		const encoding = grid.border[index];
		writer.text(
			encoding > 0
				? getBorderChar(encoding)
				: decodeGrapheme(grid.cluster[index]),
		);
		previous = index;

		// A wide grapheme's continuation column is empty in the buffer but
		// already covered by the glyph. Skip it, or the line grows a phantom
		// space per wide character and shifts what follows.
		if (encoding === 0) {
			col += Math.max(1, widthAt(grid, index)) - 1;
		}
	}

	if (previous !== -1) {
		writer.resetStyle();
	}
	return writer.take();
}

function getLineLength(grid: CellGrid, row: number): number {
	const rowStart = row * grid.cols;
	for (let col = grid.cols - 1; col >= 0; col--) {
		const index = rowStart + col;
		if (grid.cluster[index] !== 0) {
			return col + Math.max(1, widthAt(grid, index));
		}
	}
	return 0;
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

export class CellContext {
	grid: CellGrid;
	rows: number;
	cols: number;
	viewportOffset: number;
	// What turns a document column into a screen column, as viewportOffset
	// does a row.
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

	constructor(
		grid: CellGrid,
		rows: number,
		cols: number,
		viewportOffset: number,
		columnOffset = 0,
	) {
		this.caret = null;
		this.clipRect = null;
		this.backdrop = null;
		this.bands = [[0, rows]];
		this.bandTop = 0;
		this.bandBottom = rows;
		this.partial = false;
		this.graphics = null;
		this.layer = 0;
		this.layers = null;
		this.grid = grid;
		this.rows = rows;
		this.cols = cols;
		this.viewportOffset = viewportOffset;
		this.columnOffset = columnOffset;
	}

	measureText(text: string): TextMetrics {
		if (PRINTABLE_ASCII.test(text)) {
			return {width: text.length};
		}
		let width = 0;
		for (const grapheme of getGraphemes(text)) {
			width += this.grid.clusterWidths.measure(grapheme);
		}
		return {width};
	}
}

/**
 * The caret a frame shows: the one it painted, or, on a row a frame that
 * repainted some rows left alone, the one the last frame showed.
 */
export function keptCaret(
	context: CellContext,
	previous: Caret | null,
): Caret | null {
	if (!context.partial || context.caret !== null || previous === null) {
		return context.caret;
	}
	const row = previous.row + context.viewportOffset;
	return context.bands.some(([top, end]) => row >= top && row < end)
		? null
		: previous;
}

/**
 * Where the caret is, its column the screen's, and how the terminal draws its cursor there: the
 * DECSCUSR style (0 leaves the terminal's own) and a color as 0xRRGGBB
 * (null leaves the terminal's own).
 */
export interface Caret {
	col: number;
	row: number;
	shape: number;
	color: number | null;
}

export function setCaret(
	context: CellContext,
	x: number,
	y: number,
	shape = 0,
	color: number | null = null,
): void {
	context.caret = {col: x + context.columnOffset, row: y, shape, color};
}

interface Edges {
	top?: unknown;
	right?: unknown;
	bottom?: unknown;
	left?: unknown;
}

export function drawRect(
	context: CellContext,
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

	// "default" clears the cells to the terminal's own background (CSS's
	// Canvas system color), which still OVERWRITES whatever was painted
	// underneath with an opaque box in the theme's color, whatever that
	// theme is. "inverse" fills with SGR inverse instead. That is the
	// Highlight/HighlightText system-color pair, swapping each cell's
	// colors with no assumption about what they are.
	// An opaque fill writes one cell everywhere it lands, so it is
	// clipped once rather than cell by cell. A page's background fills
	// the whole screen every frame.
	if (
		background !== "inverse" &&
		(background === "default" || background < TRANSPARENCY_UNIT) &&
		Number.isInteger(x) &&
		Number.isInteger(y)
	) {
		const bg = background === "default" ? 0 : background & COLOR_MASK;
		const clip = context.clipRect;
		const offset = context.viewportOffset;
		// The cells from each edge, rounded up, held as small integers: a
		// cell's index is whole, and stepping a number held as a double
		// makes a new one each step.
		const top =
			Math.ceil(Math.max(y, clip?.top ?? y, context.bandTop - offset)) | 0;
		const bottom =
			Math.ceil(
				Math.min(
					y + height,
					clip?.bottom ?? y + height,
					context.bandBottom - offset,
				),
			) | 0;
		const {columnOffset} = context;
		const left = Math.ceil(Math.max(x, clip?.left ?? x, -columnOffset)) | 0;
		const right =
			Math.ceil(
				Math.min(
					x + width,
					clip?.right ?? x + width,
					context.cols - columnOffset,
				),
			) | 0;
		const cols = context.cols | 0;
		const grid = context.grid;
		const attrs = 1 << ATTR.WidthShift;
		// A border the box strokes next joins the one already in its cell,
		// as it does for a box with no fill, so that one stays.
		const keepTop = strokes?.top ? y : -1;
		const keepBottom = strokes?.bottom ? y + height - 1 : -1;
		const keepLeft = strokes?.left ? x : -1;
		const keepRight = strokes?.right ? x + width - 1 : -1;
		for (let row = top; row < bottom; row++) {
			const start = ((row + offset) | 0) * cols + columnOffset;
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
		: {bg: background === "default" ? 0 : background};
	const translucent =
		typeof background === "number" && background >= TRANSPARENCY_UNIT;

	for (let row = y; row < y + height; row++) {
		for (let col = x; col < x + width; col++) {
			// An edge the box strokes shows its own line and not what is under it.
			const stroked =
				(row === y && border?.top && !strokes?.top) ||
				(row === y + height - 1 && border?.bottom && !strokes?.bottom) ||
				(col === x && border?.left && !strokes?.left) ||
				(col === x + width - 1 && border?.right && !strokes?.right);
			if (translucent && !stroked && tintCell(context, row, col, background)) {
				continue;
			}
			setCell(context, row, col, " ", style);
		}
	}
}

export function drawText(
	context: CellContext,
	text: string,
	x: number,
	y: number,
	style?: CellStyle,
): void {
	if (style?.invisible) {
		return;
	}
	let currentX = x;
	const end = context.cols - context.columnOffset;

	if (PRINTABLE_ASCII.test(text)) {
		for (let i = 0; i < text.length; i++) {
			if (currentX + 1 > end) {
				break;
			}
			setCell(context, y, currentX, text[i], style);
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

		const width = context.grid.clusterWidths.measure(char);

		// A soft hyphen or a lone format character has no width and takes
		// no cell. A cell holding one would send every walk over the row
		// backwards.
		if (width === 0) {
			continue;
		}
		if (currentX + width > end) {
			break;
		}

		setCell(
			context,
			y,
			currentX,
			char.length > 1 ? getCellText(char) : char,
			style,
		);
		currentX += width;
	}
}

/** One character at (x, y), in the `width` cells it already has there. */
export function drawCharacter(
	context: CellContext,
	text: string,
	x: number,
	y: number,
	width: number,
	style: CellStyle,
): void {
	const index = getGuardedWriteIndex(context, y, x);
	const char = getGraphemes(text)[0];
	if (index >= 0 && !isUnwritable(char.codePointAt(0)!)) {
		context.grid.setCell(index, getCellText(char), style, undefined, width);
	}
}

// The most rows renderANSI() writes, far past any page meant to be read
// in a terminal, and the rows it paints at a time.
const MAX_STATIC_ROWS = 100000;
const STATIC_BAND_ROWS = 1000;

/**
 * Another grid's cells with its top left at (x, y). An empty cell
 * leaves what is under it, one with no background takes the
 * background under it, and one in the default foreground takes
 * `fallback.fg`. A glyph narrower here than in its own grid leaves
 * blanks in its colors.
 */
export function drawGrid(
	context: CellContext,
	source: CellGrid,
	x: number,
	y: number,
	fallback?: CellStyle,
): void {
	const grid = context.grid;
	const fg = (fallback?.fg ?? 0) & COLOR_MASK;
	const sameWidths = source.clusterWidths === grid.clusterWidths;
	for (let row = 0; row < source.rows; row++) {
		let covered = 0;
		for (let col = 0; col < source.cols; col++) {
			const from = row * source.cols + col;
			if (col < covered || source.cluster[from] === 0) {
				continue;
			}
			const index = getGuardedWriteIndex(context, y + row, x + col);
			if (index < 0) {
				continue;
			}
			const under = grid.cluster[index] !== 0 ? grid.bg[index] : 0;
			if (sameWidths) {
				setFrom(grid, index, source, from);
			} else {
				setMeasured(grid, index, source, from);
			}
			const width = widthAt(grid, index);
			settleWide(grid, index, width);
			covered = col + width;
			const end = col + widthAt(source, from);
			for (let left = covered; left < end; left++) {
				const blank = getGuardedWriteIndex(context, y + row, x + left);
				if (blank >= 0) {
					const below = grid.cluster[blank] !== 0 ? grid.bg[blank] : 0;
					setBlank(grid, blank);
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

export function drawDecoration(
	context: CellContext,
	x: number,
	y: number,
	width: number,
	style: CellStyle,
): void {
	// An edge across existing glyphs, which drawText cannot draw because it
	// overwrites. The style's fg is the row's default. A cell with its own
	// (::selection, ::placeholder, an authored color) keeps it.
	const grid = context.grid;
	const edgeBit =
		(style.underline ? ATTR.Underline : 0) |
		(style.overline ? ATTR.Overline : 0);
	if (edgeBit === 0) {
		return;
	}
	for (let col = x; col < x + width; col++) {
		const index = getGuardedWriteIndex(context, y, col);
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
			if (grid.cluster[index] === 0x20 && (grid.fg[index] & COLOR_MASK) === 0) {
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

export function drawLine(
	context: CellContext,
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
		? {fg: line.color}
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
		const firstCol = Math.max(a, -context.columnOffset);
		const lastCol = Math.min(b, context.cols - 1 - context.columnOffset);
		for (let col = firstCol; col <= lastCol; col++) {
			let toRight = col < b || capB === "square" ? bits : 0;
			let toLeft = col > a || capA === "square" ? bits : 0;
			if (col === a && capA === "round") {
				toRight |= rounded;
			}
			if (col === b && capB === "round") {
				toLeft |= rounded;
			}
			setBorderCell(
				context,
				col,
				y1,
				(toRight << BORDER_SHIFT.Right) | (toLeft << BORDER_SHIFT.Left),
				style,
				line.blankOnly,
			);
		}
	} else {
		const a = Math.min(y1, y2);
		const b = Math.max(y1, y2) - 1;
		const capA = y1 <= y2 ? line.startCap : line.endCap;
		const capB = y1 <= y2 ? line.endCap : line.startCap;
		// Rows outside the band can't be written, so skip them up front.
		const firstRow = Math.max(a, context.bandTop - context.viewportOffset);
		const lastRow = Math.min(
			b,
			context.bandBottom - 1 - context.viewportOffset,
		);
		for (let row = firstRow; row <= lastRow; row++) {
			let down = row < b || capB === "square" ? bits : 0;
			let up = row > a || capA === "square" ? bits : 0;
			if (row === a && capA === "round") {
				down |= rounded;
			}
			if (row === b && capB === "round") {
				up |= rounded;
			}
			setBorderCell(
				context,
				x1,
				row,
				(down << BORDER_SHIFT.Bottom) | (up << BORDER_SHIFT.Top),
				style,
			);
		}
	}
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

export function drawBox(
	context: CellContext,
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
		drawLine(context, x, y, x, b + 1, {
			...sides.left,
			startCap: cap(sides.top, sides.topLeft),
			endCap: cap(sides.bottom, sides.bottomLeft),
		});
	}
	if (sides.right) {
		drawLine(context, r, y, r, b + 1, {
			...sides.right,
			startCap: cap(sides.top, sides.topRight),
			endCap: cap(sides.bottom, sides.bottomRight),
		});
	}
	if (sides.top) {
		drawLine(context, x, y, r + 1, y, {
			...sides.top,
			startCap: cap(sides.left, sides.topLeft),
			endCap: cap(sides.right, sides.topRight),
		});
	}
	// A 1-row box's bottom shares the top's row, and the top already drew
	// it.
	if (sides.bottom && !(b === y && sides.top)) {
		drawLine(context, x, b, r + 1, b, {
			...sides.bottom,
			startCap: cap(sides.left, sides.bottomLeft),
			endCap: cap(sides.right, sides.bottomRight),
		});
	}
}

function inClip(context: CellContext, row: number, col: number): boolean {
	if (!context.clipRect) {
		return true;
	}
	const {left, top, right, bottom} = context.clipRect;
	return col >= left && col < right && row >= top && row < bottom;
}

function getGuardedWriteIndex(
	context: CellContext,
	row: number,
	col: number,
): number {
	const terminalRow = row + context.viewportOffset;
	const terminalCol = col + context.columnOffset;
	if (
		terminalRow < context.bandTop ||
		terminalRow >= context.bandBottom ||
		terminalCol < 0 ||
		terminalCol >= context.cols
	) {
		return -1;
	}
	if (!inClip(context, row, col)) {
		return -1;
	}
	return terminalRow * context.cols + terminalCol;
}

function setCell(
	context: CellContext,
	row: number,
	col: number,
	char: string,
	style?: CellStyle,
): void {
	const index = getGuardedWriteIndex(context, row, col);
	if (index < 0) {
		return;
	}

	const grid = context.grid;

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
		bgColor = blendOntoCell(context, index, style.bg);
	}

	grid.setCell(
		index,
		char,
		inverted ? {...style, inverse: true} : style,
		bgColor,
	);
}

// A translucent color over what the cell already shows, or over the
// terminal's background where nothing is painted. A terminal that has not
// said what its background is keeps it for a faint tint, and takes the
// color for a strong one.
function blendOntoCell(
	context: CellContext,
	index: number,
	color: number,
): number {
	const grid = context.grid;
	const under = grid.cluster[index] !== 0 ? grid.bg[index] : 0;
	if (under !== 0) {
		return blendColor(color, under);
	}
	if (context.backdrop !== null) {
		return blendColor(color, context.backdrop);
	}
	return getColorAlpha(color) < 0.5 ? 0 : color & COLOR_MASK;
}

// Lays a translucent color over a cell and the glyph in it. False where
// there is no glyph to keep, or the colors to blend with are not known.
function tintCell(
	context: CellContext,
	row: number,
	col: number,
	color: number,
): boolean {
	const index = getGuardedWriteIndex(context, row, col);
	if (index < 0) {
		return true;
	}
	const grid = context.grid;
	const cluster = grid.cluster[index];
	// An image's placeholder names the image in its color.
	if (cluster === 0 || isPlaceholderChar(cluster)) {
		return false;
	}
	const under = grid.bg[index] || context.backdrop;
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

function getContrastingColor(color: number): number {
	const luma =
		((color >> 16) & 0xff) * 0.299 +
		((color >> 8) & 0xff) * 0.587 +
		(color & 0xff) * 0.114;
	return toCellColor(luma < 128 ? 0xffffff : 0);
}

function setBorderCell(
	context: CellContext,
	x: number,
	y: number,
	borderEncoding: number,
	style?: CellStyle,
	blankOnly = false,
): void {
	// A box whose extent touches an exposed row still stamps its whole
	// outline. The gate drops the strokes on carried-over rows (a top border
	// row carrying a legend, say), which keep what the seeded grid holds.
	const index = getGuardedWriteIndex(context, y, x);
	if (index < 0) {
		return;
	}

	const grid = context.grid;
	if (blankOnly && grid.cluster[index] !== 0x20 && grid.cluster[index] !== 0) {
		return;
	}

	// Two boxes sharing a cell union their edges, so a shared wall becomes a
	// tee or a cross rather than the later box's corner. A box in another
	// layer covers the cell instead.
	const existing = grid.border[index];
	const layers = context.layers;
	grid.setBorderCell(
		index,
		grid.cluster[index] !== 0 &&
			existing > 0 &&
			(layers === null || layers[index] === context.layer)
			? meetEdges(existing, borderEncoding)
			: borderEncoding,
		style,
	);
	if (layers !== null) {
		layers[index] = context.layer;
	}
}

// A style change's escape follows from the two cells' colors and
// attributes alone, so each writer keeps the ones it wrote, by the
// foreground written, the background written, and the attributes. A
// color is the color, or one of these.
const UNCHANGED = -1;
const TO_DEFAULT = -2;
// The style attributes fit below the width's bits, so the new and the
// old pack into one key.
const ATTR_KEY = 1 << ATTR.WidthShift;
const KEPT_ESCAPES = 4096;

function getStyleDiff(
	grid: CellGrid,
	index: number,
	prev: number,
	writer: FrameWriter,
): void {
	const fg = grid.fg[index];
	const bg = grid.bg[index];
	const attrs = grid.attrs[index] & ATTR.StyleMask;

	if (prev < 0) {
		const fgCode = fg === 0 ? UNCHANGED : fg;
		const bgCode = bg === 0 ? UNCHANGED : bg;
		const attrKey = 1 + attrs * ATTR_KEY;
		if (writeKnownStyle(writer, fgCode, bgCode, attrKey)) {
			return;
		}
		writeStyle(writer, fgCode, bgCode, attrKey, {
			fg: fg === 0 ? undefined : fg,
			bg: bg === 0 ? undefined : bg,
			attributes: getChangedAttributes(attrs, 0),
			underline: getUnderline(attrs) === "none"
				? undefined
				: getUnderline(attrs),
		});
		return;
	}

	const prevFg = grid.fg[prev];
	const prevBg = grid.bg[prev];
	const prevAttrs = grid.attrs[prev] & ATTR.StyleMask;

	if (
		fg === prevFg &&
		bg === prevBg &&
		attrs === prevAttrs &&
		grid.border[index] === grid.border[prev]
	) {
		return;
	}

	// Everything back to the terminal's own defaults is one code, not nine.
	// Two cells that are both already default differ only in a border
	// encoding, which the glyph carries rather than the SGR.
	const wasDefault = prevFg === 0 && prevBg === 0 && prevAttrs === 0;
	if (fg === 0 && bg === 0 && attrs === 0) {
		if (!wasDefault) {
			writer.resetStyle();
		}
		return;
	}

	// A color moves with its attribute group, so a run of identically
	// styled cells emits nothing at all.
	const fgChanged =
		fg !== prevFg || (attrs & ATTR.FGGroup) !== (prevAttrs & ATTR.FGGroup);
	const bgChanged =
		bg !== prevBg || (attrs & ATTR.BGGroup) !== (prevAttrs & ATTR.BGGroup);

	const fgCode = fgChanged ? fg === 0 ? TO_DEFAULT : fg : UNCHANGED;
	const bgCode = bgChanged ? bg === 0 ? TO_DEFAULT : bg : UNCHANGED;
	const attrKey = fgChanged || bgChanged ? 1 + attrs * ATTR_KEY + prevAttrs : 0;
	if (writeKnownStyle(writer, fgCode, bgCode, attrKey)) {
		return;
	}
	const run: StyleSpan = {};
	if (fgChanged) {
		run.fg = fg === 0 ? null : fg;
	}
	if (bgChanged) {
		run.bg = bg === 0 ? null : bg;
	}
	if (fgChanged || bgChanged) {
		run.attributes = getChangedAttributes(attrs, prevAttrs);
		if (getUnderline(attrs) !== getUnderline(prevAttrs)) {
			run.underline = getUnderline(attrs);
		}
	}
	writeStyle(writer, fgCode, bgCode, attrKey, run);
}

function writeKnownStyle(
	writer: FrameWriter,
	fgCode: number,
	bgCode: number,
	attrKey: number,
): boolean {
	const byAttrs = writer.escapes.get(fgCode)?.get(bgCode);
	const escape = byAttrs === undefined ? undefined : byAttrs.get(attrKey);
	if (escape === undefined) {
		return false;
	}
	writer.out += escape;
	return true;
}

function writeStyle(
	writer: FrameWriter,
	fgCode: number,
	bgCode: number,
	attrKey: number,
	run: StyleSpan,
): void {
	const escape = createStyleEscape(run, writer.colorDepth);
	if (writer.escapeCount >= KEPT_ESCAPES) {
		writer.escapes.clear();
		writer.escapeCount = 0;
	}
	let byBg = writer.escapes.get(fgCode);
	if (byBg === undefined) {
		byBg = new Map();
		writer.escapes.set(fgCode, byBg);
	}
	let byAttrs = byBg.get(bgCode);
	if (byAttrs === undefined) {
		byAttrs = new Map();
		byBg.set(bgCode, byAttrs);
	}
	byAttrs.set(attrKey, escape);
	writer.escapeCount++;
	writer.out += escape;
}

function getUnderline(attrs: number): UnderlineStyle {
	if (!(attrs & ATTR.Underline)) {
		return "none";
	}
	return attrs & ATTR.DoubleUnderline ? "double" : "single";
}

function getChangedAttributes(
	attrs: number,
	prevAttrs: number,
): StyleAttributes {
	const changed: StyleAttributes = {};
	const flag = (bit: number, name: StyleAttribute) => {
		if ((attrs & bit) !== (prevAttrs & bit)) {
			changed[name] = (attrs & bit) !== 0;
		}
	};

	flag(ATTR.Bold, "bold");
	flag(ATTR.Dim, "dim");
	flag(ATTR.Italic, "italic");
	flag(ATTR.Blink, "blink");
	flag(ATTR.Inverse, "inverse");
	flag(ATTR.Strikethrough, "strikethrough");
	flag(ATTR.Overline, "overline");
	// Turning either of bold and dim off turns both off, so the other is
	// stated again, on if it stays on.
	if ((prevAttrs & ~attrs & (ATTR.Bold | ATTR.Dim)) !== 0) {
		changed.bold = (attrs & ATTR.Bold) !== 0;
		changed.dim = (attrs & ATTR.Dim) !== 0;
	}
	return changed;
}

// A frame that starts at a row it named and ends on the screen moves
// down by cursor-down or to the cell outright, whichever is shorter than
// a newline per row. A newline is what scrolls rows past the bottom into
// view, so a frame that may reach below the screen moves by newlines.
// `startRow` is the screen row the frame starts at, or -1 for one that
// may reach below.
function moveCursor(
	writer: FrameWriter,
	currentRow: number,
	currentCol: number,
	targetRow: number,
	targetCol: number,
	startRow: number,
): string {
	const rowDiff = targetRow - currentRow;

	if (rowDiff < 0) {
		throw new Error(
			`Trying to move up from row ${currentRow} to ${targetRow} - this should never happen in row-major processing`,
		);
	}
	if (targetCol < currentCol && rowDiff === 0) {
		throw new Error(
			`Trying to move left from col ${currentCol} to ${targetCol} in row ${currentRow} - this should never happen`,
		);
	}

	if (rowDiff > 0) {
		if (startRow < 0 || rowDiff <= 2) {
			writer.newLine(rowDiff);
		} else {
			writer.carriageReturn().cursorDown(rowDiff);
		}
		if (targetCol > 0) {
			writer.cursorForward(targetCol);
		}
		const relative = writer.take();
		if (startRow < 0) {
			return relative;
		}
		const absolute = writer
			.cursorTo(startRow + targetRow + 1, targetCol + 1)
			.take();
		return absolute.length < relative.length ? absolute : relative;
	}
	if (targetCol === currentCol) {
		return "";
	}
	if (targetCol === 0) {
		return writer.carriageReturn().take();
	}
	return writer.cursorForward(targetCol - currentCol).take();
}

// The widest advance a probe's reply is believed to describe.
const PROBE_RESIDUE_COLUMNS = 4;

function safeProbeCell(grid: CellGrid): {row: number; col: number} | null {
	// Only the first painted row can hide a probe. Emission never moves the
	// cursor back up, so content could not paint over probes on a later row.
	const {rows, cols, cluster, border} = grid;
	if (cols <= PROBE_RESIDUE_COLUMNS) {
		return null;
	}

	for (let row = 0; row < rows; row++) {
		const rowStart = row * cols;
		let spanStart = -1;
		let col = 0;
		let rowHasContent = false;

		while (col < cols) {
			const index = rowStart + col;
			if (cluster[index] === 0) {
				spanStart = -1;
				col++;
				continue;
			}
			rowHasContent = true;
			if (spanStart < 0) {
				spanStart = col;
			}
			// A wide glyph covers its continuation column too, which the grid
			// leaves empty. The span runs on across it.
			col += border[index] > 0 ? 1 : Math.max(1, widthAt(grid, index));
			if (
				col - spanStart >= PROBE_RESIDUE_COLUMNS &&
				spanStart + PROBE_RESIDUE_COLUMNS < cols
			) {
				return {row, col: spanStart};
			}
		}

		if (rowHasContent) {
			return null;
		}
	}

	return null;
}

// Clusters the margin has deferred are probed off to the side, before
// the frame paints anything. The probes go to cells the first painted
// row covers, and that row's own content lands on top of them in this
// same write, so nothing of them is ever on screen.
function probeDeferred(
	grid: CellGrid,
	writer: FrameWriter,
	measurer: Exchange,
	startRow: number,
): {output: string; row: number; run: number} | null {
	const cell = safeProbeCell(grid);
	if (cell === null) {
		return null;
	}
	let output = moveCursor(writer, 0, 0, cell.row, 0, startRow);
	let run = 0;
	// probe() takes the cluster out of the set being iterated.
	for (const cluster of [...measurer.deferredWidths()]) {
		writer.carriageReturn();
		if (cell.col > 0) {
			writer.cursorForward(cell.col);
		}
		// Each probe is reached by naming its column outright, so
		// no probed glyph's advance carries into the next.
		run++;
		output +=
			writer.text(cluster).take() +
			measurer.probeWidth(
				cluster,
				run,
				cell.col,
				grid.clusterWidths.measure(cluster),
			);
	}
	output += writer.carriageReturn().take();
	return {output, row: cell.row, run: run + 1};
}

let plainCodes = new Uint16Array(0);

function reachRows(rows: RowFlags, length: number): void {
	if (length > rows.flags.length) {
		const grown = new Uint8Array(Math.max(length, rows.flags.length * 2));
		grown.set(rows.flags);
		rows.flags = grown;
	}
}

/** The rows a frame has painted content on, a byte each. */
class RowFlags {
	flags: Uint8Array;

	constructor() {
		this.flags = new Uint8Array(64);
	}

	has(row: number): boolean {
		return row < this.flags.length && this.flags[row] !== 0;
	}

	add(row: number): void {
		reachRows(this, row + 1);
		this.flags[row] = 1;
	}

	delete(row: number): void {
		if (row < this.flags.length) {
			this.flags[row] = 0;
		}
	}

	clear(): void {
		this.flags.fill(0);
	}

	// One past the last row painted, or 0.
	end(): number {
		for (let row = this.flags.length - 1; row >= 0; row--) {
			if (this.flags[row] !== 0) {
				return row + 1;
			}
		}
		return 0;
	}

	// The rows from `top` to `end` move up by `delta`, down for a negative
	// one, and those it moves out of that band are dropped. The rows
	// outside it stay.
	shift(top: number, end: number, delta: number): void {
		if (top >= end) {
			return;
		}
		reachRows(this, end);
		const flags = this.flags;
		const stop = end;
		const count = Math.abs(delta);
		if (count >= stop - top) {
			flags.fill(0, top, stop);
		} else if (delta > 0) {
			flags.copyWithin(top, top + count, stop);
			flags.fill(0, stop - count, stop);
		} else {
			flags.copyWithin(top + count, top, stop - count);
			flags.fill(0, top, top + count);
		}
	}
}

function generateANSI(
	grid: CellGrid,
	writer: FrameWriter,
	renderedLines: RowFlags,
	startRow: number,
	measurer?: Exchange,
): string {
	const {rows, cols, cluster, border} = grid;

	let output = "";
	// The printable ASCII cells since the last escape, as codes, made one
	// string when anything else is written rather than a string a cell.
	let plain = 0;
	if (plainCodes.length < cols) {
		plainCodes = new Uint16Array(cols);
	}
	let cursorRow = 0;
	let cursorCol = 0;
	let prevIndex = -1;

	// The first column after the glyph last emitted on this row, when
	// that glyph is wider than one cell. A cell written inside the span (a
	// selection or caret measured off a cluster boundary) cannot be
	// reached without moving the cursor back, so it is not emitted.
	let coveredUntil = -1;

	// The emission run the cursor is in (every move ends one), and how many
	// unmeasured clusters this row has painted. Each can carry the real
	// cursor a column either side of the predicted one.
	let run = 0;
	let unknownInRow: number;

	if (measurer !== undefined && measurer.deferredWidths().size > 0) {
		const probes = probeDeferred(grid, writer, measurer, startRow);
		if (probes !== null) {
			output = probes.output;
			cursorRow = probes.row;
			run = probes.run;
		}
	}

	for (let row = 0; row < rows; row++) {
		const rowStart = row * cols;
		let rowHasContent = false;
		let rowHasANSI = false;
		let isFirstRenderOfLine = false;
		unknownInRow = 0;

		for (let col = 0; col < cols; col++) {
			if (cluster[rowStart + col] !== 0) {
				rowHasContent = true;
				break;
			}
		}

		if (rowHasContent) {
			isFirstRenderOfLine = !renderedLines.has(row);
			if (isFirstRenderOfLine) {
				renderedLines.add(row);
			}
		}

		for (let col = 0; col < cols; col++) {
			const index = rowStart + col;

			if (cluster[index] === 0) {
				continue;
			}

			if (row === cursorRow && col < coveredUntil) {
				continue;
			}

			if (row !== cursorRow || col !== cursorCol) {
				output = takePlain(output, plain);
				plain = 0;
				const moveSeq = moveCursor(
					writer,
					cursorRow,
					cursorCol,
					row,
					col,
					startRow,
				);
				output += moveSeq;
				cursorRow = row;
				cursorCol = col;
				// A carriage return or a move to a cell puts the cursor in a
				// column named absolutely, so whatever the glyphs before it
				// really did stops mattering and a new run begins. A bare
				// cursor-forward does not. It steps from wherever the cursor
				// actually is, carrying any divergence with it, and the run
				// continues.
				if (
					measurer !== undefined &&
					(moveSeq.includes("\r") || moveSeq.endsWith("H"))
				) {
					run++;
				}
			}

			if (isFirstRenderOfLine) {
				output = takePlain(output, plain);
				plain = 0;
				output += writer.carriageReturn().eraseToLineEnd().take();
				if (col > 0) {
					output += writer.cursorForward(col).take();
				}
				cursorCol = col;
				isFirstRenderOfLine = false;
				if (measurer !== undefined) {
					run++;
				}
			}

			getStyleDiff(grid, index, prevIndex, writer);
			const styleSeq = writer.take();
			if (styleSeq !== "") {
				output = takePlain(output, plain);
				plain = 0;
				output += styleSeq;
				rowHasANSI = true;
			}

			const encoding = border[index];
			const code = cluster[index];
			let glyph: string;
			if (encoding === 0 && code >= 0x20 && code <= 0x7e) {
				plainCodes[plain++] = code;
				glyph = "";
			} else {
				output = takePlain(output, plain);
				plain = 0;
				glyph = encoding > 0 ? getBorderChar(encoding) : decodeGrapheme(code);
				output += writer.text(glyph).take();
			}

			const width = widthAt(grid, index);

			// Only clusters terminals disagree about are probed. The char test
			// keeps ASCII and image placeholders, which a terminal that draws
			// them draws in one cell, from reaching isWidthUncertain, and a
			// border glyph is a character this engine chose.
			if (measurer !== undefined && encoding === 0) {
				if (
					(code > 0x7e || code < 0x20) &&
					!isPlaceholderChar(code) &&
					isWidthUncertain(glyph) &&
					measurer.wantsWidth(glyph)
				) {
					// Near the right margin the reply is unreadable. A glyph
					// that reaches the last column leaves the cursor there with
					// wrap pending rather than past it, and the reply reports
					// the same column for two different advances. The room to
					// leave is the widest advance a cluster can plausibly have,
					// plus what the unmeasured clusters already on this row may
					// have pushed the real cursor past the predicted one.
					//
					// Defer instead. The cluster keeps its place in line and
					// gets measured wherever it next appears with room, or, if
					// it never has room, among a later frame's probes.
					if (col + PROBE_RESIDUE_COLUMNS + 2 * unknownInRow < cols) {
						output += measurer.probeWidth(glyph, run, col, width);
					} else {
						measurer.deferWidth(glyph);
					}
					unknownInRow++;
				}
			}

			cursorCol += width;
			prevIndex = index;
			coveredUntil = width > 1 ? col + width : -1;
		}

		if (rowHasContent) {
			prevIndex = -1;
			if (rowHasANSI) {
				output = takePlain(output, plain);
				plain = 0;
				output += writer.resetStyle().take();
			}
		}
	}

	// Never a trailing newline. The frame is repainted in place, and one
	// line feed per render would scroll the launching prompt up a row each
	// time.
	return takePlain(output, plain);
}

function takePlain(output: string, plain: number): string {
	return plain === 0
		? output
		: output +
			String.fromCharCode.apply(
				null,
				plainCodes.subarray(0, plain) as unknown as number[],
			);
}

interface FrameJournal {
	readonly dirty: boolean;
	readonly frameScroll: number;
	readonly needsRepaint: boolean;
}

// What a cell measures in pixels until the terminal says, and for good
// when it cannot, as through a pipe. Most fonts run about twice as tall
// as wide at any size.
const GUESSED_CELL_PIXELS: Readonly<{width: number; height: number}> = {
	width: 8,
	height: 16,
};

export class Framebuffer {
	prev: CellGrid | null;
	// The previous frame's borders before they were joined, and where it
	// was painted from, so a frame that repaints some rows starts from it.
	prevBorders: Uint32Array | null;
	// Which layer stroked each border of the frame last painted.
	layers: Uint32Array | null;
	prevFrame: {
		offset: number;
		cursorRow: number | undefined;
		caret: Caret | null;
	} | null;

	// The dropped grid, reused by the next frame of the same size.
	spare: CellGrid | null;
	// Which rows a partial frame left as they were, a flag a row, reused by
	// the next partial frame as tall.
	unchangedRows: Uint8Array | null;
	diff: CellGrid | null;
	pendingEnd: (() => string) | null;
	renderedLines: RowFlags;
	prevContentHeight: number;
	// Where the last frame parked the cursor, in buffer coordinates. The
	// resize re-anchor derives the frame's new top row from the cursor's
	// post-rewrap position minus the wrapped rows above this park point.
	park: {row: number; col: number};
	lastCaretVisible: boolean;
	// How the last frame's caret asked the cursor to be drawn, while one
	// was visible.
	lastCaretShape: number;
	lastCaretColor: number | null;
	hasSavedCursor: boolean;
	needsFullClear: boolean;
	needsScreenReset: boolean;
	// Probes are waiting. The next flush re-emits the first contentful row
	// as their cover even if nothing changed.
	probesWaiting: boolean;
	// Null for a headless render.
	exchange: Exchange | null;
	resetAtRow: number;
	rowCount: number;
	colCount: number;
	scrollRow: number;
	scrollCol: number;
	documentTopRow: number;
	cellSize: {width: number; height: number};
	// Device pixels a CSS pixel, from the width of the reported cell.
	pixelRatio: number | null;
	writer: FrameWriter;
	clusterWidths: ClusterWidths;
	frameScroll: number;
	dirty: boolean;
	// Whether the next frame repaints every row, because something changed
	// that names no rows of its own.
	wholeDamage: boolean;
	// The images sent in the kitty graphics protocol, once the terminal is
	// known to draw them.
	graphics: KittyImages | null;

	constructor(
		rows: number,
		cols: number,
		colorDepth: ColorDepth = "rgb",
		clusterWidths = TABLE_WIDTHS,
	) {
		this.clusterWidths = clusterWidths;
		this.probesWaiting = false;
		this.exchange = null;
		this.prev = null;
		this.prevBorders = null;
		this.layers = null;
		this.prevFrame = null;
		this.spare = null;
		this.unchangedRows = null;
		this.diff = null;
		this.pendingEnd = null;
		this.renderedLines = new RowFlags();
		this.prevContentHeight = 0;
		this.park = {row: 0, col: 0};
		this.lastCaretVisible = false;
		this.lastCaretShape = 0;
		this.lastCaretColor = null;
		this.hasSavedCursor = false;
		this.needsFullClear = false;
		this.needsScreenReset = false;
		this.resetAtRow = 0;
		this.rowCount = rows;
		this.colCount = cols;
		this.scrollRow = 0;
		this.scrollCol = 0;
		this.documentTopRow = 0;
		this.cellSize = {...GUESSED_CELL_PIXELS};
		this.pixelRatio = null;
		this.frameScroll = 0;
		this.dirty = true;
		this.wholeDamage = true;
		this.graphics = null;
		this.writer = new FrameWriter(colorDepth);
	}

	/** Width probes go out over the exchange, once there is one. */
	set measurer(exchange: Exchange) {
		this.exchange = exchange;
	}

	get rows(): number {
		return this.rowCount;
	}

	get cols(): number {
		return this.colCount;
	}

	get scrollTop(): number {
		return this.scrollRow;
	}

	get scrollLeft(): number {
		return this.scrollCol;
	}

	/** Whether the last frame parked the real cursor on a caret. */
	get caretVisible(): boolean {
		return this.lastCaretVisible;
	}

	get journal(): FrameJournal {
		return {
			dirty: this.dirty,
			frameScroll: this.frameScroll,
			needsRepaint:
				this.needsScreenReset || this.needsFullClear || this.probesWaiting,
		};
	}

	/** The colors the terminal draws: true color, 256 or 8. */
	get colorDepth(): ColorDepth {
		return this.writer.colorDepth;
	}

	/** Device pixels a CSS pixel, 1 until the terminal reports a cell. */
	get devicePixelRatio(): number {
		return this.pixelRatio ?? 1;
	}

	/** One cell in terminal pixels. */
	get cellPixels(): {width: number; height: number} {
		return this.cellSize;
	}

	get documentTop(): number {
		return this.documentTopRow;
	}

	set documentTop(row: number) {
		this.documentTopRow = row;
	}

	/**
	 * A static rendering painted apart from the live frame, whose pending
	 * scroll and repaint it leaves as they were. A file wants a bare
	 * newline. A terminal wants CRLF: a lone LF moves the cursor down
	 * without returning it to column 0, so the lines would staircase.
	 */
	renderStatic(
		rows: number,
		lineEnding: "\n" | "\r\n",
		paint: (context: CellContext) => void,
	): string {
		rows = Math.min(rows, MAX_STATIC_ROWS);
		if (rows <= 0) {
			return "";
		}
		// Painted a band at a time, so a page as tall as it likes never
		// needs a grid of all its rows at once.
		const cols = this.colCount;
		const lines: string[] = [];
		for (let top = 0; top < rows; top += STATIC_BAND_ROWS) {
			// With the row on each side of it, which its borders can join.
			const from = Math.max(0, top - 1);
			const end = Math.min(rows, top + STATIC_BAND_ROWS);
			const height = Math.min(rows, end + 1) - from;
			const grid = new CellGrid(height, cols, this.clusterWidths);
			const context = new CellContext(grid, height, cols, -from);
			context.layers = new Uint32Array(height * cols);
			paint(context);
			settleGlyphs(grid);
			joinTouchingBorders(grid, undefined, null, null, context.layers);
			for (let row = top; row < end; row++) {
				lines.push(getGridLine(grid, row - from, this.writer));
			}
		}
		return lines.join(lineEnding) + lineEnding;
	}
}

export function resize(
	framebuffer: Framebuffer,
	rows: number,
	cols: number,
): void {
	framebuffer.rowCount = rows;
	framebuffer.colCount = cols;
}

export function rebind(framebuffer: Framebuffer, colorDepth: ColorDepth): void {
	framebuffer.writer = new FrameWriter(colorDepth);
}

export function scrollTo(framebuffer: Framebuffer, row: number): void {
	const next = Math.max(0, row);
	framebuffer.frameScroll += next - framebuffer.scrollRow;
	framebuffer.scrollRow = next;
}

/** Scrolls sideways. No terminal shifts columns, so every row is repainted. */
export function scrollSideways(framebuffer: Framebuffer, col: number): void {
	const next = Math.max(0, col);
	if (next !== framebuffer.scrollCol) {
		framebuffer.scrollCol = next;
		invalidate(framebuffer);
	}
}

// Terminals report no pixel ratio, and a cell's pixels cannot tell a
// small font on a dense screen from a large one on a plain screen. So a
// cell is taken to be this many CSS pixels wide, as a character of 16px
// text is, and the ratio is what that leaves.
const CELL_CSS_WIDTH = 8;

/**
 * XTWINOPS answered. Whatever was painted against the guess repaints.
 * Whether the size changed, which images sized from it need to know.
 */
export function adoptCellPixels(
	framebuffer: Framebuffer,
	width: number,
	height: number,
): boolean {
	const cell = framebuffer.cellSize;
	framebuffer.pixelRatio = width / CELL_CSS_WIDTH;
	if (cell.width === width && cell.height === height) {
		return false;
	}
	framebuffer.cellSize = {width, height};
	invalidate(framebuffer);
	return true;
}

export function invalidate(framebuffer: Framebuffer): void {
	framebuffer.dirty = true;
	framebuffer.wholeDamage = true;
}

/** A frame is wanted, and whoever asks names the rows it changed. */
export function requestFrame(framebuffer: Framebuffer): void {
	framebuffer.dirty = true;
}

/**
 * Whether shifting the whole width of rows `[top, end)` by `delta` costs
 * less than repainting the columns `[left, right)` that scrolled. The
 * shift drags the cells beside those columns too, and the diff has to put
 * them back. Both costs are read from the previous frame: a cell costs
 * its glyph and each color it changes from its left neighbour, which is
 * what the diff writes.
 */
export function insetShiftPays(
	framebuffer: Framebuffer,
	{delta, top, end, left, right}: {
		delta: number;
		top: number;
		end: number;
		left: number;
		right: number;
	},
): boolean {
	const prev = framebuffer.prev;
	if (prev === null || prev.cols !== framebuffer.colCount) {
		return false;
	}
	const cols = prev.cols;
	const cost = (index: number, col: number): number =>
		1 +
		(col > 0 && prev.fg[index] !== prev.fg[index - 1] ? 16 : 0) +
		(col > 0 && prev.bg[index] !== prev.bg[index - 1] ? 16 : 0);
	const bandEnd = Math.min(end, prev.rows);
	let beside = 0;
	let inside = 0;
	for (let row = top; row < bandEnd; row++) {
		const from = row + delta;
		const vacated = from < top || from >= bandEnd;
		for (let col = 0; col < cols; col++) {
			const index = row * cols + col;
			const source = from * cols + col;
			if (col < left || col >= right) {
				if (
					vacated
						? prev.cluster[index] !== 0
						: !equalCells(prev, index, prev, source)
				) {
					beside += cost(index, col);
				}
			} else if (!vacated && !equalCells(prev, index, prev, source)) {
				inside += cost(source, col);
			}
		}
	}
	return beside < inside;
}

// The rows the last frame takes once the terminal has rewrapped it, and how
// many of them are above the cursor. The resize re-anchor asks the terminal
// where the cursor is and subtracts those to find the frame's top row.
export function measureRewrap(
	framebuffer: Framebuffer,
	cols: number,
): {above: number; height: number} | null {
	const grid = framebuffer.prev;
	if (grid === null || framebuffer.prevContentHeight === 0 || cols <= 0) {
		return null;
	}
	const {row: parkRow, col: parkCol} = framebuffer.park;
	const rows = Math.min(framebuffer.prevContentHeight, grid.rows);
	let above = 0;
	let height = 0;
	for (let row = 0; row < rows; row++) {
		if (row === parkRow) {
			above = height;
		}
		height += Math.max(1, Math.ceil(getLineLength(grid, row) / cols));
	}
	if (parkRow >= rows) {
		above = height;
	}
	return {above: above + Math.floor(parkCol / cols), height};
}

export function replaced(framebuffer: Framebuffer, fromRow = 0): void {
	framebuffer.needsScreenReset = true;
	framebuffer.resetAtRow = Math.max(0, fromRow);
	framebuffer.hasSavedCursor = false;
	repaintAll(framebuffer);
}

export function scrolled(framebuffer: Framebuffer, rows: number): void {
	if (framebuffer.needsScreenReset && rows > 0) {
		framebuffer.resetAtRow = Math.max(0, framebuffer.resetAtRow - rows);
	}
}

export function flushProbes(framebuffer: Framebuffer): void {
	framebuffer.probesWaiting = true;
}

export function repaintAll(framebuffer: Framebuffer): void {
	// After a resize DECRC no longer points where the content began, so
	// the next frame homes, clears the visible screen (ED2, not ED3, which
	// leaves the scrollback alone) and reprints.
	framebuffer.spare = framebuffer.prev;
	framebuffer.prev = null;
	framebuffer.prevBorders = null;
	framebuffer.prevFrame = null;
	framebuffer.prevContentHeight = 0;
	framebuffer.needsFullClear = true;
	framebuffer.renderedLines.clear();
}

export function beginFrame(
	framebuffer: Framebuffer,
	{offset, cursorRow: cursorPosition, regionRows, delta = 0, shift, bands}: {
		/** Rows the document scroll has scrolled, negative downward. */
		offset: number;

		cursorRow?: number;

		/**
		 * Rows past the terminal's height are printed with newlines, which is
		 * what scrolls them into the scrollback where they stay readable (CSI n
		 * S discards them). Only the last `rows` of them are kept as the previous
		 * frame. They alone can still be redrawn.
		 */
		regionRows?: number;

		/** Rows the scroll moved since the last frame, positive downward. */
		delta?: number;

		/**
		 * The buffer rows `delta` moved, `[top, end)`. A scrolling element's
		 * port names its own rows here. The document scroll names none and takes the
		 * whole region, which is the rows a document scroll spans.
		 */
		shift?: {top: number; end: number};

		/**
		 * The buffer rows that changed, `[top, end)` each. The frame starts
		 * from the last one and repaints only these, when nothing moved the
		 * rest. Absent, every row repaints.
		 */
		bands?: Array<[number, number]>;
	},
): CellContext {
	const frameRows = Math.max(
		framebuffer.rowCount,
		regionRows ?? framebuffer.rowCount,
	);
	const overflowing = frameRows > framebuffer.rowCount;
	const cols = framebuffer.colCount;
	const next = takeGrid(framebuffer, frameRows, cols);

	const regionTop = cursorPosition ?? 0;
	const regionEnd = Math.min(
		regionRows ?? framebuffer.rowCount,
		framebuffer.rowCount,
	);
	const viewportTop = Math.max(0, shift ? shift.top : 0);
	const bandEnd = Math.min(
		framebuffer.prev?.rows ?? 0,
		shift ? shift.end : regionEnd - regionTop,
	);
	const scrolling =
		delta !== 0 &&
		// A shift of every row keeps none, and terminals refuse to scroll a
		// region of one.
		Math.abs(delta) < bandEnd - viewportTop &&
		framebuffer.prev !== null &&
		// A rigid transform only makes sense between grids of one width.
		framebuffer.prev.cols === cols &&
		!overflowing &&
		!framebuffer.needsScreenReset &&
		!framebuffer.needsFullClear &&
		cursorPosition !== undefined;
	const scrollPrefix = scrolling
		? shiftPrevious(framebuffer, delta, viewportTop, bandEnd, regionTop)
		: "";

	const prevFrame = framebuffer.prevFrame;
	const prevBorders = framebuffer.prevBorders;
	const partial =
		bands !== undefined &&
		framebuffer.prev !== null &&
		prevBorders !== null &&
		prevFrame !== null &&
		// A box's shift the terminal performed leaves the rest as it was,
		// which a frame given bands paints over.
		(delta === 0 ? !scrolling : scrolling && shift !== undefined) &&
		!overflowing &&
		framebuffer.prev.rows === frameRows &&
		framebuffer.prev.cols === cols &&
		prevFrame.offset === offset &&
		prevFrame.cursorRow === cursorPosition &&
		!framebuffer.needsScreenReset &&
		!framebuffer.needsFullClear &&
		!framebuffer.probesWaiting;

	const context = new CellContext(
		next,
		frameRows,
		cols,
		offset,
		-framebuffer.scrollCol,
	);
	context.backdrop = framebuffer.exchange?.terminalBackground ?? null;
	// Placeholders name their image in a 24-bit color, which a terminal
	// drawing fewer colors would change.
	context.graphics = framebuffer.colorDepth === "rgb"
		? framebuffer.graphics
		: null;
	let layers = framebuffer.layers;
	if (layers === null || layers.length !== frameRows * cols) {
		layers = new Uint32Array(frameRows * cols);
		framebuffer.layers = layers;
	}
	context.layers = layers;
	if (partial) {
		context.partial = true;
		const prev = framebuffer.prev!;
		next.cluster.set(prev.cluster);
		next.fg.set(prev.fg);
		next.bg.set(prev.bg);
		next.attrs.set(prev.attrs);
		next.border.set(prevBorders);
		context.bands = [];
		for (const [top, end] of bands) {
			const from = Math.max(0, top);
			const to = Math.min(frameRows, end);
			if (from < to) {
				clearRange(next, from * cols, to * cols);
				context.bands.push([from, to]);
			}
		}
	}
	framebuffer.pendingEnd = (): string => {
		const measurer =
			framebuffer.exchange !== null &&
			isProbingUseful(framebuffer.exchange)
				? framebuffer.exchange
				: undefined;
		// The frame is complete. Join the borders whose strokes touch, so
		// the diff below sees a junction appear even when only its
		// neighbour changed.
		// A frame painted over the last one changed only its bands, and the
		// rows beside them where borders join.
		const changedRows = partial
			? context.bands.map((band): [number, number] => [
				Math.max(0, band[0] - 1),
				Math.min(frameRows, band[1] + 1),
			])
			: undefined;
		settleGlyphs(next, changedRows);
		const painted = joinTouchingBorders(
			next,
			changedRows,
			partial ? framebuffer.prev!.border : null,
			framebuffer.prevBorders,
			layers,
		);
		let unchangedRows: Uint8Array | null = null;
		if (changedRows !== undefined) {
			unchangedRows = framebuffer.unchangedRows?.length === frameRows
				? framebuffer.unchangedRows
				: new Uint8Array(frameRows);
			framebuffer.unchangedRows = unchangedRows;
			unchangedRows.fill(1);
			for (let index = 0; index < changedRows.length; index++) {
				unchangedRows.fill(0, changedRows[index][0], changedRows[index][1]);
			}
		}

		// Build the diff. A frame taller than the terminal is a growth
		// frame. The rows below the fold have never been on screen, so
		// there is nothing to diff against. Print all of it.
		let diff = framebuffer.diff;
		if (diff === null || diff.rows !== frameRows || diff.cols !== cols) {
			diff = new CellGrid(frameRows, cols, framebuffer.clusterWidths);
			framebuffer.diff = diff;
		} else {
			clearGrid(diff);
		}

		const prev = framebuffer.prev;
		if (prev === null || overflowing) {
			copyGridFrom(diff, next, {to: 0, start: 0, end: frameRows * cols});
		} else {
			diffRows(framebuffer, prev, next, diff, unchangedRows);
		}

		// A reset frame redraws onto rows whose terminal content is
		// unknown, because the previous buffer was dropped. Every region
		// row must clear ITSELF. A row the new frame leaves blank gets a
		// seeded space so generateANSI emits its \r\e[K line like any
		// content row. Per-row erases instead of one ED from the home
		// position matter in tmux, which preserves a fully-erased screen by
		// pushing it into scrollback (the courtesy it extends to `clear`).
		// The ED archived a copy of the old frame into the scrollback on
		// every resize.
		const resetFrame =
			framebuffer.needsScreenReset || framebuffer.needsFullClear;
		if (resetFrame) {
			// Buffer rows are region-relative (the anchor row is where the
			// frame CUPs to). regionRows is a screen-absolute end. Seed
			// exactly the region's rows. Seeding further would count blank
			// screen rows as content and skew the park the resize re-anchor
			// measures from.
			const anchorRow = framebuffer.needsScreenReset
				? framebuffer.resetAtRow
				: (cursorPosition ?? 0);
			const regionHeight = (regionRows ?? framebuffer.rowCount) - anchorRow;
			const seedRows = Math.min(frameRows, framebuffer.rowCount, regionHeight);
			for (let row = 0; row < seedRows; row++) {
				const rowStart = row * cols;
				let empty = true;
				for (let col = 0; col < cols; col++) {
					if (diff.cluster[rowStart + col] !== 0) {
						empty = false;
						break;
					}
				}
				if (empty) {
					setBlank(diff, rowStart);
				}
			}
		}

		let hasContent = false;

		const diffCells = frameRows * cols;
		for (let index = 0; index < diffCells; index++) {
			if (diff.cluster[index] !== 0) {
				hasContent = true;
				break;
			}
		}

		// Waiting probes go only under cells this same write paints over.
		// A frame that diffs to nothing offers none, so the first
		// contentful row re-emits verbatim: identical cells, no erase, and
		// the probes go under them.
		if (framebuffer.probesWaiting) {
			framebuffer.probesWaiting = false;
			if (measurer !== undefined && !hasContent) {
				for (let row = 0; row < frameRows && !hasContent; row++) {
					const rowStart = row * cols;
					for (let col = 0; col < cols; col++) {
						const index = rowStart + col;
						if (next.cluster[index] !== 0) {
							setFrom(diff, index, next, index);
							hasContent = true;
						}
					}
				}
			}
		}

		// A caret appearing, moving, or disappearing must emit a frame even
		// when no cell changed. A blurred input leaves no visual diff, but
		// the real cursor is sitting visible at the stale caret until a
		// frame re-parks it.
		context.caret = keptCaret(context, prevFrame?.caret ?? null);
		const caret = context.caret;
		const caretBufferRow = caret === null ? null : caret.row + offset;
		const caretVisible =
			caret !== null &&
			caretBufferRow !== null &&
			caretBufferRow >= 0 &&
			caretBufferRow < framebuffer.rowCount &&
			caret.col >= 0 &&
			caret.col < framebuffer.colCount;
		const caretStateChanged =
			caretVisible !== framebuffer.lastCaretVisible ||
			(caretVisible &&
				(framebuffer.park.row !== caretBufferRow ||
					framebuffer.park.col !== caret.col));
		if (caretStateChanged) {
			hasContent = true;
		}
		framebuffer.lastCaretVisible = caretVisible;
		if (caretVisible) {
			framebuffer.lastCaretShape = caret.shape;
			framebuffer.lastCaretColor = caret.color;
		}

		if (scrolling) {
			hasContent = true;
		}
		// A repaint asked the screen to be cleared, and the frame that
		// answers it must be written even with nothing to draw. Leaving
		// fullscreen for an emptied document shows the rows the document
		// held before it went fullscreen until something erases them.
		if (framebuffer.needsFullClear) {
			hasContent = true;
		}

		const writer = framebuffer.writer;
		let prefix = scrollPrefix;
		let frameStartRow: number | undefined;
		if (hasContent) {
			if (framebuffer.needsScreenReset) {
				// After a resize the terminal rewrapped our frame and moved
				// the cursor where DECRC cannot find it. The row our
				// content starts at still holds, since what is above us
				// does not reflow-grow. No home and no ED. That would wipe
				// what is above us, and tmux archives a full-screen erase
				// into the scrollback.
				prefix += writer
					.cursorTo(framebuffer.resetAtRow + 1, 1)
					.saveCursor()
					.take();
				framebuffer.hasSavedCursor = true;
				framebuffer.needsScreenReset = false;
				framebuffer.needsFullClear = false;
				frameStartRow = framebuffer.resetAtRow;
			} else if (cursorPosition !== undefined) {
				prefix += writer.cursorTo(cursorPosition + 1, 1).saveCursor().take();
				framebuffer.hasSavedCursor = true;
				frameStartRow = cursorPosition;
			} else if (offset > 0) {
				prefix += writer.cursorTo(offset + 1, 1).take();
				frameStartRow = offset;
			} else if (framebuffer.hasSavedCursor) {
				prefix += writer.restoreCursor().saveCursor().take();
			} else {
				prefix += writer.saveCursor().take();
				framebuffer.hasSavedCursor = true;
			}

			if (framebuffer.needsFullClear) {
				prefix += writer.eraseBelow().take();
				framebuffer.needsFullClear = false;
			}
		}

		const output = generateANSI(
			diff,
			writer,
			framebuffer.renderedLines,
			frameStartRow !== undefined &&
				frameStartRow + diff.rows <= framebuffer.rowCount
				? frameStartRow
				: -1,
			measurer,
		);

		const contentHeight = framebuffer.renderedLines.end();

		// Rows the last frame painted below where this one ends still show
		// what it left on them.
		let staleOutput = "";
		if (
			framebuffer.hasSavedCursor &&
			framebuffer.prevContentHeight > contentHeight
		) {
			writer.restoreCursor();
			if (contentHeight > 0) {
				writer.cursorDown(contentHeight);
			}
			staleOutput = writer.carriageReturn().eraseBelow().take();
		} else if (
			resetFrame &&
			frameStartRow !== undefined &&
			frameStartRow + contentHeight < framebuffer.rowCount
		) {
			// After a reset nothing below the content is trusted either,
			// because the old frame may have been taller. Erase from the
			// first row past the content. This is a PARTIAL erase, which no
			// terminal treats as a screen clear worth archiving.
			staleOutput = writer
				.cursorTo(frameStartRow + contentHeight + 1, 1)
				.eraseBelow()
				.take();
		}

		// The two grids trade places. Of an overflowing frame only the rows
		// still on screen are kept. The rest scrolled into the scrollback.
		const retired = framebuffer.prev;
		if (overflowing) {
			framebuffer.prev = bottomRows(next, framebuffer.rowCount);
			framebuffer.spare = next;
			framebuffer.prevBorders = null;
			framebuffer.prevFrame = null;
		} else {
			framebuffer.prev = next;
			framebuffer.spare = retired;
			framebuffer.prevBorders = painted;
			framebuffer.prevFrame = {
				offset,
				cursorRow: cursorPosition,
				caret: context.caret,
			};
		}
		framebuffer.prevContentHeight = contentHeight;

		// The root's background can fill rows past the region the page was
		// given. The cursor parks at the region's end, so a screen switch
		// saves it there and the shell's next line lands under the page.
		const parkHeight = regionRows === undefined
			? contentHeight
			: Math.min(contentHeight, regionRows - regionTop);
		const parkOutput = hasContent && parkHeight > 0
			? parkCursor(
				framebuffer,
				caretVisible ? {row: caretBufferRow, col: caret.col} : null,
				parkHeight,
				frameStartRow,
			)
			: "";

		const frame = prefix + output + staleOutput + parkOutput;
		return hasContent ? wrapSynchronized(frame) : frame;
	};
	return context;
}

// A diff leaves the cursor at the last changed cell, and a resize
// scrolls just enough to keep the cursor on screen, so the park is
// what measureRewrap re-anchors from. A caret parks the real
// cursor there, shown, because IME composition anchors at the real
// cursor.
function parkCursor(
	framebuffer: Framebuffer,
	caret: {row: number; col: number} | null,
	contentHeight: number,
	frameStartRow: number | undefined,
): string {
	const writer = framebuffer.writer;
	if (caret !== null) {
		framebuffer.park = {...caret};
		if (frameStartRow !== undefined) {
			return writer
				.cursorTo(frameStartRow + caret.row + 1, caret.col + 1)
				.take();
		}
		if (framebuffer.hasSavedCursor) {
			writer.restoreCursor().saveCursor();
			if (caret.row > 0) {
				writer.cursorDown(caret.row);
			}
			writer.carriageReturn();
			if (caret.col > 0) {
				writer.cursorForward(caret.col);
			}
			return writer.take();
		}
		return "";
	}
	framebuffer.park = {
		row: Math.min(contentHeight, framebuffer.rowCount) - 1,
		col: 0,
	};
	if (frameStartRow !== undefined) {
		// 0-based start + height = 1-based last row. The bottom
		// margin caps it when the content overflows the screen.
		const lastRow = Math.min(
			frameStartRow + contentHeight,
			framebuffer.rowCount,
		);
		return writer.cursorTo(lastRow, 1).take();
	}
	if (framebuffer.hasSavedCursor) {
		// No absolute row to name. Restore the saved content
		// start, re-save it, and step down. CUD stops at the
		// bottom margin, which is the content's visible bottom
		// when it overflows.
		writer.restoreCursor().saveCursor();
		if (contentHeight > 1) {
			writer.cursorDown(contentHeight - 1);
		}
		return writer.carriageReturn().take();
	}
	return "";
}

// The cells of `next` that differ from `prev`, written into `diff`, row
// by row up to the terminal's height. Rows `unchangedRows` flags are
// skipped.
function diffRows(
	framebuffer: Framebuffer,
	prev: CellGrid,
	next: CellGrid,
	diff: CellGrid,
	unchangedRows: Uint8Array | null,
): void {
	const cols = next.cols;
	const erasesDisputedRows =
		framebuffer.exchange !== null &&
		!framebuffer.exchange.clusterWidthsNegotiated();
	const prevRows = prev.rows;
	const prevCols = prev.cols;
	const aligned = prevCols === cols;

	for (let row = 0; row < framebuffer.rowCount; row++) {
		if (unchangedRows !== null && unchangedRows[row] === 1) {
			continue;
		}
		const nextRow = row * cols;
		const prevRow = row * prevCols;
		const rowInPrev = row < prevRows;

		let col = 0;
		if (aligned && rowInPrev) {
			while (col < cols) {
				const n = nextRow + col;
				const p = prevRow + col;
				if (
					next.cluster[n] !== prev.cluster[p] ||
					next.fg[n] !== prev.fg[p] ||
					next.bg[n] !== prev.bg[p] ||
					(next.attrs[n] & ATTR.StyleMask) !==
					(prev.attrs[p] & ATTR.StyleMask) ||
					next.border[n] !== prev.border[p]
				) {
					break;
				}
				col++;
			}
			if (col === cols) {
				continue;
			}
			// A terminal that drew a cluster of the old row at another
			// width than the engine measured has the rest of that row
			// shifted. Cells rewritten after it would land beside the
			// old ones, so the row is erased and written whole. A
			// cluster of the new row is the same in reverse: a
			// multiplexer that counts it wider than the terminal under
			// it draws it never writes the extra column, and that
			// column would keep the old row's glyph.
			if (
				erasesDisputedRows &&
				hasDisputedCellBefore(prev, prevRow, cols, next, nextRow)
			) {
				framebuffer.renderedLines.delete(row);
				let empty = true;
				for (let c = 0; c < cols; c++) {
					if (next.cluster[nextRow + c] !== 0) {
						setFrom(diff, nextRow + c, next, nextRow + c);
						empty = false;
					}
				}
				if (empty) {
					setBlank(diff, nextRow);
				}
				continue;
			}
		}

		// Where the last wide glyph of each grid ends. A terminal keeps the old
		// colors in the second column of one it overwrites.
		let prevEnd = 0;
		let nextEnd = 0;
		for (; col < cols; col++) {
			const n = nextRow + col;
			const nextChar = next.cluster[n];
			if (nextChar > 0x7e) {
				nextEnd = col + widthAt(next, n);
			}

			if (!rowInPrev || col >= prevCols) {
				if (nextChar !== 0) {
					setFrom(diff, n, next, n);
				}
				continue;
			}

			const p = prevRow + col;
			const prevChar = prev.cluster[p];

			if (prevChar > 0x7e) {
				prevEnd = col + widthAt(prev, p);
			}
			if (prevChar === 0) {
				if (nextChar !== 0) {
					setFrom(diff, n, next, n);
				} else if (col < prevEnd && col >= nextEnd) {
					setBlank(diff, n);
				}
			} else if (nextChar === 0) {
				// A cell the frame no longer paints has to be
				// erased, not merely skipped. The terminal still
				// shows the old glyph there.
				setBlank(diff, n);
			} else if (!equalCells(next, n, prev, p)) {
				setFrom(diff, n, next, n);
			}
		}
	}
}

// A scroll is a rigid transform the terminal performs. DECSTBM pins the
// margins to the shifted rows (a shell prompt above stays outside
// them), and DL/IL move rows without touching the scrollback, unlike
// SU. The previous buffer shifts to match, so the diff emits only what
// the shift could not carry.
function shiftPrevious(
	framebuffer: Framebuffer,
	delta: number,
	viewportTop: number,
	bandEnd: number,
	regionTop: number,
): string {
	const prev = framebuffer.prev!;
	const cols = prev.cols;
	const start = viewportTop * cols;
	const stop = bandEnd * cols;
	const shift = Math.abs(delta) * cols;
	if (shift >= stop - start) {
		clearRange(prev, start, stop);
	} else if (delta > 0) {
		moveRange(prev, start, start + shift, stop);
		clearRange(prev, stop - shift, stop);
	} else {
		moveRange(prev, start + shift, start, stop - shift);
		clearRange(prev, start, start + shift);
	}
	// The joined borders and their layers shift with the cells, for a
	// frame that paints only what the shift exposed.
	for (const borders of [framebuffer.prevBorders, framebuffer.layers]) {
		if (borders === null || stop > borders.length) {
			continue;
		}
		if (shift >= stop - start) {
			borders.fill(0, start, stop);
		} else if (delta > 0) {
			borders.copyWithin(start, start + shift, stop);
			borders.fill(0, stop - shift, stop);
		} else {
			borders.copyWithin(start + shift, start, stop - shift);
			borders.fill(0, start, start + shift);
		}
	}
	framebuffer.renderedLines.shift(viewportTop, bandEnd, delta);

	// DECSTBM homes the cursor. The standard prefix always CUPs for
	// this caller afterward.
	const count = Math.abs(delta);
	const bandRow = regionTop + viewportTop + 1;
	const writer = framebuffer.writer;
	writer.setScrollRegion(bandRow, regionTop + bandEnd).cursorTo(bandRow, 1);
	if (delta > 0) {
		writer.deleteLines(count);
	} else {
		writer.insertLines(count);
	}
	return writer.resetScrollRegion().take();
}

export function endFrame(framebuffer: Framebuffer): string {
	const end = framebuffer.pendingEnd;
	if (end === null) {
		throw new Error("endFrame without a begun frame");
	}
	framebuffer.pendingEnd = null;
	const ansi = end();
	framebuffer.frameScroll = 0;
	framebuffer.dirty = false;
	framebuffer.wholeDamage = false;
	return ansi;
}

// Whether the old row or the new one holds a disputed cluster at or
// before the last changed cell. A change only before every such cluster
// cannot meet a shifted tail.
function hasDisputedCellBefore(
	prev: CellGrid,
	prevRow: number,
	cols: number,
	next: CellGrid,
	nextRow: number,
): boolean {
	let last = cols - 1;
	while (last >= 0 && equalCells(next, nextRow + last, prev, prevRow + last)) {
		last--;
	}
	for (let col = 0; col <= last; col++) {
		if (
			isDisputedCell(prev.cluster[prevRow + col]) ||
			isDisputedCell(next.cluster[nextRow + col])
		) {
			return true;
		}
	}
	return false;
}

function takeGrid(screen: Framebuffer, rows: number, cols: number): CellGrid {
	const spare = screen.spare;
	if (spare !== null && spare.rows === rows && spare.cols === cols) {
		screen.spare = null;
		clearGrid(spare);
		return spare;
	}
	return new CellGrid(rows, cols, screen.clusterWidths);
}

function isProbingUseful(exchange: Exchange): boolean {
	return exchange.probing() && !exchange.clusterWidthsNegotiated();
}
