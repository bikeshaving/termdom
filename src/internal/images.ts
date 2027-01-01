/**
 * Raster images: decoding PNG, JPEG, GIF and BMP into RGBA bitmaps,
 * encoding a bitmap as PNG, and sampling a bitmap down to the two
 * pixels a cell shows.
 *
 * A cell draws two pixels stacked: the lower half block (U+2584) in the
 * foreground color under the background color. An image drawn that way
 * scrolls, clips and diffs like any other text, over SSH and inside tmux
 * too. A terminal that draws the kitty graphics protocol is sent the
 * pixels themselves instead (see kitty.ts).
 *
 * Nothing here touches the DOM. The elements register what they hold,
 * and the canvas and the painter read it back through the registry at
 * the bottom.
 */
import type {Caret, CellGrid} from "./cells.ts";
import type * as ImageCodecs from "./imagecodecs.ts";
import {requireFromSource} from "./require.ts";
import {clearTimeout, dateNow, performanceNow, setTimeout} from "./timers.ts";

/** Straight (not premultiplied) RGBA, four bytes a pixel, rows top down. */
export interface Bitmap {
	width: number;
	height: number;
	data: Uint8ClampedArray;
	// The size the image is, when its pixels were kept smaller than that.
	// Everything outside the pixels themselves measures this one.
	naturalWidth?: number;
	naturalHeight?: number;

	// The pixels at that full size, which a canvas draws from.
	full?: Uint8ClampedArray;

	// How many times the pixels were decoded again.
	version?: number;
	kept?: KeptPixels;
	source?: PixelSource;
}

// An image's place among those keeping pixels. It outlives the image, so it
// holds nothing of it.
interface KeptPixels {
	image: WeakRef<Bitmap>;
	bytes: number;
	// The value of `drawing` when it was last drawn.
	drawn: number;
	// Kept to the larger budgets: its pixels can't come back, or they are
	// for a canvas, which wants them at once.
	lasting: boolean;
}

// How a page's image gets its pixels back.
interface PixelSource {
	file: Uint8Array;
	repaint: () => void;
	decoder: ImageDecoder;
	pixels: "decoded" | "shrunk" | "decoding";
	// Whether a canvas asked for the full pixels, which it does once.
	full: "unasked" | "wanted" | "given";
}

export function getNaturalWidth(bitmap: Bitmap): number {
	return bitmap.naturalWidth ?? bitmap.width;
}

export function getNaturalHeight(bitmap: Bitmap): number {
	return bitmap.naturalHeight ?? bitmap.height;
}

/**
 * The image at its natural size: its full pixels, or the kept ones
 * scaled back up.
 */
export function getFullBitmap(bitmap: Bitmap): Bitmap {
	const width = getNaturalWidth(bitmap);
	const height = getNaturalHeight(bitmap);
	if (width === bitmap.width && height === bitmap.height) {
		return bitmap;
	}
	return {
		width,
		height,
		data: bitmap.full ?? sampleBitmap(bitmap, width, height),
	};
}

/**
 * The pixels to sample a drawing from: the full ones while they are
 * kept, and otherwise those kept, which sampleBitmap reads at natural
 * coordinates. Never the full size rebuilt, which for a large image let
 * go of its full pixels would allocate it whole on every draw.
 */
export function getSampleSource(bitmap: Bitmap): Bitmap {
	return bitmap.full === undefined ? bitmap : getFullBitmap(bitmap);
}

// The most bytes of full-size pixels all images hold together. Past it the
// oldest let theirs go, and a canvas, the only thing that reads them, draws
// from the pixels kept. The newest keeps its own up to a 16-megapixel photo's,
// for a page that draws each image as it loads. Images whose pixels must
// last hold theirs until all together pass that much too.
export const MAX_FULL_BYTES = 16 << 20;
const MAX_LASTING_FULL_BYTES = 64 << 20;

// The images holding full pixels, oldest first.
const fullBitmaps = new Set<{image: WeakRef<Bitmap>; bytes: number}>();
let fullBytes = 0;

// Counts `bitmap`'s full pixels against what images may hold.
export function keepFull(bitmap: Bitmap): Bitmap {
	if (bitmap.full === undefined) {
		return bitmap;
	}
	// eslint-disable-next-line no-restricted-globals
	const image = new WeakRef(bitmap);
	fullBitmaps.add({image, bytes: bitmap.full.length});
	fullBytes += bitmap.full.length;
	for (const entry of fullBitmaps) {
		const image = entry.image.deref();
		const kept = image?.kept;
		if (fullBytes <= MAX_FULL_BYTES) {
			break;
		}
		if (
			(image === bitmap && entry.bytes <= MAX_LASTING_FULL_BYTES) ||
			(kept?.lasting && fullBytes <= MAX_LASTING_FULL_BYTES)
		) {
			continue;
		}
		if (image !== undefined) {
			delete image.full;
		}
		fullBitmaps.delete(entry);
		fullBytes -= entry.bytes;
	}
	return bitmap;
}

/**
 * The largest image anything here allocates: 32768 pixels to a side and
 * 2^26 in all, 256 MB as RGBA. A file states its size before its
 * pixels, so a few bytes can ask for any amount of memory. Like a
 * browser, a decoder refuses a size past these before it allocates.
 */
const MAX_IMAGE_SIDE = 32768;
export const MAX_IMAGE_PIXELS = 1 << 26;

