import {ATTR, type Caret, CellGrid, CellPainter} from "./cells.ts";
import type {ColorDepth, Exchange} from "./exchange.ts";
import {isPlaceholderChar, type KittyImages} from "./kitty.ts";
import {
	type ClusterWidths,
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
			col += border[index] > 0 ? 1 : Math.max(1, grid.getWidth(index));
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
				glyph = grid.getGlyph(index);
				output += writer.text(glyph).take();
			}

			const width = grid.getWidth(index);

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

// The most rows renderANSI() writes, far past any page meant to be read
// in a terminal, and the rows it paints at a time.
const MAX_STATIC_ROWS = 100000;
const STATIC_BAND_ROWS = 1000;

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
		writer.text(grid.getGlyph(index));
		previous = index;

		// A wide grapheme's continuation column is empty in the buffer but
		// already covered by the glyph. Skip it, or the line grows a phantom
		// space per wide character and shifts what follows.
		if (encoding === 0) {
			col += Math.max(1, grid.getWidth(index)) - 1;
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
			return col + Math.max(1, grid.getWidth(index));
		}
	}
	return 0;
}

interface FrameJournal {
	readonly dirty: boolean;
	readonly frameScrollRows: number;
	readonly needsRepaint: boolean;
}

// What a cell measures in pixels until the terminal says, and for good
// when it cannot, as through a pipe. Most fonts run about twice as tall
// as wide at any size.
const GUESSED_CELL_PIXELS: Readonly<{width: number; height: number}> = {
	width: 8,
	height: 16,
};

