/**
 * Color Rendering Tests
 *
 * Tests to ensure CSS colors are properly converted to ANSI escape sequences
 * and that background colors render correctly without bleeding.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame, scriptReplies} from "./test-utils.js";

/**
 * How many cells of a painted row carry a background colour.
 *
 * A background is the one thing the row's text cannot report: the cells past
 * the last character hold a colour and a space, and reading the row as a
 * string turns them into trailing blanks that look the same either way. The
 * cells have to be counted.
 */
function backgroundCells(terminal: MockProcess, row: number): number {
	const line = (terminal as any).terminal.buffer.active.getLine(row);
	let count = 0;
	for (let x = 0; x < line.length; x++) {
		if (line.getCell(x)!.isBgRGB()) {
			count++;
		}
	}
	return count;
}

test("red foreground color renders correctly", async () => {
	const terminal = new MockProcess();
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;

	const div = document.createElement("div");
	div.textContent = "Red text";
	div.style.color = "red";
	document.body.appendChild(div);

	await nextFrame(dom);
	const snapshot = terminal.getScreenContents();

	// Verify red RGB color code
	expect(snapshot).toMatch(/\x1b\[38;2;255;0;0/); // Red RGB
	expect(snapshot).toContain("Red text");

	expect(snapshot).toMatchSnapshot();

	dom.dispose();
});

test("background colors fill full width", async () => {
	const terminal = new MockProcess();
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;

	const div = document.createElement("div");
	div.textContent = "Short text";
	div.style.backgroundColor = "red";
	div.style.display = "block";
	document.body.appendChild(div);

	await nextFrame(dom);
	const snapshot = terminal.getScreenContents();

	// Background should fill the entire line (80 chars)
	const lines = snapshot.split("\n");
	const coloredLine = lines.find((line) => line.includes("Short text"));

	expect(coloredLine).toMatch(/48;2;255;0;0/); // red background

	// A block box is as wide as its container, so the red runs the whole
	// width of the terminal and not just under the ten characters.
	expect(backgroundCells(terminal, 0)).toBe(80);

	expect(snapshot).toMatchSnapshot();

	dom.dispose();
});

test("mixed foreground and background colors", async () => {
	const terminal = new MockProcess();
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;

	const div = document.createElement("div");
	div.textContent = "Yellow text on blue background";
	div.style.color = "yellow";
	div.style.backgroundColor = "blue";
	div.style.display = "block";
	document.body.appendChild(div);

	await nextFrame(dom);
	const snapshot = terminal.getScreenContents();

	// Should have combined foreground and background codes
	expect(snapshot).toMatch(/38;2;255;255;0/); // yellow foreground
	expect(snapshot).toMatch(/48;2;0;0;255/); // blue background

	expect(snapshot).toMatchSnapshot();

	dom.dispose();
});

test("CSS color formats are handled correctly", async () => {
	const terminal = new MockProcess();
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;

	// RGB format
	const div1 = document.createElement("div");
	div1.textContent = "RGB color";
	div1.style.color = "rgb(255, 0, 0)";
	document.body.appendChild(div1);

	// Hex format
	const div2 = document.createElement("div");
	div2.textContent = "Hex color";
	div2.style.color = "#00ff00";
	document.body.appendChild(div2);

	// Named color
	const div3 = document.createElement("div");
	div3.textContent = "Named color";
	div3.style.color = "blue";
	document.body.appendChild(div3);

	await nextFrame(dom);
	const snapshot = terminal.getScreenContents();

	// Should produce blue RGB code
	expect(snapshot).toMatch(/38;2;0;0;255/); // Blue RGB
	expect(snapshot).toContain("Named color");

	expect(snapshot).toMatchSnapshot();

	dom.dispose();
});

test("style combinations work correctly", async () => {
	const terminal = new MockProcess();
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;

	const div = document.createElement("div");
	div.textContent = "Bold red text on yellow background";
	div.style.color = "red";
	div.style.backgroundColor = "yellow";
	div.style.fontWeight = "bold";
	div.style.display = "block";
	document.body.appendChild(div);

	await nextFrame(dom);
	const snapshot = terminal.getScreenContents();

	// Should have combined style codes
	expect(snapshot).toMatch(/;1m/); // bold (combined in sequence)
	expect(snapshot).toMatch(/38;2;255;0;0/); // red foreground
	expect(snapshot).toMatch(/48;2;255;255;0/); // yellow background

	expect(snapshot).toMatchSnapshot();

	dom.dispose();
});

test("inline elements do not extend background", async () => {
	const terminal = new MockProcess();
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;

	const span = document.createElement("span");
	span.textContent = "Inline text";
	span.style.backgroundColor = "green";
	document.body.appendChild(span);

	await nextFrame(dom);
	const snapshot = terminal.getScreenContents();

	expect(snapshot).toMatch(/48;2;0;128;0/); // green background

	// An inline box is as wide as its text, so the green stops with the
	// eleventh character rather than running out to the margin.
	expect(backgroundCells(terminal, 0)).toBe("Inline text".length);

	expect(snapshot).toMatchSnapshot();

	dom.dispose();
});

test("font-weight maps to the terminal's three weights", async () => {
	// The terminal has exactly three font weights and CSS names all three:
	// lighter/100-300 -> SGR faint (dim), bold/bolder/600+ -> SGR bold.
	// Numeric weights count too -- font-weight: 700 was previously not even
	// recognized as bold (only the literal string "bold" was).
	const terminal = new MockProcess({rows: 6, cols: 40});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;
	document.body.innerHTML = `
		<div style="font-weight: lighter">faint keyword</div>
		<div style="font-weight: 300">faint numeric</div>
		<div style="font-weight: 700">bold numeric</div>
		<div><small>small is faint by default</small></div>
	`;
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	expect(cellAt(0, 0).isDim()).toBeTruthy();
	expect(cellAt(1, 0).isDim()).toBeTruthy();
	expect(cellAt(2, 0).isBold()).toBeTruthy();
	expect(cellAt(2, 0).isDim()).toBeFalsy();
	expect(cellAt(3, 0).isDim()).toBeTruthy();

	dom.dispose();
});

test("a blockquote's left border covers margin rows and every paragraph", async () => {
	const terminal = new MockProcess({cols: 60, rows: 10});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	dom.document.head.innerHTML = `<style>
		blockquote { border-left: 1px solid #5f5f5f; padding-left: 1ch; margin-top: 1px; }
		p { margin-top: 1px; }
	</style>`;
	dom.document.body.innerHTML =
		"<div>Blockquote</div>" +
		"<blockquote><p>first quote line</p><p>second quote line</p></blockquote>";
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	// The first paragraph's margin-top collapses through the blockquote's
	// borderless top and escapes the box, so the bar starts AT the first text
	// row: text, gap, text -- rows 2-4 -- with the collapsed margin as bare
	// row 1 above the box.
	for (const row of [2, 3, 4]) {
		expect(cellAt(row, 0).getChars()).toBe("│");
	}
	expect(cellAt(1, 0)?.getChars() ?? "").not.toBe("│");
	expect(cellAt(5, 0)?.getChars() ?? "").not.toBe("│");
	dom.dispose();
});

test("each border side paints its own border color", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;

	document.body.innerHTML =
		"<style>#p { width: 6ch; border: 1px solid; " +
		"border-top-color: red; border-right-color: lime; " +
		"border-bottom-color: blue; border-left-color: yellow; }</style>" +
		"<div id=\"p\">x</div>";
	await nextFrame(dom);
	const snapshot = terminal.getScreenContents();

	expect(snapshot).toMatch(/38;2;255;0;0/); // top: red
	expect(snapshot).toMatch(/38;2;0;255;0/); // right: lime
	expect(snapshot).toMatch(/38;2;0;0;255/); // bottom: blue
	expect(snapshot).toMatch(/38;2;255;255;0/); // left: yellow

	dom.dispose();
});

