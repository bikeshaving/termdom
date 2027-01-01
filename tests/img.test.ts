/**
 * <img>
 *
 * An image loads from its src, fires load or error, sizes from its
 * natural dimensions, and paints into its content box two pixels a cell:
 * the upper half block in the upper pixel's color over the lower
 * pixel's. The tests read the painted cells' colors out of the mock
 * terminal's buffer.
 *
 * The images are built here as PNGs, so each test states its pixels.
 * Under the guessed 8 by 16 pixel cell, an image 8n wide and 16m tall
 * covers n columns and m rows.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {toBase64} from "../src/internal/base64.ts";
import {encodePNG} from "../src/internal/imagecodecs.ts";
import {getSamplings, setKeptBudget} from "../src/internal/images.ts";
import {IMAGES} from "./fixtures/images.ts";
import {MockProcess, nextFrame, scriptReplies, until} from "./test-utils.ts";

type RGBA = [number, number, number, number];

/** A PNG as a data: URL, each pixel from `paint`. */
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
	const bytes = encodePNG({width, height, data});
	let binary = "";
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return `data:image/png;base64,${btoa(binary)}`;
}

const RED: RGBA = [255, 0, 0, 255];
const GREEN: RGBA = [0, 255, 0, 255];
const BLUE: RGBA = [0, 0, 255, 255];
const WHITE: RGBA = [255, 255, 255, 255];
const CLEAR: RGBA = [0, 0, 0, 0];

// 16 by 32: bands 8 pixels tall of red, green, blue and white. Under 8 by
// 16 cells that is 2 columns by 2 rows: red over green, then blue over
// white.
const BANDS = png(
	16,
	32,
	(_x, y) => [RED, GREEN, BLUE, WHITE][Math.floor(y / 8)],
);

interface Cell {
	char: string;
	fg: number;
	bg: number;
}

function cell(terminal: MockProcess, col: number, row: number): Cell {
	const line = (terminal as any).terminal.buffer.active.getLine(row);
	const at = line.getCell(col);
	return {
		char: at.getChars() || " ",
		fg: at.isFgRGB() ? at.getFgColor() : -1,
		bg: at.isBgRGB() ? at.getBgColor() : -1,
	};
}

function rowText(terminal: MockProcess, row: number): string {
	return (terminal as any)
		.terminal.buffer.active.getLine(row)
		.translateToString(true);
}

const hex = (rgba: RGBA): number => (rgba[0] << 16) | (rgba[1] << 8) | rgba[2];

async function mount(
	html: string,
	options: {
		cols?: number;
		rows?: number;
		cellPixels?: [number, number];
		scripting?: "none" | "enabled";
	} = {},
): Promise<{dom: TermDOM; terminal: MockProcess; document: Document}> {
	const terminal = new MockProcess({
		cols: options.cols ?? 40,
		rows: options.rows ?? 12,
	});
	if (options.cellPixels) {
		const [width, height] = options.cellPixels;
		scriptReplies(terminal, [
			{ask: "\x1b[16t", reply: `\x1b[6;${height};${width}t`},
		]);
	}
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src data: https:",
		scripting: options.scripting,
	});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	return {dom, terminal, document: dom.document};
}

async function loaded(image: HTMLImageElement): Promise<void> {
	if (!image.complete) {
		await new Promise<void>((resolve) => {
			image.addEventListener("load", () => resolve(), {once: true});
			image.addEventListener("error", () => resolve(), {once: true});
		});
	}
}

test("an image loads, fires load, and reports its natural size", async () => {
	const {dom, document} = await mount("");
	const image = document.createElement("img");
	const events: string[] = [];
	image.addEventListener("load", () => events.push("load"));
	image.addEventListener("error", () => events.push("error"));
	image.src = BANDS;
	expect(image.complete).toBe(false);
	document.body.appendChild(image);
	await until(() => events.length > 0);
	expect(events).toEqual(["load"]);
	expect(image.complete).toBe(true);
	// The file's 16 by 32 pixels at the 8 by 16 guess, in CSS pixels,
	// which are cells, as a browser reports a high-density image.
	expect(image.naturalWidth).toBe(2);
	expect(image.naturalHeight).toBe(2);
	expect(image.currentSrc).toBe(BANDS);
	await image.decode();
	dom.dispose();
});

test("an image paints two pixels a cell in their own colors", async () => {
	const {dom, terminal, document} = await mount(`<img src="${BANDS}">`);
	await loaded(document.querySelector("img")!);
	await nextFrame(dom);
	for (const [col, row, top, bottom] of [
		[0, 0, RED, GREEN],
		[1, 0, RED, GREEN],
		[0, 1, BLUE, WHITE],
		[1, 1, BLUE, WHITE],
	] as const) {
		const painted = cell(terminal, col, row);
		expect(painted.char).toBe("▄");
		expect(painted.fg).toBe(hex(bottom));
		expect(painted.bg).toBe(hex(top));
	}
	// Two columns wide and no more.
	expect(cell(terminal, 2, 0).char).toBe(" ");
	expect(document.querySelector("img")!.getBoundingClientRect().width).toBe(2);
	expect(document.querySelector("img")!.getBoundingClientRect().height).toBe(2);
	dom.dispose();
});

test("a pixel that matches the one under it is a space in that color", async () => {
	const solid = png(8, 16, () => BLUE);
	const {dom, terminal, document} = await mount(`<img src="${solid}">`);
	await loaded(document.querySelector("img")!);
	await nextFrame(dom);
	expect(cell(terminal, 0, 0)).toEqual({char: " ", fg: -1, bg: hex(BLUE)});
	dom.dispose();
});

test("transparent pixels leave what is under them", async () => {
	// Top half transparent, bottom half red, over a green box.
	const half = png(8, 16, (_x, y) => (y < 8 ? CLEAR : RED));
	const {dom, terminal, document} = await mount(
		`<div style="background-color: #00ff00; width: 4ch"><img src="${half}"></div>` +
		`<img id=bare src="${half}">`,
	);
	for (const image of document.querySelectorAll("img")) {
		await loaded(image as HTMLImageElement);
	}
	await nextFrame(dom);
	// Over the green box: a lower half block, the box's green behind it.
	expect(cell(terminal, 0, 0)).toEqual({
		char: "▄",
		fg: hex(RED),
		bg: hex(GREEN),
	});
	// Over nothing: the lower half block alone.
	const bare = cell(terminal, 0, 1);
	expect(bare.char).toBe("▄");
	expect(bare.fg).toBe(hex(RED));
	expect(bare.bg).toBe(-1);
	dom.dispose();
});

test("a translucent pixel blends over the image's own background", async () => {
	const translucent = png(8, 16, () => [255, 0, 0, 128]);
	const {dom, terminal, document} =
		await mount(`<img src="${translucent}" style="background-color: #0000ff">`);
	await loaded(document.querySelector("img")!);
	await nextFrame(dom);
	const painted = cell(terminal, 0, 0);
	const red = (painted.bg >> 16) & 0xff;
	const blue = painted.bg & 0xff;
	expect(Math.abs(red - 128)).toBeLessThanOrEqual(2);
	expect(Math.abs(blue - 127)).toBeLessThanOrEqual(2);
	dom.dispose();
});

test("the natural size in cells follows the shape of the cell the terminal reports", async () => {
	// 40 by 40 pixels: 5 by 3 cells under the 8 by 16 guess (40 / 16 rounds
	// to 3), 5 by 2 under 10 by 25 cells, which are 8 by 20 CSS pixels.
	const square = png(40, 40, () => RED);
	const {dom, document} = await mount(`<img src="${square}">`, {
		cellPixels: [10, 25],
	});
	const image = document.querySelector("img")!;
	await loaded(image);
	await until(() => image.getBoundingClientRect().height === 2);
	expect(image.getBoundingClientRect().width).toBe(5);
	expect(image.getBoundingClientRect().height).toBe(2);
	dom.dispose();

	const guessed = await mount(`<img src="${square}">`);
	const other = guessed.document.querySelector("img")!;
	await loaded(other);
	await nextFrame(guessed.dom);
	expect(other.getBoundingClientRect().width).toBe(5);
	expect(other.getBoundingClientRect().height).toBe(3);
	guessed.dom.dispose();
});

test("width or height alone takes the other from the image's ratio", async () => {
	// 32 by 32 pixels is 4 by 2 cells: twice as many columns as rows.
	const square = png(32, 32, () => GREEN);
	const {dom, document} = await mount(
		`<img id=w src="${square}" width="10">` +
		`<img id=h src="${square}" style="display: block; height: 3px">` +
		`<img id=both src="${square}" style="display: block; width: 6ch; height: 1px">`,
	);
	for (const image of document.querySelectorAll("img")) {
		await loaded(image as HTMLImageElement);
	}
	await nextFrame(dom);
	const size = (id: string) => {
		const rect = document.getElementById(id)!.getBoundingClientRect();
		return [rect.width, rect.height];
	};
	expect(size("w")).toEqual([10, 5]);
	expect(size("h")).toEqual([6, 3]);
	expect(size("both")).toEqual([6, 1]);
	dom.dispose();
});

