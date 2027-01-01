/**
 * Caret movement and editing in inputs and textareas.
 */
import type {
	HTMLInputElement,
	HTMLSelectElement,
	HTMLTextAreaElement,
	TextControlEditResult,
} from "../dom.ts";
import type {Layout} from "../layout.ts";
import {_} from "../slots.ts";
import {getNextGraphemeBoundary, getPreviousGraphemeBoundary} from "../text.ts";
import {
	getAttachedDocument,
	getHTMLLocalName,
	isHTMLElementNamed,
} from "../tree.ts";

/**
 * A control's selection, without the type check authors get. Per spec
 * selectionStart is null on a number input, but the UA still needs to draw a
 * caret there. A select's is at the start of its label. Returns null for any
 * other element.
 */
export function getSelectionRecord(
	control: globalThis.Element,
): {start: number; end: number; direction: string} | null {
	const name = getHTMLLocalName(control);
	if (name === "select") {
		return {start: 0, end: 0, direction: "none"};
	}
	if (name !== "input" && name !== "textarea") {
		return null;
	}
	const {selectionStart, selectionEnd, selectionDirection} = _(
		(control as HTMLInputElement | HTMLTextAreaElement),
	).extra;
	return {
		start: selectionStart,
		end: selectionEnd,
		direction: selectionDirection,
	};
}

/**
 * The text node holding a form control's value inside its UA shadow tree,
 * or null before the tree is built. The editable text lives at
 * `[part="value"]` in the closed tree. The renderer reads it to place the
 * caret, and the editing code reads it to hit-test a point.
 */
export function getTextControlValueText(
	textControl: globalThis.Element,
): globalThis.Text | null {
	const name = getHTMLLocalName(textControl);
	return name === "input" || name === "textarea" || name === "select"
		? _(
			(textControl as
				HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement),
		).extra.valueText
		: null;
}

// With Shift the selection extends from the fixed anchor, like the
// browser's anchor/focus model. Without Shift the selection collapses at
// the target. A move never edits text.
export function moveTextControlSelection(
	value: string,
	anchor: number,
	target: number,
	shiftKey: boolean,
): TextControlEditResult {
	if (!shiftKey) {
		return createCollapsedEdit(value, target);
	}
	const clamped = Math.max(0, Math.min(target, value.length));
	return {
		value,
		start: Math.min(anchor, clamped),
		end: Math.max(anchor, clamped),
		direction: clamped < anchor ? "backward" : "forward",
	};
}

// The bounds of the line holding the caret. An input's value is one line.
// A textarea's lines are its visual lines, soft wraps included, so this
// lays out the document.
function getTextControlLineBounds(
	textControl: HTMLInputElement | HTMLTextAreaElement,
	caret: number,
): {lineStart: number; lineEnd: number} {
	const value = _(textControl).uaValue;
	if (!isHTMLElementNamed(textControl, "textarea")) {
		return {lineStart: 0, lineEnd: value.length};
	}
	const layout = _(getAttachedDocument(textControl)!).extra.layout;
	layout.performLayout();
	const visual = getTextareaVisualLines(
		textControl as HTMLTextAreaElement,
		layout,
	);
	const line = visual?.lines[getTextareaLine(visual.lines, caret)];
	return {
		lineStart: line?.startOffset ?? 0,
		lineEnd: line?.endOffset ?? value.length,
	};
}

