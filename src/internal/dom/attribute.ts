import type {Attr} from "../dom.ts";

/**
 * An attribute as its element keeps it. A page sees it as an Attr, which is
 * made when the page first asks for it and reads and writes these fields.
 */
export class Attribute {
	readonly namespace: string | null;
	readonly prefix: string | null;
	readonly localName: string;
	value: string;
	node: Attr | null;

	constructor(
		namespace: string | null,
		prefix: string | null,
		localName: string,
		value: string,
	) {
		this.namespace = namespace;
		this.prefix = prefix;
		this.localName = localName;
		this.value = value;
		this.node = null;
	}

	get qualifiedName(): string {
		return this.prefix === null
			? this.localName
			: `${this.prefix}:${this.localName}`;
	}
}
