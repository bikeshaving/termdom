/**
 * A shadow tree's rules that read the tree its host is in: what
 * ::slotted() selects, asked of an element assigned to a slot, and where
 * :host stands among its siblings. A change there restyles what they
 * style, as a page built fresh from the same markup styles it.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

type Edit = (child: Element) => void;

const later = (child: Element): Element => child.previousElementSibling!;

const slotted: Array<[string, string, Edit, Edit]> = [
	[
		"::slotted(:checked)",
		'<input type="checkbox" id="c">',
		(child) => ((child as HTMLInputElement).checked = true),
		(child) => ((child as HTMLInputElement).checked = false),
	],
	[
		"::slotted(:is(.on *))",
		'<input type="checkbox" id="c">',
		(child) => child.parentElement!.parentElement!.classList.add("on"),
		(child) => child.parentElement!.parentElement!.classList.remove("on"),
	],
	[
		"::slotted(:first-child)",
		'<b id="c">x</b>',
		(child) => child.before(child.ownerDocument.createElement("i")),
		(child) => later(child).remove(),
	],
	[
		"::slotted(:is(.on + *))",
		'<i></i><b id="c">x</b>',
		(child) => later(child).classList.add("on"),
		(child) => later(child).classList.remove("on"),
	],
	[
		"::slotted(:has(.on))",
		'<b id="c"><i></i></b>',
		(child) => child.firstElementChild!.classList.add("on"),
		(child) => child.firstElementChild!.classList.remove("on"),
	],
	[
		":host(:first-child) ::slotted(*)",
		'<b id="c">x</b>',
		(child) =>
			child.parentElement!.before(child.ownerDocument.createElement("i")),
		(child) => later(child.parentElement!).remove(),
	],
];

for (const [selector, children, edit, undo] of slotted) {
	test(`${selector} restyles what is slotted when it changes`, async () => {
		const terminal = new MockProcess({cols: 30, rows: 12});
		const dom = new TermDOM({transport: terminal.transport});
		const {document} = dom;
		document.body.innerHTML = `<div><div id="host">${children}</div></div>`;
		const shadow =
			document.getElementById("host")!.attachShadow({mode: "open"});
		shadow.innerHTML = `<style>${selector} { color: red }</style><div><slot></slot></div>`;
		const child = document.getElementById("c")!;
		await nextFrame(dom);
		const before = dom.window.getComputedStyle(child).color;
		edit(child);
		await nextFrame(dom);
		expect(dom.window.getComputedStyle(child).color).not.toBe(before);
		undo(child);
		await nextFrame(dom);
		expect(dom.window.getComputedStyle(child).color).toBe(before);
		dom.dispose();
	});
}

for (const selector of [":host(:first-child) div", ":host(:first-child)"]) {
	test(`${selector} restyles the shadow tree when a sibling comes`, async () => {
		const terminal = new MockProcess({cols: 30, rows: 12});
		const dom = new TermDOM({transport: terminal.transport});
		const {document} = dom;
		document.body.innerHTML = '<section id="host"></section>';
		const host = document.getElementById("host")!;
		const shadow = host.attachShadow({mode: "open"});
		shadow.innerHTML = `<style>${selector} { color: red }</style><div id="d">x</div>`;
		const inner = shadow.getElementById("d")!;
		await nextFrame(dom);
		expect(dom.window.getComputedStyle(inner).color).toBe("rgb(255, 0, 0)");
		host.before(document.createElement("i"));
		await nextFrame(dom);
		expect(dom.window.getComputedStyle(inner).color).not.toBe("rgb(255, 0, 0)");
		dom.dispose();
	});
}

// A page with one host, its shadow tree's markup and the page's rules,
// and the element of either tree whose color is read.
async function mountHost(
	page: string,
	shadowMarkup: string,
): Promise<{dom: TermDOM; document: Document; shadow: ShadowRoot}> {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML = page;
	const shadow = document.getElementById("host")!.attachShadow({mode: "open"});
	shadow.innerHTML = shadowMarkup;
	await nextFrame(dom);
	return {dom, document: document as unknown as Document, shadow};
}

const RED = "rgb(255, 0, 0)";

test("a part attribute that comes passes down what ::part() gives it", async () => {
	const {dom, shadow} = await mountHost(
		'<style>#host::part(p) { color: red }</style><section id="host"></section>',
		'<div id="d"><i id="i">x</i></div>',
	);
	const inner = shadow.getElementById("i")!;
	expect(dom.window.getComputedStyle(inner).color).not.toBe(RED);
	shadow.getElementById("d")!.setAttribute("part", "p");
	expect(dom.window.getComputedStyle(inner).color).toBe(RED);
	dom.dispose();
});

test("a host's class restyles the parts ::part() styles through it", async () => {
	const {dom, document, shadow} = await mountHost(
		'<style>.b::part(p) { color: red }</style><section id="host" class="b"></section>',
		'<span id="s" part="p">x</span>',
	);
	const part = shadow.getElementById("s")!;
	expect(dom.window.getComputedStyle(part).color).toBe(RED);
	document.getElementById("host")!.className = "c";
	expect(dom.window.getComputedStyle(part).color).not.toBe(RED);
	dom.dispose();
});

test(":host-context() reads the siblings of the host's ancestors", async () => {
	const {dom, document} = await mountHost(
		'<div id="a"></div><div><section id="host"></section></div>',
		"<style>:host-context(:is(.b ~ *)) { color: red }</style>",
	);
	const host = document.getElementById("host")!;
	expect(dom.window.getComputedStyle(host).color).not.toBe(RED);
	document.getElementById("a")!.className = "b";
	expect(dom.window.getComputedStyle(host).color).toBe(RED);
	dom.dispose();
});

test(":host-context(:empty) reads the host's own children", async () => {
	const {dom, document} = await mountHost(
		'<section id="host"></section>',
		"<style>:host-context(:empty) { color: red }</style>",
	);
	const host = document.getElementById("host")!;
	expect(dom.window.getComputedStyle(host).color).toBe(RED);
	host.append(document.createElement("b"));
	expect(dom.window.getComputedStyle(host).color).not.toBe(RED);
	dom.dispose();
});

test(":host-context(:has()) asks the host's ancestors in the host's tree", async () => {
	const {dom, document} = await mountHost(
		'<div><p id="p" class="a"></p><div><section id="host"></section></div></div>',
		"<style>:host-context(:has(.a)) { color: red }</style>",
	);
	const host = document.getElementById("host")!;
	expect(dom.window.getComputedStyle(host).color).toBe(RED);
	document.getElementById("p")!.className = "";
	expect(dom.window.getComputedStyle(host).color).not.toBe(RED);
	dom.dispose();
});

test("a child moved to another slot passes down what it inherits there", async () => {
	const {dom, document} = await mountHost(
		'<section id="host"><b id="c" slot="s"><i id="i">x</i></b></section>',
		'<span style="color: red"><slot name="s"></slot></span><slot></slot>',
	);
	const inner = document.getElementById("i")!;
	expect(dom.window.getComputedStyle(inner).color).toBe(RED);
	document.getElementById("c")!.removeAttribute("slot");
	expect(dom.window.getComputedStyle(inner).color).not.toBe(RED);
	dom.dispose();
});

test(":host-context() of a focused sibling restyles the shadow tree", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 10}).transport,
	});
	const {document} = dom;
	document.body.innerHTML = "<input id=i><div id=h></div>";
	document.getElementById("h")!.attachShadow({mode: "open"}).innerHTML =
		"<style>:host-context(:focus + *) b { color: red }</style><b id=b>b</b>";
	await dom.attach();
	await nextFrame(dom);
	const b = document.getElementById("h")!.shadowRoot!.getElementById("b")!;
	expect(dom.window.getComputedStyle(b).color).not.toBe("rgb(255, 0, 0)");
	(document.getElementById("i") as HTMLInputElement).focus();
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(b).color).toBe("rgb(255, 0, 0)");
	dom.dispose();
});
