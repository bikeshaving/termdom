/**
 * The selector matcher on its own: a tree with no engine over it, and one
 * selector at a time.
 *
 * Everything here is asked of the matcher's own entry points rather than
 * through `querySelectorAll`, so a failure names the matcher and not the DOM
 * around it.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {parseSelectorList} from "../src/internal/cssselectors.ts";
import {splitCommaList} from "../src/internal/cssvalues.ts";
import {
	type Document,
	type Element,
	getFocusHolder,
	type Node,
	setDocumentFocusVisible,
	setHoveredElement,
} from "../src/internal/dom.ts";
import {DOMException} from "../src/internal/dom/errors.ts";
import {_} from "../src/internal/slots.ts";
import {createWindow} from "../src/internal/window.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

function tree(html: string, url = "about:blank"): Document {
	return createWindow(html, url).document as unknown as Document;
}

function ids(html: string, selector: string): string[] {
	const document = tree(html);
	return Array.from(document.querySelectorAll(selector))
		.map((element) => element.getAttribute("id") ?? "");
}

/** The ids a selector finds under a root, in tree order. */
function found(root: Node, selector: string): string[] {
	return Array.from((root as unknown as ParentNode).querySelectorAll(selector))
		.map((element) => element.getAttribute("id") ?? "");
}

function find(root: Node, id: string): Element {
	const found = (root as unknown as ParentNode).querySelector(`#${id}`);
	if (found === null) {
		throw new Error(`no #${id} in the fixture`);
	}
	return found as unknown as Element;
}

/* ------------------------------------------------------------------ grammar */

test("a selector this engine cannot read is a SyntaxError, not a miss", () => {
	const document = tree("<p></p>");
	for (const selector of [
		"",
		"[",
		"#",
		"div,",
		".5cm",
		"..test",
		"div ++ p",
		"[*=test]",
		"[class= space unquoted ]",
		"div:example",
		"::example",
		":: before",
		"ns|div",
		":not(ns|div)",
		"^|div",
		">*",
	]) {
		expect(() => document.querySelectorAll(selector)).toThrow(DOMException);
	}
});

test("CSS closes what an author left open at the end of the input", () => {
	expect(ids('<p id=a title="x">', '[title="x"')).toEqual(["a"]);
	expect(ids("<p id=a>", "::slotted(foo")).toEqual([]);
	// An escape with nothing left to escape spells U+FFFD, so the selector
	// is a selector and selects the id nothing here carries.
	expect(ids('<p id="eof\\">', "#eof\\")).toEqual([]);
	expect(ids('<p id="eof\uFFFD">', "#eof\\")).toEqual(["eof\uFFFD"]);
});

test("a null and a lone surrogate both stand for U+FFFD", () => {
	expect(ids('<p id="a\uFFFDb">', "#a\u0000b")).toEqual(["a\uFFFDb"]);
	expect(ids('<p id="\uFFFD">', "#\uD800")).toEqual(["\uFFFD"]);
});

test("an escaped class or id names the character it spells", () => {
	// The census's first reproduced defect: a Tailwind-shaped class name.
	expect(ids('<p id=a class="b:hover">', ".b\\:hover")).toEqual(["a"]);
	expect(ids('<p id="a:b">', "#a\\:b")).toEqual(["a:b"]);
	expect(ids('<p id=a class="台北Táiběi">', ".台北Táiběi")).toEqual(["a"]);
});

test("an id selector is a hash spelled as an identifier", () => {
	expect(() => ids('<p id="000">', "#000")).toThrow();
	expect(() => ids('<p id="1x">', "#1x")).toThrow();
	expect(() => ids('<p id="-1">', "#-1")).toThrow();
	expect(ids('<p id="000">', "#\\30 00")).toEqual(["000"]);
	expect(ids('<p id="-a">', "#-a")).toEqual(["-a"]);
	expect(ids('<p id="--x">', "#--x")).toEqual(["--x"]);
});

test("a pseudo-class spelled inside an attribute value is a value", () => {
	// The second reproduced defect: the string is data, not a selector.
	expect(ids('<p id=a data-k=":hover">', '[data-k=":hover"]')).toEqual(["a"]);
});

