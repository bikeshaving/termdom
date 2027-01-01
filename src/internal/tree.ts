/**
 * Reads the node tree straight from slots: node types, namespaces, links
 * between nodes and an element's attributes. Nothing here creates or changes
 * nodes, so any module can import this without importing the DOM.
 */
import type {
	CharacterData,
	Document,
	Element,
	HTMLInputElement,
	HTMLTextAreaElement,
	Node,
	ShadowRoot,
} from "./dom.ts";
import type {Attribute} from "./dom/attribute.ts";
import {getInputValueMode} from "./dom/inputvalues.ts";
import type {Exchange} from "./exchange.ts";
import {
	_,
	_maybe,
	getObject,
	getSlots,
	isSealed,
	rememberObject,
	type Slots,
} from "./slots.ts";
import {
	type ClusterWidths,
	getParagraphDirection,
	TABLE_WIDTHS,
	toASCIILowercase,
} from "./text.ts";
import type {CellSizeSetting, PixelRatioSetting} from "./units.ts";
import {getActiveRealm} from "./webidl.ts";

export const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
export const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
export const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
export const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
export const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/";

export const ELEMENT_NODE = 1;
export const ATTRIBUTE_NODE = 2;
export const TEXT_NODE = 3;
export const CDATA_SECTION_NODE = 4;
export const ENTITY_REFERENCE_NODE = 5;
export const ENTITY_NODE = 6;
export const PROCESSING_INSTRUCTION_NODE = 7;
export const COMMENT_NODE = 8;
export const DOCUMENT_NODE = 9;
export const DOCUMENT_TYPE_NODE = 10;
export const DOCUMENT_FRAGMENT_NODE = 11;
export const NOTATION_NODE = 12;

export function getRoot(node: Node): Node;
export function getRoot(node: globalThis.Node): globalThis.Node;
export function getRoot(node: Node | globalThis.Node): globalThis.Node {
	return _(node as Node).treeRoot as unknown as globalThis.Node;
}

export function isInclusiveAncestor(ancestor: Node, node: Node): boolean {
	const slots = _(ancestor);
	for (let at: Slots<Node> | null = _(node); at !== null; at = at.parent) {
		if (at === slots) {
			return true;
		}
	}
	return false;
}

/** Whether `value` is a node. */
export function isNode(value: unknown): value is Node {
	return (
		typeof value === "object" &&
		value !== null &&
		isSealed(value) &&
		_(value as Node).nodeType !== undefined
	);
}

/**
 * Whether `value` is a shadow root. Template contents also have a host, but
 * no shadowMode.
 */
export function isShadowRoot(value: unknown): value is ShadowRoot {
	return (isNode(value) && isShadowRootSlots(_(value)));
}

export function isShadowRootSlots(
	slots: Slots<Node>,
): slots is Slots<ShadowRoot> {
	return slots.nodeType === DOCUMENT_FRAGMENT_NODE &&
		(slots as Slots<ShadowRoot>).extra.shadowMode !== undefined;
}

export function isShadowIncludingInclusiveAncestor(
	ancestor: Node,
	node: Node,
): boolean {
	if (isInclusiveAncestor(ancestor, node)) {
		return true;
	}
	const root = getRoot(node);
	if (isShadowRoot(root)) {
		return isShadowIncludingInclusiveAncestor(
			ancestor,
			_((root as ShadowRoot)).extra.host as Element,
		);
	}
	return false;
}

export function isSlottable(node: Node): boolean {
	return getNodeType(node) === ELEMENT_NODE || getNodeType(node) === TEXT_NODE;
}

/** The next node in tree order, or null once the walk leaves the root. */
export function nextInTree(node: Node, root: Node): Node | null {
	const {firstChild} = getSlots(node);
	return firstChild === null
		? nextAfterTree(node, root)
		: rememberObject(firstChild);
}

/** The next node in tree order that isn't inside the node. */
export function nextAfterTree(node: Node, root: Node): Node | null {
	// Compares against the root instead of looking up its slots, so a walk that
	// calls this for every node keeps the current node in the lookup cache.
	let current: Slots<Node> | null = getSlots(node);
	while (current !== null && getObject(current) !== root) {
		if (current.next !== null) {
			return rememberObject(current.next);
		}
		current = current.parent;
	}
	return null;
}