test("system colors map onto the terminal palette", async () => {
	// A system color names whatever the user's environment says, which on a
	// terminal is the theme-resolved palette: GrayText the dim gray, the link
	// trio blue/magenta/red, Mark the yellow of a highlighter.
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;
	document.body.innerHTML = `
		<div style="color: GrayText">disabled</div>
		<div style="color: LinkText">link</div>
		<div style="color: VisitedText">visited</div>
		<div style="color: ActiveText">active</div>
		<div style="background-color: Mark">marked</div>
	`;
	await nextFrame(dom);
	const snapshot = terminal.getScreenContents();

	expect(snapshot).toMatch(/38;2;128;128;128/); // GrayText: bright black
	expect(snapshot).toMatch(/38;2;0;0;255/); // LinkText: blue
	expect(snapshot).toMatch(/38;2;255;0;255/); // VisitedText: magenta
	expect(snapshot).toMatch(/38;2;255;0;0/); // ActiveText: red
	expect(snapshot).toMatch(/48;2;255;255;0/); // Mark: yellow

	dom.dispose();
});

test("ButtonFace clears to the terminal's default background, and Field shades it", async () => {
	// ButtonFace stands for the terminal's own background: the box is
	// filled with no SGR background asserted, as Canvas is. Field, an
	// input's background, is a step off it, so an empty field shows.
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"background-color: ButtonFace; display: block\">button row</div>";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("button row");
	expect(terminal.getScreenContents()).not.toMatch(/48;2;/);
	document.body.innerHTML =
		"<div style=\"background-color: Field; display: block\">field row</div>";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toMatch(/48;2;/);
	dom.dispose();
});

