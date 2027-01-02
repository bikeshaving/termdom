/**
 * The cellSize option: what one terminal cell measures in CSS pixels.
 * Pages write and read CSS pixels; layout places boxes on whole cells.
 * At the default unit size the two are the same number.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM, type TermDOMOptions} from "../src/index.ts";
import {queryCellPixels} from "../src/internal/exchange.ts";
import {_} from "../src/internal/slots.ts";
import {
	inputDispatched,
	MockProcess,
	nextFrame,
	scriptReplies,
} from "./test-utils.js";

const EIGHT_BY_SIXTEEN = {width: 8, height: 16};

function make(
	cellSize: TermDOMOptions["cellSize"],
	cols = 60,
	rows = 20,
): {terminal: MockProcess; dom: TermDOM} {
	const terminal = new MockProcess({cols, rows});
	return {
		terminal,
		dom: new TermDOM({
			transport: terminal.transport,
			colorDepth: "rgb",
			cellSize,
		}),
	};
}

test("the default unit cell is one CSS pixel each way", () => {
	const {dom} = make(undefined);
	expect(dom.window.innerWidth).toBe(60);
	expect(dom.window.innerHeight).toBe(20);
	expect(dom.window.getComputedStyle(dom.document.documentElement).fontSize)
		.toBe("1px");
	dom.dispose();
});

test("an 8 by 16 cell is 8 by 16 CSS pixels", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {window, document} = dom;
	expect(window.innerWidth).toBe(480);
	expect(window.innerHeight).toBe(320);
	// A line of text is one row, so the initial font is a row tall.
	expect(window.getComputedStyle(document.documentElement).fontSize).toBe(
		"16px",
	);
	document.body.innerHTML =
		"<div id=\"box\" style=\"width: 240px; padding: 16px 8px; " +
		"border: 1px solid\">x</div>";
	const box = document.getElementById("box")!;
	// 30 columns, and a row of border, a row of padding and a line each way.
	expect(box.getBoundingClientRect().width).toBe(240);
	expect(box.getBoundingClientRect().height).toBe(80);
	expect(box.offsetWidth).toBe(240);
	expect(box.clientWidth).toBe(224);
	// What the page wrote reads back as written.
	expect(window.getComputedStyle(box).paddingTop).toBe("16px");
	expect(window.getComputedStyle(box).width).toBe("240px");
	dom.dispose();
});

test("lengths round to the nearest cell, and a border is at least one", () => {
	const {dom} = make({width: 10, height: 20});
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"a\" style=\"width: 34px; height: 29px\"></div>" +
		"<div id=\"b\" style=\"width: 50px; border-left: 1px solid\"></div>";
	const a = document.getElementById("a")!.getBoundingClientRect();
	expect([a.width, a.height]).toEqual([30, 20]);
	expect(document.getElementById("b")!.clientLeft).toBe(10);
	dom.dispose();
});

test("where a positioned box is put does not change its size", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN, 100, 40);
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"box\" style=\"position: absolute; left: 0; width: 300px\">" +
		"<div style=\"padding: 20px\">one</div>" +
		"<div style=\"margin-top: 12px\">two</div>" +
		"<div id=\"last\" style=\"padding-bottom: 24px\">three</div></div>";
	const box = document.getElementById("box")!;
	const last = document.getElementById("last")!;
	const sizes = new Set<string>();
	for (const top of [0, 4, 8, 12, 16, 150, 184, 200]) {
		box.style.top = `${top}px`;
		for (const left of [0, 4, 9]) {
			box.style.left = `${left}px`;
			const rect = box.getBoundingClientRect();
			sizes.add(`${rect.width}x${rect.height} ${last.offsetHeight}`);
		}
	}
	expect([...sizes]).toEqual(["304x128 48"]);

	// Nor does a transform that moves it by part of a cell.
	box.style.top = "50%";
	box.style.transform = "translateY(-50%)";
	expect(box.getBoundingClientRect().height).toBe(128);
	dom.dispose();
});

test("em follows the font, ch the cell, and vw the viewport", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"em\" style=\"width: 2em\"></div>" +
		"<div id=\"ch\" style=\"width: 3ch\"></div>" +
		"<div id=\"vw\" style=\"width: 50vw\"></div>";
	const width = (id: string) =>
		document.getElementById(id)!.getBoundingClientRect().width;
	expect(width("em")).toBe(32);
	expect(width("ch")).toBe(24);
	expect(width("vw")).toBe(240);
	dom.dispose();
});

test("media queries compare CSS pixels", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {window} = dom;
	expect(window.matchMedia("(max-width: 600px)").matches).toBe(true);
	expect(window.matchMedia("(max-width: 400px)").matches).toBe(false);
	expect(window.matchMedia("(min-width: 30em)").matches).toBe(true);
	dom.dispose();
});

test("a grid track and an aspect ratio are CSS pixels", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"display: grid; grid-template-columns: 80px 1fr\">" +
		"<div id=\"track\">a</div><div>b</div></div>" +
		"<div id=\"square\" style=\"width: 64px; aspect-ratio: 1\"></div>";
	expect(document.getElementById("track")!.getBoundingClientRect().width).toBe(
		80,
	);
	const square = document.getElementById("square")!.getBoundingClientRect();
	expect([square.width, square.height]).toEqual([64, 64]);
	dom.dispose();
});

test("scroll offsets are written and read in CSS pixels", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"s\" style=\"height: 64px; overflow: auto\">" +
		"<div style=\"height: 320px\"></div></div>";
	const scroller = document.getElementById("s")!;
	expect(scroller.scrollHeight).toBe(320);
	scroller.scrollTop = 40;
	// 40px is two and a half rows, and a scroll moves whole rows.
	expect(scroller.scrollTop).toBe(48);
	scroller.scrollTop = 1000;
	expect(scroller.scrollTop).toBe(256);
	dom.dispose();
});

test("a used width takes away the edges as they were drawn", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document, window} = dom;
	document.body.innerHTML =
		"<div id=\"box\" style=\"box-sizing: content-box; width: 80px; " +
		"padding: 8px 4px; border: 1px solid\">x</div>";
	const box = document.getElementById("box")!;
	const style = window.getComputedStyle(box);
	// A border is drawn a cell wide however thin it is, and padding of half
	// a cell on both sides rounds to none, so the box is 12 cells by 3 rows,
	// and what is left inside is the width asked for.
	expect([box.getBoundingClientRect().width, box.offsetHeight])
		.toEqual([96, 48]);
	expect(style.width).toBe("80px");
	expect(style.height).toBe("16px");
	dom.dispose();
});

function drawn(dom: TermDOM): string[] {
	return dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "").split("\n");
}

// A 32px control with 1px borders is two rows as cells, and its borders
// are two rows as drawn.
test("a fixed height keeps a row between two thin borders", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"box\" style=\"width: 80px; height: 32px; " +
		"max-height: 32px; border: 1px solid\">x</div>" +
		"<div id=\"roomy\" style=\"width: 80px; height: 64px; " +
		"border: 1px solid\">y</div>";
	expect(document.getElementById("box")!.offsetHeight).toBe(48);
	expect(document.getElementById("roomy")!.offsetHeight).toBe(64);
	expect(drawn(dom).slice(0, 3)).toEqual([
		"┌────────┐",
		"│x       │",
		"└────────┘",
	]);
	dom.dispose();
});

// An image, a toggle or an empty box has no row of its own to keep.
test("a fixed height with nothing to show stays the height it is", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<canvas id=\"canvas\" width=\"16\" height=\"16\" style=\"display: " +
		"block; width: 16px; height: 16px; border: 1px solid\"></canvas>" +
		"<input id=\"radio\" type=\"radio\" style=\"display: block; " +
		"height: 20px; border: 1px solid\">" +
		"<div id=\"empty\" style=\"width: 80px; height: 20px; " +
		"border: 1px solid\"></div>";
	const empty = document.getElementById("empty")!;
	// Two rows of border and none between them.
	expect(document.getElementById("canvas")!.offsetHeight).toBe(32);
	expect(document.getElementById("radio")!.offsetHeight).toBe(32);
	expect(empty.offsetHeight).toBe(32);
	empty.textContent = "x";
	expect(empty.offsetHeight).toBe(48);
	empty.textContent = "";
	expect(empty.offsetHeight).toBe(32);
	dom.dispose();
});

// A page lays one 1px border over another with a margin of -1px.
test("a negative margin as thin as a thin border overlaps by a cell", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"display: flex; width: 160px\">" +
		"<div id=\"a\" style=\"width: 80px; border: 1px solid\">a</div>" +
		"<div id=\"b\" style=\"width: 88px; margin-left: -1px; " +
		"border: 1px solid\">b</div></div>";
	expect(document.getElementById("b")!.getBoundingClientRect().left)
		.toBe(72);
	expect(drawn(dom).slice(0, 3)).toEqual([
		"┌────────┬─────────┐",
		"│a       │b        │",
		"└────────┴─────────┘",
	]);
	dom.dispose();
});

// The row would cover the last line of the box above it.
test("a negative margin with no border to overlap covers no text", () => {
	const row = "margin-top: -1px; border-top: 1px solid";
	const above = "<div>above</div>";
	const line = "────────";
	for (const [markup, rows] of [
		[`${above}<div style="${row}">row</div>`, ["above", line, "row"]],
		[
			`${above}<div><div style="${row}">row</div></div>`,
			["above", line, "row"],
		],
		[
			"<div style=\"border-bottom: 1px solid\">above</div>" +
			"<div style=\"margin-top: -1px\">row</div>",
			["above", line, "row"],
		],
		[
			"<div style=\"border-bottom: 1px solid\">above</div>" +
			`<div><div style="${row}">row</div></div>`,
			["above", line, "row"],
		],
		[
			"<div style=\"display: flex\"><div>above</div>" +
			"<div style=\"margin-left: -1px; border-left: 1px solid\">b</div></div>",
			["above│b"],
		],
	] as Array<[string, string[]]>) {
		const {dom} = make(EIGHT_BY_SIXTEEN);
		dom.document.body.innerHTML = `<div style="width: 64px">${markup}</div>`;
		expect(drawn(dom).slice(0, rows.length)).toEqual(rows);
		dom.dispose();
	}
});

// CodeMirror centers the line it draws as a cursor this way.
test("a negative margin under a pixel moves a box to the nearest cell", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	dom.document.body.innerHTML =
		"<div style=\"position: relative\">abcdef<div id=\"line\" " +
		"style=\"position: absolute; top: 0; left: 48px; height: 16px; " +
		"border-left: 1.2px solid; margin-left: -0.6px\"></div></div>";
	expect(dom.document.getElementById("line")!.getBoundingClientRect().left)
		.toBe(48);
	expect(drawn(dom)[0]).toBe("abcdef│");
	dom.dispose();
});

test("an inline's negative margin does not reach the block on the next line", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	dom.document.body.innerHTML =
		"<a style=\"border: 1px solid; margin: 0 -1px\">link</a><div>block</div>";
	const link = dom.document.querySelector("a")!;
	const width = link.getBoundingClientRect().width;
	dom.document.querySelector("div")!.style.borderLeft = "1px solid";
	expect(link.getBoundingClientRect().width).toBe(width);
	dom.dispose();
});

test("a box below its parent's border does not have it drawn again", async () => {
	const {dom, terminal} = make(EIGHT_BY_SIXTEEN);
	dom.document.body.innerHTML =
		"<div style=\"height: 48px; border: 1px solid; width: 80px\">" +
		"<div style=\"border: 1px solid blue\"></div>" +
		"<div id=\"below\" style=\"padding: 16px\"></div></div>";
	await nextFrame(dom);
	const border = (): string => terminal.getScreenContents().split("\n")[2];
	const before = border();
	dom.document.getElementById("below")!.style.padding = "0";
	await nextFrame(dom);
	expect(border()).toBe(before);
	dom.dispose();
});

test("a negative margin follows the borders around it as they change", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"above\">above</div>" +
		"<div id=\"row\" style=\"margin-top: -1px; border-top: 1px solid\">row</div>";
	const above = document.getElementById("above")!;
	const top = () =>
		document.getElementById("row")!.getBoundingClientRect().top;
	expect(top()).toBe(16);
	above.style.borderBottom = "1px solid";
	expect(top()).toBe(16);
	expect(above.offsetHeight).toBe(32);
	above.insertAdjacentHTML("afterend", "<p style=\"margin: 0\">between</p>");
	expect(top()).toBe(48);
	above.nextElementSibling!.remove();
	expect(top()).toBe(16);
	above.style.borderBottom = "none";
	expect(top()).toBe(16);
	dom.dispose();
});

test("a frame, a field and a button laid over each other are one box", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	dom.document.body.innerHTML =
		"<div style=\"display: flex; width: 240px; border: 1px solid\">" +
		"<div style=\"flex-grow: 1; margin: -1px\"><div id=\"field\" " +
		"style=\"height: 32px; border: 1px solid\">field</div></div>" +
		"<div style=\"margin: -1px -1px -1px 0; min-height: 32px; " +
		"padding: 0 8px; border: 1px solid\">go</div></div>";
	expect(drawn(dom).slice(0, 3)).toEqual([
		"┌───────────────────────┬────┐",
		"│field                  │ go │",
		"└───────────────────────┴────┘",
	]);
	dom.dispose();
});

test("boxes with backgrounds laid over each other join as bare ones do", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	dom.document.body.innerHTML =
		"<div style=\"width: 80px; border: 1px solid; background: navy\">a</div>" +
		"<div style=\"width: 80px; margin-top: -1px; border: 1px solid; " +
		"background: maroon\">b</div>";
	expect(drawn(dom).slice(0, 5)).toEqual([
		"┌────────┐",
		"│a       │",
		"├────────┤",
		"│b       │",
		"└────────┘",
	]);
	dom.dispose();
});

// Each is a row taller than its line, so it runs onto the next.
test("a filled box that overflows onto another joins the walls above it", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const box =
		"<div style=\"height: 16px\"><div style=\"width: 32px; height: 16px; " +
		"border: 1px solid; background: navy\"></div></div>";
	dom.document.body.innerHTML = box + box + box;
	expect(drawn(dom).slice(0, 4)).toEqual(["┌──┐", "├──┤", "├──┤", "└──┘"]);
	dom.dispose();
});

test("a wider negative margin is rounded as any length is", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"height: 16px\"></div>" +
		"<div id=\"a\" style=\"margin-top: -4px\">a</div>" +
		"<div id=\"b\" style=\"margin-top: -12px\">b</div>";
	expect(document.getElementById("a")!.getBoundingClientRect().top).toBe(16);
	expect(document.getElementById("b")!.getBoundingClientRect().top).toBe(16);
	dom.dispose();
});

test("a thin transparent border takes no cells", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"box\" style=\"width: 80px; border: 1px solid transparent\">" +
		"x</div>";
	const box = document.getElementById("box")!;
	expect([box.offsetWidth, box.offsetHeight]).toEqual([80, 16]);
	box.style.borderColor = "red";
	expect([box.offsetWidth, box.offsetHeight]).toEqual([80, 48]);
	dom.dispose();
});

test("at the unit cell borders and margins are as written", () => {
	const {dom} = make("unit");
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"clear\" style=\"width: 10px; border: 1px solid transparent\">" +
		"x</div>" +
		"<div id=\"short\" style=\"width: 10px; height: 2px; " +
		"border: 1px solid\">y</div>" +
		"<div id=\"up\" style=\"margin-top: -1px\">z</div>";
	expect(document.getElementById("clear")!.offsetHeight).toBe(3);
	expect(document.getElementById("short")!.offsetHeight).toBe(2);
	expect(document.getElementById("up")!.getBoundingClientRect().top).toBe(4);
	dom.dispose();
});

// Each box is centered half a row down, which rounds away on its own. Two of
// them, one inside the other, put the text a whole row down.
test("half rows from nested centering add up to a row", () => {
	const inner: Array<[string, number]> = [
		["display: flex; align-items: center; height: 32px", 16],
		[
			"display: flex; align-items: center; height: 32px; padding: 8px 0; " +
			"box-sizing: border-box",
			16,
		],
		[
			"display: flex; flex-direction: column; justify-content: center; " +
			"height: 32px",
			16,
		],
		["height: 32px", 0],
	];
	for (const outer of [
		"display: flex; align-items: center; height: 48px",
		"display: flex; flex-direction: column; justify-content: center; " +
		"height: 48px",
	]) {
		for (const [style, top] of inner) {
			const terminal = new MockProcess({rows: 12, cols: 40});
			const dom = new TermDOM({
				transport: terminal.transport,
				cellSize: {width: 8, height: 16},
			});
			dom.document.body.innerHTML =
				`<div style="${outer}"><div style="${style}">` +
				"<div id=\"text\" style=\"height: 16px\">x</div></div></div>";
			const text = dom.document.getElementById("text")!;
			expect(text.getBoundingClientRect().top).toBe(top);
			dom.dispose();
		}
	}
});

// Padding the same on both sides stays the same once drawn.
test("equal padding on opposite sides draws as equal rows", () => {
	const {dom} = make({width: 7, height: 15});
	const {document} = dom;
	const button = (padding: string) =>
		"<a style=\"display: inline-block; border: 1px solid; " +
		`padding: ${padding}; line-height: 12px">LIKE</a>`;
	document.body.innerHTML =
		`<div>${button("9px 14px")}</div>` + `<div>${button("4px 14px")}</div>`;
	const rows = dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "").split("\n");
	expect(rows.slice(0, 8).map((row) => row.trimEnd())).toEqual([
		"┌────────┐",
		"│        │",
		"│  LIKE  │",
		"│        │",
		"└────────┘",
		"┌────────┐",
		"│  LIKE  │",
		"└────────┘",
	]);
	dom.dispose();
});

// A vertical margin is a whole number of rows, so the same margin is the
// same gap every time.
test("the same margin draws the same gap down a list", () => {
	const {dom} = make({width: 7, height: 15});
	const {document} = dom;
	document.body.style.fontSize = "17px";
	const item = (text: string) => `<li style="margin: 0.5em 0">${text}</li>`;
	document.body.innerHTML =
		`<ul style="margin: 0">${item("a")}${item("b")}${item("c")}${item("d")}</ul>`;
	const tops = [...document.querySelectorAll("li")].map((li) =>
		li.getBoundingClientRect().top / 15,
	);
	expect(tops).toEqual([1, 3, 5, 7]);
	dom.dispose();
});

// A line takes as many rows as its line-height is times its font size,
// rounded down and at least one, so the spacing an author set reads the
// same at any font size and any cell. The text sits in the middle of the
// rows, the odd one below.
test("a line takes the rows its line-height asks for relative to its font size", () => {
	for (const cell of [15, 16]) {
		const {dom} = make({width: 7, height: cell});
		const {document} = dom;
		const line = (id: string, style: string) =>
			`<div id="${id}" style="${style}">x</div>`;
		document.body.innerHTML =
			line("body", "font-size: 20px; line-height: 1.5") +
			line("normal", "font-size: 20px; line-height: normal") +
			line("double", "font-size: 16px; line-height: 2") +
			line("pixels", "font-size: 16px; line-height: 34px") +
			line("triple", "font-size: 10px; line-height: 3");
		const rows = (id: string) => {
			const box = document.getElementById(id)!;
			const range = document.createRange();
			range.selectNodeContents(box);
			return [
				(range.getBoundingClientRect().top - box.getBoundingClientRect().top) /
				cell,
				box.getBoundingClientRect().height / cell,
			];
		};
		expect([
			rows("body"),
			rows("normal"),
			rows("double"),
			rows("pixels"),
			rows("triple"),
		]).toEqual([[0, 1], [0, 1], [0, 2], [0, 2], [1, 3]]);
		dom.dispose();
	}
});

// A height is a whole number of rows, as a margin is.
test("the same spacer height draws the same gap down a column", () => {
	const {dom} = make({width: 7, height: 15});
	const {document} = dom;
	const spacer = "<div style=\"height: 12px\"></div>";
	document.body.innerHTML = ["a", "b", "c", "d"]
		.map((text) => `<div class="line">${text}</div>${spacer}`)
		.join("");
	const tops = [...document.querySelectorAll(".line")].map((line) =>
		line.getBoundingClientRect().top / 15,
	);
	expect(tops).toEqual([0, 2, 4, 6]);
	dom.dispose();
});

// A table's columns round where their edges land, as every box does, so
// they fill a table that starts part way into a column.
test("a table that starts part way into a column is filled by its cells", () => {
	const {dom} = make({width: 7, height: 15});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"margin-left: 31px; width: 638px\"><table " +
		"style=\"width: 100%; border-collapse: collapse\"><tr><td " +
		"style=\"padding: 0; border: 0\">x</td></tr></table></div>";
	const table = document.querySelector("table")!.getBoundingClientRect();
	const cell = document.querySelector("td")!.getBoundingClientRect();
	expect([cell.left, cell.right]).toEqual([table.left, table.right]);
	dom.dispose();
});

// Each box's edges round to the grid, not each length on its own, so
// widths that add up to their container still fit it.
test("columns that fill their container stay on one line", () => {
	const {dom} = make({width: 7, height: 15}, 120);
	const {document} = dom;
	const column = (id: string, width: number) =>
		`<div id="${id}" style="display: inline-block; width: ${width}px">` +
		"<span style=\"font-size: 15px\">x</span></div>";
	document.body.innerHTML =
		`<div style="width: 700px; font-size: 0">${column("a", 334)}` +
		`${column("b", 32)}${column("c", 334)}</div>`;
	const rect = (id: string) => document.getElementById(id)!
		.getBoundingClientRect();
	expect(["a", "b", "c"].map((id) => [rect(id).left, rect(id).top]))
		.toEqual([[0, 0], [336, 0], [364, 0]]);
	expect(
		dom.renderANSI().split("\n")[0].replace(/\x1b\[[0-9;]*m/g, "")
			.trimEnd(),
	).toBe(`x${" ".repeat(47)}x${" ".repeat(3)}x`);
	dom.dispose();
});

test("a point in CSS pixels hits the cell it falls in", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"display: flex\"><span id=\"a\">aa</span>" +
		"<span id=\"b\">bb</span></div>";
	expect(document.elementFromPoint(12, 4)?.id).toBe("a");
	expect(document.elementFromPoint(20, 4)?.id).toBe("b");
	dom.dispose();
});

test("a mouse event reports the cell's corner in CSS pixels", async () => {
	const {terminal, dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML = "<div id=\"t\" style=\"height: 64px\">x</div>";
	await dom.attach();
	await nextFrame(dom);
	const points: Array<[number, number]> = [];
	document.getElementById("t")!.addEventListener("mousedown", (event) => {
		points.push([event.clientX, event.clientY]);
	});
	terminal.stdin.simulateResponse("\x1b[<0;4;2M");
	await new Promise((resolve) => setTimeout(resolve, 20));
	// Column 4 and row 2 of the report, counted from 1.
	expect(points).toEqual([[24, 16]]);
	dom.dispose();
});

test("auto takes the size the terminal reports before the first frame", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	// 8 by 20 CSS pixels, where the cell assumed until then is 8 by 16.
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;25;10t"}]);
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: "auto",
	});
	const heights: number[] = [];
	dom.window.requestAnimationFrame(() => heights.push(dom.window.innerHeight));
	await dom.attach();
	await nextFrame(dom);
	expect(heights).toEqual([200]);
	expect(dom.window.innerWidth).toBe(320);
	dom.dispose();
});

test("auto does not wait on a terminal that answers DA1 but not the size", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	scriptReplies(terminal, [{ask: "\x1b[c", reply: "\x1b[?62c"}]);
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: "auto",
	});
	const start = performance.now();
	await dom.attach();
	await nextFrame(dom);
	expect(performance.now() - start).toBeLessThan(500);
	expect(dom.window.innerWidth).toBe(320);
	dom.dispose();
});

test("a font zoom is one resize, at the new cell", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const cell = {ask: "\x1b[16t", reply: "\x1b[6;20;10t"};
	scriptReplies(terminal, [cell]);
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: "auto",
	});
	await dom.attach();
	await nextFrame(dom);
	const sizes: Array<[number, number]> = [];
	dom.window.addEventListener("resize", () => {
		sizes.push([dom.window.innerWidth, dom.window.innerHeight]);
	});
	// Zoomed out: twice the cells, each half the size.
	cell.reply = "\x1b[6;10;5t";
	terminal.resize(80, 20);
	(terminal as any).emit("SIGWINCH");
	for (let waited = 0; sizes.length === 0 && waited < 2000; waited += 25) {
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(sizes).toEqual([[640, 320]]);
	dom.dispose();
});

test("auto without a terminal to ask is 8 by 16", () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	(terminal.stdout as unknown as {isTTY: boolean}).isTTY = false;
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: "auto",
	});
	expect(dom.window.innerWidth).toBe(320);
	dom.dispose();
});

test("auto with a report of a cell no screen has is 8 by 16", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;100000;100000t"}]);
	const dom = new TermDOM({transport: terminal.transport, cellSize: "auto"});
	await dom.attach();
	await nextFrame(dom);
	expect(dom.window.innerWidth).toBe(320);
	dom.dispose();
});

test("a size that is not one throws", () => {
	for (const cellSize of [
		{width: 0, height: 16},
		{width: 8},
		{width: 1e308, height: 1e308},
		{width: 8, height: Infinity},
		{width: NaN, height: 16},
		{width: 1e-300, height: 1e-300},
		"big",
		"typical",
	]) {
		expect(() =>
			new TermDOM({
				transport: new MockProcess().transport,
				cellSize: cellSize as never,
			}),
		).toThrow(TypeError);
	}
});

test("ch is a cell along its axis, and lh a line as the terminal draws it", () => {
	for (const [cellSize, column, row] of [
		["unit", 1, 1],
		[EIGHT_BY_SIXTEEN, 8, 16],
	] as const) {
		const {dom} = make(cellSize);
		const {document, window} = dom;
		document.body.innerHTML =
			"<div id=\"box\" style=\"width: 3ch; height: 3ch; padding: 1ch\"></div>" +
			"<div style=\"line-height: 2\"><div id=\"line\" style=\"height: 2lh\">" +
			"</div></div><div id=\"root\" style=\"height: 1rlh\"></div>";
		const rect = (id: string) =>
			document.getElementById(id)!.getBoundingClientRect();
		// Three cells each way, and a cell of padding on every side of them
		// taken from inside, as border-box sizes it.
		expect([rect("box").width, rect("box").height]).toEqual([
			3 * column,
			3 * row,
		]);
		expect(document.getElementById("box")!.clientHeight).toBe(3 * row);
		expect(
			window.getComputedStyle(document.getElementById("box")!)
				.paddingTop,
		).toBe(`${row}px`);
		// Every line is drawn one row tall, whatever line-height says.
		expect(rect("line").height).toBe(2 * row);
		expect(rect("root").height).toBe(row);
		expect(
			window.matchMedia(`(min-height: ${window.innerHeight / row}ch)`)
				.matches,
		).toBe(true);
		dom.dispose();
	}
});

test("Tab and focus() scroll a pane by the pixels its cells take", async () => {
	const {terminal, dom} = make({width: 8, height: 16});
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"s\" style=\"height: 5lh; overflow: auto\">" +
		"<div style=\"height: 9lh\"></div><a id=\"a\" href=\"#x\">link</a>" +
		"<div style=\"height: 9lh\"></div><a id=\"b\" href=\"#y\">far</a></div>";
	await dom.attach();
	await nextFrame(dom);
	const pane = document.getElementById("s")!;
	const inPane = (id: string) => {
		const link = document.getElementById(id)!.getBoundingClientRect();
		const port = pane.getBoundingClientRect();
		return link.top >= port.top && link.bottom <= port.bottom;
	};

	terminal.stdin.simulateResponse("\t");
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(document.activeElement?.id).toBe("a");
	expect(pane.scrollTop).toBe(5 * 16);
	expect(inPane("a")).toBe(true);

	document.getElementById("b")!.focus();
	expect(inPane("b")).toBe(true);
	dom.dispose();
});

test("the built-in styles lay out the same under every cell size", () => {
	const html =
		"<p>Before.</p><blockquote><p>Quoted.</p>" +
		"<blockquote>Nested.</blockquote></blockquote><p>After.</p>" +
		"<fieldset><legend>Title</legend>x</fieldset>";
	const render = (cellSize: TermDOMOptions["cellSize"]) => {
		const {dom} = make(cellSize, 30, 12);
		const text = dom.renderANSI(html).replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "");
		dom.dispose();
		return text;
	};
	const unit = render("unit");
	expect(unit.split("\n").slice(0, 5)).toEqual([
		"Before.",
		"│ Quoted.",
		"│ │ Nested.",
		"After.",
		"┌─ Title ────────────────────┐",
	]);
	expect(render(EIGHT_BY_SIXTEEN)).toBe(unit);
});

test("a select's picker opens under it and takes clicks under a larger cell", async () => {
	const {terminal, dom} = make(EIGHT_BY_SIXTEEN, 40, 12);
	const {document} = dom;
	document.body.innerHTML =
		"<div>one</div><div>two</div><select id=\"s\">" +
		"<option value=\"a\">Alpha</option><option value=\"b\">Beta</option>" +
		"<option value=\"c\">Gamma</option></select>";
	await dom.attach();
	await nextFrame(dom);
	const click = async (col: number, row: number) => {
		terminal.stdin.simulateResponse(
			`\x1b[<0;${col};${row}M\x1b[<0;${col};${row}m`,
		);
		await new Promise((resolve) => setTimeout(resolve, 20));
		await nextFrame(dom);
	};
	// The select is on row 3; its picker opens below it, border first.
	await click(2, 3);
	const rows = terminal.getPlainText().split("\n");
	expect(rows[0]).toContain("one");
	expect(rows[3]).toContain("┌");
	// Rows: 3 field, 4 border, 5 Alpha, 6 Beta, 7 Gamma.
	await click(3, 7);
	expect((document.getElementById("s") as HTMLSelectElement).value).toBe("c");
	dom.dispose();
});

test("a sticky box holds to the top of the scrolled document under a larger cell", async () => {
	const {dom} = make(EIGHT_BY_SIXTEEN, 30, 8);
	const {document, window} = dom;
	document.body.innerHTML =
		"<div id=\"bar\" style=\"position: sticky; top: 0\">bar</div>" +
		Array.from({length: 30}, (_, i) => `<div>row ${i}</div>`).join("");
	await dom.attach();
	await nextFrame(dom);
	window.scrollTo(0, 5 * 16);
	await nextFrame(dom);
	expect(document.getElementById("bar")!.getBoundingClientRect().top).toBe(0);
	dom.dispose();
});

test("a tab-size length is measured across, a count in spaces", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN, 40, 5);
	const render = (tabSize: string) =>
		dom
			.renderANSI(`<pre style="tab-size: ${tabSize}">a\tb</pre>`)
			.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "")
			.split("\n")[0];
	expect(render("32px")).toBe("a   b");
	expect(render("4")).toBe("a   b");
	dom.dispose();
});

test("a span scroller's scroll moves its text by the pixels it scrolled", async () => {
	const {dom} = make(EIGHT_BY_SIXTEEN, 20, 4);
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"display: flex\"><span id=\"h\" style=\"flex: 1; " +
		"min-width: 0; overflow: hidden; white-space: nowrap\">" +
		"aaaaaaaaaaaaaaaaaaaaaa <span id=\"c\">cccc</span></span>" +
		"<span>X</span></div>";
	await dom.attach();
	await nextFrame(dom);
	const before = document.getElementById("c")!.getBoundingClientRect().left;
	document.getElementById("h")!.scrollLeft = 40;
	await nextFrame(dom);
	expect(document.getElementById("c")!.getBoundingClientRect().left)
		.toBe(before - 40);
	dom.dispose();
});

test("a border is whole cells, and a tab stop a whole column", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"thick\" style=\"width: 80px; border-left: 11px solid\">x</div>" +
		"<pre style=\"tab-size: 28px\">a\tb</pre>";
	const thick = document.getElementById("thick")!;
	expect(thick.clientLeft).toBe(8);
	expect(dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "").split("\n")[1])
		.toMatch(/^a {3}b/);
	dom.dispose();
});

// Text starts at its box's content edge rounded to the nearest cell, as
// the marker beside it is placed, so a fractional padding leaves the
// marker's space between them.
test("a list item's text starts where its marker ends", () => {
	const {dom} = make({width: 7, height: 15}, 100, 10);
	const {document} = dom;
	document.body.innerHTML =
		"<ul style=\"margin: 0; padding-left: 21px\"><li id=\"li\" " +
		"style=\"padding-left: 5.4px\"><span id=\"t\">Amazon</span></li></ul>";
	expect(document.getElementById("t")!.getBoundingClientRect().left).toBe(28);
	expect(dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0])
		.toBe("  • Amazon");
	dom.dispose();
});

// Pieces of a line are drawn at whole columns, so a line fits a width
// when both round to the same cells. A fraction of a margin before a word
// does not break the word, even where it may break anywhere.
test("a fractional margin does not wrap the word after it", () => {
	const {dom} = make({width: 7, height: 15}, 60, 12);
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"overflow-wrap: anywhere\"><table style=\"border-collapse: " +
		"collapse\"><tr><td style=\"padding: 0; border: 0\"><a id=\"a\" " +
		"style=\"display: inline-block; border: 1px solid\"><span " +
		"style=\"display: inline-block; margin-right: 8px\"></span>Like</a>" +
		"</td></tr></table></div>";
	expect(document.getElementById("a")!.getBoundingClientRect().height).toBe(45);
	expect(dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "").split("\n")[1])
		.toBe("│ Like│");
	dom.dispose();
});

// A line starts at a column, and a box inside it fills whole cells.
test("a centered inline-block in a fractional box paints its background", () => {
	const {dom} = make({width: 7, height: 15}, 60, 12);
	const {document} = dom;
	document.body.innerHTML =
		"<table style=\"width: 600px\"><tr><td align=\"center\" " +
		"style=\"background: #f6e3dd; padding: 0 40px\"><table " +
		"style=\"display: inline-block\"><tr><td id=\"red\" " +
		"style=\"background: #600820\">GO</td></tr></table></td></tr></table>";
	const left = document.getElementById("red")!.getBoundingClientRect().left;
	expect(Number.isInteger(left / 7)).toBe(true);
	const row = dom.renderANSI().split("\n").find((line) => line.includes("GO"))!;
	expect(row.slice(0, row.indexOf("GO"))).toMatch(/48;2;96;8;32m[^\x1b]*$/);
	dom.dispose();
});

// A line is whole rows, so an inline-block on it stays above the border
// below.
test("an inline-block with fractional padding keeps inside its cell's border", () => {
	const {dom} = make({width: 7, height: 15}, 60, 12);
	const {document} = dom;
	document.body.innerHTML =
		"<table style=\"border-collapse: separate\"><tr><td style=\"border: 1px " +
		"solid #fff; background: #000\"><a style=\"display: inline-block; " +
		"background: #000; padding: 11px 30px\">Claim</a></td></tr></table>";
	const rows = dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "").split("\n");
	const bottom = rows.findIndex((row) => row.startsWith("└"));
	expect(rows[bottom]).toMatch(/^└─+┘$/);
	dom.dispose();
});

// A box after one of a fractional width starts a fraction of a column
// over, and its fill paints the cells its border would.
test("an inline-block after a fractional width paints its background", () => {
	const {dom} = make({width: 7, height: 15}, 60, 12);
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"font-size: 0\"><div style=\"display: inline-block; " +
		"width: 200px\"></div><span id=\"go\" style=\"display: inline-block; " +
		"font-size: 15px; padding: 0 14px; background: #600820\">GO</span></div>";
	const row = dom.renderANSI().split("\n")[0];
	expect(row).toMatch(/48;2;96;8;32m {2}GO {2}/);
	dom.dispose();
});

// A box that clips at a fraction of a column clips at the cell its own
// border box starts on, so a child flush with its edge keeps its border.
test("an overflow: hidden box at a fractional column keeps its child's left border", () => {
	const {dom} = make({width: 7, height: 15}, 60, 12);
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"font-size: 0\"><div style=\"display: inline-block; " +
		"width: 150px\"></div><div id=\"clip\" style=\"display: inline-block; " +
		"overflow: hidden; font-size: 15px\"><span style=\"display: " +
		"inline-block; border: 1px solid\">abc</span></div></div>";
	const rows = dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "").split("\n");
	expect(rows.slice(0, 3).map((row) => row.trim())).toEqual([
		"┌───┐",
		"│abc│",
		"└───┘",
	]);
	dom.dispose();
});

// A box whose edges fall at half cells is drawn across the whole columns
// its rounded edges span, and its text breaks to those, not to its width
// rounded. Under an 8px margin at 16px cells, a 30.5 cell box is drawn
// 30 columns wide, and a line of 31 crossed its border.
test("text breaks to the columns a box at a half cell is drawn across", () => {
	for (const [margin, lines] of [
		[
			"8px",
			["│Lecture on the Connexion of   │", "│the Physical Sciences at the  │"],
		],
		[
			"0",
			[
				"│Lecture on the Connexion of the│",
				"│Physical Sciences at the hall  │",
			],
		],
	] as const) {
		const {dom} = make({width: 16, height: 32}, 100, 40);
		dom.document.body.style.margin = "0";
		dom.document.body.innerHTML =
			`<div style="margin: ${margin}">` +
			"<div style=\"width: 520px; border: 1px solid\"><div>Lecture on the " +
			"Connexion of the Physical Sciences at the hall</div></div></div>";
		expect(
			dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "").split("\n").slice(1, 3)
				.map((line) => line.trim()),
		).toEqual([...lines]);
		dom.dispose();
	}
});

// measureCell() asks the terminal for its cell in pixels whatever the
// cellSize setting, since an image or a canvas drawing to the cell's
// shape needs it under the unit cell too.
test("measureCell answers what the terminal reports", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;25;11t"}]);
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	await dom.attach();
	expect(await dom.measureCell()).toEqual({width: 11, height: 25});
	// The unit cell still sizes the page.
	expect(dom.window.innerWidth).toBe(40);
	dom.dispose();
});

test("measureCell is null with no terminal, or one that does not say", async () => {
	const detached = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 10}).transport,
	});
	expect(await detached.measureCell()).toBe(null);
	detached.dispose();

	const terminal = new MockProcess({cols: 40, rows: 10});
	scriptReplies(terminal, [{ask: "\x1b[c", reply: "\x1b[?62c"}]);
	const silent =
		new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	await silent.attach();
	expect(await silent.measureCell()).toBe(null);
	silent.dispose();
	expect(await silent.measureCell()).toBe(null);
});

test("measureCell calls made together ask the terminal once", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;25;11t"}]);
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	await dom.attach();
	const stdout =
		terminal.stdout as unknown as {write: (...args: unknown[]) => boolean};
	const write = stdout.write.bind(stdout);
	let asked = 0;
	stdout.write = (...args: unknown[]) => {
		asked += String(args[0]).split("\x1b[16t").length - 1;
		return write(...args);
	};
	const answers = await Promise.all([dom.measureCell(), dom.measureCell()]);
	expect(answers).toEqual([{width: 11, height: 25}, {width: 11, height: 25}]);
	expect(asked).toBe(1);
	dom.dispose();
});

test("a font zoom under the unit cell is a cellchange", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const cell = {ask: "\x1b[16t", reply: "\x1b[6;25;11t"};
	scriptReplies(terminal, [cell]);
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const changes: Array<[number, number]> = [];
	dom.addEventListener("cellchange", (event) => {
		changes.push([event.width, event.height]);
	});
	await dom.attach();
	for (let waited = 0; changes.length === 0 && waited < 2000; waited += 25) {
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	// The first answer replaces what was assumed before it.
	expect(changes).toEqual([[11, 25]]);

	// Zoomed out: twice the cells, each smaller.
	cell.reply = "\x1b[6;12;5t";
	terminal.resize(80, 20);
	(terminal as any).emit("SIGWINCH");
	for (let waited = 0; changes.length === 1 && waited < 2000; waited += 25) {
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	expect(changes).toEqual([[11, 25], [5, 12]]);
	expect(await dom.measureCell()).toEqual({width: 5, height: 12});
	dom.dispose();
});

test("an auto cell is 8 CSS pixels wide, and the ratio is the rest of the terminal's cell", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;34;16t"}]);
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: "auto",
	});
	await dom.attach();
	await nextFrame(dom);
	expect(dom.window.devicePixelRatio).toBe(2);
	expect(dom.window.innerWidth).toBe(320);
	expect(dom.window.innerHeight).toBe(170);
	expect(dom.window.matchMedia("(resolution: 2dppx)").matches).toBe(true);
	dom.dispose();
});

test("a small font on a dense screen lays out as a large font on a plain one does", async () => {
	const widths: number[] = [];
	for (const reply of ["\x1b[6;23;11t", "\x1b[6;46;22t", "\x1b[6;17;8t"]) {
		const terminal = new MockProcess({cols: 100, rows: 10});
		scriptReplies(terminal, [{ask: "\x1b[16t", reply}]);
		const dom = new TermDOM({
			transport: terminal.transport,
			colorDepth: "rgb",
			cellSize: "auto",
		});
		dom.document.body.innerHTML =
			'<div style="width: 550px; height: 16px"></div>';
		await dom.attach();
		await nextFrame(dom);
		expect(dom.window.innerWidth).toBe(800);
		widths.push(
			dom.document.querySelector("div")!.getBoundingClientRect().width,
		);
		dom.dispose();
	}
	expect(widths).toEqual([552, 552, 552]);
});

test("a devicePixelRatio the program gives divides the auto cell", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;20;10t"}]);
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: "auto",
		devicePixelRatio: 1.25,
	});
	await dom.attach();
	await nextFrame(dom);
	expect(dom.window.devicePixelRatio).toBe(1.25);
	expect(dom.window.innerWidth).toBe(320);
	expect(dom.window.innerHeight).toBe(160);
	dom.dispose();
});

test("a devicePixelRatio that is not one throws", () => {
	for (const devicePixelRatio of [0, -1, 0.1, 17, NaN, Infinity, "2", "high"]) {
		expect(() =>
			new TermDOM({
				transport: new MockProcess().transport,
				devicePixelRatio: devicePixelRatio as never,
			}),
		).toThrow(TypeError);
	}
});

test("a font zoom changes the ratio and the viewport, as a browser's zoom does", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const cell = {ask: "\x1b[16t", reply: "\x1b[6;32;16t"};
	scriptReplies(terminal, [cell]);
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: "auto",
	});
	await dom.attach();
	await nextFrame(dom);
	expect(dom.window.devicePixelRatio).toBe(2);
	expect(dom.window.innerWidth).toBe(320);
	const sizes: Array<[number, number]> = [];
	dom.window.addEventListener("resize", () => {
		sizes.push([dom.window.innerWidth, dom.window.innerHeight]);
	});
	cell.reply = "\x1b[6;20;10t";
	terminal.resize(64, 16);
	(terminal as any).emit("SIGWINCH");
	for (let waited = 0; sizes.length === 0 && waited < 2000; waited += 25) {
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	expect(dom.window.devicePixelRatio).toBe(1.25);
	expect(sizes).toEqual([[512, 256]]);
	dom.dispose();
});

test("the ratio follows the window to another screen", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const cell = {ask: "\x1b[16t", reply: "\x1b[6;34;16t"};
	scriptReplies(terminal, [cell]);
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: "auto",
	});
	await dom.attach();
	await nextFrame(dom);
	expect(dom.window.devicePixelRatio).toBe(2);
	expect(dom.window.innerWidth).toBe(320);
	const moveTo = async (reply: string, ratio: number) => {
		cell.reply = reply;
		(terminal as any).emit("SIGWINCH");
		for (
			let waited = 0;
			dom.window.devicePixelRatio !== ratio && waited < 2000;
			waited += 25
		) {
			await new Promise((resolve) => setTimeout(resolve, 25));
		}
	};
	await moveTo("\x1b[6;17;8t", 1);
	expect(dom.window.devicePixelRatio).toBe(1);
	expect(dom.window.innerWidth).toBe(320);
	await moveTo("\x1b[6;34;16t", 2);
	expect(dom.window.devicePixelRatio).toBe(2);
	expect(dom.window.innerWidth).toBe(320);
	dom.dispose();
});

test("an iframe follows its page's ratio to another screen", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const cell = {ask: "\x1b[16t", reply: "\x1b[6;34;16t"};
	scriptReplies(terminal, [cell]);
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: "auto",
	});
	dom.document.body.innerHTML = '<iframe srcdoc="<p>x</p>"></iframe>';
	await dom.attach();
	await nextFrame(dom);
	const frame = dom.document.querySelector("iframe")!;
	expect(frame.contentWindow!.devicePixelRatio).toBe(2);
	cell.reply = "\x1b[6;17;8t";
	(terminal as any).emit("SIGWINCH");
	for (
		let waited = 0;
		dom.window.devicePixelRatio !== 1 && waited < 2000;
		waited += 25
	) {
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	await nextFrame(dom);
	expect(frame.contentWindow!.devicePixelRatio).toBe(1);
	dom.dispose();
});

// ConPTY answers DA1 itself, at once, and passes CSI 16 t on to the
// terminal behind it, whose answer comes when it comes.
async function behindConsole(): Promise<{
	dom: TermDOM;
	respond: (data: string) => void;
	cells: Array<[number, number]>;
	keys: string[];
}> {
	const terminal = new MockProcess({cols: 40, rows: 10});
	scriptReplies(terminal, [{ask: "\x1b[c", reply: "\x1b[?62c"}]);
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: "auto",
	});
	const cells: Array<[number, number]> = [];
	const keys: string[] = [];
	dom.addEventListener("cellchange", (event) => {
		const {width, height} = event as Event & {width: number; height: number};
		cells.push([width, height]);
	});
	dom.document.addEventListener("keydown", (event) => keys.push(event.key));
	await dom.attach();
	await nextFrame(dom);
	const stdin =
		terminal.stdin as unknown as {simulateResponse(data: string): void};
	return {dom, respond: (data) => stdin.simulateResponse(data), cells, keys};
}

const settle = (ms: number): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, ms));

test("a cell size that comes after DA1 was answered is taken, whole or cut inside its body", async () => {
	for (const parts of [
		["\x1b[6;20;10t"],
		["\x1b[", "6;20;10t"],
		["\x1b[6;2", "0;10t"],
	]) {
		const {dom, respond, cells, keys} = await behindConsole();
		expect(dom.window.innerWidth).toBe(320);
		await settle(50);
		for (const part of parts) {
			respond(part);
			await settle(5);
		}
		await settle(100);
		expect(cells).toEqual([[10, 20]]);
		expect(keys).toEqual([]);
		expect(dom.window.innerWidth).toBe(320);
		expect(dom.window.devicePixelRatio).toBe(1.25);
		// One answer, one question: a second is nobody's.
		respond("\x1b[6;40;20t");
		await settle(50);
		expect(cells).toEqual([[10, 20]]);
		expect(keys).toEqual([]);
		dom.dispose();
	}
});

test("a cell size goes to the question still waiting before one DA1 passed", async () => {
	const {dom, respond, cells} = await behindConsole();
	const exchange = _(dom).exchange;
	// Asked again: the console answers DA1 at once here too, so the wait is
	// read before it ends.
	const asked = queryCellPixels(exchange);
	const waiting = exchange.pendingReplies.some((entry) =>
		entry.kind === "cell-size",
	);
	if (waiting) {
		respond("\x1b[6;20;10t");
		expect(await asked).toEqual({width: 10, height: 20});
		expect(cells).toEqual([]);
	}
	expect(waiting).toBe(true);
	dom.dispose();
});

// The question DA1 passed may still be answered, but a lone ESC is not
// held for it: an answer cut right after its ESC is the one case given up.
test("Escape is a key at once while a question DA1 passed may still be answered", async () => {
	const {dom, respond, keys} = await behindConsole();
	expect(
		_(dom).exchange.lateReplies.some((entry) => entry.kind === "cell-size"),
	).toBe(true);
	respond("\x1b");
	await inputDispatched();
	expect(keys).toEqual(["Escape"]);
	dom.dispose();
});

// Padding of 28 and 14 pixels is 1.75 and 0.875 rows, drawn as 2 and 1.
// The used width and height are of the content box as drawn: a browser
// would report 92px for the height, which the grid draws as 6 rows.
test("a used width and height under fractional-cell edges are the drawn box's", async () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const fill = `<b style="display: block; height: 100%">x</b>`;
	const boxes = [
		`<div id=x style="SIZE">${fill}</div>`,
		`<div id=x style="display: inline-block; SIZE">${fill}</div>`,
		`<canvas id=x width=80 height=96 style="SIZE"></canvas>`,
	];
	const edges = [
		"padding: 28px 12px 14px 4px; border: 6px solid",
		"padding: 40px 20px 8px 12px; border: 6px solid",
		"padding: 6px 3px 9px 5px",
		"padding: 6px 0 7px; border: 6px solid",
	];
	const read: string[] = [];
	const filled: string[] = [];
	for (const sizing of ["content-box", "border-box"]) {
		for (const box of boxes) {
			for (const edge of edges) {
				dom.document.body.innerHTML = box.replace(
					"SIZE",
					`${edge}; width: 80px; height: 92px; box-sizing: ${sizing}`,
				);
				await nextFrame(dom);
				const element = dom.document.getElementById("x")!;
				const rect = element.getBoundingClientRect();
				const style = dom.window.getComputedStyle(element);
				read.push(
					`${sizing} ${rect.width}x${rect.height} ${style.width} ${style.height}`,
				);
				const child = element.querySelector("b")?.getBoundingClientRect();
				if (child && sizing === "content-box") {
					filled.push(`${child.width}px ${child.height}px`);
				}
			}
		}
	}
	expect(read).toEqual([
		...Array(3)
			.fill([
				"content-box 112x176 80px 96px",
				"content-box 128x176 80px 96px",
				"content-box 88x112 80px 96px",
				"content-box 96x144 80px 96px",
			])
			.flat(),
		...Array(12).fill("border-box 80x96 80px 96px"),
	]);
	expect(filled).toEqual(Array(8).fill("80px 96px"));
	dom.dispose();
});

// A thin border is a row where the page counted a pixel, so a box of a
// set height overflowed it by that row: GitHub's sign-up field drew its
// text on its wrapper's bottom border. A child with a row of padding
// there shares the border's row, and the border is stroked over what it
// left blank. A box of no set height keeps its rows.
test("a child with a row of padding shares the row of its set-height parent's thin border", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN, 50, 12);
	const rows = (html: string) => {
		dom.document.body.innerHTML = html;
		return drawn(dom).map((line) => line.trimEnd()).filter(Boolean);
	};
	expect(
		rows(
			"<section style=\"display:flex;width:300px;height:48px\">" +
			"<span style=\"display:flex;width:100%;border:1px solid\">" +
			"<input value=\"someone@example.com\" style=\"height:48px;width:100%;" +
			"padding:16px 12px 0 16px;border:0;box-sizing:border-box\"></span></section>",
		),
	).toEqual([
		"┌────────────────────────────────────┐",
		"│  someone@example.com               │",
		"└────────────────────────────────────┘",
	]);
	expect(
		rows(
			"<div style=\"border:1px solid;height:64px;width:80px\">" +
			"<p style=\"margin:0;padding:16px 8px\">text</p></div>",
		),
	).toEqual(["┌────────┐", "│ text   │", "│        │", "└────────┘"]);
	expect(
		rows(
			"<div style=\"border:1px solid;width:80px\">" +
			"<p style=\"margin:0;padding:16px 8px\">text</p></div>",
		),
	).toEqual([
		"┌────────┐",
		"│        │",
		"│ text   │",
		"│        │",
		"└────────┘",
	]);
	dom.dispose();
});

test("a margin over a border follows the box beside it, in a shadow tree too", async () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	document.body.innerHTML =
		"<div id=host></div>" +
		"<div id=below style=\"margin-top: -1px; border-top: 1px solid\">b</div>";
	const root = document.getElementById("host")!.attachShadow({mode: "open"});
	root.innerHTML =
		"<div>one</div>" +
		"<div id=last>two<a href=\"http://example.com\"></a></div>";
	await nextFrame(dom);
	const top = (): number =>
		document.getElementById("below")!.getBoundingClientRect().top;
	const last = root.getElementById("last")!;
	expect(top()).toBe(32);
	last.style.borderBottom = "1px solid";
	expect(top()).toBe(32);
	last.style.borderBottom = "";
	await nextFrame(dom);
	// A link's `host` is not a shadow root's.
	last.querySelector("a")!.style.color = "red";
	await nextFrame(dom);
	expect(top()).toBe(32);
	last.style.borderBottom = "1px solid";
	await nextFrame(dom);
	expect(top()).toBe(32);
	// The box beside it is now one with no border.
	last.remove();
	await nextFrame(dom);
	expect(top()).toBe(16);
	root.append(last);
	await nextFrame(dom);
	expect(top()).toBe(32);
	expect(last.getBoundingClientRect().height).toBe(32);
	dom.dispose();
});

test("the row padding gets back is not the content's to fill", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	const button = (display: string): string =>
		`<a style="display: ${display}; padding: 7px; border: 1px solid">Go</a>`;
	const heights = (html: string): number[] => {
		document.body.innerHTML = html;
		return [...document.querySelectorAll<HTMLElement>("section, a")]
			.map((element) => element.offsetHeight);
	};
	const inside = (style: string, display: string): number[] =>
		heights(`<section style="${style}">${button(display)}</section>`);
	// A button's own height, and not a row more.
	expect(inside("display: flex", "inline-flex")).toEqual([48, 48]);
	for (const display of ["flex", "inline-flex", "block"]) {
		expect(inside("display: flex; padding: 8px", display)).toEqual([64, 48]);
		expect(inside("display: grid; padding: 8px", display)).toEqual([64, 48]);
	}
	expect(inside("display: flex; padding: 8px; height: 80px", "flex"))
		.toEqual([80, 64]);
	dom.dispose();
});

test("a box taller than a row gets back the row its padding rounds away", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	const tall = "<div style='height: 48px'></div>";
	const heightOf = (style: string, content: string): number => {
		document.body.innerHTML = `<div style="${style}">${content}</div>`;
		return (document.body.firstElementChild as HTMLElement).offsetHeight;
	};
	for (const display of ["block", "flex", "grid"]) {
		expect(heightOf(`display: ${display}; padding: 8px`, tall)).toBe(64);
		expect(heightOf(`display: ${display}; padding: 8px`, "one line")).toBe(16);
	}
	expect(heightOf("display: flex; flex-direction: column; padding: 8px", tall))
		.toBe(64);
	expect(heightOf("padding: 8px; width: 40px", "two lines")).toBe(48);
	expect(heightOf("padding: 24px 0", tall)).toBe(96);
	expect(heightOf("padding: 16px 0", tall)).toBe(80);
	expect(heightOf("padding: 4px 0", tall)).toBe(48);
	dom.dispose();
});

// A gap left at part of a cell came and went with where its row started, and
// words ran together. One that only just fits keeps its size, so nothing
// wraps or overflows that did not.
test("a gap narrower than a cell shows wherever its row starts", () => {
	const {dom} = make(EIGHT_BY_SIXTEEN);
	const {document} = dom;
	const box = (id: string) => document.getElementById(id)!
		.getBoundingClientRect();
	for (
		const display of [
			"flex",
			"inline-flex",
			"grid; grid-template-columns: auto 1fr",
		]
	) {
		for (let padding = 0; padding < 16; padding += 2) {
			document.body.innerHTML =
				`<div style="display: ${display}; gap: 6px; padding-left: ` +
				`${padding}px"><p id=a style="margin: 0">id</p><i id=b>word</i></div>`;
			expect(box("b").left - box("a").right).toBe(8);
		}
	}
	document.body.innerHTML =
		"<div style=\"display: flex; flex-wrap: wrap; gap: 6px; width: 160px\">" +
		"<p id=a style=\"margin: 0; width: calc(50% - 3px)\">a</p>" +
		"<p id=b style=\"margin: 0; width: calc(50% - 3px)\">b</p></div>";
	expect(box("b").top).toBe(box("a").top);
	dom.dispose();
});

test("every viewport unit is measured from the viewport and follows it", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
	});
	dom.attach();
	const box = dom.document.body.appendChild(dom.document.createElement("div"));
	const check = (width: number, height: number): void => {
		const sides = {
			vw: width,
			vi: width,
			vh: height,
			vb: height,
			vmin: Math.min(width, height),
			vmax: Math.max(width, height),
		};
		for (const [unit, side] of Object.entries(sides)) {
			for (const size of ["", "s", "l", "d"]) {
				box.style.width = `50${size}${unit}`;
				expect(box.getBoundingClientRect().width).toBe(side / 2);
			}
		}
	};
	check(320, 192);
	box.style.height = "calc(100dvh - 32px)";
	expect(box.getBoundingClientRect().height).toBe(160);
	terminal.resize(60, 20);
	await nextFrame(dom);
	expect(box.getBoundingClientRect().height).toBe(288);
	check(480, 320);
	dom.dispose();
});

test("controls of one height are level, whether or not a border shows", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 50, rows: 8}).transport,
		cellSize: {width: 8, height: 16},
	});
	// DuckDuckGo's search form. 40px is two and a half rows.
	const control =
		"box-sizing: border-box; height: 40px; vertical-align: middle;" +
		" padding: 0 8px; border: 1px solid";
	const output = dom.renderANSI(
		"<style>body { margin: 0 }</style>" +
		`<input style="${control} gray; width: 80px" value="query">` +
		`<input type="submit" value="Search" style="${control} transparent">` +
		`<button style="${control} transparent">Go</button>`,
	)!;
	const lines = output
		.replace(/\x1b\[[\d;]*m/g, "")
		.split("\n")
		.map((line) => line.trimEnd());
	expect(lines[1]).toMatch(/^│ query +│ +Search +Go$/);
	expect(lines.slice(3).join("")).toBe("");

	dom.document.body.innerHTML =
		`<input id="a" style="${control} gray">` +
		`<input id="b" type="submit" style="${control} transparent">`;
	const a = dom.document.querySelector("#a")!.getBoundingClientRect();
	const b = dom.document.querySelector("#b")!.getBoundingClientRect();
	expect([a.top, a.height]).toEqual([0, 48]);
	expect([b.top, b.height]).toEqual([0, 48]);
	dom.dispose();
});
