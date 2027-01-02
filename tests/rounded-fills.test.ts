/** A filled box with a border-radius and no visible border has cut corners. */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {CellPainter} from "../src/internal/cells.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const PAGE = "<style>body { margin: 0 } div { background: #36f }</style>";

function make(cellSize = {width: 8, height: 16}): TermDOM {
	return new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
		colorDepth: "rgb",
		cellSize,
	});
}

// The box as text, a filled cell as a full block.
function draw(html: string): string[] {
	const dom = make();
	const output = dom.renderANSI(PAGE + html)!;
	dom.dispose();
	let filled = false;
	let text = "";
	for (const [, sgr, char] of output.matchAll(/\x1b\[([\d;]*)m|([^\x1b])/g)) {
		if (sgr === undefined) {
			text += filled && char === " " ? "█" : char;
		} else {
			filled = sgr.includes("48;2") || (filled && !/^(0?|.*\b49)$/.test(sgr));
		}
	}
	return text.split("\n").map((line) => line.trimEnd()).filter(Boolean);
}

test("a long radius makes a pill", () => {
	expect(
		draw("<div style='width: 80px; height: 48px; border-radius: 999px'></div>"),
	).toEqual(["▗▟██████▙▖", "██████████", "▝▜██████▛▘"]);
});

test("a box under three rows tall stays square", () => {
	expect(
		draw("<div style='width: 80px; height: 32px; border-radius: 999px'></div>"),
	).toEqual(["██████████", "██████████"]);
});

test("each corner follows its own radius", () => {
	expect(
		draw(
			"<div style='width: 80px; height: 48px; border-radius: 24px 0 12px 0'></div>",
		),
	).toEqual(["▗▟████████", "██████████", "█████████▛"]);
});

test("a percentage is of the box, and a small radius cuts nothing", () => {
	expect(
		draw("<div style='width: 96px; height: 96px; border-radius: 50%'></div>"),
	).toEqual([
		"  ▄▟████▙▄",
		"▗██████████▖",
		"████████████",
		"████████████",
		"▝██████████▘",
		"  ▀▜████▛▀",
	]);
	expect(
		draw("<div style='width: 32px; height: 32px; border-radius: 4px'></div>"),
	).toEqual(["████", "████"]);
});

test("the rest of a corner shows what is behind the box", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: {width: 8, height: 16},
		html:
			"<style>body { margin: 0 }</style><div style='background: #123456'>" +
			"<div id='box' style='background: #ff8800; width: 80px; height: 48px;" +
			" border-radius: 999px'></div></div>",
	});
	dom.attach();
	await nextFrame(dom);
	await new Promise<void>((resolve) => terminal.terminal.write("", resolve));
	const cell = terminal.terminal.buffer.active.getLine(0)!.getCell(0)!;
	expect(cell.getChars()).toBe("▗");
	expect(cell.getFgColor()).toBe(0xff8800);
	expect(cell.getBgColor()).toBe(0x123456);

	dom.document.getElementById("box")!.style.borderRadius = "0";
	await nextFrame(dom);
	await new Promise<void>((resolve) => terminal.terminal.write("", resolve));
	const square = terminal.terminal.buffer.active.getLine(0)!.getCell(0)!;
	expect(square.getChars().trim()).toBe("");
	expect(square.getBgColor()).toBe(0xff8800);
	await dom.dispose();
});

test("a visible border keeps its line over the fill", () => {
	const html = (border: string) =>
		"<div style='width: 80px; height: 48px; box-sizing: border-box;" +
		` border-radius: 999px; ${border}'></div>`;
	expect(draw(html("border: 1px solid #fff"))).toEqual([
		"╭────────╮",
		"│████████│",
		"╰────────╯",
	]);
	expect(draw(html("border-bottom: 1px solid #fff"))[2]).toBe("──────────");
});

test("a corner of the color behind it is filled, not drawn", () => {
	expect(
		draw(
			"<div style='width: 80px; height: 48px'>" +
				"<div style='height: 48px; border-radius: 999px'></div></div>",
		),
	).toEqual(["██████████", "██████████", "██████████"]);
});

test("a corner millions of cells wide is drawn only where it shows", () => {
	const {getIndex} = CellPainter.prototype;
	let count = 0;
	CellPainter.prototype.getIndex = function (row, col) {
		count++;
		return getIndex.call(this, row, col);
	};
	try {
		draw(
			"<div style='width: 33000000px; height: 48px; " +
				"border-radius: 16000000px / 24px'></div>",
		);
	} finally {
		CellPainter.prototype.getIndex = getIndex;
	}
	expect(count).toBeLessThan(1000);
});
