/**
 * The notation the reference writes sequences in: ESC, the introducers and
 * the two endings. Each has a page of its own beside the features.
 */
export interface Notation {
	// The page's address, which outlives its name.
	slug: string;
	written: string;
	name: string;
	// The 7-bit bytes, and the C1 byte where there is one.
	bytes: number[];
	c1?: number;
	// How the overview's table names it, and other ways to write it.
	summary: string;
	alsoWritten?: string;
	is: string;
	structure: string;
	// A short write that shows it, as the bytes sent.
	example: [bytes: string, shows: string];
	pitfalls: string[];
	// The reference's sequences whose forms this is part of.
	uses?: RegExp;
	specifications: Array<[label: string, url: string]>;
}

const ECMA48 =
	"https://ecma-international.org/publications-and-standards/standards/ecma-48/";
const ECMA35 =
	"https://ecma-international.org/publications-and-standards/standards/ecma-35/";
const XTERM = "https://invisible-island.net/xterm/ctlseqs/ctlseqs.html";
const VT510 = "https://vt100.net/docs/vt510-rm/chapter4.html";
const DEC_PARSER: [string, string] = [
	"Paul Flo Williams, A parser for DEC's ANSI-compatible video terminals",
	"https://vt100.net/emu/dec_ansi_parser",
];

function c1(observed: string): string {
	return `In UTF-8 the bytes 0x80 to 0xBF only continue a character, so the C1 byte alone is not valid UTF-8, and a terminal decoding UTF-8 sees an error, not a control. Written as a character, U+0080 to U+009F, it becomes two bytes, \`C2\` and the C1 byte. ECMA-48 counts the 7-bit and 8-bit forms as equal (section 9), but XTerm Control Sequences says xterm does not act on a C1 control it only finds by decoding UTF-8. ${observed}`;
}

const C1_HERE =
	c1("What the four emulators tested here do with each is under Tested.");
const C1_ELSEWHERE = c1(
	"What the four emulators tested here do with each is under Tested on the pages for [CSI](/reference/terminals/csi/) and [ST](/reference/terminals/st/).",
);

