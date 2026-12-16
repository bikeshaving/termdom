/**
 * The terminal features TermDOM uses: what each is on the web, the sequence
 * behind it, the document that defines it, and how a report answers for it.
 */
export type Detect =
	// A private mode, or one of the standard's.
	{mode: number; standard?: true} |
	{answers: string} |
	{answerHas: [query: string, text: string]} |
	// Kitty's Unicode placeholders: named in the feature query's answer,
	// or a virtual placement answered OK with the cursor left in place.
	{placeholders: true} |
	{rgb: true} |
	// Set, then asked back. A terminal that does not say it back may
	// still have it, so that settles nothing.
	{kept: [query: string, text: string]} |
	// A person watched for it. See OBSERVATIONS in queries.ts.
	{observed: string};

/** A sequence and what it means. */
export type Form = [sequence: string, meaning: string];

export type Group = "Input" | "Output" | "Queries";

export const GROUPS: Group[] = ["Input", "Output", "Queries"];

export interface Feature {
	// The page's address, which outlives its name: the sequence's own
	// mnemonic or number.
	slug: string;
	name: string;
	group: Group;
	sequence: string;
	definedBy: string;
	reference: [label: string, url: string];
	does: string;
	// Every form of the sequence a program sends.
	syntax: Form[];
	// What the terminal sends, in reply or once the feature is on.
	sends?: Form[];
	// A shell line that shows it.
	example?: string;
	// Names of features to read with this one.
	related?: string[];
	// The web API TermDOM implements with it, and what a page gets without it.
	web?: [api: string, without: string];
	// How a report says whether a terminal has it.
	detect?: Detect;
}

const XTERM = "https://invisible-island.net/xterm/ctlseqs/ctlseqs.html";
const xterm = (section: string, anchor: string): [string, string] => [
	`XTerm Control Sequences, "${section}"`,
	`${XTERM}#${anchor}`,
];
const CSI = xterm(
	"Functions using CSI",
	"h3-Functions-using-CSI-_-ordered-by-the-final-character_s_",
);
const OSC = xterm("Operating System Commands", "h3-Operating-System-Commands");
const DCS = xterm("Device-Control functions", "h3-Device-Control-functions");

function mode(number: number, on: string, off: string): Form[] {
	return [
		[`CSI ? ${number} h`, on],
		[`CSI ? ${number} l`, off],
		[
			`CSI ? ${number} $ p`,
			`Ask for the mode's state. The answer is \`CSI ? ${number} ; Ps $ y\`, where \`Ps\` is 1 for on, 2 for off and 0 for a mode the terminal does not know.`,
		],
	];
}

const MOUSE_REPORTS: Form[] = [
	[
		"CSI < b ; x ; y M",
		"With mode 1006 on, a press, or motion. `b` is the button: 0 left, 1 middle, 2 right, 64 and 65 the wheel, plus 4 for Shift, 8 for Alt, 16 for Ctrl and 32 for motion. `x` and `y` count cells from 1.",
	],
	["CSI < b ; x ; y m", "A release"],
];

const r = String.raw;

