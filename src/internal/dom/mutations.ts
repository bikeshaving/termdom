/**
 * MutationObserver, and the records queued for it.
 */
import type {
	Document,
	Node,
	ObserverOptions,
	RegisteredObserver,
} from "../dom.ts";
import {
	_,
	_maybe,
	declareSealedRoot,
	getObject,
	getSlots,
	type internals,
	type Slots,
} from "../slots.ts";
import {queueMicrotask} from "../timers.ts";
import {getAttachedDocument} from "../tree.ts";
import {seal} from "../webidl.ts";
import {createStaticNodeList, type NodeList} from "./collections.ts";
import {toDictionary, toStringSequence} from "./conversions.ts";

interface MutationObserverInit {
	childList?: boolean;
	attributes?: boolean;
	characterData?: boolean;
	subtree?: boolean;
	attributeOldValue?: boolean;
	characterDataOldValue?: boolean;
	attributeFilter?: Iterable<string>;
}

type MutationCallback = (
	records: MutationRecord[],
	observer: MutationObserver,
) => void;

// While this is zero, the three queueing call sites return before
// walking any ancestors, so an unobserved tree pays nothing.
let registeredObserverCount = 0;

let mutationObserverMicrotaskQueued = false;

export const pendingMutationObservers = new Set<MutationObserver>();

// Held until the observers that would report on them have been notified.
// The list turns over every checkpoint.
export const transientNodes: Node[] = [];

let notifyMutationObservers: () => void = () => {};

/** What the microtask runs: it fires events too, which the DOM dispatches. */
export function setMutationObserverNotifier(notify: () => void): void {
	notifyMutationObservers = notify;
}

function runMutationObserverMicrotask(): void {
	mutationObserverMicrotaskQueued = false;
	notifyMutationObservers();
}

export function queueMutationObserverMicrotask(): void {
	if (mutationObserverMicrotaskQueued) {
		return;
	}
	mutationObserverMicrotaskQueued = true;
	queueMicrotask(runMutationObserverMicrotask);
}

function getRegisteredObserverList(node: Node): RegisteredObserver[] {
	const nodeSlots = _(node);
	let list = nodeSlots.registeredObservers;
	if (list === null) {
		list = [];
		nodeSlots.registeredObservers = list;
	}
	return list;
}

// One transient entry per source is enough. Two with the same source
// would report the same mutation to the same observer, and the record
// queue collapses that anyway. The document's own observer takes none: a
// tree that has left the document holds no boxes or styles, and the
// record that inserts it again has it derived whole.
export function addTransientObservers(node: Node, parent: Node): void {
	if (registeredObserverCount === 0) {
		return;
	}
	const engine = _(_(parent).document).extra.engineObserver;
	for (
		let ancestorSlots: Slots<Node> | null = getSlots(parent);
		ancestorSlots !== null;
		ancestorSlots = ancestorSlots.parent
	) {
		const list = ancestorSlots.registeredObservers;
		if (list === null) {
			continue;
		}
		for (const registered of list) {
			if (
				registered.options.subtree !== true || registered.observer === engine
			) {
				continue;
			}
			appendTransientObserver(node, registered);
		}
	}
}

function appendTransientObserver(node: Node, source: RegisteredObserver): void {
	const list = getRegisteredObserverList(node);
	for (const existing of list) {
		if (existing.source === source) {
			return;
		}
	}
	list.push({observer: source.observer, options: source.options, source});
	registeredObserverCount++;
	// The ancestor walk adds every source of one node consecutively, so the
	// node is already last here whenever it has more than one transient
	// entry.
	if (transientNodes[transientNodes.length - 1] !== node) {
		transientNodes.push(node);
	}
	queueMutationObserverMicrotask();
}

export function removeTransientObservers(
	node: Node,
	matches: (registered: RegisteredObserver) => boolean,
): void {
	const list = _(node).registeredObservers;
	if (list === null) {
		return;
	}
	for (let index = list.length - 1; index >= 0; index--) {
		const registered = list[index];
		if (registered.source === null || !matches(registered)) {
			continue;
		}
		list.splice(index, 1);
		registeredObserverCount--;
	}
}

interface MutationRecordSlots {
	type: string;
	target: Node;
	addedNodes: Node[];
	removedNodes: Node[];
	addedNodeList: NodeList | null;
	removedNodeList: NodeList | null;
	previousSibling: Node | null;
	nextSibling: Node | null;
	attributeName: string | null;
	attributeNamespace: string | null;
	oldValue: string | null;
	// The cascade's revision as of the write, or 0 with no cascade to
	// count it.
	revision: number;
	// When, by the clock of a cascade tracing matches under test.
	tracedAt?: number;
}

