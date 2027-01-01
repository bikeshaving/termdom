/**
 * An inline box's left and right margin, border and padding take cells
 * on its line (CSS 2.1 §10.3.1, css-box-3 §4). They sit at the box's
 * start on its first fragment and its end on its last, and stay with the
 * text they border when the line breaks.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess} from "./test-utils.js";

function render(html: string, cols = 30): string[] {
	const dom = new TermDOM({
		transport: new MockProcess({cols, rows: 10}).transport,
	});
	const lines = dom
		.renderANSI(html)
		.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "")
		.trimEnd()
		.split("\n");
	dom.dispose();
	return lines;
}

test("left and right padding take cells on the line", () => {
	expect(render("<p>[<span style=\"padding: 0 3px\">x</span>]</p>")).toEqual([
		"[   x   ]",
	]);
});

test("left and right margins take cells on the line", () => {
	expect(render("<p>[<span style=\"margin: 0 2px\">y</span>]</p>")).toEqual([
		"[  y  ]",
	]);
});

test("an inline box's border draws its two sides", () => {
	expect(
		render(
			"<p>[<span style=\"border: 1px solid; padding: 0 1px\">z</span>]</p>",
		),
	).toEqual(["[│ z │]"]);
});

test("an empty inline box with padding still takes its cells", () => {
	expect(render("<p>[<span style=\"padding: 0 2px\"></span>]</p>")).toEqual([
		"[    ]",
	]);
});

test("spaces collapse across an inline box's edge", () => {
	expect(render("<p>a <span style=\"padding: 0 2px\"> b</span> c</p>")).toEqual(
		["a   b   c"],
	);
});

test("the start edge goes to the next line with the text it borders", () => {
	expect(
		render(
			"<p style=\"width:12px\">aaaa <span style=\"padding:0 3px\">bbbb</span> cc</p>",
		),
	).toEqual(["aaaa", "   bbbb", "cc"]);
});

test("a broken line's border opens on the first fragment and closes on the last", () => {
	expect(
		render(
			"<p style=\"width:8px\"><span style=\"border:1px solid\">aaa bbb ccc</span></p>",
		),
	).toEqual(["│aaa bbb", "ccc│"]);
});

test("an inline box's rect is its border box, holding the margins of what it holds", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 10}).transport,
	});
	dom.document.body.innerHTML =
		"<p>[<span id=\"outer\" style=\"margin: 0 1px\"><span id=\"inner\" " +
		"style=\"padding: 0 3px; margin: 0 1px; border-left: 1px solid\">x" +
		"</span></span>]</p>";
	const outer = dom.document.getElementById("outer")!.getBoundingClientRect();
	const inner = dom.document.getElementById("inner")!.getBoundingClientRect();
	expect([outer.left, outer.width]).toEqual([2, 10]);
	expect([inner.left, inner.width]).toEqual([3, 8]);
	dom.dispose();
});

test("a <br> takes no padding of its own", () => {
	expect(render("<p>a<br style=\"padding: 0 3px\">b</p>")).toEqual(["a", "b"]);
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 10}).transport,
	});
	dom.document.body.innerHTML =
		"<p>a<span><br style=\"padding: 0 3px\"></span>b</p>";
	const span = dom.document.querySelector("span")!;
	expect(span.getBoundingClientRect().width).toBe(0);
	dom.dispose();
});

test("a tab stops after the whole box before it", () => {
	const pre = (box: string): string =>
		`<pre style="margin: 0; tab-size: 8">${box}&#9;X</pre>`;
	expect(
		render(
			pre("<i style=\"display: inline-block; width: 5ch\">a</i>") +
				pre("<i style=\"display: inline-block; width: 9ch\">a</i>") +
				pre("<span style=\"padding-left: 5ch\">a</span>"),
		),
	).toEqual(["a       X", "a               X", "     a  X"]);
});

test("nothing inside a <br> shows", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 10}).transport,
	});
	dom.document.body.innerHTML = "<p>a<br>b</p>";
	const br = dom.document.querySelector("br")!;
	const before = JSON.stringify(br.getClientRects());
	br.innerHTML =
		"text<b>inline</b><div>block</div><b style=\"float: left\">float</b>" +
		"<b style=\"position: absolute\">absolute</b>";
	expect(JSON.stringify(br.getClientRects())).toBe(before);
	expect(br.parentElement!.getBoundingClientRect().height).toBe(2);
	for (const child of br.children) {
		expect(child.getClientRects().length).toBe(0);
	}
	const range = dom.document.createRange();
	range.selectNodeContents(br.firstChild!);
	expect(range.getClientRects().length).toBe(0);
	dom.dispose();
});

test("an inline box covers the inline-blocks in it", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 10}).transport,
	});
	const box = (width: number): string =>
		`<i style="display: inline-block; width: ${width}ch">long words</i>`;
	const place = (html: string): number[] => {
		dom.document.body.innerHTML = html;
		const rects = dom.document.querySelector("a")!.getClientRects();
		expect(rects.length).toBe(1);
		return [rects[0].left, rects[0].width];
	};
	expect(place(`<p>bbb <a>t${box(4)}</a></p>`)).toEqual([4, 5]);
	expect(place(`<p>bbb <a>${box(2)}</a></p>`)).toEqual([4, 2]);
	expect(
		place(`<p>bbb <b style="display: inline-block">x<a>${box(4)}</a></b></p>`),
	).toEqual([5, 4]);
	expect(
		place(
			"<p>bbb <b style=\"display: inline-block; overflow: hidden\">" +
				`<span><a>${box(4)}</a></span></b></p>`,
		),
	).toEqual([4, 4]);
	dom.dispose();
});

test("a box in a padded flex item is where it is drawn", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 10}).transport,
	});
	dom.document.body.innerHTML =
		"<div style=\"display: flex\"><span style=\"padding-left: 3ch\">ab" +
		"<i style=\"display: inline-block\">c</i></span></div>";
	expect(dom.document.querySelector("i")!.getBoundingClientRect().left)
		.toBe(5);
	dom.dispose();
});

test("an absolute box starts where its positioned inline does", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 10}).transport,
	});
	const span =
		"c <span style=\"position: relative\">wxyz" +
		"<i style=\"position: absolute; left: 0\">@</i></span>";
	for (const html of [
		`<p>ab${span}</p>`,
		`<p>ab<b style="display: inline-block">${span}</b></p>`,
		"<p>a<b style=\"display: inline-block\">b" +
			`<b style="display: inline-block">${span}</b></b></p>`,
	]) {
		dom.document.body.innerHTML = html;
		const box = dom.document.querySelector("i")!.getBoundingClientRect();
		expect(box.left).toBe(4);
	}
	dom.dispose();
});
