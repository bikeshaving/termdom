/**
 * A page's crypto does what the runtime's does, and gives the page none of
 * the runtime's objects, so nothing a page writes there reaches the program.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {canCreateRealms} from "../src/internal/realms.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

type Global = typeof globalThis & {eval(code: string): any};

const runtime = globalThis.crypto;

async function open(): Promise<{dom: TermDOM; page: Global; frame: Global}> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 12}).transport,
		html: "<iframe srcdoc='<p>in</p>'></iframe>",
	});
	await nextFrame(dom);
	return {
		dom,
		page: dom.window as unknown as Global,
		frame: dom.document.querySelector("iframe")!.contentWindow as unknown as
			Global,
	};
}

async function rejection(promise: Promise<unknown>): Promise<any> {
	try {
		await promise;
	} catch (error) {
		return error;
	}
	throw new Error("the promise resolved");
}

const text = new TextEncoder().encode("abc");

test("digests, signatures, encryption and key wrapping match the runtime's", async () => {
	const {dom, page} = await open();
	const {subtle} = page.crypto;
	const bytes = (buffer: ArrayBuffer): number[] => [...new Uint8Array(buffer)];

	expect(bytes(await subtle.digest("SHA-256", text)))
		.toEqual(bytes(await runtime.subtle.digest("SHA-256", text)));

	const raw = new Uint8Array(32).fill(7);
	const hmac = {name: "HMAC", hash: "SHA-256"};
	const key =
		await subtle.importKey("raw", raw, hmac, true, ["sign", "verify"]);
	const signature = await subtle.sign("HMAC", key, text);
	const theirs =
		await runtime.subtle.importKey("raw", raw, hmac, true, ["sign"]);
	expect(bytes(signature))
		.toEqual(bytes(await runtime.subtle.sign("HMAC", theirs, text)));
	expect(await subtle.verify("HMAC", key, signature, text)).toBe(true);
	expect(await subtle.verify("HMAC", key, signature, raw)).toBe(false);
	expect((await subtle.exportKey("jwk", key)).kty).toBe("oct");

	const aes = await subtle.generateKey(
		{name: "AES-GCM", length: 256},
		true,
		["encrypt", "decrypt", "wrapKey", "unwrapKey"],
	);
	const gcm = {name: "AES-GCM", iv: new Uint8Array(12)};
	const secret = await subtle.encrypt(gcm, aes, text);
	expect(bytes(await subtle.decrypt(gcm, aes, secret))).toEqual([...text]);

	const wrapped = await subtle.wrapKey("raw", key, aes, gcm);
	const unwrapped = await subtle.unwrapKey(
		"raw",
		wrapped,
		aes,
		gcm,
		hmac,
		true,
		["sign"],
	);
	expect(bytes(await subtle.sign("HMAC", unwrapped, text)))
		.toEqual(bytes(signature));
	dom.dispose();
});

test("two sides of an ECDH exchange derive the same bits", async () => {
	const {dom, page, frame} = await open();
	const ecdh = {name: "ECDH", namedCurve: "P-256"};
	const make = (window: Global): Promise<CryptoKeyPair> =>
		window.crypto.subtle.generateKey(ecdh, true, ["deriveBits", "deriveKey"]);
	const ours = await make(page);
	const theirs = await make(frame);
	const one = await page.crypto.subtle.deriveBits({
		name: "ECDH",
		public: theirs.publicKey,
	}, ours.privateKey, 256);
	const other = await frame.crypto.subtle.deriveBits({
		name: "ECDH",
		public: ours.publicKey,
	}, theirs.privateKey, 256);
	expect([...new Uint8Array(one)]).toEqual([...new Uint8Array(other)]);
	const key = await page.crypto.subtle.deriveKey(
		{name: "ECDH", public: theirs.publicKey},
		ours.privateKey,
		{name: "AES-GCM", length: 256},
		false,
		["encrypt"],
	);
	expect(key.extractable).toBe(false);
	dom.dispose();
});

test("what a page writes on its crypto stays with it", async () => {
	const {dom, page, frame} = await open();
	const {subtle} = page.crypto;
	expect(page.crypto.subtle).toBe(subtle);
	expect(subtle).not.toBe(runtime.subtle);
	expect(subtle).toBeInstanceOf(page.SubtleCrypto);
	const {digest} = runtime.subtle;
	const {sign} = page.SubtleCrypto.prototype;
	subtle.digest = () => Promise.resolve(new ArrayBuffer(1));
	page.SubtleCrypto.prototype.sign = () => Promise.resolve(new ArrayBuffer(1));
	try {
		expect(runtime.subtle.digest).toBe(digest);
		expect((await runtime.subtle.digest("SHA-256", text)).byteLength).toBe(32);
		expect((await frame.crypto.subtle.digest("SHA-256", text)).byteLength)
			.toBe(32);
	} finally {
		page.SubtleCrypto.prototype.sign = sign;
	}
	dom.dispose();
});

test("a key is the page's, and a structured clone copies it", async () => {
	const {dom, page} = await open();
	const {subtle} = page.crypto;
	const key = await subtle.generateKey(
		{name: "HMAC", hash: "SHA-256"},
		false,
		["sign"],
	);
	expect(key).toBeInstanceOf(page.CryptoKey);
	expect(key).not.toBeInstanceOf(globalThis.CryptoKey);
	expect(key.type).toBe("secret");
	expect(key.algorithm.name).toBe("HMAC");
	expect(key.algorithm).toBe(key.algorithm);
	expect(key.usages).toEqual(["sign"]);
	expect(() => new page.CryptoKey()).toThrow(TypeError);
	expect(() => new page.SubtleCrypto()).toThrow(TypeError);

	const {copy} = page.structuredClone({copy: key});
	expect(copy).not.toBe(key);
	expect(copy.extractable).toBe(false);
	expect(new Uint8Array(await subtle.sign("HMAC", copy, text)))
		.toEqual(new Uint8Array(await subtle.sign("HMAC", key, text)));
	dom.dispose();
});

test("errors reject with what the runtime says", async () => {
	const {dom, page, frame} = await open();
	for (const window of [page, frame]) {
		const {subtle} = window.crypto;
		const unknown = await rejection(subtle.digest("SHA-0", text));
		expect(unknown.name).toBe("NotSupportedError");
		expect(unknown).toBeInstanceOf(window.DOMException);
		const key = await subtle.generateKey(
			{name: "AES-GCM", length: 128},
			false,
			["encrypt"],
		);
		const refused = await rejection(subtle.exportKey("raw", key));
		// Node 20 names this one InvalidAccessException.
		const own = crypto.subtle;
		const ownKey = await own.generateKey(
			{name: "AES-GCM", length: 128},
			false,
			["encrypt"],
		);
		const expected = await rejection(own.exportKey("raw", ownKey));
		expect(refused.name).toBe(expected.name);
	}
	dom.dispose();
});

test("a frame's crypto takes and gives its own realm's objects", async () => {
	if (!canCreateRealms()) {
		return;
	}
	const {dom, frame} = await open();
	expect(frame.eval("crypto.getRandomValues(new Uint8Array(4)).length")).toBe(
		4,
	);
	const own = await frame.eval(
		`(async () => {
		const pending = crypto.subtle.digest("SHA-256", new Uint8Array(3));
		const pair = await crypto.subtle.generateKey(
			{name: "ECDSA", namedCurve: "P-256"}, true, ["sign", "verify"]);
		const key = pair.publicKey;
		const made = [
			crypto.subtle, pending, await pending, pair, key, key.algorithm,
			key.usages, await crypto.subtle.exportKey("jwk", key),
		];
		let refused;
		try {
			await crypto.subtle.importKey(
				"raw", new Uint8Array(4), "HMAC", true, ["nope"]);
		} catch (error) {
			refused = error;
		}
		return [...made, refused].map((value) => value.constructor.constructor === Function);
	})()`,
	);
	expect([...own]).toEqual(Array(9).fill(true));
	dom.dispose();
});
