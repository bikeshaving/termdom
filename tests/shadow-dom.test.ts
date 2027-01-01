/**
 * Native Shadow DOM, end to end: attachShadow() content through layout and
 * paint. The walker understood shadow roots for years, but only via
 * termdom's private symbol -- native attachShadow content CRASHED layout
 * (a shadow child's parentElement is null; the inline-run machinery threw)
 * and the symbol path never rendered end-to-end at all. Now the two
 * mechanisms have distinct jobs: native attachShadow is the AUTHOR path
 * (standard web components), the symbol slot is reserved for UA-internal
 * widget trees (closed to DOM APIs, like a browser input's own internals).
 */
import {expect, test} from "@b9g/libuild/test";

import {installGlobals, TermDOM} from "../src/index.ts";
import {createWindow} from "../src/internal/window.ts";
import {
	COLLECTED_MOUNTS,
	COLLECTED_SURVIVORS,
	countHeld,
	findCollector,
	inputDispatched,
	MockProcess,
	nextFrame,
} from "./test-utils.js";

test("attachShadow content renders, replacing the host's light children", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	host.textContent = "LIGHT";
	const root = host.attachShadow({mode: "open"});
	const inner = document.createElement("span");
	inner.textContent = "SHADOW-CONTENT";
	root.appendChild(inner);
	document.body.appendChild(host);
	await nextFrame(dom);

	const output = terminal.getPlainText();
	expect(output).toContain("SHADOW-CONTENT");
	expect(output).not.toContain("LIGHT"); // composed tree wins, as in a browser

	dom.dispose();
});

test("mutations inside a shadow root invalidate and repaint", async () => {
	// Per spec a document-rooted MutationObserver never sees into shadow
	// trees; each attached root is enrolled in the observer at attachShadow
	// time.
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	const inner = document.createElement("span");
	inner.textContent = "BEFORE";
	root.appendChild(inner);
	document.body.appendChild(host);
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("BEFORE");

	inner.textContent = "AFTER";
	await nextFrame(dom);
	const output = terminal.getPlainText();
	expect(output).toContain("AFTER");
	expect(output).not.toContain("BEFORE");

	dom.dispose();
});

test("block structure inside a shadow root lays out normally", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<div>first row</div><div>second row</div>";
	document.body.appendChild(host);
	await nextFrame(dom);

	const lines = terminal
		.getPlainText()
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);
	expect(lines).toEqual(["first row", "second row"]);

	dom.dispose();
});

// Slot projection: the composed tree interleaves shadow chrome with light
// children pulled through <slot>s. The walker's hops are stateless, so
// projection rides on the DOM's live slot assignment (assignedSlot /
// assignedNodes) rather than any cached mapping.

test("default slot projects light children between shadow siblings", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<div>HEADER</div><slot></slot><div>FOOTER</div>";
	const light = document.createElement("div");
	light.textContent = "PROJECTED";
	host.appendChild(light);
	document.body.appendChild(host);
	await nextFrame(dom);

	const lines = terminal
		.getPlainText()
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);
	expect(lines).toEqual(["HEADER", "PROJECTED", "FOOTER"]);

	dom.dispose();
});

test("named slots project by slot attribute, in shadow-tree order", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	// Shadow order reverses the light order: the slot's position wins.
	root.innerHTML = "<div><slot name=\"second\"></slot></div><div><slot name=\"first\"></slot></div>";
	host.innerHTML = "<span slot=\"first\">ALPHA</span><span slot=\"second\">BETA</span>";
	document.body.appendChild(host);
	await nextFrame(dom);

	const lines = terminal
		.getPlainText()
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);
	expect(lines).toEqual(["BETA", "ALPHA"]);

	dom.dispose();
});

test("a slot with nothing assigned renders its fallback content", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<slot>FALLBACK</slot>";
	document.body.appendChild(host);
	await nextFrame(dom);

	expect(terminal.getPlainText()).toContain("FALLBACK");

	dom.dispose();
});

test("assigned content replaces fallback; unassigned light children don't render", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<slot name=\"a\">FALLBACK</slot>";
	host.innerHTML = "<span slot=\"a\">ASSIGNED</span><span slot=\"nowhere\">ORPHAN</span>";
	document.body.appendChild(host);
	await nextFrame(dom);

	const output = terminal.getPlainText();
	expect(output).toContain("ASSIGNED");
	expect(output).not.toContain("FALLBACK");
	expect(output).not.toContain("ORPHAN");

	dom.dispose();
});

test("bare text light children project through the default slot", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<span>[</span><slot></slot><span>]</span>";
	host.appendChild(document.createTextNode("TEXTCHILD"));
	document.body.appendChild(host);
	await nextFrame(dom);

	expect(terminal.getPlainText()).toContain("[TEXTCHILD]");

	dom.dispose();
});

test("attachShadow on a connected, already-rendered host replaces its content", async () => {
	// The standard web-component order is attach-then-populate-then-connect,
	// but nothing stops an author upgrading an element that is already on
	// screen -- the light-children layout must be torn down and the composed
	// tree take over, immediately for the (empty) root and on population.
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	host.textContent = "LIGHT";
	document.body.appendChild(host);
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("LIGHT");

	const root = host.attachShadow({mode: "open"});
	const inner = document.createElement("div");
	inner.textContent = "UPGRADED";
	root.appendChild(inner);
	await nextFrame(dom);

	const output = terminal.getPlainText();
	expect(output).toContain("UPGRADED");
	expect(output).not.toContain("LIGHT");

	dom.dispose();
});

test("attachShadow alone blanks a connected host: an empty root has no composed content", async () => {
	// attachShadow is not a DOM mutation -- no observer record fires -- but
	// the composed tree changed all the same: an empty shadow root renders
	// NOTHING, exactly as in a browser.
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	host.textContent = "LIGHT";
	document.body.appendChild(host);
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("LIGHT");

	host.attachShadow({mode: "open"});
	await nextFrame(dom);
	expect(terminal.getPlainText()).not.toContain("LIGHT");

	dom.dispose();
});

test("attachShadow on a connected host with slots reprojects its light children", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	host.textContent = "KEPT";
	document.body.appendChild(host);
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("KEPT");

	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<span>&lt;</span><slot></slot><span>&gt;</span>";
	await nextFrame(dom);

	expect(terminal.getPlainText()).toContain("<KEPT>");

	dom.dispose();
});

test("reassigning a slot attribute reprojects on the next frame", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<div>A:<slot name=\"a\"></slot></div><div>B:<slot name=\"b\"></slot></div>";
	const item = document.createElement("span");
	item.setAttribute("slot", "a");
	item.textContent = "ITEM";
	host.appendChild(item);
	document.body.appendChild(host);
	await nextFrame(dom);
	let lines = terminal
		.getPlainText()
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);
	expect(lines).toEqual(["A:ITEM", "B:"]);

	item.setAttribute("slot", "b");
	await nextFrame(dom);
	lines = terminal
		.getPlainText()
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);
	expect(lines).toEqual(["A:", "B:ITEM"]);

	dom.dispose();
});

