/**
 * Answers the DOM gave in two places that did not agree.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess} from "./test-utils.js";

function createDocument(html = ""): Document {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.body.innerHTML = html;
	return dom.document as unknown as Document;
}

test("moveBefore() keeps a manual slot assignment", () => {
	const document = createDocument("<div id=host><b>x</b></div>");
	const host = document.querySelector("#host")!;
	const child = host.firstElementChild!;
	const root = host.attachShadow({mode: "open", slotAssignment: "manual"});
	const slot = document.createElement("slot");
	root.append(slot);
	slot.assign(child);
	document.body.moveBefore(child, null);
	expect(slot.assignedNodes()).toEqual([]);
	expect(child.assignedSlot).toBe(null);
	host.moveBefore(child, null);
	expect(slot.assignedNodes()).toEqual([child]);
	expect(child.assignedSlot).toBe(slot);
});

test("classList.add() converts a token before looking for it", () => {
	const element = createDocument("<p class=1></p>").querySelector("p")!;
	element.classList.add(1 as unknown as string, "a", "a");
	expect(element.className).toBe("1 a");
});

test("contenteditable=false does not make an element focusable", () => {
	const document =
		createDocument("<div contenteditable=false></div><p contenteditable></p>");
	document.querySelector("div")!.focus();
	expect(document.activeElement).toBe(document.body);
	document.querySelector("p")!.focus();
	expect(document.activeElement!.localName).toBe("p");
});

test("valueAsNumber and valueAsDate agree on every type", () => {
	const document = createDocument();
	for (const [type, value, number, date] of [
		["date", "2020-01-01", 1577836800000, 1577836800000],
		["month", "2020-03", 602, 1583020800000],
		["week", "2020-W02", 1578268800000, 1578268800000],
		["time", "01:30", 5400000, 5400000],
		["datetime-local", "2020-01-01T10:00", 1577872800000, null],
		["number", "1.5", 1.5, null],
		["text", "1.5", NaN, null],
	] as Array<[string, string, number, number | null]>) {
		const input = document.createElement("input");
		input.type = type;
		input.value = value;
		expect(input.valueAsNumber).toBe(number);
		expect(input.valueAsDate?.getTime() ?? null).toBe(date);
		if (!Number.isNaN(number)) {
			input.value = "";
			input.valueAsNumber = number;
			expect(input.valueAsNumber).toBe(number);
			input.valueAsNumber = NaN;
			expect(input.value).toBe(type === "range" ? "50" : "");
		}
	}
});
