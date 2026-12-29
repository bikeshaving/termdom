import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess} from "./test-utils.js";

// The cascade drops a rule's style object once it has the rule's block, so
// one read later is made again from that block.
const RULES = [
	"p { margin-left: 1px; color: red !important; --x: a b; margin-top: 2px; }",
	"p { font: menu; color: blue; }",
	"p { padding: 1px 2px; padding-left: 3px !important; }",
	"p { margin-inline-start: 5px; margin-left: 7px; }",
	"p { margin-left: 7px; margin-inline-start: 5px; }",
	"p { }",
];

for (const css of RULES) {
	test(`a rule's style reads the same after the cascade: ${css}`, async () => {
		const dom = new TermDOM({transport: new MockProcess().transport});
		const window = dom.window as any;
		const read = (rule: CSSStyleRule): unknown => ({
			text: rule.cssText,
			names: [...rule.style],
			first: rule.style[0],
			values: [...rule.style].map((name) => [
				rule.style.getPropertyValue(name),
				rule.style.getPropertyPriority(name),
			]),
		});
		const fresh = new window.CSSStyleSheet();
		fresh.replaceSync(css);
		dom.document.body.innerHTML = `<style>${css}</style><p>t</p>`;
		const p = dom.document.querySelector("p")!;
		void window.getComputedStyle(p).color;
		const rule = dom.document.styleSheets[0].cssRules[0] as CSSStyleRule;
		expect(read(rule)).toEqual(read(fresh.cssRules[0]));
		const {style} = rule;
		void window.getComputedStyle(p).color;
		expect(rule.style).toBe(style);
		expect(style.parentRule).toBe(rule);
		style.setProperty("color", "rgb(0, 0, 9)", "important");
		expect(window.getComputedStyle(p).color).toBe("rgb(0, 0, 9)");
		expect(rule.cssText).toContain("rgb(0, 0, 9) !important");
		await dom.dispose();
	});
}

test("the last declared of a logical property and its physical twin wins", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.body.innerHTML = `<style>
		.a { margin-inline-start: 5px; margin-left: 7px }
		.b { margin-left: 7px; margin-inline-start: 5px }
		.c { margin-left: 7px; margin-inline: 5px }
		.d { margin-inline: 5px; margin: 7px }
	</style><p class=a></p><p class=b></p><p class=c></p><p class=d></p>`;
	const read = [...dom.document.querySelectorAll("p")].map((p) =>
		dom.window.getComputedStyle(p).marginLeft);
	expect(read).toEqual(["7px", "5px", "5px", "7px"]);
	await dom.dispose();
});
