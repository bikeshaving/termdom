/**
 * Style invalidation over generated stylesheets, documents and changes,
 * against a document built fresh after every change. The generator, the
 * runner and the shrinker are in invalidation.ts.
 *
 * Each of the three modes has a test file, so they can run side by side:
 * whole sheets, sheets of one rule, and sheets and inline styles that
 * mostly set what an element passes down. With no environment set, a few
 * seeds run.
 * `SCAN=500` runs that many seeds from `FROM` (1 by default), and stops after `WANT` failures (3 by default), and
 * `SEEDS=12,40` runs a chosen few. A failure is shrunk, within `SHRINK` runs (300 by default), and
 * reported as markup and steps, and written with its seed to `FUZZ_REPORT`,
 * a directory, when that is set.
 *
 *   SCAN=500 node node_modules/@b9g/libuild/cli.js test -p node fuzz/invalidation-whole.test.ts
 */
import {mkdirSync, writeFileSync} from "fs";

import {test} from "@b9g/libuild/test";

import {generate, run, serialize, shrink} from "./invalidation.ts";

const SCAN = Number(process.env.SCAN ?? 0);
const FROM = Number(process.env.FROM ?? 1);
const WANT = Number(process.env.WANT ?? 3);
const SHRINK = Number(process.env.SHRINK ?? 300);
const CHOSEN = process.env.SEEDS
	? process.env.SEEDS.split(",")
		.filter((seed) => seed.trim() !== "")
		.map((seed) => Number(seed.trim()))
	: SCAN ? Array.from({length: SCAN}, (_, index) => FROM + index) : null;

type Mode = "whole" | "solo" | "inherited";
const NAMES: Record<Mode, string> = {
	whole: "a change restyles what a document's sheets reach",
	solo: "a change restyles what one rule reaches",
	inherited: "a change restyles what an element passes down",
};
const DEFAULT = Array.from({length: 16}, (_, index) => 1 + index);
const REPORT = process.env.FUZZ_REPORT;

export function testInvalidation(mode: Mode): void {
	const solo = mode === "solo";
	test(
		NAMES[mode],
		async () => {
			const reports: string[] = [];
			const seeds = CHOSEN ?? DEFAULT;
			for (const seed of seeds) {
				if (reports.length >= WANT) {
					break;
				}
				const given = generate(seed, {solo, inherited: mode === "inherited"});
				const {failure} = await run(given);
				if (failure === null) {
					continue;
				}
				const small = await shrink(given, failure, SHRINK);
				reports.push(
					`seed ${seed} (${mode}): ${small.failure.kind} ` +
					`differs after step ${small.failure.step}\n` +
					`${serialize(small.case)}\n${small.failure.detail}\n`,
				);
				if (REPORT) {
					mkdirSync(REPORT, {recursive: true});
					writeFileSync(
						`${REPORT}/invalidation-${mode}.txt`,
						reports.join("\n"),
					);
				}
			}
			if (reports.length > 0) {
				throw new Error(reports.join("\n"));
			}
		},
		900000,
	);
}
