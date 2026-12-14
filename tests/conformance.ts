/**
 * Conformance checks for the sequences in terminals/features.ts and the
 * notation in terminals/notation.ts, run in the four emulators of
 * tests/replay.ts. A check is a program of writes, injected
 * input and reads, and the values it should read. Each emulator runs the
 * program its own way and says "untestable" for what it cannot inject or
 * read. scripts/terminal-conformance.ts writes the results to
 * terminals/tested/, and tests/conformance.test.ts holds the emulators to them.
 */
import {spawnSync} from "node:child_process";
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

import xtermPkg from "@xterm/headless";
import {Ghostty, Terminal as GhosttyFacade, InputHandler} from "ghostty-web";

import {findSpawner} from "../src/internal/pty.ts";
import type {Outcome, Tested} from "../terminals/tested.ts";
import {
	ghostty as ghosttyReplay,
	kitty as kittyReplay,
	tmux as tmuxReplay,
	xterm as xtermReplay,
} from "./replay.ts";

const {Terminal} = xtermPkg;

export interface MouseEvent {
	button: "left" | "middle" | "right" | "none" | "wheelUp" | "wheelDown";
	action: "press" | "release" | "move";
	// Cells, from 0.
	col: number;
	row: number;
	shift?: boolean;
	ctrl?: boolean;
}

export type Read =
	{read: "replies"; as?: string} |
	{read: "cell"; row: number; col: number; as?: string} |
	{read: "cursor"; as?: string} |
	{read: "line"; row: number; as?: string} |
	{read: "screen"; as?: string} |
	{read: "title"; as?: string} |
	{read: "cursorColor"; as?: string} |
	{read: "clipboard"; as?: string} |
	{read: "mode"; mode: number; as?: string};

export type Op =
	{write: string} |
	// Bytes as they are, which need not be UTF-8.
	{raw: number[]} |
	{paste: string} |
	{mouse: MouseEvent} |
	{focus: boolean} |
	{key: "shift+enter"} |
	Read;

export interface Program {
	cols: number;
	rows: number;
	steps: Op[];
}

export interface Untestable {
	untestable: string;
}

export interface Form {
	form: RegExp;
	says: string;
}

export type Want = Form | string | number | boolean | null | object;

// One value for each read, in order, or a function of them all.
export type Expect = Want[] | ((values: unknown[]) => string | null);

export interface Check {
	id: string;
	slug: string;
	says: string;
	cols?: number;
	rows?: number;
	steps: Op[];
	expect: Expect;
	// Other readings of the specification a terminal may take, each passing
	// with a note on how it differs.
	accepts?: Array<{expect: Expect; note: string}>;
	// Another check whose sequence this one reads its result back with. If
	// that one does not pass plainly here, this one is untestable.
	readsWith?: [check: string, sequence: string];
	// No specification settles this, so what each emulator does is
	// recorded rather than judged.
	observe?: true;
}

export interface Driver {
	name: string;
	file: string;
	missing: string | null;
	how: string;
	version(): string;
	run(programs: Program[]): Promise<unknown[][]>;
	// Why a check comes out as it does here, where the reason is not plain.
	notes?: Record<string, string>;
	// What the build or setup run here leaves out and the terminal as
	// shipped has. A check that would fail for it is untestable, with this
	// reason.
	unreachable?: Record<string, string>;
}

const ESC = "\x1b";
const ST = `${ESC}\\`;
const CSI = `${ESC}[`;
const OSC = `${ESC}]`;
const DCS = `${ESC}P`;
const APC = `${ESC}_`;

const w = (write: string): Op => ({write});
// One write, so that nothing a driver sends between writes lands inside it.
const raw = (...parts: Array<string | number[]>): Op => ({
	raw: parts.flatMap((part) =>
		typeof part === "string" ? [...Buffer.from(part, "utf8")] : part,
	),
});
const replies = (as?: string): Read => ({read: "replies", as});
const press = (
	col: number,
	row: number,
	button: MouseEvent["button"] = "left",
	mods: {shift?: boolean; ctrl?: boolean} = {},
): Op => ({mouse: {button, action: "press", col, row, ...mods}});
const release = (
	col: number,
	row: number,
	button: MouseEvent["button"] = "left",
	mods: {shift?: boolean; ctrl?: boolean} = {},
): Op => ({mouse: {button, action: "release", col, row, ...mods}});
const move = (
	col: number,
	row: number,
	button: MouseEvent["button"] = "none",
): Op => ({mouse: {button, action: "move", col, row}});
const form = (re: RegExp, says: string): Form => ({form: re, says});

// A family: man, woman and girl joined by ZWJ, one grapheme cluster.
const FAMILY = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";

const SGR_HAS = (param: string) =>
	new RegExp(`^${ESC}P1\\$r(?:[\\d:]*;)*${param}(?:;[\\d:]*)*m${ESC}\\\\$`);

function da1(list: RegExp): (values: unknown[]) => string | null {
	return (values) => {
		const [plain, zero] = values;
		return (
			mismatches([form(list, "CSI ? Ps ; … c")], [plain], ["CSI c"]) ??
			(plain === zero
				? null
				: `\`CSI 0 c\` answered ${show(zero)}, not what \`CSI c\` did`)
		);
	};
}

const DECRQSS_DECLINED =
	"The answer is `DCS 0 $ r ST`, which says the terminal does not report `m` through DECRQSS. It may report other settings.";

