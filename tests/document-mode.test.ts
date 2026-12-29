/**
 * Document mode.
 *
 * Framebuffer ownership and scroll strategy are independent axes, and conflating them
 * is easy:
 *
 * - `requestFullscreen()` is about *screen ownership* -- "I take over the whole
 *   terminal". The alternate buffer is one way to implement that, and an
 *   implementation detail.
 * - Document mode is about *who moves the camera*. It has nothing to do with
 *   occupying the whole screen.
 *
 * So document mode still starts at the command height, and when it needs more
 * rows than are left below it, it *scrolls* the earlier output away into the
 * scrollback -- where it survives and the user can still reach it -- rather than
 * painting over it. Overwriting the output of whatever ran before us would
 * destroy it. Scrolling it away is what an ordinary command does.
 *
 * Nothing of ours is committed in document mode, so nothing is frozen: the
 * document stays a single mutable thing that we repaint a window of.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

interface Framebuffer {
	scrollback: string[];
	viewport: string[];
}

function read(terminal: MockProcess, rows: number): Framebuffer {
	const buffer = (terminal as any).terminal.buffer.active;
	const line = (index: number): string =>
		buffer.getLine(index)?.translateToString(true) ?? "";

	return {
		scrollback: Array.from({length: buffer.baseY}, (_, i) => line(i))
			.filter(Boolean),
		viewport: Array.from({length: rows}, (_, i) => line(buffer.baseY + i))
			.filter(Boolean),
	};
}

/** A terminal with four rows of output already on it, from a previous command. */
async function withPriorOutput(
	rows = 10,
): Promise<{terminal: MockProcess; dom: TermDOM}> {
	const terminal = new MockProcess({rows, cols: 30});
	terminal.stdout.write("PREV-1\r\nPREV-2\r\nPREV-3\r\nPREV-4\r\n");

	const dom = new TermDOM({transport: terminal.sharedTransport});
	await nextFrame(dom);

	return {terminal, dom};
}

test("document mode scrolls prior output away rather than painting over it", async () => {
	const {terminal, dom} = await withPriorOutput();

	// The command started below the previous command's output.
	expect(dom.window.screenTop).toBe(4);

	dom.document.body.innerHTML = Array.from(
		{length: 30},
		(_, i) => `<div>doc ${i + 1}</div>`,
	).join("");
	await nextFrame(dom);

	const screen = read(terminal, 10);

	// The previous command's output survived: pushed into the scrollback, where
	// the user can still scroll back to it. It was not overwritten.
	expect(screen.scrollback).toEqual(["PREV-1", "PREV-2", "PREV-3", "PREV-4"]);

	// And our window occupies the screen.
	expect(screen.viewport[0]).toBe("doc 1");
	expect(screen.viewport[9]).toBe("doc 10");

	dom.dispose();
});

test("the camera moves over the document without committing anything", async () => {
	const {terminal, dom} = await withPriorOutput();
	dom.document.body.innerHTML = Array.from(
		{length: 30},
		(_, i) => `<div>doc ${i + 1}</div>`,
	).join("");
	await nextFrame(dom);

	dom.window.scrollBy(0, 10);
	await nextFrame(dom);

	const screen = read(terminal, 10);

	expect(screen.viewport[0]).toBe("doc 11");
	expect(screen.viewport[9]).toBe("doc 20");

	// Nothing of *ours* went into the scrollback: only the earlier command's
	// output is there. In document mode the document is never committed, so it
	// never freezes.
	expect(screen.scrollback).toEqual(["PREV-1", "PREV-2", "PREV-3", "PREV-4"]);

	dom.dispose();
});

test("the camera cannot run off the end of the document", async () => {
	const {terminal, dom} = await withPriorOutput();
	dom.document.body.innerHTML = Array.from(
		{length: 15},
		(_, i) => `<div>doc ${i + 1}</div>`,
	).join("");
	await nextFrame(dom);

	dom.window.scrollBy(0, 1000);
	await nextFrame(dom);

	// 15 rows of document, 10 rows of screen: the furthest it can go is row 5,
	// which puts the last row of the document at the bottom of the screen.
	const screen = read(terminal, 10);
	expect(screen.viewport[9]).toBe("doc 15");

	dom.dispose();
});

