/**
 * The HTML Sanitizer API: configurations and their validity, the methods
 * that change one, and what setHTML() and its kin let into the tree.
 * Many cases are from web-platform-tests' sanitizer-api suite.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {createWindow} from "../src/internal/window.ts";
import {MockProcess, nextFrame, until} from "./test-utils.js";

const window = createWindow("<!doctype html><body></body>") as any;
const {document, Sanitizer} = window;

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";

// Everything a config leaves out is allowed, but for what is unsafe.
const OPEN = {comments: true, processingInstructions: []};

function set(html: string, sanitizer?: unknown, context = "div"): string {
	const element = document.createElement(context);
	element.setHTML(html, sanitizer === undefined ? undefined : {sanitizer});
	return element.innerHTML;
}

function setUnsafe(html: string, sanitizer?: unknown): string {
	const element = document.createElement("div");
	element.setHTMLUnsafe(html, {sanitizer});
	return element.innerHTML;
}

function names(list: Array<{name: string}>): string[] {
	return list.map((item) => item.name);
}

/* ---------------------------------------------------------- configurations */

test("an empty configuration is filled in with empty lists that allow all", () => {
	expect(new Sanitizer({}).get()).toEqual({
		comments: true,
		javascriptURLs: true,
		removeAttributes: [],
		removeElements: [],
		removeProcessingInstructions: [],
	});
	expect(new Sanitizer(null).get()).toEqual(new Sanitizer({}).get());
});

test("names are canonicalized, with a namespace, and sorted", () => {
	const config = new Sanitizer({
		elements: [
			{name: "g", namespace: SVG},
			"p",
			{name: "x", namespace: ""},
			{name: "a", attributes: ["title", {name: "href"}]},
		],
		attributes: [{name: "lang", namespace: "urn:x"}, "id", "class"],
	}).get();
	expect(config.elements).toEqual([
		{name: "x", namespace: null, removeAttributes: []},
		{
			name: "a",
			namespace: HTML,
			attributes: [
				{name: "href", namespace: null},
				{name: "title", namespace: null},
			],
		},
		{name: "p", namespace: HTML, removeAttributes: []},
		{name: "g", namespace: SVG, removeAttributes: []},
	]);
	expect(config.attributes).toEqual([
		{name: "class", namespace: null},
		{name: "id", namespace: null},
		{name: "lang", namespace: "urn:x"},
	]);
	expect(config.dataAttributes).toBe(true);
});

test("get() returns a copy", () => {
	const sanitizer = new Sanitizer({elements: ["p"]});
	sanitizer.get().elements.push({name: "script", namespace: HTML});
	sanitizer.get().elements[0].name = "script";
	expect(names(sanitizer.get().elements)).toEqual(["p"]);
});

test("a configuration that contradicts or repeats itself is a TypeError", () => {
	const invalid = [
		{elements: [], removeElements: []},
		{attributes: [], removeAttributes: []},
		{processingInstructions: [], removeProcessingInstructions: []},
		{elements: ["p", {name: "p", namespace: HTML}]},
		{removeElements: ["p", "p"]},
		{replaceWithChildrenElements: ["p", "p"]},
		{attributes: ["id", "id"]},
		{removeAttributes: ["id", {name: "id", namespace: null}]},
		{removeProcessingInstructions: ["a", {target: "a"}]},
		{elements: ["p"], replaceWithChildrenElements: ["p"]},
		{removeElements: ["p"], replaceWithChildrenElements: ["p"]},
		{replaceWithChildrenElements: ["html"]},
		{replaceWithChildrenElements: [{name: "svg", namespace: SVG}]},
		{replaceWithChildrenElements: [{name: "math", namespace: MATHML}]},
		{dataAttributes: true},
		{removeAttributes: [], dataAttributes: false},
		{attributes: ["data-x"], dataAttributes: true},
		{attributes: ["data-x"]},
		{
			attributes: [],
			dataAttributes: true,
			elements: [{name: "p", attributes: ["data-x"]}],
		},
		{attributes: ["id"], elements: [{name: "p", attributes: ["id"]}]},
		{attributes: ["id"], elements: [{name: "p", removeAttributes: ["dir"]}]},
		{removeAttributes: ["id"], elements: [{name: "p", attributes: ["id"]}]},
		{
			removeAttributes: ["id"],
			elements: [{name: "p", removeAttributes: ["id"]}],
		},
		{elements: [{name: "p", attributes: ["id"], removeAttributes: ["dir"]}]},
		{elements: [{name: "p", attributes: ["id", "id"]}]},
	];
	for (const config of invalid) {
		expect(() => new Sanitizer(config)).toThrow(TypeError);
		if (JSON.stringify(config) !== '{"attributes":["data-x"]}') {
			expect(() => set("", config)).toThrow(TypeError);
		}
	}
});

