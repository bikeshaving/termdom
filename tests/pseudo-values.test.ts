import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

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

async function drawFresh(document: Document): Promise<string> {
	const terminal = new MockProcess({cols: 60, rows: 12});
	const termdom = new TermDOM({transport: terminal.transport});
	termdom.document.head.innerHTML = document.head.innerHTML;
	termdom.document.body.innerHTML = document.body.innerHTML;
	await nextFrame(termdom);
	const screen = terminal.getScreenContents();
	termdom.dispose();
	return screen;
}

test("a pseudo-element's values resolve as a child element's do", async () => {
	const declared =
		"color: var(--c); width: var(--w); display: inline-block;" +
		" font-size: .5em; padding-left: 2em; --own: green;" +
		" background-color: var(--own); height: calc(1em + 2px);" +
		" margin-left: inherit; border-left: 1px solid; text-indent: 1em;" +
		" opacity: unset; letter-spacing: revert; font-weight: bolder;" +
		" border-top: var(--border); margin-right: 3px !important;" +
		" margin-right: 5px";
	const {termdom, document} = await mount(
		".a { --c: red; --w: 3ch; --border: 1px solid blue; color: blue;" +
			" font-size: 32px; margin-left: 7px; font-weight: 700 }" +
			` .a::before { content: 'x'; ${declared} } .a > i { ${declared} }`,
		"<div class=a><i>x</i></div>",
	);
	const host = document.querySelector(".a")!;
	const {getComputedStyle} = termdom.window;
	const pseudo = getComputedStyle(host as never, "::before");
	const child = getComputedStyle(host.firstElementChild as never);
	for (const property of [
		"color",
		"width",
		"display",
		"font-size",
		"padding-left",
		"background-color",
		"height",
		"margin-left",
		"margin-right",
		"border-left-color",
		"border-top-color",
		"border-right-color",
		"text-indent",
		"opacity",
		"letter-spacing",
		"font-weight",
		"--own",
		"--c",
	]) {
		expect([property, pseudo.getPropertyValue(property)])
			.toEqual([property, child.getPropertyValue(property)]);
	}
	termdom.dispose();
});

test("generated content is drawn with its variables substituted", async () => {
	const {termdom, terminal} = await mount(
		"div { --t: 'T'; --shown: block; --n: c 4 } p { margin: 0 }" +
			" .a::before { content: var(--t) } .b::before { content: var(--u, 'U') }" +
			" .c::before { content: var(--u) } .d::before { content: 'D';" +
			" display: var(--hidden, none) } .e::before { content: counter(c);" +
			" counter-reset: var(--n) } li::marker { content: var(--t) }",
		"<div><p class=a>a</p><p class=b>b</p><p class=c>c</p><p class=d>d</p>" +
			"<p class=e>e</p></div>",
	);
	expect(
		terminal.getVisibleText().split("\n").slice(0, 5).map((row) =>
			row.trimEnd()),
	)
		.toEqual(["Ta", "Ub", "c", "d", "4e"]);
	termdom.dispose();
});

test("a variable that generated content reads redraws it when it changes", async () => {
	const {termdom, terminal, document} = await mount(
		"#app { --t: 'one' } #app.on { --t: 'three' } p { margin: 0 }" +
			" .x::before { content: var(--t); color: var(--c, red) }" +
			" #app.none { --t: none }",
		"<div id=app><p><span class=x>a</span></p><p class=x>b</p></div>",
	);
	const app = document.getElementById("app")!;
	const steps: Array<() => void> = [
		() => (app.className = "on"),
		() => app.setAttribute("style", "--t: 'inline'; --c: blue"),
		() => app.setAttribute("style", "--c: green"),
		() => (app.className = "none"),
		() => (app.className = ""),
		() => app.style.setProperty("--t", "'set'"),
		() => (document.head.innerHTML += "<style>#app p { --t: 'p' }</style>"),
	];
	for (const step of steps) {
		step();
		await nextFrame(termdom);
		expect(terminal.getScreenContents()).toBe(await drawFresh(document));
	}
	termdom.dispose();
});