test("SelectedItem paints inverse video, like the Highlight pair", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"background-color: SelectedItem; color: SelectedItemText\">" +
		"chosen</div>";
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	expect(cellAt(0, 0).isInverse()).toBeTruthy();

	dom.dispose();
});

test("deprecated system colors resolve through their modern equivalents", async () => {
	// CSS Color 4 keeps the desktop-era names as aliases: MenuText is
	// CanvasText, ThreeDFace is ButtonFace, InactiveCaptionText is GrayText.
	// The declarations are valid, read back as their keywords in lowercase,
	// and paint and compute as what they alias.
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;

	const div = document.createElement("div");
	div.textContent = "inactive";
	div.style.color = "InactiveCaptionText";
	div.style.backgroundColor = "ThreeDFace";
	document.body.appendChild(div);
	expect(div.style.color).toBe("inactivecaptiontext");
	expect(div.style.backgroundColor).toBe("threedface");
	expect(dom.window.getComputedStyle(div).color).toBe("rgb(128, 128, 128)");

	await nextFrame(dom);
	const snapshot = terminal.getScreenContents();
	expect(snapshot).toMatch(/38;2;128;128;128/); // GrayText's gray
	expect(snapshot).not.toMatch(/48;2;/); // ButtonFace: default background

	dom.dispose();
});

// Black is a color like any other, and the terminal's own is no color.
// A system color reads back as what the terminal's scheme puts there.
test("black paints black, and unstyled text the terminal's own color", async () => {
	for (const scheme of ["light", "dark"] as const) {
		const terminal = new MockProcess({rows: 4, cols: 20});
		const dom = new TermDOM({
			transport: terminal.transport,
			colorScheme: scheme,
		});
		const {document} = dom;
		document.body.innerHTML =
			"<div id=\"card\" style=\"background: #fff; color: #000\">card</div>" +
			"<div id=\"plain\">plain</div>";
		await nextFrame(dom);
		const cellAt = (row: number) =>
			(terminal as any).terminal.buffer.active.getLine(row).getCell(0);
		expect([cellAt(0).isFgRGB(), cellAt(0).getFgColor()]).toEqual([true, 0]);
		expect(cellAt(1).isFgDefault()).toBeTruthy();
		const plain = dom.window.getComputedStyle(
			document.getElementById("plain")!,
		);
		expect(plain.color).toBe(
			scheme === "light" ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)",
		);
		expect(
			dom.window.getComputedStyle(document.getElementById("card")!).color,
		).toBe("rgb(0, 0, 0)");
		dom.dispose();
	}
});