test(":is drops the branches it cannot read and keeps the rest", () => {
	// The third: a forgiving list is forgiving, and silently so.
	expect(ids("<p id=a></p><b id=b></b>", ":is(p, :garbage)")).toEqual(["a"]);
	expect(ids("<p id=a></p>", ":is(:garbage)")).toEqual([]);
	expect(ids("<p id=a></p><b id=b></b>", ":where(p, :nope)")).toEqual(["a"]);
});

test(":not is not forgiving", () => {
	const document = tree("<p></p>");
	expect(() => document.querySelectorAll(":not(p, :garbage)")).toThrow(
		DOMException,
	);
});

test("a selector is compiled once and answers the same twice", () => {
	expect(ids("<p id=a>", "p")).toEqual(["a"]);
	expect(ids("<p id=b>", "p")).toEqual(["b"]);
});

/* ------------------------------------------------------------------- basics */

test("a type selector folds case for HTML and keeps it for everything else", () => {
	expect(ids("<p id=a>", "P")).toEqual(["a"]);
	const document = tree("<div id=host></div>");
	const svg = document.createElementNS(
		"http://www.w3.org/2000/svg",
		"feGaussianBlur",
	) as unknown as Element;
	find(document, "host").appendChild(svg);
	expect(svg.matches("feGaussianBlur")).toBe(true);
	expect(svg.matches("fegaussianblur")).toBe(false);
});

test("class and id fold case only in quirks mode", () => {
	// A document without a doctype is in quirks mode, as the parser says.
	expect(ids("<!doctype html><p id=A class=B>", "#a")).toEqual([]);
	expect(ids("<p id=A class=B>", "#a")).toEqual(["A"]);
	expect(ids("<p id=A class=B>", ".b")).toEqual(["A"]);
});

/* ---------------------------------------------------------------- attributes */

const ATTRIBUTES = `
	<a id=a1 href="http://www.example.org/" rel="next bookmark" lang="en-GB"></a>
	<a id=a2 href="http://example.com/x.org" rel="bookmark" lang="fr"></a>
	<div id=d1 class="apple banana orange" align="CENTER"></div>
`;

test("every attribute operator", () => {
	expect(ids(ATTRIBUTES, "[href]")).toEqual(["a1", "a2"]);
	expect(ids(ATTRIBUTES, '[rel="bookmark"]')).toEqual(["a2"]);
	expect(ids(ATTRIBUTES, '[rel~="bookmark"]')).toEqual(["a1", "a2"]);
	expect(ids(ATTRIBUTES, '[lang|="en"]')).toEqual(["a1"]);
	expect(ids(ATTRIBUTES, '[href^="http://www"]')).toEqual(["a1"]);
	expect(ids(ATTRIBUTES, '[href$=".org/"]')).toEqual(["a1"]);
	expect(ids(ATTRIBUTES, '[href*="example"]')).toEqual(["a1", "a2"]);
});

test("an attribute selector folds the name's case on an HTML element", () => {
	expect(ids(ATTRIBUTES, "[HREF]")).toEqual(["a1", "a2"]);
	expect(ids(ATTRIBUTES, '[Rel~="next"]')).toEqual(["a1"]);
});

test("an empty or spaced value is in no whitespace-separated list", () => {
	expect(ids(ATTRIBUTES, '[rel~=""]')).toEqual([]);
	expect(ids(ATTRIBUTES, '[rel~="next bookmark"]')).toEqual([]);
	expect(ids(ATTRIBUTES, '[class^=""]')).toEqual([]);
	expect(ids(ATTRIBUTES, '[class$=""]')).toEqual([]);
	expect(ids(ATTRIBUTES, '[class*=""]')).toEqual([]);
});

test("the flags say what case sensitivity the value is compared with", () => {
	expect(ids(ATTRIBUTES, '[class="APPLE banana orange"]')).toEqual([]);
	expect(ids(ATTRIBUTES, '[class="APPLE banana orange" i]')).toEqual(["d1"]);
	// `align` is on HTML's own case-insensitive list.
	expect(ids(ATTRIBUTES, '[align="center"]')).toEqual(["d1"]);
	expect(ids(ATTRIBUTES, '[align="center" s]')).toEqual([]);
	expect(ids(ATTRIBUTES, '[align="CENTER" s]')).toEqual(["d1"]);
});

