/**
 * CSS 2.1 §9.5 floats and §9.5.2 clear, at an 8 by 16 pixel cell. Every
 * frame under test is also laid out again from nothing and compared, so
 * each of these checks that incremental layout matches a fresh one.
 */
import {expect, test} from "@b9g/libuild/test";
import fc from "fast-check";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const CELL = {width: 8, height: 16};

const LOREM =
	"Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod " +
	"tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim " +
	"veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea " +
	"commodo consequat. Duis aute irure dolor in reprehenderit in voluptate " +
	"velit esse cillum dolore eu fugiat nulla pariatur.";

interface Page {
	dom: TermDOM;
	terminal: MockProcess;
	rect(id: string): [number, number, number, number];
	el(id: string): HTMLElement;
	rows(): string[];
	bg(x: number, y: number): number | null;
	frame(): Promise<void>;
	// The rows the same markup shows rendered fresh.
	fresh(): Promise<string[]>;
}

interface BufferCell {
	isBgDefault(): boolean;
	getBgColor(): number;
}

interface BufferLine {
	translateToString(trim: boolean): string;
	getCell(x: number): BufferCell | undefined;
}

function getLines(terminal: MockProcess, rows: number): string[] {
	const buffer = (terminal as unknown as {
		terminal: {buffer: {active: {getLine(y: number): BufferLine | undefined}}};
	}).terminal.buffer.active;
	const out: string[] = [];
	for (let y = 0; y < rows; y++) {
		out.push(buffer.getLine(y)?.translateToString(true) ?? "");
	}
	while (out.length > 0 && out[out.length - 1] === "") {
		out.pop();
	}
	return out;
}

async function render(html: string, cols = 60, rows = 30): Promise<Page> {
	const terminal = new MockProcess({cols, rows});
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: CELL,
	});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	const el = (id: string) => dom.document.getElementById(id) as HTMLElement;
	return {
		dom,
		terminal,
		el,
		rect(id) {
			const r = el(id).getBoundingClientRect();
			return [r.left, r.top, r.width, r.height];
		},
		rows() {
			return getLines(terminal, rows);
		},
		bg(x, y) {
			const buffer = (terminal as unknown as {
				terminal: {
					buffer: {active: {getLine(y: number): BufferLine | undefined}};
				};
			}).terminal.buffer.active;
			const cell = buffer.getLine(y)?.getCell(x);
			return cell === undefined || cell.isBgDefault()
				? null
				: cell.getBgColor();
		},
		async fresh() {
			const other = await render(dom.document.body.innerHTML, cols, rows);
			const lines = other.rows();
			other.dom.dispose();
			return lines;
		},
		async frame() {
			await nextFrame(dom);
		},
	};
}

function trim(rows: string[]): string[] {
	const out = rows.map((row) => row.trimEnd());
	while (out.length > 0 && out[out.length - 1] === "") {
		out.pop();
	}
	return out;
}

const BASE = "<style>body{margin:0} p{margin:0}</style>";

test("float and clear compute as declared, and an absolutely positioned box computes float: none", async () => {
	const page = await render(
		BASE +
			"<span id=a style='float:left'>a</span>" +
			"<span id=b style='float:right;position:absolute'>b</span>" +
			"<div id=c style='clear:both'>c</div>" +
			"<span id=d style='float:inline-start;clear:inline-end'>d</span>",
	);
	const style = (id: string) => page.dom.window.getComputedStyle(page.el(id));
	expect(style("a").float).toBe("left");
	expect(style("a").cssFloat).toBe("left");
	expect(style("a").display).toBe("block");
	expect(style("b").float).toBe("none");
	expect(style("c").clear).toBe("both");
	expect(style("d").float).toBe("inline-start");
	expect(style("d").clear).toBe("inline-end");
	page.el("b").style.position = "static";
	await page.frame();
	expect(style("b").float).toBe("right");
	page.dom.dispose();
});

test("a floated inline-table computes to table and a floated inline-block to block", async () => {
	const page = await render(
		BASE +
			"<span id=t style='display:inline-table;float:left'>t</span>" +
			"<span id=b style='display:inline-block;float:right'>b</span>",
	);
	const style = (id: string) => page.dom.window.getComputedStyle(page.el(id));
	expect(style("t").display).toBe("table");
	expect(style("b").display).toBe("block");
	page.dom.dispose();
});

test("the measured specimen wraps text beside a left float and puts a right float at the right", async () => {
	const page = await render(
		"<style>body{margin:0} .l{float:left;width:160px;height:64px;margin-right:16px} " +
			".r{float:right;width:160px;height:48px} p{margin:0}</style>" +
			`<div><div class=l id=fl>L</div><p id=p1>${LOREM}</p></div>` +
			"<div><div class=r id=fr>R</div><p id=p2>Short text beside a right float.</p>" +
			"<p id=p3 style='clear:both'>Cleared paragraph.</p></div>",
		105,
		49,
	);
	// Chromium: fl 0,0,160,64; p1 0,0,840,112; fr 680,112,160,48; p2 0,112;
	// p3 0,160. Heights of text differ, as Chromium's font is not one cell
	// a character: p1 is five lines here, seven there, so what follows it
	// is 32 pixels higher.
	expect(page.rect("fl")).toEqual([0, 0, 160, 64]);
	expect(page.rect("p1")).toEqual([0, 0, 840, 80]);
	expect(page.rect("fr")).toEqual([680, 80, 160, 48]);
	expect(page.rect("p2")).toEqual([0, 80, 840, 16]);
	expect(page.rect("p3")).toEqual([0, 128, 840, 16]);
	const rows = page.rows();
	expect(rows[0].startsWith("L" + " ".repeat(21) + "Lorem ipsum")).toBe(true);
	expect(rows[3].startsWith(" ".repeat(22) + "irure")).toBe(true);
	expect(rows[4]).toBe("pariatur.");
	expect(rows[5].trimEnd()).toBe(
		"Short text beside a right float." + " ".repeat(53) + "R",
	);
	expect(rows[8]).toBe("Cleared paragraph.");
	page.dom.dispose();
});

test("left floats stack beside each other and wrap below when the line runs out of room", async () => {
	const page = await render(
		BASE +
			"<style>.f{float:left;width:160px;height:32px}</style>" +
			"<div style='width:400px'>" +
			"<div class=f id=a></div><div class=f id=b></div><div class=f id=c></div>" +
			"</div>",
	);
	expect(page.rect("a")).toEqual([0, 0, 160, 32]);
	expect(page.rect("b")).toEqual([160, 0, 160, 32]);
	expect(page.rect("c")).toEqual([0, 32, 160, 32]);
	page.dom.dispose();
});

test("right floats stack from the right edge inward", async () => {
	const page = await render(
		BASE +
			"<style>.f{float:right;width:80px;height:16px}</style>" +
			"<div style='width:400px'><div class=f id=a></div><div class=f id=b></div></div>",
	);
	expect(page.rect("a")).toEqual([320, 0, 80, 16]);
	expect(page.rect("b")).toEqual([240, 0, 80, 16]);
	page.dom.dispose();
});

test("a float that does not fit beside a taller earlier float goes below the narrower part", async () => {
	const page = await render(
		BASE +
			"<div style='width:320px'>" +
			"<div id=a style='float:left;width:160px;height:64px'></div>" +
			"<div id=b style='float:left;width:80px;height:16px'></div>" +
			"<div id=c style='float:left;width:160px;height:16px'></div>" +
			"</div>",
	);
	expect(page.rect("a")).toEqual([0, 0, 160, 64]);
	expect(page.rect("b")).toEqual([160, 0, 80, 16]);
	// Rule 5 keeps it no higher than b, and beside a it has 160 pixels.
	expect(page.rect("c")).toEqual([160, 16, 160, 16]);
	page.dom.dispose();
});

test("a float is no higher than an earlier float even where there is room above", async () => {
	const page = await render(
		BASE +
			"<div style='width:400px'>" +
			"<div id=a style='float:left;width:80px;height:64px'></div>" +
			"<div id=b style='float:right;width:400px;height:16px'></div>" +
			"<div id=c style='float:right;width:80px;height:16px'></div>" +
			"</div>",
	);
	expect(page.rect("b")).toEqual([0, 64, 400, 16]);
	expect(page.rect("c")).toEqual([320, 80, 80, 16]);
	page.dom.dispose();
});

test("a float without a width shrinks to fit its content", async () => {
	const page = await render(
		BASE +
			"<div id=f style='float:left;border:1px solid'>short</div>" +
			`<div id=g style='float:right'>${LOREM}</div>`,
	);
	expect(page.rect("f")).toEqual([0, 0, 56, 48]);
	// Wider than the line, so it takes the whole container and goes below.
	expect(page.rect("g")[2]).toBe(480);
	expect(page.rect("g")[1]).toBe(48);
	page.dom.dispose();
});

test("clear moves a block below the floats on the side it names", async () => {
	const page = await render(
		BASE +
			"<div id=l style='float:left;width:80px;height:32px'></div>" +
			"<div id=r style='float:right;width:80px;height:64px'></div>" +
			"<div id=cl style='clear:left'>left</div>" +
			"<div id=cr style='clear:right'>right</div>",
	);
	expect(page.rect("cl")[1]).toBe(32);
	expect(page.rect("cr")[1]).toBe(64);
	page.dom.dispose();
});

