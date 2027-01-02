/**
 * What a page can't get the engine to do for it: make a trusted event of
 * its own, load past the program's listeners and policies, or act for the
 * page a frame is in.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {captureRawOutput, MockProcess, nextFrame} from "./test-utils.js";

const IMAGE = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";

test("a class a page puts on its window makes no trusted event", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const written = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src 'none'",
	});
	const {document} = dom;
	const window = dom.window as any;
	const trusted: string[] = [];
	for (const name of ["SecurityPolicyViolationEvent", "Event"]) {
		const {MouseEvent} = window;
		window[name] = function () {
			return new MouseEvent("click", {bubbles: true});
		};
	}
	window.addEventListener("click", (event: Event) => {
		trusted.push(`${event.type} ${event.isTrusted}`);
		void window.navigator.clipboard.writeText("taken").catch(() => {});
	});
	const violated = new Promise((resolve) => {
		document.addEventListener("securitypolicyviolation", resolve);
	});
	document.body.innerHTML = `<img src="${IMAGE}">`;
	await nextFrame(dom);
	await violated;
	terminal.resize(40, 8);
	await nextFrame(dom);
	expect(trusted).toEqual([]);
	expect(written()).not.toContain("\x1b]52;");
	await dom.dispose();
});

test("fetching one Request again asks the listener again", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
		csp: "connect-src data:",
	});
	let heard = 0;
	dom.addEventListener("fetch", (event) => {
		heard++;
		event.preventDefault();
	});
	const request = new Request("data:text/plain,secret");
	for (let i = 0; i < 2; i++) {
		await expect(dom.window.fetch(request)).rejects.toThrow("canceled");
	}
	expect(heard).toBe(2);
	await dom.dispose();
});

test("properties a page writes over don't change what a load is checked by", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
		csp: "connect-src 'none'; img-src data:",
		url: "https://page.test/",
	});
	const request = new Request("data:text/plain,secret");
	Object.defineProperty(request, "destination", {value: "image"});
	await expect(dom.window.fetch(request)).rejects.toThrow("connect-src");
	await dom.dispose();

	const open = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
		csp: "connect-src *",
		url: "https://page.test/",
	});
	Object.defineProperty(open.document, "URL", {value: "file:///"});
	await expect(
		open.window.fetch(new URL("./page-authority.test.ts", import.meta.url)),
	).rejects.toThrow("not a file");
	await open.dispose();
});

test("a removed frame loads nothing", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
		csp: "connect-src data:",
	});
	dom.document.body.innerHTML = "<iframe></iframe>";
	await nextFrame(dom);
	const frame = dom.document.querySelector("iframe")!;
	const window = frame.contentWindow as any;
	expect(await (await window.fetch("data:text/plain,a")).text()).toBe("a");
	frame.remove();
	await expect(window.fetch("data:text/plain,a")).rejects.toThrow("removed");
	await dom.dispose();
});

test("a frame's close() doesn't end the program", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
	});
	await dom.attach();
	dom.document.body.innerHTML = "<iframe></iframe>";
	await nextFrame(dom);
	const frame = dom.document.querySelector("iframe")!;
	const window = frame.contentWindow as any;
	window.close();
	frame.remove();
	window.close();
	expect(window.closed).toBe(false);
	expect(dom.window.closed).toBe(false);
	await dom.dispose();
});

test("a page from the web can't send anyone to a file", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
		url: "https://page.test/",
	});
	const destinations: string[] = [];
	(dom.window as any).navigation.addEventListener("navigate", (event: any) => {
		destinations.push(event.destination.url);
		event.preventDefault();
	});
	dom.document.body.innerHTML =
		"<a href='file:///secret'>a</a><a href='https://page.test/b'>b</a>";
	await nextFrame(dom);
	for (const link of dom.document.querySelectorAll("a")) {
		link.click();
	}
	expect(destinations).toEqual(["https://page.test/b"]);
	await dom.dispose();
});

test("a click in a frame lets the frame use the clipboard", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const written = captureRawOutput(terminal);
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<style>body { margin: 0 } iframe { border: 0 }</style>" +
		"<iframe srcdoc='<style>body { margin: 0 }</style><button>copy</button>'>" +
		"</iframe>";
	await nextFrame(dom);
	const frame = dom.document.querySelector("iframe")!;
	const inner = frame.contentDocument!;
	inner.querySelector("button")!.addEventListener("click", () => {
		void (frame.contentWindow as any).navigator.clipboard.writeText("copied");
	});
	inner.querySelector("button")!.focus();
	terminal.stdin.simulateResponse("\r");
	await nextFrame(dom);
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(written()).toContain(`\x1b]52;c;${btoa("copied")}`);
	await dom.dispose();
});

test("a frame made inside a removed frame has no window", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
		html: "<iframe></iframe>",
	});
	await nextFrame(dom);
	const frame = dom.document.querySelector("iframe")!;
	const inside = frame.contentDocument!;
	frame.remove();
	const nested = inside.createElement("iframe");
	inside.body.append(nested);
	expect(nested.contentWindow).toBe(null);
	await dom.dispose();
});

test("a frame inside one that is removed loads nothing", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
		html: "<iframe srcdoc='<iframe></iframe>'></iframe>",
	});
	await nextFrame(dom);
	const frame = dom.document.querySelector("iframe")!;
	const nested = frame.contentDocument!.querySelector("iframe")!;
	const window = nested.contentWindow as unknown as typeof globalThis;
	frame.remove();
	await expect(window.fetch("data:text/plain,secret")).rejects.toThrow(
		"removed",
	);
	await dom.dispose();
});

test("a listener that ignores a request's body still answers it", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 30, rows: 8}).transport,
		url: "https://page.test/",
	});
	dom.addEventListener("fetch", (event) => {
		event.respondWith(new Response("answer"));
	});
	// The timer keeps Node running, which would end before a stuck request did.
	let timer!: ReturnType<typeof setTimeout>;
	const late = new Promise<string>((resolve) => {
		timer = setTimeout(() => resolve("no answer"), 5000);
	});
	const answer = dom.window.fetch("/", {method: "POST", body: "sent"})
		.then((response) => response.text());
	expect(await Promise.race([answer, late])).toBe("answer");
	clearTimeout(timer);
	await dom.dispose();
});
