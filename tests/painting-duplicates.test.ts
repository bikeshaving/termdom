/**
 * Painting and input rules that were written in more than one place and gave
 * different answers: each case here is one that a copy got wrong.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.ts";

// The columns of a row that are red.
function redColumns(terminal: MockProcess, row: number): number[] {
	const buffer = terminal.terminal.buffer.active;
	const line = buffer.getLine(buffer.viewportY + row)!;
	return Array.from({length: line.length}, (_, col) => col)
		.filter((col) => line.getCell(col)!.getBgColor() === 0xff0000);
}

async function open(
	html: string,
	cellSize?: {width: number; height: number},
	head = "",
): Promise<{dom: TermDOM; terminal: MockProcess; document: Document}> {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize,
		html: `<!doctype html><head>${head}</head><body>${html}</body>`,
	});
	dom.attach();
	await nextFrame(dom);
	return {dom, terminal, document: dom.document};
}

test("Tab passes a field that a fieldset disables", async () => {
	const {dom, terminal, document} = await open(
		"<a id=a href=x>a</a><fieldset disabled><input></fieldset>" +
		"<button id=b>b</button>",
	);
	for (const id of ["a", "b"]) {
		(terminal.stdin as any).emit("data", Buffer.from("\t"));
		await inputDispatched();
		expect(document.activeElement?.id).toBe(id);
	}
	dom.dispose();
});

test("a press focuses an element that only a script can focus", async () => {
	const {dom, terminal, document} = await open("<div id=d tabindex=-1>d</div>");
	(terminal.stdin as any).emit("data", Buffer.from("\x1b[<0;1;1M\x1b[<0;1;1m"));
	await inputDispatched();
	expect(document.activeElement?.id).toBe("d");
	dom.dispose();
});

test("an arc's two flags need no space between or after them", async () => {
	const {dom, document} = await open("<canvas width=12 height=12></canvas>");
	const ctx = document.querySelector("canvas")!.getContext("2d")!;
	const draw = (path: string): number[] => {
		ctx.clearRect(0, 0, 12, 12);
		ctx.fill(new dom.window.Path2D(path));
		return [...ctx.getImageData(0, 0, 12, 12).data];
	};
	const spaced = draw("M0 5a5 5 0 0 1 10 0z");
	expect(spaced.some((value) => value !== 0)).toBe(true);
	expect(draw("M0 5a5 5 0 0110 0z")).toEqual(spaced);
	dom.dispose();
});

test("object-position is in CSS pixels whatever a cell's size", async () => {
	const {dom, terminal, document} = await open(
		"<canvas width=8 height=16 style='display:block;width:160px;" +
		"height:16px;object-fit:none;object-position:80px 0'></canvas>",
		{width: 8, height: 16},
	);
	const ctx = document.querySelector("canvas")!.getContext("2d")!;
	ctx.fillStyle = "red";
	ctx.fillRect(0, 0, 8, 16);
	await nextFrame(dom);
	expect(redColumns(terminal, 0)).toEqual([10]);
	dom.dispose();
});

test("text a canvas measures is as wide as the clusters it draws", async () => {
	const {dom, document} = await open("<canvas width=20 height=4></canvas>");
	const ctx = document.querySelector("canvas")!.getContext("2d")!;
	const family = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}";
	expect(ctx.measureText(family).width).toBe(ctx.measureText("漢").width);
	dom.dispose();
});

test("an image on the root keeps the body's background to its box", async () => {
	const {dom, terminal} = await open(
		"b",
		undefined,
		"<style>html{background-image:url(data:,x)}" +
		"body{background:red;width:5ch}</style>",
	);
	expect(redColumns(terminal, 0)).toEqual([0, 1, 2, 3, 4]);
	expect(redColumns(terminal, 5)).toEqual([]);
	dom.dispose();
});
