/**
 * A restyle that compares an element's style across a change needs the
 * style from before the change. A write of style, class or id drops the
 * style at once, and a read before the record is handled makes it again
 * from the element as it now is, as does any drop of a style left to be
 * matched at its next read. Each case leaves such a style in the way and
 * compares every element with a document built fresh.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {_} from "../src/internal/slots.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const RED = "rgb(255, 0, 0)";
const PROPS = ["color", "display", "background-color", "font-weight"];

interface Page {
	termdom: TermDOM;
	terminal: MockProcess;
	document: Document;
}

async function mount(css: string, html: string): Promise<Page> {
	const terminal = new MockProcess({cols: 60, rows: 16});
	const termdom = new TermDOM({transport: terminal.transport});
	const document = termdom.document as unknown as Document;
	document.head.innerHTML = `<style>${css}</style>`;
	document.body.innerHTML = html;
	await nextFrame(termdom);
	return {termdom, terminal, document};
}

// The innermost first, so that a read never restyles what is read next.
function describePage({termdom, document}: Page): string[] {
	return [...document.body.querySelectorAll("*")].reverse().map((element) => {
		const style = termdom.window.getComputedStyle(element);
		const values = PROPS.map((name) => style.getPropertyValue(name));
		return `${element.localName}#${element.id} ${values.join(" ")}`;
	});
}

// The page after `change`, read before the frame and after it, is the
// page a fresh document makes of the same markup.
async function expectFresh(
	css: string,
	html: string,
	change: (page: Page) => void | Promise<void>,
): Promise<Page> {
	const page = await mount(css, html);
	let fresh: Page | null = null;
	try {
		await change(page);
		const before = describePage(page);
		fresh = await mount(css, page.document.body.innerHTML);
		const wanted = describePage(fresh);
		expect(before).toEqual(wanted);
		await nextFrame(page.termdom);
		expect(page.terminal.getScreenContents())
			.toBe(fresh.terminal.getScreenContents());
		expect(describePage(page)).toEqual(wanted);
	} catch (error) {
		// A page left behind fails its frames into the tests after it.
		page.termdom.dispose();
		throw error;
	} finally {
		fresh?.termdom.dispose();
	}
	return page;
}

const NESTED =
	"<div id=p><div id=c><span id=g>g<b id=b>b</b></span></div>" +
	"<div id=f><span id=h>h</span></div></div><div id=o>o</div>";

function color({termdom, document}: Page, id: string): string {
	return termdom.window.getComputedStyle(document.getElementById(id)!).color;
}

test("an inline style written after a child's reaches the other children", async () => {
	// The child's record is handled first, and reads the parent's style.
	const page = await expectFresh("", NESTED, ({document}) => {
		document.getElementById("f")!.style.color = "rgb(0, 0, 255)";
		document.getElementById("p")!.style.color = RED;
	});
	expect(color(page, "b")).toBe(RED);
	expect(color(page, "h")).toBe("rgb(0, 0, 255)");
	page.termdom.dispose();
});

test("an inline style set as an attribute after a child's reaches the other children", async () => {
	const page = await expectFresh("", NESTED, ({document}) => {
		document.getElementById("f")!.setAttribute("style", "font-weight: 700");
		document.getElementById("p")!.setAttribute("style", `color: ${RED}`);
	});
	expect(color(page, "b")).toBe(RED);
	expect(color(page, "h")).toBe(RED);
	page.termdom.dispose();
});

test("an inline style written after a class and a child's style reaches the children", async () => {
	const page = await expectFresh(
		".k { background-color: rgb(0, 128, 0) }",
		NESTED,
		({document}) => {
			document.getElementById("p")!.className = "k";
			document.getElementById("f")!.style.fontWeight = "700";
			document.getElementById("p")!.style.color = RED;
		},
	);
	expect(color(page, "b")).toBe(RED);
	page.termdom.dispose();
});

test("an inline display written after a child's makes the boxes of its children again", async () => {
	const page = await expectFresh(
		".c { display: contents }",
		"<div id=p><div class=c id=c><span id=g>g<b id=b>b</b></span></div>" +
			"<div id=f><span id=h>h</span></div></div>",
		async ({termdom, document}) => {
			const parent = document.getElementById("p")!;
			parent.style.display = "flex";
			await nextFrame(termdom);
			document.getElementById("f")!.style.display = "block";
			parent.style.display = "";
		},
	);
	const {termdom, document} = page;
	expect(termdom.window.getComputedStyle(document.getElementById("g")!).display)
		.toBe("inline");
	termdom.dispose();
});

test("an inline style read by a selection before its record reaches the children", async () => {
	const page = await expectFresh("", NESTED, ({termdom, document}) => {
		document.getElementById("p")!.style.color = RED;
		// Reads styles and delivers no records.
		const range = document.createRange();
		range.selectNodeContents(document.getElementById("g")!);
		const selection = termdom.window.getSelection()!;
		selection.removeAllRanges();
		selection.addRange(range);
		void selection.toString();
		selection.removeAllRanges();
	});
	expect(color(page, "b")).toBe(RED);
	expect(color(page, "h")).toBe(RED);
	page.termdom.dispose();
});

const ROWS =
	"<div id=list>" +
	"<p class=row id=r1><span id=s1>1</span></p>" +
	"<p class=row id=r2><span id=s2>2</span></p>" +
	"<p class=row id=r3><span id=s3>3<b id=b3>b</b></span></p>" +
	"</div><div id=other>other</div>";
const ROW_CSS =
	".row:nth-last-child(2) { color: rgb(255, 0, 0) } " +
	".sel { background-color: rgb(0, 0, 255) } " +
	"[data-x] { padding-left: 1ch }";

function row(document: Document, html = "x"): Element {
	const element = document.createElement("p");
	element.className = "row";
	element.innerHTML = html;
	return element;
}

const LATER: Array<[string, (row: HTMLElement) => void]> = [
	["class", (row) => row.classList.add("sel")],
	["attribute", (row) => row.setAttribute("data-x", "1")],
	[
		"id",
		(row) => {
			row.id = "r3x";
		},
	],
	[
		"inline style",
		(row) => {
			row.style.paddingLeft = "1ch";
		},
	],
];

for (const [name, write] of LATER) {
	for (const read of [false, true]) {
		test(`a row left to be matched and then given another ${name} restyles what is under it${read ? ", after a read" : ""}`, async () => {
			const page = await expectFresh(
				ROW_CSS,
				ROWS,
				async ({termdom, document}) => {
					const last = document.getElementById("r3")!;
					document.getElementById("list")!.append(row(document));
					// The append is handled, and the row waits for its next read.
					await Promise.resolve();
					if (read) {
						void termdom.window
							.getComputedStyle(document.getElementById("other")!).color;
					}
					write(last);
				},
			);
			expect(color(page, "s3")).toBe(RED);
			expect(color(page, "b3")).toBe(RED);
			page.termdom.dispose();
		});
	}
}

test("a display never read of the style compared still makes the boxes under contents again", async () => {
	const page = await expectFresh(
		".row:nth-last-child(2) { display: flex } .c { display: contents } " +
			".red { background-color: rgb(255, 0, 0) }",
		"<div id=list>" +
			"<p class=row id=r1><span class=c id=c1><span id=s1>1</span></span></p>" +
			"<p class=row id=r2><span class=c id=c2><span id=s2>2</span></span></p>" +
			"<p class=row id=r3><span class=c id=c3><span id=s3>3</span></span></p>" +
			"</div>",
		({termdom, document}) => {
			const last = document.getElementById("r3")!;
			last.classList.add("red");
			// The style made here is read no display of.
			void termdom.window.getComputedStyle(last).backgroundColor;
			document.getElementById("list")!.append(row(document));
		},
	);
	const {termdom, document} = page;
	expect(
		termdom.window.getComputedStyle(document.getElementById("s3")!).display,
	)
		.toBe("block");
	termdom.dispose();
});

test("a row left to be matched is matched, with what is under it, by a layout read", async () => {
	const {termdom, document} = await mount(
		".row:nth-last-child(2) { padding-left: 3ch; white-space: pre }",
		"<div id=list>" +
			"<p class=row id=r1><span id=s1>1\n1</span></p>" +
			"<p class=row id=r2><span id=s2>2\n2</span></p>" +
			"<p class=row id=r3><span id=s3>3\n3</span></p>" +
			"</div>",
	);
	const [s2, s3] = ["s2", "s3"].map((id) => document.getElementById(id)!);
	expect(s2.getBoundingClientRect().height).toBe(2);
	expect(s3.getBoundingClientRect().height).toBe(1);
	document.getElementById("list")!.append(row(document));
	// Layout runs here, with no frame's checks before it to match the rows.
	const rect = s3.getBoundingClientRect();
	expect(rect.left).toBe(3);
	expect(rect.height).toBe(2);
	expect(s2.getBoundingClientRect().left).toBe(0);
	expect(s2.getBoundingClientRect().height).toBe(1);
	await nextFrame(termdom);
	termdom.dispose();
});

test("a batch that throws is a batch no longer", async () => {
	const {termdom} = await mount("", "<div id=a>a</div>");
	const {cascade} = _(termdom);
	const record = {
		type: "attributes",
		attributeName: "title",
		get target(): Node {
			throw new Error("thrown");
		},
	} as unknown as MutationRecord;
	expect(() => cascade.handleMutations([record])).toThrow("thrown");
	expect(cascade.batching).toBe(false);
	termdom.dispose();
});
