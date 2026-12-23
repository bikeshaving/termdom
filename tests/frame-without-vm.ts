/**
 * Prints, as JSON, what a new frame's window has where the runtime has no
 * node:vm, as in isolated-vm. The engine looks for node:vm the first time
 * a frame is made, so the runtime's is hidden before the engine loads.
 */
const getBuiltinModule = process.getBuiltinModule.bind(process);
Object.defineProperty(process, "getBuiltinModule", {
	value: (id: string) =>
		id === "node:vm" || id === "vm" ? undefined : getBuiltinModule(id),
	configurable: true,
});

const {TermDOM} = await import("../src/index.ts");
const {canCreateRealms} = await import("../src/internal/realms.ts");
const {MockProcess, nextFrame} = await import("./test-utils.ts");

const terminal = new MockProcess({cols: 40, rows: 8});
const dom = new TermDOM({transport: terminal.transport});
const iframe = dom.document.createElement("iframe");
iframe.setAttribute("srcdoc", "<p>in the frame</p>");
dom.document.body.append(iframe);
const frame = iframe.contentWindow as any;
await nextFrame(dom);

// What the page makes and defines from here on is still the page's.
const {document, window} = dom as any;
document.body.insertAdjacentHTML("beforeend", "<x-late></x-late>");
window.customElements.define("x-late", class extends window.HTMLElement {});

process.stdout.write(
	JSON.stringify({
		realms: canCreateRealms(),
		builtins:
			frame.JSON === JSON &&
			frame.Object === Object &&
			frame.parseInt === parseInt &&
			frame.globalThis === frame,
		timers: typeof frame.setTimeout,
		parent: frame.parent === dom.window,
		frameElement: frame.frameElement === iframe,
		document: frame.document === iframe.contentDocument,
		display: frame.getComputedStyle(frame.document.body).display,
		pageNodes:
			new window.DocumentFragment().ownerDocument === document &&
			new window.Range().startContainer === document,
		upgraded:
			document.querySelector("x-late") instanceof
				window.customElements.get("x-late"),
		drawn: terminal.getPlainText().includes("in the frame"),
	}),
);
dom.dispose();
