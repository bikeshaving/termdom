import type {Attr} from "../dom.ts";

/**
 * An attribute as its element keeps it. A page sees it as an Attr, which is
 * made when the page first asks for it and reads and writes these fields.
 */
export class Attribute {
	// These three are null on the prototype. An attribute holds only the ones
	// it has, and few have any.
	declare readonly namespace: string | null;
	declare readonly prefix: string | null;
	declare node: Attr | null;
	readonly localName: string;
	value: string;

	constructor(
		namespace: string | null,
		prefix: string | null,
		localName: string,
		value: string,
	) {
		this.localName = localName;
		this.value = value;
		if (namespace !== null) {
			this.namespace = namespace;
		}
		if (prefix !== null) {
			this.prefix = prefix;
		}
	}

	get qualifiedName(): string {
		return this.prefix === null
			? this.localName
			: `${this.prefix}:${this.localName}`;
	}
}

Object.assign(Attribute.prototype, {namespace: null, prefix: null, node: null});
