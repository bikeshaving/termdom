/**
 * Layout rules that were written in more than one place and gave different
 * answers: each case here is one that a copy got wrong.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

type Box = [x: number, y: number, width: number, height: number];

// The boxes of the elements with ids, in cells.
async function boxes(
	html: string,
	change?: (document: Document) => void,
): Promise<Record<string, Box>> {
	const terminal = new MockProcess({cols: 60, rows: 24});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.style.margin = "0";
	document.body.innerHTML = html;
	dom.attach();
	await nextFrame(dom);
	if (change) {
		change(document);
		await nextFrame(dom);
	}
	const ruler = document.createElement("div");
	ruler.style.cssText = "position:absolute;width:1ch;height:1lh";
	document.body.append(ruler);
	const cell = ruler.getBoundingClientRect();
	const found: Record<string, Box> = {};
	for (const element of document.querySelectorAll("[id]")) {
		const rect = element.getBoundingClientRect();
		found[element.id] = [
			rect.x / cell.width,
			rect.y / cell.height,
			rect.width / cell.width,
			rect.height / cell.height,
		];
	}
	dom.dispose();
	return found;
}

test("a flex container keeps its minimum size", async () => {
	for (const display of ["block", "flex", "grid"]) {
		const {a, b, c} = await boxes(
			`
			<div id=a style="display:${display};height:2lh;min-height:5lh"></div>
			<div id=b style="display:${display};position:absolute;width:2ch;
				min-width:10ch;height:2lh;min-height:4lh"></div>
			<div id=c style="display:${display};height:9lh;max-height:3lh"></div>`,
		);
		expect(a[3]).toBe(5);
		expect(b.slice(2)).toEqual([10, 4]);
		expect(c[3]).toBe(3);
	}
});

test("items fill the size a minimum gives their flex container", async () => {
	const {a} = await boxes(
		`
		<div style="display:flex;width:10ch;min-width:20ch;height:1lh;
			min-height:3lh"><div id=a style="flex:1"></div></div>`,
	);
	expect(a).toEqual([0, 0, 20, 3]);
});

test("one auto margin between two insets takes the room", async () => {
	const {a, b, c} = await boxes(
		`
		<div style="position:relative;width:40ch;height:10lh">
		<div id=a style="position:absolute;left:0;right:0;width:10ch;
			margin-left:auto;top:0;bottom:0;height:1lh;margin-top:auto"></div>
		<div id=b style="position:absolute;left:0;right:0;width:10ch;
			margin-right:auto"></div>
		<div id=c style="position:absolute;inset:0;width:10ch;height:2lh;
			margin:auto"></div></div>`,
	);
	expect(a.slice(0, 2)).toEqual([30, 9]);
	expect(b[0]).toBe(0);
	expect(c.slice(0, 2)).toEqual([15, 4]);
});

test("an absolute box in a grid area keeps its margins", async () => {
	const {a, b} = await boxes(
		`
		<div style="display:grid;position:relative;width:20ch;
			grid-template-columns:20ch;grid-template-rows:8lh">
		<div id=a style="position:absolute;grid-column:1;justify-self:end;
			width:5ch;margin-right:2ch"></div>
		<div id=b style="position:absolute;grid-row:1;align-self:end;
			height:1lh;margin-bottom:2lh"></div></div>`,
	);
	expect(a[0]).toBe(13);
	expect(b[1]).toBe(5);
});

for (const display of ["flex", "grid"]) {
	test(`a ${display} row holds items moved to a baseline`, async () => {
		const html = `
			<div id=row style="display:${display};width:20ch;
				grid-template-columns:10ch 10ch;align-items:baseline">
			<div id=a style="padding-top:2lh;box-sizing:content-box">a</div>
			<div id=b>1<br>2<br>3</div></div><div id=after>x</div>`;
		const fresh = await boxes(html);
		expect(fresh.b[1]).toBe(2);
		expect(fresh.row[3]).toBe(5);
		expect(fresh.after[1]).toBe(5);

		// A kept layout gives the same answer as a fresh one.
		const kept = await boxes(html, (document) => {
			document.getElementById("b")!.style.height = "4lh";
		});
		expect(kept.row[3]).toBe(6);
	});

	test(`a ${display} baseline counts top margins`, async () => {
		const {a, b} = await boxes(
			`
			<div style="display:${display};width:20ch;
				grid-template-columns:10ch 10ch;align-items:baseline">
			<div id=a style="margin-top:2lh">a</div><div id=b>b</div></div>`,
		);
		expect([a[1], b[1]]).toEqual([2, 2]);
	});

	test(`a ${display} centers an odd space with the cell after`, async () => {
		const {a, b} = await boxes(
			`
			<div style="display:${display};width:10ch;
				grid-template-columns:10ch;justify-content:center;
				justify-items:center;height:4lh;align-items:center">
			<div id=a style="width:5ch;height:1lh"></div></div>
			<div style="display:${display};width:10ch">
			<div id=b style="width:5ch;margin:0 auto"></div></div>`,
		);
		expect(a.slice(0, 2)).toEqual([2, 1]);
		expect(b[0]).toBe(2);
	});
}

test("a block's auto margins leave the odd cell after it", async () => {
	const {a} = await boxes(
		"<div style=\"width:10ch\"><div id=a style=\"width:5ch;margin:0 auto\">" +
			"</div></div>",
	);
	expect(a[0]).toBe(2);
});

test("a grid item's percentage margin is of its own area", async () => {
	const {grid} = await boxes(
		`
		<div style="width:40ch"><div id=grid style="display:grid;width:20ch;
			grid-template-columns:10ch 10ch">
		<div style="margin-top:50%;height:1lh"></div></div></div>`,
	);
	const {grid: same} = await boxes(
		`
		<div style="width:40ch"><div id=grid style="display:grid;width:20ch;
			grid-template-columns:10ch 10ch">
		<div style="margin-top:5ch;height:1lh"></div></div></div>`,
	);
	expect(grid[3]).toBe(same[3]);
});

test("right and bottom move a relative box", async () => {
	const {a, b, c, d, e} = await boxes(
		`
		<div style="width:40ch">
		<div id=a style="position:relative;right:-2ch;bottom:-1lh;width:5ch">a</div>
		<span id=b style="position:relative;right:-2ch;bottom:-1lh">b</span>
		<div id=c style="position:relative;left:3ch;right:9ch;width:5ch">c</div>
		<div><span id=d style="position:relative;left:3ch;right:9ch">d</span></div>
		<div><span id=e style="position:relative;right:-10%">e</span></div></div>`,
	);
	expect(a.slice(0, 2)).toEqual([2, 1]);
	expect(b.slice(0, 2)).toEqual([2, 2]);
	expect(c[0]).toBe(3);
	expect(d[0]).toBe(3);
	expect(e[0]).toBe(4);
});

test("a preserved newline breaks a line a nowrap element opens", async () => {
	const {a} = await boxes(
		"<div id=a style=\"white-space:pre\">" +
			"<span style=\"white-space:nowrap\">a</span>b\nc</div>",
	);
	expect(a[3]).toBe(2);
});

test("flex-wrap on a grid leaves its items' alignment alone", async () => {
	const {a} = await boxes(
		`
		<div style="display:grid;flex-wrap:wrap-reverse;grid-template-rows:6lh">
		<div id=a style="align-self:start;height:1lh"></div></div>`,
	);
	expect(a[1]).toBe(0);
});

test("a last baseline is the end of a line", async () => {
	for (const display of ["flex", "grid"]) {
		const {a, b, row} = await boxes(
			`
			<div id=row style="display:${display};width:20ch;
				grid-template-columns:10ch 10ch">
			<div id=a style="align-self:baseline;padding-top:2lh">a</div>
			<div id=b style="align-self:last baseline">b</div></div>`,
		);
		expect(row[3]).toBe(3);
		expect([a[1], b[1]]).toEqual([0, 2]);
	}
});

test("a column with no height of its own keeps its items' bases", async () => {
	const {column, a, b} = await boxes(
		`
		<div style="display:flex;flex-direction:column">
		<div id=column style="display:flex;flex-direction:column;flex-basis:0;
			min-height:auto">
		<div id=a style="flex:0 0 4lh">a</div>
		<div id=b style="flex:1 1 3lh">b</div></div></div>`,
	);
	expect([column[3], a[3], b[3]]).toEqual([7, 4, 3]);
});

test("a grid places an absolute box inside one of its items", async () => {
	const html = (area: string, insets: string): string => `
		<div style="display:grid;position:relative;width:30ch;padding:1lh 2ch;
			grid:2lh 3lh / 10ch 12ch">
		<div style="grid-area:1/1">x<div id=a
			style="position:absolute;grid-area:${area};${insets}"></div></div></div>`;
	const all = "left:0;right:0;top:0;bottom:0";
	expect((await boxes(html("2/2/3/3", all))).a).toEqual([12, 3, 12, 3]);
	// Line 1 is where the first track starts, past the padding.
	expect((await boxes(html("auto/auto/1/1", all))).a).toEqual([0, 0, 2, 1]);
	// With no insets it stays where it was written.
	const {a} = await boxes(html("2/2/3/3", "width:1ch;height:1lh"));
	expect(a).toEqual([2, 2, 1, 1]);
});

test("a button leaves a grid as its parent is positioned", async () => {
	const html = (outer: string, button: string): string => `
		<div id=outer style="${outer}"><span style="position:relative">
		<button id=a style="${button}">long words</button></span></div>`;
	const after = ["float:left", "position:fixed;bottom:0;right:0"] as const;
	const live = await boxes(
		html("position:relative", "display:grid"),
		(document) => {
			document.getElementById("outer")!.setAttribute("style", after[0]);
			document.getElementById("a")!.setAttribute("style", after[1]);
		},
	);
	expect(live.a).toEqual((await boxes(html(...after))).a);
});
