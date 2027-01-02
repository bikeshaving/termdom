import {decodeBase64, toBase64} from "./base64.ts";
import type {Cascade} from "./cssom.ts";
import {
	applyMutations,
	focusTakesInterrupt,
	requestRender,
	syncMediaQueries,
	type Window,
} from "./dom.ts";
import {constructInternal} from "./dom/conversions.ts";
import {
	createEventIn,
	dispatchAsUserAgent,
	Event,
	EventTarget,
} from "./dom/events.ts";
import type {Framebuffer} from "./framebuffer.ts";
import {dispatchInput, type Input} from "./input.ts";
import {wrapForTmux} from "./kitty.ts";
import {
	adoptTerminalReordering,
	invalidateTextMeasurement,
	type Layout,
} from "./layout.ts";
import {CSI_KEYS, getChordKey, PASTE_END, SS3_KEYS, TILDE_KEYS} from "./pty.ts";
import {cleanTitle} from "./text.ts";
import {
	clearInterval,
	clearTimeout,
	dateNow,
	performanceNow,
	queueMicrotask,
	queueTask,
	setInterval,
	setTimeout,
} from "./timers.ts";
import {OSC_LIMIT, Parser, type ParserHandlers} from "./vt.ts";

export type ColorDepth = "ansi" | "rgb" | "256";

export interface TerminalSize {
	cols: number;
	rows: number;
}

export interface TerminalCloseInfo {

	/** The process wrapper passes it to process.exit. SSH sends exit-status. */
	status?: number;
}

/**
 * A terminal as duplex streams plus lifecycle. Anything Node-specific
 * (raw mode, signals, env) belongs in a wrapper, not here.
 */
export interface TerminalTransport {

	/** Live. After `resizes` emits, these return the new size. */
	readonly cols: number;
	readonly rows: number;

	/**
	 * Chunks are strings, so code points never split. Escape sequences may
	 * split, and the exchange reassembles them.
	 */
	readonly readable: ReadableStream<string>;
	readonly writable: WritableStream<string>;
	readonly resizes: ReadableStream<TerminalSize>;

	/**
	 * The screen holds content above the app (a shell prompt), so rendering
	 * anchors at the cursor rather than row 0.
	 */
	readonly sharesScreen: boolean;

	/** False for a pipe or a file. Rendering degrades to appended lines. */
	readonly interactive: boolean;

	/**
	 * Writes an error's text somewhere the frame does not share, such as a
	 * stderr that is not the terminal. True when it did. The engine holds
	 * what the transport cannot place until the session ends, and prints
	 * it below the document then.
	 */
	logError?(text: string): boolean;

	/**
	 * Writes to the terminal at once, ahead of anything still queued, for
	 * what has to reach it as the process ends. Absent on a transport that
	 * cannot write synchronously.
	 */
	writeSync?(text: string): void;

	/**
	 * A pty is established at construction. An SSH channel resolves when it
	 * opens.
	 */
	readonly ready: Promise<void>;

	/** Hangup, disconnect, process exit. */
	readonly closed: Promise<TerminalCloseInfo>;

	/**
	 * Stops the program as a shell's job control does, and resolves when it
	 * continues. The engine hands the terminal back before it calls this
	 * and takes it again after. Absent where nothing can suspend the
	 * program, and Ctrl+Z is then an ordinary key.
	 */
	suspend?(): Promise<void>;

	/**
	 * window.close()'s last act, after the engine has flushed and disposed. A
	 * transport that owns its medium ends it. One that does not (an embedded
	 * pane, a test) does nothing.
	 */
	close(info?: TerminalCloseInfo): void;
}

const CURSOR_QUERY = "\x1b[6n";
const CLIPBOARD_QUERY = "\x1b]52;c;?\x07";
// BDSM (mode 8). Reset means the application orders bidi text. Set
// means the terminal does.
const BIDI_EXPLICIT = "\x1b[8l";
const BIDI_IMPLICIT = "\x1b[8h";
const LINE_ERASE = "\x1b[K";
const BELOW_ERASE = "\x1b[J";
const SCREEN_CLEAR = "\x1b[2J\x1b[H";
const SCROLL_STEP = "\x1bD";

/**
 * `key` is a name ("ArrowUp") or the character itself. `char` is empty when the
 * key produces none.
 */
export interface WireKey {
	kind: "key";
	key: string;
	char: string;
	// What the key types on a US layout, where the terminal says.
	baseKey?: string;
	shiftKey: boolean;
	ctrlKey: boolean;
	altKey: boolean;
	metaKey: boolean;
}

export interface WireMouse {
	kind: "mouse";
	button: number;
	col: number;
	row: number;
	release: boolean;
	// Wheel notches reported back to back at one cell, taken as one.
	ticks: number;
}

export interface WirePaste {
	kind: "paste";
	text: string;
}

// Mode 1004's report that the terminal, or the tmux pane, gained or lost
// focus.
export interface WireFocus {
	kind: "focus";
	focused: boolean;
}

// A clipboard reply's text is null when it outgrew the parser's
// string limit for input.
type WireItem =
	WireKey |
	WireMouse |
	WirePaste |
	WireFocus |
	{kind: "cursor-report"; row: number; col: number} |
	{kind: "mode-report"; mode: string; value: number} |
	{kind: "cell-size"; width: number; height: number} |
	{kind: "clipboard"; text: string | null} |
	{kind: "sgr-report"; params: string | null} |
	{kind: "capability-report"; known: boolean} |
	{kind: "secondary-attributes"; params: string} |
	{kind: "background"; red: number; green: number; blue: number} |
	{kind: "color-scheme"; scheme: "light" | "dark"} |
	{kind: "device-attributes"} |
	{kind: "kitty-graphics"; ok: boolean} |
	{kind: "keyboard-flags"; flags: number} |
	{kind: "terminal-version"; name: string};

// Line feed is not here. It is the Ctrl+J chord. A lone ESC is the
// Escape key, since the reader peels CSI and SS3 off whole.
const KEY_BY_TOKEN: Record<string, string> = {
	"\r": "Enter",
	"\t": "Tab",
	"\x7f": "Backspace",
	"\x1b": "Escape",
};

// The keys that CSI <letter> and xterm's CSI 1 ; <mod> <letter> name by
// their final byte, and CSI <code> ~ and CSI <code> ; <mod> ~ by their
// code. CSI 1 ~ and CSI 4 ~ are Home and End from the VT220 editing
// keypad.
const KEY_BY_FINAL: Record<string, string> = {};
const KEY_BY_TILDE_CODE: Record<number, string> = {1: "Home", 4: "End"};

for (const [key, letter] of Object.entries({...CSI_KEYS, ...SS3_KEYS})) {
	KEY_BY_FINAL[letter] = key;
	KEY_BY_TOKEN[`\x1bO${letter}`] = key;
}
for (const [key, code] of Object.entries(TILDE_KEYS)) {
	KEY_BY_TILDE_CODE[code] = key;
}

// The keys CSI u names by their control code rather than a character.
const KEY_BY_CODE: Record<number, string> = {
	8: "Backspace",
	9: "Tab",
	13: "Enter",
	27: "Escape",
	127: "Backspace",
};

// The kitty protocol's keys in its private-use block: F13 to F35 from
// 57376, and the keypad from 57399. The protocol's other private-use
// codes are keys with no character, and decode as Unidentified.
for (let i = 13; i <= 35; i++) {
	KEY_BY_CODE[57363 + i] = `F${i}`;
}
[
	..."0123456789./*-+",
	"Enter",
	"=",
	",",
	"ArrowLeft",
	"ArrowRight",
	"ArrowUp",
	"ArrowDown",
	"PageUp",
	"PageDown",
	"Home",
	"End",
	"Insert",
	"Delete",
	"Clear",
].forEach((key, i) => (KEY_BY_CODE[57399 + i] = key));

// mod - 1 is a bitmask: 1 Shift, 2 Alt, 4 Ctrl, 8 Super, and in CSI u 32
// Meta. Super is the Meta key a browser reports. An empty mod is 0.
function decodeModifiers(mod: number): Omit<WireKey, "kind" | "key" | "char"> {
	const bits = Math.max(mod - 1, 0);
	return {
		shiftKey: (bits & 1) !== 0,
		altKey: (bits & 2) !== 0,
		ctrlKey: (bits & 4) !== 0,
		metaKey: (bits & 40) !== 0,
	};
}

function decodeNamedKey(key: string | undefined, mod: number): WireKey | null {
	return key === undefined
		? null
		: {kind: "key", key, char: "", ...decodeModifiers(mod)};
}

// `shifted` is the key Shift makes and `base` the key's place on a US
// layout, which the kitty protocol's flag 4 reports as subparameters.
// Without `shifted`, the key is upper-cased.
function decodeCodedKey(
	codepoint: number,
	mod: number,
	shifted = 0,
	base = 0,
): WireKey | null {
	if (codepoint > 0x10ffff || shifted > 0x10ffff || base > 0x10ffff) {
		return null;
	}
	const modifiers = decodeModifiers(mod);
	const named =
		KEY_BY_CODE[codepoint] ??
		(codepoint >= 0xe000 && codepoint <= 0xf8ff ? "Unidentified" : undefined);
	let key = named ?? String.fromCodePoint(codepoint);
	if (named === undefined && modifiers.shiftKey) {
		key = shifted > 0 ? String.fromCodePoint(shifted) : key.toUpperCase();
	}
	const printable = named === undefined || key.length === 1;
	return {
		kind: "key",
		key,
		char:
			printable &&
				!modifiers.ctrlKey &&
				!modifiers.altKey &&
				!modifiers.metaKey
				? key
				: "",
		...(named === undefined && base > 0
			? {baseKey: String.fromCodePoint(base)}
			: null),
		...modifiers,
	};
}

// The symbols a US layout types with Shift.
const US_SHIFTED_SYMBOLS = '~!@#$%^&*()_+{}|:"<>?';

function decodeKeyToken(token: string): WireKey {
	const code = token.charCodeAt(0);

	// Ctrl+<letter> is one control byte. 0x09 and 0x0d are what Tab and
	// Enter send, indistinguishable from Ctrl+I and Ctrl+M, so the named
	// key wins. NUL is Ctrl+Space, and 0x1c to 0x1f are Ctrl with the four
	// punctuation keys after Z.
	if (code >= 1 && code <= 26 && code !== 9 && code !== 13) {
		return {
			kind: "key",
			key: String.fromCharCode(code + 96),
			char: "",
			shiftKey: false,
			ctrlKey: true,
			altKey: false,
			metaKey: false,
		};
	}
	if (code === 0 || (code >= 0x1c && code <= 0x1f)) {
		return {
			kind: "key",
			key: code === 0 ? " " : String.fromCharCode(code + 64),
			char: "",
			shiftKey: false,
			ctrlKey: true,
			altKey: false,
			metaKey: false,
		};
	}

	// A character outside the basic plane is one character across two
	// units. An uppercase ASCII letter, or a character a US layout types
	// with Shift, comes with Shift, as the US-layout code it is given says.
	const astral = token.length === 2 && code >= 0xd800 && code <= 0xdbff;
	const printable =
		astral || (token.length === 1 && code >= 32 && code !== 127);
	return {
		kind: "key",
		key: KEY_BY_TOKEN[token] ?? token,
		char: printable ? token : "",
		shiftKey:
			(code >= 0x41 && code <= 0x5a) ||
			(token.length === 1 && US_SHIFTED_SYMBOLS.includes(token)),
		ctrlKey: false,
		altKey: false,
		metaKey: false,
	};
}

/**
 * What a whole CSI the terminal sent means: a key, a report, or for
 * CSI 200 ~, a paste's opening fence, as an empty paste. None takes
 * subparameters but CSI u, a key with its modifiers spelled out, sent by
 * a terminal that reports them all: CSI <code>[:...] ; <mod>[:<event>]
 * [; <text>] u (fixterms and kitty). xterm's modifyOtherKeys sends
 * CSI 27 ; <mod> ; <code> ~.
 */
function decodeCSI(parser: Parser, final: string): WireItem | null {
	const {prefix, params, intermediates} = parser;
	const [a, b = 0, c = 0] = params.map(([value]) => value);
	const count = params.every((param) => param.length === 1) ? params.length : 0;
	switch (prefix + intermediates + final) {
		case "<M":
		case "<m":
			return count === 3
				? {
					kind: "mouse",
					button: a,
					col: b,
					row: c,
					release: final === "m",
					ticks: 1,
				}
				: null;
		case "I":
		case "O":
			return count === 1 && a === 0
				? {kind: "focus", focused: final === "I"}
				: null;
		case "?c":
			return count === 0 ? null : {kind: "device-attributes"};
		case "?u":
			return count === 1 ? {kind: "keyboard-flags", flags: a} : null;
		// Mode 2031's announcement that the terminal's theme is dark or light.
		case "?n":
			return count === 2 && a === 997 && (b === 1 || b === 2)
				? {kind: "color-scheme", scheme: b === 1 ? "dark" : "light"}
				: null;
		case ">c":
			return count === 0
				? null
				: {kind: "secondary-attributes", params: params.join(";")};
		case "$y":
		case "?$y":
			return count === 2
				? {kind: "mode-report", mode: prefix + a, value: b}
				: null;
		// XTWINOPS reports the cell height before its width.
		case "t":
			return count === 3 && a === 6
				? {kind: "cell-size", height: b, width: c}
				: null;
		case "u":
			return a > 0 && params.length <= 3 && (params[1]?.length ?? 0) <= 2
				? decodeCodedKey(a, b, params[0][1], params[0][2])
				: null;
		case "~":
			if (count === 1 && a === 200) {
				return {kind: "paste", text: ""};
			}
			if (count === 3 && a === 27) {
				return decodeCodedKey(c, b);
			}
			return count === 1 || count === 2
				? decodeNamedKey(KEY_BY_TILDE_CODE[a], b)
				: null;
		case "Z":
			return count === 1 && a === 0 ? decodeNamedKey("Tab", 2) : null;
		// A cursor report has the shape of xterm's modified F3, and wins.
		case "R":
			if (count === 2) {
				return {kind: "cursor-report", row: a, col: b};
			}
	}
	const key = prefix + intermediates === "" ? KEY_BY_FINAL[final] : undefined;
	if (count === 2 && a === 1) {
		return decodeNamedKey(key, b);
	}
	return count === 1 && a === 0 && key !== undefined && CSI_KEYS[key] === final
		? decodeNamedKey(key, 0)
		: null;
}

// A paste this large is delivered as it stands, and the rest of it as it
// arrives, up to the end fence: as paste, never as keystrokes.
const PASTE_LIMIT = 1 << 20;
// A split sequence longer than this is not one a terminal sends.
const HOLD_LIMIT = 4096;

const STRING_OPENERS = "]P_^X";

// Whether a reply is due, or only one that comes late, or only one to a
// question a console passed, answering one asked after it first. That
// last is rare enough that a lone ESC is the Escape key at once, not the
// start of a reply.
type ReplyDue = boolean | "late" | "passed";

function holdsLoneEscape(replyDue: ReplyDue): boolean {
	return replyDue === true || replyDue === "late";
}

// How the strings a late reply can be start: a graphics reply, and
// XTVERSION. An opener alone is a key with Alt.
const LATE_STRING = /^\x1b(?:_G|P>)/;

