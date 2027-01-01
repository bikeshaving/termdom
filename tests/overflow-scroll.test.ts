/**
 * Element scrollers: a box with overflow auto or scroll clips to its own
 * rows and moves its content by its scrollTop/scrollLeft -- whole cells,
 * clamped to the content's laid-out extent -- with the wheel, hit-testing
 * and scrollIntoView all reading the same offsets.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {_} from "../src/internal/slots.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

function makeScrollerApp(options?: {
	boxHeight?: number;
	lines?: number;
	rows?: number;
}): {terminal: MockProcess; dom: TermDOM; box: HTMLElement} {
	const {boxHeight = 3, lines = 8, rows = 10} = options ?? {};
	const terminal = new MockProcess({cols: 20, rows});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const box = document.createElement("div");
	box.id = "box";
	box.style.height = `${boxHeight}px`;
	box.style.overflow = "auto";
	for (let i = 0; i < lines; i++) {
		const line = document.createElement("div");
		line.id = `line-${i}`;
		line.textContent = `row ${i}`;
		box.appendChild(line);
	}
	document.body.appendChild(box);
	return {terminal, dom, box: box as HTMLElement};
}

/** Feed terminal input (a mouse report) and let the transport deliver it. */
function send(terminal: MockProcess, data: string): Promise<void> {
	terminal.stdin.simulateResponse(data);
	return new Promise((resolve) => setTimeout(resolve, 0));
}

test("scrollHeight reports the content's extent, clientHeight the box", async () => {
	const {dom, box} = makeScrollerApp();
	await nextFrame(dom);
	expect(box.clientHeight).toBe(3);
	expect(box.scrollHeight).toBe(8);
	dom.dispose();
});

test("a box whose content fits reports its client size as the extent", async () => {
	const {dom, box} = makeScrollerApp({boxHeight: 8, lines: 4});
	await nextFrame(dom);
	expect(box.clientHeight).toBe(8);
	expect(box.scrollHeight).toBe(8);
	dom.dispose();
});

