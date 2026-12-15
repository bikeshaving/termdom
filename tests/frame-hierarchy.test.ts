/**
 * Experimental: an <iframe src> another TermDOM shows. A `frame` event
 * hands the iframe out as a transport, the TermDOM that takes it is told
 * the origins it is framed in, and the two post messages to each other
 * over the transport.
 */
import {expect, test} from "@b9g/libuild/test";

import {type FrameEvent, TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame, until} from "./test-utils.js";

const PAGE = "https://page.example";
const FRAME = "https://frame.example";

function rowText(terminal: MockProcess, row: number): string {
	return (terminal as any)
		.terminal.buffer.active.getLine(row)
		.translateToString(true);
}

interface Framed {
	terminal: MockProcess;
	page: TermDOM;
	frame: HTMLIFrameElement;
	children: TermDOM[];
	events: FrameEvent[];
	dispose(): Promise<void>;
}

async function mountFramed(
	html: string,
	take: ((event: FrameEvent) => TermDOM | null) | null = (event) =>
		new TermDOM({
			transport: event.transport,
			url: event.src,
			ancestorOrigins: [PAGE],
			html: "<p>child</p>",
		}),
): Promise<Framed> {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const page = new TermDOM({transport: terminal.transport, url: `${PAGE}/`});
	const children: TermDOM[] = [];
	const events: FrameEvent[] = [];
	if (take !== null) {
		page.addEventListener("frame", (event) => {
			events.push(event);
			const child = take(event);
			if (child === null) {
				return;
			}
			event.preventDefault();
			children.push(child);
			event.waitUntil(child.attach());
		});
	}
	page.document.body.innerHTML = html;
	await page.attach();
	await nextFrame(page);
	return {
		terminal,
		page,
		frame: page.document.querySelector("iframe")!,
		children,
		events,
		dispose: async () => {
			for (const child of children) {
				await child.dispose();
			}
			await page.dispose();
		},
	};
}

const IFRAME = `<p>host</p><iframe src="${FRAME}/x" width="30" height="4"></iframe>`;

test("a frame listener's TermDOM draws in the iframe's box", async () => {
	const framed = await mountFramed(IFRAME);
	await until(() => rowText(framed.terminal, 1).includes("child"));
	expect(rowText(framed.terminal, 0)).toBe("host");
	expect(framed.events).toHaveLength(1);
	expect(framed.events[0].src).toBe(`${FRAME}/x`);
	expect(framed.events[0].element).toBe(framed.frame);
	expect(framed.frame.contentDocument).toBe(null);
	expect(() => (framed.frame.contentWindow as any).document).toThrow();
	await framed.dispose();
});

test("the framed TermDOM's parent and top stand in for the page", async () => {
	const framed = await mountFramed(IFRAME);
	await until(() => framed.children.length === 1);
	const {window} = framed.children[0];
	expect(window.parent).not.toBe(window);
	expect(window.top).toBe(window.parent);
	expect(window.frameElement).toBe(null);
	expect(window.location.ancestorOrigins.item(0)).toBe(PAGE);
	expect(() => (window.parent as any).document).toThrow();
	await framed.dispose();
});

test("messages go both ways, trusted, with the sender's origin and window", async () => {
	const framed = await mountFramed(IFRAME);
	await until(() => framed.children.length === 1);
	const {window} = framed.children[0];
	const inFrame: MessageEvent[] = [];
	const inPage: MessageEvent[] = [];
	window.addEventListener("message", (event) => inFrame.push(event));
	framed.page.window.addEventListener("message", (event) => inPage.push(event));

	framed.frame.contentWindow!.postMessage({ask: 1, none: undefined}, FRAME);
	framed.frame.contentWindow!.postMessage("to another origin", PAGE);
	await until(() => inFrame.length === 1);
	expect(inFrame[0].isTrusted).toBe(true);
	expect(inFrame[0].origin).toBe(PAGE);
	expect(inFrame[0].source).toBe(window.parent);
	expect(inFrame[0].data).toEqual({ask: 1, none: undefined});
	expect("none" in inFrame[0].data).toBe(true);

	window.parent.postMessage({answer: [1, "two"]}, PAGE);
	window.parent.postMessage("to another origin", FRAME);
	await until(() => inPage.length === 1);
	expect(inPage[0].isTrusted).toBe(true);
	expect(inPage[0].origin).toBe(FRAME);
	expect(inPage[0].source).toBe(framed.frame.contentWindow);
	expect(inPage[0].data).toEqual({answer: [1, "two"]});
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(inFrame).toHaveLength(1);
	expect(inPage).toHaveLength(1);
	await framed.dispose();
});