const CLIPBOARD_START = "\x1b]52;";
// What a clipboard reply is made of past its opener: the selection and
// base64.
const CLIPBOARD_BODY = /[^A-Za-z0-9+/=;]/g;
// A discarded reply that stops arriving for this long has ended, unless
// what comes next is more of one: a long run of base64, or its end.
const DISCARD_QUIET_MS = 500;
const MORE_OF_REPLY = /^[A-Za-z0-9+/=]+(?:\x07|\x1b\\)|^[A-Za-z0-9+/=]{64}/;

// The largest cell side, in the terminal's own pixels, it is believed about.
const MAX_CELL_PIXELS = 1000;

// OSC 11 answered: the default background, each channel one to four hex
// digits.
const BACKGROUND_REPLY =
	/^11;rgba?:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})(?:\/[0-9a-f]{1,4})?$/i;

const BACKGROUND_QUERY = "\x1b]11;?\x1b\\";

const DEVICE_ATTRIBUTES_QUERY = "\x1b[c";
// The kitty keyboard protocol's flags, which a terminal that has the
// protocol answers as CSI ? <flags> u.
const KEYBOARD_FLAGS_QUERY = "\x1b[?u";
// XTVERSION, answered as DCS > | <name and version> ST.
const VERSION_QUERY = "\x1b[>0q";
const VERSION_REPLY = /^>\|(.*)$/s;
const SECONDARY_ATTRIBUTES_QUERY = "\x1b[>c";

// XTWINOPS 16: report the cell's size in pixels, as CSI 6 ; height ;
// width t.
const CELL_SIZE_QUERY = "\x1b[16t";

// XTGETTCAP names its capabilities in hex.
const RGB_CAPABILITY = "524742";
const TC_CAPABILITY = "5463";

function readChannel(hex: string): number {
	return parseInt(hex, 16) / (16 ** hex.length - 1);
}

// DECRQSS answered for SGR: the parameters of the terminal's current
// style, as `0;53`, between DCS 1 $ r and m ST. DCS 0 $ r is a terminal
// (tmux, say) that has no answer for the request.
const SGR_REPORT = /^([01])\$r([\d;:]*)m?$/;

// XTGETTCAP answered: DCS 1 + r for a capability the terminal has, with
// its value when it has one, and DCS 0 + r for one it does not.
const CAPABILITY_REPORT = /^([01])\+r/;

// Asked after setting a 24-bit color: the color comes back in the
// terminal's style when it keeps 24-bit color. Some write the color space
// slot of the colon form empty and iTerm2 writes 1, so only the last
// three numbers are read. A terminal without 24-bit color can read each
// number as an attribute of its own, so the channels are past every
// attribute's number and only the 2 lands, as faint, which 22 undoes.
const RGB_PROBE = "\x1b[38;2;111;122;133m\x1bP$qm\x1b\\\x1b[39;22m";
const RGB_STYLE =
	/(?:^|;)[34]8[:;]2(?:[:;]\d*)?[:;]111[:;]122[:;]133(?:;|$)/;

// The secondary device attributes tmux answers with, 84 being "T". No
// other terminal sends it.
const TMUX_ATTRIBUTES = /^84;/;

// The kitty graphics protocol's query: a one-pixel image the terminal
// checks and does not keep. One that speaks the protocol answers APC G
// with the id, then OK or an error.
const KITTY_GRAPHICS_QUERY =
	"\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\";
const KITTY_GRAPHICS_REPORT = /^\x1b_G[^;\x1b]*;([^\x1b]*)\x1b\\/;

// The terminals whose XTVERSION names one that draws the protocol's
// Unicode placeholders, a TermDOM pty embed among them. They are not
// probed. Through tmux, where a probe's cursor reports would be tmux's
// own, they are the only ones drawn in. A name goes here only once the
// lab in terminals/ has measured that terminal drawing them.
const PLACEHOLDER_TERMINALS = /^(?:kitty|ghostty|termdom)\b/i;

// The probe for placeholders in a terminal of another name, as no query
// asks for them: a transparent pixel placed for placeholders, three
// cells wide, between two cursor reports. A terminal that draws
// placeholders keeps the placement for them and leaves the cursor. One
// that does not know the key places the image at the cursor and moves
// past it. Asked from the first column, where the cursor has room to
// move, and the image is freed and the cursor put back either way.
const PLACEHOLDER_PROBE_ID = 0xfffffe;
const PLACEHOLDER_PROBE_BEFORE = "\x1b7\r\x1b[6n";
const PLACEHOLDER_PROBE_PLACE =
	`\x1b_Gi=${PLACEHOLDER_PROBE_ID},a=t,f=32,s=1,v=1,q=2;AAAAAA==\x1b\\` +
	`\x1b_Gi=${PLACEHOLDER_PROBE_ID},a=p,U=1,c=3,r=1\x1b\\`;
const PLACEHOLDER_PROBE_AFTER =
	`\x1b[6n\x1b_Ga=d,d=I,i=${PLACEHOLDER_PROBE_ID},q=2\x1b\\\x1b8`;

/**
 * Decodes one chunk into what it meant. Keeps what a chunk boundary can
 * cut: a split escape (never a bare trailing ESC, which may be the
 * Escape key), an open paste body, and a clipboard reply while a query is
 * waiting for it. Nothing here may hold the keystrokes that follow it for
 * long: a paste that grows past a size is delivered in parts, and a
 * sequence that never finishes is dropped at a size. A clipboard reply
 * that is not kept is discarded to its end, never typed.
 */
class WireReader implements ParserHandlers {
	tail: string;
	pasteBody: string | null;
	pasteOverflowed: boolean;
	expectingReply: boolean;
	// Inside a clipboard reply that is being discarded, and when the last
	// of it came.
	discarding: boolean;
	discardedAt: number;
	endedInEscape: boolean;
	parser: Parser;
	// What the sequence the parser read last meant, when it was a reply or
	// a key.
	item: WireItem | null;

	constructor() {
		this.tail = "";
		this.pasteBody = null;
		this.pasteOverflowed = false;
		this.expectingReply = false;
		this.discarding = false;
		this.discardedAt = 0;
		this.endedInEscape = false;
		this.parser = new Parser(this);
		this.item = null;
	}

	holdsEscape(): boolean {
		return this.tail === "\x1b";
	}

	/** What a held ESC meant once nothing followed it: the Escape key. */
	release(): WireItem[] {
		return this.feed("");
	}

	/**
	 * A clipboard reply nobody asked for is discarded whole rather than
	 * typed as keystrokes, and one still open when the asker gives up is
	 * discarded so the keystrokes behind it get through.
	 */
	expectClipboardReply(expecting: boolean): void {
		this.expectingReply = expecting;
		if (!expecting && this.tail.startsWith(CLIPBOARD_START)) {
			this.tail = "";
			this.discard();
		}
	}

	discard(): void {
		this.discarding = true;
		this.discardedAt = dateNow();
	}

	// The rest of a discarded clipboard reply from `i`, and the index past
	// it. It ends at its terminator, or at what no reply holds.
	skipReply(data: string, i: number, released: boolean): number {
		CLIPBOARD_BODY.lastIndex = i;
		const end = CLIPBOARD_BODY.exec(data)?.index ?? data.length;
		if (end === data.length) {
			this.discardedAt = dateNow();
			return end;
		}
		if (data[end] === "\x1b" && end + 1 === data.length && !released) {
			this.tail = "\x1b";
			return data.length;
		}
		this.discarding = false;
		if (data[end] === "\x07") {
			return end + 1;
		}
		if (data[end] === "\x1b" && end + 1 === data.length) {
			return data.length;
		}
		return data.startsWith("\x1b\\", end) ? end + 2 : end;
	}

	/**
	 * `holdEscape` is for when a reply is due: a bare trailing ESC is then
	 * more likely a reply cut after its first byte than the Escape key, so
	 * it waits for the next chunk or for release(). "late" is for when only
	 * a late reply may come.
	 */
	feed(chunk: string, holdEscape: ReplyDue = false): WireItem[] {
		const items: WireItem[] = [];
		let data = this.tail + chunk;
		// A held ESC that the next read does not continue as a reply or a
		// key sequence was the Escape key, pressed in a read of its own.
		if (
			this.discarding &&
			dateNow() - this.discardedAt > DISCARD_QUIET_MS &&
			!MORE_OF_REPLY.test(data)
		) {
			this.discarding = false;
		}
		if (
			this.pasteBody === null &&
			!this.discarding &&
			this.tail === "\x1b" &&
			chunk !== "" &&
			!("[O" + STRING_OPENERS).includes(chunk[0])
		) {
			items.push(decodeKeyToken("\x1b"));
			data = chunk;
		}
		// The ESC ahead of a paste's start marker, when a read cuts it there,
		// has gone out as the Escape key already.
		if (this.endedInEscape && this.tail === "" && chunk.startsWith("[200~")) {
			data = "\x1b" + data;
		}
		if (chunk !== "") {
			this.endedInEscape = chunk.endsWith("\x1b");
		}
		this.tail = "";
		let i = 0;
		while (i < data.length) {
			if (this.discarding) {
				i = this.skipReply(data, i, chunk === "");
				continue;
			}
			// Inside a paste only the end fence means anything.
			if (this.pasteBody !== null) {
				const end = data.indexOf(PASTE_END, i);
				if (end === -1) {
					const kept = findFenceStart(data, i);
					this.tail = data.slice(kept);
					this.pasteBody += data.slice(i, kept);
					if (this.pasteOverflowed || this.pasteBody.length > PASTE_LIMIT) {
						if (this.pasteBody !== "") {
							items.push({kind: "paste", text: this.pasteBody});
						}
						this.pasteBody = "";
						this.pasteOverflowed = true;
					}
					return items;
				}
				const text = this.pasteBody + data.slice(i, end);
				if (!this.pasteOverflowed || text !== "") {
					items.push({kind: "paste", text});
				}
				this.pasteBody = null;
				this.pasteOverflowed = false;
				i = end + PASTE_END.length;
				continue;
			}
			i = data[i] === "\x1b"
				? this.readEscape(data, i, holdEscape, items)
				: readKey(data, i, items);
		}
		return items;
	}

	// The keys or the sequence that the ESC at `i` starts, and the index
	// past them.
	readEscape(
		data: string,
		i: number,
		replyDue: ReplyDue,
		items: WireItem[],
	): number {
		const next = data[i + 1];
		// A lone ESC at the end is the Escape key, unless a reply is due.
		if (next === undefined) {
			if (holdsLoneEscape(replyDue) && data[i - 1] !== "\x1b") {
				this.tail = "\x1b";
			} else {
				items.push(decodeKeyToken("\x1b"));
			}
			return i + 1;
		}
		if (next === "_") {
			const graphics = KITTY_GRAPHICS_REPORT.exec(data.slice(i));
			if (graphics !== null) {
				items.push({kind: "kitty-graphics", ok: graphics[1] === "OK"});
				return i + graphics[0].length;
			}
		}
		if (next === "[" || STRING_OPENERS.includes(next)) {
			this.item = null;
			const end = this.parser.parse(data, i, "input");
			if (end !== -1) {
				// A sequence nothing here names is not a keystroke.
				if (this.item !== null) {
					items.push(this.item);
				}
				return end;
			}
			// A CSI the chunk cuts waits for the rest of it. OSC, DCS, APC,
			// PM and SOS are strings a terminal writes, not keys it sends.
			// One with no terminator in the same write is keys: Escape and
			// then a bracket is what a person typing sends too.
			const opened = data.slice(i);
			if (next === "[") {
				if (opened.length <= HOLD_LIMIT) {
					this.tail = opened;
				}
				return data.length;
			}
			if (opened.startsWith(CLIPBOARD_START)) {
				if (this.expectingReply && opened.length < OSC_LIMIT.input) {
					this.tail = opened;
					return data.length;
				}
				if (this.expectingReply) {
					items.push({kind: "clipboard", text: null});
				}
				this.discard();
				return i + CLIPBOARD_START.length;
			}
			if (isHeldString(opened, replyDue)) {
				this.tail = opened;
				return data.length;
			}
			items.push({...decodeKeyToken(next), char: "", altKey: true});
			return i + 2;
		}
		if (next === "O") {
			if (i + 2 === data.length) {
				this.tail = "\x1bO";
				return data.length;
			}
			const item = decodeKeyToken(data.slice(i, i + 3));
			if (!item.key.includes("\x1b")) {
				items.push(item);
			}
			return i + 3;
		}
		// ESC and a key in one write is that key with Alt, the way a
		// terminal sends it. A person pressing Escape and then a key sends
		// two writes.
		const code = data.charCodeAt(i + 1);
		if (code === 0x1b || (code >= 0x80 && code <= 0x9f)) {
			items.push(decodeKeyToken("\x1b"));
			return i + 1;
		}
		const width = getKeyWidth(data, i + 1);
		const item = decodeKeyToken(data.slice(i + 1, i + 1 + width));
		items.push({...item, char: "", altKey: true});
		return i + 1 + width;
	}

	print(): void {}

	execute(): void {}

	esc(): void {}

	apc(): void {}

	csi(final: string): void {
		const item = decodeCSI(this.parser, final);
		if (item?.kind === "paste") {
			this.pasteBody = "";
		} else {
			this.item = item;
		}
	}

	// A whole string is a reply, or is discarded.
	osc(text: string): void {
		if (this.expectingReply && text.startsWith("52;")) {
			const decoded = decodeBase64(text.slice(text.indexOf(";", 3) + 1));
			this.item = {
				kind: "clipboard",
				text: text.length >= OSC_LIMIT.input
					? null
					: decoded === null ? "" : new TextDecoder().decode(decoded),
			};
			return;
		}
		const background = BACKGROUND_REPLY.exec(text);
		if (background !== null) {
			this.item = {
				kind: "background",
				red: readChannel(background[1]),
				green: readChannel(background[2]),
				blue: readChannel(background[3]),
			};
		}
	}

	dcs(text: string): void {
		const report = SGR_REPORT.exec(text);
		if (report !== null) {
			this.item = {
				kind: "sgr-report",
				params: report[1] === "1" ? report[2] : null,
			};
		}
		const capability = CAPABILITY_REPORT.exec(text);
		if (capability !== null) {
			this.item = {kind: "capability-report", known: capability[1] === "1"};
		}
		const version = VERSION_REPLY.exec(text);
		if (version !== null) {
			this.item = {kind: "terminal-version", name: version[1]};
		}
	}
}

// The key at `i`, and the index past it. A C1 control is not a keystroke
// a terminal sends.
function readKey(data: string, i: number, items: WireItem[]): number {
	const code = data.charCodeAt(i);
	if (code >= 0x80 && code <= 0x9f) {
		return i + 1;
	}
	const width = getKeyWidth(data, i);
	items.push(decodeKeyToken(data.slice(i, i + width)));
	return i + width;
}

// A surrogate pair is one keystroke.
function getKeyWidth(data: string, i: number): number {
	const code = data.charCodeAt(i);
	return code >= 0xd800 && code <= 0xdbff && i + 1 < data.length ? 2 : 1;
}

/**
 * Whether a string the chunk cuts waits for the rest of it. While a reply
 * is due an OSC or a DCS does, even cut between the ESC and backslash of
 * its ST, and while only a late one may come, one that starts as a late
 * reply does. Otherwise a DCS does, and the start of a clipboard reply's
 * opener.
 */
