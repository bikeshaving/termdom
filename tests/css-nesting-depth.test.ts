/**
 * Tests that deeply nested CSS rules are dropped instead of hanging
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {resolveNestedSelector} from "../src/internal/cssselectors.ts";
import {MockProcess, nextFrame} from "./test-utils";

const SHALLOW = "#a{color:rgb(1,2,3)}";

// The shallow rule has a sheet of its own: a runtime whose stack is too
// small for the CSS parser drops the deep sheet whole, and the page's
// other sheets still apply.
async function render(css: string): Promise<TermDOM> {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({
		html: `<style>${SHALLOW}</style><style>${css}</style><p id="a">hi</p>`,
		transport: terminal.transport,
	});
	await nextFrame(dom);
	return dom;
}

for (const [name, open] of [
	["@media", "@media all{"],
	["@supports", "@supports (color:red){"],
	["@container", "@container (min-width:1px){"],
	["@layer", "@layer a{"],
]) {
	test(`${name} nested 5000 deep renders and shallow rules apply`, async () => {
		const css = open.repeat(5000) + "#a{color:red}" + "}".repeat(5000);
		const dom = await render(css);
		const p = dom.document.getElementById("a")!;
		expect(dom.window.getComputedStyle(p).color).toBe("rgb(1, 2, 3)");
	});
}

test("style rules nested 5000 deep render quickly", async () => {
	const css = "div{".repeat(5000) + "color:red" + "}".repeat(5000);
	const start = Date.now();
	const dom = await render(css);
	expect(Date.now() - start).toBeLessThan(3000);
	const p = dom.document.getElementById("a")!;
	expect(dom.window.getComputedStyle(p).color).toBe("rgb(1, 2, 3)");
});

test("rules within the nesting limit still apply", async () => {
	const css =
		"@media all{".repeat(10) + "#a{color:rgb(4,5,6)}" + "}".repeat(10);
	const dom = await render(css);
	const p = dom.document.getElementById("a")!;
	expect(dom.window.getComputedStyle(p).color).toBe("rgb(4, 5, 6)");
});

test("@scope applies inside a style rule", async () => {
	const dom =
		await render("body { @scope (body) { p { font-style: italic } } }");
	const p = dom.document.getElementById("a")!;
	expect(dom.window.getComputedStyle(p).fontStyle).toBe("italic");
});

test("a nested selector that doubles at each level is dropped", () => {
	const levels = ["a,b", ...Array<string>(20).fill("&,&")];
	let parent = "p";
	let absolute: string | null = parent;
	let depth = 0;
	for (; depth < levels.length && absolute !== null; depth++) {
		parent = absolute;
		absolute = resolveNestedSelector(levels[depth], parent, 8192);
	}
	expect(absolute).toBe(null);
	expect(parent.length).toBeLessThan(8193);
});

test("rules beside and above one that is too long still apply", async () => {
	const dom = await render(
		"#a { &:is(p) { background: rgb(4, 5, 6) } " +
			"&,& { ".repeat(40) +
		"color: red" +
		"}".repeat(40) +
			" &.b, & > i { color: red } } p { margin: 1px }",
	);
	const style = dom.window.getComputedStyle(dom.document.getElementById("a")!);
	expect(style.color).toBe("rgb(1, 2, 3)");
	expect(style.backgroundColor).toBe("rgb(4, 5, 6)");
	expect(style.marginTop).toBe("1px");
	await dom.dispose();
});
