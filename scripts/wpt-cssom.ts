/**
 * Run the web-platform-tests css/cssom, css/selectors/invalidation and
 * css/mediaqueries suites against this engine's CSSOM.
 *
 * Each test is a testharness.js document of this engine's own DOM, attached
 * in a window with the engine's CSSOM, which the styles module defines on
 * the DOM's own prototypes at load, plus the Cascade a TermDOM builds. Its harness scripts are evaluated in
 * document order, at the global scope of a realm of the file's own whose
 * global is that window, because nothing here runs a document's scripts on
 * its own.
 *
 * The suites are fetched into .wpt/ on first run and cached. Results are
 * written to docs/cssom-conformance.md and
 * docs/selector-invalidation-conformance.md.
 *
 * Run: bun scripts/wpt-cssom.ts [name-filter]
 */

import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";

import {WPT_COMMIT} from "./wpt-ref.ts";
import {CACHE, type Outcome, ROOT, runFile, type Suite} from "./wpt-runner.ts";

async function suiteFiles(suite: string): Promise<string[]> {
	const listing = join(CACHE, suite, "listing.json");
	if (existsSync(listing)) {
		return JSON.parse(readFileSync(listing, "utf8"));
	}
	const response = await fetch(
		`https://api.github.com/repos/web-platform-tests/wpt/contents/${suite}?ref=${WPT_COMMIT}`,
	);
	const entries =
		(await response.json()) as Array<{name: string; type: string}>;
	const names = entries
		.filter((entry) => entry.type === "file" && entry.name.endsWith(".html"))
		.filter(
			(entry) =>
				!/-ref\.html$|-manual\.html$|-crash\.html$|^reference\//.test(
					entry.name,
				),
		)
		.map((entry) => entry.name)
		.sort();
	mkdirSync(dirname(listing), {recursive: true});
	writeFileSync(listing, JSON.stringify(names, null, "\t"));
	return names;
}

/**
 * The tests this engine does not run, each with the one reason it does not.
 *
 * A test is excludable only when it asks for something outside CSSOM itself:
 * a pixel comparison, a stylesheet fetched over a network, the WebIDL harness,
 * or the separate CSSOM View spec. "Hard" is not a reason -- everything else
 * either passes or is a failure this table does not hide.
 */
const CSSOM_EXCLUSIONS: Record<string, string> = {
	// CSSOM View -- a separate spec, hit-testing a rendered box tree.
	"caretPositionFromPoint-audioVideo.html":
		"cssom-view: caret position over media elements",
	"caretPositionFromPoint-in-flex-container.html":
		"cssom-view: caret position inside a flex container",
	"caretPositionFromPoint-with-transformation.html":
		"cssom-view: caret position under a transform",
	"caretPositionFromPoint.html": "cssom-view: caret position from a point",
	"caretRangeFromPoint-replace-document.tentative.html":
		"cssom-view: caret range across a document replacement",
	"caretRangeFromPoint-textarea-transform.tentative.html":
		"cssom-view: caret range in a transformed textarea",
	"caretRangeFromPoint.tentative.html": "cssom-view: caret range from a point",

	// Stylesheets fetched over a network: a terminal document has none, and a
	// <link> never resolves to a sheet.
	"cssimportrule-parent.html": "network: the sheet an @import fetches",
	"cssimportrule-sheet-identity.html": "network: the sheet an @import fetches",
	"HTMLLinkElement-disabled-001.html": "network: <link> sheet disabling",
	"HTMLLinkElement-disabled-002.html": "network: <link> sheet disabling",
	"HTMLLinkElement-disabled-003.html": "network: <link> sheet disabling",
	"HTMLLinkElement-disabled-004.html": "network: <link> sheet disabling",
	"HTMLLinkElement-disabled-005.html": "network: <link> sheet disabling",
	"HTMLLinkElement-disabled-006.html": "network: <link> sheet disabling",
	"HTMLLinkElement-disabled-007.html": "network: <link> sheet disabling",
	"HTMLLinkElement-disabled-alternate.html":
		"network: alternate <link> sheet disabling",
	"HTMLLinkElement-load-event-002.html": "network: <link> load events",
	"HTMLLinkElement-load-event.html": "network: <link> load events",
	"HTMLStyleElement-load-event.html":
		"network: <style> load events, which fire only for fetched subresources",
	"insertRule-charset-no-index.html":
		"network: the rules are inserted into a <link> sheet",
	"link-element-stylesheet-title.html": "network: <link> sheet titles",
	"preferred-stylesheet-order.html": "network: alternate <link> sheet sets",
	"preferred-stylesheet-reversed-order.html":
		"network: alternate <link> sheet sets",
	"stylesheet-cross-origin-redirect-quirks.sub.html":
		"network: cross-origin sheet redirects",
	"stylesheet-same-origin.sub.html": "network: same-origin sheet loading",
	"stylesheet-title.html": "network: <link> sheet titles",
	"ttwf-cssom-doc-ext-load-count.html": "network: sheet load counting",
	"ttwf-cssom-doc-ext-load-tree-order.html":
		"network: loaded sheets in tree order",

	// The WebIDL harness needs /resources/WebIDLParser.js, which is not part
	// of the suite fetched here.
	"idlharness.html": "idlharness: needs WebIDLParser",

	// Nested browsing contexts: a terminal document has no frames, so there is
	// no second window to carry a CSSOM of its own.
	"cssom-getPropertyValue-common-checks.html":
		"frames: the checks run inside a sub-document",
	"CSSStyleSheet-constructable-baseURL.html":
		"frames: a sheet constructed in an iframe's window",
	"CSSStyleSheet-template-adoption.html":
		"frames: adoption across a template's document",
	"getComputedStyle-dynamic-subdoc.html":
		"frames: media queries inside a sub-document",
	"insertRule-across-context.html":
		"frames: rule constructors from an iframe's window",
	"style-attr-update-across-documents.html":
		"frames: a style attribute moved between documents",
};

