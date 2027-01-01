/**
 * A frame's realm.
 *
 * A browser gives each frame a JavaScript realm of its own: its own
 * Object, Array and Function, and its own copy of every interface, so an
 * array or a node made in a frame is not `instanceof` the parent's, and
 * the parent's is not the frame's. The frame's window is that realm's
 * global object. Where the runtime has node:vm, TermDOM does the same;
 * where it has none, a frame shares its parent's realm, as these tests
 * check too.
 */
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {canCreateRealms} from "../src/internal/realms.ts";
import {MockProcess, nextFrame, until} from "./test-utils.ts";

const realms = canCreateRealms();
const withRealms = realms ? test : test.skip;

function setup(srcdoc = ""): {
	dom: TermDOM;
	top: any;
	frame: any;
	document: any;
	iframe: HTMLIFrameElement;
} {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const iframe = dom.document.createElement("iframe");
	iframe.setAttribute("srcdoc", srcdoc);
	dom.document.body.append(iframe);
	return {
		dom,
		top: dom.window,
		frame: iframe.contentWindow,
		document: iframe.contentDocument,
		iframe,
	};
}

withRealms(
	"a frame's window is its own realm's global, showing its document",
	() => {
		const {dom, top, frame, document} = setup("<p>hi</p>");
		expect(frame).not.toBe(top);
		expect(frame.document).toBe(document);
		expect(document.defaultView).toBe(frame);
		expect(frame.eval("globalThis")).toBe(frame);
		expect(frame.eval("document")).toBe(document);
		dom.dispose();
	},
);

withRealms("a frame has its own intrinsics", () => {
	const {dom, frame} = setup();
	expect(frame.Array).not.toBe(Array);
	expect(frame.Object).not.toBe(Object);
	expect(frame.eval("[]") instanceof Array).toBe(false);
	expect(frame.eval("[]") instanceof frame.Array).toBe(true);
	dom.dispose();
});

withRealms(
	"a frame has its own interface objects and prototypes, with its own members",
	() => {
		const {dom, top, frame} = setup();
		for (const name of [
			"Node",
			"Element",
			"HTMLDivElement",
			"Event",
			"Document",
		]) {
			expect(frame[name]).not.toBe(top[name]);
			expect(frame[name].prototype).not.toBe(top[name].prototype);
		}
		expect(frame.Node.prototype.appendChild)
			.not.toBe(top.Node.prototype.appendChild);
		expect(Object.getPrototypeOf(frame.Node.prototype.appendChild))
			.toBe(frame.Function.prototype);
		expect(Object.getPrototypeOf(frame.EventTarget.prototype))
			.toBe(frame.Object.prototype);
		expect(Object.getPrototypeOf(frame.HTMLDivElement)).toBe(frame.HTMLElement);
		dom.dispose();
	},
);

withRealms(
	"what a frame makes is the frame's, and what the parent makes is the parent's",
	() => {
		const {dom, top, frame, document} = setup("<p id=parsed>hi</p>");
		const parsed = document.getElementById("parsed");
		expect(parsed instanceof frame.HTMLParagraphElement).toBe(true);
		expect(parsed instanceof top.HTMLParagraphElement).toBe(false);
		expect(document instanceof frame.Document).toBe(true);
		expect(document instanceof top.Document).toBe(false);

		// The method a parent finds on the frame's document is the frame's.
		const made = document.createElement("div");
		expect(made instanceof frame.HTMLDivElement).toBe(true);
		expect(made instanceof top.HTMLDivElement).toBe(false);

		const own = dom.document.createElement("div");
		expect(own instanceof top.HTMLDivElement).toBe(true);
		expect(own instanceof frame.HTMLDivElement).toBe(false);

		const event = new frame.Event("x");
		expect(event instanceof frame.Event).toBe(true);
		expect(event instanceof top.Event).toBe(false);
		expect(Object.prototype.toString.call(made)).toBe(
			"[object HTMLDivElement]",
		);
		dom.dispose();
	},
);