test("a value of the wrong type is a TypeError", () => {
	for (const config of [
		"other",
		1,
		{elements: "p"},
		{elements: [{}]},
		{elements: [null]},
		{removeElements: null},
		{elements: [{name: "p", attributes: 1}]},
		{processingInstructions: [{}]},
	]) {
		expect(() => new Sanitizer(config)).toThrow(TypeError);
	}
	expect(() => document.createElement("div").setHTML("", 1)).toThrow(TypeError);
	expect(() => Sanitizer({})).toThrow(TypeError);
});

test("what a config leaves out is allowed by the unsafe methods alone", () => {
	const html = "<p data-x=\"1\" id=\"a\">x<!--c--></p>";
	const config = {attributes: ["id"]};
	expect(setUnsafe(html, config)).toBe(html);
	expect(set(html, config)).toBe("<p id=\"a\">x</p>");
	// A Sanitizer filled itself in when it was made.
	expect(set(html, new Sanitizer(config))).toBe(html);
});

test("the default configuration is the standard's", () => {
	const config = new Sanitizer().get();
	expect(config).toEqual(new Sanitizer("default").get());
	const count = (namespace: string): number =>
		config.elements.filter((element: any) => element.namespace === namespace)
			.length;
	expect([count(HTML), count(MATHML), count(SVG)]).toEqual([75, 28, 19]);
	expect(config.attributes.length).toBe(58);
	expect(config.comments).toBe(false);
	expect(config.dataAttributes).toBe(false);
	expect(config.javascriptURLs).toBe(false);
	expect(config.processingInstructions).toEqual([]);
	expect(new Sanitizer().removeUnsafe()).toBe(false);
	// It stands as a configuration of its own.
	expect(new Sanitizer(config).get()).toEqual(config);
});

/* --------------------------------------------------------------- modifiers */

test("allowElement() and removeElement() edit an allow list", () => {
	const sanitizer = new Sanitizer({elements: ["p"]});
	expect(sanitizer.allowElement("p")).toBe(false);
	expect(sanitizer.allowElement("div")).toBe(true);
	expect(sanitizer.allowElement({name: "p", attributes: ["id"]})).toBe(true);
	expect(sanitizer.get().elements).toEqual([
		{name: "div", namespace: HTML, removeAttributes: []},
		{name: "p", namespace: HTML, attributes: [{name: "id", namespace: null}]},
	]);
	expect(sanitizer.removeElement("div")).toBe(true);
	expect(sanitizer.removeElement("div")).toBe(false);
	expect(names(sanitizer.get().elements)).toEqual(["p"]);
});

test("allowElement() and removeElement() edit a remove list", () => {
	const sanitizer = new Sanitizer({removeElements: ["p"]});
	expect(sanitizer.allowElement({name: "p", attributes: ["id"]})).toBe(false);
	expect(sanitizer.allowElement("p")).toBe(true);
	expect(sanitizer.allowElement("p")).toBe(false);
	expect(sanitizer.removeElement("div")).toBe(true);
	expect(sanitizer.removeElement("div")).toBe(false);
	expect(names(sanitizer.get().removeElements)).toEqual(["div"]);
});

test("allowElement() drops the attributes the global lists already decide", () => {
	const allowing = new Sanitizer({
		elements: [],
		attributes: ["id", "class"],
		dataAttributes: true,
	});
	allowing.allowElement({
		name: "p",
		attributes: ["id", "title", "title", "data-x"],
		removeAttributes: ["class", "dir"],
	});
	expect(allowing.get().elements).toEqual([
		{
			name: "p",
			namespace: HTML,
			attributes: [{name: "title", namespace: null}],
			removeAttributes: [{name: "class", namespace: null}],
		},
	]);
	const removing = new Sanitizer({elements: [], removeAttributes: ["id"]});
	removing.allowElement({
		name: "p",
		attributes: ["id", "title", "dir"],
		removeAttributes: ["dir"],
	});
	expect(removing.get().elements).toEqual([
		{
			name: "p",
			namespace: HTML,
			attributes: [{name: "title", namespace: null}],
		},
	]);
});

