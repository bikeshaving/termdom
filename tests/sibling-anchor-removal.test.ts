/**
 * A child that comes or goes changes what a sibling rule matches after it
 * if it was, or now is, the compound before the combinator. A child that
 * left may have changed before or after leaving, or been moved, so its own
 * keys at the batch say nothing of what it was; and an anchor that names
 * nothing of its own, as `:has(.x)` or `:is(.a, :lang(en))`, can be any
 * element. Each change must leave the list as a fresh page styles it.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils.js";

const R = "{ color: rgb(255, 0, 0) }";
const B = "<s>p</s><b class=a>a</b><i class=c>i</i><u class=c>u</u>";

function styles(dom: TermDOM): string {
	const out: string[] = [];
	const walk = (parent: ParentNode, depth: string): void => {
		for (const el of parent.children) {
			const s = dom.window.getComputedStyle(el);
			out.push(
				`${depth}${el.localName}#${el.id}.${el.className} ${s.color} ${s.fontWeight} ${s.display}`,
			);
			if (el.shadowRoot) walk(el.shadowRoot, depth + " /");
			walk(el, depth + " ");
		}
	};
	walk(dom.document.body, "");
	return out.join("\n");
}

function sib(
	name: string,
	css: string,
	body: string,
	change: (list: any, document: any) => void,
): void {
	test(name, async () => {
		const dom = new TermDOM({transport: new MockProcess().transport});
		dom.document.head.innerHTML = `<style>${css}</style>`;
		dom.document.body.innerHTML = `<div id=L>${body}</div><div id=P2></div>`;
		await dom.attach();
		await nextFrame(dom);
		styles(dom);
		change(dom.document.getElementById("L"), dom.document);
		await nextFrame(dom);
		const after = styles(dom);
		const whole = new TermDOM({transport: new MockProcess().transport});
		whole.document.head.innerHTML = dom.document.head.innerHTML;
		whole.document.body.innerHTML = dom.document.body.innerHTML;
		await whole.attach();
		expect(after).toBe(styles(whole));
		await dom.dispose();
		await whole.dispose();
	});
}

sib("moved to other parent then class dropped", `.a ~ .c ${R}`,
	"<s>p</s><b class=a>a</b><i class=c>i</i><u class=c>u</u>",
	(l, d) => {
		const a = l.querySelector(".a");
		d.getElementById("P2").append(a);
		a.className = "";
	});

sib("moved to detached parent then class dropped", `.a ~ .c ${R}`,
	"<s>p</s><b class=a>a</b><i class=c>i</i><u class=c>u</u>",
	(l, d) => {
		const a = l.querySelector(".a");
		d.createElement("div").append(a);
		a.className = "";
	});

sib("removed, reinserted elsewhere in same parent... class dropped", `.a ~ .c ${R}`,
	"<s>p</s><b class=a>a</b><i class=c>i</i><u class=c>u</u><em>e</em>",
	(l) => {
		const a = l.querySelector(".a");
		l.append(a);
		a.className = "";
	});

sib("non-anchor gains class while moved in", `.a ~ .c ${R}`,
	"<s>p</s><i class=c>i</i><u class=c>u</u>",
	(l, d) => {
		const a = d.createElement("b");
		d.getElementById("P2").append(a);
		a.remove();
		a.className = "a";
		l.querySelector("s").after(a);
		a.className = "";
		a.remove();
	});

sib(":has anchor removed", `:has(.x) ~ .c ${R}`,
	"<s>p</s><b><em class=x>a</em></b><i class=c>i</i><u class=c>u</u>",
	(l) => l.querySelector("b").remove());

sib(":is(.a, *) anchor removed", `:is(.a, b) ~ .c ${R}`,
	"<s>p</s><b>a</b><i class=c>i</i><u class=c>u</u>",
	(l) => l.querySelector("b").remove());

sib(":is(.a, :not(.q)) anchor removed", `:is(.a, :hover, *) ~ .c ${R}`,
	"<s>p</s><b>a</b><i class=c>i</i><u class=c>u</u>",
	(l) => l.querySelector("b").remove());

sib("two records", `.a + .c ${R} :last-child {font-weight: 700}`,
	"<s>p</s><b class=a>a</b><em>x</em><i class=c>i</i><u class=c>u</u><s>q</s><b class=a>a</b><em>x</em><i class=c>i</i>",
	(l, d) => {
		for (const e of l.querySelectorAll("em")) e.remove();
		l.append(d.createElement("q"));
	});

sib("text between", `.a + .c ${R}`,
	"<s>p</s> t <b class=a>a</b> t <em>x</em> t <i class=c>i</i> t <u class=c>u</u>",
	(l) => {
		l.querySelector("em").remove();
	});

sib("moveBefore then class", `.a ~ .c ${R}`,
	"<s>p</s><b class=a>a</b><i class=c>i</i><u class=c>u</u>",
	(l, d) => {
		const a = l.querySelector(".a");
		d.getElementById("P2").moveBefore(a, null);
		a.className = "";
	});

sib("subtree removed, inner changed", `.a ~ .c ${R} .w > .a ~ .c ${R}`,
	"<s>p</s><b class=a>a</b><i class=c>i</i><u class=c>u</u>",
	(l) => {
		const a = l.querySelector(".a");
		a.remove();
		l.querySelector("s").after(a);
		a.className = "";
	});

sib("changed then removed", `.a ~ .c ${R}`, B,
	(l) => {
		const a = l.querySelector(".a");
		a.className = "";
		a.remove();
	});

sib("changed then moved to other parent", `.a ~ .c ${R}`, B,
	(l, d) => {
		const a = l.querySelector(".a");
		a.className = "";
		d.getElementById("P2").append(a);
	});

sib("id changed then removed", `#k ~ .c ${R}`, "<s>p</s><b id=k>a</b><i class=c>i</i><u class=c>u</u>",
	(l) => {
		const a = l.querySelector("#k");
		a.removeAttribute("id");
		a.remove();
	});

sib("attr changed then removed", `[data-x] + i ~ .c ${R}`, "<s>p</s><b data-x>a</b><i class=c>i</i><u class=c>u</u>",
	(l) => {
		const a = l.querySelector("b");
		a.removeAttribute("data-x");
		a.remove();
	});

sib("remove, change, append elsewhere, remove", `.a ~ .c ${R}`, B,
	(l, d) => {
		const a = l.querySelector(".a");
		a.remove();
		a.className = "";
		d.getElementById("P2").append(a);
		a.remove();
	});

sib("gains class then inserted then loses... no-op", `.a ~ .c ${R}`, "<s>p</s><i class=c>i</i><u class=c>u</u>",
	(l, d) => {
		const a = d.createElement("b");
		a.className = "a";
		l.querySelector("s").after(a);
	});

sib("inserted then gains class", `.a ~ .c ${R}`, "<s>p</s><i class=c>i</i><u class=c>u</u>",
	(l, d) => {
		const a = d.createElement("b");
		l.querySelector("s").after(a);
		a.className = "a";
	});

sib("has(.x):first-child prepend (base check)", `:has(.x):first-child ${R}`, "<b><em class=x>e</em></b><i>i</i>",
	(l, d) => {
		l.querySelector("b").before(d.createElement("s"));
	});

sib("has(.x) + .c insertion between", `:has(.x) + .c ${R}`, "<s>p</s><b><em class=x>e</em></b><i class=c>i</i><u class=c>u</u>",
	(l) => {
		l.querySelector("b").remove();
	});

sib("has(.x) ~ .c anchor added", `:has(.x) ~ .c ${R}`, "<s>p</s><i class=c>i</i><u class=c>u</u>",
	(l, d) => {
		const b = d.createElement("b");
		b.innerHTML = "<em class=x>e</em>";
		l.querySelector("s").after(b);
	});

sib("div:has(img) ~ p style", `b:has(.x) ~ .c ${R}`, "<s>p</s><b><em class=x>e</em></b><i class=c>i</i><u class=c>u</u>",
	(l) => {
		l.querySelector("b").remove();
	});

sib(":is(:has(.x), .q) ~ .c", `:is(:has(.x), .q) ~ .c ${R}`, "<s>p</s><b><em class=x>e</em></b><i class=c>i</i><u class=c>u</u>",
	(l) => {
		l.querySelector("b").remove();
	});

sib(":where(.a, :empty) ~ .c", `:where(.a, :empty) ~ .c ${R}`, "<s>p</s><b></b><i class=c>i</i><u class=c>u</u>",
	(l) => {
		l.querySelector("b").remove();
	});

sib(":is(.a, :hover, [data-q]) ~ .c via lang", `:is(.a, :lang(en)) ~ .c ${R}`, "<s lang=fr>p</s><b lang=en>x</b><i lang=fr class=c>i</i><u lang=fr class=c>u</u>",
	(l) => {
		l.querySelector("b").remove();
	});

sib("subtree of removed anchor changed: .a:has(.x)", `.a:has(.x) ~ .c ${R}`, "<s>p</s><b class=a><em class=x>e</em></b><i class=c>i</i><u class=c>u</u>",
	(l) => {
		const b = l.querySelector("b");
		b.remove();
		b.firstChild.className = "";
	});