withRealms(
	"a bare constructor makes its node in its own realm's document",
	() => {
		const {dom, top, frame, document} = setup();
		expect(new frame.Text("t").ownerDocument).toBe(document);
		expect(new top.Text("t").ownerDocument).toBe(dom.document);
		dom.dispose();
	},
);

withRealms("a node keeps its realm when it moves to another document", () => {
	const {dom, top, frame, document} = setup();
	const div = document.createElement("div");
	div.textContent = "moved";
	dom.document.body.append(div);
	expect(div.ownerDocument).toBe(dom.document);
	expect(div instanceof frame.HTMLDivElement).toBe(true);
	expect(div instanceof top.HTMLDivElement).toBe(false);
	expect(dom.document.body.lastChild).toBe(div);
	expect(top.getComputedStyle(div).display).toBe("block");
	dom.dispose();
});

withRealms(
	"a page's subclass of a frame's interface makes the frame's objects",
	() => {
		const {dom, frame} = setup();
		const Custom = frame.eval(
			"(class Custom extends Event { constructor() { super('custom'); } })",
		);
		const event = new Custom();
		expect(event instanceof Custom).toBe(true);
		expect(event instanceof frame.Event).toBe(true);
		expect(event.type).toBe("custom");
		dom.dispose();
	},
);

withRealms("a frame's timers run in its realm", async () => {
	const {dom, frame} = setup();
	const made = await new Promise<any>((resolve) => {
		frame.setTimeout(() => resolve(new frame.Text("later")), 0);
	});
	expect(made instanceof frame.Text).toBe(true);
	expect(made.ownerDocument).toBe(frame.document);
	dom.dispose();
});

withRealms("a frame's handler attributes stay inert", async () => {
	const {dom, document} = setup(
		"<details open ontoggle=\"globalThis.__frameHandlerRan = true\"></details>",
	);
	const flags = globalThis as {__frameHandlerRan?: boolean};
	flags.__frameHandlerRan = false;
	await new Promise((resolve) => setTimeout(resolve, 0));
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(flags.__frameHandlerRan).toBe(false);
	expect(document.querySelector("details").ontoggle).toBe(null);
	dom.dispose();
});

(realms ? test.skip : test)(
	"without node:vm, a frame shares its parent's realm",
	() => {
		const {dom, top, document} = setup("<p id=parsed>hi</p>");
		expect(
			document.getElementById("parsed") instanceof top.HTMLParagraphElement,
		)
			.toBe(true);
		dom.dispose();
	},
);

withRealms("a frame's window knows the frames it is in", () => {
	const {dom, top, frame, iframe} = setup();
	expect(frame.parent).toBe(top);
	expect(frame.top).toBe(top);
	expect(frame.frameElement).toBe(iframe);
	expect(top.length).toBe(1);
	expect(top[0]).toBe(frame);
	expect(top.parent).toBe(top);
	expect(top.frameElement).toBe(null);
	iframe.remove();
	expect(top.length).toBe(0);
	expect(top[0]).toBe(undefined);
	expect(frame.parent).toBe(frame);
	dom.dispose();
});

withRealms("a frame of a frame has both above it", () => {
	const {dom, top, frame} = setup();
	const inner = frame.document.createElement("iframe");
	frame.document.body.append(inner);
	expect(inner.contentWindow.parent).toBe(frame);
	expect(inner.contentWindow.top).toBe(top);
	expect(frame[0]).toBe(inner.contentWindow);
	dom.dispose();
});

withRealms(
	"a frame showing srcdoc has the origin of the window it is in",
	() => {
		const dom = new TermDOM({
			transport: new MockProcess().transport,
			url: "https://example.com/inbox",
		});
		const iframe = dom.document.createElement("iframe");
		iframe.setAttribute("srcdoc", "<p>hi</p>");
		dom.document.body.append(iframe);
		expect((iframe.contentWindow as any).origin).toBe("https://example.com");
		dom.dispose();
	},
);

