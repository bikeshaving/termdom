// Boxes measured beside Chromium's: each expected box is what headless Chromium
// gives for the same markup in a monospace font, in whole cells.

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

// The box of every element with an id, as "x y width height".
async function readBoxes(html: string): Promise<Record<string, string>> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 60, rows: 30}).transport,
	});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	const boxes: Record<string, string> = {};
	for (const element of dom.document.querySelectorAll("[id]")) {
		const {x, y, width, height} = element.getBoundingClientRect();
		boxes[element.id] = `${x} ${y} ${width} ${height}`;
	}
	dom.dispose();
	return boxes;
}

test("a maximum width leaves out the margins", async () => {
	expect(
		await readBoxes(
			"<div id=\"a\" style=\"max-width: 12ch; margin: 0 1ch\">hello there you all</div>" +
			"<div id=\"b\" style=\"max-width: 50%; margin: 0 0 0 3ch\">hello there you all, and all of you there</div>" +
			"<div style=\"display: flex; flex-direction: column\"><div id=\"c\" style=\"max-width: 12ch; margin: 0 3ch\">hello there you all</div></div>",
		),
	).toEqual({a: "1 0 12 2", b: "3 2 30 2", c: "3 4 12 2"});
});

test("a minimum width beats a smaller maximum", async () => {
	expect(
		await readBoxes(
			"<div id=\"a\" style=\"min-width: 50%; max-width: 4ch\">x</div>" +
			"<div id=\"b\" style=\"display: flex; min-width: 50%; max-width: 4ch\">x</div>" +
			"<div><span id=\"c\" style=\"display: inline-block; min-width: 50%; max-width: 4ch\">x</span></div>",
		),
	).toEqual({a: "0 0 30 1", b: "0 1 30 1", c: "0 2 30 1"});
});

test("an inline-block bounds a height it states", async () => {
	expect(
		await readBoxes(
			"<div><span id=\"a\" style=\"display: inline-block; height: 5lh; max-height: 2lh\">x</span></div>" +
			"<div><span id=\"b\" style=\"display: inline-block; height: 1lh; min-height: 3lh; max-height: 2lh\">x</span></div>",
		),
	).toEqual({a: "0 0 1 2", b: "0 2 1 3"});
});

test("percentages size an inline-block once", async () => {
	expect(
		await readBoxes(
			"<div><span id=\"a\" style=\"display: inline-flex; min-width: 50%\">x</span></div>" +
			"<div style=\"display: flex\"><div id=\"b\" style=\"display: inline-block; max-width: 50%\">eleven cells and some more words</div></div>" +
			"<div><span style=\"display: inline-block\"><span id=\"c\" style=\"display: inline-block; width: 50%\">abcdefgh</span></span></div>",
		),
	).toEqual({a: "0 0 30 1", b: "0 1 30 2", c: "0 3 4 1"});
});

test("width keywords size grid items", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: grid\"><div id=\"a\" style=\"width: fit-content\">abc</div><div id=\"b\" style=\"width: max-content\">abc de</div><div id=\"c\" style=\"width: min-content\">abc de</div></div>",
		),
	).toEqual({a: "0 0 3 1", b: "0 1 6 1", c: "0 2 3 2"});
});

test("width keywords size flex items along and across the line", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex; width: 20ch\"><div id=\"a\" style=\"width: min-content\">aa bbb</div><div id=\"b\" style=\"width: max-content\">cc d</div><div id=\"c\" style=\"width: fit-content\">e f</div></div>" +
			"<div style=\"display: flex; flex-direction: column; width: 20ch\"><div id=\"d\" style=\"width: min-content\">aa bbb</div><div id=\"e\" style=\"width: max-content\">cc d</div><div id=\"f\" style=\"width: fit-content\">e f</div></div>",
		),
	).toEqual({
		a: "0 0 3 2",
		b: "3 0 4 2",
		c: "7 0 3 2",
		d: "0 2 3 2",
		e: "0 4 4 1",
		f: "0 5 3 1",
	});
});

test("flex-basis takes content keywords", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex; width: 20ch\"><div id=\"a\" style=\"flex-basis: min-content\">aa bbb</div><div id=\"b\" style=\"flex-basis: max-content\">aa bbb</div><div id=\"c\" style=\"flex-basis: content; width: 2ch\">aa bbb</div></div>",
		),
	).toEqual({a: "0 0 3 2", b: "3 0 6 2", c: "9 0 6 2"});
});

