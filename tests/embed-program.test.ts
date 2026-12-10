/**
 * <embed type="application/x-pty"> taken by a ptyembed listener: the
 * listener is handed the embed as its program's terminal, a
 * TerminalTransport, and no pseudo-terminal is involved.
 */
import {expect, test} from "@b9g/libuild/test";

import {
	PTYEmbedEvent,
	TermDOM,
	type TerminalSize,
	type TerminalTransport,
} from "../src/index.ts";
import {type PTYSpawner, replaceSpawner} from "../src/internal/pty.ts";
import {findCollector, MockProcess, nextFrame, until} from "./test-utils.js";

// What a ptyembed listener does with each embed it takes.
type Runner = (
	src: string,
	transport: TerminalTransport,
) => void | Promise<void>;

// One program: what it read from its terminal, the sizes it was told, and
// whether its terminal closed under it.
interface Run {
	src: string;
	terminal: TerminalTransport;
	out: WritableStreamDefaultWriter<string>;
	written: string[];
	sizes: TerminalSize[];
	closes: number;
	inputEnded: boolean;
}

function createRun(
	src: string,
	terminal: TerminalTransport,
	options: {echo?: boolean} = {},
): Run {
	const run: Run = {
		src,
		terminal,
		out: terminal.writable.getWriter(),
		written: [],
		sizes: [],
		closes: 0,
		inputEnded: false,
	};
	run.out.write = ((write) => (chunk: string) => write(chunk).catch(() => {}))(
		run.out.write.bind(run.out),
	);
	void (async () => {
		const reader = terminal.readable.getReader();
		for (;;) {
			const {done, value} = await reader.read();
			if (done) {
				run.inputEnded = true;
				return;
			}
			run.written.push(value);
			if (options.echo) {
				void run.out.write(value);
			}
		}
	})();
	void (async () => {
		const reader = terminal.resizes.getReader();
		for (;;) {
			const {done, value} = await reader.read();
			if (done) {
				return;
			}
			run.sizes.push(value);
		}
	})();
	void terminal.closed.then(() => run.closes++);
	return run;
}

function programs(options: {echo?: boolean} = {}): {run: Runner; runs: Run[]} {
	const runs: Run[] = [];
	return {
		runs,
		run: (src, terminal) => {
			runs.push(createRun(src, terminal, options));
		},
	};
}

interface Mounted {
	dom: TermDOM;
	terminal: MockProcess;
	document: Document;
	heard: Event[];
	types(): string[];
	// How many times the system's pseudo-terminal was asked for a program.
	spawned(): number;
}

async function mount(html: string, runner: Runner | "shell"): Promise<Mounted> {
	let spawned = 0;
	const system: PTYSpawner = () => {
		spawned++;
		return {write() {}, resize() {}, kill() {}};
	};
	replaceSpawner(system);
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		ptyEmbeds: runner === "shell" ? "shell" : "none",
	});
	if (runner !== "shell") {
		dom.addEventListener("ptyembed", (event) => {
			event.preventDefault();
			try {
				const started = runner(event.src, event.transport);
				if (started) {
					event.waitUntil(started);
				}
			} catch (error) {
				event.waitUntil(Promise.reject(error));
			}
		});
	}
	const heard: Event[] = [];
	for (const type of ["load", "error", "close"]) {
		dom.document.addEventListener(type, (event) => heard.push(event), true);
	}
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	return {
		dom,
		terminal,
		document: dom.document,
		heard,
		types: () => heard.map((event) => event.type),
		spawned: () => spawned,
	};
}

function rowText(terminal: MockProcess, row: number): string {
	return (terminal as any)
		.terminal.buffer.active.getLine(row)
		.translateToString(true);
}

async function send(terminal: MockProcess, data: string): Promise<void> {
	(terminal.stdin as any).emit("data", Buffer.from(data));
	await new Promise((resolve) => setTimeout(resolve, 30));
}

async function settle(dom: TermDOM): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 30));
	await nextFrame(dom);
}

const EMBED =
	`<embed type="application/x-pty" src=" echo://one " width="10" height="2">`;

