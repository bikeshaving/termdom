/**
 * Image decoding
 *
 * Every decoder reads the same picture: 16 by 16 pixels in four
 * quadrants, red and green over blue and white, saved by ImageMagick in
 * each format and variant the decoders handle. A pixel is read from the
 * middle of each quadrant. Lossless formats match exactly; JPEG is
 * allowed the error its quantization leaves.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {
	decodeImage,
	encodePNG,
	sniffImageType,
} from "../src/internal/imagecodecs.ts";
import {
	type Bitmap,
	decodeImageForPage,
	getFullBitmap,
	getSampleSource,
	halveBitmap,
	ImageDecoder,
	keepAtMost,
	keepFull,
	keepWithinBudget,
	MAX_FULL_BYTES,
	MAX_IMAGE_BYTES,
	MAX_KEPT_PIXELS,
	noteDrawn,
	readImageResponse,
	resolveImageURL,
	sampleBitmap,
	setDecodeWorkerURL,
	setKeptBudget,
	sharedDecoder,
} from "../src/internal/images.ts";
import {IMAGES} from "./fixtures/images.ts";
import {
	anmf,
	type BitWriter,
	chunk,
	flatCode,
	riff,
	simpleCode,
	vp8l,
	vp8x,
} from "./fixtures/webp-craft.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

function getImageBytes(name: string): Uint8Array {
	const binary = atob(IMAGES[name]);
	return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function pixel(bitmap: Bitmap, x: number, y: number): number[] {
	const at = (y * bitmap.width + x) * 4;
	return Array.from(bitmap.data.subarray(at, at + 4));
}

const QUADRANTS: Array<[number, number, number[]]> = [
	[3, 3, [255, 0, 0]],
	[12, 3, [0, 255, 0]],
	[3, 12, [0, 0, 255]],
	[12, 12, [255, 255, 255]],
];

function expectQuadrants(bitmap: Bitmap, tolerance: number): void {
	expect(bitmap.width).toBe(16);
	expect(bitmap.height).toBe(16);
	for (const [x, y, rgb] of QUADRANTS) {
		const [r, g, b, a] = pixel(bitmap, x, y);
		expect(Math.abs(r - rgb[0])).toBeLessThanOrEqual(tolerance);
		expect(Math.abs(g - rgb[1])).toBeLessThanOrEqual(tolerance);
		expect(Math.abs(b - rgb[2])).toBeLessThanOrEqual(tolerance);
		expect(a).toBe(255);
	}
}

for (const name of [
	"png-rgb.png",
	"png-palette.png",
	"png-rgb16.png",
	"png-interlaced.png",
	"gif.gif",
	"gif-interlaced.gif",
	"bmp-24.bmp",
	"bmp-4.bmp",
	"bmp-rle8.bmp",
	"webp-lossless.webp",
]) {
	test(`decodes ${name} pixel for pixel`, async () => {
		expectQuadrants(await decodeImage(getImageBytes(name)), 0);
	});
}

for (const name of [
	"jpeg-444.jpg",
	"jpeg-420.jpg",
	"jpeg-progressive.jpg",
	"jpeg-restart.jpg",
	"jpeg-progressive-restart.jpg",
	"jpeg-cmyk.jpg",
]) {
	test(`decodes ${name} within JPEG's error`, async () => {
		expectQuadrants(await decodeImage(getImageBytes(name)), 12);
	});
}

const SUBSAMPLED_JPEGS: Record<string, string> = {
	"jpeg-420-37x21.jpg":
		"ca4109e50a947064e275ad821aa25b66afdbcbbd791d74db25132cf491a99538",
	"jpeg-420-33x17.jpg":
		"5dc86b54ec66fd07dd1183c2a738f281491993afb0a779bc9178fefd9428c87a",
	"jpeg-420-18x35.jpg":
		"6b77e90f765fe73339750514185ca25108c4c416ccef685d750c014ecc3d9c60",
};

for (const [name, digest] of Object.entries(SUBSAMPLED_JPEGS)) {
	test(`${name}, 4:2:0 at odd sizes, decodes byte for byte as the general path did`, async () => {
		const bitmap = await decodeImage(getImageBytes(name));
		const hash = await crypto.subtle.digest(
			"SHA-256",
			new Uint8Array(bitmap.data),
		);
		const hex = Array.from(new Uint8Array(hash), (byte) =>
			byte.toString(16).padStart(2, "0"),
		).join("");
		expect(hex).toBe(digest);
	});
}

test("decodes webp-lossy.webp within lossy error", async () => {
	expectQuadrants(await decodeImage(getImageBytes("webp-lossy.webp")), 4);
});

// SHA-256 of each image's RGBA as Pillow decodes it with libwebp 1.6,
// which the decoder reproduces byte for byte, lossy or not.
const WEBP_REFERENCES: Record<string, string> = {
	"webp-lossless.webp":
		"e9182794f07539f2124dec73c75a980dc23e69aeb9626797bd248ce55c92dee8",
	"webp-lossy.webp":
		"ee6e28e34882e7b5894308b22979ddf11ba50d9cd4764b6ffdfce5752ce56ea1",
	"webp-lossless-photo.webp":
		"2efdef80f352098f748d1e2c0c34b43be172da0e66ecb76e0639c11a6e914d86",
	"webp-lossy-photo.webp":
		"d725fbbdf6248fba44516faf91ca563d519dfb9d7a9a5ee880ea7a02e838cfa3",
	"webp-lossy-alpha.webp":
		"1d4aa9593b91eaefc5935de00c4110087bedc2b7ed64feb1f8230633b5c764d6",
	"webp-lossy-alpha-raw.webp":
		"1d4aa9593b91eaefc5935de00c4110087bedc2b7ed64feb1f8230633b5c764d6",
	"webp-animated.webp":
		"5b1813529280aa3e59498c4c1e54b6e020564a485ec48f349fbc5e3ed7f8bb10",
};

async function sha256(bytes: Uint8ClampedArray): Promise<string> {
	const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
	return Array.from(new Uint8Array(hash), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
}

for (const [name, digest] of Object.entries(WEBP_REFERENCES)) {
	test(`${name} decodes byte for byte as libwebp does`, async () => {
		const bitmap = await decodeImage(getImageBytes(name));
		expect(await sha256(bitmap.data)).toBe(digest);
	});
}

test("a lossy WebP's alpha comes through, raw or compressed, filtered", async () => {
	for (const name of ["webp-lossy-alpha.webp", "webp-lossy-alpha-raw.webp"]) {
		const bitmap = await decodeImage(getImageBytes(name));
		expect([bitmap.width, bitmap.height]).toEqual([40, 30]);
		expect(pixel(bitmap, 0, 10)[3]).toBe(0);
		expect(pixel(bitmap, 39, 29)[3]).toBe(255);
		const [, , , a] = pixel(bitmap, 20, 10);
		expect(a).toBeGreaterThan(100);
		expect(a).toBeLessThan(200);
	}
});

test("an animated WebP shows its first frame on its canvas", async () => {
	const bitmap = await decodeImage(getImageBytes("webp-animated.webp"));
	expect([bitmap.width, bitmap.height]).toEqual([24, 20]);
	expect(pixel(bitmap, 0, 0)).toEqual([0, 0, 0, 0]);
	expect(pixel(bitmap, 4, 3)).toEqual([255, 0, 0, 255]);
	expect(pixel(bitmap, 13, 14)).toEqual([255, 0, 0, 255]);
	// The later frames move the box right.
	expect(pixel(bitmap, 14, 5)).toEqual([0, 0, 0, 0]);
	expect(pixel(bitmap, 3, 17)).toEqual([0, 0, 255, 128]);
});

test("grayscale images decode to equal channels", async () => {
	for (const name of ["png-gray.png", "jpeg-gray.jpg"]) {
		const bitmap = await decodeImage(getImageBytes(name));
		for (const [x, y] of QUADRANTS) {
			const [r, g, b, a] = pixel(bitmap, x, y);
			expect(r).toBe(g);
			expect(g).toBe(b);
			expect(a).toBe(255);
		}
		// White stays white and blue is the darkest of the four.
		expect(pixel(bitmap, 12, 12)[0]).toBeGreaterThan(250);
		expect(pixel(bitmap, 3, 12)[0]).toBeLessThan(pixel(bitmap, 3, 3)[0]);
	}
});

test("one-bit images decode to black and white", async () => {
	for (const name of ["png-mono.png", "bmp-1.bmp"]) {
		const bitmap = await decodeImage(getImageBytes(name));
		expect(pixel(bitmap, 3, 3)).toEqual([0, 0, 0, 255]);
		expect(pixel(bitmap, 12, 3)).toEqual([255, 255, 255, 255]);
		expect(pixel(bitmap, 3, 12)).toEqual([255, 255, 255, 255]);
		expect(pixel(bitmap, 12, 12)).toEqual([0, 0, 0, 255]);
	}
});

test("alpha comes through: an alpha channel, tRNS, and GIF and BMP transparency", async () => {
	const rgba = await decodeImage(getImageBytes("png-rgba.png"));
	const [r, g, b, a] = pixel(rgba, 3, 3);
	expect([r, g, b]).toEqual([255, 0, 0]);
	expect(Math.abs(a - 128)).toBeLessThanOrEqual(1);
	expect(pixel(rgba, 12, 12)).toEqual([255, 255, 255, 255]);

	for (const name of [
		"png-palette-alpha.png",
		"gif-transparent.gif",
		"bmp-32.bmp",
	]) {
		const bitmap = await decodeImage(getImageBytes(name));
		expect(pixel(bitmap, 3, 3)[3]).toBe(0);
		expect(pixel(bitmap, 12, 3)).toEqual([0, 255, 0, 255]);
	}
});

test("the format is sniffed from the bytes, not named", () => {
	expect(sniffImageType(getImageBytes("png-rgb.png"))).toBe("image/png");
	expect(sniffImageType(getImageBytes("jpeg-444.jpg"))).toBe("image/jpeg");
	expect(sniffImageType(getImageBytes("gif.gif"))).toBe("image/gif");
	expect(sniffImageType(getImageBytes("bmp-24.bmp"))).toBe("image/bmp");
	expect(sniffImageType(getImageBytes("webp-lossy.webp"))).toBe("image/webp");
	expect(sniffImageType(getImageBytes("webp-animated.webp"))).toBe(
		"image/webp",
	);
	expect(sniffImageType(new TextEncoder().encode("<svg></svg>"))).toBeNull();
});

test("an unknown format or damaged data rejects", async () => {
	let error: unknown = null;
	try {
		await decodeImage(new TextEncoder().encode("<svg></svg>"));
	} catch (caught) {
		error = caught;
	}
	expect(error).toBeInstanceOf(Error);

	const truncated = getImageBytes("png-rgb.png").subarray(0, 40);
	error = null;
	try {
		await decodeImage(truncated);
	} catch (caught) {
		error = caught;
	}
	expect(error).toBeInstanceOf(Error);
});

// An Exif APP1 segment holding only an orientation, after SOI.
function withOrientation(jpeg: Uint8Array, orientation: number): Uint8Array {
	const tiff = [
		0x49,
		0x49,
		0x2a,
		0,
		8,
		0,
		0,
		0,
		1,
		0,
		0x12,
		0x01,
		3,
		0,
		1,
		0,
		0,
		0,
		orientation,
		0,
		0,
		0,
		0,
		0,
		0,
		0,
	];
	const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
	const segment = [0xff, 0xe1, 0, body.length + 2, ...body];
	return Uint8Array.from([0xff, 0xd8, ...segment, ...jpeg.subarray(2)]);
}

test("a JPEG's Exif orientation turns the image, as browsers do by default", async () => {
	const source = getImageBytes("jpeg-444.jpg");
	// 6: rotate 90 degrees clockwise. Red moves from top left to top right.
	const turned = await decodeImage(withOrientation(source, 6));
	expect(pixel(turned, 12, 3)[0]).toBeGreaterThan(240);
	expect(pixel(turned, 12, 3)[1]).toBeLessThan(16);
	// Blue moves from bottom left to top left.
	expect(pixel(turned, 3, 3)[2]).toBeGreaterThan(240);
	// 3: half a turn. White moves to top left.
	const flipped = await decodeImage(withOrientation(source, 3));
	expect(pixel(flipped, 3, 3).slice(0, 3).every((c) => c > 240)).toBe(true);
	// 2: mirrored. Green moves to top left.
	const mirrored = await decodeImage(withOrientation(source, 2));
	expect(pixel(mirrored, 3, 3)[1]).toBeGreaterThan(240);
	expect(pixel(mirrored, 3, 3)[0]).toBeLessThan(16);
});

test("encodePNG writes a PNG the decoder reads back exactly", async () => {
	const bitmap: Bitmap = {
		width: 3,
		height: 2,
		data: new Uint8ClampedArray([
			255,
			0,
			0,
			255,
			0,
			255,
			0,
			128,
			0,
			0,
			255,
			0,
			10,
			20,
			30,
			40,
			50,
			60,
			70,
			80,
			90,
			100,
			110,
			120,
		]),
	};
	const png = encodePNG(bitmap);
	expect(sniffImageType(png)).toBe("image/png");
	const back = await decodeImage(png);
	expect(back.width).toBe(3);
	expect(back.height).toBe(2);
	expect(Array.from(back.data)).toEqual(Array.from(bitmap.data));
});

test("encodePNG splits data past one stored block", async () => {
	const width = 200;
	const height = 100;
	const data = new Uint8ClampedArray(width * height * 4);
	for (let i = 0; i < data.length; i++) {
		data[i] = (i * 7) & 0xff;
	}
	const back = await decodeImage(encodePNG({width, height, data}));
	expect(Array.from(back.data.subarray(0, 64))).toEqual(
		Array.from(data.subarray(0, 64)),
	);
	expect(back.data[data.length - 1]).toBe(data[data.length - 1]);
});

test("sampling averages the pixels a cell half covers, weighted by alpha", () => {
	// Two by two: red, transparent / blue, blue.
	const bitmap: Bitmap = {
		width: 2,
		height: 2,
		data: new Uint8ClampedArray([
			255,
			0,
			0,
			255,
			0,
			255,
			0,
			0,
			0,
			0,
			255,
			255,
			0,
			0,
			255,
			255,
		]),
	};
	// One column, one cell: the top half averages red with a transparent
	// pixel whose green must not bleed in.
	const out = sampleBitmap(bitmap, 1, 2);
	expect(Array.from(out.subarray(0, 4))).toEqual([255, 0, 0, 128]);
	expect(Array.from(out.subarray(4, 8))).toEqual([0, 0, 255, 255]);
	// Scaled up, each output pixel is the nearest source pixel.
	const up = sampleBitmap(bitmap, 4, 4);
	expect(Array.from(up.subarray(0, 4))).toEqual([255, 0, 0, 255]);
	expect(Array.from(up.subarray((3 * 4 + 3) * 4, (3 * 4 + 3) * 4 + 4)))
		.toEqual([0, 0, 255, 255]);
});

test("a Windows path is a file URL, not a URL with a drive-letter scheme", () => {
	expect(resolveImageURL("C:\\art\\cover.png", "about:blank")).toBe(
		"file:///C:/art/cover.png",
	);
});

test("a relative src resolves against the document's URL, and at about:blank to nothing", () => {
	expect(resolveImageURL("b.png", "https://example.com/a/")).toBe(
		"https://example.com/a/b.png",
	);
	expect(resolveImageURL("art/cover.png", "file:///home/me/")).toBe(
		"file:///home/me/art/cover.png",
	);
	expect(resolveImageURL("art/cover.png", "about:blank")).toBeNull();
});

// Images that ask for more than they are: a header's size, a stream
// that inflates past its image, more scans or components than an image
// has, or more bytes than an image file may have.

function patched(name: string, at: number, ...values: number[]): Uint8Array {
	const bytes = getImageBytes(name).slice();
	bytes.set(values, at);
	return bytes;
}

function findMarker(bytes: Uint8Array, marker: number): number {
	for (let i = 2; i < bytes.length - 1; i++) {
		if (bytes[i] === 0xff && bytes[i + 1] === marker) {
			return i;
		}
	}
	throw new Error(`no marker ${marker.toString(16)}`);
}

test("a size no image may have rejects before it is allocated", async () => {
	const big = [0x00, 0x01, 0x86, 0xa0];
	await expect(decodeImage(patched("png-rgb.png", 16, ...big, ...big)))
		.rejects.toThrow("more than an image may be");
	await expect(decodeImage(patched("png-rgb.png", 16, 0, 0, 0x9c, 0x40)))
		.rejects.toThrow("more than an image may be");
	const sof = findMarker(getImageBytes("jpeg-444.jpg"), 0xc0);
	await expect(
		decodeImage(patched("jpeg-444.jpg", sof + 5, 0xff, 0xff, 0xff, 0xff)),
	).rejects.toThrow("more than an image may be");
	await expect(decodeImage(patched("gif.gif", 6, 0xff, 0xff, 0xff, 0xff)))
		.rejects.toThrow("more than an image may be");
	await expect(
		decodeImage(
			patched("bmp-24.bmp", 18, 0xa0, 0x86, 0x01, 0x00, 0xa0, 0x86, 0x01, 0x00),
		),
	).rejects.toThrow("more than an image may be");
});

test("a WebP's size past what an image may be rejects before it is allocated", async () => {
	await expect(
		decodeImage(patched("webp-lossless.webp", 21, 0xff, 0xff, 0xff, 0x0f)),
	).rejects.toThrow("more than an image may be");
	await expect(
		decodeImage(patched("webp-lossy.webp", 26, 0xff, 0x3f, 0xff, 0x3f)),
	).rejects.toThrow("more than an image may be");
	await expect(
		decodeImage(patched("webp-animated.webp", 24, 0xff, 0xff, 0xff)),
	).rejects.toThrow("more than an image may be");
});

test("a truncated WebP rejects", async () => {
	for (const name of Object.keys(WEBP_REFERENCES)) {
		const bytes = getImageBytes(name);
		for (const length of [20, 30, bytes.length >> 1]) {
			await expect(decodeImage(bytes.subarray(0, length))).rejects.toThrow();
		}
	}
});

test("a BMP shorter than the pixels its header states rejects before it is allocated", async () => {
	const big = [0x00, 0x20, 0x00, 0x00];
	await expect(decodeImage(patched("bmp-24.bmp", 18, ...big, ...big)))
		.rejects.toThrow("ends before its pixels do");
});

test("a JPEG with more components, sampling or scans than an image has rejects", async () => {
	const sof = findMarker(getImageBytes("jpeg-444.jpg"), 0xc0);
	await expect(decodeImage(patched("jpeg-444.jpg", sof + 9, 5)))
		.rejects.toThrow("more than four components");
	await expect(decodeImage(patched("jpeg-444.jpg", sof + 11, 0x55)))
		.rejects.toThrow("past four");
	// The last scan again and again, ahead of the end marker.
	const bytes = getImageBytes("jpeg-progressive.jpg");
	let last = -1;
	for (let at = findMarker(bytes, 0xda); at !== -1;) {
		last = at;
		let next = -1;
		for (let i = at + 2; i < bytes.length - 1; i++) {
			if (bytes[i] === 0xff && bytes[i + 1] === 0xda) {
				next = i;
				break;
			}
		}
		at = next;
	}
	const end = bytes.length - 2;
	const scan = bytes.subarray(last, end);
	const many = new Uint8Array(last + scan.length * 501 + 2);
	many.set(bytes.subarray(0, last));
	for (let i = 0; i < 501; i++) {
		many.set(scan, last + i * scan.length);
	}
	many.set([0xff, 0xd9], many.length - 2);
	await expect(decodeImage(many)).rejects.toThrow("more than 500 scans");
});

test("a GIF frame's code size past 8 bits rejects", async () => {
	const bytes = getImageBytes("gif.gif");
	const descriptor = bytes.indexOf(0x2c, 13);
	const flags = bytes[descriptor + 9];
	const table = flags & 0x80 ? 3 * (1 << ((flags & 7) + 1)) : 0;
	await expect(decodeImage(patched("gif.gif", descriptor + 10 + table, 12)))
		.rejects.toThrow("code size");
});

test("PNG data that inflates past its image is read only as far as the image", async () => {
	// 16 by 16 gray, filter byte 0 and a ramp on each row, and then
	// megabytes of zeros the image has no room for.
	const raw = new Uint8Array(16 * 17 + (1 << 24));
	for (let y = 0; y < 16; y++) {
		for (let x = 0; x < 16; x++) {
			raw[y * 17 + 1 + x] = x * 16;
		}
	}
	const deflated = new Uint8Array(
		await new Response(
			new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate")),
		).arrayBuffer(),
	);
	const header = new Uint8Array(13);
	header.set([0, 0, 0, 16, 0, 0, 0, 16, 8, 0, 0, 0, 0]);
	const chunk = (type: string, data: Uint8Array) => {
		const out = new Uint8Array(12 + data.length);
		new DataView(out.buffer).setUint32(0, data.length);
		out.set([...type].map((c) => c.charCodeAt(0)), 4);
		out.set(data, 8);
		return out;
	};
	const parts = [
		new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", deflated),
		chunk("IEND", new Uint8Array(0)),
	];
	const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) {
		png.set(part, at);
		at += part.length;
	}
	const bitmap = await decodeImage(png);
	expect([bitmap.width, bitmap.height]).toEqual([16, 16]);
	expect(pixel(bitmap, 15, 15)).toEqual([240, 240, 240, 255]);
});

test("an image response past the byte limit is not read whole", async () => {
	const piece = new Uint8Array(1 << 20);
	const declared = new Response(piece, {
		headers: {"content-length": String(MAX_IMAGE_BYTES + 1)},
	});
	await expect(readImageResponse(declared)).rejects.toThrow("more than");
	let pulled = 0;
	const endless = new Response(
		new ReadableStream<Uint8Array>({
			pull(controller) {
				pulled++;
				controller.enqueue(piece);
			},
		}),
	);
	await expect(readImageResponse(endless)).rejects.toThrow("more than");
	expect(pulled).toBeLessThanOrEqual(MAX_IMAGE_BYTES / piece.length + 2);
	await expect(readImageResponse(new Response(null, {status: 404})))
		.rejects.toThrow("status 404");
});

// A worker from source text: it reports ready, then answers each
// request as `reply` says, or never.
function fakeWorker(reply: string): URL {
	const source =
		"const port = globalThis;" +
		"const answer = (data) => {" +
		reply +
		"};" +
		"addEventListener(\"message\", (e) => answer(e.data));" +
		"postMessage({type: \"termdom-image\", ready: true});";
	return new URL(`data:text/javascript,${encodeURIComponent(source)}`);
}

// These need the runtime's own Worker, which Node has only with
// --experimental-web-worker. Without one, images decode on this thread,
// which the tests after them cover.
const withWorker =
	typeof (globalThis as {Worker?: unknown}).Worker ===
		"function"
		? test
		: test.skip;

// A one-byte image stands for a slow or broken one in these workers.
const STAND_IN = new Uint8Array([0]);

// How each decode ended: its width, or its error.
function outcomes(decodes: Array<Promise<{width: number}>>): Promise<string[]> {
	return Promise.all(
		decodes.map((decode) =>
			decode.then((bitmap) =>
				`${bitmap.width} wide`, (error: Error) => error.message),
		),
	);
}

const ANSWER =
	"port.postMessage({type: data.type, id: data.id, width: 1, height: 1, data: new ArrayBuffer(4)})";

test("a Worker an app puts on globalThis does not run the decoder", async () => {
	const runtime = Object.getOwnPropertyDescriptor(globalThis, "Worker");
	let constructed = false;
	Object.defineProperty(globalThis, "Worker", {
		configurable: true,
		writable: true,
		value: class {
			constructor() {
				constructed = true;
				throw new Error("Only inline workers are supported");
			}
		},
	});
	try {
		setDecodeWorkerURL(fakeWorker(ANSWER));
		await sharedDecoder.decode(getImageBytes("png-rgb.png"));
		expect(constructed).toBe(false);
	} finally {
		setDecodeWorkerURL(null);
		if (runtime) {
			Object.defineProperty(globalThis, "Worker", runtime);
		} else {
			delete (globalThis as {Worker?: unknown}).Worker;
		}
	}
});

withWorker(
	"an image past its time fails alone, and the images behind it decode",
	async () => {
		try {
			setDecodeWorkerURL(
				fakeWorker(`if (data.bytes.byteLength !== 1) ${ANSWER};`),
			);
			expect(
				await outcomes([
					sharedDecoder.decode(STAND_IN),
					sharedDecoder.decode(getImageBytes("png-rgb.png")),
					sharedDecoder.decode(getImageBytes("png-rgb.png")),
				]),
			).toEqual([
				"The image took more than 10000 ms to decode",
				"1 wide",
				"1 wide",
			]);
		} finally {
			setDecodeWorkerURL(null);
		}
	},
);

withWorker(
	"a decode aborted while it waits is dropped, and the line moves on",
	async () => {
		try {
			setDecodeWorkerURL(
				fakeWorker(`if (data.bytes.byteLength !== 1) ${ANSWER};`),
			);
			const abort = new AbortController();
			const started = Date.now();
			let droppedAfter = -1;
			// The stand-in, ahead of it, holds the worker until its time is up.
			const stalled = sharedDecoder.decode(STAND_IN);
			const dropped = sharedDecoder.decode(
				getImageBytes("png-rgb.png"),
				abort.signal,
			)
				.finally(() => {
					droppedAfter = Date.now() - started;
				});
			const decodes = [
				stalled,
				dropped,
				sharedDecoder.decode(getImageBytes("png-rgb.png")),
			];
			abort.abort(new Error("The source changed"));
			expect(await outcomes(decodes)).toEqual([
				"The image took more than 10000 ms to decode",
				"The source changed",
				"1 wide",
			]);
			expect(droppedAfter).toBeLessThan(500);
			await expect(
				sharedDecoder.decode(getImageBytes("png-rgb.png"), abort.signal),
			).rejects.toThrow("The source changed");
		} finally {
			setDecodeWorkerURL(null);
		}
	},
);

withWorker(
	"a worker that fails on an image fails that image alone",
	async () => {
		try {
			setDecodeWorkerURL(
				fakeWorker(
					`if (data.bytes.byteLength === 1) throw new Error("broke"); ${ANSWER};`,
				),
			);
			const [before, broken, after] = await outcomes([
				sharedDecoder.decode(getImageBytes("png-rgb.png")),
				sharedDecoder.decode(STAND_IN),
				sharedDecoder.decode(getImageBytes("png-rgb.png")),
			]);
			expect([before, after]).toEqual(["1 wide", "1 wide"]);
			expect(broken).toContain("broke");
			setDecodeWorkerURL(
				fakeWorker(
					"port.postMessage({type: data.type, id: data.id, error: \"from the worker\"})",
				),
			);
			await expect(sharedDecoder.decode(getImageBytes("png-rgb.png")))
				.rejects.toThrow("from the worker");
		} finally {
			setDecodeWorkerURL(null);
		}
	},
);

withWorker(
	"the last TermDOM disposed ends the worker, and the decode it ran",
	async () => {
		try {
			setDecodeWorkerURL(fakeWorker(""));
			sharedDecoder.retain();
			const decode = sharedDecoder.decode(getImageBytes("png-rgb.png"));
			await new Promise((resolve) => setTimeout(resolve, 50));
			sharedDecoder.release();
			const outcome = await decode.then(() => "decoded", (error: Error) =>
				error.name);
			expect(outcome).toBe("AbortError");
		} finally {
			setDecodeWorkerURL(null);
		}
	},
);

// An app's worker that decodes as the real one does, on this thread, until
// it breaks.
class AppWorker {
	listeners: Map<string, Set<(event: any) => void>>;
	asked: string[];
	posts: number;
	state: "works" | "breaks" | "dead" | "closed";

	constructor(state: AppWorker["state"] = "works") {
		this.listeners = new Map([["message", new Set()], ["error", new Set()]]);
		this.asked = [];
		this.posts = 0;
		this.state = state;
	}

	addEventListener(type: string, listener: (event: any) => void): void {
		this.listeners.get(type)!.add(listener);
	}

	removeEventListener(type: string, listener: (event: any) => void): void {
		this.listeners.get(type)!.delete(listener);
	}

	tell(type: string, event: unknown): void {
		for (const listener of [...this.listeners.get(type)!]) {
			listener(event);
		}
	}

	postMessage(message: unknown): void {
		this.posts++;
		const {type, id, bytes} = message as {
			type: string;
			id?: string;
			bytes: ArrayBuffer;
		};
		if (this.state === "closed") {
			throw new Error("The channel is closed");
		}
		if (this.state === "dead") {
			return;
		}
		if (id === undefined) {
			queueMicrotask(() => this.tell("message", {data: {type, ready: true}}));
			return;
		}
		this.asked.push(id);
		if (this.state === "breaks") {
			this.state = "dead";
			queueMicrotask(() => this.tell("error", {error: new Error("broke")}));
			return;
		}
		decodeImageForPage(new Uint8Array(bytes)).then(
			({width, height, data}) =>
				this.tell("message", {
					data: {type, id, width, height, data: data.buffer},
				}),
			(error) => this.tell("message", {data: {type, id, error: error.message}}),
		);
	}

	heard(): number {
		return this.listeners.get("message")!.size +
			this.listeners.get("error")!.size;
	}
}

const PNG = getImageBytes("png-rgb.png");

test("the pages given a worker decode their images on it, in one line", async () => {
	const worker = new AppWorker();
	const src = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
	const doms = [0, 1].map(() =>
		new TermDOM({
			transport: new MockProcess({cols: 20, rows: 10}).transport,
			cellSize: {width: 8, height: 16},
			imageWorker: worker,
		}));
	try {
		// One listener for each event, however many pages share the worker.
		expect(worker.heard()).toBe(2);
		await nextFrame(doms[0]);
		expect(worker.posts).toBe(0);
		for (const {document} of doms) {
			document.body.innerHTML = `<img src="${src}">`;
		}
		await Promise.all(
			doms.map(async ({document}) => {
				const image = document.querySelector("img")!;
				await image.decode();
				expect(image.naturalWidth).toBe(16);
			}),
		);
		const blob = new Blob([PNG as BlobPart]);
		const bitmap = await (doms[0].window as any).createImageBitmap(blob);
		expect(bitmap.width).toBe(16);
		expect(worker.asked.length).toBe(3);
	} finally {
		await Promise.all(doms.map((dom) => dom.dispose()));
	}
	expect(worker.heard()).toBe(0);
});

test("a given worker's other messages are not decodes", async () => {
	const worker = new AppWorker("dead");
	const decoder = new ImageDecoder(worker);
	decoder.retain();
	const decode = decoder.decode(PNG);
	const {id} = decoder.running!;
	worker.tell("message", {data: "hello"});
	worker.tell("message", {data: null});
	worker.tell("message", {data: {id, width: 1, height: 1}});
	expect(decoder.running?.id).toBe(id);
	decoder.release();
	await expect(decode).rejects.toThrow("closed");
});

test("images decode on this thread when a given worker can't be used", async () => {
	const failed = new AppWorker("dead");
	const decoder = new ImageDecoder(failed);
	decoder.retain();
	// It fails to load before there is an image.
	failed.tell("error", {error: new Error("no such file")});
	expect((await decoder.decode(PNG)).width).toBe(16);

	const closed = new ImageDecoder(new AppWorker("closed"));
	closed.retain();
	expect(await outcomes([closed.decode(PNG), closed.decode(PNG)]))
		.toEqual(["16 wide", "16 wide"]);
});

test("a given worker that breaks on an image fails that image alone, and is used again once it answers", async () => {
	const worker = new AppWorker();
	const decoder = new ImageDecoder(worker);
	decoder.retain();
	await decoder.decode(PNG);
	worker.state = "breaks";
	expect(await outcomes([decoder.decode(PNG), decoder.decode(PNG)]))
		.toEqual(["broke", "16 wide"]);
	expect(worker.asked.length).toBe(2);
	worker.state = "works";
	worker.tell("message", {data: {type: "termdom-image", ready: true}});
	await decoder.decode(PNG);
	expect(worker.asked.length).toBe(3);
	decoder.release();
	expect(worker.heard()).toBe(0);
});

test("imageWorker takes nothing but a worker", () => {
	for (const imageWorker of [null, "worker.js", {postMessage() {}}]) {
		expect(() => new TermDOM({imageWorker: imageWorker as any}))
			.toThrow("imageWorker must be a web Worker");
	}
});

withWorker(
	"the published worker decodes for an app that starts it",
	async () => {
		const worker = new (globalThis as any).Worker(
			new URL("../src/image-worker.ts", import.meta.url),
			{type: "module"},
		);
		try {
			worker.postMessage("a message of the app's own");
			const decoder = new ImageDecoder(worker);
			decoder.retain();
			const [good, bad] = await outcomes([
				decoder.decode(PNG),
				decoder.decode(STAND_IN),
			]);
			expect(good).toBe("16 wide");
			expect(bad).not.toContain("wide");
			expect(decoder.workersWork).toBe(true);
			decoder.release();
		} finally {
			worker.terminate();
		}
	},
);

withWorker(
	"a given worker whose module throws leaves the program running",
	async () => {
		const worker = new (globalThis as any).Worker(
			new URL("data:text/javascript,throw new Error(\"no\")"),
			{type: "module"},
		);
		const decoder = new ImageDecoder(worker);
		decoder.retain();
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect((await decoder.decode(PNG)).width).toBe(16);
		decoder.release();
		worker.terminate();
	},
);

// The second worker is the built one as a bundler inlines it into a
// single file: a data: URL whose import of a shared chunk resolves to
// nothing.
for (const source of [
	"throw new Error(\"no\");",
	"import \"./_chunks/chunk.js\"; postMessage({type: \"termdom-image\", ready: true});",
]) {
	test(`where no worker starts, every image decodes on this thread: ${source}`, async () => {
		try {
			setDecodeWorkerURL(
				new URL(`data:text/javascript,${encodeURIComponent(source)}`),
			);
			const bitmaps = await Promise.all(
				[0, 1, 2].map(() =>
					sharedDecoder.decode(getImageBytes("png-rgb.png"))),
			);
			expect(bitmaps.map((bitmap) => [bitmap.width, bitmap.height]))
				.toEqual([[16, 16], [16, 16], [16, 16]]);
		} finally {
			setDecodeWorkerURL(null);
		}
	});
}

test("a decode on this thread stops past its time", async () => {
	const width = 1500;
	const data = new Uint8ClampedArray(width * width * 4);
	for (let i = 0; i < data.length; i++) {
		data[i] = (i * 2654435761) >>> 24;
	}
	const png = encodePNG({width, height: width, data});
	await expect(decodeImageForPage(png, Date.now())).rejects.toThrow("too long");
	const bitmap = await sharedDecoder.decode(png);
	expect(bitmap.naturalWidth ?? bitmap.width).toBe(width);
});

test("an image past MAX_KEPT_PIXELS is kept averaged down, with its natural size", () => {
	const width = 2000;
	const height = 1000;
	const data = new Uint8ClampedArray(width * height * 4);
	for (let i = 0; i < width * height; i++) {
		data.set(i % width < 1000 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);
	}
	const kept = keepAtMost({width, height, data});
	expect(kept.width * kept.height).toBeLessThanOrEqual(MAX_KEPT_PIXELS);
	expect([kept.naturalWidth, kept.naturalHeight]).toEqual([2000, 1000]);
	expect(kept.width / kept.height).toBeCloseTo(2, 1);
	expect(pixel(kept, 0, 0)).toEqual([255, 0, 0, 255]);
	expect(pixel(kept, kept.width - 1, 0)).toEqual([0, 0, 255, 255]);
	const small = {width: 10, height: 10, data: new Uint8ClampedArray(400)};
	expect(keepAtMost(small)).toBe(small);
});

test("a GIF whose codes name entries the table does not hold yet ends", async () => {
	// Codes 7, 6, 7, 6 after a code size of 2: each names an entry made
	// from the other.
	const bytes = Uint8Array.from("4749463839610a000a00800000000000ffffff2c000000000a000a00000202f70d003b"
		.match(/../g)!, (byte) => parseInt(byte, 16));
	const bitmap = await decodeImage(bytes);
	expect([bitmap.width, bitmap.height]).toEqual([10, 10]);
});

test("an image without its full pixels draws at its natural size from those kept", () => {
	const spread = getFullBitmap({
		width: 2,
		height: 2,
		data: new Uint8ClampedArray(16).fill(200),
		naturalWidth: 5,
		naturalHeight: 5,
	});
	expect([
		spread.width,
		spread.height,
		spread.data.length,
	]).toEqual([5, 5, 100]);
	expect(spread.data[0]).toBe(200);
});

test("past the bytes of full pixels images may hold, the images decoded longest ago let theirs go", () => {
	const side = 2048;
	const count = MAX_FULL_BYTES / (side * side * 4) + 2;
	const decode = (lasting: boolean) =>
		Array.from(
			{length: count},
			() =>
				keepFull(
					keepWithinBudget(
						keepAtMost({
							width: side,
							height: side,
							data: new Uint8ClampedArray(side * side * 4),
						}),
						new Uint8Array(1),
						() => {},
						sharedDecoder,
						lasting,
					),
				),
		);
	const shown = decode(false);
	expect(shown.map((bitmap) => bitmap.full !== undefined))
		.toEqual([...Array(count - 1).fill(false), true]);
	expect(getFullBitmap(shown[0]).width).toBe(side);
	// Those for a canvas keep theirs until all hold four times as much.
	const drawn = decode(true);
	expect(drawn.every((bitmap) => bitmap.full !== undefined)).toBe(true);
});

test("an image without its full pixels is drawn from those kept, never rebuilt at its natural size", () => {
	const kept: Bitmap = {
		width: 2,
		height: 2,
		data: new Uint8ClampedArray(16).fill(200),
		naturalWidth: 8192,
		naturalHeight: 8192,
	};
	expect(getSampleSource(kept)).toBe(kept);
	const full = new Uint8ClampedArray(4 * 4 * 4);
	const holding: Bitmap = {...kept, naturalWidth: 4, naturalHeight: 4, full};
	expect(getSampleSource(holding).data).toBe(full);
	expect(sampleBitmap(kept, 3, 3)[0]).toBe(200);
});

// Crafted WebP files that once cost seconds or gigabytes.
test("an animation frame holding another canvas or frame is refused at once", async () => {
	let inner = chunk("VP8L", vp8l(1, 1));
	for (let depth = 0; depth < 60; depth++) {
		inner = anmf([...vp8x(8192, 8192), ...inner], 1, 1);
	}
	const file = riff([...vp8x(8192, 8192), ...inner]);
	const started = performance.now();
	await expect(decodeImage(file)).rejects.toThrow("a frame may not");
	expect(performance.now() - started).toBeLessThan(1000);
});

test("an animation's first frame decodes inside its canvas, and one outside it is refused", async () => {
	const frame = await decodeImage(
		riff([...vp8x(4, 4), ...anmf(chunk("VP8L", vp8l(2, 2)), 2, 2, 2, 2)]),
	);
	expect([frame.width, frame.height]).toEqual([4, 4]);
	await expect(
		decodeImage(
			riff([...vp8x(4, 4), ...anmf(chunk("VP8L", vp8l(2, 2)), 2, 2, 4, 0)]),
		),
	).rejects.toThrow("outside its canvas");
	await expect(
		decodeImage(
			riff([...vp8x(4, 4), ...anmf(chunk("VP8L", vp8l(1, 1)), 2, 2)]),
		),
	).rejects.toThrow("not the size it states");
});

// A one-pixel group image naming the last of many groups: every group's
// codes are read, but only the named one keeps its tables.
function manyGroups(groups: number): Uint8Array {
	return riff(
		chunk(
			"VP8L",
			vp8l(1, 1, (bits) => {
				bits.write(0, 1);
				bits.write(1, 1);
				bits.write(11, 4);
				bits.write(1, 1);
				bits.write(7, 3);
				bits.write(0, 1);
				const last = groups - 1;
				for (const symbol of [last & 255, last >> 8, 0, 0, 0]) {
					simpleCode(bits, symbol);
				}
				for (let i = 0; i < groups; i++) {
					flatCode(bits, 11, 2048);
					flatCode(bits, 8);
					flatCode(bits, 8);
					flatCode(bits, 8);
					flatCode(bits, 5, 32);
				}
				bits.write(0, 64);
			}),
		),
	);
}

test("thousands of meta prefix groups decode, and give the event loop turns, so a deadline stops them", async () => {
	const file = manyGroups(4096);
	const bitmap = await decodeImage(file);
	expect([bitmap.width, bitmap.height]).toEqual([1, 1]);
	await expect(decodeImage(manyGroups(16384), Date.now() - 1))
		.rejects.toThrow("took too long");
});

test("a large image's transforms give the event loop turns, so a deadline stops them", async () => {
	const zeroImage = (bits: BitWriter) => {
		bits.write(0, 1);
		for (const symbol of [0, 0, 0, 255, 0]) {
			simpleCode(bits, symbol);
		}
	};
	const file = riff(
		chunk(
			"VP8L",
			vp8l(4096, 4096, (bits) => {
				bits.write(1, 1);
				bits.write(0, 2);
				bits.write(0, 3);
				zeroImage(bits);
				bits.write(1, 1);
				bits.write(1, 2);
				bits.write(0, 3);
				zeroImage(bits);
				bits.write(1, 1);
				bits.write(2, 2);
				bits.write(0, 1);
				bits.write(0, 1);
				bits.write(0, 1);
				for (const symbol of [0, 0, 0, 255, 0]) {
					simpleCode(bits, symbol);
				}
			}),
		),
	);
	await expect(decodeImage(file, Date.now() - 1)).rejects.toThrow(
		"took too long",
	);
});

// A page of many images, each decoded large from a tiny file, kept them
// all at full kept size. Past the budget the oldest are kept smaller and
// still draw at their natural size.
test("past the bytes images may keep, the oldest are kept smaller and keep their natural size", () => {
	const side = 512;
	const image = (): Bitmap => ({
		width: side,
		height: side,
		data: new Uint8ClampedArray(side * side * 4).fill(120),
	});
	try {
		// Room for three whole and one halved on each side.
		setKeptBudget(side * side * 4 * 3 + (side / 2) * (side / 2) * 4);
		const kept = Array.from({length: 4}, () => keepWithinBudget(image()));
		expect(kept[0].width).toBe(side / 2);
		expect([kept[0].naturalWidth, kept[0].naturalHeight]).toEqual([side, side]);
		expect(kept[0].data.length).toBe((side / 2) * (side / 2) * 4);
		expect(kept[0].data[0]).toBe(120);
		expect(kept.slice(1).map((bitmap) => bitmap.width)).toEqual([
			side,
			side,
			side,
		]);
		// The image drawn longest ago goes first, not the one loaded first.
		setKeptBudget(side * side * 4 * 3);
		const drawn = Array.from({length: 3}, () => keepWithinBudget(image()));
		noteDrawn(drawn[0], side, side);
		keepWithinBudget(image());
		expect(drawn[0].width).toBe(side);
		expect(drawn[1].width).toBeLessThan(side);
		// However far past, no image is kept below 64 pixels a side, and the
		// newest is kept whole.
		setKeptBudget(1);
		const many = Array.from({length: 5}, () => keepWithinBudget(image()));
		expect(many.slice(0, 4).map((bitmap) => bitmap.width)).toEqual([
			64,
			64,
			64,
			64,
		]);
		expect(many[4].width).toBe(side);
		expect(getFullBitmap(many[0]).width).toBe(side);
	} finally {
		setKeptBudget();
	}
});

test("halving an image gives the average of each four pixels", () => {
	for (const alpha of [255, 90]) {
		const data = Uint8ClampedArray.from(
			{length: 8 * 6 * 4},
			(_, i) => i % 4 === 3 ? alpha : (i * 97) % 256,
		);
		const bitmap = {width: 8, height: 6, data};
		const halved = halveBitmap(bitmap);
		const averaged = sampleBitmap(bitmap, 4, 3);
		expect(halved.length).toBe(averaged.length);
		for (const [i, value] of averaged.entries()) {
			expect(Math.abs(halved[i] - value)).toBeLessThanOrEqual(1);
		}
	}
});

test("a flex container scrolls across to all of an image", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<div style=\"display: flex; overflow: auto; width: 10ch\">" +
		"<img alt=\"pic\" width=\"30\" height=\"2\" style=\"flex: none\"></div>";
	const container = document.querySelector("div")!;
	const image = document.querySelector("img")!;
	await nextFrame(dom);
	expect(container.scrollWidth).toBe(30);
	image.alt = "";
	await nextFrame(dom);
	expect(container.scrollWidth).toBe(30);
	container.scrollLeft = 50;
	expect(container.scrollLeft).toBe(20);
	dom.dispose();
});
