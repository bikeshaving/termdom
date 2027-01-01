import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

type Global = typeof globalThis;

async function open(
	secureContext?: boolean,
): Promise<{dom: TermDOM; windows: Global[]}> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 12}).transport,
		html: "<iframe srcdoc='<p>in</p>'></iframe>",
		secureContext,
	});
	await nextFrame(dom);
	const frame = dom.document.querySelector("iframe")!.contentWindow!;
	return {dom, windows: [dom.window, frame as unknown as Global]};
}

test("a page and its frames are a secure context by default", async () => {
	for (const option of [undefined, true]) {
		const {dom, windows} = await open(option);
		for (const window of windows) {
			expect(window.isSecureContext).toBe(true);
			expect(window.crypto.subtle).toBeDefined();
			expect(window.crypto.randomUUID()).toHaveLength(36);
			expect(window.navigator.clipboard).toBeDefined();
			expect("ClipboardItem" in window).toBe(true);
		}
		dom.dispose();
	}
});

test("secureContext: false withholds what browsers keep for secure pages", async () => {
	const {dom, windows} = await open(false);
	dom.window.history.pushState(null, "", "#there");
	for (const window of windows) {
		expect(window.isSecureContext).toBe(false);
		expect(window.crypto.subtle).toBe(undefined);
		expect(window.crypto.randomUUID).toBe(undefined);
		expect("clipboard" in window.navigator).toBe(false);
		expect("Clipboard" in window).toBe(false);
		expect("ClipboardItem" in window).toBe(false);
		const subtle = Object.getOwnPropertyDescriptor(
			window.Crypto.prototype,
			"subtle",
		)!.get!;
		expect(subtle.call(window.crypto)).toBe(undefined);
		expect(window.crypto.getRandomValues(new Uint8Array(4))).toHaveLength(4);
		const {randomUUID} = window.Crypto.prototype;
		expect(() => randomUUID.call(window.crypto)).toThrow(TypeError);
		// A page's fallback can take the place of what is missing.
		window.crypto.randomUUID = () => "a-b-c-d-e";
		expect(window.crypto.randomUUID()).toBe("a-b-c-d-e");
	}
	dom.dispose();
});

test("only a secure page may be allowed the clipboard", async () => {
	for (const secureContext of [true, false]) {
		const {dom} = await open(secureContext);
		dom.attach();
		await nextFrame(dom);
		const status = await dom.window.navigator.permissions.query({
			name: "clipboard-write" as PermissionName,
		});
		expect(status.state).toBe(secureContext ? "prompt" : "denied");
		dom.dispose();
	}
});

test("secureContext takes only a boolean", () => {
	for (const value of ["true", 1, null]) {
		expect(() => new TermDOM({secureContext: value as unknown as boolean}))
			.toThrow(TypeError);
	}
});
