import {
	UNCERTAIN_RANGES,
	WIDE_RANGES,
	ZERO_WIDTH_RANGES,
} from "../generated/widthtables.ts";
import {convertArabic} from "./arabicshaper.ts";
import {getEmbeddingLevels, getReorderedString} from "./bidi.ts";

// Bun has a native getStringWidth. Node and Deno use the fallback.
const bun = globalThis.Bun;

// The C0 and C1 controls and DEL, which a terminal acts on rather than
// draws.
export function isControlByte(code: number): boolean {
	return code < 0x20 || (code >= 0x7f && code < 0xa0);
}

// What no cell or title holds: a control byte, or the line or paragraph
// separator, which some terminals take as a line feed.
export function isUnwritable(code: number): boolean {
	return isControlByte(code) || code === 0x2028 || code === 0x2029;
}

// Text with each control byte but tab and line feed written as its code,
// such as \x1b, so that printing it doesn't make the terminal act.
export function showControlBytes(text: string): string {
	return text.replace(/[\0-\x08\x0b-\x1f\x7f-\x9f]/g, (control) =>
		`\\x${control.charCodeAt(0).toString(16).padStart(2, "0")}`,
	);
}

// A regular expression literal is a new object each time it runs, so the
// ones these run for every token and name are made once.
const ASCII_WHITESPACE_ENDS = /^[\t\n\f\r ]+|[\t\n\f\r ]+$/g;
export const ASCII_WHITESPACE_RUN = /[\t\n\f\r ]+/;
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

// Advances the attached terminal reported that disagree with the tables
// (Terminal.app advances ☀️ one cell and ⛅️ two, and no rule separates
// them). Not a cache: a measurement of the one terminal, written once,
// never stale.
const clusterAdvances = new Map<string, number>();
// Counts the ledger's changes, so a layout that measured by an older one
// knows to measure again.
let clusterAdvancesRevision = 0;

export function getClusterAdvancesRevision(): number {
	return clusterAdvancesRevision;
}

// Returns whether the ledger changed. The first reading is kept, and
// agreement with the tables is not stored.
export function recordClusterAdvance(
	cluster: string,
	advance: number,
): boolean {
	if (clusterAdvances.has(cluster) || advance === getGraphemeWidth(cluster)) {
		return false;
	}

	clusterAdvances.set(cluster, advance);
	clusterAdvancesRevision++;
	widthCache.clear();
	return true;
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

// Bun.stringWidth charges a cell per code point, so "שָׁלוֹם" measures 7
// instead of 4. It is used only where no mark can be.
export function getStringWidth(str: string): number {
	if (PRINTABLE_ASCII.test(str)) {
		return str.length;
	}

	const cached = widthCache.get(str);
	if (cached !== undefined) {
		return cached;
	}

	// Bun knows the tables, not the ledger.
	const width =
		bun !== undefined &&
		clusterAdvances.size === 0 &&
		!COMBINING.test(str)
			? bun.stringWidth(str)
			: getStringWidthFallback(str);
	widthCache.set(str, width);
	return width;
}

// A cluster's whole width lands on its last code unit and the rest get
// zero, so a cumulative array can answer any range at cluster
// boundaries.
export function writeClusterWidths(
	str: string,
	out: Float64Array,
	offset: number,
): void {
	if (PRINTABLE_ASCII.test(str)) {
		for (let i = 0; i < str.length; i++) {
			out[offset + i] = 1;
		}
		return;
	}

	for (const {index, segment} of graphemeSegmenter.segment(str)) {
		out[offset + index + segment.length - 1] = getGraphemeWidth(segment);
	}
}

// Must agree with Bun.stringWidth wherever Bun is still consulted, or
// text misrenders on Node and Deno only.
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
	if (clusterAdvances.size !== 0) {
		const measured = clusterAdvances.get(cluster);
		if (measured !== undefined) {
			return measured;
		}
	}

	const code = cluster.codePointAt(0)!;

	if (isUnwritable(code)) {
		return 0;
	}

	// U+FE0F after a non-ASCII base asks for emoji presentation: two cells.
	// Checked after the base, so a cluster led by a bare U+FE0F does not
	// promote itself.
	if (code >= 0x80 && cluster.indexOf("\uFE0F") > 0) {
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
