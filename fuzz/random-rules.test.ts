/**
 * Property test: rules drawn from a small grammar of compounds,
 * combinators, structural pseudo-classes, :has(), :not(), layers and
 * nesting, over small trees edited at random, must style each element as
 * a page built fresh from the same markup. Edits include children coming,
 * going and moving, class and attribute changes, a child changed after it
 * left in the same tick, and sheets joining and leaving.
 *
 * CI runs a few cases of each. `DEEP=1` runs the full set, which catches
 * each regression the review of the Reddit changes found when its fix is
 * broken; run it after changing how restyles reach siblings or sheets:
 *
 *   DEEP=1 node node_modules/@b9g/libuild/cli.js test -p bun fuzz/random-rules.test.ts
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "../tests/test-utils.js";

const DEEP = Boolean(process.env.DEEP);

// What rules name, and the wider set elements draw from, so most children
// are ones no rule names, as on a real page.
const TAGS = ["b", "i", "u", "s", "span"];
const CLASSES = ["a", "b", "c"];
const ELEMENT_TAGS = [...TAGS, "em", "q", "kbd", "var", "abbr", "small"];
const ELEMENT_CLASSES = [...CLASSES, "d", "e", "f", "g", "h"];
const PSEUDOS = [
	":first-child",
	":last-child",
	":only-child",
	":nth-child(2)",
	":nth-last-child(2)",
	":first-of-type",
	":last-of-type",
	":empty",
	":not(.a)",
	":has(+ .b)",
	":has(> .c)",
	":is(.a + *)",
	":nth-child(odd of .c)",
	// A way to match with none of the keys the other has.
	":is(.a, :first-child)",
	":where(.b, :empty)",
	// Siblings read of an element an argument leads to, in :has() too.
	":is(.a + .b *)",
	":not(.a ~ *)",
	":has(.c:is(.a + .b .c))",
	// Counts of matching siblings, which a sibling combinator may follow.
	":nth-child(2 of .b)",
	":nth-last-child(1 of .a)",
	// A :has() inside another's argument.
	":has(.c:has(.a))",
	":has(+ .b:has(~ .c))",
	// A :has() asked through another pseudo-class.
	":is(:has(.a), .b)",
	":nth-child(1 of :has(.b))",
	":is(:has(> .c) *)",
	// A name the subject requires through the last compound of an
	// argument, or through what a count matches.
	":is(.a b)",
	":is(b, .c i)",
	":nth-child(1 of i)",
];
// Rules that key every compound, so changes take the precise paths
// rather than the walk a rule naming any element forces.
const KEYED_PSEUDOS = [
	":first-child",
	":last-child",
	":only-child",
	":nth-child(2)",
	":nth-last-child(2)",
	":first-of-type",
	":last-of-type",
	":empty",
	":not(.a)",
];
// Rules that declare nothing inherited, a few to a page, on what is above
// the subject. An inheriting rule would restyle everything below anyway, and
// so would a class another rule names above its subject.
const BOXED_PSEUDOS = [
	":is(.d *)",
	":where(.e, .e *)",
	":not(.f *)",
	":is([data-y] *)",
	":is(.g > *)",
	":is(.h i .d *)",
	":lang(fr)",
	":dir(rtl)",
];
const COMBINATORS = [" + ", " ~ ", " > ", " "];
const SIBLING_HEAVY = [" + ", " ~ ", " + ", " ~ ", " > "];

// mulberry32: a linear congruential generator's low bits repeat too soon
// for small ranges.
function *random(seed: number): Generator<number> {
	let state = seed >>> 0;
	for (;;) {
		state = (state + 0x6d2b79f5) >>> 0;
		let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		yield (mixed ^ (mixed >>> 14)) >>> 0;
	}
}

interface Draw {
	keyed: boolean;
	boxed: boolean;
	int(below: number): number;
	pick<T>(items: readonly T[]): T;
	chance(percent: number): boolean;
}

function createDraw(seed: number, kind: string): Draw {
	const generator = random(seed);
	const int = (below: number): number => generator.next().value! % below;
	return {
		keyed: kind === "keyed",
		boxed: kind === "boxed",
		int,
		pick: (items) => items[int(items.length)],
		chance: (percent) => int(100) < percent,
	};
}

// A compound's text, and the tag and class an element realizing it takes.
interface Part {
	text: string;
	tag: string;
	name: string;
}

function compound(draw: Draw): Part {
	const tag = draw.chance(60) ? draw.pick(TAGS) : "";
	const name = draw.chance(50) || (draw.keyed && !tag)
		? draw.pick(CLASSES)
		: "";
	let text = tag + (name ? `.${name}` : "");
	if (draw.chance(draw.boxed ? 80 : 45)) {
		text += draw.pick(
			draw.keyed ? KEYED_PSEUDOS : draw.boxed ? BOXED_PSEUDOS : PSEUDOS,
		);
	}
	if (draw.chance(10)) {
		text += "[data-x]";
	}
	return {text: text || "*", tag: tag || draw.pick(TAGS), name};
}

// Selectors drawn so far, which trees are partly built to realize.
const drawn: Array<{parts: Part[]; combinators: string[]}> = [];

function selector(draw: Draw): string {
	const parts = [compound(draw)];
	const combinators: string[] = [];
	for (let count = draw.int(4); count > 0; count--) {
		combinators.push(draw.pick(draw.keyed ? SIBLING_HEAVY : COMBINATORS));
		parts.push(compound(draw));
	}
	drawn.push({parts, combinators});
	let text = parts[0].text;
	for (let index = 0; index < combinators.length; index++) {
		text += combinators[index] + parts[index + 1].text;
	}
	return text;
}

// Elements realizing a drawn selector's compounds, siblings across a
// sibling combinator and children across the others, with elements no
// rule names put between siblings for edits to move.
function realize(draw: Draw, document: Document): Element {
	const {parts, combinators} = draw.pick(drawn);
	const make = (part: Part): Element => {
		const made = document.createElement(part.tag);
		if (part.name) {
			made.className = part.name;
		}
		// Marked for edits, by an attribute no rule reads.
		made.setAttribute("title", "r");
		made.textContent = "x";
		return made;
	};
	const top = document.createElement("div");
	let parent: Element = top;
	parent.append(make(parts[0]));
	for (let index = 0; index < combinators.length; index++) {
		const combinator = combinators[index].trim();
		if (combinator === "+" || combinator === "~") {
			if (draw.chance(40)) {
				const noise = element(draw, document, 0);
				noise.setAttribute("title", "n");
				parent.append(noise);
			}
			parent.append(make(parts[index + 1]));
		} else {
			const holder = parent.lastElementChild!;
			holder.textContent = "";
			holder.append(make(parts[index + 1]));
			parent = holder;
		}
	}
	return top;
}

function declarations(draw: Draw, index: number): string {
	if (draw.boxed) {
		return `margin-left: ${index + 1}px`;
	}
	const all = [
		`color: rgb(${index + 1}, 0, 0)`,
		`--v: ${index + 1}`,
		`font-weight: ${draw.pick([300, 600, 800])}`,
		`margin-left: ${draw.int(3)}px`,
		"text-decoration: underline",
	];
	return all.filter(() => draw.chance(45)).join("; ") || all[0];
}

// A sheet of a few rules, some in a layer, some nested in a style rule.
function sheet(draw: Draw, base: number): string {
	let css = "";
	for (let index = 0;
		index < (draw.keyed || draw.boxed ? 1 + draw.int(2) : 2 + draw.int(4));
		index++) {
		const rule = `${selector(draw)} { ${declarations(draw, base + index)} }`;
		if (draw.boxed && draw.chance(30)) {
			const root = draw.pick([".d", ".e", "[data-y]", "i"]);
			const limit = draw.chance(50) ? ` to (${draw.pick([".f", "b"])})` : "";
			css += `@scope (${root})${limit} { ${rule} } `;
			continue;
		}
		const wrap = draw.int(10);
		css += wrap === 0
			? `@layer ${draw.pick(["x", "y"])} { ${rule} } `
			: wrap === 1
			? `div { @layer ${draw.pick(["x", "y"])} { ${rule} } } `
			: wrap === 2 ? `@media all { ${rule} } ` : `${rule} `;
	}
	return css;
}

function element(draw: Draw, document: Document, depth: number): Element {
	const made = document.createElement(draw.pick(ELEMENT_TAGS));
	if (draw.chance(50)) {
		made.className = draw.pick(ELEMENT_CLASSES);
	}
	if (draw.chance(10)) {
		made.setAttribute("data-x", "");
	}
	if (depth > 0 && draw.chance(40)) {
		for (let count = 1 + draw.int(draw.keyed ? 6 : 3); count > 0; count--) {
			made.append(element(draw, document, depth - 1));
		}
	} else if (draw.chance(70)) {
		made.textContent = "x";
	}
	return made;
}

function read(dom: TermDOM): string {
	return [...dom.document.body.querySelectorAll("*")].map((node) => {
		const style = dom.window.getComputedStyle(node);
		return `${node.localName}.${node.className} ${style.color} ${style.fontWeight} ` +
			`${style.marginLeft} ${style.textDecorationLine} ${style.getPropertyValue("--v")}`;
	}).join("\n");
}

function edit(draw: Draw, dom: TermDOM, base: number): void {
	const {document} = dom;
	const root = document.body.firstElementChild!;
	// Most edits land in the runs built to realize a rule, and on what
	// stands between their members.
	const marked = [...root.querySelectorAll("[title]")];
	const nodes = marked.length > 0 && draw.chance(70)
		? marked
		: [...root.querySelectorAll("*")];
	const target = nodes.length > 0 ? draw.pick(nodes) : null;
	if (draw.boxed && draw.chance(60)) {
		const parents = [...root.querySelectorAll("*")].filter((node) =>
			node.childElementCount > 0);
		const parent = parents.length > 0 ? draw.pick(parents) : root;
		const [name, value] = draw.pick([
			["class", draw.pick(["d", "e", "f", "g"])],
			["data-y", ""],
			["lang", "fr"],
			["dir", "rtl"],
		]);
		if (name === "class") {
			parent.classList.toggle(value);
		} else if (parent.hasAttribute(name)) {
			parent.removeAttribute(name);
		} else {
			parent.setAttribute(name, value);
		}
		return;
	}
	switch (draw.int(8)) {
		case 0:
			target?.remove();
			break;
		case 1: {
			const parent = target ?? root;
			const at = parent.children.length > 0
				? draw.pick([...parent.children])
				: null;
			parent.insertBefore(element(draw, document, 1), at);
			break;
		}
		case 2: {
			const to = nodes.length > 0 ? draw.pick(nodes) : null;
			if (target && to && !target.contains(to)) {
				to.parentElement?.insertBefore(
					target,
					draw.chance(50) ? to : to.nextSibling,
				);
			}
			break;
		}
		case 3:
			if (target) {
				target.className = draw.chance(30) ? "" : draw.pick(ELEMENT_CLASSES);
			}
			break;
		case 4:
			target?.toggleAttribute("data-x");
			break;
		case 5:
			// A child that leaves and changes before anything reads it.
			if (target) {
				target.remove();
				target.className = draw.pick(["", ...ELEMENT_CLASSES]);
			}
			break;
		case 6: {
			const style = document.createElement("style");
			style.textContent = sheet(draw, base);
			document.head.append(style);
			break;
		}
		default: {
			const styles = [...document.head.querySelectorAll("style")];
			if (styles.length > 1) {
				draw.pick(styles.slice(1)).remove();
			}
		}
	}
}

// Keyed pages with few rules each, so one rule's reach rarely covers for
// another's, and a few broad ones.
const BROAD = DEEP ? [11, 22, 33, 44, 55, 66] : [11];
const KEYED = Array.from({length: DEEP ? 12 : 1}, (_, index) => 1000 +
	index * 7);
const BOXED = Array.from({length: DEEP ? 24 : 2}, (_, index) => 2000 +
	index * 7);
for (const [seed, kind] of [
	...BROAD.map((seed) => [seed, "broad"] as const),
	...KEYED.map((seed) => [seed, "keyed"] as const),
	...BOXED.map((seed) => [seed, "boxed"] as const),
]) {
	test(`random ${kind} rules over random edits style as a fresh page, seed ${seed}`, async () => {
		const draw = createDraw(seed, kind);
		drawn.length = 0;
		const dom = new TermDOM({
			transport: new MockProcess({cols: 40, rows: 20}).transport,
		});
		dom.document.head.innerHTML =
			`<style>${sheet(draw, 0)}${sheet(draw, 10)}</style><style>${sheet(draw, 20)}</style>`;
		const root = dom.document.createElement("div");
		for (let count = 0; count < (draw.keyed ? 10 : 4); count++) {
			root.append(element(draw, dom.document as unknown as Document, 2));
		}
		for (let count = 0; count < 6; count++) {
			root.append(realize(draw, dom.document as unknown as Document));
		}
		dom.document.body.append(root);
		await dom.attach();
		await nextFrame(dom);
		for (let round = 0; round < (DEEP ? (draw.keyed ? 16 : 24) : 8); round++) {
			for (let count = 1 + draw.int(3); count > 0; count--) {
				edit(draw, dom, 40 + round * 10);
			}
			if (draw.chance(50)) {
				await nextFrame(dom);
			}
			const fresh = new TermDOM({
				transport: new MockProcess({cols: 40, rows: 20}).transport,
			});
			fresh.document.head.innerHTML = dom.document.head.innerHTML;
			fresh.document.body.innerHTML = dom.document.body.innerHTML;
			await fresh.attach();
			expect({seed, round, styles: read(dom)}).toEqual({
				seed,
				round,
				styles: read(fresh),
			});
			await fresh.dispose();
		}
		await dom.dispose();
	});
}

// A compound naming a class alone, on an element of any tag.
function classOnly(draw: Draw): Part {
	const name = draw.pick(CLASSES);
	return {text: `.${name}`, tag: draw.pick(TAGS), name};
}

// One sibling selector at a time, over a run of children that realizes
// it with children no rule names in its gaps, and one edit there: such a
// child comes or goes, or a member leaves and loses its class before the
// batch is read. Some runs sit under an ancestor the rule names, with
// compounds that name nothing but where they stand. A rule's subject must
// end as a fresh page styles it.
// One stream across the parts below, which run in order, so the cases
// are the same however they are split.
const runDraw = createDraw(4242, "keyed");
let runTrial = 0;

async function editRuns(trials: number): Promise<void> {
	const draw = runDraw;
	const SIBLING = [" + ", " ~ "];
	const KEYLESS = [":first-child", ":last-child", ":only-child", ":not(.a)"];
	const NOISE = ["em", "q", "kbd", "var", "small"];
	const failures: string[] = [];
	for (const end = runTrial + trials; runTrial < end; runTrial++) {
		const trial = runTrial;
		const under = draw.chance(25);
		const part = (): Part =>
			under && draw.chance(40)
				? {text: draw.pick(KEYLESS), tag: draw.pick(TAGS), name: ""}
				: draw.chance(30) ? classOnly(draw) : compound(draw);
		const parts = [part()];
		const combinators: string[] = [];
		for (let count = 1 + draw.int(3); count > 0; count--) {
			combinators.push(draw.pick(SIBLING));
			parts.push(part());
		}
		// A tenth end on a compound that tests for nothing after it.
		if (trial % 10 === 0 && !parts.at(-1)!.text.includes(":")) {
			parts.at(-1)!.text += ":last-child";
		}
		let css = under ? `.w ${parts[0].text}` : parts[0].text;
		for (let index = 0; index < combinators.length; index++) {
			css += combinators[index] + parts[index + 1].text;
		}
		css += " { color: rgb(200, 0, 0) }";
		const noise = (): string => {
			const tag = draw.pick(NOISE);
			return `<${tag}>${draw.pick(["", "x"])}</${tag}>`;
		};
		const children: string[] = [];
		if (draw.chance(30)) {
			children.push(noise());
		}
		for (let index = 0; index < parts.length; index++) {
			const {tag, name} = parts[index];
			children.push(`<${tag}${name ? ` class=${name}` : ""}>x</${tag}>`);
			if (index < parts.length - 1 && draw.chance(50)) {
				children.push(noise());
			}
		}
		const list = `<div id=list>${children.join("")}</div>`;
		const markup = under ? `<section class=w>${list}</section>` : list;
		const dom = new TermDOM({transport: new MockProcess().transport});
		dom.document.head.innerHTML = `<style>${css}</style>`;
		dom.document.body.innerHTML = markup;
		await dom.attach();
		await nextFrame(dom);
		read(dom);
		const parent = dom.document.getElementById("list")!;
		const isNoise = (node: Element): boolean => NOISE.includes(node.localName);
		const noises = [...parent.children].filter(isNoise);
		const members = [...parent.children].filter((node) => !isNoise(node));
		const named = members.filter((node) => node.className !== "");
		const kind = draw.int(3);
		if (kind === 0 && noises.length > 0) {
			draw.pick(noises).remove();
		} else if (kind === 2 && named.length > 0) {
			// Mostly the first, which anchors what follows it.
			const member = draw.chance(70) ? named[0] : draw.pick(named);
			member.remove();
			member.className = "";
		} else {
			// Half at the end, past what may have been the last child.
			const at = draw.chance(50) ? null : draw.pick([...parent.children]);
			const added = dom.document.createElement(draw.pick(NOISE));
			added.textContent = "x";
			parent.insertBefore(added, at);
		}
		if (draw.chance(50)) {
			await nextFrame(dom);
		}
		const after = read(dom);
		const fresh = new TermDOM({transport: new MockProcess().transport});
		fresh.document.head.innerHTML = dom.document.head.innerHTML;
		fresh.document.body.innerHTML = dom.document.body.innerHTML;
		await fresh.attach();
		if (after !== read(fresh)) {
			failures.push(`${css} | ${markup} -> ${dom.document.body.innerHTML}`);
		}
		await fresh.dispose();
		await dom.dispose();
	}
	expect(failures.slice(0, 5)).toEqual([]);
}

for (let part = 1; part <= (DEEP ? 3 : 1); part++) {
	test(`one edit in a run of siblings realizing a random rule styles as a fresh page, part ${part}`, () =>
		editRuns(DEEP ? 200 : 40));
}

// Sheets of random rules, some in layers, some in layers nested in a style
// rule, over a random tree: dropping any one must leave the page a fresh
// one without it gives.
test("dropping one of several random sheets styles as a fresh page without it", async () => {
	const draw = createDraw(777, "broad");
	const failures: string[] = [];
	for (let trial = 0; trial < (DEEP ? 120 : 20); trial++) {
		drawn.length = 0;
		// Layers whose rules compete for the same elements, so their order
		// shows, declared at the top or nested in a style rule.
		const layered = (index: number): string => {
			const layer = draw.pick(["x", "y", "z"]);
			const rule = `${draw.pick(["*", "b", ".a", "span"])} { color: rgb(${index}, 9, 9) }`;
			return draw.chance(50)
				? `div { @layer ${layer} { ${rule} } } `
				: `@layer ${layer} { div ${rule} } `;
		};
		const sheets: string[] = [];
		for (let count = 2 + draw.int(3); count > 0; count--) {
			let css = draw.chance(50) ? sheet(draw, sheets.length * 10) : "";
			for (let rules = 1 + draw.int(2); rules > 0; rules--) {
				css += layered(sheets.length * 10 + rules);
			}
			sheets.push(css);
		}
		const dom = new TermDOM({transport: new MockProcess().transport});
		dom.document.head.innerHTML = sheets
			.map((css) => `<style>${css}</style>`)
			.join("");
		const root = dom.document.createElement("div");
		for (let count = 0; count < 4; count++) {
			root.append(element(draw, dom.document as unknown as Document, 2));
		}
		for (let count = drawn.length > 0 ? 3 : 0; count > 0; count--) {
			root.append(realize(draw, dom.document as unknown as Document));
		}
		dom.document.body.append(root);
		await dom.attach();
		await nextFrame(dom);
		read(dom);
		const gone = draw.int(sheets.length);
		dom.document.head.children[gone].remove();
		if (draw.chance(50)) {
			await nextFrame(dom);
		}
		const fresh = new TermDOM({transport: new MockProcess().transport});
		fresh.document.head.innerHTML = dom.document.head.innerHTML;
		fresh.document.body.innerHTML = dom.document.body.innerHTML;
		await fresh.attach();
		if (read(dom) !== read(fresh)) {
			failures.push(`dropped ${gone}: ${sheets.join(" || ")}`);
		}
		await fresh.dispose();
		await dom.dispose();
	}
	expect(failures.slice(0, 3)).toEqual([]);
});
