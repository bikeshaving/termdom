/**
 * CSSOM: the object model an author reaches, and the cascade reading the same
 * objects.
 *
 * The load-bearing property here is that there is exactly ONE CSSOM. A rule
 * inserted through `styleEl.sheet.insertRule` -- the way emotion and
 * styled-components inject -- reaches the terminal, because the sheet the
 * author mutated IS the sheet the cascade walks.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame, until} from "./test-utils.js";

function makeDOM(html = ""): {terminal: MockProcess; dom: TermDOM} {
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = html;
	return {terminal, dom};
}

test("insertRule on a style element's sheet repaints", async () => {
	const {terminal, dom} = makeDOM("<div class=\"box\">Boxed</div>");
	const style = dom.document.createElement("style");
	dom.document.head.appendChild(style);
	await nextFrame(dom);
	expect(terminal.getScreenContents()).not.toContain("38;2;255;0;0");

	const sheet = style.sheet!;
	expect(sheet.insertRule(".box { color: red; }", 0)).toBe(0);
	expect(sheet.cssRules.length).toBe(1);
	await nextFrame(dom);

	const box = dom.document.querySelector(".box")!;
	expect(dom.window.getComputedStyle(box).getPropertyValue("color")).toBe(
		"rgb(255, 0, 0)",
	);
	expect(terminal.getScreenContents()).toContain("38;2;255;0;0");

	sheet.deleteRule(0);
	await nextFrame(dom);
	expect(sheet.cssRules.length).toBe(0);
	expect(terminal.getScreenContents()).not.toContain("38;2;255;0;0");

	dom.dispose();
});

test("adoptedStyleSheets with replaceSync repaints", async () => {
	const {terminal, dom} = makeDOM("<div class=\"box\">Boxed</div>");
	await nextFrame(dom);

	const sheet = new dom.window.CSSStyleSheet();
	sheet.replaceSync(".box { color: red; }");
	dom.document.adoptedStyleSheets = [sheet];
	await nextFrame(dom);

	const box = dom.document.querySelector(".box")!;
	expect(dom.window.getComputedStyle(box).getPropertyValue("color")).toBe(
		"rgb(255, 0, 0)",
	);
	expect(terminal.getScreenContents()).toContain("38;2;255;0;0");

	// A later replaceSync on the adopted sheet reaches the render too.
	sheet.replaceSync(".box { color: blue; }");
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(box).getPropertyValue("color")).toBe(
		"rgb(0, 0, 255)",
	);

	dom.document.adoptedStyleSheets = [];
	await nextFrame(dom);
	expect(terminal.getScreenContents()).not.toContain("38;2;0;0;255");

	dom.dispose();
});

test("replaceSync repaints every shadow tree that adopts the sheet", async () => {
	const {terminal, dom} = makeDOM("<div></div><div></div>");
	const sheet = new dom.window.CSSStyleSheet();
	sheet.replaceSync("p { color: red }");
	for (const host of dom.document.querySelectorAll("div")) {
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [sheet];
		root.innerHTML = "<p>card</p>";
	}
	await nextFrame(dom);
	expect(terminal.getScreenContents().split("38;2;255;0;0").length).toBe(3);

	sheet.replaceSync("p { color: blue }");
	await nextFrame(dom);
	expect(terminal.getScreenContents()).not.toContain("38;2;255;0;0");
	expect(terminal.getScreenContents().split("38;2;0;0;255").length).toBe(3);

	dom.dispose();
});

test("writing a rule's declaration block repaints", async () => {
	const {dom} = makeDOM("<div class=\"box\">Boxed</div>");
	const style = dom.document.createElement("style");
	style.textContent = ".box { color: red; }";
	dom.document.head.appendChild(style);
	await nextFrame(dom);

	const rule = style.sheet!.cssRules[0] as CSSStyleRule;
	rule.style.setProperty("color", "blue");
	await nextFrame(dom);

	const box = dom.document.querySelector(".box")!;
	expect(dom.window.getComputedStyle(box).getPropertyValue("color")).toBe(
		"rgb(0, 0, 255)",
	);

	rule.selectorText = ".nothing";
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(box).getPropertyValue("color")).not.toBe(
		"rgb(0, 0, 255)",
	);

	dom.dispose();
});

test("text mutation rebuilds the sheet; sheet mutation leaves the text alone", async () => {
	const {dom} = makeDOM();
	const style = dom.document.createElement("style");
	style.textContent = "div { color: red; }";
	dom.document.head.appendChild(style);
	await nextFrame(dom);

	const sheet = style.sheet!;
	expect(sheet.cssRules.length).toBe(1);

	sheet.insertRule("span { color: blue; }", 1);
	expect(sheet.cssRules.length).toBe(2);
	expect(style.textContent).toBe("div { color: red; }");

	style.textContent = "p { color: green; }";
	expect(sheet.cssRules.length).toBe(1);
	expect((sheet.cssRules[0] as CSSStyleRule).selectorText).toBe("p");

	dom.dispose();
});

test("the whole CSSOM an author can reach is this engine's", async () => {
	const {dom} = makeDOM("<div id=\"box\" style=\"color: red\">Boxed</div>");
	const {window, document} = dom;
	const style = document.createElement("style");
	style.textContent = "@media (min-width: 1px) { #box { color: red } } div { margin: 1px }";
	document.head.appendChild(style);
	const adopted = new window.CSSStyleSheet();
	adopted.replaceSync("#box { padding: 1px }");
	document.adoptedStyleSheets = [adopted];
	await nextFrame(dom);

	const box = document.getElementById("box")!;
	const isOurs = (value: unknown, name: string): boolean =>
		value instanceof (window as any)[name];

	// Every door from a document, a window or an element to a sheet, a rule
	// or a declaration block opens on this engine's objects.
	expect(isOurs(style.sheet, "CSSStyleSheet")).toBe(true);
	expect(isOurs(document.styleSheets, "StyleSheetList")).toBe(true);
	expect(isOurs(document.styleSheets[0], "CSSStyleSheet")).toBe(true);
	expect(document.styleSheets[0]).toBe(style.sheet);
	expect(isOurs(document.adoptedStyleSheets[0], "CSSStyleSheet")).toBe(true);
	expect(isOurs(box.style, "CSSStyleDeclaration")).toBe(true);
	expect(isOurs(window.getComputedStyle(box), "CSSStyleDeclaration")).toBe(
		true,
	);

	const sheet = style.sheet!;
	expect(isOurs(sheet.cssRules, "CSSRuleList")).toBe(true);
	const mediaRule = sheet.cssRules[0] as CSSMediaRule;
	expect(isOurs(mediaRule, "CSSMediaRule")).toBe(true);
	expect(isOurs(mediaRule, "CSSConditionRule")).toBe(true);
	expect(isOurs(mediaRule, "CSSGroupingRule")).toBe(true);
	expect(isOurs(mediaRule, "CSSRule")).toBe(true);
	expect(isOurs(mediaRule.media, "MediaList")).toBe(true);
	const styleRule = mediaRule.cssRules[0] as CSSStyleRule;
	expect(isOurs(styleRule, "CSSStyleRule")).toBe(true);
	expect(isOurs(styleRule.style, "CSSStyleDeclaration")).toBe(true);
	expect(styleRule.style.parentRule).toBe(styleRule);
	expect(styleRule.parentRule).toBe(mediaRule);
	expect(styleRule.parentStyleSheet).toBe(sheet);
	expect(sheet.ownerNode).toBe(style);
	expect(sheet.ownerRule).toBeNull();

	// A <link> resolves to no sheet -- there is no network behind a terminal
	// document -- so it is not a second CSSOM either.
	const link = document.createElement("link");
	link.setAttribute("rel", "stylesheet");
	document.head.appendChild(link);
	expect(link.sheet).toBeNull();

	// Walk every sheet, every rule and every block a document can reach: not
	// one of them may be an object the cascade does not read.
	const foreign: string[] = [];
	const walkRules = (rules: CSSRuleList, where: string): void => {
		for (const rule of Array.from(rules)) {
			if (!isOurs(rule, "CSSRule")) {
				foreign.push(`${where} rule`);
			}
			const block = (rule as CSSStyleRule).style;
			if (block && !isOurs(block, "CSSStyleDeclaration")) {
				foreign.push(`${where} rule.style`);
			}
			if (
				rule.parentStyleSheet && !isOurs(rule.parentStyleSheet, "CSSStyleSheet")
			) {
				foreign.push(`${where} rule.parentStyleSheet`);
			}
			const nested = (rule as CSSMediaRule).cssRules;
			if (nested) {
				walkRules(nested, `${where} >`);
			}
		}
	};
	for (const [where, sheets] of [
		["styleSheets", Array.from(document.styleSheets)],
		["adoptedStyleSheets", document.adoptedStyleSheets],
	] as const) {
		for (const sheet of sheets) {
			if (!isOurs(sheet, "CSSStyleSheet")) {
				foreign.push(where);
			}
			walkRules(sheet.cssRules, where);
		}
	}
	for (const element of document.querySelectorAll("*")) {
		if (!isOurs((element as HTMLElement).style, "CSSStyleDeclaration")) {
			foreign.push(`${element.tagName}.style`);
		}
		if (!isOurs(window.getComputedStyle(element), "CSSStyleDeclaration")) {
			foreign.push(`getComputedStyle(${element.tagName})`);
		}
	}
	expect(foreign).toEqual([]);

	dom.dispose();
});

test("getComputedStyle is read-only and enumerates the property index", async () => {
	const {dom} = makeDOM("<div id=\"box\" style=\"margin: 1px\">Boxed</div>");
	await nextFrame(dom);
	const style = dom.window.getComputedStyle(
		dom.document.getElementById("box")!,
	);

	expect(style.length).toBeGreaterThan(400);
	// Lexicographic, with the vendor-prefixed properties after the rest.
	expect(style.item(0)).toBe("accent-color");
	expect([...style].length).toBe(style.length);
	expect(style.getPropertyPriority("margin-top")).toBe("");
	expect(style.parentRule).toBeNull();

	// A computed style is read-only: writing one throws rather than lying.
	expect(() => style.setProperty("color", "red")).toThrow();
	expect(() => style.removeProperty("margin-top")).toThrow();
	expect(() => {
		style.cssText = "color: red";
	}).toThrow();

	dom.dispose();
});

test("a declaration block stores longhands and serializes shorthands", () => {
	const {dom} = makeDOM("<div id=\"box\"></div>");
	const style = dom.document.getElementById("box")!.style;

	style.margin = "1px";
	expect(style.marginTop).toBe("1px");
	expect(style.length).toBe(4);
	expect(style.item(0)).toBe("margin-top");
	expect(style.cssText).toBe("margin: 1px;");

	style.marginLeft = "2px";
	expect(style.margin).toBe("1px 1px 1px 2px");
	expect(style.cssText).toBe("margin: 1px 1px 1px 2px;");

	style.setProperty("margin-right", "3px", "important");
	// One longhand of four carrying !important makes the shorthand
	// unserializable, so the block falls back to the longhands.
	expect(style.margin).toBe("");
	expect(style.cssText).toContain("margin-right: 3px !important;");

	style.cssText = "border-top: 1px solid; color: RED";
	expect(style.borderTopWidth).toBe("1px");
	expect(style.borderTopColor).toBe("currentcolor");
	expect(style.borderTop).toBe("1px solid");
	expect(style.getPropertyValue("color")).toBe("red");

	// A property outside the CSS property index is not stored at all.
	style.setProperty("not-a-property", "1px");
	expect(style.getPropertyValue("not-a-property")).toBe("");
	// A custom property is, and keeps its case.
	style.setProperty("--Accent", "red");
	expect(style.getPropertyValue("--Accent")).toBe("red");

	dom.dispose();
});

test("border-radius stores its corners and serializes both axes", () => {
	const {dom} = makeDOM("<div id=\"box\"></div>");
	const style = dom.document.getElementById("box")!.style;

	style.borderRadius = "1px";
	expect(style.length).toBe(4);
	expect(style.item(0)).toBe("border-top-left-radius");
	expect(style.borderTopLeftRadius).toBe("1px");
	expect(style.cssText).toBe("border-radius: 1px;");

	// Four corners, running top-left, top-right, bottom-right, bottom-left.
	style.borderRadius = "1px 2px 3px 4px";
	expect(style.borderTopRightRadius).toBe("2px");
	expect(style.borderBottomRightRadius).toBe("3px");
	expect(style.borderBottomLeftRadius).toBe("4px");

	// Two corners named, the other two filled by the CSS 1-4 rule.
	style.borderRadius = "1px 2px";
	expect(style.borderBottomRightRadius).toBe("1px");
	expect(style.borderBottomLeftRadius).toBe("2px");
	expect(style.cssText).toBe("border-radius: 1px 2px;");

	// The slash separates the horizontal radii from the vertical ones, and a
	// corner holds the pair its two lists give it.
	style.borderRadius = "1px 2px / 3px";
	expect(style.borderTopLeftRadius).toBe("1px 3px");
	expect(style.borderTopRightRadius).toBe("2px 3px");
	expect(style.borderRadius).toBe("1px 2px / 3px");
	expect(style.cssText).toBe("border-radius: 1px 2px / 3px;");

	// A corner whose two radii agree writes one of them, and a box whose two
	// axes agree writes no slash.
	style.borderRadius = "2px / 2px";
	expect(style.borderTopLeftRadius).toBe("2px");
	expect(style.borderRadius).toBe("2px");

	// Percentages are radii like any other length.
	style.borderRadius = "50% 25%";
	expect(style.borderTopLeftRadius).toBe("50%");
	expect(style.borderRadius).toBe("50% 25%");

	// A longhand overriding one corner reconstructs the shorthand around it.
	style.borderRadius = "1px";
	style.borderBottomLeftRadius = "5px";
	expect(style.borderRadius).toBe("1px 1px 1px 5px");

	// `border-radius: 0` resets every corner it had set.
	style.borderRadius = "0";
	expect(style.borderBottomLeftRadius).toBe("0");
	expect(style.cssText).toBe("border-radius: 0;");

	// One corner alone cannot serialize as the shorthand.
	style.removeProperty("border-radius");
	style.borderTopLeftRadius = "1px";
	expect(style.borderRadius).toBe("");
	expect(style.cssText).toBe("border-top-left-radius: 1px;");

	dom.dispose();
});

test("the accessor surface follows the CSSOM attribute-mapping rules", () => {
	const {dom} = makeDOM("<div id=\"box\"></div>");
	const style = dom.document.getElementById("box")!.style;

	style.cssFloat = "left";
	expect(style.getPropertyValue("float")).toBe("left");
	expect(style.float).toBe("left");

	// A -webkit- property carries all three spellings.
	(style as any).WebkitTextFillColor = "red";
	expect(style.webkitTextFillColor).toBe("red");
	expect(style.getPropertyValue("-webkit-text-fill-color")).toBe("red");
	expect((style as any)["-webkit-text-fill-color"]).toBe("red");

	// Properties this engine does not lay out still store and round-trip.
	style.setProperty("grid-auto-flow", "column dense");
	expect(style.gridAutoFlow).toBe("column dense");
	style.transitionDuration = "2s";
	expect(style.getPropertyValue("transition-duration")).toBe("2s");

	dom.dispose();
});

test("rules serialize as CSSOM says, and @import parses inert", async () => {
	const {dom} = makeDOM();
	const style = dom.document.createElement("style");
	style.textContent = `
		@import url("other.css") screen;
		#box, .row > span { color: red !important; margin: 1px 2px }
		@media screen and (min-width: 1px) { p { color: blue } }
	`;
	dom.document.head.appendChild(style);
	await nextFrame(dom);
	const rules = style.sheet!.cssRules;

	const importRule = rules[0] as CSSImportRule;
	expect(importRule.type).toBe(3);
	expect(importRule.href).toBe("other.css");
	expect(importRule.media.mediaText).toBe("screen");
	expect(importRule.styleSheet).toBeNull();
	expect(importRule.cssText).toBe('@import url("other.css") screen;');

	const styleRule = rules[1] as CSSStyleRule;
	expect(styleRule.type).toBe(1);
	expect(styleRule.cssText).toBe(
		"#box, .row > span { color: red !important; margin: 1px 2px; }",
	);

	const mediaRule = rules[2] as CSSMediaRule;
	expect(mediaRule.type).toBe(4);
	expect(mediaRule.conditionText).toBe("screen and (min-width: 1px)");
	expect(mediaRule.cssText).toBe(
		"@media screen and (min-width: 1px) {\n  p { color: blue; }\n}",
	);

	// Assigning a rule's text does nothing, as in every engine.
	styleRule.cssText = "ignored";
	expect(styleRule.selectorText).toBe("#box, .row > span");

	dom.dispose();
});

test("stylesheet mutation errors follow the spec", async () => {
	const {dom} = makeDOM();
	const style = dom.document.createElement("style");
	style.textContent = "div { color: red }";
	dom.document.head.appendChild(style);
	await nextFrame(dom);
	const sheet = style.sheet!;

	expect(() => sheet.insertRule("div { color: red }", 5)).toThrow();
	expect(() => sheet.deleteRule(5)).toThrow();
	expect(() => sheet.insertRule("not a rule")).toThrow();
	// A parsed sheet is not constructed, so it cannot be replaced wholesale.
	expect(() => sheet.replaceSync("p { color: red }")).toThrow();

	const constructed = new dom.window.CSSStyleSheet({media: "screen"});
	expect(constructed.media.mediaText).toBe("screen");
	expect(constructed.ownerNode).toBeNull();
	await constructed.replace("p { color: red } @import url(x.css);");
	// A constructed sheet drops @import rather than fetching it.
	expect(constructed.cssRules.length).toBe(1);
	// Only a constructed sheet can be adopted.
	expect(() => {
		dom.document.adoptedStyleSheets = [sheet];
	}).toThrow();

	dom.dispose();
});

test("a disabled sheet contributes nothing to the cascade", async () => {
	const {dom} = makeDOM("<div class=\"box\">Boxed</div>");
	const style = dom.document.createElement("style");
	style.textContent = ".box { color: red }";
	dom.document.head.appendChild(style);
	await nextFrame(dom);
	const box = dom.document.querySelector(".box")!;
	expect(dom.window.getComputedStyle(box).getPropertyValue("color")).toBe(
		"rgb(255, 0, 0)",
	);

	style.sheet!.disabled = true;
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(box).getPropertyValue("color")).not.toBe(
		"rgb(255, 0, 0)",
	);

	dom.dispose();
});

test("a shadow root's stylesheets and adopted sheets are the same CSSOM", async () => {
	const {dom} = makeDOM("<div id=\"host\"></div>");
	const host = dom.document.getElementById("host")!;
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = "<style>span { color: red }</style><span>Shadowed</span>";
	await nextFrame(dom);

	expect(root.styleSheets.length).toBe(1);
	expect(root.styleSheets[0]).toBe(root.querySelector("style")!.sheet);
	const span = root.querySelector("span")!;
	expect(dom.window.getComputedStyle(span).getPropertyValue("color")).toBe(
		"rgb(255, 0, 0)",
	);

	const sheet = new dom.window.CSSStyleSheet();
	sheet.replaceSync("span { color: blue }");
	root.adoptedStyleSheets = [sheet];
	await nextFrame(dom);
	expect(root.adoptedStyleSheets[0]).toBe(sheet);
	expect(dom.window.getComputedStyle(span).getPropertyValue("color")).toBe(
		"rgb(0, 0, 255)",
	);

	dom.dispose();
});

test("text the CSS parsers cannot judge passes through as authored", () => {
	const {dom} = makeDOM();
	const sheet = new dom.window.CSSStyleSheet();

	// A query that is not one becomes `not all`. A media list keeps the
	// rest, case-folded, including the ones this engine cannot judge.
	const mediaText = (query: string): string => {
		sheet.replaceSync(`@media ${query} { a { color: red } }`);
		return (sheet.cssRules[0] as CSSMediaRule).media.mediaText;
	};
	expect(mediaText("GARBAGE!!")).toBe("not all");
	expect(mediaText("screen and foo")).toBe("not all");
	expect(mediaText("screen, bad$")).toBe("screen, not all");
	expect(mediaText("not and")).toBe("not all");
	expect(mediaText("not(color)")).toBe("not(color)");
	expect(mediaText("not (a) and (b)")).toBe("not (a) and (b)");
	expect(mediaText("SCREEN and (Min-Width: 5PX)")).toBe(
		"screen and (min-width: 5px)",
	);
	// An or-group serializes as one condition, its first value canonicalized.
	expect(mediaText("((min-width: 05px) or (color))")).toBe(
		"((min-width: 5px) or (color))",
	);
	// Features that stand apart without `and` are not a query.
	expect(mediaText("(min-width: 05px) (color)")).toBe("not all");

	// A value whose parentheses never close swallows the rest of the block.
	sheet.replaceSync("a { color: red(; width: 10px }");
	const styleRule = sheet.cssRules[0] as CSSStyleRule;
	expect(styleRule.style.length).toBe(0);
	expect(styleRule.cssText).toBe("a { }");

	// A keyframe selector is `from`, `to` or a percentage from 0% to 100%,
	// and a percentage is a number token: an exponent spells one as anywhere
	// else in CSS. A keyframe with any other selector is dropped.
	sheet.replaceSync(
		"@keyframes k { from {} 50.0% {} 1e2% {} halfway {} 150% {} -5% {} }",
	);
	const keyframes = sheet.cssRules[0] as CSSKeyframesRule;
	expect(
		Array.from(keyframes.cssRules, (rule) =>
			(rule as CSSKeyframeRule).keyText,
		),
	).toEqual(["0%", "50%", "100%"]);
	keyframes.appendRule("to {} @media screen {}");
	keyframes.appendRule("from {} to {}");
	keyframes.appendRule("from {} junk");
	expect(keyframes.cssRules.length).toBe(3);
	keyframes.appendRule("25% { opacity: 0 }");
	expect(keyframes.cssRules[3].cssText).toBe("25% { opacity: 0; }");
	expect(() => {
		(keyframes.cssRules[0] as CSSKeyframeRule).keyText = "150%";
	}).toThrow();

	// `layer` names a layer only as a word of its own: `layered-thing` is a
	// media query, and a media type this engine cannot judge is kept as
	// authored. A constructed sheet drops @import, so these parse through a
	// style element's sheet.
	const style = dom.document.createElement("style");
	dom.document.head.appendChild(style);
	const parsedSheet = style.sheet!;
	parsedSheet.insertRule("@import url(a.css) layered-thing;", 0);
	const imported = parsedSheet.cssRules[0] as CSSImportRule;
	expect(imported.layerName).toBe(null);
	expect(imported.media.mediaText).toBe("layered-thing");
	// An @import prelude off the grammar is a rule nothing can hold.
	expect(() => parsedSheet.insertRule("@import url(a.css) garbage!!;", 0))
		.toThrow();

	// `layer()` takes a layer name: one off the grammar drops the rule,
	// while the bare word asks for the anonymous layer.
	expect(() => parsedSheet.insertRule("@import url(a.css) layer(1a);", 0))
		.toThrow();
	parsedSheet.insertRule("@import url(a.css) layer;", 0);
	expect((parsedSheet.cssRules[0] as CSSImportRule).layerName).toBe("");

	// A supports() whose parenthesis never closes is recovered ending at the
	// text: the condition reaches its last character.
	parsedSheet.insertRule("@import url(a.css) supports(display:flex", 0);
	expect((parsedSheet.cssRules[0] as CSSImportRule).supportsText)
		.toBe("display:flex");

	dom.dispose();
});

test("an @import or @namespace out of its place at the top of a sheet is dropped", () => {
	const {dom} = makeDOM();
	const names = (text: string): string[] => {
		const style = dom.document.createElement("style");
		style.textContent = text;
		dom.document.head.append(style);
		const rules = [...style.sheet!.cssRules].map((rule) =>
			rule.constructor.name);
		style.remove();
		return rules;
	};
	expect(names("a {} @import url(x.css); @namespace url(y); b {}"))
		.toEqual(["CSSStyleRule", "CSSStyleRule"]);
	expect(names("@namespace url(y); @import url(x.css);"))
		.toEqual(["CSSNamespaceRule"]);
	expect(names("@layer a; @import url(x.css); @namespace url(y);"))
		.toEqual(["CSSLayerStatementRule", "CSSImportRule", "CSSNamespaceRule"]);
	expect(names("@import url(x.css); @layer a; @namespace url(y);"))
		.toEqual(["CSSImportRule", "CSSLayerStatementRule"]);
	expect(names("@media all { @import url(x.css); @namespace url(y); }"))
		.toEqual(["CSSMediaRule"]);
	dom.dispose();
});

test("a namespace prefix declared after a style rule does not apply", async () => {
	const {dom} = makeDOM("<p>text</p>");
	const style = dom.document.createElement("style");
	style.textContent =
		"@namespace h url(http://www.w3.org/1999/xhtml); h|p { color: red } " +
		"b {} @namespace q url(http://www.w3.org/1999/xhtml); q|p { color: blue }";
	dom.document.head.append(style);
	await nextFrame(dom);
	expect(
		dom.document.defaultView!.getComputedStyle(
			dom.document.querySelector("p")!,
		).color,
	).toBe("rgb(255, 0, 0)");
	expect(style.sheet!.cssRules.length).toBe(3);
	dom.dispose();
});

test("a type selector matches its element through the rules filed by name", () => {
	const {dom} = makeDOM(
		"<style>p { color: red } foreignObject { color: blue }</style>" +
			"<p class=x>text</p><svg><foreignObject id=f></foreignObject></svg>",
	);
	const view = dom.document.defaultView!;
	const color = (selector: string): string =>
		view.getComputedStyle(dom.document.querySelector(selector)!).color;
	expect(color("p")).toBe("rgb(255, 0, 0)");
	expect(color("#f")).toBe("rgb(0, 0, 255)");
	dom.dispose();
});

test("elements with the same style text keep their declarations apart", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<p id=a style=\"color: red; margin: 1px\">a</p>" +
		"<p id=b style=\"color: red; margin: 1px\">b</p>";
	const a = document.getElementById("a")!;
	const b = document.getElementById("b")!;
	a.style.setProperty("color", "blue");
	a.style.removeProperty("margin-top");
	expect(a.style.color).toBe("blue");
	expect(b.style.color).toBe("red");
	expect(b.style.marginTop).toBe("1px");
	expect(window.getComputedStyle(b).color).toBe("rgb(255, 0, 0)");
	b.setAttribute("style", "color: red; margin: 1px");
	expect(b.style.cssText).toBe("color: red; margin: 1px;");
	dom.dispose();
});

test("setting properties one by one writes the style attribute as cssText does", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document} = dom;
	document.body.innerHTML = "<p style=\"color:red;margin:1px\">a</p>";
	const p = document.querySelector("p")!;
	const writes: string[] = [];
	const write = (name: string, value: string, priority = "") => {
		p.style.setProperty(name, value, priority);
		writes.push(p.getAttribute("style")!);
		expect(p.getAttribute("style")).toBe(p.style.cssText);
	};
	write("--a", "1");
	write("--1st", "x", "important");
	write("margin-top", "2px");
	write("--a", "2");
	write("--b", "var(--a)");
	p.style.removeProperty("--1st");
	write("margin-top", "1px");
	write("--c", "3");
	expect(writes.at(-1)).toBe(
		"color: red; margin: 1px; --a: 2; --b: var(--a); --c: 3;",
	);
	expect([...Array(p.style.length).keys()].map((i) => p.style[i])).toEqual([
		"color",
		"margin-right",
		"margin-bottom",
		"margin-left",
		"--a",
		"--b",
		"margin-top",
		"--c",
	]);
	expect(p.style[p.style.length]).toBeUndefined();
	dom.dispose();
});

test("elements sharing style text keep their own styles once one changes", async () => {
	const terminal = new MockProcess();
	const dom = new TermDOM({
		transport: terminal.transport,
		html:
			"<p id='a' style='color: red; width: 4ch'>a</p>" +
			"<p id='b' style='color: red; width: 4ch'>b</p>",
	});
	const {document, window} = dom;
	await nextFrame(dom);
	const a = document.getElementById("a")!;
	const b = document.getElementById("b")!;
	expect(window.getComputedStyle(b).color).toBe("rgb(255, 0, 0)");
	a.style.color = "blue";
	await nextFrame(dom);
	expect(window.getComputedStyle(a).color).toBe("rgb(0, 0, 255)");
	expect(window.getComputedStyle(b).color).toBe("rgb(255, 0, 0)");
	expect(b.style.cssText).toBe("color: red; width: 4ch;");
	b.setAttribute("style", "color: green");
	await nextFrame(dom);
	expect(window.getComputedStyle(b).color).toBe("rgb(0, 128, 0)");
	expect(window.getComputedStyle(a).color).toBe("rgb(0, 0, 255)");
	await dom.dispose();
});

test("background-position states each layer's horizontal part, then its vertical one", () => {
	const {dom} = makeDOM();
	const div = dom.document.createElement("div");
	dom.document.body.append(div);
	const style = div.style as CSSStyleDeclaration & Record<string, string>;
	style.backgroundPosition = "top 10px left";
	expect(style.backgroundPosition).toBe("left top 10px");
	expect(style.backgroundPositionX).toBe("left");
	expect(style.backgroundPositionY).toBe("top 10px");
	style.backgroundPosition = "left, top, 10px";
	expect(style.backgroundPosition).toBe("left center, center top, 10px center");
	style.backgroundPosition = "right 10px bottom 20%";
	expect(dom.window.getComputedStyle(div).backgroundPosition)
		.toBe("calc(100% - 10px) 80%");
	style.background = "url(a.png) 10px 20px / 30px 40px no-repeat";
	expect(style.backgroundPosition).toBe("10px 20px");
	style.backgroundRepeat = "repeat no-repeat, round round";
	expect(style.backgroundRepeat).toBe("repeat-x, round");
});

test("a declared color reads back in the spelling CSS Color 4 gives it", () => {
	const {dom} = makeDOM();
	const style = dom.document.createElement("div").style;
	const read = (color: string): string => {
		style.color = "";
		style.color = color;
		return style.color;
	};
	expect(read("#008000")).toBe("rgb(0, 128, 0)");
	expect(read("hsl(0, 100%, 50%)")).toBe("rgb(255, 0, 0)");
	expect(read("rgb(0 128 0 / 0.5)")).toBe("rgba(0, 128, 0, 0.5)");
	expect(read("RED")).toBe("red");
	expect(read("CanvasText")).toBe("canvastext");
	expect(read("oklch(76% 0.23 150)")).toBe("oklch(0.76 0.23 150)");
	expect(read("rgb(0, 100%, 100%)")).toBe("");
});

test("a style property's setter converts its value as WebIDL does, and CSS.supports() matches a name as given", () => {
	const {dom} = makeDOM();
	const style = dom.document.createElement("div").style;
	const set = style as unknown as Record<string, unknown>;
	style.backgroundColor = "green";
	set.backgroundColor = undefined;
	expect(style.backgroundColor).toBe("green");
	set.backgroundColor = null;
	expect(style.backgroundColor).toBe("");
	expect(() => {
		set.opacity = Symbol("1");
	}).toThrow(TypeError);
	set.opacity = BigInt(1);
	expect(style.opacity).toBe("1");
	const css = (dom.window as unknown as {CSS: typeof CSS}).CSS;
	expect(css.supports("  color  ", "red")).toBe(false);
	expect(css.supports("color", "  red  ")).toBe(true);
	expect(css.supports("-webkit-line-clamp", "2")).toBe(true);
	expect(() => (css.supports as () => boolean)()).toThrow(TypeError);
});

test("cssText resumes after an at-rule's block, and drops what a nested rule runs into", () => {
	const {dom} = makeDOM();
	const style = dom.document.createElement("div").style;
	style.cssText = "color: blue; @media screen { color: red; } color: orange;";
	expect(style.cssText).toBe("color: orange;");
	style.cssText = "color: olivedrab; &.d { color: peru; } color: green; background: red;";
	expect(style.cssText).toBe("color: olivedrab; background: red;");
});

test("a media feature keeps a custom name's case, spaces a ratio, and sums a resolution", () => {
	const {dom} = makeDOM();
	const media = (query: string): string => dom.window.matchMedia(query).media;
	expect(media("(--FOO: bar)")).toBe("(--FOO: bar)");
	expect(media("(aspect-ratio: 1/3)")).toBe("(aspect-ratio: 1 / 3)");
	expect(media("(resolution: calc(1x + 2x))")).toBe(
		"(resolution: calc(3dppx))",
	);
	expect(media("(resolution: calc(6x / 2))")).toBe("(resolution: calc(3dppx))");
	expect(media("(resolution: calc(1x + 1dpi))"))
		.toBe("(resolution: calc(1.010417dppx))");
	expect(media("\\{screen and (--\\(FOO: bar)"))
		.toBe("\\{screen and (--\\(FOO: bar)");
});

test("a rule changed through the CSSOM alone is painted, in a document's sheet and a shadow tree's", async () => {
	for (const shadow of [false, true]) {
		const terminal = new MockProcess({cols: 20, rows: 3});
		const dom = new TermDOM({transport: terminal.transport});
		const {document} = dom;
		document.body.innerHTML = "<div id=host></div>";
		const host = document.getElementById("host")!;
		const tree = shadow ? host.attachShadow({mode: "open"}) : host;
		tree.innerHTML =
			"<style>.up { text-transform: uppercase } .gone { display: none }" +
			"</style><span class=up>one</span><span class=gone>two</span>";
		await nextFrame(dom);
		expect(terminal.getPlainText()).toContain("ONE");
		const sheet = tree.querySelector("style")!.sheet!;
		sheet.deleteRule(1);
		// No frame is asked for here: the change has to ask for its own.
		await until(() => terminal.getPlainText().includes("ONEtwo"));
		expect(terminal.getPlainText()).toContain("ONEtwo");
		sheet.disabled = true;
		await until(() => terminal.getPlainText().includes("onetwo"));
		expect(terminal.getPlainText()).toContain("onetwo");
		dom.dispose();
	}
});

test("a rule inserted after a style's text is set outlives the record of the text", async () => {
	const terminal = new MockProcess({cols: 20, rows: 3});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML = "<p class=d>x</p>";
	await nextFrame(dom);
	const style = document.createElement("style");
	document.head.append(style);
	style.textContent = ".other {}";
	style.sheet!.insertRule(".d { color: rgb(255, 0, 0) }", 0);
	const p = document.querySelector("p")!;
	expect(window.getComputedStyle(p).color).toBe("rgb(255, 0, 0)");
	await nextFrame(dom);
	expect(style.sheet!.cssRules.length).toBe(2);
	expect(window.getComputedStyle(p).color).toBe("rgb(255, 0, 0)");
	// The same text set again is a new sheet, without the inserted rule.
	style.textContent = ".other {}";
	await nextFrame(dom);
	expect(style.sheet!.cssRules.length).toBe(1);
	expect(window.getComputedStyle(p).color).toBe("rgb(255, 255, 255)");
	dom.dispose();
});

test("a parenthesis or comma in a quoted url() does not split a background", () => {
	const {dom} = makeDOM();
	const {style} = dom.document.createElement("div");
	style.background = 'url("a(b,c.png") red';
	expect(style.backgroundImage).toBe('url("a(b,c.png")');
	expect(style.backgroundColor).toBe("red");
	dom.dispose();
});

test("a rule reads the same before and after an element matches it", () => {
	const css = `.a {
		font: menu; margin: 1px 2px; margin-top: 3px !important;
		margin: 4px; color: notacolor; width: 5; --x: a  b; --y: ; colour: red;
		border: 1px solid red; display: list-item
	}`;
	const read = (rule: CSSStyleRule): string[] => [
		rule.cssText,
		...rule.style,
		rule.style.marginTop,
		rule.style.getPropertyPriority("margin-top"),
	];
	const {dom} = makeDOM(`<style>${css}</style><p class="a">text</p>`);
	const {document, window} = dom;
	const unmatched = document.createElement("style");
	unmatched.textContent = css.replace(".a", ".b");
	document.head.append(unmatched);
	const [before, matched] = [...document.querySelectorAll("style")]
		.map((style) => style.sheet!.cssRules[0] as CSSStyleRule);
	const p = document.querySelector("p")!;
	expect(window.getComputedStyle(p).marginTop).toBe("3px");
	const after = read(matched);
	expect(read(before).map((text) => text.replace(".b", ".a"))).toEqual(after);
	expect(after[0]).toContain("font: menu");
	expect(after[0]).not.toContain("notacolor");
	expect(after).not.toContain("width");

	// A rule changed by the page before it ever matched.
	before.style.color = "rgb(255, 0, 0)";
	before.style.removeProperty("margin-top");
	p.className = "b";
	expect(window.getComputedStyle(p).color).toBe("rgb(255, 0, 0)");
	expect(window.getComputedStyle(p).marginTop).toBe("0px");
	expect(window.getComputedStyle(p).marginLeft).toBe("4px");
	dom.dispose();
});

test("env() takes the safe area's zero, and a fallback for other names", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document, window} = dom;
	document.body.innerHTML = "<div>x</div>";
	const div = document.querySelector("div")!;
	for (const [value, computed] of [
		["max(15px, calc(15px + env(safe-area-inset-left)))", "15px"],
		["env(safe-area-inset-left, 7px)", "0px"],
		["env(unknown, 9px)", "9px"],
		["env(unknown)", "0px"],
		["calc(var(--inset) + 4px)", "4px"],
	]) {
		div.style.cssText = `--inset: env(safe-area-inset-top); margin-left: ${value}`;
		expect(window.getComputedStyle(div).marginLeft).toBe(computed);
	}
	div.style.cssText = "padding: env(safe-area-inset-top) 8px";
	expect(div.style.padding).toBe("env(safe-area-inset-top) 8px");
	expect(window.getComputedStyle(div).padding).toBe("0px 8px");
	dom.dispose();
});

test("flex reads back all three of its values", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document, window} = dom;
	document.body.innerHTML = "<div>x</div>";
	const div = document.querySelector("div")!;
	expect(window.getComputedStyle(div).flex).toBe("0 1 auto");
	div.style.flex = "auto";
	expect(div.style.flex).toBe("1 1 auto");
	expect(div.style.cssText).toBe("flex: 1 1 auto;");
	dom.dispose();
});

test("values read escapes, comments and strings as CSS does", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document, window} = dom;
	document.head.innerHTML = `<style>
		.nested { content: "{"; .in { color: red } }
	</style>`;
	document.body.innerHTML = "<div>x</div>";
	const div = document.querySelector("div")!;
	for (const [value, computed] of [
		["v\\61r(--x)", "7px"],
		["var( --x /* , 9px */ )", "7px"],
		["var(--a\\;b)", "3px"],
		["var(--unset, 5px)", "5px"],
	]) {
		div.style.cssText = `--x: 7px; --a\\;b: 3px; margin-left: ${value}`;
		expect(window.getComputedStyle(div).marginLeft).toBe(computed);
	}
	const rule = document.styleSheets[0].cssRules[0] as CSSStyleRule;
	expect(rule.style.content).toBe('"{"');
	dom.dispose();
});