/** Throws for a size an image may not have. */
export function checkImageSize(
	width: number,
	height: number,
	format: string,
): void {
	if (
		!Number.isInteger(width) ||
		!Number.isInteger(height) ||
		width <= 0 ||
		height <= 0
	) {
		throw new Error(`The ${format} image has no size`);
	}
	if (
		width > MAX_IMAGE_SIDE ||
		height > MAX_IMAGE_SIDE ||
		width * height > MAX_IMAGE_PIXELS
	) {
		throw new Error(
			`The ${format} image is ${width} by ${height} pixels, more than an image may be`,
		);
	}
}

// A browser decodes on another thread. On one, a decoder hands the event
// loop a turn this often, so a large image does not stall the page
// while it decodes.
const DECODE_SLICE_MS = 16;

// Returns a promise to await when a turn is due, and undefined between.
// Past `deadline`, a time from Date.now(), the promise rejects instead.
export function createYielder(
	deadline: number,
): () => Promise<void> | undefined {
	let last = performanceNow();
	return () => {
		if (performanceNow() - last < DECODE_SLICE_MS) {
			return undefined;
		}
		return new Promise<void>((resolve, reject) => {
			setTimeout(() => {
				last = performanceNow();
				if (dateNow() > deadline) {
					reject(new Error("The image took too long to decode"));
				} else {
					resolve();
				}
			}, 0);
		});
	};
}

/**
 * The most pixels a decoded image draws to cells from, 4 MB of them. A
 * terminal shows a few hundred thousand at most, so a larger image is
 * also kept averaged down to this, and reports its full size as its
 * natural size. Its full pixels stay beside that copy, as a browser keeps
 * an image decoded, for a canvas to draw.
 */
export const MAX_KEPT_PIXELS = 1 << 20;

/** The image as a page keeps it: at most MAX_KEPT_PIXELS to draw cells from. */
export function keepAtMost(bitmap: Bitmap): Bitmap {
	const {width, height} = bitmap;
	if (width * height <= MAX_KEPT_PIXELS) {
		return bitmap;
	}
	const scale = Math.sqrt(MAX_KEPT_PIXELS / (width * height));
	const keptWidth = Math.max(1, Math.floor(width * scale));
	const keptHeight = Math.max(1, Math.floor(height * scale));
	return {
		width: keptWidth,
		height: keptHeight,
		data: sampleBitmap(bitmap, keptWidth, keptHeight),
		naturalWidth: width,
		naturalHeight: height,
		full: bitmap.data,
	};
}

// The most bytes of pixels a process's images keep to draw from, all
// together: 16 images of a megapixel. Past it the images drawn longest ago
// are kept smaller, halved on each side down to MIN_KEPT_SIDE, and decoded
// again if they are drawn larger than that. Images already let go are
// forgotten first. Those whose pixels must last are left alone until all
// together pass MAX_LASTING_BYTES.
const MAX_KEPT_BYTES = 64 << 20;
const MAX_LASTING_BYTES = 256 << 20;
let maxKeptBytes = MAX_KEPT_BYTES;
let maxLastingBytes = MAX_LASTING_BYTES;
const MIN_KEPT_SIDE = 64;

// The images keeping pixels, the one drawn longest ago first.
const keptBitmaps = new Set<KeptPixels>();
let keptBytes = 0;

// Counts the times pages were drawn after new pixels came in. What was drawn
// in the latest is on the screen, and is not kept smaller to make room: two
// images that each took the other's room would decode forever.
let drawing = 0;
let pixelsArrived = false;

/** For tests: the budgets, and to forget every image kept so far. */
export function setKeptBudget(bytes?: number, lasting = bytes): void {
	maxKeptBytes = bytes ?? MAX_KEPT_BYTES;
	maxLastingBytes = lasting ?? MAX_LASTING_BYTES;
	keptBitmaps.clear();
	keptBytes = 0;
}

/**
 * Counts `bitmap` against the budget, keeping others smaller past it. With
 * its `file`, a `repaint` and a `decoder`, its pixels can come back.
 * `lasting` is for an image a canvas is likely to draw.
 */
export function keepWithinBudget(
	bitmap: Bitmap,
	file: Uint8Array | null = null,
	repaint: (() => void) | null = null,
	decoder: ImageDecoder | null = null,
	lasting = false,
): Bitmap {
	const bytes = bitmap.data.length;
	// Keeping a file larger than the pixels would save nothing.
	if (
		repaint !== null && decoder !== null && file !== null && file.length < bytes
	) {
		bitmap.source = {
			file,
			repaint,
			decoder,
			pixels: "decoded",
			full: "unasked",
		};
	}
	bitmap.kept = {
		// eslint-disable-next-line no-restricted-globals
		image: new WeakRef(bitmap),
		bytes,
		drawn: -1,
		lasting: lasting || bitmap.source === undefined,
	};
	keptBitmaps.add(bitmap.kept);
	keptBytes += bytes;
	pixelsArrived = true;
	shrinkOthers(bitmap);
	return bitmap;
}

