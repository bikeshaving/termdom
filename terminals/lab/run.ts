/**
 * Runs scripts/terminal-report.ts inside one terminal, unattended, and
 * keeps the report it writes.
 *
 *   bun terminals/lab/run.ts <row or terminal> --out <dir> [--install] [--observe] [--timeout <seconds>]
 *   bun terminals/lab/run.ts plan [moving|due|all|<terminal>]   # rows, as GitHub Actions matrices
 *
 * A row is one of ROWS in versions.ts, by its id; a terminal is one of
 * TERMINALS in terminals.ts, run as it is already installed here.
 * --install lets the row's install step run, which is for a CI runner.
 * --observe has the machine watch for what a person would; it takes the
 * clipboard and presses a key, so it too is for a runner.
 */
import {type ChildProcess, spawn, spawnSync} from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readdirSync,
	readFileSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import {release, tmpdir} from "node:os";
import {join} from "node:path";

import type {Report} from "../queries.ts";
import {ASKED} from "./asked.ts";
import {findTerminal, type OS, type Terminal} from "./terminals.ts";
import {type Row, rowId, ROWS, runnerOf} from "./versions.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const LIB = join(import.meta.dirname, "lib.sh");
const OS_NAME: OS = process.platform === "darwin"
	? "macos"
	: process.platform === "win32" ? "windows" : "linux";
const CI = process.env.GITHUB_ACTIONS === "true";

function fail(message: string): never {
	process.stderr.write(`${message}\n`);
	process.exit(1);
}

function say(message: string): void {
	process.stderr.write(`lab: ${message}\n`);
}

function quote(text: string): string {
	return `'${text.replace(/'/g, "'\\''")}'`;
}

/** Runs a snippet with lib.sh sourced, and gives back what it printed. */
function sh(
	snippet: string,
	env: Record<string, string>,
	print = false,
): string {
	const result = spawnSync(
		"sh",
		["-c", `. ${quote(LIB)}; ${snippet}`],
		{
			env: {...process.env, ...env},
			stdio: ["ignore", print ? "inherit" : "pipe", "inherit"],
			encoding: "utf8",
		},
	);
	if (result.status !== 0) {
		fail(`Failed (${result.status}): ${snippet}`);
	}
	return (result.stdout ?? "").trim();
}

// "newest" is the last row of each terminal on each system, "all" every
// row, and anything else the rows of the terminal with that name.
const REPORTS = join(import.meta.dirname, "..", "reports");
const UNAVAILABLE = join(import.meta.dirname, "unavailable.json");

// A row whose version is whatever its source has today, not a pinned one.
function moving(row: Row): boolean {
	return (
		row.install === "local" ||
		row.install === "brew" ||
		(row.install === "distro" && (row.image ?? "").startsWith("archlinux"))
	);
}

function measuredRows(): Set<string> {
	const rows = new Set<string>();
	for (const name of readdirSync(REPORTS)) {
		if (!name.endsWith(".json")) {
			continue;
		}
		const report =
			JSON.parse(readFileSync(join(REPORTS, name), "utf8")) as Report;
		if (report.row !== undefined && report.asked === ASKED) {
			rows.add(report.row);
		}
	}
	return rows;
}

function unavailableRows(): Set<string> {
	const entries =
		JSON.parse(readFileSync(UNAVAILABLE, "utf8")) as Array<{row: string}>;
	return new Set(entries.map((entry) => entry.row));
}

// "moving" is the rows without a pinned version. "due" adds the pinned
// rows with no report for the questions asked today, leaving out those
// known not to run. A terminal's name is its due rows, and "all" is every
// row again.
function scoped(scope: string): Row[] {
	if (scope === "all") {
		return ROWS;
	}
	if (scope === "moving") {
		return ROWS.filter(moving);
	}
	const measured = measuredRows();
	const unavailable = unavailableRows();
	const due = ROWS.filter(
		(row) =>
			!unavailable.has(rowId(row)) &&
			(moving(row) || !measured.has(rowId(row))),
	);
	return scope === "due" ? due : due.filter((row) => row.terminal === scope);
}

const SOURCES: Record<string, string | undefined> = {
	distro: "from the distribution's package",
	build: "built from source",
	release: "from its release binary",
};

