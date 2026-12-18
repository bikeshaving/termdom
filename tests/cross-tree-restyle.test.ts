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
