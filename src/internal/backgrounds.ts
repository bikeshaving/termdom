/**
 * Images named by url() in `background-image`, drawn in the kitty graphics
 * protocol. A terminal without it shows none: at two pixels to a cell an
 * icon is a blot, and a picture is noise behind the text over it.
 *
 * A cell shows one image, so an image drawn over another replaces it in
 * each cell where it has any pixel. Text over an image takes the cell from
 * it, and stands on the average color of the pixels it covers.
 */
import {getComputedValue, resolveLengths, toCellLength} from "./cssom.ts";
import * as CSSValues from "./cssvalues.ts";
import {
	type CellContext,
	CellGrid,
	type CellStyle,
	drawGrid,
} from "./framebuffer.ts";
import {
	type Bitmap,
	getNaturalHeight,
	getNaturalWidth,
	getSampleSource,
	noteDrawn,
	sampleBitmap,
} from "./images.ts";
import {MAX_KITTY_PIXELS, placeKittyImage} from "./kitty.ts";
import {getBitmapToken} from "./replaced.ts";
import {getImageCellSize} from "./units.ts";

// The most cells of a background one image draws.
const PIECE_COLS = 256;
const PIECE_ROWS = 64;

type Repeat = "repeat" | "no-repeat" | "round" | "space";
type BoxEdge = "border-box" | "padding-box" | "content-box";

/** A url() layer of an element's background, its lengths in cells. */
export interface BackgroundImage {
	url: string;
	x: CSSValues.UnitValue;
	y: CSSValues.UnitValue;
	// The width and height, null where auto.
	size: "cover" | "contain" | [CSSValues.UnitValue, CSSValues.UnitValue];
	repeat: [Repeat, Repeat];
	origin: BoxEdge;
	clip: BoxEdge;
}

interface CellRect {
	left: number;
	top: number;
	width: number;
	height: number;
}

// How far each box edge is inside the border box.
export type BackgroundBoxes = Record<
	BoxEdge,
	{left: number; top: number; right: number; bottom: number}
>;

/** The element's url() backgrounds, first on top, or null for none. */
export function readBackgroundImages(
	element: Element,
): BackgroundImage[] | null {
	const value = getComputedValue(element, "background-image");
	if (!value.includes("url(")) {
		return null;
	}
	// A list shorter than the images repeats (css-backgrounds-3 §3).
	const list = (name: string): ((index: number) => string) => {
		const values = CSSValues.splitCommaList(
			getComputedValue(element, `background-${name}`).toLowerCase(),
		);
		return (index) => values[index % values.length] ?? "";
	};
	const x = list("position-x");
	const y = list("position-y");
	const size = list("size");
	const repeat = list("repeat");
	const origin = list("origin");
	const clip = list("clip");
	const toCells = (text: string, vertical: boolean): CSSValues.UnitValue =>
		toCellLength(
			CSSValues.parseSignedUnitValue(resolveLengths(element, text, vertical)),
			vertical,
			element,
		);
	const images: BackgroundImage[] = [];
	const layers = CSSValues.splitCommaList(value);
	for (let index = 0; index < layers.length; index++) {
		const url = CSSValues.parseURL(layers[index]);
		if (url === null || url === "") {
			continue;
		}
		const extent = size(index);
		const [width, height = "auto"] = CSSValues.splitComponents(extent);
		images.push({
			url,
			x: toCells(x(index), false),
			y: toCells(y(index), true),
			size: extent === "cover" || extent === "contain"
				? extent
				: [toCells(width, false), toCells(height, true)],
			repeat: readRepeat(repeat(index)),
			origin: readBox(origin(index), "padding-box"),
			clip: readBox(clip(index), "border-box"),
		});
	}
	return images.length === 0 ? null : images;
}

function readRepeat(value: string): [Repeat, Repeat] {
	if (value === "repeat-x") {
		return ["repeat", "no-repeat"];
	}
	if (value === "repeat-y") {
		return ["no-repeat", "repeat"];
	}
	const [x = "repeat", y = x] = value.split(/\s+/);
	return [x as Repeat, y as Repeat];
}

function readBox(value: string, initial: BoxEdge): BoxEdge {
	return value === "border-box" ||
			value === "padding-box" ||
			value === "content-box"
		? value
		: initial;
}

function resolve(value: CSSValues.UnitValue, basis: number): number | null {
	return value === null || typeof value === "number"
		? value
		: CSSValues.resolvePercentage(value, basis);
}