/** What css/selectors/invalidation asks for that a terminal cannot give. */
const INVALIDATION_EXCLUSIONS: Record<string, string> = {
	"media-loading-pseudo-classes-in-has.sub.html":
		"media: nothing loads or plays audio or video in a terminal",
	"media-pseudo-classes-in-has.html":
		"media: nothing loads or plays audio or video in a terminal",
};

/**
 * Failures this engine owns as design, not as gaps. They stay counted in the
 * table; this is what they are and why.
 */
const CSSOM_DEVIATIONS: Array<[string, string]> = [
	[
		"getComputedStyle-insets-fixed.html",
		"CSS transforms are not implemented. A transformed ancestor is the containing block of a fixed box. Every subtest that resolves an inset against `#container-for-fixed` (`transform: scale(1)`) expects that box and gets the viewport, which is the containing block of a fixed box here. That is 216 of the file's 324 subtests. A character grid has no transforms, since cells do not rotate, scale or translate by fractions, so the containing block a transform would establish never exists.",
	],
	[
		"getComputedStyle-resolved-colors.html",
		"A system color computes as its keyword and reads back as rgb(): the color it paints, or, for one the terminal fills in from its theme, black or white as the terminal's light or dark scheme puts there. A system color inside a longer value, such as a box-shadow, still reads back as its keyword.",
	],
];

const SUITES: Suite[] = [
	{
		path: "css/cssom",
		title: "CSSOM",
		report: "cssom-conformance.md",
		exclusions: CSSOM_EXCLUSIONS,
		deviations: CSSOM_DEVIATIONS,
		scope: "A test is excluded only when it asks for something outside CSSOM: a pixel\ncomparison, a stylesheet fetched over a network, the WebIDL harness, or the\nseparate CSSOM View spec.",
	},
	{
		path: "css/selectors/invalidation",
		title: "Selector invalidation",
		report: "selector-invalidation-conformance.md",
		exclusions: INVALIDATION_EXCLUSIONS,
		deviations: [],
		scope: "Each test changes the document or an element's state after styles were\nfirst computed, and checks that the styles followed. A test is excluded only\nwhen it needs something no terminal document has.",
	},
	{
		path: "css/mediaqueries",
		title: "Media queries",
		report: "mediaqueries-conformance.md",
		exclusions: {},
		deviations: [],
		scope: "Each test parses media queries, evaluates them against the terminal, or\nboth.",
	},
];

