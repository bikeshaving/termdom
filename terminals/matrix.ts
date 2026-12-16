/**
 * Reading a terminal's report: whether it has a feature, which of its
 * answers say so, and an answer spelled so that it can be read.
 */
import type {Feature} from "./features.ts";
import {MODES, type Observation, OBSERVATIONS, type Report} from "./queries.ts";

/**
 * A mode a terminal knows answers 1 to 4, and one it doesn't answers 0.
 * 4 is a mode that can never be set, which is as good as not having it.
 */
function modeAnswer(report: Report, query: string): number | null {
	const match = /;(\d)\$y/.exec(report.answers[query] ?? "");
	return match === null ? null : Number(match[1]);
}

function modeQuery(detect: {mode: number; standard?: true}): string {
	return `${detect.standard ? "standardMode" : "mode"}${detect.mode}`;
}

/** What a person is asked to watch for, where no query settles a feature. */
export function observationFor(feature: Feature): Observation | undefined {
	const detect = feature.detect;
	return detect !== undefined && "observed" in detect
		? OBSERVATIONS.find((observation) => observation.id === detect.observed)
		: undefined;
}

// The virtual placement's answer from a terminal that draws
// placeholders: OK, between two reports of one cursor position.
const VIRTUAL_PLACEMENT_KEPT =
	/^\x1b\[(\d+;\d+)R\x1b_G[^;\x1b]*;OK\x1b\\\x1b\[\1R$/;

/** The queries whose answers settle a feature. */
export function queriesFor(feature: Feature): string[] {
	const detect = feature.detect;
	if (detect === undefined) {
		return [];
	}
	if ("mode" in detect) {
		return [modeQuery(detect)];
	}
	if ("observed" in detect) {
		return [];
	}
	if ("answers" in detect) {
		return [detect.answers];
	}
	if ("answerHas" in detect) {
		return [detect.answerHas[0]];
	}
	if ("placeholders" in detect) {
		return ["kittyPlaceholders", "kittyVirtualPlacement"];
	}
	if ("kept" in detect) {
		return [detect.kept[0]];
	}
	return ["rgb", "tcapRGB"];
}

/**
 * "yes" or "no" from the terminal's own answer, "seen" or "not seen" from
 * the person who ran the report, or "" where neither settles it.
 */
export function has(report: Report, feature: Feature): string {
	const detect = feature.detect;
	if (detect === undefined) {
		return "";
	}
	if ("mode" in detect) {
		// A terminal that answers no mode query can't be asked about modes.
		if (MODES.every((mode) => modeAnswer(report, `mode${mode}`) === null)) {
			return "";
		}
		const answer = modeAnswer(report, modeQuery(detect)) ?? 0;
		return answer > 0 && answer < 4 ? "yes" : "no";
	}
	if ("kept" in detect) {
		const [query, text] = detect.kept;
		return (report.answers[query] ?? "").includes(text) ? "yes" : "";
	}
	if ("observed" in detect) {
		const saw = report.observed?.[detect.observed];
		return saw === undefined ? "" : saw ? "seen" : "not seen";
	}
	if ("answers" in detect) {
		return report.answers[detect.answers] ? "yes" : "no";
	}
	if ("answerHas" in detect) {
		const [query, text] = detect.answerHas;
		return (report.answers[query] ?? "").includes(text) ? "yes" : "no";
	}
	if ("placeholders" in detect) {
		return (report.answers.kittyPlaceholders ?? "").includes("U=1") ||
			VIRTUAL_PLACEMENT_KEPT.test(report.answers.kittyVirtualPlacement ?? "")
			? "yes"
			: "no";
	}
	// The color comes back in the setting's answer, or terminfo has RGB.
	const kept = ["111", "122", "133"].every((part) =>
		(report.answers.rgb ?? "").includes(part),
	);
	return kept || (report.answers.tcapRGB ?? "").startsWith("\x1bP1+r")
		? "yes"
		: "";
}

/** ESC [ as CSI, and so on. */
export function spell(bytes: string): string {
	return bytes
		.replace(/\x1b\[/g, "CSI ")
		.replace(/\x1b\]/g, "OSC ")
		.replace(/\x1bP/g, "DCS ")
		.replace(/\x1b_/g, "APC ")
		.replace(/\x1b\\/g, " ST")
		.replace(/\x07/g, " BEL")
		.replace(/\x1b/g, "ESC ");
}
