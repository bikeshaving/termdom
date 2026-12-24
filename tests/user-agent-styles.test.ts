import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {canCreateRealms} from "../src/internal/realms.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.ts";

const withRealms = canCreateRealms() ? test : test.skip;

// 840 by 784 CSS pixels.
function webPage(userAgentStyles?: string): TermDOM {
	return new TermDOM({
		transport: new MockProcess({cols: 105, rows: 49}).transport,
		cellSize: {width: 8, height: 16},
		userAgentStyles,
	});
}

// The default sheet's rules as text, as an embedder reads them from an
// instance to build a replacement.
function defaultSheetText(keep: (rule: CSSRule) => boolean): string {
	const terminal = new MockProcess();
	const term = new TermDOM({transport: terminal.transport});
	const text = [...term.userAgentStyleSheet.cssRules]
		.filter(keep)
		.map((rule) => rule.cssText)
		.join("\n");
	term.dispose();
	return text;
}

function rows(terminal: MockProcess, count: number): string[] {
	const buffer = (terminal as any).terminal.buffer.active;
	return Array.from(
		{length: count},
		(_, row) => buffer.getLine(row).translateToString(true).trimEnd(),
	);
}

const SIZED = [
	"max-width: 26em; padding: 0 2em",
	"width: 26em; padding: 0 2em",
	"max-width: 26em; border: 16px solid",
	"height: 64px; padding: 16px 0",
];

async function measure(dom: TermDOM, extra = ""): Promise<number[]> {
	dom.document.body.innerHTML = SIZED.map((style) =>
		`<div style="${style}; ${extra}">x</div>`,
	).join("");
	await nextFrame(dom);
	const boxes = Array.from(dom.document.body.children, (element) =>
		element.getBoundingClientRect(),
	);
	return [boxes[0].width, boxes[1].width, boxes[2].width, boxes[3].height];
}

function deleteSizingRules(term: TermDOM): void {
	const sheet = term.userAgentStyleSheet;
	for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
		if ((sheet.cssRules[i] as CSSStyleRule).style?.boxSizing) {
			sheet.deleteRule(i);
		}
	}
}

test("under the default sheet boxes, ::before and ::after are border-box", async () => {
	const dom = webPage();
	expect(await measure(dom)).toEqual([416, 416, 416, 64]);
	dom.document.body.innerHTML =
		"<ul><li id=\"li\">x</li></ul><input id=\"input\" placeholder=\"p\">";
	await nextFrame(dom);
	const style = (id: string, pseudo?: string) =>
		dom.window.getComputedStyle(dom.document.getElementById(id)!, pseudo);
	expect(style("li").boxSizing).toBe("border-box");
	expect(style("li", "::before").boxSizing).toBe("border-box");
	expect(style("li", "::after").boxSizing).toBe("border-box");
	expect(style("li", "::marker").boxSizing).toBe("content-box");
	expect(style("li", "::selection").boxSizing).toBe("content-box");
	dom.dispose();
});

test("a control's part takes border-box from the * rule", () => {
	const term = new TermDOM();
	const sized = "width: 8ch; padding: 0 1ch; border: 1px solid";
	const output = term.renderANSI(
		`<style>input::placeholder { ${sized} }</style><input placeholder="ph">`,
	);
	const top = output.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "").split("\n")[0];
	expect(top.trimEnd()).toBe("┌──────┐");
	term.dispose();
});

test("box-sizing starts as content-box, which initial and all: initial give", async () => {
	const dom = webPage();
	dom.document.body.innerHTML =
		"<div id=\"a\" style=\"box-sizing: initial\"></div>" +
		"<div id=\"b\" style=\"all: initial\"></div>";
	await nextFrame(dom);
	const style = (id: string) =>
		dom.window.getComputedStyle(dom.document.getElementById(id)!);
	expect(style("a").boxSizing).toBe("content-box");
	expect(style("b").boxSizing).toBe("content-box");
	dom.dispose();
});

test("without the border-box rules boxes are sized as the web sizes them", async () => {
	const deleted = webPage();
	deleteSizingRules(deleted);
	const replaced = webPage(
		defaultSheetText((rule) => !rule.cssText.includes("box-sizing")),
	);
	for (const term of [deleted, replaced]) {
		expect(await measure(term)).toEqual([480, 480, 448, 96]);
		expect(await measure(term, "box-sizing: border-box"))
			.toEqual([416, 416, 416, 64]);
		term.dispose();
	}
});

