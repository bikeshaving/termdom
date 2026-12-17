/**
 * Style invalidation against a document built fresh.
 *
 * A case is plain data: stylesheets drawn from a selector grammar, a tree
 * with shadow roots and slots, and steps of changes. Each step is applied
 * to a live document with a frame after it, and then the live document is
 * copied, in the state it is in, into a new one that has styled nothing.
 * Every element's sampled computed style, its pseudo-elements and the
 * screen must agree between the two. A difference is a change that did not
 * restyle what its rules reach. Under the test runner the engine also
 * checks every frame's styles, layout and partial paint against ones made
 * from nothing, and a frame that fails those fails the case.
 *
 * The same run measures precision: the elements a step gave a new style
 * key against the elements whose sampled style really differs.
 *
 * Changes name their elements and sheets by keys the generator assigns, so
 * a change whose target was shrunk away does nothing, and a failing case
 * shrinks by dropping steps, rules, nodes and attributes.
 */
import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {
	getActiveElement,
	setActiveElement,
	setDocumentFocusVisible,
	setHoveredElement,
} from "../src/internal/dom.ts";
import {_} from "../src/internal/slots.ts";
import {Random} from "../tests/fuzz-pages.ts";
import {inputDispatched, MockProcess, nextFrame} from "../tests/test-utils.ts";

export const COLS = 64;
export const ROWS = 100;

export interface SheetSpec {
	key: number;
	rules: string[];
	media: string | null;

	// A constructed sheet in adoptedStyleSheets, not a style element.
	adopted: boolean;
}

export interface NodeSpec {
	key: number;
	tag: string;
	attributes: Array<[string, string]>;
	text: string;
	children: NodeSpec[];
	shadow: {sheets: SheetSpec[]; children: NodeSpec[]} | null;
}

export type Op =
	{kind: "class"; node: number; name: string} |
	{kind: "attribute"; node: number; name: string; value: string | null} |
	{kind: "text"; node: number; text: string} |
	{kind: "data"; node: number; text: string} |
	{kind: "insert"; parent: number; index: number; spec: NodeSpec} |
	{kind: "remove"; node: number} |
	{kind: "move"; node: number; parent: number; index: number} |
	{kind: "focus"; node: number | null} |
	{kind: "hover"; node: number | null} |
	{kind: "press"; node: number} |
	{kind: "release"} |
	{kind: "check"; node: number} |
	{kind: "value"; node: number; value: string} |
	{kind: "target"; id: string | null} |
	{kind: "sheet-add"; host: number | null; sheet: SheetSpec} |
	{kind: "sheet-remove"; sheet: number} |
	{kind: "sheet-disable"; sheet: number} |
	{kind: "sheet-text"; sheet: number; rules: string[]} |
	{kind: "rule-insert"; sheet: number; index: number; rule: string} |
	{kind: "rule-delete"; sheet: number; index: number};

export interface Case {
	rootClasses: string[];
	sheets: SheetSpec[];
	tree: NodeSpec[];
	steps: Op[][];
}

export interface Options {

	// Sheets of one rule, so a step's excess restyles are that rule's.
	solo?: boolean;
	// Rules and inline styles that mostly set what an element passes down:
	// custom properties, inherited values and displays, under more shadow
	// hosts with slots.
	inherited?: boolean;
	steps?: number;
}

const CLASSES = ["a", "b", "c", "d"];
const IDS = ["x", "y", "z"];
const DATA = ["", "1", "ab"];
const PARTS = ["p", "q"];

const STATES = [
	":hover",
	":active",
	":focus",
	":focus-visible",
	":focus-within",
	":checked",
	":disabled",
	":enabled",
	":target",
	":open",
	":placeholder-shown",
	":any-link",
	":required",
	":optional",
	":read-only",
	":defined",
];

const STRUCTURAL = [
	":first-child",
	":last-child",
	":only-child",
	":nth-child(2)",
	":nth-child(odd)",
	":nth-child(2n+1)",
	":nth-child(n+3)",
	":nth-last-child(2)",
	":first-of-type",
	":last-of-type",
	":only-of-type",
	":nth-of-type(2)",
	":nth-last-of-type(1)",
	":empty",
	":empty",
	":root",
];

const ATTRIBUTES = [
	"[data-k]",
	"[data-k=\"1\"]",
	"[data-k*=\"a\"]",
	"[data-k^=\"a\"]",
	"[class*=\"a\"]",
	"[class~=\"b\"]",
	"[class]",
	"[id]",
	"[disabled]",
	"[open]",
	"[type=\"checkbox\"]",
	"[slot]",
	"[part]",
];

const TAGS = [
	"div",
	"span",
	"p",
	"li",
	"ul",
	"button",
	"input",
	"section",
	"a",
	"details",
	"summary",
	"x-h",
	"slot",
];

const COMBINATORS = [" ", " ", " ", " > ", " > ", " + ", " ~ "];

// The first rows change a style wherever their rule starts to match. The
// rest often leave it as it was, and are drawn less.
const PLAIN_DECLARATIONS = [
	"color: rgb(255, 0, 0)",
	"color: rgb(0, 0, 255)",
	"font-weight: bold",
	"background-color: rgb(0, 128, 0)",
	"padding-left: 1ch",
	"padding-left: 2ch",
	"--v: 3ch",
	"visibility: hidden",
	"text-transform: uppercase",
	"display: none",
	"counter-increment: c",
];

const DECLARATIONS = [
	...PLAIN_DECLARATIONS,
	...PLAIN_DECLARATIONS,
	"color: inherit",
	"background-color: inherit",
	"padding-left: var(--v, 0ch)",
	"padding-left: var(--v, 0ch)",
	"display: block",
	"display: inline",
	"display: contents",
	"display: list-item",
	"counter-reset: c",
	"list-style-type: square",
	"container-type: inline-size",
	"width: 20ch",
	"width: 50ch",
];

// What reaches below an element without selecting there.
const INHERITED_DECLARATIONS = [
	"--v: 1ch",
	"--v: 3ch",
	"--v: 3ch",
	"--v: 3ch; padding-left: 1ch",
	"color: rgb(0, 0, 255)",
	"color: inherit",
	"background-color: inherit",
	"padding-left: var(--v, 0ch)",
	"padding-left: var(--v, 0ch)",
	"display: contents",
	"display: contents",
	"display: none",
	"display: flex",
	"display: block",
	"visibility: hidden",
	"list-style-type: square",
	"text-transform: uppercase",
];

const INLINE_STYLES = [
	"display: none",
	"display: contents",
	"display: flex",
	"display: block",
	"--v: 1ch",
	"--v: 3ch",
	"color: rgb(0, 0, 255)",
	"color: inherit",
	"--v: 2ch; color: rgb(255, 0, 0)",
	"padding-left: var(--v, 0ch)",
];

const PSEUDO_DECLARATIONS = [
	"content: \"*\"",
	"content: \"+\"",
	"content: counter(c) \".\"",
	"content: attr(data-k)",
	"color: rgb(255, 0, 0)",
	"display: none",
];

/** What a computed style is sampled by: all the declarations above set. */
export const PROPERTIES = [
	"color",
	"font-weight",
	"background-color",
	"padding-left",
	"--v",
	"display",
	"visibility",
	"text-transform",
	"counter-increment",
	"counter-reset",
	"list-style-type",
	"container-type",
];

const PSEUDO_ELEMENTS = ["::before", "::after", "::marker"];
const PSEUDO_PROPERTIES = ["content", "color", "display"];

class Generator {
	random: Random;
	nextKey: number;
	maxDepth: number;

	// How much a rule's selector holds: 0 for a compound or two of one
	// simple selector each, which match often, to 2 for anything.
	tier: number;

	// Changes that a selector in the case's sheets tests.
	relevant: Array<() => Op>;

	// The one rule of a solo case, when it is every shadow tree's.
	shadowRule: string | null;
	solo: boolean;
	inherited: boolean;
	constructor(seed: number) {
		// The stream's first values barely differ between neighboring seeds.
		this.random = new Random(Math.imul(seed, 0x9e3779b1) | 0);
		for (let i = 0; i < 4; i++) {
			this.random.next();
		}
		this.nextKey = 1;
		this.maxDepth = 2;
		this.tier = 2;
		this.relevant = [];
		this.shadowRule = null;
		this.solo = false;
		this.inherited = false;
	}

	chance(probability: number): boolean {
		return this.random.next() < probability;
	}

	pick<T>(items: readonly T[]): T {
		return this.random.pick(items);
	}

