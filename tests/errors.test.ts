/**
 * An exception the page lets escape is reported the way a browser reports
 * it: the window hears an error event, and an unhandled one is logged
 * without touching the screen. The app keeps running, unless the
 * failFast option ends the session at the first one.
 */
import {expect, test} from "@b9g/libuild/test";

import {installGlobals, TermDOM} from "../src/index.ts";
import {takeEngineErrors} from "../src/internal/litest.ts";
import {_} from "../src/internal/slots.ts";
import {inputDispatched, MockProcess, nextFrame, until} from "./test-utils.js";

const press = (col: number, row: number): string => `\x1b[<0;${col};${row}M`;
const release = (col: number, row: number): string => `\x1b[<0;${col};${row}m`;

async function type(terminal: MockProcess, data: string): Promise<void> {
	(terminal.stdin as any).emit("data", Buffer.from(data));
	return inputDispatched();
}

function attached(
	terminal: MockProcess,
	options: {failFast?: boolean} = {},
): TermDOM {
	const dom = new TermDOM({transport: terminal.transport, ...options});
	dom.document.body.innerHTML = "<button id=\"b\">go</button><p>page</p>";
	return dom;
}

test("a listener's exception reaches the window and not the screen", async () => {
	const terminal = new MockProcess({rows: 40, cols: 80});
	const dom = attached(terminal);
	const seen: string[] = [];
	dom.window.addEventListener("error", (event) => {
		seen.push((event as ErrorEvent).message);
	});
	dom.document.getElementById("b")!.addEventListener("click", () => {
		throw new Error("boom");
	});
	await nextFrame(dom);

	await type(terminal, press(2, 1) + release(2, 1));
	await nextFrame(dom);
	expect(seen).toEqual(["boom"]);
	expect(terminal.getScreenContents()).not.toContain("boom");

	// The page still works.
	dom.document.querySelector("p")!.textContent = "after";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("after");

	// The session's end prints what was held, below the document.
	await dom.dispose();
	const screen = terminal.getScreenContents();
	expect(screen).toContain("Error: boom");
	expect(screen.indexOf("after")).toBeLessThan(screen.indexOf("Error: boom"));
});

test("a handled error event is not printed", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = attached(terminal);
	dom.window.addEventListener("error", (event) => event.preventDefault());
	dom.document.getElementById("b")!.addEventListener("click", () => {
		throw new Error("quiet");
	});
	await nextFrame(dom);
	await type(terminal, press(2, 1) + release(2, 1));
	await nextFrame(dom);
	await dom.dispose();
	expect(terminal.getScreenContents()).not.toContain("quiet");
});

test("a stderr that is not the terminal takes the error at once", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const log: string[] = [];
	terminal.stderr = {isTTY: false, write: (chunk) => log.push(chunk)};
	const dom = attached(terminal);
	dom.document.getElementById("b")!.addEventListener("click", () => {
		throw new Error("logged");
	});
	await nextFrame(dom);
	await type(terminal, press(2, 1) + release(2, 1));
	await nextFrame(dom);
	expect(log.join("")).toContain("Error: logged");
	expect(terminal.getScreenContents()).not.toContain("logged");
	await dom.dispose();
	expect(terminal.getScreenContents()).not.toContain("logged");
});

test("a stderr that is the terminal is not written to", async () => {
	const terminal = new MockProcess({rows: 40, cols: 80});
	const log: string[] = [];
	terminal.stderr = {isTTY: true, write: (chunk) => log.push(chunk)};
	const dom = attached(terminal);
	dom.document.getElementById("b")!.addEventListener("click", () => {
		throw new Error("held");
	});
	await nextFrame(dom);
	await type(terminal, press(2, 1) + release(2, 1));
	await nextFrame(dom);
	expect(log).toEqual([]);
	await dom.dispose();
	expect(terminal.getScreenContents()).toContain("Error: held");
});

test("a page's error reaches the log with its control bytes shown as codes", async () => {
	const logged: string[] = [];
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({
		transport: {
			...terminal.transport,
			logError: (text: string) => {
				logged.push(text);
				return true;
			},
		},
	});
	dom.window.reportError(new Error("X\x1b]52;c;QUJD\x07Y\tZ"));
	expect(logged.join("")).toContain("X\\x1b]52;c;QUJD\\x07Y\tZ");
	expect(logged.join("")).not.toContain("\x1b");
	await dom.dispose();
});