test("a function is called once, with the src and the embed as a terminal of its size, and its echo of the keys is drawn", async () => {
	const {run, runs} = programs({echo: true});
	const {dom, terminal, document, types, spawned} = await mount(EMBED, run);
	await until(() => types().includes("load"));
	expect(runs.length).toBe(1);
	const {src, terminal: given} = runs[0];
	expect({src, cols: given.cols, rows: given.rows}).toEqual({
		src: "echo://one",
		cols: 10,
		rows: 2,
	});
	expect([given.interactive, given.sharesScreen]).toEqual([true, false]);
	document.querySelector("embed")!.focus();
	await send(terminal, "hi");
	await until(() => rowText(terminal, 0) === "hi");
	expect(rowText(terminal, 0)).toBe("hi");
	expect(runs[0].written.join("")).toBe("hi");
	expect(runs[0].sizes).toEqual([]);
	expect(runs[0].closes).toBe(0);
	expect(types()).toEqual(["load"]);
	expect(spawned()).toBe(0);
	await dom.dispose();
});

test("a function's terminal starts at its box's size, not the size its attributes ask for", async () => {
	const {run, runs} = programs();
	const {dom, types} = await mount(
		`<embed type="application/x-pty" src="sh" width="30" height="6" style="display: block; width: 12px; height: 3px">`,
		run,
	);
	await until(() => types().includes("load"));
	expect([runs[0].terminal.cols, runs[0].terminal.rows]).toEqual([12, 3]);
	await settle(dom);
	expect(runs[0].sizes).toEqual([]);
	await dom.dispose();
});

test("an embed with no box starts its terminal at the size its attributes ask for, and one with an empty box at one cell", async () => {
	const sizes: Array<[string, number, number]> = [];
	const {run, runs} = programs();
	const {dom, document, types} = await mount(
		`<embed type="application/x-pty" src="hidden" width="30" height="6" style="display: none">` +
			`<embed type="application/x-pty" src="empty" style="display: block; width: 0; height: 0">`,
		(src, terminal) => {
			sizes.push([src, terminal.cols, terminal.rows]);
			run(src, terminal);
		},
	);
	await until(() => types().length === 2);
	expect(sizes).toEqual([["hidden", 30, 6], ["empty", 1, 1]]);
	document.querySelector("embed")!.style.display = "block";
	await until(() => runs[0].sizes.length > 0);
	await settle(dom);
	expect(runs[0].sizes).toEqual([]);
	await dom.dispose();
});

test("a paste, focus, the mouse and a resize reach a function's program as they reach a pseudo-terminal's", async () => {
	const {run, runs} = programs();
	const {dom, terminal, document, types} = await mount(
		"<button>b</button>" +
			`<embed type="application/x-pty" src="sh" width="10" height="3" style="display: block">`,
		run,
	);
	await until(() => types().includes("load"));
	const {out, written, sizes} = runs[0];
	const embed = document.querySelector("embed")!;
	embed.focus();
	await send(terminal, "\x1b[200~one\ntwo\x1b[201~");
	expect(written).toEqual(["one\rtwo"]);
	void out.write("\x1b[?2004h\x1b[?1004h\x1b[?1003h\x1b[?1006h");
	await settle(dom);
	await send(terminal, "\x1b[200~three\x1b[201~");
	expect(written.at(-1)).toBe("\x1b[200~three\x1b[201~");
	written.length = 0;
	document.querySelector("button")!.focus();
	embed.focus();
	await until(() => written.length >= 2);
	expect(written).toEqual(["\x1b[O", "\x1b[I"]);
	written.length = 0;
	const top = Math.round(embed.getBoundingClientRect().top);
	// No button held: the motion a program asks for with 1003.
	await send(terminal, `\x1b[<35;2;${top + 2}M`);
	await send(terminal, `\x1b[<35;3;${top + 2}M`);
	await send(terminal, `\x1b[<0;3;${top + 2}M`);
	await send(terminal, `\x1b[<0;3;${top + 2}m`);
	await until(() => written.length >= 4);
	expect(written).toEqual([
		"\x1b[<35;2;2M",
		"\x1b[<35;3;2M",
		"\x1b[<0;3;2M",
		"\x1b[<0;3;2m",
	]);
	embed.setAttribute("width", "20");
	await until(() => sizes.length > 0);
	expect(sizes).toEqual([{cols: 20, rows: 3}]);
	expect([runs[0].terminal.cols, runs[0].terminal.rows]).toEqual([20, 3]);
	embed.setAttribute("height", "5");
	await until(() => sizes.length > 1);
	expect(sizes.at(-1)).toEqual({cols: 20, rows: 5});
	await dom.dispose();
});

