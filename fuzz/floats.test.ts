/**
 * A differential fuzzer for floats. A random page with floats takes random
 * changes of the kinds pages make, and after each one every element's box
 * and the whole-page paint must equal those of the same markup built fresh.
 * Frames that repaint only some rows are checked against whole ones by the
 * painter under test.
 *
 * FLOAT_FUZZ_SEED picks the first seed, FLOAT_FUZZ_CASES the number of
 * pages (one replays a seed), and FLOAT_FUZZ_MS the time to spend when no
 * count is given; FLOAT_FUZZ_KEEP_GOING=1 reports every failing seed.
 */
import {appendFileSync} from "node:fs";

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {framePainted} from "../src/internal/dom.ts";
import {encodePNG} from "../src/internal/imagecodecs.ts";
import {MockProcess, until} from "../tests/test-utils.js";

const SEED = Number(process.env.FLOAT_FUZZ_SEED ?? 1);
const CASES = process.env.FLOAT_FUZZ_CASES === undefined
	? Infinity
	: Number(process.env.FLOAT_FUZZ_CASES);
const BUDGET = Number(process.env.FLOAT_FUZZ_MS ?? 20000);
const KEEP_GOING = process.env.FLOAT_FUZZ_KEEP_GOING === "1";
const STEPS = 6;
const CELL = {width: 8, height: 16};

const frameErrors: unknown[] = [];
let mismatched = 0;
let lastSteps = {html: "", cols: 0, steps: [] as string[]};

const SHEET =
	"<style>body{margin:0}p{margin:0}" +
	".k1{float:left;width:48px}.k2{clear:both}.k3{float:right;height:32px}" +
	".k4{display:flow-root}.k5{margin:0 auto;width:64px}</style>";

const PNGS = new Map<string, string>();

function png(width: number, height: number): string {
	const key = `${width}x${height}`;
	let url = PNGS.get(key);
	if (url === undefined) {
		const data = new Uint8ClampedArray(width * height * 4).fill(200);
		let binary = "";
		for (const byte of encodePNG({width, height, data})) {
			binary += String.fromCharCode(byte);
		}
		url = `data:image/png;base64,${btoa(binary)}`;
		PNGS.set(key, url);
	}
	return url;
}

class Random {
	state: number;
	constructor(state: number) {
		this.state = state;
	}

	next(): number {
		let t = (this.state = (this.state + 0x6d2b79f5) | 0);
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	}

	int(n: number): number {
		return Math.floor(this.next() * n);
	}

	chance(p: number): boolean {
		return this.next() < p;
	}

	pick<T>(list: readonly T[]): T {
		return list[this.int(list.length)];
	}
}

const WORDS = ["a", "bb", "ccc", "dddd", "eeeee", "ffffffffff"];
const SIDES = ["left", "right"] as const;
const CLEARS = ["none", "left", "right", "both"] as const;

class Generator {
	ids: number;
	random: Random;
	constructor(random: Random) {
		this.ids = 0;
		this.random = random;
	}

	words(): string {
		const r = this.random;
		return Array.from({length: 1 + r.int(10)}, () => r.pick(WORDS)).join(" ");
	}

	length(): string {
		return `${this.random.int(16) * 8}px`;
	}

	margin(): string {
		const r = this.random;
		return r.pick(["0", "8px", "-8px", "-16px", "auto", "16px"]);
	}

	floatStyle(): string {
		const r = this.random;
		const styles = [`float:${r.pick(SIDES)}`];
		if (r.chance(0.7)) {
			styles.push(`width:${this.length()}`);
		}
		if (r.chance(0.6)) {
			styles.push(`height:${r.int(4) * 16}px`);
		}
		if (r.chance(0.3)) {
			styles.push(`clear:${r.pick(CLEARS)}`);
		}
		if (r.chance(0.3)) {
			styles.push(
				`margin-${r.pick(["left", "right", "top"])}:${this.margin()}`,
			);
		}
		if (r.chance(0.2)) {
			styles.push(
				`display:${r.pick(["inline-block", "flex", "flow-root", "table", "inline-flex"])}`,
			);
		}
		return styles.join(";");
	}

