import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

test("a percentage resolves against the containing block, not the root", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 20}).transport,
		html: `<!DOCTYPE html><html><body>
			<div style="width: 20ch"><div id="block" style="width: 50%; height: 1px"></div></div>
			<div style="display: flex; width: 20ch"><div id="item" style="width: 50%; height: 1px"></div></div>
			<div style="width: 20ch; padding-left: 4ch"><div id="padded" style="width: 50%; padding-left: 25%; height: 1px"></div></div>
			<div style="width: 20ch; height: 4px"><div id="tall" style="height: 50%"></div></div>
			<div style="position: relative; width: 20ch; height: 2px"><div id="absolute" style="position: absolute; width: 50%; left: 25%; height: 1px"></div></div>
		</body></html>`,
	});
	await nextFrame(dom);
	const rect = (id: string): DOMRect =>
		dom.document.getElementById(id)!.getBoundingClientRect();
	expect(rect("block").width).toBe(10);
	expect(rect("item").width).toBe(10);
	expect(rect("padded").width).toBe(8);
	expect(rect("tall").height).toBe(2);
	expect(rect("absolute").width).toBe(10);
	expect(rect("absolute").left).toBe(5);
	dom.dispose();
});

test("a math function holding a percentage resolves against the containing block", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 20}).transport,
		html: `<!DOCTYPE html><html><body style="margin: 0">
			<div style="width: 40ch">
				<div id="calc" style="width: calc(50% - 4ch)">a</div>
				<div id="min" style="width: min(100%, 16ch)">a</div>
				<div id="max" style="width: max(50%, 16ch)">a</div>
				<div id="clamp" style="width: clamp(8ch, 50%, 12ch)">a</div>
				<div id="nested" style="width: calc(min(100%, 16ch) * 2 + 2ch)">a</div>
				<div id="absolute" style="width: min(16ch, 32ch)">a</div>
				<div id="cap" style="max-width: min(50%, 30ch)">a</div>
				<div id="floor" style="width: 4ch; min-width: calc(25% + 2ch)">a</div>
				<div id="padded" style="padding-left: calc(10% + 1ch)"><div id="inside">a</div></div>
				<div id="negative" style="width: calc(10% - 20ch)">a</div>
				<input id="input" style="width: calc(100% - 10ch)">
			</div>
			<div style="display: flex; width: 40ch">
				<div id="item" style="width: calc(50% - 4ch)">a</div>
				<div id="basis" style="flex: 0 0 min(100%, 10ch)">a</div>
			</div>
			<div style="position: relative; width: 40ch; height: 1px">
				<div id="inset" style="position: absolute; left: calc(50% - 4ch); width: min(50%, 6ch)">a</div>
			</div>
		</body></html>`,
	});
	await nextFrame(dom);
	const rect = (id: string): DOMRect =>
		dom.document.getElementById(id)!.getBoundingClientRect();
	expect(rect("calc").width).toBe(16);
	expect(rect("min").width).toBe(16);
	expect(rect("max").width).toBe(20);
	expect(rect("clamp").width).toBe(12);
	expect(rect("nested").width).toBe(34);
	expect(rect("absolute").width).toBe(16);
	expect(rect("cap").width).toBe(20);
	expect(rect("floor").width).toBe(12);
	expect(rect("inside").left).toBe(5);
	expect(rect("negative").width).toBe(0);
	expect(rect("input").width).toBe(30);
	expect(rect("item").width).toBe(16);
	expect(rect("basis").width).toBe(10);
	expect(rect("inset").left).toBe(16);
	expect(rect("inset").width).toBe(6);
	dom.dispose();
});

test("a math function's lengths are px where a cell is more than one", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 20}).transport,
		cellSize: {width: 8, height: 16},
		html: `<!DOCTYPE html><html><body style="margin: 0">
			<div id="min" style="width: min(100%, 160px)">a</div>
			<div id="calc" style="width: calc(50% - 16px)">a</div>
			<input id="input" style="width: calc(100% - 80px)">
		</body></html>`,
	});
	await nextFrame(dom);
	const rect = (id: string): DOMRect =>
		dom.document.getElementById(id)!.getBoundingClientRect();
	expect(rect("min").width).toBe(160);
	expect(rect("calc").width).toBe(304);
	expect(rect("input").width).toBe(560);
	dom.dispose();
});

// Taken out of flow, an inline-block is a block, and its width and
// height apply as a block's do: an inline-block element, and a form
// control, which is one.
test("an absolutely positioned inline-block or form control takes its width and height", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 20}).transport,
		html: `<!DOCTYPE html><html><body style="margin: 0">
			${
				[["box", `<span id="box" style="display: inline-block; position: absolute; top: 0; left: 0; width: 100%; height: 100%">x</span>`], ["check", `<input type="checkbox" id="check" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; margin: 0; padding: 0">`], ["text", `<input id="text" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; margin: 0; padding: 0">`], ["button", `<button id="button" style="position: absolute; top: 0; left: 0; width: 50%; height: 1px">b</button>`], ["fixed", `<input type="checkbox" id="fixed" style="position: fixed; top: 0; right: 0; width: 6ch; height: 2px">`]].map(
					([, html]) => `<div style="position: relative; width: 20ch; height: 2px">${html}</div>`,
				).join("")
			}
		</body></html>`,
	});
	await nextFrame(dom);
	const size = (id: string): string => {
		const {width, height} = dom.document.getElementById(id)!
			.getBoundingClientRect();
		return `${width}x${height}`;
	};
	expect(size("box")).toBe("20x2");
	expect(size("check")).toBe("20x2");
	expect(size("text")).toBe("20x2");
	expect(size("button")).toBe("10x1");
	expect(size("fixed")).toBe("6x2");
	dom.dispose();
});