test("an attribute flag this engine does not know is a SyntaxError", () => {
	expect(() => tree("<p>").querySelectorAll("[title=x q]")).toThrow(
		DOMException,
	);
});

/* --------------------------------------------------------------- combinators */

const TREE = `
	<div id=outer>
		<p id=p1>one</p>
		<p id=p2><b id=b1>two</b></p>
		<span id=s1></span>
		<p id=p3></p>
	</div>
`;

test("the four combinators, read right to left", () => {
	expect(ids(TREE, "#outer b")).toEqual(["b1"]);
	expect(ids(TREE, "#outer > b")).toEqual([]);
	expect(ids(TREE, "#outer > p")).toEqual(["p1", "p2", "p3"]);
	expect(ids(TREE, "#p2 + span")).toEqual(["s1"]);
	expect(ids(TREE, "#p1 ~ p")).toEqual(["p2", "p3"]);
});

test("a deep tree costs no stack", () => {
	const document = tree("<div id=top></div>");
	const top = find(document, "top") as unknown as {
		appendChild(child: unknown): void;
		ownerDocument: {createElement(name: string): unknown};
	};
	let node = top;
	for (let depth = 0; depth < 20000; depth++) {
		const child = top.ownerDocument.createElement("div") as typeof top &
			{setAttribute(name: string, value: string): void};
		if (depth === 19999) {
			child.setAttribute("class", "deep");
		}
		node.appendChild(child);
		node = child;
	}
	expect(document.querySelectorAll(".deep").length).toBe(1);
	expect(document.querySelectorAll("#top:has(.deep)").length).toBe(1);
});

test("results come back in tree order, once each", () => {
	expect(ids(TREE, "p, #p2, div p")).toEqual(["p1", "p2", "p3"]);
});

/* ---------------------------------------------------------------- structure */

const NTH = `
	<ul id=list>
		<li id=l1 class=x></li>
		<li id=l2></li>
		<li id=l3 class=x></li>
		<li id=l4></li>
		<li id=l5 class=x></li>
	</ul>
`;

test("An+B, from either end", () => {
	expect(ids(NTH, "li:nth-child(2n)")).toEqual(["l2", "l4"]);
	expect(ids(NTH, "li:nth-child(odd)")).toEqual(["l1", "l3", "l5"]);
	expect(ids(NTH, "li:nth-child(-n+2)")).toEqual(["l1", "l2"]);
	expect(ids(NTH, "li:nth-last-child(2)")).toEqual(["l4"]);
	expect(ids(NTH, "li:nth-child(3)")).toEqual(["l3"]);
});

test("An+B counts only what its `of` selector keeps", () => {
	expect(ids(NTH, "li:nth-child(2 of .x)")).toEqual(["l3"]);
	expect(ids(NTH, "li:nth-last-child(1 of .x)")).toEqual(["l5"]);
});

test("the of-type family counts siblings of one element type", () => {
	const html = "<div id=d><p id=p1></p><b id=b1></b><p id=p2></p></div>";
	expect(ids(html, "p:first-of-type")).toEqual(["p1"]);
	expect(ids(html, "p:last-of-type")).toEqual(["p2"]);
	expect(ids(html, "b:only-of-type")).toEqual(["b1"]);
	expect(ids(html, ":nth-of-type(2)")).toEqual(["p2"]);
});

test(":empty counts text but not comments", () => {
	const html = "<p id=a></p><p id=b><!--c--></p><p id=c> </p><p id=d><b></b></p>";
	expect(ids(html, "p:empty")).toEqual(["a", "b"]);
});

test(":root is the element the document hangs from", () => {
	expect(ids("<p id=a>", ":root")).toEqual([""]);
	expect(find(tree("<p id=a>"), "a").matches(":root")).toBe(false);
});

/* -------------------------------------------------------------------- :has */

const HAS = `
	<ul id=list>
		<li id=l1></li>
		<li id=l2 class=x></li>
		<li id=l3><b id=deep></b></li>
	</ul>
`;

