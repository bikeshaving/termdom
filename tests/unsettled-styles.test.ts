/**
 * A child a sibling rule may match otherwise keeps its style until that
 * style is next read, and is matched again then. Each case reads between
 * the change and the next frame, where a style left as it was would be
 * the one served.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getComputedValue, getStyleKey} from "../src/internal/cssom.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const RED = "rgb(255, 0, 0)";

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

function row(document: Document, html = ""): Element {
	const element = document.createElement("p");
	element.className = "row";
	element.innerHTML = html;
	return element;
}

const ROWS =
	"<div id=list>" +
	"<p class=row id=r1><span id=s1>1</span></p>" +
	"<p class=row id=r2><span id=s2>2</span></p>" +
	"<p class=row id=r3><span id=s3>3</span></p>" +
	"</div><div id=other>other</div>";

test("a style key read before the frame is the one the change comes to", async () => {
	const {termdom, document} = await mount(
		".row:nth-last-child(2) { color: rgb(255, 0, 0) }",
		ROWS,
	);
	const [r1, r2, r3] = ["r1", "r2", "r3"].map((id) =>
		document.getElementById(id)!);
	const keys = [r1, r2, r3].map((element) => getStyleKey(element));
	document.getElementById("list")!.append(row(document));
	// Delivers the change and reads none of the rows.
	void termdom.window.getComputedStyle(document.getElementById("other")!)
		.color;
	expect(getStyleKey(r3)).not.toBe(keys[2]);
	expect(getStyleKey(r2)).not.toBe(keys[1]);
	// Matched again as it was, the first row keeps its style.
	expect(getStyleKey(r1)).toBe(keys[0]);
	expect(termdom.window.getComputedStyle(r3).color).toBe(RED);
	expect(termdom.window.getComputedStyle(r2).color).not.toBe(RED);
	termdom.dispose();
});

test("a declaration held from before the change reads the style after it", async () => {
	const {termdom, document} = await mount(
		".row:nth-last-child(2) { color: rgb(255, 0, 0) }",
		ROWS,
	);
	const {window} = termdom;
	const held = ["r2", "r3", "s2", "s3"].map((id) =>
		window.getComputedStyle(document.getElementById(id)!));
	expect(held.map((style) => style.color === RED))
		.toEqual([true, false, true, false]);
	document.getElementById("list")!.append(row(document));
	// What is under a row is read first: it inherits from a row that is
	// yet to be matched again.
	expect(held[3].color).toBe(RED);
	expect(held[2].color).not.toBe(RED);
	expect(held[1].color).toBe(RED);
	expect(held[0].color).not.toBe(RED);
	termdom.dispose();
});

test("what is under a row is read after the row is matched again", async () => {
	const {termdom, document} = await mount(
		".row:nth-last-child(2) { color: rgb(255, 0, 0) }",
		ROWS,
	);
	const s2 = document.getElementById("s2")!;
	const s3 = document.getElementById("s3")!;
	const keys = [s2, s3].map((element) => getStyleKey(element));
	document.getElementById("list")!.append(row(document));
	void termdom.window.getComputedStyle(document.getElementById("other")!)
		.color;
	expect(getStyleKey(s3)).not.toBe(keys[1]);
	expect(getStyleKey(s2)).not.toBe(keys[0]);
	termdom.dispose();
});

test("a pseudo-element's style is read after its element is matched again", async () => {
	const {termdom, terminal, document} = await mount(
		".row::before { content: '-' }" +
			" .row:nth-last-child(2) { color: rgb(255, 0, 0) }",
		ROWS,
	);
	const {window} = termdom;
	const other = document.getElementById("other")!;
	const r2 = document.getElementById("r2")!;
	const r3 = document.getElementById("r3")!;
	const held = window.getComputedStyle(r3, "::before");
	expect(held.color).not.toBe(RED);
	expect(getComputedValue(r2, "color", "::before")).toBe(RED);
	document.getElementById("list")!.append(row(document, "4"));
	expect(held.color).toBe(RED);
	document.getElementById("list")!.append(row(document, "5"));
	void window.getComputedStyle(other);
	expect(getComputedValue(r3, "color", "::before")).not.toBe(RED);
	expect(getComputedValue(r2, "color", "::before")).not.toBe(RED);
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a value read again of the element last read is read after the change", async () => {
	const {termdom, document} = await mount(
		".row.on + .row { color: rgb(255, 0, 0) }",
		ROWS,
	);
	// Held and read before, it delivers the change and reads no other
	// element.
	const other = termdom.window.getComputedStyle(
		document.getElementById("other")!,
	);
	void other.color;
	const s3 = document.getElementById("s3")!;
	expect(getComputedValue(s3, "color")).not.toBe(RED);
	document.getElementById("r2")!.classList.add("on");
	void other.color;
	expect(getComputedValue(s3, "color")).toBe(RED);
	termdom.dispose();
});

test("list items left for later are laid out as the change left them", async () => {
	const {termdom, terminal, document} = await mount(
		"li { display: block }" +
			" li:nth-last-child(2) { margin-left: 4ch; color: rgb(255, 0, 0) }",
		"<ul id=list><li>one</li><li>two <b>b</b></li><li>three</li></ul>",
	);
	const list = document.getElementById("list")!;
	for (let index = 0; index < 3; index++) {
		const item = document.createElement("li");
		item.textContent = `new ${index}`;
		list.append(item);
		void termdom.window.getComputedStyle(item).color;
	}
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	list.lastElementChild!.remove();
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a row restyled for what it inherits is still matched again", async () => {
	const {termdom, terminal, document} = await mount(
		".row:nth-last-child(2) { font-style: italic }",
		ROWS,
	);
	const {window} = termdom;
	const list = document.getElementById("list") as HTMLElement;
	const other = document.getElementById("other")!;
	const r2 = document.getElementById("r2")!;
	const r3 = document.getElementById("r3")!;
	expect(window.getComputedStyle(r2).fontStyle).toBe("italic");
	list.append(row(document, "4"));
	void window.getComputedStyle(other).color;
	list.style.color = RED;
	void window.getComputedStyle(other).color;
	expect(window.getComputedStyle(r3).fontStyle).toBe("italic");
	expect(window.getComputedStyle(r3).color).toBe(RED);
	expect(window.getComputedStyle(r2).fontStyle).toBe("normal");
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a row left for later twice restyles what is under it if either change reaches there", async () => {
	const {termdom, terminal, document} = await mount(
		".row:nth-child(2) { color: rgb(255, 0, 0) }" +
			" .row:nth-last-child(4) { margin-left: 1ch }",
		"<div id=list><p class=row id=r1><span id=s1>1</span></p>" +
			"<p class=row id=r2>2</p></div><div id=other>other</div>",
	);
	const {window} = termdom;
	const list = document.getElementById("list")!;
	const other = document.getElementById("other")!;
	const s1 = document.getElementById("s1")!;
	expect(window.getComputedStyle(s1).color).not.toBe(RED);
	// The row becomes the second, which its span inherits.
	list.prepend(document.createElement("p"));
	void window.getComputedStyle(other).color;
	// And it is counted from the end again, which reaches under none.
	list.append(document.createElement("p"));
	expect(window.getComputedStyle(s1).color).toBe(RED);
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("rows left for later are laid out as the change left them", async () => {
	const {termdom, terminal, document} = await mount(
		".row:nth-last-child(2) { margin-left: 4ch }" +
			" .row:nth-last-child(2) span { color: rgb(255, 0, 0) }",
		ROWS,
	);
	const list = document.getElementById("list")!;
	for (let index = 0; index < 3; index++) {
		list.append(row(document, `<span>new ${index}</span>`));
		void termdom.window.getComputedStyle(list.lastElementChild!).color;
	}
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	list.lastElementChild!.remove();
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});
