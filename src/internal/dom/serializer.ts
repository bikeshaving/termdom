/**
 * The HTML fragment serialization algorithm.
 */
import type {
	CharacterData,
	DocumentType,
	Element,
	HTMLTemplateElement,
	Node,
	ProcessingInstruction,
	ShadowRoot,
} from "../dom.ts";
import {isScriptedDocument} from "../hints.ts";
import {_, getObject} from "../slots.ts";
import {
	CDATA_SECTION_NODE,
	COMMENT_NODE,
	DOCUMENT_TYPE_NODE,
	ELEMENT_NODE,
	getNodeType,
	HTML_NAMESPACE,
	MATHML_NAMESPACE,
	PROCESSING_INSTRUCTION_NODE,
	SVG_NAMESPACE,
	TEXT_NODE,
	XLINK_NAMESPACE,
	XML_NAMESPACE,
	XMLNS_NAMESPACE,
} from "../tree.ts";
import type {Attribute} from "./attribute.ts";

const VOID_ELEMENTS = new Set([
	"area",
	"base",
	"basefont",
	"bgsound",
	"br",
	"col",
	"embed",
	"frame",
	"hr",
	"img",
	"input",
	"keygen",
	"link",
	"meta",
	"param",
	"source",
	"track",
	"wbr",
]);

const NEWLINE_EATING_ELEMENTS = new Set(["pre", "textarea", "listing"]);

const RAW_TEXT_PARENTS = new Set([
	"style",
	"script",
	"xmp",
	"iframe",
	"noembed",
	"noframes",
	"plaintext",
]);

function escapeText(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/\u00a0/g, "&nbsp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/\u00a0/g, "&nbsp;")
		.replace(/"/g, "&quot;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

function getAttributeSerializedName(attribute: Attribute): string {
	const namespace = attribute.namespace;
	if (namespace === null) {
		return attribute.localName;
	}
	if (namespace === XML_NAMESPACE) {
		return `xml:${attribute.localName}`;
	}
	if (namespace === XMLNS_NAMESPACE) {
		return attribute.localName === "xmlns"
			? "xmlns"
			: `xmlns:${attribute.localName}`;
	}
	if (namespace === XLINK_NAMESPACE) {
		return `xlink:${attribute.localName}`;
	}
	return attribute.qualifiedName;
}

// Serializes a node's children. A shadow root is written as a declarative
// `<template>` only if the caller requested it: getHTML's options can include
// all serializable roots, or list specific ones. innerHTML requests none, so
// it never shows shadow trees.
export function serializeFragment(
	node: Node,
	serializableShadowRoots: boolean,
	shadowRoots: ShadowRoot[] = [],
): string {
	let children = node;
	if (
		getNodeType(node) === ELEMENT_NODE &&
		_((node as Element)).namespace === HTML_NAMESPACE &&
		_((node as Element)).localName === "template"
	) {
		const content = _((node as HTMLTemplateElement)).extra.templateContent;
		if (content != null) {
			children = content;
		}
	}
	let html = "";
	if (getNodeType(node) === ELEMENT_NODE) {
		const shadow = _((node as Element)).shadowRoot;
		if (
			shadow !== null &&
			((serializableShadowRoots && _(shadow).extra.serializable) ||
				shadowRoots.includes(shadow))
		) {
			html += serializeShadowRoot(shadow, serializableShadowRoots, shadowRoots);
		}
	}
	for (
		let childSlots = _(children).firstChild;
		childSlots !== null;
		childSlots = childSlots.next
	) {
		const child = getObject(childSlots);
		html += serializeNode(child, serializableShadowRoots, shadowRoots);
	}
	return html;
}

function serializeShadowRoot(
	shadow: ShadowRoot,
	serializableShadowRoots: boolean,
	shadowRoots: ShadowRoot[],
): string {
	const shadowSlots = _(shadow);
	let html = `<template shadowrootmode="${shadowSlots.extra.shadowMode}"`;
	if (shadowSlots.extra.delegatesFocus) {
		html += ' shadowrootdelegatesfocus=""';
	}
	if (shadowSlots.extra.serializable) {
		html += ' shadowrootserializable=""';
	}
	if (shadowSlots.extra.slotAssignment === "manual") {
		html += ' shadowrootslotassignment="manual"';
	}
	if (shadowSlots.extra.clonable) {
		html += ' shadowrootclonable=""';
	}
	html += ">";
	html += serializeFragment(shadow, serializableShadowRoots, shadowRoots);
	html += "</template>";
	return html;
}

// A <noscript> parses as raw text only in a document with scripting, so
// anywhere else its text has to be escaped.
function holdsRawText(node: Node): boolean {
	if (
		getNodeType(node) !== ELEMENT_NODE ||
		_((node as Element)).namespace !== HTML_NAMESPACE
	) {
		return false;
	}
	const {localName, document} = _((node as Element));
	return RAW_TEXT_PARENTS.has(localName) ||
		(localName === "noscript" &&
			isScriptedDocument(document as unknown as globalThis.Document));
}

export function serializeNode(
	node: Node,
	serializableShadowRoots: boolean,
	shadowRoots: ShadowRoot[],
): string {
	const nodeSlots = _(node);
	switch (getNodeType(node)) {
		case ELEMENT_NODE: {
			const element = node as Element;
			const namespace = _(element).namespace;
			const tagName =
				namespace === HTML_NAMESPACE ||
				namespace === MATHML_NAMESPACE ||
				namespace === SVG_NAMESPACE
					? _(element).localName
					: _(element).qualifiedName;
			let html = `<${tagName}`;
			for (const attribute of _(element).attributeList) {
				html += ` ${getAttributeSerializedName(attribute)}="${escapeAttribute(attribute.value)}"`;
			}
			html += ">";
			if (namespace === HTML_NAMESPACE && VOID_ELEMENTS.has(tagName)) {
				return html;
			}
			// The parser drops a newline that opens a pre, textarea or listing,
			// so serializing one writes a second newline for the parser to eat,
			// and the first survives the round trip.
			if (
				namespace === HTML_NAMESPACE && NEWLINE_EATING_ELEMENTS.has(tagName)
			) {
				const first = getObject(_(element).firstChild);
				if (
					first !== null &&
					getNodeType(first) === TEXT_NODE &&
					_((first as CharacterData)).data.startsWith("\n")
				) {
					html += "\n";
				}
			}
			html += serializeFragment(element, serializableShadowRoots, shadowRoots);
			html += `</${tagName}>`;
			return html;
		}
		case TEXT_NODE: {
			const parent = getObject(nodeSlots.parent);
			if (parent !== null && holdsRawText(parent)) {
				return _((node as CharacterData)).data;
			}
			return escapeText(_((node as CharacterData)).data);
		}
		case CDATA_SECTION_NODE:
			return `<![CDATA[${_((node as CharacterData)).data}]]>`;
		case COMMENT_NODE:
			return `<!--${_((node as CharacterData)).data}-->`;
		case PROCESSING_INSTRUCTION_NODE:
			return `<?${_((node as ProcessingInstruction)).extra.target} ${
				_((node as CharacterData)).data
			}>`;
		case DOCUMENT_TYPE_NODE:
			return `<!DOCTYPE ${_((node as DocumentType)).extra.name}>`;
		default: {
			let html = "";
			for (
				let childSlots = nodeSlots.firstChild;
				childSlots !== null;
				childSlots = childSlots.next
			) {
				const child = getObject(childSlots);
				html += serializeNode(child, serializableShadowRoots, shadowRoots);
			}
			return html;
		}
	}
}
