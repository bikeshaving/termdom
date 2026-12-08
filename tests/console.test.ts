/**
 * A program on a real console: console-app.ts run in the system's
 * pseudo-terminal, which is ConPTY on Windows, with a headless xterm as
 * the terminal that shows it and answers it. Everything else in the suite
 * reaches TermDOM through a mock process; this is the runtime's own tty.
 *
 * It runs under Node, where node-pty loads, and starts the program under
 * Node and under Bun.
 */
import {spawnSync} from "node:child_process";
import {mkdtempSync, readFileSync, rmSync} from "node:fs";
import {createRequire} from "node:module";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

import {expect, test} from "@b9g/libuild/test";
import xtermPkg from "@xterm/headless";

const {Terminal} = xtermPkg;

const APP = fileURLToPath(new URL("./console-app.ts", import.meta.url));
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const COLS = 80;
const ROWS = 24;
const WAIT_MS = 20000;

interface PTY {
	onData(listener: (data: string) => void): void;
	onExit(listener: (event: {exitCode: number}) => void): void;
	write(data: string): void;
	resize(cols: number, rows: number): void;
	kill(): void;
}

interface NodePTY {
	spawn(
		file: string,
		args: string[],
		options: {
			name: string;
			cols: number;
			rows: number;
			cwd: string;
			env: Record<string, string | undefined>;
		},
	): PTY;
}

const globals = globalThis as {Bun?: unknown; Deno?: unknown};

let loadError: unknown = null;

function loadNodePTY(): NodePTY | null {
	if (globals.Bun !== undefined || globals.Deno !== undefined) {
		return null;
	}
	// Resolved from this file, since the test runs as a bundle somewhere
	// else, or from where TERMDOM_NODE_PTY says it is installed.
	try {
		return createRequire(APP)(
			process.env.TERMDOM_NODE_PTY ?? "node-pty",
		) as NodePTY;
	} catch (error) {
		loadError = error;
		return null;
	}
}

function findBun(): string | null {
	const found = spawnSync(
		"bun",
		["-e", "process.stdout.write(process.execPath)"],
		{encoding: "utf8", shell: process.platform === "win32"},
	);
	return found.status === 0 && found.stdout ? found.stdout.trim() : null;
}

const nodePTY = loadNodePTY();
const bun = nodePTY === null ? null : findBun();
const RUNTIMES: Array<[string, string, string[]] | null> = [
	nodePTY === null
		? null
		: ["Node", process.execPath, ["--import", "tsx", APP]],
	bun === null ? null : ["Bun", bun, [APP]],
];

interface Entry {
	type: string;
	[name: string]: unknown;
}

interface Session {
	screen(): string;
	entries(): Entry[];
	write(data: string): void;
	resize(cols: number, rows: number): void;
	modes(): {bracketedPasteMode: boolean; mouseTrackingMode: string};
	until(what: string, condition: () => boolean): Promise<void>;
	exited(): Promise<number>;
	end(): void;
}

