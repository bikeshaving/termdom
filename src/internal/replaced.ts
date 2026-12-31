/**
 * Replaced elements: <img> and <canvas>. Their content comes from
 * outside the CSS formatting model, so they size from their natural
 * dimensions (CSS 2 §10.3.2, §10.6.2) and paint what they hold into
 * their content box instead of laying out children.
 *
 * An image's pixels are CSS pixels, so its natural size in cells is its
 * size over the page's cell size. Under the default unit cell, where a
 * CSS pixel is a cell, that would be one cell per pixel, so the image
 * takes the screen's cell size instead, which the terminal reports
 * (XTWINOPS 16) and which is guessed at 8 by 16 until it does. A canvas
 * is `width` by `height` CSS pixels, as HTML sizes it, over the page's
 * cell size, whatever its context: where a CSS pixel is a cell, those
 * are cells.
 */
import {type CanvasTextRun, halfBlockCell} from "./canvas.ts";
import {getBoxModel, getComputedValue, toCellLength} from "./cssom.ts";
import * as CSSValues from "./cssvalues.ts";
import {
	CellContext,
	CellGrid,
	type CellStyle,
	cloneGrid,
	drawBox,
	drawGrid,
	drawText,
	setCaret,
	settleBorders,
} from "./framebuffer.ts";
import {
	type Bitmap,
	getNaturalHeight,
	getNaturalWidth,
	getReplacedContent,
	getSampleSource,
	type GridImage,
	isReplacedElement,
	MAX_IMAGE_PIXELS,
	noteDrawn,
	type ReplacedContent,
	sampleBitmap,
} from "./images.ts";
import {
	type KittyImages,
	MAX_KITTY_PIXELS,
	MAX_PLACEHOLDER_CELLS,
	placeKittyImage,
} from "./kitty.ts";
import type {ClusterWidths} from "./text.ts";
import {getClusterWidths} from "./tree.ts";
import {getCellSize, getImageCellSize} from "./units.ts";

/**
 * Whether the element lays out as a replaced element. An image that is
 * not showing stays one only where HTML's rendering rules (§15.4.2) make
 * it a box: it has a size and may still load, or has no alt text, or
 * its document is in quirks mode. Otherwise its alt text lays out as an
 * inline element's would.
 */
export function isReplacedBox(element: Element): boolean {
	if (!isReplacedElement(element)) {
		return false;
	}
	const content = getReplacedContent(element);
	if (content === null || content.kind !== "text" || content.text === "") {
		return true;
	}
	return (
		(content.loading || element.ownerDocument.compatMode === "BackCompat") &&
		getComputedValue(element, "width") !== "auto" &&
		(content.expected !== null ||
			getComputedValue(element, "height") !== "auto")
	);
}

/** The natural size in cells, or null for content with none. */
export function getNaturalSize(
	element: Element,
	content: ReplacedContent = getReplacedContent(element),
): {width: number; height: number} | null {
	if (content === null) {
		return null;
	}
	if (content.kind === "text") {
		// The alt text on one line inside a border, or an empty cell
		// inside one when there is none.
		return {
			width:
				Math.max(
					1,
					textWidth(content.text, getClusterWidths(element as unknown as Node)),
				) + 2,
			height: 3,
		};
	}
	const {width, height} = getNaturalPixels(content);
	if (width === 0 || height === 0) {
		return {width: 0, height: 0};
	}
	const cell = getPixelCellSize(element);
	const density = content.kind === "bitmap" ? content.density ?? 1 : 1;
	return {
		width: Math.max(1, Math.round(width / density / cell.width)),
		height: Math.max(1, Math.round(height / density / cell.height)),
	};
}

function getNaturalPixels(content: Exclude<
	ReplacedContent,
	{kind: "text"} | null
>): {width: number; height: number} {
	return content.kind === "bitmap"
		? {
			width: getNaturalWidth(content.bitmap),
			height: getNaturalHeight(content.bitmap),
		}
		: content;
}

/** Width over height in cells, unrounded, or NaN for content with none. */
export function getNaturalRatio(
	element: Element,
	content: ReplacedContent = getReplacedContent(element),
): number {
	if (content === null || element.localName === "embed") {
		return NaN;
	}
	const pixels = content.kind === "text"
		? content.expected
		: getNaturalPixels(content);
	if (pixels === null || pixels.width === 0 || pixels.height === 0) {
		return NaN;
	}
	const {width, height} = pixels;
	const cell = getPixelCellSize(element);
	return (width / cell.width) / (height / cell.height);
}

