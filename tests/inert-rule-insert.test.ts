/**
 * No style is read from @keyframes, @font-face, @property and their
 * like, so one inserted into or deleted from a sheet restyles nothing.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const RULES = [
	"@keyframes spin { from { opacity: 0 } to { opacity: 1 } }",
	"@font-face { font-family: f; src: url(f.woff) }",
	"@property --p { syntax: '*'; inherits: false }",
	"@counter-style c { system: cyclic; symbols: '*' }",
	"@page { margin: 1in }",
];

test("a rule that styles nothing restyles nothing when it is inserted or deleted", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML = "<style>p { color: red } b { color: blue }</style>";
	dom.document.body.innerHTML = "<p>x <b>y</b></p><div>z</div>";
	await dom.attach();
	await nextFrame(dom);
	const sheet = dom.document.styleSheets[0];
	const elements = [...dom.document.querySelectorAll("*")];
	const keys = elements.map((element) => getStyleKey(element));
	for (const rule of RULES) {
		sheet.insertRule(rule, 1);
		await nextFrame(dom);
		expect(sheet.cssRules.length).toBe(3);
		expect(elements.map((element) => getStyleKey(element))).toEqual(keys);
		sheet.deleteRule(1);
		await nextFrame(dom);
		expect(elements.map((element) => getStyleKey(element))).toEqual(keys);
	}
	// A style rule beside them is still read.
	sheet.insertRule("@keyframes k { to { opacity: 1 } }", 0);
	sheet.insertRule("div { color: rgb(0, 128, 0) }", 1);
	expect(
		dom.window.getComputedStyle(dom.document.querySelector("div")!).color,
	).toBe("rgb(0, 128, 0)");
	sheet.deleteRule(0);
	sheet.deleteRule(0);
	expect(
		dom.window.getComputedStyle(dom.document.querySelector("div")!).color,
	).not.toBe("rgb(0, 128, 0)");
	await dom.dispose();
});

// Each insert parsed every sheet again before the next read.
test("inserting @keyframes costs nothing more in a sheet of many rules", async () => {
	const time = async (rules: number): Promise<number> => {
		const dom = new TermDOM({transport: new MockProcess().transport});
		let css = "";
		for (let index = 0; index < rules; index++) {
			css += `.c${index} > .d${index} { color: red } `;
		}
		dom.document.head.innerHTML = `<style>${css}</style>`;
		dom.document.body.innerHTML = "<p>x</p>";
		await dom.attach();
		await nextFrame(dom);
		const sheet = dom.document.styleSheets[0];
		const p = dom.document.querySelector("p")!;
		const start = performance.now();
		for (let index = 0; index < 100; index++) {
			sheet.insertRule(`@keyframes k${index} { to { opacity: 1 } }`, 1);
			p.getBoundingClientRect();
		}
		const elapsed = performance.now() - start;
		await dom.dispose();
		return elapsed;
	};
	await time(50);
	const small = Math.min(await time(250), await time(250));
	const large = Math.min(await time(4000), await time(4000));
	expect(large).toBeLessThan(small * 4 + 100);
});
