/**
 * Evaluates media queries against the terminal's size, colors and
 * preferences.
 */
import {
	evaluateMath,
	type LengthContext,
	readMath,
	reduceMath,
} from "../cssmath.ts";
import type {Cascade} from "../cssom.ts";
import * as CSSTree from "../csstree.ts";
import * as CSSValues from "../cssvalues.ts";
import type {Window} from "../dom.ts";
import {isScriptedDocument} from "../hints.ts";
import {toASCIILowercase} from "../text.ts";
import {getDocumentExchange} from "../tree.ts";
import {getCellSize} from "../units.ts";

// Media Queries 4 evaluates with three values: true, false and unknown
// (null here). A feature this engine does not know, a value outside a
// feature's grammar, or text in parentheses that is no feature is
// unknown. `not` keeps unknown unknown, and a whole query that comes out
// unknown does not match.
type MediaResult = boolean | null;

// Only `all` and `screen` match. `print`, `speech` and the deprecated types
// don't.
export function mediaQueryNodeMatches(
	cascade: Cascade,
	query: CSSTree.MediaQueryNode,
): boolean {
	const type = toASCIILowercase(query.mediaType ?? "");
	let result: MediaResult = type === "" || type === "all" || type === "screen";
	if (result && query.condition) {
		result = mediaConditionMatches(cascade, query.condition);
	}
	if (result !== null && toASCIILowercase(query.modifier ?? "") === "not") {
		result = !result;
	}
	return result === true;
}

function mediaConditionMatches(
	cascade: Cascade,
	condition: CSSTree.MediaConditionNode,
): MediaResult {
	let result: MediaResult | undefined;
	let disjunction = false;
	let negate = false;
	for (const part of CSSValues.getMediaConditionParts(condition)) {
		if (part.type === "Identifier") {
			const word = toASCIILowercase(part.name ?? "");
			if (word === "not") {
				negate = true;
			} else if (word === "and" || word === "or") {
				disjunction = word === "or";
			} else {
				return null;
			}
			continue;
		}
		let operand = mediaOperandMatches(cascade, part);
		if (negate) {
			operand = operand === null ? null : !operand;
			negate = false;
		}
		if (result === undefined) {
			result = operand;
		} else if (disjunction) {
			result = result === true || operand === true
				? true
				: result === null || operand === null ? null : false;
		} else {
			result = result === false || operand === false
				? false
				: result === null || operand === null ? null : true;
		}
	}
	return result === undefined ? null : result;
}

function mediaOperandMatches(
	cascade: Cascade,
	part: CSSTree.MediaConditionNode,
): MediaResult {
	if (part.type === "Condition") {
		return mediaConditionMatches(cascade, part);
	}
	if (part.type === "Feature") {
		return mediaFeatureMatches(cascade, part);
	}
	if (part.type === "FeatureRange") {
		return mediaFeatureRangeMatches(cascade, part);
	}
	return null;
}

type MediaRangeKind = "length" | "height" | "ratio" | "resolution" | "integer";

// Documents whose embedder requested reduced motion.
export const reducedMotionDocuments = new WeakSet<globalThis.Document>();

export function getColorScheme(
	document: globalThis.Document | null,
): "light" | "dark" {
	return getDocumentExchange(document)?.colorScheme ?? "dark";
}

function hasMouse(window: Window): boolean {
	return getDocumentExchange(window.document)?.takesMouse ?? true;
}

// The current value of each range feature. Lengths are in CSS pixels.
const MEDIA_RANGE_FEATURES: Record<
	string,
	{kind: MediaRangeKind; value(window: Window): number}
> = {
	width: {kind: "length", value: (window) => window.innerWidth},
	height: {kind: "height", value: (window) => window.innerHeight},
	"device-width": {kind: "length", value: (window) => window.screen.width},
	"device-height": {kind: "height", value: (window) => window.screen.height},
	"aspect-ratio": {
		kind: "ratio",
		value: (window) => window.innerWidth / window.innerHeight,
	},
	"device-aspect-ratio": {
		kind: "ratio",
		value: (window) => window.screen.width / window.screen.height,
	},
	resolution: {kind: "resolution", value: (window) => window.devicePixelRatio},
	// Palette entries are full RGB, so an indexed terminal still has 8 bits per
	// component. Such a terminal is detected with `color-index` instead.
	color: {kind: "integer", value: () => 8},
	"color-index": {
		kind: "integer",
		value: (window) =>
			window.screen.colorDepth === 24 ? 0 : 2 ** window.screen.colorDepth,
	},
	monochrome: {kind: "integer", value: () => 0},
};
Object.setPrototypeOf(MEDIA_RANGE_FEATURES, null);