// Style scoping: a shadow tree is a separate tree scope for the cascade.
// Document rules stop at the boundary, a shadow root's own <style> rules
// never escape it, :host styles the host from inside, and INHERITED
// properties flow across the boundary along the flat tree -- host to
// shadow text, slot chain to slotted content -- exactly as in a browser.

test("document rules do not leak into shadow trees", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML = "<style>span { text-transform: uppercase }</style>";
	const light = document.createElement("span");
	light.textContent = "light";
	document.body.appendChild(light);
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<span>shadow</span>";
	document.body.appendChild(host);
	await nextFrame(dom);

	const output = terminal.getPlainText();
	expect(output).toContain("LIGHT");
	expect(output).toContain("shadow");
	expect(output).not.toContain("SHADOW");

	dom.dispose();
});

test("a shadow root's <style> styles its own tree only", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const light = document.createElement("span");
	light.textContent = "light";
	document.body.appendChild(light);
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>span { text-transform: uppercase }</style><span>shadow</span>";
	document.body.appendChild(host);
	await nextFrame(dom);

	const output = terminal.getPlainText();
	expect(output).toContain("SHADOW");
	expect(output).toContain("light");
	expect(output).not.toContain("LIGHT");

	dom.dispose();
});

test(":host rules style the host from inside its own shadow tree", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>:host { text-transform: uppercase }</style><span>shadow</span>";
	document.body.appendChild(host);
	// A sibling the :host rule must NOT touch.
	const other = document.createElement("div");
	other.textContent = "other";
	document.body.appendChild(other);
	await nextFrame(dom);

	const output = terminal.getPlainText();
	expect(output).toContain("SHADOW"); // inherited from the host
	expect(output).toContain("other");

	dom.dispose();
});

test(":host(selector) applies conditionally", async () => {
	const terminal = new MockProcess({rows: 8, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const make = (className: string, label: string) => {
		const host = document.createElement("div");
		host.className = className;
		const root = host.attachShadow({mode: "open"});
		root.innerHTML = `<style>:host(.loud) { text-transform: uppercase }</style><span>${label}</span>`;
		document.body.appendChild(host);
	};
	make("loud", "first");
	make("quiet", "second");
	await nextFrame(dom);

	const output = terminal.getPlainText();
	expect(output).toContain("FIRST");
	expect(output).toContain("second");
	expect(output).not.toContain("SECOND");

	dom.dispose();
});

test("the host has no siblings in its own shadow tree's selectors", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<p class=\"a\">before</p><div id=\"host\"></div>";
	const host = document.getElementById("host")!;
	const root = host.attachShadow({mode: "open"});
	const matched = (selector: string, element: "host" | "t"): boolean => {
		root.innerHTML =
			`<style>${selector} { text-transform: uppercase }</style>` +
			"<span class=\"s\">shadow</span><b class=\"t\">x</b>";
		const target = element === "host" ? host : root.querySelector(".t")!;
		return window.getComputedStyle(target).textTransform === "uppercase";
	};
	expect(matched(".a + :host", "host")).toBe(false);
	expect(matched(".a ~ :host", "host")).toBe(false);
	expect(matched(".a + :host > .t", "t")).toBe(false);
	expect(matched(".a ~ :host .t", "t")).toBe(false);
	expect(matched(":host", "host")).toBe(true);
	expect(matched(":host > .t", "t")).toBe(true);
	expect(matched(".s + .t", "t")).toBe(true);
	expect(matched(".s ~ .t", "t")).toBe(true);
	dom.dispose();
});

test("inherited properties cross the shadow boundary from the host", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	host.style.textTransform = "uppercase";
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<span>shadow</span>";
	document.body.appendChild(host);
	await nextFrame(dom);

	expect(terminal.getPlainText()).toContain("SHADOW");

	dom.dispose();
});

test("slotted content inherits through the slot's shadow-tree chain", async () => {
	// In the flat tree the projected node's parent is the SLOT, so inherited
	// properties flow from the shadow chrome it lands in -- not (only) from
	// the host it came from.
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>.wrap { text-transform: uppercase }</style><div class=\"wrap\"><slot></slot></div>";
	host.appendChild(document.createTextNode("slotted"));
	document.body.appendChild(host);
	await nextFrame(dom);

	expect(terminal.getPlainText()).toContain("SLOTTED");

	dom.dispose();
});

test("::slotted() styles the elements assigned to its tree's slots, and only them", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	const host = document.createElement("div");
	host.innerHTML = "<span id=assigned>slotted</span><span id=unassigned slot=nowhere>x</span>";
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>::slotted(span) { text-transform: uppercase; color: rgb(1, 2, 3) }</style><slot></slot> <span id=inner>inner</span>";
	const outside = document.createElement("span");
	outside.textContent = "outside";
	document.body.append(host, outside);
	await nextFrame(dom);

	const color = (element: Element) => window.getComputedStyle(element).color;
	expect(color(document.getElementById("assigned")!)).toBe("rgb(1, 2, 3)");
	expect(color(document.getElementById("unassigned")!)).not.toBe(
		"rgb(1, 2, 3)",
	);
	expect(color(root.getElementById("inner")!)).not.toBe("rgb(1, 2, 3)");
	expect(color(outside)).not.toBe("rgb(1, 2, 3)");
	const output = terminal.getPlainText();
	expect(output).toContain("SLOTTED inner");
	expect(output).toContain("outside");

	dom.dispose();
});

test("::slotted() styles what reaches its slot through another slot", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 10}).transport,
	});
	const {document} = dom;
	document.body.innerHTML = "<div id=outer><ul class=on></ul></div>";
	const list = document.querySelector("ul")!;
	const outer = document.getElementById("outer")!.attachShadow({mode: "open"});
	outer.innerHTML =
		"<style>::slotted(ul) { padding-top: 1px }</style>" +
		"<section><slot class=a></slot></section>";
	const inner = outer.querySelector("section")!.attachShadow({mode: "open"});
	inner.innerHTML =
		"<style>::slotted(:not([slot])) { display: grid; " +
		"padding-top: 5px } .open ::slotted(.on) { order: 3 } " +
		"slot.a::slotted(ul) { order: 7 }</style><div><slot></slot></div>";
	const read = () => {
		const style = dom.window.getComputedStyle(list);
		return `${style.display} ${style.paddingTop} ${style.order}`;
	};
	const steps: Array<[() => void, string]> = [
		// The outer tree's padding wins, and its slot's class is its own.
		[() => {}, "grid 1px 0"],
		[() => inner.querySelector("div")!.className = "open", "grid 1px 3"],
		[() => list.className = "", "grid 1px 0"],
		[() => inner.querySelector("slot")!.className = "a", "grid 1px 7"],
	];
	for (const [change, expected] of steps) {
		change();
		expect(read()).toBe(expected);
		await nextFrame(dom);
		expect(read()).toBe(expected);
	}
	dom.dispose();
});

