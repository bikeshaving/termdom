import {
	UNCERTAIN_RANGES,
	WIDE_RANGES,
	ZERO_WIDTH_RANGES,
} from "../generated/widthtables.ts";
import {convertArabic} from "./arabicshaper.ts";
import {getEmbeddingLevels, getReorderedString} from "./bidi.ts";

// Bun has a native getStringWidth. Node uses the fallback.
const bun = globalThis.Bun;

/**
 * A copy of a string that shares no memory with it. Slicing and joining may
 * not copy: both can return a view of the string they were given. A trip
 * through JSON is the cheapest copy both engines make.
 */
export function copyString(text: string): string {
	return JSON.parse(JSON.stringify(text)) as string;
}

// The C0 and C1 controls and DEL, which a terminal acts on rather than
// draws.
function isControlByte(code: number): boolean {
	return code < 0x20 || (code >= 0x7f && code < 0xa0);
}

// What no cell or title holds: a control byte, or the line or paragraph
// separator, which some terminals take as a line feed.
export function isUnwritable(code: number): boolean {
	return isControlByte(code) || code === 0x2028 || code === 0x2029;
}

// The characters that reorder the text after them, which can make it read
// as something else.
const BIDI_OVERRIDES = "\\u202a-\\u202e\\u2066-\\u2069";
const SHOWN_AS_CODES = new RegExp(
	`[\\0-\\x08\\x0b-\\x1f\\x7f-\\x9f\\u2028\\u2029${BIDI_OVERRIDES}]`,
	"g",
);
const LEFT_OUT_OF_TITLES = new RegExp(
	`[\\0-\\x1f\\x7f-\\x9f\\u2028\\u2029${BIDI_OVERRIDES}]`,
	"g",
);

// Text with each control but tab and line feed written as its code, such
// as \x1b, so that printing it doesn't make the terminal act.
export function showControlBytes(text: string): string {
	return text.replace(SHOWN_AS_CODES, (control) => {
		const code = control.charCodeAt(0).toString(16);
		return code.length > 2 ? `\\u${code}` : `\\x${code.padStart(2, "0")}`;
	});
}

// A title for the terminal's window, without the controls a cell rejects.
export function cleanTitle(text: string): string {
	return text.replace(LEFT_OUT_OF_TITLES, "");
}

// A regular expression literal is a new object each time it runs, so the
// ones these run for every token and name are made once.
const ASCII_WHITESPACE_ENDS = /^[\t\n\f\r ]+|[\t\n\f\r ]+$/g;
const ASCII_WHITESPACE_RUN = /[\t\n\f\r ]+/;
export const ASCII_WHITESPACE = /[\t\n\f\r ]/;

// HTML's ASCII whitespace: tab, line feed, form feed, carriage return and
// space, and never the other spaces Unicode has.
export function trimASCIIWhitespace(value: string): string {
	return value.replace(ASCII_WHITESPACE_ENDS, "");
}

export function splitOnASCIIWhitespace(value: string): string[] {
	const trimmed = trimASCIIWhitespace(value);
	return trimmed === "" ? [] : trimmed.split(ASCII_WHITESPACE_RUN);
}

// What HTML and CSS case-fold with. Never the locale.
export function toASCIILowercase(value: string): string {
	let upper = false;
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code > 127) {
			return upper || /[A-Z]/.test(value)
				? value.replace(/[A-Z]/g, (character) =>
					String.fromCharCode(character.charCodeAt(0) + 32))
				: value;
		}
		if (code >= 65 && code <= 90) {
			upper = true;
		}
	}
	// On ASCII text, toLowerCase folds A-Z and nothing else.
	return upper ? value.toLowerCase() : value;
}

// Constructing a segmenter is expensive; the whole engine shares this one.
export const graphemeSegmenter =
	new Intl.Segmenter("en", {granularity: "grapheme"});

// Marks, format characters and the line separators are what
// Bun.stringWidth gets wrong.
const COMBINING = /[\p{M}\p{Cf}\u2028\u2029]/u;

// Two generations. A hit in the young one moves nothing. When it fills
// it becomes the old one and the previous old generation is dropped. At
// most twice the limit is ever held.
class LRUCache<TKey, TValue> {
	declare limit: number;
	declare map: Map<TKey, TValue>;
	declare old: Map<TKey, TValue>;

	constructor(limit: number) {
		if (limit <= 0) {
			throw new TypeError("limit must be positive");
		}
		this.limit = limit;
		this.map = new Map();
		this.old = new Map();
	}

	get(key: TKey): TValue | undefined {
		const val = this.map.get(key);
		if (val !== undefined || this.map.has(key)) {
			return val;
		}
		if (this.old.has(key)) {
			const promoted = this.old.get(key)!;
			this.old.delete(key);
			this.set(key, promoted);
			return promoted;
		}
		return undefined;
	}

	set(key: TKey, val: TValue): void {
		if (!this.map.has(key) && this.map.size >= this.limit) {
			this.old = this.map;
			this.map = new Map();
		}
		this.map.set(key, val);
	}

