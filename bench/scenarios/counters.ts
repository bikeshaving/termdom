import {measure, mount, nextFrame, silence} from "../harness.ts";

const CSS = `
body { counter-reset: section ref }
h2 { counter-increment: section }
h2::before { content: counter(section) ". " }
.cite { counter-increment: ref }
.cite::after { content: "[" counter(ref) "]" }
.hidden { display: none }
`;

function section(i: number): string {
	return `<section><h2>Section ${i}</h2><p id=p${i}>Text <span class=cite></span> ` +
		"and <b>more</b></p><ul><li>a</li><li>b</li></ul></section>";
}

{
	const {proc, dom} = await mount(120, 40);
	silence(proc);
	const {document} = dom;
	document.head.innerHTML = `<style>${CSS}</style>`;
	document.body.innerHTML = Array.from({length: 400}, (_, i) => section(i))
		.join("");
	await nextFrame(dom);
	const changes = [
		() => document.head.append(document.createElement("script")),
		(i: number) =>
			document.querySelector(`#p${(i * 37) % 400} b`)!.classList.toggle(
				"hidden",
			),
		(i: number) =>
			document.querySelector(`#p${(i * 53) % 400}`)!.nextElementSibling!
				.append(document.createElement("li")),
	];
	await measure(
		"counters: 15 tasks that add a script, hide a box or add an item, " +
			"under 800 counter readers",
		5,
		async (step) => {
			for (let i = 0; i < 15; i++) {
				changes[i % 3](step * 15 + i);
				await nextFrame(dom);
			}
		},
		2,
	);
	dom.dispose();
}
