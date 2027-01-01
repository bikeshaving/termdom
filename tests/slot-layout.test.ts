/**
 * Slotted content that comes, goes or moves to another slot lays out and
 * paints as a page laid out from nothing. The engine checks each frame's
 * layout and repaint against ones made from nothing, and throws.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

type Edit = (document: Document, host: Element) => void;

const SHADOWS = [
	"<span><slot></slot></span>",
	"<div><p>p</p></div><span><slot></slot></span>",
	"<span><slot></slot></span><slot></slot>",
	"<div><slot name=s></slot></div><span><slot></slot></span>",
	"<div><slot></slot></div>",
];

const EDITS: Array<[string, Edit]> = [
	[
		"the first child removed",
		(_document, host) => host.firstElementChild!.remove(),
	],
	[
		"the last child removed",
		(_document, host) => host.lastElementChild!.remove(),
	],
	[
		"a child added first",
		(document, host) => {
			const added = document.createElement("b");
			added.textContent = "yy";
			host.prepend(added);
		},
	],
	[
		"a child added last",
		(document, host) => {
			const added = document.createElement("b");
			added.textContent = "yy";
			host.append(added);
		},
	],
	[
		"a child given another slot",
		(_document, host) => {
			host.firstElementChild!.setAttribute("slot", "s");
		},
	],
	[
		"a child moved to another host",
		(document, host) => {
			document.getElementById("other")!.append(host.firstElementChild!);
		},
	],
	[
		"the slot renamed",
		(_document, host) => {
			host.shadowRoot!.querySelector("slot")!.setAttribute("name", "s");
		},
	],
	[
		"a text changed",
		(_document, host) => {
			host.lastElementChild!.textContent = "zzz";
		},
	],
];

for (const shadow of SHADOWS) {
	for (const [name, edit] of EDITS) {
		test(`${name} under ${shadow}`, async () => {
			const dom = new TermDOM({
				transport: new MockProcess({cols: 30, rows: 10}).transport,
			});
			const {document} = dom;
			document.body.innerHTML =
				'<section id="host"><em>x</em><i slot="s">w</i><i>x</i></section>' +
				'<section id="other"><b>o</b></section>';
			for (const id of ["host", "other"]) {
				document.getElementById(id)!.attachShadow({mode: "open"}).innerHTML =
					shadow;
			}
			await dom.attach();
			await nextFrame(dom);
			edit(document as unknown as Document, document.getElementById("host")!);
			await nextFrame(dom);
			expect(document.body.textContent).toBeDefined();
			dom.dispose();
		});
	}
}

// A float takes no place in a run, so only the slot's own boxes, derived
// again, hold it.
test("a float added to a slot inside a flex host is held by the slot", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 10}).transport,
	});
	const {document} = dom;
	document.body.innerHTML =
		'<div id="host" style="display: flex"></div>' +
		'<b style="float: left; width: 6ch" slot="s">f</b>';
	document.getElementById("host")!.attachShadow({mode: "open"}).innerHTML =
		"<span><slot name=s></slot></span>";
	await dom.attach();
	await nextFrame(dom);
	document.getElementById("host")!.append(document.querySelector("b")!);
	await nextFrame(dom);
	expect(document.querySelector("b")!.getBoundingClientRect().width).toBe(6);
	dom.dispose();
});

test("a slotted inline-block that loses its block child is measured as a run", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 10}).transport,
	});
	const {document} = dom;
	document.body.innerHTML =
		'<section id="host"><div style="display: inline-block" slot="s">a' +
		'<div id="block">eeee</div></div></section>';
	document.getElementById("host")!.attachShadow({mode: "open"}).innerHTML =
		"<span id=holder><slot name=s></slot></span>";
	await dom.attach();
	await nextFrame(dom);
	document.getElementById("block")!.remove();
	await nextFrame(dom);
	const holder = document.getElementById("host")!.shadowRoot!
		.getElementById("holder")!;
	const rect = holder.getBoundingClientRect();
	expect(`${rect.width}x${rect.height}`).toBe("1x1");
	dom.dispose();
});

test("a child no slot takes gets no box when it changes", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 10}).transport,
	});
	const {document} = dom;
	document.head.innerHTML =
		"<style>.ib { display: inline-block } .f { display: flex }</style>";
	document.body.innerHTML =
		"<section id=host><div id=a>a<p>p</p></div><div id=b>b</div></section>";
	const host = document.getElementById("host")!;
	host.attachShadow({mode: "open"}).innerHTML = "<slot></slot>";
	await dom.attach();
	await nextFrame(dom);
	const a = document.getElementById("a")!;
	const b = document.getElementById("b")!;
	a.slot = "none";
	for (const name of ["ib", "f", ""]) {
		a.className = name;
		b.textContent = name;
		await nextFrame(dom);
		a.append(document.createElement("i"), name);
		a.querySelector("p")!.className = name;
		await nextFrame(dom);
		expect(a.getClientRects().length).toBe(0);
	}
	a.slot = "";
	await nextFrame(dom);
	expect(a.getBoundingClientRect().height).toBeGreaterThan(1);
	dom.dispose();
});

test("a child that moves to a slot which is not drawn loses its box", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
	});
	const {document} = dom;
	document.body.innerHTML =
		"<div id=host><p id=a slot=x>A</p><p id=b slot=y>B</p></div>";
	const root = document.getElementById("host")!.attachShadow({mode: "open"});
	root.innerHTML =
		"<div id=inner><slot name=x></slot></div><slot name=y></slot>";
	// A host with no slot of its own draws none of its children.
	root.getElementById("inner")!.attachShadow({mode: "open"}).innerHTML =
		"<i>none</i>";
	await dom.attach();
	await nextFrame(dom);
	const b = document.getElementById("b")!;
	expect(b.offsetHeight).toBe(1);
	(root.querySelector("[name=x]") as HTMLSlotElement).name = "y";
	await nextFrame(dom);
	expect(b.offsetHeight).toBe(0);
	expect(b.getClientRects().length).toBe(0);
	dom.dispose();
});

test("a node moves into a host whose slot leaves for another tree at once", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
	});
	const {document} = dom;
	document.body.innerHTML =
		"<div id=outer><div id=inner>a</div></div><p id=moved>b<i>c</i></p>";
	const outer = document.getElementById("outer")!.attachShadow({mode: "open"});
	outer.innerHTML = "<b>x</b><slot></slot>";
	const host = document.getElementById("inner")!;
	const inner = host.attachShadow({mode: "open"});
	inner.innerHTML = "<slot></slot><u>w</u>";
	await nextFrame(dom);
	const moved = document.getElementById("moved")!;
	expect(moved.getClientRects().length).toBe(1);
	outer.querySelector("b")!.append(inner.querySelector("slot")!);
	host.append(moved);
	await nextFrame(dom);
	expect(moved.getClientRects().length).toBe(0);
	dom.dispose();
});

test("what moves into a slot already filled loses its box", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML =
		"<style>button { display: list-item; " +
		"list-style-position: inside; list-style-type: none }</style>";
	document.body.innerHTML = "<button>go</button><div>shown</div>";
	const host = document.querySelector("div")!;
	const button = document.querySelector("button")!;
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<slot></slot>";
	await nextFrame(dom);
	const slot = root.querySelector("slot")!;
	document.body.append(host);
	slot.style.position = "relative";
	slot.append(button);
	await nextFrame(dom);
	expect(button.getClientRects().length).toBe(0);
	const shown = (): string =>
		terminal.terminal.buffer.active.getLine(0)!.translateToString(true).trim();
	expect(shown()).toBe("shown");
	host.textContent = "";
	await nextFrame(dom);
	await nextFrame(dom);
	expect(shown()).toBe("[ go ]");
	dom.dispose();
});

test("absolute boxes that trade slots are drawn in their new order", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const style = 'style="position: absolute; top: 0; left: 0"';
	document.body.innerHTML =
		`<div><i slot="a" ${style}>first</i><i slot="b" ${style}>other</i></div>`;
	const host = document.querySelector("div")!;
	host.attachShadow({mode: "open"}).innerHTML =
		'<slot name="a"></slot><slot name="b"></slot>';
	await nextFrame(dom);
	expect(terminal.getVisibleText().trimEnd()).toBe("other");
	host.children[0].slot = "b";
	host.children[1].slot = "a";
	await nextFrame(dom);
	await nextFrame(dom);
	expect(terminal.getVisibleText().trimEnd()).toBe("first");
	dom.dispose();
});

test("an inline that no slot takes has an empty rect", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: "<div>t<x-h><b>q</b></x-h></div>",
	});
	await dom.attach();
	const host = dom.document.querySelector("x-h")!;
	host.attachShadow({mode: "open"}).innerHTML = "<p>z</p>";
	const {x, y, width, height} = host.firstElementChild!.getBoundingClientRect();
	expect([x, y, width, height]).toEqual([0, 0, 0, 0]);
	dom.dispose();
});

test("fallback content has no box once the slot is given something", async () => {
	const terminal = new MockProcess({cols: 30, rows: 5});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML = "<div id=host></div>";
	const host = document.getElementById("host")!;
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<slot><p>fallback</p></slot>";
	await nextFrame(dom);
	const fallback = root.querySelector("p")!;
	expect(fallback.getClientRects().length).toBe(1);

	host.append("slotted");
	await nextFrame(dom);
	expect(fallback.getClientRects().length).toBe(0);

	host.textContent = "";
	await nextFrame(dom);
	expect(fallback.getClientRects().length).toBe(1);
	dom.dispose();
});
