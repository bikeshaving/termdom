/**
 * A point resolves to a caret in the nearest painted line under the box
 * asked: nearest by row, of the lines that near the nearest by column to
 * the line's own cells, and of those the first in the tree. On a painted
 * cell of text that is the text there, as the walk over every line it
 * replaced found it. Off text it is what the rule picks, checked here by
 * applying the rule to rects the DOM reports. Boxes are how the engine
 * gets there without reading every line, and no part of the answer.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {
	elementAtDocumentPoint,
	flatParentElement,
} from "../src/internal/dom.ts";
import {caretPositionByWalk} from "../src/internal/layout.ts";
import {_} from "../src/internal/slots.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.ts";

const COLS = 60;
const ROWS = 24;

type Caret = {node: Text; offset: number} | null;
type Find = (x: number, y: number, root: Node, clamp: boolean) => Caret;

async function open(
	html: string,
	shadows: Record<string, string> = {},
): Promise<{dom: TermDOM; terminal: MockProcess}> {
	const terminal = new MockProcess({cols: COLS, rows: ROWS});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = html;
	for (const [id, content] of Object.entries(shadows)) {
		dom.document.getElementById(id)!.attachShadow({mode: "open"}).innerHTML =
			content;
	}
	dom.attach();
	await nextFrame(dom);
	return {dom, terminal};
}

// As a press resolves a point: in the element under it on the point's
// row, else the nearest in it, else in each box around it.
function resolve(dom: TermDOM, find: Find, x: number, y: number): Caret {
	const element = elementAtDocumentPoint(dom.document, x, y, null);
	if (element === null) {
		return null;
	}
	const exact = find(x, y, element, false);
	if (exact !== null) {
		return exact;
	}
	for (
		let box: Element | null = element;
		box !== null;
		box = flatParentElement(box)
	) {
		const near = find(x, y, box, true);
		if (near !== null) {
			return near;
		}
	}
	return null;
}

function finders(dom: TermDOM): {descent: Find; walk: Find} {
	const layout = _(dom).layout;
	return {
		descent: (x, y, root, clamp) =>
			layout.caretPositionFromPoint(x, y, root, clamp),
		walk: (x, y, root, clamp) => caretPositionByWalk(layout, x, y, root, clamp),
	};
}

function describe(caret: Caret): string {
	return caret === null
		? "none"
		: `${JSON.stringify(caret.node.data)}@${caret.offset}`;
}

function lineRects(text: Text): DOMRect[] {
	const range = text.ownerDocument.createRange();
	range.selectNodeContents(text);
	return [...range.getClientRects()].filter((rect) => rect.width > 0);
}

function isOnText(caret: Caret, x: number, y: number, top: number): boolean {
	return caret !== null && lineRects(caret.node).some(
		(rect) =>
			x >= rect.left &&
			x < rect.right &&
			y - top >= rect.top &&
			y - top < rect.bottom,
	);
}

const SPECIMENS: Array<[string, string, Record<string, string>]> = [
	[
		"columns with a gap",
		"<div style=\"display:grid;grid-template-columns:18px 26px 12px;column-gap:2px\">" +
			"<nav><p style=\"margin:0\">side one</p><p style=\"margin:1px 0\">side two</p>" +
			"<p style=\"margin:0\">side three is long</p></nav>" +
			"<main><h1 style=\"margin:0\">heading</h1>" +
			"<p style=\"margin:1px 0\">first paragraph of the middle column, wrapping over lines</p>" +
			"<p style=\"margin:0\">second <b>bold</b> and <i>slanted</i> text</p></main>" +
			"<aside style=\"padding-top:3px\"><ul style=\"margin:0;padding:0;list-style:none\">" +
			"<li>toc a</li><li>toc b</li><li>toc c</li></ul></aside></div>" +
			"<footer style=\"margin-top:2px\">the footer line</footer>",
		{},
	],
	[
		"nested blocks, inline-blocks and blank rows",
		"<section style=\"padding:1px 3px\"><div><span>lead </span>" +
			"<span style=\"display:inline-block;width:8px\">boxed in</span> tail words</div>" +
			"<div style=\"margin:2px 0 2px 10px\"><p style=\"margin:0\">indented one</p>" +
			"<div style=\"height:2px\"></div><p style=\"margin:0\">indented two</p></div>" +
			"<p style=\"margin:0;text-align:right\">right aligned</p></section>",
		{},
	],
	[
		"an inline box wrapping over lines beside other text",
		"<p style=\"margin:0;width:14px\">aa <b>bold wraps here on</b> zz yy xx ww</p>" +
			"<p style=\"margin:1px 0 0 4px;width:20px\">and <a href=\"#\">a link that <i>runs</i> on</a> to the end</p>",
		{},
	],
	[
		"a shadow tree and slotted text",
		"<p style=\"margin:0\">before host</p><div id=host><span slot=a>slotted a</span>" +
			"<span slot=b>slotted b</span></div><p style=\"margin:1px 0 0 6px\">after host</p>",
		{
			host:
				"<div style=\"display:flex;gap:3px\"><p style=\"margin:0\">shadow text</p>" +
				"<p style=\"margin:0\"><slot name=b></slot></p></div>" +
				"<p style=\"margin:1px 0\"><slot name=a></slot></p>",
		},
	],
];

for (const [name, html, shadows] of SPECIMENS) {
	test(`on text the descent finds what the walk found: ${name}`, async () => {
		const {dom} = await open(html, shadows);
		const {descent, walk} = finders(dom);
		let onText = 0;
		for (let row = 0; row < ROWS; row++) {
			for (let col = 0; col < COLS; col++) {
				const x = col + 0.5;
				const y = row + 0.5;
				const before = resolve(dom, walk, x, y);
				if (isOnText(before, x, y, 0)) {
					onText++;
					expect(`${col},${row} ${describe(resolve(dom, descent, x, y))}`)
						.toBe(`${col},${row} ${describe(before)}`);
				}
			}
		}
		expect(onText).toBeGreaterThan(40);
		dom.dispose();
	});
}

// Text no press can land in, though the walk found it: hidden under a
// closed menu, clipped away by a box that scrolls, not rendered at all.
// What is shown beside it: a visible descendant, text seen through.
const UNPAINTED: Array<[string, string]> = [
	[
		"a closed menu over the page",
		"<header style=\"position:relative;height:1px\">menu" +
			"<div style=\"position:absolute;top:1px;left:6px;visibility:hidden;" +
			"overflow:hidden auto;z-index:50\"><h2 style=\"margin:0\">Contents</h2>" +
			"<ul style=\"margin:0;padding:0;list-style:none\"><li>hidden item</li>" +
			"<li style=\"visibility:visible\">shown item</li></ul></div></header>" +
			"<div id=gap style=\"height:3px\"></div><h1 style=\"margin:0 0 0 8px\">Cat</h1>" +
			"<details><summary>sum</summary><p style=\"margin:0\">closed text</p></details>" +
			"<p style=\"display:none\">gone</p>" +
			"<p style=\"visibility:collapse;margin:0\">folded</p>" +
			"<p style=\"margin:0 0 0 3px\">last words</p>",
	],
	[
		"a box that clips its lines",
		"<p style=\"margin:0\">before</p>" +
			"<div style=\"border:1px solid;height:5px;width:30px;overflow:hidden\">" +
			"<div id=content><div>l0</div><div id=blank style=\"height:2px\"></div>" +
			"<div>clipped</div><div>far</div></div></div>" +
			"<div style=\"height:2px\"></div><p style=\"margin:0 0 0 12px\">after</p>",
	],
];

interface PaintedLine {
	text: Text;
	rect: DOMRect;
}

// Every line of text under root that is painted, in tree order, from what
// the DOM reports: not display: none, visible, and inside the padding box
// of each box around it that clips.
function paintedLines(dom: TermDOM, root: Element): PaintedLine[] {
	const window = dom.window;
	const rendered = (node: Node): Node[] => {
		const element = node as Element;
		const source = element.shadowRoot ?? node;
		if (
			(source as Element).localName === "slot" &&
			(source as HTMLSlotElement).assignedNodes().length > 0
		) {
			return (source as HTMLSlotElement).assignedNodes();
		}
		return [...source.childNodes];
	};
	type Clip = {left: number; top: number; right: number; bottom: number};
	const lines: PaintedLine[] = [];
	const visit = (node: Element, clips: Clip[]): void => {
		const style = window.getComputedStyle(node);
		if (style.display === "none") {
			return;
		}
		let within = clips;
		if (node !== root && style.overflow !== "visible") {
			const box = node.getBoundingClientRect();
			const left = box.left + node.clientLeft;
			const top = box.top + node.clientTop;
			within = [
				...clips,
				{
					left,
					top,
					right: left + node.clientWidth,
					bottom: top + node.clientHeight,
				},
			];
		}
		for (const child of rendered(node)) {
			if (child.nodeType === 1) {
				visit(child as Element, within);
			} else if (child.nodeType === 3 && style.visibility === "visible") {
				for (const rect of lineRects(child as Text)) {
					if (
						!within.some(
							(clip) =>
								rect.bottom <= clip.top ||
							rect.top >= clip.bottom ||
							rect.right <= clip.left ||
							rect.left >= clip.right,
						)
					) {
						lines.push({text: child as Text, rect});
					}
				}
			}
		}
	};
	visit(root, []);
	return lines;
}

// The rule, applied to the rects the DOM reports and to nothing of the
// engine's own search but the offset within the line it picks: of the
// painted lines the nearest by row, of those the nearest by column to the
// line's own cells, of those the first in the tree.
function byRule(dom: TermDOM, root: Element, x: number, y: number): Caret {
	let best: {text: Text; rows: number; columns: number} | null = null;
	for (const {text, rect} of paintedLines(dom, root)) {
		const rows = y < rect.top
			? rect.top - y
			: y >= rect.bottom ? y - rect.bottom + 1 : 0;
		const columns = x < rect.left
			? rect.left - x
			: x > rect.right ? x - rect.right : 0;
		if (
			best === null ||
			rows < best.rows ||
			(rows === best.rows && columns < best.columns)
		) {
			best = {text, rows, columns};
		}
	}
	return best === null
		? null
		: caretPositionByWalk(_(dom).layout, x, y, best.text, true);
}

// At the middle of each cell, and at its corner, where a pointer reports.
const SHIFTS = [0.5, 0];

for (
	const [name, html, shadows] of [
		...SPECIMENS,
		...UNPAINTED.map(([name, html]) => [name, html, {}] as const),
	]
) {
	test(`off text the search picks the line the rule picks: ${name}`, async () => {
		const {dom} = await open(html, shadows);
		const layout = _(dom).layout;
		let offText = 0;
		for (const shift of SHIFTS) {
			for (let row = 0; row < ROWS; row++) {
				for (let col = 0; col < COLS; col++) {
					const x = col + shift;
					const y = row + shift;
					const expected = byRule(dom, dom.document.body, x, y);
					const found = layout.caretPositionFromPoint(
						x,
						y,
						dom.document.body,
						true,
					);
					if (!isOnText(expected, x, y, 0)) {
						offText++;
					}
					expect(`${x},${y} ${describe(found)}`)
						.toBe(`${x},${y} ${describe(expected)}`);
				}
			}
		}
		expect(offText).toBeGreaterThan(400);
		dom.dispose();
	});
}

for (const [name, html] of UNPAINTED) {
	test(`on text the search differs from the walk only where the walk's text is not painted: ${name}`, async () => {
		const {dom} = await open(html);
		const {descent, walk} = finders(dom);
		const painted = paintedLines(dom, dom.document.body);
		const unpainted = new Set<string>();
		let onText = 0;
		for (let row = 0; row < ROWS; row++) {
			for (let col = 0; col < COLS; col++) {
				const before = resolve(dom, walk, col, row);
				if (!isOnText(before, col, row, 0)) {
					continue;
				}
				const after = resolve(dom, descent, col, row);
				const shown = painted.some(
					({text, rect}) =>
						text === before!.node &&
					col >= rect.left &&
					col < rect.right &&
					row >= rect.top &&
					row < rect.bottom,
				);
				if (shown) {
					onText++;
					expect(`${col},${row} ${describe(after)}`)
						.toBe(`${col},${row} ${describe(before)}`);
				} else {
					unpainted.add(before!.node.data);
					expect(`${col},${row} ${after?.node.data}`)
						.not.toBe(`${col},${row} ${before!.node.data}`);
				}
			}
		}
		expect(onText).toBeGreaterThan(10);
		expect([...unpainted].sort().join())
			.toBe(
				name.startsWith("a closed")
					? "Contents,folded,hidden item"
					: "clipped,far",
			);
		dom.dispose();
	});
}

test("a press where a closed menu lies lands in the text shown nearest it", async () => {
	const {dom, terminal} = await open(UNPAINTED[0][1]);
	const screen = terminal.getScreenContents();
	expect(screen).toContain("last words");
	expect(screen).not.toContain("folded");
	const {descent} = finders(dom);
	const at = (col: number, row: number): string =>
		describe(resolve(dom, descent, col, row));
	const {document} = dom;
	// On the hidden heading the press is in what lies behind it, and lands
	// in the row of text above. On a hidden item, in the shown one below.
	expect(document.elementFromPoint(8, 1)?.id).toBe("gap");
	expect(at(8, 1)).toBe("\"menu\"@4");
	expect(at(8, 2)).toBe("\"shown item\"@2");
	expect(at(30, 2)).toBe("\"shown item\"@10");
	// A visible item of a hidden menu is shown, and takes the press.
	expect(document.elementFromPoint(8, 3)?.localName).toBe("li");
	expect(at(9, 3)).toBe("\"shown item\"@3");
	expect(at(40, 4)).toBe("\"Cat\"@3");
	// Nothing of a closed details, of display: none, or of a collapsed
	// box, which is painted as nothing.
	expect(at(0, 6)).toBe("\"sum\"@0");
	expect(at(20, 6)).toBe("\"last words\"@10");
	expect(document.elementFromPoint(2, 6)?.localName).toBe("body");
	dom.dispose();
});

test("a line a box clips away is not found from inside the box or outside it", async () => {
	const {dom} = await open(UNPAINTED[1][1]);
	const {descent} = finders(dom);
	const at = (col: number, row: number): string =>
		describe(resolve(dom, descent, col, row));
	const {document} = dom;
	// The box shows l0 and two blank rows. Its bottom border is on the row
	// the next line would be on.
	expect(document.elementFromPoint(5, 4)?.id).toBe("blank");
	expect(at(5, 4)).toBe("\"l0\"@2");
	expect(document.elementFromPoint(5, 5)?.localName).toBe("div");
	expect(at(5, 5)).toBe("\"l0\"@2");
	// From beside the box, on the row of the border.
	expect(document.elementFromPoint(40, 5)?.localName).toBe("body");
	expect(at(40, 5)).toBe("\"after\"@5");
	expect(at(40, 6)).toBe("\"after\"@5");
	dom.dispose();
});

test("text is clipped by the boxes that contain it, on each side they clip", async () => {
	const {dom} = await open(
		"<div id=rel style=\"position:relative\">" +
		"<div style=\"overflow:hidden;height:1px;width:10px\">in" +
		"<span style=\"position:absolute;top:3px;left:2px\">escaped</span>" +
		"<span style=\"position:absolute;top:2px;clip:rect(1px,1px,1px,1px);" +
		"overflow:hidden;width:1px;height:1px\">unseen</span></div>" +
		"<div style=\"height:4px\"></div></div>" +
		"<div style=\"overflow:hidden;width:5px\">" +
		"<p style=\"margin:0 0 0 8px;width:6px\">cut</p></div>" +
		"<p style=\"margin:0\">next</p>" +
		"<div style=\"clip-path:inset(0 0 1px 0)\"><p style=\"margin:0\">kept</p>" +
		"<p style=\"margin:0\">trimmed</p></div>" +
		"<div style=\"overflow:hidden;height:2px\"><p id=lines style=\"margin:0\">" +
		"r0<br>r1<br>r2<br>r3</p></div>",
	);
	const layout = _(dom).layout;
	const {descent} = finders(dom);
	const rel = dom.document.getElementById("rel")!;
	// Out of the box it is written in, which is not its containing block.
	expect(describe(layout.caretPositionFromPoint(3, 3, rel, true)))
		.toBe("\"escaped\"@1");
	expect(describe(resolve(dom, descent, 3, 3))).toBe("\"escaped\"@1");
	// Cut to nothing by its own clip, on the row above.
	expect(describe(resolve(dom, descent, 0, 2))).toBe("\"escaped\"@0");
	// Past the right edge of a box five cells wide.
	expect(describe(resolve(dom, descent, 9, 5))).toBe("\"next\"@4");
	// Below what a clip path leaves of its box.
	expect(
		describe(layout.caretPositionFromPoint(1, 8, dom.document.body, true)),
	).toBe("\"kept\"@1");
	// A point outside what a box shows asks for a line by its row, as a
	// caret moved to a line scrolled out of view does.
	const lines = dom.document.getElementById("lines")!;
	expect(describe(layout.caretPositionFromPoint(1, 12, lines, true)))
		.toBe("\"r3\"@1");
	expect(describe(layout.caretPositionFromPoint(1, 10, lines, true)))
		.toBe("\"r1\"@1");
	dom.dispose();
});

// An empty text node, as a framework leaves to mark a place, and white
// space that collapsed away hold no line. A space hung at a wrap is the
// end of its line, and the blank line a kept line break leaves is a line.
test("text that paints no cell is not a line to land on", async () => {
	const {dom} = await open(
		"<p style=\"margin:0\">above</p>" +
		"<div id=panel style=\"height:3px;padding-left:6px\"></div>" +
		"<p style=\"margin:0\">below</p>" +
		"<div style=\"width:6px\"><b>aaaaa</b> <b>bbbbb</b> <i> </i></div>" +
		"<pre style=\"margin:0\">p\n\nq</pre>",
	);
	const {document} = dom;
	const panel = document.getElementById("panel")!;
	const empty = document.createTextNode("");
	panel.append(empty, document.createElement("span"), "  ");
	await nextFrame(dom);
	const layout = _(dom).layout;
	const {descent, walk} = finders(dom);
	// The walk took the empty node, from every blank row of its box.
	expect(resolve(dom, walk, 10, 2)?.node).toBe(empty);
	expect(describe(resolve(dom, descent, 10, 1))).toBe("\"above\"@5");
	expect(describe(resolve(dom, descent, 10, 3))).toBe("\"below\"@5");
	expect(layout.caretPositionFromPoint(10, 2, panel, true)).toBe(null);
	// Past the end of a wrapped line, where its space hangs.
	expect(describe(resolve(dom, descent, 9, 5))).toBe("\" \"@1");
	// A line break that collapsed before a block leaves no line after it.
	const mixed = document.createElement("div");
	mixed.innerHTML = "a\n<div>blk</div>\nb\n";
	mixed.style.height = "6px";
	document.body.append(mixed);
	await nextFrame(dom);
	const below = mixed.getBoundingClientRect().top + 3;
	expect(describe(layout.caretPositionFromPoint(5, below, mixed, true)))
		.toBe("\"\\nb\\n\"@2");
	// On the blank line between two kept line breaks.
	expect(describe(resolve(dom, descent, 4, 8))).toBe("\"p\\n\\nq\"@2");
	for (let row = 0; row < 10; row++) {
		for (let col = 0; col < COLS; col += 2) {
			const found = resolve(dom, descent, col, row);
			expect(`${col},${row} ${found?.node.parentNode === panel}`)
				.toBe(`${col},${row} false`);
		}
	}
	dom.dispose();
});

// A value's empty line is still a place for its caret.
test("a control's empty value is found when its text is asked", async () => {
	const {getTextControlCaretOffset} = await import("../src/internal/dom.ts");
	const {dom} = await open("<textarea rows=3 cols=10></textarea>");
	const area = dom.document.querySelector("textarea")!;
	const rect = area.getBoundingClientRect();
	expect(getTextControlCaretOffset(area, rect.left + 3, rect.top + 2)).toBe(0);
	dom.dispose();
});

test("a press beside a row that scrolls sideways lands in the first text it shows", async () => {
	const {dom} = await open(
		"<ol style=\"display:flex;overflow:hidden;width:12px;margin:0 0 0 20px;" +
		"padding:0;list-style:none\"><li style=\"flex:none;margin-left:-5px\">Web</li>" +
		"<li style=\"flex:none;margin-left:2px\">Reference</li></ol>",
	);
	const {descent, walk} = finders(dom);
	expect(describe(resolve(dom, walk, 3, 0))).toBe("\"Web\"@0");
	expect(describe(resolve(dom, descent, 3, 0))).toBe("\"Reference\"@0");
	dom.dispose();
});

test("a press in a gap between columns lands in the line nearest it, not the box", async () => {
	const {dom} = await open(
		"<div id=cols style=\"display:grid;grid-template-columns:14px 30px;column-gap:4px\">" +
		"<aside><p style=\"margin:0\">ab</p><p style=\"margin:0\">cd</p></aside>" +
		"<main><p style=\"margin:0\">paragraph text</p><p style=\"margin:0\">more of it</p>" +
		"</main></div>",
	);
	const {descent} = finders(dom);
	// Past the side column's box, whose text ends twelve cells back. The
	// paragraph starts three cells on.
	expect(dom.document.elementFromPoint(15, 1)?.id).toBe("cols");
	expect(describe(resolve(dom, descent, 15, 1))).toBe("\"more of it\"@0");
	expect(describe(resolve(dom, descent, 14, 0))).toBe("\"paragraph text\"@0");
	// In the side column's own box the press is in that column.
	expect(describe(resolve(dom, descent, 13, 1))).toBe("\"cd\"@2");
	dom.dispose();
});

test("a box whose rows reach the point does not win over a nearer line", async () => {
	const {dom} = await open(
		"<div style=\"width:30px\"><div style=\"height:8px\">" +
		"<p style=\"margin:0 0 0 8px\">Learn More</p></div>" +
		"<p style=\"margin:-6px 0 0\">want to see ads?</p>" +
		"<div style=\"height:9px\"></div></div>",
	);
	const {descent} = finders(dom);
	// Below both: the tall box ends a row above, its one line is nine up.
	for (const col of [0, 9, 20]) {
		expect(resolve(dom, descent, col, 9)?.node.data).toBe("want to see ads?");
	}
	dom.dispose();
});

test("beside a tall cell the press lands in the nearest line, not the cell's far one", async () => {
	const {dom, terminal} = await open(
		"<section style=\"padding:0 2px\"><p style=\"margin:0\">line above</p>" +
		"<table style=\"border-collapse:collapse;border-spacing:0\">" +
		"<tr><td style=\"padding:0\">Holocene</td></tr>" +
		"<tr><td style=\"padding:0\"><div style=\"height:6px;width:12px\"></div>" +
		"caption below</td></tr></table><p style=\"margin:0\">after</p></section>",
	);
	const {descent} = finders(dom);
	const {document} = dom;
	// Right of the table, beside the blank the second cell starts with.
	expect(document.elementFromPoint(30, 4)?.localName).toBe("section");
	expect(describe(resolve(dom, descent, 30, 4))).toBe("\"Holocene\"@8");
	expect(describe(resolve(dom, descent, 30, 5))).toBe("\"Holocene\"@8");
	expect(describe(resolve(dom, descent, 30, 8))).toBe("\"caption below\"@13");
	// A drag ending there selects from the press to that line's end.
	const selection = dom.window.getSelection()!;
	await send(terminal, "\x1b[<0;7;3M");
	await send(terminal, "\x1b[<32;31;5M");
	await nextFrame(dom);
	expect(selection.toString()).toBe("ocene");
	await send(terminal, "\x1b[<0;31;5m");
	dom.dispose();
});

// In one column: beside another, the nearest line of the column under the
// point is taken over a nearer row of the other.
test("the line found is never farther in rows than the nearest line in the box", async () => {
	for (const [, html, shadows] of SPECIMENS.slice(1, 2)) {
		const {dom} = await open(html, shadows);
		const layout = _(dom).layout;
		const texts: Text[] = [];
		const gather = (root: Document | ShadowRoot): void => {
			const walker = dom.document.createTreeWalker(root, 4);
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				texts.push(node as Text);
			}
			for (const element of root.querySelectorAll("*")) {
				if (element.shadowRoot) {
					gather(element.shadowRoot);
				}
			}
		};
		gather(dom.document);
		const rects = texts.flatMap((text) => lineRects(text));
		const rowsFrom = (rect: DOMRect, y: number): number =>
			y < rect.top ? rect.top - y : y >= rect.bottom ? y - rect.bottom + 1 : 0;
		for (let row = 0; row < ROWS; row++) {
			for (let col = 0; col < COLS; col += 3) {
				const x = col + 0.5;
				const y = row + 0.5;
				const found = layout.caretPositionFromPoint(
					x,
					y,
					dom.document.body,
					true,
				);
				expect(found).not.toBe(null);
				const nearest = Math.min(...rects.map((rect) => rowsFrom(rect, y)));
				const taken = Math.min(
					...lineRects(found!.node).map((rect) => rowsFrom(rect, y)),
				);
				expect(`${col},${row} ${taken}`).toBe(`${col},${row} ${nearest}`);
			}
		}
		dom.dispose();
	}
});

test("a pointer moving along a row never moves the focus back", async () => {
	const {dom} = await open(
		"<div style=\"padding:1px 4px\"><p style=\"margin:0\">one two three <b>four</b> five</p>" +
			"<p style=\"margin:1px 0\">six <i>seven</i> eight nine ten eleven twelve thirteen" +
			" fourteen fifteen sixteen seventeen eighteen</p></div>",
	);
	const {descent} = finders(dom);
	const selection = dom.window.getSelection()!;
	for (let row = 0; row < 7; row++) {
		let previous: Caret = null;
		for (let col = 0; col < COLS; col++) {
			const found = resolve(dom, descent, col + 0.5, row + 0.5);
			expect(found).not.toBe(null);
			if (previous !== null) {
				selection.setBaseAndExtent(
					previous.node,
					previous.offset,
					found!.node,
					found!.offset,
				);
				expect(`${col},${row} ${selection.direction}`)
					.not.toBe(`${col},${row} backward`);
			}
			previous = found;
		}
	}
	dom.dispose();
});

async function send(terminal: MockProcess, data: string): Promise<void> {
	(terminal.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
		"data",
		Buffer.from(data),
	);
	await inputDispatched();
}

test("a drag from a heading toward a side column follows into the text under the pointer", async () => {
	const {dom, terminal} = await open(SPECIMENS[0][1]);
	const selection = dom.window.getSelection()!;
	// The press is past the heading's text, on its row. The move is over
	// the side column, a row above its first line.
	await send(terminal, "\x1b[<0;40;1M");
	await nextFrame(dom);
	expect(selection.anchorNode?.textContent).toBe("heading");
	await send(terminal, "\x1b[<32;52;3M");
	await nextFrame(dom);
	expect(selection.focusNode?.textContent).toBe("toc a");
	expect(selection.isCollapsed).toBe(false);
	expect(selection.toString()).toContain("first paragraph");
	await send(terminal, "\x1b[<0;52;3m");
	dom.dispose();
});

test("a point in a gap of a box of many rows reads the lines near it", async () => {
	const rows = Array.from({length: 1500}, (_, index) =>
		`<li><a href="#${index}">row ${index}</a><i style="position:absolute;left:40px">` +
			`n${index}</i></li>`)
		.join("");
	const {dom} = await open(
		"<div id=page style=\"display:grid;grid-template-columns:14px 20px;column-gap:6px\">" +
		`<ul style="margin:0;padding:0;list-style:none">${rows}</ul>` +
		"<main><p style=\"margin:0\">the body of the page</p></main></div>",
	);
	const layout = _(dom).layout as unknown as {
		lineFragments(node: Node): unknown[];
		caretPositionFromPoint: Find;
	};
	const read = layout.lineFragments.bind(layout);
	let reads = 0;
	layout.lineFragments = (node) => {
		reads++;
		return read(node);
	};
	const page = dom.document.getElementById("page")!;
	// In the gap between the columns, a thousand rows down.
	const found = layout.caretPositionFromPoint(16.5, 1000.5, page, true);
	expect(found?.node.data).toBe("row 1000");
	expect(reads).toBeLessThan(30);
	dom.dispose();
});

test("without clamping only what is on the point's row is taken", async () => {
	const {dom} = await open(
		"<div id=lines style=\"height:3px\">one line</div>" +
		"<section id=boxes><p style=\"margin:0\">a box</p>" +
		"<div style=\"height:2px\"></div><p style=\"margin:0\">another</p></section>",
	);
	const layout = _(dom).layout;
	const lines = dom.document.getElementById("lines")!;
	const boxes = dom.document.getElementById("boxes")!;
	expect(layout.caretPositionFromPoint(2.5, 0.5, lines)?.node.data)
		.toBe("one line");
	expect(layout.caretPositionFromPoint(2.5, 1.5, lines)).toBe(null);
	expect(layout.caretPositionFromPoint(2.5, 1.5, lines, true)?.node.data)
		.toBe("one line");
	expect(layout.caretPositionFromPoint(2.5, 4.5, boxes)).toBe(null);
	expect(layout.caretPositionFromPoint(2.5, 4.5, boxes, true)?.node.data)
		.toBe("a box");
	expect(layout.caretPositionFromPoint(2.5, 5.5, boxes, true)?.node.data)
		.toBe("another");
	dom.dispose();
});
