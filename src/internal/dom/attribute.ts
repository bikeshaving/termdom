import {defineDefaults} from "../defaults.ts";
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
	declare readonly localName: string;
	declare value: string;

	constructor(
		namespace: string | null,
		prefix: string | null,
		localName: string,
		value: string,
	) {
		this.localName = localName;
		this.value = value;
		if (namespace !== null || prefix !== null) {
			// Assigned one by one, they would reserve room in every attribute.
			Object.assign(this, {namespace, prefix});
		}
	}

	get qualifiedName(): string {
		return this.prefix === null
			? this.localName
			: `${this.prefix}:${this.localName}`;
	}
}

defineDefaults(Attribute, {namespace: null, prefix: null, node: null});
