/**
 * A :has() anchor restyles for a change under it only where an answer
 * it was given changes. Each answer a rule is given must be kept
 * however it was asked: while styling, while judging a class change,
 * and while finding what a rule added later styles. Every page must
 * style as one built with the change does.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

function read(dom: TermDOM): string {
	return [...dom.document.body.querySelectorAll("*")]
		.map((element) => {
			const style = dom.window.getComputedStyle(element);
			const after = dom.window.getComputedStyle(element, "::after");
			return `${style.color}${style.fontWeight}${style.display}${after.content}`;
		})
		.join(" ");
}

async function mount(css: string, body: string): Promise<TermDOM> {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML = `<style>${css}</style>`;
	dom.document.body.innerHTML = body;
	await dom.attach();
	await nextFrame(dom);
	return dom;
}

async function expectAsWhole(dom: TermDOM, label: string): Promise<void> {
	const css = [...dom.document.styleSheets]
		.flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
		.join("\n");
	const whole = await mount(css, dom.document.body.innerHTML);
	expect({label, styles: read(dom)}).toEqual({label, styles: read(whole)});
	await whole.dispose();
}

type Step = (document: Document) => void;
const add = (parent: string, html: string): Step =>
	(document) =>
		document.querySelector(parent)!.insertAdjacentHTML("beforeend", html);
const remove = (selector: string): Step =>
	(document) => document.querySelector(selector)!.remove();
const toggle = (selector: string, name: string): Step => (document) => {
	document.querySelector(selector)!.classList.toggle(name);
};
const insert = (rule: string): Step => (document) => {
	const sheet = document.styleSheets[0];
	sheet.insertRule(rule, sheet.cssRules.length);
};
const text = (selector: string, value: string): Step => (document) => {
	document.querySelector(selector)!.textContent = value;
};

const RED = "color: rgb(255, 0, 0)";
const CASES: Array<[string, string, string, Step[]]> = [
	[
		"a class judged without the :has(), then what it asks for",
		`.x:has(.b) { ${RED} }`,
		"<div id=t><p>p</p></div>",
		[
			toggle("#t", "x"),
			add("#t p", "<i class=b>b</i>"),
			remove(".b"),
			toggle("#t", "x"),
			add("#t", "<i class=b>b</i>"),
			toggle("#t", "x"),
		],
	],
	[
		"a rule added after the page, then what it asks for",
		"p { margin: 0 }",
		"<div id=t class=x><p>p</p></div><div class=x><i class=b>b</i></div>",
		[
			insert(`.x:has(.b) { ${RED} }`),
			add("#t p", "<i class=b>b</i>"),
			remove("#t .b"),
			insert(".x:not(:has(.c)) p { font-weight: bold }"),
			add("#t", "<u class=c>c</u>"),
			remove(".c"),
		],
	],
	[
		"a negated :has()",
		`div:not(:has(.b)) { ${RED} }`,
		"<div id=t><p>p</p></div>",
		[
			add("#t p", "<i class=b>b</i>"),
			remove(".b"),
			add("#t", "<i class=b>b</i>"),
		],
	],
	[
		"a :has() in an :is() above the subject",
		`:is(.a:has(.b), .c) span { ${RED} }`,
		"<div id=t class=a><p><span>s</span></p></div>",
		[
			add("#t p", "<i class=b>b</i>"),
			toggle("#t", "a"),
			toggle("#t", "c"),
			remove(".b"),
			toggle("#t", "a"),
			toggle("#t", "c"),
		],
	],
	[
		"a :has() before a sibling combinator",
		`a:has(~ .d) + i { ${RED} } a:has(+ .e)::after { content: "!" }`,
		"<p id=t><a>a</a><i>i</i></p>",
		[
			add("#t", "<b class=d>d</b>"),
			remove(".d"),
			add("#t", "<b class=e>e</b>"),
			remove("i"),
			remove(".e"),
		],
	],
	[
		"a name given or taken under the anchor, where the argument has a :not()",
		`#t:has(.b:not(.c)) p { ${RED} } #t:has(.d .e) { font-weight: bold }`,
		"<div id=t><p>p</p><div class=x><i class=\"b c\">b</i><u class=e>e</u></div></div>",
		[
			toggle(".b", "c"),
			toggle(".b", "c"),
			toggle(".x", "d"),
			toggle(".x", "d"),
			// The anchor and what is under it, between the same two frames.
			(document) => {
				toggle("#t", "y")(document);
				toggle(".b", "c")(document);
				toggle(".x", "d")(document);
			},
		],
	],
	[
		"a subject added after its anchor was styled",
		`.p:has(> .b) .deep { ${RED} }`,
		"<div id=t class=p><section id=s></section></div>",
		[
			add("#s", "<u class=deep>u</u>"),
			add("#t", "<i class=b>b</i>"),
			add("#s", "<u class=deep>v</u>"),
			remove(".b"),
			add("#s", "<i class=b>b</i>"),
		],
	],
	[
		"text and an attribute :has() reads",
		`div:has(p:empty) { ${RED} } div:has([data-k]) { font-weight: bold }`,
		"<div id=t><p id=p></p></div>",
		[
			text("#p", "x"),
			text("#p", ""),
			(document) => document.querySelector("#p")!.setAttribute("data-k", ""),
			(document) => document.querySelector("#p")!.removeAttribute("data-k"),
		],
	],
	[
		"an anchor shown again",
		`.h { display: none } div:has(.b) span { ${RED} }`,
		"<div id=t class=h><span>s</span></div>",
		[
			add("#t", "<i class=b>b</i>"),
			toggle("#t", "h"),
			remove(".b"),
			toggle("#t", "h"),
			add("#t", "<i class=b>b</i>"),
			toggle("#t", "h"),
		],
	],
	[
		"two anchors, one inside the other",
		`.o:has(.b) > .m { ${RED} } .m:has(> .b) { font-weight: bold }`,
		"<div id=t class=o><div id=m class=m><p id=p></p></div></div>",
		[
			add("#p", "<i class=b>b</i>"),
			add("#m", "<i class=b>c</i>"),
			remove("#p .b"),
			remove(".b"),
		],
	],
];

test("a :has() answer follows the document however the rule was first asked", async () => {
	for (const [label, css, body, steps] of CASES) {
		const dom = await mount(css, body);
		read(dom);
		for (const [index, step] of steps.entries()) {
			step(dom.document);
			await expectAsWhole(dom, `${label}, step ${index}`);
		}
		await dom.dispose();
	}
});

test("a change under anchors whose answers stay restyles none of them", async () => {
	const dom = await mount(
		`.a:has(.b) { ${RED} } section:has(> .c) p { font-weight: bold } ` +
			"div:has(+ .d) { color: blue }",
		"<div class=a><section><div id=t><p>p</p></div></section></div>",
	);
	const elements = [...dom.document.body.querySelectorAll("*")];
	const keys = elements.map((element) => getStyleKey(element));
	dom.document.getElementById("t")!.append(dom.document.createElement("u"));
	await nextFrame(dom);
	dom.document.querySelector("p")!.textContent = "q";
	await nextFrame(dom);
	expect(
		elements
			.filter((element, index) => getStyleKey(element) !== keys[index])
			.map((element) => element.id || element.localName),
	).toEqual([]);
	await dom.dispose();
});

test("answers are kept where rules go without the page restyling", async () => {
	const css = `ul:has(.x) li { ${RED} }`;
	const dom = await mount(
		css,
		"<div id=h></div><ul><li>a</li><li id=t>b</li></ul>",
	);
	const host = dom.document.getElementById("h")!;
	host.attachShadow({mode: "open"}).innerHTML =
		"<style>p { color: blue }</style><p>s</p>";
	await nextFrame(dom);
	read(dom);
	host.remove();
	await nextFrame(dom);
	dom.document.getElementById("t")!.classList.add("x");
	await expectAsWhole(dom, "after a shadow host is removed");
	await dom.dispose();
});

test("an argument reaching above any anchor forgets only the answers under the change", async () => {
	const dom = await mount(
		`:has(:is(.dark .x)) > b { ${RED} } ul:has(.y) li { ${RED} }`,
		"<ul><li>a</li><li id=t>b</li></ul>",
	);
	read(dom);
	dom.document.getElementById("t")!.classList.add("y");
	await expectAsWhole(dom, "a class on one item");
	dom.document.getElementById("t")!.classList.remove("y");
	await expectAsWhole(dom, "the class taken off");
	await dom.dispose();
});

test("an answer given while a state change restyles its element is not the one before it", async () => {
	const rules = [
		`ul:has(li:focus) li { ${RED} } li { list-style-position: inside }`,
		`ul:has(:checked) li { ${RED} } li { list-style-position: inside }`,
	];
	for (const css of rules) {
		const dom = await mount(
			css,
			"<ul><li>a</li><li tabindex=0 id=t><input type=checkbox id=c></li><li>c</li></ul>",
		);
		const colors = () =>
			[...dom.document.querySelectorAll("li")].map(
				(item) => dom.window.getComputedStyle(item).color,
			);
		const target = dom.document.getElementById("t")!;
		const box = dom.document.getElementById("c") as HTMLInputElement;
		const plain = colors();
		expect(new Set(plain).size).toBe(1);
		target.focus();
		box.checked = true;
		await nextFrame(dom);
		const red = colors();
		expect({css, red}).toEqual({css, red: Array(3).fill("rgb(255, 0, 0)")});
		target.blur();
		box.checked = false;
		await nextFrame(dom);
		expect({css, colors: colors()}).toEqual({css, colors: plain});
		await dom.dispose();
	}
});
