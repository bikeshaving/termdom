/**
 * Style invalidation over generated stylesheets, documents and changes,
 * against a document built fresh after every change. The generator, the
 * runner and the shrinker are in invalidation.ts.
 *
 * With no environment set, a few seeds run in each of the three modes:
 * whole sheets, sheets of one rule, and sheets and inline styles that
 * mostly set what an element passes down, less the seeds listed as open
 * below.
 * `SCAN=500` runs that many seeds from `FROM` (1 by default), less the open
 * ones, and stops after `WANT` failures (3 by default),
 * `SEEDS=12,40` runs a chosen few, and `MODE=whole`, `MODE=solo` or
 * `MODE=inherited` keeps to one mode, as `SOLO=0` and `SOLO=1` do to the
 * first two. A failure is shrunk, within `SHRINK` runs (300 by default), and
 * reported as markup and steps, and written with its seed to `FUZZ_REPORT`,
 * a directory, when that is set.
 *
 *   SCAN=500 node node_modules/@b9g/libuild/cli.js test -p node fuzz/invalidation.test.ts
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

// Seeds that fail for a reason outside style invalidation and not yet
// fixed: a layout node for content no slot took, one left behind by a
// display: none pseudo-element, and, under displays set inline, boxes the
// tree no longer holds. Only `SEEDS` runs them.
type Mode = "whole" | "solo" | "inherited";
const OPEN: Record<Mode, number[]> = {
	whole: [1, 1018, 1043, 1045, 1053, 1054, 1071, 1079],
	solo: [11, 15, 16, 1011, 1024],
	inherited: [7, 13, 15, 20, 43, 47, 57, 68, 76, 93, 97],
};
const NAMES: Record<Mode, string> = {
	whole: "a change restyles what a document's sheets reach",
	solo: "a change restyles what one rule reaches",
	inherited: "a change restyles what an element passes down",
};
const DEFAULT = Array.from({length: 16}, (_, index) => 1 + index);
const MODES: Mode[] = process.env.MODE !== undefined
	? [process.env.MODE as Mode]
	: process.env.SOLO === undefined
		? ["whole", "solo", "inherited"]
		: [process.env.SOLO === "1" ? "solo" : "whole"];
const REPORT = process.env.FUZZ_REPORT;

for (const mode of MODES) {
	const solo = mode === "solo";
	test(
		NAMES[mode],
		async () => {
			const reports: string[] = [];
			const open = OPEN[mode];
			const seeds = process.env.SEEDS
				? CHOSEN!
				: (CHOSEN ?? DEFAULT).filter((seed) => !open.includes(seed));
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
						`${REPORT}/invalidation${mode === "whole" ? "" : `-${mode}`}.txt`,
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
