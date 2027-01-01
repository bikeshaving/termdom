/**
 * A sheet that joins the document restyles the elements its rules could
 * match, and what is under one where a value it sets reaches there, not
 * the whole document. Every style and every screen after one must be what
 * a document built fresh from the same markup gives.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {pseudoElementCount} from "../src/internal/dom.ts";
import {_} from "../src/internal/slots.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const PROPERTIES = [
	"color",
	"display",
	"margin-left",
	"padding-left",
	"font-weight",
	"list-style-position",
];

// Each element's values and its pseudo-elements' content, in tree order.
function describe(dom: TermDOM): string[] {
	const {document, window} = dom;
	return [...document.body.querySelectorAll("*")].map((element, index) => {
		const style = window.getComputedStyle(element);
		const own = PROPERTIES.map((name) => style.getPropertyValue(name));
		const pseudo = ["::before", "::after", "::marker"].map((type) =>
			window.getComputedStyle(element, type).content);
		return `${index} ${element.localName} ${own.join(" ")} ${pseudo.join(" ")}`;
	});
}

function plain(terminal: MockProcess): string[] {
	return terminal.getPlainText().split("\n").map((line) => line.trimEnd())
		.filter(Boolean);
}

async function mount(
	html: string,
): Promise<{dom: TermDOM; terminal: MockProcess; document: Document}> {
	const terminal = new MockProcess({cols: 40, rows: 30});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = html;
	dom.document.head.append(...dom.document.body.querySelectorAll("style"));
	dom.attach();
	await nextFrame(dom);
	return {dom, terminal, document: dom.document as unknown as Document};
}

// The live document against one built from its markup as it now stands.
async function expectAsFresh(
	dom: TermDOM,
	terminal: MockProcess,
): Promise<void> {
	await nextFrame(dom);
	const fresh = await mount("");
	fresh.document.head.innerHTML = dom.document.head.innerHTML;
	fresh.document.body.innerHTML = dom.document.body.innerHTML;
	await nextFrame(fresh.dom);
	expect(describe(dom)).toEqual(describe(fresh.dom));
	expect(plain(terminal)).toEqual(plain(fresh.terminal));
	fresh.dom.dispose();
}

function addSheet(document: Document, css: string, before = false): Element {
	const style = document.createElement("style");
	style.textContent = css;
	if (before) {
		document.head.prepend(style);
	} else {
		document.head.append(style);
	}
	return style;
}

const RED = "rgb(255, 0, 0)";
const BLUE = "rgb(0, 0, 255)";
const GREEN = "rgb(0, 128, 0)";

test("an appended sheet's rule wins a tie with an earlier sheet's, and loses to a weightier one", async () => {
	const {dom, terminal, document} = await mount(
		"<style>.a { color: red } p.b { color: green }</style>" +
			"<p class=a id=one>one</p><p class=\"a b\" id=two>two</p>",
	);
	addSheet(document, ".a { color: blue } .b { color: blue }");
	const color = (id: string) =>
		dom.window.getComputedStyle(document.getElementById(id)!).color;
	expect(color("one")).toBe(BLUE);
	expect(color("two")).toBe(GREEN);
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("a sheet put before the others loses the ties it would win after them", async () => {
	const {dom, terminal, document} =
		await mount("<style>.a { color: red }</style><p class=a id=one>one</p>");
	addSheet(document, ".a { color: blue; margin-left: 2px }", true);
	const one = document.getElementById("one")!;
	expect(dom.window.getComputedStyle(one).color).toBe(RED);
	expect(dom.window.getComputedStyle(one).marginLeft).toBe("2px");
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("an appended rule in a layer the page declared loses to unlayered rules, and one in a new layer ranks by its order", async () => {
	const {dom, terminal, document} = await mount(
		"<style>@layer base, theme; @layer theme { .a { color: green } }" +
			" .b { color: red }</style>" +
			"<p class=\"a b\" id=one>one</p><p class=a id=two>two</p>",
	);
	const color = (id: string) =>
		dom.window.getComputedStyle(document.getElementById(id)!).color;
	addSheet(document, "@layer theme { .b { color: blue } .a { color: blue } }");
	expect(color("one")).toBe(RED);
	expect(color("two")).toBe(BLUE);
	addSheet(document, "@layer base { .a { color: red } }");
	expect(color("two")).toBe(BLUE);
	addSheet(document, "@layer late { .a { color: green } }");
	expect(color("two")).toBe(GREEN);
	expect(color("one")).toBe(RED);
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("an appended sheet gives, replaces and takes generated content where its rules match", async () => {
	const {dom, terminal, document} = await mount(
		"<style>.b::after { content: \"!\" }</style>" +
			"<p class=a>one</p><p class=b>two</p><p class=\"a b\">three</p>",
	);
	addSheet(document, ".a::before { content: \"> \" }");
	await nextFrame(dom);
	expect(plain(terminal).slice(0, 3)).toEqual(["> one", "two!", "> three!"]);
	addSheet(
		document,
		"p.a.b::before { content: none } .b::after { content: \"?\" }",
	);
	await nextFrame(dom);
	expect(plain(terminal).slice(0, 3)).toEqual(["> one", "two?", "three?"]);
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("an appended sheet that puts one list's markers inside gives that list's items markers", async () => {
	const {dom, terminal, document} =
		await mount("<ul class=l><li>one</li></ul><ul><li>two</li></ul>");
	addSheet(document, ".l { list-style-position: inside }");
	await nextFrame(dom);
	expect(plain(terminal)).toEqual(["    • one", "  • two"]);
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("an appended sheet that makes an element a list item gives it a marker", async () => {
	const {dom, terminal, document} = await mount(
		"<div class=c style=\"list-style-position: inside\">c</div><p>p</p>",
	);
	addSheet(document, ".c { display: list-item }");
	await nextFrame(dom);
	expect(plain(terminal)[0]).toBe("• c");
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("an inherited value an appended sheet sets reaches everything under the element it matches", async () => {
	const {dom, terminal, document} =
		await mount("<div class=w><p>a <b id=deep>b</b></p></div><p id=out>c</p>");
	addSheet(document, ".w { color: red; font-weight: bold }");
	const style = (id: string) =>
		dom.window.getComputedStyle(document.getElementById(id)!);
	expect(style("deep").color).toBe(RED);
	expect(style("out").color).not.toBe(RED);
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("a value inherited where it would not be follows the parent an appended sheet restyles", async () => {
	const {dom, terminal, document} = await mount(
		"<style>.c { margin-left: inherit }</style>" +
			"<div id=p><div id=c class=c>x</div><div id=i style=\"padding-left: inherit\">y</div></div>",
	);
	addSheet(document, "#p { margin-left: 3px; padding-left: 2px }");
	const style = (id: string) =>
		dom.window.getComputedStyle(document.getElementById(id)!);
	expect(style("c").marginLeft).toBe("3px");
	expect(style("i").paddingLeft).toBe("2px");
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("a value only a style attribute inherits follows the parent an appended sheet restyles", async () => {
	const {dom, terminal, document} = await mount(
		"<div id=p><div id=i style=\"padding-left: inherit\">y</div></div>",
	);
	addSheet(document, "#p { padding-left: 2px }");
	expect(
		dom.window.getComputedStyle(document.getElementById("i")!).paddingLeft,
	).toBe("2px");
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("an appended display reaches the children it blockifies", async () => {
	const {dom, terminal, document} =
		await mount("<div id=f><span id=s>a</span><span>b</span></div>");
	addSheet(document, "#f { display: flex }");
	expect(dom.window.getComputedStyle(document.getElementById("s")!).display)
		.toBe("block");
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("a counter an appended sheet steps renumbers what reads it", async () => {
	const {dom, terminal, document} = await mount(
		"<style>body { counter-reset: n } .r::before { content: counter(n) \". \" }</style>" +
			"<p class=r>a</p><p class=\"r s\">b</p><p class=r>c</p>",
	);
	addSheet(document, ".s { counter-increment: n }");
	await nextFrame(dom);
	expect(plain(terminal)).toEqual(["0. a", "1. b", "1. c"]);
	addSheet(document, ".r { counter-increment: n }");
	await nextFrame(dom);
	expect(plain(terminal)).toEqual(["1. a", "2. b", "3. c"]);
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("an appended sheet that sets an inherited value on the root restyles everything as a fresh parse does", async () => {
	const {dom, terminal, document} = await mount(
		"<style>body { counter-reset: n } .r { counter-increment: n }" +
			" .r::before { content: counter(n) \". \" }</style>" +
			"<p id=gone>gone</p>" +
			"<p class=r id=a>a</p><ol><li>one</li><li class=r>two</li></ol>" +
			"<div id=host></div>",
	);
	const shadow = document.getElementById("host")!.attachShadow({mode: "open"});
	shadow.innerHTML = "<b id=inner>inner</b>";
	const held = dom.window.getComputedStyle(document.getElementById("a")!);
	await nextFrame(dom);
	addSheet(
		document,
		"html { color: red } .r ~ ol { list-style-position: inside }" +
			" li::after { content: \"!\" } li.r { counter-increment: n 5 }" +
			" #gone { display: none }",
	);
	expect(held.color).toBe(RED);
	expect(dom.window.getComputedStyle(shadow.getElementById("inner")!).color)
		.toBe(RED);
	await nextFrame(dom);
	expect(plain(terminal).slice(0, 3)).toEqual([
		"1. a",
		"    1. one!",
		"    2. 6. two!",
	]);
	// A copy of the markup holds no shadow tree.
	document.getElementById("host")!.remove();
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("a sheet removed after others were appended leaves the styles a fresh parse gives", async () => {
	const {dom, terminal, document} = await mount(
		"<style>.a { color: red } .a::before { content: \"* \" }</style>" +
			"<ul class=a><li>a</li></ul><p class=b>b</p>",
	);
	const first = addSheet(document, ".a { list-style-position: inside }");
	await nextFrame(dom);
	addSheet(document, ".b { color: blue } .b::after { content: \"!\" }");
	await nextFrame(dom);
	first.remove();
	await nextFrame(dom);
	await expectAsFresh(dom, terminal);
	document.head.querySelector("style")!.remove();
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("an element out of the document while a sheet is appended takes the sheet's rules when put back", async () => {
	const {dom, terminal, document} =
		await mount("<div id=home><p class=a id=a>a</p></div>");
	const a = document.getElementById("a")!;
	expect(dom.window.getComputedStyle(a).color).not.toBe(RED);
	a.remove();
	await nextFrame(dom);
	addSheet(document, ".a { color: red }");
	await nextFrame(dom);
	document.getElementById("home")!.append(a);
	expect(dom.window.getComputedStyle(a).color).toBe(RED);
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("sheets added before the first frame give no element a pseudo-element until that frame, which draws what a fresh document draws", async () => {
	const terminal = new MockProcess({cols: 40, rows: 30});
	const dom = new TermDOM({
		transport: terminal.transport,
		html:
			"<style>body { counter-reset: n } .n { counter-increment: n }</style>" +
			"<p class=n>a</p><ol><li>x</li><li class=n>y</li></ol><p class=n>b</p>",
	});
	const document = dom.document as unknown as Document;
	addSheet(document, ".n::before { content: counter(n) \". \" }");
	addSheet(
		document,
		"ol { list-style-position: inside } p::after { content: \"!\" }",
	);
	await Promise.resolve();
	const added = document.createElement("p");
	added.className = "n";
	added.textContent = "c";
	document.body.append(added);
	const elements = [...document.body.querySelectorAll("*")];
	await Promise.resolve();
	expect(elements.map((element) => pseudoElementCount(element))).toEqual(
		elements.map(() => 0),
	);
	dom.attach();
	await nextFrame(dom);
	expect(pseudoElementCount(added)).toBe(2);
	expect(plain(terminal)).toEqual([
		"1. a!",
		"    1. x",
		"    2. 2. y",
		"3. b!",
		"4. c!",
	]);
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("a style read before the first frame follows a sheet added after it", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: "<p class=a id=a>a</p>",
	});
	const document = dom.document as unknown as Document;
	const a = document.getElementById("a")!;
	expect(dom.window.getComputedStyle(a).color).not.toBe(RED);
	addSheet(document, ".a { color: red }");
	await Promise.resolve();
	expect(dom.window.getComputedStyle(a).color).toBe(RED);
	dom.attach();
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("a computed style a script holds follows the sheet appended after it was read", async () => {
	const {dom, document} = await mount("<p class=a id=a>a</p><p id=b>b</p>");
	const held = dom.window.getComputedStyle(document.getElementById("a")!);
	expect(held.color).not.toBe(RED);
	addSheet(document, ".a { color: red }");
	expect(held.color).toBe(RED);
	dom.dispose();
});

test("an appended sheet styles a placeholder and a shadow tree's part", async () => {
	const {dom, terminal, document} =
		await mount("<input placeholder=hint><div id=host></div>");
	const shadow = document.getElementById("host")!.attachShadow({mode: "open"});
	shadow.innerHTML = "<span part=label id=label>label</span>";
	await nextFrame(dom);
	addSheet(
		document,
		"input::placeholder { color: red } #host::part(label) { color: blue }",
	);
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(shadow.getElementById("label")!).color)
		.toBe(BLUE);
	expect(
		dom.window.getComputedStyle(
			document.querySelector("input")!,
			"::placeholder",
		)
			.color,
	).toBe(RED);
	await nextFrame(dom);
	const fresh = await mount("");
	fresh.document.head.innerHTML = document.head.innerHTML;
	fresh.document.body.innerHTML = "<input placeholder=hint>";
	await nextFrame(fresh.dom);
	const firstLine = (screen: MockProcess) =>
		screen.getScreenContents().split("\n")[0];
	expect(firstLine(terminal)).toBe(firstLine(fresh.terminal));
	fresh.dom.dispose();
	dom.dispose();
});

test("an appended sheet restyling a host reaches its shadow tree only through what the host passes down", async () => {
	const {dom, document} = await mount("<x-card id=host></x-card><p>after</p>");
	const shadow = document.getElementById("host")!.attachShadow({mode: "open"});
	shadow.innerHTML =
		"<style>.taking { margin-left: inherit } .own { color: rgb(0, 0, 255) }</style>" +
		"<span class=taking>a</span><span class=own>b</span>";
	await nextFrame(dom);
	const [taking, own] = shadow.querySelectorAll("span");
	expect(dom.window.getComputedStyle(taking).marginLeft).toBe("0px");
	addSheet(
		document,
		"x-card { margin-left: 2px; display: flex } span { color: rgb(255, 0, 0) }",
	);
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(taking).marginLeft).toBe("2px");
	expect(dom.window.getComputedStyle(taking).display).toBe("block");
	// The page's rule for spans is not the tree's.
	expect(dom.window.getComputedStyle(own).color).toBe(BLUE);
	dom.dispose();
});

// What a page builds before its scripts add their sheets.
function article(sections: number): string {
	return Array.from({length: sections}, (_, index) =>
		`<section class=s${index}><h2>t</h2><p>text <b>b</b></p>` +
		"<ul><li>a</li><li>b</li></ul></section>").join("");
}

async function restyledBy(
	dom: TermDOM,
	document: Document,
	css: string,
): Promise<Element[]> {
	const elements = [...document.querySelectorAll("*")];
	const keys = elements.map((element) => getStyleKey(element));
	addSheet(document, css);
	// Read before the observer delivers, which catches the sheet up first.
	expect(dom.window.getComputedStyle(document.body).display).toBe("block");
	await nextFrame(dom);
	return elements.filter((element, index) =>
		getStyleKey(element) !== keys[index]);
}

const BASE =
	"<style>h2::before { content: \"# \" } p::after { content: \".\" }" +
	" li::marker { color: blue } section > p { margin-left: 1px }</style>";

test("an appended sheet whose rules match nothing restyles nothing", async () => {
	const {dom, document} = await mount(BASE + article(30));
	expect(await restyledBy(dom, document, ".absent { color: red }")).toEqual([]);
	dom.dispose();
});

test("an appended sheet that styles one element restyles that element alone", async () => {
	const {dom, document} = await mount(BASE + article(30));
	const restyled = await restyledBy(
		dom,
		document,
		".s7 > p { margin-left: 2px; padding-left: 1px }",
	);
	expect(restyled.map((element) => element.localName)).toEqual(["p"]);
	dom.dispose();
});

test("an appended sheet that sets an inherited value restyles the element it matches and what is under it", async () => {
	const {dom, document} = await mount(BASE + article(30));
	const restyled = await restyledBy(dom, document, ".s3 { color: red }");
	expect(restyled).toEqual([...document.querySelectorAll(".s3, .s3 *")]);
	dom.dispose();
});

test("an appended page rule through ::slotted() restyles nothing, as the page's own slots are given nothing", async () => {
	const {dom, document} = await mount(BASE + article(30));
	const {cascade} = _(dom);
	const elements = [...document.querySelectorAll("*")];
	const built = (): unknown[] => elements.map((element) => {
		const color = dom.window.getComputedStyle(element).color;
		return color === "" ? null : cascade.computedStyleCache.get(element);
	});
	const styles = built();
	// The :hover rule, filed under nothing, has every element judged.
	addSheet(
		document,
		"section slot::slotted(b) { --gap: 1px; color: red } :hover { margin-left: 3px }",
	);
	const after = built();
	const restyled = elements.filter((_element, index) =>
		after[index] !== styles[index]);
	expect(restyled).toEqual([]);
	dom.dispose();
});

test("a class that makes a tree's ::slotted() rule match what its slot was given restyles that element", async () => {
	const {dom, document} = await mount("<x-card><b>given</b></x-card>");
	const card = document.querySelector("x-card")!;
	const root = card.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>slot::slotted(.on) { color: rgb(255, 0, 0) }</style><slot></slot>";
	await nextFrame(dom);
	const given = document.querySelector("b")!;
	expect(dom.window.getComputedStyle(given).color).not.toBe("rgb(255, 0, 0)");
	given.classList.add("on");
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(given).color).toBe("rgb(255, 0, 0)");
	given.classList.remove("on");
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(given).color).not.toBe("rgb(255, 0, 0)");
	dom.dispose();
});

test("an appended ::before rule restyles only the element it gives one", async () => {
	const {dom, terminal, document} = await mount(BASE + article(30));
	const restyled = await restyledBy(
		dom,
		document,
		".s4 b::before { content: \"[\" }",
	);
	expect(restyled).toEqual([document.querySelector(".s4 b")]);
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("an appended sheet that puts one list's markers inside restyles that list and its items", async () => {
	const {dom, terminal, document} = await mount(BASE + article(30));
	const restyled = await restyledBy(
		dom,
		document,
		".s5 ul { list-style-position: inside }",
	);
	expect(restyled).toEqual([...document.querySelectorAll(".s5 ul, .s5 li")]);
	await expectAsFresh(dom, terminal);
	dom.dispose();
});

test("an appended rule in a layer the page declared restyles only what it matches", async () => {
	const {dom, document} = await mount(
		"<style>@layer a, b; @layer a { p { color: green } }</style>" + article(30),
	);
	const restyled = await restyledBy(
		dom,
		document,
		"@layer b { .s9 > p { margin-left: 2px } }",
	);
	expect(restyled.map((element) => element.localName)).toEqual(["p"]);
	dom.dispose();
});

// Each rule's subject is held by elements the walk judges, and a subject
// no name or key narrows is judged everywhere.
for (
	const [name, css, selector] of [
		["an id", "#deep { padding-left: 1px }", "#deep"],
		["a second class", ".x.s2 { padding-left: 1px }", ".s2"],
		["an attribute", "[data-k] { padding-left: 1px }", "[data-k]"],
		["a name", "li { padding-left: 1px }", "li"],
		["one of names", ":is(h2, b) { padding-left: 1px }", "h2, b"],
		["the root", ":root { padding-left: 1px }", ":root"],
		["no key", ".s1 > * { padding-left: 1px }", ".s1 > *"],
		["a name's ::after", "h2::after { content: \"!\" }", "h2"],
		["a class's ::before", ".s2::before { content: \"!\" }", ".s2"],
	] as const
) {
	test(`an appended rule whose subject is ${name} restyles what it matches`, async () => {
		const {dom, terminal, document} = await mount(
			BASE + article(4) + "<p id=deep data-k=1>d</p>",
		);
		document.querySelector(".s2")!.classList.add("x");
		await nextFrame(dom);
		const restyled = await restyledBy(dom, document, css);
		for (const element of document.querySelectorAll(selector)) {
			expect(restyled).toContain(element);
		}
		await expectAsFresh(dom, terminal);
		dom.dispose();
	});
}

test("an appended rule restyles an element whose name it spells in another case", async () => {
	const {dom, document} = await mount("<p>x</p>");
	const upper = document.createElementNS(
		"http://www.w3.org/1999/xhtml",
		"ASIDE",
	);
	upper.textContent = "a";
	document.body.append(upper);
	await nextFrame(dom);
	addSheet(document, "aside { color: red }");
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(upper).color).toBe(RED);
	dom.dispose();
});

test("an appended rule in a quirks document matches classes in any case", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: "<p class=note id=n>x</p>",
	});
	const document = dom.document as unknown as Document;
	expect(document.compatMode).toBe("BackCompat");
	dom.attach();
	await nextFrame(dom);
	addSheet(document, ".NOTE { color: red }");
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(document.getElementById("n")!).color)
		.toBe(RED);
	dom.dispose();
});

test("a held computed style follows its element to another document and back", async () => {
	const {dom, document} = await mount(
		"<style>p { color: red } div p { color: blue }</style><div></div><p>a</p>",
	);
	const paragraph = document.querySelector("p")!;
	const held = dom.window.getComputedStyle(paragraph);
	expect(held.color).toBe("rgb(255, 0, 0)");
	document.implementation.createHTMLDocument("").body.append(paragraph);
	document.querySelector("div")!.append(paragraph);
	expect(held.color).toBe("rgb(0, 0, 255)");
	dom.dispose();
});

// The sheet, whether the style of #kept is the same object once it has
// joined, and whether it still is once it has left.
const LOCAL_SHEETS: Array<[string, string, boolean]> = [
	[
		"holds @keyframes",
		"@keyframes k { to { opacity: 0 } } .none { top: 0 }",
		true,
	],
	["holds @font-face", "@font-face { font-family: f } .none { top: 0 }", true],
	["names no subject", ":where(.none) * { color: red }", true],
	["sets a color under it", "#kept { color: red }", false],
];
for (const [what, css, kept] of LOCAL_SHEETS) {
	test(`a sheet that ${what} restyles only what it changes`, async () => {
		const {dom, terminal, document} = await mount(
			"<style>#kept { color: blue }</style>" +
				"<div id=around><p>a</p><b id=kept>b</b></div>",
		);
		const {cascade} = _(dom);
		const element = document.getElementById("kept")!;
		const read = (): unknown => {
			expect(dom.window.getComputedStyle(element).color).not.toBe("");
			return cascade.computedStyleCache.get(element);
		};
		const before = read();
		const sheet = addSheet(document, css);
		await expectAsFresh(dom, terminal);
		const joined = read();
		expect(joined === before).toBe(kept);
		sheet.remove();
		await expectAsFresh(dom, terminal);
		expect(read() === joined).toBe(kept);
		dom.dispose();
	});
}

test("an element the page shows follows a sheet that also restyles the root", async () => {
	const ROOT = ":root { color: teal }";
	const cases: Array<[string, string, string]> = [
		// An empty inline gains a border in a block that splits an inline.
		[
			"<span>a<i><b id=x></b></i>z</span>",
			"i { display: block }",
			`${ROOT} b { border-left: 1px solid }`,
		],
		// A block loses its box in a block that becomes an inline-block.
		[
			"<div><p id=x>p</p></div>",
			"",
			`${ROOT} p { display: contents } div { display: inline-block }`,
		],
	];
	for (const [html, before, css] of cases) {
		const {dom, terminal, document} =
			await mount(`<style>${before}</style>${html}`);
		addSheet(document, css);
		await expectAsFresh(dom, terminal);
		const fresh = await mount(`<style>${before} ${css}</style>${html}`);
		const rect = (of: Document): string =>
			JSON.stringify(of.getElementById("x")!.getBoundingClientRect());
		expect(rect(document)).toBe(rect(fresh.document));
		fresh.dom.dispose();
		dom.dispose();
	}
});

test("a <style> the page shows gets its own generated content", async () => {
	const {dom, terminal, document} = await mount(
		"<style>div style { display: block } style::before { content: \"> \" }" +
			"</style><div></div>",
	);
	const style = document.createElement("style");
	style.textContent = ".q { top: 0 }";
	document.querySelector("div")!.append(style);
	await nextFrame(dom);
	expect(plain(terminal)).toEqual(["> .q { top: 0 }"]);
	dom.dispose();
});
