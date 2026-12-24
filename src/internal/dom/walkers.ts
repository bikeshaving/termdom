/**
 * Walking a tree: the shadow-including orders the algorithms ask for, and
 * the NodeIterator and TreeWalker the DOM exposes.
 */
import type {Element, Node, NodeFilterInput, ShadowRoot} from "../dom.ts";
import {
	_,
	declareSealedRoot,
	getObject,
	getSlots,
	type internals,
	rememberObject,
	type Slots,
} from "../slots.ts";
import {
	getNodeType,
	isInclusiveAncestor,
	nextInTree,
	nextSlotsInTree,
} from "../tree.ts";
import {seal} from "../webidl.ts";
import {toUnsignedLong} from "./conversions.ts";
import {domError} from "./errors.ts";

// Shadow-including tree order: the node, then its shadow root's tree,
// then its children's.
export function *shadowIncludingInclusiveDescendants(
	node: Node,
): Generator<Node> {
	for (const slots of shadowIncludingInclusiveDescendantSlots(getSlots(node))) {
		yield rememberObject(slots);
	}
}

// One walk, read as it goes, as the steps run for each node can change
// what comes after it. A generator for each node would make one per node
// and pass each node up through all of them.
export function *shadowIncludingInclusiveDescendantSlots(
	node: Slots<Node>,
): Generator<Slots<Node>> {
	for (
		let current: Slots<Node> | null = node;
		current !== null;
		current = nextShadowIncluding(current, node)
	) {
		yield current;
	}
}

// After a node: its shadow root, then its children, then what follows it.
// A shadow root walked to the end goes on to its host's children.
function nextShadowIncluding(
	node: Slots<Node>,
	root: Slots<Node>,
): Slots<Node> | null {
	const shadow = (node as Slots<Element>).shadowRoot;
	if (shadow != null) {
		return getSlots(shadow);
	}
	if (node.firstChild !== null) {
		return node.firstChild;
	}
	let at = node;
	while (at !== root) {
		if (at.next !== null) {
			return at.next;
		}
		if (at.parent !== null) {
			at = at.parent;
			continue;
		}
		const host = (at as Slots<ShadowRoot>).extra.host;
		if (host === null) {
			return null;
		}
		at = getSlots(host as Node);
		if (at.firstChild !== null) {
			return at.firstChild;
		}
	}
	return null;
}

export function *inclusiveDescendants(node: Node): Generator<Node> {
	const root = getSlots(node);
	let current: Slots<Node> | null = root;
	while (current !== null) {
		yield rememberObject(current);
		current = nextSlotsInTree(current, root);
	}
}

export function *descendants(node: Node): Generator<Node> {
	const root = getSlots(node);
	let current = root.firstChild;
	while (current !== null) {
		yield rememberObject(current);
		current = nextSlotsInTree(current, root);
	}
}

const FILTER_ACCEPT = 1;
const FILTER_REJECT = 2;
const FILTER_SKIP = 3;

export const NodeFilter = {
	FILTER_ACCEPT,
	FILTER_REJECT,
	FILTER_SKIP,
	SHOW_ALL: 0xffffffff,
	SHOW_ELEMENT: 0x1,
	SHOW_ATTRIBUTE: 0x2,
	SHOW_TEXT: 0x4,
	SHOW_CDATA_SECTION: 0x8,
	SHOW_ENTITY_REFERENCE: 0x10,
	SHOW_ENTITY: 0x20,
	SHOW_PROCESSING_INSTRUCTION: 0x40,
	SHOW_COMMENT: 0x80,
	SHOW_DOCUMENT: 0x100,
	SHOW_DOCUMENT_TYPE: 0x200,
	SHOW_DOCUMENT_FRAGMENT: 0x400,
	SHOW_NOTATION: 0x800,
};

Object.freeze(NodeFilter);

function filterNode(
	traverser: {
		whatToShow: number;
		filter: NodeFilterInput;
		active: {value: boolean};
	},
	node: Node,
): number {
	if (traverser.active.value) {
		throw domError("InvalidStateError", "The filter is already running");
	}
	if (((1 << (getNodeType(node) - 1)) & traverser.whatToShow) === 0) {
		return FILTER_SKIP;
	}
	const filter = traverser.filter;
	if (filter == null) {
		return FILTER_ACCEPT;
	}
	traverser.active.value = true;
	let result: unknown;
	try {
		result = typeof filter === "function"
			? filter(node)
			: (filter as {acceptNode(node: Node): number}).acceptNode(node);
	} finally {
		traverser.active.value = false;
	}
	return toUnsignedLong(result);
}