export interface MutationRecord {
	readonly [internals]: MutationRecordSlots;
}

export class MutationRecord implements globalThis.MutationRecord {
	constructor(
		type: string,
		target: Node,
		attributeName: string | null,
		attributeNamespace: string | null,
		oldValue: string | null,
		addedNodes: Node[],
		removedNodes: Node[],
		previousSibling: Node | null,
		nextSibling: Node | null,
	) {
		seal(this, new.target, MutationRecord);
		const slots = _(this);
		slots.type = type;
		slots.target = target;
		slots.attributeName = attributeName;
		slots.attributeNamespace = attributeNamespace;
		slots.oldValue = oldValue;
		slots.addedNodes = addedNodes;
		slots.removedNodes = removedNodes;
		slots.addedNodeList = null;
		slots.removedNodeList = null;
		slots.previousSibling = previousSibling;
		slots.nextSibling = nextSibling;
		slots.revision = 0;
	}

	get type(): globalThis.MutationRecordType {
		return _(this).type as globalThis.MutationRecordType;
	}

	get target(): globalThis.Node {
		return _(this).target as unknown as globalThis.Node;
	}

	get addedNodes(): globalThis.NodeList {
		const slots = _(this);
		slots.addedNodeList ??= createStaticNodeList(slots.addedNodes);
		return slots.addedNodeList as unknown as globalThis.NodeList;
	}

	get removedNodes(): globalThis.NodeList {
		const slots = _(this);
		slots.removedNodeList ??= createStaticNodeList(slots.removedNodes);
		return slots.removedNodeList as unknown as globalThis.NodeList;
	}

	get previousSibling(): globalThis.Node | null {
		return _(this).previousSibling as unknown as globalThis.Node | null;
	}

	get nextSibling(): globalThis.Node | null {
		return _(this).nextSibling as unknown as globalThis.Node | null;
	}

	get attributeName(): string | null {
		return _(this).attributeName;
	}

	get attributeNamespace(): string | null {
		return _(this).attributeNamespace;
	}

	get oldValue(): string | null {
		return _(this).oldValue;
	}
}

declareSealedRoot(MutationRecord);

export interface MutationObserverSlots {
	callback: MutationCallback;
	// Held strongly. Each node's registered observer list holds MutationObserver
	// observer too, and the cycle is collected once both sides are
	// unreachable.
	nodes: Set<Node>;
	records: MutationRecord[];
}

export interface MutationObserver {
	readonly [internals]: MutationObserverSlots;
}

/** Observes a tree and delivers mutation records. */
export class MutationObserver implements globalThis.MutationObserver {
	constructor(callback: MutationCallback) {
		seal(this, new.target, MutationObserver);
		const slots = _(this);
		slots.nodes = new Set();
		slots.records = [];
		slots.callback = callback;
	}

	observe(target: Node, options: globalThis.MutationObserverInit = {}): void {
		const normalized = normalizeObserverOptions(options);
		const list = getRegisteredObserverList(target);
		const slots = _(this);
		for (const registered of list) {
			if (registered.observer !== this || registered.source !== null) {
				continue;
			}
			for (const node of [...slots.nodes, ...transientNodes]) {
				removeTransientObservers(node, (entry) => entry.source === registered);
			}
			registered.options = normalized;
			return;
		}
		list.push({observer: this, options: normalized, source: null});
		registeredObserverCount++;
		slots.nodes.add(target);
	}

	disconnect(): void {
		const slots = _(this);
		for (const node of [...slots.nodes, ...transientNodes]) {
			const list = _(node).registeredObservers;
			if (list === null) {
				continue;
			}
			for (let index = list.length - 1; index >= 0; index--) {
				if (list[index].observer !== this) {
					continue;
				}
				list.splice(index, 1);
				registeredObserverCount--;
			}
		}
		slots.nodes.clear();
		slots.records.length = 0;
	}

	takeRecords(): MutationRecord[] {
		const slots = _(this);
		const records = slots.records;
		slots.records = [];
		return records;
	}
}

declareSealedRoot(MutationObserver);

