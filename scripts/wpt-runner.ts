/**
 * Runs one web-platform-tests file against this engine.
 *
 * Each test is a testharness.js document of this engine's own DOM, attached in
 * a window with the engine's CSSOM. Its harness scripts are evaluated in
 * document order, at the global scope of a realm of the file's own whose
 * global is that window, because nothing here runs a document's scripts on
 * its own. The files are fetched into .wpt/ and kept.
 */

import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {createContext, runInContext} from "node:vm";

import {TermDOM} from "../src/index.ts";
import type {
	TerminalCloseInfo,
	TerminalSize,
} from "../src/internal/exchange.ts";
import {WPT_RAW} from "./wpt-ref.ts";
import {TESTDRIVER_VENDOR} from "./wpt-testdriver.ts";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const CACHE = join(ROOT, ".wpt");

export interface Subtest {
	name: string;
	status: number;
	message: string | null;
}

export interface Outcome {
	file: string;
	harness: string;
	subtests: Subtest[];
	error?: string;
}

export interface Suite {
	path: string;
	title: string;
	report: string;
	exclusions: Record<string, string>;
	deviations: Array<[string, string]>;
	scope: string;
}

/**
 * A test that has not finished in this long is recorded as a timeout.
 *
 * testharness.js runs a watchdog of its own -- ten seconds, after which it
 * ends every unfinished subtest and reports the file. A subtest waiting on an
 * event this environment never fires (a <link> load, say) is ended by that
 * watchdog and its file still scores, so this outlasts it: a file recorded as
 * a timeout here is one that never reached even testharness's own limit.
 */
const TIMEOUT_MS = 15000;
const FRAME_TIMEOUT_MS = 2000;

// Everything a file leaves behind: its engines, the frames' engines among
// them, and the timers its realm set. Each file's are released when it is
// done. Kept, five hundred documents' worth held gigabytes.
const fileEngines: TermDOM[] = [];

// An error no script caught goes where a browser sends it: an error or
// unhandledrejection event at the running file's window, which testharness
// listens for. One from a file already scored, a testdriver action still
// pending when its harness finished, is logged and does not stop the run.
let reportUncaught:
	((type: "error" | "unhandledrejection", reason: unknown) => void) | null =
		null;

function onUncaught(
	type: "error" | "unhandledrejection",
	reason: unknown,
): void {
	if (reportUncaught !== null) {
		reportUncaught(type, reason);
	} else {
		console.error(`uncaught after its file finished (${type}):`, reason);
	}
}

const fileTimers = new Set<ReturnType<typeof setTimeout>>();

/** A file of the suites, fetched once. Null when there is none. */
export async function cached(path: string): Promise<string | null> {
	const file = join(CACHE, path);
	if (existsSync(file)) {
		return readFileSync(file, "utf8");
	}
	const response = await fetch(`${WPT_RAW}/${path}`);
	if (!response.ok) {
		return null;
	}
	const text = await response.text();
	mkdirSync(dirname(file), {recursive: true});
	writeFileSync(file, text);
	return text;
}

/**
 * A TermDOM for a test document, attached to a terminal whose keyboard and
 * mouse are the testdriver shim. The suite is written against a browser
 * viewport of 800 by 600 CSS pixels; this engine's pixel is a cell, so the
 * terminal behind it is a grid of that size. Its output is discarded, except
 * that it says what kind of terminal it is, which the engine waits to hear.
 */
function mountEngine(
	html: string,
	url: string,
	input: ReadableStream<string>,
	answer: (text: string) => void,
): TermDOM {
	const termDOM = new TermDOM({
		colorDepth: "rgb",
		html,
		url,
		scripting: "enabled",
		transport: {
			cols: 800,
			rows: 600,
			readable: input,
			writable: new WritableStream<string>({
				write(text) {
					// White, as the page a browser draws the suite on is.
					if (text.includes("\x1b]11;?")) {
						answer("\x1b]11;rgb:ffff/ffff/ffff\x1b\\");
					}
					if (text.includes("\x1b[c")) {
						answer("\x1b[?62c");
					}
				},
			}),
			resizes: new ReadableStream<TerminalSize>({}, {highWaterMark: 0}),
			closed: new Promise<TerminalCloseInfo>(() => {}),
			ready: Promise.resolve(),
			interactive: true,
			sharesScreen: false,
			close() {},
		},
	});
	fileEngines.push(termDOM);
	return termDOM;
}

/** A script's or a sheet's URL against the suite directory, as a repo path. */
function resolvePath(src: string, suite: string): string {
	if (src.startsWith("/")) {
		return src.slice(1);
	}
	return `${suite}/${src}`;
}

