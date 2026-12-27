/**
 * Property test: random trees of blocks, inlines, flex and grid
 * containers, tables, positioned and floated boxes, scrollers and shadow
 * trees with slots, over random edits to their styles, text, classes and
 * tree, must lay out and paint as a page built fresh from the same
 * markup: every element's box, scroll size and the whole screen. The
 * engine checks each frame's layout and repaint against ones made from
 * nothing too.
 *
 * CI runs a few cases. `DEEP=1` runs the full set.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "../tests/test-utils.js";

const DEEP = Boolean(process.env.DEEP);

function *random(seed: number): Generator<number> {
	let state = seed >>> 0;
	for (;;) {
		state = (state + 0x6d2b79f5) >>> 0;
		let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		yield (mixed ^ (mixed >>> 14)) >>> 0;
	}
}

interface Draw {
	int(below: number): number;
	pick<T>(items: readonly T[]): T;
	chance(percent: number): boolean;
}

function createDraw(seed: number): Draw {
	const generator = random(seed);
	const int = (below: number): number => generator.next().value! % below;
	return {
		int,
		pick: (items) => items[int(items.length)],
		chance: (percent) => int(100) < percent,
	};
}

// Tags the parser nests as written, so markup builds the same tree again.
const TAGS = ["div", "span", "em", "b", "section"];
const CLASSES = ["a", "b", "c", "d"];
const SHEET = `
	.a { display: flex; gap: 1ch }
	.b { width: 50%; padding-left: 1ch }
	.c { float: left; width: 6ch }
	.d { display: grid; grid-template-columns: 1fr 2fr }
	section { border: 1px solid }
`;

// Each property, with the values drawn for it.
const PROPERTIES: Array<[string, string[]]> = [
	[
		"display",
		[
			"block",
			"inline",
			"inline-block",
			"flex",
			"grid",
			"table",
			"table-row",
			"table-cell",
			"none",
			"contents",
			"list-item",
		],
	],
	["width", ["5ch", "12ch", "50%", "auto", "min-content", "max-content"]],
	["height", ["1em", "3em", "auto"]],
	["padding-left", ["0", "1ch", "2ch"]],
	["margin-top", ["0", "1em", "-1em", "-1px"]],
	["margin-bottom", ["0", "-1px"]],
	["margin-left", ["0", "-1px"]],
	["position", ["static", "relative", "absolute", "fixed", "sticky"]],
	["top", ["0", "1em", "auto"]],
	["left", ["0", "2ch", "auto"]],
	["float", ["none", "left", "right"]],
	["clear", ["none", "both"]],
	["overflow", ["visible", "hidden", "scroll", "auto"]],
	["flex-direction", ["row", "column", "row-reverse"]],
	["flex-grow", ["0", "1", "2"]],
	["flex-wrap", ["nowrap", "wrap"]],
	["grid-template-columns", ["1fr 1fr", "4ch auto", "repeat(3, 1fr)"]],
	["white-space", ["normal", "nowrap", "pre"]],
	["text-align", ["left", "center", "right"]],
	["writing-mode", ["horizontal-tb"]],
	["box-sizing", ["content-box", "border-box"]],
	["border", ["none", "1px solid"]],
	["border-top", ["none", "1px solid"]],
	["border-bottom", ["none", "1px solid"]],
];

const WORDS = ["a", "bb", "ccc dd", "eeee ffff gg", "h i j k l m n o p"];

function style(draw: Draw): string {
	const parts: string[] = [];
	for (let count = draw.int(4); count > 0; count--) {
		const [name, values] = draw.pick(PROPERTIES);
		parts.push(`${name}: ${draw.pick(values)}`);
	}
	return parts.join("; ");
}

function element(draw: Draw, document: Document, depth: number): Element {
	const tag = draw.pick(TAGS);
	const made = document.createElement(tag);
	if (draw.chance(40)) {
		made.className = draw.pick(CLASSES);
	}
	if (draw.chance(60)) {
		made.setAttribute("style", style(draw));
	}
	if (draw.chance(20)) {
		made.setAttribute("slot", "s");
	}
	if (depth > 0 && draw.chance(60)) {
		for (let count = 1 + draw.int(3); count > 0; count--) {
			if (draw.chance(30)) {
				made.append(draw.pick(WORDS));
			}
			made.append(element(draw, document, depth - 1));
		}
	} else {
		made.textContent = draw.pick(WORDS);
	}
	return made;
}

function attach(made: Element): void {
	const shadow = made.attachShadow({mode: "open", serializable: true});
	shadow.innerHTML =
		"<div style=\"padding-left: 1ch\"><slot></slot></div><span><slot name=s></slot></span>";
}

function attachHosts(root: ParentNode): void {
	for (const host of root.querySelectorAll("section")) {
		if (host.shadowRoot === null) {
			attach(host);
		}
	}
}

function everyElement(document: Document): Element[] {
	const out: Element[] = [];
	const walk = (root: ParentNode): void => {
		for (const each of root.querySelectorAll("*")) {
			out.push(each);
			if (each.shadowRoot !== null) {
				walk(each.shadowRoot);
			}
		}
	};
	walk(document.body);
	return out;
}

function read(dom: TermDOM): string {
	return everyElement(dom.document as unknown as Document).map((node) => {
		const rect = node.getBoundingClientRect();
		return `${node.localName}.${node.className} ${rect.x},${rect.y} ` +
			`${rect.width}x${rect.height} ${node.scrollWidth}x${node.scrollHeight}`;
	}).join("\n");
}

function edit(draw: Draw, dom: TermDOM): void {
	const document = dom.document as unknown as Document;
	const root = document.getElementById("r")!;
	const nodes = everyElement(document).filter((node) =>
		root.contains(node) && node !== root);
	const target = nodes.length > 0 ? draw.pick(nodes) : root;
	switch (draw.int(9)) {
		case 0: {
			const [name, values] = draw.pick(PROPERTIES);
			(target as HTMLElement).style.setProperty(name, draw.pick(values));
			break;
		}
		case 1:
			target.removeAttribute("style");
			break;
		case 2:
			target.className = draw.chance(30) ? "" : draw.pick(CLASSES);
			break;
		case 3: {
			const text = [...target.childNodes].find((node) =>
				node.nodeType === node.TEXT_NODE);
			if (text) {
				text.textContent = draw.pick(WORDS);
			} else {
				target.append(draw.pick(WORDS));
			}
			break;
		}
		case 4: {
			const made = element(draw, document, 1);
			attachHosts(made);
			if (made.localName === "section") {
				attach(made);
			}
			target.insertBefore(made, draw.chance(50) ? target.firstChild : null);
			break;
		}
		case 5:
			if (target !== root) {
				target.remove();
			}
			break;
		case 6: {
			const to = draw.pick([root, ...nodes]);
			if (target !== root && !target.contains(to)) {
				to.insertBefore(target, draw.chance(50) ? to.firstChild : null);
			}
			break;
		}
		case 7:
			if (target.hasAttribute("slot")) {
				target.removeAttribute("slot");
			} else {
				target.setAttribute("slot", "s");
			}
			break;
		default:
			(target as HTMLElement).style.setProperty(
				"display",
				draw.pick(PROPERTIES[0][1]),
			);
	}
}

// Half the seeds measure cells in pixels, where a thin border takes a cell
// and a negative margin overlaps two of them.
type CellSize = "unit" | {width: number; height: number};
const CELL_SIZES: CellSize[] = ["unit", {width: 8, height: 16}];

async function freshFrom(
	dom: TermDOM,
	cellSize: CellSize,
): Promise<{fresh: TermDOM; terminal: MockProcess}> {
	const terminal = new MockProcess({cols: 40, rows: 20});
	const fresh = new TermDOM({transport: terminal.transport, cellSize});
	fresh.document.head.innerHTML = dom.document.head.innerHTML;
	fresh.document.body.setHTMLUnsafe(
		dom.document.body.getHTML({serializableShadowRoots: true}),
	);
	await fresh.attach();
	await nextFrame(fresh);
	return {fresh, terminal};
}

const SEEDS = Array.from({length: DEEP ? 60 : 3}, (_, index) => 7000 +
	index * 17);

for (const [index, seed] of SEEDS.entries()) {
	const cellSize = CELL_SIZES[index % 2];
	test(`random layouts over random edits lay out and paint as a fresh page, seed ${seed}`, async () => {
		const draw = createDraw(seed);
		const terminal = new MockProcess({cols: 40, rows: 20});
		const dom = new TermDOM({transport: terminal.transport, cellSize});
		const document = dom.document as unknown as Document;
		dom.document.head.innerHTML = `<style>${SHEET}</style>`;
		const root = document.createElement("div");
		root.id = "r";
		for (let count = 2 + draw.int(3); count > 0; count--) {
			root.append(element(draw, document, 2));
		}
		dom.document.body.append(root as unknown as Node);
		attachHosts(root);
		// A failed case's pages are disposed, or their frames report into
		// the next case.
		const pages = [dom];
		try {
			await dom.attach();
			await nextFrame(dom);
			for (let round = 0; round < (DEEP ? 24 : 10); round++) {
				for (let count = 1 + draw.int(3); count > 0; count--) {
					edit(draw, dom);
				}
				await nextFrame(dom);
				const {fresh, terminal: freshTerminal} = await freshFrom(dom, cellSize);
				pages.push(fresh);
				const markup =
					dom.document.body.getHTML({serializableShadowRoots: true});
				expect(fresh.document.body.getHTML({serializableShadowRoots: true}))
					.toBe(markup);
				const boxes = read(dom);
				const freshBoxes = read(fresh);
				const screen = terminal.getScreenContents();
				const freshScreen = freshTerminal.getScreenContents();
				if (boxes !== freshBoxes || screen !== freshScreen) {
					throw new Error(
						`seed ${seed} round ${round} in\n${markup}\n` +
							(boxes === freshBoxes
								? `screen\n${screen}\nfresh\n${freshScreen}`
								: `boxes\n${boxes}\nfresh\n${freshBoxes}`),
					);
				}
				await pages.pop()!.dispose();
			}
		} finally {
			for (const page of pages) {
				await page.dispose();
			}
		}
	});
}