// The size of one copy of the image, in cells (css-backgrounds-3 §3.9).
function getTileSize(
	size: BackgroundImage["size"],
	natural: {width: number; height: number},
	area: CellRect,
): {width: number; height: number} {
	if (size === "cover" || size === "contain") {
		const across = area.width / natural.width;
		const down = area.height / natural.height;
		const scale = size === "cover"
			? Math.max(across, down)
			: Math.min(across, down);
		return {width: natural.width * scale, height: natural.height * scale};
	}
	const width = resolve(size[0], area.width);
	const height = resolve(size[1], area.height);
	return {
		width:
			width ??
			(height === null
				? natural.width
				: (natural.width * height) / natural.height),
		height:
			height ??
			(width === null
				? natural.height
				: (natural.height * width) / natural.width),
	};
}

// Where the copies along one axis go: the first one's offset from the
// positioning area, how long each is, and how far apart they start, or
// null for a single copy.
interface Tiling {
	start: number;
	length: number;
	step: number | null;
}

function placeTiles(
	repeat: Repeat,
	position: CSSValues.UnitValue,
	length: number,
	area: number,
): Tiling {
	if (repeat === "round" && length > 0) {
		length = area / Math.max(1, Math.round(area / length));
	}
	const start = resolve(position, area - length) ?? 0;
	if (repeat === "space") {
		const count = Math.floor(area / length + 1e-6);
		return count > 1
			? {start: 0, length, step: (area - length) / (count - 1)}
			: {start, length, step: null};
	}
	return {start, length, step: repeat === "no-repeat" ? null : length};
}

// The whole cells of [from, to) that copies along an axis reach.
function getReach(tiling: Tiling, from: number, to: number): [number, number] {
	return tiling.step === null
		? [
			Math.max(from, Math.floor(tiling.start + 1e-6)),
			Math.min(to, Math.ceil(tiling.start + tiling.length - 1e-6)),
		]
		: [from, to];
}

// The same in pixels from the first that shows. Tilings that repeat are
// told apart by their phase alone.
function toPixels(tiling: Tiling, from: number, unit: number): Tiling {
	const length = Math.max(1, Math.round(tiling.length * unit));
	const start = (tiling.start - from) * unit;
	if (tiling.step === null) {
		return {start, length, step: null};
	}
	// Copies that touch step by whole pixels, so no seam shows.
	const step = tiling.step === tiling.length
		? length
		: Math.max(1, tiling.step * unit);
	return {
		start: start - Math.ceil((start + length) / step) * step,
		length,
		step,
	};
}

// The pixels [start, end) of each copy that shows in `extent` pixels.
function getCopies(tiling: Tiling, extent: number): Array<[number, number]> {
	const copies: Array<[number, number]> = [];
	for (let at = tiling.start; at < extent; at += tiling.step ?? Infinity) {
		const start = Math.round(at);
		if (start + tiling.length > 0) {
			copies.push([start, start + tiling.length]);
		}
	}
	return copies;
}

function drawCopies(
	bitmap: Bitmap,
	across: Array<[number, number]>,
	down: Array<[number, number]>,
	width: number,
	height: number,
): Uint8ClampedArray {
	const pixels = new Uint8ClampedArray(width * height * 4);
	const naturalWidth = getNaturalWidth(bitmap);
	const naturalHeight = getNaturalHeight(bitmap);
	// A copy cut the same way as one before it has the same pixels.
	const sampled = new Map<string, Uint8ClampedArray>();
	for (const [y, yEnd] of down) {
		const top = Math.max(0, y);
		const bottom = Math.min(height, yEnd);
		for (const [x, xEnd] of across) {
			const left = Math.max(0, x);
			const right = Math.min(width, xEnd);
			if (right <= left || bottom <= top) {
				continue;
			}
			const scaleX = naturalWidth / (xEnd - x);
			const scaleY = naturalHeight / (yEnd - y);
			const key = `${left - x},${top - y},${right - left},${bottom - top}`;
			let copy = sampled.get(key);
			if (copy === undefined) {
				noteDrawn(bitmap, xEnd - x, yEnd - y);
				copy = sampleBitmap(bitmap, right - left, bottom - top, {
					x: (left - x) * scaleX,
					y: (top - y) * scaleY,
					width: (right - left) * scaleX,
					height: (bottom - top) * scaleY,
				});
				sampled.set(key, copy);
			}
			const rowBytes = (right - left) * 4;
			for (let row = top; row < bottom; row++) {
				pixels.set(
					copy.subarray((row - top) * rowBytes, (row - top + 1) * rowBytes),
					(row * width + left) * 4,
				);
			}
		}
	}
	return pixels;
}