test("flex factors under 1 share part of the space", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex; width: 20ch\"><div id=\"a\" style=\"flex-grow: 0.5\">aa</div></div>" +
			"<div style=\"display: flex; width: 10ch\"><div id=\"b\" style=\"flex: 0 0.5 20ch; min-width: 0\">aa</div></div>",
		),
	).toEqual({a: "0 0 11 1", b: "0 1 15 1"});
});

test("flex items shrink by their content, not their padding", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex; width: 20ch\"><div id=\"a\" style=\"flex-basis: 20ch; min-width: 0\"></div><div id=\"b\" style=\"flex-basis: 12ch; box-sizing: border-box; padding: 0 2ch; min-width: 0\"></div></div>",
		),
	).toEqual({a: "0 0 11 0", b: "11 0 9 0"});
});

test("a flex box holds its padding in too narrow a space", async () => {
	expect(
		await readBoxes(
			"<div style=\"width: 0\"><div id=\"a\" style=\"display: flex; padding: 0 2ch\">x</div></div>",
		),
	).toEqual({a: "0 0 4 1"});
});

test("auto margins keep a flex item from stretching", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex; flex-direction: column\"><div id=\"a\" style=\"margin: 0 auto\">abcd</div><div id=\"b\" style=\"margin-left: auto\">abc</div></div>" +
			"<div style=\"display: flex; height: 3lh\"><div id=\"c\" style=\"margin: auto 0\">abc</div><div id=\"d\" style=\"margin-top: auto\">abc</div></div>",
		),
	).toEqual({a: "28 0 4 1", b: "57 1 3 1", c: "0 3 3 1", d: "3 4 3 1"});
});

test("items of a wrapping row stretch to their line", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex; flex-wrap: wrap; width: 20ch; height: 4lh\"><div id=\"a\" style=\"width: 15ch\">a</div><div id=\"b\" style=\"width: 15ch\">b</div></div>",
		),
	).toEqual({a: "0 0 15 2", b: "0 2 15 2"});
});

test("start and end keep their sides where the flex axis runs backwards", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex; flex-direction: row-reverse; width: 11ch; justify-content: end\"><div id=\"a\">x</div></div>" +
			"<div style=\"display: flex; flex-direction: row-reverse; width: 11ch; justify-content: flex-end\"><div id=\"b\">x</div></div>" +
			"<div style=\"display: flex; flex-direction: row-reverse; width: 11ch; justify-content: left\"><div id=\"c\">x</div></div>" +
			"<div style=\"display: flex; flex-wrap: wrap-reverse; height: 3lh; align-items: start\"><div id=\"d\">x</div></div>" +
			"<div style=\"display: flex; flex-wrap: wrap-reverse; height: 3lh; align-items: flex-start\"><div id=\"e\">x</div></div>" +
			"<div style=\"display: flex; flex-wrap: wrap-reverse; height: 3lh\"><div id=\"f\" style=\"align-self: end\">x</div></div>",
		),
	).toEqual({
		a: "10 0 1 1",
		b: "0 1 1 1",
		c: "0 2 1 1",
		d: "0 3 1 1",
		e: "0 8 1 1",
		f: "0 11 1 1",
	});
});

test("a column no wider than its longest word fits its items to that", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex; flex-direction: column; width: min-content\"><div id=\"a\" style=\"align-self: start\">aa bb cc</div>dddddd</div>",
		),
	).toEqual({a: "0 0 6 2"});
});

test("an inline-flex item shrinks below the width it states", async () => {
	expect(
		await readBoxes(
			"<div style=\"max-width: 4ch\"><div style=\"display: flex\"><div id=\"a\" style=\"display: inline-flex; width: 21ch\">breaksome words</div></div></div>",
		),
	).toEqual({a: "0 0 9 2"});
});

