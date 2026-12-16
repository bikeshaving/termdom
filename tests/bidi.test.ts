/**
 * Right-to-left text.
 *
 * Terminals overwhelmingly do not run the Unicode bidirectional algorithm, and
 * this renderer paints single cells at absolute positions -- so termdom takes
 * the explicit side of ECMA-48's BDSM contract and hands over cells that are
 * already in visual order. These tests pin both halves: the reordering itself,
 * and the negotiation that decides whether we do it at all.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {
	getParagraphDirection,
	hasRTL,
	toVisualOrder,
} from "../src/internal/text.ts";
import {captureRawOutput, MockProcess, nextFrame} from "./test-utils.js";

const HEBREW = "שלום";
const HEBREW_VISUAL = [...HEBREW].reverse().join("");

test("a right-to-left run is reversed into visual order", () => {
	expect(toVisualOrder(HEBREW, "rtl")).toBe(HEBREW_VISUAL);
	expect(toVisualOrder("hello", "ltr")).toBe("hello");
});

test("numbers keep their own direction inside RTL text", () => {
	// UAX #9 gives digits their own weak classes; the effect is that a number is
	// never reversed, in either script's numerals.
	const visual = toVisualOrder("مرحبا Bun 2.1", "rtl");
	expect(visual).toContain("Bun 2.1");
	// The Latin run sits to the LEFT of the Arabic in an RTL paragraph.
	expect(visual.indexOf("Bun")).toBeLessThan(
		visual.search(/\p{Script=Arabic}/u),
	);
});

test("Arabic-Indic digits are not reversed either", () => {
	expect(toVisualOrder("١٢٣", "rtl")).toContain("١٢٣");
});

test("Arabic letters are shaped into their contextual forms", () => {
	// Arabic is cursive: a letter takes a different form depending on its
	// neighbours, so reordering alone leaves disconnected isolated letters.
	// Hebrew does not join and passes through untouched.
	const visual = toVisualOrder("مرحبا", "rtl");
	expect(visual).not.toContain("م"); // U+0645, the isolated form
	// Presentation forms only (U+FE70..U+FEFF).
	expect(/^[\uFE70-\uFEFF]+$/.test(visual)).toBe(true);
	expect(toVisualOrder("שלום", "rtl")).toBe([..."שלום"].reverse().join(""));
});

test("a lam-alef ligature collapses two characters into one", () => {
	// Which is why shaping runs at the END of layout and never on the text that
	// gets measured: doing it earlier would slide every character offset after
	// it, and those offsets are what the caret and selection are expressed in.
	const visual = toVisualOrder("لا", "rtl");
	expect([...visual].length).toBe(1);
	expect(visual.codePointAt(0)).toBe(0xfefb);
});

test("an LTR paragraph reverses only its RTL islands", () => {
	const visual = toVisualOrder(`hello ${HEBREW} world`, "ltr");
	expect(visual).toBe(`hello ${HEBREW_VISUAL} world`);
});

test("paired punctuation is mirrored inside an RTL run", () => {
	// A terminal will not mirror the glyph for us, so the codepoint itself has
	// to change: the parenthesis that opens the group sits at its right edge.
	const visual = toVisualOrder("شكرا (نعم)", "rtl");
	expect(visual.startsWith("(")).toBe(true);
	expect(visual.indexOf(")")).toBeGreaterThan(0);
});

test("paragraph direction is inferred from the first strong character", () => {
	expect(getParagraphDirection("hello שלום")).toBe("ltr");
	expect(getParagraphDirection("שלום hello")).toBe("rtl");
	expect(getParagraphDirection("123 !?")).toBe("ltr");
	expect(hasRTL("plain ascii")).toBe(false);
});

test("a right-to-left mark alone makes the paragraph RTL", () => {
	expect(hasRTL("‏hello")).toBe(true);
	expect(getParagraphDirection("‏hello")).toBe("rtl");
});

test("Unicode 14 and later RTL letters and supplementary scripts count", () => {
	// U+0870 is Arabic Extended-B; U+1E900 and U+1E901 are Adlam.
	expect(getParagraphDirection("ࡰ hello")).toBe("rtl");
	expect(getParagraphDirection("\u{1E900} hello")).toBe("rtl");
	expect(toVisualOrder("\u{1E900}\u{1E901}", "rtl")).toBe("\u{1E901}\u{1E900}");
});

test("a supplementary character keeps its code units in order when reversed", () => {
	// An emoji is ON, so between two Hebrew words it takes their direction.
	expect(toVisualOrder("שלום 😀 עולם", "rtl")).toBe("םלוע 😀 םולש");
});

test("undeclared RTL text still paints in visual order", async () => {
	// The common way such a string arrives: no dir attribute, no CSS, just
	// Hebrew dropped into a div. The content decides the direction.
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = `<div>${HEBREW}</div>`;

	await nextFrame(dom);

	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe(HEBREW_VISUAL);

	dom.dispose();
});

test("direction: rtl right-aligns the line and keeps Latin runs readable", async () => {
	const terminal = new MockProcess({cols: 30, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div style=\"direction: rtl; width: 20ch\">مرحبا Bun</div>";

	await nextFrame(dom);

	const line = terminal.getPlainText().split("\n")[0];
	// Right-aligned: `start` means the start of the reading direction.
	expect(line.startsWith(" ")).toBe(true);
	// The Latin word survives left-to-right, to the left of the Arabic.
	expect(line).toContain("Bun");

	dom.dispose();
});

test("the terminal is asked to leave bidi to us, and its answer is honoured", async () => {
	// MockProcess wraps a real headless terminal, which does not implement
	// BDSM and answers DECRQM with 0 ("not recognised") -- so we reorder. The
	// reordering alone would happen with no negotiation at all, so what this
	// reads is the asking: mode 8 reset to explicit, then queried.
	const terminal = new MockProcess({cols: 20, rows: 4});
	const wire = captureRawOutput(terminal);

	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = `<div>${HEBREW}</div>`;

	await nextFrame(dom);
	await new Promise((resolve) => setTimeout(resolve, 60));

	// Explicit mode, then "what is mode 8 now?", in that order.
	expect(wire()).toContain("\x1b[8l\x1b[8$p");
	// Nothing came back, and silence has always meant no bidi, so the order
	// on screen is the one we put there.
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe(HEBREW_VISUAL);

	dom.dispose();
});

test("a terminal that insists on reordering gets logical order instead", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const stdout =
		terminal.stdout as unknown as {write: (...args: unknown[]) => boolean};
	const original = stdout.write.bind(stdout);
	// Swallow the probe before the headless terminal can answer it, and reply
	// the way a terminal with permanent implicit bidi would.
	stdout.write = (...args: unknown[]) => {
		const data = String(args[0]);
		if (data.includes("\x1b[8$p")) {
			setTimeout(() => (
				terminal.stdin as unknown as {simulateResponse: (s: string) => void}
			).simulateResponse("\x1b[8;3$y"), 0);
			const rest = data.replace("\x1b[8l", "").replace("\x1b[8$p", "");
			if (rest) {
				return original(rest, ...args.slice(1));
			}
			// The write is swallowed, but its completion callback must still
			// fire: the transport's sink resolves on it, and an unresolved
			// write blocks every write queued behind it.
			const callback = args.find((arg) => typeof arg === "function");
			if (callback) {
				(callback as () => void)();
			}
			return true;
		}
		return original(...args);
	};

	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = `<div>${HEBREW}</div>`;
	await nextFrame(dom);
	await new Promise((resolve) => setTimeout(resolve, 60));
	await nextFrame(dom);

	// Doing it twice is a sentence backwards again, so we stand down.
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe(HEBREW);

	dom.dispose();
});

test("grapheme-cluster mode is negotiated, and given back on dispose", async () => {
	// Mode 2027 (terminal-unicode-core): terminals measure by POSIX wcwidth,
	// which is per code point and cannot express a ZWJ sequence as one unit.
	// We measure by cluster, so this asks the terminal to agree.
	const terminal = new MockProcess({cols: 20, rows: 4});
	const stdout =
		terminal.stdout as unknown as {write: (...args: unknown[]) => boolean};
	const original = stdout.write.bind(stdout);
	const seen: string[] = [];
	stdout.write = (...args: unknown[]) => {
		const data = String(args[0]);
		seen.push(data);
		if (data.includes("\x1b[?2027$p")) {
			setTimeout(() => (
				terminal.stdin as unknown as {simulateResponse: (s: string) => void}
			).simulateResponse("\x1b[?2027;1$y"), 0);
			const rest = data.replace("\x1b[?2027h", "").replace("\x1b[?2027$p", "");
			if (rest) {
				return original(rest, ...args.slice(1));
			}
			// See above: the sink resolves on the callback, so a swallowed
			// write must still complete or it blocks the queue behind it.
			const callback = args.find((arg) => typeof arg === "function");
			if (callback) {
				(callback as () => void)();
			}
			return true;
		}
		return original(...args);
	};

	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div>hi</div>";
	await nextFrame(dom);
	await new Promise((resolve) => setTimeout(resolve, 60));
	// dispose() resolves when its queued mode restores have landed.
	await dom.dispose();

	const all = seen.join("");
	expect(all).toContain("\x1b[?2027h");
	expect(all).toContain("\x1b[?2027$p");
	// Ours to turn off, since it was ours to turn on.
	expect(all).toContain("\x1b[?2027l");

	dom.dispose();
});

test("a terminal that ignores mode 2027 is left alone", async () => {
	// Silence is the common answer, and means the same as "not recognised": our
	// measurements do not change, only whether the terminal agrees with them.
	const terminal = new MockProcess({cols: 20, rows: 4});
	const seen = captureRawOutput(terminal);

	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div>hi</div>";
	await nextFrame(dom);
	await new Promise((resolve) => setTimeout(resolve, 1100));
	dom.dispose();

	// Nothing to restore: the mode never took.
	expect(seen()).not.toContain("\x1b[?2027l");

	dom.dispose();
});

test("lam-alef shaping keeps RTL text flush at the right edge", async () => {
	// Shaping is not length-preserving: a lam-alef pair collapses into one
	// ligature glyph. The measured segment is a cell wider than the painted
	// run, and that spare cell must fall on the LEFT (the RTL ragged edge),
	// never between the text and the right border it aligns to.
	const terminal = new MockProcess({cols: 50, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div style=\"direction:rtl;border:1px solid;width:30ch\">الإصدار يعمل</div>";
	await nextFrame(dom);

	const row = terminal
		.getVisibleText()
		.split("\n")
		.find((l) => l.includes("ﺭ") || l.includes("ﻝ") || l.includes("ﻹ"))!;
	// The cell immediately inside the right border holds text, not a gap.
	const inner = row.slice(row.indexOf("│") + 1, row.lastIndexOf("│"));
	expect(inner.trimEnd().length).toBe(inner.length);
	dom.dispose();
});

test("shaped Arabic ends exactly at the RTL padding boundary", async () => {
	// The rtl example's third card, pinned at the CELL level: a bordered,
	// 1ch-padded RTL box whose shaped text must end exactly one cell before
	// the right border -- the padding, not a gap. Any wider look in a real
	// terminal is font glyph advance, which no cell can control.
	const terminal = new MockProcess({cols: 50, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = `<style>
		.card { direction: rtl; border: 1px solid; padding: 0 1ch; width: 34ch; }
	</style>`;
	// "marhaba bil-alam", as escapes: raw RTL literals drag bidi state
	// through every editor and terminal that renders this file.
	const text =
		"\u0645\u0631\u062d\u0628\u0627\u0020\u0628\u0627\u0644\u0639\u0627\u0644\u0645";
	dom.document.body.innerHTML = `<div class="card">${text}</div>`;
	await nextFrame(dom);

	const row = terminal
		.getVisibleText()
		.split("\n")
		.find((l) => l.includes("│") && !/^[\s┌─]+$/.test(l))!;
	const inner = row.slice(row.indexOf("│") + 1, row.lastIndexOf("│"));
	expect(inner.length).toBe(32);
	// Exactly one trailing cell: the padding. Not two (a width bug), not zero
	// (text overlapping the padding).
	expect(inner).toMatch(/\S  ?$/u);
	expect(inner.length - inner.trimEnd().length).toBe(1);
	// And 13 logical characters occupy exactly 13 cells.
	expect(inner.trim().length).toBe(13);
	dom.dispose();
});

// The line's direction is its block's, whatever opens the line. Email
// lays columns out this way: first in the source, rightmost on screen.
test("an rtl block lays inline-blocks out right to left", () => {
	const terminal = new MockProcess({cols: 100, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"width: 80px; direction: rtl\">" +
		"<div id=\"first\" style=\"direction: ltr; display: inline-block; " +
		"width: 25%\">A</div><div id=\"second\" style=\"direction: ltr; " +
		"display: inline-block; width: 75%\">B</div></div>";
	const span = (id: string) => {
		const rect = document.getElementById(id)!.getBoundingClientRect();
		return [rect.left, rect.right];
	};
	expect(span("first")).toEqual([60, 80]);
	expect(span("second")).toEqual([0, 60]);
	dom.dispose();
});

test("a line or paragraph separator breaks the line and is never written", async () => {
	const LS = "\u2028";
	const PS = "\u2029";
	const RLO = "\u202e";
	const LRI = "\u2066";
	const terminal = new MockProcess({cols: 40, rows: 6});
	const wire = captureRawOutput(terminal);
	const dom = new TermDOM({transport: terminal.transport});
	const p = dom.document.createElement("p");
	p.textContent = `left${RLO}RIGHT${LS}next${LRI}iso end${PS}last`;
	const pre = dom.document.createElement("pre");
	pre.textContent = `a${LS}b${PS}c`;
	dom.document.body.append(p, pre);
	dom.document.title = `one${LS}two${PS}three`;
	await dom.attach();
	await nextFrame(dom);
	const lines = terminal
		.getPlainText()
		.split("\n")
		.map((line) => line.trimEnd());
	expect(lines.slice(0, 3)).toEqual(["leftTHGIR", "nextiso end", "last"]);
	expect(wire()).toContain("\x1b]2;onetwothree\x07");
	for (const unwritten of [LS, PS, RLO, LRI]) {
		expect(wire().includes(unwritten)).toBe(false);
	}
	await dom.dispose();
});

test("tag characters reach the terminal only in a flag", async () => {
	const terminal = new MockProcess({cols: 40, rows: 4});
	const wire = captureRawOutput(terminal);
	const dom = new TermDOM({transport: terminal.transport});
	const flag = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}";
	// A flag with no cancel tag spells nothing.
	dom.document.body.textContent =
		`a\u{E0041}\u{E0042}b ${flag} \u{1F3F4}\u{E0068}\u{E0069}`;
	await dom.attach();
	await nextFrame(dom);
	expect(wire()).toContain(flag);
	const tags = new RegExp("[\\u{E0000}-\\u{E007F}]", "u");
	expect(tags.test(wire().replace(flag, ""))).toBe(false);
	expect(wire()).toContain("ab");
	await dom.dispose();
});
