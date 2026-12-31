import {
	CSS_COLOR_PROPERTIES,
	CSS_EASING_KEYWORDS,
	CSS_GENERIC_FAMILIES,
	CSS_INHERITED_PROPERTIES,
	CSS_INITIAL_VALUES,
	CSS_LINE_STYLES,
	CSS_NAMED_COLORS,
	CSS_PROPERTIES,
	CSS_RESET_ONLY_LONGHANDS,
	CSS_SHORTHANDS,
} from "../generated/cssproperties.ts";
import type {CompiledSelector} from "./cssselectors.ts";
import * as CSSTree from "./csstree.ts";
import {resolveLengthMath} from "./layoutsolver.ts";
import {toASCIILowercase} from "./text.ts";

// A regular expression literal is a new object each time it runs, so the
// ones that run for every value are made once.
export const WHITESPACE_RUN = /\s+/;
const HEX_DIGITS = /^[0-9a-f]+$/;
const COLOR_FUNCTION = /^(rgba?|hsla?)\(\s*(.*?)\s*\)$/;
const MODEL_FUNCTION =
	/^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(\s*(.*?)\s*\)$/s;
const RELATIVE_ARGUMENTS = /^from\s/;
const SUBSTITUTION_FUNCTION = /\b(?:var|env|attr)\(/i;

type Unit = "undefined" | "cell" | "percent" | "auto";

/**
 * A length as the layout solver stores it. NaN is the number for
 * `undefined` and `auto`, whose unit carries the whole meaning.
 */
export interface Value {
	unit: Unit;
	value: number;

	/** On a percent: the expression that takes the basis instead. */
	math?: LengthMath;
}

/**
 * A calc(), min(), max() or clamp() that still holds a percentage, so
 * it waits for a basis. Lengths are px until a caller scales them.
 */
export type LengthMath =
	{type: "linear"; length: number; percent: number} |
	{type: "sum" | "min" | "max"; terms: LengthMath[]} |
	{type: "scale"; term: LengthMath; factor: number};

const CSS_WIDE_KEYWORDS = new Set([
	"inherit",
	"initial",
	"revert",
	"revert-layer",
	"unset",
]);

export function isCSSWideKeyword(value: string): boolean {
	return CSS_WIDE_KEYWORDS.has(value);
}

const WHITESPACE = new Set([" ", "\t", "\n", "\r", "\f"]);

const LINE_STYLES = new Set(CSS_LINE_STYLES);

const EASING_KEYWORDS = new Set(CSS_EASING_KEYWORDS);

// A value's parse, and its top-level nodes, which hold their offsets in
// the value's text.
interface ParsedValue {
	root: CSSTree.CSSTreeNode;
	nodes: CSSTree.ValueNode[];
}

// Value parsing runs during style computation, and a document re-reads
// the same handful of values many times, so each value is parsed once.
const parsedValues = new Map<string, ParsedValue | null>();

function getParsedValue(value: string): ParsedValue | null {
	let parsed = parsedValues.get(value);
	if (parsed === undefined) {
		try {
			const root = CSSTree.parse(value, {context: "value", positions: true});
			const {children} = root as unknown as CSSTree.ValueNode;
			parsed = {root, nodes: children ? children.toArray() : []};
		} catch (_err) {
			parsed = null;
		}
		if (parsedValues.size > 1024) {
			parsedValues.clear();
		}
		parsedValues.set(value, parsed);
	}
	return parsed;
}

/** A value's top-level nodes, or null if css-tree cannot parse the text. */
export function getCSSValueChildren(value: string): CSSTree.ValueNode[] | null {
	return getParsedValue(value)?.nodes ?? null;
}

function getSingleValueNode(value: string): CSSTree.ValueNode | undefined {
	const nodes = getCSSValueChildren(value);
	return nodes && nodes.length === 1 ? nodes[0] : undefined;
}

function getFunctionArguments(node: CSSTree.ValueNode): CSSTree.ValueNode[] {
	return (node.children?.toArray() ?? []).filter(
		(child) => child.type !== "Operator",
	);
}

function getCSSTimeMs(token: string): number | null {
	const node = getSingleValueNode(token.trim());
	if (!node || node.type !== "Dimension") {
		return null;
	}
	const unit = toASCIILowercase(node.unit ?? "");
	if (unit !== "s" && unit !== "ms") {
		return null;
	}
	const number = parseFloat(node.value ?? "");
	if (!Number.isFinite(number)) {
		return null;
	}
	return unit === "ms" ? number : number * 1000;
}

// Whitespace inside parentheses separates a function's own arguments,
// not components.
export function splitComponents(value: string): string[] {
	return splitTopLevel(value, " \t\n\r\f");
}

export function splitCommaList(value: string): string[] {
	return splitTopLevel(value, ",");
}

// The parts between separators outside parentheses and strings.
function splitTopLevel(value: string, separators: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	let quote = "";
	for (let i = 0; i < value.length; i++) {
		const char = value[i];
		if (char === "\\") {
			i++;
		} else if (quote !== "") {
			if (char === quote) {
				quote = "";
			}
		} else if (char === '"' || char === "'") {
			quote = char;
		} else if (char === "(") {
			depth++;
		} else if (char === ")") {
			depth--;
		} else if (depth === 0 && separators.includes(char)) {
			const part = value.slice(start, i).trim();
			if (part) {
				parts.push(part);
			}
			start = i + 1;
		}
	}
	const last = value.slice(start).trim();
	if (depth === 0 && last) {
		parts.push(last);
	}
	return parts;
}

/** The functions a value lists, each with its arguments as written. */
export function parseFunctionList(
	value: string,
): Array<{name: string; args: string[]}> {
	const functions: Array<{name: string; args: string[]}> = [];
	for (const {type, name, loc} of getCSSValueChildren(value) ?? []) {
		if (type === "Function" && name && loc) {
			const text = value.slice(loc.start.offset, loc.end.offset);
			functions.push({
				name: toASCIILowercase(name),
				args: splitCommaList(
					text.slice(name.length + 1, text.endsWith(")") ? -1 : undefined),
				),
			});
		}
	}
	return functions;
}

// A declared value in its CSSOM spelling. The property's grammar decides
// the details: a custom property keeps every number as written, a family
// name written as identifiers drops its quotes, and a counter() naming
// the default style drops the argument.
export function serializeCSSValue(input: string, property = ""): string {
	const custom = property.startsWith("--");
	// Kept as parts with the last character apart: asking a string built
	// by appending for its end makes V8 flatten it, every token.
	const parts: string[] = [];
	let last = "";
	// The token, spaced from what is before it where whitespace stood
	// between them or a comma ends it.
	const append = (space: boolean, token: string): void => {
		if (last === "," || (space && last !== "" && last !== "(")) {
			parts.push(" ");
		}
		parts.push(token);
		if (token !== "") {
			last = token[token.length - 1];
		}
	};
	let space = false;

	for (let i = 0; i < input.length; i++) {
		const character = input[i];
		if (WHITESPACE.has(character)) {
			space = last !== "";
			continue;
		}
		if (character === "/" && input[i + 1] === "*") {
			const end = input.indexOf("*/", i + 2);
			i = end === -1 ? input.length : end + 1;
			space = last !== "";
			continue;
		}
		if (character === '"' || character === "'") {
			const end = endOfString(input, i);
			append(
				space,
				serializeCSSString(unescapeCSSString(input.slice(i + 1, end))),
			);
			space = false;
			i = end;
			continue;
		}
		if (character === "," || character === ")") {
			parts.push(character);
			last = character;
			space = false;
			continue;
		}
		if (startsNumber(input, i)) {
			const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(
				input.slice(i),
			)![0];
			i += number.length;
			const unit = /^(?:%|[a-zA-Z\u0080-\uFFFF]+)/.exec(input.slice(i))?.[0];
			if (unit) {
				i += unit.length;
			}
			append(
				space,
				(custom ? number : serializeCSSNumber(number)) +
				(unit === "%" ? "%" : toASCIILowercase(unit ?? "")),
			);
			space = false;
			i--;
			continue;
		}
		if (startsIdentifier(input, i)) {
			const name = /^[a-zA-Z0-9_\u0080-\uFFFF\\-]+/.exec(input.slice(i))![0];
			i += name.length;
			// A url() token's body is not an identifier list. It runs to the
			// closing parenthesis, quoted or not, and serializes quoted.
			if (toASCIILowercase(name) === "url" && input[i] === "(") {
				const end = input.indexOf(")", i);
				const body = input.slice(i + 1, end === -1 ? input.length : end).trim();
				const url = body.startsWith('"') || body.startsWith("'")
					? unescapeCSSString(body.slice(1, -1))
					: unescapeCSSString(body);
				append(space, `url(${serializeCSSString(url)})`);
				space = false;
				i = end === -1 ? input.length : end;
				continue;
			}
			append(space, name);
			space = false;
			i--;
			continue;
		}
		if (character === "#") {
			const name = /^#[a-zA-Z0-9_\u0080-\uFFFF\\-]*/.exec(input.slice(i))![0];
			append(space, name);
			space = false;
			i += name.length - 1;
			continue;
		}
		append(space, character);
		space = false;
	}
	const out = parts.join("");
	return custom ? out : canonicalizeValue(property, out);
}

// "Twisty Tie" and Twisty Tie are the same family. The identifier
// spelling is canonical, so a string that spells a valid identifier
// sequence loses its quotes.
const FAMILY_IDENTIFIERS =
	/^[a-zA-Z_\u0080-\uffff-][\w\u0080-\uffff-]*(?: [a-zA-Z_\u0080-\uffff-][\w\u0080-\uffff-]*)*$/;

const FAMILY_PROPERTIES = new Set(["font", "font-family", "voice-family"]);

// Quoted, each of these names a family with that name. The quotes are
// what distinguish it, so they are kept. `default` is reserved by
// css-fonts-4 §2.1 alongside the generic families.
const RESERVED_FAMILY_NAMES = new Set([...CSS_GENERIC_FAMILIES, "default"]);

const DEFAULT_COUNTER_STYLE = "decimal";

// css-backgrounds-3 §3.4: the one-keyword spellings of a repeat pair.
const REPEAT_PAIRS: Record<string, string> = {
	"repeat no-repeat": "repeat-x",
	"no-repeat repeat": "repeat-y",
	"repeat repeat": "repeat",
	"space space": "space",
	"round round": "round",
	"no-repeat no-repeat": "no-repeat",
};

const COUNTER_CALL = /\b(counters?)\(([^()]*)\)/gi;

function canonicalizeValue(property: string, value: string): string {
	let out = value;
	if (isColorProperty(property)) {
		return canonicalizeColor(out);
	}
	if (property === "background-repeat" || property === "mask-repeat") {
		out = splitCommaList(out)
			.map((layer) => REPEAT_PAIRS[toASCIILowercase(layer)] ?? layer)
			.join(", ");
	}
	if (FAMILY_PROPERTIES.has(property)) {
		out = out.replace(/"((?:[^"\\]|\\.)*)"/g, (quoted, body: string) => {
			const name = unescapeCSSString(body);
			const lower = toASCIILowercase(name);
			return FAMILY_IDENTIFIERS.test(name) &&
				!CSS_WIDE_KEYWORDS.has(lower) &&
				!RESERVED_FAMILY_NAMES.has(lower)
				? name
				: quoted;
		});
	}
	// `counter(name, decimal)` counts the same as `counter(name)`, and
	// CSSOM writes the shorter form.
	return /counter/i.test(out) ? out.replace(COUNTER_CALL, shortenCounter) : out;
}

function shortenCounter(whole: string, name: string, args: string): string {
	const parts = args.split(",");
	const wanted = toASCIILowercase(name) === "counters" ? 3 : 2;
	if (parts.length !== wanted) {
		return whole;
	}
	if (toASCIILowercase(parts[wanted - 1].trim()) !== DEFAULT_COUNTER_STYLE) {
		return whole;
	}
	let kept = parts[0].trim();
	for (let index = 1; index < wanted - 1; index++) {
		kept += `, ${parts[index].trim()}`;
	}
	return `${name}(${kept})`;
}

function endOfString(input: string, start: number): number {
	const quote = input[start];
	for (let i = start + 1; i < input.length; i++) {
		if (input[i] === "\\") {
			i++;
		} else if (input[i] === quote) {
			return i;
		}
	}
	return input.length;
}