// What one of the element's pixels is measured against: the page's cell
// for a canvas or an embed, whose pixels are CSS pixels, and for an image
// the screen's cell where a CSS pixel is a cell.
function getPixelCellSize(element: Element): {width: number; height: number} {
	return element.localName === "canvas" || element.localName === "embed"
		? getCellSize(element as unknown as Node)
		: getImageCellSize(element as unknown as Node);
}

function textWidth(text: string, clusterWidths: ClusterWidths): number {
	let width = 0;
	for (const char of text) {
		width += Math.max(0, clusterWidths.measure(char));
	}
	return width;
}

// A length or a percentage of `base`, in cells, or undefined for auto,
// none, or a percentage with no base to resolve against.
function resolveLength(
	element: Element,
	value: string,
	base: number,
	vertical: boolean,
): number | undefined {
	const parsed = toCellLength(
		CSSValues.parseUnitValue(value),
		vertical,
		element as unknown as Node,
	);
	if (typeof parsed === "number") {
		return parsed;
	}
	if (
		parsed !== null &&
		typeof parsed === "object" &&
		"percentage" in parsed &&
		Number.isFinite(base)
	) {
		return CSSValues.resolvePercentage(parsed, base);
	}
	return undefined;
}

/**
 * The content box's used size in cells: CSS 2's rules for a replaced
 * element. A size set on one axis takes the other from the natural
 * ratio; with neither set, the natural size; then min and max clamp,
 * carrying the ratio across to an axis that was not set. The sizes and
 * their bounds measure the box `box-sizing` names.
 */
export function getReplacedSize(
	element: Element,
	availableWidth = NaN,
): {width: number; height: number} {
	const box = getBoxModel(element);
	const borderBox = getComputedValue(element, "box-sizing") === "border-box";
	const horizontal = borderBox
		? box.paddingLeft +
			box.paddingRight +
			box.borderLeftWidth +
			box.borderRightWidth
		: 0;
	const vertical = borderBox
		? box.paddingTop +
			box.paddingBottom +
			box.borderTopWidth +
			box.borderBottomWidth
		: 0;
	const content = getReplacedContent(element);
	const natural = getNaturalSize(element, content);
	const ratio = getNaturalRatio(element, content);
	const hasRatio = Number.isFinite(ratio) && ratio > 0;

	const cssWidth = resolveLength(
		element,
		getComputedValue(element, "width"),
		availableWidth,
		false,
	);
	const cssHeight = box.height;
	let width = cssWidth === undefined
		? undefined
		: Math.max(0, cssWidth - horizontal);
	let height = cssHeight === undefined
		? undefined
		: Math.max(0, cssHeight - vertical);
	const widthSet = width !== undefined;
	const heightSet = height !== undefined;
	if (width === undefined && height === undefined) {
		width = natural?.width ?? 0;
		height = natural?.height ?? 0;
	} else if (width === undefined) {
		width = hasRatio ? height! * ratio : (natural?.width ?? 0);
	} else if (height === undefined) {
		height = hasRatio ? width / ratio : (natural?.height ?? 0);
	}

	const edge = (
		property: string,
		base: number,
		inset: number,
		isVertical: boolean,
	) => {
		const value = resolveLength(
			element,
			getComputedValue(element, property),
			base,
			isVertical,
		);
		return value === undefined ? undefined : Math.max(0, value - inset);
	};
	const maxWidth = edge("max-width", availableWidth, horizontal, false);
	const minWidth = edge("min-width", availableWidth, horizontal, false);
	const maxHeight = edge("max-height", NaN, vertical, true);
	const minHeight = edge("min-height", NaN, vertical, true);
	if (maxWidth !== undefined && width! > maxWidth) {
		width = maxWidth;
		if (!heightSet && hasRatio) {
			height = width / ratio;
		}
	}
	if (minWidth !== undefined && width! < minWidth) {
		width = minWidth;
		if (!heightSet && hasRatio) {
			height = width / ratio;
		}
	}
	if (maxHeight !== undefined && height! > maxHeight) {
		height = maxHeight;
		if (!widthSet && hasRatio) {
			width = height * ratio;
		}
	}
	if (minHeight !== undefined && height! < minHeight) {
		height = minHeight;
		if (!widthSet && hasRatio) {
			width = height * ratio;
		}
	}
	// An image that fits a fractional width, as 100% of a cell can be,
	// stays within the whole cells of it. Rounded up, it ran a cell past.
	const fits = width! <= availableWidth;
	const rounded = Math.round(width!);
	return {
		width: Math.max(
			0,
			fits ? Math.min(rounded, Math.floor(availableWidth + 1e-6)) : rounded,
		),
		height: Math.max(0, Math.round(height!)),
	};
}

