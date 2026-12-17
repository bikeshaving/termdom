import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const readScreen = (terminal: MockProcess): string =>
	terminal
		.getPlainText()
		.split("\n")
		.map((l) => l.trimEnd())
		.join("\n")
		.trimEnd();

function styles(dom: TermDOM): string {
	const out: string[] = [];
	const walk = (parent: any, depth: string): void => {
		for (const el of parent.children) {
			const s = dom.window.getComputedStyle(el);
			const b = dom.window.getComputedStyle(el, "::before");
			out.push(
				`${depth}${el.localName}#${el.id}.${el.className} ${s.color} ${s.fontWeight} ${s.display} ${s.marginLeft} ${s.textDecorationLine} ${b.content}`,
			);
			if (el.shadowRoot) walk(el.shadowRoot, depth + " /");
			walk(el, depth + " ");
		}
	};
	walk(dom.document.body, "");
	return out.join("\n");
}

test("a <style> appended to a shadow root is read by the same tick's getComputedStyle", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.body.innerHTML = "<x-a></x-a>";
	const host = dom.document.querySelector("x-a")!;
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<span id=s>s</span>";
	await dom.attach();
	await nextFrame(dom);
	const span = root.getElementById("s")!;
	void dom.window.getComputedStyle(span).color;
	const style = dom.document.createElement("style");
	style.textContent = "span { color: rgb(255, 0, 0) }";
	root.append(style);
	const first = dom.window.getComputedStyle(span).color;
	const second = dom.window.getComputedStyle(span).color;
	expect({first, second}).toEqual({
		first: "rgb(255, 0, 0)",
		second: "rgb(255, 0, 0)",
	});
	await dom.dispose();
});

test("adoptedStyleSheets set is read by the same tick's getComputedStyle", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.body.innerHTML = "<x-a></x-a>";
	const host = dom.document.querySelector("x-a")!;
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<span id=s>s</span>";
	await dom.attach();
	await nextFrame(dom);
	const span = root.getElementById("s")!;
	void dom.window.getComputedStyle(span).color;
	const sheet = new (dom.window as any).CSSStyleSheet();
	sheet.replaceSync("span { color: rgb(255, 0, 0) }");
	root.adoptedStyleSheets = [sheet];
	const first = dom.window.getComputedStyle(span).color;
	expect(first).toBe("rgb(255, 0, 0)");
	await dom.dispose();
});

const DROPS: Array<[string, string, string]> = [
	[
		"nested layer in a style rule ranks the others",
		"<style id=x>div { @layer a { color: rgb(1,1,1) } }</style><style>@layer b { div { color: rgb(0,128,0) } } @layer a { div { color: rgb(0,0,255) } }</style>",
		"<div>d</div>",
	],
	[
		"counters",
		"<style id=x>li { counter-increment: n } li::before { content: counter(n) \".\" }</style><style>ol{list-style:none}</style>",
		"<ol><li>a</li><li>b</li></ol>",
	],
	[
		"marker and list item",
		"<style id=x>p { display: list-item; margin-left: 4ch } p::marker { content: \"> \" } li::marker { content: \"# \" }</style>",
		"<p>a</p><ul><li>b</li></ul>",
	],
	[
		"custom property",
		"<style id=x>:root { --v: rgb(9,9,9) }</style><style>i { color: var(--v, rgb(1,2,3)) }</style>",
		"<div><i>a</i></div>",
	],
	[
		"has and siblings",
		"<style id=x>div:has(.q) ~ p { color: rgb(9,0,0) } b + i { font-weight: bold } p:last-child { margin-left: 3px }</style>",
		"<div><b class=q>q</b><i>i</i></div><p>p</p><p>p</p>",
	],
	[
		"media wrapped",
		"<style id=x>@media all { @supports (display:block) { i { color: rgb(9,0,0) } } }</style>",
		"<i>i</i>",
	],
	[
		"important",
		"<style>i { color: rgb(1,2,3) }</style><style id=x>* { color: rgb(9,0,0) !important }</style>",
		"<i>i</i>",
	],
	[
		"display none",
		"<style id=x>i { display: none }</style>",
		"<p>a<i>hidden</i>b</p>",
	],
];
for (const [name, head, body] of DROPS) {
	test(`dropping a sheet: ${name}`, async () => {
		const terminal = new MockProcess({cols: 40, rows: 10});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.head.innerHTML = head;
		dom.document.body.innerHTML = body;
		await dom.attach();
		await nextFrame(dom);
		styles(dom);
		dom.document.getElementById("x")!.remove();
		await nextFrame(dom);
		const t2 = new MockProcess({cols: 40, rows: 10});
		const whole = new TermDOM({transport: t2.transport});
		whole.document.head.innerHTML = dom.document.head.innerHTML;
		whole.document.body.innerHTML = dom.document.body.innerHTML;
		await whole.attach();
		await nextFrame(whole);
		expect({styles: styles(dom), screen: readScreen(terminal)}).toEqual({
			styles: styles(whole),
			screen: readScreen(t2),
		});
		await dom.dispose();
		await whole.dispose();
	});
}

test("a host child moved to another host and removed in one batch leaves its first slot", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<x-h id=a><b>one</b><i>two</i></x-h><x-h id=b><u>three</u></x-h>";
	for (const host of dom.document.querySelectorAll("x-h")) {
		host.attachShadow({
			mode: "open",
		}).innerHTML = "<div>[<slot>none</slot>]</div>";
	}
	await dom.attach();
	await nextFrame(dom);
	const a = dom.document.getElementById("a")!;
	const b = dom.document.getElementById("b")!;
	const moved = a.querySelector("b")!;
	b.append(moved);
	moved.remove();
	await nextFrame(dom);
	expect(readScreen(terminal)).toBe("[two]\n[three]");
	await dom.dispose();
});

test("gradient text: transparent color with background-clip: text", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<h1 style='background: linear-gradient(red, blue); -webkit-background-clip: text; background-clip: text; color: transparent'>HEADLINE</h1>";
	await dom.attach();
	await nextFrame(dom);
	expect(readScreen(terminal)).toContain("HEADLINE");
	await dom.dispose();
});

test("selected transparent text shows its selection", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<p id=a>AAAA</p><p id=b style='color: transparent'>BBBB</p>";
	await dom.attach();
	await nextFrame(dom);
	dom.window.getSelection()!.selectAllChildren(dom.document.body);
	await nextFrame(dom);
	const line = (row: number): any =>
		(terminal as any).terminal.buffer.active.getLine(row);
	const rows: string[] = [];
	for (let row = 0; row < 4; row++) {
		let s = "";
		for (let col = 0; col < 6; col++) {
			const cell = line(row).getCell(col);
			s += cell.isInverse() || cell.getBgColorMode() !== 0 ? "#" : ".";
		}
		rows.push(s);
	}
	// Both rows show the selection's fill; only the first shows its text.
	expect(rows.slice(0, 2)).toEqual(["####..", "####.."]);
	expect(readScreen(terminal)).not.toContain("BBBB");
	await dom.dispose();
});

test("text turning transparent and back repaints", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<p>a <span id=s>WORD</span> <u id=u style='text-decoration-color: red'>UNDER</u> z</p>";
	await dom.attach();
	await nextFrame(dom);
	const s = dom.document.getElementById("s")!;
	s.style.color = "transparent";
	await nextFrame(dom);
	const hidden = readScreen(terminal);
	s.style.color = "";
	await nextFrame(dom);
	expect({hidden, shown: readScreen(terminal)}).toEqual({
		hidden: "a      UNDER z",
		shown: "a WORD UNDER z",
	});
	await dom.dispose();
});