test("the frame's origin is the iframe's src, whatever the framed TermDOM says", async () => {
	const framed = await mountFramed(IFRAME, (event) =>
		new TermDOM({
			transport: event.transport,
			url: "https://bank.example/",
			ancestorOrigins: [PAGE],
		}));
	await until(() => framed.children.length === 1);
	const inPage: MessageEvent[] = [];
	framed.page.window.addEventListener("message", (event) => inPage.push(event));
	framed.children[0].window.parent.postMessage("hello", "*");
	await until(() => inPage.length === 1);
	expect(inPage[0].origin).toBe(FRAME);
	await framed.dispose();
});

test("a message posted before the framed TermDOM attaches is kept", async () => {
	const inPage: MessageEvent[] = [];
	const framed = await mountFramed(IFRAME, (event) => {
		const child = new TermDOM({
			transport: event.transport,
			url: event.src,
			ancestorOrigins: [PAGE],
		});
		child.window.parent.postMessage("early", PAGE);
		return child;
	});
	framed.page.window.addEventListener("message", (event) => inPage.push(event));
	await until(() => inPage.length === 1);
	expect(inPage[0].data).toBe("early");
	await framed.dispose();
});

test("the iframe's load waits for the framed document's", async () => {
	const framed = await mountFramed(IFRAME);
	let loads = 0;
	framed.frame.addEventListener("load", () => loads++);
	await until(() => framed.children.length === 1);
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(loads).toBe(0);
	const {window} = framed.children[0];
	window.dispatchEvent(new window.Event("load"));
	await until(() => loads === 1);
	await framed.dispose();
});

test("the page hears none of the keys or pastes a frame takes", async () => {
	const framed = await mountFramed(IFRAME, (event) =>
		new TermDOM({
			transport: event.transport,
			url: event.src,
			ancestorOrigins: [PAGE],
			html: '<input id="secret">',
		}));
	await until(() => framed.children.length === 1);
	const child = framed.children[0];
	const input = child.document.getElementById("secret") as HTMLInputElement;
	await until(() => rowText(framed.terminal, 1) !== "");
	input.focus();
	const heard: string[] = [];
	const {page, frame} = framed;
	for (const type of [
		"keydown",
		"keyup",
		"keypress",
		"beforeinput",
		"input",
		"paste",
	]) {
		for (const target of [page.window, page.document, frame]) {
			target.addEventListener(type, () => heard.push(type), true);
		}
	}
	frame.focus();
	await nextFrame(page);
	framed.terminal.stdin.simulateResponse("pw");
	await until(() => input.value === "pw");
	framed.terminal.stdin.simulateResponse("\x1b[200~pasted\x1b[201~");
	await until(() => input.value === "pwpasted");
	expect(heard).toEqual([]);
	await framed.dispose();
});

test("the page reads nothing of what a frame draws", async () => {
	const framed = await mountFramed(IFRAME);
	await until(() => rowText(framed.terminal, 1).includes("child"));
	const {page} = framed;
	const selection = page.window.getSelection()!;
	selection.selectAllChildren(page.document.body);
	expect(String(selection)).toBe("host");
	expect(page.document.body.innerText).toBe("host");
	expect(page.document.body.textContent).toBe("host");
	expect(page.document.elementFromPoint(2, 1)).toBe(framed.frame);
	await framed.dispose();
});

test("an embed's program posts nothing to the page", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const page = new TermDOM({transport: terminal.transport, url: `${PAGE}/`});
	const heard: MessageEvent[] = [];
	page.window.addEventListener("message", (event) => heard.push(event));
	let written = false;
	page.addEventListener("ptyembed", (event) => {
		event.preventDefault();
		const writer = event.transport.writable.getWriter();
		// {"to":0,"targetOrigin":"*","data":"forged"}
		void writer
			.write(
				"\x1b]6973;m;eyJ0byI6MCwidGFyZ2V0T3JpZ2luIjoiKiIsImRhdGEiOiJmb3JnZWQifQ==\x1b\\shown",
			)
			.then(() => (written = true));
	});
	page.document.body.innerHTML =
		'<embed type="application/x-pty" src="app" width="20" height="2">';
	await page.attach();
	await until(() => written && rowText(terminal, 0).includes("shown"));
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(heard).toEqual([]);
	await page.dispose();
});

