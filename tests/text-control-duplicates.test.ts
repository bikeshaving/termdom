/**
 * What inputs and textareas share: selections, vertical moves, and values
 * that are dates and times.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.ts";

async function open(
	html: string,
): Promise<{
	dom: TermDOM;
	document: Document;
	press(keys: string): Promise<void>;
}> {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = html;
	dom.attach();
	await nextFrame(dom);
	const press = async (keys: string): Promise<void> => {
		(terminal.stdin as any).emit("data", Buffer.from(keys));
		await inputDispatched();
		await nextFrame(dom);
	};
	return {dom, document: dom.document, press};
}

const DOWN = "\x1b[B";

test("an arrow lands between the characters of an emoji line", async () => {
	const {dom, document, press} = await open("<textarea rows=3></textarea>");
	const area = document.querySelector("textarea")!;
	area.value = "abc\n\u{1f600}\u{1f600}";
	area.focus();
	area.setSelectionRange(0, 0);
	await press(DOWN);
	expect(area.selectionStart).toBe(4);
	area.setSelectionRange(2, 2);
	await press(DOWN);
	expect(area.selectionStart).toBe(6);
	dom.dispose();
});

test("an arrow starts from where a script put the caret", async () => {
	const {dom, document, press} = await open("<textarea rows=4></textarea>");
	const area = document.querySelector("textarea")!;
	area.value = "abcd\nabcd\nabcd";
	area.focus();
	area.setSelectionRange(0, 0);
	await press(DOWN);
	expect(area.selectionStart).toBe(5);
	area.setSelectionRange(3, 3);
	await press(DOWN);
	expect(area.selectionStart).toBe(8);
	dom.dispose();
});

test("an arrow keeps its column across a shorter line", async () => {
	const {dom, document, press} = await open("<textarea rows=4></textarea>");
	const area = document.querySelector("textarea")!;
	area.value = "abcd\na\nabcd";
	area.focus();
	area.setSelectionRange(3, 3);
	await press(DOWN);
	expect(area.selectionStart).toBe(6);
	await press(DOWN);
	expect(area.selectionStart).toBe(10);
	dom.dispose();
});

test("both controls give a selection the same bounds and direction", async () => {
	const {dom, document} = await open("<input><textarea></textarea>");
	for (const name of ["input", "textarea"]) {
		const control = document.querySelector(name) as HTMLInputElement;
		control.value = "hello";
		control.setSelectionRange(4, 2, "sideways" as "none");
		expect([
			control.selectionStart,
			control.selectionEnd,
			control.selectionDirection,
		]).toEqual([2, 2, "none"]);
		control.select();
		control.setRangeText("J", 0, 1, "select");
		expect([control.value, control.selectionStart, control.selectionEnd])
			.toEqual(["Jello", 0, 1]);
	}
	const number = document.querySelector("input")!;
	number.type = "number";
	expect(number.selectionStart).toBe(null);
	expect(() => number.setSelectionRange(0, 0)).toThrow();
	dom.dispose();
});

test("a date or time that doesn't exist is no value", async () => {
	const {dom, document} = await open("<input>");
	const input = document.querySelector("input")!;
	for (const [type, kept, refused] of [
		["date", "2024-02-29", "2023-02-29"],
		["month", "2024-12", "2024-13"],
		["week", "2020-W53", "2021-W53"],
		["time", "23:59", "24:00"],
		["datetime-local", "2024-02-29T10:00", "2023-02-29T10:00"],
	]) {
		input.type = type;
		input.value = kept;
		expect([type, input.value]).toEqual([type, kept]);
		input.value = refused;
		expect([type, input.value]).toEqual([type, ""]);
	}
	dom.dispose();
});

test("dates and times step", async () => {
	const {dom, document} = await open("<input>");
	const input = document.querySelector("input")!;
	for (const [type, from, to] of [
		["date", "2024-02-28", "2024-02-29"],
		["month", "2024-12", "2025-01"],
		["week", "2020-W53", "2021-W01"],
		["time", "09:59", "10:00"],
		["datetime-local", "2024-12-31T23:59", "2025-01-01T00:00"],
	]) {
		input.type = type;
		input.value = from;
		input.stepUp();
		expect([type, input.value]).toEqual([type, to]);
		input.stepDown();
		expect([type, input.value]).toEqual([type, from]);
	}
	dom.dispose();
});