test("rules from nested trees win from the outside in, and important ones from the inside out", () => {
	const dom = new TermDOM();
	const {document, window} = dom;
	document.body.innerHTML = "<div id=outer><p></p></div>";
	const slotted = document.querySelector("p")!;
	const style = (property: string, order: number, important = "") =>
		`{ order: ${order}; ${property}: ${order}px ${important} }`;
	slotted.attachShadow({mode: "open"}).innerHTML =
		`<style>:host(p:not(.x))${style("top", 1, "!important")}</style>`;
	const outer = document.getElementById("outer")!.attachShadow({mode: "open"});
	outer.innerHTML =
		`<style>::slotted(p)${style("top", 3, "!important")}</style>` +
		"<section><slot></slot></section>";
	const inner = outer.querySelector("section")!.attachShadow({mode: "open"});
	inner.innerHTML =
		`<style>::slotted(p:not(.x))${style("top", 2, "!important")}</style>` +
		"<slot></slot>";
	const computed = window.getComputedStyle(slotted);
	expect(computed.order).toBe("3");
	expect(computed.top).toBe("1px");
	dom.dispose();
});

test("a class above a slot restyles what is slotted into it", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 10}).transport,
	});
	const {document, window} = dom;
	document.body.innerHTML = "<div id=host><p></p></div>";
	const slotted = document.querySelector("p")!;
	const root = document.getElementById("host")!.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>.open ::slotted(p) { order: 3 }</style><div><slot></slot></div>";
	await nextFrame(dom);
	expect(window.getComputedStyle(slotted).order).toBe("0");
	root.querySelector("div")!.className = "open";
	expect(window.getComputedStyle(slotted).order).toBe("3");
	dom.dispose();
});

test("::slotted() reaches the slots of a closed shadow root", () => {
	const dom = new TermDOM();
	const {document, window} = dom;
	const host = document.createElement("div");
	host.innerHTML = "<b>bold</b>";
	const root = host.attachShadow({mode: "closed"});
	root.innerHTML = "<style>::slotted(b) { color: rgb(1, 2, 3) }</style><slot></slot>";
	document.body.append(host);

	expect(window.getComputedStyle(host.firstElementChild!).color).toBe(
		"rgb(1, 2, 3)",
	);

	dom.dispose();
});

test("what comes before ::slotted() describes the slot", () => {
	const dom = new TermDOM();
	const {document, window} = dom;
	const host = document.createElement("div");
	host.innerHTML = "<i slot=a>a</i><i slot=b>b</i>";
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>.wrap > slot[name=a]::slotted(i) { color: rgb(1, 2, 3) }</style><div class=wrap><slot name=a></slot></div><slot name=b></slot>";
	document.body.append(host);

	const [a, b] = host.children;
	expect(window.getComputedStyle(a).color).toBe("rgb(1, 2, 3)");
	expect(window.getComputedStyle(b).color).not.toBe("rgb(1, 2, 3)");

	dom.dispose();
});

test("an element restyles when it is assigned to a slot that ::slotted() styles, and when it leaves", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	host.innerHTML = "<span slot=other>word</span>";
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>slot[name=loud]::slotted(*) { text-transform: uppercase }</style><slot name=loud></slot><slot name=other></slot>";
	document.body.append(host);
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("word");

	host.firstElementChild!.setAttribute("slot", "loud");
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("WORD");

	host.firstElementChild!.setAttribute("slot", "other");
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("word");

	dom.dispose();
});

test("a change to the slot or to the slotted element restyles what ::slotted() selects", async () => {
	const terminal = new MockProcess({rows: 6, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("div");
	host.innerHTML = "<span>word</span>";
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>slot.loud::slotted(.on) { text-transform: uppercase }</style><slot></slot>";
	document.body.append(host);
	const span = host.firstElementChild!;
	const slot = root.querySelector("slot")!;
	await nextFrame(dom);

	span.className = "on";
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("word");

	slot.className = "loud";
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("WORD");

	span.className = "";
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("word");

	span.className = "on";
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("WORD");

	slot.className = "";
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("word");

	dom.dispose();
});

test("the page's own rules and hints win over ::slotted() and :host rules, whatever their specificity", () => {
	const dom = new TermDOM();
	const {document, window} = dom;
	const style = document.createElement("style");
	style.textContent = "span { color: rgb(9, 9, 9) } div { color: rgb(8, 8, 8) }";
	document.head.append(style);
	const host = document.createElement("div");
	host.setAttribute("align", "right");
	host.innerHTML = "<span class=x>slotted</span>";
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>:host(div) { color: rgb(1, 1, 1); text-align: left } ::slotted(span.x) { color: rgb(2, 2, 2); font-weight: bold }</style><slot></slot>";
	document.body.append(host);

	const span = host.firstElementChild!;
	expect(window.getComputedStyle(host).color).toBe("rgb(8, 8, 8)");
	expect(window.getComputedStyle(host).textAlign).toBe("-webkit-right");
	expect(window.getComputedStyle(span).color).toBe("rgb(9, 9, 9)");
	expect(window.getComputedStyle(span).fontWeight).toBe("700");

	dom.dispose();
});

test("getComputedStyle() for ::slotted() or ::part() is empty, as those name other elements", () => {
	const dom = new TermDOM();
	const {document, window} = dom;
	const host = document.createElement("div");
	host.innerHTML = "<span>slotted</span>";
	host.attachShadow({
		mode: "open",
	}).innerHTML = "<style>::slotted(span) { color: rgb(1, 2, 3) }</style><slot></slot>";
	document.body.append(host);

	expect(window.getComputedStyle(host, "::slotted(span)").length).toBe(0);
	expect(window.getComputedStyle(host, "::part(label)").length).toBe(0);
	expect(window.getComputedStyle(host).length).toBeGreaterThan(0);

	dom.dispose();
});

test("an important ::slotted() declaration wins over the page's important ones, inline ones too", () => {
	const dom = new TermDOM();
	const {document, window} = dom;
	const style = document.createElement("style");
	style.textContent = "#s { color: rgb(9, 9, 9) !important }";
	document.head.append(style);
	const host = document.createElement("div");
	host.innerHTML = `<span id=s style="color: rgb(8, 8, 8) !important">slotted</span>`;
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>::slotted(span) { color: rgb(2, 2, 2) !important }</style><slot></slot>";
	document.body.append(host);

	expect(window.getComputedStyle(host.firstElementChild!).color).toBe(
		"rgb(2, 2, 2)",
	);

	dom.dispose();
});

// Input internals as a UA shadow tree: the UA shadow tree painter's content model
// is real (UA-hidden) DOM in the symbol slot, styled by a real scoped
// stylesheet -- while staying exactly as closed as a browser input's own
// internals.

test("input internals are a UA shadow tree, closed to authors", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const input = document.createElement("input");
	input.value = "typed";
	document.body.appendChild(input);
	await nextFrame(dom);

	expect(terminal.getPlainText()).toContain("typed");
	// The UA tree never leaks: no author-visible root, and attachShadow on
	// an input keeps throwing exactly as the spec demands for form controls.
	expect(input.shadowRoot).toBeNull();
	expect(() => input.attachShadow({mode: "open"})).toThrow();

	dom.dispose();
});

test("a focused text field keeps its placeholder style and takes no outline", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const input = document.createElement("input");
	input.setAttribute("placeholder", "hint");
	document.body.appendChild(input);
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);

	expect(cellAt(0, 0).getFgColor()).toBe(0x808080);
	expect(cellAt(0, 0).isUnderline()).toBeFalsy();

	input.focus();
	await nextFrame(dom);
	expect(cellAt(0, 0).getFgColor()).toBe(0x808080);
	for (const col of [0, 5, 19]) {
		expect(cellAt(0, col).isUnderline()).toBeFalsy();
		expect(cellAt(0, col).isOverline()).toBeFalsy();
	}

	dom.dispose();
});

