/**
 * EventTarget, dispatch, abort signals and most event interfaces.
 */
import type {
	Document,
	DocumentFragment,
	Element,
	EventHandlerRecord,
	Node,
	Slottable,
	Window,
} from "../dom.ts";
import type {TerminalTransport} from "../exchange.ts";
import {defineFlags} from "../flags.ts";
import {
	_,
	declareSealedRoot,
	defineSteps,
	implementsInterface,
	type internals,
	isSealed,
} from "../slots.ts";
import {queueMicrotask, setTimeout} from "../timers.ts";
import {
	DOCUMENT_NODE,
	getAmbientDocument,
	getAttachedDocument,
	getNodeType,
	getOwnerDocument,
	getRoot,
	isNode,
	isShadowIncludingInclusiveAncestor,
	isShadowRoot,
	isSlottable,
} from "../tree.ts";
import {getFunctionRealm, seal} from "../webidl.ts";
import {
	callInRealm,
	constructInternal,
	isInternalConstruction,
	toDictionary,
	toDouble,
	toLong,
	toShort,
	toUnsignedLong,
	toUnsignedShort,
	toUSVString,
} from "./conversions.ts";
import type {DataTransfer} from "./datatransfer.ts";
import {domError} from "./errors.ts";

interface CustomEventInit<T = any> extends EventInit {
	detail?: T;
}

export const NONE = 0;
export const CAPTURING_PHASE = 1;
export const AT_TARGET = 2;
export const BUBBLING_PHASE = 3;

// The path of an event that isn't being dispatched. After a dispatch, its
// path items are cleared and reused by the next one.
export const NO_PATH: PathItem[] = Object.freeze([]) as unknown as PathItem[];

// The spec's internal slots and flags, in one object because dispatch reads
// and writes them for every target in the path.
class EventState {
	constructor(runtime: boolean) {
		this.flags = 0;
		this.target = null;
		this.relatedTarget = null;
		this.currentTarget = null;
		this.eventPhase = NONE;
		this.path = NO_PATH;
		this.runtime = runtime;
	}
}

interface EventState extends DispatchState {}

defineFlags(EventState.prototype, [
	"initialized",
	"dispatch",
	"stopPropagation",
	"stopImmediate",
	"canceled",
	"inPassiveListener",
	"trusted",
	"runtime",
]);

// One accessor shared by every event and installed as an own property on
// each. The interface declares isTrusted unforgeable, so it cannot live on
// the prototype or be redefined.
function isTrustedGetter(this: Event): boolean {
	return _(this).state.trusted;
}

const isTrustedProperty: PropertyDescriptor = {
	get: isTrustedGetter,
	enumerable: true,
	configurable: false,
};

export const RuntimeEvent = globalThis.Event;

function probeRuntimeEvent(
	Runtime: typeof globalThis.Event,
	writableTag: boolean,
): object | null {
	class Probe extends Runtime {}

	Object.defineProperty(Probe.prototype, Symbol.toStringTag, {
		value: "Probe",
		configurable: true,
		writable: writableTag,
	});
	try {
		return new Probe("probe");
	} catch (error) {
		if (error instanceof TypeError) {
			return null;
		}
		throw error;
	}
}

// Whether the runtime's Event constructor writes a toStringTag onto each
// event, as Deno's does. That fails if a subclass's prototype has a read-only
// toStringTag.
const runtimeTagsEvents =
	probeRuntimeEvent(RuntimeEvent, false) === null &&
	probeRuntimeEvent(RuntimeEvent, true) !== null;

// How this DOM's events relate to the runtime's Event class. "construct":
// events are built by the runtime's constructor, so its dispatchEvent accepts
// them. "untrusted": the same, but the runtime (Bun, for example) fixes
// isTrusted to false, so events fired by the engine skip its constructor.
// "chain": only the prototype chains to the runtime's.
type RuntimeEventSupport = "construct" | "untrusted" | "chain" | "none";

function getRuntimeEventSupport(
	Runtime: typeof globalThis.Event | undefined,
): RuntimeEventSupport {
	if (Runtime === undefined) {
		return "none";
	}
	const probe = probeRuntimeEvent(Runtime, runtimeTagsEvents);
	if (probe === null) {
		return "chain";
	}
	return Object.getOwnPropertyDescriptor(probe, "isTrusted")?.configurable ===
			false
		? "untrusted"
		: "construct";
}

const runtimeEventSupport = getRuntimeEventSupport(RuntimeEvent);
const constructsRuntimeEvents =
	runtimeEventSupport === "construct" || runtimeEventSupport === "untrusted";

function runtimeEventMember(name: string): PropertyDescriptor | undefined {
	return Object.getOwnPropertyDescriptor(RuntimeEvent.prototype, name);
}

const runtimeEventPhase = runtimeEventMember("eventPhase")?.get;
const runtimeTarget = runtimeEventMember("target")?.get;
const runtimeCurrentTarget = runtimeEventMember("currentTarget")?.get;
const runtimeDefaultPrevented = runtimeEventMember("defaultPrevented")?.get;
const runtimeCancelBubble = runtimeEventMember("cancelBubble")?.get;
const runtimeComposedPath = runtimeEventMember("composedPath")?.value as
	(() => EventTarget[]) | undefined;
const runtimeStopPropagation = runtimeEventMember("stopPropagation")?.value as
	(() => void) | undefined;
const runtimeStopImmediatePropagation = runtimeEventMember(
	"stopImmediatePropagation",
)?.value as (() => void) | undefined;
const runtimePreventDefault = runtimeEventMember("preventDefault")?.value as
	(() => void) | undefined;

const EventBase = (
	constructsRuntimeEvents ? RuntimeEvent : function EventBase(): void {}
) as unknown as new (type: string, init: globalThis.EventInit) => object;

if (!constructsRuntimeEvents) {
	EventBase.prototype = Object.create(RuntimeEvent.prototype) as object;
}

function inRuntimeDispatch(event: Event): boolean {
	const state = _(event).state;
	return (
		state.runtime && !state.dispatch && runtimeEventPhase!.call(event) !== NONE
	);
}

interface ConvertedEventInit {
	type: string;
	bubbles: boolean;
	cancelable: boolean;
	composed: boolean;
}

// Converts the constructor's arguments once. An accessor member of the
// dictionary is read exactly once, by this conversion.
function convertEventInit(
	argumentCount: number,
	type: string,
	eventInitDict: EventInit,
): ConvertedEventInit {
	if (argumentCount < 1) {
		throw new TypeError("Event constructor needs a type");
	}
	const name = String(type);
	const init = toDictionary<EventInit>(eventInitDict, "An event init");
	return {
		type: name,
		bubbles: Boolean(init.bubbles),
		cancelable: Boolean(init.cancelable),
		composed: Boolean(init.composed),
	};
}

function skipsRuntimeEvent(): boolean {
	return runtimeEventSupport === "untrusted" && isInternalConstruction();
}

const writableTagTypes = new WeakSet<object>();

function makeEventTagsWritable(type: object): void {
	if (writableTagTypes.has(type)) {
		return;
	}
	writableTagTypes.add(type);
	for (
		let prototype = (type as {prototype: object}).prototype;
		prototype !== RuntimeEvent.prototype;
		prototype = Object.getPrototypeOf(prototype) as object
	) {
		const tag = Object.getOwnPropertyDescriptor(prototype, Symbol.toStringTag);
		if (tag !== undefined && tag.writable === false) {
			Object.defineProperty(prototype, Symbol.toStringTag, {writable: true});
		}
	}
}

function prepareEventType(type: object): void {
	if (runtimeTagsEvents) {
		makeEventTagsWritable(type);
	}
}

function createSkippedEvent<T>(
	type: {prototype: object},
	init: ConvertedEventInit,
): T {
	const event = Object.create(type.prototype) as object;
	startEvent(event, type, init, false);
	return event as T;
}

function adoptEvent<T extends object>(
	event: T,
	type: object,
	init: ConvertedEventInit,
): T {
	if (!isSealed(event)) {
		startEvent(event, type, init, true);
	}
	return event;
}

function startEvent(
	event: object,
	type: object,
	init: ConvertedEventInit,
	runtime: boolean,
): void {
	if (runtime && runtimeTagsEvents) {
		(event as {[Symbol.toStringTag]: string})[Symbol.toStringTag] = (
			type as {prototype: {[Symbol.toStringTag]: string}}
		).prototype[Symbol.toStringTag];
	}
	seal(event, type as typeof Event, Event);
	const slots = _(event as Event);
	slots.state = new EventState(runtime);
	slots.type = init.type;
	slots.bubbles = init.bubbles;
	slots.cancelable = init.cancelable;
	slots.composed = init.composed;
	slots.timeStamp = performance.now();
	slots.isMouseEvent = false;
	slots.state.initialized = true;
	if (!runtime || runtimeEventSupport === "construct") {
		Object.defineProperty(event, "isTrusted", isTrustedProperty);
	}
}

// lib.dom's Event without the members that dispatch manages, which are typed
// against this DOM's EventTarget instead.
interface EventShape
	extends Omit<
		globalThis.Event,
		"target" |
		"srcElement" |
		"currentTarget" |
		"composedPath" |
		"stopPropagation" |
		"stopImmediatePropagation" |
		"preventDefault" |
		"initEvent"
	> {
	stopPropagation(): void;
	stopImmediatePropagation(): void;
	preventDefault(): void;
	initEvent(type: string, bubbles?: boolean, cancelable?: boolean): void;
}

export interface Event extends EventShape {
	readonly [internals]: EventSlots;
}

/** An event, plus the flags listeners set on it during dispatch. */
export class Event extends EventBase {
	static readonly NONE = NONE;
	static readonly CAPTURING_PHASE = CAPTURING_PHASE;
	static readonly AT_TARGET = AT_TARGET;
	static readonly BUBBLING_PHASE = BUBBLING_PHASE;
	constructor(type: string, eventInitDict: EventInit = {}) {
		const init = convertEventInit(arguments.length, type, eventInitDict);
		prepareEventType(new.target);
		if (skipsRuntimeEvent()) {
			return createSkippedEvent(new.target, init);
		}
		super(init.type, init);
		startEvent(this, new.target, init, constructsRuntimeEvents);
	}

	get type(): string {
		return _(this).type;
	}

	// The members managed by dispatch (the path and the flags listeners set)
	// are read from this DOM's state, or from the runtime's event while the
	// runtime is dispatching it.

	get target(): EventTarget | null {
		return inRuntimeDispatch(this)
			? runtimeTarget!.call(this) as EventTarget | null
			: _(this).state.target;
	}

	get srcElement(): EventTarget | null {
		return this.target;
	}

	get currentTarget(): EventTarget | null {
		return inRuntimeDispatch(this)
			? runtimeCurrentTarget!.call(this) as EventTarget | null
			: _(this).state.currentTarget;
	}

	get eventPhase(): number {
		return inRuntimeDispatch(this)
			? runtimeEventPhase!.call(this) as number
			: _(this).state.eventPhase;
	}

	get bubbles(): boolean {
		return _(this).bubbles;
	}

	get cancelable(): boolean {
		return _(this).cancelable;
	}

	get composed(): boolean {
		return _(this).composed;
	}

	get defaultPrevented(): boolean {
		const state = _(this).state;
		return (
			state.canceled ||
			(state.runtime && runtimeDefaultPrevented!.call(this) === true)
		);
	}

	get timeStamp(): number {
		return _(this).timeStamp;
	}

	get returnValue(): boolean {
		return !this.defaultPrevented;
	}

	set returnValue(value: boolean) {
		if (!value) {
			this.preventDefault();
		}
	}

	get cancelBubble(): boolean {
		const state = _(this).state;
		return (
			state.stopPropagation ||
			(state.runtime && runtimeCancelBubble!.call(this) === true)
		);
	}

	set cancelBubble(value: boolean) {
		if (value) {
			this.stopPropagation();
		}
	}

	composedPath(): EventTarget[] {
		return inRuntimeDispatch(this)
			? runtimeComposedPath!.call(this)
			: getComposedPath(_(this).state);
	}

	stopPropagation(): void {
		const state = _(this).state;
		state.stopPropagation = true;
		if (state.runtime && !state.dispatch) {
			runtimeStopPropagation!.call(this);
		}
	}

	stopImmediatePropagation(): void {
		const state = _(this).state;
		state.stopPropagation = true;
		state.stopImmediate = true;
		if (state.runtime && !state.dispatch) {
			runtimeStopImmediatePropagation!.call(this);
		}
	}

	preventDefault(): void {
		const state = _(this).state;
		if (inRuntimeDispatch(this)) {
			runtimePreventDefault!.call(this);
			return;
		}
		setCanceledFlag(this);
		if (state.runtime && !state.dispatch) {
			runtimePreventDefault!.call(this);
		}
	}

	initEvent(type: string, bubbles = false, cancelable = false): void {
		const slots = _(this);
		if (slots.state.dispatch) {
			return;
		}
		slots.type = String(type);
		slots.bubbles = Boolean(bubbles);
		slots.cancelable = Boolean(cancelable);
		slots.state.initialized = true;
		slots.state.stopPropagation = false;
		slots.state.stopImmediate = false;
		slots.state.canceled = false;
		slots.state.trusted = false;
		slots.state.target = null;
	}
}

declareSealedRoot(Event);

// Returns the class an Event subclass should extend. If the runtime builds
// this DOM's events, that's the runtime's class of the same name, so that
// instances are also instances of the runtime's class. Otherwise it's this
// DOM's Event.
function getEventBase(Runtime: object | undefined): typeof Event {
	const base = Runtime as typeof globalThis.Event | undefined;
	return constructsRuntimeEvents &&
			getRuntimeEventSupport(base) === runtimeEventSupport &&
			!keepsOwnFields(base!)
		? base as unknown as typeof Event
		: Event;
}

// Whether the runtime's class stores state in own properties of the event, as
// Deno's MessageEvent does for data and origin. Its constructor would then
// throw when writing over the accessors defined here. In browsers, only
// isTrusted is an own property.
function keepsOwnFields(base: typeof globalThis.Event): boolean {
	try {
		return Object.getOwnPropertyNames(new base("probe"))
			.some((name) => name !== "isTrusted");
	} catch (_err) {
		// A class that can't be constructed can't be used as a base either.
		return true;
	}
}

