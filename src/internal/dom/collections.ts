/**
 * NodeList, HTMLCollection and the live list code they share.
 */
import type {
	Document,
	Element,
	HTMLCollectionSlots,
	LiveListSlots,
	LiveListSteps,
	Node,
} from "../dom.ts";
import {
	_,
	declareSealedRoot,
	defineRecord,
	defineSlotFlags,
	defineSteps,
	getObject,
	getOwner,
	type internals,
	type Slots,
} from "../slots.ts";
import {toASCIILowercase} from "../text.ts";
import {
	ELEMENT_NODE,
	getAttributeValue,
	getNamespace,
	getNodeType,
	HTML_NAMESPACE,
	isInclusiveAncestor,
	nextAfterTree,
	nextInTree,
} from "../tree.ts";
import {seal} from "../webidl.ts";
import {toUnsignedLong} from "./conversions.ts";

// A collection's indexed and named properties are own properties rather
// than proxy traps, so they are observable without reading the
// collection. So once a collection has been read, every relevant change
// must notify it, and each collection updates as cheaply as it can. A
// collection listing what one node contains registers in that node's
// liveLists. A collection whose members can be anywhere in the document
// (a form's controls, for example) registers in the document's
// documentWideLists.

function registerLiveList(collection: LiveList, owner: Node): void {
	const ownerSlots = _(owner);
	_(ownerSlots.document).extra.heldLists = true;
	const held = ownerSlots.liveLists;
	if (held === null) {
		ownerSlots.liveLists = [collection];
	} else {
		held.push(collection);
	}
}

function registerDocumentWide(collection: LiveList, document: Document): void {
	const documentSlots = _(document);
	const held = documentSlots.extra.documentWideLists;
	if (held === null) {
		documentSlots.extra.documentWideLists = new Set([collection]);
	} else {
		held.add(collection);
	}
}

export function getChildNodeArray(parent: Node): Node[] {
	const nodes: Node[] = [];
	for (let nodeSlots = _(parent).firstChild;
		nodeSlots !== null;
		nodeSlots = nodeSlots.next) {
		const node = getObject(nodeSlots);
		nodes.push(node);
	}
	return nodes;
}

export const ANY_ATTRIBUTE = "*";

export interface LiveList {
	readonly [internals]: LiveListSlots;
}

/** Steps shared by the live lists. Each list spreads these into its own. */
export const liveListSteps: Omit<LiveListSteps, "listMembers"> &
	ThisType<Slots<LiveList>> = {
		listNames(_items: Node[]): Map<string, Node> | null {
			return null;
		},

		// Returns the list members among the changed nodes. Returns null if the
		// list has to be recomputed, because the nodes alone don't determine the
		// members or because named properties may have changed.
		changedMembers(changed: readonly Node[]): Node[] | null {
			const member = this.childMember;
			if (member === null) {
				return null;
			}
			const members: Node[] = [];
			for (const node of changed) {
				if (member(node)) {
					members.push(node);
				}
			}
			return members;
		},

		// Called when the list's members change. Splicing changes the items array
		// in place, so comparing arrays wouldn't detect it.
		membersMoved(): void {},

		// Called when members were spliced in or out, for a list with named
		// properties to update them.
		namesMoved(_members: readonly Node[], _added: boolean): void {},

		sync(): void {
			const slots = this;
			if (slots.registered === null) {
				return;
			}
			if (slots.documentWide) {
				dropList(getOwner(this));
				return;
			}
			recomputeList(getOwner(this));
		},

		// Updates the list after children are added or removed. A document-wide
		// list is dropped and recomputed on the next read, because a document
		// changes far more often than such a list is read. A list over one node's
		// children ignores changes to other nodes. Otherwise, if the changed
		// nodes determine the affected members, those are spliced in or out, at a
		// cost proportional to the change and not to the tree. If not, the list
		// is recomputed.
		childrenChangedSteps(
			point: Node,
			changed: readonly Node[] | null,
			added: boolean,
		): void {
			const slots = this;
			if (slots.registered === null) {
				return;
			}
			if (slots.documentWide) {
				dropList(getOwner(this));
				return;
			}
			if (slots.exact) {
				if (slots.childMember !== null && point !== slots.owner) {
					return;
				}
				if (changed !== null) {
					const members = slots.changedMembers(changed);
					if (
						members !== null && splice(getOwner(this), changed, members, added)
					) {
						return;
					}
				}
			}
			recomputeList(getOwner(this));
		},

		// A list that reads none of the element's attributes is unaffected.
		attributeSync(_element: Element, localName: string): void {
			const slots = this;
			const watched = slots.watched;
			if (watched === localName || watched === ANY_ATTRIBUTE) {
				slots.sync();
			}
		},
	};