/**
 * The measure for a replaced element's layout node: offered a definite
 * width, the height follows from the ratio; otherwise the natural size.
 */
export function measureReplaced(
	element: Element,
	width: number,
	widthSpace: string,
): {width: number; height: number} {
	if (widthSpace === "definite" && Number.isFinite(width)) {
		const content = getReplacedContent(element);
		const ratio = getNaturalRatio(element, content);
		const natural = getNaturalSize(element, content);
		return {
			width,
			height: Number.isFinite(ratio) && ratio > 0
				? Math.round(width / ratio)
				: (natural?.height ?? 0),
		};
	}
	return getReplacedSize(element, width);
}

// ---------------------------------------------------------------------------
// Painting.

interface Placement {
	// The image's box in the content box, in columns and half rows, which
	// may run past the content box (object-fit: cover, none).
	x: number;
	y: number;
	width: number;
	height: number;
}

// object-position: two keywords, lengths or percentages, center by default.
function readObjectPosition(element: Element): [string, string] {
	const value = getComputedValue(element, "object-position")
		.trim()
		.toLowerCase();
	const parts = value === "" ? ["50%", "50%"] : value.split(/\s+/);
	let x = "50%";
	let y = "50%";
	const vertical = new Set(["top", "bottom"]);
	const horizontal = new Set(["left", "right"]);
	if (parts.length === 1) {
		if (vertical.has(parts[0])) {
			y = parts[0];
		} else {
			x = parts[0];
		}
	} else if (vertical.has(parts[0]) || horizontal.has(parts[1])) {
		y = parts[0];
		x = parts[1];
	} else {
		x = parts[0];
		y = parts[1];
	}
	return [x, y];
}

function positionOffset(value: string, free: number, unit: number): number {
	switch (value) {
		case "left":
		case "top":
			return 0;
		case "right":
		case "bottom":
			return free;
		case "center":
			return free / 2;
	}
	const parsed = CSSValues.parseSignedUnitValue(value);
	if (parsed === null) {
		return free / 2;
	}
	return typeof parsed === "number"
		? parsed * unit
		: CSSValues.resolvePercentage(parsed, free);
}

// Where object-fit and object-position put an image of `natural` cells
// (unrounded) in a content box `cols` by `rows`.
function placeImage(
	element: Element,
	cols: number,
	rows: number,
	naturalWidth: number,
	naturalHeight: number,
): Placement {
	const boxWidth = cols;
	const boxHeight = rows * 2;
	const imageWidth = naturalWidth;
	const imageHeight = naturalHeight * 2;
	const fit =
		getComputedValue(element, "object-fit").trim().toLowerCase() || "fill";
	if (fit === "fill" || imageWidth <= 0 || imageHeight <= 0) {
		return {x: 0, y: 0, width: boxWidth, height: boxHeight};
	}
	const contain = Math.min(boxWidth / imageWidth, boxHeight / imageHeight);
	const scale = fit === "contain"
		? contain
		: fit === "cover"
			? Math.max(boxWidth / imageWidth, boxHeight / imageHeight)
			: fit === "scale-down" ? Math.min(1, contain) : 1;
	const width = imageWidth * scale;
	const height = imageHeight * scale;
	const [px, py] = readObjectPosition(element);
	return {
		x: positionOffset(px, boxWidth - width, 1),
		y: positionOffset(py, boxHeight - height, 2),
		width,
		height,
	};
}

// How many sizes and placements of an image are kept. Pages often show one
// twice, such as sharp over a blurred copy that fills the box.
const MAX_BITMAP_GRIDS = 4;

interface CellCache {
	version: number;
	grids: Map<string, CellGrid>;
}

const bitmapCells = new WeakMap<Bitmap, CellCache>();

