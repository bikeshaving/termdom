import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

function create(html: string): TermDOM {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 60, rows: 20}).transport,
	});
	dom.document.body.innerHTML = html;
	return dom;
}

function readStyles(dom: TermDOM, properties: string[]): string[] {
	return [...dom.document.querySelectorAll("#page, #page *")].map((element) => {
		const style = dom.window.getComputedStyle(element);
		return `${element.localName}.${element.className}: ${
			properties.map((name) => style.getPropertyValue(name)).join(" ")
		}`;
	});
}

test("adding and removing a style element restyles what it names", async () => {
	const page = `<div id=page class=a><p class="b c">one</p><p data-x>two</p>
		<ul><li class=b>x</li><li>y</li></ul><em id=e>z</em></div>`;
	const sheets = [
		".b { color: rgb(1, 0, 0) }",
		"li { color: rgb(2, 0, 0) }",
		"[data-x] { color: rgb(3, 0, 0) }",
		"#e { color: rgb(4, 0, 0) }",
		"* { margin-left: 1ch }",
		"p:first-child { color: rgb(5, 0, 0) }",
		":first-child { margin-right: 2ch }",
		":is(.c, em) { color: rgb(6, 0, 0) }",
		".a li + li { color: rgb(7, 0, 0) }",
		"@layer low { .b { color: rgb(8, 0, 0); margin-left: 3ch } }",
	];
	const properties = ["color", "margin-left", "margin-right"];
	const dom = create(page);
	const used: Array<HTMLElement | null> = sheets.map(() => null);
	await nextFrame(dom);
	for (let step = 0; step < 40; step++) {
		const at = (step * 7 + (step >> 3)) % sheets.length;
		if (used[at] === null) {
			const style = dom.document.createElement("style");
			style.textContent = sheets[at];
			dom.document.querySelector("#page")!.append(style);
			used[at] = style;
		} else {
			used[at]!.remove();
			used[at] = null;
		}
		await nextFrame(dom);
		const fresh = create(dom.document.body.innerHTML);
		await nextFrame(fresh);
		expect(readStyles(dom, properties)).toEqual(readStyles(fresh, properties));
		fresh.dispose();
	}
	dom.dispose();
});

test("elements alike under different lists and directions differ", async () => {
	const dom = create(
		`<div id=page>
		<ul><li><b>a</b></li></ul><ol><li><b>a</b></li></ol>
		<h2 dir=auto><i>abc</i></h2><h2 dir=auto><i>אבג</i></h2></div>`,
	);
	await nextFrame(dom);
	const read = (selector: string, name: string): string[] =>
		[...dom.document.querySelectorAll(selector)].map((element) =>
			dom.window.getComputedStyle(element).getPropertyValue(name));
	expect(read("b", "list-style-type")).toEqual(["disc", "decimal"]);
	expect(read("i", "direction")).toEqual(["ltr", "rtl"]);
	dom.dispose();
});

test("a selector finds its ancestor under hundreds of classes", async () => {
	const depth = 40;
	let html = "<b class=leaf>x</b>";
	for (let level = depth; level > 0; level--) {
		const names = Array.from({length: 12}, (_each, at) => `n${level}-${at}`);
		html = `<div class="${names.join(" ")}">${html}</div>`;
	}
	const rules = Array.from(
		{length: depth},
		(_each, at) =>
			`.n${at + 1}-5 .leaf { --m${at + 1}: yes } .none${at} .leaf { --o${at}: yes }`,
	);
	const dom = create(`<style>${rules.join("")}</style>${html}`);
	await nextFrame(dom);
	const style = dom.window.getComputedStyle(
		dom.document.querySelector(".leaf")!,
	);
	for (let level = 1; level <= depth; level++) {
		expect(style.getPropertyValue(`--m${level}`)).toBe("yes");
		expect(style.getPropertyValue(`--o${level - 1}`)).toBe("");
	}
	dom.dispose();
});

test("counters count beside elements that only clear them", async () => {
	const dom = create(
		`<style>
		.clear { all: revert } .n { counter-increment: n }
		.n::before { content: counter(n) " " }
	</style><div id=page><p class=clear>a</p><p class=n>b</p>
	<p class=clear>c</p><p class=n>d</p></div>`,
	);
	await nextFrame(dom);
	const shown = dom.document.querySelector("#page")!.getBoundingClientRect();
	expect(shown.height).toBeGreaterThan(0);
	const widths = [...dom.document.querySelectorAll(".n")].map((element) => {
		const range = dom.document.createRange();
		range.selectNodeContents(element);
		return range.getBoundingClientRect().left;
	});
	expect(widths).toEqual([2, 2]);
	dom.dispose();
});