/** Every check, grouped by the feature it is for. */
export const CHECKS: Check[] = [
	{
		id: "decset-2004/paste",
		slug: "decset-2004",
		says: "With the mode on a paste arrives between `CSI 200 ~` and `CSI 201 ~`, and with it off it arrives bare.",
		steps: [
			w(`${CSI}?2004h`),
			{paste: "hello"},
			replies("a paste with the mode on"),
			w(`${CSI}?2004l`),
			{paste: "hello"},
			replies("a paste with the mode off"),
		],
		expect: [`${CSI}200~hello${CSI}201~`, "hello"],
	},
	{
		id: "decset-2004/state",
		slug: "decset-2004",
		says: "`CSI ? 2004 h` and `l` turn the emulator's own bracketed paste state on and off. This is weaker: it does not show that a paste is wrapped.",
		steps: [
			w(`${CSI}?2004h`),
			{read: "mode", mode: 2004, as: "after h"},
			w(`${CSI}?2004l`),
			{read: "mode", mode: 2004, as: "after l"},
		],
		expect: [true, false],
	},
	{
		id: "decset-1002/reports",
		slug: "decset-1002",
		says: "With modes 1002 and 1006 on, a press, a drag, a release, the right button, the wheel, Shift and Ctrl each send the report documented, with 1-based cells, motion with no button sends nothing, and with 1002 off a press sends nothing.",
		steps: [
			w(`${CSI}?1002h${CSI}?1006h`),
			press(4, 2),
			replies("a left press at column 5, row 3"),
			move(6, 2, "left"),
			replies("a drag to column 7"),
			release(6, 2),
			replies("the release"),
			press(1, 1, "right"),
			release(1, 1, "right"),
			replies("a right click at column 2, row 2"),
			press(2, 3, "wheelUp"),
			replies("the wheel up at column 3, row 4"),
			press(2, 3, "wheelDown"),
			replies("the wheel down"),
			press(0, 0, "left", {shift: true}),
			replies("Shift and a left press at column 1, row 1"),
			release(0, 0, "left", {shift: true}),
			press(0, 0, "left", {ctrl: true}),
			replies("Shift's release, then Ctrl and a left press"),
			release(0, 0, "left", {ctrl: true}),
			move(9, 9),
			replies("Ctrl's release, then motion with no button"),
			w(`${CSI}?1002l`),
			press(4, 2),
			replies("a press with 1002 off"),
		],
		expect: [
			`${CSI}<0;5;3M`,
			`${CSI}<32;7;3M`,
			`${CSI}<0;7;3m`,
			`${CSI}<2;2;2M${CSI}<2;2;2m`,
			`${CSI}<64;3;4M`,
			`${CSI}<65;3;4M`,
			`${CSI}<4;1;1M`,
			`${CSI}<4;1;1m${CSI}<16;1;1M`,
			`${CSI}<16;1;1m`,
			"",
		],
	},
	{
		id: "decset-1002/state",
		slug: "decset-1002",
		says: "`CSI ? 1002 h` and `l` turn the emulator's own button-event tracking on and off. This is weaker: it reads no report.",
		steps: [
			w(`${CSI}?1002h`),
			{read: "mode", mode: 1002, as: "after h"},
			w(`${CSI}?1002l`),
			{read: "mode", mode: 1002, as: "after l"},
		],
		expect: [true, false],
	},
	{
		id: "decset-1003/reports",
		slug: "decset-1003",
		says: "With modes 1003 and 1006 on, motion with no button sends `CSI < 35 ; x ; y M`, a drag sends 32 plus the button, and with 1003 off motion sends nothing.",
		steps: [
			w(`${CSI}?1003h${CSI}?1006h`),
			move(9, 4),
			replies("motion to column 10, row 5"),
			press(9, 4),
			replies("a left press there"),
			move(10, 4, "left"),
			replies("a drag to column 11"),
			release(10, 4),
			replies("the release"),
			w(`${CSI}?1003l`),
			move(12, 4),
			replies("motion with 1003 off"),
		],
		expect: [
			`${CSI}<35;10;5M`,
			`${CSI}<0;10;5M`,
			`${CSI}<32;11;5M`,
			`${CSI}<0;11;5m`,
			"",
		],
	},
	{
		id: "decset-1003/state",
		slug: "decset-1003",
		says: "`CSI ? 1003 h` and `l` turn the emulator's own any-event tracking on and off. This is weaker: it reads no report.",
		steps: [
			w(`${CSI}?1003h`),
			{read: "mode", mode: 1003, as: "after h"},
			w(`${CSI}?1003l`),
			{read: "mode", mode: 1003, as: "after l"},
		],
		expect: [true, false],
	},
	{
		id: "decset-1006/wide",
		slug: "decset-1006",
		says: "With mode 1006 on, a press and release at column 300 are reported as `CSI < 0 ; 300 ; 1 M` and `m`, past the 223 columns the old form can carry.",
		cols: 320,
		steps: [
			w(`${CSI}?1002h${CSI}?1006h`),
			press(299, 0),
			replies("a left press at column 300, row 1"),
			release(299, 0),
			replies("the release"),
		],
		expect: [`${CSI}<0;300;1M`, `${CSI}<0;300;1m`],
	},
	{
		id: "decset-1006/legacy",
		slug: "decset-1006",
		says: "With mode 1006 off, a left press at column 5, row 3 is sent as three bytes after `CSI M`, each the value plus 32.",
		steps: [
			w(`${CSI}?1002h`),
			press(4, 2),
			replies("a left press at column 5, row 3"),
		],
		expect: [
			`${CSI}M ${String.fromCharCode(32 + 5)}${String.fromCharCode(32 + 3)}`,
		],
	},
	{
		id: "decset-1004/reports",
		slug: "decset-1004",
		says: "With the mode on, losing focus sends `CSI O` and gaining it sends `CSI I`, and with it off neither sends anything.",
		steps: [
			w(`${CSI}?1004h`),
			replies("turning the mode on"),
			{focus: false},
			replies("losing focus"),
			{focus: true},
			replies("gaining focus"),
			w(`${CSI}?1004l`),
			{focus: false},
			{focus: true},
			replies("losing and gaining focus with the mode off"),
		],
		expect: (values: unknown[]): string | null => {
			const [, out, into, off] = values;
			return mismatches(
				[`${CSI}O`, `${CSI}I`, ""],
				[out, into, off],
				[
					"losing focus",
					"gaining focus",
					"losing and gaining focus with the mode off",
				],
			);
		},
	},
	{
		id: "decset-1004/state",
		slug: "decset-1004",
		says: "`CSI ? 1004 h` and `l` turn the emulator's own focus reporting on and off. This is weaker: it reads no report.",
		steps: [
			w(`${CSI}?1004h`),
			{read: "mode", mode: 1004, as: "after h"},
			w(`${CSI}?1004l`),
			{read: "mode", mode: 1004, as: "after l"},
		],
		expect: [true, false],
	},
	{
		id: "decset-1049/restore",
		slug: "decset-1049",
		says: "`CSI ? 1049 h` shows a clear alternate screen, and `l` brings back the main screen's text and the cursor where it was.",
		steps: [
			w(`${CSI}H${CSI}2Jmain text${CSI}4;6H`),
			w(`${CSI}?1049h`),
			{read: "screen", as: "the screen after h"},
			{read: "line", row: 0, as: "the first row after h"},
			w("alternate text"),
			w(`${CSI}?1049l`),
			{read: "screen", as: "the screen after l"},
			{read: "line", row: 0, as: "the first row after l"},
			{read: "cursor", as: "the cursor after l"},
		],
		expect: ["alternate", "", "main", "main text", {row: 3, col: 5}],
	},
	{
		id: "decset-2026/decrqm",
		slug: "decset-2026",
		says: "Asked with DECRQM, the mode reports 1 between `CSI ? 2026 h` and `l`, and 2 after.",
		steps: [
			w(`${CSI}?2026h${CSI}?2026$p`),
			replies("asked after h"),
			w(`${CSI}?2026l${CSI}?2026$p`),
			replies("asked after l"),
		],
		expect: [`${CSI}?2026;1$y`, `${CSI}?2026;2$y`],
	},
	{
		id: "decset-2026/state",
		slug: "decset-2026",
		says: "`CSI ? 2026 h` and `l` turn the emulator's own synchronized output state on and off. Neither this nor DECRQM shows that drawing is held, which needs a renderer.",
		steps: [
			w(`${CSI}?2026h`),
			{read: "mode", mode: 2026, as: "after h"},
			w(`${CSI}?2026l`),
			{read: "mode", mode: 2026, as: "after l"},
		],
		expect: [true, false],
	},
	{
		id: "decset-2027/decrqm",
		slug: "decset-2027",
		says: "Asked with DECRQM after `CSI ? 2027 h`, the mode reports that it is on.",
		steps: [w(`${CSI}?2027h${CSI}?2027$p`), replies("asked after h")],
		expect: [
			form(
				new RegExp(`^${ESC}\\[\\?2027;[13]\\$y$`),
				"CSI ? 2027 ; 1 $ y, or 3",
			),
		],
	},
	{
		id: "decset-2027/width",
		slug: "decset-2027",
		says: "After `CSI ? 2027 h`, a family emoji joined by ZWJ takes two columns, as one grapheme cluster.",
		steps: [
			w(`${CSI}?2027h${CSI}H${FAMILY}`),
			{read: "cursor", as: "the cursor after the emoji"},
		],
		expect: [{row: 0, col: 2}],
	},
	{
		id: "kitty-keyboard/query",
		slug: "kitty-keyboard",
		says: "`CSI ? u` answers `CSI ? 0 u`, then `CSI ? 1 u` after `CSI > 1 u` pushes flag 1, then `CSI ? 0 u` after `CSI < u` pops it.",
		steps: [
			w(`${CSI}?u`),
			replies("asked first"),
			w(`${CSI}>1u${CSI}?u`),
			replies("asked after the push"),
			w(`${CSI}<u${CSI}?u`),
			replies("asked after the pop"),
		],
		expect: [`${CSI}?0u`, `${CSI}?1u`, `${CSI}?0u`],
	},
	{
		id: "kitty-keyboard/set",
		slug: "kitty-keyboard",
		says: "`CSI = 5 ; 1 u` sets the flags to 5 in place, which `CSI ? u` then answers.",
		steps: [w(`${CSI}=5;1u${CSI}?u`), replies("asked after the set")],
		expect: [`${CSI}?5u`],
	},
	{
		id: "kitty-keyboard/shift-enter",
		slug: "kitty-keyboard",
		says: "Shift+Enter sends a carriage return, then `CSI 13 ; 2 u` once `CSI > 1 u` is pushed, then a carriage return again once it is popped.",
		steps: [
			{key: "shift+enter"},
			replies("Shift+Enter first"),
			w(`${CSI}>1u`),
			{key: "shift+enter"},
			replies("Shift+Enter after the push"),
			w(`${CSI}<u`),
			{key: "shift+enter"},
			replies("Shift+Enter after the pop"),
		],
		expect: ["\r", `${CSI}13;2u`, "\r"],
	},
	{
		id: "xtmodkeys/shift-enter",
		slug: "xtmodkeys",
		says: "After `CSI > 4 ; 1 m` Shift+Enter sends `CSI 27 ; 2 ; 13 ~`, and after `CSI > 4 m` a carriage return.",
		steps: [
			w(`${CSI}>4;1m`),
			{key: "shift+enter"},
			replies("Shift+Enter with the mode on"),
			w(`${CSI}>4m`),
			{key: "shift+enter"},
			replies("Shift+Enter after it is put back"),
		],
		expect: [`${CSI}27;2;13~`, "\r"],
	},
	{
		id: "osc-11/query",
		slug: "osc-11",
		says: "`OSC 11 ; ? ST` answers `OSC 11 ; rgb:rrrr/gggg/bbbb ST`.",
		steps: [w(`${OSC}11;?${ST}`), replies("the question")],
		expect: [
			form(
				new RegExp(
					`^${ESC}\\]11;rgb:[0-9a-f]{1,4}/[0-9a-f]{1,4}/[0-9a-f]{1,4}${ESC}\\\\$`,
					"i",
				),
				"OSC 11 ; rgb:rrrr/gggg/bbbb ST",
			),
		],
	},
	{
		id: "osc-11/set",
		slug: "osc-11",
		says: "After `OSC 11 ; #102030 ST` the question answers `rgb:1010/2020/3030`, and after `OSC 111 ST` it answers what it did before.",
		steps: [
			w(`${OSC}11;?${ST}`),
			replies("asked first"),
			w(`${OSC}11;#102030${ST}${OSC}11;?${ST}`),
			replies("asked after the set"),
			w(`${OSC}111${ST}${OSC}11;?${ST}`),
			replies("asked after OSC 111"),
		],
		expect: (values: unknown[]): string | null => {
			const [before, set, reset] = values;
			return mismatches(
				[`${OSC}11;rgb:1010/2020/3030${ST}`, before],
				[set, reset],
				["asked after the set", "asked after OSC 111"],
			);
		},
	},
	{
		id: "osc-52/set",
		slug: "osc-52",
		says: "`OSC 52 ; c ; aGVsbG8= BEL` hands the emulator's clipboard the text `hello`.",
		steps: [
			w(`${OSC}52;c;aGVsbG8=\x07`),
			{read: "clipboard", as: "the clipboard"},
		],
		expect: ["hello"],
	},
	{
		id: "osc-2/title",
		slug: "osc-2",
		says: "`OSC 2 ; one ST` sets the title to `one`, and `OSC 0 ; zero ST` sets it to `zero`.",
		steps: [
			w(`${OSC}2;one${ST}`),
			{read: "title", as: "the title after OSC 2"},
			w(`${OSC}0;zero${ST}`),
			{read: "title", as: "the title after OSC 0"},
		],
		expect: ["one", "zero"],
	},
	{
		id: "osc-2/stack",
		slug: "osc-2",
		says: "`CSI 22 ; 0 t` saves the title `one`, a new title replaces it, and `CSI 23 ; 0 t` brings `one` back.",
		steps: [
			w(`${OSC}2;one${ST}${CSI}22;0t${OSC}2;two${ST}`),
			{read: "title", as: "the title after the push and a new one"},
			w(`${CSI}23;0t`),
			{read: "title", as: "the title after the pop"},
		],
		expect: ["two", "one"],
	},
	{
		id: "osc-12/set",
		slug: "osc-12",
		says: "`OSC 12 ; #ff00ff ST` gives the emulator's cursor the color `#ff00ff`, and `OSC 112 ST` puts back the color from before.",
		steps: [
			{read: "cursorColor", as: "the cursor color first"},
			w(`${OSC}12;#ff00ff${ST}`),
			{read: "cursorColor", as: "the cursor color after the set"},
			w(`${OSC}112${ST}`),
			{read: "cursorColor", as: "the cursor color after OSC 112"},
		],
		expect: (values: unknown[]): string | null => {
			const [before, set, reset] = values;
			return mismatches(
				["#ff00ff", before],
				[set, reset],
				["the cursor color after the set", "the cursor color after OSC 112"],
			);
		},
	},
	{
		id: "osc-12/query",
		slug: "osc-12",
		says: "After `OSC 12 ; #ff00ff ST`, `OSC 12 ; ? ST` answers `OSC 12 ; rgb:ffff/0000/ffff ST`.",
		steps: [w(`${OSC}12;#ff00ff${ST}${OSC}12;?${ST}`), replies("the question")],
		expect: [`${OSC}12;rgb:ffff/0000/ffff${ST}`],
	},
	{
		id: "sgr-38-2/foreground",
		slug: "sgr-38-2",
		says: "Text after `CSI 38 ; 2 ; 10 ; 20 ; 30 m` has exactly that foreground, and text after `CSI 39 m` does not.",
		steps: [
			w(`${CSI}H${CSI}38;2;10;20;30mA${CSI}39mB`),
			{read: "cell", row: 0, col: 0, as: "the cell written with the color"},
			{read: "cell", row: 0, col: 1, as: "the cell written after CSI 39 m"},
		],
		expect: (values: unknown[]): string | null => {
			const [colored, plain] = values as Array<{fg?: unknown}>;
			return (
				mismatches(
					[{fg: [10, 20, 30]}],
					[colored],
					["the cell written with the color"],
				) ??
				(same(plain?.fg, [10, 20, 30])
					? "The cell written after `CSI 39 m` still has the color"
					: null)
			);
		},
	},
	{
		id: "sgr-38-2/colon",
		slug: "sgr-38-2",
		says: "Text after `CSI 38 : 2 : : 10 : 20 : 30 m`, as ITU T.416 writes it, has exactly that foreground.",
		steps: [
			w(`${CSI}H${CSI}38:2::10:20:30mA`),
			{read: "cell", row: 0, col: 0, as: "the cell written"},
		],
		expect: [{fg: [10, 20, 30]}],
	},
	{
		id: "sgr-38-2/background",
		slug: "sgr-38-2",
		says: "Text after `CSI 48 ; 2 ; 1 ; 2 ; 3 m` has exactly that background.",
		steps: [
			w(`${CSI}H${CSI}48;2;1;2;3mA`),
			{read: "cell", row: 0, col: 0, as: "the cell written"},
		],
		expect: [{bg: [1, 2, 3]}],
	},
	{
		id: "sgr-53/cell",
		slug: "sgr-53",
		says: "Text after `CSI 53 m` is overlined, and text after `CSI 55 m` is not.",
		steps: [
			w(`${CSI}H${CSI}53mO${CSI}55mN`),
			{read: "cell", row: 0, col: 0, as: "the cell written after CSI 53 m"},
			{read: "cell", row: 0, col: 1, as: "the cell written after CSI 55 m"},
		],
		expect: [{overline: true}, {overline: false}],
	},
	{
		id: "sgr-53/decrqss",
		slug: "sgr-53",
		says: "After `CSI 53 m`, DECRQSS for `m` answers with 53 among the settings, as TermDOM asks.",
		steps: [w(`${CSI}0;53m${DCS}$qm${ST}${CSI}0m`), replies("the question")],
		expect: [form(SGR_HAS("53"), "DCS 1 $ r … 53 … m ST")],
		readsWith: ["decrqss/sgr", "DECRQSS for `m`"],
	},
	{
		id: "decscusr/decrqss",
		slug: "decscusr",
		says: "After `CSI 4 SP q`, DECRQSS for `SP q` answers `DCS 1 $ r 4 SP q ST`, the steady underline.",
		steps: [w(`${CSI}4 q${DCS}$q q${ST}${CSI}0 q`), replies("the question")],
		expect: [`${DCS}1$r4 q${ST}`],
		readsWith: ["decrqss/sgr", "DECRQSS for `SP q`"],
	},
	{
		id: "xtwinops-16/reply",
		slug: "xtwinops-16",
		says: "`CSI 16 t` answers `CSI 6 ; height ; width t`, both whole numbers above 0.",
		steps: [w(`${CSI}16t`), replies("the question")],
		expect: [
			form(
				new RegExp(`^${ESC}\\[6;[1-9]\\d*;[1-9]\\d*t$`),
				"CSI 6 ; height ; width t",
			),
		],
	},
	{
		id: "kitty-graphics/query",
		slug: "kitty-graphics",
		says: "The query `APC G i=31, s=1, v=1, a=q, t=d, f=24 ; AAAA ST` answers `APC G i=31 ; OK ST`.",
		steps: [
			w(`${APC}Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA${ST}`),
			replies("the query"),
		],
		expect: [`${APC}Gi=31;OK${ST}`],
	},
	{
		id: "kitty-graphics/transmit",
		slug: "kitty-graphics",
		says: "Sending a one-pixel image with `a=t, i=32` answers `APC G i=32 ; OK ST`.",
		steps: [
			w(`${APC}Ga=t,i=32,s=1,v=1,f=24;AAAA${ST}`),
			replies("the image sent"),
		],
		expect: [`${APC}Gi=32;OK${ST}`],
	},
	{
		id: "kitty-graphics/error",
		slug: "kitty-graphics",
		says: "An image that claims 2 by 2 pixels and carries one answers `APC G i=33 ; error ST`, with an error code, not OK.",
		steps: [
			w(`${APC}Ga=t,i=33,s=2,v=2,f=24;AAAA${ST}`),
			replies("the image sent"),
		],
		expect: [
			form(
				new RegExp(`^${ESC}_Gi=33;(?!OK)[A-Z]+[^${ESC}]*${ESC}\\\\$`),
				"APC G i=33 ; ECODE:… ST",
			),
		],
	},
	{
		id: "kitty-graphics-placeholders/query",
		slug: "kitty-graphics-placeholders",
		says: "The feature query `APC G a=q, i=32, e=T, U=1 ST` answers with `e=T` and `U=1` among its keys, in any order, and `OK`.",
		steps: [w(`${APC}Ga=q,i=32,e=T,U=1${ST}`), replies("the feature query")],
		expect: [
			form(
				new RegExp(
					`^${ESC}_G(?=(?:[^;${ESC}]*,)?i=32[,;])(?=(?:[^;${ESC}]*,)?e=T[,;])(?=(?:[^;${ESC}]*,)?U=1[,;])[^;${ESC}]*;OK${ESC}\\\\$`,
				),
				"APC G i=32, e=T, U=1 ; OK ST",
			),
		],
	},
	{
		id: "sm-8/form",
		slug: "sm-8",
		says: "`CSI 8 $ p` answers in the standard-mode form `CSI 8 ; Ps $ y`, without the `?`.",
		steps: [w(`${CSI}8$p`), replies("the question")],
		expect: [form(new RegExp(`^${ESC}\\[8;[0-4]\\$y$`), "CSI 8 ; Ps $ y")],
	},
	{
		id: "sm-8/set",
		slug: "sm-8",
		says: "After `CSI 8 l` the mode reports off (2 or 4), and after `CSI 8 h` on (1 or 3).",
		steps: [
			w(`${CSI}8l${CSI}8$p`),
			replies("asked after l"),
			w(`${CSI}8h${CSI}8$p`),
			replies("asked after h"),
			w(`${CSI}8l`),
		],
		expect: [
			form(new RegExp(`^${ESC}\\[8;[24]\\$y$`), "CSI 8 ; 2 $ y, or 4"),
			form(new RegExp(`^${ESC}\\[8;[13]\\$y$`), "CSI 8 ; 1 $ y, or 3"),
		],
	},
	{
		id: "da1/reply",
		slug: "da1",
		says: "`CSI c` answers `CSI ? Ps ; … c`, a list of numbers, and `CSI 0 c` answers the same.",
		steps: [w(`${CSI}c`), replies("CSI c"), w(`${CSI}0c`), replies("CSI 0 c")],
		expect: da1(new RegExp(`^${ESC}\\[\\?\\d+(?:;\\d+)*c$`)),
		accepts: [
			{
				expect: da1(new RegExp(`^${ESC}\\[\\?\\d+(?:;\\d*)*c$`)),
				note: "The list has an empty parameter, which ECMA-48 reads as a default value.",
			},
		],
	},
	{
		id: "cpr/reply",
		slug: "cpr",
		says: "With the cursor moved to row 5, column 7, `CSI 6 n` answers `CSI 5 ; 7 R`, and at the top left `CSI 1 ; 1 R`.",
		steps: [
			w(`${CSI}5;7H${CSI}6n`),
			replies("asked at row 5, column 7"),
			w(`${CSI}H${CSI}6n`),
			replies("asked at the top left"),
		],
		expect: [`${CSI}5;7R`, `${CSI}1;1R`],
	},
	{
		id: "decrqm/private",
		slug: "decrqm",
		says: "`CSI ? 2004 $ p` answers 1 after `CSI ? 2004 h` and 2 after `l`, and a mode no terminal has, 9999, answers 0.",
		steps: [
			w(`${CSI}?2004h${CSI}?2004$p`),
			replies("asked after h"),
			w(`${CSI}?2004l${CSI}?2004$p`),
			replies("asked after l"),
			w(`${CSI}?9999$p`),
			replies("asked about 9999"),
		],
		expect: [`${CSI}?2004;1$y`, `${CSI}?2004;2$y`, `${CSI}?9999;0$y`],
	},
	{
		id: "decrqm/standard",
		slug: "decrqm",
		says: "`CSI 4 $ p`, about the standard insert mode, answers `CSI 4 ; 1 $ y` after `CSI 4 h` and `CSI 4 ; 2 $ y` after `l`.",
		steps: [
			w(`${CSI}4h${CSI}4$p`),
			replies("asked after h"),
			w(`${CSI}4l${CSI}4$p`),
			replies("asked after l"),
		],
		expect: [`${CSI}4;1$y`, `${CSI}4;2$y`],
	},
	{
		id: "decrqss/sgr",
		slug: "decrqss",
		says: "After `CSI 0 ; 1 m`, `DCS $ q m ST` answers `DCS 1 $ r … m ST` with 1, bold, among the settings.",
		steps: [w(`${CSI}0;1m${DCS}$qm${ST}${CSI}0m`), replies("the question")],
		expect: [form(SGR_HAS("1"), "DCS 1 $ r … 1 … m ST")],
		accepts: [{expect: [`${DCS}0$r${ST}`], note: DECRQSS_DECLINED}],
	},
	{
		id: "decrqss/rgb",
		slug: "decrqss",
		says: "After `CSI 38 ; 2 ; 111 ; 122 ; 133 m`, `DCS $ q m ST` answers with that color, as TermDOM asks.",
		steps: [
			w(`${CSI}0;38;2;111;122;133m${DCS}$qm${ST}${CSI}0m`),
			replies("the question"),
		],
		expect: [
			form(
				new RegExp(
					`^${ESC}P1\\$r[\\d;:]*38[;:]2[;:]+111[;:]122[;:]133[\\d;:]*m${ESC}\\\\$`,
				),
				"DCS 1 $ r … 38 ; 2 ; 111 ; 122 ; 133 … m ST",
			),
		],
		accepts: [{expect: [`${DCS}0$r${ST}`], note: DECRQSS_DECLINED}],
	},
	{
		id: "decrqss/unknown",
		slug: "decrqss",
		says: "`DCS $ q z ST`, a setting there is none of, answers `DCS 0 $ r ST`.",
		steps: [w(`${DCS}$qz${ST}`), replies("the question")],
		expect: [`${DCS}0$r${ST}`],
	},
	{
		id: "xtgettcap/known",
		slug: "xtgettcap",
		says: "`DCS + q 436f ST`, which asks for `Co`, answers `DCS 1 + r 436f = value ST` with the number of colors in hexadecimal.",
		steps: [w(`${DCS}+q436f${ST}`), replies("the question")],
		expect: [
			form(
				new RegExp(`^${ESC}P1\\+r436f=(?:3[0-9])+${ESC}\\\\$`, "i"),
				"DCS 1 + r 436f = digits ST",
			),
		],
	},
	{
		id: "xtgettcap/unknown",
		slug: "xtgettcap",
		says: "`DCS + q 7a7a7a ST`, a name no terminal has, answers `DCS 0 + r ST`.",
		steps: [w(`${DCS}+q7a7a7a${ST}`), replies("the question")],
		expect: [`${DCS}0+r${ST}`],
		accepts: [
			{
				expect: [`${DCS}0+r7a7a7a${ST}`],
				note: "The answer repeats the name asked for, as `DCS 0 + r 7a7a7a ST`, which XTerm Control Sequences does not show.",
			},
		],
	},
	{
		id: "xtversion/reply",
		slug: "xtversion",
		says: "`CSI > 0 q` answers `DCS > | text ST` with a name, and `CSI > q` answers the same.",
		steps: [
			w(`${CSI}>0q`),
			replies("CSI > 0 q"),
			w(`${CSI}>q`),
			replies("CSI > q"),
		],
		expect: (values: unknown[]): string | null => {
			const [zero, plain] = values;
			return (
				mismatches(
					[
						form(
							new RegExp(`^${ESC}P>\\|[^${ESC}]+${ESC}\\\\$`),
							"DCS > | text ST",
						),
					],
					[zero],
					["CSI > 0 q"],
				) ??
				(plain === zero
					? null
					: `\`CSI > q\` answered ${show(plain)}, not what \`CSI > 0 q\` did`)
			);
		},
	},
	{
		id: "esc/decsc",
		slug: "esc",
		says: "`ESC 7` saves the cursor at row 3, column 4, and `ESC 8` brings it back there after a move.",
		steps: [
			w(`${CSI}3;4H${ESC}7${CSI}10;10H${ESC}8`),
			{read: "cursor", as: "the cursor after ESC 8"},
		],
		expect: [{row: 2, col: 3}],
	},
	{
		id: "esc/nel",
		slug: "esc",
		says: "`ESC E`, the C1 control NEL in 7-bit form, moves the cursor to the start of the next line.",
		steps: [
			w(`${CSI}1;5H${ESC}E`),
			{read: "cursor", as: "the cursor after ESC E"},
		],
		expect: [{row: 1, col: 0}],
	},
	{
		id: "esc/ris",
		slug: "esc",
		says: "`ESC c` clears the screen and puts the cursor at the top left.",
		steps: [
			w(`${CSI}Htext${CSI}5;5H${ESC}c`),
			{read: "line", row: 0, as: "the first row after ESC c"},
			{read: "cursor", as: "the cursor after ESC c"},
		],
		expect: ["", {row: 0, col: 0}],
	},
	{
		id: "esc/decaln",
		slug: "esc",
		says: "`ESC # 8`, an escape sequence with an intermediate byte, fills the screen with `E`.",
		steps: [
			w(`${ESC}#8`),
			{read: "line", row: 0, as: "the first row"},
			{read: "line", row: 23, as: "the last row"},
		],
		expect: ["E".repeat(80), "E".repeat(80)],
	},
	{
		id: "esc/again",
		slug: "esc",
		says: "What a second ESC in the middle of an escape sequence does: `a`, `ESC`, `ESC [ 4 G`, `b`. In DEC's terminals it starts a new sequence, which moves `b` to column 4.",
		steps: [
			w(`${CSI}Ha${ESC}${ESC}[4Gb`),
			{read: "line", row: 0, as: "the first row"},
		],
		expect: [],
		observe: true,
	},
	{
		id: "csi/default",
		slug: "csi",
		says: "An empty parameter means the default: `CSI ; 5 H` moves to row 1, column 5, and `CSI 3 ; H` to row 3, column 1.",
		steps: [
			w(`${CSI}10;10H${CSI};5H`),
			{read: "cursor", as: "the cursor after CSI ; 5 H"},
			w(`${CSI}3;H`),
			{read: "cursor", as: "the cursor after CSI 3 ; H"},
		],
		expect: [{row: 0, col: 4}, {row: 2, col: 0}],
	},
	{
		id: "csi/unknown",
		slug: "csi",
		says: "`CSI 5 _`, whose final byte no function has, prints nothing, answers nothing, and leaves `CSI 5 G` after it working.",
		steps: [
			w(`${CSI}Ha${CSI}5_b${CSI}5Gc`),
			{read: "line", row: 0, as: "the first row"},
			{read: "cursor", as: "the cursor"},
			replies("the answer"),
		],
		expect: ["ab  c", {row: 0, col: 5}, ""],
	},
	{
		id: "csi/colon",
		slug: "csi",
		says: "`CSI 38 : 2 : : 10 : 20 : 30 m`, with `:` between the parts of one parameter, gives text the same color as `CSI 38 ; 2 ; 10 ; 20 ; 30 m`.",
		steps: [
			w(`${CSI}H${CSI}38;2;10;20;30mA${CSI}0m${CSI}38:2::10:20:30mB`),
			{read: "cell", row: 0, col: 0, as: "the cell written with ;"},
			{read: "cell", row: 0, col: 1, as: "the cell written with :"},
		],
		expect: [{fg: [10, 20, 30]}, {fg: [10, 20, 30]}],
	},
	{
		id: "csi/can",
		slug: "csi",
		says: "CAN in the middle of a control sequence abandons it, so `CSI 5`, CAN, `G` prints `G`.",
		steps: [
			w(`${CSI}Ha${CSI}5\x18Gb`),
			{read: "line", row: 0, as: "the first row"},
			{read: "cursor", as: "the cursor"},
		],
		expect: ["aGb", {row: 0, col: 3}],
	},
	{
		id: "csi/c1",
		slug: "csi",
		says: "What 8-bit CSI does in a UTF-8 stream: `a`, then the byte 0x9B alone and `5G`, then `b`; and the same with U+009B in UTF-8, the bytes C2 9B. As CSI, it would move `b` to column 5.",
		steps: [
			raw(`${CSI}2J${CSI}Ha`, [0x9b], "5Gb"),
			{read: "line", row: 0, as: "with 0x9B"},
			raw(`${CSI}2J${CSI}Ha`, [0xc2, 0x9b], "5Gb"),
			{read: "line", row: 0, as: "with C2 9B"},
		],
		expect: [],
		observe: true,
	},
	{
		id: "osc/ends",
		slug: "osc",
		says: "Text after `OSC 2 ; x BEL` and after `OSC 2 ; y ST` prints, so each ending ends the string.",
		steps: [
			w(`${CSI}Ha${OSC}2;x\x07b${OSC}2;y${ST}c`),
			{read: "line", row: 0, as: "the first row"},
			{read: "cursor", as: "the cursor"},
		],
		expect: ["abc", {row: 0, col: 3}],
	},
	{
		id: "osc/title",
		slug: "osc",
		says: "`OSC 2 ; bel BEL` sets the title to `bel`, and `OSC 2 ; st ST` sets it to `st`.",
		steps: [
			w(`${OSC}2;bel\x07`),
			{read: "title", as: "the title after the string ended with BEL"},
			w(`${OSC}2;st${ST}`),
			{read: "title", as: "the title after the string ended with ST"},
		],
		expect: ["bel", "st"],
	},
	{
		id: "osc/utf8",
		slug: "osc",
		says: "`OSC 2 ; héllo 日本 ST` sets the title to `héllo 日本`, as UTF-8.",
		steps: [w(`${OSC}2;héllo 日本${ST}`), {read: "title", as: "the title"}],
		expect: ["héllo 日本"],
	},
	{
		id: "osc/answer",
		slug: "osc",
		says: "After `OSC 12 ; #ff00ff ST`, `OSC 12 ; ? BEL` is answered with an answer that ends with BEL, and `OSC 12 ; ? ST` with one that ends with ST, as xterm answers.",
		steps: [
			w(`${OSC}12;#ff00ff${ST}${OSC}12;?\x07`),
			replies("the question ended with BEL"),
			w(`${OSC}12;?${ST}`),
			replies("the question ended with ST"),
		],
		expect: [
			`${OSC}12;rgb:ffff/0000/ffff\x07`,
			`${OSC}12;rgb:ffff/0000/ffff${ST}`,
		],
		accepts: [
			{
				expect: [
					`${OSC}12;rgb:ffff/0000/ffff${ST}`,
					`${OSC}12;rgb:ffff/0000/ffff${ST}`,
				],
				note: "The answer ends with ST whichever way the question ended. ST is ECMA-48's ending, so a program that reads both is not affected.",
			},
		],
	},
	{
		id: "dcs/unknown",
		slug: "dcs",
		says: "`DCS 5 % w hello ST`, a string no function has, prints nothing, answers nothing, and leaves the cursor where it was.",
		steps: [
			w(`${CSI}Ha${DCS}5%whello${ST}b`),
			{read: "line", row: 0, as: "the first row"},
			{read: "cursor", as: "the cursor"},
			replies("the answer"),
		],
		expect: ["ab", {row: 0, col: 2}, ""],
	},
	{
		id: "apc/unknown",
		slug: "apc",
		says: "`APC hello ST`, which is not a kitty graphics command, prints nothing, answers nothing, and leaves the cursor where it was.",
		steps: [
			w(`${CSI}Ha${APC}hello${ST}b`),
			{read: "line", row: 0, as: "the first row"},
			{read: "cursor", as: "the cursor"},
			replies("the answer"),
		],
		expect: ["ab", {row: 0, col: 2}, ""],
	},
	{
		id: "st/ends",
		slug: "st",
		says: "`ESC \\` ends an OSC, a DCS and an APC: the text after each prints.",
		steps: [
			w(`${CSI}Ha${OSC}2;t${ST}b${DCS}5%wx${ST}c${APC}x${ST}d`),
			{read: "line", row: 0, as: "the first row"},
		],
		expect: ["abcd"],
	},
	{
		id: "st/c1",
		slug: "st",
		says: "What 8-bit ST does in a UTF-8 stream: `a`, an OSC ended by the byte 0x9C alone, then `b`; and the same with U+009C in UTF-8, the bytes C2 9C. An ST follows each, in case the string is still open. As ST, it would leave `ab`.",
		steps: [
			raw(`${CSI}2J${CSI}Ha${OSC}2;t`, [0x9c], `b${ST}`),
			{read: "line", row: 0, as: "with 0x9C"},
			raw(`${CSI}2J${CSI}Ha${OSC}2;t`, [0xc2, 0x9c], `b${ST}`),
			{read: "line", row: 0, as: "with C2 9C"},
		],
		expect: [],
		observe: true,
	},
	{
		id: "st/esc",
		slug: "st",
		says: "What ESC does to a string that has no ST: `a`, then an OSC, a DCS or an APC, then `ESC [ 4 G`, `b`, and an ST. Where ESC ends the string, `b` lands in column 4, and where it does not, `b` goes into the string.",
		steps: [
			w(`${CSI}1;1Ha${OSC}2;t${CSI}4Gb${ST}`),
			w(`${CSI}2;1Ha${DCS}5%wx${CSI}4Gb${ST}`),
			w(`${CSI}3;1Ha${APC}x${CSI}4Gb${ST}`),
			{read: "line", row: 0, as: "after the OSC"},
			{read: "line", row: 1, as: "after the DCS"},
			{read: "line", row: 2, as: "after the APC"},
		],
		expect: [],
		observe: true,
	},
	{
		id: "st/can",
		slug: "st",
		says: "What CAN does to a string that has no ST: `a`, then an OSC, a DCS or an APC, then CAN, `b`, and an ST. Where CAN ends the string, `b` prints.",
		steps: [
			w(`${CSI}1;1Ha${OSC}2;t\x18b${ST}`),
			w(`${CSI}2;1Ha${DCS}5%wx\x18b${ST}`),
			w(`${CSI}3;1Ha${APC}x\x18b${ST}`),
			{read: "line", row: 0, as: "after the OSC"},
			{read: "line", row: 1, as: "after the DCS"},
			{read: "line", row: 2, as: "after the APC"},
		],
		expect: [],
		observe: true,
	},
	{
		id: "bel/alone",
		slug: "bel",
		says: "BEL between `a` and `b` prints nothing, answers nothing, and leaves the cursor after `b`.",
		steps: [
			w(`${CSI}Ha\x07b`),
			{read: "line", row: 0, as: "the first row"},
			{read: "cursor", as: "the cursor"},
			replies("the answer"),
		],
		expect: ["ab", {row: 0, col: 2}, ""],
	},
];