test("the engine failing in a frame is told to a transport that logs, then ends the session", async () => {
	const logged: string[] = [];
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({
		transport: {
			...terminal.transport,
			logError: (text: string) => {
				logged.push(text);
				return true;
			},
			close: () => {},
		},
	});
	await dom.attach();
	// The terminal's answers each ask for a frame of their own, and a frame
	// nobody waits for would raise the error out of the loop. They are all
	// in once the cell is measured.
	await dom.measureCell();
	await nextFrame(dom);
	const layout =
		(_(dom) as unknown as {layout: {performLayout(): void}}).layout;
	layout.performLayout = () => {
		throw new Error("the engine broke");
	};
	// The frame's own waiter takes the error, so none escapes the test.
	const render =
		(_(dom.document as never) as {extra: {render(): Promise<void>}})
			.extra.render;
	await expect(render()).rejects.toThrow("the engine broke");
	// Broken on purpose, so the harness is not to fail the test for it.
	expect(takeEngineErrors().length).toBe(1);
	expect(logged.join("")).toContain("the engine broke");
	await until(() => dom.window.closed);
});

test("the engine failing in a frame closes the transport once, failing, after the error is logged", async () => {
	const events: string[] = [];
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = new TermDOM({
		transport: {
			...terminal.transport,
			logError: (text: string) => {
				events.push(`log ${text.includes("the engine broke")}`);
				return true;
			},
			close: (options?: {status?: number}) => {
				events.push(`close ${options?.status}`);
			},
		},
	});
	await dom.attach();
	await dom.measureCell();
	await nextFrame(dom);
	const layout =
		(_(dom) as unknown as {layout: {performLayout(): void}}).layout;
	layout.performLayout = () => {
		throw new Error("the engine broke");
	};
	const render =
		(_(dom.document as never) as {extra: {render(): Promise<void>}})
			.extra.render;
	await expect(render()).rejects.toThrow("the engine broke");
	// Broken on purpose, so the harness is not to fail the test for it.
	expect(takeEngineErrors().length).toBe(1);
	await until(() => events.some((event) => event.startsWith("close")));
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(events).toEqual(["log true", "close 1"]);
});

test("a frame callback's exception does not stop the frames", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = attached(terminal);
	const seen: string[] = [];
	dom.window.addEventListener("error", (event) => {
		seen.push((event as ErrorEvent).message);
		event.preventDefault();
	});
	await nextFrame(dom);
	dom.window.requestAnimationFrame(() => {
		throw new Error("frame");
	});
	await nextFrame(dom);
	expect(seen).toEqual(["frame"]);
	dom.document.querySelector("p")!.textContent = "next";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("next");
	await dom.dispose();
});

test("a timer's or a microtask's exception is reported, and the page goes on", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = attached(terminal);
	const {window} = dom;
	const seen: string[] = [];
	window.addEventListener("error", (event) => {
		seen.push((event as ErrorEvent).message);
		event.preventDefault();
	});
	await nextFrame(dom);
	window.setTimeout((word: string) => {
		throw new Error(word);
	}, 0, "timeout");
	let ticks = 0;
	const interval = window.setInterval(() => {
		ticks++;
		if (ticks <= 2) {
			throw new Error(`interval ${ticks}`);
		}
		window.clearInterval(interval);
	}, 1);
	window.queueMicrotask(() => {
		throw new Error("microtask");
	});
	// Timers are coarse on some systems, so the wait is for the errors and
	// the tick that clears the interval.
	for (
		let waited = 0;
		(seen.length < 4 || ticks < 3) && waited < 2000;
		waited += 10
	) {
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	expect(seen.sort()).toEqual([
		"interval 1",
		"interval 2",
		"microtask",
		"timeout",
	]);
	expect(ticks).toBe(3);
	// A cleared timer still clears.
	let fired = false;
	const timer = window.setTimeout(() => {
		fired = true;
	}, 5);
	window.clearTimeout(timer);
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(fired).toBe(false);
	await dom.dispose();
});

test("the window's timers stop when the TermDOM is disposed", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = attached(terminal);
	const {window} = dom;
	await nextFrame(dom);
	let errors = 0;
	window.addEventListener("error", (event) => {
		errors++;
		event.preventDefault();
	});
	let fired = 0;
	window.setInterval(() => {
		fired++;
		throw new Error("interval");
	}, 5);
	window.setTimeout(() => {
		fired++;
	}, 20);
	window.requestIdleCallback(
		() => {
			fired++;
		},
		{timeout: 20},
	);
	await dom.dispose();
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(fired).toBe(0);
	expect(errors).toBe(0);
});

test("an observer's exception is reported and the observer goes on", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const dom = attached(terminal);
	const seen: string[] = [];
	dom.window.addEventListener("error", (event) => {
		seen.push((event as ErrorEvent).message);
		event.preventDefault();
	});
	const p = dom.document.querySelector("p")!;
	let calls = 0;
	const observer = new dom.window.ResizeObserver(() => {
		calls++;
		throw new Error("observed");
	});
	observer.observe(p);
	await nextFrame(dom);
	expect(seen).toEqual(["observed"]);
	p.style.height = "3px";
	await nextFrame(dom);
	expect(calls).toBe(2);
	await dom.dispose();
});

