/**
 * The CSS custom highlight API.
 */
import {
	AbstractRange,
	type Document,
	forEachCoveredText,
	getFlatTreeParent,
	highlightChanged,
	invalidateHighlights,
	joinHighlight,
	leaveHighlight,
	Range,
	type Text,
} from "../dom.ts";
import {invalidate, requestFrame} from "../framebuffer.ts";
import {
	_,
	declareSealedRoot,
	implementsInterface,
	type internals,
} from "../slots.ts";
import {
	type AttachedDocument,
	getAttachedDocument,
	getNodeType,
	TEXT_NODE,
} from "../tree.ts";
import {seal} from "../webidl.ts";
import {
	constructInternal,
	isInternalConstruction,
	toLong,
} from "./conversions.ts";

type HighlightType = "grammar-error" | "highlight" | "spelling-error";

const HIGHLIGHT_TYPES = ["highlight", "spelling-error", "grammar-error"];

interface HighlightSlots {
	highlightRanges: Set<AbstractRange>;
	highlightPriority: number;
	highlightType: HighlightType;
	// The registries a highlight is registered in. A highlight belongs to no
	// document of its own, so this is the only way from a mutated highlight
	// to the screens that have to repaint.
	highlightRegistries: Set<HighlightRegistry>;
}

export interface Highlight {
	readonly [internals]: HighlightSlots;
}

/** A set of ranges to paint under one `::highlight()` name. */
export class Highlight {
	declare readonly [Symbol.toStringTag]: string;

	constructor(...initialRanges: AbstractRange[]) {
		seal(this, new.target, Highlight);
		const slots = _(this);
		slots.highlightRanges = new Set<AbstractRange>();
		slots.highlightPriority = 0;
		slots.highlightType = "highlight";
		slots.highlightRegistries = new Set<HighlightRegistry>();
		for (const range of initialRanges) {
			this.add(range);
		}
	}

	get priority(): number {
		return _(this).highlightPriority;
	}

	set priority(value: number) {
		_(this).highlightPriority = toLong(value);
		highlightChanged(this);
	}

	get type(): HighlightType {
		return _(this).highlightType;
	}

	set type(value: HighlightType) {
		if (!HIGHLIGHT_TYPES.includes(String(value))) {
			return;
		}
		_(this).highlightType = String(value) as HighlightType;
		highlightChanged(this);
	}

	get size(): number {
		return _(this).highlightRanges.size;
	}

	add(range: AbstractRange): Highlight {
		if (!(implementsInterface(range, AbstractRange))) {
			throw new TypeError("That is not a range");
		}
		_(this).highlightRanges.add(range);
		joinHighlight(range, this);
		highlightRangeChanged(this, range);
		return this;
	}

	delete(range: AbstractRange): boolean {
		if (arguments.length < 1) {
			throw new TypeError("delete needs a range");
		}
		const deleted = _(this).highlightRanges.delete(range);
		if (deleted) {
			leaveHighlight(range, this);
			highlightRangeChanged(this, range);
		}
		return deleted;
	}

	has(range: AbstractRange): boolean {
		if (arguments.length < 1) {
			throw new TypeError("has needs a range");
		}
		return _(this).highlightRanges.has(range);
	}

	clear(): void {
		const slots = _(this);
		if (slots.highlightRanges.size === 0) {
			return;
		}
		for (const range of slots.highlightRanges) {
			leaveHighlight(range, this);
		}
		slots.highlightRanges.clear();
		highlightChanged(this);
	}

	forEach(
		callback: (
			value: AbstractRange,
			key: AbstractRange,
			parent: Highlight,
		) => void,
		thisArg?: any,
	): void {
		if (typeof callback !== "function") {
			throw new TypeError("That is not a callback");
		}
		for (const range of [..._(this).highlightRanges]) {
			callback.call(thisArg, range, range, this);
		}
	}

	keys(): SetIterator<globalThis.AbstractRange> {
		return _(this).highlightRanges.values();
	}

	values(): SetIterator<globalThis.AbstractRange> {
		return _(this).highlightRanges.values();
	}

	entries(): SetIterator<[globalThis.AbstractRange, globalThis.AbstractRange]> {
		return _(this).highlightRanges.entries();
	}

	[Symbol.iterator](): SetIterator<globalThis.AbstractRange> {
		return _(this).highlightRanges.values();
	}
}

declareSealedRoot(Highlight);

let registryUnderConstruction: Document | null = null;

interface HighlightRegistrySlots {
	highlightsByName: Map<string, Highlight>;
	registryDocument: Document;
}

export interface HighlightRegistry {
	readonly [internals]: HighlightRegistrySlots;
}

/**
 * A document's registered highlights, as `CSS.highlights`. Insertion
 * ordered: two highlights of equal priority paint in the order their
 * names were registered, so re-registering a name moves it last.
 */
export class HighlightRegistry {
	constructor() {
		seal(this, new.target, HighlightRegistry);
		if (!isInternalConstruction()) {
			throw new TypeError("Illegal constructor");
		}
		const slots = _(this);
		slots.highlightsByName = new Map<string, Highlight>();
		slots.registryDocument = registryUnderConstruction as Document;
	}

	get size(): number {
		return _(this).highlightsByName.size;
	}