test("::placeholder is author-styleable and cascades over the UA gray", async () => {
	// input::placeholder resolves onto the UA tree's [part="placeholder"]
	// span. Author rules beat the UA sheet by cascade ORIGIN, not
	// specificity -- the UA attribute selector would otherwise outrank
	// every plain author selector.
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML = "<style>input::placeholder { color: #ff0000 }</style>";
	const input = document.createElement("input");
	input.setAttribute("placeholder", "hint");
	document.body.appendChild(input);
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	// The author color wins; a blurred field carries no chrome of its own.
	expect(cellAt(0, 0).getFgColor()).toBe(0xff0000);
	expect(cellAt(0, 0).isUnderline()).toBeFalsy();

	dom.dispose();
});

test("::selection colors replace the inverse-video default", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	document.head.innerHTML = "<style>input::selection { background-color: #0000ff; color: #ffffff }</style>";
	const input = document.createElement("input");
	document.body.appendChild(input);
	input.focus();
	await nextFrame(dom);
	(terminal.stdin as any).emit("data", Buffer.from("abc"));
	await inputDispatched();
	await nextFrame(dom);
	// Shift+Left selects "c".
	(terminal.stdin as any).emit("data", Buffer.from("\x1b[1;2D"));
	await inputDispatched();
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	expect(cellAt(0, 2).isInverse()).toBeFalsy();
	expect(cellAt(0, 2).getBgColor()).toBe(0x0000ff);
	expect(cellAt(0, 2).getFgColor()).toBe(0xffffff);

	dom.dispose();
});

// The UA document stylesheet: the engine's own html.css. The architectural
// rule it enforces: NO painter emits a terminal attribute that didn't come
// from a computed style -- even the selection's inverse video is declared,
// as the system-color pair every browser's UA sheet uses.

test("the selection default is a real UA rule, visible through getComputedStyle", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const input = document.createElement("input");
	document.body.appendChild(input);
	await nextFrame(dom);

	// The declared pair is the CSS spelling of "swap fg/bg": deleting this
	// rule would leave selections unpainted, which is the point -- the rule
	// is load-bearing, not decorative. A script reads the colors they name.
	const declaration = dom.window.getComputedStyle(input, "::selection");
	const probe = document.createElement("i");
	probe.style.cssText = "background-color:Highlight;color:HighlightText";
	document.body.append(probe);
	const named = dom.window.getComputedStyle(probe);
	expect(declaration.backgroundColor).toBe(named.backgroundColor);
	expect(declaration.color).toBe(named.color);

	dom.dispose();
});

test("selection still paints inverse via the UA rule's system colors", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const input = document.createElement("input");
	document.body.appendChild(input);
	input.focus();
	await nextFrame(dom);
	(terminal.stdin as any).emit("data", Buffer.from("abc"));
	await inputDispatched();
	await nextFrame(dom);
	(terminal.stdin as any).emit("data", Buffer.from("\x1b[1;2D"));
	await inputDispatched();
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	expect(cellAt(0, 2).isInverse()).toBeTruthy();

	dom.dispose();
});

test("an outline on a textarea repaints its border in the outline color", async () => {
	const terminal = new MockProcess({rows: 6, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.setAttribute("rows", "1");
	document.body.appendChild(textarea);
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	expect(cellAt(0, 0).getChars()).toBe("┌");
	textarea.focus();
	await nextFrame(dom);
	expect(cellAt(0, 0).getFgColor()).not.toBe(0x5fafff);

	textarea.style.outline = "1px solid #5fafff";
	await nextFrame(dom);
	expect(cellAt(0, 0).getFgColor()).toBe(0x5fafff);
	expect(cellAt(2, 0).getFgColor()).toBe(0x5fafff);
	expect(cellAt(2, 0).isUnderline()).toBeFalsy();

	dom.dispose();
});

test("an outline on a text field lines both edges in the outline color", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const input = document.createElement("input");
	input.setAttribute("placeholder", "hint");
	input.style.outline = "1px solid #5fafff";
	document.body.appendChild(input);
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	expect(cellAt(0, 19).isUnderline()).toBeTruthy();
	expect(cellAt(0, 19).isOverline()).toBeTruthy();
	expect(cellAt(0, 19).getFgColor()).toBe(0x5fafff);
	// The placeholder's explicit gray wins over the outline's color.
	expect(cellAt(0, 0).getFgColor()).toBe(0x808080);
	expect(cellAt(0, 0).isOverline()).toBeTruthy();

	dom.dispose();
});

test("border color resolves through CSS: border-color, then currentColor, then default", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML = `
		<div id="a" style="border: 1px solid; border-color: #0000ff">x</div>
		<div id="b" style="border: 1px solid; color: #ff0000">x</div>
		<div id="c" style="border: 1px solid">x</div>
	`;
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	// Explicit border-color wins.
	expect(cellAt(0, 0).getFgColor()).toBe(0x0000ff);
	// No border-color: currentColor, the element's own color.
	expect(cellAt(3, 0).getFgColor()).toBe(0xff0000);
	// Nothing authored: the terminal's DEFAULT foreground -- never a
	// hardcoded white, which would break on light themes.
	expect(cellAt(6, 0).isFgDefault()).toBeTruthy();

	dom.dispose();
});