test("an error listener that throws is reported once, not fired again", async () => {
	const terminal = new MockProcess({rows: 120, cols: 80});
	const dom = attached(terminal);
	let fired = 0;
	dom.window.addEventListener("error", () => {
		fired++;
		throw new Error("from the listener");
	});
	dom.document.getElementById("b")!.addEventListener("click", () => {
		throw new Error("from the click");
	});
	await nextFrame(dom);
	// Returns rather than overflowing the stack.
	dom.document.getElementById("b")!.click();
	expect(fired).toBe(1);
	await dom.dispose();
	const screen = terminal.getScreenContents();
	expect(screen).toContain("Error: from the listener");
	expect(screen).toContain("Error: from the click");
});

test("past the limit, the newest held errors are the ones printed", async () => {
	const terminal = new MockProcess({rows: 200, cols: 80});
	const dom = attached(terminal);
	let count = 0;
	// A one-line stack each, so all fifty fit on the screen.
	dom.document.getElementById("b")!.addEventListener("click", () => {
		const error = new Error(`number ${++count}`);
		error.stack = error.message;
		throw error;
	});
	await nextFrame(dom);
	for (let i = 0; i < 55; i++) {
		dom.document.getElementById("b")!.click();
	}
	await dom.dispose();
	const screen = terminal.getScreenContents();
	expect(screen).not.toContain("not shown");
	expect(screen).toContain("number 6");
	expect(screen).toContain("number 55");
	expect(screen.split("\n").some((line) => line.trimEnd() === "number 5"))
		.toBe(false);
});

test("an exception in a document the page made is reported by the engine", async () => {
	const terminal = new MockProcess({rows: 40, cols: 80});
	const dom = attached(terminal);
	await nextFrame(dom);
	const made = dom.document.implementation.createHTMLDocument("made");
	made.body.addEventListener("click", () => {
		throw new Error("from a made document");
	});
	made.body.click();
	await dom.dispose();
	expect(terminal.getScreenContents()).toContain("Error: from a made document");
});

// The statuses the process transport exits with, in place of exiting.
function recordExits(terminal: MockProcess): number[] {
	const codes: number[] = [];
	terminal.exit = ((code?: number) => {
		codes.push(code ?? 0);
	}) as never;
	return codes;
}

test("with failFast, the first escaped exception ends the session with status 1", async () => {
	const terminal = new MockProcess({rows: 40, cols: 80});
	const codes = recordExits(terminal);
	const dom = attached(terminal, {failFast: true});
	const seen: string[] = [];
	dom.window.addEventListener("error", (event) => {
		seen.push((event as ErrorEvent).message);
	});
	dom.document.getElementById("b")!.addEventListener("click", () => {
		throw new Error("crash");
	});
	await nextFrame(dom);
	await type(terminal, press(2, 1) + release(2, 1));
	await until(() => codes.length > 0);
	expect(seen).toEqual(["crash"]);
	expect(codes).toEqual([1]);
	const screen = terminal.getScreenContents();
	expect(screen).toContain("Error: crash");
	expect(screen.indexOf("page")).toBeLessThan(screen.indexOf("Error: crash"));
});

test("with failFast, a handled error event leaves the session running", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const codes = recordExits(terminal);
	const dom = attached(terminal, {failFast: true});
	dom.window.addEventListener("error", (event) => event.preventDefault());
	dom.window.setTimeout(() => {
		throw new Error("handled");
	}, 0);
	await nextFrame(dom);
	await new Promise((resolve) => setTimeout(resolve, 30));
	dom.document.querySelector("p")!.textContent = "still here";
	await nextFrame(dom);
	expect(codes).toEqual([]);
	expect(terminal.getScreenContents()).toContain("still here");
	await dom.dispose();
});

test("with failFast, an unhandled rejection ends the session while the globals are installed", async () => {
	const terminal = new MockProcess({rows: 40, cols: 80});
	const codes = recordExits(terminal);
	const dom = attached(terminal, {failFast: true});
	await nextFrame(dom);
	const uninstall = installGlobals(dom);
	try {
		// The listener installGlobals added, called as the runtime calls it.
		const ours = process.listeners("unhandledRejection").at(-1)!;
		ours(new Error("rejected"), Promise.resolve());
	} finally {
		uninstall();
	}
	await until(() => codes.length > 0);
	expect(codes).toEqual([1]);
	expect(terminal.getScreenContents()).toContain("Error: rejected");
});

test("with failFast, a session that never attached ends too", async () => {
	const terminal = new MockProcess({rows: 8, cols: 40});
	const codes = recordExits(terminal);
	const printed: unknown[] = [];
	const consoleError = console.error;
	console.error = (...args: unknown[]) => printed.push(...args);
	try {
		const dom = attached(terminal, {failFast: true});
		dom.window.setTimeout(() => {
			throw new Error("before attach");
		}, 0);
		await until(() => codes.length > 0);
	} finally {
		console.error = consoleError;
	}
	expect(codes).toEqual([1]);
	expect(String(printed[0])).toContain("Error: before attach");
});

test("failFast must be a boolean", () => {
	expect(() => new TermDOM({failFast: "yes" as never})).toThrow(TypeError);
});