export const NOTATION: Notation[] = [
	{
		slug: "esc",
		written: "ESC",
		name: "Escape",
		bytes: [0x1b],
		summary: "Escape",
		alsoWritten: "or `\\033` in a shell's `printf`",
		is: "The byte 0x1B. Every sequence on these pages starts with it: with one byte more it is a whole escape sequence, such as `ESC 7`, and followed by `[`, `]`, `P`, `_` or `\\` it is the 7-bit form of CSI, OSC, DCS, APC or ST.",
		structure: [
			"An escape sequence is ESC, any number of intermediate bytes from 0x20 to 0x2F, and one final byte from 0x30 to 0x7E. ECMA-35 sorts escape sequences by the byte after ESC:",
			"",
			"| After ESC | Type | What it is | For example |",
			"| --- | --- | --- | --- |",
			"| 0x20 to 0x2F | nF | An intermediate byte, so a final byte is still to come. ECMA-35 uses these to designate character sets, and with `#` (type 3F) for control functions. | `ESC ( 0`, DEC's line drawing set. `ESC # 8`, DEC's screen alignment test, fills the screen with `E`. |",
			"| 0x30 to 0x3F | Fp | A private control function | `ESC 7` saves the cursor and `ESC 8` restores it, DEC's DECSC and DECRC |",
			"| 0x40 to 0x5F | Fe | A C1 control in 7-bit form. The C1 byte is this byte plus 0x40. | `ESC [` is CSI, 0x9B. `ESC E` is NEL, next line. |",
			"| 0x60 to 0x7E | Fs | A standardized single function | `ESC c` is RIS, a full reset |",
		].join("\n"),
		example: [
			"\x1b7saved\x1b8",
			"Saves the cursor, prints, and puts the cursor back",
		],
		pitfalls: [
			"**The Escape key sends a lone ESC.** Alt with a key may send ESC and then the key, as xterm does with `metaSendsEscape` on, and the up arrow sends `ESC [ A` or `ESC O A`. A program reading input cannot tell Escape from the start of a sequence except by waiting to see whether more bytes come. vim's `ttimeoutlen` and tmux's `escape-time`, 10 milliseconds in tmux 3.8, are that wait. With the [kitty keyboard protocol](/reference/terminals/kitty-keyboard/)'s first flag on, kitty sends Escape as `CSI 27 u`, which needs no wait.",
			"**In C, `\\x1b` goes on reading hex digits.** `\"\\x1b7\"` is one escape for 0x1B7, which does not fit in a `char`, not ESC and `7`. The same happens before `c` and `E`. Write `\\033`, which stops after three digits.",
			"**A second ESC may not start over.** In DEC's terminals an ESC in the middle of a sequence abandons it and begins a new one (VT510 manual, 4.3.5), so a sequence cut short does not swallow the next. ECMA-35 leaves recovery to the terminal, and the emulators tested here differ. See Tested.",
		],
		specifications: [
			["ECMA-48, 8.3.48, ESC", ECMA48],
			["ECMA-35, 13.2, Types of escape sequences", ECMA35],
			[
				"XTerm Control Sequences, \"Controls beginning with ESC\"",
				`${XTERM}#h3-Controls-beginning-with-ESC`,
			],
			["VT510 manual, 4.3.2, Escape Sequences", `${VT510}#S4.3.2`],
			[
				"VT510 manual, 4.3.5, Using Control Characters in Sequences",
				`${VT510}#S4.3.5`,
			],
		],
	},
	{
		slug: "csi",
		written: "CSI",
		name: "Control Sequence Introducer",
		bytes: [0x1b, 0x5b],
		c1: 0x9b,
		summary: "Control Sequence Introducer",
		is: "CSI starts a control sequence: parameters, then a final byte that names the function. Most of what a program does to a terminal, from moving the cursor to colors and modes, is a control sequence.",
		structure: [
			"A control sequence is `CSI P…P I…I F` (ECMA-48, 5.4):",
			"",
			"| Part | Bytes | Characters |",
			"| --- | --- | --- |",
			"| Parameter bytes, any number | 0x30 to 0x3F | `0` to `9`, `:`, `;`, `<`, `=`, `>`, `?` |",
			"| Intermediate bytes, any number | 0x20 to 0x2F | Space and ``!\"#$%&'()*+,-./`` |",
			"| Final byte, one | 0x40 to 0x7E | `@`, `A` to `Z`, `` [\\]^_` ``, `a` to `z`, `{`, `\\|`, `}`, `~` |",
			"",
			"- Parameters are decimal numbers with `;` between them. An empty parameter means the function's default, so `CSI ; 5 H` is `CSI 1 ; 5 H`, row 1 and column 5. Leading zeros do not count, and empty parameters at the end may be left out with their `;` (5.4.2).",
			"- A parameter string that starts with `<`, `=`, `>` or `?` is for private use, in a format ECMA-48 leaves to whoever defines it (5.4.1). `CSI ? 2004 h` is a DEC-style private mode, and `CSI > 4 ; 1 m` and `CSI < u` are xterm's and kitty's.",
			"- Final bytes `p` to `~`, 0x70 to 0x7E, are for private use too (5.4), such as the `p` of DEC's `CSI ? 2004 $ p` and the `t` of xterm's `CSI 16 t`.",
			"- `:` separates the parts of one parameter. ECMA-48's example is a decimal fraction (5.4.2). ITU T.416 uses it for the parts of a color, which is where `CSI 38 : 2 : : r : g : b m` comes from. In DEC's parser a `:` makes the whole sequence ignored.",
			"- Intermediate bytes come after the parameters, and name the function together with the final byte: the `$` in `CSI ? 2004 $ p`.",
			"- A terminal that does not know a function ignores the whole sequence, up to its final byte (VT510 manual, 4.3.5).",
		].join("\n"),
		example: ["\x1b[1mbold\x1b[0m", "Bold text, then back to plain"],
		pitfalls: [
			"**C0 controls inside a sequence are carried out, not collected.** CAN (0x18) or SUB (0x1A) abandons the sequence (VT510 manual, 4.3.5), so `CSI 5`, CAN, `G` prints `G`, as all four emulators tested here do.",
			`**8-bit CSI does not survive UTF-8.** ${C1_HERE}`,
		],
		uses: /^CSI /,
		specifications: [
			["ECMA-48, 5.4, Control sequences, and 8.3.16, CSI", ECMA48],
			[
				"XTerm Control Sequences, \"Functions using CSI\"",
				`${XTERM}#h3-Functions-using-CSI-_-ordered-by-the-final-character_s_`,
			],
			["VT510 manual, 4.3.3, Control Sequences", `${VT510}#S4.3.3`],
			DEC_PARSER,
		],
	},
	{
		slug: "osc",
		written: "OSC",
		name: "Operating System Command",
		bytes: [0x1b, 0x5d],
		c1: 0x9d,
		summary: "Operating System Command",
		is: "OSC opens a string for the terminal itself rather than for the screen: the window's title, a color, the clipboard. The string is a number, `;`, and text, and it ends with ST, or with BEL by xterm's convention.",
		structure: [
			"xterm writes it `OSC Ps ; Pt ST` or `OSC Ps ; Pt BEL`: `Ps` is a number that picks the command, and `Pt` is its text.",
			"",
			"- ECMA-48 allows the bytes 0x08 to 0x0D and 0x20 to 0x7E in the string (8.3.89), which leaves out ESC, the other C0 controls, and every byte above 0x7E. Terminals now take UTF-8 text there: a title of `héllo 日本` sets as written in each emulator tested here that has a title to read.",
			"- It ends with [ST](/reference/terminals/st/), `ESC \\`. xterm also takes [BEL](/reference/terminals/bel/), 0x07, and when it answers a question, ends the answer the way the question ended.",
		].join("\n"),
		example: ["\x1b]2;hello\x1b\\", "Sets the window's title to `hello`"],
		pitfalls: [
			"**Read answers ending with either.** xterm ends an answer as the question ended. Of the emulators tested here, tmux does the same, and kitty ends its answers with ST whichever way the question ended.",
			"**A string left open swallows what follows.** Without its ending, the text after an OSC becomes part of it until something ends it, and what does differs. See [ST](/reference/terminals/st/).",
			`**8-bit OSC does not survive UTF-8.** ${C1_ELSEWHERE}`,
		],
		uses: /^OSC /,
		specifications: [
			["ECMA-48, 8.3.89, OSC, and 5.6, Control strings", ECMA48],
			[
				"XTerm Control Sequences, \"Operating System Commands\"",
				`${XTERM}#h3-Operating-System-Commands`,
			],
		],
	},
	{
		slug: "dcs",
		written: "DCS",
		name: "Device Control String",
		bytes: [0x1b, 0x50],
		c1: 0x90,
		summary: "Device Control String",
		is: "DCS opens a string for the terminal to act on as a device. DEC gave it a head like a control sequence's, then data. The reference's queries for settings and terminfo capabilities are DCS strings, and terminals answer some questions with one.",
		structure: [
			"DEC writes it `DCS P…P I…I F data ST` (VT510 manual, 4.3.4):",
			"",
			"| Part | Bytes |",
			"| --- | --- |",
			"| Parameter bytes | 0x30 to 0x3F |",
			"| Intermediate bytes | 0x20 to 0x2F |",
			"| Final byte | 0x40 to 0x7E |",
			"| Data, which the function defines | Any up to ST |",
			"",
			"- The head follows the rules of a control sequence. The parameters are DEC's addition: ECMA-48 gives the string no structure, and allows the bytes 0x08 to 0x0D and 0x20 to 0x7E in it (8.3.27).",
			"- It ends with [ST](/reference/terminals/st/), `ESC \\`. XTerm Control Sequences gives BEL as an ending for OSC, not for DCS.",
		].join("\n"),
		example: [
			"\x1bP$qm\x1b\\",
			"Asks for the current colors and text styles, DECRQSS",
		],
		pitfalls: [
			"**A terminal that does not know a DCS should swallow it.** The four emulators tested here print nothing from `DCS 5 % w hello ST` and leave the cursor where it was.",
			"**Answers come as DCS too.** XTVERSION and DECRQSS answer with `DCS … ST`, and a program reading them has to read to the ST.",
			"**What ends a DCS that has lost its ST differs.** In the VT510, ESC, CAN and SUB each end it. See [ST](/reference/terminals/st/) for what the emulators tested here do.",
			`**8-bit DCS does not survive UTF-8.** ${C1_ELSEWHERE}`,
		],
		uses: /^DCS /,
		specifications: [
			["VT510 manual, 4.3.4, Device Control Strings", `${VT510}#S4.3.4`],
			["ECMA-48, 8.3.27, DCS, and 5.6, Control strings", ECMA48],
			[
				"XTerm Control Sequences, \"Device-Control functions\"",
				`${XTERM}#h3-Device-Control-functions`,
			],
			DEC_PARSER,
		],
	},
	{
		slug: "apc",
		written: "APC",
		name: "Application Program Command",
		bytes: [0x1b, 0x5f],
		c1: 0x9f,
		summary: "Application Program Command",
		is: "APC opens a string whose meaning is up to the program that reads it. xterm defines no APC functions and ignores the string. kitty's graphics protocol is made of APC strings that start with `G`.",
		structure: [
			"`APC text ST`. ECMA-48 allows the bytes 0x08 to 0x0D and 0x20 to 0x7E in the text, and leaves its meaning to the application (8.3.2).",
			"",
			"- kitty reads an APC whose text starts with `G` as a [graphics command](/reference/terminals/kitty-graphics/), `APC G keys ; payload ST`, and answers it with an APC of its own.",
			"- It ends with [ST](/reference/terminals/st/), `ESC \\`.",
		].join("\n"),
		example: [
			"\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\",
			"Asks kitty whether a one-pixel image would load",
		],
		pitfalls: [
			"**A terminal that does not know an APC should swallow it.** The four emulators tested here print nothing from `APC hello ST` and leave the cursor where it was.",
			"**Some terminals never answer.** A program that asks with an APC should not wait for an answer that may not come. Ask a question every terminal answers, such as [Device attributes](/reference/terminals/da1/), after it, and stop waiting when that answer arrives.",
			`**8-bit APC does not survive UTF-8.** ${C1_ELSEWHERE}`,
		],
		uses: /^APC /,
		specifications: [
			["ECMA-48, 8.3.2, APC, and 5.6, Control strings", ECMA48],
			[
				"XTerm Control Sequences, \"Application Program-Command functions\"",
				`${XTERM}#h3-Application-Program-Command-functions`,
			],
		],
	},
	{
		slug: "st",
		written: "ST",
		name: "String Terminator",
		bytes: [0x1b, 0x5c],
		c1: 0x9c,
		summary: "String Terminator",
		is: "ST ends the strings that OSC, DCS and APC open, and those of PM and SOS, which this reference does not use. Its 7-bit form is `ESC \\`.",
		structure: [
			"It has two spellings: `ESC \\`, 0x1B 0x5C, and the C1 byte 0x9C. In a UTF-8 stream only `ESC \\` is safe.",
			"",
			"- In DEC's parser, the ESC of `ESC \\` already ends the string, and the `\\` after it does nothing.",
			"- ECMA-48 does not say what happens to a string that never gets its ST. In the VT510, ESC, CAN and SUB each end a DCS (VT510 manual, 4.3.5), and DEC's parser ends OSC and APC strings the same way. The emulators tested here differ, which is under Tested: some end the string, and the others take what follows into it until an ST comes.",
			"- [OSC](/reference/terminals/osc/) may also end with [BEL](/reference/terminals/bel/).",
		].join("\n"),
		example: [
			"\x1b]2;hello\x1b\\",
			"Sets the window's title to `hello`, ended with ST",
		],
		pitfalls: [
			"**The backslash needs escaping.** In C, JavaScript, Python, Go and Rust, `\"\\x1b\\\"` is a string that never closes. Write `\"\\x1b\\\\\"`, and in a shell's `printf`, `'\\033\\\\'`.",
			"**A string left open swallows what follows,** in the terminals that keep it open: text, and the sequences after it, until an ST.",
			`**8-bit ST does not survive UTF-8.** ${C1_HERE}`,
		],
		uses: / ST$/,
		specifications: [
			["ECMA-48, 8.3.143, ST, and 5.6, Control strings", ECMA48],
			[
				"XTerm Control Sequences, \"C1 (8-Bit) Control Characters\"",
				`${XTERM}#h3-C1-lparen-8-Bit-rparen-Control-Characters`,
			],
			[
				"VT510 manual, 4.3.5, Using Control Characters in Sequences",
				`${VT510}#S4.3.5`,
			],
			DEC_PARSER,
		],
	},
	{
		slug: "bel",
		written: "BEL",
		name: "Bell",
		bytes: [0x07],
		summary: "Bell, which also ends an `OSC`",
		alsoWritten: "or `\\a`",
		is: "BEL is the byte 0x07, and it has two jobs. On its own it asks for attention: a sound, a flash, or nothing, as the terminal is set. At the end of an OSC it is xterm's older ending, in place of ST.",
		structure: [
			"- On its own, ECMA-48 says it is \"used when there is a need to call for attention\" (8.3.3). It moves nothing and prints nothing.",
			"- At the end of an [OSC](/reference/terminals/osc/), xterm takes it as the ending, and answers a question that ended with BEL with an answer that does too. XTerm Control Sequences gives it as an ending for OSC alone.",
			"- It is a C0 control, the same one byte in 7-bit and 8-bit codes.",
		].join("\n"),
		example: ["\x07", "Rings the bell"],
		pitfalls: [
			"**JavaScript and Rust have no `\\a`.** In JavaScript `\"\\a\"` is just `a`, and in Rust it does not compile. Write `\\x07`.",
			"**An answer may not end with BEL.** A question ended with BEL may be answered with ST. See [OSC](/reference/terminals/osc/).",
		],
		uses: / BEL$/,
		specifications: [
			["ECMA-48, 8.3.3, BEL", ECMA48],
			[
				"XTerm Control Sequences, \"Operating System Commands\"",
				`${XTERM}#h3-Operating-System-Commands`,
			],
		],
	},
];

