/**
 * A child that comes or goes restyles the siblings after it that a rule
 * tests by where they stand, and, under a sibling combinator, only when
 * it could be the compound before the combinator, or comes right before
 * the child. Seeded streams of inserts, removals and moves must leave
 * each page styled as one built with the children it has.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const RULES = [
	".a + .b { color: rgb(1, 0, 0) }",
	".a ~ i { color: rgb(2, 0, 0) }",
	"u + * { font-weight: bold }",
	".list > :not([hidden]) ~ :not([hidden]) { margin-left: 1px }",
	"s:empty ~ * { text-decoration: underline }",
	"span:first-child { color: rgb(3, 0, 0) }",
	"b:nth-child(2n) { color: rgb(4, 0, 0) }",
	".c:last-child { font-style: italic }",
	"i:first-of-type { color: rgb(5, 0, 0) }",
	".a ~ .group em { color: rgb(8, 0, 0) }",
	// Reddit's: Tailwind's sibling utilities set inherited custom
	// properties, and prose resets read the last child under a class.
	".sy > :not([hidden]) ~ :not([hidden]) { --c: 90; margin-left: 2px }",
	"em { color: rgb(var(--c, 0), 1, 1) }",
	".md :last-child { font-style: italic }",
	".md :only-child { font-weight: 300 }",
	".t > * + * { text-decoration: line-through }",
	"span:last-child > em { color: rgb(0, 2, 0) }",
	"b:last-of-type { font-weight: 600 }",
];
// Rules whose arguments read siblings, which test any child where it
// stands, and so restyle every child after a change.
const ARGUMENT_RULES = [
	":is(.a + .c) { color: rgb(6, 0, 0) }",
	":not(.a ~ *) > em { color: rgb(7, 0, 0) }",
	"b:has(+ .c) { color: rgb(9, 0, 0) }",
];
// Mostly children that could be no compound before a combinator.
const TAGS = ["b", "i", "u", "s", "span", "span", "b", "i"];
const CLASSES = ["", "a", "b", "c", "group", "a c", "", "", "", "c", "group"];

function *random(seed: number): Generator<number> {
	let state = seed;
	for (;;) {
		state = (state * 1103515245 + 12345) & 0x7fffffff;
		yield state;
	}
}

function child(document: Document, pick: () => number): Element {
	const element = document.createElement(TAGS[pick() % TAGS.length]);
	const name = CLASSES[pick() % CLASSES.length];
	if (name) {
		element.className = name;
	}
	if (pick() % 4 === 0) {
		element.setAttribute("hidden", "");
	}
	if (element.localName !== "s" || pick() % 2) {
		element.innerHTML = "x<em>e</em>";
	}
	return element;
}

function read(dom: TermDOM): string {
	return [...dom.document.body.querySelectorAll("*")].map((element) => {
		const style = dom.window.getComputedStyle(element);
		return `${element.localName}.${element.className} ${style.color} ${style.fontWeight} ` +
			`${style.marginLeft} ${style.textDecorationLine} ${style.fontStyle}`;
	}).join("\n");
}

for (const seed of [1, 2, 3, 4, 5, 6]) {
	test(`children that come, go and move restyle their siblings as a page built with them, seed ${seed}`, async () => {
		const generator = random(seed);
		const pick = (): number => generator.next().value!;
		const dom = new TermDOM({transport: new MockProcess().transport});
		const rules = seed > 3 ? [...RULES, ...ARGUMENT_RULES] : RULES;
		dom.document.head.innerHTML = `<style>${rules.join("\n")}</style>`;
		dom.document.body.innerHTML =
			"<div class=\"list t\"></div><div class=sy></div><section class=md><div></div></section>";
		const lists = [...dom.document.body.querySelectorAll("div")];
		for (const list of lists) {
			for (let count = 0; count < 8; count++) {
				list.append(child(dom.document, pick));
			}
		}
		await dom.attach();
		await nextFrame(dom);
		read(dom);
		for (let round = 0; round < 25; round++) {
			for (let change = 0; change < 1 + (pick() % 3); change++) {
				const list = lists[pick() % lists.length];
				const children = [...list.children];
				const at = children[pick() % Math.max(1, children.length)] ?? null;
				const kind = pick() % 4;
				if (kind === 0 && at !== null) {
					at.remove();
				} else if (kind === 1 && at !== null) {
					const other = lists[pick() % lists.length];
					const spot =
						other.children[pick() % Math.max(1, other.children.length)] ?? null;
					other.insertBefore(at, spot);
				} else {
					list.insertBefore(child(dom.document, pick), kind === 2 ? at : null);
				}
			}
			if (round % 2) {
				await nextFrame(dom);
			}
			const whole = new TermDOM({transport: new MockProcess().transport});
			whole.document.head.innerHTML = dom.document.head.innerHTML;
			whole.document.body.innerHTML = dom.document.body.innerHTML;
			await whole.attach();
			expect({seed, round, styles: read(dom)}).toEqual({
				seed,
				round,
				styles: read(whole),
			});
			await whole.dispose();
		}
		await dom.dispose();
	});
}

test("each way a child that comes or goes changes a later sibling restyles it", async () => {
	const RED = "rgb(255, 0, 0)";
	const cases: Array<[string, string, string, (list: Element) => void]> = [
		// The anchor goes, two children before the one it styled.
		[
			".a ~ * { color: red }",
			"<b>0</b><b class=a>a</b><b>1</b><b>2</b><u id=t>t</u>",
			"",
			(list) => list.querySelector(".a")!.remove(),
		],
		// A child that is no anchor comes between the anchor and the child.
		[
			".a + u { color: red }",
			"<b class=a>a</b><u id=t>t</u>",
			"",
			(list) =>
				list.querySelector("#t")!.before(list.ownerDocument.createElement("i")),
		],
		// The child between them goes.
		[
			".a + u { color: red }",
			"<b class=a>a</b><i>i</i><u id=t>t</u>",
			RED,
			(list) => list.querySelector("i")!.remove(),
		],
		// Counted from the start, every child after the change moves.
		[
			"u:nth-child(3) { color: red }",
			"<b>0</b><b>1</b><i>2</i><u id=t>t</u>",
			RED,
			(list) => list.firstElementChild!.remove(),
		],
	];
	for (const [css, body, expected, change] of cases) {
		const dom = new TermDOM({transport: new MockProcess().transport});
		dom.document.head.innerHTML = `<style>${css}</style>`;
		dom.document.body.innerHTML = `<div>${body}</div>`;
		await dom.attach();
		await nextFrame(dom);
		const target = dom.document.getElementById("t")!;
		const before = dom.window.getComputedStyle(target).color;
		change(dom.document.body.firstElementChild!);
		await nextFrame(dom);
		const after = dom.window.getComputedStyle(target).color;
		expect({css, changed: before !== after, red: after === RED})
			.toEqual({css, changed: true, red: expected === RED});
		await dom.dispose();
	}
});

/** What each <i> is colored, as x or . for whether a rule reached it. */
async function reached(
	rule: string,
	html: string,
	change: (list: Element) => void,
): Promise<string[]> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 8}).transport,
	});
	dom.document.body.innerHTML = `<style>${rule}</style><main>${html}</main>`;
	const list = dom.document.querySelector("main")!;
	const read = () =>
		[...dom.document.querySelectorAll("i")]
			.map((element) =>
				dom.window.getComputedStyle(element).color === "rgb(1, 0, 0)"
					? "x"
					: ".",
			)
			.join("");
	await nextFrame(dom);
	const states = [read()];
	change(list);
	states.push(read());
	list.lastElementChild!.remove();
	states.push(read());
	await dom.dispose();
	return states;
}

