/**
 * TermDOM's lifecycle, replayed into a matrix of terminals. Each scenario
 * is run once against the mock process and what it wrote is recorded (see
 * tests/replay.ts). Its expectations are stated once and checked against
 * every emulator, so a terminal that reads the same bytes another way
 * fails under its own name.
 *
 * A replay checks what TermDOM writes, not what a terminal replies. Every
 * answer TermDOM read here is xterm.js's, as the recording terminal, apart
 * from the kitty keyboard reply the fullscreen scenario with key flags
 * scripts. The resize scenarios read a cursor report after the resize,
 * so they replay xterm.js's reflow of the frame.
 *
 * kitty and tmux are skipped where they are not installed, unless
 * TERMDOM_REPLAY_REQUIRED is set. TERMDOM_KITTY and TERMDOM_TMUX name
 * other binaries.
 */
import {readFileSync} from "node:fs";

import {expect, test} from "@b9g/libuild/test";

import type {Replay} from "../terminals/tested.ts";
import {
	COLS,
	differences,
	PROMPT,
	results,
	ROWS,
	SCENARIOS,
} from "./replay-scenarios.ts";
import {EMULATORS, kitty, type Recording, xterm} from "./replay.ts";

// CI sets this where a skip would be a miss.
if (process.env.TERMDOM_REPLAY_REQUIRED) {
	test("every emulator in the matrix runs here", () => {
		expect(
			EMULATORS.filter((emulator) => emulator.missing !== null)
				.map((emulator) => `${emulator.name}: ${emulator.missing}`),
		).toEqual([]);
	});
}

for (const emulator of EMULATORS) {
	const run = emulator.missing === null ? test : test.skip;
	for (const [index, scenario] of SCENARIOS.entries()) {
		run(
			`${emulator.name}: ${scenario.name} leaves the cursor, screen and modes expected`,
			async () => {
				expect(await differences(emulator, index, scenario.expect)).toEqual([]);
			},
		);
	}
}

// The reference publishes these results, and they are written again
// with `bun scripts/terminal-conformance.ts`.
test("terminals/tested/replay.json records what each emulator installed here does in each scenario", async () => {
	const recorded = JSON.parse(
		readFileSync(
			new URL("../terminals/tested/replay.json", import.meta.url),
			"utf8",
		),
	) as Replay;
	const installed = EMULATORS.filter((emulator) => emulator.missing === null)
		.map((emulator) => emulator.name);
	const only = (scenarios: Replay["scenarios"]) =>
		scenarios.map(({name, results}) => ({
			name,
			results: Object.fromEntries(
				installed.map((emulator) => [emulator, results[emulator]]),
			),
		}));
	expect(only(await results())).toEqual(only(recorded.scenarios));
});

// The bytes that stranded kitty's cursor in #212: the alternate screen
// left without the cursor and then left again. Only kitty ignores the
// second leave, so only the kitty replay sees the cursor on the last row.
(kitty.missing === null ? test : test.skip)(
	"kitty: the replay sees the cursor a second leave of the alternate screen strands",
	async () => {
		const strands: Recording = {
			cols: COLS,
			rows: ROWS,
			steps: [
				{write: `${PROMPT}\x1b[?1049h\x1b[${ROWS};1H`},
				{write: "\x1b[?1047l\x1b[?1049l"},
				{check: "left"},
			],
		};
		const [inKitty] = await kitty.replay([strands]);
		const [inXterm] = await xterm.replay([strands]);
		expect([inKitty.left.cursor.row, inXterm.left.cursor.row]).toEqual([
			ROWS - 1,
			1,
		]);
	},
);
