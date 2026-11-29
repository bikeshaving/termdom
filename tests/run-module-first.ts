/**
 * Loads one module of the engine before any other, then the engine, and
 * checks the members a document takes from several modules. Run by
 * load-order.test.ts, a process for each module.
 */
import {MockProcess} from "./test-utils.ts";

await import(`../src/${process.argv[2]}`);
const {TermDOM} = await import("../src/index.ts");

const dom = new TermDOM({
	transport: new MockProcess().transport,
	html: "<style>p.a { color: red }</style><main><p class=a style=\"margin-left: 2px\">x</p></main><iframe srcdoc=\"<b>y</b>\"></iframe>",
});
const {document, window} = dom;
const p = document.querySelector("main > p.a")!;
const iframe = document.querySelector("iframe")!;
const checks: Record<string, unknown> = {
	querySelectorAll: document.querySelectorAll("p").length === 1,
	matches: p.matches(":first-child"),
	closest: p.closest("main") === document.querySelector("main"),
	style: (p as HTMLElement).style.marginLeft === "2px",
	computed: window.getComputedStyle(p).color === "rgb(255, 0, 0)",
	styleSheets: document.styleSheets.length === 1,
	sheet: document.querySelector("style")!.sheet === document.styleSheets[0],
	supports: window.CSS.supports("(display: grid) and (not (display: nope))"),
	matchMedia: window.matchMedia("(min-width: 1px)").matches,
	frame: iframe.contentDocument!.querySelector("b")!.textContent === "y",
	frameWindow: iframe.contentWindow!.parent === window,
};
dom.dispose();

const failed = Object.keys(checks).filter((name) => checks[name] !== true);
if (failed.length > 0) {
	process.stderr.write(`${failed.join(", ")}\n`);
	process.exit(1);
}
process.exit(0);
