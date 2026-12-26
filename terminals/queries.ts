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
	// What settles it where no feature query is answered, and what
	// TermDOM asks: a transparent pixel placed for placeholders, three
	// cells wide, between two cursor reports. A terminal that draws
	// placeholders answers OK and leaves the cursor. One that does not
	// know U=1 places the image at the cursor and moves past it, or
	// refuses the placement. The image is freed and the cursor put back.
	{
		id: "kittyVirtualPlacement",
		name: "Kitty graphics virtual placement",
		bytes:
			"\x1b7\r\x1b[6n" +
			"\x1b_Gi=16777214,a=t,f=32,s=1,v=1,q=2;AAAAAA==\x1b\\" +
			"\x1b_Gi=16777214,a=p,U=1,c=3,r=1\x1b\\" +
			"\x1b[6n\x1b_Ga=d,d=I,i=16777214,q=2\x1b\\\x1b8",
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
 * Text that terminals give different widths, one case of each kind, and
 * an ideograph that every terminal should draw in two cells.
 */
export interface WidthCase {
	id: string;
	name: string;
	text: string;
}

export const WIDTH_CASES: WidthCase[] = [
	{id: "ideograph", name: "CJK ideograph", text: "\u6f22"},
	{id: "emoji", name: "Emoji", text: "\u26c5"},
	{id: "newEmoji", name: "Emoji from Unicode 16", text: "\u{1fae9}"},
	{id: "emojiStyle", name: "Symbol with U+FE0F", text: "\u2600\ufe0f"},
	{id: "textStyle", name: "Emoji with U+FE0E", text: "\u26c5\ufe0e"},
	{id: "keycap", name: "Keycap", text: "1\ufe0f\u20e3"},
	{id: "skinTone", name: "Emoji with a skin tone", text: "\u{1f44d}\u{1f3fd}"},
	{
		id: "family",
		name: "Emoji joined with U+200D",
		text: "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}",
	},
	{id: "flag", name: "Flag", text: "\u{1f1fa}\u{1f1f8}"},
	{id: "halfFlag", name: "Half of a flag", text: "\u{1f1fa}"},
	{
		id: "tagFlag",
		name: "Flag of England, spelled with tags",
		text:
			"\u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}",
	},
	{id: "accented", name: "Precomposed accent", text: "\u00e9"},
	{id: "combining", name: "Combining accent", text: "e\u0301"},
	{id: "mathSymbol", name: "Math symbol", text: "\u221a"},
	{id: "boxDrawing", name: "Box drawing", text: "\u2500"},
	{id: "circled", name: "Circled digit", text: "\u2460"},
	{id: "powerline", name: "Powerline glyph", text: "\ue0b0"},
	{id: "jamo", name: "Hangul from jamo", text: "\u1112\u1161\u11ab"},
	{id: "halfwidthKana", name: "Halfwidth kana, voiced", text: "\uff76\uff9e"},
	{
		id: "devanagari",
		name: "Devanagari conjunct",
		text: "\u0915\u094d\u0937\u093f",
	},
	{id: "thai", name: "Thai with SARA AM", text: "\u0e01\u0e33"},
	{id: "arabic", name: "Arabic lam and alef", text: "\u0644\u0627"},
	{id: "longDash", name: "Three-em dash", text: "\u2e3b"},
	{id: "softHyphen", name: "Soft hyphen", text: "\u00ad"},
	{id: "zeroWidthSpace", name: "Zero width space", text: "\u200b"},
];

/**
 * Writes each case at the start of a row and asks where the cursor is
 * after it, then clears the row.
 */
export const WIDTH_BYTES = `${WIDTH_CASES.map(({text}) => `\r\x1b[K${text}\x1b[6n`).join("")}\r\x1b[K`;

/** The cells the cursor moved for each case, or undefined for lost replies. */
export function readWidths(reply: string): Record<string, number> | undefined {
	const columns = [...reply.matchAll(/\x1b\[\d+;(\d+)R/g)];
	if (columns.length !== WIDTH_CASES.length) {
		return undefined;
	}
	return Object.fromEntries(
		WIDTH_CASES.map(({id}, index) => [id, Number(columns[index][1]) - 1]),
	);
}

/** Whether a terminal knows mode 2027 and starts with it off. */
export function startsUnclustered(answers: Record<string, string>): boolean {
	return (answers.mode2027 ?? "").includes(";2$y");
}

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

export interface Report {
	terminal: string;
	version: string;
	how: string;
	date: string;
	answers: Record<string, string>;
	// The cells each of WIDTH_CASES takes, as the terminal starts, and with
	// mode 2027 on where it starts with it off.
	widths?: Record<string, number>;
	clusterWidths?: Record<string, number>;
	// What the person running it saw, by observation.
	observed?: Record<string, boolean>;
	// The lab's row that made it, and the questions it was asked.
	row?: string;
	asked?: string;
}
