/**
 * Images and canvases a page removes are freed.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {encodePNG} from "../src/internal/imagecodecs.ts";
import {collect, grownOver, MB, settle, WARM_UP} from "./memory-utils.js";
import {MockProcess, nextFrame} from "./test-utils.js";

// Pixels sit in array buffers, which the heap does not count.
async function heldMemory(): Promise<number> {
	let lowest = Infinity;
	for (let i = 0; i < 3; i++) {
		await settle();
		const usage = process.memoryUsage();
		lowest = Math.min(lowest, usage.heapUsed + (usage.external ?? 0));
	}
	return lowest;
}

// A 256 by 256 image is 256 KB decoded, so a page that held its images
// after they went would hold some 100 MB here.
const IMAGE = (() => {
	const bytes = encodePNG({
		width: 256,
		height: 256,
		data: new Uint8ClampedArray(256 * 256 * 4).fill(200),
	});
	let binary = "";
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return `data:image/png;base64,${btoa(binary)}`;
})();

async function showImages(dom: TermDOM, round: number): Promise<void> {
	const host = dom.document.createElement("div");
	host.innerHTML =
		`<img src="${IMAGE}">`.repeat(4) +
		"<canvas width=256 height=256></canvas>".repeat(2);
	dom.document.body.append(host);
	for (const canvas of host.querySelectorAll("canvas")) {
		const context = canvas.getContext("2d")!;
		context.fillStyle = `#${(round * 997 % 0xffffff).toString(16).padStart(6, "0")}`;
		context.fillRect(0, 0, 256, 256);
	}
	// Every other round, the images go before they load.
	if (round % 2 === 0) {
		const images = [...host.querySelectorAll("img")];
		while (!images.every((image) => image.complete)) {
			await new Promise((resolve) => setTimeout(resolve, 1));
		}
	}
	await nextFrame(dom);
	host.remove();
	await nextFrame(dom);
}

(collect === null ? test.skip : test)(
	"showing and removing images and canvases does not grow memory",
	async () => {
		const dom = new TermDOM({
			transport: new MockProcess({cols: 100, rows: 40}).transport,
			csp: "img-src data: https:",
		});
		let round = 0;
		const churn = () => showImages(dom, round++);
		while (round < WARM_UP) {
			await churn();
		}
		const grown = await grownOver(heldMemory, churn);
		dom.dispose();
		expect(grown).toBeLessThan(MB);
	},
);

const SMALL_FILE = (() => {
	const bytes = new Uint8Array(54 + 32 * 32 * 3);
	const view = new DataView(bytes.buffer);
	bytes.set([0x42, 0x4d]);
	view.setUint32(2, bytes.length, true);
	view.setUint32(10, 54, true);
	view.setUint32(14, 40, true);
	view.setInt32(18, 32, true);
	view.setInt32(22, 32, true);
	view.setUint16(26, 1, true);
	view.setUint16(28, 24, true);
	return `data:image/bmp;base64,${btoa(String.fromCharCode(...bytes))}`;
})();

// Caches every document shares must not hold one that is gone.
for (const [name, html] of [
	// Its file is smaller than its pixels, so it is kept to decode again.
	["an image", `<img src="${SMALL_FILE}">`],
	[
		"a pseudo-element rule",
		"<style>p::before { content: 'x' }</style><p>x</p>",
	],
]) {
	(collect ? test : test.skip)(
		`a disposed document with ${name} is freed`,
		async () => {
			const documents: Array<WeakRef<Document>> = [];
			for (let index = 0; index < 6; index++) {
				documents.push(await showAndDispose(html));
			}
			for (let turn = 0; turn < 10; turn++) {
				await settle();
			}
			const held = documents.filter((ref) => ref.deref() !== undefined);
			// The last one can still be on the stack or in a cache of one.
			expect(held.length).toBeLessThanOrEqual(2);
		},
	);
}

async function showAndDispose(html: string): Promise<WeakRef<Document>> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 10}).transport,
		html,
	});
	await Promise.all(Array.from(dom.document.images, (image) => image.decode()));
	await nextFrame(dom);
	await dom.dispose();
	// eslint-disable-next-line no-restricted-globals
	return new WeakRef(dom.document);
}
