/**
 * A window: the document's interfaces put together on one object, the
 * DOM's, the CSSOM's and the canvas's, with the timers and the rest a
 * script expects to find. It is built above all of them, so none of them
 * has to import another to be on it.
 */
import {
	CanvasGradient,
	CanvasPattern,
	CanvasRenderingContext2D,
	ImageBitmap,
	ImageData,
	Path2D,
} from "./canvas.ts";
import {CSSOM_INTERFACES} from "./cssom.ts";
import {
	cloneStructured,
	createWindowRegistry,
	type CustomElementRegistry,
	type Document,
	HTMLAudioElement,
	type HTMLIFrameElement,
	HTMLImageElement,
	parseHTMLDocument,
	runtime,
	setAttributeByName,
	setDocumentURL,
	startPendingImages,
	toImageDimension,
	Window,
} from "./dom.ts";
import {DOMException} from "./dom/errors.ts";
import {constructOnto, reportError} from "./dom/events.ts";
import {platform} from "./dom/interfaces.ts";
import {parseXMLDocument} from "./dom/parser.ts";
import {createRealm, rehomeClone} from "./realms.ts";
import {
	createWindowFetch,
	getDocumentLoader,
	setDocumentLoader,
} from "./resources.ts";
import {_} from "./slots.ts";
import type {setTimeout} from "./timers.ts";
import {
	type Constructor,
	installInterfaces,
	type Realm,
	runInRealm,
	windowMember,
} from "./webidl.ts";

// The classes a window exposes by name.
export const WINDOW_CLASSES = {
	...platform,
	...CSSOM_INTERFACES,
	CanvasGradient,
	CanvasPattern,
	CanvasRenderingContext2D,
	ImageBitmap,
	ImageData,
	Path2D,
} as unknown as Readonly<Record<string, Constructor>>;

// The properties ECMAScript gives a global object, but for globalThis.
const ECMASCRIPT_GLOBALS = [
	"Infinity",
	"NaN",
	"undefined",
	"eval",
	"isFinite",
	"isNaN",
	"parseFloat",
	"parseInt",
	"decodeURI",
	"decodeURIComponent",
	"encodeURI",
	"encodeURIComponent",
	"escape",
	"unescape",
	"AggregateError",
	"Array",
	"ArrayBuffer",
	"BigInt",
	"BigInt64Array",
	"BigUint64Array",
	"Boolean",
	"DataView",
	"Date",
	"Error",
	"EvalError",
	"FinalizationRegistry",
	"Float16Array",
	"Float32Array",
	"Float64Array",
	"Function",
	"Int8Array",
	"Int16Array",
	"Int32Array",
	"Iterator",
	"Map",
	"Number",
	"Object",
	"Promise",
	"Proxy",
	"RangeError",
	"ReferenceError",
	"RegExp",
	"Set",
	"SharedArrayBuffer",
	"String",
	"Symbol",
	"SyntaxError",
	"TypeError",
	"Uint8Array",
	"Uint8ClampedArray",
	"Uint16Array",
	"Uint32Array",
	"URIError",
	"WeakMap",
	"WeakRef",
	"WeakSet",
	"Atomics",
	"JSON",
	"Math",
	"Reflect",
	"Intl",
	"WebAssembly",
];

// What the specs give secure pages alone.
const SECURE_INTERFACES = [
	"Clipboard",
	"ClipboardItem",
	"CryptoKey",
	"SubtleCrypto",
];

