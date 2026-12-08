/**
 * light-dark() (CSS Color 5 §4) picks its first color in a light scheme
 * and its second in a dark one, by the element's used color scheme (CSS
 * Color Adjust 1 §2.2): its color-scheme, and the preferred scheme where
 * that names both.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame, scriptReplies} from "./test-utils.ts";

type Scheme = "light" | "dark";

async function open(
	css: string,
	body: string,
	colorScheme: Scheme = "dark",
): Promise<{dom: TermDOM; proc: MockProcess}> {
	const proc = new MockProcess({cols: 30, rows: 10});
	const dom = new TermDOM({
		transport: proc.transport,
		colorScheme,
		colorDepth: "rgb",
	});
	dom.document.head.innerHTML = `<style>p { margin: 0 } ${css}</style>`;
	dom.document.body.innerHTML = body;
	await nextFrame(dom);
	return {dom, proc};
}

function computed(
	dom: TermDOM,
	selector: string,
	pseudo?: string,
): CSSStyleDeclaration {
	return dom.window.getComputedStyle(
		dom.document.querySelector(selector)!,
		pseudo,
	);
}

// The packed background and foreground of a cell, or null for the
// terminal's own.
function cell(
	proc: MockProcess,
	row: number,
	col = 0,
): [number | null, number | null] {
	const at = (proc as unknown as {
		terminal: {buffer: {active: {getLine(row: number): {getCell(col: number): {
			isBgRGB(): boolean;
			getBgColor(): number;
			isFgRGB(): boolean;
			getFgColor(): number;
		};};};};};
	}).terminal.buffer.active.getLine(row).getCell(col);
	return [
		at.isBgRGB() ? at.getBgColor() : null,
		at.isFgRGB() ? at.getFgColor() : null,
	];
}

const SPECIMEN_CSS =
	":root { color-scheme: light dark; --box: light-dark(#edeef0, #2d3034); --plain: #2d3034; }" +
	".a { background-color: var(--box); } .b { background-color: light-dark(#edeef0, #2d3034); }" +
	".c { background: light-dark(rgb(200,0,0), rgb(0,0,200)); } .d { background-color: #2d3034; }" +
	".e { background-color: var(--plain); } .f { color: light-dark(rgb(200,0,0), rgb(0,200,0)); }";
const SPECIMEN =
	"<p class=\"a\">var light-dark</p><p class=\"b\">direct light-dark</p>" +
	"<p class=\"c\">shorthand light-dark</p><p class=\"d\">plain hex</p>" +
	"<p class=\"e\">var plain</p><p class=\"f\">text light-dark</p>";

for (const scheme of ["light", "dark"] as const) {
	test(`light-dark() paints and computes its ${scheme} color in a ${scheme} terminal`, async () => {
		const {dom, proc} = await open(SPECIMEN_CSS, SPECIMEN, scheme);
		const dark = scheme === "dark";
		const box = dark ? "rgb(45, 48, 52)" : "rgb(237, 238, 240)";
		expect(computed(dom, ".a").backgroundColor).toBe(box);
		expect(computed(dom, ".b").backgroundColor).toBe(box);
		expect(computed(dom, ".c").backgroundColor).toBe(
			dark ? "rgb(0, 0, 200)" : "rgb(200, 0, 0)",
		);
		expect(computed(dom, ".f").color).toBe(
			dark ? "rgb(0, 200, 0)" : "rgb(200, 0, 0)",
		);
		const boxCell = dark ? 0x2d3034 : 0xedeef0;
		expect(cell(proc, 0)[0]).toBe(boxCell);
		expect(cell(proc, 1)[0]).toBe(boxCell);
		expect(cell(proc, 2)[0]).toBe(dark ? 0x0000c8 : 0xc80000);
		expect(cell(proc, 3)[0]).toBe(0x2d3034);
		expect(cell(proc, 4)[0]).toBe(0x2d3034);
		expect(cell(proc, 5)[1]).toBe(dark ? 0x00c800 : 0xc80000);
		dom.dispose();
	});
}

test("a page's background from a light-dark() variable on html paints", async () => {
	const {dom, proc} = await open(
		"html { color-scheme: light dark; --page: light-dark(#ffffff, #18191b); background-color: var(--page); }",
		"x",
	);
	expect(computed(dom, "html").backgroundColor).toBe("rgb(24, 25, 27)");
	expect(cell(proc, 0, 5)[0]).toBe(0x18191b);
	dom.dispose();
});

test("each element resolves an inherited light-dark() variable by its own scheme", async () => {
	for (const scheme of ["light", "dark"] as const) {
		const {dom} = await open(
			":root { color-scheme: light dark; --page: light-dark(#ffffff, #18191b) }" +
			".u { background-color: var(--page) }",
			"<div style=\"color-scheme: light\"><p id=\"l\" class=\"u\">l</p>" +
			"<div style=\"color-scheme: dark\"><p id=\"d\" class=\"u\">d</p></div></div>" +
			"<p id=\"p\" class=\"u\">p</p>",
			scheme,
		);
		expect([
			computed(dom, "#l").backgroundColor,
			computed(dom, "#d").backgroundColor,
			computed(dom, "#p").backgroundColor,
		]).toEqual([
			"rgb(255, 255, 255)",
			"rgb(24, 25, 27)",
			scheme === "dark" ? "rgb(24, 25, 27)" : "rgb(255, 255, 255)",
		]);
		// The variable itself stays as written.
		expect(computed(dom, "#d").getPropertyValue("--page").trim()).toBe(
			"light-dark(#ffffff, #18191b)",
		);
		dom.dispose();
	}
});

test("the used scheme is the preferred one only where color-scheme names both", async () => {
	const schemes = [
		"normal",
		"light",
		"dark",
		"only light",
		"light dark",
		"dark light",
		"only dark",
	];
	for (const preferred of ["light", "dark"] as const) {
		const {dom} = await open(
			".x { color: light-dark(rgb(1, 1, 1), rgb(2, 2, 2)) }",
			schemes
				.map((value, index) =>
					`<p id="s${index}" class="x" style="color-scheme: ${value}">x</p>`,
				)
				.join(""),
			preferred,
		);
		const used = schemes.map((_, index) =>
			computed(dom, `#s${index}`).color === "rgb(2, 2, 2)" ? "dark" : "light",
		);
		expect(used).toEqual([
			"light",
			"light",
			"dark",
			"light",
			preferred,
			preferred,
			"dark",
		]);
		dom.dispose();
	}
});

test("light-dark() works wherever a color goes, and inside other colors", async () => {
	const {dom, proc} = await open(
		":root { color-scheme: light dark }" +
		".border { border: 1px solid light-dark(red, blue) }" +
		".outline { outline: 1px solid light-dark(red, blue) }" +
		".mix { background-color: color-mix(in srgb, light-dark(red, blue), white) }" +
		".relative { background-color: rgb(from light-dark(red, blue) r g b / 50%) }" +
		".nested { color: light-dark(red, light-dark(lime, blue)) }" +
		".current { color: rgb(1, 2, 3); background-color: light-dark(red, currentcolor) }" +
		".gradient { background-image: linear-gradient(light-dark(red, blue), light-dark(red, blue)) }" +
		".string { content: \"light-dark(a, b)\" }" +
		".string::before { content: \"\"; color: light-dark(red, lime) }",
		"<p class=\"gradient\">g</p><p class=\"border\">b</p><p class=\"outline\">o</p>" +
		"<p class=\"mix\">m</p><p class=\"relative\">r</p><p class=\"nested\">n</p>" +
		"<p class=\"current\">c</p><p class=\"string\">s</p>",
	);
	expect(computed(dom, ".border").borderTopColor).toBe("rgb(0, 0, 255)");
	expect(computed(dom, ".outline").outlineColor).toBe("rgb(0, 0, 255)");
	expect(computed(dom, ".mix").backgroundColor).toBe("rgb(128, 128, 255)");
	expect(computed(dom, ".relative").backgroundColor).toBe(
		"rgba(0, 0, 255, 0.5)",
	);
	expect(computed(dom, ".nested").color).toBe("rgb(0, 0, 255)");
	expect(computed(dom, ".current").backgroundColor).toBe("rgb(1, 2, 3)");
	expect(computed(dom, ".gradient").backgroundImage).toBe(
		"linear-gradient(blue, blue)",
	);
	expect(cell(proc, 0)[0]).toBe(0x0000ff);
	expect(computed(dom, ".string").content).toBe("\"light-dark(a, b)\"");
	expect(computed(dom, ".string", "::before").color).toBe("rgb(0, 255, 0)");
	dom.dispose();
});

test("a light-dark() color follows the terminal's scheme and an ancestor's color-scheme as they change", async () => {
	const proc = new MockProcess({cols: 10, rows: 4});
	scriptReplies(proc, [
		{ask: "\x1b]11;?\x1b\\", reply: "\x1b]11;rgb:1e1e/1e1e/2e2e\x1b\\"},
	]);
	const dom = new TermDOM({transport: proc.transport, colorDepth: "rgb"});
	const {document} = dom;
	document.head.innerHTML =
		"<style>:root { color-scheme: light dark; --b: light-dark(red, blue) }" +
		".u { background-color: var(--b) }</style>";
	document.body.innerHTML =
		"<div id=\"w\"><p class=\"u\" style=\"margin:0\">u</p></div>" +
		"<p id=\"v\" style=\"color: light-dark(red, blue)\">v</p>";
	expect(computed(dom, ".u").backgroundColor).toBe("rgb(255, 0, 0)");
	expect(computed(dom, "#v").color).toBe("rgb(255, 0, 0)");
	await dom.attach();
	await nextFrame(dom);
	await nextFrame(dom);
	expect(computed(dom, ".u").backgroundColor).toBe("rgb(0, 0, 255)");
	expect(computed(dom, "#v").color).toBe("rgb(0, 0, 255)");
	expect(cell(proc, 0)[0]).toBe(0x0000ff);
	document.getElementById("w")!.style.colorScheme = "light";
	await nextFrame(dom);
	expect(computed(dom, ".u").backgroundColor).toBe("rgb(255, 0, 0)");
	expect(cell(proc, 0)[0]).toBe(0xff0000);
	dom.dispose();
});

// steps(1, jump-both) is halfway at any moment strictly inside the run.
test("a transition between light-dark() colors runs between the colors they resolve to", async () => {
	const {dom} = await open(
		":root { color-scheme: light dark }" +
		".t { background-color: light-dark(red, blue); transition: background-color 10s steps(1, jump-both) }" +
		".t.on { background-color: light-dark(white, black) }",
		"<p class=\"t\">t</p>",
	);
	dom.document.querySelector(".t")!.classList.add("on");
	await nextFrame(dom);
	await nextFrame(dom);
	expect(computed(dom, ".t").backgroundColor).toBe("rgb(0, 0, 128)");
	dom.dispose();
});

test("CSS.supports takes light-dark() for colors only, with two of them", () => {
	const dom = new TermDOM();
	const {CSS} = dom.window;
	expect(CSS.supports("color", "light-dark(red, blue)")).toBe(true);
	expect(CSS.supports("color", "rgb(from light-dark(red, blue) r g b)")).toBe(
		true,
	);
	expect(CSS.supports("color", "light-dark(red)")).toBe(false);
	expect(CSS.supports("color", "light-dark(red, blue, lime)")).toBe(false);
	expect(CSS.supports("width", "light-dark(1px, 2px)")).toBe(false);
	expect(
		CSS.supports("background-image", "light-dark(url(a.png), url(b.png))"),
	).toBe(false);
	dom.dispose();
});
