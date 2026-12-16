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
	// What the person running it saw, by observation.
	observed?: Record<string, boolean>;
	// The lab's row that made it, and the questions it was asked.
	row?: string;
	asked?: string;
}
