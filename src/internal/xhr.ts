/**
 * XMLHttpRequest (https://xhr.spec.whatwg.org/), over the loader a
 * window's fetch() uses: an asynchronous request is checked against the
 * document's policy and offered to the TermDOM's "fetch" listeners, as
 * any load is. A synchronous one is checked here and waits on another
 * thread, which no listener hears.
 */
import {
	constructInternal,
	dispatchAsUserAgent,
	Document,
	domError,
	Event,
	type EventSlots,
	EventTarget,
	type EventTargetSlots,
	installEventHandler,
	parseHTMLDocument,
	parseXMLDocument,
} from "./dom.ts";
import {
	getDocumentLoader,
	getSyncDocumentLoader,
	type SyncLoad,
} from "./resources.ts";
import {_, implementsInterface, type internals} from "./slots.ts";
import {clearTimeout, setTimeout} from "./timers.ts";
import {
	type Constructor,
	getActiveRealm,
	type Realm,
	runInRealm,
} from "./webidl.ts";

interface ProgressEventSlots extends EventSlots {
	lengthComputable: boolean;
	loaded: number;
	total: number;
}

export interface ProgressEvent {
	readonly [internals]: ProgressEventSlots;
}

export class ProgressEvent extends Event {
	constructor(type: string, eventInitDict: ProgressEventInit = {}) {
		super(type, eventInitDict);
		const init = (eventInitDict ?? {}) as ProgressEventInit;
		const slots = _(this);
		slots.lengthComputable = Boolean(init.lengthComputable);
		slots.loaded = toProgress(init.loaded);
		slots.total = toProgress(init.total);
	}

	get lengthComputable(): boolean {
		return _(this).lengthComputable;
	}

	get loaded(): number {
		return _(this).loaded;
	}

	get total(): number {
		return _(this).total;
	}
}

function toProgress(value: unknown): number {
	if (value === undefined) {
		return 0;
	}
	const number = Number(value);
	if (!Number.isFinite(number)) {
		throw new TypeError("A progress event's amounts are finite numbers");
	}
	return number;
}

Object.defineProperty(ProgressEvent.prototype, Symbol.toStringTag, {
	value: "ProgressEvent",
	configurable: true,
});

const HANDLERS = [
	"onloadstart",
	"onprogress",
	"onabort",
	"onerror",
	"onload",
	"ontimeout",
	"onloadend",
];

export class XMLHttpRequestEventTarget extends EventTarget {}

for (const name of HANDLERS) {
	installEventHandler(XMLHttpRequestEventTarget.prototype, name);
}

Object.defineProperty(XMLHttpRequestEventTarget.prototype, Symbol.toStringTag, {
	value: "XMLHttpRequestEventTarget",
	configurable: true,
});

export class XMLHttpRequestUpload extends XMLHttpRequestEventTarget {}

Object.defineProperty(XMLHttpRequestUpload.prototype, Symbol.toStringTag, {
	value: "XMLHttpRequestUpload",
	configurable: true,
});

const UNSENT = 0;
const OPENED = 1;
const HEADERS_RECEIVED = 2;
const LOADING = 3;
const DONE = 4;

const RESPONSE_TYPES = new Set([
	"",
	"arraybuffer",
	"blob",
	"document",
	"json",
	"text",
]);

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const FORBIDDEN_METHODS = new Set(["CONNECT", "TRACE", "TRACK"]);
const NORMALIZED_METHODS = new Set([
	"DELETE",
	"GET",
	"HEAD",
	"OPTIONS",
	"POST",
	"PUT",
]);

// Fetch's forbidden request-headers, which are the user agent's to set.
const FORBIDDEN_HEADERS = new Set([
	"accept-charset",
	"accept-encoding",
	"access-control-request-headers",
	"access-control-request-method",
	"connection",
	"content-length",
	"cookie",
	"cookie2",
	"date",
	"dnt",
	"expect",
	"host",
	"keep-alive",
	"origin",
	"referer",
	"set-cookie",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
	"via",
]);
const METHOD_OVERRIDE_HEADERS = new Set([
	"x-http-method",
	"x-http-method-override",
	"x-method-override",
]);