test("replaceElementWithChildren() moves an element between lists", () => {
	const sanitizer = new Sanitizer({elements: ["p", "b"]});
	expect(sanitizer.replaceElementWithChildren("b")).toBe(true);
	expect(sanitizer.replaceElementWithChildren("b")).toBe(false);
	expect(names(sanitizer.get().elements)).toEqual(["p"]);
	expect(names(sanitizer.get().replaceWithChildrenElements)).toEqual(["b"]);
	expect(sanitizer.replaceElementWithChildren("html")).toBe(false);
	expect(sanitizer.allowElement("b")).toBe(true);
	expect(sanitizer.get().replaceWithChildrenElements).toEqual([]);
	sanitizer.replaceElementWithChildren("b");
	expect(sanitizer.removeElement("b")).toBe(true);
	expect(sanitizer.get().replaceWithChildrenElements).toEqual([]);
});

test("allowAttribute() and removeAttribute() clear what elements list", () => {
	const allowing = new Sanitizer({
		attributes: ["dir"],
		dataAttributes: true,
		elements: [{name: "p", attributes: ["id"], removeAttributes: ["dir"]}],
	});
	expect(allowing.allowAttribute("data-x")).toBe(false);
	expect(allowing.allowAttribute("dir")).toBe(false);
	expect(allowing.allowAttribute("id")).toBe(true);
	expect(allowing.get().elements[0].attributes).toEqual([]);
	expect(allowing.removeAttribute("dir")).toBe(true);
	expect(allowing.removeAttribute("dir")).toBe(false);
	expect(allowing.get().elements[0].removeAttributes).toEqual([]);
	expect(names(allowing.get().attributes)).toEqual(["id"]);

	const removing = new Sanitizer({
		removeAttributes: ["id"],
		elements: [{name: "p", attributes: ["dir"]}],
	});
	expect(removing.allowAttribute("dir")).toBe(false);
	expect(removing.allowAttribute("id")).toBe(true);
	expect(removing.removeAttribute("dir")).toBe(true);
	expect(removing.removeAttribute("dir")).toBe(false);
	expect(removing.get().elements[0].attributes).toEqual([]);
	expect(names(removing.get().removeAttributes)).toEqual(["dir"]);
});

test("the flags report whether they changed", () => {
	const sanitizer = new Sanitizer({
		attributes: ["data-x", "id"],
		dataAttributes: false,
		elements: [{name: "p", attributes: ["data-y"]}],
	});
	expect(sanitizer.setDataAttributes(false)).toBe(false);
	expect(sanitizer.setDataAttributes(true)).toBe(true);
	expect(names(sanitizer.get().attributes)).toEqual(["id"]);
	expect(sanitizer.get().elements[0].attributes).toEqual([]);
	expect(new Sanitizer({}).setDataAttributes(true)).toBe(false);
	for (const [method, member] of [
		["setComments", "comments"],
		["setJavascriptURLs", "javascriptURLs"],
	]) {
		expect(sanitizer[method](true)).toBe(false);
		expect(sanitizer[method](false)).toBe(true);
		expect(sanitizer.get()[member]).toBe(false);
	}
});

test("processing instructions have an allow or a remove list", () => {
	const allowing = new Sanitizer();
	expect(allowing.allowProcessingInstruction("b")).toBe(true);
	expect(allowing.allowProcessingInstruction({target: "b"})).toBe(false);
	allowing.allowProcessingInstruction("a");
	expect(allowing.get().processingInstructions)
		.toEqual([{target: "a"}, {target: "b"}]);
	expect(allowing.removeProcessingInstruction("a")).toBe(true);
	expect(allowing.removeProcessingInstruction("a")).toBe(false);
	const removing = new Sanitizer({});
	expect(removing.removeProcessingInstruction("a")).toBe(true);
	expect(removing.get().removeProcessingInstructions).toEqual([{target: "a"}]);
	expect(removing.allowProcessingInstruction("a")).toBe(true);
	expect(removing.allowProcessingInstruction("a")).toBe(false);
});

