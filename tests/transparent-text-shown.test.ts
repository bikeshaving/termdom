/**
 * Transparent text a page draws some other way keeps its glyphs: clipped
 * to a gradient background, on the element or an ancestor and under the
 * prefixed name, or with a shadow.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const readScreen = (terminal: MockProcess): string =>
	terminal
		.getPlainText()
		.split("\n")
		.map((line) => line.trimEnd())
		.join("\n")
		.trimEnd();

async function draw(
	html: string,
	after?: (dom: TermDOM) => void,
): Promise<string> {
	const terminal = new MockProcess({cols: 60, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = html;
	await dom.attach();
	await nextFrame(dom);
	if (after) {
		after(dom);
		await nextFrame(dom);
	}
	const s = readScreen(terminal);
	await dom.dispose();
	return s;
}

test("bg-clip-text own text", async () => {
	expect(
		await draw(
			`<h1 style="background: linear-gradient(red, blue); background-clip: text; color: transparent">Hello world</h1>`,
		),
	).toContain("Hello world");
});
test("bg-clip-text nested inline", async () => {
	expect(
		await draw(
			`<h1 style="background: linear-gradient(red, blue); background-clip: text; color: transparent">Hello <span>big</span> <a href=x>world</a></h1>`,
		),
	).toContain("Hello big world");
});
test("-webkit-background-clip", async () => {
	expect(
		await draw(
			`<h1 style="background: linear-gradient(red, blue); -webkit-background-clip: text; color: transparent">Hello</h1>`,
		),
	).toContain("Hello");
});
test("text-shadow on transparent text", async () => {
	expect(
		await draw(
			`<p style="color: transparent; text-shadow: 0 0 0 #000">Hello</p>`,
		),
	).toContain("Hello");
});

test("transparent text keeps its underline and draws no glyphs", async () => {
	const terminal = new MockProcess({cols: 40, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<p style='color: transparent; text-decoration: underline'>Hello</p>";
	await dom.attach();
	await nextFrame(dom);
	const line = (terminal as any).terminal.buffer.active.getLine(0);
	const underlined = [0, 1, 2, 3, 4].map((col) =>
		Boolean(line.getCell(col).isUnderline()));
	expect(underlined).toEqual([true, true, true, true, true]);
	expect(readScreen(terminal)).not.toContain("Hello");
	await dom.dispose();
});
