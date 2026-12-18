/**
 * XMLHttpRequest loads as a window's fetch() does: checked against the
 * policy, offered to the TermDOM's "fetch" listeners, then the network.
 * A synchronous request is checked the same and waits on another thread.
 */
import {Worker} from "node:worker_threads";

import {expect, test} from "@b9g/libuild/test";

import {type FetchEvent, type SyncLoadRequest, TermDOM} from "../src/index.ts";
import {MockProcess, until} from "./test-utils.ts";

function create(
	options: {
		html?: string;
		url?: string;
		csp?: string;
		syncLoader?: {postMessage(message: SyncLoadRequest): void};
	} = {},
): TermDOM {
	return new TermDOM({
		transport: new MockProcess({cols: 40, rows: 12}).transport,
		url: "https://app.example/dir/page.html",
		...options,
	});
}

// Answers every request a listener hears with `respond`.
function answer(
	dom: TermDOM,
	respond: (request: Request) => Response | Promise<Response>,
): Request[] {
	const heard: Request[] = [];
	dom.addEventListener("fetch", (event) => {
		const request = (event as FetchEvent).request;
		heard.push(request.clone());
		(event as FetchEvent).respondWith(respond(request));
	});
	return heard;
}

const EVENTS = [
	"readystatechange",
	"loadstart",
	"progress",
	"load",
	"error",
	"abort",
	"timeout",
	"loadend",
];

function record(xhr: XMLHttpRequest): string[] {
	const seen: string[] = [];
	for (const type of EVENTS) {
		xhr.addEventListener(type, () => {
			seen.push(type === "readystatechange" ? `state ${xhr.readyState}` : type);
		});
	}
	return seen;
}

async function done(xhr: XMLHttpRequest): Promise<void> {
	let ended = false;
	xhr.addEventListener("loadend", () => {
		ended = true;
	});
	await until(() => ended);
}

interface Server {
	origin: string;
	// Each request the server heard, as "METHOD /path".
	heard(): Promise<string[]>;
	close(): Promise<void>;
}

// The server runs on a thread of its own, since the page's thread stops
// while a synchronous request waits. It echoes a request as JSON at
// /echo, redirects /redirect?to=URL, and says "hello" anywhere else.
const SERVER = `
const {createServer} = require("node:http");
const {parentPort} = require("node:worker_threads");
const heard = [];
const server = createServer((request, response) => {
	heard.push(request.method + " " + request.url);
	const url = new URL(request.url, "http://localhost");
	if (url.pathname === "/redirect") {
		response.writeHead(302, {location: url.searchParams.get("to")});
		response.end();
		return;
	}
	if (url.pathname === "/echo") {
		const chunks = [];
		request.on("data", (chunk) => chunks.push(chunk));
		request.on("end", () => {
			response.writeHead(201, "Made", {
				"content-type": "application/json",
				"x-seen": "yes",
			});
			response.end(JSON.stringify({
				method: request.method,
				headers: request.headers,
				body: Buffer.concat(chunks).toString(),
			}));
		});
		return;
	}
	response.writeHead(200, {"content-type": "text/plain"});
	response.end("hello");
});
server.listen(0, "127.0.0.1", () => {
	parentPort.postMessage({port: server.address().port});
});
parentPort.on("message", () => parentPort.postMessage({heard}));
`;

async function serve(): Promise<Server> {
	const worker = new Worker(SERVER, {eval: true});
	const next = <T>(): Promise<T> =>
		new Promise((resolve) => worker.once("message", resolve));
	const {port} = await next<{port: number}>();
	return {
		origin: `http://127.0.0.1:${port}`,
		heard: async () => {
			worker.postMessage("heard");
			return (await next<{heard: string[]}>()).heard;
		},
		close: async () => {
			await worker.terminate();
		},
	};
}