// The values each discrete feature allows, and its current value. `falsy` is
// the value that is false in a boolean context. Preferences the terminal
// can't report are `no-preference`.
const MEDIA_DISCRETE_FEATURES: Record<
	string,
	{values: readonly string[]; falsy?: string; value(window: Window): string}
> = {
	orientation: {
		values: ["portrait", "landscape"],
		value: (window) =>
			window.innerHeight >= window.innerWidth ? "portrait" : "landscape",
	},
	hover: {
		values: ["none", "hover"],
		falsy: "none",
		value: (window) => hasMouse(window) ? "hover" : "none",
	},
	"any-hover": {
		values: ["none", "hover"],
		falsy: "none",
		value: (window) => hasMouse(window) ? "hover" : "none",
	},
	pointer: {
		values: ["none", "coarse", "fine"],
		falsy: "none",
		value: (window) => hasMouse(window) ? "fine" : "none",
	},
	"any-pointer": {
		values: ["none", "coarse", "fine"],
		falsy: "none",
		value: (window) => hasMouse(window) ? "fine" : "none",
	},
	scan: {values: ["interlace", "progressive"], value: () => "progressive"},
	update: {
		values: ["none", "slow", "fast"],
		falsy: "none",
		value: () => "fast",
	},
	"overflow-block": {
		values: ["none", "scroll", "paged"],
		falsy: "none",
		value: () => "scroll",
	},
	"overflow-inline": {
		values: ["none", "scroll"],
		falsy: "none",
		value: () => "scroll",
	},
	// Only true color reaches sRGB; a palette of 256 or 16 matches none.
	"color-gamut": {
		values: ["srgb", "p3", "rec2020"],
		falsy: "",
		value: (window) => window.screen.colorDepth === 24 ? "srgb" : "",
	},
	"dynamic-range": {values: ["standard", "high"], value: () => "standard"},
	"video-dynamic-range": {
		values: ["standard", "high"],
		value: () => "standard",
	},
	"display-mode": {
		values: [
			"browser",
			"fullscreen",
			"standalone",
			"minimal-ui",
			"picture-in-picture",
		],
		value: () => "browser",
	},
	// Whether the embedder runs the page's scripts, as the scripting option
	// and the policy say.
	scripting: {
		values: ["none", "initial-only", "enabled"],
		falsy: "none",
		value: (window) =>
			isScriptedDocument(window.document as unknown as Document)
				? "enabled"
				: "none",
	},
	"forced-colors": {
		values: ["none", "active"],
		falsy: "none",
		value: () => "none",
	},
	"inverted-colors": {
		values: ["none", "inverted"],
		falsy: "none",
		value: () => "none",
	},
	// The embedder's colorScheme option, or the terminal's reported scheme.
	// Dark if neither is known.
	"prefers-color-scheme": {
		values: ["light", "dark"],
		value: (window) => getColorScheme(window.document),
	},
	"prefers-contrast": {
		values: ["no-preference", "more", "less", "custom"],
		falsy: "no-preference",
		value: () => "no-preference",
	},
	"prefers-reduced-motion": {
		values: ["no-preference", "reduce"],
		falsy: "no-preference",
		value: (window) =>
			reducedMotionDocuments.has(window.document) ? "reduce" : "no-preference",
	},
	"prefers-reduced-transparency": {
		values: ["no-preference", "reduce"],
		falsy: "no-preference",
		value: () => "no-preference",
	},
	"prefers-reduced-data": {
		values: ["no-preference", "reduce"],
		falsy: "no-preference",
		value: () => "no-preference",
	},
};
Object.setPrototypeOf(MEDIA_DISCRETE_FEATURES, null);

// What a media query's lengths are measured from. `em` and `rem` are the
// initial font size, one cell tall.
function getMediaLengthContext(
	cascade: Cascade,
	vertical: boolean,
): LengthContext {
	const window = cascade.window;
	const cell = getCellSize(cascade.document);
	return {
		font: cell.height,
		root: cell.height,
		cellWidth: cell.width,
		cellAlong: vertical ? cell.height : cell.width,
		vertical,
		line: cell.height,
		viewportWidth: window.innerWidth,
		viewportHeight: window.innerHeight,
		percent: null,
	};
}

export function resolveMediaLength(
	cascade: Cascade,
	value: string,
	vertical: boolean,
): number | null {
	return CSSValues.measureLength(
		value,
		getMediaLengthContext(cascade, vertical),
	);
}

