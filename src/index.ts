import "./internal/inspector.ts";

import type {CanvasCellGridContext} from "./internal/canvas.ts";
import {
	Cascade,
	checkStylesFromScratch,
	createUserAgentStyles,
	dispose,
	getUserAgentStyleSheet,
	hoverRulesExist,
	setReducedMotion,
	type UserAgentStyles,
} from "./internal/cssom.ts";
import {
	anchorOpenPickers,
	applyMutations,
	attachDocument,
	checkFormControls,
	clampDocumentScroll,
	clampScrollOffsets,
	clearHighlights,
	clearWindowTimers,
	discardFrames,
	disconnectObservers,
	dropFullscreen,
	findRuntimeFetchClasses,
	findRuntimeGlobals,
	flushLayout,
	flushObservers,
	focusInitialAutofocus,
	getDrawnFrameDocuments,
	getGraphicsSettings,
	getProcessTimers,
	type GraphicsSetting,
	hasFrameCallbacks,
	hasObservers,
	hoverListenerCount,
	isPageScrollable,
	programsWantMotion,
	relayoutReplacedElements,
	requestRender,
	revealPendingCaret,
	revealPendingEditingCaret,
	revealTextControlCaret,
	runFocusFixup,
	runFrameCallbacks,
	runScrollSteps,
	scrollDocument,
	setDocumentVisible,
	syncMediaQueries,
	takeRowShift,
	traverseHistory,
	type Window,
} from "./internal/dom.ts";
import {constructInternal} from "./internal/dom/conversions.ts";
import {DOMException} from "./internal/dom/errors.ts";
import {
	CellChangeEvent,
	createEventIn,
	createPTYEmbedEvent,
	dispatchAsUserAgent,
	Event,
	EventTarget,
	type EventTargetSlots,
	hasEventListener,
	HistoryChangeEvent,
	HistoryTraverseEvent,
	PromiseRejectionEvent,
	type PTYEmbedEvent,
	SecurityPolicyViolationEvent,
} from "./internal/dom/events.ts";
import {installEditing} from "./internal/editing.ts";
import {
	abandonColorDepthQuery,
	abandonColorSchemeQuery,
	clearScreen,
	cursorToRow,
	DEFAULT_ROWS,
	deferResizeEvent,
	detectAnchor,
	drainReplies,
	type ColorDepth as EmittedColorDepth,
	eraseBelow,
	Exchange,
	flushExchange,
	hasDisplayType,
	initializeCursorDetection,
	negotiateBidi,
	negotiateCellPixels,
	negotiateColorDepth,
	negotiateColorScheme,
	negotiateGraphemeClusters,
	negotiateKeyboard,
	negotiateKittyGraphics,
	negotiateKittyGraphicsInTmux,
	negotiateOverline,
	ownAutowrap,
	queryCellPixels,
	queryDeviceAttributes,
	reclaimModes,
	releaseModes,
	reserveRows,
	restoreEngagedModes,
	scrubProbeEcho,
	setCursorStyle,
	setDisplayType,
	setPageBelowCursor,
	startExchange,
	type TerminalCloseInfo,
	type TerminalResizeEvent,
	type TerminalSize,
	type TerminalTransport,
	transportFromProcess,
	writeLines,
} from "./internal/exchange.ts";
import {Framebuffer} from "./internal/framebuffer.ts";
import {buildFrameRenderer} from "./internal/frames.ts";
import {
	getImageDecoder,
	type ImageDecoder,
	type ImageWorker,
	setDecodeWorkerURL,
} from "./internal/images.ts";
import {
	deliverPendingMouse,
	deliverPendingWheel,
	Input,
} from "./internal/input.ts";
import {
	compressKittyUploads,
	forgetKittyImages,
	hasKittyUploads,
	KittyImages,
	takeKittyOutput,
	takeKittyUploads,
} from "./internal/kitty.ts";
import {
	checkLayoutFromScratch,
	framePainted,
	invalidateTextMeasurement,
	Layout,
	takeDamageBands,
} from "./internal/layout.ts";
import {noteEngineError} from "./internal/litest.ts";
import {
	checkPartialFrame,
	getExposedRows,
	getRowsAfterPageScroll,
	paint,
	Painter,
	paintsAsBefore,
	resolveDocumentScrollBand,
	resolveRowShift,
	rowShiftCarriesPaint,
} from "./internal/painter.ts";
import {
	findSpawner,
	type PTYSpawner,
	spawnerFromOffer,
} from "./internal/pty.ts";
import {
	answerRequest,
	checkInlineHandler,
	checkPlugin,
	createWindowFetch,
	type DocumentLoader,
	type FetchEvent,
	forbidsScripts,
	isWindowFetch,
	parseContentSecurityPolicies,
	type RequestPolicy,
	setDocumentLoader,
} from "./internal/resources.ts";
import {_, type internals} from "./internal/slots.ts";
import {ClusterWidths, showControlBytes} from "./internal/text.ts";
import {
	performanceNow,
	queueMicrotask,
	queueTask,
	setTimeout,
} from "./internal/timers.ts";
import {getCellSizeSetting} from "./internal/tree.ts";
import {
	type CellSize,
	type CellSizeSetting,
	getCellSize,
	getDevicePixelRatio,
	type PixelRatioSetting,
	UNIT_CELL,
} from "./internal/units.ts";
import {UA_STYLES} from "./internal/useragent.ts";
import {runInRealm} from "./internal/webidl.ts";
import {createWindow} from "./internal/window.ts";

export type {CanvasCellGridContext} from "./internal/canvas.ts";
export type {ImageWorker} from "./internal/images.ts";
export type {CellSize} from "./internal/units.ts";
export {
	HistoryChangeEvent,
	type HistoryChangeEventInit,
	HistoryTraverseEvent,
	type HistoryTraverseEventInit,
	PTYClipboardReadEvent,
	PTYEmbedEvent,
	type PTYEmbedEventInit,
} from "./internal/dom/events.ts";
export {transportFromProcess, transportFromSSH} from "./internal/exchange.ts";
export {
	CellChangeEvent,
	type CellChangeEventInit,
	ExtendableEvent,
	FetchEvent,
	type FetchEventInit,
} from "./internal/resources.ts";
export type {
	ProcessLike,
	SSHSessionLike,
	TerminalCloseInfo,
	TerminalSize,
	TerminalTransport,
} from "./internal/exchange.ts";

declare global {
	interface HTMLCanvasElement {
		/** @experimental The cell grid may change in a minor release. */
		getContext(
			contextId: "termdom-cellgrid",
			options?: unknown,
		): CanvasCellGridContext | null;
	}

	interface HTMLEmbedElement {
		/**
		 * Sends `message` to the program of an `<embed
		 * type="application/x-pty">`: text, typed as is, or a keydown,
		 * keyup or paste event, or an object shaped like one, forwarded as
		 * the user's own input would be. Throws an InvalidStateError when
		 * the embed runs no program.
		 *
		 * @experimental The element and its events may change in a minor
		 * release.
		 */
		postMessage(
			message:
				string |
				KeyboardEvent |
				ClipboardEvent |
				(KeyboardEventInit & {type: "keydown" | "keyup"}) |
				{type: "paste"; clipboardData: Pick<DataTransfer, "getData">},
		): void;
	}
}

// Images decode on the runtime's web Worker, running src/image-decode.worker.ts,
// which builds to dist/image-decode.worker.js beside this file. A runtime with
// no Worker, as Node is without --experimental-web-worker, and a CommonJS
// build, which has no import.meta.url, decode on this thread instead.
setDecodeWorkerURL(
	typeof import.meta.url === "string"
		? new URL(
			`./image-decode.worker.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`,
			import.meta.url,
		)
		: null,
);

export interface TermDOMOptions {

	/** Defaults to the global process. */
	transport?: TerminalTransport;

	/** The initial document's markup. */
	html?: string;

	/**
	 * The initial document's URL, which relative URLs resolve against.
	 * Anything but an absolute URL throws a TypeError.
	 */
	url?: string;

	/**
	 * What one terminal cell measures in CSS pixels. Layout places each
	 * box's edges on the nearest cell, so widths that add up still fit,
	 * and a border that is there at all is one cell wide.
	 *
	 * - `"unit"` (the default): a cell is one CSS pixel each way.
	 * - `"auto"`: the size the terminal reports over `devicePixelRatio`,
	 *   asked for before the first frame, which waits a second at most.
	 *   8 by 16 when it cannot answer, as on a pipe.
	 * - `{width, height}`: that size, each from 0.01 to 1000.
	 */
	cellSize?: "unit" | "auto" | CellSize;

	/**
	 * How many of the terminal's pixels make one CSS pixel, which
	 * `window.devicePixelRatio` and `@media (resolution)` report. The
	 * `"auto"` cell is the terminal's reported cell divided by it, and an
	 * image's pixels are CSS pixels, so it sets how large both are.
	 *
	 * - `"auto"` (the default): the width of the cell the terminal
	 *   reports over 8, since terminals report no ratio. The `"auto"`
	 *   cell is then 8 CSS pixels wide in any font, and as tall as the
	 *   terminal's cell is in proportion. A font zoom changes the ratio,
	 *   as a browser's zoom does. 1 when the terminal reports no cell.
	 * - A number from 0.25 to 16.
	 */
	devicePixelRatio?: "auto" | number;

	/**
	 * The Content Security Policy the document's loads are checked against,
	 * as a `Content-Security-Policy` header would state it: an <img> loads
	 * only what `img-src`, or `default-src` without it, allows. A page's own
	 * `<meta http-equiv="Content-Security-Policy">` can narrow it, never
	 * widen it. Left out, there is no policy and every load is allowed, as
	 * in a browser that got no header. A program showing markup it does
	 * not trust, such as email, sets one.
	 */
	csp?: string;

	/**
	 * Whether the page's scripts run, as far as its markup is concerned,
	 * with the values of `@media (scripting)`. TermDOM runs no <script>
	 * itself, so it is the embedder who says so. With `"none"`, the
	 * default, a <noscript>'s markup is parsed and shown, as in a browser
	 * with scripting off, and handler attributes such as `onclick="..."`
	 * never run. With `"enabled"` a <noscript> shows nothing and handler
	 * attributes run, with the same powers as the program itself, so only
	 * enable it for markup you trust. A `csp` whose script-src-attr, or
	 * the script-src or default-src it falls back to, is 'none' turns it
	 * off. Any other value throws a TypeError.
	 */
	scripting?: "none" | "enabled";

	/**
	 * Whether the page is a secure context, as `isSecureContext` reports.
	 * True by default. With `false`, as a browser treats a page loaded over
	 * plain http, it and its frames get no `crypto.subtle`,
	 * `crypto.randomUUID()` or `navigator.clipboard`. TermDOM doesn't look at
	 * the URL, so a program that shows pages from the web says which are not
	 * secure. Anything but a boolean throws a TypeError.
	 */
	secureContext?: boolean;

	/**
	 * Whether the page is told its reader prefers reduced motion, with
	 * the values of `@media (prefers-reduced-motion)`. With
	 * `"no-preference"`, the default, its transitions run as written.
	 * With `"reduce"`, `@media (prefers-reduced-motion: reduce)` matches.
	 * Any other value throws a TypeError.
	 */
	reducedMotion?: "no-preference" | "reduce";

	/**
	 * How an <img> draws.
	 *
	 * - `"auto"` (the default): in the best way the terminal has. That is
	 *   the kitty graphics protocol in kitty and Ghostty, which say so
	 *   when asked, and cells everywhere else.
	 * - `"cells"`: in cells, two pixels to a cell in half blocks, which
	 *   every terminal shows.
	 * - `"kitty"`: in the kitty graphics protocol's Unicode placeholders,
	 *   without asking whether the terminal draws them. The terminal is
	 *   asked only whether it is tmux, which passes the images on to the
	 *   terminal it runs in when its allow-passthrough option is on. The
	 *   page must be drawn in 24-bit color. In fewer colors, in a box
	 *   more than 297 cells across or down, and in a box whose image
	 *   would hold more than 2^24 pixels (64 MB), images draw in cells.
	 * - `"none"`: not at all. An <img> loads nothing and shows its alt
	 *   text, as HTML renders one when images are disabled.
	 */
	images?: "auto" | "cells" | "kitty" | "none";