// Brings the pixels kept back within the budget, leaving `bitmap` whole.
function shrinkOthers(bitmap: Bitmap): void {
	if (keptBytes <= maxKeptBytes) {
		return;
	}
	for (const kept of keptBitmaps) {
		if (kept.image.deref() === undefined) {
			keptBitmaps.delete(kept);
			keptBytes -= kept.bytes;
		}
	}
	let shrank = true;
	while (keptBytes > maxKeptBytes && shrank) {
		shrank = false;
		for (const kept of keptBitmaps) {
			if (keptBytes <= maxKeptBytes) {
				break;
			}
			const image = kept.image.deref();
			if (
				image === undefined ||
				image === bitmap ||
				kept.drawn === drawing ||
				(kept.lasting && keptBytes <= maxLastingBytes)
			) {
				continue;
			}
			const bytes = keepSmaller(image);
			if (bytes < kept.bytes) {
				keptBytes -= kept.bytes - bytes;
				kept.bytes = bytes;
				if (image.source?.pixels === "decoded") {
					image.source.pixels = "shrunk";
				}
				shrank = true;
			}
		}
	}
}

// Moves `bitmap` behind the images drawn before it.
function touchKept(bitmap: Bitmap): void {
	if (pixelsArrived) {
		pixelsArrived = false;
		drawing++;
	}
	const {kept} = bitmap;
	if (kept !== undefined && keptBitmaps.delete(kept)) {
		keptBitmaps.add(kept);
		kept.drawn = drawing;
	}
}

/**
 * Notes that `bitmap` is being drawn `width` by `height` pixels. One kept
 * smaller than that draws from what it has and is decoded again, as a
 * browser does with an image that comes back into view.
 */
export function noteDrawn(bitmap: Bitmap, width: number, height: number): void {
	touchKept(bitmap);
	if (
		bitmap.source?.pixels === "shrunk" &&
		(bitmap.width < width || bitmap.height < height)
	) {
		decodeAgain(bitmap, bitmap.source);
	}
}

/**
 * Notes that a canvas is reading `bitmap`, which it can't wait for. What the
 * image no longer has is decoded again for the next time.
 */
export function noteRead(bitmap: Bitmap): void {
	touchKept(bitmap);
	if (bitmap.kept !== undefined) {
		bitmap.kept.lasting = true;
	}
	const {source} = bitmap;
	if (source === undefined) {
		return;
	}
	const pixels = getNaturalWidth(bitmap) * getNaturalHeight(bitmap);
	const lacksFull =
		bitmap.full === undefined &&
		source.full === "unasked" &&
		pixels > MAX_KEPT_PIXELS &&
		pixels * 4 <= MAX_LASTING_FULL_BYTES;
	if (lacksFull) {
		source.full = "wanted";
	}
	if (
		source.pixels === "shrunk" || (lacksFull && source.pixels === "decoded")
	) {
		decodeAgain(bitmap, source);
	}
}

function decodeAgain(bitmap: Bitmap, source: PixelSource): void {
	source.pixels = "decoding";
	source.decoder.queue(source.file).then(
		(decoded) => restorePixels(bitmap, source, decoded),
		// The pixels it still has are all it will have.
		() => {
			delete bitmap.source;
		},
	);
}

function restorePixels(
	bitmap: Bitmap,
	source: PixelSource,
	decoded: Bitmap,
): void {
	bitmap.width = decoded.width;
	bitmap.height = decoded.height;
	bitmap.data = decoded.data;
	bitmap.version = (bitmap.version ?? 0) + 1;
	source.pixels = "decoded";
	if (source.full === "wanted") {
		source.full = "given";
		bitmap.full = decoded.full;
		keepFull(bitmap);
	}
	const {kept} = bitmap;
	if (kept !== undefined && keptBitmaps.has(kept)) {
		keptBytes += decoded.data.length - kept.bytes;
		kept.bytes = decoded.data.length;
		kept.drawn = drawing;
		shrinkOthers(bitmap);
	}
	pixelsArrived = true;
	source.repaint();
}

// Halves the pixels an image keeps on each side, down to MIN_KEPT_SIDE,
// and returns the bytes it keeps. Its natural size stays what it was.
function keepSmaller(bitmap: Bitmap): number {
	const {width, height} = bitmap;
	if (width <= MIN_KEPT_SIDE && height <= MIN_KEPT_SIDE) {
		return bitmap.data.length;
	}
	const keptWidth = Math.max(1, Math.ceil(width / 2));
	const keptHeight = Math.max(1, Math.ceil(height / 2));
	bitmap.naturalWidth ??= width;
	bitmap.naturalHeight ??= height;
	bitmap.data = halveBitmap(bitmap);
	bitmap.width = keptWidth;
	bitmap.height = keptHeight;
	return bitmap.data.length;
}

declare const require: (id: string) => unknown;

let imageCodecs: typeof ImageCodecs | null = null;

/**
 * The codecs, loaded the first time an image decodes or a page encodes
 * one. No other module imports imagecodecs.ts for its values.
 */
export function loadImageCodecs(): typeof ImageCodecs {
	if (imageCodecs === null) {
		try {
			imageCodecs = require("./imagecodecs.ts") as typeof ImageCodecs;
		} catch (error) {
			imageCodecs =
				requireFromSource("./imagecodecs.ts", error) as typeof ImageCodecs;
		}
	}
	return imageCodecs;
}

/**
 * Decode, and keep at most MAX_KEPT_PIXELS. A decode still running at
 * `deadline` stops at its next yield.
 */
