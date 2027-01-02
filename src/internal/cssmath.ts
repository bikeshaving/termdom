// The math functions of css-values-4 §10, read from css-tree's nodes. The
// types are checked as a function is read, so evaluating one cannot fail.
import type * as CSSTree from "./csstree.ts";

/**
 * A value, or a function of others. A unit is canonical (px, deg, s, dppx, %
 * or none for a number) or one that waits for an element, such as em.
 */
export type MathExpression =
	{type: "value"; value: number; unit: string} | {
		type: "sum" | "product" | "invert" | "radians" | FunctionName;
		terms: MathExpression[];
		// What the result is in, where nothing it holds waits.
		unit: string;
	};

type FunctionName =
	"min" |
	"max" |
	"clamp" |
	"hypot" |
	"mod" |
	"rem" |
	"abs" |
	"sign" |
	"round" |
	"round-up" |
	"round-down" |
	"round-to-zero" |
	"sin" |
	"cos" |
	"tan" |
	"asin" |
	"acos" |
	"atan" |
	"atan2" |
	"pow" |
	"sqrt" |
	"exp" |
	"log";

// "same" takes terms of one type and gives it back. "number" takes numbers and
// gives one. "angle" takes numbers and gives an angle.
interface Signature {
	least: number;
	most: number;
	takes: "same" | "number" | "angle";
	gives: "same" | "number" | "angle";
}

const SIGNATURES = new Map<string, Signature>();
for (const [names, least, most, takes, gives] of [
	["min max hypot", 1, 1024, "same", "same"],
	["clamp", 3, 3, "same", "same"],
	["round", 1, 2, "same", "same"],
	["mod rem", 2, 2, "same", "same"],
	["abs", 1, 1, "same", "same"],
	["sign", 1, 1, "same", "number"],
	["sin cos tan", 1, 1, "angle", "number"],
	["asin acos atan", 1, 1, "number", "angle"],
	["atan2", 2, 2, "same", "angle"],
	["sqrt exp", 1, 1, "number", "number"],
	["log", 1, 2, "number", "number"],
	["pow", 2, 2, "number", "number"],
] as const) {
	for (const name of names.split(" ")) {
		SIGNATURES.set(name, {least, most, takes, gives});
	}
}

const CONSTANTS = new Map([
	["e", Math.E],
	["pi", Math.PI],
	["infinity", Infinity],
	["-infinity", -Infinity],
	["nan", NaN],
]);

// The units a stylesheet can write, by their size in the canonical one. The
// lengths that need an element are in readLength.
const FIXED_UNITS = new Map<string, [size: number, canonical: string]>([
	["px", [1, "px"]],
	["in", [96, "px"]],
	["cm", [96 / 2.54, "px"]],
	["mm", [96 / 25.4, "px"]],
	["q", [96 / 101.6, "px"]],
	["pt", [96 / 72, "px"]],
	["pc", [16, "px"]],
	["deg", [1, "deg"]],
	["grad", [0.9, "deg"]],
	["rad", [180 / Math.PI, "deg"]],
	["turn", [360, "deg"]],
	["s", [1, "s"]],
	["ms", [1 / 1000, "s"]],
	["dppx", [1, "dppx"]],
	["x", [1, "dppx"]],
	["dpi", [1 / 96, "dppx"]],
	["dpcm", [2.54 / 96, "dppx"]],
]);

/** What lengths are measured from, in CSS pixels. */
export interface LengthContext {
	font: number;