test("the window has the interfaces, and a request is an instance of them", () => {
	const dom = create();
	const window = dom.window;
	const xhr = new window.XMLHttpRequest();
	expect(xhr instanceof window.XMLHttpRequest).toBe(true);
	expect(xhr instanceof window.XMLHttpRequestEventTarget).toBe(true);
	expect(xhr instanceof window.EventTarget).toBe(true);
	expect(xhr.upload instanceof window.XMLHttpRequestUpload).toBe(true);
	expect(String(xhr)).toBe("[object XMLHttpRequest]");
	expect(window.XMLHttpRequest.DONE).toBe(4);
	expect(xhr.DONE).toBe(4);
	expect(xhr.readyState).toBe(0);
	expect(xhr.status).toBe(0);
	expect(xhr.responseText).toBe("");
	expect(xhr.response).toBe("");
	expect(xhr.responseXML).toBe(null);
	expect(xhr.getAllResponseHeaders()).toBe("");
	expect(() => (window.XMLHttpRequest as unknown as () => void)()).toThrow(
		TypeError,
	);

	class Mine extends window.XMLHttpRequest {}

	expect(new Mine() instanceof window.XMLHttpRequest).toBe(true);
	const progress = new window.ProgressEvent("progress", {
		lengthComputable: true,
		loaded: 3,
		total: 9,
	});
	expect([progress.lengthComputable, progress.loaded, progress.total])
		.toEqual([true, 3, 9]);
	expect(progress instanceof window.Event).toBe(true);
	dom.dispose();
});

test("a request goes to the fetch listener, and its events fire in order", async () => {
	const dom = create();
	const heard = answer(dom, () =>
		new Response("hello", {
			status: 200,
			statusText: "Fine",
			headers: {"content-type": "text/plain", "X-B": "2", "x-a": "1"},
		}));
	const xhr = new dom.window.XMLHttpRequest();
	const seen = record(xhr);
	let handled = 0;
	xhr.onload = (event) => {
		handled++;
		expect(event.isTrusted).toBe(true);
		expect(event instanceof dom.window.ProgressEvent).toBe(true);
		expect((event as ProgressEvent).loaded).toBe(5);
	};
	xhr.open("get", "data.txt?x=1#frag");
	xhr.send();
	await done(xhr);
	expect(heard.map((request) => `${request.method} ${request.url}`)).toEqual([
		"GET https://app.example/dir/data.txt?x=1#frag",
	]);
	expect(seen).toEqual([
		"state 1",
		"loadstart",
		"state 2",
		"state 3",
		"progress",
		"progress",
		"state 4",
		"load",
		"loadend",
	]);
	expect(handled).toBe(1);
	expect(xhr.status).toBe(200);
	expect(xhr.statusText).toBe("Fine");
	expect(xhr.responseText).toBe("hello");
	expect(xhr.response).toBe("hello");
	expect(xhr.responseURL).toBe("https://app.example/dir/data.txt?x=1");
	expect(xhr.getResponseHeader("X-A")).toBe("1");
	expect(xhr.getResponseHeader("missing")).toBe(null);
	expect(xhr.getAllResponseHeaders()).toBe(
		"content-type: text/plain\r\nx-a: 1\r\nx-b: 2\r\n",
	);
	await dom.dispose();
});

