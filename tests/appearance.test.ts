/**
 * `appearance` (css-ui-4 §7.2): whether a control keeps the look the
 * engine gives it. A control's native appearance gives way when the page
 * sets appearance: none, or declares a border or background of its own
 * on a control that devolves.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getUsedAppearance} from "../src/internal/cssom.ts";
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

function used(dom: TermDOM, id: string): string | null {
	return getUsedAppearance(dom.document.getElementById(id)!);
}

// css-ui-4 §7.2.1's list, by a longhand of each kind and the shorthands
// that set them.
const DISABLING = [
	"background-color: red",
	"background-image: none",
	"background-attachment: scroll",
	"background-position: 0 0",
	"background-clip: border-box",
	"background-origin: padding-box",
	"background-size: auto",
	"background: none",
	"border-top-color: red",
	"border-right-style: none",
	"border-bottom-width: 0",
	"border-left-color: red",
	"border-block-start-style: solid",
	"border-block-end-width: 1px",
	"border-inline-start-color: red",
	"border-inline-end-style: none",
	"border: 0",
	"border-color: red",
	"border-style: none",
	"border-width: 0",
	"border-top: 0",
	"border-inline: 0",
	"border-image-source: none",
	"border-image-slice: 1",
	"border-image-width: 1",
	"border-image-outset: 0",
	"border-image-repeat: stretch",
	"border-image: none",
	"border-top-left-radius: 0",
	"border-bottom-right-radius: 2px",
	"border-start-start-radius: 0",
	"border-end-end-radius: 0",
	"border-radius: 0",
	"all: unset; appearance: auto",
	"all: initial; appearance: auto",
];

const NOT_DISABLING = [
	"padding: 1px",
	"color: red",
	"outline: 1px solid red",
	"box-shadow: 0 0 1px red",
	"margin: 1px",
	"background-repeat: no-repeat",
	"font-weight: bold",
	"width: 10ch",
	"border-collapse: collapse",
	"border-spacing: 0",
];

test("a border or background the page declares devolves a control, whatever its value", async () => {
	const {dom} = await mount(
		`<style>${
			DISABLING.map((declaration, index) => `#d${index} { ${declaration}; }`).join("")
		}</style>${
			DISABLING.map((_, index) => `<button id=d${index}>b</button>`).join("")
		}`,
	);
	DISABLING.forEach((declaration, index) => {
		expect([declaration, used(dom, `d${index}`)])
			.toEqual([declaration, "devolved"]);
	});
	await dom.dispose();
});

test("a property outside the list leaves a control its native appearance", async () => {
	const {dom} = await mount(
		`<style>${
			NOT_DISABLING.map((declaration, index) =>
				`#n${index} { ${declaration}; }`).join("")
		}</style>${
			NOT_DISABLING.map((_, index) => `<button id=n${index}>b</button>`).join("")
		}<button id=plain>b</button>`,
	);
	NOT_DISABLING.forEach((declaration, index) => {
		expect([declaration, used(dom, `n${index}`)])
			.toEqual([declaration, "native"]);
	});
	expect(used(dom, "plain")).toBe("native");
	await dom.dispose();
});

test("the origin of a declaration devolves a control, not its value", async () => {
	// The default sheet's own border on a textarea is the same declaration
	// a page's `border: 1px solid` is.
	const {dom} = await mount(
		"<style>#b { border: 1px solid; } #c { border: 0; }</style>" +
			"<textarea id=a></textarea><textarea id=b></textarea>" +
			"<textarea id=c></textarea>" +
			"<textarea id=d style=\"border-top-style: solid\"></textarea>",
	);
	expect(used(dom, "a")).toBe("native");
	expect(used(dom, "b")).toBe("devolved");
	expect(used(dom, "c")).toBe("devolved");
	expect(used(dom, "d")).toBe("devolved");
	await dom.dispose();
});

test("a revert goes back to the default sheet, and a revert-layer to the layer before", async () => {
	const {dom} = await mount(
		`<style>
			@layer one, two;
			#a { border: revert; }
			#b { background-color: red; } #b { background-color: revert; }
			#c { background-color: revert; border-top-width: 0; }
			@layer one { #d { border-color: red; } }
			@layer two { #d { border-color: revert-layer; } }
			@layer two { #e { border-color: revert-layer; } }
			#f { border-color: red; } #f { border-color: revert-layer; }
			#g { border: revert; border-top-width: 0 !important; }
			#h { border-top-width: 0 !important; border-top-width: revert !important; }
		</style>${
			"abcdefghi".split("").map((id) => `<button id=${id}>b</button>`).join("")
		}<button id=k style="background: revert">b</button>` +
			"<button id=l style=\"background: revert; border-radius: 0\">b</button>",
	);
	expect("abcdefghkl".split("").map((id) => `${id} ${used(dom, id)}`))
		.toEqual([
			"a native",
			"b native",
			"c devolved",
			"d devolved",
			"e native",
			"f native",
			"g devolved",
			"h native",
			"k native",
			"l devolved",
		]);
	await dom.dispose();
});

test("appearance: none gives a control its primitive appearance, and a compatibility keyword its native one", async () => {
	const {dom} = await mount(
		"<style>#a { appearance: none; } #b { -webkit-appearance: none; }" +
			" #c { appearance: none; background: red; } #d { appearance: button; }" +
			" #e { appearance: base; } #f { appearance: base-select; }" +
			" #g { appearance: menulist-button; } #h { all: unset; }" +
			" #i { appearance: none; appearance: auto; }</style>" +
			"abcdefghi".split("").map((id) => `<button id=${id}>b</button>`).join(""),
	);
	expect("abcdefghi".split("").map((id) => `${id} ${used(dom, id)}`))
		.toEqual([
			"a primitive",
			"b primitive",
			"c primitive",
			"d native",
			"e native",
			"f native",
			"g native",
			"h primitive",
			"i native",
		]);
	await dom.dispose();
});

test("which controls devolve", async () => {
	const style = " style=\"background: red; border: 1px solid\"";
	const controls: Array<[string, string, string]> = [
		["button", "<button$>b</button>", "devolved"],
		["submit", "<input type=submit$>", "devolved"],
		["reset", "<input type=reset$>", "devolved"],
		["input button", "<input type=button value=b$>", "devolved"],
		["text", "<input$>", "devolved"],
		["search", "<input type=search$>", "devolved"],
		["password", "<input type=password$>", "devolved"],
		["number", "<input type=number$>", "devolved"],
		["an unknown type", "<input type=nonsense$>", "devolved"],
		["textarea", "<textarea$></textarea>", "devolved"],
		["select", "<select$><option>o</select>", "devolved"],
		["checkbox", "<input type=checkbox$>", "native"],
		["radio", "<input type=RADIO$>", "native"],
		["range", "<input type=range$>", "native"],
		["meter", "<meter$></meter>", "native"],
		["progress", "<progress$></progress>", "native"],
	];
	const {dom} = await mount(
		controls
			.map(
				([, html], index) =>
					html.replace("$", ` id=s${index}${style}`) +
			html.replace("$", ` id=p${index}`) +
			html.replace("$", ` id=n${index} style="appearance: none"`),
			)
			.join(""),
	);
	controls.forEach(([name, , styled], index) => {
		expect([name, used(dom, `s${index}`)]).toEqual([name, styled]);
		expect([name, used(dom, `p${index}`)]).toEqual([name, "native"]);
		expect([name, used(dom, `n${index}`)]).toEqual([name, "primitive"]);
	});
	await dom.dispose();
});

test("an element that is no control has no used appearance", async () => {
	const {dom} = await mount(
		"<div id=a style=\"appearance: auto\">d</div><a id=b href=#>a</a>" +
			"<svg><a id=c></a></svg>",
	);
	expect(used(dom, "a")).toBe(null);
	expect(used(dom, "b")).toBe(null);
	expect(used(dom, "c")).toBe(null);
	await dom.dispose();
});

test("a control's used appearance follows its class, its style attribute and an appended sheet", async () => {
	const {dom} = await mount(
		"<style>.own { background: red; } .bare { appearance: none; }" +
			" .dark button { border-color: gray; }</style>" +
			"<div id=wrap><button id=a>b</button></div>",
	);
	const {document} = dom;
	const button = document.getElementById("a")!;
	expect(used(dom, "a")).toBe("native");
	button.className = "own";
	await nextFrame(dom);
	expect(used(dom, "a")).toBe("devolved");
	button.className = "bare";
	await nextFrame(dom);
	expect(used(dom, "a")).toBe("primitive");
	button.className = "";
	await nextFrame(dom);
	expect(used(dom, "a")).toBe("native");
	button.style.borderRadius = "2px";
	await nextFrame(dom);
	expect(used(dom, "a")).toBe("devolved");
	button.removeAttribute("style");
	await nextFrame(dom);
	expect(used(dom, "a")).toBe("native");
	document.getElementById("wrap")!.className = "dark";
	await nextFrame(dom);
	expect(used(dom, "a")).toBe("devolved");
	document.getElementById("wrap")!.className = "";
	await nextFrame(dom);
	expect(used(dom, "a")).toBe("native");
	const sheet = document.createElement("style");
	sheet.textContent = "#a { background-color: blue; }";
	document.head.append(sheet);
	await nextFrame(dom);
	expect(used(dom, "a")).toBe("devolved");
	sheet.remove();
	await nextFrame(dom);
	expect(used(dom, "a")).toBe("native");
	await dom.dispose();
});

test("a page cannot name the pseudo-classes the default sheet tests", async () => {
	const {dom} = await mount(
		"<style>button:-termdom-native-appearance { color: rgb(255, 0, 0); }" +
			" button:-termdom-primitive-appearance, #a { margin-left: 3px; }</style>" +
			"<button id=a>b</button>",
	);
	const style = dom.window.getComputedStyle(dom.document.getElementById("a")!);
	expect(style.color).not.toBe("rgb(255, 0, 0)");
	expect(style.marginLeft).toBe("0px");
	for (
		const name of [
			":-termdom-native-appearance",
			":-termdom-primitive-appearance",
		]
	) {
		expect(() => dom.document.querySelector(name)).toThrow();
		expect(() => dom.document.body.matches(`button${name}`)).toThrow();
		expect(dom.window.CSS.supports(`selector(${name})`)).toBe(false);
	}
	await dom.dispose();
});
