/**
 * A frame repaints only the rows that changed, and every way a page can
 * change has to name its rows. Each test makes one change after a first
 * frame and holds the result to two oracles: the partial-frame check,
 * which paints the frame whole beside it, and the terminal itself, whose
 * screen must not change when the page is then repainted from scratch.
 * The tests also ask whether a frame painted only some rows, so a change
 * that repaints whole cannot pass for one that repaints rows.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {takeDamageBands} from "../src/internal/layout.ts";
import {_} from "../src/internal/slots.ts";
import {MockProcess, nextFrame, takePartialFrame} from "./test-utils.ts";

async function repaint(
	html: string,
	change: (document: any, window: any) => void | Promise<void>,
	{head = "", cols = 40, rows = 12} = {},
): Promise<{partial: boolean; terminal: MockProcess; dom: TermDOM}> {
	const terminal = new MockProcess({cols, rows});
	const dom = new TermDOM({transport: terminal.transport});
	if (head) {
		dom.document.head.innerHTML = head;
	}
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	await nextFrame(dom);
	takePartialFrame(dom);
	await change(dom.document, dom.window);
	await nextFrame(dom);
	const partial = takePartialFrame(dom);

	const shown = terminal.getScreenContents();
	const slots = _(dom as any) as any;
	slots.framebuffer.repaintAll();
	slots.framebuffer.invalidate();
	await nextFrame(dom);
	expect(shown).toBe(terminal.getScreenContents());
	return {partial, terminal, dom};
}

const lines = (count: number, prefix = "line") =>
	Array.from({length: count}, (_, i) => `<p>${prefix} ${i}</p>`).join("");

test("a z-index swap repaints the boxes it reorders", async () => {
	const {partial, dom} = await repaint(
		lines(3) +
			"<div id=a style=\"position: absolute; top: 5px; left: 2px; " +
			"z-index: 1; background: red\">aaaa</div>" +
			"<div id=b style=\"position: absolute; top: 5px; left: 4px; " +
			"z-index: 2; background: blue\">bbbb</div>",
		(document) => {
			document.getElementById("a").style.zIndex = "3";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("visibility hides a word in place", async () => {
	const {partial, dom} = await repaint(
		lines(4) + "<p>keep <span id=s>this</span> word</p>",
		(document) => {
			document.getElementById("s").style.visibility = "hidden";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("an outline drawn outside its box repaints the rows it reaches", async () => {
	const {partial, dom} = await repaint(
		lines(3) + "<div id=d style=\"margin: 2px 4px\">boxed</div>" + lines(3),
		(document) => {
			const d = document.getElementById("d");
			d.style.outline = "1px solid";
			d.style.outlineOffset = "1px";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("an inherited color reaches every descendant's rows", async () => {
	const {partial, dom} = await repaint(
		lines(2) + "<div id=d><p>one <b>two</b></p><p>three</p></div>",
		(document) => {
			document.getElementById("d").style.color = "rgb(0, 128, 0)";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("a custom property on the root recolors text deep below it", async () => {
	const {dom} = await repaint(
		lines(2) + "<div><p><span class=c>deep</span></p></div>",
		(document) => {
			document.documentElement.style.setProperty("--c", "rgb(255, 0, 0)");
		},
		{
			head: "<style>:root { --c: rgb(0, 0, 255) } .c { color: var(--c) }</style>",
		},
	);
	dom.dispose();
});

test("an ordered list renumbers below an item taken out", async () => {
	const {dom} = await repaint(
		"<ol>" +
		Array.from({length: 5}, (_, i) => `<li id=i${i}>item</li>`).join("") +
		"</ol>",
		(document) => {
			document.getElementById("i1").remove();
		},
	);
	dom.dispose();
});

test("an ordered list renumbers when its start changes", async () => {
	const {dom} = await repaint(
		"<ol id=o><li>a</li><li>b</li><li>c</li></ol>",
		(document) => {
			document.getElementById("o").setAttribute("start", "7");
		},
	);
	dom.dispose();
});

test("generated content follows the attribute it reads", async () => {
	const {dom} = await repaint(
		lines(2) + "<p id=p data-n=\"1\">count</p>",
		(document) => {
			document.getElementById("p").setAttribute("data-n", "2");
		},
		{head: "<style>#p::before { content: attr(data-n) \" \" }</style>"},
	);
	dom.dispose();
});

test("text edited to the same length repaints its row", async () => {
	const {partial, dom} = await repaint(
		lines(3) + "<p id=p>abcdef</p>" + lines(3),
		(document) => {
			document.getElementById("p").firstChild.data = "uvwxyz";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("an input's value set by property repaints the field", async () => {
	const {dom} = await repaint(
		lines(2) + "<input id=i value=old>",
		(document) => {
			document.getElementById("i").value = "new value";
		},
	);
	dom.dispose();
});

test("the last child leaving a box of fixed height clears its rows", async () => {
	const {partial, dom} = await repaint(
		"<div style=\"height: 6px\"><p>first</p><p id=last>last</p></div>" +
			lines(2),
		(document) => {
			document.getElementById("last").remove();
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("a plain box hidden with display: none clears its text", async () => {
	const {partial, dom} = await repaint(
		lines(2) + "<div id=d><p>gone</p><p>soon</p></div>" + lines(2),
		(document) => {
			document.getElementById("d").style.display = "none";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("a border removed beside another unjoins their corners", async () => {
	const {partial, dom} = await repaint(
		lines(2) +
			"<div style=\"display: flex\"><div id=a style=\"border: 1px solid\">" +
			"a</div><div style=\"border: 1px solid\">b</div></div>" +
		lines(2),
		(document) => {
			document.getElementById("a").style.border = "none";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("a selection made from script highlights, then collapses", async () => {
	const {dom} = await repaint(
		lines(2) + "<p id=p>select these words</p>" + lines(2),
		async (document, window) => {
			const range = document.createRange();
			range.setStart(document.getElementById("p").firstChild, 7);
			range.setEnd(document.getElementById("p").firstChild, 12);
			window.getSelection().addRange(range);
		},
	);
	dom.dispose();
});

test("a highlight registered and removed repaints its text", async () => {
	const {dom} = await repaint(
		lines(2) + "<p id=p>highlight me</p>",
		(document, window) => {
			const range = document.createRange();
			range.selectNodeContents(document.getElementById("p"));
			window.CSS.highlights.set("mark", new window.Highlight(range));
		},
		{head: "<style>::highlight(mark) { background-color: yellow }</style>"},
	);
	dom.dispose();
});

test("a canvas drawn on repaints its cells", async () => {
	const {dom} = await repaint(
		lines(2) + "<canvas id=c width=80 height=48></canvas>",
		(document) => {
			const ctx = document.getElementById("c").getContext("2d");
			ctx.fillStyle = "red";
			ctx.fillRect(0, 0, 40, 24);
		},
	);
	dom.dispose();
});

test("a table cell's background repaints the cell", async () => {
	const {partial, dom} = await repaint(
		lines(2) + "<table><tr><td id=c>a</td><td>b</td></tr></table>",
		(document) => {
			document.getElementById("c").style.background = "blue";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("an inline-block's text changes inside its line", async () => {
	const {partial, dom} = await repaint(
		lines(2) +
		"<p>before <span id=s style=\"display: inline-block; " +
			"border: 1px solid\">box</span> after</p>",
		(document) => {
			document.getElementById("s").firstChild.data = "bix";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("text-align moves a block's lines without moving the block", async () => {
	const {partial, dom} = await repaint(
		lines(2) + "<p id=p>centered later</p>" + lines(2),
		(document) => {
			document.getElementById("p").style.textAlign = "center";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("a class that bolds a word repaints its row", async () => {
	const {partial, dom} = await repaint(
		lines(3) + "<p>one <span id=s>two</span> three</p>",
		(document) => {
			document.getElementById("s").className = "b";
		},
		{head: "<style>.b { font-weight: bold }</style>"},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("a fixed bar changes while the document is scrolled", async () => {
	const {dom} = await repaint(
		"<div id=bar style=\"position: fixed; top: 0; left: 0; " +
			"background: navy\">bar one</div>" +
		lines(40),
		async (document, window) => {
			window.scrollTo(0, 10);
			await nextFrame({window, document});
			document.getElementById("bar").firstChild.data = "bar two";
		},
	);
	dom.dispose();
});

test("a sticky header in a scrolled box keeps its place", async () => {
	const {dom} = await repaint(
		"<div id=s style=\"height: 6px; overflow: auto\">" +
			"<div style=\"position: sticky; top: 0; background: navy\">head</div>" +
			lines(20) +
		"</div>",
		(document) => {
			document.getElementById("s").scrollTop = 4;
		},
	);
	dom.dispose();
});

test("a transition repaints each of its frames", async () => {
	const {dom} = await repaint(
		lines(2) +
		"<p id=p style=\"transition: color 50ms linear; " +
			"color: rgb(0, 0, 0)\">fading</p>",
		async (document, window) => {
			document.getElementById("p").style.color = "rgb(255, 255, 255)";
			for (let i = 0; i < 4; i++) {
				await nextFrame({window, document});
			}
		},
	);
	dom.dispose();
});

test("a counter set on one element renumbers the ones after it", async () => {
	const {dom} = await repaint(
		"<div id=a class=n>a</div><div class=n>b</div><div class=n>c</div>",
		(document) => {
			document.getElementById("a").style.counterIncrement = "n 5";
		},
		{
			head:
				"<style>body { counter-reset: n } .n { counter-increment: n } " +
				".n::before { content: counter(n) \" \" }</style>",
		},
	);
	dom.dispose();
});

test("a sticky header moves when the box it sticks in shrinks", async () => {
	const {partial, dom} = await repaint(
		"<div style=\"display: flex; flex-direction: column; height: 20px; " +
			"gap: 3px\"><div style=\"flex: 1\"><div style=\"position: sticky; " +
			"top: 0; background: navy\">head</div></div><div id=q>q</div></div>" +
			"<div style=\"height: 40px\"></div>",
		async (document, window) => {
			window.scrollTo(0, 6);
			await nextFrame({window, document});
			document.getElementById("q").innerHTML = "q<br>".repeat(12);
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("a box that stops painting as it moves clears its old rows", async () => {
	const {partial, dom} = await repaint(
		lines(6) +
			"<div id=bar class=tall style=\"position: fixed; bottom: 0; " +
			"left: 0\">bar</div>",
		(document) => {
			document.getElementById("bar").classList.remove("tall");
		},
		{head: "<style>.tall { top: 0; background: navy }</style>"},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("an outlined box with no height paints no row", async () => {
	const {partial, dom} = await repaint(
		"<div>one</div><div id=p>text</div><div>between</div>" +
			"<div style=\"outline: 1px solid\"></div><div>after</div>",
		(document) => {
			document.getElementById("p").textContent = "changed";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("a change in what overflows an inline-block repaints its rows", async () => {
	const {partial, dom} = await repaint(
		lines(6) +
		"<span style=\"display: inline-block\">" +
			"<div style=\"height: 1px\"><div>first</div><div>second</div>" +
			"<div id=c>third</div></div></span>" +
		lines(3, "after"),
		(document) => {
			document.getElementById("c").textContent = "changed";
		},
	);
	expect(partial).toBe(true);
	dom.dispose();
});

test("a text that goes back to what a whole frame painted over repaints", async () => {
	const terminal = new MockProcess({cols: 30, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML =
		"<style>.row { white-space: pre; height: 1lh; overflow: hidden; }</style>";
	dom.document.body.innerHTML = Array.from(
		{length: 4},
		(_, i) => `<div class=row>row ${i}</div>`,
	).join("");
	const text = dom.document.querySelectorAll(".row")[3].firstChild as any;
	await nextFrame(dom);
	await nextFrame(dom);
	text.data = "";
	await nextFrame(dom);
	text.data = "shown";
	(_(dom as any) as any).layout.invalidateFrame();
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("shown");
	text.data = "";
	await nextFrame(dom);
	expect(takePartialFrame(dom)).toBe(true);
	expect(terminal.getScreenContents()).not.toContain("shown");
	dom.dispose();
});

test("a body whose pseudo-element styles were read fills the canvas with a background it is given", async () => {
	const terminal = new MockProcess({cols: 20, rows: 5});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML =
		"<style>.on { background-color: rgb(0, 128, 0) }</style>";
	document.body.innerHTML = "text";
	await nextFrame(dom);
	void dom.window.getComputedStyle(document.body, "::before").content;
	document.body.className = "on";
	await nextFrame(dom);
	const filled = terminal.getStaticANSI().match(/48;2;0;128;0/g) ?? [];
	expect(filled.length).toBe(5);
	dom.dispose();
});

// An outline is drawn on its box's edge rows, and stays put while the
// box's content scrolls under it. A focused scroll box rings itself once
// a key makes its focus visible, so whether the ring was there for the
// scroll that key made decided whether a frame dropped it.
test("a scroll box with an outline repaints the rows its ring is on as it scrolls", async () => {
	for (const style of ["outline: 1px solid red", "outline: 1px dashed"]) {
		const terminal = new MockProcess({cols: 20, rows: 10});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.innerHTML =
			`<div id="box" style="height: 4px; overflow: auto; ${style}">` +
			Array.from({length: 12}, (_, i) => `<div>line ${i}</div>`).join("") +
			"</div>" +
			Array.from({length: 30}, (_, i) => `<div>row ${i}</div>`).join("");
		await dom.attach();
		await nextFrame(dom);
		const box = dom.document.getElementById("box")!;
		// Each frame of a test is checked against one painted whole.
		for (const top of [1, 2, 5, 4]) {
			box.scrollTop = top;
			await nextFrame(dom);
		}
		expect(box.scrollTop).toBe(4);
		await dom.dispose();
	}
});

test("a change below the screen repaints no row on it", async () => {
	const post =
		"<article style=\"border: 1px solid\"><p>a <b>b</b></p>" +
		"<button>go</button></article>";
	const changes: Array<(feed: HTMLElement) => void> = [
		(feed) => feed.insertAdjacentHTML("beforeend", post.repeat(60)),
		(feed) => feed.lastElementChild!.remove(),
		(feed) => {
			feed.lastElementChild!.querySelector("p")!.textContent = "changed";
		},
		(feed) => {
			feed.lastElementChild!.replaceWith("text");
		},
	];
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display: flex; background: navy\"><div id=feed style=\"width: 30ch\">" +
		post.repeat(8) +
		"</div><div style=\"position: sticky; top: 0; overflow: hidden\">" +
		"side</div></div>";
	await nextFrame(dom);
	await nextFrame(dom);
	const feed = dom.document.getElementById("feed")!;
	const {layout} = _(dom as any) as any;
	for (const change of changes) {
		change(feed);
		feed.getBoundingClientRect();
		const bands = takeDamageBands(layout, 0, () => true, 0, [], 0);
		expect(bands).toBeDefined();
		expect(bands!.length).toBeGreaterThan(0);
		for (const [top] of bands!) {
			expect(top).toBeGreaterThan(12);
		}
		await nextFrame(dom);
		await nextFrame(dom);
	}
	dom.dispose();
});

async function openRows(
	html: string,
): Promise<{terminal: MockProcess; dom: TermDOM; row: (at: number) => string}> {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({
		transport: terminal.transport,
		html: `<style>p, body { margin: 0 }</style>${html}`,
	});
	await dom.attach();
	await nextFrame(dom);
	const row = (at: number): string => {
		const buffer = terminal.terminal.buffer.active;
		const line = buffer.getLine(buffer.viewportY + at)!;
		return line.translateToString().trimEnd();
	};
	return {terminal, dom, row};
}

const LINES = Array.from({length: 20}, (_, i) => `<p>line ${i}</p>`).join("");

test("a change on a scrolled page in fullscreen repaints its row", async () => {
	const {dom, row} = await openRows(LINES);
	await dom.document.documentElement.requestFullscreen();
	await nextFrame(dom);
	dom.window.scrollTo(0, 5);
	await nextFrame(dom);
	const lines = dom.document.querySelectorAll("p");
	expect(lines[0].getBoundingClientRect().top).toBe(-5);
	lines[7].textContent = "changed";
	await nextFrame(dom);
	expect(row(2)).toBe("changed");
	dom.dispose();
});

test("a fixed box taken off a scrolled page leaves nothing behind", async () => {
	for (const nested of [false, true]) {
		const bar = "<b style='position: fixed; bottom: 0; right: 0'>BAR</b>";
		const {dom, row} = await openRows(
			LINES + `<div id="gone">${nested ? `<i>${bar}</i>` : bar}</div>`,
		);
		dom.window.scrollTo(0, 5);
		await nextFrame(dom);
		expect(row(5)).toBe("line 10          BAR");
		const gone = dom.document.getElementById("gone")!;
		(nested ? gone : gone.firstElementChild!).remove();
		await nextFrame(dom);
		expect(row(5)).toBe("line 10");
		dom.dispose();
	}
});

test("a box over half a wide character stays when the character goes", async () => {
	const {dom, row} = await openRows(
		"<p>日本日本</p><div style='position: absolute; top: 0; left: 3ch;" +
			" border-left: 1px solid; background: navy'>word</div>",
	);
	expect(row(0)).toBe("日 │word");
	dom.document.querySelector("p")!.textContent = "plain";
	await nextFrame(dom);
	expect(row(0)).toBe("pla│word");
	dom.dispose();
});

test("a wide character replaced by a narrow one leaves no color", async () => {
	const {terminal, dom} =
		await openRows("<p><span style='background: navy'>日</span></p>");
	const span = dom.document.querySelector("span")!;
	span.textContent = "a";
	await nextFrame(dom);
	const buffer = terminal.terminal.buffer.active;
	const line = buffer.getLine(buffer.viewportY)!;
	expect(line.getCell(0)!.getBgColor()).not.toBe(-1);
	expect(line.getCell(1)!.getBgColor()).toBe(-1);
	dom.dispose();
});

test("a new page background fills the screen beside another change", async () => {
	const cases: Array<[html: string, change: (document: Document) => void]> = [
		[
			"<canvas width=5 height=2></canvas><p>x</p>",
			(document) => {
				document.querySelector("canvas")!.width = 8;
				document.body.style.background = "red";
			},
		],
		[
			"<style>body.on::before { content: 'hi' } body.on { background: red }" +
				"</style><p>x</p>",
			(document) => {
				document.body.className = "on";
			},
		],
		[
			"<style>html.on::before { content: 'hi' } html.on { background: red }" +
			"</style><p>x</p>",
			(document) => {
				document.documentElement.className = "on";
			},
		],
		[
			"<style>body { background: red } #a.on::before { content: 'hi' }" +
			"</style><div id=a></div>",
			(document) => {
				document.getElementById("a")!.className = "on";
			},
		],
		[
			"<style>body { background: red }</style><div id=a></div>",
			(document) => {
				document.getElementById("a")!.textContent = "hi";
			},
		],
	];
	for (const [html, change] of cases) {
		const {terminal, dom} = await openRows(html);
		const read = (): number[] => {
			const buffer = terminal.terminal.buffer.active;
			return Array.from({length: 6}, (_, at) =>
				buffer.getLine(buffer.viewportY + at)!.getCell(15)!.getBgColor());
		};
		const before = read();
		change(dom.document);
		await nextFrame(dom);
		expect(new Set(read()).size).toBe(1);
		expect(read()).not.toEqual(before);
		dom.dispose();
	}
});

test("a fullscreen page scrolls to its end and no further", async () => {
	const {terminal, dom, row} = await openRows(LINES);
	await dom.document.documentElement.requestFullscreen();
	await nextFrame(dom);
	const lines = dom.document.querySelectorAll("p");
	lines[19].scrollIntoView();
	await nextFrame(dom);
	expect(dom.window.scrollY).toBe(14);
	expect([row(0), row(5)]).toEqual(["line 14", "line 19"]);
	for (let at = 10; at < 20; at++) {
		lines[at].remove();
	}
	await nextFrame(dom);
	expect([row(0), row(5)]).toEqual(["line 4", "line 9"]);
	(terminal.stdin as unknown as {emit(e: string, d: Buffer): void}).emit(
		"data",
		Buffer.from("\x1b[<64;1;1M"),
	);
	await new Promise((resolve) => setTimeout(resolve, 5));
	await nextFrame(dom);
	expect(row(0)).toBe("line 1");
	dom.dispose();
});

test("an inline box does not scroll", async () => {
	const {dom, row} = await openRows(
		"<p>top</p><span style='overflow: auto; height: 2em'>" +
			"<p>one</p><p>two</p><p>three</p></span>",
	);
	const span = dom.document.querySelector("span")!;
	span.scrollTop = 2;
	await nextFrame(dom);
	expect(span.scrollTop).toBe(0);
	expect([row(0), row(1), row(2), row(3)]).toEqual([
		"top",
		"one",
		"two",
		"three",
	]);
	dom.dispose();
});

test("a scrolled page emptied to one row fills the screen again", async () => {
	const {terminal, dom} = await openRows(
		"<style>html { background: navy } body::before { content: 'hi' }" +
			`</style>${LINES}`,
	);
	dom.window.scrollTo(0, 2);
	await nextFrame(dom);
	dom.document.body.textContent = "";
	await nextFrame(dom);
	const buffer = terminal.terminal.buffer.active;
	const colors = Array.from({length: 6}, (_, at) =>
		buffer.getLine(buffer.viewportY + at)!.getCell(10)!.getBgColor());
	expect(colors).toEqual(new Array(6).fill(0x000080));
	dom.dispose();
});

test("an outline goes with the line a block splits", async () => {
	const {terminal, dom} =
		await openRows("<div>hi <b style='outline: 1px solid red'>one</b></div>");
	const underlined = (): boolean => {
		const buffer = terminal.terminal.buffer.active;
		return buffer.getLine(buffer.viewportY)!.getCell(4)!.isUnderline() !== 0;
	};
	expect(underlined()).toBe(true);
	const block = dom.document.createElement("div");
	block.textContent = "two";
	dom.document.querySelector("b")!.append(block);
	await nextFrame(dom);
	expect(underlined()).toBe(false);
	block.remove();
	await nextFrame(dom);
	expect(underlined()).toBe(true);
	dom.dispose();
});

test("a page scroll repaints what a fixed box leaves behind", async () => {
	const terminal = new MockProcess({cols: 20, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<div id=bar style='position: fixed; top: 4em; left: 0'>bar</div>" +
		Array.from({length: 40}, (_, i) => `<div>row ${i}</div>`).join("");
	await nextFrame(dom);
	await nextFrame(dom);
	const row = window.innerHeight / 10;
	const bar = document.getElementById("bar")!;
	const shown = (): string[] =>
		Array.from(
			{length: 10},
			(_, y) =>
				terminal.terminal.buffer.active.getLine(
					terminal.terminal.buffer.active.viewportY + y,
				)!.translateToString(true),
		);
	window.scrollBy(0, 2 * row);
	await nextFrame(dom);
	await nextFrame(dom);
	expect(shown().map((line) => line.includes("bar")).indexOf(true)).toBe(4);
	expect(shown().filter((line) => line.includes("bar")).length).toBe(1);
	window.scrollBy(0, 2 * row);
	bar.style.top = "7em";
	await nextFrame(dom);
	await nextFrame(dom);
	expect(shown().filter((line) => line.includes("bar")).length).toBe(1);
	expect(shown()[2]).toBe("row 6");
	dom.dispose();
});

test("generated content that loses its border clears the rows it had", async () => {
	const terminal = new MockProcess({cols: 20, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML =
		"<style>div::after { content: ''; position: absolute; top: 0; right: 0 }" +
		".on::after { border: 1px solid }</style>";
	document.body.innerHTML = "<div class=on>a</div><p>b</p>";
	const shown = (): string =>
		terminal.terminal.buffer.active.getLine(0)!.translateToString(true);
	await nextFrame(dom);
	await nextFrame(dom);
	expect(shown()).toContain("┌┐");
	document.querySelector("div")!.className = "";
	await nextFrame(dom);
	await nextFrame(dom);
	expect(shown().trim()).toBe("a");
	dom.dispose();
});

test("an absolute box outside its parent's rows repaints with the parent", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		html:
			"<style>body { margin: 0; background: #222 }</style><div id='x'>" +
			"<div style='background: #36f; position: absolute'>in</div></div>",
	});
	const readColor = async (): Promise<number> => {
		await nextFrame(dom);
		await new Promise<void>((resolve) => terminal.terminal.write("", resolve));
		return terminal.terminal.buffer.active
			.getLine(0)!
			.getCell(0)!
			.getBgColor();
	};
	expect(await readColor()).toBe(0x3366ff);
	dom.document.getElementById("x")!.style.opacity = "0.5";
	expect(await readColor()).toBe(0x2a4490);
	await dom.dispose();
});