function isForbiddenHeader(name: string, value: string): boolean {
	const lower = name.toLowerCase();
	if (
		FORBIDDEN_HEADERS.has(lower) ||
		lower.startsWith("proxy-") ||
		lower.startsWith("sec-")
	) {
		return true;
	}
	return METHOD_OVERRIDE_HEADERS.has(lower) &&
		value
			.split(",")
			.some((method) => FORBIDDEN_METHODS.has(method.trim().toUpperCase()));
}

interface MIMEType {
	essence: string;
	charset: string | null;
	text: string;
}

function parseMIMEType(text: string | null): MIMEType | null {
	if (text === null) {
		return null;
	}
	const [essence, ...parameters] = text.split(";");
	const match = /^\s*([^\s/]+)\/([^\s/]+)\s*$/.exec(essence);
	if (match === null || !TOKEN.test(match[1]) || !TOKEN.test(match[2])) {
		return null;
	}
	let charset: string | null = null;
	for (const parameter of parameters) {
		const pair = /^\s*charset\s*=\s*"?([^";]*)"?\s*$/i.exec(parameter);
		if (pair !== null && charset === null) {
			charset = pair[1];
		}
	}
	return {
		essence: `${match[1]}/${match[2]}`.toLowerCase(),
		charset,
		text: text.trim(),
	};
}

interface Run {
	controller: AbortController;
	timer: ReturnType<typeof setTimeout> | null;
	started: number;
}

interface XMLHttpRequestSlots extends EventTargetSlots {
	document: Document | null;
	realm: Realm | null;
	readyState: number;
	sendFlag: boolean;
	sync: boolean;
	method: string;
	url: URL | null;
	requestHeaders: Array<[string, string]>;
	withCredentials: boolean;
	timeout: number;
	responseType: XMLHttpRequestResponseType;
	overrideMIME: MIMEType | null;
	upload: XMLHttpRequestUpload;
	uploadComplete: boolean;
	uploadListener: boolean;
	// The request in flight, whose answers count only while it is this one.
	run: Run | null;
	status: number;
	statusText: string;
	responseURL: string;
	responseHeaders: Headers | null;
	chunks: Uint8Array[];
	received: number;
	bytes: Uint8Array<ArrayBuffer> | null;
	text: string | null;
	// The response as its type's object, made once. Undefined until then.
	object: unknown;
}

// The document of the window whose constructor is running.
let constructingDocument: Document | null = null;

export interface XMLHttpRequest {
	readonly [internals]: XMLHttpRequestSlots;
}

export class XMLHttpRequest extends XMLHttpRequestEventTarget {
	static readonly UNSENT = UNSENT;
	static readonly OPENED = OPENED;
	static readonly HEADERS_RECEIVED = HEADERS_RECEIVED;
	static readonly LOADING = LOADING;
	static readonly DONE = DONE;

	declare readonly UNSENT: 0;
	declare readonly OPENED: 1;
	declare readonly HEADERS_RECEIVED: 2;
	declare readonly LOADING: 3;
	declare readonly DONE: 4;
	declare onreadystatechange: ((event: globalThis.Event) => unknown) | null;

	constructor() {
		super();
		const slots = _(this);
		const realm = getActiveRealm();
		slots.realm = realm;
		slots.document =
			constructingDocument ??
			(realm?.document as Document | null | undefined) ??
			null;
		slots.readyState = UNSENT;
		slots.sendFlag = false;
		slots.sync = false;
		slots.method = "GET";
		slots.url = null;
		slots.requestHeaders = [];
		slots.withCredentials = false;
		slots.timeout = 0;
		slots.responseType = "";
		slots.overrideMIME = null;
		slots.upload = new XMLHttpRequestUpload();
		slots.uploadComplete = false;
		slots.uploadListener = false;
		slots.run = null;
		clearResponse(slots);
	}

	get readyState(): number {
		return _(this).readyState;
	}

	get timeout(): number {
		return _(this).timeout;
	}