function precedingWithin(node: Node, root: Node): Node | null {
	if (node === root) {
		return null;
	}
	const nodeSlots = _(node);
	let previous = getObject(nodeSlots.previous);
	if (previous === null) {
		return getObject(nodeSlots.parent);
	}
	while (_(previous).lastChild !== null) {
		previous = getObject(_(previous).lastChild) as Node;
	}
	return previous;
}

interface NodeIteratorSlots {
	root: Node;
	reference: Node;
	pointerBefore: boolean;
	whatToShow: number;
	filter: NodeFilterInput;
	active: {value: boolean};
}

export interface NodeIterator {
	readonly [internals]: NodeIteratorSlots;
}

export class NodeIterator {
	constructor(root: Node, whatToShow: number, filter: NodeFilterInput) {
		seal(this, new.target, NodeIterator);
		const slots = _(this);
		slots.pointerBefore = true;
		slots.active = {value: false};
		slots.root = root;
		slots.reference = root;
		slots.whatToShow = whatToShow;
		slots.filter = filter ?? null;
	}

	get root(): Node {
		return _(this).root;
	}

	get referenceNode(): Node {
		return _(this).reference;
	}

	get pointerBeforeReferenceNode(): boolean {
		return _(this).pointerBefore;
	}

	get whatToShow(): number {
		return _(this).whatToShow;
	}

	get filter(): globalThis.NodeFilter | null {
		return _(this).filter as globalThis.NodeFilter | null;
	}

	nextNode(): Node | null {
		return traverseIterator(this, true);
	}

	previousNode(): Node | null {
		return traverseIterator(this, false);
	}

	detach(): void {
		// The spec makes this a no-op.
	}
}

declareSealedRoot(NodeIterator);

function traverseIterator(
	iterator: NodeIterator,
	forward: boolean,
): Node | null {
	const iteratorSlots = _(iterator);
	let node: Node | null = iteratorSlots.reference;
	let before = iteratorSlots.pointerBefore;
	for (;;) {
		if (forward) {
			if (!before) {
				node = nextInTree(node as Node, iteratorSlots.root);
				if (node === null) {
					return null;
				}
			} else {
				before = false;
			}
		} else {
			if (before) {
				node = precedingWithin(node as Node, iteratorSlots.root);
				if (node === null) {
					return null;
				}
			} else {
				before = true;
			}
		}
		if (filterNode(iteratorSlots, node as Node) === FILTER_ACCEPT) {
			// A filter that removed the node it was filtering leaves the
			// reference where the pre-removing steps put it. A node outside the
			// root can never be the reference.
			if (isInclusiveAncestor(iteratorSlots.root, node as Node)) {
				iteratorSlots.reference = node as Node;
				iteratorSlots.pointerBefore = before;
			}
			break;
		}
	}
	return node;
}

export interface TreeWalkerSlots {
	root: Node;
	current: Node;
	whatToShow: number;
	filter: NodeFilterInput;
	active: {value: boolean};
}

export interface TreeWalker {
	readonly [internals]: TreeWalkerSlots;
}

export class TreeWalker implements globalThis.TreeWalker {
	constructor(root: Node, whatToShow: number, filter: NodeFilterInput) {
		seal(this, new.target, TreeWalker);
		const slots = _(this);
		slots.active = {value: false};
		slots.root = root;
		slots.current = root;
		slots.whatToShow = whatToShow;
		slots.filter = filter ?? null;
	}

	get root(): globalThis.Node {
		return _(this).root as unknown as globalThis.Node;
	}

	get whatToShow(): number {
		return _(this).whatToShow;
	}

	get filter(): globalThis.NodeFilter | null {
		return _(this).filter as globalThis.NodeFilter | null;
	}

	get currentNode(): globalThis.Node {
		return _(this).current as unknown as globalThis.Node;
	}

	set currentNode(node: globalThis.Node) {
		_(this).current = node as Node;
	}

	parentNode(): globalThis.Node | null {
		return walkParent(this) as unknown as globalThis.Node | null;
	}

	firstChild(): globalThis.Node | null {
		return walkChildren(this, true) as unknown as globalThis.Node | null;
	}

	lastChild(): globalThis.Node | null {
		return walkChildren(this, false) as unknown as globalThis.Node | null;
	}

	previousSibling(): globalThis.Node | null {
		return walkSiblings(this, false) as unknown as globalThis.Node | null;
	}

	nextSibling(): globalThis.Node | null {
		return walkSiblings(this, true) as unknown as globalThis.Node | null;
	}

	previousNode(): globalThis.Node | null {
		return walkPrevious(this) as unknown as globalThis.Node | null;
	}

	nextNode(): globalThis.Node | null {
		return walkNext(this) as unknown as globalThis.Node | null;
	}
}

declareSealedRoot(TreeWalker);

