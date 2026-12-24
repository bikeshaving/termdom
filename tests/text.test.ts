import {readFileSync} from "node:fs";

import {describe, expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStringWidth, toASCIILowercase} from "../src/internal/text.ts";
import {MockProcess, nextFrame} from "./test-utils.js";
import {ORACLE_CASES, randomMixedStrings} from "./width-oracle-domain.js";

/**
 * Width drives line breaking and cell alignment, so the pure-JS width path
 * and Bun.getStringWidth have to agree exactly: if they diverge, the same
 * document renders with different wrapping on Node and Bun. The oracle's
 * answers live in a committed fixture a sufficiently new bun regenerates
 * (scripts/generate-width-oracle.ts). Under node, getStringWidth IS the
 * pure-JS path, so holding it to the fixture is the parity check; under
 * bun, getStringWidth IS the oracle, so the same run holds the fixture fresh.
 */
const oracleFixture = JSON.parse(
	readFileSync(
		new URL("./fixtures/width-oracle.json", import.meta.url),
		"utf8",
	),
) as {cases: Record<string, number>; planes?: string; mixed?: number[]};

/**
 * The fixture carries the sweeps or the sweeps do not run, so a fixture
 * regenerated without them has to fail here rather than pass by skipping.
 */
function requireSweep<T>(sweep: T | undefined, name: string): T {
	if (sweep === undefined) {
		throw new Error(
			`width-oracle.json has no ${name} sweep; regenerate it with bun scripts/generate-width-oracle.ts`,
		);
	}
	return sweep;
}

describe("getStringWidth matches the recorded oracle", () => {
	for (const [name, input] of ORACLE_CASES) {
		test(name, () => {
			expect(`${name}: ${getStringWidth(input)}`).toBe(
				`${name}: ${oracleFixture.cases[name]}`,
			);
		});
	}

	test("the fixture records both sweeps", () => {
		expect({
			planes: typeof oracleFixture.planes,
			mixed: oracleFixture.mixed?.length,
		}).toEqual({planes: "string", mixed: randomMixedStrings().length});
	});

	// The -1 runs are the sweep's exclusions, and the fixture is the only
	// authority on them: re-deriving them here would ask the running engine
	// for \p{Cn}, whose table moves with the engine's Unicode version, so
	// the same fixture would cover different codepoints on node and deno.
	test("every codepoint in the BMP and astral planes", () => {
		const widths: number[] = [];
		for (const run of requireSweep(oracleFixture.planes, "planes").split(" ")) {
			const [width, count] = run.split("*").map(Number);
			for (let i = 0; i < count; i++) {
				widths.push(width);
			}
		}
		const mismatches: string[] = [];
		for (let code = 0; code <= 0x3ffff; code++) {
			const expected = widths[code];
			if (expected === -1) {
				continue;
			}
			if (getStringWidth(String.fromCodePoint(code)) !== expected) {
				mismatches.push(`U+${code.toString(16).toUpperCase()}`);
			}
		}
		expect(mismatches).toEqual([]);
	});

	test("random strings of mixed scripts and emoji", () => {
		const mixed = requireSweep(oracleFixture.mixed, "mixed");
		const mismatches: string[] = [];
		for (const [i, input] of randomMixedStrings()) {
			if (getStringWidth(input) !== mixed[i]) {
				mismatches.push(JSON.stringify(input));
			}
		}
		expect(mismatches).toEqual([]);
	});
});

/**
 * The invariant the painter rests on: a line fragment records the range of data
 * it renders, and rendering that range gives back the characters the line
 * paints. It holds because rendering a range equals the range of the rendering
 * whenever the range begins and ends on a rendered character.
 */

/**
 * The one place getStringWidth and Bun.getStringWidth deliberately DISAGREE, and why
 * getStringWidth() gates on it: Bun.getStringWidth charges a cell per code point, so a
 * combining mark -- which renders onto the character before it and advances
 * nothing -- is counted as if it were a letter of its own.
 */
test("combining marks take the grapheme-aware path, not Bun's", () => {
	// "שָׁלוֹם": four Hebrew letters carrying three niqqud. Four cells.
	expect(getStringWidth("שָׁלוֹם")).toBe(4);
	// Arabic with harakat: five letters, three marks.
	expect(getStringWidth("مَرْحَبًا")).toBe(5);
	// Cyrillic with a combining titlo.
	expect(getStringWidth("и҃")).toBe(1);
	// And the fast path is still exact for everything without them.
	expect(getStringWidth("hello")).toBe(5);
	expect(getStringWidth("中文")).toBe(4);
});

test("Thai and Lao SARA AM add a cell to their cluster on both paths", () => {
	expect(getStringWidth("\u0e01\u0e33")).toBe(2);
	expect(getStringWidth("\u0e81\u0eb3")).toBe(2);
	// The mark sends the whole string down the grapheme-aware path.
	expect(getStringWidth("\u0e01\u0e33e\u0301")).toBe(3);
	expect(getStringWidth("\u0e81\u0eb3e\u0301")).toBe(3);
});

test("ASCII lowercase folds A to Z and leaves other letters", () => {
	expect(toASCIILowercase("Box-Row_A9")).toBe("box-row_a9");
	expect(toASCIILowercase("already-lower")).toBe("already-lower");
	expect(toASCIILowercase("KELVIN")).toBe("Kelvin");
	expect(toASCIILowercase("ÉCOLE")).toBe("École");
	expect(toASCIILowercase("XİSTANBUL")).toBe("xİstanbul");
	expect(toASCIILowercase("café")).toBe("café");
});

test("a line or paragraph separator takes no column", () => {
	expect(getStringWidth("\u2028")).toBe(0);
	expect(getStringWidth("a\u2028b\u2029c")).toBe(3);
});

test("text at font-size 0 takes no room and paints nothing", async () => {
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const shown = async (html: string): Promise<string[]> => {
		document.body.innerHTML = html;
		await nextFrame(dom);
		return dom.renderANSI().replace(/\x1b\[[0-9;]*m/g, "").trimEnd()
			.split("\n").map((row) => row.trimEnd());
	};
	// TodoMVC's toggle, whose label shows only its arrow.
	expect(
		await shown(
			"<style>#all { font-size: 0 } #all::before { content: '>'; font-size: 22px }</style>" +
				"<label id=all>Toggle All Input</label>",
		),
	).toEqual([">"]);
	expect(await shown("<p id=a style=\"font-size: 0\">hidden</p><p>next</p>"))
		.toEqual(["next"]);
	const hidden = document.getElementById("a")!;
	expect(hidden.getBoundingClientRect().height).toBe(0);
	hidden.style.fontSize = "16px";
	await nextFrame(dom);
	expect(dom.renderANSI()).toContain("hidden");
	// A control has a font size of its own, as in a browser.
	expect(
		await shown(
			"<div style=\"font-size: 0\">gone <button>ok</button> <input value=abc size=4></div>",
		),
	).toEqual(["[ ok ]abc"]);
	dom.dispose();
});