	count(weights: readonly number[]): number {
		let roll = this.random.next() * weights.reduce((a, b) => a + b, 0);
		for (let index = 0; index < weights.length; index++) {
			roll -= weights[index];
			if (roll < 0) {
				return index;
			}
		}
		return weights.length - 1;
	}

	simple(depth: number, shadow: boolean): string {
		let roll = this.random.next() * 100;
		if (this.tier === 0) {
			// Classes for half, and no ids, which few elements hold.
			roll = roll < 50 ? 0 : 36 + (roll - 50) * 1.28;
		}
		if (roll < 30) {
			return `.${this.pick(CLASSES)}`;
		}
		if (roll < 36) {
			return `#${this.pick(IDS)}`;
		}
		if (roll < 45) {
			return this.pick(ATTRIBUTES);
		}
		if (roll < 62) {
			return this.pick(STATES);
		}
		if (roll < 74) {
			if (this.tier > 0 && this.chance(0.2)) {
				const name = this.pick(["nth-child", "nth-last-child"]);
				return `:${name}(${this.pick(["1", "2", "odd", "n+2"])} of ${
					this.list(depth + 1, shadow)
				})`;
			}
			return this.pick(STRUCTURAL);
		}
		if (depth >= (this.tier === 0 ? 1 : this.maxDepth)) {
			return `.${this.pick(CLASSES)}`;
		}
		if (shadow && roll < 78) {
			return this.host(depth);
		}
		const name = this.pick([":is", ":where", ":not", ":not", ":has", ":has"]);
		if (name === ":has") {
			const count = this.tier > 0 && this.chance(0.2) ? 2 : 1;
			const relative = Array.from({length: count}, () =>
				this.pick(["", "", "> ", "+ ", "~ "]) +
					this.complex(depth + 1, shadow));
			return `:has(${relative.join(", ")})`;
		}
		return `${name}(${this.list(depth + 1, shadow)})`;
	}

	host(depth: number): string {
		const roll = this.random.next();
		if (roll < 0.4) {
			return ":host";
		}
		const name = roll < 0.8 ? ":host" : ":host-context";
		return `${name}(${this.compound(depth + 1, false)})`;
	}

	compound(depth: number, shadow: boolean): string {
		const tag = this.chance(this.tier === 0 ? 0.15 : 0.25)
			? this.pick(TAGS)
			: "";
		const sizes = this.tier === 0
			? (tag ? [80, 20] : [0, 100])
			: this.tier === 1
				? (tag ? [60, 35, 5] : [0, 80, 20])
				: (tag ? [50, 40, 10] : [0, 70, 25, 5]);
		const simples = Array.from(
			{length: this.count(sizes)},
			() => this.simple(depth, shadow),
		);
		return tag + simples.join("") || "*";
	}

	complex(depth: number, shadow: boolean): string {
		const length =
			1 +
			this.count(
				this.tier === 0
					? (depth === 0 ? [45, 45, 10] : [85, 15])
					: depth === 0 ? [40, 40, 15, 5] : [65, 30, 5],
			);
		let text = "";
		for (let index = 0; index < length; index++) {
			if (index > 0) {
				text += this.pick(COMBINATORS);
			}
			text += shadow && index === 0 && this.chance(0.3)
				? this.host(depth) + (this.chance(0.3) ? this.simple(depth, true) : "")
				: this.compound(depth, shadow);
		}
		return text;
	}

	list(depth: number, shadow: boolean): string {
		const count = this.tier > 0 && this.chance(0.2) ? 2 : 1;
		return Array.from({length: count}, () => this.complex(depth, shadow))
			.join(", ");
	}

	declarations(pseudo: boolean): string {
		const from = pseudo
			? PSEUDO_DECLARATIONS
			: this.inherited && this.chance(0.6)
				? INHERITED_DECLARATIONS
				: DECLARATIONS;
		const picked = [this.pick(from)];
		if (pseudo && !picked[0].startsWith("content")) {
			picked.unshift(this.pick(PSEUDO_DECLARATIONS.slice(0, 4)));
		} else if (this.chance(0.3)) {
			picked.push(this.pick(from));
		}
		return picked.join("; ");
	}

	// One selector of a style rule, and whether it styles a pseudo-element.
	subject(shadow: boolean): {text: string; pseudo: boolean} {
		const roll = this.random.next();
		if (shadow && roll < 0.15) {
			const before = this.chance(0.5) ? this.complex(1, true) + " " : "";
			const slot = this.chance(0.3) ? "slot" : "";
			return {
				text: `${before}${slot}::slotted(${this.compound(1, false)})`,
				pseudo: false,
			};
		}
		if (!shadow && roll < 0.08) {
			const before = this.chance(0.5) ? this.complex(1, false) + " " : "";
			const state = this.chance(0.3) ? this.pick([":hover", ":focus"]) : "";
			const host = this.chance(0.5) ? "x-h" : this.compound(1, false);
			return {
				text: `${before}${host}::part(${this.pick(PARTS)})${state}`,
				pseudo: false,
			};
		}
		const text = this.complex(0, shadow);
		if (roll > 0.82) {
			return {text: text + this.pick(PSEUDO_ELEMENTS), pseudo: true};
		}
		return {text, pseudo: false};
	}

	styleRule(shadow: boolean): string {
		const first = this.subject(shadow);
		let selector = first.text;
		if (!first.pseudo && this.chance(0.12)) {
			selector += `, ${this.complex(0, shadow)}`;
		}
		let body = this.declarations(first.pseudo);
		if (!first.pseudo && this.chance(0.12)) {
			const nested = this.pick([
				() => `&${this.simple(1, shadow)}`,
				() => `& ${this.compound(1, shadow)}`,
				() => `${this.compound(1, shadow)} &`,
				() => `& + ${this.compound(1, shadow)}`,
				() => `> ${this.compound(1, shadow)}`,
				() =>
					`:is(&, ${this.compound(1, shadow)}) ~ ${this.compound(1, shadow)}`,
				() => `&:not(${this.complex(1, shadow)})`,
			])();
			body += `; ${nested} { ${this.declarations(false)} }`;
		}
		return `${selector} { ${body} }`;
	}

	rule(shadow: boolean): string {
		this.tier = this.count([45, 35, 20]);
		const rule = this.styleRule(shadow);
		if (!this.chance(0.14)) {
			return rule;
		}
		const wrapper = this.pick([
			() => "@media (min-width: 1px)",
			() => "@media (min-width: 99999px)",
			() => "@supports (display: grid)",
			() => "@supports not (display: grid)",
			() => `@layer ${this.pick(["l1", "l2"])}`,
			() => `@scope (${this.compound(1, shadow)})`,
			() =>
				`@scope (${this.compound(1, shadow)}) to (${this.compound(1, shadow)})`,
			() => `@container (min-width: ${this.pick(["30ch", "45ch"])})`,
			() => `@container (max-width: ${this.pick(["30ch", "45ch"])})`,
		])();
		return `${wrapper} { ${rule} }`;
	}

	sheet(
		shadow: boolean,
		solo: boolean,
		adopted = this.chance(0.15),
	): SheetSpec {
		const length = solo ? 1 : 1 + this.count([2, 3, 3, 2, 1]);
		return {
			key: this.nextKey++,
			rules: Array.from({length}, () => this.rule(shadow)),
			media: !adopted && this.chance(0.05) ? "(min-width: 1px)" : null,
			adopted,
		};
	}

	shadowSheets(): SheetSpec[] {
		if (!this.solo) {
			return [this.sheet(true, false, false)];
		}
		return this.shadowRule === null
			? []
			: [
				{
					key: this.nextKey++,
					rules: [this.shadowRule],
					media: null,
					adopted: false,
				},
			];
	}

	attributes(
		tag: string,
		inShadow: boolean,
		slotted: boolean,
	): Array<[string, string]> {
		const attributes: Array<[string, string]> = [];
		const classes = CLASSES.filter(() => this.chance(0.3));
		if (classes.length > 0) {
			attributes.push(["class", classes.join(" ")]);
		}
		if (this.chance(0.15)) {
			attributes.push(["id", this.pick(IDS)]);
		}
		if (this.chance(0.2)) {
			attributes.push(["data-k", this.pick(DATA)]);
		}
		if (inShadow && this.chance(0.3)) {
			attributes.push(["part", this.pick(PARTS)]);
		}
		if (slotted && this.chance(0.4)) {
			attributes.push(["slot", "s"]);
		}
		if (tag === "button" && this.chance(0.2)) {
			attributes.push(["disabled", ""]);
		}
		if (tag === "div" && this.chance(0.3)) {
			attributes.push(["tabindex", "0"]);
		}
		if (tag === "a") {
			attributes.push(["href", "#x"]);
		}
		if (tag === "details" && this.chance(0.5)) {
			attributes.push(["open", ""]);
		}
		return attributes;
	}

