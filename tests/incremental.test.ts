/**
 * Whatever a page went through, what it shows must be what the same
 * page shows freshly rendered. Every cache layout, style and paint keep
 * across frames is a way for the first to drift from the second: a box
 * not laid out again, rows not repainted, a style or a measure read from
 * before a change. Each run applies seeded random changes to a page
 * built from the features those caches cover, and after every change
 * compares the screen and every element's rect with a fresh render of
 * the page's markup. Cells are 7 by 15 pixels, so lengths in pixels
 * fall on fractions of a cell. These are the changes that once found a
 * bug. The incremental-*.test.ts files run each page's random seeds.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {
	firstMismatch,
	fresh,
	mount,
	PAGES,
	record,
	rects,
} from "./fuzz-pages.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const [LAYOUT, FLOW] = PAGES;

// Seeds that once found a bug, run as long as they did then: a grid cell
// rounded again from rounded values (1012, 1066, 1093), restyles inside
// an inline-block repainting rows counted from its own top (1020, 1193,
// 1200, 1260), an inline-block's width its measure did not hear of
// (1481), a positioned row group zeroed by its table when stray content
// joined it (1140), a positioned row's absolute cell (1941), an
// absolute row placed from rounded offsets (2029), and a row made an
// inline-block whose percentage width a cached size did not hear of
// (1637, 2045).
for (const seed of [
	1012,
	1020,
	1066,
	1093,
	1140,
	1193,
	1200,
	1260,
	1481,
	1637,
	1941,
	2029,
	2045,
]) {
	test(`seeded changes to the layout page render as a fresh page does: seed ${seed}`, async () => {
		expect(await firstMismatch(LAYOUT, await record(LAYOUT, seed, 25))).toBe(
			null,
		);
	});
}

// The same for the flow page: an input's shown value its attributes set
// (3006), a class restyling a form control's shadow children (3003), a
// sticky box asked for its shift in the middle of a solve (3130), and a
// sticky shift moving rows its rect did not (3134, 3262).
for (const seed of [3003, 3006, 3130, 3134, 3262]) {
	test(`seeded changes to the flow page render as a fresh page does: seed ${seed}`, async () => {
		expect(await firstMismatch(FLOW, await record(FLOW, seed, 25))).toBe(null);
	});
}

// Each change, applied a frame apart, against the page drawn fresh after
// each one.
async function replay(
	html: string,
	changes: Array<(document: any) => void>,
): Promise<void> {
	const {dom, terminal} = mount();
	dom.document.head.innerHTML = LAYOUT.head;
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	for (const [index, apply] of changes.entries()) {
		apply(dom.document);
		await nextFrame(dom);
		const expected = await fresh(dom.document);
		expect(`after change ${index}\n${rects(dom.document).join("\n")}`)
			.toBe(`after change ${index}\n${expected.rects.join("\n")}`);
		expect(`after change ${index}\n${terminal.getScreenContents()}`)
			.toBe(`after change ${index}\n${expected.screen}`);
	}
	dom.dispose();
}

test("text a table measures at several widths in a pass follows a restyle", async () => {
	await replay(
		"<table id=t><tr><td><span id=a>one two three four</span></td>" +
			"<td id=b>five six seven</td></tr></table>",
		[
			(document) => document.getElementById("a").style.whiteSpace = "nowrap",
			(
				document,
			) => document.getElementById("b").style.textTransform = "uppercase",
			(document) => document.getElementById("a").style.wordBreak = "break-all",
			(document) => document.getElementById("a").style.whiteSpace = "normal",
		],
	);
});

test("a cell taken out of flow leaves its table", async () => {
	await replay(
		"<table id=t><tr><td id=a class=box>x</td><td>y y</td></tr></table>",
		[(document) => document.getElementById("a").style.position = "absolute"],
	);
});

test("a positioned row group keeps its positioned cells laid out", async () => {
	await replay(
		"<table id=t><tbody id=g><tr><td id=a>x</td><td id=b>y y</td></tr>" +
			"</tbody></table>",
		[
			(document) => document.getElementById("b").classList.add("abs"),
			(document) => document.getElementById("g").classList.add("abs"),
			(document) => document.getElementById("t").append("stray"),
		],
	);
});

test("an inline-block grows with a child made wider", async () => {
	await replay(
		"<div id=f class=row><div id=a class=box>one</div><div>two</div></div>",
		[
			(document) => document.getElementById("f").classList.add("ib"),
			(document) => document.getElementById("a").style.width = "87px",
		],
	);
});

test("an inline-block lays out a block put inside its inline content", async () => {
	await replay("<div class=col><div id=c>above</div></div>", [
		(document) => {
			const span = document.createElement("span");
			span.id = "s";
			span.textContent = "gamma delta";
			document.getElementById("c").prepend(span);
		},
		(document) => document.getElementById("c").classList.add("ib"),
		(document) => {
			const p = document.createElement("p");
			p.textContent = "e";
			document.getElementById("s").append(p);
		},
	]);
});

test("a flex item made an inline-block takes the width it is given", async () => {
	await replay("<div class=row><div>one</div><div id=a>two words</div></div>", [
		(document) => document.getElementById("a").classList.add("ib"),
		(document) => document.getElementById("a").style.width = "23%",
	]);
});

test("an untouched textarea shows the text children it is given", async () => {
	await replay("<textarea id=a>area text</textarea>", [
		(document) => document.getElementById("a").firstChild.data = "alpha",
		(document) => document.getElementById("a").append(" beta"),
		(document) => {
			const span = document.createElement("span");
			span.textContent = "not its text";
			document.getElementById("a").prepend(span);
		},
	]);
});

test("a row made a containing block lays out its positioned cell", async () => {
	await replay("<table><tr id=r><td>x</td><td id=b>y y</td></tr></table>", [
		(document) => document.getElementById("b").classList.add("abs"),
		(document) => document.getElementById("r").style.position = "relative",
	]);
});

test("a block in an inline that dissolves leaves no box behind", async () => {
	await replay("<div><span>inline<p id=p>block</p></span></div>", [
		(document) => document.getElementById("p").style.display = "contents",
	]);
});

test("a positioned cell in an inline-block paints on the rows it is on", async () => {
	await replay(
		"<div>1</div><div>2</div><div>3</div><div>4</div><div>5</div>" +
			"<div>6</div><div>7</div><div>8</div><table id=t><tbody id=g><tr><td class=box>x</td>" +
			"<td id=b>y y</td></tr></tbody></table>",
		[
			(document) => document.getElementById("t").style.display = "inline-block",
			(document) => document.getElementById("b").style.position = "relative",
			(document) => {
				const block = document.createElement("div");
				block.textContent = "e";
				document.getElementById("b").prepend(block);
			},
			(document) => document.getElementById("g").style.marginTop = "24px",
		],
	);
});

test("a subtree changed while out of the document shows its changes back in it", async () => {
	await replay(
		"<div id=r class=row><div id=a class=box>one <b id=b>two</b></div>" +
			"<textarea id=t>area</textarea><div id=c>three</div></div>",
		[
			(document) => {
				const a = document.getElementById("a");
				const b = document.getElementById("b");
				a.remove();
				b.firstChild.data = "changed text";
				b.className = "ib";
				a.style.width = "87px";
				a.append(document.createElement("p"), "more");
				document.getElementById("r").append(a);
			},
			(document) => {
				const t = document.getElementById("t");
				const c = document.getElementById("c");
				t.remove();
				c.remove();
				t.firstChild.data = "other area";
				c.setAttribute("class", "abs");
				c.firstChild.remove();
				c.append("four five");
				document.getElementById("r").prepend(c, t);
			},
			(document) => {
				const r = document.getElementById("r");
				const a = document.getElementById("a");
				r.remove();
				a.textContent = "fresh";
				r.classList.add("col");
				document.body.append(r);
			},
			(document) => {
				const c = document.getElementById("c");
				const text = c.firstChild;
				text.remove();
				text.data = "moved text";
				c.append(text);
			},
			(document) => {
				const c = document.getElementById("c");
				c.className = "";
				c.innerHTML = "<p>in a <span id=s>span</span> here</p>";
			},
			(document) => {
				const s = document.getElementById("s");
				const p = s.parentNode;
				const after = s.nextSibling;
				s.remove();
				s.firstChild.data = "much longer span";
				p.insertBefore(s, after);
			},
			(document) => {
				const style = document.createElement("style");
				style.textContent = "#c { color: red }";
				document.body.append(style);
			},
			(document) => {
				const style = document.querySelector("body style");
				style.remove();
				style.firstChild.data = "#c { color: blue; padding-left: 14px }";
				document.body.prepend(style);
			},
		],
	);
});

test("a new subtree added, filled, moved into and restyled before a frame lays out as one built whole", async () => {
	const css = `<style>
		.block { display: block } .box { display: inline-block }
		.flex { display: flex } .float { float: right }
	</style>`;
	const show = async (change: ((document: Document) => void) | null) => {
		const terminal = new MockProcess({cols: 30, rows: 12});
		const dom = new TermDOM({
			transport: terminal.transport,
			html: change === null
				? `${css}<p>one <b><i>new <span class="block">split</span>
					<span class="box">old <u class="block">in</u></span></i></b></p>
					<div class="flex"><s><u class="float">far</u>s</s></div>`
				: `${css}<p>one </p><span class="box">old <u>in</u></span>
					<div class="flex"></div>`,
		});
		await nextFrame(dom);
		if (change !== null) {
			change(dom.document);
			await nextFrame(dom);
		}
		const screen = terminal.getScreenContents();
		await dom.dispose();
		return screen;
	};
	const changed = await show((document) => {
		const bold = document.createElement("b");
		document.querySelector("p")!.append(bold);
		bold.innerHTML = "<i>new <span>split</span> </i>";
		const old = document.querySelector(".box")!;
		bold.firstElementChild!.append(old);
		bold.querySelector("span")!.className = "block";
		old.querySelector("u")!.className = "block";
		const flex = document.querySelector(".flex")!;
		flex.innerHTML = "<s><u>far</u>s</s>";
		flex.querySelector("u")!.className = "float";
	});
	expect(changed).toBe(await show(null));
});

test("a node that changes hosts twice before a frame leaves its first slot", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div id=a><span>CC</span></div><div id=b></div>";
	await nextFrame(dom);
	const {document} = dom;
	const moved = document.querySelector("span")!;
	for (const id of ["a", "b"]) {
		document.getElementById(id)!.attachShadow({mode: "open"}).innerHTML =
			"<div>[<slot></slot>]</div>";
	}
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("[CC]");
	document.getElementById("b")!.append(moved);
	await Promise.resolve();
	document.body.append(moved);
	await nextFrame(dom);
	expect(terminal.getScreenContents()).not.toContain("[CC]");
	dom.dispose();
});

test("a box changed while out and put in a new element is drawn as it is now", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<p>top</p><div id=x>old<b>bb</b></div>";
	await nextFrame(dom);
	const {document} = dom;
	const x = document.getElementById("x")!;
	x.remove();
	await Promise.resolve();
	x.lastChild!.remove();
	const wrapper = document.createElement("div");
	document.body.append(wrapper);
	await Promise.resolve();
	wrapper.append(x);
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("old");
	expect(terminal.getScreenContents()).not.toContain("bb");
	dom.dispose();
});

test("a new node or slot whose slot changes before a frame is drawn in the last one", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML = "<div id=host><span slot=a>one</span></div>";
	const host = document.getElementById("host")!;
	const shadow = host.attachShadow({mode: "open"});
	shadow.innerHTML =
		"<div>[<slot name=a></slot>]</div><div>(<slot name=b></slot>)</div>";
	await nextFrame(dom);
	const node = document.createElement("span");
	node.slot = "a";
	node.textContent = "two";
	host.append(node);
	await Promise.resolve();
	node.slot = "b";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("[one]");
	expect(terminal.getScreenContents()).toContain("(two)");
	const slot = document.createElement("slot");
	slot.name = "none";
	shadow.prepend(slot);
	await Promise.resolve();
	slot.name = "a";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("[]");
	dom.dispose();
});

test("a slot added ahead of one with its name takes that slot's nodes", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML = "<div id=host><span slot=a>one</span></div>";
	const shadow = document.getElementById("host")!.attachShadow({mode: "open"});
	shadow.innerHTML = "<div id=first>(</div><div>[<slot name=a></slot>]</div>";
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("[one]");
	const slot = document.createElement("slot");
	slot.name = "a";
	shadow.getElementById("first")!.append(slot);
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("(one");
	expect(terminal.getScreenContents()).toContain("[]");
	slot.remove();
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toContain("[one]");
	dom.dispose();
});

test("text changed while its box is out is drawn when the box is put back", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const html = "<p>top</p><div id=x>old<p>para</p></div>";
	document.body.innerHTML = html;
	await nextFrame(dom);
	for (const [wrapped, text] of [[false, "back"], [true, "wrapped"]] as const) {
		const x = document.getElementById("x")!;
		x.remove();
		await Promise.resolve();
		x.firstChild!.nodeValue = text;
		if (wrapped) {
			const wrapper = document.createElement("div");
			wrapper.append(x);
			document.body.append(wrapper);
		} else {
			document.body.append(x);
		}
		await nextFrame(dom);
		expect(terminal.getScreenContents()).toContain(text);
	}
	expect(terminal.getScreenContents()).not.toContain("back");
	dom.dispose();
});