test("content above the camera stays mutable, unlike flow mode", async () => {
	// This is the point of document mode. Nothing is committed, so nothing is
	// frozen: an element that has scrolled out of view can still be changed, and
	// scrolling back to it shows the change.
	const {terminal, dom} = await withPriorOutput();
	dom.document.body.innerHTML = Array.from(
		{length: 30},
		(_, i) => `<div id="d${i + 1}">doc ${i + 1}</div>`,
	).join("");
	await nextFrame(dom);

	dom.window.scrollBy(0, 15);
	await nextFrame(dom);

	// Change a row that is now far above the camera -- in flow mode this row
	// would be frozen in the scrollback and the change would be unrepresentable.
	dom.document.getElementById("d2")!.textContent = "CHANGED-WAY-UP";
	await nextFrame(dom);

	// Scroll back to it.
	dom.window.scrollBy(0, -15);
	await nextFrame(dom);

	const screen = read(terminal, 10);
	expect(screen.viewport[1]).toBe("CHANGED-WAY-UP");

	dom.dispose();
});

test("document mode waits for cursor detection so the anchor never shifts", async () => {
	// The region starts at the command-start row, which cursor detection resolves
	// asynchronously. If the first frame renders before detection lands it anchors
	// at row 0, then detection moves the anchor down and every later frame renders
	// one row lower -- content drawn once (labels) stays put while content rewritten
	// each frame (values) slides away from it. The fix waits for the anchor first.
	const terminal = new MockProcess({rows: 10, cols: 30});
	// Let the prior output land before construction, so the cursor -- and thus the
	// detection about to run -- sees the command starting at row 2.
	await new Promise<void>((resolve) => {
		terminal.stdout.write("PREV-1\r\nPREV-2\r\n", () => resolve());
	});

	// Construction kicks off auto-detection; its promise is pending right now.
	// We do NOT await it -- the render must, which is the fix. The shared
	// transport is what puts detection on the path at all.
	const dom = new TermDOM({transport: terminal.sharedTransport});
	dom.document.body.innerHTML = "<div id=\"a\">A-0</div><div id=\"b\">B</div>";
	await nextFrame(dom);

	// A second frame, well after detection has resolved.
	dom.document.getElementById("a")!.textContent = "A-1";
	await nextFrame(dom);

	const screen = read(terminal, 10);

	// Prior output is untouched and the anchor settled at row 2.
	expect(screen.scrollback).toEqual([]);
	expect(dom.window.screenTop).toBe(2);

	// Both frames anchored at row 2: the updated value sits on the command-start
	// row, with nothing orphaned at row 0 from a pre-detection first frame.
	expect(screen.viewport[0]).toBe("PREV-1");
	expect(screen.viewport[1]).toBe("PREV-2");
	expect(screen.viewport[2]).toBe("A-1");
	expect(screen.viewport[3]).toBe("B");

	dom.dispose();
});

test("a render arriving mid-frame is coalesced, not dropped", async () => {
	// An animation drives renders through a mutation observer, which can fire again
	// before the previous frame has finished writing. Dropping that second call
	// (the old re-entrancy guard) leaves the diff renderer's previous-buffer out of
	// step with the screen -- rows drawn at the wrong place -- and strands the
	// latest state unrendered. The guard now defers instead: it runs a trailing
	// frame that folds in whatever mutated in the meantime.
	const terminal = new MockProcess({rows: 20, cols: 40});
	const dom = new TermDOM({transport: terminal.sharedTransport});
	dom.document.body.innerHTML =
		"<div id=\"dyn\">frame 0</div>" +
		Array.from({length: 8}, (_, i) => `<div>static ${i + 1}</div>`).join("");
	await nextFrame(dom);

	// Two updates back to back: the second lands while the first frame is still
	// being coalesced. The latest state must win, with nothing dropped or shifted.
	dom.document.getElementById("dyn")!.textContent = "frame 1";
	dom.document.getElementById("dyn")!.textContent = "frame 2";
	await nextFrame(dom);

	const screen = read(terminal, 20);

	// The latest state won -- the dropped-render bug would leave "frame 1".
	expect(screen.viewport[0]).toBe("frame 2");

	// And the static rows below are intact, not shifted or duplicated.
	for (let i = 0; i < 8; i++) {
		expect(screen.viewport[i + 1]).toBe(`static ${i + 1}`);
	}

	dom.dispose();
});

