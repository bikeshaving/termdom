import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess} from "./test-utils.js";

// A page that keeps the object getComputedStyle() returned reads the
// element's style as it is now, however many times it has changed.
for (const shadow of [false, true]) {
	for (const attached of [false, true]) {
		const where = `${shadow ? "in a shadow root" : "in the document"}${
			attached ? ", attached" : ""
		}`;
		test(`a kept computed style follows each change (${where})`, async () => {
			const terminal = new MockProcess({cols: 40, rows: 10});
			const dom = new TermDOM({transport: terminal.transport});
			const {document} = dom;
			const window = dom.window as any;
			const host = document.createElement("x-card");
			document.body.append(host);
			const root = shadow ? host.attachShadow({mode: "open"}) : host;
			root.innerHTML =
				"<style>b {}</style><style>p::before { content: 'x' }</style><p>t</p>";
			if (attached) {
				await dom.attach();
			}
			const p = root.querySelector("p")!;
			const [text, rules] = root.querySelectorAll("style");
			const adopted = new window.CSSStyleSheet();
			(shadow ? root as ShadowRoot : document).adoptedStyleSheets = [adopted];
			const style = window.getComputedStyle(p);
			const before = window.getComputedStyle(p, "::before");
			const changes: Record<string, (css: string, n: number) => void> = {
				text: (css) => {
					text.textContent = css;
				},
				insertRule: (css) => {
					rules.sheet!.insertRule(css, rules.sheet!.cssRules.length);
				},
				replaceSync: (css) => {
					adopted.replaceSync(css);
				},
				inline: (_css, n) => {
					p.style.color = `rgb(0, 0, ${n})`;
				},
			};
			let n = 0;
			for (const [name, change] of Object.entries(changes)) {
				for (let index = 0; index < 3; index++) {
					n++;
					change(`p { color: rgb(0, 0, ${n}); --n${n}: ${n} }`, n);
					expect([name, n, style.color]).toEqual([name, n, `rgb(0, 0, ${n})`]);
					expect(before.color).toBe(`rgb(0, 0, ${n})`);
					expect(style.length).toBe(window.getComputedStyle(p).length);
					if (name !== "inline") {
						expect([...style]).toContain(`--n${n}`);
					}
				}
			}
			p.remove();
			expect(style.color).toBe("");
			root.append(p);
			expect(style.color).toBe(`rgb(0, 0, ${n})`);
			await dom.dispose();
		});
	}
}