	clear(): void {
		this.map.clear();
		this.old.clear();
	}
}

export const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

// Bounded, so a stream of unique strings (a logger) cannot grow it.
const widthCache = new LRUCache<string, number>(2 ** 14);

const graphemeCache = new LRUCache<string, string[]>(2 ** 12);

// The same array for the same short text, so a caller must not change it.
export function getGraphemes(text: string): string[] {
	let graphemes = graphemeCache.get(text);
	if (graphemes === undefined) {
		graphemes = Array.from(graphemeSegmenter.segment(text), (s) => s.segment);
		if (text.length <= 256) {
			graphemeCache.set(text, graphemes);
		}
	}
	return graphemes;
}

// Whether a glyph is one cell of text or two of emoji is what terminals
// disagree about.
const DEFAULT_EMOJI = /\p{Emoji_Presentation}/u;

// The property's two bands, with the CJK and Hangul blocks between them
// holding none of it. Two compares keep a screenful of ideographs off
// the regex.
const DEFAULT_EMOJI_LOW = 0x231a;
const DEFAULT_EMOJI_BMP_HIGH = 0x2b55;
const DEFAULT_EMOJI_ASTRAL_LOW = 0x1f004;
const DEFAULT_EMOJI_HIGH = 0x1faf8;

// Whether terminals disagree about this cluster's advance: any sequence
// (selectors, ZWJ, flags, modifiers, marks), East Asian Ambiguous
// outside the scripts not in doubt, default emoji presentation, and
// Arabic presentation forms, which a ligating terminal advances
// differently. Runs once per painted cell and allocates nothing.
export function isWidthUncertain(cluster: string): boolean {
	const code = cluster.codePointAt(0)!;
	if (cluster.length !== (code > 0xffff ? 2 : 1)) {
		return true;
	}
	if (code < 0xa1) {
		return false;
	}
	if (inRanges(code, UNCERTAIN_RANGES)) {
		return true;
	}
	if (code >= 0xfb50 && code <= 0xfdff) {
		return true;
	}
	if (code >= 0xfe70 && code <= 0xfeff) {
		return true;
	}
	if (code < DEFAULT_EMOJI_LOW || code > DEFAULT_EMOJI_HIGH) {
		return false;
	}
	if (code > DEFAULT_EMOJI_BMP_HIGH && code < DEFAULT_EMOJI_ASTRAL_LOW) {
		return false;
	}
	return DEFAULT_EMOJI.test(cluster);
}

// The width the tables give. What a terminal draws is ClusterWidths' to
// say. Bun.stringWidth charges a cell per code point, so "שָׁלוֹם" measures 7
// instead of 4. It is used only where no mark can be. An escape sequence
// in text is drawn without its ESC, so the rest of it counts.
export function getStringWidth(str: string): number {
	if (PRINTABLE_ASCII.test(str)) {
		return str.length;
	}

	const cached = widthCache.get(str);
	if (cached !== undefined) {
		return cached;
	}

	const width = bun !== undefined && !COMBINING.test(str)
		// eslint-disable-next-line acrocase/acrocase -- Bun's own option name
		? bun.stringWidth(str, {countAnsiEscapeCodes: true})
		: getStringWidthFallback(str);
	widthCache.set(str, width);
	return width;
}

// Must agree with Bun.stringWidth wherever Bun is still consulted, or
// text misrenders on Node only.
function getStringWidthFallback(str: string): number {
	let width = 0;
	for (const {segment} of graphemeSegmenter.segment(str)) {
		width += getGraphemeWidth(segment);
	}
	return width;
}

// Mc marks advance, unlike Mn and Me: Devanagari's vowel signs. So do
// Thai and Lao SARA AM, which are letters that join the cluster before.
const SPACING_MARK = /[\p{Mc}\u0e33\u0eb3]/gu;

function getGraphemeWidth(cluster: string): number {
	const code = cluster.codePointAt(0)!;

	if (isUnwritable(code)) {
		return 0;
	}

	// U+FE0F after a base asks for emoji presentation: two cells. A digit, #
	// or * has one only as a keycap. Checked after the base, so a cluster led
	// by a bare U+FE0F does not promote itself.
	if (
		cluster.indexOf("\uFE0F") > 0 &&
		(code >= 0x80 || cluster.endsWith("\u20E3"))
	) {
		return 2;
	}

	if (inRanges(code, ZERO_WIDTH_RANGES)) {
		return 0;
	}

	// A regional-indicator pair is a flag. A lone one is a narrow letter.
	if (code >= 0x1f1e6 && code <= 0x1f1ff) {
		return Array.from(cluster).length > 1 ? 2 : 1;
	}

	const base = inRanges(code, WIDE_RANGES) ? 2 : 1;

	// Every spacing mark after the base adds a cell: "का" occupies two.
	// After the base only, or a lone spacing mark is charged twice.
	const rest = cluster.slice(String.fromCodePoint(code).length);
	if (!rest) {
		return base;
	}
	SPACING_MARK.lastIndex = 0;
	let spacing = 0;
	while (SPACING_MARK.exec(rest) !== null) {
		spacing++;
	}
	return base + spacing;
}