test("a body and headers are sent, forbidden headers are not", async () => {
	const dom = create();
	const bodies: string[] = [];
	const heard = answer(dom, async (request) => {
		bodies.push(await request.text());
		return new Response("");
	});
	const send = async (
		body: Parameters<XMLHttpRequest["send"]>[0],
		prepare?: (xhr: XMLHttpRequest) => void,
	): Promise<void> => {
		const xhr = new dom.window.XMLHttpRequest();
		xhr.open("POST", "/submit");
		prepare?.(xhr);
		xhr.send(body);
		await done(xhr);
	};
	await send("plain");
	await send(new URLSearchParams({a: "1", b: "2"}));
	await send(JSON.stringify({a: 1}), (xhr) => {
		xhr.setRequestHeader("Content-Type", "application/json");
		xhr.setRequestHeader("X-One", " a ");
		xhr.setRequestHeader("x-one", "b");
		xhr.setRequestHeader("Cookie", "secret");
		xhr.setRequestHeader("Sec-Thing", "1");
		xhr.setRequestHeader("Proxy-Thing", "1");
		xhr.setRequestHeader("X-HTTP-Method-Override", "TRACE");
	});
	const form = new dom.window.FormData();
	form.append("name", "value");
	await send(form);
	await send(new Uint8Array([104, 105]));
	expect(bodies[0]).toBe("plain");
	expect(heard[0].headers.get("content-type")).toBe("text/plain;charset=UTF-8");
	expect(bodies[1]).toBe("a=1&b=2");
	expect(heard[1].headers.get("content-type")).toBe(
		"application/x-www-form-urlencoded;charset=UTF-8",
	);
	expect(bodies[2]).toBe("{\"a\":1}");
	expect(heard[2].headers.get("content-type")).toBe("application/json");
	expect(heard[2].headers.get("x-one")).toBe("a, b");
	expect(heard[2].headers.has("cookie")).toBe(false);
	expect(heard[2].headers.has("sec-thing")).toBe(false);
	expect(heard[2].headers.has("proxy-thing")).toBe(false);
	expect(heard[2].headers.has("x-http-method-override")).toBe(false);
	expect(heard[3].headers.get("content-type")).toMatch(
		/^multipart\/form-data; boundary=/,
	);
	expect(bodies[3]).toContain("name=\"name\"");
	expect(bodies[4]).toBe("hi");
	// A GET sends no body.
	const xhr = new dom.window.XMLHttpRequest();
	xhr.open("GET", "/submit");
	xhr.send("ignored");
	await done(xhr);
	expect(bodies[5]).toBe("");
	await dom.dispose();
});

test("each response type reads the body its own way", async () => {
	const dom = create();
	answer(dom, (request) => {
		const path = new URL(request.url).pathname;
		if (path === "/json") {
			return new Response("{\"a\":[1,2]}", {
				headers: {"content-type": "application/json"},
			});
		}
		if (path === "/xml") {
			return new Response("<root><item id=\"1\"/></root>", {
				headers: {"content-type": "application/xml"},
			});
		}
		if (path === "/html") {
			return new Response("<!DOCTYPE html><title>T</title><p id=p>hi</p>", {
				headers: {"content-type": "text/html"},
			});
		}
		if (path === "/latin1") {
			return new Response(new Uint8Array([0xe9]), {
				headers: {"content-type": "text/plain; charset=iso-8859-1"},
			});
		}
		return new Response("not json", {headers: {"content-type": "text/plain"}});
	});
	const get = async (
		path: string,
		type: XMLHttpRequestResponseType,
		prepare?: (xhr: XMLHttpRequest) => void,
	): Promise<XMLHttpRequest> => {
		const xhr = new dom.window.XMLHttpRequest();
		xhr.open("GET", path);
		xhr.responseType = type;
		prepare?.(xhr);
		xhr.send();
		await done(xhr);
		return xhr;
	};
	expect((await get("/json", "json")).response).toEqual({a: [1, 2]});
	expect((await get("/text", "json")).response).toBe(null);
	const buffer = (await get("/text", "arraybuffer")).response as ArrayBuffer;
	expect(buffer instanceof ArrayBuffer).toBe(true);
	expect(new TextDecoder().decode(buffer)).toBe("not json");
	const blob = (await get("/json", "blob")).response as Blob;
	// Bun's Response adds a charset to a string's type.
	expect(blob.type).toMatch(/^application\/json/);
	expect(await blob.text()).toBe("{\"a\":[1,2]}");
	const typed = await get("/json", "json");
	expect(() => typed.responseText).toThrow();
	expect(() => typed.responseXML).toThrow();
	expect(typed.response).toBe(typed.response);

	const xml = await get("/xml", "");
	expect(xml.responseXML!.documentElement.localName).toBe("root");
	expect(xml.responseXML!.querySelector("item")!.getAttribute("id")).toBe("1");
	expect(xml.responseXML).toBe(xml.responseXML);
	expect((await get("/text", "")).responseXML).toBe(null);
	expect((await get("/html", "")).responseXML).toBe(null);
	const html = (await get("/html", "document")).response as Document;
	expect(html.title).toBe("T");
	expect(html.getElementById("p")!.textContent).toBe("hi");
	const overridden = await get("/text", "", (xhr) => {
		xhr.overrideMimeType("text/xml");
	});
	expect(overridden.responseXML).toBe(null);
	expect((await get("/latin1", "text")).responseText).toBe("é");
	expect(
		(await get("/latin1", "text", (xhr) => {
			xhr.overrideMimeType("text/plain; charset=utf-8");
		})).responseText,
	).toBe("�");
	await dom.dispose();
});

