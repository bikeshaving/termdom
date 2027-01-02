/**
 * <select> as a UA shadow tree: a flat field in the input family showing
 * the selected option's label plus a dim ▾ indicator -- both real parts
 * in a UA-internal root, painted by the normal pipeline. Arrow keys move
 * the selection in place (no popup machinery to degrade), firing input
 * and change like a browser's closed select. Options never render: the
 * shadow tree replaces the light children in composition.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.js";

function type(terminal: MockProcess, data: string): Promise<void> {
	(terminal.stdin as any).emit("data", Buffer.from(data));
	// Input rides the transport's readable: delivery is a microtask away.
	return inputDispatched();
}

function makeSelect(document: Document): HTMLSelectElement {
	const select = document.createElement("select");
	select.innerHTML =
		"<option value=\"a\">Alpha</option>" +
		"<option value=\"b\" disabled>Beta</option>" +
		"<option value=\"c\">Gamma ray</option>";
	return select;
}

test("select renders the selected label and indicator, never the option list", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	await nextFrame(dom);

	const output = terminal.getPlainText();
	expect(output).toContain("Alpha");
	expect(output).toContain("▾");
	expect(output).not.toContain("Beta");
	expect(output).not.toContain("Gamma");

	dom.dispose();
});

test("the field is sized to the longest option label", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	await nextFrame(dom);

	// "Gamma ray" (9) + " ▾" (2)
	expect(select.getBoundingClientRect().width).toBe(11);

	dom.dispose();
});

test("arrows change the selection in place, skipping disabled options", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	const events: string[] = [];
	select.addEventListener("input", () => events.push("input"));
	select.addEventListener("change", () =>
		events.push(`change:${select.value}`),
	);
	select.focus();
	await nextFrame(dom);

	await type(terminal, "\x1b[B"); // ArrowDown: skips disabled Beta, lands on Gamma
	await nextFrame(dom);
	expect(select.value).toBe("c");
	expect(events).toEqual(["input", "change:c"]);
	expect(terminal.getPlainText()).toContain("Gamma ray");

	await type(terminal, "\x1b[B"); // ArrowDown at the end: stays
	await nextFrame(dom);
	expect(select.value).toBe("c");

	await type(terminal, "\x1b[A"); // ArrowUp: back to Alpha
	await nextFrame(dom);
	expect(select.value).toBe("a");
	expect(terminal.getPlainText()).toContain("Alpha");

	dom.dispose();
});

test("a focused select is drawn inverse, with no outline", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	await nextFrame(dom);
	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	expect(cellAt(0, 0).isInverse()).toBeFalsy();

	select.focus();
	await nextFrame(dom);
	expect(cellAt(0, 0).isInverse()).toBeTruthy();
	expect(cellAt(0, 0).isUnderline()).toBeFalsy();
	expect(cellAt(0, 0).isOverline()).toBeFalsy();

	dom.dispose();
});

test("select internals are closed: no shadowRoot, attachShadow throws", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	await nextFrame(dom);

	expect(select.shadowRoot).toBeNull();
	expect(() => select.attachShadow({mode: "open"})).toThrow();

	dom.dispose();
});

test("Space opens the picker in the top layer, over following content", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	const below = document.createElement("div");
	below.textContent = "content underneath the picker";
	document.body.appendChild(below);
	select.focus();
	await nextFrame(dom);

	await type(terminal, " ");
	await nextFrame(dom);
	const rows = terminal.getPlainText().split("\n");
	// The picker's bordered list covers the row the content held.
	expect(rows[1]).toContain("┌");
	expect(rows[2]).toContain("Alpha");
	expect(rows[3]).toContain("Beta");
	expect(rows[4]).toContain("Gamma ray");
	expect(rows[1]).not.toContain("underneath");

	dom.dispose();
});

test("picker: arrows highlight without committing; Enter commits and closes", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	const events: string[] = [];
	select.addEventListener("change", () => events.push(select.value));
	select.focus();
	await nextFrame(dom);

	await type(terminal, " ");
	await nextFrame(dom);
	await type(terminal, "\x1b[B"); // highlight moves (skips disabled Beta)...
	await nextFrame(dom);
	expect(select.value).toBe("a"); // ...but nothing committed yet
	expect(events).toEqual([]);

	await type(terminal, "\r"); // Enter commits Gamma and closes
	await nextFrame(dom);
	expect(select.value).toBe("c");
	expect(events).toEqual(["c"]);
	expect(terminal.getPlainText()).not.toContain("┌");

	dom.dispose();
});

test("picker: Escape dismisses without changing the value", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	select.focus();
	await nextFrame(dom);

	await type(terminal, " ");
	await nextFrame(dom);
	await type(terminal, "\x1b[B");
	await nextFrame(dom);
	await type(terminal, "\x1b"); // Escape
	await nextFrame(dom);
	expect(select.value).toBe("a");
	expect(terminal.getPlainText()).not.toContain("┌");

	dom.dispose();
});

test("picker: blurring the select closes it", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	select.focus();
	await nextFrame(dom);
	await type(terminal, " ");
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("┌");

	select.blur();
	await nextFrame(dom);
	expect(terminal.getPlainText()).not.toContain("┌");

	dom.dispose();
});

function click(terminal: MockProcess, col: number, row: number): Promise<void> {
	return type(terminal, `\x1b[<0;${col};${row}M\x1b[<0;${col};${row}m`);
}

test("picker: clicking the closed select opens it", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	await nextFrame(dom);

	await click(terminal, 2, 1);
	await nextFrame(dom);
	const output = terminal.getPlainText();
	expect(output).toContain("┌");
	expect(output).toContain("Gamma ray");

	dom.dispose();
});

test("picker: a click after the page scrolls picks the row under it", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = document.createElement("select");
	for (let i = 10; i < 40; i++) {
		select.appendChild(document.createElement("option")).textContent =
			`Country ${i}`;
	}
	const below = document.createElement("div");
	below.style.height = "60px";
	document.body.append(select, below);
	await nextFrame(dom);

	await click(terminal, 2, 1);
	await nextFrame(dom);
	await type(terminal, "\x1b[<65;3;5M\x1b[<65;3;5M");
	await nextFrame(dom);
	expect(dom.window.scrollY).toBeGreaterThan(0);
	const shown = terminal.getPlainText().split("\n")[4];
	await click(terminal, 3, 5);
	await nextFrame(dom);

	expect(shown).toContain(select.value);
	dom.dispose();
});

test("picker: clicking an option row commits it, fires change, and closes", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	let changed = "";
	select.addEventListener("change", () => (changed = select.value));
	await nextFrame(dom);

	await click(terminal, 2, 1);
	await nextFrame(dom);
	// Rows: 1 field, 2 border, 3 Alpha, 4 Beta, 5 Gamma ray, 6 border.
	await click(terminal, 3, 5);
	await nextFrame(dom);

	expect(select.value).toBe("c");
	expect(changed).toBe("c");
	expect(terminal.getPlainText()).not.toContain("┌");

	dom.dispose();
});

test("picker: a disabled row is inert; clicking the face again dismisses", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	await nextFrame(dom);

	await click(terminal, 2, 1);
	await nextFrame(dom);
	await click(terminal, 3, 4); // Beta, disabled -- no commit, stays open
	await nextFrame(dom);
	expect(select.value).toBe("a");
	expect(terminal.getPlainText()).toContain("┌");

	await click(terminal, 2, 1); // the closed face -- dismiss without change
	await nextFrame(dom);
	expect(select.value).toBe("a");
	expect(terminal.getPlainText()).not.toContain("┌");

	dom.dispose();
});

test("picker: the highlighted row is inverse video, the rest carry no underline", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	select.focus();
	await nextFrame(dom);
	await type(terminal, " "); // open at Alpha
	await nextFrame(dom);

	const cellAt = (row: number, col: number) =>
		(terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	// Rows: 0 field, 1 border, 2 Alpha (highlighted), 3 Beta, 4 Gamma ray.
	// The highlighted row paints SGR inverse -- the Highlight/HighlightText
	// UA pair -- across the row, not just under the label.
	expect(cellAt(2, 1).isInverse()).toBeTruthy();
	expect(cellAt(2, 6).isInverse()).toBeTruthy(); // past "Alpha": still the row
	// Unhighlighted rows are clean: the host's focus underline must not
	// inherit into the sheet.
	expect(cellAt(3, 1).isInverse()).toBeFalsy();
	expect(cellAt(3, 1).isUnderline()).toBeFalsy();
	expect(cellAt(4, 1).isUnderline()).toBeFalsy();

	dom.dispose();
});

function makeGroupedSelect(document: Document): HTMLSelectElement {
	const select = document.createElement("select");
	select.innerHTML =
		"<option value=\"none\">None</option>" +
		"<optgroup label=\"Fruit\">" +
		"<option value=\"apple\">Apple</option>" +
		"<option value=\"pear\" disabled>Pear</option>" +
		"</optgroup>" +
		"<optgroup label=\"Off\" disabled>" +
		"<option value=\"rock\">Rock</option>" +
		"</optgroup>";
	return select;
}

test("picker: a group is a heading with its options indented beneath it", async () => {
	const terminal = new MockProcess({rows: 12, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeGroupedSelect(document);
	document.body.appendChild(select);
	select.focus();
	await nextFrame(dom);
	await type(terminal, " ");
	await nextFrame(dom);

	const rows = terminal.getPlainText().split("\n");
	// Row 0 is the field, row 1 the picker's top border.
	expect(rows[2]).toContain("None");
	expect(rows[3]).toContain("Fruit");
	expect(rows[4]).toContain("  Apple");
	expect(rows[5]).toContain("  Pear");
	expect(rows[6]).toContain("Off");
	expect(rows[7]).toContain("  Rock");

	dom.dispose();
});

test("picker: a heading cannot be picked, and a disabled group is inert", async () => {
	const terminal = new MockProcess({rows: 12, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeGroupedSelect(document);
	document.body.appendChild(select);
	await nextFrame(dom);

	await click(terminal, 2, 1); // open
	await nextFrame(dom);
	await click(terminal, 3, 4); // the "Fruit" heading: not an option
	await nextFrame(dom);
	expect(select.value).toBe("none");
	expect(terminal.getPlainText()).toContain("┌");

	await click(terminal, 3, 8); // "Rock", inside the disabled group
	await nextFrame(dom);
	expect(select.value).toBe("none");
	expect(terminal.getPlainText()).toContain("┌");

	await click(terminal, 3, 5); // "Apple"
	await nextFrame(dom);
	expect(select.value).toBe("apple");
	expect(terminal.getPlainText()).not.toContain("┌");

	dom.dispose();
});

test("arrows skip a disabled group's options", async () => {
	const terminal = new MockProcess({rows: 12, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeGroupedSelect(document);
	document.body.appendChild(select);
	select.focus();
	await nextFrame(dom);

	await type(terminal, "\x1b[B"); // None -> Apple
	await nextFrame(dom);
	expect(select.value).toBe("apple");

	await type(terminal, "\x1b[B"); // Pear disabled, Rock's group disabled: stays
	await nextFrame(dom);
	expect(select.value).toBe("apple");

	dom.dispose();
});

test("selectedOptions is live over the selection, not just over the tree", async () => {
	const terminal = new MockProcess({rows: 12, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	// Detached: no UA tree reconciles behind a selection change, so nothing
	// but the selectedness itself moves what the collection revalidates on.
	const select = document.createElement("select");
	const options = ["a", "b", "c"].map((value) => {
		const option = document.createElement("option");
		option.value = value;
		option.textContent = value;
		select.appendChild(option);
		return option;
	});

	const selected = select.selectedOptions;
	expect(Array.from(selected).map((o: any) => o.value)).toEqual(["a"]);

	select.value = "c";
	expect(Array.from(selected).map((o: any) => o.value)).toEqual(["c"]);

	select.selectedIndex = 1;
	expect(Array.from(selected).map((o: any) => o.value)).toEqual(["b"]);

	(options[2] as any).selected = true;
	expect(Array.from(selected).map((o: any) => o.value)).toEqual(["c"]);

	dom.dispose();
});

test("picker: a select taken out of the document closes its picker", async () => {
	// Removal ends the interaction, as losing focus does -- and removal
	// takes the focus too, so a picker that outlived it would be an open
	// dropdown on an unfocused control.
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = makeSelect(document);
	document.body.appendChild(select);
	select.focus();
	await nextFrame(dom);
	await type(terminal, " ");
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("Gamma ray");

	select.remove();
	await nextFrame(dom);
	expect(terminal.getPlainText()).not.toContain("Gamma ray");

	document.body.appendChild(select);
	await nextFrame(dom);
	expect(document.activeElement).not.toBe(select);
	expect(terminal.getPlainText()).not.toContain("Gamma ray");
	expect(terminal.getPlainText()).toContain("Alpha");

	dom.dispose();
});

test("picker: grows to a grouped option wider than the field", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const select = document.createElement("select");
	select.innerHTML =
		"<optgroup label=\"group\">" +
		"<option>first</option>" +
		"<option selected>second, wider</option>" +
		"</optgroup>";
	document.body.appendChild(select);
	select.focus();
	await nextFrame(dom);
	await type(terminal, " ");
	await nextFrame(dom);
	// The field is the widest label plus its indicator. The indented option
	// is wider than that, and the picker takes the option's width.
	expect(terminal.getVisibleText().split("\n").slice(0, 5)).toEqual([
		"second, wider ▾",
		"┌───────────────┐",
		"│group          │",
		"│  first        │",
		"│  second, wider│",
	]);
	dom.dispose();
});

test("picker: an open picker follows its select when the select moves", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	const {document} = dom;
	const spacer = document.createElement("div");
	document.body.appendChild(spacer);
	const select = makeSelect(document);
	document.body.appendChild(select);
	select.focus();
	await nextFrame(dom);
	await type(terminal, " ");
	await nextFrame(dom);
	expect(terminal.getPlainText().split("\n")[1]).toContain("┌");
	spacer.textContent = "moved";
	await nextFrame(dom);
	const rows = terminal.getPlainText().split("\n");
	expect(rows[2]).toContain("┌");
	expect(rows[3]).toContain("Alpha");
	dom.dispose();
});

test("a closed select follows the text of its options", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: "<select><optgroup label=g><option>aaa</optgroup></select>",
	});
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("aaa ▾");
	const option = dom.document.querySelector("option")!;
	option.textContent = "bbb";
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("bbb ▾");
	(option.firstChild as Text).data = "ccc";
	await nextFrame(dom);
	expect(terminal.getPlainText()).toContain("ccc ▾");
	dom.dispose();
});

test("a select is as wide as its longest option, whatever changes it", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: "<select><option>a</option><optgroup></optgroup></select>",
	});
	await nextFrame(dom);
	const {document} = dom;
	const select = document.querySelector("select")!;
	const option = document.querySelector("option")!;
	const getWidth = (): number => select.getBoundingClientRect().width;
	const start = getWidth();
	option.textContent = "abc";
	expect(getWidth()).toBe(start + 2);
	(option.firstChild as Text).data = "abcd";
	expect(getWidth()).toBe(start + 3);
	option.label = "abcde";
	expect(getWidth()).toBe(start + 4);
	document.querySelector("optgroup")!.innerHTML = "<option>abcdef";
	expect(getWidth()).toBe(start + 5);
	select.options[1].remove();
	await nextFrame(dom);
	expect(getWidth()).toBe(start + 4);
	dom.dispose();
});

test("a disabled select shows its first option", async () => {
	for (const html of [
		"<select disabled><option disabled>no<option>yes</select>",
		"<fieldset disabled><select><option disabled>no<option>yes</select>" +
		"</fieldset>",
	]) {
		const terminal = new MockProcess({rows: 4, cols: 40});
		const dom = new TermDOM({transport: terminal.transport, html});
		await nextFrame(dom);
		expect(terminal.getPlainText()).toContain("yes ▾");
		expect(dom.document.querySelector("select")!.selectedIndex).toBe(1);
		dom.dispose();
	}
});

test("rules that test :checked follow an option, whatever selects it", async () => {
	const terminal = new MockProcess({rows: 4, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<style>:checked { color: red } p { color: blue } " +
			"form:has([value=c]:checked) + p { color: red }</style>" +
			"<form></form><p>p</p>";
	const form = document.querySelector("form")!;
	const select = makeSelect(document);
	form.append(select);
	const options = [...select.options];
	const isRed = (element: Element): boolean =>
		window.getComputedStyle(element).color === "rgb(255, 0, 0)";
	const expectRed = async (wanted: number): Promise<void> => {
		for (const read of ["before a frame", "after one"]) {
			expect([read, ...options.map(isRed)]).toEqual([
				read,
				...options.map((_option, index) => index === wanted),
			]);
			expect(isRed(document.querySelector("p")!)).toBe(
				wanted === 2 && options[2].isConnected,
			);
			await nextFrame(dom);
		}
	};
	await expectRed(0);
	select.selectedIndex = 2;
	await expectRed(2);
	select.value = "a";
	await expectRed(0);
	options[2].selected = true;
	await expectRed(2);
	form.reset();
	await expectRed(0);
	select.focus();
	await type(terminal, "\x1b[B");
	await expectRed(2);
	form.reset();
	await expectRed(0);
	options[0].remove();
	expect(isRed(options[2])).toBe(true);
	dom.dispose();
});
