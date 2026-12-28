/**
 * The modal dialog: the top layer as an author reaches it. Showing one
 * modally lifts it out of the flow it was written in and over everything the
 * document paints, dims the page behind it into its ::backdrop, takes the
 * clicks and the keys the page would have had, and gives all of it back on
 * close.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.js";

async function open(
	html: string,
	cols = 30,
	rows = 8,
): Promise<{terminal: MockProcess; dom: TermDOM; dialog: HTMLDialogElement}> {
	const terminal = new MockProcess({rows, cols});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	const dialog = dom.document.querySelector("dialog") as HTMLDialogElement;
	return {terminal, dom, dialog};
}

function press(terminal: MockProcess, data: string): Promise<void> {
	(terminal.stdin as any).emit("data", Buffer.from(data));
	// Input rides the transport's readable: delivery is a microtask away.
	return inputDispatched();
}

/* ------------------------------------------------------------- rendering */

test("a modal dialog paints over the page, centered in the viewport", async () => {
	const {terminal, dom, dialog} = await open(
		"<p>page one</p><p>page two</p><p>page three</p>" +
		"<dialog><p>Save?</p></dialog>",
	);
	dialog.showModal();
	await nextFrame(dom);

	const output = terminal.getPlainText();
	// The dialog's box is the only thing on screen, and it sits in the middle
	// of the viewport rather than where it was written.
	expect(output).not.toContain("page one");
	expect(output).toContain("Save?");
	// Centered to the cell: the gaps on either side differ by at most the one
	// cell an odd remainder cannot split.
	const rect = dialog.getBoundingClientRect();
	expect(Math.abs(rect.left - (30 - rect.right))).toBeLessThanOrEqual(1);
	expect(Math.abs(rect.top - (8 - rect.bottom))).toBeLessThanOrEqual(1);
	dom.dispose();
});

test("the backdrop covers the viewport, and an author's rules restyle it", async () => {
	const {terminal, dom, dialog} = await open(
		"<style>dialog::backdrop { background-color: transparent; }</style>" +
		"<p>page one</p><p>page two</p><dialog><p>Save?</p></dialog>",
	);
	dialog.showModal();
	await nextFrame(dom);

	// A transparent backdrop paints nothing, so the page it would have
	// cleared is still there under the dialog.
	const output = terminal.getPlainText();
	expect(output).toContain("page one");
	expect(output).toContain("Save?");
	dom.dispose();
});

test("show() leaves the dialog in the flow, with no backdrop", async () => {
	const {terminal, dom, dialog} =
		await open("<p>page one</p><dialog><p>Save?</p></dialog>");
	dialog.show();
	await nextFrame(dom);

	const output = terminal.getPlainText();
	expect(output).toContain("page one");
	expect(output).toContain("Save?");
	expect(dialog.matches(":modal")).toBe(false);
	// In flow means below the paragraph it follows, not centered over it.
	expect(dialog.getBoundingClientRect().top).toBeGreaterThan(0);
	dom.dispose();
});

test("closing gives the page back", async () => {
	const {terminal, dom, dialog} =
		await open("<p>page one</p><dialog><p>Save?</p></dialog>");
	dialog.showModal();
	await nextFrame(dom);
	expect(terminal.getPlainText()).not.toContain("page one");

	dialog.close("ok");
	await nextFrame(dom);
	const output = terminal.getPlainText();
	expect(output).toContain("page one");
	expect(output).not.toContain("Save?");
	expect(dialog.returnValue).toBe("ok");
	expect(dialog.open).toBe(false);
	dom.dispose();
});

/* ----------------------------------------------------------------- state */

test(":modal matches a dialog shown modally, and only while it is showing", async () => {
	const {dom, dialog} = await open("<dialog><p>Save?</p></dialog>");
	expect(dialog.matches(":modal")).toBe(false);

	dialog.showModal();
	expect(dialog.matches(":modal")).toBe(true);
	expect(dom.document.querySelectorAll("dialog:modal").length).toBe(1);

	dialog.close();
	expect(dialog.matches(":modal")).toBe(false);
	expect(dom.document.querySelectorAll(":modal").length).toBe(0);
	dom.dispose();
});

test("showModal refuses a dialog that is already showing, or is not connected", async () => {
	const {dom, dialog} = await open("<dialog><p>Save?</p></dialog>");
	dialog.show();
	expect(() => dialog.showModal()).toThrow(/already showing/);
	dialog.close();

	dialog.showModal();
	expect(() => dialog.showModal()).toThrow(/already showing/);
	// And a modal one refuses to be shown non-modally on top of itself.
	expect(() => dialog.show()).toThrow(/already showing modally/);
	dialog.close();

	const detached = dom.document.createElement("dialog") as HTMLDialogElement;
	expect(() => detached.showModal()).toThrow(/connected/);
	expect(detached.open).toBe(false);
	dom.dispose();
});

