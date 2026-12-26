import {jsx} from "@b9g/crank/standalone";
import {Marked} from "@b9g/crankdown";
import {NotFound} from "@b9g/http-errors";

import {Root} from "../components/root.js";
import {Sidebar, Main} from "../components/sidebar.js";
import {components} from "../components/marked-components.js";
import type {DocInfo} from "../models/document.js";
import {
	type Feature,
	FEATURES,
	type Form,
	GROUPS,
} from "../../../terminals/features.ts";
import {
	hex,
	inString,
	LANGUAGES,
	type Notation,
	NOTATION,
} from "../../../terminals/notation.ts";
import {
	has,
	observationFor,
	queriesFor,
	spell,
} from "../../../terminals/matrix.ts";
import {
	QUERIES,
	type Report,
	WIDTH_CASES,
} from "../../../terminals/queries.ts";
import {
	type History,
	asHistory,
	sortHistories,
} from "../../../terminals/history.ts";
import {
	agreement,
	answer,
	byTerminal,
	type Exception,
	key,
	osOf,
	versionsLine,
} from "../../../terminals/measured.ts";
import {
	CHECKS_SOURCE,
	checkLines,
	EMULATOR_ORDER,
	emulatorLabel,
	type Outcome,
	type Replay,
	SOURCE_URL,
	type Tested,
} from "../../../terminals/tested.ts";

const REFERENCE = "/reference/";
const WEB = "/reference/web/";
const BASE = "/reference/terminals/";
const WIDTHS = `${BASE}character-widths/`;

function featureURL(feature: Feature): string {
	return `${BASE}${feature.slug}/`;
}

function notationURL(notation: Notation): string {
	return `${BASE}${notation.slug}/`;
}

export function referenceURLs(): string[] {
	return [
		REFERENCE,
		WEB,
		BASE,
		WIDTHS,
		...NOTATION.map(notationURL),
		...FEATURES.map(featureURL),
	];
}

