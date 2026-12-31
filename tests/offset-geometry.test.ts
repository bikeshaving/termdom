/**
 * offsetWidth / offsetHeight / offsetTop / offsetLeft / offsetParent.
 *
 * The most commonly reached-for DOM measurement API. Border-box dimensions
 * and position, from the same layout rect getBoundingClientRect already
 * uses.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

test("offsetWidth/offsetHeight report an element's own border-box size", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div id=\"box\" style=\"width:12px; height:4px\"></div>";
	await nextFrame(dom);

	const box = dom.document.getElementById("box")!;
	expect(box.offsetWidth).toBe(12);
	expect(box.offsetHeight).toBe(4);
	dom.dispose();
});

test("a disconnected element reports zero offset geometry", () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const div = dom.document.createElement("div");
	div.style.width = "12px";

	expect(div.offsetWidth).toBe(0);
	expect(div.offsetHeight).toBe(0);
	expect(div.offsetTop).toBe(0);
	expect(div.offsetLeft).toBe(0);
	expect(div.offsetParent).toBe(null);
	dom.dispose();
});

test("offsetParent is the nearest positioned ancestor", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = `
		<div id="static-wrapper">
			<div id="positioned" style="position:relative">
				<div id="target">x</div>
			</div>
		</div>
	`;
	await nextFrame(dom);

	const target = dom.document.getElementById("target")!;
	const positioned = dom.document.getElementById("positioned")!;
	expect(target.offsetParent).toBe(positioned);
	dom.dispose();
});

test("offsetParent falls back to body when no ancestor is positioned", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div id=\"a\"><div id=\"b\">x</div></div>";
	await nextFrame(dom);

	const b = dom.document.getElementById("b")!;
	expect(b.offsetParent).toBe(dom.document.body);
	dom.dispose();
});

test("body has no offsetParent", () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	expect(dom.document.body.offsetParent).toBe(null);
	dom.dispose();
});

test("offsetTop/offsetLeft are relative to offsetParent's own box, including margins", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = `
		<div id="outer" style="width:20px; height:5px; position:relative">
			<div id="inner" style="width:10px; height:3px; margin-left:2px; margin-top:1px">hi</div>
		</div>
	`;
	await nextFrame(dom);

	const inner = dom.document.getElementById("inner")!;
	// margin-top collapses THROUGH the outer div's borderless, unpadded top
	// (position:relative establishes no BFC), so vertically the inner sits
	// flush -- exactly what a browser reports here. margin-left has no
	// collapsing and offsets the box.
	expect(inner.offsetTop).toBe(0);
	expect(inner.offsetLeft).toBe(2);
	dom.dispose();
});

test("clientWidth/clientHeight exclude border but include padding, for any element", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div id=\"bordered\" style=\"width:10px; height:4px; border:1px solid; padding:1px\"></div>";
	await nextFrame(dom);

	const bordered = dom.document.getElementById("bordered")!;
	expect(bordered.offsetWidth).toBe(10);
	expect(bordered.offsetHeight).toBe(4);
	// 1px border on each side: 10-2=8, 4-2=2. Padding stays inside clientWidth.
	expect(bordered.clientWidth).toBe(8);
	expect(bordered.clientHeight).toBe(2);
	dom.dispose();
});

test("scrollWidth/scrollHeight equal clientWidth/clientHeight when content doesn't overflow", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div id=\"box\" style=\"width:8px; height:3px\"></div>";
	await nextFrame(dom);

	const box = dom.document.getElementById("box")!;
	// Both sides of the equality are stated, so a box that measured zero in
	// every direction cannot satisfy it.
	expect(box.clientWidth).toBe(8);
	expect(box.clientHeight).toBe(3);
	expect(box.scrollWidth).toBe(8);
	expect(box.scrollHeight).toBe(3);
	dom.dispose();
});

test("body's own clientHeight/scrollHeight (viewport height, real content height) are not shadowed", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div>one</div><div>two</div>";
	await nextFrame(dom);

	// clientHeight is the terminal's own height, unrelated to content.
	expect(dom.document.body.clientHeight).toBe(10);
	// scrollHeight is the document's real content height (2 lines here). The
	// general fallback, which reads the border-box rect, would get this wrong
	// -- body has no explicit height for such a rect to report -- so body's
	// own override has to be the one answering.
	expect(dom.document.body.scrollHeight).toBe(2);
	dom.dispose();
});

test("offsetWidth/Height and clientWidth/Height stay mechanically consistent with border width", async () => {
	// offsetWidth/Height, clientWidth/Height, and offsetTop/Left are all
	// derived from the same layout rect, not independently written formulas,
	// so this identity can't silently drift out of sync across an edit to
	// just one of them the way duplicated code could.
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = `
		<div id="a" style="width:14px; height:6px; border:2px solid; padding:1px"></div>
		<div id="b" style="width:9px; height:5px"></div>
	`;
	await nextFrame(dom);

	// "a" has a 2px border on every side (4 total per axis); "b" has none.
	const expectedBorderTotal: Record<string, number> = {a: 4, b: 0};
	for (const id of ["a", "b"]) {
		const el = dom.document.getElementById(id)!;
		// clientWidth is offsetWidth with the border removed, by construction.
		expect(el.offsetWidth - el.clientWidth).toBe(expectedBorderTotal[id]);
		expect(el.offsetHeight - el.clientHeight).toBe(expectedBorderTotal[id]);
	}
	dom.dispose();
});

test("an empty inline sits where the line had reached", async () => {
	// It has no fragments to measure, so its rect is the cursor between the
	// ones around it -- a zero-width box at the place it would occupy, which
	// is what a browser reports. Only an empty inline that OPENED its run
	// used to get one; every other answered at the viewport origin.
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();

	const x = async (markup: string): Promise<number> => {
		dom.document.body.innerHTML = `<div style="padding-left: 2ch">${markup}</div>`;
		await nextFrame(dom);
		return dom.document.querySelector("#t")!.getBoundingClientRect().x;
	};

	// The content edge, wherever the run opens.
	expect(await x("<span id=t></span>")).toBe(2);
	expect(await x("<span id=t></span>y")).toBe(2);
	// Spaces before it collapse away, so the line has reached nothing.
	expect(await x("   <span id=t></span>")).toBe(2);
	// And after content, the cursor is past it.
	expect(await x("y<span id=t></span>")).toBe(3);
	expect(await x("ab<span id=t></span>cd")).toBe(4);
	expect(await x("<b>y</b><span id=t></span>")).toBe(3);

	dom.dispose();
});

test("offsetParent walks the flat tree and answers only shadow-including ancestors", async () => {
	const terminal = new MockProcess({cols: 60, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML = "<div id=\"container\" style=\"position: relative\"></div>";
	const container = document.getElementById("container")!;

	const inner = document.createElement("div");
	container.append(inner);
	const innerRoot = inner.attachShadow({mode: "open"});
	innerRoot.innerHTML = "<div id=\"rel\" style=\"position: relative; padding-left: 6ch\"><div id=\"target\"></div></div>";
	await nextFrame(dom);
	expect(innerRoot.getElementById("target")!.offsetParent).toBe(
		innerRoot.getElementById("rel"),
	);
	expect(innerRoot.getElementById("target")!.offsetLeft).toBe(6);

	const slotted = document.createElement("div");
	slotted.innerHTML = "<div id=\"light\"></div>";
	container.append(slotted);
	slotted.attachShadow({mode: "open"}).innerHTML =
		"<div style=\"position: relative; padding-left: 4ch\"><slot></slot></div>";
	await nextFrame(dom);
	const light = slotted.querySelector("#light") as HTMLElement;
	expect(light.offsetParent).toBe(container);
	expect(light.offsetLeft).toBe(4);

	const unslotted = document.createElement("div");
	unslotted.innerHTML = "<div id=\"orphan\"></div>";
	container.append(unslotted);
	unslotted.attachShadow({mode: "open"}).innerHTML = "<p>no slot</p>";
	await nextFrame(dom);
	expect((unslotted.querySelector("#orphan") as HTMLElement).offsetParent).toBe(
		null,
	);

	const fixed = document.createElement("div");
	fixed.style.position = "fixed";
	container.append(fixed);
	await nextFrame(dom);
	expect(fixed.offsetParent).toBe(null);
	dom.dispose();
});

test("an image's x and y are its box's edges from the document's origin", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<p>line</p><p>aa <img width=8 height=16 alt=x></p>";
	await nextFrame(dom);
	const image = dom.document.querySelector("img")!;
	const rect = image.getBoundingClientRect();
	expect([image.x, image.y]).toEqual([rect.left, rect.top]);
	expect([image.x, image.y]).not.toEqual([0, 0]);
	expect(new dom.window.Image().x).toBe(0);
	dom.dispose();
});

test("SVG elements answer Element's geometry: <svg> from its box, and a shape, which has none, with zeros", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		'<svg width="83" height="24"><path d="M0 0h10v10z"/></svg>';
	await nextFrame(dom);
	const svg = dom.document.querySelector("svg")!;
	const path = dom.document.querySelector("path")!;
	const rect = svg.getBoundingClientRect();
	expect(svg.clientWidth).toBe(rect.width);
	expect(svg.clientHeight).toBe(rect.height);
	expect(svg.scrollWidth).toBe(rect.width);
	expect(svg.scrollHeight).toBe(rect.height);
	expect(svg.checkVisibility()).toBe(true);
	for (const name of [
		"scrollWidth",
		"scrollHeight",
		"clientWidth",
		"clientHeight",
	] as const) {
		expect(path[name]).toBe(0);
	}
	expect(path.checkVisibility()).toBe(false);
	for (const element of [svg, path]) {
		expect(element.clientTop).toBe(0);
		expect(element.clientLeft).toBe(0);
		expect("offsetWidth" in element).toBe(false);
		element.scrollIntoView();
		element.scrollTo(0, 5);
		element.scrollTop = 5;
		await nextFrame(dom);
		expect(element.scrollTop).toBe(0);
		expect(element.scrollLeft).toBe(0);
	}
	dom.dispose();
});

test("MathML elements answer Element's geometry from their boxes", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<math><mi>x</mi><mo>+</mo></math>";
	await nextFrame(dom);
	const math = dom.document.querySelector("math")!;
	const rect = math.getBoundingClientRect();
	expect(rect.width).toBeGreaterThan(0);
	expect(math.clientWidth).toBe(rect.width);
	expect(math.scrollHeight).toBe(rect.height);
	expect(math.clientTop).toBe(0);
	expect(math.checkVisibility()).toBe(true);
	math.scrollIntoView();
	dom.dispose();
});

test("an element in a display:none subtree keeps no scroll offset it is given", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		'<div style="display:none"><div style="overflow:auto; height:2px"><p>a</p><p>b</p><p>c</p></div></div>';
	await nextFrame(dom);
	const scroller = dom.document.querySelector("div > div")!;
	scroller.scrollTop = 1;
	scroller.scrollBy(0, 1);
	await nextFrame(dom);
	expect(scroller.scrollTop).toBe(0);
	expect(scroller.scrollHeight).toBe(0);
	expect(scroller.clientHeight).toBe(0);
	expect(scroller.getClientRects().length).toBe(0);
	expect(scroller.checkVisibility()).toBe(false);
	dom.dispose();
});

// Where the terminal shows `text`.
function findText(terminal: MockProcess, text: string): string {
	const buffer = (terminal as any).terminal.buffer.active;
	for (let row = 0; row < 12; row++) {
		const col =
			buffer.getLine(row)?.translateToString(true).indexOf(text) ?? -1;
		if (col >= 0) {
			return `${col},${row}`;
		}
	}
	return "none";
}

function countText(terminal: MockProcess, text: string): number {
	const buffer = (terminal as any).terminal.buffer.active;
	let count = 0;
	for (let row = 0; row < 12; row++) {
		count += buffer.getLine(row).translateToString(true).split(text).length - 1;
	}
	return count;
}

const MOVED = "position:relative; left:20%; top:50%";
const ATOMIC = "display:inline-block; width:3px; height:1px";
for (const [name, content, at] of [
	["text", `ab<i id="box" style="${MOVED}">X</i>`, "6,2"],
	["text that starts its line", `<i id="box" style="${MOVED}">X</i>`, "4,2"],
	["an inline-block", `ab<b id="box" style="${ATOMIC}; ${MOVED}">X</b>`, "6,2"],
	[
		"an inline-block that starts its line",
		`<b id="box" style="${ATOMIC}; ${MOVED}">X</b>`,
		"4,2",
	],
	[
		"an inline-block in a moved inline",
		`<i style="${MOVED}">ab<b id="box" style="${ATOMIC}; position:relative; left:1px">X</b></i>`,
		"7,2",
	],
	[
		"a box in an inline-block, by that box's size",
		`ab<b style="display:inline-block; width:10px; height:2px">cd<b id="box" style="${ATOMIC}; position:relative; left:50%; top:50%">X</b></b>`,
		"9,1",
	],
	[
		"a calc() with a percentage",
		`ab<i id="box" style="position:relative; left:calc(20% - 1px); top:calc(50% - 1px)">X</i>`,
		"5,1",
	],
]) {
	test(`percentages in left and top move ${name}, and its rect with it`, async () => {
		const terminal = new MockProcess({cols: 40, rows: 12});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.innerHTML = `<div style="width:20px; height:4px">${content}</div>`;
		await nextFrame(dom);
		const box = dom.document.getElementById("box")!;
		const rect = box.getBoundingClientRect();
		expect(findText(terminal, "X")).toBe(at);
		expect(`${rect.x},${rect.y}`).toBe(at);
		expect(dom.document.elementFromPoint(rect.x, rect.y)).toBe(box);
		dom.dispose();
	});
}

test("a percentage top is of a definite height alone, and follows the box it is of", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		`<div style="width:20px"><i style="${MOVED}">X</i></div>`;
	await nextFrame(dom);
	expect(findText(terminal, "X")).toBe("4,0");
	const block = dom.document.querySelector("div")!;
	block.style.height = "4px";
	await nextFrame(dom);
	expect(findText(terminal, "X")).toBe("4,2");
	block.style.width = "10px";
	block.style.height = "8px";
	await nextFrame(dom);
	expect(findText(terminal, "X")).toBe("2,4");
	dom.dispose();
});

test("a relatively positioned link in a line is hit where it is", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		`<p style="margin:0">see <a href="#x" style="position:relative">this</a> page</p>`;
	await nextFrame(dom);
	const link = dom.document.querySelector("a")!;
	expect(dom.document.elementFromPoint(3, 0)?.localName).toBe("p");
	expect(dom.document.elementFromPoint(4, 0)).toBe(link);
	expect(dom.document.elementFromPoint(7, 0)).toBe(link);
	dom.dispose();
});

test("a relatively positioned box off its own line repaints with the page", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const box = `<i style="position:relative; left:50%; top:50%">X</i>`;
	dom.document.body.innerHTML =
		`<p style="margin:0">first</p><div style="width:20px">a${box}</div>` +
		`<p style="margin:0">last</p>`;
	await nextFrame(dom);
	expect(findText(terminal, "X")).toBe("11,1");
	const block = dom.document.querySelector("div")!;
	for (const [height, at] of [
		["4px", "11,3"],
		["8px", "11,5"],
		["2px", "11,2"],
		["", "11,1"],
	]) {
		block.style.height = height;
		await nextFrame(dom);
		expect(findText(terminal, "X")).toBe(at);
		expect(countText(terminal, "X")).toBe(1);
	}
	const moved = block.querySelector("i")!;
	moved.style.top = "5px";
	await nextFrame(dom);
	expect(findText(terminal, "X")).toBe("11,6");
	moved.style.top = "-1px";
	await nextFrame(dom);
	expect(findText(terminal, "X")).toBe("11,0");
	moved.style.position = "static";
	await nextFrame(dom);
	expect(findText(terminal, "X")).toBe("1,1");
	expect(countText(terminal, "X")).toBe(1);
	dom.dispose();
});

test("what SVG never renders is display: none, whatever a page's styles say", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 4}).transport,
	});
	const {document} = dom;
	document.body.innerHTML =
		"<style>defs, symbol { display: block }</style>" +
		"<svg><desc>a</desc><defs><text>b</text></defs>" +
		"<symbol><text>c</text></symbol><clipPath><text>d</text></clipPath></svg>";
	await nextFrame(dom);
	expect(document.body.innerText.trim()).toBe("");
	for (const name of ["desc", "defs", "symbol", "clipPath"]) {
		const element = document.querySelector(name)!;
		expect(dom.window.getComputedStyle(element).display).toBe("none");
	}
	dom.dispose();
});

test("an <svg> takes the size its style gives it, and nothing in it is drawn", async () => {
	const terminal = new MockProcess({cols: 20, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<p>a<svg id=bare><text>one</text></svg>b" +
		"<svg id=sized style='width: 3px; height: 1px'><path d='M0 0h1'/></svg>c</p>" +
		"<svg id=block style='display: block; width: 4px; height: 1px;" +
		" background: red'>" +
		"<text>two</text></svg><p>d</p>";
	await nextFrame(dom);
	const size = (id: string): number[] => {
		const {width, height} = document.getElementById(id)!
			.getBoundingClientRect();
		return [width, height];
	};
	expect(size("bare")).toEqual([0, 0]);
	expect(size("sized")).toEqual([3, 1]);
	expect(size("block")).toEqual([4, 1]);
	expect(findText(terminal, "ab   c")).toBe("0,0");
	expect(findText(terminal, "d")).toBe("0,2");
	const row = (terminal as any).terminal.buffer.active.getLine(1);
	expect([3, 4].map((column) => row.getCell(column).isBgDefault()))
		.toEqual([false, true]);
	expect(countText(terminal, "one")).toBe(0);
	expect(countText(terminal, "two")).toBe(0);
	const copy = document.getElementById("sized")!.cloneNode(true) as Element;
	document.querySelector("p")!.append(copy);
	copy.innerHTML = "<text>three</text>";
	await nextFrame(dom);
	expect(copy.getBoundingClientRect().width).toBe(3);
	expect(countText(terminal, "three")).toBe(0);
	dom.dispose();
});

test("nothing inside a replaced element gets a box, even with display: contents", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 4}).transport,
	});
	const {document} = dom;
	document.body.innerHTML =
		"<div style='display: flex'><canvas width=0 height=0>" +
		"<div id=inside>a</div></canvas><b>c</b></div>" +
		"<div><canvas id=contents style='display: contents'><i>d</i></canvas></div>";
	await nextFrame(dom);
	document.getElementById("inside")!.innerHTML = "<p id=added>b</p>";
	await nextFrame(dom);
	expect(document.getElementById("added")!.getClientRects()).toHaveLength(0);
	const canvas = document.querySelector("canvas")!;
	document.body.append("a", canvas);
	expect(canvas.getClientRects()).toHaveLength(1);
	const last = canvas.appendChild(document.createElement("canvas"));
	expect(last.getClientRects()).toHaveLength(0);
	const contents = document.getElementById("contents")!;
	expect(dom.window.getComputedStyle(contents).display).toBe("none");
	expect(contents.parentElement!.getBoundingClientRect().height).toBe(0);
	expect(document.querySelector("i")!.getClientRects()).toHaveLength(0);
	dom.dispose();
});

test("text beside a tall box is one row, in its rect and its background", async () => {
	const terminal = new MockProcess({cols: 20, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<i style='display: inline-block; height: 3px'>ab</i>" +
		"<span style='background: red'>c</span>";
	await nextFrame(dom);
	const span = dom.document.querySelector("span")!;
	expect(span.getBoundingClientRect().height).toBe(1);
	const buffer = (terminal as any).terminal.buffer.active;
	expect([0, 1, 2].map((row) => buffer.getLine(row).getCell(2).isBgDefault()))
		.toEqual([false, true, true]);
	dom.dispose();
});

for (const [name, wrapper, inside, before, after] of [
	["a float in an inline-block that stops floating", "", "", "float: left", ""],
	[
		"a positioned box in an inline that is shown again",
		"display: flex",
		"<i style='position: absolute'>q</i>",
		"display: none",
		"",
	],
	[
		"a block in an inline-block that turns inline",
		"display: flex",
		"<p>p</p>",
		"display: inline-block",
		"",
	],
]) {
	test(`${name} is laid out as on a fresh page`, () => {
		const boxes = (dom: TermDOM): string[] =>
			[...dom.document.body.querySelectorAll("*")].map((element) => {
				const {x, y, width, height} = element.getBoundingClientRect();
				return [element.getClientRects().length, x, y, width, height].join();
			});
		const open = (): TermDOM =>
			new TermDOM({transport: new MockProcess({cols: 20, rows: 12}).transport});
		const dom = open();
		dom.document.body.innerHTML =
			`<div style="${wrapper}">ab<span><u style="display: inline-block">` +
			`<em style="${before}">${inside}</em><b></b></u></span></div>`;
		boxes(dom);
		dom.document.querySelector("em")!.setAttribute("style", after);
		const fresh = open();
		fresh.document.body.innerHTML = dom.document.body.innerHTML;
		expect(boxes(dom)).toEqual(boxes(fresh));
		dom.dispose();
		fresh.dispose();
	});
}

test("offsets start inside the offsetParent's border, and outside a body's margin", async () => {
	const terminal = new MockProcess({cols: 40, rows: 20});
	const dom = new TermDOM({
		transport: terminal.transport,
		html:
			"<body style='margin: 2px; border: 1px solid'>" +
			"<div id=a style='position: relative; border: 1px solid'>" +
			"<i id=b style='position: absolute; top: 1px; left: 3px'>x</i></div>",
	});
	await nextFrame(dom);
	const offsets = (id: string): number[] => {
		const element = dom.document.getElementById(id)!;
		return [element.offsetLeft, element.offsetTop];
	};
	expect(offsets("a")).toEqual([3, 3]);
	expect(offsets("b")).toEqual([3, 1]);
	dom.document.body.style.position = "relative";
	expect(offsets("a")).toEqual([0, 0]);
	dom.dispose();
});

test("a point finds the box on its row, inline or past its line", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 12}).transport,
	});
	const {document} = dom;
	document.body.innerHTML =
		"<p id=p style='margin: 0; width: 6px'>one <a id=a>two <b id=b>six</b></a> " +
		"<i id=i style='display: inline-block; height: 1px'>x<br><u id=u>y</u></i></p>" +
		"<div style='display: inline-flex'><span id=s>s</span></div>";
	for (const id of ["a", "b", "u", "s"]) {
		const {x, y} = document.getElementById(id)!.getBoundingClientRect();
		expect(document.elementFromPoint(x, y)?.id).toBe(id);
	}
	expect(document.elementFromPoint(0, 0)?.id).toBe("p");
	dom.dispose();
});
