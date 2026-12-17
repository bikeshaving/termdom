/**
 * A virtual list adds rows of components that adopt shared sheets, and
 * drops the rows scrolled away, some holding a <style> of their own. The
 * roots a batch brings are read together, those it takes are let go
 * together, and a sheet that leaves takes only its own rules. Each page
 * must style and draw as one built with the rows it has.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const SHARED = [
	".t { color: rgb(200, 0, 0) } :host([wide]) .t { margin-left: 2px }",
	".t::before { content: \"> \" } .u { font-weight: bold }",
	":host { display: block } .t + .u { text-decoration: underline }",
	"@media all { .u { color: rgb(0, 0, 200) } }",
];

interface Page {
	dom: TermDOM;
	terminal: MockProcess;
	feed: HTMLElement;
	sheets: CSSStyleSheet[];
}

async function mount(): Promise<Page> {
	const terminal = new MockProcess({cols: 60, rows: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const window = dom.window as any;
	dom.document.head.innerHTML =
		"<style>article { color: rgb(0, 100, 0) } .note { font-style: italic }</style>";
	const sheets = SHARED.map((text) => {
		const sheet = new window.CSSStyleSheet();
		sheet.replaceSync(text);
		return sheet;
	});
	const feed = dom.document.createElement("main");
	dom.document.body.append(feed);
	await dom.attach();
	await nextFrame(dom);
	return {dom, terminal, feed: feed as HTMLElement, sheets};
}

// A row is the same whichever page builds it.
function row(page: Page, id: number): HTMLElement {
	const {document} = page.dom;
	const article = document.createElement("article");
	article.id = `r${id}`;
	let parent: HTMLElement = article;
	for (let depth = 0; depth < 3 + (id % 3); depth++) {
		const element = document.createElement(`x-${depth % 2 ? "b" : "a"}`);
		if ((id + depth) % 4 === 0) {
			element.setAttribute("wide", "");
		}
		const root = element.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [
			page.sheets[(id + depth) % page.sheets.length],
			page.sheets[(id * 3 + depth) % page.sheets.length],
		];
		root.innerHTML = (id + depth) % 5 === 0
			? "<style>.u { color: rgb(9, 9, 9) }</style><span class=t>t</span><span class=u>u</span><slot></slot>"
			: "<span class=t>t</span><span class=u>u</span><slot></slot>";
		parent.append(element);
		parent = element;
	}
	if (id % 3 === 1) {
		const style = document.createElement("style");
		style.textContent =
			`#r${id + 1} { font-weight: bold } .note::after { content: " ${id}" } ` +
			"article + article { margin-left: 1px }";
		article.append(style);
	}
	const note = document.createElement("p");
	note.className = "note";
	note.textContent = `row ${id}`;
	article.append(note);
	return article;
}

function read(page: Page, screen = true): string {
	const {window} = page.dom;
	const out: string[] = [];
	const walk = (parent: ParentNode, depth: string): void => {
		for (const element of parent.children) {
			const style = window.getComputedStyle(element);
			const before = window.getComputedStyle(element, "::before");
			const after = window.getComputedStyle(element, "::after");
			out.push(
				`${depth}${element.localName}#${element.id} ${style.color} ${style.fontWeight} ` +
					`${style.marginLeft} ${style.display} ${style.textDecorationLine} ` +
					`${before.content} ${after.content}`,
			);
			if (element.shadowRoot) {
				walk(element.shadowRoot, `${depth}  `);
			}
			walk(element, `${depth} `);
		}
	};
	walk(page.feed, "");
	const drawn = screen
		? page.terminal.getPlainText().split("\n")
			.map((line) => line.trimEnd()).filter(Boolean).join("|")
		: "";
	return `${drawn}\n${out.join("\n")}`;
}

async function asBuilt(ids: number[], screen: boolean): Promise<string> {
	const page = await mount();
	for (const id of ids) {
		page.feed.append(row(page, id));
	}
	await nextFrame(page.dom);
	const styles = read(page, screen);
	await page.dom.dispose();
	return styles;
}

test("rows added and dropped in batches style as a feed built with the rows left", async () => {
	const page = await mount();
	let ids: number[] = [];
	let next = 0;
	for (let count = 0; count < 6; count++) {
		page.feed.append(row(page, next));
		ids.push(next++);
	}
	await nextFrame(page.dom);
	for (let step = 0; step < 6; step++) {
		// Two rows leave the top, two join the bottom, and one row's
		// component adopts another sheet.
		for (let gone = 0; gone < 2; gone++) {
			page.feed.firstElementChild!.remove();
		}
		ids = ids.slice(2);
		for (let added = 0; added < 2; added++) {
			page.feed.append(row(page, next));
			ids.push(next++);
		}
		// Read before a frame too, which draws nothing yet.
		const drawn = step % 2 === 0;
		if (drawn) {
			await nextFrame(page.dom);
		}
		expect({step, styles: read(page, drawn)}).toEqual({
			step,
			styles: await asBuilt(ids, drawn),
		});
	}
	await page.dom.dispose();
});

test("a removed sheet's rules stop applying, through pseudo-elements, siblings and what inherits", async () => {
	const sheets = [
		"p { color: rgb(1, 1, 1) }",
		".a { list-style-position: inside } .a::before { content: \"* \" }",
		".b + .c { color: rgb(0, 0, 250) } .c::after { content: \"!\" }",
		"div { counter-reset: n } li { counter-increment: n } li::marker { content: counter(n) \". \" }",
		"section { color: rgb(0, 120, 0) }",
	];
	const body =
		"<ul class=a><li>one</li><li>two</li></ul><p class=b>b</p><p class=c>c</p>" +
		"<div><ol><li>x</li><li>y</li></ol></div><section><p>s</p><span>t</span></section>";
	for (let gone = 0; gone < sheets.length; gone++) {
		const terminal = new MockProcess({cols: 40, rows: 20});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.head.innerHTML = sheets.map((text) => `<style>${text}</style>`)
			.join("");
		dom.document.body.innerHTML = body;
		await dom.attach();
		await nextFrame(dom);
		dom.document.head.children[gone].remove();
		await nextFrame(dom);
		const describe = (page: TermDOM, screen: MockProcess): string =>
			screen.getPlainText().split("\n").map((line) => line.trimEnd())
				.filter(Boolean).join("|") +
			"\n" +
			[...page.document.body.querySelectorAll("*")].map((element) => {
				const style = page.window.getComputedStyle(element);
				const before = page.window.getComputedStyle(element, "::before");
				const after = page.window.getComputedStyle(element, "::after");
				return `${element.localName} ${style.color} ${style.listStylePosition} ${before.content} ${after.content}`;
			}).join("\n");
		const freshTerminal = new MockProcess({cols: 40, rows: 20});
		const fresh = new TermDOM({transport: freshTerminal.transport});
		fresh.document.head.innerHTML = sheets.filter((_, index) => index !== gone)
			.map((text) => `<style>${text}</style>`).join("");
		fresh.document.body.innerHTML = body;
		await fresh.attach();
		await nextFrame(fresh);
		expect({gone, page: describe(dom, terminal)}).toEqual({
			gone,
			page: describe(fresh, freshTerminal),
		});
		await dom.dispose();
		await fresh.dispose();
	}
});