Object.defineProperties(Event.prototype, {
	NONE: {value: NONE, enumerable: true},
	CAPTURING_PHASE: {value: CAPTURING_PHASE, enumerable: true},
	AT_TARGET: {value: AT_TARGET, enumerable: true},
	BUBBLING_PHASE: {value: BUBBLING_PHASE, enumerable: true},
	[Symbol.toStringTag]: {value: "Event", configurable: true},
});

/**
 * An event is canceled only if it is cancelable and no passive listener is
 * running.
 */
export function setCanceledFlag(event: Event): void {
	const state = _(event).state;
	if (event.cancelable && !state.inPassiveListener) {
		state.canceled = true;
	}
}

// Walks outward from the current target. It stops crossing into a closed
// tree it did not start inside, and counts the closed roots and slots it
// passes.
function getComposedPath(state: DispatchState): EventTarget[] {
	const path = state.path;
	if (path.length === 0) {
		return [];
	}
	const currentTarget = state.currentTarget as EventTarget;
	const composed: EventTarget[] = [currentTarget];
	let currentTargetIndex = 0;
	let currentTargetHiddenSubtreeLevel = 0;
	for (let index = path.length - 1; index >= 0; index--) {
		if (path[index].rootOfClosedTree) {
			currentTargetHiddenSubtreeLevel++;
		}
		if (path[index].invocationTarget === currentTarget) {
			currentTargetIndex = index;
			break;
		}
		if (path[index].slotInClosedTree) {
			currentTargetHiddenSubtreeLevel--;
		}
	}
	let currentHiddenLevel = currentTargetHiddenSubtreeLevel;
	let maxHiddenLevel = currentTargetHiddenSubtreeLevel;
	for (let index = currentTargetIndex - 1; index >= 0; index--) {
		if (path[index].rootOfClosedTree) {
			currentHiddenLevel++;
		}
		if (currentHiddenLevel <= maxHiddenLevel) {
			composed.unshift(path[index].invocationTarget);
		}
		if (path[index].slotInClosedTree) {
			currentHiddenLevel--;
			if (currentHiddenLevel < maxHiddenLevel) {
				maxHiddenLevel = currentHiddenLevel;
			}
		}
	}
	currentHiddenLevel = currentTargetHiddenSubtreeLevel;
	maxHiddenLevel = currentTargetHiddenSubtreeLevel;
	for (let index = currentTargetIndex + 1; index < path.length; index++) {
		if (path[index].slotInClosedTree) {
			currentHiddenLevel++;
		}
		if (currentHiddenLevel <= maxHiddenLevel) {
			composed.push(path[index].invocationTarget);
		}
		if (path[index].rootOfClosedTree) {
			currentHiddenLevel--;
			if (currentHiddenLevel < maxHiddenLevel) {
				maxHiddenLevel = currentHiddenLevel;
			}
		}
	}
	return composed;
}

const CustomEventBase = getEventBase(
	(globalThis as {CustomEvent?: typeof globalThis.CustomEvent}).CustomEvent,
);

export interface CustomEventSlots<T = any> extends EventSlots {
	detail: T | null;
}

export interface CustomEvent<T = any> {
	readonly [internals]: CustomEventSlots<T>;
}

export class CustomEvent<T = any>
	extends CustomEventBase
	implements globalThis.CustomEvent<T> {
	constructor(type: string, eventInitDict: CustomEventInit<T> = {}) {
		const converted = convertEventInit(arguments.length, type, eventInitDict);
		prepareEventType(new.target);
		let event: this;
		if (skipsRuntimeEvent()) {
			event = createSkippedEvent(new.target, converted);
		} else {
			super(converted.type, converted);
			event = adoptEvent(this, new.target, converted);
		}
		const init = toDictionary<CustomEventInit<T>>(
			eventInitDict,
			"An event init",
		);
		_(event).detail = init.detail ?? null;
		return event;
	}

	// lib.dom types this as T even though it is null until an init sets it.
	// Every browser's types have the same problem.
	get detail(): T {
		return _(this).detail as T;
	}

	initCustomEvent(
		type: string,
		bubbles = false,
		cancelable = false,
		detail?: T,
	): void {
		const slots = _(this);
		if (slots.state.dispatch) {
			return;
		}
		this.initEvent(type, bubbles, cancelable);
		slots.detail = detail ?? null;
	}
}

// Service Workers' ExtendableEvent and FetchEvent. A TermDOM dispatches a
// fetch event at itself for each load a document requests.
export interface ExtendableEventSlots extends EventSlots {
	// Where waitUntil()'s promises go: the TermDOM that dispatched the
	// event. Null for an event a program made, which nothing waits on.
	extend: ((promise: Promise<unknown>) => void) | null;
	pending: number;
}

export interface ExtendableEvent {
	readonly [internals]: ExtendableEventSlots;
}

/** An event whose listeners can ask the TermDOM to wait for their work. */
export class ExtendableEvent extends Event {
	constructor(type: string, init?: EventInit) {
		super(type, init);
		const slots = _(this);
		slots.extend = null;
		slots.pending = 0;
	}

	/** Keeps the TermDOM's dispose() waiting until `promise` settles. */
	waitUntil(promise: PromiseLike<unknown>): void {
		const lifetime = Promise.resolve(promise);
		addLifetimePromise(this, lifetime);
		_(this).extend!(lifetime);
	}
}

// Service Workers section 4.4.1: an event is active while it is being
// dispatched, or while a promise passed to it is pending.
function addLifetimePromise(
	event: ExtendableEvent,
	promise: Promise<unknown>,
): void {
	const eventSlots = _(event);
	if (eventSlots.extend === null) {
		throw domError(
			"InvalidStateError",
			"Only an event TermDOM dispatches can be extended",
		);
	}
	if (event.eventPhase === Event.NONE && eventSlots.pending === 0) {
		throw domError("InvalidStateError", "The event is no longer active");
	}
	eventSlots.pending++;
	const settled = () => {
		queueMicrotask(() => eventSlots.pending--);
	};
	promise.then(settled, settled);
}

export interface CellChangeEventInit extends EventInit {
	width: number;
	height: number;
}

export interface CellChangeEventSlots extends EventSlots {
	width: number;
	height: number;
}

export interface CellChangeEvent {
	readonly [internals]: CellChangeEventSlots;
}

/**
 * Dispatched at the TermDOM when the measured size of the terminal's cell
 * changes. The size is of one cell in terminal pixels, as measureCell()
 * reports it. The usual cause is a font zoom. It also fires after attach(),
 * if the terminal's first answer differs from the size assumed until then.
 */
export class CellChangeEvent extends Event {
	constructor(type: string, init: CellChangeEventInit) {
		super(type, init);
		_(this).width = init.width;
		_(this).height = init.height;
	}

	get width(): number {
		return _(this).width;
	}

	get height(): number {
		return _(this).height;
	}
}

export interface HistoryChangeEventInit extends EventInit {
	url: string;
	state: unknown;
	replace: boolean;
}

export interface HistoryChangeEventSlots extends EventSlots {
	url: string;
	historyState: unknown;
	replace: boolean;
}

export interface HistoryChangeEvent {
	readonly [internals]: HistoryChangeEventSlots;
}

/**
 * Dispatched at the TermDOM when the page adds or replaces an entry in its
 * document's history: by pushState() or replaceState(), by following a
 * fragment link or setting location.hash, or by a navigation that a navigate
 * listener intercepted. A replace changes the current entry. Otherwise a new
 * entry is added after it, and any entries that were ahead are removed. The
 * state is the new value of history.state, and can be passed to traverse().
 * Going back or forward between entries doesn't fire this event.
 *
 * @deprecated Listen for currententrychange at window.navigation, whose
 * entries() are the document's history.
 */
export class HistoryChangeEvent extends Event {
	constructor(type: string, init: HistoryChangeEventInit) {
		super(type, init);
		const slots = _(this);
		slots.url = init.url;
		slots.historyState = init.state;
		slots.replace = init.replace;
	}

	get url(): string {
		return _(this).url;
	}

	get state(): unknown {
		return _(this).historyState;
	}

	get replace(): boolean {
		return _(this).replace;
	}
}

export interface HistoryTraverseEventInit extends EventInit {
	delta: number;
}

export interface HistoryTraverseEventSlots extends EventSlots {
	delta: number;
}

export interface HistoryTraverseEvent {
	readonly [internals]: HistoryTraverseEventSlots;
}

/**
 * Dispatched at the TermDOM, in a task after the call, when the page calls
 * history.back(), forward() or go() for an entry the document doesn't have.
 * The TermDOM moves between the document's own entries itself, so only the
 * embedder can handle this one, for example by going to another page. The
 * delta counts entries from the current one. A delta of 0 requests a reload,
 * and is only sent if no navigate listener intercepted or canceled it.
 *
 * @deprecated window.navigation keeps the document's entries, and its
 * navigate event announces each reload and traversal.
 */
export class HistoryTraverseEvent extends Event {
	constructor(type: string, init: HistoryTraverseEventInit) {
		super(type, init);
		_(this).delta = init.delta;
	}

	get delta(): number {
		return _(this).delta;
	}
}

export interface FetchEventInit extends EventInit {
	request: Request;
	preloadResponse?: Promise<unknown>;
	clientId?: string;
	resultingClientId?: string;
	replacesClientId?: string;
	handled?: Promise<undefined>;
}

export interface FetchEventSlots extends ExtendableEventSlots {
	request: Request;
	preloadResponse: Promise<unknown>;
	clientId: string;
	resultingClientId: string;
	replacesClientId: string;
	handled: Promise<undefined>;
	response: Promise<Response> | null;
}

export interface FetchEvent {
	readonly [internals]: FetchEventSlots;
}

/**
 * Dispatched at the TermDOM for each load the document's markup requests,
 * like a Service Worker's fetch event. A listener answers with respondWith(),
 * which stops the other listeners. Calling preventDefault() without answering
 * fails the load.
 */
export class FetchEvent extends ExtendableEvent {
	constructor(type: string, init: FetchEventInit) {
		super(type, init);
		const slots = _(this);
		slots.request = init.request;
		slots.preloadResponse = init.preloadResponse ?? Promise.resolve(undefined);
		slots.clientId = init.clientId ?? "";
		slots.resultingClientId = init.resultingClientId ?? "";
		slots.replacesClientId = init.replacesClientId ?? "";
		slots.handled = init.handled ?? new Promise<undefined>(() => {});
		slots.response = null;
	}

	get request(): Request {
		return _(this).request;
	}

	get preloadResponse(): Promise<unknown> {
		return _(this).preloadResponse;
	}

	get clientId(): string {
		return _(this).clientId;
	}

	get resultingClientId(): string {
		return _(this).resultingClientId;
	}

	get replacesClientId(): string {
		return _(this).replacesClientId;
	}

	// Settles once the load is answered: rejects with a NetworkError when
	// it fails.
	get handled(): Promise<undefined> {
		return _(this).handled;
	}

	/**
	 * Answers the request. Must be called while the event is being dispatched.
	 * Response.error(), a rejected promise, or a value that isn't a Response
	 * fails the load with a network error.
	 */
	respondWith(response: Response | PromiseLike<Response>): void {
		if (this.eventPhase === Event.NONE) {
			throw domError(
				"InvalidStateError",
				"respondWith() is only called while the event is dispatched",
			);
		}
		const slots = _(this);
		if (slots.response !== null) {
			throw domError("InvalidStateError", "The request was already answered");
		}
		const answer = Promise.resolve(response);
		addLifetimePromise(this, answer);
		this.stopImmediatePropagation();
		slots.response = answer.then((value) => {
			if (!(value instanceof Response)) {
				throw new TypeError("respondWith() takes a Response");
			}
			return value;
		});
	}
}

export interface PTYEmbedEventInit extends EventInit {
	src: string;
	transport: TerminalTransport;
}

export interface PTYEmbedEventSlots extends ExtendableEventSlots {
	src: string;
	transport: TerminalTransport;
}

export interface PTYEmbedEvent {
	readonly [internals]: PTYEmbedEventSlots;
}

/**
 * Dispatched at the TermDOM when an <embed type="application/x-pty"> starts.
 * A listener that calls preventDefault() runs the program on `transport`
 * itself. If none does, the ptyEmbeds option decides whether the program
 * runs.
 */
export class PTYEmbedEvent extends ExtendableEvent {
	constructor(type: string, init: PTYEmbedEventInit) {
		super(type, init);
		const slots = _(this);
		slots.src = init.src;
		slots.transport = init.transport;
	}

	get src(): string {
		return _(this).src;
	}

	get transport(): TerminalTransport {
		return _(this).transport;
	}
}

export interface PTYClipboardReadEventSlots extends EventSlots {
	answer: Promise<string> | null;
}

export interface PTYClipboardReadEvent {
	readonly [internals]: PTYClipboardReadEventSlots;
}

/**
 * Dispatched at an embed when its program requests the clipboard. A listener
 * answers with respondWith(), which stops the other listeners. If none
 * answers, the program gets no reply.
 */
export class PTYClipboardReadEvent extends Event {
	constructor(type: string, init?: EventInit) {
		super(type, init);
		_(this).answer = null;
	}

	/**
	 * Answers the program. Must be called while the event is being dispatched.
	 * If the promise rejects, the program gets no reply.
	 */
	respondWith(text: string | PromiseLike<string>): void {
		if (this.eventPhase === Event.NONE) {
			throw domError(
				"InvalidStateError",
				"respondWith() is only called while the event is dispatched",
			);
		}
		const slots = _(this);
		if (slots.answer !== null) {
			throw domError("InvalidStateError", "The program was already answered");
		}
		this.stopImmediatePropagation();
		slots.answer = Promise.resolve(text).then((value) => String(value));
	}
}

// The interface declares no constructor, so `new` throws for authors.
// Teardown treats two things as cancellation: preventDefault(), and a
// returnValue set to anything but the empty string.
interface BeforeUnloadEventSlots extends EventSlots {
	returnValue: string;
}