test("taking a modal dialog out of the document takes it out of the top layer", async () => {
	const {dom, dialog} = await open("<dialog><p>Save?</p></dialog>");
	dialog.showModal();
	dialog.remove();
	expect(dialog.matches(":modal")).toBe(false);
	dom.dispose();
});

/* ------------------------------------------------------------ modality */

test("a click outside a modal dialog lands on the dialog, not the page", async () => {
	const {dom, dialog} = await open(
		"<p id=\"page\">page one</p><dialog><p id=\"inside\">Save?</p></dialog>",
	);
	const {document} = dom;
	expect(document.elementFromPoint(0, 0)?.id).toBe("page");

	dialog.showModal();
	await nextFrame(dom);
	// The corner of the screen is the backdrop, whose hits are the dialog's.
	expect(document.elementFromPoint(0, 0)).toBe(dialog);
	// Inside it, the ordinary hit-test answers.
	const rect = dialog.getBoundingClientRect();
	expect(
		document.elementFromPoint(
			Math.round(rect.left + rect.width / 2),
			Math.round(rect.top + 1),
		)?.id,
	).toBe("inside");
	dom.dispose();
});

test("focus enters the dialog and Tab cannot leave it", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<button id=\"page\">page</button>" +
		"<dialog><button id=\"ok\">OK</button><button id=\"cancel\">Cancel</button></dialog>";
	dom.attach();
	await nextFrame(dom);
	const {document} = dom;
	const dialog = document.querySelector("dialog") as HTMLDialogElement;
	(document.getElementById("page") as HTMLElement).focus();

	dialog.showModal();
	await nextFrame(dom);
	// The dialog focusing steps put focus on the first control inside it.
	expect(document.activeElement?.id).toBe("ok");

	await press(terminal, "\t");
	expect(document.activeElement?.id).toBe("cancel");
	// Tab past the dialog's last control rests on nothing -- the blurred
	// stop -- and re-enters at its first control, never the page behind it.
	await press(terminal, "\t");
	expect(document.activeElement).toBe(document.body);
	await press(terminal, "\t");
	expect(document.activeElement?.id).toBe("ok");

	dialog.close();
	// Closing hands focus back to whatever had it when the dialog took it.
	expect(document.activeElement?.id).toBe("page");
	dom.dispose();
});

test("autofocus wins the dialog focusing steps", async () => {
	const {dom, dialog} = await open(
		"<dialog><button id=\"ok\">OK</button><button id=\"cancel\" autofocus>Cancel</button></dialog>",
	);
	dialog.showModal();
	expect(dom.document.activeElement?.id).toBe("cancel");
	dom.dispose();
});

test("a dialog with nothing focusable takes focus itself", async () => {
	const {dom, dialog} = await open("<dialog><p>Saving...</p></dialog>");
	dialog.showModal();
	expect(dom.document.activeElement).toBe(dialog);
	dom.dispose();
});

test("closing a dialog opened with show() gives focus back to the opener", async () => {
	const {dom, dialog} = await open(
		"<button id=\"page\">page</button>" +
		"<dialog><button id=\"ok\">OK</button></dialog>",
	);
	const {document} = dom;
	(document.getElementById("page") as HTMLElement).focus();

	dialog.show();
	// show() runs the dialog focusing steps too, not only showModal().
	expect(document.activeElement?.id).toBe("ok");

	dialog.close();
	expect(document.activeElement?.id).toBe("page");
	dom.dispose();
});

test("close falls back to the body when the opener left the document", async () => {
	const {dom, dialog} = await open(
		"<button id=\"page\">page</button>" +
		"<dialog><button id=\"ok\">OK</button></dialog>",
	);
	const {document} = dom;
	(document.getElementById("page") as HTMLElement).focus();

	dialog.showModal();
	expect(document.activeElement?.id).toBe("ok");

	document.getElementById("page")!.remove();
	expect(() => dialog.close()).not.toThrow();
	// Focus cannot stay inside the closed dialog or go to a gone opener.
	expect(document.activeElement).toBe(document.body);
	dom.dispose();
});

