import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleSteps} from "../src/internal/cssselectors.ts";
import {absolutizeLengths, NO_LENGTHS} from "../src/internal/cssvalues.ts";
import {resolveLengthMath} from "../src/internal/layoutsolver.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

// Each input here has one number that, unclamped, drives work far past what a
// terminal can show. The render must come back quickly.
async function renderQuickly(html: string): Promise<void> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 24}).transport,
	});
	const start = Date.now();
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	expect(Date.now() - start).toBeLessThan(3000);
	dom.dispose();
}

test("huge borders and table sizes draw only the visible cells", async () => {
	for (const html of [
		"<style>p{border:1e9px solid}</style><p>x</p>",
		"<table border=1000000000><tr><td>x</table>",
		"<table width=1000000000><tr><td>x</table>",
		"<table border=1><tr><td height=1000000000>x</table>",
		"<hr width=1000000000>",
		"<table border=1 cellpadding=1000000000 cellspacing=1000000000><tr><td>x</table>",
	]) {
		await renderQuickly(html);
	}
});

test("a huge tab-size pads a tab to a bounded width", async () => {
	await renderQuickly("<style>pre{tab-size:1000000}</style><pre>a\tb</pre>");
	await renderQuickly("<style>pre{tab-size:1000000px}</style><pre>a\tb</pre>");
});

test("huge grid lines, spans and auto-fill counts are clamped", async () => {
	for (const css of [
		".c{grid-row:100000000}",
		".c{grid-column:100000000}",
		".c{grid-column:span 1000000}",
		".c{grid-row:-100000000}",
		".g{width:1e9px;grid-template-columns:repeat(auto-fill,1px)}",
	]) {
		await renderQuickly(
			`<style>.g{display:grid}${css}</style><div class=g><div class=c>x</div></div>`,
		);
	}
});

test("a grid item across thousands of lines both ways is placed as one area", async () => {
	for (const items of [
		"<div style=\"grid-row:1/10000;grid-column:1/10000\">x</div><div>y</div>",
		"<div style=\"grid-row:1/10000;grid-column:1/10000\">x</div>".repeat(3),
		"<div style=\"grid-row:span 1000;grid-column:span 1000\">x</div>".repeat(
			40,
		),
	]) {
		for (const flow of ["row", "column", "row dense"]) {
			await renderQuickly(
				`<div style="display:grid;grid-auto-flow:${flow}">${items}</div>`,
			);
		}
	}
});

// Timed against the same items placed sparsely, since how long 3000
// boxes take anyhow differs tenfold between the machines this runs on.
test(
	"thousands of dense grid items do not each search past all those before",
	async () => {
		const render = async (flow: string, item: string): Promise<number> => {
			const dom = new TermDOM({
				transport: new MockProcess({cols: 80, rows: 24}).transport,
			});
			const start = Date.now();
			dom.document.body.innerHTML =
			`<div style="display:grid;grid-auto-flow:${flow}">${
				`<div style="${item}">x</div>`.repeat(3000)
			}</div>`;
			await nextFrame(dom);
			dom.dispose();
			return Date.now() - start;
		};
		for (const item of [
			"grid-column:span 65",
			"grid-column:2;grid-row:span 65",
			"grid-row:2;grid-column:span 65",
		]) {
			const sparse = await render("row", item);
			expect(await render("row dense", item)).toBeLessThan(sparse * 5 + 500);
		}
	},
	120000,
);

test("a calc() nested past a hundred levels is left as written", async () => {
	const nest = (open: string, depth: number) =>
		`calc(${open.repeat(depth)}10ch${open === "(" ? ")".repeat(depth) : ""})`;
	for (const width of [nest("(", 20000), nest("- ", 20000)]) {
		await renderQuickly(`<p style="width:${width}">x</p>`);
	}
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 24}).transport,
	});
	dom.document.body.innerHTML =
		`<p style="width:${nest("(", 100)}">x</p>` +
		`<p style="width:${nest("(", 101)}">x</p>`;
	await nextFrame(dom);
	const [within, past] = [...dom.document.querySelectorAll("p")].map(
		(p) => p.getBoundingClientRect().width,
	);
	expect(within).toBe(10);
	expect(past).toBe(80);
	dom.dispose();
});

