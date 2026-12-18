/**
 * Style invalidation over every small case rather than a sample of large
 * ones: every tree of up to three elements with labels from a short
 * list, under sheets that between them hold every selector of one or two
 * compounds from a short grammar, and every single edit of the tree.
 * After each edit and after undoing it, every element's style is read,
 * and the engine checks each read against one made from nothing. A frame
 * closes each tree, which checks what the frame served the same way.
 *
 * SMALL_SCOPE_DEEP=1 takes a longer list of labels and of compounds.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame, throwEngineErrors} from "./test-utils.js";

const DEEP = Boolean(process.env.SMALL_SCOPE_DEEP);

// The classes are toggled, so every label is reached from these.
const LABELS = DEEP
	? ["div", "div class=a", "span class=b", "div class=\"a b\""]
	: ["div class=a", "span class=b"];

const COMPOUNDS = DEEP
	? [
		"*",
		".a",
		".b",
		"span",
		":not(.a)",
		":first-child",
		":last-child",
		":empty",
		":has(.b)",
		":has(+ .b)",
		":is(.a, :first-child)",
		":nth-child(1 of .a)",
		":nth-last-child(1 of :not(.b))",
		":is(:has(.a), .b)",
	]
	: [
		".a",
		":not(.b)",
		":first-child",
		":empty",
		":has(.b)",
		":has(+ .a)",
		":is(.b, :last-child)",
		":nth-child(1 of .a)",
	];

const COMBINATORS = [" ", " > ", " + ", " ~ "];

// Not inherited, so each rule shows only where it matches.
const PROPERTIES = [
	"background-color",
	"border-top-color",
	"border-bottom-color",
	"border-left-color",
	"border-right-color",
	"outline-color",
	"text-decoration-color",
	"column-rule-color",
];

// The shapes of a forest of up to three elements, as the parent of each
// by its index, -1 for the body.
const SHAPES = [
	[-1],
	[-1, -1],
	[-1, 0],
	[-1, -1, -1],
	[-1, 0, -1],
	[-1, -1, 1],
	[-1, 0, 0],
	[-1, 0, 1],
];

function *sheets(): Generator<string> {
	const selectors = [...COMPOUNDS];
	for (const left of COMPOUNDS) {
		for (const combinator of COMBINATORS) {
			for (const right of COMPOUNDS) {
				selectors.push(left + combinator + right);
			}
		}
	}
	for (let from = 0; from < selectors.length; from += PROPERTIES.length) {
		yield selectors
			.slice(from, from + PROPERTIES.length)
			.map((selector, index) =>
				`${selector} { ${PROPERTIES[index]}: rgb(${index + 1}, 0, 0) }`)
			.join("\n");
	}
}

function *trees(): Generator<string> {
	for (const shape of SHAPES) {
		const labels = shape.map(() => 0);
		for (;;) {
			const write = (parent: number): string =>
				shape
					.map((above, index) =>
						above === parent
							? `<${LABELS[labels[index]]} id=n${index}>${write(index)}</${
								LABELS[labels[index]].split(" ")[0]
							}>`
							: "",
					)
					.join("");
			yield write(-1);
			let at = 0;
			while (at < labels.length && ++labels[at] === LABELS.length) {
				labels[at++] = 0;
			}
			if (at === labels.length) {
				break;
			}
		}
	}
}

test(
	"every edit of every small tree restyles what the rules reach",
	async () => {
		const dom = new TermDOM({
			transport: new MockProcess({rows: 6, cols: 20}).transport,
		});
		const {document, window} = dom;
		const style = document.createElement("style");
		document.head.append(style);
		await dom.attach();
		const readAll = (): void => {
			for (const element of document.body.querySelectorAll("*")) {
				const computed = window.getComputedStyle(element);
				for (const property of PROPERTIES) {
					computed.getPropertyValue(property);
				}
			}
		};
		let steps = 0;
		const step = (sheet: string, tree: string, edit: string): void => {
			steps++;
			try {
				readAll();
				throwEngineErrors();
			} catch (error) {
				throw new Error(
					`${edit} in ${tree} under\n${sheet}\n${(error as Error).message}`,
					{cause: error},
				);
			}
		};
		const allTrees = [...trees()];
		for (const sheet of sheets()) {
			style.textContent = sheet;
			for (const tree of allTrees) {
				document.body.innerHTML = tree;
				step(sheet, tree, "built");
				for (const element of [...document.body.querySelectorAll("*")]) {
					for (const name of ["a", "b"]) {
						element.classList.toggle(name);
						step(sheet, tree, `${name} toggled on ${element.id}`);
						element.classList.toggle(name);
						step(sheet, tree, `${name} toggled back on ${element.id}`);
					}
					const added = document.createElement("span");
					added.className = "b";
					element.before(added);
					step(sheet, tree, `a span.b before ${element.id}`);
					element.append(added);
					step(sheet, tree, `the span.b moved into ${element.id}`);
					added.remove();
					step(sheet, tree, `the span.b out of ${element.id}`);
					const parent = element.parentNode!;
					const next = element.nextSibling;
					element.remove();
					step(sheet, tree, `${element.id} removed`);
					parent.insertBefore(element, next);
					step(sheet, tree, `${element.id} back`);
				}
				await nextFrame(dom);
			}
		}
		await dom.dispose();
		expect(steps).toBeGreaterThan(0);
	},
	DEEP ? 7200000 : 600000,
);
