import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

// A page with a 16px font, 8px by 16px cells and a box 400px wide.
async function openPage(): Promise<{dom: TermDOM; box: HTMLElement}> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 100, rows: 30}).transport,
		cellSize: {width: 8, height: 16},
	});
	dom.document.body.innerHTML =
		"<div style=\"width: 400px; position: relative\"><div>text</div></div>";
	await nextFrame(dom);
	return {
		dom,
		box: dom.document.body.firstElementChild!.firstElementChild as HTMLElement,
	};
}

async function expectComputed(
	cases: ReadonlyArray<readonly [string, string, string]>,
): Promise<void> {
	const {dom, box} = await openPage();
	const style = dom.window.getComputedStyle(box);
	for (const [property, value, computed] of cases) {
		box.removeAttribute("style");
		box.style.setProperty(property, value);
		expect([property, value, style.getPropertyValue(property)])
			.toEqual([property, value, computed]);
	}
	dom.dispose();
}

test("a math function computes to one length, or to what waits for a percentage", async () => {
	await expectComputed([
		["min-width", "calc(1e1px + 2px)", "12px"],
		["min-width", "calc(100% - (10px + 2em))", "calc(100% - 42px)"],
		["min-width", "min(50%, 90px)", "min(50%, 90px)"],
		["min-width", "round(30%, 1em)", "round(30%, 16px)"],
		["min-width", "calc(10px*2 + 4px)", "24px"],
		["min-width", "calc(-1 * (10px - 50px))", "40px"],
		["min-width", "calc(100px / (5px / 1px))", "20px"],
		["min-width", "clamp(none, 30px, 20px)", "20px"],
		["min-width", "round(up, 1em, 10px)", "20px"],
		["min-width", "calc(sign(-1em) * -9px)", "9px"],
		["min-width", "calc(80px * sin(90deg))", "80px"],
		["min-width", "calc(80px * cos(0))", "80px"],
		["min-width", "calc(80px * log(8, 2))", "240px"],
		["min-width", "CALC(1PX + 2PX)", "3px"],
		["z-index", "calc(1 + 2)", "3"],
		["order", "round(2.6)", "3"],
		["opacity", "calc(1 / 2)", "0.5"],
		["font-weight", "calc(300 + 400)", "700"],
		["color", "rgb(calc(100 + 55) 0 0)", "rgb(155, 0, 0)"],
		["color", "rgb(calc(50% + 10%) 0 0)", "rgb(153, 0, 0)"],
		["color", "rgb(0 0 0 / calc(1 / 2))", "rgba(0, 0, 0, 0.5)"],
		["color", "hsl(calc(60deg * 2) 100% 50%)", "rgb(0, 255, 0)"],
	]);
});

test("math of the wrong type is refused", async () => {
	const {dom, box} = await openPage();
	for (const width of [
		"calc(1px + 2)",
		"calc(2 * 3)",
		"calc(1px * 1px)",
		"max(0, 5px)",
		"calc(1px + 1deg)",
		"round(5px)",
		"calc(1px 2px)",
	]) {
		box.style.width = "7px";
		box.style.width = width;
		expect([width, box.style.width]).toEqual([width, "7px"]);
		expect([width, dom.window.CSS.supports("width", width)])
			.toEqual([width, false]);
	}
	dom.dispose();
});

test("text that looks like a length or a function in a name, a string or a URL is kept", async () => {
	await expectComputed([
		["grid-template-columns", "[a2em] 1em", "[a2em] 16px"],
		["content", "\"2em calc(1px + 1px)\"", "\"2em calc(1px + 1px)\""],
		["content", "\"light-dark(red, blue)\"", "\"light-dark(red, blue)\""],
		["background-image", "url(\"photo(1).png\")", "url(\"photo(1).png\")"],
		["background-image", "url(\"a-2em.png\")", "url(\"a-2em.png\")"],
		[
			"background-image",
			"url(\"light-dark(a, b).png\")",
			"url(\"light-dark(a, b).png\")",
		],
	]);
});

test("a percentage works in every math function a layout uses", async () => {
	const {dom, box} = await openPage();
	for (const [width, used] of [
		["round(30%, 50px)", 104],
		["abs(-25%)", 104],
		["hypot(30%, 160px)", 200],
		["mod(50%, 152px)", 48],
		["calc(50% - min(10%, 40px))", 160],
	] as const) {
		box.style.width = width;
		expect([width, box.getBoundingClientRect().width]).toEqual([width, used]);
	}
	dom.dispose();
});

test("inset() and rect() clip by lengths with math in them", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"width: 10px; clip-path: inset(0 calc(10% + 2px) 0 0)\">" +
		"abcdefghij</div><div style=\"position: absolute; clip: " +
		"rect(0, calc(1px + 2px), 1px, 0)\">klmnop</div>";
	await nextFrame(dom);
	expect(terminal.getVisibleText().split("\n").map((line) => line.trim()))
		.toEqual(expect.arrayContaining(["abcdefg", "klm"]));
	dom.dispose();
});