function isHeldString(opened: string, replyDue: ReplyDue): boolean {
	if (opened.length > HOLD_LIMIT) {
		return false;
	}
	const inner = opened.indexOf("\x1b", 2);
	if (replyDue === true || (replyDue !== false && LATE_STRING.test(opened))) {
		return (opened[1] === "]" || opened[1] === "P" || opened[1] === "_") &&
			(inner === -1 || inner === opened.length - 1);
	}
	return inner === -1 && (
		opened[1] === "P" ||
		(opened.length < CLIPBOARD_START.length &&
			CLIPBOARD_START.startsWith(opened))
	);
}

// Where a paste body the chunk cuts may start its end fence, or the end
// of `data`.
function findFenceStart(data: string, from: number): number {
	const esc = data.lastIndexOf("\x1b");
	return esc >= from && PASTE_END.startsWith(data.slice(esc))
		? esc
		: data.length;
}

// A question awaiting its reply. The first pending question an item
// fits takes it, after any question still taking late replies. An item
// fitting none is a duplicate or a reply nobody waits for, and is
// dropped.
interface PendingReply {
	kind: WireItem["kind"];
	// Mode questions only: the mode a DECRPM reply must name.
	mode?: string;
	settle(item: WireItem): void;
	// Called on silence: the deadline, a replacement question, or dispose.
	giveUp(): void;
	// Takes a reply that comes after giveUp, until `lateUntil`, which
	// takeLateAnswer reads.
	late?: boolean;
	lateUntil?: number;
	// Asked through tmux, of the terminal it runs in.
	throughTmux?: boolean;
	// Ask order, across every question.
	asked: number;
	// A question asked after it was answered first. A terminal answers in
	// order, so only a console between it and the program does that,
	// answering what it can itself and passing the rest on: ConPTY, tmux.
	passed?: boolean;
	timer: ReturnType<typeof setTimeout> | undefined;
	// Cursor questions only: DSR send order, shared with the width probes.
	sequence?: number;
	clipboard?: boolean;
	// The questions given up together, as the color depth's are.
	group?: string;
	// Graphics questions only: the name the terminal gave.
	name?: string;
}

// Set on a process transport whose stdin is no terminal, so that what the
// terminal answers cannot be read, and nothing is asked of it.
const kReadsNoReplies = Symbol("readsNoReplies");

// How long a question to the terminal waits for an answer before it is
// taken as unanswered. A terminal that answers DA1 asked after it ends the
// wait sooner.
const QUERY_TIMEOUT_MS = 1000;

const REPLY_WAIT_SLICE_MS = 100;

// How long a question that may still be answered after its wait takes
// the answer.
const LATE_REPLY_MS = 30000;

// Most terminals refuse clipboard reads by silence. This is what every
// readText() waits before rejecting.
const CLIPBOARD_QUERY_TIMEOUT_MS = 500;

// A terminal replying late is still replying. Only one that never
// replies at all stops probing.
const WIDTH_PROBE_TIMEOUT_MS = 2000;
// Long enough that anything still animating or typing carries the probes.
const WIDTH_DEFERRAL_WAIT_MS = 500;
// A reply cut after its ESC has the rest in the next read. A person's
// Escape waits this long while a reply is due.
const ESCAPE_HOLD_MS = 50;
// How long dispose reads the cursor replies still owed.
const REPLY_DRAIN_MS = 200;

/**
 * One reader, one writer, and the demultiplexer between them. Every
 * query is bounded by a timer, since most terminals reply with nothing.
 * Silence means the terminal has no opinion and ours holds. What the
 * terminal reports is applied to the screen and layout here. As an event
 * target it receives every event dispatched in the document after the
 * event's path, and dispatches seal and terminalclose on itself.
 */
export class Exchange extends EventTarget {
	transport: TerminalTransport;
	escapeTimer: ReturnType<typeof setTimeout> | null;
	interactive: boolean;
	// Whether the terminal's answers can be read, so it is asked anything.
	asking: boolean;
	// The cell size asked for and not yet answered, which every caller
	// waits on rather than asking again.
	cellQuery: Promise<{width: number; height: number} | null> | null;
	engagedModes: Set<ModeName>;
	// The kitty keyboard flags the terminal had when asked, once it agreed
	// to the protocol.
	keyFlags: number | null;
	// The cursor style and color the terminal last got: a DECSCUSR style,
	// 0 for its own, and 0xRRGGBB, null for its own.
	cursorShape: number;
	cursorColor: number | null;
	anchorDetectionEnabled: boolean;
	window: Window;
	layout: Layout;
	cascade: Cascade;
	framebuffer: Framebuffer;
	resizeTimer: ReturnType<typeof setTimeout> | null;
	// A token per resize burst, so a redraw that lands after a newer burst
	// began is abandoned. Null between bursts.
	settlingResize: object | null;
	// The terminal's size changed and the page has not heard yet.
	resizeUnannounced: boolean;
	// document.close() sealed the document into the scrollback. The next
	// mutation starts a fresh one below it.
	sealed: boolean;
	transportClosed: boolean;
	defersResize: boolean;
	// Whether the page takes the mouse, or leaves it to the terminal.
	takesMouse: boolean;
	input: Input | null;
	writer: WritableStreamDefaultWriter<string> | null;
	reader: ReadableStreamDefaultReader<string> | null;
	resizeReader: ReadableStreamDefaultReader<TerminalSize> | null;
	started: boolean;
	disposed: boolean;
	lastWrite: Promise<void>;
	wireReader: WireReader;
	// The resize re-anchor saves and restores Exchange around its redraw.
	hasDetectedAnchor: boolean;
	cursorDetectionPromise: Promise<void> | null;
	// Oldest first. Two mode negotiations can be outstanding at once. Each
	// names its mode, so neither takes the other's reply.
	pendingReplies: PendingReply[];
	// Questions past their wait whose answer is still taken, oldest first.
	lateReplies: PendingReply[];
	// Counts the questions asked, for their order.
	askedCount: number;
	// What the terminal has said of kitty graphics, after the wait too:
	// whether it draws them through placeholders, whether it is tmux, and
	// whether the terminal tmux runs in draws them.
	kittyGraphics: {
		drawn: boolean;
		tmux: boolean;
		drawnInTmux: boolean;
		// The terminal tmux runs in was asked and didn't answer.
		silentInTmux: boolean;
	};

	reportedColorScheme: "light" | "dark" | null;
	interrupted: boolean;
	statedColorScheme: "light" | "dark" | undefined;
	terminalBackground: number | null;
	// The BDSM state the terminal reported before we touched it.
	priorBidiMode: number | null;
	// The terminal said DECAWM was reset before we reset it.
	autowrapWasOff: boolean;
	graphemeClustersNegotiated: boolean;
	overlineNegotiated: boolean;
	// A terminal replies to DSR in ask order, so Exchange keeps cursor
	// detection and width probes from taking each other's replies.
	dsrSequence: number;
	// Teardown has begun. No frame may send another probe.
	probingEnded: boolean;
	widths: WidthProbes;
	owedReplies: number;
	endDrain: (() => void) | null;
	drained: Promise<void>;

	constructor(
		transport: TerminalTransport,
		window: Window,
		layout: Layout,
		styles: Cascade,
		framebuffer: Framebuffer,
		colorScheme?: "light" | "dark",
		takesMouse = true,
	) {
		super();
		this.takesMouse = takesMouse;
		this.statedColorScheme = colorScheme;
		const interactive = transport.interactive;
		const asking =
			interactive &&
			(transport as {[kReadsNoReplies]?: boolean})[kReadsNoReplies] !== true;
		this.writer = null;
		this.reader = null;
		this.resizeReader = null;
		this.started = false;
		this.disposed = false;
		this.lastWrite = Promise.resolve();
		this.wireReader = new WireReader();
		this.escapeTimer = null;
		this.hasDetectedAnchor = false;
		this.cursorDetectionPromise = null;
		this.pendingReplies = [];
		this.lateReplies = [];
		this.askedCount = 0;
		this.kittyGraphics = {
			drawn: false,
			tmux: false,
			drawnInTmux: false,
			silentInTmux: false,
		};
		this.reportedColorScheme = null;
		this.interrupted = false;
		this.terminalBackground = null;
		this.priorBidiMode = null;
		this.autowrapWasOff = false;
		this.graphemeClustersNegotiated = false;
		this.overlineNegotiated = false;
		this.dsrSequence = 0;
		this.probingEnded = false;
		this.widths = createWidthProbes(asking);
		this.owedReplies = 0;
		this.endDrain = null;
		this.drained = Promise.resolve();
		this.transport = transport;
		this.interactive = interactive;
		this.asking = asking;
		this.cellQuery = null;
		this.engagedModes = new Set<ModeName>();
		this.keyFlags = null;
		this.cursorShape = 0;
		this.cursorColor = null;
		// Anchor detection only makes sense when a shell's rows are above ours.
		this.anchorDetectionEnabled = transport.sharesScreen && asking;
		this.window = window;
		this.layout = layout;
		this.cascade = styles;
		this.framebuffer = framebuffer;
		this.input = null;
		this.resizeTimer = null;
		this.settlingResize = null;
		this.resizeUnannounced = false;
		this.sealed = false;
		this.transportClosed = false;
		this.defersResize = false;
	}

	get resizing(): boolean {
		return this.settlingResize !== null;
	}

	/**
	 * Whether the terminal's background is light or dark: what the terminal
	 * said, or before it has, what the program stated, and dark, as most
	 * terminals are, without either.
	 */
	get colorScheme(): "light" | "dark" {
		return this.statedColorScheme ?? this.reportedColorScheme ?? "dark";
	}

	/**
	 * Null once settled, so the frame adds no async hop. Its scroll clamp is
	 * synchronous by contract.
	 */
	get cursorDetectionPending(): Promise<void> | null {
		return this.cursorDetectionPromise;
	}

	/**
	 * A terminal is behind the transport and has not proven it never replies.
	 */
	probing(): boolean {
		return this.widths.probing;
	}

	clusterWidthsNegotiated(): boolean {
		return this.graphemeClustersNegotiated;
	}

	wantsWidth(cluster: string): boolean {
		return !this.widths.settled.has(cluster);
	}

	/**
	 * Deferred by the margin and never probed elsewhere. Right-aligned text
	 * would wait forever in place, so a frame measures these somewhere with
	 * room.
	 */
	deferredWidths(): ReadonlySet<string> {
		return this.widths.deferred;
	}

	/**
	 * Painted too near the last column for its reply to be readable. A
	 * cluster never probed that is deferred once is deferred every frame,
	 * because the layout that put it there will put it there again.
	 */
	deferWidth(cluster: string): void {
		const widths = this.widths;
		if (widths.asked.has(cluster) || widths.deferred.has(cluster)) {
			return;
		}
		widths.deferred.add(cluster);
		requestDeferredProbeFrame(this);
	}

	/**
	 * The bytes a frame appends after the cluster's glyph, painted at 0-based
	 * `column`. Probes sharing a `run` reached their columns by advancing
	 * through glyphs, so each one's divergence carries into the next. A
	 * cursor move starts a new run.
	 */
	probeWidth(
		cluster: string,
		run: number,
		column: number,
		width: number,
	): string {
		// A reply after the tty is handed back is typed into the next shell.
		if (this.probingEnded) {
			return "";
		}
		const widths = this.widths;
		widths.asked.add(cluster);
		widths.deferred.delete(cluster);
		widths.pending.push({
			cluster,
			run,
			batch: widths.writeBatch,
			column,
			width,
			sequence: this.dsrSequence++,
			sentAt: dateNow(),
		});
		armWidthProbeTimer(this);
		return CURSOR_QUERY;
	}

	write(output: string): Promise<void> {
		// Probes taken while building one frame go out with it. A write ends
		// the batch that can share a drift correction.
		this.widths.writeBatch = {};
		if (this.disposed && !this.writer) {
			return Promise.resolve();
		}
		if (!this.writer) {
			this.writer = this.transport.writable.getWriter();
		}
		this.lastWrite = this.writer.write(output).catch(() => {
			// A transport torn down mid-write is a close, not a crash.
		});
		return this.lastWrite;
	}

	writeClipboard(text: string): Promise<void> {
		return this.write(createClipboardEscape(text));
	}

	setTitle(text: string): Promise<void> {
		return this.write(createTitleEscape(text));
	}

	queryClipboard(): Promise<string | null> {
		if (!this.interactive || this.disposed) {
			return Promise.resolve(null);
		}
		// The reply carries no sequence, so one query at a time. Asking again
		// gives the first asker silence.
		abandonClipboardQuery(this);
		return nextReply(this, "clipboard", {
			ask: CLIPBOARD_QUERY,
			timeoutMs: CLIPBOARD_QUERY_TIMEOUT_MS,
			absent: null,
			clipboard: true,
			read: ({text}) => text,
		});
	}

	/**
	 * Hand the transport back. Cursor replies still owed are read for a
	 * while first, because a reply after the tty is handed back is typed
	 * into the shell, and so are the clipboard's and the background's from a
	 * terminal known to tell it. The other questions are followed by one
	 * for device attributes, which every terminal answers last. Resolves
	 * once the reader is let go.
	 */
	dispose(): Promise<void> {
		if (this.disposed) {
			return this.drained;
		}
		this.disposed = true;
		const panicState = getPanicState(this);
		if (panicState !== undefined) {
			panicState.ended = true;
		}
		this.endDrain?.();
		const owed = countOwedReplies(this);
		this.probingEnded = true;
		const widths = this.widths;
		clearTimeout(this.resizeTimer ?? undefined);
		clearTimeout(this.escapeTimer ?? undefined);
		clearTimeout(widths.timer ?? undefined);
		clearTimeout(widths.deferralTimer ?? undefined);
		this.resizeTimer = null;
		this.escapeTimer = null;
		widths.timer = null;
		widths.deferralTimer = null;

		// Only when it was set. Reset is where we left it anyway.
		if (this.priorBidiMode === 1) {
			void this.write(BIDI_IMPLICIT);
			this.priorBidiMode = null;
		}
		restoreEngagedModes(this);
		this.graphemeClustersNegotiated = false;
		this.overlineNegotiated = false;
		abandonClipboardQuery(this);
		for (const entry of this.pendingReplies.splice(0)) {
			entry.giveUp();
		}
		this.lateReplies.length = 0;
		widths.pending.length = 0;
		widths.probing = false;

		// Cancelling the readable hands a process transport its tty back. The
		// writer is released after the restores queued above.
		this.drained = new Promise((resolve) => {
			const timer = setTimeout(() => this.endDrain?.(), REPLY_DRAIN_MS);
			this.owedReplies = owed;
			this.endDrain = () => {
				clearTimeout(timer);
				this.endDrain = null;
				if (this.reader) {
					void this.reader.cancel().catch(() => {});
					this.reader = null;
				}
				resolve();
			};
		});
		if (owed === 0 || !this.interactive || this.transportClosed) {
			this.endDrain?.();
		}
		if (this.resizeReader) {
			void this.resizeReader.cancel().catch(() => {});
			this.resizeReader = null;
		}
		if (this.writer) {
			const writer = this.writer;
			this.writer = null;
			void this.lastWrite.then(() => writer.releaseLock());
		}
		return this.drained;
	}
}