export interface BeforeUnloadEvent {
	readonly [internals]: BeforeUnloadEventSlots;
}

export class BeforeUnloadEvent extends Event {
	constructor(
		type = "beforeunload",
		eventInitDict: EventInit = {cancelable: true},
	) {
		super(type, eventInitDict);
		_(this).returnValue = "";
		if (!isInternalConstruction()) {
			throw new TypeError("Illegal constructor");
		}
	}

	// Shadows Event's boolean returnValue with a DOMString. Typed `any`
	// because a narrower type is not assignable over the boolean it shadows.
	// The platform's own types do the same.
	override get returnValue(): any {
		return _(this).returnValue;
	}

	override set returnValue(value: any) {
		_(this).returnValue = String(value);
	}
}

interface MessageEventInit<T = any> extends EventInit {
	data?: T;
	origin?: string;
	lastEventId?: string;
	source?: globalThis.MessageEventSource | null;
	ports?: globalThis.MessagePort[];
}

interface ErrorEventSlots extends EventSlots {
	errorMessage: string;
	errorFilename: string;
	errorLineno: number;
	errorColno: number;
	errorValue: unknown;
}

export interface ErrorEvent {
	readonly [internals]: ErrorEventSlots;
}

// ErrorEvent and MessageEvent extend this DOM's Event instead of the
// runtime's classes of the same name. In Node, reading either of those loads
// them together with fetch, which costs 3 MB per process.
export class ErrorEvent extends Event {
	constructor(type: string, eventInitDict: ErrorEventInit = {}) {
		const converted = convertEventInit(arguments.length, type, eventInitDict);
		prepareEventType(new.target);
		let event: this;
		if (skipsRuntimeEvent()) {
			event = createSkippedEvent(new.target, converted);
		} else {
			super(converted.type, converted);
			event = adoptEvent(this, new.target, converted);
		}
		const init = toDictionary<ErrorEventInit>(eventInitDict, "An event init");
		const slots = _(event);
		slots.errorMessage = String(init.message ?? "");
		slots.errorFilename = String(init.filename ?? "");
		slots.errorLineno = toUnsignedLong(init.lineno ?? 0);
		slots.errorColno = toUnsignedLong(init.colno ?? 0);
		slots.errorValue = init.error;
		return event;
	}

	get message(): string {
		return _(this).errorMessage;
	}

	get filename(): string {
		return _(this).errorFilename;
	}

	get lineno(): number {
		return _(this).errorLineno;
	}

	get colno(): number {
		return _(this).errorColno;
	}

	get error(): any {
		return _(this).errorValue;
	}
}

interface PromiseRejectionEventSlots extends EventSlots {
	rejectedPromise: Promise<unknown>;
	rejectionReason: unknown;
}

export interface PromiseRejectionEvent {
	readonly [internals]: PromiseRejectionEventSlots;
}

/** HTML's unhandledrejection and rejectionhandled events. */
export class PromiseRejectionEvent extends Event {
	constructor(type: string, eventInitDict: PromiseRejectionEventInit) {
		super(type, eventInitDict);
		const init = toDictionary<PromiseRejectionEventInit>(
			eventInitDict,
			"A promise rejection event init",
		);
		if (!(init.promise instanceof Object)) {
			throw new TypeError("A promise rejection event needs its promise");
		}
		const slots = _(this);
		slots.rejectedPromise = init.promise;
		slots.rejectionReason = init.reason;
	}

	get promise(): Promise<any> {
		return _(this).rejectedPromise;
	}

	get reason(): any {
		return _(this).rejectionReason;
	}
}

// Fired by window.postMessage().
interface MessageEventSlots<T = any> extends EventSlots {
	messageData: T;
	origin: string;
	lastEventId: string;
	messageSource: globalThis.MessageEventSource | null;
	ports: readonly globalThis.MessagePort[];
}

export interface MessageEvent<T = any> {
	readonly [internals]: MessageEventSlots<T>;
}

export class MessageEvent<T = any> extends Event {
	constructor(type: string, eventInitDict: MessageEventInit<T> = {}) {
		const converted = convertEventInit(arguments.length, type, eventInitDict);
		prepareEventType(new.target);
		let event: this;
		if (skipsRuntimeEvent()) {
			event = createSkippedEvent(new.target, converted);
		} else {
			super(converted.type, converted);
			event = adoptEvent(this, new.target, converted);
		}
		const init = toDictionary<MessageEventInit<T>>(
			eventInitDict,
			"An event init",
		);
		const slots = _(event);
		slots.messageData = (init.data ?? null) as T;
		slots.origin = String(init.origin ?? "");
		slots.lastEventId = String(init.lastEventId ?? "");
		slots.messageSource = init.source ?? null;
		slots.ports = Object.freeze([...(init.ports ?? [])]);
		return event;
	}

	get data(): T {
		return _(this).messageData;
	}

	get origin(): string {
		return _(this).origin;
	}

	get lastEventId(): string {
		return _(this).lastEventId;
	}

	get source(): globalThis.MessageEventSource | null {
		return _(this).messageSource;
	}

	get ports(): readonly globalThis.MessagePort[] {
		return _(this).ports;
	}

	initMessageEvent(
		type: string,
		bubbles?: boolean,
		cancelable?: boolean,
		data?: any,
		origin?: string,
		lastEventId?: string,
		source?: globalThis.MessageEventSource | null,
		ports?: globalThis.MessagePort[],
	): void;
	initMessageEvent(
		type: string,
		bubbles?: boolean,
		cancelable?: boolean,
		data?: any,
		origin?: string,
		lastEventId?: string,
		source?: globalThis.MessageEventSource | null,
		ports?: Iterable<globalThis.MessagePort>,
	): void;
	initMessageEvent(
		type: string,
		bubbles = false,
		cancelable = false,
		data: any = null,
		origin = "",
		lastEventId = "",
		source: globalThis.MessageEventSource | null = null,
		ports: Iterable<globalThis.MessagePort> = [],
	): void {
		const slots = _(this);
		if (slots.state.dispatch) {
			return;
		}
		this.initEvent(type, bubbles, cancelable);
		slots.messageData = data;
		slots.origin = String(origin);
		slots.lastEventId = String(lastEventId);
		slots.messageSource = source;
		slots.ports = Object.freeze([...ports]);
	}
}

interface HashChangeEventInit extends EventInit {
	oldURL?: string;
	newURL?: string;
}

interface HashChangeEventSlots extends EventSlots {
	oldURL: string;
	newURL: string;
}

export interface HashChangeEvent {
	readonly [internals]: HashChangeEventSlots;
}

/** Fired when a document's fragment identifier changes. */
export class HashChangeEvent extends Event {
	constructor(type: string, eventInitDict: HashChangeEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<HashChangeEventInit>(
			eventInitDict,
			"An event init",
		);
		const slots = _(this);
		slots.oldURL = String(init.oldURL ?? "");
		slots.newURL = String(init.newURL ?? "");
	}

	get oldURL(): string {
		return _(this).oldURL;
	}

	get newURL(): string {
		return _(this).newURL;
	}
}

interface PopStateEventInit extends EventInit {
	state?: any;
	hasUAVisualTransition?: boolean;
}

interface PopStateEventSlots extends EventSlots {
	historyState: any;
	hasUAVisualTransition: boolean;
}

export interface PopStateEvent {
	readonly [internals]: PopStateEventSlots;
}

/** Fired when the window goes back or forward to an entry of its document. */
export class PopStateEvent extends Event {
	constructor(type: string, eventInitDict: PopStateEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<PopStateEventInit>(
			eventInitDict,
			"An event init",
		);
		const slots = _(this);
		slots.historyState = init.state ?? null;
		slots.hasUAVisualTransition = Boolean(init.hasUAVisualTransition);
	}

	get state(): any {
		return _(this).historyState;
	}

	get hasUAVisualTransition(): boolean {
		return _(this).hasUAVisualTransition;
	}
}

interface CloseEventInit extends EventInit {
	wasClean?: boolean;
	code?: number;
	reason?: string;
}

interface CloseEventSlots extends EventSlots {
	wasClean: boolean;
	code: number;
	reason: string;
}

export interface CloseEvent {
	readonly [internals]: CloseEventSlots;
}

/** Fired when a connection, or a program an embed runs, ends. */
export class CloseEvent extends Event {
	constructor(type: string, eventInitDict: CloseEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<CloseEventInit>(eventInitDict, "An event init");
		const slots = _(this);
		slots.wasClean = Boolean(init.wasClean);
		slots.code = Number(init.code ?? 0) & 0xffff;
		slots.reason = String(init.reason ?? "");
	}

	get wasClean(): boolean {
		return _(this).wasClean;
	}

	get code(): number {
		return _(this).code;
	}

	get reason(): string {
		return _(this).reason;
	}
}

interface StorageEventInit extends EventInit {
	key?: string | null;
	oldValue?: string | null;
	newValue?: string | null;
	url?: string | URL;
	storageArea?: globalThis.Storage | null;
}

// The engine never fires one, but authors can construct one or make one with
// createEvent.
interface StorageEventSlots extends EventSlots {
	storageKey: string | null;
	storageOldValue: string | null;
	storageNewValue: string | null;
	storageURL: string;
	storageArea: globalThis.Storage | null;
}

export interface StorageEvent {
	readonly [internals]: StorageEventSlots;
}

export class StorageEvent extends Event {
	constructor(type: string, eventInitDict: StorageEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<StorageEventInit>(eventInitDict, "An event init");
		const slots = _(this);
		slots.storageKey = init.key == null ? null : String(init.key);
		slots.storageOldValue = init.oldValue == null
			? null
			: String(init.oldValue);
		slots.storageNewValue = init.newValue == null
			? null
			: String(init.newValue);
		slots.storageURL = String(init.url ?? "");
		slots.storageArea = init.storageArea ?? null;
	}

	get key(): string | null {
		return _(this).storageKey;
	}

	get oldValue(): string | null {
		return _(this).storageOldValue;
	}

	get newValue(): string | null {
		return _(this).storageNewValue;
	}

	get url(): string {
		return _(this).storageURL;
	}

	get storageArea(): globalThis.Storage | null {
		return _(this).storageArea;
	}

	initStorageEvent(
		type: string,
		bubbles = false,
		cancelable = false,
		key: string | null = null,
		oldValue: string | null = null,
		newValue: string | null = null,
		url: string | URL = "",
		storageArea: globalThis.Storage | null = null,
	): void {
		const slots = _(this);
		if (slots.state.dispatch) {
			return;
		}
		this.initEvent(type, bubbles, cancelable);
		slots.storageKey = key == null ? null : String(key);
		slots.storageOldValue = oldValue == null ? null : String(oldValue);
		slots.storageNewValue = newValue == null ? null : String(newValue);
		slots.storageURL = String(url);
		slots.storageArea = storageArea ?? null;
	}
}

interface SecurityPolicyViolation {
	documentURI: string;
	referrer: string;
	blockedURI: string;
	effectiveDirective: string;
	originalPolicy: string;
	sourceFile: string;
	sample: string;
	disposition: globalThis.SecurityPolicyViolationEventDisposition;
	statusCode: number;
	lineNumber: number;
	columnNumber: number;
}

interface SecurityPolicyViolationEventSlots extends EventSlots {
	violation: SecurityPolicyViolation;
}

export interface SecurityPolicyViolationEvent {
	readonly [internals]: SecurityPolicyViolationEventSlots;
}

/**
 * Fired at an element whose load a Content Security Policy blocked, and
 * bubbling to its document (CSP3 section 5.1).
 */
export class SecurityPolicyViolationEvent extends Event {
	constructor(
		type: string,
		eventInitDict: globalThis.SecurityPolicyViolationEventInit = {},
	) {
		super(type, eventInitDict);
		const init = toDictionary<globalThis.SecurityPolicyViolationEventInit>(
			eventInitDict,
			"A security policy violation event init",
		);
		const disposition = String(init.disposition ?? "enforce");
		if (disposition !== "enforce" && disposition !== "report") {
			throw new TypeError(
				`"${disposition}" is not a security policy violation disposition`,
			);
		}
		_(this).violation = {
			documentURI: toUSVString(init.documentURI ?? ""),
			referrer: toUSVString(init.referrer ?? ""),
			blockedURI: toUSVString(init.blockedURI ?? ""),
			effectiveDirective: String(
				init.effectiveDirective || init.violatedDirective || "",
			),
			originalPolicy: String(init.originalPolicy ?? ""),
			sourceFile: toUSVString(init.sourceFile ?? ""),
			sample: String(init.sample ?? ""),
			disposition,
			statusCode: toUnsignedShort(init.statusCode ?? 0),
			lineNumber: toUnsignedLong(init.lineNumber ?? 0),
			columnNumber: toUnsignedLong(init.columnNumber ?? 0),
		};
	}

	get documentURI(): string {
		return _(this).violation.documentURI;
	}

	get referrer(): string {
		return _(this).violation.referrer;
	}

	get blockedURI(): string {
		return _(this).violation.blockedURI;
	}

	get effectiveDirective(): string {
		return _(this).violation.effectiveDirective;
	}

	// A historical alias of effectiveDirective.
	get violatedDirective(): string {
		return _(this).violation.effectiveDirective;
	}

	get originalPolicy(): string {
		return _(this).violation.originalPolicy;
	}

	get sourceFile(): string {
		return _(this).violation.sourceFile;
	}

	get sample(): string {
		return _(this).violation.sample;
	}

	get disposition(): globalThis.SecurityPolicyViolationEventDisposition {
		return _(this).violation.disposition;
	}

	get statusCode(): number {
		return _(this).violation.statusCode;
	}

	get lineNumber(): number {
		return _(this).violation.lineNumber;
	}

	get columnNumber(): number {
		return _(this).violation.columnNumber;
	}
}

interface TransitionEventInit extends EventInit {
	propertyName?: string;
	elapsedTime?: number;
	pseudoElement?: string;
}

export interface TransitionEventSlots extends EventSlots {
	propertyName: string;
	elapsedTime: number;
	eventPseudoElement: string;
}