function plan(scope: string): void {
	const chosen = scoped(scope);
	for (const os of ["linux", "macos", "windows"] as const) {
		const rows = chosen.filter((row) => row.os === os)
			.map((row) => ({
				id: rowId(row),
				runner: runnerOf(row),
				image: row.image ?? "",
			}));
		process.stdout.write(`${os}=${JSON.stringify(rows)}\n`);
	}
}

function option(args: string[], name: string): string | undefined {
	const at = args.indexOf(name);
	return at === -1 ? undefined : args[at + 1];
}

function running(app: string): boolean {
	if (OS_NAME === "windows") {
		return spawnSync(
			"tasklist",
			["/FI", `IMAGENAME eq ${app}.exe`],
			{encoding: "utf8"},
		).stdout.includes(app);
	}
	return spawnSync("pgrep", ["-x", app]).status === 0;
}

function quit(app: string): void {
	if (OS_NAME === "windows") {
		spawnSync("taskkill", ["/IM", `${app}.exe`, "/F"]);
	} else if (OS_NAME === "macos") {
		spawnSync("osascript", ["-e", `quit app "${app}"`], {timeout: 5000});
		spawnSync("pkill", ["-x", app]);
	}
}

/** Where this ran, for the report's `how`. */
function place(): string {
	const actions = CI ? " (GitHub Actions)" : "";
	if (OS_NAME === "macos") {
		const version = spawnSync(
			"sw_vers",
			["-productVersion"],
			{encoding: "utf8"},
		).stdout.trim();
		return `on macOS ${version}${actions}`;
	}
	if (OS_NAME === "windows") {
		return `on Windows ${release()}${actions}`;
	}
	const image = process.env.LAB_IMAGE;
	if (image) {
		return `in a ${image} container${actions}`;
	}
	const os = existsSync("/etc/os-release")
		? readFileSync("/etc/os-release", "utf8")
		: "";
	return `on ${/^PRETTY_NAME="?([^"\n]*)/m.exec(os)?.[1] ?? "Linux"}${actions}`;
}

async function waitFor(
	check: () => boolean,
	seconds: number,
): Promise<boolean> {
	const end = Date.now() + seconds * 1000;
	while (Date.now() < end) {
		if (check()) {
			return true;
		}
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	return check();
}

function exited(child: ChildProcess): boolean {
	return child.exitCode !== null || child.signalCode !== null;
}

function killGroup(child: ChildProcess): void {
	if (exited(child) || child.pid === undefined) {
		return;
	}
	try {
		process.kill(OS_NAME === "windows" ? child.pid : -child.pid, "SIGKILL");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
			throw error;
		}
	}
}

interface Display {
	env: Record<string, string>;
	wrap: string[];
	name: string;
	observer?: string;
	servers: ChildProcess[];
}

async function startXvfb(): Promise<ChildProcess> {
	const server = spawn(
		"Xvfb",
		[":99", "-screen", "0", "1280x800x24", "-nolisten", "tcp"],
		{stdio: "ignore"},
	);
	if (!(await waitFor(() => existsSync("/tmp/.X11-unix/X99"), 15))) {
		fail("Xvfb did not start");
	}
	return server;
}

async function startDisplay(terminal: Terminal, dir: string): Promise<Display> {
	if (terminal.display === "x11") {
		const server = await startXvfb();
		return {
			env: {DISPLAY: ":99"},
			wrap: [],
			name: "under Xvfb",
			observer: "x11",
			servers: [server],
		};
	}
	if (terminal.display === "wayland") {
		const runtime = join(dir, "xdg");
		mkdirSync(runtime, {mode: 0o700});
		const env = {
			XDG_RUNTIME_DIR: runtime,
			WLR_BACKENDS: "headless",
			WLR_LIBINPUT_NO_DEVICES: "1",
			WLR_RENDERER: "pixman",
			WLR_RENDERER_ALLOW_SOFTWARE: "1",
		};
		// cage before 0.1.5 will not run as root, which a container is.
		const cage = spawnSync(
			"cage",
			["--", "true"],
			{env: {...process.env, ...env}, timeout: 10000},
		);
		if (cage.status === 0) {
			return {
				env,
				wrap: ["cage", "--"],
				name: "under cage, headless",
				observer: "wayland",
				servers: [],
			};
		}
		// Headless weston has no keyboard, and foot will not start without one.
		const server = await startXvfb();
		const weston = spawn(
			"weston",
			[
				"--backend=x11-backend.so",
				"--use-pixman",
				"--socket=wayland-lab",
				"--idle-time=0",
			],
			{stdio: "ignore", env: {...process.env, ...env, DISPLAY: ":99"}},
		);
		if (!(await waitFor(() => existsSync(join(runtime, "wayland-lab")), 15))) {
			weston.kill();
			server.kill();
			fail("weston did not start");
		}
		return {
			env: {...env, WAYLAND_DISPLAY: "wayland-lab"},
			wrap: [],
			name: "under weston in Xvfb",
			servers: [weston, server],
		};
	}
	if (terminal.display === "none") {
		return {env: {}, wrap: [], name: "", observer: "tmux", servers: []};
	}
	return {
		env: {},
		wrap: [],
		name: "",
		observer: OS_NAME === "macos" ? "macos" : undefined,
		servers: [],
	};
}

