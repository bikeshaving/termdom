import {describe, expect, test} from "@b9g/libuild/test";

import {CSS_SHORTHANDS} from "../src/generated/cssproperties.ts";
import {TermDOM} from "../src/index.ts";
import {getComputedValue} from "../src/internal/cssom.ts";
import {inputDispatched, MockProcess, nextFrame} from "./test-utils.js";

/** This markup in a DOM of its own, over a terminal nothing reads. */
function domFor(html: string): TermDOM {
	return new TermDOM({html, transport: new MockProcess().transport});
}

describe("getComputedStyle - What We Support", () => {
	test("CSS spec defaults", () => {
		const dom = domFor(
			"<!DOCTYPE html><html><body><div id=\"test\"></div></body></html>",
		);
		const element = dom.window.document.getElementById("test")!;
		const styles = dom.window.getComputedStyle(element);

		// Test basic CSS spec defaults (computed values)
		expect(styles.getPropertyValue("margin")).toBe("0px");
		expect(styles.getPropertyValue("padding")).toBe("0px");
		expect(styles.getPropertyValue("border-width")).toBe("0px");
		expect(styles.getPropertyValue("border-style")).toBe("none");
		expect(styles.getPropertyValue("background-color")).toBe(
			"rgba(0, 0, 0, 0)",
		);
		expect(styles.getPropertyValue("color")).toBe("rgb(255, 255, 255)");
		expect(styles.getPropertyValue("font-size")).toBe("1px");
		expect(styles.getPropertyValue("white-space")).toBe("normal");
		expect(styles.getPropertyValue("position")).toBe("static");
		// width and height are resolved-value properties: a rendered box
		// answers with the used length, and a block fills its containing block.
		expect(styles.getPropertyValue("width")).toBe("80px");
		expect(styles.getPropertyValue("height")).toBe("0px");
	});

	test("terminal element defaults", () => {
		const dom = domFor(
			`<!DOCTYPE html>
			<html>
				<body>
					<div id="div"></div>
					<span id="span"></span>
					<ul id="ul"></ul>
					<li id="li"></li>
					<pre id="pre"></pre>
					<strong id="strong"></strong>
					<button id="button"></button>
				</body>
			</html>
		`,
		);

		// Block elements
		expect(
			dom.window
				.getComputedStyle(dom.window.document.getElementById("div")!)
				.getPropertyValue("display"),
		).toBe("block");

		// Inline elements
		expect(
			dom.window
				.getComputedStyle(dom.window.document.getElementById("span")!)
				.getPropertyValue("display"),
		).toBe("inline");
		expect(
			dom.window
				.getComputedStyle(dom.window.document.getElementById("strong")!)
				.getPropertyValue("font-weight"),
		).toBe("700");

		// List elements
		expect(
			dom.window
				.getComputedStyle(dom.window.document.getElementById("ul")!)
				.getPropertyValue("display"),
		).toBe("block");
		expect(
			dom.window
				.getComputedStyle(dom.window.document.getElementById("ul")!)
				.getPropertyValue("padding-left"),
		).toBe("4px");
		expect(
			dom.window
				.getComputedStyle(dom.window.document.getElementById("li")!)
				.getPropertyValue("display"),
		).toBe("list-item");

		// Special elements
		expect(
			dom.window
				.getComputedStyle(dom.window.document.getElementById("pre")!)
				.getPropertyValue("white-space"),
		).toBe("pre");
		expect(
			dom.window
				.getComputedStyle(dom.window.document.getElementById("button")!)
				.getPropertyValue("display"),
		).toBe("inline-block");
		// The button is "[ Label ]": chrome comes from UA ::before/::after
		// bracket rules, not from box properties.
		const button = dom.window.document.getElementById("button")!;
		const buttonStyle = dom.window.getComputedStyle(button);
		expect(buttonStyle.getPropertyValue("border-top-style")).toBe("none");
		expect(
			dom.window
				.getComputedStyle(button, "::before")
				.getPropertyValue("content"),
		).toBe('"[ "');
	});

	test("inline styles override defaults", () => {
		const dom = domFor(
			`<!DOCTYPE html>
			<html>
				<body>
					<div id="test" style="color: red; margin: 10px; display: flex;"></div>
				</body>
			</html>
		`,
		);
		const element = dom.window.document.getElementById("test")!;
		const styles = dom.window.getComputedStyle(element);

		expect(styles.getPropertyValue("color")).toBe("rgb(255, 0, 0)");
		expect(styles.getPropertyValue("margin")).toBe("10px");
		expect(styles.getPropertyValue("display")).toBe("flex");
		// Non-specified properties should still use defaults
		expect(styles.getPropertyValue("padding")).toBe("0px");
	});

	test("CSS keywords - initial", () => {
		const dom = domFor(
			`<!DOCTYPE html>
			<html>
				<body>
					<div id="test" style="color: initial; margin: initial;"></div>
				</body>
			</html>
		`,
		);
		const element = dom.window.document.getElementById("test")!;
		const styles = dom.window.getComputedStyle(element);

		// Should resolve to CSS spec defaults (computed values)
		expect(styles.getPropertyValue("color")).toBe("rgb(255, 255, 255)");
		expect(styles.getPropertyValue("margin")).toBe("0px");
	});

	test("CSS keywords - unset, revert, revert-layer", () => {
		const dom = domFor(
			`<!DOCTYPE html>
			<html>
				<body>
					<div id="test" style="color: unset; margin: revert; padding: revert-layer;"></div>
				</body>
			</html>
		`,
		);
		const element = dom.window.document.getElementById("test")!;
		const styles = dom.window.getComputedStyle(element);

		// Should resolve to defaults (we treat these the same as initial for now)
		expect(styles.getPropertyValue("color")).toBe("rgb(255, 255, 255)");
		expect(styles.getPropertyValue("margin")).toBe("0px");
		expect(styles.getPropertyValue("padding")).toBe("0px");
	});

	test("property inheritance", () => {
		const dom = domFor(
			`<!DOCTYPE html>
			<html>
				<body>
					<div id="parent" style="color: blue; font-size: 16px; margin: 20px;">
						<span id="child"></span>
						<div id="child-with-inherit" style="color: inherit; font-size: inherit;"></div>
					</div>
				</body>
			</html>
		`,
		);

		const child = dom.window.document.getElementById("child")!;
		const childStyles = dom.window.getComputedStyle(child);

		// Inherited properties should inherit from parent
		expect(childStyles.getPropertyValue("color")).toBe("rgb(0, 0, 255)");
		expect(childStyles.getPropertyValue("font-size")).toBe("16px");
		// Non-inherited properties should use their own defaults
		expect(childStyles.getPropertyValue("margin")).toBe("0px");

		const childWithInherit =
			dom.window.document.getElementById("child-with-inherit")!;
		const childWithInheritStyles =
			dom.window.getComputedStyle(childWithInherit);

		// Explicit inherit should work
		expect(childWithInheritStyles.getPropertyValue("color")).toBe(
			"rgb(0, 0, 255)",
		);
		expect(childWithInheritStyles.getPropertyValue("font-size")).toBe("16px");
	});

	test("CSSStyleDeclaration interface compatibility", () => {
		const dom = domFor(
			`<!DOCTYPE html>
			<html>
				<body>
					<div id="test" style="color: red; margin: 10px;"></div>
				</body>
			</html>
		`,
		);
		const element = dom.window.document.getElementById("test")!;
		const styles = dom.window.getComputedStyle(element);

		// Should provide CSSStyleDeclaration-compatible interface
		expect(styles).toBeTruthy();

		// Should have CSSStyleDeclaration methods
		expect(typeof styles.getPropertyValue).toBe("function");
		expect(typeof styles.setProperty).toBe("function");
		expect(typeof styles.removeProperty).toBe("function");

		// Should work with standard CSS properties
		expect(styles.getPropertyValue("color")).toBe("rgb(255, 0, 0)");
		expect(styles.getPropertyValue("margin")).toBe("10px");
	});

	test("box model properties", () => {
		const dom = domFor(
			`<!DOCTYPE html>
			<html>
				<body>
					<div id="test" style="
						margin: 5px 10px 15px 20px;
						padding: 1px 2px 3px 4px;
						border: 2px solid black;
						width: 100px;
						height: 50px;
					"></div>
				</body>
			</html>
		`,
		);
		const element = dom.window.document.getElementById("test")!;
		const styles = dom.window.getComputedStyle(element);

		expect(styles.getPropertyValue("margin")).toBe("5px 10px 15px 20px");
		expect(styles.getPropertyValue("padding")).toBe("1px 2px 3px 4px");
		expect(styles.getPropertyValue("border")).toBe("2px solid rgb(0, 0, 0)");
		// The declared 100 and 50 are border-box lengths (box-sizing starts at
		// border-box here), and the resolved value names the same box.
		expect(styles.getPropertyValue("width")).toBe("100px");
		expect(styles.getPropertyValue("height")).toBe("50px");
	});
});

