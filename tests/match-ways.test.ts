/**
 * Rules a compound can match more than one way, where one way has none
 * of the keys the others do. The sibling index named such a compound by
 * the keys written in it, and an element matching the way without them
 * was not restyled when its siblings or its children changed.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

test(":is(.c, :first-child) with no class restyles when a sibling comes before it", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML =
		"<style>:is(.c, :first-child) { background-color: rgb(255, 0, 0) }</style>";
	dom.document.body.innerHTML = "<div><b>b</b><i>i</i></div>";
	await dom.attach();
	await nextFrame(dom);
	const b = dom.document.querySelector("b")!;
	const read = (): string => dom.window.getComputedStyle(b).backgroundColor;
	expect(read()).toBe("rgb(255, 0, 0)");
	b.before(dom.document.createElement("s"));
	expect(read()).toBe("rgba(0, 0, 0, 0)");
	await nextFrame(dom);
	await dom.dispose();
});

test(":where(.c, :empty) ~ .a restyles when the empty one is filled", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML =
		"<style>:where(.c, :empty) ~ .a { background-color: rgb(255, 0, 0) }</style>";
	dom.document.body.innerHTML = "<div><p></p><span class=a>a</span></div>";
	await dom.attach();
	await nextFrame(dom);
	const a = dom.document.querySelector(".a")!;
	const read = (): string => dom.window.getComputedStyle(a).backgroundColor;
	expect(read()).toBe("rgb(255, 0, 0)");
	dom.document.querySelector("p")!.append(dom.document.createElement("s"));
	expect(read()).toBe("rgba(0, 0, 0, 0)");
	await nextFrame(dom);
	await dom.dispose();
});
