/**
 * Pages whose size is small but whose work used to grow with the square
 * of their siblings. Each size here took seconds before it was fixed.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame, stripControlCodes} from "./test-utils.ts";

test("an ordered list of thousands of items numbers the last one fast", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		`<div id="box" style="height:3px;overflow:auto"><ol>${"<li>x".repeat(10000)}</ol></div>`;
	const start = performance.now();
	await nextFrame(dom);
	dom.document.getElementById("box")!.scrollTop = 1e9;
	await nextFrame(dom);
	const text = stripControlCodes(terminal.getStaticANSI());
	expect(text).toContain("10000. x");
	expect(performance.now() - start).toBeLessThan(120000);
});

test("nested nth-child of lists over hundreds of siblings match fast", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML = `<style>
		:nth-child(2n+1 of :nth-child(2n+1 of :nth-child(2n+1 of div))) {
			color: red;
		}
		:nth-last-child(2n+1 of :nth-last-child(2n+1 of :nth-last-child(2n+1 of div))) {
			background-color: blue;
		}
	</style>`;
	document.body.innerHTML = `<section>${"<div>x</div>".repeat(300)}</section>`;
	const start = performance.now();
	await nextFrame(dom);
	const divs = document.querySelectorAll("section > div");
	const red = (n: number) => dom.window.getComputedStyle(divs[n]).color;
	const blue =
		(n: number) => dom.window.getComputedStyle(divs[n]).backgroundColor;
	expect(red(296)).toBe(red(0));
	expect(red(8)).toBe(red(0));
	expect(red(4)).not.toBe(red(0));
	expect(red(1)).not.toBe(red(0));
	expect(blue(299)).toBe(blue(291));
	expect(blue(298)).not.toBe(blue(299));
	expect(
		document.querySelectorAll(
			"section > :nth-child(2n+1 of :nth-child(2n+1 of :nth-child(2n+1 of div)))",
		).length,
	).toBe(38);
	expect(performance.now() - start).toBeLessThan(10000);
});

test("counters over thousands of siblings count the last one fast", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML =
		"<style>p{counter-increment:a}p::before{content:counters(a,'.')}</style>";
	document.body.innerHTML =
		`<div id="box" style="height:3px;overflow:auto">${"<p>a</p>".repeat(10000)}</div>`;
	const start = performance.now();
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	box.scrollTop = 1e9;
	await nextFrame(dom);
	expect(stripControlCodes(terminal.getStaticANSI())).toContain("10000a");
	box.appendChild(document.createElement("p"));
	box.scrollTop = 1e9;
	await nextFrame(dom);
	expect(stripControlCodes(terminal.getStaticANSI())).toContain("10001");
	expect(performance.now() - start).toBeLessThan(90000);
});

test("hundreds of custom properties set on the root one at a time restyle the page once", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML = "<style>.item::before { content: '* ' } .item { color: var(--v799) }</style>";
	document.body.innerHTML = '<p class="item">x</p>'.repeat(1000);
	await nextFrame(dom);
	const start = performance.now();
	for (let i = 0; i < 800; i++) {
		document.documentElement.style.setProperty(
			`--v${i}`,
			i === 799 ? "red" : String(i),
		);
	}
	const last = document.querySelectorAll(".item")[999];
	expect(dom.window.getComputedStyle(last).color).toBe("rgb(255, 0, 0)");
	expect(dom.window.getComputedStyle(last, "::before").content).toBe("\"* \"");
	expect(performance.now() - start).toBeLessThan(500);
	dom.dispose();
});

test("sanitizing the ids off thousands of elements is fast", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const div = dom.document.createElement("div") as any;
	const start = performance.now();
	div.setHTML("<p id=x>x</p>".repeat(10000));
	expect(div.childNodes.length).toBe(10000);
	expect(div.querySelector("[id]")).toBe(null);
	expect(performance.now() - start).toBeLessThan(5000);
});
