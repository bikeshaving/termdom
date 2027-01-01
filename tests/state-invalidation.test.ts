/**
 * A pseudo-class that reads state no attribute records -- focus, hover,
 * checkedness, a definition, a custom state -- restyles what its rules
 * reach when that state changes: the element, what follows it through a
 * sibling combinator, and through :has() anything at all.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.js";

function send(proc: MockProcess, data: string): Promise<void> {
	(proc.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
		"data",
		Buffer.from(data),
	);
	return inputDispatched();
}

test("a :focus ~ rule follows the focus out and back", async () => {
	const proc = new MockProcess();
	const termdom = new TermDOM({
		transport: proc.transport,
		html:
			"<style>button:focus ~ span { color: rgb(255, 0, 0); }</style>" +
			"<div><button id=a>a</button><span>after a</span></div>" +
			"<div><button id=b>b</button><span>after b</span></div>",
	});
	await nextFrame(termdom);
	const {document, window} = termdom;
	const [first, second] = Array.from(document.querySelectorAll("span"));
	const color = (element: Element): string =>
		window.getComputedStyle(element).getPropertyValue("color");

	(document.getElementById("a") as HTMLButtonElement).focus();
	expect(color(first)).toBe("rgb(255, 0, 0)");
	(document.getElementById("b") as HTMLButtonElement).focus();
	expect(color(first)).toBe("rgb(255, 255, 255)");
	expect(color(second)).toBe("rgb(255, 0, 0)");
	(document.activeElement as HTMLElement).blur();
	expect(color(second)).toBe("rgb(255, 255, 255)");
	termdom.dispose();
});

test("a :hover + rule follows the pointer", async () => {
	const proc = new MockProcess();
	const termdom = new TermDOM({
		transport: proc.transport,
		html:
			"<style>div:hover + p { color: rgb(0, 0, 255); }</style>" +
			"<div>first</div><p>next</p><div>second</div>",
	});
	await nextFrame(termdom);
	const {document, window} = termdom;
	const next = document.querySelector("p")!;
	const color = (): string =>
		window.getComputedStyle(next).getPropertyValue("color");

	await send(proc, "\x1b[<35;2;1M");
	await nextFrame(termdom);
	expect(color()).toBe("rgb(0, 0, 255)");
	await send(proc, "\x1b[<35;2;3M");
	await nextFrame(termdom);
	expect(color()).toBe("rgb(255, 255, 255)");
	termdom.dispose();
});

function page(html: string): {termdom: TermDOM; color: (id: string) => string} {
	const termdom = new TermDOM({transport: new MockProcess().transport, html});
	const color = (id: string): string => termdom.window
		.getComputedStyle(termdom.document.getElementById(id)!)
		.getPropertyValue("color");
	return {termdom, color};
}

test("checking a box restyles what :checked reaches", () => {
	const {termdom, color} = page(
		"<style>" +
		"input:checked ~ span { color: rgb(255, 0, 0); }" +
		"section:has(input:checked) p { color: rgb(0, 0, 255); }" +
		"</style>" +
		"<input type=checkbox id=box><span id=after>a</span>" +
		"<section><p id=deep>p</p><input type=checkbox id=inner></section>",
	);
	const {document} = termdom;
	expect(color("after")).toBe("rgb(255, 255, 255)");
	(document.getElementById("box") as HTMLInputElement).checked = true;
	expect(color("after")).toBe("rgb(255, 0, 0)");
	(document.getElementById("inner") as HTMLInputElement).checked = true;
	expect(color("deep")).toBe("rgb(0, 0, 255)");
	(document.getElementById("inner") as HTMLInputElement).checked = false;
	expect(color("deep")).toBe("rgb(255, 255, 255)");
	termdom.dispose();
});

test("showing a popover restyles what :popover-open reaches", () => {
	const {termdom, color} = page(
		"<style>[popover]:popover-open + p { color: rgb(0, 0, 255); }</style>" +
		"<div popover id=pop>x</div><p id=next>p</p>",
	);
	(termdom.document.getElementById("pop") as HTMLElement).showPopover();
	expect(color("next")).toBe("rgb(0, 0, 255)");
	termdom.dispose();
});

test("defining an element restyles what :defined reaches", () => {
	const {termdom, color} = page(
		"<style>late-element:defined + p { color: rgb(0, 128, 0); }</style>" +
		"<late-element></late-element><p id=next>p</p>",
	);
	const {window} = termdom as any;
	expect(color("next")).toBe("rgb(255, 255, 255)");
	window.customElements.define(
		"late-element",
		class extends window.HTMLElement {},
	);
	expect(color("next")).toBe("rgb(0, 128, 0)");
	termdom.dispose();
});

test("a custom state restyles what :state() reaches", () => {
	const {termdom, color} = page(
		"<style>div:has(state-element:state(on)) p { color: rgb(255, 0, 0); }</style>" +
		"<div><state-element></state-element><p id=deep>p</p></div>",
	);
	const {window, document} = termdom as any;
	let internals: any;
	window.customElements.define(
		"state-element",
		class extends window.HTMLElement {
			constructor() {
				super();
				internals = this.attachInternals();
			}
		},
	);
	document.querySelector("state-element");
	internals.states.add("on");
	expect(color("deep")).toBe("rgb(255, 0, 0)");
	internals.states.delete("on");
	expect(color("deep")).toBe("rgb(255, 255, 255)");
	termdom.dispose();
});

test("everything restyling leaves room for what is added after", () => {
	const {termdom, color} = page(
		"<style>#subject:has(#dialog:open) { color: rgb(0, 128, 0); }</style>" +
		"<div id=subject>text<dialog id=dialog>d</dialog></div>",
	);
	const {document} = termdom;
	(document.getElementById("dialog") as HTMLDialogElement).show();
	expect(color("subject")).toBe("rgb(0, 128, 0)");
	// A button's shadow tree reports its state as it is built, which with
	// :has(:open) restyles everything in the middle of the insertion.
	const button = document.createElement("button");
	button.textContent = "late";
	document.body.appendChild(button);
	expect(button.getBoundingClientRect().height).toBeGreaterThan(0);
	termdom.dispose();
});

async function makeStyled(
	html: string,
): Promise<{
	proc: MockProcess;
	termdom: TermDOM;
	document: Document;
	color: (selector: string) => string;
	display: (selector: string) => string;
}> {
	const proc = new MockProcess({cols: 40, rows: 10});
	const termdom = new TermDOM({transport: proc.transport, html});
	await nextFrame(termdom);
	const {document, window} = termdom;
	const read = (selector: string, property: string): string =>
		window
			.getComputedStyle(document.querySelector(selector)!)
			.getPropertyValue(property);
	return {
		proc,
		termdom,
		document,
		color: (selector) => read(selector, "color"),
		display: (selector) => read(selector, "display"),
	};
}

test("a state tested above its subject restyles the element's descendants", async () => {
	const {proc, termdom, document, color} = await makeStyled(
		"<style>.row:hover .cell { color: rgb(255, 0, 0); }" +
			".box:focus-within .hint { color: rgb(0, 0, 255); }</style>" +
			"<div class=row><span class=cell>cell</span></div>" +
			"<div class=box><p class=hint>hint</p><input id=f></div>",
	);
	await send(proc, "\x1b[<35;2;1M");
	await nextFrame(termdom);
	expect(color(".cell")).toBe("rgb(255, 0, 0)");
	(document.getElementById("f") as HTMLInputElement).focus();
	expect(color(".hint")).toBe("rgb(0, 0, 255)");
	(document.getElementById("f") as HTMLInputElement).blur();
	expect(color(".hint")).toBe("rgb(255, 255, 255)");
	termdom.dispose();
});

test("a state rule's inherited value reaches the element's children", async () => {
	const {termdom, document, color} = await makeStyled(
		"<style>a[href]:focus { color: rgb(0, 128, 0); }</style>" +
			"<a href=#x id=link><b>bold</b></a>",
	);
	(document.getElementById("link") as HTMLElement).focus();
	expect(color("b")).toBe("rgb(0, 128, 0)");
	termdom.dispose();
});

test("a class tested above a subject restyles that subject, or all it inherits to", async () => {
	const {termdom, document, color, display} = await makeStyled(
		"<style>.cursor { display: none; }" +
			".on .cursor { display: block; }" +
			".lit .text { color: rgb(255, 0, 0); }" +
			".warm { color: rgb(255, 128, 0); }</style>" +
			"<div id=root><p><span class=cursor>|</span>" +
			"<span class=text>t</span><span class=plain>p</span></p></div>",
	);
	const root = document.getElementById("root")!;
	expect(display(".cursor")).toBe("none");
	root.classList.add("on");
	expect(display(".cursor")).toBe("block");
	root.classList.add("lit");
	expect(color(".text")).toBe("rgb(255, 0, 0)");
	expect(color(".plain")).toBe("rgb(255, 255, 255)");
	root.classList.add("warm");
	expect(color(".plain")).toBe("rgb(255, 128, 0)");
	root.classList.remove("on", "lit");
	expect(display(".cursor")).toBe("none");
	expect(color(".text")).toBe("rgb(255, 128, 0)");
	termdom.dispose();
});

test("a state tested on a shadow host restyles the host's shadow tree", async () => {
	const {termdom, document} =
		await makeStyled("<div id=host tabindex=0></div>");
	const host = document.getElementById("host")!;
	const shadow = host.attachShadow({mode: "open"});
	shadow.innerHTML =
		"<style>:host(:focus) .mark { color: rgb(255, 0, 0); }</style>" +
		"<span class=mark>m</span>";
	await nextFrame(termdom);
	const mark = shadow.querySelector(".mark")!;
	const color = (): string =>
		termdom.window.getComputedStyle(mark).getPropertyValue("color");
	expect(color()).toBe("rgb(255, 255, 255)");
	host.focus();
	expect(color()).toBe("rgb(255, 0, 0)");
	host.blur();
	expect(color()).toBe("rgb(255, 255, 255)");
	termdom.dispose();
});

test("a checkbox's state reaches only what its rules name", async () => {
	const {termdom, document, color} = await makeStyled(
		"<style>input:checked + label { color: rgb(255, 0, 0); }" +
			"input:checked ~ p .deep { color: rgb(0, 0, 255); }</style>" +
			"<input type=checkbox id=c><label for=c>label</label>" +
			"<p><span class=deep>deep</span></p>",
	);
	(document.getElementById("c") as HTMLInputElement).click();
	expect(color("label")).toBe("rgb(255, 0, 0)");
	expect(color(".deep")).toBe("rgb(0, 0, 255)");
	(document.getElementById("c") as HTMLInputElement).click();
	expect(color("label")).toBe("rgb(255, 255, 255)");
	expect(color(".deep")).toBe("rgb(255, 255, 255)");
	termdom.dispose();
});

test("a focused element a :focus rule hides loses the focus at the next frame", async () => {
	const {termdom, document, color} = await makeStyled(
		"<style>div:focus { display: none } div { color: rgb(0, 0, 0) }</style>" +
			"<div id=d tabindex=0>d</div>",
	);
	const blurs: string[] = [];
	const div = document.getElementById("d") as HTMLElement;
	div.addEventListener("blur", () => blurs.push("blur"));
	div.focus();
	await nextFrame(termdom);
	// HTML's focus fixup: no mutation made it unfocusable, the frame did.
	expect(document.activeElement).toBe(document.body);
	expect(blurs).toEqual(["blur"]);
	expect(color("#d")).toBe("rgb(0, 0, 0)");
	termdom.dispose();
});

test("removing the focused element restyles the ancestors it leaves", async () => {
	const {termdom, document, color} = await makeStyled(
		"<style>div:focus-within { color: rgb(255, 0, 0) }</style>" +
			"<div id=outer><div id=inner><button id=b tabindex=0>x</button></div></div>",
	);
	document.getElementById("b")!.focus();
	expect(color("#outer")).toBe("rgb(255, 0, 0)");
	document.getElementById("inner")!.remove();
	await nextFrame(termdom);
	expect(color("#outer")).toBe("rgb(255, 255, 255)");
	termdom.dispose();
});

test("removing the pressed element leaves :active with its parent, as a full restyle sees it", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document, window} = dom;
	document.head.innerHTML = "<style>#box:active { color: rgb(255, 0, 0) }</style>";
	document.body.innerHTML = "<div id=\"box\"><span id=\"inner\">press</span></div>";
	await nextFrame(dom);
	// A press with no release, so the button is still down.
	(terminal.stdin as any).emit("data", Buffer.from("\x1b[<0;2;1M"));
	await inputDispatched();
	await nextFrame(dom);
	const box = document.getElementById("box")!;
	expect(window.getComputedStyle(box).color).toBe("rgb(255, 0, 0)");

	document.getElementById("inner")!.remove();
	await nextFrame(dom);
	const incremental = window.getComputedStyle(box).color;
	document.head.append(document.createElement("style"));
	expect(window.getComputedStyle(box).color).toBe(incremental);
	expect(incremental).toBe("rgb(255, 0, 0)");
	dom.dispose();
});

test("a host's ::before and shadow tree follow the focus within that host alone", async () => {
	const {termdom, document} = await makeStyled(
		"<x-a id=a><button id=in>x</button></x-a><x-a id=b><button>y</button></x-a>",
	);
	for (const host of document.querySelectorAll("x-a")) {
		host.attachShadow({mode: "open"}).innerHTML =
			"<style>" +
			":host(:not(:focus-within))::before { content: '-'; color: rgb(1, 0, 0) }" +
			":host(:focus-within)::before { content: '+'; color: rgb(2, 0, 0) }" +
			":host(:focus-within) i { color: rgb(3, 0, 0) }</style><i>i</i><slot></slot>";
	}
	await nextFrame(termdom);
	const {window} = termdom;
	const read = (): string[] =>
		[...document.querySelectorAll("x-a")].map((host) => {
			const {content, color} = window.getComputedStyle(host, "::before");
			const inner = host.shadowRoot!.querySelector("i")!;
			return `${content} ${color} ${window.getComputedStyle(inner).color}`;
		});
	const away = "\"-\" rgb(1, 0, 0) rgb(255, 255, 255)";
	expect(read()).toEqual([away, away]);
	document.getElementById("in")!.focus();
	expect(read()).toEqual(["\"+\" rgb(2, 0, 0) rgb(3, 0, 0)", away]);
	document.getElementById("in")!.blur();
	expect(read()).toEqual([away, away]);
	termdom.dispose();
});

test("roots sharing an adopted sheet each follow their own states", async () => {
	const {termdom, document} = await makeStyled("<x-a></x-a><x-a></x-a>");
	const {window} = termdom;
	const sheet = new window.CSSStyleSheet();
	sheet.replaceSync(
		"div:focus-within i { color: rgb(1, 0, 0) }" +
			":host(:focus-within) b { color: rgb(2, 0, 0) }",
	);
	const roots = [...document.querySelectorAll("x-a")].map((host) => {
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [sheet];
		root.innerHTML = "<div><button>x</button><i>i</i></div><b>b</b>";
		return root;
	});
	await nextFrame(termdom);
	const read = (): string[] => roots.map((root) =>
		["i", "b"].map((name) =>
			window.getComputedStyle(root.querySelector(name)!).color).join(" "));
	const on = "rgb(1, 0, 0) rgb(2, 0, 0)";
	const off = "rgb(255, 255, 255) rgb(255, 255, 255)";
	expect(read()).toEqual([off, off]);
	roots[1].querySelector("button")!.focus();
	expect(read()).toEqual([off, on]);
	roots[0].querySelector("button")!.focus();
	expect(read()).toEqual([on, off]);
	termdom.dispose();
});

test("a control's state set while it is away shows when it is back", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 6}).transport,
		html:
			"<style>input:checked, input:checked + b, div:has(:checked) " +
			"{ color: rgb(1, 2, 3); }</style>" +
			"<div><input type=checkbox><b>b</b></div>",
	});
	await nextFrame(dom);
	const {document} = dom;
	const div = document.querySelector("div")!;
	const input = document.querySelector("input")!;
	const read = (): string[] =>
		[div, input, document.querySelector("b")!].map((element) =>
			dom.window.getComputedStyle(element).color);
	const before = read();
	for (const away of [div, input]) {
		const parent = away.parentNode!;
		const next = away.nextSibling;
		away.remove();
		await nextFrame(dom);
		input.checked = true;
		parent.insertBefore(away, next);
		expect(read()).toEqual(Array(3).fill("rgb(1, 2, 3)"));
		away.remove();
		input.checked = false;
		await nextFrame(dom);
		parent.insertBefore(away, next);
		expect(read()).toEqual(before);
	}
	dom.dispose();
});

test("a form follows the validity of the controls that join and leave it", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 8}).transport,
		html:
			"<style>:invalid { order: 7; }</style>" +
			"<form id=form><fieldset id=set><input id=field></fieldset></form>" +
			"<select id=select required><option value=''>-<option>a</select>",
	});
	await nextFrame(dom);
	const {document} = dom;
	const byId = (id: string): any => document.getElementById(id);
	const invalid = (): string[] =>
		["form", "set", "field", "select"].filter((id) =>
			byId(id) !== null && dom.window.getComputedStyle(byId(id)).order === "7");
	const after = async (change: () => void): Promise<string[]> => {
		change();
		const read = invalid();
		await nextFrame(dom);
		await nextFrame(dom);
		expect(invalid()).toEqual(read);
		return read;
	};
	const field = byId("field");
	expect(await after(() => field.setCustomValidity("no")))
		.toEqual(["form", "set", "field", "select"]);
	expect(await after(() => field.remove())).toEqual(["select"]);
	expect(await after(() => byId("form").append(field)))
		.toEqual(["form", "field", "select"]);
	expect(await after(() => field.setAttribute("form", "none")))
		.toEqual(["field", "select"]);
	expect(await after(() => field.setCustomValidity(""))).toEqual(["select"]);
	expect(await after(() => byId("select").firstElementChild.remove()))
		.toEqual([]);
	dom.dispose();
});

test("a custom element's validity restyles it and its form", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 8}).transport,
		html: "<style>:invalid { order: 7; }</style><form></form>",
	});
	const {document, window} = dom;
	let internals: ElementInternals | null = null;
	(window as any).customElements.define(
		"x-field",
		class extends (window as any).HTMLElement {
			static formAssociated = true;
			constructor() {
				super();
				internals = (this as any).attachInternals();
			}
		},
	);
	const form = document.querySelector("form")!;
	form.append(document.createElement("x-field"));
	await nextFrame(dom);
	const orders = (): string[] =>
		[form, form.firstElementChild!].map((element) =>
			window.getComputedStyle(element).order);
	expect(orders()).toEqual(["0", "0"]);
	internals!.setValidity({customError: true}, "no");
	expect(orders()).toEqual(["7", "7"]);
	internals!.setValidity({});
	expect(orders()).toEqual(["0", "0"]);
	dom.dispose();
});

test("contenteditable restyles what it makes editable", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 8}).transport,
		html: "<style>:read-write { order: 7; }</style><div><p><b>b</b></p></div>",
	});
	await nextFrame(dom);
	const {document, window} = dom;
	const div = document.querySelector("div")!;
	const order = (): string =>
		window.getComputedStyle(document.querySelector("b")!).order;
	expect(order()).toBe("0");
	div.setAttribute("contenteditable", "");
	expect(order()).toBe("7");
	div.removeAttribute("contenteditable");
	expect(order()).toBe("0");
	dom.dispose();
});

test("a state asked of a slot styles what is slotted into it", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML = "<div><b>a</b></div>";
	const host = document.querySelector("div")!;
	const root = host.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>slot:focus::slotted(b) { color: red }" +
		"b:focus { color: blue }</style><slot tabindex=0 style=display:block></slot>";
	const color = (): string =>
		dom.window.getComputedStyle(document.querySelector("b")!).color;
	await nextFrame(dom);
	const before = color();
	root.querySelector("slot")!.focus();
	expect(color()).toBe("rgb(255, 0, 0)");
	root.querySelector("slot")!.blur();
	expect(color()).toBe(before);
	dom.dispose();
});

const DEPENDENT_STATES: Array<[
	string,
	string,
	string,
	(byId: (id: string) => any, made: any) => void,
]> = [
	[
		"a checked radio button leaves its group",
		":indeterminate",
		"<input type=radio name=r id=other checked><input type=radio name=r id=t>",
		(byId) => byId("other").remove(),
	],
	[
		"a checked radio button joins a group",
		":indeterminate",
		"<div id=other></div><input type=radio name=r id=t>",
		(byId, made) => {
			const input = made.createElement("input");
			input.type = "radio";
			input.name = "r";
			input.checked = true;
			byId("other").append(input);
		},
	],
	[
		"a checked radio button changes its name",
		":indeterminate",
		"<input type=radio name=r id=other checked><input type=radio name=r id=t>",
		(byId) => byId("other").name = "q",
	],
	[
		"the checked radio button of a group is unchecked",
		":indeterminate",
		"<input type=radio name=r id=other checked><input type=radio name=r id=t>",
		(byId) => byId("other").checked = false,
	],
	[
		"a form resets a group",
		":indeterminate",
		"<form id=form><input type=radio name=r id=t>" +
		"<input type=radio name=r id=other checked></form>",
		(byId) => {
			byId("other").removeAttribute("checked");
			byId("form").reset();
		},
	],
	[
		"another radio button of a group becomes required",
		":invalid",
		"<input type=radio name=r id=other><input type=radio name=r id=t>",
		(byId) => byId("other").required = true,
	],
	[
		"a required group loses its checked radio button",
		":invalid",
		"<input type=radio name=r id=other checked>" +
		"<input type=radio name=r id=t required>",
		(byId) => byId("other").remove(),
	],
	[
		"a submit button is put before the default one",
		":default",
		"<form><div id=other></div><button id=t>t</button></form>",
		(byId, made) => byId("other").append(made.createElement("button")),
	],
	[
		"an image button is put before the default one",
		":default",
		"<form><div id=other></div><button id=t>t</button></form>",
		(byId, made) => {
			const image = made.createElement("input");
			image.type = "image";
			byId("other").append(image);
		},
	],
	[
		"the image button that was the default one is removed",
		":default",
		"<form><input type=image id=other><button id=t>t</button></form>",
		(byId) => byId("other").remove(),
	],
	[
		"a button before an image button goes",
		":default",
		"<form><button id=other></button><input type=image id=t></form>",
		(byId) => byId("other").remove(),
	],
	[
		"a write to dataset adds the attribute",
		"[data-state=open]",
		"<p id=t>x</p>",
		(byId) => byId("t").dataset.state = "open",
	],
	[
		"a delete from dataset removes the attribute",
		"[data-state=open]",
		"<p id=t data-state=open>x</p>",
		(byId) => delete byId("t").dataset.state,
	],
	[
		"the default submit button is removed",
		":default",
		"<form><button id=other></button><button id=t>t</button></form>",
		(byId) => byId("other").remove(),
	],
	[
		"a fieldset disables a control of a form elsewhere",
		":invalid",
		"<form id=t></form>" +
		"<fieldset id=other><input required form=t></fieldset>",
		(byId) => byId("other").disabled = true,
	],
	[
		"a disabled fieldset gets a new first legend",
		":invalid",
		"<form id=t><fieldset id=other disabled>" +
		"<legend><input required></legend></fieldset></form>",
		(byId, made) => byId("other").prepend(made.createElement("legend")),
	],
	[
		"another element takes a form's id",
		":invalid",
		"<p id=other></p><form id=t></form><input required form=t>",
		(byId) => byId("other").id = "t",
	],
	[
		"the text of a required select's option is emptied",
		":invalid",
		"<form id=t><select required><option id=other>a</select></form>",
		(byId) => byId("other").textContent = "",
	],
];
for (const [name, state, html, change] of DEPENDENT_STATES) {
	test(`${state} follows when ${name}`, async () => {
		const dom = new TermDOM({
			transport: new MockProcess({cols: 40, rows: 8}).transport,
			html: `<style>${state} { order: 7; }</style>${html}`,
		});
		await nextFrame(dom);
		const {document, window} = dom;
		const target = document.getElementById("t")!;
		const isStyled = (): boolean =>
			window.getComputedStyle(target).order === "7";
		const before = target.matches(state);
		expect(isStyled()).toBe(before);
		change((id) => document.getElementById(id), document);
		expect(target.matches(state)).toBe(!before);
		expect(isStyled()).toBe(!before);
		await nextFrame(dom);
		expect(isStyled()).toBe(!before);
		dom.dispose();
	});
}

test("a form that leaves and returns still follows its controls", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 8}).transport,
		html:
			"<style>:invalid { order: 7; }</style><form><input required></form>",
	});
	await nextFrame(dom);
	const {document, window} = dom;
	const form = document.querySelector("form")!;
	form.remove();
	await nextFrame(dom);
	document.body.append(form);
	await nextFrame(dom);
	expect(window.getComputedStyle(form).order).toBe("7");
	form.firstElementChild!.remove();
	await nextFrame(dom);
	expect(window.getComputedStyle(form).order).toBe("0");
	dom.dispose();
});

const STATE_RULES: Array<[string, string, string]> = [
	[
		"a class in another case on a quirks-mode page",
		"",
		".FOO:checked { order: 7; }",
	],
	[
		"an id in another case on a quirks-mode page",
		"",
		"#T:checked { order: 7; }",
	],
	[
		"the root of an @scope",
		"<!doctype html>",
		"@scope (.foo:checked) { :scope { order: 7; } }",
	],
	[
		"the limit of an @scope",
		"<!doctype html>",
		"@scope (body) to (.foo:not(:checked)) { .foo { order: 7; } }",
	],
];
for (const [name, doctype, css] of STATE_RULES) {
	test(`a state restyles what it is tested on with ${name}`, async () => {
		const dom = new TermDOM({
			transport: new MockProcess({cols: 40, rows: 8}).transport,
			html:
				`${doctype}<style>${css}</style>` +
				"<input type=checkbox id=t class=foo>",
		});
		await nextFrame(dom);
		const {document, window} = dom;
		const box = document.getElementById("t") as HTMLInputElement;
		const order = (): string => window.getComputedStyle(box).order;
		expect(order()).toBe("0");
		box.checked = true;
		expect(order()).toBe("7");
		box.checked = false;
		expect(order()).toBe("0");
		dom.dispose();
	});
}

test("a button that turns invalid loses what :valid gave it", async () => {
	const terminal = new MockProcess({cols: 20, rows: 2});
	const dom = new TermDOM({
		transport: terminal.transport,
		html:
			"<style>button:valid::before { content: \"ok \"; }</style>" +
				"<button>b</button>",
	});
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("ok b");
	dom.document.querySelector("button")!.setCustomValidity("no");
	await nextFrame(dom);
	expect(terminal.getPlainText()).not.toContain("ok");
	dom.dispose();
});