	/**
	 * A worker of the app's own to decode images on, running
	 * `@b9g/termdom/image-worker` from the same version of TermDOM. A
	 * bundled program sets one, since TermDOM can't find its own worker's
	 * file there. The app starts and ends it. If it fails to start, images
	 * decode on this thread. Left out, TermDOM starts its own where it can.
	 * Anything but a worker throws a TypeError.
	 */
	imageWorker?: ImageWorker;

	/**
	 * How a canvas's "2d" context draws, with the same values as `images`.
	 * With `"none"`, `getContext("2d")` returns null, so the canvas shows
	 * its fallback content. The "termdom-cellgrid" context, which draws
	 * glyphs rather than pixels, works either way.
	 */
	canvas?: "auto" | "cells" | "kitty" | "none";

	/**
	 * Whether `<embed type="application/x-pty" src="htop">` runs its
	 * command, in a pseudo-terminal shown in the embed's box.
	 *
	 * - `"none"` (the default): it runs nothing and fires `error`. Markup
	 *   from anywhere else, such as email, must never start a program.
	 * - `"shell"`: it runs `src` with `/bin/sh -c` in a pseudo-terminal:
	 *   Bun's own, or on Node the node-pty package when it is installed.
	 *   Where there is none, such as on Windows, it fires
	 *   `error`.
	 * - `"auto"`: deprecated, the name `"shell"` had in 0.2.8. It will be
	 *   removed in a later release.
	 *
	 * The option decides the embeds no `"ptyembed"` listener takes: each
	 * embed first fires a `PTYEmbedEvent` at the TermDOM, and a listener
	 * that calls `preventDefault()` runs the program itself, on the
	 * event's `transport`.
	 *
	 * Only the page runs programs, never a frame. Any other value throws
	 * a TypeError.
	 *
	 * @experimental The element and its events may change in a minor
	 * release.
	 */
	ptyEmbeds?: "none" | "shell" | "auto";

	/**
	 * The colors the terminal shows, in the bits `screen.colorDepth`
	 * reports: `24` for 24-bit color, `8` for the 256-color palette, `4`
	 * for the 16 basic colors. `"rgb"`, `"256"` and `"ansi"` name the same
	 * three. With `"auto"`, the default, TermDOM
	 * asks the terminal: 24 when it says it has 24-bit color, or when it is
	 * tmux, which converts 24-bit color for the terminal it runs in, and 8
	 * otherwise.
	 */
	colorDepth?: "auto" | ColorDepth;

	/**
	 * Whether the terminal's background is light or dark, which
	 * `prefers-color-scheme` reports. With "auto" (default), TermDOM asks
	 * the terminal, and takes light when it gives no answer. Any other
	 * value throws a TypeError.
	 */
	colorScheme?: "auto" | "light" | "dark";

	/**
	 * Whether the document takes the mouse.
	 *
	 * - `"auto"` (the default): it does while it is on the screen, and asks
	 *   for the pointer's moves only when the page uses them.
	 * - `"none"`: never. The wheel, selection and links stay the terminal's
	 *   own, no mouse event fires, and `@media (hover)` and `(pointer)`
	 *   report `none`.
	 *
	 * Any other value throws a TypeError.
	 */
	mouse?: "auto" | "none";

	/**
	 * Whether an exception the page lets escape ends the session. With
	 * `false`, the default, the error is reported and the app goes on, as
	 * in a browser. With `true`, the first one hands the terminal back,
	 * prints the error and closes the transport with status 1: a process
	 * exits, and an SSH session ends that client's channel alone. Meant
	 * for development, where an error should stop the program where it
	 * happened. Any value but a boolean throws a TypeError.
	 */
	failFast?: boolean;

	/**
	 * The user-agent stylesheet, as CSS text, in place of TermDOM's own.
	 * Its rules sit beneath every rule of the page and apply in its frames
	 * too. The built-in controls keep their own rules whatever it says. To
	 * add, change or delete some of the default's rules, edit
	 * `userAgentStyleSheet` instead. Read once, when the TermDOM is made.
	 * Anything but a string throws a TypeError.
	 */
	userAgentStyles?: string;
}

/**
 * A color depth: `24`, `8` or `4`, the bits `screen.colorDepth` reports,
 * or `"rgb"`, `"256"` or `"ansi"`, the same three by name.
 */
export type ColorDepth = 24 | 8 | 4 | EmittedColorDepth;

const COLOR_DEPTHS = new Map<unknown, EmittedColorDepth>([
	[24, "rgb"],
	[8, "256"],
	[4, "ansi"],
	["rgb", "rgb"],
	["256", "256"],
	["ansi", "ansi"],
]);

function toColorDepth(
	option: TermDOMOptions["colorDepth"],
): EmittedColorDepth | undefined {
	if (option === undefined || option === "auto") {
		return undefined;
	}
	const depth = COLOR_DEPTHS.get(option);
	if (depth === undefined) {
		throw new TypeError(
			'colorDepth must be "auto", 24, 8 or 4 ("rgb", "256" or "ansi")',
		);
	}
	return depth;
}

function toColorScheme(
	option: TermDOMOptions["colorScheme"],
): "light" | "dark" | undefined {
	if (option === undefined || option === "auto") {
		return undefined;
	}
	if (option === "light" || option === "dark") {
		return option;
	}
	throw new TypeError('colorScheme must be "auto", "light" or "dark"');
}

function toDocumentURL(option: string | undefined): string | undefined {
	if (option !== undefined && !URL.canParse(option)) {
		throw new TypeError(`url must be an absolute URL, not ${option}`);
	}
	return option;
}

type GraphicsProtocol = "auto" | "cells" | "kitty";

// The document's setting for an images or canvas option, and whether
// its pixels go out in the kitty graphics protocol: "kitty" as asked,
// "auto" once the terminal says it draws it, "cells" never.
function toGraphicsOption(
	name: "images" | "canvas",
	option: TermDOMOptions["images"],
): {setting: GraphicsSetting; protocol: GraphicsProtocol} {
	if (option === undefined || option === "auto") {
		return {setting: "cells", protocol: "auto"};
	}
	if (option === "cells" || option === "kitty") {
		return {setting: "cells", protocol: option};
	}
	if (option === "none") {
		return {setting: "none", protocol: "cells"};
	}
	throw new TypeError(`${name} must be "auto", "cells", "kitty" or "none"`);
}

function toScripting(option: TermDOMOptions["scripting"]): boolean {
	if (option === undefined || option === "none") {
		return false;
	}
	if (option === "enabled") {
		return true;
	}
	throw new TypeError('scripting must be "none" or "enabled"');
}

function toSecureContext(option: unknown = true): boolean {
	if (typeof option !== "boolean") {
		throw new TypeError("secureContext must be true or false");
	}
	return option;
}

function toReducedMotion(option: TermDOMOptions["reducedMotion"]): boolean {
	if (option === undefined || option === "no-preference") {
		return false;
	}
	if (option === "reduce") {
		return true;
	}
	throw new TypeError('reducedMotion must be "no-preference" or "reduce"');
}

function holdUntilSettled(
	lifetimes: Set<Promise<void>>,
	promise: Promise<unknown>,
): void {
	const lifetime = promise.then(() => {}, () => {});
	lifetimes.add(lifetime);
	void lifetime.then(() => lifetimes.delete(lifetime));
}

// The ptyembed event for an embed's program: null when no listener took
// it, or a promise that settles once the ones that did have started it.
function offerProgram(
	term: TermDOM,
	src: string,
	transport: TerminalTransport,
): Promise<void> | null {
	const waits: Array<Promise<unknown>> = [];
	const lifetimes = _(term).lifetimes;
	const event = runInRealm(null, () =>
		createPTYEmbedEvent(src, transport, (promise) => {
			waits.push(promise);
			holdUntilSettled(lifetimes, promise);
		}),
	);
	term.dispatchEvent(event);
	if (!event.defaultPrevented) {
		return null;
	}
	return Promise.all(waits).then(() => {});
}

function toPTYSpawner(
	option: TermDOMOptions["ptyEmbeds"],
): PTYSpawner | "none" | "unavailable" {
	if (option === undefined || option === "none") {
		return "none";
	}
	if (option === "shell" || option === "auto") {
		return findSpawner() ?? "unavailable";
	}
	throw new TypeError('ptyEmbeds must be "none" or "shell"');
}

function toUserAgentStyles(option: unknown): string {
	if (option === undefined) {
		return UA_STYLES;
	}
	if (typeof option === "string") {
		return option;
	}
	throw new TypeError("userAgentStyles must be a string");
}

// The engine behind renderANSI and print styles markup with the
// user-agent sheet of the TermDOM it renders for, which its options
// carry under this key.
const inheritedUserAgentStyles = Symbol("userAgentStyles");

interface StaticOptions extends
	Pick<TermDOMOptions, "csp" | "url" | "imageWorker"> {
	[inheritedUserAgentStyles]?: UserAgentStyles;
}

function toFailFast(option: unknown): boolean {
	if (option === undefined || typeof option === "boolean") {
		return option === true;
	}
	throw new TypeError("failFast must be a boolean");
}

function toImageWorker(option: unknown): ImageWorker | null {
	if (option === undefined) {
		return null;
	}
	const worker = option as ImageWorker | null;
	if (
		typeof worker?.postMessage !== "function" ||
		typeof worker.addEventListener !== "function" ||
		typeof worker.removeEventListener !== "function"
	) {
		throw new TypeError("imageWorker must be a web Worker");
	}
	return worker;
}

function toMouse(option: TermDOMOptions["mouse"]): boolean {
	if (option === undefined || option === "auto") {
		return true;
	}
	if (option === "none") {
		return false;
	}
	throw new TypeError('mouse must be "auto" or "none"');
}

function isSameCell(a: Readonly<CellSize>, b: Readonly<CellSize>): boolean {
	return a.width === b.width && a.height === b.height;
}

// A cell's side in CSS pixels. Past these, the viewport or the document
// in cells is too large to lay out.
const MIN_CELL_LENGTH = 0.01;
const MAX_CELL_LENGTH = 1000;

function isCellLength(length: unknown): length is number {
	return typeof length === "number" &&
		length >= MIN_CELL_LENGTH &&
		length <= MAX_CELL_LENGTH;
}

function toCellSizeSetting(
	option: TermDOMOptions["cellSize"],
): CellSizeSetting {
	if (option === undefined || option === "unit") {
		return "unit";
	}
	if (option === "auto") {
		return "auto";
	}
	if (
		typeof option === "object" &&
		option !== null &&
		isCellLength(option.width) &&
		isCellLength(option.height)
	) {
		return Object.freeze({width: option.width, height: option.height});
	}
	throw new TypeError(
		`cellSize must be "unit", "auto" or {width, height} with sizes from ${MIN_CELL_LENGTH} to ${MAX_CELL_LENGTH}`,
	);
}

const MIN_PIXEL_RATIO = 0.25;
const MAX_PIXEL_RATIO = 16;

function toPixelRatioSetting(
	option: TermDOMOptions["devicePixelRatio"],
): PixelRatioSetting {
	if (option === undefined || option === "auto") {
		return "auto";
	}
	if (
		typeof option === "number" &&
		option >= MIN_PIXEL_RATIO &&
		option <= MAX_PIXEL_RATIO
	) {
		return option;
	}
	throw new TypeError(
		`devicePixelRatio must be "auto" or a number from ${MIN_PIXEL_RATIO} to ${MAX_PIXEL_RATIO}`,
	);
}

