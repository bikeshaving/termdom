/** The lab's width question, asked of the emulator the suite uses. */
import {expect, test} from "@b9g/libuild/test";
import xtermPkg from "@xterm/headless";

import {
	readWidths,
	startsUnclustered,
	WIDTH_BYTES,
	WIDTH_CASES,
} from "../terminals/queries.ts";

test("each width case is measured by the cursor and leaves nothing behind", async () => {
	const terminal = new xtermPkg.Terminal({
		cols: 80,
		rows: 24,
		// eslint-disable-next-line acrocase/acrocase -- xterm's own option name
		allowProposedApi: true,
	});
	let reply = "";
	terminal.onData((data) => {
		reply += data;
	});
	await new Promise<void>((resolve) => terminal.write(WIDTH_BYTES, resolve));
	const widths = readWidths(reply)!;
	expect(Object.keys(widths)).toEqual(WIDTH_CASES.map(({id}) => id));
	expect(widths.ideograph).toBe(2);
	expect(widths.accented).toBe(1);
	expect(terminal.buffer.active.getLine(0)!.translateToString(true)).toBe("");
	expect(terminal.buffer.active.cursorX).toBe(0);
	terminal.dispose();
});

test("a lost reply gives no widths, not shifted ones", () => {
	const replies = WIDTH_CASES.map(() => "\x1b[1;3R");
	expect(readWidths(replies.join(""))).toBeDefined();
	expect(readWidths(replies.slice(1).join(""))).toBeUndefined();
});

test("mode 2027 is turned on only where a terminal knows it and has it off", () => {
	expect(startsUnclustered({mode2027: "\x1b[?2027;2$y"})).toBe(true);
	expect(startsUnclustered({mode2027: "\x1b[?2027;0$y"})).toBe(false);
	expect(startsUnclustered({})).toBe(false);
});