export async function decodeImageForPage(
	bytes: Uint8Array,
	deadline = Infinity,
): Promise<Bitmap> {
	return keepAtMost(await loadImageCodecs().decodeImage(bytes, deadline));
}

export function createBitmap(width: number, height: number): Bitmap {
	return {width, height, data: new Uint8ClampedArray(width * height * 4)};
}

// ---------------------------------------------------------------------------
// Sampling into cells.

let samplings = 0;

/** How many times an image has been scaled, for tests to count. */
export function getSamplings(): number {
	return samplings;
}

/**
 * The image's pixels averaged down (or repeated up) to `outWidth` by
 * `outHeight` pixels, from the source rectangle. Each output pixel is
 * the coverage-weighted average of the source pixels under it, with
 * alpha weighting the color so a transparent pixel's color does not
 * bleed in. A cell shows two of these pixels stacked, so a box of cells
 * samples twice as many rows as it has.
 */
export function sampleBitmap(
	bitmap: Bitmap,
	outWidth: number,
	outHeight: number,
	natural: {x: number; y: number; width: number; height: number} = {
		x: 0,
		y: 0,
		width: getNaturalWidth(bitmap),
		height: getNaturalHeight(bitmap),
	},
	smooth = true,
): Uint8ClampedArray {
	if (import.meta.litest) {
		samplings++;
	}
	const out = new Uint8ClampedArray(Math.max(0, outWidth * outHeight * 4));
	if (
		outWidth <= 0 || outHeight <= 0 || natural.width <= 0 || natural.height <= 0
	) {
		return out;
	}
	const {width, height, data} = bitmap;
	// The rectangle is in the image's natural pixels, and the pixels kept
	// may be fewer.
	const keptX = width / getNaturalWidth(bitmap);
	const keptY = height / getNaturalHeight(bitmap);
	const source = {
		x: natural.x * keptX,
		y: natural.y * keptY,
		width: natural.width * keptX,
		height: natural.height * keptY,
	};
	const scaleX = source.width / outWidth;
	const scaleY = source.height / outHeight;
	for (let oy = 0; oy < outHeight; oy++) {
		const y0 = source.y + oy * scaleY;
		const y1 = y0 + scaleY;
		for (let ox = 0; ox < outWidth; ox++) {
			const x0 = source.x + ox * scaleX;
			const x1 = x0 + scaleX;
			const at = (oy * outWidth + ox) * 4;
			// Upscaled, or asked for crisp pixels: the nearest one.
			if (!smooth || (scaleX <= 1 && scaleY <= 1)) {
				const sx = Math.min(width - 1, Math.max(0, Math.floor((x0 + x1) / 2)));
				const sy = Math.min(height - 1, Math.max(0, Math.floor((y0 + y1) / 2)));
				const from = (sy * width + sx) * 4;
				out[at] = data[from];
				out[at + 1] = data[from + 1];
				out[at + 2] = data[from + 2];
				out[at + 3] = data[from + 3];
				continue;
			}
			let r = 0;
			let g = 0;
			let b = 0;
			let a = 0;
			let area = 0;
			const yStart = Math.max(0, Math.floor(y0));
			const yEnd = Math.min(height, Math.ceil(y1));
			const xStart = Math.max(0, Math.floor(x0));
			const xEnd = Math.min(width, Math.ceil(x1));
			for (let sy = yStart; sy < yEnd; sy++) {
				const cover = Math.min(sy + 1, y1) - Math.max(sy, y0);
				for (let sx = xStart; sx < xEnd; sx++) {
					const weight = cover * (Math.min(sx + 1, x1) - Math.max(sx, x0));
					const from = (sy * width + sx) * 4;
					const alpha = data[from + 3] * weight;
					r += data[from] * alpha;
					g += data[from + 1] * alpha;
					b += data[from + 2] * alpha;
					a += alpha;
					area += weight;
				}
			}
			if (a > 0) {
				out[at] = r / a;
				out[at + 1] = g / a;
				out[at + 2] = b / a;
				out[at + 3] = a / area;
			}
		}
	}
	return out;
}

/**
 * Draws a bitmap, scaled to the size of `place`, into `pixels`. Only the
 * part inside `cut` is drawn. `sampled` keeps each part's pixels for a later
 * copy cut the same way.
 */
export function drawBitmap(
	pixels: Uint8ClampedArray,
	stride: number,
	bitmap: Bitmap,
	place: {x: number; y: number; width: number; height: number},
	cut: {left: number; top: number; right: number; bottom: number},
	smooth = true,
	sampled: Map<string, Uint8ClampedArray> | null = null,
): void {
	const width = cut.right - cut.left;
	const height = cut.bottom - cut.top;
	const x = cut.left - place.x;
	const y = cut.top - place.y;
	const key = `${x},${y},${width},${height}`;
	let part = sampled?.get(key);
	if (part === undefined) {
		noteDrawn(bitmap, place.width, place.height);
		const scaleX = getNaturalWidth(bitmap) / place.width;
		const scaleY = getNaturalHeight(bitmap) / place.height;
		part = sampleBitmap(
			bitmap,
			width,
			height,
			{
				x: x * scaleX,
				y: y * scaleY,
				width: width * scaleX,
				height: height * scaleY,
			},
			smooth,
		);
		sampled?.set(key, part);
	}
	for (let row = 0; row < height; row++) {
		pixels.set(
			part.subarray(row * width * 4, (row + 1) * width * 4),
			((cut.top + row) * stride + cut.left) * 4,
		);
	}
}

