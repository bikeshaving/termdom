import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame, scriptReplies} from "./test-utils.js";

function makeApp(html = ""): TermDOM {
	const proc = new MockProcess();
	return new TermDOM({transport: proc.transport, html});
}

function matches(termdom: TermDOM, query: string): boolean {
	return termdom.window.matchMedia(query).matches;
}

test("a light and a dark color scheme block do not both apply", () => {
	const termdom = makeApp(
		"<style>" +
			"@media (prefers-color-scheme: light) { p { color: blue } }" +
			"@media (prefers-color-scheme: dark) { p { color: red } }" +
			"</style><p>x</p>",
	);
	const p = termdom.document.querySelector("p")!;
	expect(termdom.window.getComputedStyle(p).color).toBe("rgb(255, 0, 0)");
	expect(matches(termdom, "(prefers-color-scheme: light)")).toBe(false);
	expect(matches(termdom, "(prefers-color-scheme: dark)")).toBe(true);
	termdom.dispose();
});

test("a feature the engine does not know matches nothing, negated or not", () => {
	const termdom = makeApp();
	expect(matches(termdom, "(unknown-feature)")).toBe(false);
	expect(matches(termdom, "not (unknown-feature)")).toBe(false);
	expect(matches(termdom, "not all and (unknown-feature)")).toBe(false);
	expect(matches(termdom, "(unknown-feature) or (min-width: 0)")).toBe(true);
	expect(matches(termdom, "(unknown-feature) and (min-width: 0)")).toBe(false);
	expect(matches(termdom, "(prefers-color-scheme: blue)")).toBe(false);
	expect(matches(termdom, "not (prefers-color-scheme: blue)")).toBe(false);
	termdom.dispose();
});

test("a query that does not parse is not all, and its list goes on", () => {
	const termdom = makeApp();
	expect(matches(termdom, "(min-width: )")).toBe(false);
	expect(matches(termdom, "(min-width: ), all")).toBe(true);
	termdom.dispose();
});

test("preferences a person has not given are no-preference", () => {
	const termdom = makeApp();
	expect(matches(termdom, "(prefers-reduced-motion)")).toBe(false);
	expect(matches(termdom, "(prefers-reduced-motion: no-preference)")).toBe(
		true,
	);
	expect(matches(termdom, "(prefers-contrast)")).toBe(false);
	expect(matches(termdom, "(forced-colors)")).toBe(false);
	expect(matches(termdom, "(forced-colors: none)")).toBe(true);
	termdom.dispose();
});

test("em, ic and calc() in a query are measured from the initial font", () => {
	const termdom = makeApp();
	const width = termdom.window.innerWidth;
	expect(matches(termdom, `(width: ${width}em)`)).toBe(true);
	expect(matches(termdom, `(width: ${width / 2}ic)`)).toBe(true);
	expect(matches(termdom, `(width: calc(${width}px - 0px))`)).toBe(true);
	expect(matches(termdom, `(max-width: ${width - 1}em)`)).toBe(false);
	expect(matches(termdom, "(min-width: 10)")).toBe(false);
	termdom.dispose();
});

test("the terminal's shape answers orientation and aspect-ratio", () => {
	const termdom = makeApp();
	const {innerWidth, innerHeight} = termdom.window;
	const landscape = innerWidth > innerHeight;
	expect(matches(termdom, "(orientation: landscape)")).toBe(landscape);
	expect(matches(termdom, "(orientation: portrait)")).toBe(!landscape);
	expect(
		matches(termdom, `(aspect-ratio: ${innerWidth} / ${innerHeight})`),
	).toBe(true);
	expect(matches(termdom, "(min-aspect-ratio: 0/0)")).toBe(false);
	termdom.dispose();
});

test("matchMedia serializes its list, each bad query as not all", () => {
	const termdom = makeApp();
	const media = (query: string) => termdom.window.matchMedia(query).media;
	expect(media("  all , all ")).toBe("all, all");
	expect(media(" ( color   ")).toBe("(color)");
	expect(media("  color ), ( color")).toBe("not all, (color)");
	expect(media(" foo,")).toBe("foo, not all");
	expect(media("(color) and")).toBe("not all");
	expect(media(" ")).toBe("");
	termdom.dispose();
});

test("the color features and screen.colorDepth follow the terminal's colors", () => {
	const answers: Array<[string, number, boolean, boolean, boolean]> = [];
	for (const depth of ["rgb", "256", "ansi"] as const) {
		const proc = new MockProcess({cols: 20, rows: 5});
		const termdom = new TermDOM({transport: proc.transport, colorDepth: depth});
		answers.push([
			depth,
			termdom.window.screen.colorDepth,
			matches(termdom, "(color-index: 256)"),
			matches(termdom, "(color-index: 16)"),
			matches(termdom, "(color-gamut)"),
		]);
		expect(matches(termdom, "(color)")).toBe(true);
		termdom.dispose();
	}
	expect(answers).toEqual([
		["rgb", 24, false, false, true],
		["256", 8, true, false, false],
		["ansi", 4, false, true, false],
	]);
});