/** Bytes as the reference writes them: CSI, OSC, DCS, APC, ST and BEL. */
export function show(value: unknown): string {
	if (value === "") {
		return "nothing";
	}
	if (typeof value !== "string") {
		return `\`${JSON.stringify(value)}\``;
	}
	const spelled = value
		.replace(/\x1b\[/g, "CSI ")
		.replace(/\x1b\]/g, "OSC ")
		.replace(/\x1bP/g, "DCS ")
		.replace(/\x1b_/g, "APC ")
		.replace(/\x1b\\/g, " ST")
		.replace(/\x07/g, " BEL")
		.replace(/\x1b/g, "ESC ")
		.replace(/\r/g, "CR")
		.replace(/[\x00-\x1f\x7f]/g, (c) =>
			`\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
		)
		.replace(/[\x80-\x9f]/g, (c) =>
			`\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
		);
	return `\`${spelled}\``;
}

function same(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

function isForm(want: unknown): want is Form {
	return typeof want === "object" && want !== null && "form" in want;
}

function matches(want: unknown, got: unknown): boolean {
	if (isForm(want)) {
		return typeof got === "string" && want.form.test(got);
	}
	if (
		typeof want === "object" &&
		want !== null &&
		!Array.isArray(want) &&
		typeof got === "object" &&
		got !== null
	) {
		return Object.entries(want)
			.every(([key, value]) =>
				matches(value, (got as Record<string, unknown>)[key]),
			);
	}
	return same(want, got);
}

function describe(want: unknown): string {
	if (isForm(want)) {
		return `the form \`${want.says}\``;
	}
	return show(want);
}

function mismatches(
	wants: unknown[],
	values: unknown[],
	labels: string[],
): string | null {
	const lines = wants.flatMap((want, index) =>
		matches(want, values[index])
			? []
			: [
				`${capitalize(labels[index])}: expected ${describe(want)}, got ${show(values[index])}.`,
			],
	);
	return lines.length === 0 ? null : lines.join(" ");
}

function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

function isUntestable(value: unknown): value is Untestable {
	return typeof value === "object" && value !== null && "untestable" in value;
}

// A value that cannot be read, or a field of it the check wants that cannot.
function findUntestable(value: unknown, want?: unknown): Untestable | null {
	if (isUntestable(value)) {
		return value;
	}
	if (
		typeof want === "object" &&
		want !== null &&
		!Array.isArray(want) &&
		!isForm(want) &&
		typeof value === "object" &&
		value !== null
	) {
		for (const key of Object.keys(want)) {
			const found = findUntestable(
				(value as Record<string, unknown>)[key],
				(want as Record<string, unknown>)[key],
			);
			if (found) {
				return found;
			}
		}
	}
	return null;
}

export function program(check: Check): Program {
	return {cols: check.cols ?? 80, rows: check.rows ?? 24, steps: check.steps};
}

function labels(check: Check): string[] {
	return check.steps
		.filter((step): step is Read => "read" in step)
		.map((step, index) => step.as ?? `read ${index + 1}`);
}

function evaluate(
	check: Check,
	expect: Expect,
	values: unknown[],
): string | null {
	return typeof expect === "function"
		? expect(values)
		: mismatches(expect, values, labels(check));
}

/** A check's outcome from the values its program read. */
export function judge(
	check: Check,
	values: unknown[],
	driver: Pick<Driver, "notes" | "unreachable"> = {},
): Outcome {
	const {expect} = check;
	const untestable = values
		.map((value, index) =>
			findUntestable(
				value,
				typeof expect === "function" ? undefined : expect[index],
			),
		)
		.find((found) => found !== null);
	const base = {check: check.id, says: check.says};
	if (untestable) {
		return {...base, result: "untestable", detail: `${untestable.untestable}.`};
	}
	if (check.observe) {
		const read = labels(check);
		return {
			...base,
			result: "observed",
			detail: values
				.map((value, index) => `${capitalize(read[index])}: ${show(value)}.`)
				.join(" "),
		};
	}
	const detail = evaluate(check, expect, values);
	const note = driver.notes?.[check.id];
	if (detail === null) {
		return note
			? {...base, result: "pass", detail: note}
			: {...base, result: "pass"};
	}
	const other = check.accepts?.find((accepted) =>
		evaluate(check, accepted.expect, values) === null,
	);
	if (other) {
		return {
			...base,
			result: "pass",
			detail: [other.note, note].filter(Boolean).join(" "),
		};
	}
	const reason = driver.unreachable?.[check.id];
	if (reason) {
		return {...base, result: "untestable", detail: reason};
	}
	return {
		...base,
		result: "fail",
		detail: [detail, note].filter(Boolean).join(" "),
	};
}

/** Every check run in one emulator, grouped by feature. */
export async function runAll(
	driver: Driver,
): Promise<Record<string, Outcome[]>> {
	const all = await driver.run(CHECKS.map(program));
	const outcomes = new Map(
		CHECKS.map((check, index) => [check.id, judge(check, all[index], driver)]),
	);
	for (const check of CHECKS) {
		const outcome = outcomes.get(check.id)!;
		if (check.readsWith === undefined || outcome.result !== "fail") {
			continue;
		}
		const [id, sequence] = check.readsWith;
		const by = outcomes.get(id);
		if (by?.result !== "pass" || by.detail !== undefined) {
			outcomes.set(check.id, {
				check: check.id,
				says: check.says,
				result: "untestable",
				detail: `It reads the result back with ${sequence}, which does not report the settings here (see \`${id}\`).`,
			});
		}
	}
	const features: Record<string, Outcome[]> = {};
	for (const check of CHECKS) {
		(features[check.slug] ??= []).push(outcomes.get(check.id)!);
	}
	return features;
}

function packageVersion(name: string): string {
	const url = new URL(`../node_modules/${name}/package.json`, import.meta.url);
	return (JSON.parse(readFileSync(url, "utf8")) as {version: string}).version;
}

const cannot = (what: string): Untestable => ({untestable: what});

async function eachRead(
	steps: Op[],
	act: (op: Exclude<Op, Read>) => void | Promise<void>,
	read: (op: Read) => unknown,
): Promise<unknown[]> {
	const values: unknown[] = [];
	for (const step of steps) {
		if ("read" in step) {
			values.push(await read(step));
		} else {
			await act(step);
		}
	}
	return values;
}

// xterm.js's own mouse encoder, which its browser build feeds from DOM
// events. @xterm/headless keeps it, though not in its public API.
interface CoreMouse {
	triggerMouseEvent(event: {
		col: number;
		row: number;
		x: number;
		y: number;
		button: number;
		action: number;
		ctrl: boolean;
		alt: boolean;
		shift: boolean;
	}): boolean;
}

interface XtermCore {
	coreMouseService: CoreMouse;
	_inputHandler: {
		onColor(
			listener: (
				events: Array<{type: number; index: number; color?: number[]}>,
			) => void,
		): void;
	};
}

const XTERM_BUTTONS = {
	left: 0,
	middle: 1,
	right: 2,
	none: 3,
	wheelUp: 4,
	wheelDown: 4,
};

function hex(rgb: number[]): string {
	return `#${rgb.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

const XTERM_THEME =
	"@xterm/headless raises color questions as events for the theme service of xterm.js's browser build to answer, and has none.";

export const xtermDriver: Driver = {
	name: xtermReplay.name,
	file: "xterm-js",
	missing: xtermReplay.missing,
	how: "@xterm/headless in Node or Bun: the parser, the buffer and the mouse encoder, with no renderer, the title stack and cell size reports on in windowOptions, and no addons, none being installed",
	version: () => packageVersion("@xterm/headless"),
	notes: {
		"decrqss/sgr": "xterm.js 6.0.0 answers `0m` to every DECRQSS for `m`, whatever is set.",
		"decrqss/rgb": "xterm.js 6.0.0 answers `0m` to every DECRQSS for `m`, whatever is set.",
	},
	unreachable: {
		"osc-11/query": XTERM_THEME,
		"osc-11/set": XTERM_THEME,
		"osc-12/query": XTERM_THEME,
		"osc/answer": XTERM_THEME,
		"osc-52/set": "xterm.js handles OSC 52 in @xterm/addon-clipboard, which is not installed here.",
		"xtwinops-16/reply": "xterm.js measures a cell with its renderer, and @xterm/headless has none, so it does not answer even with windowOptions.getCellSizePixels on.",
	},
	async run(programs) {
		const results: unknown[][] = [];
		for (const {cols, rows, steps} of programs) {
			const terminal = new Terminal({
				cols,
				rows,
				// eslint-disable-next-line acrocase/acrocase -- xterm's own option name
				allowProposedApi: true,
				windowOptions: {
					pushTitle: true,
					popTitle: true,
					getCellSizePixels: true,
				},
			});
			const core = (terminal as unknown as {_core: XtermCore})._core;
			let sent = "";
			let title = "";
			let cursorColor: string | null = null;
			terminal.onData((data) => (sent += data));
			terminal.onBinary((data) => (sent += data));
			terminal.onTitleChange((text) => (title = text));
			core._inputHandler.onColor((events) => {
				for (const event of events) {
					if (event.index === 258 && event.type === 1 && event.color) {
						cursorColor = hex(event.color);
					} else if (event.index === 258 && event.type === 2) {
						cursorColor = null;
					}
				}
			});
			const write = (data: string | Uint8Array) =>
				new Promise<void>((resolve) => terminal.write(data, resolve));
			results.push(
				await eachRead(steps, async (op) => {
					if ("write" in op) {
						await write(op.write);
					} else if ("raw" in op) {
						await write(new Uint8Array(op.raw));
					} else if ("mouse" in op) {
						const {button, action, col, row, shift, ctrl} = op.mouse;
						core.coreMouseService.triggerMouseEvent({
							col,
							row,
							x: 0,
							y: 0,
							button: XTERM_BUTTONS[button],
							action: button === "wheelUp"
								? 0
								: button === "wheelDown"
									? 1
									: action === "press" ? 1 : action === "release" ? 0 : 32,
							ctrl: !!ctrl,
							alt: false,
							shift: !!shift,
						});
					}
				}, (op) => {
					const buffer = terminal.buffer.active;
					switch (op.read) {
						case "replies": {
							const value = sent;
							sent = "";
							return value;
						}
						case "cell": {
							const cell = buffer.getLine(op.row)?.getCell(op.col);
							const rgb = (value: number) => [
								(value >> 16) & 0xff,
								(value >> 8) & 0xff,
								value & 0xff,
							];
							return {
								fg: cell?.isFgRGB() ? rgb(cell.getFgColor()) : null,
								bg: cell?.isBgRGB() ? rgb(cell.getBgColor()) : null,
								overline: !!cell?.isOverline(),
							};
						}
						case "cursor":
							return {row: buffer.cursorY, col: buffer.cursorX};
						case "line":
							return buffer.getLine(op.row)?.translateToString(true) ?? "";
						case "screen":
							return buffer.type === "alternate" ? "alternate" : "main";
						case "title":
							return title;
						case "cursorColor":
							return cursorColor;
						case "clipboard":
							return null;
						case "mode": {
							const modes = terminal.modes;
							switch (op.mode) {
								case 2004:
									return modes.bracketedPasteMode;
								case 1004:
									return modes.sendFocusMode;
								case 2026:
									return modes.synchronizedOutputMode;
								case 1002:
									return modes.mouseTrackingMode === "drag";
								case 1003:
									return modes.mouseTrackingMode === "any";
							}
							return cannot(`xterm.js's API has no state for mode ${op.mode}`);
						}
					}
				}),
			);
			// Paste, focus and keys go through the browser build alone.
			const last = results.at(-1)!;
			const reads = steps.filter((step) => "read" in step) as Read[];
			const blocked = steps.find(
				(step) => "paste" in step || "focus" in step || "key" in step,
			);
			if (blocked) {
				const what = "paste" in blocked
					? "@xterm/headless has no paste; xterm.js wraps a paste in its browser build"
					: "focus" in blocked
						? "@xterm/headless has no focus events; xterm.js sends them from its browser build"
						: "@xterm/headless has no keyboard handling; xterm.js encodes keys in its browser build";
				last.splice(0, last.length, ...reads.map(() => cannot(what)));
			}
			terminal.dispose();
		}
		return results;
	},
};

