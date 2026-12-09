/**
 * Selection.toString() reads the rendered text between the selection's
 * ends. It walks only the subtrees the range reaches, so a click, which
 * leaves the selection collapsed, walks nothing, and a selection in a
 * long document reads its own few nodes rather than the whole page.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.js";

test("a selection reads the rendered text between its ends, shadow content included", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 12}).transport,
	});
	const {document, window} = dom;
	document.body.innerHTML =
		"<p id=\"a\">one two</p>" +
		"<div><p>mid <b>bold</b></p><p hidden>gone</p></div>" +
		"<p id=\"b\">three four</p>" +
		"<div id=\"host\"><span slot=\"x\">light x</span>" +
		"<span slot=\"y\">light y</span></div>" +
		"<p id=\"c\">tail end</p>";
	document.getElementById("host")!.attachShadow({mode: "open"}).innerHTML =
		"<p><slot name=\"y\"></slot></p><p><slot name=\"x\"></slot></p>";
	dom.attach();
	await nextFrame(dom);
	const selection = window.getSelection()!;
	const text = (id: string) => document.getElementById(id)!.firstChild!;

	selection.setBaseAndExtent(text("a"), 4, text("a"), 4);
	expect(selection.toString()).toBe("");
	selection.setBaseAndExtent(text("a"), 4, text("b"), 5);
	expect(selection.toString()).toBe("two\nmid bold\nthree");
	selection.setBaseAndExtent(text("b"), 6, text("c"), 4);
	expect(selection.toString()).toBe("four\nlight ylight x\ntail");
	const {body} = document;
	selection.setBaseAndExtent(body, 0, body, body.childNodes.length);
	expect(selection.toString())
		.toBe("one two\nmid bold\nthree four\nlight ylight x\ntail end");
	dom.dispose();
});

// A drag's release asks only whether the selection holds any text, and
// gives the answer toString() would.
test("selectsText answers as toString() does, whatever the selection holds", async () => {
	const {selectsText} = await import("../src/internal/dom.ts");
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 20}).transport,
	});
	const {document, window} = dom;
	document.body.innerHTML =
		"<p id=a>one two</p>   \n  <p id=b>three</p>" +
		"<p id=n style=\"user-select: none\">locked</p>" +
		"<p id=h style=\"display: none\">hidden</p>" +
		"<p id=v style=\"visibility: hidden\">unseen</p>" +
		"<p id=w>x<br id=br>y</p>" +
		"<details id=d><summary>sum</summary><p id=dp>closed</p></details>" +
		"<div id=host></div>" +
		"<div id=slots><span id=x slot=x>light x</span><span id=y slot=y>light y</span></div>" +
		"<p id=after>after</p>";
	document.getElementById("host")!.attachShadow({mode: "open"}).innerHTML =
		"<p id=s>shadow text</p><p id=s2>more</p><p id=s3>last</p>" +
		"<div id=inner><span id=sa slot=a>aa</span><span id=sb slot=b>bb</span></div>";
	document.getElementById("host")!.shadowRoot!.getElementById("inner")!
		.attachShadow({mode: "open"}).innerHTML =
		"<slot name=b></slot><slot name=a></slot>";
	document.getElementById("slots")!.attachShadow({mode: "open"}).innerHTML =
		"<p><slot name=y></slot></p><p><slot name=x></slot></p>";
	dom.attach();
	await nextFrame(dom);
	const selection = window.getSelection()!;
	const byId = (id: string): Element =>
		document.getElementById(id) ??
			document.getElementById("host")!.shadowRoot!.getElementById(id)!;
	const text = (id: string): Node => byId(id).firstChild!;
	const gap = byId("a").nextSibling!;
	const cases: Array<[string, Node, number, Node, number]> = [
		["collapsed", text("a"), 2, text("a"), 2],
		["in one node", text("a"), 1, text("a"), 3],
		["one whole node", text("a"), 0, text("a"), 7],
		["collapsed white space alone", gap, 0, gap, 5],
		["a block's end to the white space after it", text("a"), 7, gap, 0],
		["white space to the start of the next block", gap, 0, text("b"), 0],
		["end of one block to the start of the next", text("a"), 7, text("b"), 0],
		["across blocks", text("a"), 4, text("b"), 2],
		["user-select: none", text("n"), 0, text("n"), 6],
		["display: none", text("h"), 0, text("h"), 6],
		["visibility: hidden", text("v"), 0, text("v"), 6],
		["around a <br>", byId("w"), 1, byId("w"), 2],
		["a closed details' content", text("dp"), 0, text("dp"), 6],
		["text in a shadow tree", text("s"), 2, text("s"), 8],
		["collapsed in a shadow tree", text("s"), 2, text("s"), 2],
		["across shadow blocks", text("s"), 3, text("s2"), 2],
		["a shadow block's end to the next's start", text("s"), 11, text("s2"), 0],
		["over a whole shadow block", text("s"), 11, text("s3"), 0],
		["the first slotted, shown second", byId("slots"), 0, byId("slots"), 1],
		["the second slotted, shown first", byId("slots"), 1, byId("slots"), 2],
		["slotted text to the text after", text("x"), 2, text("after"), 2],
		["shadow ends shown in the other order", text("sa"), 1, text("sb"), 1],
		["an element's whole content", byId("w"), 0, byId("w"), 3],
		["hidden and locked together", text("n"), 0, text("h"), 6],
	];
	const answers: string[] = [];
	for (const [name, start, startOffset, end, endOffset] of cases) {
		selection.setBaseAndExtent(start, startOffset, end, endOffset);
		answers.push(`${name}: ${selectsText(selection)}`);
		expect(answers.at(-1)).toBe(`${name}: ${selection.toString() !== ""}`);
	}
	dom.dispose();
});

test("selectsText stops at the first text a long selection holds", async () => {
	const {selectsText} = await import("../src/internal/dom.ts");
	const {_} = await import("../src/internal/slots.ts");
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 20}).transport,
	});
	const {document, window} = dom;
	document.body.innerHTML = Array.from(
		{length: 400},
		(_, i) => `<p>line ${i}</p>`,
	).join("");
	dom.attach();
	await nextFrame(dom);
	const layout = (_(document as never) as {
		extra: {layout: {lineFragments: (node: Node) => unknown[]}};
	}).extra.layout;
	const read = layout.lineFragments.bind(layout);
	let reads = 0;
	layout.lineFragments = (node) => {
		reads++;
		return read(node);
	};
	const paragraphs = document.querySelectorAll("p");
	const selection = window.getSelection()!;
	selection.setBaseAndExtent(paragraphs[0].firstChild!, 2, paragraphs[399], 1);
	expect(selectsText(selection)).toBe(true);
	expect(reads).toBeLessThan(5);
	dom.dispose();
});

test("selectsText reads a long shadow tree only between the selection's ends", async () => {
	const {selectsText} = await import("../src/internal/dom.ts");
	const {_} = await import("../src/internal/slots.ts");
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 20}).transport,
	});
	const {document, window} = dom;
	document.body.innerHTML = "<div id=host></div>";
	const shadow = document.getElementById("host")!.attachShadow({mode: "open"});
	shadow.innerHTML = Array.from({length: 400}, (_, i) => `<p>line ${i}</p>`)
		.join("");
	dom.attach();
	await nextFrame(dom);
	const layout = (_(document as never) as {
		extra: {layout: {lineFragments: (node: Node) => unknown[]}};
	}).extra.layout;
	const read = layout.lineFragments.bind(layout);
	let reads = 0;
	layout.lineFragments = (node) => {
		reads++;
		return read(node);
	};
	const paragraphs = shadow.querySelectorAll("p");
	const selection = window.getSelection()!;
	selection.setBaseAndExtent(
		paragraphs[390].firstChild!,
		2,
		paragraphs[392].firstChild!,
		1,
	);
	expect(selectsText(selection)).toBe(true);
	expect(reads).toBeLessThan(5);
	// As a drag out of the tree leaves it: an end at the tree's own edge.
	reads = 0;
	selection.setBaseAndExtent(
		paragraphs[390].firstChild!,
		2,
		shadow,
		shadow.childNodes.length,
	);
	expect(selectsText(selection)).toBe(true);
	expect(reads).toBeLessThan(5);
	// No whole node between the ends, so the text itself is read.
	reads = 0;
	selection.setBaseAndExtent(
		paragraphs[390].firstChild!,
		1,
		paragraphs[390].firstChild!,
		3,
	);
	expect(selectsText(selection)).toBe(true);
	expect(selection.toString()).toBe("in");
	selection.setBaseAndExtent(shadow, 0, paragraphs[0].firstChild!, 2);
	expect(selectsText(selection)).toBe(true);
	expect(selection.toString()).toBe("li");
	expect(reads).toBeLessThan(12);
	dom.dispose();
});

// A range cannot span trees, so a drag whose pointer is over another tree
// than the one the press was in keeps its anchor and ends at the nearest
// point of the anchor's own tree.
test("a drag into or out of a shadow tree keeps its anchor and stays in the anchor's tree", async () => {
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<p id=a style=\"margin:0\">above text</p>" +
		"<div id=host></div>" +
		"<p id=b style=\"margin:0\">below text</p>";
	const shadow = document.getElementById("host")!.attachShadow({mode: "open"});
	shadow.innerHTML =
		"<p id=s style=\"margin:0\">shadow line</p>" +
		"<p id=t style=\"margin:0\">second line</p>";
	dom.attach();
	await nextFrame(dom);
	const send = async (data: string): Promise<void> => {
		(terminal.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
			"data",
			Buffer.from(data),
		);
		await inputDispatched();
		await nextFrame(dom);
	};
	const selection = window.getSelection()!;
	const above = document.getElementById("a")!.firstChild!;
	const below = document.getElementById("b")!.firstChild!;
	const host = document.getElementById("host")!;
	const drag = async (
		from: [number, number],
		to: [number, number],
	): Promise<void> => {
		await send(`\x1b[<0;${from[0]};${from[1]}M`);
		await send(`\x1b[<32;${to[0]};${to[1]}M`);
	};
	const release = (at: [number, number]): Promise<void> =>
		send(`\x1b[<0;${at[0]};${at[1]}m`);

	// From the light text down into the shadow tree: up to the host.
	await drag([3, 1], [5, 2]);
	expect(selection.anchorNode).toBe(above);
	expect(selection.anchorOffset).toBe(2);
	expect(selection.focusNode).toBe(document.body);
	expect(selection.focusOffset).toBe(1);
	expect(selection.toString()).toBe("ove text");
	await release([5, 2]);

	// From the light text below up into the shadow tree: back to the host.
	await drag([4, 4], [5, 3]);
	expect(selection.anchorNode).toBe(below);
	expect(selection.focusNode).toBe(document.body);
	expect(selection.focusOffset).toBe(2);
	expect(selection.toString()).toBe("bel");
	await release([5, 3]);

	// From the shadow tree out below it: to the end of the shadow tree.
	await drag([3, 2], [4, 4]);
	expect(selection.anchorNode).toBe(shadow.getElementById("s")!.firstChild);
	expect(selection.anchorOffset).toBe(2);
	expect(selection.focusNode).toBe(shadow);
	expect(selection.focusOffset).toBe(2);
	expect(selection.isCollapsed).toBe(false);
	expect(selection.toString()).toBe("adow line\nsecond line");
	await release([4, 4]);

	// And out above it: to its start.
	await drag([3, 3], [4, 1]);
	expect(selection.anchorNode).toBe(shadow.getElementById("t")!.firstChild);
	expect(selection.focusNode).toBe(shadow);
	expect(selection.focusOffset).toBe(0);
	expect(selection.toString()).toBe("shadow line\nse");
	await release([4, 1]);
	expect(host.isConnected).toBe(true);
	dom.dispose();
});

// The end such a drag leaves beside a host or at a shadow tree's edge sits
// before whatever is there, painted or not: a style element, or the white
// space between blocks.
test("a drag out of a tree selects up to an edge that holds no text of its own", async () => {
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<p id=a style=\"margin:0\">above text</p>\n" +
		"<div id=host></div>\n" +
		"<p id=b style=\"margin:0\">below text</p>";
	const shadow = document.getElementById("host")!.attachShadow({mode: "open"});
	shadow.innerHTML =
		"<style>p { margin: 0 }</style><p id=s>shadow line</p>\n" +
		"<p id=t>second line</p>\n<style>p { color: inherit }</style>";
	dom.attach();
	await nextFrame(dom);
	let clicks = 0;
	document.addEventListener("click", () => clicks++);
	const send = async (data: string): Promise<void> => {
		(terminal.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
			"data",
			Buffer.from(data),
		);
		await inputDispatched();
		await nextFrame(dom);
	};
	const selection = window.getSelection()!;

	// From the light text below up into the shadow tree.
	await send("\x1b[<0;4;4M");
	await send("\x1b[<32;5;3M");
	expect(selection.focusNode).toBe(document.body);
	expect(selection.focusOffset).toBe(3);
	expect(selection.toString()).toBe("bel");
	await send("\x1b[<0;5;3m");

	// From the shadow tree out above it, and out below it.
	await send("\x1b[<0;3;3M");
	await send("\x1b[<32;4;1M");
	expect(selection.focusNode).toBe(shadow);
	expect(selection.focusOffset).toBe(0);
	expect(selection.toString()).toBe("shadow line\nse");
	await send("\x1b[<0;4;1m");
	await send("\x1b[<0;3;2M");
	await send("\x1b[<32;4;4M");
	expect(selection.focusNode).toBe(shadow);
	expect(selection.focusOffset).toBe(shadow.childNodes.length);
	expect(selection.toString()).toBe("adow line\nsecond line");
	await send("\x1b[<0;4;4m");
	// Each selected text, so none was a click.
	expect(clicks).toBe(0);
	dom.dispose();
});
