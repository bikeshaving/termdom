/**
 * A focus, hover or active change restyles what a rule testing that state
 * can reach, and no more. Every style and every screen after one must be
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
				".item:has(.r:focus-visible + .icon) .icon { padding-left: 1px }",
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