/** Leave the page's resize event to whoever handles terminalresize. */
export function deferResizeEvent(exchange: Exchange): void {
	exchange.defersResize = true;
}

// The kitty keyboard flags asked for.
const KITTY_FLAGS = 5;

// A set or a reset that says something of the exchange is spelled from it.
type Spelling = string | ((exchange: Exchange) => string);

// Something of the terminal the engine sets and puts back.
interface Mode {
	set: Spelling;
	reset: Spelling;
	// What the transport's own restore writes for a mode it does not owe
	// the reset of: true for the reset, where that is nothing to a terminal
	// the mode never touched, another spelling that is, or false for none.
	panic: boolean | string;
}

// Every mode the engine sets, so teardown can reset what was engaged
// (in this order) and the panic paths can reset the union. A mode
// written anywhere else is a restore leak.
const MODE_SPELLINGS = {
	// Of the tracking modes, most terminals report in the last one set, so
	// motion reporting is set after capture, as when it is first engaged.
	mouseCapture: {
		set: "\x1b[?1002h\x1b[?1006h",
		reset: "\x1b[?1006l\x1b[?1002l",
		panic: true,
	},
	motionReporting: {set: "\x1b[?1003h", reset: "\x1b[?1003l", panic: true},
	cursorHidden: {set: "\x1b[?25l", reset: "\x1b[?25h", panic: true},
	bracketedPaste: {set: "\x1b[?2004h", reset: "\x1b[?2004l", panic: true},
	focusReporting: {set: "\x1b[?1004h", reset: "\x1b[?1004l", panic: true},
	// Announces the terminal's theme when it changes, and tmux when a
	// terminal attaches.
	schemeReporting: {set: "\x1b[?2031h", reset: "\x1b[?2031l", panic: true},
	// XTWINOPS 22 and 23: push the title onto the terminal's stack and pop
	// it back.
	titleStack: {set: "\x1b[22;0t", reset: "\x1b[23;0t", panic: false},
	// Negotiated, and before the alternate screen, which keeps flags of its
	// own. The kitty keyboard protocol's flags 1 and 4: Escape and keys
	// with modifiers as CSI u, with the key Shift makes. The flags are set
	// rather than pushed, so a reset that says what they were is safe to
	// write twice, as the transport's restore and the queued one both do.
	kittyKeys: {
		set: (exchange) => `\x1b[=${(exchange.keyFlags ?? 0) | KITTY_FLAGS};1u`,
		reset: (exchange) => `\x1b[=${exchange.keyFlags ?? 0};1u`,
		panic: false,
	},
	// Unowed, it is ?1047, without the cursor restore. A bare ?1049l
	// restores a saved cursor even when the alternate screen is not active
	// (tmux and xterm both), which would teleport the queued output.
	altScreen: {set: "\x1b[?1049h", reset: "\x1b[?1049l", panic: "\x1b[?1047l"},
	// DECAWM off, so a row the terminal draws wider than it was measured
	// stops at the right edge. Wrapped, the last row scrolls the screen
	// under a frame that still describes it. After the alternate screen,
	// whose reset restores the wrap flag kitty saved with the cursor.
	// The reset puts back what the terminal said it had: see ownAutowrap.
	noAutowrap: {
		set: "\x1b[?7l",
		reset: (exchange) => (exchange.autowrapWasOff ? "\x1b[?7l" : "\x1b[?7h"),
		panic: false,
	},
	// Negotiated. A terminal that ignored the offer must not see the reset.
	clusterWidths: {set: "\x1b[?2027h", reset: "\x1b[?2027l", panic: false},
	// Negotiated. xterm's modifyOtherKeys at level 1, which tmux forwards
	// when its extended-keys option is on. The reset is the terminal's
	// initial level.
	otherKeys: {set: "\x1b[>4;1m", reset: "\x1b[>4m", panic: false},
	// DECSCUSR, CSI Ps SP q, for the cursor's style, and OSC 12 and 112 for
	// its color. Engaged while the page styles the cursor, so a terminal it
	// never styled the cursor of is never reset either, which would take
	// back what the shell itself set.
	cursorShape: {
		set: (exchange) => `\x1b[${exchange.cursorShape} q`,
		reset: "\x1b[0 q",
		panic: false,
	},
	cursorColor: {
		set: (exchange) => {
			const color = exchange.cursorColor ?? 0;
			const channel = (shift: number) =>
				((color >> shift) & 0xff).toString(16).padStart(2, "0");
			return `\x1b]12;rgb:${channel(16)}/${channel(8)}/${channel(0)}\x07`;
		},
		reset: "\x1b]112\x07",
		panic: false,
	},
} satisfies Record<string, Mode>;

type ModeName = keyof typeof MODE_SPELLINGS;

const MODE_RESTORE_ORDER = Object.keys(MODE_SPELLINGS) as ModeName[];

// What a process transport's own restore owes its terminal, written
// straight to it when the transport lets go or the process ends, ahead of
// whatever the exchange has queued. A reset is owed from when its set is
// queued until the reset itself has been written, and is kept as it was
// spelled for this terminal. A mode that is not owed gets its `panic`
// spelling.
interface PanicState {
	owed: Map<ModeName, {reset: string}>;
	// The page's rows below the cursor the last frame in flow parked, which
	// the restore steps past to a line of its own, or null when nothing of
	// the page is left there. A step moves the cursor, so it is written once.
	pageBelow: number | null;
	// Whether the session has ended and only reads the replies still owed.
	ended: boolean;
}

const kPanicState = Symbol("panicState");

type ProcessTransport =
	TerminalTransport & {[kReadsNoReplies]: boolean; [kPanicState]: PanicState};

function getPanicState(exchange: Exchange): PanicState | undefined {
	return (exchange.transport as Partial<ProcessTransport>)[kPanicState];
}

/**
 * The page's rows below where a frame in flow left the cursor, or null once
 * the cursor is below the page, for a restore that ends the process there.
 */
export function setPageBelowCursor(
	exchange: Exchange,
	rows: number | null,
): void {
	const state = getPanicState(exchange);
	if (state !== undefined) {
		state.pageBelow = rows;
	}
}

/** Whether the display type is engaged, including while suspended. */
export function hasDisplayType(exchange: Exchange, name: ModeName): boolean {
	return exchange.engagedModes.has(name);
}

/** Writes on change only. Teardown restores what was engaged. */
export function setDisplayType(
	exchange: Exchange,
	name: ModeName,
	on: boolean,
): void {
	if (!exchange.interactive || on === exchange.engagedModes.has(name)) {
		return;
	}
	noteMode(exchange, name, on);
	let also = "";
	// tmux clears every mouse mode when any one of ?1000 to ?1003 is
	// reset, so turning motion reporting off took the button mode with
	// it and clicks stopped arriving. The base capture is asserted again.
	if (
		name === "motionReporting" &&
		!on &&
		exchange.engagedModes.has("mouseCapture")
	) {
		also = MODE_SPELLINGS.mouseCapture.set;
	}
	// The screen switched back to keeps the kitty flags of its own.
	if (name === "altScreen" && !on && exchange.engagedModes.has("kittyKeys")) {
		also = getModeEscape(exchange, "kittyKeys", true);
	}
	writeMode(exchange, name, on, also);
}

// Write a mode's set or its reset, with anything that goes with it. The
// transport's restore owes the terminal the reset from when the set is
// queued until the reset has been written, unless the mode has been set
// again by then.
function writeMode(
	exchange: Exchange,
	name: ModeName,
	on: boolean,
	also = "",
): void {
	const owed = getPanicState(exchange)?.owed;
	const output = getModeEscape(exchange, name, on) + also;
	if (on) {
		owed?.set(name, {reset: spell(exchange, name, false)});
		void exchange.write(output);
		return;
	}
	const entry = owed?.get(name);
	const forget = () => {
		if (owed?.get(name) === entry) {
			owed?.delete(name);
		}
	};
	void exchange.write(output).then(forget, forget);
}

function spell(exchange: Exchange, name: ModeName, on: boolean): string {
	const mode: Mode = MODE_SPELLINGS[name];
	const spelling = on ? mode.set : mode.reset;
	return typeof spelling === "function" ? spelling(exchange) : spelling;
}

/**
 * A mode's spelling as it is written. The alternate screen keeps kitty
 * flags of its own, so entering it sets them there, and leaving it
 * resets them there and on the screen switched back to. Either switch
 * can turn autowrap back on (kitty, Konsole, Terminal.app), so it goes
 * off again after each.
 */
function getModeEscape(
	exchange: Exchange,
	name: ModeName,
	on: boolean,
): string {
	const spelling = spell(exchange, name, on);
	if (name !== "altScreen") {
		return spelling;
	}
	const autowrap = exchange.engagedModes.has("noAutowrap")
		? spell(exchange, "noAutowrap", true)
		: "";
	if (exchange.keyFlags === null) {
		return spelling + autowrap;
	}
	const kitty = spell(exchange, "kittyKeys", on);
	return (on ? spelling + kitty : kitty + spelling + kitty) + autowrap;
}

/** Draws the cursor as the caret asks, writing only what changed. */
export function setCursorStyle(
	exchange: Exchange,
	shape: number,
	color: number | null,
): void {
	if (!exchange.interactive) {
		return;
	}
	// Written again whenever the value changes, engaged or not before.
	if (shape !== exchange.cursorShape) {
		exchange.cursorShape = shape;
		writeStyle(exchange, "cursorShape", shape !== 0);
	}
	if (color !== exchange.cursorColor) {
		exchange.cursorColor = color;
		writeStyle(exchange, "cursorColor", color !== null);
	}
}

function noteMode(exchange: Exchange, name: ModeName, on: boolean): void {
	if (on) {
		exchange.engagedModes.add(name);
	} else {
		exchange.engagedModes.delete(name);
	}
}

function writeStyle(
	exchange: Exchange,
	name: "cursorShape" | "cursorColor",
	on: boolean,
): void {
	noteMode(exchange, name, on);
	writeMode(exchange, name, on);
}

/**
 * Resets every engaged mode without forgetting it, so the terminal is
 * the shell's while the program is suspended.
 */
export function releaseModes(exchange: Exchange): void {
	setPageBelowCursor(exchange, null);
	for (const name of MODE_RESTORE_ORDER) {
		if (exchange.engagedModes.has(name)) {
			writeMode(exchange, name, false);
		}
	}
	if (exchange.priorBidiMode === 1) {
		void exchange.write(BIDI_IMPLICIT);
	}
}

/** Sets every engaged mode again once a suspended program continues. */
export function reclaimModes(exchange: Exchange): void {
	if (exchange.priorBidiMode === 1) {
		void exchange.write(BIDI_EXPLICIT);
	}
	for (const name of MODE_RESTORE_ORDER) {
		if (exchange.engagedModes.has(name)) {
			writeMode(exchange, name, true);
		}
	}
}

export function restoreEngagedModes(exchange: Exchange): void {
	setPageBelowCursor(exchange, null);
	for (const name of MODE_RESTORE_ORDER) {
		if (exchange.engagedModes.delete(name)) {
			// A process transport that reads its terminal pops the title itself.
			if (
				name === "titleStack" &&
				exchange.asking &&
				getPanicState(exchange) !== undefined
			) {
				continue;
			}
			writeMode(exchange, name, false);
		}
	}
	exchange.keyFlags = null;
	exchange.cursorShape = 0;
	exchange.cursorColor = null;
	exchange.autowrapWasOff = false;
}

export function flushExchange(exchange: Exchange): Promise<void> {
	return exchange.lastWrite;
}

// The replies that would be typed into the shell if the terminal were
// handed back before they came.
function countOwedReplies(exchange: Exchange): number {
	return exchange.widths.pending.length +
		exchange.pendingReplies.filter(
			(entry) =>
				entry.sequence !== undefined ||
			entry.clipboard ||
			entry.kind === "device-attributes" ||
			(entry.kind === "background" && exchange.terminalBackground !== null),
		).length;
}

/** Waits a while for the replies still owed, before a suspend. */
export function drainReplies(exchange: Exchange): Promise<void> {
	if (countOwedReplies(exchange) === 0) {
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		const timer = setTimeout(() => exchange.endDrain?.(), REPLY_DRAIN_MS);
		exchange.endDrain = () => {
			clearTimeout(timer);
			exchange.endDrain = null;
			resolve();
		};
	});
}

export function startExchange(exchange: Exchange, input: Input): void {
	if (exchange.started) {
		return;
	}
	exchange.started = true;
	exchange.input = input;

	// A transport that learns its size while it gets ready, as an SSH
	// session does from its pty request, starts at that size.
	const transport = exchange.transport;
	const framebuffer = exchange.framebuffer;
	if (
		transport.cols !== framebuffer.cols || transport.rows !== framebuffer.rows
	) {
		resizeViewport(exchange, transport.cols, transport.rows);
		announceResize(exchange);
	}

	exchange.reader = exchange.transport.readable.getReader();
	void readLoop(exchange, exchange.reader);

	exchange.resizeReader = exchange.transport.resizes.getReader();
	void resizeLoop(exchange, exchange.resizeReader);

	void exchange.transport.closed.then(() => {
		if (!exchange.disposed) {
			exchange.transportClosed = true;
			exchange.dispatchEvent(
				constructInternal(() => new Event("terminalclose")),
			);
		}
	});
}

export function initializeCursorDetection(exchange: Exchange): void {
	exchange.cursorDetectionPromise = null;
	if (exchange.anchorDetectionEnabled) {
		exchange.cursorDetectionPromise = detectAnchor(exchange)
			.then(() => {})
			.catch(() => {
				exchange.hasDetectedAnchor = false;
			})
			.finally(() => {
				exchange.cursorDetectionPromise = null;
			});
	}
}

/**
 * Ask for explicit bidi (mode 8 reset) and then ask what we got. The
 * diff hands the terminal single cells at absolute positions, which a
 * terminal reordering implicitly would scramble. A terminal that keeps
 * reordering anyway (1 or 3) is given logical order instead. Silence and
 * 0 mean no bidi, which is the contract explicit gives.
 */
export async function negotiateBidi(exchange: Exchange): Promise<void> {
	if (!exchange.interactive) {
		return;
	}

	const answer = await queryMode(exchange, "8", BIDI_EXPLICIT);
	if (answer === null || answer === 0) {
		return;
	}
	exchange.priorBidiMode = answer;
	if (answer === 1 || answer === 3) {
		adoptTerminalReordering(exchange.layout);
	}
}

/**
 * What one cell measures in pixels. Silence leaves the guessed cell
 * standing, which is the contract an unanswered question gives
 * everywhere else here. A DA1 asked behind it ends the wait on a
 * terminal that does not answer. True when the cell changed.
 */
export async function negotiateCellPixels(
	exchange: Exchange,
): Promise<boolean> {
	const answer = await queryCellPixels(exchange);
	return (
		answer !== null &&
		!exchange.disposed &&
		exchange.framebuffer.adoptCellPixels(answer.width, answer.height)
	);
}

/**
 * One cell in the terminal's pixels, as it answers CSI 16 t, or null
 * when nothing can be asked or it does not say. A question already
 * asked is waited on, not asked again.
 */
