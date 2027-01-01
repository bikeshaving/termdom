/**
 * Inline Element Rendering Tests
 *
 * Tests for inline and inline-block element rendering in the terminal.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {LayoutNode} from "../src/internal/layoutsolver.ts";
import {_} from "../src/internal/slots.ts";
import {MockProcess, nextFrame} from "./test-utils";

function getHeight(_dom: TermDOM, el: Element): number | undefined {
	const rect = (el as HTMLElement).getBoundingClientRect();
	return rect.width > 0 || rect.height > 0 ? rect.height : undefined;
}

test("a bordered inline-block in a flex ROW is not double-counted in height", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex\"><span>x</span>" +
		"<div id=\"box\" style=\"display:inline-block;border:1px solid;flex-grow:1\">y</div></div>";
	await nextFrame(dom);
	expect(getHeight(dom, dom.document.getElementById("box")!)).toBe(3);
	dom.dispose();
});

// A flex or grid item is blockified (css-display-3 §2.7), so each
// inline-level display sizes as its block form does: 1 cell of text, 2
// of padding a side and 1 of border, 7 wide and 5 tall.
test("an inline-level flex or grid item counts its padding and border once", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const sizes: string[] = [];
	for (const parent of ["display:flex", "display:grid;justify-items:start"]) {
		for (const display of ["inline-block", "inline-flex", "inline-grid"]) {
			dom.document.body.innerHTML =
				`<div style="${parent};align-items:start"><div id="box" ` +
				`style="display:${display};padding:1px 2px;border:1px solid">` +
				"<span>x</span></div></div>";
			await nextFrame(dom);
			const rect = dom.document.getElementById("box")!.getBoundingClientRect();
			const span = dom.document.querySelector("span")!.getBoundingClientRect();
			sizes.push(
				`${parent} ${display}: ${rect.width}x${rect.height} ` +
				`at ${span.x - rect.x},${span.y - rect.y}`,
			);
		}
	}
	expect(sizes).toEqual([
		"display:flex inline-block: 7x5 at 3,2",
		"display:flex inline-flex: 7x5 at 3,2",
		"display:flex inline-grid: 7x5 at 3,2",
		"display:grid;justify-items:start inline-block: 7x5 at 3,2",
		"display:grid;justify-items:start inline-flex: 7x5 at 3,2",
		"display:grid;justify-items:start inline-grid: 7x5 at 3,2",
	]);
	dom.dispose();
});

// overflow:hidden drops the automatic minimum (css-flexbox-1 §4.5), so
// the button shrinks toward 0, and stops at its 2 cells of padding and
// 2 of border a side, as a block would.
test("a shrinking inline-block flex item stops at its padding and border", async () => {
	const terminal = new MockProcess({cols: 40, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex;width:8px\">" +
		"<button style=\"padding:0 2px;border:1px solid;overflow:hidden\">" +
		"Today</button><span style=\"flex-shrink:0\">Nov 2026</span></div>";
	await nextFrame(dom);
	const button = dom.document.querySelector("button")!.getBoundingClientRect();
	expect(button.width).toBe(6);
	dom.dispose();
});

// css-sizing-3 §5.2.1: while the flex item's width is being found, a
// percentage of it is auto, so the input asks for its size attribute's
// 20 columns, and then fills the 20 the item gets.
test("a width:100% input sizes its auto-width flex item as an auto input would", async () => {
	const terminal = new MockProcess({cols: 60, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex\"><div id=\"item\">" +
		"<input style=\"width:100%;border:none\" value=\"11/9/2026\"></div>" +
		"<span>Month</span></div>";
	await nextFrame(dom);
	const item = dom.document.getElementById("item")!.getBoundingClientRect();
	const input = dom.document.querySelector("input")!.getBoundingClientRect();
	expect(item.width).toBe(20);
	expect(input.width).toBe(20);
	dom.dispose();
});

test("an empty rows=1 textarea in a flex ROW is 3 rows: content + border", async () => {
	const terminal = new MockProcess({cols: 118, rows: 30});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex\"><span>› </span>" +
		"<textarea rows=\"1\" placeholder=\"message ch.at…\" style=\"flex-grow:1\"></textarea></div>";
	await nextFrame(dom);
	expect(getHeight(dom, dom.document.querySelector("textarea")!)).toBe(3);
	dom.dispose();
});

test("a flex-grow textarea wraps its value at the grown width, not its flex-basis", async () => {
	const terminal = new MockProcess({cols: 60, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex\"><span>x</span>" +
		"<textarea style=\"flex-grow:1\"></textarea></div>";
	const ta = dom.document.querySelector("textarea") as HTMLTextAreaElement;
	ta.value = "Testing this out from a wide flex composer";
	await nextFrame(dom);
	// The whole phrase fits inside the grown ~58-col box: one line, intact.
	expect(terminal.getVisibleText()).toContain(
		"Testing this out from a wide flex composer",
	);
	dom.dispose();
});

test("a flex-shrink inline-block wraps its content at the shrunk width, not its basis", async () => {
	const terminal = new MockProcess({cols: 20, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex;width:20ch\">" +
		"<div id=\"box\" style=\"display:inline-block;width:40ch\">aaaa bbbb cccc dddd eeee ffff</div></div>";
	await nextFrame(dom);
	// 29 columns of text in a box shrunk from 40ch to the container's 20:
	// two lines at the USED width, not one overflowing line at the basis.
	expect(getHeight(dom, dom.document.getElementById("box")!)).toBe(2);
	dom.dispose();
});

test("a max-width-capped inline-block wraps its content at the capped width", async () => {
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div><div id=\"box\" style=\"display:inline-block;max-width:10ch\">aa bb cc dd</div></div>";
	await nextFrame(dom);
	// 11 columns of text capped at 10: the content re-wraps inside the cap
	// instead of overflowing a box whose reported width was merely clamped.
	expect(getHeight(dom, dom.document.getElementById("box")!)).toBe(2);
	dom.dispose();
});

test("inline-block elements render side by side", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const container = document.createElement("div");
	document.body.appendChild(container);

	const block1 = document.createElement("div");
	block1.style.display = "inline-block";
	block1.style.backgroundColor = "red";
	block1.style.color = "white";
	block1.textContent = "Block1";
	container.appendChild(block1);

	const block2 = document.createElement("div");
	block2.style.display = "inline-block";
	block2.style.backgroundColor = "blue";
	block2.style.color = "white";
	block2.textContent = "Block2";
	container.appendChild(block2);

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();
	const output = terminal.getStaticANSI();

	// Both blocks should appear on the same line
	expect(visibleText).toContain("Block1Block2");

	// Check that they have different background colors
	expect(output).toContain("\x1b[38;2;255;255;255;48;2;255;0;0m"); // white text on red background
	expect(output).toContain("\x1b[48;2;0;0;255m"); // blue background

	expect(output).toMatchSnapshot();

	dom.dispose();
});

test("inline-block elements with padding", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const block = document.createElement("div");
	block.style.display = "inline-block";
	block.style.backgroundColor = "green";
	block.style.color = "white";
	block.style.padding = "1px 2px";
	block.textContent = "Padded";
	document.body.appendChild(block);

	await nextFrame(dom);

	const output = terminal.getStaticANSI();
	const lines = output.trim().split("\n");

	// Should have 3 lines (1px top padding + content + 1px bottom padding)
	expect(lines.length).toBeGreaterThanOrEqual(3);

	// Each line should show padding (2px left + content + 2px right)
	const contentLine = lines.find((line) => line.includes("Padded"));
	expect(contentLine).toBeDefined();
	// The content should have spaces around it (accounting for ANSI codes)
	expect(contentLine).toContain("  "); // Check for spaces (padding)
	expect(contentLine).toContain("Padded"); // Check for content

	expect(output).toMatchSnapshot();

	dom.dispose();
});

test("inline-block elements with margins", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const block1 = document.createElement("div");
	block1.style.display = "inline-block";
	block1.style.backgroundColor = "red";
	block1.style.color = "white";
	block1.style.marginRight = "3px";
	block1.textContent = "First";
	document.body.appendChild(block1);

	const block2 = document.createElement("div");
	block2.style.display = "inline-block";
	block2.style.backgroundColor = "blue";
	block2.style.color = "white";
	block2.textContent = "Second";
	document.body.appendChild(block2);

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();

	// Should have 3 spaces between blocks due to marginRight: "3px"
	expect(visibleText).toContain("First   Second");

	expect(terminal.getStaticANSI()).toMatchSnapshot();

	dom.dispose();
});

test("inline-block elements wrapping to multiple lines", async () => {
	const terminal = new MockProcess({cols: 20, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const words = ["First", "Second", "Third", "Fourth", "Fifth"];

	for (const word of words) {
		const block = document.createElement("div");
		block.style.display = "inline-block";
		block.style.backgroundColor = "darkblue";
		block.style.color = "white";
		block.style.margin = "0 1px";
		block.textContent = word;
		document.body.appendChild(block);
	}

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();
	const lines = visibleText.split("\n").filter((line) => line.trim());

	// With 20 columns and margins, elements should wrap to multiple lines
	expect(lines.length).toBeGreaterThan(1);

	// Each line should contain one or more complete words
	for (const word of words) {
		expect(visibleText).toContain(word);
	}

	expect(terminal.getStaticANSI()).toMatchSnapshot();

	dom.dispose();
});

test("mixed inline and inline-block elements", async () => {
	const terminal = new MockProcess({cols: 50, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const text1 = document.createElement("span");
	text1.textContent = "Regular ";
	text1.style.color = "yellow";
	document.body.appendChild(text1);

	const block = document.createElement("div");
	block.style.display = "inline-block";
	block.style.backgroundColor = "purple";
	block.style.color = "white";
	block.style.padding = "0 1px";
	block.textContent = "inline-block";
	document.body.appendChild(block);

	const text2 = document.createElement("span");
	text2.textContent = " text";
	text2.style.color = "cyan";
	document.body.appendChild(text2);

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();

	// All elements should appear on the same line with padding spacing
	// inline-block has 1px padding on each side, creating extra spaces
	expect(visibleText.trim()).toBe("Regular  inline-block  text");

	const output = terminal.getStaticANSI();
	// Check color transitions (now without white background forcing)
	expect(output).toContain("\x1b[38;2;255;255;0m"); // yellow text
	expect(output).toContain("48;2;128;0;128"); // purple background (may be combined with other codes)
	expect(output).toContain("38;2;0;255;255"); // cyan text (may have background reset after)

	expect(output).toMatchSnapshot();

	dom.dispose();
});

test("nested inline-block elements", async () => {
	const terminal = new MockProcess({cols: 50, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const outer = document.createElement("div");
	outer.style.display = "inline-block";
	outer.style.backgroundColor = "navy";
	outer.style.padding = "1px";
	document.body.appendChild(outer);

	const inner1 = document.createElement("span");
	inner1.textContent = "Nested ";
	inner1.style.color = "white";
	outer.appendChild(inner1);

	const inner2 = document.createElement("div");
	inner2.style.display = "inline-block";
	inner2.style.backgroundColor = "red";
	inner2.style.color = "white";
	inner2.style.padding = "0 1px";
	inner2.textContent = "block";
	outer.appendChild(inner2);

	await nextFrame(dom);

	const output = terminal.getStaticANSI();

	// Should show nested structure with proper backgrounds
	expect(output).toContain("\x1b[48;2;0;0;128m"); // navy background for outer
	expect(output).toContain("48;2;255;0;0"); // red background for inner (may be combined with other codes)

	expect(output).toMatchSnapshot();

	dom.dispose();
});

test("inline-block with explicit width", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const block1 = document.createElement("div");
	block1.style.display = "inline-block";
	block1.style.width = "10px";
	block1.style.backgroundColor = "green";
	block1.style.color = "white";
	block1.style.textAlign = "center";
	block1.textContent = "Fixed";
	document.body.appendChild(block1);

	const block2 = document.createElement("div");
	block2.style.display = "inline-block";
	block2.style.backgroundColor = "blue";
	block2.style.color = "white";
	block2.textContent = "Auto";
	document.body.appendChild(block2);

	await nextFrame(dom);

	const output = terminal.getStaticANSI();
	const visibleText = terminal.getVisibleText();

	// The first block is 10 cells wide, with "Fixed" centered in it as its
	// text-align asks: 2.5 cells either side, rounded as a block rounds it.
	expect(visibleText).toContain("   Fixed  Auto");

	expect(output).toMatchSnapshot();

	dom.dispose();
});

test("inline-block with height", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const block1 = document.createElement("div");
	block1.style.display = "inline-block";
	block1.style.height = "3px";
	block1.style.backgroundColor = "darkgreen";
	block1.style.color = "white";
	block1.textContent = "Tall";
	document.body.appendChild(block1);

	const block2 = document.createElement("div");
	block2.style.display = "inline-block";
	block2.style.backgroundColor = "darkred";
	block2.style.color = "white";
	block2.textContent = "Normal";
	document.body.appendChild(block2);

	await nextFrame(dom);

	const output = terminal.getStaticANSI();
	const lines = output.trim().split("\n");

	// Tall block should occupy 3 lines (height: "3px")
	const greenBackgroundLines = lines.filter(
		(line) => line.includes("48;2;0;100;0m"), // darkgreen background
	);
	expect(greenBackgroundLines.length).toBe(3);

	expect(output).toMatchSnapshot();

	dom.dispose();
});

test("inline-block with borders", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const block = document.createElement("div");
	block.style.display = "inline-block";
	block.style.border = "1px solid red";
	block.style.padding = "1px";
	block.style.backgroundColor = "black";
	block.style.color = "white";
	block.textContent = "Bordered";
	document.body.appendChild(block);

	await nextFrame(dom);

	const output = terminal.getStaticANSI();

	// Should have border box drawing characters
	expect(output).toContain("┌"); // top border
	expect(output).toContain("└"); // bottom border

	expect(output).toMatchSnapshot();

	dom.dispose();
});

test("an empty inline flex item measures zero, not its next sibling's width", async () => {
	// An empty inline element that is a flex item was collecting its *next
	// sibling's* content: the tree walker, when its currentNode was the root and
	// the root had no children, fell through to the root's next sibling and
	// escaped the subtree. So an empty <span> before <span>ABC</span> reported
	// width 3, shoving everything after it -- which is exactly what broke a
	// progress bar whenever its fill or track emptied (0% and 100%).
	const terminal = new MockProcess({cols: 40, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div style=\"display:flex\"><span></span><span>ABC</span><span>XY</span></div>";
	await nextFrame(dom);

	const spans = [...dom.document.querySelectorAll("span")];
	const rect = (i: number) => spans[i].getBoundingClientRect();

	// The empty span occupies nothing, and the others pack from the start.
	expect(rect(0).width).toBe(0);
	expect(rect(1).left).toBe(0);
	expect(rect(1).width).toBe(3);
	expect(rect(2).left).toBe(3);
	expect(rect(2).width).toBe(2);

	dom.dispose();
});

test("a progress bar stays intact when its fill or track empties", async () => {
	// The 0% and 100% frames put an empty span first or in the middle of a flex
	// row. The fill and track must always tile to a constant width, with the
	// percent immediately after -- no gap opening up, nothing shoved off.
	const terminal = new MockProcess({cols: 50, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex\">" +
		"<span id=\"fill\"></span><span id=\"track\"></span><span id=\"pct\"></span>" +
		"</div>";
	const fill = dom.document.getElementById("fill")!;
	const track = dom.document.getElementById("track")!;
	const pct = dom.document.getElementById("pct")!;

	const frame = async (p: number) => {
		const width = 30;
		const filled = Math.round((p / 100) * width);
		fill.textContent = "█".repeat(filled);
		track.textContent = "░".repeat(width - filled);
		pct.textContent = `${p}%`;
		await nextFrame(dom);
	};

	for (const p of [0, 50, 100]) {
		await frame(p);
		// fill starts at 0, track directly follows it, percent directly follows the
		// track -- the bar tiles to exactly 30 cells regardless of where the split is.
		expect(fill.getBoundingClientRect().left).toBe(0);
		expect(track.getBoundingClientRect().left).toBe(
			fill.getBoundingClientRect().width,
		);
		expect(pct.getBoundingClientRect().left).toBe(30);
	}

	dom.dispose();
});

// The placeholder an inline-block sits on advances by its margin box.
// Its rect, and so its outline and background, are the border box.
test("an inline-block's margins stay outside its box", async () => {
	for (const [css, left] of [
		["button { margin-right: 2ch; }", [0, 11]],
		["button + button { margin-left: 2ch; }", [0, 11]],
	] as const) {
		const terminal = new MockProcess({cols: 40, rows: 4});
		const dom = new TermDOM({
			transport: terminal.transport,
			html: `<!doctype html><style>${css}</style><div><button>Allow</button><button>Deny</button></div>`,
		});
		await nextFrame(dom);
		const [allow, deny] = dom.document.querySelectorAll("button");
		allow.focus();
		await nextFrame(dom);
		expect(allow.getBoundingClientRect().left).toBe(left[0]);
		expect(allow.getBoundingClientRect().width).toBe(9);
		expect(deny.getBoundingClientRect().left).toBe(left[1]);
		expect(deny.getBoundingClientRect().width).toBe(8);
		expect(terminal.getVisibleText()).toContain("[ Allow ]  [ Deny ]");
		// The focus covers the box and not the margin beside it.
		const row = (terminal as any).terminal.buffer.active.getLine(0);
		const shown = Array.from({length: 13}, (_, col) =>
			Boolean(row.getCell(col).isInverse()));
		expect(shown.indexOf(false)).toBe(9);
		expect(shown.slice(9).some(Boolean)).toBe(false);
		dom.dispose();
	}
});

// css2 §10.3.9 and §10.3.5: an auto-width inline-block shrinks to fit,
// its content's widest line capped at the width the line offers.
test("an auto-width inline-block wraps within the width it is offered", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 60, rows: 20}).transport,
	});
	const text =
		"This purchase will appear on your credit card statement for your " +
		"card ending in four and so on.";
	dom.document.body.innerHTML =
		`<div style="width: 40ch"><div id="text" style="display: inline-block">` +
		`${text}</div></div>` +
		`<div id="short" style="display: inline-block">short</div>` +
		`<div style="display: inline-block" id="host"><table><tr><td><div>` +
		`<p>${text}</p><table width="100%"><tr><td></td></tr></table></div>` +
		"</td></tr></table></div>";
	const width = (id: string) =>
		dom.document.getElementById(id)!.getBoundingClientRect().width;
	expect(width("text")).toBe(40);
	expect(width("short")).toBe(5);
	expect(width("host")).toBe(60);
	dom.dispose();
});

// A line's first inline-block does not lend its style to the line: a
// percentage max-width counts from the block, and a border is drawn once.
test("an inline-block starting a line sizes against the block it is in", () => {
	const terminal = new MockProcess({cols: 100, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"width: 80px\"><div id=\"capped\" " +
		"style=\"display: inline-block; width: 50%; max-width: 50%\">a</div></div>" +
		"<div style=\"width: 80px\"><div id=\"full\" " +
		"style=\"display: inline-block; width: 100%; max-width: 50%\">a</div></div>" +
		"<div id=\"floored\" style=\"display: inline-block; width: 10px; " +
		"max-width: 20px; min-width: 30px\">a</div>" +
		"<div id=\"line\"><div id=\"framed\" style=\"display: inline-block; " +
		"margin-left: 5px; border: 1px solid\">b</div>c</div>";
	const rect = (id: string) =>
		document.getElementById(id)!.getBoundingClientRect();
	expect(rect("capped").width).toBe(40);
	expect(rect("full").width).toBe(40);
	expect(rect("floored").width).toBe(30);
	expect(rect("line").height).toBe(3);
	expect(rect("framed").left).toBe(5);
	dom.dispose();
});

// A line's boxes start where text-align puts them, and the geometry
// APIs report them there, as the painter draws them.
test("text-align moves an inline-block's rect with its paint", async () => {
	const terminal = new MockProcess({cols: 105, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"width: 100px; text-align: center\"><div id=\"box\" " +
		"style=\"display: inline-block; width: 48px; text-align: left\">" +
		"<span id=\"text\">Learner</span></div></div>";
	await dom.attach();
	await nextFrame(dom);
	expect(terminal.getVisibleText().split("\n")[0].indexOf("Learner")).toBe(26);
	expect(document.getElementById("box")!.getBoundingClientRect().left)
		.toBe(26);
	expect(document.getElementById("text")!.getBoundingClientRect().left)
		.toBe(26);
	expect(document.elementFromPoint(27, 0)?.id).toBe("text");
	expect(document.elementFromPoint(2, 0)?.id).not.toBe("text");
	dom.dispose();
});

// A space is as wide as its font, and at font-size 0 takes no room, so
// columns that fill their row still fit with whitespace between them.
test("whitespace between columns takes no room at font-size 0", () => {
	const terminal = new MockProcess({cols: 120, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const column = (id: string, width: number) =>
		`<div id="${id}" style="display: inline-block; width: ${width}px; ` +
		`font-size: 1px">${id}</div>`;
	for (const [size, wraps] of [["0px", false], ["1px", true]] as const) {
		document.body.innerHTML =
			`<div style="width: 70px; font-size: ${size}">\n` +
			`${column("a", 33)}\n${column("b", 4)}\n${column("c", 33)}\n</div>`;
		const top = document.getElementById("c")!.getBoundingClientRect().top;
		expect(top > 0).toBe(wraps);
	}
	dom.dispose();
});

// css2 §10.8.1: an atomic inline sits with its baseline on the line's, so
// the text beside it lines up with its last line of text, an
// inline-table's first, or the bottom edge of a box that clips.
async function lineRows(html: string): Promise<string[]> {
	const terminal = new MockProcess({cols: 30, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	const rows = terminal.getPlainText()
		.split("\n")
		.map((line) => line.replace(/\s+$/, ""))
		.filter((line) => line !== "");
	dom.dispose();
	return rows;
}

test("text beside an inline-block sits on its last line", async () => {
	expect(
		await lineRows(
			"before <span style=\"display: inline-block\"><div>one</div>" +
				"<div>two</div></span> after",
		),
	).toEqual(["       one", "before two after"]);
});

test("vertical-align: top puts an inline-block's top on the line's", async () => {
	expect(
		await lineRows(
			"before <span style=\"display: inline-block; vertical-align: top\">" +
				"<div>one</div><div>two</div></span> after",
		),
	).toEqual(["before one after", "       two"]);
});

test("text beside an inline-table sits on its first row", async () => {
	expect(
		await lineRows(
			"before <span style=\"display: inline-table\">" +
				"<span style=\"display: table-row\"><span style=\"display: table-cell\">" +
				"one</span></span><span style=\"display: table-row\">" +
				"<span style=\"display: table-cell\">two</span></span></span> after",
		),
	).toEqual(["before one after", "       two"]);
});

test("text beside an inline-block that clips sits on its bottom edge", async () => {
	expect(
		await lineRows(
			"before <span style=\"display: inline-block; overflow: hidden\">" +
				"<div>one</div><div>two</div><div>three</div></span> after",
		),
	).toEqual(["       one", "       two", "before three after"]);
});

test("an inline-block's boxes stay laid out through changes elsewhere", async () => {
	const proc = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: proc.transport});
	dom.document.body.innerHTML =
		"<p>before <span style=\"display: inline-block\"><div>a " +
		"<span style=\"display: inline-block\"><div id=inside><b>one</b></div>" +
		"<div id=two>two</div></span> b</div></span> after</p>" +
		"<p id=elsewhere>status</p>";
	await nextFrame(dom);
	dom.document.getElementById("two")!.textContent = "three";
	await nextFrame(dom);
	const inside = dom.document.getElementById("inside")!;
	const invalidate = LayoutNode.prototype.invalidate;
	const touched: unknown[] = [];
	// The page's own boxes, not those of the layout the test checks build.
	const pool = _(dom).layout.cachePool;
	LayoutNode.prototype.invalidate = function (this: LayoutNode) {
		if (
			this.pool === pool &&
			this.owner !== null &&
			inside.contains(this.owner as Node)
		) {
			touched.push(this.owner);
		}
		invalidate.call(this);
	};
	try {
		for (const text of ["1%", "2%", "3%"]) {
			dom.document.getElementById("elsewhere")!.textContent = text;
			await nextFrame(dom);
		}
	} finally {
		LayoutNode.prototype.invalidate = invalidate;
	}
	expect(touched).toEqual([]);
	dom.dispose();
});

test("an inline-block holding blocks that becomes inline-flex lays them out as flex items, and back", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
	});
	dom.document.body.innerHTML =
		"<div id=box style='display:inline-block'><div id=a>a ccc</div><div id=b>eeeee bb</div></div>";
	await nextFrame(dom);
	const box = dom.document.getElementById("box")!;
	const b = dom.document.getElementById("b")!;
	expect([b.getBoundingClientRect().x, b.getBoundingClientRect().y]).toEqual([
		0,
		16,
	]);
	box.style.display = "inline-flex";
	await nextFrame(dom);
	expect([b.getBoundingClientRect().x, b.getBoundingClientRect().y]).toEqual([
		40,
		0,
	]);
	box.style.display = "inline-block";
	await nextFrame(dom);
	expect([b.getBoundingClientRect().x, b.getBoundingClientRect().y]).toEqual([
		0,
		16,
	]);
	dom.dispose();
});

// Cells of 8 by 16 CSS pixels. Padding and border come to 6 columns and
// 4 rows.
test("an inline-block's sizes and bounds measure the box box-sizing names", async () => {
	const terminal = new MockProcess({cols: 60, rows: 20});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
	});
	const edges = "padding: 16px 8px; border: 16px solid";
	const words = "<i>aaa bbb ccc ddd</i>";
	const cases = [
		`<span id=x style="display: inline-block; width: 64px; height: 32px"></span>`,
		`<span id=x style="display: inline-block; min-width: 64px; min-height: 32px"></span>`,
		`<span id=x style="display: inline-block; max-width: 64px">${words}</span>`,
		`<span id=x style="display: inline-block; max-height: 16px">${words}</span>`,
		`<div style="width: 400px"><span id=x style="display: inline-block; width: 50%"></span></div>`,
		`<span id=x style="display: inline-flex; height: 32px"><i style="height: 100%">x</i></span>`,
		`<input id=x style="width: 64px; height: 32px">`,
		`<input id=x type=image style="width: 64px; height: 32px">`,
	];
	const sizes: Record<string, string[]> = {};
	for (const sizing of ["content-box", "border-box"]) {
		sizes[sizing] = [];
		for (const html of cases) {
			dom.document.body.innerHTML =
				`<style>#x { ${edges}; box-sizing: ${sizing} }</style>${html}`;
			await nextFrame(dom);
			const element = dom.document.getElementById("x")!;
			const {width, height} = element.getBoundingClientRect();
			const words = element.querySelector("i")?.getBoundingClientRect();
			sizes[sizing].push(
				`${width}x${height}` +
				(words ? ` text ${words.width}x${words.height}` : ""),
			);
		}
	}
	expect(sizes).toEqual({
		"content-box": [
			"112x96",
			"112x96",
			"112x96 text 56x32",
			"168x80 text 120x16",
			"248x64",
			"56x96 text 8x32",
			"112x96",
			"112x96",
		],
		"border-box": [
			"64x64",
			"64x64",
			"64x128 text 24x64",
			"168x64 text 120x16",
			"200x64",
			"56x64 text 8x0",
			"64x64",
			"64x64",
		],
	});
	dom.dispose();
});

test("a flex or grid item written inline-block lays its content out in the width it is given", async () => {
	const column = "display: flex; flex-direction: column";
	const cases: Array<[container: string, item: string, width: number]> = [
		[column, "", 40],
		[column, "padding: 0 2ch", 36],
		[column, "margin: 0 3ch", 34],
		[column, "width: 50%", 20],
		[column, "max-width: 50%", 20],
		[`${column}; align-items: flex-start`, "", 5],
		["display: grid", "", 40],
		["display: grid", "width: 50%", 20],
		["display: grid; grid-template-columns: 1fr 1fr", "", 20],
		["display: grid; justify-items: start", "", 5],
		["display: flex", "flex: 1", 40],
		["display: flex", "flex: 1; max-width: 50%", 20],
	];
	for (const [container, item, width] of cases) {
		for (const content of ["display: block", "display: flex"]) {
			const dom = new TermDOM({
				transport: new MockProcess({cols: 60, rows: 10}).transport,
			});
			dom.document.body.innerHTML =
				`<div style="width: 40ch; ${container}">` +
				`<div style="display: inline-block; ${item}">` +
				`<div id=content style="${content}">Email</div></div></div>`;
			await nextFrame(dom);
			const box = dom.document.getElementById("content")!;
			expect([container, item, content, box.getBoundingClientRect().width])
				.toEqual([container, item, content, width]);
			dom.dispose();
		}
	}
});

test("vertical-align: middle puts a box's middle on the text's row", async () => {
	const box = (id: string, rows: number) =>
		`<span id=${id} style="display: inline-block; vertical-align: middle;` +
		` width: 2ch; height: ${rows * 16}px"></span>`;
	const cases: Array<[a: number, b: number, tops: [number, number, number]]> = [
		// Tops, in rows, of the text and of a box each of a and b rows.
		[1, 1, [0, 0, 0]],
		[1, 2, [0, 0, 0]],
		[3, 1, [1, 0, 1]],
		[3, 2, [1, 0, 1]],
		[2, 3, [1, 1, 0]],
		[5, 3, [2, 0, 1]],
		[4, 2, [1, 0, 1]],
	];
	for (const [a, b, tops] of cases) {
		const dom = new TermDOM({
			html:
				"<!DOCTYPE html><html><body style=\"margin: 0\"><div><b id=text>x</b>" +
				`${box("a", a)}${box("b", b)}</div></body></html>`,
			transport: new MockProcess({cols: 20, rows: 8}).transport,
			cellSize: {width: 8, height: 16},
		});
		await nextFrame(dom);
		const top = (id: string) =>
			dom.document.getElementById(id)!.getBoundingClientRect().top / 16;
		expect([a, b, [top("text"), top("a"), top("b")]]).toEqual([a, b, tops]);
		dom.dispose();
	}
});

for (const [name, box, inner] of [
	["positioned", "", "position: absolute; top: 0; right: 0"],
	["transformed", "transform: translateX(1ch)", "position: fixed; top: 1lh"],
	["with no insets", "", "position: absolute"],
]) {
	test(`a box an inline-block contains moves with a scroller outside: ${name}`, async () => {
		const terminal = new MockProcess({cols: 30, rows: 10});
		const dom = new TermDOM({
			transport: terminal.transport,
			html:
				"<main style='overflow: auto; height: 4lh'>top<br>" +
				`<b style="display: inline-block; position: relative; ${box}">` +
				`x<br>y<i style="${inner}">@</i></b>` +
				"<p style='height: 20lh'></p></main>",
		});
		await dom.attach();
		await nextFrame(dom);
		const {document} = dom;
		const main = document.querySelector("main")!;
		const top = (): number =>
			document.querySelector("i")!.getBoundingClientRect().y;
		const row = (): number => terminal.getPlainText().split("\n")
			.findIndex((line) => line.includes("@"));
		const start = top();
		expect(row()).toBe(start);
		main.scrollTop = 1;
		expect(top()).toBe(start - 1);
		await nextFrame(dom);
		expect(row()).toBe(start - 1);
		// A layout made while scrolled doesn't keep the scrolling.
		document.querySelector("b")!.style.paddingRight = "1ch";
		expect(top()).toBe(start - 1);
		main.scrollTop = 0;
		expect(top()).toBe(start);
		await nextFrame(dom);
		expect(row()).toBe(start);
		dom.dispose();
	});
}

test("a fixed box in a transformed one passes a positioned box between", async () => {
	const terminal = new MockProcess({cols: 30, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		html:
			"<div style='transform: translateX(2ch); padding: 1lh 2ch'>" +
			"<section style='position: relative; padding-top: 2lh'>row" +
			"<i style='position: fixed; top: 1lh; left: 0'>@</i></section></div>",
	});
	await dom.attach();
	await nextFrame(dom);
	const outer = dom.document.querySelector("div")!.getBoundingClientRect();
	const {x, y} = dom.document.querySelector("i")!.getBoundingClientRect();
	expect([x, y]).toEqual([outer.x, outer.y + 1]);
	dom.dispose();
});

for (const [name, open, close] of [
	["an inline-block", "<u style='display: inline-block'>", "</u>"],
	[
		"two inline-blocks",
		"<u style='display: inline-block'><u style='display: inline-block'>",
		"</u></u>",
	],
	["an inline-flex", "<u style='display: inline-flex'>", "</u>"],
]) {
	test(`an absolute box keeps to its positioned inline-block inside ${name}`, async () => {
		const terminal = new MockProcess({cols: 30, rows: 8});
		const dom = new TermDOM({
			transport: terminal.transport,
			html:
				`<div>one<br>two</div><p style="margin: 0">&gt;${open}` +
				"<b style='display: inline-block; position: relative; width: 5ch'>ab" +
				"<i style='position: absolute; top: 0; right: 0'>@</i></b>" +
				`${close}</p>`,
		});
		await dom.attach();
		await nextFrame(dom);
		expect(terminal.getPlainText().split("\n").map((line) => line.trim()))
			.toContain(">ab  @");
		dom.dispose();
	});
}

test("an edited rule moves the inline in a block in an inline-block", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const dom = new TermDOM({
		transport: terminal.transport,
		html:
			"<style>span { padding-left: 2ch }</style>" +
			"<div style='display: inline-block'><p style='margin: 0'>a" +
			"<span>b</span></p></div>",
	});
	await dom.attach();
	await nextFrame(dom);
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe("a  b");
	const [rule] = dom.document.styleSheets[0].cssRules;
	(rule as CSSStyleRule).style.paddingLeft = "0";
	await nextFrame(dom);
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe("ab");
	dom.dispose();
});

test("an inline-level flex or grid item lays out as its block-level twin", () => {
	const lay = (container: string, display: string, style: string) => {
		const dom = new TermDOM({
			transport: new MockProcess({cols: 40, rows: 20}).transport,
			cellSize: {width: 8, height: 16},
			html:
				`<div style="display:${container}"><p>ab</p>` +
				`<b style="display:${display};${style}">one two` +
				"<span style='padding:0 8px'>three</span><i>four<br>five</i></b></div>",
		});
		const boxes = [...dom.document.body.querySelectorAll("*")].map((element) =>
			[...element.getClientRects()].map(({x, y, width, height}) =>
				[x, y, width, height].join(),
			),
		);
		dom.dispose();
		return boxes;
	};
	for (const container of ["flex", "flex;flex-direction:column", "grid"]) {
		for (const display of ["block", "flex", "grid", "table"]) {
			for (
				const style of [
					"",
					"height:32px",
					"width:50%;padding:0 8px",
					"max-width:64px;margin:0 8px",
				]
			) {
				expect(lay(container, `inline-${display}`, style)).toEqual(
					lay(container, display, style),
				);
			}
		}
	}
});

test("an inline-block keeps its box when the block that split the inlines around it goes", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div>a<u>b<span>c<p>x</p><b style=\"display: inline-block\">d</b>" +
		"</span></u></div>";
	await nextFrame(dom);
	dom.document.querySelector("p")!.remove();
	await nextFrame(dom);
	expect(terminal.getVisibleText().trim()).toBe("abcd");
	dom.dispose();
});

test("percentages and ratios measure the box box-sizing names, whatever the display", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 60, rows: 20}).transport,
		cellSize: {width: 8, height: 16},
	});
	const {document} = dom;
	const size = (html: string): string => {
		document.body.innerHTML = html;
		const {width, height} = document.getElementById("x")!
			.getBoundingClientRect();
		return `${width}x${height}`;
	};
	const edges = "box-sizing: content-box; padding: 16px 8px";
	for (const display of ["block", "inline-block", "flow-root; float: left"]) {
		const style = `display: ${display}`;
		expect([
			size(
				"<div style=\"width: 160px; height: 96px\"><div id=x style=\"" +
				`${style}; ${edges}; width: 50%; min-height: 50%"></div></div>`,
			),
			size(
				"<div style=\"height: 96px\"><canvas id=x width=128 height=64 " +
				`style="${style}; height: 100%"></canvas></div>`,
			),
			size(
				`<div id=x style="${style}; ${edges}; width: 64px; ` +
				"aspect-ratio: 1\"></div>",
			),
			size(`<canvas id=x style="${style}"></canvas>`),
		]).toEqual(["96x80", "192x96", "80x96", "304x144"]);
	}
	dom.dispose();
});

test("an input follows a changed size attribute, whatever its display", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 60, rows: 20}).transport,
	});
	for (const display of ["inline-block", "block"]) {
		dom.document.body.innerHTML = `<input size=4 style="display: ${display}">`;
		const input = dom.document.querySelector("input")!;
		expect(input.getBoundingClientRect().width).toBe(4);
		input.size = 9;
		expect(input.getBoundingClientRect().width).toBe(9);
	}
	dom.dispose();
});
