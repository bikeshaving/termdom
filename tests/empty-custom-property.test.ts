/**
 * A custom property may be empty (css-variables-1 §2): `--x: ;` is a
 * value, not the guaranteed-invalid one, so var(--x) substitutes nothing
 * and its fallback is not taken. Only `initial` makes it invalid.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

async function open(css: string, body: string): Promise<TermDOM> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 6}).transport,
	});
	dom.document.head.innerHTML = `<style>${css}</style>`;
	dom.document.body.innerHTML = body;
	await nextFrame(dom);
	return dom;
}

// csstools' light-dark() polyfill: the toggle holds the value only while
// --on is empty, and an invalid toggle falls back.
test("an empty custom property substitutes nothing and keeps var() from its fallback", async () => {
	const dom = await open(
		".empty { --on: ; } .tight { --on:; } .off { --on: initial; }" +
		"p { --toggle: var(--on) rgb(1, 2, 3); color: var(--toggle, rgb(4, 5, 6));" +
		" --joined: a var(--on) b; --fallback: var(--on, fb);" +
		" --chain: var(--on); background-color: var(--chain, rgb(7, 8, 9)); }",
		"<p class=\"empty\">e</p><p class=\"tight\">t</p><p class=\"off\">o</p>",
	);
	const read = (selector: string) => {
		const style = dom.window.getComputedStyle(
			dom.document.querySelector(selector)!,
		);
		return [
			style.color,
			style.getPropertyValue("--toggle"),
			style.getPropertyValue("--joined"),
			style.getPropertyValue("--fallback"),
			// An empty --chain is a value, so its fallback is not taken.
			style.backgroundColor === "rgb(7, 8, 9)",
		];
	};
	expect(read(".empty")).toEqual([
		"rgb(1, 2, 3)",
		"rgb(1, 2, 3)",
		"a  b",
		"",
		false,
	]);
	expect(read(".tight")).toEqual([
		"rgb(1, 2, 3)",
		"rgb(1, 2, 3)",
		"a  b",
		"",
		false,
	]);
	expect(read(".off")).toEqual(["rgb(4, 5, 6)", "", "", "fb", true]);
	dom.dispose();
});

test("an empty custom property reads as the empty string, and is there where an unset one is not", async () => {
	const dom = await open(
		".a { --x: ; }",
		"<p class=\"a\" style=\"--y: ; --z:;\">a</p>",
	);
	const element = dom.document.querySelector("p")! as HTMLElement;
	const computed = dom.window.getComputedStyle(element);
	expect(computed.getPropertyValue("--x")).toBe("");
	expect(computed.getPropertyValue("--unset")).toBe("");
	expect([...computed]).toContain("--x");
	expect([...computed]).not.toContain("--unset");
	expect(element.style.getPropertyValue("--y")).toBe("");
	expect(element.style.length).toBe(2);
	expect(element.style.cssText).toBe("--y: ; --z: ;");
	const rule = dom.document.styleSheets[0].cssRules[0] as CSSStyleRule;
	expect(rule.cssText).toBe(".a { --x: ; }");
	expect(rule.style.getPropertyValue("--x")).toBe("");
	expect(rule.style.length).toBe(1);
	dom.dispose();
});

test("an empty value is invalid for a property that is not custom", async () => {
	const dom = await open(
		"p { color: rgb(1, 2, 3); } .e { --x: ; color: var(--x); }",
		"<p class=\"e\" style=\"color: ;\">e</p>",
	);
	const element = dom.document.querySelector("p")! as HTMLElement;
	expect(element.style.length).toBe(0);
	// Invalid at computed-value time: color inherits.
	expect(dom.window.getComputedStyle(element).color).not.toBe("rgb(1, 2, 3)");
	dom.dispose();
});

test("an empty custom property in a style attribute is a value too", async () => {
	const dom = await open(
		"p { --on: initial; --t: var(--on) rgb(1, 2, 3); color: var(--t, rgb(4, 5, 6)) }",
		"<p style=\"--on: ;\">x</p>",
	);
	expect(
		dom.window.getComputedStyle(dom.document.querySelector("p")!).color,
	).toBe("rgb(1, 2, 3)");
	dom.dispose();
});
