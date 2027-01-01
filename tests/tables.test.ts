/**
 * Table layout tests.
 *
 * Tables had no tests at all: the only table-ish case in the suite drew
 * collapsed borders directly into a ScreenBuffer and never constructed a
 * <table>. So "table support" was backed by nothing executable, and the
 * implementation turned out to be a flex approximation -- a flex row per <tr>
 * with `flex: 1` cells -- which structurally cannot produce the one property
 * that makes a table a table:
 *
 *   a column's width is decided by every cell in it, across every row.
 *
 * These tests assert that property and the things that follow from it. The
 * expectations come from CSS table semantics, not from the implementation.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame, stripControlCodes} from "./test-utils.js";

interface Box {
	left: number;
	top: number;
	width: number;
	height: number;
}

async function render(
	html: string,
	cols = 60,
): Promise<{
	box: (selector: string, index?: number) => Box;
	rows: string[];
	dom: TermDOM;
	document: Document;
}> {
	const terminal = new MockProcess({cols, rows: 20});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);

	const box = (selector: string, index = 0): Box => {
		const element = dom.document.querySelectorAll(selector)[index];
		const rect = element.getBoundingClientRect();
		return {
			left: rect.left,
			top: rect.top,
			width: rect.width,
			height: rect.height,
		};
	};

	const rows = stripControlCodes(terminal.getStaticANSI())
		.split("\n")
		.map((line) => line.replace(/\s+$/, ""))
		.filter((line) => line.length > 0);

	return {box, rows, dom, document: dom.document};
}

test("columns are shared: a cell's width is decided across every row", async () => {
	// This is the defining property. Under the old flex emulation each row
	// divided the width on its own, so a narrow cell in row 2 did not line up
	// with the wide cell above it.
	const {box, dom} = await render(
		`<table style="width:40ch">
			<tr><td>ID</td><td>a much longer description</td></tr>
			<tr><td>7</td><td>x</td></tr>
		</table>`,
	);

	const topLeft = box("td", 0);
	const topRight = box("td", 1);
	const bottomLeft = box("td", 2);
	const bottomRight = box("td", 3);

	expect(bottomLeft.left).toBe(topLeft.left);
	expect(bottomLeft.width).toBe(topLeft.width);
	expect(bottomRight.left).toBe(topRight.left);
	expect(bottomRight.width).toBe(topRight.width);

	dom.dispose();
});

test("columns are sized to their content, not split evenly", async () => {
	// "ID" is far narrower than the description, so its column must be too.
	const {box, dom} = await render(
		`<table style="width:40ch">
			<tr><td>ID</td><td>a much longer description</td></tr>
		</table>`,
	);

	const narrow = box("td", 0);
	const wide = box("td", 1);

	expect(narrow.width).toBeLessThan(wide.width);
	dom.dispose();
});

test("a table with width auto shrink-wraps instead of filling its container", async () => {
	// A browser renders this a dozen or so cells wide, not the full viewport.
	const {box, dom} = await render(
		"<table><tr><td>a</td><td>b</td></tr></table>",
		60,
	);

	const table = box("table");
	expect(table.width).toBeLessThan(20);
	dom.dispose();
});

test("an explicit width on a cell fixes its column", async () => {
	// The surplus has to go to the auto column: a fixed column keeps its width.
	const {box, dom} = await render(
		`<table style="width:30ch">
			<tr><td style="width:8ch">a</td><td>b</td></tr>
		</table>`,
	);

	expect(box("td", 0).width).toBe(8);
	dom.dispose();
});

test("colspan makes a cell span its columns, and the rest still line up", async () => {
	const {box, dom} = await render(
		`<table style="width:36ch">
			<tr><td colspan="2">wide</td><td>c</td></tr>
			<tr><td>a</td><td>b</td><td>c</td></tr>
		</table>`,
	);

	const spanning = box("td", 0);
	const first = box("td", 2);
	const second = box("td", 3);
	const third = box("td", 4);

	// The spanning cell starts where column 1 starts and ends where column 2
	// ends. Collapsed borders make the two columns share one cell of border, so
	// the span is one narrower than the sum.
	expect(spanning.left).toBe(first.left);
	expect(spanning.width).toBe(first.width + second.width - 1);

	// And the unspanned cell in row 1 lines up with column 3 below it.
	expect(box("td", 1).left).toBe(third.left);
	dom.dispose();
});

test("rowspan makes a cell cover its rows", async () => {
	const {box, dom} = await render(
		`<table style="width:30ch">
			<tr><td rowspan="2">tall</td><td>b</td></tr>
			<tr><td>d</td></tr>
		</table>`,
	);

	const tall = box("td", 0);
	const upper = box("td", 1);
	const lower = box("td", 2);

	// The spanning cell reaches from the top of the first row to the bottom of
	// the second, sharing one row of border between them.
	expect(tall.height).toBe(upper.height + lower.height - 1);
	// And the next row's cell flows past the occupied slot, not under it.
	expect(lower.left).toBe(upper.left);
	dom.dispose();
});

test("a span is the attribute's own clamp: 1000 columns at most", async () => {
	// HTML caps colspan at 1000, which is what the reflected colSpan hands
	// back. A cell asking for 5000 columns therefore builds the same
	// thousand-column table a cell asking for 1000 builds, and every row is
	// laid out over those thousand columns.
	const table = async (span: string) => {
		const {box, dom, document} = await render(
			`<table style="width:40ch">
				<tr><td colspan="${span}">a</td></tr>
				<tr><td>b</td><td>c</td></tr>
			</table>`,
		);
		const colSpan = (document.querySelector("td") as any).colSpan as number;
		const row = [box("td", 1), box("td", 2)];
		dom.dispose();
		return {colSpan, row};
	};

	const asked = await table("5000");
	const capped = await table("1000");

	// Columns no cell starts or ends in take no space, so the layout is the
	// same however many there are; the reflected span is what shows the
	// clamp.
	expect(asked.colSpan).toBe(1000);
	expect(asked.row).toEqual(capped.row);
});

test("rowspan=\"0\" covers one row, not the rest of its row group", async () => {
	// HTML says rowspan="0" spans to the end of the row group. This table
	// algorithm has no such reach, and the layout clamps the zero the
	// reflected rowSpan hands it back up to one: a known gap, written down
	// rather than parsed away.
	const {box, dom} = await render(
		`<table style="width:30ch">
			<tr><td rowspan="0">tall</td><td>b</td></tr>
			<tr><td>d</td></tr>
		</table>`,
	);

	const tall = box("td", 0);
	const upper = box("td", 1);
	expect(tall.height).toBe(upper.height);
	dom.dispose();
});

test("tfoot renders after the body even when written before it", async () => {
	// display: table-footer-group is placed after the row groups, whatever the
	// source order.
	const {box, dom} = await render(
		`<table style="width:20ch">
			<thead><tr><th>H</th></tr></thead>
			<tfoot><tr><td>F</td></tr></tfoot>
			<tbody><tr><td>B</td></tr></tbody>
		</table>`,
	);

	const header = box("th", 0);
	const footer = box("tfoot td", 0);
	const body = box("tbody td", 0);

	expect(header.top).toBeLessThan(body.top);
	expect(body.top).toBeLessThan(footer.top);
	dom.dispose();
});

test("an empty row does not collapse the rows around it", async () => {
	// An empty <tr> has no height and so no border to share. Letting it consume
	// a collapse overlap pulled every later row up by one, landing their text on
	// top of the row above.
	const {box, rows, dom} = await render(
		`<table style="width:20ch">
			<tbody>
				<tr><td>a</td><td>b</td></tr>
				<tr></tr>
				<tr><td>c</td><td>d</td></tr>
			</tbody>
		</table>`,
	);

	const first = box("td", 0);
	const third = box("td", 2);

	expect(third.top).toBeGreaterThanOrEqual(first.top + first.height - 1);
	expect(rows.some((row) => row.includes("a") && row.includes("b"))).toBe(true);
	expect(rows.some((row) => row.includes("c") && row.includes("d"))).toBe(true);
	dom.dispose();
});

test("a caption renders above the table", async () => {
	const {box, rows, dom} = await render(
		`<table style="width:20ch">
			<caption>CAPTION</caption>
			<tbody><tr><td>1</td><td>2</td></tr></tbody>
		</table>`,
	);

	expect(rows[0]).toContain("CAPTION");
	expect(box("caption").top).toBeLessThan(box("td", 0).top);
	dom.dispose();
});

for (
	const [name, html] of [
		[
			"a <caption>",
			`<table style="width:20ch"><caption id=c style="caption-side:bottom">CAPTION</caption><tr><td>1</td><td>2</td></tr></table>`,
		],
		[
			"a <caption> after the rows",
			`<table style="width:20ch"><tr><td>1</td><td>2</td></tr><caption id=c style="caption-side:bottom">CAPTION</caption></table>`,
		],
		[
			"a table-caption in a table figure",
			"<style>figure { display: table; margin: 0; } figcaption { display: table-caption; caption-side: bottom; }</style>" +
				`<figure id=t><div id=g style="width:10ch;height:2em;border:1px solid">IMG</div><figcaption id=c>CAPTION</figcaption></figure>`,
		],
	] as const
) {
	test(`caption-side: bottom puts ${name} below the grid`, async () => {
		const {box, rows, dom} = await render(html);
		const caption = box("#c");
		const grid = box(html.includes("<td>") ? "td" : "#g");
		expect(caption.top).toBe(grid.top + grid.height);
		expect(grid.top).toBe(0);
		const table = box(html.includes("<td>") ? "table" : "#t");
		expect(table.height).toBe(grid.height + caption.height);
		expect(rows.at(-1)).toContain("CAPTION");
		expect(rows[0]).not.toContain("CAPTION");
		dom.dispose();
	});
}

test("captions on both sides keep their order on each", async () => {
	const {box, rows, dom} = await render(
		`<table style="width:20ch">
			<caption id=b1 style="caption-side:bottom">B1</caption>
			<caption id=t1>T1</caption>
			<tr><td>1</td></tr>
			<caption id=b2 style="caption-side:bottom">B2</caption>
			<caption id=t2 style="caption-side:top">T2</caption>
		</table>`,
	);
	const order = ["t1", "t2", "td", "b1", "b2"].map((id) =>
		box(id === "td" ? "td" : `#${id}`).top);
	expect(order).toEqual([...order].sort((a, b) => a - b));
	expect(new Set(order).size).toBe(5);
	expect(
		rows
			.map((row) => row.trim().replace(/[│|]/g, "").trim())
			.filter((row) => /^(T1|T2|B1|B2)$/.test(row)),
	)
		.toEqual(["T1", "T2", "B1", "B2"]);
	dom.dispose();
});

test("a caption-side set on the table reaches its caption", async () => {
	const {box, dom} = await render(
		`<table style="width:20ch;caption-side:bottom"><caption id=c>CAPTION</caption><tr><td>1</td></tr></table>`,
	);
	expect(box("#c").top).toBeGreaterThan(box("td").top);
	dom.dispose();
});

test("wide characters do not break column alignment", async () => {
	// Column widths are in cells, so a CJK cell is measured at two cells per
	// character and the columns still tile.
	const {box, dom} = await render(
		`<table style="width:30ch">
			<tr><td>中文字</td><td>x</td></tr>
			<tr><td>ab</td><td>y</td></tr>
		</table>`,
	);

	expect(box("td", 2).left).toBe(box("td", 0).left);
	expect(box("td", 3).left).toBe(box("td", 1).left);
	dom.dispose();
});

test("cells tile the table exactly, with no gap or overlap", async () => {
	// Collapsed borders mean each cell after the first starts exactly on its
	// neighbour's last column: they share the one cell they both draw a border
	// in.
	const {box, dom} = await render(
		`<table style="width:31ch">
			<tr><td>a</td><td>b</td><td>c</td></tr>
		</table>`,
	);

	const first = box("td", 0);
	const second = box("td", 1);
	const third = box("td", 2);
	const table = box("table");

	expect(second.left).toBe(first.left + first.width - 1);
	expect(third.left).toBe(second.left + second.width - 1);
	expect(third.left + third.width).toBe(table.left + table.width);
	dom.dispose();
});

test("border junctions reflect where lines actually continue", async () => {
	// A colspan above two columns, a rowspan beside them, and a colspan below.
	// Each boundary must render the junction for the lines that meet there --
	// not a cross, which is what edge-membership border bits always produced.
	const {rows, dom} = await render(
		`<table style="border-collapse:collapse; width:44ch">
			<tbody>
				<tr><td colspan="3">Quarterly Report</td></tr>
				<tr><td rowspan="2">Region</td><td>North</td><td>120</td></tr>
				<tr><td>South</td><td>90</td></tr>
				<tr><td>Total</td><td colspan="2">210</td></tr>
			</tbody>
		</table>`,
		50,
	);

	const junctions = rows.filter((row) => /[┬┴┼├┤]/.test(row));

	// Below the full-width colspan the columns begin: the line runs left-right
	// and turns down, so ┬ -- there is nothing above it to join.
	expect(junctions[0]).toContain("┬");
	expect(junctions[0]).not.toContain("┼");

	// At the rowspan's boundary the vertical continues past a horizontal that
	// only arrives from the right: ├.
	expect(junctions[1]).toContain("├");

	// Above the colspan at the bottom, two columns merge into one: ┴.
	expect(junctions[2]).toContain("┴");

	dom.dispose();
});

test("a long word widens its column instead of overflowing into the next cell", async () => {
	// A column is never narrower than its cells' min-content width -- the longest
	// word they contain. Without that floor the word simply carried on painting:
	// it overwrote the cell border and the first characters of its neighbour.
	const {box, rows, dom} = await render(
		`<table style="width:20ch">
			<tr><td>abcdefghijklmno</td><td>x</td></tr>
			<tr><td>a</td><td>b</td></tr>
		</table>`,
		40,
	);

	const wide = box("td", 0);
	const narrow = box("td", 1);

	// 15 cells of word, 1 of padding each side, 1 of border each side.
	expect(wide.width).toBe(19);
	// The neighbour starts where it ends (sharing one collapsed border), so
	// nothing is painted over.
	expect(narrow.left).toBe(wide.left + wide.width - 1);

	// And the word survives intact.
	expect(rows.some((row) => row.includes("abcdefghijklmno"))).toBe(true);
	dom.dispose();
});

// A sizing pass over a table inside a table writes its own results over
// the cells, so the layout placed before it cannot be reused afterwards.
test("a percent table inside a block in a nested table sizes its cells to itself", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 24}).transport,
	});
	const text =
		"Lorem ipsum dolor sit amet consectetur adipiscing elit sed do " +
		"eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim";
	dom.document.body.innerHTML =
		`<table><tr><td><table width="40"><tr><td><div>` +
		`<table id="t" width="100%"><tr><td id="c"><p>${text}</p></td></tr>` +
		"</table></div></td></tr></table></td></tr></table>";
	const width = (id: string) =>
		dom.document.getElementById(id)!.getBoundingClientRect().width;
	expect(width("c")).toBe(width("t"));
	dom.dispose();
});

test("rows share a collapsed border only where both sides draw one", async () => {
	const {box, dom} = await render(
		`<style>td, th { border: none }</style>
		<table style="width: 40ch">
			<tr><th style="border-bottom: 1px solid">Head A</th><th>Head B</th></tr>
			<tr><td>Description</td><td>Amount</td></tr>
		</table>`,
	);
	// The heading's border line is its own; the next row starts below it.
	expect(box("th", 0).height).toBe(2);
	expect(box("td", 0).top).toBe(2);
	dom.dispose();
});

test("a cell's content sits in the middle of its row by default", async () => {
	const {box, dom, document} = await render(
		`<style>td { border: none }</style>
		<table style="width: 40ch"><tr>
			<td style="padding: 1px 0">Description</td><td id="b">Amount</td>
		</tr></table>`,
	);
	expect(
		(document.defaultView as Window).getComputedStyle(
			document.getElementById("b")!,
		).verticalAlign,
	).toBe("middle");
	expect(box("td", 1).height).toBe(3);
	const amount = document.getElementById("b")!.firstChild!;
	const range = document.createRange();
	range.selectNodeContents(amount);
	expect(range.getBoundingClientRect().top).toBe(box("td", 1).top + 1);
	dom.dispose();
});

// CSS 2.1 §17.5.3: baseline cells line up their first lines.
test("baseline cells in a row line up their first lines", async () => {
	const {dom, document} = await render(
		`<style>td { border: none; vertical-align: baseline }</style>
		<table><tr>
			<td style="padding: 2px 0">padded</td>
			<td id="plain">plain</td>
			<td style="padding-top: 1px">one</td>
		</tr></table>`,
	);
	const top = (text: string) => {
		const cell = [...document.querySelectorAll("td")].find((td) =>
			td.textContent === text,
		)!;
		const range = document.createRange();
		range.selectNodeContents(cell.firstChild!);
		return range.getBoundingClientRect().top;
	};
	expect(top("plain")).toBe(top("padded"));
	expect(top("one")).toBe(top("padded"));
	dom.dispose();
});

// CSS 2.1 §17.5.4: a vertical-align other than top, middle, bottom and
// baseline does not apply to a cell, which aligns at the baseline.
test("a cell with another vertical-align aligns at the baseline", async () => {
	const {dom, document} = await render(
		`<style>td { border: none }</style>
		<table><tr>
			<td style="padding: 2px 0; vertical-align: baseline">padded</td>
			<td style="vertical-align: sub">sub</td>
		</tr></table>`,
	);
	const top = (text: string) => {
		const cell = [...document.querySelectorAll("td")].find((td) =>
			td.textContent === text,
		)!;
		const range = document.createRange();
		range.selectNodeContents(cell.firstChild!);
		return range.getBoundingClientRect().top;
	};
	expect(top("sub")).toBe(top("padded"));
	dom.dispose();
});

// Each table measures its cells and then places them once. Placing them
// in the measuring pass too, or measuring a table afresh for every size
// its owner tried, multiplied the work at each level: 63 levels of spam
// email hung the process.
test("deeply nested tables lay out in time that grows with their number", () => {
	const terminal = new MockProcess({cols: 200, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	for (const width of ["auto", "100%"]) {
		let html = "x";
		for (let i = 0; i < 63; i++) {
			html = `<table style="width: ${width}"><tr><td>${html}</td></tr></table>`;
		}
		const start = performance.now();
		const output = dom.renderANSI(html);
		expect(performance.now() - start).toBeLessThan(5000);
		expect(stripControlCodes(output)).toContain("x");
	}
	dom.dispose();
});

// A table tries what it holds at several widths, and a table inside it
// tries its own cells at several widths for each of those.
test("nested centered tables lay out without measuring each level anew", () => {
	const terminal = new MockProcess({cols: 200, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 7, height: 15},
	});
	let html = "x y z";
	for (let i = 0; i < 14; i++) {
		html =
			"<center><table width=\"90%\"><tr><td align=\"center\" " +
			`style="padding: 4px">${html}</td></tr></table></center>`;
	}
	const start = performance.now();
	const output = dom.renderANSI(html);
	expect(performance.now() - start).toBeLessThan(2000);
	expect(stripControlCodes(output)).toContain("x y z");
	dom.dispose();
});

// A cell's percentage width is of its table, not of what holds the table.
test("a 100% cell fills a fixed-width table, not the table's container", () => {
	const terminal = new MockProcess({cols: 120, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"width: 90px\"><table id=\"t\" style=\"width: 60px; " +
		"border-collapse: collapse\"><tr><td id=\"c\" style=\"width: 100%; " +
		"padding: 0; border: none\">words that wrap inside the card</td></tr>" +
		"</table></div>";
	const width = (id: string) =>
		document.getElementById(id)!.getBoundingClientRect().width;
	expect(width("t")).toBe(60);
	expect(width("c")).toBe(60);
	dom.dispose();
});

// A cell's padding is its own. The UA sheet gives cells a column either
// side; an author's padding: 0 takes it away.
test("a cell with padding 0 holds content edge to edge", () => {
	const terminal = new MockProcess({cols: 120, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<table><tr><td id=\"bare\" style=\"width: 70px; padding: 0; border: 0\">" +
		"<div id=\"a\">plain</div></td><td id=\"ua\"><div id=\"b\">ua</div></td>" +
		"</tr></table>";
	const rect = (id: string) =>
		document.getElementById(id)!.getBoundingClientRect();
	expect([rect("a").left - rect("bare").left, rect("a").width])
		.toEqual([0, 70]);
	expect(rect("b").left - rect("ua").left).toBe(2);
	dom.dispose();
});

// A block in a row is no cell, so it stands in an anonymous one, which
// sizes with the columns. The block fills it up to its own width limits,
// centered by its auto margins.
test("a block in a table row lays out in an anonymous cell", () => {
	const terminal = new MockProcess({cols: 120, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const row = (style: string) =>
		"<div style=\"width: 70px\"><table style=\"width: 100%; " +
		"border-collapse: collapse\"><tr><td style=\"padding: 0; border: 0\">" +
		`</td><td id="c" style="${style}; padding: 0; border: 0"><p id="p" ` +
		"style=\"margin: 0\">the article body</p></td><td style=\"padding: 0; " +
		"border: 0\"></td></tr></table></div>";
	const rect = (id: string) =>
		document.getElementById(id)!.getBoundingClientRect();
	document.body.innerHTML =
		row("display: block; max-width: 60px; margin: 0 auto");
	expect([rect("c").left, rect("c").width, rect("p").width]).toEqual([
		5,
		60,
		60,
	]);
	document.body.innerHTML = row("display: block");
	expect(rect("p").width).toBe(70);
	dom.dispose();
});

// Consecutive blocks in a row share one anonymous cell (CSS 2.1
// §17.2.1), so they stack in it at its width: the responsive email that
// turns its columns into blocks on a narrow screen.
test("consecutive blocks in a table row stack in one anonymous cell", () => {
	const terminal = new MockProcess({cols: 120, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const td = (id: string, style: string) =>
		`<td id="${id}" style="padding: 0; border: 0; ${style}">${id}</td>`;
	const rect = (id: string) => {
		const {left, top, width} = document.getElementById(id)!
			.getBoundingClientRect();
		return [left, top, width];
	};
	document.body.innerHTML =
		"<table style=\"width: 40px; border-collapse: collapse\"><tr>" +
		td("a", "display: block; width: 100%") +
		td("b", "display: block; width: 100%") +
		"</tr></table>";
	expect([rect("a"), rect("b")]).toEqual([[0, 0, 40], [0, 1, 40]]);
	document.body.innerHTML =
		"<table style=\"width: 40px; border-collapse: collapse\"><tr>" +
		td("x", "") +
		td("a", "display: block; margin-bottom: 1px") +
		td("b", "display: block; margin-top: 2px") +
		td("y", "") +
		"</tr></table>";
	const [a, b] = [rect("a"), rect("b")];
	expect(a[0]).toBe(b[0]);
	expect(a[2]).toBe(b[2]);
	// The margins between the two collapse to the larger.
	expect(b[1] - a[1]).toBe(3);
	expect(rect("x")[0]).toBe(0);
	expect(rect("y")[0]).toBeGreaterThan(a[0]);
	dom.dispose();
});

// The white space between a row's cells renders nothing, so it is no
// anonymous cell and takes no column.
test("white space between cells takes no column", () => {
	const terminal = new MockProcess({cols: 120, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML = "<div id=\"host\" style=\"width: 60px\"></div>";
	const parsed = new dom.window.DOMParser().parseFromString(
		"<table style=\"width: 100%\"><tr>\n  <td id=\"c\" " +
		"style=\"padding: 0; border: none\"><div></div></td>\n</tr></table>",
		"text/html",
	);
	document.getElementById("host")!.append(
		document.adoptNode(parsed.body.firstElementChild!),
	);
	expect(document.getElementById("c")!.getBoundingClientRect().width).toBe(60);
	dom.dispose();
});

// css-tables-3 §3.9.3: short of room for every share, the percentage
// column grows from its min-content and the others keep theirs. A width
// on an empty cell is no minimum, so the 2px spacer gives way too.
test("a 100% cell beside others leaves them their min-content and takes the rest", () => {
	const terminal = new MockProcess({cols: 120, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const cell = (body: string, style = "") =>
		`<td style="padding: 0; border: 0;${style}">${body}</td>`;
	document.body.innerHTML =
		"<div style=\"width: 60px\"><table style=\"width: 100%; " +
		"border-collapse: collapse\"><tr>" +
		cell("Substack", " white-space: nowrap") +
		cell("", " width: 2px") +
		cell("You follow", " white-space: nowrap") +
		`<td id="last" style="padding: 0; border: 0; width: 100%; ` +
		"text-align: right\">7d</td></tr></table></div>";
	const last = document.getElementById("last")!.getBoundingClientRect();
	expect([last.left, last.width]).toEqual([18, 42]);
	dom.dispose();
});

// A word longer than the table is wide makes the cell as wide as the word.
// Its height is then that of its lines at that width, not of the one word
// per line that measuring its narrowest width produced.
test("a cell widened by a long word is as tall as its lines at that width", () => {
	const terminal = new MockProcess({cols: 60, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<table style=\"width: 14px\"><tr><td id=\"cell\" " +
		"style=\"padding: 0; border: 0\"><div id=\"text\">aa bb cc dd ee ff " +
		`gg hh ii jj kk ll mm nn ${"x".repeat(30)}</div></td></tr></table>`;
	const cell = document.getElementById("cell")!.getBoundingClientRect();
	const text = document.getElementById("text")!.getBoundingClientRect();
	expect([cell.width, cell.height]).toEqual([30, 3]);
	expect([text.top, text.height]).toEqual([cell.top, 3]);
	dom.dispose();
});

// The space after a word that ends a line hangs past it (css-text-3
// §4.1.3), so it does not widen the narrowest the cell can be.
test("a space a long word wraps at adds nothing to its cell's width", () => {
	const terminal = new MockProcess({cols: 60, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<table style=\"width: 14px\"><tr><td id=\"cell\" " +
		`style="padding: 0; border: 0">${"x".repeat(30)} aa</td></tr></table>`;
	const cell = document.getElementById("cell")!.getBoundingClientRect();
	expect([cell.width, cell.height]).toEqual([30, 2]);
	dom.dispose();
});

test("the space a line hangs leaves the cell's border drawn", async () => {
	const {rows, dom} = await render(
		"<table style=\"width: 4px\"><tr><td style=\"padding: 0\">" +
			`${"x".repeat(10)} aa</td></tr></table>`,
	);
	expect(rows).toEqual([
		"┌──────────┐",
		`│${"x".repeat(10)}│`,
		"│aa        │",
		"└──────────┘",
	]);
	dom.dispose();
});

// A table's width and height are the least it takes (css2 §17.5.2,
// §17.5.3). A cell as big as the table makes it grow around the cell, and
// the cell no longer covers the table's border.
test("a table grows to hold a cell as big as the table", async () => {
	const {rows, box, dom} = await render(
		"<table style=\"width: 6px; height: 3px; border: 1px solid\"><tr>" +
			"<td style=\"width: 6px; height: 3px; padding: 0; border: 0; " +
			"background: #5c6bc0\"><div style=\"width: 6px\">x</div></td></tr>" +
			"</table>",
	);
	expect(box("table")).toEqual({left: 0, top: 0, width: 8, height: 5});
	expect(box("td")).toEqual({left: 1, top: 1, width: 6, height: 3});
	expect(rows.map((row) => row.replace(/\x1b\[[0-9;]*m/g, "").trimEnd()))
		.toEqual(["┌──────┐", "│      │", "│x     │", "│      │", "└──────┘"]);
	dom.dispose();
});

// css-tables-3 §3.9.2: a cell's width is one it would like, as in every
// browser. A newsletter's 100% image table asks for a 1456px cell, and the
// table stays the width of its container.
test("a cell's width gives way to a table with less room", async () => {
	const {box, dom} = await render(
		"<div style=\"width: 30ch\"><table width=\"100%\"><tr>" +
			"<td>a</td><td id=wide width=\"1456\">b</td><td>c</td></tr></table></div>",
	);
	expect(box("table").width).toBe(30);
	expect(box("#wide").width).toBeGreaterThan(20);
	dom.dispose();
});

// CSS 2.1 §17.2.1, rule 2: cells a table holds with no row between share
// an anonymous row. Mail built on MJML lays out every column this way.
test("cells directly in a table share an anonymous row", async () => {
	const variants = [
		"table-layout:fixed;width:100%|width:100%",
		"width:100%|width:100%",
		"table-layout:fixed;width:100%|",
		"width:100%|",
	];
	for (const variant of variants) {
		const [table, cell] = variant.split("|");
		const {box, rows, dom} = await render(
			`<div style="display:table;${table}">\n` +
			`<div id=c style="display:table-cell;${cell}"><p>hello</p></div>\n` +
			"</div>",
		);
		expect(box("#c")).toMatchObject({left: 0, top: 0, width: 60});
		expect(box("#c").height).toBeGreaterThan(0);
		expect(rows.some((row) => row.includes("hello"))).toBe(true);
		dom.dispose();
	}
});

test("consecutive stray cells form one row, and a real row closes it", async () => {
	const {box, dom} = await render(
		"<div style=\"display:table;width:30ch\">" +
		"<div id=a style=\"display:table-cell\">a</div>" +
		"<div id=b style=\"display:table-cell\">b</div>" +
		"<div style=\"display:table-row\"><div id=r style=\"display:table-cell\">r</div></div>" +
		"<div id=c style=\"display:table-cell\">c</div>" +
		"</div>",
	);
	expect(box("#a").top).toBe(0);
	expect(box("#b").top).toBe(0);
	expect(box("#b").left).toBeGreaterThan(box("#a").left);
	expect(box("#r").top).toBe(1);
	expect(box("#c").top).toBe(2);
	expect(box("#a").width + box("#b").width).toBe(30);
	dom.dispose();
});

test("stray cells in a row group share an anonymous row too", async () => {
	const {box, dom} = await render(
		"<div style=\"display:table;width:20ch\"><div style=\"display:table-row-group\">" +
		"<div id=a style=\"display:table-cell\">a</div>" +
		"<div id=b style=\"display:table-cell\">b</div>" +
		"</div></div>",
	);
	expect([box("#a").top, box("#b").top]).toEqual([0, 0]);
	expect(box("#a").width + box("#b").width).toBe(20);
	dom.dispose();
});

// CSS 2.1 §17.2.1, rule 3: a row group or a row whose parent is no table
// is wrapped in an anonymous table, which stacks the rows and shrinks to
// them. A newsletter's display:block table holds its sections this way.
test("rows of a display:block table stack in an anonymous table", async () => {
	for (const markup of [
		"<tbody><tr><td id=a>A</td></tr><tr><td id=b>B</td></tr></tbody>",
		"<div style=\"display:table-row\"><div id=a style=\"display:table-cell\">A</div></div>" +
			"<div style=\"display:table-row\"><div id=b style=\"display:table-cell\">B</div></div>",
	]) {
		const {box, dom} =
			await render(`<table style="display:block;width:50ch">${markup}</table>`);
		expect(box("#a").left).toBe(0);
		expect(box("#b").left).toBe(0);
		expect(box("#b").top).toBeGreaterThan(box("#a").top);
		expect(box("#a").width).toBeLessThan(10);
		dom.dispose();
	}
});

// CSS 2.1 §17.5.2.1. An email's 600px container is a fixed table, and its
// 1200px images, at width:100%, must not push it wider.
test("a fixed table keeps its width whatever its cells hold", async () => {
	for (const table of [
		"<table width=\"30\" style=\"table-layout:fixed\">",
		"<table style=\"width:30ch;table-layout:fixed\">",
	]) {
		const {box, dom} = await render(
			`${table}<tr><td id=a><div style="width:50ch">x</div></td></tr></table>`,
		);
		expect(box("table").width).toBe(30);
		expect(box("#a").width).toBe(30);
		dom.dispose();
	}
});

test("a fixed table's first row sizes its columns, and later rows do not", async () => {
	const firstRow =
		"<tr><td id=a style=\"width:10ch\">a</td><td id=b>b</td><td id=c>c</td></tr>";
	const columns = async (rest: string) => {
		const {box, dom} = await render(
			`<table style="width:40ch;table-layout:fixed">${firstRow}${rest}</table>`,
		);
		const result = {
			table: box("table").width,
			a: box("#a"),
			b: box("#b"),
			c: box("#c"),
		};
		dom.dispose();
		return result;
	};
	const alone = await columns("");
	expect(alone.table).toBe(40);
	expect(alone.a.width).toBe(10);
	expect(alone.b.width).toBe(alone.c.width);
	expect(
		await columns(
			"<tr><td>x</td><td><div style=\"width:30ch\">wide</div></td><td>y</td></tr>",
		),
	).toEqual(alone);
});

test("table-layout:fixed does nothing to a table whose width is auto", async () => {
	const {box, dom} = await render(
		"<table style=\"table-layout:fixed\"><tr><td>ab</td></tr></table>",
	);
	expect(box("table").width).toBeLessThan(10);
	dom.dispose();
});

// CSS 2.1 §17.2.1, rule 3: table parts a block holds are wrapped in an
// anonymous table, one for each unbroken sequence, so cells sit side by
// side and stray rows share their columns.
test("cells in a block share an anonymous table", async () => {
	const {box, rows, dom} = await render(
		"<div><div id=a style=\"display: table-cell\">a</div>" +
			"<div id=b style=\"display: table-cell\">bb</div></div><p>after</p>",
	);
	expect(box("#a").top).toBe(box("#b").top);
	expect(box("#b").left).toBe(box("#a").left + box("#a").width);
	expect(rows[0]).toBe("abb");
	dom.dispose();
});

test("rows in a block share the columns of one anonymous table", async () => {
	const row = (a: string, b: string, id: string) =>
		`<div style="display: table-row"><div style="display: table-cell">${a}` +
		`</div><div id=${id} style="display: table-cell">${b}</div></div>`;
	const {box, dom} = await render(
		"<div>" +
		row("a", "x", "first") +
		"\n  " +
		row("cccc", "y", "second") +
			"</div>",
	);
	expect(box("#first").left).toBe(box("#second").left);
	dom.dispose();
});

test("text a script puts in a table gets a row of its own", async () => {
	const {box, dom, document} =
		await render("<table id=t><tbody id=g><tr><td>x</td></tr></tbody></table>");
	document.getElementById("t")!.append("loose");
	await nextFrame(dom);
	const group = box("#g");
	expect(box("#t").height).toBe(group.height + 1);
	expect(dom.document.body.textContent).toContain("loose");
	dom.dispose();
});

test("a row group spans its own rows", async () => {
	const {box, dom} = await render(
		"<table><thead id=h><tr><td>h</td></tr></thead>" +
			"<tbody id=b><tr><td>one</td></tr><tr><td>two</td></tr></tbody></table>",
	);
	expect(box("#h").height).toBe(box("tr", 0).height);
	expect(box("#b").top).toBe(box("tr", 1).top);
	expect(box("#b").height).toBe(
		box("tr", 2).top + box("tr", 2).height - box("tr", 1).top,
	);
	dom.dispose();
});

test("a cell's percentage height is of its table's, and auto when the table's is", async () => {
	// Email builders nest a table per module in an outer cell and give each
	// module's cell height="100%". Of the outer cell, every module was as
	// tall as all of them together.
	const {box, dom} = await render(
		"<table><tr><td id=outer>" +
			"<table id=a><tr><td height=\"100%\">a</td></tr></table>" +
			"<table id=b><tr><td style=\"height: 100%\">b</td></tr></table>" +
			"</td></tr></table>" +
			"<table id=sized style=\"height: 10px\"><tr><td height=\"100%\">c</td></tr></table>",
	);
	expect(box("#a").height).toBe(3);
	expect(box("#b").height).toBe(3);
	expect(box("#b").top).toBe(box("#a").top + 3);
	expect(box("#outer").height).toBe(8);
	expect(box("#sized").height).toBe(10);
	expect(box("#sized td").height).toBe(10);
	dom.dispose();
});

// CSS 2.1 §17.5.3: rows the table's content leaves short of its height
// take the rest. MediaViewer sized its image from an empty cell of a 100%
// table, read 0, and fetched a 20px thumbnail.
test("an empty cell of a 100% height table is as tall as the table", async () => {
	const terminal = new MockProcess({cols: 105, rows: 49});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
	});
	const {document} = dom;
	document.body.innerHTML = `<style>
		.wrap { position: fixed; top: 32px; bottom: 48px; left: 0; right: 0; }
		.inner { display: table; table-layout: fixed; width: 100%; height: 100%; }
		.cell { display: table-cell; vertical-align: middle; text-align: center; }
		</style>
		<div class="wrap"><div class="inner"><div class="cell" id="c"></div></div></div>`;
	const cell = document.getElementById("c")!;
	const sizes = () => {
		const rect = cell.getBoundingClientRect();
		return {
			offset: [cell.offsetWidth, cell.offsetHeight],
			client: [cell.clientWidth, cell.clientHeight],
			rect: [rect.left, rect.top, rect.width, rect.height],
			computed: (document.defaultView as Window).getComputedStyle(cell).height,
		};
	};
	const filled = {
		offset: [840, 704],
		client: [840, 704],
		rect: [0, 32, 840, 704],
		computed: "704px",
	};
	expect(sizes()).toEqual(filled);
	cell.append("x");
	expect(sizes()).toEqual(filled);
	const range = document.createRange();
	range.selectNodeContents(cell);
	// Half of the 43 cells the line leaves is above it, whole cells only.
	expect(range.getBoundingClientRect().top).toBe(32 + 21 * 16);
	dom.dispose();
});

test("a row and its cells take a table's height, and place their content by vertical-align", async () => {
	const {box, dom, document} = await render(
		`<style>td { border: none; padding: 0 }</style>
		<table height="10"><tr>
			<td id=top style="vertical-align: top">a</td>
			<td id=middle>b</td>
			<td id=bottom style="vertical-align: bottom">c</td>
		</tr></table>`,
	);
	const row = document.querySelector("tr")!;
	expect(box("tr").height).toBe(10);
	expect(row.offsetHeight).toBe(10);
	expect((document.defaultView as Window).getComputedStyle(row).height)
		.toBe("10px");
	const textTop = (id: string) => {
		const range = document.createRange();
		range.selectNodeContents(document.getElementById(id)!);
		return range.getBoundingClientRect().top;
	};
	for (const id of ["top", "middle", "bottom"]) {
		expect(box(`#${id}`)).toEqual({...box(`#${id}`), top: 0, height: 10});
		expect(document.getElementById(id)!.clientHeight).toBe(10);
	}
	expect(textTop("top")).toBe(0);
	expect(textTop("middle")).toBe(4);
	expect(textTop("bottom")).toBe(9);
	dom.dispose();
});

test("rows share a table's extra height in proportion to their own", async () => {
	const {box, dom} = await render(
		`<style>td { border: none; padding: 0 }</style>
		<table height="10">
			<tr><td id=a>a</td></tr>
			<tr><td id=b>b<br>b<br>b</td></tr>
		</table>`,
	);
	expect(box("#a")).toEqual({...box("#a"), top: 0, height: 3});
	expect(box("#b")).toEqual({...box("#b"), top: 3, height: 7});
	dom.dispose();
});

test("a row whose cell has a height keeps it, and rows without take the extra", async () => {
	const {box, dom} = await render(
		`<style>td { border: none; padding: 0 }</style>
		<table height="10">
			<tr><td id=a style="height: 3px">a</td></tr>
			<tr><td id=b>b</td></tr>
		</table>`,
	);
	expect(box("#a")).toEqual({...box("#a"), top: 0, height: 3});
	expect(box("#b")).toEqual({...box("#b"), top: 3, height: 7});
	dom.dispose();
});

test("rows of a display:table with a percentage height fill it", async () => {
	const {box, dom} = await render(
		`<div style="height: 12px">
			<div id=table style="display: table; width: 100%; height: 50%">
				<div id=group style="display: table-row-group">
					<div id=one style="display: table-row">
						<div id=a style="display: table-cell">a</div>
					</div>
					<div id=two style="display: table-row">
						<div id=b style="display: table-cell">b</div>
					</div>
				</div>
			</div>
		</div>`,
	);
	expect(box("#table").height).toBe(6);
	expect(box("#group").height).toBe(6);
	expect(box("#one")).toEqual({...box("#one"), top: 0, height: 3});
	expect(box("#two")).toEqual({...box("#two"), top: 3, height: 3});
	expect(box("#a").height).toBe(3);
	expect(box("#b").height).toBe(3);
	dom.dispose();
});

test("a table whose content is taller than its height keeps its rows' heights", async () => {
	const {box, dom} = await render(
		`<style>td { border: none; padding: 0 }</style>
		<table height="2">
			<tr><td id=a>a<br>b<br>c</td></tr>
			<tr><td id=b>d</td></tr>
		</table>`,
	);
	expect(box("table").height).toBe(4);
	expect(box("#a")).toEqual({...box("#a"), top: 0, height: 3});
	expect(box("#b")).toEqual({...box("#b"), top: 3, height: 1});
	dom.dispose();
});

test("the cell of an inline-table with a height is as tall as the table", async () => {
	const {box, dom} = await render(
		`<div id=table style="display: inline-table; height: 6px">` +
			`<div id=cell style="display: table-cell">a</div></div>`,
	);
	expect(box("#table").height).toBe(6);
	expect(box("#cell").height).toBe(6);
	dom.dispose();
});

test("an absolute box after an anonymous table starts below it", async () => {
	const {box, dom} = await render(
		"<div style=\"position: relative\">" +
			"<div id=a style=\"display: table-cell\">a</div>" +
			"<div style=\"display: table-cell\">bb</div>" +
			"<span id=abs style=\"position: absolute\">X</span></div>",
	);
	expect(box("#abs").top).toBe(box("#a").top + box("#a").height);
	dom.dispose();
});

test("an inline-table sits on the line with the text around it", async () => {
	const {box, dom} = await render(
		"<p>before <span id=t style=\"display: inline-table\">" +
			"<span style=\"display: table-row\">" +
			"<span id=a style=\"display: table-cell\">a</span>" +
			"<span id=b style=\"display: table-cell\">bb</span></span></span>" +
			" after</p>",
	);
	expect(box("#t").top).toBe(box("p").top);
	expect(box("#t").left).toBe("before ".length);
	expect(box("#b").left).toBe(box("#a").left + box("#a").width);
	dom.dispose();
});

const LOREM =
	"Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod " +
	"tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim " +
	"veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea " +
	"commodo consequat. Duis aute irure dolor in reprehenderit in voluptate " +
	"velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaec";

// Widths in CSS pixels at an 8x16 cell, from cells of 8px.
function renderPixels(
	html: string,
	cols = 105,
): {width: (id: string) => number; left: (id: string) => number; dom: TermDOM} {
	const terminal = new MockProcess({cols, rows: 49});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
	});
	dom.document.body.innerHTML = html;
	const rect = (id: string) =>
		dom.document.getElementById(id)!.getBoundingClientRect();
	return {width: (id) => rect(id).width, left: (id) => rect(id).left, dom};
}

// The terminal lays out in whole cells, so each column lands within one
// cell (8px) of Chromium's width for the same page with 8x16 characters.
function expectNearChromium(
	width: (id: string) => number,
	chromium: Record<string, number>,
): void {
	const near = Object.fromEntries(
		Object.entries(chromium).map(([id, expected]) => {
			const got = width(id);
			return [id, Math.abs(got - expected) <= 8 ? expected : got];
		}),
	);
	expect(near).toEqual(chromium);
}

// The terminal's UA sheet borders every cell; Chromium's does not.
const SPECIMEN_STYLE =
	"<style>body{margin:0} table{border-collapse:collapse;width:100%} " +
	"td{padding:0;vertical-align:top;border:0}</style>";

test("a cell's percentage width takes that share of the table, and the auto cell the rest", () => {
	const {width, dom} = renderPixels(
		SPECIMEN_STYLE +
			`<table><tr><td id=a style="width:auto">${LOREM}</td>` +
			"<td id=b style=\"width:22.2%\">Short list<br>of items</td>" +
			`<td id=c style="width:33.3%">${LOREM}</td></tr></table>` +
			`<table><tr><td id=d>${LOREM}</td><td id=e width="25%">Short</td>` +
			"</tr></table>",
	);
	expectNearChromium(width, {a: 374, b: 186, c: 280, d: 630, e: 210});
	expect(width("a") + width("b") + width("c")).toBe(840);
	expect(width("d") + width("e")).toBe(840);
	dom.dispose();
});

const WORDS = "lorem ipsum dolor sit amet ".repeat(12);
const BARE =
	"<style>body{margin:0} table{border-collapse:collapse} " +
	"td,th{padding:0;border:0}</style>";

// The numbers in these come from headless Chromium, its characters set to
// 8px apart and lines to 16px.
test("a col's percentage width, as an attribute or a style, takes that share of the table", async () => {
	const {width, dom} = renderPixels(
		BARE +
			"<table style=\"width:100%\">\n<col width=\"25%\">\n<col>\n" +
			`<tr><td id=a>ab</td><td id=b>${WORDS}</td></tr></table>` +
			"<table style=\"width:100%\"><colgroup>\n<col style=\"width:25%\">\n" +
			`<col>\n</colgroup><tr><td id=c>ab</td><td id=d>${WORDS}</td></tr>` +
			"</table><table style=\"width:100%\"><colgroup span=2 " +
			"style=\"width:20%\"></colgroup><tr><td id=e>ab</td><td id=f>cd</td>" +
			`<td id=g>${WORDS}</td></tr></table>`,
	);
	expectNearChromium(width, {
		a: 210,
		b: 630,
		c: 210,
		d: 630,
		e: 168,
		f: 168,
		g: 504,
	});
	dom.document.querySelector("col")!.setAttribute("width", "50%");
	await nextFrame(dom);
	expectNearChromium(width, {a: 420, b: 420});
	dom.dispose();
});

test("a th's width=\"N%\" attribute takes that share of the table", () => {
	const {width, dom} = renderPixels(
		BARE +
			`<table style="width:100%"><tr><th id=a width="40%">ab</th>` +
			`<td id=b>${WORDS}</td></tr></table>`,
	);
	expectNearChromium(width, {a: 336, b: 504});
	dom.dispose();
});

test("a colspan cell's percentage goes to its columns in proportion to their max-content", () => {
	const {width, dom} = renderPixels(
		BARE +
			"<table style=\"width:100%\"><tr><td id=s colspan=2 style=\"width:50%\">" +
			`ab</td><td id=c>${WORDS}</td></tr><tr><td id=a>aaaa</td><td id=b>bb` +
			"</td><td>c</td></tr></table>",
	);
	expectNearChromium(width, {s: 420, a: 280, b: 140, c: 420});
	dom.dispose();
});

test("percentages past 100% in all are cut back in column order", () => {
	const {width, dom} = renderPixels(
		BARE +
			"<table style=\"width:100%\"><tr><td id=a style=\"width:60%\">ab</td>" +
			`<td id=b style="width:60%">cd</td><td id=c>${WORDS}</td></tr></table>`,
	);
	expectNearChromium(width, {a: 480, b: 320, c: 40});
	expect(width("a") + width("b") + width("c")).toBe(840);
	dom.dispose();
});

test("percentage columns that leave room and have no other column to give it to share it by their percentages", () => {
	const {width, dom} = renderPixels(
		BARE +
			"<table style=\"width:100%\"><tr><td id=a style=\"width:20%\">ab</td>" +
			"<td id=b style=\"width:30%\">cd</td></tr></table>",
	);
	expectNearChromium(width, {a: 336, b: 504});
	dom.dispose();
});

test("a percentage column whose content is wider than its share keeps its content's width", () => {
	const {width, dom} = renderPixels(
		BARE +
			"<table style=\"width:100%\"><tr><td id=a style=\"width:10%\">" +
			`${"w".repeat(40)}</td><td id=b>${WORDS}</td></tr></table>`,
	);
	expectNearChromium(width, {a: 320, b: 520});
	dom.dispose();
});

test("a table narrower than its content keeps each percentage column at its content's width", () => {
	const {width, dom} = renderPixels(
		BARE +
			"<table style=\"width:200px\"><tr><td id=a style=\"width:50%\">" +
			`${"w".repeat(20)}</td><td id=b>${"v".repeat(15)}</td></tr></table>`,
	);
	expectNearChromium(width, {a: 160, b: 120});
	dom.dispose();
});

test("a percentage cell in a nested table is a share of the nested table", () => {
	const {width, dom} = renderPixels(
		BARE +
			"<table style=\"width:100%\"><tr><td id=o style=\"width:50%\">" +
			"<table style=\"width:100%\"><tr><td id=a style=\"width:30%\">x</td>" +
			`<td id=b>${WORDS}</td></tr></table></td><td id=p>${WORDS}</td></tr>` +
			"</table>",
	);
	expectNearChromium(width, {o: 420, a: 126, b: 294, p: 420});
	dom.dispose();
});

test("a table of auto width widens until each percentage column's share holds its content", () => {
	const {width, dom} = renderPixels(
		BARE +
			"<table id=t><tr><td id=a width=\"50%\">ab</td><td id=b>cdefgh</td>" +
			"</tr></table><div style=\"width:320px\"><table id=u><tr><td id=c>ab" +
			"</td><td id=d width=\"100%\">cd</td></tr></table></div>",
	);
	expectNearChromium(width, {t: 96, a: 48, b: 48, u: 320, c: 16, d: 304});
	dom.dispose();
});

test("fixed, percentage and auto columns together fill the table", () => {
	const {width, dom} = renderPixels(
		BARE +
			"<table style=\"width:100%\"><tr><td id=a style=\"width:80px\">ab</td>" +
			`<td id=b style="width:25%">cd</td><td id=c>${WORDS}</td>` +
			`<td id=d>${WORDS}</td></tr></table>`,
	);
	expectNearChromium(width, {b: 210});
	expect(["a", "b", "c", "d"].reduce((sum, id) => sum + width(id), 0))
		.toBe(840);
	dom.dispose();
});

test("table-layout:fixed sizes columns by the percentages of its cols and first row", () => {
	const {width, dom} = renderPixels(
		BARE +
			"<table style=\"width:100%;table-layout:fixed\"><col width=\"20%\">" +
			`<tr><td id=x>${WORDS}</td><td id=a style="width:25%">${WORDS}</td>` +
			"<td id=b>x</td><td id=c style=\"width:10%\">y</td></tr></table>",
	);
	expectNearChromium(width, {x: 168, a: 210, b: 378, c: 84});
	dom.dispose();
});

test("percentages size the columns of a table with separate borders", () => {
	const {width, dom} = renderPixels(
		"<style>body{margin:0}</style><table style=\"width:100%;" +
			"border-collapse:separate\"><tr><td id=a style=\"width:25%;" +
			`padding:0;border:8px solid">ab</td><td id=b style="padding:0;` +
			`border:8px solid">${WORDS}</td></tr></table>`,
	);
	expectNearChromium(width, {a: 210, b: 630});
	dom.dispose();
});

// A max-content probe of an inline-block with a max-width wraps at the
// max-width, or the cell keeps the height of lines the box never holds.
test("a cell is as tall as an inline-block that wraps at its max-width", async () => {
	const {rows, box, dom} = await render(
		"<table style=\"width:30ch\"><tr><td id=c style=\"padding:0\">" +
			"<div id=d style=\"display:inline-block;max-width:20ch\">" +
			"<div>aaaa bbbb cccc dddd eeee ffff gggg</div><div>last</div></div>" +
			"</td></tr></table>",
	);
	expect(rows).toEqual([
		"┌────────────────────────────┐",
		"│aaaa bbbb cccc dddd         │",
		"│eeee ffff gggg              │",
		"│last                        │",
		"└────────────────────────────┘",
	]);
	expect([box("#c").height, box("#d").height]).toEqual([5, 3]);
	dom.dispose();
});

// The card of relative-cards.html, whose last line drew over the rule
// under it.
test("a card's text in an inline-block with max-width and padding ends above the cell's bottom border", async () => {
	const terminal = new MockProcess({cols: 100, rows: 20});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 7, height: 15},
	});
	const line = "font-size: 14px; line-height: 1.43em";
	dom.document.body.innerHTML =
		"<style>body{margin:0}</style><table style=\"border-collapse:collapse;" +
		"width:432px;border:1px solid\"><tr><td id=c style=\"padding:0;" +
		"border:0;border-bottom:1px solid\"><div id=d style=\"display:" +
		"inline-block;max-width:418px;padding:13px 16px 15px 0\"><span " +
		"style=\"display:block;font-size:16px;line-height:1.43em\">xxxxxxxxxxx " +
		"xxxxxxxxx xxxxxxxxxx xxxxxxxx x xxx xxxx xxxxxxxx x xxxxxxxxxxx " +
		"xxxxxx x xxxxxxxxxxx xxxxxxx x xxxxxxxxxxx xx xxxx x xxxxxx x " +
		`xxxxxxx xxxxxxxx</span><div style="${line}">xxxxx xxxxx</div>` +
		`<div style="${line}">xxx xxxxx xxx xxxxxx xxxxxx</div>` +
		`<div style="${line}">xxx xxxxxxxx</div><div style="padding-top:` +
		"12px;line-height:1.5em;max-height:1.5em\"><span>xxx xx</span> " +
		"<span>xxxxxxxxx</span></div></div></td></tr></table>";
	await nextFrame(dom);
	const rect = (id: string) =>
		dom.document.getElementById(id)!.getBoundingClientRect();
	const rows = stripControlCodes(terminal.getStaticANSI()).split("\n");
	const bottom = (rect("c").bottom / 15) - 1;
	expect(rows[bottom].replace(/[─│┌┐└┘├┤]/g, "").trim()).toBe("");
	expect(rect("d").bottom).toBeLessThanOrEqual(rect("c").bottom - 15);
	dom.dispose();
});

// css-tables-3 §3.9.3: a column given a width reaches it before an auto
// column grows past its min-content. A newsletter's 96px avatar column
// beside a long description was drawn a sliver of its width.
test("a cell's width holds against a long auto column, and gives way first when there is too little", async () => {
	const words = "word ".repeat(80);
	const cases: Array<[number, string, number]> = [
		[60, "width=\"12\"", 12],
		[60, "style=\"width:12px\"", 12],
		// 6 of room past the two min-contents of 4: the sized column grows
		// first and the auto column keeps its minimum.
		[10, "width=\"12\"", 6],
	];
	for (const [tableWidth, attribute, expected] of cases) {
		const terminal = new MockProcess({cols: 80, rows: 30});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.innerHTML =
			`<div style="width:${tableWidth}px"><table style="width:100%;border-collapse:collapse">` +
			`<tr><td id="sized" ${attribute} style="padding:0;border:0"></td>` +
			`<td style="padding:0;border:0">${words}</td></tr></table></div>`;
		await nextFrame(dom);
		expect(dom.document.getElementById("sized")!.getBoundingClientRect().width)
			.toBe(expected);
		dom.dispose();
	}
});

test("a row is as tall as a grid whose max-width wraps its text", async () => {
	const {box, dom} = await render(
		"<div style=\"display: table-row\"><div>wider than the grid</div></div>" +
		"<div id=\"row\" style=\"display: table-row\">" +
		"<div id=\"grid\" style=\"display: grid; max-width: 10ch\">" +
		"xxword xx xx</div></div>",
	);
	expect(box("#grid").height).toBe(2);
	expect(box("#row").height).toBe(2);
	dom.dispose();
});

for (const display of ["table-row", "table-row-group", "table-caption"]) {
	test(`a canvas at display: ${display} stays a box on the line`, async () => {
		const dom = new TermDOM({
			transport: new MockProcess({cols: 20, rows: 8}).transport,
		});
		const {document} = dom;
		document.body.innerHTML =
			'<div><canvas width="5" height="3"></canvas></div>';
		await nextFrame(dom);
		const canvas = document.querySelector("canvas")!;
		canvas.style.display = display;
		await nextFrame(dom);
		const {width, height} = canvas.getBoundingClientRect();
		expect([width, height]).toEqual([5, 3]);
		dom.dispose();
	});
}
