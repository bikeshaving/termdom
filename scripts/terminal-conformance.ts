/**
 * Runs the conformance checks of tests/conformance.ts in each emulator
 * installed here and writes terminals/tested/<emulator>.json, then runs
 * the lifecycle scenarios of tests/replay-scenarios.ts and writes
 * terminals/tested/replay.json. tests/conformance.test.ts and
 * tests/replay.test.ts fail until the files written match what the
 * emulators do.
 *
 *   bun scripts/terminal-conformance.ts
 */
import {mkdirSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

import type {Replay} from "../terminals/tested.ts";
import {DRIVERS, testedFor, testedURL} from "../tests/conformance.ts";
import {results} from "../tests/replay-scenarios.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const now = new Date();
const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
	.map((part) => `${part}`.padStart(2, "0"))
	.join("-");

mkdirSync(join(root, "terminals", "tested"), {recursive: true});

for (const driver of DRIVERS) {
	if (driver.missing !== null) {
		console.log(`${driver.name}: skipped, ${driver.missing}`);
		continue;
	}
	const tested = await testedFor(driver, date);
	writeFileSync(testedURL(driver), `${JSON.stringify(tested, null, "\t")}\n`);
	const counts = {pass: 0, fail: 0, untestable: 0, observed: 0};
	for (const outcome of Object.values(tested.features).flat()) {
		counts[outcome.result]++;
	}
	console.log(
		`${driver.name} ${tested.version}: ${counts.pass} pass, ${counts.fail} fail, ${counts.untestable} untestable, ${counts.observed} observed`,
	);
}

const replay: Replay = {
	date,
	emulators: DRIVERS.map((driver) => ({
		name: driver.name,
		version: driver.missing === null ? driver.version() : "not installed",
	})),
	scenarios: await results(),
};
writeFileSync(
	join(root, "terminals", "tested", "replay.json"),
	`${JSON.stringify(replay, null, "\t")}\n`,
);
console.log(`replay: ${replay.scenarios.length} scenarios`);
