import * as Assert from "node:assert/strict";

import {test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

interface Page {
	document: globalThis.Document;
	window: Window & typeof globalThis;
	post: HTMLElement;
	inner: HTMLElement;

	/** Takes the post out, makes a change, puts it back; reads a style. */
	around(change: () => void, property?: string): Promise<string>;
}

async function withPage(
	css: string,
	run: (page: Page) => Promise<void>,
): Promise<void> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 10}).transport,
	});
	const {document, window} = dom;
	document.head.innerHTML = `<style>${css}</style>`;
	document.body.innerHTML =
		"<main><p>before</p><article tabindex=0><b><i>text</i></b></article>" +
		"<p>after</p></main>";
	await dom.attach();
	await nextFrame(dom);
	const post = document.querySelector("article")!;
	const inner = document.querySelector("i")!;
	const page = {
		document,
		window: window as unknown as Page["window"],
		post,
		inner,
		async around(change: () => void, property = "color"): Promise<string> {
			const parent = post.parentNode!;
			const next = post.nextSibling;
			post.remove();
			await nextFrame(dom);
			change();
			await nextFrame(dom);
			parent.insertBefore(post, next);
			await nextFrame(dom);
			return window.getComputedStyle(inner).getPropertyValue(property);
		},
	};
	try {
		await run(page);
	} finally {
		dom.dispose();
	}
}

const RED = "rgb(255, 0, 0)";

test("a subtree that comes back unchanged looks as it did", async () => {
	await withPage("article i { color: red }", async ({around}) => {
		Assert.equal(await around(() => {}), RED);
		Assert.equal(await around(() => {}), RED);
	});
});

test("a change inside a subtree while it is out shows", async () => {
	await withPage(".on i { color: red }", async ({around, post}) => {
		Assert.equal(await around(() => post.classList.add("on")), RED);
	});
});

test("a change above a subtree while it is out shows", async () => {
	await withPage(".on i { color: red }", async ({around, document}) => {
		const main = document.querySelector("main")!;
		Assert.equal(await around(() => main.classList.add("on")), RED);
	});
});

test("an inherited change above a subtree while it is out shows", async () => {
	await withPage(".on { color: red }", async ({around, document}) => {
		Assert.equal(await around(() => document.body.classList.add("on")), RED);
	});
});

test("a sheet added while a subtree is out applies to it", async () => {
	await withPage("", async ({around, document}) => {
		const style = document.createElement("style");
		style.textContent = "i { color: red }";
		Assert.equal(await around(() => document.head.append(style)), RED);
	});
});

test("a rule inserted while a subtree is out applies to it", async () => {
	await withPage("b { margin: 0 }", async ({around, document}) => {
		const sheet = document.styleSheets[0];
		Assert.equal(
			await around(() => sheet.insertRule("i { color: red }", 0)),
			RED,
		);
	});
});

test("a sibling added while a subtree is out counts", async () => {
	await withPage(
		"article:nth-child(3) i { color: red }",
		async ({around, document}) => {
			const main = document.querySelector("main")!;
			Assert.equal(
				await around(() => main.prepend(document.createElement("p"))),
				RED,
			);
		},
	);
});

test("a subtree that left with the focus comes back without it", async () => {
	await withPage(
		":focus i { color: red }",
		async ({around, inner, post, window}) => {
			post.focus();
			Assert.equal(window.getComputedStyle(inner).color, RED);
			Assert.notEqual(await around(() => {}), RED);
		},
	);
});

test("a shadow root attached while a subtree is out shows", async () => {
	await withPage("", async ({around, post}) => {
		Assert.equal(
			await around(() => {
				post.attachShadow({mode: "open"}).innerHTML =
					"<style>slot { color: red }</style><slot></slot>";
			}),
			RED,
		);
	});
});

test("a shadow root's sheets changed while it is out apply", async () => {
	await withPage("", async ({around, post, window}) => {
		const root = post.attachShadow({mode: "open"});
		root.innerHTML = "<slot></slot>";
		Assert.notEqual(await around(() => {}), RED);
		const sheet = new window.CSSStyleSheet();
		sheet.replaceSync(":host { color: red }");
		Assert.equal(
			await around(() => {
				root.adoptedStyleSheets = [sheet];
			}),
			RED,
		);
	});
});

test("a node moved into a shadow tree just put back is restyled", async () => {
	await withPage(
		"em { color: red }",
		async ({around, document, post, window}) => {
			const root = post.attachShadow({mode: "open"});
			root.innerHTML = "<div></div><slot></slot>";
			const moved = document.createElement("em");
			document.body.append(moved);
			await around(() => {});
			Assert.equal(window.getComputedStyle(moved).color, RED);
			const parent = post.parentNode!;
			post.remove();
			// Handles the removal, which stops observing the shadow root.
			void window.getComputedStyle(moved).color;
			parent.append(post);
			root.firstElementChild!.append(moved);
			Assert.notEqual(window.getComputedStyle(moved).color, RED);
		},
	);
});