	set(name: string, highlight: Highlight): HighlightRegistry {
		if (arguments.length < 2) {
			throw new TypeError("set needs a name and a highlight");
		}
		if (!(implementsInterface(highlight, Highlight))) {
			throw new TypeError("That is not a highlight");
		}
		const key = String(name);
		const slots = _(this);
		const previous = slots.highlightsByName.get(key);
		if (previous !== undefined) {
			slots.highlightsByName.delete(key);
			dropRegistration(this, previous);
		}
		slots.highlightsByName.set(key, highlight);
		_(highlight).highlightRegistries.add(this);
		invalidateHighlights(slots.registryDocument);
		return this;
	}

	get(name: string): Highlight | undefined {
		if (arguments.length < 1) {
			throw new TypeError("get needs a name");
		}
		return _(this).highlightsByName.get(String(name));
	}

	has(name: string): boolean {
		if (arguments.length < 1) {
			throw new TypeError("has needs a name");
		}
		return _(this).highlightsByName.has(String(name));
	}

	delete(name: string): boolean {
		if (arguments.length < 1) {
			throw new TypeError("delete needs a name");
		}
		const key = String(name);
		const slots = _(this);
		const highlight = slots.highlightsByName.get(key);
		if (highlight === undefined) {
			return false;
		}
		slots.highlightsByName.delete(key);
		dropRegistration(this, highlight);
		invalidateHighlights(slots.registryDocument);
		return true;
	}

	clear(): void {
		const slots = _(this);
		if (slots.highlightsByName.size === 0) {
			return;
		}
		const registered = [...slots.highlightsByName.values()];
		slots.highlightsByName.clear();
		for (const highlight of registered) {
			dropRegistration(this, highlight);
		}
		invalidateHighlights(slots.registryDocument);
	}

	forEach(
		callback: (
			value: Highlight,
			key: string,
			parent: HighlightRegistry,
		) => void,
		thisArg?: any,
	): void {
		if (typeof callback !== "function") {
			throw new TypeError("That is not a callback");
		}
		for (const [name, highlight] of [..._(this).highlightsByName]) {
			callback.call(thisArg, highlight, name, this);
		}
	}

	keys(): MapIterator<string> {
		return _(this).highlightsByName.keys();
	}

	values(): MapIterator<globalThis.Highlight> {
		return _(this).highlightsByName.values();
	}

	entries(): MapIterator<[string, globalThis.Highlight]> {
		return _(this).highlightsByName.entries();
	}

	[Symbol.iterator](): MapIterator<[string, globalThis.Highlight]> {
		return _(this).highlightsByName.entries();
	}
}

declareSealedRoot(HighlightRegistry);

/** The document's registry, built on the first `CSS.highlights` read. */
export function getHighlightRegistry(
	document: globalThis.Document,
): HighlightRegistry {
	const owner = document as Document;
	const ownerSlots = _(owner);
	let registry = ownerSlots.extra.highlights;
	if (registry === null) {
		registryUnderConstruction = owner;
		try {
			registry = constructInternal(() => new HighlightRegistry());
		} finally {
			registryUnderConstruction = null;
		}
		ownerSlots.extra.highlights = registry;
	}
	return registry;
}

// A highlight that is no longer registered under any name in this
// registry stops repainting through it.
function dropRegistration(
	registry: HighlightRegistry,
	highlight: Highlight,
): void {
	for (const registered of _(registry).highlightsByName.values()) {
		if (registered === highlight) {
			return;
		}
	}
	_(highlight).highlightRegistries.delete(registry);
}

// A range added to a highlight or taken from one changes the text it
// covers and nothing else, so only that text's rows repaint, when they
// can be found.
function highlightRangeChanged(
	highlight: Highlight,
	range: AbstractRange,
): void {
	for (const registry of _(highlight).highlightRegistries) {
		const attached = getAttachedDocument(_(registry).registryDocument);
		if (attached === undefined) {
			continue;
		}
		const framebuffer = _(attached).extra.framebuffer;
		if (damageHighlightedText(attached, range)) {
			requestFrame(framebuffer);
		} else {
			invalidate(framebuffer);
		}
		void _(attached).extra.render();
	}
}

// Marks the boxes of the text a range covers to repaint at the next
// frame, as a restyle marks its element, or answers false when its rows
// cannot be bounded. For a live range, whose points follow the tree, and
// for a static range inside one text node, the text covered now differs
// from the text covered at the last frame only by text a mutation moved
// or changed, and that mutation repaints its rows. A static range across
// nodes can come to cover text no mutation touched.
function damageHighlightedText(
	attached: AttachedDocument,
	range: AbstractRange,
): boolean {
	const layout = _(attached).extra.layout;
	if (_(attached).extra.framebuffer.wholeDamage || layout.wholeDamage) {
		return false;
	}
	const slots = _(range);
	if (
		!implementsInterface(range, Range) &&
		(slots.startNode !== slots.endNode ||
			getNodeType(slots.startNode) !== TEXT_NODE)
	) {
		return false;
	}
	const restyled = layout.restyledForPaint;
	let bounded = true;
	forEachCoveredText(range, "", (_name, textNode) => {
		if (!textNode.isConnected || _(textNode as Text).document !== attached) {
			return true;
		}
		const element = getFlatTreeParent(textNode as Text);
		// The cap a restyle keeps, past which a frame repaints whole.
		if (
			element === null ||
			(restyled.get(element) !== null && restyled.size >= 256)
		) {
			bounded = false;
			return false;
		}
		restyled.set(element, null);
		return true;
	});
	return bounded;
}