test("a frame no listener takes is blank, and loads", async () => {
	const framed = await mountFramed(IFRAME, () => null);
	let loads = 0;
	framed.frame.addEventListener("load", () => loads++);
	framed.frame.src = `${FRAME}/y`;
	await until(() => loads === 1);
	expect(framed.events).toHaveLength(2);
	expect(framed.frame.contentDocument).toBe(null);
	await framed.dispose();
});

test("with no frame listener, an iframe's src does nothing", async () => {
	const framed = await mountFramed(IFRAME, null);
	expect(framed.frame.contentDocument!.URL).toBe("about:blank");
	expect(framed.frame.contentWindow!.location.href).toBe("about:blank");
	await framed.dispose();
});

test("removing the iframe closes the transport", async () => {
	const framed = await mountFramed(IFRAME);
	await until(() => framed.children.length === 1);
	let closed = false;
	void framed.events[0].transport.closed.then(() => (closed = true));
	framed.frame.remove();
	await until(() => closed);
	await framed.dispose();
});

test("a new src offers the frame again", async () => {
	const framed = await mountFramed(IFRAME);
	await until(() => framed.children.length === 1);
	framed.frame.src = `${FRAME}/y`;
	await until(() => framed.events.length === 2);
	expect(framed.events[1].src).toBe(`${FRAME}/y`);
	await framed.dispose();
});

test("an iframe in a closed shadow root is offered too", async () => {
	const framed = await mountFramed("<div id=host></div>");
	const root = framed.page.document.getElementById("host")!
		.attachShadow({mode: "closed"});
	root.innerHTML = IFRAME;
	await until(() => framed.events.length === 1);
	expect(framed.events[0].element).toBe(root.querySelector("iframe"));
	await framed.dispose();
});

function heardOn(port: MessagePort): MessageEvent[] {
	const heard: MessageEvent[] = [];
	port.addEventListener("message", (event) => heard.push(event));
	port.start();
	return heard;
}

test("a MessagePort posted to a frame is a working port there", async () => {
	const framed = await mountFramed(IFRAME);
	await until(() => framed.children.length === 1);
	const {window} = framed.children[0];
	const inFrame: MessageEvent[] = [];
	window.addEventListener("message", (event) => inFrame.push(event));

	const channel = new MessageChannel();
	const onPage = heardOn(channel.port1);
	framed.frame.contentWindow!.postMessage("setup", FRAME, [channel.port2]);
	await until(() => inFrame.length === 1);
	expect(inFrame[0].ports).toHaveLength(1);
	const port = inFrame[0].ports[0];
	const onFrame = heardOn(port);

	port.postMessage({from: "frame", none: undefined});
	await until(() => onPage.length === 1);
	expect(onPage[0].data).toEqual({from: "frame", none: undefined});
	channel.port1.postMessage({from: "page"});
	await until(() => onFrame.length === 1);
	expect(onFrame[0].data).toEqual({from: "page"});

	// A port over the port, as reCAPTCHA sends one with each request.
	const request = new MessageChannel();
	const answers = heardOn(request.port1);
	channel.port1.postMessage("request", [request.port2]);
	await until(() => onFrame.length === 2);
	expect(onFrame[1].ports).toHaveLength(1);
	onFrame[1].ports[0].postMessage("answer");
	await until(() => answers.length === 1);
	expect(answers[0].data).toBe("answer");
	channel.port1.close();
	request.port1.close();
	await framed.dispose();
});

test("a MessagePort a frame posts to its parent is a working port there", async () => {
	const framed = await mountFramed(IFRAME);
	await until(() => framed.children.length === 1);
	const {window} = framed.children[0];
	const inPage: MessageEvent[] = [];
	framed.page.window.addEventListener("message", (event) => inPage.push(event));

	const channel = new MessageChannel();
	const onFrame = heardOn(channel.port1);
	window.parent.postMessage("setup", {
		targetOrigin: PAGE,
		transfer: [channel.port2],
	});
	await until(() => inPage.length === 1);
	expect(inPage[0].ports).toHaveLength(1);
	const onPage = heardOn(inPage[0].ports[0]);
	inPage[0].ports[0].postMessage("to frame");
	await until(() => onFrame.length === 1);
	expect(onFrame[0].data).toBe("to frame");
	channel.port1.postMessage("to page");
	await until(() => onPage.length === 1);
	expect(onPage[0].data).toBe("to page");
	channel.port1.close();
	await framed.dispose();
});