const GHOSTTY_MODULE = await WebAssembly.compile(
	readFileSync(
		new URL("../node_modules/ghostty-web/ghostty-vt.wasm", import.meta.url),
	),
);

type GhosttyTerminal = ReturnType<Ghostty["createTerminal"]>;

// ghostty-web's own paste, which wraps the text when libghostty says the
// mode is on, run against a terminal with no DOM.
function ghosttyPaste(terminal: GhosttyTerminal, text: string): string {
	let sent = "";
	(GhosttyFacade.prototype.paste as (this: unknown, text: string) => void).call(
		{
			assertOpen() {},
			options: {},
			wasmTerm: terminal,
			dataEmitter: {fire: (data: string) => (sent = data)},
		},
		text,
	);
	return sent;
}

const NO_DOM = {
	addEventListener() {},
	removeEventListener() {},
	hasAttribute: () => true,
	setAttribute() {},
	childNodes: [],
};

const GHOSTTY_UNANSWERED = [
	"decset-2026/decrqm",
	"decset-2027/decrqm",
	"kitty-keyboard/query",
	"kitty-keyboard/set",
	"osc-11/query",
	"osc-11/set",
	"osc-12/query",
	"osc/answer",
	"sgr-53/decrqss",
	"decscusr/decrqss",
	"xtwinops-16/reply",
	"kitty-graphics/query",
	"kitty-graphics/transmit",
	"kitty-graphics/error",
	"kitty-graphics-placeholders/query",
	"sm-8/form",
	"sm-8/set",
	"da1/reply",
	"decrqm/private",
	"decrqm/standard",
	"decrqss/sgr",
	"decrqss/rgb",
	"decrqss/unknown",
	"xtgettcap/known",
	"xtgettcap/unknown",
	"xtversion/reply",
];