type Lifecycle = "detached" | "attaching" | "attached" | "disposed";
// About a display's refresh. Changes that come faster share a frame.
const FRAME_INTERVAL_MS = 16;
const HELD_ERROR_LIMIT = 50;

/** The events a TermDOM dispatches, by type. */
export interface TermDOMEventMap {
	cellchange: CellChangeEvent;
	fetch: FetchEvent;
	ptyembed: PTYEmbedEvent;

	/** @deprecated Listen for currententrychange at window.navigation. */
	historychange: HistoryChangeEvent;

	/** @deprecated window.navigation goes between the document's entries. */
	historytraverse: HistoryTraverseEvent;
}

// A transport serves the one TermDOM that first attached to it, which
// takes its streams for good.
const transportUsers = new WeakMap<TerminalTransport, TermDOM>();

// The sessions holding errors not yet written. However the process ends,
// by dispose, process.exit(), a signal or a crash, its exit writes what is
// left, after the transport has restored the terminal.
const sessionsHoldingErrors = new Set<TermDOM>();

// The sessions whose document a stdout that is not a terminal has not
// been given. It gets the document once, as it stands when the session
// ends. An exit before dispose() prints it.
const sessionsUnprinted = new Set<TermDOM>();

interface TermDOMSlots extends EventTargetSlots {
	framebuffer: Framebuffer;
	layout: Layout;
	cascade: Cascade;
	painter: Painter;
	// Counts the blocks written, so a frame waiting on the anchor sees one
	// written in the wait.
	seals: number;
	// print() wrote over the document's rows, and no frame has since.
	covered: boolean;
	renderQueued: boolean;
	// How many frames the loop has begun, and the render() calls waiting
	// for the frame after the one under way when they were made. The calls
	// that wait for one frame share its promise.
	framesStarted: number;
	frameWaiters: FrameWaiter[];
	// Which screen frames land on. Switched at the start of a frame when
	// the document's fullscreen state disagrees.
	onAlternateScreen: boolean;
	// The running render loop. A render() during it queues a trailing
	// frame rather than starting another.
	renderInFlight: Promise<void> | null;
	// Whether a frame has been painted in flow, below the prompt. Leaving the
	// alternate screen restores the cursor to where the switch saved it; over
	// flow content that is the content's last row, and the shell's next line
	// would land on it.
	flowPainted: boolean;
	// When the last frame began, so the next waits out the rest of its
	// interval.
	lastFrameAt: number;
	// Errors the page let escape that no log could take live. Printed below
	// the document when the session ends.
	heldErrors: string[];
	errored: boolean;
	// Cleared once an escaped exception has begun to end the session.
	failFast: boolean;
	suspended: boolean;
	// Held errors handed to the output queue whose write has not finished.
	unwrittenErrors: string | null;
	// Timestamps observer entries.
	renderCount: number;
	// What the first frame waits for: the terminal's answers that decide
	// how the page looks.
	firstFrame: Promise<void> | null;
	input: Input;
	// Construction never touches the terminal. attach() does, and dispose()
	// ends the instance for good.
	lifecycle: Lifecycle;
	transport: TerminalTransport;
	// The colorDepth option, or undefined when the terminal is to be asked.
	colorDepth: EmittedColorDepth | undefined;
	// How the images and canvas options send pixels.
	graphicsProtocols: {images: GraphicsProtocol; canvas: GraphicsProtocol};
	exchange: Exchange;
	// Resolves once the session is established and the first frame written.
	attachReady: Promise<void>;
	// Resolves once attach()'s begin phase has run. Awaited only while
	// attaching, because an unconditional await would defer every frame a
	// microtask, and the scrollTop clamp is synchronous by contract.
	attachBegun: Promise<void>;
	// The engine behind renderANSI and print, rebuilt when the width, the
	// cell or the screen's colors change.
	staticSibling: TermDOM | null;
	// What the engine behind renderANSI and print is built with, so markup
	// rendered through it is held to the same policy and base URL.
	staticOptions: StaticOptions;
	imageDecoder: ImageDecoder;
	// Where the document's loads dispatch "fetch", and whose dispose()
	// waits for what its listeners passed to waitUntil(). The engine behind
	// renderANSI and print hands its loads to the TermDOM it renders for.
	fetchTarget: TermDOM;
	// What "fetch" listeners passed to waitUntil(). dispose() waits for it.
	lifetimes: Set<Promise<void>>;
	// Aborts the document's loads when the TermDOM is disposed.
	loads: AbortController;
	// What dispose() returns, to every call.
	disposal: Promise<void>;
	// The window as the engine knows it, which term.window is.
	window: Window;
	userAgentStyles: UserAgentStyles;
}

export interface TermDOM {
	readonly [internals]: TermDOMSlots;
}

/**
 * A document drawn in a terminal. It is the target of a "fetch" event for
 * each load its markup asks for that its policy allows (see FetchEvent).
 */
export class TermDOM extends EventTarget {
	readonly document: Document;
	readonly window: globalThis.Window & typeof globalThis;

	constructor(options: TermDOMOptions = {}) {
		super();
		findRuntimeFetchClasses();
		const cellSize = toCellSizeSetting(options.cellSize);
		const devicePixelRatio = toPixelRatioSetting(options.devicePixelRatio);
		const images = toGraphicsOption("images", options.images);
		const canvas = toGraphicsOption("canvas", options.canvas);
		const imageWorker = toImageWorker(options.imageWorker);
		const pty = toPTYSpawner(options.ptyEmbeds);
		const userAgentStyles =
			(options as StaticOptions)[inheritedUserAgentStyles] ??
			createUserAgentStyles(toUserAgentStyles(options.userAgentStyles));
		const slots = _(this);
		slots.userAgentStyles = userAgentStyles;
		slots.colorDepth = toColorDepth(options.colorDepth);
		slots.graphicsProtocols = {
			images: images.protocol,
			canvas: canvas.protocol,
		};
		const url = toDocumentURL(options.url);
		slots.seals = 0;
		slots.covered = false;

		slots.renderQueued = false;
		slots.framesStarted = 0;
		slots.frameWaiters = [];
		slots.onAlternateScreen = false;
		slots.renderInFlight = null;
		slots.flowPainted = false;
		slots.lastFrameAt = -Infinity;
		slots.heldErrors = [];
		slots.errored = false;
		slots.failFast = toFailFast(options.failFast);
		slots.suspended = false;
		slots.unwrittenErrors = null;
		slots.renderCount = 0;
		slots.firstFrame = null;
		slots.lifecycle = "detached";

		slots.attachReady = Promise.resolve();
		slots.attachBegun = Promise.resolve();
		slots.staticSibling = null;
		slots.staticOptions = {
			csp: options.csp,
			url: options.url,
			imageWorker: options.imageWorker,
			[inheritedUserAgentStyles]: userAgentStyles,
		};
		slots.fetchTarget = this;
		slots.lifetimes = new Set();
		slots.disposal = Promise.resolve();
		slots.imageDecoder = getImageDecoder(imageWorker);
		slots.imageDecoder.retain();
		slots.loads = new AbortController();
		slots.transport = options.transport ?? transportFromProcess();

		const policies = parseContentSecurityPolicies(options.csp ?? "");
		const window = slots.window = createWindow(
			options.html ?? "<!DOCTYPE html><html><head></head><body></body></html>",
			url,
			"text/html",
			toScripting(options.scripting) && !forbidsScripts(policies),
			toSecureContext(options.secureContext),
		);
		this.window = window as unknown as globalThis.Window & typeof globalThis;

		const document = this.document = this.window.document;
		setReducedMotion(document, toReducedMotion(options.reducedMotion));
		const requestPolicy = createRequestPolicy(this, policies);

		// The page's fetch is held to the policy and offered to the fetch
		// listeners as the markup's loads are, and so are a frame's, which
		// takes the loader of the window it is in.
		const loader: DocumentLoader = (target, request, context) =>
			answerRequest(slots.fetchTarget, target, request, context, requestPolicy);
		setDocumentLoader(this.window, loader);
		this.window.fetch = createWindowFetch(document, loader) as
			typeof this.window.fetch;

		slots.layout = new Layout(
			window,
			slots.transport.cols,
			slots.transport.rows,
			new ClusterWidths(),
		);
		slots.cascade = new Cascade(window, slots.layout, userAgentStyles);

		slots.framebuffer = new Framebuffer(
			slots.transport.rows,
			slots.transport.cols,
			slots.colorDepth ?? "256",
			slots.layout.clusterWidths,
		);

		const exchange = slots.exchange = new Exchange(
			slots.transport,
			window,
			slots.layout,
			slots.cascade,
			slots.framebuffer,
			toColorScheme(options.colorScheme),
			toMouse(options.mouse),
		);

		// The framebuffer measures widths over the exchange's probe channel.
		slots.framebuffer.measurer = exchange;
		enableKittyGraphics(this, "kitty");

		attachDocument(document, {
			layout: slots.layout,
			cascade: slots.cascade,
			exchange: slots.exchange,
			framebuffer: slots.framebuffer,
			cellSize,
			devicePixelRatio,
			images: images.setting,
			canvas: canvas.setting,
			pty,
			offerPrograms: (fallback) =>
				hasEventListener(this, "ptyembed")
					? spawnerFromOffer((src, transport) =>
						offerProgram(this, src, transport), fallback)
					: null,
			load: (request, context) =>
				answerRequest(
					slots.fetchTarget,
					document,
					request,
					context,
					requestPolicy,
				),
			allowsInlineHandler: (element) =>
				checkInlineHandler(document, element, requestPolicy),
			allowsPlugin: (element, violations) =>
				checkPlugin(element, requestPolicy, violations),
			loadSignal: slots.loads.signal,
			imageDecoder: slots.imageDecoder,
			buildFrameRenderer,
			render: () => render(this),
			reportUncaught: (error) => {
				slots.errored = true;
				reportUncaught(this, error);
			},
			historyChanged: (url, state, replace) => {
				this.dispatchEvent(
					constructInternal(() =>
						new HistoryChangeEvent("historychange", {url, state, replace}),
					),
				);
			},
			historyTraversed: (delta) => {
				if (slots.lifecycle !== "disposed") {
					this.dispatchEvent(
						constructInternal(() =>
							new HistoryTraverseEvent("historytraverse", {delta}),
						),
					);
				}
			},
		});
		installEditing(exchange);
		// The document had no size until it was attached, so an @media rule
		// in the markup was read against a zero-width viewport. Attaching is
		// a resize, and flips @media results the same way.
		slots.cascade.syncStylesheets();
		focusInitialAutofocus(this.document);

		slots.input = new Input(
			this.document,
			slots.layout,
			slots.cascade,
			slots.framebuffer,
			() => {
				void suspendTermDOM(this);
			},
		);

		slots.painter = new Painter(
			this.document,
			slots.layout,
			slots.cascade,
			slots.framebuffer,
		);

		listenToExchange(this, exchange);
	}

	/**
	 * The user-agent stylesheet of this TermDOM's document and frames:
	 * TermDOM's own, or the `userAgentStyles` option's. Its rules sit
	 * beneath every rule of the page. insertRule, deleteRule and
	 * replaceSync change it as they change any constructed sheet, for
	 * this TermDOM alone. No document lists it, and no tree can adopt it.
	 */
	get userAgentStyleSheet(): CSSStyleSheet {
		return getUserAgentStyleSheet(_(this).userAgentStyles) as unknown as
			CSSStyleSheet;
	}

