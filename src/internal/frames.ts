/**
 * Drawing frames. An iframe's document gets an engine of its own, as the
 * document a TermDOM shows does: a cascade and a layout sized to the
 * iframe's content box, and a painter that paints into cells the iframe
 * then draws as its replaced content. Nothing of it reaches the terminal
 * by itself. It shares the terminal and the cell size of the document the
 * iframe is in, and asks that one for a frame when it changes.
 */
import {type Caret, CellGrid, CellPainter} from "./cells.ts";
import {Cascade, dispose} from "./cssom.ts";
import {
	applyMutations,
	attachDocument,
	type BoxRenderer,
	clampDocumentScroll,
	clampScrollOffsets,
	type Document,
	flushObservers,
	revealPendingCaret,
	revealPendingEditingCaret,
	revealTextControlCaret,
	runFocusFixup,
	runFrameCallbacks,
	runScrollSteps,
	syncFormControls,
	syncMediaQueries,
	type Window,
} from "./dom.ts";
import {constructInternal} from "./dom/conversions.ts";
import {dispatchAsUserAgent} from "./dom/events.ts";
import {Framebuffer} from "./framebuffer.ts";
import {keepNamedImages} from "./kitty.ts";
import {framePainted, Layout} from "./layout.ts";
import {paint, Painter} from "./painter.ts";
import {getDocumentLoader} from "./resources.ts";
import {_} from "./slots.ts";

/**
 * A frame document's engine, given the attached document the iframe is in
 * and what to call when the frame changes.
 */
