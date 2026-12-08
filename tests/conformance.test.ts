/**
 * The conformance checks of tests/conformance.ts, run in each emulator and
 * held to terminals/tested/<emulator>.json, which the reference pages
 * publish. A change in what an emulator does fails here until
 * `bun scripts/terminal-conformance.ts` writes the results again.
 *
 * kitty and tmux are skipped where they are not installed, unless
 * TERMDOM_REPLAY_REQUIRED is set.
 */
import {existsSync, readFileSync} from "node:fs";

import {expect, test} from "@b9g/libuild/test";

import {FEATURES} from "../terminals/features.ts";
import {NOTATION} from "../terminals/notation.ts";
import type {Outcome, Tested} from "../terminals/tested.ts";
import {
	CHECKS,
	type Driver,
	DRIVERS,
	runAll,
	testedURL,
} from "./conformance.ts";

if (process.env.TERMDOM_REPLAY_REQUIRED) {
	test("every emulator the checks run in is installed here", () => {
		expect(
			DRIVERS.filter((driver) => driver.missing !== null)
				.map((driver) => `${driver.name}: ${driver.missing}`),
		).toEqual([]);
	});
}

const SLUGS = [...FEATURES, ...NOTATION].map((entry) => entry.slug);

test("every page in the reference has a check, and every check a page", () => {
	expect(
		SLUGS.filter((slug) => !CHECKS.some((check) => check.slug === slug)),
	).toEqual([]);
	expect(
		CHECKS.filter((check) => !SLUGS.includes(check.slug))
			.map((check) => check.id),
	).toEqual([]);
});

test("each check has an id of its own, made of its feature's slug", () => {
	const ids = CHECKS.map((check) => check.id);
	expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
	expect(
		CHECKS.filter((check) => !check.id.startsWith(`${check.slug}/`))
			.map((check) => check.id),
	).toEqual([]);
});

function recorded(driver: Driver): Tested | null {
	const url = testedURL(driver);
	return existsSync(url)
		? JSON.parse(readFileSync(url, "utf8")) as Tested
		: null;
}

const runs = new Map<Driver, Promise<Record<string, Outcome[]>>>();

function run(driver: Driver): Promise<Record<string, Outcome[]>> {
	if (!runs.has(driver)) {
		runs.set(driver, runAll(driver));
	}
	return runs.get(driver)!;
}

for (const driver of DRIVERS) {
	const live = driver.missing === null ? test : test.skip;
	live(
		`${driver.name}: the results file records the version installed here`,
		() => {
			const tested = recorded(driver);
			expect(
				tested === null
					? "no results file: run bun scripts/terminal-conformance.ts"
					: tested.version,
			).toBe(driver.version());
		},
	);
	for (const slug of SLUGS) {
		live(
			`${driver.name}: the ${slug} checks come out as terminals/tested/${driver.file}.json records`,
			async () => {
				const outcomes = (await run(driver))[slug] ?? [];
				const want = recorded(driver)?.features[slug] ?? [];
				const strip = ({check, says, result, detail}: Outcome) => ({
					check,
					says,
					result,
					detail,
				});
				expect(outcomes.map(strip)).toEqual(want.map(strip));
			},
		);
	}
}
