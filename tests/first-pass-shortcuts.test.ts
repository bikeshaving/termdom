/**
 * The first style and layout of a large document skips work a rule or a
 * transition cannot reach: a pseudo-element rule whose ancestors an
 * element lacks, and the walk to the root for a running transition an
 * element is not under. Every style and screen must be what the full
 * work gives.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {toBase64} from "../src/internal/imagecodecs.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.ts";

function describe(dom: TermDOM): string[] {
	const {document, window} = dom;
	return [...document.body.querySelectorAll("*")].map((element, index) => {
		const pseudo = ["::before", "::after"].map((type) => {
			const style = window.getComputedStyle(element, type);
			return `${style.content} ${style.color}`;
		});
		return `${index} ${element.localName} ${pseudo.join(" | ")}`;
	});
}

async function mount(
	css: string,
	html: string,
): Promise<{dom: TermDOM; terminal: MockProcess; document: Document}> {
	const terminal = new MockProcess({cols: 40, rows: 30});
	const dom = new TermDOM({transport: terminal.transport});
	const document = dom.document as unknown as Document;
	document.head.innerHTML = `<style>${css}</style>`;
	document.body.innerHTML = html;
	dom.attach();
	await nextFrame(dom);
	return {dom, terminal, document};
}

async function expectAsFresh(
	dom: TermDOM,
	terminal: MockProcess,
	document: Document,
): Promise<void> {
	await nextFrame(dom);
	const fresh = await mount("", "");
	fresh.document.head.innerHTML = document.head.innerHTML;
	fresh.document.body.innerHTML = document.body.innerHTML;
	await nextFrame(fresh.dom);
	expect(describe(dom)).toEqual(describe(fresh.dom));
	expect(terminal.getScreenContents()).toBe(fresh.terminal.getScreenContents());
	await fresh.dom.dispose();
}

// Past the count of content rules that walks the rules, so each element
// is tried against its own candidates.
const MANY_RULES = Array.from(
	{length: 20},
	(_, index) => `.unused${index} b::before { content: "u${index}"; }`,
).join("\n");

test("a ::before rule draws on the elements whose ancestors it names and on no others", async () => {
	const {dom, terminal, document} = await mount(
		`${MANY_RULES}
		.box a::before { content: "["; }
		.box > a::after { content: "]"; }
		.list { counter-reset: item; } .list li::before { counter-increment: item; content: counter(item) ". "; }
		.pair + p a::before { content: "+"; }`,
		`<div class="box"><a>in</a> <span><a>deep</a></span></div>
		<div><a>out</a></div>
		<ul class="list"><li>one</li><li>two</li></ul>
		<ul><li>plain</li></ul>
		<div class="pair">x</div><p><a>after</a></p><p><a>later</a></p>`,
	);
	const links = [...document.querySelectorAll("a")];
	const before = (element: Element) =>
		dom.window.getComputedStyle(element, "::before").content;
	const after = (element: Element) =>
		dom.window.getComputedStyle(element, "::after").content;
	expect(links.map(before)).toEqual([`"["`, `"["`, "normal", `"+"`, "normal"]);
	expect(links.map(after)).toEqual([
		`"]"`,
		"normal",
		"normal",
		"normal",
		"normal",
	]);
	expect(terminal.getScreenContents()).toContain("[in] [deep");
	expect(terminal.getScreenContents()).toContain("1. one");
	expect(terminal.getScreenContents()).toContain("2. two");
	await expectAsFresh(dom, terminal, document);
	await dom.dispose();
});

test("an element that gains the ancestor a ::before rule names draws it, and one that loses it stops", async () => {
	const {dom, terminal, document} = await mount(
		`${MANY_RULES}
		.box a::before { content: "["; }
		.list { counter-reset: item; } .list li::before { counter-increment: item; content: counter(item) ". "; }`,
		`<div id="a"><a>one</a></div><div id="b" class="box"><a>two</a></div>
		<ul id="l"><li>first</li><li>second</li></ul>`,
	);
	document.getElementById("a")!.className = "box";
	document.getElementById("b")!.className = "";
	document.getElementById("l")!.className = "list";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("[one");
	expect(terminal.getScreenContents()).not.toContain("[two");
	expect(terminal.getScreenContents()).toContain("2. second");
	await expectAsFresh(dom, terminal, document);
	await dom.dispose();
});

test("a shadow tree's ::before rule names ancestors inside the tree", async () => {
	const {dom, terminal, document} = await mount(
		MANY_RULES,
		`<div id="host"></div>`,
	);
	const root = document.getElementById("host")!.attachShadow({mode: "open"});
	root.innerHTML = `<style>${MANY_RULES} .wrap span::before { content: "*"; }
		:host(.on) em::before { content: "!"; }</style>
		<div class="wrap"><span>in</span></div><span>out</span><em>em</em>`;
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("*in");
	expect(terminal.getScreenContents()).not.toContain("*out");
	expect(terminal.getScreenContents()).not.toContain("!em");
	document.getElementById("host")!.className = "on";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("!em");
	await dom.dispose();
});

const TRANSITION =
	"<style>#parent { color: rgb(0, 0, 0); transition: color 100s steps(1, jump-both); }" +
	"#parent i::before { content: \"b\"; }</style>" +
	"<div id='parent'><span id='child'>x</span><i>i</i></div><div id='other'><span id='moved'>y</span></div>";

test("an element under a running transition reads the moving values, and one moved under it starts to", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport, html: TRANSITION});
	dom.attach();
	await nextFrame(dom);
	const {document, window} = dom;
	const parent = document.getElementById("parent")!;
	const moved = document.getElementById("moved")!;
	parent.style.color = "rgb(255, 255, 255)";
	await nextFrame(dom);
	const middle = window.getComputedStyle(parent).color;
	expect(middle).not.toBe("rgb(255, 255, 255)");
	expect(middle).not.toBe("rgb(255, 255, 255)");
	const child = document.getElementById("child")!;
	expect(window.getComputedStyle(child).color).toBe(middle);
	expect(getStyleKey(child)).toBe(null);
	// Read outside the transition first, then moved under it.
	expect(getStyleKey(moved)).not.toBe(null);
	parent.append(moved);
	await nextFrame(dom);
	expect(getStyleKey(moved)).toBe(null);
	expect(window.getComputedStyle(moved).color).toBe(middle);
	// And moved out again.
	document.getElementById("other")!.append(moved);
	await nextFrame(dom);
	expect(getStyleKey(moved)).not.toBe(null);
	expect(window.getComputedStyle(moved).color).toBe("rgb(255, 255, 255)");
	await dom.dispose();
});

test("a pseudo-element under a running transition is drawn in its host's moving color", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		html: TRANSITION,
	});
	dom.attach();
	await nextFrame(dom);
	const {document} = dom;
	document.getElementById("parent")!.style.color = "rgb(255, 255, 255)";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("bi");
	// One color for the two cells: no escape between them.
	expect(terminal.getStaticANSI()).toContain("bi");
	await dom.dispose();
});

test("a transition hover starts, with no record of a change, reaches the elements under it", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: TRANSITION.replace(
			"</style>",
			"#parent:hover { color: rgb(255, 255, 255); }" +
				"#other { transition: color 100s steps(1, jump-both); }</style>",
		),
	});
	dom.attach();
	await nextFrame(dom);
	const {document, window} = dom;
	// A transition elsewhere, which the child is not under.
	document.getElementById("other")!.style.color = "rgb(255, 0, 0)";
	await nextFrame(dom);
	const child = document.getElementById("child")!;
	expect(getStyleKey(child)).not.toBe(null);
	(terminal.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
		"data",
		Buffer.from("\x1b[<35;1;1M"),
	);
	await inputDispatched();
	await nextFrame(dom);
	const middle = window.getComputedStyle(document.getElementById("parent")!)
		.color;
	expect(middle).not.toBe("rgb(0, 0, 0)");
	expect(middle).not.toBe("rgb(255, 255, 255)");
	expect(getStyleKey(child)).toBe(null);
	expect(window.getComputedStyle(child).color).toBe(middle);
	await dom.dispose();
});

test("an image's bytes are written in the same base64 as a byte at a time would write them", () => {
	const bytes = new Uint8ClampedArray(0x6000 * 2 + 7);
	for (let index = 0; index < bytes.length; index++) {
		bytes[index] = (index * 131 + 17) & 255;
	}
	for (const length of [0, 1, 2, 3, 4, 0x6000, 0x6000 + 1, bytes.length]) {
		const part = bytes.subarray(5, 5 + length);
		expect(toBase64(part)).toBe(
			Buffer.from(part.buffer, part.byteOffset, part.byteLength)
				.toString("base64"),
		);
	}
});

test("a rule whose subject is one of several names matches each of them and nothing else", async () => {
	const {dom, terminal, document} = await mount(
		`:where(td, th) { color: rgb(0, 0, 255); }
		:is(b, i, B).x::before { content: "+"; }
		:is(ul, ol) > :where(li, p) { margin-left: 3px; }`,
		`<table><tr><th>h</th><td>d</td></tr></table>
		<span>s</span><b class="x">b</b><i class="x">i</i><i>j</i>
		<ul><li>l</li><p>p</p></ul><div><p>q</p></div>`,
	);
	const style = (selector: string) =>
		dom.window.getComputedStyle(document.querySelector(selector)!);
	expect(style("th").color).toBe("rgb(0, 0, 255)");
	expect(style("td").color).toBe("rgb(0, 0, 255)");
	expect(style("span").color).not.toBe("rgb(0, 0, 255)");
	const before = (selector: string) =>
		dom.window.getComputedStyle(document.querySelector(selector)!, "::before")
			.content;
	expect([before("b.x"), before("i.x"), before("i:not(.x)")])
		.toEqual([`"+"`, `"+"`, "normal"]);
	expect(style("ul > p").marginLeft).toBe("3px");
	expect(style("li").marginLeft).toBe("3px");
	expect(style("div > p").marginLeft).toBe("0px");
	await expectAsFresh(dom, terminal, document);
	await dom.dispose();
});
