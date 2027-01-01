/**
 * CSS transitions: started by style change events, read back through
 * getComputedStyle mid-flight, reported through the four transition events,
 * and painted through the frame the tick schedules.
 *
 * `steps(1, jump-both)` is the timing function of choice here: its output is
 * 1/2 for any input strictly between the endpoints, so a mid-flight read has
 * one deterministic answer however long the frame took to arrive.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getCurrentTransitionValue} from "../src/internal/cssvalues.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

function attached(html: string): {
	terminal: MockProcess;
	dom: TermDOM;
	document: TermDOM["document"];
	window: TermDOM["window"];
} {
	const terminal = new MockProcess();
	const dom = new TermDOM({transport: terminal.transport, html});
	return {terminal, dom, document: dom.document, window: dom.window};
}

test("transition events fire in order with their payloads", async () => {
	const {dom, document, window} = attached(
		"<style>#box { width: 10px; height: 1px; transition: width 0.05s linear; }</style><div id='box'></div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	const events: Array<[string, string, number, boolean, boolean]> = [];
	for (const type of [
		"transitionrun",
		"transitionstart",
		"transitionend",
		"transitioncancel",
	]) {
		box.addEventListener(type, (event) => {
			const e = event as unknown as {
				propertyName: string;
				elapsedTime: number;
				bubbles: boolean;
				isTrusted: boolean;
			};
			events.push([
				type,
				e.propertyName,
				e.elapsedTime,
				e.bubbles,
				e.isTrusted,
			]);
		});
	}
	box.style.width = "20px";
	await new Promise<void>((resolve) =>
		box.addEventListener("transitionend", () => resolve()),
	);
	expect(events).toEqual([
		["transitionrun", "width", 0, true, true],
		["transitionstart", "width", 0, true, true],
		["transitionend", "width", 0.05, true, true],
	]);
	expect(window.getComputedStyle(box).width).toBe("20px");
	await dom.dispose();
});

test("getComputedStyle answers the interpolated value mid-transition", async () => {
	const {dom, document, window} = attached(
		"<style>#box { width: 10px; height: 1px; color: rgb(0, 0, 0); " +
		"transition: width 100s steps(1, jump-both), color 100s steps(1, jump-both); }" +
		"</style><div id='box'>x</div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	box.style.width = "20px";
	box.style.color = "rgb(255, 255, 255)";
	await nextFrame(dom);
	const style = window.getComputedStyle(box);
	expect(style.width).toBe("15px");
	expect(style.color).toBe("rgb(128, 128, 128)");
	await dom.dispose();
});

test("a non-interpolable property flips at the midpoint", async () => {
	const {dom, document, window} = attached(
		"<style>#box { text-align: left; height: 1px; " +
		"transition: text-align 100s steps(1, jump-both); }" +
		"</style><div id='box'>x</div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	box.style.textAlign = "center";
	await nextFrame(dom);
	// Eased progress stands at 1/2, and the flip lands on the target side.
	expect(window.getComputedStyle(box).textAlign).toBe("center");
	await dom.dispose();
});

test("a pseudo-element transitions, and its events name it", async () => {
	const {dom, document, window} = attached(
		"<style>" +
		"#host::before { content: 'x'; color: rgb(0, 0, 0); " +
		"transition: color 100s steps(1, jump-both); }" +
		"#host.hot::before { color: rgb(255, 0, 255); }" +
		"</style><div id='host'>host</div>",
	);
	await nextFrame(dom);
	const host = document.getElementById("host")!;
	const started = new Promise<{propertyName: string; pseudoElement: string}>(
		(resolve) =>
			host.addEventListener("transitionstart", (event) =>
				resolve(
					event as unknown as {propertyName: string; pseudoElement: string},
				),
			),
	);
	host.className = "hot";
	const event = await started;
	expect(event.propertyName).toBe("color");
	expect(event.pseudoElement).toBe("::before");
	await nextFrame(dom);
	expect(window.getComputedStyle(host, "::before").color).toBe(
		"rgb(128, 0, 128)",
	);
	await dom.dispose();
});

test("removing the transition declaration cancels mid-flight", async () => {
	const {dom, document} = attached(
		"<style>" +
		"#box { width: 10px; height: 1px; }" +
		"#box.eased { transition: width 100s linear; }" +
		"</style><div id='box' class='eased'></div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	const canceled = new Promise<{propertyName: string}>((resolve) =>
		box.addEventListener("transitioncancel", (event) =>
			resolve(event as unknown as {propertyName: string}),
		),
	);
	box.style.width = "20px";
	await new Promise<void>((resolve) =>
		box.addEventListener("transitionstart", () => resolve()),
	);
	box.classList.remove("eased");
	await nextFrame(dom);
	expect((await canceled).propertyName).toBe("width");
	await dom.dispose();
});

test("removing the element cancels its transitions", async () => {
	const {dom, document} = attached(
		"<style>#box { width: 10px; height: 1px; transition: width 100s linear; }" +
		"</style><div id='box'></div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	const canceled = new Promise<{propertyName: string}>((resolve) =>
		box.addEventListener("transitioncancel", (event) =>
			resolve(event as unknown as {propertyName: string}),
		),
	);
	box.style.width = "20px";
	await new Promise<void>((resolve) =>
		box.addEventListener("transitionstart", () => resolve()),
	);
	box.remove();
	expect((await canceled).propertyName).toBe("width");
	await dom.dispose();
});

test("retargeting mid-flight cancels and starts over from here", async () => {
	const {dom, document, window} = attached(
		"<style>#box { width: 10px; height: 1px; " +
		"transition: width 100s steps(1, jump-both); }" +
		"</style><div id='box'></div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	const events: string[] = [];
	for (const type of ["transitionrun", "transitioncancel"]) {
		box.addEventListener(type, () => events.push(type));
	}
	box.style.width = "30px";
	await nextFrame(dom);
	// Standing at 20px; the new target starts a fresh transition from here.
	box.style.width = "60px";
	await nextFrame(dom);
	expect(events).toEqual([
		"transitionrun",
		"transitioncancel",
		"transitionrun",
	]);
	// Midway from 20px to 60px.
	expect(window.getComputedStyle(box).width).toBe("40px");
	await dom.dispose();
});

test("the transition longhands serialize from the shorthand", async () => {
	const {dom, document, window} = attached(
		"<style>#box { transition: left 2s ease-in 0.5s, color 1s; }" +
		"</style><div id='box'></div>",
	);
	await nextFrame(dom);
	const style = window.getComputedStyle(document.getElementById("box")!);
	expect(style.transitionProperty).toBe("left, color");
	expect(style.transitionDuration).toBe("2s, 1s");
	expect(style.transitionDelay).toBe("0.5s, 0s");
	expect(style.transitionTimingFunction).toBe("ease-in, ease");
	await dom.dispose();
});

test("a delayed transition holds its start value, then runs", async () => {
	const {dom, document, window} = attached(
		"<style>#box { width: 10px; height: 1px; " +
		"transition: width 0.05s steps(1, jump-both) 0.5s; }" +
		"</style><div id='box'></div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	const types: string[] = [];
	for (const type of ["transitionrun", "transitionstart", "transitionend"]) {
		box.addEventListener(type, () => types.push(type));
	}
	box.style.width = "20px";
	await nextFrame(dom);
	// Inside the delay: transitionrun has fired, transitionstart has not,
	// and the value still reads as where it started.
	expect(types).toEqual(["transitionrun"]);
	expect(window.getComputedStyle(box).width).toBe("10px");
	await new Promise<void>((resolve) =>
		box.addEventListener("transitionend", () => resolve()),
	);
	expect(types).toEqual(["transitionrun", "transitionstart", "transitionend"]);
	expect(window.getComputedStyle(box).width).toBe("20px");
	await dom.dispose();
});

test("the painter draws the interpolated color", async () => {
	const {terminal, dom, document} = attached(
		"<style>#box { color: rgb(0, 0, 0); height: 1px; " +
		"transition: color 100s steps(1, jump-both); }" +
		"</style><div id='box'>mid</div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	box.style.color = "rgb(255, 255, 255)";
	await nextFrame(dom);
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toMatch(/38;2;128;128;128/);
	await dom.dispose();
});

test("a transition declared and retargeted in one event still runs", async () => {
	const {dom, document} = attached("<div id='box' style='height: 1px'></div>");
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	const {window} = dom;
	// The read is what makes a before-change value: nothing transitions
	// from a value nothing ever computed.
	expect(window.getComputedStyle(box).color).toBe("rgb(255, 255, 255)");
	const started = new Promise<{propertyName: string}>((resolve) =>
		box.addEventListener("transitionstart", (event) =>
			resolve(event as unknown as {propertyName: string}),
		),
	);
	box.style.color = "rgb(0, 128, 0)";
	box.style.transition = "color 0.05s";
	expect((await started).propertyName).toBe("color");
	await dom.dispose();
});

test("a linear() stop list eases by its stops", async () => {
	const {dom, document, window} = attached(
		"<style>#box { color: rgb(0, 0, 0); height: 1px; " +
		"transition: color 100s linear(0.25 0% 50%, 1 100%); }" +
		"</style><div id='box'>x</div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	box.style.color = "rgb(200, 200, 200)";
	await nextFrame(dom);
	// The flat opening segment holds the eased output at 0.25 through the
	// first half, so a read at any early progress lands on channel 50.
	expect(window.getComputedStyle(box).color).toBe("rgb(50, 50, 50)");
	await dom.dispose();
});

test("a class that brings its own transition transitions from the old style", async () => {
	const {dom, document, window} = attached(
		"<style>#other { transition: width 1s; } " +
		"#box { color: rgb(0, 0, 0); } " +
		"#box.on { color: rgb(255, 255, 255); " +
		"transition: color 100s steps(1, jump-both); }</style>" +
		"<div id='other'></div><div id='box'>x</div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	box.className = "on";
	await nextFrame(dom);
	expect(window.getComputedStyle(box).color).toBe("rgb(128, 128, 128)");
	await dom.dispose();
});

test("a style attribute's transition runs in every engine that reads its text", async () => {
	for (let engine = 0; engine < 2; engine++) {
		const {dom, document, window} = attached(
			"<style>#box { width: 10px; height: 1px } #box.wide { width: 20px }</style>" +
			"<div id='box' style='transition: width 100s steps(1, jump-both)'></div>",
		);
		await nextFrame(dom);
		const box = document.getElementById("box")!;
		box.classList.add("wide");
		await nextFrame(dom);
		expect(window.getComputedStyle(box).width).toBe("15px");
		await dom.dispose();
	}
});

test("a custom property keeps its case in the transition list", async () => {
	const {dom, document, window} = attached(
		"<style>@property --Foo { syntax: '<number>'; inherits: false; " +
		"initial-value: 0 } " +
		"#box { --Foo: 0; transition: --Foo 100s steps(1, jump-both); }" +
		"</style><div id='box'></div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	expect(window.getComputedStyle(box).transitionProperty).toBe("--Foo");
	box.style.setProperty("--Foo", "10");
	await nextFrame(dom);
	expect(window.getComputedStyle(box).getPropertyValue("--Foo")).toBe("5");
	await dom.dispose();
});

test("only the properties a transition names, with time to run, transition", async () => {
	const {dom, document, window} = attached(
		"<style>div { width: 10px; height: 1px; color: rgb(0, 0, 0) } " +
		"div.on { width: 20px; color: rgb(255, 255, 255) } " +
		"#zero { transition: width 0s } " +
		"#box { transition: width 100s steps(1, jump-both) }</style>" +
		"<div id='plain'></div><div id='zero'></div><div id='box'></div>" +
		"<div style='transition: opacity 1s'></div>",
	);
	await nextFrame(dom);
	const runs: string[] = [];
	document.addEventListener("transitionrun", (event) => {
		const target = event.target as unknown as {id: string};
		runs.push(`${target.id} ${(event as any).propertyName}`);
	});
	for (const id of ["plain", "zero", "box"]) {
		document.getElementById(id)!.className = "on";
	}
	await nextFrame(dom);
	const style = (id: string) =>
		window.getComputedStyle(document.getElementById(id)!);
	expect(style("plain").width).toBe("20px");
	expect(style("zero").width).toBe("20px");
	expect(style("box").width).toBe("15px");
	expect(style("box").color).toBe("rgb(255, 255, 255)");
	expect(runs).toEqual(["box width"]);
	await dom.dispose();
});

test("a stylesheet's first transition transitions from the style before it", async () => {
	const {dom, document, window} = attached(
		"<style id='sheet'>#box { color: rgb(0, 0, 0) }</style>" +
		"<div id='box'>x</div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	expect(window.getComputedStyle(box).color).toBe("rgb(0, 0, 0)");
	document.getElementById("sheet")!.textContent =
		"#box { color: rgb(255, 255, 255); " +
		"transition: color 100s steps(1, jump-both) }";
	await nextFrame(dom);
	expect(window.getComputedStyle(box).color).toBe("rgb(128, 128, 128)");
	await dom.dispose();
});

test("two stylesheet changes in a row keep the style before both", async () => {
	const {dom, document, window} = attached(
		"<style>p { transition: opacity 1s } #box { color: rgb(0, 0, 0) }" +
		"</style><div id='box'>x</div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	expect(window.getComputedStyle(box).color).toBe("rgb(0, 0, 0)");
	const first = new window.CSSStyleSheet();
	first.replaceSync(".other { color: green }");
	const second = new window.CSSStyleSheet();
	second.replaceSync(
		"#box { color: rgb(255, 255, 255); " +
			"transition: color 100s steps(1, jump-both) }",
	);
	document.adoptedStyleSheets = [first];
	document.adoptedStyleSheets = [first, second];
	await nextFrame(dom);
	expect(window.getComputedStyle(box).color).toBe("rgb(128, 128, 128)");
	await dom.dispose();
});

test("a pseudo-element's first transition transitions from the style before it", async () => {
	const {dom, document, window} = attached(
		"<style>#box::before { content: 'b'; color: rgb(0, 0, 0) } " +
		"#box.on::before { color: rgb(255, 255, 255); " +
		"transition: color 100s steps(1, jump-both) }</style>" +
		"<div id='box'>x</div>",
	);
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	expect(window.getComputedStyle(box, "::before").color).toBe("rgb(0, 0, 0)");
	box.className = "on";
	await nextFrame(dom);
	expect(window.getComputedStyle(box, "::before").color).toBe(
		"rgb(128, 128, 128)",
	);
	await dom.dispose();
});

test("an element under one whose inherited color is transitioning reads and paints each frame's color", async () => {
	const {dom, document, window} = attached(
		"<style>#parent { color: rgb(0, 0, 0); transition: color 0.4s linear; }" +
		"#parent i::before { content: \"b\"; }</style>" +
		"<div id='parent'><span id='child'>x</span><i>i</i></div>",
	);
	await nextFrame(dom);
	const parent = document.getElementById("parent")!;
	const child = document.getElementById("child")!;
	parent.style.color = "rgb(255, 255, 255)";
	const seen = new Set<string>();
	for (let frame = 0; frame < 4; frame++) {
		await new Promise((resolve) => setTimeout(resolve, 60));
		await nextFrame(dom);
		const color = window.getComputedStyle(parent).color;
		seen.add(color);
		expect(window.getComputedStyle(child).color).toBe(color);
	}
	expect(seen.size).toBeGreaterThan(1);
	await dom.dispose();
});

// The gaps are long on purpose: the transition ends between two frames,
// as it does on a slow machine, and what inherited the moving color must
// then read where it ended.
test("an element under one whose inherited color finished transitioning between frames reads where it ended", async () => {
	const {dom, document, window} = attached(
		"<style>#parent { color: rgb(0, 0, 0); transition: color 0.4s linear; }" +
		"#parent i::before { content: \"b\"; }</style>" +
		"<div id='parent'><span id='child'>x</span><i>i</i></div>",
	);
	await nextFrame(dom);
	const parent = document.getElementById("parent")!;
	const child = document.getElementById("child")!;
	parent.style.color = "rgb(255, 255, 255)";
	for (const gap of [150, 450, 150]) {
		await new Promise((resolve) => setTimeout(resolve, gap));
		await nextFrame(dom);
		expect(window.getComputedStyle(child).color)
			.toBe(window.getComputedStyle(parent).color);
	}
	expect(window.getComputedStyle(parent).color).toBe("rgb(255, 255, 255)");
	expect(window.getComputedStyle(child).color).toBe("rgb(255, 255, 255)");
	await dom.dispose();
});

test("a custom property is worked out once while something else transitions", async () => {
	// Each doubles the one before, so without a memo this never ends.
	const doubled = Array.from({length: 40}, (_, index) =>
		`--v${index + 1}: var(--v${index}) var(--v${index});`).join("");
	const {dom, document, window} = attached(
		`<style>
		#moving { opacity: 0; transition: opacity 5s linear; }
		#moving.on { opacity: 1; }
		#read { --v0: ; ${doubled} }
	</style><i id="moving">x</i><p id="read"><b>x</b></p>`,
	);
	const moving = document.getElementById("moving")!;
	expect(window.getComputedStyle(moving).opacity).toBe("0");
	moving.className = "on";
	expect(Number(window.getComputedStyle(moving).opacity)).toBeLessThan(1);
	for (const element of document.querySelectorAll("#read, b")) {
		expect(window.getComputedStyle(element).getPropertyValue("--v40").trim())
			.toBe("");
	}
	dom.dispose();
});

test("a custom property in a transition ends at its own value", async () => {
	const {dom, document, window} = attached(
		`<style>
		@property --size { syntax: "<length>"; inherits: true; initial-value: 0px; }
		#box { --size: 10px; transition: --size 0.05s linear; }
		#box.on { --size: 20px; }
	</style><div id="box"><p>x</p></div>`,
	);
	const box = document.getElementById("box")!;
	const child = document.querySelector("p")!;
	const read = (element: Element) =>
		window.getComputedStyle(element).getPropertyValue("--size").trim();
	expect([read(box), read(child)]).toEqual(["10px", "10px"]);
	box.className = "on";
	for (let turn = 0; turn < 4; turn++) {
		expect(read(child)).toBe(read(box));
		await new Promise((resolve) => setTimeout(resolve, 30));
	}
	expect([read(box), read(child)]).toEqual(["20px", "20px"]);
	dom.dispose();
});

test("a fade from transparent keeps the other color's channels", () => {
	expect(
		getCurrentTransitionValue(
			{
				from: "rgba(0, 0, 0, 0)",
				to: "rgb(255, 0, 0)",
				start: 0,
				delay: 0,
				duration: 100,
				easing: (input: number) => input,
			} as never,
			50,
		),
	).toBe("rgba(255, 0, 0, 0.5)");
});
