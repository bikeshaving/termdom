/**
 * Images in the kitty graphics protocol
 *
 * An image's pixels go to the terminal once, and its box is painted as
 * placeholder cells: U+10EEEE with diacritics naming the row and column,
 * in a 24-bit foreground color that is the image's id. The tests read the
 * escapes the terminal is sent and the cells left in the mock terminal's
 * buffer.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM, type TermDOMOptions} from "../src/index.ts";
import {toBase64} from "../src/internal/base64.ts";
import {CellGrid} from "../src/internal/cells.ts";
import {toCellColor} from "../src/internal/cssvalues.ts";
import {encodePNG} from "../src/internal/imagecodecs.ts";
import {
	getPlaceholder,
	isPlaceholderChar,
	KittyImages,
	MAX_PLACEHOLDER_CELLS,
	placeKittyImage,
	readPlaceholder,
	takeKittyOutput,
} from "../src/internal/kitty.ts";
import {canCreateRealms} from "../src/internal/realms.ts";
import {_} from "../src/internal/slots.ts";
import {QUERIES} from "../terminals/queries.ts";
import {
	captureRawOutput,
	MockProcess,
	nextFrame,
	scriptReplies,
	until,
} from "./test-utils.ts";

type RGBA = [number, number, number, number];

function png(
	width: number,
	height: number,
	paint: (x: number, y: number) => RGBA,
): string {
	const data = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			data.set(paint(x, y), (y * width + x) * 4);
		}
	}
	let binary = "";
	for (const byte of encodePNG({width, height, data})) {
		binary += String.fromCharCode(byte);
	}
	return `data:image/png;base64,${btoa(binary)}`;
}

const RED: RGBA = [255, 0, 0, 255];
const GREEN: RGBA = [0, 255, 0, 255];
const BLUE: RGBA = [0, 0, 255, 255];
const WHITE: RGBA = [255, 255, 255, 255];

// 16 by 32 in bands 8 pixels tall: 2 columns by 2 rows of 8 by 16 cells.
const BANDS = png(
	16,
	32,
	(_x, y) => [RED, GREEN, BLUE, WHITE][Math.floor(y / 8)],
);

const KITTY_QUERY = "\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\";
const KITTY_OK = "\x1b_Gi=31;OK\x1b\\";
const VERSION_QUERY = "\x1b[>0q";
const TMUX_VERSION = "\x1bP>|tmux 3.6b\x1b\\";

function wrapForTmux(escape: string): string {
	return `\x1bPtmux;${escape.replaceAll("\x1b", "\x1b\x1b")}\x1b\\`;
}

// The graphics escapes sent through tmux, unwrapped.
function unwrapTmux(raw: string): string {
	const wrapped =
		raw.match(/\x1bPtmux;\x1b\x1b_G[^\x1b]*\x1b\x1b\\\x1b\\/g) ?? [];
	return wrapped
		.map((escape) => escape.slice(7, -2).replaceAll("\x1b\x1b", "\x1b"))
		.join("");
}

// A frame's output, which a flush to the scrollback is not.
const FRAME_START = "\x1b[?2026h";

// The foreground, which names the image, of the lowest cell anywhere in
// the terminal's buffer that holds the placeholder at `row`, `col`, or
// -1.
function findPlaceholder(
	terminal: MockProcess,
	row: number,
	col: number,
): number {
	const buffer = (terminal as any).terminal.buffer.active;
	for (let line = buffer.length - 1; line >= 0; line--) {
		for (let at = 0; at < 40; at++) {
			const found = buffer.getLine(line).getCell(at);
			if (found.getChars() === getPlaceholder(row, col)) {
				return found.getFgColor() as number;
			}
		}
	}
	return -1;
}

function settle(ms = 50): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

// Swaps in a CompressionStream that holds its output until `release`, to
// end a session while a frame's images encode.
function holdCompression(): {
	started: Promise<void>;
	count: () => number;
	release: () => void;
	restore: () => void;
} {
	const global = globalThis as {CompressionStream: typeof CompressionStream};
	const Real = global.CompressionStream;
	let started!: () => void;
	const startedPromise = new Promise<void>((resolve) => (started = resolve));
	let release!: () => void;
	const gate = new Promise<void>((resolve) => (release = resolve));
	let count = 0;
	global.CompressionStream = class {
		readable: ReadableStream<Uint8Array>;
		writable: WritableStream<BufferSource>;
		constructor(format: CompressionFormat) {
			const real = new Real(format);
			this.writable = real.writable;
			this.readable = real.readable.pipeThrough(
				new TransformStream<Uint8Array, Uint8Array>({start: () => gate}),
			);
			count++;
			started();
		}
	} as unknown as typeof CompressionStream;
	return {
		started: startedPromise,
		count: () => count,
		release,
		restore: () => {
			global.CompressionStream = Real;
		},
	};
}

interface Upload {
	control: Record<string, string>;
	payload: string;
}

// The images sent: each transmission's keys, and its chunks' payloads
// joined.
function readUploads(raw: string): Upload[] {
	const uploads: Upload[] = [];
	for (const [, control, payload] of raw.matchAll(
		/\x1b_G([^;\x1b]*)(?:;([^\x1b]*))?\x1b\\/g,
	)) {
		const keys = Object.fromEntries(
			control.split(",").map((pair) => pair.split("=")),
		);
		if (keys.a === "T") {
			uploads.push({control: keys, payload: payload ?? ""});
		} else if (keys.a === undefined && uploads.length > 0) {
			uploads[uploads.length - 1].payload += payload ?? "";
		}
	}
	return uploads;
}

async function readPixels(upload: Upload): Promise<Uint8Array> {
	const bytes = Uint8Array.from(atob(upload.payload), (c) => c.charCodeAt(0));
	const stream = new Blob([bytes])
		.stream()
		.pipeThrough(new DecompressionStream("deflate"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

function cell(
	terminal: MockProcess,
	col: number,
	row: number,
): {char: string; fg: number} {
	const at = (terminal as any).terminal.buffer.active.getLine(row).getCell(col);
	return {
		char: at.getChars() as string,
		fg: at.isFgRGB() ? (at.getFgColor() as number) : -1,
	};
}

async function mount(
	html: string,
	options: TermDOMOptions &
		{replies?: Array<{ask: string; reply: string | null}>} = {},
): Promise<{dom: TermDOM; terminal: MockProcess; output: () => string}> {
	const {replies = [], ...rest} = options;
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [
		{ask: "\x1b[16t", reply: "\x1b[6;16;8t"},
		...replies,
	]);
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src data:",
		colorDepth: "rgb",
		images: "kitty",
		...rest,
	});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	return {dom, terminal, output};
}

async function loaded(dom: TermDOM): Promise<void> {
	const images = [...dom.document.images];
	await Promise.all(images.map((image) => image.decode().catch(() => {})));
	await nextFrame(dom);
}

test("an image is sent once and its box painted with placeholders", async () => {
	const {dom, terminal, output} = await mount(`<img src="${BANDS}">`);
	await loaded(dom);
	const [upload, ...rest] = readUploads(output());
	expect(rest).toEqual([]);
	expect(upload.control).toMatchObject({
		U: "1",
		f: "32",
		o: "z",
		s: "16",
		v: "32",
		c: "2",
		r: "2",
		q: "2",
	});
	const id = Number(upload.control.i);
	for (const [col, row] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
		expect(cell(terminal, col, row)).toEqual({
			char: getPlaceholder(row, col),
			fg: id,
		});
	}
	// Pixel for pixel, at the terminal's cell size.
	const pixels = await readPixels(upload);
	expect(pixels.length).toBe(16 * 32 * 4);
	const at = (x: number, y: number) =>
		Array.from(pixels.subarray((y * 16 + x) * 4, (y * 16 + x) * 4 + 4));
	expect(at(3, 3)).toEqual(RED);
	expect(at(3, 12)).toEqual(GREEN);
	expect(at(12, 20)).toEqual(BLUE);
	expect(at(12, 28)).toEqual(WHITE);
	dom.dispose();
});

test("without CompressionStream the pixels are sent as they are", async () => {
	const global = globalThis as {CompressionStream?: unknown};
	const saved = global.CompressionStream;
	delete global.CompressionStream;
	try {
		const {dom, terminal, output} =
			await mount(`<p>a</p><img src="${BANDS}"><p>b</p>`);
		await loaded(dom);
		const [upload] = readUploads(output());
		expect(upload.control.o).toBe(undefined);
		const pixels =
			Uint8Array.from(atob(upload.payload), (c) => c.charCodeAt(0));
		expect(pixels.length).toBe(16 * 32 * 4);
		expect(Array.from(pixels.subarray(0, 4))).toEqual(RED);
		expect(cell(terminal, 0, 0).char).toBe("a");
		dom.dispose();
	} finally {
		global.CompressionStream = saved;
	}
});

test("a repaint of the rest of the page sends nothing again", async () => {
	const {dom, output} = await mount(`<img src="${BANDS}"><p id="p">a</p>`);
	await loaded(dom);
	dom.document.getElementById("p")!.textContent = "b";
	await nextFrame(dom);
	expect(readUploads(output()).length).toBe(1);
	dom.dispose();
});

test("the image is sent again on the screen fullscreen switches to", async () => {
	const {dom, output} =
		await mount(`<div id="stage"><img src="${BANDS}"></div>`);
	await loaded(dom);
	const [before] = readUploads(output());
	await dom.document.getElementById("stage")!.requestFullscreen();
	await nextFrame(dom);
	const text = output();
	const switched = text.indexOf("\x1b[?1049h");
	const freed = text.indexOf(`\x1b_Ga=d,d=I,i=${before.control.i},q=2\x1b\\`);
	expect(switched).toBeGreaterThan(-1);
	expect(freed).toBeGreaterThan(-1);
	expect(freed).toBeLessThan(switched);
	expect(readUploads(text.slice(switched)).length).toBe(1);
	dom.dispose();
});

test("an image no cell shows is freed at once on the alternate screen, and kept on the main one", async () => {
	const {dom, output} = await mount(
		`<div id="stage"><img id="a" src="${BANDS}"></div><img id="b" src="${BANDS}">`,
	);
	await loaded(dom);
	const [flow] = readUploads(output());
	let mark = output().length;
	dom.document.getElementById("b")!.remove();
	await nextFrame(dom);
	expect(output().slice(mark)).not.toContain(`a=d,d=I,i=${flow.control.i},`);

	await dom.document.getElementById("stage")!.requestFullscreen();
	await nextFrame(dom);
	const text = output();
	const [shown] = readUploads(text.slice(text.indexOf("\x1b[?1049h")));
	mark = output().length;
	dom.document.getElementById("a")!.remove();
	await nextFrame(dom);
	expect(output().slice(mark))
		.toContain(`\x1b_Ga=d,d=I,i=${shown.control.i},q=2\x1b\\`);
	dom.dispose();
});

test("a screen with no scrollback keeps no image no cell shows", async () => {
	const images = new KittyImages(() => ({width: 8, height: 16}));
	const size = {width: 4, height: 4, cols: 1, rows: 1};
	const draw = () => new Uint8ClampedArray(64);
	const id = placeKittyImage(images, "small", 0, size, draw).id;
	await takeKittyOutput(images, new CellGrid(1, 1), false);
	const screen = new CellGrid(1, 1);
	expect(await takeKittyOutput(images, screen, true)).toBe("");
	expect(await takeKittyOutput(images, screen, false))
		.toBe(`\x1b_Ga=d,d=I,i=${id},q=2\x1b\\`);
});

test("an image stays in pixels in the scrollback after dispose", async () => {
	const {dom, terminal, output} = await mount(`<p>a</p><img src="${BANDS}">`);
	await loaded(dom);
	const [upload] = readUploads(output());
	const mark = output().length;
	await dom.dispose();
	const after = output().slice(mark);
	expect(after).not.toContain(`a=d,d=I,i=${upload.control.i},`);
	expect(after).toContain(getPlaceholder(1, 1));
	expect(findPlaceholder(terminal, 1, 1)).toBe(Number(upload.control.i));
});

test("an image stays in pixels in the scrollback when the document seals", async () => {
	const {dom, terminal, output} = await mount(`<img src="${BANDS}">`);
	await loaded(dom);
	const [upload] = readUploads(output());
	const mark = output().length;
	dom.document.close();
	await settle();
	const after = output().slice(mark);
	expect(after).not.toContain(`a=d,d=I,i=${upload.control.i},`);
	expect(after).toContain(getPlaceholder(1, 1));
	expect(findPlaceholder(terminal, 1, 1)).toBe(Number(upload.control.i));
	dom.dispose();
});

test("dispose frees the images the page no longer shows", async () => {
	const {dom, output} = await mount(`<img id="i" src="${BANDS}"><p>a</p>`);
	await loaded(dom);
	const [upload] = readUploads(output());
	dom.document.getElementById("i")!.remove();
	await nextFrame(dom);
	await dom.dispose();
	expect(output()).toContain(`\x1b_Ga=d,d=I,i=${upload.control.i},q=2\x1b\\`);
});

test("a resized box sends the image again at the new size", async () => {
	const {dom, output} = await mount(`<img id="i" src="${BANDS}">`);
	await loaded(dom);
	dom.document.getElementById("i")!.style.width = "4px";
	await nextFrame(dom);
	const uploads = readUploads(output());
	expect(uploads.length).toBe(2);
	expect(uploads[1].control).toMatchObject({s: "32", v: "64", c: "4", r: "4"});
	expect(uploads[1].control.i).not.toBe(uploads[0].control.i);
	dom.dispose();
});

test("a box clipped by a scroller shows the placeholders of the rows it shows", async () => {
	const {dom, terminal} = await mount(
		`<div id="s" style="height: 1px; overflow: hidden"><img src="${BANDS}"></div>`,
	);
	await loaded(dom);
	expect(cell(terminal, 0, 0).char).toBe(getPlaceholder(0, 0));
	expect(cell(terminal, 0, 1).char).not.toBe(getPlaceholder(1, 0));
	dom.document.getElementById("s")!.scrollTop = 1;
	await nextFrame(dom);
	expect(cell(terminal, 0, 0).char).toBe(getPlaceholder(1, 0));
	expect(cell(terminal, 1, 0).char).toBe(getPlaceholder(1, 1));
	dom.dispose();
});

// A message body drawn in an iframe, as an email client draws one, shows
// its pictures in pixels too. Its frame painted them in cells.
(canCreateRealms() ? test : test.skip)(
	"an image in an iframe is sent and its box painted with placeholders",
	async () => {
		const {dom, terminal, output} = await mount(
			`<iframe srcdoc='<body style="margin: 0"><img src="${BANDS}"></body>' style="display: block; border: 0; width: 10ch; height: 4px"></iframe>`,
		);
		await until(() => readUploads(output()).length > 0);
		await nextFrame(dom);
		const [upload] = readUploads(output());
		expect(upload?.control).toMatchObject({c: "2", r: "2"});
		const id = Number(upload.control.i);
		for (const [col, row] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
			expect(cell(terminal, col, row)).toEqual({
				char: getPlaceholder(row, col),
				fg: id,
			});
		}
		dom.dispose();
	},
);

// On the alternate screen an image no cell shows is freed. A frame scrolled
// back into view had kept its cells, which named the freed image.
(canCreateRealms() ? test : test.skip)(
	"an iframe's image freed while scrolled out of view is sent again when it shows",
	async () => {
		const {dom, terminal, output} = await mount(
			`<div id="stage" style="height: 4px; overflow: hidden"><iframe srcdoc='<body style="margin: 0"><img src="${BANDS}"></body>' style="display: block; border: 0; width: 10ch; height: 4px"></iframe><div style="height: 20px"></div></div>`,
		);
		await until(() => readUploads(output()).length > 0);
		const stage = dom.document.getElementById("stage")!;
		await stage.requestFullscreen();
		await nextFrame(dom);
		stage.scrollTop = 10;
		await nextFrame(dom);
		const mark = output().length;
		stage.scrollTop = 0;
		await nextFrame(dom);
		await until(() => readUploads(output().slice(mark)).length > 0);
		await nextFrame(dom);
		const [again] = readUploads(output().slice(mark));
		expect(again?.control).toMatchObject({c: "2", r: "2"});
		expect(cell(terminal, 0, 0)).toEqual({
			char: getPlaceholder(0, 0),
			fg: Number(again.control.i),
		});
		dom.dispose();
	},
);

// The last print draws a frame's cells from the grid it kept, and the
// images a print does not paint are freed.
(canCreateRealms() ? test : test.skip)(
	"an iframe's image stays in pixels in the scrollback after dispose",
	async () => {
		const {dom, output} = await mount(
			`<img src="${BANDS}" style="display: block"><iframe srcdoc='<body style="margin: 0"><img src="${BANDS}" style="width: 32px"></body>' style="display: block; border: 0; width: 10ch; height: 4px"></iframe>`,
		);
		await until(() => readUploads(output()).length > 1);
		await nextFrame(dom);
		const mark = output().length;
		await dom.dispose();
		expect(output().slice(mark)).not.toContain("a=d,d=I,");
	},
);

// A 3x3 image challenge sends one image and shows a ninth of it in each
// tile: a clipping box with the whole image, moved up and left in it.
test("an image moved in a clipping tile by percentages shows that part of it", async () => {
	const tile = (row: number, col: number) =>
		`<div style="overflow: hidden; position: relative; width: 16px; height: 32px; transform: scale(1)">` +
		`<img src="${BANDS}" style="position: relative; width: 300%; height: 300%; top: -${row}00%; left: -${col}00%"></div>`;
	const {dom, terminal} = await mount(
		[tile(0, 0), tile(1, 0), tile(1, 2)].join(""),
		{cellSize: {width: 8, height: 16}},
	);
	await loaded(dom);
	expect(
		[0, 2, 4].map((top) =>
			[[0, 0], [1, 1]].map(([col, row]) => cell(terminal, col, top + row).char),
		),
	).toEqual([
		[getPlaceholder(0, 0), getPlaceholder(1, 1)],
		[getPlaceholder(2, 0), getPlaceholder(3, 1)],
		[getPlaceholder(2, 4), getPlaceholder(3, 5)],
	]);
	dom.dispose();
});

test("in fewer than 24-bit colors an image draws in cells", async () => {
	const {dom, terminal, output} =
		await mount(`<img src="${BANDS}">`, {colorDepth: "256"});
	await loaded(dom);
	expect(readUploads(output())).toEqual([]);
	expect(cell(terminal, 0, 0).char).toBe("▄");
	dom.dispose();
});

test("a box past what placeholders can number draws in cells", async () => {
	const {dom, terminal, output} = await mount(
		`<img src="${BANDS}" style="width: ${MAX_PLACEHOLDER_CELLS + 1}px">`,
	);
	await loaded(dom);
	expect(readUploads(output())).toEqual([]);
	// Red over red, which is a space in red.
	expect(cell(terminal, 0, 0)).toEqual({char: " ", fg: -1});
	dom.dispose();
});

test("a canvas set to cells draws in cells while images send pixels", async () => {
	const {dom, terminal, output} = await mount(
		"<canvas id=\"c\" width=\"16\" height=\"32\"></canvas>",
		{canvas: "cells"},
	);
	const canvas = dom.document.getElementById("c") as HTMLCanvasElement;
	const context = canvas.getContext("2d")!;
	context.fillStyle = "red";
	context.fillRect(0, 0, 16, 32);
	await nextFrame(dom);
	expect(readUploads(output())).toEqual([]);
	expect(cell(terminal, 0, 0).char).not.toBe(getPlaceholder(0, 0));
	dom.dispose();
});

test("a canvas set to kitty sends each frame under a new id, and frees the last one after", async () => {
	const {dom, terminal, output} = await mount(
		"<canvas id=\"c\" width=\"16\" height=\"32\"></canvas>",
		{canvas: "kitty"},
	);
	const canvas = dom.document.getElementById("c") as HTMLCanvasElement;
	const context = canvas.getContext("2d")!;
	const marks: number[] = [];
	for (const color of ["red", "blue", "green"]) {
		marks.push(output().length);
		context.fillStyle = color;
		context.fillRect(0, 0, 16, 32);
		await nextFrame(dom);
	}
	const uploads = readUploads(output());
	const [one, two, three] = uploads.map((upload) => Number(upload.control.i));
	expect(uploads.length).toBe(3);
	expect(new Set([one, two, three]).size).toBe(3);
	expect(cell(terminal, 0, 0).fg).toBe(three);
	const pixels = await readPixels(uploads[2]);
	expect(Array.from(pixels.subarray(0, 4))).toEqual([0, 128, 0, 255]);
	dom.document.body.append("x");
	await nextFrame(dom);
	// No frame's cells name an image the terminal no longer holds: the
	// first image goes after the frame that moved the cells to the second.
	const text = output();
	const freed = (id: number) => text.indexOf(`\x1b_Ga=d,d=I,i=${id},q=2\x1b\\`);
	const named = (id: number, from: number) =>
		text.indexOf(
			`\x1b[38;2;${(id >> 16) & 255};${(id >> 8) & 255};${id & 255}m`,
			from,
		);
	expect(named(two, marks[1])).toBeGreaterThan(-1);
	expect(freed(one)).toBeGreaterThan(named(two, marks[1]));
	expect(freed(two)).toBeGreaterThan(named(three, marks[2]));
	expect(freed(three)).toBe(-1);
	dom.dispose();
});

for (const [name, version, drawn] of [
	["kitty", "\x1bP>|kitty(0.35.2)\x1b\\", true],
	["Ghostty", "\x1bP>|ghostty 1.1.3\x1b\\", true],
	[
		"WezTerm, which places no placeholders,",
		"\x1bP>|WezTerm 20240203\x1b\\",
		false,
	],
] as const) {
	test(`"auto" sends pixels to ${name} when it answers the query`, async () => {
		const {dom, terminal, output} = await mount(`<img src="${BANDS}">`, {
			images: "auto",
			replies: [
				{ask: KITTY_QUERY, reply: KITTY_OK},
				{ask: VERSION_QUERY, reply: version},
			],
		});
		await loaded(dom);
		expect(readUploads(output()).length).toBe(drawn ? 1 : 0);
		expect(cell(terminal, 0, 0).char === getPlaceholder(0, 0)).toBe(drawn);
		dom.dispose();
	});
}

test("a query answer split across reads is no keystrokes", async () => {
	for (const [head, tail] of [
		["\x1b_Gi=31;O", "K\x1b\\"],
		["\x1b_Gi=31;OK\x1b", "\\"],
	]) {
		const terminal = new MockProcess({cols: 40, rows: 12});
		scriptReplies(terminal, [
			{ask: "\x1b[16t", reply: "\x1b[6;16;8t"},
			{ask: VERSION_QUERY, reply: "\x1bP>|kitty(0.35.2)\x1b\\"},
		]);
		const stdin = terminal.stdin as unknown as
			{simulateResponse: (data: string) => void};
		const stdout =
			terminal.stdout as unknown as {write: (...args: unknown[]) => boolean};
		const write = stdout.write.bind(stdout);
		stdout.write = (...args: unknown[]) => {
			if (String(args[0]).includes(KITTY_QUERY)) {
				setTimeout(() => {
					stdin.simulateResponse(head);
					setTimeout(() => stdin.simulateResponse(tail), 0);
				}, 0);
			}
			return write(...args);
		};
		const output = captureRawOutput(terminal);
		const dom = new TermDOM({
			transport: terminal.transport,
			csp: "img-src data:",
			colorDepth: "rgb",
			images: "auto",
		});
		const keys: string[] = [];
		dom.document.addEventListener("keydown", (event) => {
			keys.push((event as KeyboardEvent).key);
		});
		dom.document.body.innerHTML = `<img src="${BANDS}">`;
		await nextFrame(dom);
		await loaded(dom);
		expect(keys).toEqual([]);
		expect(readUploads(output()).length).toBe(1);
		dom.dispose();
	}
});

test("\"auto\" in tmux asks the terminal it runs in, through it", async () => {
	const {dom, terminal, output} = await mount(`<img src="${BANDS}">`, {
		images: "auto",
		replies: [
			{ask: wrapForTmux(KITTY_QUERY), reply: KITTY_OK},
			{ask: wrapForTmux(VERSION_QUERY), reply: "\x1bP>|ghostty 1.4.0\x1b\\"},
			{ask: wrapForTmux("\x1b[>c"), reply: "\x1b[>1;10;0c"},
			{ask: VERSION_QUERY, reply: TMUX_VERSION},
		],
	});
	await loaded(dom);
	await until(() => readUploads(unwrapTmux(output())).length > 0);
	const text = output();
	expect(readUploads(text)).toEqual([]);
	const [upload] = readUploads(unwrapTmux(text));
	expect(cell(terminal, 0, 0)).toEqual({
		char: getPlaceholder(0, 0),
		fg: Number(upload.control.i),
	});
	dom.dispose();
});

test("\"auto\" draws in cells where the terminal does not answer", async () => {
	const {dom, terminal, output} =
		await mount(`<img src="${BANDS}">`, {images: "auto"});
	await loaded(dom);
	expect(output()).toContain(VERSION_QUERY);
	expect(output()).not.toContain(KITTY_QUERY);
	expect(readUploads(output())).toEqual([]);
	expect(cell(terminal, 0, 0).char).toBe("▄");
	dom.dispose();
});

// Every answer the terminal gives comes `ms` late, in the order asked, as
// through a loaded machine. `split` cuts an answer in two reads.
function delayAnswers(
	terminal: MockProcess,
	ms: number,
	split: (data: string) => string[] = (data) => [data],
): void {
	const stdin =
		terminal.stdin as unknown as {simulateResponse(data: string): void};
	const respond = stdin.simulateResponse.bind(stdin);
	// One queue, one timer: timers set apart can fire out of order on a
	// loaded machine, and a terminal never writes inside another answer.
	const queue: Array<{at: number; part: string}> = [];
	let timer: ReturnType<typeof setTimeout> | null = null;
	const deliver = (): void => {
		timer = null;
		respond(queue.shift()!.part);
		if (queue.length > 0) {
			timer = setTimeout(deliver, Math.max(0, queue[0].at - Date.now()));
		}
	};
	stdin.simulateResponse = (data) => {
		const last = queue.at(-1);
		let at = Math.max(Date.now() + ms, last === undefined ? 0 : last.at + 1);
		for (const part of split(data)) {
			queue.push({at, part});
			at += 20;
		}
		timer ??= setTimeout(deliver, Math.max(0, queue[0].at - Date.now()));
	};
}

async function mountLate(
	html: string,
	ms: number,
	options: TermDOMOptions & {split?: (data: string) => string[]} = {},
): Promise<{
	dom: TermDOM;
	terminal: MockProcess;
	output: () => string;
	keys: string[];
}> {
	const {split, ...rest} = options;
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [
		{ask: "\x1b[16t", reply: "\x1b[6;16;8t"},
		{ask: KITTY_QUERY, reply: KITTY_OK},
		{ask: VERSION_QUERY, reply: "\x1bP>|kitty(0.35.2)\x1b\\"},
	]);
	delayAnswers(terminal, ms, split);
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src data:",
		colorDepth: "rgb",
		images: "auto",
		...rest,
	});
	const keys: string[] = [];
	dom.document.addEventListener("keydown", (event) => {
		keys.push((event as KeyboardEvent).key);
	});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	return {dom, terminal, output, keys};
}

for (const ms of [900, 1100, 1500]) {
	test(`an image is drawn in kitty graphics when every answer comes ${ms} ms late`, async () => {
		const {dom, terminal, output} = await mountLate(`<img src="${BANDS}">`, ms);
		await loaded(dom);
		await until(() => cell(terminal, 0, 0).char === getPlaceholder(0, 0));
		const [upload] = readUploads(output());
		expect(upload.control).toMatchObject({c: "2", r: "2"});
		expect(cell(terminal, 0, 0).fg).toBe(Number(upload.control.i));
		dom.dispose();
	});
}

test("an image sent at the guessed cell is sent again at the cell a late answer reports", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;32;16t"}]);
	// Every answer from the cell's on waits until the wait for it is over.
	const stdin =
		terminal.stdin as unknown as {simulateResponse(data: string): void};
	const stdout =
		terminal.stdout as unknown as {write(...args: unknown[]): boolean};
	const respond = stdin.simulateResponse.bind(stdin);
	const write = stdout.write.bind(stdout);
	let held: string[] | null = null;
	stdout.write = (...args: unknown[]) => {
		if (String(args[0]).includes("\x1b[16t")) {
			held ??= [];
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
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src data:",
		colorDepth: "rgb",
		images: "kitty",
	});
	const cells: Array<{width: number; height: number}> = [];
	dom.addEventListener("cellchange", (event) => {
		const {width, height} = event as unknown as {width: number; height: number};
		cells.push({width, height});
	});
	dom.document.body.innerHTML = `<img src="${BANDS}">`;
	await nextFrame(dom);
	await loaded(dom);
	await until(() => readUploads(output()).length > 0);
	const exchange = _(dom).exchange;
	await until(() =>
		exchange.lateReplies.some((entry) => entry.kind === "cell-size"),
	);
	expect(readUploads(output()).map(({control}) => [control.s, control.v]))
		.toEqual([["16", "32"]]);
	for (const reply of held!.splice(0)) {
		respond(reply);
	}
	await until(() => readUploads(output()).length > 1);
	expect(cells).toEqual([{width: 16, height: 32}]);
	const [, upload] = readUploads(output());
	expect(upload.control).toMatchObject({s: "32", v: "64", c: "2", r: "2"});
	await until(() => cell(terminal, 0, 0).fg === Number(upload.control.i));
	expect(cell(terminal, 0, 0)).toEqual({
		char: getPlaceholder(0, 0),
		fg: Number(upload.control.i),
	});
	dom.dispose();
});

test("answers that come late, whole or cut across reads, are neither keys nor text", async () => {
	for (const cut of [
		(data: string) => [data],
		(data: string) => [data.slice(0, 1), data.slice(1)],
		(data: string) => [data.slice(0, 5), data.slice(5)],
		(data: string) => [data.slice(0, -1), data.slice(-1)],
	]) {
		const {dom, output, keys} = await mountLate("<input autofocus>", 1500, {
			split: cut,
		});
		const input = dom.document.querySelector("input")!;
		await until(() => output().includes(KITTY_QUERY));
		await settle(2000);
		expect(keys).toEqual([]);
		expect(input.value).toBe("");
		dom.dispose();
	}
});

test("a late answer that an answer in time already settled changes nothing", async () => {
	const {dom, terminal, output} = await mount(`<img src="${BANDS}">`, {
		images: "auto",
		replies: [
			{ask: KITTY_QUERY, reply: KITTY_OK},
			{ask: VERSION_QUERY, reply: "\x1bP>|kitty(0.35.2)\x1b\\"},
		],
	});
	await loaded(dom);
	const stdin =
		terminal.stdin as unknown as {simulateResponse(data: string): void};
	stdin.simulateResponse(
		"\x1bP>|WezTerm 20240203\x1b\\\x1b_Gi=31;ENOTSUPPORTED\x1b\\" +
			"\x1b[6;32;16t\x1b[?62;22c",
	);
	await settle(100);
	dom.document.body.append("x");
	await nextFrame(dom);
	expect(dom.document.body.textContent).toBe("x");
	const [upload] = readUploads(output());
	expect(upload.control).toMatchObject({c: "2", r: "2"});
	expect(cell(terminal, 0, 0).char).toBe(getPlaceholder(0, 0));
	dom.dispose();
});

test("a terminal that says it has no graphics after the wait leaves the images in cells", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [
		{ask: "\x1b[16t", reply: "\x1b[6;16;8t"},
		{ask: KITTY_QUERY, reply: "\x1b_Gi=31;ENOTSUPPORTED\x1b\\"},
		{ask: VERSION_QUERY, reply: "\x1bP>|kitty(0.35.2)\x1b\\"},
	]);
	delayAnswers(terminal, 1500);
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src data:",
		colorDepth: "rgb",
		images: "auto",
	});
	dom.document.body.innerHTML = `<img src="${BANDS}">`;
	await nextFrame(dom);
	await loaded(dom);
	await until(() => output().includes(KITTY_QUERY));
	// The late answers come in a second and a half; a slow machine takes
	// longer to read them than a fixed wait allows.
	const exchange = _(dom).exchange;
	await until(() =>
		exchange.pendingReplies.length === 0 &&
		!exchange.lateReplies.some((entry) =>
			["cell-size", "kitty-graphics", "terminal-version"].includes(entry.kind)),
	);
	dom.document.body.append("x");
	await nextFrame(dom);
	await nextFrame(dom);
	expect(readUploads(output())).toEqual([]);
	expect(cell(terminal, 0, 0).char).toBe("▄");
	dom.dispose();
});

test("\"cells\" asks the terminal nothing", async () => {
	const {dom, output} = await mount(`<img src="${BANDS}">`, {
		images: "cells",
		canvas: "cells",
	});
	expect(output()).not.toContain(KITTY_QUERY);
	dom.dispose();
});

test("\"auto\" in a tmux that drops passthrough does not hold the first frame", async () => {
	const started = performance.now();
	// The questions asked through tmux go nowhere, and the wait for them
	// is a second.
	const {dom, terminal, output} = await mount(`<img src="${BANDS}">`, {
		images: "auto",
		replies: [
			{ask: wrapForTmux(KITTY_QUERY), reply: null},
			{ask: wrapForTmux(VERSION_QUERY), reply: null},
			{ask: wrapForTmux("\x1b[>c"), reply: null},
			{ask: VERSION_QUERY, reply: TMUX_VERSION},
		],
	});
	expect(performance.now() - started).toBeLessThan(1000);
	// Asked once the first frame's questions are answered, through the
	// write queue.
	await until(() => output().includes(wrapForTmux(VERSION_QUERY)));
	expect(output()).toContain(wrapForTmux(VERSION_QUERY));
	await loaded(dom);
	expect(cell(terminal, 0, 0).char).toBe("▄");
	dom.dispose();
});

test("\"auto\" in tmux draws in kitty graphics when the terminal it runs in answers 1.5 s late", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [
		{ask: "\x1b[16t", reply: "\x1b[6;16;8t"},
		{ask: wrapForTmux(KITTY_QUERY), reply: KITTY_OK},
		{ask: wrapForTmux(VERSION_QUERY), reply: "\x1bP>|ghostty 1.4.0\x1b\\"},
		{ask: wrapForTmux("\x1b[>c"), reply: "\x1b[>1;10;0c"},
		{ask: VERSION_QUERY, reply: TMUX_VERSION},
	]);
	const stdin =
		terminal.stdin as unknown as {simulateResponse(data: string): void};
	const respond = stdin.simulateResponse.bind(stdin);
	stdin.simulateResponse = (data) => {
		if (["\x1bP>|ghostty", KITTY_OK, "\x1b[>1;"].some((late) =>
			data.startsWith(late))) {
			setTimeout(() => respond(data), 1500);
		} else {
			respond(data);
		}
	};
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src data:",
		colorDepth: "rgb",
		images: "auto",
	});
	dom.document.body.innerHTML = `<img src="${BANDS}">`;
	await nextFrame(dom);
	await loaded(dom);
	await until(() => readUploads(unwrapTmux(output())).length > 0);
	const [upload] = readUploads(unwrapTmux(output()));
	await until(() => cell(terminal, 0, 0).char === getPlaceholder(0, 0));
	expect(cell(terminal, 0, 0)).toEqual({
		char: getPlaceholder(0, 0),
		fg: Number(upload.control.i),
	});
	dom.dispose();
});

test("\"auto\" in a tmux pane behind another asks again when it comes to the front", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [
		{ask: "\x1b[16t", reply: "\x1b[6;16;8t"},
		{ask: wrapForTmux(KITTY_QUERY), reply: KITTY_OK},
		{ask: wrapForTmux(VERSION_QUERY), reply: "\x1bP>|ghostty 1.4.0\x1b\\"},
		{ask: wrapForTmux("\x1b[>c"), reply: "\x1b[>1;10;0c"},
		{ask: VERSION_QUERY, reply: TMUX_VERSION},
	]);
	const stdin =
		terminal.stdin as unknown as {simulateResponse(data: string): void};
	const respond = stdin.simulateResponse.bind(stdin);
	// tmux gives what the terminal answers to the pane in front.
	let inFront = false;
	stdin.simulateResponse = (data) => {
		if (inFront || !(data.startsWith("\x1bP>|ghostty") || data === KITTY_OK)) {
			respond(data);
		}
	};
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src data:",
		colorDepth: "rgb",
		images: "auto",
	});
	dom.document.body.innerHTML = `<img src="${BANDS}">`;
	await nextFrame(dom);
	await loaded(dom);
	const asked = () => output().split(wrapForTmux(VERSION_QUERY)).length - 1;
	await until(() => asked() === 1);
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(readUploads(unwrapTmux(output()))).toEqual([]);
	expect(cell(terminal, 0, 0).char).toBe("▄");

	inFront = true;
	respond("\x1b[I");
	await until(() => readUploads(unwrapTmux(output())).length > 0);
	expect(asked()).toBe(2);
	await until(() => cell(terminal, 0, 0).char === getPlaceholder(0, 0));
	respond("\x1b[I");
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(asked()).toBe(2);
	dom.dispose();
});

test("tmux is not sent the graphics query unwrapped", async () => {
	const {dom, output} = await mount(`<img src="${BANDS}">`, {
		images: "auto",
		replies: [
			{ask: wrapForTmux(KITTY_QUERY), reply: KITTY_OK},
			{ask: wrapForTmux(VERSION_QUERY), reply: "\x1bP>|kitty(0.35.2)\x1b\\"},
			{ask: wrapForTmux("\x1b[>c"), reply: "\x1b[>1;10;0c"},
			{ask: VERSION_QUERY, reply: TMUX_VERSION},
		],
	});
	await loaded(dom);
	await until(() => readUploads(unwrapTmux(output())).length > 0);
	expect(output().replaceAll(wrapForTmux(KITTY_QUERY), ""))
		.not.toContain(KITTY_QUERY);
	dom.dispose();
});

test("\"kitty\" in tmux sends its images through tmux", async () => {
	const {dom, terminal, output} = await mount(`<img src="${BANDS}">`, {
		replies: [{ask: VERSION_QUERY, reply: TMUX_VERSION}],
	});
	await loaded(dom);
	const text = output();
	expect(readUploads(text)).toEqual([]);
	const [upload] = readUploads(unwrapTmux(text));
	expect(cell(terminal, 0, 0)).toEqual({
		char: getPlaceholder(0, 0),
		fg: Number(upload.control.i),
	});
	dom.dispose();
});

test("a frame whose images are encoding when dispose runs is not written", async () => {
	const {dom, terminal, output} = await mount(`<img id="i" src="${BANDS}">`);
	await loaded(dom);
	const [before] = readUploads(output());
	const held = holdCompression();
	try {
		dom.document.getElementById("i")!.style.width = "4px";
		await held.started;
		const mark = output().length;
		const disposed = dom.dispose();
		held.release();
		await disposed;
		await settle();
		// What dispose writes goes out, without the frame it cut short.
		const after = output().slice(mark);
		expect(after).toContain(`\x1b_Ga=d,d=I,i=${before.control.i},q=2\x1b\\`);
		expect(after).not.toContain(FRAME_START);
		// The image the cut frame placed goes out as it is, and stays with
		// the rows that show it.
		const uploads = readUploads(after);
		expect(uploads.map((upload) => upload.control.o)).toEqual([undefined]);
		expect(findPlaceholder(terminal, 3, 3)).toBe(Number(uploads[0].control.i));
	} finally {
		held.restore();
	}
});

test("a frame whose images are encoding when the document seals is not written", async () => {
	const {dom, output} = await mount(`<img id="i" src="${BANDS}">`);
	await loaded(dom);
	const held = holdCompression();
	try {
		dom.document.getElementById("i")!.style.width = "4px";
		await held.started;
		const mark = output().length;
		dom.document.close();
		held.release();
		await settle();
		const after = output().slice(mark);
		expect(after).not.toContain(FRAME_START);
		expect(readUploads(after).map((upload) => upload.control.o))
			.toEqual([undefined]);
	} finally {
		held.restore();
		dom.dispose();
	}
});

test("a frame whose images are encoding when the terminal resizes is not written", async () => {
	const {dom, terminal, output} = await mount(`<img id="i" src="${BANDS}">`);
	await loaded(dom);
	const held = holdCompression();
	try {
		dom.document.getElementById("i")!.style.width = "4px";
		await held.started;
		terminal.resize(30, 12);
		(terminal as any).emit("SIGWINCH");
		await until(() => dom.window.innerWidth === 30);
		const mark = output().length;
		held.release();
		await settle(200);
		// The resize draws its own frame, and that is the only one.
		expect(output().slice(mark).split(FRAME_START).length - 1).toBe(1);
	} finally {
		held.restore();
		dom.dispose();
	}
});

test("a frame whose images are encoding when the session suspends is drawn whole on resume", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;16;8t"}]);
	const output = captureRawOutput(terminal);
	let suspended = false;
	let resume!: () => void;
	const dom = new TermDOM({
		transport: {
			...terminal.transport,
			cols: terminal.transport.cols,
			rows: terminal.transport.rows,
			suspend: () => {
				suspended = true;
				return new Promise<void>((resolve) => (resume = resolve));
			},
		},
		csp: "img-src data:",
		colorDepth: "rgb",
		images: "kitty",
	});
	dom.document.body.innerHTML = `<img id="i" src="${BANDS}">`;
	dom.attach();
	await nextFrame(dom);
	await loaded(dom);
	const held = holdCompression();
	try {
		dom.document.getElementById("i")!.style.width = "4px";
		await held.started;
		const mark = output().length;
		terminal.stdin.simulateResponse("\x1a");
		await until(() => suspended);
		held.release();
		await settle();
		const away = output().slice(mark);
		expect(away).not.toContain(FRAME_START);
		expect(readUploads(away).map((upload) => upload.control.o))
			.toEqual([undefined]);
		held.restore();
		resume();
		const resumed = () =>
			readUploads(output().slice(mark)).filter((upload) => upload.control.o);
		await until(() => resumed().length > 0);
		const [upload] = resumed();
		expect(upload.control).toMatchObject({c: "4", r: "4"});
		// The suspend sealed the page above, so the page starts again below.
		await until(() =>
			findPlaceholder(terminal, 3, 3) === Number(upload.control.i),
		);
		expect(findPlaceholder(terminal, 3, 3)).toBe(Number(upload.control.i));
	} finally {
		held.restore();
		await dom.dispose();
	}
});

test("text in the color of an image's id does not keep the image", async () => {
	const images = new KittyImages(() => ({width: 8, height: 16}));
	// 64 MB of pixels, past what the terminal may keep of unshown images.
	const size = {width: 4096, height: 4096, cols: 1, rows: 1};
	const draw = () => new Uint8ClampedArray(4);
	const dropped = placeKittyImage(images, "dropped", 0, size, draw).id;
	await takeKittyOutput(images, null, true);
	const screen = new CellGrid(1, 2);
	screen.setCell(0, "a", {fg: toCellColor(dropped)});
	expect(await takeKittyOutput(images, screen, true))
		.toContain(`\x1b_Ga=d,d=I,i=${dropped},q=2\x1b\\`);
	const kept = placeKittyImage(images, "kept", 0, size, draw).id;
	await takeKittyOutput(images, null, true);
	screen.setPlaceholder(1, 0, 0, {fg: toCellColor(kept)});
	expect(await takeKittyOutput(images, screen, true)).not.toContain(
		`i=${kept},`,
	);
});

test("an image's cells hold placeholder codes, not clusters", async () => {
	const {dom} = await mount(`<img src="${BANDS}">`);
	await loaded(dom);
	const grid = (_(dom as never) as {framebuffer: {prev: CellGrid}})
		.framebuffer.prev;
	expect(
		[0, 1, grid.cols, grid.cols + 1].map((index) =>
			isPlaceholderChar(grid.cluster[index]),
		),
	).toEqual([true, true, true, true]);
	expect(isPlaceholderChar("\u{10EEEE}".codePointAt(0)!)).toBe(false);
	dom.dispose();
});

test("toBase64 encodes slice by slice into one string", () => {
	const bytes = Uint8Array.from({length: 0x6000 * 2 + 5}, (_, index) => (index *
		7) & 0xff);
	let binary = "";
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	expect(toBase64(bytes)).toBe(btoa(binary));
});

test("images and canvas each take their own setting and protocol", async () => {
	for (const name of ["images", "canvas"] as const) {
		expect(() => new TermDOM({[name]: "pixels" as never})).toThrow(
			`${name} must be "auto", "cells", "kitty" or "none"`,
		);
	}
	const {dom, output} = await mount(
		`<p><img alt="gone" src="${BANDS}"></p>` +
			"<canvas id=\"c\" width=\"16\" height=\"32\"></canvas>",
		{images: "none", canvas: "kitty"},
	);
	const canvas = dom.document.getElementById("c") as HTMLCanvasElement;
	const context = canvas.getContext("2d")!;
	context.fillStyle = "red";
	context.fillRect(0, 0, 16, 32);
	await nextFrame(dom);
	await nextFrame(dom);
	expect(readUploads(output()).length).toBe(1);
	expect(output()).toContain("gone");
	dom.dispose();
});

test("each session's image ids start somewhere else", () => {
	const size = {width: 1, height: 1, cols: 1, rows: 1};
	const ids = new Set(
		Array.from({length: 4}, () =>
			placeKittyImage(
				new KittyImages(() => ({width: 8, height: 16})),
				"a",
				0,
				size,
				() => new Uint8ClampedArray(4),
			).id,
		),
	);
	expect(ids.size).toBeGreaterThan(1);
});

test("the images of one frame are compressed side by side", async () => {
	const {dom, output} = await mount(
		"<canvas id=\"a\" width=\"16\" height=\"32\"></canvas>" +
			"<canvas id=\"b\" width=\"16\" height=\"32\"></canvas>",
		{canvas: "kitty"},
	);
	const held = holdCompression();
	try {
		for (const id of ["a", "b"]) {
			const canvas = dom.document.getElementById(id) as HTMLCanvasElement;
			const context = canvas.getContext("2d")!;
			context.fillStyle = "red";
			context.fillRect(0, 0, 16, 32);
		}
		await until(() => held.count() === 2);
		expect(held.count()).toBe(2);
		held.release();
		await nextFrame(dom);
		await until(() => readUploads(output()).length === 2);
		expect(readUploads(output()).length).toBe(2);
	} finally {
		held.restore();
		dom.dispose();
	}
});

test("a box whose image would hold more than 64 MB of pixels draws in cells", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	// 20 by 40 pixels a cell: 150 by 150 cells is 3000 by 6000 pixels.
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;40;20t"}]);
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src data:",
		colorDepth: "rgb",
		devicePixelRatio: 1,
		images: "kitty",
	});
	await dom.attach();
	const framebuffer = (_(dom as never) as {framebuffer: {cellPixels: {
		width: number;
		height: number;
	};};}).framebuffer;
	await until(() => framebuffer.cellPixels.width === 20);
	expect(framebuffer.cellPixels).toEqual({width: 20, height: 40});
	dom.document.body.innerHTML =
		`<img src="${BANDS}" style="width: 150px; height: 150px">`;
	await nextFrame(dom);
	await loaded(dom);
	expect(readUploads(output())).toEqual([]);
	expect(cell(terminal, 0, 0).char).not.toBe(getPlaceholder(0, 0));
	dom.dispose();
});

// A terminal not known by name is probed for placeholders: a virtual
// placement between two cursor reports. These answers are what a
// terminal that draws placeholders gives, and what one that places the
// image at the cursor instead, or refuses it, would. The lab asks the
// same bytes of real terminals as `kittyVirtualPlacement`.
const PROBE_ID = 0xfffffe;
const PLACEHOLDER_PROBE =
	"\x1b7\r\x1b[6n" +
	`\x1b_Gi=${PROBE_ID},a=t,f=32,s=1,v=1,q=2;AAAAAA==\x1b\\` +
	`\x1b_Gi=${PROBE_ID},a=p,U=1,c=3,r=1\x1b\\` +
	`\x1b[6n\x1b_Ga=d,d=I,i=${PROBE_ID},q=2\x1b\\\x1b8`;
test("the lab asks real terminals the probe TermDOM writes", () => {
	expect(
		QUERIES.find((query) => query.id === "kittyVirtualPlacement")?.bytes,
	).toBe(PLACEHOLDER_PROBE);
});

const PROBE_OK = `\x1b_Gi=${PROBE_ID};OK\x1b\\`;
const OTHER_NAME = "\x1bP>|another 1.0\x1b\\";

test("\"auto\" draws in pixels in a terminal of another name whose cursor a virtual placement leaves", async () => {
	const {dom, terminal, output} = await mount(`<img src="${BANDS}">`, {
		images: "auto",
		replies: [
			{ask: PLACEHOLDER_PROBE, reply: `\x1b[3;1R${PROBE_OK}\x1b[3;1R`},
			{ask: KITTY_QUERY, reply: KITTY_OK},
			{ask: VERSION_QUERY, reply: OTHER_NAME},
		],
	});
	await loaded(dom);
	await until(() => readUploads(output()).length > 0);
	const [upload] = readUploads(output());
	await until(() => cell(terminal, 0, 0).fg === Number(upload.control.i));
	expect(cell(terminal, 0, 0).char).toBe(getPlaceholder(0, 0));
	dom.dispose();
});

test("\"auto\" draws in cells where the probe's placement moves the cursor, is refused, or is not answered", async () => {
	for (const reply of [
		`\x1b[3;1R${PROBE_OK}\x1b[3;4R`,
		`\x1b[3;1R\x1b_Gi=${PROBE_ID};EINVAL:unknown key\x1b\\\x1b[3;1R`,
		"\x1b[3;1R\x1b[3;1R",
		`${PROBE_OK}`,
	]) {
		const {dom, terminal, output} = await mount(`<img src="${BANDS}">`, {
			images: "auto",
			replies: [
				{ask: PLACEHOLDER_PROBE, reply},
				{ask: KITTY_QUERY, reply: KITTY_OK},
				{ask: VERSION_QUERY, reply: OTHER_NAME},
			],
		});
		await loaded(dom);
		await until(() => _(dom).exchange.pendingReplies.length === 0);
		dom.document.body.append("x");
		await nextFrame(dom);
		expect({reply, uploads: readUploads(output())}).toEqual({
			reply,
			uploads: [],
		});
		expect(cell(terminal, 0, 0).char).toBe("▄");
		dom.dispose();
	}
});

test("a terminal that answers no to the graphics query is not probed, and one known by name is not either", async () => {
	for (const [name, answer] of [
		[OTHER_NAME, "\x1b_Gi=31;ENOTSUPPORTED\x1b\\"],
		["\x1bP>|kitty(0.35.2)\x1b\\", KITTY_OK],
		["\x1bP>|ghostty 1.4.0\x1b\\", KITTY_OK],
	]) {
		const {dom, output} = await mount(`<img src="${BANDS}">`, {
			images: "auto",
			replies: [
				{ask: KITTY_QUERY, reply: answer},
				{ask: VERSION_QUERY, reply: name},
			],
		});
		await loaded(dom);
		await until(() => _(dom).exchange.pendingReplies.length === 0);
		expect(output()).toContain(KITTY_QUERY);
		expect(output()).not.toContain(`i=${PROBE_ID}`);
		dom.dispose();
	}
});

test("a terminal of another name that answers a second and a half late is probed then, and draws in pixels", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [
		{ask: "\x1b[16t", reply: "\x1b[6;16;8t"},
		{ask: PLACEHOLDER_PROBE, reply: `\x1b[3;1R${PROBE_OK}\x1b[3;1R`},
		{ask: KITTY_QUERY, reply: KITTY_OK},
		{ask: VERSION_QUERY, reply: OTHER_NAME},
	]);
	delayAnswers(terminal, 1500);
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src data:",
		colorDepth: "rgb",
		images: "auto",
	});
	dom.document.body.innerHTML = `<img src="${BANDS}">`;
	await nextFrame(dom);
	await loaded(dom);
	await until(() => readUploads(output()).length > 0);
	expect(output()).toContain(PLACEHOLDER_PROBE);
	dom.dispose();
});

// Each cell of `rows` by `cols` as the image cell it shows, or its text.
function readCells(
	terminal: MockProcess,
	cols: number,
	rows: number,
): string[] {
	return Array.from(
		{length: rows},
		(_, row) => Array.from({length: cols}, (_, col) => {
			const {char} = cell(terminal, col, row);
			const place = readPlaceholder(char);
			return place === null ? char.trim() || "." : `${place.row}${place.col}`;
		}).join(" "),
	);
}

async function mountBackground(
	style: string,
	content = "",
	options: TermDOMOptions = {},
): ReturnType<typeof mount> {
	const mounted = await mount(
		`<div style="width: 32px; height: 48px; ${style}">${content}</div>`,
		{cellSize: {width: 8, height: 16}, ...options},
	);
	await nextFrame(mounted.dom);
	if (options.images === undefined && options.csp === undefined) {
		await until(() => readUploads(mounted.output()).length > 0);
	}
	await nextFrame(mounted.dom);
	return mounted;
}

// BANDS is 16 by 32 pixels, 2 by 2 cells, in the box of 4 by 3.
for (const [name, style, cells] of [
	[
		"repeats by default",
		`background-image: url('${BANDS}')`,
		["00 01 02 03", "10 11 12 13", "20 21 22 23"],
	],
	[
		"no-repeat",
		`background: url(${BANDS}) no-repeat`,
		["00 01 . .", "10 11 . .", ". . . ."],
	],
	[
		"centered",
		`background: url('${BANDS}') no-repeat center bottom`,
		[". . . .", ". 00 01 .", ". 10 11 ."],
	],
	[
		"offsets from the far edges",
		`background: url('${BANDS}') no-repeat right 8px bottom 16px`,
		[". 00 01 .", ". 10 11 .", ". . . ."],
	],
	[
		"a sprite moved out of the box",
		`background: url('${BANDS}') no-repeat -8px -16px`,
		["00 . . .", ". . . .", ". . . ."],
	],
	[
		"contain",
		`background: url('${BANDS}') no-repeat 0 0 / contain`,
		["00 01 02 .", "10 11 12 .", "20 21 22 ."],
	],
	[
		"cover",
		`background: url('${BANDS}') no-repeat 0 0 / cover`,
		["00 01 02 03", "10 11 12 13", "20 21 22 23"],
	],
	[
		"a size with one length",
		`background: url('${BANDS}') no-repeat 0 0 / 8px`,
		["00 . . .", ". . . .", ". . . ."],
	],
	[
		"repeat-x",
		`background: url('${BANDS}') repeat-x`,
		["00 01 02 03", "10 11 12 13", ". . . ."],
	],
	[
		"space",
		`background: url('${BANDS}') space no-repeat; width: 40px`,
		["00 01 . 03 04", "10 11 . 13 14", ". . . . ."],
	],
	[
		"the content box",
		`background: url('${BANDS}') no-repeat content-box; padding: 16px 8px; box-sizing: border-box`,
		[". . . .", ". 00 01 .", ". . . ."],
	],
] as Array<[string, string, string[]]>) {
	test(`a background image: ${name}`, async () => {
		const {dom, terminal} = await mountBackground(style);
		expect(readCells(terminal, cells[0].split(" ").length, 3)).toEqual(cells);
		await dom.dispose();
	});
}

test("a background image draws in a box taller than one image can be", async () => {
	const {dom, terminal, output} =
		await mountBackground(`background: url('${BANDS}'); height: 6400px`);
	const rows = ["00 01 02 03", "10 11 12 13", "20 21 22 23"];
	expect(readCells(terminal, 4, 3)).toEqual(rows);
	expect(readUploads(output())[0].control).toMatchObject({c: "4", r: "64"});
	// The next piece shows the same pixels, so it is the same image.
	dom.window.scrollTo(0, 64 * 16);
	await nextFrame(dom);
	expect(readCells(terminal, 4, 3)).toEqual(rows);
	expect(readUploads(output()).length).toBe(1);
	await dom.dispose();
});

test("a background image's pixels are the ones its position shows", async () => {
	const {dom, output} =
		await mountBackground(`background: url('${BANDS}') no-repeat -8px -16px`);
	const uploads = readUploads(output());
	expect(uploads.length).toBe(1);
	expect(uploads[0].control).toMatchObject({s: "8", v: "16", c: "1", r: "1"});
	const pixels = await readPixels(uploads[0]);
	expect(Array.from(pixels.subarray(0, 4))).toEqual(BLUE);
	expect(Array.from(pixels.subarray(-4))).toEqual(WHITE);
	await dom.dispose();
});

test("text over a background image stands on the image's color", async () => {
	const {dom, terminal} = await mountBackground(
		`background: url('${png(8, 16, () => RED)}') #00f`,
		"hi",
	);
	expect(readCells(terminal, 4, 1)).toEqual(["h i 02 03"]);
	const at = (terminal as any).terminal.buffer.active.getLine(0).getCell(0);
	expect(at.getBgColor()).toBe(0xff0000);
	await dom.dispose();
});

// What reCAPTCHA marks a picked tile with.
test("a background image shows over an image under it, and leaves with its box", async () => {
	const check = png(16, 16, (x) => x < 8 ? BLUE : [0, 0, 0, 0]);
	const {dom, terminal} = await mount(
		`<div style="position: relative; width: 32px; height: 32px">` +
		`<img src="${BANDS}" style="width: 32px; height: 32px; display: block">` +
		`<div id="check" style="display: none; position: absolute; top: 0; left: 0; width: 16px; height: 16px; background: url(${check}) no-repeat"></div></div>`,
		{cellSize: {width: 8, height: 16}},
	);
	await loaded(dom);
	const image = cell(terminal, 1, 0).fg;
	expect(readCells(terminal, 4, 2)).toEqual(["00 01 02 03", "10 11 12 13"]);
	const box = dom.document.getElementById("check")!;
	box.style.display = "block";
	await until(() => cell(terminal, 0, 0).fg !== image);
	expect(cell(terminal, 0, 0).char).toBe(getPlaceholder(0, 0));
	// The clear half leaves the image under it.
	expect(cell(terminal, 1, 0)).toEqual({char: getPlaceholder(0, 1), fg: image});
	box.style.display = "none";
	await nextFrame(dom);
	expect(cell(terminal, 0, 0)).toEqual({char: getPlaceholder(0, 0), fg: image});
	await dom.dispose();
});

test("a background image loads once for the boxes that name it, as an image", async () => {
	const requests: string[] = [];
	const terminal = new MockProcess({cols: 40, rows: 12});
	scriptReplies(terminal, [{ask: "\x1b[16t", reply: "\x1b[6;16;8t"}]);
	const output = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src https:",
		colorDepth: "rgb",
		images: "kitty",
		url: "https://example.com/page/",
	});
	dom.addEventListener("fetch", (event) => {
		const {request} = event as unknown as {request: Request};
		requests.push(`${request.destination} ${request.url}`);
		(event as any).respondWith(fetch(BANDS));
	});
	dom.document.body.innerHTML =
		"<style>p { width: 2ch; height: 2em; margin: 0; background: url(a.png) }</style><p></p><p></p>";
	await nextFrame(dom);
	await until(() => readUploads(output()).length > 0);
	expect(requests).toEqual(["image https://example.com/page/a.png"]);
	await dom.dispose();
});

test("no background image is loaded where it would not be drawn", async () => {
	for (const options of [
		{images: "cells"},
		{images: "none"},
	] as TermDOMOptions[]) {
		const {dom, terminal, output} = await mountBackground(
			`background: url('${BANDS}')`,
			"",
			options,
		);
		await nextFrame(dom);
		expect(readUploads(output())).toEqual([]);
		expect(readCells(terminal, 4, 1)).toEqual([". . . ."]);
		await dom.dispose();
	}
});

test("a policy that allows no image allows no background image", async () => {
	const {dom, output} = await mountBackground(
		`background: url('${BANDS}')`,
		"",
		{csp: "img-src https:"},
	);
	await settle();
	expect(readUploads(output())).toEqual([]);
	await dom.dispose();
});

test("a background image draws on ::before", async () => {
	const {dom, terminal} = await mountBackground(
		"",
		`<style>b::before { content: ""; display: inline-block; width: 16px; height: 32px; background: url(${BANDS}) }</style><b>x</b>`,
	);
	expect(readCells(terminal, 3, 2)).toEqual(["00 01 .", "10 11 x"]);
	await dom.dispose();
});

(canCreateRealms() ? test : test.skip)(
	"a background image draws in an iframe",
	async () => {
		const {dom, terminal, output} = await mount(
			`<iframe srcdoc="<body style='margin: 0'><p style='margin: 0; width: 16px; height: 32px; background: url(${BANDS})'></p></body>" style="display: block; border: 0; width: 32px; height: 48px"></iframe>`,
			{cellSize: {width: 8, height: 16}},
		);
		await until(() => readUploads(output()).length > 0);
		await nextFrame(dom);
		expect(readCells(terminal, 3, 2)).toEqual(["00 01 .", "10 11 ."]);
		await dom.dispose();
	},
);