test("an image in a flex container keeps the size it is given", async () => {
	const {dom, document} = await mount(
		`<div style="display: flex"><img id=attributes width="6" height="2"></div>` +
		`<div style="display: flex; flex-direction: column"><img id=css style="width: 6px; height: 2px"></div>`,
	);
	await nextFrame(dom);
	for (const id of ["attributes", "css"]) {
		const rect = document.getElementById(id)!.getBoundingClientRect();
		expect([rect.width, rect.height]).toEqual([6, 2]);
	}
	dom.dispose();
});

test("max-width: 100% keeps an image inside its container, at its ratio", async () => {
	const wide = png(320, 64, () => BLUE); // 40 by 4 cells
	const {dom, document} = await mount(
		`<div style="width: 20ch"><img src="${wide}" style="max-width: 100%"></div>`,
	);
	const image = document.querySelector("img")!;
	await loaded(image);
	await nextFrame(dom);
	const rect = image.getBoundingClientRect();
	expect(rect.width).toBe(20);
	expect(rect.height).toBe(2);
	expect(image.width).toBe(20);
	expect(image.height).toBe(2);
	dom.dispose();
});

test("an image sits on a line with the text around it", async () => {
	const {dom, terminal, document} =
		await mount(`<p>before <img src="${BANDS}"> after</p>`);
	await loaded(document.querySelector("img")!);
	await nextFrame(dom);
	// A frame drawn while it loaded showed its wider loading box, whose
	// last cell was erased.
	// Its bottom edge is its baseline, which the text sits on.
	expect(rowText(terminal, 0).trimEnd()).toBe("       ▄▄");
	expect(rowText(terminal, 1).trimEnd()).toBe("before ▄▄ after");
	// The image's computed display stays inline, as in a browser.
	expect(
		dom.window.getComputedStyle(document.querySelector("img")!).display,
	).toBe("inline");
	dom.dispose();
});

test("object-fit: contain letterboxes and cover crops", async () => {
	// 16 by 16 pixels: left half red, right half blue. That is 2 by 1 cells.
	const halves = png(16, 16, (x) => (x < 8 ? RED : BLUE));
	const {dom, terminal, document} = await mount(
		`<img src="${halves}" style="display: block; width: 4ch; height: 2px; object-fit: contain">` +
		`<img src="${halves}" style="display: block; width: 2ch; height: 2px; object-fit: cover">`,
	);
	for (const image of document.querySelectorAll("img")) {
		await loaded(image as HTMLImageElement);
	}
	await nextFrame(dom);
	// contain: the 2 by 1 image is scaled to 4 by 2 and fills the box.
	expect(cell(terminal, 0, 0).bg).toBe(hex(RED));
	expect(cell(terminal, 3, 1).bg).toBe(hex(BLUE));
	// cover: scaled to 4 by 2 and centered in 2 by 2, so its middle shows:
	// one column of red, one of blue.
	expect(cell(terminal, 0, 2).bg).toBe(hex(RED));
	expect(cell(terminal, 1, 2).bg).toBe(hex(BLUE));
	dom.dispose();
});

test("object-fit: contain centers the image and leaves the rest alone", async () => {
	const solid = png(8, 16, () => RED); // 1 by 1 cell
	const {dom, terminal, document} = await mount(
		`<img src="${solid}" style="display: block; width: 5ch; height: 1px; object-fit: contain">`,
	);
	await loaded(document.querySelector("img")!);
	await nextFrame(dom);
	expect(cell(terminal, 2, 0).bg).toBe(hex(RED));
	expect(cell(terminal, 0, 0).bg).toBe(-1);
	expect(cell(terminal, 4, 0).bg).toBe(-1);
	dom.dispose();
});

test("a broken image fires error, rejects decode() and shows its alt text", async () => {
	const {dom, terminal, document} = await mount("<p></p>");
	const image = document.createElement("img");
	image.alt = "cover art";
	let failed = false;
	image.addEventListener("error", () => {
		failed = true;
	});
	image.src = "data:image/png;base64,AAAA";
	document.querySelector("p")!.append("[", image, "]");
	await until(() => failed);
	expect(failed).toBe(true);
	expect(image.complete).toBe(true);
	expect(image.naturalWidth).toBe(0);
	let rejected: unknown = null;
	await image.decode().catch((error: unknown) => {
		rejected = error;
	});
	expect((rejected as Error | null)?.name).toBe("EncodingError");
	await nextFrame(dom);
	expect(rowText(terminal, 0)).toBe("[cover art]");
	dom.dispose();
});

test("a missing file is an error, and a file on disk loads by path", async () => {
	const {dom, document} = await mount("");
	const missing = document.createElement("img");
	const outcome = new Promise<string>((resolve) => {
		missing.addEventListener("load", () => resolve("load"));
		missing.addEventListener("error", () => resolve("error"));
	});
	missing.src = "file:///nonexistent/termdom-test-image.png";
	expect(await outcome).toBe("error");
	dom.dispose();
});

test("changing src replaces the image, and only the newest load counts", async () => {
	const red = png(8, 16, () => RED);
	const blue = png(8, 16, () => BLUE);
	const {dom, terminal, document} = await mount(`<img src="${red}">`);
	const image = document.querySelector("img")!;
	await loaded(image);
	let loads = 0;
	image.addEventListener("load", () => loads++);
	image.src = BANDS;
	image.src = blue;
	await until(() => loads > 0);
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(loads).toBe(1);
	expect(image.currentSrc).toBe(blue);
	await nextFrame(dom);
	expect(cell(terminal, 0, 0).bg).toBe(hex(BLUE));
	dom.dispose();
});

test("removing src empties the image", async () => {
	const {dom, document} = await mount(`<img src="${BANDS}">`);
	const image = document.querySelector("img")!;
	await loaded(image);
	image.removeAttribute("src");
	expect(image.complete).toBe(true);
	expect(image.naturalWidth).toBe(0);
	await nextFrame(dom);
	expect(image.getBoundingClientRect().width).toBe(0);
	dom.dispose();
});

test("new Image() makes an <img>, and srcset picks the 1x candidate", async () => {
	const {dom} = await mount("");
	const image = new (dom.window as any).Image(3, 2) as HTMLImageElement;
	expect(image).toBeInstanceOf((dom.window as any).HTMLImageElement);
	expect(image.getAttribute("width")).toBe("3");
	expect(image.getAttribute("height")).toBe("2");
	const red = png(8, 16, () => RED);
	image.srcset = `${BANDS} 2x, ${red} 1x`;
	await loaded(image);
	expect(image.currentSrc).toBe(red);
	expect(image.naturalWidth).toBe(1);
	// Not rendered, width reads the attribute.
	expect(image.width).toBe(3);
	dom.dispose();
});

test("an image clips to a scroller and paints the rows scrolled into view", async () => {
	// 8 by 64 pixels: four cells tall, one band color a cell.
	const tall = png(
		8,
		64,
		(_x, y) => [RED, GREEN, BLUE, WHITE][Math.floor(y / 16)],
	);
	const {dom, terminal, document} = await mount(
		`<div id=s style="height: 2px; overflow: hidden"><img src="${tall}"></div><p>below</p>`,
	);
	await loaded(document.querySelector("img")!);
	await nextFrame(dom);
	expect(cell(terminal, 0, 0).bg).toBe(hex(RED));
	expect(cell(terminal, 0, 1).bg).toBe(hex(GREEN));
	expect(rowText(terminal, 2)).toBe("below");
	document.getElementById("s")!.scrollTop = 2;
	await nextFrame(dom);
	expect(cell(terminal, 0, 0).bg).toBe(hex(BLUE));
	expect(cell(terminal, 0, 1).bg).toBe(hex(WHITE));
	expect(rowText(terminal, 2)).toBe("below");
	dom.dispose();
});

test("half-block art keeps its colors through repaints of the rest of the page", async () => {
	const {dom, terminal, document} =
		await mount(`<p id=status>one</p><img src="${BANDS}">`);
	await loaded(document.querySelector("img")!);
	await nextFrame(dom);
	const before = [cell(terminal, 0, 1), cell(terminal, 1, 2)];
	document.getElementById("status")!.textContent = "two";
	await nextFrame(dom);
	expect(rowText(terminal, 0)).toBe("two");
	expect([cell(terminal, 0, 1), cell(terminal, 1, 2)]).toEqual(before);
	dom.dispose();
});