test("culling never drops an absolute child positioned far from its parent", async () => {
	// Paint is culled by subtree extent, not by the element's own box: an
	// absolutely positioned child can sit far outside its parent. The extent is
	// the union of the box with every descendant's, so the parent survives
	// culling and the deep child paints when the camera reaches it.
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.sharedTransport});
	dom.document.body.innerHTML =
		"<div style=\"position:relative\">top row" +
		"<div style=\"position:absolute;top:45ch;left:0\">ABS-DEEP</div></div>" +
		Array.from({length: 58}, (_, i) => `<div>row ${i + 1}</div>`).join("");
	await nextFrame(dom);

	dom.window.scrollBy(0, 42);
	await nextFrame(dom);

	const screen = read(terminal, 10);
	// The absolute child paints at document row 45 -- visible row 3 with the
	// camera at 42 -- even though its parent's own box is far above the band.
	expect(screen.viewport[3]).toContain("EP");

	// And scrolling back re-reveals the culled top correctly.
	dom.window.scrollBy(0, -42);
	await nextFrame(dom);
	expect(read(terminal, 10).viewport[0]).toBe("top row");

	dom.dispose();
});

test("culling walks every child of a container whose children are not stacked", async () => {
	const terminal = new MockProcess({rows: 4, cols: 20});
	const dom = new TermDOM({transport: terminal.sharedTransport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex;flex-direction:column-reverse\">" +
		Array.from({length: 5}, (_, i) => `<div style="height:2em">ITEM${i}</div>`)
			.join("") +
		"</div>";
	await nextFrame(dom);

	// Item i sits at document row (4 - i) * 2, the reverse of its order in
	// the tree, and its text is on the first row of its box.
	for (let top = 0; top <= 6; top++) {
		dom.window.scrollTo(0, top);
		await nextFrame(dom);
		const text = read(terminal, 4).viewport.join("\n");
		for (let i = 0; i < 5; i++) {
			const row = (4 - i) * 2;
			expect(text.includes(`ITEM${i}`)).toBe(row >= top && row < top + 4);
		}
	}

	dom.dispose();
});

test("growing past the prompt keeps the diff aligned with the screen", async () => {
	// When a document-mode region grows and reserveRows scrolls the prompt away,
	// the region top moves up by exactly the scrolled amount -- so the previous
	// buffer's rows, which are relative to the top, refer to the same content as
	// before. Shifting them (flow-mode commitScroll semantics) desynced the diff
	// by that amount: it compared against the wrong screen rows and composited
	// the old frame under the new one. The adversarial case: new content whose
	// rows equal the shifted model's rows, so a desynced diff paints nothing.
	const terminal = new MockProcess({rows: 20, cols: 30});
	await new Promise<void>((resolve) => {
		terminal.stdout.write("PREV-1\r\nPREV-2\r\n", () => resolve());
	});
	const dom = new TermDOM({transport: terminal.sharedTransport});
	dom.document.body.innerHTML = Array.from(
		{length: 15},
		(_, i) => `<div>R${String(i).padStart(2, "0")}</div>`,
	).join("");
	await nextFrame(dom);

	// Grow so the region needs the prompt's two rows; new row r equals what the
	// old, wrongly-shifted model would predict at r -- the trap for the diff.
	dom.document.body.innerHTML = Array.from(
		{length: 22},
		(_, i) => `<div>R${String(i + 2).padStart(2, "0")}</div>`,
	).join("");
	await nextFrame(dom);

	const screen = read(terminal, 20);
	expect(screen.viewport[0]).toBe("R02");
	expect(screen.viewport[1]).toBe("R03");
	expect(screen.viewport[19]).toBe("R21");

	dom.dispose();
});

test("close() seals the document into scrollback; a later mutation starts a fresh block below", async () => {
	const {terminal, dom} = await withPriorOutput();
	dom.document.body.innerHTML = "<div>first block</div>";
	await nextFrame(dom);

	// close() flushes the live region to scrollback and freezes it -- res.end().
	dom.document.close();

	// A new mutation is a fresh document, rendered below the sealed block.
	dom.document.body.innerHTML = "<div>second block</div>";
	await nextFrame(dom);

	// The prior command's output, the sealed block, and the new block all survive;
	// nothing was overwritten.
	const screen = read(terminal, 10);
	const all = [...screen.scrollback, ...screen.viewport];
	expect(all).toContain("PREV-1");
	expect(all).toContain("first block");
	expect(all).toContain("second block");

	dom.dispose();
});

test("blocks closed one after another all reach the scrollback", async () => {
	const {terminal, dom} = await withPriorOutput();
	dom.document.body.innerHTML = "<div>live</div>";
	await nextFrame(dom);

	for (const label of ["block A", "block B", "block C"]) {
		dom.document.body.innerHTML = `<div>${label}</div>`;
		dom.document.close();
		dom.document.body.innerHTML = "<div>live</div>";
	}
	await nextFrame(dom);

	const screen = read(terminal, 10);
	const all = [...screen.scrollback, ...screen.viewport].filter(Boolean);
	expect(all.slice(-4)).toEqual(["block A", "block B", "block C", "live"]);

	dom.dispose();
});

test("a block closed while the frame after the last waits on its anchor lands below it", async () => {
	const {terminal, dom} = await withPriorOutput();
	dom.document.body.innerHTML = "<div>live</div>";
	await nextFrame(dom);

	dom.document.body.innerHTML = "<div>block A</div>";
	dom.document.close();
	dom.document.body.innerHTML = "<div>live</div>";
	const frame = nextFrame(dom);
	await Promise.resolve();
	dom.document.body.innerHTML = "<div>block B</div>";
	dom.document.close();
	dom.document.body.innerHTML = "<div>live</div>";
	await frame;
	await nextFrame(dom);

	const screen = read(terminal, 10);
	const all = [...screen.scrollback, ...screen.viewport].filter(Boolean);
	expect(all.slice(-3)).toEqual(["block A", "block B", "live"]);

	dom.dispose();
});

test("a resize before the frame after close() leaves the closed block whole", async () => {
	const {terminal, dom} = await withPriorOutput();
	const rows = (label: string, count: number) =>
		Array.from({length: count}, (_, i) => `<div>${label}${i}</div>`).join("");
	dom.document.body.innerHTML = rows("tall", 6);
	await nextFrame(dom);

	dom.document.body.innerHTML = rows("block", 12);
	dom.document.close();
	dom.document.body.innerHTML = "<div>live</div>";
	// Down and back up before the program reads the signal, so the size it
	// finds is the one it had.
	const {cols} = (terminal as any).terminal;
	terminal.resize(cols, 8);
	terminal.resize(cols, 10);
	terminal.emit("SIGWINCH");
	await new Promise((resolve) => setTimeout(resolve, 150));
	await nextFrame(dom);

	const screen = read(terminal, 10);
	const all = [...screen.scrollback, ...screen.viewport].filter(Boolean);
	expect(all.slice(-13)).toEqual([
		...Array.from({length: 12}, (_, i) => `block${i}`),
		"live",
	]);

	dom.dispose();
});

test("a page that grows on a resize scrolls the output above it, and keeps it", async () => {
	const terminal = new MockProcess({rows: 10, cols: 30});
	const before = Array.from({length: 9}, (_, i) => `before${i}`);
	terminal.stdout.write(before.map((line) => `${line}\r\n`).join(""));
	const dom = new TermDOM({transport: terminal.sharedTransport});
	dom.document.body.innerHTML = "<div>live0</div>";
	await nextFrame(dom);
	dom.window.addEventListener("resize", () => {
		dom.document.body.innerHTML =
			"<div>live0</div><div>live1</div><div>live2</div>";
	});

	terminal.resize(30, 8);
	terminal.emit("SIGWINCH");
	await new Promise((resolve) => setTimeout(resolve, 150));
	await nextFrame(dom);

	const screen = read(terminal, 8);
	const all = [...screen.scrollback, ...screen.viewport].filter(Boolean);
	expect(all).toEqual([...before, "live0", "live1", "live2"]);

	dom.dispose();
});

test("a page whose old frame rewraps too tall keeps the output above it", async () => {
	const terminal = new MockProcess({rows: 24, cols: 80});
	const before = Array.from({length: 10}, (_, i) => `before${i}`);
	terminal.stdout.write(before.map((line) => `${line}\r\n`).join(""));
	const dom = new TermDOM({transport: terminal.sharedTransport});
	dom.document.body.innerHTML =
		"<div style='border: 1px solid; height: 8lh'>box</div>";
	await nextFrame(dom);

	terminal.resize(70, 24);
	terminal.emit("SIGWINCH");
	await new Promise((resolve) => setTimeout(resolve, 150));
	await nextFrame(dom);

	const screen = read(terminal, 24);
	const all = [...screen.scrollback, ...screen.viewport];
	expect(all.filter((row) => row.startsWith("before"))).toEqual(before);
	expect(all.filter((row) => row.includes("box"))).toHaveLength(1);

	dom.dispose();
});

test("a resize listener reads the row the document starts at now", async () => {
	const terminal = new MockProcess({rows: 20, cols: 30});
	terminal.stdout.write("before\r\n".repeat(12));
	const dom = new TermDOM({transport: terminal.sharedTransport});
	const {document, window} = dom;
	document.body.innerHTML = "<div>live</div>".repeat(4);
	await nextFrame(dom);
	expect(window.screenTop).toBe(12);
	const heard: number[][] = [];
	window.addEventListener("resize", () => {
		heard.push([window.innerHeight, window.screenTop]);
		document.body.innerHTML = Array.from(
			{length: window.innerHeight - window.screenTop},
			(_, i) => `<div>live${i}</div>`,
		).join("");
	});

	terminal.resize(30, 10);
	terminal.emit("SIGWINCH");
	await new Promise((resolve) => setTimeout(resolve, 150));
	await nextFrame(dom);

	expect(heard).toHaveLength(1);
	expect(heard[0]).toEqual([10, window.screenTop]);
	const screen = read(terminal, 10);
	expect(screen.viewport.at(-1)).toBe(`live${9 - window.screenTop}`);
	expect(
		[...screen.scrollback, ...screen.viewport].filter(
			(row) => row === "before",
		),
	).toHaveLength(12);

	dom.dispose();
});

test("a document closed by a resize listener stays in the scrollback", async () => {
	for (const rows of [10, 20]) {
		const terminal = new MockProcess({rows: 30 - rows, cols: 30});
		terminal.stdout.write("before\r\n".repeat(4));
		const dom = new TermDOM({transport: terminal.sharedTransport});
		const {document, window} = dom;
		document.body.innerHTML = "<div>closed</div>".repeat(4);
		await nextFrame(dom);
		window.addEventListener(
			"resize",
			() => {
				document.close();
				document.body.innerHTML = "<div>next</div>";
			},
			{once: true},
		);

		terminal.resize(30, rows);
		terminal.emit("SIGWINCH");
		await new Promise((resolve) => setTimeout(resolve, 150));
		await nextFrame(dom);

		const screen = read(terminal, rows);
		expect([...screen.scrollback, ...screen.viewport].filter(Boolean)).toEqual([
			...Array(4).fill("before"),
			...Array(4).fill("closed"),
			"next",
		]);
		await dom.dispose();
	}
});

test("close() twice with nothing changed writes the document once", async () => {
	const {terminal, dom} = await withPriorOutput();
	dom.document.body.innerHTML = "<div>only</div>";
	await nextFrame(dom);
	dom.document.close();
	dom.document.close();
	await dom.dispose();

	const screen = read(terminal, 10);
	const all = [...screen.scrollback, ...screen.viewport];
	expect(all.filter((row) => row === "only")).toHaveLength(1);
});

test("print() while attached writes above the document, which stays below", async () => {
	const {terminal, dom} = await withPriorOutput();
	dom.document.body.innerHTML = "<div>live one</div><div>live two</div>";
	await nextFrame(dom);

	for (let i = 0; i < 3; i++) {
		await dom.print(`<div>printed ${i}</div>`);
	}
	await nextFrame(dom);

	const screen = read(terminal, 10);
	const all = [...screen.scrollback, ...screen.viewport].filter(Boolean);
	expect(all.slice(-5)).toEqual([
		"printed 0",
		"printed 1",
		"printed 2",
		"live one",
		"live two",
	]);

	dom.dispose();
});

test("the seal pays out the rows the region painted, not body's own box", async () => {
	// An inline body is a run member: its block children are hoisted out and
	// laid out beside it, so its own box measures one line however many rows
	// they paint. Sizing the payout from it wrote a different document than
	// the screen had shown.
	const terminal = new MockProcess({rows: 10, cols: 40});
	terminal.stdout.write("PRE-0\r\nPRE-1\r\nPRE-2\r\nPRE-3\r\nPRE-4\r\n");
	const dom = new TermDOM({transport: terminal.sharedTransport});
	const style = dom.document.createElement("style");
	style.textContent = ".pane { height: 4em; overflow-y: scroll; }";
	dom.document.head.appendChild(style);
	dom.document.body.innerHTML =
		"<div>HEAD</div>" +
		"<div id=\"pane\" class=\"pane\">" +
		Array.from({length: 20}, (_, i) => `<div>row ${i}</div>`).join("") +
		"</div>" +
		"<div>FOOT</div>";
	await nextFrame(dom);
	dom.document.body.setAttribute("style", "display: inline");
	await nextFrame(dom);
	(dom.document.getElementById("pane") as any).scrollTop = 1;
	await nextFrame(dom);

	const ours = (rows: string[]): string[] =>
		rows.filter((row) => row !== "" && !row.startsWith("PRE-"));
	const before = read(terminal, 10);
	expect(ours([...before.scrollback, ...before.viewport])).toEqual([
		"HEAD",
		"row 1",
		"row 2",
		"row 3",
		"row 4",
		"FOOT",
	]);

	dom.document.close();
	await nextFrame(dom);

	// What the screen showed survives the one write that commits.
	const after = read(terminal, 10);
	expect(ours([...after.scrollback, ...after.viewport]).slice(0, 6)).toEqual(
		ours([...before.scrollback, ...before.viewport]),
	);

	dom.dispose();
});

test("[Symbol.asyncDispose] disposes, so `await using` works", async () => {
	const terminal = new MockProcess({rows: 10, cols: 30});
	const dom = new TermDOM({transport: terminal.sharedTransport});
	dom.document.body.innerHTML = "<div>hi</div>";
	expect(Symbol.dispose in dom).toBe(false);

	// The explicit-resource-management hook is dispose().
	await dom[Symbol.asyncDispose]();
	expect(dom.document.visibilityState).toBe("hidden");

	// Idempotent with an explicit dispose(); tearing down twice is safe.
	await dom.dispose();
});

test(":fullscreen matches the element the stack holds", async () => {
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div id=\"stage\">x</div>";
	await nextFrame(dom);

	const stage = dom.document.getElementById("stage")!;
	expect(stage.matches(":fullscreen")).toBe(false);

	await stage.requestFullscreen();
	expect(stage.matches(":fullscreen")).toBe(true);
	expect(dom.document.body.matches(":fullscreen")).toBe(false);

	await dom.document.exitFullscreen();
	expect(stage.matches(":fullscreen")).toBe(false);
	dom.dispose();
});

test("a fullscreen transition reaches a document listener once", async () => {
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div id=\"stage\">x</div>";
	await nextFrame(dom);

	// The event fires at the element and bubbles, so a document listener hears
	// it through the bubble. Firing at the document as well would deliver every
	// transition twice, which is the shape this pins.
	const onDocument: string[] = [];
	const onElement: string[] = [];
	dom.document.addEventListener("fullscreenchange", () => {
		onDocument.push("change");
	});
	const stage = dom.document.getElementById("stage")!;
	stage.addEventListener("fullscreenchange", () => {
		onElement.push("change");
	});

	await stage.requestFullscreen();
	expect(onElement).toEqual(["change"]);
	expect(onDocument).toEqual(["change"]);

	await dom.document.exitFullscreen();
	expect(onElement).toEqual(["change", "change"]);
	expect(onDocument).toEqual(["change", "change"]);

	dom.dispose();
});

test("leaving fullscreen for an emptied document clears what the document showed before", async () => {
	const terminal = new MockProcess({cols: 20, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	dom.document.body.innerHTML =
		"<div id=\"stage\">one</div><div>two</div><div>three</div>";
	await nextFrame(dom);
	await dom.document.getElementById("stage")!.requestFullscreen();
	await nextFrame(dom);

	dom.document.body.innerHTML = "";
	await nextFrame(dom);
	await nextFrame(dom);
	expect(terminal.getVisibleText().trim()).toBe("");

	dom.dispose();
});

test("a fullscreen element restyles :modal and :has(), and leaves on removal", async () => {
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<style>body:has(:fullscreen) #mark { color: red }</style>" +
		"<div id=\"stage\">x</div><p id=\"mark\">m</p>";
	await nextFrame(dom);

	const stage = dom.document.getElementById("stage")!;
	const mark = dom.document.getElementById("mark")!;
	const view = dom.document.defaultView!;
	expect(view.getComputedStyle(mark).color).not.toBe("rgb(255, 0, 0)");

	const heard: string[] = [];
	dom.document.addEventListener("fullscreenchange", () => {
		heard.push("change");
	});
	await stage.requestFullscreen();
	expect(stage.matches(":modal")).toBe(true);
	expect(view.getComputedStyle(mark).color).toBe("rgb(255, 0, 0)");

	stage.remove();
	expect(dom.document.fullscreenElement).toBe(null);
	expect(view.getComputedStyle(mark).color).not.toBe("rgb(255, 0, 0)");
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(heard).toEqual(["change", "change"]);

	dom.dispose();
});

test("a body of any display paints the document", async () => {
	for (const display of ["block", "inline", "inline-block", "contents"]) {
		const terminal = new MockProcess({cols: 30, rows: 8});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.innerHTML = "<div>HEAD</div><div>row</div>";
		dom.document.body.style.display = display;
		await nextFrame(dom);
		const lines = terminal.getVisibleText()
			.split("\n")
			.map((line: string) => line.trimEnd())
			.filter(Boolean);
		expect([display, ...lines]).toEqual([display, "HEAD", "row"]);
		dom.dispose();
	}
});

test("hit-testing finds text in the root's boxes when the body is inline", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div id=\"t\" style=\"display: contents\">text</div><div></div>";
	dom.document.body.style.display = "inline";
	await nextFrame(dom);
	expect(terminal.getVisibleText().split("\n")[0].trimEnd()).toBe("text");
	const hit = dom.document.elementFromPoint(1, 0);
	expect(hit === dom.document.body || hit === dom.document.documentElement)
		.toBe(true);
	dom.dispose();
});

test("an element outside the document cannot go fullscreen", async () => {
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	await nextFrame(dom);
	const heard: string[] = [];
	dom.document.addEventListener("fullscreenerror", (event) =>
		heard.push(event.type));
	const stage = dom.document.createElement("div");
	await expect(stage.requestFullscreen()).rejects.toThrow(TypeError);
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(heard).toEqual(["fullscreenerror"]);
	expect(dom.document.fullscreenElement).toBe(null);
	dom.dispose();
});
