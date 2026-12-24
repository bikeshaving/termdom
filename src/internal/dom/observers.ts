/**
 * ResizeObserver and IntersectionObserver.
 */
import * as CSSValues from "../cssvalues.ts";
import type {
	AnyObserver,
	Document,
	Node,
	ObserverSlots,
	ObserverState,
} from "../dom.ts";
import type {Layout} from "../layout.ts";
import {
	_,
	declareSealedRoot,
	getOwner,
	type internals,
	type Slots,
	type Step,
} from "../slots.ts";
import {ELEMENT_NODE, getAttachedDocument, getNodeType} from "../tree.ts";
import {
	getCellSize,
	getDevicePixelRatio,
	pxFromCells,
	UNIT_CELL,
} from "../units.ts";
import {seal} from "../webidl.ts";
import {constructInternal, isInternalConstruction} from "./conversions.ts";
import {domError} from "./errors.ts";
import {DOMRect, DOMRectReadOnly} from "./geometry.ts";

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

// The content box's size, plus the offset of its top-left corner INSIDE
// the border box. Deliberately not a rect. `top` and `left` are
// distances from the border edge, not positions in the document, and
// calling it a DOMRect would invite exactly the arithmetic (comparing it
// against a border box, intersecting it with the viewport) that its
// coordinates cannot support. ResizeObserver reports these four numbers
// as contentRect, which is where the confusion comes from.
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
	// Observations are gathered in a frame, and nothing else may be about
	// to draw one.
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

// Its fields are the platform's FrozenArrays and read-only rect.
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
	_measure: Step<ResizeObserver["_measure"]>;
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

	_measure(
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
	}
}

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

// IntersectionObserver's "parse a margin": one to four absolute lengths
// or percentages, a length in pixels, and the four sides written out as
// the getter serializes them. Anything else is a SyntaxError.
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
	_measure: Step<IntersectionObserver["_measure"]>;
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

	_measure(
		this: Slots<IntersectionObserver>,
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
		// against the viewport, otherwise has every row intersecting.
		const clip = layout.getClipWithin(
			target,
			root && getNodeType(root) === ELEMENT_NODE
				? (root as globalThis.Element)
				: null,
		);
		let seen: globalThis.DOMRect | null = box;
		if (clip !== null) {
			const left = Math.max(boxCells.x, clip.left);
			const top = Math.max(boxCells.y, clip.top);
			const right = Math.min(boxCells.x + boxCells.width, clip.right);
			const bottom = Math.min(boxCells.y + boxCells.height, clip.bottom);
			seen = right < left || bottom < top
				? null
				: toPixelRect(
					target,
					new DOMRect(left, top, right - left, bottom - top),
				);
		}
		const met = seen === null ? null : getIntersectionRatio(seen, rootBounds);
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
	}
}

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

// This is what the spec actually watches. An observation fires when
// this CHANGES, so a target scrolling through `[0, 0.5, 1]` reports at
// each step, not once when it starts to intersect. For a target that
// touches its root: one that only shares an edge has a ratio of zero,
// which reaches a zero threshold.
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