test("image-rendering: pixelated keeps hard edges when scaling down", async () => {
	// A 1-pixel checkerboard averaged down is gray; pixelated keeps a pixel.
	const checker = png(16, 32, (x, y) =>
		((x + y) % 2 === 0 ? WHITE : [0, 0, 0, 255]),
	);
	const {dom, terminal, document} = await mount(
		`<img src="${checker}" style="display: block; width: 1ch; height: 1px">` +
		`<img src="${checker}" style="display: block; width: 1ch; height: 1px; image-rendering: pixelated">`,
	);
	for (const image of document.querySelectorAll("img")) {
		await loaded(image as HTMLImageElement);
	}
	await nextFrame(dom);
	const smooth = cell(terminal, 0, 0).bg & 0xff;
	expect(smooth > 100 && smooth < 156).toBe(true);
	const crisp = cell(terminal, 0, 1);
	expect([0, 255]).toContain(crisp.fg & 0xff);
	dom.dispose();
});

test("an image keeps its own height on a line with a taller neighbor", async () => {
	const {dom, terminal, document} = await mount(
		`<p><img src="${BANDS}"><span style="display: inline-block; height: 4px">tall</span></p>`,
	);
	const image = document.querySelector("img")!;
	await loaded(image);
	await nextFrame(dom);
	// Two rows of image, then nothing under it: the line is four rows
	// tall, and the pixels are not stretched to fill it.
	expect(image.getBoundingClientRect().height).toBe(2);
	expect(cell(terminal, 0, 1)).toEqual({
		char: "▄",
		fg: hex(WHITE),
		bg: hex(BLUE),
	});
	expect(cell(terminal, 0, 2).char).toBe(" ");
	dom.dispose();
});

test("half-block art written as spans keeps its alignment through scrolling and repaints", async () => {
	// The text-only way to draw pixels: each cell an upper half block with
	// its two colors in color and background-color.
	const colors = [
		["#ff0000", "#00ff00"],
		["#0000ff", "#ffffff"],
		["#ffff00", "#00ffff"],
		["#ff00ff", "#808080"],
	];
	const art = colors
		.map(([top, bottom]) =>
			`<span style="color: ${top}; background-color: ${bottom}">▀▀▀</span>`,
		)
		.join("\n");
	const {dom, terminal, document} = await mount(
		`<p id=status>ready</p><pre id=s style="height: 2px; overflow: hidden">${art}</pre>`,
	);
	const row = (r: number) => [0, 1, 2].map((c) => cell(terminal, c, r));
	const expectRow = (r: number, [top, bottom]: string[]) => {
		for (const painted of row(r)) {
			expect(painted).toEqual({
				char: "▀",
				fg: parseInt(top.slice(1), 16),
				bg: parseInt(bottom.slice(1), 16),
			});
		}
	};
	expectRow(1, colors[0]);
	expectRow(2, colors[1]);
	document.getElementById("s")!.scrollTop = 2;
	await nextFrame(dom);
	expectRow(1, colors[2]);
	expectRow(2, colors[3]);
	document.getElementById("status")!.textContent = "still";
	await nextFrame(dom);
	expectRow(1, colors[2]);
	expectRow(2, colors[3]);
	dom.dispose();
});

test("a block-level image is as wide as itself, not its container", async () => {
	const wide = png(320, 64, () => BLUE); // 40 by 4 cells
	const {dom, document} = await mount(
		`<img id=a src="${BANDS}" style="display: block">` +
		`<div style="width: 10ch"><img id=b src="${wide}" style="display: block; max-width: 100%"></div>` +
		`<div style="display: grid; grid-template-columns: 20ch"><img id=c src="${BANDS}"></div>` +
		`<img id=d src="${BANDS}" style="display: block; height: 4px">`,
	);
	for (const image of document.querySelectorAll("img")) {
		await loaded(image as HTMLImageElement);
	}
	await nextFrame(dom);
	const size = (id: string) => {
		const rect = document.getElementById(id)!.getBoundingClientRect();
		return [rect.width, rect.height];
	};
	expect(size("a")).toEqual([2, 2]);
	// Clamped to the container, the height follows the ratio.
	expect(size("b")).toEqual([10, 1]);
	// A grid item with a ratio is not stretched across its track.
	expect(size("c")).toEqual([2, 2]);
	// A height alone sets the width through the ratio.
	expect(size("d")).toEqual([4, 4]);
	dom.dispose();
});

test("an image in a document with no window loads nothing until it is in one", async () => {
	const {dom, document} = await mount("");
	const window = dom.window as any;
	window.fired = 0;
	const parsed = new window.DOMParser().parseFromString(
		`<img src="data:image/png;base64,AAAA" onerror="window.fired++">`,
		"text/html",
	);
	const template = document.createElement("template");
	template.innerHTML = `<img src="${BANDS}">`;
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(window.fired).toBe(0);
	expect((parsed.querySelector("img") as HTMLImageElement).complete).toBe(
		false,
	);
	const image = template.content.querySelector("img") as HTMLImageElement;
	expect(image.naturalWidth).toBe(0);
	document.body.appendChild(image);
	await loaded(image);
	expect(image.naturalWidth).toBe(2);
	dom.dispose();
});

test("decode() settles when src changes, and the current image stays up meanwhile", async () => {
	const red = png(8, 16, () => RED);
	const {dom, terminal, document} = await mount(`<img src="${red}">`);
	const image = document.querySelector("img")!;
	await loaded(image);
	await nextFrame(dom);
	// A decode() pending when src changes rejects.
	image.src = BANDS;
	const pending = image.decode();
	image.src = red;
	let outcome = "";
	await pending.then(() => {
		outcome = "resolved";
	}, (error: Error) => {
		outcome = error.name;
	});
	expect(outcome).toBe("EncodingError");
	await loaded(image);
	// While a new image loads, the current one keeps its place. The load
	// is held open until the frame has been drawn.
	const realFetch = globalThis.fetch;
	const bands = await (await realFetch(BANDS)).arrayBuffer();
	let release!: () => void;
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		const url = input instanceof Request ? input.url : String(input);
		if (url === "https://images.test/bands.png") {
			await held;
			return new Response(bands);
		}
		return realFetch(input);
	}) as typeof fetch;
	try {
		image.src = "https://images.test/bands.png";
		expect(image.complete).toBe(false);
		expect(image.naturalWidth).toBe(1);
		await nextFrame(dom);
		expect(image.complete).toBe(false);
		expect(cell(terminal, 0, 0).bg).toBe(hex(RED));
		release();
		await image.decode();
		expect(image.naturalWidth).toBe(2);
	} finally {
		globalThis.fetch = realFetch;
	}
	dom.dispose();
});

test("with a cell size, an image's pixels and lengths are CSS pixels", async () => {
	// 70 by 30 pixels is 10 by 2 cells of 7 by 15.
	const wide = png(70, 30, () => RED);
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 7, height: 15},
		csp: "img-src data: https:",
	});
	dom.document.body.innerHTML =
		`<img id=natural src="${wide}">` +
		`<img id=styled src="${wide}" style="width: 56px; height: 45px">` +
		`<img id=attributes src="${wide}" width="14" height="15">` +
		`<img id=ratio src="${wide}" style="display: block; height: 45px">`;
	for (const image of dom.document.querySelectorAll("img")) {
		await loaded(image as HTMLImageElement);
	}
	await nextFrame(dom);
	const cells = (id: string) => {
		const rect = dom.document.getElementById(id)!.getBoundingClientRect();
		return [rect.width / 7, rect.height / 15];
	};
	expect(cells("natural")).toEqual([10, 2]);
	expect(cells("styled")).toEqual([8, 3]);
	expect(cells("attributes")).toEqual([2, 1]);
	expect(cells("ratio")).toEqual([15, 3]);
	const natural = dom.document.getElementById("natural") as HTMLImageElement;
	expect([natural.naturalWidth, natural.naturalHeight]).toEqual([70, 30]);
	expect([natural.width, natural.height]).toEqual([70, 30]);
	const styled = dom.document.getElementById("styled") as HTMLImageElement;
	expect([styled.width, styled.height]).toEqual([56, 45]);
	dom.dispose();
});

test("a new src cancels the request the old one started", async () => {
	const {dom, document} = await mount("<img id=i>");
	const signals: AbortSignal[] = [];
	dom.addEventListener("fetch", (event) => {
		const {signal} = event.request;
		signals.push(signal);
		event.respondWith(
			new Promise<Response>((_resolve, reject) => {
				signal.addEventListener("abort", () => reject(signal.reason));
			}),
		);
	});
	const image = document.getElementById("i") as HTMLImageElement;
	image.src = "https://example.com/first.png";
	await until(() => signals.length === 1);
	image.src = "https://example.com/second.png";
	await until(() => signals.length === 2);
	expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
	dom.dispose();
});