	set timeout(value: number) {
		const slots = _(this);
		if (slots.sync) {
			throw domError(
				"InvalidAccessError",
				"A synchronous request takes no timeout",
			);
		}
		slots.timeout = Math.max(0, Math.trunc(Number(value)) || 0);
		if (slots.run !== null) {
			armTimeout(this, slots.run);
		}
	}

	get withCredentials(): boolean {
		return _(this).withCredentials;
	}

	set withCredentials(value: boolean) {
		const slots = _(this);
		if (
			(slots.readyState !== UNSENT && slots.readyState !== OPENED) ||
			slots.sendFlag
		) {
			throw domError("InvalidStateError", "The request is already sent");
		}
		slots.withCredentials = Boolean(value);
	}

	get upload(): XMLHttpRequestUpload {
		return _(this).upload;
	}

	get responseURL(): string {
		return _(this).responseURL;
	}

	get status(): number {
		return _(this).status;
	}

	get statusText(): string {
		return _(this).statusText;
	}

	get responseType(): XMLHttpRequestResponseType {
		return _(this).responseType;
	}

	set responseType(value: XMLHttpRequestResponseType) {
		const slots = _(this);
		const type = String(value);
		// A value that is no response type is ignored, as Web IDL has it.
		if (!RESPONSE_TYPES.has(type)) {
			return;
		}
		if (slots.readyState === LOADING || slots.readyState === DONE) {
			throw domError("InvalidStateError", "The response is already loading");
		}
		if (slots.sync) {
			throw domError(
				"InvalidAccessError",
				"A synchronous request takes no response type",
			);
		}
		slots.responseType = type as XMLHttpRequestResponseType;
	}

	get response(): unknown {
		const slots = _(this);
		if (slots.responseType === "" || slots.responseType === "text") {
			return getText(slots);
		}
		if (slots.readyState !== DONE || slots.responseHeaders === null) {
			return null;
		}
		if (slots.object !== undefined) {
			return slots.object;
		}
		const bytes = getBytes(slots);
		switch (slots.responseType) {
			case "arraybuffer":
				slots.object = bytes.buffer.byteLength === bytes.byteLength
					? bytes.buffer
					: bytes.slice().buffer;
				break;
			case "blob":
				slots.object = new Blob(
					[bytes],
					{type: getFinalMIME(slots)?.text ?? ""},
				);
				break;
			case "json":
				try {
					slots.object = JSON.parse(new TextDecoder().decode(bytes));
				} catch (_err) {
					slots.object = null;
				}
				break;
			default:
				slots.object = getDocument(slots);
		}
		return slots.object;
	}

	get responseText(): string {
		const slots = _(this);
		if (slots.responseType !== "" && slots.responseType !== "text") {
			throw domError(
				"InvalidStateError",
				`The response is "${slots.responseType}", not text`,
			);
		}
		return getText(slots);
	}

	get responseXML(): globalThis.Document | null {
		const slots = _(this);
		if (slots.responseType !== "" && slots.responseType !== "document") {
			throw domError(
				"InvalidStateError",
				`The response is "${slots.responseType}", not a document`,
			);
		}
		if (slots.readyState !== DONE || slots.responseHeaders === null) {
			return null;
		}
		if (slots.object === undefined) {
			slots.object = getDocument(slots);
		}
		return slots.object as globalThis.Document | null;
	}

