import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess} from "./test-utils.ts";

function create(html: string): TermDOM {
	return new TermDOM({
		transport: new MockProcess({cols: 40, rows: 10}).transport,
		html: `<!DOCTYPE html>${html}`,
	});
}

// Elements with the same names and ancestors are matched once, so each of
// these tells two such elements apart, or changes one after both are matched.
const RED = "rgb(255, 0, 0)";

test("elements alike in name differ by value, place, state and language", () => {
	const {document, window} = create(
		`<style>
		i[title=a], i:first-child, i:lang(fr), b + i, i:has(u), i:empty {
			color: red;
		}
		i[title=c]::before { content: "x" }
	</style>
	<p><i title="b">1</i><i title="a">2</i><i title="b">3</i></p>
	<p><s></s><i lang="fr">4</i><i lang="en">5</i><b></b><i>6</i><i>7</i>
	<i><u>8</u></i><i></i><i title="c">9</i><i title="d">0</i></p>`,
	);
	const items = [...document.querySelectorAll("i")];
	expect(items.map((item) => window.getComputedStyle(item).color === RED))
		.toEqual([
			true,
			true,
			false,
			true,
			false,
			true,
			false,
			true,
			true,
			false,
			false,
		]);
	expect(items.slice(-2).map((item) => item.getBoundingClientRect().width))
		.toEqual([2, 1]);
});

test("an element that moves or changes its names is matched as another kind", () => {
	const {document, window} = create(
		`<style>
		.on i, #here i, [data-x] i, :lang(fr) i { color: red }
	</style>
	<div id="a"><p><i>1</i><i>2</i></p></div><div class="on" id="b"></div>`,
	);
	const a = document.getElementById("a")!;
	const b = document.getElementById("b")!;
	const p = document.querySelector("p")!;
	const isRed = (): boolean[] => [...document.querySelectorAll("i")]
		.map((item) => window.getComputedStyle(item).color === RED);
	const expectRed = (red: boolean): void => expect(isRed()).toEqual([red, red]);
	expectRed(false);
	a.className = "on";
	expectRed(true);
	a.className = "";
	expectRed(false);
	b.append(p);
	expectRed(true);
	a.append(p);
	expectRed(false);
	for (const [
		name,
		value,
	] of [["id", "here"], ["data-x", ""], ["lang", "fr"]]) {
		a.setAttribute(name, value);
		expectRed(true);
		a.removeAttribute(name);
		expectRed(false);
	}
	const style = document.createElement("style");
	style.textContent = "p > i { color: red }";
	document.head.append(style);
	expectRed(true);
	style.remove();
	expectRed(false);
});