test("what a function's program asks its terminal is answered on the terminal's readable", async () => {
	const {run, runs} = programs();
	const {dom, types} = await mount(EMBED, run);
	await until(() => types().includes("load"));
	const {out, written} = runs[0];
	void out.write(
		"\x1b[c\x1b[18t\x1b[6n" + "\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\",
	);
	const answers = () => written.join("");
	await until(() => answers().includes("\x1b_Gi=31;OK"));
	expect(answers()).toMatch(/\x1b\[\?[\d;]+c/);
	expect(answers()).toContain("\x1b[8;2;10t");
	expect(answers()).toContain("\x1b[1;1R");
	expect(answers()).toContain("\x1b_Gi=31;OK\x1b\\");
	await dom.dispose();
});

test("a chunk may end inside an escape sequence, or between the characters of one", async () => {
	const {run, runs} = programs();
	const {dom, terminal, types} = await mount(EMBED, run);
	await until(() => types().includes("load"));
	const {out} = runs[0];
	for (const chunk of ["\x1b[", "31m", "é", "中", "\x1b[3", "2m!"]) {
		void out.write(chunk);
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	await until(() => rowText(terminal, 0).includes("!"));
	expect(rowText(terminal, 0)).toBe("é中!");
	await dom.dispose();
});

test("what a program wrote before its function returned is drawn after load, and two megabytes are read to their end", async () => {
	const runs: Run[] = [];
	const html =
		`<embed type="application/x-pty" src="sh" width="38" height="2" scrollback="0">`;
	const {dom, terminal, types} = await mount(html, async (src, given) => {
		const run = createRun(src, given);
		runs.push(run);
		void run.out.write("early\r\n");
		await new Promise((resolve) => setTimeout(resolve, 30));
	});
	await until(() => types().includes("load"));
	await until(() => rowText(terminal, 0) === "early");
	expect(rowText(terminal, 0)).toBe("early");
	const chunk = `${"x".repeat(30)}\r\n`.repeat(2048);
	for (let sent = 0; sent < 2 * 1024 * 1024; sent += chunk.length) {
		void runs[0].out.write(chunk);
	}
	void runs[0].out.write("the end of the burst\r\nlast");
	const drawn = () => rowText(terminal, 1).trim() === "last";
	for (let i = 0; i < 12 && !drawn(); i++) {
		await until(drawn);
	}
	expect([rowText(terminal, 0).trim(), rowText(terminal, 1).trim()]).toEqual([
		"the end of the burst",
		"last",
	]);
	await dom.dispose();
});

test("a program that closes its terminal's writable has exited cleanly, and its terminal closes once", async () => {
	const {run, runs} = programs();
	const {dom, document, heard, types} = await mount(EMBED, run);
	await until(() => types().includes("load"));
	void runs[0].out.write("bye");
	void runs[0].out.close();
	await until(() => types().includes("close"));
	const close = heard.at(-1) as CloseEvent;
	expect([close.code, close.wasClean, close.reason]).toEqual([0, true, ""]);
	await settle(dom);
	expect(runs[0].closes).toBe(1);
	expect(runs[0].inputEnded).toBe(true);
	expect(() => document.querySelector("embed")!.postMessage("x")).toThrow();
	await dom.dispose();
	expect(runs[0].closes).toBe(1);
});

test("a program that aborts its terminal's writable has exited uncleanly, with the reason", async () => {
	const {run, runs} = programs();
	const {dom, heard, types} = await mount(EMBED, run);
	await until(() => types().includes("load"));
	void runs[0].out.abort(new Error("connection reset")).catch(() => {});
	await until(() => types().includes("close"));
	const close = heard.at(-1) as CloseEvent;
	expect([close.code, close.wasClean, close.reason]).toEqual([
		1,
		false,
		"connection reset",
	]);
	await settle(dom);
	expect(runs[0].closes).toBe(1);
	await dom.dispose();
});

test("a program that writes anything but text has exited uncleanly", async () => {
	const {run, runs} = programs();
	const {dom, heard, types} = await mount(EMBED, run);
	await until(() => types().includes("load"));
	void runs[0].out.write(new Uint8Array(4) as never);
	await until(() => types().includes("close"));
	expect((heard.at(-1) as CloseEvent).wasClean).toBe(false);
	await settle(dom);
	expect(runs[0].closes).toBe(1);
	await dom.dispose();
});

test("close() ends the program with its status, after what it wrote last is drawn", async () => {
	const {run, runs} = programs();
	const {dom, terminal, heard, types} = await mount(EMBED, run);
	await until(() => types().includes("load"));
	for (const word of ["la", "st ", "word"]) {
		void runs[0].out.write(word);
	}
	runs[0].terminal.close({status: 3});
	runs[0].terminal.close({status: 4});
	await until(() => types().includes("close"));
	const close = heard.at(-1) as CloseEvent;
	expect([close.code, close.wasClean]).toEqual([3, true]);
	await settle(dom);
	expect(types().filter((type) => type === "close").length).toBe(1);
	expect(runs[0].closes).toBe(1);
	expect(rowText(terminal, 0)).toContain("last word");
	await dom.dispose();
});

test("removing the embed, changing its src and disposing the page each close the program's terminal once", async () => {
	const {run, runs} = programs();
	const {dom, document, types} = await mount(EMBED, run);
	await until(() => types().includes("load"));
	const embed = document.querySelector("embed")!;
	embed.setAttribute("src", "echo://two");
	await until(() => runs.length === 2);
	expect(runs[0].closes).toBe(1);
	expect(runs[0].inputEnded).toBe(true);
	expect(runs[1].src).toBe("echo://two");
	await until(() => types().length === 2);
	embed.remove();
	await until(() => runs[1].closes === 1);
	document.body.append(embed);
	await until(() => types().length === 3);
	expect(runs.length).toBe(3);
	expect(runs[2].closes).toBe(0);
	await dom.dispose();
	await until(() => runs[2].closes === 1);
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(runs.map((each) => each.closes)).toEqual([1, 1, 1]);
	expect(types()).toEqual(["load", "load", "load"]);
});

const REFUSALS: Array<[string, Runner, string]> = [
	[
		"throws",
		() => {
			throw new Error("no such host");
		},
		"no such host",
	],
	["rejects", () => Promise.reject(new Error("refused")), "refused"],
];

for (const [name, run, message] of REFUSALS) {
	test(`a function that ${name} fails the embed's start, closes its terminal, and the system runs nothing`, async () => {
		let given: TerminalTransport | null = null;
		let closed = false;
		const {dom, document, heard, types, spawned} = await mount(
			EMBED,
			(src, terminal) => {
				given = terminal;
				void terminal.closed.then(() => (closed = true));
				return run(src, terminal);
			},
		);
		await until(() => types().length > 0);
		await settle(dom);
		expect(types()).toEqual(["error"]);
		expect((heard[0] as ErrorEvent).message).toBe(message);
		expect(given).not.toBe(null);
		expect(closed).toBe(true);
		expect(spawned()).toBe(0);
		const embed = document.querySelector("embed")!;
		expect(() => embed.postMessage("x")).toThrow();
		// As an embed that cannot start: its box holds no screen.
		expect(embed.getBoundingClientRect().height).toBe(0);
		await dom.dispose();
	});
}

test("a program whose function settles after its embed was removed finds its terminal closed, and never loads", async () => {
	const runs: Run[] = [];
	let settleStart!: () => void;
	const {dom, document, terminal, types} = await mount(EMBED, (src, given) => {
		runs.push(createRun(src, given));
		return new Promise((resolve) => {
			settleStart = resolve;
		});
	});
	await until(() => runs.length === 1);
	document.querySelector("embed")!.remove();
	await until(() => runs[0].closes === 1);
	void runs[0].out.write("too late");
	settleStart();
	await settle(dom);
	expect(runs[0].closes).toBe(1);
	expect(terminal.getVisibleText()).not.toContain("too late");
	expect(types()).toEqual([]);
	await dom.dispose();
	expect(runs[0].closes).toBe(1);
});

test("a function that rejects after its embed's src changed does not stop the program that followed", async () => {
	const {run, runs} = programs({echo: true});
	let reject!: (error: Error) => void;
	const {dom, document, types} = await mount(EMBED, (src, terminal) =>
		src === "echo://one"
			? new Promise((_resolve, fail) => {
				reject = fail;
			})
			: run(src, terminal),
	);
	await until(() => reject !== undefined);
	const embed = document.querySelector("embed")!;
	embed.setAttribute("src", "echo://two");
	await until(() => types().includes("load"));
	reject(new Error("late"));
	await settle(dom);
	expect(types()).toEqual(["load"]);
	expect(runs[0].closes).toBe(0);
	embed.postMessage("still here");
	await until(() => runs[0].written.length > 0);
	expect(runs[0].written).toEqual(["still here"]);
	await dom.dispose();
});

test("what the embed sends before the function returns, and its last size, reach the program in order", async () => {
	const runs: Run[] = [];
	let settleStart!: () => void;
	const {dom, document, types} = await mount(EMBED, (src, given) => {
		return new Promise((resolve) => {
			settleStart = () => {
				runs.push(createRun(src, given));
				resolve();
			};
		});
	});
	await until(() => settleStart !== undefined);
	const embed = document.querySelector("embed")!;
	embed.postMessage("a");
	embed.postMessage("b");
	embed.setAttribute("width", "15");
	await settle(dom);
	settleStart();
	await until(() => types().includes("load"));
	await until(() => runs[0].written.length === 2);
	expect(runs[0].written).toEqual(["a", "b"]);
	await until(() => runs[0].sizes.length === 1);
	expect(runs[0].sizes).toEqual([{cols: 15, rows: 2}]);
	await dom.dispose();
});

test("load fires before anything the program wrote is drawn", async () => {
	const order: string[] = [];
	const {dom, document, types} = await mount("", (src, terminal) => {
		void createRun(src, terminal).out.write("\x1b]2;title\x07");
	});
	const embed = document.createElement("embed");
	embed.addEventListener("load", () => order.push("load"));
	embed.addEventListener("titlechange", () => order.push("titlechange"));
	embed.type = "application/x-pty";
	embed.setAttribute("src", "sh");
	document.body.append(embed);
	await until(() => order.length === 2);
	expect(order).toEqual(["load", "titlechange"]);
	expect(types()).toEqual(["load"]);
	await dom.dispose();
});

test("each embed gets a call and a terminal of its own, and an embed that may run nothing gets none", async () => {
	const {run, runs} = programs({echo: true});
	const {dom, terminal, document, types} = await mount(
		`<embed type="application/x-pty" src="a" width="10" height="1" style="display: block">` +
			`<embed type="application/x-pty" src="b" width="10" height="1" style="display: block">` +
			`<embed type="application/x-pty" src="  " width="10" height="1">` +
			`<embed type="text/plain" src="c" width="10" height="1">` +
			`<iframe srcdoc='<embed type="application/x-pty" src="framed">'></iframe>`,
		run,
	);
	await until(() => types().filter((type) => type === "load").length >= 2);
	await settle(dom);
	expect(runs.map((each) => each.src)).toEqual(["a", "b"]);
	expect(runs[0].terminal).not.toBe(runs[1].terminal);
	const embeds = document.querySelectorAll("embed");
	embeds[0].postMessage("first");
	embeds[1].postMessage("second");
	await until(() => rowText(terminal, 1) === "second");
	expect([rowText(terminal, 0), rowText(terminal, 1)]).toEqual([
		"first",
		"second",
	]);
	await dom.dispose();
});

test('a listener is one page\'s own: a page with "shell" beside it runs the system\'s program', async () => {
	const {run, runs} = programs();
	const {dom, types, spawned} = await mount(EMBED, run);
	await until(() => types().includes("load"));
	const terminal = new MockProcess({cols: 40, rows: 12});
	const other =
		new TermDOM({transport: terminal.transport, ptyEmbeds: "shell"});
	other.document.body.innerHTML = EMBED;
	await nextFrame(other);
	await until(() => spawned() === 1);
	expect(spawned()).toBe(1);
	expect(runs.length).toBe(1);
	await other.dispose();
	await dom.dispose();
});

// A TermDOM page as the program: the embed's terminal is its transport.
function pageProgram(html: string): {
	run: Runner;
	pages: TermDOM[];
	closes: () => number;
} {
	const pages: TermDOM[] = [];
	let closes = 0;
	const run: Runner = (_src, transport) => {
		const page = new TermDOM({transport, colorDepth: "rgb"});
		pages.push(page);
		void page.attach();
		page.document.body.innerHTML = html;
		void transport.closed.then(() => {
			closes++;
			void page.dispose();
		});
	};
	return {run, pages, closes: () => closes};
}

const HOVER_PAGE =
	"<style>#t:hover ~ #out { display: none }</style>" +
	`<p id="t">target here</p><p id="out">idle marker</p>`;

test("a TermDOM page given the embed as its transport probes it, is drawn, hovered and resized through it", async () => {
	const {run, pages, closes} = pageProgram(HOVER_PAGE);
	const {dom, terminal, document, types, spawned} = await mount(
		`<p>chrome</p><embed type="application/x-pty" src="page" width="30" height="6" style="display: block">`,
		run,
	);
	const visible = (): string => terminal.getVisibleText();
	await until(() => visible().includes("idle marker"));
	expect(visible()).toContain("target here");
	const inner = pages[0].window;
	expect([inner.innerWidth, inner.innerHeight]).toEqual([30, 6]);
	expect(types()).toEqual(["load"]);
	const page = pages[0].document;
	const embed = document.querySelector("embed")!;
	const box = embed.getBoundingClientRect();
	const target = page.getElementById("t")!.getBoundingClientRect();
	const col = Math.round(box.left + target.left) + 3;
	const row = Math.round(box.top + target.top) + 1;
	await send(terminal, `\x1b[<35;${col};${row}M`);
	await send(terminal, `\x1b[<35;${col + 1};${row}M`);
	await until(() => !visible().includes("idle marker"));
	expect(page.getElementById("t")!.matches(":hover")).toBe(true);
	embed.setAttribute("width", "24");
	await until(() => inner.innerWidth === 24);
	expect([inner.innerWidth, inner.innerHeight]).toEqual([24, 6]);
	embed.remove();
	await until(() => closes() === 1);
	expect(spawned()).toBe(0);
	await dom.dispose();
});

const CYCLES = 300;

test(`${CYCLES} embeds made and removed close ${CYCLES} terminals once each and keep none`, async () => {
	const collect = await findCollector();
	const closes: number[] = [];
	const refs: Array<WeakRef<object>> = [];
	let calls = 0;
	// A third are removed running, a third before the function settles,
	// a third before the function is called.
	const {dom, document, types} = await mount("", (_src, terminal) => {
		const index = calls++;
		void terminal.closed.then(() => {
			closes[index] = (closes[index] ?? 0) + 1;
		});
		// Whether a terminal was collected is only seen through a weak
		// reference, which is the thing under test.
		// eslint-disable-next-line no-restricted-globals
		refs.push(new WeakRef(terminal));
		return index % 2 === 0
			? undefined
			: new Promise<void>((resolve) => setTimeout(resolve, 2));
	});
	const cycle = async (index: number): Promise<void> => {
		const host = document.createElement("div");
		document.body.append(host);
		host.innerHTML =
			`<embed type="application/x-pty" src="tab ${index}" width="10" height="2">`;
		if (index % 3 === 2) {
			host.remove();
			return;
		}
		const call = calls;
		const loads = types().length;
		await until(() => calls > call);
		if (call % 2 === 0) {
			await until(() => types().length > loads);
		}
		host.remove();
	};
	for (let index = 0; index < CYCLES; index++) {
		await cycle(index);
	}
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(calls).toBe(CYCLES - CYCLES / 3);
	expect(closes.length).toBe(calls);
	expect(closes.every((count) => count === 1)).toBe(true);
	expect(types().every((type) => type === "load")).toBe(true);
	expect(document.querySelectorAll("embed").length).toBe(0);
	if (collect !== null) {
		let held = refs.length;
		for (let turn = 0; turn < 10 && held > 2; turn++) {
			await nextFrame(dom);
			await new Promise((resolve) => setTimeout(resolve, 0));
			collect();
			held = refs.filter((ref) => ref.deref() !== undefined).length;
		}
		expect(held).toBeLessThanOrEqual(2);
	}
	await dom.dispose();
});

// A system pseudo-terminal that records what it was asked to run.
function recordingShell(): {
	commands: string[];
	written: string[];
	sizes: Array<[number, number]>;
} {
	const record = {
		commands: [] as string[],
		written: [] as string[],
		sizes: [] as Array<[number, number]>,
	};
	replaceSpawner((command, {cols, rows, onData}) => {
		record.commands.push(command);
		record.sizes.push([cols, rows]);
		onData(`ran ${command}`);
		return {
			write: (data) => record.written.push(data),
			resize: (newCols, newRows) => record.sizes.push([newCols, newRows]),
			kill() {},
		};
	});
	return record;
}

test("embeds no listener takes go to the ptyEmbeds option, and one it only looks at too", async () => {
	const {run, runs} = programs();
	const shell = recordingShell();
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport, ptyEmbeds: "shell"});
	const seen: string[] = [];
	dom.addEventListener("ptyembed", (event) => seen.push(event.src));
	dom.addEventListener("ptyembed", (event) => {
		if (event.src.startsWith("app:")) {
			event.preventDefault();
			run(event.src, event.transport);
		}
	});
	const types: string[] = [];
	dom.document.addEventListener(
		"load",
		(event) => types.push(event.type),
		true,
	);
	dom.document.body.innerHTML =
		`<embed type="application/x-pty" src="app:own" width="10" height="1" style="display: block">` +
		`<embed type="application/x-pty" src="top" width="10" height="1" style="display: block">`;
	await nextFrame(dom);
	await until(() => types.length === 2);
	await settle(dom);
	expect(seen).toEqual(["app:own", "top"]);
	expect(runs.map((each) => each.src)).toEqual(["app:own"]);
	expect(shell.commands).toEqual(["top"]);
	expect(shell.sizes[0]).toEqual([10, 1]);
	expect(rowText(terminal, 1)).toBe("ran top");
	dom.document.querySelectorAll("embed")[1].postMessage("q");
	expect(shell.written).toEqual(["q"]);
	expect(runs[0].written).toEqual([]);
	await dom.dispose();
});

test("an embed no listener takes under \"none\" fires error, and a listener refuses one by rejecting", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.addEventListener("ptyembed", (event) => {
		if (event.src === "rm") {
			event.preventDefault();
			event.waitUntil(Promise.reject(new Error("Not this one")));
		}
	});
	const messages: string[] = [];
	dom.document.addEventListener(
		"error",
		(event) => messages.push((event as ErrorEvent).message),
		true,
	);
	dom.document.body.innerHTML =
		`<embed type="application/x-pty" src="top" width="10" height="1">` +
		`<embed type="application/x-pty" src="rm" width="10" height="1">`;
	await nextFrame(dom);
	await until(() => messages.length === 2);
	expect(messages.sort()).toEqual([
		"Not this one",
		'The ptyEmbeds option is "none"',
	]);
	await dom.dispose();
});

test("the ptyembed event is a PTYEmbedEvent that authors cannot extend", async () => {
	const transport = new MockProcess({cols: 4, rows: 1}).transport;
	const event = new PTYEmbedEvent("ptyembed", {src: "x", transport});
	expect(event.src).toBe("x");
	expect(event.transport).toBe(transport);
	expect(() => event.waitUntil(Promise.resolve())).toThrow();
});
