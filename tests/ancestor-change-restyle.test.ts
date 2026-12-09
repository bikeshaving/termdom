/**
 * A class change on an element restyles what under it a rule testing the
 * class matches now or matched before, and a child that came or went
 * restyles only the siblings a rule could see differently. Every style
 * and every screen after one must be what a document built fresh from
 * the same markup gives.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const PROPERTIES = [
	"color",
	"display",
	"margin-left",
	"padding-left",
	"border-left-width",
	"font-weight",
];

function describe(dom: TermDOM): string[] {
	const {document, window} = dom;
	return [...document.body.querySelectorAll("*")].map((element, index) => {
		const style = window.getComputedStyle(element);
		const own = PROPERTIES.map((name) => style.getPropertyValue(name));
		const pseudo = ["::before", "::after"].map((type) =>
			window.getComputedStyle(element, type).content);
		return `${index} ${element.localName} ${own.join(" ")} ${pseudo.join(" ")}`;
	});
}

async function mount(
	css: string,
	html: string,
): Promise<{dom: TermDOM; terminal: MockProcess; document: Document}> {
	const terminal = new MockProcess({cols: 40, rows: 30});
	const dom = new TermDOM({transport: terminal.transport});
	const document = dom.document as unknown as Document;
	document.head.innerHTML = `<style>${css}</style>`;
	document.body.innerHTML = html;
	dom.attach();
	await nextFrame(dom);
	return {dom, terminal, document};
}

async function expectAsFresh(
	dom: TermDOM,
	terminal: MockProcess,
	document: Document,
): Promise<void> {
	await nextFrame(dom);
	const fresh = await mount("", "");
	fresh.document.documentElement.className = document.documentElement.className;
	fresh.document.head.innerHTML = document.head.innerHTML;
	fresh.document.body.innerHTML = document.body.innerHTML;
	await nextFrame(fresh.dom);
	expect(describe(dom)).toEqual(describe(fresh.dom));
	expect(terminal.getScreenContents()).toBe(fresh.terminal.getScreenContents());
	fresh.dom.dispose();
}

// The ids, or names, of the elements whose style key changed.
async function restyled(
	dom: TermDOM,
	document: Document,
	change: () => void,
): Promise<string[]> {
	const elements = [...document.querySelectorAll("*")];
	const keys = elements.map((element) => getStyleKey(element));
	change();
	await nextFrame(dom);
	return elements
		.filter((element, index) => getStyleKey(element) !== keys[index])
		.map((element) => element.id || element.localName);
}

function items(count: number): string {
	return Array.from({length: count}, (_, i) =>
		`<div class=item><span>${i}</span> <b>b</b></div>`).join("");
}

test("a class on the root restyles only what a rule testing it above them matches", async () => {
	const {dom, terminal, document} = await mount(
		".on .box > div { padding-left: 2px } .on .item b { font-weight: bold }" +
			" .x .item span { color: red }",
		`<main><section class=box id=box>${items(4)}</section><p>${
			items(6)
		}</p></main>`,
	);
	const root = document.documentElement;
	const changed = await restyled(dom, document, () => root.classList.add("on"));
	expect(changed.filter((name) => name === "div").length).toBe(4);
	expect(changed.filter((name) => name === "b").length).toBe(10);
	expect(changed).not.toContain("span");
	expect(changed).not.toContain("p");
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a class that leaves an ancestor unstyles what a rule matched through it", async () => {
	const {dom, terminal, document} = await mount(
		".on .item b { margin-left: 2px; color: red }",
		`<main id=m class=on>${items(3)}</main><p>${items(2)}</p>`,
	);
	const main = document.getElementById("m")!;
	const changed = await restyled(dom, document, () => main.className = "");
	expect(changed.sort()).toEqual(["b", "b", "b", "m"]);
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("classes changed on an ancestor and its descendant in one batch restyle what a rule needing both matched", async () => {
	const {dom, terminal, document} = await mount(
		".a .b span { color: red } .c .d span { font-weight: bold }",
		"<main id=m class=a><div id=d class=b><span id=s>x</span></div></main>",
	);
	const span = document.getElementById("s")!;
	expect(dom.window.getComputedStyle(span).color).toBe("rgb(255, 0, 0)");
	document.getElementById("m")!.className = "";
	document.getElementById("d")!.className = "";
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(span).color).not.toBe("rgb(255, 0, 0)");
	await expectAsFresh(dom, terminal, document);
	document.getElementById("d")!.className = "d";
	document.getElementById("m")!.className = "a";
	document.getElementById("m")!.className = "a c";
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(span).fontWeight).toBe("700");
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a class that leaves an element takes away what its children inherited through a rule on it alone", async () => {
	const {dom, terminal, document} = await mount(
		".x { color: red }",
		"<main id=m class=x><p id=p><b id=b>t</b></p></main>",
	);
	document.getElementById("m")!.className = "";
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(document.getElementById("b")!).color)
		.not.toBe("rgb(255, 0, 0)");
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a class that leaves one of the siblings an `of S` counts restyles what is under it", async () => {
	const {dom, terminal, document} = await mount(
		"li:nth-child(1 of .on) b { color: red }",
		"<ul><li id=e class=on><b id=b>x</b></li><li class=on><b>y</b></li></ul>",
	);
	document.getElementById("e")!.className = "";
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(document.getElementById("b")!).color)
		.not.toBe("rgb(255, 0, 0)");
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a rule a class change matches that sets an inherited value restyles the subtree it matches", async () => {
	const {dom, terminal, document} = await mount(
		".on .box { color: red }",
		`<main id=m><section class=box>${items(2)}</section>${items(2)}</main>`,
	);
	const changed = await restyled(dom, document, () =>
		document.getElementById("m")!.classList.add("on"),
	);
	expect(changed.length).toBe(1 + 1 + 2 * 3);
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a child that takes by inherit a value its parent's restyle changed restyles with it", async () => {
	const {dom, terminal, document} = await mount(
		".on .box { margin: 0 0 0 2px } .box > p { margin-left: inherit }" +
			" .box > i { padding-left: inherit }",
		"<main id=m><div class=box><p id=p>p</p><i id=i>i</i></div></main>",
	);
	const changed = await restyled(dom, document, () =>
		document.getElementById("m")!.classList.add("on"),
	);
	expect(changed).toContain("p");
	expect(changed).not.toContain("i");
	expect(
		dom.window.getComputedStyle(document.getElementById("p")!).marginLeft,
	).toBe("2px");
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a rule naming the changed class inside :has() or :not() is matched as it stands", async () => {
	const {dom, terminal, document} = await mount(
		"section:has(.on) .item b { margin-left: 2px }" +
			" main:not(.on) .item span { padding-left: 1px }",
		`<main id=m><section>${items(2)}<i id=t>t</i></section></main>`,
	);
	document.getElementById("t")!.className = "on";
	await expectAsFresh(dom, terminal, document);
	document.getElementById("m")!.className = "on";
	await expectAsFresh(dom, terminal, document);
	document.getElementById("t")!.className = "";
	document.getElementById("m")!.className = "";
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a rule testing the class attribute above its subject follows a class change", async () => {
	const {dom, terminal, document} = await mount(
		"[class*=ne] .item b { color: red }",
		`<main id=m class=one>${items(2)}</main>`,
	);
	document.getElementById("m")!.className = "two";
	await expectAsFresh(dom, terminal, document);
	document.getElementById("m")!.className = "none";
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a class change that only a ::before rule tests restyles the elements given one", async () => {
	const {dom, terminal, document} = await mount(
		".on .item::before { content: \">\" }",
		`<main id=m>${items(3)}</main>`,
	);
	const changed = await restyled(dom, document, () =>
		document.getElementById("m")!.classList.add("on"),
	);
	expect(changed.filter((name) => name === "span").length).toBe(0);
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a child appended last restyles no earlier sibling's subtree though a rule tests :first-child anywhere", async () => {
	const {dom, terminal, document} = await mount(
		".t :first-child td { margin-left: 1px } .t th:last-child { color: red }",
		`<section id=a>${items(3)}</section><section id=b>${items(3)}</section>`,
	);
	const changed = await restyled(dom, document, () =>
		document.body.append(document.createElement("div")),
	);
	expect(changed).toEqual([]);
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a child added and removed in one task restyles no sibling's subtree", async () => {
	const {dom, terminal, document} = await mount(
		".t :first-child td { margin-left: 1px }",
		`<section id=a>${items(3)}</section><section id=b>${items(3)}</section>`,
	);
	const changed = await restyled(dom, document, () => {
		const probe = document.createElement("fieldset");
		document.body.append(probe);
		probe.remove();
	});
	expect(changed).toEqual([]);
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a state an attribute gives an element restyles the later sibling a rule anchors on it", async () => {
	const {dom, terminal, document} = await mount(
		"input:checked + label { margin-left: 2px }",
		"<main><input id=i type=checkbox><label id=l>l</label></main>",
	);
	document.getElementById("i")!.setAttribute("checked", "");
	await nextFrame(dom);
	expect(
		dom.window.getComputedStyle(document.getElementById("l")!).marginLeft,
	).toBe("2px");
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a child added to an element no :empty rule could name leaves that element's subtree alone", async () => {
	const {dom, terminal, document} = await mount(
		"p:empty { display: none } .t :first-child td { margin-left: 1px }",
		`<main id=m>${items(3)}</main><p id=p></p>`,
	);
	const main = document.getElementById("m")!;
	const changed = await restyled(dom, document, () =>
		main.append(document.createElement("i")),
	);
	expect(changed).toEqual([]);
	const p = document.getElementById("p")!;
	p.append(document.createElement("b"));
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(p).display).toBe("block");
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a sibling combinator inside :is() restyles only the elements its argument names", async () => {
	const {dom, terminal, document} = await mount(
		"main > :is(p, thead + tbody, .x + .y em) { margin-left: 1px }",
		`<main id=m><div id=x class=x></div><div class=y><em id=em>e</em></div>${
			items(3)
		}</main>`,
	);
	const changed = await restyled(dom, document, () =>
		document.getElementById("m")!.append(document.createElement("i")),
	);
	expect(changed).toEqual([]);
	document.getElementById("x")!.remove();
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a rule matching through a sibling inside :is() follows the sibling leaving", async () => {
	const {dom, terminal, document} = await mount(
		":is(.x + .y .z, td:first-child) { margin-left: 2px }",
		"<main><p id=x class=x>x</p><div class=y><span id=z class=z>z</span></div></main>",
	);
	const z = document.getElementById("z")!;
	expect(dom.window.getComputedStyle(z).marginLeft).toBe("2px");
	document.getElementById("x")!.remove();
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(z).marginLeft).toBe("0px");
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("an element after one counted from the end restyles when a child is added after both", async () => {
	const {dom, terminal, document} = await mount(
		".a:nth-last-child(2) + .b { margin-left: 2px }",
		"<main id=m><p class=a>a</p><p id=b class=b>b</p></main>",
	);
	const b = document.getElementById("b")!;
	expect(dom.window.getComputedStyle(b).marginLeft).toBe("2px");
	document.getElementById("m")!.append(document.createElement("i"));
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(b).marginLeft).toBe("0px");
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a class change on an element a structural rule anchors restyles its later siblings, and another leaves them", async () => {
	const {dom, terminal, document} = await mount(
		".x:first-child + .y { margin-left: 2px }",
		`<main><p id=f>f</p><p id=y class=y>y</p>${items(3)}</main>`,
	);
	const f = document.getElementById("f")!;
	const unrelated = await restyled(dom, document, () => f.classList.add("q"));
	expect(unrelated).toEqual(["f"]);
	f.classList.add("x");
	await nextFrame(dom);
	expect(
		dom.window.getComputedStyle(document.getElementById("y")!).marginLeft,
	).toBe("2px");
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a :has() that steps down from a later sibling follows a change inside that sibling", async () => {
	const {dom, terminal, document} = await mount(
		"a:has(+ div .d)::after { content: \"!\" } a:has(+ .e)::after { content: \"?\" }",
		"<main><a id=a>x</a><div id=n><b id=t>t</b></div></main>",
	);
	document.getElementById("t")!.className = "d";
	await nextFrame(dom);
	expect(
		dom.window.getComputedStyle(document.getElementById("a")!, "::after")
			.content,
	).toBe("\"!\"");
	await expectAsFresh(dom, terminal, document);
	document.getElementById("n")!.className = "e";
	document.getElementById("t")!.className = "";
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

// A `[class]` test reads the whole attribute, so what it matched before a
// change cannot be asked. It is taken as matching only where the changed
// element could be the one it tests.
test("a class change restyles for a [class] rule only where it could test the changed element", async () => {
	const {dom, terminal, document} = await mount(
		"[class*=\"example\"]:is(.code pre) { display: none }" +
			".code:has(.hidden, [class*=\"example\"]) { padding-left: 1px }" +
			"[class~=\"big\"] { padding-left: 3px }" +
			"section[class*=\"warm\"] b { color: red }",
		`<main id=m class=plain><section id=s class=box>${items(3)}</section>` +
			"<div class=code id=c><pre id=p class=x>code</pre></div></main>",
	);
	const main = document.getElementById("m")!;
	expect(await restyled(dom, document, () => main.classList.add("selecting")))
		.toEqual(["m"]);
	await expectAsFresh(dom, terminal, document);
	expect(await restyled(dom, document, () => main.classList.add("big")))
		.toEqual(["m"]);
	await expectAsFresh(dom, terminal, document);
	const section = document.getElementById("s")!;
	const warmed = await restyled(dom, document, () =>
		section.classList.add("warmer"),
	);
	expect(warmed).toEqual(["s", "b", "b", "b"]);
	await expectAsFresh(dom, terminal, document);
	const pre = document.getElementById("p")!;
	expect(await restyled(dom, document, () => pre.className = "an-example"))
		.toEqual(["c", "p"]);
	await expectAsFresh(dom, terminal, document);
	section.className = "box";
	main.className = "";
	pre.className = "";
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a [class] test above the subject, in an argument or beside a :has() follows the class", async () => {
	const {dom, terminal, document} = await mount(
		"[class*=\"warn\"] .item span { color: red }" +
			":is(.q [class*=\"zed\"]) span { color: red }" +
			".item:has([class*=\"hot\"]) { padding-left: 2px }" +
			"[class*=\"lead\"] > .item { margin-left: 1px }",
		`<main id=m class=q><section id=s>${items(2)}</section></main>`,
	);
	const steps: Array<[string, string]> = [
		["s", "a-warning"],
		["s", "zedd lead"],
		["m", ""],
		["m", "q lead-in"],
		["s", ""],
	];
	for (const [id, value] of steps) {
		document.getElementById(id)!.className = value;
		await expectAsFresh(dom, terminal, document);
	}
	const span = document.querySelector("span")!;
	span.className = "hot-one";
	await expectAsFresh(dom, terminal, document);
	span.className = "";
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});

test("a [class] test inside :is() follows the class alone", async () => {
	const {dom, terminal, document} = await mount(
		":is(.q [class*=\"zed\"]) span { color: red }",
		`<main id=m class=q><section id=s>${items(2)}</section></main>`,
	);
	for (const value of ["zedd", "", "x zed"]) {
		document.getElementById("s")!.className = value;
		await expectAsFresh(dom, terminal, document);
	}
	dom.dispose();
});

// GitHub's sheets style links by :not([class]) and :not([class*=...]),
// and a class change on <body> restyled each link's subtree.
test("a [class] test inside :not() follows the class of the element its compound tests", async () => {
	const {dom, terminal, document} = await mount(
		"a:not([class]) { color: red }" +
			".base :where(a:not([class*=\"prc-\"])) { color: blue }",
		"<main id=m class=base><p id=p><a id=a href=#>link <b>b</b></a></p></main>",
	);
	const main = document.getElementById("m")!;
	expect(await restyled(dom, document, () => main.classList.add("unused")))
		.toEqual(["m"]);
	await expectAsFresh(dom, terminal, document);
	const a = document.getElementById("a")!;
	for (const value of ["prc-x", "other", "", "x prc-y"]) {
		a.className = value;
		await expectAsFresh(dom, terminal, document);
	}
	a.removeAttribute("class");
	await expectAsFresh(dom, terminal, document);
	main.className = "";
	await expectAsFresh(dom, terminal, document);
	main.className = "base";
	await expectAsFresh(dom, terminal, document);
	dom.dispose();
});