	/**
	 * Takes over the terminal the constructor was given: starts the
	 * session, sends the startup queries, enables mouse reporting. When the
	 * transport fails to get ready, it rejects and can be called again.
	 * After dispose(), or on a transport another TermDOM has attached to,
	 * it rejects with an InvalidStateError.
	 */
	attach(): Promise<void> {
		const slots = _(this);
		if (slots.lifecycle === "disposed") {
			return Promise.reject(disposedError());
		}
		if (isAttached(this)) {
			return slots.attachReady;
		}
		const user = transportUsers.get(slots.transport);
		if (user !== undefined && user !== this) {
			return Promise.reject(
				new DOMException(
					"The transport has served another TermDOM",
					"InvalidStateError",
				),
			);
		}
		transportUsers.set(slots.transport, this);
		// Resolves when the first frame has been written. The negotiations'
		// silence timeouts must not delay that.
		slots.lifecycle = "attaching";
		setDocumentVisible(this.document, true);
		let begun!: () => void;
		slots.attachBegun = new Promise<void>((resolve) => {
			begun = resolve;
		});
		let started = false;
		const attaching = (async () => {
			await slots.transport.ready;
			// dispose() during the wait ends it. The session never starts.
			if (slots.lifecycle !== "attaching") {
				begun();
				return;
			}

			started = true;
			startSession(this);
			slots.lifecycle = "attached";
			begun();

			// A microtask later, so synchronous code after attach() can still
			// drain its own mutations with render().
			await new Promise<void>((resolve) => queueMicrotask(resolve));
			await render(this);
		})();
		// A transport that never got ready leaves the instance as it was, so
		// attach() can be tried again. One that failed once the session
		// began is handed back.
		slots.attachReady = attaching.catch((error: unknown) => {
			if (slots.lifecycle === "attaching") {
				if (started) {
					void this.dispose();
				} else {
					slots.lifecycle = "detached";
					setDocumentVisible(this.document, false);
				}
			}
			begun();
			throw error;
		});
		return slots.attachReady;
	}

	// lib.dom's shape: the keyed overload first.
	override addEventListener<K extends keyof TermDOMEventMap>(
		type: K,
		listener: (this: TermDOM, event: TermDOMEventMap[K]) => unknown,
		options?: boolean | AddEventListenerOptions,
	): void;
	override addEventListener(
		type: string,
		listener: EventListenerOrEventListenerObject | null,
		options?: boolean | AddEventListenerOptions,
	): void;
	override addEventListener(
		type: string,
		listener: EventListenerOrEventListenerObject | null,
		options?: boolean | AddEventListenerOptions,
	): void {
		super.addEventListener(type, listener, options);
	}

	override removeEventListener<K extends keyof TermDOMEventMap>(
		type: K,
		listener: (this: TermDOM, event: TermDOMEventMap[K]) => unknown,
		options?: boolean | EventListenerOptions,
	): void;
	override removeEventListener(
		type: string,
		listener: EventListenerOrEventListenerObject | null,
		options?: boolean | EventListenerOptions,
	): void;
	override removeEventListener(
		type: string,
		listener: EventListenerOrEventListenerObject | null,
		options?: boolean | EventListenerOptions,
	): void {
		super.removeEventListener(type, listener, options);
	}

	override dispatchEvent(event: globalThis.Event): boolean {
		return super.dispatchEvent(event as never);
	}

	/**
	 * One cell in the terminal's pixels, asked of the terminal now: what
	 * an image or a canvas drawing to the cell's shape divides by. Null
	 * when there is no terminal to ask, before attach() or after
	 * dispose(), or when the terminal does not say. A cell measured at
	 * another size than before is also announced as a cellchange event.
	 */
	async measureCell(): Promise<{width: number; height: number} | null> {
		if (!isAttached(this)) {
			return null;
		}
		const slots = _(this);
		const answer = await queryCellPixels(slots.exchange);
		if (answer === null || !isAttached(this)) {
			return null;
		}
		if (slots.framebuffer.adoptCellPixels(answer.width, answer.height)) {
			cellMeasured(this);
			void render(this);
		}
		return {width: answer.width, height: answer.height};
	}

	/**
	 * Go back or forward to an entry of the document's own history, one a
	 * "historychange" event announced or the one it started on: the nearest
	 * entry with the URL takes the state, the document goes to it, and the
	 * page hears navigate, popstate, then hashchange when the fragment
	 * differs. Where no other entry has the URL, the current one takes the
	 * URL and state. A URL the document could not have pushed throws a
	 * SecurityError, and so does a call after dispose() an
	 * InvalidStateError.
	 *
	 * @deprecated The page's own history.back(), forward() and go(), and
	 * window.navigation's traverseTo(), go between the document's entries.
	 */
	traverse(url: string, state: unknown = null): void {
		if (_(this).lifecycle === "disposed") {
			throw disposedError();
		}
		traverseHistory(this.document, String(url), state);
	}

	/**
	 * Render to ANSI at the transport's width: colors and line breaks, no
	 * cursor controls, no modes. Without an argument, the document as it
	 * stands; with HTML, that markup, leaving the document untouched.
	 * Colors are the framebuffer's: the `colorDepth` option, or what the
	 * terminal said when attached, and 256 colors before it is asked.
	 * After dispose() it throws an InvalidStateError.
	 */
	renderANSI(html?: string): string {
		if (_(this).lifecycle === "disposed") {
			throw disposedError();
		}
		return html === undefined
			? renderStatic(this, "\n")
			: renderStaticHTML(this, html, "\n");
	}

	/**
	 * Write renderANSI(html), or the document without an argument, through
	 * the transport as ordinary output. While a document is attached in
	 * flow, the output goes above it and the document is drawn again
	 * below. After dispose() it rejects with an
	 * InvalidStateError.
	 */
	print(html?: string): Promise<void> {
		const slots = _(this);
		if (slots.lifecycle === "disposed") {
			return Promise.reject(disposedError());
		}
		const lineEnding = isAttached(this) && slots.transport.interactive
			? "\r\n"
			: "\n";
		if (html === undefined) {
			sessionsUnprinted.delete(this);
		}
		const output = html === undefined
			? renderStatic(this, lineEnding)
			: renderStaticHTML(this, html, lineEnding);
		if (!output) {
			return Promise.resolve();
		}
		if (lineEnding === "\n" || isFullscreen(this)) {
			return slots.exchange.write(output);
		}
		// Over the region's rows, which the next frame paints again below.
		if (slots.renderCount > 0 && !slots.exchange.sealed) {
			void cursorToRow(slots.exchange, slots.framebuffer.documentTop + 1);
		}
		void writeLines(slots.exchange, output);
		setPageBelowCursor(slots.exchange, null);
		const written = eraseBelow(slots.exchange);
		forgetGraphics(this);
		slots.exchange.sealed = true;
		slots.covered = true;
		slots.seals++;
		requestRender(this.document);
		return written;
	}

	/**
	 * `await using term = new TermDOM()` disposes on scope exit and waits
	 * for the restores, as dispose() does.
	 */
	[Symbol.asyncDispose](): Promise<void> {
		return this.dispose();
	}

	/**
	 * Hand the terminal back. Resolves when every restore has reached the
	 * transport, the replies the terminal still owes have been read or
	 * waited on for 200ms, and what "fetch" listeners passed to waitUntil()
	 * has settled. Every call returns the same promise. Loads still in
	 * flight are aborted. The process transport also restores the
	 * shell-critical modes synchronously, or at exit while replies are
	 * still owed, so exiting without awaiting leaves the shell usable.
	 */
	dispose(): Promise<void> {
		const slots = _(this);
		if (slots.lifecycle === "disposed") {
			return slots.disposal;
		}

		const wasAttached = isAttached(this);
		slots.lifecycle = "disposed";
		slots.loads.abort();
		slots.imageDecoder.release();
		setDocumentVisible(this.document, false);

		// Frames painted in place, so nothing reached the scrollback. Write the
		// document out now. Skip this if no frame was ever painted, because the
		// erases would land on someone else's rows, and skip it while
		// fullscreen, because the screen switch restores what was there before
		// entry, and that is the record. A pipe has no screen to switch.
		const closingFullscreen = isFullscreen(this);
		if (
			wasAttached &&
			slots.renderCount > 0 &&
			!(closingFullscreen && slots.transport.interactive)
		) {
			// A paint that fails on the way out must not keep the terminal's
			// modes from being restored.
			try {
				flushDocument(this);
			} catch (error) {
				holdError(this, error);
			}
		}
		forgetGraphics(this);

		// Leaving the alternate screen puts the cursor where the switch saved
		// it, on the flow content's bottom row. Step below it, or the shell's
		// next line lands on ours.
		restoreEngagedModes(slots.exchange);
		dropFullscreen(this.document);
		// A program that was fullscreen from its first frame leaves nothing
		// behind, as vim does: the cursor returns to the command line.
		if (closingFullscreen && slots.transport.interactive && slots.flowPainted) {
			void slots.exchange.write("\r\n");
		}
		writeHeldErrors(this);

		// The last frames' DSR replies may be on the wire. The exchange reads
		// them before it hands the terminal back, or the shell receives them
		// as typing.
		const drained = slots.exchange.dispose();

		if (slots.staticSibling) {
			void slots.staticSibling.dispose();
			slots.staticSibling = null;
		}
		dispose(slots.cascade);
		slots.layout.dispose();
		clearHighlights(this.document);
		disconnectObservers(this.document);
		clearWindowTimers(slots.window);
		discardFrames(this.document);
		slots.disposal = Promise.all([
			flushExchange(slots.exchange),
			drained,
			...slots.lifetimes,
		]).then(() => {});
		return slots.disposal;
	}
}

function createRequestPolicy(
	term: TermDOM,
	policies: RequestPolicy["policies"],
): RequestPolicy {
	const slots = _(term);
	return {
		policies,
		signal: slots.loads.signal,
		extend: (promise) => {
			holdUntilSettled(_(slots.fetchTarget).lifetimes, promise);
		},
		violate: (at, init) => {
			dispatchAsUserAgent(
				at as never,
				createEventIn(term.document, () =>
					new SecurityPolicyViolationEvent("securitypolicyviolation", init),
				) as never,
			);
		},
	};
}

function listenToExchange(term: TermDOM, exchange: Exchange): void {
	const slots = _(term);
	// A canceled or untrusted beforeunload does not close.
	exchange.addEventListener("beforeunload", (event) => {
		if (
			!event.isTrusted ||
			event.defaultPrevented ||
			(event as BeforeUnloadEvent).returnValue !== ""
		) {
			return;
		}
		closeTermDOM(term);
	});

	// A page can dispatch an event of the same name on the document.
	// Only the exchange's own reach these. document.close() flushes the
	// document into the scrollback and seals it. The next mutation
	// starts a fresh one below it.
	exchange.addEventListener("seal", (event) => {
		if (
			event.target !== exchange || !isAttached(term) || slots.renderCount === 0
		) {
			return;
		}
		flushDocument(term);
		forgetGraphics(term);
		slots.exchange.sealed = true;
		slots.seals++;
	});
	exchange.addEventListener("schemechange", (event) => {
		if (event.target !== exchange || !isAttached(term)) {
			return;
		}
		slots.cascade.syncStylesheets();
		syncMediaQueries(term.document);
		// Translucent colors blend with the terminal's background, which no
		// cell's own change says moved.
		if (slots.renderCount > 0) {
			slots.framebuffer.repaintAll();
		}
		void render(term);
	});
	exchange.addEventListener("terminalclose", (event) => {
		if (event.target === exchange) {
			closeTermDOM(term);
		}
	});
}