test("removeUnsafe() removes the baseline, handlers and javascript: URLs", () => {
	const sanitizer = new Sanitizer({});
	expect(sanitizer.removeUnsafe()).toBe(true);
	expect(sanitizer.removeUnsafe()).toBe(false);
	const config = sanitizer.get();
	expect(names(config.removeElements)).toEqual([
		"base",
		"embed",
		"frame",
		"iframe",
		"object",
		"script",
		"script",
		"use",
	]);
	expect(names(config.removeAttributes)).toContain("onclick");
	expect(names(config.removeAttributes)).toContain("onbeforeunload");
	expect(config.javascriptURLs).toBe(false);
	expect(config.comments).toBe(true);

	const allowing = new Sanitizer({
		elements: ["script", {name: "p", attributes: ["onclick"]}],
	});
	allowing.removeUnsafe();
	expect(allowing.get().elements).toEqual([
		{name: "p", namespace: HTML, attributes: []},
	]);
});

/* ---------------------------------------------------------------- setHTML */

test("setHTML() keeps the default elements and drops the rest", () => {
	expect(set("<p>a<b>b</b></p>")).toBe("<p>a<b>b</b></p>");
	expect(set("a<script>alert(1)</script>b")).toBe("ab");
	expect(set("<style>p{}</style><link rel=stylesheet href=x><img src=x>x"))
		.toBe("x");
	expect(set("<x-foo>x</x-foo><p id=a class=b style=c title=d>y"))
		.toBe("<p title=\"d\">y</p>");
	expect(set("<a href=http://x.test/ target=_blank ping=y>x</a>"))
		.toBe("<a href=\"http://x.test/\">x</a>");
});

test("setHTML() drops what is unsafe even when the configuration allows it", () => {
	const html =
		"<script>1</script><iframe></iframe><embed src=x>" +
		"<object data=x></object><base href=x><svg><use href=x /></svg>" +
		"<p onclick=x onbeforeunload=y>z</p>";
	const config = {
		elements: [
			"script",
			"iframe",
			"embed",
			"object",
			"base",
			"p",
			{name: "svg", namespace: SVG},
			{name: "use", namespace: SVG},
		],
		attributes: ["onclick", "onbeforeunload", "src", "href"],
	};
	expect(set(html, config)).toBe("<svg></svg><p>z</p>");
	expect(set(html, new Sanitizer(config))).toBe("<svg></svg><p>z</p>");
	expect(set(html, {})).toBe("<svg></svg><p>z</p>");
	expect(setUnsafe(html, config)).toContain("<script>1</script>");
	expect(setUnsafe(html, config)).toContain("onclick=\"x\"");
});

test("sanitizing leaves the page's Sanitizer as it was", () => {
	const sanitizer = new Sanitizer({elements: ["script"]});
	set("<script></script>", sanitizer);
	expect(names(sanitizer.get().elements)).toEqual(["script"]);
});

test("setHTML() does nothing to a script", () => {
	for (const namespace of [HTML, SVG]) {
		const script = document.createElementNS(namespace, "x:script");
		script.textContent = "old";
		script.setHTML("new");
		expect(script.textContent).toBe("old");
		script.setHTMLUnsafe("new");
		expect(script.textContent).toBe("new");
	}
});

test("an attribute is judged by its element's lists and the global ones", () => {
	const html = "<p id=\"1\" dir=\"2\" title=\"3\"></p><b id=\"1\" dir=\"2\" title=\"3\"></b>";
	expect(
		set(html, {
			attributes: ["id", "dir"],
			elements: [
				"b",
				{name: "p", attributes: ["title"], removeAttributes: ["id"]},
			],
		}),
	).toBe("<p dir=\"2\" title=\"3\"></p><b id=\"1\" dir=\"2\"></b>");
	expect(
		set(html, {
			removeAttributes: ["id"],
			elements: [
				{name: "p", attributes: ["title"]},
				{name: "b", removeAttributes: ["dir"]},
			],
		}),
	).toBe("<p title=\"3\"></p><b title=\"3\"></b>");
});

test("comments and data attributes follow their flags", () => {
	const html = "a<!--x-->b<p data-a=\"1\"></p>";
	expect(set(html)).toBe("ab<p></p>");
	const sanitizer = new Sanitizer();
	sanitizer.setComments(true);
	sanitizer.setDataAttributes(true);
	expect(set(html, sanitizer)).toBe(html);
	// What surrounds something dropped is one text node.
	const div = document.createElement("div");
	div.setHTML("a<!--x-->b<script></script>c<img>d");
	expect(div.childNodes.length).toBe(1);
});

