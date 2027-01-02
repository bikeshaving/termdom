/**
 * <embed type="application/x-pty">: a command run in a pseudo-terminal and
 * drawn in the embed's box. A fake spawner stands in for the runtime's
 * pseudo-terminal, so these run where the runtime has none.
 */
import {expect, test} from "@b9g/libuild/test";

import {type PTYClipboardReadEvent, TermDOM} from "../src/index.ts";
import {toBase64} from "../src/internal/base64.ts";
import {encodePNG} from "../src/internal/imagecodecs.ts";
import {getPlaceholder} from "../src/internal/kitty.ts";
import {
	encodeKey,
	findSpawner,
	type PTYProcess,
	type PTYSpawner,
	type PTYSpawnOptions,
	replaceSpawner,
} from "../src/internal/pty.ts";
import {_} from "../src/internal/slots.ts";
import {getClusterWidths} from "../src/internal/tree.ts";
import {encodeWithGhostty} from "./ghostty-oracle.ts";
import {
	captureRawOutput,
	MockProcess,
	nextFrame,
	scriptReplies,
	until,
} from "./test-utils.js";

interface FakeChild {
	command: string;
	options: PTYSpawnOptions;
	written: string[];
	sizes: Array<[number, number]>;
	killed: boolean;
}

function fakeSpawner(): {spawn: PTYSpawner; children: FakeChild[]} {
	const children: FakeChild[] = [];
	const spawn: PTYSpawner = (command, options): PTYProcess => {
		const child: FakeChild = {
			command,
			options,
			written: [],
			sizes: [[options.cols, options.rows]],
			killed: false,
		};
		children.push(child);
		return {
			write: (data) => child.written.push(data),
			resize: (cols, rows) => child.sizes.push([cols, rows]),
			kill: () => {
				child.killed = true;
			},
		};
	};
	return {spawn, children};
}

async function mount(
	html: string,
	pty: "none" | "shell" | PTYSpawner,
): Promise<{
	dom: TermDOM;
	terminal: MockProcess;
	document: Document;
	heard: string[];
}> {
	replaceSpawner(typeof pty === "function" ? pty : null);
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		ptyEmbeds: typeof pty === "function" ? "shell" : pty,
	});
	const heard: string[] = [];
	for (const type of ["load", "error", "close"]) {
		dom.document.addEventListener(type, () => heard.push(type), true);
	}
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	return {dom, terminal, document: dom.document, heard};
}

function rowText(terminal: MockProcess, row: number): string {
	return (terminal as any)
		.terminal.buffer.active.getLine(row)
		.translateToString(true);
}

function fgAt(terminal: MockProcess, col: number, row: number): number {
	const at = (terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	return at.isFgRGB() ? at.getFgColor() : -1;
}

function bgAt(terminal: MockProcess, col: number, row: number): number {
	const at = (terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	return at.isBgRGB() ? at.getBgColor() : -1;
}

async function send(terminal: MockProcess, data: string): Promise<void> {
	(terminal.stdin as any).emit("data", Buffer.from(data));
	await new Promise((resolve) => setTimeout(resolve, 30));
}

async function settle(dom: TermDOM): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 30));
	await nextFrame(dom);
}

test("an embed disposed with its page before its error is due fires none", async () => {
	replaceSpawner(null);
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport, ptyEmbeds: "none"});
	const heard: string[] = [];
	dom.document.addEventListener("error", () => heard.push("error"), true);
	dom.document.body.innerHTML =
		`<embed type="application/x-pty" src="top" width="10" height="3">`;
	await dom.dispose();
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(heard).toEqual([]);
});

async function errorMessages(
	html: string,
	pty: "none" | "shell",
): Promise<{dom: TermDOM; messages: string[]}> {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom =
		new TermDOM({transport: terminal.transport, ptyEmbeds: pty, html});
	const messages: string[] = [];
	dom.window.addEventListener("error", () => messages.push("window error"));
	dom.document.addEventListener(
		"error",
		(event) => messages.push((event as ErrorEvent).message),
		true,
	);
	await until(() => messages.length > 0);
	await nextFrame(dom);
	return {dom, messages};
}

test("without the ptyEmbeds option, an embed runs nothing and fires an error that says why", async () => {
	replaceSpawner(null);
	const {dom: quiet, messages} = await errorMessages(
		`<embed type="application/x-pty" src="top">`,
		"none",
	);
	expect(messages).toEqual(['The ptyEmbeds option is "none"']);
	await quiet.dispose();
	const {dom, document, heard} = await mount(
		`<embed type="application/x-pty" src="top" width="10" height="3">`,
		"none",
	);
	const embed = document.querySelector("embed")!;
	await until(() => heard.length > 0);
	expect(heard).toEqual(["error"]);
	expect(embed.getBoundingClientRect().width).toBe(0);
	expect(embed.tabIndex).toBe(0);
	await dom.dispose();
});

for (const policy of [
	"object-src 'none'",
	"object-src",
	"object-src 'none' 'NONE'",
	"default-src; img-src data:",
]) {
	test(`the policy "${policy}" keeps an embed's program from running`, async () => {
		const {spawn, children} = fakeSpawner();
		replaceSpawner(spawn);
		const {dom, messages} = await errorMessages(
			`<head><meta http-equiv="Content-Security-Policy" content="${policy}"></head>` +
				`<body><embed type="application/x-pty" src="top"></body>`,
			"shell",
		);
		expect(messages).toEqual(["The Content-Security-Policy forbids it"]);
		expect(children).toEqual([]);
		await dom.dispose();
	});
}

test("an embed a policy forbids has no program to post to, and reports the violation once", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount("", spawn);
	const meta = document.createElement("meta");
	meta.httpEquiv = "Content-Security-Policy";
	meta.content = "object-src 'none'";
	document.head.append(meta);
	const heard: string[] = [];
	document.addEventListener("securitypolicyviolation", (event) =>
		heard.push((event as SecurityPolicyViolationEvent).effectiveDirective),
	);
	const embed = document.createElement("embed");
	embed.type = "application/x-pty";
	embed.src = "top";
	embed.addEventListener("error", (event) =>
		heard.push((event as ErrorEvent).message),
	);
	document.body.append(embed);
	let thrown = "nothing thrown";
	try {
		embed.postMessage("x");
	} catch (error) {
		thrown = (error as DOMException).name;
	}
	expect(thrown).toBe("InvalidStateError");
	await until(() => heard.length > 1);
	await settle(dom);
	expect(heard).toEqual([
		"object-src",
		"The Content-Security-Policy forbids it",
	]);
	expect(children).toEqual([]);
	await dom.dispose();
});

test("postMessage is an enumerable member of every embed", async () => {
	const {dom} = await mount("", "none");
	const descriptor = Object.getOwnPropertyDescriptor(
		dom.window.HTMLEmbedElement.prototype,
		"postMessage",
	)!;
	expect([descriptor.enumerable, typeof descriptor.value]).toEqual([
		true,
		"function",
	]);
	await dom.dispose();
});

test("a program that cannot start fires error on its embed and nothing on the window", async () => {
	replaceSpawner(() => {
		throw new Error("no such shell");
	});
	const {dom, messages} = await errorMessages(
		`<embed type="application/x-pty" src="top">`,
		"shell",
	);
	expect(messages).toEqual(["no such shell"]);
	await dom.dispose();
});

test("a pty embed's src reads back as the command it was given", async () => {
	const {spawn} = fakeSpawner();
	replaceSpawner(spawn);
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		ptyEmbeds: "shell",
		url: "file:///home/user/app/",
	});
	const pty = dom.document.createElement("embed");
	pty.type = "application/x-pty";
	pty.src = "vim 'notes.txt'";
	const plain = dom.document.createElement("embed");
	plain.src = "image.svg";
	expect(pty.src).toBe("vim 'notes.txt'");
	expect(plain.src).toBe("file:///home/user/app/image.svg");
	await dom.dispose();
});

test("the program starts at the embed's size and its screen is drawn", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<p>above</p><embed type="application/x-pty" src="top -o cpu" width="12" height="3">`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	expect(children.length).toBe(1);
	expect(children[0].command).toBe("top -o cpu");
	expect([children[0].options.cols, children[0].options.rows]).toEqual([12, 3]);
	children[0].options.onData("\x1b[31mred\x1b[0m\r\nnext");
	await settle(dom);
	await until(() => rowText(terminal, 1).includes("red"));
	expect(rowText(terminal, 1)).toBe("red");
	expect(rowText(terminal, 2)).toBe("next");
	expect(fgAt(terminal, 0, 1)).toBe(0xcd0000);
	const box = embed.getBoundingClientRect();
	expect([box.width, box.height]).toEqual([12, 3]);
	await dom.dispose();
	expect(children[0].killed).toBe(true);
});

test("black from the program stays black", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal} = await mount(
		`<embed type="application/x-pty" src="top" width="12" height="3">`,
		spawn,
	);
	children[0].options.onData(
		"\x1b[38;2;0;0;0;48;2;246;246;239mtitle\x1b[0m\r\n" +
			"\x1b[37;48;5;16mdark\x1b[0m",
	);
	await settle(dom);
	await until(() => rowText(terminal, 1).includes("dark"));
	expect(fgAt(terminal, 0, 0)).toBe(0x000000);
	expect(bgAt(terminal, 0, 0)).toBe(0xf6f6ef);
	expect(bgAt(terminal, 0, 1)).toBe(0x000000);
	await dom.dispose();
});

test("the program is resized to the embed's box", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="top" style="display: block; width: 30px; height: 5px">`,
		spawn,
	);
	await settle(dom);
	expect(children[0].sizes.at(-1)).toEqual([30, 5]);
	document.querySelector("embed")!.style.width = "20px";
	await settle(dom);
	expect(children[0].sizes.at(-1)).toEqual([20, 5]);
	await dom.dispose();
});

test("a program's screen is at most a thousand cells each way, however large its box", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom} = await mount(
		`<embed type="application/x-pty" src="top" width="3000000" height="3000000"><p>after</p>`,
		spawn,
	);
	await settle(dom);
	expect(dom.document.querySelector("p")).not.toBe(null);
	for (const [cols, rows] of children[0].sizes) {
		expect(cols).toBeLessThanOrEqual(1000);
		expect(rows).toBeLessThanOrEqual(1000);
	}
	await dom.dispose();
});

test("a program starts at the size its box is laid out at, and hears what was posted before", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount("<p>above</p>", spawn);
	const embed = document.createElement("embed");
	embed.type = "application/x-pty";
	embed.style.cssText = "display: block; width: 30px; height: 5px";
	embed.src = "vim";
	document.body.append(embed);
	embed.postMessage("i");
	await settle(dom);
	expect(children[0].sizes).toEqual([[30, 5]]);
	expect(children[0].written).toEqual(["i"]);
	await dom.dispose();
});

