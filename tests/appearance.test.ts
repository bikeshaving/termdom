/**
 * `appearance` (css-ui-4 §7.2): whether a control keeps the look the
 * engine gives it. A control's native appearance gives way when the page
 * sets appearance: none, or declares a border or background of its own
 * on a control that devolves.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getUsedAppearance} from "../src/internal/cssom.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.ts";

async function mount(
	html: string,
	cols = 40,
	rows = 8,
	userAgentStyles?: string,
): Promise<{dom: TermDOM; terminal: MockProcess; lines: () => string[]}> {
	const terminal = new MockProcess({cols, rows});
	const dom = new TermDOM({
		transport: terminal.transport,
		html,
		userAgentStyles,
	});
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
			DISABLING.map((_, index) => `<input id=d${index}>`).join("")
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
			#i { border-top-width: revert !important; } #i { border-top-width: 0; }
		</style>${
			"abcdefghi".split("").map((id) => `<input id=${id}>`).join("")
		}<input id=k style="background: revert">` +
			"<input id=l style=\"background: revert; border-radius: 0\">",
	);
	expect("abcdefghikl".split("").map((id) => `${id} ${used(dom, id)}`))
		.toEqual([
			"a native",
			"b native",
			"c devolved",
			"d devolved",
			"e native",
			"f native",
			"g devolved",
			"h native",
			"i native",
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
	// A name alone makes no control of an element in another namespace.
	const foreign = dom.document.createElementNS(
		"http://www.w3.org/2000/svg",
		"button",
	);
	dom.document.body.append(foreign);
	expect(getUsedAppearance(foreign)).toBe(null);
	await dom.dispose();
});

test("a control's used appearance follows its class, its style attribute and an appended sheet", async () => {
	const {dom} = await mount(
		"<style>.own { background: red; } .bare { appearance: none; }" +
			" .dark button { border: 1px solid gray; }</style>" +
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
	button.style.border = "1px solid";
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
	const {dom, lines} = await mount(
		"<style>button:-termdom-native-appearance { color: rgb(255, 0, 0); }" +
			// The default sheet's own selector, letter for letter.
			" button:-termdom-native-appearance::before { content: \"<\"; }" +
			" button:-termdom-native-appearance { &::after { content: \">\"; } }" +
			" button:-termdom-primitive-appearance, #a { margin-left: 3px; }</style>" +
			"<button id=a>b</button>",
	);
	const style = dom.window.getComputedStyle(dom.document.getElementById("a")!);
	expect(style.color).not.toBe("rgb(255, 0, 0)");
	expect(style.marginLeft).toBe("0px");
	expect(lines()).toEqual(["[ b ]"]);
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

// What follows is drawn. A button's native appearance is its brackets,
// and a toggle's, a gauge's and a select's are their marks.

test("a button the page gives a border or a background draws without brackets", async () => {
	const {dom, lines} = await mount(
		"<style>.own { background: #246; } .edge { border-bottom: 1px solid; }" +
			" .pad { padding: 0 1ch; color: red; }</style>" +
			"<button>plain</button> <button class=own>own</button> " +
			"<button class=pad>pad</button><br>" +
			"<input type=submit> <input type=submit class=own> " +
			"<input type=reset class=own> <input type=button value=go class=own> " +
			"<input type=button value=pad class=pad><br>" +
			"<button class=edge>edge</button>",
	);
	expect(lines()).toEqual([
		"[ plain ] own  [ pad ]",
		"[ Submit ] Submit Reset go  [ pad ]",
		"edge",
		"────",
	]);
	await dom.dispose();
});

test("a button keeps its brackets while it has no border and no background of its own", async () => {
	const keeps = [
		"border: none",
		"background: none",
		"border: none; background: transparent; padding: 0 1ch",
		"border: 0 solid red",
		"border-radius: 4px",
		"background-color: #332532",
		"background-color: rgb(51, 37, 50)",
	];
	const loses = [
		"border: 1px solid",
		"border: none; border-bottom: 1px solid",
		"background: #246",
		"background-color: canvas",
		"background-color: buttonface",
		"background-color: rgba(51, 37, 50, 0.5)",
		"background-image: linear-gradient(red, blue)",
	];
	for (const root of ["html", "body"]) {
		const {dom} = await mount(
			`<style>${root} { background: #332532; }</style>${
				[...keeps, ...loses].map((style, index) =>
					`<button id=b${index} style="${style}">b</button>` + `<input type=submit id=i${index} style="${style}">`).join("")
			}`,
		);
		[...keeps, ...loses].forEach((style, index) => {
			const look = index < keeps.length ? "native" : "devolved";
			expect([style, used(dom, `b${index}`), used(dom, `i${index}`)])
				.toEqual([style, look, look]);
		});
		await dom.dispose();
	}
});

test("a button in Canvas keeps its brackets on a page with no background", async () => {
	const {dom, lines} = await mount(
		"<style>button { border: none; background: Canvas; }</style>" +
			"<button>a</button><button>b</button>",
	);
	expect(lines()).toEqual(["[ a ][ b ]"]);
	await dom.dispose();
});

test("a button's brackets stay while the pointer or the focus gives it a background", async () => {
	const {dom, terminal, lines} = await mount(
		"<style>button { border: none; background: none; }" +
			" button:hover, button:focus { background: #246; }" +
			" .row:hover button { border: 1px solid; }</style>" +
			"<div class=row><button id=a>a</button></div>",
	);
	(terminal.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
		"data",
		Buffer.from("\x1b[<35;3;1M"),
	);
	await inputDispatched();
	await nextFrame(dom);
	expect(dom.document.querySelector("#a:hover")).not.toBe(null);
	expect(used(dom, "a")).toBe("native");
	expect(lines().join("")).toContain("[ a ]");
	dom.document.getElementById("a")!.focus();
	await nextFrame(dom);
	expect(used(dom, "a")).toBe("native");
	await dom.dispose();
});

test("a button follows a change of the page's background", async () => {
	const {dom, lines} = await mount(
		"<style>body { background: #332532; } body.other { background: #000; }" +
			" button { border: none; background: #332532; }</style>" +
			"<button>a</button>",
	);
	expect(lines()).toEqual(["[ a ]"]);
	dom.document.body.className = "other";
	await nextFrame(dom);
	expect(lines()).toEqual(["a"]);
	dom.document.body.className = "";
	await nextFrame(dom);
	expect(lines()).toEqual(["[ a ]"]);
	dom.document.documentElement.style.background = "#111";
	await nextFrame(dom);
	expect(lines()).toEqual(["a"]);
	await dom.dispose();
});

// A textarea's border is a rule like any other, as a browser's is: a
// declaration of the page's replaces the side it names and no more, and
// the border stays under appearance: none.
test("a textarea keeps the default border on the sides the page does not set", async () => {
	const {dom, lines} = await mount(
		"<style>#b { background: #333; } #c { border-top: none; }" +
			" #d { appearance: none; }</style>" +
			"<textarea id=b rows=1 cols=3>b</textarea><br>-<br>" +
			"<textarea id=c rows=1 cols=3>c</textarea><br>-<br>" +
			"<textarea id=d rows=1 cols=3>d</textarea>",
		30,
		12,
	);
	expect(lines()).toEqual([
		"┌─────┐",
		"│ b   │",
		"└─────┘",
		"-",
		"│ c   │",
		"└─────┘",
		"-",
		"┌─────┐",
		"│ d   │",
		"└─────┘",
	]);
	await dom.dispose();
});

test("appearance: none takes each control's native appearance away", async () => {
	const html =
		"<button$>b</button>|<input type=submit$>|<input type=checkbox checked$>|" +
		"<input type=radio checked$>|<input type=range value=50 style=\"width: 5ch\"$>|" +
		"<select$><option>one</select>|<input value=v size=3$>|<br>" +
		"<textarea rows=1 cols=3$>t</textarea>";
	const plain = await mount(html.replaceAll("$", ""), 50);
	const area = ["┌─────┐", "│ t   │", "└─────┘"];
	expect(plain.lines()).toEqual([
		"[ b ]|[ Submit ]|[x]|(x)|━━●──|one ▾|v  |",
		...area,
	]);
	await plain.dom.dispose();
	const none = await mount(
		"<style>button, input, select, textarea { appearance: none; }</style>" +
			html.replaceAll("$", ""),
		50,
	);
	// A select keeps the width of its widest option and its icon's cells.
	expect(none.lines()).toEqual(["b|Submit|   |   |  ●  |one  |v  |", ...area]);
	await none.dom.dispose();
	const webkit = await mount(
		"<style>button, input, select, textarea { -webkit-appearance: none; }</style>" +
			html.replaceAll("$", ""),
		50,
	);
	expect(webkit.lines()).toEqual(none.lines());
	await webkit.dom.dispose();
});

test("a toggle, a range and a gauge keep their marks under a border or background of the page's", async () => {
	const {dom, lines} = await mount(
		"<style>input, meter, progress { background-color: #222; border-color: red; }</style>" +
			"<input type=checkbox checked>|<input type=radio>|" +
			"<input type=range value=50 style=\"width: 5ch\">|",
	);
	expect(lines()).toEqual(["[x]|( )|━━●──|"]);
	await dom.dispose();
});

test("a gauge draws nothing of its own under appearance: none", async () => {
	// A gauge's track and bar are backgrounds, which the screen's
	// attributes show.
	const paints = async (html: string): Promise<boolean> => {
		const {dom, terminal} = await mount(html);
		const painted = terminal.getScreenContents().includes("[48;");
		await dom.dispose();
		return painted;
	};
	expect(await paints("<meter value=0.5></meter>")).toBe(true);
	expect(await paints("<progress value=0.5></progress>")).toBe(true);
	expect(await paints("<meter value=0.5 style=\"appearance: none\"></meter>"))
		.toBe(false);
	expect(
		await paints("<progress value=0.5 style=\"appearance: none\"></progress>"),
	).toBe(false);
	expect(
		await paints(
			"<meter value=0.5 style=\"border: 0; background: none\"></meter>",
		),
	).toBe(true);
});

test("a control's look follows a change of class, of style and of sheet from one frame to the next", async () => {
	const {dom, lines} = await mount(
		"<style>.own { background-color: #246; } .bare { appearance: none; }" +
			" .dark button, .dark input, .dark textarea { background: #222; }</style>" +
			"<div id=wrap><button id=b>b</button> <input id=s type=submit> after<br>" +
			"<textarea id=t rows=1 cols=3>t</textarea></div>",
	);
	const {document} = dom;
	const native = ["[ b ] [ Submit ] after", "┌─────┐", "│ t   │", "└─────┘"];
	const frame = async (): Promise<string[]> => {
		await nextFrame(dom);
		return lines();
	};
	expect(lines()).toEqual(native);
	// A background alone is a change of paint anywhere else.
	document.getElementById("b")!.className = "own";
	expect(await frame()).toEqual(["b [ Submit ] after", ...native.slice(1)]);
	document.getElementById("s")!.className = "own";
	expect(await frame()).toEqual(["b Submit after", ...native.slice(1)]);
	document.getElementById("b")!.className = "";
	document.getElementById("s")!.className = "bare";
	expect(await frame()).toEqual(["[ b ] Submit after", ...native.slice(1)]);
	document.getElementById("s")!.className = "";
	expect(await frame()).toEqual(native);
	document.getElementById("wrap")!.className = "dark";
	expect(await frame()).toEqual(["b Submit after", ...native.slice(1)]);
	document.getElementById("wrap")!.className = "";
	expect(await frame()).toEqual(native);
	document.getElementById("b")!.style.background = "#222";
	expect(await frame()).toEqual(["b [ Submit ] after", ...native.slice(1)]);
	document.getElementById("b")!.removeAttribute("style");
	expect(await frame()).toEqual(native);
	const sheet = document.createElement("style");
	sheet.textContent = "input, textarea { background: #222; }";
	document.head.append(sheet);
	expect(await frame()).toEqual(["[ b ] Submit after", ...native.slice(1)]);
	sheet.textContent = "button { background: #222; }";
	expect(await frame()).toEqual(["b [ Submit ] after", ...native.slice(1)]);
	sheet.remove();
	expect(await frame()).toEqual(native);
	await dom.dispose();
});

test("a control in a shadow tree devolves by that tree's rules, and a slotted one by the page's", async () => {
	const {dom, lines} = await mount(
		"<style>.own { background: #246; }</style>" +
			"<div id=host><button class=own>slotted</button></div>",
	);
	const shadow = dom.document.getElementById("host")!
		.attachShadow({mode: "open"});
	shadow.innerHTML =
		"<style>.inner { background: #222; } ::slotted(.x) { background: red; }</style>" +
		"<button class=inner>inner</button> <button class=own>kept</button> <slot></slot>";
	await nextFrame(dom);
	expect(lines()).toEqual(["inner [ kept ] slotted"]);
	await dom.dispose();
});

test("a control in a frame's document devolves by that document's rules", async () => {
	const {dom, lines} = await mount(
		"<style>button { background: #246; }</style>" +
			"<iframe srcdoc=\"<style>.own { background: #222 }</style><button>in</button> <button class=own>own</button>\"" +
			" style=\"display: block; border: 0; width: 20ch; height: 1px\"></iframe>" +
			"<button>out</button>",
	);
	await nextFrame(dom);
	await nextFrame(dom);
	expect(lines()).toEqual(["[ in ] own", "out"]);
	await dom.dispose();
});

test("a state that restyles every element takes a control's brackets with its background", async () => {
	const {dom, lines} = await mount(
		// The argument reaches above its anchor, so the answer can change
		// anywhere and every style is dropped.
		"<style>#anchor:has(:is(.outer #c:checked)) ~ button { background-color: #246; }</style>" +
			"<div class=outer><span id=anchor><input type=checkbox id=c></span> " +
			"<button>b</button> <input type=submit></div>",
	);
	expect(lines()).toEqual(["[ ] [ b ] [ Submit ]"]);
	(dom.document.getElementById("c") as HTMLInputElement).checked = true;
	await nextFrame(dom);
	expect(lines()).toEqual(["[x] b [ Submit ]"]);
	(dom.document.getElementById("c") as HTMLInputElement).checked = false;
	await nextFrame(dom);
	expect(lines()).toEqual(["[ ] [ b ] [ Submit ]"]);
	await dom.dispose();
});

// An embedder's sheet and the built-in controls' own rules.

const CONTROLS =
	"<button>b</button>|<input type=checkbox checked>|<input size=3>|" +
	"<input type=range value=50 style=\"width: 5ch\">|<select><option>one</select>|" +
	"<meter id=m value=0.5 style=\"width: 2ch\"></meter>|";

// Only what lays the controls out on one line.
const BARE_SHEET =
	"style { display: none; } button, input, select, meter { display: inline-block; }" +
	" input, select { white-space: pre; } input[type=\"checkbox\" i] { width: 3ch; }";

test("under an embedder's sheet a control keeps the look its own rules draw", async () => {
	const {dom, lines} = await mount(CONTROLS, 50, 8, BARE_SHEET);
	expect(appearance(dom, "m")).toBe("auto");
	expect(lines()).toEqual(["b|[x]|   |━━●──|one ▾|  |"]);
	expect(getUsedAppearance(dom.document.getElementById("m")!)).toBe("native");
	await dom.dispose();
	const none = await mount(
		"<style>input, select, meter { appearance: none; }</style>" + CONTROLS,
		50,
		8,
		BARE_SHEET,
	);
	expect(none.lines()).toEqual(["b|   |   |  ●  |one  |  |"]);
	expect(getUsedAppearance(none.dom.document.getElementById("m")!))
		.toBe("primitive");
	await none.dom.dispose();
});

test("an embedder's sheet sets appearance over the controls' default", async () => {
	const {dom, lines} = await mount(
		CONTROLS,
		50,
		8,
		BARE_SHEET + " input[type=\"checkbox\" i] { appearance: none; }",
	);
	expect(lines()).toEqual(["b|   |   |━━●──|one ▾|  |"]);
	await dom.dispose();
});

test("an embedder's sheet may name the appearance pseudo-classes", async () => {
	const css =
		"button:-termdom-native-appearance::before { content: \"<\"; }" +
		" button:-termdom-native-appearance::after { content: \">\"; }" +
		" button:-termdom-primitive-appearance { margin-left: 1ch; }";
	const {dom, lines} = await mount(
		"<style>.own { background-color: #333; }</style>" +
			"<button>a</button>|<button class=own>b</button>|" +
			"<button style=\"appearance: none\">c</button>|",
		40,
		8,
		BARE_SHEET + " " + css,
	);
	expect(lines()).toEqual(["<a>|b| c|"]);
	await dom.dispose();
});

test("a rule inserted into the user-agent sheet may name them too", async () => {
	const {dom, lines} = await mount("<button>a</button>|");
	const sheet = dom.userAgentStyleSheet;
	sheet.insertRule(
		"button:-termdom-native-appearance::after { content: \" >\"; }",
		sheet.cssRules.length,
	);
	await nextFrame(dom);
	expect(lines()).toEqual(["[ a >|"]);
	await dom.dispose();
});

test("a button styled only while hovered keeps its brackets while hovered", async () => {
	const {dom, terminal, lines} = await mount(
		"<style>button:hover { background-color: #246; }</style><button>go</button>",
	);
	expect(lines()).toEqual(["[ go ]"]);
	const move = async (col: number): Promise<void> => {
		(terminal.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
			"data",
			Buffer.from(`\x1b[<35;${col};1M`),
		);
		await inputDispatched();
		await nextFrame(dom);
	};
	await move(3);
	expect(dom.document.querySelector("button:hover")).not.toBe(null);
	expect(lines()).toEqual(["[ go ]"]);
	await move(20);
	expect(lines()).toEqual(["[ go ]"]);
	await dom.dispose();
});

// A text field's native look is its Field background, a step off the
// terminal's, so an empty one shows. Brackets are a button's.
test("a text field no page has styled is shaded with Field, and gives it up as it devolves", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	dom.document.body.innerHTML =
		"<input size=6>|<br><input size=6 value=abc>|<br>" +
		"<input size=6 style=\"border-bottom: 1px solid\">|<br>" +
		"<input size=6 style=\"appearance: none\">|<br>" +
		"<input type=checkbox>|<button>b</button>|";
	dom.attach();
	await nextFrame(dom);
	const cell = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	const shaded = (row: number, col: number): boolean =>
		cell(row, col).isBgRGB();
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe("      |");
	for (let col = 0; col < 6; col++) {
		expect(shaded(0, col)).toBe(true);
		expect(shaded(1, col)).toBe(true);
	}
	expect(shaded(0, 6)).toBe(false);
	expect(shaded(2, 0)).toBe(false);
	expect(shaded(4, 0)).toBe(false);
	// The checkbox and the button keep their marks and no fill.
	expect(terminal.getPlainText().split("\n")[5].trimEnd()).toBe("[ ]|[ b ]|");
	expect(shaded(5, 1)).toBe(false);
	expect(shaded(5, 5)).toBe(false);
	await dom.dispose();
});

const ICON_BUTTON = "button { background: none; border: 0; padding: 0 }";

test("a styled button with nothing in it keeps its brackets, with its aria-label or title between them", async () => {
	const {dom, lines} = await mount(
		`<style>${ICON_BUTTON}</style>` +
			`<p><button id="a" aria-label="Toggle navigation"></button></p>` +
			`<p><button id="b" title="Search the site"> </button></p>` +
			`<p><button id="c" title="Title" aria-label="Label"></button></p>` +
			`<p><button id="d"></button></p>` +
			`<p><button id="e" aria-label="Ignored">Text</button></p>`,
	);
	expect(lines()).toEqual([
		"[ Toggle navigation ]",
		"[ Search the site ]",
		"[ Label ]",
		"[ ]",
		"[ Text ]",
	]);
	const used = (id: string) =>
		getUsedAppearance(dom.document.getElementById(id)!);
	expect(["a", "b", "c", "d", "e"].map(used)).toEqual([
		"native",
		"native",
		"native",
		"native",
		"native",
	]);
	await dom.dispose();
});

test("a styled button that gains or loses its content changes its look as one built with it", async () => {
	const steps: Array<[string, (button: HTMLButtonElement) => void]> = [
		["text appended", (button) => button.append("Go")],
		[
			"an element appended",
			(button) => button.append(button.ownerDocument.createElement("span")),
		],
		["text set", (button) => (button.textContent = "Go")],
	];
	for (const [, change] of steps) {
		const {dom, lines} = await mount(
			`<style>${ICON_BUTTON}</style><button id="b" aria-label="Go"></button>`,
		);
		expect(lines()).toEqual(["[ Go ]"]);
		const button = dom.document.getElementById("b") as HTMLButtonElement;
		change(button);
		await nextFrame(dom);
		const changed = lines();
		const fresh =
			await mount(`<style>${ICON_BUTTON}</style>${button.outerHTML}`);
		expect(changed).toEqual(fresh.lines());
		button.replaceChildren();
		await nextFrame(dom);
		expect(lines()).toEqual(["[ Go ]"]);
		await fresh.dom.dispose();
		await dom.dispose();
	}
	const {dom, lines} = await mount(
		`<style>${ICON_BUTTON}</style><button id="b" aria-label="Go">x</button>`,
	);
	const text = dom.document.getElementById("b")!.firstChild as Text;
	text.data = " ";
	await nextFrame(dom);
	expect(lines()).toEqual(["[ Go ]"]);
	text.data = "x";
	await nextFrame(dom);
	expect(lines()).toEqual(["[ x ]"]);
	await dom.dispose();
});

test("attr() in generated content reads the element's attribute, and follows it", async () => {
	const {dom, lines} = await mount(
		"<style>p::before { content: \"<\" attr(data-n) \"> \" }</style><p id=\"p\" data-n=\"1\">x</p><p>y</p>",
	);
	expect(lines()).toEqual(["<1> x", "<> y"]);
	dom.document.getElementById("p")!.setAttribute("data-n", "22");
	await nextFrame(dom);
	expect(lines()).toEqual(["<22> x", "<> y"]);
	await dom.dispose();
});

// A browser's Field is white on a light page. On a page that paints its
// own background, the field steps off that, not off the terminal's.
test("Field shades from the background a field stands on, and from the terminal's where the page paints none", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		colorScheme: "light",
	});
	dom.document.body.innerHTML =
		"<input id=\"own\" size=6>" +
		"<div style=\"background: #000; color: #eee\"><input id=\"dark\" size=6></div>" +
		"<div style=\"background: rgba(0, 0, 0, 0.5)\"><input id=\"see-through\" size=6></div>" +
		"<div style=\"background: #000\"><p style=\"background: Canvas\"><input id=\"canvas\" size=6></p></div>";
	dom.attach();
	await nextFrame(dom);
	const field = (id: string) =>
		dom.window.getComputedStyle(dom.document.getElementById(id)!)
			.backgroundColor;
	expect(field("own")).toBe("rgb(224, 224, 224)");
	expect(field("dark")).toBe("rgb(31, 31, 31)");
	expect(field("see-through")).toBe("rgb(224, 224, 224)");
	expect(field("canvas")).toBe("rgb(224, 224, 224)");
	const cell = (terminal as any).terminal.buffer.active.getLine(1).getCell(0);
	expect(cell.getBgColor()).toBe(0x1f1f1f);
	(dom.document.getElementById("dark")!.parentElement as HTMLElement).style
		.background = "#fff";
	await nextFrame(dom);
	expect(field("dark")).toBe("rgb(224, 224, 224)");
	expect(
		(terminal as any).terminal.buffer.active.getLine(1).getCell(0).getBgColor(),
	).toBe(0xe0e0e0);
	await dom.dispose();
});

// A page that escapes an internal name is still asking for it, and a
// colon it escapes belongs to the name before it.
test("CSS.supports() and @supports refuse an internal pseudo-class however it is escaped", async () => {
	const {dom, lines} = await mount(
		"<style>" +
			"@supports selector(:\\2d termdom-native-appearance) { p { display: none } }" +
			"@supports selector(.a\\:-termdom-native-appearance) { #b { color: red } }" +
			"</style><p>shown</p><b id=\"b\">b</b>",
	);
	const supports =
		(dom.window as any).CSS.supports as (text: string) => boolean;
	expect([
		supports("selector(:-termdom-native-appearance)"),
		supports("selector(:\\-termdom-native-appearance)"),
		supports("selector(:\\2d termdom-native-appearance)"),
		supports("selector(:\\2D TERMDOM-native-appearance)"),
		supports("selector(.a\\:-termdom-native-appearance)"),
	]).toEqual([false, false, false, false, true]);
	expect(lines()[0]).toBe("shown");
	expect(
		dom.window.getComputedStyle(dom.document.getElementById("b")!).color,
	).toBe("rgb(255, 0, 0)");
	await dom.dispose();
});

test("a button laid out as a grid or a column has no brackets", async () => {
	const {dom, lines} = await mount(
		"<style>button { border: 0; background: none }" +
			" .grid { display: grid; grid-template-columns: auto 1fr auto;" +
			" width: 20ch }" +
			" .column { display: flex; flex-direction: column }" +
			" .row { display: flex }</style>" +
			"<button id=a class=grid><i>*</i><b>Find</b><i>K</i></button>" +
			"<button id=b class=column><i>Top</i><i>Low</i></button>" +
			"<button id=c class=row><i>Star</i></button>" +
			"<button id=d style=\"display: inline-grid\">x</button>",
	);
	expect(lines()).toEqual([
		"*Find              K",
		"Top",
		"Low",
		"[Star]",
		"x",
	]);
	const button = dom.document.getElementById("c")!;
	button.className = "column";
	await nextFrame(dom);
	expect(lines()[3]).toBe("Star");
	button.className = "row";
	await nextFrame(dom);
	expect(lines()[3]).toBe("[Star]");
	dom.dispose();
});