export interface TransitionEvent {
	readonly [internals]: TransitionEventSlots;
}

/** Fired when a CSS transition changes phase (css-transitions-1 section 6). */
export class TransitionEvent extends Event {
	constructor(type: string, eventInitDict: TransitionEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<TransitionEventInit>(
			eventInitDict,
			"An event init",
		);
		const slots = _(this);
		slots.propertyName = init.propertyName === undefined
			? ""
			: String(init.propertyName);
		slots.elapsedTime = init.elapsedTime === undefined
			? 0
			: Number(init.elapsedTime);
		slots.eventPseudoElement = init.pseudoElement === undefined
			? ""
			: String(init.pseudoElement);
	}

	get propertyName(): string {
		return _(this).propertyName;
	}

	get elapsedTime(): number {
		return _(this).elapsedTime;
	}

	get pseudoElement(): string {
		return _(this).eventPseudoElement;
	}
}

interface AnimationEventInit extends EventInit {
	animationName?: string;
	elapsedTime?: number;
	pseudoElement?: string;
}

// css-animations-1 section 4. The engine does not run @keyframes animations
// yet. The interface exists because the platform defines it.
interface AnimationEventSlots extends EventSlots {
	animationName: string;
	elapsedTime: number;
	eventPseudoElement: string;
}

export interface AnimationEvent {
	readonly [internals]: AnimationEventSlots;
}

export class AnimationEvent extends Event {
	constructor(type: string, eventInitDict: AnimationEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<AnimationEventInit>(
			eventInitDict,
			"An event init",
		);
		const slots = _(this);
		slots.animationName = init.animationName === undefined
			? ""
			: String(init.animationName);
		slots.elapsedTime = init.elapsedTime === undefined
			? 0
			: Number(init.elapsedTime);
		slots.eventPseudoElement = init.pseudoElement === undefined
			? ""
			: String(init.pseudoElement);
	}

	get animationName(): string {
		return _(this).animationName;
	}

	get elapsedTime(): number {
		return _(this).elapsedTime;
	}

	get pseudoElement(): string {
		return _(this).eventPseudoElement;
	}
}

export interface EventInit {
	bubbles?: boolean;
	cancelable?: boolean;
	composed?: boolean;
}

// The shadow members (the adjusted target and the two closed-tree flags)
// are what composedPath() uses to decide how much of the path a listener
// may see. Retargeting fills them in while the path is built.
export interface PathItem {
	invocationTarget: EventTarget;
	invocationTargetInShadowTree: boolean;
	shadowAdjustedTarget: EventTarget | null;
	relatedTarget: EventTarget | null;
	rootOfClosedTree: boolean;
	slotInClosedTree: boolean;
}
const spareItems: PathItem[] = [];

export interface DispatchState {
	// Stores the booleans below as bits. See defineFlags.
	flags: number;
	target: EventTarget | null;
	relatedTarget: EventTarget | null;
	currentTarget: EventTarget | null;
	eventPhase: number;
	path: PathItem[];
	initialized: boolean;
	dispatch: boolean;
	stopPropagation: boolean;
	stopImmediate: boolean;
	canceled: boolean;
	inPassiveListener: boolean;
	trusted: boolean;
	runtime: boolean;
}

// If a trusted animation or transition event finds no listener for its
// modern type at a target, it is dispatched again there under the
// prefixed name.
const LEGACY_EVENT_TYPES = new Map([
	["animationend", "webkitAnimationEnd"],
	["animationiteration", "webkitAnimationIteration"],
	["animationstart", "webkitAnimationStart"],
	["transitionend", "webkitTransitionEnd"],
]);

export interface EventSlots {
	type: string;
	bubbles: boolean;
	cancelable: boolean;
	composed: boolean;
	timeStamp: number;
	state: DispatchState;
	// Dispatch runs activation behavior for a click that is a MouseEvent.
	isMouseEvent: boolean;
}

/** Change the type dispatch uses for listener lookup, for the legacy pass. */
function setEventType(event: Event, type: string): void {
	_(event).type = type;
}

/**
 * A fetch event for `request` that the dispatching TermDOM waits on
 * through `extend`.
 */
export function createFetchEvent(
	request: Request,
	handled: Promise<undefined>,
	extend: (promise: Promise<unknown>) => void,
): FetchEvent {
	const event = constructInternal(() =>
		new FetchEvent("fetch", {request, handled, cancelable: true}),
	);
	_(event).extend = extend;
	return event;
}

/** The answer a listener gave a fetch event, or null for none. */
export function getFetchResponse(event: FetchEvent): Promise<Response> | null {
	return _(event).response;
}

/**
 * A ptyembed event the dispatching TermDOM waits on through `extend`.
 */
export function createPTYEmbedEvent(
	src: string,
	transport: TerminalTransport,
	extend: (promise: Promise<unknown>) => void,
): PTYEmbedEvent {
	const event = constructInternal(() =>
		new PTYEmbedEvent("ptyembed", {src, transport, cancelable: true}),
	);
	_(event).extend = extend;
	return event;
}

/** Whether `target` has a listener for events of `type`. */
export function hasEventListener(target: EventTarget, type: string): boolean {
	return _(target).listeners.some(
		(listener) => listener.type === type && !listener.removed,
	);
}

interface UIEventInit extends EventInit {
	view?: globalThis.Window | null;
	detail?: number;
	which?: number;
}

interface EventModifierInit extends UIEventInit {
	ctrlKey?: boolean;
	shiftKey?: boolean;
	altKey?: boolean;
	metaKey?: boolean;
	modifierAltGraph?: boolean;
	modifierCapsLock?: boolean;
	modifierFn?: boolean;
	modifierFnLock?: boolean;
	modifierHyper?: boolean;
	modifierNumLock?: boolean;
	modifierScrollLock?: boolean;
	modifierSuper?: boolean;
	modifierSymbol?: boolean;
	modifierSymbolLock?: boolean;
}

interface MouseEventInit extends EventModifierInit {
	screenX?: number;
	screenY?: number;
	clientX?: number;
	clientY?: number;
	movementX?: number;
	movementY?: number;
	button?: number;
	buttons?: number;
	relatedTarget?: EventTarget | null;
}

interface FocusEventInit extends UIEventInit {
	relatedTarget?: EventTarget | null;
}

interface KeyboardEventInit extends EventModifierInit {
	key?: string;
	code?: string;
	location?: number;
	repeat?: boolean;
	isComposing?: boolean;
	charCode?: number;
	keyCode?: number;
}

interface CompositionEventInit extends UIEventInit {
	data?: string;
}

interface InputEventInit extends UIEventInit {
	data?: string | null;
	isComposing?: boolean;
	inputType?: string;
}

interface WheelEventInit extends MouseEventInit {
	deltaX?: number;
	deltaY?: number;
	deltaZ?: number;
	deltaMode?: number;
}

/** Convert an EventTarget? argument per Web IDL: null or an event target. */
function toEventTarget(value: unknown): EventTarget | null {
	if (value == null) {
		return null;
	}
	if (!(implementsInterface(value, EventTarget))) {
		throw new TypeError("That is not an event target");
	}
	return value;
}

// The members of an init dictionary that hold a modifier, and its name.
const INIT_MODIFIERS: ReadonlyArray<readonly [
	keyof EventModifierInit,
	string,
]> = [
	["ctrlKey", "Control"],
	["shiftKey", "Shift"],
	["altKey", "Alt"],
	["metaKey", "Meta"],
	["modifierAltGraph", "AltGraph"],
	["modifierCapsLock", "CapsLock"],
	["modifierFn", "Fn"],
	["modifierFnLock", "FnLock"],
	["modifierHyper", "Hyper"],
	["modifierNumLock", "NumLock"],
	["modifierScrollLock", "ScrollLock"],
	["modifierSuper", "Super"],
	["modifierSymbol", "Symbol"],
	["modifierSymbolLock", "SymbolLock"],
];

// Sets of modifier names, keyed by a bitmask of the modifiers held. Events
// with the same modifiers share a set, so a set must not be changed.
const modifierSets = new Map<number, ReadonlySet<string>>();

/** The modifier key names an event's init dictionary sets. */
function getInitModifiers(init: EventModifierInit): ReadonlySet<string> {
	let held = 0;
	for (let index = 0; index < INIT_MODIFIERS.length; index++) {
		if (init[INIT_MODIFIERS[index][0]]) {
			held |= 1 << index;
		}
	}
	let modifiers = modifierSets.get(held);
	if (modifiers === undefined) {
		const names = new Set<string>();
		for (let index = 0; index < INIT_MODIFIERS.length; index++) {
			if ((held & (1 << index)) !== 0) {
				names.add(INIT_MODIFIERS[index][1]);
			}
		}
		modifiers = names;
		modifierSets.set(held, modifiers);
	}
	return modifiers;
}

interface UIEventSlots extends EventSlots {
	view: globalThis.Window | null;
	detail: number;
	which: number;
}

// The WebIDL conversion to `Window?`: null, or a Window.
function toWindowOrNull(value: unknown): globalThis.Window | null {
	if (value == null) {
		return null;
	}
	if (!isWindow(value)) {
		throw new TypeError("That is not a window");
	}
	return value as unknown as globalThis.Window;
}

export interface UIEvent {
	readonly [internals]: UIEventSlots;
}

export class UIEvent extends Event {
	constructor(type: string, eventInitDict: UIEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<UIEventInit>(eventInitDict, "An event init");
		const slots = _(this);
		slots.view = toWindowOrNull(init.view);
		slots.detail = toLong(init.detail ?? 0);
		slots.which = toUnsignedLong(init.which ?? 0);
	}

	get view(): globalThis.Window | null {
		return _(this).view ?? null;
	}

	get detail(): number {
		return _(this).detail;
	}

	get which(): number {
		return _(this).which;
	}

	initUIEvent(
		type: string,
		bubbles = false,
		cancelable = false,
		view: globalThis.Window | null = null,
		detail = 0,
	): void {
		const window = toWindowOrNull(view);
		const slots = _(this);
		if (slots.state.dispatch) {
			return;
		}
		this.initEvent(type, bubbles, cancelable);
		slots.view = window;
		slots.detail = toLong(detail);
	}
}

/** The scroll offsets of the window the target renders in, or null. */
function getEventView(
	slots: EventSlots,
): {scrollX: number; scrollY: number} | null {
	const target = slots.state.target as Node | null;
	const document = target === null ? null : getOwnerDocument(target);
	if (document === null) {
		return null;
	}
	const view = _(document).extra.defaultView;
	return (view ?? null) as {scrollX: number; scrollY: number} | null;
}

/** The target's viewport-space rect, or null if no engine can measure it. */
function getTargetRect(slots: EventSlots): {left: number; top: number} | null {
	const target = slots.state.target as Element | null;
	if (
		target === null || typeof (target as {getBoundingClientRect?: unknown})
			.getBoundingClientRect !== "function"
	) {
		return null;
	}
	return target.getBoundingClientRect();
}

interface MouseEventSlots extends UIEventSlots {
	screenX: number;
	screenY: number;
	clientX: number;
	clientY: number;
	button: number;
	buttons: number;
	movementX: number;
	movementY: number;
	modifiers: ReadonlySet<string>;
}

export interface MouseEvent {
	readonly [internals]: MouseEventSlots;
}

export class MouseEvent extends UIEvent implements globalThis.MouseEvent {
	constructor(type: string, eventInitDict: MouseEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<MouseEventInit>(eventInitDict, "An event init");
		const slots = _(this);
		slots.isMouseEvent = true;
		slots.screenX = toLong(init.screenX ?? 0);
		slots.screenY = toLong(init.screenY ?? 0);
		slots.clientX = toLong(init.clientX ?? 0);
		slots.clientY = toLong(init.clientY ?? 0);
		slots.movementX = toLong(init.movementX ?? 0);
		slots.movementY = toLong(init.movementY ?? 0);
		slots.button = toShort(init.button ?? 0);
		slots.buttons = toUnsignedShort(init.buttons ?? 0);
		slots.modifiers = getInitModifiers(init);
		slots.state.relatedTarget = toEventTarget(init.relatedTarget);
	}

	get screenX(): number {
		return _(this).screenX;
	}

	get screenY(): number {
		return _(this).screenY;
	}

	get clientX(): number {
		return _(this).clientX;
	}

	get clientY(): number {
		return _(this).clientY;
	}

	/** Aliases of clientX/clientY, per CSSOM View. */
	get x(): number {
		return _(this).clientX;
	}

	get y(): number {
		return _(this).clientY;
	}

	// Client coordinates plus the document scroll, read live. Dispatch is
	// synchronous, so a listener sees the scroll the event was created under.
	get pageX(): number {
		const slots = _(this);
		return slots.clientX + (getEventView(slots)?.scrollX ?? 0);
	}

	get pageY(): number {
		const slots = _(this);
		return slots.clientY + (getEventView(slots)?.scrollY ?? 0);
	}

	// Client coordinates relative to the target's box. Uses the border edge
	// where the spec says padding edge, a one-cell difference.
	get offsetX(): number {
		const slots = _(this);
		const rect = getTargetRect(slots);
		return rect === null ? slots.clientX : slots.clientX - rect.left;
	}

	get offsetY(): number {
		const slots = _(this);
		const rect = getTargetRect(slots);
		return rect === null ? slots.clientY : slots.clientY - rect.top;
	}

	// Pre-standard, no spec. Browsers report the offset from the nearest
	// positioned ancestor, which for an unpositioned target is what
	// offsetX/offsetY already return.
	get layerX(): number {
		return this.offsetX;
	}

	get layerY(): number {
		return this.offsetY;
	}

	get movementX(): number {
		return _(this).movementX;
	}

	get movementY(): number {
		return _(this).movementY;
	}

	get ctrlKey(): boolean {
		return _(this).modifiers.has("Control");
	}

	get shiftKey(): boolean {
		return _(this).modifiers.has("Shift");
	}

	get altKey(): boolean {
		return _(this).modifiers.has("Alt");
	}

	get metaKey(): boolean {
		return _(this).modifiers.has("Meta");
	}

	get button(): number {
		return _(this).button;
	}

