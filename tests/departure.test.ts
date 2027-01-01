/**
 * What leaves the document or the flat tree takes its boxes with it, and
 * nothing holds it afterwards.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {collect, settle} from "./memory-utils.js";
import {MockProcess, nextFrame} from "./test-utils.ts";

function open(html: string): {dom: TermDOM; proc: MockProcess} {
	const proc = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: proc.transport});
	dom.document.body.innerHTML = html;
	return {dom, proc};
}

const GENERATED =
	"<style>b::after{content:\"abs\";position:absolute;right:0;top:0}</style>" +
	"<div id=\"host\"><b>x</b></div>";

test("generated content goes when its element's slot is removed", async () => {
	const {dom, proc} = open(GENERATED);
	const root =
		dom.document.getElementById("host")!.attachShadow({mode: "open"});
	root.innerHTML = "<slot></slot>";
	await nextFrame(dom);
	expect(proc.getScreenContents()).toContain("abs");
	root.firstChild!.remove();
	await nextFrame(dom);
	expect(proc.getScreenContents()).not.toContain("abs");
	dom.dispose();
});

test("generated content goes when a shadow root has no slot for its element", async () => {
	const {dom, proc} = open(GENERATED);
	await nextFrame(dom);
	expect(proc.getScreenContents()).toContain("abs");
	dom.document.getElementById("host")!.attachShadow({mode: "open"});
	await nextFrame(dom);
	expect(proc.getScreenContents()).not.toContain("abs");
	dom.dispose();
});

test("a shadow tree changes after its host moves to a document with no window", async () => {
	const {dom, proc} = open("<div id=\"host\"></div><p id=\"other\">one</p>");
	const {document} = dom;
	const host = document.getElementById("host")!;
	host.attachShadow({mode: "open"}).innerHTML = "<b>shadow</b>";
	await nextFrame(dom);
	document.implementation.createHTMLDocument("").body.append(host);
	await nextFrame(dom);
	host.shadowRoot!.firstChild!.textContent = "changed";
	document.getElementById("other")!.textContent = "two";
	await nextFrame(dom);
	expect(proc.getScreenContents()).toContain("two");
	expect(proc.getScreenContents()).not.toContain("shadow");
	dom.dispose();
});

test("an element restyled as it moves to a document with no window goes", async () => {
	const {dom, proc} =
		open("<style>.big{padding:1px}</style><div id=\"b\">bold</div>");
	await nextFrame(dom);
	const {document} = dom;
	const element = document.getElementById("b")!;
	element.className = "big";
	document.implementation.createHTMLDocument("").body.append(element);
	await nextFrame(dom);
	expect(proc.getScreenContents()).not.toContain("bold");
	dom.dispose();
});

(collect === null ? test.skip : test)(
	"nodes made and dropped outside the document are collected with no change to the page",
	async () => {
		const {dom} = open("<p>page</p>");
		await nextFrame(dom);
		const {document} = dom;
		const left: Array<WeakRef<Node>> = [];
		document.createElement("div").attachShadow({mode: "open"});
		const drop = () => {
			const holder = document.createElement("div");
			holder.innerHTML = "<b>x</b>";
			// eslint-disable-next-line no-restricted-globals
			left.push(new WeakRef(holder.firstChild!));
			holder.innerHTML = "";
		};
		for (let i = 0; i < 20; i++) {
			drop();
			await null;
		}
		await settle();
		expect(left.filter((ref) => ref.deref() !== undefined).length)
			.toBeLessThan(5);
		dom.dispose();
	},
);

const DEPARTURES: Record<string, (dom: TermDOM) => Promise<Element> | Element> =
	{
		"a shadow host that was never inserted": ({document}) => {
			const host = document.createElement("div");
			host.attachShadow({
				mode: "open",
			}).innerHTML = "<style>b{}</style><b>x</b>";
			return host;
		},
		"a shadow host made after its removal": async (dom) => {
			const host = dom.document.createElement("div");
			dom.document.body.append(host);
			await nextFrame(dom);
			host.remove();
			await nextFrame(dom);
			host.attachShadow({mode: "open"}).innerHTML = "<b>x</b>";
			return host;
		},
		"an element removed from the document it moved to": async (dom) => {
			const moved = dom.document.createElement("div");
			moved.innerHTML = "<p>text</p>";
			dom.document.body.append(moved);
			await nextFrame(dom);
			dom.document.implementation.createHTMLDocument("").body.append(moved);
			await nextFrame(dom);
			moved.remove();
			return moved;
		},
		"a fieldset with a required control": async (dom) => {
			const set = dom.document.createElement("fieldset");
			set.innerHTML = "<input required>";
			dom.document.body.append(set);
			await nextFrame(dom);
			set.remove();
			return set;
		},
		"a form that was never inserted": ({document}) => {
			const form = document.createElement("form");
			form.innerHTML = "<input required>";
			form.querySelector("input")!.value = "x";
			return form;
		},
	};

for (const [name, leave] of Object.entries(DEPARTURES)) {
	(collect === null ? test.skip : test)(`${name} is collected`, async () => {
		const {dom} = open("<p>page</p>");
		await nextFrame(dom);
		const left: Array<WeakRef<Element>> = [];
		const leaveOnce = async () => {
			// eslint-disable-next-line no-restricted-globals
			left.push(new WeakRef(await leave(dom)));
		};
		for (let i = 0; i < 20; i++) {
			await leaveOnce();
		}
		for (let i = 0; i < 5; i++) {
			const other = dom.document.createElement("p");
			dom.document.body.append(other);
			await nextFrame(dom);
			other.remove();
			await nextFrame(dom);
		}
		await settle();
		// A collection may miss one the stack still points at.
		expect(left.filter((ref) => ref.deref() !== undefined).length)
			.toBeLessThan(5);
		dom.dispose();
	});
}
