/**
 * An inline that forms a stacking context has no box of its own, and what is
 * positioned inside it still paints, takes clicks and stacks by its z-index.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

async function mount(
	html: string,
): Promise<{dom: TermDOM; terminal: MockProcess}> {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = html;
	await dom.attach();
	await nextFrame(dom);
	return {dom, terminal};
}

function place(position: string, content = "MODAL", style = ""): string {
	return `<div id=box style="position: ${position}; top: 3px; left: 10px; ${style}">` +
		`${content}</div>`;
}

test("a positioned box inside an inline stacking context paints and takes clicks", async () => {
	const context = "position: relative; z-index: 1";
	const pages = [
		`<span style="${context}">${place("fixed")}</span>`,
		`<span style="${context}">${place("absolute", "MODAL", "white-space: nowrap")}</span>`,
		`<span style="${context}">text ${place("fixed")}</span>`,
		`<span style="${context}"><div>${place("fixed")}</div></span>`,
		`<span style="${context}">${place("fixed", "MODAL", "z-index: -1")}</span>`,
		`<span style="${context}"><span style="${context}">${place("fixed")}</span></span>`,
		`<span style="position: relative; z-index: 0">${place("fixed")}</span>`,
	];
	for (const page of pages) {
		const {dom, terminal} = await mount(`<p>top</p>${page}`);
		expect([page, terminal.getVisibleText().includes("MODAL")])
			.toEqual([page, true]);
		const box = dom.document.getElementById("box")!;
		const {left, top} = box.getBoundingClientRect();
		expect([page, dom.document.elementFromPoint(left + 1, top)])
			.toEqual([page, box]);
		await dom.dispose();
	}
});

test("a box in an inline stacking context is ordered by the inline's z-index", async () => {
	for (const [
		inline,
		beside,
		shown,
	] of [[1, 2, "BBBBB"], [3, 2, "AAAAA"]] as const) {
		const {dom, terminal} = await mount(
			`<span style="position: relative; z-index: ${inline}">` +
			`${place("fixed", "AAAAA", "z-index: 99")}</span>` +
			`<div style="position: fixed; top: 3px; left: 10px; z-index: ${beside}">BBBBB</div>`,
		);
		const text = terminal.getVisibleText();
		expect(["AAAAA", "BBBBB"].filter((name) => text.includes(name)))
			.toEqual([shown]);
		await dom.dispose();
	}
});

test("a dialog shown inside a shadow root under an inline stacking context paints", async () => {
	const {dom, terminal} = await mount(
		"<p>top</p><x-auth style=\"position: relative; z-index: 1001\"></x-auth>",
	);
	const root = dom.document.querySelector("x-auth")!
		.attachShadow({mode: "open"});
	root.innerHTML =
		"<div style=\"position: fixed; inset: 0; z-index: 100\"><slot></slot></div>";
	dom.document.querySelector("x-auth")!.textContent = "LOG IN";
	await nextFrame(dom);
	expect(terminal.getVisibleText()).toContain("LOG IN");
	await dom.dispose();
});