	get buttons(): number {
		return _(this).buttons;
	}

	get relatedTarget(): EventTarget | null {
		return _(this).state.relatedTarget;
	}

	override get which(): number {
		return _(this).button + 1;
	}

	getModifierState(keyArg: string): boolean {
		return _(this).modifiers.has(String(keyArg));
	}

	initMouseEvent(
		type: string,
		bubbles: boolean,
		cancelable: boolean,
		view: globalThis.Window,
		detail: number,
		screenX: number,
		screenY: number,
		clientX: number,
		clientY: number,
		ctrlKey: boolean,
		altKey: boolean,
		shiftKey: boolean,
		metaKey: boolean,
		button: number,
		relatedTarget: globalThis.EventTarget | null,
	): void {
		const slots = _(this);
		if (slots.state.dispatch) {
			return;
		}
		this.initUIEvent(type, bubbles, cancelable, view, detail);
		slots.screenX = toLong(screenX);
		slots.screenY = toLong(screenY);
		slots.clientX = toLong(clientX);
		slots.clientY = toLong(clientY);
		slots.modifiers = getInitModifiers({ctrlKey, altKey, shiftKey, metaKey});
		slots.button = toShort(button);
		slots.state.relatedTarget = toEventTarget(relatedTarget);
	}
}

/** Fired when focus moves. relatedTarget is the element on the other side. */
export class FocusEvent extends UIEvent {
	constructor(type: string, eventInitDict: FocusEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<FocusEventInit>(eventInitDict, "An event init");
		_(this).state.relatedTarget = toEventTarget(init.relatedTarget);
	}

	get relatedTarget(): EventTarget | null {
		return _(this).state.relatedTarget;
	}
}

const DOM_KEY_LOCATION_STANDARD = 0;
const DOM_KEY_LOCATION_LEFT = 1;
const DOM_KEY_LOCATION_RIGHT = 2;
const DOM_KEY_LOCATION_NUMPAD = 3;

interface KeyboardEventSlots extends UIEventSlots {
	key: string;
	code: string;
	location: number;
	repeat: boolean;
	isComposing: boolean;
	charCode: number;
	keyCode: number;
	modifiers: ReadonlySet<string>;
}

export interface KeyboardEvent {
	readonly [internals]: KeyboardEventSlots;
}

/** A key event, identified by the character it types and the physical key. */
export class KeyboardEvent extends UIEvent implements globalThis.KeyboardEvent {
	static readonly DOM_KEY_LOCATION_STANDARD = DOM_KEY_LOCATION_STANDARD;
	static readonly DOM_KEY_LOCATION_LEFT = DOM_KEY_LOCATION_LEFT;
	static readonly DOM_KEY_LOCATION_RIGHT = DOM_KEY_LOCATION_RIGHT;
	static readonly DOM_KEY_LOCATION_NUMPAD = DOM_KEY_LOCATION_NUMPAD;
	declare readonly DOM_KEY_LOCATION_STANDARD: globalThis.KeyboardEvent["DOM_KEY_LOCATION_STANDARD"];
	declare readonly DOM_KEY_LOCATION_LEFT: globalThis.KeyboardEvent["DOM_KEY_LOCATION_LEFT"];
	declare readonly DOM_KEY_LOCATION_RIGHT: globalThis.KeyboardEvent["DOM_KEY_LOCATION_RIGHT"];
	declare readonly DOM_KEY_LOCATION_NUMPAD: globalThis.KeyboardEvent["DOM_KEY_LOCATION_NUMPAD"];
	constructor(type: string, eventInitDict: KeyboardEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<KeyboardEventInit>(
			eventInitDict,
			"An event init",
		);
		const slots = _(this);
		slots.key = String(init.key ?? "");
		slots.code = String(init.code ?? "");
		slots.location = toUnsignedLong(init.location ?? 0);
		slots.repeat = Boolean(init.repeat);
		slots.isComposing = Boolean(init.isComposing);
		slots.charCode = toUnsignedLong(init.charCode ?? 0);
		slots.keyCode = toUnsignedLong(init.keyCode ?? 0);
		slots.modifiers = getInitModifiers(init);
	}

	get key(): string {
		return _(this).key;
	}

	get code(): string {
		return _(this).code;
	}

	get location(): number {
		return _(this).location;
	}

	get ctrlKey(): boolean {
		return _(this).modifiers.has("Control");
	}

	get shiftKey(): boolean {
		return _(this).modifiers.has("Shift");
	}

	get altKey(): boolean {
		return _(this).modifiers.has("Alt");
	}

	get metaKey(): boolean {
		return _(this).modifiers.has("Meta");
	}

	get repeat(): boolean {
		return _(this).repeat;
	}

	get isComposing(): boolean {
		return _(this).isComposing;
	}

	get charCode(): number {
		return _(this).charCode;
	}

	get keyCode(): number {
		return _(this).keyCode;
	}

	override get which(): number {
		return _(this).keyCode;
	}

	getModifierState(keyArg: string): boolean {
		return _(this).modifiers.has(String(keyArg));
	}

	initKeyboardEvent(
		type: string,
		bubbles = false,
		cancelable = false,
		view: globalThis.Window | null = null,
		key = "",
		location = 0,
		ctrlKey = false,
		altKey = false,
		shiftKey = false,
		metaKey = false,
	): void {
		const slots = _(this);
		if (slots.state.dispatch) {
			return;
		}
		this.initUIEvent(type, bubbles, cancelable, view, 0);
		slots.key = String(key);
		slots.location = toUnsignedLong(location);
		slots.modifiers = getInitModifiers({ctrlKey, altKey, shiftKey, metaKey});
	}
}

Object.defineProperties(KeyboardEvent.prototype, {
	DOM_KEY_LOCATION_STANDARD: {
		value: DOM_KEY_LOCATION_STANDARD,
		enumerable: true,
	},
	DOM_KEY_LOCATION_LEFT: {value: DOM_KEY_LOCATION_LEFT, enumerable: true},
	DOM_KEY_LOCATION_RIGHT: {value: DOM_KEY_LOCATION_RIGHT, enumerable: true},
	DOM_KEY_LOCATION_NUMPAD: {value: DOM_KEY_LOCATION_NUMPAD, enumerable: true},
	[Symbol.toStringTag]: {value: "KeyboardEvent", configurable: true},
});

interface CompositionEventSlots extends UIEventSlots {
	data: string;
}

export interface CompositionEvent {
	readonly [internals]: CompositionEventSlots;
}

/** Fired while an input method composes text. */
export class CompositionEvent extends UIEvent {
	constructor(type: string, eventInitDict: CompositionEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<CompositionEventInit>(
			eventInitDict,
			"An event init",
		);
		_(this).data = String(init.data ?? "");
	}

	get data(): string {
		return _(this).data;
	}

	initCompositionEvent(
		type: string,
		bubbles = false,
		cancelable = false,
		view: globalThis.Window | null = null,
		data = "",
	): void {
		const slots = _(this);
		if (slots.state.dispatch) {
			return;
		}
		this.initUIEvent(type, bubbles, cancelable, view, 0);
		slots.data = String(data);
	}
}

// DOM Level 3's legacy text-input event. The interface declares no
// constructor, so createEvent("TextEvent") is the only way to make one.
interface TextEventSlots extends UIEventSlots {
	data: string;
}

export interface TextEvent {
	readonly [internals]: TextEventSlots;
}

export class TextEvent extends UIEvent {
	constructor(type = "", eventInitDict: UIEventInit = {}) {
		super(type, eventInitDict);
		_(this).data = "";
		if (!isInternalConstruction()) {
			throw new TypeError("Illegal constructor");
		}
	}

	get data(): string {
		return _(this).data;
	}

	initTextEvent(
		type: string,
		bubbles = false,
		cancelable = false,
		view: globalThis.Window | null = null,
		data = "",
	): void {
		const slots = _(this);
		if (slots.state.dispatch) {
			return;
		}
		this.initUIEvent(type, bubbles, cancelable, view, 0);
		slots.data = String(data);
	}
}

interface InputEventSlots extends UIEventSlots {
	data: string | null;
	isComposing: boolean;
	inputType: string;
}

export interface InputEvent {
	readonly [internals]: InputEventSlots;
}

/** Fired when an editing host's text changes, with the kind of change. */
export class InputEvent extends UIEvent {
	constructor(type: string, eventInitDict: InputEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<InputEventInit>(eventInitDict, "An event init");
		const slots = _(this);
		slots.data = init.data == null ? null : String(init.data);
		slots.isComposing = Boolean(init.isComposing);
		slots.inputType = String(init.inputType ?? "");
	}

	get data(): string | null {
		return _(this).data;
	}

	get isComposing(): boolean {
		return _(this).isComposing;
	}

	get inputType(): string {
		return _(this).inputType;
	}

	get dataTransfer(): globalThis.DataTransfer | null {
		return null;
	}

	getTargetRanges(): globalThis.StaticRange[] {
		return [];
	}
}

// Listeners can read a clipboard event's payload only while the event is
// dispatching, as in a browser. This is for conformance, not security: an
// app can still read the clipboard through navigator.clipboard.
function protectClipboardData(event: Event): void {
	if (!(implementsInterface(event, ClipboardEvent))) {
		return;
	}
	const transfer = event.clipboardData;
	if (transfer !== null) {
		_(transfer).transferMode = "protected";
	}
}

interface ClipboardEventInit extends EventInit {
	clipboardData?: DataTransfer | null;
}

interface ClipboardEventSlots extends EventSlots {
	clipboardData: DataTransfer | null;
}

export interface ClipboardEvent {
	readonly [internals]: ClipboardEventSlots;
}

/** Fired for a clipboard gesture, carrying the data it moves. */
export class ClipboardEvent extends Event {
	constructor(type: string, eventInitDict: ClipboardEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<ClipboardEventInit>(
			eventInitDict,
			"An event init",
		);
		_(this).clipboardData = init.clipboardData == null
			? null
			: init.clipboardData;
	}

	get clipboardData(): DataTransfer | null {
		return _(this).clipboardData;
	}
}

const DOM_DELTA_PIXEL = 0x00;
const DOM_DELTA_LINE = 0x01;
const DOM_DELTA_PAGE = 0x02;

interface WheelEventSlots extends MouseEventSlots {
	deltaX: number;
	deltaY: number;
	deltaZ: number;
	deltaMode: number;
}

export interface WheelEvent {
	readonly [internals]: WheelEventSlots;
}

/** Fired when the wheel turns over a target. */
export class WheelEvent extends MouseEvent {
	static readonly DOM_DELTA_PIXEL = DOM_DELTA_PIXEL;
	static readonly DOM_DELTA_LINE = DOM_DELTA_LINE;
	static readonly DOM_DELTA_PAGE = DOM_DELTA_PAGE;
	declare readonly DOM_DELTA_PIXEL: 0;
	declare readonly DOM_DELTA_LINE: 1;
	declare readonly DOM_DELTA_PAGE: 2;
	constructor(type: string, eventInitDict: WheelEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<WheelEventInit>(eventInitDict, "An event init");
		const slots = _(this);
		slots.deltaX = toDouble(init.deltaX ?? 0);
		slots.deltaY = toDouble(init.deltaY ?? 0);
		slots.deltaZ = toDouble(init.deltaZ ?? 0);
		slots.deltaMode = toUnsignedLong(init.deltaMode ?? 0);
	}

	get deltaX(): number {
		return _(this).deltaX;
	}

	get deltaY(): number {
		return _(this).deltaY;
	}

	get deltaZ(): number {
		return _(this).deltaZ;
	}

	get deltaMode(): number {
		return _(this).deltaMode;
	}
}

Object.defineProperties(WheelEvent.prototype, {
	DOM_DELTA_PIXEL: {value: DOM_DELTA_PIXEL, enumerable: true},
	DOM_DELTA_LINE: {value: DOM_DELTA_LINE, enumerable: true},
	DOM_DELTA_PAGE: {value: DOM_DELTA_PAGE, enumerable: true},
	[Symbol.toStringTag]: {value: "WheelEvent", configurable: true},
});

interface PointerEventInit extends MouseEventInit {
	pointerId?: number;
	width?: number;
	height?: number;
	pressure?: number;
	tangentialPressure?: number;
	tiltX?: number;
	tiltY?: number;
	twist?: number;
	altitudeAngle?: number;
	azimuthAngle?: number;
	pointerType?: string;
	isPrimary?: boolean;
	coalescedEvents?: PointerEvent[];
	predictedEvents?: PointerEvent[];
}

// `element.click()` fires one of these. It is a MouseEvent, so dispatch
// runs any activation behavior it reaches.
interface PointerEventSlots extends MouseEventSlots {
	pointerId: number;
	width: number;
	height: number;
	pressure: number;
	tangentialPressure: number;
	tiltX: number | null;
	tiltY: number | null;
	twist: number;
	altitudeAngle: number | null;
	azimuthAngle: number | null;
	pointerType: string;
	isPrimary: boolean;
	coalesced: PointerEvent[];
	predicted: PointerEvent[];
}

export interface PointerEvent {
	readonly [internals]: PointerEventSlots;
}

export class PointerEvent extends MouseEvent {
	constructor(type: string, eventInitDict: PointerEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<PointerEventInit>(eventInitDict, "An event init");
		const slots = _(this);
		slots.pointerId = toLong(init.pointerId ?? 0);
		slots.width = toDouble(init.width ?? 1);
		slots.height = toDouble(init.height ?? 1);
		slots.pressure = toDouble(init.pressure ?? 0);
		slots.tangentialPressure = toDouble(init.tangentialPressure ?? 0);
		slots.tiltX = init.tiltX === undefined ? null : toLong(init.tiltX);
		slots.tiltY = init.tiltY === undefined ? null : toLong(init.tiltY);
		slots.twist = toLong(init.twist ?? 0);
		slots.altitudeAngle = init.altitudeAngle === undefined
			? null
			: toDouble(init.altitudeAngle);
		slots.azimuthAngle = init.azimuthAngle === undefined
			? null
			: toDouble(init.azimuthAngle);
		slots.pointerType = String(init.pointerType ?? "");
		slots.isPrimary = Boolean(init.isPrimary);
		slots.coalesced = [...(init.coalescedEvents ?? [])];
		slots.predicted = [...(init.predictedEvents ?? [])];
	}