test("clear on a float puts it below the floats it clears", async () => {
	const page = await render(
		BASE +
			"<div id=a style='float:left;width:80px;height:32px'></div>" +
			"<div id=b style='float:left;clear:left;width:80px;height:16px'></div>",
	);
	expect(page.rect("b")).toEqual([0, 32, 80, 16]);
	page.dom.dispose();
});

test("clearance replaces the collapsed margin rather than adding to it", async () => {
	const page = await render(
		BASE +
			"<div id=a style='margin-bottom:16px'>a</div>" +
			"<div id=f style='float:left;width:80px;height:64px'></div>" +
			"<div id=c style='clear:both;margin-top:16px'>c</div>",
	);
	expect(page.rect("f")[1]).toBe(32);
	expect(page.rect("c")[1]).toBe(96);
	page.dom.dispose();
});

test("an overflow:hidden parent grows to hold its floats", async () => {
	const page = await render(
		BASE +
			"<div id=p style='overflow:hidden'>" +
			"<div style='float:left;width:80px;height:64px'></div>text</div>" +
			"<div id=after>after</div>",
	);
	expect(page.rect("p")[3]).toBe(64);
	expect(page.rect("after")[1]).toBe(64);
	page.dom.dispose();
});

test("a parent that is no formatting context lets its floats hang below it into what follows", async () => {
	const page = await render(
		BASE +
			"<div id=p><div id=f style='float:left;width:80px;height:48px'></div>one</div>" +
			"<div id=after>after</div>",
	);
	expect(page.rect("p")[3]).toBe(16);
	expect(page.rect("after")[1]).toBe(16);
	const rows = page.rows();
	expect(rows[0]).toBe("          one");
	expect(rows[1]).toBe("          after");
	page.dom.dispose();
});

test("the ::after clearfix holds the floats inside the parent", async () => {
	const page = await render(
		BASE +
			"<style>.cf::after{content:'';display:table;clear:both}</style>" +
			"<div id=p class=cf>" +
			"<div style='float:left;width:80px;height:64px'></div>" +
			"<div style='float:right;width:80px;height:32px'></div></div>" +
			"<div id=after>after</div>",
	);
	expect(page.rect("p")[3]).toBe(64);
	expect(page.rect("after")[1]).toBe(64);
	page.dom.dispose();
});

test("an empty clearing div holds the floats inside the parent", async () => {
	const page = await render(
		BASE +
			"<div id=p><div style='float:left;width:80px;height:48px'></div>" +
			"<div style='clear:both'></div></div><div id=after>after</div>",
	);
	expect(page.rect("p")[3]).toBe(48);
	expect(page.rect("after")[1]).toBe(48);
	page.dom.dispose();
});

test("a paragraph taller than a float returns to the full width below it", async () => {
	const page = await render(
		BASE +
			"<div style='width:240px'><div style='float:left;width:80px;height:32px'></div>" +
			"<p id=p>aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk</p></div>",
	);
	expect(page.rows().slice(0, 4)).toEqual([
		"          aaaa bbbb cccc dddd",
		"          eeee ffff gggg hhhh",
		"iiii jjjj kkkk",
	]);
	expect(page.rect("p")[3]).toBe(48);
	page.dom.dispose();
});

test("text wraps between a left and a right float", async () => {
	const page = await render(
		BASE +
			"<div style='width:240px'>" +
			"<div style='float:left;width:48px;height:32px'></div>" +
			"<div style='float:right;width:48px;height:16px'></div>" +
			"<p>aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll</p></div>",
	);
	expect(page.rows().slice(0, 4)).toEqual([
		"      aaaa bbbb cccc",
		"      dddd eeee ffff gggg hhhh",
		"iiii jjjj kkkk llll",
	]);
	page.dom.dispose();
});

test("a float in an earlier paragraph shortens the lines of the paragraphs after it", async () => {
	const page = await render(
		BASE +
			"<div style='width:240px'><p>one<span></span></p>" +
			"<div id=f style='float:right;width:80px;height:48px'></div>" +
			"<p id=a>aaaa bbbb cccc dddd eeee</p><p id=b>ffff gggg</p></div>",
	);
	expect(page.rect("f")).toEqual([160, 16, 80, 48]);
	expect(page.rows().slice(0, 5)).toEqual([
		"one",
		"aaaa bbbb cccc dddd",
		"eeee",
		"ffff gggg",
	]);
	expect(page.rect("b")).toEqual([0, 48, 240, 16]);
	page.dom.dispose();
});

test("a word too wide for the room beside a float moves its line below the float", async () => {
	const page = await render(
		BASE +
			"<div style='width:160px'><div style='float:left;width:96px;height:32px'></div>" +
			"<p id=p>abcdefghijk xy</p></div>",
	);
	expect(page.rows().slice(0, 3)).toEqual(["", "", "abcdefghijk xy"]);
	expect(page.rect("p")[3]).toBe(48);
	page.dom.dispose();
});

test("centered text centers in the room the float leaves", async () => {
	const page = await render(
		BASE +
			"<div style='width:240px;text-align:center'>" +
			"<div style='float:left;width:80px;height:16px'></div><p>abcd</p></div>",
	);
	expect(page.rows()[0]).toBe(" ".repeat(18) + "abcd");
	page.dom.dispose();
});

test("a float met in the middle of a line goes at that line's top when it fits beside what came before", async () => {
	const page = await render(
		BASE +
			"<div style='width:240px'><p id=p>one two " +
			"<span id=f style='float:left;width:40px'>FL</span>" +
			"three four five six seven eight nine</p></div>",
	);
	expect(page.rect("f")).toEqual([0, 0, 40, 16]);
	expect(page.rows().slice(0, 2)).toEqual([
		"FL   one two three four five",
		"six seven eight nine",
	]);
	page.dom.dispose();
});

test("a second float in a paragraph goes no higher than the text the first one pushed down", async () => {
	const page = await render(
		BASE +
			"<p style='width:160px'>intro " +
			"<span id=f1 style='float:left;width:112px;height:80px'>F1</span> " +
			"<span id=w1>aaaa</span> <span id=w2>bbbb</span> <span id=w3>cccc</span> " +
			"<span id=w4>dddd</span> " +
			"<span id=f2 style='float:right;width:48px;height:16px'>F2</span> outro</p>",
	);
	expect(page.rect("w4")).toEqual([112, 64, 32, 16]);
	expect(page.rect("f2")).toEqual([112, 80, 48, 16]);
	page.dom.dispose();
});

test("a float after a line's forced break goes on the line the break opens", async () => {
	for (const [style, breaking] of [
		["", "<br>"],
		["white-space:pre", "\n"],
		["white-space:pre-line", "\n"],
	]) {
		const page = await render(
			BASE +
				`<p id=p style='${style}'>hi${breaking}` +
				"<span id=f style='float:left;width:80px;height:16px'>F</span></p>",
		);
		expect(page.rect("f")).toEqual([0, 16, 80, 16]);
		expect(page.rect("p")).toEqual([0, 0, 480, 16]);
		page.dom.dispose();
	}
});

test("a float met where the line has no room left for it goes below that line", async () => {
	const page = await render(
		BASE +
			"<div style='width:160px'><p>aaaa bbbb cccc ddd" +
			"<span id=f style='float:right;width:40px'>F</span> eeee</p></div>",
	);
	// "aaaa bbbb cccc ddd" takes 18 of 20 columns, so the float waits for
	// the next line.
	expect(page.rect("f")).toEqual([120, 16, 40, 16]);
	expect(page.rows().slice(0, 2)).toEqual([
		"aaaa bbbb cccc ddd",
		"eeee           F",
	]);
	page.dom.dispose();
});

test("an image floated inside a link in a paragraph is taken out of the line", async () => {
	const page = await render(
		BASE +
			"<div style='width:240px'><p>start <a href='#'>link " +
			"<img id=f style='float:right;width:48px;height:32px' alt=IMG>" +
			" text</a> aaaa bbbb cccc dddd eeee ffff</p></div>",
	);
	expect(page.rect("f")).toEqual([192, 0, 48, 32]);
	const rows = page.rows();
	expect(rows[0]).toBe("start link text aaaa    IMG");
	expect(rows[1]).toBe("bbbb cccc dddd eeee ffff");
	page.dom.dispose();
});

test("an overflow:hidden box beside a float is narrowed to the room left", async () => {
	const page = await render(
		BASE +
			"<div style='width:400px'>" +
			"<div id=f style='float:left;width:96px;height:48px'></div>" +
			"<div id=m style='overflow:hidden'>media body</div></div>",
	);
	expect(page.rect("m")).toEqual([96, 0, 304, 16]);
	page.dom.dispose();
});

test("a box with its own formatting context too wide for the room beside a float moves below it", async () => {
	const page = await render(
		BASE +
			"<div style='width:400px'>" +
			"<div style='float:left;width:240px;height:48px'></div>" +
			"<div id=m style='overflow:hidden;width:200px'>wide</div></div>",
	);
	expect(page.rect("m")).toEqual([0, 48, 200, 16]);
	page.dom.dispose();
});

