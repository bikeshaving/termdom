/**
 * The lifecycle scenarios of tests/replay.test.ts: what each does with a
 * TermDOM attached to the mock process, and the cursor, screen and modes
 * each emulator should then have. scripts/terminal-conformance.ts runs them
 * too, to write terminals/tested/replay.json.
 */
import {TermDOM} from "../src/index.ts";
import type {ReplayResult} from "../terminals/tested.ts";
import {
	compare,
	type Emulator,
	EMULATORS,
	type Modes,
	record,
	type Recorder,
	type Recording,
	type State,
} from "./replay.ts";
import {nextFrame, scriptReplies} from "./test-utils.ts";

export const COLS = 80;
export const ROWS = 24;
export const PROMPT = "$ app\r\n";

// One row each, and a hover rule, which turns motion reporting on too.
const PAGE =
	"<style>button:hover { color: red }</style>" +
	"<div>one</div><div>two</div><button>three</button>";

// The prompt's row, then the page's three.
const BELOW_PAGE = {row: 4, col: 0};

const ENGAGED: Modes = {
	mouse: "any",
	sgrMouse: true,
	bracketedPaste: true,
	focusReporting: true,
	cursorVisible: false,
	synchronizedOutput: false,
};

const RESTORED: Modes = {
	mouse: "none",
	sgrMouse: false,
	bracketedPaste: false,
	focusReporting: false,
	cursorVisible: true,
	synchronizedOutput: false,
	kittyFlags: 0,
};

export interface Expected {
	cursor?: Partial<State["cursor"]>;
	screen?: State["screen"];
	modes?: Modes;
}

export interface Scenario {
	name: string;
	run(recorder: Recorder): Promise<void>;
	expect: Record<string, Expected>;
}

async function attached(
	recorder: Recorder,
	transport = recorder.terminal.sharedTransport,
): Promise<TermDOM> {
	const dom = new TermDOM({transport});
	dom.document.body.innerHTML = PAGE;
	await dom.attach();
	await nextFrame(dom);
	return dom;
}

async function fullscreen(dom: TermDOM): Promise<void> {
	await dom.document.documentElement.requestFullscreen();
	await nextFrame(dom);
}

// What Node does with an exception nothing handles, short of exiting.
function crash(recorder: Recorder): void {
	const handlers = process.listeners("uncaughtException");
	process.removeAllListeners("uncaughtException");
	try {
		process.emit(
			"uncaughtExceptionMonitor",
			new Error("crash"),
			"uncaughtException",
		);
	} finally {
		for (const handler of handlers) {
			process.on("uncaughtException", handler);
		}
	}
	recorder.stop();
}