test("misuse throws what the standard says", () => {
	const dom = create();
	const xhr = new dom.window.XMLHttpRequest();
	const name = (run: () => void): string => {
		try {
			run();
		} catch (error) {
			return (error as Error).name;
		}
		return "nothing";
	};
	expect(name(() => xhr.send())).toBe("InvalidStateError");
	expect(name(() => xhr.setRequestHeader("a", "b"))).toBe("InvalidStateError");
	expect(name(() => xhr.open("bad method", "/"))).toBe("SyntaxError");
	expect(name(() => xhr.open("TRACE", "/"))).toBe("SecurityError");
	expect(name(() => xhr.open("GET", "http://[bad"))).toBe("SyntaxError");
	xhr.open("GET", "/");
	expect(name(() => xhr.setRequestHeader("bad name", "b"))).toBe("SyntaxError");
	expect(name(() => xhr.setRequestHeader("a", "b\nc"))).toBe("SyntaxError");
	xhr.responseType = "nonsense" as XMLHttpRequestResponseType;
	expect(xhr.responseType).toBe("");
	xhr.timeout = 5;
	expect(name(() => xhr.open("GET", "/", false))).toBe("InvalidAccessError");
	xhr.timeout = 0;
	xhr.open("GET", "/", false);
	expect(
		name(() => {
			xhr.timeout = 5;
		}),
	).toBe("InvalidAccessError");
	expect(
		name(() => {
			xhr.responseType = "json";
		}),
	).toBe("InvalidAccessError");
	dom.dispose();
});

test("a policy refuses a request before any listener hears it", async () => {
	const dom = create({csp: "connect-src https://ok.example"});
	const heard = answer(dom, () => new Response("yes"));
	const violations: string[] = [];
	dom.document.addEventListener("securitypolicyviolation", (event) => {
		violations.push((event as SecurityPolicyViolationEvent).effectiveDirective);
	});
	const refused = new dom.window.XMLHttpRequest();
	const seen = record(refused);
	refused.open("GET", "https://no.example/a");
	refused.send();
	await done(refused);
	expect(seen).toEqual(["state 1", "loadstart", "state 4", "error", "loadend"]);
	expect(refused.status).toBe(0);
	expect(refused.responseText).toBe("");
	expect(heard.length).toBe(0);
	expect(violations).toEqual(["connect-src"]);

	const allowed = new dom.window.XMLHttpRequest();
	allowed.open("GET", "https://ok.example/a");
	allowed.send();
	await done(allowed);
	expect(allowed.responseText).toBe("yes");

	// The synchronous request is refused on this thread, with no worker.
	const sync = new dom.window.XMLHttpRequest();
	sync.open("GET", "https://no.example/b", false);
	let thrown: Error | null = null;
	try {
		sync.send();
	} catch (error) {
		thrown = error as Error;
	}
	expect(thrown?.name).toBe("NetworkError");
	expect(thrown instanceof DOMException).toBe(true);
	expect(sync.readyState).toBe(4);
	expect(violations).toEqual(["connect-src", "connect-src"]);
	await dom.dispose();
});