test("a javascript: URL is dropped from what navigates to it", () => {
	const links = [
		["<a href=\"", "\">x</a>"],
		["<area href=\"", "\">"],
		["<form action=\"", "\"></form>"],
		["<button formaction=\"", "\"></button>"],
		["<input formaction=\"", "\">"],
		["<svg><a href=\"", "\"></a></svg>"],
		["<svg><a xlink:href=\"", "\"></a></svg>"],
		["<math><mi href=\"", "\"></mi></math>"],
	];
	for (const [before, after] of links) {
		for (const url of [
			"javascript:alert(1)",
			"  JaVaScRiPt:alert(1)",
			"java&#9;script:alert(1)",
			"&#1;javascript:alert(1)",
		]) {
			expect(set(before + url + after, OPEN)).not.toContain("alert");
		}
		const kept = `${before}https://x.test/#javascript:${after}`;
		expect(set(kept, OPEN)).toBe(kept);
		const script = `${before}javascript:alert(1)${after}`;
		expect(setUnsafe(script, OPEN)).toBe(script);
		expect(setUnsafe(script, {javascriptURLs: false})).not.toContain("alert");
	}
	// Nothing navigates to a data-href or a title.
	expect(set("<p title=\"javascript:x\"></p>"))
		.toBe("<p title=\"javascript:x\"></p>");
});

test("an animation cannot target a link's URL", () => {
	for (const name of ["animate", "animateTransform", "set"]) {
		for (const target of ["href", "xlink:href"]) {
			expect(set(`<svg><${name} attributeName="${target}"/></svg>`, OPEN))
				.toBe(`<svg><${name}></${name}></svg>`);
		}
		expect(set(`<svg><${name} attributeName="x"/></svg>`, OPEN))
			.toBe(`<svg><${name} attributeName="x"></${name}></svg>`);
	}
});

test("parseHTML() returns a sanitized document", () => {
	const parsed = window.Document.parseHTML(
		"<!doctype html><html lang=en onclick=x><title>t</title>" +
		"<script>1</script><body onload=y>a<iframe></iframe><html id=z dir=ltr>",
	);
	expect(parsed.documentElement.outerHTML).toBe(
		"<html lang=\"en\" dir=\"ltr\"><head><title>t</title></head><body>a</body></html>",
	);
	expect(parsed.doctype.name).toBe("html");
	expect(parsed.defaultView).toBe(null);
	const unsafe = window.Document.parseHTMLUnsafe("<p id=a>b<i>c", {
		sanitizer: {elements: ["html", "body", "p"], attributes: []},
	});
	expect(unsafe.documentElement.outerHTML)
		.toBe("<html><body><p>b</p></body></html>");
	const kept = window.Document.parseHTMLUnsafe("<script>1</script>");
	expect(kept.querySelector("script")).not.toBe(null);
});

/* ------------------------------------------------------------- the parse */

test("a replaced element's children go where it would have been", () => {
	const config = {replaceWithChildrenElements: ["div", "table", "b"]};
	expect(set("1<div>2<p>3</p>4</div>5", config)).toBe("12<p>3</p>45");
	expect(set("<div><div>a</div></div>", config)).toBe("a");
	// Foster parenting still runs, though the table is not in the tree.
	expect(set("<table>a<tr><td>c</td></tr></table>", config))
		.toBe("a<tbody><tr><td>c</td></tr></tbody>");
	expect(set("<b>1<p>foo</b>bar", config)).toBe("1<p>foobar</p>");
});

test("what is dropped goes after the parser has sorted out misnested tags", () => {
	const replace = (name: string): object =>
		({replaceWithChildrenElements: [name]});
	const remove = (name: string): object => ({removeElements: [name]});
	expect(set("<b><i><div>Text</b></div>", replace("i")))
		.toBe("<b></b><div><b>Text</b></div>");
	expect(set("<b><div>Text</b>", replace("div"))).toBe("<b></b><b>Text</b>");
	expect(set("<b><i><p>foo</b>bar</i>", remove("p")))
		.toBe("<b><i></i></b><i></i>");
	expect(set("<b><div>Text</b>", remove("div"))).toBe("<b></b>");
});

test("text around what is dropped is one node", () => {
	const div = document.createElement("div");
	div.setHTML("a<!--x-->b<video></video>c<b>d</b>e");
	expect(Array.from(div.childNodes, (node: any) => node.textContent))
		.toEqual(["abc", "d", "e"]);
});