// Where the bitmap sits in a content box `cols` by `rows`, and whether
// it is scaled smoothly.
function getPlacement(
	element: Element,
	content: Extract<ReplacedContent, {kind: "bitmap"}>,
	cols: number,
	rows: number,
): {place: Placement; smooth: boolean} {
	const {bitmap, density = 1} = content;
	const cell = getImageCellSize(element as unknown as Node);
	const place = placeImage(
		element,
		cols,
		rows,
		getNaturalWidth(bitmap) / density / cell.width,
		getNaturalHeight(bitmap) / density / cell.height,
	);
	const rendering = getComputedValue(element, "image-rendering")
		.trim()
		.toLowerCase();
	const smooth =
		content.smooth && rendering !== "pixelated" && rendering !== "crisp-edges";
	return {place, smooth};
}

// The bitmap as cells over a content box `cols` by `rows`, kept until the
// pixels change or other sizes push it out.
function getBitmapCells(
	element: Element,
	content: Extract<ReplacedContent, {kind: "bitmap"}>,
	cols: number,
	rows: number,
	under: number | null,
): CellGrid {
	const {bitmap} = content;
	const {place, smooth} = getPlacement(element, content, cols, rows);
	const key = [
		cols,
		rows,
		under,
		place.x,
		place.y,
		place.width,
		place.height,
		smooth,
	].join(",");
	let cached = bitmapCells.get(bitmap);
	if (cached === undefined || cached.version !== content.version) {
		cached = {version: content.version, grids: new Map()};
		bitmapCells.set(bitmap, cached);
	}
	const {grids} = cached;
	const kept = grids.get(key);
	if (kept !== undefined) {
		return kept;
	}
	const pixels = drawPlaced(bitmap, place, cols, rows * 2, 1, 1, smooth);
	const cells = new CellContext(new CellGrid(rows, cols), rows, cols, 0);
	for (let row = 0; row < rows; row++) {
		for (let col = 0; col < cols; col++) {
			const half = halfBlockCell(
				pixels,
				(row * 2 * cols + col) * 4,
				((row * 2 + 1) * cols + col) * 4,
				under,
			);
			if (half !== null) {
				drawText(cells, half.char, col, row, half.style);
			}
		}
	}
	if (grids.size >= MAX_BITMAP_GRIDS) {
		grids.delete(grids.keys().next().value!);
	}
	grids.set(key, cells.grid);
	return cells.grid;
}

// The image as `width` by `height` pixels of a content box, placed at
// `place`, whose units are `unitX` and `unitY` of those pixels. What the
// box does not cover stays transparent.
function drawPlaced(
	bitmap: Bitmap,
	place: Placement,
	width: number,
	height: number,
	unitX: number,
	unitY: number,
	smooth: boolean,
): Uint8ClampedArray {
	const x = place.x * unitX;
	const y = place.y * unitY;
	const placedWidth = place.width * unitX;
	const placedHeight = place.height * unitY;
	// The part of the image inside the box, snapped to whole pixels.
	const left = Math.max(0, Math.round(x));
	const top = Math.max(0, Math.round(y));
	const right = Math.min(width, Math.round(x + placedWidth));
	const bottom = Math.min(height, Math.round(y + placedHeight));
	const pixels = new Uint8ClampedArray(width * height * 4);
	if (right <= left || bottom <= top || placedWidth <= 0 || placedHeight <= 0) {
		return pixels;
	}
	noteDrawn(bitmap, placedWidth, placedHeight);
	const scaleX = getNaturalWidth(bitmap) / placedWidth;
	const scaleY = getNaturalHeight(bitmap) / placedHeight;
	const sampled = sampleBitmap(
		bitmap,
		right - left,
		bottom - top,
		{
			x: (left - x) * scaleX,
			y: (top - y) * scaleY,
			width: (right - left) * scaleX,
			height: (bottom - top) * scaleY,
		},
		smooth,
	);
	const rowBytes = (right - left) * 4;
	for (let row = top; row < bottom; row++) {
		pixels.set(
			sampled.subarray((row - top) * rowBytes, (row - top + 1) * rowBytes),
			(row * width + left) * 4,
		);
	}
	return pixels;
}

// Each bitmap's token in the keys of the images sent to the terminal.
const bitmapTokens = new WeakMap<Bitmap, number>();
let nextBitmapToken = 0;

