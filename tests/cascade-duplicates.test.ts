/**
 * Style rules that were written in more than one place and gave different
 * answers: each case here is one that a copy got wrong.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

interface Page {
	dom: TermDOM;
	terminal: MockProcess;
	document: Document;
	get(id: string): HTMLElement;
	read(id: string, property: string, pseudo?: string): string;
}

async function open(
	html: string,
	cellSize?: {width: number; height: number},
): Promise<Page> {
	const terminal = new MockProcess({cols: 60, rows: 24});
	const dom = new TermDOM({transport: terminal.transport, cellSize});
	dom.document.body.innerHTML = html;
	dom.attach();
	await nextFrame(dom);
	const {document, window} = dom;
	const get = (id: string): HTMLElement => document.getElementById(id)!;
	const read = (id: string, property: string, pseudo?: string): string =>
		window.getComputedStyle(get(id), pseudo).getPropertyValue(property);
	return {dom, terminal, document, get, read};
}

const CHANGES: Array<[string, (parent: HTMLElement) => void]> = [
	["a class", (parent) => parent.classList.add("on")],
	["an id", (parent) => (parent.id = "on")],
	["an attribute", (parent) => parent.setAttribute("data-on", "")],
	[
		"an inline style",
		(parent) =>
			(parent.style.cssText =
			"background-color:rgb(1,2,3);text-overflow:ellipsis"),
	],
];

for (const [name, change] of CHANGES) {
	test(`${name} on a parent reaches a child's inherit`, async () => {
		const {dom, get, read} = await open(
			`
			<style>
				.c, .inner { background-color: inherit; text-overflow: inherit }
				.on, #on, [data-on] {
					background-color: rgb(1,2,3); text-overflow: ellipsis
				}
			</style>
			<div id=p><div id=c class=c><div id=inner class=inner>x</div></div>
			<div id=own style="background-color:inherit">y</div></div>`,
		);
		expect(read("inner", "background-color")).toBe("rgba(0, 0, 0, 0)");
		expect(read("own", "background-color")).toBe("rgba(0, 0, 0, 0)");
		// A change to something else keeps what the child took.
		get("p").style.borderTopLeftRadius = "1px";
		await nextFrame(dom);
		change(get("p"));
		expect(read("inner", "background-color")).toBe("rgb(1, 2, 3)");
		expect(read("inner", "text-overflow")).toBe("ellipsis");
		expect(read("own", "background-color")).toBe("rgb(1, 2, 3)");
		dom.dispose();
	});
}

test("a change to a parent's layout reaches a child's inherit", async () => {
	const {dom, get} = await open(
		`
		<style>.on { width: 20ch }</style>
		<div id=p style="width:fit-content"><div id=c style="width:inherit">x
		</div></div>`,
	);
	const before = get("c").getBoundingClientRect().width;
	get("p").removeAttribute("style");
	get("p").className = "on";
	await nextFrame(dom);
	expect(get("c").getBoundingClientRect().width).toBe(
		get("p").getBoundingClientRect().width,
	);
	expect(get("c").getBoundingClientRect().width).not.toBe(before);
	dom.dispose();
});

test("CSS-wide keywords are read in any case", async () => {
	const {dom, read} = await open(
		`
		<div id=p style="text-overflow:ellipsis;--w:INHERIT">
		<div id=a style="text-overflow:INHERIT"></div>
		<div id=b style="text-overflow:UNSET"></div>
		<div id=c style="text-overflow:Revert"></div>
		<div id=d style="text-overflow:var(--k, Inherit)"></div></div>
		<div style="display:flex"><div id=e style="display:INITIAL"></div></div>`,
	);
	expect(read("a", "text-overflow")).toBe("ellipsis");
	expect(read("b", "text-overflow")).toBe("clip");
	expect(read("c", "text-overflow")).toBe("clip");
	expect(read("d", "text-overflow")).toBe("ellipsis");
	expect(read("e", "display")).toBe("block");
	dom.dispose();
});

test("a variable that is missing or a CSS-wide keyword is as declared", async () => {
	const {dom, read} = await open(
		`
		<div style="color:rgb(1,2,3);border:1px solid rgb(4,5,6)">
		<div id=a style="color:var(--none);border-top-color:var(--none)"></div>
		<div id=b style="color:var(--none, INHERIT);border:var(--none, inherit)">
		</div><div id=c style="color:var(--none, initial)"></div></div>`,
	);
	expect(read("a", "color")).toBe("rgb(1, 2, 3)");
	expect(read("a", "border-top-color")).toBe("rgb(1, 2, 3)");
	expect(read("b", "color")).toBe("rgb(1, 2, 3)");
	expect(read("b", "border-top-color")).toBe("rgb(4, 5, 6)");
	expect(read("b", "border-top-style")).toBe("solid");
	expect(read("c", "color")).not.toBe("rgb(1, 2, 3)");
	dom.dispose();
});

test("percentage edges are of the containing block", async () => {
	const {dom, read} =
		await open(`<div style="box-sizing:content-box;width:100px;padding:20px">
		<div id=c style="padding-left:10%;margin-left:10%">x</div></div>`, {
			width: 1,
			height: 1,
		});
	expect(read("c", "padding-left")).toBe("10px");
	expect(read("c", "margin-left")).toBe("10px");
	dom.dispose();
});

test("insets are measured from the border as it is drawn", async () => {
	const {dom, read} =
		await open(`<div style="position:relative;border:1px solid;width:160px">
		<div id=c style="position:absolute">x</div></div>`, {width: 8, height: 16});
	expect(read("c", "left")).toBe("0px");
	expect(read("c", "top")).toBe("0px");
	dom.dispose();
});

test("a pseudo-element's style reads back as an element's does", async () => {
	const {dom, read, document} = await open(
		`
		<style>
			#a, #a::before { color: CanvasText; content: "x"; display: block }
		</style><div id=a>a</div>`,
	);
	for (const property of [
		"color",
		"caret-color",
		"outline-color",
		"min-width",
		"COLOR",
		"margin",
	]) {
		expect([property, read("a", property, "::before")]).toEqual([
			property,
			read("a", property),
		]);
	}
	expect(
		document.defaultView!.getComputedStyle(
			document.getElementById("a")!,
			"::before",
		).content,
	).toBe("\"x\"");
	dom.dispose();
});

test("a stylesheet link that moves is styled again", async () => {
	const {dom, document, get, read} = await open(
		`
		<style>link { color: rgb(1,2,3) } section link { color: rgb(4,5,6) }
		</style><section><link id=l rel=stylesheet></section>`,
	);
	expect(read("l", "color")).toBe("rgb(4, 5, 6)");
	document.body.append(get("l"));
	expect(read("l", "color")).toBe("rgb(1, 2, 3)");
	dom.dispose();
});

test("a counter's name can hold a space", async () => {
	for (const name of ["ab", "a\\ b", "a\\;b"]) {
		const {dom, get, terminal} = await open(
			`
			<style>.on { counter-increment: ${name} 5 }
			b::before { content: counter(${name}) }</style>
			<div id=a></div><b id=b></b>`,
		);
		get("a").className = "on";
		await nextFrame(dom);
		expect(terminal.getPlainText()).toContain("5");
		dom.dispose();
	}
});

test("only an ol reads start and reversed", async () => {
	const {dom, terminal} = await open(
		`
		<ul start=5 style="list-style-type:decimal"><li>a</li><li>b</li></ul>
		<ol start=5><li>c</li></ol><ol reversed><li>d</li><li>e</li></ol>`,
	);
	const text = terminal.getPlainText();
	for (const line of ["1. a", "2. b", "5. c", "2. d", "1. e"]) {
		expect(text).toContain(line);
	}
	dom.dispose();
});

test("an escaped dot in a layer's name nests nothing", async () => {
	const {dom, read} = await open(
		`
		<style>@layer a\\.b, z, a\\.c; @layer z { #p { color: rgb(1,1,1) } }
		@layer a\\.c { #p { color: rgb(2,2,2) } }
		@layer one.two { #q { color: rgb(3,3,3) } }
		@layer one { #q { color: rgb(4,4,4) } }</style>
		<p id=p>p</p><p id=q>q</p>`,
	);
	expect(read("p", "color")).toBe("rgb(2, 2, 2)");
	expect(read("q", "color")).toBe("rgb(4, 4, 4)");
	dom.dispose();
});

test("inherit as a variable's fallback is read from each element's parent", async () => {
	const {dom, get, read} = await open(
		`
		<style>.c { opacity: var(--none, inherit) }</style>
		<div style="opacity:.5"><p id=a class=c>a</p></div>
		<div id=p><p id=b class=c>b</p></div>`,
	);
	expect(read("a", "opacity")).toBe("0.5");
	expect(read("b", "opacity")).toBe("1");
	get("p").style.opacity = "0.7";
	expect(read("b", "opacity")).toBe("0.7");
	dom.dispose();
});

test("an element that becomes a list item renumbers those after it", async () => {
	const inside = "display:list-item;list-style:decimal inside";
	for (const tag of ["b", "button", "div"]) {
		const {dom, terminal, get} =
			await open(`<${tag} id=a>x</${tag}><div style="${inside}">item</div>`);
		const shown: string[] = [];
		for (const display of ["", "list-item", "none"]) {
			get("a").style.display = display;
			await nextFrame(dom);
			shown.push(/(\d+)\. item/.exec(terminal.getPlainText())![1]);
		}
		expect(shown).toEqual(["1", "2", "1"]);
		dom.dispose();
	}
});

test("computed names keep their case and keywords lose theirs", async () => {
	const {dom, get, read} = await open("<div id=a></div>");
	const cases: Array<[string, string, string]> = [
		["animation-name", "my_Anim", "my_Anim"],
		["animation-name", "myAnim", "myAnim"],
		["animation-name", "NONE", "none"],
		["list-style-type", "DECIMAL", "decimal"],
		["display", "Block", "block"],
		["color", "r\\65 d", "rgb(255, 0, 0)"],
		["float", "L\\45 ft", "left"],
	];
	for (const [property, value, computed] of cases) {
		get("a").style.cssText = `${property}:${value}`;
		expect(read("a", property)).toBe(computed);
	}
	dom.dispose();
});

test("border-image keeps the slashes between its sizes", async () => {
	const {dom, get} = await open("<div id=a></div>");
	const {style} = get("a");
	for (
		const value of [
			'url("a.png") 30 / 10px / 2 round',
			'url("a.png") 30 / 10px',
			'url("a.png") 30 / 1 / 2',
			'url("a.png") 30',
			"none",
		]
	) {
		style.borderImage = value;
		expect(style.borderImage).toBe(value);
	}
	dom.dispose();
});

test("keyframes and counter styles refuse the names kept for CSS", async () => {
	const {dom, document} = await open(
		"<style>@keyframes none {} @keyframes 'none' {} @keyframes '' {}" +
			"@counter-style none {} @counter-style Decimal {} @counter-style a {}" +
			"</style>",
	);
	const {cssRules} = document.querySelector("style")!.sheet!;
	expect(Array.from(cssRules, (rule) => (rule as CSSKeyframesRule).name))
		.toEqual(["none", "", "a"]);
	expect(cssRules[1].cssText).toContain('@keyframes "" {');
	dom.dispose();
});

test("a list's gutter follows the attributes that number it", async () => {
	for (const [id, name] of [["item", "value"], ["list", "start"]]) {
		const {dom, get, read} =
			await open("<ol id=list><li id=item>a</li><li id=b>b</li></ol>");
		const before = get("b").getBoundingClientRect().x;
		get(id).setAttribute(name, "99999");
		await nextFrame(dom);
		const after = get("b").getBoundingClientRect().x;
		expect(after).toBeGreaterThan(before);
		expect(read("list", "padding-left")).toBe(`${after}px`);
		dom.dispose();
	}
});