/** Mounts with every image request answered, and its file name noted. */
async function mountLazy(
	html: string,
	scripting: "none" | "enabled" = "enabled",
): Promise<{dom: TermDOM; document: Document; asked: string[]}> {
	const {dom, document} = await mount("", {scripting});
	const asked: string[] = [];
	dom.addEventListener("fetch", (event) => {
		asked.push(event.request.url.split("/").pop()!);
		event.respondWith(fetch(BANDS));
	});
	document.body.innerHTML = html;
	await nextFrame(dom);
	await nextFrame(dom);
	return {dom, document, asked};
}

const lazy = (name: string, more = ""): string =>
	`<img id=${name} loading=lazy src="https://example.com/${name}" alt="" ${more}>`;

test("images that ask for a URL while it loads share the request", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 6}).transport,
	});
	const {document} = dom;
	const requests: Request[] = [];
	const answers: Array<() => void> = [];
	const body = await (await fetch(BANDS)).arrayBuffer();
	dom.addEventListener("fetch", (event: any) => {
		requests.push(event.request);
		event.respondWith(
			new Promise<Response>((resolve) =>
				answers.push(() => resolve(new Response(body.slice(0))))),
		);
	});
	const src = "https://example.test/a.png";
	document.body.innerHTML =
		`<img src="${src}"><img src="${src}"><img src="${src}">`;
	const [first, second, third] = document.querySelectorAll("img");
	const loaded: string[] = [];
	for (const image of [first, second, third]) {
		image.addEventListener("load", () => loaded.push(image.src));
	}
	await until(() => requests.length > 0);
	expect(requests.length).toBe(1);

	// The others still want what the first no longer does.
	first.removeAttribute("src");
	expect(requests[0].signal.aborted).toBe(false);
	answers[0]();
	await until(() => loaded.length === 2);
	expect(first.naturalWidth).toBe(0);
	expect([second.naturalWidth, third.naturalWidth]).toEqual([2, 2]);

	// Another image still shows it, so it isn't requested again.
	first.src = src;
	await until(() => loaded.length === 3);
	expect(requests.length).toBe(1);
	expect(first.naturalWidth).toBe(2);

	first.src = "https://example.test/b.png";
	await until(() => requests.length === 2);
	first.removeAttribute("src");
	expect(requests[1].signal.aborted).toBe(true);
	await dom.dispose();
});

test("a lazy image loads once it is within a screen of the viewport", async () => {
	const {dom, document, asked} = await mountLazy(
		`${lazy("near")}<div style="height: 100px"></div>${lazy("far")}` +
		"<img src=\"https://example.com/eager\" alt=\"\">",
	);
	expect(asked.sort()).toEqual(["eager", "near"]);
	const far = document.getElementById("far") as HTMLImageElement;
	expect(far.complete).toBe(false);
	const decoded = far.decode();
	dom.window.scrollTo(0, 80);
	await loaded(far);
	await decoded;
	expect(asked).toEqual(["eager", "near", "far"]);
	expect(far.naturalWidth).toBe(2);
	dom.window.scrollTo(0, 0);
	await nextFrame(dom);
	dom.window.scrollTo(0, 80);
	await nextFrame(dom);
	expect(asked).toHaveLength(3);
	dom.dispose();
});

test("an image keeps the shape its attributes give it until it loads", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 12}).transport,
		cellSize: {width: 8, height: 16},
	});
	const {document} = dom;
	let answer = (): void => {};
	const body = await (await fetch(png(160, 320, () => RED))).arrayBuffer();
	dom.addEventListener("fetch", (event: any) => {
		event.respondWith(
			new Promise<Response>((resolve) => {
				answer = () => resolve(new Response(body));
			}),
		);
	});
	document.body.innerHTML =
		"<style>img { display: block; height: auto; max-width: 100% }</style>" +
		["", 'alt=""', 'alt="a cat"']
			.map((alt) =>
				`<img src="https://example.test/a.png" ${alt} width=160 height=320>`,
			)
			.join("") +
		'<div style="width: 80px"><img src="https://example.test/a.png" ' +
		"width=160 height=320></div>";
	const sizes = (): number[][] =>
		[...document.querySelectorAll("img")].map((image) => {
			const {width, height} = image.getBoundingClientRect();
			return [width, height];
		});
	const expected = [[160, 320], [160, 320], [160, 320], [80, 160]];
	await nextFrame(dom);
	expect(document.querySelector("img")!.complete).toBe(false);
	expect(sizes()).toEqual(expected);
	const loads = [...document.querySelectorAll("img")].map(loaded);
	answer();
	await Promise.all(loads);
	expect(sizes()).toEqual(expected);
	dom.dispose();
});

test("a lazy image loads at once without scripting", async () => {
	const {dom, asked} = await mountLazy(
		`<div style="height: 100px"></div>${lazy("far")}`,
		"none",
	);
	expect(asked).toEqual(["far"]);
	dom.dispose();
});

test("a lazy image loads when it is no longer lazy, or gets a box", async () => {
	const {dom, document, asked} = await mountLazy(
		`<div id=hidden style="display: none">${lazy("shown")}</div>` +
		`<div style="height: 100px"></div>${lazy("eager")}${lazy("bare")}`,
	);
	expect(asked).toEqual([]);
	const wait = (id: string) =>
		loaded(document.getElementById(id) as HTMLImageElement);
	(document.getElementById("eager") as HTMLImageElement).loading = "eager";
	await wait("eager");
	document.getElementById("bare")!.removeAttribute("loading");
	await wait("bare");
	document.getElementById("hidden")!.style.display = "block";
	await wait("shown");
	expect(asked).toEqual(["eager", "bare", "shown"]);
	dom.dispose();
});

test("a lazy image waiting to load asks for its newest src, wherever it is moved", async () => {
	const {dom, document, asked} = await mountLazy(
		`<div style="height: 100px"></div>${lazy("old")}`,
	);
	const image = document.getElementById("old") as HTMLImageElement;
	image.src = "https://example.com/new";
	await nextFrame(dom);
	image.remove();
	await nextFrame(dom);
	expect(asked).toEqual([]);
	document.body.prepend(image);
	await loaded(image);
	expect(asked).toEqual(["new"]);

	const made = document.createElement("img");
	made.src = "https://example.com/made";
	made.loading = "lazy";
	await nextFrame(dom);
	expect(asked).toEqual(["new"]);
	document.body.prepend(made);
	await loaded(made);
	expect(asked).toEqual(["new", "made"]);
	dom.dispose();
});

test("a lazy image moved to a frame's document loads there", async () => {
	const {dom, document, asked} = await mountLazy(
		"<iframe srcdoc=\"<p>x</p>\" width=10 height=4></iframe>" +
		`<div style="height: 100px"></div>${lazy("moved")}`,
	);
	expect(asked).toEqual([]);
	const image = document.getElementById("moved") as HTMLImageElement;
	document.querySelector("iframe")!.contentDocument!.body.append(image);
	await loaded(image);
	expect(asked).toEqual(["moved"]);
	dom.dispose();
});

test("an image whose box is past the pixel limit paints nothing", async () => {
	const square = png(4, 4, () => RED);
	const {dom, terminal, document} = await mount(
		`<img src="${square}" style="display: block; width: 50000px; height: 50000px">`,
	);
	await loaded(document.querySelector("img")!);
	await nextFrame(dom);
	expect(cell(terminal, 0, 0).bg).toBe(-1);
	dom.dispose();
});

test("an image that will not show is its alt text, inline", async () => {
	const {dom, terminal, document} = await mount(
		"<div><img src=missing.png></div>" +
		"<div><img src=missing.png alt=\"\">|</div>" +
		"<div><img src=missing.png alt=\"the band on stage\" style=\"width: 10ch; height: 4em\"></div>" +
		"<div>[<img src=missing.png alt=\"logo\" width=3 height=1>]</div>" +
		"<div>[<img alt=\"no source\">]</div>",
	);
	await until(() =>
		[...document.querySelectorAll("img")].every((image) => image.complete),
	);
	await nextFrame(dom);
	expect([0, 1, 2, 3, 4, 5, 6].map((row) => rowText(terminal, row))).toEqual([
		"┌─┐",
		"│ │",
		"└─┘",
		"|",
		"the band on stage",
		"[logo]",
		"[no source]",
	]);
	dom.dispose();
});