test("an inline background paints its fragments, not the box enclosing them", async () => {
	// An inline box that breaks across lines has a fragment on each of them.
	// Filling the rectangle that encloses those fragments covers the whole
	// width of every line it spans, erasing the neighbours that own those
	// cells -- the text before it on its first line, and after it on its last.
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;
	document.body.innerHTML =
		"<p>aaaaaaaaaa <span id=\"s\" style=\"background-color: #202020\">" +
		"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb</span> cccccccccc</p>";
	await nextFrame(dom);

	const text = terminal.getPlainText().split("\n");
	// Everything before the inline box on its first line survives.
	expect(text[0]).toContain("aaaaaaaaaa");
	// And everything after it on its last line.
	expect(text.join("\n")).toContain("cccccccccc");

	dom.dispose();
});

test("a Canvas box inside a colored parent clears to the default background", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"background-color: red; padding: 1px\">" +
		"<div style=\"background-color: Canvas\">inner</div></div>";
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	expect(cellAt(0, 0).getBgColor()).toBe(0xff0000);
	expect(cellAt(1, 1).getChars()).toBe("i");
	expect(cellAt(1, 1).isBgDefault()).toBeTruthy();
	expect(cellAt(1, 10).isBgDefault()).toBeTruthy();

	dom.dispose();
});

test("rgb() and hsl() take the modern space-separated syntax", async () => {
	const terminal = new MockProcess({rows: 12, cols: 40});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;
	document.body.innerHTML = `
		<div style="color: rgb(255 0 0)">a</div>
		<div style="color: rgb(0% 100% 0%)">b</div>
		<div style="color: rgb(0 0 255 / 50%)">c</div>
		<div style="color: rgba(255 0 255 / 0.5)">d</div>
		<div style="color: hsl(60 100% 50%)">e</div>
		<div style="color: hsl(180deg 100% 50% / 1)">f</div>
		<div style="color: hsl(0.5turn 100 50)">g</div>
		<div style="color: rgb(255, 128, 0)">h</div>
	`;
	await nextFrame(dom);

	const cellAt = (row: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(0);
	expect(cellAt(0).getFgColor()).toBe(0xff0000);
	expect(cellAt(1).getFgColor()).toBe(0x00ff00);
	expect(cellAt(2).getFgColor()).toBe(0x0000ff);
	expect(cellAt(3).getFgColor()).toBe(0xff00ff);
	expect(cellAt(4).getFgColor()).toBe(0xffff00);
	expect(cellAt(5).getFgColor()).toBe(0x00ffff);
	expect(cellAt(6).getFgColor()).toBe(0x00ffff);
	expect(cellAt(7).getFgColor()).toBe(0xff8000);

	dom.dispose();
});

test("a zero-alpha modern rgb() paints nothing", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"background-color: rgb(255 0 0 / 0)\">clear</div>";
	await nextFrame(dom);

	expect(terminal.getScreenContents()).toContain("clear");
	expect(terminal.getScreenContents()).not.toMatch(/48;2;/);

	dom.dispose();
});

test("a link paints in LinkText, underlined; a bare anchor is plain text", async () => {
	const terminal = new MockProcess({rows: 3, cols: 40});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	dom.document.body.innerHTML =
		"<a href=\"https://example.com\">link</a> <a>anchor</a>";
	await nextFrame(dom);

	const cellAt = (col: number) =>
		(terminal as any).terminal.buffer.active.getLine(0).getCell(col);
	expect(cellAt(0).getFgColor()).toBe(0x0000ff);
	expect(cellAt(0).isUnderline()).toBeTruthy();
	expect(cellAt(5).isFgDefault()).toBeTruthy();
	expect(cellAt(5).isUnderline()).toBeFalsy();
	dom.dispose();
});