export function buildFrameRenderer(
	document: Document,
	window: Window,
	parent: Document,
	changed: () => void,
): BoxRenderer {
	const parentSlots = _(parent).extra;
	const layout = new Layout(window, 0, 0, parentSlots.layout.clusterWidths);
	const cascade = new Cascade(
		window,
		layout,
		parentSlots.cascade.userAgentStyles,
	);
	const framebuffer = new Framebuffer(
		0,
		0,
		parentSlots.framebuffer.writer.colorDepth,
		layout.clusterWidths,
	);
	// Painted again only once something in the frame asked for a frame:
	// its own mutations, an animation frame, a load, a resize.
	let stale = true;
	// What the frame asks for while the parent paints it waits until that
	// frame is written, as the parent's own requests do, and so do the
	// frame's scroll events and observers, which run the page's code.
	let fitting = false;
	let changedWhileFitting = false;
	let painted = 0;
	let disposed = false;
	const settle = () => {
		if (disposed) {
			return;
		}
		runScrollSteps(document as unknown as globalThis.Document);
		if (document.visibilityState === "visible") {
			flushObservers(
				document as unknown as globalThis.Document,
				layout,
				new window.DOMRect(
					framebuffer.scrollCol,
					framebuffer.scrollRow,
					framebuffer.cols,
					framebuffer.rows,
				),
				painted,
			);
		}
		if (changedWhileFitting) {
			changedWhileFitting = false;
			changed();
		}
	};
	const loader = getDocumentLoader(window);
	const unloaded = new AbortController();
	attachDocument(document, {
		layout,
		cascade,
		exchange: parentSlots.exchange,
		framebuffer,
		cellSize: parentSlots.cellSize,
		devicePixelRatio: parentSlots.devicePixelRatio,
		images: parentSlots.images,
		canvas: parentSlots.canvas,
		pty: "framed",
		load: loader === null
			? parentSlots.load
			: (request, context) => loader(document, request, context),
		// A frame's handler attributes stay inert.
		allowsInlineHandler: () => false,
		allowsPlugin: () => false,
		loadSignal: AbortSignal.any([parentSlots.loadSignal, unloaded.signal]),
		imageDecoder: parentSlots.imageDecoder,
		buildFrameRenderer,
		render: () => {
			stale = true;
			if (fitting) {
				changedWhileFitting = true;
			} else {
				changed();
			}
			return Promise.resolve();
		},
		reportUncaught: (error) => parentSlots.reportUncaught(error),
		// A frame's history is its own, and the embedder follows the top's.
		historyChanged: () => {},
		historyTraversed: () => {},
	});
	parentSlots.exchange.addEventListener(
		"schemechange",
		() => {
			cascade.syncStylesheets();
			syncMediaQueries(document as unknown as globalThis.Document);
			stale = true;
			changed();
		},
		{signal: unloaded.signal},
	);
	const painter = new Painter(document, layout, cascade, framebuffer);
	let grid = new CellGrid(0, 0, layout.clusterWidths);
	let layers = new Uint32Array(0);
	let caret: Caret | null = null;
	return {
		get caret() {
			return caret;
		},
		fit(cols, rows) {
			fitting = true;
			try {
				return fitFrame(cols, rows);
			} finally {
				fitting = false;
				queueMicrotask(settle);
			}
		},
		dispose() {
			stale = false;
			disposed = true;
			unloaded.abort();
			dispose(cascade);
			layout.dispose();
		},
	};

	function fitFrame(cols: number, rows: number): CellGrid {
		const cell = parentSlots.framebuffer.cellPixels;
		if (
			framebuffer.cellPixels.width !== cell.width ||
			framebuffer.cellPixels.height !== cell.height
		) {
			framebuffer.adoptCellPixels(cell.width, cell.height);
			stale = true;
		}
		framebuffer.pixelRatio = parentSlots.framebuffer.pixelRatio;
		if (cols !== grid.cols || rows !== grid.rows) {
			resizeFrame(framebuffer, layout, cascade, window, cols, rows);
			grid = new CellGrid(rows, cols, layout.clusterWidths);
			layers = new Uint32Array(rows * cols);
			stale = true;
		}
		runFrameCallbacks(document as unknown as globalThis.Document);
		// The frame's images go out in pixels as the page's do, through the
		// page's images: its cells are drawn on the page's screen. Cells
		// kept from before keep the images they name, and ones that name an
		// image since freed are painted again, into a new grid, which the
		// page does not hold a copy of.
		const graphics = parentSlots.framebuffer.colorDepth === "rgb"
			? parentSlots.framebuffer.graphics
			: null;
		if (graphics !== null && !stale && !keepNamedImages(graphics, grid)) {
			grid = new CellGrid(rows, cols, layout.clusterWidths);
			stale = true;
		}
		if (!stale) {
			return grid;
		}
		stale = false;
		const page = document as unknown as globalThis.Document;
		syncFormControls(page);
		applyMutations(page);
		runFocusFixup(page);
		layout.performLayout();
		clampScrollOffsets(page);
		clampDocumentScroll({framebuffer, layout}, rows);
		revealPendingCaret(page);
		revealPendingEditingCaret(page);
		revealTextControlCaret(page);
		grid.clear();
		const context = new CellPainter(
			grid,
			-framebuffer.scrollRow,
			-framebuffer.scrollCol,
		);
		context.layers = layers;
		context.graphics = graphics;
		paint(painter, context);
		// Joined here, since the layers do not leave with the grid.
		grid.settleBorders(layers);
		framePainted(layout);
		painted++;
		// The painter puts the caret in document rows. The grid's rows are
		// the viewport's.
		caret = context.caret === null
			? null
			: {...context.caret, row: context.caret.row + context.rowOffset};
		return grid;
	}
}

// A frame resized with its iframe's box, as the document a TermDOM shows
// is with the terminal: a size can flip any @media result and every vw
// and vh, and the frame's window hears resize.
function resizeFrame(
	framebuffer: Framebuffer,
	layout: Layout,
	cascade: Cascade,
	window: Window,
	cols: number,
	rows: number,
): void {
	const changed = cols !== framebuffer.cols || rows !== framebuffer.rows;
	framebuffer.resize(rows, cols);
	layout.resize(cols, rows);
	cascade.syncStylesheets();
	if (changed) {
		dispatchAsUserAgent(
			window as unknown as globalThis.Window,
			constructInternal(() => new window.Event("resize")) as never,
		);
	}
	syncMediaQueries(window.document as unknown as globalThis.Document);
}
