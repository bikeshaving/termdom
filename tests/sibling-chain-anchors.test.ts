/**
 * A compound after a sibling combinator changes without its anchor's keys
 * changing when the anchor tests where it stands or follows a sibling
 * combinator itself, and a removed anchor may be changed before the batch
 * is read. Each change must leave the target as a fresh page styles it.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const cases: Array<[string, string, string, (list: Element) => void]> = [
	[
		"chain + +: non-anchor between goes",
		".a + i + u { color: red }",
		"<b class=a>a</b><s>x</s><i>i</i><u id=t>t</u>",
		(list) => list.querySelector("s")!.remove(),
	],
	[
		"chain + ~: non-anchor between goes",
		".a + i ~ u { color: red }",
		"<b class=a>a</b><s>x</s><i>i</i><b>q</b><u id=t>t</u>",
		(list) => list.querySelector("s")!.remove(),
	],
	[
		"chain + +: non-anchor comes",
		".a + i + u { color: red }",
		"<b class=a>a</b><i>i</i><u id=t>t</u>",
		(list) =>
			list.querySelector("i")!.before(list.ownerDocument.createElement("s")),
	],
	[
		"first-child anchor: non-anchor before goes",
		"i:first-child + u { color: red }",
		"<s>x</s><i>i</i><u id=t>t</u>",
		(list) => list.querySelector("s")!.remove(),
	],
	[
		"first-child anchor ~: non-anchor comes first",
		"i:first-child ~ u { color: red }",
		"<i>i</i><b>q</b><u id=t>t</u>",
		(list) => list.prepend(list.ownerDocument.createElement("s")),
	],
	[
		"nth-child anchor: non-anchor before goes",
		"i:nth-child(2) ~ u { color: red }",
		"<s>x</s><s>y</s><i>i</i><b>q</b><u id=t>t</u>",
		(list) => list.querySelector("s")!.remove(),
	],
	[
		"removed anchor loses its class in the same batch",
		".a ~ u { color: red }",
		"<i>p</i><b class=a>a</b><b>q</b><u id=t>t</u>",
		(list) => {
			const a = list.querySelector(".a")!;
			a.remove();
			a.className = "";
		},
	],
];
for (const [name, css, body, change] of cases) {
	test(name, async () => {
		const dom = new TermDOM({transport: new MockProcess().transport});
		dom.document.head.innerHTML = `<style>${css}</style>`;
		dom.document.body.innerHTML = `<div>${body}</div>`;
		await dom.attach();
		await nextFrame(dom);
		const target = dom.document.getElementById("t")!;
		void dom.window.getComputedStyle(target).color;
		change(dom.document.body.firstElementChild!);
		await nextFrame(dom);
		const after = dom.window.getComputedStyle(target).color;
		const whole = new TermDOM({transport: new MockProcess().transport});
		whole.document.head.innerHTML = dom.document.head.innerHTML;
		whole.document.body.innerHTML = dom.document.body.innerHTML;
		await whole.attach();
		const fresh = whole.window.getComputedStyle(
			whole.document.getElementById("t")!,
		).color;
		expect(after).toBe(fresh);
		await dom.dispose();
		await whole.dispose();
	});
}
