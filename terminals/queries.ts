/**
 * What a terminal is asked for its report. Each answer is kept as the
 * terminal sent it. scripts/terminal-report.ts asks, and
 * terminals/matrix.ts reads the answers.
 */
export interface Query {
	id: string;
	name: string;
	bytes: string;
}

export const MODES = [1002, 1003, 1004, 1006, 1049, 2004, 2026, 2027];

export const QUERIES: Query[] = [
	{id: "da1", name: "Device attributes", bytes: "\x1b[c"},
	{id: "cpr", name: "Cursor position", bytes: "\x1b[6n"},
	{id: "da2", name: "Secondary device attributes", bytes: "\x1b[>c"},
	{id: "xtversion", name: "Name and version", bytes: "\x1b[>0q"},
	{id: "kittyKeyboard", name: "Kitty keyboard flags", bytes: "\x1b[?u"},
	{id: "background", name: "Background color", bytes: "\x1b]11;?\x1b\\"},
	{id: "cellSize", name: "Cell size in pixels", bytes: "\x1b[16t"},
	{
		id: "rgb",
		name: "The color just set",
		bytes: "\x1b[38;2;111;122;133m\x1bP$qm\x1b\\\x1b[39m",
	},
	{id: "tcapRGB", name: "Terminfo RGB", bytes: "\x1bP+q524742\x1b\\"},
	{
		id: "kittyGraphics",
		name: "Kitty graphics",
		bytes: "\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\",
	},
	// A feature query: a terminal that draws Unicode placeholders names
	// U=1 in its reply, one that knows feature queries but not
	// placeholders leaves it out, and one that knows neither answers as
	// to a plain a=q, with no e, or not at all.
	{
		id: "kittyPlaceholders",
		name: "Kitty graphics placeholders",
		bytes: "\x1b_Ga=q,i=32,e=T,U=1\x1b\\",
	},
	{
		id: "overline",
		name: "The overline just set",
		bytes: "\x1b[53m\x1bP$qm\x1b\\\x1b[55m",
	},
	{
		id: "cursorStyle",
		name: "The cursor style just set",
		bytes: "\x1b[4 q\x1bP$q q\x1b\\\x1b[0 q",
	},
	{id: "standardMode8", name: "Standard mode 8", bytes: "\x1b[8$p"},
	...MODES.map((mode) => ({
		id: `mode${mode}`,
		name: `Mode ${mode}`,
		bytes: `\x1b[?${mode}$p`,
	})),
];

/**
 * What no query settles, so a person watches for it. `does` is written,
 * and then either the person says whether they saw `see`, or they press
 * `press` and the bytes that arrive are held against `sent`.
 */
export interface Observation {
	id: string;
	name: string;
	does: string;
	undo: string;
	see?: string;
	press?: string;
	sent?: RegExp;
	// Said before it is tried, where trying costs the person something.
	warning?: string;
}