export async function runFile(
	file: string,
	suite: Pick<Suite, "path" | "exclusions">,
	timeout = TIMEOUT_MS,
): Promise<Outcome> {
	try {
		return await runFileIn(file, suite, timeout);
	} finally {
		reportUncaught = null;
		for (const timer of fileTimers) {
			clearTimeout(timer);
			clearInterval(timer);
		}
		fileTimers.clear();
		for (const engine of fileEngines.splice(0)) {
			await engine.dispose();
		}
	}
}

async function runFileIn(
	file: string,
	suite: Pick<Suite, "path" | "exclusions">,
	timeout: number,
): Promise<Outcome> {
	if (file in suite.exclusions) {
		return {
			file,
			harness: "EXCLUDED",
			subtests: [],
			error: suite.exclusions[file],
		};
	}
	const html = await cached(`${suite.path}/${file}`);
	if (html === null) {
		return {file, harness: "ERROR", subtests: [], error: "not fetched"};
	}

	const url = `http://web-platform.test/${suite.path}/${file}`;
	let push: (text: string) => void = () => {};
	const input = new ReadableStream<string>({
		start(controller) {
			push = (text) => controller.enqueue(text);
		},
	});
	const engine = mountEngine(html, url, input, (text) => push(text));
	await engine.attach();
	const {window, document} = engine;

	const outcome: Outcome = {file, harness: "TIMEOUT", subtests: []};
	let timer: ReturnType<typeof setTimeout> | null = null;
	const done = new Promise<void>((resolve) => {
		(window as any).__complete = (
			tests: Subtest[],
			status: {status: number; message: string | null},
		) => {
			if (status.message) {
				outcome.error = status.message;
			}
			outcome.harness = ["OK", "ERROR", "TIMEOUT", "PRECONDITION_FAILED"][
				status.status
			];
			outcome.subtests = tests.map((test) => ({
				name: test.name,
				status: test.status,
				message: test.message ?? null,
			}));
			resolve();
		};
		timer = setTimeout(resolve, timeout);
		timer.unref?.();
	});

	// Sheets are not loaded from links here, so each is put in the link's place.
	// The fonts some name change nothing in a terminal.
	for (const link of document.querySelectorAll("link[rel=stylesheet]")) {
		const href = link.getAttribute("href") ?? "";
		const text = href.startsWith("/fonts/")
			? null
			: await cached(resolvePath(href, suite.path));
		if (text !== null) {
			const style = document.createElement("style");
			style.textContent = text;
			link.replaceWith(style);
		}
	}

	// Nor are frames loaded from the network, so each holds its page's text.
	for (const frame of document.querySelectorAll("iframe[src]")) {
		const text = await cached(
			resolvePath(frame.getAttribute("src")!, suite.path),
		);
		if (text !== null) {
			const loaded = new Promise((resolve) =>
				frame.addEventListener("load", resolve, {once: true}),
			);
			frame.removeAttribute("src");
			frame.setAttribute("srcdoc", text);
			await Promise.race([loaded, delay(FRAME_TIMEOUT_MS)]);
		}
	}

	const sources: string[] = [];
	let harnessLoaded = false;
	for (const script of document.querySelectorAll("script")) {
		const src = script.getAttribute("src");
		if (src) {
			if (/testharnessreport\.js$/.test(src)) {
				continue;
			}
			if (/testharness\.js$/.test(src)) {
				harnessLoaded = true;
			}
			if (/testdriver-vendor\.js$/.test(src)) {
				sources.push(TESTDRIVER_VENDOR);
				continue;
			}
			const text = await cached(resolvePath(src, suite.path));
			if (text === null) {
				return {
					file,
					harness: "ERROR",
					subtests: [],
					error: `missing script ${src}`,
				};
			}
			sources.push(text);
		} else if (script.getAttribute("type") === "module") {
			const flattened = await flattenModule(
				script.textContent ?? "",
				suite.path,
			);
			if (flattened === null) {
				return {
					file,
					harness: "ERROR",
					subtests: [],
					error: "unresolved module import",
				};
			}
			sources.push(flattened);
		} else {
			sources.push(script.textContent ?? "");
		}
	}

	// A reftest carries no testharness, so there are no subtests to count: it
	// is scored by pixels a terminal has no way to compare.
	if (!harnessLoaded) {
		return {file, harness: "REFTEST", subtests: []};
	}

	const engineWindow = window as unknown as {
		dispatchEvent(event: object): boolean;
		ErrorEvent: new (type: string, init: object) => object;
		Event: new (type: string) => object;
	};
	reportUncaught = (type, reason) => {
		if (type === "error") {
			engineWindow.dispatchEvent(
				new engineWindow.ErrorEvent("error", {
					error: reason,
					message: (reason as Error)?.message ?? String(reason),
				}),
			);
			return;
		}
		const event = new engineWindow.Event("unhandledrejection");
		Object.defineProperty(event, "reason", {value: reason});
		engineWindow.dispatchEvent(event);
	};
	// A browser runs the handler in the scope its scripts share, which here is
	// the realm.
	const onload = document.body?.getAttribute("onload") ?? "";
	document.body?.removeAttribute("onload");
	const realm = createRealm(window);
	(realm as Record<string, unknown>).__termdomDriverInput = (text: string) =>
		push(text);
	try {
		// One block at global scope for the whole file: the harness and the test
		// share it exactly as they share a document's script scope. `var` and
		// function declarations land on the global, where a test that evals a
		// name finds them; `let` and `const` stay in the file's own scope. A
		// browser's global is the window: the realm mirrors the window's
		// members, and a name it does not hold, a named property, resolves
		// through the engine window.
		(realm as Record<string, unknown>).__termdomWindow = windowScope(
			realm,
			window,
		);
		runInContext(
			`with (__termdomWindow) {\n${sources.join("\n;\n")}\n;\nadd_completion_callback(__complete);\n}`,
			realm,
		);
		// The load event is a task of its own, not the tail of the script that
		// built the document. testharness.js starts a promise_test's body on a
		// microtask, and a body whose first act is to wait for load has to get
		// its listener in before the event -- which it cannot if the event is
		// dispatched by the same synchronous run that defined the test.
		setTimeout(() => {
			document.dispatchEvent(new window.Event("DOMContentLoaded"));
			window.dispatchEvent(new window.Event("load"));
			runInContext(`with (__termdomWindow) {\n${onload}\n}`, realm);
		}, 0);
	} catch (error) {
		return {
			file,
			harness: "ERROR",
			subtests: [],
			error: (error as Error).message,
		};
	}

	await done;
	if (timer !== null) {
		clearTimeout(timer);
	}
	// The harness reports its results from a callback of its own after the
	// completion one, so let it run before the file is done with.
	await new Promise((resolve) => setTimeout(resolve, 0));
	return outcome;
}

