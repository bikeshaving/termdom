/**
 * MutationObserver, ResizeObserver and IntersectionObserver.
 */
import * as CSSValues from "../cssvalues.ts";
import type {
	AnyObserver,
	Document,
	HTMLSlotElement,
	Node,
	ObserverSlots,
	ObserverState,
} from "../dom.ts";
import type {Layout} from "../layout.ts";
import {
	_,
	_maybe,
	declareSealedRoot,
	defineSteps,
	getObject,
	getOwner,
	getSlots,
	type internals,
	type Slots,
} from "../slots.ts";
import {queueMicrotask} from "../timers.ts";
import {ELEMENT_NODE, getAttachedDocument, getNodeType} from "../tree.ts";
import {
	getCellSize,
	getDevicePixelRatio,
	pxFromCells,
	UNIT_CELL,
} from "../units.ts";
import {seal} from "../webidl.ts";
import {createStaticNodeList, type NodeList} from "./collections.ts";
import {
	callInRealm,
	constructInternal,
	isInternalConstruction,
	toDictionary,
	toStringSequence,
} from "./conversions.ts";
import {domError} from "./errors.ts";
import {dispatch, Event, reportError} from "./events.ts";
import {DOMRect, DOMRectReadOnly} from "./geometry.ts";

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

// attributes, characterData and their old-value members stay tri-state.
// A member never given is different from one given as false, and both the
// defaulting rules and the record filter depend on the difference.
interface ObserverOptions {
	childList: boolean;
	attributes: boolean | undefined;
	characterData: boolean | undefined;
	subtree: boolean;
	attributeOldValue: boolean | undefined;
	characterDataOldValue: boolean | undefined;
	attributeFilter: string[] | undefined;
}

// An entry with a source is transient. It was copied onto the node when
// the node was removed from a tree an observer was watching with subtree,
// so mutations inside the removed subtree still reach that observer until
// it is next notified.
export interface RegisteredObserver {
	observer: MutationObserver;
	options: ObserverOptions;
	source: RegisteredObserver | null;
}

// While this is zero, addTransientObservers() and queueMutationRecord()
// return before walking any ancestors, so an unobserved tree costs nothing.
let registeredObserverCount = 0;

let mutationObserverMicrotaskQueued = false;

const pendingMutationObservers = new Set<MutationObserver>();

// Nodes with transient registrations, kept until their observers have been
// notified.
const transientNodes: Node[] = [];

// slotchange is signalled here rather than fired. The spec fires it from
// the same microtask that delivers mutation records, after them, so a
// script observing both sees the records first.
const signalSlots: HTMLSlotElement[] = [];

function queueMutationObserverMicrotask(): void {
	if (mutationObserverMicrotaskQueued) {
		return;
	}
	mutationObserverMicrotaskQueued = true;
	queueMicrotask(notifyMutationObservers);
}

export function signalASlotChange(slot: HTMLSlotElement): void {
	if (!signalSlots.includes(slot)) {
		signalSlots.push(slot);
	}
	queueMutationObserverMicrotask();
}

// Runs as a microtask, so a script sees the records for everything it
// did before yielding, in one callback per observer.
function notifyMutationObservers(): void {
	mutationObserverMicrotaskQueued = false;
	const notifySet = [...pendingMutationObservers];
	pendingMutationObservers.clear();
	const signalSet = signalSlots.splice(0, signalSlots.length);
	for (const observer of notifySet) {
		notifyObserver(observer);
	}
	// The remaining nodes have transient registrations for observers that
	// weren't notified this time. Those last until the observer is next
	// notified. If the observer is already queued again, the node stays in this
	// list. Otherwise it moves to the observer's own node list.
	let write = 0;
	for (const node of transientNodes) {
		const list = _(node).registeredObservers;
		if (list === null) {
			continue;
		}
		let queued = false;
		for (const registered of list) {
			if (registered.source === null) {
				continue;
			}
			if (pendingMutationObservers.has(registered.observer)) {
				queued = true;
			} else {
				_(registered.observer).nodes.add(node);
			}
		}
		if (queued) {
			transientNodes[write++] = node;
		}
	}
	transientNodes.length = write;
	for (const slot of signalSet) {
		const event = constructInternal(() =>
			new Event("slotchange", {bubbles: true}),
		);
		dispatch(slot, event);
	}
}

