/**
 * Counters as css-lists-3 §4.4 counts them: an element inherits the
 * counters of its parent and of its previous sibling, at the values the
 * element before it in tree order left them, then applies its own
 * counter-reset, counter-increment and counter-set. The expected text is
 * what a browser shows for the same page.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {getStyleKey} from "../src/internal/cssom.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

async function render(
	css: string,
	html: string,
	change?: (document: any) => void,
): Promise<string[]> {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = `<style>${css}</style>`;
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	if (change) {
		change(dom.document);
		await nextFrame(dom);
	}
	const lines = terminal.getScreenContents()
		.split("\n")
		.map((line) => line.replace(/\x1b\[[0-9;]*m/g, "").trimEnd())
		.filter((line) => line !== "");
	dom.dispose();
	return lines;
}

const NUMBERED =
	"body { counter-reset: n } .n { counter-increment: n } " +
	".n::before { content: counter(n) \". \" }";

test("siblings count on from one another", async () => {
	expect(
		await render(
			NUMBERED,
			"<div class=n>a</div><div class=n>b</div><div class=n>c</div>",
		),
	).toEqual(["1. a", "2. b", "3. c"]);
});

test("a counter takes its value from the element just before", async () => {
	expect(
		await render(
			NUMBERED,
			"<div><div class=n>a</div><div class=n>b</div></div>" +
				"<div class=n>c</div>",
		),
	).toEqual(["1. a", "2. b", "3. c"]);
});

test("a reset reaches the siblings after it", async () => {
	expect(
		await render(
			NUMBERED + " .r { counter-reset: n 10 }",
			"<div class=n>a</div><div class=r>b</div><div class=n>c</div>",
		),
	).toEqual(["1. a", "b", "11. c"]);
});

test("a counter made inside a sibling stays inside it", async () => {
	expect(
		await render(
			".r { counter-reset: m 5 } .m::before { content: counter(m) \" \" }",
			"<div><div class=r>a</div></div><div class=m>b</div>",
		),
	).toEqual(["a", "0 b"]);
});

test("counter-set sets the value the next step counts from", async () => {
	expect(
		await render(
			NUMBERED + " .s { counter-set: n 7 }",
			"<div class=n>a</div><div class=s>b</div><div class=n>c</div>",
		),
	).toEqual(["1. a", "b", "8. c"]);
});

test("a box not shown does not count", async () => {
	expect(
		await render(
			NUMBERED,
			"<div class=n>a</div><div class=n style=\"display: none\">b</div>" +
				"<div class=n>c</div>",
		),
	).toEqual(["1. a", "2. c"]);
});

test("a counter declared later renumbers what follows it", async () => {
	expect(
		await render(
			NUMBERED,
			"<div class=n>a</div><div id=b>b</div><div class=n>c</div>",
			(document) => document.getElementById("b").classList.add("n"),
		),
	).toEqual(["1. a", "2. b", "3. c"]);
});

test("a box shown again counts again", async () => {
	expect(
		await render(
			NUMBERED,
			"<div class=n>a</div><div id=b class=n style=\"display: none\">b</div>" +
				"<div class=n>c</div>",
			(document) => document.getElementById("b").style.display = "block",
		),
	).toEqual(["1. a", "2. b", "3. c"]);
});

test("a parent hidden and shown again counts its children again", async () => {
	expect(
		await render(
			NUMBERED,
			"<div class=n>a</div><div id=p style=\"display: none\">" +
				"<div class=n>b</div></div><div class=n>c</div>",
			(document) => document.getElementById("p").style.display = "block",
		),
	).toEqual(["1. a", "2. b", "3. c"]);
});

test("a list item's value sets the list-item counter", async () => {
	expect(
		await render(
			"li::marker { content: counter(list-item) \") \" } " +
				"ol { list-style-position: inside; padding: 0 }",
			"<ol start=4><li>a</li><li value=9>b</li><li>c</li></ol>",
		),
	).toEqual(["4) a", "9) b", "10) c"]);
});

test("a ::before counts, as its element's first child", async () => {
	expect(
		await render(
			"body { counter-reset: section } " +
				"h2::before { counter-increment: section; " +
				"content: counter(section) \". \" } h2 { margin: 0 }",
			"<h2>a</h2><h2>b</h2><h2>c</h2>",
		),
	).toEqual(["1. a", "2. b", "3. c"]);
});

test("a ::after counts, as its element's last child", async () => {
	expect(
		await render(
			NUMBERED + " .a::after { counter-increment: n 10; content: \"\" }",
			"<div class=n>a</div><div class=a>b</div><div class=n>c</div>",
		),
	).toEqual(["1. a", "b", "12. c"]);
});

test("a ::after with content and no counter properties reads the counters before it", async () => {
	expect(
		await render(
			NUMBERED + " .n::after { content: \" (\" counter(n) \")\" }",
			"<div class=n>a</div><div class=n>b<span>c</span></div>",
		),
	).toEqual(["1. a (1)", "2. bc (2)"]);
});

test("counters() joins every counter of the name in scope", async () => {
	expect(
		await render(
			"ol { counter-reset: item; list-style: none; padding: 0 } " +
				"li { counter-increment: item } " +
				"li::before { content: counters(item, \".\") \" \" }",
			"<ol><li>a<ol><li>b</li><li>c</li></ol></li><li>d</li></ol>",
		),
	).toEqual(["1 a", "1.1 b", "1.2 c", "2 d"]);
});

test("a string that spells counter() is only text", async () => {
	expect(
		await render(
			NUMBERED + " .s::before { content: \"counter(n) \" }",
			"<div class=s>a</div>",
		),
	).toEqual(["counter(n) a"]);
});

test("a counter passes through a shadow tree and a slot", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = `<style>${NUMBERED}</style>`;
	dom.document.body.innerHTML =
		"<div class=n>a</div><div id=host><div class=n slot=s>b</div></div>" +
		"<div class=n>c</div>";
	const root =
		dom.document.getElementById("host")!.attachShadow({mode: "open"});
	root.innerHTML =
		"<style>.n { counter-increment: n } " +
		".n::before { content: counter(n) \". \" }</style>" +
		"<div class=n>inner</div><slot name=s></slot>";
	await nextFrame(dom);
	await nextFrame(dom);
	const lines = terminal.getScreenContents()
		.split("\n")
		.map((line) => line.replace(/\x1b\[[0-9;]*m/g, "").trimEnd())
		.filter((line) => line !== "");
	expect(lines).toEqual(["1. a", "2. inner", "3. b", "4. c"]);
	dom.dispose();
});

// The screen after each change in turn, each drawn after the counts the
// one before it made.
async function renderSteps(
	css: string,
	html: string,
	changes: Array<(document: any) => void>,
): Promise<string[]> {
	const terminal = new MockProcess({cols: 30, rows: 48});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = `<style>${css}</style>`;
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	for (const change of changes) {
		change(dom.document);
		await nextFrame(dom);
	}
	const lines = terminal.getScreenContents()
		.split("\n")
		.map((line) => line.replace(/\x1b\[[0-9;]*m/g, "").trimEnd())
		.filter((line) => line !== "");
	dom.dispose();
	return lines;
}

// A class rather than a style attribute, which would restyle what is
// under the element too.
const HIDES = " .hide { display: none }";
const hide = (id: string) =>
	(document: any) => document.getElementById(id).classList.add("hide");
const show = (id: string) =>
	(document: any) => document.getElementById(id).classList.remove("hide");

test("a box with no counters in it hidden and shown again leaves the numbers after it", async () => {
	const html =
		"<div class=n>a</div><div id=x>x<span>y</span></div>" +
		"<div class=n>c</div>";
	expect(await renderSteps(NUMBERED + HIDES, html, [hide("x")]))
		.toEqual(["1. a", "2. c"]);
	expect(await renderSteps(NUMBERED + HIDES, html, [hide("x"), show("x")]))
		.toEqual(["1. a", "xy", "2. c"]);
});

test("a ::after that reads a counter, restyled under a hidden parent, reads it again once the parent shows", async () => {
	expect(
		await renderSteps(
			NUMBERED + HIDES + " .r::after { content: \" (\" counter(n) \")\" }",
			"<div class=n>a</div><div id=p><div class=r id=r>r</div></div>" +
				"<div class=n>c</div>",
			[
				hide("p"),
				(document) => document.getElementById("r").classList.add("x"),
				show("p"),
			],
		),
	).toEqual(["1. a", "r (1)", "2. c"]);
});

test("an element under a parent shown again that comes to read a counter reads it as shown", async () => {
	expect(
		await renderSteps(
			NUMBERED + HIDES + " .r::after { content: \" (\" counter(n) \")\" }",
			"<div class=n>a</div><div id=p><div><div id=r>r</div></div></div>" +
				"<div class=n>c</div>",
			[
				hide("p"),
				show("p"),
				(document) => document.getElementById("r").classList.add("r"),
			],
		),
	).toEqual(["1. a", "r (1)", "2. c"]);
});

test("a parent hidden that holds a counted element renumbers what follows", async () => {
	expect(
		await renderSteps(
			NUMBERED + HIDES,
			"<div class=n>a</div><div id=p><div class=n>b</div></div>" +
				"<div class=n>c</div>",
			[hide("p")],
		),
	).toEqual(["1. a", "2. c"]);
});

test("a counted element inserted in the middle renumbers what follows it", async () => {
	expect(
		await renderSteps(
			NUMBERED,
			"<div class=n>a</div><div class=n id=b>b</div><div class=n>c</div>",
			[
				(document) => {
					const added = document.createElement("div");
					added.className = "n";
					added.textContent = "new";
					document.getElementById("b").before(added);
				},
			],
		),
	).toEqual(["1. a", "2. new", "3. b", "4. c"]);
});

test("a counted element removed from the middle renumbers what followed it", async () => {
	expect(
		await renderSteps(
			NUMBERED,
			"<div class=n>a</div><div class=n id=b>b</div><div class=n>c</div>",
			[(document) => document.getElementById("b").remove()],
		),
	).toEqual(["1. a", "2. c"]);
});

test("a counted element removed from the end of its parent renumbers the parent's ::after", async () => {
	expect(
		await renderSteps(
			NUMBERED + " .w::after { content: \"end \" counter(n) }",
			"<div class=w><div class=n>a</div><div class=n id=b>b</div></div>" +
				"<div class=n>c</div>",
			[(document) => document.getElementById("b").remove()],
		),
	).toEqual(["1. a", "end 1", "2. c"]);
});

test("a counted element moved before the others renumbers both places", async () => {
	expect(
		await renderSteps(
			NUMBERED,
			"<div class=n id=a>a</div><div class=n>b</div><div class=n>c</div>" +
				"<div class=n id=d>d</div>",
			[
				(document) =>
					document.getElementById("a").before(document.getElementById("d")),
			],
		),
	).toEqual(["1. d", "2. a", "3. b", "4. c"]);
});

test("an item added to a reversed list renumbers the items before it", async () => {
	expect(
		await renderSteps(
			"li::marker { content: counter(list-item) \") \" } " +
				"ol { list-style-position: inside; padding: 0 }",
			"<ol reversed id=l><li>a</li><li>b</li></ol>",
			[
				(document) => {
					const item = document.createElement("li");
					item.textContent = "c";
					document.getElementById("l").append(item);
				},
			],
		),
	).toEqual(["3) a", "2) b", "1) c"]);
});

for (const count of [3, 20]) {
	test(`${count} counted elements added in one task each renumber what follows them`, async () => {
		const html = Array.from({length: 20}, (_, index) =>
			`<div class=n id=e${index}>e${index}</div>`).join("");
		const lines = await renderSteps(NUMBERED, html, [
			(document) => {
				for (let index = 0; index < count; index++) {
					const added = document.createElement("div");
					added.className = "n";
					added.textContent = "new";
					document.getElementById(`e${19 - index}`).before(added);
				}
			},
		]);
		expect(lines.map((line) => line.split(".")[0]))
			.toEqual(Array.from({length: 20 + count}, (_, index) => `${index + 1}`));
		expect(lines.at(-1)).toBe(`${20 + count}. e19`);
	});
}

// The elements given whose computed style was made again across `change`.
async function restyledAcross(
	dom: TermDOM,
	elements: Element[],
	change: () => void,
): Promise<Element[]> {
	const keys = elements.map((element) => getStyleKey(element));
	change();
	await nextFrame(dom);
	return elements.filter((element, index) =>
		getStyleKey(element) !== keys[index],
	);
}

test("a change no count can see restyles none of the elements that read counters", async () => {
	const terminal = new MockProcess({cols: 30, rows: 24});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML = `<style>${NUMBERED}</style>`;
	document.body.innerHTML =
		"<div class=n>a</div><div id=x>x</div>" +
		"<ul id=l><li>i</li></ul><div class=n>b</div><div class=n>c</div>";
	await nextFrame(dom);
	const readers = [...document.querySelectorAll(".n")];
	const changes = [
		() => document.head.append(document.createElement("script")),
		() => document.getElementById("x")!.style.display = "none",
		() => document.getElementById("l")!.append(document.createElement("li")),
	];
	for (const change of changes) {
		expect(await restyledAcross(dom, readers, change)).toEqual([]);
	}
	expect(terminal.getScreenContents().replace(/\x1b\[[0-9;]*m/g, "")).toContain(
		"3. c",
	);
	dom.dispose();
});

test("a counted element added restyles only the readers whose numbers it changes", async () => {
	const terminal = new MockProcess({cols: 30, rows: 24});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML = `<style>${NUMBERED}</style>`;
	document.body.innerHTML = Array.from({length: 50}, (_, index) =>
		`<div class=n id=e${index}>e${index}</div>`).join("");
	await nextFrame(dom);
	const readers = [...document.querySelectorAll(".n")];
	const restyled = await restyledAcross(dom, readers, () => {
		const added = document.createElement("div");
		added.className = "n";
		document.getElementById("e47")!.before(added);
	});
	expect(restyled.map((element) => element.id)).toEqual(["e47", "e48", "e49"]);
	dom.dispose();
});

// Two counters, each stepped by its class and read by its own content.
const TWO_COUNTERS =
	"body { counter-reset: n m } .n { counter-increment: n } " +
	".n::before { content: counter(n) \". \" } .m { counter-increment: m } " +
	".m::after { content: \" (\" counter(m) \")\" }";

const addCounted = (className: string, before: string) => (document: any) => {
	const added = document.createElement("div");
	added.className = className;
	added.textContent = "new";
	document.getElementById(before).before(added);
};

test("an element stepping one counter renumbers what reads it and leaves what reads another counter", async () => {
	const html =
		"<div class=n id=a>a</div><div class=m id=b>b</div>" +
		"<div class=n id=c>c</div><div class=m id=d>d</div>";
	expect(await renderSteps(TWO_COUNTERS, html, [addCounted("n", "b")]))
		.toEqual(["1. a", "2. new", "b (1)", "3. c", "d (2)"]);
	expect(await renderSteps(TWO_COUNTERS, html, [addCounted("m", "a")]))
		.toEqual(["new (1)", "1. a", "b (2)", "2. c", "d (3)"]);
});

test("a counter changed after many changes to another in one task still renumbers what reads it", async () => {
	const html =
		Array.from({length: 12}, (_, index) =>
			`<div class=k id=k${index}>k${index}</div>`).join("") +
		"<div class=m id=m0>m0</div><div class=m id=m1>m1</div>";
	const lines = await renderSteps(
		TWO_COUNTERS + " .k { counter-increment: k }",
		html,
		[
			(document) => {
				for (let index = 0; index < 12; index++) {
					addCounted("k", `k${index}`)(document);
				}
			},
			addCounted("m", "m0"),
		],
	);
	expect(lines.slice(-3)).toEqual(["new (1)", "m0 (2)", "m1 (3)"]);
});

test("a box holding one counter's steps hidden and shown renumbers that counter's readers after it", async () => {
	const html =
		"<div id=x><div class=n>a</div><div class=m>b</div></div>" +
		"<div class=n>c</div><div class=m>d</div>";
	expect(await renderSteps(TWO_COUNTERS + HIDES, html, [hide("x")]))
		.toEqual(["1. c", "d (1)"]);
	expect(await renderSteps(TWO_COUNTERS + HIDES, html, [hide("x"), show("x")]))
		.toEqual(["1. a", "b (1)", "2. c", "d (2)"]);
});

test("a form control added after the counts were made leaves the numbers around it", async () => {
	expect(
		await renderSteps(
			NUMBERED,
			"<div class=n>a</div><div id=p></div><div class=n>b</div>",
			[
				(document) => {
					const input = document.createElement("input");
					input.value = "v";
					document.getElementById("p").append(input);
				},
			],
		),
	).toEqual(["1. a", expect.stringContaining("v"), "2. b"]);
});

test("a host whose shadow tree steps a counter renumbers what follows it", async () => {
	expect(
		await renderSteps(
			NUMBERED,
			"<div class=n>a</div><div id=h></div><div class=n>b</div>",
			[
				(document) => {
					document.getElementById("h").attachShadow({mode: "open"})
						.innerHTML = "<b style=\"counter-increment: n 10\">s</b>";
				},
			],
		),
	).toEqual(["1. a", "s", "12. b"]);
	expect(
		await renderSteps(
			NUMBERED,
			"<div class=n>a</div><div id=p></div><div class=n>b</div>",
			[
				(document) => {
					const host = document.createElement("div");
					host.attachShadow({mode: "open"}).innerHTML =
						"<b style=\"counter-increment: n 10\">s</b>";
					document.getElementById("p").append(host);
				},
			],
		),
	).toEqual(["1. a", "s", "12. b"]);
});

test("a host whose counted children its shadow tree does not show stops counting them", async () => {
	expect(
		await renderSteps(
			NUMBERED,
			"<div class=n>a</div><div id=h><div class=n>x</div></div>" +
				"<div class=n>b</div>",
			[
				(document) => {
					document.getElementById("h").attachShadow({mode: "open"})
						.innerHTML = "<i>s</i>";
				},
			],
		),
	).toEqual(["1. a", "s", "2. b"]);
});

test("removing a last child recounts what follows its parent's ::after", async () => {
	const css =
		".n { counter-increment: n } p::after { content: \"after\" } " +
		"div::after { content: counter(n) }";
	expect(
		await render(
			css,
			"<div><p class=\"n\"><b id=\"last\" class=\"n\"></b></p></div>",
			(document) => document.getElementById("last").remove(),
		),
	).toEqual(["after", "1"]);
});

test("a counter's reader is recounted each time it moves", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML =
		"<style>.set { counter-reset: n 5 } " +
		"#read::after { content: \"n=\" counter(n) }</style>";
	document.body.innerHTML =
		"<p class=\"set\" id=\"set\"></p>" + "<p id=\"read\"></p>";
	const texts = [];
	for (const id of ["set", "read", "set", "read"]) {
		document.body.append(document.getElementById(id)!);
		await nextFrame(dom);
		texts.push(/n=\d/.exec(terminal.getScreenContents())![0]);
	}
	dom.dispose();
	expect(texts).toEqual(["n=0", "n=5", "n=0", "n=5"]);
});

test("a change in a counter's scope recounts what is in it, and after it", async () => {
	expect(
		await render(
			"body { counter-reset: n 7 } section { counter-reset: n } " +
				"b { display: block; counter-increment: n } " +
				"b::before, p::before, u::before { content: counter(n) \" \" }",
			"<div><section><b>a</b><b id=\"gone\">b</b><b>c</b></section>" +
				"<p>beside</p></div><u>outside</u>",
			(document) => document.getElementById("gone").style.display = "none",
		),
	).toEqual(["1 a", "2 c", "2 beside", "7 outside"]);
});

test("nothing in a hidden element counts until it shows", async () => {
	const terminal = new MockProcess({cols: 30, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.head.innerHTML = `<style>${NUMBERED}</style>`;
	document.body.innerHTML =
		"<div id=\"menu\" style=\"display: none\"><p class=\"n\">a</p>" +
		"<section style=\"display: none\"><p class=\"n\">b</p></section></div>" +
		"<p class=\"n\">c</p>";
	const numbers = async () => {
		await nextFrame(dom);
		return terminal.getScreenContents().match(/\d\. \w/g);
	};
	const menu = document.getElementById("menu")!;
	expect(await numbers()).toEqual(["1. c"]);
	menu.style.display = "";
	expect(await numbers()).toEqual(["1. a", "2. c"]);
	menu.querySelector("section")!.style.display = "";
	expect(await numbers()).toEqual(["1. a", "2. b", "3. c"]);
	menu.style.display = "none";
	expect(await numbers()).toEqual(["1. c"]);
	dom.dispose();
});