test("an out-of-flow child of a flex box is placed as its only item", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex; justify-content: end; width: 20ch\"><div id=\"a\" style=\"position: absolute\">ab</div></div>" +
			"<div style=\"display: flex; justify-content: space-around; align-items: center; width: 20ch; height: 3lh\"><div id=\"b\" style=\"position: absolute\">ab</div></div>" +
			"<div style=\"display: flex; flex-direction: column; align-items: flex-end; justify-content: center; width: 20ch; height: 3lh\"><div id=\"c\" style=\"position: absolute\">ab</div></div>" +
			"<div style=\"display: flex; flex-direction: row-reverse; width: 20ch; height: 1lh\"><div id=\"d\" style=\"position: absolute\">ab</div></div>" +
			"<div><div style=\"display: inline-flex; width: 20ch; height: 3lh; justify-content: center\"><div id=\"e\" style=\"position: absolute\">ab</div></div></div>",
		),
	).toEqual({
		a: "18 0 2 1",
		b: "9 1 2 1",
		c: "18 4 2 1",
		d: "18 6 2 1",
		e: "9 7 2 1",
	});
});

test("an out-of-flow child of a grid is placed by its alignment", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: grid; width: 20ch; height: 3lh; justify-items: center; align-items: end\"><div id=\"a\" style=\"position: absolute\">ab</div></div>" +
			"<div style=\"display: grid; position: relative; width: 20ch; height: 3lh; padding: 0 1ch; justify-items: end; box-sizing: border-box\"><div id=\"b\" style=\"position: absolute\">ab</div></div>",
		),
	).toEqual({a: "9 2 2 1", b: "18 3 2 1"});
});

test("an out-of-flow block is placed on the line after the text before it", async () => {
	expect(
		await readBoxes(
			"<div>some<div id=\"a\" style=\"position: absolute\">ab</div></div>" +
			"<div>some<span id=\"b\" style=\"position: absolute\">ab</span></div>" +
			"<div>some<br><div id=\"c\" style=\"position: absolute\">ab</div>x</div>" +
			"<div><div id=\"d\" style=\"position: absolute\">ab</div>some</div>",
		),
	).toEqual({a: "0 1 2 1", b: "4 1 2 1", c: "0 3 2 1", d: "0 4 2 1"});
});

test("an out-of-flow box fits the room beside where it is placed", async () => {
	expect(
		await readBoxes(
			"<div style=\"position: relative; width: 20ch\">0123456789<span id=\"a\" style=\"position: absolute\">aaa bbb ccc ddd eee</span></div>" +
			"<div style=\"height: 2lh\"></div>" +
			"<div style=\"display: flex; position: relative; width: 10ch; height: 3lh; justify-content: end\"><span id=\"b\" style=\"position: absolute\">aaa bbb ccc ddd eee fff</span></div>",
		),
	).toEqual({a: "10 0 10 3", b: "0 3 10 3"});
});

test("a line breaks beside text that does not wrap", async () => {
	expect(
		await readBoxes(
			"<div style=\"width: 20ch\"><span style=\"white-space: nowrap\">aaaa</span>bbbb cccccccccccccc<b id=\"a\">d</b></div>" +
			"<div style=\"width: 20ch\"><span style=\"white-space: pre\">aaaa</span>bbbb<span id=\"b\" style=\"display: inline-block\">ccccccccccccccc</span></div>" +
			"<div style=\"width: 20ch; white-space: nowrap\"><i>aaa aaa</i><span style=\"white-space: normal\">bbbbbb bbb bbbbb</span><b id=\"c\">d</b></div>",
		),
	).toEqual({a: "14 1 1 1", b: "0 3 15 1", c: "5 5 1 1"});
});

test("an inline's box leaves out the pieces with no area", async () => {
	expect(
		await readBoxes(
			"<div>ab<span id=\"a\"><br>x</span></div>" +
			"<div><b id=\"b\"><i style=\"display: block\"></i></b></div>",
		),
	).toEqual({a: "0 1 1 1", b: "0 2 0 0"});
});

test("an absolute box takes percentages of the padding box", async () => {
	expect(
		await readBoxes(
			"<div style=\"position: relative; border: solid; border-width: 0 1ch; width: 22ch; box-sizing: border-box; height: 4lh\"><div id=\"a\" style=\"position: absolute; left: 50%; width: 50%; height: 50%\">x</div></div>",
		),
	).toEqual({a: "11 0 10 2"});
});