test("a height alone leaves the embed its natural width, in a flex column too", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom} = await mount(
		`<div style="display: flex; flex-direction: column; height: 6px">` +
		`<embed type="application/x-pty" src="vim" style="height: 4px"></div>` +
		`<embed type="application/x-pty" src="top" style="display: block; height: 4px">`,
		spawn,
	);
	await settle(dom);
	expect(children.map((child) => child.sizes.at(-1))).toEqual([
		[80, 4],
		[80, 4],
	]);
	await dom.dispose();
});

test("the program's kitty keyboard flags are pushed, popped, set and reported, one stack for each screen", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	const reported: string[] = [];
	for (const output of [
		"",
		"\x1b[>5u",
		"\x1b[?1049h",
		"\x1b[>1u",
		"\x1b[?1049l",
		"\x1b[=3;2u",
		"\x1b[=1;3u",
		"\x1b[=8u",
		"\x1b[<u",
		"\x1b[<9u",
	]) {
		const before = children[0].written.length;
		children[0].options.onData(`${output}\x1b[?u`);
		await settle(dom);
		reported.push(children[0].written.slice(before).join(""));
	}
	expect(reported).toEqual([
		"\x1b[?0u",
		"\x1b[?5u",
		"\x1b[?0u",
		"\x1b[?1u",
		"\x1b[?5u",
		"\x1b[?7u",
		"\x1b[?6u",
		"\x1b[?8u",
		"\x1b[?0u",
		"\x1b[?0u",
	]);
	await dom.dispose();
});

test("keys reach the program as Ghostty's encoder sends them under each set of kitty flags", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	const keys: Array<[string, string?]> = [
		["a", "A"],
		["1", "!"],
		["-", "_"],
		["/", "?"],
		[" ", " "],
		["Enter"],
		["Tab"],
		["Backspace"],
		["Escape"],
		["ArrowUp"],
		["Home"],
		["PageUp"],
		["Delete"],
		["F1"],
		["F3"],
		["F5"],
		["F13"],
	];
	const modifiers = [
		[],
		["shiftKey"],
		["ctrlKey"],
		["altKey"],
		["metaKey"],
		["ctrlKey", "shiftKey"],
		["altKey", "shiftKey"],
	];
	const differences: string[] = [];
	for (const flags of [1, 2, 4, 5, 8, 13, 16, 24, 31]) {
		children[0].options.onData(`\x1b[=${flags};1u`);
		await settle(dom);
		for (const action of ["press", "repeat", "release"] as const) {
			for (const [base, shifted] of keys) {
				for (const held of modifiers) {
					const key = {
						key: base,
						base,
						ctrlKey: held.includes("ctrlKey"),
						shiftKey: held.includes("shiftKey"),
						altKey: held.includes("altKey"),
						metaKey: held.includes("metaKey"),
					};
					if (key.shiftKey && shifted !== undefined) {
						key.key = shifted;
					}
					const before = children[0].written.length;
					embed.postMessage({
						...key,
						type: action === "release" ? "keyup" : "keydown",
						repeat: action === "repeat",
					});
					const ours = children[0].written.slice(before).join("");
					const theirs = encodeWithGhostty(key, {flags, action});
					if (ours !== theirs) {
						differences.push(
							`flags ${flags} ${action} ${[...held, key.key].join("+")}: ` +
								`ours ${JSON.stringify(ours)}, ghostty ${JSON.stringify(theirs)}`,
						);
					}
				}
			}
		}
	}
	expect(differences).toEqual([]);
	await dom.dispose();
});

test("OSC 10 and 11 report the colors the embed draws the program's own cells in", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<div style="background: #123456"><embed type="application/x-pty" src="sh" width="10" height="2" style="color: #abcdef"></div>` +
			`<div style="background: #fff"><embed type="application/x-pty" src="sh" width="10" height="2"></div>` +
			`<div style="background: #fff"><embed type="application/x-pty" src="sh" width="10" height="2" style="background: Canvas"></div>`,
		spawn,
	);
	const replies: string[] = [];
	for (const child of children) {
		child.options.onData("\x1b]10;?\x1b\\\x1b]11;?\x07");
		await settle(dom);
		replies.push(child.written.join(""));
	}
	expect(replies).toEqual([
		"\x1b]10;rgb:abab/cdcd/efef\x1b\\\x1b]11;rgb:1212/3434/5656\x1b\\",
		"\x1b]10;rgb:0000/0000/0000\x1b\\\x1b]11;rgb:ffff/ffff/ffff\x1b\\",
		"",
	]);
	expect(document.querySelectorAll("embed").length).toBe(3);
	await dom.dispose();
});

// Two pixels across and two down, red on the left and blue on the right,
// sent as RGB and placed over two cells.
const TWO_PIXELS =
	"\x1b_Ga=T,U=1,i=7,f=24,s=2,v=2,c=2,r=1,q=2;" +
	btoa(String.fromCharCode(255, 0, 0, 0, 0, 255, 255, 0, 0, 0, 0, 255)) +
	"\x1b\\\x1b[38;2;0;0;7m" +
	getPlaceholder(0, 0) +
	getPlaceholder(0, 1) +
	"\x1b[m";

async function mountImages(
	images: "cells" | "kitty",
): Promise<{
	dom: TermDOM;
	terminal: MockProcess;
	output: () => string;
	children: FakeChild[];
}> {
	const {spawn, children} = fakeSpawner();
	replaceSpawner(spawn);
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;16;8t"}]);
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		ptyEmbeds: "shell",
		colorDepth: "rgb",
		images,
	});
	dom.document.body.innerHTML =
		`<embed type="application/x-pty" src="sh" width="4" height="2">`;
	await nextFrame(dom);
	return {dom, terminal, output, children};
}

function cellColors(
	terminal: MockProcess,
	col: number,
	row: number,
): {char: string; fg: number; bg: number} {
	const at = (terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	return {
		char: at.getChars(),
		fg: at.isFgRGB() ? at.getFgColor() : -1,
		bg: at.isBgRGB() ? at.getBgColor() : -1,
	};
}

test("the embed answers the questions a program asks before it sends kitty graphics", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	children[0].options.onData(
		"\x1b[>0q\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\" +
			"\x1b_Gi=32,a=q,t=f;AAAA\x1b\\",
	);
	await until(() => children[0].written.length >= 3);
	expect(children[0].written).toEqual([
		"\x1bP>|TermDOM\x1b\\",
		"\x1b_Gi=31;OK\x1b\\",
		"\x1b_Gi=32;EINVAL:only direct transmission is supported\x1b\\",
	]);
	await dom.dispose();
});

test("the embed answers a graphics command before the question a program asks behind it", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	// A page asks for the device attributes behind its graphics query,
	// and takes their answer to mean the query went unanswered. The image
	// with no size is one whose answer is an error, after its decode.
	children[0].options.onData(
		"\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\\x1b[c" +
			"\x1b_Gi=33,a=t,f=100;AAAA\x1b\\\x1b[>c\x1b[5n",
	);
	await until(() => children[0].written.length >= 5);
	expect(
		children[0].written.map((reply) => reply.replace(/:[^\x1b]*/, "")),
	).toEqual(
		[
			"\x1b_Gi=31;OK\x1b\\",
			"\x1b[?1;2c",
			"\x1b_Gi=33;EBADPNG\x1b\\",
			"\x1b[>0;276;0c",
			"\x1b[0n",
		],
	);
	// With nothing waiting, an answer goes out as the question is read.
	children[0].written.length = 0;
	children[0].options.onData("\x1b[c");
	expect(children[0].written).toEqual(["\x1b[?1;2c"]);
	await dom.dispose();
});

test("a program's kitty image draws in half blocks on a terminal without kitty graphics", async () => {
	const {dom, terminal, children} = await mountImages("cells");
	children[0].options.onData(TWO_PIXELS);
	await until(() => cellColors(terminal, 1, 0).bg === 0x0000ff);
	expect([cellColors(terminal, 0, 0).bg, cellColors(terminal, 1, 0).bg])
		.toEqual([0xff0000, 0x0000ff]);
	await dom.dispose();
});

test("a placement of more cells than placeholders can name is held to what they can", async () => {
	const {dom, terminal, children} = await mountImages("cells");
	children[0].options.onData(
		TWO_PIXELS.replace("c=2,r=1", "c=100000,r=100000"),
	);
	await until(() => cellColors(terminal, 0, 0).bg === 0xff0000);
	await dom.dispose();
});

test("a program's kitty image goes to a terminal with kitty graphics as one of the page's own", async () => {
	const {dom, terminal, output, children} = await mountImages("kitty");
	children[0].options.onData(TWO_PIXELS);
	await until(() => cellColors(terminal, 1, 0).char === getPlaceholder(0, 1));
	const upload = /\x1b_G([^;\x1b]*a=T[^;\x1b]*);/.exec(output());
	expect(upload).not.toBe(null);
	const keys = Object.fromEntries(
		upload![1].split(",").map((pair) => pair.split("=")),
	);
	expect(keys).toMatchObject({U: "1", c: "2", r: "1", s: "16", v: "16"});
	const id = Number(keys.i);
	expect(cellColors(terminal, 0, 0)).toMatchObject({
		char: getPlaceholder(0, 0),
		fg: id,
	});
	expect(cellColors(terminal, 1, 0).fg).toBe(id);
	await dom.dispose();
});

// A TermDOM page run as the program, as a Parkour tab runs one: what it
// writes is the program's output, and what the embed sends it is its
// terminal's input.
// The page's own embeds run `inner`, where one is given.
function pageSpawner(
	html: string,
	inner?: PTYSpawner,
): {spawn: PTYSpawner; pages: TermDOM[]} {
	const pages: TermDOM[] = [];
	const spawn: PTYSpawner = (command, options) => {
		if (inner !== undefined && command !== "page") {
			return inner(command, options);
		}
		let input!: ReadableStreamDefaultController<string>;
		const transport = {
			cols: options.cols,
			rows: options.rows,
			interactive: true,
			sharesScreen: false,
			readable: new ReadableStream<string>({
				start: (controller) => {
					input = controller;
				},
			}),
			writable: new WritableStream<string>({
				write: (chunk) => options.onData(chunk),
			}),
			resizes: new ReadableStream({}),
			ready: Promise.resolve(),
			closed: new Promise<never>(() => {}),
			close: () => {},
		};
		queueMicrotask(() => {
			const page = new TermDOM({
				transport,
				colorDepth: "rgb",
				csp: "img-src data:",
				...(inner === undefined ? {} : {ptyEmbeds: "shell" as const}),
			});
			page.attach();
			page.document.body.innerHTML = html;
			pages.push(page);
		});
		return {
			write: (data) => input.enqueue(data),
			resize: () => {},
			kill: () => {},
		};
	};
	return {spawn, pages};
}

// Red on the left half and blue on the right.
const HALVES = (() => {
	const data = new Uint8ClampedArray(16 * 32 * 4);
	for (let pixel = 0; pixel < 16 * 32; pixel++) {
		data.set(pixel % 16 < 8 ? [255, 0, 0, 255] : [0, 0, 255, 255], pixel * 4);
	}
	return `data:image/png;base64,${toBase64(encodePNG({width: 16, height: 32, data}))}`;
})();

for (const images of ["cells", "kitty"] as const) {
	test(`a TermDOM page in an embed sends its image as kitty graphics, which the embed draws ${images === "kitty" ? "as kitty graphics" : "in half blocks"}`, async () => {
		const {spawn, pages} =
			pageSpawner(`<img src="${HALVES}" style="width: 4ch; height: 2em">`);
		replaceSpawner(spawn);
		const terminal = new MockProcess({cols: 40, rows: 12});
		scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;16;8t"}]);
		const output = captureRawOutput(terminal);
		const dom = new TermDOM({
			transport: terminal.transport,
			ptyEmbeds: "shell",
			colorDepth: "rgb",
			images,
		});
		dom.document.body.innerHTML =
			`<embed type="application/x-pty" src="page" width="80" height="64">`;
		await nextFrame(dom);
		if (images === "cells") {
			await until(() => cellColors(terminal, 3, 1).bg === 0x0000ff);
			expect(
				[0, 1, 2, 3].map((col) => cellColors(terminal, col, 0).bg),
			).toEqual(
				[0xff0000, 0xff0000, 0x0000ff, 0x0000ff],
			);
		} else {
			await until(() =>
				cellColors(terminal, 3, 1).char === getPlaceholder(1, 3),
			);
			const uploads = [
				...output().matchAll(/\x1b_G[^;\x1b]*a=T[^;\x1b]*,i=(\d+)[^;\x1b]*;/g),
			];
			expect(uploads.length).toBe(1);
			expect(cellColors(terminal, 0, 0).fg).toBe(Number(uploads[0][1]));
		}
		for (const page of pages) {
			page.dispose();
		}
		await dom.dispose();
	});
}

test("a TermDOM page in an embed has its image drawn in kitty graphics once the terminal's late answers come", async () => {
	const {spawn, pages} =
		pageSpawner(`<img src="${HALVES}" style="width: 4ch; height: 2em">`);
	replaceSpawner(spawn);
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [
		{ask: "\x1b[16t", reply: "\x1b[6;16;8t"},
		{
			ask: "\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\",
			reply: "\x1b_Gi=31;OK\x1b\\",
		},
		{ask: "\x1b[>0q", reply: "\x1bP>|kitty(0.35.2)\x1b\\"},
	]);
	const stdin =
		terminal.stdin as unknown as {simulateResponse(data: string): void};
	const respond = stdin.simulateResponse.bind(stdin);
	stdin.simulateResponse = (data) => {
		setTimeout(() => respond(data), 1500);
	};
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		ptyEmbeds: "shell",
		colorDepth: "rgb",
		images: "auto",
	});
	dom.document.body.innerHTML =
		`<embed type="application/x-pty" src="page" width="80" height="64">`;
	await nextFrame(dom);
	await until(() =>
		cellColors(terminal, 3, 1).char === getPlaceholder(1, 3),
	);
	const uploads = [
		...output().matchAll(/\x1b_G[^;\x1b]*a=T[^;\x1b]*,i=(\d+)[^;\x1b]*;/g),
	];
	expect(uploads.length).toBe(1);
	expect(cellColors(terminal, 0, 0).fg).toBe(Number(uploads[0][1]));
	for (const page of pages) {
		page.dispose();
	}
	await dom.dispose();
});

test("a key from the terminal reaches a program that set kitty flags as a kitty key", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	document.querySelector("embed")!.focus();
	children[0].options.onData("\x1b[>5u");
	await settle(dom);
	await send(terminal, "\x03");
	await send(terminal, "a");
	expect(children[0].written).toEqual(["\x1b[99;5u", "a"]);
	await dom.dispose();
});

test("a focused embed sends keys to the program, unless the page takes them", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2"><button>after</button>`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	embed.focus();
	await send(terminal, "a");
	await send(terminal, "\r");
	await send(terminal, "\x03");
	await send(terminal, "\t");
	await send(terminal, "\x1b[A");
	expect(children[0].written).toEqual(["a", "\r", "\x03", "\t", "\x1b[A"]);
	expect(document.activeElement).toBe(embed);
	expect(dom.window.closed).toBe(false);
	children[0].options.onData("\x1b[?1h");
	await settle(dom);
	await send(terminal, "\x1b[A");
	expect(children[0].written.at(-1)).toBe("\x1bOA");
	document.addEventListener("keydown", (event) => {
		if (event.key === "Tab") {
			event.preventDefault();
			document.querySelector("button")!.focus();
		}
	});
	await send(terminal, "\t");
	expect(children[0].written.at(-1)).toBe("\x1bOA");
	expect(document.activeElement).toBe(document.querySelector("button"));
	await dom.dispose();
});

