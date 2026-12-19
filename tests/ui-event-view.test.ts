/**
 * UIEventInit.view is a `Window?` (UI Events §3.1): null, or a Window,
 * which the event's view then returns.
 */
// For the hook that fails a test the engine broke in.
import "./test-utils.js";

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";

test("an event made with its window as the view keeps it", () => {
	const term = new TermDOM();
	const {window} = term as unknown as {window: Window & typeof globalThis};
	const event = new window.MouseEvent("mousemove", {
		bubbles: true,
		view: window,
	});
	expect(event.view).toBe(window);
	expect(new window.UIEvent("x", {view: null}).view).toBe(null);
	expect(new window.KeyboardEvent("keydown").view).toBe(null);
	const init = new window.UIEvent("x");
	init.initUIEvent("y", true, false, window, 2);
	expect([
		init.type,
		init.view === window,
		init.detail,
	]).toEqual(["y", true, 2]);
	term.dispose();
});

test("a view that is no window is a TypeError, however it looks", () => {
	const term = new TermDOM();
	const {window} = term as unknown as {window: Window & typeof globalThis};
	// A proxy is how an embedder stands its own global in for the window.
	// eslint-disable-next-line no-restricted-globals
	const proxy = new Proxy(window, {});
	for (const view of [{}, window.document, proxy]) {
		expect(() => new window.MouseEvent("mousemove", {view: view as Window}))
			.toThrow(TypeError);
		expect(() =>
			new window.UIEvent("x").initUIEvent("x", false, false, view as Window, 0),
		)
			.toThrow(TypeError);
	}
	term.dispose();
});

test("initUIEvent converts its view even while the event is dispatched", () => {
	const term = new TermDOM();
	const {window, document} = term as unknown as {
		window: Window & typeof globalThis;
		document: Document;
	};
	const event = new window.UIEvent("x");
	let thrown: unknown = null;
	document.addEventListener("x", () => {
		try {
			event.initUIEvent("y", false, false, {} as Window, 0);
		} catch (error) {
			thrown = error;
		}
	});
	document.dispatchEvent(event);
	expect(thrown).toBeInstanceOf(TypeError);
	expect(event.type).toBe("x");
	term.dispose();
});
