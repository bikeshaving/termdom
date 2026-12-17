/**
 * Text in a fully transparent color keeps its cells and draws nothing in
 * them. Reddit hides a search field's placeholder that way and draws its
 * own centered in its place.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const PAGE = (hidden: string): string => `<style>
.a::placeholder { color: ${hidden} }
.b { color: ${hidden} }
.e::before { content: "MARK"; color: ${hidden} }
.d { background: rgb(0, 0, 200) }
</style>
<p>1 <textarea class="a" rows="1" placeholder="HIDDEN"></textarea></p>
<p>2 <span class="b">HIDDEN</span> end</p>
<p>3 <input class="a" placeholder="HIDDEN"></p>
<p class="d">4 <span class="b">HIDDEN</span> end</p>
<p class="e">5 end</p>`;

async function draw(hidden: string): Promise<string[]> {
	const terminal = new MockProcess({cols: 60, rows: 20});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = PAGE(hidden);
	await dom.attach();
	await nextFrame(dom);
	const lines = terminal.getPlainText().split("\n");
	await dom.dispose();
	return lines;
}

test("text in a fully transparent color draws nothing and keeps its cells", async () => {
	for (const hidden of [
		"transparent",
		"rgba(255, 0, 0, 0)",
		"rgb(0 0 0 / 0%)",
	]) {
		const drawn = await draw(hidden);
		const shown = await draw("rgb(0, 0, 0)");
		const screen = drawn.join("\n");
		expect({
			hidden,
			shows: screen.includes("HIDDEN") || screen.includes("MARK"),
		})
			.toEqual({hidden, shows: false});
		// What follows the hidden text stands where it would if it showed.
		const ends = (lines: string[]): number[] =>
			lines.map((line) => line.indexOf("end"));
		expect({hidden, ends: ends(drawn)}).toEqual({hidden, ends: ends(shown)});
	}
});
