/**
 * Ahead of the first frame, while it waits, the rules of the document's
 * elements are matched in short steps, and the frame takes them as it
 * styles each element. Whatever happens between the steps, the frame must
 * show what one matched all at once shows.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {warmStyles} from "../src/internal/cssom.ts";
import {_} from "../src/internal/slots.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const PROPERTIES = ["color", "display", "margin-left", "font-weight"];

function describe(dom: TermDOM): string[] {
	const {document, window} = dom;
	return [...document.body.querySelectorAll("*")].map((element, index) => {
		const style = window.getComputedStyle(element);
		const own = PROPERTIES.map((name) => style.getPropertyValue(name));
		const pseudo = ["::before", "::after"].map((type) =>
			window.getComputedStyle(element, type).content);
		return `${index} ${element.localName} ${own.join(" ")} ${pseudo.join(" ")}`;
	});
}

// Past the count of content rules that walks the rules, so each element
// is tried against its own candidates.
const CSS =
	Array.from(
		{length: 20},
		(_, index) => `.unused${index} b::before { content: "u${index}"; }`,
	).join("\n") + `.list li { color: rgb(0, 128, 0); }
	.list li.on { font-weight: bold; margin-left: 2px; }
	.list li.on::before { content: "*"; }
	li:first-child::after { content: "<"; }
	li + li.mark { color: rgb(0, 0, 255); }
	.wrap .item::before { content: "-"; }`;

const HTML = `<ul class="list">${
	Array.from({length: 60}, (_, index) => `<li id="i${index}">item ${index}</li>`).join("")
}</ul><div class="wrap"><span class="item">a</span></div>`;

function create(css = CSS, html = HTML): {dom: TermDOM; terminal: MockProcess} {
	const terminal = new MockProcess({cols: 40, rows: 80});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: `<style>${css}</style>${html}`,
	});
	return {dom, terminal};
}

// One step: the first 32 elements not yet matched.
function step(dom: TermDOM): string {
	return warmStyles(dom.document as unknown as Document, 0);
}

async function expectAsFresh(
	dom: TermDOM,
	terminal: MockProcess,
): Promise<void> {
	dom.attach();
	await nextFrame(dom);
	const fresh = create(
		dom.document.head.innerHTML.replace(/^<style>|<\/style>$/g, ""),
		dom.document.body.innerHTML,
	);
	for (const sheet of [
		...dom.document.head.querySelectorAll("style"),
	].slice(1)) {
		fresh.dom.document.head.append(sheet.cloneNode(true));
	}
	fresh.dom.attach();
	await nextFrame(fresh.dom);
	expect(describe(dom)).toEqual(describe(fresh.dom));
	expect(terminal.getScreenContents()).toBe(fresh.terminal.getScreenContents());
	await fresh.dom.dispose();
	await dom.dispose();
}

test("a frame after every element was matched ahead shows what one that matched them itself shows", async () => {
	const {dom, terminal} = create();
	let state = step(dom);
	while (state === "more") {
		state = step(dom);
	}
	expect(state).toBe("idle");
	await expectAsFresh(dom, terminal);
});

test("elements changed, added and removed between the steps are matched as they are now", async () => {
	const {dom, terminal} = create();
	step(dom);
	const {document} = dom;
	document.getElementById("i1")!.className = "on";
	document.getElementById("i2")!.className = "mark";
	document.getElementById("i31")!.remove();
	document.getElementById("i0")!.remove();
	const added = document.createElement("li");
	added.className = "on mark";
	added.textContent = "added";
	document.querySelector("ul")!.prepend(added);
	await Promise.resolve();
	step(dom);
	document.getElementById("i40")!.className = "on";
	document.querySelector(".wrap")!.className = "";
	await Promise.resolve();
	await expectAsFresh(dom, terminal);
});

test("a sheet appended between the steps restyles what was matched before it", async () => {
	const {dom, terminal} = create();
	step(dom);
	step(dom);
	const style = dom.document.createElement("style");
	style.textContent =
		"li { color: rgb(255, 0, 0); } li::after { content: \">\"; }";
	dom.document.head.append(style);
	await Promise.resolve();
	step(dom);
	await expectAsFresh(dom, terminal);
});

test("a style or geometry read between the steps answers as it would have and the frame stays right", async () => {
	const {dom, terminal} = create();
	step(dom);
	const {document, window} = dom;
	const first = document.getElementById("i0")!;
	expect(window.getComputedStyle(first).color).toBe("rgb(0, 128, 0)");
	expect(window.getComputedStyle(first, "::after").content).toBe('"<"');
	document.getElementById("i5")!.className = "on";
	await Promise.resolve();
	expect(window.getComputedStyle(document.getElementById("i5")!).fontWeight)
		.toBe("700");
	first.getBoundingClientRect();
	// The layout ran, so nothing is matched ahead after it.
	expect(step(dom)).toBe("over");
	document.getElementById("i6")!.className = "on";
	await Promise.resolve();
	await expectAsFresh(dom, terminal);
});

test("a transition declared after its element was matched ahead does not start, as none had a style before", async () => {
	const {dom, terminal} = create();
	step(dom);
	const runs: string[] = [];
	dom.document.addEventListener("transitionrun", (event) =>
		runs.push((event as unknown as {propertyName: string}).propertyName));
	const style = dom.document.createElement("style");
	style.textContent =
		"#i3 { transition: color 100s; color: rgb(255, 0, 0); }";
	dom.document.head.append(style);
	await Promise.resolve();
	step(dom);
	dom.attach();
	await nextFrame(dom);
	expect(runs).toEqual([]);
	expect(dom.window.getComputedStyle(dom.document.getElementById("i3")!).color)
		.toBe("rgb(255, 0, 0)");
	await dom.dispose();
	void terminal;
});

test("a document disposed between the steps is matched no further", async () => {
	const {dom} = create();
	dom.attach();
	step(dom);
	await dom.dispose();
	expect(["idle", "over"]).toContain(step(dom));
});

test("a shadow tree given to a matched host restyles the host", async () => {
	const {dom, terminal} = create(CSS, `${HTML}<div id="host">h</div>`);
	let state = step(dom);
	while (state === "more") {
		state = step(dom);
	}
	const root =
		dom.document.getElementById("host")!.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>:host { color: rgb(0, 0, 255); } :host::before { content: \"#\"; }</style><slot></slot>";
	await Promise.resolve();
	dom.attach();
	await nextFrame(dom);
	expect(
		dom.window.getComputedStyle(dom.document.getElementById("host")!).color,
	)
		.toBe("rgb(0, 0, 255)");
	expect(terminal.getScreenContents()).toContain("#h");
	await dom.dispose();
});

function getCascade(dom: TermDOM): {warmed: boolean; warmCursor: unknown} {
	return (_(dom.document) as unknown as {extra: {cascade: never}}).extra
		.cascade;
}

test("nothing is matched ahead before attach, and attach matches ahead while the first frame waits", async () => {
	const terminal = new MockProcess({cols: 40, rows: 80});
	let ready!: () => void;
	const transport = terminal.transport;
	const held = Object.create(transport, {
		ready: {
			value: Promise.all([
				transport.ready,
				new Promise<void>((resolve) => {
					ready = resolve;
				}),
			]).then(() => {}),
		},
	});
	const dom = new TermDOM({
		transport: held,
		html: `<style>${CSS}</style>${HTML}`,
	});
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(getCascade(dom).warmed).toBe(false);
	expect(getCascade(dom).warmCursor).toBe(null);
	dom.attach();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(getCascade(dom).warmed).toBe(true);
	ready();
	await nextFrame(dom);
	const fresh = create();
	fresh.dom.attach();
	await nextFrame(fresh.dom);
	expect(describe(dom)).toEqual(describe(fresh.dom));
	expect(terminal.getScreenContents()).toBe(fresh.terminal.getScreenContents());
	await fresh.dom.dispose();
	await dom.dispose();
});

async function transitionsRun(
	warm: boolean,
	change: (dom: TermDOM) => void,
): Promise<string[]> {
	const {dom} =
		create(`${CSS} #i3 { transition: color 100s steps(1, jump-both); }`);
	const runs: string[] = [];
	dom.document.addEventListener("transitionrun", (event) =>
		runs.push((event as unknown as {propertyName: string}).propertyName));
	change(dom);
	await Promise.resolve();
	if (warm) {
		let state = step(dom);
		while (state === "more") {
			state = step(dom);
		}
	}
	dom.attach();
	await nextFrame(dom);
	runs.push(
		dom.window.getComputedStyle(dom.document.getElementById("i3")!).color,
	);
	await dom.dispose();
	return runs;
}

test("a style built ahead starts the transitions a first build then would, and no others", async () => {
	// A style read before the change gives it a before-change style.
	const readFirst = (dom: TermDOM): void => {
		expect(
			dom.window.getComputedStyle(dom.document.getElementById("i3")!).color,
		)
			.not.toBe("");
		dom.document.getElementById("i3")!.style.color = "rgb(255, 0, 0)";
	};
	// None read before: no before-change style.
	const changeOnly = (dom: TermDOM): void => {
		dom.document.getElementById("i3")!.style.color = "rgb(255, 0, 0)";
	};
	expect(await transitionsRun(true, readFirst))
		.toEqual(await transitionsRun(false, readFirst));
	expect((await transitionsRun(true, readFirst))[0]).toBe("color");
	expect(await transitionsRun(true, changeOnly))
		.toEqual(await transitionsRun(false, changeOnly));
	expect(await transitionsRun(true, changeOnly)).toEqual(["rgb(255, 0, 0)"]);
});

test("a style built ahead and then changed is built again, with no transition from the one built ahead", async () => {
	const {dom} =
		create(`${CSS} #i3 { transition: color 100s steps(1, jump-both); }`);
	const runs: string[] = [];
	dom.document.addEventListener("transitionrun", (event) =>
		runs.push((event as unknown as {propertyName: string}).propertyName));
	let state = step(dom);
	while (state === "more") {
		state = step(dom);
	}
	dom.document.getElementById("i3")!.style.color = "rgb(255, 0, 0)";
	await Promise.resolve();
	dom.attach();
	await nextFrame(dom);
	expect(runs).toEqual([]);
	expect(dom.window.getComputedStyle(dom.document.getElementById("i3")!).color)
		.toBe("rgb(255, 0, 0)");
	await dom.dispose();
});

function getWarmState(dom: TermDOM): {
	warmDeclarations: WeakMap<Element, object>;
	computedStyleCache: WeakMap<Element, object>;
	warmWalked: boolean;
	warmCursor: Element | null;
} {
	return (_(dom.document) as unknown as {extra: {cascade: never}}).extra
		.cascade;
}

function walkAll(dom: TermDOM): void {
	let state = step(dom);
	while (state === "more") {
		state = step(dom);
	}
}

test("a sheet appended after the walk keeps the styles built ahead that its rules cannot reach", async () => {
	const {dom, terminal} = create();
	walkAll(dom);
	const elements = [...dom.document.body.querySelectorAll("*")];
	const built = elements.map((element) =>
		getWarmState(dom).warmDeclarations.get(element));
	expect(built.every((style) => style !== undefined)).toBe(true);
	const style = dom.document.createElement("style");
	style.textContent = "#i7 { color: rgb(255, 0, 0); } .item::after { content: \"!\"; }";
	dom.document.head.append(style);
	await Promise.resolve();
	dom.attach();
	await nextFrame(dom);
	const kept = elements.filter((element, index) =>
		getWarmState(dom).computedStyleCache.get(element) === built[index]);
	expect(kept.length).toBeGreaterThanOrEqual(elements.length - 3);
	expect(kept).not.toContain(dom.document.getElementById("i7"));
	expect(dom.window.getComputedStyle(dom.document.getElementById("i7")!).color)
		.toBe("rgb(255, 0, 0)");
	const fresh = create(
		`${CSS} #i7 { color: rgb(255, 0, 0); } .item::after { content: "!"; }`,
	);
	fresh.dom.attach();
	await nextFrame(fresh.dom);
	expect(describe(dom)).toEqual(describe(fresh.dom));
	expect(terminal.getScreenContents()).toBe(fresh.terminal.getScreenContents());
	await fresh.dom.dispose();
	await dom.dispose();
});

test("an element restyled behind the walk is built again without walking the rest again", async () => {
	const {dom, terminal} = create();
	walkAll(dom);
	const last = dom.document.getElementById("i59")!;
	const lastBuilt = getWarmState(dom).warmDeclarations.get(last);
	const first = dom.document.getElementById("i1")!;
	first.className = "on";
	await Promise.resolve();
	expect(getWarmState(dom).warmDeclarations.has(first)).toBe(false);
	expect(step(dom)).toBe("idle");
	expect(getWarmState(dom).warmDeclarations.has(first)).toBe(true);
	expect(getWarmState(dom).warmDeclarations.get(last)).toBe(lastBuilt);
	expect(getWarmState(dom).warmWalked).toBe(true);
	await expectAsFresh(dom, terminal);
});

const COUNTED_CSS = `${CSS}
	.list { counter-reset: n; }
	.list li { counter-increment: n; }
	.list li::after { content: " #" counter(n); }
	.list li.skip { counter-increment: none; }`;

test("counts made from inputs read ahead follow changes made after the walk", async () => {
	const {dom, terminal} = create(COUNTED_CSS);
	walkAll(dom);
	dom.document.getElementById("i2")!.className = "skip";
	const style = dom.document.createElement("style");
	style.textContent = "#i5 { counter-increment: n 10; }";
	dom.document.head.append(style);
	await Promise.resolve();
	dom.attach();
	await nextFrame(dom);
	expect(
		dom.window.getComputedStyle(
			dom.document.getElementById("i6")!,
			"::after",
		).content,
	)
		.not.toBe("");
	expect(terminal.getScreenContents()).toContain("item 6 #15");
	const fresh = create(`${COUNTED_CSS} #i5 { counter-increment: n 10; }`);
	fresh.dom.document.getElementById("i2")!.className = "skip";
	fresh.dom.attach();
	await nextFrame(fresh.dom);
	expect(describe(dom)).toEqual(describe(fresh.dom));
	expect(terminal.getScreenContents()).toBe(fresh.terminal.getScreenContents());
	await fresh.dom.dispose();
	await dom.dispose();
});