test("abort and timeout end a request with their own events", async () => {
	const dom = create();
	let release = (): void => {};
	answer(dom, () =>
		new Promise<Response>((resolve) => {
			release = () => resolve(new Response("late"));
		}));
	const aborted = new dom.window.XMLHttpRequest();
	const seen = record(aborted);
	const upload: string[] = [];
	for (const type of ["loadstart", "abort", "loadend"]) {
		aborted.upload.addEventListener(type, () => upload.push(type));
	}
	aborted.open("POST", "/slow");
	aborted.send("body");
	aborted.abort();
	expect(seen).toEqual(["state 1", "loadstart", "state 4", "abort", "loadend"]);
	expect(upload).toEqual(["loadstart", "abort", "loadend"]);
	expect(aborted.readyState).toBe(0);
	release();
	await new Promise((resolve) => setTimeout(resolve, 10));
	expect(seen.length).toBe(5);

	const timed = new dom.window.XMLHttpRequest();
	const timedSeen = record(timed);
	timed.open("GET", "/slow");
	timed.timeout = 20;
	timed.send();
	await done(timed);
	expect(timedSeen).toEqual([
		"state 1",
		"loadstart",
		"state 4",
		"timeout",
		"loadend",
	]);
	expect(timed.readyState).toBe(4);
	expect(timed.status).toBe(0);
	await dom.dispose();
});

test("a failed load fires error, and an upload reports its end", async () => {
	const dom = create();
	answer(dom, (request) => {
		if (new URL(request.url).pathname === "/fail") {
			return Response.error();
		}
		return new Response("ok");
	});
	const failed = new dom.window.XMLHttpRequest();
	const seen = record(failed);
	failed.open("GET", "/fail");
	failed.send();
	await done(failed);
	expect(seen).toEqual(["state 1", "loadstart", "state 4", "error", "loadend"]);

	const sent = new dom.window.XMLHttpRequest();
	const upload: string[] = [];
	for (const type of ["loadstart", "progress", "load", "loadend"]) {
		sent.upload.addEventListener(type, (event) => {
			upload.push(`${type} ${(event as ProgressEvent).loaded}`);
		});
	}
	sent.open("POST", "/ok");
	sent.send("12345");
	await done(sent);
	expect(upload).toEqual(["loadstart 0", "progress 5", "load 5", "loadend 5"]);
	await dom.dispose();
});

test("a frame's request goes to the same listener", async () => {
	const dom = create({html: "<iframe srcdoc=\"<p>in</p>\"></iframe>"});
	const heard = answer(dom, () => new Response("framed"));
	const frame = dom.document.querySelector("iframe")!;
	await until(() => frame.contentWindow !== null);
	const window = frame.contentWindow as unknown as typeof globalThis;
	const xhr = new window.XMLHttpRequest();
	expect(xhr instanceof window.XMLHttpRequest).toBe(true);
	xhr.open("GET", "https://app.example/from-frame");
	xhr.send();
	await done(xhr);
	expect(xhr.responseText).toBe("framed");
	expect(heard.length).toBe(1);
	await dom.dispose();
});

