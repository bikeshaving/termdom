/**
 * Children that come and go under rules that style what is inside a child
 * by where it stands, as `.card:last-child .title` does.
 */
import {measure, mount, nextFrame, silence} from "../harness.ts";

const CSS = `
.card .title { font-weight: bold; }
.card .meta span { color: gray; }
.section:first-child .title { text-decoration: underline; }
:nth-last-child(1 of [class]) .title { margin-bottom: 0; }
div:nth-last-child(n+3) ~ div .meta { padding-left: 1ch; }
`;

function section(index: number): string {
	return `<div class="section">${Array.from({length: 100}, (_, i) =>
		`<div class="card"><div class="title">Card ${index * 100 + i}</div>` + `<div class="meta"><span>by</span><span>${i}</span></div></div>`,
	).join("")}</div>`;
}

const {proc, dom} = await mount(120, 40);
silence(proc);
const {document} = dom;
document.body.innerHTML =
	`<style>${CSS}</style>` +
	`<main>${Array.from({length: 20}, (_, i) => section(i)).join("")}</main>`;
await nextFrame(dom);
const main = document.querySelector("main");
await measure(
	"siblings: append a child to 20 sections of 100 cards, and remove it",
	10,
	async () => {
		const added = document.createElement("div");
		added.textContent = "x";
		main.append(added);
		await nextFrame(dom);
		added.remove();
		await nextFrame(dom);
	},
	3,
);
dom.dispose();