test("a used height read before a layout change isn't kept", async () => {
	await withPage("", async ({document, post, window}) => {
		const style = window.getComputedStyle(post);
		const before = style.height;
		post.append(document.createElement("div"), "more");
		post.lastElementChild!.textContent = "a line";
		Assert.notEqual(style.height, before);
	});
});

test("a subtree whose parent moved while it was out is restyled", async () => {
	await withPage(".on i { color: red }", async ({around, document}) => {
		const main = document.querySelector("main")!;
		const div = document.createElement("div");
		div.className = "on";
		document.body.append(div);
		Assert.equal(await around(() => div.append(main)), RED);
	});
});

test("a change above a subtree just before it leaves shows", async () => {
	await withPage(
		"[data-on] i { color: red }",
		async ({around, document, post}) => {
			const main = document.querySelector("main")!;
			main.setAttribute("data-on", "");
			post.remove();
			main.append(post);
			main.removeAttribute("data-on");
			await around(() => {});
			main.setAttribute("data-on", "");
			Assert.equal(await around(() => {}), RED);
		},
	);
});

test("the first subtree to leave shows a change made with it", async () => {
	await withPage("[data-on] i { color: red }", async ({around, document}) => {
		document.querySelector("main")!.setAttribute("data-on", "");
		Assert.equal(await around(() => {}), RED);
	});
});

test("a :has() answer changed just before a subtree leaves shows", async () => {
	await withPage(
		"article:has(.x) i { color: red }",
		async ({around, document, post}) => {
			const span = document.createElement("span");
			span.className = "x";
			post.append(span);
			Assert.equal(await around(() => {}), RED);
		},
	);
});

test("a :has() answer changed by a sibling as a subtree leaves shows", async () => {
	await withPage(
		"article:has(+ .x) i { color: red }",
		async ({around, document, post}) => {
			const span = document.createElement("span");
			span.className = "x";
			post.after(span);
			Assert.equal(await around(() => {}), RED);
		},
	);
});

test("a rule inserted in the task a subtree leaves in applies", async () => {
	await withPage("b { margin: 0 }", async ({document, post, window}) => {
		const main = post.parentNode!;
		document.querySelector("p")!.style.color = "blue";
		post.remove();
		document.styleSheets[0].insertRule("i { color: red }", 0);
		void window.getComputedStyle(main as Element).color;
		main.append(post);
		Assert.equal(
			window.getComputedStyle(document.querySelector("i")!).color,
			RED,
		);
	});
});

test(":target changed while a subtree is out shows", async () => {
	await withPage(":target { color: red }", async ({around, post, window}) => {
		post.id = "a";
		Assert.equal(
			await around(() => {
				window.location.hash = "#a";
			}),
			RED,
		);
		Assert.notEqual(
			await around(() => {
				window.location.hash = "#b";
			}),
			RED,
		);
	});
});

test("a nested shadow root's sheets changed while it is out apply", async () => {
	await withPage("", async ({around, document, post, window}) => {
		const shared = new window.CSSStyleSheet();
		shared.replaceSync("div { margin: 0 }");
		const root = post.attachShadow({mode: "open"});
		root.innerHTML = "<div></div>";
		root.adoptedStyleSheets = [shared];
		const nested = root.firstElementChild!.attachShadow({mode: "open"});
		nested.innerHTML = "<em>nested</em>";
		const sheet = new window.CSSStyleSheet();
		sheet.replaceSync("em { color: red }");
		await around(() => {});
		await around(() => {
			nested.adoptedStyleSheets = [sheet];
		});
		Assert.equal(window.getComputedStyle(nested.firstElementChild!).color, RED);
		Assert.ok(document.contains(post));
	});
});

test("a node assigned to another slot is restyled, in or out", async () => {
	await withPage("", async ({around, document, inner, post, window}) => {
		const root = document.querySelector("main")!.attachShadow({
			mode: "open",
			slotAssignment: "manual",
		});
		root.innerHTML = "<slot></slot><slot style='color: red'></slot>";
		const [plain, red] = root.querySelectorAll("slot");
		plain.assign(post);
		Assert.notEqual(await around(() => {}), RED);
		Assert.equal(await around(() => red.assign(post)), RED);
		plain.assign(post);
		Assert.notEqual(window.getComputedStyle(inner).color, RED);
		red.assign(post);
		Assert.equal(window.getComputedStyle(inner).color, RED);
	});
});