	open(
		method: string,
		url: string | URL,
		async = true,
		username: string | null = null,
		password: string | null = null,
	): void {
		const slots = _(this);
		let name = String(method);
		if (!TOKEN.test(name)) {
			throw domError("SyntaxError", `"${name}" is not a method`);
		}
		const upper = name.toUpperCase();
		if (FORBIDDEN_METHODS.has(upper)) {
			throw domError("SecurityError", `${name} is not a method a page may use`);
		}
		if (NORMALIZED_METHODS.has(upper)) {
			name = upper;
		}
		let parsed: URL;
		try {
			parsed = new URL(String(url), slots.document?.baseURI);
		} catch (_err) {
			throw domError("SyntaxError", `"${String(url)}" is not a URL`);
		}
		// With two arguments the request is asynchronous and the URL keeps
		// its own credentials.
		const sync = arguments.length > 2 && !async;
		if (arguments.length > 2 && parsed.host !== "") {
			if (username != null) {
				parsed.username = String(username);
			}
			if (password != null) {
				parsed.password = String(password);
			}
		}
		if (sync && (slots.timeout !== 0 || slots.responseType !== "")) {
			throw domError(
				"InvalidAccessError",
				"A synchronous request takes no timeout and no response type",
			);
		}
		stop(slots);
		slots.sendFlag = false;
		slots.uploadListener = false;
		slots.method = name;
		slots.url = parsed;
		slots.sync = sync;
		slots.requestHeaders = [];
		clearResponse(slots);
		if (slots.readyState !== OPENED) {
			slots.readyState = OPENED;
			fire(this, "readystatechange");
		}
	}

	setRequestHeader(name: string, value: string): void {
		const slots = _(this);
		if (slots.readyState !== OPENED || slots.sendFlag) {
			throw domError("InvalidStateError", "The request is not open");
		}
		const header = String(name);
		const text = String(value).replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, "");
		if (!TOKEN.test(header) || /[\0\n\r]/.test(text)) {
			throw domError("SyntaxError", `"${header}" is not a header to set`);
		}
		if (isForbiddenHeader(header, text)) {
			return;
		}
		const existing = slots.requestHeaders.find(([current]) =>
			current.toLowerCase() === header.toLowerCase(),
		);
		if (existing === undefined) {
			slots.requestHeaders.push([header, text]);
		} else {
			existing[1] += `, ${text}`;
		}
	}

	send(body: Document | XMLHttpRequestBodyInit | null = null): void {
		const slots = _(this);
		if (slots.readyState !== OPENED || slots.sendFlag) {
			throw domError("InvalidStateError", "The request is not open");
		}
		let content: unknown = slots.method === "GET" || slots.method === "HEAD"
			? null
			: body;
		const headers = slots.requestHeaders.map(
			([name, value]): [string, string] => [name, value],
		);
		const typed = headers.some(([name]) =>
			name.toLowerCase() === "content-type",
		);
		if (content != null && implementsInterface(content, Document)) {
			const document = content as unknown as globalThis.Document;
			content = document.documentElement?.outerHTML ?? "";
			if (!typed) {
				headers.push([
					"Content-Type",
					`${
						document.contentType === "text/html" ? "text/html" : "application/xml"
					};charset=UTF-8`,
				]);
			}
		} else if (
			content != null &&
			typeof content !== "string" &&
			!(content instanceof Blob) &&
			!(content instanceof FormData) &&
			!(content instanceof URLSearchParams) &&
			!(content instanceof ArrayBuffer) &&
			!ArrayBuffer.isView(content)
		) {
			content = String(content);
		}
		// Stated here, since not every runtime's Request works it out.
		const type = typeof content === "string"
			? "text/plain;charset=UTF-8"
			: content instanceof URLSearchParams
				? "application/x-www-form-urlencoded;charset=UTF-8"
				: content instanceof Blob && !(content instanceof FormData)
					? content.type
					: "";
		if (
			type !== "" &&
			!headers.some(([name]) => name.toLowerCase() === "content-type")
		) {
			headers.push(["Content-Type", type]);
		}
		slots.uploadComplete = content == null;
		slots.uploadListener = hasListeners(slots.upload);
		slots.sendFlag = true;
		if (slots.sync) {
			sendSync(this, headers, (content ?? null) as BodyInit | null);
		} else {
			sendAsync(this, headers, (content ?? null) as BodyInit | null);
		}
	}

	abort(): void {
		const slots = _(this);
		stop(slots);
		if (
			(slots.readyState === OPENED && slots.sendFlag) ||
			slots.readyState === HEADERS_RECEIVED ||
			slots.readyState === LOADING
		) {
			fail(this, "abort");
		}
		if (slots.readyState === DONE) {
			slots.readyState = UNSENT;
			clearResponse(slots);
		}
	}

	getResponseHeader(name: string): string | null {
		const headers = _(this).responseHeaders;
		const header = String(name);
		if (
			headers === null || !TOKEN.test(header) || /^set-cookie2?$/i.test(header)
		) {
			return null;
		}
		return headers.get(header);
	}

	getAllResponseHeaders(): string {
		const headers = _(this).responseHeaders;
		if (headers === null) {
			return "";
		}
		// In the order of their names in upper case, as the standard sorts.
		const upper = (name: string) => name.toUpperCase();
		return [...headers]
			.filter(([name]) => !/^set-cookie2?$/i.test(name))
			.sort(([a], [b]) =>
				upper(a) < upper(b) ? -1 : upper(a) > upper(b) ? 1 : 0,
			)
			.map(([name, value]) => `${name.toLowerCase()}: ${value}\r\n`)
			.join("");
	}

	// eslint-disable-next-line acrocase/acrocase
	overrideMimeType(mime: string): void {
		const slots = _(this);
		if (slots.readyState === LOADING || slots.readyState === DONE) {
			throw domError("InvalidStateError", "The response is already loading");
		}
		slots.overrideMIME =
			parseMIMEType(String(mime)) ??
			{
				essence: "application/octet-stream",
				charset: null,
				text: "application/octet-stream",
			};
	}
}