test("a block image that shows its alt text takes its own size once it loads", async () => {
	const wide = png(80, 32, () => BLUE); // 10 by 2 cells
	const {dom, document} = await mount(
		"<img src=missing.png alt=\"masthead\" style=\"display: block; width: 100%\">",
	);
	const image = document.querySelector("img")!;
	await loaded(image);
	await nextFrame(dom);
	expect(image.getBoundingClientRect().height).toBe(1);
	image.src = wide;
	await until(() => image.naturalWidth > 0);
	await nextFrame(dom);
	expect(image.getBoundingClientRect().width).toBe(40);
	expect(image.getBoundingClientRect().height).toBe(8);
	// And back to its alt text when the next source is broken.
	image.src = "missing.png";
	await until(() => image.complete);
	await nextFrame(dom);
	expect(image.getBoundingClientRect().height).toBe(1);
	dom.dispose();
});

test("in quirks mode, an image with a size that will not show is a box", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		html:
			"<div><img src=missing.png alt=\"the band on stage\" style=\"width: 10ch; height: 4em\"></div>" +
			"<div><img src=missing.png alt=\"logo\" width=3 height=1></div>" +
			"<div>[<img src=missing.png alt=\"no size\">]</div>",
	});
	const {document} = dom;
	expect(document.compatMode).toBe("BackCompat");
	await until(() =>
		[...document.querySelectorAll("img")].every((image) => image.complete),
	);
	await nextFrame(dom);
	expect([0, 1, 2, 3, 4, 5].map((row) => rowText(terminal, row))).toEqual([
		"┌────────┐",
		"│the ban…│",
		"│        │",
		"└────────┘",
		"lo…",
		"[no size]",
	]);
	dom.dispose();
});

test("with images off, an image loads nothing and shows its alt text", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport, images: "none"});
	let fetched = 0;
	dom.addEventListener("fetch", () => {
		fetched++;
	});
	const events: string[] = [];
	const image = dom.document.createElement("img");
	image.addEventListener("load", () => events.push("load"));
	image.addEventListener("error", () => events.push("error"));
	image.alt = "cover art";
	image.src = "https://example.com/a.png";
	dom.document.body.append("[", image, "]");
	await nextFrame(dom);
	await nextFrame(dom);
	expect(fetched).toBe(0);
	expect(events).toEqual([]);
	expect(image.complete).toBe(false);
	expect(rowText(terminal, 0)).toBe("[cover art]");
	dom.dispose();
});

test("with images off, an image in the first markup or in a frame's loads nothing", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		images: "none",
		html: "<img alt=\"first\" src=\"https://example.com/first.png\">",
	});
	const fetched: string[] = [];
	dom.addEventListener("fetch", (event) => {
		fetched.push(event.request.url);
		event.respondWith(new Response(null, {status: 404}));
	});
	// A frame's document is parsed before the frame is drawn, and a frame
	// in a frame after that.
	const frame = dom.document.createElement("iframe");
	frame.srcdoc =
		"<img alt=\"framed\" src=\"https://example.com/framed.png\">" +
		"<img alt=\"set\" srcset=\"https://example.com/set.png 2x\">" +
		"<iframe srcdoc=\"<img src='https://example.com/nested.png'>\"></iframe>";
	dom.document.body.append(frame);
	// A decode() asked for before the request would have been made is
	// turned down like any other with images off.
	const decoded = dom.document.querySelector("img")!
		.decode()
		.then(() => "decoded", (error: Error) => error.name);
	await nextFrame(dom);
	await new Promise((resolve) => setTimeout(resolve, 20));
	await nextFrame(dom);
	expect(await decoded).toBe("EncodingError");
	expect(fetched).toEqual([]);
	const framed = frame.contentDocument!.querySelector("img")!;
	expect(framed.complete).toBe(false);
	expect(framed.naturalWidth).toBe(0);
	expect(rowText(terminal, 0)).toBe("first");
	dom.dispose();
});

test("images and canvas are \"auto\", \"cells\", \"kitty\" or \"none\"", () => {
	for (const value of ["auto", "cells", "kitty", "none"] as const) {
		new TermDOM({
			transport: new MockProcess().transport,
			images: value,
			canvas: value,
		}).dispose();
	}
	expect(() => new TermDOM({images: "sixel" as "cells"})).toThrow(TypeError);
	expect(() => new TermDOM({canvas: "sixel" as "cells"})).toThrow(TypeError);
});

test("by default images load from anywhere and a canvas draws", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	let fetched = 0;
	dom.addEventListener("fetch", (event) => {
		fetched++;
		event.respondWith(Response.error());
	});
	const image = dom.document.createElement("img");
	image.src = "https://example.com/logo.png";
	const canvas = dom.document.createElement("canvas");
	dom.document.body.append(image, canvas);
	await until(() => fetched === 1);
	expect(fetched).toBe(1);
	expect(canvas.getContext("2d")).not.toBeNull();
	dom.dispose();
});

test("an image is a box while it loads only when it has a size", async () => {
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src https:",
	});
	dom.addEventListener("fetch", (event) => {
		event.respondWith(new Promise<Response>(() => {}));
	});
	dom.document.body.innerHTML =
		"<img src=\"https://example.com/a.png\" alt=\"a\" width=3 height=3>" +
		"<div>[<img src=\"https://example.com/b.png\" alt=\"b\">]</div>";
	await nextFrame(dom);
	await nextFrame(dom);
	expect([0, 1, 2, 3].map((row) => rowText(terminal, row))).toEqual([
		"┌─┐",
		"│a│",
		"└─┘",
		"[b]",
	]);
	dom.dispose();
});

test("an image larger than a page keeps measures as large as it is", async () => {
	// 1500 by 800 is past MAX_KEPT_PIXELS, so fewer pixels are kept. Red
	// on the left half, blue on the right.
	const wide = png(1500, 800, (x) => x < 750 ? RED : BLUE);
	const {dom, document} = await mount(
		`<img id=a src="${wide}" style="display: block; width: 40ch">` +
		"<canvas id=c width=1500 height=800></canvas>",
	);
	const image = document.getElementById("a") as HTMLImageElement;
	await loaded(image);
	await nextFrame(dom);
	// 1500 by 800 pixels under the 8 by 16 guess is 187.5 by 50 cells.
	expect([image.naturalWidth, image.naturalHeight]).toEqual([188, 50]);
	const box = image.getBoundingClientRect();
	expect(box.height).toBe(Math.round(40 * 50 / 187.5));

	const canvas = document.getElementById("c") as HTMLCanvasElement;
	const context = canvas.getContext("2d")!;
	// A source rectangle in the image's own pixels: its right half.
	context.drawImage(image, 750, 0, 750, 800, 0, 0, 10, 10);
	expect([...context.getImageData(5, 5, 1, 1).data]).toEqual(BLUE);

	const bitmap = await dom.window.createImageBitmap(image);
	expect([bitmap.width, bitmap.height]).toEqual([1500, 800]);

	const pattern = context.createPattern(image, "repeat")!;
	context.fillStyle = pattern;
	context.fillRect(0, 0, 1500, 800);
	expect([...context.getImageData(100, 400, 1, 1).data]).toEqual(RED);
	expect([...context.getImageData(1400, 400, 1, 1).data]).toEqual(BLUE);
	dom.dispose();
});

test("a canvas draws a large image from its full pixels", async () => {
	const BLACK: RGBA = [0, 0, 0, 255];
	const checks = png(2048, 1024, (x, y) => (x + y) % 2 === 0 ? BLACK : WHITE);
	const {dom, document} = await mount(
		`<img id=a src="${checks}" style="display: block; width: 10ch">` +
		"<canvas id=c width=2048 height=1024></canvas>",
	);
	const image = document.getElementById("a") as HTMLImageElement;
	await loaded(image);
	const canvas = document.getElementById("c") as HTMLCanvasElement;
	const context = canvas.getContext("2d")!;
	context.drawImage(image, 0, 0, 2048, 1024);
	expect([...context.getImageData(0, 0, 4, 1).data]).toEqual([
		...BLACK,
		...WHITE,
		...BLACK,
		...WHITE,
	]);
	const bitmap = await dom.window.createImageBitmap(image, 1, 1, 2, 1);
	context.clearRect(0, 0, 2, 1);
	context.drawImage(bitmap, 0, 0);
	expect([...context.getImageData(0, 0, 2, 1).data]).toEqual([
		...BLACK,
		...WHITE,
	]);
	dom.dispose();
});

