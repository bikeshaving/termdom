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

test("steps stay within a day, a range and the decimals of the step", () => {
	const input = createDocument("<input>").querySelector("input")!;
	const step = (attributes: Record<string, string>, by: number): string => {
		for (const name of input.getAttributeNames()) {
			input.removeAttribute(name);
		}
		input.value = "";
		for (const [name, value] of Object.entries(attributes)) {
			input.setAttribute(name, value);
		}
		input.value = attributes.value;
		input.stepUp(by);
		return input.value;
	};
	expect(step({type: "time", value: "23:59"}, 1)).toBe("23:59");
	expect(step({type: "time", value: "00:00"}, -1)).toBe("00:00");
	expect(step({type: "time", value: "23:58"}, 1)).toBe("23:59");
	expect(step({type: "number", value: "1", step: "1e-3"}, 1)).toBe("1.001");
	expect(step({type: "number", value: "1", step: "1.5e1"}, 1)).toBe("16");
	expect(step({type: "number", value: "5", min: "9", max: "3"}, 1)).toBe("5");
});

test("a month later than any Date has no valueAsDate", () => {
	const input = createDocument("<input type=month>").querySelector("input")!;
	input.value = "999999999-01";
	expect(input.valueAsDate).toBe(null);
});