installEventHandler(XMLHttpRequest.prototype, "onreadystatechange");

for (const [name, value] of [
	["UNSENT", UNSENT],
	["OPENED", OPENED],
	["HEADERS_RECEIVED", HEADERS_RECEIVED],
	["LOADING", LOADING],
	["DONE", DONE],
] as const) {
	Object.defineProperty(XMLHttpRequest.prototype, name, {
		value,
		enumerable: true,
	});
}

Object.defineProperty(XMLHttpRequest.prototype, Symbol.toStringTag, {
	value: "XMLHttpRequest",
	configurable: true,
});

/**
 * A window's XMLHttpRequest, whose requests are its document's: they
 * resolve against it and load as it loads. `base` is the interface the
 * window's realm has.
 */
export function createWindowXMLHttpRequest(
	document: Document,
	base: Constructor,
): Constructor {
	const constructor = function XMLHttpRequest(this: unknown): unknown {
		if (new.target === undefined) {
			throw new TypeError(
				"Failed to construct 'XMLHttpRequest': Please use the 'new' operator, this DOM object constructor cannot be called as a function.",
			);
		}
		const before = constructingDocument;
		constructingDocument = document;
		try {
			return Reflect.construct(
				base,
				[],
				new.target === constructor ? base : new.target,
			);
		} finally {
			constructingDocument = before;
		}
	} as unknown as Constructor;
	Object.defineProperty(constructor, "prototype", {value: base.prototype});
	Object.setPrototypeOf(constructor, Object.getPrototypeOf(base));
	for (const [name, value] of [
		["UNSENT", UNSENT],
		["OPENED", OPENED],
		["HEADERS_RECEIVED", HEADERS_RECEIVED],
		["LOADING", LOADING],
		["DONE", DONE],
	] as const) {
		Object.defineProperty(constructor, name, {value, enumerable: true});
	}
	return constructor;
}

function hasListeners(target: EventTarget): boolean {
	return _(target).listeners.length > 0;
}

function clearResponse(slots: XMLHttpRequestSlots): void {
	slots.status = 0;
	slots.statusText = "";
	slots.responseURL = "";
	slots.responseHeaders = null;
	slots.chunks = [];
	slots.received = 0;
	slots.bytes = null;
	slots.text = null;
	slots.object = undefined;
}

// Ends the request in flight without a word to the page.
function stop(slots: XMLHttpRequestSlots): void {
	const run = slots.run;
	if (run === null) {
		return;
	}
	slots.run = null;
	if (run.timer !== null) {
		clearTimeout(run.timer);
	}
	run.controller.abort();
}

