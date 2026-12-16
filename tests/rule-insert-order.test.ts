/**
 * Rules inserted through the CSSOM are read alone and filed among the
 * rest, by a number between those of the rules around them. Streams of
 * inserts, at one index, at growing ones and anywhere, must leave each
 * page styled and drawn as one built with the same sheets.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const BODY = "<p class=a>alpha</p><p class=b>beta</p><ul><li>one</li><li class=b>two</li></ul><span class=c>gamma</span>";
const read = (dom: TermDOM, terminal: MockProcess) =>
	terminal
		.getPlainText()
		.split("\n")
		.map((l) => l.trimEnd())
		.filter(Boolean)
		.join("|") +
	" ## " +
	[...dom.document.querySelectorAll("body *")].map((el) => {
		const s = dom.window.getComputedStyle(el);
		const b = dom.window.getComputedStyle(el, "::before");
		const m = dom.window.getComputedStyle(el, "::marker");
		return `${s.display}/${s.color}/${s.marginLeft}/${b.content}/${b.color}/${m.content}/${m.color}`;
	}).join(" ");

async function build(
	sheets: string[],
	body: string,
): Promise<{dom: TermDOM; terminal: MockProcess}> {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = sheets
		.map((text) => `<style>${text}</style>`)
		.join("");
	dom.document.body.innerHTML = body;
	await dom.attach();
	await nextFrame(dom);
	return {dom, terminal};
}

// A seeded stream of inserts, at one index, at growing ones and at random.
function *rules(seed: number): Generator<[string, "same" | "grow" | "any"]> {
	let state = seed;
	const next = (n: number) => (state =
		(state * 1103515245 + 12345) & 0x7fffffff) % n;
	const subjects = [
		".a",
		".b",
		"li",
		".c",
		"p",
		"ul > li",
		".a::before",
		"li::marker",
		".b::before",
		"p::before",
		"li.b::marker",
		"span",
	];
	const decls = [
		"color: rgb(1, 2, 3)",
		"color: rgb(9, 8, 7)",
		"margin-left: 2px",
		"content: 'x'",
		"content: 'yy'",
		"display: block",
		"display: none",
		"display: inline",
		"color: rgb(5, 5, 5) !important",
	];
	const modes = ["same", "grow", "any"] as const;
	for (;;) {
		yield [
			`${subjects[next(subjects.length)]} { ${decls[next(decls.length)]} }`,
			modes[next(3)],
		];
	}
}

for (const seed of [1, 2, 3, 4]) {
	test(`a stream of inserted rules styles as a page built with them, seed ${seed}`, async () => {
		const {dom, terminal} = await build([
			"p { color: rgb(1, 1, 1) } li::marker { color: rgb(2, 2, 2) } .a::before { content: 'A' }",
			"span { color: rgb(3, 3, 3) }",
		], BODY);
		read(dom, terminal);
		const stream = rules(seed);
		let grow = 1;
		let state = seed * 7;
		for (let round = 0; round < 24; round++) {
			for (let n = 0; n < 9; n++) {
				const [rule, mode] = stream.next().value!;
				const which = (state = (state * 31 + 7) % 1009) % 2;
				// The first stream keeps to one index of the last sheet, which
				// uses up the room between two numbers there, where no later
				// sheet's rules hide the order its own are in.
				const sheet = dom.document.styleSheets[seed === 1 ? 1 : which];
				const where = seed === 1 ? "same" : mode;
				const index = where === "same"
					? Math.min(1, sheet.cssRules.length)
					: where === "grow"
						? Math.min(grow++, sheet.cssRules.length)
						: state % (sheet.cssRules.length + 1);
				sheet.insertRule(rule, index);
				if (n % 3 === 0) {
					void dom.window.getComputedStyle(
						dom.document.body.firstElementChild!,
					).color;
				}
			}
			await nextFrame(dom);
			const got = read(dom, terminal);
			const whole = await build(
				[...dom.document.styleSheets].map((s) =>
					[...s.cssRules].map((r) => r.cssText).join("\n"),
				),
				BODY,
			);
			expect({seed, round, got}).toEqual({
				seed,
				round,
				got: read(whole.dom, whole.terminal),
			});
			await whole.dom.dispose();
		}
		await dom.dispose();
	});
}

test("rules inserted at one index keep their order past the room between two numbers", async () => {
	const {dom} =
		await build(["p { margin: 0 } u { margin: 0 }"], "<p class=a>x</p>");
	const p = dom.document.querySelector("p")!;
	const sheet = dom.document.styleSheets[0];
	const wrong: number[] = [];
	// Each goes in before the one before it, and so loses to it.
	for (let count = 1; count <= 160; count++) {
		sheet.insertRule(`.a { color: rgb(${count}, 0, 0) }`, 1);
		if (dom.window.getComputedStyle(p).color !== "rgb(1, 0, 0)") {
			wrong.push(count);
		}
	}
	expect(wrong).toEqual([]);
	await dom.dispose();
});

test("rules inserted one after another at a sheet's start cost no more in a longer sheet", async () => {
	const time = async (rules: number): Promise<number> => {
		let css = "";
		for (let index = 0; index < rules; index++) {
			css += `.c${index} > .d${index} { color: red } `;
		}
		const {dom} = await build([css], "<p>x</p>");
		const sheet = dom.document.styleSheets[0];
		const p = dom.document.querySelector("p")!;
		const start = performance.now();
		for (let index = 0; index < 150; index++) {
			sheet.insertRule(`.s${index} { margin: 0 }`, 1);
			p.getBoundingClientRect();
		}
		const elapsed = performance.now() - start;
		await dom.dispose();
		return elapsed;
	};
	await time(50);
	const small = Math.min(await time(500), await time(500));
	const large = Math.min(await time(8000), await time(8000));
	// Sixteen times the rules. Parsing the sheets again at every fiftieth
	// insert took over thirty times as long.
	expect(large).toBeLessThan(small * 10 + 300);
});
