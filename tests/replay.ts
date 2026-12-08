/**
 * What TermDOM writes, recorded through the mock process and replayed into
 * other terminal emulators: xterm.js, libghostty, kitty's screen model and
 * tmux. A recording is the bytes in the order they were written, the
 * resizes between them, and the checks at which each emulator's cursor,
 * screen and modes are read.
 *
 * A replay checks what TermDOM writes, not what a terminal replies. The
 * recording is made against xterm.js, so every answer TermDOM read (the
 * cursor reports, the mode and version probes) is xterm.js's, or one a
 * scenario scripts, and another terminal is replayed the bytes TermDOM
 * wrote after hearing those answers.
 */
import {spawnSync} from "node:child_process";
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

import xtermPkg from "@xterm/headless";
import {Ghostty} from "ghostty-web";

import {
	captureRawOutput,
	MockProcess,
	TABLE_UNICODE_VERSION,
} from "./test-utils.ts";

const {Terminal} = xtermPkg;

export type Step =
	{write: string} | {resize: [cols: number, rows: number]} | {check: string};

export interface Recording {
	cols: number;
	rows: number;
	steps: Step[];
}

export type MouseMode = "none" | "x10" | "button" | "drag" | "any";

/** A mode an emulator does not let us read is left out. */
export interface Modes {
	mouse?: MouseMode;
	sgrMouse?: boolean;
	bracketedPaste?: boolean;
	focusReporting?: boolean;
	cursorVisible?: boolean;
	synchronizedOutput?: boolean;
	kittyFlags?: number;
}

export interface State {
	cursor: {row: number; col: number};
	screen: "main" | "alternate";
	modes: Modes;
}

export interface Recorder {
	terminal: MockProcess;

	/** Waits for the writes to stop, then marks the place to read state. */
	check(name: string): Promise<void>;
	resize(cols: number, rows: number): Promise<void>;

	/** Takes no more of what is written, as when the process has died. */
	stop(): void;
}

async function quiet(count: () => number): Promise<void> {
	let last = -1;
	while (count() !== last) {
		last = count();
		await new Promise((resolve) => setTimeout(resolve, 60));
	}
}

export async function record(
	{cols, rows, prompt}: {cols: number; rows: number; prompt: string},
	run: (recorder: Recorder) => Promise<void>,
): Promise<Recording> {
	const terminal = new MockProcess({cols, rows});
	const steps: Step[] = [];
	let stopped = false;
	let writes = 0;
	captureRawOutput(terminal, {
		onChunk(chunk) {
			writes++;
			if (stopped) {
				return;
			}
			const last = steps.at(-1);
			if (last && "write" in last) {
				last.write += chunk;
			} else {
				steps.push({write: chunk});
			}
		},
	});
	await new Promise<void>((resolve) => {
		terminal.stdout.write(prompt, () => resolve());
	});
	await run({
		terminal,
		async check(name) {
			await quiet(() => writes);
			steps.push({check: name});
		},
		async resize(newCols, newRows) {
			await quiet(() => writes);
			steps.push({resize: [newCols, newRows]});
			terminal.resize(newCols, newRows);
			terminal.emit("SIGWINCH");
		},
		stop() {
			stopped = true;
		},
	});
	return {cols, rows, steps};
}

export interface Emulator {
	name: string;

	/** Why the emulator cannot run here, or null. */
	missing: string | null;
	replay(recordings: Recording[]): Promise<Array<Record<string, State>>>;
}

const MOUSE_MODES: Array<[number, MouseMode]> = [
	[9, "x10"],
	[1000, "button"],
	[1002, "drag"],
	[1003, "any"],
];

// ghostty-web reads a flag for each mouse mode, not which of several set
// reports, so with more than one set the mode is not read.
function ghosttyMouse(on: (mode: number) => boolean): MouseMode | undefined {
	const set = MOUSE_MODES.filter(([mode]) => on(mode));
	return set.length === 0 ? "none" : set.length === 1 ? set[0][1] : undefined;
}

function writeTo(
	terminal: InstanceType<typeof Terminal>,
	data: string,
): Promise<void> {
	return new Promise((resolve) => terminal.write(data, resolve));
}