test(":has reaches down, across and no further than it should", () => {
	expect(ids(HAS, "li:has(b)")).toEqual(["l3"]);
	expect(ids(HAS, "li:has(> b)")).toEqual(["l3"]);
	expect(ids(HAS, "li:has(+ li.x)")).toEqual(["l1"]);
	// The census's fourth defect: a sibling scan starts past the anchor, so
	// the `li.x` being asked about is never the `li.x` it finds.
	expect(ids(HAS, "li:has(~ li.x)")).toEqual(["l1"]);
	expect(ids(HAS, "ul:has(li li)")).toEqual([]);
	expect(ids(HAS, "ul:has(li b)")).toEqual(["list"]);
	// With no combinator of its own, the argument reaches down from the
	// anchor, even when it holds a sibling combinator, and its compounds
	// never match the anchor or anything above it.
	expect(ids(HAS, "ul:has(li + li)")).toEqual(["list"]);
	expect(ids(HAS, "ul:has(li + b)")).toEqual([]);
	expect(ids(HAS, "li:has(ul b)")).toEqual([]);
});

test(":has nests, and :scope inside it still names the query's root", () => {
	const document = tree(HAS);
	expect(ids(HAS, "ul:has(li:has(b))")).toEqual(["list"]);
	const list = find(document, "list");
	const l2 = find(document, "l2");
	const deep = find(document, "deep");
	expect(l2.closest("ul:has(> :scope)")).toBe(list);
	expect(deep.closest("ul:has(> :scope)")).toBe(null);
});

test(":has takes no unreadable branch", () => {
	expect(() => tree(HAS).querySelectorAll("li:has(:garbage)")).toThrow(
		DOMException,
	);
});

/* ------------------------------------------------------------------- :scope */

test(":scope names what each entry point scopes to", () => {
	const document = tree(NTH);
	const list = find(document, "list");
	const l1 = find(document, "l1");
	// The census's fifth defect: an element matches `:scope` against itself.
	expect(list.matches(":scope")).toBe(true);
	expect(list.matches(":scope li")).toBe(false);
	expect(list.querySelector(":scope > li")).toBe(l1);
	expect(l1.closest("ul > :scope")).toBe(l1);
});

test("a relative selector hangs from the root it is scoped to", () => {
	const document = tree(NTH);
	const list = find(document, "list");
	const l1 = find(document, "l1");
	expect(
		Array.from(list.querySelectorAll(":scope > li"))
			.map((element) => (element as Element).getAttribute("id")),
	).toEqual(["l1", "l2", "l3", "l4", "l5"]);
	expect(Array.from(l1.querySelectorAll(":scope > li"))).toEqual([]);
	expect(() => document.querySelectorAll("> li")).toThrow(DOMException);
});

/* ------------------------------------------------------------------ languages */

test(":lang filters by RFC 4647 extended matching", () => {
	const html = `
		<div id=d1 lang="en"><i id=i1></i></div>
		<div id=d2 lang="en-GB-oxendict"></div>
		<div id=d3 lang="fr"></div>
	`;
	expect(ids(html, ":lang(en)")).toEqual(["d1", "i1", "d2"]);
	expect(ids(html, ":lang(en-GB)")).toEqual(["d2"]);
	expect(ids(html, ":lang(fr)")).toEqual(["d3"]);
	expect(ids(html, ':lang("*-GB")')).toEqual(["d2"]);
	expect(ids(html, ":lang(en, fr)")).toEqual(["d1", "i1", "d2", "d3"]);
});

test(":lang() never skips a one-letter subtag", () => {
	const html = `<p id=a lang="de-x-DE"></p><p id=b lang="de-x-goethe"></p>
		<p id=c lang="en-a-US"></p><p id=d lang="de-Latn-DE"></p>`;
	expect(ids(html, "p:lang(de-DE)")).toEqual(["d"]);
	expect(ids(html, "p:lang(en-US)")).toEqual([]);
	expect(ids(html, "p:lang(de-x-goethe)")).toEqual(["b"]);
	expect(ids(html, "p:lang(de)")).toEqual(["a", "b", "d"]);
});

/* ----------------------------------------------------------- getDirectionality */

test(":dir reads the direction HTML computes, not the text it can see", () => {
	const html = `
		<div id=ltr dir=ltr>שלום</div>
		<div id=rtl dir=rtl>hello</div>
		<div id=auto1 dir=auto>   שלום עולם</div>
		<div id=auto2 dir=auto>   hello שלום</div>
		<div id=auto3 dir=auto>123 456</div>
		<div id=outer dir=rtl><span id=inner>inherits</span></div>
	`;
	expect(
		ids(html, "[id]:dir(rtl)"),
	).toEqual(["rtl", "auto1", "outer", "inner"]);
	expect(ids(html, "[id]:dir(ltr)")).toEqual(["ltr", "auto2", "auto3"]);
});