/**
 * The scope that makes the engine window the realm's global for name
 * lookup. A name the realm owns is the realm's, as it would be the window's
 * own property; any other name the engine window answers is read from and
 * written to the window, so every value is the engine's. A `with` scope
 * must answer `has` for names it cannot list in advance, which only a Proxy
 * can.
 */
function windowScope(realm: object, window: object): object {
	// The target is an empty object, not the window: a Proxy may not deny
	// a non-configurable property its target owns, and the window's
	// unforgeable `location` is one, which the realm also owns.
	// eslint-disable-next-line no-restricted-globals
	return new Proxy(Object.create(null), {
		has(_target, name): boolean {
			return !Object.prototype.hasOwnProperty.call(realm, name) &&
				name in window;
		},
		get(_target, name): unknown {
			return Reflect.get(window, name, window);
		},
		set(_target, name, value): boolean {
			return Reflect.set(window, name, value, window);
		},
	});
}

/** Put every name on the realm, over whatever the window already put there. */
function defineAll(
	scope: Record<string, unknown>,
	values: Record<string, unknown>,
): void {
	for (const [name, value] of Object.entries(values)) {
		Object.defineProperty(scope, name, {
			value,
			writable: true,
			enumerable: true,
			configurable: true,
		});
	}
}

/**
 * A realm of the file's own, with the file's window as its global.
 *
 * A classic script reads `document`, `window` and the CSSOM interfaces off its
 * global, and a browser gives each document a realm that is thrown away with
 * it. One realm per file is what makes a file's damage the file's: a fixture
 * that installs an accessor on `Array.prototype` -- as
 * adoptedstylesheets-observablearray does, to watch for a backing list -- and
 * does not reach its own cleanup line poisons only its own arrays, not the
 * ones this engine, its parser and the next file are built out of.
 *
 * The realm's intrinsics are its own; the DOM and CSSOM objects in it are this
 * engine's, reached across the boundary exactly as a browser's page script
 * reaches the UA's.
 */