// xterm.js reads back DECRQM for the modes its API leaves out.
async function askXterm(
	terminal: InstanceType<typeof Terminal>,
	modes: number[],
): Promise<Map<number, boolean>> {
	let answers = "";
	const listener = terminal.onData((data) => (answers += data));
	await writeTo(terminal, modes.map((mode) => `\x1b[?${mode}$p`).join(""));
	listener.dispose();
	const result = new Map<number, boolean>();
	for (const [, mode, value] of answers.matchAll(/\x1b\[\?(\d+);(\d)\$y/g)) {
		result.set(Number(mode), value === "1" || value === "3");
	}
	return result;
}

export const xterm: Emulator = {
	name: "xterm.js",
	missing: null,
	async replay(recordings) {
		const results: Array<Record<string, State>> = [];
		for (const {cols, rows, steps} of recordings) {
			const terminal = new Terminal({
				cols,
				rows,
				// eslint-disable-next-line acrocase/acrocase -- xterm's own option name
				allowProposedApi: true,
			});
			terminal.unicode.register(TABLE_UNICODE_VERSION);
			terminal.unicode.activeVersion = TABLE_UNICODE_VERSION.version;
			const checks: Record<string, State> = {};
			for (const step of steps) {
				if ("write" in step) {
					await writeTo(terminal, step.write);
				} else if ("resize" in step) {
					terminal.resize(...step.resize);
				} else {
					const buffer = terminal.buffer.active;
					const asked = await askXterm(terminal, [25, 1006]);
					const tracking = terminal.modes.mouseTrackingMode;
					checks[step.check] = {
						cursor: {
							row: buffer.cursorY,
							col: Math.min(buffer.cursorX, terminal.cols - 1),
						},
						screen: buffer.type === "alternate" ? "alternate" : "main",
						modes: {
							mouse: tracking === "vt200" ? "button" : tracking,
							sgrMouse: asked.get(1006),
							bracketedPaste: terminal.modes.bracketedPasteMode,
							focusReporting: terminal.modes.sendFocusMode,
							cursorVisible: asked.get(25),
							synchronizedOutput: terminal.modes.synchronizedOutputMode,
						},
					};
				}
			}
			terminal.dispose();
			results.push(checks);
		}
		return results;
	},
};

const GHOSTTY_MODULE = await WebAssembly.compile(
	readFileSync(
		new URL("../node_modules/ghostty-web/ghostty-vt.wasm", import.meta.url),
	),
);

export const ghostty: Emulator = {
	name: "libghostty",
	missing: null,
	async replay(recordings) {
		const results: Array<Record<string, State>> = [];
		for (const {cols, rows, steps} of recordings) {
			// One instance per terminal, as tests/ghostty-oracle.ts explains.
			const instance = new WebAssembly.Instance(GHOSTTY_MODULE, {
				env: {log() {}},
			});
			const terminal = new Ghostty(instance).createTerminal(cols, rows, {
				scrollbackLimit: 100,
			});
			const checks: Record<string, State> = {};
			try {
				for (const step of steps) {
					if ("write" in step) {
						terminal.write(step.write);
					} else if ("resize" in step) {
						terminal.resize(...step.resize);
					} else {
						const cursor = terminal.getCursor();
						const on = (mode: number) => terminal.getMode(mode, false);
						checks[step.check] = {
							cursor: {
								row: cursor.y,
								col: Math.min(cursor.x, terminal.cols - 1),
							},
							screen: terminal.isAlternateScreen() ? "alternate" : "main",
							modes: {
								mouse: ghosttyMouse(on),
								sgrMouse: on(1006),
								bracketedPaste: on(2004),
								focusReporting: on(1004),
								cursorVisible: on(25),
								synchronizedOutput: on(2026),
							},
						};
					}
				}
			} finally {
				terminal.free();
			}
			results.push(checks);
		}
		return results;
	},
};

const KITTY = process.env.TERMDOM_KITTY ?? "kitty";
const KITTY_SCRIPT = fileURLToPath(
	new URL("./replay-kitty.py", import.meta.url),
);

function findKitty(): string | null {
	const found = spawnSync(
		KITTY,
		["+runpy", "import kitty.fast_data_types"],
		{encoding: "utf8"},
	);
	return found.status === 0
		? null
		: `${KITTY} could not run: ${found.error?.message ?? found.stderr.trim()}`;
}

export const kitty: Emulator = {
	name: "kitty",
	missing: findKitty(),
	async replay(recordings) {
		const run = spawnSync(
			KITTY,
			["+launch", KITTY_SCRIPT],
			{
				input: JSON.stringify(recordings),
				encoding: "utf8",
				maxBuffer: 64 * 1024 * 1024,
			},
		);
		if (run.status !== 0) {
			throw new Error(`kitty replay failed: ${run.stderr}`);
		}
		return JSON.parse(run.stdout);
	},
};

const TMUX = process.env.TERMDOM_TMUX ?? "tmux";

function findTmux(): string | null {
	const found = spawnSync(TMUX, ["-V"], {encoding: "utf8"});
	if (found.status !== 0) {
		return `${TMUX} could not run: ${found.error?.message ?? found.stderr.trim()}`;
	}
	// bracket_paste_flag is new in 3.7.
	const version = /(\d+)\.(\d+)/.exec(found.stdout);
	const [major, minor] = version === null
		? [0, 0]
		: version.slice(1).map(Number);
	return major > 3 || (major === 3 && minor >= 7)
		? null
		: `${found.stdout.trim()} cannot say whether bracketed paste is on (3.7 or later can)`;
}

// tmux's own formats for what a pane has set. It has none for focus
// reporting.
const TMUX_FORMAT = [
	"cursor_x",
	"cursor_y",
	"alternate_on",
	"mouse_all_flag",
	"mouse_button_flag",
	"mouse_standard_flag",
	"mouse_sgr_flag",
	"bracket_paste_flag",
	"cursor_flag",
	"pane_width",
	"pane_height",
	"pane_title",
].map((name) => `#{${name}}`).join("\t");

// The pane reads the name of each file to write from a FIFO it holds open,
// writes it untranslated, and sets its title to that name after it, which
// tells the test that tmux has taken in everything before.
const PANE_SCRIPT =
	"stty raw -echo; exec 3<>\"$0\"; " +
	"while IFS= read -r f <&3; do cat \"$f\"; printf '\\033]2;%s\\007' \"$f\"; done";

export const tmux: Emulator = {
	name: "tmux",
	missing: findTmux(),
	async replay(recordings) {
		const directory = mkdtempSync(join(tmpdir(), "termdom-replay-"));
		// A server of its own, so no one's own tmux is touched.
		const socket = join(directory, "socket");
		const config = join(directory, "tmux.conf");
		writeFileSync(config, "set -g status off\nset -g history-limit 100\n");
		const env = {...process.env};
		delete env.TMUX;
		const run = (...args: string[]) => {
			const result = spawnSync(
				TMUX,
				["-S", socket, "-f", config, ...args],
				{encoding: "utf8", env},
			);
			if (result.status !== 0) {
				throw new Error(`tmux ${args[0]} failed: ${result.stderr}`);
			}
			return result.stdout.replace(/\n$/, "");
		};
		const read = (session: string) =>
			run("display-message", "-p", "-t", session, TMUX_FORMAT).split("\t");
		const until = async (what: string, condition: () => boolean) => {
			const deadline = Date.now() + 10000;
			while (!condition()) {
				if (Date.now() > deadline) {
					throw new Error(`tmux: timed out waiting for ${what}`);
				}
				await new Promise((resolve) => setTimeout(resolve, 10));
			}
		};
		const results: Array<Record<string, State>> = [];
		try {
			for (const [index, {cols, rows, steps}] of recordings.entries()) {
				const session = `replay-${index}`;
				const fifo = join(directory, `${session}.fifo`);
				spawnSync("mkfifo", [fifo]);
				run(
					"new-session",
					"-d",
					"-s",
					session,
					"-x",
					`${cols}`,
					"-y",
					`${rows}`,
					"sh",
					"-c",
					PANE_SCRIPT,
					fifo,
				);
				const checks: Record<string, State> = {};
				for (const [number, step] of steps.entries()) {
					if ("write" in step) {
						const file = join(directory, `${session}-${number}`);
						writeFileSync(file, step.write);
						writeFileSync(fifo, `${file}\n`);
						await until(`step ${number}`, () => read(session)[11] === file);
					} else if ("resize" in step) {
						const [width, height] = step.resize;
						run(
							"resize-window",
							"-t",
							session,
							"-x",
							`${width}`,
							"-y",
							`${height}`,
						);
						await until(`the resize to ${width}x${height}`, () => {
							const fields = read(session);
							return fields[9] === `${width}` && fields[10] === `${height}`;
						});
					} else {
						const fields = read(session);
						const [col, row] = fields.map(Number);
						const [, , alternate, all, button, standard, sgr, paste, cursor] =
							fields.map((field) => field === "1");
						checks[step.check] = {
							cursor: {row, col: Math.min(col, cols - 1)},
							screen: alternate ? "alternate" : "main",
							modes: {
								mouse: all
									? "any"
									: button ? "drag" : standard ? "button" : "none",
								sgrMouse: sgr,
								bracketedPaste: paste,
								cursorVisible: cursor,
							},
						};
					}
				}
				run("kill-session", "-t", session);
				results.push(checks);
			}
		} finally {
			spawnSync(TMUX, ["-S", socket, "kill-server"], {env});
			rmSync(directory, {recursive: true, force: true});
		}
		return results;
	},
};

export const EMULATORS: Emulator[] = [xterm, ghostty, kitty, tmux];

/**
 * Where an emulator's state differs from what was expected, one line each,
 * naming the emulator and the check. A mode the emulator does not expose is
 * not compared.
 */
export function compare(
	emulator: string,
	check: string,
	expected: {
		cursor?: Partial<State["cursor"]>;
		screen?: State["screen"];
		modes?: Modes;
	},
	actual: State | undefined,
): string[] {
	if (actual === undefined) {
		return [`${emulator}, ${check}: no state was read`];
	}
	const differences: string[] = [];
	const differ = (what: string, want: unknown, got: unknown) => {
		if (want !== undefined && got !== undefined && want !== got) {
			differences.push(
				`${emulator}, ${check}: ${what} is ${JSON.stringify(got)}, not ${JSON.stringify(want)}`,
			);
		}
	};
	differ("cursor row", expected.cursor?.row, actual.cursor.row);
	differ("cursor column", expected.cursor?.col, actual.cursor.col);
	differ("screen", expected.screen, actual.screen);
	for (const [name, want] of Object.entries(expected.modes ?? {})) {
		differ(name, want, actual.modes[name as keyof Modes]);
	}
	return differences;
}