test("a select's picker draws the same without the border-box rules", async () => {
	const draw = async (web: boolean): Promise<string[]> => {
		const terminal = new MockProcess({cols: 40, rows: 8});
		const dom = new TermDOM({transport: terminal.transport});
		if (web) {
			deleteSizingRules(dom);
		}
		void dom.attach();
		dom.document.body.innerHTML =
			"<select id=\"s\"><option>alpha<option>b</select>";
		await nextFrame(dom);
		dom.document.getElementById("s")!.focus();
		await nextFrame(dom);
		(terminal.stdin as any).emit("data", Buffer.from(" "));
		await inputDispatched();
		await nextFrame(dom);
		const screen = terminal.getPlainText().split("\n").slice(0, 5);
		dom.dispose();
		return screen;
	};
	const drawn = await draw(false);
	expect(drawn[2]).toBe("│alpha│");
	expect(await draw(true)).toEqual(drawn);
});

test("a sheet without the button rules draws a button without brackets", async () => {
	const draw = async (userAgentStyles?: string): Promise<string> => {
		const terminal = new MockProcess({cols: 20, rows: 2});
		const dom = new TermDOM({transport: terminal.transport, userAgentStyles});
		dom.document.body.innerHTML = "<button>Go</button>";
		await nextFrame(dom);
		const row = rows(terminal, 1)[0];
		dom.dispose();
		return row;
	};
	expect(await draw()).toBe("[ Go ]");
	expect(
		await draw(
			defaultSheetText(
				(rule) =>
					![
						"button:-termdom-native-appearance::before",
						"button:-termdom-native-appearance::after",
					].includes((rule as CSSStyleRule).selectorText),
			),
		),
	).toBe("Go");
});

test("deleting the button rules by selectorText takes the brackets away", async () => {
	const terminal = new MockProcess({cols: 20, rows: 2});
	const term = new TermDOM({transport: terminal.transport});
	const sheet = term.userAgentStyleSheet;
	for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
		const selector = (sheet.cssRules[i] as CSSStyleRule).selectorText;
		if (
			selector === "button:-termdom-native-appearance::before" ||
			selector === "button:-termdom-native-appearance::after"
		) {
			sheet.deleteRule(i);
		}
	}
	term.document.body.innerHTML = "<button>Go</button>";
	await nextFrame(term);
	expect(rows(terminal, 1)[0]).toBe("Go");
	term.dispose();
});

test("a rule inserted into the user-agent sheet sits beneath every author rule", async () => {
	const dom = webPage();
	const sheet = dom.userAgentStyleSheet;
	expect(sheet).toBeInstanceOf(dom.window.CSSStyleSheet);
	expect(sheet.cssRules.length).toBeGreaterThan(0);
	dom.document.head.innerHTML = "<style>p { color: rgb(0, 0, 255) }</style>";
	dom.document.body.innerHTML = "<p id=\"p\" class=\"note\">x</p><b id=\"b\">y</b>";
	await nextFrame(dom);
	const index = sheet.insertRule(
		"#p.note, #b { color: rgb(255, 0, 0) }",
		sheet.cssRules.length,
	);
	await nextFrame(dom);
	const color = (id: string) =>
		dom.window.getComputedStyle(dom.document.getElementById(id)!).color;
	expect(color("p")).toBe("rgb(0, 0, 255)");
	expect(color("b")).toBe("rgb(255, 0, 0)");
	sheet.deleteRule(index);
	await nextFrame(dom);
	expect(color("b")).toBe("rgb(255, 255, 255)");
	expect(dom.document.styleSheets.length).toBe(1);
	expect(() => {
		dom.document.adoptedStyleSheets = [sheet];
	}).toThrow();
	dom.dispose();
});

test("replaceSync replaces the user-agent sheet, and it takes no @import", async () => {
	const dom = webPage();
	const sheet = dom.userAgentStyleSheet;
	sheet.replaceSync("@import url(x.css); div { display: none }");
	expect(sheet.cssRules.length).toBe(1);
	expect(() => sheet.insertRule("@import url(x.css);", 0)).toThrow();
	dom.document.body.innerHTML = "<div id=\"d\">x</div><button id=\"b\">B</button>";
	await nextFrame(dom);
	const style = (id: string) =>
		dom.window.getComputedStyle(dom.document.getElementById(id)!);
	expect(style("d").display).toBe("none");
	expect(
		dom.window.getComputedStyle(
			dom.document.getElementById("b")!,
			"::before",
		).content,
	).toBe("normal");
	dom.dispose();
});

test("an edit to one TermDOM's user-agent sheet shows in no other", async () => {
	const edited = webPage();
	const other = webPage();
	edited.userAgentStyleSheet.insertRule("p { color: rgb(255, 0, 0) }", 0);
	expect(other.userAgentStyleSheet.cssRules.length).toBe(
		edited.userAgentStyleSheet.cssRules.length - 1,
	);
	const later = webPage();
	for (const dom of [edited, other, later]) {
		dom.document.body.innerHTML = "<p id=\"p\">x</p>";
		await nextFrame(dom);
	}
	const color = (dom: TermDOM) =>
		dom.window.getComputedStyle(dom.document.getElementById("p")!).color;
	expect(color(edited)).toBe("rgb(255, 0, 0)");
	expect(color(other)).toBe("rgb(255, 255, 255)");
	expect(color(later)).toBe("rgb(255, 255, 255)");
	expect(other.userAgentStyleSheet.cssRules[0].cssText).not.toContain("255");
	for (const dom of [edited, other, later]) {
		dom.dispose();
	}
});