test("drawImage() without a size draws an image whole, at its natural size", async () => {
	// 160 by 64 pixels is 20 by 4 cells under the 8 by 16 guess: red on
	// the left half, blue on the right.
	const halves = png(160, 64, (x) => x < 80 ? RED : BLUE);
	const {dom, document} = await mount(
		`<img id=a src="${halves}"><canvas id=c width=40 height=8></canvas>`,
	);
	const image = document.getElementById("a") as HTMLImageElement;
	await loaded(image);
	expect([image.naturalWidth, image.naturalHeight]).toEqual([20, 4]);
	const canvas = document.getElementById("c") as HTMLCanvasElement;
	canvas.width = image.width;
	canvas.height = image.height;
	const context = canvas.getContext("2d")!;
	context.drawImage(image, 0, 0);
	expect([...context.getImageData(5, 2, 1, 1).data]).toEqual(RED);
	expect([...context.getImageData(15, 2, 1, 1).data]).toEqual(BLUE);
	const bitmap = await dom.window.createImageBitmap(image);
	expect([bitmap.width, bitmap.height]).toEqual([160, 64]);
	dom.dispose();
});

// A box at a fractional position rounds both edges to the grid. An image
// at 100% did not: as a block it rounded its right edge up as text does,
// and on a line it rounded its fractional width up, one cell past its
// cell, over the table's border.
test("an image at 100% stops where its cell does, short of the border", async () => {
	const src = png(120, 30, () => RED);
	for (const image of [
		`<img id=a style="display:block;width:100%" src="${src}">`,
		`<img id=a style="width:100%;height:auto" src="${src}">`,
		`<a href="#"><img id=a width="600" style="width:100%;max-width:100%" src="${src}"></a>`,
	]) {
		const terminal = new MockProcess({cols: 121, rows: 12});
		const dom = new TermDOM({
			transport: terminal.transport,
			cellSize: {width: 7, height: 15},
			csp: "img-src data:",
		});
		const {document} = dom;
		document.body.innerHTML =
			"<table width=\"600\" style=\"table-layout:fixed;margin:0 auto;" +
			"border:1px solid;border-collapse:collapse\"><tr>" +
			`<td id=c style="padding:0;border:0">${image}</td></tr></table>`;
		const element = document.getElementById("a") as HTMLImageElement;
		await loaded(element);
		await nextFrame(dom);
		const box = element.getBoundingClientRect();
		const cellBox = document.getElementById("c")!.getBoundingClientRect();
		expect([box.left, box.right]).toEqual([cellBox.left, cellBox.right]);
		const border = cellBox.right / 7;
		expect(cell(terminal, border, 1).char).toBe("│");
		expect(cell(terminal, border - 1, 1).bg).toBe(hex(RED));
		dom.dispose();
	}
});

// An image's pixels are CSS pixels, eight to a cell across in any font,
// so a font zoom leaves the image the cells it had.
test("a font zoom keeps an image's cells under the unit cell", async () => {
	const square = png(40, 40, () => RED);
	const terminal = new MockProcess({cols: 40, rows: 12});
	const cell = {ask: "\x1b[16t", reply: "\x1b[6;20;10t"};
	scriptReplies(terminal, [cell]);
	const dom = new TermDOM({
		transport: terminal.transport,
		csp: "img-src data: https:",
	});
	dom.document.body.innerHTML = `<img src="${square}">`;
	await dom.attach();
	const image = dom.document.querySelector("img")!;
	await loaded(image);
	await nextFrame(dom);
	const before = image.getBoundingClientRect();
	expect([before.width, before.height]).toEqual([5, 3]);

	// Zoomed in: each cell twice as many pixels.
	cell.reply = "\x1b[6;40;20t";
	terminal.resize(20, 6);
	(terminal as any).emit("SIGWINCH");
	for (
		let waited = 0;
		dom.window.devicePixelRatio !== 2.5 && waited < 2000;
		waited += 25
	) {
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	await nextFrame(dom);
	expect(dom.window.devicePixelRatio).toBe(2.5);
	const after = image.getBoundingClientRect();
	expect([after.width, after.height]).toEqual([5, 3]);
	dom.dispose();
});

// 20 columns by 40 rows. Under max-height its width follows its height
// through the ratio, on its own or as a flex item: TermDOM kept the
// natural width and squeezed the picture to the box.
for (const place of ["block", "flex"] as const) {
	test(`a tall image under max-height keeps its shape as a ${place} box`, async () => {
		const terminal = new MockProcess({cols: 60, rows: 40});
		const dom = new TermDOM({transport: terminal.transport});
		const {document} = dom;
		const img = document.createElement("img");
		img.src = png(160, 640, () => WHITE);
		img.style.cssText = "display: block; max-width: 100%; max-height: 10px";
		if (place === "flex") {
			const row = document.createElement("div");
			row.style.cssText = "display: flex; align-items: center";
			const item = document.createElement("div");
			item.style.cssText = "display: flex; flex: 1; min-width: 0; justify-content: center";
			item.append(img);
			row.append(item);
			document.body.append(row);
		} else {
			document.body.append(img);
		}
		await img.decode();
		await nextFrame(dom);
		const rect = img.getBoundingClientRect();
		expect([rect.width, rect.height]).toEqual([5, 10]);
		dom.dispose();
	});
}

// srcset and <picture>. The viewport is 840 CSS pixels wide, 105 cells of
// 8. The URLs are blocked, so nothing is fetched: the choice is
// currentSrc, set as the request starts.
async function chooseAt(
	ratio: number,
	html: string,
): Promise<{dom: TermDOM; chosen: (id: string) => string}> {
	const terminal = new MockProcess({cols: 105, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
		devicePixelRatio: ratio,
		csp: "img-src data:",
	});
	dom.document.body.innerHTML = html;
	expect(dom.window.innerWidth).toBe(840);
	const chosen = (id: string) =>
		(dom.document.getElementById(id) as HTMLImageElement).currentSrc
			.replace("https://example.com/", "");
	return {dom, chosen};
}

const set = (...candidates: string[]): string =>
	candidates.map((candidate) => `https://example.com/${candidate}`).join(", ");

test("a srcset with width descriptors takes the smallest candidate at least as dense as the screen", async () => {
	const {dom, chosen} = await chooseAt(
		1,
		`<img id=a srcset="${set("20 20w", "500 500w", "1920 1920w", "2622 2622w")}" sizes="840px" src="https://example.com/250">` +
		`<img id=b srcset="${set("2622 2622w", "1920 1920w", "20 20w")}" sizes="840px">` +
		`<img id=c srcset="${set("20 20w", "1920 1920w")}">` +
		`<img id=d srcset="${set("1x 1x", "2x 2x")}">` +
		`<img id=e srcset="${set("20 20w", "500 500w", "1920 1920w")}" sizes="(max-width: 600px) 100vw, 50vw">`,
	);
	expect(["a", "b", "c", "d", "e"].map(chosen))
		.toEqual(["1920", "1920", "1920", "1x", "500"]);
	dom.dispose();
});

test("density descriptors pick the candidate for the screen's pixel ratio", async () => {
	const html =
		`<img id=d srcset="${set("1x 1x", "2x 2x")}">` +
		`<img id=three srcset="${set("1x 1x", "3x 3x")}">` +
		`<img id=half srcset="${set("half 0.5x", "1.5x 1.5x")}">`;
	const one = await chooseAt(1, html);
	expect(["d", "three", "half"].map(one.chosen)).toEqual(["1x", "1x", "1.5x"]);
	one.dom.dispose();
	const two = await chooseAt(2, html);
	expect(["d", "three", "half"].map(two.chosen)).toEqual(["2x", "3x", "1.5x"]);
	two.dom.dispose();
});

test("width descriptors count against the screen's pixel ratio", async () => {
	const {dom, chosen} = await chooseAt(
		2,
		`<img id=a srcset="${set("500 500w", "1920 1920w", "2622 2622w")}" sizes="840px">`,
	);
	expect(chosen("a")).toBe("1920");
	dom.dispose();
});

test("with no candidate dense enough, the densest wins", async () => {
	const {dom, chosen} = await chooseAt(
		2,
		`<img id=w srcset="${set("500 500w", "20 20w")}" sizes="840px">` +
		`<img id=x srcset="${set("1x 1x", "1.5x 1.5x")}">`,
	);
	expect([chosen("w"), chosen("x")]).toEqual(["500", "1.5x"]);
	dom.dispose();
});

test("sizes takes the first entry whose media condition matches", async () => {
	const {dom, chosen} = await chooseAt(
		1,
		`<img id=match srcset="${set("20 20w", "500 500w", "1920 1920w")}" sizes="(max-width: 600px) 840px, (min-width: 700px) 300px, 840px">` +
		`<img id=calc srcset="${set("20 20w", "500 500w", "1920 1920w")}" sizes="calc(50vw - 20px)">` +
		`<img id=invalid srcset="${set("20 20w", "500 500w", "1920 1920w")}" sizes="(min-width: 700px) 50%, 300px">`,
	);
	expect(["match", "calc", "invalid"].map(chosen)).toEqual([
		"500",
		"500",
		"500",
	]);
	dom.dispose();
});

test("changing sizes chooses again", async () => {
	const {dom, chosen} = await chooseAt(
		1,
		`<img id=a srcset="${set("20 20w", "500 500w", "1920 1920w")}" sizes="840px">`,
	);
	expect(chosen("a")).toBe("1920");
	dom.document.getElementById("a")!.setAttribute("sizes", "300px");
	expect(chosen("a")).toBe("500");
	dom.dispose();
});

test("a candidate with an invalid descriptor is dropped", async () => {
	const {dom, chosen} = await chooseAt(
		2,
		`<img id=a srcset="${set("one 1x", "q 2q", "zero 0w", "both 100w 2x", "twice 2x 3x", "h 2x 10h", "fine 1.5x")}">`,
	);
	expect(chosen("a")).toBe("fine");
	dom.dispose();
});

test("src joins a srcset as its 1x candidate unless one has 1x or a width", async () => {
	const {dom, chosen} = await chooseAt(
		1,
		`<img id=joins srcset="${set("2x 2x")}" src="https://example.com/src">` +
		`<img id=plain srcset="${set("1x 1x", "2x 2x")}" src="https://example.com/src">` +
		`<img id=widths srcset="${set("2000 2000w")}" src="https://example.com/src">` +
		`<img id=invalid srcset="${set("bad 2q")}" src="https://example.com/src">`,
	);
	expect(["joins", "plain", "widths", "invalid"].map(chosen))
		.toEqual(["src", "1x", "2000", "src"]);
	dom.dispose();
});

test("a <picture> takes the first <source> whose media and type apply, through the same choice", async () => {
	const {dom, chosen} = await chooseAt(
		1,
		"<picture>" +
		`<source media="(max-width: 600px)" srcset="${set("narrow 1x")}">` +
		`<source type="image/avif" srcset="${set("avif 1x")}">` +
		`<source type="image/png" srcset="${set("20 20w", "1920 1920w", "2622 2622w")}" sizes="840px">` +
		`<img id=a src="https://example.com/fallback" srcset="${set("own 1x")}">` +
		"</picture>",
	);
	expect(chosen("a")).toBe("1920");
	const source = dom.document.querySelector("source[type='image/png']")!;
	source.setAttribute("media", "(max-width: 600px)");
	expect(chosen("a")).toBe("own");
	source.removeAttribute("media");
	expect(chosen("a")).toBe("1920");
	source.remove();
	expect(chosen("a")).toBe("own");
	dom.dispose();
});

test("an image from a dense candidate lays out at its size in CSS pixels", async () => {
	// 16 by 32 pixels at 2x is 8 by 16 CSS pixels: one cell of 8 by 16.
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
		devicePixelRatio: 2,
		csp: "img-src data:",
	});
	dom.document.body.innerHTML = `<img srcset="${BANDS} 2x">`;
	const image = dom.document.querySelector("img")!;
	await loaded(image);
	await nextFrame(dom);
	expect(image.currentSrc).toBe(BANDS);
	expect([image.naturalWidth, image.naturalHeight]).toEqual([8, 16]);
	const rect = image.getBoundingClientRect();
	expect([rect.width, rect.height]).toEqual([8, 16]);
	dom.dispose();
});

