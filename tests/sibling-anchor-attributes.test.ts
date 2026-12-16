/**
 * An attribute change on an element restyles its later siblings where a
 * rule's test of the element could change: a name the rule reads before
 * a sibling combinator or counts `of S`, and not a :has() that asks only
 * about what is under the element. Each page must style as one built
 * with the change does.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

// The rules, the page, and the class toggled on #t.
const CASES: Array<[string, string, string]> = [
	[
		"[class*=\"on\"] ~ p { color: rgb(255, 0, 0) }",
		"<div><b id=t>t</b><p>x</p></div>",
		"on-x",
	],
	[
		"p:nth-child(2 of .k, .j) { color: rgb(255, 0, 0) }",
		"<div><b id=t>t</b><p class=k>x</p><p class=k>y</p></div>",
		"j",
	],
	[
		":is(div p:nth-child(2 of .k, .j)) i { color: rgb(255, 0, 0) }",
		"<div><b id=t>t</b><p class=k><i>x</i></p><p class=k><i>y</i></p></div>",
		"j",
	],
	[
		"p:nth-child(2 of [class]) { color: rgb(255, 0, 0) }",
		"<div><b id=t>t</b><p class=k>x</p><p class=k>y</p></div>",
		"z",
	],
	[
		"p:nth-child(2 of :not(.q)) { color: rgb(255, 0, 0) }",
		"<div><b id=t>t</b><p class=k>x</p><p class=k>y</p></div>",
		"q",
	],
	[
		".w p:nth-child(2 of [class]) { color: rgb(255, 0, 0) }",
		"<main class=w><div><b id=t>t</b><p class=k>x</p><p class=k>y</p></div></main>",
		"z",
	],
	[
		"b:has(i) + p { color: rgb(255, 0, 0) } b.z:has(i) ~ p { font-weight: bold }",
		"<div><b id=t><i>t</i></b><p>x</p><p>y</p></div>",
		"z",
	],
	[
		"b:has(:is(.z i)) + p { color: rgb(255, 0, 0) }",
		"<div><b id=t><i>t</i></b><p>x</p></div>",
		"z",
	],
	[
		"b:has(+ p:nth-child(2 of .z, p)) ~ u { color: rgb(255, 0, 0) }",
		"<div><b id=t>t</b><p>x</p><u>y</u></div>",
		"z",
	],
	[
		"b:has(:not(.z)) ~ p { color: rgb(255, 0, 0) }",
		"<div><b id=t><i class=z>t</i></b><p>x</p></div>",
		"z",
	],
	// The sibling counted is above `.k`, not under it.
	[
		".k main :is(:nth-child(1 of .b) i) { color: rgb(255, 0, 0) }",
		"<div><span id=t>t</span><section class=b><div class=k><main><i>x</i></main></div></section></div>",
		"b",
	],
	// Counted from the end, the change is after the siblings it restyles.
	[
		"p:nth-last-child(1 of .k) { color: rgb(255, 0, 0) }",
		"<div><p class=k>x</p><p class=k>y</p><b id=t>t</b></div>",
		"k",
	],
];

function read(dom: TermDOM): string {
	return [...dom.document.body.querySelectorAll("*")]
		.map((element) => {
			const style = dom.window.getComputedStyle(element);
			return style.color + style.fontWeight;
		})
		.join(" ");
}

async function mount(css: string, body: string): Promise<TermDOM> {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML = `<style>${css}</style>`;
	dom.document.body.innerHTML = body;
	await dom.attach();
	await nextFrame(dom);
	return dom;
}

test("a class change restyles the later siblings a rule's test of it reaches", async () => {
	for (const [css, body, name] of CASES) {
		const dom = await mount(css, body);
		read(dom);
		for (let round = 0; round < 3; round++) {
			dom.document.getElementById("t")!.classList.toggle(name);
			const whole = await mount(css, dom.document.body.innerHTML);
			expect({css, round, styles: read(dom)}).toEqual({
				css,
				round,
				styles: read(whole),
			});
			await whole.dispose();
		}
		await dom.dispose();
	}
});

test("a class no rule reads restyles no later sibling, beside :has() and `of S` rules", async () => {
	const dom = await mount(
		".a:has(.b) + .c { color: red } .z:nth-child(2 of .z, .y) i { color: red } " +
			".k :nth-child(2 of [class]) { color: red }",
		"<div><section id=t class=z><i>t</i></section>" +
			"<section class=z><i>x</i></section><section class=c><i>y</i></section></div>",
	);
	const elements = [...dom.document.body.querySelectorAll("*")];
	// The first change asks each :has() anchor for the first time.
	dom.document.getElementById("t")!.setAttribute("title", "t");
	await nextFrame(dom);
	const keys = elements.map((element) => getStyleKey(element));
	dom.document.getElementById("t")!.classList.add("observed");
	await nextFrame(dom);
	expect(
		elements
			.filter((element, index) => getStyleKey(element) !== keys[index])
			.map((element) => element.id || element.localName),
	).toEqual(["t"]);
	await dom.dispose();
});

test("an attribute that keeps its case outside HTML restyles what reads it", async () => {
	const rules = ["svg:has([data-Foo]) rect", "[data-Foo] ~ rect"];
	for (const selector of rules) {
		const dom = await mount(
			`${selector} { color: rgb(255, 0, 0) }`,
			"<svg><g id=t></g><rect></rect></svg>",
		);
		const rect = dom.document.querySelector("rect")!;
		const color = () => dom.window.getComputedStyle(rect).color;
		const plain = color();
		dom.document.getElementById("t")!.setAttribute("data-Foo", "1");
		expect({selector, color: color()}).toEqual({
			selector,
			color: "rgb(255, 0, 0)",
		});
		dom.document.getElementById("t")!.removeAttribute("data-Foo");
		expect({selector, color: color()}).toEqual({selector, color: plain});
		await dom.dispose();
	}
});