function startSession(term: TermDOM): void {
	const slots = _(term);
	startExchange(slots.exchange, slots.input);
	if (slots.transport.interactive) {
		setDisplayType(slots.exchange, "bracketedPaste", true);
		setDisplayType(slots.exchange, "focusReporting", true);
		setDisplayType(slots.exchange, "schemeReporting", true);
		ownAutowrap(slots.exchange);
		// So dispose can restore the title.
		setDisplayType(slots.exchange, "titleStack", true);
		if (term.document.title) {
			void slots.exchange.setTitle(term.document.title);
		}
	}
	syncMouseReporting(term);
	syncHoverReporting(term);
	// The terminal's background, asked first so the first frame can
	// wait for it.
	void negotiateColorScheme(slots.exchange);
	// What colors the terminal shows, when the program leaves it to the
	// terminal to say. Asked before DA1, like the background.
	const depthSettled = slots.colorDepth === undefined
		? negotiateColorDepth(slots.exchange).then((depth) => {
			if (isAttached(term) && depth !== slots.framebuffer.colorDepth) {
				slots.framebuffer.rebind(depth);
				syncMediaQueries(term.document);
				void render(term);
			}
		})
		: Promise.resolve();
	// A terminal answers in the order it was asked, so once it answers
	// DA1, one that said nothing of its background never will.
	const answered = queryDeviceAttributes(slots.exchange);
	initializeCursorDetection(slots.exchange);
	// A terminal that answers nothing is not waited on past the cursor
	// question the anchor already waits for.
	const cursor = slots.exchange.cursorDetectionPending;
	const schemeSettled = (
		cursor === null ? answered : Promise.race([answered, cursor])
	).then(() => {
		abandonColorSchemeQuery(slots.exchange);
		abandonColorDepthQuery(slots.exchange);
	});
	// Whether images draw in pixels, and through tmux, which the first
	// frame waits for so it does not draw them in cells first, or send
	// them where tmux drops them. Whether the terminal tmux runs in draws
	// them is asked after, and the images repaint if it does, as they do
	// when an answer comes after the wait.
	const {images, canvas} = slots.graphicsProtocols;
	const asks = images === "auto" || canvas === "auto";
	let askedInTmux = false;
	const adoptGraphics = () => {
		const {drawn, tmux, drawnInTmux} = slots.exchange.kittyGraphics;
		const graphics = slots.framebuffer.graphics;
		if (tmux && graphics !== null) {
			graphics.passthrough = true;
		}
		if (!asks || !isAttached(term)) {
			return;
		}
		if (drawn || drawnInTmux) {
			startKittyGraphics(term, !drawn);
		} else if (tmux && !askedInTmux) {
			askedInTmux = true;
			void negotiateKittyGraphicsInTmux(slots.exchange).then(adoptGraphics);
		}
	};
	const negotiatesGraphics = asks || images === "kitty" || canvas === "kitty";
	if (negotiatesGraphics) {
		slots.exchange.addEventListener("graphicschange", (event) => {
			if (event.target === slots.exchange) {
				adoptGraphics();
			}
		});
	}
	const graphicsSettled = negotiatesGraphics
		? negotiateKittyGraphics(slots.exchange).then(adoptGraphics)
		: Promise.resolve();
	void negotiateBidi(slots.exchange);
	void negotiateGraphemeClusters(slots.exchange);
	void negotiateKeyboard(slots.exchange);
	// Math draws its bars as overlines once the terminal has agreed
	// to them, so what was measured before the answer measures again.
	void negotiateOverline(slots.exchange).then((agreed) => {
		if (agreed && isAttached(term)) {
			invalidateTextMeasurement(slots.layout);
			void render(term);
		}
	});
	scrubProbeEcho(slots.exchange);
	// After the erase, which is for the mode probes' echo. What was
	// painted against the guessed cell repaints when the answer lands.
	// When the cell sizes the page, the first frame waits for it, so
	// the page never lays out against the guess.
	const measuresCell = getCellSizeSetting(term.document) === "auto";
	const cellAnswered = negotiateCellPixels(slots.exchange).then(
		(cellChanged) => {
			if (!isAttached(term)) {
				return;
			}
			if (cellChanged) {
				cellMeasured(term);
			}
			void render(term);
		},
	);
	// The first frame is drawn in the colors the terminal chose and can
	// show, and, when the cell sizes the page, at the size it reported.
	// Input does not wait for any of them.
	slots.firstFrame = Promise.all([
		schemeSettled,
		depthSettled,
		graphicsSettled,
		...(measuresCell ? [cellAnswered] : []),
	]).then(() => {});
	// A font zoom resizes the grid, and the cell with it, so the cell
	// is asked again. When the cell sizes the page, the page hears of
	// the resize once, when the cell is known.
	if (measuresCell) {
		deferResizeEvent(slots.exchange);
	}
	slots.exchange.addEventListener("cellchange", (event) => {
		if (event.target === slots.exchange && isAttached(term)) {
			cellMeasured(term);
			void render(term);
		}
	});
	slots.exchange.addEventListener("terminalresize", (event) => {
		const {sizeChanged} = event as TerminalResizeEvent;
		void negotiateCellPixels(slots.exchange).then((cellChanged) => {
			if (!isAttached(term)) {
				return;
			}
			if (cellChanged) {
				cellMeasured(term);
				void render(term);
			} else if (sizeChanged && measuresCell) {
				dispatchAsUserAgent(
					term.window,
					createEventIn(term.document, () => new Event("resize")),
				);
			}
		});
	});
}

/**
 * Ctrl+Z: hand the terminal back, stop until the shell continues the
 * program, and take it again. The document is hidden meanwhile, as a
 * backgrounded tab is. A document in flow is written into the
 * scrollback, so the shell's lines land below it and the document starts
 * again under them; a fullscreen one leaves the alternate screen and
 * comes back to it.
 */
async function suspendTermDOM(termDOM: TermDOM): Promise<void> {
	const termDOMSlots = _(termDOM);
	const suspend = termDOMSlots.transport.suspend;
	if (
		suspend === undefined ||
		termDOMSlots.lifecycle !== "attached" ||
		termDOMSlots.suspended
	) {
		return;
	}
	termDOMSlots.suspended = true;
	setDocumentVisible(termDOM.document, false);
	const fullscreen = isFullscreen(termDOM);
	if (!fullscreen && termDOMSlots.renderCount > 0) {
		flushDocument(termDOM);
		termDOMSlots.exchange.sealed = true;
	}
	forgetGraphics(termDOM);
	releaseModes(termDOMSlots.exchange);
	await flushExchange(termDOMSlots.exchange);
	await drainReplies(termDOMSlots.exchange);
	if (termDOMSlots.lifecycle !== "attached") {
		return;
	}
	await suspend.call(termDOMSlots.transport);
	termDOMSlots.suspended = false;
	if (termDOMSlots.lifecycle !== "attached") {
		return;
	}
	reclaimModes(termDOMSlots.exchange);
	void negotiateColorScheme(termDOMSlots.exchange);
	if (termDOM.document.title) {
		void termDOMSlots.exchange.setTitle(termDOM.document.title);
	}
	if (fullscreen) {
		termDOMSlots.framebuffer.repaintAll();
	}
	setDocumentVisible(termDOM.document, true);
	void render(termDOM);
}

/**
 * How the session ended, as an exit status: 130 when Ctrl-C closed it, as
 * a shell reports an interrupt, 1 when the page let an exception escape,
 * and 0 otherwise.
 */
function getExitStatus(termDOM: TermDOM): number {
	const termDOMSlots = _(termDOM);
	if (termDOMSlots.exchange.interrupted) {
		return 130;
	}
	return termDOMSlots.errored ? 1 : 0;
}

/**
 * An exception the page let escape, once the window's error event has
 * not handled it. A browser would log it to the console and go on. The
 * console here is the transport's log when it has one apart from the
 * screen, and the scrollback below the document at the end otherwise.
 * The app runs on either way, unless failFast ends the session.
 */
function reportUncaught(termDOM: TermDOM, error: unknown): void {
	const text = formatError(error);
	const termDOMSlots = _(termDOM);
	if (!termDOMSlots.transport.logError?.(text)) {
		if (!isAttached(termDOM) || !termDOMSlots.transport.interactive) {
			console.error(text);
		} else {
			holdError(termDOM, error);
		}
	}
	if (termDOMSlots.failFast) {
		termDOMSlots.failFast = false;
		failTermDOM(termDOM);
	}
}

// As closeTermDOM, for a session that is not attached too: a process
// that never attached exits all the same.
function failTermDOM(termDOM: TermDOM): void {
	const termDOMSlots = _(termDOM);
	if (termDOMSlots.lifecycle === "disposed") {
		return;
	}
	void endSession(termDOM, !termDOMSlots.exchange.transportClosed);
}

let exitHookInstalled = false;

function installExitHook(): void {
	if (exitHookInstalled) {
		return;
	}
	exitHookInstalled = true;
	process.on("exit", () => {
		for (const session of sessionsUnprinted) {
			const output = takeUnprinted(session);
			if (output) {
				_(session).transport.writeSync?.(output);
			}
		}
		for (const session of sessionsHoldingErrors) {
			const text =
				(_(session).unwrittenErrors ?? "") + (takeHeldErrors(session) ?? "");
			if (text !== "") {
				_(session).transport.writeSync?.(text);
			}
		}
	});
}

function holdError(termDOM: TermDOM, error: unknown): void {
	const held = _(termDOM).heldErrors;
	held.push(formatError(error));
	if (held.length > HELD_ERROR_LIMIT) {
		held.shift();
	}
	sessionsHoldingErrors.add(termDOM);
	installExitHook();
}

// The held errors as the lines to print, emptying the hold.
function takeHeldErrors(termDOM: TermDOM): string | null {
	const termDOMSlots = _(termDOM);
	const held = termDOMSlots.heldErrors;
	termDOMSlots.heldErrors = [];
	if (held.length === 0 || !termDOMSlots.transport.interactive) {
		return null;
	}
	return held.join("\r\n") + "\r\n";
}

// Into the output queue, after the document. Until that write lands, the
// process's exit writes the text itself.
function writeHeldErrors(termDOM: TermDOM): void {
	const text = takeHeldErrors(termDOM);
	const termDOMSlots = _(termDOM);
	if (text === null) {
		if (termDOMSlots.unwrittenErrors === null) {
			sessionsHoldingErrors.delete(termDOM);
		}
		return;
	}
	termDOMSlots.unwrittenErrors = (termDOMSlots.unwrittenErrors ?? "") + text;
	void writeLines(termDOMSlots.exchange, text).then(() => {
		termDOMSlots.unwrittenErrors = null;
		if (termDOMSlots.heldErrors.length === 0) {
			sessionsHoldingErrors.delete(termDOM);
		}
	});
}

// The page wrote the message, so its control bytes are shown, not acted
// on.
function formatError(error: unknown): string {
	const text = error instanceof Error
		? error.stack || `${error.name}: ${error.message}`
		: String(error);
	return showControlBytes(text.replace(/\r\n/g, "\n")).replace(/\n/g, "\r\n");
}

function isFullscreen(termDOM: TermDOM): boolean {
	return termDOM.document.fullscreenElement !== null;
}

function isAttached(termDOM: TermDOM): boolean {
	const lifecycle = _(termDOM).lifecycle;
	return lifecycle === "attaching" || lifecycle === "attached";
}

/**
 * End the session. Called when the window closed and beforeunload
 * allowed it, or when the terminal went away.
 */
function closeTermDOM(termDOM: TermDOM): void {
	// A terminal that went away has nothing to drain or close.
	const termDOMSlots = _(termDOM);
	void endSession(
		termDOM,
		isAttached(termDOM) && !termDOMSlots.exchange.transportClosed,
	);
}

// Waits for attach to finish so the final output lands where the frame
// was, and lets everything dispose queued reach the wire before the
// transport acts on the close (a process transport exits).
async function endSession(termDOM: TermDOM, live: boolean): Promise<void> {
	const termDOMSlots = _(termDOM);
	if (live && isAttached(termDOM)) {
		await termDOMSlots.attachReady.catch(() => {});
	}
	await termDOM.dispose();
	if (live) {
		termDOMSlots.transport.close({status: getExitStatus(termDOM)});
	}
}

