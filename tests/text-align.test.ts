import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const COLUMN = "display: flex; flex-direction: column; align-items: center";

async function columnOf(
	item: string,
	style: string,
): Promise<{dom: TermDOM; item: DOMRect; text: DOMRect}> {
	const terminal = new MockProcess({cols: 60, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML = `<div style="${COLUMN}; ${style}">${item}</div>`;
	await nextFrame(dom);
	const element = document.querySelector("#item")!;
	const range = document.createRange();
	range.selectNodeContents(element.firstChild!);
	return {
		dom,
		item: element.getBoundingClientRect(),
		text: range.getBoundingClientRect(),
	};
}

for (const [name, item, style] of [
	[
		"centered",
		"<a id=item style='padding: 0 3ch'>Star</a>",
		"text-align: center",
	],
	["right-aligned", "<span id=item>Star</span>", "text-align: right"],
	["right-to-left", "<span id=item>Star</span>", "direction: rtl"],
	[
		"wider than its text",
		"<span id=item style='min-width: 20ch'>Star</span>",
		"text-align: center",
	],
] as const) {
	test(`the text of an inline flex item stays in its box: ${name}`, async () => {
		const {dom, item: box, text} = await columnOf(item, style);
		expect(text.left).toBeGreaterThanOrEqual(box.left);
		expect(text.right).toBeLessThanOrEqual(box.right);
		dom.dispose();
	});
}

test("text directly in a centered flex column is centered once", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		`<div style="${COLUMN}; text-align: center">Star</div>`;
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain(`${" ".repeat(8)}Star`);
	expect(terminal.getScreenContents()).not.toContain(`${" ".repeat(9)}Star`);
	dom.dispose();
});
