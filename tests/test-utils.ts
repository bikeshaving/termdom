/**
 * Test utilities: the mock process, streams and transport the suite drives
 * TermDOM through, and the helpers that read a frame back off it.
 */

import {EventEmitter} from "events";

import xtermPkg from "@xterm/headless";

import {
	type ProcessLike,
	type TermDOM,
	type TerminalTransport,
	transportFromProcess,
} from "../src/index.ts";
import {framePainted} from "../src/internal/dom.ts";
import type {ColorDepth} from "../src/internal/exchange.ts";
import {Framebuffer} from "../src/internal/framebuffer.ts";
import {takeEngineErrors} from "../src/internal/litest.ts";
import {_} from "../src/internal/slots.ts";
import {getStringWidth} from "../src/internal/text.ts";

const {Terminal} = xtermPkg;
type Terminal = InstanceType<typeof Terminal>;

/** charProperties kind: the cluster ended on a joiner and wants what follows. */
const ZWJ_PENDING = 1;

/**
 * The width tables, as the mock terminal's own measure.
 *
 * xterm-headless measures per code point out of the box, so a cluster of more
 * than one -- a ZWJ sequence, an emoji with a presentation selector -- advances
 * once per code point in it: 👨‍💻 takes four cells there and two here. A mock
 * that measured that way would put every cluster in the test suite into
 * standing disagreement with the engine, which is the one thing under test.
 * Registering this makes the mock a terminal that agrees; a test that wants
 * disagreement scripts the replies itself.
 */
export const TABLE_UNICODE_VERSION = {
	version: "table",
	wcwidth(codepoint: number): 0 | 1 | 2 {
		const width = getStringWidth(String.fromCodePoint(codepoint));
		return width <= 0 ? 0 : width >= 2 ? 2 : 1;
	},
	charProperties(codepoint: number, preceding: number): number {
		// xterm packs a codepoint's verdict as kind << 3 | width << 1 | joins,
		// and hands back the preceding codepoint's verdict so a cluster can be
		// assembled one codepoint at a time. Joining means "this codepoint
		// belongs to the cell before it, and the cluster's width is now what I
		// return".
		const precedingWidth = (preceding >> 1) & 3;
		const precedingKind = preceding >> 3;
		const width = TABLE_UNICODE_VERSION.wcwidth(codepoint);
		const join = (clusterWidth: number, kind = 0) =>
			(kind << 3) | ((clusterWidth & 3) << 1) | 1;

		if (preceding !== 0) {
			// A zero-width joiner keeps the cluster open and says so, so the
			// codepoint after it -- wide in its own right -- knows to join too.
			if (codepoint === 0x200d) {
				return join(precedingWidth, ZWJ_PENDING);
			}
			if (precedingKind === ZWJ_PENDING) {
				return join(Math.max(precedingWidth, width));
			}
			// The presentation selectors decide between the text form and the
			// emoji form, and the emoji form is the wide one.
			if (codepoint === 0xfe0f) {
				return join(2);
			}
			if (codepoint === 0xfe0e) {
				return join(1);
			}
			// Skin tone: part of the emoji before it, not a glyph of its own.
			if (codepoint >= 0x1f3fb && codepoint <= 0x1f3ff) {
				return join(precedingWidth);
			}
			// Combining marks and the rest of the zero-width kind.
			if (width === 0 && precedingWidth !== 0) {
				return join(precedingWidth);
			}
		}

		return (width & 3) << 1;
	},
};

const kStdin = Symbol("stdin");
const RGB_CAPABILITY_QUERY = "\x1bP+q524742\x1b\\";
const RGB_CAPABILITY_REPLY = "\x1bP1+r524742\x1b\\";
const kColorDepth = Symbol("colorDepth");

type Stdout = ProcessLike["stdout"];
type Stdin = NonNullable<ProcessLike["stdin"]>;

/**
 * Mock WriteStream for testing that implements the stdout ProcessLike takes
 */
// An OSC no terminal defines, which the mock appends to each write to
// know where TermDOM's writes end.
const WRITE_END = 7777;

interface MockWriteStream {
	[kStdin]: MockReadStream;
	[kColorDepth]: () => ColorDepth;
}

class MockWriteStream extends EventEmitter implements Stdout {
	columns: number;
	rows: number;
	isTTY: boolean;
	terminal: Terminal;

