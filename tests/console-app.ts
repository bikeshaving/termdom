/**
 * The program console.test.ts runs in a pseudo-terminal. It shows what it
 * hears and appends each event to the file TERMDOM_CONSOLE_LOG names.
 */
import {appendFileSync} from "node:fs";

import {TermDOM} from "../src/index.ts";

const LOG = process.env.TERMDOM_CONSOLE_LOG;

function log(type: string, detail: Record<string, unknown> = {}): void {
	if (LOG !== undefined) {
		appendFileSync(LOG, `${JSON.stringify({type, ...detail})}\n`);
	}
}

const term = new TermDOM();
const {document} = term;
const window = document.defaultView!;
document.body.innerHTML = `
	<p id="size"></p>
	<p id="heard">heard nothing</p>
`;
const size = document.getElementById("size")!;
const heard = document.getElementById("heard")!;

function showSize(): void {
	size.textContent = `size ${window.innerWidth}x${window.innerHeight}`;
}

document.addEventListener("keydown", (event) => {
	heard.textContent = `key ${event.key}`;
	log("key", {key: event.key, ctrlKey: event.ctrlKey});
});
document.addEventListener("paste", (event) => {
	const text = event.clipboardData!.getData("text/plain");
	heard.textContent = `paste ${text}`;
	log("paste", {text});
	event.preventDefault();
});
document.addEventListener("mousedown", (event) => {
	heard.textContent = `mouse ${event.clientX},${event.clientY}`;
	log("mouse", {x: event.clientX, y: event.clientY});
});
window.addEventListener("resize", () => {
	showSize();
	log("resize", {cols: window.innerWidth, rows: window.innerHeight});
});
term.addEventListener("cellchange", (event) => {
	const {width, height} = event as Event & {width: number; height: number};
	log("cell", {width, height});
});
window.addEventListener("beforeunload", () => {
	log("close");
});

showSize();
await term.attach();
log("ready", {cols: window.innerWidth, rows: window.innerHeight});
