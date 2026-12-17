/**
 * The changes the read trace found unrestyled, one reproduction each. The
 * trace, on with `TERMDOM_TRACE` set to a path, notes what every match
 * reads, and after each change names the elements whose match read what
 * changed and were neither restyled nor matched again. Each case here is
 * one whose match then came to other rules than its style holds.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

// The sibling index names a compound by the keys written anywhere in it,
// and those inside :has() name what is under the element, so the element
// is taken for one no sibling test reads. A color would hide it: the root
// matches the rule too, and passes its color down.
test.todo(":has(.x):first-child stops matching when a sibling comes before it", async () => {
	const dom = new TermDOM({transport: new MockProcess().transport});
	dom.document.head.innerHTML =
		"<style>:has(.x):first-child { background-color: rgb(255, 0, 0) }</style>";
	dom.document.body.innerHTML =
		"<div><b><em class=x>e</em></b><i>i</i></div>";
	await dom.attach();
	await nextFrame(dom);
	const b = dom.document.querySelector("b")!;
	const read = (): string => dom.window.getComputedStyle(b).backgroundColor;
	expect(read()).toBe("rgb(255, 0, 0)");
	b.before(dom.document.createElement("s"));
	expect(read()).toBe("rgba(0, 0, 0, 0)");
	await dom.dispose();
});