	constructor(
		terminal: Terminal,
		stdin: MockReadStream,
		cols = 80,
		rows = 24,
		colorDepth: () => ColorDepth = () => "rgb",
	) {
		super();
		this[kColorDepth] = colorDepth;
		this.isTTY = true;
		this.terminal = terminal;
		this[kStdin] = stdin;
		this.columns = cols;
		this.rows = rows;

		// Set up xterm to respond to cursor position queries
		// xterm.js automatically handles cursor position queries and responds via onData
		this.terminal.onData((data) => {
			// Forward any responses from xterm (like cursor position) to stdin
			this[kStdin].simulateResponse(data);
		});
		// A frame saves the cursor at the page's top row, then draws the rows
		// it was given. Scrolling the terminal from there means it drew past
		// them, and every frame after lands lower than the page: what a
		// background filling a screen of rows under a prompt did. TermDOM's
		// own scrolls come before the save, and printed output after the
		// frame's write.
		let framing = false;
		this.terminal.parser.registerEscHandler({final: "7"}, () => {
			framing = true;
			return false;
		});
		this.terminal.parser.registerOscHandler(WRITE_END, () => {
			framing = false;
			return true;
		});
		this.terminal.onScroll(() => {
			if (framing) {
				framing = false;
				queueMicrotask(() => {
					throw new Error(
						"A frame scrolled the terminal under the rows it was given",
					);
				});
			}
		});
	}

	write(
		chunk: any,
		encoding?: BufferEncoding | ((error?: Error) => void),
		callback?: (error?: Error) => void,
	): boolean {
		// Handle overloaded signatures
		if (typeof encoding === "function") {
			callback = encoding;
			encoding = "utf8";
		}

		const data = typeof chunk === "string"
			? chunk
			: chunk.toString(encoding || "utf8");

		// xterm-headless keeps no terminfo, so the mock answers the question
		// TermDOM asks a terminal about 24-bit color, as one that has it does.
		if (data.includes(RGB_CAPABILITY_QUERY) && this[kColorDepth]() === "rgb") {
			this[kStdin].simulateResponse(RGB_CAPABILITY_REPLY);
		}

		// Feed data to xterm terminal - it will handle cursor queries automatically
		this.terminal.write(`${data}\x1b]${WRITE_END};\x07`, callback);

		return true;
	}
}

class MockReadStream extends EventEmitter implements Stdin {
	isTTY: boolean;
	constructor(...args: ConstructorParameters<typeof EventEmitter>) {
		super(...args);
		this.isTTY = true;
	}

	setRawMode(_mode: boolean): this {
		return this;
	}

	resume(): this {
		return this;
	}

	pause(): this {
		return this;
	}

	setEncoding(_encoding: string): this {
		return this;
	}

	simulateResponse(data: string): void {
		this.emit("data", Buffer.from(data));
	}
}

const kTransport = Symbol("transport");

export interface MockProcess {
	[kTransport]: TerminalTransport | null;
}

export class MockProcess extends EventEmitter implements ProcessLike {
	stdout: MockWriteStream;
	stdin: MockReadStream;

	/** Absent by default, as a terminal shares one screen for both. */
	stderr?: {isTTY?: boolean; write(chunk: string): unknown};
	exitCode?: number;
	colorDepth: ColorDepth;
	terminal: Terminal;

	constructor(
		options: {cols?: number; rows?: number; colorDepth?: ColorDepth} = {},
	) {
		super();
		this[kTransport] = null;

		const cols = options.cols || 80;
		const rows = options.rows || 24;

		this.colorDepth = options.colorDepth ?? "rgb";

		// Create headless xterm instance with standard color theme
		this.terminal = new Terminal({
			cols,
			rows,
			// eslint-disable-next-line acrocase/acrocase -- xterm's own option name
			allowProposedApi: true,
			theme: {
				// Standard ANSI colors that match typical terminal expectations
				black: "#000000",
				red: "#ff0000",
				green: "#00ff00",
				yellow: "#ffff00",
				blue: "#0000ff",
				magenta: "#ff00ff",
				cyan: "#00ffff",
				white: "#ffffff",
				brightBlack: "#808080",
				brightRed: "#ff8080",
				brightGreen: "#80ff80",
				brightYellow: "#ffff80",
				brightBlue: "#8080ff",
				brightMagenta: "#ff80ff",
				brightCyan: "#80ffff",
				brightWhite: "#ffffff",
				foreground: "#ffffff",
				background: "#000000",
			},
		});

		this.terminal.unicode.register(TABLE_UNICODE_VERSION);
		this.terminal.unicode.activeVersion = TABLE_UNICODE_VERSION.version;

		// For headless mode, we need to manually initialize the terminal buffer
		// The terminal should be ready to receive data without needing DOM

		this.stdin = new MockReadStream();
		this.stdout = new MockWriteStream(
			this.terminal,
			this.stdin,
			cols,
			rows,
			() => this.colorDepth,
		);
	}