export function nextSlotsInTree(
	node: Slots<Node>,
	root: Slots<Node>,
): Slots<Node> | null {
	if (node.firstChild !== null) {
		return node.firstChild;
	}
	let current: Slots<Node> | null = node;
	while (current !== null && current !== root) {
		if (current.next !== null) {
			return current.next;
		}
		current = current.parent;
	}
	return null;
}

export function getParentNode(node: Node): Node | null {
	return getObject(_(node).parent);
}

export function getParentElement(node: Node): Element | null;
export function getParentElement(
	node: globalThis.Node,
): globalThis.Element | null;
export function getParentElement(
	node: Node | globalThis.Node,
): globalThis.Element | null {
	const {parent} = _(node as Node);
	return parent !== null && parent.nodeType === ELEMENT_NODE
		? rememberObject(parent) as unknown as globalThis.Element
		: null;
}

/** The node's parent, or a shadow root's host. */
export function getParentOrHost(node: globalThis.Node): globalThis.Node | null {
	const slots = _(node as Node);
	return (slots.parent !== null
		? rememberObject(slots.parent)
		: isShadowRootSlots(slots) ? slots.extra.host : null) as globalThis.Node |
			null;
}

export function getFirstChildNode(node: Node): Node | null {
	return getObject(_(node).firstChild);
}

export function getNextSiblingNode(node: Node): Node | null {
	return getObject(_(node).next);
}

export function getPreviousSiblingNode(node: Node): Node | null {
	return getObject(_(node).previous);
}

export function getElementChildren(parent: Node): Element[] {
	const elements: Element[] = [];
	for (let nodeSlots = _(parent).firstChild;
		nodeSlots !== null;
		nodeSlots = nodeSlots.next) {
		const node = getObject(nodeSlots);
		if (getNodeType(node) === ELEMENT_NODE) {
			elements.push(node as Element);
		}
	}
	return elements;
}

/**
 * Returns an element's attributes, for engine code. Reading
 * `attributes` would create a live NamedNodeMap.
 */
export function getAttributeList(
	element: globalThis.Element,
): readonly Attribute[] {
	return _(element as Element).attributeList;
}

export function getAttributeByName(
	element: Element,
	qualifiedName: string,
): Attribute | null {
	let name = qualifiedName;
	const elementSlots = _(element);
	if (
		elementSlots.namespace === HTML_NAMESPACE &&
		isHTMLDocument(elementSlots.document)
	) {
		name = toASCIILowercase(name);
	}
	// An indexed loop, because every attribute read in the engine goes through
	// here.
	const attributes = elementSlots.attributeList;
	for (let index = 0; index < attributes.length; index++) {
		if (attributes[index].qualifiedName === name) {
			return attributes[index];
		}
	}
	return null;
}

export function isHTMLDocument(document: Document): boolean {
	return _(document).extra.type === "html";
}

export function isElement(node: Node): node is Element {
	return _(node).nodeType === ELEMENT_NODE;
}

/** The node's nodeType, read without going through the page's binding. */
export function getNodeType(node: globalThis.Node): number {
	return _(node as Node).nodeType;
}

/** The node's ownerDocument, read without going through its binding. */
export function getOwnerDocument(node: globalThis.Node): Document | null {
	const document = _(node as Node).document;
	return document === (node as unknown) ? null : document;
}

/** The document's window, read without going through its binding. */
export function getDefaultView(
	document: globalThis.Document,
): (globalThis.Window & typeof globalThis) | null {
	return _(document as unknown as Document).extra.defaultView as
		(globalThis.Window & typeof globalThis) | null;
}

/** A Text or comment node's data, read without going through its binding. */
export function getCharacterData(node: globalThis.CharacterData): string {
	return _(node as unknown as CharacterData).data;
}

/** The element's localName, read without going through its binding. */
export function getLocalName(element: globalThis.Element): string {
	return _(element as Element).localName;
}