/** Keeps what the screen shows when no report came, for whoever reads the run. */
function screenshot(out: string, env: Record<string, string>): void {
	mkdirSync(out, {recursive: true});
	const path = quote(join(out, "screen.png"));
	const command = OS_NAME === "macos"
		? `screencapture -x ${path}`
		: `xwd -root -silent | xwdtopnm | pnmtopng > ${path}`;
	if (OS_NAME !== "windows") {
		spawnSync("sh", ["-c", command], {env: {...process.env, ...env}});
	}
}

/** A copy of the report script whose reports land in `dir`, not the repository's. */
function stage(dir: string): string {
	mkdirSync(join(dir, "scripts"), {recursive: true});
	mkdirSync(join(dir, "terminals", "reports"), {recursive: true});
	copyFileSync(
		join(ROOT, "scripts", "terminal-report.ts"),
		join(dir, "scripts", "terminal-report.ts"),
	);
	copyFileSync(
		join(ROOT, "terminals", "queries.ts"),
		join(dir, "terminals", "queries.ts"),
	);
	symlinkSync(
		join(ROOT, "node_modules"),
		join(dir, "node_modules"),
		"junction",
	);
	return join(dir, "terminals", "reports");
}

async function main(args: string[]): Promise<void> {
	if (args[0] === "plan") {
		plan(args[1] ?? "moving");
		return;
	}
	const target = args[0];
	const out = option(args, "--out");
	if (target === undefined || target.startsWith("-") || out === undefined) {
		fail(
			"Usage: bun terminals/lab/run.ts <row or terminal> --out <dir> [--install] [--observe] [--timeout <seconds>]\n" +
				"       bun terminals/lab/run.ts plan [moving|due|all|<terminal>]",
		);
	}
	const row: Row | undefined = ROWS.find((row) => rowId(row) === target);
	if (row !== undefined && row.os !== OS_NAME) {
		fail(`${target} runs on ${row.os}, not ${OS_NAME}.`);
	}
	const terminal = findTerminal(row?.terminal ?? target, OS_NAME);
	if (terminal === undefined) {
		fail(`No ${target} for ${OS_NAME}. Rows: ${ROWS.map(rowId).join(", ")}`);
	}
	const method = row?.install ?? ("local" in terminal.install ? "local" : "");
	if (method !== "local" && method !== "" && !args.includes("--install")) {
		fail(`${target} installs with ${method}; pass --install to let it.`);
	}
	const timeout = Number(option(args, "--timeout") ?? 120);

	const dir = mkdtempSync(join(tmpdir(), "termdom-lab-"));
	const lab = join(dir, "lab");
	const home = join(dir, "home");
	mkdirSync(lab);
	mkdirSync(home);
	const env: Record<string, string> = {
		LAB: lab,
		TERMINAL_DIR: home,
		VERSION: row?.version ?? "",
		URL: row?.url ?? "",
	};
	say(`${target} in ${dir}`);

	if (args.includes("--install") && OS_NAME === "linux") {
		if (terminal.display === "x11") {
			sh("display_x11", env, true);
		} else if (terminal.display === "wayland") {
			sh("display_wayland", env, true);
		}
	}
	if (method !== "") {
		const install = terminal.install[method];
		if (install === undefined) {
			fail(`${terminal.id} has no ${method} install`);
		}
		sh(install, env, true);
	}

	let version = sh(terminal.version, env);
	if (version === "") {
		say(`no version from "${terminal.version}"; using ${row?.version}`);
		version = row?.version ?? fail("No version");
	} else if (
		row !== undefined && row.install !== "local" && version !== row.version
	) {
		say(`expected ${row.version}, have ${version}`);
	}
	const frontend = terminal.frontend === undefined
		? undefined
		: sh(terminal.frontend, env);

	if (terminal.app !== undefined && running(terminal.app) && !CI) {
		if (terminal.launch.includes("open -a ")) {
			fail(
				`${terminal.app} is running. The report would open in it; quit it first.`,
			);
		}
	}
	const wasRunning = terminal.app !== undefined && running(terminal.app);

	const display = await startDisplay(terminal, dir);
	const reports = stage(join(dir, "stage"));
	const log = join(dir, "observed.log");
	writeFileSync(log, "");
	const observe = args.includes("--observe") && display.observer !== undefined
		? [
			"--observe-with",
			[
				process.execPath,
				join(import.meta.dirname, "observe.ts"),
				display.observer,
				log,
			].map(quote).join(" "),
		]
		: ["--no-observe"];
	const report = [
		process.execPath,
		join(dir, "stage", "scripts", "terminal-report.ts"),
		terminal.name,
		version,
		...observe,
	].map(quote).join(" ");

	const output = openSync(join(dir, "launch.log"), "w");
	const launch = spawn(
		display.wrap[0] ?? "sh",
		[
			...display.wrap.slice(1),
			...(display.wrap.length > 0 ? ["sh"] : []),
			"-c",
			terminal.launch,
		],
		{
			cwd: ROOT,
			detached: OS_NAME !== "windows",
			stdio: ["ignore", output, output],
			env: {
				...process.env,
				...env,
				...display.env,
				...(OS_NAME === "linux" &&
					{HOME: home, LANG: "C.UTF-8", LIBGL_ALWAYS_SOFTWARE: "1"}),
				REPORT: report,
			},
		},
	);

	const found = await waitFor(() => readdirSync(reports).length > 0, timeout);
	if (!found && CI) {
		screenshot(out, display.env);
	}
	// Time to finish writing the report, and for the terminal to close.
	await new Promise((resolve) => setTimeout(resolve, 500));
	await waitFor(() => exited(launch), found ? 10 : 0);
	if (terminal.stop !== undefined) {
		sh(terminal.stop, env);
	}
	// A copy started for this run has the run's directory in its arguments,
	// and is ended by that, never by name beside one already running.
	if (OS_NAME !== "windows") {
		const ours = () => spawnSync("pgrep", ["-f", dir]).status === 0;
		await waitFor(() => !ours(), 5);
		spawnSync("pkill", ["-f", dir]);
	}
	if (terminal.app !== undefined && !wasRunning) {
		quit(terminal.app);
	}
	killGroup(launch);
	for (const server of display.servers) {
		server.kill("SIGKILL");
	}
	const launched = readFileSync(join(dir, "launch.log"), "utf8").trim();
	if (launched !== "") {
		say(`the launch printed:\n${launched}`);
	}
	if (!found) {
		fail(`No report from ${terminal.name} ${version} after ${timeout}s.`);
	}

	const name = readdirSync(reports)[0];
	const data = JSON.parse(readFileSync(join(reports, name), "utf8")) as Report;
	if (!data.answers.da1) {
		fail(
			`${terminal.name} ${version} sent nothing back to DA1: the report ran without a working terminal.`,
		);
	}
	const observed = readFileSync(log, "utf8").trim();
	if (observed !== "") {
		say(`observed:\n${observed}`);
	}
	if (row !== undefined) {
		data.row = rowId(row);
	}
	data.asked = ASKED;
	data.how = [
		`In ${frontend ?? `${terminal.name} ${version}`}`,
		row === undefined ? undefined : SOURCES[row.install],
		terminal.setting,
		display.name,
		place(),
	].filter(Boolean).join(", ");
	mkdirSync(out, {recursive: true});
	const path = join(out, name.replace(/\.json$/, `-${OS_NAME}.json`));
	writeFileSync(path, `${JSON.stringify(data, null, "\t")}\n`);
	process.stdout.write(`${path}\n`);
}

await main(process.argv.slice(2));