	/** This mock as a TerminalTransport, the shape TermDOM takes. */
	get transport(): TerminalTransport {
		return (this[kTransport] ??= transportFromProcess(this));
	}

	/**
	 * A transport that declares prior screen content (sharesScreen), for tests
	 * exercising command-start anchoring: xterm-headless answers the DSR query.
	 * Fresh per access -- a transport's streams are one-shot, and anchor tests
	 * attach several instances to the same mock terminal in sequence.
	 */
	get sharedTransport(): TerminalTransport {
		return transportFromProcess(this, {sharesScreen: true});
	}

	/**
	 * Mock process.exit - just throws to simulate exit
	 */
	exit(code?: number): never {
		throw new Error(`Mock process.exit(${code || 0})`);
	}

	/**
	 * Get the terminal screen contents as they would appear to a user
	 */
	getScreenContents(): string {
		const content = this.getStaticANSI();
		// Ensure trailing newline for clean snapshot output
		return content.endsWith("\n") ? content : content + "\n";
	}

	/**
	 * Get the visible text content (ANSI codes stripped)
	 */
	getVisibleText(): string {
		return this.getPlainText();
	}

	/**
	 * Resize the terminal in place
	 */
	resize(cols: number, rows: number): void {
		this.terminal.resize(cols, rows);
		this.stdout.columns = cols;
		this.stdout.rows = rows;
	}

	/**
	 * Get plain text without any ANSI codes
	 */
	getPlainText(): string {
		const buffer = this.terminal.buffer.active;
		const lines: string[] = [];

		// buffer.getLine(y) is an absolute index into the whole scrollback
		// buffer (0 = the first line ever written), not "row 0 of what's
		// currently on screen" -- viewportY is the offset that gets you there.
		// It only diverges from 0 once the terminal has real scrollback.
		for (let row = 0; row < this.terminal.rows; row++) {
			const line = buffer.getLine(buffer.viewportY + row);
			if (line) {
				const lineText = line.translateToString(true); // true = trim right
				lines.push(lineText);
			} else {
				lines.push("");
			}
		}

		// Remove trailing empty lines like bufferToVisibleText does
		while (lines.length > 0 && lines[lines.length - 1] === "") {
			lines.pop();
		}

		const result = lines.join("\n");
		// Ensure trailing newline for clean terminal output
		return result && !result.endsWith("\n") ? result + "\n" : result;
	}

	/**
	 * The emulator's screen, re-rendered through the public pen: every cell
	 * the buffer holds becomes a drawText, and the frame's own emitter
	 * spells the colors -- so comparisons read TermDOM's SGR dialect.
	 */
	getStaticANSI(): string {
		const buffer = this.terminal.buffer.active;
		const framebuffer = new Framebuffer(
			this.terminal.rows,
			this.terminal.cols,
			this.colorDepth,
		);
		const context = framebuffer.beginFrame({offset: 0, cursorRow: 0});

		for (let row = 0; row < this.terminal.rows; row++) {
			const line = buffer.getLine(buffer.viewportY + row);
			if (!line) {
				continue;
			}

			let outputCol = 0;
			for (
				let xtermCol = 0;
				xtermCol < this.terminal.cols && outputCol < this.terminal.cols;
				xtermCol++
			) {
				const cell = line.getCell(xtermCol);
				if (!cell) {
					continue;
				}
				// A width-0 cell continues the wide glyph to its left.
				if (cell.getWidth() === 0) {
					continue;
				}

				const chars = cell.getChars() || " ";
				// XTerm reports theme colors for default cells; only explicit
				// color modes carry over, so defaults stay the terminal's own.
				const hasExplicitFg = cell.getFgColorMode() !== 0;
				const hasExplicitBg = cell.getBgColorMode() !== 0;
				context.drawText(chars, outputCol, row, {
					fg: hasExplicitFg ? cell.getFgColor() : undefined,
					bg: hasExplicitBg ? cell.getBgColor() : undefined,
					bold: !!cell.isBold(),
					italic: !!cell.isItalic(),
					underline: !!cell.isUnderline(),
					inverse: !!cell.isInverse(),
					dim: !!cell.isDim(),
					blink: !!cell.isBlink(),
				});
				outputCol += getStringWidth(chars) === 2 ? 2 : 1;
			}
		}

		// The frame emitter withholds the final row's line ending (the screen
		// has nothing below it); the oracle's callers split on lines.
		return stripControlCodes(framebuffer.endFrame() + "\r\n");
	}
}