test("scrollWidth reports child boxes wider than the scroller", async () => {
	const terminal = new MockProcess({cols: 20, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const box = dom.document.createElement("div");
	box.style.width = "6ch";
	box.style.overflow = "auto";
	const wide = dom.document.createElement("div");
	wide.style.width = "15ch";
	wide.style.height = "1px";
	box.appendChild(wide);
	dom.document.body.appendChild(box);
	await nextFrame(dom);
	expect(box.clientWidth).toBe(6);
	expect(box.scrollWidth).toBe(15);
	dom.dispose();
});

test("scrollTop writes round to whole rows and clamp to the extent", async () => {
	const {dom, box} = makeScrollerApp();
	await nextFrame(dom);

	box.scrollTop = 2.6;
	expect(box.scrollTop).toBe(3);

	box.scrollTop = -4;
	expect(box.scrollTop).toBe(0);

	// 8 rows of content in a 3-row box: 5 rows of room.
	box.scrollTop = 99;
	expect(box.scrollTop).toBe(5);
	dom.dispose();
});

test("a box's padding is part of the port it scrolls in, not room to scroll", async () => {
	const {terminal, dom, box} = makeScrollerApp({boxHeight: 5, lines: 3});
	box.style.padding = "1px 0";
	await nextFrame(dom);
	expect(box.scrollHeight).toBe(box.clientHeight);
	box.scrollTop = 2;
	expect(box.scrollTop).toBe(0);
	await send(terminal, "\x1b[<65;2;3M");
	await nextFrame(dom);
	expect(box.scrollTop).toBe(0);
	for (let i = 3; i < 6; i++) {
		const line = dom.document.createElement("div");
		line.textContent = `row ${i}`;
		box.appendChild(line);
	}
	await nextFrame(dom);
	box.scrollTop = 99;
	expect(box.scrollTop).toBe(box.scrollHeight - box.clientHeight);
	expect(box.scrollTop).toBe(3);
	dom.dispose();
});

test("scrollTop pins to 0 on a box whose overflow is visible", async () => {
	const terminal = new MockProcess({cols: 20, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const box = dom.document.createElement("div");
	box.style.height = "2px";
	for (let i = 0; i < 5; i++) {
		const line = dom.document.createElement("div");
		line.textContent = `row ${i}`;
		box.appendChild(line);
	}
	dom.document.body.appendChild(box);
	await nextFrame(dom);
	box.scrollTop = 2;
	expect(box.scrollTop).toBe(0);
	dom.dispose();
});

test("a mutation that shrinks the content pulls the offset back", async () => {
	const {dom, box} = makeScrollerApp();
	await nextFrame(dom);

	box.scrollTop = 5;
	expect(box.scrollTop).toBe(5);

	// Down to 4 rows of content in a 3-row box: 1 row of room.
	while (box.children.length > 4) {
		box.removeChild(box.lastChild!);
	}
	await nextFrame(dom);
	expect(box.scrollTop).toBe(1);
	dom.dispose();
});

test("painted rows shift by scrollTop, clipped to the box", async () => {
	const {terminal, dom, box} = makeScrollerApp();
	await nextFrame(dom);
	expect(terminal.getPlainText()).toBe("row 0\nrow 1\nrow 2\n");

	box.scrollTop = 4;
	await nextFrame(dom);
	expect(terminal.getPlainText()).toBe("row 4\nrow 5\nrow 6\n");
	dom.dispose();
});

test("painted columns shift by scrollLeft", async () => {
	const terminal = new MockProcess({cols: 20, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const box = dom.document.createElement("div");
	box.style.width = "4ch";
	box.style.overflow = "auto";
	const wide = dom.document.createElement("div");
	wide.style.width = "8ch";
	wide.textContent = "abcdefgh";
	box.appendChild(wide);
	dom.document.body.appendChild(box);
	await nextFrame(dom);
	expect(terminal.getPlainText()).toBe("abcd\n");

	box.scrollLeft = 3;
	await nextFrame(dom);
	expect(terminal.getPlainText()).toBe("defg\n");
	dom.dispose();
});

test("elementFromPoint sees the row the scroll put there", async () => {
	const {dom, box} = makeScrollerApp();
	await nextFrame(dom);
	expect(dom.document.elementFromPoint(1, 1)?.id).toBe("line-1");

	box.scrollTop = 4;
	await nextFrame(dom);
	expect(dom.document.elementFromPoint(1, 1)?.id).toBe("line-5");
	dom.dispose();
});

test("elementFromPoint after scrolling finds a box that overflows an empty parent", async () => {
	const terminal = new MockProcess({cols: 20, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div id=box style='overflow:auto;height:3px;margin:0'>" +
		"<div style='height:6px'>spacer</div>" +
		"<div style='height:0'><div id=over style='height:4px'>over</div></div></div>";
	await nextFrame(dom);
	(dom.document.getElementById("box") as HTMLElement).scrollTop = 6;
	await nextFrame(dom);
	const over = dom.document.getElementById("over")!.getBoundingClientRect();
	expect(terminal.getPlainText().startsWith("over")).toBe(true);
	expect(dom.document.elementFromPoint(over.left + 1, over.top)?.id).toBe(
		"over",
	);
	dom.dispose();
});

test("a click after scrolling lands on the element shown there", async () => {
	const {terminal, dom, box} = makeScrollerApp();
	await nextFrame(dom);
	box.scrollTop = 4;
	await nextFrame(dom);

	let clicked: string | null = null;
	dom.document.addEventListener("click", (event) => {
		clicked = (event.target as Element).id;
	});
	// Press and release on the box's second visual row (screen row 2).
	await send(terminal, "\x1b[<0;2;2M");
	await send(terminal, "\x1b[<0;2;2m");
	expect(clicked).toBe("line-5");
	dom.dispose();
});

test("wheel scrolls the innermost scroller, then chains to the camera", async () => {
	// 8 scroller rows over enough document lines to give the camera room.
	const {terminal, dom, box} = makeScrollerApp({rows: 5, lines: 5});
	const {document} = dom;
	for (let i = 0; i < 10; i++) {
		const div = document.createElement("div");
		div.textContent = `below ${i}`;
		document.body.appendChild(div);
	}
	await nextFrame(dom);

	// A wheel tick is 3 rows. The scroller has 2 rows of room (5 lines in
	// 3), so the first tick exhausts it -- and the camera doesn't move.
	await send(terminal, "\x1b[<65;2;2M");
	await nextFrame(dom);
	expect(box.scrollTop).toBe(2);
	expect(dom.window.scrollY).toBe(0);

	// The next tick chains outward to the camera.
	await send(terminal, "\x1b[<65;2;2M");
	await nextFrame(dom);
	expect(box.scrollTop).toBe(2);
	expect(dom.window.scrollY).toBe(3);

	// The camera has scrolled the box off screen, so wheel up belongs to
	// the camera; once the box is back under the pointer, the wheel is its.
	await send(terminal, "\x1b[<64;2;1M");
	await nextFrame(dom);
	expect(dom.window.scrollY).toBe(0);
	await send(terminal, "\x1b[<64;2;2M");
	await nextFrame(dom);
	expect(box.scrollTop).toBe(0);
	expect(dom.window.scrollY).toBe(0);
	dom.dispose();
});

test("preventDefault on wheel keeps a scroller still", async () => {
	const {terminal, dom, box} = makeScrollerApp();
	await nextFrame(dom);
	dom.document.addEventListener(
		"wheel",
		(event) => event.preventDefault(),
		{passive: false},
	);
	await send(terminal, "\x1b[<65;2;2M");
	await nextFrame(dom);
	expect(box.scrollTop).toBe(0);
	dom.dispose();
});

function getLayout(dom: TermDOM): {solves: number} {
	return (_(dom) as unknown as {layout: {solves: number}}).layout;
}

test("a scrollTop write after a DOM change waits for a read to lay out", async () => {
	const {dom, box} = makeScrollerApp();
	await nextFrame(dom);
	const layout = getLayout(dom);

	box.removeChild(box.lastChild!);
	box.removeChild(box.lastChild!);
	const solves = layout.solves;
	box.scrollTop = 99;
	expect(layout.solves).toBe(solves);
	// Six rows of content in a three-row box.
	expect(box.scrollTop).toBe(3);
	expect(layout.solves).toBe(solves + 1);
	dom.dispose();
});

test("a scrollTop write after a DOM change lands at the next frame", async () => {
	const {dom, box} = makeScrollerApp();
	await nextFrame(dom);
	const layout = getLayout(dom);
	const seen: number[] = [];
	box.addEventListener("scroll", () => seen.push(box.scrollTop));

	const line = dom.document.createElement("div");
	line.textContent = "row 8";
	box.appendChild(line);
	const solves = layout.solves;
	box.scrollTop = 99;
	expect(layout.solves).toBe(solves);
	await nextFrame(dom);
	expect(layout.solves).toBe(solves + 1);
	expect(seen).toEqual([6]);
	expect(box.getBoundingClientRect().height).toBe(3);
	expect(box.scrollTop).toBe(6);
	dom.dispose();
});

test("writes before a layout clamp against it, and the last one lands", async () => {
	const {dom, box} = makeScrollerApp();
	await nextFrame(dom);
	const seen: number[] = [];
	box.addEventListener("scroll", () => seen.push(box.scrollTop));

	box.scrollTop = 4;
	box.scrollTop = 2;
	while (box.children.length > 4) {
		box.removeChild(box.lastChild!);
	}
	box.scrollTop = 99;
	expect(box.scrollTop).toBe(1);
	await nextFrame(dom);
	expect(seen).toEqual([1]);

	// Each write clamps to the offset the box has, so nothing scrolls.
	box.scrollTop = 1;
	box.scrollTop = 50;
	await nextFrame(dom);
	expect(box.scrollTop).toBe(1);
	expect(seen).toEqual([1]);

	// A write away and back scrolls, as two scrolls in one task do.
	box.scrollTop = 0;
	box.scrollTop = 1;
	await nextFrame(dom);
	expect(box.scrollTop).toBe(1);
	expect(seen).toEqual([1, 1]);
	dom.dispose();
});

test("a write on a box not laid out yet clamps once it is", async () => {
	const {dom, box} = makeScrollerApp();
	await nextFrame(dom);
	box.style.display = "none";
	box.scrollTop = 0;
	await nextFrame(dom);

	box.style.display = "";
	box.scrollTop = 99;
	expect(box.scrollTop).toBe(5);

	const fresh = dom.document.createElement("div");
	fresh.style.height = "2px";
	fresh.style.overflow = "auto";
	fresh.innerHTML = "<div>a</div><div>b</div><div>c</div>";
	dom.document.body.appendChild(fresh);
	fresh.scrollTop = 99;
	await nextFrame(dom);
	expect(fresh.scrollTop).toBe(1);
	dom.dispose();
});

test("scrollTo/scroll/scrollBy move a scroller in both their forms", async () => {
	const {dom, box} = makeScrollerApp();
	await nextFrame(dom);

	box.scrollTo(0, 2);
	expect(box.scrollTop).toBe(2);

	box.scrollTo({top: 1});
	expect(box.scrollTop).toBe(1);

	box.scroll(0, 3);
	expect(box.scrollTop).toBe(3);

	box.scrollBy(0, 1);
	expect(box.scrollTop).toBe(4);

	box.scrollBy({top: -2});
	expect(box.scrollTop).toBe(2);
	dom.dispose();
});

test("scrollIntoView scrolls ancestor scrollers, then the camera", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	// Padding above pushes the outer scroller past the first screen.
	for (let i = 0; i < 6; i++) {
		const div = document.createElement("div");
		div.textContent = `above ${i}`;
		document.body.appendChild(div);
	}
	const outer = document.createElement("div");
	outer.style.height = "3px";
	outer.style.overflow = "auto";
	const inner = document.createElement("div");
	inner.style.height = "2px";
	inner.style.overflow = "auto";
	let target: HTMLElement | null = null;
	for (let i = 0; i < 6; i++) {
		const line = document.createElement("div");
		line.id = `deep-${i}`;
		line.textContent = `deep ${i}`;
		inner.appendChild(line);
		if (i === 5) {
			target = line as HTMLElement;
		}
	}
	outer.appendChild(inner);
	const tail = document.createElement("div");
	tail.textContent = "tail";
	outer.appendChild(tail);
	document.body.appendChild(outer);
	await nextFrame(dom);

	target!.scrollIntoView();
	await nextFrame(dom);
	// The inner scroller reveals its last row, the outer reveals the
	// inner's bottom, and the camera reveals the outer's rows.
	expect(inner.scrollTop).toBe(4);
	expect(outer.scrollTop).toBe(0);
	const rect = target!.getBoundingClientRect();
	expect(rect.top).toBeGreaterThanOrEqual(0);
	expect(rect.bottom).toBeLessThanOrEqual(4);
	expect(terminal.getPlainText()).toContain("deep 5");
	dom.dispose();
});

// css-flexbox-1 §4.5 and css-grid-2 §6.6: a scroll container has no
// content-based minimum, so a flexible item fills its space and scrolls.
test("a scrolling flex or grid item takes its space, not its content's height", () => {
	const terminal = new MockProcess({cols: 20, rows: 24});
	const dom = new TermDOM({transport: terminal.transport});
	const content = '<div style="height:100px"></div>';
	dom.document.body.innerHTML =
		'<div style="display:flex;flex-direction:column;height:10px">' +
		`<div id="flex" style="flex:1;overflow:auto">${content}</div></div>` +
		'<div style="display:grid;grid-template-rows:1fr;height:10px">' +
		`<div id="grid" style="overflow:auto;border:1px solid">${content}</div>` +
		"</div>" +
		'<div style="display:grid;grid-template-rows:1fr;height:10px">' +
		`<div id="visible">${content}</div></div>`;
	const get = (id: string) => dom.document.getElementById(id)!;
	expect(get("flex").clientHeight).toBe(10);
	expect(get("flex").scrollHeight).toBe(100);
	expect((get("grid") as HTMLElement).offsetHeight).toBe(10);
	expect(get("grid").clientHeight).toBe(8);
	expect(get("visible").clientHeight).toBe(100);
	dom.dispose();
});

// css-overflow-3 §2.2: a scroll container's scrollable overflow takes in
// what overflows the boxes it holds, unless one of them clips it.
test("a scroll container scrolls over what overflows its children", () => {
	const terminal = new MockProcess({cols: 30, rows: 20});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		'<div id="full" style="height:10px;overflow:auto">' +
		'<div style="height:100%"><div style="height:50px"></div></div></div>' +
		'<div id="short" style="height:10px;overflow:auto">' +
		'<div style="height:5px"><div style="height:50px"></div></div></div>' +
		'<div id="clipped" style="height:10px;overflow:auto">' +
		'<div style="height:5px;overflow:hidden"><div style="height:50px"></div>' +
		"</div></div>" +
		'<div id="wide" style="width:10px;overflow:auto">' +
		'<div style="width:5px"><div style="width:40px;height:1px"></div></div>' +
		"</div>";
	const get = (id: string) => dom.document.getElementById(id)!;
	for (const id of ["full", "short"]) {
		get(id).scrollTop = 100;
		expect(get(id).scrollHeight).toBe(50);
		expect(get(id).scrollTop).toBe(40);
	}
	get("clipped").scrollTop = 100;
	expect(get("clipped").scrollHeight).toBe(10);
	expect(get("clipped").scrollTop).toBe(0);
	get("wide").scrollLeft = 100;
	expect(get("wide").scrollWidth).toBe(40);
	expect(get("wide").scrollLeft).toBe(30);
	dom.dispose();
});

// A scroller clips the boxes it contains: a relative one, whose
// containing block is its parent, but not an absolute one contained by a
// positioned box outside, nor a fixed one (css-overflow-3 §3).
test("a scroller clips a relative box, not one contained outside it", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"position: relative\"><div>HEADER</div>" +
		"<div id=\"s\" style=\"height: 3px; overflow: auto\"><div>one</div>" +
		"<div>two</div><div style=\"position: relative\">three</div>" +
		"<div>four</div><div>five</div><div>six</div>" +
		"<div style=\"position: absolute; top: 4px; left: 10px\">ABS</div>" +
		"<div style=\"position: fixed; top: 5px; left: 10px\">FIX</div>" +
		"</div></div>";
	await dom.attach();
	await nextFrame(dom);
	dom.document.getElementById("s")!.scrollTop = 3;
	await nextFrame(dom);
	const rows = terminal
		.getVisibleText()
		.split("\n")
		.map((row) => row.trimEnd());
	expect(rows.slice(0, 4)).toEqual(["HEADER", "four", "five", "six"]);
	expect(rows[4]).toContain("ABS");
	expect(rows[5]).toContain("FIX");
	dom.dispose();
});

// Text that does not wrap runs past its box, and the scrolling area
// reaches as far as the text does (CSSOM View), overflow hidden or auto.
test("scrollWidth reaches the end of a line that does not wrap", () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div id=\"hidden\" style=\"width: 10ch; overflow: hidden; " +
		"white-space: nowrap\">aaaaaaaaaa <span>cccc</span></div>" +
		"<div id=\"auto\" style=\"width: 10ch; overflow: auto; " +
		"white-space: nowrap\">aaaaaaaaaa <span>cccc</span></div>";
	for (const id of ["hidden", "auto"]) {
		const box = dom.document.getElementById(id)!;
		expect([box.scrollWidth, box.clientWidth]).toEqual([15, 10]);
	}
	dom.dispose();
});

// A flex item is a block whatever its tag, so a span scroller moves what
// it holds in the geometry APIs as a div does.
test("a span scroller's scroll moves the rects inside it", async () => {
	for (const tag of ["span", "div"]) {
		const terminal = new MockProcess({cols: 20, rows: 4});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.innerHTML =
			`<div style="display: flex"><${tag} id="h" style="flex: 1; ` +
			"min-width: 0; overflow: hidden; white-space: nowrap\">" +
			`aaaaaaaaaaaaaaaaaaaaaa <span id="c">cccc</span></${tag}>` +
			"<span>X</span></div>";
		await dom.attach();
		await nextFrame(dom);
		const scroller = dom.document.getElementById("h")!;
		expect(scroller.scrollWidth).toBe(27);
		scroller.scrollLeft = 5;
		await nextFrame(dom);
		expect(dom.document.getElementById("c")!.getBoundingClientRect().left)
			.toBe(18);
		dom.dispose();
	}
});

// An inline-block lays its content out from its own top, so what shows of
// it is counted from where it paints. Counted against the document, it all
// fell outside the view once anything scrolled, and MJML mail, an
// inline-block per column, went blank.
test("inline-block content paints after a scroll", async () => {
	const rows = (count: number, extra = "") =>
		Array.from({length: count}, (_, i) =>
			"<div><div style=\"display: inline-block; width: 100%; " +
			`${extra}"><div style="font-size: 1px">line ${i}</div></div></div>`)
			.join("");

	const terminal = new MockProcess({cols: 30, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div>HEADER</div><div id=\"s\" style=\"height: 5px; overflow: auto\">" +
		`${rows(12, "font-size: 0")}</div>`;
	await dom.attach();
	await nextFrame(dom);
	dom.document.getElementById("s")!.scrollTop = 3;
	await nextFrame(dom);
	expect(
		terminal.getVisibleText().split("\n").slice(0, 3)
			.map((row) => row.trimEnd()),
	).toEqual(["HEADER", "line 3", "line 4"]);
	dom.dispose();

	const page = new MockProcess({cols: 30, rows: 8});
	const long = new TermDOM({transport: page.transport});
	long.document.body.innerHTML = rows(40);
	await long.attach();
	await nextFrame(long);
	long.window.scrollTo(0, 20);
	await nextFrame(long);
	expect(page.getVisibleText().split("\n")[0].trimEnd()).toBe("line 20");
	long.dispose();
});

// A sideways notch (wheel buttons 66 and 67), or a vertical one with
// Shift, scrolls the nearest box that can move sideways, as in a browser,
// so a pane scrolled sideways can be scrolled back.
test("a sideways wheel, or Shift with the wheel, scrolls a box sideways", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div id=\"s\" style=\"width: 10px; overflow: auto; white-space: nowrap\">" +
		"0123456789abcdefghijklmnop</div>";
	await dom.attach();
	await nextFrame(dom);
	const box = dom.document.getElementById("s")!;
	await send(terminal, "\x1b[<67;2;1M");
	await nextFrame(dom);
	expect(box.scrollLeft).toBe(3);
	await send(terminal, "\x1b[<69;2;1M");
	await nextFrame(dom);
	expect(box.scrollLeft).toBe(6);
	await send(terminal, "\x1b[<66;2;1M");
	await nextFrame(dom);
	await send(terminal, "\x1b[<68;2;1M");
	await nextFrame(dom);
	expect(box.scrollLeft).toBe(0);
	expect(dom.window.scrollY).toBe(0);
	dom.dispose();
});

test("a point finds what hangs out of an inline-block on a scrolled line", async () => {
	const terminal = new MockProcess({cols: 20, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		'<div id="box" style="height: 4lh; overflow: auto">' +
		"<div>0</div><div>1</div><div>2</div><div>3</div><div>4</div>" +
		'<div>a<span style="display: inline-block; height: 1lh">' +
		'<div>b</div><div id="out">c</div></span></div></div>';
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	box.scrollTop = box.scrollHeight;
	await nextFrame(dom);
	const out = document.getElementById("out")!;
	const {left, top} = out.getBoundingClientRect();
	expect(document.elementFromPoint(left, top)).toBe(out);
	dom.dispose();
});

for (const display of ["inline-block", "inline-flex", "inline-grid"]) {
	test(`an ${display} scrolls as far as its content and no further`, async () => {
		const terminal = new MockProcess({cols: 20, rows: 6});
		const dom = new TermDOM({transport: terminal.transport});
		const {document} = dom;
		document.body.innerHTML =
			`<div id="box" style="display: ${display}; overflow: auto; ` +
			'width: 6ch; height: 2lh"><div style="width: 10ch">' +
			'0123456789<br>b<br>c<br><i id="last">d</i></div></div>';
		await nextFrame(dom);
		const box = document.getElementById("box")!;
		expect([box.scrollWidth, box.scrollHeight]).toEqual([10, 4]);
		box.scrollTo(99, 99);
		await nextFrame(dom);
		expect([box.scrollLeft, box.scrollTop]).toEqual([4, 2]);
		const last = document.getElementById("last")!.getBoundingClientRect();
		expect([last.x, last.y]).toEqual([-4, 1]);
		box.scrollTo(0, 2);
		await nextFrame(dom);
		expect(terminal.getVisibleText().split(/\s+/).slice(0, 2))
			.toEqual(["c", "d"]);
		expect(document.elementFromPoint(0, 1)?.id).toBe("last");
		dom.dispose();
	});
}

test("an inline-block scrolls lines of its own", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		'<b id="box" style="display: inline-block; overflow: auto; ' +
		'width: 6ch; height: 2lh">a<br>b<br>c<br><i id="last">d</i></b>';
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	box.scrollTop = 99;
	await nextFrame(dom);
	expect(box.scrollTop).toBe(2);
	expect(terminal.getVisibleText().trimEnd()).toBe("c\nd");
	expect(document.getElementById("last")!.getBoundingClientRect().y).toBe(1);
	dom.dispose();
});

test("a sticky box holds its place in an inline-block that scrolls", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		'<div id="box" style="display: inline-block; overflow: auto; ' +
		'width: 6ch; height: 2lh"><div style="position: sticky; top: 0">top' +
		"</div><div>b</div><div>c</div><div>d</div></div>";
	await nextFrame(dom);
	document.getElementById("box")!.scrollTop = 2;
	await nextFrame(dom);
	expect(terminal.getVisibleText().trimEnd()).toBe("top\nd");
	dom.dispose();
});

for (const style of ["overflow: visible", "display: inline; overflow: auto"]) {
	test(`a scrolled box shows its first rows again at ${style}`, async () => {
		const {terminal, dom, box} = makeScrollerApp({lines: 5});
		await nextFrame(dom);
		box.scrollTop = 2;
		await nextFrame(dom);
		box.setAttribute("style", `height: 3px; ${style}`);
		await nextFrame(dom);
		await nextFrame(dom);
		expect(box.scrollTop).toBe(0);
		expect(terminal.getVisibleText().trimEnd())
			.toBe("row 0\nrow 1\nrow 2\nrow 3\nrow 4");
		dom.dispose();
	});
}

test("an inline box does not clip what it holds", async () => {
	const terminal = new MockProcess({cols: 12, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		'<b style="overflow: auto; border: 1px solid">a' +
		'<div style="background: #123456">b</div></b>';
	await nextFrame(dom);
	const line = terminal.terminal.buffer.active.getLine(1)!;
	expect([0, 11].map((column) => line.getCell(column)!.getBgColor()))
		.toEqual([0x123456, 0x123456]);
	dom.dispose();
});
