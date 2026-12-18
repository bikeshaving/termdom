/**
 * Rules a compound can match more than one way, where one way has none
 * of the keys the others do. The sibling index named such a compound by
 * the keys written in it, and an element matching the way without them
 * was not restyled when its siblings or its children changed.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

test(":is(.c, :first-child) with no class restyles when a sibling comes before it", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML =
		"<style>:is(.c, :first-child) { background-color: rgb(255, 0, 0) }</style>";
	dom.document.body.innerHTML = "<div><b>b</b><i>i</i></div>";
	await dom.attach();
	await nextFrame(dom);
	const b = dom.document.querySelector("b")!;
	const read = (): string => dom.window.getComputedStyle(b).backgroundColor;
	expect(read()).toBe("rgb(255, 0, 0)");
	b.before(dom.document.createElement("s"));
	expect(read()).toBe("rgba(0, 0, 0, 0)");
	await nextFrame(dom);
	await dom.dispose();
});

test(":where(.c, :empty) ~ .a restyles when the empty one is filled", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML =
		"<style>:where(.c, :empty) ~ .a { background-color: rgb(255, 0, 0) }</style>";
	dom.document.body.innerHTML = "<div><p></p><span class=a>a</span></div>";
	await dom.attach();
	await nextFrame(dom);
	const a = dom.document.querySelector(".a")!;
	const read = (): string => dom.window.getComputedStyle(a).backgroundColor;
	expect(read()).toBe("rgb(255, 0, 0)");
	dom.document.querySelector("p")!.append(dom.document.createElement("s"));
	expect(read()).toBe("rgba(0, 0, 0, 0)");
	await nextFrame(dom);
	await dom.dispose();
});

test("a state on a compound with alternatives reaches from each way and to each", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML = `<style>
		.a:is(.b, #x):focus .s { background-color: rgb(255, 0, 0) }
		:nth-child(1 of .a):focus + :is(.b, i) { color: rgb(0, 0, 255) }
	</style>`;
	dom.document.body.innerHTML = `
		<div class=a tabindex=0><s class=s>one</s></div>
		<div class="a b" tabindex=0><s class=s>two</s></div>
		<div class=a id=x tabindex=0><s class=s>three</s></div>
		<i>after</i>`;
	await dom.attach();
	await nextFrame(dom);
	const boxes = [...dom.document.querySelectorAll<HTMLElement>("div")];
	const read = (): string[] =>
		[...dom.document.querySelectorAll(".s")].map((each) =>
			dom.window.getComputedStyle(each).backgroundColor);
	const clear = "rgba(0, 0, 0, 0)";
	const red = "rgb(255, 0, 0)";
	boxes[0].focus();
	expect(read()).toEqual([clear, clear, clear]);
	expect(dom.window.getComputedStyle(boxes[1]).color).toBe("rgb(0, 0, 255)");
	await nextFrame(dom);
	boxes[1].focus();
	expect(read()).toEqual([clear, red, clear]);
	expect(dom.window.getComputedStyle(boxes[1]).color).not.toBe(
		"rgb(0, 0, 255)",
	);
	await nextFrame(dom);
	boxes[2].focus();
	expect(read()).toEqual([clear, clear, red]);
	await nextFrame(dom);
	await dom.dispose();
});

test(":is(:host, .b):focus reaches from an element that is no host", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.body.innerHTML = "<x-card></x-card>";
	const root = dom.document
		.querySelector("x-card")!
		.attachShadow({mode: "open"});
	root.innerHTML = `<style>
		:is(:host, .b):focus .s { background-color: rgb(255, 0, 0) }
		:is(:host, .b):focus + i { color: rgb(0, 0, 255) }
	</style><div class=b tabindex=0><s class=s>s</s></div><i>i</i>`;
	await dom.attach();
	await nextFrame(dom);
	const s = root.querySelector(".s")!;
	const i = root.querySelector("i")!;
	expect(dom.window.getComputedStyle(s).backgroundColor).toBe(
		"rgba(0, 0, 0, 0)",
	);
	root.querySelector<HTMLElement>(".b")!.focus();
	expect(dom.window.getComputedStyle(s).backgroundColor).toBe("rgb(255, 0, 0)");
	expect(dom.window.getComputedStyle(i).color).toBe("rgb(0, 0, 255)");
	await nextFrame(dom);
	await dom.dispose();
});

test(":is(:host, .b):focus in a document sheet reaches from the class", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML = `<style>
		:is(:host, .b):focus .s { background-color: rgb(255, 0, 0) }
		:is(:host, .b):hover .s { color: rgb(0, 0, 255) }
	</style>`;
	dom.document.body.innerHTML =
		"<div class=b tabindex=0><p><s class=s>s</s></p></div>";
	await dom.attach();
	await nextFrame(dom);
	const s = dom.document.querySelector(".s")!;
	expect(dom.window.getComputedStyle(s).backgroundColor).toBe(
		"rgba(0, 0, 0, 0)",
	);
	dom.document.querySelector<HTMLElement>(".b")!.focus();
	expect(dom.window.getComputedStyle(s).backgroundColor).toBe("rgb(255, 0, 0)");
	await nextFrame(dom);
	await dom.dispose();
});

test("a :has() in an of-list is anchored by the siblings counted", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML =
		"<style>.a:nth-child(1 of :has(.x)) { background-color: rgb(255, 0, 0) }</style>";
	dom.document.body.innerHTML =
		"<div><p><s>s</s></p><p class=a><s class=x>x</s></p></div>";
	await dom.attach();
	await nextFrame(dom);
	const a = dom.document.querySelector(".a")!;
	const read = (): string => dom.window.getComputedStyle(a).backgroundColor;
	expect(read()).toBe("rgb(255, 0, 0)");
	dom.document.querySelector("s")!.className = "x";
	expect(read()).toBe("rgba(0, 0, 0, 0)");
	await nextFrame(dom);
	await dom.dispose();
});

test("a :has() in an :is() before a sibling combinator styles the later sibling", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML =
		"<style>:is(:has(.x), .k) ~ .c { background-color: rgb(255, 0, 0) }</style>";
	dom.document.body.innerHTML =
		"<div><p><s>s</s></p><i class=c>c</i></div>";
	await dom.attach();
	await nextFrame(dom);
	const c = dom.document.querySelector(".c")!;
	const read = (): string => dom.window.getComputedStyle(c).backgroundColor;
	expect(read()).toBe("rgba(0, 0, 0, 0)");
	dom.document.querySelector("s")!.className = "x";
	expect(read()).toBe("rgb(255, 0, 0)");
	await nextFrame(dom);
	await dom.dispose();
});

test("a child waiting to be matched again is not put back by its parent's restyle", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML = `<style>
		:first-child { border-bottom-color: rgb(3, 0, 0) }
		:is(.b, :last-child) { text-decoration-color: rgb(7, 0, 0) }
	</style>`;
	dom.document.body.innerHTML =
		"<div id=outer><span class=b></span><div id=last></div></div>";
	await dom.attach();
	const outer = dom.document.getElementById("outer")!;
	const last = dom.document.getElementById("last")!;
	const read = (): string =>
		dom.window.getComputedStyle(last).textDecorationColor;
	expect(read()).toBe("rgb(7, 0, 0)");
	// The move makes the parent a first child again and gives the child a
	// sibling after it, in one batch.
	const moved = dom.document.createElement("span");
	moved.className = "b";
	outer.before(moved);
	read();
	outer.append(moved);
	expect(read()).not.toBe("rgb(7, 0, 0)");
	await nextFrame(dom);
	await dom.dispose();
});
