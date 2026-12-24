/**
 * Event, and the event interfaces that need nothing else of the DOM.
 */
import type {
	DispatchState,
	EventInit,
	EventSlots,
	EventTarget,
	PathItem,
} from "../dom.ts";
import type {TerminalTransport} from "../exchange.ts";
import {defineFlags} from "../flags.ts";
import {_, declareSealedRoot, type internals, isSealed} from "../slots.ts";
import {queueMicrotask} from "../timers.ts";
import {seal} from "../webidl.ts";
import {
	isInternalConstruction,
	toDictionary,
	toUnsignedLong,
	toUnsignedShort,
	toUSVString,
} from "./conversions.ts";
import {domError} from "./errors.ts";

interface CustomEventInit<T = any> extends EventInit {
	detail?: T;
}

export const NONE = 0;
export const CAPTURING_PHASE = 1;
export const AT_TARGET = 2;
export const BUBBLING_PHASE = 3;

// An event's path is emptied once it is dispatched, and its items, let go
// of their targets, serve the next dispatch.
export const NO_PATH: PathItem[] = Object.freeze([]) as unknown as PathItem[];

// The spec's internal slots and flags, kept in one object behind a module
// symbol because dispatch is a module function that reads and writes them
// for every target in the path.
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

// Deno's Event constructor writes a toStringTag onto each event, which a
// read-only one on a subclass's prototype refuses.
const runtimeTagsEvents =
	probeRuntimeEvent(RuntimeEvent, false) === null &&
	probeRuntimeEvent(RuntimeEvent, true) !== null;

// "construct": the runtime's constructor builds this DOM's events, which
// its own dispatchEvent then takes. "untrusted": the same, but it fixes
// isTrusted to false, so the events the engine fires skip it, as Bun's
// does. "chain": only the prototypes chain to the runtime's.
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

// lib.dom's Event, less the members dispatch owns, which are typed against
// this DOM's EventTarget. A type only: an Event's prototype is Object's.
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

	// The members that dispatch owns (the path and the flags listeners set)
	// come from the state this DOM keeps, or from the runtime's while the
	// runtime dispatches the event.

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

// The class a subclass of Event extends: the runtime's same-named class
// when the runtime builds this DOM's events, so its instances are the
// runtime's too, and this DOM's Event otherwise.
function getEventBase(Runtime: object | undefined): typeof Event {
	const base = Runtime as typeof globalThis.Event | undefined;
	return constructsRuntimeEvents &&
			getRuntimeEventSupport(base) === runtimeEventSupport &&
			!keepsOwnFields(base!)
		? base as unknown as typeof Event
		: Event;
}

// Whether the runtime's class keeps its state in fields of the event's
// own, as Deno's MessageEvent keeps data and origin, which its constructor
// would write over the attributes the class here defines, and throw. Only
// isTrusted is the object's own in every browser.
function keepsOwnFields(base: typeof globalThis.Event): boolean {
	try {
		return Object.getOwnPropertyNames(new base("probe"))
			.some((name) => name !== "isTrusted");
	} catch (_err) {
		// One the runtime cannot make is no base either.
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

// Service Workers' extendable and fetch events, which a TermDOM dispatches
// at itself for each load a document asks for.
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

// Service Workers section 4.4.1: an event is active while it is dispatched, or
// while a promise it was given is pending.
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
 * The terminal's cell measured at another size, dispatched at the TermDOM:
 * one cell in the terminal's pixels, as measureCell() reports it. A font
 * zoom is the usual cause, and so is the first answer after attach() when
 * it differs from the size assumed until then.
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
 * The page moved to another entry of its own document's history,
 * dispatched at the TermDOM: by pushState() or replaceState(), by
 * following a link to a fragment or setting location.hash, or by a
 * navigation a navigate listener intercepted. A replace changes the
 * current entry; otherwise the page added one after it, and the entries
 * that were ahead of the current one are gone. The state is what
 * history.state now holds, which traverse() takes back. Going back and
 * forward between entries fires none.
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
 * The page called history.back(), forward() or go() for an entry the
 * document does not have, dispatched at the TermDOM in a task after the
 * call. The delta counts entries from the current one, and 0 asks for a
 * reload no navigate listener intercepted or canceled. The TermDOM goes
 * between the document's own entries itself, so this is an entry before
 * or after them that only the embedder knows, such as another page's.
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
 * A load the document's markup asks for, dispatched at the TermDOM as a
 * Service Worker's fetch event is at its global scope. A listener answers
 * it with respondWith(), which stops the other listeners. One that calls
 * preventDefault() without answering fails the load.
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
	 * Answer the request, during the event. Response.error(), a promise
	 * that rejects, or a value that is not a Response fails it as a
	 * network error does.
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
 * An <embed type="application/x-pty"> starting, dispatched at the TermDOM
 * as a load is in a fetch event. A listener that calls preventDefault()
 * runs the program on `transport`, and the ptyEmbeds option decides the
 * embeds none takes.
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
 * An embedded program asking for the clipboard, dispatched at its embed.
 * A listener answers with respondWith(), which stops the other
 * listeners. Unanswered, the program is told nothing.
 */
export class PTYClipboardReadEvent extends Event {
	constructor(type: string, init?: EventInit) {
		super(type, init);
		_(this).answer = null;
	}

	/** Answer the program, during the event. A rejection tells it nothing. */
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

// ErrorEvent and MessageEvent build on this DOM's Event, which builds on
// the runtime's where it can. Node loads its own two with its fetch, 3 MB
// a process, the first time either is read.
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

// Nothing in a terminal posts one yet, but the interface is a constructor
// authors can call and createEvent can name, so it is implemented fully.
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

// There is no storage area in a terminal, but the interface is a
// constructor authors can call and createEvent can name.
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