test("a percentage of a flex container sized to its content counts as auto in finding that size", async () => {
	const outers = [
		"display: inline-block",
		"display: inline-flex",
		"float: left",
		"position: absolute",
	];
	const cases: Array<[string, string, number]> = [
		["display: flex", "width: 100%", 4],
		["display: flex", "width: 50%", 2],
		["display: flex", "flex-basis: 100%", 4],
		["display: flex", "min-width: 100%", 4],
		["display: flex", "max-width: 50%", 2],
		["display: flex", "width: calc(100% - 1ch)", 3],
		["display: inline-flex", "width: 100%", 4],
		["display: flex; flex-wrap: wrap", "width: 100%", 4],
		["display: flex; flex-direction: column", "width: 100%", 4],
		["display: flex; flex-direction: column", "width: 50%", 2],
	];
	for (const outer of outers) {
		for (const [container, item, width] of cases) {
			const dom = new TermDOM({
				transport: new MockProcess({cols: 40, rows: 8}).transport,
			});
			dom.document.body.innerHTML =
				`<div id=outer style="${outer}"><div style="${container}">` +
				`<div id=item style="${item}">text</div></div></div>`;
			await nextFrame(dom);
			const widthOf = (id: string): number =>
				dom.document.getElementById(id)!.getBoundingClientRect().width;
			expect([outer, container, item, widthOf("outer"), widthOf("item")])
				.toEqual([outer, container, item, 4, width]);
			dom.dispose();
		}
	}
});

test("a full-width flex item leaves its content-sized container beside the text after it", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<span style=\"display: inline-flex\"><span style=\"display: flex\">" +
		"<div style=\"width: 100%\">X</div></span><span>text</span></span>";
	await nextFrame(dom);
	expect(terminal.getVisibleText()).toContain("Xtext");
	dom.dispose();
});

test("round(), abs() and the other math functions compute", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 4}).transport,
	});
	const {document} = dom;
	document.body.innerHTML = "<div style=\"--size: 47px\">text</div>";
	const box = document.body.firstElementChild as HTMLElement;
	const cases: Array<[string, number]> = [
		["round(var(--size) * 1, 10px)", 50],
		["round(up, 41px, 10px)", 50],
		["round(down, 49px, 10px)", 40],
		["round(to-zero, 49px, 10px)", 40],
		["mod(-3px, 10px)", 7],
		["calc(20px + rem(-3px, 10px))", 17],
		["abs(-8px)", 8],
		["calc(8px * sign(-2) * -1)", 8],
		["hypot(30px, 40px)", 50],
		["calc(8px * sqrt(4))", 16],
		["calc(2px * pow(2, 3))", 16],
		["max(4px, min(9px, 12px))", 9],
		// One this doesn't know is no value, not its argument.
		["calc(8px * cos(4))", 80],
	];
	for (const [width, columns] of cases) {
		box.style.width = width;
		expect([width, box.getBoundingClientRect().width])
			.toEqual([width, columns]);
	}
	dom.dispose();
});

test("a percentage height applies to a box on a line in a set height", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 30}).transport,
		html: `<!DOCTYPE html><html><body>
			<div id="around" style="height: 6px">
				<canvas id="canvas" width="4" height="2" style="height: 100%"></canvas>
				<b id="box" style="display: inline-block; height: 50%">a</b>
				<span><b id="least" style="display: inline-block; min-height: 50%">a</b></span>
			</div>
			<div style="height: 8px; padding: 1px; box-sizing: border-box">
				<p style="height: 50%"><canvas id="nested" width="4" height="9" style="max-height: 100%"></canvas></p>
			</div>
			<div><canvas id="free" width="4" height="2" style="height: 100%"></canvas></div>
		</body></html>`,
	});
	await nextFrame(dom);
	const size = (id: string): [number, number] => {
		const {width, height} =
			dom.document.getElementById(id)!.getBoundingClientRect();
		return [width, height];
	};
	expect(size("canvas")).toEqual([12, 6]);
	expect(size("box")).toEqual([1, 3]);
	expect(size("least")).toEqual([1, 3]);
	expect(size("nested")[1]).toBe(3);
	expect(size("free")).toEqual([4, 2]);
	dom.document.getElementById("around")!.style.height = "4px";
	await nextFrame(dom);
	expect(size("canvas")).toEqual([8, 4]);
	expect(size("box")).toEqual([1, 2]);
	dom.document.getElementById("around")!.style.height = "";
	await nextFrame(dom);
	expect(size("canvas")).toEqual([4, 2]);
	dom.dispose();
});

test("a replaced box with a percentage maximum adds nothing to a min-content width", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 10}).transport,
	});
	for (const display of ["inline-block", "block"]) {
		for (const [style, width] of [
			["width: 10px; max-width: 50%", 0],
			["max-width: 100%", 0],
			["width: 10px", 10],
		] as const) {
			dom.document.body.innerHTML =
				`<div style="width: min-content"><canvas style="display: ${display}; ` +
				`${style}"></canvas></div>`;
			expect(dom.document.querySelector("div")!.clientWidth).toBe(width);
		}
	}
	dom.dispose();
});
