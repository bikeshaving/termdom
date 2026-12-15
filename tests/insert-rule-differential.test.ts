/**
 * Rules inserted after a sheet's others, or before them, are read alone. A page that
 * takes a random run of inserts, with reads between them, must style
 * every element as a page given the same sheets whole does.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess} from "./test-utils.js";

const SELECTORS = [
	".a",
	".b",
	"div",
	"span",
	"#x",
	".a .b",
	".a > span",
	"div.b",
	"span + span",
	".a:hover",
	":is(.a, .b) span",
	"div:has(> .b)",
	".a::before",
	"span::after",
	"*",
	".c, .a",
];
const DECLARATIONS = [
	"color: rgb(255, 0, 0)",
	"color: rgb(0, 0, 255)",
	"font-weight: bold",
	"display: block",
	"display: inline",
	"display: none",
	"background-color: rgb(0, 128, 0)",
	"content: 'x'",
	"color: rgb(0, 128, 0) !important",
	"text-decoration: underline",
];
const WRAPPERS = [
	(rule: string) => rule,
	(rule: string) => rule,
	(rule: string) => rule,
	(rule: string) => `@media (min-width: 10px) { ${rule} }`,
	(rule: string) => `@media (min-width: 10000px) { ${rule} }`,
	(rule: string) => `@supports (display: block) { ${rule} }`,
];
const BODY = `<div class="a" id="x"><span class="b">one</span><span>two</span>
	<div class="b"><span class="a c">three</span></div></div>
	<div><span class="b">four</span><p class="a">five</p></div>`;

function random(seed: number): () => number {
	let state = seed;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
}

function mount(sheets: string[][]): TermDOM {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 60, rows: 20}).transport,
	});
	dom.document.head.innerHTML = sheets
		.map((rules) => `<style>${rules.join("\n")}</style>`)
		.join("");
	dom.document.body.innerHTML = BODY;
	return dom;
}

function read(dom: TermDOM): string[] {
	const styles: string[] = [];
	for (const element of dom.document.body.querySelectorAll("*")) {
		for (const pseudo of [undefined, "::before", "::after"]) {
			const style = dom.window.getComputedStyle(element, pseudo);
			styles.push(
				[
					style.color,
					style.fontWeight,
					style.display,
					style.content,
					style.backgroundColor,
					style.textDecorationLine,
				].join("|"),
			);
		}
	}
	return styles;
}

test("rules inserted a few at a time style as the sheets read whole", async () => {
	for (let seed = 1; seed <= 40; seed++) {
		const next = random(seed);
		const pick = <T>(list: T[]): T => list[Math.floor(next() * list.length)];
		const rule = () =>
			pick(WRAPPERS)(`${pick(SELECTORS)} { ${pick(DECLARATIONS)} }`);
		const sheets = Array.from(
			{length: 3},
			() => Array.from({length: Math.floor(next() * 4)}, rule),
		);
		const dom = mount(sheets);
		read(dom);
		for (let step = 0; step < 12; step++) {
			const index = Math.floor(next() * sheets.length);
			const sheet = dom.document.styleSheets[index];
			const text = rule();
			// Now and then in the middle, which reads every sheet again.
			const place = next();
			const at = place < 0.45
				? 0
				: place < 0.5
					? Math.floor(sheet.cssRules.length / 2)
					: sheet.cssRules.length;
			sheet.insertRule(text, at);
			sheets[index].splice(at, 0, text);
			if (next() < 0.05) {
				const style = dom.document.createElement("style");
				style.textContent = rule();
				dom.document.head.append(style);
				sheets.push([style.textContent]);
			}
			// Checked at each read: a later parse of every sheet would put
			// right what an earlier insert got wrong.
			if (next() < 0.6 || step === 11) {
				const whole = mount(sheets);
				expect({seed, step, styles: read(dom)}).toEqual({
					seed,
					step,
					styles: read(whole),
				});
				await whole.dispose();
			}
		}
		await dom.dispose();
	}
});