export function queryCellPixels(
	exchange: Exchange,
): Promise<{width: number; height: number} | null> {
	if (!exchange.interactive || exchange.disposed) {
		return Promise.resolve(null);
	}
	exchange.cellQuery ??= askCellPixels(exchange).finally(() => {
		exchange.cellQuery = null;
	});
	return exchange.cellQuery;
}

// One that comes after the wait is taken all the same, and announced as
// cellchange.
function askCellPixels(
	exchange: Exchange,
): Promise<{width: number; height: number} | null> {
	return askBeforeMarker(exchange, "cell-size", {
		ask: CELL_SIZE_QUERY,
		timeoutMs: QUERY_TIMEOUT_MS,
		absent: null,
		read: readCellPixels,
		late: true,
	});
}

// A terminal with no window reports zeroes. That is not a cell.
function readCellPixels({width, height}: ReplyItem<"cell-size">): {
	width: number;
	height: number;
} | null {
	return width > 0 &&
			height > 0 &&
			width <= MAX_CELL_PIXELS &&
			height <= MAX_CELL_PIXELS
		? {width, height}
		: null;
}

/**
 * The terminal's default background, as light or dark. Asked before
 * the cursor's position, which a terminal answers after it, so the
 * first frame's wait for the cursor covers this answer too. Asked again
 * when the terminal announces a theme, whose word stands if it does not
 * say its background, and when it gains focus: a tmux session started
 * detached has no terminal to answer until one attaches. A changed answer
 * is announced as schemechange.
 */
export async function negotiateColorScheme(
	exchange: Exchange,
	announced: "light" | "dark" | null = null,
): Promise<void> {
	if (!exchange.interactive || exchange.disposed) {
		return;
	}
	let changed = false;
	const adopt = (scheme: "light" | "dark", background: number | null) => {
		const before = exchange.colorScheme;
		exchange.reportedColorScheme = scheme;
		changed =
			exchange.colorScheme !== before ||
			exchange.terminalBackground !== background;
		exchange.terminalBackground = background;
	};
	const answered = await nextReply<"background", boolean>(
		exchange,
		"background",
		{
			ask: BACKGROUND_QUERY,
			timeoutMs: QUERY_TIMEOUT_MS,
			absent: false,
			read: ({red, green, blue}) => {
				const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
				adopt(
					luminance < 0.5 ? "dark" : "light",
					(Math.round(red * 255) << 16) |
						(Math.round(green * 255) << 8) |
						Math.round(blue * 255),
				);
				return true;
			},
		},
	);
	if (!answered && announced !== null) {
		adopt(announced, null);
	}
	if (changed && !exchange.disposed) {
		exchange.dispatchEvent(constructInternal(() => new Event("schemechange")));
	}
}

/**
 * Whether the terminal draws kitty graphics through Unicode
 * placeholders, and whether it is tmux. It answers the protocol's query,
 * and either names itself in XTVERSION as a terminal known to draw
 * placeholders or passes the probe: others that answer the query, such
 * as WezTerm and Konsole, place images only at the cursor, and the
 * probe sees the cursor move. tmux answers for itself, and
 * negotiateKittyGraphicsInTmux asks the terminal it runs in. What is
 * answered after the wait updates exchange.kittyGraphics and is announced
 * as graphicschange.
 */
export async function negotiateKittyGraphics(
	exchange: Exchange,
): Promise<{drawn: boolean; tmux: boolean}> {
	if (!exchange.interactive) {
		return {drawn: false, tmux: false};
	}
	await askKittyGraphics(exchange, false);
	const {drawn, tmux} = exchange.kittyGraphics;
	return {drawn, tmux};
}

/**
 * Whether the terminal tmux runs in draws kitty graphics through
 * placeholders, asked through tmux. A tmux whose allow-passthrough is
 * off drops the questions, and the answer is no once the wait runs out.
 * tmux gives the terminal's answers to the pane in front, whichever pane
 * asked, so what went unanswered is asked again when this one gets focus.
 */
export async function negotiateKittyGraphicsInTmux(
	exchange: Exchange,
): Promise<boolean> {
	if (!exchange.interactive || exchange.disposed) {
		return false;
	}
	const known = exchange.kittyGraphics;
	known.silentInTmux = false;
	const name = await askKittyGraphics(exchange, true);
	known.silentInTmux =
		!known.drawnInTmux && (name === "" || asksGraphics(name, true));
	return known.drawnInTmux;
}

// XTVERSION, and then the graphics query when asksGraphics allows it for
// the name. The query waits for the name because tmux reads an APC it is
// sent unwrapped as a title for the pane.
async function askKittyGraphics(
	exchange: Exchange,
	throughTmux: boolean,
): Promise<string> {
	const name = await askBeforeMarker(exchange, "terminal-version", {
		ask: throughTmux ? wrapForTmux(VERSION_QUERY) : VERSION_QUERY,
		timeoutMs: QUERY_TIMEOUT_MS,
		absent: "",
		read: (item) => item.name,
		late: true,
		throughTmux,
	});
	noteTerminalName(exchange, name, throughTmux);
	if (asksGraphics(name, throughTmux) && !exchange.disposed) {
		await askGraphicsQuery(exchange, throughTmux, name);
	}
	return name;
}

// A terminal that gives no name is sent no APC, which one that does not
// know the string may print. tmux, asked as itself, reads one as a
// title for the pane.
function asksGraphics(name: string, throughTmux: boolean): boolean {
	return throughTmux
		? PLACEHOLDER_TERMINALS.test(name)
		: name !== "" && !/^tmux\b/.test(name);
}

// Whether the terminal newly draws kitty graphics: it answers the query
// and is known by name to draw placeholders, or the probe finds it does.
function askGraphicsQuery(
	exchange: Exchange,
	throughTmux: boolean,
	name: string,
): Promise<boolean> {
	return askBeforeMarker(exchange, "kitty-graphics", {
		ask: throughTmux ? wrapForTmux(KITTY_GRAPHICS_QUERY) : KITTY_GRAPHICS_QUERY,
		timeoutMs: QUERY_TIMEOUT_MS,
		absent: false,
		read: (item) => item.ok,
		late: true,
		throughTmux,
		name,
	}).then((ok) => ok && notePlaceholders(exchange, throughTmux, name));
}

async function notePlaceholders(
	exchange: Exchange,
	throughTmux: boolean,
	name: string,
): Promise<boolean> {
	return (
		(PLACEHOLDER_TERMINALS.test(name) ||
			(!throughTmux && (await probePlaceholders(exchange)))) &&
		noteGraphicsDrawn(exchange, throughTmux)
	);
}

async function probePlaceholders(exchange: Exchange): Promise<boolean> {
	if (exchange.disposed) {
		return false;
	}
	let ended!: () => void;
	const until = new Promise<void>((resolve) => (ended = resolve));
	const report = (ask: string) =>
		nextReply<"cursor-report", string | null>(exchange, "cursor-report", {
			ask,
			timeoutMs: QUERY_TIMEOUT_MS,
			absent: null,
			sequence: exchange.dsrSequence++,
			read: ({row, col}) => `${row};${col}`,
			until,
		});
	// One write, so that no frame comes between the cursor's save and
	// its return.
	const before = report(
		PLACEHOLDER_PROBE_BEFORE +
		PLACEHOLDER_PROBE_PLACE +
		PLACEHOLDER_PROBE_AFTER,
	);
	const placed = nextReply(exchange, "kitty-graphics", {
		ask: "",
		timeoutMs: QUERY_TIMEOUT_MS,
		absent: false,
		read: (item) => item.ok,
		until,
	});
	const after = report("");
	void askMarker(exchange, false).then(ended);
	const [from, ok, to] = await Promise.all([before, placed, after]);
	return ok && from !== null && from === to;
}

// Whether the name newly says the terminal is tmux.
function noteTerminalName(
	exchange: Exchange,
	name: string,
	throughTmux: boolean | undefined,
): boolean {
	const known = exchange.kittyGraphics;
	if (throughTmux || known.tmux || !/^tmux\b/.test(name)) {
		return false;
	}
	known.tmux = true;
	return true;
}

// Whether the terminal newly draws kitty graphics.
function noteGraphicsDrawn(
	exchange: Exchange,
	throughTmux: boolean | undefined,
): boolean {
	const known = exchange.kittyGraphics;
	if (throughTmux ? known.drawnInTmux : known.drawn) {
		return false;
	}
	if (throughTmux) {
		known.drawnInTmux = true;
	} else {
		known.drawn = true;
	}
	return true;
}

function announceGraphics(exchange: Exchange): void {
	exchange.dispatchEvent(constructInternal(() => new Event("graphicschange")));
}

// An answer that comes after its question's wait only adds to what the
// terminal is known to do, and is announced. A name that does is asked
// the graphics query then.
function takeLateAnswer(
	exchange: Exchange,
	entry: PendingReply,
	item: WireItem,
): void {
	if (exchange.disposed) {
		return;
	}
	switch (item.kind) {
		case "cell-size": {
			const cell = readCellPixels(item);
			if (
				cell !== null &&
				exchange.framebuffer.adoptCellPixels(cell.width, cell.height)
			) {
				exchange.dispatchEvent(
					constructInternal(() => new Event("cellchange")),
				);
			}
			return;
		}
		case "terminal-version":
			if (noteTerminalName(exchange, item.name, entry.throughTmux)) {
				announceGraphics(exchange);
			}
			if (asksGraphics(item.name, entry.throughTmux ?? false)) {
				void askGraphicsQuery(
					exchange,
					entry.throughTmux ?? false,
					item.name,
				).then(
					(drawn) => {
						if (drawn) {
							announceGraphics(exchange);
						}
					},
				);
			}
			return;
		case "kitty-graphics":
			if (item.ok) {
				void notePlaceholders(
					exchange,
					entry.throughTmux ?? false,
					entry.name ?? "",
				).then((drawn) => {
					if (drawn) {
						announceGraphics(exchange);
					}
				});
			}
			return;
	}
}

// Asks the question and then a marker the terminal answers after it,
// whose answer ends the wait on a terminal that does not answer the
// question. Through tmux the marker is a DA2: tmux answers a DA1 at once,
// ahead of what comes back from the terminal it runs in.
function askBeforeMarker<K extends WireItem["kind"], T>(
	exchange: Exchange,
	kind: K,
	options: ReplyOptions<K, T>,
): Promise<T> {
	let ended!: () => void;
	const reply = nextReply(exchange, kind, {
		...options,
		until: new Promise<void>((resolve) => (ended = resolve)),
	});
	void askMarker(exchange, options.throughTmux ?? false).then(ended);
	return reply;
}

// Every marker takes its answer late, so a late one is not read as the
// answer to one asked after it.
function askMarker(exchange: Exchange, throughTmux: boolean): Promise<void> {
	return nextReply<"device-attributes" | "secondary-attributes", boolean>(
		exchange,
		throughTmux ? "secondary-attributes" : "device-attributes",
		{
			ask: throughTmux
				? wrapForTmux(SECONDARY_ATTRIBUTES_QUERY)
				: DEVICE_ATTRIBUTES_QUERY,
			timeoutMs: QUERY_TIMEOUT_MS,
			absent: false,
			read: () => true,
			late: true,
		},
	).then(() => {});
}

/**
 * DA1, which every terminal answers, and answers after whatever it was
 * asked before: a marker that the questions ahead of it are settled.
 */
export function queryDeviceAttributes(exchange: Exchange): Promise<void> {
	if (!exchange.interactive) {
		return Promise.resolve();
	}
	return askMarker(exchange, false);
}

/**
 * Whether the terminal shows 24-bit color, from what it says over the
 * wire. It does when it keeps a 24-bit color in its style, or answers
 * XTGETTCAP for RGB or Tc. tmux says neither, but converts 24-bit color
 * for whatever terminal it runs in, so it counts too. Anything else gets
 * 256 colors, which every terminal in use draws.
 */
export async function negotiateColorDepth(
	exchange: Exchange,
): Promise<ColorDepth> {
	if (!exchange.interactive) {
		return "256";
	}
	const ask = <K extends WireItem["kind"]>(
		kind: K,
		question: string,
		read: (item: ReplyItem<K>) => boolean,
	) =>
		nextReply<K, boolean>(exchange, kind, {
			ask: question,
			timeoutMs: QUERY_TIMEOUT_MS,
			absent: false,
			read,
			group: "color-depth",
		});
	const answers = await Promise.all([
		ask(
			"sgr-report",
			RGB_PROBE,
			({params}) => params !== null && RGB_STYLE.test(params),
		),
		ask(
			"capability-report",
			`\x1bP+q${RGB_CAPABILITY}\x1b\\`,
			({known}) => known,
		),
		ask(
			"capability-report",
			`\x1bP+q${TC_CAPABILITY}\x1b\\`,
			({known}) => known,
		),
		ask("secondary-attributes", SECONDARY_ATTRIBUTES_QUERY, ({params}) =>
			TMUX_ATTRIBUTES.test(params)),
	]);
	return answers.includes(true) ? "rgb" : "256";
}

/** A terminal that answered a later question will not answer these. */
export function abandonColorDepthQuery(exchange: Exchange): void {
	const pending = exchange.pendingReplies;
	for (const entry of pending.filter(
		(entry) => entry.group === "color-depth",
	)) {
		giveUp(pending, entry);
	}
}

/** A terminal that answered a later question will not answer this. */
export function abandonColorSchemeQuery(exchange: Exchange): void {
	const pending = exchange.pendingReplies;
	giveUp(pending, pending.find((entry) => entry.kind === "background"));
}

/** A terminal without DECRQM may echo the request's final byte as text. */
export function scrubProbeEcho(exchange: Exchange): void {
	if (!exchange.asking) {
		return;
	}
	void exchange.write("\r" + LINE_ERASE);
}

/**
 * Turns autowrap off, asking first what it was. The answer may land after
 * the first frame. Silence leaves the reset as autowrap on, the default.
 */
export function ownAutowrap(exchange: Exchange): void {
	if (!exchange.interactive) {
		return;
	}
	const answer = queryMode(exchange, "?7", "");
	setDisplayType(exchange, "noAutowrap", true);
	void answer.then((state) => {
		if (state !== 2 && state !== 4) {
			return;
		}
		exchange.autowrapWasOff = true;
		const owed = getPanicState(exchange)?.owed;
		if (owed?.has("noAutowrap")) {
			owed.set("noAutowrap", {reset: "\x1b[?7l"});
		}
	});
}

/**
 * Mode 2027: measure by grapheme cluster, as ClusterWidths does, rather
 * than per code point as wcwidth does. A terminal that does not know the
 * mode leaves our measurements as they are. Only whether it agrees
 * changes.
 */
export async function negotiateGraphemeClusters(
	exchange: Exchange,
): Promise<void> {
	if (!exchange.interactive) {
		return;
	}

	const answer = await queryMode(
		exchange,
		"?2027",
		MODE_SPELLINGS.clusterWidths.set,
	);
	exchange.graphemeClustersNegotiated = answer === 1 || answer === 3;
	// The set went out with the query's own write. A terminal that ignored
	// it must not see the reset, so only an agreed offer is engaged.
	if (exchange.graphemeClustersNegotiated) {
		exchange.engagedModes.add("clusterWidths");
	}
}

