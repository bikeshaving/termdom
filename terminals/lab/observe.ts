/**
 * Watches a terminal from outside, in place of the person a report asks:
 *
 *   bun terminals/lab/observe.ts <x11|wayland|macos|tmux> <log file> <observation>
 *
 * scripts/terminal-report.ts runs it through --observe-with once it has
 * written an observation's sequence. It exits 0 for seen, 1 for not seen
 * and 2 where it can't tell; for a key, 0 once the key is pressed. What it
 * saw goes to the log.
 */
import {spawnSync} from "node:child_process";
import {appendFileSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";

type Kind = "x11" | "wayland" | "macos" | "tmux";

const SEEN = 0;
const NOT_SEEN = 1;
const CANNOT = 2;

const TEXT = "TermDOM report";
const TMUX = ["-L", "termdom-lab"];

function run(command: string, args: string[]): {ok: boolean; out: Buffer} {
	const result = spawnSync(command, args, {maxBuffer: 1 << 28});
	return {ok: result.status === 0, out: result.stdout ?? Buffer.alloc(0)};
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Asks `look` a few times, as the terminal may take a moment. */
async function poll(look: () => boolean, times = 10): Promise<number> {
	for (let i = 0; i < times; i++) {
		if (look()) {
			return SEEN;
		}
		await sleep(200);
	}
	return NOT_SEEN;
}

/** Whether a binary PPM (P6) has a pixel of the magenta OSC 12 asks for. */
function hasMagenta(ppm: Buffer): boolean {
	const header = /^P6\s+(?:#.*\s+)*(\d+)\s+(\d+)\s+(\d+)\s/.exec(
		ppm.subarray(0, 200).toString("latin1"),
	);
	if (header === null || Number(header[3]) > 255) {
		return false;
	}
	for (let i = header[0].length; i + 2 < ppm.length; i += 3) {
		if (ppm[i] > 230 && ppm[i + 1] < 30 && ppm[i + 2] > 230) {
			return true;
		}
	}
	return false;
}

function screenshot(kind: Kind): Buffer | undefined {
	const result = kind === "x11"
		? run("sh", ["-c", "xwd -root -silent | xwdtopnm 2>/dev/null"])
		: run("grim", ["-t", "ppm", "-"]);
	return result.ok ? result.out : undefined;
}

function osascript(script: string): {ok: boolean; out: Buffer} {
	return run("osascript", ["-e", script]);
}

const has = (out: Buffer) => out.toString("utf8").includes(TEXT);

async function title(kind: Kind): Promise<number> {
	switch (kind) {
		case "x11":
			return poll(() => run("xdotool", ["search", "--name", TEXT]).ok);
		case "macos": {
			const windows = () =>
				osascript(
					'tell application "System Events" to get name of every window of (every process whose background only is false)',
				);
			// Without the Accessibility grant System Events answers nothing.
			if (!windows().ok) {
				return CANNOT;
			}
			return poll(() => has(windows().out));
		}
		case "tmux":
			return poll(() =>
				has(
					run("tmux", [...TMUX, "list-panes", "-a", "-F", "#{pane_title}"]).out,
				),
			);
		default:
			return CANNOT;
	}
}

async function clipboard(kind: Kind): Promise<number> {
	const [command, ...args] = {
		x11: ["xclip", "-o", "-selection", "clipboard"],
		wayland: ["wl-paste", "-n"],
		macos: ["pbpaste"],
		tmux: ["tmux", ...TMUX, "show-buffer"],
	}[kind];
	return poll(() => has(run(command, args).out), 5);
}

async function cursorColor(kind: Kind): Promise<number> {
	if (kind !== "x11" && kind !== "wayland") {
		return CANNOT;
	}
	// Four looks over more than a blink.
	for (let i = 0; i < 4; i++) {
		const image = screenshot(kind);
		if (image === undefined) {
			return CANNOT;
		}
		if (hasMagenta(image)) {
			return SEEN;
		}
		await sleep(300);
	}
	return NOT_SEEN;
}

function shiftEnter(kind: Kind): number {
	switch (kind) {
		case "x11": {
			const windows = run("xdotool", [
				"search",
				"--onlyvisible",
				"--maxdepth",
				"1",
				"--name",
				".*",
			]).out.toString().trim().split("\n").filter(Boolean);
			if (windows.length === 0) {
				return CANNOT;
			}
			run("xdotool", ["windowfocus", windows[windows.length - 1]]);
			return run("xdotool", ["key", "--clearmodifiers", "shift+Return"]).ok
				? SEEN
				: CANNOT;
		}
		case "wayland":
			return run("wtype", ["-M", "shift", "-k", "Return", "-m", "shift"]).ok
				? SEEN
				: CANNOT;
		case "macos":
			return osascript(
				'tell application "System Events" to key code 36 using shift down',
			).ok
				? SEEN
				: CANNOT;
		case "tmux":
			return run("tmux", [...TMUX, "send-keys", "S-Enter"]).ok ? SEEN : CANNOT;
	}
}

/**
 * Keeps a picture of the screen beside the log: a PNG where there is a
 * display, and tmux's own text where there is none. Never an answer.
 */
async function specimen(
	kind: Kind,
	dir: string,
	name = "specimen",
): Promise<number> {
	// Time for the terminal to draw what was just written.
	await sleep(1500);
	const png = join(dir, `${name}.png`);
	if (kind === "x11") {
		// A PPM where this netpbm has no pnmtopng that works.
		const ppm = screenshot(kind);
		if (ppm !== undefined && ppm.length > 0) {
			const kept = join(dir, `${name}.ppm`);
			writeFileSync(kept, ppm);
			run("sh", ["-c", `pnmtopng "${kept}" > "${png}"`]);
		}
	} else if (kind === "wayland") {
		run("grim", [png]);
	} else if (kind === "macos") {
		run("screencapture", ["-x", png]);
	} else {
		writeFileSync(
			join(dir, `${name}.txt`),
			run("tmux", [...TMUX, "capture-pane", "-p"]).out,
		);
	}
	return CANNOT;
}

const [kind, log, observation] = process.argv.slice(2) as [
	Kind,
	string,
	string,
];
const status = observation === "specimen"
	? await specimen(kind, dirname(log))
	: observation === "wrap"
	? await specimen(kind, dirname(log), "wrap")
	: observation === "title"
	? await title(kind)
	: observation === "clipboard"
			? await clipboard(kind)
			: observation === "cursorColor"
				? await cursorColor(kind)
				: observation === "modifyOtherKeys" ? shiftEnter(kind) : CANNOT;
appendFileSync(
	log,
	`${observation}: ${["seen", "not seen", "can't tell"][status]}\n`,
);
process.exit(status);
