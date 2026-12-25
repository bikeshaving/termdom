/**
 * Parses srcset and sizes, and selects an image source.
 */
import type {Cascade} from "../cssom.ts";
import * as CSSValues from "../cssvalues.ts";
import type {Element, SourceCandidate} from "../dom.ts";
import {getAttributeValue} from "../tree.ts";

// Limits on how many srcset candidates and sizes entries are read.
const MAX_SOURCE_CANDIDATES = 1024;
const MAX_SOURCE_SIZES = 64;

const SOURCE_SET_SPACE = /[\t\n\f\r ]/;

// HTML's "parse a srcset attribute". A URL runs up to the next whitespace, so
// commas in a data: URL are kept. Invalid candidates count toward the limit
// too, so a page can't make parsing arbitrarily long.
function parseSourceSet(srcset: string): SourceCandidate[] {
	const candidates: SourceCandidate[] = [];
	let at = 0;
	for (let read = 0;
		at < srcset.length && read < MAX_SOURCE_CANDIDATES;
		read++) {
		while (at < srcset.length && /[\t\n\f\r ,]/.test(srcset[at])) {
			at++;
		}
		let end = at;
		while (end < srcset.length && !SOURCE_SET_SPACE.test(srcset[end])) {
			end++;
		}
		let url = srcset.slice(at, end);
		at = end;
		const descriptors: string[] = [];
		if (url.endsWith(",")) {
			url = url.replace(/,+$/, "");
		} else {
			let token = "";
			let parens = false;
			for (; at < srcset.length; at++) {
				const char = srcset[at];
				if (parens) {
					token += char;
					parens = char !== ")";
				} else if (char === ",") {
					at++;
					break;
				} else if (SOURCE_SET_SPACE.test(char)) {
					if (token !== "") {
						descriptors.push(token);
					}
					token = "";
				} else {
					parens = char === "(";
					token += char;
				}
			}
			if (token !== "") {
				descriptors.push(token);
			}
		}
		if (url === "") {
			continue;
		}
		const candidate = parseSourceDescriptors(url, descriptors);
		if (candidate !== null) {
			candidates.push(candidate);
		}
	}
	return candidates;
}

// The parsed srcset of each <source> and <img>, reused until its text
// changes. When a source in a <picture> changes, its images read the srcset
// of every source before them again.
const parsedSourceSets = new WeakMap<
	Element,
	{srcset: string; candidates: readonly SourceCandidate[]}
>();

export function getSourceSet(
	element: Element,
): readonly SourceCandidate[] | null {
	const srcset = getAttributeValue(element, "srcset");
	if (srcset === null) {
		return null;
	}
	const known = parsedSourceSets.get(element);
	if (known !== undefined && known.srcset === srcset) {
		return known.candidates;
	}
	const candidates = parseSourceSet(srcset);
	parsedSourceSets.set(element, {srcset, candidates});
	return candidates;
}

function parseSourceDescriptors(
	url: string,
	descriptors: string[],
): SourceCandidate | null {
	const candidate: SourceCandidate = {url};
	let height = false;
	for (const descriptor of descriptors) {
		const value = descriptor.slice(0, -1);
		switch (descriptor[descriptor.length - 1]) {
			case "w":
				if (
					candidate.width !== undefined ||
					candidate.density !== undefined ||
					!/^\d+$/.test(value) ||
					Number(value) === 0
				) {
					return null;
				}
				candidate.width = Number(value);
				break;
			case "x":
				if (
					candidate.width !== undefined ||
					candidate.density !== undefined ||
					height ||
					!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) ||
					Number(value) < 0
				) {
					return null;
				}
				candidate.density = Number(value);
				break;
			case "h":
				if (
					height ||
					candidate.density !== undefined ||
					!/^\d+$/.test(value) ||
					Number(value) === 0
				) {
					return null;
				}
				height = true;
				break;
			default:
				return null;
		}
	}
	return height && candidate.width === undefined ? null : candidate;
}

// HTML's "parse a sizes attribute", in CSS pixels: the length of the
// first entry whose media condition matches, 100vw when none does.
export function parseSourceSize(
	sizes: string | null,
	cascade: Cascade,
): number {
	const entries = sizes === null ? [] : CSSValues.splitMediaQueryList(sizes);
	for (const entry of entries.slice(0, MAX_SOURCE_SIZES)) {
		const text = entry.trim();
		let start = text.length;
		if (text.endsWith(")")) {
			for (let depth = 0; start > 0;) {
				const char = text[--start];
				depth += char === ")" ? 1 : char === "(" ? -1 : 0;
				if (depth === 0) {
					break;
				}
			}
			while (start > 0 && /[\w-]/.test(text[start - 1])) {
				start--;
			}
		} else {
			while (start > 0 && !/\s/.test(text[start - 1])) {
				start--;
			}
		}
		const value = text.slice(start);
		const condition = text.slice(0, start).trim();
		const length = value.toLowerCase() === "auto"
			? cascade.mediaLength("100vw")
			: cascade.mediaLength(value);
		if (length === null || length < 0) {
			continue;
		}
		if (condition === "") {
			return length;
		}
		if (
			/^(?:\(|not[\s(])/i.test(condition) &&
			cascade.mediaQueryMatches(condition)
		) {
			return length;
		}
	}
	return cascade.mediaLength("100vw") ?? 0;
}