/**
 * The bitmap at half its size, each pixel the average of four. Opaque pixels
 * are averaged as whole words, two channels at a time.
 */
export function halveBitmap(bitmap: Bitmap): Uint8ClampedArray {
	const {width, height, data} = bitmap;
	if (width % 2 !== 0 || height % 2 !== 0 || data.byteOffset % 4 !== 0) {
		return sampleBitmap(bitmap, Math.ceil(width / 2), Math.ceil(height / 2));
	}
	const from = new Uint32Array(data.buffer, data.byteOffset, width * height);
	const out = new Uint32Array((width * height) / 4);
	let at = 0;
	for (let y = 0; y < height; y += 2) {
		const end = (y + 1) * width;
		for (let i = y * width; i < end; i += 2) {
			const a = from[i];
			const b = from[i + 1];
			const c = from[i + width];
			const d = from[i + width + 1];
			if ((a & b & c & d) >>> 24 !== 255) {
				return sampleBitmap(bitmap, width / 2, height / 2);
			}
			const even =
				(a & 0xff00ff) +
				(b & 0xff00ff) +
				(c & 0xff00ff) +
				(d & 0xff00ff) +
				0x20002;
			const green =
				((a >>> 8) & 0xff) +
				((b >>> 8) & 0xff) +
				((c >>> 8) & 0xff) +
				((d >>> 8) & 0xff) +
				2;
			out[at++] =
				((even >>> 2) & 0xff00ff) | ((green << 6) & 0xff00) | 0xff000000;
		}
	}
	return new Uint8ClampedArray(out.buffer);
}

/**
 * The average of the pixels in a rectangle of the bitmap, weighted by how
 * much of each the rectangle covers and by alpha, as RGBA.
 */
export function averageBitmap(
	bitmap: Bitmap,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
): [number, number, number, number] {
	const {width, height, data} = bitmap;
	let r = 0;
	let g = 0;
	let b = 0;
	let a = 0;
	let area = 0;
	for (let sy = Math.max(0, Math.floor(y0));
		sy < Math.min(height, Math.ceil(y1));
		sy++) {
		const cover = Math.min(sy + 1, y1) - Math.max(sy, y0);
		for (let sx = Math.max(0, Math.floor(x0));
			sx < Math.min(width, Math.ceil(x1));
			sx++) {
			const weight = cover * (Math.min(sx + 1, x1) - Math.max(sx, x0));
			const at = (sy * width + sx) * 4;
			const alpha = data[at + 3] * weight;
			r += data[at] * alpha;
			g += data[at + 1] * alpha;
			b += data[at + 2] * alpha;
			a += alpha;
			area += weight;
		}
	}
	return a > 0 ? [r / a, g / a, b / a, a / area] : [0, 0, 0, 0];
}

// ---------------------------------------------------------------------------
// The registry: what an <img>, a <canvas> or an ImageBitmap holds, for
// drawImage() and the painter to read without knowing the elements.

/**
 * An image a grid shows, `cols` by `rows` cells, and the grid's cells
 * that show a part of it: each one's place in the grid, the cell of the
 * image it shows, and the background under it.
 */
export interface GridImage {
	// Names the image and its pixels among the ones any grid shows.
	key: string;
	version: number;
	bitmap: Bitmap;
	cols: number;
	rows: number;
	cells: Array<{
		row: number;
		col: number;
		imageRow: number;
		imageCol: number;
		bg: number | null;
	}>;
}

/** What a replaced element shows. */
export type ReplacedContent =
	{
		kind: "bitmap";
		bitmap: Bitmap;
		// Bumped on every change, for caches keyed on the pixels.
		version: number;
		// Whether the pixels a cell covers are averaged. Off, each cell
		// takes the nearest pixel.
		smooth: boolean;
		// Pixels per CSS pixel, for an image chosen from a srcset.
		density?: number;
	} |
	// A canvas not drawn on yet: its size, and nothing to paint.
	{kind: "blank"; width: number; height: number} |
	{
		kind: "grid";
		// The canvas's width and height attributes, in CSS pixels.
		width: number;
		height: number;
		// The grid resized to the cells its box holds.
		fit(cols: number, rows: number): CellGrid;
		version: number;
		// Where in the grid the terminal's cursor goes, as a frame's focused
		// field puts it, read once the grid is fitted. None for no caret.
		caret?: () => Caret | null;
		// The images the grid's cells show, read once the grid is fitted.
		images?: () => GridImage[];
	} |
	{
		kind: "text";
		text: string;
		loading: boolean;
		// The size an image's attributes give it before it loads.
		expected: {width: number; height: number} | null;
	} |
	null;

const replacedSources = new WeakMap<object, () => ReplacedContent>();

export function registerReplacedContent(
	owner: object,
	read: () => ReplacedContent,
): void {
	replacedSources.set(owner, read);
}

export function unregisterReplacedContent(owner: object): void {
	replacedSources.delete(owner);
}

export function getReplacedContent(owner: object): ReplacedContent {
	return replacedSources.get(owner)?.() ?? null;
}

/** Whether the element draws what the registry holds instead of children. */
export function isReplacedElement(owner: object): boolean {
	return replacedSources.has(owner);
}

// ---------------------------------------------------------------------------
// Reading what a src names.