test("dir=auto finds strong characters outside the common RTL blocks", () => {
	const html = `
		<div id=mark dir=auto>&#x200F;hello</div>
		<div id=extb dir=auto>&#x0870; hello</div>
		<div id=adlam dir=auto>&#x1E900; hello</div>
		<div id=plain dir=auto>hello</div>
	`;
	expect(ids(html, "[id]:dir(rtl)")).toEqual(["mark", "extb", "adlam"]);
});

test("a bdi reads its own text, and keeps it out of the scan above it", () => {
	const html = `
		<div id=holder><bdi id=b>שלום</bdi></div>
		<div id=auto dir=auto><bdi>שלום</bdi>hello</div>
	`;
	expect(ids(html, "[id]:dir(rtl)")).toEqual(["b"]);
	expect(ids(html, "#auto:dir(ltr)")).toEqual(["auto"]);
});

test("an input's dir=auto reads the value of the types HTML lists", () => {
	const types = [
		"button",
		"checkbox",
		"email",
		"hidden",
		"nonsense",
		"password",
		"reset",
		"search",
		"submit",
		"tel",
		"text",
		"url",
	];
	const html = types
		.map((type) => `<input id=${type} type=${type} dir=auto value="שלום">`)
		.join("");
	expect(ids(html, ":dir(rtl)")).toEqual(
		types.filter((type) => type !== "checkbox"),
	);
});

test("a telephone input without dir is ltr wherever it is", () => {
	const html = `<div id=d dir=rtl>
		<input id=tel type=TEL><input id=set type=tel dir=rtl><input id=text>
	</div>`;
	expect(ids(html, "[id]:dir(rtl)")).toEqual(["d", "set", "text"]);
});

/* ------------------------------------------------------------ form controls */

const FORM = `
	<form id=f>
		<fieldset id=fs disabled>
			<legend id=lg><input id=in-legend></legend>
			<input id=in-body>
		</fieldset>
		<input id=plain required>
		<input id=ro readonly>
		<input id=hidden type=hidden>
		<select id=sel><option id=o1>a</option><option id=o2 selected>b</option></select>
		<textarea id=ta></textarea>
	</form>
`;

test(":disabled follows the fieldset chain and lets the first legend out", () => {
	expect(ids(FORM, ":disabled")).toEqual(["fs", "in-body"]);
	expect(ids(FORM, "input:enabled").includes("in-legend")).toBe(true);
	expect(ids(FORM, "input:enabled").includes("in-body")).toBe(false);
});

test(":required and :optional only speak of controls that can be required", () => {
	expect(ids(FORM, ":required")).toEqual(["plain"]);
	expect(ids(FORM, "input:optional")).toEqual(["in-legend", "in-body", "ro"]);
});

test(":required follows the types the required attribute applies to", () => {
	const TYPES =
		"<input id=box type=checkbox required>" +
		"<input id=dot type=radio required>" +
		"<input id=pick type=file required>" +
		"<input id=odd type=nonsense required>" +
		"<input id=slider type=range required>" +
		"<input id=swatch type=color required>" +
		"<input id=go type=submit required>";
	expect(ids(TYPES, ":required")).toEqual(["box", "dot", "pick", "odd"]);
	expect(ids(TYPES, ":optional")).toEqual([]);
});

test(":read-only and :read-write split on what the user may type into", () => {
	expect(ids(FORM, "input:read-write")).toEqual(["in-legend", "plain"]);
	expect(ids(FORM, "#ro:read-only")).toEqual(["ro"]);
	expect(ids(FORM, "#hidden:read-only")).toEqual(["hidden"]);
	expect(ids("<div id=a contenteditable><b id=b></b></div>", ":read-write"))
		.toEqual(["a", "b"]);
});

