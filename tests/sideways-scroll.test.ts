/**
 * The page's own sideways scroll: a document wider than the terminal moves
 * under it by whole columns, for scripts, the wheel and the arrow keys.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const LINE = "0123456789abcdefghijklmnopqrstuvwxyzABCD";

async function open(
	html: string,
): Promise<{
	terminal: MockProcess;
	dom: TermDOM;
	row(index: number): string;
	send(data: string): Promise<void>;
	settle(): Promise<void>;
}> {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport, html});
	await dom.attach();
	const settle = async (): Promise<void> => {
		await new Promise((resolve) => setTimeout(resolve, 0));
		await nextFrame(dom);
		await nextFrame(dom);
	};
	await settle();
	return {
		terminal,
		dom,
		row: (index) => terminal.getVisibleText().split("\n")[index].trimEnd(),
		send: (data) => {
			terminal.stdin.simulateResponse(data);
			return settle();
		},
		settle,
	};
}

const wide = `<div id="wide" style="width: 40px">${LINE}</div>`;

test("a script scrolls the page sideways and reads back a clamped offset", async () => {
	const {dom, row, settle} = await open(wide);
	const {window, document} = dom;
	let scrolls = 0;
	document.addEventListener("scroll", () => scrolls++);
	window.scrollTo(5, 0);
	expect(window.scrollX).toBe(5);
	expect(document.documentElement.scrollLeft).toBe(5);
	await settle();
	expect(row(0)).toBe(LINE.slice(5, 25));
	expect(scrolls).toBe(1);
	window.scrollBy(100, 0);
	expect(window.scrollX).toBe(20);
	await settle();
	expect(row(0)).toBe(LINE.slice(20));
	// An omitted axis stays where it is.
	window.scrollTo({top: 0});
	expect(window.scrollX).toBe(20);
	document.documentElement.scrollLeft = -3;
	expect(window.scrollX).toBe(0);
	dom.dispose();
});

test("a page no wider than the terminal stays put", async () => {
	const {dom, send} = await open("<p>short</p>");
	dom.window.scrollTo(5, 0);
	expect(dom.window.scrollX).toBe(0);
	await send("\x1b[<67;2;1M");
	expect(dom.window.scrollX).toBe(0);
	dom.dispose();
});

test("the wheel, Shift with it and the arrow keys scroll the page sideways", async () => {
	const {dom, row, send} = await open(wide);
	await send("\x1b[<67;2;1M");
	expect(dom.window.scrollX).toBe(3);
	expect(row(0)).toBe(LINE.slice(3, 23));
	await send("\x1b[<69;2;1M");
	expect(dom.window.scrollX).toBe(6);
	await send("\x1b[<66;2;1M");
	expect(dom.window.scrollX).toBe(3);
	await send("\x1b[C");
	expect(dom.window.scrollX).toBe(6);
	await send("\x1b[D");
	await send("\x1b[D");
	await send("\x1b[D");
	expect(dom.window.scrollX).toBe(0);
	dom.dispose();
});

test("a box takes a sideways notch until its end, then the page does", async () => {
	const {dom, send} = await open(
		'<div id="box" style="width: 10px; overflow-x: auto; white-space: pre">' +
			`${LINE.slice(0, 13)}</div>${wide}`,
	);
	const box = dom.document.getElementById("box")!;
	await send("\x1b[<67;2;1M");
	expect([box.scrollLeft, dom.window.scrollX]).toEqual([3, 0]);
	await send("\x1b[<67;2;1M");
	expect([box.scrollLeft, dom.window.scrollX]).toEqual([3, 3]);
	dom.dispose();
});

test("overflow-x: hidden on the page stops the wheel and not a script", async () => {
	const {dom, send} =
		await open(`<style>body { overflow-x: hidden }</style>${wide}`);
	await send("\x1b[<67;2;1M");
	await send("\x1b[C");
	expect(dom.window.scrollX).toBe(0);
	dom.window.scrollTo(4, 0);
	expect(dom.window.scrollX).toBe(4);
	dom.dispose();
});

test("fixed and sticky boxes keep their column, and backgrounds fill the screen", async () => {
	const {terminal, dom, row, settle} = await open(
		"<style>html { background: #102030 }</style>" +
			'<div style="position: fixed; top: 1px; left: 0">fixed</div>' +
			`${wide}<p style="margin: 0">&nbsp;</p>` +
			'<div style="width: 40px"><div style="position: sticky; left: 0; ' +
			'width: 5px">stuck</div></div>',
	);
	dom.window.scrollTo(7, 0);
	await settle();
	expect(row(0)).toBe(LINE.slice(7, 27));
	expect(row(1)).toBe("fixed");
	expect(row(2)).toBe("stuck");
	const buffer = terminal.terminal.buffer.active;
	const line = buffer.getLine(buffer.viewportY + 1)!;
	for (const col of [0, 12, 19]) {
		expect(line.getCell(col)!.getBgColor()).toBe(0x102030);
	}
	dom.dispose();
});

test("clicks, points and rects follow the page across", async () => {
	const {dom, send, settle} = await open(
		'<div style="width: 40px; height: 1px; padding-left: 30px">' +
			'<button id="far" style="all: unset">far</button></div>' +
			'<button id="bar" style="all: unset; position: fixed; top: 2px; ' +
			'left: 4px">bar</button>',
	);
	const {document} = dom;
	const far = document.getElementById("far")!;
	const bar = document.getElementById("bar")!;
	const clicks: Array<[string, number, number]> = [];
	document.addEventListener("click", (event) => {
		clicks.push([
			(event.target as Element).id,
			event.clientX,
			event.pageX - event.clientX,
		]);
	});
	dom.window.scrollTo(20, 0);
	await settle();
	expect(far.getBoundingClientRect().left).toBe(10);
	expect(bar.getBoundingClientRect().left).toBe(4);
	expect(document.elementFromPoint(11, 0)).toBe(far);
	expect(document.elementFromPoint(5, 2)).toBe(bar);
	await send("\x1b[<0;12;1M\x1b[<0;12;1m");
	await send("\x1b[<0;6;3M\x1b[<0;6;3m");
	expect(clicks).toEqual([["far", 11, 20], ["bar", 5, 20]]);
	dom.dispose();
});

test("scrollIntoView and typing bring a far column into view", async () => {
	const {dom, send, settle} = await open(
		'<div style="width: 60px; padding-left: 30px">' +
			'<input id="field" style="width: 8px"></div>',
	);
	const field = dom.document.getElementById("field") as HTMLInputElement;
	field.scrollIntoView({block: "nearest", inline: "nearest"});
	const left = field.getBoundingClientRect().left;
	expect(left).toBeGreaterThanOrEqual(0);
	expect(field.getBoundingClientRect().right).toBeLessThanOrEqual(20);
	field.focus();
	dom.window.scrollTo(0, 0);
	await settle();
	await send("a");
	expect(field.value).toBe("a");
	expect(dom.window.scrollX).toBeGreaterThan(0);
	dom.dispose();
});

test("a click in a fixed field lands on its letter on a scrolled page", async () => {
	const {dom, send, settle} = await open(
		'<input id="field" value="abcdef" style="all: unset; width: 10px; ' +
			'position: fixed; top: 1px; left: 2px">' +
			`${wide}<div style="height: 30px">tall</div>`,
	);
	const field = dom.document.getElementById("field") as HTMLInputElement;
	dom.window.scrollTo(9, 5);
	await settle();
	await send("\x1b[<0;6;2M\x1b[<0;6;2m");
	expect(dom.document.activeElement).toBe(field);
	expect(field.selectionStart).toBe(3);
	// The field is on screen already, so typing leaves the page alone.
	await send("X");
	expect(field.value).toBe("abcXdef");
	expect([dom.window.scrollX, dom.window.scrollY]).toEqual([9, 5]);
	dom.dispose();
});

test("a page that narrows is clamped, and going back restores its column", async () => {
	const {dom, settle} = await open(wide);
	const {window, document} = dom;
	window.scrollTo(12, 0);
	window.history.pushState(null, "", "#next");
	window.scrollTo(0, 0);
	window.history.back();
	await settle();
	expect(window.scrollX).toBe(12);
	(document.getElementById("wide") as HTMLElement).style.width = "25px";
	document.getElementById("wide")!.textContent = "narrow";
	await settle();
	expect(window.scrollX).toBe(5);
	dom.dispose();
});

test("a frame's page scrolls sideways before the page it is in", async () => {
	const {dom, row, send} = await open(
		'<iframe style="border: 0; width: 15px; height: 2px" srcdoc="' +
			"<body style='margin: 0'><div style='width: 18px'>" +
			`${LINE.slice(0, 18)}</div>"></iframe>${wide}`,
	);
	const inner = dom.document.querySelector("iframe")!.contentWindow!;
	await send("\x1b[<67;2;1M");
	expect([inner.scrollX, dom.window.scrollX]).toEqual([3, 0]);
	expect(row(0)).toBe(LINE.slice(3, 18));
	await send("\x1b[<67;2;1M");
	expect([inner.scrollX, dom.window.scrollX]).toEqual([3, 3]);
	expect(row(0)).toBe(LINE.slice(6, 18));
	dom.dispose();
});

test("static output is the same however far the page is scrolled", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"width: 40px\">" +
		"<div style=\"position: sticky; left: 0; top: 0; width: 3px\">STK</div>" +
		"<div>row</div>".repeat(12) +
		"</div><div style=\"position: fixed; left: 0; top: 2px\">FIX</div>";
	await dom.attach();
	await nextFrame(dom);
	const before = dom.renderANSI();
	expect(before).toContain("STK");
	expect(before).not.toContain("FIX");
	dom.window.scrollTo(7, 4);
	await nextFrame(dom);
	const shown = terminal.getVisibleText();
	expect(dom.renderANSI()).toBe(before);
	expect([dom.window.scrollX, dom.window.scrollY]).toEqual([7, 4]);
	dom.document.body.append("more");
	await nextFrame(dom);
	expect(terminal.getVisibleText()).toBe(shown);
	dom.dispose();
});

test("a sticky box in a fixed one stays put when the page scrolls", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"width: 40px; height: 12px\"></div>" +
		"<div style=\"position: fixed; left: 0; top: 1px; width: 20px; height: 4px\">" +
		"<div style=\"position: sticky; left: 0; top: 0; width: 4px\">STK</div></div>";
	await dom.attach();
	await nextFrame(dom);
	dom.window.scrollTo(7, 3);
	await nextFrame(dom);
	const lines = terminal.getVisibleText().split("\n");
	expect(lines.findIndex((line) => line.startsWith("STK"))).toBe(1);
	dom.dispose();
});

test("a frame's page scrolls back when it shrinks or the frame grows", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<iframe style=\"width: 10px; height: 3px; border: 0\" srcdoc='" +
		"<body style=\"margin: 0\"><div style=\"width: 40px; height: 12px\">wide" +
		"</div></body>'></iframe>";
	await dom.attach();
	await nextFrame(dom);
	await new Promise((resolve) => setTimeout(resolve, 0));
	await nextFrame(dom);
	const frame = dom.document.querySelector("iframe")!;
	const view = frame.contentWindow!;
	view.scrollTo(30, 9);
	await nextFrame(dom);
	expect([view.scrollX, view.scrollY]).toEqual([30, 9]);
	frame.style.width = "20px";
	frame.style.height = "5px";
	await nextFrame(dom);
	await nextFrame(dom);
	expect([view.scrollX, view.scrollY]).toEqual([20, 7]);
	const box = frame.contentDocument!.querySelector("div")!;
	box.removeAttribute("style");
	box.textContent = "short";
	await nextFrame(dom);
	await nextFrame(dom);
	expect([view.scrollX, view.scrollY]).toEqual([0, 0]);
	expect(terminal.getVisibleText()).toContain("short");
	dom.dispose();
});