test("a right float whose negative margin outweighs its width sits by its outer edge and takes no room", async () => {
	const page = await render(
		BASE +
			"<div style='width:240px'>" +
			"<div id=f style='float:right;width:80px;height:16px;margin-right:-160px'>R</div>" +
			"<p id=p>text</p></div>",
	);
	expect(page.rect("f")).toEqual([320, 0, 80, 16]);
	expect(page.rect("p")).toEqual([0, 0, 240, 16]);
	page.dom.dispose();
});

test("auto margins on a box beside a float share the room the float leaves", async () => {
	// Browsers centre in the band: 68 and 148 here, whole cells 64 and 144.
	for (const [side, margin, left] of [
		["right", "margin:0 auto", 64],
		["left", "margin:0 auto", 144],
		["left", "margin-left:auto", 216],
	] as const) {
		const page = await render(
			BASE +
				"<div style='width:320px'>" +
				`<div style='float:${side};width:80px;height:48px'>F</div>` +
				`<div id=box style='overflow:hidden;width:104px;height:32px;${margin}'>BOX</div></div>`,
		);
		expect(page.rect("box")).toEqual([left, 0, 104, 32]);
		page.dom.dispose();
	}
});

test("a margin on a box beside a float counts from the container's edge", async () => {
	const page = await render(
		BASE +
			"<div style='width:400px'>" +
			"<div style='float:left;width:96px;height:48px'></div>" +
			"<div id=a style='overflow:hidden;margin-left:160px'>main</div>" +
			"<div id=b style='overflow:hidden;margin-left:48px'>main</div></div>",
	);
	expect(page.rect("a")).toEqual([160, 0, 240, 16]);
	expect(page.rect("b")).toEqual([96, 16, 304, 16]);
	page.dom.dispose();
});

test("a table beside a float sits in the room left", async () => {
	const page = await render(
		BASE +
			"<div style='width:400px'>" +
			"<div style='float:right;width:96px;height:48px'></div>" +
			"<table id=t><tr><td>cell</td></tr></table></div>" +
			"<div style='width:400px'><div style='float:left;width:96px;height:48px'></div>" +
			"<table id=u><tr><td>cell</td></tr></table></div>",
	);
	const [left, top, width] = page.rect("t");
	expect([left, top]).toEqual([0, 0]);
	expect(left + width).toBeLessThanOrEqual(304);
	expect(page.rect("u").slice(0, 3)).toEqual([96, 48, width]);
	page.dom.dispose();
});

test("a block image beside a float does not overlap it", async () => {
	const page = await render(
		BASE +
			"<div style='width:400px'>" +
			"<div style='float:left;width:96px;height:48px'></div>" +
			"<canvas id=i style='display:block;width:80px;height:32px'></canvas></div>",
	);
	expect(page.rect("i")).toEqual([96, 0, 80, 32]);
	page.dom.dispose();
});

test("a Wikipedia-style right thumbnail sits at the right and a cleared heading goes below it", async () => {
	const page = await render(
		"<style>body{margin:0} p{margin:0 0 16px} " +
			".thumb.tright{float:right;clear:right;margin:0 0 16px 16px} " +
			".thumbinner{border:1px solid;padding:0 8px;width:160px} " +
			"h2{clear:both;margin:0}</style>" +
			"<div style='width:480px'>" +
			"<div class='thumb tright' id=thumb><div class=thumbinner>" +
			"<img style='width:160px;height:64px' alt=Cat><div>A cat.</div></div></div>" +
			`<p id=p>${LOREM.slice(0, 120)}</p>` +
			"<h2 id=h>Heading</h2></div>",
	);
	const [left, top, width, height] = page.rect("thumb");
	expect(left + width).toBe(480);
	expect(top).toBe(0);
	expect(page.rect("h")[1]).toBe(height + 16);
	// The paragraph's lines stop short of the thumbnail and its margin, but
	// for the space that ends each, which hangs.
	const range = page.dom.document.createRange();
	range.selectNodeContents(page.el("p"));
	const lines = [...range.getClientRects()];
	expect(lines.length).toBeGreaterThan(1);
	for (const line of lines) {
		expect(line.right).toBeLessThanOrEqual(left - 8);
	}
	page.dom.dispose();
});

test("an infobox table floated right takes its own width and text runs beside it", async () => {
	const page = await render(
		BASE +
			"<div style='width:480px'>" +
			"<table id=t style='float:right;width:160px'>" +
			"<tr><th>Kingdom</th><td>Animalia</td></tr></table>" +
			"<p id=p>aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk</p></div>" +
			"<table id=u style='width:160px'><tr><th>Kingdom</th><td>Animalia</td></tr></table>",
	);
	const [left, top, width, height] = page.rect("t");
	expect([width, height]).toEqual(page.rect("u").slice(2));
	expect([left + width, top]).toEqual([480, 0]);
	expect(page.rows()[0].startsWith("aaaa bbbb cccc dddd eeee ffff gggg ")).toBe(
		true,
	);
	expect(page.rows()[0].indexOf("┌")).toBe(left / 8);
	page.dom.dispose();
});

test("a left navigation column with a main column that has a left margin", async () => {
	const page = await render(
		BASE +
			"<div style='width:480px'>" +
			"<div id=nav style='float:left;width:120px'>Home About</div>" +
			"<div id=main style='margin-left:160px'><p>Main text here</p></div>" +
			"<div id=foot style='clear:both'>Footer</div></div>",
	);
	expect(page.rect("nav")).toEqual([0, 0, 120, 16]);
	expect(page.rect("main")).toEqual([160, 0, 320, 16]);
	expect(page.rect("foot")[1]).toBe(16);
	page.dom.dispose();
});

test("a float grid of quarter-width boxes with a clearfix", async () => {
	const page = await render(
		BASE +
			"<style>.g::after{content:'';display:block;clear:both} " +
			".c{float:left;width:25%;height:32px}</style>" +
			"<div class=g id=g style='width:480px'>" +
			"<div class=c id=c1>1</div><div class=c id=c2>2</div>" +
			"<div class=c id=c3>3</div><div class=c id=c4>4</div>" +
			"<div class=c id=c5>5</div></div><div id=after>after</div>",
	);
	expect(page.rect("c1")).toEqual([0, 0, 120, 32]);
	expect(page.rect("c4")).toEqual([360, 0, 120, 32]);
	expect(page.rect("c5")).toEqual([0, 32, 120, 32]);
	expect(page.rect("g")[3]).toBe(64);
	expect(page.rect("after")[1]).toBe(64);
	page.dom.dispose();
});

test("a quarter-width float grid in a width that is no whole number of cells leaves no gap or overlap", async () => {
	const page = await render(
		BASE +
			"<style>.c{float:left;width:25%;height:16px}</style>" +
			"<div style='width:424px'>" +
			"<div class=c id=c1></div><div class=c id=c2></div>" +
			"<div class=c id=c3></div><div class=c id=c4></div></div>",
	);
	const edges = ["c1", "c2", "c3", "c4"].map((id) => page.rect(id));
	for (const [left, top] of edges) {
		expect(top).toBe(0);
		expect(left % 8).toBe(0);
	}
	for (let i = 1; i < 4; i++) {
		expect(edges[i][0]).toBe(edges[i - 1][0] + edges[i - 1][2]);
	}
	expect(edges[3][0] + edges[3][2]).toBeLessThanOrEqual(424);
	page.dom.dispose();
});

test("a media object puts its body beside the image", async () => {
	const page = await render(
		BASE +
			"<div id=media style='overflow:hidden;width:400px'>" +
			"<img id=img style='float:left;width:64px;height:48px;margin-right:16px' alt=A>" +
			"<div id=body style='overflow:hidden'><p>Title</p><p>Body text</p></div>" +
			"</div>",
	);
	expect(page.rect("img")).toEqual([0, 0, 64, 48]);
	expect(page.rect("body")).toEqual([80, 0, 320, 32]);
	expect(page.rect("media")[3]).toBe(48);
	page.dom.dispose();
});

test("a shrink-to-fit box is as wide as its floats and the text beside them", async () => {
	const page = await render(
		BASE +
			"<div id=o style='float:left'>" +
			"<div style='float:left;width:80px;height:16px'></div>" +
			"<div style='float:left;width:80px;height:16px'></div>abcd</div>" +
			"<div id=i style='display:inline-block'>" +
			"<div style='float:right;width:40px;height:16px'></div>xy</div>",
	);
	expect(page.rect("o")[2]).toBe(192);
	expect(page.rect("i")[2]).toBe(56);
	page.dom.dispose();
});

test("clearing one side keeps the other side's floats in a shrink-to-fit width", async () => {
	const page = await render(
		BASE +
			"<div id=stf style='display:inline-block'>" +
			"<div style='float:left;width:80px;height:48px'>L</div>" +
			"<div style='float:right;width:64px;height:16px'>R1</div>" +
			"<div style='float:right;clear:right;width:64px;height:16px'>R2</div>" +
			"<p>hello world!</p></div>",
	);
	expect(page.rect("stf")[2]).toBe(240);
	expect(page.rows()[0].trimEnd()).toBe("L         hello world!R1");
	page.dom.dispose();
});