test("the constraint validation pseudos match what is being validated", () => {
	// A disabled or readonly control and a hidden input are not validated,
	// so they are neither. A form or fieldset is invalid when anything in it
	// that is being validated is.
	expect(ids(FORM, ":invalid")).toEqual(["f", "plain"]);
	expect(ids(FORM, ":valid")).toEqual(["fs", "in-legend", "sel", "ta"]);
	const RANGE =
		"<input id=low type=number min=1 value=0>" +
		"<input id=inside type=number min=1 max=9 value=5>" +
		"<input id=unlimited type=number value=5>" +
		"<input id=slider type=range>";
	expect(ids(RANGE, ":in-range")).toEqual(["inside", "slider"]);
	expect(ids(RANGE, ":out-of-range")).toEqual(["low"]);
	expect(ids("<input id=a autocomplete=name>", ":autofill")).toEqual([]);
});

test("the states the document holds answer their pseudo-classes", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<input id=hovered>" +
		"<div id=within><input id=inner></div>" +
		"<dialog id=modal></dialog>" +
		"<div id=popover popover></div>" +
		"<div id=fullscreen></div>" +
		"<input id=checked type=checkbox checked>" +
		"<input id=indeterminate type=checkbox>" +
		"<input id=placeholder placeholder=hint>" +
		"<form><button id=defaulted></button><button id=other></button></form>" +
		"<loud-box id=loud></loud-box>";
	window.customElements.define(
		"loud-box",
		class extends window.HTMLElement {
			constructor() {
				super();
				this.attachInternals().states.add("loud");
			}
		},
	);
	await nextFrame(dom);
	const body = document.body as unknown as Node;
	const byId = (id: string) =>
		(body as unknown as ParentNode).querySelector(`#${id}`)!;

	setHoveredElement(document, byId("hovered") as unknown as globalThis.Element);
	expect(found(body, ":hover")).toEqual(["hovered"]);

	(byId("inner") as unknown as HTMLElement).focus();
	expect(found(body, ":focus")).toEqual(["inner"]);
	expect(found(body, ":focus-within")).toEqual(["within", "inner"]);
	// :focus-visible is its own pseudo, and follows the last input modality.
	// As a press and a key do, which restyle what the focus holds.
	const setFocusVisible = (active: boolean): void => {
		if (setDocumentFocusVisible(document, active)) {
			_(document as unknown as Document).extra.cascade.handleFocusChange(
				getFocusHolder(document),
			);
		}
	};
	setFocusVisible(false);
	expect(found(body, ":focus-visible")).toEqual([]);
	setFocusVisible(true);
	expect(found(body, ":focus-visible")).toEqual(["inner"]);
	// A terminal reports a press or a release, never the half between.
	expect(found(body, ":active")).toEqual([]);

	(byId("modal") as unknown as HTMLDialogElement).showModal();
	expect(found(body, ":modal")).toEqual(["modal"]);
	(byId("popover") as unknown as HTMLElement).showPopover();
	expect(found(body, ":popover-open")).toEqual(["popover"]);
	await (byId("fullscreen") as unknown as HTMLElement).requestFullscreen();
	expect(found(body, ":fullscreen")).toEqual(["fullscreen"]);

	expect(found(body, ":checked")).toEqual(["checked"]);
	(byId("indeterminate") as unknown as HTMLInputElement).indeterminate = true;
	expect(found(body, ":indeterminate")).toEqual(["indeterminate"]);
	expect(found(body, ":placeholder-shown")).toEqual(["placeholder"]);
	expect(found(body, ":default")).toContain("defaulted");
	expect(found(body, ":default")).not.toContain("other");
	expect(found(body, ":state(loud)")).toEqual(["loud"]);
	dom.dispose();
});

test(":target is the element the document's URL fragment names", () => {
	const document = tree("<div id=t></div><div id=u></div>", "about:blank#t");
	expect(found(document, ":target")).toEqual(["t"]);
	const xhtml = createWindow(
		'<html xmlns="http://www.w3.org/1999/xhtml"><body><div id="t"/></body></html>',
		"https://example.com/#t",
		"application/xhtml+xml",
	).document as unknown as Document;
	expect(found(xhtml, ":target")).toEqual(["t"]);
});

test(":open and :closed only speak of what can be open", () => {
	const document = tree("<details id=d></details><div id=v></div>");
	const details = find(document, "d") as unknown as HTMLDetailsElement;
	details.open = true;
	expect(found(document, ":open")).toEqual(["d"]);
	expect(found(document, ":closed")).toEqual([]);
	details.open = false;
	expect(found(document, ":closed")).toEqual(["d"]);
});