// Terminals report no pixel ratio, and a cell's pixels cannot tell a
// small font on a dense screen from a large one on a plain screen. So a
// cell is taken to be this many CSS pixels wide, as a character of 16px
// text is, and the ratio is what that leaves.
const CELL_CSS_WIDTH = 8;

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
	frameScrollRows: number;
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
		this.frameScrollRows = 0;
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

	/** Whether the last frame parked the real cursor on a caret. */
	get caretVisible(): boolean {
		return this.lastCaretVisible;
	}

	get journal(): FrameJournal {
		return {
			dirty: this.dirty,
			frameScrollRows: this.frameScrollRows,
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
		paint: (painter: CellPainter) => void,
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
			const painter = new CellPainter(grid, -from);
			painter.layers = new Uint32Array(height * cols);
			paint(painter);
			grid.settleGlyphs();
			grid.joinBorders(undefined, null, null, painter.layers);
			for (let row = top; row < end; row++) {
				lines.push(getGridLine(grid, row - from, this.writer));
			}
		}
		return lines.join(lineEnding) + lineEnding;
	}

	resize(rows: number, cols: number): void {
		this.rowCount = rows;
		this.colCount = cols;
	}

	rebind(colorDepth: ColorDepth): void {
		this.writer = new FrameWriter(colorDepth);
	}

	scrollTo(row: number, col: number): void {
		const next = Math.max(0, row);
		this.frameScrollRows += next - this.scrollRow;
		this.scrollRow = next;
		// No terminal shifts columns, so every row is repainted.
		if (col !== this.scrollCol) {
			this.scrollCol = Math.max(0, col);
			this.invalidate();
		}
	}

	/**
	 * XTWINOPS answered. Whatever was painted against the guess repaints.
	 * Whether the size changed, which images sized from it need to know.
	 */
	adoptCellPixels(width: number, height: number): boolean {
		const cell = this.cellSize;
		this.pixelRatio = width / CELL_CSS_WIDTH;
		if (cell.width === width && cell.height === height) {
			return false;
		}
		this.cellSize = {width, height};
		this.invalidate();
		return true;
	}

	invalidate(): void {
		this.dirty = true;
		this.wholeDamage = true;
	}

	/** A frame is wanted, and whoever asks names the rows it changed. */
	requestFrame(): void {
		this.dirty = true;
	}

	/**
	 * Whether shifting the whole width of rows `[top, end)` by `delta` costs
	 * less than repainting the columns `[left, right)` that scrolled. The
	 * shift drags the cells beside those columns too, and the diff has to put
	 * them back. Both costs are read from the previous frame: a cell costs
	 * its glyph and each color it changes from its left neighbour, which is
	 * what the diff writes.
	 */
	insetShiftPays(
		{delta, top, end, left, right}: {
			delta: number;
			top: number;
			end: number;
			left: number;
			right: number;
		},
	): boolean {
		const prev = this.prev;
		if (prev === null || prev.cols !== this.colCount) {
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
							: !prev.equalsCell(index, prev, source)
					) {
						beside += cost(index, col);
					}
				} else if (!vacated && !prev.equalsCell(index, prev, source)) {
					inside += cost(source, col);
				}
			}
		}
		return beside < inside;
	}

	// The rows the last frame takes once the terminal has rewrapped it, and how
	// many of them are above the cursor. The resize re-anchor asks the terminal
	// where the cursor is and subtracts those to find the frame's top row.
	measureRewrap(cols: number): {above: number; height: number} | null {
		const grid = this.prev;
		if (grid === null || this.prevContentHeight === 0 || cols <= 0) {
			return null;
		}
		const {row: parkRow, col: parkCol} = this.park;
		const rows = Math.min(this.prevContentHeight, grid.rows);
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

	replaced(fromRow = 0): void {
		this.needsScreenReset = true;
		this.resetAtRow = Math.max(0, fromRow);
		this.hasSavedCursor = false;
		this.repaintAll();
	}

	scrolled(rows: number): void {
		if (this.needsScreenReset && rows > 0) {
			this.resetAtRow = Math.max(0, this.resetAtRow - rows);
		}
	}

	flushProbes(): void {
		this.probesWaiting = true;
	}

	repaintAll(): void {
		// After a resize DECRC no longer points where the content began, so
		// the next frame homes, clears the visible screen (ED2, not ED3, which
		// leaves the scrollback alone) and reprints.
		this.spare = this.prev;
		this.prev = null;
		this.prevBorders = null;
		this.prevFrame = null;
		this.prevContentHeight = 0;
		this.needsFullClear = true;
		this.renderedLines.clear();
	}

	beginFrame(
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
	): CellPainter {
		const frameRows = Math.max(this.rowCount, regionRows ?? this.rowCount);
		const overflowing = frameRows > this.rowCount;
		const cols = this.colCount;
		const next = this.takeGrid(frameRows, cols);

		const regionTop = cursorPosition ?? 0;
		const regionEnd = Math.min(regionRows ?? this.rowCount, this.rowCount);
		const bandStart = Math.max(0, shift ? shift.top : 0);
		const bandEnd = Math.min(
			this.prev?.rows ?? 0,
			shift ? shift.end : regionEnd - regionTop,
		);
		const scrolling =
			delta !== 0 &&
			// A shift of every row keeps none, and terminals refuse to scroll a
			// region of one.
			Math.abs(delta) < bandEnd - bandStart &&
			this.prev !== null &&
			// A rigid transform only makes sense between grids of one width.
			this.prev.cols === cols &&
			!overflowing &&
			!this.needsScreenReset &&
			!this.needsFullClear &&
			cursorPosition !== undefined;
		const scrollPrefix = scrolling
			? this.shiftPrevious(delta, bandStart, bandEnd, regionTop)
			: "";

		const prevFrame = this.prevFrame;
		const prevBorders = this.prevBorders;
		const partial =
			bands !== undefined &&
			this.prev !== null &&
			prevBorders !== null &&
			prevFrame !== null &&
			// A shift the terminal performed leaves the rest as it was, which a
			// frame given bands paints over.
			scrolling === (delta !== 0) &&
			!overflowing &&
			this.prev.rows === frameRows &&
			this.prev.cols === cols &&
			// Only the document's own scroll moves the offset.
			(prevFrame.offset === offset || prevFrame.offset - delta === offset) &&
			prevFrame.cursorRow === cursorPosition &&
			!this.needsScreenReset &&
			!this.needsFullClear &&
			!this.probesWaiting;

		const painter = new CellPainter(next, offset, -this.scrollCol);
		painter.backdrop = this.exchange?.terminalBackground ?? null;
		// Placeholders name their image in a 24-bit color, which a terminal
		// drawing fewer colors would change.
		painter.graphics = this.colorDepth === "rgb" ? this.graphics : null;
		let layers = this.layers;
		if (layers === null || layers.length !== frameRows * cols) {
			layers = new Uint32Array(frameRows * cols);
			this.layers = layers;
		}
		painter.layers = layers;
		if (partial) {
			painter.partial = true;
			const prev = this.prev!;
			next.cluster.set(prev.cluster);
			next.fg.set(prev.fg);
			next.bg.set(prev.bg);
			next.attrs.set(prev.attrs);
			next.border.set(prevBorders);
			painter.bands = [];
			for (const [top, end] of bands) {
				const from = Math.max(0, top);
				const to = Math.min(frameRows, end);
				if (from < to) {
					next.clearRange(from * cols, to * cols);
					painter.bands.push([from, to]);
				}
			}
		}
		this.pendingEnd = (): string => {
			const measurer = this.exchange !== null && isProbingUseful(this.exchange)
				? this.exchange
				: undefined;
			// The frame is complete. Join the borders whose strokes touch, so
			// the diff below sees a junction appear even when only its
			// neighbour changed.
			// A frame painted over the last one changed only its bands, and the
			// rows beside them where borders join.
			const changedRows = partial
				? painter.bands.map((band): [number, number] => [
					Math.max(0, band[0] - 1),
					Math.min(frameRows, band[1] + 1),
				])
				: undefined;
			next.settleGlyphs(changedRows);
			const painted = next.joinBorders(
				changedRows,
				partial ? this.prev!.border : null,
				this.prevBorders,
				layers,
			);
			let unchangedRows: Uint8Array | null = null;
			if (changedRows !== undefined) {
				unchangedRows = this.unchangedRows?.length === frameRows
					? this.unchangedRows
					: new Uint8Array(frameRows);
				this.unchangedRows = unchangedRows;
				unchangedRows.fill(1);
				for (let index = 0; index < changedRows.length; index++) {
					unchangedRows.fill(0, changedRows[index][0], changedRows[index][1]);
				}
			}

			// Build the diff. A frame taller than the terminal is a growth
			// frame. The rows below the fold have never been on screen, so
			// there is nothing to diff against. Print all of it.
			let diff = this.diff;
			if (diff === null || diff.rows !== frameRows || diff.cols !== cols) {
				diff = new CellGrid(frameRows, cols, this.clusterWidths);
				this.diff = diff;
			} else {
				diff.clear();
			}

			const prev = this.prev;
			if (prev === null || overflowing) {
				diff.copyFrom(next, {to: 0, start: 0, end: frameRows * cols});
			} else {
				this.diffRows(prev, next, diff, unchangedRows);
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
			const resetFrame = this.needsScreenReset || this.needsFullClear;
			if (resetFrame) {
				// Buffer rows are region-relative (the anchor row is where the
				// frame CUPs to). regionRows is a screen-absolute end. Seed
				// exactly the region's rows. Seeding further would count blank
				// screen rows as content and skew the park the resize re-anchor
				// measures from.
				const anchorRow = this.needsScreenReset
					? this.resetAtRow
					: (cursorPosition ?? 0);
				const regionHeight = (regionRows ?? this.rowCount) - anchorRow;
				const seedRows = Math.min(frameRows, this.rowCount, regionHeight);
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
						diff.setBlank(rowStart);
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
			if (this.probesWaiting) {
				this.probesWaiting = false;
				if (measurer !== undefined && !hasContent) {
					for (let row = 0; row < frameRows && !hasContent; row++) {
						const rowStart = row * cols;
						for (let col = 0; col < cols; col++) {
							const index = rowStart + col;
							if (next.cluster[index] !== 0) {
								diff.copyCell(index, next, index);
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
			painter.caret = painter.getCaret(prevFrame?.caret ?? null);
			const caret = painter.caret;
			const caretBufferRow = caret === null ? null : caret.row + offset;
			const caretVisible =
				caret !== null &&
				caretBufferRow !== null &&
				caretBufferRow >= 0 &&
				caretBufferRow < this.rowCount &&
				caret.col >= 0 &&
				caret.col < this.colCount;
			const caretStateChanged =
				caretVisible !== this.lastCaretVisible ||
				(caretVisible &&
					(this.park.row !== caretBufferRow || this.park.col !== caret.col));
			if (caretStateChanged) {
				hasContent = true;
			}
			this.lastCaretVisible = caretVisible;
			if (caretVisible) {
				this.lastCaretShape = caret.shape;
				this.lastCaretColor = caret.color;
			}

			if (scrolling) {
				hasContent = true;
			}
			// A repaint asked the screen to be cleared, and the frame that
			// answers it must be written even with nothing to draw. Leaving
			// fullscreen for an emptied document shows the rows the document
			// held before it went fullscreen until something erases them.
			if (this.needsFullClear) {
				hasContent = true;
			}

			const writer = this.writer;
			let prefix = scrollPrefix;
			let frameStartRow: number | undefined;
			if (hasContent) {
				if (this.needsScreenReset) {
					// After a resize the terminal rewrapped our frame and moved
					// the cursor where DECRC cannot find it. The row our
					// content starts at still holds, since what is above us
					// does not reflow-grow. No home and no ED. That would wipe
					// what is above us, and tmux archives a full-screen erase
					// into the scrollback.
					prefix += writer.cursorTo(this.resetAtRow + 1, 1).saveCursor().take();
					this.hasSavedCursor = true;
					this.needsScreenReset = false;
					this.needsFullClear = false;
					frameStartRow = this.resetAtRow;
				} else if (cursorPosition !== undefined) {
					prefix += writer.cursorTo(cursorPosition + 1, 1).saveCursor().take();
					this.hasSavedCursor = true;
					frameStartRow = cursorPosition;
				} else if (offset > 0) {
					prefix += writer.cursorTo(offset + 1, 1).take();
					frameStartRow = offset;
				} else if (this.hasSavedCursor) {
					prefix += writer.restoreCursor().saveCursor().take();
				} else {
					prefix += writer.saveCursor().take();
					this.hasSavedCursor = true;
				}

				if (this.needsFullClear) {
					prefix += writer.eraseBelow().take();
					this.needsFullClear = false;
				}
			}

			const output = generateANSI(
				diff,
				writer,
				this.renderedLines,
				frameStartRow !== undefined &&
					frameStartRow + diff.rows <= this.rowCount
					? frameStartRow
					: -1,
				measurer,
			);

			const contentHeight = this.renderedLines.end();

			// Rows the last frame painted below where this one ends still show
			// what it left on them.
			let staleOutput = "";
			if (this.hasSavedCursor && this.prevContentHeight > contentHeight) {
				writer.restoreCursor();
				if (contentHeight > 0) {
					writer.cursorDown(contentHeight);
				}
				staleOutput = writer.carriageReturn().eraseBelow().take();
			} else if (
				resetFrame &&
				frameStartRow !== undefined &&
				frameStartRow + contentHeight < this.rowCount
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
			const retired = this.prev;
			if (overflowing) {
				this.prev = next.getBottomRows(this.rowCount);
				this.spare = next;
				this.prevBorders = null;
				this.prevFrame = null;
			} else {
				this.prev = next;
				this.spare = retired;
				this.prevBorders = painted;
				this.prevFrame = {
					offset,
					cursorRow: cursorPosition,
					caret: painter.caret,
				};
			}
			this.prevContentHeight = contentHeight;

			// The root's background can fill rows past the region the page was
			// given. The cursor parks at the region's end, so a screen switch
			// saves it there and the shell's next line lands under the page.
			const parkHeight = regionRows === undefined
				? contentHeight
				: Math.min(contentHeight, regionRows - regionTop);
			const parkOutput = hasContent && parkHeight > 0
				? this.parkCursor(
					caretVisible ? {row: caretBufferRow, col: caret.col} : null,
					parkHeight,
					frameStartRow,
				)
				: "";

			const frame = prefix + output + staleOutput + parkOutput;
			return hasContent ? wrapSynchronized(frame) : frame;
		};
		return painter;
	}

	endFrame(): string {
		const end = this.pendingEnd;
		if (end === null) {
			throw new Error("endFrame without a begun frame");
		}
		this.pendingEnd = null;
		const ansi = end();
		this.frameScrollRows = 0;
		this.dirty = false;
		this.wholeDamage = false;
		return ansi;
	}

	// A diff leaves the cursor at the last changed cell, and a resize
	// scrolls just enough to keep the cursor on screen, so the park is
	// what measureRewrap re-anchors from. A caret parks the real
	// cursor there, shown, because IME composition anchors at the real
	// cursor.
	parkCursor(
		caret: {row: number; col: number} | null,
		contentHeight: number,
		frameStartRow: number | undefined,
	): string {
		const writer = this.writer;
		if (caret !== null) {
			this.park = {...caret};
			if (frameStartRow !== undefined) {
				return writer
					.cursorTo(frameStartRow + caret.row + 1, caret.col + 1)
					.take();
			}
			if (this.hasSavedCursor) {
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
		this.park = {row: Math.min(contentHeight, this.rowCount) - 1, col: 0};
		if (frameStartRow !== undefined) {
			// 0-based start + height = 1-based last row. The bottom
			// margin caps it when the content overflows the screen.
			const lastRow = Math.min(frameStartRow + contentHeight, this.rowCount);
			return writer.cursorTo(lastRow, 1).take();
		}
		if (this.hasSavedCursor) {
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
	diffRows(
		prev: CellGrid,
		next: CellGrid,
		diff: CellGrid,
		unchangedRows: Uint8Array | null,
	): void {
		const cols = next.cols;
		const erasesDisputedRows =
			this.exchange !== null && !this.exchange.clusterWidthsNegotiated();
		const prevRows = prev.rows;
		const prevCols = prev.cols;
		const aligned = prevCols === cols;

		for (let row = 0; row < this.rowCount; row++) {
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
					this.renderedLines.delete(row);
					let empty = true;
					for (let c = 0; c < cols; c++) {
						if (next.cluster[nextRow + c] !== 0) {
							diff.copyCell(nextRow + c, next, nextRow + c);
							empty = false;
						}
					}
					if (empty) {
						diff.setBlank(nextRow);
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
					nextEnd = col + next.getWidth(n);
				}

				if (!rowInPrev || col >= prevCols) {
					if (nextChar !== 0) {
						diff.copyCell(n, next, n);
					}
					continue;
				}

				const p = prevRow + col;
				const prevChar = prev.cluster[p];

				if (prevChar > 0x7e) {
					prevEnd = col + prev.getWidth(p);
				}
				if (prevChar === 0) {
					if (nextChar !== 0) {
						diff.copyCell(n, next, n);
					} else if (col < prevEnd && col >= nextEnd) {
						diff.setBlank(n);
					}
				} else if (nextChar === 0) {
					// A cell the frame no longer paints has to be
					// erased, not merely skipped. The terminal still
					// shows the old glyph there.
					diff.setBlank(n);
				} else if (!next.equalsCell(n, prev, p)) {
					diff.copyCell(n, next, n);
				}
			}
		}
	}

	// A scroll is a rigid transform the terminal performs. DECSTBM pins the
	// margins to the shifted rows (a shell prompt above stays outside
	// them), and DL/IL move rows without touching the scrollback, unlike
	// SU. The previous buffer shifts to match, so the diff emits only what
	// the shift could not carry.
	shiftPrevious(
		delta: number,
		bandStart: number,
		bandEnd: number,
		regionTop: number,
	): string {
		const prev = this.prev!;
		const cols = prev.cols;
		const start = bandStart * cols;
		const stop = bandEnd * cols;
		const shift = Math.abs(delta) * cols;
		if (shift >= stop - start) {
			prev.clearRange(start, stop);
		} else if (delta > 0) {
			prev.moveRange(start, start + shift, stop);
			prev.clearRange(stop - shift, stop);
		} else {
			prev.moveRange(start + shift, start, stop - shift);
			prev.clearRange(start, start + shift);
		}
		// The joined borders and their layers shift with the cells, for a
		// frame that paints only what the shift exposed.
		for (const borders of [this.prevBorders, this.layers]) {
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
		this.renderedLines.shift(bandStart, bandEnd, delta);

		// DECSTBM homes the cursor. The standard prefix always CUPs for
		// this caller afterward.
		const count = Math.abs(delta);
		const bandRow = regionTop + bandStart + 1;
		const writer = this.writer;
		writer.setScrollRegion(bandRow, regionTop + bandEnd).cursorTo(bandRow, 1);
		if (delta > 0) {
			writer.deleteLines(count);
		} else {
			writer.insertLines(count);
		}
		return writer.resetScrollRegion().take();
	}

	takeGrid(rows: number, cols: number): CellGrid {
		const spare = this.spare;
		if (spare !== null && spare.rows === rows && spare.cols === cols) {
			this.spare = null;
			spare.clear();
			return spare;
		}
		return new CellGrid(rows, cols, this.clusterWidths);
	}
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
	while (last >= 0 && next.equalsCell(nextRow + last, prev, prevRow + last)) {
		last--;
	}
	for (let col = 0; col <= last; col++) {
		if (prev.isDisputed(prevRow + col) || next.isDisputed(nextRow + col)) {
			return true;
		}
	}
	return false;
}

function isProbingUseful(exchange: Exchange): boolean {
	return exchange.probing() && !exchange.clusterWidthsNegotiated();
}