// Handles Backspace, Delete, the horizontal arrows, Home/End and the
// readline chords, grapheme-aware. Returns null for any other key. Enter
// and vertical motion are left to the control, and printable insertion is
// a keypress action.
export function applySharedTextControlEdit(
	textControl: HTMLInputElement | HTMLTextAreaElement,
	key: string,
	shiftKey: boolean,
	ctrlKey: boolean,
	altKey: boolean,
): TextControlEditResult | null {
	const value = _(textControl).uaValue;
	const {start, end, direction} = getSelectionRecord(textControl)!;
	const backward = direction === "backward";
	const caret = backward ? start : end;
	const anchor = backward ? end : start;
	const hasSelection = start !== end;
	const deleteSelectionOr = (from: number, to: number): TextControlEditResult =>
		hasSelection
			? createCollapsedEdit(value.slice(0, start) + value.slice(end), start)
			: createCollapsedEdit(value.slice(0, from) + value.slice(to), from);

	// Moves or deletes by word: Ctrl with an arrow or Delete, as on Linux and
	// Windows, or Option with an arrow, Backspace or Delete, as on a Mac.
	// Terminals send Option as Alt. Alt+B, Alt+F, Alt+D and Ctrl+W are
	// readline's.
	if ((ctrlKey || altKey) && (key === "ArrowLeft" || key === "ArrowRight")) {
		const target = key === "ArrowLeft"
			? getWordStart(value, caret)
			: getWordEnd(value, caret);
		return moveTextControlSelection(value, anchor, target, shiftKey);
	}
	if (altKey && !ctrlKey && (key === "b" || key === "f")) {
		const target = key === "b"
			? getWordStart(value, caret)
			: getWordEnd(value, caret);
		return moveTextControlSelection(value, anchor, target, false);
	}
	if ((altKey && key === "Backspace") || (ctrlKey && key === "w")) {
		return deleteSelectionOr(getWordStart(value, caret), caret);
	}
	if (((ctrlKey || altKey) && key === "Delete") || (altKey && key === "d")) {
		return deleteSelectionOr(caret, getWordEnd(value, caret));
	}

	// The readline chords a terminal user expects: caret motion or deletion,
	// never a browser shortcut. Home, End, Ctrl+A, Ctrl+E, Ctrl+K and Ctrl+U
	// work within the caret's line.
	if (
		key === "Home" ||
		key === "End" ||
		(ctrlKey && (key === "a" || key === "e" || key === "k" || key === "u"))
	) {
		const {lineStart, lineEnd} = getTextControlLineBounds(textControl, caret);
		if (ctrlKey && key === "k") {
			return createCollapsedEdit(
				value.slice(0, caret) + value.slice(lineEnd),
				caret,
			);
		}
		if (ctrlKey && key === "u") {
			return createCollapsedEdit(
				value.slice(0, lineStart) + value.slice(caret),
				lineStart,
			);
		}
		const toStart = key === "Home" || key === "a";
		return moveTextControlSelection(
			value,
			anchor,
			toStart ? lineStart : lineEnd,
			shiftKey,
		);
	}
	if (key === "Backspace") {
		return deleteSelectionOr(getPreviousGraphemeBoundary(value, caret), caret);
	}
	if (key === "Delete" || (ctrlKey && key === "d")) {
		return deleteSelectionOr(caret, getNextGraphemeBoundary(value, caret));
	}
	const arrow = key === "ArrowLeft" || key === "ArrowRight";
	if (arrow || (ctrlKey && (key === "b" || key === "f"))) {
		const back = key === "ArrowLeft" || key === "b";
		const extend = arrow && shiftKey;
		// An arrow with a selection collapses to that edge, not one past it,
		// which is what browsers do.
		const target = hasSelection && !extend
			? (back ? start : end)
			: back
					? getPreviousGraphemeBoundary(value, caret)
					: getNextGraphemeBoundary(value, caret);
		return moveTextControlSelection(value, anchor, target, extend);
	}
	return null;
}

// Called from beforeinput, as in a browser: insertion is the keypress
// default action, and the text control's input event follows.
export function printableTextControlEdit(
	textControl: HTMLInputElement | HTMLTextAreaElement,
	text: string,
): TextControlEditResult {
	const value = _(textControl).uaValue;
	const {start, end} = getSelectionRecord(textControl)!;
	return createCollapsedEdit(
		value.slice(0, start) + text + value.slice(end),
		start + text.length,
	);
}

// Returns the start of the word before the caret. Whitespace before the caret
// is skipped, so at the end of "one two " this returns the start of "two".
export function getWordStart(value: string, caret: number): number {
	let at = caret;
	while (at > 0 && /\s/.test(value[at - 1])) {
		at--;
	}
	while (at > 0 && !/\s/.test(value[at - 1])) {
		at--;
	}
	return at;
}

/**
 * Returns the end of the word after the caret, skipping whitespace before it.
 */
export function getWordEnd(value: string, caret: number): number {
	let at = caret;
	while (at < value.length && /\s/.test(value[at])) {
		at++;
	}
	while (at < value.length && !/\s/.test(value[at])) {
		at++;
	}
	return at;
}

/** An edit result with the caret collapsed at `pos`. */
export function createCollapsedEdit(
	value: string,
	pos: number,
): TextControlEditResult {
	const clamped = Math.max(0, Math.min(pos, value.length));
	return {value, start: clamped, end: clamped, direction: "none"};
}

// A value renders as pre-wrap, so a visual line's characters are exactly
// that range of the value.
type TextareaVisualLine = {

	// The line's first character / caret slot.
	startOffset: number;

	// The caret slot AFTER the line's last character.
	endOffset: number;
};

export function getTextareaLine(
	lines: Array<{startOffset: number; endOffset: number}>,
	caret: number,
): number {
	for (let i = 0; i < lines.length; i++) {
		// endOffset is a valid caret slot on this line. A caret exactly at a
		// soft-wrap boundary belongs to the NEXT line's start: both lines claim
		// the offset and the later one wins, matching browsers.
		if (caret <= lines[i].endOffset) {
			const next = lines[i + 1];
			if (next && next.startOffset <= caret) {
				continue;
			}
			return i;
		}
	}
	return lines.length - 1;
}

// A thin text control-specific view over the shared `lineFragments` primitive,
// including the empty and trailing-newline lines. Used only by the
// control's own Home/End and vertical-motion editing. Geometry consumers
// read `lineFragments` or a `Range` directly.
export function getTextareaVisualLines(
	textControl: HTMLTextAreaElement,
	layout: Layout,
): {value: string; lines: TextareaVisualLine[]} | null {
	const valueText = getTextControlValueText(textControl);
	if (!valueText) {
		return null;
	}
	// The laid-out lines with their data ranges, including the empty lines
	// no fragment represents (an empty value, a trailing newline). This is
	// the same annotation range geometry uses, so the caret, a Range and
	// vertical navigation all agree on where an offset sits.
	const lines = layout.lineFragments(valueText);
	if (lines.length === 0) {
		return null;
	}
	return {value: valueText.data, lines};
}
