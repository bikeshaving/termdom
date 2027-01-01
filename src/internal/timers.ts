/**
 * The runtime's timers and clocks, taken before installGlobals() can put the
 * window's in their place. The engine's timers are not the page's: the
 * window's report what their callbacks throw as the page's errors, and
 * disposing the TermDOM stops them, which would stop the engine's own
 * work, the waits dispose() itself makes among it.
 */
export const setTimeout: typeof globalThis.setTimeout =
	globalThis.setTimeout.bind(globalThis);
export const clearTimeout: typeof globalThis.clearTimeout =
	globalThis.clearTimeout.bind(globalThis);
export const setInterval: typeof globalThis.setInterval =
	globalThis.setInterval.bind(globalThis);
export const clearInterval: typeof globalThis.clearInterval =
	globalThis.clearInterval.bind(globalThis);
export const queueMicrotask: typeof globalThis.queueMicrotask =
	globalThis.queueMicrotask.bind(globalThis);

const immediate = (globalThis as {
	setImmediate?: (callback: () => void) => unknown;
}).setImmediate?.bind(globalThis);

/**
 * Runs `callback` in a task of its own, as soon as the runtime can:
 * setImmediate where there is one, which a timer's minimum delay does not
 * hold back.
 */
export function queueTask(callback: () => void): void {
	if (immediate === undefined) {
		setTimeout(callback, 0);
	} else {
		immediate(callback);
	}
}

/** performance.now() and Date.now(), which a page can replace too. */
export const performanceNow: () => number =
	globalThis.performance.now.bind(globalThis.performance);
export const dateNow: () => number = globalThis.Date.now.bind(globalThis.Date);
