/**
 * An absolute box inside a positioned inline-level box (CSS 2 §10.1):
 * the inline-level box is its containing block, not the viewport.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.ts";

async function render(
	html: string,
): Promise<{dom: TermDOM; proc: MockProcess; rect: (id: string) => string}> {
	const proc = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: proc.transport});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	const rect = (id: string) => {
		const box = dom.document.getElementById(id)!.getBoundingClientRect();
		return `${box.x},${box.y} ${box.width}x${box.height}`;
	};
	return {dom, proc, rect};
}

const FILL = "position:absolute;left:0;right:0;top:0;bottom:0";
const CELL = "position:absolute;left:1px;top:1px;width:1px;height:1px";

test("an absolute box fills a positioned inline-block, not the viewport", async () => {
	const {dom, rect} = await render(
		"<p style=\"margin:0\">top</p><div>" +
		"<span><span id=\"cb\" style=\"display:inline-block;position:relative;" +
		`width:10px;height:2px;line-height:0"><a id="abs" style="display:block;${FILL}">` +
		"<span id=\"icon\" style=\"display:block;height:100%\"></span></a></span></span>" +
		"</div><div style=\"height:30px\"></div>",
	);
	expect(rect("cb")).toBe("0,1 10x2");
	expect(rect("abs")).toBe("0,1 10x2");
	expect(rect("icon")).toBe("0,1 10x2");
	dom.dispose();
});

test("insets count from a positioned inline-block's padding box where its line put it", async () => {
	const {dom, rect} = await render(
		"<div style=\"text-align:center\">ab<span id=\"cb\" style=\"" +
		"display:inline-block;position:relative;width:10px;height:4px;" +
		"border:1px solid\">" +
		"<i id=\"corner\" style=\"position:absolute;right:0;bottom:0;width:1px;height:1px\"></i>" +
		`<i id="fill" style="${FILL}"></i></span></div>`,
	);
	expect(rect("cb")).toBe("16,0 10x4");
	expect(rect("corner")).toBe("24,2 1x1");
	expect(rect("fill")).toBe("17,1 8x2");
	dom.dispose();
});

test("an absolute box hangs from a positioned inline-block holding a block, or an inline-flex", async () => {
	for (const [display, content] of [
		["inline-block", "<div>blk</div>"],
		["inline-flex", ""],
	]) {
		const {dom, rect} = await render(
			`<div>abcd<span id="cb" style="display:${display};position:relative;` +
			`width:10px;height:3px">${content}<i id="abs" style="${CELL}">x</i></span></div>`,
		);
		expect(`${display} ${rect("abs")}`).toBe(`${display} 5,1 1x1`);
		dom.dispose();
	}
});

test("an absolute box takes the bounding box of a positioned inline's boxes", async () => {
	const one = await render(
		`<div>ab<span id="cb" style="position:relative">text<i id="abs" style="${FILL}"></i></span></div>`,
	);
	expect(one.rect("abs")).toBe("2,0 4x1");
	one.dom.dispose();

	// The first box ends the line and the last starts the next.
	const two = await render(
		"<div style=\"width:8px\">abc <span id=\"cb\" style=\"position:relative\">" +
		`defg hijk<i id="abs" style="${FILL}"></i></span></div>`,
	);
	expect(two.rect("abs")).toBe("0,0 8x2");
	two.dom.dispose();

	const empty = await render(
		`<div>ab<span style="position:relative"><i id="abs" style="${CELL}"></i></span>cd</div>`,
	);
	expect(empty.rect("abs")).toBe("3,1 1x1");
	empty.dom.dispose();
});

// The rows below the box were the absolute box's, so a press there went
// to it, and a drag from there selected to wherever it sat in the
// document.
test("a point outside a positioned inline-block misses the absolute box in it, for elementFromPoint and a press alike", async () => {
	const {dom, proc} = await render(
		"<p id=\"above\" style=\"margin:0\">above</p>" +
		"<div><span style=\"display:inline-block;position:relative;width:10px;height:1px\">" +
		`<a id="abs" style="${FILL}">play</a></span></div>` +
		"<p id=\"below\" style=\"margin:0\">below</p>",
	);
	const {document} = dom;
	expect(document.elementFromPoint(1, 0)?.id).toBe("above");
	expect(document.elementFromPoint(1, 1)?.id).toBe("abs");
	expect(document.elementFromPoint(1, 2)?.id).toBe("below");
	const pressed: string[] = [];
	document.addEventListener("mousedown", (event) => {
		pressed.push((event.target as Element).id);
	});
	for (const row of [1, 2, 3]) {
		(proc.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
			"data",
			Buffer.from(`\x1b[<0;2;${row}M\x1b[<0;2;${row}m`),
		);
		await inputDispatched();
	}
	expect(pressed).toEqual(["above", "abs", "below"]);
	dom.dispose();
});

test("an absolute box follows a positioned inline-block its line moves", async () => {
	const {dom, rect} = await render(
		"<div><b id=\"before\">ab</b><span style=\"display:inline-block;" +
		`position:relative;width:4px;height:2px"><i id="abs" style="${CELL}"></i></span></div>`,
	);
	expect(rect("abs")).toBe("3,1 1x1");
	dom.document.getElementById("before")!.textContent = "abcdef";
	await nextFrame(dom);
	expect(rect("abs")).toBe("7,1 1x1");
	dom.document.getElementById("before")!.style.display = "block";
	await nextFrame(dom);
	expect(rect("abs")).toBe("1,2 1x1");
	dom.dispose();
});

// An audio player as MediaWiki's scripts build it, in a flex item.
const PLAYER_CSS =
	".player{display:inline-block;position:relative;line-height:0;height:2px}" +
	".play{display:block;position:absolute;left:0;right:0;top:0;bottom:0}" +
	".icon{display:block;height:100%;width:100%;background:rgb(255,0,0)}" +
	".label{display:inline-block;line-height:1;position:absolute;right:1px;top:0}";
const PLAYER =
	"<span id=\"wrap\"><span id=\"player\" class=\"player\" style=\"width:12px\">" +
	"<audio preload=\"none\" style=\"width:12px\"></audio>" +
	"<a id=\"play\" class=\"play\" href=\"#\" role=\"button\"><span id=\"icon\" class=\"icon\"></span></a>" +
	"<span id=\"label\" class=\"label\">0:02</span></span></span>";

for (const late of [false, true]) {
	test(`a player's overlay covers the player and no more, ${late ? "built after the first frame" : "parsed with the page"}`, async () => {
		const proc = new MockProcess({cols: 40, rows: 8});
		const dom = new TermDOM({transport: proc.transport, colorDepth: "rgb"});
		const {document} = dom;
		document.head.innerHTML = `<style>${PLAYER_CSS}</style>`;
		document.body.innerHTML =
			"<p style=\"margin:0\">intro</p><div style=\"display:flex\"><div style=\"flex:1\">" +
			`<div id="host">${late ? "<span><audio></audio></span>" : PLAYER}</div>` +
			"</div></div><p style=\"margin:0\">after</p><p style=\"margin:0\">more</p>";
		await nextFrame(dom);
		if (late) {
			document.querySelector("#host > span")!.outerHTML = PLAYER;
			await nextFrame(dom);
		}
		const rect = (id: string) => {
			const box = document.getElementById(id)!.getBoundingClientRect();
			return `${box.x},${box.y} ${box.width}x${box.height}`;
		};
		expect(rect("player")).toBe("0,1 12x2");
		expect(rect("play")).toBe("0,1 12x2");
		expect(rect("icon")).toBe("0,1 12x2");
		expect(rect("label")).toBe("7,1 4x1");
		// The wrapper's box is on the line's text row, as wide as the player.
		expect(rect("wrap")).toBe("0,2 12x1");
		const cell = (row: number, col: number) =>
			(proc as unknown as {
				terminal: {
					buffer: {active: {getLine(row: number): {getCell(col: number): {
						getBgColor(): number;
						getChars(): string;
					};};};};
				};
			}).terminal.buffer.active.getLine(row).getCell(col);
		expect(cell(1, 0).getBgColor()).toBe(0xff0000);
		expect(cell(2, 11).getBgColor()).toBe(0xff0000);
		expect(cell(0, 0).getChars()).toBe("i");
		expect(cell(3, 0).getChars()).toBe("a");
		expect(cell(3, 0).getBgColor()).not.toBe(0xff0000);
		expect(cell(1, 12).getBgColor()).not.toBe(0xff0000);
		expect(document.elementFromPoint(3, 3)?.textContent).toBe("after");
		dom.dispose();
	});
}

test("an inline holding only empty inline-blocks has a client rect on each line they sit on", async () => {
	const {dom} = await render(
		"<div style=\"width:10px;text-align:right\"><span id=\"wrap\">" +
		"<span style=\"display:inline-block;width:6px;height:1px\"></span>" +
		"<span style=\"display:inline-block;width:6px;height:1px\"></span></span></div>",
	);
	const rects = [...dom.document.getElementById("wrap")!.getClientRects()]
		.map((rect) => `${rect.x},${rect.y} ${rect.width}x${rect.height}`);
	expect(rects).toEqual(["4,0 6x1", "4,1 6x1"]);
	dom.dispose();
});

test("a positioned atomic inline blockified as a flex or grid item contains the absolute boxes in it", async () => {
	for (const outer of ["flex", "grid"]) {
		for (const display of [
			"inline-flex",
			"inline-block",
			"inline-grid",
			"flex",
		]) {
			const {dom} = await render(
				"<div style=\"height:3px\"></div>" +
				`<form style="display:${outer};flex-direction:column;margin-left:6px;width:20px;padding:1px">` +
				`<section id="s" style="display:${display};flex-direction:column;position:relative;width:100%">` +
				"<label id=\"l\" style=\"position:absolute;top:1px;left:2px\">Email</label>" +
				"<span style=\"display:flex\"><input style=\"width:10px;height:3px;box-sizing:border-box\"></span>" +
				"</section><button>Go</button></form>",
			);
			const section = dom.document.getElementById("s")!.getBoundingClientRect();
			const label = dom.document.getElementById("l")!.getBoundingClientRect();
			expect(
				`${outer} ${display} ${label.x - section.x},${label.y - section.y}`,
			)
				.toBe(`${outer} ${display} 2,1`);
			dom.dispose();
		}
	}
});

test("a blockified positioned inline-flex contains its absolute boxes from inside its border", async () => {
	const {dom} = await render(
		"<div style=\"display:flex;margin-left:3px\">" +
		"<section id=\"s\" style=\"display:inline-flex;position:relative;width:12px;height:5px;border:1px solid;padding:2px\">" +
		"<i id=\"l\" style=\"position:absolute;top:1px;left:2px;width:1px;height:1px\"></i>" +
		"<i id=\"r\" style=\"position:absolute;right:0;bottom:0;width:1px;height:1px\"></i>" +
		"</section></div>",
	);
	const at = (id: string) => {
		const section = dom.document.getElementById("s")!.getBoundingClientRect();
		const box = dom.document.getElementById(id)!.getBoundingClientRect();
		return `${box.x - section.x},${box.y - section.y}`;
	};
	const section = dom.document.getElementById("s")!;
	expect(at("l")).toBe(`${section.clientLeft + 2},${section.clientTop + 1}`);
	expect(at("r")).toBe(
		`${section.clientLeft + section.clientWidth - 1},${section.clientTop + section.clientHeight - 1}`,
	);
	dom.dispose();
});

test("an absolute box in an inline-block in an inline keeps its block content", async () => {
	const {dom, proc} = await render(
		"<i>a<div style=\"display: inline-block\">" +
		"<b style=\"position: absolute; top: 1lh\"><p>inside</p></b>" +
		"<p>x</p></div></i>",
	);
	expect(proc.getScreenContents()).toContain("inside");
	dom.dispose();
});

test("an absolute box built before the ancestor that contains it hangs from it", async () => {
	const {dom, rect} = await render(
		"<div>top</div><div id=\"host\"><div style=\"position: relative\"><b><p></p>" +
		"<div id=\"inner\" style=\"display: inline-block\">" +
		"<i id=\"abs\" style=\"position: absolute; top: 1lh\">x</i><div></div>" +
		"</div></b></div></div>",
	);
	const {document} = dom;
	expect(rect("abs")).toBe("0,2 1x1");
	const host = document.getElementById("host")!.attachShadow({mode: "open"});
	await nextFrame(dom);
	host.innerHTML = "<slot></slot>";
	document.getElementById("inner")!.attachShadow({mode: "open"}).innerHTML =
		"<slot></slot>";
	await nextFrame(dom);
	expect(rect("abs")).toBe("0,2 1x1");
	dom.dispose();
});

test("a positioned inline flex item places what it holds on the first layout", async () => {
	const {dom, rect} = await render(
		"<div style=\"display:flex\"><span style=\"position:relative;height:4px;" +
		"width:10px\">x<b id=\"abs\" style=\"position:absolute;top:50%;right:0\">" +
		"ab</b></span></div>",
	);
	expect(rect("abs")).toBe("8,2 2x1");
	dom.dispose();
});

test("a positioned flex item that grows moves what it holds with it", async () => {
	const {dom, rect} = await render(
		"<div style=\"display:flex\"><span id=\"item\" style=\"position:relative;" +
		"width:10px\">x<b id=\"abs\" style=\"position:absolute;top:0;right:0\">" +
		"ab</b></span></div>",
	);
	dom.document.getElementById("item")!.style.width = "20px";
	expect(rect("abs")).toBe("18,0 2x1");
	dom.dispose();
});

test("an inline that turns into a positioned block contains what it holds", async () => {
	const {dom, rect} = await render(
		"word<span id=\"cb\"><div><b id=\"abs\" style=\"position:absolute;" +
		"bottom:0;right:0\">ab</b></div></span>",
	);
	dom.document.getElementById("cb")!.setAttribute(
		"style",
		"position:relative;display:block;width:10px;height:3px",
	);
	await nextFrame(dom);
	expect(rect("abs")).toBe("8,3 2x1");
	dom.dispose();
});

test("a box with generated content that becomes positioned contains what it holds", async () => {
	const {dom, rect} = await render(
		"<style>#cb::before { content: \"<\" }</style>word<div id=\"cb\" style=\"" +
		"width:10px;height:3px\"><b id=\"abs\" style=\"position:absolute;" +
		"bottom:0;right:0\">ab</b></div>",
	);
	dom.document.getElementById("cb")!.style.position = "relative";
	await nextFrame(dom);
	expect(rect("abs")).toBe("8,3 2x1");
	dom.dispose();
});

test("a flex box of generated content alone keeps it when its container moves", async () => {
	const {dom, proc} = await render(
		"<style>#gen::before { content: \"made\" }</style><div id=\"outer\" style=\"" +
		"position:absolute\"><div style=\"position:absolute\"><div id=\"gen\" " +
		"style=\"display:flex\"></div></div></div>",
	);
	expect(proc.getScreenContents()).toContain("made");
	dom.document.getElementById("outer")!.style.position = "";
	await nextFrame(dom);
	expect(proc.getScreenContents()).toContain("made");
	dom.dispose();
});

test("a hidden element has no offsetParent and no scroll size", async () => {
	const {dom} = await render(
		"<div id=\"box\" style=\"border:1px solid\"><b id=\"inner\">x</b></div>",
	);
	const box = dom.document.getElementById("box")!;
	const inner = dom.document.getElementById("inner")!;
	expect(inner.offsetParent).toBe(dom.document.body);
	box.style.display = "none";
	await nextFrame(dom);
	expect(box.offsetParent).toBe(null);
	expect(inner.offsetParent).toBe(null);
	expect([box.scrollWidth, box.scrollHeight]).toEqual([0, 0]);
	dom.dispose();
});

test("a hidden box shown as a positioned grid keeps the absolute box in it", async () => {
	const {dom, rect} = await render(
		"word<div id=\"cb\" style=\"display:none\"><div><b id=\"abs\" style=\"" +
		"position:absolute\">ab</b><p id=\"p\"></p></div></div>",
	);
	dom.document.getElementById("p")!.style.marginTop = "-1px";
	dom.document.getElementById("cb")!.setAttribute(
		"style",
		"position:relative;display:grid",
	);
	await nextFrame(dom);
	expect(rect("abs")).toBe("0,1 2x1");
	dom.dispose();
});

test("text in a shrunk flex item breaks for where the item landed", async () => {
	const {dom, rect} = await render(
		"<section style=\"display:flex\">\u65e5\u672c \u65e5\u672c longer" +
		"<section><b id=\"float\" style=\"float:left\">longer longer xxxxxx</b>" +
		"</section>xx xx</section>",
	);
	expect(rect("float")).toBe("16,0 19x2");
	dom.dispose();
});

test("a box that becomes positioned contains an absolute box in an inline in it", async () => {
	const {dom, rect} = await render(
		"<div id=\"cb\" style=\"height:3px\"><div><span>x<b id=\"abs\" style=\"" +
		"position:absolute;bottom:0\">ab</b></span></div></div>",
	);
	expect(rect("abs")).toBe("1,9 2x1");
	dom.document.getElementById("cb")!.style.position = "relative";
	expect(rect("abs")).toBe("1,2 2x1");
	dom.dispose();
});