// A translucent background is laid over what is under it, once: the box
// it is on, or the terminal's own background where the terminal has said
// what that is. Unsaid, a faint tint is left out rather than painted solid.
test("a translucent background blends over what is under it", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 4}).transport,
		colorDepth: "rgb",
	});
	const first = (html: string) => dom.renderANSI(html).split("\n")[0];
	expect(
		first(
			"<div style=\"background: #fff\">a <code>b</code> " +
		"<span style=\"background: rgba(0, 0, 0, 0.1)\">c</span></div>",
		),
	).toContain("48;2;229;229;229mc");
	expect(first("<div style=\"background: #fff\">a <code>b</code></div>"))
		.toContain("48;2;229;229;229mb");
	expect(first("<p style=\"margin: 0\">a <code>b</code></p>"))
		.not.toMatch(/48;2/);
	expect(first("<div style=\"background: rgba(255, 0, 0, 0.9)\">x</div>"))
		.toContain("48;2;255;0;0");
	dom.dispose();

	const terminal = new MockProcess({cols: 30, rows: 4});
	scriptReplies(terminal, [
		{ask: "\x1b]11;?\x1b\\", reply: "\x1b]11;rgb:ffff/ffff/ffff\x1b\\"},
	]);
	const live = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	live.document.body.innerHTML = "<p style=\"margin: 0\">a <code>b</code></p>";
	await live.attach();
	await nextFrame(live);
	const cell = (terminal as any).terminal.buffer.active.getLine(0).getCell(2);
	expect([cell.isBgRGB(), cell.getBgColor()]).toEqual([true, 0xe5e5e5]);
	live.dispose();
});

function backgroundAt(terminal: MockProcess, row: number, col: number): number {
	const cell = (terminal as any)
		.terminal.buffer.active.getLine(row)
		.getCell(col);
	return cell.isBgRGB() ? cell.getBgColor() : -1;
}

