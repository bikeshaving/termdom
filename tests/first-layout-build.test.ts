/**
 * The first layout pass builds every box from the document as it is
 * then. What changes before it queues nothing for layout, and nothing
 * derived before it outlives it: the frame must show what a document
 * built in its final state shows.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {_} from "../src/internal/slots.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const PSEUDO_CSS = `.mark::before { content: "* "; }`;

async function expectAsFresh(
	dom: TermDOM,
	terminal: MockProcess,
	css: string,
): Promise<void> {
	const fresh = new MockProcess({cols: 40, rows: 10});
	const reference = new TermDOM({
		transport: fresh.transport,
		html: `<style>${css}</style>${dom.document.body.innerHTML}`,
	});
	reference.attach();
	await nextFrame(reference);
	expect(terminal.getScreenContents()).toBe(fresh.getScreenContents());
	await reference.dispose();
}

test("a ::before on an inline split around a block, inserted before the first frame", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const style = dom.document.createElement("style");
	style.textContent = PSEUDO_CSS;
	dom.document.head.append(style);
	dom.document.body.innerHTML = `<span class="mark"><div></div></span>t000`;
	await Promise.resolve();
	// Nothing is derived for a tree not yet built.
	expect(_(dom).layout.getBox(dom.document.body)).toBe(null);
	dom.attach();
	await nextFrame(dom);
	expect(terminal.getScreenContents().slice(0, 10)).toContain("* ");
	await expectAsFresh(dom, terminal, PSEUDO_CSS);
	await dom.dispose();
});

test("box lists a cell grid's read derived before the first frame are not kept", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: `<style>${PSEUDO_CSS}</style><span class="x"><div></div></span>t000<canvas id=g width=4 height=1></canvas>`,
	});
	const grid = (dom.document.getElementById("g") as HTMLCanvasElement)
		.getContext("termdom-cellgrid")!;
	grid.fillText("ab", 0, 0);
	dom.document.querySelector(".x")!.className = "mark";
	dom.attach();
	await nextFrame(dom);
	expect(terminal.getScreenContents().slice(0, 10)).toContain("* ");
	await dom.dispose();
});

const CSS = `
	.sec p { margin-left: 1ch; }
	.note::before { content: "- "; }
	.flex { display: flex; gap: 1ch; }
	.on { color: rgb(255, 0, 0); font-weight: bold; }
	.wide { margin-left: 2ch; }`;

const HTML = Array.from({length: 30}, (_, index) =>
	`<div class="sec" id="s${index}"><p>p${index} <span class="note">n</span> <b>b</b></p>` +
		`<div class="flex"><span>a</span><span><div>blk</div></span></div></div>`)
	.join("");

test("restyles before the first frame queue nothing for layout", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: `<style>${CSS}</style>${HTML}`,
	});
	dom.attach();
	const {document} = dom;
	// Styles a script builds before the first frame.
	for (const element of document.querySelectorAll("*")) {
		void dom.window.getComputedStyle(element).display;
	}
	for (const [index, p] of [...document.querySelectorAll(".sec p")].entries()) {
		if (index % 3 === 0) {
			p.className = "on";
		}
	}
	document.getElementById("s1")!.classList.add("wide");
	// Restyles every element under the body.
	const sheet = document.createElement("style");
	sheet.textContent = "body { color: rgb(0, 0, 255); } .flex span { padding-left: 1ch; }";
	document.head.append(sheet);
	await Promise.resolve();
	// A read catches the sheet up.
	expect(dom.window.getComputedStyle(document.body).color).toBe(
		"rgb(0, 0, 255)",
	);
	const layout = _(dom).layout;
	expect(layout.restyled.size).toBe(0);
	expect(layout.restyledSinceLayout.size).toBe(0);
	await nextFrame(dom);
	await expectAsFresh(
		dom,
		terminal,
		`${CSS} body { color: rgb(0, 0, 255); } .flex span { padding-left: 1ch; }`,
	);
	await dom.dispose();
});

// A sheet appended before the first frame restyles nothing for layout,
// and a box list derived for a mutation before it names the boxes the
// earlier styles gave.
test("an inline made a block by a sheet appended before the first frame is laid out as one", async () => {
	const first = `.n::before { content: "> "; }`;
	const second = "a.logo { display: block; }";
	const body = "<p>text <a class=logo>logo</a> more</p>";
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: `<style>${first}</style>${body}`,
	});
	dom.document.querySelector("p")!.append(" end");
	await Promise.resolve();
	const style = dom.document.createElement("style");
	style.textContent = second;
	dom.document.head.append(style);
	dom.attach();
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("logo");
	await expectAsFresh(dom, terminal, `${first} ${second}`);
	await dom.dispose();
});

const VIEWPORT_CSS = `
	p { color: rgb(0, 128, 0); }
	@media (min-width: 300px) { .wide { font-weight: bold; } }
	.unit { margin-left: 10vw; }`;

const VIEWPORT_HTML =
	"<p class=wide>wide</p><p class=unit>unit</p><p>plain</p>";

async function resizedBeforeFirstFrame(
	css: string,
): Promise<{layouts: number; parses: number; screen: string}> {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
		html: `<style>${css}</style>${VIEWPORT_HTML}`,
	});
	// Styles built before the first frame, as a script's reads build them.
	for (const element of dom.document.querySelectorAll("*")) {
		_(dom).cascade.getComputedValue(element, "margin-left");
	}
	const slots = _(dom);
	let layouts = 0;
	let parses = 0;
	const performLayout = slots.layout.performLayout.bind(slots.layout);
	slots.layout.performLayout = () => {
		if (slots.framesStarted === 0) {
			layouts++;
		}
		performLayout();
	};
	const sync = slots.cascade.syncStylesheets.bind(slots.cascade);
	slots.cascade.syncStylesheets = () => {
		parses++;
		sync();
	};
	terminal.resize(30, 6);
	dom.attach();
	await nextFrame(dom);
	const fresh = new MockProcess({cols: 30, rows: 6});
	const reference = new TermDOM({
		transport: fresh.transport,
		cellSize: {width: 8, height: 16},
		html: `<style>${css}</style>${VIEWPORT_HTML}`,
	});
	reference.attach();
	await nextFrame(reference);
	expect(terminal.getScreenContents()).toBe(fresh.getScreenContents());
	const screen = terminal.getScreenContents();
	await reference.dispose();
	await dom.dispose();
	return {layouts, parses, screen};
}

test("a resize before the first frame lays nothing out and keeps the styles no size reaches", async () => {
	const {layouts, parses} =
		await resizedBeforeFirstFrame("p { color: rgb(0, 128, 0); }");
	expect(layouts).toBe(0);
	expect(parses).toBe(0);
});

test("a resize before the first frame reads again the rules a media condition it flips holds", async () => {
	const {layouts, parses} = await resizedBeforeFirstFrame(
		VIEWPORT_CSS.replace(/\.unit \{[^}]*\}/, ""),
	);
	expect(layouts).toBe(0);
	expect(parses).toBe(1);
});

test("a resize before the first frame resolves again a viewport unit a kept style read", async () => {
	const {layouts, parses} = await resizedBeforeFirstFrame(
		VIEWPORT_CSS.replace(/@media[^}]*\}\s*\}/, ""),
	);
	expect(layouts).toBe(0);
	expect(parses).toBe(1);
});

test("a resize after the first frame reads the rules again", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport, html: "<p>x</p>"});
	dom.attach();
	await nextFrame(dom);
	const {cascade} = _(dom);
	let parses = 0;
	const sync = cascade.syncStylesheets.bind(cascade);
	cascade.syncStylesheets = () => {
		parses++;
		sync();
	};
	terminal.resize(30, 6);
	(terminal as unknown as {emit: (name: string) => void}).emit("SIGWINCH");
	await new Promise((resolve) => setTimeout(resolve, 100));
	await nextFrame(dom);
	expect(parses).toBe(1);
	await dom.dispose();
});
