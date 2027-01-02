/**
 * Non-terminal (piped) output.
 *
 * A stdout that is not a terminal -- a pipe, a file, a CI log -- has no viewport,
 * no cursor, no scrollback and no resize. It therefore has no fold, and none of
 * the problems that come with one: nothing to commit, nothing to freeze, nothing
 * to repair.
 *
 * It also cannot interpret cursor movement. The interactive frame would write
 * CUP, EL, DECSC and synchronised-output sequences straight into the file, which
 * is what used to happen: nothing checked stdout.isTTY, while the README promised
 * TermDOM "works in interactive terminals or piped output".
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {transportFromProcess} from "../src/internal/exchange.ts";
import {captureRawOutput, MockProcess, nextFrame} from "./test-utils.js";

/** Render to a non-terminal stdout and return exactly what was written. */
async function renderPiped(html: string, cols = 40): Promise<string> {
	const terminal = new MockProcess({cols, rows: 10});
	(terminal.stdout as any).isTTY = false;
	const written = captureRawOutput(terminal, {forward: false});

	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	dom.dispose();

	return written();
}

test("piped output contains no terminal control sequences", async () => {
	const output = await renderPiped("<div>hello</div><div>world</div>");

	// Every one of these would be garbage in a file.
	expect(output).not.toContain("\x1b[?25l"); // hide cursor
	expect(output).not.toContain("\x1b[?2026h"); // synchronised output
	expect(output).not.toContain("\x1b[K"); // erase line
	expect(output).not.toContain("\x1b7"); // save cursor
	expect(output).not.toContain("\x1b8"); // restore cursor
	expect(output).not.toMatch(/\x1b\[\d+;\d+H/); // cursor position
	expect(output).not.toMatch(/\x1b\[\d+C/); // cursor forward
});

test("piped output is the document, as plain lines", async () => {
	const output = await renderPiped("<div>hello</div><div>world</div>");
	const lines = output.replace(/\x1b\[[0-9;]*m/g, "").split("\n");

	expect(lines[0]).toBe("hello");
	expect(lines[1]).toBe("world");
});

test("layout still happens when piped -- a table is still a table", async () => {
	// The layout engine does not care whether stdout is a terminal. Only the
	// emitter does.
	const output = await renderPiped(
		"<table style=\"border-collapse:collapse\"><tr><td>a</td><td>b</td></tr></table>",
	);
	const lines = output.replace(/\x1b\[[0-9;]*m/g, "").split("\n");

	expect(lines[0]).toBe("┌───┬───┐");
	expect(lines[1]).toBe("│ a │ b │");
	expect(lines[2]).toBe("└───┴───┘");
});

test("lines are not padded out to the terminal width", async () => {
	// A file should not be full of trailing spaces.
	const output = await renderPiped("<div>hi</div>", 40);
	const line = output.replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0];

	expect(line).toBe("hi");
	expect(line.length).toBeLessThan(40);
});

test("a document taller than the terminal is emitted in full", async () => {
	// There is no viewport, so there is no fold and nothing is clipped or
	// committed. All 30 rows are simply printed.
	const html = Array.from({length: 30}, (_, i) => `<div>row ${i + 1}</div>`)
		.join("");
	const output = await renderPiped(html);
	const lines = output.replace(/\x1b\[[0-9;]*m/g, "").split("\n");

	expect(lines[0]).toBe("row 1");
	expect(lines[29]).toBe("row 30");
});

test("wide characters keep their columns in static output", async () => {
	// A wide grapheme occupies two buffer columns: its glyph cell and a
	// continuation. The continuation must not ALSO print as a space, or every
	// emoji shifts the rest of its line one column right.
	const output = await renderPiped("<div>🙂 ok</div><div>a🙂b end</div>");
	const stripped = output.replace(/\x1b\[[0-9;]*m/g, "");

	expect(stripped).toContain("🙂 ok");
	expect(stripped).toContain("a🙂b end");
});

// A pipe cannot be redrawn, so however many frames run, it gets the
// document once, when the session ends.
async function renderPipedFrames(
	stdoutIsTTY: boolean | undefined,
): Promise<string> {
	const terminal = new MockProcess({cols: 40, rows: 10});
	(terminal.stdout as any).isTTY = stdoutIsTTY;
	const written = captureRawOutput(terminal, {forward: false});
	const dom = new TermDOM({transport: terminal.transport});
	await dom.attach();
	dom.document.body.innerHTML = Array.from(
		{length: 20},
		(_, i) => `<p>row ${i + 1}</p>`,
	).join("");
	await nextFrame(dom);
	await new Promise((resolve) =>
		dom.window.requestAnimationFrame(() =>
			dom.window.requestAnimationFrame(resolve),
		),
	);
	await dom.dispose();
	return written();
}

test("an attached session prints the piped document once, whole", async () => {
	const output = await renderPipedFrames(false);
	expect(output.match(/row \d+/g)?.length).toBe(20);
	expect(output).toContain("row 20");
	expect(output.replace(/\x1b\[0m/g, "")).not.toMatch(/\x1b/);
});

test("print() with no argument takes the place of the print at the end", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	(terminal.stdout as any).isTTY = false;
	const written = captureRawOutput(terminal, {forward: false});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div>once</div>";
	await nextFrame(dom);
	await dom.print();
	await dom.dispose();
	expect(written().match(/once/g)?.length).toBe(1);
});

test("a stdout that does not say it is a terminal is a pipe", async () => {
	const output = await renderPipedFrames(undefined);
	expect(output.match(/row \d+/g)?.length).toBe(20);
	expect(output.replace(/\x1b\[0m/g, "")).not.toMatch(/\x1b/);
});

// A stream that fails is a terminal that is gone: the session closes as
// when its input ends, instead of crashing on the unhandled error.
test("a failing stdout closes the session instead of crashing", async () => {
	const {EventEmitter} = await import("node:events");
	const stdout = Object.assign(new EventEmitter(), {
		write: () => true,
		columns: 20,
		rows: 5,
		isTTY: false,
	});
	let exited: number | undefined;
	const transport = transportFromProcess({
		stdout,
		on: () => {},
		exit: ((code?: number) => {
			exited = code;
		}) as (code?: number) => never,
	});
	void transport.readable.getReader().read();
	await new Promise((resolve) => setTimeout(resolve, 0));
	const error = Object.assign(new Error("write EPIPE"), {code: "EPIPE"});
	stdout.emit("error", error);
	expect(await transport.closed).toEqual({});
	await new Promise((resolve) => setImmediate(resolve));
	expect(exited).toBe(0);
});

test("borders that touch join, where a band of rows ends too", async () => {
	for (const above of [0, 998]) {
		const output = await renderPiped(
			`<div style="height: ${above}em"></div>` +
				"<div style='border-bottom: 1px solid; width: 6ch'>" +
				"<div style='border-right: 1px solid; width: 3ch'>a<br>b</div></div>",
		);
		const lines = output.replace(/\x1b\[[0-9;]*m/g, "").split("\n");
		expect(lines.slice(above, above + 3)).toEqual(["a │", "b │", "──┴───"]);
	}
});

const PINNED =
	"<style>body { margin: 0 }</style>" +
	"<div style='position: sticky; top: 0; background: navy'>head</div>" +
	Array.from({length: 8}, (_, i) => `<div>row ${i}</div>`).join("") +
	"<div style='position: sticky; bottom: 0'>foot</div>" +
	"<div style='position: fixed; bottom: 0; width: 100%; background: navy'>" +
	"bar</div>" +
	"<div popover>menu</div><dialog>modal</dialog>";
const PRINTED = [
	"head",
	...Array.from({length: 8}, (_, i) => `row ${i}`),
	"foot",
];

async function readLines(terminal: MockProcess): Promise<string[]> {
	await new Promise<void>((resolve) => terminal.terminal.write("", resolve));
	const buffer = terminal.terminal.buffer.active;
	return Array.from(
		{length: buffer.length},
		(_, y) => buffer.getLine(y)!.translateToString(true).trimEnd(),
	).filter((line) => line !== "");
}

test("printed output leaves out fixed boxes and unsticks sticky ones", () => {
	const dom = new TermDOM({
		html: PINNED,
		transport: new MockProcess({cols: 20, rows: 5}).transport,
	});
	dom.document.querySelector<HTMLElement>("[popover]")!.showPopover();
	dom.document.querySelector("dialog")!.showModal();
	const output = dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "");
	expect(output.split("\n").map((line) => line.trimEnd()))
		.toEqual([...PRINTED, ""]);
	dom.dispose();
});

test("the page left at the end has no fixed boxes, and the live one does", async () => {
	const terminal = new MockProcess({cols: 20, rows: 5});
	const dom = new TermDOM({html: PINNED, transport: terminal.transport});
	dom.attach();
	dom.window.scrollTo(0, 3);
	await nextFrame(dom);
	const live = await readLines(terminal);
	expect(live[0]).toBe("head");
	expect(live[4]).toBe("bar");

	dom.renderANSI();
	dom.document.body.firstElementChild!.textContent = "HEAD";
	await nextFrame(dom);
	expect(await readLines(terminal)).toEqual(["HEAD", ...live.slice(1)]);

	await dom.dispose();
	expect(await readLines(terminal)).toEqual(["HEAD", ...PRINTED.slice(1)]);
});

test("a page of fixed boxes alone leaves nothing at the end", async () => {
	const terminal = new MockProcess({cols: 20, rows: 5});
	const dom = new TermDOM({
		html: "<div style='position: fixed; inset: 0'>app</div>",
		transport: terminal.transport,
	});
	dom.attach();
	await nextFrame(dom);
	expect(await readLines(terminal)).toEqual(["app"]);
	await dom.dispose();
	expect(await readLines(terminal)).toEqual([]);
});

test("a fullscreen page prints as the screen shows it", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({
		html:
			"<p>behind</p><div id='app'>app" +
			"<div style='position: fixed; bottom: 0'>bar</div></div>" +
			"<p>under</p>".repeat(6),
		transport: terminal.transport,
	});
	void dom.attach();
	await nextFrame(dom);
	const read = (): string[] =>
		dom
			.renderANSI()
			.replace(/\x1b\[[0-9;]*m/g, "")
			.split("\n")
			.map((line) => line.trimEnd(),
			);
	const flow = read();
	await dom.document.getElementById("app")!.requestFullscreen();
	await nextFrame(dom);
	expect(read()).toEqual(["app", "", "", "bar", ""]);
	await dom.document.exitFullscreen();
	expect(read()).toEqual(flow);
	await dom.dispose();
});

test("a fullscreen page that is piped prints when it closes", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	(terminal.stdout as any).isTTY = false;
	const written = captureRawOutput(terminal, {forward: false});
	const dom = new TermDOM({
		html: "<div id='app'>app</div>",
		transport: terminal.transport,
	});
	void dom.attach();
	await nextFrame(dom);
	await dom.document.getElementById("app")!.requestFullscreen();
	await nextFrame(dom);
	await dom.dispose();
	expect(written().match(/app/g)?.length).toBe(1);
});

test("a page with nothing on screen erases nothing at the end", async () => {
	const terminal = new MockProcess({cols: 20, rows: 5});
	const getWritten = captureRawOutput(terminal);
	const dom = new TermDOM({html: "<p>text</p>", transport: terminal.transport});
	dom.attach();
	await nextFrame(dom);
	dom.document.body.innerHTML = "";
	await nextFrame(dom);
	expect(getWritten()).toContain("text");
	const before = getWritten().length;
	await dom.dispose();
	expect(getWritten().slice(before)).not.toMatch(/\x1b\[[\d;]*[HJK]/);
});

test("a piped session that a signal ends still prints the document", async () => {
	for (const [signal, status] of [["SIGTERM", 143], ["SIGINT", 130]] as const) {
		const terminal = new MockProcess({cols: 40, rows: 10});
		(terminal.stdout as any).isTTY = false;
		(terminal.stdin as any).isTTY = false;
		const exits: unknown[] = [];
		(terminal as any).exit = (code: number) => exits.push(code);
		const written = captureRawOutput(terminal, {forward: false});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.innerHTML = "<p>still running</p>";
		await nextFrame(dom);
		expect(written()).toBe("");
		(terminal as any).emit(signal);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(written().match(/still running/g)?.length).toBe(1);
		expect(exits[0]).toBe(status);
	}
});
