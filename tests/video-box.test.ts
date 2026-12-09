/**
 * A <video> is a replaced element (HTML §15.4.1). No media is decoded, so
 * its box is its width and height attributes, mapped to the dimension
 * properties, or HTML's default object size of 300 by 150 CSS pixels,
 * and nothing is drawn in it. An <audio> without controls generates no
 * box.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

async function mount(
	html: string,
): Promise<{dom: TermDOM; terminal: MockProcess}> {
	const terminal = new MockProcess({cols: 60, rows: 20});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
		html,
	});
	dom.attach();
	await nextFrame(dom);
	return {dom, terminal};
}

function rect(dom: TermDOM, id: string): string {
	const {x, y, width, height} =
		dom.document.getElementById(id)!.getBoundingClientRect();
	return `${x},${y} ${width}x${height}`;
}

test("a video is as large as its width and height attributes", async () => {
	const {dom} = await mount(
		"<video id=v width=160 height=64><source src=a.webm>fallback</video>",
	);
	expect(rect(dom, "v")).toBe("0,0 160x64");
	expect(dom.window.getComputedStyle(dom.document.getElementById("v")!).display)
		.toBe("inline");
	await dom.dispose();
});

test("a video with no size is 300 by 150 CSS pixels", async () => {
	const {dom} = await mount("<video id=v></video>");
	expect(rect(dom, "v")).toBe("0,0 304x144");
	await dom.dispose();
});

test("a video's CSS size wins over its attributes", async () => {
	const {dom} = await mount(
		"<video id=v width=160 height=64 style=\"width:80px;height:32px\"></video>",
	);
	expect(rect(dom, "v")).toBe("0,0 80x32");
	await dom.dispose();
});

test("a video sits on a line beside text", async () => {
	const {dom, terminal} =
		await mount("<p>ab<video id=v width=32 height=16></video>cd</p>");
	expect(rect(dom, "v")).toBe("16,0 32x16");
	expect(terminal.getScreenContents().split("\n")[0].trimEnd())
		.toBe("ab    cd");
	await dom.dispose();
});

test("a table figure is as wide as the video in it, and its caption wraps to that width", async () => {
	const {dom, terminal} = await mount(
		"<style>figure { display: table; margin: 0; }" +
			" figcaption { display: table-caption; caption-side: bottom; }</style>" +
			"<figure id=f><span><video id=v width=160 height=64></video></span>" +
			"<figcaption id=c>A cat uses problem-solving skills to open a door.</figcaption></figure>",
	);
	expect(rect(dom, "v")).toBe("0,0 160x64");
	expect(rect(dom, "c")).toBe("0,64 160x48");
	expect(rect(dom, "f")).toBe("0,0 160x112");
	const lines = terminal.getScreenContents().split("\n")
		.map((line) => line.trimEnd());
	expect(lines.slice(4, 7)).toEqual([
		"A cat uses problem-",
		"solving skills to",
		"open a door.",
	]);
	await dom.dispose();
});

test("an audio without controls generates no box, and one with controls keeps its display", async () => {
	const {dom} = await mount(
		"<audio id=a src=a.ogg></audio><audio id=b controls src=b.ogg></audio>",
	);
	const style = (id: string) =>
		dom.window.getComputedStyle(dom.document.getElementById(id)!).display;
	expect(style("a")).toBe("none");
	expect(style("b")).toBe("inline");
	await dom.dispose();
});

test("a video whose height is auto takes the ratio its attributes give", async () => {
	const {dom} = await mount(
		"<video id=v width=64 height=128 style=\"height:auto\"></video>" +
			"<video id=w width=64 style=\"height:auto\"></video>",
	);
	expect(rect(dom, "v")).toBe("0,0 64x128");
	expect(rect(dom, "w").split(" ")[1]).toBe("64x32");
	await dom.dispose();
});

test("a video's and an iframe's width and height follow box-sizing", async () => {
	const edges = "padding: 16px 8px; border: 16px solid";
	const {dom} = await mount(
		`<video id=a width=64 height=32 style="${edges}; box-sizing: content-box"></video><br>` +
		`<video id=b width=64 height=32 style="${edges}; box-sizing: content-box; height: auto"></video><br>` +
		`<video id=c width=160 height=96 style="${edges}; box-sizing: border-box"></video><br>` +
		`<iframe id=d style="${edges}; width: 64px; height: 32px; box-sizing: content-box"></iframe><br>` +
		`<iframe id=e style="${edges}; width: 160px; height: 96px; box-sizing: border-box"></iframe>`,
	);
	const size = (id: string) => rect(dom, id).split(" ")[1];
	expect(["a", "b", "c", "d", "e"].map(size))
		.toEqual(["112x96", "112x96", "160x96", "112x96", "160x96"]);
	await dom.dispose();
});