test("a listener that moves the focus off an embed keeps the key, so Ctrl+Z suspends", async () => {
	const {spawn, children} = fakeSpawner();
	replaceSpawner(spawn);
	const terminal = new MockProcess({cols: 20, rows: 5});
	let suspends = 0;
	const dom = new TermDOM({
		transport: {
			...terminal.transport,
			cols: terminal.transport.cols,
			rows: terminal.transport.rows,
			suspend: () => {
				suspends++;
				return Promise.resolve();
			},
		},
		ptyEmbeds: "shell",
	});
	const {document} = dom;
	document.body.innerHTML =
		`<embed type="application/x-pty" src="sh" width="10" height="2">`;
	dom.attach();
	await until(() => children.length > 0);
	await settle(dom);
	const embed = document.querySelector("embed")!;
	embed.focus();
	await send(terminal, "\x1a");
	expect(children[0].written).toEqual(["\x1a"]);
	expect(suspends).toBe(0);

	document.addEventListener("keydown", (event) => {
		if (event.ctrlKey && event.key === "z") {
			embed.blur();
			setTimeout(() => embed.focus());
		}
	});
	await send(terminal, "\x1a");
	await until(() => suspends === 1 && document.activeElement === embed);
	expect(suspends).toBe(1);
	expect(document.activeElement).toBe(embed);
	await settle(dom);
	await send(terminal, "a");
	expect(children[0].written).toEqual(["\x1a", "a"]);
	await dom.dispose();
});

test("load fires when the program starts, and close when it ends", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, heard} = await mount(
		`<embed type="application/x-pty" src="true">`,
		spawn,
	);
	await until(() => heard.length > 0);
	children[0].options.onExit(0, null);
	await until(() => heard.length > 1);
	expect(heard).toEqual(["load", "close"]);
	await dom.dispose();
});

test("close is a CloseEvent with the exit code, and the signal that ended the program", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="one"><embed type="application/x-pty" src="two">`,
		spawn,
	);
	const closes: CloseEvent[] = [];
	document.addEventListener(
		"close",
		(event) => {
			closes.push(event as CloseEvent);
		},
		true,
	);
	children[0].options.onExit(3, null);
	children[1].options.onExit(137, "SIGKILL");
	await until(() => closes.length === 2);
	expect(
		closes.map((event) => [
			event.constructor === dom.window.CloseEvent,
			event.code,
			event.wasClean,
			event.reason,
		]),
	).toEqual([[true, 3, true, ""], [true, 137, false, "SIGKILL"]]);
	await dom.dispose();
});

test("while a program has synchronized output on, the embed keeps its last whole screen", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	children[0].options.onData("one");
	await settle(dom);
	expect(rowText(terminal, 0)).toBe("one");
	children[0].options.onData("\x1b[?2026h\rtwo");
	await settle(dom);
	expect(rowText(terminal, 0)).toBe("one");
	children[0].options.onData("\x1b[?2026l");
	await settle(dom);
	expect(rowText(terminal, 0)).toBe("two");
	await dom.dispose();
});

test("titlechange and bell fire when the program sets its title and rings", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="sh">`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	const heard: string[] = [];
	embed.addEventListener("titlechange", (event) => {
		heard.push(`title ${(event as CustomEvent<string>).detail}`);
	});
	embed.addEventListener("bell", () => heard.push("bell"));
	children[0].options.onData("\x1b]0;make: building\x07");
	children[0].options.onData("\x1b]2;make: done\x1b\\\x07\x07");
	children[0].options.onData("\x1b]2;make: done\x07");
	await until(() => heard.length === 3);
	await settle(dom);
	expect(heard).toEqual(["title make: building", "title make: done", "bell"]);
	await dom.dispose();
});

test("postMessage types into the program while it runs, and throws InvalidStateError otherwise", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="sh"><embed src="plain.svg">`,
		spawn,
	);
	const [embed, plain] = document.querySelectorAll("embed");
	const notRunning = (send: () => void) => {
		try {
			send();
		} catch (error) {
			return (error as DOMException).name;
		}
		return "nothing thrown";
	};
	expect(notRunning(() => plain.postMessage("x"))).toBe("InvalidStateError");
	embed.postMessage("make\r");
	expect(children[0].written).toEqual(["make\r"]);
	expect(() => (embed.postMessage as () => void)()).toThrow(TypeError);
	expect(() =>
		dom.window.HTMLEmbedElement.prototype.postMessage.call(document.body, "x"),
	).toThrow(TypeError);
	children[0].options.onExit(0, null);
	expect(notRunning(() => embed.postMessage("x"))).toBe("InvalidStateError");
	embed.remove();
	expect(notRunning(() => embed.postMessage("x"))).toBe("InvalidStateError");
	await dom.dispose();
});

test("postMessage forwards key and paste events as the user's own input", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="vi">`,
		spawn,
	);
	const {KeyboardEvent, ClipboardEvent, DataTransfer} = dom.window;
	const embed = document.querySelector("embed")!;
	const written = children[0].written;
	embed.postMessage({type: "keydown", key: "ArrowUp"});
	children[0].options.onData("\x1b[?1h\x1b[?2004h");
	embed.postMessage(new KeyboardEvent("keydown", {key: "ArrowUp"}));
	embed.postMessage(new KeyboardEvent("keydown", {key: "c", ctrlKey: true}));
	embed.postMessage(new KeyboardEvent("keyup", {key: "c", ctrlKey: true}));
	embed.postMessage({type: "keydown", key: "Shift", shiftKey: true});
	embed.postMessage({type: "keydown", key: "a", isComposing: true});
	const clipboardData = new DataTransfer();
	clipboardData.setData("text/plain", "one\ntwo");
	embed.postMessage(new ClipboardEvent("paste", {clipboardData}));
	expect(written).toEqual([
		"\x1b[A",
		"\x1bOA",
		"\x03",
		"\x1b[200~one\rtwo\x1b[201~",
	]);
	expect(() => embed.postMessage(42 as unknown as string)).toThrow(TypeError);
	expect(() => embed.postMessage(null as unknown as string)).toThrow(TypeError);
	expect(() => embed.postMessage({key: "a"} as any)).toThrow(TypeError);
	expect(() => embed.postMessage({type: "keydown"} as any)).toThrow(TypeError);
	expect(() => embed.postMessage({type: "paste"} as any)).toThrow(TypeError);
	expect(() => embed.postMessage({type: "click"} as any)).toThrow(TypeError);
	await dom.dispose();
});

