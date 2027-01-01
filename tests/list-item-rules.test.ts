import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

async function lines(head: string, body: string): Promise<string[]> {
	const terminal = new MockProcess({cols: 24, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = head;
	dom.document.body.innerHTML = body;
	await nextFrame(dom);
	const text = terminal.getPlainText().split("\n");
	dom.dispose();
	return text.filter((line) => line.trim() !== "");
}

test("list items keep their markers with no author list-item rule", async () => {
	expect(
		await lines(
			"",
			"<ul><li>one</li></ul><ul style=\"list-style: square inside\"><li>two</li></ul><div>three</div>",
		),
	).toEqual(["  • one", "    ▪ two", "three"]);
});

test("an element a rule styles as a list item gets a marker", async () => {
	expect(
		await lines(
			"<style>.item { display: list-item; list-style: square inside }</style>",
			"<div class=\"item\">one</div><div class=\"item\">two</div>",
		),
	).toEqual(["▪ one", "▪ two"]);
	expect(
		await lines(
			"<style>.item { display: list-item; list-style: decimal; padding-left: 4ch }</style>",
			"<div class=\"item\">one</div><div class=\"item\">two</div><p>three</p>",
		),
	).toEqual([" 1. one", " 2. two", "three"]);
});

test("an inline list-item style gets a marker", async () => {
	expect(
		await lines(
			"",
			"<div style=\"display: list-item; list-style: square inside\">one</div>",
		),
	).toEqual(["▪ one"]);
});

test("a rule that puts markers inside reaches only the items it styles", async () => {
	expect(
		await lines(
			"<style>.list-inside { list-style-position: inside } .list-item { display: list-item }</style>",
			"<ul><li>one</li></ul><ul class=\"list-inside\"><li>two</li><div class=\"list-item\">three</div></ul><ul><li class=\"list-inside\">four</li></ul>",
		),
	).toEqual(["  • one", "    • two", "    • three", "    • four"]);
});

test("a part and a slotted element that rules make list items get markers", async () => {
	const terminal = new MockProcess({cols: 24, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML =
		"<style>x-part::part(item) { display: list-item; list-style: square inside }</style>";
	const add = (name: string, tree: string, content: string): void => {
		const host = document.createElement(name);
		host.attachShadow({mode: "open"}).innerHTML = tree;
		host.innerHTML = content;
		document.body.append(host);
	};
	const slotted =
		"<style>::slotted(b) { display: list-item; list-style: square inside }</style><slot></slot>";
	add("x-part", "<b part=\"item\">one</b>", "");
	add("x-slot", slotted, "<b>two</b>");
	await nextFrame(dom);
	add("x-part", "<b part=\"item\">three</b>", "");
	add("x-slot", slotted, "<b>four</b>");
	await nextFrame(dom);
	expect(
		terminal.getPlainText().trimEnd().split("\n").map((line) => line.trimEnd()),
	)
		.toEqual(["▪ one", "▪ two", "▪ three", "▪ four"]);
	await dom.dispose();
});

for (const name of ["ol", "div", "shadow tree"]) {
	test(`inside markers in a ${name} are numbered again when an item is added or removed`, async () => {
		const terminal = new MockProcess({cols: 24, rows: 8});
		const dom = new TermDOM({transport: terminal.transport});
		const host = dom.document.createElement(name === "ol" ? "ol" : "div");
		host.style.padding = "0";
		const root = name === "shadow tree"
			? host.attachShadow({mode: "open"})
			: host;
		root.innerHTML =
			"<style>li { list-style: decimal inside }</style><li>one</li><li>two</li>";
		dom.document.body.append(host);
		const read = async (): Promise<string[]> => {
			await nextFrame(dom);
			return terminal.getPlainText().trimEnd().split("\n")
				.map((line) => line.trimEnd());
		};
		expect(await read()).toEqual(["1. one", "2. two"]);
		const added = dom.document.createElement("li");
		added.textContent = "zero";
		root.insertBefore(added, root.querySelector("li"));
		expect(await read()).toEqual(["1. zero", "2. one", "3. two"]);
		added.value = 5;
		expect(await read()).toEqual(["5. zero", "6. one", "7. two"]);
		added.remove();
		expect(await read()).toEqual(["1. one", "2. two"]);
		await dom.dispose();
	});
}

test("a shadow host its own sheet makes a list item gets a marker", async () => {
	const terminal = new MockProcess({cols: 24, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const host = dom.document.createElement("x-item");
	host.attachShadow({mode: "open"}).innerHTML =
		"<style>:host { display: list-item; list-style: square inside }</style>one";
	dom.document.body.append(host);
	await nextFrame(dom);
	expect(terminal.getPlainText().trimEnd()).toBe("▪ one");
	await dom.dispose();
});

for (const [css, style] of [
	["div { display: inherit }", ""],
	["div { display: var(--d) }", ""],
	["div { all: inherit }", ""],
	["", "display: inherit"],
	["", "display: var(--d)"],
]) {
	test(`a box is a list item by its parent's display or a variable: ${css || style}`, async () => {
		const terminal = new MockProcess({cols: 20, rows: 6});
		const dom = new TermDOM({
			transport: terminal.transport,
			html:
				"<style>main { display: list-item; --d: list-item;" +
				` list-style-position: inside } ${css}</style>` +
				`<main>m<div style="${style}">x</div></main>`,
		});
		await dom.attach();
		await nextFrame(dom);
		expect(terminal.getPlainText().split("\n").map((line) => line.trim()))
			.toContain("• x");
		dom.dispose();
	});
}
