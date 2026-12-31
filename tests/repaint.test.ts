/**
 * What a change repaints: the screen after it is the one a page that starts
 * with it draws.
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.ts";

const ROW =
	"display:flex;width:12ch\"><div style=\"flex:1;min-width:0;" +
	"white-space:nowrap;clip-path:inset(0 1ch)\">abcdefg<br>hijklmnopq</div>";

const CHANGES: Record<string, [string, (element: HTMLElement) => void]> = {
	"a box that turns sticky and shifts leaves its old rows": [
		"<div id=\"t\">one</div>two<p>three</p>",
		(element) => element.setAttribute("style", "position:sticky;top:1lh"),
	],
	"a fixed box in a layer behind the page is drawn when it changes": [
		"<div style=\"z-index:-1;position:relative\">x<p id=\"t\" style=\"" +
		"position:fixed;bottom:1lh;margin:0\">one</p></div>",
		(element) => element.textContent = "two",
	],
	"a box is drawn whole once its clip-path is gone": [
		"<p id=\"t\" style=\"clip-path:inset(0 1ch)\">abc</p>",
		(element) => element.removeAttribute("style"),
	],
	"a clip-path follows a box its sibling resizes": [
		`<div style="${ROW}<b id="t" style="height:1lh;flex:none">1234</b></div>`,
		(element) => element.textContent = "123456",
	],
};

for (const [name, [html, change]] of Object.entries(CHANGES)) {
	test(name, async () => {
		const draw = async (content: string) => {
			const proc = new MockProcess({cols: 40, rows: 10});
			const dom = new TermDOM({transport: proc.transport});
			dom.document.body.innerHTML = content;
			await nextFrame(dom);
			await dom.document.documentElement.requestFullscreen();
			await nextFrame(dom);
			return {dom, proc};
		};
		const changed = await draw(html);
		const before = changed.proc.getScreenContents();
		change(changed.dom.document.getElementById("t")!);
		await nextFrame(changed.dom);
		const fresh = await draw(changed.dom.document.body.innerHTML);
		const after = changed.proc.getScreenContents();
		expect(after).toBe(fresh.proc.getScreenContents());
		expect(after).not.toBe(before);
		changed.dom.dispose();
		fresh.dom.dispose();
	});
}