test("removing the embed or changing its src stops the program", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="one">`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	embed.setAttribute("src", "two");
	await settle(dom);
	expect(children.map((child) => [child.command, child.killed])).toEqual([
		["one", true],
		["two", false],
	]);
	embed.remove();
	expect(children[1].killed).toBe(true);
	embed.setAttribute("src", "three");
	document.body.append(embed);
	embed.remove();
	await settle(dom);
	expect(children.map((child) => child.command)).toEqual(["one", "two"]);
	await dom.dispose();
});

test("an embed of any other type stays as it was", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed src="movie.swf" width="10" height="5">`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	expect(children.length).toBe(0);
	expect(embed.getBoundingClientRect().width).toBe(0);
	expect(embed.tabIndex).toBe(-1);
	await dom.dispose();
});

test("keys are sent as xterm sends them", () => {
	const key = (name: string, modifiers: Record<string, boolean> = {}) => ({
		key: name,
		ctrlKey: false,
		shiftKey: false,
		altKey: false,
		metaKey: false,
		...modifiers,
	});
	expect(encodeKey(key("x"), false)).toBe("x");
	expect(encodeKey(key("c", {ctrlKey: true}), false)).toBe("\x03");
	expect(encodeKey(key("x", {altKey: true}), false)).toBe("\x1bx");
	expect(encodeKey(key("Backspace"), false)).toBe("\x7f");
	expect(encodeKey(key("Tab", {shiftKey: true}), false)).toBe("\x1b[Z");
	expect(encodeKey(key("ArrowLeft"), true)).toBe("\x1bOD");
	expect(encodeKey(key("ArrowLeft", {ctrlKey: true}), true)).toBe("\x1b[1;5D");
	expect(encodeKey(key("PageDown"), false)).toBe("\x1b[6~");
	expect(encodeKey(key("F1"), false)).toBe("\x1bOP");
	expect(encodeKey(key("F12", {shiftKey: true}), false)).toBe("\x1b[24;2~");
	expect(encodeKey(key("Shift"), false)).toBe(null);
});

test("with ptyEmbeds: \"auto\", Bun runs the command in its own pseudo-terminal", async () => {
	// Windows has no /bin/sh, and an embed there fires error.
	if (
		(globalThis as {Bun?: unknown}).Bun === undefined ||
		process.platform === "win32"
	) {
		return;
	}
	const {dom, terminal, heard} = await mount(
		`<embed type="application/x-pty" src="stty size; printf '\\033[1mdone'" width="20" height="3">`,
		"shell",
	);
	await until(() => heard.includes("close"));
	await settle(dom);
	expect(rowText(terminal, 0)).toBe("3 20");
	expect(rowText(terminal, 1)).toBe("done");
	expect(heard).toEqual(["load", "close"]);
	await dom.dispose();
});

// node-pty logs a failed write to the console, which is the screen an
// attached page is drawn on, and a write fails in the moment between a
// program's end and the word of it.
test("writing to a program as it exits logs nothing and throws nothing", async () => {
	replaceSpawner(null);
	const spawn = findSpawner();
	if (spawn === null) {
		return;
	}
	const logged: unknown[][] = [];
	const error = console.error;
	console.error = (...args: unknown[]) => {
		logged.push(args);
	};
	const thrown: unknown[] = [];
	let exits = 0;
	try {
		for (let index = 0; index < 6; index++) {
			let alive = true;
			const child = spawn(index % 2 ? "exit 0" : "sleep 0.05", {
				cols: 20,
				rows: 5,
				onData() {},
				onExit() {
					alive = false;
					exits++;
				},
			});
			const timer = setInterval(() => {
				if (!alive) {
					clearInterval(timer);
					return;
				}
				try {
					child.write("\x1b[I");
				} catch (reason) {
					thrown.push(reason);
				}
			}, 1);
			if (index >= 4) {
				child.write("x");
				child.kill();
				clearInterval(timer);
			}
		}
		await until(() => exits >= 4);
		await new Promise((resolve) => setTimeout(resolve, 100));
	} finally {
		console.error = error;
	}
	expect(thrown).toEqual([]);
	expect(logged).toEqual([]);
});

function cursorAt(terminal: MockProcess): [number, number] {
	const buffer = (terminal as any).terminal.buffer.active;
	return [buffer.cursorX, buffer.cursorY];
}

test("the program's cursor is the terminal's while the embed has focus", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<p>above</p><embed type="application/x-pty" src="sh" width="10" height="3">`,
		spawn,
	);
	children[0].options.onData("ab\r\ncd");
	document.querySelector("embed")!.focus();
	await settle(dom);
	expect(cursorAt(terminal)).toEqual([2, 2]);
	const output = captureRawOutput(terminal);
	children[0].options.onData("\x1b[6 q");
	await settle(dom);
	expect(output()).toContain("\x1b[6 q");
	children[0].options.onData("\x1b[?25l");
	await settle(dom);
	expect(rowText(terminal, 2)).toBe("cd");
	await dom.dispose();
});

test("the program's cursor color is the terminal's while the embed has focus", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="3">`,
		spawn,
	);
	document.querySelector("embed")!.focus();
	await settle(dom);
	const output = captureRawOutput(terminal);
	children[0].options.onData("\x1b]12;rgb:ff/80/00\x07");
	await settle(dom);
	expect(output()).toContain("\x1b]12;rgb:ff/80/00\x07");
	children[0].options.onData("\x1b]112\x07");
	await settle(dom);
	expect(output()).toContain("\x1b]112\x07");
	await dom.dispose();
});

test("a listener puts what the program copies on the terminal's clipboard, and answers what it asks for from there", async () => {
	const {spawn, children} = fakeSpawner();
	replaceSpawner(spawn);
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [
		{ask: "\x1b]52;c;?\x07", reply: "\x1b]52;c;cGFzdGVk\x07"},
	]);
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({transport: terminal.transport, ptyEmbeds: "shell"});
	dom.document.body.innerHTML =
		`<embed type="application/x-pty" src="sh" width="10" height="2">`;
	await nextFrame(dom);
	const embed = dom.document.querySelector("embed")!;
	const clipboard = dom.window.navigator.clipboard;
	const heard: string[] = [];
	embed.addEventListener("clipboardwrite", (event) => {
		const text = (event as CustomEvent<string>).detail;
		heard.push(text);
		void clipboard.writeText(text);
	});
	embed.addEventListener("clipboardread", (event) => {
		(event as PTYClipboardReadEvent).respondWith(clipboard.readText());
	});
	const long = "copied ".repeat(1000);
	children[0].options.onData(`\x1b]52;c;${btoa(long)}\x07`);
	children[0].options.onData(
		"\x1b]52;c;not base64!\x07\x1b]52;p;cHJpbWFyeQ==\x07",
	);
	// The write queues behind the frame's.
	await until(() => output().includes("\x1b]52;"));
	await settle(dom);
	expect(heard).toEqual([long]);
	expect(output().split("\x1b]52;").length).toBe(2);
	expect(output()).toContain(`\x1b]52;c;${btoa(long)}\x07`);
	children[0].options.onData("\x1b]52;c;?\x07");
	await until(() => children[0].written.length > 0);
	expect(children[0].written).toEqual(["\x1b]52;c;cGFzdGVk\x1b\\"]);
	await dom.dispose();
});

test("the program's OSC 52 reaches no clipboard without a listener that takes it there, however it is spelled", async () => {
	const {spawn, children} = fakeSpawner();
	replaceSpawner(spawn);
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [
		{ask: "\x1b]52;c;?\x07", reply: "\x1b]52;c;cGFzdGVk\x07"},
	]);
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({transport: terminal.transport, ptyEmbeds: "shell"});
	dom.document.body.innerHTML =
		`<embed type="application/x-pty" src="sh" width="10" height="2">`;
	await nextFrame(dom);
	const embed = dom.document.querySelector("embed")!;
	const copied = btoa("copied");
	const spellings = (data: string) => [
		`\x1b]52;c;${data}\x07`,
		`\x1b]52;c;${data}\x1b\\`,
		// The 8-bit OSC, ended either way.
		`\x9d52;c;${data}\x07`,
		`\x9d52;c;${data}\x9c`,
		// C0 controls between ESC and ], and inside the string.
		`\x1b\x00]52;c;${data}\x07`,
		`\x1b]52;\x0dc;${data.slice(0, 2)}\x01${data.slice(2)}\x07`,
		// Begun inside another OSC, which a bare ESC ends.
		`\x1b]0;title\x1b\x1b]52;c;${data}\x07`,
	];
	let writes = 0;
	let reads = 0;
	const rejected: unknown[] = [];
	const clipboard = dom.window.navigator.clipboard;
	embed.addEventListener("clipboardwrite", () => writes++);
	embed.addEventListener("clipboardread", () => reads++);
	// Only the clipboard's own events open it.
	embed.addEventListener("titlechange", () => {
		clipboard.writeText("stolen").catch((error) => rejected.push(error));
	});
	for (const spelling of [...spellings(copied), ...spellings("?")]) {
		children[0].options.onData(spelling);
	}
	children[0].options.onData("\x1b[c");
	await until(() => children[0].written.length > 0);
	await settle(dom);
	expect(output()).not.toContain("\x1b]52;");
	expect(children[0].written).toEqual(["\x1b[?1;2c"]);
	expect({writes, reads}).toEqual({writes: 7, reads: 7});
	expect(rejected.length).toBeGreaterThan(0);
	expect((rejected[0] as DOMException).name).toBe("NotAllowedError");
	// A promise that rejects tells the program nothing.
	embed.addEventListener("clipboardread", (event) => {
		(event as PTYClipboardReadEvent).respondWith(Promise.reject(new Error()));
	});
	children[0].options.onData("\x1b]52;c;?\x07\x1b[c");
	await until(() => children[0].written.length > 1);
	await settle(dom);
	expect(children[0].written).toEqual(["\x1b[?1;2c", "\x1b[?1;2c"]);
	await dom.dispose();
});

test("the embed tells a program a cell's pixels once the terminal has said, and nothing before", async () => {
	const {spawn, children} = fakeSpawner();
	const unmeasured = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	children[0].options.onData("\x1b[16t\x1b[c");
	// The first frame does not wait for the cell, so the terminal may still
	// be asked for it, and the answers wait until it has said.
	await until(() => children[0].written.length > 0);
	await settle(unmeasured.dom);
	expect(children[0].written).toEqual(["\x1b[?1;2c"]);
	await unmeasured.dom.dispose();
	const measured = await mountImages("kitty");
	// The terminal's answer can land after the first frame.
	await measured.dom.measureCell();
	measured.children[0].options.onData("\x1b[16t\x1b[14t");
	await settle(measured.dom);
	expect(measured.children[0].written).toEqual([
		"\x1b[6;16;8t",
		"\x1b[4;32;32t",
	]);
	await measured.dom.dispose();
});