withRealms(
	"a message is cloned into the realm it lands in, from the window that posted it",
	async () => {
		const {dom, top, frame} = setup();
		const heard = new Promise<any>((resolve) => {
			frame.addEventListener("message", resolve, {once: true});
		});
		frame.postMessage({list: [1, 2], when: new Date(0)}, "*");
		const event = await heard;
		expect(event.source).toBe(top);
		expect(event instanceof frame.MessageEvent).toBe(true);
		expect(event.data instanceof frame.Object).toBe(true);
		expect(event.data.list instanceof frame.Array).toBe(true);
		expect(event.data.when instanceof frame.Date).toBe(true);
		expect(event.data.list).toEqual([1, 2]);
		dom.dispose();
	},
);

withRealms(
	"a frame's code posts to its parent as the frame, and hears the reply",
	async () => {
		const {dom, top, frame} = setup();
		const replies: any[] = [];
		top.addEventListener("message", (event: any) => {
			replies.push([event.source === frame, event.data]);
			if (event.data === "ping") {
				event.source.postMessage("pong", "*");
			}
		});
		frame.eval(
			"addEventListener('message', (event) => { globalThis.heard = event.data; })",
		);
		frame.eval("setTimeout(() => parent.postMessage('ping', '*'), 0)");
		await until(() => frame.heard !== undefined);
		expect(frame.heard).toBe("pong");
		expect(replies).toEqual([[true, "ping"]]);
		dom.dispose();
	},
);

withRealms("a message for another origin does not land", async () => {
	const {dom, frame} = setup();
	let heard = false;
	frame.addEventListener("message", () => {
		heard = true;
	});
	frame.postMessage("secret", "https://elsewhere.example");
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(heard).toBe(false);
	expect(() => frame.postMessage("x", "not a url")).toThrow();
	dom.dispose();
});

withRealms(
	"a frame's fetch is held to the policy and offered to the fetch listeners",
	async () => {
		const dom = new TermDOM({
			transport: new MockProcess().transport,
			csp: "connect-src https://allowed.example",
		});
		const seen: string[] = [];
		dom.addEventListener("fetch", (event) => {
			seen.push(event.request.url);
			event.respondWith(new Response("answered"));
		});
		const iframe = dom.document.createElement("iframe");
		dom.document.body.append(iframe);
		const frame = iframe.contentWindow as any;
		const response = await frame.fetch("https://allowed.example/data");
		expect(await response.text()).toBe("answered");
		await expect(frame.fetch("https://blocked.example/data")).rejects.toThrow();
		expect(seen).toEqual(["https://allowed.example/data"]);
		dom.dispose();
	},
);

withRealms(
	"a removed frame's timers stop, and so do the timers of a frame inside it",
	async () => {
		const {dom, frame, iframe} = setup("<iframe></iframe>");
		const inner = frame.document.querySelector("iframe").contentWindow;
		const outer = {ticks: 0};
		const nested = {ticks: 0};
		frame.counter = outer;
		inner.counter = nested;
		frame.eval("setInterval(() => counter.ticks++, 1)");
		inner.eval("setInterval(() => counter.ticks++, 1)");
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(outer.ticks).toBeGreaterThan(0);
		expect(nested.ticks).toBeGreaterThan(0);
		iframe.remove();
		const ticks = [outer.ticks, nested.ticks];
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect([outer.ticks, nested.ticks]).toEqual(ticks);
		dom.dispose();
	},
);

withRealms("disposing stops the timers of the frames shown", async () => {
	const {dom, frame} = setup();
	const counter = {ticks: 0};
	frame.counter = counter;
	frame.eval("setInterval(() => counter.ticks++, 1)");
	await new Promise((resolve) => setTimeout(resolve, 20));
	await dom.dispose();
	const ticks = counter.ticks;
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(counter.ticks).toBe(ticks);
});

withRealms(
	"an ImageData posted to a frame has the frame's pixels",
	async () => {
		const {dom, top, frame} = setup();
		const heard = new Promise<any>((resolve) => {
			frame.addEventListener("message", resolve, {once: true});
		});
		frame.postMessage(new top.ImageData(new Uint8ClampedArray(4), 1, 1), "*");
		const event = await heard;
		expect(event.data instanceof frame.ImageData).toBe(true);
		expect(event.data.data instanceof frame.Uint8ClampedArray).toBe(true);
		expect(event.data.data.buffer instanceof frame.ArrayBuffer).toBe(true);
		dom.dispose();
	},
);

