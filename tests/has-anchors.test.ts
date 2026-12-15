/**
 * A change restyles the elements a :has() could be tested on only where
 * one answers otherwise than before: a rule that styles the subject's
 * ::after through :has() is tested like any other, and a :has() inside
 * :not() or :is() is tested only on what the compound around it names,
 * as is a compound with more than one :has().
 * Each screen must be what a document built fresh from the markup gives.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const RED = "rgb(255, 0, 0)";

async function mount(
	css: string,
	html: string,
): Promise<{dom: TermDOM; terminal: MockProcess; document: Document}> {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const document = dom.document as unknown as Document;
	document.head.innerHTML = `<style>${css}</style>`;
	document.body.innerHTML = html;
	dom.attach();
	await nextFrame(dom);
	return {dom, terminal, document};
}

async function expectAsFresh(
	terminal: MockProcess,
	document: Document,
): Promise<void> {
	const fresh = await mount("", "");
	fresh.document.head.innerHTML = document.head.innerHTML;
	fresh.document.body.innerHTML = document.body.innerHTML;
	await nextFrame(fresh.dom);
	expect(terminal.getScreenContents()).toBe(fresh.terminal.getScreenContents());
	fresh.dom.dispose();
}

// The elements whose style key changed across `change`.
async function restyled(
	dom: TermDOM,
	document: Document,
	change: () => void,
): Promise<string[]> {
	const elements = [...document.querySelectorAll("*")];
	const keys = elements.map((element) => getStyleKey(element));
	change();
	await nextFrame(dom);
	return elements
		.filter((element, index) => getStyleKey(element) !== keys[index])
		.map((element) => element.id || element.localName);
}

const LINKS = Array.from({length: 20}, (_, i) => `<a>${i}</a> `).join("");

test("a :has() rule that gives its subject an ::after follows the answer", async () => {
	const {dom, terminal, document} = await mount(
		"a:has(+ .d)::after { content: \"!\" }",
		"<p><a id=a>x</a><span id=s>y</span></p>",
	);
	const s = document.getElementById("s")!;
	s.className = "d";
	await nextFrame(dom);
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe("x!y");
	await expectAsFresh(terminal, document);
	s.className = "";
	await nextFrame(dom);
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe("xy");
	await expectAsFresh(terminal, document);
	dom.dispose();
});

test("a change no :has() answers differently restyles only itself, though a :has() rule gives an ::after", async () => {
	const {dom, document} = await mount(
		"a:has(+ .d)::after { content: \"!\" } .x { color: red }",
		`<main><section>${LINKS}<p>${LINKS}<b id=t>t</b></p></section></main>`,
	);
	const t = document.getElementById("t")!;
	// The first change asks each anchor for the first time.
	t.setAttribute("title", "t");
	await nextFrame(dom);
	expect(await restyled(dom, document, () => t.classList.add("x"))).toEqual([
		"t",
	]);
	expect(dom.window.getComputedStyle(t).color).toBe(RED);
	expect(await restyled(dom, document, () => t.classList.remove("x")))
		.toEqual(["t"]);
	dom.dispose();
});

test("a :has() inside :not() follows the answer on the element the compound names", async () => {
	const {dom, terminal, document} = await mount(
		".k:not(:has(+ .x)) { color: red }",
		"<div class=k id=k>k</div><div id=n>n</div>",
	);
	const {window} = dom;
	const k = document.getElementById("k")!;
	const n = document.getElementById("n")!;
	expect(window.getComputedStyle(k).color).toBe(RED);
	n.className = "x";
	await nextFrame(dom);
	expect(window.getComputedStyle(k).color).not.toBe(RED);
	await expectAsFresh(terminal, document);
	n.className = "";
	await nextFrame(dom);
	expect(window.getComputedStyle(k).color).toBe(RED);
	await expectAsFresh(terminal, document);
	dom.dispose();
});

test("a :has() inside :is() follows the answer on the element the compound names", async () => {
	const {dom, document} = await mount(
		".k:is(:has(> .x)) { color: red }",
		"<div class=k id=k><span id=n>n</span></div>",
	);
	const {window} = dom;
	const k = document.getElementById("k")!;
	document.getElementById("n")!.className = "x";
	await nextFrame(dom);
	expect(window.getComputedStyle(k).color).toBe(RED);
	document.getElementById("n")!.className = "";
	await nextFrame(dom);
	expect(window.getComputedStyle(k).color).not.toBe(RED);
	dom.dispose();
});

test("a change under no element a :has() inside :not() could be tested on restyles only itself", async () => {
	const {dom, document} = await mount(
		".k:not(:has(+ .x)) { color: red } .y { color: red }",
		`<main><section><p>${LINKS}<b id=t>t</b></p></section></main>`,
	);
	expect(
		await restyled(dom, document, () =>
			document.getElementById("t")!.classList.add("y")),
	).toEqual(["t"]);
	dom.dispose();
});

test("a compound with a :has() and a :not(:has()) follows both answers", async () => {
	const {dom, terminal, document} = await mount(
		"a:has(> p):not(:has(.q)) { color: red }",
		"<a id=a href=#><span id=s>s</span></a>",
	);
	const {window} = dom;
	const a = document.getElementById("a")!;
	const s = document.getElementById("s")!;
	expect(window.getComputedStyle(a).color).not.toBe(RED);
	const p = document.createElement("p");
	p.textContent = "p";
	a.append(p);
	await nextFrame(dom);
	expect(window.getComputedStyle(a).color).toBe(RED);
	await expectAsFresh(terminal, document);
	s.className = "q";
	await nextFrame(dom);
	expect(window.getComputedStyle(a).color).not.toBe(RED);
	await expectAsFresh(terminal, document);
	s.className = "";
	await nextFrame(dom);
	expect(window.getComputedStyle(a).color).toBe(RED);
	await expectAsFresh(terminal, document);
	dom.dispose();
});

// GitHub's repository pages have both kinds of rule.
test("a change no :has() answers differently restyles only itself beside a :has() any element could be tested on", async () => {
	const {dom, document} = await mount(
		".zz :has(.yy) { cursor: not-allowed } a:has(> p):not(:has(.q)) { color: red }",
		`<main><section><p>${LINKS}<b id=t>t</b></p></section></main>`,
	);
	const t = document.getElementById("t")!;
	// The first change asks the anchors above it for the first time.
	await restyled(dom, document, () => t.classList.add("first"));
	expect(
		await restyled(dom, document, () => t.classList.add("unused")),
	).toEqual(
		["t"],
	);
	dom.dispose();
});

test("a :has() compound follows the answer once an element takes the class it requires", async () => {
	const {dom, terminal, document} = await mount(
		".k:has(.x) { color: red }",
		"<div id=d><span id=s>s</span></div>",
	);
	const {window} = dom;
	const d = document.getElementById("d")!;
	const s = document.getElementById("s")!;
	s.className = "x";
	await nextFrame(dom);
	expect(window.getComputedStyle(d).color).not.toBe(RED);
	d.className = "k";
	await nextFrame(dom);
	expect(window.getComputedStyle(d).color).toBe(RED);
	await expectAsFresh(terminal, document);
	s.className = "";
	await nextFrame(dom);
	expect(window.getComputedStyle(d).color).not.toBe(RED);
	await expectAsFresh(terminal, document);
	dom.dispose();
});

test("a :has() whose rule names an ancestor follows the answer under that ancestor only", async () => {
	const {dom, terminal, document} = await mount(
		".wrap :has(.x) { color: red }",
		"<main id=m><div id=d><span id=s>s</span></div></main>",
	);
	const {window} = dom;
	const m = document.getElementById("m")!;
	const d = document.getElementById("d")!;
	const s = document.getElementById("s")!;
	s.className = "x";
	await nextFrame(dom);
	expect(window.getComputedStyle(d).color).not.toBe(RED);
	m.className = "wrap";
	await nextFrame(dom);
	expect(window.getComputedStyle(d).color).toBe(RED);
	await expectAsFresh(terminal, document);
	s.className = "";
	await nextFrame(dom);
	expect(window.getComputedStyle(d).color).not.toBe(RED);
	await expectAsFresh(terminal, document);
	s.className = "x";
	await nextFrame(dom);
	expect(window.getComputedStyle(d).color).toBe(RED);
	m.className = "";
	await nextFrame(dom);
	expect(window.getComputedStyle(d).color).not.toBe(RED);
	await expectAsFresh(terminal, document);
	dom.dispose();
});

test("a slot's :has() follows the answer on what the slot takes", async () => {
	const {dom, document} = await mount(
		"",
		"<div id=host><span id=s>s</span></div>",
	);
	const {window} = dom;
	const host = document.getElementById("host")!;
	const shadow = host.attachShadow({mode: "open"});
	shadow.innerHTML =
		"<style>slot:has(+ .on)::slotted(span) { color: red }</style>" +
		"<slot></slot><b id=flag>f</b>";
	await nextFrame(dom);
	const s = document.getElementById("s")!;
	const flag = shadow.getElementById("flag")!;
	flag.setAttribute("title", "f");
	await nextFrame(dom);
	expect(window.getComputedStyle(s).color).not.toBe(RED);
	flag.className = "on";
	await nextFrame(dom);
	expect(window.getComputedStyle(s).color).toBe(RED);
	flag.className = "";
	await nextFrame(dom);
	expect(window.getComputedStyle(s).color).not.toBe(RED);
	dom.dispose();
});

test("the first change under elements a :has() could be tested on restyles only itself when none answers otherwise", async () => {
	const {dom, document} = await mount(
		"section:has([class*=\"late\"]) { color: red } .x { font-weight: bold }",
		`<main><section id=s>${LINKS}<p>${LINKS}<b id=t>t</b></p></section></main>`,
	);
	const t = document.getElementById("t")!;
	expect(await restyled(dom, document, () => t.classList.add("x"))).toEqual([
		"t",
	]);
	expect(
		await restyled(dom, document, () => t.setAttribute("data-k", "1")),
	).toEqual(
		["t"],
	);
	dom.dispose();
});

test("the first change follows a :has() it answers otherwise, alone or with others", async () => {
	for (const others of [false, true]) {
		const {dom, terminal, document} = await mount(
			"section:has([class*=\"late\"]) { color: red } " +
				".wrap p:has([data-k]) { color: red }",
			"<main id=m><section id=s><p id=p><b id=t>t</b></p></section></main>",
		);
		const {window} = dom;
		const s = document.getElementById("s")!;
		const p = document.getElementById("p")!;
		const t = document.getElementById("t")!;
		t.className = "x-late";
		if (others) {
			t.setAttribute("data-k", "1");
			document.getElementById("m")!.className = "wrap";
		}
		await nextFrame(dom);
		expect(window.getComputedStyle(s).color).toBe(RED);
		await expectAsFresh(terminal, document);
		t.className = "";
		if (others) {
			t.removeAttribute("data-k");
		}
		await nextFrame(dom);
		expect(window.getComputedStyle(s).color).not.toBe(RED);
		expect(window.getComputedStyle(p).color).not.toBe(RED);
		await expectAsFresh(terminal, document);
		dom.dispose();
	}
});