test(":link is a hyperlink, and :visited is nothing at all", () => {
	const html =
		'<a id=a href="#"></a><a id=b></a><link id=c href="#">' +
		'<area id=d href="#">';
	expect(ids(html, ":link")).toEqual(["a", "d"]);
	expect(ids(html, ":any-link")).toEqual(["a", "d"]);
	expect(ids(html, ":visited")).toEqual([]);
});

/* ------------------------------------------------------------- shared parsing */

test("parseSelectorList reads shape and leaves prefixes to their sheet", () => {
	expect(parseSelectorList("svg|circle")).not.toBe(null);
	expect(parseSelectorList("div:gibberish")).toBe(null);
	expect(parseSelectorList("")).toBe(null);
	expect(parseSelectorList("a, b")).not.toBe(null);
});

test("a selector that cannot match does not try every pairing of ancestors or siblings", () => {
	const deep = tree(`${"<div>".repeat(30)}<p id=p>x</p>`);
	expect(deep.querySelector(`${"div ".repeat(31)}p`)).toBe(null);
	expect(deep.querySelector(`${"div ".repeat(30)}p`)?.id).toBe("p");
	expect(deep.querySelector(`span ${"div ".repeat(29)}p`)).toBe(null);
	const wide = tree(`${"<p></p>".repeat(200)}<i id=i></i>`);
	expect(wide.querySelector(`${"p ~ ".repeat(201)}i`)).toBe(null);
	expect(wide.querySelector(`${"p ~ ".repeat(200)}i`)?.id).toBe("i");
	expect(wide.querySelector(`b ~ ${"p ~ ".repeat(40)}i`)).toBe(null);
});

test("a failure that ends one walk does not end another", () => {
	const html =
		"<main><i></i><section><i></i><b></b><div><u></u><p id=a></p></div></section>" +
		"<section><b></b><div><p id=b></p></div></section></main>";
	expect(ids(html, "i ~ b ~ div p")).toEqual(["a"]);
	expect(ids(html, "i ~ section p")).toEqual(["a", "b"]);
	expect(ids(html, "i + b ~ div > p")).toEqual(["a"]);
	expect(ids(html, "main > i ~ section b + div p")).toEqual(["a", "b"]);
	expect(ids(html, "section > i ~ div > u + p")).toEqual(["a"]);
	expect(ids(html, "article section p, u ~ p")).toEqual(["a"]);
});

test("functional pseudo-classes nest only so deep", () => {
	const document = tree("<div><p><b></b></p></div>");
	const nested = (levels: number) =>
		`div${":has(p".repeat(levels)}${")".repeat(levels)}`;
	expect(document.querySelector("div:has(p:has(b))")).not.toBe(null);
	expect(() => document.querySelector(nested(8))).not.toThrow();
	expect(() => document.querySelector(nested(400))).toThrow();
	expect(document.querySelector(`div${":is(".repeat(400)}p${")".repeat(400)}`))
		.toBe(null);
});

test("an escaped comma stays in its class name", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<style>.a\\,b { color: rgb(1, 0, 0) }</style><p class='a,b'>p</p><b>b</b>";
	await dom.attach();
	await nextFrame(dom);
	const color = (name: string): string =>
		window.getComputedStyle(document.querySelector(name)!).color;
	expect(color("p")).toBe("rgb(1, 0, 0)");
	expect(color("b")).toBe("rgb(255, 255, 255)");
	dom.dispose();
});

test("a selector list splits only at the commas that separate it", () => {
	for (const [text, selectors] of [
		[".a\\,b", [".a\\,b"]],
		[".a\\(b, p", [".a\\(b", "p"]],
		[".w-\\[calc\\(1px\\,2px\\)\\], p", [".w-\\[calc\\(1px\\,2px\\)\\]", "p"]],
		['a[title="x,y"], b', ['a[title="x,y"]', "b"]],
	] as Array<[string, string[]]>) {
		expect(splitCommaList(text)).toEqual(selectors);
	}
});

