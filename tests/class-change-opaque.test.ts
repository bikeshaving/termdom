/**
 * A rule that reads classes inside an argument, as `:nth-child(1 of
 * [class~="b"])` does, is restyled for by what it could reach. Each page
 * takes class changes and must style as one built with them does.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

// The rule, the page, and the changes of one batch: `selector:class`.
const CASES: Array<[string, string, string[]]> = [
	[
		"section :nth-child(1 of [class~=\"b\"]) { color: rgb(255, 0, 0) }",
		"<section><p id=t>one<i>x</i></p><p class=b>two</p></section>",
		["#t:b"],
	],
	[
		".k :nth-child(1 of [class~=\"b\"]) i { color: rgb(255, 0, 0) }",
		"<main class=k><p id=t><i>x</i></p><p class=b><i>y</i></p></main>",
		["#t:b"],
	],
	[
		".k :not(:nth-child(1 of [class])) i { color: rgb(255, 0, 0) }",
		"<main class=k><p id=t><i>x</i></p><p class=b><i>y</i></p></main>",
		["#t:b"],
	],
	// What the rule requires above changes in the batch too.
	[
		".k :nth-child(1 of [class~=\"b\"]) i { color: rgb(255, 0, 0) }",
		"<main id=m class=k><p id=t class=b><i>x</i></p><p><i>y</i></p></main>",
		["#m:k", "#t:b"],
	],
	[
		"#m :nth-child(1 of [class~=\"b\"]) i { color: rgb(255, 0, 0) }",
		"<main id=m class=k><p id=t class=b><i>x</i></p><p><i>y</i></p></main>",
		["#t:b", "#m:k"],
	],
	// Nothing the rule requires is above, and the class is on <body>.
	[
		".k :nth-child(1 of [class~=\"b\"]) i { color: rgb(255, 0, 0) }",
		"<main><p class=b><i>x</i></p><p><i>y</i></p></main>",
		["body:z"],
	],
];

function read(dom: TermDOM): string {
	return [...dom.document.body.querySelectorAll("*")]
		.map((element) => dom.window.getComputedStyle(element).color)
		.join(" ");
}

test("class changes restyle what a rule reading classes in an argument reaches", async () => {
	for (const [css, body, changes] of CASES) {
		const dom = new TermDOM({transport: new MockProcess().transport});
		dom.document.head.innerHTML = `<style>${css}</style>`;
		dom.document.body.innerHTML = body;
		await dom.attach();
		await nextFrame(dom);
		read(dom);
		for (let round = 0; round < 3; round++) {
			for (const change of changes) {
				const [selector, name] = change.split(":");
				dom.document.querySelector(selector)!.classList.toggle(name);
			}
			const whole = new TermDOM({transport: new MockProcess().transport});
			whole.document.head.innerHTML = `<style>${css}</style>`;
			whole.document.body.className = dom.document.body.className;
			whole.document.body.innerHTML = dom.document.body.innerHTML;
			expect({css, round, colors: read(dom)}).toEqual({
				css,
				round,
				colors: read(whole),
			});
			await whole.dispose();
		}
		await dom.dispose();
	}
});