test("a table cell holds the floats inside it", async () => {
	const page = await render(
		BASE +
			"<table><tr><td id=td>" +
			"<div style='float:left;width:40px;height:48px'></div>abc</td>" +
			"<td>x</td></tr></table>" +
			"<table><tr><td id=ref><div style='width:64px;height:48px'></div></td>" +
			"<td>x</td></tr></table>",
	);
	expect(page.rect("td").slice(2)).toEqual(page.rect("ref").slice(2));
	page.dom.dispose();
});

test("a float inside a flex item floats there, though a flex item does not", async () => {
	const page = await render(
		BASE +
			"<div style='display:flex;width:400px'>" +
			"<div id=item style='float:right;width:160px'>" +
			"<div id=f style='float:right;width:40px;height:32px'></div>abc</div>" +
			"<div id=other>other</div></div>",
	);
	expect(page.rect("item")).toEqual([0, 0, 160, 32]);
	expect(page.rect("f")).toEqual([120, 0, 40, 32]);
	expect(page.rect("other")[0]).toBe(160);
	page.dom.dispose();
});

test("a float inside a grid item floats in the item", async () => {
	const page = await render(
		BASE +
			"<div style='display:grid;grid-template-columns:200px 200px'>" +
			"<div id=item><div id=f style='float:left;width:40px;height:32px'></div>abc</div>" +
			"<div>b</div></div>",
	);
	expect(page.rect("f")).toEqual([0, 0, 40, 32]);
	expect(page.rect("item")[3]).toBe(32);
	page.dom.dispose();
});

test("the scroll extent of a scroll container takes in its floats", async () => {
	const page = await render(
		BASE +
			"<div id=s style='overflow:auto;height:32px;width:200px'>" +
			"<div style='float:left;width:40px;height:96px'></div>abc</div>",
	);
	expect(page.el("s").scrollHeight).toBe(96);
	page.dom.dispose();
});

test("floats in a shadow tree lay out as in the light tree", async () => {
	const page = await render(BASE + "<div id=host style='width:240px'></div>");
	const host = page.el("host");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML =
		"<div id=f style='float:left;width:80px;height:32px'></div>" +
		"<p style='margin:0'>aaaa bbbb cccc dddd eeee</p>";
	await page.frame();
	const f = root.getElementById("f")!.getBoundingClientRect();
	expect([f.left, f.top, f.width, f.height]).toEqual([0, 0, 80, 32]);
	expect(page.rows()[0]).toBe("          aaaa bbbb cccc dddd");
	page.dom.dispose();
});

test("an inline box split around a float reports a rect for each line", async () => {
	const page = await render(
		BASE +
			"<div style='width:160px'><div style='float:left;width:80px;height:16px'></div>" +
			"<span id=s>aaaa bbbb cccc</span></div>",
	);
	const rects = [...page.el("s").getClientRects()].map((r) => [
		r.left,
		r.top,
		r.width,
		r.height,
	]);
	expect(rects).toEqual([[80, 0, 72, 16], [0, 16, 32, 16]]);
	page.dom.dispose();
});

test("an absolute box after a float takes its static position from the flow, not the float", async () => {
	const page = await render(
		BASE +
			"<div style='position:relative'>" +
			"<div style='float:left;width:80px;height:64px'>F</div>" +
			"<div id=abs style='position:absolute'>A</div><div id=inflow>inflow</div></div>",
	);
	expect(page.rect("abs")).toEqual([0, 0, 8, 16]);
	expect(page.rect("inflow")).toEqual([0, 0, 480, 16]);
	page.dom.dispose();
});

test("an absolute box on a line takes its static position from where the line starts", async () => {
	const float = "<span style='float:left;width:80px;height:32px'>F</span>";
	const abs = "<span id=abs style='position:absolute'>!</span>";
	for (const [style, content, left] of [
		["", `${float}hello ${abs}`, 120],
		["text-align:center;width:240px", `hello ${abs}`, 144],
	] as const) {
		const page = await render(
			BASE + `<p style='position:relative;${style}'>${content}</p>`,
		);
		expect(page.rect("abs")[0]).toBe(left);
		page.dom.dispose();
	}
});

test("offset geometry of a float reads where it was placed", async () => {
	const page = await render(
		BASE +
			"<div id=c style='position:relative;width:400px;padding:16px'>" +
			"<div id=f style='float:right;width:80px;height:32px'></div></div>",
	);
	const f = page.el("f");
	expect(f.offsetParent).toBe(page.el("c"));
	// The UA sizes this box by its border box: 400 wide, 368 inside.
	expect(f.offsetLeft).toBe(304);
	expect(f.offsetTop).toBe(16);
	expect(f.offsetWidth).toBe(80);
	page.dom.dispose();
});

test("a floated control or inline-block paints its content, on the screen and in the whole page", async () => {
	for (const control of [
		"<button style='float:right'><span>hide</span></button>",
		"<input type=button value=hide style='float:right'>",
		"<span style='display:inline-block;float:right'>hide</span>",
	]) {
		const page = await render(
			BASE + `<div style='width:240px'>${control}Title</div>`,
		);
		expect(page.rows()[0]).toContain("hide");
		expect(page.dom.renderANSI()).toContain("hide");
		page.dom.dispose();
	}
});

test("a floated button in a table heading, there at first or put there later, paints the whole page", async () => {
	// MediaWiki's collapsible toggle, which its script adds to a navbox.
	const style =
		"<style>.t{float:right;appearance:none;margin:0;padding:0;border:0}" +
		".t::before{content:'['}.t::after{content:']'}</style>";
	const button =
		"<button type=button class=t aria-expanded=true tabindex=0><span>hide</span></button>";
	for (const later of [true, false]) {
		const page = await render(
			BASE +
				style +
				`<table><tr><th>${later ? "" : button}<div>Title</div></th></tr>` +
				"<tr><td>cell</td></tr></table>",
		);
		page.dom.renderANSI();
		if (later) {
			page.dom.document.querySelector("th")!.insertAdjacentHTML(
				"afterbegin",
				button,
			);
			await page.frame();
		}
		const whole = page.dom.renderANSI();
		expect(whole).toContain("hide");
		expect(whole).toContain("cell");
		page.dom.dispose();
	}
});

test("a point over a float hits the float, not the block whose box runs under it", async () => {
	const page = await render(
		BASE +
			"<div id=wrap><div id=f style='float:left;width:80px;height:48px'>F</div></div>" +
			"<p id=p style='background:#00f'>aaaa bbbb cccc dddd eeee</p>",
	);
	expect(page.dom.document.elementFromPoint(8, 24)).toBe(page.el("f"));
	expect(page.dom.document.elementFromPoint(200, 8)).toBe(page.el("p"));
	page.dom.dispose();
});

test("a float in a layer that is no formatting context takes the point over the blocks beside it", async () => {
	for (const layer of [
		"position:relative;z-index:1",
		"position:relative",
		"clip-path:inset(0 0 0 40px)",
	]) {
		const page = await render(
			BASE +
				`<div style='${layer}'>` +
				"<div id=f style='float:left;width:80px;height:32px'>F</div>" +
				"<div id=under style='height:32px'>UNDER</div></div>",
		);
		expect(page.dom.document.elementFromPoint(48, 8)).toBe(page.el("f"));
		expect(page.dom.document.elementFromPoint(120, 8)).toBe(page.el("under"));
		page.dom.dispose();
	}
});

test("a float a clip-path hides takes no point", async () => {
	const page = await render(
		BASE +
			"<div style='clip-path:inset(50%)'>" +
			"<a id=skip style='float:left;width:80px;height:32px'>Skip</a></div>" +
			"<div id=nav style='height:32px'>Nav</div>",
	);
	expect(page.rows()[0].trimEnd()).toBe("          Nav");
	expect(page.dom.document.elementFromPoint(16, 8)).toBe(page.el("nav"));
	page.dom.dispose();
});

test("a point over a float in a scrolled box hits the float", async () => {
	const page = await render(
		BASE +
			"<div id=scroller style='overflow:auto;width:200px;height:48px'>" +
			"<div style='height:96px'>spacer</div><div>" +
			"<div id=f style='float:left;width:80px;height:32px'>FLOAT</div>" +
			"<div id=under style='height:32px'>UNDER</div></div>" +
			"<div style='height:96px'>tail</div></div>",
	);
	page.el("scroller").scrollTop = 96;
	await page.frame();
	expect(page.rect("f")).toEqual([0, 0, 80, 32]);
	expect(page.dom.document.elementFromPoint(16, 8)).toBe(page.el("f"));
	expect(page.dom.document.elementFromPoint(120, 8)).toBe(page.el("under"));
	page.dom.dispose();
});

test("a float paints over the background of a later block it overhangs", async () => {
	const page = await render(
		BASE +
			"<div><div style='float:left;width:80px;height:32px;background:#f00'>F</div></div>" +
			"<p style='background:#00f'>text</p>",
	);
	expect(page.bg(0, 0)).toBe(0xff0000);
	expect(page.bg(20, 0)).toBe(0x0000ff);
	expect(page.rows()[0].trimEnd()).toBe("F         text");
	page.dom.dispose();
});

