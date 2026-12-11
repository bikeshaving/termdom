import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {CellGrid, sweepLinks} from "../src/internal/framebuffer.ts";
import {captureRawOutput, MockProcess, nextFrame} from "./test-utils.js";

const OPEN = (id: number, url: string) => `\x1b]8;id=${id};${url}\x1b\\`;
const CLOSE = "\x1b]8;;\x1b\\";

function makeApp(
	html: string,
	cols = 40,
): {terminal: MockProcess; written: () => string; dom: TermDOM} {
	const terminal = new MockProcess({cols, rows: 6});
	const raw = captureRawOutput(terminal);
	const dom = new TermDOM({transport: terminal.transport, hyperlinks: "osc8"});
	dom.document.body.innerHTML = html;
	return {terminal, written: () => withoutLinkPrefix(raw()), dom};
}

// Each TermDOM's link ids start with a random prefix of its own.
function withoutLinkPrefix(output: string): string {
	return output.replace(/\x1b\]8;id=t[0-9a-z]+-/g, "\x1b]8;id=");
}

test("a link's text is wrapped in an OSC 8 hyperlink", async () => {
	const {written, dom} =
		makeApp("see <a href=\"https://example.com/docs\">the docs</a> now");
	await nextFrame(dom);
	const output = written();
	expect(output).toContain(OPEN(1, "https://example.com/docs"));
	const open = output.indexOf(OPEN(1, "https://example.com/docs"));
	const close = output.indexOf(CLOSE, open);
	expect(close).toBeGreaterThan(open);
	expect(output.slice(open, close)).toContain("the docs");
	expect(output.slice(open, close)).not.toContain("now");
	dom.dispose();
});

test("a link wrapped across lines keeps one id", async () => {
	const {written, dom} = makeApp(
		"<a href=\"https://example.com/\">one two three four five six</a>",
		12,
	);
	await nextFrame(dom);
	const output = written();
	const opens = output.match(/\x1b\]8;id=(\d+);/g) ?? [];
	expect(opens.length).toBeGreaterThanOrEqual(2);
	expect(new Set(opens).size).toBe(1);
	dom.dispose();
});

test("a placeholder anchor, a fragment and a relative URL link nothing", async () => {
	const {written, dom} = makeApp(
		"<a>plain</a> <a href=\"#top\">frag</a> <a href=\"page.html\">rel</a>",
	);
	await nextFrame(dom);
	expect(written()).not.toContain("\x1b]8;");
	dom.dispose();
});

test("a file, a script and an overlong URL link nothing", async () => {
	const long = `https://example.com/${"a".repeat(2100)}`;
	const {written, dom} = makeApp(
		"<a href=\"file:///etc/passwd\">file</a> " +
			"<a href=\"ftp://example.com/\">ftp</a> " +
			"<a href=\"javascript:void 0\">js</a> " +
			`<a href="${long}">long</a>`,
	);
	await nextFrame(dom);
	expect(written()).not.toContain("\x1b]8;");
	dom.dispose();
});

test("URLs no cell links to are forgotten once there are many", () => {
	const grid = new CellGrid(1, 2);
	for (let index = 0; index < 2000; index++) {
		grid.setCell(0, "x", {link: `https://example.com/${index}`});
	}
	grid.setCell(1, "y", {link: "https://example.com/0"});
	sweepLinks(grid);
	expect([...grid.links.urls.values()].sort()).toEqual([
		"https://example.com/0",
		"https://example.com/1999",
	]);
	expect(grid.links.urls.get(grid.link[0])).toBe("https://example.com/1999");
});

test("a relative URL resolves against the document URL", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const written = captureRawOutput(terminal);
	const dom = new TermDOM({
		transport: terminal.transport,
		url: "https://example.com/a/b.html",
		hyperlinks: "osc8",
	});
	dom.document.body.innerHTML = "<a href=\"../c.html\">c</a>";
	await nextFrame(dom);
	expect(withoutLinkPrefix(written())).toContain(
		OPEN(1, "https://example.com/c.html"),
	);
	dom.dispose();
});