// Each canvas test runs at the top of the screen, and again under two
// rows a shell wrote, where the page is drawn in the flow below them and
// its fill must stop at the screen's bottom row.
async function mountPage(
	css: string,
	body = "<p>hi</p>",
	above = 0,
): Promise<{dom: TermDOM; terminal: MockProcess}> {
	const terminal = new MockProcess({cols: 20, rows: 6});
	if (above > 0) {
		(terminal as any).terminal.write("$ shell\r\n".repeat(above));
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	const dom = new TermDOM({
		transport: above > 0 ? terminal.sharedTransport : terminal.transport,
		colorDepth: "rgb",
		html:
			`<!DOCTYPE html><html><head><style>${css}</style></head>` +
			`<body>${body}</body></html>`,
	});
	dom.attach();
	await nextFrame(dom);
	return {dom, terminal};
}

for (const above of [0, 2]) {
	const where = above === 0 ? "" : ", under a prompt";
	// The page's first row, and the screen's last.
	const top = above;
	const bottom = 5;

	test(`the root's background fills the whole screen, past its content${where}`, async () => {
		const {dom, terminal} = await mountPage(
			"html{background:#ff0000}",
			undefined,
			above,
		);
		expect(backgroundAt(terminal, top, 19)).toBe(0xff0000);
		expect(backgroundAt(terminal, bottom, 0)).toBe(0xff0000);
		if (above > 0) {
			expect(backgroundAt(terminal, top - 1, 0)).toBe(-1);
		}
		dom.dispose();
	});

	test(`a body's background fills the screen when the root has none${where}`, async () => {
		const {dom, terminal} = await mountPage(
			"body{background:#0000ff;margin:2ch;height:2px}",
			undefined,
			above,
		);
		expect(backgroundAt(terminal, top, 0)).toBe(0x0000ff);
		expect(backgroundAt(terminal, bottom, 19)).toBe(0x0000ff);
		dom.dispose();
	});

	test(`with both set, the root fills the screen and the body its own box${where}`, async () => {
		const {dom, terminal} = await mountPage(
			"html{background:#ff0000} body{background:#0000ff;margin:0}",
			undefined,
			above,
		);
		expect(backgroundAt(terminal, top, 0)).toBe(0x0000ff);
		expect(backgroundAt(terminal, bottom, 0)).toBe(0xff0000);
		dom.dispose();
	});

	test(`a body that changes its background repaints the whole screen${where}`, async () => {
		const {dom, terminal} = await mountPage(
			"body{background:#0000ff}",
			undefined,
			above,
		);
		expect(backgroundAt(terminal, bottom, 10)).toBe(0x0000ff);
		dom.document.body.style.background = "#00ff00";
		await nextFrame(dom);
		expect(backgroundAt(terminal, top, 0)).toBe(0x00ff00);
		expect(backgroundAt(terminal, bottom, 10)).toBe(0x00ff00);
		dom.document.body.style.background = "transparent";
		await nextFrame(dom);
		expect(backgroundAt(terminal, bottom, 10)).toBe(-1);
		dom.dispose();
	});

	test(`a translucent body background is blended once, not twice${where}`, async () => {
		const {dom, terminal} = await mountPage(
			"html{background:transparent} body{background:rgb(0 0 255 / 50%)}",
			undefined,
			above,
		);
		expect(backgroundAt(terminal, top, 0)).toBe(
			backgroundAt(terminal, bottom, 0),
		);
		dom.dispose();
	});
}

test("a filled page under a prompt fills to the bottom row without scrolling, and redraws in place", async () => {
	const terminal = new MockProcess({cols: 20, rows: 8});
	(terminal as any).terminal.write("$ one\r\n$ two\r\n$ three\r\n");
	await new Promise((r) => setTimeout(r, 20));
	const dom = new TermDOM({
		transport: terminal.sharedTransport,
		colorDepth: "rgb",
		html:
			"<!DOCTYPE html><html><head><style>body{background:#0000ff;margin:0}</style></head>" +
			"<body><p id=t>first</p></body></html>",
	});
	await dom.attach();
	await nextFrame(dom);
	const buffer = (terminal as any).terminal.buffer.active;
	const line = (row: number) =>
		buffer.getLine(buffer.viewportY + row).translateToString(true).trimEnd();
	expect(buffer.baseY).toBe(0);
	expect(line(0)).toBe("$ one");
	expect(line(3)).toBe("first");
	expect(backgroundAt(terminal, 7, 0)).toBe(0x0000ff);
	dom.document.getElementById("t")!.textContent = "second";
	await nextFrame(dom);
	expect(buffer.baseY).toBe(0);
	expect(line(0)).toBe("$ one");
	expect(line(3)).toBe("second");
	dom.dispose();
});

test("color-mix() mixes in sRGB, linear sRGB, OKLab and OKLCh", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 4}).transport,
		colorDepth: "rgb",
	});
	const {document} = dom;
	const div = document.createElement("div");
	document.body.appendChild(div);
	const mix = (value: string) => {
		div.style.color = "";
		div.style.color = value;
		return dom.window.getComputedStyle(div).color;
	};
	expect(mix("color-mix(in srgb, red, blue)")).toBe("rgb(128, 0, 128)");
	expect(mix("color-mix(in srgb, red 25%, blue)")).toBe("rgb(64, 0, 191)");
	expect(mix("color-mix(in srgb, red 25%, blue 25%)")).toBe(
		"rgba(128, 0, 128, 0.5)",
	);
	expect(mix("color-mix(in srgb-linear, red, blue)")).toBe("rgb(188, 0, 188)");
	expect(mix("color-mix(in oklab, red, blue)")).toBe("rgb(140, 83, 162)");
	expect(mix("color-mix(in oklch, red, blue)")).toBe("rgb(186, 0, 194)");
	expect(mix("color-mix(in oklch longer hue, red, blue)")).toBe(
		"rgb(0, 147, 0)",
	);
	// Alpha is premultiplied, so a transparent side thins the color
	// without darkening it.
	expect(mix("color-mix(in oklab, rgb(10 20 30) 40%, transparent)")).toBe(
		"rgba(10, 20, 30, 0.4)",
	);
	dom.dispose();
});

test("a color-mix() of currentcolor mixes a system color and the root's", () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 4}).transport,
		colorDepth: "rgb",
		html:
			"<style>:root{color:color-mix(in srgb,currentcolor 50%,#f00)}" +
			"p{color:canvastext;" +
			"background-color:color-mix(in srgb,currentcolor 50%,#f00)}" +
			"</style><p>p</p>",
	});
	const {document, window} = dom;
	const p = document.querySelector("p")!;
	const mixed = "rgb(255, 128, 128)";
	expect(window.getComputedStyle(document.documentElement).color).toBe(mixed);
	expect(window.getComputedStyle(p).backgroundColor).toBe(mixed);
	dom.dispose();
});

