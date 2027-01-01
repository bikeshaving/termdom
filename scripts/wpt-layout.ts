/**
 * Runs the web-platform-tests for box layout that this engine passes, and
 * fails when one that passed no longer does.
 *
 * wpt-layout.json lists the files, each with how many subtests it has and
 * those known to fail. One that reports fewer has stopped checking something. A
 * file that tests parsing is listed for what it passes. A file that tests
 * layout is listed only when all of it passes: where most of a file fails, the
 * rest can pass by luck, and a correct change would break it. The exceptions
 * are added by hand, for subtests that round half a pixel up where a box here
 * goes down to the cell before.
 *
 * Run: bun scripts/wpt-layout.ts [name-filter]
 *
 * With --update the list is made again, from a checkout of the suites at
 * WPT_COMMIT in .wpt/.
 */

import {existsSync, readdirSync, readFileSync, writeFileSync} from "node:fs";
import {basename, dirname, join} from "node:path";

import {CACHE, cached, type Outcome, ROOT, runFile} from "./wpt-runner.ts";

const LIST = join(ROOT, "scripts", "wpt-layout.json");

const FOLDERS = [
	"css/css-align",
	"css/css-box",
	"css/css-flexbox",
	"css/css-grid",
	"css/css-sizing",
	"css/css-tables",
];

type TestList = Record<string, {subtests: number; failures: string[]}>;

function run(path: string, timeout?: number): Promise<Outcome> {
	return runFile(
		basename(path),
		{path: dirname(path), exclusions: {}},
		timeout,
	);
}

function getFailures(outcome: Outcome): string[] {
	return outcome.subtests
		.filter((test) => test.status !== 0)
		.map((test) => test.name);
}

async function findTests(): Promise<string[]> {
	const found: string[] = [];
	for (const folder of FOLDERS) {
		if (!existsSync(join(CACHE, folder))) {
			throw new Error(`--update needs ${folder} in ${CACHE}`);
		}
		const names = readdirSync(join(CACHE, folder), {
			recursive: true,
			encoding: "utf8",
		});
		for (const name of names.sort()) {
			const path = `${folder}/${name.replaceAll("\\", "/")}`;
			// What a tentative test asks for is not in a specification yet.
			if (
				path.endsWith(".html") &&
				!path.includes("tentative") &&
				(await cached(path))!.includes("/testharness.js")
			) {
				found.push(path);
			}
		}
	}
	return found;
}

async function update(): Promise<void> {
	const before: TestList = JSON.parse(readFileSync(LIST, "utf8"));
	const list: TestList = {};
	for (const path of await findTests()) {
		// A file that waits for what never comes is not listed anyway.
		const outcome = await run(path, 2000);
		const failures = getFailures(outcome);
		const passed = outcome.subtests.length - failures.length;
		if (
			outcome.harness === "OK" &&
			passed > 0 &&
			(failures.length === 0 ||
				path.includes("/parsing/") ||
				before[path]?.failures.length > 0)
		) {
			list[path] = {subtests: outcome.subtests.length, failures};
		}
	}
	writeFileSync(LIST, `${JSON.stringify(list, null, "\t")}\n`);
}

async function check(filter = ""): Promise<boolean> {
	const list: TestList = JSON.parse(readFileSync(LIST, "utf8"));
	let passed = 0;
	let broken = 0;
	for (const [path, listed] of Object.entries(list)) {
		if (!path.includes(filter)) {
			continue;
		}
		const outcome = await run(path);
		if (outcome.harness !== "OK") {
			broken++;
			console.error(`${path}: ${outcome.harness} ${outcome.error ?? ""}`);
		}
		if (outcome.subtests.length < listed.subtests) {
			broken++;
			console.error(
				`${path}: ${outcome.subtests.length} subtests of ${listed.subtests}`,
			);
		}
		for (const test of outcome.subtests) {
			if (test.status === 0) {
				passed++;
				if (listed.failures.includes(test.name)) {
					console.info(`${path} now passes: ${test.name}`);
				}
			} else if (!listed.failures.includes(test.name)) {
				broken++;
				console.error(`${path} :: ${test.name}: ${test.message ?? ""}`);
			}
		}
	}
	console.info(`${passed} passed, ${broken} no longer pass`);
	return broken === 0;
}

if (process.argv[2] === "--update") {
	await update();
}
const good = await check(
	process.argv[2] === "--update" ? undefined : process.argv[2],
);
process.exit(good ? 0 : 1);