	id(): string {
		return `n${this.ids++}`;
	}

	inline(depth: number): string {
		const r = this.random;
		const roll = r.int(10);
		if (roll < 4 || depth > 3) {
			return this.words() + " ";
		}
		if (roll === 4) {
			return `<span id=${this.id()} style='${this.floatStyle()}'>${this.words()}</span>`;
		}
		if (roll === 5) {
			const size = r.chance(0.5)
				? `width:${this.length()};height:${r.int(4) * 16}px`
				: "";
			const float = r.chance(0.5) ? `float:${r.pick(SIDES)};` : "";
			return `<img id=${this.id()} alt=pic style='${float}${size}'>`;
		}
		if (roll === 6) {
			const float = r.chance(0.6) ? `float:${r.pick(SIDES)}` : "";
			return r.pick([
				`<button id=${this.id()} style='${float}'>go</button>`,
				`<input id=${this.id()} size=3 style='${float}'>`,
				`<span id=${this.id()} style='display:inline-block;${float};width:${this.length()}'>${this.words()}</span>`,
			]);
		}
		if (roll === 7) {
			return `<b id=${this.id()}>${this.inline(depth + 1)}${this.inline(depth + 1)}</b>`;
		}
		if (roll === 8) {
			return `<span id=${this.id()} style='display:inline-block;width:${this.length()}'>` +
				`${this.inline(depth + 1)}${this.inline(depth + 1)}</span>`;
		}
		return "<br>";
	}

	paragraph(depth: number): string {
		let inner = "";
		for (let i = 1 + this.random.int(4); i > 0; i--) {
			inner += this.inline(depth + 1);
		}
		return inner;
	}

	block(depth: number): string {
		const r = this.random;
		const roll = r.int(10);
		const id = this.id();
		const clear = r.chance(0.2) ? `clear:${r.pick(CLEARS)};` : "";
		const klass = r.chance(0.2) ? ` class=k${1 + r.int(5)}` : "";
		if (roll < 3 || depth > 2) {
			return `<div id=${id}${klass} style='${clear}'>${this.paragraph(depth)}</div>`;
		}
		if (roll < 6) {
			return `<div id=${id}${klass} style='${this.floatStyle()}'>${this.children(depth)}</div>`;
		}
		if (roll === 6) {
			const root = r.pick([
				"overflow:hidden",
				"display:flow-root",
				"display:inline-block",
				"display:flex",
			]);
			const width = r.chance(0.5) ? `width:${this.length()};` : "";
			return `<div id=${id}${klass} style='${clear}${root};${width}margin-left:${this.margin()}'>${this.children(depth)}</div>`;
		}
		if (roll === 7) {
			return `<table id=${id}><tr><td id=${this.id()}>${this.children(depth)}</td>` +
				`<td id=${this.id()}>${this.words()}</td></tr></table>`;
		}
		if (roll === 8) {
			return `<div id=${id} style='${clear}margin-top:${this.margin()}'>${this.children(depth)}</div>`;
		}
		return `<div id=${id}${klass} style='clear:${r.pick(CLEARS)};height:${r.int(3) * 16}px'></div>`;
	}

	children(depth: number): string {
		let html = "";
		for (let i = 1 + this.random.int(3); i > 0; i--) {
			html += this.block(depth + 1);
		}
		return html;
	}

	page(): string {
		const r = this.random;
		const overflow = r.chance(0.5) ? "overflow:hidden;" : "";
		return `${SHEET}<div id=root style='${overflow}width:${80 + r.int(30) * 8}px'>` +
			`${this.children(0)}</div>`;
	}
}

