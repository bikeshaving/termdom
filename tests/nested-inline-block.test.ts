/**
 * Tests for nested inline-block element handling
 * Specifically testing fragment-walk logic
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils";

/**
 * The lines a text node was broken into, as an author reads them: a Range
 * over the node reports one rect per line fragment.
 */
function lineRects(node: Text): DOMRect[] {
	const range = node.ownerDocument!.createRange();
	range.setStart(node, 0);
	range.setEnd(node, node.data.length);
	return Array.from(range.getClientRects());
}

test("line fragments should work for text nodes in nested inline-blocks", async () => {
	const terminal = new MockProcess({cols: 50, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const outer = document.createElement("div");
	outer.style.display = "inline-block";
	document.body.appendChild(outer);

	const span = document.createElement("span");
	span.textContent = "First ";
	outer.appendChild(span);

	const inner = document.createElement("div");
	inner.style.display = "inline-block";
	inner.textContent = "Second";
	outer.appendChild(inner);

	await nextFrame(dom);

	// Test the fragment walk on individual text nodes
	const spanRects = lineRects(span.firstChild as Text);
	const innerRects = lineRects(inner.firstChild as Text);

	// Both text nodes should return valid rects
	expect(spanRects).toHaveLength(1);
	expect(innerRects).toHaveLength(1);

	// Positions should be different (side by side)
	expect(innerRects[0].x).toBeGreaterThan(spanRects[0].x);
	expect(terminal.getVisibleText()).toContain("First Second");

	dom.dispose();
});

test("nested inline-block should render both texts", async () => {
	const terminal = new MockProcess({cols: 50, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const outer = document.createElement("div");
	outer.style.display = "inline-block";
	outer.style.backgroundColor = "navy";
	outer.style.padding = "1px";
	document.body.appendChild(outer);

	const span = document.createElement("span");
	span.textContent = "Nested ";
	span.style.color = "white";
	outer.appendChild(span);

	const inner = document.createElement("div");
	inner.style.display = "inline-block";
	inner.style.backgroundColor = "red";
	inner.style.color = "white";
	inner.style.padding = "0 1px";
	inner.textContent = "block";
	outer.appendChild(inner);

	await nextFrame(dom);

	const output = terminal.getStaticANSI();
	const visibleText = terminal.getVisibleText();

	// Should contain both texts
	expect(visibleText).toContain("Nested");
	expect(visibleText).toContain("block");

	// Should have both background colors
	expect(output).toContain("48;2;0;0;128"); // navy background
	expect(output).toContain("48;2;255;0;0"); // red background

	dom.dispose();
});

test("deeply nested inline-blocks should work", async () => {
	const terminal = new MockProcess({cols: 50, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	// Create: outer > middle > inner structure
	const outer = document.createElement("div");
	outer.style.display = "inline-block";
	document.body.appendChild(outer);

	const middle = document.createElement("div");
	middle.style.display = "inline-block";
	middle.textContent = "Middle ";
	outer.appendChild(middle);

	const inner = document.createElement("div");
	inner.style.display = "inline-block";
	inner.textContent = "Inner";
	middle.appendChild(inner);

	await nextFrame(dom);

	// Test the fragment walk on the deepest text node
	const innerRects = lineRects(inner.firstChild as Text);

	expect(innerRects).toHaveLength(1);
	expect(innerRects[0].width).toBe("Inner".length);
	expect(terminal.getVisibleText()).toContain("Middle Inner");

	dom.dispose();
});

test("mixed content in nested inline-blocks", async () => {
	const terminal = new MockProcess({cols: 50, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const container = document.createElement("div");
	document.body.appendChild(container);

	// Mix of inline text and nested inline-blocks
	const text1 = document.createTextNode("Start ");
	container.appendChild(text1);

	const outer = document.createElement("div");
	outer.style.display = "inline-block";
	container.appendChild(outer);

	const span = document.createElement("span");
	span.textContent = "Outer ";
	outer.appendChild(span);

	const inner = document.createElement("div");
	inner.style.display = "inline-block";
	inner.textContent = "Inner";
	outer.appendChild(inner);

	const text2 = document.createTextNode(" End");
	container.appendChild(text2);

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();

	// All text should be present in order
	expect(visibleText).toContain("Start");
	expect(visibleText).toContain("Outer");
	expect(visibleText).toContain("Inner");
	expect(visibleText).toContain("End");

	dom.dispose();
});

/**
 * The four below were found by a markup fuzzer whose invariant is simply
 * "every token in the document appears exactly once in the frame" -- each one
 * silently DROPPED content the browser paints, which is the failure mode no
 * snapshot catches, because a snapshot blesses whatever it was shown.
 */

test("a run continues past a nested inline-block, not just past its parent", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<span><span style=\"display: inline-block\">badge</span></span> and the rest";

	await nextFrame(dom);

	// The leaf walk used to stop at the inline-block's last-child position,
	// so everything after the wrapping span vanished.
	expect(terminal.getVisibleText()).toContain("badge and the rest");

	dom.dispose();
});

test("a run continues past a boxless child of a nested inline", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<span>lead<span style=\"display: none\">gone</span></span> tail";

	await nextFrame(dom);

	const text = terminal.getVisibleText();
	expect(text).toContain("lead tail");
	expect(text).not.toContain("gone");

	dom.dispose();
});

test("a widget alone inside an inline-block paints where the box measured it", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div style=\"display: inline-block; padding: 0 2ch\"><input value=\"typed\"></div>";

	await nextFrame(dom);

	const input = dom.document.querySelector("input")!;
	const rect = input.getBoundingClientRect();
	// Its coordinates exist only inside the inline-block's own measurement;
	// read from the outer run it resolved to nothing and painted nowhere.
	expect(rect.x).toBe(2);
	expect(rect.width).toBeGreaterThan(0);
	expect(terminal.getVisibleText()).toContain("typed");

	dom.dispose();
});

test("a block between two runs does not blank the earlier one", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "heading<div>middle</div><input value=\"field\">";

	await nextFrame(dom);

	// Attaching the input's UA shadow tree cleared every break result in the
	// body -- including this text's, whose layout node stayed clean and so never
	// re-measured. It laid out at the right rect and painted nothing.
	const lines = terminal.getVisibleText().split("\n");
	expect(lines[0]).toContain("heading");
	expect(lines[1]).toContain("middle");
	expect(lines[2]).toContain("field");

	dom.dispose();
});

test("an inline-block two boxes deep paints inside its own border", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"width: 28ch\">x " +
		"<span style=\"display: inline-block; padding: 0 1ch; border: 1px solid\">a " +
		"<span style=\"display: inline-block; border: 1px solid\">b</span>" +
		"</span> y</div>";

	await nextFrame(dom);

	// The walk from the text node up added the offsets of the boxes it
	// found in the run and skipped the ones nested inside another, so "b"
	// landed a row high, over its own box's top border.
	const lines = terminal.getVisibleText().split("\n");
	expect(lines[1]).toContain("┌─┐");
	expect(lines[2]).toContain("│b│");
	expect(lines[3]).toContain("└─┘");

	dom.dispose();
});

test("a text node three inline-blocks deep reports the rects it paints at", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"display: inline-block\">a" +
		"<div style=\"display: inline-block; border: 1px solid\">b" +
		"<div id=\"inner\" style=\"display: inline-block\">c<br>d</div>" +
		"</div></div>";

	await nextFrame(dom);

	const lines = terminal.getVisibleText().split("\n");
	expect(lines[1]).toBe("a│ c│");
	expect(lines[2]).toBe(" │bd│");
	const inner = document.getElementById("inner")!;
	const [c, , d] = Array.from(inner.childNodes) as Text[];
	const [cRect] = lineRects(c);
	const [dRect] = lineRects(d);
	expect([cRect.x, cRect.y, cRect.width, cRect.height]).toEqual([3, 1, 1, 1]);
	expect([dRect.x, dRect.y, dRect.width, dRect.height]).toEqual([3, 2, 1, 1]);

	dom.dispose();
});

test("a block in an inline in a nested inline-block draws in a flex item", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const box = "style=\"display: inline-block\"";
	dom.document.body.innerHTML =
		`<div style="display: flex"><i ${box}><b><i ${box}>` +
		"<b><div>text</div></b></i></b></i></div>";
	await nextFrame(dom);
	expect(terminal.getVisibleText()).toContain("text");
	dom.dispose();
});

test("an inline-flex box made a block lays its text out on its own line", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML = "<style>.pad { padding-left: 1ch }</style>";
	document.body.innerHTML =
		'<b style="display: inline-block"><div style="display: inline-flex">' +
		"<i></i>a b</div></b>";
	await nextFrame(dom);
	document.querySelector("b")!.className = "pad";
	document.querySelector("div")!.setAttribute("style", "");
	await nextFrame(dom);
	await nextFrame(dom);
	expect(terminal.getVisibleText().trimEnd()).toBe(" a b");
	expect(document.querySelector("b")!.getBoundingClientRect().height).toBe(1);
	dom.dispose();
});