withRealms(
	"a frame's code posts as the frame from eval, a promise job and an await",
	async () => {
		const {dom, top, frame} = setup();
		const heard: string[] = [];
		top.addEventListener("message", (event: any) => {
			heard.push(`${event.data} ${event.source === frame ? "frame" : "top"}`);
		});
		frame.eval("parent.postMessage('eval', '*')");
		frame.eval("Promise.resolve().then(() => parent.postMessage('then', '*'))");
		frame.eval(
			"(async () => { await null; parent.postMessage('await', '*') })()",
		);
		frame.eval("setTimeout(() => postMessage('own', '*'))");
		frame.eval(
			"addEventListener('ping', async () => { await null; parent.postMessage('listener', '*') })",
		);
		frame.dispatchEvent(new frame.Event("ping"));
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(heard.sort()).toEqual([
			"await frame",
			"eval frame",
			"listener frame",
			"then frame",
		]);
		dom.dispose();
	},
);

withRealms(
	"the parent's listener, run from a frame's async code, posts as the parent",
	async () => {
		const {dom, top, frame} = setup();
		const heard: string[] = [];
		frame.addEventListener("message", (event: any) => {
			heard.push(event.source === top ? "top" : "frame");
		});
		top.document.body.addEventListener("click", () => {
			frame.postMessage("from the parent", "*");
		});
		frame.eval("(async () => { await null; parent.document.body.click() })()");
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(heard).toEqual(["top"]);
		dom.dispose();
	},
);

withRealms("a frame's own eval keeps the scope it is called in", () => {
	const {dom, frame} = setup();
	expect(
		frame.eval("(function () { const local = 42; return eval('local'); })()"),
	).toBe(42);
	expect(frame.eval("[]") instanceof frame.Array).toBe(true);
	expect(frame.eval("globalThis")).toBe(frame);
	dom.dispose();
});

withRealms("a frame's own functions and clones are the frame's", () => {
	const {dom, frame} = setup();
	expect(
		frame.eval(
			"[setTimeout, queueMicrotask, structuredClone, fetch, atob, Image]" +
				".every((value) => value instanceof Function)",
		),
	).toBe(true);
	expect(frame.eval("structuredClone({list: [1]}).list instanceof Array"))
		.toBe(true);
	if (typeof Float16Array === "function") {
		expect(frame.eval("structuredClone(new Float16Array(2)).length")).toBe(2);
	}
	expect(frame.eval("structuredClone(new DOMRect(1, 2)) instanceof DOMRect"))
		.toBe(true);
	expect(
		frame.eval(
			"const buffer = new ArrayBuffer(4);" +
				"[structuredClone(buffer, {transfer: [buffer]}) instanceof ArrayBuffer, buffer.byteLength]",
		),
	).toEqual([true, 0]);
	expect(() => frame.eval("fetch.call({}, 'x')")).toThrow();
	dom.dispose();
});

withRealms(
	"a message to a frame removed before it lands is dropped",
	async () => {
		const {dom, frame, iframe} = setup();
		let heard = false;
		frame.addEventListener("message", () => {
			heard = true;
		});
		frame.postMessage("late", "*");
		iframe.remove();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(heard).toBe(false);
		dom.dispose();
	},
);

withRealms("a frame's stylesheet errors are its own realm's", () => {
	const {dom, frame} = setup();
	const other = new TermDOM({transport: new MockProcess().transport});
	expect(() => {
		frame.document.adoptedStyleSheets = [{}];
	}).toThrow(frame.TypeError);
	other.dispose();
	dom.dispose();
});