test("the caret moves along the lines that wrap beside a float", async () => {
	const page = await render(
		BASE +
			"<div style='width:160px'><div style='float:left;width:80px;height:16px'></div>" +
			"<p id=p>aaaa bbbb cccc</p></div>",
	);
	const text = page.el("p").firstChild as Text;
	const range = page.dom.document.createRange();
	range.setStart(text, 5);
	range.setEnd(text, 5);
	const before = range.getBoundingClientRect();
	expect([before.left, before.top]).toEqual([120, 0]);
	range.setStart(text, 10);
	range.setEnd(text, 10);
	const after = range.getBoundingClientRect();
	expect([after.left, after.top]).toEqual([0, 16]);
	const position = page.dom.document.caretPositionFromPoint(88, 8);
	expect(position?.offsetNode).toBe(text);
	expect(position?.offset).toBe(1);
	page.dom.dispose();
});

test("adding, resizing and removing a float rewraps the text after it as a fresh page would", async () => {
	const page = await render(
		BASE +
			"<div id=c style='width:240px'><p id=p1>one</p>" +
			`<p id=p2>${LOREM.slice(0, 100)}</p><p id=p3>after</p></div>`,
	);
	const float = page.dom.document.createElement("div");
	float.id = "f";
	float.style.cssText = "float:left;width:80px;height:32px";
	page.el("p2").before(float);
	await page.frame();
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	expect(page.rows()[1].startsWith("          ")).toBe(true);
	float.style.height = "64px";
	await page.frame();
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	float.style.cssFloat = "right";
	await page.frame();
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	float.style.cssFloat = "none";
	await page.frame();
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	float.style.cssFloat = "left";
	await page.frame();
	float.remove();
	await page.frame();
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	expect(page.rows()[1].startsWith("Lorem")).toBe(true);
	page.dom.dispose();
});

test("editing text beside a float and toggling clear give the fresh page's layout", async () => {
	const page = await render(
		BASE +
			"<div style='width:240px'><div id=f style='float:right;width:80px;height:48px'></div>" +
			"<p id=p>aaaa bbbb cccc</p><p id=q>dddd</p></div>",
	);
	const text = page.el("p").firstChild as Text;
	text.data += " eeee ffff gggg hhhh iiii jjjj";
	await page.frame();
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	page.el("q").style.clear = "right";
	await page.frame();
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	expect(page.rect("q")[1]).toBe(48);
	text.data = "short";
	await page.frame();
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	page.el("q").style.clear = "";
	await page.frame();
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	page.dom.dispose();
});

test("a float moved by a change above it repaints the rows it left", async () => {
	const page = await render(
		BASE +
			"<div style='width:240px'><p id=top>top</p>" +
			"<div style='float:left;width:80px;height:32px;background:#f00'>F</div>" +
			"<p>aaaa bbbb cccc dddd eeee ffff gggg</p></div>",
	);
	page.el("top").textContent = "top top top top top top top top top top top";
	await page.frame();
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	expect(page.bg(0, 1)).toBe(null);
	expect(page.bg(0, 2)).toBe(0xff0000);
	page.dom.dispose();
});

test("a block between inline runs that starts or stops floating regroups the runs as a fresh page would", async () => {
	for (const wrap of [false, true]) {
		const inner =
			"<span>before </span><div id=d style='width:48px'>FLOAT</div><span>after</span>";
		const page = await render(
			BASE +
				`<div style='width:240px'>${wrap ? `<span>${inner}</span>` : inner}</div>`,
		);
		page.el("d").style.cssFloat = "left";
		await page.frame();
		expect(trim(page.rows())).toEqual(["FLOAT before after"]);
		expect(trim(page.rows())).toEqual(trim(await page.fresh()));
		page.el("d").style.cssFloat = "none";
		await page.frame();
		expect(trim(page.rows())).toEqual(["before", "FLOAT", "after"]);
		expect(trim(page.rows())).toEqual(trim(await page.fresh()));
		page.dom.dispose();
	}
});

test("the first float in a context, deep in a box of fixed height, grows the context as a fresh page would", async () => {
	const page = await render(
		BASE +
			"<div id=bfc style='overflow:hidden;width:240px'>" +
			"<div style='height:16px'><div><div id=f style='width:80px;height:64px'>F</div></div></div>" +
			"<p id=p>Lorem ipsum dolor sit amet consectetur adipiscing elit</p></div>",
	);
	page.el("f").style.cssFloat = "left";
	await page.frame();
	expect(page.rect("bfc")).toEqual([0, 0, 240, 64]);
	expect(page.rect("p")).toEqual([0, 16, 240, 48]);
	expect(trim(page.rows())).toEqual(trim(await page.fresh()));
	page.dom.dispose();
});

test("a float narrower than half a cell takes no room and one of half a cell takes a whole one", async () => {
	const page = await render(
		BASE +
			"<div style='width:160px'>" +
			"<div id=a style='float:left;width:3px;height:16px'></div>" +
			"<p>abc</p></div>" +
			"<div style='width:160px'>" +
			"<div id=b style='float:left;width:4px;height:16px'></div>" +
			"<p>abc</p></div>" +
			"<div style='width:160px'>" +
			"<div id=z style='float:left;width:0;height:0'></div>" +
			"<p>abc</p></div>",
	);
	expect(page.rows().slice(0, 3)).toEqual(["abc", " abc", "abc"]);
	page.dom.dispose();
});

test("float on a flex item and on an absolutely positioned box is ignored", async () => {
	const page = await render(
		BASE +
			"<div style='display:flex;width:400px'><div id=a style='float:right;width:80px'>a</div>" +
			"<div>b</div></div>" +
			"<div style='position:relative;height:32px'>" +
			"<div id=b style='position:absolute;left:0;top:0;float:right;width:80px'>b</div></div>",
	);
	expect(page.rect("a")[0]).toBe(0);
	expect(page.rect("b")[0]).toBe(0);
	page.dom.dispose();
});

test("float: inline-start and inline-end follow the containing block's direction", async () => {
	const page = await render(
		BASE +
			"<div style='width:400px' dir=rtl>" +
			"<div id=s style='float:inline-start;width:80px;height:16px'></div>" +
			"<div id=e style='float:inline-end;width:80px;height:16px'></div></div>",
	);
	expect(page.rect("s")[0]).toBe(320);
	expect(page.rect("e")[0]).toBe(0);
	page.dom.dispose();
});

// Ported from web-platform-tests at the revision scripts/wpt-ref.ts pins.
// The suite has no runner that compares a layout reftest against its
// reference in cells, so each test's markup is kept with its lengths
// scaled to whole cells (10 pixels across to 8, 10 down to 16, an inch
// to 10 columns or 2 rows) and the geometry its assertion describes,
// worked out from CSS 2.1 §9.5, is asserted instead.
type Rect = [number, number, number, number];

function port(
	file: string,
	html: string,
	expected: Record<string, Partial<Record<0 | 1 | 2 | 3, number>> | Rect>,
	cols = 80,
): void {
	test(`ported from WPT css/CSS2/${file}`, async () => {
		const page = await render(BASE + html, cols, 40);
		for (const [id, want] of Object.entries(expected)) {
			const got = page.rect(id);
			for (const [index, value] of Object.entries(want)) {
				expect([id, index, got[Number(index)]]).toEqual([id, index, value]);
			}
		}
		page.dom.dispose();
	});
}

const SQUARE = "height:32px;width:80px";

port(
	"floats-clear/clear-001.xht",
	`<div style='width:400px'><div id=a style='${SQUARE};float:left'></div>` +
		`<div id=b style='${SQUARE};clear:left'></div></div>`,
	{a: [0, 0, 80, 32], b: [0, 32, 80, 32]},
);

port(
	"floats-clear/clear-002.xht",
	`<div style='width:400px'><div id=a style='${SQUARE};float:right'></div>` +
		`<div id=b style='${SQUARE};float:right;clear:right'></div></div>`,
	{a: [320, 0, 80, 32], b: [320, 32, 80, 32]},
);

port(
	"floats-clear/clear-003.xht",
	"<div style='width:160px'>" +
		`<div id=a style='${SQUARE};float:left'></div>` +
		"<div id=b style='width:80px;height:48px;float:right'></div>" +
		`<div id=c style='${SQUARE};clear:both'></div></div>`,
	{a: [0, 0], b: [80, 0], c: [0, 48, 80, 32]},
);

port(
	"floats-clear/clear-004.xht",
	`<div><div id=a style='${SQUARE};float:left'></div>` +
		`<div id=b style='${SQUARE};clear:none'></div></div>`,
	{a: [0, 0], b: [0, 0, 80, 32]},
);

port(
	"floats-clear/clear-005.xht",
	`<div style='clear:left;width:400px'><div id=a style='${SQUARE};float:left'></div>` +
		`<div id=b style='${SQUARE};clear:inherit'></div></div>`,
	{b: [0, 32]},
);

port(
	"floats-clear/clear-float-001.xht",
	`<div id=a style='${SQUARE}'></div>` +
		"<div id=b style='height:32px;width:160px;clear:both'>" +
		`<div id=c style='${SQUARE};float:right'></div></div>`,
	{b: [0, 32, 160, 32], c: [80, 32, 80, 32]},
);

