import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {pseudoElement} from "../src/internal/dom.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

// The screen a document drawn from scratch with the mutated one's markup
// shows, which a restyle after mutations has to match.
async function freshScreen(document: Document): Promise<string> {
	const terminal = new MockProcess({cols: 60, rows: 12});
	const termdom = new TermDOM({transport: terminal.transport});
	termdom.document.head.innerHTML = document.head.innerHTML;
	termdom.document.body.innerHTML = document.body.innerHTML;
	await nextFrame(termdom);
	const screen = terminal.getScreenContents();
	termdom.dispose();
	return screen;
}

async function mount(
	css: string,
	html: string,
): Promise<{termdom: TermDOM; terminal: MockProcess; document: Document}> {
	const terminal = new MockProcess({cols: 60, rows: 12});
	const termdom = new TermDOM({transport: terminal.transport});
	const document = termdom.document as unknown as Document;
	document.head.innerHTML = `<style>${css}</style>`;
	document.body.innerHTML = html;
	await nextFrame(termdom);
	return {termdom, terminal, document};
}

function beforeText(element: Element): string | null {
	return (pseudoElement(element as never, "::before") as Element | null)
		?.textContent ?? null;
}

test("a class an ancestor gains or loses gives or takes a descendant's ::before", async () => {
	const {termdom, terminal, document} = await mount(
		".open { --v: 1; } .open .item::before { content: '>'; }",
		"<div class=app id=app><p><span class=item id=item>a</span></p></div>",
	);
	const app = document.getElementById("app")!;
	const item = document.getElementById("item")!;
	expect(beforeText(item)).toBe(null);
	app.classList.add("open");
	await nextFrame(termdom);
	expect(beforeText(item)).toBe(">");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	app.classList.remove("open");
	await nextFrame(termdom);
	expect(beforeText(item)).toBe(null);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a class tested inside :not(), :is() or an attribute selector above the subject reaches a descendant's ::before", async () => {
	const {termdom, terminal, document} = await mount(
		".shut, .lit, .on { --v: 1; }" +
			" :not(.shut) > .a::before { content: '1'; }" +
			" .b:is(.lit *)::before { content: '2'; }" +
			" [class~=on] .c::after { content: '3'; }",
		"<div class=app id=app><p class=open><span class=a id=a>a</span>" +
			"<span class=b id=b>b</span><span class=c id=c>c</span></p></div>",
	);
	const app = document.getElementById("app")!;
	const p = app.firstElementChild!;
	app.classList.add("lit", "on");
	p.className = "shut";
	await nextFrame(termdom);
	expect(beforeText(document.getElementById("a")!)).toBe(null);
	expect(beforeText(document.getElementById("b")!)).toBe("2");
	expect(
		(pseudoElement(document.getElementById("c") as never, "::after") as
			Element | null)?.textContent,
	).toBe("3");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("an id an ancestor takes gives a descendant its ::before", async () => {
	const {termdom, terminal, document} = await mount(
		"#main { --v: 1; } #main .item::before { content: '#'; }",
		"<div class=app id=app><span class=item id=item>a</span></div>",
	);
	document.getElementById("app")!.id = "main";
	await nextFrame(termdom);
	expect(beforeText(document.getElementById("item")!)).toBe("#");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a class change that no content rule tests leaves the descendants' ::before nodes in place", async () => {
	const {termdom, terminal, document} = await mount(
		".app.collapsed { color: red; --v: 1; } .item::before { content: '*'; }" +
			" .item::after { content: var(--tail); }",
		"<div class=app id=app>" +
			Array.from(
				{length: 20},
				(_, i) => `<p><span class=item>${i}</span><button>b</button></p>`,
			).join("") +
			"</div>",
	);
	const app = document.getElementById("app")!;
	const items = [...document.querySelectorAll(".item")];
	const nodes = items.map((item) => pseudoElement(item as never, "::before"));
	expect(nodes.every((node) => node !== null)).toBe(true);
	app.classList.add("collapsed");
	await nextFrame(termdom);
	expect(items.map((item) => pseudoElement(item as never, "::before")))
		.toEqual(nodes);
	expect(items.map(beforeText).every((text) => text === "*")).toBe(true);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	app.classList.remove("collapsed");
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a class change on an ancestor and on a descendant in one batch reconsiders the descendant's ::before", async () => {
	const css =
		".app.collapsed { color: red; --v: 1; } .x::before { content: '+'; }" +
		" .y .z::before { content: '~'; }";
	const html =
		"<div class=app id=app><div id=mid>" +
		"<span id=item>a</span><span class=z id=z>z</span></div></div>";
	for (const order of ["ancestor first", "descendant first"]) {
		const {termdom, terminal, document} = await mount(css, html);
		const app = document.getElementById("app")!;
		const mid = document.getElementById("mid")!;
		const item = document.getElementById("item")!;
		if (order === "ancestor first") {
			app.classList.add("collapsed");
			item.classList.add("x");
			mid.classList.add("y");
		} else {
			mid.classList.add("y");
			item.classList.add("x");
			app.classList.add("collapsed");
		}
		await nextFrame(termdom);
		expect(beforeText(item)).toBe("+");
		expect(beforeText(document.getElementById("z")!)).toBe("~");
		expect(terminal.getScreenContents()).toBe(await freshScreen(document));
		termdom.dispose();
	}
});

test("a class that sets a custom property a descendant's ::before content reads restyles it", async () => {
	const {termdom, terminal, document} = await mount(
		".item::before { content: var(--mark); }" +
			" .theme { --mark: 'T'; } .theme.alt { --mark: 'A'; }",
		"<div class=theme id=app><p><span class=item id=item>a</span></p></div>",
	);
	const app = document.getElementById("app")!;
	const item = document.getElementById("item")!;
	expect(beforeText(item)).not.toBe(null);
	app.classList.add("alt");
	await nextFrame(termdom);
	expect(beforeText(item)).not.toBe(null);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	app.classList.remove("theme", "alt");
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a class an ancestor gains that renumbers a counter redraws the ::before reading it", async () => {
	const {termdom, terminal, document} = await mount(
		"ol.c { counter-reset: n; list-style: none; }" +
			" ol.c > li { counter-increment: n; }" +
			" .double { --v: 1; } .double ol.c > li { counter-increment: n 2; }" +
			" ol.c > li::before { content: counter(n) '. '; }",
		"<div class=app id=app><ol class=c>" +
			"<li id=first>a</li><li>b</li><li id=last>c</li></ol></div>",
	);
	const app = document.getElementById("app")!;
	expect(beforeText(document.getElementById("last")!)).toBe("3. ");
	app.classList.add("double");
	await nextFrame(termdom);
	expect(beforeText(document.getElementById("first")!)).toBe("2. ");
	expect(beforeText(document.getElementById("last")!)).toBe("6. ");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	app.classList.remove("double");
	await nextFrame(termdom);
	expect(beforeText(document.getElementById("last")!)).toBe("3. ");
	termdom.dispose();
});

test("a class an ancestor gains that hides a counted item renumbers the items after it", async () => {
	const {termdom, terminal, document} = await mount(
		"ol.c { counter-reset: n; list-style: none; }" +
			" ol.c > li { counter-increment: n; }" +
			" .skip { --v: 1; } .skip li.gone { display: none; }" +
			" ol.c > li::before { content: counter(n) '. '; }",
		"<div class=app id=app><ol class=c>" +
			"<li>a</li><li class=gone>b</li><li id=last>c</li></ol></div>",
	);
	document.getElementById("app")!.classList.add("skip");
	await nextFrame(termdom);
	expect(beforeText(document.getElementById("last")!)).toBe("2. ");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a class an ancestor gains that puts markers inside gives its list items ::marker nodes", async () => {
	const {termdom, terminal, document} = await mount(
		".in { list-style-position: inside; }",
		"<div class=app id=app><ul><li id=item>a</li><li>b</li></ul></div>",
	);
	const item = document.getElementById("item")!;
	expect(pseudoElement(item as never, "::marker")).toBe(null);
	document.getElementById("app")!.classList.add("in");
	await nextFrame(termdom);
	expect(pseudoElement(item as never, "::marker")).not.toBe(null);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a host's class tested by :host() in its shadow tree reaches the ::before of an element inside", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const termdom = new TermDOM({transport: terminal.transport});
	const document = termdom.document as unknown as Document;
	document.head.innerHTML = "<style>.on { --v: 1; }</style>";
	document.body.innerHTML = "<div class=host id=host></div>";
	const host = document.getElementById("host")!;
	const root = host.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>:host(.on) .inner::before { content: '!'; }</style>" +
		"<div><span class=inner>x</span></div>";
	await nextFrame(termdom);
	const inner = root.querySelector(".inner")!;
	expect(beforeText(inner)).toBe(null);
	host.classList.add("on");
	await nextFrame(termdom);
	expect(beforeText(inner)).toBe("!");
	expect(terminal.getScreenContents()).toContain("!x");
	host.classList.remove("on");
	await nextFrame(termdom);
	expect(beforeText(inner)).toBe(null);
	termdom.dispose();
});

test("a ::before lays out and paints its text under the styles a class change gives it", async () => {
	const {termdom, terminal, document} = await mount(
		".item::before { content: 'ab'; } .up { text-transform: uppercase; }" +
			" .pad .item::before { padding-left: 3ch; }",
		"<div id=app><p><span class=item>x</span> <span class=item>y</span></p></div>",
	);
	const app = document.getElementById("app")!;
	expect(terminal.getScreenContents()).toContain("abx aby");
	app.classList.add("up");
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toContain("ABX ABY");
	app.classList.add("pad");
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toContain("   ABX    ABY");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	app.classList.remove("up", "pad");
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toContain("abx aby");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("an element that stops being a list item loses its inside marker", async () => {
	const {termdom, terminal, document} = await mount(
		".plain { display: block }",
		"<div id=out></div><details><summary id=sum>more</summary></details>" +
			"<ul><li id=item style='list-style-position: inside'>item</li></ul>",
	);
	expect(terminal.getScreenContents()).toContain("▸ more");
	expect(terminal.getScreenContents()).toContain("• item");
	document.getElementById("out")!.append(document.getElementById("sum")!);
	document.getElementById("item")!.className = "plain";
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).not.toContain("▸");
	expect(terminal.getScreenContents()).not.toContain("•");
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});

test("a removed sheet takes the ::after its :has() rule gave, though the content counts", async () => {
	const {termdom, terminal, document} = await mount(
		":first-child + :has(.a)::after { content: counter(c) '.' }",
		"<span class=a></span>",
	);
	expect(terminal.getScreenContents()).toContain("0.");
	document.querySelector("style")!.remove();
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).not.toContain("0.");
	termdom.dispose();
});

// A sheet edit that gives or takes a ::before from each of n inline
// siblings derived their container again for each of them: 4000 buttons
// whose appearance flipped took 78 s. The time grows with n now.
test("one sheet edit over n inline buttons or spans gaining or losing a ::before grows with n, not n squared", async () => {
	const time = async (
		count: number,
		markup: string,
		before: string,
		after: string,
	) => {
		const terminal = new MockProcess({cols: 80, rows: 10});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.innerHTML = `<style id="s">${before}</style><p>${markup.repeat(count)}</p>`;
		await nextFrame(dom);
		const start = performance.now();
		dom.document.getElementById("s")!.textContent = after;
		await nextFrame(dom);
		const elapsed = performance.now() - start;
		dom.dispose();
		return elapsed;
	};
	for (const [markup, before, after] of [
		[
			"<button>x</button>",
			"button{color:red}",
			"button{background:none;border:0}",
		],
		["<span>x</span>", "span{color:red}", "span::before{content:'a'}"],
	] as const) {
		// The best of a few runs, since a busy machine slows any one of them.
		let small = Infinity;
		let large = Infinity;
		for (let run = 0; run < 3; run++) {
			small = Math.min(small, await time(250, markup, before, after));
			large = Math.min(large, await time(1000, markup, before, after));
		}
		// Quadratic would be 16 times; allow linear with noise.
		expect(large / Math.max(small, 5)).toBeLessThan(8);
	}
});

test("an element moved into a frame before layout gets no ::before of the outer page", async () => {
	const {termdom, document} = await mount(
		".x::before { content: 'outer'; }",
		"<p id=moved>a</p><p id=kept>b</p><iframe srcdoc='<p>in</p>'></iframe>",
	);
	const moved = document.getElementById("moved")!;
	moved.className = "x";
	expect(termdom.window.getComputedStyle(moved as never).display).toBe("block");
	document.querySelector("iframe")!.contentDocument!.body.append(moved);
	moved.getBoundingClientRect();
	document.getElementById("kept")!.getBoundingClientRect();
	expect(beforeText(moved)).toBe(null);
	termdom.dispose();
});

for (const [name, css, before, after, around] of [
	[
		"turns from a table to inline",
		".a::after { content: '>>'; display: table } .b::after { content: 't' }",
		"a",
		"a b",
		["", ""],
	],
	[
		"gets text in a block that had none",
		".a::after { content: ''; display: block } .b::after { content: 'x' }",
		"a",
		"a b",
		["<div>q", "r</div>"],
	],
] as const) {
	test(`generated content that ${name} is laid out again`, async () => {
		const open = (className: string): TermDOM => {
			const dom = new TermDOM({
				transport: new MockProcess({cols: 20, rows: 8}).transport,
			});
			dom.document.head.innerHTML = `<style>${css}</style>`;
			dom.document.body.innerHTML = `${around[0]}<b class="${className}"></b>${around[1]}`;
			return dom;
		};
		const boxes = (dom: TermDOM): string[] =>
			[...dom.document.querySelectorAll("html, b")].map((element) => {
				const {x, y, width, height} = element.getBoundingClientRect();
				return [x, y, width, height].join();
			});
		const dom = open(before);
		await nextFrame(dom);
		dom.document.querySelector("b")!.className = after;
		await nextFrame(dom);
		const fresh = open(after);
		await nextFrame(fresh);
		expect(boxes(dom)).toEqual(boxes(fresh));
		dom.dispose();
		fresh.dispose();
	});
}

test("hiding an element repaints its generated content on other rows", async () => {
	const terminal = new MockProcess({cols: 20, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML =
		"<style>.a::before { content: '>>'; position: absolute; top: 0; right: 0 }" +
		".hide { visibility: hidden }</style>";
	document.body.innerHTML = "<p>x</p><p>y</p><p>z</p><p class=a>w</p>";
	await nextFrame(dom);
	const top = (): string =>
		(terminal as any).terminal.buffer.active.getLine(0).translateToString(true);
	expect(top()).toContain(">>");
	document.querySelector(".a")!.classList.add("hide");
	await nextFrame(dom);
	await nextFrame(dom);
	expect(top()).not.toContain(">>");
	dom.dispose();
});

test("generated content of a box-less element follows the display above it", async () => {
	const {termdom, terminal, document} = await mount(
		"p { display: contents } p::before { content: '[' }",
		"<main><p>x</p></main>",
	);
	const main = document.querySelector("main")!;
	const display = (): string =>
		termdom.window.getComputedStyle(
			document.querySelector("p")! as never,
			"::before",
		).display;
	expect(display()).toBe("inline");
	main.style.cssText = "display: flex; flex-direction: column";
	expect(display()).toBe("block");
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	main.style.cssText = "";
	expect(display()).toBe("inline");
	await nextFrame(termdom);
	expect(terminal.getScreenContents()).toBe(await freshScreen(document));
	termdom.dispose();
});