test("an empty user-agent sheet leaves the built-in controls working", async () => {
	const terminal = new MockProcess({cols: 30, rows: 4});
	const dom = new TermDOM({transport: terminal.transport, userAgentStyles: ""});
	expect(dom.userAgentStyleSheet.cssRules.length).toBe(0);
	dom.document.body.innerHTML =
		"<input id=\"i\" placeholder=\"name\"><progress value=\"5\" max=\"10\"></progress>";
	await nextFrame(dom);
	const input = dom.document.getElementById("i") as HTMLInputElement;
	input.focus();
	input.value = "hello";
	await nextFrame(dom);
	expect(rows(terminal, 1)[0]).toContain("hello");
	const head = dom.window.getComputedStyle(dom.document.head);
	expect(head.display).toBe("inline");
	dom.dispose();
});

withRealms(
	"a frame's document takes its parent's user-agent sheet",
	async () => {
		const terminal = new MockProcess({cols: 40, rows: 6});
		const dom = new TermDOM({
			transport: terminal.transport,
			userAgentStyles: "p { display: block; font-weight: bold }",
		});
		dom.userAgentStyleSheet.insertRule("p { color: rgb(255, 0, 0) }", 1);
		dom.document.body.innerHTML =
			"<iframe srcdoc=\"<p id=p>inside</p><button id=b>B</button>\" style=\"display: block; border: 0; width: 20ch; height: 2px\"></iframe>";
		await nextFrame(dom);
		await nextFrame(dom);
		const frame = dom.document.querySelector("iframe")!;
		const document = frame.contentDocument!;
		const view = frame.contentWindow!;
		const style = view.getComputedStyle(document.getElementById("p")!);
		expect(style.fontWeight).toBe("700");
		expect(style.color).toBe("rgb(255, 0, 0)");
		expect(
			view.getComputedStyle(document.getElementById("b")!, "::before").content,
		)
			.toBe("normal");
		dom.dispose();
	},
);

test("renderANSI draws with the user-agent sheet of the TermDOM it renders for", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 2}).transport,
		userAgentStyles: "",
	});
	const text = dom
		.renderANSI("<button>Go</button>")
		.replace(/\x1b\[[\d;]*m/g, "");
	expect(text.trim()).toBe("Go");
	dom.dispose();
});

test("the userAgentStyles option is read once, when the TermDOM is made", async () => {
	const options = {
		transport: new MockProcess({cols: 20, rows: 2}).transport,
		userAgentStyles: "p { color: rgb(255, 0, 0) }",
	};
	const dom = new TermDOM(options);
	options.userAgentStyles = "p { color: rgb(0, 0, 255) }";
	dom.document.body.innerHTML = "<p id=\"p\">x</p>";
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(dom.document.getElementById("p")!).color)
		.toBe("rgb(255, 0, 0)");
	expect(() => new TermDOM({userAgentStyles: 1 as unknown as string}))
		.toThrow(TypeError);
	dom.dispose();
});

test("a list item the user-agent sheet makes of another element draws its marker", async () => {
	const terminal = new MockProcess({cols: 20, rows: 3});
	const dom = new TermDOM({transport: terminal.transport});
	dom.userAgentStyleSheet.insertRule(
		".item { display: list-item; list-style: disc inside }",
		dom.userAgentStyleSheet.cssRules.length,
	);
	dom.document.body.innerHTML = "<div class=\"item\">one</div>";
	await nextFrame(dom);
	expect(rows(terminal, 1)[0]).toBe("• one");
	dom.dispose();
});

test("rules inserted into the user agent sheet are read once, at the next read", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML = `<style>${
		Array.from({length: 2000}, (_, index) => `.c${index} .d { margin: 1px }`).join("\n")
	}</style>`;
	dom.document.body.innerHTML = "<p class=\"late\">text</p>";
	const paragraph = dom.document.querySelector("p")!;
	expect(dom.window.getComputedStyle(paragraph).color).not.toBe("rgb(1, 2, 3)");
	const sheet = dom.userAgentStyleSheet;
	const started = performance.now();
	for (let index = 0; index < 200; index++) {
		sheet.insertRule(`.u${index} { color: blue }`, sheet.cssRules.length);
	}
	sheet.insertRule(".late { color: rgb(1, 2, 3) }", sheet.cssRules.length);
	expect(dom.window.getComputedStyle(paragraph).color).toBe("rgb(1, 2, 3)");
	// A parse for each insert took over ten seconds.
	expect(performance.now() - started).toBeLessThan(3000);
	await dom.dispose();
});