function getView(slots: XMLHttpRequestSlots): Record<string, unknown> | null {
	return slots.document === null
		? null
		: _(slots.document).extra.defaultView as Record<string, unknown> | null;
}

function dispatch(
	xhr: XMLHttpRequest,
	target: EventTarget,
	event: Event,
): void {
	runInRealm(_(xhr).realm, () => {
		dispatchAsUserAgent(
			target as unknown as globalThis.EventTarget,
			event as unknown as globalThis.Event,
		);
	});
}

function fire(xhr: XMLHttpRequest, type: string): void {
	const slots = _(xhr);
	const Type = (getView(slots)?.Event ?? Event) as typeof Event;
	dispatch(
		xhr,
		xhr,
		runInRealm(slots.realm, () => constructInternal(() => new Type(type))),
	);
}

function fireProgress(
	xhr: XMLHttpRequest,
	target: EventTarget,
	type: string,
	loaded: number,
	total: number,
): void {
	const slots = _(xhr);
	const Type =
		(getView(slots)?.ProgressEvent ?? ProgressEvent) as typeof ProgressEvent;
	dispatch(
		xhr,
		target,
		runInRealm(slots.realm, () =>
			constructInternal(() =>
				new Type(type, {lengthComputable: total > 0, loaded, total}),
			),
		),
	);
}

// The standard's request error steps, for "error", "abort" and "timeout".
function fail(xhr: XMLHttpRequest, type: string): void {
	const slots = _(xhr);
	stop(slots);
	slots.readyState = DONE;
	slots.sendFlag = false;
	clearResponse(slots);
	fire(xhr, "readystatechange");
	if (!slots.uploadComplete) {
		slots.uploadComplete = true;
		if (slots.uploadListener) {
			fireProgress(xhr, slots.upload, type, 0, 0);
			fireProgress(xhr, slots.upload, "loadend", 0, 0);
		}
	}
	fireProgress(xhr, xhr, type, 0, 0);
	fireProgress(xhr, xhr, "loadend", 0, 0);
}

function armTimeout(xhr: XMLHttpRequest, run: Run): void {
	const slots = _(xhr);
	if (run.timer !== null) {
		clearTimeout(run.timer);
		run.timer = null;
	}
	if (slots.timeout === 0) {
		return;
	}
	run.timer = setTimeout(() => {
		if (slots.run === run) {
			fail(xhr, "timeout");
		}
	}, Math.max(0, run.started + slots.timeout - performance.now()));
}

function getBodyLength(body: BodyInit | null): number {
	if (typeof body === "string") {
		return new TextEncoder().encode(body).length;
	}
	if (body instanceof Blob) {
		return body.size;
	}
	if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
		return body.byteLength;
	}
	return 0;
}