test("an inline-block host measures its shadow content, not its light children", async () => {
	// Inline-block measurement used to read element.firstChild -- the LIGHT
	// tree -- so any inline-block shadow host measured zero and vanished.
	const terminal = new MockProcess({rows: 4, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const host = document.createElement("span");
	host.style.display = "inline-block";
	host.textContent = "LIGHT-IGNORED";
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>b { font-weight: bold }</style><b>WIDE-SHADOW-CONTENT</b>";
	document.body.appendChild(host);
	await nextFrame(dom);

	expect(terminal.getPlainText()).toContain("WIDE-SHADOW-CONTENT");
	expect(host.getBoundingClientRect().width).toBe("WIDE-SHADOW-CONTENT".length);

	dom.dispose();
});

test("::part() styles an exposed shadow part from the document, per spec", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;

	const style = document.createElement("style");
	style.textContent = "my-card::part(title) { font-weight: bold; color: rgb(9, 8, 7); }";
	document.head.appendChild(style);

	const Base = window.HTMLElement as unknown as typeof HTMLElement;

	class Card extends Base {
		connectedCallback(): void {
			const root = this.attachShadow({mode: "open"});
			const title = document.createElement("span");
			title.setAttribute("part", "title");
			title.textContent = "Heading";
			const body = document.createElement("span");
			body.setAttribute("part", "body");
			body.textContent = "text";
			root.append(title, body);
		}
	}

	window.customElements.define("my-card", Card);

	const card = document.createElement("my-card");
	document.body.appendChild(card);
	await nextFrame(dom);

	const root = (card as unknown as {shadowRoot: ShadowRoot}).shadowRoot;
	const title = root.querySelector('[part="title"]')!;
	const body = root.querySelector('[part="body"]')!;
	// The rule reaches the exposed part -- and only that part.
	expect(window.getComputedStyle(title).fontWeight).toBe("700");
	expect(window.getComputedStyle(title).color).toBe("rgb(9, 8, 7)");
	expect(window.getComputedStyle(body).fontWeight).not.toBe("700");

	dom.dispose();
});

test("moveBefore into a shadow tree re-roots the moved subtree", async () => {
	const dom = new TermDOM({
		transport: new MockProcess().transport,
		html: "<!DOCTYPE html><html><body><div id=host></div><p id=moved><b id=inner>x</b></p></body></html>",
	});
	const document = dom.window.document;
	const host = document.getElementById("host")!;
	const moved = document.getElementById("moved")!;
	const inner = document.getElementById("inner")!;
	type Movable = {moveBefore(node: Node, child: Node | null): void};
	const shadow = host.attachShadow({mode: "open"}) as ShadowRoot & Movable;
	const body = document.body as HTMLElement & Movable;
	const iterator = document.createNodeIterator(inner);

	shadow.moveBefore(moved, null);
	expect(moved.getRootNode()).toBe(shadow);
	expect(inner.getRootNode()).toBe(shadow);
	expect(moved.isConnected).toBe(true);

	inner.append(document.createElement("i"));
	expect(iterator.nextNode()).toBe(inner);
	expect(iterator.nextNode()).toBe(inner.firstChild);

	body.moveBefore(moved, null);
	expect(moved.getRootNode()).toBe(document);
	expect(inner.getRootNode()).toBe(document);
	await nextFrame(dom);
});

test("focus() on a host whose shadow root delegates focus lands on the delegate", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document} = dom;
	document.body.innerHTML = "<div id=\"host\"><div id=\"light\" tabindex=\"0\">light</div></div><div id=\"plain\"></div>";
	const host = document.getElementById("host")!;
	const root = host.attachShadow({mode: "open", delegatesFocus: true});
	root.innerHTML = "<span>label</span><slot></slot><input id=\"first\"><input id=\"second\" autofocus>";
	await nextFrame(dom);

	host.focus();
	expect(root.activeElement).toBe(root.getElementById("second"));
	expect(document.activeElement).toBe(host);

	root.getElementById("first")!.focus();
	host.focus();
	expect(root.activeElement).toBe(root.getElementById("first"));

	const empty = document.getElementById("plain")!;
	empty.attachShadow({
		mode: "open",
		delegatesFocus: true,
	}).innerHTML = "<span>nothing</span>";
	empty.setAttribute("tabindex", "0");
	(root.activeElement as HTMLElement).blur();
	expect(document.activeElement).toBe(document.body);
	empty.focus();
	expect(document.activeElement).toBe(document.body);
	dom.dispose();
});

test("blur on a host that delegates focus unfocuses what it delegated to", () => {
	const window = createWindow("<!doctype html><div id=\"host\"></div>") as any;
	const {document} = window;
	const host = document.getElementById("host");
	const shadow = host.attachShadow({mode: "open", delegatesFocus: true});
	shadow.innerHTML = "<button id=\"inner\">go</button>";
	host.focus();
	expect(shadow.activeElement).toBe(shadow.getElementById("inner"));
	host.blur();
	expect(shadow.activeElement).toBe(null);
	expect(document.activeElement).toBe(document.body);
});

const collect = await findCollector();

// A removed host's shadow tree is garbage like any other subtree.
(collect === null ? test.skip : test)(
	"a removed host's shadow tree is collected",
	async () => {
		const terminal = new MockProcess({rows: 6, cols: 40});
		const dom = new TermDOM({transport: terminal.transport});
		await nextFrame(dom);
		// In a function of its own: what an async function holds across an
		// await, it holds until it returns.
		const mountAndRemove = async (): Promise<Array<WeakRef<object>>> => {
			const host = dom.document.createElement("div");
			dom.document.body.append(host);
			const shadow = host.attachShadow({mode: "open"});
			shadow.innerHTML = "<style>p { color: red }</style><p>mail</p>";
			await nextFrame(dom);
			host.remove();
			await nextFrame(dom);
			// Whether a value was collected is only seen through a weak
			// reference, which is the thing under test.
			// eslint-disable-next-line no-restricted-globals
			return [new WeakRef(shadow)];
		};
		const mounts: Array<Array<WeakRef<object>>> = [];
		for (let i = 0; i < COLLECTED_MOUNTS; i++) {
			mounts.push(await mountAndRemove());
		}
		const held = await countHeld(mounts, async () => {
			await new Promise((resolve) => setTimeout(resolve, 0));
			collect!();
		});
		expect(held).toBeLessThanOrEqual(COLLECTED_SURVIVORS);
		dom.dispose();
	},
);