/** The number that stands for a bitmap in the key of an image sent. */
export function getBitmapToken(bitmap: Bitmap): number {
	let token = bitmapTokens.get(bitmap);
	if (token === undefined) {
		token = nextBitmapToken++;
		bitmapTokens.set(bitmap, token);
	}
	return token;
}

// Whether the element's pixels go to the terminal as an image, which
// needs a box the placeholders can number and pixels an image may hold.
function drawsKittyImage(
	element: Element,
	graphics: KittyImages | null,
	cols: number,
	rows: number,
): graphics is KittyImages {
	if (
		graphics === null ||
		!(element.localName === "canvas" ? graphics.canvas : graphics.images) ||
		cols > MAX_PLACEHOLDER_CELLS ||
		rows > MAX_PLACEHOLDER_CELLS
	) {
		return false;
	}
	const cell = graphics.cellPixels();
	return cols * cell.width * rows * cell.height <= MAX_KITTY_PIXELS;
}

// The bitmap as placeholder cells over a content box `cols` by `rows`,
// in the color that names the image the terminal holds for them. Pixels
// at full resolution are drawn and sent once for each placement and
// content version.
function getPlaceholderCells(
	element: Element,
	content: Extract<ReplacedContent, {kind: "bitmap"}>,
	cols: number,
	rows: number,
	under: number | null,
	graphics: KittyImages,
): CellGrid {
	const {bitmap} = content;
	const {place, smooth} = getPlacement(element, content, cols, rows);
	const pixels = graphics.cellPixels();
	const key = [
		getBitmapToken(bitmap),
		cols,
		rows,
		place.x,
		place.y,
		place.width,
		place.height,
		smooth,
		pixels.width,
		pixels.height,
	].join(",");
	const width = cols * pixels.width;
	const height = rows * pixels.height;
	// Looked up every frame, so the image counts as shown.
	const image = placeKittyImage(
		graphics,
		key,
		content.version,
		{width, height, cols, rows},
		() =>
			drawPlaced(
				getSampleSource(bitmap),
				place,
				width,
				height,
				pixels.width,
				pixels.height / 2,
				smooth,
			),
	);
	if (image.cells !== null && image.cells.under === under) {
		return image.cells.grid;
	}
	const grid = new CellGrid(rows, cols);
	// Transparent pixels show the cell's background, which is the
	// element's own where it has one.
	const style: CellStyle = {
		fg: CSSValues.toCellColor(image.id),
		bg: under ?? undefined,
	};
	for (let row = 0; row < rows; row++) {
		for (let col = 0; col < cols; col++) {
			grid.setPlaceholder(row * cols + col, row, col, style);
		}
	}
	image.cells = {under, grid};
	return grid;
}

const settledGrids = new WeakMap<CellGrid, {version: number; grid: CellGrid}>();

// A grid image's pixels at two to a cell, for the version and size they
// were sampled at.
const gridImagePixels = new WeakMap<
	Bitmap,
	{key: string; pixels: Uint8ClampedArray}
>();

function getGridImagePixels(image: GridImage): Uint8ClampedArray {
	const key = `${image.version},${image.cols},${image.rows}`;
	const cached = gridImagePixels.get(image.bitmap);
	if (cached !== undefined && cached.key === key) {
		return cached.pixels;
	}
	const pixels = drawPlaced(
		image.bitmap,
		{x: 0, y: 0, width: image.cols, height: image.rows * 2},
		image.cols,
		image.rows * 2,
		1,
		1,
		true,
	);
	gridImagePixels.set(image.bitmap, {key, pixels});
	return pixels;
}