// A window starts with its interfaces and the timers any script expects
// to find. The display fills in the rest (sizing, scrolling, animation
// frames, the clipboard) as it mounts the document. A frame's window in a
// realm of its own is its realm's global object, with the realm's interfaces, and its timers
// run with the realm active.
function buildWindow(
	document: Document,
	secure: boolean,
	realm: Realm | null = null,
	framed = false,
): Window {
	let window: Record<string, unknown>;
	if (realm === null) {
		window = new Window(document, framed, secure) as unknown as Record<
			string,
			unknown
		>;
	} else {
		// The window keeps the prototype it is built with under its named
		// properties, so it takes the realm's first.
		Object.setPrototypeOf(realm.global, realm.prototypes.get(Window)!);
		window = runInRealm(realm, () =>
			constructOnto(realm.global, () => new Window(document, true, secure)),
		) as unknown as
			Record<string, unknown>;
	}
	_(window as unknown as Window).realm = realm;
	_(window as unknown as Window).buildFrameWindow = (
		source,
		url,
		registry,
		frame,
	) =>
		buildFrameWindow(window as unknown as Window, source, url, registry, frame);
	// HTML reports an exception a timer or a microtask lets escape, as it
	// does a listener's, and the page goes on. The runtime's own would end
	// the process.
	const guard = (handler: unknown, args: unknown[]): unknown =>
		typeof handler !== "function"
			? handler
			: () => {
				runInRealm(realm, () => {
					try {
						(handler as (...args: unknown[]) => void)(...args);
					} catch (error) {
						reportError(error, document);
					}
				});
			};
	// The page's outstanding timers, which stop with the window, by the
	// number HTML hands the page for each: the runtime's own handle is the
	// runtime's object.
	const timers = new Map<number, ReturnType<typeof setTimeout>>();
	_(window as unknown as Window).timers = timers;
	let lastTimerId = 0;
	const clearTimer = (id: unknown) => {
		const key = Number(id);
		const handle = timers.get(key);
		if (handle !== undefined) {
			timers.delete(key);
			runtime.clearTimeout(handle);
		}
	};
	_(window as unknown as Window).processTimers = {
		setTimeout: (handler: unknown, timeout?: number, ...args: unknown[]) =>
			runtime.setTimeout(guard(handler, args) as () => void, timeout),
		setInterval: (handler: unknown, timeout?: number, ...args: unknown[]) =>
			runtime.setInterval(guard(handler, args) as () => void, timeout),
	};
	Object.assign(
		window,
		WINDOW_CLASSES,
		Object.fromEntries(realm?.interfaces ?? getInterfaceObjects()),
		{
		// The platform's DOMException, which is the one the DOM and the CSSOM
		// throw. A caller's `instanceof DOMException` has to match the class
		// the engine builds its errors from.
			DOMException,
			// The runtime's File, which its FormData, Blob and fetch take.
			File: globalThis.File,
			setTimeout: (handler: unknown, timeout?: number, ...args: unknown[]) => {
				const guarded = guard(handler, args);
				const id = ++lastTimerId;
				timers.set(
					id,
					runtime.setTimeout(
						(typeof guarded === "function"
							? () => {
								timers.delete(id);
								(guarded as () => void)();
							}
							: guarded) as () => void,
						timeout,
					),
				);
				return id;
			},
			clearTimeout: clearTimer,
			setInterval: (handler: unknown, timeout?: number, ...args: unknown[]) => {
				const id = ++lastTimerId;
				timers.set(
					id,
					runtime.setInterval(guard(handler, args) as () => void, timeout),
				);
				return id;
			},
			clearInterval: clearTimer,
			queueMicrotask: (callback: unknown) => {
				if (typeof callback !== "function") {
					throw new TypeError("queueMicrotask needs a function");
				}
				runtime.queueMicrotask(guard(callback, []) as () => void);
			},
			atob: runtime.atob,
			btoa: runtime.btoa,
			fetch: runtime.fetch,
			structuredClone: (
				value: unknown,
				options: StructuredSerializeOptions = {},
			) => {
				const clone = (options.transfer ?? []).length > 0
					? runtime.structuredClone(value, options)
					: runInRealm(realm, () =>
						cloneStructured(value, "execute 'structuredClone' on 'Window'"),
					);
				return realm === null ? clone : rehomeClone(clone, realm);
			},
		});
	if (!secure) {
		for (const name of SECURE_INTERFACES) {
			delete window[name];
		}
	}
	// HTML's legacy factories: new Image(width, height) is an <img> in this
	// window's document, and new Audio(src) an <audio> that preloads.
	const defineFactory = (
		name: "Image" | "Audio",
		type: typeof HTMLImageElement | typeof HTMLAudioElement,
		build: (...args: any[]) => Element,
	): void => {
		const factory = function (this: unknown, ...args: unknown[]) {
			if (new.target === undefined) {
				throw new TypeError(`${name} is a constructor`);
			}
			return build(...args);
		};
		Object.defineProperty(factory, "name", {value: name});
		Object.defineProperty(factory, "prototype", {
			value: realm?.prototypes.get(type) ?? type.prototype,
		});
		if (realm !== null) {
			Object.setPrototypeOf(factory, realm.functionPrototype);
		}
		window[name] = factory;
	};
	defineFactory("Image", HTMLImageElement, (width?, height?) => {
		const image = document.createElement("img");
		if (width !== undefined) {
			setAttributeByName(image, "width", String(toImageDimension(width)));
		}
		if (height !== undefined) {
			setAttributeByName(image, "height", String(toImageDimension(height)));
		}
		return image;
	});
	defineFactory("Audio", HTMLAudioElement, (src?) => {
		const audio = document.createElement("audio");
		setAttributeByName(audio, "preload", "auto");
		if (src !== undefined) {
			setAttributeByName(audio, "src", String(src));
		}
		return audio;
	});
	window.window = window;
	window.self = window;
	for (const name of Object.keys(window)) {
		// Not read through a getter, which would build what it gives.
		const value = Object.getOwnPropertyDescriptor(window, name)!.value as
			unknown;
		if (typeof value === "function" && /^[a-z]/.test(name)) {
			window[name] = windowMember(
				window,
				name,
				value as (...args: never[]) => unknown,
			);
		}
	}
	// A frame's window with no realm of its own has this realm's built-ins,
	// as a global object has: a page takes JSON from a new frame to have
	// one nothing has patched.
	if (realm === null && framed) {
		const engine = globalThis as Record<string, unknown>;
		for (const name of ECMASCRIPT_GLOBALS) {
			if (name in engine && !(name in window)) {
				Object.defineProperty(window, name, {
					value: engine[name],
					writable: true,
					enumerable: false,
					configurable: true,
				});
			}
		}
		if (!("globalThis" in window)) {
			Object.defineProperty(window, "globalThis", {
				value: window,
				writable: true,
				enumerable: false,
				configurable: true,
			});
		}
	}
	startPendingImages(document as unknown as globalThis.Document);
	return window as unknown as Window;
}

