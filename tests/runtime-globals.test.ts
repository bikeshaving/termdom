import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess} from "./test-utils.js";

// An embedder that puts the window's objects on globalThis itself, as one
// that runs pages in an isolate does, before TermDOM first reads the
// runtime's random source.
test("the window's crypto reads the runtime's after an embedder puts the window's on globalThis", () => {
	const dom = new TermDOM();
	const saved = Object.getOwnPropertyDescriptor(globalThis, "crypto");
	try {
		Object.defineProperty(globalThis, "crypto", {
			value: dom.window.crypto,
			writable: true,
			configurable: true,
		});
		expect(dom.window.crypto.randomUUID()).toHaveLength(36);
		expect(dom.window.crypto.getRandomValues(new Uint8Array(4)))
			.toHaveLength(4);
	} finally {
		if (saved !== undefined) {
			Object.defineProperty(globalThis, "crypto", saved);
		}
		dom.dispose();
	}
});

// A page's shims for these can be slow, wrong, or never call back.
test("a page that replaces the runtime's timers and clocks still draws", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const names = ["setImmediate", "performance"] as const;
	const saved = names.map((name) =>
		[name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
	const {now} = Date;
	try {
		for (const name of names) {
			Object.defineProperty(globalThis, name, {
				value: name === "performance" ? {now: () => -1e9} : () => 0,
				writable: true,
				configurable: true,
			});
		}
		Date.now = () => 0;
		dom.window.requestAnimationFrame = () => 0;
		dom.attach();
		for (const text of ["one", "two", "three"]) {
			dom.document.body.textContent = text;
			for (let tries = 0; tries < 100; tries++) {
				await new Promise((resolve) => setTimeout(resolve, 20));
				if (terminal.getPlainText().includes(text)) {
					break;
				}
			}
			expect(terminal.getPlainText()).toContain(text);
		}
	} finally {
		Date.now = now;
		for (const [name, descriptor] of saved) {
			if (descriptor !== undefined) {
				Object.defineProperty(globalThis, name, descriptor);
			}
		}
		dom.dispose();
	}
});