const LIST_FLAGS = ["exact", "live", "documentWide", "namesClash"];

// Initializes a live list's fields. List interfaces call this in place of a
// base class constructor. childMember: set if the list only holds direct
// children of the owner that pass this test, so changes deeper in the tree
// don't affect it. watched: the attribute the list reads, `ANY_ATTRIBUTE` for
// any, null for none. wide: members can be anywhere in the document, not only
// under the owner.
export function initLiveList(
	list: LiveList,
	live: boolean,
	owner: Node | null = null,
	childMember: ((node: Node) => boolean) | null = null,
	watched: string | symbol | null = null,
	wide = false,
): void {
	const listSlots = _(list);
	listSlots.items = [];
	listSlots.defined = 0;
	listSlots.registered = null;
	listSlots.flags = 0;
	listSlots.live = live;
	listSlots.owner = owner;
	if (childMember !== null) {
		listSlots.childMember = childMember;
	}
	listSlots.watched = watched;
	listSlots.documentWide = wide;
}

// Marks the list for recomputing on the next read. Index properties stay
// defined until then, and read through to the recomputed list.
function dropList(list: LiveList): void {
	const listSlots = _(list);
	if (!listSlots.exact) {
		return;
	}
	listSlots.exact = false;
	listSlots.membersMoved();
}

function recomputeList(list: LiveList): void {
	const listSlots = _(list);
	listSlots.items = listSlots.listMembers();
	listSlots.exact = true;
	listSlots.membersMoved();
	defineListProperties(list);
}

// The list's first member after the node and what it holds, in tree order.
function findNextMember(list: LiveList, node: Node): Node | null {
	const {childMember, owner} = _(list);
	if (childMember !== null) {
		let next = getObject(_(node).next);
		while (next !== null && !childMember(next)) {
			next = getObject(_(next).next);
		}
		return next;
	}
	const matches = (_(list) as unknown as HTMLCollectionSlots).matches!;
	let next = nextAfterTree(node, owner!);
	while (
		next !== null &&
		(getNodeType(next) !== ELEMENT_NODE || !matches(next as Element))
	) {
		next = nextInTree(next, owner!);
	}
	return next;
}

// Splices members in or out. Returns false if the list doesn't hold what the
// change says it does. Removed members are contiguous, so finding the first
// locates them all.
function splice(
	list: LiveList,
	changed: readonly Node[],
	members: readonly Node[],
	added: boolean,
): boolean {
	const listSlots = _(list);
	const items = listSlots.items;
	if (members.length === 0) {
		return true;
	}
	if (added) {
		const next = findNextMember(list, changed[changed.length - 1]);
		const at = next === null ? items.length : items.indexOf(next);
		if (at === -1) {
			return false;
		}
		// One member at a time. A change can carry any number of nodes, and
		// a spread would put them all in an argument list.
		const rest = items.splice(at);
		for (const member of members) {
			items.push(member);
		}
		for (const node of rest) {
			items.push(node);
		}
	} else {
		const at = items.indexOf(members[0]);
		if (at === -1) {
			return false;
		}
		for (let i = 1; i < members.length; i++) {
			if (items[at + i] !== members[i]) {
				return false;
			}
		}
		items.splice(at, members.length);
	}
	listSlots.membersMoved();
	defineIndices(list, items.length);
	listSlots.namesMoved(members, added);
	return true;
}

function defineIndices(list: LiveList, length: number): void {
	const indexed = list as unknown as Record<number | string, unknown>;
	const listSlots = _(list);
	for (let index = listSlots.defined; index < length; index++) {
		const at = index;
		Object.defineProperty(indexed, at, {
			// Calls ensureList directly instead of through the prototype, which a
			// page may have replaced.
			get(): unknown {
				return ensureList(list)[at] ?? undefined;
			},
			enumerable: true,
			configurable: true,
		});
	}
	for (let index = length; index < listSlots.defined; index++) {
		delete indexed[index];
	}
	listSlots.defined = length;
}

// A name that is an array index, `0` to `4294967294` spelled as a
// number, is an index of the list, so no member's id or name claims it.
export function isArrayIndex(name: string): boolean {
	return /^(?:0|[1-9]\d{0,9})$/.test(name) && Number(name) < 4294967295;
}

