/**
 * <textarea> as a UA shadow tree: the value is a real text node
 * (part="value") laid out by the NORMAL pipeline -- newlines and soft
 * wrapping come from white-space: pre-wrap, not from a widget painter.
 * What stays native is exactly what a browser also keeps native: caret
 * parking and key handling. The tree is as closed as an input's.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.js";

function type(terminal: MockProcess, data: string): Promise<void> {
	(terminal.stdin as any).emit("data", Buffer.from(data));
	// Input rides the transport's readable: delivery is a microtask away.
	return inputDispatched();
}

test("textarea renders its multiline value inside the bordered box", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.value = "first line\nsecond line";
	document.body.appendChild(textarea);
	await nextFrame(dom);

	const output = terminal.getPlainText();
	expect(output).toContain("first line");
	expect(output).toContain("second line");
	// Distinct rows, in order.
	const lines = output.split("\n");
	const firstRow = lines.findIndex((l) => l.includes("first line"));
	const secondRow = lines.findIndex((l) => l.includes("second line"));
	expect(secondRow).toBe(firstRow + 1);

	dom.dispose();
});

test("long lines soft-wrap at the content edge, as pre-wrap says", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.setAttribute("cols", "10");
	textarea.value = "aaaa bbbb cccc";
	document.body.appendChild(textarea);
	await nextFrame(dom);

	const lines = terminal
		.getPlainText()
		.split("\n")
		.map((l) => l.replace(/[│┌┐└┘─]/g, "").trim())
		.filter(Boolean);
	expect(lines).toEqual(["aaaa bbbb", "cccc"]);

	dom.dispose();
});

test("typing edits the value; Enter inserts a newline", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const textarea = document.createElement("textarea");
	document.body.appendChild(textarea);
	textarea.focus();
	await nextFrame(dom);

	await type(terminal, "ab");
	await nextFrame(dom);
	await type(terminal, "\r"); // Enter
	await nextFrame(dom);
	await type(terminal, "cd");
	await nextFrame(dom);

	expect(textarea.value).toBe("ab\ncd");
	const output = terminal.getPlainText();
	expect(output).toContain("ab");
	expect(output).toContain("cd");

	dom.dispose();
});

test("the placeholder shows in an empty textarea and hides once typed", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.setAttribute("placeholder", "Say something");
	document.body.appendChild(textarea);
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("Say something");

	textarea.focus();
	await nextFrame(dom);
	await type(terminal, "x");
	await nextFrame(dom);
	const output = terminal.getPlainText();
	expect(output).not.toContain("Say something");
	expect(output).toContain("x");

	dom.dispose();
});

test("textarea internals are closed: no shadowRoot, attachShadow throws", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.value = "content";
	document.body.appendChild(textarea);
	await nextFrame(dom);

	expect(textarea.shadowRoot).toBeNull();
	expect(() => textarea.attachShadow({mode: "open"})).toThrow();

	dom.dispose();
});

test("rows and cols size the empty box, as in a browser", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.setAttribute("rows", "3");
	textarea.setAttribute("cols", "8");
	document.body.appendChild(textarea);
	await nextFrame(dom);

	const rect = textarea.getBoundingClientRect();
	expect(rect.height).toBe(5); // 3 content rows + 2 border rows
	expect(rect.width).toBe(12); // 8 content cols + 2 border + 2 padding

	dom.dispose();
});

// An empty value has no glyph to put the caret after. Its line is the
// control's content origin, not the empty value span's position, which
// an inline that follows its host's own placeholder reports as the
// host's top-right corner.
test("the caret parks at the content origin of an empty textarea", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	document.body.innerHTML =
		"<style>body { margin: 0; } textarea { width: 100%; }</style>" +
		"<div>line one</div><textarea rows=\"1\"></textarea>";
	document.querySelector("textarea")!.focus();
	await nextFrame(dom);
	await nextFrame(dom);

	// Border row 1, content row 2; border and padding, column 2.
	const buffer = (terminal as any).terminal.buffer.active;
	expect(buffer.cursorY).toBe(2);
	expect(buffer.cursorX).toBe(2);
	dom.dispose();
});

// In a flex row the textarea's measure counts its border in its height,
// and its layout node holds no border on that axis. Its content box is
// still inside the border.
test("the caret parks inside the border of an empty textarea in a flex row", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	document.body.innerHTML =
		"<style>body { margin: 0; }</style><div>line one</div>" +
		"<div style=\"display: flex\"><div>Body</div><textarea rows=\"2\">" +
		"</textarea></div>";
	document.querySelector("textarea")!.focus();
	await nextFrame(dom);
	await nextFrame(dom);

	// Border row 1, content row 2; "Body", border and padding, column 6.
	const buffer = (terminal as any).terminal.buffer.active;
	expect(buffer.cursorY).toBe(2);
	expect(buffer.cursorX).toBe(6);
	dom.dispose();
});

test("the caret parks at the multiline position; arrows move between lines", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const textarea = document.createElement("textarea");
	document.body.appendChild(textarea);
	textarea.focus();
	await nextFrame(dom);

	await type(terminal, "ab");
	await nextFrame(dom);
	await type(terminal, "\r");
	await nextFrame(dom);
	await type(terminal, "wxyz");
	await nextFrame(dom);

	// Caret after "wxyz" on the second content row. Content origin is
	// (2, 1+1): border+padding left, border top.
	const buffer = (terminal as any).terminal.buffer.active;
	expect(textarea.selectionStart).toBe(7); // "ab\nwxyz"
	expect(buffer.cursorY).toBe(2); // border row 0, "ab" row 1, "wxyz" row 2
	expect(buffer.cursorX).toBe(2 + 4); // border+padding, after "wxyz"

	// ArrowUp keeps the column where possible.
	await type(terminal, "\x1b[A");
	await nextFrame(dom);
	expect(textarea.selectionStart).toBe(2); // end of "ab" (column clamps)
	expect(buffer.cursorY).toBe(1);

	// ArrowDown returns to the second line.
	await type(terminal, "\x1b[B");
	await nextFrame(dom);
	expect(textarea.selectionStart).toBe(7);

	dom.dispose();
});

test("consecutive newlines: caret and arrows track blank lines exactly", async () => {
	// Blank lines own real (empty) layout fragments, and only the line
	// after a TRAILING newline is virtual -- offsets must come from the
	// value's own structure, not double-counted separators, or the caret
	// drifts a row per blank line.
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const textarea = document.createElement("textarea");
	document.body.appendChild(textarea);
	textarea.focus();
	await nextFrame(dom);

	await type(terminal, "a");
	await nextFrame(dom);
	await type(terminal, "\r\r"); // two Enters: a blank line, caret below it
	await nextFrame(dom);
	await type(terminal, "b");
	await nextFrame(dom);

	const buffer = (terminal as any).terminal.buffer.active;
	expect(textarea.value).toBe("a\n\nb");
	// Rows: border 0, "a" 1, blank 2, "b" 3. Content x starts at 2.
	expect(buffer.cursorY).toBe(3);
	expect(buffer.cursorX).toBe(3); // after "b"

	// Two more Enters: value ends with newlines; the caret sits on the
	// (virtual) empty last line, exactly one row below "b"'s successor.
	await type(terminal, "\r\r");
	await nextFrame(dom);
	expect(textarea.value).toBe("a\n\nb\n\n");
	expect(buffer.cursorY).toBe(5);
	expect(buffer.cursorX).toBe(2);

	// Walking up visits every line, blank ones included.
	await type(terminal, "\x1b[A");
	await nextFrame(dom);
	expect(textarea.selectionStart).toBe(5); // the "" line between b and end
	await type(terminal, "\x1b[A");
	await nextFrame(dom);
	expect(textarea.selectionStart).toBe(3); // start of "b" (goal column 0)
	await type(terminal, "\x1b[A");
	await nextFrame(dom);
	expect(textarea.selectionStart).toBe(2); // the blank line
	expect(buffer.cursorY).toBe(2);

	dom.dispose();
});

test("a trailing newline grows the box; the caret never touches the border", async () => {
	// The UA tree keeps a trailing <br> anchor after the value -- the same
	// trick a browser's editor uses -- so the empty last line a final Enter
	// creates is real, measured content: the box grows and the caret's row
	// stays strictly inside it.
	const terminal = new MockProcess({rows: 12, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const textarea = document.createElement("textarea");
	document.body.appendChild(textarea);
	textarea.focus();
	await nextFrame(dom);

	const buffer = (terminal as any).terminal.buffer.active;
	const bottomBorderRow = () =>
		Math.round(textarea.getBoundingClientRect().bottom) - 1;

	await type(terminal, "\r");
	await nextFrame(dom);
	expect(buffer.cursorY).toBeLessThan(bottomBorderRow());

	await type(terminal, "\r");
	await nextFrame(dom);
	// Three logical lines now (all empty): content grew past rows=2.
	expect(textarea.getBoundingClientRect().height).toBe(5);
	expect(buffer.cursorY).toBe(3);
	expect(buffer.cursorY).toBeLessThan(bottomBorderRow());

	// And typing on that last line lands where the caret promised.
	await type(terminal, "z");
	await nextFrame(dom);
	const row = buffer.getLine(3).translateToString(true);
	expect(row).toContain("z");

	dom.dispose();
});

test("the camera follows the caret as the textarea grows past the viewport", async () => {
	// Browser rule: EDITS keep the caret in view (scrolling away by wheel
	// stays allowed -- the camera only chases the caret on editing
	// actions). Grow a textarea past the terminal height and the camera
	// must follow the caret down, then back up on arrow travel.
	const terminal = new MockProcess({rows: 6, cols: 30});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const textarea = document.createElement("textarea");
	document.body.appendChild(textarea);
	textarea.focus();
	await nextFrame(dom);

	const buffer = (terminal as any).terminal.buffer.active;
	for (let i = 0; i < 8; i++) {
		await type(terminal, `line${i}\r`);
		await nextFrame(dom);
		// The caret's row stays on screen the whole way down. Its own
		// coordinates cannot say so -- the terminal clamps them into the
		// window whether the camera moved or not -- so the reading is the
		// line just typed, which sits directly above the caret's new one.
		const above = buffer.getLine(buffer.cursorY - 1)?.translateToString(true);
		expect(`${i}: ${above?.includes(`line${i}`)}`).toBe(`${i}: true`);
	}
	// The latest line is visible; the first has scrolled off.
	const text = () => terminal.getPlainText();
	expect(text()).toContain("line7");
	expect(text()).not.toContain("line0");

	// Travel back up: the camera follows the caret to the top.
	for (let i = 0; i < 9; i++) {
		await type(terminal, "\x1b[A");
		await nextFrame(dom);
	}
	await nextFrame(dom);
	expect(buffer.cursorY).toBeGreaterThanOrEqual(0);
	expect(text()).toContain("line0");
	expect(text()).not.toContain("line7");

	dom.dispose();
});

test("borders respect the camera: culled above the band, visible when scrolled to", async () => {
	// #setBorderCell wrote at raw DOCUMENT rows -- correct only at scroll 0.
	// Scrolled down, the off-screen top border stamped into the band's first
	// row (merging into whatever text lived there), and the bottom border
	// never painted even when the camera reached it.
	const terminal = new MockProcess({rows: 6, cols: 30});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const textarea = document.createElement("textarea");
	document.body.appendChild(textarea);
	textarea.focus();
	await nextFrame(dom);
	for (let i = 0; i < 7; i++) {
		await type(terminal, `line${i}\r`);
		await nextFrame(dom);
	}
	await nextFrame(dom);

	const buffer = (terminal as any).terminal.buffer.active;
	const row = (r: number) => buffer.getLine(r).translateToString(true);

	// Caret at the bottom: the camera sits past the box top. The band's
	// first row is CONTENT (side borders only), not a phantom top edge.
	expect(row(0)).not.toContain("┌");
	expect(row(0)).not.toContain("─");
	// The caret's row is the last content row; the bottom border is the
	// next document row -- scroll one more line into view by typing.
	await type(terminal, "tail");
	await nextFrame(dom);
	const screen = terminal.getPlainText();
	expect(screen).toContain("tail");
	expect(row(0)).not.toContain("┌");

	// Travel to the very top: the top border is real again, un-merged.
	for (let i = 0; i < 12; i++) {
		await type(terminal, "\x1b[A");
		await nextFrame(dom);
	}
	await nextFrame(dom);
	expect(row(0)).toContain("┌");
	expect(row(0)).not.toContain("line"); // border row is pure border
	expect(row(1)).toContain("line0");

	dom.dispose();
});

test("a long unbroken word wraps at the field edge -- overflow-wrap: break-word is the UA default", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.setAttribute("rows", "4");
	textarea.style.width = "20ch";
	textarea.value = "asdfasdfkasdjfalsdkfjasdlkfjasdlfkjasdlf";
	document.body.appendChild(textarea);
	await nextFrame(dom);

	// 20ch box minus border+padding = 16 content cells: no painted row may
	// run past the border column.
	const lines = terminal.getPlainText().split("\n");
	for (const line of lines) {
		expect(line.length).toBeLessThanOrEqual(20);
	}
	// And the whole word survives, spread across rows.
	const rejoined = lines.map((l) => l.replace(/[│┌┐└┘─ ]/g, "")).join("");
	expect(rejoined).toBe("asdfasdfkasdjfalsdkfjasdlkfjasdlfkjasdlf");

	dom.dispose();
});

test("the focused textarea paints its selection as inverse video", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.setAttribute("rows", "3");
	textarea.setAttribute("cols", "12");
	textarea.value = "alpha beta gamma";
	document.body.appendChild(textarea);
	textarea.focus();
	await nextFrame(dom);

	textarea.setSelectionRange(0, 16);
	await nextFrame(dom);
	expect(textarea.selectionStart).toBe(0);
	expect(textarea.selectionEnd).toBe(16);

	// The value rows paint inverse; the border does not.
	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	// Row 1 is the first content row; "alpha" starts past border+padding.
	expect(cellAt(1, 2).isInverse()).toBeTruthy();
	expect(cellAt(0, 0).isInverse()).toBeFalsy();

	dom.dispose();
});

test("a drag inside the textarea selects within its value", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.setAttribute("rows", "3");
	textarea.setAttribute("cols", "12");
	textarea.value = "alpha beta gamma";
	document.body.appendChild(textarea);
	await nextFrame(dom);

	// Content starts at col 3 (border + 1ch padding), row 2 (1-based).
	// Press on 'l' (offset 1), drag down a visual line: the focus lands
	// mid second line, all within the field's own selection.
	await type(terminal, "\x1b[<0;4;2M\x1b[<32;6;3M\x1b[<0;6;3m");
	await nextFrame(dom);
	expect(document.activeElement).toBe(textarea);
	expect(textarea.selectionStart).toBe(1);
	expect(textarea.selectionEnd).toBeGreaterThan(6); // into line two
	// The document's own selection stays out of it -- and is there to be
	// asked, so a missing selection is a failure rather than a pass.
	const selection = dom.window.getSelection();
	expect(selection).not.toBe(null);
	expect(selection!.isCollapsed).toBe(true);

	dom.dispose();
});

test("rows/cols size the CONTENT: removing the UA chrome shrinks the box", async () => {
	// rows and cols are content dimensions, as in a browser -- the box adds
	// whatever border and padding the cascade actually leaves on the element.
	// The UA must not bake its own chrome into constants an author cannot
	// unbake by writing `border: none`.
	const terminal = new MockProcess({rows: 10, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	// A stylesheet rather than inline styles: the inline route is covered in
	// styles.test.ts, and the UA defaults must yield to either.
	document.head.innerHTML = "<style>textarea { border: none; padding: 0; }</style>";
	const textarea = document.createElement("textarea");
	textarea.setAttribute("rows", "1");
	document.body.appendChild(textarea);
	await nextFrame(dom);

	const rect = textarea.getBoundingClientRect();
	expect(rect.height).toBe(1); // 1 content row, no chrome left to add
	expect(rect.width).toBe(20); // the cols default, no chrome left to add

	dom.dispose();
});

test("an author height beats the rows-derived content floor", async () => {
	const terminal = new MockProcess({rows: 10, cols: 60});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.setAttribute("rows", "5");
	textarea.style.height = "2px";
	document.body.appendChild(textarea);
	await nextFrame(dom);

	expect(textarea.getBoundingClientRect().height).toBe(2);

	dom.dispose();
});

test("a field doesn't inherit its parent's text-align, as HTML's rendering rules say", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<div style=\"text-align: center\"><textarea></textarea><input><select></select><p>p</p></div>" +
		"<p style=\"text-align: initial\">q</p>";
	const align = (selector: string) =>
		window.getComputedStyle(document.querySelector(selector)!).textAlign;
	expect(["textarea", "input", "select", "div p", "body > p"].map(align))
		.toEqual(["start", "start", "start", "center", "start"]);
	dom.dispose();
});

test("an empty field's cursor stands where its aligned text will start", async () => {
	const terminal = new MockProcess({rows: 6, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	document.body.innerHTML =
		"<style>body { margin: 0; } input { width: 20px; border: 0; padding: 0; }</style>" +
		"<input id=center style=\"text-align: center\"><br>" +
		"<input id=right style=\"text-align: right\"><p>below</p>";
	const buffer = (terminal as any).terminal.buffer.active;
	const cursor = async (id: string) => {
		(document.getElementById(id) as HTMLInputElement).focus();
		await nextFrame(dom);
		await nextFrame(dom);
		return [buffer.cursorX, buffer.cursorY];
	};
	expect(await cursor("center")).toEqual([10, 0]);
	expect(await cursor("right")).toEqual([19, 1]);
	const center = document.getElementById("center") as HTMLInputElement;
	center.focus();
	await type(terminal, "ab");
	await nextFrame(dom);
	await nextFrame(dom);
	expect(center.value).toBe("ab");
	expect([buffer.cursorX, buffer.cursorY]).toEqual([11, 0]);
	dom.dispose();
});

test("a flex item field in a centered flex container has its cursor after its text", async () => {
	const terminal = new MockProcess({rows: 6, cols: 80});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
	});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const {document} = dom;
	document.body.innerHTML =
		"<style>body { margin: 0; }</style>" +
		"<div style=\"display: flex; width: 400px; text-align: center\">" +
		"<textarea rows=1 style=\"flex: 1 0%; height: 16px; border: 0; padding: 0\"></textarea>" +
		"</div><p>below</p>";
	const textarea = document.querySelector("textarea")!;
	textarea.focus();
	await nextFrame(dom);
	await type(terminal, "asdf");
	await nextFrame(dom);
	await nextFrame(dom);
	const buffer = (terminal as any).terminal.buffer.active;
	const row = buffer.getLine(buffer.viewportY).translateToString(true);
	expect(textarea.value).toBe("asdf");
	expect(row.indexOf("asdf")).toBe(0);
	expect([buffer.cursorX, buffer.cursorY]).toEqual([4, 0]);
	dom.dispose();
});

test("cols and rows size a textarea wherever its box is", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({rows: 20, cols: 60}).transport,
		cellSize: {width: 8, height: 16},
	});
	const {document} = dom;
	const textarea = document.createElement("textarea");
	textarea.style.cssText = "border:0;padding:0";
	const parent = document.createElement("div");
	parent.append(textarea);
	document.body.append(parent);
	for (
		const [container, style] of [
			["", ""],
			["", "float:left"],
			["", "position:absolute"],
			["display:flex", ""],
			["display:grid;justify-items:start", ""],
		]
	) {
		parent.style.cssText = container;
		textarea.style.cssText = `border:0;padding:0;${style}`;
		textarea.cols = 7;
		textarea.rows = 3;
		await nextFrame(dom);
		expect([textarea.offsetWidth, textarea.offsetHeight]).toEqual([56, 48]);

		textarea.removeAttribute("cols");
		textarea.rows = 5;
		await nextFrame(dom);
		expect([textarea.offsetWidth, textarea.offsetHeight]).toEqual([160, 80]);
	}
	dom.dispose();
});
