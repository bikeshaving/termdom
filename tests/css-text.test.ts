/**
 * How the text of sheets, style attributes and values is read and written
 * back.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess} from "./test-utils.js";

interface Fixture {
	dom: TermDOM;
	document: Document;
	window: TermDOM["window"];
	element: HTMLElement;
	sheet: CSSStyleSheet;
	style: CSSStyleDeclaration;
	texts(): string[];
}

function create(css = "", html = "<p></p>"): Fixture {
	const dom = new TermDOM({
		transport: new MockProcess().transport,
		html: `<style>${css}</style><body>${html}`,
	});
	const {document, window} = dom;
	const element = document.body.firstElementChild as HTMLElement;
	const sheet = document.styleSheets[0];
	return {
		dom,
		document,
		window,
		element,
		sheet,
		style: window.getComputedStyle(element),
		texts: () => Array.from(sheet.cssRules, (rule) => rule.cssText),
	};
}

test("a name every object has is not a value, an attribute's or a color's", () => {
	const {document, window} = create();
	document.body.innerHTML =
		"<table><td valign=constructor bgcolor=constructor>a</table>" +
		"<ol type=constructor><li>b</ol><p align=constructor>c</p>";
	for (const element of document.body.querySelectorAll("*")) {
		element.setAttribute("constructor", "x");
		expect(window.getComputedStyle(element).color).toBe("rgb(255, 255, 255)");
	}
	document.body.style.color = "constructor";
	expect(document.body.style.color).toBe("");
});

test("a bad declaration ends at its semicolon", () => {
	expect(create("q { color red; &:hover { color: red } }").texts()[0])
		.toContain("&:hover");
	expect(create("q { 5: 3; --a:{b:c}; top: 1px }").texts()[0])
		.toContain("--a:");
});

test(":lang() serializes its arguments", () => {
	expect(create(":lang(en, fr) {} :lang(\"en\") {}").texts()).toEqual([
		":lang(en, fr) { }",
		":lang(\"en\") { }",
	]);
});

test("a type selector that ends in an escaped star has a type's weight", () => {
	const {document, window} =
		create("a\\* { color: red } :where(a\\*) { color: blue }");

	const parsed = new (window as any).DOMParser().parseFromString(
		"<a*></a*>",
		"text/html",
	);
	const starred = document.importNode(parsed.body.firstElementChild!, true);
	document.body.append(starred);
	expect(window.getComputedStyle(starred).color).toBe("rgb(255, 0, 0)");
});

test("color-mix() interpolates in every color space", () => {
	const {element, style} = create();
	const spaces = [
		"srgb",
		"srgb-linear",
		"display-p3",
		"a98-rgb",
		"prophoto-rgb",
		"rec2020",
		"lab",
		"oklab",
		"xyz",
		"xyz-d50",
		"xyz-d65",
		"hsl",
		"hwb",
		"lch",
		"oklch",
	];
	for (const space of spaces) {
		// Two of one color mix to it in any space.
		element.style.color = `color-mix(in ${space}, teal, teal)`;
		expect(`${space} ${style.color}`).toBe(`${space} rgb(0, 128, 128)`);
	}
	element.style.color = "color-mix(in hsl, red, lime)";
	expect(style.color).toBe("rgb(255, 255, 0)");
	// A gray takes the other color's hue.
	element.style.color = "color-mix(in hsl, white, blue)";
	expect(style.color).toBe("rgb(159, 159, 223)");
});

test("a unitless length is refused, except where var() may replace it", () => {
	const {element, style} = create();
	element.style.cssText = "margin: 1; --x: 2px";
	expect(style.marginLeft).toBe("0px");
	element.style.cssText = "margin: var(--x) 3px; --x: 2px";
	expect(style.marginLeft).toBe("3px");
	// What the substitution gives is checked as the whole value.
	element.style.cssText = "margin: 1 var(--x); --x: 2px";
	expect(element.style.margin).toBe("1 var(--x)");
	expect(style.marginLeft).toBe("0px");
});

test("a style attribute reads as a style block does", () => {
	const {element, style} = create();
	element.setAttribute("style", "foo: bar; color/**/: red; a{b: c; top: 1px");
	expect(element.style.length).toBe(1);
	expect(element.style.getPropertyValue("foo")).toBe("");
	expect(style.color).toBe("rgb(255, 0, 0)");
	element.setAttribute("style", "left: 1px !important; top: 2px ! IMPORTANT;");
	expect(element.style.getPropertyPriority("left")).toBe("important");
	expect(element.style.getPropertyPriority("top")).toBe("important");
});

test("a media query's numbers can be math", () => {
	const {window} = create();
	const matches = (query: string) => window.matchMedia(query).matches;
	expect(matches("(min-resolution: calc(1dppx / 2))")).toBe(true);
	expect(matches("(min-color: calc(1))")).toBe(true);
	expect(matches("(min-color: calc(1000))")).toBe(false);
	expect(matches("(min-aspect-ratio: calc(1 / 1000))")).toBe(true);
	expect(matches("(grid)")).toBe(true);
	expect(matches("(grid: +1)")).toBe(true);
	expect(matches("(grid: 0)")).toBe(false);
	expect(matches("not (grid: 2)")).toBe(false);
	expect(matches("(min-width: 0)")).toBe(true);
	expect(matches("not (min-width: 5)")).toBe(false);
});

test("a rule's name is the identifier or string it was written as", () => {
	const {sheet, texts} = create(
		"@keyframes \"foo\" {} @keyframes b\\61 r/**/ {}" +
			"@counter-style a\\62 /*x*/ {} @property --a\\;b {}",
	);
	const names = Array.from(sheet.cssRules, (rule) => (rule as any).name);
	expect(names).toEqual(["foo", "bar", "ab", "--a;b"]);
	expect(texts()[0]).toMatch(/^@keyframes foo \{/);
	expect(texts()[3]).toMatch(/^@property --a\\;b \{/);
});

test("appendRule() adds one keyframe to its rule", () => {
	const {sheet} = create("@keyframes k {}");
	const keyframes = sheet.cssRules[0] as CSSKeyframesRule;
	keyframes.appendRule(
		"from { animation-timing-function: linear; animation-name: x; color: red }",
	);
	keyframes.appendRule("from {} to {}");
	expect(keyframes.cssRules.length).toBe(1);
	const frame = keyframes.cssRules[0] as CSSKeyframeRule;
	expect(frame.parentRule).toBe(keyframes);
	expect(frame.style.animationTimingFunction).toBe("linear");
	expect(frame.style.animationName).toBe("");
});

test("@import can follow a @layer statement, and no other rule", () => {
	const {sheet} = create("@layer a;");
	expect(sheet.insertRule("@import url(x.css)", 1)).toBe(1);
	expect(() => sheet.insertRule("@layer b { }", 1)).toThrow();
	sheet.insertRule("p {}", 2);
	expect(() => sheet.insertRule("@import url(y.css)", 3)).toThrow();
});

test("flex keywords are read in any case", () => {
	const {element} = create();
	element.style.flex = "NONE";
	expect(element.style.flexGrow).toBe("0");
	expect(element.style.flexShrink).toBe("0");
});
