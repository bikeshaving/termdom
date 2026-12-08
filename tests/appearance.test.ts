/**
 * `appearance` (css-ui-4 §7.2): whether a control keeps the look the
 * engine gives it. A control's native appearance gives way when the page
 * sets appearance: none, or declares a border or background of its own
 * on a control that devolves.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

async function mount(
	html: string,
	cols = 40,
	rows = 8,
): Promise<{dom: TermDOM; terminal: MockProcess; lines: () => string[]}> {
	const terminal = new MockProcess({cols, rows});
	const dom = new TermDOM({transport: terminal.transport, html});
	dom.attach();
	await nextFrame(dom);
	const lines = (): string[] => {
		const text = terminal.getPlainText().split("\n")
			.map((line) => line.trimEnd());
		while (text.length > 0 && text.at(-1) === "") {
			text.pop();
		}
		return text;
	};
	return {dom, terminal, lines};
}

function appearance(dom: TermDOM, id: string): string {
	return dom.window.getComputedStyle(dom.document.getElementById(id)!)
		.appearance;
}

const KEYWORDS = [
	"none",
	"auto",
	"base",
	"base-select",
	"searchfield",
	"textarea",
	"checkbox",
	"radio",
	"menulist",
	"listbox",
	"meter",
	"progress-bar",
	"button",
	"textfield",
	"menulist-button",
];

test("appearance computes to the keyword specified, and none where nothing sets it", async () => {
	const {dom} = await mount(
		`<style>${
			KEYWORDS.map((keyword, index) =>
				`#k${index} { appearance: ${keyword}; }`).join("")
		} #upper { APPEARANCE: AUTO; } #bad { appearance: slider-vertical; }
		#two { appearance: auto none; }</style>${
			KEYWORDS.map((_, index) => `<div id=k${index}></div>`).join("")
		}<div id=upper></div><div id=bad></div><div id=two></div><div id=plain></div>`,
	);
	KEYWORDS.forEach((keyword, index) => {
		expect(appearance(dom, `k${index}`)).toBe(keyword);
	});
	expect(appearance(dom, "upper")).toBe("auto");
	expect(appearance(dom, "bad")).toBe("none");
	expect(appearance(dom, "two")).toBe("none");
	expect(appearance(dom, "plain")).toBe("none");
	await dom.dispose();
});

test("appearance does not inherit", async () => {
	const {dom} =
		await mount("<div style=\"appearance: auto\"><span id=child></span></div>");
	expect(appearance(dom, "child")).toBe("none");
	await dom.dispose();
});

test("the default sheet gives controls appearance: auto, and a hidden or file input none", async () => {
	const {dom} = await mount(
		"<button id=button>b</button><input id=text><input id=check type=checkbox>" +
			"<input id=submit type=submit><select id=select><option>o</select>" +
			"<textarea id=area></textarea><meter id=meter></meter>" +
			"<progress id=progress></progress><input id=hidden type=hidden>" +
			"<input id=file type=file><a id=link href=#>a</a>",
	);
	for (
		const id of [
			"button",
			"text",
			"check",
			"submit",
			"select",
			"area",
			"meter",
			"progress",
		]
	) {
		expect([id, appearance(dom, id)]).toEqual([id, "auto"]);
	}
	expect(appearance(dom, "hidden")).toBe("none");
	expect(appearance(dom, "file")).toBe("none");
	expect(appearance(dom, "link")).toBe("none");
	await dom.dispose();
});

test("-webkit-appearance and -moz-appearance are appearance under another name", async () => {
	const {dom} = await mount(
		"<style>#a { -webkit-appearance: none; } #b { -moz-appearance: none; }" +
			" #c { appearance: none; -webkit-appearance: button; }" +
			" #d { -webkit-appearance: button; appearance: none; }</style>" +
			"<button id=a>a</button><button id=b>b</button>" +
			"<button id=c>c</button><button id=d>d</button><button id=e>e</button>",
	);
	expect(appearance(dom, "a")).toBe("none");
	expect(appearance(dom, "b")).toBe("none");
	expect(appearance(dom, "c")).toBe("button");
	expect(appearance(dom, "d")).toBe("none");
	const style = dom.window.getComputedStyle(dom.document.getElementById("c")!);
	expect(style.getPropertyValue("-webkit-appearance")).toBe("button");
	expect(style.getPropertyValue("-moz-appearance")).toBe("button");
	expect(style.webkitAppearance).toBe("button");
	const inline = dom.document.getElementById("e")!.style;
	inline.setProperty("-webkit-appearance", "textfield");
	expect(inline.appearance).toBe("textfield");
	expect(inline.cssText).toBe("appearance: textfield;");
	inline.webkitAppearance = "none";
	expect(appearance(dom, "e")).toBe("none");
	await dom.dispose();
});

test("CSS.supports answers for appearance and its aliases", async () => {
	const {dom} = await mount("<p>x</p>");
	const {CSS} = dom.window;
	for (const keyword of KEYWORDS) {
		expect([keyword, CSS.supports("appearance", keyword)])
			.toEqual([keyword, true]);
	}
	expect(CSS.supports("-webkit-appearance", "none")).toBe(true);
	expect(CSS.supports("-moz-appearance", "auto")).toBe(true);
	expect(CSS.supports("appearance: base-select")).toBe(true);
	expect(CSS.supports("appearance", "slider-vertical")).toBe(false);
	expect(CSS.supports("appearance", "banana")).toBe(false);
	expect(CSS.supports("appearance", "auto auto")).toBe(false);
	await dom.dispose();
});

test("all: unset takes appearance back to none", async () => {
	const {dom} =
		await mount("<style>#a { all: unset; }</style><button id=a>a</button>");
	expect(appearance(dom, "a")).toBe("none");
	await dom.dispose();
});
