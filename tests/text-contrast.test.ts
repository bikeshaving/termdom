/**
 * Text that stays readable: in the terminal's own color on a background the
 * page paints, and under a border drawn over it.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess} from "./test-utils.js";

const WHITE = "255;255;255";

function draw(html: string, colorScheme: "light" | "dark"): string {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 12, rows: 4}).transport,
		cellSize: {width: 8, height: 16},
		colorDepth: 24,
		colorScheme,
	});
	dom.document.body.innerHTML = html;
	const drawn = dom.renderANSI();
	dom.dispose();
	return drawn;
}

test("default text on a light background is black in a dark terminal", () => {
	const page = "<div style=\"background: white\">text</div>";
	expect(draw(page, "dark")).toContain(`\x1b[38;2;0;0;0;48;2;${WHITE}mtext`);
	expect(draw(page, "light")).toContain(`\x1b[48;2;${WHITE}mtext`);
});

test("default text on a dark background keeps the terminal's color", () => {
	const page = "<div style=\"background: #111\">text</div>";
	for (const scheme of ["light", "dark"] as const) {
		expect(draw(page, scheme)).toContain("\x1b[48;2;17;17;17mtext");
	}
});

test("a page that opts in to dark keeps light text on a light background", () => {
	for (const scheme of ["dark", "light dark"]) {
		const style = `background: white; border: 1px solid; color-scheme: ${scheme}`;
		expect(draw(`<div style="${style}">text</div>`, "dark"))
			.not.toContain("38;2;0;0;0");
	}
});

test("default text on no background keeps the terminal's color", () => {
	for (const scheme of ["light", "dark"] as const) {
		expect(draw("text", scheme)).toMatch(/^text/);
	}
});

test("a color the page sets is kept on any background", () => {
	expect(
		draw("<div style=\"background: white; color: #eee\">text</div>", "dark"),
	)
		.toContain(`\x1b[38;2;238;238;238;48;2;${WHITE}mtext`);
});

const line = (style: string): string =>
	"<div style=\"position: relative\">abc<div style=\"position: absolute; " +
	`top: 0; left: 8px; height: 16px; ${style}"></div></div>`;

test("a border over a character marks its cell", () => {
	expect(draw(line("border-left: 1px solid"), "dark"))
		.toContain("a\x1b[49;7mb\x1b[0mc");
	expect(draw(line("border-left: 1px solid red"), "dark"))
		.toContain(`a\x1b[38;2;${WHITE};48;2;255;0;0mb\x1b[0mc`);
});

test("a border over a blank cell, or a box that hides the text, is a line", () => {
	expect(draw(line("left: 24px; border-left: 1px solid"), "dark"))
		.toContain("abc│");
	expect(
		draw(
			line("width: 16px; background: Canvas; border-left: 1px solid"),
			"dark",
		),
	).toContain("a│");
});