// The images a grid's cells show, over the grid in its content box,
// `cols` by `rows` cells at `left`, `top`. Where the terminal draws kitty
// graphics, each is one image the terminal holds, sized to the cells its
// placement covers, and its cells are placeholders. Elsewhere its cells
// are half blocks.
function drawGridImages(
	ctx: CellContext,
	images: GridImage[],
	left: number,
	top: number,
	cols: number,
	rows: number,
	under: number | null,
	style: CellStyle,
): void {
	if (images.length === 0) {
		return;
	}
	const overlay = new CellContext(new CellGrid(rows, cols), rows, cols, 0);
	const graphics = ctx.graphics;
	for (const image of images) {
		const cell = graphics?.images ? graphics.cellPixels() : null;
		const width = image.cols * (cell?.width ?? 0);
		const height = image.rows * (cell?.height ?? 0);
		const kitty =
			graphics !== null &&
			cell !== null &&
			image.cols <= MAX_PLACEHOLDER_CELLS &&
			image.rows <= MAX_PLACEHOLDER_CELLS &&
			width * height <= MAX_KITTY_PIXELS;
		const held = kitty
			? placeKittyImage(
				graphics,
				`${image.key},${cell.width},${cell.height}`,
				image.version,
				{width, height, cols: image.cols, rows: image.rows},
				() =>
					drawPlaced(
						getSampleSource(image.bitmap),
						{x: 0, y: 0, width: image.cols, height: image.rows * 2},
						width,
						height,
						cell.width,
						cell.height / 2,
						true,
					),
			)
			: null;
		const pixels = held === null ? getGridImagePixels(image) : null;
		for (const place of image.cells) {
			if (place.row >= rows || place.col >= cols) {
				continue;
			}
			const bg = place.bg ?? under;
			if (held !== null) {
				overlay.grid.setPlaceholder(
					place.row * cols + place.col,
					place.imageRow,
					place.imageCol,
					{fg: CSSValues.toCellColor(held.id), bg: bg ?? undefined},
				);
				continue;
			}
			const half = halfBlockCell(
				pixels!,
				(place.imageRow * 2 * image.cols + place.imageCol) * 4,
				((place.imageRow * 2 + 1) * image.cols + place.imageCol) * 4,
				bg,
			);
			if (half !== null) {
				drawText(overlay, half.char, place.col, place.row, half.style);
			}
		}
	}
	drawGrid(ctx, overlay.grid, left, top, style);
}

// A cellgrid's cells with its lines joined among themselves and
// drawn, kept until the canvas draws again.
function getSettledGrid(
	content: Extract<ReplacedContent, {kind: "grid"}>,
	source: CellGrid,
): CellGrid {
	const cached = settledGrids.get(source);
	if (cached?.version === content.version) {
		return cached.grid;
	}
	const grid = cloneGrid(source);
	settleBorders(grid);
	settledGrids.set(source, {version: content.version, grid});
	return grid;
}

/**
 * Paint what a replaced element holds into its content box, whose border
 * box is `rect`. `style` is the element's text style, for alt text and
 * for grid cells in the terminal's own colors. `under` is the element's
 * background as a cell color, which partly transparent pixels blend
 * over, or null to let only pixels at least half opaque show.
 */
export function renderReplaced(
	element: Element,
	rect: {left: number; top: number; width: number; height: number},
	ctx: CellContext,
	style: CellStyle,
	under: number | null,
	textRuns: CanvasTextRun[] = [],
): void {
	const content = getReplacedContent(element);
	if (content === null || content.kind === "blank") {
		return;
	}
	const box = getBoxModel(element);
	const left = Math.round(rect.left + box.borderLeftWidth + box.paddingLeft);
	const top = Math.round(rect.top + box.borderTopWidth + box.paddingTop);
	const cols = Math.max(
		0,
		Math.round(
			rect.width -
			box.borderLeftWidth -
			box.paddingLeft -
			box.borderRightWidth -
				box.paddingRight,
		),
	);
	const rows = Math.max(
		0,
		Math.round(
			rect.height -
			box.borderTopWidth -
			box.paddingTop -
			box.borderBottomWidth -
				box.paddingBottom,
		),
	);
	if (cols === 0 || rows === 0) {
		return;
	}
	// The content box clips what the element draws, inside any clip
	// already in force.
	const previous = ctx.clipRect;
	const own = {left, top, right: left + cols, bottom: top + rows};
	ctx.clipRect = previous === null
		? own
		: {
			left: Math.max(previous.left, own.left),
			top: Math.max(previous.top, own.top),
			right: Math.min(previous.right, own.right),
			bottom: Math.min(previous.bottom, own.bottom),
		};
	try {
		if (content.kind === "text") {
			drawPlaceholder(content.text, left, top, cols, rows, ctx, style);
		} else if (content.kind === "grid") {
			drawGrid(
				ctx,
				getSettledGrid(content, content.fit(cols, rows)),
				left,
				top,
				style,
			);
			drawGridImages(
				ctx,
				content.images?.() ?? [],
				left,
				top,
				cols,
				rows,
				under,
				style,
			);
			// The cursor goes where the grid's own caret is, as a frame's
			// focused field puts it.
			// Only where the frame shows it: a field scrolled out of the frame, or
			// a frame clipped by a box it is in, keeps the cursor off its cells.
			const caret = content.caret?.() ?? null;
			const clip = ctx.clipRect;
			const col = left + (caret?.col ?? 0);
			const row = top + (caret?.row ?? 0);
			if (
				caret !== null &&
				col >= clip.left &&
				col < clip.right &&
				row >= clip.top &&
				row < clip.bottom
			) {
				setCaret(ctx, col, row, caret.shape, caret.color);
			}
		} else if (cols * rows * 2 <= MAX_IMAGE_PIXELS) {
			// Past the limit the pixels a box samples are more than an image
			// may hold, and like a canvas past it, the box shows nothing.
			drawGrid(
				ctx,
				drawsKittyImage(element, ctx.graphics, cols, rows)
					? getPlaceholderCells(
						element,
						content,
						cols,
						rows,
						under,
						ctx.graphics,
					)
					: getBitmapCells(element, content, cols, rows, under),
				left,
				top,
				style,
			);
			if (textRuns.length > 0) {
				paintTextRuns(
					element,
					content.bitmap,
					textRuns,
					left,
					top,
					cols,
					rows,
					ctx,
				);
			}
		}
	} finally {
		ctx.clipRect = previous;
	}
}

