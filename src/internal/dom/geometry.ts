/**
 * The geometry interfaces: DOMRectReadOnly, DOMRect and DOMRectList.
 */
import {_, declareSealedRoot, type internals} from "../slots.ts";
import {seal} from "../webidl.ts";
import {isInternalConstruction, toUnsignedLong} from "./conversions.ts";

interface DOMRectReadOnlySlots {
	rectValues: {x: number; y: number; width: number; height: number};
}

export interface DOMRectReadOnly {
	readonly [internals]: DOMRectReadOnlySlots;
}

// A negative width or height puts left to the right of right, so the
// edges take the minimum and maximum rather than assuming an order.
export class DOMRectReadOnly {
	constructor(x = 0, y = 0, width = 0, height = 0) {
		seal(this, new.target, DOMRectReadOnly);
		_(this).rectValues = {
			x: Number(x) || 0,
			y: Number(y) || 0,
			width: Number(width) || 0,
			height: Number(height) || 0,
		};
	}

	get x(): number {
		return _(this).rectValues.x;
	}

	get y(): number {
		return _(this).rectValues.y;
	}

	get width(): number {
		return _(this).rectValues.width;
	}

	get height(): number {
		return _(this).rectValues.height;
	}

	get top(): number {
		const {y, height} = _(this).rectValues;
		return Math.min(y, y + height);
	}

	get right(): number {
		const {x, width} = _(this).rectValues;
		return Math.max(x, x + width);
	}

	get bottom(): number {
		const {y, height} = _(this).rectValues;
		return Math.max(y, y + height);
	}

	get left(): number {
		const {x, width} = _(this).rectValues;
		return Math.min(x, x + width);
	}

	static fromRect(other: DOMRectInit = {}): DOMRectReadOnly {
		return new DOMRectReadOnly(other.x, other.y, other.width, other.height);
	}

	toJSON(): any {
		return {
			x: this.x,
			y: this.y,
			width: this.width,
			height: this.height,
			top: this.top,
			right: this.right,
			bottom: this.bottom,
			left: this.left,
		};
	}
}

declareSealedRoot(DOMRectReadOnly);

export class DOMRect extends DOMRectReadOnly {
	override get x(): number {
		return _(this).rectValues.x;
	}

	override set x(value: number) {
		_(this).rectValues.x = Number(value) || 0;
	}

	override get y(): number {
		return _(this).rectValues.y;
	}

	override set y(value: number) {
		_(this).rectValues.y = Number(value) || 0;
	}

	override get width(): number {
		return _(this).rectValues.width;
	}

	override set width(value: number) {
		_(this).rectValues.width = Number(value) || 0;
	}

	override get height(): number {
		return _(this).rectValues.height;
	}

	override set height(value: number) {
		_(this).rectValues.height = Number(value) || 0;
	}

	static override fromRect(other: DOMRectInit = {}): DOMRect {
		return new DOMRect(other.x, other.y, other.width, other.height);
	}
}

export interface DOMRectListSlots {
	rects: readonly globalThis.DOMRect[];
}

export interface DOMRectList {
	readonly [internals]: DOMRectListSlots;
}

export class DOMRectList implements globalThis.DOMRectList {
	[index: number]: globalThis.DOMRect;
	declare [Symbol.iterator]: () => ArrayIterator<globalThis.DOMRect>;

	constructor(rects: readonly globalThis.DOMRect[]) {
		seal(this, new.target, DOMRectList);
		if (!isInternalConstruction()) {
			throw new TypeError("Illegal constructor");
		}
		_(this).rects = [...rects];
		for (let i = 0; i < rects.length; i++) {
			Object.defineProperty(this, i, {
				value: rects[i],
				enumerable: true,
				configurable: true,
			});
		}
	}

	get length(): number {
		return _(this).rects.length;
	}

	item(index: number): globalThis.DOMRect | null {
		return _(this).rects[toUnsignedLong(index)] ?? null;
	}
}

declareSealedRoot(DOMRectList);

Object.defineProperties(DOMRectList.prototype, {
	[Symbol.toStringTag]: {value: "DOMRectList", configurable: true},
	// An interface with an indexed getter and a length iterates its
	// indices, with Array.prototype's own iterator, as Web IDL says.
	[Symbol.iterator]: {
		value: Array.prototype.values,
		writable: true,
		configurable: true,
	},
});