function notifyObserver(observer: MutationObserver): void {
	const observerSlots = _(observer);
	const records = observerSlots.records;
	observerSlots.records = [];
	// Remove the observer's transient registrations, then forget nodes it has
	// no other registration on.
	const own = (entry: RegisteredObserver) => entry.observer === observer;
	for (const node of [...observerSlots.nodes]) {
		removeTransientObservers(node, own);
		if (!(_(node).registeredObservers ?? []).some((registered) =>
			registered.observer === observer,
		)) {
			observerSlots.nodes.delete(node);
		}
	}
	for (const node of transientNodes) {
		removeTransientObservers(node, own);
	}
	if (records.length === 0) {
		return;
	}
	try {
		callInRealm(observerSlots.callback, observer, records, observer);
	} catch (error) {
		reportError(error, _((records[0].target as Node)).document);
	}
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

// Copies the registrations of a removed node's ancestors onto it. One
// transient entry per source is enough, since a second would report the same
// mutations to the same observer. The engine's own observer is skipped: a
// removed tree has no boxes or styles, and they are rebuilt from scratch if
// it is inserted again.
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

function removeTransientObservers(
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
	// The cascade's revision when the mutation happened, or 0 if there is no
	// cascade.
	revision: number;
	// A timestamp from the cascade's trace clock. Only set in tests.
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
	// Strong references. Each node's registered observer list also refers back
	// to this observer, and the cycle is collected once both sides are
	// unreachable.
	nodes: Set<Node>;
	records: MutationRecord[];
}

export interface MutationObserver {
	readonly [internals]: MutationObserverSlots;
}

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
 * Removes the engine's own observer from nodes that have left the document.
 * Needed because that observer lives as long as the document.
 */
export function releaseRemovedNodes(
	document: globalThis.Document,
	removed: Iterable<Node>,
): void {
	const observer = _(document as unknown as Document).extra.engineObserver;
	if (observer === undefined) {
		return;
	}
	const {nodes} = _(observer);
	for (const node of removed) {
		if (!nodes.has(node)) {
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
		nodes.delete(node);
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
	const cascade = _maybe(getAttachedDocument(target))?.extra.cascade;
	if (interested === null || !_(target).connected) {
		cascade?.changedUnrecorded(target);
	}
	if (interested === null) {
		return;
	}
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

export function queueTreeMutationRecord(
	target: Node,
	addedNodes: Node[],
	removedNodes: Node[],
	previousSibling: Node | null,
	nextSibling: Node | null,
): void {
	queueMutationRecord(
		"childList",
		target,
		null,
		null,
		null,
		addedNodes,
		removedNodes,
		previousSibling,
		nextSibling,
	);
}

/** Returns a record's added nodes without creating a NodeList. */
export function getAddedNodes(
	record: globalThis.MutationRecord,
): readonly globalThis.Node[] {
	return _(record as unknown as MutationRecord).addedNodes as
		unknown as readonly globalThis.Node[];
}

/** Returns a record's removed nodes without creating a NodeList. */
export function getRemovedNodes(
	record: globalThis.MutationRecord,
): readonly globalThis.Node[] {
	return _(record as unknown as MutationRecord).removedNodes as
		unknown as readonly globalThis.Node[];
}

// Cells to the CSS pixels every geometry API reports in.
function toPixelRect(
	node: Node | globalThis.Node,
	rect: globalThis.DOMRect,
): globalThis.DOMRect {
	const cell = getCellSize(node as globalThis.Node);
	if (cell === UNIT_CELL) {
		return rect;
	}
	return new DOMRect(
		rect.x * cell.width,
		rect.y * cell.height,
		rect.width * cell.width,
		rect.height * cell.height,
	);
}

// The size of the content box, and the offset of its top-left corner from the
// border box's. Not a DOMRect, because `top` and `left` aren't document
// positions, so it can't be compared with a border box or intersected with
// the viewport. ResizeObserver reports these four numbers as contentRect.
interface ContentBox {
	width: number;
	height: number;
	top: number;
	left: number;
}

export function observeTarget<TState, TEntry, TOptions>(
	observer: ObserverState<TState, TEntry, TOptions>,
	target: globalThis.Element,
	options: TOptions | undefined,
): void {
	// A fresh target has no last state, so its first measurement always
	// counts as a change. That fires the initial callback the DOM promises.
	_(observer).targets.set(target, {
		options,
		last: _(observer).targets.get(target)?.last ?? null,
	});
	const document = target.ownerDocument;
	if (document === null) {
		return;
	}
	getObservers(document).add(observer as unknown as AnyObserver);
	_(observer).homes.add(document);
	// Observations are only gathered during a frame, so request one.
	const attached = getAttachedDocument(document as unknown as Node);
	if (attached !== undefined) {
		void _(attached).extra.render();
	}
}

export function unobserveTarget(
	observer: AnyObserver,
	target: globalThis.Element,
): void {
	_(observer).targets.delete(target);
	if (_(observer).targets.size === 0) {
		disconnectObserver(observer);
	}
}

function disconnectObserver(observer: AnyObserver): void {
	_(observer).targets.clear();
	for (const document of _(observer).homes) {
		_(document as Document).extra.observers?.delete(observer);
	}
	_(observer).homes.clear();
}

function getObservers(document: globalThis.Document): Set<AnyObserver> {
	return _(document as Document).extra.observers ??= new Set<AnyObserver>();
}

interface ResizeObserverSizeSlots {
	sizeValues: {inlineSize: number; blockSize: number};
}

export interface ResizeObserverSize {
	readonly [internals]: ResizeObserverSizeSlots;
}

export class ResizeObserverSize {
	constructor() {
		seal(this, new.target, ResizeObserverSize);
		if (!isInternalConstruction()) {
			throw new TypeError("Illegal constructor");
		}
	}

	get inlineSize(): number {
		return _(this).sizeValues.inlineSize;
	}

	get blockSize(): number {
		return _(this).sizeValues.blockSize;
	}
}

declareSealedRoot(ResizeObserverSize);

function createResizeObserverSize(
	inlineSize: number,
	blockSize: number,
): ResizeObserverSize {
	const size = constructInternal(() => new ResizeObserverSize());
	_(size).sizeValues = {inlineSize, blockSize};
	return size;
}

interface ResizeObserverEntryValues {
	target: globalThis.Element;
	contentRect: globalThis.DOMRectReadOnly;
	borderBoxSize: readonly ResizeObserverSize[];
	contentBoxSize: readonly ResizeObserverSize[];
	devicePixelContentBoxSize: readonly ResizeObserverSize[];
}

interface ResizeObserverEntrySlots {
	entryValues: ResizeObserverEntryValues;
}

export interface ResizeObserverEntry {
	readonly [internals]: ResizeObserverEntrySlots;
}

export class ResizeObserverEntry {
	constructor() {
		seal(this, new.target, ResizeObserverEntry);
		if (!isInternalConstruction()) {
			throw new TypeError("Illegal constructor");
		}
	}

	get target(): globalThis.Element {
		return _(this).entryValues.target;
	}

	get contentRect(): globalThis.DOMRectReadOnly {
		return _(this).entryValues.contentRect;
	}

	get borderBoxSize(): readonly ResizeObserverSize[] {
		return _(this).entryValues.borderBoxSize;
	}

	get contentBoxSize(): readonly ResizeObserverSize[] {
		return _(this).entryValues.contentBoxSize;
	}

	get devicePixelContentBoxSize(): readonly ResizeObserverSize[] {
		return _(this).entryValues.devicePixelContentBoxSize;
	}
}

declareSealedRoot(ResizeObserverEntry);

function createResizeObserverEntry(
	values: ResizeObserverEntryValues,
): ResizeObserverEntry {
	const entry = constructInternal(() => new ResizeObserverEntry());
	_(entry).entryValues = values;
	return entry;
}

type ResizeObserverCallback = (
	entries: ResizeObserverEntry[],
	observer: ResizeObserver,
) => void;

interface ResizeSize {
	width: number;
	height: number;
}

const RESIZE_BOXES = new Set([
	"border-box",
	"content-box",
	"device-pixel-content-box",
]);

type ResizeObserverOptions = globalThis.ResizeObserverOptions;

interface ResizeObserverSlots
	extends ObserverSlots<
		ResizeSize,
		ResizeObserverEntry,
		ResizeObserverOptions
	> {
	measure(target: globalThis.Element, last: ResizeSize |
		null, layout: Layout, viewport: globalThis.DOMRect, frame: number, options: ResizeObserverOptions |
		undefined): {state: ResizeSize; entry: ResizeObserverEntry} | null;
}

export interface ResizeObserver
	extends ObserverState<
		ResizeSize,
		ResizeObserverEntry,
		ResizeObserverOptions
	> {
	readonly [internals]: ResizeObserverSlots;
}

export class ResizeObserver {
	constructor(callback: ResizeObserverCallback) {
		seal(this, new.target, ResizeObserver);
		const slots = _(this);
		slots.observerCallback =
			callback as ResizeObserverSlots["observerCallback"];
		slots.targets = new Map();
		slots.homes = new Set();
	}

	// `box` names which box's size change is worth reporting. Every entry
	// still carries all of them, as the DOM says. An unrecognized value is
	// rejected by the enumeration, as WebIDL requires, rather than quietly
	// ignored.
	observe(target: globalThis.Element, options?: ResizeObserverOptions): void {
		const box = options?.box;
		if (box !== undefined && !RESIZE_BOXES.has(box)) {
			throw new TypeError(
				`Failed to execute 'observe' on 'ResizeObserver': The provided value '${box}' is not a valid enum value of type ResizeObserverBoxOptions.`,
			);
		}
		observeTarget(this, target, options);
	}

	unobserve(target: globalThis.Element): void {
		unobserveTarget(this as unknown as AnyObserver, target);
	}

	disconnect(): void {
		disconnectObserver(this as unknown as AnyObserver);
	}
}

defineSteps(ResizeObserver, {
	measure(
		target: globalThis.Element,
		last: ResizeSize | null,
		layout: Layout,
		_viewport: globalThis.DOMRect,
		_frame: number,
		options: ResizeObserverOptions | undefined,
	): {state: ResizeSize; entry: ResizeObserverEntry} | null {
		// An element with no box (display:none, or detached) has a size, and
		// that size is zero. Reporting it is how the DOM lets a component
		// notice it has been hidden.
		const cells =
			getContentBox(target, layout) ?? {width: 0, height: 0, top: 0, left: 0};
		const content = {
			width: pxFromCells(cells.width, false, target),
			height: pxFromCells(cells.height, true, target),
			top: pxFromCells(cells.top, true, target),
			left: pxFromCells(cells.left, false, target),
		};

		const borderCells = layout.getRect(target);
		const border = borderCells && toPixelRect(target, borderCells);
		const watched = options?.box === "border-box"
			? {
				width: border?.width ?? content.width,
				height: border?.height ?? content.height,
			}
			: {width: content.width, height: content.height};

		if (
			last && last.width === watched.width && last.height === watched.height
		) {
			return null;
		}

		const ratio = getDevicePixelRatio(target as unknown as Node);
		return {
			state: watched,
			entry: createResizeObserverEntry({
				target,
				// The origin is the content box's offset inside the border box
				// (the padding and border before it), not zero.
				contentRect: new DOMRectReadOnly(
					content.left,
					content.top,
					content.width,
					content.height,
				),
				contentBoxSize: Object.freeze([
					createResizeObserverSize(content.width, content.height),
				]),
				borderBoxSize: Object.freeze([
					createResizeObserverSize(
						border?.width ?? content.width,
						border?.height ?? content.height,
					),
				]),
				devicePixelContentBoxSize: Object.freeze([
					createResizeObserverSize(
						Math.round(content.width * ratio),
						Math.round(content.height * ratio),
					),
				]),
			}),
		};
	},
});

declareSealedRoot(ResizeObserver);

// Returns null when the element generates no box at all (display:none
// or detached). The observer turns that into an all-zero rect.
function getContentBox(
	element: globalThis.Element,
	layout: Layout,
): ContentBox | null {
	const border = layout.getRect(element);
	const content = layout.contentRect(element);
	if (!border || !content) {
		return null;
	}
	// Origin relative to the border box: what precedes the content on each
	// axis.
	return {
		width: content.width,
		height: content.height,
		top: content.y - border.y,
		left: content.x - border.x,
	};
}

type IntersectionObserverInit = globalThis.IntersectionObserverInit;

interface IntersectionObserverEntryValues {
	time: number;
	rootBounds: globalThis.DOMRectReadOnly | null;
	boundingClientRect: globalThis.DOMRectReadOnly;
	intersectionRect: globalThis.DOMRectReadOnly;
	isIntersecting: boolean;
	intersectionRatio: number;
	target: globalThis.Element;
}

interface IntersectionObserverEntryInit {
	time: number;
	rootBounds?: DOMRectInit | null;
	boundingClientRect: DOMRectInit;
	intersectionRect: DOMRectInit;
	isIntersecting?: boolean;
	intersectionRatio?: number;
	target: globalThis.Element;
}

interface IntersectionObserverEntrySlots {
	entryValues: IntersectionObserverEntryValues;
}

export interface IntersectionObserverEntry {
	readonly [internals]: IntersectionObserverEntrySlots;
}

// Pages test for this interface before they trust IntersectionObserver,
// and load a polyfill that polls layout without it.
export class IntersectionObserverEntry {
	constructor(init: IntersectionObserverEntryInit) {
		seal(this, new.target, IntersectionObserverEntry);
		if (init === null || typeof init !== "object") {
			throw new TypeError(
				"Failed to construct 'IntersectionObserverEntry': 1 argument required, but only 0 present.",
			);
		}
		for (
			const name of [
				"time",
				"boundingClientRect",
				"intersectionRect",
				"target",
			] as const
		) {
			if (init[name] === undefined) {
				throw new TypeError(
					`Failed to construct 'IntersectionObserverEntry': required member ${name} is undefined.`,
				);
			}
		}
		_(this).entryValues = {
			time: Number(init.time),
			rootBounds: init.rootBounds == null
				? null
				: DOMRectReadOnly.fromRect(init.rootBounds),
			boundingClientRect: DOMRectReadOnly.fromRect(init.boundingClientRect),
			intersectionRect: DOMRectReadOnly.fromRect(init.intersectionRect),
			isIntersecting: Boolean(init.isIntersecting),
			intersectionRatio: Number(init.intersectionRatio ?? 0),
			target: init.target,
		};
	}

	get time(): number {
		return _(this).entryValues.time;
	}

	get rootBounds(): globalThis.DOMRectReadOnly | null {
		return _(this).entryValues.rootBounds;
	}

	get boundingClientRect(): globalThis.DOMRectReadOnly {
		return _(this).entryValues.boundingClientRect;
	}

	get intersectionRect(): globalThis.DOMRectReadOnly {
		return _(this).entryValues.intersectionRect;
	}

	get isIntersecting(): boolean {
		return _(this).entryValues.isIntersecting;
	}

	get intersectionRatio(): number {
		return _(this).entryValues.intersectionRatio;
	}

	get target(): globalThis.Element {
		return _(this).entryValues.target;
	}
}

declareSealedRoot(IntersectionObserverEntry);

type IntersectionObserverCallback = (
	entries: IntersectionObserverEntry[],
	observer: IntersectionObserver,
) => void;

// The absolute lengths a margin may use, in pixels each.
const MARGIN_UNITS: Record<string, number> = {
	px: 1,
	in: 96,
	cm: 96 / 2.54,
	mm: 96 / 25.4,
	q: 96 / 101.6,
	pt: 96 / 72,
	pc: 16,
};

const MARGIN_COMPONENT =
	/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(px|in|cm|mm|q|pt|pc|%)$/i;

// IntersectionObserver's "parse a margin": one to four absolute lengths or
// percentages. Returns all four sides, with lengths in pixels, as the getter
// serializes them. Throws a SyntaxError for anything else.
function checkObserverMargin(margin: string, what: string): string {
	const parts = margin.trim().split(/\s+/).filter(Boolean);
	const values = parts.map((part) => {
		const match = MARGIN_COMPONENT.exec(part);
		if (match === null) {
			return null;
		}
		const unit = match[2].toLowerCase();
		if (unit === "%") {
			return `${Number(match[1])}%`;
		}
		const px = Number(match[1]) * MARGIN_UNITS[unit];
		return `${Math.round(px * 1e6) / 1e6}px`;
	});
	if (
		values.length === 0 ||
		values.length > 4 ||
		values.some((value) => value === null)
	) {
		throw domError("SyntaxError", `"${margin}" is not a ${what} margin`);
	}
	const [top, right = top, bottom = top, left = right] = values as string[];
	return `${top} ${right} ${bottom} ${left}`;
}

interface IntersectionObserverSlots
	extends ObserverSlots<number, IntersectionObserverEntry, void> {
	intersectionRoot: globalThis.Element | globalThis.Document | null;
	measure(target: globalThis.Element, last: number |
		null, layout: Layout, viewport: globalThis.DOMRect, frame: number): {
			state: number;
			entry: IntersectionObserverEntry;
		} |
		null;
}

export interface IntersectionObserver {
	readonly [internals]: IntersectionObserverSlots;
}

export class IntersectionObserver {
	readonly rootMargin: string;
	readonly scrollMargin: string;
	readonly thresholds: readonly number[];
	constructor(
		callback: IntersectionObserverCallback,
		init: IntersectionObserverInit = {},
	) {
		seal(this, new.target, IntersectionObserver);
		const slots = _(this);
		slots.observerCallback =
			callback as IntersectionObserverSlots["observerCallback"];
		slots.targets = new Map();
		slots.homes = new Set();
		slots.intersectionRoot = init.root ?? null;
		// An empty margin is the spec's own spelling of the default.
		this.rootMargin = checkObserverMargin(init.rootMargin || "0px", "root");
		this.scrollMargin = checkObserverMargin(
			init.scrollMargin || "0px",
			"scroll",
		);

		// A single number, an array, or the default of "any intersection at
		// all".
		const t = init.threshold ?? 0;
		this.thresholds = Object.freeze(
			(Array.isArray(t) ? [...t] : [t]).sort((a, b) => a - b),
		);
	}

	get root(): globalThis.Element | globalThis.Document | null {
		return _(this).intersectionRoot;
	}

	observe(target: globalThis.Element): void {
		observeTarget(this, target, undefined);
	}

	unobserve(target: globalThis.Element): void {
		unobserveTarget(this as unknown as AnyObserver, target);
	}

	disconnect(): void {
		disconnectObserver(this as unknown as AnyObserver);
	}

	// Records are computed and delivered in the same pass (see
	// flushObservers()), so nothing is ever queued undelivered and this is
	// always empty. It exists because the interface has it and code checks
	// for it.
	takeRecords(): globalThis.IntersectionObserverEntry[] {
		return [];
	}
}

defineSteps(IntersectionObserver, {
	measure(
		target: globalThis.Element,
		last: number | null,
		layout: Layout,
		viewport: globalThis.DOMRect,
		frame: number,
	): {state: number; entry: IntersectionObserverEntry} | null {
		const boxCells = layout.getRect(target);
		// A target with no box, hidden or removed, intersects nothing, and
		// is reported so once.
		if (!boxCells) {
			const none = new DOMRect(0, 0, 0, 0);
			return last === 0
				? null
				: {
					state: 0,
					entry: new IntersectionObserverEntry({
						target,
						isIntersecting: false,
						intersectionRatio: 0,
						boundingClientRect: none,
						intersectionRect: none,
						rootBounds: null,
						time: frame,
					}),
				};
		}
		const box = toPixelRect(target, boxCells);

		// The root is an explicit element's border box or the viewport. Either
		// way it is grown by rootMargin, which is the point of that option: it
		// lets a list start loading a row before it scrolls into view.
		const root = this.intersectionRoot;
		const rootCells = root && getNodeType(root) === ELEMENT_NODE
			? layout.getRect(root as globalThis.Element)
			: viewport;
		if (!rootCells) {
			return null;
		}
		const rootBox = toPixelRect(target, rootCells);
		const rootBounds = applyRootMargin(rootBox, getOwner(this).rootMargin);

		// What is left of the target once the scrollers between it and the
		// root have clipped it. A list in a scroller of its own, watched
		// against the viewport, otherwise has every row intersecting. A target
		// already outside the root needs no clip.
		let met: ReturnType<typeof getIntersectionRatio> | null =
			getIntersectionRatio(box, rootBounds);
		const clip = met.touching
			? layout.getClipWithin(
				target,
				root && getNodeType(root) === ELEMENT_NODE
					? (root as globalThis.Element)
					: null,
			)
			: null;
		if (clip !== null) {
			const left = Math.max(boxCells.x, clip.left);
			const top = Math.max(boxCells.y, clip.top);
			const right = Math.min(boxCells.x + boxCells.width, clip.right);
			const bottom = Math.min(boxCells.y + boxCells.height, clip.bottom);
			met = right < left || bottom < top
				? null
				: getIntersectionRatio(
					toPixelRect(
						target,
						new DOMRect(left, top, right - left, bottom - top),
					),
					rootBounds,
				);
		}
		const touching = met !== null && met.touching;
		const rect = met === null ? new DOMRect(0, 0, 0, 0) : met.rect;
		const area = box.width * box.height;
		const ratio = !touching
			? 0
			: area > 0 ? (rect.width * rect.height) / area : 1;
		const index = touching ? getThresholdIndex(getOwner(this), ratio) : 0;
		if (last === index) {
			return null;
		}

		return {
			state: index,
			entry: new IntersectionObserverEntry({
				target,
				isIntersecting: index > 0,
				intersectionRatio: ratio,
				boundingClientRect: box,
				intersectionRect: index > 0 ? rect : new DOMRect(0, 0, 0, 0),
				rootBounds,
				time: frame,
			}),
		};
	},
});

declareSealedRoot(IntersectionObserver);

// From 0 (disjoint) to 1 (contained). Boxes that overlap or share an
// edge are touching, and a box of no area that touches is contained.
function getIntersectionRatio(
	box: globalThis.DOMRect,
	clip: globalThis.DOMRect,
): {ratio: number; rect: globalThis.DOMRect; touching: boolean} {
	const left = Math.max(box.left, clip.left);
	const top = Math.max(box.top, clip.top);
	const right = Math.min(box.left + box.width, clip.left + clip.width);
	const bottom = Math.min(box.top + box.height, clip.top + clip.height);

	const width = Math.max(0, right - left);
	const height = Math.max(0, bottom - top);
	const area = box.width * box.height;
	const touching = right >= left && bottom >= top;

	return {
		ratio: area > 0 ? (width * height) / area : touching ? 1 : 0,
		rect: new DOMRect(left, top, width, height),
		touching,
	};
}

// The root-margin rules: one to four lengths, in the order top, right,
// bottom, left, in CSS pixels like the rects they grow. Percentages are
// resolved against the root's own size, as the spec requires.
function applyRootMargin(
	rect: globalThis.DOMRect,
	margin: string,
): globalThis.DOMRect {
	const [t, r, b, l] = CSSValues.parseEdgeLengths(margin);
	if (t === null && r === null && b === null && l === null) {
		return rect;
	}
	const resolve = (value: CSSValues.UnitValue, basis: number): number =>
		value === null
			? 0
			: typeof value === "number" ? value : (value.percentage / 100) * basis;
	const top = resolve(t, rect.height);
	const right = resolve(r, rect.width);
	const bottom = resolve(b, rect.height);
	const left = resolve(l, rect.width);

	return new DOMRect(
		rect.left - left,
		rect.top - top,
		Math.max(0, rect.width + left + right),
		Math.max(0, rect.height + top + bottom),
	);
}

// Returns the number of thresholds the ratio has reached. An observation
// fires when this changes, so a target scrolling through `[0, 0.5, 1]` is
// reported at each step, not only when it starts to intersect. Only called
// for a target that touches its root. One that only shares an edge has a
// ratio of 0, which reaches a threshold of 0.
function getThresholdIndex(
	observer: IntersectionObserver,
	ratio: number,
): number {
	let index = 0;
	while (
		index < observer.thresholds.length && ratio >= observer.thresholds[index]
	) {
		index++;
	}
	return index;
}
