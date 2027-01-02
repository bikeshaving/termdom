/**
 * Ctrl+Z suspends the program as a shell's job control does: the engine
 * hands the terminal back, the transport stops the process until the shell
 * continues it, and the engine takes the terminal again. The document is
 * hidden meanwhile. Suspending is the keydown's default action, so a page
 * that cancels it keeps Ctrl+Z, for undo, say. Where the transport cannot
 * suspend, Ctrl+Z is an ordinary key.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {
	captureRawOutput,
	MockProcess,
	nextFrame,
	scriptReplies,
	until,
} from "./test-utils.js";

const CTRL_Z = "\x1a";
const PASTE_ON = "\x1b[?2004h";
const PASTE_OFF = "\x1b[?2004l";

test("Ctrl+Z hands the terminal back, suspends, and takes it again", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const written = captureRawOutput(terminal);
	let resume!: () => void;
	let suspends = 0;
	const transport = {
		...terminal.transport,
		cols: terminal.transport.cols,
		rows: terminal.transport.rows,
		suspend: () => {
			suspends++;
			return new Promise<void>((resolve) => {
				resume = resolve;
			});
		},
	};
	const dom = new TermDOM({transport});
	const {document} = dom;
	document.body.innerHTML = "<p>work in progress</p>";
	await dom.attach();
	await nextFrame(dom);
	const states: string[] = [];
	document.addEventListener("visibilitychange", () => {
		states.push(document.visibilityState);
	});
	const before = written().length;

	terminal.stdin.simulateResponse(CTRL_Z);
	await until(() => suspends === 1);
	expect(document.visibilityState).toBe("hidden");
	const handedBack = written().slice(before);
	expect(handedBack).toContain(PASTE_OFF);
	expect(handedBack).toContain("\x1b[?7h");
	expect(handedBack).toContain("work in progress");
	const resumedAt = written().length;

	resume();
	await until(() => document.visibilityState === "visible");
	await until(() => written().slice(resumedAt).includes("work in progress"));
	expect(written().slice(resumedAt)).toContain(PASTE_ON);
	expect(written().slice(resumedAt)).toContain("\x1b[?7l");
	expect(states).toEqual(["hidden", "visible"]);
	await dom.dispose();
});

test("resuming reports pointer motion again for a page that styles :hover", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	let resume: (() => void) | undefined;
	const transport = {
		...terminal.transport,
		cols: terminal.transport.cols,
		rows: terminal.transport.rows,
		suspend: () => new Promise<void>((resolve) => (resume = resolve)),
	};
	const dom = new TermDOM({transport});
	const {document} = dom;
	document.body.innerHTML =
		"<style>button:hover { color: red }</style><button>hover me</button>";
	await dom.attach();
	await nextFrame(dom);
	expect(terminal.terminal.modes.mouseTrackingMode).toBe("any");

	terminal.stdin.simulateResponse(CTRL_Z);
	await until(() => resume !== undefined);
	expect(terminal.terminal.modes.mouseTrackingMode).toBe("none");
	resume!();
	await until(() => document.visibilityState === "visible");
	await nextFrame(dom);
	expect(terminal.terminal.modes.mouseTrackingMode).toBe("any");
	await dom.dispose();
});

// The reply would be typed into the shell if it came after.
for (const how of ["suspending", "closing"]) {
	test(`${how} waits for a clipboard reply still owed`, async () => {
		const terminal = new MockProcess({cols: 30, rows: 8});
		const events: string[] = [];
		captureRawOutput(terminal, {
			onChunk: (chunk) => {
				if (chunk.includes("\x1b]52;c;?")) {
					setTimeout(() => {
						events.push("reply");
						terminal.stdin.simulateResponse("\x1b]52;c;dGV4dA==\x07");
					}, 50);
				}
			},
		});
		const transport = {
			...terminal.transport,
			cols: terminal.transport.cols,
			rows: terminal.transport.rows,
			suspend: () => {
				events.push("handed back");
				return Promise.resolve();
			},
		};
		const dom = new TermDOM({transport});
		await dom.attach();
		await nextFrame(dom);
		dom.document.addEventListener("keydown", () => {
			void dom.window.navigator.clipboard.readText().catch(() => {});
			if (how === "closing") {
				void dom.dispose().then(() => events.push("handed back"));
			}
		});
		terminal.stdin.simulateResponse(how === "closing" ? "x" : CTRL_Z);
		await until(() => events.includes("handed back"));
		expect(events).toEqual(["reply", "handed back"]);
		await dom.dispose();
	});
}

test("a keydown listener that cancels Ctrl+Z keeps the program running", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	let suspends = 0;
	const transport = {
		...terminal.transport,
		cols: terminal.transport.cols,
		rows: terminal.transport.rows,
		suspend: () => {
			suspends++;
			return Promise.resolve();
		},
	};
	const dom = new TermDOM({transport});
	await dom.attach();
	const keys: string[] = [];
	let cancel = true;
	dom.document.addEventListener("keydown", (event) => {
		const key = event as KeyboardEvent;
		keys.push(`${key.ctrlKey ? "ctrl+" : ""}${key.key}`);
		if (cancel) {
			event.preventDefault();
		}
	});
	terminal.stdin.simulateResponse(CTRL_Z);
	await until(() => keys.length === 1);
	await nextFrame(dom);
	expect(keys).toEqual(["ctrl+z"]);
	expect(suspends).toBe(0);
	expect(dom.document.visibilityState).toBe("visible");

	cancel = false;
	terminal.stdin.simulateResponse(CTRL_Z);
	await until(() => suspends === 1);
	expect(keys).toEqual(["ctrl+z", "ctrl+z"]);
	await dom.dispose();
});

test("Ctrl+Z is an ordinary key where the transport cannot suspend", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const transport = {
		...terminal.transport,
		cols: terminal.transport.cols,
		rows: terminal.transport.rows,
		suspend: undefined,
	};
	const dom = new TermDOM({transport});
	await dom.attach();
	const keys: string[] = [];
	dom.document.addEventListener("keydown", (event) => {
		const key = event as KeyboardEvent;
		keys.push(`${key.ctrlKey ? "ctrl+" : ""}${key.key}`);
	});
	terminal.stdin.simulateResponse(CTRL_Z);
	await until(() => keys.length === 1);
	expect(keys).toEqual(["ctrl+z"]);
	await dom.dispose();
});

test("the process transport stops its process group with SIGTSTP and goes on at SIGCONT", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const sent: Array<[number, string]> = [];
	const raw: boolean[] = [];
	Object.assign(terminal, {
		platform: "linux",
		kill: (pid: number, signal: string) => {
			sent.push([pid, signal]);
		},
	});
	const setRawMode = terminal.stdin.setRawMode.bind(terminal.stdin);
	terminal.stdin.setRawMode = (mode: boolean) => {
		raw.push(mode);
		return setRawMode(mode);
	};
	const dom = new TermDOM({transport: terminal.transport});
	await dom.attach();
	await nextFrame(dom);
	raw.length = 0;

	terminal.stdin.simulateResponse(CTRL_Z);
	await until(() => sent.length === 1);
	expect(sent).toEqual([[0, "SIGTSTP"]]);
	expect(raw).toEqual([false]);

	terminal.emit("SIGCONT");
	await until(() => dom.document.visibilityState === "visible");
	expect(raw).toEqual([false, true]);
	await dom.dispose();
});

test("the process transport goes on when SIGTSTP stops nothing, as for a session leader", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const sent: string[] = [];
	Object.assign(terminal, {
		platform: "linux",
		kill: (_pid: number, signal: string) => {
			sent.push(signal);
		},
	});
	const dom = new TermDOM({transport: terminal.transport});
	await dom.attach();
	await nextFrame(dom);

	terminal.stdin.simulateResponse(CTRL_Z);
	await until(() => sent.length === 1);
	await until(() => dom.document.visibilityState === "visible");
	await dom.dispose();
});

test("no frame goes out between handing the terminal back and resuming", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const written = captureRawOutput(terminal);
	let resume!: () => void;
	let atSuspend = "";
	const transport = {
		...terminal.transport,
		cols: terminal.transport.cols,
		rows: terminal.transport.rows,
		suspend: async () => {
			await new Promise((resolve) => setTimeout(resolve, 50));
			atSuspend = written();
			return new Promise<void>((resolve) => {
				resume = resolve;
			});
		},
	};
	const dom = new TermDOM({transport});
	const {document} = dom;
	document.body.innerHTML = "<p>before</p>";
	await dom.attach();
	await nextFrame(dom);
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") {
			document.body.innerHTML = "<p>\u{1F31E} while hidden</p>";
		}
	});

	terminal.stdin.simulateResponse(CTRL_Z);
	await until(() => atSuspend !== "");
	const handedBack = atSuspend.slice(atSuspend.lastIndexOf(PASTE_OFF));
	expect(handedBack).not.toContain("while hidden");
	expect(handedBack).not.toContain("\x1b[6n");

	resume();
	await until(() => written().includes("while hidden"));
	expect(written()).toContain("while hidden");
	await dom.dispose();
});

// A terminal that never answers the cursor query, or answers too late,
// leaves the document where it was rather than ending the program.
test("resuming survives a terminal that does not report the cursor", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	Object.assign(terminal, {platform: "linux", kill: () => {}});
	const rejections: unknown[] = [];
	const onRejection = (reason: unknown) => {
		rejections.push(reason);
	};
	process.on("unhandledRejection", onRejection);
	try {
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.textContent = "inline";
		await dom.attach();
		await nextFrame(dom);
		scriptReplies(terminal, [{ask: "\x1b[6n", reply: null}]);
		terminal.stdin.simulateResponse(CTRL_Z);
		await until(() => dom.document.visibilityState === "hidden");
		terminal.emit("SIGCONT");
		await until(() => dom.document.visibilityState === "visible");
		await new Promise((resolve) => setTimeout(resolve, 1500));
		expect(rejections).toEqual([]);
		await dom.dispose();
	} finally {
		process.removeListener("unhandledRejection", onRejection);
	}
});

test("a program resumed in fullscreen turns autowrap off after the screen switch", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const written = captureRawOutput(terminal);
	let resume!: () => void;
	let suspends = 0;
	const transport = {
		...terminal.transport,
		cols: terminal.transport.cols,
		rows: terminal.transport.rows,
		suspend: () => {
			suspends++;
			return new Promise<void>((resolve) => {
				resume = resolve;
			});
		},
	};
	const dom = new TermDOM({transport});
	const {document} = dom;
	document.body.innerHTML = "<p>work in progress</p>";
	await dom.attach();
	await document.documentElement.requestFullscreen();
	await nextFrame(dom);

	terminal.stdin.simulateResponse(CTRL_Z);
	await until(() => suspends === 1);
	const resumedAt = written().length;
	resume();
	await until(() => document.visibilityState === "visible");
	await until(() => written().slice(resumedAt).includes("work in progress"));
	const resumed = written().slice(resumedAt);
	const entered = resumed.lastIndexOf("\x1b[?1049h");
	expect(entered).not.toBe(-1);
	expect(resumed.indexOf("\x1b[?7l", entered)).not.toBe(-1);
	expect(resumed).not.toContain("\x1b[?7h");
	await dom.dispose();
});

test("the terminal's title is put back once for each time it was saved", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const written = captureRawOutput(terminal);
	const first = new TermDOM({transport: terminal.transport});
	first.document.title = "safe\u202e\u2066\x1b]0;\x07title";
	await first.attach();
	await nextFrame(first);
	await first.dispose();
	const count = (sequence: string) => written().split(sequence).length - 1;
	expect(count("\x1b[22;0t")).toBe(1);
	expect(count("\x1b[23;0t")).toBe(1);
	expect(written()).toContain("\x1b]2;safe]0;title\x07");
});

test("closing right after attaching waits for the startup replies", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const stdin = terminal.stdin;
	const reply = stdin.simulateResponse.bind(stdin);
	const unread: string[] = [];
	stdin.simulateResponse = (data: string) => {
		setTimeout(() => {
			if (stdin.listenerCount("data") === 0) {
				unread.push(data);
			}
			reply(data);
		}, 80);
	};
	const dom = new TermDOM({transport: terminal.transport});
	await dom.attach();
	await dom.dispose();
	await new Promise((resolve) => setTimeout(resolve, 200));
	expect(unread).toEqual([]);
});