	get pointerId(): number {
		return _(this).pointerId;
	}

	get width(): number {
		return _(this).width;
	}

	get height(): number {
		return _(this).height;
	}

	get pressure(): number {
		return _(this).pressure;
	}

	get tangentialPressure(): number {
		return _(this).tangentialPressure;
	}

	// The tilt pair and the altitude/azimuth pair describe the same angle two
	// ways. If an init gives one, the other is computed from it. If it gives
	// neither, the pen is upright.
	get tiltX(): number {
		const slots = _(this);
		if (slots.tiltX !== null) {
			return slots.tiltX;
		}
		if (slots.altitudeAngle === null && slots.azimuthAngle === null) {
			return 0;
		}
		return tiltFromSpherical(
			slots.altitudeAngle ?? Math.PI / 2,
			slots.azimuthAngle ?? 0,
		)[0];
	}

	get tiltY(): number {
		const slots = _(this);
		if (slots.tiltY !== null) {
			return slots.tiltY;
		}
		if (slots.altitudeAngle === null && slots.azimuthAngle === null) {
			return 0;
		}
		return tiltFromSpherical(
			slots.altitudeAngle ?? Math.PI / 2,
			slots.azimuthAngle ?? 0,
		)[1];
	}

	get twist(): number {
		return _(this).twist;
	}

	get altitudeAngle(): number {
		const slots = _(this);
		if (slots.altitudeAngle !== null) {
			return slots.altitudeAngle;
		}
		if (slots.tiltX === null && slots.tiltY === null) {
			return Math.PI / 2;
		}
		return sphericalFromTilt(slots.tiltX ?? 0, slots.tiltY ?? 0)[0];
	}

	get azimuthAngle(): number {
		const slots = _(this);
		if (slots.azimuthAngle !== null) {
			return slots.azimuthAngle;
		}
		if (slots.tiltX === null && slots.tiltY === null) {
			return 0;
		}
		return sphericalFromTilt(slots.tiltX ?? 0, slots.tiltY ?? 0)[1];
	}

	get pointerType(): string {
		return _(this).pointerType;
	}

	get isPrimary(): boolean {
		return _(this).isPrimary;
	}

	get persistentDeviceId(): number {
		return 0;
	}

	getCoalescedEvents(): PointerEvent[] {
		return [..._(this).coalesced];
	}

	getPredictedEvents(): PointerEvent[] {
		return [..._(this).predicted];
	}
}

interface DragEventInit extends MouseEventInit {
	dataTransfer?: DataTransfer | null;
}

interface DragEventSlots extends MouseEventSlots {
	eventDataTransfer: DataTransfer | null;
}

export interface DragEvent {
	readonly [internals]: DragEventSlots;
}

/** A drag-and-drop event, carrying its drag session's data transfer. */
export class DragEvent extends MouseEvent {
	constructor(type: string, eventInitDict: DragEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<DragEventInit>(eventInitDict, "An event init");
		_(this).eventDataTransfer = init.dataTransfer ?? null;
	}

	get dataTransfer(): DataTransfer | null {
		return _(this).eventDataTransfer;
	}
}

/** Convert a pen's altitude and azimuth to tilt angles in degrees. */
function tiltFromSpherical(
	altitude: number,
	azimuth: number,
): [number, number] {
	if (altitude === 0) {
		if (azimuth === 0 || azimuth === 2 * Math.PI) {
			return [90, 0];
		}
		if (azimuth === Math.PI / 2) {
			return [0, 90];
		}
		if (azimuth === Math.PI) {
			return [-90, 0];
		}
		if (azimuth === (3 * Math.PI) / 2) {
			return [0, -90];
		}
	}
	const tiltX = Math.round(
		(Math.atan(Math.cos(azimuth) / Math.tan(altitude)) * 180) / Math.PI,
	);
	const tiltY = Math.round(
		(Math.atan(Math.sin(azimuth) / Math.tan(altitude)) * 180) / Math.PI,
	);
	return [tiltX, tiltY];
}

/** Convert a pen's tilt angles to altitude and azimuth in radians. */
function sphericalFromTilt(tiltX: number, tiltY: number): [number, number] {
	const radiansX = (tiltX * Math.PI) / 180;
	const radiansY = (tiltY * Math.PI) / 180;
	const tanX = Math.tan(radiansX);
	const tanY = Math.tan(radiansY);
	let azimuth = Math.atan2(tanY, tanX);
	if (azimuth < 0) {
		azimuth += 2 * Math.PI;
	}
	const altitude = Math.atan(1 / Math.sqrt(tanX * tanX + tanY * tanY));
	return [
		Math.abs(tiltX) === 90 || Math.abs(tiltY) === 90 ? 0 : altitude,
		azimuth,
	];
}

/** Event types whose listeners mean the document observes pointer hover. */
const HOVER_EVENT_TYPES = new Set([
	"mousemove",
	"mouseover",
	"mouseout",
	"mouseenter",
	"mouseleave",
]);

export function getHoverCount(document: Document): HoverListenerCount {
	return _(document).extra.hoverCount ??= {count: 0, onChange: null};
}

// Returns null when the type is not a hover type or the target belongs to
// no document.
function getListenerHoverCount(
	target: EventTarget,
	type: string,
): HoverListenerCount | null {
	if (!HOVER_EVENT_TYPES.has(type)) {
		return null;
	}
	const document =
		_(target).document ?? (target as {document?: unknown}).document;
	return isNode(document) && getNodeType(document) === DOCUMENT_NODE
		? getHoverCount(document as Document)
		: null;
}

export function countHoverListener(
	target: EventTarget,
	listener: Listener,
): void {
	const hoverCount = getListenerHoverCount(target, listener.type);
	if (hoverCount !== null) {
		listener.hoverCount = hoverCount;
		hoverCount.count++;
		hoverCount.onChange?.();
	}
}

export class ListenerRecord {
	constructor(
		type: string,
		callback: globalThis.EventListenerOrEventListenerObject,
		capture: boolean,
		once: boolean,
		passive: boolean,
	) {
		this.flags = 0;
		this.type = type;
		this.callback = callback;
		this.capture = capture;
		this.once = once;
		this.passive = passive;
	}
}

export interface ListenerRecord extends Listener {}

defineFlags(ListenerRecord.prototype, [
	"capture",
	"once",
	"passive",
	"removed",
]);

// The initial listener list of every target. Most nodes never get a listener,
// so sharing an empty list avoids an allocation per node. Frozen, so nothing
// can be added to it.
const NO_LISTENERS = Object.freeze([]) as unknown as Listener[];

const EventTargetBase = function EventTargetBase(
	this: {unused?: undefined},
): void {
	// Never reached. JavaScriptCore leaves room for six fields in an object
	// whose constructor names none, and these need only their slots.
	if (new.target === undefined) {
		this.unused = undefined;
	}
} as unknown as new () => object;

EventTargetBase.prototype =
	Object.create(globalThis.EventTarget.prototype) as object;

/**
 * Runs `construct` so that the first event target it creates is built onto an
 * existing object, such as a realm's global. Until then, EventTarget extends
 * a base constructor that returns `target`. At other times the base is an
 * empty function.
 */
export function constructOnto<T>(target: object, construct: () => T): T {
	const OntoBase = function OntoBase(): object {
		Object.setPrototypeOf(EventTarget, EventTargetBase);
		return target;
	};
	OntoBase.prototype = EventTargetBase.prototype;
	Object.setPrototypeOf(EventTarget, OntoBase);
	try {
		return construct();
	} finally {
		Object.setPrototypeOf(EventTarget, EventTargetBase);
	}
}

// Types addEventListener the way lib.dom does for an interface with its own
// events.
export interface AddListener<Target, Events> {
	<K extends keyof Events>(
		type: K,
		listener: (this: Target, ev: Events[K]) => any,
		options?: boolean | globalThis.AddEventListenerOptions,
	): void;
	(
		type: string,
		listener: globalThis.EventListenerOrEventListenerObject,
		options?: boolean | globalThis.AddEventListenerOptions,
	): void;
}

export interface RemoveListener<Target, Events> {
	<K extends keyof Events>(
		type: K,
		listener: (this: Target, ev: Events[K]) => any,
		options?: boolean | globalThis.EventListenerOptions,
	): void;
	(
		type: string,
		listener: globalThis.EventListenerOrEventListenerObject,
		options?: boolean | globalThis.EventListenerOptions,
	): void;
}

// The engine checks this count to decide whether the terminal should
// report pointer motion. Motion reporting floods stdin, so it stays off
// until a listener can actually use the events.
export interface HoverListenerCount {
	count: number;
	onChange: (() => void) | null;
}

export interface Listener {
	// Stores the booleans below as bits. See defineFlags.
	flags: number;
	type: string;
	callback: globalThis.EventListenerOrEventListenerObject;
	capture: boolean;
	once: boolean;
	passive: boolean;
	removed: boolean;

	/** The hover count this listener is counted in, if any. */
	hoverCount?: HoverListenerCount;
}

export interface EventTargetSlots {
	listeners: Listener[];

	/** The document, for nodes and windows. */
	document?: Document;

	/** Null until an event handler is set, which is rare. */
	handlers: Map<string, EventHandlerRecord> | null;
	getTheParent(event: Event): EventTarget | null;
	hasActivationBehavior(): boolean;
	activationBehavior(event: Event, path: readonly PathItem[]): void;
	legacyPreActivationBehavior(): void;
	legacyCanceledActivationBehavior(): void;
}

export interface EventTarget {
	readonly [internals]: EventTargetSlots;
}

/** An event target: a listener list, and the parent dispatch walks to. */
export class EventTarget
	extends EventTargetBase
	implements globalThis.EventTarget {
	constructor() {
		super();
		seal(this, new.target, EventTarget);
	}

	addEventListener(
		type: string,
		callback: globalThis.EventListenerOrEventListenerObject | null,
		options?: boolean | globalThis.AddEventListenerOptions,
	): void;
	addEventListener(
		type: string,
		callback: globalThis.EventListenerOrEventListenerObject | null,
		options?: boolean | globalThis.AddEventListenerOptions,
	): void {
		const name = String(type);
		const listenerCallback = toEventListener(callback);
		const flat = flattenMore(options);
		if (flat.signal !== null && flat.signal.aborted) {
			return;
		}
		if (listenerCallback === null) {
			return;
		}
		const passive = flat.passive === null
			? getDefaultPassiveValue(name, this)
			: flat.passive;
		const slots = _(this);
		for (const existing of slots.listeners) {
			if (
				existing.type === name &&
				existing.callback === listenerCallback &&
				existing.capture === flat.capture
			) {
				return;
			}
		}
		const listener = new ListenerRecord(
			name,
			listenerCallback,
			flat.capture,
			flat.once,
			passive,
		);
		addListener(this, listener);
		countHoverListener(this, listener);
		if (flat.signal !== null) {
			addAbortAlgorithm(flat.signal, () => {
				removeListener(slots.listeners, listener);
			});
		}
	}

	removeEventListener(
		type: string,
		callback: globalThis.EventListenerOrEventListenerObject | null,
		options?: boolean | globalThis.EventListenerOptions,
	): void;
	removeEventListener(
		type: string,
		callback: globalThis.EventListenerOrEventListenerObject | null,
		options?: boolean | globalThis.EventListenerOptions,
	): void {
		const name = String(type);
		const listenerCallback = toEventListener(callback);
		const capture = flattenCapture(options);
		if (listenerCallback === null) {
			return;
		}
		const slots = _(this);
		for (const listener of slots.listeners) {
			if (
				listener.type === name &&
				listener.callback === listenerCallback &&
				listener.capture === capture
			) {
				removeListener(slots.listeners, listener);
				return;
			}
		}
	}

	dispatchEvent(event: Event): boolean {
		return dispatchFromOutside(this, event, false);
	}
}

defineSteps(EventTarget, {
	listeners: NO_LISTENERS,
	handlers: null,

	// A bare event target ends the path. A node returns its parent.
	getTheParent(_event: Event): EventTarget | null {
		return null;
	},

	hasActivationBehavior(): boolean {
		return false;
	},

	/** Runs after a click is dispatched. `path` is the click's event path. */
	activationBehavior(_event: Event, _path: readonly PathItem[]): void {},

	legacyPreActivationBehavior(): void {},

	legacyCanceledActivationBehavior(): void {},
});

declareSealedRoot(EventTarget);

export interface SealedAbortSignalSlots extends EventTargetSlots {
	aborted: boolean;
	abortReason: unknown;
	abortAlgorithms: Array<() => void>;
	// Used by AbortSignal.any(). A source keeps its dependents alive until it
	// aborts.
	dependentSignals: Set<SealedAbortSignal>;
	sourceSignals: Set<SealedAbortSignal> | null;
}

export interface SealedAbortSignal {
	readonly [internals]: SealedAbortSignalSlots;
}

/** DOM section 3.2: the signal an AbortController aborts. */
export class SealedAbortSignal extends EventTarget {
	declare onabort: ((this: SealedAbortSignal, event: Event) => unknown) | null;

	constructor() {
		super();
		if (!isInternalConstruction()) {
			throw new TypeError("Illegal constructor");
		}
		const slots = _(this);
		slots.aborted = false;
		slots.abortReason = undefined;
		slots.abortAlgorithms = [];
		slots.dependentSignals = new Set();
		slots.sourceSignals = null;
	}

	get aborted(): boolean {
		return _(this).aborted;
	}

	get reason(): unknown {
		return _(this).abortReason;
	}

	static abort(reason?: unknown): SealedAbortSignal {
		const signal = constructInternal(() => new SealedAbortSignal());
		signalAbort(signal, reason);
		return signal;
	}

	static timeout(milliseconds: number): SealedAbortSignal {
		const delay = Number(milliseconds);
		if (!Number.isFinite(delay) || delay < 0) {
			throw new TypeError("AbortSignal.timeout takes a time in milliseconds");
		}
		const signal = constructInternal(() => new SealedAbortSignal());
		const timer = setTimeout(() => {
			signalAbort(signal, domError("TimeoutError", "The signal timed out"));
		}, delay);
		// Don't keep the process alive for a pending timeout.
		(timer as {unref?(): void}).unref?.();
		return signal;
	}