test("a table cell across thousands of rows and columns is placed as one span", async () => {
	await renderQuickly(
		"<table><tr><td colspan=1000 rowspan=65534>x<td>y<tr><td>z</table>",
	);
	await renderQuickly(
		`<table>${
			"<tr><td rowspan=65534 colspan=1000>a<td>b<td rowspan=3>c".repeat(40)
		}</table>`,
	);
});

test("a huge textarea cols or rows is clamped", async () => {
	await renderQuickly("<textarea cols=1000000000>x</textarea>");
	await renderQuickly("<textarea rows=1000000000>x</textarea>");
});

test("a repeating gradient on a huge box colors only the visible rows", async () => {
	await renderQuickly(
		"<div style=\"height:1e8px;overflow:auto;background:repeating-linear-gradient(red 0,blue 1px)\">x</div>",
	);
});

test("renderANSI paints a page taller than any grid in bands, and stops at 100000 rows", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 5}).transport,
	});
	const started = performance.now();
	const output = dom.renderANSI(
		"<table><tr><td height=1000000000>x</td></tr></table><p>after</p>",
	);
	expect(performance.now() - started).toBeLessThan(10000);
	expect(output.split("\n").length).toBe(100001);
	const short = dom.renderANSI(`<p style="margin-top: 1500px">deep</p>`);
	expect(short).toContain("deep");
	dom.dispose();
});

// Each was quadratic in how many there were: a relative color that does
// not parse rescanned what came after it, and light-dark() rescanned the
// value for quotes and copied it whole at every one.
test("relative colors that do not parse, and light-dark() many and nested, cost what they are long", async () => {
	for (const style of [
		`color: ${"rgb(from x ".repeat(16000)}`,
		`color: ${"rgb(from ".repeat(3200)}red r g b${")".repeat(3200)}`,
		`color: ${"light-dark(".repeat(32000)}red${", blue)".repeat(32000)}`,
		`box-shadow: ${Array.from({length: 32000}, () => "light-dark(red, blue) 1px 1px").join(",")}`,
		`box-shadow: ${Array.from({length: 16000}, () => "min(1px,2px) 1px red").join(",")}`,
	]) {
		await renderQuickly(`<p style="${style}">x</p>`);
	}
});

test("light-dark() picks the argument of the element's scheme, nested in either", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.body.innerHTML =
		"<p id=l style=\"color-scheme:light;color:light-dark(light-dark(red, green), blue)\">x</p>" +
		"<p id=d style=\"color-scheme:dark;color:light-dark(red, light-dark(green, blue))\">x</p>";
	const color = (id: string) =>
		dom.window.getComputedStyle(dom.document.getElementById(id)!).color;
	expect([
		color("l"),
		color("d"),
	]).toEqual(["rgb(255, 0, 0)", "rgb(0, 0, 255)"]);
	dom.dispose();
});

// Spread into Math.min(), 125,000 arguments overflowed the stack and
// ended the process.
test("a min() or max() of a hundred thousand arguments is left as written, not computed", () => {
	const args = Array.from({length: 130000}, () => "1px").join(",");
	const context = NO_LENGTHS;
	expect(absolutizeLengths(`min(${args})`, context)).toBe(`min(${args})`);
	expect(absolutizeLengths("max(3px, 2px, 5px)", context)).toBe("5px");
	const terms = Array.from({length: 200000}, (_, index) => ({
		type: "linear",
		length: index,
		percent: 0,
	}) as const);
	expect(resolveLengthMath({type: "max", terms}, 0)).toBe(199999);
	expect(resolveLengthMath({type: "min", terms}, 0)).toBe(0);
});