/**
 * The mouse is captured while the document owns the document scroll. When the
 * wheel has been yielded to the terminal, capture would take the user's
 * scrollback and selection for nothing.
 */
function syncMouseReporting(termDOM: TermDOM): void {
	const termDOMSlots = _(termDOM);
	const wanted =
		isAttached(termDOM) &&
		termDOMSlots.transport.interactive &&
		termDOMSlots.exchange.takesMouse &&
		!termDOMSlots.input.mouseCaptureYielded;
	setDisplayType(termDOMSlots.exchange, "mouseCapture", wanted);
}

/**
 * Motion reporting (1003) sends a report per cell the pointer crosses, so
 * it is on only while capture is on and something observes hover: the
 * page, a frame drawn in it, or a program in an embed that asked for
 * motion itself.
 */
function syncHoverReporting(termDOM: TermDOM): void {
	const termDOMSlots = _(termDOM);
	const document = termDOM.document;
	const wanted =
		hasDisplayType(termDOMSlots.exchange, "mouseCapture") &&
		(programsWantMotion(document) ||
			[
				{document, cascade: termDOMSlots.cascade},
				...getDrawnFrameDocuments(document),
			].some((drawn) =>
				hoverListenerCount(drawn.document) > 0 ||
				hoverRulesExist(drawn.cascade),
			));
	setDisplayType(termDOMSlots.exchange, "motionReporting", wanted);
}

// An image's or a canvas's natural size in cells is its pixels over the
// cell's, so a cell measured anew lays them out again.
// What the engine sized from the terminal's cell follows it: images,
// always, and every length the page wrote when the cell sizes the page.
function cellMeasured(termDOM: TermDOM): void {
	relayoutReplacedElements(termDOM.document);
	if (getCellSizeSetting(termDOM.document) === "auto") {
		cellSizeChanged(termDOM);
	} else {
		syncMediaQueries(termDOM.document);
	}
	const {width, height} = _(termDOM).framebuffer.cellPixels;
	termDOM.dispatchEvent(
		constructInternal(() => new CellChangeEvent("cellchange", {width, height})),
	);
}

// Every length the page wrote measures differently now, and so does the
// viewport, as after a resize.
function cellSizeChanged(termDOM: TermDOM): void {
	_(termDOM).cascade.syncStylesheets();
	const window = termDOM.window;
	dispatchAsUserAgent(
		window,
		createEventIn(window.document, () => new Event("resize")),
	);
	syncMediaQueries(termDOM.document);
}

class FrameWaiter {
	readonly frame: number;
	readonly promise: Promise<void>;
	resolve!: () => void;
	reject!: (error: unknown) => void;

	constructor(frame: number) {
		this.frame = frame;
		this.promise = new Promise((resolve, reject) => {
			this.resolve = resolve;
			this.reject = reject;
		});
	}
}

// Settled once a frame begun after the call has been painted, which holds
// the caller's changes, or once the loop stops without painting one.
function waitForFrame(termDOM: TermDOM): Promise<void> {
	const termDOMSlots = _(termDOM);
	const waiters = termDOMSlots.frameWaiters;
	const frame = termDOMSlots.framesStarted + 1;
	const last = waiters[waiters.length - 1];
	if (last !== undefined && last.frame === frame) {
		return last.promise;
	}
	const waiter = new FrameWaiter(frame);
	waiters.push(waiter);
	return waiter.promise;
}

function settleFrameWaiters(termDOM: TermDOM, painted: number): void {
	const waiters = _(termDOM).frameWaiters;
	let kept = 0;
	for (let index = 0; index < waiters.length; index++) {
		const waiter = waiters[index];
		if (waiter.frame <= painted) {
			waiter.resolve();
		} else {
			waiters[kept++] = waiter;
		}
	}
	waiters.length = kept;
}

async function render(termDOM: TermDOM): Promise<void> {
	// Until attach(), mutations keep the DOM and layout live but write
	// nothing. Nor while suspended: the terminal is the shell's until the
	// program resumes, and resuming renders.
	const termDOMSlots = _(termDOM);
	if (!isAttached(termDOM) || termDOMSlots.suspended) {
		return;
	}

	// A settling resize suppresses every render until its re-anchored
	// redraw.
	if (termDOMSlots.exchange.resizing) {
		return;
	}

	// Coalesce, never drop. A dropped render leaves the diff's previous
	// buffer out of step with the screen. The loop folds this call's changes
	// into a trailing frame, so awaiting render() means they are painted.
	// It waits for that frame, not for the loop to go idle, which a
	// requestAnimationFrame chain never lets it do.
	if (termDOMSlots.renderInFlight !== null) {
		termDOMSlots.renderQueued = true;
		return waitForFrame(termDOM);
	}

	// The loop's first synchronous step can trigger a render, which has to
	// coalesce too, so claim the slot before starting.
	termDOMSlots.renderInFlight = Promise.resolve();
	const painted = waitForFrame(termDOM);
	let framesAwaiting = false;
	const frames = (async () => {
		try {
			// After the task that asked, and every microtask it queued, as a
			// browser renders: an edit and whatever answers it in its own
			// microtasks are one frame, not a frame of the half-done edit. A
			// task the runtime runs at once, not a timer, which sleeps the
			// process and, on a loaded machine, waits for the scheduler to
			// give it the processor back.
			await new Promise<void>((resolve) => queueTask(resolve));
			do {
				termDOMSlots.renderQueued = false;
				if (termDOMSlots.lifecycle === "attaching") {
					await termDOMSlots.attachBegun;
				}
				// The first frame, its callbacks included, waits for what
				// decides how the page looks.
				if (termDOMSlots.firstFrame !== null) {
					const first = termDOMSlots.firstFrame;
					await first;
					if (termDOMSlots.firstFrame === first) {
						termDOMSlots.firstFrame = null;
					}
				}
				// A disposed engine paints nothing, so a callback chain that
				// never ends would spin here forever; it ends with the engine.
				// One whose attach failed waits for the next attach, and a
				// suspended one for resuming.
				if (!isAttached(termDOM) || termDOMSlots.suspended) {
					break;
				}
				// One frame per interval at most. What changes in the wait,
				// a burst of keys or a timer's updates, is drawn once. The
				// wait is a task even when the last frame ran over, or a
				// requestAnimationFrame chain would run frame after frame on
				// microtasks alone, and input and timers would never get a turn.
				const wait =
					termDOMSlots.lastFrameAt + FRAME_INTERVAL_MS - performanceNow();
				await new Promise<void>((resolve) => {
					if (wait > 0) {
						setTimeout(resolve, wait);
					} else {
						queueTask(resolve);
					}
				});
				if (!isAttached(termDOM) || termDOMSlots.suspended) {
					break;
				}
				// A resize that began in the wait draws its own frame once
				// it settles.
				if (termDOMSlots.exchange.resizing) {
					break;
				}
				termDOMSlots.lastFrameAt = performanceNow();
				const frame = ++termDOMSlots.framesStarted;
				// The order of "update the rendering": the frame callbacks
				// first, then style, layout and paint, so what a callback
				// changes lands in the frame it ran for and nothing is shown
				// in between. A callback that schedules another frame re-queues
				// the loop, so requestAnimationFrame chains tick frame by frame.
				// Never inside the requestAnimationFrame() call that held it:
				// the loop's first step runs synchronously from there.
				framesAwaiting = false;
				// The wheel comes before the callbacks, as in a browser, so one
				// reads where the page has scrolled to.
				deliverPendingWheel(termDOMSlots.input);
				if (hasFrameCallbacks(termDOM.document)) {
					await Promise.resolve();
					framesAwaiting = runFrameCallbacks(termDOM.document);
				}
				await renderOnce(termDOM);
				// After the paint, never inside the scrollTo() that asked
				// for it. A listener's mutations queue the next frame.
				runScrollSteps(termDOM.document);
				settleFrameWaiters(termDOM, frame);
			} while (termDOMSlots.renderQueued || framesAwaiting);
		} catch (error) {
			// The page's own exceptions were reported where they happened,
			// so this is the engine failing. A transport that logs errors is
			// told first, as an embedder that catches nothing out of here
			// would otherwise see only a page gone blank. Then the terminal
			// is handed back, so the crash reads as one: the last frame in
			// the scrollback, the shell restored, the stack below.
			if (import.meta.litest) {
				noteEngineError(error);
			}
			termDOMSlots.transport.logError?.(formatError(error));
			const live = !termDOMSlots.exchange.transportClosed;
			try {
				await termDOM.dispose();
			} catch (_err) {
				// The failure that got us here.
			}
			// Raised once: to whoever waits for a frame, or else out of the
			// loop.
			const waiters = termDOMSlots.frameWaiters;
			termDOMSlots.frameWaiters = [];
			for (const waiter of waiters) {
				waiter.reject(error);
			}
			// The transport closes with a failing status, as failFast's does,
			// so an embedder can tell a crash from a quit.
			if (live) {
				termDOMSlots.errored = true;
				termDOMSlots.transport.close({status: getExitStatus(termDOM)});
			}
			if (waiters.length === 0) {
				throw error;
			}
		} finally {
			termDOMSlots.renderInFlight = null;
			settleFrameWaiters(termDOM, Infinity);
		}
	})();
	termDOMSlots.renderInFlight = frames;
	return painted;
}

/**
 * The await on the interactive renderer matters. The probe-echo scrub
 * that attach queued must reach the terminal before the first frame
 * does.
 */
async function renderOnce(termDOM: TermDOM): Promise<void> {
	// A render loop can outlive dispose() by one queued frame.
	const termDOMSlots = _(termDOM);
	if (termDOMSlots.lifecycle === "attaching") {
		await termDOMSlots.attachBegun;
	}
	if (!isAttached(termDOM) || termDOMSlots.suspended) {
		return;
	}
	if (!termDOMSlots.transport.interactive) {
		printStatic(termDOM);
		return;
	}

	await renderInteractive(termDOM);
}

/**
 * Run the observers against the layout just produced. A callback that
 * mutates schedules the next frame through the mutation observer.
 */
function afterRender(termDOM: TermDOM): void {
	const termDOMSlots = _(termDOM);
	termDOMSlots.renderCount++;
	// A hidden document gets no observer entries, as a background tab
	// gets none; they are delivered with the first frame after it shows.
	if (
		hasObservers(termDOM.document) &&
		termDOM.document.visibilityState === "visible"
	) {
		// The viewport in document coordinates, for IntersectionObserver.
		const viewport = new termDOM.window.DOMRect(
			termDOMSlots.framebuffer.scrollCol,
			termDOMSlots.framebuffer.scrollRow,
			termDOMSlots.framebuffer.cols,
			termDOMSlots.framebuffer.rows,
		);
		flushObservers(
			termDOM.document,
			termDOMSlots.layout,
			viewport,
			termDOMSlots.renderCount,
		);
	}
	// The stylesheets have parsed, so whether any rule tests :hover is
	// current.
	syncMouseReporting(termDOM);
	syncHoverReporting(termDOM);
}

/**
 * A frame for a stdout that is not a terminal. Nothing written can be
 * redrawn, so the frame lays out for the page's observers and the
 * document is printed once, when the session ends.
 */
function printStatic(termDOM: TermDOM): void {
	applyMutations(termDOM.document);
	const termDOMSlots = _(termDOM);
	termDOMSlots.layout.performLayout();
	framePainted(termDOMSlots.layout);
	sessionsUnprinted.add(termDOM);
	installExitHook();
	afterRender(termDOM);
}

// The document as plain lines, once, for a stdout that is not a terminal.
function takeUnprinted(termDOM: TermDOM): string | null {
	if (!sessionsUnprinted.delete(termDOM)) {
		return null;
	}
	return renderStatic(termDOM, "\n") || null;
}

/**
 * Frames repaint in place and commit nothing, so on the way out the
 * terminal has only seen the last one. Erase our rows and print the
 * document whole into the scrollback, like any command's output.
 */