function mutate(generator: Generator, document: Document): string {
	const r = generator.random;
	const root = document.getElementById("root")!;
	const all = [...root.querySelectorAll<HTMLElement>("[id]")];
	if (all.length === 0) {
		root.insertAdjacentHTML("beforeend", generator.block(0));
		return "insert into empty root";
	}
	const el = r.pick(all);
	const name = `#${el.id}`;
	switch (r.int(11)) {
		case 0:
			el.style.cssFloat = r.pick(["left", "right", "none", ""]);
			return `${name} float ${el.style.cssFloat}`;
		case 1:
			el.style.clear = r.pick(CLEARS);
			return `${name} clear ${el.style.clear}`;
		case 2:
			el.style.width = generator.length();
			return `${name} width ${el.style.width}`;
		case 3:
			el.style.height = `${r.int(5) * 16}px`;
			return `${name} height ${el.style.height}`;
		case 4: {
			const side = r.pick(["Left", "Right", "Top"] as const);
			el.style[`margin${side}`] = generator.margin();
			return `${name} margin${side} ${el.style[`margin${side}`]}`;
		}
		case 5: {
			const html = r.chance(0.5) ? generator.block(1) : generator.inline(1);
			const outside =
				["img", "input", "table", "button"].includes(el.localName);
			const position = el.localName === "td"
				? r.pick(["afterbegin", "beforeend"] as const)
				: outside
				? r.pick(["beforebegin", "afterend"] as const)
				: r.pick(
					["beforebegin", "afterbegin", "beforeend", "afterend"] as const,
				);
			el.insertAdjacentHTML(position, html);
			return `insert ${JSON.stringify(html)} ${position} ${name}`;
		}
		case 6:
			if (el.localName === "td") {
				return "skip";
			}
			el.remove();
			return `remove ${name}`;
		case 7: {
			const text = r.chance(0.3) ? "" : generator.words();
			if (
				el.localName === "img" ||
				el.localName === "input" ||
				el.localName === "table"
			) {
				return "skip";
			}
			if (text === "" && el.firstChild?.nodeType === 3) {
				el.firstChild.remove();
				return `remove text from ${name}`;
			}
			el.append(` ${text}`);
			return `append ${JSON.stringify(text)} to ${name}`;
		}
		case 8: {
			const klass = `k${1 + r.int(5)}`;
			el.classList.toggle(klass);
			return `${name} toggle ${klass}`;
		}
		case 9: {
			const images = [...root.querySelectorAll<HTMLImageElement>("img")];
			if (images.length === 0) {
				return "skip";
			}
			const image = r.pick(images);
			if (r.chance(0.5)) {
				const width = 8 * (1 + r.int(12));
				const height = 16 * (1 + r.int(4));
				image.src = png(width * 2, height * 2);
				return `#${image.id} src ${width}x${height}`;
			}
			image.style.height = `${r.int(5) * 16}px`;
			image.style.width = r.chance(0.5) ? "auto" : generator.length();
			return `#${image.id} size ${image.style.width} ${image.style.height}`;
		}
		default:
			el.style.display = r.pick([
				"block",
				"inline-block",
				"inline",
				"flow-root",
				"inline-flex",
				"none",
				"",
			]);
			return `${name} display ${el.style.display}`;
	}
}

function mount(html: string, cols: number): TermDOM {
	const terminal = new MockProcess({cols, rows: 12});
	const dom = new TermDOM({
		transport: terminal.transport,
		colorDepth: "rgb",
		cellSize: CELL,
	});
	dom.attach();
	dom.document.body.innerHTML = html;
	return dom;
}

// Waited on at once, so a frame that throws rejects here.
async function settle(dom: TermDOM): Promise<void> {
	await framePainted(dom.document);
	const images = [...dom.document.images];
	if (!images.every((image) => image.complete)) {
		await until(() => images.every((image) => image.complete));
		await framePainted(dom.document);
	}
	// A frame an image's load asks for has no waiter, so it throws out of
	// the render loop.
	const error = frameErrors.shift();
	if (error !== undefined) {
		throw error;
	}
}

