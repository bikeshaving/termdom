/**
 * A change that reaches below an element only through what the element
 * passes down, an inherited value or a display, restyles the elements
 * whose style comes to something else and keeps the rest as they were.
 * Each case checks both: the values a fresh document would compute, and
 * the style keys of the elements nothing changed for.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.js";

const RED = "rgb(255, 0, 0)";
const BLUE = "rgb(0, 0, 255)";

async function freshScreen(document: Document): Promise<string> {
	const terminal = new MockProcess({cols: 60, rows: 16});
	const termdom = new TermDOM({transport: terminal.transport});
	termdom.document.head.innerHTML = document.head.innerHTML;
	termdom.document.body.innerHTML = document.body.innerHTML;
	await nextFrame(termdom);
	const screen = terminal.getScreenContents();
	termdom.dispose();
	return screen;
}

async function mount(
	css: string,
	html: string,
): Promise<{termdom: TermDOM; terminal: MockProcess; document: Document}> {
	const terminal = new MockProcess({cols: 60, rows: 16});
	const termdom = new TermDOM({transport: terminal.transport});
	const document = termdom.document as unknown as Document;
	document.head.innerHTML = `<style>${css}</style>`;
	document.body.innerHTML = html;
	await nextFrame(termdom);
	return {termdom, terminal, document};
}

// The ids of the elements whose style key changed across `change`.
async function restyled(
	termdom: TermDOM,
	elements: Element[],
	change: () => void,
): Promise<string[]> {
	const keys = elements.map((element) => getStyleKey(element));
	change();
	await nextFrame(termdom);
	return elements
		.filter((element, index) => getStyleKey(element) !== keys[index])
		.map((element) => element.id);
}

function byIds(document: Document, ids: string): Element[] {
	return ids.split(" ").map((id) => document.getElementById(id)!);
}

test("an inline custom property restyles what is under the element and nothing beside it", async () => {
	const {termdom, terminal, document} = await mount(
		".reads { padding-left: var(--v, 0ch) } .sets { --v: 1ch }",
		"<div id=top><p id=a><span id=a1 class=reads>a</span></p>" +
			"<p id=b class=sets><span id=b1 class=reads>b</span><i id=b2>i</i></p></div>" +
			"<div id=other><span id=o1>o</span></div>",
	);
	const {window} = termdom;
	const top = document.getElementById("top")!;
	const all = byIds(document, "top a a1 b b1 b2 other o1");
	const changed = await restyled(termdom, all, () => {
		top.style.setProperty("--v", "3ch");
	});
	expect(changed).toEqual(["top", "a", "a1", "b", "b1", "b2"]);
	const a1 = document.getElementById("a1")!;
	const b1 = document.getElementById("b1")!;
	expect(window.getComputedStyle(a1).paddingLeft).toBe("3px");
	expect(window.getComputedStyle(b1).paddingLeft).toBe("1px");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	// Written again as it was, it restyles the element alone.
	expect(
		await restyled(termdom, all, () => {
			top.setAttribute("style", "--v: 3ch; margin-left: 1ch");
		}),
	).toEqual(["top"]);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	top.removeAttribute("style");
	await nextFrame(termdom);
	expect(window.getComputedStyle(a1).paddingLeft).toBe("0px");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("an inline display blockifies the children, through one whose display is contents", async () => {
	const {termdom, terminal, document} = await mount(
		".through { display: contents }",
		"<div id=box><span id=direct>d</span>" +
			"<div id=through class=through><span id=under>u<b id=deep>b</b></span></div></div>",
	);
	const {window} = termdom;
	const box = document.getElementById("box")!;
	const direct = document.getElementById("direct")!;
	const under = document.getElementById("under")!;
	const deep = document.getElementById("deep")!;
	expect(window.getComputedStyle(under).display).toBe("inline");
	const deepKey = getStyleKey(deep);
	box.style.display = "flex";
	await nextFrame(termdom);
	expect(window.getComputedStyle(direct).display).toBe("block");
	expect(window.getComputedStyle(under).display).toBe("block");
	expect(window.getComputedStyle(deep).display).toBe("inline");
	expect(getStyleKey(deep)).toBe(deepKey);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	box.style.display = "";
	await nextFrame(termdom);
	expect(window.getComputedStyle(direct).display).toBe("inline");
	expect(window.getComputedStyle(under).display).toBe("inline");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	box.style.display = "none";
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	box.style.display = "contents";
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a sibling rule that sets only a custom property restyles the sibling and what reads it", async () => {
	const {termdom, terminal, document} = await mount(
		".row + .row { --v: 2ch } .reads { padding-left: var(--v, 0ch) }",
		"<div id=list>" +
			"<p class=row id=r1><span class=reads id=s1>1</span><i id=i1>i</i></p>" +
			"<p class=row id=r2><span class=reads id=s2>2</span><i id=i2>i</i></p>" +
			"<p class=row id=r3><span class=reads id=s3>3</span><i id=i3>i</i></p>" +
			"</div>",
	);
	const {window} = termdom;
	const all = byIds(document, "r1 s1 i1 r2 s2 i2 r3 s3 i3");
	const s1 = document.getElementById("s1")!;
	expect(window.getComputedStyle(s1).paddingLeft).toBe("0px");
	const first = document.createElement("p");
	first.className = "row";
	// Only the row that was first matches otherwise. The rows after it are
	// asked again and keep their styles, and so does what is under them.
	const changed = await restyled(termdom, all, () => {
		document.getElementById("list")!.prepend(first);
	});
	expect(changed).toEqual(["r1", "s1", "i1"]);
	expect(window.getComputedStyle(s1).paddingLeft).toBe("2px");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	expect(await restyled(termdom, all, () => first.remove()))
		.toEqual(["r1", "s1", "i1"]);
	expect(window.getComputedStyle(s1).paddingLeft).toBe("0px");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a sibling rule through a pseudo-element or above its subject still restyles below", async () => {
	const {termdom, terminal, document} = await mount(
		".row + .row::before { content: '>'; color: rgb(255, 0, 0) }" +
			" .row + .row b { color: rgb(0, 0, 255) }",
		"<div id=list><p class=row id=r1>one <b id=b1>b</b></p></div>",
	);
	const {window} = termdom;
	const b1 = document.getElementById("b1")!;
	expect(window.getComputedStyle(b1).color).not.toBe(BLUE);
	const first = document.createElement("p");
	first.className = "row";
	first.textContent = "zero";
	document.getElementById("list")!.prepend(first);
	await nextFrame(termdom);
	expect(window.getComputedStyle(b1).color).toBe(BLUE);
	expect(terminal.getPlainText()).toContain(">one");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	first.remove();
	await nextFrame(termdom);
	expect(window.getComputedStyle(b1).color).not.toBe(BLUE);
	expect(terminal.getPlainText()).not.toContain(">one");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a rule added for an inherited value restyles what inherits it and no more", async () => {
	const {termdom, document} = await mount(
		".own { color: rgb(0, 0, 255) }",
		"<div id=a class=tint><p id=a1>a<i id=a2>i</i></p>" +
			"<p id=a3 class=own>own<i id=a4>i</i></p></div>" +
			"<div id=b><p id=b1>b</p></div>",
	);
	const {window} = termdom;
	const all = byIds(document, "a a1 a2 a3 a4 b b1");
	const sheet = document.querySelector("style")!.sheet!;
	const changed = await restyled(termdom, all, () => {
		sheet.insertRule(".tint { color: rgb(255, 0, 0) }", 1);
	});
	expect(changed).toEqual(["a", "a1", "a2", "a3", "a4"]);
	expect(window.getComputedStyle(document.getElementById("a2")!).color)
		.toBe(RED);
	expect(window.getComputedStyle(document.getElementById("a4")!).color)
		.toBe(BLUE);
	// The same value from another rule passes down what was passed.
	expect(
		await restyled(termdom, all, () => {
			sheet.insertRule("div.tint { color: rgb(255, 0, 0) }", 2);
		}),
	).toEqual(["a"]);
	termdom.dispose();
});

test("a hovered element passes its color down to what does not set its own", async () => {
	const terminal = new MockProcess({cols: 60, rows: 16});
	const termdom = new TermDOM({transport: terminal.transport});
	const document = termdom.document as unknown as Document;
	document.head.innerHTML =
		"<style>#card:hover { color: rgb(255, 0, 0) } .own { color: rgb(0, 0, 255) }</style>";
	document.body.innerHTML =
		"<div id=card>card <span id=in>in</span>" +
		"<p id=own class=own>own <b id=under>b</b></p></div>";
	await nextFrame(termdom);
	const {window} = termdom;
	const all = byIds(document, "card in own under");
	const keys = all.map((element) => getStyleKey(element));
	(terminal.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
		"data",
		Buffer.from("\x1b[<35;2;1M"),
	);
	await inputDispatched();
	await nextFrame(termdom);
	const changed = all
		.filter((element, index) => getStyleKey(element) !== keys[index])
		.map((element) => element.id);
	expect(window.getComputedStyle(document.getElementById("in")!).color)
		.toBe(RED);
	expect(window.getComputedStyle(document.getElementById("under")!).color)
		.toBe(BLUE);
	expect(changed).toEqual(["card", "in", "own", "under"]);
	termdom.dispose();
});

test("a display on the parent of a slot blockifies what the slot was given", async () => {
	const terminal = new MockProcess({cols: 60, rows: 16});
	const termdom = new TermDOM({transport: terminal.transport});
	const document = termdom.document as unknown as Document;
	const {window} = termdom;
	document.body.innerHTML =
		"<x-box id=host><span id=given>given <b id=deep>deep</b></span></x-box>";
	const root = document.getElementById("host")!.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>.flex { display: flex }</style><div id=wrap><slot></slot></div>";
	await nextFrame(termdom);
	const given = document.getElementById("given")!;
	const deep = document.getElementById("deep")!;
	expect(window.getComputedStyle(given).display).toBe("inline");
	const deepKey = getStyleKey(deep);
	const wrap = root.getElementById("wrap")!;
	wrap.className = "flex";
	await nextFrame(termdom);
	expect(window.getComputedStyle(given).display).toBe("block");
	expect(getStyleKey(deep)).toBe(deepKey);
	wrap.className = "";
	await nextFrame(termdom);
	expect(window.getComputedStyle(given).display).toBe("inline");
	root.querySelector("style")!.sheet!.insertRule("#wrap { display: flex }", 1);
	await nextFrame(termdom);
	expect(window.getComputedStyle(given).display).toBe("block");
	termdom.dispose();
});

test("a host given its shadow tree restyles what its slots take and keeps what is under them", async () => {
	const terminal = new MockProcess({cols: 60, rows: 16});
	const termdom = new TermDOM({transport: terminal.transport});
	const document = termdom.document as unknown as Document;
	const {window} = termdom;
	document.body.innerHTML =
		"<x-card id=host><p id=given class=pick>given <b id=deep>deep <i id=deeper>i</i></b></p>" +
		"<p id=plain>plain <b id=under>b</b></p></x-card>";
	await nextFrame(termdom);
	const all = byIds(document, "host given deep deeper plain under");
	const host = document.getElementById("host")!;
	const changed = await restyled(termdom, all, () => {
		const root = host.attachShadow({mode: "open"});
		root.innerHTML =
			"<style>:host { display: block } ::slotted(.pick) { color: rgb(255, 0, 0) }" +
			" ::slotted(p) { margin-left: 1ch }</style><slot></slot>";
	});
	expect(window.getComputedStyle(document.getElementById("given")!).color)
		.toBe(RED);
	expect(window.getComputedStyle(document.getElementById("deeper")!).color)
		.toBe(RED);
	expect(window.getComputedStyle(document.getElementById("under")!).color)
		.not.toBe(RED);
	expect(window.getComputedStyle(document.getElementById("plain")!).marginLeft)
		.toBe("1px");
	// What is under the paragraph given no color inherits what it did.
	expect(changed).toEqual(["host", "given", "deep", "deeper", "plain"]);
	// A rule added to the tree reaches what the slot was given again.
	const sheet = host.shadowRoot!.querySelector("style")!.sheet!;
	sheet.insertRule("::slotted(#plain) { color: rgb(0, 0, 255) }", 3);
	await nextFrame(termdom);
	expect(window.getComputedStyle(document.getElementById("under")!).color)
		.toBe(BLUE);
	termdom.dispose();
});

test("a rule through a part restyles the part when a sibling of its host comes or goes", async () => {
	const terminal = new MockProcess({cols: 60, rows: 16});
	const termdom = new TermDOM({transport: terminal.transport});
	const document = termdom.document as unknown as Document;
	const {window} = termdom;
	document.head.innerHTML =
		"<style>p + x-card::part(title) { color: rgb(255, 0, 0) }</style>";
	document.body.innerHTML = "<div id=list><x-card id=host></x-card></div>";
	const root = document.getElementById("host")!.attachShadow({mode: "open"});
	root.innerHTML = "<b id=title part=title>title</b>";
	await nextFrame(termdom);
	const title = root.getElementById("title")!;
	expect(window.getComputedStyle(title).color).not.toBe(RED);
	const before = document.createElement("p");
	document.getElementById("list")!.prepend(before);
	await nextFrame(termdom);
	expect(window.getComputedStyle(title).color).toBe(RED);
	before.remove();
	await nextFrame(termdom);
	expect(window.getComputedStyle(title).color).not.toBe(RED);
	termdom.dispose();
});

test("a host kept through a sibling change still restyles the pseudo-elements its tree styles by its place", async () => {
	const terminal = new MockProcess({cols: 60, rows: 16});
	const termdom = new TermDOM({transport: terminal.transport});
	const document = termdom.document as unknown as Document;
	// The document's rules ask the host again and come to the style it had.
	document.head.innerHTML =
		"<style>x-card:nth-child(n) { padding: 0 }" +
		" x-card:nth-last-child(n) { margin: 0 }</style>";
	document.body.innerHTML = "<div id=list><x-card id=host>card</x-card></div>";
	const list = document.getElementById("list")!;
	const root = document.getElementById("host")!.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>:host(:first-child)::before { content: 'F' }" +
		" :host(:last-child)::after { content: 'L' }</style><slot></slot>";
	await nextFrame(termdom);
	expect(terminal.getPlainText()).toContain("FcardL");
	const before = document.createElement("p");
	list.prepend(before);
	await nextFrame(termdom);
	expect(terminal.getPlainText()).toContain("cardL");
	expect(terminal.getPlainText()).not.toContain("F");
	const after = document.createElement("p");
	list.append(after);
	await nextFrame(termdom);
	expect(terminal.getPlainText()).not.toContain("L");
	before.remove();
	after.remove();
	await nextFrame(termdom);
	expect(terminal.getPlainText()).toContain("FcardL");
	termdom.dispose();
});

test("a class that sets a display blockifies through a child whose display is contents, and back", async () => {
	const {termdom, terminal, document} = await mount(
		".flex { display: flex } .through { display: contents }",
		"<div id=box><div class=through id=through>" +
			"<span id=s1>a</span><span id=s2>b</span></div></div>",
	);
	const {window} = termdom;
	const box = document.getElementById("box")!;
	const s1 = document.getElementById("s1")!;
	expect(window.getComputedStyle(s1).display).toBe("inline");
	// The child between keeps its style, and the boxes under it follow the
	// display above it.
	box.className = "flex";
	await nextFrame(termdom);
	expect(window.getComputedStyle(s1).display).toBe("block");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	box.className = "";
	await nextFrame(termdom);
	expect(window.getComputedStyle(s1).display).toBe("inline");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a sibling rule that sets a display blockifies through a child whose display is contents, and back", async () => {
	const {termdom, terminal, document} = await mount(
		"p + .row { display: flex } .through { display: contents }",
		"<div id=list><div class=row id=row><div class=through id=through>" +
			"<span id=s1>a</span><span id=s2>b</span></div></div></div>",
	);
	const {window} = termdom;
	const s1 = document.getElementById("s1")!;
	expect(window.getComputedStyle(s1).display).toBe("inline");
	const before = document.createElement("p");
	document.getElementById("list")!.prepend(before);
	await nextFrame(termdom);
	expect(window.getComputedStyle(s1).display).toBe("block");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	before.remove();
	await nextFrame(termdom);
	expect(window.getComputedStyle(s1).display).toBe("inline");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});
