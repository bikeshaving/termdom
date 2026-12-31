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

test("math that waits for an element or a percentage is computed as it was written", async () => {
	await expectComputed([
		["min-width", "calc(0em + 0vw)", "0px"],
		["min-width", "calc(1em - 1em)", "0px"],
		["min-width", "max(calc(1em - 1em), 80px)", "80px"],
		["min-width", "calc(16px + 80px * ((100vw - 320px) / 480px))", "96px"],
		["min-width", "calc(10em * 2px / 1px)", "320px"],
		["min-width", "calc(80px * (100% / 200px))", "40%"],
		["min-width", "calc(100em * (1em / 1px) * (1px / 1em))", "1600px"],
		["min-width", "calc(80px / (1em / 8px))", "40px"],
		["min-width", "calc(80px * sin(atan2(5em, 0px)))", "80px"],
		["min-width", "calc(80px * cos(60deg * sign(1em)))", "40px"],
		["min-width", "calc(1px * tan(atan2(5em, 1px)))", "80px"],
		["min-width", "calc(80px * sin(30deg * (3rem / 16px)))", "80px"],
		["min-width", "clamp(none, 10em, 100px)", "100px"],
		["min-width", "clamp(none, 50%, 100px)", "clamp(none, 50%, 100px)"],
		["min-width", "clamp(50px, 50%, none)", "clamp(50px, 50%, none)"],
		["min-width", "mod(80px, infinity * 1px)", "80px"],
		["min-width", "round(up, 5px, infinity * 1px)", "33554400px"],
		["min-width", "round(5px, infinity * 1px)", "0px"],
		["font-size", "calc(16px * (100vw / 400px))", "32px"],
		["z-index", "calc(infinity)", "33554400"],
		["z-index", "calc(NaN)", "0"],
	]);
	const {dom, box} = await openPage();
	for (const [width, used] of [
		["calc(min(50%, 80px) * (100% / 400px))", 80],
		["calc(1px * (min(50%, 80px) / 1px) * (1em / 1px) / 16)", 80],
		["calc(1px / (1px / min(50%, 80px)))", 80],
		["calc(80px * sin(90deg * sign(50%)))", 80],
		["clamp(none, 50%, 100px)", 104],
	] as const) {
		box.style.width = width;
		expect([width, box.getBoundingClientRect().width]).toEqual([width, used]);
	}
	dom.dispose();
});

test("comments and open blocks in a media query change nothing", async () => {
	const {dom} = await openPage();
	for (const [query, media] of [
		["screen /*c*/", "screen"],
		["/*a*/screen/*b*/", "screen"],
		["screen/**/and/**/(min-width:/**/1px)", "screen and (min-width: 1px)"],
		["(min-width: calc(1px + 2px", "(min-width: calc(1px + 2px))"],
	]) {
		const list = dom.window.matchMedia(query);
		expect([query, list.media, list.matches]).toEqual([query, media, true]);
	}
	dom.dispose();
});

test("a deeply nested var() fallback is dropped, not followed", async () => {
	const {dom, box} = await openPage();
	const nest = (depth: number): string =>
		"var(--a,".repeat(depth) + "50px" + ")".repeat(depth);
	box.style.setProperty("min-width", nest(60));
	const style = dom.window.getComputedStyle(box);
	expect(style.minWidth).toBe("50px");
	box.style.setProperty("min-width", nest(20000));
	const dropped = style.minWidth;
	box.style.setProperty("min-width", "var(--a)");
	expect(dropped).toBe(style.minWidth);
	dom.dispose();
});