/**
 * Escape, and keys whose modifiers send the bytes of the key alone
 * (Ctrl+Enter, Shift+Enter, Ctrl+Tab), each as a sequence of its own.
 * Another terminal could read the request as something else, so it is
 * made only of one that has said it understands: one that answers the
 * kitty keyboard protocol's question gets the protocol, and one whose
 * XTVERSION names tmux or xterm gets modifyOtherKeys. A DA1 asked behind
 * them ends the wait on a terminal that answers neither.
 */
export async function negotiateKeyboard(exchange: Exchange): Promise<void> {
	if (!exchange.interactive) {
		return;
	}
	let answered!: () => void;
	const until = new Promise<void>((resolve) => (answered = resolve));
	const flags = nextReply<"keyboard-flags", number | null>(
		exchange,
		"keyboard-flags",
		{
			ask: KEYBOARD_FLAGS_QUERY,
			timeoutMs: QUERY_TIMEOUT_MS,
			absent: null,
			until,
			read: (item) => item.flags,
		},
	);
	const version = nextReply<"terminal-version", string | null>(
		exchange,
		"terminal-version",
		{
			ask: VERSION_QUERY,
			timeoutMs: QUERY_TIMEOUT_MS,
			absent: null,
			until,
			read: (item) => item.name,
		},
	);
	void queryDeviceAttributes(exchange).then(answered);
	const [before, name] = await Promise.all([flags, version]);
	if (exchange.disposed) {
		return;
	}
	if (before !== null) {
		exchange.keyFlags = before;
		setDisplayType(exchange, "kittyKeys", true);
	} else if (name !== null && /^(?:tmux|XTerm)\b/.test(name)) {
		setDisplayType(exchange, "otherKeys", true);
	}
}

/**
 * SGR 53, overline. No terminal advertises it, but one that draws it
 * keeps it in its style, and DECRQSS reports the style back. The
 * probe sets it, asks, and resets it in one write, so the terminal's
 * style is what it was. A terminal that says nothing draws none.
 */
export async function negotiateOverline(exchange: Exchange): Promise<boolean> {
	if (!exchange.interactive) {
		return false;
	}
	const answer = await nextReply<"sgr-report", boolean>(
		exchange,
		"sgr-report",
		{
			ask: "\x1b[53m\x1bP$qm\x1b\\\x1b[55m",
			timeoutMs: QUERY_TIMEOUT_MS,
			absent: false,
			read: ({params}) =>
				params !== null && params.split(";").includes("53"),
		},
	);
	exchange.overlineNegotiated = answer;
	return answer;
}

/**
 * DSR. The cursor row is the anchor. With `silence`, a terminal that
 * does not answer in time resolves to it, and the anchor stays.
 */
export function detectAnchor(
	exchange: Exchange,
	silence?: number,
): Promise<number> {
	if (!exchange.interactive) {
		return Promise.reject(
			new Error("Cannot detect cursor position: not interactive"),
		);
	}
	// A cold start or a slow link can outlast a tighter window.
	return nextReply(exchange, "cursor-report", {
		ask: CURSOR_QUERY,
		timeoutMs: QUERY_TIMEOUT_MS,
		absent: silence,
		sequence: exchange.dsrSequence++,
		// The 1-based row the command started on becomes the 0-based
		// anchor.
		read: (report) => {
			const row = Math.max(1, Math.min(report.row, exchange.framebuffer.rows));
			exchange.framebuffer.documentTop = row - 1;
			exchange.hasDetectedAnchor = true;
			return row;
		},
	});
}

/** The 0-based cursor row, for the resize re-anchor. Rejects on timeout. */
function queryCursorRow(exchange: Exchange): Promise<number> {
	if (!exchange.interactive) {
		return Promise.reject(new Error("not interactive"));
	}
	// Short, because the redraw should feel immediate, and a slow terminal
	// falls back to the computed re-anchor.
	return nextReply(exchange, "cursor-report", {
		ask: CURSOR_QUERY,
		timeoutMs: 200,
		sequence: exchange.dsrSequence++,
		read: ({row}) => row - 1,
	});
}

export function clearScreen(exchange: Exchange): Promise<void> {
	return exchange.write(SCREEN_CLEAR);
}

export function cursorToRow(exchange: Exchange, row: number): Promise<void> {
	return exchange.write(getRowStart(row));
}

export function eraseBelow(exchange: Exchange): Promise<void> {
	return exchange.write(BELOW_ERASE);
}

/** Each line starts by erasing the rest of its row. */
export function writeLines(exchange: Exchange, text: string): Promise<void> {
	return exchange.write(
		LINE_ERASE + text.replace(/\r\n(?!$)/g, "\r\n" + LINE_ERASE),
	);
}

/**
 * Room below the anchor for `rows` comes from scrolling earlier output
 * into the scrollback, never from painting over it. Returns the screen
 * row the region starts at.
 */
export function reserveRows(exchange: Exchange, rows: number): number {
	const framebuffer = exchange.framebuffer;
	const overflow = framebuffer.documentTop + rows - framebuffer.rows;
	const push = overflow <= 0 ? 0 : Math.min(overflow, framebuffer.documentTop);
	if (push > 0) {
		framebuffer.documentTop -= push;
		// The scroll moves the cursor to the bottom row first. Hidden, or
		// it shows there until the frame places it.
		setDisplayType(exchange, "cursorHidden", true);
		void scrollUp(exchange, framebuffer.rows, push);
		// The previous buffer is not shifted. Its rows are region-relative
		// and the region top moved by exactly the scroll. A pending
		// post-resize reset is screen-absolute and does shift.
		framebuffer.scrolled(push);
	}
	return framebuffer.documentTop;
}

/**
 * The scroll is IND (ESC D) from the bottom row. A bare LF after an
 * absolute CUP does not scroll (tmux and xterm-headless both), and CSI n S
 * scrolls without adding the rows to xterm-headless's scrollback, which
 * would make this untestable.
 */
function scrollUp(
	exchange: Exchange,
	bottomRow: number,
	rows: number,
): Promise<void> {
	return exchange.write(getRowStart(bottomRow) + SCROLL_STEP.repeat(rows));
}

function getRowStart(row: number): string {
	return `\x1b[${row};1H`;
}

function createTitleEscape(text: string): string {
	return `\x1b]2;${cleanTitle(text)}\x07`;
}

function createClipboardEscape(text: string): string {
	return `\x1b]52;c;${toBase64(new TextEncoder().encode(text))}\x07`;
}

interface WidthProbes {
	// Oldest first.
	pending: Array<{
		cluster: string;
		run: number;
		batch: object;
		column: number;
		width: number;
		sequence: number;
		sentAt: number;
	}>;

	// Entered only on a reply, never on a probe. A cluster painted twice
	// before its reply is probed twice, which keeps a run's column
	// arithmetic whole.
	settled: Set<string>;
	// Ever probed, from anywhere. Bounds the probes to one per cluster.
	asked: Set<string>;
	// Turned away by the margin and never probed. Waiting for the deferral
	// timer.
	deferred: Set<string>;
	deferralTimer: ReturnType<typeof setTimeout> | null;
	// False for good once the terminal proves it does not reply.
	probing: boolean;
	answered: boolean;
	timer: ReturnType<typeof setTimeout> | null;
	// Within one run each cluster's cells are reached by advancing through
	// the ones before, so an earlier miscount displaces every later column
	// by the drift. An unbelievable reading loses the rest of the run.
	driftBatch: object | null;
	run: number;
	drift: number;
	runLost: boolean;
	// Replaced by every write. Probes from one frame are distinguished
	// from the next's.
	writeBatch: object;
}

function createWidthProbes(probing: boolean): WidthProbes {
	return {
		pending: [],
		settled: new Set(),
		asked: new Set(),
		deferred: new Set(),
		deferralTimer: null,
		probing,
		answered: false,
		timer: null,
		driftBatch: null,
		run: -1,
		drift: 0,
		runLost: false,
		writeBatch: {},
	};
}

// Deferral is found mid-frame, past where the probes would have gone.
// A document still painting carries it on the next frame for free. Only
// a quiet one needs a frame requested.
function requestDeferredProbeFrame(session: Exchange): void {
	const widths = session.widths;
	if (widths.deferralTimer !== null) {
		return;
	}
	widths.deferralTimer = setTimeout(() => {
		widths.deferralTimer = null;
		if (session.disposed || widths.deferred.size === 0) {
			return;
		}
		// Deferred probes go out with the next frame even if nothing changed.
		session.framebuffer.flushProbes();
		requestRender(session.window.document);
	}, WIDTH_DEFERRAL_WAIT_MS);
}

// One deadline, timed from the oldest outstanding probe.
function armWidthProbeTimer(session: Exchange): void {
	const widths = session.widths;
	if (widths.timer !== null) {
		return;
	}
	const oldest = widths.pending[0];
	if (oldest === undefined) {
		return;
	}
	const remaining = Math.max(
		0,
		oldest.sentAt + WIDTH_PROBE_TIMEOUT_MS - dateNow(),
	);
	widths.timer = setTimeout(() => {
		widths.timer = null;
		// An abandoned probe leaves the queue that matches replies. Its cluster
		// keeps the tables' width and is not probed again.
		const deadline = dateNow() - WIDTH_PROBE_TIMEOUT_MS;
		let expired = 0;
		while (
			expired < widths.pending.length &&
			widths.pending[expired].sentAt <= deadline
		) {
			widths.settled.add(widths.pending[expired].cluster);
			expired++;
		}
		// Nothing has ever come back. This terminal does not reply to DSR.
		if (expired > 0 && !widths.answered) {
			widths.probing = false;
			widths.pending.length = 0;
			widths.deferred.clear();
			return;
		}
		widths.pending.splice(0, expired);
		armWidthProbeTimer(session);
	}, remaining);
}

// The reply's column minus the cluster's start column is the advance,
// corrected by the drift the run's earlier clusters introduced.
function settleWidthProbe(
	session: Exchange,
	probe: {
		cluster: string;
		run: number;
		batch: object;
		column: number;
		width: number;
	},
	replyColumn: number,
): void {
	const widths = session.widths;
	widths.answered = true;
	if (widths.timer !== null) {
		clearTimeout(widths.timer);
		widths.timer = null;
	}
	armWidthProbeTimer(session);

	if (probe.batch !== widths.driftBatch || probe.run !== widths.run) {
		widths.driftBatch = probe.batch;
		widths.run = probe.run;
		widths.drift = 0;
		widths.runLost = false;
	}

	if (widths.runLost) {
		return;
	}

	const advance = replyColumn - 1 - (probe.column + widths.drift);
	// No cluster advances that far. The reply describes something else, a
	// scroll under the frame or a terminal replying out of turn.
	if (advance < 0 || advance > 4) {
		widths.runLost = true;
		return;
	}

	widths.settled.add(probe.cluster);
	widths.drift += advance - probe.width;
	// A cluster measured wider or narrower than the tables said, so every
	// column after it on a painted row is off. The previous frame described
	// a screen that was never drawn. Drop it and paint again from the
	// corrected measurements.
	if (session.layout.clusterWidths.record(probe.cluster, advance)) {
		invalidateTextMeasurement(session.layout);
		session.framebuffer.repaintAll();
		requestRender(session.window.document);
	}
}

async function readLoop(
	session: Exchange,
	reader: ReadableStreamDefaultReader<string>,
): Promise<void> {
	try {
		for (;;) {
			const {done, value} = await reader.read();
			if (done) {
				return;
			}
			if (!value) {
				continue;
			}
			try {
				routeChunk(session, value);
			} catch (err) {
				// A throw from a listener costs its chunk, not the read. Raised
				// out of band rather than swallowed.
				queueMicrotask(() => {
					throw err;
				});
			}
		}
	} catch (_err) {
		// Cancelled by dispose, or the transport died.
	}
}

async function resizeLoop(
	session: Exchange,
	reader: ReadableStreamDefaultReader<TerminalSize>,
): Promise<void> {
	try {
		for (;;) {
			const {done, value} = await reader.read();
			if (done) {
				return;
			}
			if (value) {
				scheduleResize(session);
			}
		}
	} catch (_err) {
		// Teardown, not error.
	}
}

export class TerminalResizeEvent extends Event {
	readonly sizeChanged: boolean;
	constructor(sizeChanged: boolean) {
		super("terminalresize");
		this.sizeChanged = sizeChanged;
	}
}

const RESIZE_DEBOUNCE_MS = 40;

// A drag fires a SIGWINCH per width, and each redraw leaves reflowed
// junk in the scrollback, so the burst becomes one redraw. Renders are
// suppressed from the first SIGWINCH, or animation ticks paint at the
// stale anchor.
function scheduleResize(session: Exchange): void {
	session.settlingResize = {};
	if (session.resizeTimer !== null) {
		clearTimeout(session.resizeTimer);
	}
	session.resizeTimer = setTimeout(() => {
		session.resizeTimer = null;
		handleResize(session);
	}, RESIZE_DEBOUNCE_MS);
}

function resizeViewport(
	session: Exchange,
	width: number,
	height: number,
): void {
	const framebuffer = session.framebuffer;
	// A SIGWINCH with an unchanged size still redraws but fires no event.
	if (width !== framebuffer.cols || height !== framebuffer.rows) {
		session.resizeUnannounced = true;
	}
	applyMutations(session.window.document);
	framebuffer.resize(height, width);
	session.layout.resize(width, height);
	session.cascade.viewportResized();
}

function announceResize(session: Exchange): void {
	const window = session.window;
	const sizeChanged = session.resizeUnannounced;
	session.resizeUnannounced = false;
	if (sizeChanged && !session.defersResize) {
		dispatchAsUserAgent(
			window,
			createEventIn(window.document, () => new Event("resize")),
		);
	}
	syncMediaQueries(window.document);
	applyMutations(window.document);
	session.dispatchEvent(
		constructInternal(() => new TerminalResizeEvent(sizeChanged)),
	);
}

// The terminal has rewrapped the old frame with the text above it. The
// cursor was parked on the frame's bottom row and stayed on its line
// through the rewrap, and every painted row is a hard line, so the
// rewrapped height is computable: cursor row minus that height is the
// new top. A terminal that does not reply gets the computed re-anchor,
// exact for height changes.
function handleResize(session: Exchange): void {
	const {cols: newWidth, rows: newHeight} = session.transport;
	resizeViewport(session, newWidth, newHeight);
	// The frame on screen before was closed into the scrollback, so its rows
	// say nothing of where the next one goes. That frame asks the terminal.
	if (session.sealed) {
		announceResize(session);
		session.settlingResize = null;
		requestRender(session.window.document);
		return;
	}
	// Where the frame is after the resize, for the re-anchor.
	const framebuffer = session.framebuffer;
	const rewrap = framebuffer.measureRewrap(newWidth);
	const documentTop = framebuffer.documentTop;
	const settling = session.settlingResize;

	// The frame now starts at startRow. Repaint it from there. The page hears
	// of the resize once screenTop is right, since it may size itself by it.
	const redraw = (startRow: number) => {
		framebuffer.documentTop = startRow;
		announceResize(session);
		if (session.sealed) {
			session.settlingResize = null;
			requestRender(session.window.document);
			return;
		}
		framebuffer.replaced(startRow);
		requestRender(session.window.document);

		// The frame is placed by the screen reset. Cursor detection is
		// suspended until it is written.
		session.settlingResize = null;
		const wasDetected = session.hasDetectedAnchor;
		session.hasDetectedAnchor = false;
		session.window.requestAnimationFrame(() => {
			session.hasDetectedAnchor = wasDetected;
		});
	};

	const superseded = () =>
		session.disposed || settling !== session.settlingResize;

	// A new frame too tall for the rows below the anchor scrolls earlier
	// output away as it is drawn. An old one the rewrap made too tall already
	// scrolled the terminal, by an amount DSR cannot report. If the new one
	// has to make room as well, that mis-anchor strands a copy of our rows,
	// so it starts at the top, at the cost of the output above.
	const place = (startRow: number, oldHeight: number) => {
		const room = newHeight - startRow;
		if (oldHeight > room) {
			session.layout.performLayout();
			if (session.layout.documentPaintHeight() > room) {
				startRow = 0;
			}
		}
		redraw(startRow);
	};

	const placeByContent = () => {
		session.layout.performLayout();
		const contentHeight = session.layout.documentPaintHeight();
		const scrolledUp = Math.max(0, documentTop + contentHeight - newHeight);
		place(Math.max(0, documentTop - scrolledUp), contentHeight);
	};

	if (session.anchorDetectionEnabled && rewrap !== null) {
		queryCursorRow(session)
			.then((cursorRow) => {
				if (!superseded()) {
					place(Math.max(0, cursorRow - rewrap.above), rewrap.height);
				}
			})
			.catch(() => {
				if (!superseded()) {
					placeByContent();
				}
			});
	} else {
		placeByContent();
	}
}