/**
 * The URL a src names, against the document's URL, or null. A relative
 * src in a document with no URL of its own, at about:blank, names
 * nothing.
 */
export function resolveImageURL(src: string, base: string): string | null {
	// A Windows path's drive letter would read as a URL scheme.
	if (/^[a-z]:[\\/]/i.test(src)) {
		return new URL(`file:///${src.replace(/\\/g, "/")}`).href;
	}
	return URL.canParse(src, base) ? new URL(src, base).href : null;
}

/** The most bytes an image file may have before it decodes. */
export const MAX_IMAGE_BYTES = 1 << 26;

function checkImageBytes(length: number): void {
	if (length > MAX_IMAGE_BYTES) {
		throw new Error(`The image file is more than ${MAX_IMAGE_BYTES} bytes`);
	}
}

/**
 * The image types the decoders read, for a request's Accept header, so a
 * server that picks a format by it picks one of these.
 */
export const IMAGE_ACCEPT =
	"image/webp,image/png,image/jpeg,image/gif,image/bmp;q=0.9,*/*;q=0.5";

/**
 * A response's bytes, up to MAX_IMAGE_BYTES: by its declared length when
 * it has one, and while reading when it has not.
 */
export async function readImageResponse(
	response: Response,
): Promise<Uint8Array> {
	// A body left unread holds its connection open.
	const discard = () => response.body?.cancel().catch(() => {});
	if (!response.ok) {
		await discard();
		throw new Error(`The image request failed with status ${response.status}`);
	}
	const declared = Number(response.headers.get("content-length") ?? NaN);
	if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
		await discard();
		checkImageBytes(declared);
	}
	if (response.body === null) {
		return new Uint8Array(0);
	}
	// The length a server declares is not a promise. The body is read
	// a piece at a time and given up past the limit.
	const reader = response.body.getReader();
	const pieces: Uint8Array[] = [];
	let length = 0;
	for (;;) {
		const {done, value} = await reader.read();
		if (done) {
			break;
		}
		length += value.length;
		if (length > MAX_IMAGE_BYTES) {
			await reader.cancel().catch(() => {});
			checkImageBytes(length);
		}
		pieces.push(value);
	}
	const bytes = new Uint8Array(length);
	let at = 0;
	for (const piece of pieces) {
		bytes.set(piece, at);
		at += piece.length;
	}
	return bytes;
}

// ---------------------------------------------------------------------------
// Decoding off the page's thread.

/**
 * How long an image may take to decode. Past it, the worker is ended,
 * which ends the decode with it, or the decode here stops at its next
 * yield, and the image fails.
 */
export const DECODE_TIMEOUT_MS = 10_000;
// A worker with nothing to do is ended, so it keeps the runtime alive for
// a second at most.
const WORKER_IDLE_MS = 1_000;

/**
 * A thread of the app's own that runs `@b9g/termdom/image-worker`: a web
 * Worker, or anything that passes messages to one and back.
 */
export interface ImageWorker {
	postMessage(message: unknown, transfer: Transferable[]): void;
	addEventListener(
		type: "message" | "error",
		listener: (event: any) => void,
	): void;
	removeEventListener(
		type: "message" | "error",
		listener: (event: any) => void,
	): void;
}

interface DecodeWorker {
	post(message: unknown, transfer: Transferable[]): void;
	terminate(): void;
}

interface Job {
	bytes: Uint8Array;
	resolve(bitmap: Bitmap): void;
	reject(error: unknown): void;
	// Called when the job leaves the line to decode.
	started(): void;
}

interface WorkerState {
	worker: DecodeWorker;
	// Until the worker says it started, a failure means it cannot start.
	ready: boolean;
	idle: ReturnType<typeof setTimeout> | null;
}

interface RunningDecode {
	job: Job;
	id: string;
	timer: ReturnType<typeof setTimeout> | null;
}

let workerURL: URL | null = null;
let nextRequest = 0;
// Two copies of this module can share an app's worker, and each hears all
// its answers.
const REQUESTS = Math.random().toString(36).slice(2);

/** What marks TermDOM's messages, on a worker that may carry others. */
export const MESSAGE_TYPE = "termdom-image";

/**
 * Decodes images one at a time, in the order they ask. A decode's time
 * limit then counts its own work and not the line ahead of it, and one
 * decode's memory is all the decoding a page holds at once.
 */
export class ImageDecoder {
	// The app's worker, or null to start TermDOM's own.
	given: ImageWorker | null;
	waiting: Job[];
	running: RunningDecode | null;
	current: WorkerState | null;
	// False once a worker fails to start, and decoding stays here. An app's
	// worker that fails is asked whether it still runs, and used again once it
	// answers.
	workersWork: boolean;
	users: number;

	constructor(given: ImageWorker | null) {
		this.given = given;
		this.waiting = [];
		this.running = null;
		this.current = null;
		this.workersWork = true;
		this.users = 0;
	}

	/**
	 * Decode on a worker thread, where the runtime has one, so a large image
	 * does not stall the page. Where no worker starts, the decode runs here,
	 * a slice at a time. Either way it stops past DECODE_TIMEOUT_MS. A page that
	 * shows the image passes `repaint`, called when pixels it let go come back,
	 * and `lasting` for one a canvas is likely to draw.
	 */
	async decode(
		bytes: Uint8Array,
		signal?: AbortSignal,
		repaint?: () => void,
		lasting = false,
	): Promise<Bitmap> {
		const bitmap = await this.queue(bytes, signal);
		return keepFull(keepWithinBudget(bitmap, bytes, repaint, this, lasting));
	}