export const ghosttyDriver: Driver = {
	name: ghosttyReplay.name,
	file: "libghostty",
	missing: ghosttyReplay.missing,
	how: "libghostty-vt, Ghostty's terminal core, as ghostty-web builds it to WebAssembly, through ghostty-web's terminal, paste and key handler, with no window. This is not the Ghostty app.",
	version: () => `ghostty-web ${packageVersion("ghostty-web")}`,
	unreachable: {
		...Object.fromEntries(
			GHOSTTY_UNANSWERED.map((id) => [
				id,
				"The WebAssembly build of libghostty-vt in ghostty-web answers only the cursor position report, so this question gets no reply here.",
			]),
		),
		"kitty-keyboard/shift-enter": "ghostty-web gives libghostty's key encoder only the cursor-key mode, not the keyboard flags.",
		"xtmodkeys/shift-enter": "ghostty-web gives libghostty's key encoder only the cursor-key mode, not modifyOtherKeys.",
	},
	async run(programs) {
		const results: unknown[][] = [];
		for (const {cols, rows, steps} of programs) {
			const instance = new WebAssembly.Instance(GHOSTTY_MODULE, {
				env: {log() {}},
			});
			const ghostty = new Ghostty(instance);
			const terminal =
				ghostty.createTerminal(cols, rows, {scrollbackLimit: 100});
			let sent = "";
			const drain = () => {
				let response: string | null;
				while ((response = terminal.readResponse()) !== null) {
					sent += response;
				}
			};
			const keys = new InputHandler(
				ghostty,
				NO_DOM as unknown as HTMLElement,
				(data) => (sent += data),
				() => {},
				undefined,
				undefined,
				(mode) => terminal.getMode(mode, false),
			);
			try {
				results.push(
					await eachRead(steps, (op) => {
						if ("write" in op || "raw" in op) {
							terminal.write("write" in op ? op.write : new Uint8Array(op.raw));
							drain();
						} else if ("paste" in op) {
							sent += ghosttyPaste(terminal, op.paste);
						} else if ("key" in op) {
							(keys as unknown as {handleKeyDown(event: unknown): void})
								.handleKeyDown({
									code: "Enter",
									key: "Enter",
									shiftKey: true,
									ctrlKey: false,
									altKey: false,
									metaKey: false,
									repeat: false,
									isComposing: false,
									preventDefault() {},
									stopPropagation() {},
									getModifierState: () => false,
								});
						}
					}, (op) => {
						switch (op.read) {
							case "replies": {
								const value = sent;
								sent = "";
								return value;
							}
							case "cell": {
								const cell = terminal.getLine(op.row)?.[op.col];
								return {
									fg: cell ? [cell.fg_r, cell.fg_g, cell.fg_b] : null,
									bg: cell ? [cell.bg_r, cell.bg_g, cell.bg_b] : null,
									overline: cannot(
										"ghostty-web's cells carry no overline flag",
									),
								};
							}
							case "cursor": {
								const cursor = terminal.getCursor();
								return {row: cursor.y, col: cursor.x};
							}
							case "line":
								return (terminal.getLine(op.row) ?? [])
									.map((cell) =>
										(cell.codepoint
											? String.fromCodePoint(cell.codepoint)
											: " "),
									)
									.join("")
									.trimEnd();
							case "screen":
								return terminal.isAlternateScreen() ? "alternate" : "main";
							case "title":
								return cannot(
									"libghostty-vt gives ghostty-web no title; ghostty-web reads it from the bytes with a pattern of its own",
								);
							case "cursorColor":
								return cannot(
									"ghostty-web's render state gives no cursor color",
								);
							case "clipboard":
								return cannot("ghostty-web has no clipboard callback");
							case "mode":
								return terminal.getMode(op.mode, false);
						}
					}),
				);
				const reads = steps.filter((step) => "read" in step) as Read[];
				const blocked = steps.find(
					(step) => "mouse" in step || "focus" in step,
				);
				if (blocked) {
					const what = "mouse" in blocked
						? "ghostty-web has no mouse encoder to feed an event to"
						: "ghostty-web sends no focus reports";
					results.at(-1)!.splice(
						0,
						reads.length,
						...reads.map(() => cannot(what)),
					);
				}
			} finally {
				keys.dispose();
				terminal.free();
			}
		}
		return results;
	},
};