// Letting a removed root go must not lose it: the host can come back.
test("a host added back keeps its shadow tree's styles", async () => {
	const terminal = new MockProcess({rows: 6, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const host = dom.document.createElement("div");
	dom.document.body.append(host);
	const shadow = host.attachShadow({mode: "open"});
	shadow.innerHTML = "<style>p { display: none }</style><p>hidden</p><b>shown</b>";
	await nextFrame(dom);
	host.remove();
	await nextFrame(dom);
	dom.document.body.append(host);
	await nextFrame(dom);
	const text = terminal.getVisibleText();
	expect(text).toContain("shown");
	expect(text).not.toContain("hidden");
	dom.dispose();
});

test("a declarative shadow root takes its slot assignment from shadowrootslotassignment", () => {
	const dom = new TermDOM();
	const {document} = dom;
	const div = document.createElement("div");
	div.setHTMLUnsafe(
		"<p id=a><template shadowrootmode=open shadowrootserializable shadowrootclonable shadowrootslotassignment=MANUAL></template></p>" +
		"<p id=b><template shadowrootmode=open shadowrootslotassignment=bogus></template></p>",
	);
	const [a, b] = div.children;
	expect(a.shadowRoot!.slotAssignment).toBe("manual");
	expect(b.shadowRoot!.slotAssignment).toBe("named");
	expect(a.getHTML({serializableShadowRoots: true})).toBe(
		'<template shadowrootmode="open" shadowrootserializable="" shadowrootslotassignment="manual" shadowrootclonable=""></template>',
	);
	const template = document.createElement("template") as
		HTMLTemplateElement & {shadowRootSlotAssignment: string};
	expect(template.shadowRootSlotAssignment).toBe("named");
	template.shadowRootSlotAssignment = "manual";
	expect(template.getAttribute("shadowrootslotassignment")).toBe("manual");
	expect(template.shadowRootSlotAssignment).toBe("manual");

	dom.dispose();
});

test("a shadow root out of the document has no style sheets", () => {
	const dom = new TermDOM();
	const {document} = dom;
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>p { color: red }</style>";
	const style = root.querySelector("style")!;
	expect(root.styleSheets.length).toBe(0);
	expect(style.sheet).toBe(null);
	document.body.append(host);
	expect(root.styleSheets.length).toBe(1);
	const sheet = style.sheet!;
	expect(sheet.ownerNode).toBe(style);
	host.remove();
	expect(sheet.ownerNode).toBe(null);
	expect(document.implementation.createHTMLDocument("").getSelection())
		.toBe(null);

	dom.dispose();
});

test("declarative shadow trees do not start the parser's depth limit over", async () => {
	const proc = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({
		transport: proc.transport,
		html:
			("<div><template shadowrootmode=open>" + "<div>".repeat(500)).repeat(12) +
			"<p>end</p>",
	});
	await nextFrame(dom);
	let depth = 0;
	let node: Node | null = dom.document.body;
	while (node !== null) {
		const element = node as Element;
		node = element.shadowRoot?.firstChild ?? element.firstElementChild;
		depth++;
	}
	expect(depth).toBeLessThan(600);
	await dom.dispose();
});

// Tab panels as a tab widget slots them: the wrapper shows the one panel
// whose slot attribute names its slot, and each panel shows its editor,
// which lays its own content out in a shadow root of its own.
async function tabPanels(): Promise<{
	dom: TermDOM;
	wrapper: Element;
	panels: HTMLElement[];
	editors: ShadowRoot[];
}> {
	const proc = new MockProcess({cols: 60, rows: 20});
	const dom = new TermDOM({transport: proc.transport});
	const {document} = dom;
	document.body.innerHTML =
		'<div id="wrapper"><div slot="active"></div><div></div></div>';
	const wrapper = document.getElementById("wrapper")!;
	wrapper.attachShadow({mode: "open"}).innerHTML =
		'<slot name="active"></slot>';
	const panels = [...wrapper.children] as HTMLElement[];
	const editors: ShadowRoot[] = [];
	for (const panel of panels) {
		panel.attachShadow({mode: "open"}).innerHTML = "<slot></slot>";
		const editor = document.createElement("div");
		panel.append(editor);
		const root = editor.attachShadow({mode: "open"});
		root.innerHTML = `
			<div class="scroller" style="display:flex; overflow:auto; height:5px">
				<div style="display:flex; position:sticky; left:0">1</div>
				<div class="content"><div>line</div></div>
			</div>`;
		editors.push(root);
	}
	await nextFrame(dom);
	return {dom, wrapper, panels, editors};
}

// What an editor does on its own timer: lines added, and a scroller with
// a sticky gutter built anew.
async function rebuildEditor(dom: TermDOM, editor: ShadowRoot): Promise<void> {
	const {document} = dom;
	const content = editor.querySelector(".content")!;
	const line = document.createElement("div");
	line.textContent = "added";
	content.append(line);
	const scroller = document.createElement("div");
	scroller.className = "rebuilt";
	scroller.style.cssText = "display:flex; overflow:auto; height:3px";
	scroller.innerHTML =
		'<div style="display:flex; position:sticky; top:0; left:0">1</div>' +
		"<div><div>a</div><div>b</div><div>c</div><div>d</div></div>";
	content.append(scroller);
	await nextFrame(dom);
}

function expectNoBoxes(panel: HTMLElement, editor: ShadowRoot): void {
	expect(panel.getClientRects().length).toBe(0);
	for (const element of editor.querySelectorAll("*")) {
		expect(element.scrollHeight).toBe(0);
		expect(element.scrollWidth).toBe(0);
		expect(element.getClientRects().length).toBe(0);
	}
}

test("a panel no slot takes any more holds no boxes, and its editor goes on changing without breaking a frame", async () => {
	const {dom, panels, editors} = await tabPanels();
	panels[0].removeAttribute("slot");
	panels[1].setAttribute("slot", "active");
	await nextFrame(dom);
	await rebuildEditor(dom, editors[0]);
	expectNoBoxes(panels[0], editors[0]);
	dom.document.documentElement.scrollTop = 1;
	await nextFrame(dom);
	expect(dom.document.documentElement.scrollHeight).toBeGreaterThan(0);
	expect(panels[1].getClientRects().length).toBe(1);
	await dom.dispose();
});

test("a renamed slot lets go of the children it took", async () => {
	const {dom, wrapper, panels, editors} = await tabPanels();
	wrapper.shadowRoot!.querySelector("slot")!.name = "other";
	await nextFrame(dom);
	await rebuildEditor(dom, editors[0]);
	expectNoBoxes(panels[0], editors[0]);
	panels[1].slot = "other";
	await nextFrame(dom);
	expect(panels[1].getClientRects().length).toBe(1);
	await dom.dispose();
});

test("a slot assigned by hand lets go of what it drops and lays out what it takes", async () => {
	const proc = new MockProcess({cols: 60, rows: 20});
	const dom = new TermDOM({transport: proc.transport});
	const {document} = dom;
	document.body.innerHTML = "<div><p>first</p><p>second</p></div>";
	const host = document.querySelector("div")!;
	host.attachShadow({mode: "open", slotAssignment: "manual"}).innerHTML =
		"<slot></slot>";
	const slot = host.shadowRoot!.querySelector("slot")!;
	const [first, second] = document.querySelectorAll("p");
	slot.assign(first);
	await nextFrame(dom);
	expect(first.getClientRects().length).toBe(1);
	slot.assign(second);
	await nextFrame(dom);
	first.append(document.createElement("div"));
	await nextFrame(dom);
	expect(first.getClientRects().length).toBe(0);
	expect(first.scrollHeight).toBe(0);
	expect(second.getBoundingClientRect().height).toBe(1);
	await dom.dispose();
});

test("an element that becomes a shadow host after layout lets go of its children's boxes", async () => {
	const proc = new MockProcess({cols: 60, rows: 20});
	const dom = new TermDOM({transport: proc.transport});
	const {document} = dom;
	document.body.innerHTML =
		'<div id="host"><div style="overflow:auto; height:2px"><p>a</p></div></div>';
	await nextFrame(dom);
	const host = document.getElementById("host")!;
	host.attachShadow({mode: "open"}).innerHTML = '<slot name="none"></slot>';
	await nextFrame(dom);
	const scroller = host.firstElementChild!;
	scroller.append(document.createElement("p"));
	await nextFrame(dom);
	expect(scroller.getClientRects().length).toBe(0);
	expect(scroller.scrollHeight).toBe(0);
	await dom.dispose();
});

test("a CodeMirror editor in a tab panel no slot takes goes on editing without breaking measurement", async () => {
	const proc = new MockProcess({cols: 105, rows: 49});
	const dom = new TermDOM({
		transport: proc.transport,
		cellSize: {width: 8, height: 16},
	});
	const uninstall = installGlobals(dom);
	try {
		const {EditorView, lineNumbers} = await import("@codemirror/view");
		const {EditorState} = await import("@codemirror/state");
		const {document} = dom;
		document.body.innerHTML =
			'<div id="wrapper"><div slot="active"></div><div></div></div>';
		const wrapper = document.getElementById("wrapper")!;
		wrapper.attachShadow({mode: "open"}).innerHTML =
			'<div style="overflow:auto; height:300px"><slot name="active"></slot></div>';
		const panels = [...wrapper.children] as HTMLElement[];
		const views = panels.map((panel) => {
			panel.attachShadow({mode: "open"}).innerHTML = "<slot></slot>";
			const host = document.createElement("div");
			panel.append(host);
			const root = host.attachShadow({mode: "open"});
			const parent = document.createElement("div");
			root.append(parent);
			return new EditorView({
				state: EditorState.create({
					doc: Array.from({length: 30}, (_, i) => `line ${i}`).join("\n"),
					extensions: [lineNumbers()],
				}),
				parent,
				root,
			});
		});
		await nextFrame(dom);
		panels[0].removeAttribute("slot");
		panels[1].slot = "active";
		await nextFrame(dom);
		views[0].dispatch({changes: {from: 0, insert: "x\n".repeat(40)}});
		for (let frame = 0; frame < 4; frame++) {
			await new Promise((resolve) => setTimeout(resolve, 20));
			await nextFrame(dom);
		}
		for (const element of views[0].dom.querySelectorAll("*")) {
			expect(element.scrollHeight).toBe(0);
		}
		expect(panels[0].getClientRects().length).toBe(0);
		expect(views[1].scrollDOM.scrollHeight).toBeGreaterThan(0);
		for (const view of views) {
			view.destroy();
		}
	} finally {
		uninstall();
	}
	await dom.dispose();
});

test("a UA ::before reaches a shadow tree built before the first frame", async () => {
	const terminal = new MockProcess({cols: 30, rows: 3});
	const dom = new TermDOM({transport: terminal.transport});
	const document = dom.document;
	document.body.innerHTML = "<x-card id=c></x-card><button>light</button>";
	document.getElementById("c")!.attachShadow({mode: "open"}).innerHTML =
		"<button>inner</button>";
	dom.attach();
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("[ inner ][ light ]");
	dom.dispose();
});

test("a host moved out and back restyles what its shadow tree holds", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	document.head.innerHTML = "<style>div:focus { color: rgb(255, 0, 0); }</style>";
	const host = document.createElement("div");
	host.tabIndex = 0;
	host.attachShadow({mode: "open"}).innerHTML = "<span id=s>in</span>";
	document.body.append(host);
	await nextFrame(dom);
	host.focus();
	await nextFrame(dom);
	const span = host.shadowRoot!.getElementById("s")!;
	expect(dom.window.getComputedStyle(span).color).toBe("rgb(255, 0, 0)");
	// Removal takes the focus, and the span inherits from a host that has
	// none, though nothing but the host was restyled.
	host.remove();
	document.body.append(host);
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(span).color).not.toBe("rgb(255, 0, 0)");
	dom.dispose();
});