// With `late`, the console answers every question that many milliseconds
// late, in the order asked, and answers the cell's size as 10 by 20.
function start(file: string, args: string[], late = 0): Session {
	const directory = mkdtempSync(join(tmpdir(), "termdom-console-"));
	const log = join(directory, "log");
	const terminal = new Terminal({
		cols: COLS,
		rows: ROWS,
		// eslint-disable-next-line acrocase/acrocase -- xterm's own option name
		allowProposedApi: true,
	});
	const child = nodePTY!.spawn(file, args, {
		name: "xterm-256color",
		cols: COLS,
		rows: ROWS,
		cwd: ROOT,
		env: {
			...process.env,
			TERM: "xterm-256color",
			COLORTERM: "truecolor",
			TERMDOM_CONSOLE_LOG: log,
		},
	});
	let received = "";
	const answered: string[] = [];
	let exitCode: number | null = null;
	const exitListeners: Array<(code: number) => void> = [];
	// The terminal's answers to the program's queries.
	const answer = (data: string) => {
		if (exitCode === null) {
			answered.push(data);
			child.write(data);
		}
	};
	const reply = (data: string) => {
		if (late > 0) {
			setTimeout(() => answer(data), late);
		} else {
			answer(data);
		}
	};
	// The question may come split across two reads, so it is looked for
	// in what has not been shown yet.
	let held = "";
	child.onData((data) => {
		received += data;
		if (late === 0) {
			terminal.write(data);
			return;
		}
		held += data;
		const cell = held.indexOf("\x1b[16t");
		if (cell !== -1) {
			terminal.write(held.slice(0, cell), () => reply("\x1b[6;20;10t"));
			terminal.write(held.slice(cell + 5));
			held = "";
			return;
		}
		// Keep a tail that could be the start of the question.
		const keep = Math.max(
			...[4, 3, 2, 1].map((size) =>
				"\x1b[16t".startsWith(held.slice(-size)) ? size : 0),
		);
		terminal.write(held.slice(0, held.length - keep));
		held = held.slice(held.length - keep);
	});
	terminal.onData(reply);
	child.onExit((event) => {
		exitCode = event.exitCode;
		for (const listener of exitListeners) {
			listener(event.exitCode);
		}
	});

	function screen(): string {
		const buffer = terminal.buffer.active;
		const lines: string[] = [];
		for (let row = 0; row < terminal.rows; row++) {
			lines.push(
				buffer.getLine(buffer.viewportY + row)?.translateToString(true) ?? "",
			);
		}
		return lines.join("\n").trimEnd();
	}

	function entries(): Entry[] {
		try {
			return readFileSync(log, "utf8")
				.split("\n")
				.filter(Boolean)
				.map((line) => JSON.parse(line) as Entry);
		} catch (_error) {
			return [];
		}
	}

	return {
		screen,
		entries,
		write: (data) => child.write(data),
		resize: (cols, rows) => {
			terminal.resize(cols, rows);
			child.resize(cols, rows);
		},
		modes: () => terminal.modes,
		async until(what, condition) {
			const started = Date.now();
			while (!condition()) {
				if (exitCode !== null || Date.now() - started > WAIT_MS) {
					throw new Error(
						`${what}: ${
							exitCode === null ? "timed out" : `exited ${exitCode}`
						}\nlog: ${JSON.stringify(entries())}\nscreen:\n${screen()}\n` +
							`received: ${JSON.stringify(received.slice(-2000))}\n` +
							`answered: ${JSON.stringify(answered)}`,
					);
				}
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
		},
		exited() {
			return new Promise((resolve, reject) => {
				if (exitCode !== null) {
					resolve(exitCode);
					return;
				}
				const timer = setTimeout(() =>
					reject(new Error(`no exit\nscreen:\n${screen()}`)), WAIT_MS);
				exitListeners.push((code) => {
					clearTimeout(timer);
					resolve(code);
				});
			});
		},
		end() {
			// Even after the program has exited: on Windows node-pty's reader
			// thread ends only with kill, and holds the test's process open.
			try {
				child.kill();
			} catch (_error) {
				// Gone already.
			}
			terminal.dispose();
			rmSync(directory, {recursive: true, force: true});
		},
	};
}

function has(session: Session, type: string, detail: object = {}): boolean {
	return session.entries().some((entry) =>
		entry.type === type &&
		Object.entries(detail).every(([name, value]) => entry[name] === value),
	);
}

async function ready(session: Session): Promise<void> {
	await session.until("first frame", () => has(session, "ready"));
	await session.until("the size on screen", () =>
		session.screen().includes(`size ${COLS}x${ROWS}`),
	);
}

// CI sets this where a skip would be a miss.
if (process.env.TERMDOM_CONSOLE_REQUIRED) {
	test("the pseudo-terminal loads and Bun is found", () => {
		expect(loadError).toBe(null);
		expect(nodePTY).not.toBe(null);
		expect(bun).not.toBe(null);
	});
}

for (const runtime of RUNTIMES) {
	if (runtime === null) {
		continue;
	}
	const [name, file, args] = runtime;

	test(`${name}: a program draws at the console's size and starts within five seconds`, async () => {
		const started = Date.now();
		const session = start(file, args);
		try {
			await ready(session);
			expect(Date.now() - started).toBeLessThan(5000);
			expect(session.screen()).toContain("heard nothing");
		} finally {
			session.end();
		}
	});

	test(`${name}: a cell size the console answers after the wait is taken, and no late answer is a key`, async () => {
		const session = start(file, args, 1500);
		try {
			await ready(session);
			await session.until("the cell", () =>
				has(session, "cell", {width: 10, height: 20}),
			);
			await new Promise((resolve) => setTimeout(resolve, 1000));
			session.write("a");
			await session.until("a", () => has(session, "key", {key: "a"}));
			expect(session.entries().filter((entry) => entry.type === "key"))
				.toEqual([{type: "key", key: "a", ctrlKey: false}]);
		} finally {
			session.end();
		}
	});

	test(`${name}: keys reach the document`, async () => {
		const session = start(file, args);
		try {
			await ready(session);
			session.write("a");
			await session.until("a", () => has(session, "key", {key: "a"}));
			session.write("\x1b[A");
			await session.until("ArrowUp", () =>
				has(session, "key", {key: "ArrowUp"}),
			);
			session.write("\r");
			await session.until("Enter", () => has(session, "key", {key: "Enter"}));
			await session.until("the key on screen", () =>
				session.screen().includes("key Enter"),
			);
		} finally {
			session.end();
		}
	});

	test(`${name}: a bracketed paste reaches the document as a paste`, async () => {
		const session = start(file, args);
		try {
			await ready(session);
			await session.until(
				"bracketed paste mode",
				() => session.modes().bracketedPasteMode,
			);
			session.write("\x1b[200~hello there\x1b[201~");
			await session.until("the paste", () =>
				has(session, "paste", {text: "hello there"}),
			);
		} finally {
			session.end();
		}
	});

	test(`${name}: a mouse press reaches the document at its cell`, async () => {
		const session = start(file, args);
		try {
			await ready(session);
			await session.until(
				"mouse tracking",
				() => session.modes().mouseTrackingMode !== "none",
			);
			session.write("\x1b[<0;5;2M\x1b[<0;5;2m");
			await session.until("the press", () =>
				has(session, "mouse", {x: 4, y: 1}),
			);
		} finally {
			session.end();
		}
	});

	test(`${name}: resizing the console fires resize with the new size`, async () => {
		const session = start(file, args);
		try {
			await ready(session);
			session.resize(100, 30);
			await session.until("the resize", () =>
				has(session, "resize", {cols: 100, rows: 30}),
			);
			await session.until("the new size on screen", () =>
				session.screen().includes("size 100x30"),
			);
		} finally {
			session.end();
		}
	});

	test(`${name}: Ctrl+C closes the window and exits with 130`, async () => {
		const session = start(file, args);
		try {
			await ready(session);
			session.write("\x03");
			expect(await session.exited()).toBe(130);
			expect(has(session, "close")).toBe(true);
			expect(session.modes().mouseTrackingMode).toBe("none");
			expect(session.modes().bracketedPasteMode).toBe(false);
		} finally {
			session.end();
		}
	});
}