test("a dark terminal background is prefers-color-scheme: dark from the first frame", async () => {
	const proc = new MockProcess({cols: 20, rows: 5});
	scriptReplies(proc, [
		{ask: "\x1b]11;?\x1b\\", reply: "\x1b]11;rgb:1e1e/1e1e/2e2e\x1b\\"},
	]);
	const termdom = new TermDOM({transport: proc.transport});
	const schemes: boolean[] = [];
	termdom.window.requestAnimationFrame(() =>
		schemes.push(matches(termdom, "(prefers-color-scheme: dark)")),
	);
	await termdom.attach();
	await nextFrame(termdom);
	expect(schemes).toEqual([true]);
	termdom.dispose();
});

test("the program's stated background stands whatever the terminal says", async () => {
	const proc = new MockProcess({cols: 20, rows: 5});
	scriptReplies(proc, [
		{ask: "\x1b]11;?\x1b\\", reply: "\x1b]11;rgb:ffff/ffff/ffff\x1b\\"},
	]);
	const termdom = new TermDOM({transport: proc.transport, colorScheme: "dark"});
	expect(matches(termdom, "(prefers-color-scheme: dark)")).toBe(true);
	await termdom.attach();
	await nextFrame(termdom);
	expect(matches(termdom, "(prefers-color-scheme: dark)")).toBe(true);
	termdom.dispose();

	const silent = new MockProcess({cols: 20, rows: 5});
	const dark = new TermDOM({transport: silent.transport});
	await dark.attach();
	await nextFrame(dark);
	expect(matches(dark, "(prefers-color-scheme: dark)")).toBe(true);
	dark.dispose();
});

/** A terminal whose background can change, or that says nothing of it. */
async function attachThemed(
	background: string | null,
): Promise<{
	termdom: TermDOM;
	terminal: {background: string | null; asked: number};
	send: (data: string) => Promise<void>;
	changes: boolean[];
	color: () => string;
}> {
	const proc = new MockProcess({cols: 20, rows: 5});
	const terminal = {background, asked: 0};
	scriptReplies(proc, [
		{
			ask: "\x1b]11;?\x1b\\",
			get reply() {
				terminal.asked++;
				return terminal.background &&
					`\x1b]11;rgb:${terminal.background}\x1b\\`;
			},
		},
		{ask: "\x1b[c", reply: "\x1b[?62c"},
	]);
	const termdom = new TermDOM({
		transport: proc.transport,
		html:
			"<style>:root { color-scheme: light dark }" +
			"p { color: light-dark(#ff0000, #0000ff) }</style><p>x</p>",
	});
	const changes: boolean[] = [];
	termdom.window
		.matchMedia("(prefers-color-scheme: dark)")
		.addEventListener("change", (event) => changes.push(event.matches));
	await termdom.attach();
	await nextFrame(termdom);
	return {
		termdom,
		terminal,
		changes,
		send: async (data) => {
			(proc.stdin as any).simulateResponse(data);
			await new Promise((resolve) => setTimeout(resolve, 30));
			await nextFrame(termdom);
		},
		color: () => {
			const cell = (proc as any).terminal.buffer.active.getLine(0).getCell(0);
			return cell.getFgColor().toString(16).padStart(6, "0");
		},
	};
}

const DARK = "1e1e/1e1e/2e2e";
const LIGHT = "ffff/ffff/ffff";

test("a theme the terminal announces is asked about and followed", async () => {
	const {termdom, terminal, changes, send, color} = await attachThemed(DARK);
	expect(color()).toBe("0000ff");
	terminal.background = LIGHT;
	await send("\x1b[?997;2n");
	expect(changes).toEqual([false]);
	expect(color()).toBe("ff0000");
	// The background is what counts, as where a terminal has one theme.
	await send("\x1b[?997;1n");
	expect(changes).toEqual([false]);
	terminal.background = DARK;
	await send("\x1b[?997;1n");
	expect(changes).toEqual([false, true]);
	expect(color()).toBe("0000ff");
	termdom.dispose();
});