/**
 * Poll until a condition holds, or give up after five seconds and let the
 * assertion that follows report what was actually there. For waits on
 * something that must happen: a sleep long enough to be reliable on a loaded
 * machine is a sleep every run pays for.
 */
export async function until(condition: () => boolean): Promise<void> {
	const deadline = Date.now() + 5000;
	while (!condition() && Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 10));
	}
}

/**
 * Await the next painted frame. Rendering is automatic (the MutationObserver
 * drives it), so a test mutates the DOM and then awaits a frame -- what a
 * page does with requestAnimationFrame, and the reason TermDOM has no public
 * render(). The callback runs before the frame is painted, as in a browser,
 * so the harness then waits for the frame to be written.
 */
export async function nextFrame(
	dom: {
		window: {requestAnimationFrame(cb: () => void): number};
		document: globalThis.Document;
		attach?(): void;
	},
): Promise<void> {
	// attach() is the only door to the terminal; a test awaiting a frame is
	// asking for one, so the harness makes the explicit call (idempotent).
	// The attach.test.ts contract tests exercise the unattached state by not
	// coming through here.
	dom.attach?.();
	await new Promise<void>((resolve) =>
		dom.window.requestAnimationFrame(() => resolve()),
	);
	await framePainted(dom.document);
	throwEngineErrors();
}

/**
 * Throws the first error the engine noted since the last call. A test
 * that breaks the engine on purpose takes the errors itself first.
 */
export function throwEngineErrors(): void {
	const errors = takeEngineErrors();
	if (errors.length > 0) {
		throw errors[0];
	}
}

// An engine error in a frame no test awaited disposes the document and
// throws to nobody, so the test it came in is failed here.
// Scripts outside a test run import this file too.
if (import.meta.litest) {
	const {afterEach} = await import("@b9g/libuild/test");
	afterEach(throwEngineErrors);
}

/**
 * Answers whether a frame painted only some rows since the last call, and
 * clears the record. A partial frame keeps the rows it left on the
 * framebuffer, and a frame painted whole leaves them as they were.
 */
export function takePartialFrame(dom: TermDOM): boolean {
	const framebuffer = _(dom).framebuffer;
	const partial = framebuffer.unchangedRows !== null;
	framebuffer.unchangedRows = null;
	return partial;
}

/**
 * Override a MockProcess's stdout.write to record every raw chunk written to
 * it, and return a getter for everything recorded so far, joined.
 *
 * By default the write still reaches the underlying terminal (forward: true);
 * pass forward: false for a stdout that has nothing real behind it to reach
 * (a piped, non-TTY mock). onChunk, if given, sees each chunk as it arrives --
 * for a caller that wants to react to output live rather than poll the
 * getter.
 */
export function captureRawOutput(
	t: MockProcess,
	options: {forward?: boolean; onChunk?: (chunk: string) => void} = {},
): () => string {
	const {forward = true, onChunk} = options;
	let raw = "";
	const orig = t.stdout.write.bind(t.stdout);
	(t.stdout as unknown as {write: unknown}).write = (
		chunk: unknown,
		enc?: unknown,
		cb?: unknown,
	) => {
		const data = String(chunk);
		raw += data;
		onChunk?.(data);
		if (forward) {
			return (orig as (...a: unknown[]) => unknown)(chunk, enc, cb);
		}
		const callback = typeof enc === "function" ? enc : cb;
		if (typeof callback === "function") {
			(callback as () => void)();
		}
		return true;
	};
	return () => raw;
}