export const SCENARIOS: Scenario[] = [
	{
		name: "attach and dispose in flow",
		async run(recorder: Recorder): Promise<void> {
			const dom = await attached(recorder);
			await recorder.check("attached");
			await dom.dispose();
			await recorder.check("disposed");
		},
		expect: {
			attached: {screen: "main", modes: ENGAGED},
			disposed: {cursor: BELOW_PAGE, screen: "main", modes: RESTORED},
		},
	},
	{
		name: "fullscreen and dispose",
		async run(recorder: Recorder): Promise<void> {
			const dom = await attached(recorder);
			await fullscreen(dom);
			await recorder.check("fullscreen");
			await dom.dispose();
			await recorder.check("disposed");
		},
		expect: {
			fullscreen: {screen: "alternate", modes: ENGAGED},
			disposed: {cursor: BELOW_PAGE, screen: "main", modes: RESTORED},
		},
	},
	{
		name: "fullscreen before the first frame and dispose",
		async run(recorder: Recorder): Promise<void> {
			const dom = new TermDOM({transport: recorder.terminal.sharedTransport});
			void dom.attach();
			await dom.document.documentElement.requestFullscreen();
			await nextFrame(dom);
			await recorder.check("fullscreen");
			await dom.dispose();
			await recorder.check("disposed");
		},
		expect: {
			fullscreen: {screen: "alternate"},
			disposed: {cursor: {row: 1, col: 0}, screen: "main", modes: RESTORED},
		},
	},
	{
		name: "fullscreen with kitty keyboard flags and dispose",
		async run(recorder: Recorder): Promise<void> {
			scriptReplies(recorder.terminal, [{ask: "\x1b[?u", reply: "\x1b[?0u"}]);
			const dom = await attached(recorder);
			await recorder.check("attached");
			await fullscreen(dom);
			await recorder.check("fullscreen");
			await dom.dispose();
			await recorder.check("disposed");
		},
		expect: {
			attached: {screen: "main", modes: {...ENGAGED, kittyFlags: 5}},
			fullscreen: {screen: "alternate", modes: {...ENGAGED, kittyFlags: 5}},
			disposed: {cursor: BELOW_PAGE, screen: "main", modes: RESTORED},
		},
	},
	{
		name: "suspend and resume",
		async run(recorder: Recorder): Promise<void> {
			const {terminal} = recorder;
			let resume!: () => void;
			const dom = await attached(recorder, {
				...terminal.sharedTransport,
				cols: terminal.stdout.columns,
				rows: terminal.stdout.rows,
				suspend: () => new Promise<void>((resolve) => (resume = resolve)),
			});
			terminal.stdin.simulateResponse("\x1a");
			await recorder.check("suspended");
			resume();
			await nextFrame(dom);
			await recorder.check("resumed");
			await dom.dispose();
			await recorder.check("disposed");
		},
		expect: {
			suspended: {cursor: BELOW_PAGE, screen: "main", modes: RESTORED},
			resumed: {screen: "main", modes: ENGAGED},
			// The copy suspending left, then the page again below it.
			disposed: {cursor: {row: 7, col: 0}, screen: "main", modes: RESTORED},
		},
	},
	{
		name: "a crash while attached in flow",
		async run(recorder: Recorder): Promise<void> {
			const dom = await attached(recorder);
			crash(recorder);
			await recorder.check("crashed");
			await dom.dispose();
		},
		expect: {crashed: {cursor: BELOW_PAGE, screen: "main", modes: RESTORED}},
	},
	{
		name: "a crash in fullscreen",
		async run(recorder: Recorder): Promise<void> {
			const dom = await attached(recorder);
			await fullscreen(dom);
			crash(recorder);
			await recorder.check("crashed");
			await dom.dispose();
		},
		expect: {crashed: {cursor: BELOW_PAGE, screen: "main", modes: RESTORED}},
	},
	{
		name: "a resize in flow",
		async run(recorder: Recorder): Promise<void> {
			const dom = await attached(recorder);
			await recorder.resize(60, 20);
			await nextFrame(dom);
			await recorder.check("resized");
			await dom.dispose();
			await recorder.check("disposed");
		},
		expect: {
			resized: {screen: "main", modes: ENGAGED},
			disposed: {cursor: BELOW_PAGE, screen: "main", modes: RESTORED},
		},
	},
	{
		name: "a resize in fullscreen",
		async run(recorder: Recorder): Promise<void> {
			const dom = await attached(recorder);
			await fullscreen(dom);
			await recorder.resize(60, 20);
			await nextFrame(dom);
			await recorder.check("resized");
			await dom.dispose();
			await recorder.check("disposed");
		},
		expect: {
			resized: {screen: "alternate", modes: ENGAGED},
			disposed: {cursor: BELOW_PAGE, screen: "main", modes: RESTORED},
		},
	},
	{
		name: "document.close() and print() above a live document",
		async run(recorder: Recorder): Promise<void> {
			const dom = await attached(recorder);
			await dom.print("<div>printed</div>");
			await nextFrame(dom);
			dom.document.close();
			dom.document.body.innerHTML = "<div>live</div>";
			await nextFrame(dom);
			await recorder.check("live");
			await dom.dispose();
			await recorder.check("disposed");
		},
		expect: {
			live: {screen: "main", modes: {...ENGAGED, mouse: "drag"}},
			// The prompt, the printed row, the closed page and the live row.
			disposed: {cursor: {row: 6, col: 0}, screen: "main", modes: RESTORED},
		},
	},
];

let recordings: Promise<Recording[]> | null = null;

function recordAll(): Promise<Recording[]> {
	return (
		recordings ??= (async () => {
			const all: Recording[] = [];
			for (const scenario of SCENARIOS) {
				all.push(
					await record({cols: COLS, rows: ROWS, prompt: PROMPT}, scenario.run),
				);
			}
			return all;
		})()
	);
}

const replays = new Map<Emulator, Promise<Array<Record<string, State>>>>();

async function replayAll(
	emulator: Emulator,
): Promise<Array<Record<string, State>>> {
	if (!replays.has(emulator)) {
		replays.set(emulator, recordAll().then((all) => emulator.replay(all)));
	}
	return replays.get(emulator)!;
}

/** What an emulator does differently from what a scenario expects. */
export async function differences(
	emulator: Emulator,
	index: number,
	expected: Record<string, Expected>,
): Promise<string[]> {
	const states = (await replayAll(emulator))[index];
	return Object.entries(expected)
		.flatMap(([check, state]) =>
			compare(emulator.name, check, state, states[check]),
		);
}

/** Each scenario's result in each emulator, as terminals/tested/replay.json records it. */
export async function results(): Promise<Array<{
	name: string;
	results: Record<string, ReplayResult>;
}>> {
	const scenarios = [];
	for (const [index, scenario] of SCENARIOS.entries()) {
		const results: Record<string, ReplayResult> = {};
		for (const emulator of EMULATORS) {
			results[emulator.name] = emulator.missing !== null
				? "not run"
				: (await differences(emulator, index, scenario.expect)).length === 0
					? "pass"
					: "fail";
		}
		scenarios.push({name: scenario.name, results});
	}
	return scenarios;
}