test("a dropped element still decides how its content is tokenized", () => {
	expect(set("<style><p title=\"</style><b>x</b>\"></p>"))
		.toBe("<b>x</b>\"&gt;<p></p>");
	expect(set("<script><!--<script></script>--></script>y")).toBe("y");
	expect(set("<textarea><b>x</b></textarea>y")).toBe("y");
});

test("markup made to change when it is parsed again holds no script", () => {
	for (const html of [
		"<math><mtext><table><mglyph><style><!--</style><img title=\"--&gt;&lt;img src=1 onerror=alert(1)&gt;\">",
		"<svg></p><style><a title=\"</style><img src=1 onerror=alert(1)>\">",
		"<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>",
		"<noscript><p title=\"</noscript><img src=x onerror=alert(1)>\">",
		"<svg><foreignObject><script>alert(1)</script><iframe onload=alert(1)></iframe></foreignObject></svg>",
		"<svg><desc><svg><script>alert(1)</script></svg></desc></svg>",
		"<math><annotation-xml encoding=\"text/html\"><script>alert(1)</script><svg onload=alert(1)>",
		"<select><template><script>alert(1)</script></template></select>",
		"<table><td><template><tr onclick=alert(1)><script>alert(1)</script>",
	]) {
		for (const config of [undefined, OPEN]) {
			const div = document.createElement("div");
			div.setHTML(html, config && {sanitizer: config});
			const nodes = [...div.querySelectorAll("*")];
			for (const node of nodes) {
				if (node.localName === "template") {
					nodes.push(...node.content.querySelectorAll("*"));
				}
				expect(["script", "iframe"]).not.toContain(node.localName);
				expect(
					node.getAttributeNames().filter((name: string) =>
						name.startsWith("on")),
				).toEqual([]);
			}
		}
	}
});

test("an integration point is one by the attributes its tag had", () => {
	const html = "<math><annotation-xml encoding=\"text/html\"><p>x</p>";
	const div = document.createElement("div");
	div.setHTML(html, {sanitizer: {removeAttributes: ["encoding"]}});
	expect(div.innerHTML)
		.toBe("<math><annotation-xml><p>x</p></annotation-xml></math>");
	expect(div.querySelector("p").namespaceURI).toBe(HTML);
});

test("nested templates are sanitized all the way down", () => {
	const html =
		"<template><p onclick=\"x\">a</p><script>1</script>" +
		"<template><embed><b>c</b></template></template>";
	expect(set(html, OPEN))
		.toBe("<template><p>a</p><template><b>c</b></template></template>");
	expect(set(html)).toBe("");
	expect(
		set("a<template>b</template>", {replaceWithChildrenElements: ["template"]}),
	).toBe("a");
	const template = document.createElement("template");
	template.setHTML("<p>x</p><script></script>");
	expect(template.childNodes.length).toBe(0);
	expect(template.content.childNodes.length).toBe(1);
});

test("a shadow root is sanitized, set or declared", () => {
	const host = document.createElement("div");
	const root = host.attachShadow({mode: "open"});
	root.setHTML("<p onclick=x>a</p><script></script>");
	expect(root.innerHTML).toBe("<p>a</p>");
	root.setHTMLUnsafe("<b>a</b><i>b</i>", {sanitizer: {removeElements: ["b"]}});
	expect(root.innerHTML).toBe("<i>b</i>");

	const html =
		"<div><template shadowrootmode=open><p onclick=x>s</p>" +
		"<script></script></template>l</div>";
	const div = document.createElement("div");
	div.setHTML(html);
	expect(div.firstChild.shadowRoot).toBe(null);
	expect(div.innerHTML).toBe("<div>l</div>");
	div.setHTML(html, {sanitizer: OPEN});
	expect(div.firstChild.shadowRoot.innerHTML).toBe("<p>s</p>");
	expect(div.innerHTML).toBe("<div>l</div>");
	div.setHTML(html, {sanitizer: {removeAttributes: ["shadowrootmode"]}});
	expect(div.firstChild.shadowRoot).toBe(null);
	expect(div.querySelector("template")).not.toBe(null);
});

test("a shadow root whose host is replaced stays a template", () => {
	const section = document.createElement("div");
	section.setHTMLUnsafe(
		"<section><div><template shadowrootmode=open>s</template>x</div></section>",
		{sanitizer: {replaceWithChildrenElements: ["div"]}},
	);
	expect(section.firstChild.shadowRoot).toBe(null);
	expect(section.querySelector("template").content.textContent).toBe("s");
	expect(section.textContent).toBe("x");
});