test("a frame follows the terminal's theme with the page", async () => {
	const {termdom, terminal, send, color} = await attachThemed(DARK);
	termdom.document.body.innerHTML =
		"<iframe style='display: block; border: 0; width: 10ch; height: 2em' srcdoc=\"" +
		"<style>body { margin: 0; color: #0000ff }" +
		"@media (prefers-color-scheme: light) { body { color: #ff0000 } }</style>x\"></iframe>";
	const frame = termdom.document.querySelector("iframe")!;
	await new Promise((resolve) => frame.addEventListener("load", resolve));
	await nextFrame(termdom);
	const changes: boolean[] = [];
	frame.contentWindow!
		.matchMedia("(prefers-color-scheme: dark)")
		.addEventListener("change", (event) => changes.push(event.matches));
	expect(color()).toBe("0000ff");
	terminal.background = LIGHT;
	await send("\x1b[?997;2n");
	expect(color()).toBe("ff0000");
	expect(changes).toEqual([false]);
	termdom.dispose();
});

test("a background asked for on focus is waited for before the terminal is let go", async () => {
	const proc = new MockProcess({cols: 20, rows: 5});
	const reply = "\x1b]11;rgb:1e1e/1e1e/2e2e\x1b\\";
	const replies = [{ask: "\x1b]11;?\x1b\\", reply: reply as string | null}];
	scriptReplies(proc, replies);
	const termdom = new TermDOM({transport: proc.transport});
	await termdom.attach();
	await nextFrame(termdom);
	replies[0].reply = null;
	(proc.stdin as any).simulateResponse("\x1b[I");
	await new Promise((resolve) => setTimeout(resolve, 0));
	let done = false;
	const disposed = Promise.resolve(termdom.dispose()).then(() => done = true);
	await new Promise((resolve) => setTimeout(resolve, 60));
	expect(done).toBe(false);
	(proc.stdin as any).simulateResponse(reply);
	await disposed;
});

test("a terminal that attaches later is asked when it gains focus", async () => {
	const {termdom, terminal, changes, send, color} = await attachThemed(null);
	expect(color()).toBe("0000ff");
	terminal.background = LIGHT;
	await send("\x1b[I");
	expect(changes).toEqual([false]);
	expect(color()).toBe("ff0000");
	const {asked} = terminal;
	await send("\x1b[O");
	expect(terminal.asked).toBe(asked);
	termdom.dispose();
});

test("an announced theme stands where the background is not told", async () => {
	const {termdom, changes, send} = await attachThemed(null);
	await send("\x1b[?997;2n");
	for (let waited = 0; changes.length === 0 && waited < 5000; waited += 50) {
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	expect(changes).toEqual([false]);
	termdom.dispose();
});

test("colorScheme takes auto, light or dark, and throws on anything else", () => {
	for (const scheme of ["auto", "light", "dark"] as const) {
		new TermDOM({
			transport: new MockProcess({cols: 20, rows: 5}).transport,
			colorScheme: scheme,
		}).dispose();
	}
	expect(() =>
		new TermDOM({
			transport: new MockProcess({cols: 20, rows: 5}).transport,
			colorScheme: "blue" as "dark",
		}),
	).toThrow(TypeError);
});

test("scripting and prefers-reduced-motion follow the options the page was made with", () => {
	const html =
		"<style>p { color: rgb(1, 2, 3) }" +
		" @media (scripting: none) { p { color: rgb(255, 0, 0) } }" +
		" @media (scripting: enabled) { p { color: rgb(0, 0, 255) } }" +
		" @media (prefers-reduced-motion: reduce) { p { font-weight: bold } }</style><p>x</p>";
	const color = (dom: TermDOM) => {
		const p = dom.document.querySelector("p")!;
		return [
			dom.window.getComputedStyle(p).color,
			dom.window.getComputedStyle(p).fontWeight,
			dom.window.matchMedia("(scripting: none)").matches,
		];
	};
	const plain = new TermDOM({html});
	expect(color(plain)).toEqual(["rgb(255, 0, 0)", "400", true]);
	const scripted = new TermDOM({html, scripting: "enabled"});
	expect(color(scripted)).toEqual(["rgb(0, 0, 255)", "400", false]);
	const forbidden = new TermDOM({
		html,
		scripting: "enabled",
		csp: "script-src 'none'",
	});
	expect(color(forbidden)[0]).toBe("rgb(255, 0, 0)");
	const reduced = new TermDOM({html, reducedMotion: "reduce"});
	expect(color(reduced)[1]).toBe("700");
	for (const dom of [plain, scripted, forbidden, reduced]) {
		dom.dispose();
	}
});

test("scripting and reducedMotion take their media feature's values, and throw on anything else", () => {
	for (const scripting of ["none", "enabled"] as const) {
		new TermDOM({scripting}).dispose();
	}
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		new TermDOM({reducedMotion}).dispose();
	}
	expect(() => new TermDOM({scripting: true as unknown as "enabled"}))
		.toThrow(TypeError);
	expect(() => new TermDOM({reducedMotion: true as unknown as "reduce"}))
		.toThrow(TypeError);
});