export function defineListProperties(list: LiveList): void {
	const listSlots = _(list);
	const items = listSlots.items;
	const record = list as unknown as Record<number | string, unknown>;
	defineIndices(list, items.length);
	for (const name of listSlots.names ?? []) {
		delete record[name];
	}
	if (listSlots.names !== null) {
		listSlots.names = null;
	}
	const named = listSlots.listNames(items);
	if (named !== null) {
		for (const [name, node] of named) {
			defineName(list, name, node);
		}
	}
}

function defineName(list: LiveList, name: string, node: Node): void {
	if (
		name === "" ||
		isArrayIndex(name) ||
		Object.prototype.hasOwnProperty.call(list, name) ||
		name in (list.constructor as {prototype: object}).prototype
	) {
		return;
	}
	(_(list).names ??= []).push(name);
	Object.defineProperty(list, name, {
		value: node,
		enumerable: false,
		configurable: true,
		writable: false,
	});
}

// The names a member gives its collection.
function getMemberNames(element: Element): string[] {
	const names: string[] = [];
	const id = getAttributeValue(element, "id");
	if (id !== null && id !== "") {
		names.push(id);
	}
	if (getNamespace(element) === HTML_NAMESPACE) {
		const name = getAttributeValue(element, "name");
		if (name !== null && name !== "" && name !== id) {
			names.push(name);
		}
	}
	return names;
}

// Returns the list's members, registering the list for changes and
// recomputing it if needed. Also called when a collection is created, because
// a page can see its indices without reading it.
export function ensureList(list: LiveList): Node[] {
	const listSlots = _(list);
	if (!listSlots.live) {
		if (!listSlots.exact) {
			recomputeList(list);
		}
		return listSlots.items;
	}
	const owner = listSlots.owner;
	if (owner === null) {
		// A list with nowhere to register is never notified of changes, so it
		// keeps only what it computes for this read.
		recomputeList(list);
		return listSlots.items;
	}
	if (listSlots.documentWide) {
		// A list's document is the one its owner belongs to. Adopting the owner
		// moves the list to the other document.
		const document = _(owner).document;
		const registered = listSlots.registered as Document | null;
		if (registered !== document) {
			if (registered !== null) {
				_(registered).extra.documentWideLists?.delete(list);
			}
			listSlots.registered = document;
			registerDocumentWide(list, document);
		}
	} else if (listSlots.registered === null) {
		listSlots.registered = owner;
		registerLiveList(list, owner);
	}
	if (!listSlots.exact) {
		recomputeList(list);
	}
	return listSlots.items;
}

export interface NodeListSlots extends LiveListSlots {
	compute: () => Node[];
	// The test a list over a whole tree makes of each element.
	matches?: (element: Element) => boolean;
	listMembers(): Node[];
	changedMembers(changed: readonly Node[]): Node[] | null;
	attributeSync(element: Element, localName: string): void;
}

export interface NodeList extends LiveList {
	readonly [internals]: NodeListSlots;
}

export class NodeList {
	[index: number]: globalThis.Node;
	declare [Symbol.iterator]: () => ArrayIterator<globalThis.Node>;
	declare forEach: (
		callback: (
			node: globalThis.Node,
			index: number,
			list: globalThis.NodeList,
		) => void,
		thisArg?: any,
	) => void;

	declare keys: () => ArrayIterator<number>;
	declare values: () => ArrayIterator<globalThis.Node>;
	declare entries: () => ArrayIterator<[number, globalThis.Node]>;
	constructor(
		compute: () => Node[],
		live: boolean,
		owner: Node | null = null,
		childMember: ((node: Node) => boolean) | null = null,
		watched: string | symbol | null = null,
		wide = false,
	) {
		seal(this, new.target, NodeList);
		initLiveList(this, live, owner, childMember, watched, wide);
		_(this).compute = compute;
	}

	get length(): number {
		return ensureList(this).length;
	}

	item(index: number): globalThis.Node | null {
		const items = ensureList(this);
		const at = toUnsignedLong(index);
		return at < items.length ? (items[at] as unknown as globalThis.Node) : null;
	}
}

defineSteps(NodeList, {
	...liveListSteps,
	childMember: null,
	names: null,

	listMembers(): Node[] {
		return this.compute();
	},

	changedMembers(changed: readonly Node[]): Node[] | null {
		return this.matches === undefined
			? liveListSteps.changedMembers.call(this, changed)
			: findMatchesAmong(this.matches, changed);
	},

	attributeSync(element: Element, localName: string): void {
		const slots = this;
		if (slots.matches === undefined || localName !== slots.watched) {
			liveListSteps.attributeSync.call(this, element, localName);
			return;
		}
		if (
			!slots.exact ||
			(slots.matches(element) !== slots.items.includes(element) &&
				isInclusiveAncestor(slots.owner!, element))
		) {
			slots.sync();
		}
	},
});