// The terminal takes CSI 16 t and holds every reply from then on until
// `answer` lets them go, after the cell's when one is given.
async function mountUnanswered(
	html: string,
): Promise<{
	dom: TermDOM;
	children: FakeChild[];
	answer: (cell?: string) => void;
}> {
	const {spawn, children} = fakeSpawner();
	replaceSpawner(spawn);
	const terminal = new MockProcess({cols: 40, rows: 12});
	const stdout =
		terminal.stdout as unknown as {write(...args: unknown[]): boolean};
	const stdin =
		terminal.stdin as unknown as {simulateResponse(data: string): void};
	const write = stdout.write.bind(stdout);
	const respond = stdin.simulateResponse.bind(stdin);
	let held: string[] | null = null;
	stdout.write = (...args: unknown[]) => {
		const data = String(args[0]);
		if (data.includes("\x1b[16t")) {
			held ??= [];
			return write(data.replace("\x1b[16t", ""), ...args.slice(1));
		}
		return write(...args);
	};
	stdin.simulateResponse = (data) => {
		if (held === null) {
			respond(data);
		} else {
			held.push(data);
		}
	};
	const dom = new TermDOM({transport: terminal.transport, ptyEmbeds: "shell"});
	dom.document.body.innerHTML = html;
	dom.attach();
	await until(() => children.length > 0 && held !== null);
	return {
		dom,
		children,
		answer: (cell) => {
			const replies = [...(cell === undefined ? [] : [cell]), ...held!];
			held = null;
			for (const reply of replies) {
				respond(reply);
			}
		},
	};
}

test("a program that asks for the cell before the terminal has said hears the cell, then the answers behind it", async () => {
	const {dom, children, answer} = await mountUnanswered(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
	);
	children[0].options.onData("\x1b[16t\x1b[c");
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(children[0].written).toEqual([]);
	answer("\x1b[6;16;8t");
	await until(() => children[0].written.length >= 2);
	expect(children[0].written).toEqual(["\x1b[6;16;8t", "\x1b[?1;2c"]);
	await dom.dispose();
});

test("a program that asks for the cell of a terminal that never says hears only the answers behind it", async () => {
	const {dom, children, answer} = await mountUnanswered(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
	);
	children[0].options.onData("\x1b[16t\x1b[c");
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(children[0].written).toEqual([]);
	answer();
	await until(() => children[0].written.length >= 1);
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(children[0].written).toEqual(["\x1b[?1;2c"]);
	await dom.dispose();
});

test("answers held for the cell go out in the order they were asked, and what the user types goes at once", async () => {
	const {dom, children, answer} = await mountUnanswered(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
	);
	children[0].options.onData(
		"\x1b[16t\x1b[5n\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\" +
			"\x1b[14t\x1b[c",
	);
	dom.document.querySelector("embed")!.postMessage("typed");
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(children[0].written).toEqual(["typed"]);
	answer("\x1b[6;16;8t");
	await until(() => children[0].written.length >= 6);
	expect(children[0].written).toEqual([
		"typed",
		"\x1b[6;16;8t",
		"\x1b[0n",
		"\x1b_Gi=31;OK\x1b\\",
		"\x1b[4;32;80t",
		"\x1b[?1;2c",
	]);
	await dom.dispose();
});

test("a program that asks for a cell the terminal has already said hears it at once", async () => {
	const {dom, children} = await mountImages("kitty");
	await dom.measureCell();
	children[0].options.onData("\x1b[16t\x1b[c");
	expect(children[0].written).toEqual(["\x1b[6;16;8t", "\x1b[?1;2c"]);
	await dom.dispose();
});

test("answers held for the cell go nowhere once the embed is removed or its program exits", async () => {
	const {dom, children, answer} = await mountUnanswered(
		`<embed type="application/x-pty" src="sh" width="10" height="2">` +
			`<embed type="application/x-pty" src="sh" width="10" height="2">`,
	);
	await until(() => children.length === 2);
	for (const child of children) {
		child.options.onData("\x1b[16t\x1b[c");
	}
	dom.document.querySelector("embed")!.remove();
	children[1].options.onExit(0, null);
	answer("\x1b[6;16;8t");
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(children[0].killed).toBe(true);
	expect(children.map((child) => child.written)).toEqual([[], []]);
	await dom.dispose();
});

test("a program that asks behind a held answer without end has what is past the limit dropped", async () => {
	const {dom, children, answer} = await mountUnanswered(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
	);
	children[0].options.onData("\x1b[16t" + "\x1b[c".repeat(5000));
	answer("\x1b[6;16;8t");
	await until(() => children[0].written.length >= 1024);
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(children[0].written.length).toBe(1024);
	expect(children[0].written[0]).toBe("\x1b[6;16;8t");
	children[0].options.onData("\x1b[5n");
	expect(children[0].written.at(-1)).toBe("\x1b[0n");
	await dom.dispose();
});

// A keycap, a Devanagari conjunct with a vowel sign, and a letter. The
// space after the conjunct is room for a terminal that draws it wider.
const CLUSTERS = "1\ufe0f\u20e3|\u0915\u094d\u0937\u093f |x";
const DRAWN = CLUSTERS.replaceAll(" |", "|");

test("a TermDOM page in an embed and the embed agree on how wide a cluster is", async () => {
	const {spawn, pages} = pageSpawner(`<pre>${CLUSTERS}</pre>`);
	replaceSpawner(spawn);
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport, ptyEmbeds: "shell"});
	dom.document.body.innerHTML =
		`<embed type="application/x-pty" src="page" width="20" height="2">`;
	await nextFrame(dom);
	await until(() => rowText(terminal, 0) === DRAWN);
	expect(rowText(terminal, 0)).toBe(DRAWN);
	expect(
		(_(pages[0] as never) as {
			framebuffer: {exchange: {clusterWidthsNegotiated(): boolean}};
		}).framebuffer.exchange.clusterWidthsNegotiated(),
	).toBe(true);
	for (const page of pages) {
		page.dispose();
	}
	await dom.dispose();
});

test("a program's screen keeps its widths when the page measures its own terminal", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	const digit = "1\ufe0f";
	children[0].options.onData(`\x1b[?2027h${digit}\x1b[6n`);
	getClusterWidths(document).record(digit, 2);
	children[0].options.onData(`\r${digit}\x1b[6n|${digit} |x`);
	expect(children[0].written).toEqual(["\x1b[1;2R", "\x1b[1;2R"]);
	await nextFrame(dom);
	// The page's terminal draws the digit over two cells: over the blank
	// after it, or cut to a plain digit where there is text.
	expect(rowText(terminal, 0)).toBe(`1|${digit}|x`);
	await dom.dispose();
});

test("a program that draws a keycap finds the cursor two cells on", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	children[0].options.onData("\x1b[?2027h#\ufe0f\u20e3\x1b[6n");
	expect(children[0].written).toEqual(["\x1b[1;3R"]);
	await dom.dispose();
});

test("a glyph the page's terminal draws narrow keeps the last column", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="5" height="1">`,
		spawn,
	);
	getClusterWidths(document).record("\u26c5", 1);
	children[0].options.onData("abcd\u26c5");
	await nextFrame(dom);
	expect(rowText(terminal, 0)).toBe("abcd\u26c5");
	await dom.dispose();
});

test("a glyph drawn narrower than its cells leaves no gap in the background", async () => {
	const sun = "\u2600\ufe0f";
	for (const mode of ["\x1b[?2027h", ""]) {
		const {spawn, children} = fakeSpawner();
		const {dom, terminal, document} = await mount(
			`<embed type="application/x-pty" src="sh" width="5" height="1">`,
			spawn,
		);
		getClusterWidths(document).record(sun, 1);
		const written = captureRawOutput(terminal);
		children[0].options.onData(`${mode}\x1b[44m${sun}ab `);
		await nextFrame(dom);
		expect(written().replaceAll("\x1b[6n", "")).toContain(`${sun} ab `);
		await dom.dispose();
	}
});

test("a paste goes to a focused program, bracketed when it asks", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	document.querySelector("embed")!.focus();
	await send(terminal, "\x1b[200~one\rtwo\x1b[201~");
	expect(children[0].written.at(-1)).toBe("one\rtwo");
	children[0].options.onData("\x1b[?2004h");
	await settle(dom);
	await send(terminal, "\x1b[200~three\x1b[201~");
	expect(children[0].written.at(-1)).toBe("\x1b[200~three\x1b[201~");
	await dom.dispose();
});

test("a paste can't end its own brackets", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	children[0].options.onData("\x1b[?2004h");
	await settle(dom);
	const text = "a\x1b[201~rm -rf\r\x9b201~b";
	embed.postMessage({type: "paste", clipboardData: {getData: () => text}});
	expect(children[0].written.at(-1)).toBe(
		"\x1b[200~a [201~rm -rf\r 201~b\x1b[201~",
	);
	await dom.dispose();
});

test("a paste can't interrupt the program or hold any control but tab and return", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	children[0].options.onData("\x1b[?2004h");
	await settle(dom);
	const text = "a\x03b\x04c\x1ad\x00e\x7ff\x85g\th\ni\r\nj";
	embed.postMessage({type: "paste", clipboardData: {getData: () => text}});
	expect(children[0].written.at(-1)).toBe(
		"\x1b[200~a b c d e f g\th\ri\rj\x1b[201~",
	);
	await dom.dispose();
});

test("a program that asks for the mouse hears it in its box, wheel included", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<div style="height: 30px">tall</div>` +
			`<embed type="application/x-pty" src="sh" width="10" height="3" style="display: block; margin-left: 4px">`,
		spawn,
	);
	dom.window.scrollTo(0, 25);
	await settle(dom);
	const scrolled = dom.window.scrollY;
	const embed = document.querySelector("embed")!;
	const top = Math.round(embed.getBoundingClientRect().top);
	await send(terminal, `\x1b[<0;6;${top + 2}M`);
	await send(terminal, `\x1b[<0;6;${top + 2}m`);
	expect(children[0].written).toEqual([]);
	expect(document.activeElement).toBe(embed);
	children[0].options.onData("\x1b[?1000h\x1b[?1006h");
	await settle(dom);
	await send(terminal, `\x1b[<0;6;${top + 2}M`);
	await send(terminal, `\x1b[<0;6;${top + 2}m`);
	await send(terminal, `\x1b[<65;5;${top + 1}M`);
	expect(children[0].written).toEqual([
		"\x1b[<0;2;2M",
		"\x1b[<0;2;2m",
		"\x1b[<65;1;1M",
	]);
	expect(dom.window.scrollY).toBe(scrolled);
	children[0].options.onData("\x1b[?1006l");
	await settle(dom);
	await send(terminal, `\x1b[<0;6;${top + 2}M`);
	expect(children[0].written.at(-1)).toBe("\x1b[M\x20\x22\x22");
	await dom.dispose();
});

