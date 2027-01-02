/**
 * `@property` (css-properties-values-api-1): a registered custom property
 * has an initial value, and inherits only if its rule says so.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

async function mount(html: string): Promise<TermDOM> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 8}).transport,
		html,
	});
	dom.attach();
	await nextFrame(dom);
	return dom;
}

function read(dom: TermDOM, id: string, property: string, pseudo = ""): string {
	return dom.window.getComputedStyle(dom.document.getElementById(id)!, pseudo)
		.getPropertyValue(property).trim();
}

const LINE = "@property --line { syntax: '*'; inherits: false; initial-value: solid; }";

test("a registered property has its initial value where nothing declares it", async () => {
	const dom = await mount(
		`<style>${LINE}
			#a { border-bottom: 1px var(--line); }
			#b { border-style: var(--line); border-width: 1px; }
			#c::before { content: "x"; border-left: 1px var(--line); }
		</style><p id=a>a</p><p id=b>b</p><p id=c>c</p>`,
	);
	expect(read(dom, "a", "--line")).toBe("solid");
	expect(read(dom, "a", "border-bottom-style")).toBe("solid");
	expect(dom.document.getElementById("b")!.getBoundingClientRect().height)
		.toBe(3);
	expect(read(dom, "c", "border-left-style", "::before")).toBe("solid");
	await dom.dispose();
});

test("Tailwind's border classes draw a border", async () => {
	const dom = await mount(
		`<style>@layer properties;
		@layer base { *, ::before, ::after { border: 0 solid; } }
		@layer utilities {
			.border { border-style: var(--tw-border-style); border-width: 1px; }
			.border-dashed { --tw-border-style: dashed; border-style: dashed; }
			:where(.divide-y > :not(:last-child)) {
				--tw-divide-y-reverse: 0;
				border-bottom-style: var(--tw-border-style);
				border-bottom-width: calc(1px * calc(1 - var(--tw-divide-y-reverse)));
			}
		}
		@property --tw-border-style { syntax: "*"; inherits: false; initial-value: solid; }
		@property --tw-divide-y-reverse { syntax: "*"; inherits: false; initial-value: 0; }
		</style><div id=a class="border border-dashed"><p id=b class=border>x</p></div>
		<ul class=divide-y><li id=c>one<li id=d>two</ul>`,
	);
	expect(read(dom, "a", "border-top-style")).toBe("dashed");
	expect(read(dom, "b", "border-top-style")).toBe("solid");
	expect(read(dom, "c", "border-bottom-width")).toBe("1px");
	expect(read(dom, "d", "border-bottom-width")).toBe("0px");
	await dom.dispose();
});

test("inherits says whether a child gets its parent's value", async () => {
	const dom = await mount(
		`<style>
			@property --no { syntax: "*"; inherits: false; initial-value: n; }
			@property --yes { syntax: "*"; inherits: true; initial-value: y; }
			@property --none { syntax: "*"; inherits: false; }
			#a { --no: 1; --yes: 2; --none: 3; }
			#c { --no: inherit; --yes: initial; }
			#d { --no: var(--missing); --yes: unset; }
		</style><div id=a><p id=b></p><p id=c></p><p id=d></p></div><p id=e></p>`,
	);
	const values = (id: string): string[] =>
		["--no", "--yes", "--none"].map((name) => read(dom, id, name));
	expect(values("a")).toEqual(["1", "2", "3"]);
	expect(values("b")).toEqual(["n", "2", ""]);
	expect(values("c")).toEqual(["1", "y", ""]);
	expect(values("d")).toEqual(["n", "2", ""]);
	expect(values("e")).toEqual(["n", "y", ""]);
	await dom.dispose();
});

test("an invalid @property registers nothing", async () => {
	const dom = await mount(
		`<style>
			@property --a { syntax: "<length>"; inherits: false; }
			@property --b { inherits: false; initial-value: 1; }
			@property --c { syntax: "*"; initial-value: 1; }
			@property --d { syntax: "<length>"; inherits: false; initial-value: 4px; }
		</style><p id=p></p>`,
	);
	expect(["--a", "--b", "--c", "--d"].map((name) => read(dom, "p", name)))
		.toEqual(["", "", "", "4px"]);
	await dom.dispose();
});

test("adding, inserting and removing an @property restyles what reads it", async () => {
	const dom = await mount(
		"<style id=s>p { border-bottom: 1px var(--line); }</style><p id=p>x</p>",
	);
	const style = (): string => read(dom, "p", "border-bottom-style");
	const height = (): number =>
		dom.document.getElementById("p")!.getBoundingClientRect().height;
	expect([style(), height()]).toEqual(["none", 1]);
	const added = dom.document.createElement("style");
	added.textContent = LINE;
	dom.document.head.append(added);
	expect([style(), height()]).toEqual(["solid", 2]);
	added.remove();
	expect([style(), height()]).toEqual(["none", 1]);
	const sheet = dom.document.styleSheets[0] as unknown as CSSStyleSheet;
	sheet.insertRule(LINE, 1);
	expect([style(), height()]).toEqual(["solid", 2]);
	sheet.deleteRule(1);
	expect([style(), height()]).toEqual(["none", 1]);
	await dom.dispose();
});

test("a chain of registered properties is substituted once each", async () => {
	const names = Array.from({length: 60}, (_, index) => `--p${index}`);
	const dom = await mount(
		`<style>${
			names.map((name) => `@property ${name} { syntax: "*"; inherits: false; }`)
				.join("")
		} #a { ${
			names.map((name, index) =>
				index === 59 ? `${name}: ;` : `${name}: var(${names[index + 1]}) var(${names[index + 1]});`)
				.join("")
		} color: var(--p0) rgb(1, 2, 3); }</style><p id=a>x</p>`,
	);
	expect(read(dom, "a", "color")).toBe("rgb(1, 2, 3)");
	await dom.dispose();
});