port(
	"floats-clear/clear-float-002.xht",
	"<div style='height:64px;width:160px'>" +
		`<div id=a style='${SQUARE};float:right'></div>` +
		`<div id=b style='${SQUARE};float:right;clear:right;margin-top:-32px'></div></div>`,
	{a: [80, 0], b: [80, 0, 80, 32]},
);

port(
	"floats-clear/clear-float-003.xht",
	"<div style='height:64px;width:160px'>" +
		`<div id=a style='${SQUARE};float:right'></div>` +
		"<div style='margin:32px 0'></div>" +
		`<div id=b style='${SQUARE};float:right;clear:right;margin-top:-32px'></div></div>`,
	// The empty box's margins collapse through the container's top, floats
	// being out of flow, so both floats are a margin down, and the second
	// covers the first.
	{a: [80, 32], b: [80, 32, 80, 32]},
);

port(
	"floats-clear/clear-float-004.xht",
	`<div><span id=a style='${SQUARE};float:left'></span>` +
		`<span id=b style='${SQUARE};float:left;clear:left'></span></div>`,
	{a: [0, 0, 80, 32], b: [0, 32, 80, 32]},
);

port(
	"floats-clear/clear-float-005.xht",
	`<div style='width:160px'><span id=a style='${SQUARE};float:right'></span>` +
		`<span id=b style='${SQUARE};float:right;clear:right'></span></div>`,
	{a: [80, 0], b: [80, 32]},
);

port(
	"floats-clear/clear-float-006.xht",
	`<div style='width:240px'><span id=a style='${SQUARE};float:right'></span>` +
		`<span id=b style='${SQUARE};float:left'></span>` +
		`<span id=c style='${SQUARE};float:left;clear:both'></span></div>`,
	{a: [160, 0], b: [0, 0], c: [0, 32]},
);

port(
	"floats-clear/clear-float-007.xht",
	`<div><span id=a style='${SQUARE};float:left;clear:left'></span>` +
		`<span id=b style='${SQUARE};float:left'></span></div>`,
	{a: [0, 0], b: [80, 0]},
);

port(
	"floats-clear/clear-float-008.xht",
	`<div style='width:160px'><span id=a style='${SQUARE};float:right;clear:right'></span>` +
		`<span id=b style='${SQUARE};float:right'></span></div>`,
	{a: [80, 0], b: [0, 0]},
);

// The hypothetical position is already below the float: no clearance.
port(
	"floats-clear/clear-clearance-calculation-001.xht",
	"<div style='width:80px'>" +
		"<div id=a style='height:16px;margin-bottom:16px'></div>" +
		"<div id=f style='float:left;width:80px;height:16px'></div>" +
		"<div id=c style='clear:left;margin-top:64px;height:16px'></div></div>",
	{f: [0, 32], c: [0, 80]},
);

// The hypothetical position is above the float's bottom: the border edge
// goes to the float's bottom.
port(
	"floats-clear/clear-clearance-calculation-002.xht",
	"<div style='width:80px'>" +
		"<div style='height:16px;margin-bottom:64px'></div>" +
		"<div id=f style='float:left;width:80px;height:32px'></div>" +
		"<div id=c style='clear:left;margin-top:48px;height:16px'></div></div>",
	{f: [0, 80], c: [0, 112]},
);

// An empty cleared box needs no clearance, and its margins collapse
// through it.
port(
	"floats-clear/clear-clearance-calculation-003.xht",
	"<div style='width:80px'>" +
		"<div style='height:16px;margin-bottom:16px'></div>" +
		"<div id=f style='float:left;width:80px;height:16px'></div>" +
		"<div style='clear:left;margin-top:64px;margin-bottom:80px'></div>" +
		"<div id=d style='height:16px'></div></div>",
	{f: [0, 32], d: [0, 96]},
);

port(
	"floats-clear/clear-clearance-calculation-004.xht",
	"<p style='height:16px;margin:0 0 16px'></p>" +
		"<p id=f style='float:left;height:32px;margin:0'></p>" +
		"<p id=c style='clear:left;height:64px;margin:48px 0 0'></p>",
	{f: [0, 32], c: [0, 64]},
);

port(
	"floats-clear/clear-clearance-calculation-005.xht",
	"<p style='height:16px;margin:0 0 96px'></p>" +
		"<p id=f style='float:left;width:160px;height:96px;margin:0'></p>" +
		"<p id=c style='height:96px;margin:80px 0 0'></p>",
	{f: [0, 112], c: [0, 112]},
);

port(
	"floats/floats-placement-001.html",
	"<div style='width:80px;height:160px;line-height:0;position:relative'>" +
		"<div id=z style='float:left;width:16px'></div>" +
		"<div id=r style='float:right;width:24px;height:80px'></div>" +
		"<div id=c style='float:right;clear:right;width:80px;height:80px'></div>" +
		"<div id=i style='display:inline-block;width:40px;height:80px'></div></div>",
	{r: [56, 0, 24, 80], c: [0, 80, 80, 80], i: [0, 0, 40, 80]},
);

port(
	"floats/floats-placement-003.html",
	"<div style='width:80px;height:160px;line-height:0;position:relative'>" +
		"<div style='float:left;width:16px;height:32px'></div>" +
		"<div style='height:48px'></div>" +
		"<div id=r1 style='float:right;width:32px;height:32px'></div>" +
		"<div id=r2 style='float:right;clear:right;width:40px;height:80px'></div>" +
		"<div id=l style='float:left;width:40px;height:80px'></div>" +
		"<span id=i style='display:inline-block;width:32px;height:32px'></span></div>",
	{
		r1: [48, 48, 32, 32],
		r2: [40, 80, 40, 80],
		l: [0, 80, 40, 80],
		i: [0, 48, 32, 32],
	},
);

port(
	"floats/floats-placement-004.html",
	"<div id=o style='width:80px;display:flow-root;line-height:0'>" +
		"<div id=l style='width:80px;height:80px;float:left'></div>" +
		"<div id=r style='width:80px;height:16px;float:right'></div>" +
		"<div id=i style='display:inline-block;width:80px;height:64px'></div></div>",
	{l: [0, 0], r: [0, 80], i: [0, 96], o: [0, 0, 80, 160]},
);

const SPAN = "display:inline-block;vertical-align:bottom";

for (const side of ["left", "right"]) {
	const at = side === "left" ? 80 : 0;
	port(
		`floats/floats-wrap-bfc-001-${side}-overflow.xht`,
		"<div style='width:240px'>" +
			`<div style='float:${side};width:80px;height:160px'></div>` +
			"<div id=b style='overflow:hidden'>" +
			`<span style='${SPAN};width:120px;height:80px'></span></div></div>`,
		{b: [at, 0, 160, 80]},
	);
	port(
		`floats/floats-wrap-bfc-002-${side}-overflow.xht`,
		"<div style='width:240px'>" +
			`<div style='float:${side};width:80px;height:160px'></div>` +
			"<div id=b style='overflow:hidden'>" +
			`<span style='${SPAN};width:120px;height:80px'></span> ` +
			`<span style='${SPAN};width:120px;height:80px'></span></div></div>`,
		{b: [at, 0, 160, 160]},
	);
	// Too wide content leaves an auto-width box beside the float, and it
	// clips what overflows.
	port(
		`floats/floats-wrap-bfc-003-${side}-overflow.xht`,
		"<div style='width:240px'>" +
			`<div style='float:${side};width:80px;height:160px'></div>` +
			"<div id=b style='overflow:hidden'>" +
			`<span style='${SPAN};width:200px;height:80px'></span></div></div>`,
		{b: [at, 0, 160, 80]},
	);
	port(
		`floats/floats-wrap-bfc-001-${side}-table.xht`,
		"<div style='width:240px'>" +
			`<div style='float:${side};width:80px;height:160px'></div>` +
			"<table id=b><tr><td>" +
			`<span style='${SPAN};width:120px;height:80px'></span></td></tr></table></div>`,
		{b: {0: at, 1: 0}},
	);
	// A table cannot shrink below its content, so it goes below the float.
	port(
		`floats/floats-wrap-bfc-003-${side}-table.xht`,
		"<div style='width:240px'>" +
			`<div style='float:${side};width:80px;height:160px'></div>` +
			"<table id=b><tr><td>" +
			`<span style='${SPAN};width:200px;height:80px'></span></td></tr></table></div>`,
		{b: {0: 0, 1: 160}},
	);
	port(
		`floats/floats-wrap-bfc-005.xht, a 50% wide box beside a 200px ${side} float`,
		"<div style='width:240px'>" +
			`<div style='float:${side};width:160px;height:32px'></div>` +
			"<div id=b style='overflow:hidden;width:50%;height:32px'>50%</div></div>",
		{b: [0, 32, 120, 32]},
	);
}

// Two floats of different heights: the table is placed where both its
// width and its height fit, below the shorter float.
for (const [first, second, left] of [
	["left", "left", 80],
	["left", "right", 80],
	["right", "left", 0],
	["right", "right", 0],
] as const) {
	port(
		`floats/floats-wrap-bfc-004.xht, a ${first} float then a ${second} float`,
		"<div style='width:240px'>" +
			`<div style='float:${first};width:80px;height:64px'></div>` +
			`<div style='float:${second};width:80px;height:16px'></div>` +
			"<div id=b style='overflow:hidden;width:120px;height:16px'></div></div>",
		{b: [left, 16, 120, 16]},
	);
}