export const FEATURES: Feature[] = [
	{
		slug: "decset-2004",
		name: "Bracketed paste",
		group: "Input",
		sequence: "CSI ? 2004 h",
		definedBy: "xterm",
		reference: xterm("Bracketed Paste Mode", "h2-Bracketed-Paste-Mode"),
		does: "The terminal wraps pasted text in `CSI 200 ~` and `CSI 201 ~`, so a program can tell a paste from typing.",
		syntax: mode(2004, "Wrap pastes", "Send pastes as typing"),
		sends: [["CSI 200 ~", "Before the pasted text"], ["CSI 201 ~", "After it"]],
		example: r`printf '\033[?2004h'; cat -v   # paste, then Ctrl+C
printf '\033[?2004l'`,
		related: ["Clipboard", "Mode queries"],
		web: ["`paste`", "Pasted text arrives as typing"],
		detect: {mode: 2004},
	},
	{
		slug: "decset-1002",
		name: "Mouse tracking",
		group: "Input",
		sequence: "CSI ? 1002 h",
		definedBy: "xterm",
		reference: xterm("Button-event tracking", "h3-Button-event-tracking"),
		does: "The terminal reports presses, releases, the wheel, and motion while a button is down.",
		syntax: mode(1002, "Report buttons, and motion while one is down", "Stop"),
		sends: MOUSE_REPORTS,
		example: r`printf '\033[?1002h\033[?1006h'; cat -v   # click, then Ctrl+C
printf '\033[?1002l\033[?1006l'`,
		related: ["SGR mouse coordinates", "Mouse motion"],
		web: ["`mousedown`, `mouseup`, `click`, `wheel`", "No mouse events"],
		detect: {mode: 1002},
	},
	{
		slug: "decset-1003",
		name: "Mouse motion",
		group: "Input",
		sequence: "CSI ? 1003 h",
		definedBy: "xterm",
		reference: xterm("Any-event tracking", "h3-Any-event-tracking"),
		does: "The terminal reports every move of the pointer. TermDOM asks for it only while a `:hover` rule or a hover listener exists.",
		syntax: mode(1003, "Report all motion", "Stop"),
		sends: [
			...MOUSE_REPORTS,
			["CSI < 35 ; x ; y M", "Motion with no button down"],
		],
		example: r`printf '\033[?1003h\033[?1006h'; cat -v   # move, then Ctrl+C
printf '\033[?1003l\033[?1006l'`,
		related: ["Mouse tracking", "SGR mouse coordinates"],
		web: ["`mousemove`, `:hover`", "Hover never applies"],
		detect: {mode: 1003},
	},
	{
		slug: "decset-1006",
		name: "SGR mouse coordinates",
		group: "Input",
		sequence: "CSI ? 1006 h",
		definedBy: "xterm",
		reference: xterm("Extended coordinates", "h3-Extended-coordinates"),
		does: "Mouse reports carry their column and row as decimal numbers, so they work past column 223.",
		syntax: mode(
			1006,
			"Send mouse reports as decimal numbers",
			"Send them as three bytes after `CSI M`, each the value plus 32",
		),
		sends: MOUSE_REPORTS,
		related: ["Mouse tracking", "Mouse motion"],
		detect: {mode: 1006},
	},
	{
		slug: "decset-1004",
		name: "Focus reports",
		group: "Input",
		sequence: "CSI ? 1004 h",
		definedBy: "xterm",
		reference: xterm("FocusIn/FocusOut", "h3-FocusIn_FocusOut"),
		does: "The terminal sends `CSI I` when its window gains focus and `CSI O` when it loses it.",
		syntax: mode(1004, "Report focus", "Stop"),
		sends: [
			["CSI I", "The window gained focus"],
			["CSI O", "The window lost focus"],
		],
		example: r`printf '\033[?1004h'; cat -v   # switch windows, then Ctrl+C
printf '\033[?1004l'`,
		web: ["Window `focus` and `blur`", "The events never fire"],
		detect: {mode: 1004},
	},
	{
		slug: "decset-1049",
		name: "Alternate screen",
		group: "Output",
		sequence: "CSI ? 1049 h",
		definedBy: "xterm",
		reference: xterm(
			"The Alternate Screen Buffer",
			"h2-The-Alternate-Screen-Buffer",
		),
		does: "A second screen with no scrollback. Leaving it brings back what the shell had drawn.",
		syntax: mode(
			1049,
			"Save the cursor, switch to the alternate screen and clear it",
			"Switch back and restore the cursor",
		),
		example: r`printf '\033[?1049hon the alternate screen'; sleep 2; printf '\033[?1049l'`,
		web: ["The Fullscreen API", ""],
		detect: {mode: 1049},
	},
	{
		slug: "decset-2026",
		name: "Synchronized output",
		group: "Output",
		sequence: "CSI ? 2026 h",
		definedBy: "Contour",
		reference: [
			"Synchronized Output",
			"https://github.com/contour-terminal/vt-extensions/blob/master/synchronized-output.md",
		],
		does: "The terminal goes on reading what it is sent but keeps showing the last frame until `CSI ? 2026 l`, then shows the result at once. TermDOM wraps each frame in the pair.",
		syntax: mode(2026, "Stop updating the screen", "Update it"),
		sends: [
			[
				"CSI ? 2026 ; Ps $ y",
				"The answer to the question. `Ps` is 1 while holding, 2 while not, and 0 from a terminal that does not know the mode.",
			],
		],
		example: r`printf '\033[?2026h'; printf 'drawn '; sleep 1; printf 'at once\n\033[?2026l'`,
		related: ["Mode queries"],
		detect: {mode: 2026},
	},
	{
		slug: "decset-2027",
		name: "Grapheme clustering",
		group: "Output",
		sequence: "CSI ? 2027 h",
		definedBy: "Contour",
		reference: [
			"Terminal Unicode Core",
			"https://github.com/contour-terminal/terminal-unicode-core/blob/master/spec/terminal-unicode-core.tex",
		],
		does: "The terminal measures text by grapheme cluster, so it and TermDOM agree on how wide an emoji sequence is.",
		syntax: mode(
			2027,
			"Measure text by grapheme cluster",
			"Go back to the terminal's own measure, which the specification leaves undefined",
		),
		related: ["Mode queries"],
		detect: {mode: 2027},
	},
	{
		slug: "kitty-keyboard",
		name: "Kitty keyboard protocol",
		group: "Input",
		sequence: "CSI ? u",
		definedBy: "kitty",
		reference: [
			"Comprehensive keyboard handling in terminals",
			"https://sw.kovidgoyal.net/kitty/keyboard-protocol/#progressive-enhancement",
		],
		does: "Keys arrive with their modifiers spelled out, so keys that plain terminals send as the same bytes can be told apart.",
		syntax: [
			["CSI ? u", "Ask for the flags now set"],
			["CSI > flags u", "Push flags, turning the protocol on"],
			[
				"CSI < u",
				"Pop one entry, bringing back the flags from before. `CSI < n u` pops `n`.",
			],
			["CSI = flags ; mode u", "Set the flags in place"],
		],
		sends: [
			["CSI ? flags u", "The answer to the question"],
			[
				"CSI code ; modifiers u",
				"A key. `code` is the code point of the key unshifted, so Shift+A is 97, or a Private Use number for a key with no character. `modifiers` is 1 plus 1 for Shift, 2 for Alt, 4 for Ctrl and 8 for Super.",
			],
			[
				"CSI code ; modifiers : event u",
				"A key with its event, when flag 2 is set: 1 a press, 2 a repeat, 3 a release",
			],
		],
		// Ctrl+C is a key like any other once this is on, so it would not
		// stop cat.
		example: r`printf '\033[>1u'; head -n 1 | cat -v; printf '\033[<u'   # press Shift+Enter, then Enter`,
		related: ["modifyOtherKeys"],
		web: [
			"`Shift+Enter`, `Ctrl+Shift+letter` and `Escape` as keys of their own",
			"They arrive as Enter, the plain letter, and a prefix, unless the terminal has modifyOtherKeys",
		],
		detect: {answers: "kittyKeyboard"},
	},
	{
		slug: "xtmodkeys",
		name: "modifyOtherKeys",
		group: "Input",
		sequence: "CSI > 4 ; 1 m",
		definedBy: "xterm",
		reference: [
			"xterm(1), modifyOtherKeys",
			"https://invisible-island.net/xterm/manpage/xterm.html#VT100-Widget-Resources:modifyOtherKeys",
		],
		does: "xterm's older way to send modified keys as distinct sequences. TermDOM uses it in xterm and tmux.",
		syntax: [
			[
				"CSI > 4 ; 1 m",
				"Send modified keys as below, but for those that already make a character, such as Ctrl+C, Shift+A and Tab",
			],
			["CSI > 4 ; 2 m", "Send those too"],
			["CSI > 4 ; 0 m", "Stop"],
			["CSI > 4 m", "Put it back as the terminal started"],
		],
		sends: [
			[
				"CSI 27 ; modifiers ; code ~",
				"A key. `code` is its character's number, and `modifiers` is 1 plus 1 for Shift, 2 for Alt and 4 for Ctrl. Shift+Enter is `CSI 27 ; 2 ; 13 ~`.",
			],
		],
		example: r`printf '\033[>4;1m'; cat -v   # press Shift+Enter, then Ctrl+C
printf '\033[>4m'`,
		related: ["Kitty keyboard protocol"],
		detect: {observed: "modifyOtherKeys"},
	},
	{
		slug: "osc-11",
		name: "Background color query",
		group: "Queries",
		sequence: "OSC 11 ; ? ST",
		definedBy: "xterm",
		reference: OSC,
		does: "The terminal answers with its background color.",
		syntax: [
			["OSC 11 ; ? ST", "Ask for the background color"],
			["OSC 11 ; color ST", "Set it"],
			["OSC 111 ST", "Put it back"],
		],
		sends: [
			[
				"OSC 11 ; rgb:rrrr/gggg/bbbb ST",
				"The color, each part in hexadecimal, most often four digits",
			],
		],
		example: r`printf '\033]11;?\033\\'; cat -v   # Ctrl+C to stop`,
		related: ["Cursor color"],
		web: ["`prefers-color-scheme`", "Light is assumed"],
		detect: {answers: "background"},
	},
	{
		slug: "osc-52",
		name: "Clipboard",
		group: "Output",
		sequence: "OSC 52 ; c ; … BEL",
		definedBy: "xterm",
		reference: OSC,
		does: "Sets the system clipboard to base64 text, over the terminal's own connection, so it works over SSH. A query form reads it, which most terminals refuse.",
		syntax: [
			["OSC 52 ; c ; base64 BEL", "Set the clipboard to the text encoded"],
			["OSC 52 ; c ; ? BEL", "Ask for the clipboard"],
			[
				"OSC 52 ; p ; base64 BEL",
				"Set the primary selection, where there is one",
			],
		],
		sends: [
			[
				"OSC 52 ; c ; base64 BEL",
				"The clipboard, from a terminal that allows it to be read",
			],
		],
		example: r`printf '\033]52;c;%s\a' "$(printf 'hello' | base64)"`,
		related: ["Bracketed paste"],
		web: [
			"`navigator.clipboard.writeText()` and `readText()`",
			"Nothing is copied, and `readText()` rejects",
		],
		detect: {observed: "clipboard"},
	},
	{
		slug: "osc-2",
		name: "Window title",
		group: "Output",
		sequence: "OSC 2 ; … ST",
		definedBy: "xterm",
		reference: OSC,
		does: "Sets the window's title. `CSI 22 ; 0 t` saves the old one and `CSI 23 ; 0 t` brings it back.",
		syntax: [
			["OSC 2 ; text ST", "Set the window's title"],
			["OSC 0 ; text ST", "Set the title and the icon's name"],
			["CSI 22 ; 0 t", "Push the title and the icon's name onto a stack"],
			["CSI 23 ; 0 t", "Pop them"],
		],
		example: r`printf '\033]2;Hello from printf\a'`,
		web: ["`document.title`", "The title stays as it was"],
		detect: {observed: "title"},
	},
	{
		slug: "osc-12",
		name: "Cursor color",
		group: "Output",
		sequence: "OSC 12 ; … ST",
		definedBy: "xterm",
		reference: OSC,
		does: "Sets the color of the text cursor.",
		syntax: [
			["OSC 12 ; color ST", "Set the cursor's color, as `#rrggbb` or a name"],
			["OSC 12 ; ? ST", "Ask for it"],
			["OSC 112 ST", "Put it back"],
		],
		sends: [["OSC 12 ; rgb:rrrr/gggg/bbbb ST", "The cursor's color"]],
		example: r`printf '\033]12;#ff5fff\a'; sleep 2; printf '\033]112\a'`,
		related: ["Background color query"],
		web: ["`caret-color`", "The cursor keeps the terminal's color"],
		detect: {observed: "cursorColor"},
	},
	{
		slug: "decscusr",
		name: "Cursor style",
		group: "Output",
		sequence: "CSI Ps SP q",
		definedBy: "DEC, xterm",
		reference: CSI,
		does: "Sets the shape of the text cursor, and whether it blinks.",
		syntax: [
			["CSI 0 SP q", "The terminal's own style"],
			["CSI 1 SP q", "A blinking block"],
			["CSI 2 SP q", "A steady block"],
			["CSI 3 SP q", "A blinking underline"],
			["CSI 4 SP q", "A steady underline"],
			["CSI 5 SP q", "A blinking bar, which xterm added to DEC's four"],
			["CSI 6 SP q", "A steady bar, also xterm's"],
		],
		example: r`printf '\033[5 q'; sleep 2; printf '\033[0 q'`,
		related: ["Cursor color", "Setting queries"],
		web: [
			"`caret-shape` and `caret-animation`",
			"The cursor keeps the terminal's style",
		],
		detect: {kept: ["cursorStyle", "4 q"]},
	},
	{
		slug: "sgr-38-2",
		name: "Direct color",
		group: "Output",
		sequence: "CSI 38 ; 2 ; r ; g ; b m",
		definedBy: "ITU T.416, xterm",
		reference: CSI,
		does: "A foreground or background given as red, green and blue, not as an index into a palette.",
		syntax: [
			["CSI 38 ; 2 ; r ; g ; b m", "Foreground, each part from 0 to 255"],
			["CSI 48 ; 2 ; r ; g ; b m", "Background"],
			["CSI 38 : 2 : : r : g : b m", "Foreground, as ITU T.416 writes it"],
			["CSI 39 m", "The default foreground"],
			["CSI 49 m", "The default background"],
		],
		example: r`printf '\033[38;2;255;100;0mdirect color\033[0m\n'`,
		related: ["Setting queries", "Terminfo queries"],
		web: ["24-bit `color`", "The nearest of 256 colors"],
		detect: {rgb: true},
	},
	{
		slug: "sgr-53",
		name: "Overline",
		group: "Output",
		sequence: "CSI 53 m",
		definedBy: "ECMA-48",
		reference: [
			"ECMA-48, section 8.3.117",
			"https://ecma-international.org/wp-content/uploads/ECMA-48_5th_edition_june_1991.pdf",
		],
		does: "A line over the text.",
		syntax: [["CSI 53 m", "Overline on"], ["CSI 55 m", "Overline off"]],
		example: r`printf '\033[53moverlined\033[55m\n'`,
		related: ["Setting queries"],
		web: ["`text-decoration: overline`", ""],
		detect: {kept: ["overline", "53"]},
	},
	{
		slug: "xtwinops-16",
		name: "Cell size in pixels",
		group: "Queries",
		sequence: "CSI 16 t",
		definedBy: "xterm",
		reference: CSI,
		does: "The terminal answers with the height and width of one cell in pixels, which sizes images, canvases and gradient angles.",
		syntax: [["CSI 16 t", "Ask for the size of a cell"]],
		sends: [
			[
				"CSI 6 ; height ; width t",
				"The cell, height first, in pixels. xterm and kitty count the screen's own pixels, and iTerm2 counts points, rounded to whole numbers.",
			],
		],
		example: r`printf '\033[16t'; cat -v   # Ctrl+C to stop`,
		related: ["Kitty graphics"],
		detect: {answers: "cellSize"},
	},
	{
		slug: "kitty-graphics",
		name: "Kitty graphics",
		group: "Output",
		sequence: "APC G … ST",
		definedBy: "kitty",
		reference: [
			"Terminal graphics protocol",
			"https://sw.kovidgoyal.net/kitty/graphics-protocol/#querying-support-and-available-transmission-mediums",
		],
		does: "An image is sent once, at the terminal's own pixel resolution, and placed over cells. It is the one picture protocol TermDOM uses.",
		syntax: [
			[
				"APC G keys ; base64 ST",
				"One command. `keys` are `name=value` pairs with commas between, and the payload is the image's data.",
			],
			["APC G a=q, … ST", "Ask whether an image would load"],
			["APC G a=t, … ST", "Send an image"],
			["APC G a=p, … ST", "Place an image already sent"],
			["APC G a=d, … ST", "Delete images"],
		],
		sends: [
			["APC G i=id ; OK ST", "The command worked"],
			["APC G i=id ; error ST", "It did not, and why"],
		],
		example: r`printf '\033_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\033\\'; cat -v   # Ctrl+C to stop`,
		related: ["Cell size in pixels"],
		web: ["`<img>` and `<canvas>` in pixels", "Drawn with character cells"],
		detect: {answerHas: ["kittyGraphics", "OK"]},
	},
	{
		slug: "kitty-graphics-placeholders",
		name: "Kitty graphics placeholders",
		group: "Queries",
		sequence: "APC G a=q, i=id, e=T, U=1 ST",
		definedBy: "kitty",
		reference: [
			"Terminal graphics protocol, querying support for protocol features",
			"https://sw.kovidgoyal.net/kitty/graphics-protocol/#graphics-query-features",
		],
		does: "Asks whether the terminal draws an image placed with Unicode placeholders (`U=1`), the placement TermDOM uses, which works inside tmux. A terminal that does names `U=1` in its reply. One that answers a plain `a=q` with `OK` may still draw no placeholders, and few terminals answer feature queries yet, so where this one settles nothing TermDOM and the lab place a transparent pixel for placeholders between two cursor reports: a terminal that draws placeholders answers `OK` and leaves the cursor, and one that does not places the image at the cursor and moves past it, or refuses.",
		syntax: [
			[
				"APC G a=q, i=id, e=T, U=1 ST",
				"A feature query about displaying images (`e=T`) placed with placeholders (`U=1`)",
			],
		],
		sends: [
			["APC G i=id, e=T, U=1 ; OK ST", "Placeholders are drawn"],
			[
				"APC G i=id, e=T ; OK ST",
				"Feature queries are understood, and placeholders are not drawn",
			],
			[
				"APC G i=id ; OK ST, or nothing",
				"Feature queries are not understood, and the query settles nothing",
			],
		],
		example:
			r`printf '\033_Ga=q,i=32,e=T,U=1\033\\'; cat -v   # Ctrl+C to stop`,
		related: ["Kitty graphics"],
		web: [
			"`<img>` and `<canvas>` in pixels inside tmux",
			"Drawn with character cells",
		],
		detect: {placeholders: true},
	},
	{
		slug: "sm-8",
		name: "Bidi mode",
		group: "Output",
		sequence: "CSI 8 h",
		definedBy: "ECMA-48, terminal-wg",
		reference: [
			"BiDi in Terminal Emulators, the escape sequences",
			"https://terminal-wg.pages.freedesktop.org/bidi/recommendation/escape-sequences.html#implicit-vs-explicit",
		],
		does: "Says whether the terminal reorders right-to-left text itself (`h`) or shows cells in the order sent (`l`).",
		syntax: [
			["CSI 8 h", "The terminal reorders right-to-left text"],
			["CSI 8 l", "The terminal shows cells in the order sent"],
			["CSI 8 $ p", "Ask which"],
		],
		related: ["Mode queries"],
		detect: {mode: 8, standard: true},
	},
	{
		slug: "da1",
		name: "Device attributes",
		group: "Queries",
		sequence: "CSI c",
		definedBy: "DEC",
		reference: [
			"VT510 manual, DA1",
			"https://vt100.net/docs/vt510-rm/DA1.html",
		],
		does: "The terminal answers with a list of what it has. Every terminal answers, which makes the reply a marker for the end of the answers before it.",
		syntax: [["CSI c", "Ask what the terminal has. `CSI 0 c` is the same."]],
		sends: [
			[
				"CSI ? Ps ; … c",
				"A list of numbers. The first is the kind of terminal it claims to be, and from a VT220 or later (62 and up) the rest are features: 4 is sixel, and in xterm's list 22 is color. kitty ends the list with an empty parameter, which ECMA-48 reads as a default value.",
			],
		],
		example: r`printf '\033[c'; cat -v   # Ctrl+C to stop`,
		related: ["Terminal name and version"],
		detect: {answers: "da1"},
	},
	{
		slug: "cpr",
		name: "Cursor position report",
		group: "Queries",
		sequence: "CSI 6 n",
		definedBy: "ECMA-48, DEC",
		reference: [
			"VT510 manual, CPR",
			"https://vt100.net/docs/vt510-rm/CPR.html",
		],
		does: "The terminal answers with the cursor's row and column. TermDOM uses it to find where a document in the flow of the shell begins.",
		syntax: [["CSI 6 n", "Ask where the cursor is"]],
		sends: [["CSI row ; column R", "Its row and column, counted from 1"]],
		example: r`printf '\033[6n'; cat -v   # Ctrl+C to stop`,
		detect: {answers: "cpr"},
	},
	{
		slug: "decrqm",
		name: "Mode queries",
		group: "Queries",
		sequence: "CSI ? … $ p",
		definedBy: "DEC",
		reference: [
			"VT510 manual, DECRQM",
			"https://vt100.net/docs/vt510-rm/DECRQM.html",
		],
		does: "Asks whether the terminal knows a mode, and whether it is on. Most of what is known about a terminal here comes from it.",
		syntax: [
			["CSI ? Pd $ p", "Ask about a private mode, such as 2004"],
			["CSI Pa $ p", "Ask about a standard mode, such as 8"],
		],
		sends: [
			[
				"CSI ? Pd ; Ps $ y",
				"`Ps` is 1 for on, 2 for off, 3 for always on, 4 for always off, and 0 from a terminal that does not know the mode.",
			],
			["CSI Pa ; Ps $ y", "The same for a standard mode, without the `?`"],
		],
		example: r`printf '\033[?2004$p'; cat -v   # Ctrl+C to stop`,
		related: ["Setting queries", "Device attributes"],
		detect: {answers: "mode2004"},
	},
	{
		slug: "decrqss",
		name: "Setting queries",
		group: "Queries",
		sequence: "DCS $ q … ST",
		definedBy: "DEC",
		reference: [
			"VT510 manual, DECRQSS",
			"https://vt100.net/docs/vt510-rm/DECRQSS.html",
		],
		does: "Asks for a setting's current value. TermDOM sets a 24-bit color or an overline and asks for it back, to learn whether the terminal kept it.",
		syntax: [
			[
				"DCS $ q Pt ST",
				"Ask for a setting. `Pt` is the end of the sequence that sets it: `m` for colors and text styles, `r` for the scrolling rows, a space and `q` for the cursor's style.",
			],
		],
		sends: [
			[
				"DCS 1 $ r Pt ST",
				"The setting, as the sequence that would set it without its `CSI`, such as `0;53m`. 1 is for a setting the terminal knows. DEC's VT510 manual says 0, which is a known misprint: the VT420 itself and DEC STD 070 use 1.",
			],
			["DCS 0 $ r ST", "A setting it does not know"],
		],
		example:
			r`printf '\033[53m\033P$qm\033\\\033[0m'; cat -v   # Ctrl+C to stop`,
		related: ["Mode queries", "Direct color", "Overline", "Cursor style"],
		detect: {answers: "rgb"},
	},
	{
		slug: "xtgettcap",
		name: "Terminfo queries",
		group: "Queries",
		sequence: "DCS + q … ST",
		definedBy: "xterm",
		reference: DCS,
		does: "Asks for a terminfo capability by name. TermDOM asks for `RGB` and `Tc`.",
		syntax: [
			[
				"DCS + q Pt ST",
				"Ask for capabilities. `Pt` is each name in hexadecimal, with `;` between: `524742` is `RGB`.",
			],
		],
		sends: [
			[
				"DCS 1 + r name=value ST",
				"A capability it has, both in hexadecimal. One with no value, such as `Tc`, comes back as its name alone.",
			],
			[
				"DCS 0 + r ST",
				"One it does not. Some terminals, kitty among them, put the name asked for after the `r`.",
			],
		],
		example: r`printf '\033P+q524742\033\\'; cat -v   # Ctrl+C to stop`,
		related: ["Direct color"],
		detect: {answers: "tcapRGB"},
	},
	{
		slug: "xtversion",
		name: "Terminal name and version",
		group: "Queries",
		sequence: "CSI > 0 q",
		definedBy: "xterm",
		reference: CSI,
		does: "The terminal answers with its name and version.",
		syntax: [
			["CSI > 0 q", "Ask for the name and version. `CSI > q` is the same."],
		],
		sends: [["DCS > | text ST", "The name and version, as `XTerm(367)`"]],
		example: r`printf '\033[>0q'; cat -v   # Ctrl+C to stop`,
		related: ["Device attributes"],
		detect: {answers: "xtversion"},
	},
];