test("a headless document moves focus state through show and close", () => {
	// A parser is a window's, and the document it hands back has a window of
	// neither its own nor anyone else's -- which is the case under test.
	const {window} = new TermDOM({transport: new MockProcess().transport});
	const document = new window.DOMParser().parseFromString(
		"<!doctype html><button id=\"page\">page</button>" +
		"<dialog><button id=\"ok\">OK</button></dialog>",
		"text/html",
	);
	const dialog = (document as any).querySelector("dialog") as HTMLDialogElement;
	(document.getElementById("page") as any).focus();

	dialog.showModal();
	expect(document.activeElement?.id).toBe("ok");

	dialog.close();
	expect(document.activeElement?.id).toBe("page");
});

/* ----------------------------------------------------------------- keys */

test("Escape fires cancel and closes the topmost modal dialog", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<p>page</p><dialog><p>Save?</p></dialog>";
	dom.attach();
	await nextFrame(dom);
	const dialog = dom.document.querySelector("dialog") as HTMLDialogElement;
	const seen: string[] = [];
	dialog.addEventListener("cancel", () => seen.push("cancel"));
	dialog.addEventListener("close", () => seen.push("close"));

	dialog.showModal();
	await nextFrame(dom);
	await press(terminal, "\x1b");

	expect(seen).toEqual(["cancel", "close"]);
	expect(dialog.open).toBe(false);
	dom.dispose();
});

test("a canceled cancel event keeps the dialog open", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<p>page</p><dialog><p>Save?</p></dialog>";
	dom.attach();
	await nextFrame(dom);
	const dialog = dom.document.querySelector("dialog") as HTMLDialogElement;
	dialog.addEventListener("cancel", (event: Event) => event.preventDefault());

	dialog.showModal();
	await nextFrame(dom);
	await press(terminal, "\x1b");

	expect(dialog.open).toBe(true);
	expect(dialog.matches(":modal")).toBe(true);
	dom.dispose();
});

test("Escape reaches no dialog while nothing is showing modally", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<p>page</p><dialog open><p>Save?</p></dialog>";
	dom.attach();
	await nextFrame(dom);
	const dialog = dom.document.querySelector("dialog") as HTMLDialogElement;

	await press(terminal, "\x1b");
	// A non-modal dialog is not a close request's target: it stays open.
	expect(dialog.open).toBe(true);
	dom.dispose();
});

test("a modal over an anchored session reserves the backdrop's rows", async () => {
	// The modal's ::backdrop paints the whole viewport, so the frame emits
	// viewport-height rows. Reserving less let those rows push the
	// terminal past its bottom -- a physical scroll no bookkeeping
	// recorded, after which the anchor lied by that amount and later
	// frames and the exit payout painted over the wrong rows.
	const terminal = new MockProcess({cols: 50, rows: 12});
	terminal.stdout.write("SHELL BANNER\r\n");
	const dom = new TermDOM({transport: terminal.sharedTransport});
	await dom.attach();
	const {document, window} = dom;
	document.body.innerHTML =
		"<main><div>row a</div><div>row b</div></main>" +
		"<dialog id=\"d\"><button>OK</button></dialog>";
	await nextFrame(dom);
	const anchored = window.screenTop;
	expect(anchored).toBeGreaterThan(0);

	const dialog = document.getElementById("d") as HTMLDialogElement;
	dialog.showModal();
	await nextFrame(dom);
	// The whole viewport is reserved: the anchor moved up through the
	// engine's own scroll, not the terminal's silent one.
	expect(window.screenTop).toBe(0);

	dialog.close();
	dialog.remove();
	await nextFrame(dom);
	const text = terminal.getVisibleText();
	expect(text.split("row a").length - 1).toBe(1);
	expect(text.split("row b").length - 1).toBe(1);
	dom.dispose();
});

test("a dialog focuses its first control that shows, or itself", async () => {
	const cases: Array<[string, string]> = [
		["<button hidden>a</button><button id=want>b</button>", "want"],
		["<button autofocus hidden>a</button><button id=want>b</button>", "want"],
		["<div hidden><button>a</button></div>", "dialog"],
	];
	for (const [content, want] of cases) {
		const {dom, dialog} = await open(
			`<button id=opener>o</button><dialog id=dialog>${content}</dialog>`,
		);
		const opener = dom.document.getElementById("opener")!;
		let blurs = 0;
		opener.addEventListener("blur", () => blurs++);
		opener.focus();
		dialog.showModal();
		expect(dom.document.activeElement!.id).toBe(want);
		expect(blurs).toBe(1);
		await nextFrame(dom);
		expect(dom.document.activeElement!.id).toBe(want);
		dom.dispose();
	}
});

