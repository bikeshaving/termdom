/**
 * A child removed from a shadow host leaves the slot that drew it, which
 * the removed node no longer reaches. Only that slot's boxes are derived
 * again, and each frame must draw as a page built with the children left:
 * named slots, a slot falling back to its own content, display: contents
 * slots and slots in nested hosts.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const SHADOW =
	"<style>.a { display: block } .b { display: flex; gap: 1ch } slot[name=c] { display: contents }</style>" +
	"<div class=a>[<slot name=a>none</slot>]</div>" +
	"<div class=b><slot name=b></slot></div>" +
	"<p><slot name=c></slot>|<slot>rest</slot></p>";

const NAMES = ["a", "b", "c", ""];

function *random(seed: number): Generator<number> {
	let state = seed;
	for (;;) {
		state = (state * 1103515245 + 12345) & 0x7fffffff;
		yield state;
	}
}

async function build(
	markup: string,
): Promise<{dom: TermDOM; terminal: MockProcess}> {
	const terminal = new MockProcess({cols: 50, rows: 24});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = markup;
	for (const host of dom.document.querySelectorAll("x-host")) {
		host.attachShadow({mode: "open"}).innerHTML = SHADOW;
	}
	await dom.attach();
	await nextFrame(dom);
	return {dom, terminal};
}

const readScreen = (terminal: MockProcess): string =>
	terminal
		.getPlainText()
		.split("\n")
		.map((line) => line.trimEnd())
		.join("\n")
		.trimEnd();

for (const seed of [1, 2, 3, 4]) {
	test(`children leaving and joining a shadow host draw as a page built with them, seed ${seed}`, async () => {
		const generator = random(seed);
		const pick = (): number => generator.next().value!;
		let next = 0;
		const child = (): string => {
			const name = NAMES[pick() % NAMES.length];
			const slot = name ? ` slot=${name}` : "";
			const nested = pick() % 5 === 0
				? `<x-host><i slot=b>n${next}</i></x-host>`
				: "";
			return `<span id=c${next}${slot}>c${next++}${nested}</span>`;
		};
		let markup = "<x-host>";
		for (let count = 0; count < 8; count++) {
			markup += child();
		}
		markup += "</x-host>";
		const page = await build(markup);
		const host = page.dom.document.querySelector("x-host")!;
		for (let round = 0; round < 16; round++) {
			const children = [...host.children];
			if (children.length > 0 && pick() % 3 !== 0) {
				children[pick() % children.length].remove();
			} else {
				const holder = page.dom.document.createElement("div");
				holder.innerHTML = child();
				const added = holder.firstElementChild!;
				for (const nested of added.querySelectorAll("x-host")) {
					nested.attachShadow({mode: "open"}).innerHTML = SHADOW;
				}
				host.insertBefore(
					added,
					children[pick() % Math.max(1, children.length)] ?? null,
				);
			}
			await nextFrame(page.dom);
			const whole = await build(page.dom.document.body.innerHTML);
			expect({seed, round, screen: readScreen(page.terminal)}).toEqual({
				seed,
				round,
				screen: readScreen(whole.terminal),
			});
			await whole.dom.dispose();
		}
		await page.dom.dispose();
	});
}
