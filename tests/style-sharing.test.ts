import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

function create(): TermDOM {
	return new TermDOM({
		transport: new MockProcess({cols: 40, rows: 10}).transport,
	});
}

test("instances of a component take the values of their own hosts", async () => {
	const dom = create();
	const {document, window} = dom;
	const sheet = new window.CSSStyleSheet();
	sheet.replaceSync(
		":host { display: block } p { margin: 0; width: var(--w) } b { height: inherit }",
	);
	const spans = [
		["color: red; --w: 5ch", "rgb(255, 0, 0)", "5ch"],
		["color: blue; --w: 5ch", "rgb(0, 0, 255)", "5ch"],
		["color: red; --w: 9ch", "rgb(255, 0, 0)", "9ch"],
		["color: red; --w: 5ch", "rgb(255, 0, 0)", "5ch"],
	].map(([style, color, width]) => {
		const host = document.createElement("x-item");
		host.setAttribute("style", style);
		const root = host.attachShadow({mode: "open"});
		root.adoptedStyleSheets = [sheet];
		root.innerHTML = "<p><i>text</i></p>";
		document.body.append(host);
		return {root, color, width};
	});
	await nextFrame(dom);
	for (const {root, color, width} of spans) {
		const p = root.querySelector("p")!;
		expect(window.getComputedStyle(root.querySelector("i")!).color).toBe(color);
		expect(p.getBoundingClientRect().width).toBe(parseInt(width, 10));
	}

	const [first, , , last] = spans;
	(first.root.host as HTMLElement).style.color = "lime";
	await nextFrame(dom);
	expect(window.getComputedStyle(first.root.querySelector("i")!).color)
		.toBe("rgb(0, 255, 0)");
	expect(window.getComputedStyle(last.root.querySelector("i")!).color)
		.toBe("rgb(255, 0, 0)");

	const other = new window.CSSStyleSheet();
	other.replaceSync("i { color: teal }");
	last.root.adoptedStyleSheets = [sheet, other];
	await nextFrame(dom);
	expect(window.getComputedStyle(last.root.querySelector("i")!).color)
		.toBe("rgb(0, 128, 128)");
	expect(window.getComputedStyle(spans[2].root.querySelector("i")!).color)
		.toBe("rgb(255, 0, 0)");
	dom.dispose();
});

test("svg elements that match alike keep their own styles", async () => {
	const dom = create();
	const {document, window} = dom;
	document.head.innerHTML = "<style>.on { color: red }</style>";
	document.body.innerHTML = `
		<svg class="on"><g><path d="M0"/></g></svg>
		<svg><g><path d="M1"/></g></svg>
		<svg style="color: blue"><g><path d="M2"/></g></svg>`;
	await nextFrame(dom);
	const colors = [...document.querySelectorAll("path")].map((path) =>
		window.getComputedStyle(path).color);
	expect(colors[0]).toBe("rgb(255, 0, 0)");
	expect(colors[2]).toBe("rgb(0, 0, 255)");
	expect(colors[1]).toBe(window.getComputedStyle(document.body).color);
	dom.dispose();
});