for (const side of ["l", "r"]) {
	const float = side === "l" ? "left" : "right";
	port(
		`floats/floats-wrap-top-below-inline-001${side}.xht`,
		`<div style='width:320px;text-align:${float}'>` +
			`<div id=a style='float:${float};clear:${float};width:40px;height:128px'></div>` +
			`<div id=b style='float:${float};clear:${float};width:80px;height:128px'></div>` +
			"<span id=s1 style='display:inline-block;vertical-align:top;width:160px;height:80px'></span>" +
			"<span id=s2 style='display:inline-block;vertical-align:top;width:160px;height:80px'></span></div>",
		side === "l" ? {s1: [40, 0], s2: [80, 80]} : {s1: [120, 0], s2: [80, 80]},
	);
}

port(
	"floats/floats-wrap-top-below-bfc-002l.xht",
	"<div style='width:320px'>" +
		"<div style='float:left;width:120px;height:128px'></div>" +
		"<div style='float:right;width:240px;height:128px'></div>" +
		"<span id=a style='display:block;overflow:hidden;width:160px;height:80px'></span>" +
		"<span id=b style='display:block;overflow:hidden;width:160px;height:80px'></span></div>",
	{a: [120, 0], b: [0, 256]},
);

// css2 §9.5.1 rules 3 and 7 against floats outside the containing block.
port(
	"floats/floats-rule3-outside-left-001.xht",
	"<div style='float:left;width:400px;height:800px'>" +
		"<div style='float:right;width:40px;height:480px'></div>" +
		"<div style='margin-right:80px'>" +
		"<div id=f style='float:left;width:336px;height:16px'></div></div></div>",
	{f: [0, 0]},
);

port(
	"floats/floats-rule3-outside-right-001.xht",
	"<div style='float:left;width:400px;height:800px'>" +
		"<div style='float:left;width:40px;height:480px'></div>" +
		"<div style='margin-left:80px'>" +
		"<div id=f style='float:right;width:336px;height:16px'></div></div></div>",
	{f: [64, 0]},
);

port(
	"floats/floats-rule7-outside-left-001.xht",
	"<div style='float:left;width:400px;height:800px'>" +
		"<div style='float:left;width:40px;height:480px'></div>" +
		"<div style='margin-left:80px'>" +
		"<div id=f style='float:left;width:336px;height:16px'></div></div></div>",
	{f: [80, 480]},
);

port(
	"floats/floats-rule7-outside-right-001.xht",
	"<div style='float:left;width:400px;height:800px'>" +
		"<div style='float:right;width:40px;height:480px'></div>" +
		"<div style='margin-right:80px'>" +
		"<div id=f style='float:right;width:336px;height:16px'></div></div></div>",
	{f: [-16, 480]},
);

port(
	"floats-clear/floats-036.xht",
	"<div style='width:480px'><span id=a>Filler Text</span> " +
		"<span id=b style='float:left'>Filler Text</span></div>",
	{a: [88, 0], b: [0, 0]},
);

// Random float layouts: floats of either side, width and height, some
// clearing, between paragraphs of random length, in a container that
// roots a formatting context. Each frame is also checked against a layout
// from nothing, and one float is changed after the first.
interface FloatSpec {
	kind: "float";
	side: "left" | "right";
	width: number;
	height: number;
	clear: string;
	// A float of each display holds its content in a run of its own.
	display: string;
}

interface TextSpec {
	kind: "text";
	words: number;
	clear: string;
	inline: boolean;
	float: {at: number; side: string; width: number; height: number} | null;
}

const CLEARS = ["none", "none", "left", "right", "both"];

const floatSpec = fc.record({
	kind: fc.constant("float" as const),
	side: fc.constantFrom("left" as const, "right" as const),
	width: fc.integer({min: 0, max: 12}),
	height: fc.integer({min: 0, max: 4}),
	clear: fc.constantFrom(...CLEARS),
	display: fc.constantFrom("block", "inline-block", "inline-flex"),
});

const textSpec = fc.record({
	kind: fc.constant("text" as const),
	words: fc.integer({min: 0, max: 24}),
	clear: fc.constantFrom(...CLEARS),
	inline: fc.boolean(),
	float: fc.option(
		fc.record({
			at: fc.integer({min: 0, max: 24}),
			side: fc.constantFrom("left", "right"),
			width: fc.integer({min: 0, max: 8}),
			height: fc.integer({min: 0, max: 3}),
		}),
	),
});

const WORDS = ["a", "bb", "ccc", "dddd", "eeeee"];

function buildFloatPage(
	columns: number,
	items: Array<FloatSpec | TextSpec>,
): string {
	let html = `<div id=root style='overflow:hidden;width:${columns * 8}px'>`;
	let floats = 0;
	let texts = 0;
	for (const item of items) {
		if (item.kind === "float") {
			html +=
				`<div id=f${floats++} class=float data-side=${item.side} ` +
				`style='float:${item.side};clear:${item.clear};display:${item.display};` +
				`width:${Math.min(item.width, columns) * 8}px;height:${item.height * 16}px'>` +
				"<span>x</span></div>";
		} else {
			const list = Array.from({length: item.words}, (_, index) => WORDS[(index *
				7 + item.words) % WORDS.length]);
			if (item.float !== null) {
				const {at, side, width, height} = item.float;
				list.splice(
					Math.min(at, list.length),
					0,
					`<b id=f${floats++} class=float data-side=${side} ` +
						`style='float:${side};width:${Math.min(width, columns) * 8}px;` +
						`height:${height * 16}px'></b>`,
				);
			}
			const words = list.join(" ");
			const tag = item.inline ? "span" : "p";
			html +=
				`<div id=t${texts++} class=text style='clear:${item.clear}'>` +
				`<${tag}>${words}</${tag}></div>`;
		}
	}
	return html + "</div>";
}

function overlaps(a: DOMRect, b: DOMRect): boolean {
	return a.left < b.right &&
		b.left < a.right &&
		a.top < b.bottom &&
		b.top < a.bottom;
}

function rowsOverlap(a: DOMRect, b: DOMRect): boolean {
	return a.top < b.bottom && b.top < a.bottom;
}

function checkFloatInvariants(document: Document): void {
	const root = document.getElementById("root")!.getBoundingClientRect();
	const floats = [...document.querySelectorAll(".float")] as HTMLElement[];
	const rects = floats.map((float) => float.getBoundingClientRect());
	const sides = floats.map((float) => float.dataset.side);
	for (let i = 0; i < rects.length; i++) {
		// A formatting context's root holds its floats.
		expect(rects[i].bottom).toBeLessThanOrEqual(root.bottom);
		for (let j = 0; j < i; j++) {
			// Rule 5: no float is higher than one before it.
			expect(rects[i].top).toBeGreaterThanOrEqual(rects[j].top);
			if (rects[i].width === 0 || rects[j].width === 0) {
				continue;
			}
			if (rects[i].height === 0 || rects[j].height === 0) {
				continue;
			}
			expect(overlaps(rects[i], rects[j])).toBe(false);
			if (sides[i] !== sides[j] && rowsOverlap(rects[i], rects[j])) {
				const left = sides[i] === "left" ? rects[i] : rects[j];
				const right = sides[i] === "left" ? rects[j] : rects[i];
				expect(left.right).toBeLessThanOrEqual(right.left);
			}
		}
	}
	// Every line sits in the room the floats beside it leave, but for the
	// space that ends it, which hangs.
	for (const text of document.querySelectorAll(".text p, .text span")) {
		for (const node of text.childNodes) {
			if (node.nodeType !== node.TEXT_NODE) {
				continue;
			}
			const range = document.createRange();
			range.selectNodeContents(node);
			for (const line of range.getClientRects()) {
				if (line.width === 0) {
					continue;
				}
				for (let i = 0; i < rects.length; i++) {
					if (rects[i].width === 0 || !rowsOverlap(line, rects[i])) {
						continue;
					}
					if (sides[i] === "left") {
						expect(line.left).toBeGreaterThanOrEqual(rects[i].right);
					} else {
						expect(line.right).toBeLessThanOrEqual(rects[i].left + 8);
					}
				}
			}
		}
	}
	// A float is no higher than the top of the block before it ends.
	const children = [...document.getElementById("root")!.children];
	let previousBottom = root.top;
	for (const child of children) {
		const rect = child.getBoundingClientRect();
		if (child.classList.contains("float")) {
			expect(rect.top).toBeGreaterThanOrEqual(previousBottom);
		} else if (rect.height > 0) {
			previousBottom = rect.bottom;
		}
	}
}

test("random float layouts keep floats apart, lines beside them clear of them, and the context around them all", async () => {
	let runs = 0;
	await fc.assert(fc.asyncProperty(
		fc.integer({min: 10, max: 40}),
		fc.array(fc.oneof(floatSpec, textSpec), {minLength: 1, maxLength: 10}),
		fc.nat(),
		async (columns, items, change) => {
			runs++;
			const page = await render(buildFloatPage(columns, items), 50, 60);
			try {
				checkFloatInvariants(page.dom.document);
				page.dom.renderANSI();
				const floats =
					page.dom.document.querySelectorAll<HTMLElement>(".float");
				if (floats.length > 0) {
					const float = floats[change % floats.length];
					float.style.height = `${(change % 5) * 16}px`;
					float.style.cssFloat = change % 2 === 0 ? "left" : "right";
					float.dataset.side = float.style.cssFloat;
					await page.frame();
					checkFloatInvariants(page.dom.document);
					page.dom.renderANSI();
				}
			} finally {
				page.dom.dispose();
			}
		},
	), {numRuns: 150});
	expect(runs).toBeGreaterThanOrEqual(150);
});