/** A language's line that writes some bytes, and how it spells ESC. */
export interface Language {
	name: string;
	line(bytes: string): string;
	escape: string;
	bell: string;
}

function escaped(
	bytes: string,
	controls: Record<string, string>,
	quote: string,
): string {
	return [...bytes]
		.map((char) => {
			if (char in controls) {
				return controls[char];
			}
			if (char === "\\" || char === quote) {
				return `\\${char}`;
			}
			return char;
		})
		.join("");
}

export const LANGUAGES: Language[] = [
	{
		name: "Shell",
		line: (bytes) =>
			`printf '${escaped(bytes, {"\x1b": "\\033", "\x07": "\\a", "%": "%%", "'": "'\\''"}, "")}'`,
		escape: "`\\033` works in every `printf`. `\\e` and `\\x1b` work in bash's and zsh's, and not in dash's or in macOS's `/usr/bin/printf`.",
		bell: "`\\a`",
	},
	{
		name: "JavaScript, TypeScript",
		line: (bytes) =>
			`process.stdout.write("${escaped(bytes, {"\x1b": "\\x1b", "\x07": "\\x07"}, "\"")}");`,
		escape: "`\\x1b`, `\\u001b` or `\\u{1b}`. There is no `\\e`, and `\\033` is a syntax error in strict mode, in modules, in template literals and in TypeScript.",
		bell: "`\\x07`. There is no `\\a`: `\"\\a\"` is `a`.",
	},
	{
		name: "Python",
		line: (bytes) =>
			`print("${escaped(bytes, {"\x1b": "\\x1b", "\x07": "\\a"}, "\"")}", end="")`,
		escape: "`\\x1b` or `\\033`. There is no `\\e`: `\"\\e\"` is a backslash and `e`, with a warning.",
		bell: "`\\a`",
	},
	{
		name: "C",
		line: (bytes) =>
			`fputs("${escaped(bytes, {"\x1b": "\\033", "\x07": "\\a"}, "\"")}", stdout);`,
		escape: "`\\033`. `\\x1b` takes in any hex digits after it, so `\"\\x1b7\"` is not ESC and `7`. `\\e` is a GCC and Clang extension.",
		bell: "`\\a`",
	},
	{
		name: "Go",
		line: (bytes) =>
			`fmt.Print("${escaped(bytes, {"\x1b": "\\x1b", "\x07": "\\a"}, "\"")}")`,
		escape: "`\\x1b`, `\\033` or `\\u001b`. There is no `\\e`.",
		bell: "`\\a`",
	},
	{
		name: "Rust",
		line: (bytes) =>
			`print!("${escaped(bytes, {"\x1b": "\\x1b", "\x07": "\\x07", "{": "{{", "}": "}}"}, "\"")}");`,
		escape: "`\\x1b` or `\\u{1b}`. There is no `\\e` and no octal: `\"\\033\"` is NUL and `33`.",
		bell: "`\\x07`. There is no `\\a`.",
	},
];

/** The bytes as the reference shows them: `1B 5B`. */
export function hex(bytes: number[]): string {
	return bytes
		.map((byte) => byte.toString(16).toUpperCase().padStart(2, "0"))
		.join(" ");
}

/** The bytes as a program writes them in a string: `\x1b[`. */
export function inString(notation: Notation): string {
	return notation.bytes
		.map((byte) =>
			byte < 0x20
				? `\\x${byte.toString(16).padStart(2, "0")}`
				: byte === 0x5c ? "\\\\" : String.fromCharCode(byte),
		)
		.join("");
}