test("a summary and an inside list item in a shadow tree built before the first frame have their markers", async () => {
	const terminal = new MockProcess({cols: 30, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const document = dom.document;
	document.body.innerHTML = "<x-card id=c></x-card>";
	document.getElementById("c")!.attachShadow({mode: "open"}).innerHTML =
		"<details><summary>more</summary></details>" +
		"<ul><li style='list-style-position: inside'>item</li></ul>";
	dom.attach();
	await nextFrame(dom);
	const screen = terminal.getScreenContents();
	expect(screen).toContain("▸ more");
	expect(screen).toContain("• item");
	dom.dispose();
});

test("an inline child removed from a host leaves the box its slot is in", async () => {
	for (const html of [
		"<details open><summary>more</summary><span id=gone>gone</span>kept</details>",
		"<x-card id=c><span id=gone>gone</span><span>kept</span></x-card>",
	]) {
		const terminal = new MockProcess({cols: 30, rows: 4});
		const dom = new TermDOM({transport: terminal.transport});
		const document = dom.document;
		document.body.innerHTML = html;
		document
			.getElementById("c")
			?.attachShadow({mode: "open"})
			.setHTMLUnsafe("<div><slot></slot></div>");
		dom.attach();
		await nextFrame(dom);
		expect(terminal.getScreenContents()).toContain("gonekept");
		document.getElementById("gone")!.remove();
		await nextFrame(dom);
		expect(terminal.getScreenContents()).not.toContain("gone");
		dom.dispose();
	}
});

test("a class above a slot in a shadow tree restyles what the slot was given", async () => {
	const terminal = new MockProcess({cols: 30, rows: 3});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML = "<x-card id=c><span id=light>light</span></x-card>";
	const root = document.getElementById("c")!.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>.on { color: rgb(255, 0, 0) }</style>" +
		"<div id=wrap><section><slot></slot></section></div>";
	await nextFrame(dom);
	const light = document.getElementById("light")!;
	expect(window.getComputedStyle(light).color).toBe("rgb(255, 255, 255)");
	root.getElementById("wrap")!.className = "on";
	await nextFrame(dom);
	expect(window.getComputedStyle(light).color).toBe("rgb(255, 0, 0)");
	expect(terminal.getStaticANSI()).toContain("38;2;255;0;0mlight");
	dom.dispose();
});

for (
	const [name, change] of [
		["removed", (root: ShadowRoot) => root.querySelector("slot")!.remove()],
		[
			"removed in a subtree",
			(root: ShadowRoot) => root.getElementById("wrap")!.remove(),
		],
		[
			"removed from a subtree that then leaves",
			(root: ShadowRoot) => {
				const wrap = root.getElementById("wrap")!;
				root.querySelector("slot")!.remove();
				wrap.remove();
			},
		],
		[
			"renamed",
			(root: ShadowRoot) => {
				root.querySelector("slot")!.name = "other";
			},
		],
	] as const
) {
	test(`a slot ${name} restyles what it was given, and again when it is back`, async () => {
		const terminal = new MockProcess({cols: 30, rows: 3});
		const dom = new TermDOM({transport: terminal.transport});
		const {document, window} = dom;
		document.body.innerHTML =
			"<x-card id=c><span id=light slot=s>light</span></x-card>";
		const root = document.getElementById("c")!.attachShadow({mode: "open"});
		const markup =
			"<style>::slotted(span) { font-weight: bold } section { color: rgb(255, 0, 0) }</style>" +
			"<div id=wrap><section><slot name=s></slot></section></div>";
		root.innerHTML = markup;
		await nextFrame(dom);
		const light = document.getElementById("light")!;
		expect(window.getComputedStyle(light).fontWeight).toBe("700");
		expect(window.getComputedStyle(light).color).toBe("rgb(255, 0, 0)");
		change(root);
		await nextFrame(dom);
		expect(window.getComputedStyle(light).fontWeight).not.toBe("700");
		expect(window.getComputedStyle(light).color).not.toBe("rgb(255, 0, 0)");
		expect(terminal.getScreenContents()).not.toContain("light");
		const template = document.createElement("div");
		template.innerHTML = "<section><slot name=s></slot></section>";
		root.append(template);
		await nextFrame(dom);
		expect(window.getComputedStyle(light).fontWeight).toBe("700");
		expect(window.getComputedStyle(light).color).toBe("rgb(255, 0, 0)");
		expect(terminal.getScreenContents()).toContain("light");
		dom.dispose();
	});
}

// An inline that starts or stops holding a block splits the line of the flex
// or grid item it is in, however deep.
for (const display of ["flex", "grid"]) {
	for (const [change, markup, apply] of [
		[
			"a block ::before goes",
			"<span id=h class=x>a</span>",
			(host) => {
				host.className = "";
			},
		],
		[
			"a block ::before comes",
			"<span id=h>a</span>",
			(host) => {
				host.className = "x";
			},
		],
		[
			"a shadow root hides a block",
			"<span id=h><div>blk</div>a</span>",
			(host) => {
				host.attachShadow({mode: "open"}).innerHTML = "s";
			},
		],
		[
			"a shadow root brings a block",
			"<span id=h>a</span>",
			(host) => {
				host.attachShadow({mode: "open"}).innerHTML = "<div>blk</div>s";
			},
		],
	] as Array<[string, string, (host: HTMLElement) => void]>) {
		test(`in a ${display} item's inline, ${change}`, async () => {
			const show = async (when: "before" | "after") => {
				const terminal = new MockProcess({cols: 30, rows: 8});
				const dom = new TermDOM({
					transport: terminal.transport,
					html: `<style>.x::before { content: "BLK"; display: block }</style>
						<div style="display: ${display}"><u><b>${markup}</b></u><i>u</i></div>
						<p>z</p>`,
				});
				const host = dom.document.getElementById("h")!;
				if (when === "before") {
					apply(host);
				}
				await nextFrame(dom);
				if (when === "after") {
					apply(host);
					await nextFrame(dom);
				}
				const screen = terminal.getScreenContents();
				await dom.dispose();
				return screen;
			};
			expect(await show("after")).toBe(await show("before"));
		});
	}
}

test("a float or positioned box in a shadow root is placed after the text before its host", async () => {
	const {document} = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
		html: `<div id="floats">alpha beta gamma delta epsilon zeta eta theta iota
				kappa lambda mu nu <span></span></div>
			<div id="placed">a <span></span> b <span></span></div>`,
	});
	const top = (element: Element) => element.getBoundingClientRect().top;
	const last = document.querySelector("#floats span")!;
	last.attachShadow({mode: "open"}).innerHTML =
		"<i style='float: right'>FLT</i>end";
	const float = last.shadowRoot!.querySelector("i")!;
	expect(top(float)).toBe(top(last));
	expect(top(float)).toBeGreaterThan(0);
	for (const host of document.querySelectorAll("#placed span")) {
		host.attachShadow({mode: "open"}).innerHTML =
			"<i style='position: absolute'>^</i>host";
		const mark = host.shadowRoot!.querySelector("i")!;
		expect(mark.getBoundingClientRect().left)
			.toBe(host.getBoundingClientRect().left);
	}
});