	// DOM section 3.2: a dependent signal subscribes to its sources' own
	// sources, so chained any() calls don't form a chain of signals.
	static any(signals: Iterable<SealedAbortSignal>): SealedAbortSignal {
		const sources = [...signals];
		for (const source of sources) {
			if (!isAbortSignal(source)) {
				throw new TypeError("AbortSignal.any takes AbortSignals");
			}
		}
		const result = constructInternal(() => new SealedAbortSignal());
		for (const source of sources) {
			if (source.aborted) {
				signalAbort(result, source.reason);
				return result;
			}
		}
		const resultSlots = _(result);
		resultSlots.sourceSignals = new Set();
		for (const source of sources) {
			const sourceSlots = _(source);
			const roots = sourceSlots.sourceSignals ?? [source];
			for (const root of roots) {
				resultSlots.sourceSignals.add(root);
				_(root).dependentSignals.add(result);
			}
		}
		return result;
	}

	throwIfAborted(): void {
		const slots = _(this);
		if (slots.aborted) {
			throw slots.abortReason;
		}
	}
}

/** Whether `value` is one of this DOM's AbortSignals. */
function isAbortSignal(value: unknown): value is SealedAbortSignal {
	return (
		typeof value === "object" &&
		value !== null &&
		isSealed(value) &&
		_(value as SealedAbortSignal).abortAlgorithms !== undefined
	);
}

const runtimeSignalFollowers = new WeakMap<
	globalThis.AbortSignal,
	SealedAbortSignal
>();

function followRuntimeSignal(
	runtime: globalThis.AbortSignal,
): SealedAbortSignal {
	let signal = runtimeSignalFollowers.get(runtime);
	if (signal === undefined) {
		const controller = new SealedAbortController();
		signal = controller.signal;
		runtimeSignalFollowers.set(runtime, signal);
		if (runtime.aborted) {
			controller.abort(runtime.reason);
		} else {
			runtime.addEventListener(
				"abort",
				() => controller.abort(runtime.reason),
				{once: true},
			);
		}
	}
	return signal;
}

/** Runs `algorithm` when `signal` aborts, as the DOM's specs do. */
function addAbortAlgorithm(
	signal: SealedAbortSignal,
	algorithm: () => void,
): void {
	const slots = _(signal);
	if (!slots.aborted) {
		slots.abortAlgorithms.push(algorithm);
	}
}

// DOM section 3.2's signal abort: the signal and every signal that
// depends on it.
function signalAbort(signal: SealedAbortSignal, reason: unknown): void {
	const slots = _(signal);
	if (slots.aborted) {
		return;
	}
	const why = reason === undefined
		? domError("AbortError", "This operation was aborted")
		: reason;
	slots.aborted = true;
	slots.abortReason = why;
	const dependents: SealedAbortSignal[] = [];
	for (const dependent of slots.dependentSignals) {
		if (!dependent.aborted) {
			_(dependent).aborted = true;
			_(dependent).abortReason = why;
			dependents.push(dependent);
		}
	}
	slots.dependentSignals.clear();
	runAbortSteps(signal);
	for (const dependent of dependents) {
		runAbortSteps(dependent);
	}
}

function runAbortSteps(signal: SealedAbortSignal): void {
	const slots = _(signal);
	const algorithms = slots.abortAlgorithms;
	slots.abortAlgorithms = [];
	for (const algorithm of algorithms) {
		algorithm();
	}
	dispatch(signal, constructInternal(() => new Event("abort")));
}

export interface SealedAbortControllerSlots {
	controllerSignal: SealedAbortSignal;
}

export interface SealedAbortController {
	readonly [internals]: SealedAbortControllerSlots;
}

/** DOM section 3.1. */
export class SealedAbortController {
	constructor() {
		seal(this, new.target, SealedAbortController);
		_(this).controllerSignal = constructInternal(() => new SealedAbortSignal());
	}

	get signal(): SealedAbortSignal {
		return _(this).controllerSignal;
	}

	abort(reason?: unknown): void {
		signalAbort(_(this).controllerSignal, reason);
	}
}

declareSealedRoot(SealedAbortController);

Object.defineProperty(SealedAbortSignal.prototype, Symbol.toStringTag, {
	value: "AbortSignal",
	configurable: true,
});

Object.defineProperty(SealedAbortController.prototype, Symbol.toStringTag, {
	value: "AbortController",
	configurable: true,
});

export const AbortSignal = globalThis.AbortSignal;

export type AbortSignal = globalThis.AbortSignal;

function flattenMore(
	options: boolean | globalThis.AddEventListenerOptions | undefined,
): {
	capture: boolean;
	once: boolean;

	/**
	 * Null if not given. The default then depends on the event type and target.
	 */
	passive: boolean | null;
	signal: SealedAbortSignal | null;
} {
	if (
		options != null &&
		typeof options !== "object" &&
		typeof options !== "function"
	) {
		return {
			capture: Boolean(options),
			once: false,
			passive: null,
			signal: null,
		};
	}
	const dictionary = toDictionary<globalThis.AddEventListenerOptions>(
		options,
		"Listener options",
	);
	let signal: SealedAbortSignal | null = null;
	const given: unknown = dictionary.signal;
	if (given !== undefined) {
		if (isAbortSignal(given)) {
			signal = given;
		} else if (given instanceof AbortSignal) {
			signal = followRuntimeSignal(given);
		} else {
			throw new TypeError("A listener's signal must be an AbortSignal");
		}
	}
	return {
		capture: Boolean(dictionary.capture),
		once: Boolean(dictionary.once),
		passive: dictionary.passive === undefined
			? null
			: Boolean(dictionary.passive),
		signal,
	};
}

/** A capture-only options argument, for removeEventListener. */
function flattenCapture(
	options: boolean | globalThis.EventListenerOptions | undefined,
): boolean {
	if (
		options != null &&
		typeof options !== "object" &&
		typeof options !== "function"
	) {
		return Boolean(options);
	}
	return Boolean(
		toDictionary<globalThis.EventListenerOptions>(
			options,
			"Listener options",
		).capture,
	);
}

/** Convert a listener callback per Web IDL: null, or a callable object. */
function toEventListener(
	callback: unknown,
): globalThis.EventListenerOrEventListenerObject | null {
	if (callback == null) {
		return null;
	}
	if (typeof callback === "function" || typeof callback === "object") {
		return callback as globalThis.EventListenerOrEventListenerObject;
	}
	throw new TypeError("An event listener must be an object or a function");
}

// Listeners for scroll-blocking events are passive by default on the window,
// document, root element and body, so they can't block scrolling by accident.
function getDefaultPassiveValue(type: string, target: EventTarget): boolean {
	if (
		type !== "touchstart" &&
		type !== "touchmove" &&
		type !== "wheel" &&
		type !== "mousewheel"
	) {
		return false;
	}
	const {document} = _(target);
	return document !== undefined && (
		target === _(document).extra.defaultView ||
		target === (document as EventTarget) ||
		target === (document.documentElement as unknown as EventTarget | null) ||
		target === (document.body as unknown as EventTarget | null)
	);
}

export function addListener(target: EventTarget, listener: Listener): void {
	const targetSlots = _(target);
	if (targetSlots.listeners === NO_LISTENERS) {
		targetSlots.listeners = [];
	}
	targetSlots.listeners.push(listener);
}

/**
 * Remove a listener from a list and mark it so an in-progress dispatch skips
 * it.
 */
export function removeListener(
	listeners: Listener[],
	listener: Listener,
): void {
	listener.removed = true;
	const index = listeners.indexOf(listener);
	if (index !== -1) {
		listeners.splice(index, 1);
		if (listener.hoverCount !== undefined) {
			listener.hoverCount.count--;
			listener.hoverCount.onChange?.();
		}
	}
}

// Replaces a target inside a shadow tree with its host, repeatedly, until the
// other object can see it.
export function retarget(
	object: EventTarget | null,
	against: EventTarget,
): EventTarget | null {
	let current = object;
	for (;;) {
		if (!isNode(current)) {
			return current;
		}
		const root = getRoot(current);
		if (!isShadowRoot(root)) {
			return current;
		}
		// Uses shadow-including ancestry. If `against` is inside the target's
		// tree, even in a nested shadow tree, it can see the target, so there's
		// nothing to retarget.
		if (isNode(against) && isShadowIncludingInclusiveAncestor(root, against)) {
			return current;
		}
		current = _((root as DocumentFragment)).extra.host;
	}
}

function appendToPath(
	state: DispatchState,
	invocationTarget: EventTarget,
	shadowAdjustedTarget: EventTarget | null,
	relatedTarget: EventTarget | null,
	slotInClosedTree: boolean,
): void {
	const inShadowTree =
		isNode(invocationTarget) && isShadowRoot(getRoot(invocationTarget));
	const rootOfClosedTree =
		isShadowRoot(invocationTarget) &&
		_(invocationTarget).extra.shadowMode === "closed";
	if (state.path === NO_PATH) {
		state.path = [];
	}
	const item =
		spareItems.pop() ??
		{
			invocationTarget,
			invocationTargetInShadowTree: false,
			shadowAdjustedTarget: null,
			relatedTarget: null,
			rootOfClosedTree: false,
			slotInClosedTree: false,
		};
	item.invocationTarget = invocationTarget;
	item.invocationTargetInShadowTree = inShadowTree;
	item.shadowAdjustedTarget = shadowAdjustedTarget;
	item.relatedTarget = relatedTarget;
	item.rootOfClosedTree = rootOfClosedTree;
	item.slotInClosedTree = slotInClosedTree;
	state.path.push(item);
}

function recyclePath(path: PathItem[]): void {
	for (let index = 0; index < path.length; index++) {
		const item = path[index];
		item.invocationTarget = null as unknown as EventTarget;
		item.shadowAdjustedTarget = null;
		item.relatedTarget = null;
		spareItems.push(item);
	}
}

// Dispatches an event for dispatchEvent(), which passes `trusted` as false,
// or for dispatchAsUserAgent(), which passes true. dispatch() below (the
// spec's "fire an event") is trusted by default.
function dispatchFromOutside(
	target: EventTarget,
	event: Event,
	trusted: boolean,
): boolean {
	// Only this DOM's events have slots. An event of the runtime's is copied
	// and the copy is dispatched.
	const state = isSealed(event) ? _(event).state : undefined;
	if (state === undefined) {
		const given: unknown = event;
		if (given instanceof RuntimeEvent) {
			return dispatchRuntimeEvent(target, given, trusted);
		}
		throw new TypeError("dispatchEvent needs an Event");
	}
	if (state.dispatch || !state.initialized) {
		throw domError(
			"InvalidStateError",
			"That event is already being dispatched",
		);
	}
	return dispatch(target, event, trusted);
}

function dispatchRuntimeEvent(
	target: EventTarget,
	runtime: globalThis.Event,
	trusted: boolean,
): boolean {
	const init = {
		bubbles: runtime.bubbles,
		cancelable: runtime.cancelable,
		composed: runtime.composed,
	};
	const copy = "detail" in runtime
		? constructInternal(() =>
			new CustomEvent(runtime.type, {
				...init,
				detail: (runtime as globalThis.CustomEvent).detail,
			}),
		)
		: constructInternal(() => new Event(runtime.type, init));
	if (runtime.defaultPrevented) {
		copy.preventDefault();
	}
	const result = dispatchFromOutside(target, copy, trusted);
	if (copy.defaultPrevented) {
		runtime.preventDefault();
	}
	return result;
}

// Pressing only a modifier key doesn't activate the document.
const BARE_MODIFIER_KEYS = new Set([
	"Alt",
	"AltGraph",
	"CapsLock",
	"Control",
	"Fn",
	"FnLock",
	"Hyper",
	"Meta",
	"NumLock",
	"ScrollLock",
	"Shift",
	"Super",
	"Symbol",
	"SymbolLock",
]);

// Whether an event is an activation triggering input event. The list is the
// spec's, plus paste and the beforeinput that a paste's default action fires
// with the text.
function isActivationTriggering(
	event: {type: string; key?: string; inputType?: string},
): boolean {
	switch (event.type) {
		case "keydown":
			return event.key !== "Escape" && !BARE_MODIFIER_KEYS.has(event.key!);
		case "mousedown":
		case "mouseup":
		case "click":
		case "paste":
			return true;
		case "beforeinput":
			return event.inputType === "insertFromPaste";
		default:
			return false;
	}
}

// HTML leaves the transient activation duration to the user agent, "at
// most a few seconds". Browsers use about five.
const TRANSIENT_ACTIVATION_MS = 5000;

function isWindow(value: unknown): value is Window {
	if (typeof value !== "object" || value === null || !isSealed(value)) {
		return false;
	}
	const {document} = _(value as Window);
	return document !== undefined && _(document).extra.defaultView === value;
}

/** The document a user-agent dispatch counts its activation in. */
function getActivationDocument(target: EventTarget): Document | null {
	const shaped = target as {
		nodeType?: number;
		ownerDocument?: Document | null;
		document?: Document;
	};
	if (shaped.nodeType === DOCUMENT_NODE) {
		return target as unknown as Document;
	}
	return shaped.ownerDocument ?? shaped.document ?? null;
}

/**
 * Whether an activation-triggering event is being dispatched right now.
 * Stricter than transient activation: the clipboard uses it to only allow
 * writes during the user's gesture.
 */
export function isUserActive(document: Document): boolean {
	return (_(document).extra.activationDepth ?? 0) > 0;
}

/**
 * HTML's transient activation: the user acted on the document a moment
 * ago, or is acting on it now.
 */
export function hasTransientActivation(document: Document): boolean {
	if (isUserActive(document)) {
		return true;
	}
	const last = _(document).extra.lastActivation;
	return last !== undefined &&
		performance.now() - last <= TRANSIENT_ACTIVATION_MS;
}