	queue(bytes: Uint8Array, signal?: AbortSignal): Promise<Bitmap> {
		return new Promise<Bitmap>((resolve, reject) => {
			if (signal?.aborted) {
				reject(signal.reason);
				return;
			}
			const job: Job = {bytes, resolve, reject, started: () => {}};
			// A decode that has not started is dropped, with its bytes. One
			// that has runs to its end or its time limit.
			if (signal !== undefined) {
				const onAbort = () => {
					const index = this.waiting.indexOf(job);
					if (index !== -1) {
						this.waiting.splice(index, 1);
						reject(signal.reason);
					}
				};
				signal.addEventListener("abort", onAbort, {once: true});
				job.started = () => signal.removeEventListener("abort", onAbort);
			}
			this.waiting.push(job);
			this.startNext();
		});
	}

	startNext(): void {
		if (this.running !== null) {
			return;
		}
		const job = this.waiting.shift();
		job?.started();
		if (job === undefined) {
			const idle = this.current;
			if (this.given !== null) {
				if (idle !== null && this.users === 0) {
					this.endWorker(idle);
				}
			} else if (idle !== null && idle.idle === null) {
				idle.idle = setTimeout(() => this.endWorker(idle), WORKER_IDLE_MS);
			}
			return;
		}
		const id = `${REQUESTS}-${nextRequest++}`;
		const state = this.workersWork ? this.getWorker() : null;
		if (state === null) {
			this.running = {job, id, timer: null};
			decodeImageForPage(job.bytes, dateNow() + DECODE_TIMEOUT_MS)
				.then(job.resolve, job.reject)
				.finally(() => {
					this.running = null;
					this.startNext();
				});
			return;
		}
		if (state.idle !== null) {
			clearTimeout(state.idle);
			state.idle = null;
		}
		this.running = {job, id, timer: this.startTimer(id, state)};
		// A copy the worker can take, whatever buffer the bytes sit in. The
		// job keeps its own, in case the worker never starts.
		const copy = job.bytes.slice();
		try {
			state.worker.post(
				{type: MESSAGE_TYPE, id, bytes: copy.buffer},
				[copy.buffer],
			);
		} catch (_error) {
			this.decodeHere();
		}
	}

	// Decodes the running image on this thread, and those after it.
	decodeHere(): void {
		this.workersWork = false;
		if (this.running !== null) {
			const {job, timer} = this.running;
			if (timer !== null) {
				clearTimeout(timer);
			}
			this.running = null;
			this.waiting.unshift(job);
		}
		this.startNext();
	}

	// Leaves an app's worker unused until it answers that it runs.
	askWhetherReady(state: WorkerState): void {
		this.workersWork = false;
		try {
			state.worker.post({type: MESSAGE_TYPE}, []);
		} catch (_error) {
			// It can't be reached.
		}
	}

	// The running decode's time limit, counted again once the worker is
	// ready, so a worker's start does not count against its first image.
	startTimer(id: string, state: WorkerState): ReturnType<typeof setTimeout> {
		return setTimeout(() => {
			if (this.running?.id !== id) {
				return;
			}
			if (this.given !== null && !state.ready) {
				this.decodeHere();
				return;
			}
			const {job} = this.running;
			this.running = null;
			job.reject(
				new Error(`The image took more than ${DECODE_TIMEOUT_MS} ms to decode`),
			);
			// Ending the worker ends the decode. A new one takes the next image.
			// An app's worker stops the decode itself.
			if (this.given === null) {
				this.endWorker(state);
			} else {
				this.askWhetherReady(state);
			}
			this.startNext();
		}, DECODE_TIMEOUT_MS);
	}

	finish(id: string, settle: (job: Job) => void): void {
		if (this.running?.id !== id) {
			return;
		}
		const {job, timer} = this.running;
		if (timer !== null) {
			clearTimeout(timer);
		}
		this.running = null;
		settle(job);
		this.startNext();
	}

	getWorker(): WorkerState | null {
		if (this.current !== null) {
			return this.current;
		}
		const url = workerURL;
		if (this.given === null && url === null) {
			return null;
		}
		let state: WorkerState | null = null;
		const onMessage = (data: unknown) => {
			if (
				state === null ||
				this.current !== state ||
				typeof data !== "object" ||
				data === null
			) {
				return;
			}
			const message = data as {
				type?: unknown;
				ready?: boolean;
				id?: string;
				width?: number;
				height?: number;
				naturalWidth?: number;
				naturalHeight?: number;
				data?: ArrayBuffer;
				full?: ArrayBuffer;
				error?: string;
			};
			if (message.type !== MESSAGE_TYPE) {
				return;
			}
			state.ready = true;
			if (this.given !== null) {
				this.workersWork = true;
			}
			if (message.ready) {
				if (this.running !== null && this.running.timer !== null) {
					clearTimeout(this.running.timer);
					this.running.timer = this.startTimer(this.running.id, state);
				}
				return;
			}
			if (message.id === undefined) {
				return;
			}
			this.finish(message.id, (job) => {
				if (message.error !== undefined) {
					job.reject(new Error(message.error));
				} else {
					job.resolve({
						width: message.width!,
						height: message.height!,
						data: new Uint8ClampedArray(message.data!),
						naturalWidth: message.naturalWidth,
						naturalHeight: message.naturalHeight,
						full: message.full && new Uint8ClampedArray(message.full),
					});
				}
			});
		};
		const onError = (error: unknown) => {
			if (state === null || this.current !== state) {
				return;
			}
			const started = state.ready;
			if (this.given === null) {
				this.endWorker(state);
			} else {
				state.ready = false;
				this.askWhetherReady(state);
			}
			if (!started) {
				this.decodeHere();
				return;
			}
			// It started and then failed on this image. The image fails, and a
			// new worker takes the next.
			if (this.running !== null) {
				this.finish(this.running.id, (job) =>
					job.reject(
						new Error(
							(error as {message?: string} | null)?.message ||
								"The image decoder failed",
						),
					),
				);
			}
		};
		const worker = this.given === null
			? startWorker(url!, onMessage, onError)
			: listenTo(this.given, onMessage, onError);
		if (worker === null) {
			this.workersWork = false;
			return null;
		}
		state = {worker, ready: false, idle: null};
		this.current = state;
		return state;
	}