test("an iframe in a document with no window has no document or window, and gains them in one that has", () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	const bare = dom.document.implementation.createHTMLDocument("");
	const iframe = bare.createElement("iframe");
	bare.body.append(iframe);
	expect(bare.defaultView).toBe(null);
	expect(iframe.contentDocument).toBe(null);
	expect(iframe.contentWindow).toBe(null);
	dom.document.body.append(iframe);
	expect(iframe.contentDocument).not.toBe(null);
	expect((iframe.contentWindow as any).parent).toBe(dom.window);
	dom.dispose();
});

const bun = (globalThis as {Bun?: unknown}).Bun === undefined
	? null
	: process.execPath;

(bun === null ? test.skip : test)(
	"without node:vm, a frame has a whole window with the engine's built-ins",
	async () => {
		const script = fileURLToPath(
			new URL("./frame-without-vm.ts", import.meta.url),
		);
		const output = await new Promise<string>((resolve) => {
			const child = spawn(
				bun!,
				[script],
				{stdio: ["ignore", "pipe", "inherit"]},
			);
			let text = "";
			child.stdout!.setEncoding("utf8");
			child.stdout!.on("data", (chunk: string) => {
				text += chunk;
			});
			child.on("close", () => resolve(text));
		});
		expect(JSON.parse(output)).toEqual({
			realms: false,
			builtins: true,
			timers: "function",
			parent: true,
			frameElement: true,
			document: true,
			display: "block",
			pageNodes: true,
			upgraded: true,
			drawn: true,
		});
	},
);

test("a form made after a frame's window still finds its controls", async () => {
	const dom =
		new TermDOM({html: "<div id=x></div><iframe srcdoc='<p>hi'></iframe>"});
	const {document} = dom;
	await nextFrame(dom);
	const frame = document.querySelector("iframe")!;
	expect(frame.contentWindow!.document).toBeTruthy();
	document.getElementById("x")!.innerHTML =
		"<form id=v><input name=q></form>";
	const input = document.querySelector("input");
	const parsed = document.getElementById("v") as any;
	expect(parsed.q).toBe(input);
	expect(parsed[0]).toBe(input);
	const made = document.createElement("form") as any;
	made.innerHTML = "<input name=q>";
	expect(made.q).toBe(made.firstChild);
	expect(made).toBeInstanceOf(dom.window.HTMLFormElement);
	await dom.dispose();
});

test("a window's frames are its own indexed properties, and leave arrays fast", async () => {
	const {dom, top, frame, iframe} = setup("<iframe></iframe>");
	await nextFrame(dom);
	expect(Object.hasOwn(top, "0")).toBe(true);
	expect(top[0]).toBe(frame);
	expect(1 in top).toBe(false);
	expect(frame[0]).toBe(
		iframe.contentDocument!.querySelector("iframe")!.contentWindow,
	);
	if (process.versions.bun !== undefined) {
		// An indexed accessor on a prototype gives every array in its realm slow
		// storage, for good.
		const {describe} = await import("bun:jsc" as string);
		expect(describe([1, {}])).not.toContain("SlowPut");
		if (realms) {
			expect(describe(frame.eval("[1, {}]"))).not.toContain("SlowPut");
		}
	}
	iframe.remove();
	expect(0 in top).toBe(false);
	dom.dispose();
});

test("an iframe goes in where the page fixed its index on the window", async () => {
	const {dom, top} = setup("<p>x</p>");
	await nextFrame(dom);
	Object.defineProperty(top, 0, {value: "fixed"});
	const iframe = dom.document.createElement("iframe");
	dom.document.body.append(iframe);
	expect(iframe.contentWindow).not.toBe(null);
	expect(top[0]).toBe("fixed");
	iframe.remove();
	expect(top[0]).toBe("fixed");
	dom.dispose();
});