	node(
		depth: number,
		inShadow: boolean,
		slotted: boolean,
		solo: boolean,
	): NodeSpec {
		const key = this.nextKey++;
		const spec = (
			tag: string,
			extra: Array<[string, string]> = [],
			text = "",
		): NodeSpec => ({
			key,
			tag,
			attributes: [...extra, ...this.attributes(tag, inShadow, slotted)],
			text,
			children: [],
			shadow: null,
		});
		const children = (
			max: number,
			child: () => NodeSpec = () => this.node(depth + 1, inShadow, false, solo),
		): NodeSpec[] =>
			Array.from({
				length: this.count([1, 2, 3, 3, 2].slice(0, max + 1)),
			}, child);
		const roll = this.inherited && depth < 3 && this.chance(0.25)
			? 0.5
			: this.random.next();
		if (depth >= 4 || roll < 0.3) {
			const leaf = this.random.next();
			if (leaf < 0.2) {
				return spec("button", [], `b${key}`);
			}
			if (leaf < 0.35) {
				return spec("input", [["type", "checkbox"]]);
			}
			if (leaf < 0.45) {
				const required: Array<[string, string]> = this.chance(0.3)
					? [["required", ""]]
					: [];
				return spec("input", [
					["type", "text"],
					["placeholder", "ph"],
					...required,
				]);
			}
			if (leaf < 0.55) {
				return spec("a", [], `a${key}`);
			}
			if (leaf < 0.7) {
				return spec("div");
			}
			if (inShadow && leaf < 0.85) {
				return spec("slot", this.chance(0.4) ? [["name", "s"]] : []);
			}
			return spec("span", [], `s${key}`);
		}
		if (roll < 0.4) {
			const list = spec("ul");
			list.children = children(4, () => {
				const item = this.node(4, inShadow, false, solo);
				return {
					...item,
					tag: "li",
					text: `i${item.key}`,
					attributes: item
						.attributes.filter(([name]) => name !== "type" && name !== "href"),
				};
			});
			return list;
		}
		if (roll < 0.47) {
			const details = spec("details");
			const summary = this.node(4, inShadow, false, solo);
			details.children = [
				{
					...summary,
					tag: "summary",
					text: "sum",
					attributes: summary
						.attributes.filter(([name]) => name !== "type" && name !== "href"),
				},
				...children(2),
			];
			return details;
		}
		if (roll < 0.6 && depth < 3) {
			const host = spec(this.chance(0.7) ? "x-h" : "div");
			host.children = children(3, () =>
				this.node(depth + 1, inShadow, true, solo),
			);
			host.shadow = {
				sheets: this.shadowSheets(),
				children: children(3, () => this.node(depth + 1, true, false, solo)),
			};
			if (this.chance(0.6)) {
				host.shadow.children.push({
					key: this.nextKey++,
					tag: "slot",
					attributes: [],
					text: "",
					children: [],
					shadow: null,
				});
			}
			return host;
		}
		const box = spec(
			this.pick(["div", "div", "section", "p", "span"]),
			[],
			this.chance(0.3) ? `t${key}` : "",
		);
		box.children = children(4);
		return box;
	}