test("a page that cancels the pointer, the press or the wheel keeps it from the program", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="3" style="display: block">`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	const top = Math.round(embed.getBoundingClientRect().top);
	children[0].options.onData("\x1b[?1000h\x1b[?1006h");
	await settle(dom);
	const cancel = (event: Event) => event.preventDefault();
	embed.addEventListener("mousedown", cancel);
	embed.addEventListener("wheel", cancel);
	await send(terminal, `\x1b[<0;2;${top + 1}M`);
	await send(terminal, `\x1b[<0;2;${top + 1}m`);
	await send(terminal, `\x1b[<65;2;${top + 1}M`);
	expect(children[0].written).toEqual([]);
	embed.removeEventListener("mousedown", cancel);
	embed.removeEventListener("wheel", cancel);
	embed.addEventListener("pointerdown", cancel);
	await send(terminal, `\x1b[<0;2;${top + 1}M`);
	await send(terminal, `\x1b[<0;2;${top + 1}m`);
	expect(children[0].written).toEqual([]);
	embed.removeEventListener("pointerdown", cancel);
	await send(terminal, `\x1b[<0;2;${top + 1}M`);
	await send(terminal, `\x1b[<0;2;${top + 1}m`);
	expect(children[0].written).toEqual(["\x1b[<0;2;1M", "\x1b[<0;2;1m"]);
	await dom.dispose();
});

test("a fixed embed hears the row it shows, and its padding is its own", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal} = await mount(
		`<div style="height: 40px">tall</div>` +
			`<embed type="application/x-pty" src="sh" width="10" height="3" style="position: fixed; top: 2px; left: 0; padding: 0 1px">`,
		spawn,
	);
	children[0].options.onData("\x1b[?1000h\x1b[?1006h");
	dom.window.scrollTo(0, 10);
	await settle(dom);
	expect(dom.window.scrollY).toBeGreaterThan(0);
	await send(terminal, "\x1b[<0;1;3M");
	await send(terminal, "\x1b[<0;1;3m");
	expect(children[0].written).toEqual([]);
	await send(terminal, "\x1b[<0;3;4M");
	await send(terminal, "\x1b[<0;3;4m");
	expect(children[0].written).toEqual(["\x1b[<0;2;2M", "\x1b[<0;2;2m"]);
	await dom.dispose();
});

test("a drag the program took stays its own, and one from elsewhere never reaches it", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="3" style="display: block"><div style="height: 3px">below</div>`,
		spawn,
	);
	const top = Math.round(
		document.querySelector("embed")!.getBoundingClientRect().top,
	);
	children[0].options.onData("\x1b[?1002h\x1b[?1006h");
	await settle(dom);
	await send(terminal, `\x1b[<0;2;${top + 5}M`);
	await send(terminal, `\x1b[<32;3;${top + 2}M`);
	await send(terminal, `\x1b[<0;3;${top + 2}m`);
	expect(children[0].written).toEqual([]);
	await send(terminal, `\x1b[<0;2;${top + 2}M`);
	await send(terminal, `\x1b[<32;3;${top + 5}M`);
	await send(terminal, `\x1b[<0;3;${top + 5}m`);
	expect(children[0].written).toEqual([
		"\x1b[<0;2;2M",
		"\x1b[<32;3;3M",
		"\x1b[<0;3;3m",
	]);
	await dom.dispose();
});

test("a program that asks hears when its embed gains and loses focus", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2"><button>b</button>`,
		spawn,
	);
	children[0].options.onData("\x1b[?1004h");
	await settle(dom);
	document.querySelector("embed")!.focus();
	document.querySelector("button")!.focus();
	document.querySelector("embed")!.focus();
	(document.activeElement as HTMLElement).blur();
	expect(children[0].written).toEqual(["\x1b[I", "\x1b[O", "\x1b[I", "\x1b[O"]);
	await dom.dispose();
});

test("a program in a focused embed hears the terminal lose and regain focus", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2"><button>b</button>`,
		spawn,
	);
	await dom.attach();
	children[0].options.onData("\x1b[?1004h");
	await settle(dom);
	document.querySelector("embed")!.focus();
	await send(terminal, "\x1b[O");
	await send(terminal, "\x1b[I");
	await send(terminal, "\x1b[O");
	document.querySelector("button")!.focus();
	document.querySelector("embed")!.focus();
	expect(children[0].written).toEqual(["\x1b[I", "\x1b[O", "\x1b[I", "\x1b[O"]);
	await dom.dispose();
});

test("a program's cursor hides while the terminal is away", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2">`,
		spawn,
	);
	await dom.attach();
	const written = captureRawOutput(terminal);
	const showing = () => {
		const output = written();
		return output.lastIndexOf("\x1b[?25h") > output.lastIndexOf("\x1b[?25l");
	};
	children[0].options.onData("ab");
	document.querySelector("embed")!.focus();
	await settle(dom);
	expect(showing()).toBe(true);
	await send(terminal, "\x1b[O");
	children[0].options.onData("c");
	await settle(dom);
	expect(showing()).toBe(false);
	await send(terminal, "\x1b[I");
	await settle(dom);
	expect(showing()).toBe(true);
	await dom.dispose();
});

test("a program started in a focused embed hears focus leave", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<embed type="application/x-pty" src="first" width="10" height="2"><button>b</button>`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	embed.focus();
	embed.setAttribute("src", "second");
	await settle(dom);
	children[1].options.onData("\x1b[?1004h");
	await settle(dom);
	document.querySelector("button")!.focus();
	expect(children[1].written).toEqual(["\x1b[O"]);
	await dom.dispose();
});

test("an embed in the starting markup starts once the page is attached", async () => {
	const {spawn, children} = fakeSpawner();
	replaceSpawner(spawn);
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		ptyEmbeds: "shell",
		html: `<embed type="application/x-pty" src="top" width="10" height="2">`,
	});
	await settle(dom);
	expect(children.map((child) => child.command)).toEqual(["top"]);
	await dom.dispose();
	expect(children[0].killed).toBe(true);
});

test("an embed in a frame runs nothing and fires an error that says so", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, document} = await mount(
		`<iframe srcdoc="<embed type='application/x-pty' src='sh'>"></iframe>`,
		spawn,
	);
	const frame = document.querySelector("iframe")!;
	await until(() => frame.contentDocument?.querySelector("embed") != null);
	const embed = frame.contentDocument!.querySelector("embed")!;
	const messages: string[] = [];
	embed.addEventListener("error", (event) =>
		messages.push((event as ErrorEvent).message),
	);
	embed.setAttribute("src", "top");
	await until(() => messages.length > 0);
	expect(messages).toEqual(["A frame runs no program"]);
	expect(children).toEqual([]);
	await dom.dispose();
});

test("the wheel scrolls back through what scrolled off, and a key returns", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2" scrollback="3" style="display: block">`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	const top = Math.round(embed.getBoundingClientRect().top);
	children[0].options.onData("1\r\n2\r\n3\r\n4\r\n5\r\n6");
	await settle(dom);
	expect([rowText(terminal, top), rowText(terminal, top + 1)]).toEqual([
		"5",
		"6",
	]);
	await send(terminal, `\x1b[<64;2;${top + 1}M`);
	await settle(dom);
	expect([rowText(terminal, top), rowText(terminal, top + 1)]).toEqual([
		"2",
		"3",
	]);
	children[0].options.onData("\r\n7");
	await settle(dom);
	expect([rowText(terminal, top), rowText(terminal, top + 1)]).toEqual([
		"3",
		"4",
	]);
	embed.setAttribute("scrollback", "1");
	await settle(dom);
	expect([rowText(terminal, top), rowText(terminal, top + 1)]).toEqual([
		"5",
		"6",
	]);
	embed.focus();
	await send(terminal, "x");
	await settle(dom);
	expect([rowText(terminal, top), rowText(terminal, top + 1)]).toEqual([
		"6",
		"7",
	]);
	expect(children[0].written).toEqual(["x"]);
	await dom.dispose();
});

test("with scrollback=\"0\", the wheel passes to the page", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="2" scrollback="0" style="display: block"><div style="height: 40px"></div>`,
		spawn,
	);
	const top = Math.round(
		document.querySelector("embed")!.getBoundingClientRect().top,
	);
	children[0].options.onData("1\r\n2\r\n3");
	await settle(dom);
	await send(terminal, `\x1b[<65;2;${top + 1}M`);
	await settle(dom);
	expect(dom.window.scrollY).toBeGreaterThan(0);
	await dom.dispose();
});

test("the ptyEmbeds option takes none or shell, and throws on anything else", () => {
	for (const value of [true, "pty", {readable: null}, null, () => {}]) {
		expect(() => new TermDOM({ptyEmbeds: value as unknown as "shell"})).toThrow(
			new TypeError('ptyEmbeds must be "none" or "shell"'),
		);
	}
});

test("nothing a program writes reaches the terminal but its screen", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="20" height="3">`,
		spawn,
	);
	await dom.attach();
	document.querySelector("embed")!.focus();
	await settle(dom);
	const written = captureRawOutput(terminal);
	children[0].options.onData(
		"\x1b]0;TITLE\x07\x1b]2;TITLE\x1b\\" +
			"\x1b[?1049h\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h\x1b[?1004h" +
			"\x1b[?2004h\x1b[?1h\x1b=\x1b[?6h\x1b[?7l\x1b[4h\x1b[?47h" +
			"\x1b]8;;http://example.com\x1b\\link\x1b]8;;\x1b\\" +
			"\x1bPtmux;\x1b\x1b]0;PASS\x07\x1b\\\x1b_Gf=100;AAAA\x1b\\" +
			"\x1b[c\x1b[>c\x1b[6n\x1b[18t\x1b[2J\x1b[3J\x1bc\x1b[!p" +
			"\x1b[8;50;200t\x1b[3;1;1t\x07\x1b#8\x1b(0lqk\x1b(B shown",
	);
	await settle(dom);
	const output = written();
	expect(rowText(terminal, 0)).toContain("shown");
	for (const leak of [
		"\x1b]",
		"\x1bP",
		"\x1b_",
		"\x1bc",
		"\x1b=",
		"\x1b#",
		"\x1b(0",
		"\x1b[?1049",
		"\x1b[?47",
		"\x1b[?1000",
		"\x1b[?1002",
		"\x1b[?1003",
		"\x1b[?1006",
		"\x1b[?1004",
		"\x1b[?2004",
		"\x1b[?1h",
		"\x1b[?6h",
		"\x1b[?7l",
		"\x1b[4h",
		"\x1b[3J",
		"\x1b[!p",
		"t",
		"TITLE",
		"PASS",
		"\x07",
	]) {
		expect(
			leak === "t" ? /\x1b\[[\d;]*t/.test(output) : output.includes(leak),
		).toBe(false);
	}
	await dom.dispose();
});