// The flex item a zero-height float stretches to no height still paints
// the line it overflows with, so a frame repainting its rows paints it.
test("a frame repainting a float's rows paints the text its flex item of no height overflows with", async () => {
	const page = await render(
		`${BASE}<div id=root style='overflow:hidden;width:184px'>` +
			"<div style='clear:both'><span>bb dddd a ccc eeeee bb dddd a ccc eeeee bb " +
			"<b style='float:left;width:40px;height:48px'></b></span></div>" +
			"<div id=f1 style='float:left;clear:right;display:inline-flex;width:80px;height:32px'>" +
			"<span>x</span></div></div>",
	);
	page.el("f1").style.height = "0px";
	await page.frame();
	expect(page.rows()).toEqual(await page.fresh());
	expect(page.rows()[2][5]).toBe("x");
	page.dom.dispose();
});

// A box whose height or width comes only from a minimum aligns its
// content within what it came to. Each floated box is compared with the
// same box absolutely positioned, which is sized the same way.
const KID = "<span id=\"kid\" style=\"display:block;width:16px;height:16px\">x</span>";
const ALIGN = "align-items:center;justify-content:center;justify-items:center";
const MINIMUM = "min-height:44px;min-width:44px";

async function childOffset(
	style: string,
): Promise<{box: [number, number]; kid: [number, number, number, number]}> {
	const page = await render(
		`${BASE}<div style="width:320px;position:relative;min-height:64px">` +
		`<a id="box" style="${style};${ALIGN}">${KID}</a>text</div>`,
	);
	const box = page.rect("box");
	const kid = page.rect("kid");
	page.dom.dispose();
	return {
		box: [box[2], box[3]],
		kid: [kid[0] - box[0], kid[1] - box[1], kid[2], kid[3]],
	};
}

for (const [name, style, expected] of [
	["A: inline-flex with a minimum", `display:inline-flex;${MINIMUM}`, [16, 16]],
	["B: flex with a minimum", `display:flex;${MINIMUM}`, [16, 16]],
	[
		"C: inline-flex with a height",
		"display:inline-flex;height:48px;min-width:44px",
		[16, 16],
	],
	[
		"E: border-box with a border",
		`display:inline-flex;box-sizing:border-box;border:1px solid transparent;${MINIMUM}`,
		[16, 16],
	],
	[
		"a column flex with a minimum",
		`display:flex;flex-direction:column;${MINIMUM}`,
		[16, 16],
	],
	["a grid with a minimum", `display:grid;${MINIMUM}`, [16, 16]],
	["a table with a minimum", `display:table;${MINIMUM}`, [0, 0]],
	["a block with a minimum", `display:block;${MINIMUM}`, [0, 0]],
] as const) {
	test(`a floated box centers its child as the same box absolutely positioned does: ${name}`, async () => {
		const floated = await childOffset(`float:right;${style}`);
		// Blockified by hand: this branch's base sizes an absolute
		// inline-flex box with a height wrongly, which main has since fixed.
		const absolute = await childOffset(
			`position:absolute;right:0;${style.replace("inline-flex", "flex")}`,
		);
		expect(floated).toEqual(absolute);
		expect(floated.box).toEqual([48, 48]);
		expect(floated.kid).toEqual([...expected, 16, 16]);
	});
}

test("D: a flex or grid box in flow aligns within its minimum too", async () => {
	for (const display of ["inline-flex", "flex", "grid"]) {
		const {kid} = await childOffset(`display:${display};min-height:44px`);
		expect(`${display} ${kid[1]}`).toBe(`${display} 16`);
	}
});

test("a wrapping flex box with a minimum keeps its lines' own heights", async () => {
	const page = await render(
		`${BASE}<div id="box" style="display:flex;flex-wrap:wrap;align-content:flex-start;` +
		"align-items:center;width:32px;min-height:96px\">" +
		"<span id=\"one\" style=\"width:32px;height:16px\">a</span>" +
		"<span id=\"two\" style=\"width:32px;height:16px\">b</span></div>",
	);
	expect(page.rect("one")[1]).toBe(0);
	expect(page.rect("two")[1]).toBe(16);
	page.dom.dispose();
});

// Each float of a run broke the run again to find where the next was met,
// and each break read every line and every float: a paragraph of n floats
// cost n cubed. Four times the floats now cost a few times as long.
test(
	"a run of many floats lays out in time that grows no faster than its length squared",
	async () => {
		const shapes: Array<(n: number) => string> = [
			(n) =>
				`<p>${"word <span style=float:left;width:1ch>f</span>".repeat(n)}</p>`,
			(n) =>
				`<div style=display:inline-block>${"<span style=float:left>x</span>w ".repeat(n)}</div>`,
		];
		const time = async (html: string): Promise<number> => {
			const dom = new TermDOM({
				transport: new MockProcess({cols: 80, rows: 24}).transport,
			});
			const start = performance.now();
			dom.document.body.innerHTML = html;
			await nextFrame(dom);
			const elapsed = performance.now() - start;
			dom.dispose();
			return elapsed;
		};
		for (const shape of shapes) {
			await time(shape(100));
			const small = await time(shape(200));
			const large = await time(shape(800));
			expect(large).toBeLessThan(small * 16 + 200);
		}
	},
	120000,
);

// A row's trailing blanks are written or left unwritten depending on what
// it showed before.
function trimEnds(rows: string[]): string[] {
	const trimmed = rows.map((row) => row.trimEnd());
	while (trimmed.at(-1) === "") {
		trimmed.pop();
	}
	return trimmed;
}

function shown(page: Page): string[] {
	return trimEnds(page.rows());
}

// Neither float the text meets ends below the block's top, so the floats
// beside the block are the same before and after.
for (
	const [name, clear, change] of [
		["beside", "none", (short: HTMLElement) => (short.style.width = "20ch")],
		["cleared by", "left", (short: HTMLElement) => (short.style.height = "0")],
	] as Array<[string, string, (short: HTMLElement) => void]>
) {
	test(`text pulled above its block follows a float it is ${name}`, async () => {
		const page = await render(
			"<style>p{margin:0}</style>" +
				"<div id=short style='float:left;width:10ch;height:16px'></div>" +
				"<div style='float:right;width:5ch;height:128px'></div>" +
				"<p>top</p>" +
				"<div style='padding-top:32px'>" +
				`<p style='margin-top:-48px;clear:${clear}'>pulled up</p></div>`,
		);
		const before = shown(page);
		change(page.el("short"));
		await page.frame();
		expect(shown(page)).not.toEqual(before);
		expect(shown(page)).toEqual(trimEnds(await page.fresh()));
	});
}

test("a block beside a float follows it as it moves, grows and leaves", async () => {
	const page = await render(
		"<style>p{margin:0}</style><p id=above>above</p>" +
			"<div id=float style='float:left;width:10ch;height:64px'></div>" +
			`<div><p>${LOREM}</p></div>`,
		40,
	);
	const float = page.el("float");
	for (
		const change of [
			() => (page.el("above").innerHTML = "above<br>and more"),
			() => (float.style.width = "14ch"),
			() => (float.style.height = "32px"),
			() => (float.style.cssFloat = "right"),
			() => float.remove(),
		]
	) {
		const before = shown(page);
		change();
		await page.frame();
		expect(shown(page)).not.toEqual(before);
		expect(shown(page)).toEqual(trimEnds(await page.fresh()));
	}
});

test("floats beside and inside an inline box are placed in order", async () => {
	const float = "style='float:left;width:3ch;height:16px'";
	const page = await render(
		`one <i id=a ${float}>A</i> two ` +
			`<span id=s><i id=b ${float}>B</i> three</span>` +
			` <i id=c ${float}>C</i>`,
	);
	expect(page.rect("a")).toEqual([0, 0, 24, 16]);
	expect(page.rect("b")).toEqual([24, 0, 24, 16]);
	expect(page.rect("c")).toEqual([48, 0, 24, 16]);
	expect(page.rows()).toEqual(["A  B  C  one two three"]);

	page.el("s").prepend(page.el("c"));
	await page.frame();
	expect(page.rect("c")).toEqual([24, 0, 24, 16]);
	expect(shown(page)).toEqual(trimEnds(await page.fresh()));
});

test("a float after a line break starts on the line it opens", async () => {
	const page = await render(
		"one<br> <i id=a style='float:right;width:3ch;height:16px'>A</i>" +
			" <i id=b style='float:left;width:3ch;height:16px'>B</i> two",
		20,
	);
	expect(page.rect("a")).toEqual([136, 16, 24, 16]);
	expect(page.rect("b")).toEqual([0, 16, 24, 16]);
	expect(page.rows()).toEqual(["one", "B  two           A"]);
});