test("a window's frames follow iframes as they join, move and leave", () => {
	const {document, window} = new TermDOM({
		transport: new MockProcess().transport,
	});
	const page = window as any;
	expect(page.length).toBe(0);
	document.body.innerHTML =
		"<div><iframe id=a></iframe></div><p><iframe id=b></iframe></p>";
	const [a, b] = document.querySelectorAll("iframe");
	expect([page.length, page[0], page[1]]).toEqual([
		2,
		a.contentWindow,
		b.contentWindow,
	]);

	document.body.prepend(b);
	expect(page[0] === b.contentWindow).toBe(true);
	expect(page[1] === a.contentWindow).toBe(true);
	(document.body as any).moveBefore(b, null);
	expect(page[0] === a.contentWindow).toBe(true);
	expect(page[1] === b.contentWindow).toBe(true);

	const host = document.createElement("div");
	host.attachShadow({mode: "open"}).innerHTML = "<iframe></iframe>";
	document.body.append(host);
	expect(page.length).toBe(2);
	const inner = host.shadowRoot!.querySelector("iframe");
	(document.body as any).moveBefore(inner, null);
	expect(page.length).toBe(3);
	expect(page[2] === undefined).toBe(false);
	(host.shadowRoot as any).moveBefore(inner, null);
	expect(page.length).toBe(2);
	expect(page[2]).toBe(undefined);

	a.parentElement!.remove();
	expect(page.length).toBe(1);
	expect(page[0] === b.contentWindow).toBe(true);
	expect(page[1]).toBe(undefined);
	document.documentElement.remove();
	expect(page.length).toBe(0);
});

test("a connected callback sees the iframes inserted with it", () => {
	const {document, window} = new TermDOM({
		transport: new MockProcess().transport,
	});
	const page = window as any;
	const seen: number[] = [];
	page.customElements.define(
		"x-counter",
		class extends page.HTMLElement {
			connectedCallback(): void {
				seen.push(page.length);
			}
		},
	);
	expect(page.length).toBe(0);
	document.body.innerHTML = "<x-counter></x-counter><iframe></iframe>";
	const fragment = document.createDocumentFragment();
	fragment.append(
		document.createElement("x-counter"),
		document.createElement("iframe"),
	);
	document.body.append(fragment);
	expect(seen).toEqual([1, 2]);
});

withRealms(
	"what the engine makes for a frame is of the frame's realm",
	async () => {
		const {dom, top, frame, document} = setup("<p class='a b'>hi</p>");
		const own = await frame.eval(
			`(async () => {
		const p = document.querySelector("p");
		const caught = (run) => {
			try {
				run();
			} catch (error) {
				return error;
			}
		};
		const write = navigator.clipboard.writeText("x");
		const defined = customElements.whenDefined("x-a");
		const loading = fetch("nowhere:x");
		const records = await new Promise((resolve) => {
			new MutationObserver(resolve).observe(p, {attributes: true});
			p.id = "changed";
		});
		return {
			names: p.getAttributeNames() instanceof Array,
			path: new Event("x").composedPath() instanceof Array,
			sheets: document.adoptedStyleSheets instanceof Array,
			records: records instanceof Array,
			json: p.getBoundingClientRect().toJSON() instanceof Object,
			arity: caught(() => p.appendChild()) instanceof TypeError,
			type: caught(() => p.appendChild({})) instanceof TypeError,
			dom: caught(() => p.querySelector("<")) instanceof DOMException,
			write: write instanceof Promise,
			denied: (await write.catch((error) => error)) instanceof DOMException,
			defined: defined instanceof Promise,
			same: defined === customElements.whenDefined("x-a"),
			loading: loading instanceof Promise,
			refused: (await loading.catch((error) => error)) instanceof TypeError,
		};
	})()`,
		);
		for (const [name, value] of Object.entries(own)) {
			expect(`${name} ${value}`).toBe(`${name} true`);
		}

		// A frame's live list of sheets is still the one its page changes.
		frame.eval(
			`{
		const sheet = new CSSStyleSheet();
		document.adoptedStyleSheets.push(sheet);
	}`,
		);
		expect(document.adoptedStyleSheets.length).toBe(1);

		// The page's own objects are left as they are on their way through.
		const detail = [1];
		const event = new frame.CustomEvent("x", {detail});
		expect(event.detail).toBe(detail);
		expect(detail instanceof Array).toBe(true);
		expect(dom.document.body.getAttributeNames() instanceof Array).toBe(true);
		expect(top.customElements.whenDefined("x-b") instanceof Promise).toBe(true);
		dom.dispose();
	},
);
