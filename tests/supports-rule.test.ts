/**
 * An @supports rule's style rules apply only where its condition holds
 * (css-conditional-3 §6), as CSS.supports() answers it.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const CONDITIONS = [
	"(display: flex)",
	"(bogus: 1)",
	"not (color: tan)",
	"not (color: bogus(1))",
	"(color: light-dark(tan, tan))",
	"not (color: light-dark(tan, tan))",
	"(display: grid) and (bogus: 1)",
	"(display: grid) or (bogus: 1)",
	"selector(:has(a))",
];

test("an @supports rule applies where its condition holds and nowhere else", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 12}).transport,
	});
	const {document, window} = dom;
	document.head.innerHTML =
		"<style>" +
		CONDITIONS.map((condition, index) =>
			`@supports ${condition} { #c${index} { color: rgb(1, 2, 3) } }`,
		).join("\n") +
		"</style>";
	document.body.innerHTML = CONDITIONS.map((_, index) =>
		`<p id="c${index}">x</p>`,
	).join("");
	await nextFrame(dom);
	const applied = CONDITIONS.map((_, index) =>
		window.getComputedStyle(document.getElementById(`c${index}`)!).color ===
			"rgb(1, 2, 3)",
	);
	expect(applied).toEqual(
		CONDITIONS.map((condition) => window.CSS.supports(condition)),
	);
	expect(applied).toEqual([
		true,
		false,
		false,
		true,
		true,
		false,
		false,
		true,
		true,
	]);
	dom.dispose();
});

test("an @supports rule nested in a style rule applies only where its condition holds", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 4}).transport,
	});
	const {document, window} = dom;
	document.head.innerHTML =
		"<style>p { @supports (bogus: 1) { color: rgb(1, 2, 3) } " +
		"@supports (display: block) { background-color: rgb(4, 5, 6) } }</style>";
	document.body.innerHTML = "<p>x</p>";
	await nextFrame(dom);
	const style = window.getComputedStyle(document.querySelector("p")!);
	expect(style.color).not.toBe("rgb(1, 2, 3)");
	expect(style.backgroundColor).toBe("rgb(4, 5, 6)");
	dom.dispose();
});