test("a grid-template's strings and sizes need no space between them", async () => {
	const {dom, box} = await openPage();
	box.setAttribute(
		"style",
		"display:grid;grid-template:\"a a\"40px\"b c\"48px/1fr 1fr",
	);
	expect(box.style.gridTemplateRows).toBe("40px 48px");
	expect(box.style.gridTemplateAreas).toBe("\"a a\" \"b c\"");
	dom.dispose();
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

test("shorthands take math, any case, and slashes in brackets and strings", async () => {
	const {dom, box} = await openPage();
	const style = dom.window.getComputedStyle(box);
	for (const [property, value, longhand, computed] of [
		["font", "calc(10px + 2px) serif", "font-size", "12px"],
		["font", "12px/calc(1 + 1) serif", "line-height", "2"],
		["font", "12px / 2 \"A / B\", serif", "font-family", "\"A / B\", serif"],
		["grid", "AUTO-FLOW 10px / 20px", "grid-auto-rows", "10px"],
		[
			"grid",
			"[auto-flow] 10px / 20px",
			"grid-template-rows",
			"[auto-flow] 10px",
		],
		["grid", "[a dense] auto-flow / 20px", "grid-auto-flow", "row"],
		["border-radius", "calc(10px / 2) / 5px", "border-top-left-radius", "5px"],
		["transition", "opacity calc(1s + 1s)", "transition-duration", "2s"],
	] as const) {
		box.removeAttribute("style");
		box.style.setProperty(property, value);
		expect([
			value,
			style.getPropertyValue(longhand),
		]).toEqual([value, computed]);
	}
	for (const font of ["/12px serif", "12px/ serif", "12px/2/3 serif", "12px"]) {
		box.removeAttribute("style");
		box.style.font = font;
		expect([font, style.fontSize]).toEqual([font, "16px"]);
	}
	dom.dispose();
});

test("var() is replaced as a function, and not in a string or a URL", async () => {
	const {dom, box} = await openPage();
	const style = dom.window.getComputedStyle(box);
	box.style.setProperty("--a", "3px");
	for (const [property, value, computed] of [
		["content", "\"var(--a)\"", "\"var(--a)\""],
		["background-image", "url(\"var(--a).png\")", "url(\"var(--a).png\")"],
		["min-width", "VAR(--a)", "3px"],
		["min-width", "var(--none, calc(1px + var(--a)))", "4px"],
		["min-width", "calc(var(--a) * var(--none, 2))", "6px"],
		["content", "var(--none, \")\")", "\")\""],
		["min-width", "var(--a", "3px"],
	] as const) {
		box.style.removeProperty("min-width");
		box.style.setProperty(property, value);
		expect([
			value,
			style.getPropertyValue(property),
		]).toEqual([value, computed]);
	}
	dom.dispose();
});

test("media queries are written from their parsed form", async () => {
	const {dom} = await openPage();
	for (const [query, written, matches] of [
		["SCREEN AND (MIN-WIDTH: 1PX)", "screen and (min-width: 1px)", true],
		["all and (min-width:1px)", "(min-width: 1px)", true],
		["not all and (min-width:1px)", "not all and (min-width: 1px)", false],
		[
			"screen/**/and/**/(min-width:/**/1px)",
			"screen and (min-width: 1px)",
			true,
		],
		["(1px<=width<=9999px)", "(1px <= width <= 9999px)", true],
		["(min-aspect-ratio:1/100)", "(min-aspect-ratio: 1 / 100)", true],
		[
			"((min-width:1px) or (NOT (hover)))",
			"((min-width: 1px) or (not (hover)))",
			true,
		],
		["(min-width: 1px", "(min-width: 1px)", true],
		["(min-width: 1px) (color)", "not all", false],
		["(min-width: 1px) and (color) or (hover)", "not all", false],
		["screen and (min-width: 1px) or (color)", "not all", false],
		["screen and", "not all", false],
		["print, , (min-width:1px)", "print, not all, (min-width: 1px)", true],
	] as const) {
		const list = dom.window.matchMedia(query);
		expect([
			query,
			list.media,
			list.matches,
		]).toEqual([query, written, matches]);
	}
	dom.dispose();
});

test("a declaration's name, value and !important are read as tokens", async () => {
	const {dom, box} = await openPage();
	for (const [text, property, value, priority] of [
		["content: \"; color: red\"", "content", "\"; color: red\"", ""],
		["content: \"!important\"", "content", "\"!important\"", ""],
		["color: red ! /**/ IMPORTANT", "color", "red", "important"],
		["/* a: b; */ color: red", "color", "red", ""],
		["--a: {b: c; d: e}; color: red", "color", "red", ""],
		["@media x { color: blue } color: red", "color", "red", ""],
		["a { color: blue } color: green; color: red", "color", "red", ""],
	] as const) {
		box.setAttribute("style", text);
		expect([
			text,
			box.style.getPropertyValue(property),
			box.style.getPropertyPriority(property),
		]).toEqual([text, value, priority]);
	}
	dom.dispose();
});

test("colors take every number and angle CSS writes", async () => {
	await expectComputed([
		["color", "hsl(1.2e2deg 100% 50%)", "rgb(0, 255, 0)"],
		["color", "hsl(-240 100% 50%)", "rgb(0, 255, 0)"],
		["color", "hsl(.5turn, 100%, 50%)", "rgb(0, 255, 255)"],
		["color", "rgb(1e2 0 0)", "rgb(100, 0, 0)"],
		["color", "rgb(255,0,0,.5)", "rgba(255, 0, 0, 0.5)"],
		["color", "rgb(from rgb(1 2 3) b g r)", "rgb(3, 2, 1)"],
	]);
});

test("generated content is its strings, without its spoken alternative", async () => {
	const terminal = new MockProcess({cols: 40, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML =
		"<style>p { counter-reset: a 3 }" +
		"p::before { content: \"(\\\") \" counter(a, decimal) \" \" attr(title)" +
		" / \"spoken\" }</style>";
	dom.document.body.innerHTML = "<p title=\"t; )\">text</p>";
	await nextFrame(dom);
	expect(terminal.getVisibleText()).toContain("(\") 3 t; )text");
	expect(terminal.getVisibleText()).not.toContain("spoken");
	dom.dispose();
});
