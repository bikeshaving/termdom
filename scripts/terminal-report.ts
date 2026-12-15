/**
 * Ask a terminal what it supports, and print its answers as a report.
 *
 *   bun scripts/terminal-report.ts "Ghostty" 1.2.0   # the terminal this runs in
 *   bun scripts/terminal-report.ts "Ghostty" 1.2.0 --no-observe   # queries only
 *   bun scripts/terminal-report.ts --headless        # xterm.js, in process
 *   bun scripts/terminal-report.ts "Ghostty" 1.2.0 --observe-with "<command>"
 *
 * Everything goes over the terminal's own stream: each query is written,
 * then a device attributes query, which every terminal answers, so that
 * its reply marks the end of whatever came before it. What no query
 * settles is tried, and the person running this says what they saw;
 * --no-observe skips that, so a run needs no one at the keyboard.
 * --observe-with hands the watching to a program instead of a person: it
 * is run as `<command> <observation id>` once the sequence is written,
 * and exits 0 for seen, 1 for not seen and anything else where it can't
 * tell. Where a key is to be pressed, it presses it. A
 * report is saved under terminals/reports/, and the website's Terminals
 * pages read the reports.
 */
import {spawn} from "node:child_process";
import {readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import xtermPkg from "@xterm/headless";

import {
	advanceBytes,
	ADVANCES,
	type Observation,
	OBSERVATIONS,
	QUERIES,
	type Report,
	SPECIMEN,
	WRAPS,
	wrapSize,
	wrapSpecimen,
} from "../terminals/queries.ts";

const ROOT = join(import.meta.dirname, "..");
const SENTINEL = "\x1b[c";

const SENTINEL_REPLY = /\x1b\[\?[\d;]*c/;
const WAIT_MS = 1000;

function version(name: string): string {
	const {version} = JSON.parse(
		readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8"),
	) as {version: string};
	return version;
}

function save(report: Report): void {
	const slug = `${report.terminal}-${report.version}`
		.toLowerCase()
		.replace(/[^a-z0-9.]+/g, "-");
	const path = join(ROOT, "terminals", "reports", `${slug}.json`);
	writeFileSync(path, `${JSON.stringify(report, null, "\t")}\n`);
	process.stderr.write(`${path}\n`);
}

const today = new Date().toISOString().slice(0, 10);

async function reportXterm(): Promise<Report> {
	const terminal = new xtermPkg.Terminal({
		cols: 80,
		rows: 24,
		// eslint-disable-next-line acrocase/acrocase -- xterm's own option name
		allowProposedApi: true,
	});
	let reply = "";
	terminal.onData((data) => {
		reply += data;
	});
	const answers: Record<string, string> = {};
	for (const query of QUERIES) {
		reply = "";
		await new Promise<void>((resolve) => terminal.write(query.bytes, resolve));
		await new Promise((resolve) => setTimeout(resolve, 20));
		answers[query.id] = reply;
	}
	const advances: Record<string, string> = {};
	for (const advance of ADVANCES) {
		reply = "";
		await new Promise<void>((resolve) =>
			terminal.write(advanceBytes(advance), resolve),
		);
		await new Promise((resolve) => setTimeout(resolve, 20));
		advances[advance.id] = reply;
	}

	const wraps: Record<string, string> = {};
	for (const wrap of WRAPS) {
		reply = "";
		const [rows, cols] = wrapSize(wraps.size ?? "");
		await new Promise<void>((resolve) =>
			terminal.write(wrap.bytes(rows, cols), resolve),
		);
		await new Promise((resolve) => setTimeout(resolve, 20));
		wraps[wrap.id] = reply;
	}

	terminal.dispose();
	return {
		terminal: "xterm.js",
		version: version("@xterm/headless"),
		how: "Headless, in process",
		date: today,
		answers,
		advances,
		wraps,
	};
}

/**
 * What the terminal sends back for `bytes`. A device attributes query
 * follows them, and its reply ends the wait. One second ends it otherwise.
 */
function ask(bytes: string): Promise<string> {
	return new Promise((resolve) => {
		let reply = "";
		const timer = setTimeout(finish, WAIT_MS);

		function finish(): void {
			clearTimeout(timer);
			process.stdin.off("data", listen);
			resolve(bytes === SENTINEL ? reply : reply.replace(SENTINEL_REPLY, ""));
		}

		function listen(data: Buffer): void {
			reply += data.toString("latin1");
			if (SENTINEL_REPLY.test(reply)) {
				finish();
			}
		}

		process.stdin.on("data", listen);
		process.stdout.write(bytes === SENTINEL ? bytes : bytes + SENTINEL);
	});
}

const KEY_WAIT_MS = 15000;

/** The next bytes typed, or "" when none come in time. */
function key(wait: number): Promise<string> {
	return new Promise((resolve) => {
		const timer = setTimeout(() => finish(""), wait);

		function finish(data: string): void {
			clearTimeout(timer);
			process.stdin.off("data", listen);
			resolve(data);
		}

		function listen(data: Buffer): void {
			finish(data.toString("latin1"));
		}

		process.stdin.on("data", listen);
	});
}

function say(text: string): void {
	process.stdout.write(`${text}\r\n`);
}

/** Tries one thing and asks. Undefined when the person skips it. */
async function observe(observation: Observation): Promise<boolean | undefined> {
	say("");
	say(`${observation.name}. ${observation.warning ?? ""}`.trimEnd());
	say("Enter to try it, s to skip.");
	const go = await key(KEY_WAIT_MS * 4);
	if (go !== "\r" && go !== "\n") {
		return undefined;
	}
	process.stdout.write(observation.does);
	try {
		if (observation.sent !== undefined) {
			say(`Press ${observation.press}.`);
			return observation.sent.test(await key(KEY_WAIT_MS));
		}
		say(`${observation.see} y or n, s to skip.`);
		for (;;) {
			const answer = (await key(KEY_WAIT_MS * 4)).toLowerCase();
			if (answer === "y" || answer === "n") {
				return answer === "y";
			}
			if (answer === "s" || answer === "" || answer === "\x03") {
				return undefined;
			}
		}
	} finally {
		process.stdout.write(observation.undo);
	}
}

/** The observer's exit status for one observation. */
function runObserver(observer: string, id: string): Promise<number> {
	return new Promise((resolve) => {
		const child = spawn(
			"sh",
			["-c", `${observer} "$1"`, "sh", id],
			{stdio: "ignore"},
		);
		child.on("error", () => resolve(-1));
		child.on("exit", (code) => resolve(code ?? -1));
	});
}

const OBSERVER_KEY_WAIT_MS = 3000;

/** Tries one thing and has the observer say. Undefined where it can't. */
async function observeWith(
	observer: string,
	observation: Observation,
): Promise<boolean | undefined> {
	process.stdout.write(observation.does);
	try {
		if (observation.sent !== undefined) {
			const typed = key(OBSERVER_KEY_WAIT_MS);
			const pressed = (await runObserver(observer, observation.id)) === 0;
			const data = await typed;
			return pressed ? observation.sent.test(data) : undefined;
		}
		const status = await runObserver(observer, observation.id);
		return status === 0 ? true : status === 1 ? false : undefined;
	} finally {
		process.stdout.write(observation.undo);
	}
}

async function reportThisTerminal(
	name: string,
	release: string,
	watch: boolean,
	observer: string | undefined,
): Promise<Report> {
	if (!process.stdin.isTTY || !process.stdout.isTTY) {
		throw new Error("Run this in the terminal to report on.");
	}

	process.stdin.setRawMode(true);
	process.stdin.resume();
	process.stdout.write("\x1b[?1049h");
	const answers: Record<string, string> = {};
	const advances: Record<string, string> = {};
	const advancesClustered: Record<string, string> = {};
	const wraps: Record<string, string> = {};
	const observed: Record<string, boolean> = {};
	try {
		for (const query of QUERIES) {
			answers[query.id] = await ask(query.bytes);
		}
		for (const advance of ADVANCES) {
			advances[advance.id] = await ask(advanceBytes(advance));
		}
		process.stdout.write("\x1b[?2027h");
		for (const advance of ADVANCES) {
			advancesClustered[advance.id] = await ask(advanceBytes(advance));
		}
		process.stdout.write("\x1b[?2027l");
		if (observer !== undefined) {
			process.stdout.write(`\x1b[2J\x1b[H${SPECIMEN}`);
			await runObserver(observer, "specimen");
		}
		process.stdout.write("\x1b[2J\x1b[H");
		wraps.size = await ask(WRAPS[0].bytes(0, 0));
		const [rows, cols] = wrapSize(wraps.size);
		for (const wrap of WRAPS.slice(1).filter((each) => !each.main)) {
			wraps[wrap.id] = await ask(wrap.bytes(rows, cols));
		}
		if (observer !== undefined) {
			process.stdout.write(wrapSpecimen(rows, cols));
			await runObserver(observer, "wrap");
			process.stdout.write("\x1b[?7h\x1b[2J\x1b[H");
		}
		process.stdout.write("\x1b[?1049l");
		for (const wrap of WRAPS.filter((each) => each.main)) {
			wraps[wrap.id] = await ask(wrap.bytes(rows, cols));
		}
		if (observer !== undefined) {
			for (const observation of OBSERVATIONS) {
				const saw = await observeWith(observer, observation);
				if (saw !== undefined) {
					observed[observation.id] = saw;
				}
			}
		} else if (watch) {
			say(
				`${QUERIES.length} questions asked. ${OBSERVATIONS.length} things to watch for:`,
			);
			for (const observation of OBSERVATIONS) {
				const saw = await observe(observation);
				if (saw !== undefined) {
					observed[observation.id] = saw;
				}
			}
		}
	} finally {
		process.stdout.write("\x1b[?7h\x1b[?1049l");
		process.stdin.setRawMode(false);
		process.stdin.pause();
	}

	return {
		terminal: name,
		version: release,
		how: `In the terminal, on ${process.platform}`,
		date: today,
		answers,
		advances,
		advancesClustered,
		wraps,
		...((watch || observer !== undefined) && {observed}),
	};
}

const args = process.argv.slice(2);
const observerAt = args.indexOf("--observe-with");
const observer = observerAt === -1 ? undefined : args.splice(observerAt, 2)[1];
const watch = !args.includes("--no-observe");
const named = args.filter((arg) => arg !== "--no-observe");
if (args[0] === "--headless") {
	save(await reportXterm());
} else if (named.length === 2) {
	save(await reportThisTerminal(named[0], named[1], watch, observer));
} else {
	process.stderr.write(
		"Usage:\n" +
			"  bun scripts/terminal-report.ts <terminal name> <version> [--no-observe]\n" +
			"  bun scripts/terminal-report.ts <terminal name> <version> --observe-with <command>\n" +
			"  bun scripts/terminal-report.ts --headless\n",
	);
	process.exit(1);
}