/**
 * Dispatch a trusted event, as the user agent.
 *
 * The engine calls this when decoded terminal input, a viewport change or
 * a focus move becomes a DOM event. That covers everything the user or the
 * terminal caused, as opposed to events an application constructs and
 * dispatches itself. An activation-triggering event keeps user activation
 * open for as long as its dispatch runs, which the clipboard checks.
 */
export function dispatchAsUserAgent(
	target: globalThis.EventTarget,
	event: globalThis.Event,
): boolean {
	const document = getActivationDocument(target as EventTarget);
	if (document === null || !isActivationTriggering(event)) {
		return dispatchFromOutside(target as EventTarget, event as Event, true);
	}
	const extra = _(document).extra;
	extra.activationDepth = (extra.activationDepth ?? 0) + 1;
	extra.lastActivation = performance.now();
	try {
		return dispatchFromOutside(target as EventTarget, event as Event, true);
	} finally {
		extra.activationDepth--;
	}
}

// Dispatches an event. Builds the path once, from the target outward, then
// walks it for the capture and bubble phases. A path item with a
// shadow-adjusted target is a target of the event, so its listeners run in
// both phases even if the event doesn't bubble. The spec's legacy target
// override flag (for HTML's load event) isn't implemented. Trusted by
// default. click() passes false for its synthetic pointer event.
export function dispatch(
	target: EventTarget,
	event: Event,
	trusted = true,
): boolean {
	const eventSlots = _(event);
	const state = eventSlots.state;
	state.trusted = trusted;
	state.dispatch = true;
	const exchange = getSessionExchange(target);
	const originalRelatedTarget = state.relatedTarget;
	let activationTarget: EventTarget | null = null;
	let relatedTarget = retarget(state.relatedTarget, target);
	let clearTargets = false;
	if (target !== relatedTarget || target === state.relatedTarget) {
		let eventTarget = target;
		const isActivationEvent = eventSlots.isMouseEvent && event.type === "click";
		appendToPath(state, eventTarget, eventTarget, relatedTarget, false);
		// An assigned slottable's next target is its slot, and the slot's tree
		// may be closed to the tree the event started in. The slot's struct
		// records that so composedPath can count the boundary.
		let slottable: Node | null = isAssigned(eventTarget)
			? (eventTarget as Node)
			: null;
		let slotInClosedTree = false;
		if (isActivationEvent && _(eventTarget).hasActivationBehavior()) {
			activationTarget = eventTarget;
		}
		let parent = _(eventTarget).getTheParent(event);
		while (parent !== null) {
			if (slottable !== null) {
				slottable = null;
				const slotRoot = getRoot(parent as Node);
				if (
					isShadowRoot(slotRoot) && _(slotRoot).extra.shadowMode === "closed"
				) {
					slotInClosedTree = true;
				}
			}
			if (isAssigned(parent)) {
				slottable = parent as Node;
			}
			relatedTarget = retarget(state.relatedTarget, parent);
			// A window, or a node in the target's own tree or an enclosed one, is
			// added without a target. A parent outside the target's shadow tree
			// becomes the new target.
			if (
				!isNode(parent) ||
				(isNode(eventTarget) &&
					isShadowIncludingInclusiveAncestor(getRoot(eventTarget), parent))
			) {
				if (
					isActivationEvent &&
					event.bubbles &&
					activationTarget === null &&
					_(parent).hasActivationBehavior()
				) {
					activationTarget = parent;
				}
				appendToPath(state, parent, null, relatedTarget, slotInClosedTree);
			} else if (parent === relatedTarget) {
				parent = null;
			} else {
				eventTarget = parent;
				if (
					isActivationEvent &&
					activationTarget === null &&
					_(eventTarget).hasActivationBehavior()
				) {
					activationTarget = eventTarget;
				}
				appendToPath(
					state,
					parent,
					eventTarget,
					relatedTarget,
					slotInClosedTree,
				);
			}
			if (parent !== null) {
				parent = _(parent).getTheParent(event);
			}
			slotInClosedTree = false;
		}
		for (let index = state.path.length - 1; index >= 0; index--) {
			const struct = state.path[index];
			if (struct.shadowAdjustedTarget !== null) {
				if (isShadowRootTarget(struct.shadowAdjustedTarget)) {
					clearTargets = true;
				}
				if (isShadowRootTarget(struct.relatedTarget)) {
					clearTargets = true;
				}
				break;
			}
		}
		if (activationTarget !== null) {
			_(activationTarget).legacyPreActivationBehavior();
		}
		for (let index = state.path.length - 1; index >= 0; index--) {
			const struct = state.path[index];
			state.eventPhase = struct.shadowAdjustedTarget !== null
				? AT_TARGET
				: CAPTURING_PHASE;
			invokeListeners(event, index, true);
		}
		for (let index = 0; index < state.path.length; index++) {
			const struct = state.path[index];
			if (struct.shadowAdjustedTarget !== null) {
				state.eventPhase = AT_TARGET;
			} else {
				if (!event.bubbles) {
					continue;
				}
				state.eventPhase = BUBBLING_PHASE;
			}
			invokeListeners(event, index, false);
		}
	}
	state.eventPhase = NONE;
	state.currentTarget = null;
	const path = state.path;
	state.path = NO_PATH;
	state.dispatch = false;
	state.stopPropagation = false;
	state.stopImmediate = false;
	if (activationTarget !== null) {
		if (state.canceled) {
			_(activationTarget).legacyCanceledActivationBehavior();
		} else {
			_(activationTarget).activationBehavior(event, path);
		}
	}
	recyclePath(path);
	protectClipboardData(event);
	if (exchange !== null) {
		// The exchange's listeners get the original targets. The retargeted
		// values are restored after they run.
		const retargetedTarget = state.target;
		const retargetedRelatedTarget = state.relatedTarget;
		state.target = target;
		state.relatedTarget = originalRelatedTarget;
		deliverToSession(exchange, event);
		state.target = retargetedTarget;
		state.relatedTarget = retargetedRelatedTarget;
	}
	if (clearTargets) {
		state.target = null;
		state.relatedTarget = null;
	}
	return !state.canceled;
}

/** Whether a target is a node inside a shadow tree. */
function isShadowRootTarget(target: EventTarget | null): boolean {
	return isNode(target) && isShadowRoot(getRoot(target));
}

// Sets the event's target to the nearest adjusted target at or before this
// path item, so a listener on an ancestor sees the node the event was
// dispatched at. Then runs the item's listeners.
function invokeListeners(
	event: Event,
	index: number,
	capturing: boolean,
): void {
	const state = _(event).state;
	const struct = state.path[index];
	for (let i = index; i >= 0; i--) {
		const adjusted = state.path[i].shadowAdjustedTarget;
		if (adjusted !== null) {
			state.target = adjusted;
			break;
		}
	}
	state.relatedTarget = struct.relatedTarget;
	if (state.stopPropagation) {
		return;
	}
	state.currentTarget = struct.invocationTarget;
	// Copy the list, so a listener added during dispatch isn't called. An empty
	// list needs no copy.
	const own = _(struct.invocationTarget).listeners;
	if (own.length === 0) {
		return;
	}
	const listeners = own.slice();
	const inShadowTree = struct.invocationTargetInShadowTree;
	const found = innerInvoke(event, listeners, capturing, inShadowTree);
	if (!found && state.trusted) {
		const legacyType = LEGACY_EVENT_TYPES.get(event.type);
		if (legacyType !== undefined) {
			const originalType = event.type;
			setEventType(event, legacyType);
			innerInvoke(event, listeners, capturing, inShadowTree);
			setEventType(event, originalType);
		}
	}
}

// Runs the matching listeners. Returns whether there were any for this type.
// If not, the caller dispatches a trusted event again under its legacy type.
function innerInvoke(
	event: Event,
	listeners: Listener[],
	capturing: boolean,
	inShadowTree: boolean,
): boolean {
	const state = _(event).state;
	let found = false;
	for (let index = 0; index < listeners.length; index++) {
		const listener = listeners[index];
		if (listener.removed) {
			continue;
		}
		if (listener.type !== event.type) {
			continue;
		}
		found = true;
		if (capturing && !listener.capture) {
			continue;
		}
		if (!capturing && listener.capture) {
			continue;
		}
		if (listener.once) {
			const target = state.currentTarget as EventTarget;
			removeListener(_(target).listeners, listener);
		}
		if (listener.passive) {
			state.inPassiveListener = true;
		}
		const global = getListenerWindow(
			listener.callback,
			state.currentTarget as EventTarget,
		);
		const currentEvent = global === null ? undefined : _(global).currentEvent;
		if (global !== null && !inShadowTree) {
			_(global).currentEvent = event;
		}
		try {
			callListener(listener.callback, state.currentTarget, event);
		} catch (error) {
			reportError(
				error,
				state.currentTarget === null ? null : _(state.currentTarget).document,
			);
		}
		if (global !== null) {
			_(global).currentEvent = currentEvent;
		}
		state.inPassiveListener = false;
		if (state.stopImmediate) {
			break;
		}
	}
	return found;
}

// Returns the window whose `event` property is set while a listener runs.
// That is the window of the listener's realm. For a listener created in the
// engine's realm, it's the window of the target's document, or of the ambient
// document if the target has none.
function getListenerWindow(
	callback: unknown,
	target: EventTarget,
): Window | null {
	const realm = getFunctionRealm(callback);
	const document = realm === null
		? _(target).document ?? getAmbientDocument()
		: realm.document as Document | null;
	return document === null
		? null
		: _(document).extra.defaultView as Window | null;
}

function getSessionExchange(target: EventTarget): EventTarget | null {
	const {document} = _(target);
	if (document === undefined) {
		return null;
	}
	const attached = getAttachedDocument(document);
	return attached === undefined ? null : _(attached).extra.exchange;
}

// Every dispatched event reaches the exchange's listeners after its path,
// regardless of bubbles, composed, or stopPropagation().
function deliverToSession(exchange: EventTarget, event: Event): void {
	const state = _(event).state;
	state.currentTarget = exchange;
	const listeners = _(exchange).listeners.slice();
	innerInvoke(event, listeners, true, false);
	state.stopImmediate = false;
	innerInvoke(event, listeners, false, false);
	state.stopImmediate = false;
	state.currentTarget = null;
}

// For an object callback, handleEvent is looked up at call time. A
// listener runs in the realm it was made in, a frame's or the engine's.
function callListener(
	callback: globalThis.EventListenerOrEventListenerObject,
	thisArg: EventTarget | null,
	event: Event,
): void {
	if (typeof callback === "function") {
		callInRealm(callback, thisArg, event);
		return;
	}
	const handleEvent = (callback as {handleEvent?: unknown}).handleEvent;
	if (typeof handleEvent !== "function") {
		throw new TypeError("An event listener object needs a handleEvent method");
	}
	callInRealm(handleEvent as (event: Event) => void, callback, event);
}

// HTML's "report an exception". Fires an error event at the document's window
// first, and stops if a handler cancels it. Otherwise the error goes to the
// engine rendering the document, because the runtime would print over its
// terminal. With no engine, the runtime reports it.
export function reportError(
	error: unknown,
	document: Document | null = null,
): void {
	const view = document === null
		? null
		: _(document).extra.defaultView as Window | null;
	if (view !== null && _(view).reportingError !== true) {
		const event = constructInternal(() =>
			new ErrorEvent("error", {
				cancelable: true,
				message: error instanceof Error ? error.message : String(error),
				error,
			}),
		);
		_(view).reportingError = true;
		try {
			dispatch(view, event);
		} finally {
			_(view).reportingError = false;
		}
		if (event.defaultPrevented) {
			return;
		}
	}
	// A document that isn't rendered, such as one made with DOMParser or
	// createHTMLDocument, reports to the engine of the window whose script is
	// running.
	const ambient = getAmbientDocument();
	const attached =
		(document === null ? undefined : getAttachedDocument(document)) ??
		(ambient === null ? undefined : getAttachedDocument(ambient));
	if (attached !== undefined) {
		_(attached).extra.reportUncaught(error);
		return;
	}
	const report = (globalThis as {reportError?: (e: unknown) => void})
		.reportError;
	if (report) {
		report(error);
	} else {
		console.error(error);
	}
}

function isAssigned(target: EventTarget | null): boolean {
	return (
		isNode(target) &&
		isSlottable(target) &&
		_((target as Slottable)).assignedSlot !== null
	);
}

interface ToggleEventInit extends EventInit {
	oldState?: string;
	newState?: string;
	source?: Element | null;
}

interface ToggleEventSlots extends EventSlots {
	oldState: string;
	newState: string;
	source: Element | null;
}

export interface ToggleEvent {
	readonly [internals]: ToggleEventSlots;
}

export class ToggleEvent extends Event {
	constructor(type: string, eventInitDict: ToggleEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<ToggleEventInit>(eventInitDict, "An event init");
		const slots = _(this);
		slots.oldState = String(init.oldState ?? "");
		slots.newState = String(init.newState ?? "");
		slots.source = init.source ?? null;
	}

	get oldState(): string {
		return _(this).oldState;
	}

	get newState(): string {
		return _(this).newState;
	}

	// Retargeted per HTML: if the invoker is in a shadow tree the listener
	// can't see into, this returns its host.
	get source(): Element | null {
		return retarget(
			_(this).source,
			this.currentTarget as EventTarget,
		) as Element |
			null;
	}
}

interface CommandEventInit extends EventInit {
	source?: Element | null;
	command?: string;
}

interface CommandEventSlots extends EventSlots {
	source: Element | null;
	command: string;
}

export interface CommandEvent {
	readonly [internals]: CommandEventSlots;
}

export class CommandEvent extends Event {
	constructor(type: string, eventInitDict: CommandEventInit = {}) {
		super(type, eventInitDict);
		const init = toDictionary<CommandEventInit>(eventInitDict, "An event init");
		const slots = _(this);
		slots.source = init.source ?? null;
		slots.command = String(init.command ?? "");
	}

	get source(): Element | null {
		return retarget(
			_(this).source,
			this.currentTarget as EventTarget,
		) as Element |
			null;
	}

	get command(): string {
		return _(this).command;
	}
}