const KITTY = process.env.TERMDOM_KITTY ?? "kitty";
const KITTY_SCRIPT = fileURLToPath(
	new URL("./conformance-kitty.py", import.meta.url),
);

export const kittyDriver: Driver = {
	name: kittyReplay.name,
	file: "kitty",
	missing: kittyReplay.missing,
	how: "kitty's screen model run by `kitty +launch` with no window, its window's own reply methods and key encoder, and the default options",
	version() {
		const run = spawnSync(KITTY, ["--version"], {encoding: "utf8"});
		return /kitty (\S+)/.exec(run.stdout)?.[1] ?? "unknown";
	},
	notes: {
		"sgr-53/decrqss": "kitty has no overline: its SGR handler has no case for 53.",
	},
	async run(programs) {
		const run = spawnSync(
			KITTY,
			["+launch", KITTY_SCRIPT],
			{
				input: JSON.stringify(programs),
				encoding: "utf8",
				maxBuffer: 64 * 1024 * 1024,
			},
		);
		if (run.status !== 0) {
			throw new Error(`kitty conformance failed: ${run.stderr}`);
		}
		return JSON.parse(run.stdout);
	},
};

const TMUX = process.env.TERMDOM_TMUX ?? "tmux";

// The pane runs each file named on its FIFO and then asks DSR 5, whose
// answer, `CSI 0 n`, says tmux has taken in everything before. Everything
// tmux sends the pane is kept in a file.
const PANE_SCRIPT =
	"stty raw -echo; exec 3<>\"$0\"; exec 4<&0; cat <&4 >\"$1\" & " +
	"while IFS= read -r f <&3; do cat \"$f\"; printf '\\033[5n'; done";