test("a nonzero length without a unit is invalid and never enters the cascade", async () => {
	// Browsers reject the declaration at parse time, so a lower-priority
	// rule still wins. Coercing to 0 instead would let the bad declaration
	// beat the good one -- which is what this engine used to do, and what
	// silently killed `padding-top: 1` in the examples.
	const terminal = new MockProcess({rows: 6, cols: 30});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = `<style>
		.box { padding-top: 3px; }
		.box { padding-top: 1; }
		.shorthand { padding: 1px 2; }
	</style>`;
	dom.document.body.innerHTML = "<div class=\"box\">B</div><div class=\"shorthand\">S</div>";
	await nextFrame(dom);
	const value = (sel: string, prop: string) => dom.window
		.getComputedStyle(dom.document.querySelector(sel)!)
		.getPropertyValue(prop);

	expect(value(".box", "padding-top")).toBe("3px");
	// A shorthand is invalid as a whole if any component is: neither the
	// good 1px nor the bad 2 survives.
	expect(value(".shorthand", "padding-top")).toBe("0px");
	expect(value(".shorthand", "padding-right")).toBe("0px");
	dom.dispose();
});

test("a corner radius computes to a length pair and does not inherit", async () => {
	const terminal = new MockProcess({rows: 6, cols: 30});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = `<style>
		.cells { border-radius: 2ch; }
		.ellipse { border-radius: 1px 2px / 3px 4px; }
		.percent { border-radius: 50%; }
		.reset { border-radius: 4px; border-radius: 0; }
	</style>`;
	dom.document.body.innerHTML = `<div class="cells">C<span class="child">K</span></div>
		<div class="ellipse">E</div><div class="percent">P</div><div class="reset">R</div>`;
	await nextFrame(dom);
	const value = (sel: string, prop: string) => dom.window
		.getComputedStyle(dom.document.querySelector(sel)!)
		.getPropertyValue(prop);

	// A cell is the terminal's unit of width, so a radius in ch computes to
	// that many px like any other length.
	expect(value(".cells", "border-top-left-radius")).toBe("2px");
	expect(value(".cells", "border-radius")).toBe("2px");
	// Radii are not inherited properties.
	expect(value(".child", "border-top-left-radius")).toBe("0px");

	// An elliptical corner keeps both radii, horizontal first.
	expect(value(".ellipse", "border-top-left-radius")).toBe("1px 3px");
	expect(value(".ellipse", "border-top-right-radius")).toBe("2px 4px");
	// Two values name one diagonal each: bottom-right repeats top-left.
	expect(value(".ellipse", "border-bottom-right-radius")).toBe("1px 3px");
	expect(value(".ellipse", "border-bottom-left-radius")).toBe("2px 4px");
	expect(value(".ellipse", "border-radius")).toBe("1px 2px / 3px 4px");

	// A percentage resolves against the box when something uses it, so it
	// computes as written.
	expect(value(".percent", "border-top-right-radius")).toBe("50%");
	expect(value(".percent", "border-radius")).toBe("50%");

	expect(value(".reset", "border-radius")).toBe("0px");
	dom.dispose();
});

test("bare numbers stay valid where CSS says they are", async () => {
	// Zero needs no unit on any length, and the number-typed properties
	// take bare numbers by spec -- the check is per-property, not a
	// blanket ban on digits.
	const terminal = new MockProcess({rows: 6, cols: 30});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = `<style>
		.zero { padding-top: 0; margin: 0; }
		.numeric { line-height: 2; z-index: 5; flex-grow: 2; font-weight: 700; }
		.units { width: 50%; min-width: 10ch; max-width: 20px; margin: 0 auto; }
	</style>`;
	dom.document.body.innerHTML = "<div class=\"zero\">Z</div><div class=\"numeric\">N</div><div class=\"units\">U</div>";
	await nextFrame(dom);
	const value = (sel: string, prop: string) => dom.window
		.getComputedStyle(dom.document.querySelector(sel)!)
		.getPropertyValue(prop);

	expect(value(".zero", "padding-top")).toBe("0px");
	expect(value(".numeric", "line-height")).toBe("2");
	expect(value(".numeric", "z-index")).toBe("5");
	expect(value(".numeric", "flex-grow")).toBe("2");
	expect(value(".numeric", "font-weight")).toBe("700");
	// width and margin are resolved-value properties: a rendered box reports
	// the used length, which is how these units prove they were accepted.
	expect(value(".units", "width")).toBe("15px");
	expect(value(".units", "min-width")).toBe("10px");
	// `margin: 0 auto` centres the box, and the used margin says by how much.
	expect(value(".units", "margin-left")).toMatch(/^\d+(\.\d+)?px$/);
	dom.dispose();
});

test("min-width applies to ordinary block boxes", async () => {
	// A block container is a COLUMN flex container internally, so `width` is its
	// children's CROSS axis -- and the cross-axis path resolved a definite size
	// without clamping it, so min-width did nothing on most of a document.
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = `<style>
		#narrow { width: 5ch; min-width: 20ch; }
		#wide { width: 30ch; max-width: 5ch; }
	</style>`;
	dom.document.body.innerHTML = "<div id=\"narrow\">a</div><div id=\"wide\">b</div>";

	await nextFrame(dom);

	expect(
		dom.document.getElementById("narrow")!.getBoundingClientRect().width,
	).toBe(20);
	expect(
		dom.document.getElementById("wide")!.getBoundingClientRect().width,
	).toBe(5);

	dom.dispose();
});

