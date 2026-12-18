/**
 * Property test: hosts with open shadow roots, their slots named and
 * not, sheets in them by <style> and adopted, and rules through
 * ::slotted(), :host, :host(), :host-context() and ::part(), over edits
 * that move children between slots, rename them, change hosts and what
 * is around them, attach shadow roots and edit their sheets. Every style,
 * in each tree, must be the one a page built fresh from the same markup
 * gives.
 *
 * The pages are not drawn: layout fails its own check against one made
 * from nothing when slotted content comes, goes or moves to another slot,
 * which is layout's to fix, and a failed frame ends the page. With
 * `SHADOW_LAYOUT=1` each page is drawn between rounds, and those checks
 * run too.
 *
 * CI runs a few cases. `DEEP=1` runs the full set.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "../tests/test-utils.js";

const DEEP = Boolean(process.env.DEEP);
const LAYOUT = Boolean(process.env.SHADOW_LAYOUT);

// Styles are read as the engine reads them, settled by the read.
async function frame(dom: TermDOM): Promise<void> {
	if (LAYOUT) {
		await nextFrame(dom);
	} else {
		await Promise.resolve();
	}
}

const CLASSES = ["a", "b", "c"];
const LIGHT_TAGS = ["b", "i", "span", "em"];
const SLOTS = ["s1", "s2"];
const PARTS = ["p1", "p2"];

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

// What an element assigned to a slot, or a host, is asked.
const ELEMENT_TESTS = [
	"",
	".a",
	".b",
	"b",
	"span",
	"[data-x]",
	":first-child",
	":last-child",
	":nth-child(2)",
	":not(.a)",
	":empty",
	":is(.a + *)",
	":is(.b ~ *)",
	":is(.c *)",
	":has(.a)",
	":has(+ .b)",
	":nth-child(1 of .c)",
];

function elementTest(draw: Draw): string {
	const first = draw.pick(ELEMENT_TESTS);
	const second = draw.pick(ELEMENT_TESTS);
	return draw.chance(20) && /^[.:[]/.test(second) ? first + second : first;
}

function hostTest(draw: Draw): string {
	const test = elementTest(draw).replace(/^(b|span)/, "");
	return test || ".a";
}

function shadowSelector(draw: Draw): string {
	const before = (): string => {
		switch (draw.int(7)) {
			case 0:
				return ":host ";
			case 1:
				return `:host(${hostTest(draw)}) `;
			case 2:
				return `:host-context(${hostTest(draw)}) `;
			case 3:
				return ".w ";
			case 4:
				return `slot[name=${draw.pick(SLOTS)}]`;
			default:
				return "";
		}
	};
	switch (draw.int(5)) {
		case 0:
		case 1:
			return `${before()}::slotted(${elementTest(draw) || "*"})`;
		case 2:
			return draw.pick([
				":host",
				`:host(${hostTest(draw)})`,
				`:host-context(${hostTest(draw)})`,
			]);
		case 3:
			return `${before().replace(/slot\S*/, "")}${
				draw.pick(["p", "span", ".w > *", "[part]"])
			}${draw.pick(["", ":first-child", ".c"])}`;
		default:
			return `${draw.pick(["", ".c ", ":first-child "])}${
				draw.pick(["section", "*", ".a"])
			}${draw.pick(["", ":first-child", ".b"])}::part(${draw.pick(PARTS)})`;
	}
}

function declarations(draw: Draw, index: number): string {
	const all = [
		`color: rgb(${index + 1}, 0, 0)`,
		`--v: ${index + 1}`,
		`font-weight: ${draw.pick([300, 600, 800])}`,
		`margin-left: ${draw.int(3)}px`,
	];
	return all.filter(() => draw.chance(45)).join("; ") || all[0];
}

// Rules for a shadow tree, or with ::part() for the document, which
// takes those alone.
function sheet(draw: Draw, base: number, documentOnly = false): string {
	let css = "";
	for (let index = 0; index < 1 + draw.int(3); index++) {
		let selector = shadowSelector(draw);
		while (documentOnly !== selector.includes("::part")) {
			selector = shadowSelector(draw);
		}
		css += `${selector} { ${declarations(draw, base + index)} } `;
	}
	return css;
}

function lightChild(draw: Draw, document: Document): Element {
	const made = document.createElement(draw.pick(LIGHT_TAGS));
	if (draw.chance(50)) {
		made.className = draw.pick(CLASSES);
	}
	if (draw.chance(50)) {
		made.setAttribute("slot", draw.pick(SLOTS));
	}
	if (draw.chance(15)) {
		made.setAttribute("data-x", "");
	}
	if (draw.chance(20)) {
		const inner = document.createElement("i");
		inner.className = draw.pick(CLASSES);
		made.append(inner);
	} else if (draw.chance(70)) {
		made.textContent = "x";
	}
	return made;
}

function shadowMarkup(draw: Draw, base: number): string {
	const slot = (): string =>
		draw.chance(50)
			? `<slot name=${draw.pick(SLOTS)}></slot>`
			: "<slot></slot>";
	const part = (): string => draw.chance(60) ? ` part=${draw.pick(PARTS)}` : "";
	let markup = draw.chance(80) ? `<style>${sheet(draw, base)}</style>` : "";
	markup += `<div class=w><p${part()}>p</p>${slot()}</div>`;
	if (draw.chance(60)) {
		markup += `<span${part()} class=${draw.pick(CLASSES)}>${slot()}</span>`;
	}
	if (draw.chance(50)) {
		markup += slot();
	}
	return markup;
}

// The adopted sheets' text by host id, which markup does not carry.
type Adopted = Map<string, string>;

let hostCount = 0;

function attach(
	draw: Draw,
	dom: TermDOM,
	host: Element,
	adopted: Adopted,
	base: number,
): void {
	const shadow = host.attachShadow({mode: "open", serializable: true});
	shadow.innerHTML = shadowMarkup(draw, base);
	if (draw.chance(40)) {
		const css = sheet(draw, base + 5);
		adopt(dom, shadow, css);
		adopted.set(host.id, css);
	}
}

function adopt(dom: TermDOM, shadow: ShadowRoot, css: string): void {
	const made = new dom.window.CSSStyleSheet();
	made.replaceSync(css);
	shadow.adoptedStyleSheets = [made];
}

function host(draw: Draw, document: Document): Element {
	const made = document.createElement("section");
	made.id = `h${hostCount++}`;
	if (draw.chance(50)) {
		made.className = draw.pick(CLASSES);
	}
	for (let count = draw.int(4); count > 0; count--) {
		made.append(lightChild(draw, document));
	}
	return made;
}

function read(dom: TermDOM): string {
	const lines: string[] = [];
	const walk = (root: ParentNode, label: string): void => {
		for (const node of root.querySelectorAll("*")) {
			if (node.localName === "style") {
				continue;
			}
			const style = dom.window.getComputedStyle(node);
			lines.push(
				`${label} ${node.localName}${node.id ? `#${node.id}` : ""}.${node.className} ` +
					`${style.color} ${style.fontWeight} ${style.marginLeft} ` +
					style.getPropertyValue("--v"),
			);
			if (node.shadowRoot !== null) {
				walk(node.shadowRoot, `${label}/${node.id}`);
			}
		}
	};
	walk(dom.document.body, "");
	return lines.join("\n");
}

function edit(draw: Draw, dom: TermDOM, adopted: Adopted, base: number): void {
	const {document} = dom;
	const root = document.body.firstElementChild!;
	const hosts = [...root.querySelectorAll("section")];
	const hosting = hosts.filter((each) => each.shadowRoot !== null);
	const children = hosts.flatMap((each) => [...each.children]);
	const child = children.length > 0 ? draw.pick(children) : null;
	const target = hosts.length > 0 ? draw.pick(hosts) : null;
	switch (draw.int(12)) {
		case 0:
			// A child into another host, or among the children of its own.
			if (child && target) {
				target.insertBefore(
					child,
					target.children.length > 0 ? draw.pick([...target.children]) : null,
				);
			}
			break;
		case 1:
			if (child) {
				if (draw.chance(30)) {
					child.removeAttribute("slot");
				} else {
					child.setAttribute("slot", draw.pick(SLOTS));
				}
			}
			break;
		case 2:
			if (target) {
				target.className = draw.chance(30) ? "" : draw.pick(CLASSES);
			}
			break;
		case 3:
			if (child) {
				if (draw.chance(70)) {
					child.className = draw.chance(30) ? "" : draw.pick(CLASSES);
				} else {
					child.toggleAttribute("data-x");
				}
			}
			break;
		case 4:
			if (target && draw.chance(50)) {
				target.insertBefore(
					lightChild(draw, document as unknown as Document),
					target.firstElementChild,
				);
			} else {
				child?.remove();
			}
			break;
		case 5: {
			// Something comes or goes beside a host, or a host does.
			const near = target ?? root;
			if (draw.chance(50)) {
				const made = draw.chance(50)
					? host(draw, document as unknown as Document)
					: document.createElement("p");
				made.className = draw.pick(["", ...CLASSES]);
				near.parentElement!.insertBefore(
					made,
					draw.chance(50) ? near : near.nextSibling,
				);
			} else if (near !== root) {
				(near.previousElementSibling ?? near).remove();
			}
			break;
		}
		case 6: {
			const bare = hosts.filter((each) => each.shadowRoot === null);
			if (bare.length > 0) {
				attach(draw, dom, draw.pick(bare), adopted, base);
			}
			break;
		}
		case 7:
			if (hosting.length > 0) {
				const shadow = draw.pick(hosting).shadowRoot!;
				const styles = [...shadow.querySelectorAll("style")];
				if (styles.length > 0 && draw.chance(50)) {
					const style = draw.pick(styles);
					if (draw.chance(50)) {
						style.remove();
					} else {
						style.textContent = sheet(draw, base);
					}
				} else {
					const style = document.createElement("style");
					style.textContent = sheet(draw, base);
					shadow.prepend(style);
				}
			}
			break;
		case 8:
			if (hosting.length > 0) {
				const chosen = draw.pick(hosting);
				const css = draw.chance(30) ? "" : sheet(draw, base + 5);
				adopt(dom, chosen.shadowRoot!, css);
				adopted.set(chosen.id, css);
			}
			break;
		case 9:
			if (hosting.length > 0) {
				const shadow = draw.pick(hosting).shadowRoot!;
				const inside = [...shadow.querySelectorAll("slot, p, span, div")];
				const chosen = draw.pick(inside);
				if (chosen.localName === "slot") {
					if (draw.chance(50)) {
						chosen.setAttribute("name", draw.pick(SLOTS));
					} else {
						chosen.removeAttribute("name");
					}
				} else if (draw.chance(50)) {
					chosen.setAttribute("part", draw.pick(PARTS));
				} else {
					chosen.className = draw.pick(["", "w", ...CLASSES]);
				}
			}
			break;
		case 10: {
			// An ancestor of hosts, which :host-context() reads.
			const wrappers = [...root.querySelectorAll("div")];
			const wrapper = wrappers.length > 0 && draw.chance(70)
				? draw.pick(wrappers)
				: root;
			wrapper.className = draw.pick(["", ...CLASSES]);
			break;
		}
		default: {
			const styles = [...document.head.querySelectorAll("style")];
			if (styles.length > 0 && draw.chance(50)) {
				draw.pick(styles).remove();
			} else {
				const style = document.createElement("style");
				style.textContent = sheet(draw, base, true);
				document.head.append(style);
			}
		}
	}
}

async function build(
	dom: TermDOM,
	draw: Draw,
	adopted: Adopted,
): Promise<void> {
	const document = dom.document as unknown as Document;
	dom.document.head.innerHTML = `<style>${sheet(draw, 0, true)}</style>`;
	const root = document.createElement("div");
	for (let count = 0; count < 3; count++) {
		const group = document.createElement("div");
		if (draw.chance(50)) {
			group.className = draw.pick(CLASSES);
		}
		for (let hosts = 1 + draw.int(3); hosts > 0; hosts--) {
			if (draw.chance(30)) {
				group.append(document.createElement("p"));
			}
			group.append(host(draw, document));
		}
		root.append(group);
	}
	dom.document.body.append(root as unknown as Node);
	for (const each of root.querySelectorAll("section")) {
		if (draw.chance(80)) {
			attach(draw, dom, each, adopted, 10 + hostCount);
		}
	}
	if (LAYOUT) {
		await dom.attach();
	}
	await frame(dom);
}

async function freshFrom(dom: TermDOM, adopted: Adopted): Promise<TermDOM> {
	const fresh = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 20}).transport,
	});
	fresh.document.head.innerHTML = dom.document.head.innerHTML;
	fresh.document.body.setHTMLUnsafe(
		dom.document.body.getHTML({serializableShadowRoots: true}),
	);
	for (const [id, css] of adopted) {
		const shadow = fresh.document.getElementById(id)?.shadowRoot;
		if (shadow) {
			adopt(fresh, shadow, css);
		}
	}
	if (LAYOUT) {
		await fresh.attach();
	}
	return fresh;
}

const SEEDS = Array.from({length: DEEP ? 80 : 4}, (_, index) => 500 +
	index * 13);

for (const seed of SEEDS) {
	test(`shadow trees over random edits style as a fresh page, seed ${seed}`, async () => {
		const draw = createDraw(seed);
		hostCount = 0;
		const adopted: Adopted = new Map();
		const dom = new TermDOM({
			transport: new MockProcess({cols: 40, rows: 20}).transport,
		});
		await build(dom, draw, adopted);
		for (let round = 0; round < (DEEP ? 30 : 12); round++) {
			const log: string[] = [];
			for (let count = 1 + draw.int(3); count > 0; count--) {
				edit(draw, dom, adopted, 40 + round * 10);
			}
			if (draw.chance(50)) {
				await frame(dom);
			}
			const fresh = await freshFrom(dom, adopted);
			const styles = read(dom);
			const expected = read(fresh);

			if (styles !== expected) {
				log.push(dom.document.head.innerHTML);
				log.push(dom.document.body.getHTML({serializableShadowRoots: true}));
				log.push(JSON.stringify([...adopted]));
			}
			expect({seed, round, styles, log}).toEqual({
				seed,
				round,
				styles: expected,
				log: [],
			});
			await fresh.dispose();
		}
		await dom.dispose();
	});
}