// DOM Standard, "traverse children".
function walkChildren(walk: TreeWalker, first: boolean): Node | null {
	const walkSlots = _(walk);
	let node: Node | null = first
		? getObject(_(walkSlots.current).firstChild)
		: getObject(_(walkSlots.current).lastChild);
	while (node !== null) {
		const result = filterNode(walkSlots, node);
		if (result === FILTER_ACCEPT) {
			walkSlots.current = node;
			return node;
		}
		if (result === FILTER_SKIP) {
			const child = first
				? getObject(_(node).firstChild)
				: getObject(_(node).lastChild);
			if (child !== null) {
				node = child;
				continue;
			}
		}
		for (;;) {
			const sibling = first
				? getObject(_(node).next)
				: getObject(_(node).previous);
			if (sibling !== null) {
				node = sibling;
				break;
			}
			const parent: Node | null = getObject(_(node).parent);
			if (
				parent === null ||
				parent === walkSlots.root ||
				parent === walkSlots.current
			) {
				return null;
			}
			node = parent;
		}
	}
	return null;
}

// DOM Standard, "traverse siblings". A walk rooted at a node never
// visits that node's siblings. Returning one would escape the subtree
// the walk was scoped to.
function walkSiblings(walk: TreeWalker, next: boolean): Node | null {
	const walkSlots = _(walk);
	let node = walkSlots.current;
	if (node === walkSlots.root) {
		return null;
	}
	for (;;) {
		let sibling = next ? getObject(_(node).next) : getObject(_(node).previous);
		while (sibling !== null) {
			node = sibling;
			const result = filterNode(walkSlots, node);
			if (result === FILTER_ACCEPT) {
				walkSlots.current = node;
				return node;
			}
			sibling = next
				? getObject(_(node).firstChild)
				: getObject(_(node).lastChild);
			if (result === FILTER_REJECT || sibling === null) {
				sibling = next ? getObject(_(node).next) : getObject(_(node).previous);
			}
		}
		const parent = getObject(_(node).parent);
		if (parent === null || parent === walkSlots.root) {
			return null;
		}
		node = parent;
		if (filterNode(walkSlots, node) === FILTER_ACCEPT) {
			return null;
		}
	}
}

function walkParent(walk: TreeWalker): Node | null {
	const walkSlots = _(walk);
	let node: Node | null = walkSlots.current;
	while (node !== null && node !== walkSlots.root) {
		node = getObject(_(node).parent);
		if (node !== null && filterNode(walkSlots, node) === FILTER_ACCEPT) {
			walkSlots.current = node;
			return node;
		}
	}
	return null;
}

// Down to the first child, else to the next sibling, else up until some level
// has one. The climb asks each level for its OWN next sibling, starting at the
// node itself.
function walkNext(walk: TreeWalker): Node | null {
	const walkSlots = _(walk);
	let node = walkSlots.current;
	let result = FILTER_ACCEPT;
	for (;;) {
		while (result !== FILTER_REJECT) {
			const child = getObject(_(node).firstChild);
			if (child === null) {
				break;
			}
			node = child;
			result = filterNode(walkSlots, node);
			if (result === FILTER_ACCEPT) {
				walkSlots.current = node;
				return node;
			}
		}
		let sibling: Node | null = null;
		let temporary: Node | null = node;
		while (temporary !== null) {
			if (temporary === walkSlots.root) {
				return null;
			}
			sibling = getObject(_(temporary).next);
			if (sibling !== null) {
				break;
			}
			temporary = getObject(_(temporary).parent);
		}
		if (sibling === null) {
			return null;
		}
		node = sibling;
		result = filterNode(walkSlots, node);
		if (result === FILTER_ACCEPT) {
			walkSlots.current = node;
			return node;
		}
	}
}

function walkPrevious(walk: TreeWalker): Node | null {
	const walkSlots = _(walk);
	let node = walkSlots.current;
	while (node !== walkSlots.root) {
		let sibling = getObject(_(node).previous);
		while (sibling !== null) {
			node = sibling;
			let result = filterNode(walkSlots, node);
			for (;;) {
				if (result === FILTER_REJECT) {
					break;
				}
				const child = getObject(_(node).lastChild);
				if (child === null) {
					break;
				}
				node = child;
				result = filterNode(walkSlots, node);
			}
			if (result === FILTER_ACCEPT) {
				walkSlots.current = node;
				return node;
			}
			sibling = getObject(_(node).previous);
		}
		const parent = getObject(_(node).parent);
		if (parent === null) {
			return null;
		}
		node = parent;
		if (filterNode(walkSlots, node) === FILTER_ACCEPT) {
			walkSlots.current = node;
			return node;
		}
	}
	return null;
}