test("generated content that repeats an attribute stops at 64 KB", async () => {
	const readers = Array.from({length: 8000}, () => "attr(a)").join(" ");
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 24}).transport,
	});
	const start = Date.now();
	dom.document.body.innerHTML =
		`<style>p::before{content:${readers}}</style><p a="${"x".repeat(10000)}">y</p>`;
	await nextFrame(dom);
	expect(Date.now() - start).toBeLessThan(3000);
	dom.dispose();
});

test("a button's children changed many times in one batch are checked once", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 80, rows: 24}).transport,
	});
	const button = dom.document.createElement("button");
	for (let i = 0; i < 4000; i++) {
		button.append(" ", dom.document.createComment(""));
	}
	dom.document.body.append(button);
	await nextFrame(dom);
	const start = Date.now();
	for (let i = 0; i < 4000; i++) {
		const mark = dom.document.createElement("i");
		button.append(mark);
		mark.remove();
	}
	await nextFrame(dom);
	expect(Date.now() - start).toBeLessThan(3000);
	dom.dispose();
});

test("a long selector list costs in proportion to its length", async () => {
	const countSteps = async (count: number): Promise<number> => {
		const dom = new TermDOM({
			transport: new MockProcess({cols: 80, rows: 24}).transport,
		});
		await nextFrame(dom);
		const list = Array.from({length: count}, (_, index) => `.a${index} .b`);
		const start = getStyleSteps();
		dom.document.body.innerHTML =
			`<style>${list.join(",")}{color:red}</style><p class="b">x</p>`;
		await nextFrame(dom);
		const steps = getStyleSteps() - start;
		await dom.dispose();
		return steps;
	};
	const small = await countSteps(500);
	expect(small).toBeGreaterThan(500);
	expect(await countSteps(2000)).toBeLessThan(small * 5);
});

test("nested inline-blocks with percentage widths lay out quickly", async () => {
	for (const property of ["max-width: 90%", "width: 90%", "min-width: 90%"]) {
		await renderQuickly(
			`<span style="display: inline-block; ${property}">a `.repeat(20) +
				"<span style=\"display: inline-flex\">b</span>",
		);
	}
});

test("a frame's time grows no faster than the controls in a form", async () => {
	const timeFrame = async (inputs: number): Promise<number> => {
		const dom = new TermDOM({
			transport: new MockProcess({cols: 80, rows: 24}).transport,
			html: `<p>a</p><form>${"<input>".repeat(inputs)}</form>`,
		});
		await nextFrame(dom);
		let least = Infinity;
		for (let round = 0; round < 3; round++) {
			const start = performance.now();
			dom.document.querySelector("p")!.textContent = `b${round}`;
			await nextFrame(dom);
			least = Math.min(least, performance.now() - start);
		}
		dom.dispose();
		return least;
	};
	await timeFrame(50);
	const small = await timeFrame(200);
	// Six times the controls takes 36 times as long where each reads them all.
	expect(await timeFrame(1200)).toBeLessThan(small * 18 + 50);
});

test("listing every form's controls walks the page once", async () => {
	const timeForms = (count: number): number => {
		const dom = new TermDOM({
			transport: new MockProcess({cols: 80, rows: 24}).transport,
			html:
				"<form><input></form>".repeat(count) +
				"<input form='late'><form id='late'></form>",
		});
		const {document} = dom;
		const forms = [...document.forms];
		let least = Infinity;
		for (let round = 0; round < 3; round++) {
			document.body.append(document.createElement("input"));
			const start = performance.now();
			for (const form of forms) {
				expect(form.elements.length).toBe(1);
			}
			least = Math.min(least, performance.now() - start);
		}
		dom.dispose();
		return least;
	};
	timeForms(50);
	const small = timeForms(200);
	expect(timeForms(1600)).toBeLessThan(small * 24 + 50);
});