export function stripControlCodes(ansi: string): string {
	return ansi
		.replace(/\x1b\[\?2026[hl]/g, "") // Remove sync start/end
		.replace(/\x1b\[\?25[hl]/g, "") // Remove cursor hide/show
		.replace(/\x1b\[H/g, "") // Remove home cursor
		.replace(/\x1b\[(\d+)C/g, (_, count) => " ".repeat(parseInt(count))) // Replace cursor forward with spaces
		.replace(/\x1b\[K/g, "") // Remove clear line sequences
		.replace(/\x1b\[[0-9;]*H/g, "") // Remove cursor positioning
		.replace(/\x1b\[\d*[AB]/g, "") // Remove cursor up/down movement
		.replace(/\x1b[78]/g, "") // Remove DECSC/DECRC (save/restore cursor)
		.replace(/\r(?!\n)/g, ""); // Remove standalone carriage returns
}

/**
 * Paint one frame and take its ANSI: what a test means by "render this".
 *
 * The module itself has no such call -- painting is the caller's, and a test
 * is a caller with one painter and one frame.
 */
export function renderFrame(
	renderer: Framebuffer,
	options: Partial<Parameters<Framebuffer["beginFrame"]>[0]>,
	draw: (ctx: any) => void,
): string {
	const context = renderer.beginFrame({offset: 0, cursorRow: 0, ...options});
	draw(context);
	return renderer.endFrame();
}

/** The same, for a frame that stands alone. */
export function renderStatic(
	renderer: {
		renderStatic(
			rows: number,
			lineEnding: "\n" | "\r\n",
			paint: (ctx: any) => void,
		): string;
	},
	options: {rows: number; lineEnding?: "\n" | "\r\n"},
	draw: (ctx: any) => void,
): string {
	return renderer.renderStatic(options.rows, options.lineEnding ?? "\n", draw);
}

/**
 * A mock whose replies to the startup questions are this test's, not the
 * headless emulator's: each pattern that matches an outgoing write is
 * stripped from it and its answer is fed back on stdin.
 *
 * The stripping matters: xterm-headless answers XTWINOPS itself, with the
 * pixel size of a terminal that has no window.
 */
export function scriptReplies(
	terminal: MockProcess,
	answers: Array<{ask: string; reply: string | null}>,
): void {
	const stdout =
		terminal.stdout as unknown as {write: (...args: unknown[]) => boolean};
	const stdin =
		terminal.stdin as unknown as {simulateResponse: (data: string) => void};
	const original = stdout.write.bind(stdout);
	stdout.write = (...args: unknown[]) => {
		let data = String(args[0]);
		let matched = false;
		for (const {ask, reply} of answers) {
			if (!data.includes(ask)) {
				continue;
			}
			matched = true;
			data = data.replace(ask, "");
			if (reply !== null) {
				setTimeout(() => stdin.simulateResponse(reply), 0);
			}
		}
		if (!matched) {
			return original(...args);
		}
		if (data) {
			return original(data, ...args.slice(1));
		}
		// A swallowed write still has to complete: the transport's sink
		// resolves on the callback, and everything queued behind it waits.
		const callback = args.find((arg) => typeof arg === "function");
		if (callback) {
			(callback as () => void)();
		}
		return true;
	};
}

// Forcing a collection takes Bun's gc, or V8's switched on for this
// process. A runtime offering neither skips the test rather than pass it.
export async function findCollector(): Promise<(() => void) | null> {
	const bun = (globalThis as {Bun?: {gc(force: boolean): void}}).Bun;
	if (bun !== undefined) {
		return () => bun.gc(true);
	}
	try {
		const v8 = await import("node:v8");
		const vm = await import("node:vm");
		v8.setFlagsFromString("--expose-gc");
		const gc = vm.runInNewContext("gc");
		return typeof gc === "function" ? gc : null;
	} catch (error) {
		// A runtime without node:v8 or node:vm forces no collection.
		void error;
		return null;
	}
}

/**
 * How many of a test's mounts are still held, once `turn` has run enough
 * times for the rest to go. Bun's collector scans the stack conservatively
 * and keeps the node:vm context it made last, so one or two values can stay
 * with nothing of the page's holding them. A leak holds every mount, so a
 * test mounts several and allows those two.
 */
export const COLLECTED_MOUNTS = 6;
export const COLLECTED_SURVIVORS = 2;

export async function countHeld(
	mounts: Array<Array<WeakRef<object>>>,
	turn: () => Promise<void>,
): Promise<number> {
	const held = () =>
		mounts.filter((refs) => refs.some((ref) => ref.deref() !== undefined))
			.length;
	for (let i = 0; i < 10 && held() > COLLECTED_SURVIVORS; i++) {
		await turn();
	}
	return held();
}

/**
 * Waits until what was written to the terminal's input has been
 * dispatched. Each key, click and paste is a task of its own, as in a
 * browser, so a chunk of several takes as many tasks.
 */
export async function inputDispatched(): Promise<void> {
	for (let i = 0; i < 256; i++) {
		await new Promise((resolve) => setImmediate(resolve));
	}
}