// box-sizing on an image. Cells are 8 by 16 CSS pixels, so the 272 by 92
// logo is 34 columns by 6 rows.
async function mountSized(
	html: string,
): Promise<{dom: TermDOM; terminal: MockProcess; document: Document}> {
	const terminal = new MockProcess({cols: 60, rows: 20});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
		csp: "img-src data:",
	});
	dom.document.body.innerHTML = html;
	for (const image of dom.document.querySelectorAll("img")) {
		await loaded(image as HTMLImageElement);
	}
	await nextFrame(dom);
	return {dom, terminal, document: dom.document};
}

const LOGO = png(272, 92, () => RED);

function box(document: Document, id = "i"): string {
	const element = document.getElementById(id)!;
	const {width, height} = element.getBoundingClientRect();
	const style = document.defaultView!.getComputedStyle(element);
	return `${width}x${height} ${style.width} ${style.height}`;
}

const LOGO_ROWS: Array<[string, string]> = [
	["width=272 height=92", ""],
	["width=272 height=92", "padding: 28px 0 14px"],
	["", "width: 272px; height: 92px; padding: 28px 0 14px"],
	["width=272 height=92", "padding: 32px 0 16px"],
	["width=272 height=92", "border: 16px solid red"],
];

test("a content-box image's width and height are its content box's", async () => {
	const boxes: string[] = [];
	for (const [attributes, style] of LOGO_ROWS) {
		const {dom, document} = await mountSized(
			`<img id=i src="${LOGO}" ${attributes} ` +
			`style="${style}; box-sizing: content-box">`,
		);
		boxes.push(box(document));
		dom.dispose();
	}
	expect(boxes).toEqual([
		"272x96 272px 96px",
		"272x144 272px 96px",
		"272x144 272px 96px",
		"272x144 272px 96px",
		"304x128 272px 96px",
	]);
});

// What an embedder adds to its user-agent sheet to size replaced
// elements as a browser does.
test("an image is content-box, as a browser's is, by a rule an embedder adds", async () => {
	const {dom, document} = await mountSized("");
	dom.userAgentStyleSheet.insertRule(
		"img, video, canvas, iframe, embed, object, input[type=\"image\" i] " +
			"{ box-sizing: content-box; }",
	);
	document.body.innerHTML =
		`<img id=i src="${LOGO}" width=272 height=92 style="padding: 28px 0 14px">`;
	await loaded(document.getElementById("i") as HTMLImageElement);
	await nextFrame(dom);
	expect(
		document.defaultView!.getComputedStyle(document.getElementById("i")!)
			.boxSizing,
	).toBe("content-box");
	expect(box(document)).toBe("272x144 272px 96px");
	dom.dispose();
});

test("a border-box image's width and height are its border box's", async () => {
	const boxes: string[] = [];
	for (const [attributes, style] of LOGO_ROWS) {
		const {dom, document} = await mountSized(
			`<img id=i src="${LOGO}" ${attributes} ` +
			`style="${style}; box-sizing: border-box">`,
		);
		boxes.push(box(document));
		dom.dispose();
	}
	expect(boxes).toEqual(Array(5).fill("272x96 272px 96px"));
});

test("a content-box image keeps its picture inside its padding", async () => {
	// 34 columns by 6 rows of red, below 2 rows of green padding and above
	// 1, the padding's 28 and 14 pixels in whole rows.
	const {dom, terminal} = await mountSized(
		`<img src="${LOGO}" width=272 height=92 style="padding: 28px 8px 14px; ` +
		`box-sizing: content-box; background-color: #00ff00">`,
	);
	const bg = (col: number, row: number) => cell(terminal, col, row).bg;
	for (let row = 0; row < 9; row++) {
		const picture = row >= 2 && row < 8;
		expect([bg(0, row), bg(1, row), bg(34, row), bg(35, row)]).toEqual(
			picture
				? [hex(GREEN), hex(RED), hex(RED), hex(GREEN)]
				: Array(4).fill(hex(GREEN)),
		);
	}
	dom.dispose();
});

test("an image's ratio carries one content-box size to the other", async () => {
	// 64 by 32 pixels: 8 columns by 2 rows, 4 columns a row. Padding and
	// border are 6 columns and 4 rows.
	const small = png(64, 32, () => RED);
	const edges = "padding: 16px 8px; border: 16px solid red";
	const sized = async (style: string, sizing: string) => {
		const {dom, document} = await mountSized(
			`<div style="width: 400px"><img id=i src="${small}" ` +
			`style="${edges}; ${style}; box-sizing: ${sizing}"></div>`,
		);
		const result = box(document);
		dom.dispose();
		return result;
	};
	const styles = [
		"width: 128px",
		"height: 64px",
		"max-width: 32px",
		"min-height: 64px",
		"width: 50%",
	];
	const content: string[] = [];
	const border: string[] = [];
	for (const style of styles) {
		content.push(await sized(style, "content-box"));
		border.push(await sized(style, "border-box"));
	}
	expect(content).toEqual([
		"176x128 128px 64px",
		"176x128 128px 64px",
		"80x80 32px 16px",
		"176x128 128px 64px",
		"248x160 200px 96px",
	]);
	expect(border).toEqual([
		"128x112 128px 112px",
		"48x64 48px 64px",
		"48x64 48px 64px",
		"112x96 112px 96px",
		"200x144 200px 144px",
	]);
});

test("a content-box image in a flex row takes its width from its height", async () => {
	const small = png(64, 32, () => RED);
	const {dom, document} = await mountSized(
		`<div style="display: flex; align-items: flex-start">` +
		`<img id=i src="${small}" style="height: 64px; padding: 16px 8px; ` +
		`box-sizing: content-box"></div>`,
	);
	expect(box(document)).toBe("144x96 128px 64px");
	dom.dispose();
});