// css-syntax-3 §4.3.7: a backslash and up to six hex digits are that code
// point, one white space after them ends the escape and is dropped, and
// zero, a surrogate or past the last code point is U+FFFD. A backslash
// before a newline continues the line, and before anything else stands
// for it.
/** The URL a url() names, as written. Null for another value. */
export function parseURL(value: string): string | null {
	const match = /^url\(\s*([\s\S]*?)\s*\)$/i.exec(value.trim());
	if (match === null) {
		return null;
	}
	const body = match[1];
	return unescapeCSSString(/^["']/.test(body) ? body.slice(1, -1) : body);
}

function unescapeCSSString(text: string): string {
	return text.replace(
		/\\(?:([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?|(\r\n|[\n\r\f])|([\s\S])|$)/g,
		(_whole, hex: string | undefined, _newline, other: string | undefined) => {
			if (hex !== undefined) {
				const code = parseInt(hex, 16);
				return code === 0 ||
					(code >= 0xd800 && code <= 0xdfff) ||
						code > 0x10ffff
					? "\ufffd"
					: String.fromCodePoint(code);
			}
			return other ?? "";
		},
	);
}

function startsNumber(input: string, index: number): boolean {
	const rest = input.slice(index, index + 3);
	return /^[+-]?(\d|\.\d)/.test(rest);
}

function startsIdentifier(input: string, index: number): boolean {
	return /^[a-zA-Z_\u0080-\uFFFF\\-]/.test(input[index]);
}

// CSSOM: the shortest form that round-trips, with no leading + and no
// negative zero.
function serializeCSSNumber(text: string): string {
	const value = Number(text);
	if (!Number.isFinite(value)) {
		return text;
	}
	if (Object.is(value, -0)) {
		return "0";
	}
	const out = String(value);
	return out.includes("e") ? expandExponential(out) : out;
}

// CSS has no scientific notation, so 1e24 is written with its zeros.
function expandExponential(text: string): string {
	const parts = /^([+-]?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(text);
	if (!parts) {
		return text;
	}
	const [, sign, whole, fraction = "", exponentText] = parts;
	const exponent = Number(exponentText);
	const digits = whole + fraction;
	const point = whole.length + exponent;
	if (point <= 0) {
		return `${sign}0.${"0".repeat(-point)}${digits}`;
	}
	if (point >= digits.length) {
		return `${sign}${digits}${"0".repeat(point - digits.length)}`;
	}
	return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

export function serializeCSSString(text: string): string {
	return `"${text.replace(/[\\"]/g, "\\$&")}"`;
}

// An animation's name is a <custom-ident> or a <string>. The words a
// <custom-ident> excludes (the CSS-wide keywords and `none`, which
// animation-name uses for "no animation") are written as strings.
export function serializeKeyframesName(name: string): string {
	const reserved = toASCIILowercase(name);
	return CSS_WIDE_KEYWORDS.has(reserved) || reserved === "none"
		? serializeCSSString(name)
		: serializeCSSIdentifier(name);
}

const PLAIN_IDENTIFIER =
	/^(?:[A-Za-z_\u0080-\uFFFF]|-[A-Za-z_\u0080-\uFFFF-])[\w\u0080-\uFFFF-]*$/;

// The same result CSS.escape produces.
export function serializeCSSIdentifier(value: string): string {
	const text = String(value);
	if (PLAIN_IDENTIFIER.test(text)) {
		return text;
	}
	let out = "";
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		const character = text[i];
		if (code === 0) {
			out += "\uFFFD";
		} else if (
			(code >= 0x1 && code <= 0x1f) ||
			code === 0x7f ||
			(i === 0 && code >= 0x30 && code <= 0x39) ||
			(i === 1 && code >= 0x30 && code <= 0x39 && text.charCodeAt(0) === 0x2d)
		) {
			out += `\\${code.toString(16)} `;
		} else if (i === 0 && code === 0x2d && text.length === 1) {
			out += `\\${character}`;
		} else if (
			code >= 0x80 ||
			code === 0x2d ||
			code === 0x5f ||
			(code >= 0x30 && code <= 0x39) ||
			(code >= 0x41 && code <= 0x5a) ||
			(code >= 0x61 && code <= 0x7a)
		) {
			out += character;
		} else {
			out += `\\${character}`;
		}
	}
	return out;
}

/**
 * Set on every color a cell holds, above its 24 bits of RGB, so that 0
 * alone means no color: the terminal's own. Black is this bit and nothing
 * else. Readers mask the channels and never see it.
 */
export const COLOR_SET = 0x1000000;

/** Packed RGB as a cell holds it. */
export function toCellColor(rgb: number): number {
	return COLOR_SET | rgb;
}

/**
 * A translucent color carries how far it lets what is under it show
 * through, in 127ths, above COLOR_SET, until the cell it is painted on
 * blends it. An opaque color carries nothing there.
 */
export const TRANSPARENCY_UNIT = 0x2000000;

/** How opaque a color is, 0 to 1. */
export function getColorAlpha(color: number): number {
	return 1 - Math.floor(color / TRANSPARENCY_UNIT) / 127;
}

/** The color with its alpha multiplied by an opacity. */
export function fadeColor(color: number, opacity: number): number {
	const transparency = Math.round((1 - getColorAlpha(color) * opacity) * 127);
	return transparency * TRANSPARENCY_UNIT + toCellColor(color & 0xffffff);
}

/** A color laid at its alpha over an opaque one. */
export function blendColor(color: number, under: number): number {
	const alpha = getColorAlpha(color);
	return toCellColor(
		blendChannel(color, under, alpha, 16) |
		blendChannel(color, under, alpha, 8) |
		blendChannel(color, under, alpha, 0),
	);
}

function blendChannel(
	color: number,
	under: number,
	alpha: number,
	shift: number,
): number {
	const top = (color >> shift) & 0xff;
	const bottom = (under >> shift) & 0xff;
	return Math.round(bottom + (top - bottom) * alpha) << shift;
}

// The system colors mapped onto what a terminal already has. 0 is the
// cell grid's "no SGR color", meaning the terminal's own default, and
// anything else is a cell color. Canvas and the
// Highlight/SelectedItem pairs have special painter translations; these
// values are used only on paths those guards do not intercept, such as a
// border or outline color.
const SYSTEM_COLORS: Record<string, number> = {
	accentcolor: toCellColor(0x0000ff), // the accent: blue
	accentcolortext: 0, // text on the accent: the terminal's default background
	activetext: toCellColor(0xff0000), // an active link: red
	buttonborder: 0, // a control's border: the default foreground
	buttonface: 0, // a control's face: the default background
	buttontext: 0, // a control's label: the default foreground
	canvas: 0, // the document background: the default background
	canvastext: 0, // document text: the default foreground
	field: 0, // an input's background: the default background
	fieldtext: 0, // an input's text: the default foreground
	graytext: toCellColor(0x808080), // disabled text: bright black, the dim gray
	highlight: toCellColor(0x0000ff), // the selection, when inverse cannot express it: blue
	highlighttext: 0, // selected text, likewise: the default background
	linktext: toCellColor(0x0000ff), // a link: blue
	mark: toCellColor(0xffff00), // a <mark>'s background: yellow
	marktext: toCellColor(0x000000), // a <mark>'s text: black
	selecteditem: toCellColor(0x0000ff), // a selected item, when not inverse: blue
	selecteditemtext: 0, // its text, likewise: the default background
	visitedtext: toCellColor(0xff00ff), // a visited link: magenta
	activeborder: 0, // deprecated -> ButtonBorder
	activecaption: 0, // deprecated -> Canvas
	appworkspace: 0, // deprecated -> Canvas
	background: 0, // deprecated -> Canvas
	buttonhighlight: 0, // deprecated -> ButtonFace
	buttonshadow: 0, // deprecated -> ButtonFace
	captiontext: 0, // deprecated -> CanvasText
	inactiveborder: 0, // deprecated -> ButtonBorder
	inactivecaption: 0, // deprecated -> Canvas
	inactivecaptiontext: toCellColor(0x808080), // deprecated -> GrayText
	infobackground: 0, // deprecated -> Canvas
	infotext: 0, // deprecated -> CanvasText
	menu: 0, // deprecated -> Canvas
	menutext: 0, // deprecated -> CanvasText
	scrollbar: 0, // deprecated -> Canvas
	threeddarkshadow: 0, // deprecated -> ButtonBorder
	threedface: 0, // deprecated -> ButtonFace
	threedhighlight: 0, // deprecated -> ButtonBorder
	threedlightshadow: 0, // deprecated -> ButtonBorder
	threedshadow: 0, // deprecated -> ButtonBorder
	window: 0, // deprecated -> Canvas
	windowtext: 0, // deprecated -> CanvasText
};

// A relative color's origin, or a color-mix() argument, is a color in
// turn, read again from its own text: nested n deep, n readings of up to
// n. Past this depth a color does not parse.
const MAX_COLOR_DEPTH = 32;
let colorDepth = 0;

export function parseColor(
	text: string,
): {color: number; alpha: number} | null {
	if (colorDepth >= MAX_COLOR_DEPTH) {
		return null;
	}
	colorDepth++;
	try {
		return parseColorText(text);
	} finally {
		colorDepth--;
	}
}

function parseColorText(text: string): {color: number; alpha: number} | null {
	const color = toASCIILowercase(text.trim());

	if (color in CSS_NAMED_COLORS) {
		return {color: CSS_NAMED_COLORS[color], alpha: 1};
	}

	if (color.startsWith("#")) {
		const hex = color.slice(1);
		if (!HEX_DIGITS.test(hex)) {
			return null;
		}
		const short = hex.length === 3 || hex.length === 4;
		if (!short && hex.length !== 6 && hex.length !== 8) {
			return null;
		}
		const size = short ? 1 : 2;
		const channel = (index: number): number => {
			const part = hex.slice(index * size, (index + 1) * size);
			return parseInt(short ? part + part : part, 16);
		};
		const packed = (channel(0) << 16) | (channel(1) << 8) | channel(2);
		const alpha = hex.length === 4 || hex.length === 8 ? channel(3) / 255 : 1;
		return {color: packed, alpha};
	}

	const functionMatch = color.match(COLOR_FUNCTION);
	if (functionMatch && !RELATIVE_ARGUMENTS.test(functionMatch[2])) {
		return parseColorFunction(functionMatch[1], functionMatch[2]);
	}

	const modelMatch = color.match(MODEL_FUNCTION);
	if (modelMatch) {
		return parseModelColor(modelMatch[1], modelMatch[2]);
	}

	if (color.startsWith("color-mix(") && color.endsWith(")")) {
		return parseColorMix(color.slice(10, -1));
	}

	return null;
}

type Triple = [number, number, number];

// sRGB's transfer function, between its 0..1 channels and linear light.
function toLinearLight(channel: number): number {
	return channel <= 0.04045
		? channel / 12.92
		: ((channel + 0.055) / 1.055) ** 2.4;
}

function fromLinearLight(light: number): number {
	const channel = Math.min(1, Math.max(0, light));
	return channel <= 0.0031308
		? channel * 12.92
		: 1.055 * channel ** (1 / 2.4) - 0.055;
}

function multiplyMatrix(matrix: number[], [x, y, z]: Triple): Triple {
	return [0, 3, 6].map((row) =>
		matrix[row] * x + matrix[row + 1] * y + matrix[row + 2] * z,
	) as Triple;
}

// The OKLab matrices: linear sRGB to LMS, cube-rooted LMS to OKLab, and
// their inverses.
const LINEAR_TO_LMS = [
	0.4122214708,
	0.5363325363,
	0.0514459929,
	0.2119034982,
	0.6806995451,
	0.1073969566,
	0.0883024619,
	0.2817188376,
	0.6299787005,
];
const LMS_TO_OKLAB = [
	0.2104542553,
	0.793617785,
	-0.0040720468,
	1.9779984951,
	-2.428592205,
	0.4505937099,
	0.0259040371,
	0.7827717662,
	-0.808675766,
];
const OKLAB_TO_LMS = [
	1,
	0.3963377774,
	0.2158037573,
	1,
	-0.1055613458,
	-0.0638541728,
	1,
	-0.0894841775,
	-1.291485548,
];
const LMS_TO_LINEAR = [
	4.0767416621,
	-3.3077115913,
	0.2309699292,
	-1.2684380046,
	2.6097574011,
	-0.3413193965,
	-0.0041960863,
	-0.7034186147,
	1.707614701,
];

function toOKLab(rgb: Triple): Triple {
	const lms = multiplyMatrix(LINEAR_TO_LMS, rgb.map(toLinearLight) as Triple);
	return multiplyMatrix(LMS_TO_OKLAB, lms.map(Math.cbrt) as Triple);
}

function fromOKLab(lab: Triple): Triple {
	const lms = multiplyMatrix(OKLAB_TO_LMS, lab).map((c) => c ** 3) as Triple;
	return multiplyMatrix(LMS_TO_LINEAR, lms).map(fromLinearLight) as Triple;
}

// An achromatic color's hue is powerless, and is NaN here: a missing
// component, which takes the other color's hue when mixed.
function toOKLCh(rgb: Triple): Triple {
	const [l, a, b] = toOKLab(rgb);
	const chroma = Math.hypot(a, b);
	const hue = (Math.atan2(b, a) * 180) / Math.PI;
	return [l, chroma, chroma < 4e-6 ? NaN : (hue + 360) % 360];
}

function fromOKLCh([l, chroma, hue]: Triple): Triple {
	const radians = ((Number.isNaN(hue) ? 0 : hue) * Math.PI) / 180;
	return fromOKLab([l, chroma * Math.cos(radians), chroma * Math.sin(radians)]);
}

// The color spaces color-mix() interpolates in, each with its conversion
// from and back to sRGB's 0..1 channels.
const MIX_SPACES: Record<
	string,
	[(rgb: Triple) => Triple, (c: Triple) => Triple]
> = {
	srgb: [(rgb) => rgb, (rgb) => rgb],
	"srgb-linear": [
		(rgb) => rgb.map(toLinearLight) as Triple,
		(light) => light.map(fromLinearLight) as Triple,
	],
	oklab: [toOKLab, fromOKLab],
	oklch: [toOKLCh, fromOKLCh],
};

// css-color-4 §12.4: the hues are moved a turn apart so that the
// interpolation goes the way the method names.
function fixHues(
	method: string,
	first: number,
	second: number,
): [number, number] {
	const delta = second - first;
	if (
		(method === "shorter" && delta > 180) ||
		(method === "longer" && delta > 0 && delta < 180) ||
		(method === "decreasing" && delta > 0)
	) {
		first += 360;
	} else if (
		(method === "shorter" && delta < -180) ||
		(method === "longer" && delta <= 0 && delta > -180) ||
		(method === "increasing" && delta < 0)
	) {
		second += 360;
	}
	return [first, second];
}

const HUE_METHODS = new Set(["shorter", "longer", "increasing", "decreasing"]);

function invertMatrix(m: number[]): number[] {
	const [a, b, c, d, e, f, g, h, i] = m;
	const determinant =
		a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
	return [
		e * i - f * h,
		c * h - b * i,
		b * f - c * e,
		f * g - d * i,
		a * i - c * g,
		c * d - a * f,
		d * h - e * g,
		b * g - a * h,
		a * e - b * d,
	].map((cofactor) => cofactor / determinant);
}

function getWhitePoint([x, y]: number[]): Triple {
	return [x / y, 1, (1 - x - y) / y];
}

// The matrix from an RGB space's linear channels to XYZ, from the
// chromaticities of its primaries and its white.
function getRGBToXYZ(primaries: number[], white: number[]): number[] {
	const [xr, yr, xg, yg, xb, yb] = primaries;
	const columns = [
		xr / yr,
		xg / yg,
		xb / yb,
		1,
		1,
		1,
		(1 - xr - yr) / yr,
		(1 - xg - yg) / yg,
		(1 - xb - yb) / yb,
	];
	const scale = multiplyMatrix(invertMatrix(columns), getWhitePoint(white));
	return columns.map((entry, index) => entry * scale[index % 3]);
}

const D65 = [0.3127, 0.329];
const D50 = [0.3457, 0.3585];
const D50_WHITE = getWhitePoint(D50);

// The Bradford adaptation css-color-4 gives.
const D50_TO_D65 = [
	0.9554734527042182,
	-0.023098536874261423,
	0.0632593086610217,
	-0.028369706963208136,
	1.0099954580058226,
	0.021041398966943008,
	0.012314001688319899,
	-0.020507696433477912,
	1.3303659366080753,
];
const D65_TO_D50 = invertMatrix(D50_TO_D65);

const SRGB_TO_XYZ = getRGBToXYZ([0.64, 0.33, 0.3, 0.6, 0.15, 0.06], D65);
const XYZ_TO_SRGB = invertMatrix(SRGB_TO_XYZ);

function toXYZ(rgb: Triple): Triple {
	return multiplyMatrix(SRGB_TO_XYZ, rgb.map(toLinearLight) as Triple);
}

function fromXYZ(xyz: Triple): Triple {
	return multiplyMatrix(XYZ_TO_SRGB, xyz).map(fromLinearLight) as Triple;
}

type Transfer = (channel: number) => number;

// A transfer function is odd: a negative channel is its positive's mirror.
function mirror(transfer: Transfer): Transfer {
	return (channel) => Math.sign(channel) * transfer(Math.abs(channel));
}

/**
 * A way of writing a color as three channels: what each is called in a
 * relative color, what 100% of it is (NaN for a hue), and the conversion
 * from and to sRGB's 0..1 channels.
 */
interface ColorModel {
	names: string[];
	scales: number[];
	to(rgb: Triple): Triple;
	from(channels: Triple): Triple;
}

function getRGBModel(
	primaries: number[],
	white: number[],
	decode: Transfer,
	encode: Transfer,
): ColorModel {
	const matrix = getRGBToXYZ(primaries, white);
	const inverse = invertMatrix(matrix);
	const adapted = white === D50;
	return {
		names: ["r", "g", "b"],
		scales: [1, 1, 1],
		to: (rgb) => {
			const xyz = toXYZ(rgb);
			return multiplyMatrix(
				inverse,
				adapted ? multiplyMatrix(D65_TO_D50, xyz) : xyz,
			).map(mirror(encode)) as Triple;
		},
		from: (channels) => {
			const xyz = multiplyMatrix(
				matrix,
				channels.map(mirror(decode)) as Triple,
			);
			return fromXYZ(adapted ? multiplyMatrix(D50_TO_D65, xyz) : xyz);
		},
	};
}

const LAB_EPSILON = 216 / 24389;
const LAB_KAPPA = 24389 / 27;

function toLab(rgb: Triple): Triple {
	const [x, y, z] = multiplyMatrix(D65_TO_D50, toXYZ(rgb)).map((c, i) => {
		const scaled = c / D50_WHITE[i];
		return scaled > LAB_EPSILON
			? Math.cbrt(scaled)
			: (LAB_KAPPA * scaled + 16) / 116;
	});
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function fromLab([l, a, b]: Triple): Triple {
	const fy = (l + 16) / 116;
	const fx = a / 500 + fy;
	const fz = fy - b / 200;
	const cube = (f: number): number =>
		f ** 3 > LAB_EPSILON ? f ** 3 : (116 * f - 16) / LAB_KAPPA;
	const xyz = [
		cube(fx),
		l > LAB_KAPPA * LAB_EPSILON ? fy ** 3 : l / LAB_KAPPA,
		cube(fz),
	].map((c, i) => c * D50_WHITE[i]) as Triple;
	return fromXYZ(multiplyMatrix(D50_TO_D65, xyz));
}

function toPolar([l, a, b]: Triple): Triple {
	return [
		l,
		Math.hypot(a, b),
		((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
	];
}

function fromPolar([l, chroma, hue]: Triple): Triple {
	const radians = (hue * Math.PI) / 180;
	return [l, chroma * Math.cos(radians), chroma * Math.sin(radians)];
}

function toHSL([r, g, b]: Triple): Triple {
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const l = (max + min) / 2;
	const d = max - min;
	if (d === 0) {
		return [0, 0, l * 100];
	}
	const s = d / (1 - Math.abs(2 * l - 1));
	const sector = max === r
		? ((g - b) / d) % 6
		: max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return [(sector * 60 + 360) % 360, s * 100, l * 100];
}

function fromHSL([h, s, l]: Triple): Triple {
	const saturation = Math.max(0, s) / 100;
	const lightness = l / 100;
	const channel = (n: number): number => {
		const k = (n + h / 30) % 12;
		const a = saturation * Math.min(lightness, 1 - lightness);
		return lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
	};
	return [channel(0), channel(8), channel(4)];
}

function toHWB(rgb: Triple): Triple {
	return [toHSL(rgb)[0], Math.min(...rgb) * 100, (1 - Math.max(...rgb)) * 100];
}

function fromHWB([h, w, b]: Triple): Triple {
	const white = w / 100;
	const black = b / 100;
	if (white + black >= 1) {
		const gray = white / (white + black);
		return [gray, gray, gray];
	}
	return fromHSL([h, 100, 50]).map((c) =>
		c * (1 - white - black) + white,
	) as Triple;
}

const identity = (channel: number): number => channel;
const SRGB_PRIMARIES = [0.64, 0.33, 0.3, 0.6, 0.15, 0.06];

// rec2020's transfer function, at the precision css-color-4 gives it.
const REC2020_ALPHA = 1.09929682680944;
const REC2020_BETA = 0.018053968510807;

const COLOR_MODELS: Record<string, ColorModel> = {
	rgb: {
		names: ["r", "g", "b"],
		scales: [255, 255, 255],
		to: (rgb) => rgb.map((c) => c * 255) as Triple,
		from: (channels) => channels.map((c) => c / 255) as Triple,
	},
	hsl: {
		names: ["h", "s", "l"],
		scales: [NaN, 100, 100],
		to: toHSL,
		from: fromHSL,
	},
	hwb: {
		names: ["h", "w", "b"],
		scales: [NaN, 100, 100],
		to: toHWB,
		from: fromHWB,
	},
	lab: {
		names: ["l", "a", "b"],
		scales: [100, 125, 125],
		to: toLab,
		from: fromLab,
	},
	lch: {
		names: ["l", "c", "h"],
		scales: [100, 150, NaN],
		to: (rgb) => toPolar(toLab(rgb)),
		from: (channels) => fromLab(fromPolar(channels)),
	},
	oklab: {
		names: ["l", "a", "b"],
		scales: [1, 0.4, 0.4],
		to: toOKLab,
		from: fromOKLab,
	},
	oklch: {
		names: ["l", "c", "h"],
		scales: [1, 0.4, NaN],
		to: (rgb) => toPolar(toOKLab(rgb)),
		from: fromOKLCh,
	},
};
COLOR_MODELS.rgba = COLOR_MODELS.rgb;
COLOR_MODELS.hsla = COLOR_MODELS.hsl;

function getXYZModel(white: number[]): ColorModel {
	return {
		names: ["x", "y", "z"],
		scales: [1, 1, 1],
		to: (rgb) =>
			white === D50 ? multiplyMatrix(D65_TO_D50, toXYZ(rgb)) : toXYZ(rgb),
		from: (xyz) =>
			fromXYZ(white === D50 ? multiplyMatrix(D50_TO_D65, xyz) : xyz),
	};
}

// The predefined spaces color() names (css-color-4 §10).
const COLOR_SPACES: Record<string, ColorModel> = {
	srgb: {
		names: ["r", "g", "b"],
		scales: [1, 1, 1],
		to: (rgb) => rgb,
		from: (rgb) => rgb,
	},
	"srgb-linear": getRGBModel(SRGB_PRIMARIES, D65, identity, identity),
	"display-p3": getRGBModel(
		[0.68, 0.32, 0.265, 0.69, 0.15, 0.06],
		D65,
		toLinearLight,
		(light) =>
			light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055,
	),
	"a98-rgb": getRGBModel([
		0.64,
		0.33,
		0.21,
		0.71,
		0.15,
		0.06,
	], D65, (channel) => channel **
		(563 / 256), (light) => light ** (256 / 563)),
	"prophoto-rgb": getRGBModel(
		[0.734699, 0.265301, 0.159597, 0.840403, 0.036598, 0.000105],
		D50,
		(channel) => channel <= 16 / 512 ? channel / 16 : channel ** 1.8,
		(light) => light >= 1 / 512 ? light ** (1 / 1.8) : light * 16,
	),
	rec2020: getRGBModel(
		[0.708, 0.292, 0.17, 0.797, 0.131, 0.046],
		D65,
		(channel) =>
			channel < REC2020_BETA * 4.5
				? channel / 4.5
				: ((channel + REC2020_ALPHA - 1) / REC2020_ALPHA) ** (1 / 0.45),
		(light) =>
			light > REC2020_BETA
				? REC2020_ALPHA * light ** 0.45 - (REC2020_ALPHA - 1)
				: light * 4.5,
	),
	xyz: getXYZModel(D65),
	"xyz-d65": getXYZModel(D65),
	"xyz-d50": getXYZModel(D50),
};

const CHANNEL_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/;
const MAX_CHANNEL_DEPTH = 32;
const CHANNEL_TOKEN = /[a-z]+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?%?|[()*/+-]/g;

// A channel's calc(): numbers, percentages of the channel's range, and
// in a relative color the origin's channels by name.
function evaluateChannelMath(
	body: string,
	scale: number,
	origin: Record<string, number>,
): number | null {
	if (body.replace(CHANNEL_TOKEN, "").trim() !== "") {
		return null;
	}
	const tokens = body.match(CHANNEL_TOKEN) ?? [];
	let position = 0;
	let depth = 0;
	const primary = (): number => {
		const token = tokens[position++];
		if (token === undefined || ++depth > MAX_CHANNEL_DEPTH) {
			return NaN;
		}
		let value: number;
		if (token === "(" || token === "calc") {
			if (token === "calc" && tokens[position++] !== "(") {
				return NaN;
			}
			value = sum();
			if (tokens[position++] !== ")") {
				return NaN;
			}
		} else if (token === "-" || token === "+") {
			value = (token === "-" ? -1 : 1) * primary();
		} else if (token in origin) {
			value = origin[token];
		} else if (token.endsWith("%")) {
			value = (Number(token.slice(0, -1)) / 100) * scale;
		} else {
			value = Number(token);
		}
		depth--;
		return value;
	};
	const product = (): number => {
		let value = primary();
		while (tokens[position] === "*" || tokens[position] === "/") {
			value = tokens[position++] === "*"
				? value * primary()
				: value / primary();
		}
		return value;
	};

	function sum(): number {
		let value = product();
		while (tokens[position] === "+" || tokens[position] === "-") {
			value += tokens[position++] === "+" ? product() : -product();
		}
		return value;
	}

	const result = sum();
	return position === tokens.length && Number.isFinite(result) ? result : null;
}

function parseChannel(
	raw: string,
	scale: number,
	origin: Record<string, number>,
): number | null {
	if (raw === "none") {
		return 0;
	}
	if (raw in origin) {
		return origin[raw];
	}
	if (raw.startsWith("calc(") && raw.endsWith(")")) {
		return evaluateChannelMath(raw.slice(5, -1), scale, origin);
	}
	if (Number.isNaN(scale)) {
		return parseHue(raw);
	}
	const percent = raw.endsWith("%");
	const text = percent ? raw.slice(0, -1) : raw;
	if (!CHANNEL_NUMBER.test(text)) {
		return null;
	}
	return percent ? (Number(text) / 100) * scale : Number(text);
}

// The functions of css-color-4 that are not legacy rgb() or hsl(), and
// css-color-5's relative colors: `from` a color, whose channels the
// rest may name.
function parseModelColor(
	name: string,
	args: string,
): {color: number; alpha: number} | null {
	let depth = 0;
	let slash = -1;
	for (let index = 0; index < args.length; index++) {
		if (args[index] === "(") {
			depth++;
		} else if (args[index] === ")") {
			depth--;
		} else if (args[index] === "/" && depth === 0) {
			if (slash !== -1) {
				return null;
			}
			slash = index;
		}
	}
	const components = splitComponents(
		slash === -1 ? args : args.slice(0, slash),
	);
	const alphaText = slash === -1 ? null : args.slice(slash + 1).trim();
	const origin: Record<string, number> = {};
	let from: {color: number; alpha: number} | null = null;
	if (components[0] === "from") {
		from = components[1] === "transparent"
			? {color: 0, alpha: 0}
			: parseColor(components[1] ?? "");
		if (from === null) {
			return null;
		}
		components.splice(0, 2);
	}
	const model = name === "color"
		? COLOR_SPACES[components.shift() ?? ""]
		: COLOR_MODELS[name];
	if (!model || components.length !== 3 || alphaText === "") {
		return null;
	}
	if (from !== null) {
		const packed = from.color;
		const channels = model.to(
			[16, 8, 0].map((shift) => ((packed >> shift) & 0xff) / 255) as Triple,
		);
		model.names.forEach((channel, index) => {
			origin[channel] = channels[index];
		});
		origin.alpha = from.alpha;
	}
	const channels = components.map((component, index) =>
		parseChannel(component, model.scales[index], origin),
	);
	const alpha = alphaText === null
		? from?.alpha ?? 1
		: parseChannel(alphaText, 1, origin);
	if (alpha === null || channels.some((channel) => channel === null)) {
		return null;
	}
	const [r, g, b] = model
		.from(channels as Triple)
		.map((channel) => Math.round(Math.min(1, Math.max(0, channel)) * 255));
	return {
		color: (r << 16) | (g << 8) | b,
		alpha: Math.min(1, Math.max(0, alpha)),
	};
}

// css-color-5 §2: the percentages normalized to a sum of 100, a sum under
// 100 scaling the result's alpha, and the colors interpolated with
// premultiplied alpha. A hue is not premultiplied.
function parseColorMix(args: string): {color: number; alpha: number} | null {
	const parts = splitCommaList(args);
	const method = parts[0]?.split(WHITESPACE_RUN) ?? [];
	const space = MIX_SPACES[method[1]];
	const polar = method[1] === "oklch";
	const hueMethod = method.length === 4 && polar && method[3] === "hue"
		? method[2]
		: method.length === 2 ? "shorter" : "";
	if (
		parts.length !== 3 ||
		method[0] !== "in" ||
		!space ||
		!HUE_METHODS.has(hueMethod)
	) {
		return null;
	}
	const sides = parts.slice(1).map((part) => {
		const components = splitComponents(part);
		const at = components.findIndex((c) => c.endsWith("%"));
		const percent = at === -1 ? null : Number(components[at].slice(0, -1));
		const text = components.filter((_, index) => index !== at).join(" ");
		const color = text === "transparent"
			? {color: 0, alpha: 0}
			: parseColor(text);
		return components.length > 2 ||
			(percent !== null && !(percent >= 0 && percent <= 100)) ||
			color === null
			? null
			: {...color, percent};
	});
	const [first, second] = sides;
	if (first === null || second === null) {
		return null;
	}
	const p2 = second.percent ?? 100 - (first.percent ?? 50);
	const p1 = first.percent ?? 100 - p2;
	const sum = p1 + p2;
	if (sum === 0) {
		return null;
	}
	const [toSpace, fromSpace] = space;
	const unpack = (packed: number) =>
		toSpace([16, 8, 0].map((s) => ((packed >> s) & 0xff) / 255) as Triple);
	const a = unpack(first.color);
	const b = unpack(second.color);
	const w1 = (p1 / sum) * first.alpha;
	const w2 = (p2 / sum) * second.alpha;
	const alpha = w1 + w2;
	if (polar) {
		const [h1, h2] = [a[2], b[2]].map((h, i, hues) =>
			Number.isNaN(h) ? hues[1 - i] : h,
		);
		[a[2], b[2]] = fixHues(hueMethod, h1, h2);
	}
	const mixed = [0, 1, 2].map((i) =>
		polar && i === 2
			? a[i] + ((b[i] - a[i]) * p2) / sum
			: alpha === 0 ? 0 : (a[i] * w1 + b[i] * w2) / alpha,
	) as Triple;
	const [r, g, bl] = fromSpace(mixed).map((c) =>
		Math.round(Math.min(1, Math.max(0, c)) * 255),
	);
	return {
		color: (r << 16) | (g << 8) | bl,
		alpha: alpha * Math.min(1, sum / 100),
	};
}

// rgb() and hsl() take the legacy comma list and the modern
// space-separated list with `/ alpha`, in either the rgba()/hsla()
// spelling or the plain one.
function parseColorFunction(
	name: string,
	args: string,
): {color: number; alpha: number} | null {
	let channels: string[];
	let alpha: string | undefined;
	if (args.includes(",")) {
		const list = args.split(",").map((part) => part.trim());
		if (list.length !== 3 && list.length !== 4) {
			return null;
		}
		channels = list.slice(0, 3);
		alpha = list[3];
	} else {
		const [head, tail, extra] = args.split("/").map((part) => part.trim());
		if (extra !== undefined || head === "") {
			return null;
		}
		channels = head.split(WHITESPACE_RUN);
		alpha = tail;
	}
	if (channels.length !== 3 || (alpha !== undefined && alpha === "")) {
		return null;
	}
	if (alpha === "none") {
		alpha = "0";
	}
	const rgb = name.startsWith("rgb")
		? channels.map(parseRGBChannel)
		: parseHSLChannels(channels);
	if (rgb === null || rgb.some((channel) => channel === null)) {
		return null;
	}
	const [r, g, b] = rgb as [number, number, number];
	return {color: (r << 16) | (g << 8) | b, alpha: parseAlpha(alpha)};
}

// A number or percentage, clamped to 0..255. `none` is a zero channel.
function parseRGBChannel(raw: string): number | null {
	if (raw === "none") {
		return 0;
	}
	const percent = raw.endsWith("%");
	const value = Number(percent ? raw.slice(0, -1) : raw);
	if (!Number.isFinite(value)) {
		return null;
	}
	const scaled = percent ? (value / 100) * 255 : value;
	return Math.round(Math.min(255, Math.max(0, scaled)));
}

function parseHue(raw: string): number | null {
	if (raw === "none") {
		return 0;
	}
	const match = raw.match(/^(-?[\d.]+)(deg|grad|rad|turn)?$/);
	if (match === null) {
		return null;
	}
	const value = Number(match[1]);
	if (!Number.isFinite(value)) {
		return null;
	}
	const degrees = match[2] === "grad"
		? value * 0.9
		: match[2] === "rad"
		? (value * 180) / Math.PI
		: match[2] === "turn" ? value * 360 : value;
	return ((degrees % 360) + 360) % 360;
}

// Saturation and lightness as percentages, or as bare numbers on the
// same 0..100 scale, which the modern syntax also allows.
function parseHSLPercent(raw: string): number | null {
	if (raw === "none") {
		return 0;
	}
	const value = Number(raw.endsWith("%") ? raw.slice(0, -1) : raw);
	if (!Number.isFinite(value)) {
		return null;
	}
	return Math.min(100, Math.max(0, value)) / 100;
}

function parseHSLChannels(channels: string[]): [number, number, number] | null {
	const h = parseHue(channels[0]);
	const s = parseHSLPercent(channels[1]);
	const l = parseHSLPercent(channels[2]);
	if (h === null || s === null || l === null) {
		return null;
	}
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
	const m = l - c / 2;
	let r1: number, g1: number, b1: number;
	if (h < 60) {
		[r1, g1, b1] = [c, x, 0];
	} else if (h < 120) {
		[r1, g1, b1] = [x, c, 0];
	} else if (h < 180) {
		[r1, g1, b1] = [0, c, x];
	} else if (h < 240) {
		[r1, g1, b1] = [0, x, c];
	} else if (h < 300) {
		[r1, g1, b1] = [x, 0, c];
	} else {
		[r1, g1, b1] = [c, 0, x];
	}
	return [
		Math.round((r1 + m) * 255),
		Math.round((g1 + m) * 255),
		Math.round((b1 + m) * 255),
	];
}

function parseAlpha(raw: string | undefined): number {
	if (raw === undefined) {
		return 1;
	}
	const value = raw.endsWith("%")
		? Number(raw.slice(0, -1)) / 100
		: Number(raw);
	return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}

/** Whether a color paints nothing: transparent, none, empty, or zero alpha. */
export function isTransparentColor(color: string): boolean {
	const text = toASCIILowercase(color.trim());
	if (!text || text === "transparent" || text === "none") {
		return true;
	}
	return parseColor(text)?.alpha === 0;
}

// Null for a value that names no color. A system color is deliberately
// null: it computes to its keyword, because the color it stands for
// belongs to the terminal's theme and this process cannot express it as
// an rgb().
function serializeCSSColor(value: string): string | null {
	const components = parseCSSColorComponents(value);
	if (components === null) {
		return null;
	}
	const [red, green, blue] = components;
	if (components[3] < 1) {
		const alpha = Math.round(components[3] * 1000) / 1000;
		return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
	}
	return `rgb(${red}, ${green}, ${blue})`;
}

function parseCSSColorComponents(
	value: string,
): [number, number, number, number] | null {
	const text = toASCIILowercase(value.trim());
	if (!text || text === "currentcolor") {
		return null;
	}
	if (text === "transparent") {
		return [0, 0, 0, 0];
	}
	const parsed = parseColor(text);
	if (parsed === null) {
		return null;
	}
	return [
		(parsed.color >> 16) & 0xff,
		(parsed.color >> 8) & 0xff,
		parsed.color & 0xff,
		parsed.alpha,
	];
}

// The system colors that stand for the terminal's own background. The
// rest of those it fills in stand for its text.
const BACKGROUND_SYSTEM_COLORS = new Set([
	"accentcolortext",
	"activecaption",
	"appworkspace",
	"background",
	"buttonface",
	"buttonhighlight",
	"buttonshadow",
	"canvas",
	"field",
	"highlighttext",
	"inactivecaption",
	"infobackground",
	"menu",
	"scrollbar",
	"selecteditemtext",
	"threedface",
	"window",
]);

/**
 * A system color keyword's cell color, and whether one the terminal fills
 * in stands for its background rather than its text. Null for anything
 * that is not a system color.
 */
export function getSystemColor(
	value: string,
): {cell: number; background: boolean} | null {
	const keyword = toASCIILowercase(value.trim());
	const cell = SYSTEM_COLORS[keyword];
	if (cell === undefined) {
		return null;
	}
	return {cell, background: BACKGROUND_SYSTEM_COLORS.has(keyword)};
}

/**
 * A system color as a page reads it back: rgb(), as a browser gives it.
 * One the terminal fills in reads as the background it reported, where
 * it stands for that, and otherwise as black or white, whichever the
 * terminal's scheme puts there. Null for anything else.
 */
export function resolveSystemColor(
	value: string,
	scheme: "light" | "dark",
	background: number | null = null,
): string | null {
	const keyword = toASCIILowercase(value.trim());
	const cell = SYSTEM_COLORS[keyword];
	if (cell === undefined) {
		return null;
	}
	if (keyword === "field") {
		const shade = getFieldShade(scheme, background, false);
		return `rgb(${(shade >> 16) & 0xff}, ${(shade >> 8) & 0xff}, ${shade & 0xff})`;
	}
	if (cell !== 0) {
		return `rgb(${(cell >> 16) & 0xff}, ${(cell >> 8) & 0xff}, ${cell & 0xff})`;
	}
	const isBackground = BACKGROUND_SYSTEM_COLORS.has(keyword);
	if (isBackground && background !== null) {
		return `rgb(${(background >> 16) & 0xff}, ${(background >> 8) & 0xff}, ${background & 0xff})`;
	}
	const light = isBackground === (scheme === "light");
	return light ? "rgb(255, 255, 255)" : "rgb(0, 0, 0)";
}

/**
 * A cell color. Unrecognized, transparent and system-default colors all
 * resolve to 0, the terminal's own, because the painter has no null to put
 * in a cell.
 */
export function numberFromCSSColor(cssColor: string): number {
	if (!cssColor || cssColor === "transparent" || cssColor === "none") {
		return 0;
	}
	const system = SYSTEM_COLORS[toASCIILowercase(cssColor.trim())];
	if (system !== undefined) {
		return system;
	}
	const parsed = parseColor(cssColor);
	if (parsed === null || parsed.alpha === 0) {
		return 0;
	}
	const transparency = Math.round((1 - parsed.alpha) * 127);
	return transparency * TRANSPARENCY_UNIT + toCellColor(parsed.color);
}

const LINE_WIDTH_KEYWORDS = new Set(["thin", "medium", "thick"]);

const EDGES = ["top", "right", "bottom", "left"] as const;

const CORNERS =
	["top-left", "top-right", "bottom-right", "bottom-left"] as const;

const LIST_STYLE_POSITIONS = new Set(["inside", "outside"]);

// CSS 1-4 expansion: [all], [v h], [t h b], [t r b l]. Corners expand
// the same way.
function perEdge(values: string[]): [string, string, string, string] {
	const [a, b = a, c = a, d = b] = values;
	return [a, b, c, d];
}

function perEnd(values: string[]): [string, string] {
	const [a, b = a] = values;
	return [a, b];
}

interface ValueTerm {
	text: string;
	terms: string[];
}

// Each component paired with the grammar terms it matched, outermost
// first. Null when the grammar rejects the value (a substitution, or a
// spelling the index does not describe), in which case callers fall back
// to reading by shape. The text is the component as the declaration
// spells it.
function getGrammarTerms(property: string, value: string): ValueTerm[] | null {
	const parsed = getParsedValue(value);
	if (parsed === null) {
		return null;
	}
	// getTrace returns one step of the match per term the node matched.
	let match: {
		matched: unknown;
		getTrace(node: unknown): Array<{type: string; name: string}> | null;
	};
	try {
		match = CSSTree.syntax.lexer.matchProperty(property, parsed.root) as never;
	} catch (_err) {
		return null;
	}
	if (!match.matched) {
		return null;
	}
	const out: ValueTerm[] = [];
	for (const node of parsed.nodes) {
		const source = node as unknown as {loc?: {
			start: {offset: number};
			end: {offset: number};
		};};
		const trace = match.getTrace(node);
		if (!trace || !source.loc) {
			return null;
		}
		out.push({
			text: value.slice(source.loc.start.offset, source.loc.end.offset),
			terms: trace.map((step) => step.name),
		});
	}
	return out;
}

interface LineValue {
	width: string | null;
	lineStyle: string | null;
	color: string | null;
}

const LINE_VALUE_TERMS = new Map<string, keyof LineValue>([
	["line-width", "width"],
	["line-style", "lineStyle"],
	["outline-line-style", "lineStyle"],
	["color", "color"],
]);

const NUMERIC_NODES = new Set(["Number", "Dimension", "Percentage"]);

// border/outline's <line-width> || <line-style> || <color>: the
// components come in any order, so which term each fills is read from
// the grammar match. A rejected value is read by shape instead.
function splitLineValue(property: string, value: string): LineValue {
	const out: LineValue = {width: null, lineStyle: null, color: null};
	const traced = getGrammarTerms(property, value);
	if (traced) {
		for (const component of traced) {
			for (const term of component.terms) {
				const slot = LINE_VALUE_TERMS.get(term);
				if (slot) {
					out[slot] = component.text;
					break;
				}
			}
		}
		return out;
	}
	for (const token of splitComponents(value)) {
		const type = getSingleValueNode(token)?.type;
		if (LINE_STYLES.has(token)) {
			out.lineStyle = token;
		} else if (
			LINE_WIDTH_KEYWORDS.has(token) || NUMERIC_NODES.has(type ?? "")
		) {
			out.width = token;
		} else if (token) {
			out.color = token;
		}
	}
	return out;
}

const FLEX_DIRECTIONS = new Set([
	"row",
	"row-reverse",
	"column",
	"column-reverse",
]);

const FLEX_WRAPS = new Set(["nowrap", "wrap", "wrap-reverse"]);

// `safe center`, `first baseline`: the first word qualifies the second.
const ALIGNMENT_QUALIFIERS = new Set(["safe", "unsafe", "first", "last"]);

// css-flexbox-1 §7.1.
function expandFlexFlow(value: string): Record<string, string> {
	const out: Record<string, string> = {
		"flex-direction": "row",
		"flex-wrap": "nowrap",
	};
	for (const token of splitComponents(value)) {
		const keyword = toASCIILowercase(token);
		if (FLEX_DIRECTIONS.has(keyword)) {
			out["flex-direction"] = keyword;
		} else if (FLEX_WRAPS.has(keyword)) {
			out["flex-wrap"] = keyword;
		}
	}
	return out;
}

// css-align-3 §10: block axis first, and one value applies to both.
function expandPlace(
	value: string,
	block: string,
	inline: string,
): Record<string, string> {
	const values: string[] = [];
	for (const token of splitComponents(value)) {
		const previous = values[values.length - 1];
		if (
			previous !== undefined &&
			ALIGNMENT_QUALIFIERS.has(toASCIILowercase(previous))
		) {
			values[values.length - 1] = `${previous} ${token}`;
		} else {
			values.push(token);
		}
	}
	if (values.length === 0) {
		return {};
	}
	return {[block]: values[0], [inline]: values[1] ?? values[0]};
}

// css-flexbox-1 §7.1.1. The one-value numeric form (`flex: 1`) sets the
// basis to 0%, which is what makes it the everyday grow-to-fill
// declaration.
function expandFlex(value: string): Record<string, string> | null {
	const v = value.trim();
	if (v === "none") {
		return {"flex-grow": "0", "flex-shrink": "0", "flex-basis": "auto"};
	}
	if (v === "auto") {
		return {"flex-grow": "1", "flex-shrink": "1", "flex-basis": "auto"};
	}
	if (v === "initial") {
		return {"flex-grow": "0", "flex-shrink": "1", "flex-basis": "auto"};
	}
	let grow: string | undefined;
	let shrink: string | undefined;
	let basis: string | undefined;
	const traced = getGrammarTerms("flex", v);
	if (traced) {
		for (const component of traced) {
			if (component.terms.includes("flex-grow")) {
				grow = component.text;
			} else if (component.terms.includes("flex-shrink")) {
				shrink = component.text;
			} else if (component.terms.includes("flex-basis")) {
				basis = component.text;
			}
		}
	} else {
		for (const token of splitComponents(v)) {
			if (getSingleValueNode(token)?.type === "Number") {
				if (grow === undefined) {
					grow = token;
				} else if (shrink === undefined) {
					shrink = token;
				} else {
					return null;
				}
			} else if (basis === undefined) {
				basis = token;
			} else {
				return null;
			}
		}
	}
	if (grow === undefined && basis === undefined) {
		return null;
	}
	return {
		"flex-grow": grow ?? "1",
		"flex-shrink": shrink ?? "1",
		"flex-basis": basis ?? (grow !== undefined ? "0%" : "auto"),
	};
}

const LIST_STYLE_LONGHANDS = [
	"list-style-position",
	"list-style-image",
	"list-style-type",
];

// `none` sets whichever of type/image was not given. A terminal has no
// images, so it always means "no marker".
function expandListStyle(value: string): Record<string, string> {
	const parts: Record<string, string> = Object.create(null);
	const traced = getGrammarTerms("list-style", value);
	if (traced) {
		for (const component of traced) {
			for (const longhand of LIST_STYLE_LONGHANDS) {
				if (component.terms.includes(longhand)) {
					parts[longhand] = component.text;
					break;
				}
			}
		}
		return parts;
	}
	for (const token of splitComponents(value)) {
		if (LIST_STYLE_POSITIONS.has(token)) {
			parts["list-style-position"] = token;
		} else if (token.startsWith("url(")) {
			parts["list-style-image"] = token;
		} else {
			parts["list-style-type"] = token;
		}
	}
	return parts;
}

const HORIZONTAL_KEYWORDS = new Set(["left", "right"]);
const VERTICAL_KEYWORDS = new Set(["top", "bottom"]);

function getPositionAxis(part: string): "x" | "y" | "center" | null {
	const word = toASCIILowercase(part);
	if (HORIZONTAL_KEYWORDS.has(word)) {
		return "x";
	}
	if (VERTICAL_KEYWORDS.has(word)) {
		return "y";
	}
	return word === "center" ? "center" : null;
}

// One layer of a <bg-position> as its horizontal and vertical parts
// (css-backgrounds-3 §3.6). One value leaves the other axis at center.
// Three or four pair each keyword with the offset after it.
function splitPosition(layer: string): [string, string] | null {
	const parts = splitComponents(layer);
	if (parts.length === 1) {
		return getPositionAxis(parts[0]) === "y"
			? ["center", parts[0]]
			: [parts[0], "center"];
	}
	if (parts.length === 2) {
		const [first, second] = parts;
		return getPositionAxis(first) === "y" || getPositionAxis(second) === "x"
			? [second, first]
			: [first, second];
	}
	const groups: string[][] = [];
	for (const part of parts) {
		if (getPositionAxis(part) !== null) {
			groups.push([part]);
		} else if (groups.length > 0) {
			groups[groups.length - 1].push(part);
		} else {
			return null;
		}
	}
	if (groups.length !== 2) {
		return null;
	}
	const [first, second] = groups;
	return getPositionAxis(first[0]) === "y" || getPositionAxis(second[0]) === "x"
		? [second.join(" "), first.join(" ")]
		: [first.join(" "), second.join(" ")];
}

const POSITION_PERCENTS: Record<string, number> = {
	left: 0,
	top: 0,
	center: 50,
	right: 100,
	bottom: 100,
};

// One axis of a position as the offset from the top left it computes to:
// a keyword as a percentage, and an offset from the right or bottom
// edge as what is left of 100%.
function computePositionOffset(part: string): string {
	const [edge, offset] = splitComponents(part);
	const percent = POSITION_PERCENTS[toASCIILowercase(edge)];
	if (percent === undefined) {
		return part;
	}
	if (offset === undefined) {
		return `${percent}%`;
	}
	if (percent === 0) {
		return offset;
	}
	return offset.endsWith("%")
		? `${serializeCSSNumber(String(100 - parseFloat(offset)))}%`
		: `calc(100% - ${offset})`;
}

function expandBackgroundPosition(value: string): Record<string, string> {
	const layers = splitCommaList(value).map(splitPosition);
	if (layers.length === 0 || layers.some((layer) => layer === null)) {
		return {};
	}
	return {
		"background-position-x": layers.map((layer) => layer![0]).join(", "),
		"background-position-y": layers.map((layer) => layer![1]).join(", "),
	};
}

interface BackgroundLayer {
	image: string;
	x: string;
	y: string;
	size: string;
	repeat: string;
	origin: string;
	clip: string;
	attachment: string;
	color: string;
}

// One layer of a `background` (css-backgrounds-3 §3.10). What it leaves
// out is at its initial value. One box is both the origin and the clip.
function readBackgroundLayer(layer: string): BackgroundLayer | null {
	const components = getGrammarTerms("background", layer);
	if (components === null) {
		return null;
	}
	const take = (term: string): string[] =>
		components
			.filter((component) => component.terms.includes(term))
			.map((component) => component.text);
	const position = take("bg-position").join(" ");
	const place = position === "" ? ["0%", "0%"] : splitPosition(position);
	if (place === null) {
		return null;
	}
	const boxes = take("visual-box");
	return {
		image: take("bg-image")[0] ?? "none",
		x: place[0],
		y: place[1],
		size: take("bg-size").join(" ") || "auto auto",
		repeat: take("repeat-style").join(" ") || "repeat",
		origin: boxes[0] ?? "padding-box",
		clip: boxes[1] ?? boxes[0] ?? "border-box",
		attachment: take("attachment")[0] ?? "scroll",
		color: take("background-color")[0] ?? "transparent",
	};
}

function expandBackground(value: string): Record<string, string> {
	const layers = splitCommaList(value).map(readBackgroundLayer);
	if (layers.length > 0 && layers.every((layer) => layer !== null)) {
		const list = (part: Exclude<keyof BackgroundLayer, "color">): string =>
			layers.map((layer) => layer[part]).join(", ");
		return {
			"background-image": list("image"),
			"background-position-x": list("x"),
			"background-position-y": list("y"),
			"background-size": list("size"),
			"background-repeat": list("repeat"),
			"background-origin": list("origin"),
			"background-clip": list("clip"),
			"background-attachment": list("attachment"),
			"background-color": layers[layers.length - 1].color,
		};
	}
	const tokens = splitComponents(value);
	if (value.includes("url(")) {
		return {"background-image": value.trim()};
	}
	const color = tokens
		.filter((token) => toASCIILowercase(token) !== "none")
		.join(" ");
	return {
		"background-image": "none",
		"background-color": color || "transparent",
	};
}

const BORDER_IMAGE_REPEATS = new Set(["stretch", "repeat", "round", "space"]);

const IMAGE_FUNCTIONS = new Set([
	"url",
	"image",
	"image-set",
	"element",
	"cross-fade",
	"paint",
]);

function isImageValue(token: string): boolean {
	const node = getSingleValueNode(token);
	if (!node) {
		return false;
	}
	if (node.type === "Url") {
		return true;
	}
	if (node.type === "Identifier") {
		return toASCIILowercase(node.name ?? "") === "none";
	}
	const name = toASCIILowercase(node.name ?? "");
	return (
		node.type === "Function" &&
		(IMAGE_FUNCTIONS.has(name) || name.endsWith("-gradient"))
	);
}

const BORDER_IMAGE_LONGHANDS = [
	"border-image-source",
	"border-image-slice",
	"border-image-width",
	"border-image-outset",
	"border-image-repeat",
];

// Nothing here reaches the painter. The `border` shorthand resets these
// five longhands and serializes only while they are initial, so a block
// has to know their values.
function expandBorderImage(value: string): Record<string, string> {
	const traced = getGrammarTerms("border-image", value);
	if (traced) {
		const out: Record<string, string> = Object.create(null);
		for (const component of traced) {
			for (const longhand of BORDER_IMAGE_LONGHANDS) {
				if (component.terms.includes(longhand)) {
					out[longhand] = out[longhand] === undefined
						? component.text
						: `${out[longhand]} ${component.text}`;
					break;
				}
			}
		}
		return out;
	}
	const out: Record<string, string> = Object.create(null);
	const groups = value.split("/").map((group) => group.trim());
	const slice: string[] = [];
	const repeat: string[] = [];
	for (const token of splitComponents(groups[0] ?? "")) {
		if (BORDER_IMAGE_REPEATS.has(toASCIILowercase(token))) {
			repeat.push(token);
		} else if (isImageValue(token)) {
			out["border-image-source"] = token;
		} else {
			slice.push(token);
		}
	}
	if (slice.length > 0) {
		out["border-image-slice"] = slice.join(" ");
	}
	if (repeat.length > 0) {
		out["border-image-repeat"] = repeat.join(" ");
	}
	if (groups[1]) {
		out["border-image-width"] = groups[1];
	}
	if (groups[2]) {
		out["border-image-outset"] = groups[2];
	}
	return out;
}

// A corner is elliptical. Its longhand holds both radii, and states one
// value when the two are equal.
function expandBorderRadius(value: string): Record<string, string> {
	const [across, down] = value.split("/");
	const horizontal = splitComponents(across ?? "");
	if (horizontal.length === 0) {
		return {};
	}
	const vertical = down === undefined ? horizontal : splitComponents(down);
	const horizontalCorners = perEdge(horizontal);
	const verticalCorners = perEdge(
		vertical.length === 0 ? horizontal : vertical,
	);
	const out: Record<string, string> = Object.create(null);
	CORNERS.forEach((corner, i) => {
		const h = horizontalCorners[i];
		const v = verticalCorners[i];
		out[`border-${corner}-radius`] = h === v ? h : `${h} ${v}`;
	});
	return out;
}

// The grid shorthands are the only slash-separated ones whose
// components can contain a slash inside a quoted string.
function splitSlashGroups(value: string): string[] {
	const groups: string[] = [];
	let depth = 0;
	let quote = "";
	let start = 0;
	for (let i = 0; i < value.length; i++) {
		const char = value[i];
		if (quote) {
			if (char === quote) {
				quote = "";
			}
			continue;
		}
		if (char === '"' || char === "'") {
			quote = char;
		} else if (char === "(" || char === "[") {
			depth++;
		} else if (char === ")" || char === "]") {
			depth--;
		} else if (char === "/" && depth === 0) {
			groups.push(value.slice(start, i).trim());
			start = i + 1;
		}
	}
	groups.push(value.slice(start).trim());
	return groups;
}

function splitGridComponents(value: string): string[] {
	const components: string[] = [];
	let depth = 0;
	let quote = "";
	let start = 0;
	for (let i = 0; i <= value.length; i++) {
		const char = value[i];
		if (quote) {
			if (char === quote) {
				quote = "";
			}
			continue;
		}
		if (char === '"' || char === "'") {
			quote = char;
			continue;
		}
		if (char === "(" || char === "[") {
			depth++;
		} else if (char === ")" || char === "]") {
			depth--;
		} else if ((i === value.length || /\s/.test(char)) && depth === 0) {
			const component = value.slice(start, i).trim();
			if (component) {
				components.push(component);
			}
			start = i + 1;
		}
	}
	return components;
}

function isCustomIdent(value: string): boolean {
	return (
		/^-?[A-Za-z_][\w-]*$/.test(value) && value !== "auto" && value !== "span"
	);
}

// css-grid-2 §8.3.2: an omitted end repeats the start only when the
// start is a name. `grid-column: main` is the whole area; `grid-column:
// 2` is one track.
function expandGridPlacementPair(
	value: string,
	start: string,
	end: string,
): Record<string, string> {
	const groups = splitSlashGroups(value);
	const first = groups[0] || "auto";
	const second = groups.length > 1 && groups[1]
		? groups[1]
		: isCustomIdent(first) ? first : "auto";
	return {[start]: first, [end]: second};
}

// css-grid-2 §8.4: each omitted value falls back to the one across from
// it by the same custom-ident rule.
function expandGridArea(value: string): Record<string, string> {
	const groups = splitSlashGroups(value);
	const rowStart = groups[0] || "auto";
	const fallback = (index: number, from: string): string =>
		groups.length > index && groups[index]
			? groups[index]
			: isCustomIdent(from) ? from : "auto";
	const columnStart = fallback(1, rowStart);
	const rowEnd = fallback(2, rowStart);
	const columnEnd = fallback(3, columnStart);
	return {
		"grid-row-start": rowStart,
		"grid-column-start": columnStart,
		"grid-row-end": rowEnd,
		"grid-column-end": columnEnd,
	};
}

// css-grid-2 §7.4: rows / columns, or the visual form with area-name
// strings.
function expandGridTemplate(value: string): Record<string, string> {
	const text = value.trim();
	if (!text || text === "none") {
		return {
			"grid-template-rows": "none",
			"grid-template-columns": "none",
			"grid-template-areas": "none",
		};
	}

	if (!text.includes('"') && !text.includes("'")) {
		const groups = splitSlashGroups(text);
		return {
			"grid-template-rows": groups[0] || "none",
			"grid-template-columns": groups[1] || "none",
			"grid-template-areas": "none",
		};
	}

	// The visual form: everything up to the last top-level slash states the
	// rows, and the slash group after it, if any, states the columns.
	const groups = splitSlashGroups(text);
	const rowsText = groups[0];
	const columns = groups.length > 1 ? groups.slice(1).join(" / ") : "none";

	const strings: string[] = [];
	const rowTracks: string[] = [];
	// The names of the line between two rows, which both can state.
	let names: string[] = [];
	let size: string | null = null;
	const endRow = (): void => {
		// A row with no size is `auto`, written out so the track list stays
		// positional.
		if (strings.length > 0) {
			rowTracks.push(size ?? "auto");
		}
		if (names.length > 0) {
			rowTracks.push(`[${names.join(" ")}]`);
		}
		names = [];
		size = null;
	};
	for (const component of splitGridComponents(rowsText)) {
		if (component.startsWith("[")) {
			names.push(
				...component.slice(1, -1).split(WHITESPACE_RUN).filter(Boolean),
			);
		} else if (component.startsWith('"') || component.startsWith("'")) {
			endRow();
			strings.push(component);
		} else {
			size = component;
		}
	}
	endRow();

	return {
		"grid-template-rows": rowTracks.length > 0 ? rowTracks.join(" ") : "none",
		"grid-template-columns": columns,
		"grid-template-areas": strings.length > 0 ? strings.join(" ") : "none",
	};
}

// css-grid-2 §7.4: the explicit grid, or one axis against an `auto-flow`
// that sizes the other's implicit tracks. Resets every longhand it
// covers.
function expandGrid(value: string): Record<string, string> {
	const text = value.trim();
	const reset = {
		"grid-auto-flow": "row",
		"grid-auto-rows": "auto",
		"grid-auto-columns": "auto",
	};
	if (!/\bauto-flow\b/.test(text)) {
		return {...expandGridTemplate(text), ...reset};
	}

	const groups = splitSlashGroups(text);
	if (groups.length !== 2) {
		return {...expandGridTemplate(text), ...reset};
	}

	const flowInSecond = /\bauto-flow\b/.test(groups[1]);
	const flowGroup = flowInSecond ? groups[1] : groups[0];
	const otherGroup = flowInSecond ? groups[0] : groups[1];
	const dense = /\bdense\b/.test(flowGroup);
	const sizes = splitGridComponents(flowGroup)
		.filter((token) => token !== "auto-flow" && token !== "dense")
		.join(" ");

	// The axis the flow runs along takes the implicit sizes. The other axis
	// takes the explicit track list written across the slash.
	return flowInSecond
		? {
			"grid-template-rows": otherGroup || "none",
			"grid-template-columns": "none",
			"grid-template-areas": "none",
			"grid-auto-flow": dense ? "column dense" : "column",
			"grid-auto-columns": sizes || "auto",
			"grid-auto-rows": "auto",
		}
		: {
			"grid-template-columns": otherGroup || "none",
			"grid-template-rows": "none",
			"grid-template-areas": "none",
			"grid-auto-flow": dense ? "row dense" : "row",
			"grid-auto-rows": sizes || "auto",
			"grid-auto-columns": "auto",
		};
}

const EASING_FUNCTION_NAMES = new Set(["linear", "cubic-bezier", "steps"]);

function isEasingValue(token: string): boolean {
	const node = getSingleValueNode(token);
	if (!node) {
		return false;
	}
	if (node.type === "Identifier") {
		return EASING_KEYWORDS.has(toASCIILowercase(node.name ?? ""));
	}
	return (
		node.type === "Function" &&
		EASING_FUNCTION_NAMES.has(toASCIILowercase(node.name ?? ""))
	);
}

// The first time is the duration and the second is the delay.
function expandTransition(value: string): Record<string, string> {
	const properties: string[] = [];
	const durations: string[] = [];
	const delays: string[] = [];
	const easings: string[] = [];
	const behaviors: string[] = [];
	for (const item of splitCommaList(value)) {
		let property = "";
		let easing = "";
		let behavior = "";
		const times: string[] = [];
		for (const token of splitComponents(item)) {
			const lower = toASCIILowercase(token);
			if (times.length < 2 && getCSSTimeMs(token) !== null) {
				times.push(lower);
			} else if (!easing && isEasingValue(token)) {
				easing = lower;
			} else if (
				!behavior && (lower === "normal" || lower === "allow-discrete")
			) {
				behavior = lower;
			} else if (!property) {
				property = token.startsWith("--") ? token : lower;
			}
		}
		properties.push(property || "all");
		durations.push(times[0] ?? "0s");
		delays.push(times[1] ?? "0s");
		easings.push(easing || "ease");
		behaviors.push(behavior || "normal");
	}
	if (properties.length === 0) {
		return {};
	}
	return {
		"transition-property": properties.join(", "),
		"transition-duration": durations.join(", "),
		"transition-timing-function": easings.join(", "),
		"transition-delay": delays.join(", "),
		"transition-behavior": behaviors.join(", "),
	};
}

// For a value whose grammar the index rejects (a substitution) but
// which still declares the lines it spells out.
const DECORATION_STYLE_KEYWORDS = new Set([
	"solid",
	"double",
	"dotted",
	"dashed",
	"wavy",
]);

const DECORATION_LINE_KEYWORDS = new Set([
	"none",
	"underline",
	"overline",
	"line-through",
	"blink",
	"spelling-error",
	"grammar-error",
]);

// In grammar order. The property index lists a box's sides
// alphabetically, but the grammar runs top, right, bottom, left.
// Each white-space keyword as the white-space-collapse and text-wrap-mode
// it stands for (css-text-4 §3).
const WHITE_SPACE_KEYWORDS: Record<string, readonly [string, string]> = {
	normal: ["collapse", "wrap"],
	pre: ["preserve", "nowrap"],
	nowrap: ["collapse", "nowrap"],
	"pre-wrap": ["preserve", "wrap"],
	"break-spaces": ["break-spaces", "wrap"],
	"pre-line": ["preserve-breaks", "wrap"],
};

// The names of the UA's own fonts, which `font` can name alone. A terminal
// has one font, so they are left whole rather than decomposed.
const SYSTEM_FONTS = new Set([
	"caption",
	"icon",
	"menu",
	"message-box",
	"small-caption",
	"status-bar",
]);

const FONT_VARIANT_LONGHANDS = [
	"font-variant-ligatures",
	"font-variant-alternates",
	"font-variant-numeric",
	"font-variant-east-asian",
	"font-variant-position",
	"font-variant-emoji",
];

function matchesProperty(property: string, text: string): boolean {
	return CSSTree.syntax.lexer.matchProperty(property, text).matched !== null;
}

/**
 * css-fonts-4 §2.8: `[ <'font-style'> || <font-variant-css2> ||
 * <'font-weight'> || <font-width-css3> ]? <'font-size'> [ / <'line-height'> ]?
 * <'font-family'>#`. Each longhand the value leaves out is reset to its
 * initial value, the font-variant ones among them. Null for a system font
 * or a value that does not parse.
 */
/**
 * A CSS font shorthand as a canvas keeps it: the value serialized without
 * its line height, as HTML's canvas font attribute reads back, and the
 * longhands it sets. Null for a value the shorthand grammar rejects.
 */
interface CanvasFont {
	readonly serialized: string;
	readonly longhands: Readonly<Record<string, string>>;
}

// A canvas script sets the same few fonts over and over, often once per
// glyph, and parsing the shorthand is far slower than drawing the glyph.
const canvasFonts = new Map<string, CanvasFont | null>();
const CANVAS_FONT_CACHE_SIZE = 256;

export function parseCanvasFont(value: string): CanvasFont | null {
	const cached = canvasFonts.get(value);
	if (cached !== undefined) {
		return cached;
	}
	const longhands = expandFont(splitComponents(value));
	let font: CanvasFont | null = null;
	if (longhands !== null) {
		const words = [
			longhands["font-style"],
			longhands["font-variant-caps"],
			longhands["font-weight"],
			longhands["font-stretch"],
		].filter((word) => word !== "normal");
		words.push(longhands["font-size"], longhands["font-family"]);
		font = {serialized: words.join(" "), longhands};
	}
	if (canvasFonts.size >= CANVAS_FONT_CACHE_SIZE) {
		canvasFonts.clear();
	}
	canvasFonts.set(value, font);
	return font;
}

function expandFont(tokens: string[]): Record<string, string> | null {
	if (tokens.length === 1 && SYSTEM_FONTS.has(toASCIILowercase(tokens[0]))) {
		return null;
	}
	const out: Record<string, string> = {
		"font-style": "normal",
		"font-variant-caps": "normal",
		"font-weight": "normal",
		"font-stretch": "normal",
		"line-height": "normal",
	};
	for (const longhand of FONT_VARIANT_LONGHANDS) {
		out[longhand] = "normal";
	}
	const set = new Set<string>();
	let i = 0;
	for (; i < tokens.length; i++) {
		const token = tokens[i];
		const lower = toASCIILowercase(token);
		const size = token.split("/")[0];
		if (size !== "" && matchesProperty("font-size", size)) {
			break;
		}
		if (set.size >= 4) {
			return null;
		}
		if (lower === "normal") {
			set.add(`normal${set.size}`);
		} else if (
			lower === "oblique" && /deg|rad|turn/i.test(tokens[i + 1] ?? "")
		) {
			out["font-style"] = `oblique ${tokens[++i]}`;
			set.add("font-style");
		} else if (!set.has("font-style") && matchesProperty("font-style", token)) {
			out["font-style"] = lower;
			set.add("font-style");
		} else if (!set.has("font-variant-caps") && lower === "small-caps") {
			out["font-variant-caps"] = lower;
			set.add("font-variant-caps");
		} else if (
			!set.has("font-weight") && matchesProperty("font-weight", token)
		) {
			out["font-weight"] = lower;
			set.add("font-weight");
		} else if (
			!set.has("font-stretch") && matchesProperty("font-stretch", token)
		) {
			out["font-stretch"] = lower;
			set.add("font-stretch");
		} else {
			return null;
		}
	}
	if (i >= tokens.length) {
		return null;
	}
	// The size, and a line height after a slash, whether spaced or not.
	const rest = tokens.slice(i).join(" ");
	const match = /^([^\s/]+)\s*(?:\/\s*([^\s]+))?\s+(.+)$/.exec(rest);
	if (match === null) {
		return null;
	}
	const [, size, lineHeight, family] = match;
	if (
		!matchesProperty("font-size", size) ||
		(lineHeight !== undefined && !matchesProperty("line-height", lineHeight)) ||
		!matchesProperty("font-family", family)
	) {
		return null;
	}
	out["font-size"] = size;
	if (lineHeight !== undefined) {
		out["line-height"] = lineHeight;
	}
	out["font-family"] = family;
	return out;
}

const TEXT_WRAP_MODES = new Set(["wrap", "nowrap"]);
const TEXT_WRAP_STYLES = new Set(["auto", "balance", "stable", "pretty"]);

const SHORTHAND_LONGHANDS = new Map<string, readonly string[]>();

// How a shorthand's value serializes, classified once.
type ShorthandShape =
	"box" |
	"radius" |
	"pair" |
	"line" |
	"border" |
	"grid-line" |
	"grid-template" |
	"sequence";

const SHORTHAND_SHAPES = new Map<string, ShorthandShape>();

// The shorthands whose longhands take the value by the shorthand's shape:
// one value per edge, one per end of an axis, or the width, style and
// color of a line. Other shorthands of those shapes are kept whole.
const SHAPED_SHORTHANDS = new Set([
	"border-color",
	"border-style",
	"border-width",
	"inset",
	"margin",
	"padding",
	// The flow-relative pairs (css-logical-1 §4): one value for both ends
	// of the axis, or one for each.
	"border-block-color",
	"border-block-style",
	"border-block-width",
	"border-inline-color",
	"border-inline-style",
	"border-inline-width",
	"inset-block",
	"inset-inline",
	"margin-block",
	"margin-inline",
	"padding-block",
	"padding-inline",
	"gap",
	// The legacy spelling of `gap`, which browsers still accept. Its
	// longhands share a cascade slot with row-gap/column-gap, so declaring
	// them is declaring the modern pair.
	"grid-gap",
	"overflow",
	// One line on four edges, on both ends of an axis, or on one edge.
	"border",
	"border-block",
	"border-inline",
	"border-top",
	"border-right",
	"border-bottom",
	"border-left",
	"border-block-start",
	"border-block-end",
	"border-inline-start",
	"border-inline-end",
	"outline",
]);

// Serialized from their longhands on read, so the shorthand itself is
// not kept.
const SERIALIZED_SHORTHANDS = new Set([
	"background-position",
	"margin",
	"padding",
	"inset-block",
	"inset-inline",
	"margin-block",
	"margin-inline",
	"padding-block",
	"padding-inline",
]);

// Declarations are consulted per property, so a shorthand that is never
// expanded to longhands does not exist downstream. Order is preserved,
// so an explicit longhand after a shorthand still overrides it. A
// shorthand keeps its own entry so `getPropertyValue("border")` returns
// what was authored, except margin, padding and border-radius, whose
// computed values are serialized from the longhands the kept shorthand
// would shadow.
export function expandShorthands(
	declarations: Record<string, string>,
): Record<string, string> {
	const out: Record<string, string> = Object.create(null);
	for (const [property, value] of Object.entries(declarations)) {
		const values = splitComponents(value);
		const shape = SHAPED_SHORTHANDS.has(property)
			? SHORTHAND_SHAPES.get(property)
			: undefined;
		if (shape === "box" || shape === "pair") {
			const spread = shape === "box" ? perEdge(values) : perEnd(values);
			SHORTHAND_LONGHANDS.get(property)!.forEach((longhand, i) => {
				out[longhand] = spread[i];
			});
		} else if (shape !== undefined) {
			const {width, lineStyle, color} = splitLineValue(property, value);
			const line: Record<string, string | null | undefined> = {
				width: width ?? "medium",
				style: lineStyle ?? "none",
				color,
			};
			for (const longhand of SHORTHAND_LONGHANDS.get(property)!) {
				const component = line[longhand.slice(longhand.lastIndexOf("-") + 1)];
				if (
					component && !CSS_RESET_ONLY_LONGHANDS[property]?.includes(longhand)
				) {
					out[longhand] = component;
				}
			}
		}
		switch (property) {
			// css-fonts-4 §6.1: `normal` and `none` are whole values; otherwise
			// each keyword belongs to the one longhand whose grammar takes it,
			// and an unstated longhand resets to normal.
			case "font-variant": {
				const longhands = SHORTHAND_LONGHANDS.get("font-variant")!;
				const lower = toASCIILowercase(value.trim());
				if (lower === "normal" || lower === "none") {
					for (const longhand of longhands) {
						out[longhand] =
							lower === "none" &&
							longhand === "font-variant-ligatures"
								? "none"
								: "normal";
					}
					break;
				}
				const assigned = new Map<string, string[]>();
				let valid = true;
				for (const component of values) {
					const longhand = longhands.find(
						(candidate) =>
							CSSTree.syntax.lexer.matchProperty(
								candidate,
								component,
							).matched !==
							null,
					);
					if (longhand === undefined) {
						valid = false;
						break;
					}
					assigned.set(longhand, [
						...(assigned.get(longhand) ?? []),
						component,
					]);
				}
				if (!valid) {
					break;
				}
				for (const longhand of longhands) {
					out[longhand] = assigned.get(longhand)?.join(" ") ?? "normal";
				}
				break;
			}
			// css-text-4 §3: white-space is a shorthand for how white space
			// collapses and whether lines wrap. The shorthand keeps its own
			// entry, like border's, for the declared value.
			case "white-space": {
				const longhands = WHITE_SPACE_KEYWORDS[toASCIILowercase(value.trim())];
				if (longhands !== undefined) {
					out["white-space-collapse"] = longhands[0];
					out["text-wrap-mode"] = longhands[1];
				}
				break;
			}
			case "font": {
				const longhands = expandFont(values);
				if (longhands !== null) {
					Object.assign(out, longhands);
				}
				break;
			}
			// css-text-4 §6.1: `<'text-wrap-mode'> || <'text-wrap-style'>`, the
			// unstated one at its initial value.
			case "text-wrap": {
				let mode = "wrap";
				let style = "auto";
				let valid = values.length > 0 && values.length <= 2;
				for (const token of values.map((part) => toASCIILowercase(part))) {
					if (TEXT_WRAP_MODES.has(token)) {
						mode = token;
					} else if (TEXT_WRAP_STYLES.has(token)) {
						style = token;
					} else {
						valid = false;
					}
				}
				if (valid) {
					out["text-wrap-mode"] = mode;
					out["text-wrap-style"] = style;
				}
				break;
			}
			case "border-image":
				Object.assign(out, expandBorderImage(value));
				break;
			case "border-radius": {
				const corners = expandBorderRadius(value);
				if (Object.keys(corners).length === 0) {
					break;
				}
				Object.assign(out, corners);
				// The shorthand itself is serialized from these on read.
				continue;
			}
			case "grid-row":
				Object.assign(
					out,
					expandGridPlacementPair(value, "grid-row-start", "grid-row-end"),
				);
				break;
			case "grid-column":
				Object.assign(
					out,
					expandGridPlacementPair(
						value,
						"grid-column-start",
						"grid-column-end",
					),
				);
				break;
			case "grid-area":
				Object.assign(out, expandGridArea(value));
				break;
			case "grid-template":
				Object.assign(out, expandGridTemplate(value));
				break;
			case "grid":
				Object.assign(out, expandGrid(value));
				break;
			case "flex": {
				Object.assign(out, expandFlex(value) ?? {});
				break;
			}
			case "flex-flow": {
				Object.assign(out, expandFlexFlow(value));
				break;
			}
			case "place-content":
				Object.assign(
					out,
					expandPlace(value, "align-content", "justify-content"),
				);
				break;
			case "place-items":
				Object.assign(out, expandPlace(value, "align-items", "justify-items"));
				break;
			case "place-self":
				Object.assign(out, expandPlace(value, "align-self", "justify-self"));
				break;
			case "list-style":
				Object.assign(out, expandListStyle(value));
				break;
			case "background":
				Object.assign(out, expandBackground(value));
				break;
			case "background-position":
				Object.assign(out, expandBackgroundPosition(value));
				break;
			case "transition":
				Object.assign(out, expandTransition(value));
				break;
			case "text-decoration": {
				// `<line> || <style> || <color> || <thickness>`. The line and
				// the style have a terminal rendering, and they are what the
				// painter reads. A style left out is reset to solid.
				const traced = getGrammarTerms(property, value);
				const line = (
					traced
						? traced
							.filter((component) =>
								component.terms.includes("text-decoration-line"),
							)
							.map((component) => component.text)
						: values.filter((token) =>
							DECORATION_LINE_KEYWORDS.has(toASCIILowercase(token)),
						)
				).join(" ");
				if (line) {
					out["text-decoration-line"] = line;
				}
				const style = traced
					? traced.find((component) =>
						component.terms.includes("text-decoration-style"),
					)?.text
					: values.find((token) =>
						DECORATION_STYLE_KEYWORDS.has(toASCIILowercase(token)),
					);
				out["text-decoration-style"] = style ?? "solid";
				// A color left out is reset to currentcolor.
				out["text-decoration-color"] =
					(
						traced
							? traced.find((component) =>
								component.terms.includes("text-decoration-color"),
							)?.text
							: values.find((token) =>
								parseColor(token) !== null ||
							toASCIILowercase(token) === "currentcolor",
							)
					) ?? "currentcolor";
				break;
			}
		}
		if (!SERIALIZED_SHORTHANDS.has(property)) {
			out[property] = value;
		}
	}
	return out;
}

// Overrides the property index's initial values. A cell grid uses one
// cell for `font-size` where the index says medium.
const CSS_SPEC_DEFAULTS: Record<string, string> = {
	display: "inline",
	"margin-top": "0",
	"margin-right": "0",
	"margin-bottom": "0",
	"margin-left": "0",
	"padding-top": "0",
	"padding-right": "0",
	"padding-bottom": "0",
	"padding-left": "0",
	"border-width": "0",
	"border-style": "none",
	"border-color": "currentColor",
	"border-top-width": "0",
	"border-right-width": "0",
	"border-bottom-width": "0",
	"border-left-width": "0",
	"border-top-style": "none",
	"border-right-style": "none",
	"border-bottom-style": "none",
	"border-left-style": "none",
	"border-top-color": "currentColor",
	"border-right-color": "currentColor",
	"border-bottom-color": "currentColor",
	"border-left-color": "currentColor",
	"background-color": "transparent",
	color: "canvastext",
	// One cell tall. The terminal's font is the grid, so a length in em is
	// a length in cells.
	"font-size": "1px",
	"font-weight": "normal",
	"font-style": "normal",
	"text-decoration": "none",
	"white-space": "normal",
	overflow: "visible",
	position: "static",
	width: "auto",
	height: "auto",
	"flex-direction": "row",
	"flex-wrap": "nowrap",
	// `normal` is CSS's initial value for both, and the one a grid needs:
	// it tells a grid's auto tracks to fill the container. A flex container
	// packs its items at the main-start edge under it, which is what
	// flex-start asks for.
	"justify-content": "normal",
	"align-items": "stretch",
	"align-content": "normal",
	gap: "0",
	"row-gap": "0",
	"column-gap": "0",
	"flex-grow": "0",
	"flex-shrink": "1",
	"flex-basis": "auto",
	"align-self": "auto",
	order: "0",
};

// A property this engine does not lay out still resolves to an initial
// value.
export function getInitialValue(property: string): string {
	return CSS_SPEC_DEFAULTS[property] || CSS_INITIAL_VALUES[property] || "";
}

// The text decorations propagate to descendants rather than inherit
// (css-text-decor-3 §2.1). The painter draws a box's lines over its
// descendants, whose own values stay their own, and a change to one
// reaches them as an inherited property's does.
const PROPAGATED_PROPERTIES = new Set([
	"text-decoration-color",
	"text-decoration-line",
	"text-decoration-style",
	"text-decoration-thickness",
]);

// A custom property inherits too, and is in no list, because there is
// no fixed set of names.
const INHERITED_PROPERTIES = new Set([
	...CSS_INHERITED_PROPERTIES,
	...PROPAGATED_PROPERTIES,
]);

export function isPropagatedProperty(property: string): boolean {
	return PROPAGATED_PROPERTIES.has(property);
}

// A shorthand counts as inherited when any longhand it sets is: a change
// to `font` or `white-space` reaches the children through them.
export function isInheritedProperty(property: string): boolean {
	if (property.startsWith("--") || INHERITED_PROPERTIES.has(property)) {
		return true;
	}
	return SHORTHAND_LONGHANDS.get(property)
		?.some((longhand) => INHERITED_PROPERTIES.has(longhand)) ?? false;
}

export {resolveLengthMath};

export type UnitValue = number | {percentage: number; math?: LengthMath} | null;

/** The same expression with its lengths in another unit. */
export function scaleLengthMath(math: LengthMath, factor: number): LengthMath {
	switch (math.type) {
		case "linear":
			return {...math, length: math.length * factor};
		case "scale":
			return {...math, term: scaleLengthMath(math.term, factor)};
		default:
			return {
				type: math.type,
				terms: math.terms.map((term) => scaleLengthMath(term, factor)),
			};
	}
}

export function resolvePercentage(
	value: {percentage: number; math?: LengthMath},
	basis: number,
): number {
	return value.math
		? resolveLengthMath(value.math, basis)
		: (value.percentage / 100) * basis;
}

/**
 * A length plus a share of a basis, as a percentage. Null for a min() or
 * max() that waits for the basis, which is no one sum of the two.
 */
export function toLinearLength(
	math: LengthMath,
): {length: number; percent: number} | null {
	switch (math.type) {
		case "linear":
			return {length: math.length, percent: math.percent};
		case "scale": {
			const term = toLinearLength(math.term);
			return term &&
				{
					length: term.length * math.factor,
					percent: term.percent * math.factor,
				};
		}
		case "sum": {
			const total = {length: 0, percent: 0};
			for (const term of math.terms) {
				const linear = toLinearLength(term);
				if (linear === null) {
					return null;
				}
				total.length += linear.length;
				total.percent += linear.percent;
			}
			return total;
		}
		default:
			return hasPercent(math)
				? null
				: {length: resolveLengthMath(math, 0), percent: 0};
	}
}

function hasPercent(math: LengthMath): boolean {
	switch (math.type) {
		case "linear":
			return math.percent !== 0;
		case "scale":
			return hasPercent(math.term);
		default:
			return math.terms.some(hasPercent);
	}
}

const MATH_NAMES =
	"calc|min|max|clamp|round|mod|rem|abs|sign|hypot|sqrt|pow|exp";
const HAS_MATH = new RegExp(`(?:${MATH_NAMES})\\(`, "i");
const MATH_FUNCTION = new RegExp(`(?<![\\w-])(${MATH_NAMES})\\(`, "gi");

// Past this many, a min() or max() is left as written rather than
// computed, so a page cannot make one cost what its length allows.
const MAX_COMPARISON_ARGUMENTS = 1024;

const MATH_FUNCTIONS = new Set(["calc", "min", "max", "clamp"]);
const MAX_MATH_DEPTH = 32;

// A number is a factor, for the `*` and `/` that take one.
type MathOperand = LengthMath | number;

function readMathOperator(node: CSSTree.ValueNode | undefined): string | null {
	return node?.type === "Operator" ? (node.value ?? "").trim() : null;
}

function parseMathSum(
	nodes: CSSTree.ValueNode[],
	depth: number,
): MathOperand | null {
	let position = 0;
	const product = (): MathOperand | null => {
		let left = parseMathOperand(nodes[position++], depth);
		for (;;) {
			const operator = readMathOperator(nodes[position]);
			if (left === null || (operator !== "*" && operator !== "/")) {
				return left;
			}
			position++;
			const right = parseMathOperand(nodes[position++], depth);
			if (right === null) {
				return null;
			}
			if (operator === "/") {
				if (typeof right !== "number" || right === 0) {
					return null;
				}
				left = typeof left === "number"
					? left / right
					: {type: "scale", term: left, factor: 1 / right};
			} else if (typeof left === "number") {
				left = typeof right === "number"
					? left * right
					: {type: "scale", term: right, factor: left};
			} else if (typeof right === "number") {
				left = {type: "scale", term: left, factor: right};
			} else {
				return null;
			}
		}
	};
	let total = product();
	while (total !== null && position < nodes.length) {
		const operator = readMathOperator(nodes[position++]);
		const right = product();
		if (
			(operator !== "+" && operator !== "-") ||
			right === null ||
			typeof total !== typeof right
		) {
			return null;
		}
		if (typeof total === "number") {
			total += (operator === "-" ? -1 : 1) * (right as number);
		} else {
			const term = right as LengthMath;
			total = {
				type: "sum",
				terms: [
					total,
					operator === "-" ? {type: "scale", term, factor: -1} : term,
				],
			};
		}
	}
	return total;
}

function parseMathOperand(
	node: CSSTree.ValueNode | undefined,
	depth: number,
): MathOperand | null {
	if (!node || depth > MAX_MATH_DEPTH) {
		return null;
	}
	const number = parseFloat(node.value ?? "");
	switch (node.type) {
		case "Number":
			return Number.isFinite(number) ? number : null;
		case "Percentage":
			return Number.isFinite(number)
				? {type: "linear", length: 0, percent: number}
				: null;
		case "Dimension":
			return Number.isFinite(number) &&
				toASCIILowercase(node.unit ?? "") === "px"
				? {type: "linear", length: number, percent: 0}
				: null;
		case "Parentheses":
			return parseMathSum(node.children?.toArray() ?? [], depth + 1);
		case "Function":
			return parseMathFunction(node, depth + 1);
		default:
			return null;
	}
}

function parseMathFunction(
	node: CSSTree.ValueNode,
	depth: number,
): LengthMath | null {
	const name = toASCIILowercase(node.name ?? "");
	if (!MATH_FUNCTIONS.has(name)) {
		return null;
	}
	const terms: LengthMath[] = [];
	let argument: CSSTree.ValueNode[] = [];
	for (const child of [...(node.children?.toArray() ?? []), null]) {
		if (child !== null && readMathOperator(child) !== ",") {
			argument.push(child);
			continue;
		}
		const term = parseMathSum(argument, depth);
		if (
			term === null ||
			typeof term === "number" ||
			terms.length >= MAX_COMPARISON_ARGUMENTS
		) {
			return null;
		}
		terms.push(term);
		argument = [];
	}
	switch (name) {
		case "calc":
			return terms.length === 1 ? terms[0] : null;
		case "clamp":
			// clamp(low, value, high) is max(low, min(value, high)).
			return terms.length === 3
				? {
					type: "max",
					terms: [terms[0], {type: "min", terms: [terms[1], terms[2]]}],
				}
				: null;
		default:
			return {type: name as "min" | "max", terms};
	}
}

/**
 * A math function as a length: px when nothing in it waits for a
 * basis. Null when the node is not one this reads.
 */
function parseMathLength(node: CSSTree.ValueNode): UnitValue {
	if (node.type !== "Function") {
		return null;
	}
	const math = parseMathFunction(node, 0);
	if (math === null) {
		return null;
	}
	return hasPercent(math) ? {percentage: 0, math} : resolveLengthMath(math, 0);
}

// The legacy alignments `<center>` and `align` give, which every browser
// keeps: they align lines as their plain names do, and also line up the
// block-level boxes inside. Chrome spells them -webkit-, Firefox -moz-.
export function getLegacyAlignment(
	textAlign: string,
): "left" | "center" | "right" | null {
	const match = /^-(?:webkit|moz)-(left|center|right)$/i.exec(textAlign.trim());
	return match
		? (toASCIILowercase(match[1]) as "left" | "center" | "right")
		: null;
}

/** text-align with the legacy spellings read as the plain ones. */
export function getLineAlignment(textAlign: string): string {
	return getLegacyAlignment(textAlign) ?? textAlign;
}

// The unit collapses to the count (px and ch both measure one cell), and
// a percentage keeps its mark for the caller to resolve against a basis.
function getLeadingUnitValue(value: string): UnitValue {
	const nodes = value ? getCSSValueChildren(value.trim()) : null;
	const node = nodes?.[0];
	if (!node) {
		return null;
	}
	if (node.type === "Function") {
		return parseMathLength(node);
	}
	const number = parseFloat(node.value ?? "");
	if (!Number.isFinite(number)) {
		return null;
	}
	if (node.type === "Percentage") {
		return {percentage: number};
	}
	if (node.type === "Dimension" || node.type === "Number") {
		return number;
	}
	return null;
}

/**
 * A nonnegative length or percentage. A negative width or padding is
 * invalid CSS and must not reach layout. parseSignedUnitValue keeps the
 * sign.
 */
export function parseUnitValue(value: string): UnitValue {
	const parsed = getLeadingUnitValue(value);
	if (parsed !== null && typeof parsed === "object" && parsed.math) {
		// A math function out of range is clamped into it (css-values-4 §10.12).
		return {
			percentage: 0,
			math: {
				type: "max",
				terms: [{type: "linear", length: 0, percent: 0}, parsed.math],
			},
		};
	}
	const number = typeof parsed === "number"
		? parsed
		: parsed !== null ? parsed.percentage : null;
	return number !== null && number < 0 ? null : parsed;
}

/** Lengths that may be negative. Margins (and offsets) keep the sign. */
export function parseSignedUnitValue(
	value: string,
): ReturnType<typeof parseUnitValue> {
	return getLeadingUnitValue(value ?? "");
}

const ANGLE_DEGREES: Record<string, number> = {
	deg: 1,
	grad: 360 / 400,
	rad: 180 / Math.PI,
	turn: 360,
};

/**
 * A Dimension node's `<angle>` in degrees, the canonical unit CSS
 * serializes every angle in, normalized to [0, 360). Null when not one.
 */
export function readAngle(node: CSSTree.ValueNode): number | null {
	const factor = ANGLE_DEGREES[toASCIILowercase(node.unit ?? "")];
	const number = parseFloat(node.value ?? "");
	if (factor === undefined || !Number.isFinite(number)) {
		return null;
	}
	const degrees = number * factor;
	return ((degrees % 360) + 360) % 360;
}

/** A number-valued property such as flex-grow. Null when not a number. */
export function parseCSSNumber(value: string): number | null {
	const number = parseFloat(value);
	return Number.isFinite(number) ? number : null;
}

/** An integer-valued property such as order or z-index. */
export function parseCSSInteger(value: string): number | null {
	const number = parseCSSNumber(value);
	return number === null ? null : Math.trunc(number);
}

/** One to four lengths in the order top, right, bottom, left, signs kept. */
export function parseEdgeLengths(
	value: string,
): [UnitValue, UnitValue, UnitValue, UnitValue] {
	const parts = splitComponents(value);
	if (parts.length === 0) {
		return [null, null, null, null];
	}
	const [top, right, bottom, left] = perEdge(parts);
	return [
		parseSignedUnitValue(top),
		parseSignedUnitValue(right),
		parseSignedUnitValue(bottom),
		parseSignedUnitValue(left),
	];
}

/**
 * The alignment keyword without its qualifier: `safe center` and
 * `first baseline` name center and baseline.
 */
export function parseAlignmentKeyword(value: string): string {
	const tokens = toASCIILowercase(value.trim())
		.split(WHITESPACE_RUN)
		.filter(Boolean);
	while (tokens.length > 1 && ALIGNMENT_QUALIFIERS.has(tokens[0])) {
		tokens.shift();
	}
	return tokens[0] ?? "";
}

export function parseGridAutoFlow(value: string): {
	column: boolean;
	dense: boolean;
} {
	const tokens = toASCIILowercase(value).split(WHITESPACE_RUN);
	return {column: tokens.includes("column"), dense: tokens.includes("dense")};
}

/**
 * A font weight as a number, 100 to 900. Relative keywords resolve
 * against normal, since a terminal has one bold and one dim and nothing
 * between to be relative to.
 */
export function parseFontWeight(value: string): number {
	switch (toASCIILowercase(value.trim())) {
		case "normal":
			return 400;
		case "bold":
		case "bolder":
			return 700;
		case "lighter":
			return 300;
		default: {
			const number = parseCSSNumber(value);
			return number === null ? 400 : number;
		}
	}
}

export function parseTextDecorationLine(value: string): {
	underline: boolean;
	overline: boolean;
	lineThrough: boolean;
} {
	const tokens = new Set(toASCIILowercase(value).split(WHITESPACE_RUN));
	return {
		underline: tokens.has("underline"),
		overline: tokens.has("overline"),
		lineThrough: tokens.has("line-through"),
	};
}

/** Canvas: the terminal's own background. */
export function isCanvasColor(value: string): boolean {
	return toASCIILowercase(value.trim()) === "canvas";
}

export function isFieldColor(value: string): boolean {
	return toASCIILowercase(value.trim()) === "field";
}

/**
 * Field, an input's background, as a cell color: a step from the
 * terminal's background toward its text, so a field shows where nothing
 * is typed. With 16 colors, bright black on a dark background and light
 * gray on a light one, as nothing nearer is there.
 */
export function getFieldShade(
	scheme: "light" | "dark",
	background: number | null,
	ansi: boolean,
): number {
	const channels = (rgb: number) =>
		[(rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff];
	const dark = background === null
		? scheme === "dark"
		: channels(background).reduce((sum, channel) => sum + channel, 0) < 3 * 128;
	if (ansi) {
		return toCellColor(dark ? 0x808080 : 0xc0c0c0);
	}
	const toward = dark ? 0xff : 0x00;
	const [red, green, blue] = channels(
		background ?? (dark ? 0x000000 : 0xffffff),
	)
		.map((channel) => Math.round(channel + (toward - channel) * 0.12));
	return toCellColor((red << 16) | (green << 8) | blue);
}

/**
 * Highlight, HighlightText, SelectedItem and SelectedItemText. On a
 * terminal the pair means SGR inverse.
 */
export function isHighlightColor(value: string): boolean {
	return /^(?:highlight|selecteditem)(?:text)?$/.test(
		toASCIILowercase(value.trim()),
	);
}

/** The edges a box has, in cells, and the sizes it declares. */
export interface BoxModel {
	width?: number;
	height?: number;
	paddingTop: number;
	paddingRight: number;
	paddingBottom: number;
	paddingLeft: number;
	marginLeft: number;
	marginRight: number;
	// Whether a margin overlaps two borders, so that its size in cells
	// depends on the boxes around the element.
	overlapMargins: boolean;
	borderTopWidth: number;
	borderRightWidth: number;
	borderBottomWidth: number;
	borderLeftWidth: number;
}

/**
 * Border widths, keywords included. thin/medium/thick all become one
 * cell, because the grid cannot distinguish them, and medium is the
 * initial value a bare `border: solid` implies, which must be a VISIBLE
 * border as in a browser.
 */
export function parseBorderWidthValue(
	value: string,
): ReturnType<typeof parseUnitValue> {
	const keyword = toASCIILowercase(value.trim());
	if (keyword === "thin" || keyword === "medium" || keyword === "thick") {
		return 1;
	}
	return parseUnitValue(value);
}

// The longest generated content text, as var() substitution is held.
const MAX_CONTENT_LENGTH = 64 * 1024;

/**
 * width / height, counting cells on both axes. `aspect-ratio: 1` on a box
 * 10 cells wide makes it 10 rows tall. Undefined leaves the box to size
 * itself.
 */
export function parseAspectRatio(value: string): number | undefined {
	if (!value || value.includes("auto")) {
		return undefined;
	}
	const parts = value.split("/");
	if (parts.length > 2) {
		return undefined;
	}
	const width = parseFloat(parts[0]);
	const height = parts.length === 2 ? parseFloat(parts[1]) : 1;
	if (
		!Number.isFinite(width) ||
		!Number.isFinite(height) ||
		width <= 0 ||
		height <= 0
	) {
		return undefined;
	}
	return width / height;
}

// CSS accepts a bare 0 for any length, and bare numbers for the
// properties typed as numbers (line-height, z-index, opacity, ...).
// Those are NOT listed here.
const LENGTH_PROPERTIES = new Set([
	"border-bottom-left-radius",
	"border-bottom-right-radius",
	"border-bottom-width",
	"border-left-width",
	"border-radius",
	"border-right-width",
	"border-top-left-radius",
	"border-top-right-radius",
	"border-top-width",
	"border-width",
	"bottom",
	"column-gap",
	"flex-basis",
	"font-size",
	"gap",
	"height",
	"inset",
	"left",
	"letter-spacing",
	"margin",
	"margin-bottom",
	"margin-left",
	"margin-right",
	"margin-top",
	"max-height",
	"max-width",
	"min-height",
	"min-width",
	"outline-offset",
	"outline-width",
	"padding",
	"padding-bottom",
	"padding-left",
	"padding-right",
	"padding-top",
	"right",
	"row-gap",
	"text-indent",
	"top",
	"width",
	"word-spacing",
]);

// A nonzero length without a unit is invalid CSS, rejected at parse
// time so a lower-priority rule still wins. Terminal authoring makes it
// an easy slip: `padding-top: 1` means nothing, `padding-top: 1px` means
// one cell.
export function isValidDeclaration(
	property: string,
	value: string,
	atRule = "",
): boolean {
	if (!isValidByGrammar(property, value, atRule)) {
		return false;
	}
	if (!LENGTH_PROPERTIES.has(property)) {
		return true;
	}
	// A shorthand is invalid as a WHOLE if one component is, so one bare
	// nonzero Number node rejects the declaration. Only top-level nodes
	// count. A number nested in a calc() is the grammar's business.
	const nodes = getCSSValueChildren(value.trim());
	if (!nodes) {
		return true;
	}
	return !nodes.some(
		(node) => node.type === "Number" && parseFloat(node.value ?? "") !== 0,
	);
}

const SUPPORTED_PROPERTIES = new Set(CSS_PROPERTIES);

export function isSupportedProperty(property: string): boolean {
	return property.startsWith("--") || SUPPORTED_PROPERTIES.has(property);
}

// A declaration is parsed once for every element that declares it, and
// the same handful of values recur across a whole document.
const grammarMatches = new Map<string, boolean>();

// A value that does not match its grammar is not a declaration at all.
// `color: notacolor` is a no-op, not a value. A value with a
// substitution is not checked.
const RELATIVE_COLOR = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(\s*from\s/gi;

// The grammars predate relative colors, so one this engine reads stands
// before them as a color they know.
function replaceRelativeColors(value: string): string {
	let out = "";
	let index = 0;
	RELATIVE_COLOR.lastIndex = 0;
	for (
		let match = RELATIVE_COLOR.exec(value);
		match !== null;
		match = RELATIVE_COLOR.exec(value)
	) {
		let depth = 0;
		let end = match.index;
		for (; end < value.length; end++) {
			if (value[end] === "(") {
				depth++;
			} else if (value[end] === ")" && --depth === 0) {
				break;
			}
		}
		// Unclosed, it runs to the end, as every match after it would.
		if (end >= value.length) {
			break;
		}
		const color = resolveLightDark(value.slice(match.index, end + 1), false);
		// A relative color that fails leaves the declaration invalid, and
		// one inside it is not read again.
		if (parseColor(color) === null) {
			RELATIVE_COLOR.lastIndex = end + 1;
			continue;
		}
		out += value.slice(index, match.index) + "rgb(0 0 0)";
		index = end + 1;
		RELATIVE_COLOR.lastIndex = index;
	}
	return out + value.slice(index);
}

// css-ui-4 §7.2: none, auto, base and base-select, then <compat-auto>
// and <compat-special>, which older content wrote and which behave as
// auto.
const APPEARANCE_KEYWORDS = new Set([
	"none",
	"auto",
	"base",
	"base-select",
	"searchfield",
	"textarea",
	"checkbox",
	"radio",
	"menulist",
	"listbox",
	"meter",
	"progress-bar",
	"button",
	"textfield",
	"menulist-button",
]);

function isValidByGrammar(
	property: string,
	value: string,
	atRule = "",
): boolean {
	if (property.startsWith("--")) {
		return true;
	}
	if (!atRule && !SUPPORTED_PROPERTIES.has(property)) {
		return true;
	}
	const text = value.trim();
	if (!text || CSS_WIDE_KEYWORDS.has(toASCIILowercase(text))) {
		return true;
	}
	if (SUBSTITUTION_FUNCTION.test(text)) {
		return true;
	}
	if (property === "appearance" && !atRule) {
		return APPEARANCE_KEYWORDS.has(toASCIILowercase(text));
	}
	const key = `${atRule}|${property}|${text}`;
	const memoized = grammarMatches.get(key);
	if (memoized !== undefined) {
		return memoized;
	}
	let valid: boolean;
	try {
		const known = replaceRelativeColors(text);
		const match = atRule
			? CSSTree.syntax.lexer.matchAtruleDescriptor(
				atRule.slice(1),
				property,
				known,
			)
			: CSSTree.syntax.lexer.matchProperty(property, known);
		// A descriptor or property the grammars do not describe cannot be
		// checked.
		valid =
			match.matched !== null ||
			/Unknown (?:property|at-rule)/i.test(match.error?.message ?? "");
	} catch (_err) {
		valid = true;
	}
	if (grammarMatches.size > 4096) {
		grammarMatches.clear();
	}
	grammarMatches.set(key, valid);
	return valid;
}

// A marker is separated from its item's text by one cell.
export function withMarkerSeparator(marker: string): string {
	return marker ? `${marker} ` : "";
}

// A content value is a SEQUENCE of components (strings and functions).
// Stripping quotes only when the whole value was one quoted string left
// `"` in the rendered marker.
// A function's text goes through `evaluate`, which answers what it stands
// for, or null to keep it as written.
export function unquoteContent(
	content: string,
	evaluate?: (name: string, args: string) => string | null,
): string {
	let out = "";
	let index = 0;

	while (index < content.length) {
		const char = content[index];

		if (char === '"' || char === "'") {
			// A quote or backslash inside the string is preceded by a
			// backslash, which is spelling, not content.
			let close = index + 1;
			for (; close < content.length && content[close] !== char; close++) {
				if (content[close] === "\\") {
					close++;
				}
			}
			out += content.slice(index + 1, close).replace(/\\(.)/g, "$1");
			index = close + 1;
		} else if (/\s/.test(char)) {
			// Whitespace between components is not rendered.
			index++;
		} else {
			// A function or keyword: copy it verbatim, parens and all.
			let depth = 0;
			let end = index;
			for (; end < content.length; end++) {
				const c = content[end];
				if (c === "(") {
					depth++;
				} else if (c === ")") {
					depth--;
				} else if (depth === 0 && /\s/.test(c)) {
					break;
				}
			}
			const token = content.slice(index, end);
			const call = /^([\w-]+)\(([\s\S]*)\)$/.exec(token);
			out += (call && evaluate?.(toASCIILowercase(call[1]), call[2])) ?? token;
			index = end;
		}
		// attr() and counters() repeat what a page gives them, so the text
		// stops where var() substitution does.
		if (out.length > MAX_CONTENT_LENGTH) {
			return out.slice(0, MAX_CONTENT_LENGTH);
		}
	}

	return out;
}

/** An empty custom property's value, which an empty string cannot be. */
export const EMPTY_CUSTOM_VALUE = " ";

const COLOR_PROPERTIES = new Set(CSS_COLOR_PROPERTIES);

export function isColorProperty(property: string): boolean {
	return COLOR_PROPERTIES.has(property);
}

// Author text (strings, family names, custom idents) is never
// case-folded.
const VERBATIM_PROPERTIES = new Set([
	"background-image",
	"content",
	"counter-increment",
	"counter-reset",
	"font",
	"font-family",
	"grid-area",
	"grid-auto-columns",
	"grid-auto-rows",
	"grid-column",
	"grid-column-end",
	"grid-column-start",
	"grid-row",
	"grid-row-end",
	"grid-row-start",
	"grid-template",
	"grid-template-areas",
	"grid-template-columns",
	"grid-template-rows",
	"list-style-image",
	"quotes",
]);

// One bare identifier computes case-folded.
const IDENTIFIER_VALUE = /^[a-zA-Z][a-zA-Z0-9-]*$/;

const SRGB_COLOR = /^(?:#|(?:rgba?|hsla?|hwb)\()/i;

const OK_LIGHTNESS = /^(okl(?:ab|ch)\(\s*)([+-]?(?:\d+\.?\d*|\.\d+))%/i;

// An oklab() or oklch() lightness as a number, as both values of a color
// serialize it (css-color-4 §15.2).
function serializeOkLightness(value: string): string {
	return value.replace(OK_LIGHTNESS, (_whole, head: string, percent: string) =>
		`${toASCIILowercase(head)}${serializeCSSNumber(String(Number(percent) / 100))}`,
	);
}

// css-color-4 §15.1: a declared sRGB color serializes as rgb() or rgba(),
// and a keyword in lowercase.
function canonicalizeColor(value: string): string {
	if (IDENTIFIER_VALUE.test(value)) {
		return toASCIILowercase(value);
	}
	// Validity is judged on what this returns, so a color the grammar
	// rejects as written, such as `rgb(0, 100%, 100%)`, stays as written.
	if (SRGB_COLOR.test(value) && isValidDeclaration("color", value)) {
		return serializeCSSColor(value) ?? value;
	}
	return serializeOkLightness(value);
}

// Drops the sign and trailing zeros, folds the unit, and gives a
// unitless zero the px a length computes to.
function getComputedNumber(token: string): string {
	const node = getSingleValueNode(token);
	if (!node) {
		return token;
	}
	const number = parseFloat(node.value ?? "");
	if (!Number.isFinite(number)) {
		return token;
	}
	switch (node.type) {
		case "Number":
			return number === 0 ? "0px" : `${number}`;
		case "Percentage":
			return `${number}%`;
		case "Dimension":
			return `${number}${toASCIILowercase(node.unit ?? "")}`;
	}
	return token;
}

const RADIUS_LONGHANDS = new Set([
	"border-top-left-radius",
	"border-top-right-radius",
	"border-bottom-right-radius",
	"border-bottom-left-radius",
]);

// A circular corner states one radius, an elliptical one both.
export function collapseRadius(property: string, value: string): string {
	if (!RADIUS_LONGHANDS.has(property)) {
		return value;
	}
	const parts = value.split(WHITESPACE_RUN).filter(Boolean);
	return parts.length === 2 && parts[0] === parts[1] ? parts[0] : value;
}

// A row's cells, null for a run of dots, which ends a name it touches
// (css-grid-2 §7.3).
function getAreaCells(row: string): Array<string | null> {
	const tokens = row.match(/\.+|[^\s.]+/g) ?? [];
	return tokens.map((token) => token[0] === "." ? null : token);
}

// The spacing an author uses to line up a picture of the grid is not
// part of the value. Every row writes its cells one space apart
// (css-grid-2 §7.3).
function normalizeGridAreas(value: string): string {
	const children = getCSSValueChildren(value);
	if (
		!children ||
		children.length === 0 ||
		children.some((node) => node.type !== "String")
	) {
		return value;
	}
	return children
		.map((node) =>
			`"${getAreaCells(node.value ?? "").map((cell) => cell ?? ".").join(" ")}"`,
		)
		.join(" ");
}

// The one place a declared value becomes its computed spelling.
function normalizeValue(property: string, declared: string): string {
	const value = declared.trim();
	if (property.startsWith("--")) {
		return value || (declared ? EMPTY_CUSTOM_VALUE : "");
	}
	if (!value) {
		return value;
	}
	if (property === "grid-template-areas") {
		return normalizeGridAreas(value);
	}
	if (VERBATIM_PROPERTIES.has(property)) {
		return value;
	}
	if (COLOR_PROPERTIES.has(property)) {
		return serializeOkLightness(serializeCSSColor(value) ?? value);
	}
	if (
		property === "background-position-x" || property === "background-position-y"
	) {
		return splitCommaList(value).map(computePositionOffset).join(", ");
	}
	if (LENGTH_PROPERTIES.has(property)) {
		const lengths = value
			.split(WHITESPACE_RUN)
			.map(getComputedNumber)
			.join(" ");
		return collapseRadius(property, lengths);
	}
	return IDENTIFIER_VALUE.test(value) ? toASCIILowercase(value) : value;
}

// A value on any other property is the same string on every element,
// and interning is all its computation needs.
const ABSOLUTIZED_PROPERTIES = new Set([
	...LENGTH_PROPERTIES,
	"border-spacing",
	// A track list holds lengths inside functions and among keywords, so it
	// absolutizes by token rather than by the whitespace split the length
	// properties use.
	"grid-auto-columns",
	"grid-auto-rows",
	"grid-template",
	"grid-template-columns",
	"grid-template-rows",
	"line-height",
	"text-underline-offset",
	"vertical-align",
]);

// font-size resolves against the parent's font size, line-height
// against the element's own. Every other percentage stays until used.
const FONT_RELATIVE_PERCENTAGES = new Set(["font-size", "line-height"]);

export function isFontRelativePercentage(property: string): boolean {
	return FONT_RELATIVE_PERCENTAGES.has(property);
}

const RELATIVE_UNIT =
	/[\d.](?:r?em|ex|ch|ic|r?lh|vw|vh|vmin|vmax|in|cm|mm|q|pt|pc)\b/i;

// `contextual` means computing the value needs the element (a relative
// length, a calc(), a font-relative percentage). Decided once per
// declared text, so the common case is still just two map lookups.
// `schemed` means it holds a light-dark(), which only the element's used
// color scheme decides.
interface ComputedEntry {
	value: string;
	contextual: boolean;
	schemed: boolean;
}

const EMPTY_ENTRY: ComputedEntry = {
	value: "",
	contextual: false,
	schemed: false,
};

const LIGHT_DARK = /(?<![\w-])light-dark\(/i;

// What light-dark() in a value resolved to, by scheme.
const lightResolved = new Map<string, string>();
const darkResolved = new Map<string, string>();

/**
 * The value with each light-dark() replaced by its first argument in a
 * light scheme and its second in a dark one (CSS Color 5 §4), so either
 * argument may hold another. One pass: the parentheses are matched once,
 * and a chosen argument is read where it stands before the rest.
 */
export function resolveLightDark(value: string, dark: boolean): string {
	if (!LIGHT_DARK.test(value)) {
		return value;
	}
	const cache = dark ? darkResolved : lightResolved;
	let resolved = cache.get(value);
	if (resolved === undefined) {
		resolved = resolveLightDarkOnce(value, dark);
		if (cache.size >= 512) {
			cache.clear();
		}
		cache.set(value, resolved);
	}
	return resolved;
}

function resolveLightDarkOnce(value: string, dark: boolean): string {
	// Each "(" by index: its ")" and the first comma between them at its
	// own depth, or -1.
	const close = new Int32Array(value.length).fill(-1);
	const comma = new Int32Array(value.length).fill(-1);
	const open: number[] = [];
	for (let index = 0; index < value.length; index++) {
		const char = value[index];
		if (char === "(") {
			open.push(index);
		} else if (char === ")") {
			const at = open.pop();
			if (at !== undefined) {
				close[at] = index;
			}
		} else if (char === "," && open.length > 0) {
			const at = open[open.length - 1];
			if (comma[at] === -1) {
				comma[at] = index;
			}
		}
	}
	// What is left to read: ranges of the value, the innermost last.
	const ranges: Array<[number, number]> = [[0, value.length]];
	let out = "";
	let quote = "";
	while (ranges.length > 0) {
		const range = ranges[ranges.length - 1];
		const index = range[0];
		if (index >= range[1]) {
			ranges.pop();
			continue;
		}
		const char = value[index];
		range[0] = index + 1;
		if (char === "\\") {
			out += value.slice(index, Math.min(index + 2, range[1]));
			range[0] = Math.min(index + 2, range[1]);
			continue;
		}
		if (quote !== "") {
			out += char;
			if (char === quote) {
				quote = "";
			}
			continue;
		}
		if (char === "\"" || char === "'") {
			quote = char;
			out += char;
			continue;
		}
		const paren = index + "light-dark".length;
		if (
			(char === "l" || char === "L") &&
			value[paren] === "(" &&
			toASCIILowercase(value.slice(index, paren)) === "light-dark" &&
			!/[\w-]/.test(out[out.length - 1] ?? "")
		) {
			const end = close[paren];
			const split = comma[paren];
			// Unclosed, or not two arguments: the grammar admits no other,
			// and the rest stands as written.
			if (end === -1 || end >= range[1] || split === -1) {
				out += value.slice(index, range[1]);
				range[0] = range[1];
				for (let at = ranges.length - 2; at >= 0; at--) {
					out += value.slice(ranges[at][0], ranges[at][1]);
					ranges[at][0] = ranges[at][1];
				}
				break;
			}
			let from = dark ? split + 1 : paren + 1;
			let to = dark ? end : split;
			while (from < to && /\s/.test(value[from])) {
				from++;
			}
			while (to > from && /\s/.test(value[to - 1])) {
				to--;
			}
			range[0] = end + 1;
			ranges.push([from, to]);
			continue;
		}
		out += char;
	}
	return out;
}

// A document uses a small vocabulary of declared values, so the same
// property/text pair recurs across thousands of elements.
const computedValues = new Map<string, Map<string, ComputedEntry>>();

export function getComputedEntry(
	property: string,
	declared: string,
): ComputedEntry {
	if (!declared) {
		return EMPTY_ENTRY;
	}
	let byValue = computedValues.get(property);
	if (!byValue) {
		byValue = new Map();
		computedValues.set(property, byValue);
	}
	let entry = byValue.get(declared);
	if (entry === undefined) {
		const value = normalizeValue(property, declared);
		entry = {
			value,
			contextual:
				ABSOLUTIZED_PROPERTIES.has(property) &&
				(RELATIVE_UNIT.test(value) ||
					HAS_MATH.test(value) ||
					(FONT_RELATIVE_PERCENTAGES.has(property) && value.includes("%"))),
			// A custom property holds tokens, which resolve where they are used.
			schemed: !property.startsWith("--") && LIGHT_DARK.test(value),
		};
		if (byValue.size >= 512) {
			byValue.clear();
		}
		byValue.set(declared, entry);
	}
	return entry;
}

export function getComputedValueEntry(
	property: string,
	declared: string,
): string {
	return getComputedEntry(property, declared).value;
}

export interface LengthContext {
	font: number;

	// One cell's width in CSS pixels: the advance of every glyph.
	cellWidth: number;

	// One cell along the axis of the property being resolved, for `ch`: a
	// column across, a row down.
	cellAlong: number;

	// Whether that axis runs down the page.
	vertical: boolean;

	// The height of a line as the terminal draws it, for `lh` and `rlh`.
	line: number;

	// For `rem`.
	root: number;
	viewportWidth: number;
	viewportHeight: number;
	// Told when a viewport unit is read.
	readsViewport?: () => void;

	// What a percentage is worth, or null where percentages are kept.
	percent: number | null;
}

// Without a size of its own a document's font is the initial one, a
// cell tall, and a declared size still gets the spec's arithmetic.
export function getFontSize(fontSize: string, initial: number): number {
	const size = parseFloat(fontSize);
	return Number.isFinite(size) ? size : initial;
}

function getUnitFactor(unit: string, context: LengthContext): number | null {
	switch (toASCIILowercase(unit)) {
		case "em":
			return context.font;
		case "rem":
			return context.root;
		// A terminal has no font metrics. Every glyph is one cell, so the
		// x-height a browser would measure is the half-em fallback.
		case "ex":
			return context.font / 2;
		// One cell along the property's axis whatever font size the document
		// declares, so a stylesheet counts cells the same way across and
		// down. CSS takes ch across on both; a cell grid does not.
		case "ch":
			return context.cellAlong;
		// The advance of a CJK ideograph such as U+6C34, which a terminal
		// draws two cells wide and one row tall whatever the font size, as it
		// draws every character in whole cells.
		case "ic":
			return context.vertical ? context.cellAlong : context.cellWidth * 2;
		case "lh":
		case "rlh":
			return context.line;
		case "vw":
			context.readsViewport?.();
			return context.viewportWidth / 100;
		case "vh":
			context.readsViewport?.();
			return context.viewportHeight / 100;
		case "vmin":
			context.readsViewport?.();
			return Math.min(context.viewportWidth, context.viewportHeight) / 100;
		case "vmax":
			context.readsViewport?.();
			return Math.max(context.viewportWidth, context.viewportHeight) / 100;
		// The absolute units, fixed to the pixel as css-values-4 §6.2 fixes
		// them: 96 to the inch.
		case "in":
			return 96;
		case "cm":
			return 96 / 2.54;
		case "mm":
			return 96 / 25.4;
		case "q":
			return 96 / 101.6;
		case "pt":
			return 96 / 72;
		case "pc":
			return 16;
		case "%":
			return context.percent;
		default:
			return null;
	}
}

export const NO_LENGTHS: LengthContext = {
	font: 0,
	cellWidth: 0,
	cellAlong: 0,
	vertical: false,
	line: 0,
	root: 0,
	viewportWidth: 0,
	viewportHeight: 0,
	percent: null,
};

/** Whether a dimension's unit makes it a `<length>`. */
export function isLengthUnit(unit: string): boolean {
	return toASCIILowercase(unit) === "px" ||
		getUnitFactor(unit, NO_LENGTHS) !== null;
}

function absoluteLength(px: number): string {
	return `${Math.round(px * 1e6) / 1e6}px`;
}

const LENGTH_TOKEN = /([+-]?(?:\d+\.?\d*|\.\d+))(%|[a-zA-Z]+)/g;

// What is left is px, the percentages a property keeps until used, and
// anything this engine does not measure, untouched.
export function absolutizeLengths(
	value: string,
	context: LengthContext,
): string {
	const reduced = HAS_MATH.test(value) ? replaceCalc(value, context) : value;
	let out = "";
	let index = 0;
	LENGTH_TOKEN.lastIndex = 0;
	for (
		let match = LENGTH_TOKEN.exec(reduced);
		match !== null;
		match = LENGTH_TOKEN.exec(reduced)
	) {
		const factor = getUnitFactor(match[2], context);
		if (factor === null) {
			continue;
		}
		out +=
			reduced.slice(index, match.index) +
			absoluteLength(parseFloat(match[1]) * factor);
		index = match.index + match[0].length;
	}
	return index === 0 ? reduced : out + reduced.slice(index);
}

function replaceCalc(value: string, context: LengthContext): string {
	let out = "";
	let index = 0;
	MATH_FUNCTION.lastIndex = 0;
	for (
		let found = MATH_FUNCTION.exec(value);
		found !== null;
		found = MATH_FUNCTION.exec(value)
	) {
		const start = found.index;
		out += value.slice(index, start);
		let depth = 0;
		let end = start + found[1].length;
		for (; end < value.length; end++) {
			if (value[end] === "(") {
				depth++;
			} else if (value[end] === ")" && --depth === 0) {
				break;
			}
		}
		const terms = evaluateCalc(value.slice(start, end + 1), context);
		out += terms === null ? value.slice(start, end + 1) : serializeCalc(terms);
		index = end + 1;
		MATH_FUNCTION.lastIndex = index;
	}
	return out + value.slice(index);
}

// A math function of numbers, or null for one this does not know or that
// has no answer.
function callMath(
	name: string,
	args: number[],
	strategy: string,
): number | null {
	const [a, b = 1] = args;
	switch (name) {
		case "min":
			return args.reduce((least, value) => Math.min(least, value));
		case "max":
			return args.reduce((most, value) => Math.max(most, value));
		case "clamp":
			return args.length === 3 ? Math.max(a, Math.min(b, args[2])) : null;
		case "hypot":
			return Math.hypot(...args);
		case "round": {
			const step = Math.abs(b);
			const steps = a / step;
			return step * (
				strategy === "up"
					? Math.ceil(steps)
					: strategy === "down"
						? Math.floor(steps)
						: strategy === "to-zero"
							? Math.trunc(steps)
							: Math.floor(steps + 0.5)
			);
		}
		case "mod":
			return a - b * Math.floor(a / b);
		case "rem":
			return a % b;
		case "pow":
			return a ** b;
		case "abs":
		case "sign":
		case "sqrt":
		case "exp":
			return Math[name](a);
		default:
			return null;
	}
}

// How many arguments a function takes, where that is not any number.
const MATH_ARITY: Record<string, [least: number, most: number]> = {
	round: [1, 2],
	mod: [2, 2],
	rem: [2, 2],
	pow: [2, 2],
	abs: [1, 1],
	sign: [1, 1],
	sqrt: [1, 1],
	exp: [1, 1],
};
const NUMBER_FUNCTIONS = new Set(["sqrt", "exp", "pow"]);

// A math function of terms of one kind, with no percentage to wait for:
// null for anything else, which is left as written.
function evaluateMath(
	name: string,
	args: CalcTerms[],
	strategy: string,
): CalcTerms | null {
	if (name === "" || name === "calc") {
		return args.length === 1 ? args[0] : null;
	}
	const [least, most] = MATH_ARITY[name] ?? [1, MAX_COMPARISON_ARGUMENTS];
	const isNumber =
		args.some((arg) => arg.number !== 0) || NUMBER_FUNCTIONS.has(name);
	if (
		args.length < least ||
		args.length > most ||
		args.some((arg) => arg.percent !== 0 || (isNumber && arg.px !== 0))
	) {
		return null;
	}
	const result = callMath(
		name,
		args.map((arg) => isNumber ? arg.number : arg.px),
		strategy,
	);
	if (result === null || !Number.isFinite(result)) {
		return null;
	}
	return isNumber || name === "sign"
		? {px: 0, percent: 0, number: result}
		: {px: result, percent: 0, number: 0};
}

interface CalcTerms {
	px: number;
	percent: number;
	number: number;
}

// A lone term serializes as itself. A length still carrying a
// percentage keeps the calc() that holds the two together.
function serializeCalc(terms: CalcTerms): string {
	const round = (value: number): number => Math.round(value * 1e6) / 1e6;
	const px = round(terms.px);
	const percent = round(terms.percent);
	const number = round(terms.number);
	if (percent === 0 && px === 0 && number !== 0) {
		return `${number}`;
	}
	if (percent === 0) {
		return `${px}px`;
	}
	if (px === 0 && number === 0) {
		return `${percent}%`;
	}
	return `calc(${px}px ${percent < 0 ? "-" : "+"} ${Math.abs(percent)}%)`;
}

const ROUNDING = /^(?:nearest|up|down|to-zero)$/i;

// css-values-4 asks for at least 20 levels of nesting in a math function.
const MAX_CALC_DEPTH = 100;

// Null for anything this cannot reduce (a percentage in a min(), an
// unsubstituted var()), which leaves the value as written.
function evaluateCalc(body: string, context: LengthContext): CalcTerms | null {
	const matched = body.match(
		/[+-]?(?:\d+\.?\d*|\.\d+)(?:%|[a-zA-Z]+)?|[a-z][\w-]*\(?|[(),*/+-]/gi,
	);
	if (!matched) {
		return null;
	}
	const tokens: readonly string[] = matched;
	let position = 0;
	const peek = (): string | undefined => tokens[position];
	// How many parentheses and signs are open around the term being read.
	// A value nested past the limit is left as written, like any other
	// this cannot reduce, instead of taking a stack frame for each "(" a
	// page sends until the stack runs out.
	// The function's own parenthesis isn't nesting.
	let depth = -1;

	const scale = (terms: CalcTerms, by: number): CalcTerms => ({
		px: terms.px * by,
		percent: terms.percent * by,
		number: terms.number * by,
	});

	function primary(): CalcTerms | null {
		const token = tokens[position++];
		if (token === undefined) {
			return null;
		}
		if (token.endsWith("(")) {
			if (++depth > MAX_CALC_DEPTH) {
				return null;
			}
			const name = toASCIILowercase(token.slice(0, -1));
			let strategy = "nearest";
			if (name === "round" && ROUNDING.test(peek() ?? "")) {
				strategy = toASCIILowercase(tokens[position]);
				position += 2;
			}
			const args: CalcTerms[] = [];
			do {
				const argument = sum();
				if (argument === null) {
					return null;
				}
				args.push(argument);
			} while (tokens[position++] === ",");
			if (tokens[position - 1] !== ")") {
				return null;
			}
			depth--;
			return evaluateMath(name, args, strategy);
		}
		if (token === "-" || token === "+") {
			if (++depth > MAX_CALC_DEPTH) {
				return null;
			}
			const inner = primary();
			depth--;
			return inner === null ? null : scale(inner, token === "-" ? -1 : 1);
		}
		const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(%|[a-zA-Z]+)?$/.exec(token);
		if (!match) {
			return null;
		}
		const number = parseFloat(match[1]);
		if (!match[2]) {
			return {px: 0, percent: 0, number};
		}
		if (match[2] === "px") {
			return {px: number, percent: 0, number: 0};
		}
		if (match[2] === "%" && context.percent === null) {
			return {px: 0, percent: number, number: 0};
		}
		const factor = getUnitFactor(match[2], context);
		if (factor === null) {
			return null;
		}
		return {px: number * factor, percent: 0, number: 0};
	}

	function product(): CalcTerms | null {
		let left = primary();
		while (left !== null && (peek() === "*" || peek() === "/")) {
			const operator = tokens[position++];
			const right = primary();
			if (right === null) {
				return null;
			}
			if (operator === "/") {
				if (right.px !== 0 || right.percent !== 0 || right.number === 0) {
					return null;
				}
				left = scale(left, 1 / right.number);
			} else if (right.px === 0 && right.percent === 0) {
				left = scale(left, right.number);
			} else if (left.px === 0 && left.percent === 0) {
				left = scale(right, left.number);
			} else {
				return null;
			}
		}
		return left;
	}

	function sum(): CalcTerms | null {
		let left = product();
		while (left !== null && (peek() === "+" || peek() === "-")) {
			const operator = tokens[position++];
			const right = product();
			if (right === null) {
				return null;
			}
			const sign = operator === "-" ? -1 : 1;
			left = {
				px: left.px + sign * right.px,
				percent: left.percent + sign * right.percent,
				number: left.number + sign * right.number,
			};
		}
		return left;
	}

	const terms = sum();
	return terms !== null && position === tokens.length ? terms : null;
}

/** A cascade level's declarations: expanded longhands, and which are `!important`. */
export interface DeclarationBlock {
	// In the order declared. A logical property and its physical twin are two
	// names for one cascade slot, so whichever a block declares LAST decides
	// the value.
	declarations: Record<string, string>;
	important: Record<string, boolean> | null;
	// Every longhand an unparsed block could declare. Null once it is parsed.
	names?: readonly string[] | null;
	// Its declarations as written, until it is parsed.
	written?: readonly CSSDeclaration[] | null;
}

/** The names a block declares, or could declare if it is not parsed yet. */
export function getDeclaredNames(block: DeclarationBlock): readonly string[] {
	return block.names ?? Object.keys(block.declarations);
}

/**
 * Whether a custom property's value may use var(). An escape could spell it.
 */
export function mayUseVar(block: DeclarationBlock, name: string): boolean {
	return block.names == null || block.written!.some((each) =>
		each.name === name && /var\(|\\/i.test(each.value));
}

/** A longhand's declared value. Parses the block only if it could have one. */
export function getDeclaredValue(
	block: DeclarationBlock,
	name: string,
): string | undefined {
	return block.names != null && !block.names.includes(name)
		? undefined
		: block.declarations[name];
}

const LINE_COMPONENTS = ["width", "style", "color"] as const;

// One table per inline direction (css-logical-1 §2). This engine
// renders horizontal-tb only, because a terminal's grid is row-major, so
// block-start is always the top edge and `direction` alone decides the
// inline edges. A writing-mode implementation would replace these two
// tables with four more, and nothing else here would change.
const LOGICAL_TO_PHYSICAL: Readonly<Record<
	"ltr" | "rtl",
	Map<string, string>
>> = {
	ltr: new Map(),
	rtl: new Map(),
};

// Both inline longhands can name a physical edge. Which one does is not
// known until an element states its direction.
const PHYSICAL_TO_LOGICAL = new Map<string, readonly string[]>();

{
	const map = (logical: string, ltr: string, rtl = ltr) => {
		LOGICAL_TO_PHYSICAL.ltr.set(logical, ltr);
		LOGICAL_TO_PHYSICAL.rtl.set(logical, rtl);
		for (const physical of ltr === rtl ? [ltr] : [ltr, rtl]) {
			PHYSICAL_TO_LOGICAL.set(physical, [
				...(PHYSICAL_TO_LOGICAL.get(physical) ?? []),
				logical,
			]);
		}
	};
	for (const kind of ["margin", "padding"]) {
		map(`${kind}-block-start`, `${kind}-top`);
		map(`${kind}-block-end`, `${kind}-bottom`);
		map(`${kind}-inline-start`, `${kind}-left`, `${kind}-right`);
		map(`${kind}-inline-end`, `${kind}-right`, `${kind}-left`);
	}
	map("inset-block-start", "top");
	map("inset-block-end", "bottom");
	map("inset-inline-start", "left", "right");
	map("inset-inline-end", "right", "left");
	for (const component of LINE_COMPONENTS) {
		map(`border-block-start-${component}`, `border-top-${component}`);
		map(`border-block-end-${component}`, `border-bottom-${component}`);
		map(
			`border-inline-start-${component}`,
			`border-left-${component}`,
			`border-right-${component}`,
		);
		map(
			`border-inline-end-${component}`,
			`border-right-${component}`,
			`border-left-${component}`,
		);
	}
	// The flow-relative sizes name an axis and no edge, so `direction` does
	// not affect them. Only a vertical writing mode could.
	for (const prefix of ["", "min-", "max-"]) {
		map(`${prefix}block-size`, `${prefix}height`);
		map(`${prefix}inline-size`, `${prefix}width`);
	}
	// `grid-row-gap` and `grid-column-gap` are not flow-relative. They are
	// legacy names of the gap properties (css-align-3 §8.4), and an alias
	// shares its cascade slot: one slot, under whichever name the winning
	// declaration used.
	map("grid-row-gap", "row-gap");
	map("grid-column-gap", "column-gap");
}

export function isFlowRelative(property: string): boolean {
	return LOGICAL_TO_PHYSICAL.ltr.has(property);
}

// Whether the property shares its cascade slot with another name.
export function hasSlotAliases(property: string): boolean {
	return LOGICAL_TO_PHYSICAL.ltr.has(property) ||
		PHYSICAL_TO_LOGICAL.has(property);
}

export function getPhysicalProperty(
	property: string,
	direction: string,
): string | undefined {
	return LOGICAL_TO_PHYSICAL[direction === "rtl" ? "rtl" : "ltr"].get(property);
}

// The OTHER names of the cascade slot a longhand belongs to under
// `direction`. Empty for a longhand with no aliases.
export function getSlotNames(
	property: string,
	direction: string,
): readonly string[] {
	const physical = getPhysicalProperty(property, direction);
	if (physical) {
		return [physical];
	}
	const logical = PHYSICAL_TO_LOGICAL.get(property);
	if (!logical) {
		return [];
	}
	return logical.filter(
		(name) => getPhysicalProperty(name, direction) === property,
	);
}

const GRID_LINE_SHORTHANDS = new Set(["grid-area", "grid-column", "grid-row"]);

// Longhands a shorthand resets but whose values its grammar cannot
// express. A block missing them cannot serialize as the shorthand.
const RESET_ONLY_LONGHANDS = new Map<string, ReadonlySet<string>>(
	Object.entries(CSS_RESET_ONLY_LONGHANDS)
		.map(([shorthand, longhands]) => [shorthand, new Set(longhands)]),
);

for (const [shorthand, all] of Object.entries(CSS_SHORTHANDS)) {
	const reset = CSS_RESET_ONLY_LONGHANDS[shorthand];
	const indexed = reset
		? all.filter((longhand) => !reset.includes(longhand))
		: all;
	const box = getBoxOrder(indexed, EDGES) ?? getBoxOrder(indexed, CORNERS);
	const longhands = box ? [...box, ...(reset ?? [])] : all;
	SHORTHAND_LONGHANDS.set(shorthand, longhands);
	// A corner box whose longhands are radii writes its two axes around a
	// slash rather than one value per corner.
	const radius =
		box !== null && indexed.every((longhand) => longhand.endsWith("-radius"));
	// The grid shorthands write their components around slashes, which no
	// other shorthand's grammar does. A `border` shape states a width, a
	// style and a color once for several sides: four for `border`, the
	// axis's two for `border-block` and `border-inline`.
	SHORTHAND_SHAPES.set(
		shorthand,
		GRID_LINE_SHORTHANDS.has(shorthand)
			? "grid-line"
			: shorthand === "grid" || shorthand === "grid-template"
				? "grid-template"
				: box
					? radius ? "radius" : "box"
					: indexed.length >= 2 * LINE_COMPONENTS.length &&
						LINE_COMPONENTS.every((kind) =>
							indexed.filter((longhand) => longhand.endsWith(`-${kind}`))
								.length === indexed.length / LINE_COMPONENTS.length)
						? "border"
						: indexed.length === LINE_COMPONENTS.length &&
							indexed.every((longhand, index) =>
								longhand.endsWith(`-${LINE_COMPONENTS[index]}`),
							)
							? "line"
							: indexed.length === 2 && axisPair(shorthand, indexed)
								? "pair"
								: "sequence",
	);
}

// ONE property on two axes (`gap`, `overflow`) rather than two side by
// side. An axis pair writes one value when its two agree. A shorthand
// like `flex-flow` instead drops components left at their initial value.
function axisPair(shorthand: string, longhands: readonly string[]): boolean {
	if (longhands.every((longhand) => longhand.startsWith(shorthand))) {
		return true;
	}
	const segment = shorthand.slice(shorthand.lastIndexOf("-") + 1);
	return longhands.every((longhand) => longhand.endsWith(`-${segment}`));
}

// Widest first, with `all` first of all. A vendor-prefixed shorthand
// goes last however wide, since it is not the name to write its
// longhands as.
const LONGHAND_SHORTHANDS = new Map<string, readonly string[]>();

{
	const byLonghand = new Map<string, string[]>();
	for (const [shorthand, longhands] of SHORTHAND_LONGHANDS) {
		for (const longhand of longhands) {
			let shorthands = byLonghand.get(longhand);
			if (!shorthands) {
				byLonghand.set(longhand, (shorthands = []));
			}
			shorthands.push(shorthand);
		}
	}
	for (const [longhand, shorthands] of byLonghand) {
		shorthands.sort(
			(a, b) =>
				Number(a.startsWith("-")) - Number(b.startsWith("-")) ||
				SHORTHAND_LONGHANDS.get(b)!.length -
				SHORTHAND_LONGHANDS.get(a)!.length ||
				(a < b ? -1 : 1),
		);
		LONGHAND_SHORTHANDS.set(longhand, shorthands);
	}
}

/** A shorthand's longhands in grammar order, or undefined for a longhand. */
export function getLonghands(shorthand: string): readonly string[] | undefined {
	return SHORTHAND_LONGHANDS.get(shorthand);
}

/** The shorthands that cover a longhand, widest first. */
export function getShorthands(longhand: string): readonly string[] {
	return LONGHAND_SHORTHANDS.get(longhand) ?? [];
}

/** Whether the engine reads `value` as a value of the property named. */
export function supportsDeclaration(name: string, value: string): boolean {
	// The name is matched as given: `  color  ` names no property.
	const given = String(name);
	if (given !== given.trim()) {
		return false;
	}
	const property = normalizePropertyName(given);
	if (property.startsWith("--")) {
		return true;
	}
	if (!SUPPORTED_PROPERTIES.has(property)) {
		return false;
	}
	const text = serializeCSSValue(String(value), property);
	return text !== "" && isValidDeclaration(property, text);
}

/** Whether a value has var() or env() to replace before its grammar reads it. */
export function holdsVariables(value: string): boolean {
	return value.includes("var(") || value.includes("env(");
}

// A shorthand whose value holds var() cannot be split until its variables
// are known, so each longhand holds the whole value until then, the
// pending-substitution value of css-variables-1. The marker starts with a
// NUL, which no CSS value can.
const PENDING_MARK = "\u0000";

export function readPendingValue(
	value: string,
): {shorthand: string; value: string} | null {
	if (value.charCodeAt(0) !== 0) {
		return null;
	}
	const end = value.indexOf(PENDING_MARK, 1);
	return {shorthand: value.slice(1, end), value: value.slice(end + 1)};
}

// Longhands the grammar leaves out reset to their initial value, as a
// browser's shorthand write does. Null for a grammar this engine does
// not decompose, which stays a declaration of its own.
// A shorthand's longhands follow from its name and value alone, and
// sheets write the same few shorthands over and over.
const expandedShorthands = new Map<string, Record<string, string> | null>();

export function expandShorthandValue(
	property: string,
	value: string,
): Record<string, string> | null {
	const key = `${property}\0${value}`;
	let expanded = expandedShorthands.get(key);
	if (expanded === undefined) {
		expanded = readShorthandValue(property, value);
		if (expandedShorthands.size > 16384) {
			expandedShorthands.clear();
		}
		expandedShorthands.set(key, expanded);
	}
	return expanded === null ? null : {...expanded};
}

function readShorthandValue(
	property: string,
	value: string,
): Record<string, string> | null {
	const longhands = SHORTHAND_LONGHANDS.get(property);
	if (!longhands) {
		return null;
	}
	// A CSS-wide keyword is the whole value of every longhand the shorthand
	// covers, which for `all` is all of them.
	if (CSS_WIDE_KEYWORDS.has(toASCIILowercase(value))) {
		return Object.fromEntries(
			longhands.map((longhand) => [longhand, toASCIILowercase(value)]),
		);
	}
	if (holdsVariables(value)) {
		const pending = `${PENDING_MARK}${property}${PENDING_MARK}${value}`;
		return Object.fromEntries(longhands.map((longhand) => [longhand, pending]));
	}
	const expanded = expandShorthands({[property]: value});
	const out: Record<string, string> = Object.create(null);
	let decomposed = false;
	for (const longhand of longhands) {
		if (expanded[longhand] === undefined) {
			continue;
		}
		out[longhand] = expanded[longhand];
		decomposed = true;
	}
	if (!decomposed) {
		return null;
	}
	for (const longhand of longhands) {
		if (longhand in out) {
			continue;
		}
		const initial = CSS_INITIAL_VALUES[longhand];
		if (initial) {
			out[longhand] = initial;
		}
	}
	// Longhand order follows the shorthand's grammar, not the fill order.
	const ordered: Record<string, string> = Object.create(null);
	for (const longhand of longhands) {
		if (longhand in out) {
			ordered[longhand] = out[longhand];
		}
	}
	return ordered;
}

function getRadiusAxes(value: string): [string, string] {
	const [horizontal, vertical = horizontal] = value
		.split(WHITESPACE_RUN)
		.filter(Boolean);
	return [horizontal ?? "0px", vertical ?? "0px"];
}

function collapseSides(values: string[]): string {
	const [top, right, bottom, left] = values;
	if (left !== right) {
		return `${top} ${right} ${bottom} ${left}`;
	}
	if (bottom !== top) {
		return `${top} ${right} ${bottom}`;
	}
	if (right !== top) {
		return `${top} ${right}`;
	}
	return top;
}

// The longhands grouped by the side or corner each names, in grammar
// order. Null when they are not a box.
function getBoxOrder(
	longhands: readonly string[],
	parts: readonly string[],
): string[] | null {
	if (longhands.length !== parts.length) {
		return null;
	}
	const byPart = new Map<string, string>();
	let stem: string | null = null;
	for (const longhand of longhands) {
		let matched: string | null = null;
		for (const part of parts) {
			const pattern = new RegExp(`(^|-)${part}(-|$)`);
			if (!pattern.test(longhand)) {
				continue;
			}
			if (matched === null || part.length > matched.length) {
				matched = part;
			}
		}
		if (matched === null) {
			return null;
		}
		const rest = longhand.replace(new RegExp(`(^|-)${matched}(-|$)`), "$1$2");
		if (stem === null) {
			stem = rest;
		} else if (stem !== rest) {
			return null;
		}
		if (byPart.has(matched)) {
			return null;
		}
		byPart.set(matched, longhand);
	}
	const ordered = parts.map((part) => byPart.get(part));
	return ordered.every((name): name is string => name !== undefined)
		? ordered
		: null;
}

export function serializeShorthandValue(
	shorthand: string,
	longhands: readonly string[],
	valueOf: (longhand: string) => string,
): string {
	const all = longhands.map(valueOf);
	// Longhands pending one shorthand's substitution serialize as its value.
	if (all.some((value) => readPendingValue(value) !== null)) {
		const pending = readPendingValue(all[0]);
		return pending?.shorthand === shorthand &&
				all.every((value) => value === all[0])
			? pending.value
			: "";
	}
	// A CSS-wide keyword serializes as itself only when every longhand
	// holds the same one. If one longhand is overridden, the shorthand has
	// no value.
	if (all.some((value) => CSS_WIDE_KEYWORDS.has(value))) {
		return all.every((value) => value === all[0]) ? all[0] : "";
	}

	// A longhand the shorthand resets without stating (border-image under
	// `border`) takes no place in the written value, and if it holds a value
	// the shorthand cannot express, the shorthand cannot be written at all.
	const reset = RESET_ONLY_LONGHANDS.get(shorthand);
	if (reset) {
		for (const longhand of longhands) {
			if (
				reset.has(longhand) &&
				valueOf(longhand) !== CSS_INITIAL_VALUES[longhand]
			) {
				return "";
			}
		}
	}
	const stated = reset
		? longhands.filter((longhand) => !reset.has(longhand))
		: longhands;
	const values = reset ? stated.map(valueOf) : all;

	// css-text-4 §3: the keyword that stands for the two longhands, or
	// both of them where none does.
	if (shorthand === "white-space") {
		return serializeWhiteSpace(values[0], values[1]);
	}

	// css-fonts-4 §2.8: the parts at normal are left out, and a longhand
	// the shorthand cannot state, a font-variant other than small-caps,
	// leaves it with no value.
	if (shorthand === "font") {
		const at = (longhand: string): string =>
			values[stated.indexOf(longhand)] ?? "normal";
		const caps = at("font-variant-caps");
		if (
			FONT_VARIANT_LONGHANDS.some((longhand) => at(longhand) !== "normal") ||
			(caps !== "normal" && caps !== "small-caps")
		) {
			return "";
		}
		const lineHeight = at("line-height");
		return [at("font-style"), caps, at("font-weight"), at("font-stretch")]
			.filter((part) => part !== "normal" && part !== "400" && part !== "100%")
			.concat(
				lineHeight === "normal"
					? [at("font-size")]
					: [at("font-size"), "/", lineHeight],
				at("font-family") === "" ? [] : [at("font-family")],
			)
			.join(" ");
	}

	// The shortest form: a longhand at its initial value is left out, and
	// both at theirs are `wrap`.
	if (shorthand === "text-wrap") {
		const [mode, style] = values;
		const parts = [
			...(mode === "wrap" ? [] : [mode]),
			...(style === "auto" ? [] : [style]),
		];
		return parts.length === 0 ? "wrap" : parts.join(" ");
	}

	if (shorthand === "background") {
		return serializeBackground((longhand) =>
			values[stated.indexOf(longhand)] ?? CSS_INITIAL_VALUES[longhand],
		);
	}

	// Each layer's horizontal part, then its vertical one.
	if (shorthand === "background-position") {
		const across = splitCommaList(values[0]);
		const down = splitCommaList(values[1]);
		return across.length === down.length
			? across.map((x, index) => `${x} ${down[index]}`).join(", ")
			: "";
	}

	// css-fonts-4 §6.1: `none` is font-variant-ligatures alone, and no
	// shorthand spells `none` beside another longhand's value.
	if (shorthand === "font-variant") {
		const at = (longhand: string): string =>
			values[stated.indexOf(longhand)] ?? "normal";
		const rest = stated
			.filter((longhand) => longhand !== "font-variant-ligatures")
			.map(at);
		if (at("font-variant-ligatures") === "none") {
			return rest.every((value) => value === "normal") ? "none" : "";
		}
		const spelled = stated.map(at).filter((value) => value !== "normal");
		return spelled.length > 0 ? spelled.join(" ") : "normal";
	}

	// All three, since `flex: 1` states another basis than the initial one.
	if (shorthand === "flex") {
		return values.join(" ");
	}

	switch (SHORTHAND_SHAPES.get(shorthand)) {
		case "box":
			return collapseSides(values);
		// `border-radius` writes the four horizontal radii, then the four
		// vertical ones after a slash, and drops the slash entirely when the
		// two axes agree, which is every circular corner.
		case "radius": {
			const axes = values.map(getRadiusAxes);
			const across = collapseSides(axes.map(([horizontal]) => horizontal));
			const down = collapseSides(axes.map(([, vertical]) => vertical));
			return across === down ? across : `${across} / ${down}`;
		}
		// `border` and its logical twins are three uniform boxes (widths,
		// styles, colors) and serialize only when every side agrees.
		case "border": {
			const components: Array<[string, string]> = [];
			for (const kind of LINE_COMPONENTS) {
				const sides =
					stated.filter((longhand) => longhand.endsWith(`-${kind}`));
				const sideValues = sides.map(valueOf);
				if (sideValues.some((value) => value !== sideValues[0])) {
					return "";
				}
				components.push([sides[0], sideValues[0]]);
			}
			return dropInitials(components);
		}
		// `border-top`, `outline`, `column-rule`: a line's width, style and
		// color.
		case "line":
			return dropInitials(
				stated.map((longhand, index) => [longhand, values[index]] as const),
			);
		case "pair":
			return values[0] === values[1] ? values[0] : values.join(" ");
		// css-grid-2 §8.4: the components run start / end (and for `grid-area`,
		// both axes of each). A trailing component is dropped when it states
		// the value the omission already implies: the opposite component when
		// that is a name, and `auto` otherwise.
		case "grid-line": {
			const implied = (from: string): string =>
				isCustomIdent(from) ? from : "auto";
			const kept = [...values];
			// grid-area's four are [row-start, column-start, row-end,
			// column-end]. The pair shorthands' two are [start, end].
			const from = kept.length === 4 ? [-1, 0, 0, 1] : [-1, 0];
			while (kept.length > 1) {
				const index = kept.length - 1;
				if (kept[index] !== implied(values[from[index]])) {
					break;
				}
				kept.pop();
			}
			return kept.join(" / ");
		}
		// `grid-template` writes its rows and columns around a slash. Its third
		// form, the picture of the grid with strings and row sizes interleaved,
		// states an area map, and no rows-and-columns spelling can express one.
		// A block holding one serializes as its longhands.
		case "grid-template": {
			const at = (longhand: string): string =>
				values[stated.indexOf(longhand)] ?? "";
			if (at("grid-template-areas") !== "none") {
				return "";
			}
			for (const longhand of stated) {
				if (longhand.startsWith("grid-auto-")) {
					if (at(longhand) !== CSS_INITIAL_VALUES[longhand]) {
						return "";
					}
				}
			}
			const rows = at("grid-template-rows");
			const columns = at("grid-template-columns");
			if (rows === "none" && columns === "none") {
				return "none";
			}
			return `${rows} / ${columns}`;
		}
		default:
			return dropInitials(
				stated.map((longhand, index) => [longhand, values[index]] as const),
			);
	}
}

// This is what makes `border-top: 1px solid` serialize without its
// color.
// Each layer's parts that are not at their initial values, the color in
// the last. Empty when the longhands list different numbers of layers.
function serializeBackground(valueOf: (longhand: string) => string): string {
	const names = [
		"image",
		"position-x",
		"position-y",
		"size",
		"repeat",
		"attachment",
		"origin",
		"clip",
	].map((part) => `background-${part}`);
	const lists = names.map((name) => splitCommaList(valueOf(name)));
	const count = lists[0].length;
	if (lists.some((list) => list.length !== count)) {
		return "";
	}
	const color = valueOf("background-color");
	const layers = lists[0].map((image, index) => {
		const [, x, y, size, repeat, attachment, origin, clip] = lists.map(
			(list) => list[index],
		);
		const initial = (at: number, value: string): boolean =>
			value === CSS_INITIAL_VALUES[names[at]] || (at === 3 && value === "auto");
		const parts: string[] = [];
		if (!initial(0, image)) {
			parts.push(image);
		}
		if (!initial(1, x) || !initial(2, y) || !initial(3, size)) {
			parts.push(x, y);
		}
		if (!initial(3, size)) {
			parts.push("/", size);
		}
		if (!initial(4, repeat)) {
			parts.push(repeat);
		}
		if (!initial(5, attachment)) {
			parts.push(attachment);
		}
		if (!initial(6, origin) || !initial(7, clip)) {
			parts.push(...(origin === clip ? [origin] : [origin, clip]));
		}
		if (
			index === count - 1 && color !== CSS_INITIAL_VALUES["background-color"]
		) {
			parts.push(color);
		}
		return parts.join(" ") || "none";
	});
	return layers.join(", ");
}

function dropInitials(
	components: ReadonlyArray<readonly [string, string]>,
): string {
	const kept = components
		.filter(([longhand, value]) => {
			const initial = CSS_INITIAL_VALUES[longhand];
			return !initial || value !== initial;
		})
		.map(([, value]) => value);
	if (kept.length > 0) {
		return kept.join(" ");
	}
	return components.length > 0 ? components[0][1] : "";
}

// font-size to fontSize. With lowercaseFirst, -webkit-mask to
// webkitMask.
export function camelCaseProperty(
	property: string,
	lowercaseFirst = false,
): string {
	const source = lowercaseFirst ? property.slice(1) : property;
	return source.replace(/-([a-z])/g, (_, letter: string) =>
		letter.toUpperCase(),
	);
}

export interface CSSDeclaration {
	name: string;
	value: string;
	important: boolean;
}

export function parseDeclarationText(text: string): CSSDeclaration[] {
	const declarations: CSSDeclaration[] = [];
	let depth = 0;
	let start = 0;
	const push = (end: number): void => {
		const source = text.slice(start, end);
		start = end + 1;
		const colon = source.indexOf(":");
		if (colon === -1) {
			return;
		}
		const name = parsePropertyName(source.slice(0, colon));
		if (!name) {
			return;
		}
		let value = serializeCSSValue(source.slice(colon + 1), name);
		let important = false;
		// `!` and `important` are two tokens, and whitespace or a comment may
		// come between them.
		const bang = /!\s*important\s*$/i.exec(value);
		if (bang) {
			important = true;
			value = value.slice(0, bang.index).trim();
		}
		if (!value) {
			// A custom property may be empty (css-variables-1 §2), which is
			// not the guaranteed-invalid value, so it is held as a space.
			if (!name.startsWith("--")) {
				return;
			}
			value = EMPTY_CUSTOM_VALUE;
		}
		declarations.push({name, value, important});
	};
	for (let i = 0; i < text.length; i++) {
		const character = text[i];
		if (character === "\\") {
			i++;
		} else if (character === "/" && text[i + 1] === "*") {
			const end = text.indexOf("*/", i + 2);
			i = end === -1 ? text.length : end + 1;
		} else if (character === '"' || character === "'") {
			for (i++; i < text.length && text[i] !== character; i++) {
				if (text[i] === "\\") {
					i++;
				}
			}
		} else if (character === "(" || character === "[" || character === "{") {
			depth++;
		} else if (character === ")" || character === "]" || character === "}") {
			depth--;
			// An at-rule ends with its block, and what follows it starts a
			// declaration of its own. A nested style rule is a bad
			// declaration, which runs on to the next `;` (css-syntax-3 §5.4.4).
			if (
				character === "}" &&
				depth === 0 &&
				text.slice(start, i).trimStart().startsWith("@")
			) {
				start = i + 1;
			}
		} else if (character === ";" && depth <= 0) {
			push(i);
		}
	}
	push(text.length);
	return declarations;
}

// A legacy name that is the same property under its standard name, so a
// declaration made through it serializes as the standard one.
const LEGACY_PROPERTY_ALIASES = new Map([
	["-webkit-appearance", "appearance"],
	["-moz-appearance", "appearance"],
	["-webkit-line-clamp", "line-clamp"],
	["-webkit-background-clip", "background-clip"],
	["-moz-tab-size", "tab-size"],
]);

// Custom properties keep their case. Everything else is
// ASCII-lowercased.
export function normalizePropertyName(property: string): string {
	const name = String(property).trim();
	if (name.startsWith("--")) {
		return name;
	}
	const lower = toASCIILowercase(name);
	return LEGACY_PROPERTY_ALIASES.get(lower) ?? lower;
}

// Escapes in a custom property's name spell characters that could not
// otherwise appear. The source `--a\;b` names the property `--a;b`.
function parsePropertyName(source: string): string {
	const name = String(source).trim();
	if (!name.startsWith("--")) {
		return normalizePropertyName(name);
	}
	return name.includes("\\")
		? `--${CSSTree.ident.decode(name.slice(2))}`
		: name;
}

// A custom property's name is escaped so reparsing names the same
// property.
export function serializePropertyName(property: string): string {
	return property.startsWith("--")
		? `--${serializeCSSIdentifier(property.slice(2))}`
		: property;
}

// A comment can appear anywhere whitespace can, so it becomes a space.
// Media text is sliced by hand here, and a comment left in would be
// carried into a feature's parentheses and unbalance them.
export function stripCSSComments(text: string): string {
	if (!text.includes("/*")) {
		return text;
	}
	let out = "";
	let quote = "";
	let start = 0;
	for (let index = 0; index < text.length; index++) {
		const character = text[index];
		if (quote) {
			if (character === quote) {
				quote = "";
			}
			continue;
		}
		if (character === '"' || character === "'") {
			quote = character;
			continue;
		}
		if (character !== "/" || text[index + 1] !== "*") {
			continue;
		}
		out += `${text.slice(start, index)} `;
		const close = text.indexOf("*/", index + 2);
		if (close === -1) {
			return out;
		}
		index = close + 1;
		start = index + 1;
	}
	return out + text.slice(start);
}

function splitMediaConditions(text: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	for (let index = 0; index < text.length; index++) {
		const character = text[index];
		if (character === "(") {
			depth++;
		} else if (character === ")") {
			depth--;
		} else if (depth === 0 && WHITESPACE.has(character)) {
			const joiner = /^\s+and\s+/i.exec(text.slice(index));
			if (!joiner) {
				continue;
			}
			parts.push(text.slice(start, index));
			index += joiner[0].length - 1;
			start = index + 1;
		}
	}
	parts.push(text.slice(start));
	return parts.map((part) => part.trim()).filter(Boolean);
}

const RATIO_FEATURE = /^(?:min-|max-)?(?:device-)?aspect-ratio$/;

const RESOLUTION_FEATURE = /^(?:min-|max-)?resolution$/;

// A custom feature name keeps its case. A ratio is written with spaces
// around its slash, and a resolution's calc() as the dppx it sums to.
function serializeMediaFeature(feature: string): string {
	const body = feature.slice(1, -1).trim();
	const colon = body.indexOf(":");
	if (colon === -1) {
		return `(${toASCIILowercase(body)})`;
	}
	const written = body.slice(0, colon).trim();
	const name = written.startsWith("--") ? written : toASCIILowercase(written);
	let value = serializeCSSValue(body.slice(colon + 1));
	if (RATIO_FEATURE.test(name)) {
		value = value.replace(/\s*\/\s*/, " / ");
	} else if (RESOLUTION_FEATURE.test(name)) {
		value = serializeResolutionCalc(value);
	}
	return `(${name}: ${value})`;
}

// `calc(1x + 2x)` as `calc(3dppx)`. A calc() with anything but x, dppx
// and plain numbers in it stays as written.
function serializeResolutionCalc(value: string): string {
	const match = /^calc\((.*)\)$/i.exec(value);
	if (match === null) {
		return value;
	}
	const tokens = match[1].match(/\d*\.?\d+(?:x|dppx)?|[-+*/()]|\S/gi) ?? [];
	let at = 0;
	// Each operand is [amount, whether it is a resolution].
	let sum: () => [number, boolean] | null = () => null;
	const primary = (): [number, boolean] | null => {
		const token = tokens[at++];
		if (token === "(") {
			const inner = sum();
			return tokens[at++] === ")" ? inner : null;
		}
		const number = /^(\d*\.?\d+)(x|dppx)?$/i.exec(token ?? "");
		return number === null
			? null
			: [Number(number[1]), number[2] !== undefined];
	};
	const product = (): [number, boolean] | null => {
		let left = primary();
		while (left !== null && (tokens[at] === "*" || tokens[at] === "/")) {
			const operator = tokens[at++];
			const right = primary();
			if (right === null || (operator === "/" && right[1])) {
				return null;
			}
			if (left[1] && right[1]) {
				return null;
			}
			left = [
				operator === "*" ? left[0] * right[0] : left[0] / right[0],
				left[1] || right[1],
			];
		}
		return left;
	};
	sum = (): [number, boolean] | null => {
		let left = product();
		while (left !== null && (tokens[at] === "+" || tokens[at] === "-")) {
			const operator = tokens[at++];
			const right = product();
			if (right === null || right[1] !== left[1]) {
				return null;
			}
			left = [
				operator === "+" ? left[0] + right[0] : left[0] - right[0],
				left[1],
			];
		}
		return left;
	};
	const result = sum();
	return result === null || at !== tokens.length || !result[1]
		? value
		: `calc(${serializeCSSNumber(String(result[0]))}dppx)`;
}

// For text css-tree rejects. It passes through as authored, case-folded,
// so a list keeps carrying queries this engine cannot evaluate.
function serializeMediaQueryText(text: string): string {
	const parts = splitMediaConditions(text);
	if (parts.length === 0) {
		return "";
	}
	let head = parts[0];
	let modifier = "";
	const prefixed = /^(not|only)\s+([^]*)$/i.exec(head);
	if (prefixed) {
		modifier = `${toASCIILowercase(prefixed[1])} `;
		head = prefixed[2].trim();
	}
	const conditions = parts
		.slice(1)
		.map((part) =>
			part.startsWith("(")
				? serializeMediaFeature(part)
				: toASCIILowercase(part),
		);
	if (head.startsWith("(")) {
		return (
			modifier + [serializeMediaFeature(head), ...conditions].join(" and ")
		);
	}
	const type = toASCIILowercase(head);
	if (type === "all" && !modifier && conditions.length > 0) {
		return conditions.join(" and ");
	}
	return modifier + [type, ...conditions].join(" and ");
}

// One parse per spelling, with positions. Serialization slices the
// authored text at them.
const mediaQueryNodes = new Map<string, CSSTree.MediaQueryNode[] | null>();

export function parseMediaQueryList(
	text: string,
): CSSTree.MediaQueryNode[] | null {
	let queries = mediaQueryNodes.get(text);
	if (queries === undefined) {
		try {
			const ast = CSSTree.parse(text, {
				context: "mediaQueryList",
				positions: true,
			}) as unknown as {children: {toArray(): CSSTree.MediaQueryNode[]}};
			queries = ast.children.toArray();
		} catch (_err) {
			queries = null;
		}
		if (mediaQueryNodes.size > 1024) {
			mediaQueryNodes.clear();
		}
		mediaQueryNodes.set(text, queries);
	}
	return queries;
}

export function getMediaConditionParts(
	condition: CSSTree.MediaConditionNode | null | undefined,
): CSSTree.MediaConditionNode[] {
	return condition?.children ? condition.children.toArray() : [];
}

// The spelling CSSOM writes: names case-folded, and the media type
// dropped where it says nothing (`all and (color)` is `(color)`).
// Structure comes from the parsed nodes. Each condition's TEXT is still
// sliced from the authored source, and text css-tree rejects uses the
// splitter above.
export function serializeMediaQuery(query: string): string {
	const text = stripCSSComments(String(query ?? "")).trim();
	if (!text) {
		return "";
	}
	if (text.includes("\\")) {
		return serializeMediaQueryText(text);
	}
	const queries = parseMediaQueryList(text);
	if (!queries || queries.length !== 1) {
		return serializeMediaQueryText(text);
	}
	const parsed = queries[0];
	let modifier = parsed.modifier ? `${toASCIILowercase(parsed.modifier)} ` : "";
	const type = parsed.mediaType ? toASCIILowercase(parsed.mediaType) : null;
	// css-tree tolerates shapes the splitter treats as opaque text (a
	// missing `and`, a dangling word), so the source is re-walked alongside
	// the nodes, and a query whose parts are not separated by ` and ` keeps
	// the splitter's result.
	let cursor = 0;
	if (parsed.modifier) {
		const head = /^(?:not|only)\s+/i.exec(text);
		if (!head) {
			return serializeMediaQueryText(text);
		}
		cursor = head[0].length;
	}
	if (parsed.mediaType) {
		if (!text.startsWith(parsed.mediaType, cursor)) {
			return serializeMediaQueryText(text);
		}
		cursor += parsed.mediaType.length;
	}
	const conditions: string[] = [];
	// What may appear at the cursor: the first part, the joiner a feature
	// expects, or the feature a joiner or bare `not` requires.
	let expected: "first" | "feature" | "joiner" = "first";
	for (const part of getMediaConditionParts(parsed.condition)) {
		if (!part.loc) {
			return serializeMediaQueryText(text);
		}
		const gap = text.slice(cursor, part.loc.start.offset);
		cursor = part.loc.end.offset;
		if (part.type === "Identifier") {
			const word = toASCIILowercase(part.name ?? "");
			// A leading `not` is the query's modifier, as the splitter treated
			// it. `and` joins. Any other bare word is a shape the splitter
			// divides differently.
			if (word === "not" && expected === "first" && !modifier && !type) {
				if (gap !== "") {
					return serializeMediaQueryText(text);
				}
				modifier = "not ";
			} else if (word === "and" && expected === "joiner") {
				if (!/^\s+$/.test(gap)) {
					return serializeMediaQueryText(text);
				}
			} else {
				return serializeMediaQueryText(text);
			}
			expected = "feature";
			continue;
		}
		const wellGapped = expected === "joiner"
			? false
			: expected === "feature"
					? /^\s+$/.test(gap)
					: type !== null ? /^\s+and\s+$/i.test(gap) : gap === "";
		if (!wellGapped) {
			return serializeMediaQueryText(text);
		}
		if (
			part.type !== "Feature" &&
			part.type !== "FeatureRange" &&
			part.type !== "GeneralEnclosed" &&
			part.type !== "Condition"
		) {
			return serializeMediaQueryText(text);
		}
		const slice = text.slice(part.loc.start.offset, part.loc.end.offset);
		// A part that opens with anything but a parenthesis (`not(color)`
		// parses as an enclosed function) is one the splitter treated as text.
		if (part.type !== "Condition" && !slice.startsWith("(")) {
			return serializeMediaQueryText(text);
		}
		conditions.push(
			serializeMediaFeature(part.type === "Condition" ? `(${slice})` : slice),
		);
		expected = "joiner";
	}
	if (expected === "feature" || cursor < text.length) {
		return serializeMediaQueryText(text);
	}
	if (type === null) {
		return modifier + conditions.join(" and ");
	}
	if (type === "all" && !modifier && conditions.length > 0) {
		return conditions.join(" and ");
	}
	return modifier + [type, ...conditions].join(" and ");
}

export function splitMediaQueryList(text: string): string[] {
	const queries: string[] = [];
	let depth = 0;
	let start = 0;
	for (let index = 0; index < text.length; index++) {
		const character = text[index];
		if (character === "(") {
			depth++;
		} else if (character === ")") {
			// A `)` that closes nothing is a token of its own (css-syntax-3
			// §5.4.7), which leaves the commas after it at the top level.
			depth = Math.max(0, depth - 1);
		} else if (character === "," && depth === 0) {
			queries.push(text.slice(start, index));
			start = index + 1;
		}
	}
	queries.push(text.slice(start));
	return queries;
}

const RESERVED_MEDIA_TYPES = new Set(["only", "not", "and", "or", "layer"]);

// A query as its own list parses it: its open blocks close at its end,
// and one that is not a media query becomes `not all` (mediaqueries-4
// §3.2).
export function readMediaQuery(piece: string): string {
	let depth = 0;
	for (let index = 0; index < piece.length; index++) {
		const character = piece[index];
		if (character === "\\") {
			index++;
		} else if (character === "(") {
			depth++;
		} else if (character === ")") {
			depth = Math.max(0, depth - 1);
		}
	}
	const closed = piece.trim() + ")".repeat(depth);
	// css-tree reads no escapes, so a query holding one keeps its text.
	if (closed.includes("\\")) {
		return serializeMediaQuery(closed) || "not all";
	}
	const queries = closed === "" ? null : parseMediaQueryList(closed);
	const query = queries?.length === 1 ? queries[0] : null;
	if (
		query === null ||
		RESERVED_MEDIA_TYPES.has(toASCIILowercase(query.mediaType ?? "")) ||
		!isWellFormedCondition(query.condition ?? null)
	) {
		return "not all";
	}
	return serializeMediaQuery(closed) || "not all";
}

// Joiners sit between conditions, and `not` before one.
function isWellFormedCondition(
	condition: CSSTree.MediaConditionNode | null,
): boolean {
	if (condition === null) {
		return true;
	}
	const parts = getMediaConditionParts(condition);
	let expectOperand = true;
	for (const part of parts) {
		if (part.type === "Identifier") {
			const word = toASCIILowercase(part.name ?? "");
			if (word === "not" && expectOperand) {
				continue;
			}
			if ((word === "and" || word === "or") && !expectOperand) {
				expectOperand = true;
				continue;
			}
			return false;
		}
		if (part.type === "Condition" && !isWellFormedCondition(part)) {
			return false;
		}
		expectOperand = false;
	}
	return !expectOperand;
}

/** A media query list as CSSOM serializes it: each query canonical. */
export function serializeMediaQueryList(text: string): string {
	const stripped = stripCSSComments(String(text ?? ""));
	if (stripped.trim() === "") {
		return "";
	}
	return splitMediaQueryList(stripped).map(readMediaQuery).join(", ");
}

/** The page pseudo-classes a `@page` selector may name. */
const PAGE_PSEUDO_CLASSES = new Set(["blank", "first", "left", "right"]);

/**
 * A page selector (an optional page name followed by page pseudo-classes,
 * with no whitespace between them), or "" when it names no valid page.
 */
export function serializePageSelector(selector: string): string {
	const text = String(selector).trim();
	if (!text) {
		return "";
	}
	const match = /^([^\s:]*)((?::[^\s:]+)*)$/.exec(text);
	if (!match) {
		return "";
	}
	const pseudos = match[2] ? match[2].slice(1).split(":") : [];
	for (const pseudo of pseudos) {
		if (!PAGE_PSEUDO_CLASSES.has(toASCIILowercase(pseudo))) {
			return "";
		}
	}
	const name = match[1] ? serializeCSSIdentifier(match[1]) : "";
	return name +
		pseudos.map((pseudo) => `:${toASCIILowercase(pseudo)}`).join("");
}

// `from` is 0%, `to` is 100%.
export function serializeKeyText(text: string): string {
	const source = String(text).trim();
	let list: {
		loc?: CSSTree.Span | null;
		children: {toArray(): CSSTree.ValueNode[]};
	};
	try {
		list = CSSTree.parse(source, {
			context: "selectorList",
			positions: true,
			onParseError(error: Error) {
				throw error;
			},
		}) as never;
	} catch (_err) {
		return "";
	}
	// css-tree lets a selector list trail off after its last selector, but
	// a keyframe selector list may not, so the nodes have to span the text.
	if (list.loc?.end.offset !== source.length) {
		return "";
	}
	const selectors = list.children.toArray();
	if (selectors.length === 0) {
		return "";
	}
	const keys: string[] = [];
	for (const selector of selectors) {
		const parts = selector.children?.toArray() ?? [];
		if (parts.length !== 1) {
			return "";
		}
		const [key] = parts;
		if (key.type === "Percentage") {
			// A keyframe is a point in the animation, from 0% to 100%.
			const percent = Number(key.value);
			if (!(percent >= 0 && percent <= 100)) {
				return "";
			}
			keys.push(`${serializeCSSNumber(key.value ?? "")}%`);
			continue;
		}
		const word = key.type === "TypeSelector"
			? toASCIILowercase(key.name ?? "")
			: "";
		if (word === "from") {
			keys.push("0%");
		} else if (word === "to") {
			keys.push("100%");
		} else {
			return "";
		}
	}
	return keys.join(", ");
}

/** Null for a prelude outside the at-rule's grammar. */
export function parseAtrulePrelude<T>(
	atrule: string,
	prelude: string,
): T[] | null {
	try {
		const ast = CSSTree.parse(prelude, {
			context: "atrulePrelude",
			atrule,
			positions: true,
		}) as unknown as {children?: {toArray(): T[]} | null};
		return ast.children ? ast.children.toArray() : [];
	} catch (_err) {
		return null;
	}
}

// `none`, `and`, `or` and `not` name no container, so a prelude opening
// with one of those words is a query alone, as is a prelude outside the
// grammar.
export function getContainerParts(prelude: string): {
	name: string;
	query: string;
} {
	const head = parseAtrulePrelude<CSSTree.ContainerPreludeNode>(
		"container",
		prelude,
	)?.[0];
	if (head?.type !== "Identifier" || !head.loc) {
		return {name: "", query: prelude};
	}
	return {
		name: head.name ?? "",
		query: prelude.slice(head.loc.end.offset).trim(),
	};
}

// Both null for a prelude outside the grammar. The limit alone for the
// implicit `@scope to (...)`.
export function getScopeLimits(prelude: string): {
	start: string | null;
	end: string | null;
} {
	const nodes = parseAtrulePrelude<CSSTree.ScopePreludeNode>("scope", prelude);
	const scope = nodes?.length === 1 && nodes[0].type === "Scope"
		? nodes[0]
		: undefined;
	const getSlice = (
		node: CSSTree.ScopePreludeNode | null | undefined,
	): string | null =>
		node?.loc
			? prelude.slice(node.loc.start.offset, node.loc.end.offset)
			: null;
	return {start: getSlice(scope?.root), end: getSlice(scope?.limit)};
}

// The attributes the state pseudo-classes depend on, as :checked
// depends on `checked`.
const STATE_ATTRIBUTES = new Set([
	"checked",
	"disabled",
	"headingoffset",
	"headingreset",
	"high",
	"href",
	"id",
	"low",
	"max",
	"min",
	"multiple",
	"open",
	"optimum",
	"pattern",
	"placeholder",
	"popover",
	"readonly",
	"required",
	"selected",
	"type",
	"value",
]);

export function isStateAttribute(name: string): boolean {
	return STATE_ATTRIBUTES.has(name);
}

export function getNodes(
	container: {children?: {toArray(): CSSTree.StyleSheetNode[]} | null},
): CSSTree.StyleSheetNode[] {
	return container.children ? container.children.toArray() : [];
}

// The value TEXT always serializes from the source, which the parsed
// spelling cannot replace.
export function getBlockDeclarations(
	node: CSSTree.StyleSheetNode,
	source: string,
): CSSDeclaration[] {
	return node.block ? getDeclarations(getNodes(node.block), source) : [];
}

/** The declarations among a block's items, in order. */
export function getDeclarations(
	nodes: readonly CSSTree.StyleSheetNode[],
	source: string,
): CSSDeclaration[] {
	return serializeWritten(getWrittenDeclarations(nodes, source));
}

/** The declarations among some nodes, with their values as written. */
export function getWrittenDeclarations(
	nodes: readonly CSSTree.StyleSheetNode[],
	source: string,
): CSSDeclaration[] {
	const written: CSSDeclaration[] = [];
	for (const child of nodes) {
		if (child.type !== "Declaration" || !child.value) {
			continue;
		}
		const name = parsePropertyName(child.property ?? "");
		const value = child.value.type === "Raw"
			? (child.value.value ?? "")
			: child.value.loc
					? source.slice(
						child.value.loc.start.offset,
						child.value.loc.end.offset,
					)
					: CSSTree.generate(child.value as never);
		written.push({name, value, important: child.important === true});
	}
	return written;
}

export function serializeWritten(
	written: readonly CSSDeclaration[],
): CSSDeclaration[] {
	const declarations: CSSDeclaration[] = [];
	for (const {name, value: raw, important} of written) {
		const value =
			serializeCSSValue(raw, name) ||
			(name.startsWith("--") ? EMPTY_CUSTOM_VALUE : "");
		if (value) {
			declarations.push({name, value, important});
		}
	}
	return declarations;
}

/** The block the cascade reads for some declarations. */
export function createDeclarationBlock(
	list: readonly CSSDeclaration[],
): DeclarationBlock {
	const declarations: Record<string, string> = Object.create(null);
	let important: Record<string, boolean> | null = null;
	const importantValues: Record<string, string> = Object.create(null);
	let undecomposed = false;
	for (const entry of list) {
		declarations[entry.name] = entry.value;
		if (entry.important) {
			important ??= Object.create(null) as Record<string, boolean>;
			important[entry.name] = true;
			importantValues[entry.name] = entry.value;
		}
		if (getLonghands(entry.name) !== undefined) {
			undecomposed = true;
		}
	}

	// A shorthand this engine doesn't decompose reaches the cascade as the
	// longhands it can name, each with the shorthand's importance.
	if (undecomposed) {
		for (const property of Object.keys(expandShorthands(importantValues))) {
			important ??= Object.create(null) as Record<string, boolean>;
			important[property] = true;
		}
		// A name the shorthand sets again moves to the shorthand's place.
		const expanded: Record<string, string> = Object.create(null);
		for (const {name, value} of list) {
			for (const [property, each] of Object.entries(
				expandShorthands({[name]: value}),
			)) {
				delete expanded[property];
				expanded[property] = each;
			}
		}
		return {declarations: expanded, important};
	}
	return {declarations, important};
}

export function getPreludeText(node: CSSTree.StyleSheetNode): string {
	return (node.prelude?.value ?? "").trim();
}

// The empty list for the anonymous block. Null for a prelude outside
// the grammar, which drops the at-rule.
export function getLayerNames(prelude: string): string[] | null {
	const nodes = parseAtrulePrelude<CSSTree.LayerPreludeNode>("layer", prelude);
	if (nodes === null) {
		return null;
	}
	if (nodes.length === 0) {
		return [];
	}
	if (nodes.length !== 1 || nodes[0].type !== "LayerList") {
		return null;
	}
	return (nodes[0].children?.toArray() ?? []).map((node) => node.name ?? "");
}

// A used length in the one unit a terminal has: a cell, spelled `px`.
export function getUsedLength(cells: number): string {
	return `${Math.round(cells * 1000) / 1000}px`;
}

const BLOCKIFIED_DISPLAYS: Record<string, string> = {
	inline: "block",
	"inline-block": "block",
	"inline-flex": "flex",
	"inline-grid": "grid",
	"inline-table": "table",
	"inline math": "block math",
};

/**
 * The computed white-space, serialized from its longhands: the keyword that
 * stands for them, or both longhands when none does.
 */
function serializeWhiteSpace(collapse: string, wrapMode: string): string {
	for (const [keyword, [c, w]] of Object.entries(WHITE_SPACE_KEYWORDS)) {
		if (c === collapse && w === wrapMode) {
			return keyword;
		}
	}
	return `${collapse} ${wrapMode}`;
}

/**
 * The white-space keyword layout works to for a pair of longhands. The
 * pairs no keyword stands for take the nearest: breaks kept without
 * wrapping lay out as pre-line, and spaces kept without newlines, or
 * discarded, as the keyword that treats spaces the same way.
 */
export function getLayoutWhiteSpace(
	collapse: string,
	wrapMode: string,
): string {
	const nowrap = wrapMode === "nowrap";
	switch (collapse) {
		case "preserve":
			return nowrap ? "pre" : "pre-wrap";
		case "break-spaces":
			return nowrap ? "pre" : "break-spaces";
		case "preserve-breaks":
			return "pre-line";
		case "preserve-spaces":
			return nowrap ? "pre" : "pre-wrap";
		default:
			return nowrap ? "nowrap" : "normal";
	}
}

export function getBlockifiedDisplay(display: string): string {
	return BLOCKIFIED_DISPLAYS[display] ?? display;
}

// Null for `auto`, which is not a length but an instruction to
// measure.
export function getInsetLength(computed: string, basis: number): number | null {
	if (!computed || computed === "auto") {
		return null;
	}
	const parsed = parseSignedUnitValue(computed);
	return parsed !== null && typeof parsed === "object"
		? resolvePercentage(parsed, basis)
		: parsed;
}

// The reader is the caller's. The computed and resolved paths ask their
// longhands different questions, and the results must not mix, which is
// why only the computed one is memoized.
export function resolveShorthand(
	property: string,
	longhands: readonly string[],
	read: (longhand: string) => string,
): string {
	return serializeShorthandValue(
		property,
		longhands,
		(longhand) => read(longhand) || CSS_INITIAL_VALUES[longhand] || "",
	);
}

// The physical property first, then every flow-relative name that can
// map to it, whichever way `direction` goes.
const SLOT_CANDIDATES = new Map<string, readonly string[]>();

export function getSlotCandidates(property: string): readonly string[] {
	let names = SLOT_CANDIDATES.get(property);
	if (names === undefined) {
		const logical = PHYSICAL_TO_LOGICAL.get(property);
		names = logical ? [property, ...logical] : [property];
		SLOT_CANDIDATES.set(property, names);
	}
	return names;
}

/** Roman numeral for 1-3999. Callers must range-check. */
function toRoman(num: number): string {
	const romanNumerals = [
		{value: 1000, symbol: "M"},
		{value: 900, symbol: "CM"},
		{value: 500, symbol: "D"},
		{value: 400, symbol: "CD"},
		{value: 100, symbol: "C"},
		{value: 90, symbol: "XC"},
		{value: 50, symbol: "L"},
		{value: 40, symbol: "XL"},
		{value: 10, symbol: "X"},
		{value: 9, symbol: "IX"},
		{value: 5, symbol: "V"},
		{value: 4, symbol: "IV"},
		{value: 1, symbol: "I"},
	];

	let remaining = num;
	let result = "";
	for (const {value, symbol} of romanNumerals) {
		while (remaining >= value) {
			result += symbol;
			remaining -= value;
		}
	}
	return result;
}

/** Marker glyphs for the bullet list-style-types. */
const BULLET_MARKERS: Record<string, string> = {
	disc: "\u2022",
	circle: "\u25e6",
	square: "\u25aa",
	"disclosure-closed": "\u25b8",
	"disclosure-open": "\u25be",
};

/** The list-style-types that count, and so draw a marker ending in a dot. */
const COUNTER_STYLES = new Set([
	"decimal",
	"decimal-leading-zero",
	"lower-alpha",
	"lower-latin",
	"lower-roman",
	"upper-alpha",
	"upper-latin",
	"upper-roman",
]);

export function getBulletMarker(listStyleType: string): string | undefined {
	return BULLET_MARKERS[listStyleType];
}

export function isCounterStyle(listStyleType: string): boolean {
	return COUNTER_STYLES.has(listStyleType);
}

/** Alphabetic counters are bijective base-26: 26 -> "z", 27 -> "aa". */
function toAlpha(value: number): string {
	let n = value;
	let out = "";
	while (n > 0) {
		const digit = (n - 1) % 26;
		out = String.fromCharCode(97 + digit) + out;
		n = Math.floor((n - 1) / 26);
	}
	return out;
}

// Falls back to decimal outside a style's range.
export function formatOrdinal(ordinal: number, listStyleType: string): string {
	switch (listStyleType) {
		case "decimal-leading-zero":
			return ordinal >= 0 && ordinal < 10 ? `0${ordinal}` : `${ordinal}`;
		case "lower-alpha":
		case "lower-latin":
			return ordinal > 0 ? toAlpha(ordinal) : `${ordinal}`;
		case "lower-roman":
			// Roman numerals are undefined outside 1-3999. CSS falls back to
			// decimal.
			return ordinal > 0 && ordinal < 4000
				? toRoman(ordinal).toLowerCase()
				: `${ordinal}`;
		case "upper-alpha":
		case "upper-latin":
			return ordinal > 0 ? toAlpha(ordinal).toUpperCase() : `${ordinal}`;
		case "upper-roman":
			return ordinal > 0 && ordinal < 4000 ? toRoman(ordinal) : `${ordinal}`;
		default:
			return `${ordinal}`;
	}
}

export interface ScopeCondition {
	// Null for @scope written without a root, whose root is the element the
	// stylesheet's owner node is in.
	roots: readonly CompiledSelector[] | null;

	// The same roots read relative to the enclosing scope, which is what
	// lets `@scope (.a) { @scope (> .b) }` work.
	rootsInOuter: readonly CompiledSelector[];

	// The scoping limits, read relative to the root they close.
	limits: readonly CompiledSelector[];

	// The implicit scoping root, for a condition that names none.
	owner: Element | null;
}

export interface RuleContext {
	layer: string | null;
	scopes: readonly ScopeCondition[];
}

// CSS transitions (css-transitions-1): started at style change events,
// advanced by a per-frame tick, read through the computed-value
// override.
export interface TransitionTiming {
	duration: number;
	delay: number;
	easing: string;
}

export interface RunningTransition {
	property: string;
	from: string;
	to: string;

	// Timeline ms of the style change event that started it.
	start: number;
	delay: number;
	duration: number;
	easing: (input: number) => number;

	// Whether transitionstart has fired, meaning the delay has elapsed.
	started: boolean;
	reversingAdjustedStartValue: string;
	reversingShorteningFactor: number;
}

// A bounded list. `all` literally means anything animatable, and an
// unbounded snapshot per style change would put the whole property index
// in front of each restyle.
const TRANSITIONABLE_ALL = [
	"background-color",
	"border-bottom-color",
	"border-bottom-width",
	"border-left-color",
	"border-left-width",
	"border-right-color",
	"border-right-width",
	"border-top-color",
	"border-top-width",
	"bottom",
	"color",
	"column-gap",
	"flex-basis",
	"flex-grow",
	"flex-shrink",
	"font-size",
	"height",
	"left",
	"letter-spacing",
	"margin-bottom",
	"margin-left",
	"margin-right",
	"margin-top",
	"max-height",
	"max-width",
	"min-height",
	"min-width",
	"opacity",
	"outline-color",
	"outline-width",
	"padding-bottom",
	"padding-left",
	"padding-right",
	"padding-top",
	"right",
	"row-gap",
	"text-indent",
	"top",
	"visibility",
	"width",
	"word-spacing",
	"z-index",
];

/** Where a transition reads the values it transitions between. */
export interface BaseValues {
	baseValue(property: string): string;
}

export function getTransitionBase(
	values: BaseValues,
	property: string,
): string {
	return (
		values.baseValue(property) ||
		getComputedValueEntry(property, CSS_INITIAL_VALUES[property] ?? "")
	);
}

function parseCSSTime(token: string): number {
	return getCSSTimeMs(token) ?? 0;
}

// The timing lists repeat to the property list's length
// (css-transitions-1 §2.1). A later item naming a property a prior one
// covered wins. A property whose duration and delay add up to no time
// cannot transition, and is left out.
export function getMatchedTransitions(
	values: BaseValues,
): Map<string, TransitionTiming> | null {
	const duration = getTransitionBase(values, "transition-duration");
	const delay = getTransitionBase(values, "transition-delay");
	if (duration === "0s" && delay === "0s") {
		return null;
	}
	const durations = splitCommaList(duration).map(parseCSSTime);
	const delays = splitCommaList(delay).map(parseCSSTime);
	if (!durations.some((d) => d > 0) && !delays.some((d) => d > 0)) {
		return null;
	}
	const propertyList = getTransitionBase(values, "transition-property");
	if (!propertyList || propertyList === "none") {
		return null;
	}
	const easings = splitCommaList(
		getTransitionBase(values, "transition-timing-function"),
	);
	const items = splitCommaList(propertyList);
	const out = new Map<string, TransitionTiming>();
	items.forEach((item, index) => {
		const name = normalizePropertyName(item);
		const timing: TransitionTiming = {
			duration: durations.length > 0 ? durations[index % durations.length] : 0,
			delay: delays.length > 0 ? delays[index % delays.length] : 0,
			easing: easings.length > 0 ? easings[index % easings.length] : "ease",
		};
		if (name === "none" || timing.duration + Math.max(timing.delay, 0) <= 0) {
			return;
		}
		// A shorthand in the list covers its longhands (css-transitions-1
		// §2.1). `all` covers the bounded list above, and a name that is no
		// property covers nothing.
		const targets = name === "all"
			? TRANSITIONABLE_ALL
			: (
				SHORTHAND_LONGHANDS.get(name) ?? (isSupportedProperty(name) ? [name] : [])
			);
		for (const target of targets) {
			out.set(target, timing);
		}
	});
	return out.size > 0 ? out : null;
}

export function getTransitionProgress(
	transition: RunningTransition,
	now: number,
): number {
	if (transition.delay > 0 && now < transition.start + transition.delay) {
		return 0;
	}
	const linear = transition.duration <= 0
		? 1
		: (
			Math.min(
				Math.max(
					(now - transition.start - transition.delay) / transition.duration,
					0,
				),
				1,
			)
		);
	return transition.easing(linear);
}

export function getCurrentTransitionValue(
	transition: RunningTransition,
	now: number,
): string {
	if (transition.delay > 0 && now < transition.start + transition.delay) {
		return transition.from;
	}
	return interpolateValue(
		transition.from,
		transition.to,
		getTransitionProgress(transition, now),
	);
}

// Numbers with a shared unit interpolate numerically, colors by
// channel, and anything else flips at the midpoint (the spec's discrete
// type).
function interpolateValue(from: string, to: string, progress: number): string {
	if (progress <= 0) {
		return from;
	}
	if (progress >= 1) {
		return to;
	}
	const a = getScalarComponents(from);
	const b = getScalarComponents(to);
	if (a && b && a.unit === b.unit) {
		const value = a.number + (b.number - a.number) * progress;
		return `${Math.round(value * 1000) / 1000}${a.unit}`;
	}
	const fromColor = parseCSSColorComponents(from);
	const toColor = parseCSSColorComponents(to);
	if (fromColor && toColor) {
		const channel = (index: number): number =>
			Math.round(
				fromColor[index] + (toColor[index] - fromColor[index]) * progress,
			);
		const alpha = fromColor[3] + (toColor[3] - fromColor[3]) * progress;
		if (alpha < 1) {
			return `rgba(${channel(0)}, ${channel(1)}, ${channel(2)}, ${Math.round(alpha * 1000) / 1000})`;
		}
		return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
	}
	return progress < 0.5 ? from : to;
}

function getScalarComponents(
	value: string,
): {number: number; unit: string} | null {
	const node = getSingleValueNode(value);
	if (!node) {
		return null;
	}
	const number = parseFloat(node.value ?? "");
	if (!Number.isFinite(number)) {
		return null;
	}
	switch (node.type) {
		case "Number":
			return {number, unit: ""};
		case "Percentage":
			return {number, unit: "%"};
		case "Dimension":
			return {number, unit: toASCIILowercase(node.unit ?? "")};
	}
	return null;
}

const easingFunctions = new Map<string, (input: number) => number>();

export function parseEasing(text: string): (input: number) => number {
	const key = toASCIILowercase(text.trim());
	let easing = easingFunctions.get(key);
	if (!easing) {
		easing = buildEasing(key);
		if (easingFunctions.size > 256) {
			easingFunctions.clear();
		}
		easingFunctions.set(key, easing);
	}
	return easing;
}

function buildEasing(key: string): (input: number) => number {
	switch (key) {
		case "linear":
			return (input) => input;
		case "ease":
			return cubicBezierEasing(0.25, 0.1, 0.25, 1);
		case "ease-in":
			return cubicBezierEasing(0.42, 0, 1, 1);
		case "ease-out":
			return cubicBezierEasing(0, 0, 0.58, 1);
		case "ease-in-out":
			return cubicBezierEasing(0.42, 0, 0.58, 1);
		case "step-start":
			return stepsEasing(1, "jump-start");
		case "step-end":
			return stepsEasing(1, "jump-end");
	}
	const node = getSingleValueNode(key);
	if (node && node.type === "Function") {
		const name = toASCIILowercase(node.name ?? "");
		const args = getFunctionArguments(node);
		if (name === "cubic-bezier" && args.length === 4) {
			const points = args.map((arg) =>
				arg.type === "Number" ? parseFloat(arg.value ?? "") : NaN,
			);
			if (points.every(Number.isFinite)) {
				return cubicBezierEasing(points[0], points[1], points[2], points[3]);
			}
		} else if (name === "steps" && args.length >= 1 && args.length <= 2) {
			const count = args[0].type === "Number"
				? parseInt(args[0].value ?? "", 10)
				: NaN;
			const position = args.length < 2
				? "end"
				: args[1].type === "Identifier"
						? toASCIILowercase(args[1].name ?? "")
						: "";
			if (Number.isFinite(count) && count > 0 && position) {
				return stepsEasing(count, position);
			}
		} else if (name === "linear") {
			const easing = linearEasing(node);
			if (easing) {
				return easing;
			}
		}
	}
	// Anything unrecognized plays as linear.
	return (input) => input;
}

// css-easing-1 §2.6. Null for an argument list outside the grammar,
// which then plays as `linear`.
function linearEasing(
	node: CSSTree.ValueNode,
): ((input: number) => number) | null {
	const stops: CSSTree.ValueNode[][] = [[]];
	for (const child of node.children?.toArray() ?? []) {
		if (child.type === "Operator") {
			if ((child.value ?? "").trim() !== ",") {
				return null;
			}
			stops.push([]);
		} else {
			stops[stops.length - 1].push(child);
		}
	}
	const points: Array<{input: number | null; output: number}> = [];
	let largest = -Infinity;
	for (const stop of stops) {
		let output: number | null = null;
		const given: number[] = [];
		for (const item of stop) {
			if (item.type === "Number" && output === null) {
				output = parseFloat(item.value ?? "");
			} else if (item.type === "Percentage" && given.length < 2) {
				given.push(parseFloat(item.value ?? "") / 100);
			} else {
				return null;
			}
		}
		if (
			output === null ||
			!Number.isFinite(output) ||
			given.some((input) => !Number.isFinite(input))
		) {
			return null;
		}
		const first = given.length > 0 ? Math.max(given[0], largest) : null;
		if (first !== null) {
			largest = first;
		}
		points.push({input: first, output});
		if (given.length === 2) {
			largest = Math.max(given[1], largest);
			points.push({input: largest, output});
		}
	}
	if (points.length < 2) {
		return null;
	}
	if (points[0].input === null) {
		points[0].input = 0;
	}
	if (points[points.length - 1].input === null) {
		points[points.length - 1].input = Math.max(largest, 1);
	}
	for (let start = 1; start < points.length; start++) {
		if (points[start].input !== null) {
			continue;
		}
		let end = start;
		while (points[end].input === null) {
			end++;
		}
		const from = points[start - 1].input as number;
		const to = points[end].input as number;
		const gap = end - start + 1;
		for (let i = start; i < end; i++) {
			points[i].input = from + ((to - from) * (i - start + 1)) / gap;
		}
	}
	const inputs = points.map((point) => point.input as number);
	const outputs = points.map((point) => point.output);
	return (input) => {
		let index = 0;
		while (index < inputs.length - 2 && inputs[index + 1] <= input) {
			index++;
		}
		const span = inputs[index + 1] - inputs[index];
		if (span <= 0) {
			return outputs[index + 1];
		}
		const ratio = (input - inputs[index]) / span;
		return outputs[index] + (outputs[index + 1] - outputs[index]) * ratio;
	};
}

// css-easing-1 §2.3. At 0 the jump-start family is already up a step.
function stepsEasing(
	count: number,
	position: string,
): (input: number) => number {
	const rising =
		position === "jump-start" ||
		position === "start" ||
		position === "jump-both";
	const jumps = position === "jump-both"
		? count + 1
		: position === "jump-none" ? Math.max(count - 1, 1) : count;
	return (input) => {
		if (input >= 1) {
			return 1;
		}
		let step = Math.floor(Math.max(input, 0) * count);
		if (rising) {
			step++;
		}
		return Math.min(Math.max(step / jumps, 0), 1);
	};
}

// Newton's method with a bisection fallback.
function cubicBezierEasing(
	x1: number,
	y1: number,
	x2: number,
	y2: number,
): (input: number) => number {
	const sample = (a1: number, a2: number, t: number): number =>
		(((1 - 3 * a2 + 3 * a1) * t + (3 * a2 - 6 * a1)) * t + 3 * a1) * t;
	const derivative = (a1: number, a2: number, t: number): number =>
		3 * (1 - 3 * a2 + 3 * a1) * t * t + 2 * (3 * a2 - 6 * a1) * t + 3 * a1;
	const solve = (x: number): number => {
		let t = x;
		for (let i = 0; i < 8; i++) {
			const error = sample(x1, x2, t) - x;
			if (Math.abs(error) < 1e-6) {
				return t;
			}
			const slope = derivative(x1, x2, t);
			if (Math.abs(slope) < 1e-6) {
				break;
			}
			t -= error / slope;
		}
		let low = 0;
		let high = 1;
		t = x;
		while (high - low > 1e-6) {
			if (sample(x1, x2, t) < x) {
				low = t;
			} else {
				high = t;
			}
			t = (low + high) / 2;
		}
		return t;
	};
	return (input) => {
		if (input <= 0) {
			return 0;
		}
		if (input >= 1) {
			return 1;
		}
		return sample(y1, y2, solve(input));
	};
}

// Each identifier opens a pair. A counter written without a number
// takes `fallback`: 0 for a reset, 1 for an increment.
export function getCounterPairs(
	value: string,
	fallback: number,
): Array<[string, number]> {
	const pairs: Array<[string, number]> = [];
	const nodes = getCSSValueChildren(value);
	if (!nodes) {
		return pairs;
	}
	for (const node of nodes) {
		if (node.type === "Identifier" && node.name) {
			pairs.push([node.name, fallback]);
		} else if (node.type === "Number" && pairs.length > 0) {
			const count = parseInt(node.value ?? "", 10);
			if (!isNaN(count)) {
				pairs[pairs.length - 1][1] = count;
			}
		}
	}
	return pairs;
}

// A bullet style names a glyph and ignores the value. Everything else is
// the ordinal a list marker of the same style would show.
export function formatCounterValue(value: number, style: string): string {
	return BULLET_MARKERS[style] ?? formatOrdinal(value, style);
}

/**
 * A `<track-breadth>`: one end of a track's sizing function. `flex` is
 * the `fr` unit, whose factor is a share of the leftover space rather
 * than a length. The three keywords are intrinsic and size from the
 * items in the track.
 */
export type TrackBreadth =
	{kind: "length"; value: Value} |
	{kind: "flex"; factor: number} |
	{kind: "auto"} |
	{kind: "min-content"} |
	{kind: "max-content"};

/**
 * A `<track-size>`: the minimum and maximum a track may take.
 *
 * `fit-content(x)` is `minmax(auto, max-content)` with the maximum
 * clamped by `x` (css-grid-2 §7.2.3), so it is stored exactly that way:
 * the clamp beside the pair, not a fourth kind of sizing function.
 */
export interface TrackSize {
	min: TrackBreadth;
	max: TrackBreadth;
	fitContent?: Value;
}

/** One track of a track list, with the line names written before it. */
export interface TrackListTrack {
	names: string[];
	size: TrackSize;
}

/**
 * A `repeat()` group. `auto-fill` and `auto-fit` decide their own count
 * from the space available. `auto-fit` then collapses the tracks that
 * took no item (css-grid-2 §7.2.3.2).
 */
interface TrackRepeat {
	count: number | "auto-fill" | "auto-fit";
	tracks: TrackListTrack[];

	/** Line names written after the repeat group's last track. */
	endNames: string[];
}

type TrackListPart =
	{type: "track"; track: TrackListTrack} |
	{type: "repeat"; repeat: TrackRepeat};

/** A `<track-list>`: the tracks of one axis, with the lines named between them. */
export interface TrackList {
	parts: TrackListPart[];

	/** Line names written after the last track. */
	endNames: string[];
}

/**
 * A `grid-template-areas` map: one entry per row, one name (or null for
 * a `.` null cell) per column. Every row has `columnCount` entries.
 */
export interface GridAreaMap {
	rows: Array<Array<string | null>>;
	columnCount: number;
}

/**
 * One `<grid-line>` (css-grid-2 §8.3). `auto` is index null with no name
 * and no span. The rest are the grammar's three forms, which the parser
 * has already distinguished.
 */
export interface GridPlacement {
	span: boolean;
	index: number | null;
	name: string | null;
}

// Rejected rather than approximated. `subgrid` takes its tracks from an
// ancestor grid, so a grid's sizing cannot be decided from its
// own box, and `masonry` is not a grid in its second axis. A track list
// naming either falls back to `none`, which is what a browser that does
// not implement them does.
const REFUSED_GRID_VALUES = new Set(["subgrid", "masonry"]);

// px and ch both measure one cell, and nothing else does.
function trackCells(node: CSSTree.ValueNode): number | null {
	if (node.type !== "Dimension") {
		return null;
	}
	const unit = toASCIILowercase(node.unit ?? "");
	if (unit !== "px" && unit !== "ch") {
		return null;
	}
	const number = parseFloat(node.value ?? "");
	return Number.isFinite(number) ? number : null;
}

function getCellBreadth(cells: number): TrackBreadth {
	return {kind: "length", value: {unit: "cell", value: cells}};
}

function parseTrackBreadth(node: CSSTree.ValueNode): TrackBreadth | null {
	if (node.type === "Dimension" && toASCIILowercase(node.unit ?? "") === "fr") {
		const factor = parseFloat(node.value ?? "");
		return Number.isFinite(factor) && factor >= 0
			? {kind: "flex", factor}
			: null;
	}
	const cells = trackCells(node);
	if (cells !== null) {
		return getCellBreadth(cells);
	}
	if (node.type === "Percentage") {
		const percentage = parseFloat(node.value ?? "");
		return Number.isFinite(percentage)
			? {kind: "length", value: {unit: "percent", value: percentage}}
			: null;
	}
	if (node.type === "Number" && parseFloat(node.value ?? "") === 0) {
		return getCellBreadth(0);
	}
	if (node.type === "Function") {
		const length = parseMathLength(node);
		if (typeof length === "number") {
			return getCellBreadth(Math.max(0, length));
		}
		return length === null
			? null
			: {kind: "length", value: {unit: "percent", value: 0, math: length.math}};
	}
	if (node.type === "Identifier") {
		switch (toASCIILowercase(node.name ?? "")) {
			case "auto":
				return {kind: "auto"};
			case "min-content":
				return {kind: "min-content"};
			case "max-content":
				return {kind: "max-content"};
		}
	}
	return null;
}

function parseTrackSize(node: CSSTree.ValueNode): TrackSize | null {
	if (node.type === "Function") {
		const name = toASCIILowercase(node.name ?? "");
		const args = getFunctionArguments(node);
		if (name === "minmax") {
			if (args.length !== 2) {
				return null;
			}
			const min = parseTrackBreadth(args[0]);
			const max = parseTrackBreadth(args[1]);
			// An `fr` is a share of leftover space, which is not a minimum
			// anything can be measured against. The grammar excludes it.
			if (!min || !max || min.kind === "flex") {
				return null;
			}
			return {min, max};
		}
		if (name === "fit-content") {
			if (args.length !== 1) {
				return null;
			}
			const clamp = parseTrackBreadth(args[0]);
			if (!clamp || clamp.kind !== "length") {
				return null;
			}
			// fit-content(x) is minmax(auto, max-content) capped at x (§7.2.3).
			return {
				min: {kind: "auto"},
				max: {kind: "max-content"},
				fitContent: clamp.value,
			};
		}
	}
	const breadth = parseTrackBreadth(node);
	if (!breadth) {
		return null;
	}
	// A bare `<flex>` is minmax(auto, <flex>). Every other bare breadth is
	// both ends of the pair.
	if (breadth.kind === "flex") {
		return {min: {kind: "auto"}, max: breadth};
	}
	return {min: breadth, max: breadth};
}

function getBracketNames(node: CSSTree.ValueNode): string[] {
	return (node.children?.toArray() ?? [])
		.filter((child) => child.type === "Identifier")
		.map((child) => child.name ?? "");
}

// A track list is written once and computed onto every element the
// rule matches. The parsers are pure and their results read-only, so
// one parse serves every element that declares it.
const parsedGridValues = new Map<string, unknown>();

function memoizeGridValue<T>(
	kind: string,
	value: string,
	parse: (value: string) => T,
): T {
	const key = kind + " " + value;
	if (parsedGridValues.has(key)) {
		return parsedGridValues.get(key) as T;
	}
	const parsed = parse(value);
	if (parsedGridValues.size > 1024) {
		parsedGridValues.clear();
	}
	parsedGridValues.set(key, parsed);
	return parsed;
}

/** A `<track-list>`, or null when the value is not one (and so has no effect). */
export function parseTrackList(value: string): TrackList | null {
	return memoizeGridValue("track-list", value, parseTrackListValue);
}

function parseTrackListValue(value: string): TrackList | null {
	const text = value.trim();
	if (!text || text === "none") {
		return null;
	}
	if (REFUSED_GRID_VALUES.has(toASCIILowercase(text))) {
		return null;
	}
	const children = getCSSValueChildren(text);
	if (!children) {
		return null;
	}

	const parts: TrackListPart[] = [];
	let names: string[] = [];

	for (const node of children) {
		if (node.type === "Brackets") {
			names = names.concat(getBracketNames(node));
			continue;
		}
		if (
			node.type === "Function" && toASCIILowercase(node.name ?? "") === "repeat"
		) {
			const repeat = parseTrackRepeat(node);
			if (!repeat) {
				return null;
			}
			repeat.tracks[0].names = names.concat(repeat.tracks[0].names);
			names = [];
			parts.push({type: "repeat", repeat});
			continue;
		}
		if (
			node.type === "Identifier" &&
			REFUSED_GRID_VALUES.has(toASCIILowercase(node.name ?? ""))
		) {
			return null;
		}
		const size = parseTrackSize(node);
		if (!size) {
			return null;
		}
		parts.push({type: "track", track: {names, size}});
		names = [];
	}

	if (parts.length === 0) {
		return null;
	}
	return {parts, endNames: names};
}

function parseTrackRepeat(node: CSSTree.ValueNode): TrackRepeat | null {
	const args = (node.children?.toArray() ?? []).filter(
		(child) => child.type !== "Operator",
	);
	if (args.length < 2) {
		return null;
	}
	const first = args[0];
	let count: number | "auto-fill" | "auto-fit";
	if (first.type === "Number") {
		const parsed = parseInt(first.value ?? "", 10);
		if (!Number.isFinite(parsed) || parsed < 1) {
			return null;
		}
		// A repeat is written by an author and expanded here, so a runaway
		// count would cost tracks nobody can see.
		count = Math.min(parsed, 1000);
	} else if (first.type === "Identifier") {
		const keyword = toASCIILowercase(first.name ?? "");
		if (keyword !== "auto-fill" && keyword !== "auto-fit") {
			return null;
		}
		count = keyword;
	} else {
		return null;
	}

	const tracks: TrackListTrack[] = [];
	let names: string[] = [];
	for (const child of args.slice(1)) {
		if (child.type === "Brackets") {
			names = names.concat(getBracketNames(child));
			continue;
		}
		const size = parseTrackSize(child);
		if (!size) {
			return null;
		}
		tracks.push({names, size});
		names = [];
	}
	if (tracks.length === 0) {
		return null;
	}
	return {count, tracks, endNames: names};
}

/** grid-auto-rows/columns: a list of track sizes, cycled over implicit tracks. */
export function parseTrackSizeList(value: string): TrackSize[] | null {
	return memoizeGridValue("track-size-list", value, parseTrackSizeListValue);
}

function parseTrackSizeListValue(value: string): TrackSize[] | null {
	const text = value.trim();
	if (!text || text === "auto") {
		return null;
	}
	const children = getCSSValueChildren(text);
	if (!children) {
		return null;
	}
	const sizes: TrackSize[] = [];
	for (const node of children) {
		const size = parseTrackSize(node);
		if (!size) {
			return null;
		}
		sizes.push(size);
	}
	return sizes.length > 0 ? sizes : null;
}

/**
 * `grid-template-areas`: rows of names, one string per row. The map is
 * invalid, and so declares nothing, unless every row has the same number
 * of cells and every named area is a solid rectangle (css-grid-2 §7.3).
 */
export function parseGridAreas(value: string): GridAreaMap | null {
	return memoizeGridValue("areas", value, parseGridAreasValue);
}

function parseGridAreasValue(value: string): GridAreaMap | null {
	const text = value.trim();
	if (!text || text === "none") {
		return null;
	}
	const children = getCSSValueChildren(text);
	if (!children || children.length === 0) {
		return null;
	}

	const rows: Array<Array<string | null>> = [];
	for (const node of children) {
		if (node.type !== "String") {
			return null;
		}
		const cells = getAreaCells(node.value ?? "");
		if (cells.length === 0) {
			return null;
		}
		rows.push(cells);
	}

	const columnCount = rows[0].length;
	if (rows.some((row) => row.length !== columnCount)) {
		return null;
	}

	// Every area must be a fully filled rectangle. `"a b a"` names no area
	// at all.
	const boxes = new Map<
		string,
		{top: number; left: number; bottom: number; right: number}
	>();
	rows.forEach((row, rowIndex) => {
		row.forEach((name, columnIndex) => {
			if (name === null) {
				return;
			}
			const box = boxes.get(name);
			if (!box) {
				boxes.set(name, {
					top: rowIndex,
					left: columnIndex,
					bottom: rowIndex + 1,
					right: columnIndex + 1,
				});
				return;
			}
			box.top = Math.min(box.top, rowIndex);
			box.left = Math.min(box.left, columnIndex);
			box.bottom = Math.max(box.bottom, rowIndex + 1);
			box.right = Math.max(box.right, columnIndex + 1);
		});
	});
	for (const [name, box] of boxes) {
		for (let row = box.top; row < box.bottom; row++) {
			for (let column = box.left; column < box.right; column++) {
				if (rows[row][column] !== name) {
					return null;
				}
			}
		}
	}

	return {rows, columnCount};
}

/** One `<grid-line>`: `auto`, a line number, a name, or a span of either. */
export function parseGridPlacement(value: string): GridPlacement | null {
	return memoizeGridValue("placement", value, parseGridPlacementValue);
}

function parseGridPlacementValue(value: string): GridPlacement | null {
	const text = value.trim();
	if (!text || text === "auto") {
		return null;
	}
	const children = getCSSValueChildren(text);
	if (!children || children.length === 0) {
		return null;
	}

	let span = false;
	let index: number | null = null;
	let name: string | null = null;

	for (const node of children) {
		if (node.type === "Number") {
			const parsed = parseInt(node.value ?? "", 10);
			if (!Number.isFinite(parsed) || parsed === 0) {
				return null;
			}
			if (index !== null) {
				return null;
			}
			index = parsed;
			continue;
		}
		if (node.type !== "Identifier") {
			return null;
		}
		const keyword = node.name ?? "";
		if (toASCIILowercase(keyword) === "span") {
			if (span) {
				return null;
			}
			span = true;
			continue;
		}
		if (toASCIILowercase(keyword) === "auto") {
			return null;
		}
		if (name !== null) {
			return null;
		}
		name = keyword;
	}

	if (span) {
		// A span is a count of tracks or of named lines, never a line number.
		if (index !== null && index < 1) {
			return null;
		}
		if (index === null && name === null) {
			return null;
		}
	}
	if (!span && index === null && name === null) {
		return null;
	}
	return {span, index, name};
}
