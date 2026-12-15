/**
 * Holds what terminals answered against what terminals/history/ says.
 *
 *   bun scripts/terminal-compare.ts [--reports <dir>] [--merge <dir>] [--summary <file>] [--strict]
 *
 * For each report, and each feature its answers settle, it prints where
 * the research is contradicted: "yes" in a version older than the one the
 * history gives, "no" in that version or later, and "yes" where the history
 * says the terminal has none. A measurement with a known reason, listed in
 * terminals/lab/exceptions.json, is printed apart with the reason. Versions
 * in different schemes are not ordered, and are said to be.
 *
 * --merge takes the reports of a lab run into the reports directory,
 * keeping the file already there wherever no answer changed. Answers that
 * vary from run to run (the cursor's row, the background under a default
 * theme, the size of a cell) count only for whether they came. --summary
 * writes what is printed to a file as well. --strict exits 1 where a
 * contradiction has no known reason.
 */
import {
	existsSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import {basename, join} from "node:path";

import {FEATURES} from "../terminals/features.ts";
import {asHistory, type History} from "../terminals/history.ts";
import {queriesFor, spell} from "../terminals/matrix.ts";
import {
	excepted,
	type Exception,
	key,
	measure,
	order,
} from "../terminals/measured.ts";
import type {Report} from "../terminals/queries.ts";

const ROOT = join(import.meta.dirname, "..");

interface Found {
	path: string;
	report: Report;
}

function isReport(value: unknown): value is Report {
	const report = value as Partial<Report> | null;
	return (
		typeof report?.terminal === "string" &&
		typeof report.version === "string" &&
		typeof report.answers === "object"
	);
}

function readReports(dir: string): Found[] {
	const found: Found[] = [];
	for (const name of readdirSync(dir).sort()) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			found.push(...readReports(path));
		} else if (name.endsWith(".json")) {
			const report: unknown = JSON.parse(readFileSync(path, "utf8"));
			if (isReport(report)) {
				found.push({path, report});
			}
		}
	}
	return found;
}

function readHistories(): History[] {
	const dir = join(ROOT, "terminals", "history");
	return readdirSync(dir)
		.filter((name) => name.endsWith(".json"))
		.map((name) => asHistory(JSON.parse(readFileSync(join(dir, name), "utf8"))))
		.filter((history) => history !== undefined);
}

/** The answers behind a measurement, spelled, to read beside it. */
function evidence(report: Report, slug: string): string {
	const feature = FEATURES.find((feature) => feature.slug === slug);
	const queries = feature === undefined ? [] : queriesFor(feature);
	if (queries.length === 0) {
		return "observed";
	}
	return queries
		.map((query) => {
			const answer = report.answers[query] ?? "";
			return answer === ""
				? `${query}: nothing`
				: `${query}: \`${spell(answer)}\``;
		})
		.join(", ");
}

// Answers that differ between runs of one terminal, and how much of each
// is kept for telling one run from another.
const VARIES: Record<string, [RegExp, string]> = {
	cpr: [/\d+;\d+R/, "#;#R"],
	background: [/rgb:[0-9a-f]+\/[0-9a-f]+\/[0-9a-f]+/i, "rgb:#"],
	cellSize: [/6;\d+;\d+t/, "6;#;#t"],
};

function normal(report: Report): Record<string, string> {
	const answers: Record<string, string> = {};
	for (const [id, answer] of Object.entries(report.answers)) {
		const varies = VARIES[id];
		answers[id] = varies === undefined ? answer : answer.replace(...varies);
	}
	for (const [id, saw] of Object.entries(report.observed ?? {})) {
		answers[`observed ${id}`] = saw ? "seen" : "not seen";
	}
	for (const [id, answer] of Object.entries(report.advances ?? {})) {
		answers[`advance ${id}`] = answer;
	}
	for (const [id, answer] of Object.entries(report.advancesClustered ?? {})) {
		answers[`clustered advance ${id}`] = answer;
	}
	for (const [id, answer] of Object.entries(report.wraps ?? {})) {
		answers[`wrap ${id}`] = answer;
	}
	return answers;
}

function changes(before: Report, after: Report): string[] {
	const was = normal(before);
	const now = normal(after);
	return [...new Set([...Object.keys(was), ...Object.keys(now)])]
		.filter((id) => was[id] !== now[id])
		.map((id) =>
			`${id}: \`${spell(was[id] ?? "(none)")}\` to \`${spell(now[id] ?? "(none)")}\``,
		);
}