// The placeholders of an image's cells: none for a cell it leaves clear,
// and over its average color where it covers the cell.
function createPlaceholders(
	id: number,
	pixels: Uint8ClampedArray,
	cols: number,
	rows: number,
	cell: {width: number; height: number},
): CellGrid {
	const grid = new CellGrid(rows, cols);
	const fg = CSSValues.toCellColor(id);
	const stride = cols * cell.width;
	const count = cell.width * cell.height;
	for (let row = 0; row < rows; row++) {
		for (let col = 0; col < cols; col++) {
			let red = 0;
			let green = 0;
			let blue = 0;
			let drawn = false;
			let covered = true;
			for (let y = 0; y < cell.height; y++) {
				let at = ((row * cell.height + y) * stride + col * cell.width) * 4;
				for (let x = 0; x < cell.width; x++, at += 4) {
					red += pixels[at];
					green += pixels[at + 1];
					blue += pixels[at + 2];
					drawn ||= pixels[at + 3] !== 0;
					covered &&= pixels[at + 3] === 255;
				}
			}
			if (!drawn) {
				continue;
			}
			const style: CellStyle = {fg};
			if (covered) {
				style.bg = CSSValues.toCellColor(
					(Math.round(red / count) << 16) |
					(Math.round(green / count) << 8) |
						Math.round(blue / count),
				);
			}
			grid.setPlaceholder(row * cols + col, row, col, style);
		}
	}
	return grid;
}

/** Draws one image of a background behind the border box `rect`. */
export function renderBackgroundImage(
	ctx: CellContext,
	element: Element,
	image: BackgroundImage,
	bitmap: Bitmap,
	rect: CellRect,
	boxes: BackgroundBoxes,
): void {
	const graphics = ctx.graphics;
	if (graphics === null || !graphics.images) {
		return;
	}
	const inset = (box: BoxEdge): CellRect => {
		const edges = boxes[box];
		return {
			left: rect.left + edges.left,
			top: rect.top + edges.top,
			width: rect.width - edges.left - edges.right,
			height: rect.height - edges.top - edges.bottom,
		};
	};
	const area = inset(image.origin);
	const clip = inset(image.clip);
	if (
		area.width <= 0 || area.height <= 0 || clip.width <= 0 || clip.height <= 0
	) {
		return;
	}
	const page = getImageCellSize(element);
	const tile = getTileSize(
		image.size,
		{
			width: getNaturalWidth(bitmap) / page.width,
			height: getNaturalHeight(bitmap) / page.height,
		},
		area,
	);
	if (!(tile.width > 0) || !(tile.height > 0)) {
		return;
	}
	const across = placeTiles(image.repeat[0], image.x, tile.width, area.width);
	const down = placeTiles(image.repeat[1], image.y, tile.height, area.height);
	// Cells from the positioning area's corner.
	const clipLeft = clip.left - area.left;
	const clipTop = clip.top - area.top;
	const [left, right] = getReach(across, clipLeft, clipLeft + clip.width);
	const [top, bottom] = getReach(down, clipTop, clipTop + clip.height);
	if (right <= left || bottom <= top) {
		return;
	}
	// Drawn in pieces, which keeps each within what the protocol places, and
	// draws only the ones that show.
	const cell = graphics.cellPixels();
	const pieceCols = Math.min(right - left, PIECE_COLS);
	const pieceRows = Math.max(
		1,
		Math.min(
			PIECE_ROWS,
			Math.floor(MAX_KITTY_PIXELS / (pieceCols * cell.width * cell.height)),
		),
	);
	const shown = ctx.clipRect;
	const firstRow =
		Math.max(ctx.bandTop - ctx.viewportOffset, shown?.top ?? -Infinity) -
		area.top;
	const lastRow =
		Math.min(ctx.bandBottom - ctx.viewportOffset, shown?.bottom ?? Infinity) -
		area.top;
	const skipped = Math.max(0, Math.floor((firstRow - top) / pieceRows));
	for (
		let row = top + skipped * pieceRows;
		row < Math.min(bottom, lastRow);
		row += pieceRows
	) {
		for (let col = left; col < right; col += pieceCols) {
			const cols = Math.min(pieceCols, right - col);
			const rows = Math.min(pieceRows, bottom - row);
			const width = cols * cell.width;
			const height = rows * cell.height;
			const x = toPixels(across, col, cell.width);
			const y = toPixels(down, row, cell.height);
			const key = [
				"background",
				getBitmapToken(bitmap),
				cols,
				rows,
				x.start,
				x.length,
				x.step,
				y.start,
				y.length,
				y.step,
				cell.width,
				cell.height,
			].join(",");
			const held = placeKittyImage(
				graphics,
				key,
				bitmap.version ?? 0,
				{width, height, cols, rows},
				() =>
					drawCopies(
						getSampleSource(bitmap),
						getCopies(x, width),
						getCopies(y, height),
						width,
						height,
					),
			);
			// The pixels are kept until they are sent, which no frame does before
			// its cells are painted.
			held.cells ??= {
				under: null,
				grid: createPlaceholders(held.id, held.pixels!, cols, rows, cell),
			};
			drawGrid(ctx, held.cells.grid, area.left + col, area.top + row);
		}
	}
}
