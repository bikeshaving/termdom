/**
 * A drag step costs what is near the pointer: the boxes around it, not
 * every positioned box or every line of text in the page.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {_} from "../src/internal/slots.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.ts";

async function open(
	html: string,
	rows = 10,
): Promise<{dom: TermDOM; send: (data: string) => Promise<void>}> {
	const proc = new MockProcess({cols: 40, rows});
	const dom = new TermDOM({transport: proc.transport});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	const send = async (data: string) => {
		(proc.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
			"data",
			Buffer.from(data),
		);
		await inputDispatched();
	};
	return {dom, send};
}

// Counts the calls a Layout method gets for which `which` holds.
function countCalls(
	dom: TermDOM,
	method: "getRect" | "lineFragments",
	which: (node: Node) => boolean = () => true,
): {count: number} {
	const layout = _(dom).layout as unknown as Record<
		string,
		(node: Node) => unknown
	>;
	const original = layout[method].bind(layout);
	const counter = {count: 0};
	layout[method] = (node: Node) => {
		if (which(node)) {
			counter.count++;
		}
		return original(node);
	};
	return counter;
}

const MEMBERS = Array.from(
	{length: 40},
	(_, index) => `<div style="position:relative">m${index}</div>`,
).join("");

test("hit tests for a drag step away from positioned boxes in a clipping box never find their clip", async () => {
	const {dom, send} = await open(
		"<p id=\"text\" style=\"margin:0\">plain text to drag across</p>" +
		`<div id="clip" style="overflow:hidden;height:4px">${MEMBERS}</div>`,
	);
	const clip = dom.document.getElementById("clip")!;
	await send("\x1b[<0;2;1M");
	await send("\x1b[<32;6;1M");
	await nextFrame(dom);
	// Inside the step's hit tests: for its events, the selection and hover.
	const layout =
		_(dom).layout as unknown as {hitTest: (...args: unknown[]) => unknown};
	const hitTest = layout.hitTest.bind(layout);
	let testing = 0;
	let tests = 0;
	layout.hitTest = (...args: unknown[]) => {
		testing++;
		tests++;
		try {
			return hitTest(...args);
		} finally {
			testing--;
		}
	};
	const reads = countCalls(
		dom,
		"getRect",
		(node) => node === clip && testing > 0,
	);
	await send("\x1b[<32;8;1M");
	await nextFrame(dom);
	expect(dom.window.getSelection()!.toString()).toBe("lain t");
	expect(tests).toBeGreaterThan(0);
	expect(reads.count).toBe(0);
	dom.dispose();
});

test("a positioned box still takes a press inside its clip and none outside it", async () => {
	const {dom} = await open(
		"<div style=\"overflow:hidden;height:1px;width:10px\">" +
		"<div id=\"in\" style=\"position:relative\">inside</div>" +
		"<div id=\"out\" style=\"position:relative\">clipped</div></div>",
	);
	const {document} = dom;
	expect(document.elementFromPoint(1, 0)?.id).toBe("in");
	expect(document.elementFromPoint(1, 1)?.id).not.toBe("out");
	dom.dispose();
});

test("a drag far down a long page reads the lines near the pointer, not all of them", async () => {
	const paragraphs = Array.from(
		{length: 200},
		(_, index) =>
			`<p style="position:relative;margin:0 0 1px">line ${index}</p>`,
	).join("\n");
	const {dom, send} = await open(
		`<div id="page" style="padding-left:4px">${paragraphs}</div>`,
		30,
	);
	const reads = countCalls(dom, "lineFragments");
	// Each step lands in the page's own padding between two lines, on no
	// text, and takes the nearest line.
	await send("\x1b[<0;2;12M");
	await send("\x1b[<32;2;14M");
	await send("\x1b[<32;2;16M");
	await nextFrame(dom);
	expect(dom.window.getSelection()!.toString()).toBe("line 5\nline 6\n");
	expect(reads.count).toBeLessThan(40);
	dom.dispose();
});

test("text an absolute box holds is found under the pointer, and passed by where the box is not", async () => {
	const filler = Array.from(
		{length: 20},
		(_, index) => `<p style="margin:0">f${index}</p>`,
	).join("");
	const {dom} = await open(
		`<div style="position:relative">${filler}` +
		"<div><span style=\"position:absolute;top:2px;left:10px\">far</span></div></div>",
		30,
	);
	// The box is painted over the point, so the press is in it.
	const over = dom.document.caretPositionFromPoint(11, 2)!;
	expect(over.offsetNode.textContent).toBe("far");
	expect(over.offset).toBe(1);
	// From the page down, the box sits with its parent, twenty rows away.
	const position = _(dom).layout.caretPositionFromPoint(
		11,
		2,
		dom.document.body,
	);
	expect(position?.node.data).toBe("f2");
	dom.dispose();
});

// A line a scroller has moved out of its box is not painted, and is not
// taken over text that is.
test("text a box scrolls out of view is passed over for the text shown at its row", async () => {
	const {dom} = await open(
		"<p style=\"margin:0\">x0</p><p style=\"margin:0\">x1</p>" +
		"<p style=\"margin:0;padding-left:2px\">zz</p>" +
		"<p style=\"margin:0\">x3</p><p style=\"margin:0\">x4</p>" +
		"<div id=\"box\" style=\"overflow:hidden;height:1px\">" +
		"<p style=\"margin:0\">a</p><p style=\"margin:0\">b</p>" +
		"<p style=\"margin:0\">c</p><p style=\"margin:0\">d</p></div>",
	);
	dom.document.getElementById("box")!.scrollTop = 3;
	await nextFrame(dom);
	const layout = _(dom).layout;
	expect(layout.caretPositionFromPoint(0, 2, dom.document.body)?.node.data)
		.toBe("zz");
	// In the box, the line it shows.
	expect(
		layout.caretPositionFromPoint(0, 9, dom.document.body, true)?.node.data,
	).toBe("d");
	dom.dispose();
});

test("what a box clips below it is not taken through the box", async () => {
	const {dom} = await open(
		"<p style=\"margin:0\">top</p>" +
		"<div id=\"lines\" style=\"overflow:hidden;height:1px\">l0<br>l1<br>l2</div>" +
		"<div style=\"height:3px\"></div>" +
		"<div id=\"gap\" style=\"overflow:hidden;height:3px\">" +
		"<p style=\"margin:0 0 2px\">g0</p><p style=\"margin:0\">g1</p></div>",
	);
	const layout = _(dom).layout;
	const body = dom.document.body;
	// Under the first box, nearer its clipped last line than the one shown.
	expect(layout.caretPositionFromPoint(0, 3, body, true)?.node.data).toBe("l0");
	// On the blank last row of the second, a row above its clipped line.
	const gap = dom.document.getElementById("gap")!;
	expect(layout.caretPositionFromPoint(0, 7, gap, true)?.node.data).toBe("g0");
	// A point outside a box asks it for a line by row, clipped or not.
	const lines = dom.document.getElementById("lines")!;
	expect(layout.caretPositionFromPoint(0, 3, lines, true)?.node.data)
		.toBe("l2");
	dom.dispose();
});

// White space that collapsed away was given its block's whole box as a
// line, so a press in an empty stretch landed at the block's start.
test("a press beside collapsed white space lands on the nearest line of text", async () => {
	const {dom} = await open(
		"<div style=\"height:3px\"> <b></b> </div><p style=\"margin:0\">text</p>",
	);
	const position = dom.document.caretPositionFromPoint(5, 2)!;
	expect(position.offsetNode.textContent).toBe("text");
	dom.dispose();
});