function snapshot(dom: TermDOM): {boxes: string[]; paint: string} {
	const boxes = [...dom.document.body.querySelectorAll("*")].map((el) => {
		const r = el.getBoundingClientRect();
		return `${el.localName}#${el.id} ${r.x},${r.y} ${r.width}x${r.height}`;
	});
	return {boxes, paint: dom.renderANSI()};
}

function firstDifference(a: string[], b: string[]): string | null {
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		if (a[i] !== b[i]) {
			return `live ${a[i]} / fresh ${b[i]}`;
		}
	}
	return null;
}

async function runCase(seed: number): Promise<string | null> {
	const generator = new Generator(new Random(seed));
	const html = generator.page();
	const cols = 20 + generator.random.int(30);
	const live = mount(html, cols);
	const steps: string[] = [];
	try {
		await settle(live);
		for (let step = 0; step <= STEPS; step++) {
			if (step > 0) {
				steps.push(mutate(generator, live.document));
				await settle(live);
			}
			const markup = live.document.body.innerHTML;
			const fresh = mount(markup, cols);
			try {
				await settle(fresh).catch((error) => {
					throw new Error(`fresh: ${error}`);
				});
				const a = snapshot(live);
				const b = snapshot(fresh);
				if (a.boxes.length !== b.boxes.length) {
					mismatched++;
				}
				if (
					a.boxes.join() !== b.boxes.join() && a.boxes.length === b.boxes.length
				) {
					return `boxes differ: ${firstDifference(a.boxes, b.boxes)}`;
				}
				if (a.boxes.length === b.boxes.length && a.paint !== b.paint) {
					return "whole-page paint differs";
				}
			} finally {
				fresh.dispose();
			}
		}
		return null;
	} catch (error) {
		return String((error as Error).stack ?? error)
			.split("\n")
			.slice(0, 4)
			.join(" / ");
	} finally {
		live.dispose();
		lastSteps = {html, cols, steps};
	}
}

test("floats lay out and paint after random changes as the same markup does fresh", async () => {
	const start = Date.now();
	const failures: string[] = [];
	let cases = 0;
	const listeners = process.listeners("unhandledRejection");
	process.removeAllListeners("unhandledRejection");
	const record = (error: unknown) => frameErrors.push(error);
	process.on("unhandledRejection", record);
	try {
		for (
			let seed = SEED;
			cases < CASES && (CASES !== Infinity || Date.now() - start < BUDGET);
			seed++, cases++
		) {
			if (process.env.FLOAT_FUZZ_LOG) {
				appendFileSync(process.env.FLOAT_FUZZ_LOG, `seed ${seed}\n`);
			}
			const failure = await runCase(seed);
			if (failure !== null && process.env.FLOAT_FUZZ_LOG) {
				appendFileSync(
					process.env.FLOAT_FUZZ_LOG,
					`${JSON.stringify({seed, ...lastSteps})}\n`,
				);
			}
			if (failure !== null) {
				failures.push(
					`seed ${seed} cols ${lastSteps.cols}: ${failure}\n` +
					`html ${lastSteps.html}\nsteps ${lastSteps.steps.join(" | ")}`,
				);
				if (!KEEP_GOING) {
					break;
				}
			}
		frameErrors.length = 0;
		}
	} finally {
		process.off("unhandledRejection", record);
		for (const listener of listeners) {
			process.on("unhandledRejection", listener);
		}
	}
	if (failures.length > 0) {
		throw new Error(
			`${failures.length} of ${cases} cases:\n${failures.join("\n\n")}`,
		);
	}
	if (process.env.FLOAT_FUZZ_LOG) {
		appendFileSync(
			process.env.FLOAT_FUZZ_LOG,
			`${cases} cases, ${mismatched} reparsed differently\n`,
		);
	}
	expect(cases).toBeGreaterThan(0);
});