/**
 * How wide one terminal draws text: as the tables say, except for the
 * clusters it was measured drawing otherwise (Terminal.app advances ☀️ one
 * cell and ⛅️ two, and no rule separates them).
 */
export class ClusterWidths {
	// Only the advances that disagree with the tables. Each is written once,
	// so the size tells whether any was added.
	advances: Map<string, number>;
	measured: LRUCache<string, number>;

	constructor() {
		this.advances = new Map();
		this.measured = new LRUCache(2 ** 14);
	}

	measure(text: string): number {
		if (this.advances.size === 0 || PRINTABLE_ASCII.test(text)) {
			return getStringWidth(text);
		}
		let width = this.measured.get(text);
		if (width === undefined) {
			width = 0;
			for (const {segment} of graphemeSegmenter.segment(text)) {
				width += this.advances.get(segment) ?? getGraphemeWidth(segment);
			}
			this.measured.set(text, width);
		}
		return width;
	}

	// A cluster's whole width lands on its last code unit and the rest get
	// zero, so a cumulative array can answer any range at cluster
	// boundaries.
	measureClusters(text: string, out: Float64Array, offset: number): void {
		if (PRINTABLE_ASCII.test(text)) {
			for (let i = 0; i < text.length; i++) {
				out[offset + i] = 1;
			}
			return;
		}

		for (const {index, segment} of graphemeSegmenter.segment(text)) {
			out[offset + index + segment.length - 1] =
				this.advances.get(segment) ?? getGraphemeWidth(segment);
		}
	}

	/** Keeps the first advance reported, and returns whether it is news. */
	record(cluster: string, advance: number): boolean {
		if (this.advances.has(cluster) || advance === getGraphemeWidth(cluster)) {
			return false;
		}
		this.advances.set(cluster, advance);
		this.measured.clear();
		return true;
	}
}

/** The tables alone, for cells no terminal has measured. */
export const TABLE_WIDTHS = new ClusterWidths();

// For caret motion and deletion. A step snaps to a cluster boundary, so
// Backspace deletes a whole emoji.
function getGraphemeBoundaries(value: string): number[] {
	const boundaries = [0];
	for (const {index, segment} of graphemeSegmenter.segment(value)) {
		boundaries.push(index + segment.length);
	}
	return boundaries;
}

export function getNextGraphemeBoundary(value: string, index: number): number {
	for (const boundary of getGraphemeBoundaries(value)) {
		if (boundary > index) {
			return boundary;
		}
	}
	return value.length;
}

export function getPreviousGraphemeBoundary(
	value: string,
	index: number,
): number {
	let previous = 0;
	for (const boundary of getGraphemeBoundaries(value)) {
		if (boundary >= index) {
			break;
		}
		previous = boundary;
	}
	return previous;
}

function inRanges(
	code: number,
	ranges: ReadonlyArray<readonly [number, number]>,
): boolean {
	let low = 0;
	let high = ranges.length - 1;
	while (low <= high) {
		const mid = (low + high) >> 1;
		const [start, end] = ranges[mid];
		if (code < start) {
			high = mid - 1;
		} else if (code > end) {
			low = mid + 1;
		} else {
			return true;
		}
	}
	return false;
}

// Terminals mostly do not implement UAX #9, and one that does reorders
// a line as it arrives, which a diff of single cells cannot survive, so
// cells go out in visual order (see negotiateBidi). bidi.ts is UAX #9
// through L2. arabicshaper.ts picks the contextual letterforms
// reordering alone would leave isolated.

// Escapes, not literals. U+FEFF looks like stray whitespace in an
// editor.
const ARABIC =
	/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// The blocks whose code points default to R or AL, which hold each R
// and AL character, and the right-to-left mark, embedding, override and
// isolate.
const RTL_SCRIPT =
	/[\u0590-\u08FF\u200F\u202B\u202E\u2067\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

export function hasRTL(text: string): boolean {
	return RTL_SCRIPT.test(text);
}

// UAX #9 P2/P3: the first strong character decides.
export function getParagraphDirection(text: string): "ltr" | "rtl" {
	if (!hasRTL(text)) {
		return "ltr";
	}
	const {paragraphs} = getEmbeddingLevels(text);
	return paragraphs[0] && paragraphs[0].level % 2 === 1 ? "rtl" : "ltr";
}

// Shaping is not length-preserving (lam-alef becomes one code point),
// so it runs here on the painted line, never on the measured text. A
// gap beats a wrong caret.
export function toVisualOrder(text: string, base: "ltr" | "rtl"): string {
	if (!text || !hasRTL(text)) {
		return text;
	}

	// Shape in reading order, or a lam is never seen followed by an alef.
	const shaped = ARABIC.test(text) ? convertArabic(text) : text;

	// L2 and L4. A terminal will not mirror a glyph, so the code point
	// changes.
	return getReorderedString(shaped, getEmbeddingLevels(shaped, base));
}