function append(list: Element): void {
	const added = list.ownerDocument.createElement("div");
	added.className = "k";
	list.append(added);
}

const CARDS = "<div class=k><i>a</i></div>".repeat(3);

test("what is under a child restyles where a rule answers otherwise of the child", async () => {
	const color = "{ color: rgb(1, 0, 0) }";
	for (const [selector, states] of [
		[".k:last-child i", ["..x", "...", "..x"]],
		[":nth-last-child(1 of .k) i", ["..x", "...", "..x"]],
		["div:nth-last-child(2n) i", [".x.", "x.x", ".x."]],
		["div:nth-last-child(n+3) ~ div i", [".xx", ".xx", ".xx"]],
		["div:nth-last-child(3) + div i", [".x.", "..x", ".x."]],
	] as Array<[string, string[]]>) {
		expect([
			selector,
			await reached(`${selector} ${color}`, CARDS, append),
		]).toEqual(
			[selector, states],
		);
	}
});

test("an @scope root tested by where it stands restyles what it scopes", async () => {
	expect(
		await reached(
			"@scope (.k:nth-last-child(2n)) { i { color: rgb(1, 0, 0) } }",
			CARDS,
			append,
		),
	).toEqual([".x.", "x.x", ".x."]);
});

test("an @scope root tested by what it holds restyles what it scopes", async () => {
	expect(
		await reached(
			"@scope (main:has(> .k + .k + .k + .k)) { i { color: rgb(1, 0, 0) } }",
			CARDS,
			append,
		),
	).toEqual(["...", "xxx", "..."]);
});