// 16 by 16 in quadrants, red, green / blue, white: two columns of one row.
const WEBP = `data:image/webp;base64,${IMAGES["webp-lossless.webp"]}`;

test("a WebP image loads and paints", async () => {
	const {dom, terminal, document} = await mount(`<img src="${WEBP}">`);
	const image = document.querySelector("img")!;
	await loaded(image);
	await nextFrame(dom);
	expect([image.naturalWidth, image.naturalHeight]).toEqual([2, 1]);
	for (const [
		col,
		top,
		bottom,
	] of [[0, RED, BLUE], [1, GREEN, WHITE]] as const) {
		const painted = cell(terminal, col, 0);
		expect(painted.fg).toBe(hex(bottom));
		expect(painted.bg).toBe(hex(top));
	}
	dom.dispose();
});

test("a <picture> takes the first <source> whose type decodes and media matches", async () => {
	const red = png(8, 16, () => RED);
	const blue = png(8, 16, () => BLUE);
	const {dom, document} = await mount(
		`<picture>
		<source srcset="${blue}" type="image/avif">
		<source srcset="${blue}" media="(min-width: 100000px)">
		<source srcset="${WEBP} 1x, ${blue} 2x" type="image/webp">
		<source srcset="${blue}">
		<img src="${red}">
	</picture>`,
	);
	const image = document.querySelector("img")!;
	await loaded(image);
	expect(image.currentSrc).toBe(WEBP);
	expect(image.naturalWidth).toBe(2);
	dom.dispose();
});

test("a <picture>'s image selects again as its sources change", async () => {
	const red = png(8, 16, () => RED);
	const {dom, document} = await mount(
		`<picture><source srcset="${WEBP}" type="image/webp"><img src="${red}"></picture>`,
	);
	const image = document.querySelector("img")!;
	const source = document.querySelector("source")!;
	await loaded(image);
	expect(image.currentSrc).toBe(WEBP);

	source.type = "image/x-unknown";
	await until(() => image.currentSrc === red);
	await loaded(image);
	expect(image.naturalWidth).toBe(1);

	source.type = "image/webp; codecs=vp8";
	await until(() => image.currentSrc === WEBP);
	source.remove();
	await until(() => image.currentSrc === red);

	// An image moved out of its picture leaves its sources behind.
	image.parentNode!.insertBefore(source, image);
	await until(() => image.currentSrc === WEBP);
	document.body.append(image);
	await until(() => image.currentSrc === red);
	dom.dispose();
});

// Each source a <picture> gains asked every image after it to choose
// again, and each choice read every srcset before it: inserting a picture
// of a few hundred sources with long invalid srcsets took a minute, with
// images off too. A source no image can choose changes no choice, and a
// srcset is read once until it changes.
test("a picture of many sources with invalid srcsets is inserted in linear time", () => {
	const invalid = "a 1q,".repeat(2000);
	for (const images of ["auto", "none"] as const) {
		const dom = new TermDOM({
			transport: new MockProcess({cols: 40, rows: 10}).transport,
			images,
		});
		const started = performance.now();
		dom.document.body.innerHTML =
			"<picture>" +
			`<source srcset="${invalid}">`.repeat(200) +
			"<img src=\"data:,x\">".repeat(200) +
			"</picture>";
		expect(performance.now() - started).toBeLessThan(3000);
		void dom.dispose();
	}
});

test("a picture's images choose again when a source they could choose comes or goes, or changes", async () => {
	const {dom, document} = await mount(
		"<picture><source id=\"s\" srcset=\"data:,a\"><img id=\"i\" src=\"data:,z\"></picture>",
	);
	const image = document.getElementById("i") as HTMLImageElement;
	expect(image.currentSrc).toBe("data:,a");
	const source = document.getElementById("s")!;
	source.setAttribute("srcset", "data:,b");
	expect(image.currentSrc).toBe("data:,b");
	source.setAttribute("srcset", "a 1q");
	expect(image.currentSrc).toBe("data:,z");
	source.setAttribute("srcset", "data:,c");
	source.remove();
	expect(image.currentSrc).toBe("data:,z");
	image.before(source);
	expect(image.currentSrc).toBe("data:,c");
	dom.dispose();
});

test("an image shown at two sizes is scaled once for each, not on every paint", async () => {
	const {dom, document} = await mount(
		`<img src="${BANDS}"><img src="${BANDS}" style="width: 4ch; height: 4lh">`,
	);
	await Promise.all(Array.from(document.images, loaded));
	await nextFrame(dom);
	const widths = Array.from(
		document.images,
		(image) => image.getBoundingClientRect().width,
	);
	expect(widths).toEqual([2, 4]);
	const before = getSamplings();
	for (const color of ["red", "green", "blue"]) {
		document.body.style.background = color;
		await nextFrame(dom);
	}
	// The background isn't part of either image's cells.
	expect(getSamplings()).toBe(before);
	dom.dispose();
});

// 256 by 128 stripes one pixel wide, which any smaller copy averages to
// gray. A BMP of three bytes a pixel is smaller than its decoded pixels, and
// one of four is not.
function stripes(blue: number, depth: 24 | 32 = 24): string {
	const size = depth / 8;
	const bytes = new Uint8Array(54 + 256 * 128 * size);
	const view = new DataView(bytes.buffer);
	bytes.set([0x42, 0x4d]);
	view.setUint32(2, bytes.length, true);
	view.setUint32(10, 54, true);
	view.setUint32(14, 40, true);
	view.setInt32(18, 256, true);
	view.setInt32(22, 128, true);
	view.setUint16(26, 1, true);
	view.setUint16(28, depth, true);
	for (let at = 54, x = 0; at < bytes.length; at += size, x++) {
		bytes.set(x % 2 === 0 ? [blue, 255, 255] : [blue, 0, 0], at);
	}
	return `data:image/bmp;base64,${toBase64(bytes)}`;
}

test("an image kept smaller while out of sight is sharp again when drawn large", async () => {
	try {
		// Room for one image and a half.
		setKeptBudget(256 * 128 * 4 * 1.5);
		const {dom, terminal, document} = await mount(
			`<div id=box style="display: none"><img src="${stripes(1)}"
				style="width: 256ch; height: 2lh"></div>
			<img src="${stripes(2)}" style="width: 1ch; height: 1lh">`,
		);
		await Promise.all(Array.from(document.images, loaded));
		await nextFrame(dom);
		const [first] = document.images;
		expect(first.naturalWidth).toBe(32);
		document.getElementById("box")!.style.display = "block";
		await nextFrame(dom);
		await until(() => cell(terminal, 0, 0).bg === 0xffff01);
		expect(cell(terminal, 1, 0).bg).toBe(0x000001);
		expect(first.naturalWidth).toBe(32);
		dom.dispose();
	} finally {
		setKeptBudget();
	}
});

test("images on the screen at many sizes settle, however little room there is", async () => {
	try {
		// Room for one image and a half, of the two that show.
		setKeptBudget(256 * 128 * 4 * 1.5);
		const sizes = [256, 255, 254, 253, 252];
		const {dom, document} = await mount(
			[1, 2].flatMap((blue) =>
				sizes.map((width) =>
					`<img src="${
						stripes(blue)
					}" style="display: block; width: ${width}ch; height: 1lh">`))
				.join(""),
		);
		await Promise.all(Array.from(document.images, loaded));
		const pause = () => new Promise((resolve) => setTimeout(resolve, 200));
		await pause();
		const before = getSamplings();
		await pause();
		expect(getSamplings()).toBe(before);
		dom.dispose();
	} finally {
		setKeptBudget();
	}
});

test("a canvas draws an image loaded for it whole, and one from the page the next time", async () => {
	try {
		const bytes = 256 * 128 * 4;
		setKeptBudget(bytes * 1.5, bytes * 8);
		const {dom, document} = await mount(
			`<img src="${stripes(1)}" style="display: none">`,
		);
		const [shown] = document.images;
		await loaded(shown);
		// The second takes the first one's room, and the third would take the
		// second's.
		const [apart, last] = [2, 3].map((blue) => {
			const image = document.createElement("img");
			image.src = stripes(blue);
			return image;
		});
		await loaded(apart);
		await loaded(last);
		const context = document.createElement("canvas").getContext("2d")!;
		const read = (image: HTMLImageElement) => {
			context.drawImage(image, 0, 0, 256, 128);
			return [...context.getImageData(0, 0, 2, 1).data].join();
		};
		expect(read(apart)).toBe("255,255,2,255,0,0,2,255");
		await until(() => read(shown) === "255,255,1,255,0,0,1,255");
		dom.dispose();
	} finally {
		setKeptBudget();
	}
});