/** Node's contains, for the engine's own calls. */
export function nodeContains(
	node: globalThis.Node,
	other: globalThis.Node | null | undefined,
): boolean {
	return other != null &&
		isInclusiveAncestor(node as unknown as Node, other as unknown as Node);
}

// Returns the attribute with the local name and no namespace. An element's
// own behavior only reads these: a namespaced `style` or `open` doesn't
// affect its style or state.
function getOwnAttribute(
	element: Element,
	localName: string,
): Attribute | null {
	let name = localName;
	const elementSlots = _(element);
	if (
		elementSlots.namespace === HTML_NAMESPACE &&
		isHTMLDocument(elementSlots.document)
	) {
		name = toASCIILowercase(name);
	}
	const attributes = elementSlots.attributeList;
	for (let index = 0; index < attributes.length; index++) {
		const attribute = attributes[index];
		if (attribute.localName === name && attribute.namespace === null) {
			return attributes[index];
		}
	}
	return null;
}

/** The element's attribute's value, read without going through its binding. */
export function getAttributeValue(
	element: globalThis.Element,
	localName: string,
): string | null {
	const attribute = getOwnAttribute(element as Element, localName);
	return attribute === null ? null : attribute.value;
}

/** Whether the element has the attribute, without going through its binding. */
export function hasAttributeByName(
	element: globalThis.Element,
	localName: string,
): boolean {
	return getOwnAttribute(element as Element, localName) !== null;
}

/**
 * Returns the localName of an HTML element, or null for any other element.
 * Engine code uses this instead of tagName, because tagName is lowercase in
 * an XML document and a foreign element can have the same name.
 */
export function getHTMLLocalName(element: globalThis.Element): string | null {
	const slots = _(element as Element);
	return slots.namespace === HTML_NAMESPACE ? slots.localName : null;
}

/** The element's namespaceURI, read without going through its binding. */
export function getNamespace(element: globalThis.Element): string | null {
	return _(element as Element).namespace;
}

export function isMathRoot(node: globalThis.Node): boolean {
	return (
		getNodeType(node) === node.ELEMENT_NODE &&
		getNamespace((node as globalThis.Element)) === MATHML_NAMESPACE &&
		getLocalName((node as globalThis.Element)) === "math"
	);
}

/**
 * Returns the exchange with the terminal the document is attached to, or null
 * if it isn't attached.
 */
export function getDocumentExchange(
	document: globalThis.Document | null,
): Exchange | null {
	if (document === null) {
		return null;
	}
	const attached = getAttachedDocument(document as unknown as Document);
	return attached === undefined ? null : _(attached).extra.exchange;
}

// A document attached to a terminal, which can render.
export type AttachedDocument = Document;

export function getAttachedDocument(
	node: globalThis.Node,
): AttachedDocument | undefined {
	const document = _(node as Node).document;
	return _(document).extra.exchange !== undefined
		? (document as AttachedDocument)
		: undefined;
}

// The last document attached to a window, or one created for a constructor
// called before that.
let ambientDocument: Document | null = null;

export function setAmbientDocument(document: Document): void {
	ambientDocument = document;
}

/**
 * The document for nodes made with `new`: the active realm's, or the ambient
 * one.
 */
export function getAmbientDocument(): Document | null {
	return (getActiveRealm()?.document as Document | null | undefined) ??
		ambientDocument;
}

/** The cellSize option of the TermDOM drawing the node's document. */
export function getCellSizeSetting(
	node: globalThis.Node,
): CellSizeSetting | undefined {
	return _maybe(getAttachedDocument(node))?.extra.cellSize;
}

/** How wide the terminal showing the node's document draws text. */
export function getClusterWidths(node: globalThis.Node): ClusterWidths {
	return _maybe(getAttachedDocument(node))?.extra.layout.clusterWidths ??
		TABLE_WIDTHS;
}

/** The devicePixelRatio option of the TermDOM drawing the node's document. */
export function getPixelRatioSetting(
	node: globalThis.Node,
): PixelRatioSetting | undefined {
	return _maybe(getAttachedDocument(node))?.extra.devicePixelRatio;
}

/**
 * The pixel ratio of the framebuffer drawing the node's document,
 * or null for a document no TermDOM draws.
 */