test("a color-mix() of variables and currentcolor paints", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 4}).transport,
		colorDepth: "rgb",
	});
	const out = dom.renderANSI(
		"<style>:root{--muted:#0000ff}" +
			".a{background-color:color-mix(in oklab,var(--muted) 50%,#ff0000)}" +
			".b{color:#00ff00;" +
			"background-color:color-mix(in srgb,currentcolor 50%,#000)}" +
			"</style><div class=a>a</div><div class=b>b</div>",
	);
	expect(out).toContain("48;2;140;83;162m");
	expect(out).toContain("48;2;0;128;0m");
	dom.dispose();
});

test("the color functions of css-color-4 paint as the sRGB color they name", async () => {
	// The expectations are css-color-4's own examples and identities: its
	// #7d2329 in lab, lch, oklab and oklch, a white in each space, and
	// hwb()'s #00c3ff.
	const colors: Array<[string, number]> = [
		["lab(29.2345% 39.3825 20.0664)", 0x7d2329],
		["lch(52.2345% 72.2 56.2)", 0xc65d06],
		["oklab(40.101% 0.1147 0.0453)", 0x7d2329],
		["oklch(40.101% 0.12332 21.555)", 0x7d2329],
		["hwb(194 0% 0%)", 0x00c3ff],
		["hwb(0 50% 50%)", 0x808080],
		["color(srgb 1 0 0.5)", 0xff0080],
		["color(srgb-linear 0.5 0.5 0.5)", 0xbcbcbc],
		["color(display-p3 1 1 1)", 0xffffff],
		["color(a98-rgb 1 1 1)", 0xffffff],
		["color(prophoto-rgb 1 1 1)", 0xffffff],
		["color(rec2020 1 1 1)", 0xffffff],
		["color(xyz-d50 0.9642 1 0.8252)", 0xffffff],
		["color(xyz 0.9505 1 1.089)", 0xffffff],
		["rgb(from #7d2329 r g b)", 0x7d2329],
		["rgb(from #336699 calc(255 - r) g b)", 0xcc6699],
		["hsl(from red calc(h + 120) s l)", 0x00ff00],
		["lab(from #7d2329 l a b)", 0x7d2329],
		["color(from #7d2329 display-p3 r g b)", 0x7d2329],
	];
	const terminal = new MockProcess({cols: 20, rows: colors.length + 2});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	dom.document.body.innerHTML =
		colors
			.map(([color]) => `<div style="background: ${color}">a</div>`)
			.join("") +
		"<div style=\"background: linear-gradient(90deg, lab(100% 0 0), lab(100% 0 0))\">a</div>";
	await dom.attach();
	await nextFrame(dom);
	colors.forEach(([color, expected], row) => {
		expect([color, backgroundAt(terminal, row, 0)]).toEqual([color, expected]);
	});
	expect(backgroundAt(terminal, colors.length, 10)).toBe(0xffffff);
	dom.dispose();
});

test("a relative color is declared as the color it comes to, or not at all", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 4}).transport,
		colorDepth: "rgb",
	});
	const div = dom.document.createElement("div");
	dom.document.body.appendChild(div);
	div.style.color = "rgb(1, 2, 3)";
	div.style.color = "rgb(from bogus r g b)";
	expect(div.style.color).toBe("rgb(1, 2, 3)");
	div.style.color = "rgb(from rgb(16, 24, 39) r g b / 92%)";
	expect(div.style.color).toBe("rgba(16, 24, 39, 0.92)");
	dom.dispose();
});