function flushDocument(termDOM: TermDOM): void {
	const termDOMSlots = _(termDOM);
	if (!termDOMSlots.transport.interactive) {
		const output = takeUnprinted(termDOM);
		if (output) {
			void termDOMSlots.exchange.write(output);
		}
		return;
	}

	// A block written since the last frame left the cursor under it. The
	// document sealed and not changed since is that block.
	const top = termDOMSlots.exchange.sealed
		? -1
		: termDOMSlots.framebuffer.documentTop;
	const changed = applyMutations(termDOM.document);
	if (top < 0 && !termDOMSlots.covered && !changed) {
		return;
	}
	termDOMSlots.covered = false;
	// Images drawn in pixels stay in pixels in the scrollback.
	const graphics = termDOMSlots.framebuffer.colorDepth === "rgb"
		? termDOMSlots.framebuffer.graphics
		: null;
	// A frame of its own, so forgetKittyImages keeps only what it paints.
	if (graphics !== null) {
		graphics.frame++;
	}
	const output = renderStatic(termDOM, "\r\n", graphics);
	// Fixed boxes aren't in the output, but may be on screen to erase.
	const onScreen =
		top >= 0 &&
		termDOMSlots.framebuffer.prev?.cluster.some((cluster) => cluster !== 0);
	if (!output && !onScreen) {
		return;
	}

	// Every output line clears itself and one partial erase covers what the
	// old frame held below. Never a full ED from the top. tmux archives a
	// fully erased screen into the scrollback, which put the document there
	// twice.
	if (top >= 0) {
		void cursorToRow(termDOMSlots.exchange, top + 1);
	}
	if (!termDOMSlots.onAlternateScreen) {
		setPageBelowCursor(termDOMSlots.exchange, null);
	}
	if (graphics !== null) {
		const uploads = takeKittyUploads(graphics);
		if (uploads) {
			void termDOMSlots.exchange.write(uploads);
		}
	}
	void writeLines(termDOMSlots.exchange, output);
	void eraseBelow(termDOMSlots.exchange);
	if (graphics !== null) {
		const deletes = forgetKittyImages(graphics, graphics.frame);
		if (deletes) {
			void termDOMSlots.exchange.write(deletes);
		}
	}
}

/** The document as ANSI: colors and line breaks, no cursor controls, no modes. */
function renderStatic(
	termDOM: TermDOM,
	lineEnding: "\n" | "\r\n",
	graphics: KittyImages | null = null,
): string {
	flushLayout(termDOM.document);
	const {framebuffer, layout, painter} = _(termDOM);
	// The whole page has no viewport. A fixed box would cover what it was drawn
	// over, so it is left out, and a sticky box is where it is in the flow.
	// A fullscreen page is the screen, and is drawn as it is there.
	const fullscreen = isFullscreen(termDOM);
	const {scrollCol, scrollRow} = framebuffer;
	framebuffer.scrollCol = 0;
	framebuffer.scrollRow = 0;
	layout.withoutViewport = !fullscreen;
	layout.noteScroll();
	layout.performLayout();
	try {
		return framebuffer.renderStatic(
			fullscreen ? framebuffer.rows : layout.documentPaintHeight(),
			lineEnding,
			(context) => {
				context.graphics = graphics;
				paint(painter, context);
			},
		);
	} finally {
		framebuffer.scrollCol = scrollCol;
		framebuffer.scrollRow = scrollRow;
		layout.withoutViewport = false;
		layout.noteScroll();
	}
}

// The rows a scroll leaves for the frame to paint, or undefined for all of
// them. The terminal shifts the rest, unless something over them stays put.
function getRowsAfterScroll(
	termDOM: TermDOM,
	journalled: {element: Element; delta: number} | null,
	boxShift: {delta: number; top: number; end: number} | null,
	pageShift: {delta: number; top: number; end: number} | null,
	regionHeight: number,
): Array<[number, number]> | undefined {
	const {framebuffer, painter} = _(termDOM);
	if (framebuffer.wholeDamage) {
		return undefined;
	}
	const {frameScrollRows} = framebuffer.journal;
	if (journalled === null) {
		return frameScrollRows === 0 || !isPageScrollable(termDOM.document)
			? []
			: getRowsAfterPageScroll(
				painter,
				pageShift ?? {delta: frameScrollRows, top: 0, end: regionHeight},
				regionHeight,
			);
	}
	if (
		boxShift === null ||
		!rowShiftCarriesPaint(painter, journalled.element, boxShift)
	) {
		return undefined;
	}
	return [getExposedRows(boxShift)];
}

/**
 * A window of the document, repainted in place in a region below the
 * anchor. Needing more rows scrolls earlier output into the
 * scrollback. Nothing on screen above the region is painted over.
 */
async function renderInteractive(termDOM: TermDOM): Promise<void> {
	// close() sealed the previous document. Start a fresh one below it.
	const termDOMSlots = _(termDOM);
	if (termDOMSlots.exchange.sealed) {
		scrollDocument(termDOMSlots, "top", 0);
		scrollDocument(termDOMSlots, "left", 0);
		termDOMSlots.framebuffer.repaintAll();
		// A block written in the wait moved the cursor past the row asked
		// for.
		let seals: number;
		do {
			seals = termDOMSlots.seals;
			// A terminal that does not answer leaves the anchor where it
			// was, as at attach, and dispose() gives the question up.
			await detectAnchor(termDOMSlots.exchange, NaN);
			if (termDOMSlots.lifecycle === "disposed") {
				return;
			}
			// The rows moved since. The resize asks for a frame once it
			// settles, which finds the anchor again.
			if (termDOMSlots.exchange.resizing) {
				return;
			}
		} while (seals !== termDOMSlots.seals);
		termDOMSlots.exchange.sealed = false;
		termDOMSlots.covered = false;
	}

	// The region starts at the anchor row, found asynchronously. A
	// frame painted before it is known anchors a row above every later one.
	// Await only when pending, because the scroll clamp below is synchronous
	// by contract.
	const detectionPending = termDOMSlots.exchange.cursorDetectionPending;
	if (detectionPending) {
		await detectionPending;
	}

	// The screen switch is written at the start of a frame so no frame
	// straddles it. A listener run below can change it again, which the next
	// frame shows. Entry is switch, hide, clear.
	const fullscreen = isFullscreen(termDOM);
	if (fullscreen !== termDOMSlots.onAlternateScreen) {
		termDOMSlots.onAlternateScreen = fullscreen;
		forgetGraphics(termDOM);
		setDisplayType(termDOMSlots.exchange, "altScreen", fullscreen);
		if (fullscreen) {
			setDisplayType(termDOMSlots.exchange, "cursorHidden", true);
			void clearScreen(termDOMSlots.exchange);
		}
		// Drop the diff model, or this frame patches one screen against the
		// other's content.
		termDOMSlots.framebuffer.repaintAll();
		syncMouseReporting(termDOM);
		syncHoverReporting(termDOM);
	}

	// First, so a hover listener's mutations join the records taken below.
	deliverPendingMouse(termDOMSlots.input);

	applyMutations(termDOM.document);
	runFocusFixup(termDOM.document);

	// The checks run under test only, and the build strips them.
	if (import.meta.litest) {
		checkFormControls(termDOM.document);
		checkStylesFromScratch(termDOMSlots.cascade);
	}
	termDOMSlots.layout.performLayout();
	// An open picker is anchored to its select as this layout placed it.
	if (anchorOpenPickers(termDOM.document)) {
		applyMutations(termDOM.document);
		termDOMSlots.layout.performLayout();
	}
	if (import.meta.litest) {
		checkLayoutFromScratch(termDOMSlots.layout);
	}
	clampScrollOffsets(termDOM.document);

	revealPendingCaret(termDOM.document);
	revealPendingEditingCaret(termDOM.document);

	// Nothing this frame could paint differs from the screen, so skip the
	// paint.
	const journalled = takeRowShift(termDOM.document) as {
		element: Element;
		delta: number;
	} | null;
	const journal = termDOMSlots.framebuffer.journal;
	if (
		!journal.dirty &&
		!termDOMSlots.layout.moved &&
		journal.frameScrollRows === 0 &&
		journalled === null &&
		!journal.needsRepaint
	) {
		// Observers still run, so a fresh observe() gets its initial entry.
		afterRender(termDOM);
		return;
	}

	revealTextControlCaret(termDOM.document);

	// Fullscreen owns the alternate screen from row zero. The document's
	// scroll position survives underneath.
	const pageHeight = termDOMSlots.layout.documentPaintHeight();
	const contentHeight = fullscreen ? termDOMSlots.framebuffer.rows : pageHeight;
	const regionHeight = Math.min(contentHeight, termDOMSlots.framebuffer.rows);

	const top = fullscreen ? 0 : reserveRows(termDOMSlots.exchange, regionHeight);

	if (isPageScrollable(termDOM.document)) {
		// It adds to the journal's delta, which is what the screen is shifted by.
		clampDocumentScroll(termDOMSlots, regionHeight);
	}

	// The document scroll has nothing to move in fullscreen. A scroll box
	// inside it still does, under DECSTBM margins.
	const boxShift = resolveRowShift(
		termDOMSlots.painter,
		regionHeight,
		journalled,
	);
	const shift =
		boxShift ??
		(fullscreen || termDOMSlots.framebuffer.journal.frameScrollRows === 0
			? null
			: resolveDocumentScrollBand(
				termDOMSlots.painter,
				regionHeight,
				termDOMSlots.framebuffer.journal.frameScrollRows,
			));
	// Read after the clamp, which adds to the journal.
	const clamped = termDOMSlots.framebuffer.journal;
	const bands = takeDamageBands(
		termDOMSlots.layout,
		-termDOMSlots.framebuffer.scrollRow,
		(element, key) => paintsAsBefore(termDOMSlots.painter, element, key),
		// Layout noted a scrolled box's rows before the box scrolled.
		journalled !== null
			? 1 + Math.abs(journalled.delta)
			: clamped.frameScrollRows === 0 ? 0 : 1,
		getRowsAfterScroll(termDOM, journalled, boxShift, shift, regionHeight),
		clamped.frameScrollRows,
	);
	// Drawn in the flow under what came before it, the page fills to the
	// screen's bottom row and no further: a full screen of rows from its
	// top would scroll the terminal under the rows it was given. A page
	// with no rows fills none.
	const {rows} = termDOMSlots.framebuffer;
	const filledBefore = termDOMSlots.painter.canvasRows;
	const canvasRows = termDOMSlots.painter.canvasRows = fullscreen
		? null
		: contentHeight === 0
		? 0
		: Math.max(contentHeight, termDOMSlots.framebuffer.scrollRow + rows - top);
	const refilled =
		Math.min(filledBefore ?? rows, rows) !== Math.min(canvasRows ?? rows, rows);
	const context = termDOMSlots.framebuffer.beginFrame({
		offset: -termDOMSlots.framebuffer.scrollRow,
		cursorRow: top,
		regionRows: top + regionHeight,
		delta: shift ? shift.delta : fullscreen ? 0 : clamped.frameScrollRows,
		shift: shift ?? undefined,
		bands: refilled ? undefined : bands,
	});
	paint(termDOMSlots.painter, context);
	if (import.meta.litest && context.partial) {
		checkPartialFrame(
			termDOMSlots.painter,
			context,
			termDOMSlots.framebuffer.prevFrame?.caret ?? null,
		);
	}
	const ansi = termDOMSlots.framebuffer.endFrame();
	framePainted(termDOMSlots.layout);
	// The images the frame's cells name go first, so the terminal has
	// them when it draws the cells.
	// Compressing new ones can wait. A session that ended, was suspended
	// or sealed its document in the wait has let go of the screen, and a
	// resize in it moved the rows the frame was drawn for, so the frame
	// is dropped and the next one starts whole.
	const graphics = termDOMSlots.framebuffer.graphics;
	if (graphics !== null) {
		if (hasKittyUploads(graphics)) {
			const {rows, cols} = termDOMSlots.framebuffer;
			await compressKittyUploads(graphics);
			if (
				!isAttached(termDOM) ||
				termDOMSlots.suspended ||
				termDOMSlots.exchange.sealed ||
				termDOMSlots.exchange.resizing ||
				termDOMSlots.framebuffer.rows !== rows ||
				termDOMSlots.framebuffer.cols !== cols
			) {
				termDOMSlots.framebuffer.repaintAll();
				return;
			}
		}
		const images = takeKittyOutput(
			graphics,
			termDOMSlots.framebuffer.prev,
			!termDOMSlots.onAlternateScreen,
		);
		if (images) {
			void termDOMSlots.exchange.write(images);
		}
	}

	// The cursor stays hidden while a frame paints and between frames. It
	// is parked for resize bookkeeping, and a cursor blinking there is not
	// UI. A focused text control shows it on its caret, where IME composition
	// anchors.
	if (ansi) {
		if (!fullscreen) {
			termDOMSlots.flowPainted = true;
			setPageBelowCursor(
				termDOMSlots.exchange,
				regionHeight === 0
					? null
					: Math.max(0, regionHeight - 1 - termDOMSlots.framebuffer.park.row),
			);
		}
		setDisplayType(termDOMSlots.exchange, "cursorHidden", true);
		await termDOMSlots.exchange.write(ansi);
	}
	setDisplayType(
		termDOMSlots.exchange,
		"cursorHidden",
		!termDOMSlots.framebuffer.caretVisible,
	);
	// A hidden cursor keeps the style it had, which the next caret sets
	// again if it asks for another.
	if (termDOMSlots.framebuffer.caretVisible) {
		setCursorStyle(
			termDOMSlots.exchange,
			termDOMSlots.framebuffer.lastCaretShape,
			termDOMSlots.framebuffer.lastCaretColor,
		);
	}
	afterRender(termDOM);
}