function sendAsync(
	xhr: XMLHttpRequest,
	headers: Array<[string, string]>,
	body: BodyInit | null,
): void {
	const slots = _(xhr);
	const run: Run = {
		controller: new AbortController(),
		timer: null,
		started: performance.now(),
	};
	slots.run = run;
	const sent = getBodyLength(body);
	fireProgress(xhr, xhr, "loadstart", 0, 0);
	if (!slots.uploadComplete && slots.uploadListener) {
		fireProgress(xhr, slots.upload, "loadstart", 0, sent);
	}
	// A listener may have aborted the request or opened another.
	if (slots.run !== run || slots.readyState !== OPENED || !slots.sendFlag) {
		return;
	}
	armTimeout(xhr, run);
	const view = getView(slots);
	const loader = view === null ? null : getDocumentLoader(view);
	const load = async (): Promise<void> => {
		if (loader === null) {
			throw new TypeError("The request has no window to load in");
		}
		const response = await loader(
			slots.document!,
			new Request(slots.url!, {
				method: slots.method,
				headers,
				body,
				credentials: slots.withCredentials ? "include" : "same-origin",
				signal: run.controller.signal,
			}),
			{initiator: null},
		);
		if (slots.run !== run) {
			await response.body?.cancel().catch(() => {});
			return;
		}
		if (!slots.uploadComplete) {
			slots.uploadComplete = true;
			if (slots.uploadListener) {
				fireProgress(xhr, slots.upload, "progress", sent, sent);
				fireProgress(xhr, slots.upload, "load", sent, sent);
				fireProgress(xhr, slots.upload, "loadend", sent, sent);
			}
		}
		slots.status = response.status;
		slots.statusText = response.statusText;
		slots.responseURL = stripFragment(response.url || slots.url!.href);
		slots.responseHeaders = response.headers;
		slots.readyState = HEADERS_RECEIVED;
		fire(xhr, "readystatechange");
		// An encoded body's length is not the one the header gives.
		const total = response.headers.has("content-encoding")
			? 0
			: Number(response.headers.get("content-length")) || 0;
		const reader = response.body?.getReader();
		while (reader !== undefined && slots.run === run) {
			const {done, value} = await reader.read();
			if (slots.run !== run) {
				await reader.cancel().catch(() => {});
				break;
			}
			if (done) {
				break;
			}
			if (value.length === 0) {
				continue;
			}
			slots.chunks.push(value);
			slots.received += value.length;
			slots.bytes = null;
			slots.text = null;
			slots.readyState = LOADING;
			fire(xhr, "readystatechange");
			if (slots.run === run) {
				fireProgress(xhr, xhr, "progress", slots.received, total);
			}
		}
		if (slots.run !== run) {
			return;
		}
		fireProgress(xhr, xhr, "progress", slots.received, total);
		if (slots.run !== run) {
			return;
		}
		finish(xhr, total);
	};
	load().catch(() => {
		if (slots.run === run) {
			fail(xhr, "error");
		}
	});
}

function stripFragment(url: string): string {
	const hash = url.indexOf("#");
	return hash === -1 ? url : url.slice(0, hash);
}

function finish(xhr: XMLHttpRequest, total: number): void {
	const slots = _(xhr);
	const run = slots.run;
	slots.run = null;
	if (run !== null && run.timer !== null) {
		clearTimeout(run.timer);
	}
	slots.readyState = DONE;
	slots.sendFlag = false;
	fire(xhr, "readystatechange");
	fireProgress(xhr, xhr, "load", slots.received, total);
	fireProgress(xhr, xhr, "loadend", slots.received, total);
}