// The window's interface objects, laid out before the first document is
// made, so that every platform object has its unforgeable members.
function getInterfaceObjects(): ReadonlyMap<string, Constructor> {
	return installInterfaces(WINDOW_CLASSES);
}

// A frame's document and window, built in a realm of their own where the
// runtime can make one. Its handler attributes stay inert, as a frame's
// did before it had a realm, and its requests are the window's it is in:
// held to the same policy, and offered to the same fetch listeners.
function buildFrameWindow(
	parent: Window,
	source: string,
	url: string,
	registry: CustomElementRegistry,
	frame: HTMLIFrameElement,
): {document: Document; window: Window} {
	const realm = createRealm();
	return runInRealm(realm, () => {
		const document = parseHTMLDocument(source, url, true, registry);
		if (realm !== null) {
			realm.document = document;
		}
		const window = buildWindow(document, _(parent).secure, realm, true);
		const windowSlots = _(window);
		windowSlots.parentWindow = parent;
		windowSlots.frameOwner = frame;
		const loader = getDocumentLoader(parent);
		if (loader !== null) {
			setDocumentLoader(window, loader);
			(window as unknown as Record<string, unknown>).fetch = windowMember(
				window,
				"fetch",
				createWindowFetch(document, loader),
			);
		}
		return {document, window};
	});
}

/**
 * Parse a document from markup and display it in a window of its own. An
 * XML content type parses as XML, which is what a frame whose src names a
 * .xml, .xhtml or .svg file holds.
 */
export function createWindow(
	source: string,
	url?: string,
	contentType = "text/html",
	scripting = false,
	secure = true,
): Window {
	getInterfaceObjects();
	if (contentType === "text/html") {
		return buildWindow(
			parseHTMLDocument(source, url, true, createWindowRegistry(), scripting),
			secure,
		);
	}
	const document = parseXMLDocument(source, contentType);
	const documentSlots = _(document);
	documentSlots.registry = createWindowRegistry();
	if (url !== undefined) {
		setDocumentURL(document, url);
	}
	return buildWindow(document, secure);
}