const MARKER = `${CSI}0n`;

const TMUX_CONFIG = [
	"set -g status off",
	"set -g window-size manual",
	"set -s extended-keys on",
	"set -s set-clipboard on",
	"set -s focus-events on",
].join("\n");

function tmuxMouse({
	button,
	action,
	col,
	row,
	shift,
	ctrl,
}: MouseEvent): string {
	let code = {
		left: 0,
		middle: 1,
		right: 2,
		none: 3,
		wheelUp: 64,
		wheelDown: 65,
	}[button];
	if (action === "move") {
		code += 32;
	}
	code += (shift ? 4 : 0) + (ctrl ? 16 : 0);
	return `${CSI}<${code};${col + 1};${row + 1}${action === "release" ? "m" : "M"}`;
}

// tmux 3.8's capture-pane writes an attribute numbered above 9 as its two
// digits with a colon, as it does the underline styles, so overline (53)
// comes out as 5:3.
function tmuxCells(
	line: string,
): Array<{fg: number[] | null; bg: number[] | null; overline: boolean}> {
	const cells = [];
	let fg: number[] | null = null;
	let bg: number[] | null = null;
	let overline = false;
	for (let index = 0; index < line.length;) {
		const sgr = /^\x1b\[([\d;:]*)m/.exec(line.slice(index));
		if (sgr) {
			const params = sgr[1] === "" ? ["0"] : sgr[1].split(";");
			for (let i = 0; i < params.length; i++) {
				const param = params[i];
				if (param === "0") {
					fg = bg = null;
					overline = false;
				} else if (
					(param === "38" || param === "48") && params[i + 1] === "2"
				) {
					const rgb = params.slice(i + 2, i + 5).map(Number);
					if (param === "38") {
						fg = rgb;
					} else {
						bg = rgb;
					}
					i += 4;
				} else if (param === "39") {
					fg = null;
				} else if (param === "49") {
					bg = null;
				} else if (param === "5:3" || param === "53") {
					overline = true;
				} else if (param === "55") {
					overline = false;
				}
			}
			index += sgr[0].length;
			continue;
		}
		const char = String.fromCodePoint(line.codePointAt(index)!);
		cells.push({fg, bg, overline});
		index += char.length;
	}
	return cells;
}

export const tmuxDriver: Driver = {
	name: tmuxReplay.name,
	file: "tmux",
	missing:
		tmuxReplay.missing ??
		(findSpawner() === null
			? "no pseudo-terminal to attach a client on"
			: null),
	how: "tmux on a private server, its status line off and extended-keys, set-clipboard and focus-events on, with a client on a pseudo-terminal attached only to carry mouse and focus events in",
	version() {
		const run = spawnSync(TMUX, ["-V"], {encoding: "utf8"});
		return /tmux (\S+)/.exec(run.stdout)?.[1] ?? "unknown";
	},
	unreachable: {
		"osc-11/query": "tmux answers with the outer terminal's background, and here there is no outer terminal.",
		"osc-11/set": "tmux answers with the outer terminal's background, and here there is no outer terminal.",
	},
	async run(programs) {
		const spawner = findSpawner();
		const results: unknown[][] = [];
		const env = {...process.env};
		delete env.TMUX;
		for (const {cols, rows, steps} of programs) {
			const directory = mkdtempSync(join(tmpdir(), "termdom-tested-"));
			const socket = join(directory, "socket");
			const config = join(directory, "tmux.conf");
			const fifo = join(directory, "fifo");
			const capture = join(directory, "capture");
			writeFileSync(config, TMUX_CONFIG);
			writeFileSync(capture, "");
			spawnSync("mkfifo", [fifo]);
			const tmux = (...args: string[]) => {
				const result = spawnSync(
					TMUX,
					["-S", socket, "-f", config, ...args],
					{encoding: "utf8", env},
				);
				if (result.status !== 0) {
					throw new Error(`tmux ${args[0]} failed: ${result.stderr}`);
				}
				return result.stdout.replace(/\n$/, "");
			};
			const display = (format: string) =>
				tmux("display-message", "-p", "-t", "t", format);
			let client: ReturnType<NonNullable<typeof spawner>> | null = null;
			let read = 0;
			let markers = 0;
			const captured = () => readFileSync(capture, "utf8");
			const until = async (what: string, condition: () => boolean) => {
				const deadline = Date.now() + 10000;
				while (!condition()) {
					if (Date.now() > deadline) {
						throw new Error(`tmux: timed out waiting for ${what}`);
					}
					await new Promise((resolve) => setTimeout(resolve, 5));
				}
			};
			let files = 0;
			const write = async (data: string | Uint8Array) => {
				const file = join(directory, `write-${files++}`);
				writeFileSync(file, data);
				writeFileSync(fifo, `${file}\n`);
				markers++;
				await until("the pane's writes", () =>
					captured().split(MARKER).length - 1 >= markers,
				);
			};
			const take = () => {
				const all = captured();
				const value = all.slice(read).split(MARKER).join("");
				read = all.length;
				return value;
			};
			const attach = async () => {
				if (client !== null) {
					return client;
				}
				if (spawner === null) {
					return null;
				}
				client = spawner(
					`exec env -u TMUX ${TMUX} -S '${socket}' -f '${config}' attach -t t`,
					{cols, rows, onData() {}, onExit() {}},
				);
				await until("the client", () =>
					tmux("list-clients").includes("attached"),
				);
				// Attaching tells the pane it has focus.
				await new Promise((resolve) => setTimeout(resolve, 200));
				await write("");
				take();
				return client;
			};
			const input = async (data: string) => {
				const attached = await attach();
				if (attached === null) {
					return false;
				}
				attached.write(data);
				await new Promise((resolve) => setTimeout(resolve, 150));
				await write("");
				return true;
			};
			let failed: string | null = null;
			tmux(
				"new-session",
				"-d",
				"-s",
				"t",
				"-x",
				`${cols}`,
				"-y",
				`${rows}`,
				"sh",
				"-c",
				PANE_SCRIPT,
				fifo,
				capture,
			);
			try {
				// Once the pane has answered, its terminal is raw, so a key
				// sent next is not translated by the pane's line discipline.
				await write("");
				results.push(
					await eachRead(steps, async (op) => {
						if ("write" in op) {
							await write(op.write);
						} else if ("raw" in op) {
							await write(new Uint8Array(op.raw));
						} else if ("paste" in op) {
							tmux("set-buffer", "-b", "paste", op.paste);
							tmux("paste-buffer", "-p", "-d", "-b", "paste", "-t", "t");
							await write("");
						} else if ("key" in op) {
							tmux("send-keys", "-t", "t", "S-Enter");
							await write("");
						} else if ("mouse" in op) {
							if (!(await input(tmuxMouse(op.mouse)))) {
								failed = "no pseudo-terminal here to attach a client on";
							}
						} else if (!(await input(op.focus ? `${CSI}I` : `${CSI}O`))) {
							failed = "no pseudo-terminal here to attach a client on";
						}
					}, (op) => {
						if (failed !== null) {
							return cannot(failed);
						}
						switch (op.read) {
							case "replies":
								return take();
							case "cell": {
								const line = tmux(
									"capture-pane",
									"-p",
									"-e",
									"-N",
									"-t",
									"t",
									"-S",
									`${op.row}`,
									"-E",
									`${op.row}`,
								);
								return tmuxCells(line)[op.col] ??
									{fg: null, bg: null, overline: false};
							}
							case "cursor": {
								const [col, row] = display("#{cursor_x}\t#{cursor_y}")
									.split("\t")
									.map(Number);
								return {row, col};
							}
							case "line":
								return tmux(
									"capture-pane",
									"-p",
									"-t",
									"t",
									"-S",
									`${op.row}`,
									"-E",
									`${op.row}`,
								).trimEnd();
							case "screen":
								return display("#{alternate_on}") === "1"
									? "alternate"
									: "main";
							case "title":
								return display("#{pane_title}");
							case "cursorColor":
								return display("#{cursor_colour}") || null;
							case "clipboard": {
								const result = spawnSync(
									TMUX,
									["-S", socket, "-f", config, "show-buffer"],
									{encoding: "utf8", env},
								);
								return result.status === 0 ? result.stdout : null;
							}
							case "mode": {
								const flag = {
									2004: "bracket_paste_flag",
									1002: "mouse_button_flag",
									1003: "mouse_all_flag",
								}[op.mode as 2004 | 1002 | 1003];
								return flag === undefined
									? cannot(`tmux has no format for mode ${op.mode}`)
									: display(`#{${flag}}`) === "1";
							}
						}
					}),
				);
			} finally {
				(client as {kill(): void} | null)?.kill();
				spawnSync(TMUX, ["-S", socket, "kill-server"], {env});
				rmSync(directory, {recursive: true, force: true});
			}
		}
		return results;
	},
};

export const DRIVERS: Driver[] = [
	xtermDriver,
	ghosttyDriver,
	kittyDriver,
	tmuxDriver,
];

export function testedURL(driver: Driver): URL {
	return new URL(`../terminals/tested/${driver.file}.json`, import.meta.url);
}

export async function testedFor(driver: Driver, date: string): Promise<Tested> {
	return {
		emulator: driver.name,
		version: driver.version(),
		how: driver.how,
		date,
		features: await runAll(driver),
	};
}