// Contiguous keystrokes are one dispatch. Everything else is dispatched
// in place, so a report glued to fast keystrokes eats neither side.
function routeChunk(session: Exchange, chunk: string): void {
	if (session.disposed) {
		drainChunk(session, chunk);
		return;
	}
	if (session.escapeTimer !== null) {
		clearTimeout(session.escapeTimer);
		session.escapeTimer = null;
	}
	const reader = session.wireReader;
	const late = session.lateReplies;
	const now = dateNow();
	for (let i = late.length - 1; i >= 0; i--) {
		if (late[i].lateUntil! <= now) {
			late.splice(i, 1);
		}
	}
	const replyDue =
		session.widths.pending.length > 0 ||
		session.pendingReplies.length > 0 ||
		(late.some((entry) => !entry.passed)
			? "late"
			: late.length > 0 && "passed");
	routeItems(session, reader.feed(chunk, replyDue));
	if (reader.holdsEscape()) {
		session.escapeTimer = setTimeout(() => {
			session.escapeTimer = null;
			routeItems(session, reader.release());
		}, ESCAPE_HOLD_MS);
	}
	// A key's listener may have closed the program, which drains on its own.
	if (!session.disposed && countOwedReplies(session) === 0) {
		session.endDrain?.();
	}
}

// After dispose, only the replies still owed are read, and the reader is
// let go once they are in.
function drainChunk(session: Exchange, chunk: string): void {
	for (const item of session.wireReader.feed(chunk, true)) {
		if (
			item.kind === "cursor-report" ||
			item.kind === "background" ||
			item.kind === "clipboard" ||
			item.kind === "device-attributes"
		) {
			session.owedReplies--;
		}
	}
	if (session.owedReplies <= 0) {
		session.endDrain?.();
	}
}

// A chunk is dispatched in one pass, so a burst of keys costs one round of
// the page's microtasks and one layout, not one each. A reply is read
// where it falls in the stream.
function routeItems(session: Exchange, items: WireItem[]): void {
	let keys: WireKey[] = [];
	const input = session.input!;
	const flushKeys = () => {
		if (keys.length > 0) {
			dispatchInput(input, keys);
			keys = [];
		}
	};
	for (let i = 0; i < items.length; i++) {
		if (session.disposed) {
			return;
		}
		const item = items[i];
		switch (item.kind) {
			case "key":
				// Raw mode delivers Ctrl-C as data. Closing is the window's
				// decision, and a close it allows is an interrupt. A focused
				// program's embed takes it as a key, for its own program.
				if (
					item.ctrlKey &&
					!item.shiftKey &&
					getChordKey(item) === "c" &&
					!focusTakesInterrupt(session.window.document)
				) {
					flushKeys();
					session.interrupted = true;
					session.window.close();
					if (!session.window.closed) {
						session.interrupted = false;
					}
					break;
				}
				keys.push(item);
				break;
			case "mouse":
			case "paste":
			case "focus":
				flushKeys();
				dispatchInput(input, item);
				if (item.kind === "focus" && item.focused) {
					void negotiateColorScheme(session);
					if (session.kittyGraphics.silentInTmux) {
						void negotiateKittyGraphicsInTmux(session).then((drawn) => {
							if (drawn) {
								announceGraphics(session);
							}
						});
					}
				}
				break;
			case "color-scheme":
				flushKeys();
				void negotiateColorScheme(session, item.scheme);
				break;
			default:
				flushKeys();
				dispatchReply(session, item);
				break;
		}
	}
	flushKeys();
}

type ReplyItem<K extends WireItem["kind"]> = Extract<WireItem, {kind: K}>;

// Stops waiting for a reply, unless it already came.
function giveUp(
	pending: PendingReply[],
	entry: PendingReply | undefined,
): void {
	const index = entry === undefined ? -1 : pending.indexOf(entry);
	if (index !== -1) {
		pending.splice(index, 1);
		entry!.giveUp();
	}
}

// A reply's wait counts in slices, each one a turn of the event loop. A
// program that blocks, loading its modules say, holds its question in the
// write queue and the answer unread, and a timer would come due with neither
// having had a turn. Blocked for any length, it loses one slice.
function startReplyTimer(
	entry: PendingReply,
	pending: PendingReply[],
	ms: number,
): void {
	const slice = Math.min(ms, REPLY_WAIT_SLICE_MS);
	entry.timer = setTimeout(() => {
		if (ms > slice) {
			startReplyTimer(entry, pending, ms - slice);
			return;
		}
		giveUp(pending, entry);
	}, slice);
}

interface ReplyOptions<K extends WireItem["kind"], T> {
	ask: string;
	timeoutMs: number;
	read: (item: ReplyItem<K>) => T;
	absent?: T;
	until?: Promise<unknown>;
	// Takes an answer that comes after the wait, which takeLateAnswer reads.
	late?: boolean;
	throughTmux?: boolean;
	mode?: string;
	sequence?: number;
	clipboard?: boolean;
	group?: string;
	name?: string;
}

// `read` runs where the item is dispatched, so its side effects happen
// in stream order. `absent` is the value silence produces. The cursor
// questions have none and reject instead. A question whose answer has not
// come by the time `until` settles is given up then.
function nextReply<K extends WireItem["kind"], T>(
	session: Exchange,
	kind: K,
	options: ReplyOptions<K, T>,
): Promise<T> {
	if (!session.asking) {
		return options.absent !== undefined
			? Promise.resolve(options.absent)
			: Promise.reject(new Error("The terminal's replies cannot be read"));
	}
	return new Promise<T>((resolve, reject) => {
		const entry: PendingReply = {
			kind,
			asked: ++session.askedCount,
			late: options.late,
			throughTmux: options.throughTmux,
			mode: options.mode,
			sequence: options.sequence,
			clipboard: options.clipboard,
			group: options.group,
			name: options.name,
			settle: (item) => {
				clearTimeout(entry.timer);
				if (options.clipboard) {
					session.wireReader.expectClipboardReply(false);
				}
				resolve(options.read(item as ReplyItem<K>));
			},
			giveUp: () => {
				clearTimeout(entry.timer);
				if (options.clipboard) {
					session.wireReader.expectClipboardReply(false);
				}
				if (options.late && !session.disposed) {
					entry.lateUntil = dateNow() + LATE_REPLY_MS;
					session.lateReplies.push(entry);
				}
				if (options.absent !== undefined) {
					resolve(options.absent);
				} else {
					reject(new Error("Timeout waiting for cursor position response"));
				}
			},
			timer: undefined,
		};
		startReplyTimer(entry, session.pendingReplies, options.timeoutMs);
		session.pendingReplies.push(entry);
		if (options.clipboard) {
			session.wireReader.expectClipboardReply(true);
		}
		void session.write(options.ask);
		void options.until?.then(() => {
			giveUp(session.pendingReplies, entry);
		});
	});
}

function abandonClipboardQuery(session: Exchange): void {
	const pending = session.pendingReplies;
	giveUp(pending, pending.find((entry) => entry.clipboard));
}

function isWidthReply(session: Exchange, item: WireItem): boolean {
	return item.kind === "cursor-report" && session.widths.pending.length > 0;
}

function findReply(
	entries: PendingReply[],
	item: WireItem,
	unpassed = false,
): number {
	return entries.findIndex((entry) => {
		if (entry.kind !== item.kind || (unpassed && entry.passed)) {
			return false;
		}
		return item.kind !== "mode-report" || entry.mode === item.mode;
	});
}

// A terminal answers in ask order, so a reply goes to a question past its
// wait before one still waiting. A cursor report goes to whichever of
// the anchor queries and the width probes was sent first.
function dispatchReply(session: Exchange, item: WireItem): void {
	const pending = session.pendingReplies;
	const index = findReply(pending, item);
	// A passed question is the last to take a reply: one still waiting was
	// asked after both it and the one answered first.
	const late = findReply(
		session.lateReplies,
		item,
		index !== -1 || isWidthReply(session, item),
	);
	if (late !== -1) {
		const [entry] = session.lateReplies.splice(late, 1);
		notePassed(session, entry);
		takeLateAnswer(session, entry, item);
		return;
	}
	if (item.kind === "cursor-report") {
		const width = session.widths.pending[0];
		if (
			width !== undefined &&
			(index === -1 || width.sequence < (pending[index].sequence ?? Infinity))
		) {
			session.widths.pending.shift();
			settleWidthProbe(session, width, item.col);
			return;
		}
	}
	if (index === -1) {
		return;
	}
	const [entry] = pending.splice(index, 1);
	notePassed(session, entry);
	entry.settle(item);
}

// The questions asked before an answered one that are still unanswered
// were passed.
function notePassed(session: Exchange, answered: PendingReply): void {
	for (const entries of [session.pendingReplies, session.lateReplies]) {
		for (const entry of entries) {
			if (entry.asked < answered.asked) {
				entry.passed = true;
			}
		}
	}
}

/** DECRQM. The mode is spelled as DECRPM reports it: "8", "?2027". */
function createModeQuery(mode: string): string {
	return mode.startsWith("?")
		? `\x1b[?${parseInt(mode.slice(1), 10)}$p`
		: `\x1b[${parseInt(mode, 10)}$p`;
}

// `prelude` goes in the same write as the DECRQM. DECRPM values: 0 not
// recognised, 1 set, 2 reset, 3 permanently set, 4 permanently reset.
// Null when the terminal says nothing.
function queryMode(
	session: Exchange,
	mode: string,
	prelude: string,
): Promise<number | null> {
	return nextReply<"mode-report", number | null>(session, "mode-report", {
		ask: prelude + createModeQuery(mode),
		timeoutMs: QUERY_TIMEOUT_MS,
		absent: null,
		mode,
		read: ({value}) => value,
	});
}

// The Node process shape transportFromProcess reads. Tests pass mocks.
type ProcessSignal =
	"SIGWINCH" | "SIGINT" | "SIGTERM" | "SIGHUP" | "SIGCONT" | "exit";

export interface ProcessLike {
	stdin?: {
		isTTY: boolean;
		on(
			event: "data",
			listener: (chunk: string | Uint8Array | ArrayBuffer) => void,
		): unknown;
		on(event: "error", listener: (error: unknown) => void): unknown;
		removeListener?(
			event: "data",
			listener: (chunk: string | Uint8Array | ArrayBuffer) => void,
		): unknown;
		removeListener?(event: "error", listener: (
			error: unknown,
		) => void): unknown;
		setRawMode?(mode: boolean): unknown;
		resume(): unknown;
		pause(): unknown;
		setEncoding?(encoding?: string): unknown;
	};
	stdout: {
		write(
			chunk: any,
			encoding?: string | ((error?: Error) => void),
			callback?: (error?: Error) => void,
		): boolean;
		columns: number;
		rows: number;
		isTTY: boolean;
		on?(event: "error", listener: (error: unknown) => void): unknown;
		removeListener?(event: "error", listener: (
			error: unknown,
		) => void): unknown;
	};
	stderr?: {isTTY?: boolean; write(chunk: string): unknown};
	on(event: ProcessSignal, listener: () => void): unknown;
	removeListener?(event: ProcessSignal, listener: () => void): unknown;
	// For leaving a signal to the app when it listens for one too.
	listeners?(event: ProcessSignal): unknown[];
	exit(code?: number): never;
	exitCode?: number | string | null;
	// For ending a session without a terminal when its parent dies.
	ppid?: number;
	platform?: string;
	kill?(pid: number, signal: string): unknown;
}

// An app that exits without disposing would strand the shell with no
// cursor and the modes set. One exit hook restores every engaged process
// transport. Each process counts its engaged transports, and only the
// last to let go hands its terminal back.
const engagedProcesses = new Map<ProcessLike, Set<PanicState>>();

// Each pop takes a title off the terminal's stack, and one too many takes
// an outer program's, so it is written once for each push.
function takeTitleRestore(state: PanicState): string {
	const reset = state.owed.get("titleStack")?.reset ?? "";
	state.owed.delete("titleStack");
	return reset;
}

function takePanicRestore(states: Iterable<PanicState>): string {
	const owed = new Map<ModeName, string>();
	let pageBelow: number | null = null;
	let titles = "";
	for (const state of states) {
		for (const [name, {reset}] of state.owed) {
			if (!owed.has(name)) {
				owed.set(name, reset);
			}
		}
		owed.set("titleStack", (titles += takeTitleRestore(state)));
		pageBelow ??= state.pageBelow;
		state.pageBelow = null;
	}
	let restore = "";
	for (const name of MODE_RESTORE_ORDER) {
		const {panic, reset}: Mode = MODE_SPELLINGS[name];
		restore +=
			owed.get(name) ??
			(typeof panic === "string"
				? panic
				: panic && typeof reset === "string" ? reset : "");
		// The alternate screen keeps kitty flags of its own, so they are
		// given back again on the screen it was left for.
		if (name === "altScreen") {
			restore += owed.get("kittyKeys") ?? "";
		}
	}
	if (pageBelow !== null) {
		restore += (pageBelow > 0 ? `\x1b[${pageBelow}B` : "") + "\r\n";
	}
	return restore;
}

const ownSignalListeners = new WeakSet<object>();
let exitHookInstalled = false;

function restoreEngagedProcesses(): void {
	for (const [proc, styles] of engagedProcesses) {
		if (proc.stdout.isTTY !== true) {
			continue;
		}
		try {
			proc.stdout.write(takePanicRestore(styles));
		} catch (_err) {
			// The stream may already be gone.
		}
	}
	engagedProcesses.clear();
}

function installCursorRestoreOnExit(): void {
	if (exitHookInstalled) {
		return;
	}
	exitHookInstalled = true;
	process.on("exit", restoreEngagedProcesses);
	// An exception nothing handles ends the process. Bun prints it before
	// the exit hook runs, so the restore goes first here, or the error is printed on the alternate screen and lost with
	// it. Only watching, this changes nothing about whether the process
	// dies.
	process.on("uncaughtExceptionMonitor", () => {
		if (process.listenerCount("uncaughtException") === 0) {
			restoreEngagedProcesses();
		}
	});
}