function merge(from: string, into: string, lines: string[]): void {
	const added: string[] = [];
	const changed: string[] = [];
	let changedCount = 0;
	let same = 0;
	for (const {path, report} of readReports(from)) {
		const target = join(into, basename(path));
		const name = `${report.terminal} ${report.version} (${basename(path)})`;
		if (existsSync(target)) {
			const old = JSON.parse(readFileSync(target, "utf8")) as Report;
			const changedAnswers = changes(old, report);
			if (changedAnswers.length === 0) {
				same++;
				continue;
			}
			changedCount++;
			changed.push(`- ${name}`, ...changedAnswers.map((line) => `  - ${line}`));
		} else {
			added.push(`- ${name}: ${report.how}`);
		}
		writeFileSync(target, `${JSON.stringify(report, null, "\t")}\n`);
	}
	lines.push(
		`${added.length} new, ${changedCount} changed, ${same} as before.`,
		"",
	);
	if (added.length > 0) {
		lines.push("## New", "", ...added, "");
	}
	if (changed.length > 0) {
		lines.push("## Changed", "", ...changed, "");
	}
}

function compare(
	reports: Found[],
	histories: History[],
	exceptions: Exception[],
	lines: string[],
): number {
	const contradictions = new Map<string, string[]>();
	const explained: string[] = [];
	const unordered: string[] = [];
	const unresearched: string[] = [];
	const unknown = new Set<string>();

	for (const {path, report} of reports) {
		const history = histories.find(
			(history) => key(history.terminal) === key(report.terminal),
		);
		if (history === undefined) {
			unknown.add(report.terminal);
			continue;
		}
		const where = `${report.version} (${basename(path)})`;
		const open: string[] = [];
		for (const [slug, entry] of Object.entries(history.features)) {
			const measured = measure(report, slug);
			if (measured === undefined) {
				continue;
			}
			if (entry.since === null) {
				open.push(`${slug} ${measured}`);
				continue;
			}
			let contradiction: string | undefined;
			if (entry.since === false) {
				if (measured === "yes") {
					const newer = (order(report, history.latest) ?? 0) > 0;
					contradiction = `yes in ${where}; the history says none as of ${history.latest}${newer ? ", which is older" : ""}`;
				}
			} else {
				const at = order(report, entry.since);
				if (at === null) {
					unordered.push(
						`- ${report.terminal} ${where}, ${slug}: ${measured}; can't order ${report.version} against ${entry.since}`,
					);
				} else if (measured === "yes" && at < 0) {
					contradiction = `yes in ${where}, older than ${entry.since}`;
				} else if (measured === "no" && at >= 0) {
					contradiction = `no in ${where}, since ${entry.since}`;
				}
			}
			if (contradiction === undefined) {
				continue;
			}
			const line = `${slug}: ${contradiction} [${evidence(report, slug)}].`;
			const exception = excepted(exceptions, report, slug, measured);
			if (exception !== undefined) {
				explained.push(
					`- ${report.terminal} ${line} Known: ${exception.reason}`,
				);
			} else {
				const list = contradictions.get(report.terminal) ?? [];
				list.push(`- ${line}`);
				contradictions.set(report.terminal, list);
			}
		}
		if (open.length > 0) {
			unresearched.push(`- ${report.terminal} ${where}: ${open.join(", ")}`);
		}
	}

	const count = [...contradictions.values()].reduce(
		(sum, list) => sum + list.length,
		0,
	);
	lines.push(`## Contradictions with terminals/history/: ${count}`, "");
	for (const [terminal, list] of contradictions) {
		lines.push(`### ${terminal}`, "", ...list, "");
	}
	if (explained.length > 0) {
		lines.push(
			"## Explained, in terminals/lab/exceptions.json",
			"",
			...explained,
			"",
		);
	}
	if (unordered.length > 0) {
		lines.push("## Versions that can't be ordered", "", ...unordered, "");
	}
	if (unresearched.length > 0) {
		lines.push(
			"## Measured where the history has no version",
			"",
			...unresearched,
			"",
		);
	}
	if (unknown.size > 0) {
		lines.push(`No history for: ${[...unknown].join(", ")}.`, "");
	}
	return count;
}

function option(args: string[], name: string): string | undefined {
	const at = args.indexOf(name);
	return at === -1 ? undefined : args[at + 1];
}

const args = process.argv.slice(2);
const reportsDir =
	option(args, "--reports") ?? join(ROOT, "terminals", "reports");
const from = option(args, "--merge");
const summary = option(args, "--summary");
const exceptions = JSON.parse(
	readFileSync(join(ROOT, "terminals", "lab", "exceptions.json"), "utf8"),
) as Exception[];

const lines: string[] = ["# Terminal reports", ""];
if (from !== undefined) {
	merge(from, reportsDir, lines);
}
const count = compare(
	readReports(reportsDir),
	readHistories(),
	exceptions,
	lines,
);
const text = `${lines.join("\n").trimEnd()}\n`;
process.stdout.write(text);
if (summary !== undefined) {
	writeFileSync(summary, text);
}
if (args.includes("--strict") && count > 0) {
	process.exit(1);
}
