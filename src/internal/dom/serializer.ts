/**
 * The HTML fragment serialization algorithm.
 */
import type {
	Attr,
	CharacterData,
	DocumentType,
	Element,
	HTMLTemplateElement,
	Node,
	ProcessingInstruction,
	ShadowRoot,
} from "../dom.ts";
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
	"noscript",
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

function getAttributeSerializedName(attribute: Attr): string {
	const attributeSlots = _(attribute);
	const namespace = attributeSlots.extra.namespace;
	if (namespace === null) {
		return attributeSlots.extra.localName;
	}
	if (namespace === XML_NAMESPACE) {
		return `xml:${attributeSlots.extra.localName}`;
	}
	if (namespace === XMLNS_NAMESPACE) {
		return attributeSlots.extra.localName === "xmlns"
			? "xmlns"
			: `xmlns:${attributeSlots.extra.localName}`;
	}
	if (namespace === XLINK_NAMESPACE) {
		return `xlink:${attributeSlots.extra.localName}`;
	}
	return attributeSlots._qualifiedName;
}

// A shadow root is written out as the template the parser reads back,
// but only where the caller asked for it. getHTML's options say whether
// a serializable root counts and name the closed roots to include.
// innerHTML asks for none, so shadow trees are invisible to it.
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
					: _(element)._qualifiedName;
			let html = `<${tagName}`;
			for (const attribute of _(element).attributeList) {
				html += ` ${getAttributeSerializedName(getObject(attribute))}="${escapeAttribute(attribute.extra.value)}"`;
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
			if (
				parent !== null &&
				getNodeType(parent) === ELEMENT_NODE &&
				_((parent as Element)).namespace === HTML_NAMESPACE &&
				RAW_TEXT_PARENTS.has(_((parent as Element)).localName)
			) {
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