test("changing only the href repaints the link", async () => {
	const {written, dom} = makeApp("<a href=\"https://example.com/1\">x</a>");
	await nextFrame(dom);
	const start = written().length;
	dom.document.querySelector("a")!.setAttribute(
		"href",
		"https://example.com/2",
	);
	await nextFrame(dom);
	expect(written().slice(start)).toContain(OPEN(2, "https://example.com/2"));
	dom.dispose();
});

test("the document printed on exit keeps its links", async () => {
	const {written, dom} =
		makeApp("<div>a</div><div><a href=\"https://example.com/\">link</a></div>");
	await nextFrame(dom);
	const start = written().length;
	await dom.dispose();
	const printed = written().slice(start);
	expect(printed).toContain(OPEN(1, "https://example.com/"));
	expect(printed).toContain(CLOSE);
});

test("links are hyperlinks only when the hyperlinks option asks", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const written = captureRawOutput(terminal);
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<a href=\"https://example.com/\">x</a>";
	await nextFrame(dom);
	expect(written()).not.toContain("\x1b]8;");
	dom.dispose();
	expect(() => new TermDOM({hyperlinks: "yes" as "osc8"})).toThrow(
		new TypeError('hyperlinks must be "none" or "osc8"'),
	);
});

test("each TermDOM's link ids are its own", async () => {
	const ids = new Set<string>();
	for (let i = 0; i < 2; i++) {
		const terminal = new MockProcess({cols: 40, rows: 6});
		const written = captureRawOutput(terminal);
		const dom =
			new TermDOM({transport: terminal.transport, hyperlinks: "osc8"});
		dom.document.body.innerHTML = "<a href=\"https://example.com/\">x</a>";
		await nextFrame(dom);
		const id = /\x1b\]8;id=([^;]+);/.exec(written())![1];
		expect(id).toMatch(/^[0-9a-z-]+$/);
		ids.add(id);
		dom.dispose();
	}
	expect(ids.size).toBe(2);
});

test("a mailto link keeps its addresses, subject and body, and nothing else", async () => {
	const cases: Array<[string, string | null]> = [
		["mailto:a@example.com", "mailto:a@example.com"],
		[
			"mailto:a@example.com?subject=Hi%20there&body=Line&attach=~/.ssh/id_rsa&bcc=evil@example.com",
			"mailto:a@example.com?subject=Hi%20there&body=Line",
		],
		[
			"mailto:a@example.com?att%61ch=/etc/passwd&Subject=x&SUBJECT=y",
			"mailto:a@example.com?subject=y",
		],
		[
			"mailto:a@example.com,b@example.org?cc=c@example.net",
			"mailto:a@example.com,b@example.org",
		],
		["mailto:a@b%C3%BCcher.example", "mailto:a@xn--bcher-kva.example"],
		[
			"mailto:a'b@example.com?body=it's",
			"mailto:a%27b@example.com?body=it%27s",
		],
		["mailto:", null],
		["mailto:?subject=x", null],
		["mailto:not an address", null],
	];
	for (const [href, expected] of cases) {
		const {written, dom} = makeApp(`<a href="${href}">mail</a>`);
		await nextFrame(dom);
		const output = written();
		if (expected === null) {
			expect(output).not.toContain("\x1b]8;id=");
		} else {
			expect(output).toContain(OPEN(1, expected));
		}
		dom.dispose();
	}
});

test("a URL with a user name or password links nothing", async () => {
	for (const href of [
		"https://bank.example@evil.example/",
		"https://user:pass@example.com/",
	]) {
		const {written, dom} = makeApp(`<a href="${href}">bank</a>`);
		await nextFrame(dom);
		expect(written()).not.toContain("\x1b]8;id=");
		dom.dispose();
	}
});