// A number, length or resolution, as math or plain, in the unit, which is ""
// for a number. Null for a value of another type.
function readMediaNumber(
	cascade: Cascade,
	node: CSSTree.ValueNode | null | undefined,
	unit: "" | "px" | "dppx",
	vertical = false,
): number | null {
	const math = node ? readMath(node) : null;
	if (math === null || math.type.percent) {
		return null;
	}
	const number = evaluateMath(
		reduceMath(math.expression, getMediaLengthContext(cascade, vertical)),
		0,
	);
	if (math.type.power === 0) {
		// A length of 0 needs no unit.
		return unit === "" ||
			(unit === "px" && node!.type === "Number" && number === 0)
			? number
			: null;
	}
	return math.type.power === 1 && math.type.unit === unit ? number : null;
}

function getMediaValue(
	cascade: Cascade,
	kind: MediaRangeKind,
	node: CSSTree.ValueNode | null | undefined,
): number | null {
	if (!node) {
		return null;
	}
	switch (kind) {
		case "length":
			return readMediaNumber(cascade, node, "px");
		case "height":
			return readMediaNumber(cascade, node, "px", true);
		case "integer": {
			const number = readMediaNumber(cascade, node, "");
			return number === null ||
				CSSTree.lexer.match("<integer>", node as never).matched === null
				? null
				: Math.round(number);
		}
		case "ratio": {
			const isRatio = node.type === "Ratio";
			const left = readMediaNumber(cascade, isRatio ? node.left : node, "");
			const right = isRatio && node.right
				? readMediaNumber(cascade, node.right, "")
				: 1;
			if (left === null || right === null || left < 0 || right < 0) {
				return null;
			}
			// A degenerate ratio, 0/0, equals nothing.
			return left === 0 && right === 0 ? NaN : left / right;
		}
		case "resolution": {
			const number = readMediaNumber(cascade, node, "dppx");
			return number === null || number < 0 ? null : number;
		}
	}
}

function compareMedia(
	left: number,
	comparison: string | null | undefined,
	right: number,
): boolean {
	switch (comparison) {
		case "<":
			return left < right;
		case "<=":
			return left <= right;
		case ">":
			return left > right;
		case ">=":
			return left >= right;
		default:
			return left === right;
	}
}

function mediaFeatureMatches(
	cascade: Cascade,
	feature: CSSTree.MediaConditionNode,
): MediaResult {
	const window = cascade.window;
	const name = toASCIILowercase(feature.name ?? "");
	const value = feature.value ?? null;
	const discrete = MEDIA_DISCRETE_FEATURES[name];
	if (discrete) {
		const actual = discrete.value(window);
		if (value === null) {
			return actual !== discrete.falsy;
		}
		const wanted = value.type === "Identifier"
			? toASCIILowercase(value.name ?? "")
			: "";
		return discrete.values.includes(wanted) ? wanted === actual : null;
	}
	// `grid` is always 0. A terminal is a grid of cells, but the page's px
	// lengths work on it as on a bitmap device.
	if (name === "grid") {
		if (value === null) {
			return false;
		}
		const wanted = getMediaValue(cascade, "integer", value);
		return wanted === 0 || wanted === 1 ? wanted === 0 : null;
	}
	const bound = name.startsWith("min-")
		? ">="
		: name.startsWith("max-") ? "<=" : null;
	const range = MEDIA_RANGE_FEATURES[bound === null ? name : name.slice(4)];
	if (!range || (bound !== null && value === null)) {
		return null;
	}
	const actual = range.value(window);
	if (value === null) {
		return actual !== 0;
	}
	const wanted = getMediaValue(cascade, range.kind, value);
	return wanted === null ? null : compareMedia(actual, bound, wanted);
}

// The feature name is in the middle of a two-sided range, and on either
// side of the value in a one-sided one.
function mediaFeatureRangeMatches(
	cascade: Cascade,
	range: CSSTree.MediaConditionNode,
): MediaResult {
	const named = (node: CSSTree.ValueNode | null | undefined): string =>
		node?.type === "Identifier" ? toASCIILowercase(node.name ?? "") : "";
	const window = cascade.window;
	if (range.right) {
		const feature = MEDIA_RANGE_FEATURES[named(range.middle)];
		if (!feature) {
			return null;
		}
		const low = getMediaValue(cascade, feature.kind, range.left);
		const high = getMediaValue(cascade, feature.kind, range.right);
		if (low === null || high === null) {
			return null;
		}
		const actual = feature.value(window);
		return (
			compareMedia(low, range.leftComparison, actual) &&
			compareMedia(actual, range.rightComparison, high)
		);
	}
	const leftName = named(range.left);
	const feature = MEDIA_RANGE_FEATURES[leftName || named(range.middle)];
	if (!feature) {
		return null;
	}
	const wanted = getMediaValue(
		cascade,
		feature.kind,
		leftName ? range.middle : range.left,
	);
	if (wanted === null) {
		return null;
	}
	const actual = feature.value(window);
	return leftName
		? compareMedia(actual, range.leftComparison, wanted)
		: compareMedia(wanted, range.leftComparison, actual);
}