test("an absolute box fits the room its one inset leaves", async () => {
	expect(
		await readBoxes(
			"<div style=\"position: relative; width: 10ch; height: 2lh\"><div id=\"a\" style=\"position: absolute; left: 2ch\">abc def ghij</div></div>" +
			"<div style=\"position: relative; width: 10ch; height: 2lh\"><div id=\"b\" style=\"position: absolute; right: 3ch\">abc def ghij</div></div>",
		),
	).toEqual({a: "2 0 8 2", b: "0 2 7 2"});
});

test("width keywords size an absolute box", async () => {
	expect(
		await readBoxes(
			"<div style=\"position: relative; width: 10ch; height: 3lh\"><div id=\"a\" style=\"position: absolute; left: 0; right: 0; width: max-content\">abc</div><div id=\"b\" style=\"position: absolute; top: 1lh; width: min-content\">abc de</div></div>",
		),
	).toEqual({a: "0 0 3 1", b: "0 1 3 2"});
});

test("an out-of-flow box inside an inline-block is placed after the text before it", async () => {
	expect(
		await readBoxes(
			"<div>q<span style=\"display: inline-block\">abc<span id=\"a\" style=\"position: absolute\">x</span></span></div>" +
			"<div style=\"display: flex\">ab<div style=\"display: inline-flex; padding-left: 1ch\"><div id=\"b\" style=\"position: absolute\">x</div></div></div>" +
			"<style>.quoted::before { content: \"zz\" }</style><div class=\"quoted\">ab<span id=\"c\" style=\"position: absolute\">x</span></div>" +
			"<div><span style=\"padding: 0 1ch\">ab<span id=\"d\" style=\"position: absolute\">x</span></span></div>",
		),
	).toEqual({a: "4 0 1 1", b: "3 1 1 1", c: "4 2 1 1", d: "3 3 1 1"});
});

test("items wrap by their smallest size, not a zero basis", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex; flex-wrap: wrap; width: 20ch\"><div id=\"a\">a dozen cells</div><div id=\"b\" style=\"flex: 1\">unbreakable</div></div>",
		),
	).toEqual({a: "0 0 13 1", b: "0 1 20 1"});
});

test("overflowing items are justified with the gaps between them", async () => {
	expect(
		await readBoxes(
			"<div style=\"margin-left: 20ch; width: 4ch\"><div style=\"display: flex; gap: 2ch; justify-content: center\"><div id=\"a\" style=\"flex: none\">abcd</div><div id=\"b\" style=\"flex: none\">abcd</div></div></div>",
		),
	).toEqual({a: "17 0 4 1", b: "23 0 4 1"});
});

test("percentages count as auto while a width is found", async () => {
	expect(
		await readBoxes(
			"<div style=\"display: flex\"><div id=\"a\" style=\"display: grid\"><div id=\"b\" style=\"max-width: 50%\">two wordstwo</div></div></div>" +
			"<div style=\"position: absolute\"><div id=\"c\" style=\"width: 10ch; min-width: 50%\">x</div></div>",
		),
	).toEqual({a: "0 0 12 2", b: "0 0 6 2", c: "0 2 10 1"});
});

test("text on either side of an out-of-flow box is two grid items", async () => {
	expect(
		await readBoxes(
			"<div id=\"a\" style=\"display: grid\">two<div style=\"position: absolute\"></div>some<b id=\"b\">x</b></div>",
		),
	).toEqual({a: "0 0 60 3", b: "0 2 60 1"});
});

test("a column counts left and right as its start", async () => {
	for (const direction of ["column", "column-reverse"]) {
		expect(
			await readBoxes(
				`<div style="display: flex; flex-direction: ${direction}; justify-content: right; height: 4lh"><i id="a">x</i></div>`,
			),
		).toEqual({a: "0 0 60 1"});
	}
});

test("a percentage is of the width a minimum gives the inline-block", async () => {
	expect(
		await readBoxes(
			"<span style=\"display: inline-block; min-width: 10ch\"><span id=\"a\" style=\"display: inline-block; width: 50%\">aaaaaaa</span></span><br>" +
			"<span style=\"display: inline-block; min-width: 20ch\"><span id=\"b\" style=\"display: inline-block; width: 100%\">abc</span></span>",
		),
	).toEqual({a: "0 0 5 1", b: "0 1 20 1"});
});
