/**
 * Web IDL conversions of the arguments the bindings pass on, and the flag
 * that tells an engine's construction from a page's.
 */
import {applyInRealm, getFunctionRealm} from "../webidl.ts";

/** A dictionary argument per Web IDL: absent, null, or an object. */
export function toDictionary<T extends object>(
	value: unknown,
	what: string,
): T {
	if (value == null) {
		return {} as T;
	}
	if (typeof value !== "object" && typeof value !== "function") {
		throw new TypeError(`${what} must be an object`);
	}
	return value as T;
}

// The HTML element constructor is an author-facing algorithm: it looks
// up which custom element definition `new.target` names and throws if
// there is none. The tree's own creation path needs the same classes
// without that check, and this flag tells the constructor which case it
// is in. It also marks the events the engine fires itself.
let internalConstruction = false;

export function isInternalConstruction(): boolean {
	return internalConstruction;
}

/**
 * Build one of this file's objects whose constructor authors cannot call,
 * or an event the engine fires.
 */
export function constructInternal<T>(build: () => T): T {
	const previous = internalConstruction;
	internalConstruction = true;
	try {
		return build();
	} finally {
		internalConstruction = previous;
	}
}

/** Convert to a WebIDL long: truncate and wrap into 32 signed bits. */
export function toLong(value: unknown): number {
	const number = Number(value);
	if (!Number.isFinite(number)) {
		return 0;
	}
	return Math.trunc(number) | 0;
}

/** Convert to a WebIDL double: any finite number; throw for the rest. */
export function toDouble(value: unknown): number {
	const number = Number(value);
	if (!Number.isFinite(number)) {
		throw new TypeError("That value is not a finite double");
	}
	return number;
}

/** Convert to a WebIDL short: the long, wrapped into 16 signed bits. */
export function toShort(value: unknown): number {
	return (toLong(value) << 16) >> 16;
}

// WebIDL's USVString: a lone surrogate becomes U+FFFD.
export function toUSVString(value: unknown): string {
	return String(value).replace(
		/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
		"\uFFFD",
	);
}

// A callback runs in the realm it was made in, a frame's or the engine's,
// and so does the work it starts, as HTML prepares to run a callback.
export function callInRealm<Args extends unknown[]>(
	callback: (...args: Args) => unknown,
	thisArg: unknown,
	...args: Args
): void {
	applyInRealm(getFunctionRealm(callback), callback, thisArg, args);
}

/** Convert a sequence<DOMString> argument per Web IDL: anything iterable. */
export function toStringSequence(value: Iterable<string>): string[] {
	if (
		value === null ||
		typeof value !== "object" ||
		typeof (value as {[Symbol.iterator]?: unknown})[Symbol.iterator] !==
		"function"
	) {
		throw new TypeError("That is not a sequence of strings");
	}
	return [...value].map((entry) => String(entry));
}

export function toUnsignedLong(value: unknown): number {
	const number = Number(value);
	if (!Number.isFinite(number)) {
		return 0;
	}
	const truncated = Math.trunc(number);
	return ((truncated % 4294967296) + 4294967296) % 4294967296;
}

/**
 * Convert to a WebIDL unsigned short: the unsigned long, wrapped into 16 bits.
 */
export function toUnsignedShort(value: unknown): number {
	return toUnsignedLong(value) % 65536;
}

export function toStringSequenceStrict(value: unknown, what: string): string[] {
	if (value === null || typeof value !== "object") {
		throw new TypeError(`${what} is not a list`);
	}
	const iterator = (value as Iterable<unknown>)[Symbol.iterator];
	if (typeof iterator !== "function") {
		throw new TypeError(`${what} is not a list`);
	}
	const strings: string[] = [];
	for (const entry of value as Iterable<unknown>) {
		strings.push(String(entry));
	}
	return strings;
}