// Frees the images the terminal holds, before the screen they are on
// goes or is handed back.
function forgetGraphics(termDOM: TermDOM): void {
	const slots = _(termDOM);
	const graphics = slots.framebuffer.graphics;
	if (graphics !== null && slots.transport.interactive) {
		const deletes = forgetKittyImages(graphics);
		if (deletes) {
			void slots.exchange.write(deletes);
		}
	}
}

// The images and the canvas left to "auto" send their pixels in the
// kitty graphics protocol, through tmux when `passthrough`, from a frame
// drawn now.
function startKittyGraphics(termDOM: TermDOM, passthrough: boolean): void {
	const slots = _(termDOM);
	enableKittyGraphics(termDOM, "auto");
	slots.framebuffer.graphics!.passthrough = passthrough;
	slots.framebuffer.invalidate();
	void render(termDOM);
}

// The images and the canvas whose option is `protocol` send their pixels
// in the kitty graphics protocol from the next frame.
function enableKittyGraphics(
	termDOM: TermDOM,
	protocol: "auto" | "kitty",
): void {
	const slots = _(termDOM);
	const {images, canvas} = slots.graphicsProtocols;
	if (images !== protocol && canvas !== protocol) {
		return;
	}
	const framebuffer = slots.framebuffer;
	const graphics =
		framebuffer.graphics ??= new KittyImages(() => framebuffer.cellPixels);
	graphics.images ||= images === protocol;
	graphics.canvas ||= canvas === protocol;
}

function renderStaticHTML(
	termDOM: TermDOM,
	html: string,
	lineEnding: "\n" | "\r\n",
): string {
	const termDOMSlots = _(termDOM);
	const cols = termDOMSlots.transport.cols;
	const cell = getCellSize(termDOM.document);
	const ratio = getDevicePixelRatio(termDOM.document);
	const colorDepth = termDOMSlots.framebuffer.colorDepth;
	const graphics = getGraphicsSettings(termDOM.document)!;
	const colorScheme = termDOMSlots.exchange.colorScheme;
	if (
		termDOMSlots.staticSibling &&
		(_(termDOMSlots.staticSibling).framebuffer.cols !== cols ||
			_(termDOMSlots.staticSibling).framebuffer.colorDepth !== colorDepth ||
			_(termDOMSlots.staticSibling).exchange.colorScheme !== colorScheme ||
			getGraphicsSettings(termDOMSlots.staticSibling.document)!.images !==
				graphics.images ||
			getGraphicsSettings(termDOMSlots.staticSibling.document)!.canvas !==
				graphics.canvas ||
			!isSameCell(getCellSize(termDOMSlots.staticSibling.document), cell) ||
			getDevicePixelRatio(termDOMSlots.staticSibling.document) !== ratio)
	) {
		void termDOMSlots.staticSibling.dispose();
		termDOMSlots.staticSibling = null;
	}
	termDOMSlots.staticSibling ??= new TermDOM({
		...termDOMSlots.staticOptions,
		colorScheme,
		cellSize: cell === UNIT_CELL ? "unit" : cell,
		devicePixelRatio: ratio,
		images: graphics.images === "none" ? "none" : "cells",
		canvas: graphics.canvas === "none" ? "none" : "cells",
		colorDepth,
		transport: {
			cols,
			rows: DEFAULT_ROWS,
			readable: new ReadableStream<string>({}, {highWaterMark: 0}),
			writable: new WritableStream<string>({}),
			resizes: new ReadableStream<TerminalSize>({}, {highWaterMark: 0}),
			closed: new Promise<TerminalCloseInfo>(() => {}),
			ready: Promise.resolve(),
			interactive: false,
			sharesScreen: false,
			close() {},
		},
	});

	const renderer = termDOMSlots.staticSibling;
	_(renderer).fetchTarget = termDOM;
	renderer.document.body.innerHTML = html;
	return renderStatic(renderer, lineEnding);
}

function disposedError(): DOMException {
	return new DOMException("The TermDOM has been disposed", "InvalidStateError");
}

// Names that stay the runtime's wherever it has them: its storage.
// Node's given --localstorage-file persists where the window's does not.
const RUNTIME_KEPT = new Set(["localStorage", "sessionStorage"]);

// Node defines localStorage even without --localstorage-file, as
// undefined, and warns when it is read, so it is read with the warning
// held back, and a runtime whose storage is undefined gets the window's.
function hasRuntimeGlobal(name: string): boolean {
	if (!(name in globalThis)) {
		return false;
	}
	const emitWarning = process.emitWarning;
	process.emitWarning = () => {};
	try {
		return (globalThis as Record<string, unknown>)[name] != null;
	} catch (_err) {
		return false;
	} finally {
		process.emitWarning = emitWarning;
	}
}

// Shared by every copy of this module a process loads, so two copies
// cannot each install a TermDOM's globals.
const kGlobalsInstalled = Symbol.for("@b9g/termdom.globalsInstalled");

/**
 * Defines the window's names on globalThis, for code that reaches for
 * `document`, `window`, `Element` or `requestAnimationFrame` as globals
 * the way browser code does: frameworks, editors, DOM libraries. The
 * process then reads as the window does, so a name the runtime defines
 * too, such as `setTimeout` or `navigator`, is the window's until
 * uninstalled. The runtime's storage stays its own.
 * While installed, a promise rejected with no handler fires
 * unhandledrejection on the window and is reported, where the runtime
 * would end the process. Methods are bound to the window and other
 * properties read through to it, so `scrollY` stays current. Returns a
 * function that puts back what was there.
 */
export function installGlobals(termDOM: TermDOM): () => void {
	const global = globalThis as Record<string | symbol, unknown>;
	if (global[kGlobalsInstalled]) {
		throw new Error("TermDOM's globals are already installed.");
	}
	findRuntimeGlobals();
	const window = termDOM.window as unknown as Record<string, unknown>;
	const termDOMSlots = _(termDOM);
	const processTimers = getProcessTimers(termDOMSlots.window);
	// Each name's own descriptor on globalThis before, or undefined where
	// it had none, beside the descriptor put in its place.
	const installed = new Map<
		string,
		{ours: PropertyDescriptor; before: PropertyDescriptor | undefined}
	>();
	for (
		let object: object | null = window;
		object && object !== Object.prototype;
		object = Object.getPrototypeOf(object)
	) {
		for (const name of Object.getOwnPropertyNames(object)) {
			if (
				name === "constructor" ||
				name === "globalThis" ||
				installed.has(name) ||
				(RUNTIME_KEPT.has(name) && hasRuntimeGlobal(name))
			) {
				continue;
			}
			const value =
				processTimers[name] ??
				Object.getOwnPropertyDescriptor(object, name)!.value;
			let descriptor: PropertyDescriptor;
			if (typeof value === "function") {
				descriptor = {
					value: /^[a-z]/.test(name) && !isWindowFetch(value)
						? value.bind(window)
						: value,
					configurable: true,
					writable: true,
				};
			} else {
				// What a terminal does not have, such as indexedDB, reads as
				// undefined. Not installed, `typeof indexedDB` finds it missing,
				// as feature detection expects, or finds the runtime's own.
				let current: unknown;
				try {
					current = window[name];
				} catch (_err) {
					continue;
				}
				if (current === undefined && name !== "event") {
					continue;
				}
				// The window's own object is the runtime's already. A value
				// that merely compares equal, such as a handler that is null on
				// both, is not, and reads through to the window.
				if (
					current === global[name] &&
					((typeof current === "object" && current !== null) ||
						typeof current === "function")
				) {
					continue;
				}
				descriptor = {
					get: () => window[name],
					set: (next) => {
						window[name] = next;
					},
					configurable: true,
				};
			}
			const before = Object.getOwnPropertyDescriptor(globalThis, name);
			try {
				Object.defineProperty(globalThis, name, descriptor);
			} catch (_err) {
				// A runtime's global it does not let be redefined stays its own.
				continue;
			}
			installed.set(name, {ours: descriptor, before});
		}
	}
	// The process is the page's now, so a promise it rejects with no
	// handler is reported as a browser reports one, with unhandledrejection
	// on the window, and the program goes on, where a runtime would end it.
	const reasons = new WeakMap<object, unknown>();
	const onHandled = (promise: Promise<unknown>) => {
		dispatchAsUserAgent(
			termDOM.window,
			createEventIn(termDOM.document, () =>
				new PromiseRejectionEvent("rejectionhandled", {
					promise,
					reason: reasons.get(promise),
				}),
			),
		);
	};
	const onRejection = (reason: unknown, promise: Promise<unknown>) => {
		reasons.set(promise, reason);
		const event = createEventIn(termDOM.document, () =>
			new PromiseRejectionEvent("unhandledrejection", {
				promise,
				reason,
				cancelable: true,
			}),
		);
		dispatchAsUserAgent(termDOM.window, event);
		if (event.defaultPrevented) {
			return;
		}
		termDOMSlots.errored = true;
		reportUncaught(termDOM, reason);
	};
	process.on("unhandledRejection", onRejection);
	process.on("rejectionHandled", onHandled);
	global[kGlobalsInstalled] = true;
	let uninstalled = false;
	return () => {
		if (uninstalled) {
			return;
		}
		uninstalled = true;
		process.removeListener("unhandledRejection", onRejection);
		process.removeListener("rejectionHandled", onHandled);
		// A name something else has since redefined is that code's now.
		for (const [name, {ours, before}] of installed) {
			const current = Object.getOwnPropertyDescriptor(globalThis, name);
			if (
				current === undefined ||
				current.get !== ours.get ||
				current.value !== ours.value
			) {
				continue;
			}
			if (before === undefined) {
				delete global[name];
			} else {
				Object.defineProperty(globalThis, name, before);
			}
		}
		delete global[kGlobalsInstalled];
	};
}
