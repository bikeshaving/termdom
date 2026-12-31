/**
 * Sheets that join or leave a document after its first parse: a <style>
 * appended to the document or to a shadow root, read before and after the
 * mutation observer delivers, gives the styles a parse from scratch gives.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

function created(html: string): TermDOM {
	return new TermDOM({transport: new MockProcess().transport, html});
}

function color(dom: TermDOM, selector: string): string {
	return dom.window.getComputedStyle(dom.document.querySelector(selector)!)
		.color;
}

test("a sheet appended to the document applies before the observer delivers", () => {
	const dom = created("<style>p { color: red }</style><p class=a>x</p>");
	expect(color(dom, "p")).toBe("rgb(255, 0, 0)");
	const style = dom.document.createElement("style");
	style.textContent = ".a { color: blue }";
	dom.document.head.append(style);
	expect(color(dom, "p")).toBe("rgb(0, 0, 255)");
	style.remove();
	expect(color(dom, "p")).toBe("rgb(255, 0, 0)");
	dom.dispose();
});

test("sheets added to the head before a body's sheet rank as a parse from scratch ranks them", async () => {
	const body = "<main><style>.a { color: green }</style><p class=\"a b\">x</p></main>";
	const sheets = [
		".a { color: blue } .b { color: red }",
		"p.b { color: purple }",
	];
	const late = created(`<style>p { color: gray }</style>${body}`);
	await nextFrame(late);
	expect(color(late, "p")).toBe("rgb(0, 128, 0)");
	const first = late.document.createElement("style");
	first.textContent = sheets[0];
	late.document.head.append(first);
	expect(color(late, "p")).toBe("rgb(0, 128, 0)");
	await nextFrame(late);
	const second = late.document.createElement("style");
	second.textContent = sheets[1];
	late.document.head.prepend(second);
	const early = created(
		`<style>${sheets[1]}</style><style>p { color: gray }</style>` +
			`<style>${sheets[0]}</style>${body}`,
	);
	expect(color(late, "p")).toBe(color(early, "p"));
	expect(color(late, "p")).toBe("rgb(128, 0, 128)");
	await nextFrame(late);
	late.document.querySelector("main style")!.remove();
	await nextFrame(late);
	expect(color(late, "p")).toBe("rgb(128, 0, 128)");
	late.dispose();
	early.dispose();
});

test("a sheet appended after a shadow tree's ranks as a parse from scratch ranks it", async () => {
	const shadowCSS = ":host { color: blue }";
	const documentCSS = ".host { color: red }";
	const build = (dom: TermDOM): void => {
		const host = dom.document.createElement("div");
		host.className = "host";
		host.attachShadow({mode: "open"}).innerHTML =
			`<style>${shadowCSS}</style>x`;
		dom.document.body.append(host);
	};
	const late = created("");
	build(late);
	await nextFrame(late);
	const style = late.document.createElement("style");
	style.textContent = documentCSS;
	late.document.head.append(style);
	await nextFrame(late);
	const early = created(`<style>${documentCSS}</style>`);
	build(early);
	await nextFrame(early);
	expect(color(late, ".host")).toBe(color(early, ".host"));
	late.dispose();
	early.dispose();
});

test("a shadow tree built before its host connects takes its sheet", async () => {
	const dom = created("<style>.big { color: red }</style><main></main>");
	await nextFrame(dom);
	const host = dom.document.createElement("div");
	host.attachShadow({mode: "open"}).innerHTML =
		"<style>span { color: green }</style><span>x</span>";
	expect(color(dom, "main")).toBe("rgb(255, 255, 255)");
	dom.document.querySelector("main")!.append(host);
	await nextFrame(dom);
	const span = host.shadowRoot!.querySelector("span")!;
	expect(dom.window.getComputedStyle(span).color).toBe("rgb(0, 128, 0)");
	dom.dispose();
});

test("an appended sheet that puts markers inside gives the items marker nodes", async () => {
	const terminal = new MockProcess({cols: 30, rows: 6});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: "<ul><li>one</li></ul>",
	});
	dom.attach();
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("  • one");
	const style = dom.document.createElement("style");
	style.textContent = "ul { list-style-position: inside }";
	dom.document.head.append(style);
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("    • one");
	dom.dispose();
});

test("an ancestor's style attribute puts the markers inside", async () => {
	const terminal = new MockProcess({cols: 30, rows: 6});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: "<div style=\"list-style-position: inside\"><ul><li>one</li></ul></div>",
	});
	dom.attach();
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("    • one");
	dom.dispose();
});

test("a sheet a shadow tree adopts before its host connects styles the tree", async () => {
	const dom = created("<main></main>");
	await nextFrame(dom);
	const w = dom.window as any;
	const sheet = new w.CSSStyleSheet();
	sheet.replaceSync(":host { display: block } .t { padding-left: 1px }");
	const host = dom.document.createElement("div");
	const shadow = host.attachShadow({mode: "open"});
	shadow.adoptedStyleSheets = [sheet];
	shadow.innerHTML = "<div class=t>in</div>";
	dom.document.querySelector("main")!.append(host);
	await nextFrame(dom);
	const inner = shadow.querySelector(".t")!;
	expect(dom.window.getComputedStyle(inner).paddingLeft).toBe("1px");
	dom.dispose();
});

test("the screen after sheets come and go is what a fresh render shows", async () => {
	const terminal = new MockProcess({cols: 40, rows: 20});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: "<style>.a { color: red } li { margin-left: 1px }</style><main><ul class=l><li class=a>one</li><li>two</li></ul></main>",
	});
	dom.attach();
	await nextFrame(dom);
	const {document} = dom;
	const main = document.querySelector("main")!;
	for (let i = 0; i < 8; i++) {
		const host = document.createElement("div");
		host.attachShadow({mode: "open"}).innerHTML =
			`<style>.t { margin-left: ${i}px } .t::before { content: "${i}" }</style><div class=t>in</div>`;
		main.append(host);
		if (i % 4 === 1) {
			const style = document.createElement("style");
			style.textContent = ".l { list-style-position: inside }";
			document.head.append(style);
		}
		if (i === 5) {
			document.querySelector("style")!.remove();
		}
		expect(dom.window.getComputedStyle(host).display).toBe("block");
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
	await nextFrame(dom);
	const lines = (text: string): string[] =>
		text
			.split("\n")
			.map((line) => line.trimEnd())
			.filter((line) => line !== "");
	expect(lines(terminal.getPlainText())).toEqual(
		lines(dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "")),
	);
	dom.dispose();
});

test("the screen after a sheet puts a list's markers inside is what a fresh render shows", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: "<main><ul class=l><li>one</li><li>two</li></ul><p>p</p></main>",
	});
	dom.attach();
	await nextFrame(dom);
	const style = dom.document.createElement("style");
	style.textContent = ".l { list-style-position: inside }";
	dom.document.head.append(style);
	// Read before the observer delivers, which catches the sheet up first.
	expect(color(dom, "p")).toBe("rgb(255, 255, 255)");
	await nextFrame(dom);
	const lines = (text: string): string[] =>
		text
			.split("\n")
			.map((line) => line.trimEnd())
			.filter((line) => line !== "");
	expect(lines(terminal.getPlainText())).toEqual(
		lines(dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "")),
	);
	dom.dispose();
});

// Components that adopt one sheet each file its rules under their own
// tree, after the document's are indexed.
test("trees that adopt a sheet one after another each take its rules, and no other tree's", () => {
	const dom = created(
		"<style>.a { color: red } div.a.a { color: gray }</style>" +
			"<p class=\"a\" id=\"out\">x</p><main></main>",
	);
	const {document, window} = dom;
	expect(color(dom, "#out")).toBe("rgb(255, 0, 0)");
	const sheet = new window.CSSStyleSheet();
	sheet.replaceSync(
		".a { color: blue } :host(.on) { color: green } " +
			"::slotted(.lit) { color: orange } .mark::before { content: \"[\" }",
	);
	const style = (node: Element, pseudo?: string): CSSStyleDeclaration =>
		window.getComputedStyle(node, pseudo);
	const hosts: HTMLElement[] = [];
	for (let index = 0; index < 4; index++) {
		const host = document.createElement("section");
		host.className = index % 2 ? "on" : "";
		host.innerHTML = "<b class=\"lit\">s</b>";
		document.querySelector("main")!.append(host);
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [sheet];
		root.innerHTML =
			"<i class=\"a\">i</i><div class=\"a\">d</div><u class=\"mark\">m</u><slot></slot>";
		// Read as each joins, so each joins rules already indexed.
		expect(style(root.querySelector("i")!).color).toBe("rgb(0, 0, 255)");
		hosts.push(host);
	}
	for (const [index, host] of hosts.entries()) {
		const root = host.shadowRoot!;
		expect(style(root.querySelector("i")!).color).toBe("rgb(0, 0, 255)");
		// The document's rules stay out of the tree, whatever they weigh.
		expect(style(root.querySelector("div")!).color).toBe("rgb(0, 0, 255)");
		expect(style(root.querySelector("u")!, "::before").content).toBe("\"[\"");
		expect(style(host).color).toBe(
			index % 2 ? "rgb(0, 128, 0)" : "rgb(255, 255, 255)",
		);
		expect(style(host.querySelector("b")!).color).toBe("rgb(255, 165, 0)");
	}
	// The tree's rules stay in it.
	expect(color(dom, "#out")).toBe("rgb(255, 0, 0)");

	// A tree that lets its sheet go, and one that takes another.
	const other = new window.CSSStyleSheet();
	other.replaceSync(".a { color: teal }");
	hosts[0].shadowRoot!.adoptedStyleSheets = [];
	hosts[1].shadowRoot!.adoptedStyleSheets = [other];
	expect(style(hosts[0].shadowRoot!.querySelector("i")!).color)
		.toBe("rgb(255, 255, 255)");
	expect(style(hosts[1].shadowRoot!.querySelector("i")!).color)
		.toBe("rgb(0, 128, 128)");
	expect(style(hosts[2].shadowRoot!.querySelector("i")!).color)
		.toBe("rgb(0, 0, 255)");
	dom.dispose();
});

test("a document sheet added after trees adopted theirs ranks among their rules", () => {
	const dom =
		created("<style>p { color: red }</style><p class=\"a\">x</p><main></main>");
	const {document, window} = dom;
	const sheet = new window.CSSStyleSheet();
	sheet.replaceSync("p { color: blue } p.a.a { color: green }");
	const host = document.createElement("section");
	document.querySelector("main")!.append(host);
	const root = host.attachShadow({mode: "open"});
	root.adoptedStyleSheets = [sheet];
	root.innerHTML = "<p class=\"a\">in</p>";
	expect(window.getComputedStyle(root.querySelector("p")!).color)
		.toBe("rgb(0, 128, 0)");
	const style = document.createElement("style");
	style.textContent = "p.a { color: purple }";
	document.head.append(style);
	expect(color(dom, "p")).toBe("rgb(128, 0, 128)");
	expect(window.getComputedStyle(root.querySelector("p")!).color)
		.toBe("rgb(0, 128, 0)");
	dom.dispose();
});

test("a :has() in a sheet trees share answers for each tree's own elements", async () => {
	const dom = created(
		"<style>main:has(.flag) { color: red }</style><main><p id=\"out\">x</p></main>",
	);
	const {document, window} = dom;
	const sheet = new window.CSSStyleSheet();
	sheet.replaceSync(
		"div:has(.on) { color: blue } :host(:has(.lit)) { color: green }",
	);
	const hosts: HTMLElement[] = [];
	for (let index = 0; index < 3; index++) {
		const host = document.createElement("section");
		document.querySelector("main")!.append(host);
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [sheet];
		root.innerHTML = "<div><i>i</i></div>";
		hosts.push(host);
	}
	await nextFrame(dom);
	const inner = (host: HTMLElement): string =>
		window.getComputedStyle(host.shadowRoot!.querySelector("i")!).color;
	expect(hosts.map(inner)).toEqual(Array(3).fill("rgb(255, 255, 255)"));

	hosts[1].shadowRoot!.querySelector("i")!.className = "on";
	await nextFrame(dom);
	expect(hosts.map(inner)).toEqual([
		"rgb(255, 255, 255)",
		"rgb(0, 0, 255)",
		"rgb(255, 255, 255)",
	]);

	hosts[2].innerHTML = "<b class=\"lit\">b</b>";
	await nextFrame(dom);
	expect(window.getComputedStyle(hosts[2]).color).toBe("rgb(0, 128, 0)");
	expect(window.getComputedStyle(hosts[0]).color).toBe("rgb(255, 255, 255)");

	// The document's own :has() still follows a change inside a tree's host.
	document.getElementById("out")!.className = "flag";
	await nextFrame(dom);
	expect(color(dom, "#out")).toBe("rgb(255, 0, 0)");
	expect(inner(hosts[1])).toBe("rgb(0, 0, 255)");
	dom.dispose();
});

// How a page loads a sheet late: print, then all.
test("a style element whose media changes applies or lets go of its rules", async () => {
	const dom = created(
		"<style id=\"late\" media=\"print\">p { color: red }</style><p>x</p><section></section>",
	);
	const {document, window} = dom;
	await nextFrame(dom);
	expect(color(dom, "p")).toBe("rgb(255, 255, 255)");
	const style = document.getElementById("late") as HTMLStyleElement;
	style.setAttribute("media", "all");
	expect(color(dom, "p")).toBe("rgb(255, 0, 0)");
	expect(style.sheet!.media.mediaText).toBe("all");
	style.media = "print";
	await nextFrame(dom);
	expect(color(dom, "p")).toBe("rgb(255, 255, 255)");
	style.removeAttribute("media");
	await nextFrame(dom);
	expect(color(dom, "p")).toBe("rgb(255, 0, 0)");

	// In a shadow tree too.
	const root = document.querySelector("section")!.attachShadow({mode: "open"});
	root.innerHTML = "<style media=\"print\">i { color: blue }</style><i>y</i>";
	await nextFrame(dom);
	const inner =
		(): string => window.getComputedStyle(root.querySelector("i")!).color;
	expect(inner()).toBe("rgb(255, 255, 255)");
	root.querySelector("style")!.setAttribute("media", "screen");
	await nextFrame(dom);
	expect(inner()).toBe("rgb(0, 0, 255)");
	dom.dispose();
});

// A sheet that arrives gives and takes pseudo-elements only where its
// rules reach, and the screen is what a fresh render of the page shows.
test("sheets that arrive one by one give, change and take generated content", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML = "<style>.b::after { content: \"!\" }</style>";
	document.body.innerHTML =
		"<p class=\"a\">one</p><p class=\"b\">two</p><p class=\"a b\">three</p>" +
		"<ul><li class=\"a\">item</li></ul><div class=\"c\"><i>in</i></div>";
	await nextFrame(dom);
	const lines = (): string[] =>
		terminal.getPlainText().split("\n").map((line) => line.trimEnd())
			.filter(Boolean);
	const fresh = (): string[] =>
		dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "").split("\n")
			.map((line) => line.trimEnd()).filter(Boolean);
	const add = async (css: string): Promise<void> => {
		const style = document.createElement("style");
		style.textContent = css;
		// Before the sheets already there, as a late link's is.
		document.head.insertBefore(style, document.head.firstChild);
		await nextFrame(dom);
		expect(lines()).toEqual(fresh());
	};
	await add(".a::before { content: \"> \" }");
	expect(lines().slice(0, 3)).toEqual(["> one", "two!", "> three!"]);
	await add("p.a.b::before { content: none } p.b::after { content: \"?\" }");
	expect(lines().slice(0, 3)).toEqual(["> one", "two?", "three?"]);
	await add(".c { display: list-item; list-style-position: inside }");
	await add(
		"ul { list-style-position: inside } .c i::before { content: \"[\" }",
	);
	await add("p.a { display: none }");
	expect(lines()[0]).toBe("two?");
	dom.dispose();
});

test("a sheet removed lays out again what its rules gave a display", async () => {
	const terminal = new MockProcess({cols: 30, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const document = dom.document;
	document.head.innerHTML =
		"<style>b { display: block } i { display: none }</style>";
	document.body.innerHTML = "<div>one<b>two</b><i>three</i></div>";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).not.toContain("three");
	document.querySelector("style")!.remove();
	// Read before the observer delivers, which parses the sheets.
	expect(dom.window.getComputedStyle(document.querySelector("i")!).display)
		.toBe("inline");
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("onetwothree");
	dom.dispose();
});

test("a host slotted into another tree takes the rules of both trees in cascade order", async () => {
	const dom = created("<x-outer><x-inner></x-inner></x-outer>");
	await nextFrame(dom);
	const window = dom.window as any;
	const sheet = (text: string): CSSStyleSheet => {
		const made = new window.CSSStyleSheet();
		made.replaceSync(text);
		return made;
	};
	const outer =
		dom.document.querySelector("x-outer")!.attachShadow({mode: "open"});
	outer.innerHTML = "<slot></slot>";
	outer.adoptedStyleSheets = [
		sheet("::slotted(*) { color: red; background-color: red }"),
	];
	await nextFrame(dom);
	const inner =
		dom.document.querySelector("x-inner")!.attachShadow({mode: "open"});
	inner.adoptedStyleSheets = [
		sheet(":host { color: blue; text-align: right }"),
	];
	const style = dom.window.getComputedStyle(
		dom.document.querySelector("x-inner")!,
	);
	// The outer tree wins, as in a browser.
	expect(style.color).toBe("rgb(255, 0, 0)");
	expect(style.backgroundColor).toBe("rgb(255, 0, 0)");
	expect(style.textAlign).toBe("right");
	dom.dispose();
});

test("a component nested in itself keeps its shared sheet's :host and own rules apart", () => {
	const dom = created(
		"<style>x-c { color: white } x-c::part(p) { margin-left: 5px }</style>" +
			"<x-c id=top class=on></x-c>",
	);
	const {document, window} = dom;
	const sheet = new window.CSSStyleSheet();
	sheet.replaceSync(
		`
		x-c { color: red; width: 1px !important; height: 1px }
		:host { display: block; color: blue; width: 2px !important; height: 2px !important }
		:host(.on) b { color: lime }
		:is(:host, i) { margin-top: 3px }
		:host { &::before { content: "h" } }
		x-c::part(p) { margin-left: 4px }
		::slotted(u) { color: teal }
	`,
	);
	const build = (host: Element, depth: number): ShadowRoot => {
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [sheet];
		root.innerHTML =
			"<b>b</b><i>i</i><em part=p>p</em><slot></slot>" +
			(depth === 0 ? "" : "<x-c><u>u</u></x-c>");
		const inner = root.querySelector("x-c");
		if (inner !== null) {
			build(inner, depth - 1);
		}
		return root;
	};
	const top = document.getElementById("top")!;
	const outer = build(top, 1);
	const style = (node: Element, pseudo?: string): CSSStyleDeclaration =>
		window.getComputedStyle(node, pseudo);
	const nested = outer.querySelector("x-c")!;
	const inner = nested.shadowRoot!;

	// The document's rules beat :host, unless :host's are important.
	expect(style(top).color).toBe("rgb(255, 255, 255)");
	expect(style(top).width).toBe("2px");
	expect(style(top).marginTop).toBe("3px");
	expect(style(top, "::before").content).toBe("\"h\"");
	// One sheet styles the nested host from outside it and from inside.
	expect(style(nested).color).toBe("rgb(255, 0, 0)");
	expect(style(nested).width).toBe("2px");
	expect(style(nested).height).toBe("2px");
	expect(style(nested).marginTop).toBe("3px");
	expect(style(nested, "::before").content).toBe("\"h\"");
	expect(style(nested.querySelector("u")!).color).toBe("rgb(0, 128, 128)");

	expect(style(outer.querySelector("b")!).color).toBe("rgb(0, 255, 0)");
	expect(style(inner.querySelector("b")!).color).toBe("rgb(255, 0, 0)");
	expect(style(inner.querySelector("i")!).marginTop).toBe("3px");
	expect(style(inner.querySelector("b")!).marginTop).toBe("0px");
	expect(style(outer.querySelector("em")!).marginLeft).toBe("5px");
	expect(style(inner.querySelector("em")!).marginLeft).toBe("4px");

	nested.className = "on";
	expect(style(inner.querySelector("b")!).color).toBe("rgb(0, 255, 0)");
	top.className = "";
	expect(style(outer.querySelector("b")!).color).toBe("rgb(255, 255, 255)");
	dom.dispose();
});

test("a changed sheet restyles every tree that adopts it", async () => {
	const dom = created("<p>x</p><div></div><div></div><div></div>");
	dom.attach();
	const {document, window} = dom;
	const sheet = new window.CSSStyleSheet();
	sheet.replaceSync("p { color: red }");
	document.adoptedStyleSheets = [sheet];
	const hosts = [...document.querySelectorAll("div")];
	const paragraphs = [document.querySelector("p")!];
	for (const host of hosts) {
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [sheet];
		root.innerHTML = "<p>x</p>";
		paragraphs.push(root.querySelector("p")!);
	}
	const colors = (): string[] =>
		paragraphs.map((p) => window.getComputedStyle(p).color);
	await nextFrame(dom);
	expect(colors()).toEqual(Array(4).fill("rgb(255, 0, 0)"));

	sheet.replaceSync("p { color: blue }");
	expect(colors()).toEqual(Array(4).fill("rgb(0, 0, 255)"));

	sheet.insertRule("p { color: green }", 1);
	expect(colors()).toEqual(Array(4).fill("rgb(0, 128, 0)"));

	// A change made while a card is out of the page applies when it returns.
	hosts[0].remove();
	await nextFrame(dom);
	sheet.replaceSync("p { color: red }");
	document.body.append(hosts[0]);
	expect(colors()).toEqual(Array(4).fill("rgb(255, 0, 0)"));

	// A tree that drops the sheet no longer follows it.
	hosts[1].shadowRoot!.adoptedStyleSheets = [];
	sheet.replaceSync("p { color: blue }");
	expect(colors()).toEqual([
		"rgb(0, 0, 255)",
		"rgb(0, 0, 255)",
		window.getComputedStyle(document.body).color,
		"rgb(0, 0, 255)",
	]);
	await nextFrame(dom);
	dom.dispose();
});