function escapeFieldName(name: string): string {
	return name.replace(/\r\n|\r|\n/g, "%0D%0A").replace(/"/g, "%22");
}

// A body the other thread can be handed, which is not every kind: a form
// is written out as multipart/form-data here.
function toSyncBody(
	body: BodyInit | null,
): {body: ArrayBuffer | Blob | null; type: string | null} {
	if (body === null) {
		return {body: null, type: null};
	}
	const encode = (text: string): ArrayBuffer =>
		new TextEncoder().encode(text).buffer as ArrayBuffer;
	if (typeof body === "string") {
		return {body: encode(body), type: null};
	}
	if (body instanceof URLSearchParams) {
		return {body: encode(String(body)), type: null};
	}
	if (body instanceof FormData) {
		const boundary =
			`----TermDOMFormBoundary${Math.random().toString(36).slice(2)}`;
		const parts: Array<string | Blob> = [];
		let files = false;
		for (const [name, value] of body) {
			let part =
				`--${boundary}\r\nContent-Disposition: form-data; ` +
				`name="${escapeFieldName(name)}"`;
			if (typeof value === "string") {
				part += `\r\n\r\n${value.replace(/\r\n|\r|\n/g, "\r\n")}\r\n`;
				parts.push(part);
			} else {
				files = true;
				part +=
					`; filename="${escapeFieldName(value.name)}"\r\n` +
					`Content-Type: ${value.type || "application/octet-stream"}\r\n\r\n`;
				parts.push(part, value, "\r\n");
			}
		}
		parts.push(`--${boundary}--\r\n`);
		return {
			body: files ? new Blob(parts) : encode(parts.join("")),
			type: `multipart/form-data; boundary=${boundary}`,
		};
	}
	if (body instanceof Blob) {
		return {body, type: null};
	}
	if (ArrayBuffer.isView(body)) {
		return {
			body: new Uint8Array(
				body.buffer as ArrayBuffer,
				body.byteOffset,
				body.byteLength,
			).slice().buffer,
			type: null,
		};
	}
	return {body: (body as ArrayBuffer).slice(0), type: null};
}

function sendSync(
	xhr: XMLHttpRequest,
	headers: Array<[string, string]>,
	body: BodyInit | null,
): void {
	const slots = _(xhr);
	const view = getView(slots);
	const loader = view === null ? null : getSyncDocumentLoader(view);
	slots.uploadComplete = true;
	try {
		if (loader === null) {
			throw new TypeError("The request has no window to load in");
		}
		const content = toSyncBody(body);
		if (
			content.type !== null &&
			!headers.some(([name]) => name.toLowerCase() === "content-type")
		) {
			headers.push(["Content-Type", content.type]);
		}
		const load: SyncLoad = {
			url: slots.url!.href,
			method: slots.method,
			headers,
			body: content.body,
			credentials: slots.withCredentials ? "include" : "same-origin",
		};
		const response = loader(slots.document!, load);
		const responseHeaders = new Headers();
		for (const [name, value] of response.headers) {
			responseHeaders.append(name, value);
		}
		slots.status = response.status;
		slots.statusText = response.statusText;
		slots.responseURL = stripFragment(response.url);
		slots.responseHeaders = responseHeaders;
		slots.chunks = [response.body];
		slots.received = response.body.length;
	} catch (error) {
		slots.readyState = DONE;
		slots.sendFlag = false;
		clearResponse(slots);
		throw (error as {name?: unknown} | null)?.name === "TimeoutError"
			? domError("TimeoutError", "The request took too long")
			: domError("NetworkError", `${slots.url!.href} did not load`);
	}
	finish(xhr, 0);
}

function getBytes(slots: XMLHttpRequestSlots): Uint8Array<ArrayBuffer> {
	if (slots.bytes === null) {
		const bytes = new Uint8Array(slots.received);
		let offset = 0;
		for (const chunk of slots.chunks) {
			bytes.set(chunk, offset);
			offset += chunk.length;
		}
		slots.bytes = bytes;
		slots.chunks = [bytes];
	}
	return slots.bytes;
}

function getFinalMIME(slots: XMLHttpRequestSlots): MIMEType | null {
	return slots.overrideMIME ??
		parseMIMEType(slots.responseHeaders?.get("content-type") ?? null);
}

function getText(slots: XMLHttpRequestSlots): string {
	if (
		(slots.readyState !== LOADING && slots.readyState !== DONE) ||
		slots.responseHeaders === null
	) {
		return "";
	}
	if (slots.text === null) {
		let decoder: TextDecoder;
		try {
			decoder = new TextDecoder(getFinalMIME(slots)?.charset ?? "utf-8");
		} catch (_err) {
			decoder = new TextDecoder();
		}
		slots.text = decoder.decode(getBytes(slots));
	}
	return slots.text;
}

function getDocument(slots: XMLHttpRequestSlots): globalThis.Document | null {
	const mime = getFinalMIME(slots);
	const essence = mime?.essence ?? "text/xml";
	const html = essence === "text/html";
	const xml =
		essence === "text/xml" ||
		essence === "application/xml" ||
		essence.endsWith("+xml");
	// HTML parses only where the page asked for a document.
	if (slots.received === 0 || (html ? slots.responseType === "" : !xml)) {
		return null;
	}
	let decoder: TextDecoder;
	try {
		decoder = new TextDecoder(mime?.charset ?? "utf-8");
	} catch (_err) {
		decoder = new TextDecoder();
	}
	const source = decoder.decode(getBytes(slots));
	return runInRealm(slots.realm, () => {
		if (html) {
			return parseHTMLDocument(source, slots.responseURL, false, null);
		}
		const document = parseXMLDocument(source, essence);
		return document.documentElement?.localName === "parsererror"
			? null
			: document;
	}) as unknown as globalThis.Document | null;
}