test("a popover focuses its first autofocus control that shows", async () => {
	const {dom} = await open(
		"<div id=pop popover><button autofocus hidden>a</button>" +
		"<button id=want autofocus>b</button></div>",
	);
	dom.document.getElementById("pop")!.showPopover();
	expect(dom.document.activeElement!.id).toBe("want");
	dom.dispose();
});

test("a host that delegates focus passes over a hidden control", async () => {
	const {dom} = await open("<div id=host></div>");
	const host = dom.document.getElementById("host")!;
	const root = host.attachShadow({mode: "open", delegatesFocus: true});
	root.innerHTML = "<button hidden>a</button><button id=want>b</button>";
	host.focus();
	expect(root.activeElement?.id).toBe("want");
	dom.dispose();
});

test("the top layer draws the same on a scrolled page", async () => {
	const lines = Array.from({length: 60}, (_, i) => `<div>line ${i}</div>`);
	const {terminal, dom, dialog} = await open(
		`${lines.join("")}<dialog><p id=text>Save?</p>` +
			"<p style='position: relative'><button id=ok>OK</button></p></dialog>" +
			"<div id=pop popover>menu</div>",
		30,
		12,
	);
	const {document} = dom;
	const pop = document.getElementById("pop")!;
	const text = document.getElementById("text")!;
	const screens: string[] = [];
	const popRows: string[] = [];
	const pressed: string[] = [];
	document.addEventListener("click", (event) => {
		pressed.push((event.target as Element).id);
	});
	for (const top of [0, 25]) {
		document.defaultView!.scrollTo(0, top);
		await nextFrame(dom);
		dialog.showModal();
		await nextFrame(dom);
		screens.push(terminal.getVisibleText());
		const ok = document.getElementById("ok")!.getBoundingClientRect();
		await press(
			terminal,
			`\x1b[<0;${ok.x + 2};${ok.y + 1}M\x1b[<0;${ok.x + 2};${ok.y + 1}m`,
		);
		text.textContent = "Saved";
		await nextFrame(dom);
		screens.push(terminal.getVisibleText());
		text.textContent = "Save?";
		dialog.close();
		await nextFrame(dom);
		expect(document.defaultView!.scrollY).toBe(top);
		expect(terminal.getVisibleText().split("\n")[0].trim()).toBe(`line ${top}`);

		pop.showPopover();
		await nextFrame(dom);
		const rect = pop.getBoundingClientRect();
		popRows.push(
			terminal
				.getVisibleText()
				.split("\n")
				.slice(rect.top, rect.bottom)
				.map((row) => row.slice(rect.left, rect.right))
				.join("\n"),
		);
		pop.hidePopover();
		await nextFrame(dom);
	}
	expect(screens[0]).toContain("Save?");
	expect(screens[0]).toContain("OK");
	expect(screens[1]).toContain("Saved");
	expect(screens.slice(2)).toEqual(screens.slice(0, 2));
	expect(popRows[0]).toContain("menu");
	expect(popRows[1]).toBe(popRows[0]);
	expect(pressed).toEqual(["ok", "ok"]);
	dom.dispose();
});

test("a dialog stays put while the page scrolls behind it", async () => {
	const lines = Array.from({length: 60}, (_, i) => `<div>line ${i}</div>`);
	const {terminal, dom, dialog} = await open(
		"<style>dialog::backdrop { background-color: transparent }</style>" +
			`${lines.join("")}<dialog><p>Save?</p></dialog>`,
		30,
		9,
	);
	const window = dom.document.defaultView!;
	window.scrollTo(0, 20);
	dialog.showModal();
	await nextFrame(dom);
	const {top} = dialog.getBoundingClientRect();
	for (const row of [20, 21, 24, 23, 0]) {
		window.scrollTo(0, row);
		await nextFrame(dom);
		const rows = terminal.getVisibleText().split("\n");
		expect(rows[0].trim()).toBe(`line ${row}`);
		expect(rows[top + 1]).toContain("Save?");
	}
	dom.dispose();
});

test("a fullscreen element draws from the top on a scrolled page", async () => {
	const lines = Array.from({length: 60}, (_, i) => `<div>line ${i}</div>`);
	const {terminal, dom} = await open(
		`<div id=full>all of it</div>${lines.join("")}`,
	);
	const {document} = dom;
	document.defaultView!.scrollTo(0, 20);
	await nextFrame(dom);
	await document.getElementById("full")!.requestFullscreen();
	await nextFrame(dom);
	expect(terminal.getVisibleText().split("\n")[0].trim()).toBe("all of it");
	await document.exitFullscreen();
	await nextFrame(dom);
	expect(terminal.getVisibleText().split("\n")[0].trim()).toBe("line 19");
	dom.dispose();
});
