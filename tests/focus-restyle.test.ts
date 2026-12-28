/**
 * A focus, hover, active or other state change, or an attribute change,
 * restyles what a rule testing it can reach, and no more. Every style and every screen after one must be
 * what a document built fresh in the same state gives.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.ts";

const PROPERTIES = ["color", "font-weight", "padding-left", "display"];

type Build = (document: Document) => void;

function allElements(document: Document): Element[] {
	const found: Element[] = [];
	const visit = (root: Document | ShadowRoot): void => {
		for (const element of root.querySelectorAll("*")) {
			found.push(element);
			if (element.shadowRoot) {
				visit(element.shadowRoot);
			}
		}
	};
	visit(document);
	return found;
}

function describe(dom: TermDOM): string[] {
	const document = dom.document as unknown as Document;
	return allElements(document).map((element, index) => {
		const style = dom.window.getComputedStyle(element);
		const own = PROPERTIES.map((name) => style.getPropertyValue(name));
		const after = dom.window.getComputedStyle(element, "::before").content;
		const states = [":hover", ":active", ":focus"]
			.filter((state) => element.matches(state)).join("");
		return `${index} ${element.localName}#${element.id}${states} ${
			own.join(" ")
		} ${after}`;
	});
}

function create(build: Build): {
	dom: TermDOM;
	terminal: MockProcess;
	document: Document;
} {
	const terminal = new MockProcess({cols: 40, rows: 16});
	const dom = new TermDOM({transport: terminal.transport});
	const document = dom.document as unknown as Document;
	build(document);
	return {dom, terminal, document};
}

async function mount(
	build: Build,
): Promise<{dom: TermDOM; terminal: MockProcess; document: Document}> {
	const mounted = create(build);
	mounted.dom.attach();
	await nextFrame(mounted.dom);
	return mounted;
}

function find(document: Document, path: string[]): HTMLElement {
	let root: Document | ShadowRoot = document;
	let element: HTMLElement | null = null;
	for (const id of path) {
		element = root.getElementById(id) as HTMLElement | null;
		root = element?.shadowRoot ?? root;
	}
	return element!;
}

// Focused before the first frame, so no style was resolved in another state.
async function expectAsFreshFocus(
	mounted: {dom: TermDOM; terminal: MockProcess},
	build: Build,
	focused: string[] | null,
): Promise<void> {
	await nextFrame(mounted.dom);
	const fresh = create(build);
	if (focused !== null) {
		find(fresh.document, focused).focus();
	}
	fresh.dom.attach();
	await nextFrame(fresh.dom);
	expect(describe(mounted.dom)).toEqual(describe(fresh.dom));
	expect(mounted.terminal.getScreenContents())
		.toBe(fresh.terminal.getScreenContents());
	fresh.dom.dispose();
}

function html(css: string, body: string): Build {
	return (document) => {
		document.head.innerHTML = `<style>${css}</style>`;
		document.body.innerHTML = body;
	};
}

async function walkFocus(
	build: Build,
	steps: Array<string[] | null>,
): Promise<void> {
	const mounted = await mount(build);
	let current: HTMLElement | null = null;
	for (const step of steps) {
		if (step === null) {
			current?.blur();
			current = null;
		} else {
			current = find(mounted.document, step);
			current.focus();
		}
		await expectAsFreshFocus(mounted, build, step);
	}
	mounted.dom.dispose();
}

const FORM =
	"<div class=e id=e><div class=row id=row1>" +
	"<button class=r id=r1>one</button><span class=icon id=i1>i</span>" +
	"<span class=after id=a1><i>a</i></span></div>" +
	"<div class=row id=row2><button class=r id=r2>two</button>" +
	"<span class=icon id=i2>i</span><span class=after id=a2><i>a</i></span></div></div>" +
	"<button class=r id=r3>three</button><span class=icon id=i3>i</span>";

test(":focus on the element itself, under :not() with a combinator", async () => {
	await walkFocus(
		html(
			".r:focus:not(.e .r:active) { color: rgb(255, 0, 0) }" +
				".r:focus:not(.e .r:active) + .icon { font-weight: bold }",
			FORM,
		),
		[["r1"], ["r2"], ["r3"], null, ["r1"]],
	);
});

test(":focus-visible, and :not(:focus)", async () => {
	await walkFocus(
		html(
			".r:focus-visible:not(.z *) { padding-left: 2px }" +
				".r:not(:focus) { color: rgb(0, 0, 255) }" +
				".row:not(:has(.r:focus)) .icon::before { content: 'x' }",
			FORM,
		),
		[["r1"], ["r2"], null, ["r3"]],
	);
});

test(":focus-within on the ancestors, and on a parent named in an argument", async () => {
	await walkFocus(
		html(
			".row:focus-within .icon { color: rgb(255, 0, 0) }" +
				".row:focus-within:not(.z .row) { padding-left: 1px }" +
				".r:not(:focus-within > .r) { font-weight: bold }" +
				".icon:is(.row:focus-within > *) { color: rgb(0, 255, 0) }",
			FORM,
		),
		[["r1"], ["r2"], ["r3"], null, ["r2"]],
	);
});

test(":has(:focus) restyles its anchors", async () => {
	await walkFocus(
		html(
			".row:has(:focus) .after { color: rgb(255, 0, 0) }" +
				".e:has(.r:focus) > .row:not(:has(:focus)) { padding-left: 3px }",
			FORM,
		),
		[["r1"], ["r2"], null, ["r3"], ["r1"]],
	);
});

test(":has(+ :focus-within) on the sibling before an ancestor", async () => {
	await walkFocus(
		html(".row:has(+ .row:focus-within) { font-weight: bold }", FORM),
		[["r2"], ["r3"], ["r2"], ["r1"], null],
	);
});

test(":has() whose argument reaches above its anchor", async () => {
	await walkFocus(
		html(
			".after:has(:is(.row:focus-within i)) { color: rgb(255, 0, 0) }",
			FORM,
		),
		[["r1"], ["r2"], null],
	);
});

test("sibling combinators after a focused element", async () => {
	await walkFocus(
		html(
			".r:focus ~ .after { color: rgb(255, 0, 0) }" +
				".icon:is(.r:focus + *) { font-weight: bold }" +
				".after:is(.e .r:focus ~ .after) { padding-left: 2px }",
			FORM,
		),
		[["r1"], ["r2"], ["r3"], null],
	);
});

test("an `of S` list a focus enters or leaves renumbers later siblings", async () => {
	await walkFocus(
		html(
			"p:nth-child(1 of .g p:not(:focus)) { color: rgb(255, 0, 0) }",
			"<div class=g><p tabindex=0 id=p1>1</p><p tabindex=0 id=p2>2</p>" +
				"<p id=p3>3</p></div>",
		),
		[["p1"], ["p2"], null],
	);
});

test("an `of S` list counted before a focus counts again after it", async () => {
	const build = html(
		"p:nth-child(1 of .g p:not(:focus)) { color: rgb(255, 0, 0) }",
		"<div class=g><p tabindex=0 id=p1>1</p><p tabindex=0 id=p2>2</p></div>",
	);
	const {dom, document} = create(build);
	const p1 = document.getElementById("p1") as HTMLElement;
	const window = dom.window as unknown as Window;
	expect(window.getComputedStyle(p1).color).toBe("rgb(255, 0, 0)");
	p1.focus();
	expect(window.getComputedStyle(p1).color).not.toBe("rgb(255, 0, 0)");
	dom.dispose();
});

function buildShadow(document: Document): void {
	document.head.innerHTML =
		"<style>x-card:focus-within { padding-left: 2px }" +
		" x-card:focus-within + p { color: rgb(255, 0, 0) }</style>";
	document.body.innerHTML =
		"<x-card id=c1></x-card><p id=after>after</p>" +
		"<x-card id=c2></x-card><button id=light>light</button>";
	for (const id of ["c1", "c2"]) {
		const host = document.getElementById(id)!;
		const shadow = host.attachShadow({mode: "open"});
		shadow.innerHTML =
			"<style>" +
			".b:focus { color: rgb(255, 0, 0) }" +
			" .b:focus:not(.w .b:active) + .lab { font-weight: bold }" +
			" :host(:focus-within) .lab { color: rgb(0, 0, 255) }" +
			" .w:focus-within .lab::before { content: '>' }" +
			"</style><div class=w id=w><span tabindex=0 class=b id=b1>b1</span>" +
			"<span class=lab id=l1>l</span><span tabindex=0 class=b id=b2>b2</span>" +
			"<span class=lab id=l2>l</span></div>";
	}
}

test("focus moving between elements in shadow trees", async () => {
	await walkFocus(buildShadow, [
		["c1", "b1"],
		["c1", "b2"],
		["c2", "b1"],
		["light"],
		["c2", "b2"],
		null,
	]);
});

function motion(col: number, row: number): string {
	return `\x1b[<35;${col};${row}M`;
}

async function send(terminal: MockProcess, data: string): Promise<void> {
	(terminal.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
		"data",
		Buffer.from(data),
	);
	await inputDispatched();
}

const ROWS =
	"<div class=e id=e><div class=row id=row1><span class=r id=r1>one</span>" +
	"<span class=icon id=i1>i</span></div>" +
	"<div class=row id=row2><span class=r id=r2>two</span>" +
	"<span class=icon id=i2>i</span></div></div>" +
	"<div class=row id=row3><span class=r id=r3>three</span>" +
	"<span class=icon id=i3>i</span></div>";

const POINTER_LAYOUT =
	".row { display: block } .r { display: inline-block; width: 7px }";

// The pointer is taken straight to its last place in a fresh document.
async function expectAsFreshPointer(
	mounted: {dom: TermDOM; terminal: MockProcess},
	css: string,
	events: string,
): Promise<void> {
	await nextFrame(mounted.dom);
	const fresh = await mount(html(css, ROWS));
	await send(fresh.terminal, events);
	await nextFrame(fresh.dom);
	expect(describe(mounted.dom)).toEqual(describe(fresh.dom));
	expect(mounted.terminal.getScreenContents())
		.toBe(fresh.terminal.getScreenContents());
	fresh.dom.dispose();
}

async function walkPointer(css: string): Promise<void> {
	const mounted = await mount(html(css, ROWS));
	const {terminal, dom} = mounted;
	for (const row of [1, 2, 3, 1]) {
		await send(terminal, motion(2, row));
		await expectAsFreshPointer(mounted, css, motion(2, row));
	}
	const press = motion(2, 1) + "\x1b[<0;2;1M";
	await send(terminal, "\x1b[<0;2;1M");
	await expectAsFreshPointer(mounted, css, press);
	await send(terminal, "\x1b[<32;2;2M");
	await expectAsFreshPointer(mounted, css, press + "\x1b[<32;2;2M");
	await send(terminal, "\x1b[<0;2;2m");
	await expectAsFreshPointer(mounted, css, press + "\x1b[<32;2;2M\x1b[<0;2;2m");
	dom.dispose();
}

test("hover and active moving between rows", async () => {
	await walkPointer(
		POINTER_LAYOUT +
			".r:hover:not(.e .r:active) + .icon { color: rgb(255, 0, 0) }" +
			".r:active:not(.z .r:hover) ~ .icon { font-weight: bold }" +
			".icon:is(.row:hover > *) { padding-left: 1px }" +
			".r:not(:active) { color: rgb(0, 0, 255) }",
	);
});

test(":has(:hover) and :has(:active) follow the pointer", async () => {
	await walkPointer(
		POINTER_LAYOUT +
			".row:has(.r:hover) .icon::before { content: 'h' }" +
			".row:has(+ .row:hover) { font-weight: bold }" +
			".row:has(:active) .icon { color: rgb(255, 0, 0) }",
	);
});

// The ids, or names, of the elements a change gave a new style.
function restyleRecorder(
	dom: TermDOM,
): (change: () => void) => Promise<string[]> {
	const elements = allElements(dom.document as unknown as Document);
	return async (change) => {
		const keys = elements.map((element) => getStyleKey(element));
		change();
		await nextFrame(dom);
		return elements
			.filter((element, index) => getStyleKey(element) !== keys[index])
			.map((element) => element.id || element.localName);
	};
}

test("a focus move restyles the two chains, not the document", async () => {
	const items = Array.from({length: 60}, (_, i) =>
		`<div class=item id=item${i}><button class=r id=r${i}>${i}</button>` +
			"<span class=icon>i</span></div>",
	).join("");
	const {dom, document} = await mount(
		html(
			".r:focus:not(.e .r:active) + .icon { color: rgb(255, 0, 0) }" +
				".r:active:not(.e .r:focus) + .icon { font-weight: bold }" +
				".item:has(.r:focus-within + .icon) .icon { padding-left: 1px }",
			`<main id=main>${items}</main>`,
		),
	);
	const restyled = restyleRecorder(dom);
	const first = document.getElementById("r10")!;
	const second = document.getElementById("r40")!;
	const chain = ["html", "body", "main"];
	expect(await restyled(() => first.focus()))
		.toEqual([...chain, "item10", "r10", "span"]);
	expect(await restyled(() => second.focus()))
		.toEqual([...chain, "item10", "r10", "span", "item40", "r40", "span"]);
	expect(await restyled(() => second.blur()))
		.toEqual([...chain, "item40", "r40", "span"]);
	dom.dispose();
});

// Nesting writes `.list button { &:focus {} }` as `:is(.list button):focus`,
// whose element must still be a button.
const NESTED_CSS =
	".list button { &:focus { color: rgb(255, 0, 0) } }" +
	".list .row { &:focus-within { font-weight: bold } }" +
	":where(.list .row):hover .icon { padding-left: 1px }" +
	":is(.list .r, .other span):focus { padding-left: 2px }";

test("a state on a nested rule's element, as :is() writes it", async () => {
	await walkFocus(html(NESTED_CSS, `<div class=list>${FORM}</div>`), [
		["r1"],
		["r2"],
		["r3"],
		null,
	]);
	await walkFocus(
		html(
			NESTED_CSS,
			"<div class=other><span tabindex=0 id=s1>s</span>" +
				"<span tabindex=0 id=s2>t</span></div>",
		),
		[["s1"], ["s2"], null],
	);
});

test("an :is() of alternatives requires none of their keys", async () => {
	const {dom, document} = await mount(
		html(
			NESTED_CSS,
			"<div class=other><span tabindex=0 id=s1>s</span></div>" +
				"<div class=list><span class=r tabindex=0 id=s2>t</span></div>",
		),
	);
	for (const id of ["s1", "s2"]) {
		const element = document.getElementById(id)!;
		element.focus();
		await nextFrame(dom);
		expect(dom.window.getComputedStyle(element).paddingLeft).toBe("2px");
	}
	dom.dispose();
});

test("a focus move under a nested rule restyles the chains", async () => {
	const items = Array.from({length: 40}, (_, i) =>
		`<div class=row id=row${i}><button class=r id=r${i}>${i}</button>` +
			"<span class=icon>i</span></div>",
	).join("");
	const {dom, document} = await mount(
		html(NESTED_CSS, `<main class=list id=main>${items}</main>`),
	);
	const restyled = restyleRecorder(dom);
	const chain = ["html", "body", "main"];
	expect(await restyled(() => document.getElementById("r5")!.focus()))
		.toEqual([...chain, "row5", "r5", "span"]);
	expect(await restyled(() => document.getElementById("r5")!.blur()))
		.toEqual([...chain, "row5", "r5", "span"]);
	dom.dispose();
});

type Change = (document: Document) => void;

// Each change made in turn, and compared with a fresh document given every
// change so far before its first frame.
async function walkChanges(build: Build, changes: Change[]): Promise<void> {
	const mounted = await mount(build);
	for (let index = 0; index < changes.length; index++) {
		changes[index](mounted.document);
		await nextFrame(mounted.dom);
		const fresh = create(build);
		for (const change of changes.slice(0, index + 1)) {
			change(fresh.document);
		}
		fresh.dom.attach();
		await nextFrame(fresh.dom);
		expect(describe(mounted.dom)).toEqual(describe(fresh.dom));
		expect(mounted.terminal.getScreenContents())
			.toBe(fresh.terminal.getScreenContents());
		fresh.dom.dispose();
	}
	mounted.dom.dispose();
}

const CHECKS =
	"<div class=p id=p><div class=m id=m1><input type=checkbox id=c1>" +
	"<span class=l id=l1>l</span></div>" +
	"<div class=m id=m2><input type=checkbox id=c2><span class=l id=l2>l</span>" +
	"</div></div><div class=m id=m3><input type=checkbox id=c3>" +
	"<span class=l id=l3>l</span></div>";

function check(id: string, value: boolean): Change {
	return (document) => {
		(document.getElementById(id) as HTMLInputElement).checked = value;
	};
}

function attribute(id: string, name: string, value: string | null): Change {
	return (document) => {
		const element = document.getElementById(id)!;
		if (value === null) {
			element.removeAttribute(name);
		} else {
			element.setAttribute(name, value);
		}
	};
}

test(":has(:checked) restyles the anchors a checkbox is under", async () => {
	await walkChanges(
		html(
			".m:has(:checked) .l { color: rgb(255, 0, 0) }" +
				".m:has(+ .m :checked) { padding-left: 1px }" +
				".m:has(:checked) + .m .l::before { content: '>' }",
			CHECKS,
		),
		[
			check("c1", true),
			check("c2", true),
			check("c1", false),
			check("c3", true),
			check("c2", false),
		],
	);
});

test(":has() whose argument reaches above it, for attribute and state changes", async () => {
	await walkChanges(
		html(
			".m:has(:is(.on :checked)) .l { color: rgb(255, 0, 0) }" +
				".m:has(:is([data-on] .l)) { padding-left: 2px }",
			CHECKS,
		),
		[
			check("c1", true),
			attribute("p", "class", "p on"),
			attribute("m3", "data-on", ""),
			check("c3", true),
			attribute("p", "class", "p"),
			check("c1", false),
			attribute("m3", "data-on", null),
		],
	);
});

const SIBLINGS =
	"<div class=q id=q><p id=p>p</p><span class=c id=c1>c</span>" +
	"<a id=a>a</a><span class=c id=c2>c</span>" +
	"<span id=r>r</span><span class=c id=c3>c</span></div>";

const SIBLING_CHANGES = [
	attribute("p", "lang", "fr"),
	attribute("a", "href", "#x"),
	attribute("r", "class", "r"),
	attribute("p", "lang", "en"),
	attribute("a", "href", null),
	attribute("q", "class", ""),
	attribute("q", "class", "q"),
];

// Each rule alone, so no other makes every attribute a key.
test("an attribute a sibling anchor's pseudo-class reads", async () => {
	for (
		const css of [
			"p:lang(fr) + .c { color: rgb(255, 0, 0) }",
			"a:any-link ~ .c { font-weight: bold }",
			":is(.q .r) + .c { padding-left: 1px }",
		]
	) {
		await walkChanges(html(css, SIBLINGS), SIBLING_CHANGES);
	}
});

test(":has(:defined) restyles the anchors over a custom element", async () => {
	await walkChanges(
		html(
			".m:has(x-el:defined) .l { color: rgb(255, 0, 0) }",
			"<div class=m id=m1><x-el id=x>x</x-el><span class=l>l</span></div>" +
				"<div class=m id=m2><span class=l>l</span></div>",
		),
		[
			(document) => {
				const window = document.defaultView!;
				window.customElements.define(
					"x-el",
					class extends window.HTMLElement {},
				);
			},
		],
	);
});

test("state and attribute changes restyle what they reach", async () => {
	const rows = Array.from({length: 40}, (_, i) =>
		`<div class=m id=m${i}><input type=checkbox id=c${i}>` +
			"<span class=l>l</span><input placeholder=x></div>",
	).join("");
	const {dom, document} = await mount(
		html(
			".m:has(:checked) .l { color: rgb(255, 0, 0) }" +
				".m:has(:is(.on :checked)) { padding-left: 1px }" +
				":placeholder-shown ~ .l { font-weight: bold }",
			`<main id=main>${rows}</main>`,
		),
	);
	const restyled = restyleRecorder(dom);
	const box = document.getElementById("c7") as HTMLInputElement;
	expect(
		await restyled(() => {
			box.checked = true;
		}),
	).toEqual(["m7", "c7", "span"]);
	await restyled(() => document.body.setAttribute("data-x", "1"));
	expect(await restyled(() => document.body.setAttribute("data-x", "2")))
		.toEqual(["body"]);
	expect(await restyled(() => document.getElementById("m3")!.dataset.y = "1"))
		.toEqual([]);
	dom.dispose();
});

test("a changed :has() answer restyles only what its rules could match", async () => {
	const cells = "<tr><th>h</th><td>a<i>b</i></td></tr>".repeat(5);
	const {dom, document} = await mount(
		html(
			".js .box:not(.made):has(.toggle) th { padding-left: 2px }" +
				".other .box:has(.toggle) td { padding-left: 2px }" +
				".box td { color: rgb(0, 0, 255) }",
			`<table class=box id=box><tbody id=rows>${cells}</tbody></table>`,
		),
	);
	document.documentElement.className = "js";
	const restyled = restyleRecorder(dom);
	const toggle = document.createElement("b");
	toggle.className = "toggle";
	const names = await restyled(() => {
		document.querySelector("th")!.append(toggle);
	});
	expect(names.filter((name) => name === "th").length).toBe(5);
	expect(names).not.toContain("td");
	expect(names).not.toContain("i");
	const window = document.defaultView!;
	expect(window.getComputedStyle(document.querySelector("th")!).paddingLeft)
		.toBe("2px");
	toggle.remove();
	expect(window.getComputedStyle(document.querySelector("th")!).paddingLeft)
		.toBe("1px");
	dom.dispose();
});

test("hiding an element does not match what is in it again", async () => {
	const {dom, document} = await mount(
		html(
			".fold [hidden='until-found'] { display: block; height: 0 }" +
				"[lang=x] { color: rgb(255, 0, 0) } [data-k] .in { color: blue }",
			"<div class=fold><div id=box><p id=p><b id=b class=in>x</b></p></div></div>",
		),
	);
	const restyled = restyleRecorder(dom);
	const box = document.getElementById("box")!;
	expect(await restyled(() => box.setAttribute("hidden", "until-found")))
		.toEqual(["box"]);
	expect(await restyled(() => box.setAttribute("hidden", "")))
		.toEqual(["box"]);
	expect(await restyled(() => box.removeAttribute("hidden")))
		.toEqual(["box"]);
	expect(await restyled(() => box.setAttribute("lang", "x")))
		.toEqual(["box", "p", "b"]);
	expect(await restyled(() => box.setAttribute("data-k", "")))
		.toContain("b");
	dom.dispose();
});

// A :focus rule naming no keys that sets an inherited property, as
// CodeMirror's `.cm-content :focus { caret-color }`, reaches the focused
// element's subtree. The ancestors change only :focus-within, and the body
// standing in for no focus matches no :focus to lose.
const KEYLESS_CSS =
	":focus { caret-color: rgb(255, 0, 0) }" +
	":focus-within > .lab { font-weight: bold }" +
	"x-card:focus .lab { color: rgb(0, 0, 255) }";

function buildKeyless(document: Document): void {
	document.head.innerHTML = `<style>${KEYLESS_CSS}</style>`;
	document.body.innerHTML =
		"<main id=main><div id=row><a href=#x id=a>a<i>i</i></a>" +
		"<span class=lab id=lab>l</span></div><a href=#y id=b>b</a>" +
		"<x-card id=c><span class=lab id=lc>l</span></x-card></main>";
	const shadow = document.getElementById("c")!.attachShadow({mode: "open"});
	shadow.innerHTML =
		"<style>:host(:focus) .in { color: rgb(255, 0, 0) }</style>" +
		"<span tabindex=0 id=s class=in>s</span><slot></slot>";
}

test("a keyless :focus rule follows the focus without the document", async () => {
	await walkFocus(buildKeyless, [["a"], ["c", "s"], ["b"], null, ["c", "s"]]);
});

test("a keyless :focus rule restyles the focused subtree, not each ancestor's", async () => {
	const {dom, document, terminal} = await mount(buildKeyless);
	const restyled = restyleRecorder(dom);
	const chain = ["html", "body", "main"];
	expect(await restyled(() => document.getElementById("a")!.focus()))
		.toEqual([...chain, "row", "a", "i", "lab", "lc"]);
	expect(await restyled(() => document.getElementById("b")!.focus()))
		.toEqual([...chain, "row", "a", "i", "lab", "b", "lc"]);
	expect(await restyled(() => document.getElementById("b")!.blur()))
		.toEqual([...chain, "lab", "b", "lc"]);
	// A press and the terminal's focus report, with nothing focused.
	expect(
		await restyled(() => {
			void send(terminal, "\x1b[<0;30;8M\x1b[<0;30;8m");
		}),
	).toEqual(["html", "body"]);
	expect(
		await restyled(() => {
			(terminal.stdin as unknown as {simulateResponse(data: string): void})
				.simulateResponse("\x1b[O");
		}),
	).toEqual([]);
	dom.dispose();
});

test(":focus-within above a subject restyles what the subject passes on", async () => {
	const row = (n: number): string =>
		`<div class=row id=row${n}><button id=r${n}>x</button>` +
		`<span class=lab id=lab${n}><i id=li${n}>i</i></span>` +
		`<div class=box id=box${n}><span id=bs${n}>s</span></div></div>`;
	await walkFocus(
		html(
			".row:focus-within > .lab { color: rgb(255, 0, 0) }" +
				".row:focus-within > .box { display: flex }",
			row(1) + row(2),
		),
		[["r1"], ["r2"], null],
	);
});

test("a state tested beside more ways than are kept restyles what it reaches", async () => {
	const ways = Array.from({length: 33}, (_, n) => `.p .k${n}`).join(", ");
	await walkFocus(
		html(
			`:is(${ways}):focus .e { color: rgb(255, 0, 0) }` +
				`:is(${ways}):focus + .f { font-weight: bold }`,
			"<div class=p><div class=k1 tabindex=0 id=a><b class=e>e</b></div>" +
				"<b class=f>f</b></div><button id=b>b</button>",
		),
		[["a"], ["b"], ["a"], null],
	);
});

// Restyling `outer` makes the style of the .d under it again.
function rebuildsInner(outer: string, inner: string): string {
	return `${outer} .d { padding-left: 1px } ${inner} { color: rgb(255, 0, 0) }` +
		`.d::before { content: "x" } ${outer} .d::before { content: "y" }`;
}

test("an element restyled before its own turn in a focus move passes its color on", async () => {
	await walkFocus(
		html(
			rebuildsInner(".a:focus-within", ".d:focus-within"),
			"<div class=a><div class=d><button id=a>a</button>" +
				"<p><b>x</b></p></div></div><button id=b>b</button>",
		),
		[["a"], ["b"], ["a"], null],
	);
});

test("an element restyled before its own turn in a validity or target change passes its color on", async () => {
	const {dom, document} = await mount(
		html(
			rebuildsInner(".a:invalid", ".d:invalid") +
				".t:not(:target) .u { padding-left: 1px }" +
				".t:not(:target) .u::before { content: \"y\" }" +
				".u::before { content: \"x\" } .u:target { color: rgb(255, 0, 0) }",
			"<fieldset class=a><form class=d><input id=i required value=v><p><b id=g>x</b></p>" +
				"</form></fieldset><div class=t id=t><div class=u id=u>" +
				"<p><b id=h>x</b></p></div></div>",
		),
	);
	const color = (id: string): string =>
		dom.window.getComputedStyle(document.getElementById(id)!).color;
	const before = color("g");
	const input = document.getElementById("i") as HTMLInputElement;
	input.value = "";
	expect(color("g")).toBe("rgb(255, 0, 0)");
	input.value = "v";
	expect(color("g")).toBe(before);
	dom.window.location.hash = "#t";
	await nextFrame(dom);
	expect(color("h")).toBe(before);
	dom.window.location.hash = "#u";
	await nextFrame(dom);
	expect(color("h")).toBe("rgb(255, 0, 0)");
	dom.dispose();
});

test("a :has() anchor restyled before its own turn in a focus move passes its color on", async () => {
	await walkFocus(
		html(
			rebuildsInner(".a:focus-within", ".d:has(:focus)"),
			"<div class=a><button id=a>a</button><div class=d><i><button id=c>c</button></i>" +
				"<p><b>x</b></p></div></div><button id=b>b</button>",
		),
		[["c"], ["b"], ["a"], ["c"], null],
	);
});