export function getGuessedPixelRatio(node: globalThis.Node): number | null {
	return _maybe(getAttachedDocument(node))?.extra.framebuffer
		.devicePixelRatio ?? null;
}

/**
 * One cell in the terminal's pixels, as the framebuffer drawing the
 * node's document has it, or null for a document no TermDOM draws.
 */
export function getCellPixels(
	node: globalThis.Node,
): Readonly<{width: number; height: number}> | null {
	return _maybe(getAttachedDocument(node))?.extra.framebuffer.cellPixels ??
		null;
}

// The inputs whose direction `dir=auto` reads from their value.
const AUTO_INPUT_TYPES = new Set([
	"button",
	"email",
	"hidden",
	"password",
	"reset",
	"search",
	"submit",
	"tel",
	"text",
	"url",
]);

// Elements whose text is skipped when resolving `dir=auto` on an ancestor.
const OPAQUE_TO_AUTO = new Set(["bdi", "script", "style", "textarea"]);

// Returns an element's directionality, per HTML: its own `dir`, the first
// strong character under a `dir=auto`, or the direction inherited from the
// parent, or from the host for the top of a shadow tree. The
// first-strong scan follows the bidirectional algorithm's paragraph rule, so
// spaces, digits and punctuation before the first letter are ignored.
export function getDirectionality(element: globalThis.Element): "ltr" | "rtl" {
	for (
		let node: globalThis.Node | null = element;
		node !== null;
		node = getParentOrHost(node)
	) {
		const stated = getDeclaredDirection(node as globalThis.Element);
		if (stated === "ltr" || stated === "rtl") {
			return stated;
		}
		if (stated === "auto") {
			return getAutoDirection(node as Element);
		}
	}
	return "ltr";
}

/**
 * Returns the direction `dir` gives an element, or the default of a `bdi`
 * or a telephone input.
 */
export function getDeclaredDirection(
	element: globalThis.Element,
): "ltr" | "rtl" | "auto" | null {
	if (getNodeType(element as Element) !== ELEMENT_NODE) {
		return null;
	}
	if (getNamespace(element) !== HTML_NAMESPACE) {
		return null;
	}
	const value = toASCIILowercase(getAttributeValue(element, "dir") ?? "");
	if (value === "ltr" || value === "rtl" || value === "auto") {
		return value;
	}
	const name = getLocalName(element);
	if (name === "bdi") {
		return "auto";
	}
	return name === "input" && (element as HTMLInputElement).type === "tel"
		? "ltr"
		: null;
}

function getAutoDirection(element: Element): "ltr" | "rtl" {
	if (getNamespace(element) === HTML_NAMESPACE) {
		const name = getLocalName(element);
		if (name === "input") {
			const {type} = element as HTMLInputElement;
			if (!AUTO_INPUT_TYPES.has(type)) {
				return "ltr";
			}
			return getParagraphDirection(
				getInputValueMode(type) === "value"
					? _(element as HTMLInputElement).uaValue
					: getAttributeValue(element, "value") ?? "",
			);
		}
		if (name === "textarea") {
			return getParagraphDirection(_(element as HTMLTextAreaElement).uaValue);
		}
	}
	return getParagraphDirection(getTextUnder(element));
}

function getTextUnder(element: Element): string {
	let text = "";
	for (
		let child = getFirstChildNode(element);
		child !== null;
		child = getNextSiblingNode(child)
	) {
		if (
			getNodeType(child) === TEXT_NODE ||
			getNodeType(child) === CDATA_SECTION_NODE
		) {
			text += child.nodeValue ?? "";
			continue;
		}
		if (!isElement(child)) {
			continue;
		}
		// Skip children that declare their own direction or isolate their
		// content.
		if (
			OPAQUE_TO_AUTO.has(getLocalName(child)) ||
			getDeclaredDirection(child) !== null
		) {
			continue;
		}
		text += getTextUnder(child);
	}
	return text;
}

export function isHTMLElementNamed(node: Node, localName: string): boolean {
	return (
		getNodeType(node) === ELEMENT_NODE &&
		_((node as Element)).namespace === HTML_NAMESPACE &&
		_((node as Element)).localName === localName
	);
}