	// The changes that can flip what the sheets' selectors test.
	note(rules: string[]): void {
		const text = rules.join("\n").replace(/\{[^{}]*\}/g, "{}");
		const node = (): number => this.random.int(this.nextKey + 1);
		const add = (pattern: RegExp, ...ops: Array<() => Op>): void => {
			if (pattern.test(text)) {
				this.relevant.push(...ops);
			}
		};
		const attribute = (name: string, values: string[]) =>
			(): Op => ({
				kind: "attribute",
				node: node(),
				name,
				value: this.chance(0.4) ? null : this.pick(values),
			});
		const insert = (): Op => ({
			kind: "insert",
			parent: node(),
			index: this.random.int(4),
			spec: this.node(3, false, this.chance(0.3), this.solo),
		});
		const remove = (): Op => ({kind: "remove", node: node()});
		const move = (): Op => ({
			kind: "move",
			node: node(),
			parent: node(),
			index: this.random.int(4),
		});
		for (const name of CLASSES) {
			add(new RegExp(`\\.${name}\\b`), () => ({
				kind: "class",
				node: node(),
				name,
			}));
		}
		add(/\[class/, () => ({
			kind: "class",
			node: node(),
			name: this.pick(CLASSES),
		}));
		add(/#[xyz]|\[id/, attribute("id", IDS));
		add(/\[data-k/, attribute("data-k", DATA));
		add(/disabled|:enabled/, attribute("disabled", [""]));
		add(/\[open|:open/, attribute("open", [""]));
		add(/:required|:optional/, attribute("required", [""]));
		add(/slot/, attribute("slot", ["s", "t"]), attribute("name", ["s", "t"]));
		add(/part/, attribute("part", PARTS));
		add(/:any-link/, attribute("href", ["#y"]));
		add(/:hover/, () => ({
			kind: "hover",
			node: this.chance(0.2) ? null : node(),
		}));
		add(
			/:active/,
			() => ({kind: "press", node: node()}),
			() => ({kind: "release"}),
		);
		add(/:focus/, () => ({
			kind: "focus",
			node: this.chance(0.2) ? null : node(),
		}));
		add(/:checked/, () => ({kind: "check", node: node()}));
		add(/:placeholder-shown/, () => ({
			kind: "value",
			node: node(),
			value: this.pick(["", "typed"]),
		}));
		add(/:target/, () => ({
			kind: "target",
			id: this.chance(0.3) ? null : this.pick(IDS),
		}));
		add(
			/:empty/,
			() => ({kind: "text", node: node(), text: this.pick(["", "w"])}),
			() => ({kind: "data", node: node(), text: this.pick(["", "v"])}),
			insert,
			remove,
		);
		add(/[+~]|:(nth|first|last|only)-|:has\(/, insert, remove, move);
	}

	op(solo: boolean): Op {
		if (this.relevant.length > 0 && this.chance(0.5)) {
			return this.pick(this.relevant)();
		}
		const node = this.random.int(this.nextKey + 1);
		const other = this.random.int(this.nextKey + 1);
		if (this.inherited && this.chance(0.3)) {
			return {
				kind: "attribute",
				node,
				name: "style",
				value: this.chance(0.25) ? null : this.pick(INLINE_STYLES),
			};
		}
		const roll = this.random.next() * 100;
		if (roll < 20) {
			return {kind: "class", node, name: this.pick(CLASSES)};
		}
		if (roll < 25) {
			return {
				kind: "attribute",
				node,
				name: "class",
				value: this.chance(0.3)
					? null
					: CLASSES.filter(() => this.chance(0.4)).join(" "),
			};
		}
		if (roll < 30) {
			return {
				kind: "attribute",
				node,
				name: "id",
				value: this.chance(0.3) ? null : this.pick(IDS),
			};
		}
		if (roll < 38) {
			const name = this.pick([
				"data-k",
				"data-k",
				"data-k",
				"disabled",
				"open",
				"slot",
				"part",
				"name",
				"required",
				"placeholder",
				"href",
				"tabindex",
				"hidden",
			]);
			const values: Record<string, string[]> = {
				"data-k": DATA,
				slot: ["s", "t"],
				name: ["s", "t"],
				part: PARTS,
				href: ["#y"],
				tabindex: ["0"],
				placeholder: ["ph"],
			};
			return {
				kind: "attribute",
				node,
				name,
				value: this.chance(0.4) ? null : this.pick(values[name] ?? [""]),
			};
		}
		if (roll < 43) {
			return {kind: "text", node, text: this.pick(["", "", "w", "two words"])};
		}
		if (roll < 46) {
			return {kind: "data", node, text: this.pick(["", "v"])};
		}
		if (roll < 54) {
			const from = this.nextKey;
			const spec = this.node(3, false, this.chance(0.3), solo);
			// A subtree's keys are spent whether or not its parent is found.
			void from;
			return {kind: "insert", parent: other, index: this.random.int(4), spec};
		}
		if (roll < 60) {
			return {kind: "remove", node};
		}
		if (roll < 66) {
			return {kind: "move", node, parent: other, index: this.random.int(4)};
		}
		if (roll < 73) {
			return {kind: "focus", node: this.chance(0.2) ? null : node};
		}
		if (roll < 80) {
			return {kind: "hover", node: this.chance(0.2) ? null : node};
		}
		if (roll < 82) {
			return {kind: "press", node};
		}
		if (roll < 84) {
			return {kind: "release"};
		}
		if (roll < 88) {
			return {kind: "check", node};
		}
		if (roll < 90) {
			return {kind: "value", node, value: this.pick(["", "typed"])};
		}
		if (roll < 92) {
			return {kind: "target", id: this.chance(0.3) ? null : this.pick(IDS)};
		}
		if (solo) {
			return {kind: "class", node, name: this.pick(CLASSES)};
		}
		const sheet = this.random.int(this.nextKey + 1);
		if (roll < 94) {
			const host = this.chance(0.3) ? node : null;
			return {kind: "sheet-add", host, sheet: this.sheet(host !== null, false)};
		}
		if (roll < 95) {
			return {kind: "sheet-remove", sheet};
		}
		if (roll < 96) {
			return {kind: "sheet-disable", sheet};
		}
		if (roll < 97) {
			return {kind: "sheet-text", sheet, rules: [this.rule(this.chance(0.3))]};
		}
		if (roll < 99) {
			return {
				kind: "rule-insert",
				sheet,
				index: this.random.int(3),
				rule: this.rule(this.chance(0.3)),
			};
		}
		return {kind: "rule-delete", sheet, index: this.random.int(3)};
	}

	// Most changes land on a node or a sheet that exists.
	aim(op: Op, nodes: number[], sheets: number[]): Op {
		const aimed = {...op} as Record<string, unknown>;
		for (const field of ["node", "parent"]) {
			if (typeof aimed[field] === "number" && nodes.length > 0) {
				aimed[field] = this.pick(nodes);
			}
		}
		if (typeof aimed.host === "number" && nodes.length > 0) {
			aimed.host = this.pick(nodes);
		}
		if (typeof aimed.sheet === "number" && sheets.length > 0) {
			aimed.sheet = this.pick(sheets);
		}
		return aimed as unknown as Op;
	}
}

/** The case a seed stands for. */
export function generate(seed: number, options: Options = {}): Case {
	const generator = new Generator(seed);
	const solo = options.solo ?? false;
	generator.solo = solo;
	generator.inherited = options.inherited ?? false;
	let sheets: SheetSpec[];
	if (!solo) {
		sheets = Array.from(
			{length: 1 + generator.count([5, 3, 1])},
			() => generator.sheet(false, false),
		);
	} else if (generator.chance(0.25)) {
		// The one rule is each shadow tree's.
		generator.shadowRule = generator.rule(true);
		sheets = [];
	} else {
		sheets = [generator.sheet(false, true, false)];
	}
	const tree = Array.from(
		{length: 2 + generator.count([1, 3, 3, 2])},
		() => generator.node(0, false, false, solo),
	);
	const rootClasses = CLASSES.filter(() => generator.chance(0.15));
	if (solo && everySheet({rootClasses, sheets, tree, steps: []}).length === 0) {
		// No host was drawn to take the shadow rule.
		sheets = [generator.sheet(false, true, false)];
	}
	const sheetKeys = everySheet({rootClasses, sheets, tree, steps: []})
		.map((sheet) => sheet.key);
	generator.note(
		everySheet({rootClasses, sheets, tree, steps: []})
			.flatMap((sheet) => sheet.rules),
	);
	const model = new Model({rootClasses, sheets, tree});
	const steps: Op[][] = [];
	const length = options.steps ?? 6 + generator.count([1, 1, 1, 1, 1, 1, 1]);
	try {
		for (let index = 0; index < length; index++) {
			const step: Op[] = [];
			const size = 1 + generator.count([12, 2, 1]);
			for (let each = 0; each < size; each++) {
				// Most changes are the first of a few that flips what a selector
				// matches. The rest are whatever was drawn, which must restyle
				// nothing.
				const tries = generator.chance(0.7) ? 6 : 1;
				let op: Op;
				for (let attempt = 1; ; attempt++) {
					op = generator.aim(generator.op(solo), model.connected(), sheetKeys);
					const before = tries > 1 ? model.signature() : "";
					const undo = model.apply(op);
					if (
						attempt >= tries || undo === null || model.signature() !== before
					) {
						break;
					}
					undo();
				}
				if (op.kind === "sheet-add") {
					sheetKeys.push(op.sheet.key);
				}
				step.push(op);
			}
			steps.push(step);
		}
	} finally {
		model.scene.dom.dispose();
	}
	return {rootClasses, sheets, tree, steps};
}

interface SheetHandle {
	rules: string[];

	// A style element's text, and the rules inserted and deleted through
	// its sheet since, which leave the text as it was.
	text: string;
	edits: Array<{insert: string; index: number} | {index: number}>;
	disabled: boolean;
	element: Element | null;
	adopted: CSSStyleSheet | null;
	root: Document | ShadowRoot;
}

export interface Scene {
	dom: TermDOM;
	terminal: MockProcess;
	document: Document;
	nodes: Map<number, Element>;
	keys: WeakMap<Element, number>;
	sheets: Map<number, SheetHandle>;
	styleSheets: WeakMap<Element, SheetHandle>;
	adoptedBy: Map<Document | ShadowRoot, SheetHandle[]>;
	pressedAt: string | null;
}

function createScene(): Scene {
	const terminal = new MockProcess({cols: COLS, rows: ROWS});
	const dom = new TermDOM({transport: terminal.transport});
	return {
		dom,
		terminal,
		document: dom.document as unknown as Document,
		nodes: new Map(),
		keys: new WeakMap(),
		sheets: new Map(),
		styleSheets: new WeakMap(),
		adoptedBy: new Map(),
		pressedAt: null,
	};
}

function sheetText(rules: string[]): string {
	return rules.join("\n");
}

function addSheet(
	scene: Scene,
	root: Document | ShadowRoot,
	spec: SheetSpec,
): void {
	const handle: SheetHandle = {
		rules: [...spec.rules],
		text: sheetText(spec.rules),
		edits: [],
		disabled: false,
		element: null,
		adopted: null,
		root,
	};
	if (spec.adopted) {
		const sheet = new (scene.dom.window as unknown as {
			CSSStyleSheet: typeof CSSStyleSheet;
		}).CSSStyleSheet();
		sheet.replaceSync(sheetText(spec.rules));
		handle.adopted = sheet;
		const list = scene.adoptedBy.get(root) ?? [];
		list.push(handle);
		scene.adoptedBy.set(root, list);
		root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
	} else {
		const style = scene.document.createElement("style");
		style.textContent = sheetText(spec.rules);
		if (spec.media !== null) {
			style.setAttribute("media", spec.media);
		}
		handle.element = style;
		scene.styleSheets.set(style, handle);
		if (root === scene.document) {
			scene.document.head.append(style);
		} else {
			root.insertBefore(style, root.firstChild);
		}
	}
	scene.sheets.set(spec.key, handle);
}

function buildNode(scene: Scene, spec: NodeSpec): Element {
	const element = scene.document.createElement(spec.tag);
	for (const [name, value] of spec.attributes) {
		element.setAttribute(name, value);
	}
	if (spec.text !== "") {
		element.append(spec.text);
	}
	for (const child of spec.children) {
		element.append(buildNode(scene, child));
	}
	if (spec.shadow !== null) {
		const root = element.attachShadow({mode: "open"});
		for (const child of spec.shadow.children) {
			root.append(buildNode(scene, child));
		}
		for (const sheet of spec.shadow.sheets) {
			addSheet(scene, root, sheet);
		}
	}
	scene.nodes.set(spec.key, element);
	scene.keys.set(element, spec.key);
	return element;
}

// A frame the engine's own checks fail, which run under test, rejects
// everyone waiting on a render, the engine's own callers among them, and
// then paints no more. While a case runs those rejections are its failure,
// not unhandled ones of the test's, and nothing waits on a frame after one.
let failed: {promise: Promise<never>; raise(error: unknown): void} | null =
	null;

function guard<T>(work: Promise<T>): Promise<T> {
	return failed === null ? work : Promise.race([work, failed.promise]);
}

async function trapping<T>(work: () => Promise<T>): Promise<T> {
	const outer = failed;
	const others = process.listeners("unhandledRejection");
	let raise!: (error: unknown) => void;
	const promise = new Promise<never>((_resolve, reject) => {
		raise = reject;
	});
	promise.catch(() => {});
	failed = {promise, raise};
	process.removeAllListeners("unhandledRejection");
	process.on("unhandledRejection", raise);
	try {
		return await work();
	} finally {
		// Rejections still on their way are this case's too.
		await new Promise((resolve) => setImmediate(resolve));
		process.off("unhandledRejection", raise);
		for (const listener of others) {
			process.on("unhandledRejection", listener);
		}
		failed = outer;
	}
}

// The next painted frame.
function frame(scene: Scene): Promise<unknown> {
	const {extra} =
		_(scene.document as never) as {extra: {render(): Promise<void>}};
	return guard(Promise.all([extra.render(), nextFrame(scene.dom)]));
}

/** The case's document before its first step, attached and painted. */
export async function mount(given: Case): Promise<Scene> {
	const scene = build(given);
	scene.dom.attach();
	await frame(scene);
	return scene;
}

function build(given: Pick<Case, "rootClasses" | "sheets" | "tree">): Scene {
	const scene = createScene();
	const {document} = scene;
	for (const name of given.rootClasses) {
		document.documentElement.classList.add(name);
	}
	scene.nodes.set(0, document.body);
	scene.keys.set(document.body, 0);
	for (const sheet of given.sheets) {
		addSheet(scene, document, sheet);
	}
	for (const spec of given.tree) {
		document.body.append(buildNode(scene, spec));
	}
	return scene;
}

// The case's document as the generator follows it, never attached: what
// each selector of its sheets matches says whether a change flipped one.
class Model {
	scene: Scene;
	constructor(given: Pick<Case, "rootClasses" | "sheets" | "tree">) {
		this.scene = build(given);
	}

	connected(): number[] {
		const keys: number[] = [];
		for (const [key, element] of this.scene.nodes) {
			if (element.isConnected) {
				keys.push(key);
			}
		}
		return keys;
	}

	// Every selector's matches, in its own tree.
	signature(): string {
		const {scene} = this;
		let text = "";
		const visit = (
			root: Document | ShadowRoot,
			rules: CSSRuleList,
			parent: string | null,
		): void => {
			for (const rule of rules) {
				let selector = (rule as CSSStyleRule).selectorText as string |
					undefined;
				if (selector !== undefined) {
					selector = selector.replace(/::(before|after|marker)/g, "");
					if (parent !== null) {
						selector = selector.includes("&")
							? selector.replaceAll("&", `:is(${parent})`)
							: `:is(${parent}) ${selector}`;
					}
					try {
						for (const element of root.querySelectorAll(selector)) {
							text += `${scene.keys.get(element) ?? element.localName},`;
						}
					} catch (error) {
						// A selector no query takes, as one of ::slotted() or ::part().
						void error;
					}
					text += ";";
				}
				const inner = (rule as CSSGroupingRule).cssRules as CSSRuleList |
					undefined;
				if (inner) {
					visit(root, inner, selector ?? parent);
				}
			}
		};
		for (const handle of scene.sheets.values()) {
			const sheet = handle.disabled ? null : getSheet(handle);
			if (sheet !== null) {
				visit(handle.root, sheet.cssRules, null);
			}
		}
		return text;
	}

	// Applies the change and returns what takes it back, or null for one
	// that stays.
	apply(op: Op): (() => void) | null {
		const {scene} = this;
		const {document} = scene;
		const find = (key: number | null): Element | null => {
			const element = key === null ? null : scene.nodes.get(key) ?? null;
			return element?.isConnected ? element : null;
		};
		const extra =
			(_(document as never) as {extra: {hoveredElement?: Element}}).extra;
		const kept = (...parents: Array<Node | null | undefined>): (() => void) => {
			const lists = parents
				.filter((parent) => parent != null)
				.map((parent): [Node, Node[]] => [parent, [...parent.childNodes]]);
			return () => {
				for (const [parent, children] of lists) {
					(parent as Element).replaceChildren(...children);
				}
			};
		};
		let undo: (() => void) | null = null;
		switch (op.kind) {
			case "hover": {
				const before = extra.hoveredElement ?? null;
				setHoveredElement(document, find(op.node));
				return () => setHoveredElement(document, before);
			}
			case "press": {
				const before = getActiveElement(document);
				setActiveElement(document, find(op.node) ?? before);
				return () => setActiveElement(document, before);
			}
			case "release": {
				const before = getActiveElement(document);
				setActiveElement(document, null);
				return () => setActiveElement(document, before);
			}
			case "class":
				undo = () => find(op.node)?.classList.toggle(op.name);
				break;
			case "attribute": {
				const element = find(op.node);
				const before = element?.getAttribute(op.name) ?? null;
				undo = () => {
					if (before === null) {
						element?.removeAttribute(op.name);
					} else {
						element?.setAttribute(op.name, before);
					}
				};
				break;
			}
			case "data": {
				const first = find(op.node)?.firstChild as Text | null | undefined;
				const before = first?.nodeType === 3 ? first.data : null;
				undo = () => {
					if (before !== null) {
						first!.data = before;
					}
				};
				break;
			}
			case "text":
				undo = kept(find(op.node));
				break;
			case "insert":
				undo = kept(find(op.parent));
				break;
			case "remove":
				undo = kept(find(op.node)?.parentNode);
				break;
			case "move":
				undo = kept(find(op.node)?.parentNode, find(op.parent));
				break;
			case "focus": {
				const before = deepActiveElement(document) as HTMLElement | null;
				undo = () => {
					if (before === null) {
						(deepActiveElement(document) as HTMLElement | null)?.blur();
					} else {
						before.focus();
					}
				};
				break;
			}
			case "check":
				undo = () => change(scene, op);
				break;
			case "value": {
				const element = find(op.node) as HTMLInputElement | null;
				const before = element?.value;
				undo = () => {
					if (element && before !== undefined && element.type === "text") {
						element.value = before;
					}
				};
				break;
			}
			case "target": {
				const location = (scene.dom.window as unknown as Window).location;
				const before = location.hash;
				undo = () => {
					location.hash = before;
				};
				break;
			}
			default:
		}
		change(scene, op);
		return undo;
	}
}

function deepActiveElement(document: Document): Element | null {
	let active = document.activeElement;
	for (
		let inner = active?.shadowRoot ?? null;
		inner !== null && inner.activeElement !== null;
		inner = active.shadowRoot
	) {
		active = inner.activeElement;
	}
	return active === document.body ? null : active;
}

function insertAt(parent: Element, child: Element, index: number): void {
	const before = parent.children[index] ?? null;
	parent.insertBefore(child, before);
}

function takesChildren(element: Element): boolean {
	return element.localName !== "input" && element.localName !== "style";
}

function setCSSText(handle: SheetHandle): void {
	if (handle.adopted !== null) {
		handle.adopted.replaceSync(sheetText(handle.rules));
	} else {
		handle.text = sheetText(handle.rules);
		handle.edits = [];
		handle.element!.textContent = handle.text;
		// A style element's sheet is new with its text.
		handle.disabled = false;
	}
}

function getSheet(handle: SheetHandle): CSSStyleSheet | null {
	return handle.adopted ??
		(handle.element as HTMLStyleElement).sheet as CSSStyleSheet | null;
}

// The pointer comes over the terminal, as a user's does: a move is
// hit-tested at the start of the next frame, and a press takes the focus
// and starts a click.
async function sendMouse(scene: Scene, report: string): Promise<void> {
	(scene.terminal.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
		"data",
		Buffer.from(report),
	);
	await guard(inputDispatched());
	// A press and a move select text, which no fresh document would show.
	(scene.dom.window as unknown as Window).getSelection()?.removeAllRanges();
}

// The first cell of the element's box, as a mouse report names it, or
// null for one with no box on the screen.
function cellOf(element: Element | null): string | null {
	if (element === null) {
		return null;
	}
	const rect = element.getBoundingClientRect();
	const column = Math.floor(rect.left) + 1;
	const row = Math.floor(rect.top) + 1;
	return rect.width > 0 && rect.height > 0 && column <= COLS && row <= ROWS
		? `${column};${row}`
		: null;
}

/** Applies one change to the live document. A miss does nothing. */
export async function apply(scene: Scene, op: Op): Promise<void> {
	const find = (key: number | null): Element | null => {
		const element = key === null ? null : scene.nodes.get(key) ?? null;
		return element?.isConnected ? element : null;
	};
	switch (op.kind) {
		case "hover": {
			// Off every element is over the last row, which the body may not
			// reach.
			const cell = op.node === null ? `${COLS};${ROWS}` : cellOf(find(op.node));
			if (cell !== null) {
				await sendMouse(scene, `\x1b[<35;${cell}M`);
			}
			break;
		}
		case "press": {
			const cell = cellOf(find(op.node));
			if (cell !== null && scene.pressedAt === null) {
				scene.pressedAt = cell;
				await sendMouse(scene, `\x1b[<0;${cell}M`);
			}
			break;
		}
		case "release": {
			if (scene.pressedAt !== null) {
				const cell = scene.pressedAt;
				scene.pressedAt = null;
				await sendMouse(scene, `\x1b[<0;${cell}m`);
			}
			break;
		}
		default:
			change(scene, op);
	}
}

// Every change but the pointer's, which the terminal reports.
function change(scene: Scene, op: Op): void {
	const {document} = scene;
	const find = (key: number | null): Element | null => {
		const element = key === null ? null : scene.nodes.get(key) ?? null;
		return element?.isConnected ? element : null;
	};
	switch (op.kind) {
		case "class":
			find(op.node)?.classList.toggle(op.name);
			break;
		case "attribute": {
			const element = find(op.node);
			if (
				element === null || (element === document.body && op.name === "hidden")
			) {
				break;
			}
			if (op.value === null) {
				element.removeAttribute(op.name);
			} else {
				element.setAttribute(op.name, op.value);
			}
			break;
		}
		case "text": {
			const element = find(op.node);
			if (element === null || !takesChildren(element)) {
				break;
			}
			for (const child of [...element.childNodes]) {
				if (child.nodeType === 3) {
					child.remove();
				}
			}
			if (op.text !== "") {
				element.append(op.text);
			}
			break;
		}
		case "data": {
			const first = find(op.node)?.firstChild;
			if (first?.nodeType === 3 && takesChildren(first.parentElement!)) {
				(first as Text).data = op.text;
			}
			break;
		}
		case "insert": {
			const parent = find(op.parent);
			if (parent !== null && takesChildren(parent)) {
				insertAt(parent, buildNode(scene, op.spec), op.index);
			}
			break;
		}
		case "remove": {
			const element = find(op.node);
			if (element !== null && element !== document.body) {
				element.remove();
			}
			break;
		}
		case "move": {
			const element = find(op.node);
			const parent = find(op.parent);
			if (
				element !== null &&
				parent !== null &&
				element !== document.body &&
				takesChildren(parent) &&
				!element.contains(parent) &&
				// Out of a shadow tree or into one is a removal and an insertion
				// under another root, which a move within one tree is not.
				element.getRootNode() === parent.getRootNode()
			) {
				insertAt(parent, element, op.index);
			}
			break;
		}
		case "focus": {
			const element = find(op.node) as HTMLElement | null;
			if (op.node === null) {
				(deepActiveElement(document) as HTMLElement | null)?.blur();
			} else {
				element?.focus();
			}
			break;
		}
		case "check": {
			const element = find(op.node) as HTMLInputElement | null;
			if (element?.localName === "input" && element.type === "checkbox") {
				element.checked = !element.checked;
			}
			break;
		}
		case "value": {
			const element = find(op.node) as HTMLInputElement | null;
			if (element?.localName === "input" && element.type === "text") {
				element.value = op.value;
			}
			break;
		}
		case "target": {
			(scene.dom.window as unknown as Window).location.hash = op.id ?? "";
			break;
		}
		case "sheet-add": {
			const host = find(op.host);
			if (scene.sheets.has(op.sheet.key)) {
				break;
			}
			if (op.host === null) {
				addSheet(scene, document, op.sheet);
			} else if (host?.shadowRoot) {
				addSheet(scene, host.shadowRoot, op.sheet);
			}
			break;
		}
		case "sheet-remove": {
			const handle = scene.sheets.get(op.sheet);
			if (handle === undefined) {
				break;
			}
			scene.sheets.delete(op.sheet);
			if (handle.adopted !== null) {
				const list = scene.adoptedBy.get(handle.root)!;
				list.splice(list.indexOf(handle), 1);
				handle.root.adoptedStyleSheets = handle.root.adoptedStyleSheets
					.filter((sheet) => sheet !== handle.adopted);
			} else {
				handle.element!.remove();
			}
			break;
		}
		case "sheet-disable": {
			const handle = scene.sheets.get(op.sheet);
			const sheet = handle === undefined ? null : getSheet(handle);
			if (handle !== undefined && sheet !== null) {
				handle.disabled = !handle.disabled;
				sheet.disabled = handle.disabled;
			}
			break;
		}
		case "sheet-text": {
			const handle = scene.sheets.get(op.sheet);
			if (handle !== undefined) {
				handle.rules = [...op.rules];
				setCSSText(handle);
			}
			break;
		}
		case "rule-insert": {
			const handle = scene.sheets.get(op.sheet);
			const sheet = handle === undefined ? null : getSheet(handle);
			if (handle !== undefined && sheet !== null) {
				const index = Math.min(op.index, handle.rules.length);
				sheet.insertRule(op.rule, index);
				handle.rules.splice(index, 0, op.rule);
				handle.edits.push({insert: op.rule, index});
			}
			break;
		}
		case "rule-delete": {
			const handle = scene.sheets.get(op.sheet);
			const sheet = handle === undefined ? null : getSheet(handle);
			if (
				handle !== undefined && sheet !== null && op.index < handle.rules.length
			) {
				sheet.deleteRule(op.index);
				handle.rules.splice(op.index, 1);
				handle.edits.push({index: op.index});
			}
			break;
		}
	}
}

function adoptSheets(
	scene: Scene,
	fresh: Scene,
	from: Document | ShadowRoot,
	to: Document | ShadowRoot,
): void {
	const handles = scene.adoptedBy.get(from) ?? [];
	to.adoptedStyleSheets = handles.map((handle) => {
		const sheet = new (fresh.dom.window as unknown as {
			CSSStyleSheet: typeof CSSStyleSheet;
		}).CSSStyleSheet();
		sheet.replaceSync(sheetText(handle.rules));
		sheet.disabled = handle.disabled;
		return sheet;
	});
}

function copyChildren(
	scene: Scene,
	fresh: Scene,
	from: Node,
	to: Node,
	pairs: Map<Element, Element>,
	disabled: Element[],
): void {
	for (const child of from.childNodes) {
		if (child.nodeType === 3) {
			to.appendChild(fresh.document.createTextNode((child as Text).data));
		} else if (child.nodeType === 1) {
			const element = child as Element;
			const copy = fresh.document.createElement(element.localName);
			for (const {name, value} of element.attributes) {
				copy.setAttribute(name, value);
			}
			to.appendChild(copy);
			copyElement(scene, fresh, element, copy, pairs, disabled);
		}
	}
}

function copyElement(
	scene: Scene,
	fresh: Scene,
	element: Element,
	copy: Element,
	pairs: Map<Element, Element>,
	disabled: Element[],
): void {
	pairs.set(element, copy);
	const key = scene.keys.get(element);
	if (key !== undefined) {
		fresh.keys.set(copy, key);
	}
	const handle = scene.styleSheets.get(element);
	if (handle !== undefined) {
		// The text the live element holds, which shows where a rule displays
		// it, and then the rules as its sheet has them.
		copy.textContent = handle.text;
		const sheet = (copy as HTMLStyleElement).sheet;
		for (const edit of sheet === null ? [] : handle.edits) {
			if ("insert" in edit) {
				sheet!.insertRule(edit.insert, edit.index);
			} else {
				sheet!.deleteRule(edit.index);
			}
		}
		if (handle.disabled) {
			disabled.push(copy);
		}
		return;
	}
	copyChildren(scene, fresh, element, copy, pairs, disabled);
	if (element.localName === "input") {
		const input = element as HTMLInputElement;
		if (input.type === "checkbox") {
			(copy as HTMLInputElement).checked = input.checked;
		} else {
			(copy as HTMLInputElement).value = input.value;
		}
	}
	if (element.shadowRoot !== null) {
		const root = copy.attachShadow({mode: "open"});
		copyChildren(scene, fresh, element.shadowRoot, root, pairs, disabled);
		adoptSheets(scene, fresh, element.shadowRoot, root);
	}
}

/**
 * A new document in the state the scene's is in, which has styled nothing
 * on the way there.
 */
export async function rebuild(scene: Scene): Promise<Scene> {
	const fresh = createScene();
	const {document} = scene;
	const pairs = new Map<Element, Element>();
	const disabled: Element[] = [];
	for (const [from, to] of [
		[document.documentElement, fresh.document.documentElement],
		[document.head, fresh.document.head],
		[document.body, fresh.document.body],
	]) {
		for (const {name, value} of from.attributes) {
			to.setAttribute(name, value);
		}
	}
	pairs.set(document.documentElement, fresh.document.documentElement);
	copyElement(
		scene,
		fresh,
		document.head,
		fresh.document.head,
		pairs,
		disabled,
	);
	copyElement(
		scene,
		fresh,
		document.body,
		fresh.document.body,
		pairs,
		disabled,
	);
	adoptSheets(scene, fresh, document, fresh.document);
	for (const style of disabled) {
		const sheet = (style as HTMLStyleElement).sheet;
		if (sheet !== null) {
			sheet.disabled = true;
		}
	}
	const focused = deepActiveElement(document);
	const extra = (_(document as never) as {extra: {
		hoveredElement?: Element;
		focusVisible?: boolean;
	};}).extra;
	const pressed = getActiveElement(document);
	// Before the fragment and the focus, which read styles: one to scroll
	// to its target, the other to learn what can take it.
	setDocumentFocusVisible(fresh.document, extra.focusVisible ?? true);
	setHoveredElement(fresh.document, pairs.get(extra.hoveredElement!) ?? null);
	setActiveElement(fresh.document, pairs.get(pressed!) ?? null);
	const hash = (scene.dom.window as unknown as Window).location.hash;
	if (hash !== "") {
		(fresh.dom.window as unknown as Window).location.hash = hash;
	}
	(pairs.get(focused!) as HTMLElement | undefined)?.focus();
	fresh.dom.attach();
	await frame(fresh);
	if (
		pairs.get(focused!) !== (deepActiveElement(fresh.document) ?? undefined)
	) {
		// The fresh document would not focus what the live one holds focused,
		// as an element a later change took out of rendering. Focused late,
		// through the engine's own restyle, which is the weaker comparison.
		(pairs.get(focused!) as HTMLElement | undefined)?.focus();
		await frame(fresh);
	}
	return fresh;
}

/** Every element of the document and its shadow trees, in tree order. */
export function allElements(document: Document): Element[] {
	const found: Element[] = [];
	const visit = (root: Document | ShadowRoot): void => {
		for (const element of root.querySelectorAll("*")) {
			found.push(element);
			if (element.shadowRoot) {
				visit(element.shadowRoot);
			}
		}
	};
	visit(document);
	return found;
}

function describeElement(scene: Scene, element: Element): string {
	const window = scene.dom.window as unknown as Window;
	const style = window.getComputedStyle(element);
	let text = `${element.localName}@${scene.keys.get(element) ?? "-"}`;
	for (let index = 0; index < PROPERTIES.length; index++) {
		text += ` ${style.getPropertyValue(PROPERTIES[index])};`;
	}
	for (const pseudo of PSEUDO_ELEMENTS) {
		const pseudoStyle = window.getComputedStyle(element, pseudo);
		text += ` ${pseudo}`;
		for (const property of PSEUDO_PROPERTIES) {
			text += ` ${pseudoStyle.getPropertyValue(property)};`;
		}
	}
	return text;
}

/** The sampled style of every element, and its pseudo-elements'. */
export function describe(scene: Scene): string[] {
	return allElements(scene.document).map((element) =>
		describeElement(scene, element),
	);
}

export function screen(scene: Scene): string {
	return scene.terminal.getStaticANSI();
}

export interface Failure {
	step: number;
	kind: "style" | "screen" | "throw";
	detail: string;
}

export interface StepMeasure {
	step: number;
	kinds: string[];
	elements: number;
	restyled: number;
	minimal: number;
}

export interface Result {
	failure: Failure | null;
	measures: StepMeasure[];
}

function firstDifference(live: string[], fresh: string[]): string {
	const length = Math.max(live.length, fresh.length);
	const lines: string[] = [];
	for (let index = 0; index < length && lines.length < 6; index++) {
		if (live[index] !== fresh[index]) {
			lines.push(`  live:  ${live[index]}\n  fresh: ${fresh[index]}`);
		}
	}
	return lines.join("\n");
}

/**
 * Runs the case, comparing with a fresh document after every step, and
 * stops at the first that differs. With `measure`, counts each step's
 * restyled elements against those whose style differs.
 */
export function run(
	given: Case,
	options: {measure?: boolean} = {},
): Promise<Result> {
	return trapping(() => runTrapped(given, options));
}

async function runTrapped(
	given: Case,
	options: {measure?: boolean},
): Promise<Result> {
	const measures: StepMeasure[] = [];
	let scene: Scene | null = null;
	let fresh: Scene | null = null;
	let step = -1;
	try {
		scene = await mount(given);
		for (step = 0; step < given.steps.length; step++) {
			let before: Element[] = [];
			let keys: Array<object | null> = [];
			let styles: string[] = [];
			if (options.measure) {
				before = allElements(scene.document);
				styles = before.map((element) => describeElement(scene!, element));
				keys = before.map((element) =>
					getStyleKey(element as unknown as Parameters<typeof getStyleKey>[0]),
				);
			}
			for (const op of given.steps[step]) {
				await apply(scene, op);
			}
			await frame(scene);
			const live = describe(scene);
			if (options.measure) {
				let restyled = 0;
				let minimal = 0;
				let elements = 0;
				for (let index = 0; index < before.length; index++) {
					const element = before[index];
					if (!element.isConnected) {
						continue;
					}
					elements++;
					const key = getStyleKey(
						element as unknown as Parameters<typeof getStyleKey>[0],
					);
					if (key !== keys[index]) {
						restyled++;
					}
					if (describeElement(scene, element) !== styles[index]) {
						minimal++;
					}
				}
				measures.push({
					step,
					kinds: given.steps[step].map((op) => op.kind),
					elements,
					restyled,
					minimal,
				});
			}
			fresh = await rebuild(scene);
			const expected = describe(fresh);
			if (live.join("\n") !== expected.join("\n")) {
				return {
					failure: {
						step,
						kind: "style",
						detail: firstDifference(live, expected),
					},
					measures,
				};
			}
			const liveScreen = screen(scene);
			const freshScreen = screen(fresh);
			if (liveScreen !== freshScreen) {
				return {
					failure: {
						step,
						kind: "screen",
						detail:
							`--- live\n${scene.terminal.getPlainText().trimEnd()}\n` +
							`--- fresh\n${fresh.terminal.getPlainText().trimEnd()}`,
					},
					measures,
				};
			}
			fresh.dom.dispose();
			fresh = null;
		}
		return {failure: null, measures};
	} catch (error) {
		return {
			failure: {
				step,
				kind: "throw",
				detail: error instanceof Error
					? error.stack ?? error.message
					: String(error),
			},
			measures,
		};
	} finally {
		scene?.dom.dispose();
		fresh?.dom.dispose();
	}
}

function serializeNode(spec: NodeSpec, indent: string): string {
	const attributes = [["data-n", String(spec.key)], ...spec.attributes]
		.map(([name, value]) => (value === "" ? ` ${name}` : ` ${name}="${value}"`))
		.join("");
	let inner = spec.text;
	const deeper = indent + "  ";
	if (spec.shadow !== null) {
		inner += `\n${deeper}<template shadowrootmode="open">`;
		for (const sheet of spec.shadow.sheets) {
			inner += `\n${deeper}  ${serializeSheet(sheet)}`;
		}
		for (const child of spec.shadow.children) {
			inner += `\n${serializeNode(child, deeper + "  ")}`;
		}
		inner += `\n${deeper}</template>`;
	}
	for (const child of spec.children) {
		inner += `\n${serializeNode(child, deeper)}`;
	}
	if (inner.includes("\n")) {
		inner += `\n${indent}`;
	}
	return `${indent}<${spec.tag}${attributes}>${inner}</${spec.tag}>`;
}

function serializeSheet(sheet: SheetSpec): string {
	const how = sheet.adopted ? " adopted" : "";
	const media = sheet.media === null ? "" : ` media="${sheet.media}"`;
	return `<style data-s="${sheet.key}"${how}${media}>${
		sheet.rules.join(" ")
	}</style>`;
}

function serializeOp(op: Op): string {
	if (op.kind === "insert") {
		return `insert under ${op.parent} at ${op.index}:\n${
			serializeNode(op.spec, "      ")
		}`;
	}
	if (op.kind === "sheet-add") {
		return `sheet-add ${op.host === null ? "document" : `host ${op.host}`}: ${
			serializeSheet(op.sheet)
		}`;
	}
	const {kind, ...rest} = op;
	return `${kind} ${JSON.stringify(rest)}`;
}

/** The case as markup and a list of steps, for a report. Body is node 0. */
export function serialize(given: Case): string {
	const lines = [
		`<html class="${given.rootClasses.join(" ")}">`,
		...given.sheets.map(serializeSheet),
		"<body data-n=0>",
		...given.tree.map((node) => serializeNode(node, "  ")),
		"</body>",
		"steps:",
	];
	given.steps.forEach((step, index) => {
		lines.push(`  ${index}: ${step.map(serializeOp).join("\n     ")}`);
	});
	return lines.join("\n");
}

function mapNodes(
	nodes: NodeSpec[],
	change: (node: NodeSpec) => NodeSpec | null,
): NodeSpec[] {
	const mapped: NodeSpec[] = [];
	for (const node of nodes) {
		const changed = change(node);
		if (changed === null) {
			continue;
		}
		mapped.push({
			...changed,
			children: mapNodes(changed.children, change),
			shadow: changed.shadow === null
				? null
				: {
					sheets: changed.shadow.sheets,
					children: mapNodes(changed.shadow.children, change),
				},
		});
	}
	return mapped;
}

function withNodes(
	given: Case,
	change: (node: NodeSpec) => NodeSpec | null,
): Case {
	return {
		...given,
		tree: mapNodes(given.tree, change),
		steps: given.steps.map((step) =>
			step.map((op) =>
				op.kind === "insert"
					? {
						...op,
						spec:
							mapNodes([op.spec], change)[0] ??
							{...op.spec, children: [], shadow: null},
					}
					: op,
			),
		),
	};
}

function everyNode(given: Case): NodeSpec[] {
	const found: NodeSpec[] = [];
	const visit = (nodes: NodeSpec[]): void => {
		for (const node of nodes) {
			found.push(node);
			visit(node.children);
			if (node.shadow !== null) {
				visit(node.shadow.children);
			}
		}
	};
	visit(given.tree);
	for (const step of given.steps) {
		for (const op of step) {
			if (op.kind === "insert") {
				visit([op.spec]);
			}
		}
	}
	return found;
}

function withSheets(
	given: Case,
	change: (sheet: SheetSpec) => SheetSpec,
): Case {
	const changed = withNodes(given, (node) =>
		node.shadow === null
			? node
			: {
				...node,
				shadow: {...node.shadow, sheets: node.shadow.sheets.map(change)},
			},
	);
	return {
		...changed,
		sheets: given.sheets.map(change),
		steps: changed.steps.map((step) =>
			step.map((op) =>
				op.kind === "sheet-add" ? {...op, sheet: change(op.sheet)} : op,
			),
		),
	};
}

/** Every sheet of the case: the document's, its shadow trees', and those added. */
export function everySheet(given: Case): SheetSpec[] {
	const found = [...given.sheets];
	for (const node of everyNode(given)) {
		if (node.shadow !== null) {
			found.push(...node.shadow.sheets);
		}
	}
	for (const step of given.steps) {
		for (const op of step) {
			if (op.kind === "sheet-add") {
				found.push(op.sheet);
			}
		}
	}
	return found;
}

// The smaller cases one reduction away, the larger cuts first.
function reductions(given: Case): Array<() => Case> {
	const found: Array<() => Case> = [];
	for (let index = given.steps.length - 1; index >= 0; index--) {
		found.push(() => ({
			...given,
			steps: given.steps.filter((_step, at) => at !== index),
		}));
	}
	for (let index = 0; index < given.steps.length; index++) {
		const step = given.steps[index];
		for (let each = 0; step.length > 1 && each < step.length; each++) {
			found.push(() => ({
				...given,
				steps: given.steps.map((ops, at) =>
					at === index ? ops.filter((_op, position) => position !== each) : ops,
				),
			}));
		}
	}
	const sheets = everySheet(given);
	for (const sheet of sheets) {
		if (sheet.rules.length > 1) {
			found.push(() =>
				withSheets(given, (each) =>
					each.key === sheet.key ? {...each, rules: []} : each,
				),
			);
		}
	}
	const nodes = everyNode(given);
	for (const node of nodes) {
		found.push(() =>
			withNodes(given, (each) => (each.key === node.key ? null : each)),
		);
	}
	for (const sheet of sheets) {
		for (let index = 0; index < sheet.rules.length; index++) {
			found.push(() =>
				withSheets(given, (each) =>
					each.key === sheet.key
						? {...each, rules: each.rules.filter((_rule, at) => at !== index)}
						: each,
				),
			);
		}
	}
	for (const node of nodes) {
		if (node.shadow !== null) {
			found.push(() =>
				withNodes(given, (each) =>
					each.key === node.key ? {...each, shadow: null} : each,
				),
			);
		}
		// The children take the node's place.
		if (node.children.length > 0 && node.shadow === null) {
			found.push(() => ({
				...withNodes(given, (each) =>
					each.children.some((child) => child.key === node.key)
						? {
							...each,
							children: each.children.flatMap((child) =>
								child.key === node.key ? child.children : [child],
							),
						}
						: each,
				),
				tree: mapNodes(
					given.tree.flatMap((top) =>
						top.key === node.key ? top.children : [top],
					),
					(each) =>
						each.children.some((child) => child.key === node.key)
							? {
								...each,
								children: each.children.flatMap((child) =>
									child.key === node.key ? child.children : [child],
								),
							}
							: each,
				),
			}));
		}
		for (let index = 0; index < node.attributes.length; index++) {
			const [name, value] = node.attributes[index];
			const without = node.attributes.filter((_pair, at) => at !== index);
			found.push(() =>
				withNodes(given, (each) =>
					each.key === node.key ? {...each, attributes: without} : each,
				),
			);
			const tokens = value.split(" ");
			for (
				let token = 0;
				name === "class" && tokens.length > 1 && token < tokens.length;
				token++
			) {
				const fewer = tokens.filter((_name, at) => at !== token).join(" ");
				found.push(() =>
					withNodes(given, (each) =>
						each.key === node.key
							? {
								...each,
								attributes: each.attributes.map((pair) =>
									pair[0] === "class" ? ["class", fewer] : pair,
								),
							}
							: each,
					),
				);
			}
		}
		if (node.text !== "") {
			found.push(() =>
				withNodes(given, (each) =>
					each.key === node.key ? {...each, text: ""} : each,
				),
			);
		}
	}
	for (let index = 0; index < given.rootClasses.length; index++) {
		found.push(() => ({
			...given,
			rootClasses: given.rootClasses.filter((_name, at) => at !== index),
		}));
	}
	return found;
}

/**
 * The smallest case found that still fails as `failure` does, within a
 * budget of runs.
 */
export async function shrink(
	given: Case,
	failure: Failure,
	budget = 600,
): Promise<{case: Case; failure: Failure}> {
	let best = {...given, steps: given.steps.slice(0, failure.step + 1)};
	let found = failure;
	let runs = 0;
	for (let reduced = true; reduced && runs < budget;) {
		reduced = false;
		let candidates = reductions(best);
		// After a cut, the list is made again and read from the same place:
		// what came before it failed already and mostly would again.
		for (let index = 0; index < candidates.length && runs < budget;) {
			const candidate = candidates[index]();
			runs++;
			const result = await run(candidate);
			if (result.failure !== null && result.failure.kind === failure.kind) {
				best = {
					...candidate,
					steps: candidate.steps.slice(0, result.failure.step + 1),
				};
				found = result.failure;
				reduced = true;
				candidates = reductions(best);
			} else {
				index++;
			}
		}
	}
	return {case: best, failure: found};
}

/** What a selector is made of, for grouping precision by construct. */
export function constructs(rule: string): string[] {
	const found = new Set<string>();
	const tests: Array<[string, RegExp]> = [
		[":has", /:has\(/],
		[":not", /:not\(/],
		[":is/:where", /:(is|where)\(/],
		["nesting", /&|\{[^{}]*\{/],
		["nth of S", / of /],
		[":nth-*", /:nth-/],
		[":first/last/only", /:(first|last|only)-/],
		[":empty", /:empty/],
		[":root", /:root/],
		[":hover", /:hover/],
		[":active", /:active/],
		[":focus*", /:focus/],
		[
			"form state",
			/:(checked|disabled|enabled|required|optional|read-only|placeholder-shown)/,
		],
		[":target", /:target/],
		[":open", /:open/],
		[":defined/:any-link", /:(defined|any-link)/],
		[":host*", /:host/],
		["::slotted", /::slotted/],
		["::part", /::part/],
		["pseudo-element", /::(before|after|marker)/],
		["sibling", /[+~]/],
		["attribute", /\[/],
		["@scope", /@scope/],
		["@container", /@container/],
		["@media/@supports/@layer", /@(media|supports|layer)/],
	];
	const selector = rule.replace(/\{[^{}]*\}/g, "{}");
	for (const [name, pattern] of tests) {
		if (pattern.test(name === "nesting" ? rule : selector)) {
			found.add(name);
		}
	}
	if (found.size === 0) {
		found.add("plain");
	}
	return [...found];
}