const ORPHAN_CHECK = 1000;

// Without a terminal, a session has no hangup to end it when the process
// that started it dies. That process's death shows as a new parent, which
// is watched for, leaving stdin to the app.
function watchForOrphaning(proc: ProcessLike, close: () => void): () => void {
	const parent = proc.ppid;
	if (parent === undefined) {
		return () => {};
	}
	const watch = setInterval(() => {
		if (proc.ppid !== parent) {
			clearInterval(watch);
			close();
		}
	}, ORPHAN_CHECK);
	(watch as {unref?(): void}).unref?.();
	return () => clearInterval(watch);
}

// How soon after SIGTSTP a process that was not stopped looks again, and
// how late that look may be while still finding it never stopped.
const STOP_CHECK = 50;
const STOP_GRACE = 1000;

// The size a terminal that reports none is taken to have, as a VT100's.
const DEFAULT_COLS = 80;
export const DEFAULT_ROWS = 24;

// The terminal's size, each time SIGWINCH says it changed.
function watchResizes(proc: ProcessLike): ReadableStream<TerminalSize> {
	let resizeListener: (() => void) | null = null;
	return new ReadableStream<TerminalSize>(
		{
			pull: (controller) => {
				if (resizeListener) {
					return;
				}
				resizeListener = () => {
					controller.enqueue({
						cols: proc.stdout.columns || DEFAULT_COLS,
						rows: proc.stdout.rows || DEFAULT_ROWS,
					});
				};
				proc.on("SIGWINCH", resizeListener);
			},
			cancel: () => {
				if (resizeListener) {
					proc.removeListener?.("SIGWINCH", resizeListener);
					resizeListener = null;
				}
			},
		},
		{highWaterMark: 0},
	);
}

// Job control stops a job with SIGTSTP, which raw mode keeps the
// terminal from sending, so the process sends it to its process
// group, as the terminal would. A launcher that runs it as a child
// and waits on it stops too, and the shell sees the job stop.
// Windows has no such signal.
function createSuspend(
	proc: ProcessLike,
	isEngaged: () => boolean,
): (() => Promise<void>) | undefined {
	if (
		proc.kill === undefined || (proc.platform ?? process.platform) === "win32"
	) {
		return undefined;
	}
	return () => new Promise<void>((resolve) => {
		const stdin = proc.stdin;
		if (!isEngaged() || stdin === undefined) {
			resolve();
			return;
		}
		stdin.setRawMode?.(false);
		stdin.pause();
		// The timer holds the process open while it waits, as paused
		// stdin no longer does. A process the signal did not stop,
		// as the kernel discards it for a session leader, finds the
		// timer on time, and goes on.
		const sent = performanceNow();
		let continued = false;
		const onContinue = () => {
			continued = true;
			proc.removeListener?.("SIGCONT", onContinue);
			stdin.setRawMode?.(true);
			stdin.resume();
			resolve();
		};
		const watch = setInterval(() => {
			if (!continued && performanceNow() - sent < STOP_GRACE) {
				onContinue();
			}
			if (continued) {
				clearInterval(watch);
			}
		}, STOP_CHECK);
		proc.on("SIGCONT", onContinue);
		proc.kill!(0, "SIGTSTP");
	});
}

/**
 * Inert until the first read of `readable` engages raw mode and the
 * listeners. Cancelling it hands the tty back.
 */
export function transportFromProcess(
	proc: ProcessLike = process as unknown as ProcessLike,
	// The global process sits below a shell. A mock or relay owns its
	// screen.
	options: {sharesScreen?: boolean} = {},
): TerminalTransport {
	const sharesScreen =
		options.sharesScreen ?? proc === (process as unknown as ProcessLike);
	let closedResolve!: (info: TerminalCloseInfo) => void;
	const closed = new Promise<TerminalCloseInfo>((resolve) => {
		closedResolve = resolve;
	});

	const panicState: PanicState = {
		owed: new Map(),
		pageBelow: null,
		ended: false,
	};

	// A stream that fails (EPIPE when the reading end of a pipe has gone,
	// EIO when the terminal has) is a terminal that is gone. The session
	// closes as when its input ends, instead of crashing or hanging. This
	// holds from the session's first read until it ends. Its last bytes
	// failing to be written exits nothing.
	let broken = false;
	let released = false;
	const onBroken = () => {
		if (broken || released || panicState.ended) {
			return;
		}
		broken = true;
		closedResolve({});
		queueTask(() => proc.exit(0));
	};
	let listening = false;
	const listen = () => {
		if (listening) {
			return;
		}
		listening = true;
		proc.stdout.on?.("error", onBroken);
		if (typeof proc.stdin?.on === "function") {
			proc.stdin.on("error", onBroken);
		}
	};
	let writes = 0;
	let lastWrite = Promise.resolve();
	const unlistenOnceWritten = () => {
		const seen = writes;
		void lastWrite.then(() => queueTask(() => {
			if (writes !== seen) {
				unlistenOnceWritten();
				return;
			}
			listening = false;
			proc.stdout.removeListener?.("error", onBroken);
			if (proc.stdin !== undefined) {
				proc.stdin.removeListener?.("error", onBroken);
			}
		}));
	};

	let engaged = false;
	let stopWatching: (() => void) | undefined;
	let dataListener:
		((chunk: string | Uint8Array | ArrayBuffer) => void) | null = null;
	const signalListeners: Array<[ProcessSignal, () => void]> = [];

	const disengage = () => {
		for (const [signal, listener] of signalListeners) {
			proc.removeListener?.(signal, listener);
		}
		signalListeners.length = 0;
		if (!engaged) {
			return;
		}
		engaged = false;
		if (dataListener && proc.stdin) {
			proc.stdin.removeListener?.("data", dataListener);
			dataListener = null;
		}
		const others = engagedProcesses.get(proc);
		others?.delete(panicState);
		if (others !== undefined && others.size > 0) {
			proc.stdout.write(takeTitleRestore(panicState));
			return;
		}
		engagedProcesses.delete(proc);
		// Synchronously. The engine's restores go through the writable's queue,
		// and `dispose(); process.exit()` exits before it flushes. Only a
		// terminal had modes to restore.
		if (proc.stdout.isTTY === true) {
			try {
				proc.stdout.write(takePanicRestore([panicState]));
			} catch (_err) {
				// The terminal is gone, and its modes with it.
			}
		}
		const stdin = proc.stdin;
		if (stdin !== undefined) {
			stdin.setRawMode?.(false);
			stdin.pause();
		}
	};

	const readable = new ReadableStream<string>(
		{
			pull: (controller) => {
				if (engaged) {
					return;
				}
				listen();
				// In raw mode Ctrl-C comes as data, so a SIGINT here is an
				// external kill. Close, then exit once the session has disposed,
				// which prints the page where there is no terminal.
				// A process a signal ends exits with 128 plus the signal's
				// number, as a shell reports it. An app that listens for the
				// signal itself has taken over the exit, as in Node.
				const closeOn = (signal: ProcessSignal, status: number | null) => {
					const listener = () => {
						closedResolve({status: status ?? undefined});
						const others = (proc.listeners?.(signal) ?? []).filter(
							(other) => !ownSignalListeners.has(other as object),
						);
						if (status !== null && others.length === 0) {
							queueTask(() => proc.exit(status));
						}
					};
					ownSignalListeners.add(listener);
					signalListeners.push([signal, listener]);
					proc.on(signal, listener);
				};
				closeOn("SIGINT", 130);
				closeOn("SIGTERM", 143);
				closeOn("SIGHUP", 129);
				if (!proc.stdin?.isTTY) {
					stopWatching ??= watchForOrphaning(proc, () => {
						closedResolve({});
						queueTask(() => proc.exit(0));
					});
					return;
				}
				engaged = true;

				const stdin = proc.stdin;
				stdin.setRawMode?.(true);
				stdin.resume();
				stdin.setEncoding?.("utf8");
				// A streaming decoder keeps a code point split across chunks whole.
				const decoder = new TextDecoder();
				dataListener = (chunk: string | Uint8Array | ArrayBuffer) => {
					controller.enqueue(
						typeof chunk === "string"
							? chunk
							: decoder.decode(chunk, {stream: true}),
					);
				};
				stdin.on("data", dataListener);

				const others = engagedProcesses.get(proc) ?? new Set();
				engagedProcesses.set(proc, others.add(panicState));
				installCursorRestoreOnExit();

				closeOn("exit", null);
			},
			cancel: () => {
				stopWatching?.();
				disengage();
				released = true;
				if (listening) {
					unlistenOnceWritten();
				}
			},
			// The default high-water mark would pull at construction and take
			// the tty before attach().
		},
		{highWaterMark: 0},
	);

	const writable = new WritableStream<string>({
		// Resolved on the write callback, so awaiting a write means the
		// terminal has the bytes.
		write: (chunk) => {
			writes++;
			const written = new Promise<void>((resolve, reject) => {
				proc.stdout.write(chunk, "utf8", (error?: Error) => {
					if (error) {
						reject(error);
					} else {
						resolve();
					}
				});
			});
			lastWrite = written.catch(() => {});
			return written;
		},
	});

	const transport: ProcessTransport = {
		get cols() {
			return proc.stdout.columns || DEFAULT_COLS;
		},
		get rows() {
			return proc.stdout.rows || DEFAULT_ROWS;
		},
		sharesScreen,
		interactive: proc.stdout.isTTY === true,
		[kReadsNoReplies]: proc.stdin?.isTTY !== true,
		[kPanicState]: panicState,
		writeSync(text: string): void {
			try {
				proc.stdout.write(text);
			} catch (_err) {
				// The stream may already be gone.
			}
		},
		// A stderr that is a terminal is the one the frame is on.
		logError(text: string): boolean {
			const stderr = proc.stderr;
			if (stderr === undefined || stderr.isTTY) {
				return false;
			}
			stderr.write(text + "\n");
			return true;
		},
		suspend: createSuspend(proc, () => engaged),
		ready: Promise.resolve(),
		readable,
		writable,
		resizes: watchResizes(proc),
		closed,
		close(info?: TerminalCloseInfo) {
			disengage();
			proc.exit(info?.status || Number(proc.exitCode ?? 0) || 0);
		},
	};
	return transport;
}

// The shape transportFromSSH reads: an ssh2 session, with the channel its
// shell request opens.
export interface SSHSessionLike {
	on(
		event: "pty",
		listener: (
			accept: (() => void) | undefined,
			reject: (() => void) | undefined,
			info: TerminalSize,
		) => void,
	): unknown;
	on(
		event: "window-change",
		listener: (
			accept: (() => void) | undefined,
			reject: (() => void) | undefined,
			info: TerminalSize,
		) => void,
	): unknown;
	on(
		event: "shell",
		listener: (
			accept: () => {
				write(chunk: string, callback: (error?: Error | null) => void): unknown;
				on(
					event: "data",
					listener: (chunk: Uint8Array | string) => void,
				): unknown;
				on(event: "end" | "close", listener: () => void): unknown;
				on(event: "error", listener: (error: unknown) => void): unknown;
				exit(status: number): unknown;
				end(): unknown;
			} | undefined,
			reject: (() => void) | undefined,
		) => void,
	): unknown;
	on(event: "close", listener: () => void): unknown;
}

/**
 * An SSH session as a terminal. It takes the session's pty request for
 * the size, its window changes as resizes, and its shell request for the
 * channel, and is ready once that channel opens. The other requests a
 * session can make, such as exec, are left to the SSH library, which
 * refuses them. The session closes when the client's input ends or the
 * channel closes, and closing it sends the exit status and ends the
 * channel.
 */
export function transportFromSSH(
	session: SSHSessionLike,
	// The client's shell sits above the ssh command, as a local one does
	// above a program, so the document anchors below it.
	options: {sharesScreen?: boolean} = {},
): TerminalTransport {
	let cols = DEFAULT_COLS;
	let rows = DEFAULT_ROWS;
	let channel: {
		write(chunk: string, callback: (error?: Error | null) => void): unknown;
		exit(status: number): unknown;
		end(): unknown;
	} | null = null;
	let onInput: ((chunk: string) => void) | null = null;
	let onResize: ((size: TerminalSize) => void) | null = null;
	let inputEnded = false;
	let pending = 0;
	const finish = (status: number) => {
		if (channel !== null) {
			channel.exit(status);
			channel.end();
			channel = null;
		}
	};

	let closedResolve!: (info: TerminalCloseInfo) => void;
	const closed = new Promise<TerminalCloseInfo>((resolve) => {
		closedResolve = resolve;
	});
	let readyResolve!: () => void;
	const ready = new Promise<void>((resolve) => {
		readyResolve = resolve;
	});
	// A session that closes before its shell opens still lets attach()
	// go on, to find it closed.
	session.on("close", () => {
		closedResolve({});
		readyResolve();
	});

	session.on("pty", (accept, _reject, info) => {
		cols = info.cols || DEFAULT_COLS;
		rows = info.rows || DEFAULT_ROWS;
		accept?.();
	});
	session.on("window-change", (accept, _reject, info) => {
		cols = info.cols || cols;
		rows = info.rows || rows;
		onResize?.({cols, rows});
		accept?.();
	});
	session.on("shell", (accept) => {
		const opened = accept();
		if (opened === undefined) {
			return;
		}
		channel = opened;
		// A streaming decoder keeps a code point split across chunks whole.
		const decoder = new TextDecoder();
		opened.on("data", (chunk) => {
			onInput?.(
				typeof chunk === "string"
					? chunk
					: decoder.decode(chunk, {stream: true}),
			);
		});
		// A client whose input ends, as `ssh host < /dev/null`, or whose
		// connection drops, ends the channel's input. The session closes,
		// and the channel ends once the restores have gone out.
		opened.on("end", () => {
			inputEnded = true;
			closedResolve({});
		});
		opened.on("close", () => closedResolve({}));
		opened.on("error", () => closedResolve({}));
		readyResolve();
	});

	return {
		get cols() {
			return cols;
		},
		get rows() {
			return rows;
		},
		sharesScreen: options.sharesScreen ?? true,
		interactive: true,
		ready,
		readable: new ReadableStream<string>({
			start(controller) {
				onInput = (chunk) => controller.enqueue(chunk);
			},
			async cancel() {
				onInput = null;
				if (!inputEnded) {
					return;
				}
				// The restores are queued behind the writes in flight.
				do {
					await new Promise((resolve) => setTimeout(resolve, 10));
				} while (pending > 0);
				finish(0);
			},
		}),
		writable: new WritableStream<string>({
			// Resolved on the write callback, so awaiting a write means the
			// channel has taken the bytes.
			write: (chunk) => new Promise<void>((resolve, reject) => {
				if (channel === null) {
					resolve();
					return;
				}
				pending++;
				channel.write(chunk, (error) => {
					pending--;
					if (error) {
						reject(error);
					} else {
						resolve();
					}
				});
			}),
		}),
		resizes: new ReadableStream<TerminalSize>({
			start(controller) {
				onResize = (size) => controller.enqueue(size);
			},
			cancel() {
				onResize = null;
			},
		}),
		closed,
		close(info?: TerminalCloseInfo) {
			finish(info?.status ?? 0);
		},
	};
}