/**
 * An image that is not showing: a box around the content box with the
 * alt text inside it, cut to fit. A box too small for a border holds
 * the text alone.
 */
function drawPlaceholder(
	text: string,
	left: number,
	top: number,
	cols: number,
	rows: number,
	ctx: CellContext,
	style: CellStyle,
): void {
	const {clusterWidths} = ctx.grid;
	if (cols < 3 || rows < 3) {
		drawText(ctx, fitText(text, cols, clusterWidths), left, top, style);
		return;
	}
	const side = {style: "solid" as const, color: style.fg};
	drawBox(ctx, left, top, cols, rows, {
		top: side,
		right: side,
		bottom: side,
		left: side,
	});
	drawText(
		ctx,
		fitText(text, cols - 2, clusterWidths),
		left + 1,
		top + 1,
		style,
	);
}

// The text cut to `width` columns, with an ellipsis where it was cut.
function fitText(
	text: string,
	width: number,
	clusterWidths: ClusterWidths,
): string {
	if (textWidth(text, clusterWidths) <= width) {
		return text;
	}
	if (width <= 0) {
		return "";
	}
	let out = "";
	let used = 0;
	for (const char of text) {
		const columns = Math.max(0, clusterWidths.measure(char));
		if (used + columns > width - 1) {
			break;
		}
		out += char;
		used += columns;
	}
	return out + "…";
}

// A 2d context's text at the cells its anchors fall in, through the same
// placement as the pixels.
function paintTextRuns(
	element: Element,
	bitmap: Bitmap,
	runs: CanvasTextRun[],
	left: number,
	top: number,
	cols: number,
	rows: number,
	ctx: CellContext,
): void {
	const cell = getImageCellSize(element as unknown as Node);
	const place = placeImage(
		element,
		cols,
		rows,
		bitmap.width / cell.width,
		bitmap.height / cell.height,
	);
	const perCol = place.width / bitmap.width;
	const perRow = place.height / 2 / bitmap.height;
	for (const run of runs) {
		if (run.color.a < 0.5) {
			continue;
		}
		const width = textWidth(run.text, ctx.grid.clusterWidths);
		const anchorCol = place.x + run.x * perCol;
		// Text sits above an alphabetic, ideographic or bottom baseline, so
		// a baseline on a row's top edge puts the text in the row above.
		const anchorRow = place.y / 2 + run.y * perRow;
		const row =
			run.baseline === "top" ||
			run.baseline === "hanging" ||
			run.baseline === "middle"
				? Math.floor(anchorRow)
				: Math.ceil(anchorRow) - 1;
		let col = Math.round(anchorCol);
		if (run.align === "center") {
			col = Math.round(anchorCol - width / 2);
		} else if (run.align === "right") {
			col = Math.round(anchorCol - width);
		}
		if (row < 0 || row >= rows) {
			continue;
		}
		const {r, g, b} = run.color;
		drawText(ctx, run.text, left + col, top + row, {
			fg: CSSValues.toCellColor(
				(Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b),
			),
			bold: run.bold || undefined,
			italic: run.italic || undefined,
		});
	}
}