// Asking for an old value or a filter implies observing that kind of
// mutation, so it turns that observation on. Asking for an old value of
// something explicitly not observed is a contradiction and throws.
function normalizeObserverOptions(
	options: MutationObserverInit,
): ObserverOptions {
	const init = toDictionary<MutationObserverInit>(options, "Observe options");
	const attributeFilter = init.attributeFilter === undefined
		? undefined
		: toStringSequence(init.attributeFilter);
	const attributeOldValue = init.attributeOldValue === undefined
		? undefined
		: Boolean(init.attributeOldValue);
	const characterDataOldValue = init.characterDataOldValue === undefined
		? undefined
		: Boolean(init.characterDataOldValue);
	let attributes = init.attributes === undefined
		? undefined
		: Boolean(init.attributes);
	let characterData = init.characterData === undefined
		? undefined
		: Boolean(init.characterData);
	const childList = Boolean(init.childList);
	if (
		(attributeOldValue !== undefined || attributeFilter !== undefined) &&
		attributes === undefined
	) {
		attributes = true;
	}
	if (characterDataOldValue !== undefined && characterData === undefined) {
		characterData = true;
	}
	if (!childList && attributes !== true && characterData !== true) {
		throw new TypeError("observe needs childList, attributes or characterData");
	}
	if (attributeOldValue === true && attributes === false) {
		throw new TypeError("attributeOldValue needs attributes");
	}
	if (attributeFilter !== undefined && attributes === false) {
		throw new TypeError("attributeFilter needs attributes");
	}
	if (characterDataOldValue === true && characterData === false) {
		throw new TypeError("characterDataOldValue needs characterData");
	}
	return {
		childList,
		attributes,
		characterData,
		subtree: Boolean(init.subtree),
		attributeOldValue,
		characterDataOldValue,
		attributeFilter,
	};
}

/**
 * The document's own observer lets go of what it watches that has left the
 * document. It lives as long as the document does.
 */
export function releaseRemovedNodes(document: globalThis.Document): void {
	const observer = _(document as unknown as Document).extra.engineObserver;
	if (observer === undefined) {
		return;
	}
	for (const node of [..._(observer).nodes]) {
		if (node.isConnected) {
			continue;
		}
		const list = _(node).registeredObservers;
		if (list !== null) {
			for (let index = list.length - 1; index >= 0; index--) {
				if (list[index].observer === observer) {
					list.splice(index, 1);
					registeredObserverCount--;
				}
			}
		}
		_(observer).nodes.delete(node);
	}
}

// A registration on the node itself always matches. One further up
// matches only if it was made with subtree. An observer that matches more
// than once still gets one record, with an old value if any matching
// registration asked for one.
export function queueMutationRecord(
	type: string,
	target: Node,
	name: string | null,
	namespace: string | null,
	oldValue: string | null,
	addedNodes: Node[],
	removedNodes: Node[],
	previousSibling: Node | null,
	nextSibling: Node | null,
): void {
	if (registeredObserverCount === 0) {
		return;
	}
	let interested: Map<MutationObserver, string | null> | null = null;
	for (let nodeSlots: Slots<Node> | null = getSlots(target);
		nodeSlots !== null;
		nodeSlots = nodeSlots.parent) {
		const node = getObject(nodeSlots);
		const list = nodeSlots.registeredObservers;
		if (list === null) {
			continue;
		}
		for (let index = 0; index < list.length; index++) {
			const registered = list[index];
			const options = registered.options;
			if (node !== target && options.subtree !== true) {
				continue;
			}
			if (type === "attributes") {
				if (options.attributes !== true) {
					continue;
				}
				if (
					options.attributeFilter !== undefined &&
					(namespace !== null ||
						!options.attributeFilter.includes(name as string))
				) {
					continue;
				}
			} else if (type === "characterData") {
				if (options.characterData !== true) {
					continue;
				}
			} else if (!options.childList) {
				continue;
			}
			const observer = registered.observer;
			if (interested === null) {
				interested = new Map();
			}
			if (!interested.has(observer)) {
				interested.set(observer, null);
			}
			if (
				(type === "attributes" && options.attributeOldValue === true) ||
				(type === "characterData" && options.characterDataOldValue === true)
			) {
				interested.set(observer, oldValue);
			}
		}
	}
	if (interested === null) {
		return;
	}
	const cascade = _maybe(getAttachedDocument(target))?.extra.cascade;
	const revision = cascade === undefined ? 0 : ++cascade.revision;
	for (const [observer, mappedOldValue] of interested) {
		const record = new MutationRecord(
			type,
			target,
			name,
			namespace,
			mappedOldValue,
			addedNodes,
			removedNodes,
			previousSibling,
			nextSibling,
		);
		_(record).revision = revision;
		if (import.meta.litest) {
			if (cascade !== undefined && cascade.trace !== null) {
				_(record).tracedAt = ++cascade.trace.clock;
			}
		}
		_(observer).records.push(record);
		pendingMutationObservers.add(observer);
	}
	queueMutationObserverMicrotask();
}