	endWorker(state: WorkerState): void {
		if (this.current === state) {
			this.current = null;
		}
		if (state.idle !== null) {
			clearTimeout(state.idle);
			state.idle = null;
		}
		state.worker.terminate();
	}

	// An app's worker is heard from the start, so that one that fails to load
	// is known to by the first image. It is sent nothing until then, since an
	// app can start its thread for the first message.
	retain(): void {
		this.users++;
		if (this.given !== null) {
			this.getWorker();
		}
	}

	// A running worker keeps the runtime alive, so when the last TermDOM that
	// may decode is disposed the worker ends with it, and with it any decode
	// still running.
	release(): void {
		this.users = Math.max(0, this.users - 1);
		if (this.users > 0 || this.current === null) {
			return;
		}
		if (this.running !== null && this.running.timer !== null) {
			clearTimeout(this.running.timer);
			const {job} = this.running;
			this.running = null;
			job.reject(new DOMException("The decoder was closed", "AbortError"));
		}
		this.endWorker(this.current);
	}
}

/** Decodes for every TermDOM given no worker of its own. */
export const sharedDecoder = new ImageDecoder(null);

const givenDecoders = new WeakMap<ImageWorker, ImageDecoder>();

/** The one decoder of an app's worker, however many TermDOMs share it. */
export function getImageDecoder(worker: ImageWorker | null): ImageDecoder {
	if (worker === null) {
		return sharedDecoder;
	}
	let decoder = givenDecoders.get(worker);
	if (decoder === undefined) {
		givenDecoders.set(worker, (decoder = new ImageDecoder(worker)));
	}
	return decoder;
}

/** The module src/image-decode.worker.ts builds to, which decodes off-thread. */
export function setDecodeWorkerURL(url: URL | null): void {
	const decoder = sharedDecoder;
	if (decoder.current !== null) {
		decoder.endWorker(decoder.current);
	}
	workerURL = url;
	decoder.workersWork = url !== null;
	// An image the ended worker had goes to whatever decodes next.
	if (decoder.running !== null && decoder.running.timer !== null) {
		clearTimeout(decoder.running.timer);
		decoder.waiting.unshift(decoder.running.job);
		decoder.running = null;
		decoder.startNext();
	}
}

interface WebWorker {
	postMessage(message: unknown, transfer: Transferable[]): void;
	addEventListener(type: string, listener: (event: any) => void): void;
	terminate(): void;
}

// The runtime's own web Worker, where it has one: Bun, a browser,
// and Node from 26.9 with --experimental-web-worker. Without one, images
// decode on this thread. It is read when this module loads, so a Worker an
// app puts on globalThis afterward does not run TermDOM's decoder.
const RuntimeWorker = (globalThis as {Worker?: new (
	url: URL,
	options: {type: "module"},
) => WebWorker;}).Worker;

function startWorker(
	url: URL,
	onMessage: (data: unknown) => void,
	onError: (error: unknown) => void,
): DecodeWorker | null {
	if (RuntimeWorker === undefined) {
		return null;
	}
	try {
		const worker = new RuntimeWorker(url, {type: "module"});
		worker.addEventListener("message", (event) => onMessage(event.data));
		worker.addEventListener("error", (event) => {
			event.preventDefault?.();
			onError(event.error ?? event);
		});
		return {
			post: (message, transfer) => worker.postMessage(message, transfer),
			terminate: () => worker.terminate(),
		};
	} catch (_error) {
		return null;
	}
}

// An app's worker is the app's to end, so ending it here only stops
// listening to it.
function listenTo(
	given: ImageWorker,
	onMessage: (data: unknown) => void,
	onError: (error: unknown) => void,
): DecodeWorker {
	const hear = (event: {data: unknown}) => onMessage(event.data);
	const fail = (event: {error?: unknown; preventDefault?(): void}) => {
		event.preventDefault?.();
		onError(event.error ?? event);
	};
	given.addEventListener("message", hear);
	given.addEventListener("error", fail);
	return {
		post: (message, transfer) => given.postMessage(message, transfer),
		terminate: () => {
			given.removeEventListener("message", hear);
			given.removeEventListener("error", fail);
		},
	};
}
