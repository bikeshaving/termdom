/**
 * A virtual list adds rows of components that adopt shared sheets, and
 * drops the rows scrolled away, some holding a <style> of their own. The
 * roots a batch brings are read together, those it takes are let go
 * together, and a sheet that leaves takes only its own rules. Each page
 * must style and draw as one built with the rows it has.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {_} from "../src/internal/slots.ts";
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

test("components that adopt the same sheets style as each would alone, through edits to one", async () => {
	const terminal = new MockProcess({cols: 50, rows: 30});
	const dom = new TermDOM({transport: terminal.transport});
	const window = dom.window as any;
	const sheet = (text: string): CSSStyleSheet => {
		const made = new window.CSSStyleSheet();
		made.replaceSync(text);
		return made;
	};
	const shared = sheet(
		":host([on]) .t { color: rgb(200, 0, 0) } .t:has(+ .u.k) { font-weight: bold } " +
			".u { margin-left: 1px } .t::before { content: \"- \" }",
	);
	const other = sheet(".t { color: rgb(0, 0, 200) }");
	const layered =
		sheet("@layer { .u { color: rgb(0, 90, 0) } } .u { font-style: italic }");
	const hosts: HTMLElement[] = [];
	for (let index = 0; index < 8; index++) {
		const host = dom.document.createElement("x-card");
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = index % 3 === 2 ? [shared, layered] : [shared];
		root.innerHTML = "<span class=t>t</span><span class=u>u</span>";
		dom.document.body.append(host);
		hosts.push(host as HTMLElement);
	}
	await dom.attach();
	await nextFrame(dom);
	const read = (): string => hosts.map((host) => {
		const parts = [...host.shadowRoot!.children].map((element) => {
			const style = window.getComputedStyle(element);
			const before = window.getComputedStyle(element, "::before");
			return `${style.color} ${style.fontWeight} ${style.marginLeft} ${style.fontStyle} ${before.content}`;
		});
		return `${host.hasAttribute("on")} ${parts.join(" / ")}`;
	}).join("\n");
	// What each host's tree comes to, worked out from its own sheets.
	const expected = (): string => hosts.map((host) => {
		const root = host.shadowRoot!;
		const sheets = root.adoptedStyleSheets;
		const u = root.querySelector(".u")!;
		const on = host.hasAttribute("on");
		const blue = sheets.includes(other);
		const italic = sheets.includes(layered);
		const t =
			`${on ? "rgb(200, 0, 0)" : blue ? "rgb(0, 0, 200)" : "rgb(255, 255, 255)"} ` +
			`${u.classList.contains("k") ? "700" : "400"} 0px normal "- "`;
		const uStyle =
			`${italic ? "rgb(0, 90, 0)" : "rgb(255, 255, 255)"} 400 1px ` +
			`${italic ? "italic" : "normal"} normal`;
		return `${on} ${t} / ${uStyle}`;
	}).join("\n");
	const steps: Array<() => void> = [
		() => hosts[1].setAttribute("on", ""),
		() => hosts[4].shadowRoot!.querySelector(".u")!.classList.add("k"),
		() => {
			hosts[3].shadowRoot!.adoptedStyleSheets = [shared, other];
		},
		() => hosts[5].setAttribute("on", ""),
		() => hosts[3].setAttribute("on", ""),
	];
	expect(read()).toEqual(expected());
	for (const [index, step] of steps.entries()) {
		step();
		await nextFrame(dom);
		expect({index, styles: read()}).toEqual({index, styles: expected()});
	}
	await dom.dispose();
});

test("components that arrive one read at a time, among rules inserted into the page's sheet, style as a page built at once", async () => {
	const SHEETS = [
		":host { color: rgb(10, 0, 0) } :host(.big) { font-weight: bold } .t { margin-left: 1px } " +
			"* { padding-left: 0 }",
		":host(x-card) { color: rgb(20, 0, 0) } .t { color: rgb(0, 30, 0) }",
	];
	// `x-card.big` outweighs `:host`, so goes after it in the cascade
	// although the tree's rules were read later.
	const PAGE =
		"x-card { color: rgb(0, 0, 40) } .big { color: rgb(0, 0, 50) } " +
		"x-card.big { color: rgb(0, 0, 45) } p { color: rgb(1, 1, 1) }";
	const INSERTS = [
		"x-card.big { color: rgb(0, 0, 60) }",
		// Inserted first in the sheet, so `x-card` after it wins the tie.
		"x-card { color: rgb(0, 0, 80) }",
		"body x-card { margin-left: 2px }",
		":is(x-card) { color: rgb(0, 0, 70) }",
	];
	const build = async (
		live: boolean,
		inserted: number,
	): Promise<{dom: TermDOM; read: () => string}> => {
		const terminal = new MockProcess({cols: 50, rows: 30});
		const dom = new TermDOM({transport: terminal.transport});
		const window = dom.window as any;
		dom.document.head.innerHTML = `<style>${PAGE}</style>`;
		const sheets = SHEETS.map((text) => {
			const made = new window.CSSStyleSheet();
			made.replaceSync(text);
			return made;
		});
		const page = dom.document.styleSheets[0];
		const hosts: HTMLElement[] = [];
		const add = (index: number): void => {
			const host = dom.document.createElement("x-card");
			if (index % 2 === 0) {
				host.className = "big";
			}
			dom.document.body.append(host);
			const root = host.attachShadow({mode: "open"});
			root.adoptedStyleSheets = [sheets[index % 2]];
			root.innerHTML = "<span class=t>t</span><slot></slot>";
			host.append(dom.document.createElement("p"));
			hosts.push(host as HTMLElement);
		};
		if (live) {
			await dom.attach();
			await nextFrame(dom);
		}
		for (let index = 0; index < 6; index++) {
			add(index);
			if (live) {
				void window.getComputedStyle(hosts[index]).color;
				if (index < inserted) {
					page.insertRule(INSERTS[index], index % 2 ? 0 : page.cssRules.length);
				}
			}
		}
		if (!live) {
			for (let index = 0; index < inserted; index++) {
				page.insertRule(INSERTS[index], index % 2 ? 0 : page.cssRules.length);
			}
			await dom.attach();
		}
		await nextFrame(dom);
		const read = (): string => hosts.map((host) => {
			const own = window.getComputedStyle(host);
			const t = window.getComputedStyle(host.shadowRoot!.firstElementChild!);
			const p = window.getComputedStyle(host.firstElementChild!);
			return `${own.color} ${own.fontWeight} ${own.marginLeft} | ${t.color} ${t.marginLeft} | ${p.color}`;
		}).join("\n");
		return {dom, read};
	};
	for (const inserted of [0, 2, 4]) {
		const live = await build(true, inserted);
		const whole = await build(false, inserted);
		expect({inserted, styles: live.read()}).toEqual({
			inserted,
			styles: whole.read(),
		});
		await live.dom.dispose();
		await whole.dom.dispose();
	}
});

test("a component that is gone leaves nothing for its :host(:has()) rules", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 10}).transport,
	});
	const {document} = dom;
	await dom.attach();
	await nextFrame(dom);
	for (let i = 0; i < 50; i++) {
		const host = document.createElement("div");
		host.attachShadow({mode: "open"}).innerHTML =
			"<style>:host(:has(.x)) b { color: red }</style><b>b</b><slot></slot>";
		document.body.append(host);
		await nextFrame(dom);
		host.remove();
		await nextFrame(dom);
	}
	const {summary} = _(dom).cascade;
	// The document's own rules are all that is left.
	expect(summary.hasAcrossTrees.length).toBe(0);
	expect(summary.scopeRules.size).toBe(1);
	dom.dispose();
});

test("rules inserted into the page's sheet leave what components' shared sheets came to, and an edit to one is read", async () => {
	const terminal = new MockProcess({cols: 30, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const window = dom.window as any;
	const {document} = dom;
	document.head.innerHTML = "<style>p { color: rgb(1, 1, 1) }</style>";
	const shared = new window.CSSStyleSheet();
	shared.replaceSync(".t { color: rgb(200, 0, 0) }");
	await dom.attach();
	await nextFrame(dom);
	const add = (): Element => {
		const host = document.createElement("x-card");
		document.body.append(host);
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [shared];
		root.innerHTML = "<span class=t>t</span>";
		return root.firstElementChild!;
	};
	const {summary} = _(dom).cascade;
	expect(window.getComputedStyle(add()).color).toBe("rgb(200, 0, 0)");
	const read = [...summary.rootRules.values()];
	for (let index = 0; index < 5; index++) {
		document.styleSheets[0].insertRule(`.n${index} { color: red }`);
		expect(window.getComputedStyle(add()).color).toBe("rgb(200, 0, 0)");
	}
	expect([...summary.rootRules.values()]).toEqual(read);
	expect(summary.rootRules.values().next().value).toBe(read[0]);
	shared.insertRule(".t { color: rgb(0, 0, 200) }", 1);
	expect(window.getComputedStyle(add()).color).toBe("rgb(0, 0, 200)");
	await dom.dispose();
});

test("a shared sheet given an unnamed layer is read for each root that holds it", async () => {
	const terminal = new MockProcess({cols: 30, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const window = dom.window as any;
	const {document} = dom;
	const shared = new window.CSSStyleSheet();
	shared.replaceSync(".t { color: rgb(200, 0, 0) }");
	await dom.attach();
	await nextFrame(dom);
	const add = (): Element => {
		const host = document.createElement("x-card");
		document.body.append(host);
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [shared];
		root.innerHTML = "<span class=t>t</span>";
		return root.firstElementChild!;
	};
	expect(window.getComputedStyle(add()).color).toBe("rgb(200, 0, 0)");
	shared.insertRule("@layer { .t { font-weight: bold } }", 0);
	for (let index = 0; index < 2; index++) {
		expect(window.getComputedStyle(add()).fontWeight).toBe("700");
	}
	// Its rules are each root's own, so none were kept to share.
	const {summary} = _(dom).cascade;
	const {serial, version} = _(shared);
	expect([...summary.rootRules.keys()]).not.toContain(`${serial}.${version}@`);
	await dom.dispose();
});

test("a sheet is read once for components that hold it beside others", async () => {
	const terminal = new MockProcess({cols: 30, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const window = dom.window as any;
	const {document} = dom;
	const make = (text: string): CSSStyleSheet => {
		const sheet = new window.CSSStyleSheet();
		sheet.replaceSync(text);
		return sheet;
	};
	const shared = make(
		`
		.on ~ .t { color: rgb(200, 0, 0) }
		.deep .k { width: 1px }
		:host(:first-child) .t { font-weight: bold }
		.t:has(b) { margin-left: 1px }
	`,
	);
	const roots = [1, 2, 3].map((width) => {
		const host = document.createElement("x-card");
		document.body.append(host);
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [
			shared,
			make(`i:hover ~ .t { width: 1px } .t { padding-left: ${width}px }`),
		];
		root.innerHTML = "<i></i><p class=t>t</p>";
		return root;
	});
	await dom.attach();
	await nextFrame(dom);
	const {summary} = _(dom).cascade;
	expect(summary.sheetRules.size).toBe(4);
	expect(summary.classSubjects.get("deep")!.length).toBe(1);
	// Each root's changes restyle it through what both of its sheets read.
	for (const [index, root] of roots.entries()) {
		const style = window.getComputedStyle(root.querySelector("p")!);
		expect(style.paddingLeft).toBe(`${index + 1}px`);
		expect(style.fontWeight).toBe(index === 0 ? "700" : "400");
		root.querySelector("i")!.className = "on";
		expect(style.color).toBe("rgb(200, 0, 0)");
		root.querySelector("p")!.append(document.createElement("b"));
		expect(style.marginLeft).toBe("1px");
	}
	roots[1].host.remove();
	document.body.prepend(roots[1].host);
	expect(window.getComputedStyle(roots[1].querySelector("p")!).fontWeight)
		.toBe("700");
	expect(window.getComputedStyle(roots[0].querySelector("p")!).fontWeight)
		.toBe("400");
	await dom.dispose();
});

test("a <style> in a shadow root read under one text is read again under another", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const window = dom.window as any;
	const host = dom.document.createElement("x-card");
	dom.document.body.append(host);
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>p { color: red }</style><p>t</p>";
	const style = window.getComputedStyle(root.querySelector("p")!);
	const colors = ["rgb(0, 0, 200)", "rgb(0, 200, 0)", "rgb(0, 0, 200)"];
	for (const color of colors) {
		root.querySelector("style")!.textContent = `p { color: ${color} }`;
		expect(style.color).toBe(color);
	}
	root.querySelector("style")!.textContent = "";
	expect(style.color).toBe("rgb(255, 255, 255)");
	await dom.dispose();
});

test("rules only one root held are let go once many have left", async () => {
	const page = await mount();
	const {document, window} = page.dom;
	const {rootRules, sheetRules} = _(document as any).extra.cascade.summary;
	const adopt = (root: ShadowRoot, id: number): void => {
		const sheet = new (window as any).CSSStyleSheet();
		sheet.replaceSync(`.t { margin-left: ${id}px }`);
		root.adoptedStyleSheets = [sheet];
	};
	let root: ShadowRoot | null = null;
	let most = 0;
	for (let id = 1; id <= 100; id++) {
		const host = document.createElement("div");
		root = host.attachShadow({mode: "open"});
		root.innerHTML = "<span class=t>t</span>";
		adopt(root, id);
		page.feed.replaceChildren(host);
		await nextFrame(page.dom);
		most = Math.max(most, rootRules.size, sheetRules.size);
	}
	for (let id = 101; id <= 200; id++) {
		adopt(root!, id);
		await nextFrame(page.dom);
		most = Math.max(most, rootRules.size, sheetRules.size);
		expect(window.getComputedStyle(root!.querySelector(".t")!).marginLeft).toBe(
			`${id}px`,
		);
	}
	// 64 unused, and the one in use.
	expect(most).toBeLessThanOrEqual(66);
	expect(_(document as any).extra.cascade.summary.rootRules).toBe(rootRules);
	page.dom.dispose();
});
