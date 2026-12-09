/**
 * The precision of style invalidation over generated cases: for each step,
 * the elements given a new style against those whose style differs.
 *
 * Cases of one rule are scored, so a step's excess is that rule's, and the
 * table lists it by what the rule's selector is made of and by the kind of
 * change. A step that fails the comparison with a fresh document is
 * counted and left out.
 *
 *   node fuzz/invalidation-score.ts [seeds=300] [from=1] [out.json]
 */
import {writeFileSync} from "fs";

import {constructs, everySheet, generate, run} from "./invalidation.ts";

const seeds = Number(process.argv[2] ?? 300);
const from = Number(process.argv[3] ?? 1);
const out = process.argv[4];

interface Row {
	seed: number;
	rule: string;
	kind: string;
	elements: number;
	restyled: number;
	minimal: number;
}

function quantile(sorted: number[], q: number): number {
	return sorted.length === 0
		? 0
		: sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

function pad(text: string | number, width: number): string {
	return String(text).padEnd(width);
}

function fixed(value: number, digits = 2): string {
	return value.toFixed(digits);
}

interface Group {
	steps: number;
	exact: number;
	wide: number;
	restyled: number;
	minimal: number;
	excess: number;
}

function summarize(rows: Row[]): Group {
	const group = {
		steps: 0,
		exact: 0,
		wide: 0,
		restyled: 0,
		minimal: 0,
		excess: 0,
	};
	for (const row of rows) {
		group.steps++;
		group.restyled += row.restyled;
		group.minimal += row.minimal;
		group.excess += Math.max(0, row.restyled - row.minimal) / row.elements;
		if (row.restyled <= row.minimal) {
			group.exact++;
		}
		// Most of the document restyled for a change that reached little.
		if (
			row.restyled >= row.elements * 0.5 && row.minimal < row.elements * 0.1
		) {
			group.wide++;
		}
	}
	return group;
}

function line(name: string, group: Group): string {
	return `${pad(name, 28)} ${pad(group.steps, 6)} ${
		pad(fixed(group.restyled / Math.max(1, group.minimal)), 8)
	} ${pad(fixed(100 * group.excess / Math.max(1, group.steps), 1) + "%", 8)} ${
		pad(fixed(100 * group.exact / Math.max(1, group.steps), 0) + "%", 6)
	} ${fixed(100 * group.wide / Math.max(1, group.steps), 1)}%`;
}

const rows: Row[] = [];
let failed = 0;
const started = performance.now();
for (let seed = from; seed < from + seeds; seed++) {
	const given = generate(seed, {solo: true});
	const rule = everySheet(given)[0]?.rules[0];
	if (rule === undefined) {
		continue;
	}
	const result = await run(given, {measure: true});
	if (result.failure !== null) {
		failed++;
	}
	for (const measure of result.measures) {
		if (
			(result.failure !== null && measure.step === result.failure.step) ||
			measure.elements === 0
		) {
			continue;
		}
		rows.push({
			seed,
			rule,
			kind: measure.kinds.length === 1 ? measure.kinds[0] : "several",
			elements: measure.elements,
			restyled: measure.restyled,
			minimal: measure.minimal,
		});
	}
}

const report: string[] = [];
const all = summarize(rows);
const ratios = rows
	.map((row) => (row.restyled + 1) / (row.minimal + 1))
	.sort((a, b) => a - b);
const excesses = rows
	.map((row) => Math.max(0, row.restyled - row.minimal) / row.elements)
	.sort((a, b) => a - b);
report.push(
	`${seeds} cases from seed ${from}, ${rows.length} steps, ${failed} cases ` +
	`failed, ${fixed((performance.now() - started) / 1000, 0)}s`,
	`restyled ${all.restyled}, differing ${all.minimal}, ratio ${
		fixed(all.restyled / Math.max(1, all.minimal))
	}`,
	`steps where a style differs: ${
		fixed(100 * rows.filter((row) => row.minimal > 0).length / rows.length, 0)
	}%`,
	`(restyled + 1) / (differing + 1): p50 ${fixed(quantile(ratios, 0.5))} p90 ${
		fixed(quantile(ratios, 0.9))
	} p99 ${fixed(quantile(ratios, 0.99))} max ${fixed(quantile(ratios, 1))}`,
	`excess as a share of the document: mean ${
		fixed(100 * all.excess / Math.max(1, all.steps), 1)
	}% p90 ${fixed(100 * quantile(excesses, 0.9), 1)}% p99 ${
		fixed(100 * quantile(excesses, 0.99), 1)
	}%`,
	`exact steps ${fixed(100 * all.exact / all.steps, 0)}%, wide steps ${
		fixed(100 * all.wide / all.steps, 1)
	}% (half the document restyled, under a tenth differing)`,
	"",
	`${pad("", 28)} ${pad("steps", 6)} ${pad("ratio", 8)} ${pad("excess", 8)} ${
		pad("exact", 6)
	} wide`,
);

function by(key: (row: Row) => string[]): Array<[string, Group]> {
	const groups = new Map<string, Row[]>();
	for (const row of rows) {
		for (const name of key(row)) {
			const group = groups.get(name) ?? [];
			group.push(row);
			groups.set(name, group);
		}
	}
	return [...groups]
		.map(([name, group]): [string, Group] => [name, summarize(group)])
		.sort((a, b) => b[1].excess / b[1].steps - a[1].excess / a[1].steps);
}

report.push("by what the rule is made of");
const ruleConstructs = new Map<string, string[]>();

function constructsOf(rule: string): string[] {
	let found = ruleConstructs.get(rule);
	if (found === undefined) {
		ruleConstructs.set(rule, (found = constructs(rule)));
	}
	return found;
}

for (const [name, group] of by((row) => constructsOf(row.rule))) {
	report.push(line(name, group));
}
report.push("", "by the kind of change");
for (const [name, group] of by((row) => [row.kind])) {
	report.push(line(name, group));
}
report.push("", "worst steps");
const worst = [...rows]
	.sort(
		(a, b) =>
			(b.restyled - b.minimal) / b.elements -
			(a.restyled - a.minimal) / a.elements,
	)
	.slice(0, 25);
for (const row of worst) {
	report.push(
		`seed ${pad(row.seed, 5)} ${pad(row.kind, 10)} ${
			pad(`${row.restyled}/${row.minimal}/${row.elements}`, 10)
		} ${row.rule.slice(0, 150)}`,
	);
}
process.stdout.write(report.join("\n") + "\n");
if (out !== undefined) {
	writeFileSync(out, JSON.stringify({seeds, from, failed, rows}));
}
process.exit(0);