test("a translucent fill tints the text it covers", async () => {
	const cases: Array<[
		page: string,
		cover: string,
		text: string,
		fg: number,
		bg: number,
	]> = [
		[
			"background: #fff; color: #c80000",
			"rgba(0, 0, 0, 0.5)",
			"p",
			0x650000,
			0x808080,
		],
		[
			"background: #fff; color: #c80000",
			"#000; opacity: 0.5",
			"p",
			0x650000,
			0x808080,
		],
		[
			"background: #fff; color: #c80000",
			"#000; opacity: 50%",
			"p",
			0x650000,
			0x808080,
		],
		["background: #fff; color: #c80000", "#000", " ", -1, 0],
		// The terminal's own colors: its background, and what stands out on it.
		["", "rgba(0, 0, 0, 0.5)", "p", 0, 0x808080],
	];
	const at = (terminal: MockProcess) => {
		const cell = (terminal as any).terminal.buffer.active.getLine(0).getCell(0);
		return {
			text: cell.getChars() || " ",
			fg: cell.isFgRGB() ? cell.getFgColor() : -1,
			bg: cell.isBgRGB() ? cell.getBgColor() : -1,
		};
	};
	const near = (a: number, b: number) => [16, 8, 0].every((shift) =>
		Math.abs(((a >> shift) & 0xff) - ((b >> shift) & 0xff)) <= 3);
	for (const [page, cover, text, fg, bg] of cases) {
		const terminal = new MockProcess({cols: 20, rows: 3});
		scriptReplies(terminal, [
			{ask: "\x1b]11;?\x1b\\", reply: "\x1b]11;rgb:ffff/ffff/ffff\x1b\\"},
		]);
		const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
		dom.document.body.innerHTML =
			`<div style="${page}">page</div>` +
			`<div style="position: fixed; inset: 0; background: ${cover}"></div>`;
		await dom.attach();
		await nextFrame(dom);
		const cell = at(terminal);
		expect([cover, cell.text]).toEqual([cover, text]);
		expect([cover, near(cell.bg, bg), cell.bg.toString(16)])
			.toEqual([cover, true, cell.bg.toString(16)]);
		if (text !== " ") {
			expect([cover, near(cell.fg, fg), cell.fg.toString(16)])
				.toEqual([cover, true, cell.fg.toString(16)]);
		}
		dom.dispose();
	}
});

test("opacity fades a gradient, and what an ellipsis stands on", async () => {
	const terminal = new MockProcess({cols: 20, rows: 3});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	dom.document.body.innerHTML =
		"<style>body { background: #fff } div { opacity: 0.5; width: 8ch }</style>" +
		"<div style=\"background: linear-gradient(#000, #000)\">&nbsp;</div>" +
		"<div style=\"background: radial-gradient(#000, #000)\">&nbsp;</div>" +
		"<div style=\"background: #000; overflow: hidden; text-overflow: ellipsis; " +
		"white-space: nowrap\">long text in here</div>";
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("long te\u2026");
	for (const row of [0, 1, 2]) {
		for (const col of [0, 7]) {
			const channel = backgroundAt(terminal, row, col) & 0xff;
			expect(Math.abs(channel - 0x80)).toBeLessThanOrEqual(3);
		}
	}
	dom.dispose();
});

test("opacity fades the backgrounds of what the box holds, and changes with it", async () => {
	const terminal = new MockProcess({cols: 20, rows: 3});
	const dom = new TermDOM({transport: terminal.transport, colorDepth: "rgb"});
	dom.document.body.innerHTML =
		"<div style=\"background: #fff; color: #000\">page text</div>" +
		"<div id=outer style=\"position: absolute; top: 0; left: 0; opacity: 0.5\">" +
		"<div style=\"background: #000; color: #fff; opacity: 0.5; width: 6ch\">" +
		"in</div></div>";
	await nextFrame(dom);
	const read = () => [0, 5].map((col) => backgroundAt(terminal, 0, col) & 0xff);
	// A quarter of black over white.
	for (const channel of read()) {
		expect(Math.abs(channel - 0xbf)).toBeLessThanOrEqual(3);
	}
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe("inge text");

	dom.document.getElementById("outer")!.style.opacity = "1";
	await nextFrame(dom);
	for (const channel of read()) {
		expect(Math.abs(channel - 0x80)).toBeLessThanOrEqual(3);
	}
	dom.dispose();
});

test("a fixed box repaints when the opacity of what holds it changes", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div id=box>box<b style=\"position: fixed; bottom: 0; left: 0\">fixed</b></div>";
	await nextFrame(dom);
	const last = () => terminal.getPlainText().split("\n")[3]?.trimEnd() ?? "";
	expect(last()).toBe("fixed");
	const box = dom.document.getElementById("box")!;
	box.style.opacity = "0";
	await nextFrame(dom);
	expect(last()).toBe("");
	box.style.opacity = "0.5";
	await nextFrame(dom);
	expect(last()).toBe("fixed");
	dom.dispose();
});