declareSealedRoot(NodeList);
defineSlotFlags(NodeList, LIST_FLAGS);

export interface HTMLCollection extends LiveList {
	readonly [internals]: HTMLCollectionSlots;
}

export class HTMLCollection {
	[index: number]: Element;
	declare [Symbol.iterator]: () => ArrayIterator<Element>;

	constructor(
		compute: () => Element[],
		owner: Node | null = null,
		childMember: ((node: Node) => boolean) | null = null,
		watched: string | symbol | null = null,
		wide = false,
	) {
		seal(this, new.target, HTMLCollection);
		initLiveList(this, true, owner, childMember, watched, wide);
		_(this).compute = compute;
	}

	get length(): number {
		return ensureList(this).length;
	}

	item(index: number): Element | null {
		const items = ensureList(this);
		const at = toUnsignedLong(index);
		return at < items.length ? (items[at] as Element) : null;
	}

	namedItem(name: string): Element | null {
		if (name === "") {
			return null;
		}
		const key = String(name);
		for (const item of ensureList(this)) {
			const element = item as Element;
			if (getAttributeValue(element, "id") === key) {
				return element;
			}
			if (
				getNamespace(element) === HTML_NAMESPACE &&
				getAttributeValue(element, "name") === key
			) {
				return element;
			}
		}
		return null;
	}
}

defineSteps(HTMLCollection, {
	...liveListSteps,
	childMember: null,
	names: null,

	listMembers(): Node[] {
		return this.compute();
	},

	changedMembers(changed: readonly Node[]): Node[] | null {
		return this.matches === undefined
			? liveListSteps.changedMembers.call(this, changed)
			: findMatchesAmong(this.matches, changed);
	},

	listNames(items: Node[]): Map<string, Node> {
		const named = new Map<string, Node>();
		this.namesClash = false;
		for (const item of items) {
			const element = item as Element;
			for (const name of getMemberNames(element)) {
				if (named.has(name)) {
					this.namesClash = true;
				} else {
					named.set(name, element);
				}
			}
		}
		return named;
	},

	// Two members can have one name, which the first in tree order gives, so
	// once any did, a change of names reads them all again.
	namesMoved(members: readonly Node[], added: boolean): void {
		const slots = this;
		const list = getOwner(slots);
		for (const member of members) {
			for (const name of getMemberNames(member as Element)) {
				const at = slots.names?.indexOf(name) ?? -1;
				if (slots.namesClash || (added && at !== -1)) {
					defineListProperties(list);
					return;
				}
				if (added) {
					defineName(list, name, member);
				} else if (at !== -1) {
					slots.names!.splice(at, 1);
					delete (list as unknown as Record<string, unknown>)[name];
				}
			}
		}
	},

	// A collection is addressable by the id and name of its members, so a
	// change to either moves its named properties. No collection here selects
	// members by id or name, so the members stay and only the names are
	// rebuilt.
	attributeSync(element: Element, localName: string): void {
		const slots = this;
		const matches = slots.matches;
		if (matches !== undefined && localName === slots.watched) {
			matchingAttributeSync(getOwner(this), matches, element);
			return;
		}
		if (localName !== "id" && localName !== "name") {
			liveListSteps.attributeSync.call(this, element, localName);
			return;
		}
		if (
			slots.childMember !== null && getObject(_(element).parent) !== slots.owner
		) {
			return;
		}
		if (slots.documentWide) {
			dropList(getOwner(this));
		} else if (slots.exact) {
			defineListProperties(getOwner(this));
		}
	},

	membersMoved(): void {
		const slots = this;
		if (slots.members !== undefined) {
			slots.members = null;
		}
	},
});

declareSealedRoot(HTMLCollection);
defineSlotFlags(HTMLCollection, LIST_FLAGS);

interface HTMLCollectionRecord extends HTMLCollectionSlots {}

class HTMLCollectionRecord {
	constructor() {
		this.items = [];
		this.defined = 0;
		this.registered = null;
		this.flags = 0;
		this.owner = null;
		this.watched = null;
		this.compute = null!;
		this.root = undefined;
		this.matches = undefined;
	}
}

defineRecord(HTMLCollection, HTMLCollectionRecord);

export function createChildNodeList(node: Node): NodeList {
	const list =
		new NodeList(() => getChildNodeArray(node), true, node, () => true);
	ensureList(list);
	return list;
}