test("a :has() anchor answers otherwise for what is added in it", async () => {
	const add = (html: string) =>
		(list: Element) => list.insertAdjacentHTML("beforeend", html);
	const color = "{ color: rgb(1, 0, 0) }";
	for (const [selector, html, states] of [
		["main:has(.on) i", "<p><b class=on></b></p>", ["...", "xxx", "..."]],
		["main:has(> .on b) i", "<p class=on><b></b></p>", ["...", "xxx", "..."]],
		["main:has(> .on) i", "<p><b class=on></b></p>", ["...", "...", "..."]],
		[".k:has(+ .on) i", "<p class=on></p>", ["...", "..x", "..."]],
		[".k:has(+ .k + .on) i", "<p class=on></p>", ["...", ".x.", "..."]],
		[".k:has(+ .on b) i", "<p class=on><b></b></p>", ["...", "..x", "..."]],
		[".k:has(~ .on) i", "<p class=on></p>", ["...", "xxx", "..."]],
	] as Array<[string, string, string[]]>) {
		expect([
			selector,
			await reached(`${selector} ${color}`, CARDS, add(html)),
		]).toEqual(
			[selector, states],
		);
	}
});

test("two conditions that come true one after the other restyle what is under both", async () => {
	for (const [rule, inner] of [
		[".q:first-child > .c:first-child i", "<u></u>"],
		["section:first-child .c:first-child i", "<u></u>"],
		[".q:first-child > .c:not(:has(u)) i", ""],
		[".q:first-child > .c + .c i", "<u></u><p class=c></p>"],
		[":is(.q:first-child, .r) > .c:first-child i", "<u></u>"],
	]) {
		const dom = new TermDOM({transport: new MockProcess().transport});
		const {document, window} = dom;
		document.body.innerHTML =
			`<style>${rule} { color: rgb(1, 0, 0) }</style>` +
			`<main><s></s><section class=q>${inner}<div class=c><i>i</i><u></u></div></section></main>`;
		await dom.attach();
		await nextFrame(dom);
		const color = (): string =>
			window.getComputedStyle(document.querySelector("i")!).color;
		for (const away of document.querySelectorAll("u")) {
			away.remove();
			await nextFrame(dom);
		}
		expect([rule, color()]).toEqual([rule, "rgb(255, 255, 255)"]);
		document.querySelector("s")!.remove();
		await nextFrame(dom);
		expect([rule, color()]).toEqual([rule, "rgb(1, 0, 0)"]);
		dom.dispose();
	}
});

test("a shadow root's own children restyle by where they stand", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document, window} = dom;
	document.body.innerHTML = "<x-a class=on></x-a>";
	const root = document.querySelector("x-a")!.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>div:last-child i { color: rgb(1, 0, 0) }" +
		":host(.on) > :nth-child(2) { margin-left: 3px }</style>" +
		"<u></u><div><i>i</i></div><u></u>";
	await dom.attach();
	await nextFrame(dom);
	const read = (): string[] => [
		window.getComputedStyle(root.querySelector("i")!).color,
		window.getComputedStyle(root.querySelector("div")!).marginLeft,
	];
	expect(read()).toEqual(["rgb(255, 255, 255)", "0px"]);
	root.lastElementChild!.remove();
	await nextFrame(dom);
	expect(read()).toEqual(["rgb(1, 0, 0)", "0px"]);
	root.querySelector("u")!.remove();
	await nextFrame(dom);
	expect(read()).toEqual(["rgb(1, 0, 0)", "3px"]);
	dom.dispose();
});