	// One cell's width: the advance of every glyph.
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

// A terminal has no toolbars that come and go, so its small, large and dynamic
// viewports are the one it has. Lines run across it.
const VIEWPORT_UNITS = new Map<string, "width" | "height" | "min" | "max">();
for (const size of ["", "s", "l", "d"]) {
	VIEWPORT_UNITS.set(`${size}vw`, "width")
		.set(`${size}vi`, "width")
		.set(`${size}vh`, "height")
		.set(`${size}vb`, "height")
		.set(`${size}vmin`, "min")
		.set(`${size}vmax`, "max");
}

const RELATIVE_LENGTHS = new Set([
	"em",
	"rem",
	"ex",
	"ch",
	"ic",
	"lh",
	"rlh",
	...VIEWPORT_UNITS.keys(),
]);

function readLength(unit: string, context: LengthContext): number {
	switch (unit) {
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
		default: {
			context.readsViewport?.();
			const {viewportWidth: width, viewportHeight: height} = context;
			const side = VIEWPORT_UNITS.get(unit);
			return (
				side === "width"
					? width
					: side === "height"
						? height
						: side === "min" ? Math.min(width, height) : Math.max(width, height)
			) / 100;
		}
	}
}

/** Whether a unit in lowercase makes a dimension a `<length>`. */
export function isLengthUnit(unit: string): boolean {
	return RELATIVE_LENGTHS.has(unit) || getUnitPixels(unit) !== null;
}

/** The pixels in one absolute length unit in lowercase, or null for others. */
export function getUnitPixels(unit: string): number | null {
	const fixed = FIXED_UNITS.get(unit);
	return fixed?.[1] === "px" ? fixed[0] : null;
}

export function isMathFunction(name: string): boolean {
	return name === "calc" || SIGNATURES.has(name);
}

// The function itself, and a hundred levels in it.
const MAX_DEPTH = 101;

// `power` counts a unit multiplied by itself: 2 for px * px, and 0 for a
// number. `percent` is whether a length holds a percentage.
interface MathType {
	unit: string;
	power: number;
	percent: boolean;
}

export interface TypedExpression {
	expression: MathExpression;
	type: MathType;
}

const NUMBER: MathType = {unit: "", power: 0, percent: false};
const ANGLE: MathType = {unit: "deg", power: 1, percent: false};

function toUnit({unit, power}: Pick<MathType, "unit" | "power">): string {
	return power === 0 ? "" : power === 1 ? unit : `${unit}^${power}`;
}

function readUnit(unit: string): [base: string, power: number] {
	const [base, power = "1"] = unit.split("^");
	return [base, base === "" ? 0 : Number(power)];
}

// The type two terms of a sum share, or null. A percentage is a length beside
// one.
function joinTypes(a: MathType, b: MathType): MathType | null {
	if (a.power !== b.power) {
		return null;
	}
	const unit = joinUnits(a, b);
	return unit === null
		? null
		: {unit, power: a.power, percent: a.percent || b.percent};
}

function joinUnits(a: MathType, b: MathType): string | null {
	return a.power === 0
		? b.unit
		: b.power === 0 || a.unit === b.unit
			? a.unit
			: (a.unit === "px" && b.unit === "%") ||
				(a.unit === "%" && b.unit === "px")
				? "px"
				: null;
}

function multiplyTypes(a: MathType, b: MathType): MathType | null {
	const unit = joinUnits(a, b);
	const power = a.power + b.power;
	return unit === null
		? null
		: {unit: power === 0 ? "" : unit, power, percent: a.percent || b.percent};
}

function toValue(value: number, type: MathType, unit: string): TypedExpression {
	return {expression: {type: "value", value, unit}, type};
}

function toCall(
	type: Exclude<MathExpression["type"], "value">,
	terms: MathExpression[],
	result: MathType,
): TypedExpression {
	return {expression: {type, terms, unit: toUnit(result)}, type: result};
}

/**
 * A math function or one of its terms, or null if it is not valid. `names` are
 * the identifiers that stand for numbers, as a relative color's channels do.
 */
export function readMath(
	node: CSSTree.ValueNode,
	names: Readonly<Record<string, number>> | null = null,
): TypedExpression | null {
	let depth = 0;

	const operand =
		(node: CSSTree.ValueNode | undefined): TypedExpression | null => {
			if (node === undefined) {
				return null;
			}
			const value = Number(node.value);
			switch (node.type) {
				case "Number":
					return toValue(value, NUMBER, "");
				case "Percentage":
					return toValue(value, {unit: "%", power: 1, percent: true}, "%");
				case "Dimension": {
					const unit = (node.unit ?? "").toLowerCase();
					if (RELATIVE_LENGTHS.has(unit)) {
						return toValue(value, {unit: "px", power: 1, percent: false}, unit);
					}
					const fixed = FIXED_UNITS.get(unit);
					return fixed === undefined
						? null
						: toValue(value, {unit: fixed[1], power: 1, percent: false}, unit);
				}
				case "Identifier": {
					const name = (node.name ?? "").toLowerCase();
					const known = names !== null && Object.hasOwn(names, name)
						? names[name]
						: CONSTANTS.get(name);
					return known === undefined ? null : toValue(known, NUMBER, "");
				}
				case "Parentheses":
				case "Function": {
					if (++depth > MAX_DEPTH) {
						return null;
					}
					const children = node.children?.toArray() ?? [];
					const read = node.type === "Parentheses"
						? sum(children)
						: call((node.name ?? "").toLowerCase(), children);
					depth--;
					return read;
				}
				default:
					return null;
			}
		};

	function product(
		nodes: CSSTree.ValueNode[],
		start: number,
		end: number,
	): TypedExpression | null {
		const first = operand(nodes[start]);
		if (first === null || end === start + 1) {
			return first;
		}
		const terms = [first.expression];
		let type: MathType | null = first.type;
		for (let index = start + 1; index < end; index += 2) {
			const operator = readOperator(nodes[index]);
			let next = index + 1 < end ? operand(nodes[index + 1]) : null;
			if (next === null || (operator !== "*" && operator !== "/")) {
				return null;
			}
			if (operator === "/") {
				next = toCall(
					"invert",
					[next.expression],
					{...next.type, power: -next.type.power},
				);
			}
			terms.push(next.expression);
			type = multiplyTypes(type, next.type);
			if (type === null) {
				return null;
			}
		}
		return toCall("product", terms, type);
	}

	function sum(nodes: CSSTree.ValueNode[]): TypedExpression | null {
		const terms: MathExpression[] = [];
		let type: MathType | null = null;
		let start = 0;
		let negative = false;
		for (let index = 0; index <= nodes.length; index++) {
			const operator = index < nodes.length ? readOperator(nodes[index]) : "";
			if (operator !== "+" && operator !== "-" && operator !== "") {
				continue;
			}
			if (operator === "" && index < nodes.length) {
				continue;
			}
			const term = product(nodes, start, index);
			type = term && (type === null ? term.type : joinTypes(type, term.type));
			if (term === null || type === null) {
				return null;
			}
			terms.push(
				negative
					? {
						type: "product",
						terms: [{type: "value", value: -1, unit: ""}, term.expression],
						unit: toUnit(term.type),
					}
					: term.expression,
			);
			negative = operator === "-";
			start = index + 1;
		}
		return terms.length === 1
			? {expression: terms[0], type: type!}
			: toCall("sum", terms, type!);
	}

	function call(
		name: string,
		nodes: CSSTree.ValueNode[],
	): TypedExpression | null {
		const args = splitArguments(nodes);
		if (name === "calc") {
			return args.length === 1 ? sum(args[0]) : null;
		}
		const signature = SIGNATURES.get(name);
		if (signature === undefined) {
			return null;
		}
		let type = name as FunctionName;
		if (name === "round" && args[0].length === 1) {
			const strategy = (args[0][0].name ?? "").toLowerCase();
			if (strategy === "up" || strategy === "down" || strategy === "to-zero") {
				type = `round-${strategy}`;
			}
			if (type !== "round" || strategy === "nearest") {
				args.shift();
			}
		}
		if (args.length < signature.least || args.length > signature.most) {
			return null;
		}
		const terms: MathExpression[] = [];
		let shared: MathType | null = null;
		for (let index = 0; index < args.length; index++) {
			const [first] = args[index];
			// clamp()'s limits may be `none`.
			if (
				name === "clamp" &&
				index !== 1 &&
				args[index].length === 1 &&
				(first.name ?? "").toLowerCase() === "none"
			) {
				terms.push({
					type: "value",
					value: index === 0 ? -Infinity : Infinity,
					unit: "",
				});
				continue;
			}
			const term = sum(args[index]);
			shared =
				term && (shared === null ? term.type : joinTypes(shared, term.type));
			if (term === null || shared === null) {
				return null;
			}
			terms.push(term.expression);
		}
		const isNumber = shared!.power === 0;
		if (
			signature.takes === "angle" &&
			shared!.unit === "deg" &&
			shared!.power === 1
		) {
			terms[0] = {type: "radians", terms: [terms[0]], unit: ""};
		} else if (signature.takes !== "same" && !isNumber) {
			return null;
		}
		// Without a step, only a number rounds.
		if (name === "round" && args.length === 1 && !isNumber) {
			return null;
		}
		return toCall(
			type,
			terms,
			signature.gives === "same"
				? shared!
				: signature.gives === "angle" ? ANGLE : NUMBER,
		);
	}

	return operand(node);
}

function readOperator(node: CSSTree.ValueNode): string {
	return node.type === "Operator" ? (node.value ?? "").trim() : "";
}

/** A function's nodes, split where its commas are. */
export function splitArguments(
	nodes: CSSTree.ValueNode[],
): CSSTree.ValueNode[][] {
	const args: CSSTree.ValueNode[][] = [[]];
	for (const node of nodes) {
		if (readOperator(node) === ",") {
			args.push([]);
		} else {
			args[args.length - 1].push(node);
		}
	}
	return args;
}

function applyFunction(
	type: Exclude<MathExpression["type"], "value">,
	terms: readonly number[],
): number {
	const [a, b = 1] = terms;
	switch (type) {
		case "sum":
			return terms.reduce((total, term) => total + term, 0);
		case "product":
			return terms.reduce((total, term) => total * term, 1);
		case "invert":
			return 1 / a;
		case "radians":
			return a * Math.PI / 180;
		case "min":
			return terms.reduce((least, term) => Math.min(least, term), Infinity);
		case "max":
			return terms.reduce((most, term) => Math.max(most, term), -Infinity);
		case "clamp":
			return Math.max(a, Math.min(b, terms[2]));
		case "hypot":
			return Math.hypot(...terms);
		case "round":
			return roundTo(a, b, (steps) => Math.floor(steps + 0.5));
		case "round-up":
			return roundTo(a, b, Math.ceil);
		case "round-down":
			return roundTo(a, b, Math.floor);
		case "round-to-zero":
			return roundTo(a, b, Math.trunc);
		case "mod":
			if (Math.abs(b) === Infinity && Number.isFinite(a)) {
				return a * b < 0 ? NaN : a;
			}
			return a - b * Math.floor(a / b);
		case "rem":
			return a % b;
		case "log":
			return terms.length === 1 ? Math.log(a) : Math.log(a) / Math.log(b);
		case "asin":
		case "acos":
		case "atan":
			return Math[type](a) * 180 / Math.PI;
		case "atan2":
			return Math.atan2(a, b) * 180 / Math.PI;
		default:
			return type === "pow" ? a ** b : Math[type](a);
	}
}

function roundTo(
	value: number,
	step: number,
	round: (steps: number) => number,
): number {
	const size = Math.abs(step);
	// An infinite step has only zero and the infinities to round to.
	if (size === Infinity && Number.isFinite(value)) {
		const steps = round(Math.sign(value) / 4);
		return steps === 0 ? 0 : steps * size;
	}
	return round(value / size) * size;
}

type MathValue = Extract<MathExpression, {type: "value"}>;

// Whether a term is a value that waits for no element and no basis.
function isSettled(term: MathExpression): term is MathValue {
	return (
		term.type === "value" &&
		term.unit !== "%" &&
		!RELATIVE_LENGTHS.has(term.unit)
	);
}

/**
 * The expression with its lengths measured from an element, or only its fixed
 * ones without a context, and everything that no longer waits computed.
 */
export function reduceMath(
	math: MathExpression,
	context: LengthContext | null,
): MathExpression {
	if (math.type === "value") {
		const fixed = FIXED_UNITS.get(math.unit);
		if (fixed !== undefined) {
			return {type: "value", value: math.value * fixed[0], unit: fixed[1]};
		}
		if (context === null) {
			return math;
		}
		if (RELATIVE_LENGTHS.has(math.unit)) {
			return {
				type: "value",
				value: math.value * readLength(math.unit, context),
				unit: "px",
			};
		}
		return math.unit === "%" && context.percent !== null
			? {type: "value", value: math.value * context.percent, unit: "px"}
			: math;
	}
	const terms = math.terms.map((term) => reduceMath(term, context));
	if (terms.every(isSettled)) {
		return {
			type: "value",
			value: applyFunction(math.type, terms.map((term) => term.value)),
			unit: math.unit,
		};
	}
	if (math.type === "sum") {
		return reduceSum(terms, math.unit);
	}
	if (math.type === "product") {
		return reduceProduct(terms, math.unit);
	}
	return {type: math.type, terms, unit: math.unit};
}

// Adds the terms in one unit together.
function reduceSum(terms: MathExpression[], unit: string): MathExpression {
	const totals = new Map<string, number>();
	const rest: MathExpression[] = [];
	const waiting = [...terms];
	// It grows as sums in it are taken apart.
	for (const term of waiting) {
		if (term.type === "value") {
			totals.set(term.unit, (totals.get(term.unit) ?? 0) + term.value);
		} else if (term.type === "sum") {
			for (const inner of term.terms) {
				waiting.push(inner);
			}
		} else {
			rest.push(term);
		}
	}
	const values = [...totals].map(([unit, value]) =>
		({type: "value" as const, value, unit}));
	// As css-values-4 §10.13 orders them: percentages, then lengths.
	values.sort((a, b) => Number(b.unit === "%") - Number(a.unit === "%"));
	const kept = [...values.filter((term) => term.value !== 0), ...rest];
	return kept.length === 0
		? values[0]
		: kept.length === 1 ? kept[0] : {type: "sum", terms: kept, unit};
}

// Multiplies what is known together, and into the one other term where there
// is just one.
function reduceProduct(terms: MathExpression[], unit: string): MathExpression {
	let factor = 1;
	let base = "";
	let power = 0;
	const rest: MathExpression[] = [];
	const waiting = [...terms];
	// A ratio of lengths in an angle is kept whole, since only one unit at a
	// time is multiplied.
	const [result] = readUnit(unit);
	const flat = result === "" || result === "px" || result === "%";
	for (const term of waiting) {
		if (term.type === "product" && flat) {
			for (const inner of term.terms) {
				waiting.push(inner);
			}
		} else if (isSettled(term)) {
			const [termBase, termPower] = readUnit(term.unit);
			factor *= term.value;
			base ||= termBase;
			power += termPower;
		} else {
			rest.push(term);
		}
	}
	const known: MathExpression = {
		type: "value",
		value: factor,
		unit: toUnit({unit: base, power}),
	};
	if (rest.length === 0) {
		return known;
	}
	const [only] = rest;
	if (rest.length === 1 && power === 0) {
		if (only.type === "value") {
			return {...only, value: only.value * factor};
		}
		if (only.type === "sum") {
			return reduceSum(
				only.terms.map((term) => reduceProduct([known, term], term.unit)),
				unit,
			);
		}
	}
	// Written, what divides comes after something it divides.
	rest.sort((a, b) =>
		Number(a.type === "invert") - Number(b.type === "invert"));
	if (factor !== 1 || power !== 0 || only.type === "invert") {
		rest.unshift(known);
	}
	return rest.length === 1 ? rest[0] : {type: "product", terms: rest, unit};
}

/** Whether a reduced expression waits for a percentage's basis. */
export function hasPercent(math: MathExpression): boolean {
	return math.type === "value"
		? math.unit === "%"
		: math.terms.some(hasPercent);
}

/** Whether an expression has a length measured from an element. */
export function hasRelativeLength(math: MathExpression): boolean {
	return math.type === "value"
		? RELATIVE_LENGTHS.has(math.unit)
		: math.terms.some(hasRelativeLength);
}

// The largest value a calculation can give, which css-values-4 leaves open.
const LARGEST = 33554400;

/** The result, with percentages taken of a basis. */
export function evaluateMath(math: MathExpression, basis: number): number {
	const result = evaluateTerm(math, basis);
	// css-values-4 §10.9: NaN is 0, and an infinity the largest value allowed.
	return Number.isNaN(result) ? 0 : clampInfinity(result);
}

function evaluateTerm(math: MathExpression, basis: number): number {
	if (math.type === "value") {
		return math.unit === "%" ? (math.value / 100) * basis : math.value;
	}
	const terms = new Array<number>(math.terms.length);
	for (let index = 0; index < terms.length; index++) {
		terms[index] = evaluateTerm(math.terms[index], basis);
	}
	return applyFunction(math.type, terms);
}

function clampInfinity(value: number): number {
	return Math.max(-LARGEST, Math.min(LARGEST, value));
}

/** The same expression with its lengths in another unit. */
export function scaleLengths(
	math: MathExpression,
	factor: number,
): MathExpression {
	if (math.type !== "value") {
		return {
			...math,
			terms: math.terms.map((term) => scaleLengths(term, factor)),
		};
	}
	const [base, power] = readUnit(math.unit);
	return base === "px" ? {...math, value: math.value * factor ** power} : math;
}

/**
 * A length plus a share of a basis, as a percentage. Null for one that waits
 * for the basis and is not such a sum.
 */
export function toLinearLength(
	math: MathExpression,
): {length: number; percent: number} | null {
	const linear = {length: 0, percent: 0};
	for (const term of math.type === "sum" ? math.terms : [math]) {
		if (term.type !== "value") {
			return null;
		}
		linear[term.unit === "%" ? "percent" : "length"] += term.value;
	}
	return linear;
}

// CSSOM: the shortest form that round-trips, with no leading + and no
// negative zero.
export function serializeCSSNumber(text: string): string {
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

/** A reduced expression as css-values-4 §10.13 writes it. */
export function serializeMath(math: MathExpression): string {
	const written = serializeTerm(math);
	return math.type === "sum" ||
		math.type === "product" ||
			math.type === "invert"
		? `calc(${written})`
		: written;
}

function serializeTerm(math: MathExpression): string {
	if (math.type === "value") {
		const [base, power] = readUnit(math.unit);
		if (power !== 0 && power !== 1) {
			return serializePower(math.value, base, power);
		}
		// What is measured later keeps its digits until then.
		return RELATIVE_LENGTHS.has(base)
			? serializeExactly(math.value) + base
			: serializeResult(math.value) + base;
	}
	if (math.type === "radians") {
		return serializeTerm(math.terms[0]);
	}
	if (math.type === "sum") {
		return math.terms.map((term, index) => {
			const negative = term.type === "value" && term.value < 0;
			const written = serializeTerm(
				negative && index > 0 ? {...term, value: -term.value} : term,
			);
			return index === 0 ? written : (negative ? " - " : " + ") + written;
		}).join("");
	}
	if (math.type === "product") {
		return math
			.terms.map(
				(term, index) =>
					(index === 0 ? "" : term.type === "invert" ? " / " : " * ") +
			serializeFactor(term.type === "invert" ? term.terms[0] : term),
			)
			.join("");
	}
	if (math.type === "invert") {
		return `1 / ${serializeFactor(math.terms[0])}`;
	}
	const [name, ...strategy] = math.type.startsWith("round-")
		? ["round", math.type.slice("round-".length)]
		: [math.type];
	const args = math.terms.map((term) =>
		name === "clamp" &&
		isSettled(term) &&
		term.unit === "" &&
			Math.abs(term.value) === Infinity
			? "none"
			: serializeTerm(term));
	return `${name}(${[...strategy, ...args].join(", ")})`;
}

// px^2 is written as 3px * 1px, and px^-1 as 3 / 1px.
function serializePower(value: number, base: string, power: number): string {
	const first = serializeExactly(value) + (power > 0 ? base : "");
	const operator = power > 0 ? " * " : " / ";
	return first +
		`${operator}1${base}`.repeat(Math.abs(power) - Number(power > 0));
}

// A factor keeps the digits that a large term would show.
function serializeExactly(value: number): string {
	return Number.isFinite(value)
		? serializeCSSNumber(String(Number(value.toPrecision(12))))
		: serializeResult(value);
}

// Six places are more than a cell can show, and hide what a float adds.
function serializeResult(value: number): string {
	const known = Number.isNaN(value) ? 0 : clampInfinity(value);
	return serializeCSSNumber(String(Math.round(known * 1e6) / 1e6));
}

function serializeFactor(term: MathExpression): string {
	if (term.type === "value" && term.unit === "") {
		return serializeExactly(term.value);
	}
	const written = serializeTerm(term);
	return term.type === "sum" ||
		term.type === "product" ||
			term.type === "invert"
		? `(${written})`
		: written;
}
