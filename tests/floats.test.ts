/**
 * CSS 2.1 §9.5 floats and §9.5.2 clear, at an 8 by 16 pixel cell. Every
 * frame under test is also laid out again from nothing and compared, so
 * each of these checks that incremental layout matches a fresh one.
 */
import {expect, test} from "@b9g/libuild/test";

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
	frame(): Promise<void>;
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
			const buffer = (terminal as unknown as {
				terminal: {
					buffer: {
						active: {
							getLine(y: number): {translateToString(trim: boolean): string} |
								undefined;
						};
					};
				};
			}).terminal.buffer.active;
			const out: string[] = [];
			for (let y = 0; y < rows; y++) {
				out.push(buffer.getLine(y)?.translateToString(true) ?? "");
			}
			while (out.length > 0 && out[out.length - 1] === "") {
				out.pop();
			}
			return out;
		},
		async frame() {
			await nextFrame(dom);
		},
	};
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