test("the text-decoration longhand underlines, not just the shorthand", async () => {
	// text-decoration is a shorthand whose value lives in the longhands, so
	// `text-decoration-line: underline` leaves the shorthand computing to "none".
	const terminal = new MockProcess({cols: 20, rows: 3});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = "<style>#p { text-decoration-line: underline; }</style>";
	dom.document.body.innerHTML = "<div id=\"p\">abc</div>";

	await nextFrame(dom);

	expect(/\x1b\[[^m]*4[;m]/.test(terminal.getStaticANSI())).toBe(true);

	dom.dispose();
});

test("a box's text decoration is drawn through its descendants, which cannot remove it", () => {
	const dom = new TermDOM({colorDepth: 24});
	// css-text-decor-3 §2.1: propagated, not inherited.
	expect(
		dom.renderANSI(
			"<div style=\"text-decoration: line-through\">A" +
				"<span style=\"text-decoration: none\">B</span>C</div>",
		),
	).toBe("\x1b[9mABC\x1b[0m\n");
	// A descendant's own line is added to it.
	expect(
		dom.renderANSI(
			"<div style=\"text-decoration: underline\">A" +
				"<span style=\"text-decoration: line-through\">B</span>C</div>",
		),
	).toBe("\x1b[4mA\x1b[39;9mB\x1b[39;29mC\x1b[0m\n");
	// An atomic inline and a box out of flow take none of it.
	expect(
		dom.renderANSI(
			"<div style=\"text-decoration: underline\">A" +
				"<span style=\"display: inline-block\">B</span>" +
				"<span style=\"position: absolute; left: 4ch\">C</span></div>",
		),
	).toBe("\x1b[4mA\x1b[0mB\x1b[0m  C\x1b[0m\n");

	dom.document.body.innerHTML = "<u><span id=\"in\">x</span></u>";
	const inner = dom.document.getElementById("in")!;
	expect(dom.window.getComputedStyle(inner).textDecorationLine).toBe("none");
	dom.dispose();
});

test("a descendant in a box of its own follows a change to an ancestor's text decoration", async () => {
	const terminal = new MockProcess({cols: 20, rows: 3});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div id=\"outer\"><div><span>abc</span></div></div>";
	await nextFrame(dom);
	expect(terminal.getStaticANSI()).not.toContain("\x1b[4m");

	dom.document.getElementById("outer")!.style.textDecoration = "underline";
	await nextFrame(dom);
	expect(terminal.getStaticANSI()).toContain("\x1b[4mabc");

	dom.document.getElementById("outer")!.style.textDecoration = "";
	await nextFrame(dom);
	expect(terminal.getStaticANSI()).not.toContain("\x1b[4m");

	dom.dispose();
});

test("del, ins and strike are drawn with their lines", () => {
	const dom = new TermDOM({colorDepth: 24});
	expect(dom.renderANSI("<del>a</del>")).toBe("\x1b[9ma\x1b[0m\n");
	expect(dom.renderANSI("<strike>a</strike>")).toBe("\x1b[9ma\x1b[0m\n");
	expect(dom.renderANSI("<ins>a</ins>")).toBe("\x1b[4ma\x1b[0m\n");
	dom.dispose();
});

// ---- Inline border:none ----
//
// `none` and `hidden` are declarations like any other: element.style stores
// them, and the cascade sees them. A border keyword that went unstored would
// resurrect whatever sits below it in the cascade, so an author could never
// turn OFF a UA border from element.style.

test("style.border = 'none' overrides the UA textarea border", async () => {
	const terminal = new MockProcess({cols: 60, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const textarea = dom.document.createElement("textarea");
	textarea.setAttribute("rows", "1");
	textarea.style.border = "none";
	textarea.style.padding = "0";
	dom.document.body.appendChild(textarea);
	await nextFrame(dom);

	const computed = dom.window.getComputedStyle(textarea);
	expect(computed.getPropertyValue("border-top-style")).toBe("none");
	expect(textarea.getBoundingClientRect().height).toBe(1);
	dom.dispose();
});

test("setProperty and cssText forms of border:none work too", async () => {
	const terminal = new MockProcess({cols: 60, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const a = dom.document.createElement("textarea");
	a.setAttribute("rows", "1");
	a.style.setProperty("border", "none");
	a.style.setProperty("padding", "0");
	const b = dom.document.createElement("textarea");
	b.setAttribute("rows", "1");
	b.style.cssText = "border: none; padding: 0";
	dom.document.body.append(a, b);
	await nextFrame(dom);

	expect(a.getBoundingClientRect().height).toBe(1);
	expect(b.getBoundingClientRect().height).toBe(1);
	dom.dispose();
});

test("a border style of none zeroes the USED border width", async () => {
	// css-backgrounds §3.3: computed border-width is 0 when the style is none
	// or hidden -- the box reserves no space however wide the width says.
	const terminal = new MockProcess({cols: 60, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = "<style>#box { border: 2px solid; border-style: none; width: 10px; }</style>";
	dom.document.body.innerHTML = "<div id=\"box\">x</div>";
	await nextFrame(dom);

	const box = dom.document.getElementById("box")!;
	expect(box.clientWidth).toBe(10);
	expect(box.getBoundingClientRect().height).toBe(1);
	dom.dispose();
});

test("a single side turns off: style.borderTop = 'none'", async () => {
	const terminal = new MockProcess({cols: 60, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const textarea = dom.document.createElement("textarea");
	textarea.setAttribute("rows", "1");
	textarea.style.borderTop = "none";
	dom.document.body.appendChild(textarea);
	await nextFrame(dom);

	// Bottom border survives; the top border row is gone: 1 content + 1 border.
	expect(textarea.getBoundingClientRect().height).toBe(2);
	dom.dispose();
});

test("style.background = 'none' overrides a stylesheet background", async () => {
	// `background: none` declares image none and color transparent, both of
	// which have to reach the cascade to beat a class background.
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = "<style>.paint { background: red; }</style>";
	dom.document.body.innerHTML = "<div class=\"paint\" id=\"box\" style=\"background: none\">x</div>";
	await nextFrame(dom);

	const computed = dom.window.getComputedStyle(
		dom.document.getElementById("box")!,
	);
	expect(computed.getPropertyValue("background-color")).toBe(
		"rgba(0, 0, 0, 0)",
	);
	const cell = (terminal as any).terminal.buffer.active.getLine(0).getCell(0);
	expect(cell.isBgDefault()).toBeTruthy();
	dom.dispose();
});

test("toggling border none -> solid -> none through element.style survives", async () => {
	// A later set overwrites the declaration in place, and a return to none
	// erases the border again.
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const el = dom.document.createElement("div");
	el.textContent = "x";
	dom.document.body.appendChild(el);
	const computed = () =>
		dom.window.getComputedStyle(el).getPropertyValue("border-top-style");

	el.style.border = "none";
	await nextFrame(dom);
	expect(computed()).toBe("none");

	el.style.border = "1px solid red";
	await nextFrame(dom);
	expect(computed()).toBe("solid");
	expect(el.getBoundingClientRect().height).toBe(3);

	el.style.border = "none";
	await nextFrame(dom);
	expect(computed()).toBe("none");
	expect(el.getBoundingClientRect().height).toBe(1);
	dom.dispose();
});

test("an inline shorthand's !important carries to its longhands", async () => {
	// setProperty records a priority under the SHORTHAND key while the cascade
	// resolves longhands, so the covering shorthand's priority has to carry
	// onto every longhand it declares.
	const terminal = new MockProcess({cols: 40, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = `<style>
		#a { border: 2px solid !important; }
		#b { margin-top: 5px !important; }
	</style>`;
	dom.document.body.innerHTML = "<div id=\"a\">x</div><div id=\"b\">y</div>";
	const a = dom.document.getElementById("a")!;
	const b = dom.document.getElementById("b")!;
	(a as HTMLElement).style.setProperty("border", "none", "important");
	(b as HTMLElement).style.setProperty("margin", "1px", "important");
	await nextFrame(dom);

	// Inline !important beats stylesheet !important, shorthand or not.
	expect(
		dom.window.getComputedStyle(a).getPropertyValue("border-top-style"),
	).toBe("none");
	expect(a.getBoundingClientRect().height).toBe(1);
	expect(dom.window.getComputedStyle(b).getPropertyValue("margin-top")).toBe(
		"1px",
	);
	dom.dispose();
});

test("border: solid means a visible medium border, sheet and inline alike", async () => {
	// A style keyword with no width leaves the width at its initial, medium
	// -- which is a real, visible border (one cell; the grid cannot grade
	// thin/medium/thick). The stylesheet and inline paths must agree on it.
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = "<style>#sheet { border: solid; }</style>";
	dom.document.body.innerHTML = "<div id=\"sheet\">a</div><div id=\"inline\" style=\"border: solid\">b</div>";
	await nextFrame(dom);

	for (const id of ["sheet", "inline"]) {
		const el = dom.document.getElementById(id)!;
		expect(el.getBoundingClientRect().height).toBe(3);
	}
	expect(terminal.getVisibleText()).toContain("┌");
	dom.dispose();
});

// ---- element.style and the style attribute ----

test("a property write reflects into the attribute and repaints", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const el = dom.document.createElement("div");
	el.textContent = "text";
	dom.document.body.appendChild(el);
	await nextFrame(dom);
	expect(terminal.getScreenContents()).not.toMatch(/\x1b\[38;2;255;0;0/);

	// The attribute is the store: serializing to it is what produces the
	// mutation record invalidation listens for.
	el.style.color = "red";
	expect(el.getAttribute("style")).toBe("color: red;");
	await nextFrame(dom);
	expect(terminal.getScreenContents()).toMatch(/\x1b\[38;2;255;0;0/);
	dom.dispose();
});

test("writing the attribute reparses into element.style", async () => {
	const terminal = new MockProcess({cols: 20, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	const el = dom.document.createElement("div");
	dom.document.body.appendChild(el);

	el.setAttribute(
		"style",
		"color: blue; border: 1px solid red; padding: 0 !important",
	);
	expect(el.style.color).toBe("blue");
	// A shorthand is stored as the longhands it declares: one color, twelve
	// border longhands, the five border-image longhands `border` also resets,
	// four paddings.
	expect(el.style.length).toBe(22);
	expect(el.style.item(1)).toBe("border-top-width");
	expect(el.style.getPropertyPriority("padding")).toBe("important");
	expect(el.style.getPropertyValue("border-top-style")).toBe("solid");
	// A shorthand reads back reconstructed from those longhands.
	expect(el.style.getPropertyValue("border")).toBe("1px solid red");
	expect(el.style.getPropertyValue("padding")).toBe("0");

	el.style.removeProperty("border");
	expect(el.getAttribute("style")).toBe("color: blue; padding: 0 !important;");

	el.removeAttribute("style");
	expect(el.style.length).toBe(0);
	expect(el.style.color).toBe("");

	el.style.cssText = "display: flex";
	expect(el.getAttribute("style")).toBe("display: flex;");
	expect(dom.window.getComputedStyle(el).getPropertyValue("display")).toBe(
		"flex",
	);
	dom.dispose();
});

test("a viewport-relative length re-resolves when the terminal resizes", async () => {
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	dom.attach();
	await new Promise((r) => setTimeout(r, 0));
	const div = dom.document.createElement("div");
	div.style.width = "50vw";
	div.textContent = "x";
	dom.document.body.appendChild(div);
	await nextFrame(dom);

	// A style an author holds is live across the resize, like any other.
	const held = dom.window.getComputedStyle(div);
	expect(held.width).toBe("20px");
	expect(div.getBoundingClientRect().width).toBe(20);

	terminal.resize(80, 10);
	(terminal as any).emit("SIGWINCH");
	const deadline = Date.now() + 2000;
	while (dom.window.innerWidth !== 80 && Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 10));
	}
	await nextFrame(dom);

	expect(dom.window.innerWidth).toBe(80);
	expect(held.width).toBe("40px");
	expect(dom.window.getComputedStyle(div).width).toBe("40px");
	expect(div.getBoundingClientRect().width).toBe(40);

	dom.dispose();
});

test("an author's shorthand read does not poison the computed value", async () => {
	// getComputedStyle().margin answers with USED values; the engine's own
	// getComputedValue answers with computed ones. The two must not share an
	// answer.
	const terminal = new MockProcess({rows: 10, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const div = dom.document.createElement("div");
	div.style.margin = "50%";
	div.textContent = "x";
	dom.document.body.appendChild(div);
	await nextFrame(dom);

	const declaration = dom.window.getComputedStyle(div);
	// The author's read resolves the percentage against the containing block.
	expect(declaration.margin).toBe("20px");
	// The engine's read still answers what the cascade said.
	expect(getComputedValue(div as never, "margin")).toBe("50%");
	expect(getComputedValue(div as never, "margin-top")).toBe("50%");

	dom.dispose();
});

/**
 * A value for every shorthand `expandShorthands` decomposes, chosen to state
 * something on each longhand the grammar names.
 */
const EXPANDED_SHORTHANDS: Record<string, string> = {
	background: "red",
	border: "1px solid red",
	"border-block": "1px solid red",
	"border-block-color": "red blue",
	"border-block-end": "1px solid red",
	"border-block-start": "1px solid red",
	"border-block-style": "solid dashed",
	"border-block-width": "1px 2px",
	"border-bottom": "1px solid red",
	"border-color": "red",
	"border-image": "none",
	"border-inline": "1px solid red",
	"border-inline-color": "red blue",
	"border-inline-end": "1px solid red",
	"border-inline-start": "1px solid red",
	"border-inline-style": "solid dashed",
	"border-inline-width": "1px 2px",
	"border-left": "1px solid red",
	"border-radius": "1ch",
	"border-right": "1px solid red",
	"border-style": "solid",
	"border-top": "1px solid red",
	"border-width": "1px",
	flex: "1 1 auto",
	"flex-flow": "column wrap",
	font: "italic bold 1px monospace",
	"font-variant": "small-caps oldstyle-nums",
	gap: "1px 2ch",
	grid: "auto-flow dense 4px / 1fr 1fr",
	"grid-area": "hero / 1 / span 2 / -1",
	"grid-column": "2 / span 3",
	"grid-gap": "1px 2ch",
	"grid-row": "main",
	"grid-template": '"a b" 2px "c d" 3px / 1fr 2fr',
	inset: "1px 2ch",
	"inset-block": "1px 2px",
	"inset-inline": "1ch 2ch",
	"list-style": "square inside",
	margin: "1px 2ch",
	"margin-block": "1px 2px",
	"margin-inline": "1ch 2ch",
	outline: "1px solid red",
	overflow: "hidden scroll",
	padding: "1px 2ch",
	"padding-block": "1px 2px",
	"padding-inline": "1ch 2ch",
	"place-content": "space-between center",
	"place-items": "center start",
	"place-self": "center start",
	"text-decoration": "underline",
	"text-wrap": "nowrap balance",
	transition: "left 2s ease-in 0.5s, color 1s",
	"white-space": "pre",
};

/**
 * The shorthands that reach the cascade whole, each with what it is waiting
 * for. A shorthand here declares nothing to its longhands: an author writing
 * one gets the declaration back from CSSOM and no rendering from it.
 */
const UNEXPANDED_SHORTHANDS: Record<string, string> = {
	"-webkit-border-after": "vendor alias for border-block-end",
	"-webkit-border-before": "vendor alias for border-block-start",
	"-webkit-border-end": "vendor alias for border-inline-end",
	"-webkit-border-start": "vendor alias for border-inline-start",
	"-webkit-mask": "vendor alias for mask, which needs pixels",
	"-webkit-text-stroke": "glyph outlines, which the emulator owns",
	all: "stands for every property there is; the cascade reads it directly",
	animation: "no animation clock",
	"animation-range": "no animation clock",
	"background-position": "an image to position, which needs pixels",
	caret: "the caret is the terminal's own cursor",
	"column-rule": "multi-column layout",
	columns: "multi-column layout",
	"contain-intrinsic-size": "containment",
	container: "container queries",
	"corner-block-end-shape": "corner shapes are finer than a cell",
	"corner-block-start-shape": "corner shapes are finer than a cell",
	"corner-bottom-shape": "corner shapes are finer than a cell",
	"corner-inline-end-shape": "corner shapes are finer than a cell",
	"corner-inline-start-shape": "corner shapes are finer than a cell",
	"corner-left-shape": "corner shapes are finer than a cell",
	"corner-right-shape": "corner shapes are finer than a cell",
	"corner-shape": "corner shapes are finer than a cell",
	"corner-top-shape": "corner shapes are finer than a cell",
	"interest-delay": "no interest timers",
	mask: "masking, which needs pixels",
	"mask-border": "masking, which needs pixels",
	offset: "motion paths, which need sub-cell geometry",
	"overscroll-behavior": "overscroll behavior",
	"position-try": "anchor positioning",
	"scroll-margin": "scroll snapping",
	"scroll-margin-block": "scroll snapping",
	"scroll-margin-inline": "scroll snapping",
	"scroll-padding": "scroll snapping",
	"scroll-padding-block": "scroll snapping",
	"scroll-padding-inline": "scroll snapping",
	"scroll-timeline": "scroll-driven animations",
	"text-emphasis": "emphasis marks are finer than a cell",
	"timeline-trigger": "no animation clock",
	"timeline-trigger-activation-range": "no animation clock",
	"timeline-trigger-active-range": "no animation clock",
	"view-timeline": "scroll-driven animations",
};

test("every CSS shorthand is expanded or listed as unexpanded", () => {
	// The property table is generated from mdn-data, so a shorthand the
	// platform adds arrives here on its own. It is handled or it is named --
	// and either way somebody looked at it.
	const probe = domFor("<div></div>").document.querySelector("div")!;
	for (const shorthand of Object.keys(CSS_SHORTHANDS)) {
		const expanded = shorthand in EXPANDED_SHORTHANDS;
		const unexpanded = shorthand in UNEXPANDED_SHORTHANDS;
		expect(`${shorthand}: ${expanded !== unexpanded}`).toBe(
			`${shorthand}: true`,
		);
		if (!expanded) {
			continue;
		}
		const value = EXPANDED_SHORTHANDS[shorthand];
		// The public face of expansion: a shorthand set on a declaration
		// enumerates as the longhands it declared.
		probe.setAttribute("style", `${shorthand}: ${value}`);
		const longhands = Array.from(probe.style as unknown as Iterable<string>)
			.filter((name) => name !== shorthand);
		expect(`${shorthand} -> ${longhands.length > 0}`).toBe(
			`${shorthand} -> true`,
		);
		for (const longhand of longhands) {
			expect(`${shorthand} declares ${longhand}`).toBe(
				`${shorthand} declares ${
					CSS_SHORTHANDS[shorthand].includes(longhand) ? longhand : "?"
				}`,
			);
		}
	}
	for (const shorthand of Object.keys(UNEXPANDED_SHORTHANDS)) {
		expect(`${shorthand} is a shorthand: ${shorthand in CSS_SHORTHANDS}`).toBe(
			`${shorthand} is a shorthand: true`,
		);
	}
});

test("initial takes the property's initial value, not the parent's", () => {
	const dom = domFor(
		`<!DOCTYPE html><html><head><style>
		#d { color: blue }
	</style></head><body><div style="color: red">
		<span id="a" style="color: initial">a</span>
		<span id="b" style="color: unset">b</span>
		<span id="c" style="color: inherit">c</span>
		<span id="d" style="color: initial">d</span>
	</div></body></html>`,
	);
	const color = (id: string): string => dom.window
		.getComputedStyle(dom.window.document.getElementById(id)!)
		.getPropertyValue("color");
	expect(color("a")).toBe("rgb(255, 255, 255)");
	expect(color("b")).toBe("rgb(255, 0, 0)");
	expect(color("c")).toBe("rgb(255, 0, 0)");
	expect(color("d")).toBe("rgb(255, 255, 255)");
});

test("an important UA declaration beats an important author one", () => {
	const dom = domFor(
		`<!DOCTYPE html><html><head><style>
		input { display: block !important }
	</style></head><body>
		<input id="hidden" type="hidden">
		<input id="text" type="text">
	</body></html>`,
	);
	const display = (id: string): string => dom.window
		.getComputedStyle(dom.window.document.getElementById(id)!)
		.getPropertyValue("display");
	expect(display("hidden")).toBe("none");
	expect(display("text")).toBe("block");
});

test("a child that came or went restyles only the children sibling rules could name", async () => {
	const dom = domFor(
		`<!DOCTYPE html><html><head><style>
		.item:first-child { color: red }
	</style></head><body><div id="list"><span id="plain">x</span><div class="item" id="a">a</div></div></body></html>`,
	);
	const document = dom.window.document;
	await nextFrame(dom);
	const plain = document.getElementById("plain")!;
	expect(dom.window.getComputedStyle(plain).getPropertyValue("color"))
		.toBe("rgb(255, 255, 255)");
	const list = document.getElementById("list")!;
	const first = document.createElement("div");
	first.className = "item";
	list.prepend(first);
	await nextFrame(dom);
	expect(dom.window.getComputedStyle(plain).getPropertyValue("color"))
		.toBe("rgb(255, 255, 255)");
	expect(dom.window.getComputedStyle(first).getPropertyValue("color"))
		.toBe("rgb(255, 0, 0)");
	expect(
		dom.window.getComputedStyle(document.getElementById("a")!)
			.getPropertyValue("color"),
	).toBe("rgb(255, 255, 255)");
});

test("an inline style change reaches children only through what inherits", async () => {
	const dom = domFor(
		"<!DOCTYPE html><html><body><div id=\"box\"><span id=\"child\">x</span></div></body></html>",
	);
	const document = dom.window.document;
	const box = document.getElementById("box")!;
	const child = document.getElementById("child")!;
	const color = (): string => dom.window.getComputedStyle(child).color;
	await nextFrame(dom);
	expect(color()).toBe("rgb(255, 255, 255)");
	box.style.height = "3px";
	await nextFrame(dom);
	expect(color()).toBe("rgb(255, 255, 255)");
	expect(dom.window.getComputedStyle(box).height).toBe("3px");
	box.style.color = "red";
	await nextFrame(dom);
	expect(color()).toBe("rgb(255, 0, 0)");
	box.style.height = "";
	await nextFrame(dom);
	expect(color()).toBe("rgb(255, 0, 0)");
	box.style.color = "";
	await nextFrame(dom);
	expect(color()).toBe("rgb(255, 255, 255)");
});

test("inserting a child restyles the siblings and parent that selectors read", async () => {
	const dom = domFor(
		`<!DOCTYPE html><html><head><style>
		.item + .item { color: red }
		.item:first-child { font-weight: bold }
		.box:empty { color: blue }
	</style></head><body><div id="list"><div class="item" id="a">a</div></div><div class="box" id="empty"></div></body></html>`,
	);
	const document = dom.window.document;
	const style = (id: string, property: string): string => dom.window
		.getComputedStyle(document.getElementById(id)!)
		.getPropertyValue(property);
	await nextFrame(dom);
	expect(style("a", "color")).toBe("rgb(255, 255, 255)");
	expect(style("a", "font-weight")).toBe("700");
	expect(style("empty", "color")).toBe("rgb(0, 0, 255)");

	const first = document.createElement("div");
	first.className = "item";
	first.id = "first";
	document.getElementById("list")!.prepend(first);
	document.getElementById("empty")!.append(document.createElement("div"));
	await nextFrame(dom);
	expect(style("a", "color")).toBe("rgb(255, 0, 0)");
	expect(style("a", "font-weight")).toBe("400");
	expect(style("first", "font-weight")).toBe("700");
	expect(style("empty", "color")).toBe("rgb(255, 255, 255)");

	first.remove();
	await nextFrame(dom);
	expect(style("a", "color")).toBe("rgb(255, 255, 255)");
	expect(style("a", "font-weight")).toBe("700");
});

test("appending children one at a time costs linear sibling invalidation", async () => {
	// Each append is its own mutation record against the same parent. The
	// sibling invalidation for that parent used to run per record, over
	// every child, so n appends cost n squared.
	const timeAppend = async (count: number): Promise<number> => {
		const terminal = new MockProcess({rows: 20, cols: 60});
		const dom = new TermDOM({transport: terminal.transport});
		const {document} = dom;
		const style = document.createElement("style");
		style.textContent = ".row + .row { color: red }";
		document.head.appendChild(style);
		const list = document.createElement("div");
		document.body.appendChild(list);
		await nextFrame(dom);
		const start = performance.now();
		for (let i = 0; i < count; i++) {
			const row = document.createElement("div");
			row.className = "row";
			row.textContent = `row ${i}`;
			list.appendChild(row);
		}
		await nextFrame(dom);
		const elapsed = performance.now() - start;
		dom.dispose();
		return elapsed;
	};
	await timeAppend(200);
	// Quadratic measures around 10 to 12, linear around 2 to 3. The best of
	// three keeps a busy machine from turning one slow run into a failure.
	let best = Infinity;
	for (let attempt = 0; attempt < 3; attempt++) {
		const small = await timeAppend(500);
		const large = await timeAppend(2000);
		best = Math.min(best, large / small);
	}
	expect(best).toBeLessThan(6);
});

test("the computed display is blockified where CSS Display says", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.head.innerHTML = "<style>html { display: inline }</style>";
	document.body.innerHTML =
		"<span id=\"abs\" style=\"position: absolute\">a</span>" +
		"<span id=\"fixed\" style=\"position: fixed; display: inline-flex\">f</span>" +
		"<span id=\"float\" style=\"float: left\">l</span>" +
		"<div style=\"display: flex\"><span id=\"item\">i</span>" +
		"<span id=\"grid\" style=\"display: inline-grid\">g</span>" +
		"<div style=\"display: contents\"><span id=\"through\">t</span></div></div>" +
		"<span id=\"plain\">p</span>" +
		"<span id=\"none\" style=\"position: absolute; display: none\">n</span>";
	await nextFrame(dom);
	const display = (element: Element): string =>
		window.getComputedStyle(element).display;
	const byId = (id: string): Element => document.getElementById(id)!;
	expect(display(document.documentElement)).toBe("block");
	expect(display(byId("abs"))).toBe("block");
	expect(display(byId("fixed"))).toBe("flex");
	expect(display(byId("float"))).toBe("block");
	expect(display(byId("item"))).toBe("block");
	expect(display(byId("grid"))).toBe("grid");
	// A display: contents parent hands its children to the flex container.
	expect(display(byId("through"))).toBe("block");
	expect(display(byId("plain"))).toBe("inline");
	expect(display(byId("none"))).toBe("none");
	dom.dispose();
});

test("a computed style's indices read through, custom properties last", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML = "<p id=\"p\" style=\"--accent: red\">p</p>";
	await nextFrame(dom);
	const style = window.getComputedStyle(document.getElementById("p")!) as any;
	expect(style.length).toBeGreaterThan(100);
	expect(style[0]).toBe(style.item(0));
	expect(style[style.length - 1]).toBe("--accent");
	expect(style[style.length]).toBe(undefined);
	// The longhands are shared by every computed style, and read the same
	// from each.
	const other = window.getComputedStyle(document.body) as any;
	expect(other[5]).toBe(style[5]);
	dom.dispose();
});

test("elements alike in rules, attributes and parent share resolved values, and differ where they differ", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.head.innerHTML =
		"<style>.row { color: rgb(255, 0, 0) } .row.hot { color: rgb(0, 0, 255) }</style>";
	document.body.innerHTML =
		"<div class=\"row\" id=\"a\">a</div><div class=\"row\" id=\"b\">b</div>" +
		"<div class=\"row\" id=\"c\" style=\"font-weight: bold\">c</div>" +
		"<ol><li id=\"one\">one</li><li id=\"two\">two</li></ol>";
	await nextFrame(dom);
	const style = (id: string) =>
		window.getComputedStyle(document.getElementById(id)!);
	expect(style("a").color).toBe("rgb(255, 0, 0)");
	expect(style("b").color).toBe("rgb(255, 0, 0)");
	expect(style("c").fontWeight).toBe("700");
	expect(style("a").fontWeight).toBe("400");

	// A change to one of two alike elements moves only that one.
	document.getElementById("b")!.classList.add("hot");
	expect(style("b").color).toBe("rgb(0, 0, 255)");
	expect(style("a").color).toBe("rgb(255, 0, 0)");
	document.getElementById("a")!.style.color = "rgb(0, 128, 0)";
	expect(style("a").color).toBe("rgb(0, 128, 0)");
	expect(style("b").color).toBe("rgb(0, 0, 255)");
	dom.dispose();
});

test("elements that differ only in attributes no rule reads resolve alike, and apart once one does", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.head.innerHTML =
		"<style>a { color: rgb(255, 0, 0) } [title=\"hot\"] span { color: rgb(0, 0, 255) }" +
		" #c span { font-weight: bold }</style>";
	document.body.innerHTML =
		"<a id=\"a\" href=\"/1\"><span id=\"sa\">a</span></a>" +
		"<a id=\"b\" href=\"/2\" title=\"hot\"><span id=\"sb\">b</span></a>" +
		"<a id=\"c\" href=\"/3\"><span id=\"sc\">c</span></a>" +
		"<input id=\"narrow\" size=\"4\"><input id=\"wide\" size=\"9\">";
	await nextFrame(dom);
	const style = (id: string) =>
		window.getComputedStyle(document.getElementById(id)!);
	expect(style("sa").color).toBe("rgb(255, 0, 0)");
	expect(style("sb").color).toBe("rgb(0, 0, 255)");
	expect(style("sc").color).toBe("rgb(255, 0, 0)");
	expect(style("sa").fontWeight).toBe("400");
	expect(style("sc").fontWeight).toBe("700");
	expect(style("narrow").width).not.toBe(style("wide").width);

	document.getElementById("a")!.title = "hot";
	document.getElementById("c")!.id = "d";
	expect(style("sa").color).toBe("rgb(0, 0, 255)");
	expect(style("sc").fontWeight).toBe("400");
	document.getElementById("narrow")!.setAttribute("size", "9");
	expect(style("narrow").width).toBe(style("wide").width);
	dom.dispose();
});

test("children of parents that pass down the same values resolve alike, and apart where a parent's own values reach them", async () => {
	const terminal = new MockProcess({cols: 60, rows: 10});
	const dom = new TermDOM({
		transport: terminal.transport,
		cellSize: {width: 8, height: 16},
	});
	const {document, window} = dom;
	document.head.innerHTML =
		"<style>.box { color: rgb(255, 0, 0) } .wide { width: 20ch; background: blue }" +
		" .narrow { width: 5ch } .row, .column { display: flex; font-size: 16px }" +
		" .column { flex-direction: column } .item { flex: 0 0 2ch }" +
		" .top { vertical-align: top } .bottom { vertical-align: bottom }" +
		" .sized { font-size: 32px }</style>";
	document.body.innerHTML =
		"<div class=\"box wide\"><span id=\"a\">a</span></div>" +
		"<div class=\"box narrow\"><span id=\"b\">b</span></div>" +
		"<div class=\"box narrow sized\"><span id=\"c\">c</span></div>" +
		"<div class=\"row\"><span id=\"row\" class=\"item\">r</span></div>" +
		"<div class=\"column\"><span id=\"column\" class=\"item\">c</span></div>" +
		"<div><span id=\"plain\" class=\"item\">p</span></div>" +
		"<table><tr class=\"top\"><td id=\"top\">t</td></tr>" +
		"<tr class=\"bottom\"><td id=\"bottom\">b</td></tr></table>" +
		"<center><table style=\"display: inline-block\"><tbody id=\"centered\"><tr><td>x</td></tr></tbody></table>" +
		"<table><tbody id=\"reset\"><tr><td>x</td></tr></tbody></table></center>";
	await nextFrame(dom);
	const style = (id: string) =>
		window.getComputedStyle(document.getElementById(id)!);
	expect(style("a").color).toBe("rgb(255, 0, 0)");
	expect(style("b").color).toBe("rgb(255, 0, 0)");
	expect(style("a").backgroundColor).toBe("rgba(0, 0, 0, 0)");
	expect(style("b").fontSize).not.toBe(style("c").fontSize);

	expect(style("row").display).toBe("block");
	expect(style("column").display).toBe("block");
	expect(style("plain").display).toBe("inline");
	expect(style("row").flexBasis).not.toBe(style("column").flexBasis);

	expect(style("top").verticalAlign).toBe("top");
	expect(style("bottom").verticalAlign).toBe("bottom");
	expect(style("centered").textAlign).not.toBe("start");
	expect(style("reset").textAlign).toBe("start");

	document.querySelector(".row")!.classList.replace("row", "column");
	expect(style("row").flexBasis).toBe(style("column").flexBasis);
	document.querySelector(".narrow")!.classList.add("sized");
	expect(style("b").fontSize).toBe(style("c").fontSize);
	dom.dispose();
});

test("an element inherits its parent's value, not a grandparent's the parent reset", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<div style=\"--accent: red\"><div style=\"--accent: initial\">" +
		"<span id=\"inner\" style=\"color: var(--accent, blue)\">x</span></div></div>";
	await nextFrame(dom);
	const inner = document.getElementById("inner")!;
	expect(window.getComputedStyle(inner).getPropertyValue("--accent")).toBe("");
	expect(window.getComputedStyle(inner).color).toBe("rgb(0, 0, 255)");
	dom.dispose();
});

test("rules filed by id and class still cascade in order of appearance", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.head.innerHTML =
		"<style>.a { color: rgb(255, 0, 0) } [id] { color: rgb(0, 128, 0) }" +
		" .b { color: rgb(0, 0, 255) } .a { font-weight: bold }" +
		" #x { font-weight: normal } .B { color: rgb(1, 2, 3) }</style>";
	document.body.innerHTML =
		"<div id=\"one\" class=\"b a\">1</div><div id=\"x\" class=\"a\">2</div>" +
		"<div id=\"three\" class=\"a\">3</div><div id=\"four\" class=\"b\">4</div>";
	await nextFrame(dom);
	const style = (id: string) =>
		window.getComputedStyle(document.getElementById(id)!);
	expect(style("one").color).toBe("rgb(0, 0, 255)");
	expect(style("one").fontWeight).toBe("700");
	expect(style("x").color).toBe("rgb(0, 128, 0)");
	expect(style("x").fontWeight).toBe("400");
	expect(style("three").color).toBe("rgb(0, 128, 0)");
	expect(style("three").fontWeight).toBe("700");
	// Classes match by case in a no-quirks document.
	expect(style("four").color).toBe("rgb(0, 0, 255)");
	document.getElementById("three")!.className = "b";
	expect(style("three").color).toBe("rgb(0, 0, 255)");
	expect(style("three").fontWeight).toBe("400");
	dom.dispose();
});

test("rules filed by id and class match without regard to case in quirks mode", () => {
	const dom = domFor(
		"<html><head><style>.Big { color: rgb(255, 0, 0) }" +
			" #Main { font-weight: bold } p.big { text-align: center }</style>" +
			"</head><body><p id=\"MAIN\" class=\"bIG\">x</p></body></html>",
	);
	const {document, window} = dom;
	expect(document.compatMode).toBe("BackCompat");
	const style = window.getComputedStyle(document.getElementById("MAIN")!);
	expect(style.color).toBe("rgb(255, 0, 0)");
	expect(style.fontWeight).toBe("700");
	expect(style.textAlign).toBe("center");
	dom.dispose();
});

test("a child's blockified display follows its parent's class change both ways", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.head.innerHTML = "<style>.flex { display: flex }</style>";
	document.body.innerHTML = "<span id=\"s\">x</span><div>y</div>";
	await nextFrame(dom);
	const span = document.getElementById("s")!;
	expect(window.getComputedStyle(span).display).toBe("inline");
	document.body.classList.add("flex");
	expect(window.getComputedStyle(span).display).toBe("block");
	document.body.classList.remove("flex");
	expect(window.getComputedStyle(span).display).toBe("inline");
	dom.dispose();
});

test("white-space is the shorthand of its two longhands, both ways", async () => {
	const terminal = new MockProcess({cols: 12, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML =
		"<div id=\"a\" style=\"white-space: pre\">x</div>" +
		"<div id=\"b\" style=\"white-space-collapse: preserve\">x</div>" +
		"<div id=\"c\" style=\"text-wrap: nowrap\">a b c dddd eeee ffff</div>";
	await nextFrame(dom);
	const style = (id: string) =>
		window.getComputedStyle(document.getElementById(id)!);
	expect(style("a").getPropertyValue("white-space-collapse")).toBe("preserve");
	expect(style("a").getPropertyValue("text-wrap-mode")).toBe("nowrap");
	expect(style("a").whiteSpace).toBe("pre");
	expect(document.getElementById("a")!.style.whiteSpace).toBe("pre");
	expect(style("b").whiteSpace).toBe("pre-wrap");
	expect(style("c").whiteSpace).toBe("nowrap");
	expect(document.getElementById("c")!.style.textWrap).toBe("nowrap");
	// Unwrapped, the line runs past the terminal's 12 columns.
	expect(terminal.getVisibleText()).toContain("a b c dddd e");
	dom.dispose();
});

test("a shorthand whose longhands inherit restyles the children when it changes", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML = "<div id=\"d\">x</div>";
	await nextFrame(dom);
	const child = document.getElementById("d")!;
	document.body.setAttribute("style", "white-space: pre; list-style: square");
	await nextFrame(dom);
	expect(window.getComputedStyle(child).whiteSpace).toBe("pre");
	expect(window.getComputedStyle(child).listStyleType).toBe("square");
	document.body.setAttribute("style", "");
	await nextFrame(dom);
	expect(window.getComputedStyle(child).whiteSpace).toBe("normal");
	expect(window.getComputedStyle(child).listStyleType).toBe("disc");
	dom.dispose();
});

test("the font shorthand sets and serializes its longhands", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.body.innerHTML = "<div id=\"d\">x</div>";
	const element = document.getElementById("d")!;
	element.style.font = "italic bold 1em/2 monospace";
	await nextFrame(dom);
	const style = window.getComputedStyle(element);
	expect(style.fontStyle).toBe("italic");
	expect(style.fontWeight).toBe("700");
	expect(style.lineHeight).toBe("2");
	expect(style.fontFamily).toBe("monospace");
	expect(element.style.font).toBe("italic bold 1em / 2 monospace");
	// A system font names the UA's own, and stays whole.
	element.style.font = "menu";
	expect(element.style.font).toBe("menu");
	// Bold and italic reach the cells.
	element.style.font = "italic bold 1px monospace";
	await nextFrame(dom);
	expect(terminal.getStaticANSI()).toContain("\x1b[1;3mx");
	dom.dispose();
});

test("a rule whose subject requires only an attribute reaches the elements that have it", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.head.innerHTML =
		"<style>[data-size=small] { color: rgb(255, 0, 0) } [hidden-ish] { font-weight: bold }</style>";
	document.body.innerHTML =
		"<span id=\"a\" data-size=\"small\">a</span><span id=\"b\" data-size=\"large\">b</span>" +
		"<span id=\"c\">c</span>";
	await nextFrame(dom);
	const style = (id: string) =>
		window.getComputedStyle(document.getElementById(id)!);
	expect(style("a").color).toBe("rgb(255, 0, 0)");
	expect(style("b").color).not.toBe("rgb(255, 0, 0)");
	expect(style("c").fontWeight).toBe("400");
	document.getElementById("c")!.setAttribute("hidden-ish", "");
	document.getElementById("b")!.dataset.size = "small";
	expect(style("c").fontWeight).toBe("700");
	expect(style("b").color).toBe("rgb(255, 0, 0)");
	dom.dispose();
});

test("rules whose subject wraps its keys in :where() or :is() still reach their elements", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.head.innerHTML =
		"<style>:where(.btn) { color: rgb(255, 0, 0) } :is(.a, .b) { font-weight: bold }" +
		" .wrap :where([data-k]) { text-decoration-line: underline }" +
		" .wrap :where(i) { font-style: normal }</style>";
	document.body.innerHTML =
		"<span id=\"btn\" class=\"btn\">x</span><span id=\"a\" class=\"a\">a</span>" +
		"<span id=\"b\" class=\"b\">b</span><div class=\"wrap\"><span id=\"k\" data-k>k</span></div>" +
		"<span id=\"none\">n</span>";
	await nextFrame(dom);
	const style = (id: string) =>
		window.getComputedStyle(document.getElementById(id)!);
	expect(style("btn").color).toBe("rgb(255, 0, 0)");
	expect(style("a").fontWeight).toBe("700");
	expect(style("b").fontWeight).toBe("700");
	expect(style("k").textDecorationLine).toBe("underline");
	document.querySelector(".wrap")!.insertAdjacentHTML(
		"beforeend",
		"<i id=\"i\">i</i>",
	);
	expect(style("i").fontStyle).toBe("normal");
	expect(style("none").color).not.toBe("rgb(255, 0, 0)");
	document.getElementById("none")!.className = "btn";
	expect(style("none").color).toBe("rgb(255, 0, 0)");
	dom.dispose();
});

test(":root rules reach the root alone, and not through :not()", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.head.innerHTML =
		"<style>:root { --accent: red } :root:where(.dark) { --accent: blue }" +
		" :not(:root) { --inner: yes } p { color: var(--accent) }</style>";
	document.body.innerHTML = "<p id=\"p\">x</p>";
	await nextFrame(dom);
	const root = window.getComputedStyle(document.documentElement);
	const p = window.getComputedStyle(document.getElementById("p")!);
	expect(root.getPropertyValue("--accent")).toBe("red");
	expect(root.getPropertyValue("--inner")).toBe("");
	expect(p.getPropertyValue("--inner")).toBe("yes");
	expect(p.color).toBe("rgb(255, 0, 0)");
	document.documentElement.classList.add("dark");
	expect(window.getComputedStyle(document.getElementById("p")!).color)
		.toBe("rgb(0, 0, 255)");
	dom.dispose();
});

test("a rule that needs its ancestors follows an ancestor's class, a move, and a shadow host", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document, window} = dom;
	document.head.innerHTML =
		"<style>.panel .item { color: rgb(255, 0, 0) } section > .item { font-weight: bold }" +
		" .HOT .item { text-decoration-line: underline }</style>";
	document.body.innerHTML =
		"<div id=\"outer\"><span id=\"x\" class=\"item\">x</span></div><section id=\"s\"></section>";
	await nextFrame(dom);
	const style = () => window.getComputedStyle(document.getElementById("x")!);
	expect(style().color).not.toBe("rgb(255, 0, 0)");
	document.getElementById("outer")!.classList.add("panel");
	expect(style().color).toBe("rgb(255, 0, 0)");
	expect(style().fontWeight).toBe("400");
	document.getElementById("s")!.append(document.getElementById("x")!);
	expect(style().fontWeight).toBe("700");
	expect(style().color).not.toBe("rgb(255, 0, 0)");
	document.getElementById("s")!.classList.add("hot");
	expect(style().textDecorationLine).toBe("none");

	const host = document.createElement("div");
	document.body.append(host);
	const root = host.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>.panel .inner { color: rgb(0, 0, 255) }</style>" +
		"<div class=\"panel\"><b id=\"inner\" class=\"inner\">i</b></div>";
	await nextFrame(dom);
	expect(window.getComputedStyle(root.getElementById("inner")!).color)
		.toBe("rgb(0, 0, 255)");
	dom.dispose();
});

describe("a shorthand that holds var()", () => {
	test("splits once its variables are substituted", () => {
		const dom = domFor(
			"<style>:root { --rule: linear-gradient(red, red); --p: 1px 2px }" +
				" .f { background: var(--rule) bottom 1px center / 100% 1px no-repeat #fff; padding: var(--p) }" +
				"</style><div class=f>x</div>",
		);
		const styles = dom.window.getComputedStyle(
			dom.document.querySelector("div")!,
		);
		expect(styles.backgroundImage).toBe("linear-gradient(red, red)");
		expect(styles.backgroundColor).toBe("rgb(255, 255, 255)");
		expect([
			styles.paddingTop,
			styles.paddingRight,
			styles.paddingBottom,
			styles.paddingLeft,
		]).toEqual(["1px", "2px", "1px", "2px"]);
		dom.dispose();
	});

	test("serializes as written, with its longhands pending", () => {
		const dom = domFor(
			"<style>.f { background: var(--rule) #fff }</style><div class=f>x</div>",
		);
		const rule = dom.document.styleSheets[0].cssRules[0] as CSSStyleRule;
		expect(rule.style.cssText).toBe("background: var(--rule) #fff;");
		expect(rule.style.getPropertyValue("background")).toBe("var(--rule) #fff");
		expect(rule.style.getPropertyValue("background-color")).toBe("");
		const div = dom.document.querySelector("div")!;
		div.style.background = "var(--rule) #000";
		div.style.backgroundColor = "blue";
		expect(div.getAttribute("style")).toBe(
			"background: var(--rule) #000; background-color: blue;",
		);
		expect(dom.window.getComputedStyle(div).backgroundColor).toBe(
			"rgb(0, 0, 255)",
		);
		dom.dispose();
	});

	test("paints the image a variable gives it over the background behind it", () => {
		const dom = new TermDOM({
			html:
				"<style>:root { --rule: linear-gradient(red, red) } body { background: #f7f9fb; margin: 0 }" +
				" .f { background: var(--rule) }</style><div class=f>x</div>",
			transport: new MockProcess().transport,
			colorDepth: 24,
		});
		expect(dom.renderANSI().split("\n")[0]).toContain("48;2;255;0;0m");
		dom.dispose();
	});
});

describe("custom property substitution", () => {
	test("a chain of properties longer than any sheet's goes invalid and does not overflow", () => {
		let rules = "--a0: 1px;";
		for (let n = 1; n <= 5000; n++) {
			rules += `--a${n}: var(--a${n - 1});`;
		}
		const dom =
			domFor(`<p id=a style="${rules} width: var(--a5000, 7px)">a</p>`);
		const {document, window} = dom;
		const a = window.getComputedStyle(document.getElementById("a")!);
		expect(a.getPropertyValue("--a5000")).toBe("");
		// Whichever is read first, a property is as long as its own chain.
		expect(a.getPropertyValue("--a300")).toBe("");
		expect(a.getPropertyValue("--a200")).toBe("1px");
		dom.dispose();
	});

	test("a chain that doubles its value each step goes invalid instead of growing", () => {
		let rules = "--v0: 1px;";
		for (let n = 1; n <= 30; n++) {
			rules += ` --v${n}: var(--v${n - 1}) var(--v${n - 1});`;
		}
		const started = performance.now();
		const dom = domFor(
			`<style>:root { ${rules} } #a { width: var(--v30) }` +
				" #b { width: var(--v30, 5px) }</style><div id=a>a</div><div id=b>b</div>",
		);
		const {document, window} = dom;
		const root = window.getComputedStyle(document.documentElement);
		expect(root.getPropertyValue("--v3")).toBe(
			"1px 1px 1px 1px 1px 1px 1px 1px",
		);
		expect(root.getPropertyValue("--v30")).toBe("");
		expect(window.getComputedStyle(document.getElementById("a")!).width)
			.toBe("80px");
		expect(window.getComputedStyle(document.getElementById("b")!).width)
			.toBe("5px");
		expect(performance.now() - started).toBeLessThan(5000);
		dom.dispose();
	});

	test("a chain of ordinary variables substitutes through every link", () => {
		const dom = domFor(
			"<style>:root { --base: 3px; --pad: var(--base); --both: var(--pad) var(--base) }" +
				" div { --wide: calc(var(--pad) * 4); width: var(--wide); padding: var(--both) }" +
				"</style><div>x</div>",
		);
		const styles = dom.window.getComputedStyle(
			dom.document.querySelector("div")!,
		);
		expect(styles.getPropertyValue("--both")).toBe("3px 3px");
		expect(styles.width).toBe("12px");
		expect(styles.paddingTop).toBe("3px");
		dom.dispose();
	});

	test("properties in a cycle are invalid, and a var() of one takes its fallback", () => {
		const dom = domFor(
			"<style>div { --a: var(--b, 1px); --b: var(--a); --c: var(--a, 2px);" +
				" --self: var(--self, 3px); width: var(--a, 7px) }</style><div>x</div>",
		);
		const styles = dom.window.getComputedStyle(
			dom.document.querySelector("div")!,
		);
		expect(styles.getPropertyValue("--b")).toBe("");
		expect(styles.getPropertyValue("--a")).toBe("");
		expect(styles.getPropertyValue("--c")).toBe("2px");
		expect(styles.getPropertyValue("--self")).toBe("");
		expect(styles.width).toBe("7px");
		dom.dispose();
	});
});

test("a class selector matches the element's classes, ignoring case in quirks mode only", () => {
	const css =
		"<style>.Box { padding-top: 3px } .a.B { padding-left: 2px }</style>";
	const quirks = domFor(`${css}<div class="x box"></div><p class="A b"></p>`);
	const div = quirks.document.querySelector("div")!;
	const p = quirks.document.querySelector("p")!;
	expect(quirks.window.getComputedStyle(div).paddingTop).toBe("3px");
	expect(quirks.window.getComputedStyle(p).paddingLeft).toBe("2px");
	div.className = "x";
	p.setAttribute("class", "a");
	expect(quirks.window.getComputedStyle(div).paddingTop).toBe("0px");
	expect(quirks.window.getComputedStyle(p).paddingLeft).toBe("0px");
	quirks.dispose();

	const standards = domFor(
		`<!DOCTYPE html>${css}<div class="x box"></div><p class="A b"></p>` +
			"<i class=\"Box\"></i>",
	);
	const styles = (selector: string) =>
		standards.window.getComputedStyle(
			standards.document.querySelector(selector)!,
		);
	expect(styles("div").paddingTop).toBe("0px");
	expect(styles("p").paddingLeft).toBe("0px");
	expect(styles("i").paddingTop).toBe("3px");
	standards.dispose();
});

test("a flow-relative shorthand holding a var() fills the physical properties", async () => {
	const dom = domFor(
		"<style>:root { --s: 1px } " +
			"#a { margin-inline: calc(var(--s) * 3); padding-block: var(--s) 2px; border-inline: var(--s) solid red } " +
			"#b { direction: rtl; margin-inline: var(--s) 5px; inset-inline: var(--s) 4px; position: absolute }</style>" +
			"<div id=\"a\"></div><div id=\"b\"></div>",
	);
	await nextFrame(dom);
	const read = (id: string, property: string): string => dom.window
		.getComputedStyle(dom.document.getElementById(id)!)
		.getPropertyValue(property);
	expect(read("a", "margin-left")).toBe("3px");
	expect(read("a", "margin-right")).toBe("3px");
	expect(read("a", "margin-inline-start")).toBe("3px");
	expect(read("a", "padding-top")).toBe("1px");
	expect(read("a", "padding-bottom")).toBe("2px");
	expect(read("a", "border-left-width")).toBe("1px");
	expect(read("a", "border-right-style")).toBe("solid");
	expect(read("b", "margin-right")).toBe("1px");
	expect(read("b", "margin-left")).toBe("5px");
	expect(read("b", "right")).toBe("1px");
	expect(read("b", "left")).toBe("4px");
	dom.dispose();
});

test("min(), max() and clamp() of lengths compute to a length, and keep a percentage as written", () => {
	const dom = domFor(
		"<div id=\"a\" style=\"border: max(1px, 1px) solid; min-width: min(10px, 20px); " +
		"height: clamp(1px, 5px, 3px); margin-left: calc(max(1px, 2px) + 1px); " +
		"padding-left: min(10px, 50%); grid-template-columns: minmax(10px, 1fr)\"></div>",
	);
	const style = dom.window.getComputedStyle(dom.document.getElementById("a")!);
	expect([
		style.borderTopWidth,
		style.minWidth,
		style.height,
		style.paddingLeft,
		style.gridTemplateColumns,
	]).toEqual(["1px", "10px", "3px", "min(10px, 50%)", "minmax(10px, 1fr)"]);
	void dom.dispose();
});

test("inherit on the root element is the property's initial value", () => {
	const dom = domFor(
		"<style>html { color: inherit; list-style-type: inherit; margin: inherit }</style><p>a</p>",
	);
	const read = (element: Element, name: string): string =>
		dom.window.getComputedStyle(element).getPropertyValue(name);
	const root = dom.document.documentElement;
	expect(read(root, "list-style-type")).toBe("disc");
	expect(read(root, "margin-left")).toBe("0px");
	expect(read(root, "color")).toBe("rgb(255, 255, 255)");
	expect(read(dom.document.querySelector("p")!, "list-style-type"))
		.toBe("disc");
	void dom.dispose();
});

test("an element whose text becomes empty matches :empty", async () => {
	const dom = domFor(
		"<style>i:empty, i:empty + b, p:has(i:empty) { font-style: italic }" +
		"</style><p><i>text</i><b>after</b></p>",
	);
	await nextFrame(dom);
	const elements = [...dom.document.querySelectorAll("p, b")];
	const styles = (): string[] =>
		elements.map((each) => dom.window.getComputedStyle(each).fontStyle);
	dom.document.querySelector("i")!.style.fontStyle = "normal";
	const text = dom.document.querySelector("i")!.firstChild as Text;
	expect(styles()).toEqual(["normal", "normal"]);
	text.data = "";
	expect(styles()).toEqual(["italic", "italic"]);
	text.data = "text";
	expect(styles()).toEqual(["normal", "normal"]);
	void dom.dispose();
});

test("dir=auto follows its text as the text changes", async () => {
	const dom = domFor(
		"<style>:dir(rtl) > b { font-style: italic }</style>" +
		"<p dir=\"auto\"><b>text</b></p>",
	);
	await nextFrame(dom);
	const paragraph = dom.document.querySelector("p")!;
	const bold = dom.document.querySelector("b")!;
	const read = (): string[] => {
		const {direction, fontStyle} = dom.window.getComputedStyle(bold);
		return [direction, fontStyle];
	};
	expect(read()).toEqual(["ltr", "normal"]);
	(bold.firstChild as Text).data = "\u05D0\u05D1";
	expect(read()).toEqual(["rtl", "italic"]);
	paragraph.prepend("first");
	expect(read()).toEqual(["ltr", "normal"]);
	paragraph.firstChild!.remove();
	expect(read()).toEqual(["rtl", "italic"]);
	bold.dir = "rtl";
	paragraph.append("last");
	expect(dom.window.getComputedStyle(paragraph).direction).toBe("ltr");
	void dom.dispose();
});

test("a control's dir=auto follows its value as the value changes", async () => {
	const terminal = new MockProcess({rows: 10, cols: 20});
	const dom = new TermDOM({
		html:
			"<style>:dir(rtl) { font-style: italic }" +
			":dir(rtl) + b { font-style: italic }</style>" +
			"<input dir=auto style=\"border: none; width: 10ch\"><b>a</b>" +
			"<textarea dir=AUTO></textarea><b>b</b><form><input dir=auto></form>",
		transport: terminal.transport,
	});
	dom.attach();
	await nextFrame(dom);
	const {document, window} = dom;
	const read = (element: Element): unknown[] => {
		const {direction, fontStyle} = window.getComputedStyle(element);
		return [
			direction,
			fontStyle,
			window.getComputedStyle(element.nextElementSibling ?? element).fontStyle,
			element.matches(":dir(rtl)"),
		];
	};
	const ltr = ["ltr", "normal", "normal", false];
	const rtl = ["rtl", "italic", "italic", true];
	for (const name of ["input", "textarea"]) {
		const control = document.querySelector(name) as HTMLInputElement;
		expect(read(control)).toEqual(ltr);
		control.focus();
		for (const [
			key,
			expected,
		] of [["\u05D0", rtl], ["a", rtl], ["\x17", ltr]]) {
			(terminal.stdin as any).emit("data", Buffer.from(key as string));
			await inputDispatched();
			await nextFrame(dom);
			expect(read(control)).toEqual(expected as unknown[]);
			if (name === "input") {
				const row = terminal.getPlainText().split("\n")[0].slice(0, 10);
				expect(row.trimEnd() === "" || row.startsWith(" "))
					.toBe(control.value === "" || expected === rtl);
			}
		}
		control.value = "\u05D0";
		expect(read(control)).toEqual(rtl);
		control.value = "a";
		expect(read(control)).toEqual(ltr);
	}
	const input = document.forms[0].elements[0] as HTMLInputElement;
	input.value = "\u05D0";
	expect(read(input)).toEqual(rtl);
	document.forms[0].reset();
	expect(read(input)).toEqual(ltr);
	input.defaultValue = "\u05D0";
	expect(read(input)).toEqual(rtl);
	dom.dispose();
});

test("a shadow tree inherits its direction from its host", async () => {
	const dom = domFor("<section><div></div></section>");
	const section = dom.document.querySelector("section")!;
	const root = dom.document.querySelector("div")!.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>p:dir(rtl) { font-style: italic }</style><p>text</p>";
	const paragraph = root.querySelector("p")!;
	const read = (): unknown[] => [
		paragraph.matches(":dir(rtl)"),
		dom.window.getComputedStyle(paragraph).fontStyle,
	];
	await nextFrame(dom);
	expect(read()).toEqual([false, "normal"]);
	section.dir = "rtl";
	expect(read()).toEqual([true, "italic"]);
	section.dir = "auto";
	expect(read()).toEqual([false, "normal"]);
	section.prepend("\u05D0");
	expect(read()).toEqual([true, "italic"]);
	dom.dispose();
});