test("a selector with a combinator after a pseudo-element is invalid", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document, window} = dom;
	const isRuleKept = (selector: string): boolean => {
		document.body.innerHTML =
			`<style>.x, ${selector} { text-transform: uppercase }</style>` +
			"<p class=\"x\">x</p>";
		return window.getComputedStyle(document.querySelector(".x")!)
			.textTransform === "uppercase";
	};
	for (const selector of [
		"x::part(a) > b",
		"x::part(a) b",
		"x::part(a) + b",
		"::slotted(p) i",
		"::slotted(p) > i",
		"p::before i",
		"::before > i",
	]) {
		expect(() => document.querySelector(selector)).toThrow();
		// One invalid selector drops the whole rule.
		expect(isRuleKept(selector)).toBe(false);
	}
	for (const selector of [
		"x > y::part(a)",
		"x::part(a):hover",
		"x::part(a)::before",
		"i ::slotted(p)",
		"i > p::before",
		// :is() skips the selectors in its list that are invalid.
		":is(i, ::slotted(p) i)",
	]) {
		document.querySelector(selector);
		expect(isRuleKept(selector)).toBe(true);
	}
	dom.dispose();
});

test(":indeterminate follows a radio group as its buttons change", () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const {body} = document;
	body.innerHTML =
		"<form id=other></form><div id=holder></div>" +
		"<input type=radio name=size id=a><input type=radio name=size id=b>";
	const unchecked = (): string[] =>
		Array.from(document.querySelectorAll(":indeterminate"), ({id}) => id);
	expect(unchecked()).toEqual(["a", "b"]);

	const added = document.createElement("input");
	added.id = "c";
	added.type = "radio";
	added.name = "size";
	added.checked = true;
	document.getElementById("holder")!.append(added);
	expect(unchecked()).toEqual([]);

	added.type = "text";
	expect(unchecked()).toEqual(["a", "b"]);
	added.type = "radio";
	expect(unchecked()).toEqual([]);

	added.name = "color";
	expect(unchecked()).toEqual(["a", "b"]);
	added.name = "size";
	added.setAttribute("form", "other");
	expect(unchecked()).toEqual(["a", "b"]);
	added.removeAttribute("form");
	expect(unchecked()).toEqual([]);

	added.parentElement!.remove();
	expect(unchecked()).toEqual(["a", "b"]);

	dom.dispose();
});

test("a selector's escapes and comments are not its punctuation", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document, window} = dom;
	const element = document.createElement("a|b");
	document.body.append(element);
	expect(document.querySelector("a\\|b")).toBe(element);
	expect(parseSelectorList("a\\|b")!.prefixed).toBe(false);
	expect(parseSelectorList("*|b")!.prefixed).toBe(true);
	expect(parseSelectorList('[x="&"]')!.nesting).toBe(false);
	expect(parseSelectorList(":is(& b)")!.nesting).toBe(true);
	expect(parseSelectorList("a, /* b */")).toBe(null);
	expect(parseSelectorList("a /* , */")).not.toBe(null);
	document.head.innerHTML =
		"<style>p { & /* & */ b { text-transform: uppercase } }</style>";
	document.body.innerHTML = "<p><b>x</b></p>";
	expect(window.getComputedStyle(document.querySelector("b")!).textTransform)
		.toBe("uppercase");
});

test(":placeholder-shown reads an unknown input type as text", () => {
	expect(
		ids(
			"<input id=a type=foo placeholder=x><input id=b type=date placeholder=x>",
			":placeholder-shown",
		),
	).toEqual(["a"]);
});

test(":default is the submit button Enter clicks", () => {
	expect(
		ids(
			"<button id=a form=f>a</button><form id=f><button id=b>b</button></form>",
			":default",
		),
	).toEqual(["a"]);
	expect(ids("<form><button id=a type=foo>a</button></form>", ":default"))
		.toEqual(["a"]);
	expect(
		ids(
			"<form><input id=a type=image><button id=b>b</button></form>",
			":default",
		),
	).toEqual(["a"]);
});

test("Enter clicks an image button that comes first in its form", async () => {
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: "<form><input id=i><input id=a type=image><button id=b>b</button></form>",
	});
	await nextFrame(dom);
	const {document} = dom;
	const clicked: string[] = [];
	document.addEventListener("click", (event) => {
		clicked.push((event.target as HTMLElement).id);
		event.preventDefault();
	});
	document.getElementById("i")!.focus();
	(terminal.stdin as any).emit("data", Buffer.from("\r"));
	await nextFrame(dom);
	expect(clicked).toEqual(["a"]);
	dom.dispose();
});