test("a synchronous request waits on TermDOM's worker, which goes to the network", async () => {
	const server = await serve();
	const dom = create({url: `${server.origin}/page`});
	let heard = 0;
	dom.addEventListener("fetch", () => {
		heard++;
	});
	try {
		const xhr = new dom.window.XMLHttpRequest();
		const seen = record(xhr);
		xhr.open("GET", "/hello", false);
		xhr.send();
		expect(seen).toEqual(["state 1", "state 4", "load", "loadend"]);
		expect(xhr.status).toBe(200);
		expect(xhr.responseText).toBe("hello");
		expect(xhr.responseURL).toBe(`${server.origin}/hello`);
		expect(xhr.getResponseHeader("content-type")).toBe("text/plain");
		// No listener can run while the thread waits.
		expect(heard).toBe(0);

		const post = new dom.window.XMLHttpRequest();
		post.open("POST", "/echo", false);
		post.setRequestHeader("X-Custom", "yes");
		post.send("a=1");
		expect(post.status).toBe(201);
		expect(post.getResponseHeader("x-seen")).toBe("yes");
		const echo = JSON.parse(post.responseText) as {
			method: string;
			body: string;
			headers: Record<string, string>;
		};
		expect(echo.method).toBe("POST");
		expect(echo.body).toBe("a=1");
		expect(echo.headers["x-custom"]).toBe("yes");
		expect(echo.headers["content-type"]).toBe("text/plain;charset=UTF-8");

		const form = new dom.window.FormData();
		form.append("field", "one\ntwo");
		const posted = new dom.window.XMLHttpRequest();
		posted.open("POST", "/echo", false);
		posted.send(form);
		const formEcho = JSON.parse(posted.responseText) as {body: string};
		expect(formEcho.body).toContain("name=\"field\"\r\n\r\none\r\ntwo\r\n");

		const redirected = new dom.window.XMLHttpRequest();
		redirected.open("GET", "/redirect?to=/hello", false);
		redirected.send();
		expect(redirected.responseText).toBe("hello");
		expect(redirected.responseURL).toBe(`${server.origin}/hello`);

		const refused = new dom.window.XMLHttpRequest();
		refused.open("GET", "http://127.0.0.1:1/", false);
		let thrown: Error | null = null;
		try {
			refused.send();
		} catch (error) {
			thrown = error as Error;
		}
		expect(thrown?.name).toBe("NetworkError");
		expect(refused.status).toBe(0);
	} finally {
		await dom.dispose();
		await server.close();
	}
});

test("a synchronous redirect is checked against the policy", async () => {
	const server = await serve();
	const dom = create({
		url: `${server.origin}/page`,
		csp: `connect-src ${server.origin}`,
	});
	try {
		const xhr = new dom.window.XMLHttpRequest();
		xhr.open("GET", "/redirect?to=http://elsewhere.example/", false);
		expect(() => xhr.send()).toThrow();
		expect(await server.heard()).toEqual([
			"GET /redirect?to=http://elsewhere.example/",
		]);
	} finally {
		await dom.dispose();
		await server.close();
	}
});

const ANSWERER = `
const {parentPort} = require("node:worker_threads");
parentPort.on("message", (load) => {
	const state = new Int32Array(load.buffer, 0, 4);
	if (load.url.endsWith("/never")) {
		return;
	}
	const head = new TextEncoder().encode(JSON.stringify({
		statusText: "From the embedder",
		url: load.url,
		headers: [["content-type", "text/plain"], ["x-method", load.method]],
	}));
	const body = new TextEncoder().encode("answered " + load.url);
	load.buffer.grow(16 + head.length + body.length);
	const bytes = new Uint8Array(load.buffer);
	bytes.set(head, 16);
	bytes.set(body, 16 + head.length);
	state[1] = 203;
	state[2] = head.length;
	state[3] = body.length;
	if (Atomics.compareExchange(state, 0, 0, 1) === 0) {
		Atomics.notify(state, 0);
	}
});
`;

test("an embedder's worker answers synchronous requests in place of the network", async () => {
	const worker = new Worker(ANSWERER, {eval: true});
	const dom = create({syncLoader: worker});
	try {
		const xhr = new dom.window.XMLHttpRequest();
		xhr.open("PUT", "thing", false);
		xhr.send("x");
		expect(xhr.status).toBe(203);
		expect(xhr.statusText).toBe("From the embedder");
		expect(xhr.responseText).toBe("answered https://app.example/dir/thing");
		expect(xhr.getResponseHeader("x-method")).toBe("PUT");
	} finally {
		await dom.dispose();
		await worker.terminate();
	}
	expect(() => create({syncLoader: {} as never})).toThrow(TypeError);
});