const filter = process.argv[2];
let totalPassed = 0;
let totalFailed = 0;
let totalFiles = 0;
for (const suite of SUITES) {
	const files = (await suiteFiles(suite.path)).filter(
		(file) => !filter || `${suite.path}/${file}`.includes(filter),
	);
	if (files.length === 0) {
		continue;
	}
	const outcomes = await runSuite(suite, files);
	const all = outcomes.flatMap((outcome) => outcome.subtests);
	totalPassed += all.filter((test) => test.status === 0).length;
	totalFailed += all.filter((test) => test.status !== 0).length;
	totalFiles += outcomes.length;
	// A filtered run is for looking at one suite, so it reports to the
	// terminal; only a whole run may rewrite the checked-in table.
	if (filter) {
		for (const outcome of outcomes) {
			for (const test of outcome.subtests) {
				if (test.status === 0) {
					continue;
				}
				console.info(
					`  ${outcome.file} :: ${test.name}: ${test.message ?? ""}`,
				);
			}
		}
	} else {
		writeFileSync(
			join(ROOT, "docs", suite.report),
			`${renderReport(suite, outcomes).join("\n")}\n`,
		);
	}
}
console.info(
	`\n${totalPassed} passed, ${totalFailed} failed across ${totalFiles} files`,
);

async function runSuite(suite: Suite, files: string[]): Promise<Outcome[]> {
	const outcomes: Outcome[] = [];
	for (const file of files) {
		try {
			outcomes.push(await runFile(file, suite));
		} catch (error) {
			outcomes.push({
				file,
				harness: "ERROR",
				subtests: [],
				error: (error as Error).message,
			});
		}
		const last = outcomes[outcomes.length - 1];
		const passed = last.subtests.filter((test) => test.status === 0).length;
		console.info(
			`${last.harness.padEnd(8)} ${passed}/${last.subtests.length} ${suite.path}/${file}${
				last.error ? ` -- ${last.error}` : ""
			}`,
		);
	}
	return outcomes;
}

function renderReport(suite: Suite, outcomes: Outcome[]): string[] {
	const all = outcomes.flatMap((outcome) => outcome.subtests);
	const passed = all.filter((test) => test.status === 0);
	const failed = all.filter((test) => test.status !== 0);
	const reftests = outcomes.filter((outcome) => outcome.harness === "REFTEST");
	const excluded = outcomes.filter((outcome) => outcome.harness === "EXCLUDED");
	const brokenFiles = outcomes.filter(
		(outcome) =>
			outcome.harness !== "OK" &&
			outcome.harness !== "REFTEST" &&
			outcome.harness !== "EXCLUDED",
	);
	const lines: string[] = [
		`# ${suite.title} conformance: web-platform-tests ${suite.path}`,
		"",
		"Generated by `bun scripts/wpt-cssom.ts`.",
		"",
		`- Test files in the suite: ${outcomes.length}`,
		`- Reference tests (scored by pixels, not runnable here): ${reftests.length}`,
		`- Excluded, each with its reason below: ${excluded.length}`,
		`- Files whose harness completed: ${
			outcomes.length - brokenFiles.length - reftests.length - excluded.length
		}`,
		`- Files whose harness did not complete: ${brokenFiles.length}`,
		`- Subtests passed: ${passed.length}`,
		`- Subtests failed: ${failed.length}`,
		"",
		"## Exclusions",
		"",
		suite.scope,
		"Everything else either passes or is counted as a failure below.",
		"",
		"| File | Reason |",
		"| --- | --- |",
		...Object.keys(suite.exclusions)
			.sort()
			.map((file) => `| ${file} | ${suite.exclusions[file]} |`),
		...reftests.map((outcome) =>
			`| ${outcome.file} | reftest: scored by pixel comparison |`,
		),
		"",
	];
	if (suite.deviations.length > 0) {
		lines.push(
			"## Deliberate deviations",
			"",
			"These are failures this engine owns as design. They are counted as",
			"failures above rather than excluded.",
			"",
			...suite.deviations.flatMap(([file, reason]) => [
				`### ${file}`,
				"",
				reason,
				"",
			]),
		);
	}
	lines.push(
		"## Files",
		"",
		"| File | Harness | Passed | Failed |",
		"| --- | --- | ---: | ---: |",
	);
	for (const outcome of outcomes) {
		const filePassed = outcome.subtests.filter((test) => test.status === 0);
		lines.push(
			`| ${outcome.file} | ${outcome.harness}${
				outcome.error ? ` (${outcome.error})` : ""
			} | ${filePassed.length} | ${outcome.subtests.length - filePassed.length} |`,
		);
	}
	lines.push("", "## Failing subtests", "");
	for (const outcome of outcomes) {
		const fails = outcome.subtests.filter((test) => test.status !== 0);
		if (fails.length === 0) {
			continue;
		}
		lines.push(`### ${outcome.file}`, "");
		for (const test of fails) {
			lines.push(`- ${test.name}: ${(test.message ?? "").split("\n")[0]}`);
		}
		lines.push("");
	}
	return lines;
}