test("a table that is not in the tree fosters into the template above it", () => {
	const div = document.createElement("div");
	div.setHTMLUnsafe("<template><table>x</table></template>", {
		sanitizer: {replaceWithChildrenElements: ["table"]},
	});
	expect(div.firstChild.childNodes.length).toBe(0);
	expect(div.innerHTML).toBe("<template>x</template>");
});

/* ----------------------------------------------------------- side effects */

test("only the custom elements that are kept are constructed", () => {
	const page = createWindow("<!doctype html><body></body>") as any;
	const log: string[] = [];
	for (const name of ["x-kept", "x-dropped", "x-replaced"]) {
		page.customElements.define(
			name,
			class extends page.HTMLElement {
				constructor() {
					super();
					log.push(name);
				}

				connectedCallback(): void {
					log.push(`${name} in ${(this as any).parentNode.localName}`);
				}
			},
		);
	}
	const html =
		"<object><x-kept></x-kept></object><x-dropped><x-kept></x-kept>" +
		"</x-dropped><x-replaced><x-kept></x-kept></x-replaced>" +
		"<template><x-kept></x-kept></template>";
	const sanitizer = {
		removeElements: ["x-dropped"],
		replaceWithChildrenElements: ["x-replaced"],
	};
	const detached = page.document.createElement("div");
	detached.setHTML(html, {sanitizer});
	expect(log).toEqual(["x-kept"]);
	expect(detached.firstChild instanceof page.customElements.get("x-kept"))
		.toBe(true);
	expect(detached.firstChild.ownerDocument).toBe(page.document);
	log.length = 0;
	page.document.body.setHTML(html, {sanitizer});
	expect(log).toEqual(["x-kept", "x-kept in body"]);
});

test("a shadow root's own registry upgrades what is set in it", () => {
	const page = createWindow("<!doctype html><body></body>") as any;
	const log: string[] = [];
	const define = (registry: any, label: string): void => {
		registry.define(
			"x-item",
			class extends page.HTMLElement {
				constructor() {
					super();
					log.push(label);
				}
			},
		);
	};
	define(page.customElements, "page");
	const registry = new page.CustomElementRegistry();
	define(registry, "scoped");
	const host = page.document.createElement("div");
	page.document.body.append(host);
	const root = host.attachShadow({
		mode: "open",
		customElementRegistry: registry,
	});
	root.setHTML("<x-item></x-item>", {sanitizer: {}});
	root.setHTMLUnsafe("<x-item></x-item>");
	expect(log).toEqual(["scoped", "scoped"]);
	const template = page.document.createElement("template");
	template.setHTML("<x-item></x-item>", {sanitizer: {}});
	template.setHTMLUnsafe("<x-item></x-item>");
	expect(log.length).toBe(2);
});

test("a dropped embed, frame, image or style sheet starts nothing", async () => {
	const process = new MockProcess({cols: 40, rows: 10});
	const term = new TermDOM({
		transport: process.transport,
		html: "<body></body>",
		url: "http://page.test/",
		scripting: "enabled",
	});
	const started: string[] = [];
	term.addEventListener("fetch", (event) => {
		started.push(new URL(event.request.url).pathname);
		event.respondWith(new Response("", {status: 404}));
	});
	term.addEventListener("ptyembed", (event) => {
		started.push(event.src);
		event.preventDefault();
	});
	const html =
		"<embed type=\"application/x-pty\" src=\"sh\">" +
		"<iframe src=\"/frame\"></iframe><img src=\"/image\">" +
		"<link rel=\"stylesheet\" href=\"/link\">" +
		"<style>@import '/import'; body { background: url(/background) }</style>" +
		"<p style=\"background: url(/inline)\" onclick=\"this.id = 'ran'\">x</p>";
	try {
		await term.attach();
		const body = term.document.body as any;
		body.setHTML(html);
		body.firstChild.click();
		await nextFrame(term);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(body.innerHTML).toBe("<p>x</p>");
		expect(started).toEqual([]);
		// The same markup starts them when nothing is dropped.
		body.setHTMLUnsafe(html, {sanitizer: {}});
		body.querySelector("p").click();
		await until(() => started.length >= 2);
		expect(started.sort()).toEqual(["/image", "sh"]);
		expect(body.querySelector("p").id).toBe("ran");
	} finally {
		term.dispose();
	}
});