test("a shared ::slotted() rule applies only in the tree whose slot takes the element", async () => {
	const {document, window} = new TermDOM({
		transport: new MockProcess({cols: 60, rows: 30}).transport,
	});
	const sheet = new window.CSSStyleSheet();
	sheet.replaceSync(
		`
		.on ::slotted(b) { color: rgb(1, 0, 0) }
		b { color: rgb(2, 0, 0) }
	`,
	);
	const mount = (parent: Node, name: string) => {
		const host = document.createElement("div");
		host.innerHTML = "<b>slotted</b>";
		parent.appendChild(host);
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [sheet];
		root.innerHTML = `<p class="${name}"><slot></slot></p><b>own</b>`;
		return {slotted: host.firstElementChild!, root};
	};
	const color = (element: Element) =>
		window.getComputedStyle(element).color;
	const on = mount(document.body, "on");
	const off = mount(document.body, "off");
	// Its slotted element is in one tree with the rule, and in a slot of
	// another.
	const inner = mount(off.root, "off");
	expect(color(on.slotted)).toBe("rgb(1, 0, 0)");
	expect(color(off.slotted)).not.toBe("rgb(1, 0, 0)");
	expect(color(inner.slotted)).toBe("rgb(2, 0, 0)");
	expect(color(on.root.querySelector("b")!)).toBe("rgb(2, 0, 0)");
	inner.root.querySelector("p")!.className = "on";
	off.root.querySelector("p")!.className = "on";
	expect(color(off.slotted)).toBe("rgb(1, 0, 0)");
	expect(color(inner.slotted)).toBe("rgb(2, 0, 0)");
});