export function createStaticNodeList(nodes: Node[]): NodeList {
	const list = new NodeList(() => nodes, false);
	ensureList(list);
	return list;
}

// Keyed by kind and name, so identity is stable across calls. Document
// collections use their bare kind, which has no colon; the other keys
// start with a prefix and a colon.
export function getCollectionCache(
	node: Node,
): Record<string, HTMLCollection | undefined> {
	const slots = _(node);
	let cache = slots.collectionCaches;
	if (cache === undefined) {
		cache = Object.create(null) as Record<string, HTMLCollection>;
		slots.collectionCaches = cache;
	}
	return cache;
}

// A name belongs to the first member in tree order that carries it,
// which depends on the whole list. So a collection splices members in and
// out only when no name is affected.
// watched: the attribute the test reads, if any.
export function createMatchingHTMLCollection(
	root: Node,
	watched: string | null,
	matches: (element: Element) => boolean,
): HTMLCollection {
	const collection = new HTMLCollection(() =>
		getDescendantElements(root, []).filter(matches), root, null, watched);
	const collectionSlots = _(collection);
	collectionSlots.root = root;
	collectionSlots.matches = matches;
	return collection;
}

/** As createMatchingHTMLCollection, for a list with no named properties. */
export function createMatchingNodeList(
	root: Node,
	watched: string | null,
	matches: (element: Element) => boolean,
): NodeList {
	const list = new NodeList(() =>
		getDescendantElements(root, []).filter(matches), true, root, null, watched);
	_(list).matches = matches;
	return list;
}

// Runs the test over the changed subtree rather than over the tree it
// moved in or out of.
function findMatchesAmong(
	matches: (element: Element) => boolean,
	changed: readonly Node[],
): Node[] {
	const members: Node[] = [];
	for (const node of changed) {
		const elements = getNodeType(node) === ELEMENT_NODE
			? getDescendantElements(node, [node as Element])
			: getDescendantElements(node, []);
		for (const element of elements) {
			if (matches(element)) {
				members.push(element);
			}
		}
	}
	return members;
}

function matchingAttributeSync(
	collection: HTMLCollection,
	matches: (element: Element) => boolean,
	element: Element,
): void {
	const items = computed(collection);
	const collectionSlots = _(collection);
	if (items !== null) {
		let members = collectionSlots.members ?? null;
		if (members === null) {
			members = new Set(items);
			collectionSlots.members = members;
		}
		if (
			matches(element) === members.has(element) ||
			!isInclusiveAncestor(collectionSlots.root!, element)
		) {
			return;
		}
	}
	collectionSlots.sync();
}

export function getDescendantElements(root: Node, into: Element[]): Element[] {
	let current: Node | null = getObject(_(root).firstChild);
	while (current !== null) {
		if (getNodeType(current) === ELEMENT_NODE) {
			into.push(current as Element);
		}
		current = nextInTree(current, root);
	}
	return into;
}

// Null if the tree has changed since the list was last computed.
function computed(list: LiveList): Node[] | null {
	const listSlots = _(list);
	return listSlots.exact ? listSlots.items : null;
}

export function createTagNameCollection(
	root: Node,
	qualifiedName: string,
): HTMLCollection {
	const cache = getCollectionCache(root);
	const key = `tag:${qualifiedName}`;
	let collection = cache[key];
	if (collection === undefined) {
		const lowered = toASCIILowercase(qualifiedName);
		collection = createMatchingHTMLCollection(root, null, (element) => {
			if (qualifiedName === "*") {
				return true;
			}
			const elementSlots = _(element);
			const name = elementSlots.prefix === null
				? elementSlots.localName
				: `${elementSlots.prefix}:${elementSlots.localName}`;
			return elementSlots.namespace === HTML_NAMESPACE
				? name === lowered
				: name === qualifiedName;
		});
		ensureList(collection);
		cache[key] = collection;
	}
	return collection;
}

export function createTagNameNSCollection(
	root: Node,
	namespace: string | null,
	localName: string,
): HTMLCollection {
	const ns = namespace === "" || namespace == null ? null : String(namespace);
	const cache = getCollectionCache(root);
	const key = `tagns:${ns}:${localName}`;
	let collection = cache[key];
	if (collection === undefined) {
		collection = createMatchingHTMLCollection(
			root,
			null,
			(element) =>
				(ns === "*" || _(element).namespace === ns) &&
				(localName === "*" || _(element).localName === localName),
		);
		ensureList(collection);
		cache[key] = collection;
	}
	return collection;
}