function createRealm(window: globalThis.Window): object {
	// Every name the window carries, own or inherited, enumerable or not: the
	// DOM and CSSOM interface objects live on Window.prototype and a test reads
	// them as bare globals. A realm's global is a flat object, so the chain is
	// flattened into it -- accessors and methods still answering as the window,
	// which is the object they were written for.
	const scope: Record<string, unknown> = {};
	const chain: object[] = [];
	// The window's named properties object, the one level with no
	// constructor of its own, is left out: its names come and go with the
	// document, so they are read live through the window scope instead.
	for (
		let level: object | null = window;
		level !== null && level !== Object.prototype;
		level = Object.getPrototypeOf(level) as object | null
	) {
		if (
			level === window ||
			Object.prototype.hasOwnProperty.call(level, "constructor")
		) {
			chain.unshift(level);
		}
	}
	for (const level of chain) {
		for (const [name, descriptor] of Object.entries(
			Object.getOwnPropertyDescriptors(level),
		)) {
			if (name === "constructor") {
				continue;
			}
			if (descriptor.get || descriptor.set) {
				const {get, set} = descriptor;
				Object.defineProperty(scope, name, {
					configurable: true,
					enumerable: descriptor.enumerable,
					get: get && ((): unknown => get.call(window)),
					set: set && ((value: unknown): void => set.call(window, value)),
				});
				continue;
			}
			Object.defineProperty(scope, name, {
				...descriptor,
				value:
					typeof descriptor.value === "function" &&
					descriptor.value.prototype === undefined
						? descriptor.value.bind(window)
						: descriptor.value,
				configurable: true,
			});
		}
	}
	// Defined rather than assigned: the loop above copies the window's own
	// accessors onto the realm, and a getter with no setter refuses a write.
	defineAll(scope, {
		document: window.document,
		// The window's own location, on the test's URL. It navigates to a
		// fragment of the document, which is all a test here asks of it.
		location: window.location,
		addEventListener: window.addEventListener.bind(window),
		removeEventListener: window.removeEventListener.bind(window),
		dispatchEvent: window.dispatchEvent.bind(window),
		// Timers and console are the environment's, not the language's, so a
		// fresh realm has none and testharness.js needs them.
		// Recorded, so the file's pending timers go when it does.
		setTimeout: (callback: () => void, delay?: number, ...args: unknown[]) => {
			const timer = setTimeout(() => {
				fileTimers.delete(timer);
				callback(...(args as []));
			}, delay);
			fileTimers.add(timer);
			return timer;
		},
		clearTimeout,
		setInterval: (callback: () => void, delay?: number, ...args: unknown[]) => {
			const timer = setInterval(() => callback(...(args as [])), delay);
			fileTimers.add(timer);
			return timer;
		},
		clearInterval,
		queueMicrotask,
		console,
	});
	const realm = createContext(scope);
	// The realm IS the window: a script that writes `window.foo` and later reads
	// a bare `foo` has to find it.
	runInContext(
		"globalThis.window = globalThis.self = globalThis.parent = globalThis.top = globalThis;",
		realm,
	);
	// A window's error constructors are its realm's. The CSSOM builds what it
	// throws out of `defaultView.TypeError`, and a test compares what it caught
	// against the constructor its own realm names -- the same object, or the
	// exception came from the wrong global.
	(window as unknown as Record<string, unknown>).TypeError = runInContext(
		"TypeError",
		realm,
	);
	return realm;
}

/**
 * A module script as one classic script.
 *
 * There is no module loader behind the evaluation, so each `import` is
 * replaced by
 * the module it names, evaluated ahead of the script that imports it and with
 * its `export` keywords stripped -- which is all these test modules need, since
 * they only ever export functions the test then calls.
 */
async function flattenModule(
	source: string,
	suite: string,
): Promise<string | null> {
	const imports = [
		...source.matchAll(/^\s*import\s+[^;]*?from\s*["']([^"']+)["'];?/gm),
	];
	let out = source.replace(/^\s*import\s+[^;]*?from\s*["'][^"']+["'];?/gm, "");
	const prefix: string[] = [];
	for (const match of imports) {
		const specifier = match[1];
		const path = specifier.startsWith("/")
			? specifier.slice(1)
			: `${suite}/${specifier.replace(/^\.\//, "")}`;
		const text = await cached(path);
		if (text === null) {
			return null;
		}
		const nested = await flattenModule(text, suite);
		if (nested === null) {
			return null;
		}
		prefix.push(nested);
	}
	out = `${prefix.join("\n")}\n${out}`;
	// `export function f()` becomes `function f()`: the names land on the same
	// scope the importing script is evaluated in.
	return out
		.replace(/^\s*export\s+default\s+/gm, "const __default = ")
		.replace(
			/^\s*export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm,
			"",
		)
		.replace(/^\s*export\s*\{[^}]*\};?/gm, "");
}

process.on("uncaughtException", (error) => onUncaught("error", error));
process.on("unhandledRejection", (reason) =>
	onUncaught("unhandledrejection", reason));