export const OBSERVATIONS: Observation[] = [
	{
		id: "title",
		name: "Window title",
		does: "\x1b[22;0t\x1b]2;TermDOM report\x1b\\",
		undo: "\x1b[23;0t",
		see: 'Does the window or tab title say "TermDOM report"?',
	},
	{
		id: "cursorColor",
		name: "Cursor color",
		does: "\x1b]12;#ff00ff\x1b\\",
		undo: "\x1b]112\x1b\\",
		see: "Is the cursor magenta?",
	},
	{
		id: "clipboard",
		name: "Clipboard",
		// "TermDOM report", in base64.
		does: "\x1b]52;c;VGVybURPTSByZXBvcnQ=\x07",
		undo: "",
		see: 'Paste somewhere else. Does it paste "TermDOM report"?',
		warning: "This replaces what you have copied.",
	},
	{
		id: "modifyOtherKeys",
		name: "modifyOtherKeys",
		does: "\x1b[>4;1m",
		undo: "\x1b[>4m",
		press: "Shift+Enter",
		sent: /\x1b\[27;2;13~/,
	},
];

/**
 * Text written at the first column of a row, with the cursor's position
 * asked for after it. The answer is how far the terminal moved for it,
 * which no query says. Escapes, not literals: most of these are
 * invisible in an editor.
 */
export interface Advance {
	id: string;
	name: string;
	text: string;
}

// The row an advance is written on, and the columns cleared around it.
export const ADVANCE_ROW = 5;

export const ADVANCES: Advance[] = [
	{id: "latin", name: "Two letters", text: "ab"},
	{
		id: "lineSeparator",
		name: "U+2028 between letters",
		text: "a b",
	},
	{
		id: "paragraphSeparator",
		name: "U+2029 between letters",
		text: "a b",
	},
	{
		id: "lineSeparatorAlone",
		name: "U+2028 alone",
		text: " ",
	},
	{
		id: "paragraphSeparatorAlone",
		name: "U+2029 alone",
		text: " ",
	},
	{id: "nextLine", name: "U+0085 between letters", text: "a\u0085b"},
	{id: "zwj", name: "U+200D between letters", text: "a‍b"},
	{id: "zwnj", name: "U+200C between letters", text: "a‌b"},
	{id: "cgj", name: "U+034F between letters", text: "a͏b"},
	{id: "softHyphen", name: "U+00AD between letters", text: "a­b"},
	{id: "zwsp", name: "U+200B between letters", text: "a​b"},
	{id: "wordJoiner", name: "U+2060 between letters", text: "a⁠b"},
	{id: "bom", name: "U+FEFF between letters", text: "a﻿b"},
	{id: "lrm", name: "U+200E between letters", text: "a‎b"},
	{id: "rlo", name: "U+202E, a letter, U+202C", text: "a‮b‬"},
	{id: "lri", name: "U+2066, a letter, U+2069", text: "a⁦b⁩"},
	{id: "tag", name: "U+E0041 between letters", text: "a\u{E0041}b"},
	{id: "sinhalaLetter", name: "Sinhala sha", text: "ශ"},
	{id: "sinhalaJoined", name: "Sinhala sri, with U+200D", text: "ශ්‍රී"},
	{id: "sinhalaBare", name: "Sinhala sri, without U+200D", text: "ශ්රී"},
	{id: "devanagariLetter", name: "Devanagari ka", text: "क"},
	{
		id: "devanagariJoined",
		name: "Devanagari ka, virama, U+200D, ssa",
		text: "क्‍ष",
	},
	{
		id: "devanagariUnjoined",
		name: "Devanagari ka, virama, U+200C, ssa",
		text: "क्‌ष",
	},
	{id: "devanagariBare", name: "Devanagari ka, virama, ssa", text: "क्ष"},
	{id: "malayalamJoined", name: "Malayalam na, virama, U+200D", text: "ന്‍"},
	{id: "malayalamBare", name: "Malayalam na, virama", text: "ന്"},
	{id: "bengaliJoined", name: "Bengali ra, U+200D, virama, ya", text: "র‍্য"},
	{id: "bengaliBare", name: "Bengali ra, virama, ya", text: "র্য"},
	{id: "persianUnjoined", name: "Persian mi, U+200C, khaham", text: "می‌خواهم"},
	{id: "persianBare", name: "Persian mi, khaham", text: "میخواهم"},
	{id: "khmerInherent", name: "Khmer ka, U+17B4, kha", text: "ក឴ខ"},
	{id: "khmerBare", name: "Khmer ka, kha", text: "កខ"},
	{
		id: "emojiFamily",
		name: "Man, U+200D, woman, U+200D, girl",
		text: "\u{1F468}‍\u{1F469}‍\u{1F467}",
	},
	{
		id: "emojiProfession",
		name: "Woman, U+200D, laptop",
		text: "\u{1F469}‍\u{1F4BB}",
	},
	{id: "blackFlag", name: "Black flag", text: "\u{1F3F4}"},
	{
		id: "tagFlag",
		name: "Black flag and the tags for England",
		text: "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}",
	},
];

/** What writes one advance and asks where the cursor went. */
export function advanceBytes(advance: Advance): string {
	const clear = `\x1b[${ADVANCE_ROW};1H\x1b[J`;
	return `${clear}${advance.text}\x1b[6n${clear}`;
}

// What is drawn for a picture of how a terminal shapes: each joined
// cluster beside the same letters without the joiner.
export const SPECIMEN = [
	"TermDOM specimen",
	"",
	...ADVANCES.filter((advance) =>
		/^(sinhala|devanagari|malayalam|bengali|persian)/.test(advance.id),
	).map((advance) => `${advance.id.padEnd(20)} ${advance.text}`),
].join("\r\n");

/**
 * What autowrap (DECAWM, mode 7) does at the right edge. Each is written
 * with the screen's size known, and the terminal's replies are kept as
 * they came: mode reports (`CSI ? 7 ; Ps $ y`) and cursor positions.
 * Each leaves autowrap set.
 */
export interface Wrap {
	id: string;
	name: string;
	// Asked on the main screen, as it switches screens itself.
	main?: boolean;
	bytes(rows: number, cols: number): string;
}

const WRAP_ROW = 5;
const OFF = "\x1b[?7l";
const ON = "\x1b[?7h";
const CPR = "\x1b[6n";

// The mode as the terminal reports it, then as it acts: two letters from
// the last column end on the next row only where autowrap is set.
function wrapState(cols: number): string {
	return (
		`\x1b[?7$p\x1b[${WRAP_ROW};${cols}Hab${CPR}` +
		`\x1b[${WRAP_ROW + 1};1H \x1b[${WRAP_ROW};${cols}H \x1b[${WRAP_ROW};1H`
	);
}

function clearRows(from: number, count: number): string {
	let bytes = "";
	for (let row = from; row < from + count; row++) {
		bytes += `\x1b[${row};1H\x1b[2K`;
	}
	return bytes;
}

const over = (cols: number) => "x".repeat(cols + 10);

export const WRAPS: Wrap[] = [
	{id: "size", name: "The screen's size", bytes: () => `\x1b[999;999H${CPR}`},
	{id: "found", name: "Autowrap as found", bytes: (_, cols) => wrapState(cols)},
	{
		id: "reset",
		name: "Autowrap after CSI ? 7 l",
		bytes: (_, cols) => `${OFF}${wrapState(cols)}${ON}`,
	},
	{
		id: "set",
		name: "Autowrap after CSI ? 7 h",
		bytes: (_, cols) => `${ON}${wrapState(cols)}`,
	},
	{
		id: "overLastRowOff",
		name: "A line ten columns too long on the last row, autowrap off",
		bytes: (rows, cols) =>
			`${OFF}\x1b[${rows};1H${over(cols)}${CPR}${ON}\x1b[${rows};1H\x1b[2K`,
	},
	{
		id: "overLastRowOn",
		name: "A line ten columns too long on the last row, autowrap on",
		bytes: (rows, cols) =>
			`${ON}\x1b[${rows};1H${over(cols)}${CPR}` + clearRows(rows - 1, 2),
	},
	{
		id: "overRowOff",
		name: "A line ten columns too long, autowrap off",
		bytes: (_, cols) =>
			`${OFF}\x1b[${WRAP_ROW};1H${over(cols)}${CPR}${ON}` +
			clearRows(WRAP_ROW, 2),
	},
	{
		id: "wideAtEdgeOff",
		name: "U+4E00 with one column left, then a letter, autowrap off",
		bytes: (_, cols) =>
			`${OFF}\x1b[${WRAP_ROW};${cols}H\u4e00${CPR}z${CPR}${ON}` +
			clearRows(WRAP_ROW, 2),
	},
	{
		id: "wideAtEdgeOn",
		name: "U+4E00 with one column left, autowrap on",
		bytes: (_, cols) =>
			`${ON}\x1b[${WRAP_ROW};${cols}H\u4e00${CPR}` + clearRows(WRAP_ROW, 2),
	},
	{
		id: "emojiAtEdgeOff",
		name: "U+1F600 with one column left, then a letter, autowrap off",
		bytes: (_, cols) =>
			`${OFF}\x1b[${WRAP_ROW};${cols}H\u{1F600}${CPR}z${CPR}${ON}` +
			clearRows(WRAP_ROW, 2),
	},
	{
		id: "wideOverEdgeOff",
		name: "A letter and U+4E00 with two columns left, then U+4E00, autowrap off",
		bytes: (_, cols) =>
			`${OFF}\x1b[${WRAP_ROW};${cols - 1}Hx${CPR}\u4e00${CPR}\u4e00${CPR}${ON}` +
			clearRows(WRAP_ROW, 2),
	},
	{
		id: "fullRowThenLineOff",
		name: "A full row, CR LF and two letters, autowrap off",
		bytes: (_, cols) =>
			`${OFF}\x1b[${WRAP_ROW};1H${"x".repeat(cols)}${CPR}\r\nab${CPR}${ON}` +
			clearRows(WRAP_ROW, 3),
	},
	{
		id: "fullRowThenLineOn",
		name: "A full row, CR LF and two letters, autowrap on",
		bytes: (_, cols) =>
			`${ON}\x1b[${WRAP_ROW};1H${"x".repeat(cols)}${CPR}\r\nab${CPR}` +
			clearRows(WRAP_ROW, 3),
	},
	{
		id: "fullRowThenBackOff",
		name: "A full row, then a cursor move and a letter, autowrap off",
		bytes: (_, cols) =>
			`${OFF}\x1b[${WRAP_ROW};1H${"x".repeat(cols)}\x1b[${WRAP_ROW + 1};3Hy${CPR}${ON}` +
			clearRows(WRAP_ROW, 3),
	},
	{
		id: "restoredCursorAfterOff",
		name: "Autowrap after DECSC, CSI ? 7 l, DECRC",
		bytes: (_, cols) => `${ON}\x1b7${OFF}\x1b8${wrapState(cols)}${ON}`,
	},
	{
		id: "restoredCursorAfterOn",
		name: "Autowrap after CSI ? 7 l, DECSC, CSI ? 7 h, DECRC",
		bytes: (_, cols) => `${OFF}\x1b7${ON}\x1b8${wrapState(cols)}${ON}`,
	},
	{
		id: "alternateKeeps",
		name: "Autowrap in the alternate screen after CSI ? 7 l before it, and after leaving",
		main: true,
		bytes: (_, cols) =>
			`${OFF}\x1b[?1049h${wrapState(cols)}\x1b[?1049l${wrapState(cols)}${ON}`,
	},
	{
		id: "alternateOff",
		name: "Autowrap in the alternate screen after CSI ? 7 l there, and after leaving",
		main: true,
		bytes: (_, cols) =>
			`${ON}\x1b[?1049h${OFF}${wrapState(cols)}\x1b[?1049l${wrapState(cols)}${ON}`,
	},
	{
		id: "alternateOn",
		name: "Autowrap after CSI ? 7 l, the alternate screen, CSI ? 7 h there, and leaving",
		main: true,
		bytes: (_, cols) =>
			`${OFF}\x1b[?1049h${ON}\x1b[?1049l${wrapState(cols)}${ON}`,
	},
];

/** The size a `size` reply gives, or 24 by 80 where there is none. */
export function wrapSize(reply: string): [rows: number, cols: number] {
	const match = /\x1b\[(\d+);(\d+)R/.exec(reply);
	return match === null ? [24, 80] : [Number(match[1]), Number(match[2])];
}

// A picture of the edge with autowrap off, for what no reply says: which
// character the last column keeps.
export function wrapSpecimen(rows: number, cols: number): string {
	const digits = "1234567890".repeat(cols).slice(0, cols - 1);
	return (
		`\x1b[2J\x1b[HTermDOM autowrap specimen${OFF}` +
		`\x1b[3;1Hlong  ${digits.slice(6)}ABCDEFGHIJK` +
		`\x1b[5;1Hwide at the last column\x1b[5;${cols - 3}H<<<\u4e00` +
		`\x1b[7;1Htwo wide at the last two\x1b[7;${cols - 3}H<<\u4e00\u4e8c` +
		`\x1b[9;1Hemoji at the last column\x1b[9;${cols - 3}H<<<\u{1F600}` +
		`\x1b[${rows};1Hlast  ${digits.slice(6)}ABCDEFGHIJK` +
		"\x1b[11;1H"
	);
}

export interface Report {
	terminal: string;
	version: string;
	how: string;
	date: string;
	answers: Record<string, string>;
	// What the person running it saw, by observation.
	observed?: Record<string, boolean>;
	// Where the cursor was after each of ADVANCES, as the terminal said
	// it, and the same with mode 2027 set.
	advances?: Record<string, string>;
	advancesClustered?: Record<string, string>;
	// The replies to each of WRAPS.
	wraps?: Record<string, string>;
	// The lab's row that made it, and the questions it was asked.
	row?: string;
	asked?: string;
}
