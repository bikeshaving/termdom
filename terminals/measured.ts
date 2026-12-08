/**
 * What the measured reports say about a feature, held against the history:
 * the version order both are read in, the answer each report gives, and
 * the known reasons, from lab/exceptions.json, that an answer means less
 * than it seems. scripts/terminal-compare.ts and the reference pages both
 * read reports through this.
 */
import {FEATURES} from "./features.ts";
import type {Entry} from "./history.ts";
import {has, queriesFor} from "./matrix.ts";
import type {Report} from "./queries.ts";

export interface Exception {
	terminal: string;
	feature: string;
	how?: string;
	measured?: "yes" | "no";
	before?: string;
	// The setting that turns the feature on, where that is the reason.
	needs?: string;
	reason: string;
}

export function key(name: string): string {
	return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

interface Version {
	scheme: "date" | "number" | "macos";
	parts: number[];
}

/**
 * WezTerm's dates, macOS releases (Terminal.app's history), and numbers
 * with dots: xterm's patches, Konsole's YY.MM, Windows Terminal's
 * major.minor.build, tmux's 3.2a.
 */
function parseVersion(text: string): Version | undefined {
	const date = /^(\d{8})-(\d{6})/.exec(text);
	if (date !== null) {
		return {scheme: "date", parts: [Number(date[1]), Number(date[2])]};
	}
	const macos = /^macOS (\d+(?:\.\d+)*)$/.exec(text);
	if (macos !== null) {
		return {scheme: "macos", parts: macos[1].split(".").map(Number)};
	}
	const number = /^v?(\d+(?:\.\d+)*)([a-z])?(?:[-+~ ].*)?$/i.exec(text);
	if (number !== null) {
		const parts = number[1].split(".").map(Number);
		if (number[2] !== undefined) {
			parts.push(number[2].toLowerCase().charCodeAt(0) - 96);
		}
		return {scheme: "number", parts};
	}
	return undefined;
}

/**
 * Below 0 where the report's version is older than `since`, 0 where it is
 * that version (to as many places as `since` gives), above 0 where newer,
 * and null where the two can't be ordered.
 */
export function order(report: Report, since: string): number | null {
	const to = parseVersion(since);
	let from = parseVersion(report.version);
	if (to?.scheme === "macos" && from?.scheme !== "macos") {
		const macos = /macOS (\d+(?:\.\d+)*)/.exec(report.how);
		from = macos === null ? undefined : parseVersion(`macOS ${macos[1]}`);
	}
	if (to === undefined || from === undefined || to.scheme !== from.scheme) {
		return null;
	}
	for (let i = 0; i < to.parts.length; i++) {
		const difference = (from.parts[i] ?? 0) - to.parts[i];
		if (difference !== 0) {
			return difference;
		}
	}
	return 0;
}

/** Oldest first, by version where both parse alike, else by date. */
function byVersion(a: Report, b: Report): number {
	const from = parseVersion(a.version);
	const to = parseVersion(b.version);
	if (from !== undefined && to !== undefined && from.scheme === to.scheme) {
		const length = Math.max(from.parts.length, to.parts.length);
		for (let i = 0; i < length; i++) {
			const difference = (from.parts[i] ?? 0) - (to.parts[i] ?? 0);
			if (difference !== 0) {
				return difference;
			}
		}
		return 0;
	}
	return a.date.localeCompare(b.date) || a.version.localeCompare(b.version);
}

/** Linux, macOS or Windows, from how the report was run. */
export function osOf(report: Report): string {
	if (/darwin|macos/i.test(report.how)) {
		return "macOS";
	}
	if (/windows/i.test(report.how)) {
		return "Windows";
	}
	if (/linux|ubuntu|debian|fedora|alpine|arch|xvfb|cage/i.test(report.how)) {
		return "Linux";
	}
	return "";
}

/** The reports of each terminal, its versions oldest first. */
export function byTerminal(
	reports: Report[],
): Array<{terminal: string; reports: Report[]}> {
	const groups = new Map<string, Report[]>();
	for (const report of reports) {
		const list = groups.get(report.terminal) ?? [];
		list.push(report);
		groups.set(report.terminal, list);
	}
	return [...groups].map(([terminal, list]) => ({
		terminal,
		reports: list.sort(byVersion),
	}));
}

/** Yes or no, where the report has the answers that settle it. */
export function measure(
	report: Report,
	slug: string,
): "yes" | "no" | undefined {
	const feature = FEATURES.find((feature) => feature.slug === slug);
	if (
		feature === undefined ||
		queriesFor(feature).some((query) => !(query in report.answers))
	) {
		return undefined;
	}
	const result = has(report, feature);
	return result === "yes" || result === "seen"
		? "yes"
		: result === "no" || result === "not seen" ? "no" : undefined;
}

export function excepted(
	exceptions: Exception[],
	report: Report,
	feature: string,
	measured: "yes" | "no",
): Exception | undefined {
	return exceptions.find(
		(exception) =>
			key(exception.terminal) === key(report.terminal) &&
			exception.feature === feature &&
			(exception.how === undefined || report.how.includes(exception.how)) &&
			(exception.measured === undefined || exception.measured === measured) &&
			(exception.before === undefined ||
				(order(report, exception.before) ?? 0) < 0),
	);
}

/**
 * What one report says of a feature, for a reader: "yes", "no", "seen",
 * "not seen", "needs <setting>" where a known setting is off, "n/a" where
 * another known reason makes a no meaningless, or "".
 */
export function answer(
	report: Report,
	slug: string,
	exceptions: Exception[],
): {text: string; reason?: string} {
	const feature = FEATURES.find((feature) => feature.slug === slug);
	const text = feature === undefined ? "" : has(report, feature);
	if (text === "no" || text === "not seen") {
		const exception = excepted(exceptions, report, slug, "no");
		if (exception !== undefined) {
			return exception.needs === undefined
				? {text: "n/a", reason: exception.reason}
				: {text: `needs ${exception.needs}`, reason: exception.reason};
		}
	}
	return {text};
}

/**
 * Each version measured and its answer, oldest first: "0.19.3 no ·
 * 0.20.3 yes". The OS is named only for a version measured on more than
 * one that answered differently.
 */
export function versionsLine(
	reports: Report[],
	slug: string,
	exceptions: Exception[],
): string {
	const versions = new Map<string, Array<{os: string; text: string}>>();
	for (const report of reports) {
		const {text} = answer(report, slug, exceptions);
		if (text !== "") {
			const list = versions.get(report.version) ?? [];
			list.push({os: osOf(report), text});
			versions.set(report.version, list);
		}
	}
	return [...versions]
		.map(([version, answers]) => {
			const texts = new Set(answers.map(({text}) => text));
			return texts.size === 1
				? `${version} ${answers[0].text}`
				: `${version} ${answers.map(({os, text}) => `${text} (${os || "?"})`).join(", ")}`;
		})
		.join(" · ");
}

/**
 * How the reports of one terminal bear on the history's `since` for a
 * feature: confirmed where they straddle it, contradicted where one is on
 * the wrong side, and agreeing otherwise. Answers with a known reason are
 * left out. "" where no report settles it.
 */
export function agreement(
	reports: Report[],
	entry: Entry | undefined,
	slug: string,
	exceptions: Exception[],
): {contradicted: string; confirmed: string; agrees: string} {
	const none = {contradicted: "", confirmed: "", agrees: ""};
	const measured = reports.flatMap((report) => {
		const value = measure(report, slug);
		return value === undefined ||
			excepted(exceptions, report, slug, value) !== undefined
			? []
			: [{report, value}];
	});
	if (measured.length === 0 || entry === undefined || entry.since === null) {
		return none;
	}
	const since = entry.since;
	const contradicted = measured
		.filter(({report, value}) => {
			if (since === false) {
				return value === "yes";
			}
			const at = order(report, since);
			return at !== null && (value === "yes" ? at < 0 : at >= 0);
		})
		.map(({report, value}) => `${value} in ${report.version}`)
		.join(", ");
	let confirmed = "";
	if (since !== false) {
		const before = measured.filter(({report, value}) =>
			value === "no" && (order(report, since) ?? 0) < 0,
		).at(-1);
		const after = measured.find(({report, value}) =>
			value === "yes" && (order(report, since) ?? -1) >= 0,
		);
		if (before !== undefined && after !== undefined) {
			confirmed = `no in ${before.report.version}, yes in ${after.report.version}`;
		}
	}
	const newest = measured.at(-1)!;
	return {
		contradicted,
		confirmed,
		agrees: contradicted || confirmed
			? ""
			: `${newest.value} in ${newest.report.version}`,
	};
}
