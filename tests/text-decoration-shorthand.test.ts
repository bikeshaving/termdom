/**
 * The text-decoration shorthand sets text-decoration-color from its
 * color, in any order, and resets it to currentcolor when it has none.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const VALUES = [
	"underline red",
	"red underline",
	"wavy light-dark(red, blue) underline",
	"underline currentcolor",
	"underline",
	"line-through rgb(1 2 3) dotted",
];

test("text-decoration sets its color longhand from the shorthand", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 8}).transport,
		colorScheme: "dark",
	});
	const {document} = dom;
	document.head.innerHTML =
		"<style>:root { color-scheme: light dark }" +
		"p { color: rgb(9, 9, 9); text-decoration-color: lime }" +
		VALUES.map((value, index) => `.t${index} { text-decoration: ${value} }`)
			.join(" ") +
		"</style>";
	document.body.innerHTML = VALUES.map((_, index) =>
		`<p class="t${index}">x</p>`,
	).join("");
	await nextFrame(dom);
	const colors = VALUES.map((_, index) =>
		dom.window.getComputedStyle(document.querySelector(`.t${index}`)!)
			.textDecorationColor,
	);
	expect(colors).toEqual([
		"rgb(255, 0, 0)",
		"rgb(255, 0, 0)",
		"rgb(0, 0, 255)",
		"rgb(9, 9, 9)",
		"rgb(9, 9, 9)",
		"rgb(1, 2, 3)",
	]);
	const element = document.querySelector(".t0") as HTMLElement;
	element.style.textDecoration = "overline blue";
	expect(element.style.textDecorationColor).toBe("blue");
	expect(dom.window.getComputedStyle(element).textDecoration).toBe(
		"overline rgb(0, 0, 255)",
	);
	dom.dispose();
});