test("a drag that leaves the box is held to its edges, and the border is not the program's", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<div style="height: 2px"></div><embed type="application/x-pty" src="sh" width="10" height="3" style="display: block; margin-left: 4px; border: 1px solid; padding: 1px 2px; box-sizing: content-box">`,
		spawn,
	);
	children[0].options.onData("\x1b[?1002h\x1b[?1006h");
	await settle(dom);
	const box = document.querySelector("embed")!.getBoundingClientRect();
	const left = Math.round(box.left) + 1 + 2 + 1;
	const top = Math.round(box.top) + 1 + 1 + 1;
	await send(terminal, `\x1b[<0;${left - 3};${top - 2}M`);
	await send(terminal, `\x1b[<0;${left - 3};${top - 2}m`);
	await send(terminal, `\x1b[<0;${left - 1};${top}M`);
	await send(terminal, `\x1b[<0;${left - 1};${top}m`);
	expect(children[0].written).toEqual([]);
	await send(terminal, `\x1b[<0;${left};${top}M`);
	await send(terminal, "\x1b[<32;1;1M");
	await send(terminal, `\x1b[<32;${left + 40};${top + 20}M`);
	await send(terminal, `\x1b[<0;${left + 40};${top + 20}m`);
	expect(children[0].written).toEqual([
		"\x1b[<0;1;1M",
		"\x1b[<32;1;1M",
		"\x1b[<32;10;3M",
		"\x1b[<0;10;3m",
	]);
	await dom.dispose();
});

test("an embed the terminal's width sizes follows the terminal, and a box too small still gives one cell", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" style="display: block; width: 100%; height: 3px">`,
		spawn,
	);
	await settle(dom);
	expect(children[0].sizes.at(-1)).toEqual([40, 3]);
	terminal.resize(25, 12);
	(terminal as unknown as {emit(event: string): void}).emit("SIGWINCH");
	await until(() => dom.window.innerWidth === 25);
	await settle(dom);
	expect(children[0].sizes.at(-1)).toEqual([25, 3]);
	const embed = document.querySelector("embed")!;
	embed.style.width = "0";
	embed.style.height = "0";
	await settle(dom);
	for (const [cols, rows] of children[0].sizes) {
		expect(cols).toBeGreaterThan(0);
		expect(rows).toBeGreaterThan(0);
	}
	await dom.dispose();
});

test("keys go to the focused embed alone, a click moves them, and an ended program lets Tab go", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed id=one type="application/x-pty" src="one" width="10" height="2" style="display: block">` +
			`<embed id=two type="application/x-pty" src="two" width="10" height="2" style="display: block">` +
			"<button>after</button>",
		spawn,
	);
	await settle(dom);
	const one = document.getElementById("one")!;
	const two = document.getElementById("two")!;
	one.focus();
	await send(terminal, "a");
	const top = Math.round(two.getBoundingClientRect().top);
	await send(terminal, `\x1b[<0;2;${top + 1}M`);
	await send(terminal, `\x1b[<0;2;${top + 1}m`);
	expect(document.activeElement).toBe(two);
	await send(terminal, "b");
	expect(children[0].written).toEqual(["a"]);
	expect(children[1].written).toEqual(["b"]);
	children[1].options.onExit(0, null);
	await settle(dom);
	await send(terminal, "\t");
	expect(children[1].written).toEqual(["b"]);
	expect(document.activeElement).toBe(document.querySelector("button"));
	await dom.dispose();
});

// A press on an embed is its program's, as one on an iframe is its page's:
// the embedding document's selection neither starts, follows the drag nor
// paints, even where the drag leaves the embed. One that started in the
// document goes on over the embed.
test("a drag from an embed starts no selection in the document", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<p>host text</p><embed type="application/x-pty" src="sh" width="10" height="3" style="display: block"><p>footer row</p>`,
		spawn,
	);
	const top = Math.round(
		document.querySelector("embed")!.getBoundingClientRect().top,
	);
	const footer = top + 4;
	const painted = (): string => terminal.getScreenContents();
	for (const mode of ["\x1b[?1002h\x1b[?1006h", "\x1b[?1002l"]) {
		children[0].options.onData(mode);
		await settle(dom);
		const before = painted();
		await send(terminal, `\x1b[<0;3;${top + 2}M`);
		await send(terminal, `\x1b[<32;6;${top + 3}M`);
		await send(terminal, `\x1b[<32;8;${footer}M`);
		await settle(dom);
		const selection = dom.window.getSelection()!;
		expect(selection.toString()).toBe("");
		expect(painted()).toBe(before);
		await send(terminal, `\x1b[<0;8;${footer}m`);
		await settle(dom);
		expect(dom.window.getSelection()!.toString()).toBe("");
		expect(painted()).toBe(before);
	}
	const hostRow =
		Math.round(document.querySelector("p")!.getBoundingClientRect().top) + 1;
	await send(terminal, `\x1b[<0;1;${hostRow}M`);
	await send(terminal, `\x1b[<32;3;${top + 1}M`);
	await send(terminal, `\x1b[<32;5;${footer}M`);
	await send(terminal, `\x1b[<0;5;${footer}m`);
	await settle(dom);
	expect(dom.window.getSelection()!.toString()).toContain("host text");
	expect(dom.window.getSelection()!.toString()).toContain("foot");
	await dom.dispose();
});

const HOVER_PAGE =
	"<style>#t:hover ~ #out { display: none }</style>" +
	`<p id="t">target here</p><p id="out">idle marker</p>`;

test("a page in an embed is hovered through its host, which has no hover of its own", async () => {
	const {spawn, pages} = pageSpawner(HOVER_PAGE);
	const {dom, terminal, document} = await mount(
		`<p>chrome</p><embed type="application/x-pty" src="page" width="30" height="6" style="display: block">`,
		spawn,
	);
	await dom.attach();
	const visible = (): string => terminal.getVisibleText();
	await until(() => visible().includes("idle marker"));
	expect(visible()).toContain("target here");
	const page = pages[0].document;
	const box = document.querySelector("embed")!.getBoundingClientRect();
	const target = page.getElementById("t")!.getBoundingClientRect();
	const col = Math.round(box.left + target.left) + 3;
	const row = Math.round(box.top + target.top) + 1;
	await send(terminal, `\x1b[<35;${col};${row}M`);
	await send(terminal, `\x1b[<35;${col + 1};${row}M`);
	await until(() => !visible().includes("idle marker"));
	expect(page.getElementById("t")!.matches(":hover")).toBe(true);
	expect(visible()).not.toContain("idle marker");
	await dom.dispose();
});

// How many times each of DECSET and DECRST 1003 was written.
function motionAsks(output: string): [number, number] {
	return [
		output.split("\x1b[?1003h").length - 1,
		output.split("\x1b[?1003l").length - 1,
	];
}

test("the terminal is asked for motion while a program in a box asks for it, and no longer", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="3" style="display: block">`,
		spawn,
	);
	await dom.attach();
	await settle(dom);
	const written = captureRawOutput(terminal);
	const embed = document.querySelector("embed")!;
	const say = async (data: string): Promise<[number, number]> => {
		children.at(-1)!.options.onData(data);
		await settle(dom);
		return motionAsks(written());
	};
	const style = async (css: string): Promise<[number, number]> => {
		embed.style.cssText = css;
		await settle(dom);
		return motionAsks(written());
	};
	expect(await say("\x1b[?1002h\x1b[?1006h")).toEqual([0, 0]);
	expect(await say("\x1b[?1003h")).toEqual([1, 0]);
	expect(await say("\x1b[?1003l")).toEqual([1, 1]);
	expect(await say("\x1b[?1003h")).toEqual([2, 1]);
	expect(await style("display: none")).toEqual([2, 2]);
	expect(await style("display: block")).toEqual([3, 2]);
	expect(await style("display: block; visibility: hidden")).toEqual([3, 3]);
	expect(await style("display: block")).toEqual([4, 3]);
	children[0].options.onExit(0, null);
	await settle(dom);
	expect(motionAsks(written())).toEqual([4, 4]);
	embed.setAttribute("src", "again");
	await settle(dom);
	expect(await say("\x1b[?1003h")).toEqual([5, 4]);
	embed.remove();
	await settle(dom);
	expect(motionAsks(written())).toEqual([5, 5]);
	// A hover rule of the host's own keeps motion on whatever the program does.
	document.body.innerHTML =
		`<style>p:hover { color: red }</style><p>host</p><embed type="application/x-pty" src="sh" width="10" height="3">`;
	await settle(dom);
	expect(motionAsks(written())).toEqual([6, 5]);
	expect(await say("\x1b[?1003h")).toEqual([6, 5]);
	expect(await say("\x1b[?1003l")).toEqual([6, 5]);
	await dom.dispose();
});

test("motion with no button reaches a program that asked for any motion, at its own cell, and only over its box", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<div style="height: 20px"></div><embed type="application/x-pty" src="sh" width="10" height="3" style="display: block; margin-left: 4px; border: 1px solid; padding: 1px 2px; box-sizing: content-box"><div style="height: 20px"></div>`,
		spawn,
	);
	children[0].options.onData("\x1b[?1003h\x1b[?1006h");
	dom.window.scrollTo(0, 15);
	await settle(dom);
	expect(dom.window.scrollY).toBe(15);
	const box = document.querySelector("embed")!.getBoundingClientRect();
	const left = Math.round(box.left) + 1 + 2 + 1;
	const top = Math.round(box.top) + 1 + 1 + 1;
	const moved = async (col: number, row: number): Promise<string[]> => {
		children[0].written.length = 0;
		await send(terminal, `\x1b[<35;${col};${row}M`);
		await settle(dom);
		return [...children[0].written];
	};
	expect(await moved(left, top)).toEqual(["\x1b[<35;1;1M"]);
	expect(await moved(left + 9, top + 2)).toEqual(["\x1b[<35;10;3M"]);
	expect(await moved(left + 4, top + 1)).toEqual(["\x1b[<35;5;2M"]);
	// The padding, the border, and the page around the embed.
	expect(await moved(left - 1, top)).toEqual([]);
	expect(await moved(left + 10, top)).toEqual([]);
	expect(await moved(left, top - 1)).toEqual([]);
	expect(await moved(left, top + 3)).toEqual([]);
	expect(await moved(left - 4, top)).toEqual([]);
	expect(await moved(left, top + 6)).toEqual([]);
	expect(await moved(1, 1)).toEqual([]);
	await dom.dispose();
});

test("motion over what covers an embed is not its program's, and the embed is hovered as any element", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<div style="position: relative"><embed type="application/x-pty" src="sh" width="10" height="3" style="display: block"><div id="cover" style="position: absolute; left: 0; top: 0; width: 4px; height: 3px">menu</div></div>`,
		spawn,
	);
	const embed = document.querySelector("embed")!;
	const heard: string[] = [];
	for (const type of ["mouseover", "mousemove", "mouseout"]) {
		embed.addEventListener(type, () => heard.push(type));
	}
	children[0].options.onData("\x1b[?1003h\x1b[?1006h");
	await settle(dom);
	const top = Math.round(embed.getBoundingClientRect().top);
	await send(terminal, `\x1b[<35;2;${top + 2}M`);
	await settle(dom);
	expect(children[0].written).toEqual([]);
	expect(heard).toEqual([]);
	await send(terminal, `\x1b[<35;7;${top + 2}M`);
	await settle(dom);
	expect(children[0].written).toEqual(["\x1b[<35;7;2M"]);
	expect(heard).toEqual(["mouseover", "mousemove"]);
	await send(terminal, `\x1b[<35;3;${top + 2}M`);
	await settle(dom);
	expect(children[0].written).toEqual(["\x1b[<35;7;2M"]);
	expect(heard).toEqual(["mouseover", "mousemove", "mouseout"]);
	await dom.dispose();
});

test("a program that asked for less than any motion hears none with no button held", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="3" style="display: block">` +
			`<embed type="application/x-pty" src="any" width="10" height="3" style="display: block">`,
		spawn,
	);
	// Another program's asking has the terminal report motion over this one.
	children[1].options.onData("\x1b[?1003h\x1b[?1006h");
	const top = Math.round(
		document.querySelector("embed")!.getBoundingClientRect().top,
	);
	for (const mode of [1000, 1002, 9]) {
		children[0].options.onData(`\x1b[?${mode}h\x1b[?1006h`);
		await settle(dom);
		await send(terminal, `\x1b[<35;2;${top + 2}M`);
		await settle(dom);
		expect(children[0].written).toEqual([]);
		children[0].options.onData(`\x1b[?${mode}l`);
	}
	children[0].options.onData("\x1b[?1002h");
	await settle(dom);
	await send(terminal, `\x1b[<0;2;${top + 2}M`);
	await send(terminal, `\x1b[<32;3;${top + 2}M`);
	await send(terminal, `\x1b[<0;3;${top + 2}m`);
	await send(terminal, `\x1b[<35;4;${top + 2}M`);
	await settle(dom);
	expect(children[0].written).toEqual([
		"\x1b[<0;2;2M",
		"\x1b[<32;3;2M",
		"\x1b[<0;3;2m",
	]);
	expect(children[1].written).toEqual([]);
	await send(terminal, `\x1b[<35;4;${top + 5}M`);
	await settle(dom);
	expect(children[1].written).toEqual(["\x1b[<35;4;2M"]);
	await dom.dispose();
});

test("motion between frames reaches the program once, at the last cell, and before the press or key after it", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="3" style="display: block">`,
		spawn,
	);
	children[0].options.onData("\x1b[?1003h\x1b[?1006h");
	await settle(dom);
	const top = Math.round(
		document.querySelector("embed")!.getBoundingClientRect().top,
	);
	const row = top + 2;
	await send(
		terminal,
		`\x1b[<35;2;${row}M\x1b[<35;3;${row}M\x1b[<35;4;${row}M` +
			`\x1b[<0;5;${row}M\x1b[<0;5;${row}m`,
	);
	await settle(dom);
	expect(children[0].written).toEqual([
		"\x1b[<35;4;2M",
		"\x1b[<0;5;2M",
		"\x1b[<0;5;2m",
	]);
	expect(document.activeElement).toBe(document.querySelector("embed"));
	children[0].written.length = 0;
	await send(terminal, `\x1b[<35;6;${row}M\x1b[<35;7;${row}Mx`);
	await settle(dom);
	expect(children[0].written).toEqual(["\x1b[<35;7;2M", "x"]);
	children[0].written.length = 0;
	await send(terminal, `\x1b[<35;8;${row}M\x1b[<35;2;${row + 5}M`);
	await settle(dom);
	expect(children[0].written).toEqual([]);
	await dom.dispose();
});

test("motion carries its modifiers to the program, in the encoding it asked for", async () => {
	const {spawn, children} = fakeSpawner();
	const {dom, terminal, document} = await mount(
		`<embed type="application/x-pty" src="sh" width="10" height="3" style="display: block">`,
		spawn,
	);
	const top = Math.round(
		document.querySelector("embed")!.getBoundingClientRect().top,
	);
	const moved = async (code: number): Promise<string[]> => {
		children[0].written.length = 0;
		await send(terminal, `\x1b[<${code};3;${top + 2}M`);
		await settle(dom);
		return [...children[0].written];
	};
	children[0].options.onData("\x1b[?1003h\x1b[?1006h");
	await settle(dom);
	expect(await moved(35 + 4)).toEqual(["\x1b[<39;3;2M"]);
	expect(await moved(35 + 8)).toEqual(["\x1b[<43;3;2M"]);
	expect(await moved(35 + 16)).toEqual(["\x1b[<51;3;2M"]);
	expect(await moved(35 + 28)).toEqual(["\x1b[<63;3;2M"]);
	children[0].options.onData("\x1b[?1006l\x1b[?1015h");
	await settle(dom);
	expect(await moved(35 + 4)).toEqual(["\x1b[71;3;2M"]);
	children[0].options.onData("\x1b[?1015l");
	await settle(dom);
	expect(await moved(35)).toEqual(["\x1b[M" + String.fromCharCode(67, 35, 34)]);
	await dom.dispose();
});

test("a page in an embed of a page in an embed is hovered through both", async () => {
	const fake = fakeSpawner();
	const {spawn, pages} = pageSpawner(
		`<p>inner chrome</p><embed type="application/x-pty" src="sh" width="10" height="3" style="display: block">`,
		fake.spawn,
	);
	const {dom, terminal, document} = await mount(
		`<p>chrome</p><embed type="application/x-pty" src="page" width="30" height="6" style="display: block">`,
		spawn,
	);
	await dom.attach();
	const written = captureRawOutput(terminal);
	await until(() => fake.children.length === 1);
	fake.children[0].options.onData("\x1b[?1003h\x1b[?1006hprogram");
	await until(() => terminal.getVisibleText().includes("program"));
	await until(() => motionAsks(written())[0] === 1);
	const outer = document.querySelector("embed")!.getBoundingClientRect();
	const inner =
		pages[0].document.querySelector("embed")!.getBoundingClientRect();
	const col = Math.round(outer.left + inner.left) + 4;
	const row = Math.round(outer.top + inner.top) + 2;
	await send(terminal, `\x1b[<35;${col};${row}M`);
	await until(() => fake.children[0].written.length > 0);
	expect(fake.children[0].written).toEqual(["\x1b[<35;4;2M"]);
	fake.children[0].options.onData("\x1b[?1003l");
	await until(() => motionAsks(written())[1] === 1);
	expect(motionAsks(written())).toEqual([1, 1]);
	for (const page of pages) {
		await page.dispose();
	}
	await dom.dispose();
});

const HIDDEN_EMBEDS: Array<[string, string, string]> = [
	["no box of its own", `<embed style="display: none"`, "embed"],
	["no box for its parent", "<div hidden><embed", "div"],
	["hidden", `<embed style="visibility: hidden"`, "embed"],
];

for (const [name, open, hider] of HIDDEN_EMBEDS) {
	test(`a program whose embed has ${name} asks no frame of the page, is answered, and shows its screen once shown`, async () => {
		const {spawn, children} = fakeSpawner();
		const {dom, terminal, document} = await mount(
			`<p>page</p>${open} type="application/x-pty" src="sh" width="20" height="3">`,
			spawn,
		);
		await dom.attach();
		await settle(dom);
		const written = captureRawOutput(terminal);
		const frames = _(dom).renderCount;
		for (let frame = 0; frame < 50; frame++) {
			children[0].options.onData(`\x1b[H\x1b[2Kframe ${frame}`);
			await new Promise((resolve) => setTimeout(resolve, 2));
		}
		children[0].options.onData("\x1b[6n\x1b[c");
		await new Promise((resolve) => setTimeout(resolve, 60));
		expect(_(dom).renderCount).toBe(frames);
		expect(written()).toBe("");
		expect(children[0].written.join("")).toContain("\x1b[1;9R");
		expect(children[0].written.join("")).toMatch(/\x1b\[\?[\d;]+c/);
		expect(terminal.getVisibleText()).not.toContain("frame");
		const element = document.querySelector(hider) as HTMLElement;
		element.hidden = false;
		element.style.cssText = "";
		await settle(dom);
		expect(terminal.getVisibleText()).toContain("frame 49");
		children[0].options.onData("\x1b[H\x1b[2Kshown again");
		await settle(dom);
		expect(terminal.getVisibleText()).toContain("shown again");
		await dom.dispose();
	});
}

test("what a program with no box writes adds nothing to the frames and bytes of one that shows", async () => {
	const run =
		async (extra: string): Promise<{frames: number; bytes: string}> => {
			const {spawn, children} = fakeSpawner();
			const {dom, terminal} = await mount(
				`<embed type="application/x-pty" src="sh" width="20" height="3" style="display: block">${extra}`,
				spawn,
			);
			await dom.attach();
			await settle(dom);
			// An answer to a question asked at attach, arriving within the
			// frames counted, draws one more frame, which a slow machine
			// shows.
			await until(() => _(dom).exchange.pendingReplies.length === 0);
			await settle(dom);
			const written = captureRawOutput(terminal);
			const before = _(dom).renderCount;
			for (let frame = 0; frame < 12; frame++) {
				for (const child of children) {
					child.options.onData(`\x1b[H\x1b[2Kframe ${frame}`);
				}
				await settle(dom);
			}
			// Whether the cursor is hidden as a frame opens, and whether the
			// cell size and DA1 queries go out before the capture, depend on
			// timing, not on the hidden embed.
			const bytes = written()
				.replaceAll("\x1b[?25l", "")
				.replaceAll("\x1b[16t", "")
				.replaceAll("\x1b[c", "");
			const result = {frames: _(dom).renderCount - before, bytes};
			expect(terminal.getVisibleText()).toContain("frame 11");
			await dom.dispose();
			return result;
		};
	const alone = await run("");
	const beside = await run(
		`<embed type="application/x-pty" src="sh" width="20" height="3" style="display: none">`,
	);
	expect(alone.frames).toBeGreaterThanOrEqual(12);
	expect(beside.bytes).toBe(alone.bytes);
	// A slow machine can draw a frame more, which writes nothing.
	expect(beside.frames).toBeLessThan(alone.frames + 6);
});

test("\"auto\", the old name for \"shell\", still runs the program", async () => {
	const {spawn, children} = fakeSpawner();
	replaceSpawner(spawn);
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport, ptyEmbeds: "auto"});
	dom.document.body.innerHTML =
		`<embed type="application/x-pty" src="top" width="10" height="2">`;
	await nextFrame(dom);
	await until(() => children.length === 1);
	expect(children.length).toBe(1);
	await dom.dispose();
});
