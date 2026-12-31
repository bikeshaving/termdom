/**
 * Boxes that keep a size they were measured at must lay out after a change
 * as they do on a page that starts with it.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

async function open(html: string): Promise<TermDOM> {
	const proc = new MockProcess({cols: 40, rows: 14});
	const dom = new TermDOM({transport: proc.transport});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	return dom;
}

function readBoxes(dom: TermDOM): string[] {
	return [...dom.document.body.querySelectorAll("*")].map((element) => {
		const {x, y, width, height} = element.getBoundingClientRect();
		return `${element.localName} ${x},${y} ${width}x${height}`;
	});
}

async function expectAsFresh(html: string, style: string): Promise<string[]> {
	const changed = await open(html);
	const before = readBoxes(changed);
	changed.document.getElementById("t")!.setAttribute("style", style);
	await nextFrame(changed);
	const fresh = await open(changed.document.body.innerHTML);
	const boxes = readBoxes(changed);
	expect(boxes).toEqual(readBoxes(fresh));
	changed.dispose();
	fresh.dispose();
	return boxes.filter((box, index) => box !== before[index]);
}

test("shrink-to-fit text takes the same width wherever its box was before", async () => {
	const moved = await expectAsFresh(
		"<div style=\"display:flex\">&lt;<div>日本 word longer xx 日本</div>" +
		"<div style=\"flex:1\">word longer</div><div style=\"display:flex;" +
		"flex-direction:column;align-items:flex-start\">" +
		"<button id=\"t\">word xx axx longer 日本</button></div></div>",
		"display:inline-flex",
	);
	expect(moved).toEqual(["button 23,0 16x2"]);
});

test("margins that escape a box come with the size it was measured at", async () => {
	await expectAsFresh(
		"<div style=\"display:flex;align-items:flex-start\"><div style=\"" +
		"display:flex;flex-direction:column;flex-wrap:wrap;max-height:4px\">" +
		"<div><div><div id=\"t\" style=\"margin-bottom:1px\">aaaaaaaaaa</div>" +
		"</div><div>bb</div></div><div style=\"width:5px\">c<br>d</div></div>" +
		"<div>next</div></div>",
		"margin-bottom:10%",
	);
});

for (
	const [display, width, style, moved] of [
		["block", "40px", "line-height:2", ["div 0,0 40x2", "p 0,0 40x2"]],
		["flex", "40px", "line-height:2", ["div 0,0 40x2", "p 0,0 40x2"]],
		["block", "fit-content", "white-space:pre", ["div 0,0 8x1", "p 0,0 8x1"]],
	] as const
) {
	test(`a ${display} ::before is measured again under ${style}`, async () => {
		expect(
			await expectAsFresh(
				`<style>p::before{content:"a      b";display:${display}}</style>` +
				`<div id="t" style="width:${width}"><p style="margin:0"></p></div>`,
				`width:${width};${style}`,
			),
		).toEqual([...moved]);
	});
}

test("a block in an inline-block has no box once it is display: contents", async () => {
	const dom = await open(
		"<span style=\"display:inline-block\"><b id=\"t\" style=\"" +
		"display:block\">long words</b></span><p id=\"next\"></p>",
	);
	dom.document.getElementById("next")!.remove();
	const block = dom.document.getElementById("t")!;
	block.style.display = "contents";
	await nextFrame(dom);
	expect(block.getClientRects().length).toBe(0);
	dom.dispose();
});

test("a centered box at a half cell stays where it is as its text changes", async () => {
	const dom = await open(
		"<div style=\"display:flex;flex-direction:column;align-items:center\">" +
		"<button id=\"box\" style=\"margin-left:2.5px\"><div id=\"t\">0</div>" +
		"word word word word word word word word word</button></div>",
	);
	const {document} = dom;
	const places = new Set<string>();
	for (let count = 1; count < 6; count++) {
		document.getElementById("t")!.textContent = String(count);
		await nextFrame(dom);
		const {x, width} = document.getElementById("box")!.getBoundingClientRect();
		places.add(`${x} ${width}`);
	}
	expect([...places]).toEqual(["3 37"]);
	dom.dispose();
});

test("the root closes up when the body leaves the flow", async () => {
	for (const style of ["position:absolute", "position:fixed;top:1lh"]) {
		const changed = await open("one");
		readBoxes(changed);
		changed.document.body.setAttribute("style", style);
		const fresh = await open("one");
		fresh.document.body.setAttribute("style", style);
		for (const {document} of [changed, fresh]) {
			expect(document.documentElement.getBoundingClientRect().height).toBe(0);
		}
		changed.dispose();
		fresh.dispose();
	}
});

test("absolute boxes in a grid follow it as what is beside them changes", async () => {
	const grid = (style: string) =>
		"<main style=\"display:grid;position:relative;" +
		"grid-template-columns:auto auto;justify-content:start\">" +
		`<p style="margin:0"><b id=t style="${style}">one</b></p><p>two</p>` +
		"<i style=\"position:absolute;right:0;bottom:0\">a</i>" +
		"<i style=\"position:absolute;grid-column:2;left:0\">b</i></main>";
	// The first keeps the size of the tracks, and the second does not.
	for (const style of ["color:red", "padding:0 3ch;display:block"]) {
		const changed = await open(grid(""));
		readBoxes(changed);
		changed.document.getElementById("t")!.setAttribute("style", style);
		const fresh = await open(grid(style));
		expect(readBoxes(changed)).toEqual(readBoxes(fresh));
		changed.dispose();
		fresh.dispose();
	}
});