/** COMPATIBILITY.md without its own heading, which the page supplies. */
async function readCompatibility(): Promise<string> {
	const repoDir = await self.directories.open("repo");
	const file = await (await repoDir.getFileHandle("COMPATIBILITY.md")).getFile();
	return (await file.text()).replace(/^# Compatibility\n+/m, "");
}

function anchor(heading: string): string {
	return heading
		.toLowerCase()
		.replace(/[^a-z0-9 -]/g, "")
		.replace(/ +/g, "-");
}

const grouped = GROUPS.flatMap((group) =>
	FEATURES.filter((feature) => feature.group === group),
);

function sidebarDocs(compatibility: string): DocInfo[] {
	const entry = (url: string, title: string, section?: string): DocInfo => ({
		url,
		filename: "",
		body: "",
		attributes: {title, publish: true, section},
	});
	const headings = [...compatibility.matchAll(/^## (.+)$/gm)].map(
		(match) => match[1],
	);
	return [
		entry(REFERENCE, "Overview"),
		entry(WEB, "All web features", "Web platform"),
		...headings.map((heading) =>
			entry(`${WEB}#${anchor(heading)}`, heading, "Web platform"),
		),
		entry(BASE, "All sequences", "Terminal sequences"),
		entry(WIDTHS, "Character widths", "Terminal sequences"),
		...NOTATION.map((notation) =>
			entry(notationURL(notation), notation.written, "Notation"),
		),
		...grouped.map((feature) =>
			entry(featureURL(feature), feature.name, `Sequences: ${feature.group}`),
		),
	];
}

async function reportsDirectory(
	name: string,
): Promise<FileSystemDirectoryHandle> {
	const repoDir = await self.directories.open("repo");
	return (await repoDir.getDirectoryHandle("terminals")).getDirectoryHandle(
		name,
	);
}

async function readReports(): Promise<Report[]> {
	const dir = await reportsDirectory("reports");
	const names: string[] = [];
	for await (const [name] of dir.entries()) {
		if (name.endsWith(".json")) {
			names.push(name);
		}
	}
	names.sort();
	return Promise.all(
		names.map(async (name) => {
			const file = await (await dir.getFileHandle(name)).getFile();
			return JSON.parse(await file.text()) as Report;
		}),
	);
}

/** terminals/history/*.json, leaving out any file that isn't a history. */
async function readHistories(): Promise<History[]> {
	let dir: FileSystemDirectoryHandle;
	try {
		dir = await reportsDirectory("history");
	} catch {
		return [];
	}
	const histories: History[] = [];
	for await (const [name, handle] of dir.entries()) {
		if (name.endsWith(".json") && handle.kind === "file") {
			const file = await (handle as FileSystemFileHandle).getFile();
			let history: History | undefined;
			try {
				history = asHistory(JSON.parse(await file.text()));
			} catch {
				continue;
			}
			if (history !== undefined) {
				histories.push(history);
			}
		}
	}
	return sortHistories(histories);
}

/** terminals/lab/exceptions.json: measurements with a known reason. */
async function readExceptions(): Promise<Exception[]> {
	try {
		const dir = await reportsDirectory("lab");
		const file = await (await dir.getFileHandle("exceptions.json")).getFile();
		return JSON.parse(await file.text()) as Exception[];
	} catch {
		return [];
	}
}

/** terminals/tested/*.json, in the order of EMULATOR_ORDER. */
async function readTested(): Promise<{tested: Tested[]; replay: Replay | null}> {
	let dir: FileSystemDirectoryHandle;
	try {
		dir = await reportsDirectory("tested");
	} catch {
		return {tested: [], replay: null};
	}
	const tested: Tested[] = [];
	let replay: Replay | null = null;
	for await (const [name, handle] of dir.entries()) {
		if (!name.endsWith(".json") || handle.kind !== "file") {
			continue;
		}
		const value = JSON.parse(
			await (await (handle as FileSystemFileHandle).getFile()).text(),
		);
		if (name === "replay.json") {
			replay = value as Replay;
		} else {
			tested.push(value as Tested);
		}
	}
	const rank = (emulator: string) => {
		const index = EMULATOR_ORDER.indexOf(emulator);
		return index === -1 ? EMULATOR_ORDER.length : index;
	};
	tested.sort((a, b) => rank(a.emulator) - rank(b.emulator));
	return {tested, replay};
}

/** Where each check is defined, as a link to its line on GitHub. */
async function readCheckLinks(): Promise<Map<string, string>> {
	const links = new Map<string, string>();
	try {
		const repoDir = await self.directories.open("repo");
		let dir = repoDir;
		const parts = CHECKS_SOURCE.split("/");
		for (const part of parts.slice(0, -1)) {
			dir = await dir.getDirectoryHandle(part);
		}
		const file = await (await dir.getFileHandle(parts.at(-1)!)).getFile();
		for (const [id, line] of checkLines(await file.text())) {
			links.set(id, `${SOURCE_URL}${CHECKS_SOURCE}#L${line}`);
		}
	} catch {
		// Without the source the checks are listed unlinked.
	}
	return links;
}

/** terminals/notes/<slug>.md, the longer account some pages have. */
async function readNotes(slug: string): Promise<string> {
	try {
		const dir = await reportsDirectory("notes");
		const handle = await dir.getFileHandle(`${slug}.md`);
		return (await (await handle.getFile()).text()).trim();
	} catch {
		return "";
	}
}

function row(cells: string[]): string {
	return `| ${cells.map((cell) => cell.replace(/\|/g, "\\|")).join(" | ")} |`;
}

function table(head: string[], rows: string[][]): string {
	return [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
}

/**
 * The version linked to its source, "No", or "?". Short, a WezTerm
 * version is its date alone.
 */
function since(history: History, feature: Feature, short = false): string {
	const entry = history.features[feature.slug];
	if (entry === undefined || entry.since === null) {
		return "?";
	}
	let text = entry.since === false ? "No" : entry.since;
	if (short) {
		text = text.replace(/^(\d{8})-\d{6}-[0-9a-f]+$/, "$1");
	}
	return entry.source ? `[${text}](<${entry.source}>)` : text;
}

function link(feature: Feature): string {
	return `[${feature.name}](${featureURL(feature)})`;
}

function notationLink(notation: Notation): string {
	return `[\`${notation.written}\`](${notationURL(notation)})`;
}

// "The Fullscreen API" as it reads in the middle of a sentence.
function inSentence(api: string): string {
	return /^[A-Z][a-z]/.test(api) ? api[0].toLowerCase() + api.slice(1) : api;
}

function list(items: string[]): string {
	return items.length < 2
		? items.join("")
		: `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** Each feature's form that uses the notation, and whether it is an answer. */
function usedBy(
	notation: Notation,
): Array<{feature: Feature; form: string; answer: boolean}> {
	const {uses} = notation;
	if (uses === undefined) {
		return [];
	}
	return grouped.flatMap((feature) => {
		const sent = feature.syntax.find(([form]) => uses.test(form));
		const answered = feature.sends?.find(([form]) => uses.test(form));
		const form = sent ?? answered;
		return form ? [{feature, form: form[0], answer: sent === undefined}] : [];
	});
}

/** "Written with CSI and ST", linked, for a sequence's page. */
function writtenWith(feature: Feature): string {
	const used = (forms: Form[] = []) =>
		NOTATION.filter(
			(notation) =>
				notation.uses !== undefined &&
				forms.some(([form]) => notation.uses!.test(form)),
		);
	const sent = used(feature.syntax);
	const answered = used(feature.sends).filter(
		(notation) => !sent.includes(notation),
	);
	return [
		sent.length > 0 && `Written with ${list(sent.map(notationLink))}.`,
		answered.length > 0 &&
			`${sent.length > 0 ? "The answer also uses" : "Answered with"} ${list(answered.map(notationLink))}.`,
	]
		.filter(Boolean)
		.join(" ");
}

/**
 * The sequence as a program writes it in a string: `CSI ? 2004 h` is
 * `\x1b[?2004h`. Words that stand for a value are left as they are, and
 * `SP` is the space it names.
 */
function bytes(sequence: string): string {
	return sequence
		.replace(/\bCSI /g, "\\x1b[")
		.replace(/\bOSC /g, "\\x1b]")
		.replace(/\bDCS /g, "\\x1bP")
		.replace(/\bAPC /g, "\\x1b_")
		.replace(/ ST$/, "\\x1b\\\\")
		.replace(/ BEL$/, "\\x07")
		.replace(/ SP /g, "\0")
		.replace(/ /g, "")
		.replace(/\0/g, " ");
}

function forms(heading: string, entries: Form[]): string[] {
	return [
		`## ${heading}`,
		"",
		table(
			["Sequence", "In a string", "Meaning"],
			entries.map(([sequence, meaning]) => [
				`\`${sequence}\``,
				`\`${bytes(sequence)}\``,
				meaning,
			]),
		),
		"",
	];
}

const LIBGHOSTTY =
	"libghostty-vt is Ghostty's terminal core as ghostty-web 0.4.0 ships it in WebAssembly, not the Ghostty app.";
const LIBGHOSTTY_MEASURED = `${LIBGHOSTTY.slice(0, -1)}, whose own answers are under Measured.`;

function howTested(tested: Tested[], replay: Replay | null): string[] {
	const lines = [
		"## How this is tested",
		"",
		"Each sequence's page has three kinds of evidence, and each is a",
		"check on the others.",
		"",
		"- **Tested**: TermDOM's own checks. Each sends the sequence to an",
		"  emulator that runs with no window and reads what it did: the",
		"  reply it sent, the cell it wrote, the report a click or a paste",
		"  made. The emulators and the date of the run are below.",
		"- **Measured**: what a real terminal answered when the report asked",
		"  it, or what the person running the report saw.",
		"- **Since**: the release that added the sequence, per the linked",
		"  release notes, changelog, commit or documentation.",
		"",
		"A since version says a terminal should have a sequence. A",
		"measured answer says one release does, and a check says what it",
		"does with it. Where they disagree, one of them is wrong, and the",
		"disagreement is something to look into. The checks run with",
		"TermDOM's tests, which fail when an emulator stops doing what its",
		"published results say, so the results here are rerun and reviewed",
		"rather than left to go stale.",
		"",
	];
	if (tested.length > 0) {
		lines.push(
			"Each emulator runs in the most capable setup we can give it",
			"honestly, which the table describes. A check fails only where",
			"the emulator, so set up, does something other than the",
			"specification says. A check is untestable where the emulator",
			"gives no way to put the input in or read the result out, or where",
			"what is missing is our build or setup rather than the terminal,",
			"and each untestable check says why. Where no specification",
			"settles what an emulator should do, the check is an observation,",
			"and records what each did.",
			"",
			tallies(
				["Emulator", "Version", "How it runs"],
				tested.map((run) => ({
					cells: [emulatorLabel(run.emulator), run.version, run.how],
					outcomes: Object.values(run.features).flat(),
					date: run.date,
				})),
			),
			"",
			LIBGHOSTTY_MEASURED,
			"",
		);
	}
	if (replay !== null) {
		const emulators = replay.emulators.map((emulator) => emulator.name);
		lines.push(
			"### Lifecycle",
			"",
			"What TermDOM writes as it attaches, goes fullscreen, suspends,",
			"crashes, resizes and lets go, replayed into the same emulators,",
			`whose cursor, screen and modes are then read. Run ${replay.date}.`,
			"",
			table(
				["Scenario", ...emulators.map(emulatorLabel)],
				replay.scenarios.map((scenario) => [
					scenario.name,
					...emulators.map((emulator) => scenario.results[emulator] ?? ""),
				]),
			),
			"",
		);
	}
	return lines;
}

function overview(
	reports: Report[],
	histories: History[],
	tested: Tested[],
	replay: Replay | null,
): string {
	return [
		"A reference to terminal escape sequences, one page each: every form",
		"of the sequence, what the terminal sends back, a line of shell that",
		"shows it, the document that defines it, and which terminals have it.",
		"These are the sequences TermDOM uses to put the web's APIs on a",
		"terminal, and each page says which API that is.",
		"",
		"Which terminals have a sequence comes from each terminal's own",
		"release notes, changelog, commits or documentation, and every",
		"version links to the one that says so. Where a terminal can be",
		"asked, reports of what it answered are a check on that.",
		"",
		"## Notation",
		"",
		table(
			["Written", "In a string", "Name"],
			NOTATION.map((notation) => [
				notationLink(notation),
				[`\`${inString(notation)}\``, notation.alsoWritten]
					.filter(Boolean)
					.join(notation.slug === "esc" ? ", " : " "),
				notation.summary,
			]),
		),
		"",
		"Spaces in a sequence are there to be read, and are not sent.",
		"",
		...howTested(tested, replay),
		...GROUPS.flatMap((group) => {
			const features = FEATURES.filter((feature) => feature.group === group);
			return [
				`## ${group}`,
				"",
				table(
					["Feature", ...histories.map((history) => history.terminal)],
					features.map((feature) => [
						link(feature),
						...histories.map((history) => since(history, feature, true)),
					]),
				),
				"",
			];
		}),
		histories.length === 0
			? "No terminal's history has been gathered yet."
			: [
					"A version is the release that added the sequence, per the linked",
					"source, and a WezTerm version is shown by its date. `No` means",
					"the latest release checked does not have it. `?` means no source",
					"settles it.",
					"",
					"## Terminals",
					"",
					table(
						["Terminal", "Latest checked", "On"],
						histories.map((history) => [
							history.terminal,
							history.latest,
							history.checked,
						]),
					),
				].join("\n"),
		"",
		`How many cells each terminal gives emoji, accents and other text`,
		`they disagree about is under [character widths](${WIDTHS}).`,
		"",
		"## Reports",
		"",
		"What each terminal answered when asked, or what the person running",
		"the report saw. Each sequence's page shows these beside its history.",
		"",
		table(
			["Terminal", "Versions measured", "On", "Last reported"],
			byTerminal(reports).map(({terminal, reports}) => [
				terminal,
				reports.map((report) => report.version).join(" · "),
				[...new Set(reports.map(osOf).filter(Boolean))].join(", ") ||
					reports.at(-1)!.how,
				reports.map((report) => report.date).sort().at(-1)!,
			]),
		),
		"",
		"To add a terminal, run this in it and send the file it writes:",
		"",
		"```sh",
		"git clone https://github.com/bikeshaving/termdom && cd termdom && bun install",
		'bun scripts/terminal-report.ts "<terminal name>" <version>',
		"```",
	].join("\n");
}

function counts(outcomes: Outcome[]): Record<Outcome["result"], number> {
	const tally = {pass: 0, fail: 0, untestable: 0, observed: 0};
	for (const outcome of outcomes) {
		tally[outcome.result]++;
	}
	return tally;
}

/** Runs and their tallies, with an Observed column only where there are any. */
function tallies(
	head: string[],
	rows: Array<{cells: string[]; outcomes: Outcome[]; date: string}>,
): string {
	const all = rows.map((row) => counts(row.outcomes));
	const observed = all.some((tally) => tally.observed > 0);
	return table(
		[...head, "Pass", "Fail", "Untestable", ...(observed ? ["Observed"] : []), "Run"],
		rows.map((row, index) => [
			...row.cells,
			`${all[index].pass}`,
			`${all[index].fail}`,
			`${all[index].untestable}`,
			...(observed ? [`${all[index].observed}`] : []),
			row.date,
		]),
	);
}

function testedPart(
	slug: string,
	tested: Tested[],
	links: Map<string, string>,
	measured = true,
): string[] {
	const lines = [measured ? "### Tested" : "## Tested", ""];
	const runs = tested.filter((run) => (run.features[slug] ?? []).length > 0);
	if (runs.length === 0) {
		lines.push("No emulator has run TermDOM's checks for this yet.", "");
		return lines;
	}
	const observed = runs.some((run) =>
		run.features[slug].some((outcome) => outcome.result === "observed"),
	);
	lines.push(
		"TermDOM's own checks, each run in an emulator with no window: it",
		"sends the sequence and reads what the emulator did or answered.",
		"A check is untestable, with the reason below, where the emulator",
		"gives no way to put the input in or read the result out, or where",
		"our build or setup lacks a part the terminal has.",
		...(observed
			? [
					"Where no specification settles what should happen, the check",
					"is an observation, and records what each emulator did.",
				]
			: []),
		"",
		tallies(
			["Emulator", "Version"],
			runs.map((run) => ({
				cells: [emulatorLabel(run.emulator), run.version],
				outcomes: run.features[slug],
				date: run.date,
			})),
		),
		"",
	);
	if (runs.some((run) => run.emulator === "libghostty")) {
		lines.push(measured ? LIBGHOSTTY_MEASURED : LIBGHOSTTY, "");
	}
	const ids: string[] = [];
	for (const run of runs) {
		for (const outcome of run.features[slug]) {
			if (!ids.includes(outcome.check)) {
				ids.push(outcome.check);
			}
		}
	}
	const find = (run: Tested, id: string) =>
		run.features[slug].find((outcome) => outcome.check === id);
	lines.push(
		table(
			["Check", ...runs.map((run) => emulatorLabel(run.emulator))],
			ids.map((id) => {
				const says = runs.map((run) => find(run, id)?.says).find(Boolean) ?? "";
				const link = links.get(id);
				return [
					`${link ? `[\`${id}\`](${link})` : `\`${id}\``}: ${says}`,
					...runs.map((run) => find(run, id)?.result ?? ""),
				];
			}),
		),
		"",
	);
	const details = ids.flatMap((id) =>
		runs.flatMap((run) => {
			const outcome = find(run, id);
			return outcome?.detail
				? [`- \`${id}\`, ${emulatorLabel(run.emulator)}, ${outcome.result}: ${outcome.detail}`]
				: [];
		}),
	);
	if (details.length > 0) {
		lines.push(...details, "");
	}
	return lines;
}

function support(
	feature: Feature,
	reports: Report[],
	histories: History[],
	tested: Tested[],
	links: Map<string, string>,
	exceptions: Exception[],
): string[] {
	const queries = queriesFor(feature).map(
		(id) => QUERIES.find((query) => query.id === id)!,
	);
	const observation = observationFor(feature);
	const groups = byTerminal(reports);
	const lines = ["## Terminal support", ""];
	if (histories.length === 0) {
		lines.push("No terminal's history has been gathered yet.");
	} else {
		lines.push(
			"The release of each terminal that added it, per the linked source.",
			"`No` means the latest release checked does not have it, and `?`",
			"that no source settles it. Measured says how the reports below",
			"bear on that version: confirmed where they were measured on both",
			"sides of it, contradicted where one is on the wrong side.",
			"",
			table(
				["Terminal", "Since", "Measured", "Notes"],
				histories.map((history) => {
					const entry = history.features[feature.slug];
					const group = groups.find(
						(group) => key(group.terminal) === key(history.terminal),
					);
					const {contradicted, confirmed, agrees} = agreement(
						group?.reports ?? [],
						entry,
						feature.slug,
						exceptions,
					);
					return [
						history.terminal,
						since(history, feature),
						[
							contradicted && `**Contradicted**: ${contradicted}`,
							confirmed && `Confirmed: ${confirmed}`,
							agrees && `Agrees: ${agrees}`,
						].filter(Boolean).join(". "),
						entry?.note ?? "",
					];
				}),
			),
		);
	}
	lines.push("", ...testedPart(feature.slug, tested, links), "### Measured", "");
	// Each known reason once, with the versions it explains.
	const reasons = new Map<string, string[]>();
	const line = (reports: Report[]) => {
		for (const report of reports) {
			const {reason} = answer(report, feature.slug, exceptions);
			if (reason !== undefined) {
				const which = `${report.terminal}\t${reason}`;
				reasons.set(which, [...(reasons.get(which) ?? []), report.version]);
			}
		}
		return versionsLine(reports, feature.slug, exceptions);
	};
	if (queries.length > 0 && reports.length === 0) {
		lines.push("No terminal has been measured yet.");
	} else if (queries.length > 0) {
		lines.push(
			"What each terminal answered when asked, by version, oldest first,",
			"as a check on the table above, and the newest version's answer.",
			"",
			table(
				[
					"Terminal",
					"Has it",
					...queries.map((query) => `Answer to \`${spell(query.bytes)}\``),
				],
				groups.map(({terminal, reports}) => {
					const newest = reports.at(-1)!;
					return [
						terminal,
						line(reports),
						...queries.map((query) =>
							newest.answers[query.id]
								? `\`${spell(newest.answers[query.id])}\``
								: "None",
						),
					];
				}),
			),
		);
	} else if (observation !== undefined) {
		const told = groups.filter(({reports}) =>
			reports.some((report) => has(report, feature) !== ""),
		);
		lines.push(
			"No query says whether a terminal has this, so the report tries it",
			`and the person running it ${
				observation.sent === undefined
					? "says what they saw"
					: `presses ${observation.press}`
			}.`,
			"",
			told.length === 0
				? "No report has tried it yet."
				: table(
						["Terminal", "Has it"],
						told.map(({terminal, reports}) => [terminal, line(reports)]),
					),
		);
	} else {
		lines.push(
			"No terminal can be asked whether it has this, so there is nothing",
			"to check the table above against.",
		);
	}
	if (reasons.size > 0) {
		lines.push(
			"",
			...[...reasons].map(([which, versions]) => {
				const [terminal, reason] = which.split("\t");
				return `- ${terminal} ${[...new Set(versions)].join(", ")}: ${reason}`;
			}),
		);
	}
	lines.push("");
	return lines;
}

function page(
	feature: Feature,
	reports: Report[],
	histories: History[],
	notes: string,
	tested: Tested[],
	links: Map<string, string>,
	exceptions: Exception[],
): string {
	const written = writtenWith(feature);
	const lines = [
		feature.does,
		"",
		...(written ? [written, ""] : []),
		...forms("Syntax", feature.syntax),
	];
	if (feature.sends !== undefined) {
		lines.push(...forms("What the terminal sends", feature.sends));
	}
	if (feature.example !== undefined) {
		lines.push("## Try it", "", "```sh", feature.example, "```", "");
	}
	if (notes) {
		lines.push(notes, "");
	}
	if (feature.web !== undefined) {
		const [api, without] = feature.web;
		lines.push(
			"## In TermDOM",
			"",
			`With this sequence, TermDOM implements ${inSentence(api)}.${
				without ? ` In a terminal without it: ${without.toLowerCase()}.` : ""
			}`,
			"",
		);
	}
	lines.push(
		...support(feature, reports, histories, tested, links, exceptions),
		"## Specification",
		"",
		`Defined by ${feature.definedBy}: [${feature.reference[0]}](${feature.reference[1]}).`,
		"",
	);
	if (feature.related !== undefined) {
		lines.push(
			"## See also",
			"",
			...feature.related.map((name) => {
				const other = FEATURES.find((candidate) => candidate.name === name)!;
				return `- ${link(other)} (\`${other.sequence}\`)`;
			}),
		);
	}
	return lines.join("\n");
}

function notationPage(
	notation: Notation,
	notes: string,
	tested: Tested[],
	links: Map<string, string>,
): string {
	const sevenBit = notation.bytes
		.map((byte) =>
			byte === 0x1b
				? "ESC"
				: byte < 0x20
					? notation.written
					: String.fromCharCode(byte),
		)
		.join(" ");
	const bell = notation.slug === "bel";
	const [example, shows] = notation.example;
	const used = usedBy(notation);
	const lines = [
		notation.is,
		"",
		"## Bytes",
		"",
		table(
			["Form", "Written", "Bytes", "In a string"],
			[
				[
					notation.bytes.length === 1 ? "One byte" : "7-bit",
					`\`${sevenBit}\``,
					`\`${hex(notation.bytes)}\``,
					`\`${inString(notation)}\``,
				],
				...(notation.c1 === undefined
					? []
					: [["8-bit, C1", "", `\`${hex([notation.c1])}\``, "Not in UTF-8. See Pitfalls."]]),
			],
		),
		"",
		"## Structure",
		"",
		notation.structure,
		"",
		"## In code",
		"",
		`${shows}, in each language:`,
		"",
		table(
			["Language", "Line", bell ? "Writing BEL" : "Writing ESC"],
			LANGUAGES.map((language) => [
				language.name,
				`\`${language.line(example)}\``,
				bell ? language.bell : language.escape,
			]),
		),
		"",
		"## Pitfalls",
		"",
		...notation.pitfalls.map((pitfall) => `- ${pitfall}`),
		"",
	];
	if (notes) {
		lines.push(notes, "");
	}
	lines.push("## Used by", "");
	if (used.length > 0) {
		lines.push(
			...used.map(({feature, form, answer}) =>
				`- ${link(feature)} (\`${form}\`${answer ? ", in the answer" : ""})`,
			),
		);
	} else {
		lines.push(
			"Every sequence in this reference. Each of these is ESC and one byte more:",
			"",
			...NOTATION.filter((other) => other.bytes[0] === 0x1b && other.bytes.length === 2)
				.map((other) => `- ${notationLink(other)}, ${other.name}`),
		);
	}
	lines.push(
		"",
		...testedPart(notation.slug, tested, links, false),
		"## Specification",
		"",
		...notation.specifications.map(([label, url]) => `- [${label}](${url})`),
	);
	return lines.join("\n");
}

/** One terminal's width for a case, and in mode 2027 where that differs. */
function width(report: Report, id: string): string {
	const plain = report.widths?.[id];
	const clustered = report.clusterWidths?.[id];
	if (plain === undefined) {
		return "?";
	}
	return clustered === undefined || clustered === plain
		? String(plain)
		: `${plain}, ${clustered} in mode 2027`;
}

function codePoints(text: string): string {
	return Array.from(
		text,
		(char) =>
			`U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`,
	).join(" ");
}

function widthsPage(reports: Report[]): string {
	const groups = byTerminal(
		reports.filter((report) => report.widths !== undefined),
	);
	const changes = groups.flatMap(({terminal, reports}) =>
		WIDTH_CASES.flatMap(({id, name}) => {
			const steps = reports.map((report) => ({
				version: report.version,
				text: width(report, id),
			})).filter(({text}, index, all) => text !== all[index - 1]?.text);
			return steps.length < 2
				? []
				: [
					`- ${terminal}, ${name}: ${steps.map(({version, text}) => `${text} (${version})`).join(" · ")}`,
				];
		}),
	);
	return [
		"How many cells a terminal moves its cursor for a piece of text. A",
		"program that lays out text has to know, and terminals disagree. Each",
		"row is one kind of text they disagree about, except the ideograph,",
		"which every terminal should draw in two.",
		"",
		"Each was written at the start of a row, and the terminal was asked",
		"where its cursor was, with `CSI 6 n`. The number is how far the cursor",
		"moved, which is not always how wide the font drew it. Where",
		`[mode 2027](${BASE}decset-2027/) changes the answer, both are given.`,
		"",
		...(groups.length === 0
			? ["No terminal has been measured yet."]
			: [
				"## Newest versions",
				"",
				table(
					[
						"Text",
						...groups.map(
							({terminal, reports}) => `${terminal} ${reports.at(-1)!.version}`,
						),
					],
					WIDTH_CASES.map(({id, name, text}) => [
						`${name} (${codePoints(text)})`,
						...groups.map(({reports}) => width(reports.at(-1)!, id)),
					]),
				),
			]),
		...(changes.length === 0
			? []
			: [
				"",
				"## Changes between versions",
				"",
				"The width in each version measured where it became different from",
				"the version measured before it.",
				"",
				...changes,
			]),
	].join("\n");
}

function plain(markdown: string): string {
	return markdown.replace(/`/g, "");
}

function landing(compatibility: string): string {
	const counts = /^(\d+ features supported[\s\S]*?)\n\n/m.exec(compatibility);
	const headings = [...compatibility.matchAll(/^## (.+)$/gm)].map(
		(match) => match[1],
	);
	return [
		"TermDOM puts the web platform on a terminal, so its reference has",
		"two halves: what of the web it implements, and the escape sequences",
		"it speaks to do so.",
		"",
		`## [Web platform](${WEB})`,
		"",
		"The DOM APIs, selectors, at-rules and CSS properties TermDOM",
		"supports. Every row is a probe run against the engine.",
		...(counts === null ? [] : ["", counts[1].replace(/\n/g, " ")]),
		"",
		...headings.map((heading) => `- [${heading}](${WEB}#${anchor(heading)})`),
		"",
		`## [Terminal sequences](${BASE})`,
		"",
		"Each escape sequence TermDOM uses: its syntax, what the terminal",
		"sends back, a line of shell that shows it, the web API TermDOM",
		"implements with it, and which terminals have it.",
		"",
		`The notation they are written in has pages too: ${list(NOTATION.map(notationLink))}.`,
		"",
		...GROUPS.flatMap((group) => [
			`### ${group}`,
			"",
			table(
				["Sequence", "Feature", "Implements"],
				FEATURES.filter((feature) => feature.group === group).map(
					(feature) => [
						`\`${feature.sequence}\``,
						link(feature),
						feature.web?.[0] ?? "",
					],
				),
			),
			"",
		]),
	].join("\n");
}

export async function ReferenceView({url}: {url: string}) {
	const compatibility = await readCompatibility();
	return jsx`
		<${Root}
			title="Reference | TermDOM"
			url=${url}
			description="The TermDOM reference: the DOM and CSS it supports, and the terminal escape sequences it uses."
		>
			<${Sidebar} docs=${sidebarDocs(compatibility)} url=${url} title="Reference" />
			<${Main}>
				<h1>Reference</h1>
				<${Marked} markdown=${landing(compatibility)} components=${components} />
			<//Main>
		<//Root>
	`;
}

export async function WebView({url}: {url: string}) {
	const compatibility = await readCompatibility();
	return jsx`
		<${Root}
			title="Web platform support | Reference | TermDOM"
			url=${url}
			description="The DOM APIs, selectors, and CSS TermDOM supports, generated by a probe suite against the engine."
		>
			<${Sidebar} docs=${sidebarDocs(compatibility)} url=${url} title="Reference" />
			<${Main}>
				<h1>Web platform support</h1>
				<${Marked} markdown=${compatibility} components=${components} />
			<//Main>
		<//Root>
	`;
}

export async function TerminalsView({url}: {url: string}) {
	const [reports, histories, compatibility, {tested, replay}] =
		await Promise.all([
			readReports(),
			readHistories(),
			readCompatibility(),
			readTested(),
		]);
	return jsx`
		<${Root}
			title="Terminal escape sequences | Reference | TermDOM"
			url=${url}
			description="A reference to terminal escape sequences: syntax, replies, shell examples, specifications, and which terminals support each."
		>
			<${Sidebar} docs=${sidebarDocs(compatibility)} url=${url} title="Reference" />
			<${Main}>
				<h1>Terminal escape sequences</h1>
				<${Marked} markdown=${overview(reports, histories, tested, replay)} components=${components} />
			<//Main>
		<//Root>
	`;
}

async function NotationView({url, notation}: {url: string; notation: Notation}) {
	const [notes, compatibility, {tested}, links] = await Promise.all([
		readNotes(notation.slug),
		readCompatibility(),
		readTested(),
		readCheckLinks(),
	]);
	const written = inString(notation);
	return jsx`
		<${Root}
			title=${`${notation.written}: ${notation.name} (${written}) | Terminal reference | TermDOM`}
			url=${url}
			description=${plain(`${notation.written}, ${notation.name}, written ${written}. ${notation.is}`)}
		>
			<${Sidebar} docs=${sidebarDocs(compatibility)} url=${url} title="Reference" />
			<${Main}>
				<h1>${notation.name} (${notation.written})</h1>
				<${Marked} markdown=${notationPage(notation, notes, tested, links)} components=${components} />
			<//Main>
		<//Root>
	`;
}

async function WidthsView({url}: {url: string}) {
	const [reports, compatibility] = await Promise.all([
		readReports(),
		readCompatibility(),
	]);
	return jsx`
		<${Root}
			title="Character widths | Terminal reference | TermDOM"
			url=${url}
			description="How many cells each terminal gives emoji, keycaps, flags, accents and other text terminals disagree about, measured."
		>
			<${Sidebar} docs=${sidebarDocs(compatibility)} url=${url} title="Reference" />
			<${Main}>
				<h1>Character widths</h1>
				<${Marked} markdown=${widthsPage(reports)} components=${components} />
			<//Main>
		<//Root>
	`;
}

export async function TerminalView({url}: {url: string}) {
	if (url === WIDTHS) {
		return WidthsView({url});
	}
	const notation = NOTATION.find((notation) => notationURL(notation) === url);
	if (notation !== undefined) {
		return NotationView({url, notation});
	}
	const feature = FEATURES.find((feature) => featureURL(feature) === url);
	if (feature === undefined) {
		throw new NotFound(`Sequence not found: ${url}`);
	}
	const [reports, histories, notes, compatibility, {tested}, links, exceptions] =
		await Promise.all([
			readReports(),
			readHistories(),
			readNotes(feature.slug),
			readCompatibility(),
			readTested(),
			readCheckLinks(),
			readExceptions(),
		]);
	const written = bytes(feature.sequence);
	return jsx`
		<${Root}
			title=${`${feature.name}: ${feature.sequence} (${written}) | Terminal reference | TermDOM`}
			url=${url}
			description=${plain(`${feature.sequence}, written ${written}. ${feature.does}`)}
		>
			<${Sidebar} docs=${sidebarDocs(compatibility)} url=${url} title="Reference" />
			<${Main}>
				<h1>${feature.name}</h1>
				<${Marked} markdown=${page(feature, reports, histories, notes, tested, links, exceptions)} components=${components} />
			<//Main>
		<//Root>
	`;
}
