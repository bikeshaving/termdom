/**
 * Loading what a document's markup asks for, such as an <img>'s source,
 * in the order Fetch takes a browser's loads. The document's Content
 * Security Policy decides whether a load may be made at all. One it
 * allows goes to the TermDOM's "fetch" listeners as a FetchEvent, which
 * answer it as a Service Worker does, and to the network when none does.
 * Each redirect is checked against the policy again and followed on the
 * network. Only a document that is itself a file: URL loads file: URLs.
 */
import {
	createFetchEvent,
	getFetchResponse,
	getMetaPolicyTexts,
	setRequestDestination,
} from "./dom.ts";
import {splitOnASCIIWhitespace} from "./text.ts";
import {runInRealm} from "./webidl.ts";

// A load goes to the global fetch, so a program that replaces it to mock
// the network is heard, except where installGlobals() has put a window's
// own there, which would call itself; then it goes to the runtime's.
const runtimeFetch = globalThis.fetch.bind(globalThis);
const windowFetches = new WeakSet<object>();

export function setWindowFetch(fetcher: typeof fetch): typeof fetch {
	windowFetches.add(fetcher);
	return fetcher;
}

/**
 * How a window's documents make requests: offered to its TermDOM's fetch
 * listeners and sent to the network, under its policy. A frame's window
 * makes them as the window it is in does.
 */
export type DocumentLoader = (
	document: Document,
	request: Request,
	context: RequestContext,
) => Promise<Response>;

const documentLoaders = new WeakMap<object, DocumentLoader>();

export function setDocumentLoader(
	window: object,
	loader: DocumentLoader,
): void {
	documentLoaders.set(window, loader);
}

export function getDocumentLoader(window: object): DocumentLoader | null {
	return documentLoaders.get(window) ?? null;
}

/**
 * A window's fetch, which resolves a relative URL against `document`, as
 * a browser's does, and makes the request through `loader`.
 */
export function createWindowFetch(
	document: Document,
	loader: DocumentLoader,
): typeof fetch {
	return setWindowFetch(async (input: RequestInfo | URL, init?: RequestInit) =>
		loader(
			document,
			input instanceof Request && init === undefined
				? input
				: new Request(
					typeof input === "string" ? new URL(input, document.baseURI) : input,
					init,
				),
			{initiator: null},
		));
}

export function isWindowFetch(value: unknown): boolean {
	return typeof value === "function" && windowFetches.has(value);
}

// The schemes a load goes to the runtime's fetch for. The runtime may
// answer others, such as Bun's s3: with the program's own credentials, or
// blob: from the program's own URL.createObjectURL().
const FETCHED_SCHEMES = new Set(["http:", "https:", "data:", "file:"]);

function networkFetch(request: Request): Promise<Response> {
	if (!FETCHED_SCHEMES.has(new URL(request.url).protocol)) {
		return Promise.reject(
			new TypeError(`${request.url} is not a URL TermDOM fetches`),
		);
	}
	const current = globalThis.fetch;
	return isWindowFetch(current) ? runtimeFetch(request) : current(request);
}

export {
	CellChangeEvent,
	type CellChangeEventInit,
	ExtendableEvent,
	FetchEvent,
	type FetchEventInit,
} from "./dom.ts";

/** What a load knows of what asked for it. */
interface RequestContext {
	// The element that asked, where a policy violation is reported.
	initiator: Element | null;
}

/** How a document's loads are answered, by the TermDOM that draws it. */
export type ResourceLoader = (
	request: Request,
	context: RequestContext,
) => Promise<Response>;

/** What a TermDOM decides a document's loads by. */
export interface RequestPolicy {
	// The program's policy, or the default that allows nothing. A page's
	// own meta tags are read with each request and can only narrow it.
	policies: readonly ContentSecurityPolicy[];
	// Tells of a load a policy blocked.
	violate(at: EventTarget, init: SecurityPolicyViolationEventInit): void;
	// Takes the work a listener asked the TermDOM to wait for.
	extend(promise: Promise<unknown>): void;
	// Aborted when the TermDOM is disposed, after which nothing loads.
	signal: AbortSignal;
}

const offered = new WeakSet<Request>();
let offering = 0;

const REDIRECT_LIMIT = 20;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

// The request headers that identify the program to a server, which a
// redirect to another origin does not carry along.
const CREDENTIAL_HEADERS = ["authorization", "cookie", "proxy-authorization"];

/**
 * Settle a load the document's markup asks for: checked against the
 * document's policies, offered to `target`'s "fetch" listeners, and sent
 * to the network when none answers. A redirect, from a listener or the
 * network, is checked again and followed on the network, as Fetch follows
 * one without its Service Worker.
 */
export async function answerRequest(
	target: EventTarget,
	document: Document,
	request: Request,
	context: RequestContext,
	policy: RequestPolicy,
): Promise<Response> {
	policy.signal.throwIfAborted();
	const destination = request.destination;
	checkRequest(document, request, new URL(request.url), 0, context, policy);
	// A listener's own fetch, made as it answers or of the request it was
	// given, goes to the network, as a Service Worker's does, instead of
	// back to the listener.
	let response = offering > 0 || offered.has(request)
		? null
		: await dispatchFetchEvent(target, request, policy);
	if (response === null) {
		response = await networkFetch(new Request(request, {redirect: "manual"}));
	} else if (response.url !== "" && response.url !== request.url) {
		// A listener's response that came from somewhere, such as its own
		// fetch(event.request), is checked where it ended up, as Fetch checks
		// a Service Worker's response against the page's policy.
		const final = new URL(response.url);
		try {
			if (response.redirected) {
				checkRedirectScheme(request, final);
			}
			checkRequest(
				document,
				request,
				final,
				response.redirected ? 1 : 0,
				context,
				policy,
			);
		} catch (error) {
			await response.body?.cancel().catch(() => {});
			throw error;
		}
	}
	let current = new URL(response.url || request.url);
	const headers = new Headers(request.headers);
	for (let redirects = 1; isRedirect(response); redirects++) {
		await response.body?.cancel().catch(() => {});
		if (request.redirect !== "follow") {
			throw new TypeError(`${request.url} redirects`);
		}
		if (redirects > REDIRECT_LIMIT) {
			throw new TypeError(`${request.url} redirects too many times`);
		}
		const from = current;
		current = new URL(response.headers.get("location")!, current);
		checkRedirectScheme(request, current);
		checkRequest(document, request, current, redirects, context, policy);
		// Fetch's HTTP-redirect fetch: what the program wrote for one origin
		// is not handed to the next, and stays off for the hops after it.
		if (current.origin !== from.origin) {
			for (const name of CREDENTIAL_HEADERS) {
				headers.delete(name);
			}
		}
		const next = new Request(current, {
			headers,
			signal: request.signal,
			redirect: "manual",
		});
		setRequestDestination(next, destination);
		response = await networkFetch(next);
	}
	if (response.type === "error") {
		throw new TypeError("The request was refused");
	}
	return response;
}

/**
 * One hop of a synchronous load, as it is posted to the thread that
 * answers it while the page's thread waits. The answer goes in `buffer`,
 * which grows to hold it: four 32-bit integers, then the head, then the
 * body. The integers are the state (0 while the page waits, 1 once
 * answered, 2 on failure), the status, and the byte lengths of the head
 * and of the body. The head is UTF-8 JSON, `{statusText, url, headers}`,
 * its headers a list of `[name, value]`. The answerer writes all of it,
 * then moves the state from 0 with `Atomics.compareExchange()`, and calls
 * `Atomics.notify()` when it did. A state that was no longer 0 means the
 * page gave up. A redirect is answered as it came, not followed.
 */
export interface SyncLoadRequest {
	type: "syncload";
	url: string;
	method: string;
	headers: Array<[string, string]>;
	body: ArrayBuffer | Blob | null;
	credentials: RequestCredentials;

	/** How many milliseconds the page still waits. */
	timeout: number;
	buffer: SharedArrayBuffer;
}

/** What a synchronous load is posted to: a worker, or a port to one. */
export interface SyncLoader {
	postMessage(message: SyncLoadRequest): void;
}

export interface SyncLoad {
	url: string;
	method: string;
	headers: Array<[string, string]>;
	body: ArrayBuffer | Blob | null;
	credentials: RequestCredentials;
}

export interface SyncResponse {
	status: number;
	statusText: string;
	url: string;
	headers: Array<[string, string]>;
	body: Uint8Array<ArrayBuffer>;
}

export type SyncDocumentLoader = (
	document: Document,
	load: SyncLoad,
) => SyncResponse;

const syncDocumentLoaders = new WeakMap<object, SyncDocumentLoader>();

export function setSyncDocumentLoader(
	window: object,
	loader: SyncDocumentLoader,
): void {
	syncDocumentLoaders.set(window, loader);
}

export function getSyncDocumentLoader(
	window: object,
): SyncDocumentLoader | null {
	return syncDocumentLoaders.get(window) ?? null;
}

export const SYNC_LOAD_TIMEOUT_MS = 30_000;
export const MAX_SYNC_BODY_BYTES = 64 << 20;
const MAX_SYNC_HEAD_BYTES = 1 << 20;
const SYNC_HEADER_BYTES = 16;
const SYNC_WORKER_START_MS = 10_000;
// What describes a body, which goes when a redirect drops the body.
const BODY_HEADERS = [
	"content-encoding",
	"content-language",
	"content-location",
	"content-type",
];

interface WorkerThread extends SyncLoader {
	unref(): void;
	terminate(): unknown;
	on(type: "error" | "exit", listener: () => void): void;
}

// The thread a synchronous load goes to the network on. It is carried
// as source, so it starts wherever this module ends up, a bundle
// included. It sets `workerData.ready` once it listens, so the page can
// tell a worker that never started, and answers as SyncLoadRequest says.
const SYNC_WORKER_SOURCE = `
const {parentPort, workerData} = require("node:worker_threads");
const HEADER_BYTES = 16;
const encoder = new TextEncoder();
async function write(load, state) {
	const buffer = load.buffer;
	const response = await fetch(load.url, {
		method: load.method,
		headers: load.headers,
		body: load.body,
		credentials: load.credentials,
		redirect: "manual",
		signal: AbortSignal.timeout(load.timeout),
	});
	const head = encoder.encode(JSON.stringify({
		statusText: response.statusText,
		url: response.url,
		headers: [...response.headers],
	}));
	const room = buffer.maxByteLength - HEADER_BYTES - head.length;
	const chunks = [];
	let length = 0;
	const reader = response.body ? response.body.getReader() : null;
	while (reader !== null) {
		const {done, value} = await reader.read();
		if (done) {
			break;
		}
		length += value.length;
		if (length > room) {
			await reader.cancel().catch(() => {});
			throw new RangeError("The response is too large");
		}
		chunks.push(value);
	}
	buffer.grow(HEADER_BYTES + head.length + length);
	const bytes = new Uint8Array(buffer);
	bytes.set(head, HEADER_BYTES);
	let offset = HEADER_BYTES + head.length;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.length;
	}
	state[1] = response.status;
	state[2] = head.length;
	state[3] = length;
}
parentPort.on("message", async (load) => {
	const state = new Int32Array(load.buffer, 0, 4);
	let outcome = 1;
	try {
		await write(load, state);
	} catch (_err) {
		outcome = 2;
	}
	if (Atomics.compareExchange(state, 0, 0, outcome) === 0) {
		Atomics.notify(state, 0);
	}
});
const ready = new Int32Array(workerData.ready);
Atomics.store(ready, 0, 1);
Atomics.notify(ready, 0);
`;

let syncWorker: WorkerThread | null = null;
// False for good once a worker fails to start.
let syncWorkersWork = true;

function canWait(): boolean {
	return typeof SharedArrayBuffer === "function" &&
		typeof Atomics === "object" &&
		typeof Atomics.wait === "function";
}

// The thread that answers from the network, started with the first load.
function getSyncWorker(): SyncLoader {
	if (syncWorker !== null) {
		return syncWorker;
	}
	const {process} =
		globalThis as {process?: {getBuiltinModule?: (id: string) => unknown}};
	const threads = typeof process?.getBuiltinModule === "function"
		? process.getBuiltinModule("node:worker_threads") as {Worker: new (
			source: string,
			options: {eval: true; workerData: unknown},
		) => WorkerThread;} | undefined
		: undefined;
	if (!syncWorkersWork || threads == null) {
		throw new TypeError("This runtime has no thread to load on");
	}
	const ready = new Int32Array(new SharedArrayBuffer(4));
	let worker: WorkerThread;
	try {
		worker = new threads.Worker(SYNC_WORKER_SOURCE, {
			eval: true,
			workerData: {ready: ready.buffer},
		});
	} catch (error) {
		syncWorkersWork = false;
		throw error;
	}
	const forget = () => {
		if (syncWorker === worker) {
			syncWorker = null;
		}
	};
	worker.on("error", forget);
	worker.on("exit", forget);
	worker.unref();
	if (Atomics.wait(ready, 0, 0, SYNC_WORKER_START_MS) === "timed-out") {
		syncWorkersWork = false;
		void worker.terminate();
		throw new TypeError("The thread to load on did not start");
	}
	syncWorker = worker;
	return worker;
}

function loadHop(
	loader: SyncLoader,
	load: SyncLoad,
	deadline: number,
): SyncResponse {
	// A whole number, which AbortSignal.timeout() needs.
	const timeout = Math.ceil(deadline - performance.now());
	if (timeout <= 0) {
		throw new DOMException("The request took too long", "TimeoutError");
	}
	const buffer = new (SharedArrayBuffer as new (
		length: number,
		options: {maxByteLength: number},
	) => SharedArrayBuffer & {growable?: boolean})(SYNC_HEADER_BYTES, {
		maxByteLength:
			SYNC_HEADER_BYTES + MAX_SYNC_HEAD_BYTES + MAX_SYNC_BODY_BYTES,
	});
	if (!buffer.growable) {
		throw new TypeError("This runtime's shared memory cannot grow");
	}
	const state = new Int32Array(buffer, 0, 4);
	loader.postMessage({type: "syncload", ...load, timeout, buffer});
	if (Atomics.wait(state, 0, 0, timeout) === "timed-out") {
		// Whoever answers late finds the state taken and writes nothing.
		if (Atomics.compareExchange(state, 0, 0, 3) === 0) {
			throw new DOMException("The request took too long", "TimeoutError");
		}
	}
	const headLength = state[2];
	const bodyLength = state[3];
	if (
		Atomics.load(state, 0) !== 1 ||
		headLength < 0 ||
		bodyLength < 0 ||
		headLength > MAX_SYNC_HEAD_BYTES ||
		bodyLength > MAX_SYNC_BODY_BYTES ||
		SYNC_HEADER_BYTES + headLength + bodyLength > buffer.byteLength
	) {
		throw new TypeError(`${load.url} did not load`);
	}
	// Copies, since what decodes text takes no shared memory.
	const bytes = new Uint8Array(buffer);
	const head = JSON.parse(
		new TextDecoder().decode(
			bytes.slice(SYNC_HEADER_BYTES, SYNC_HEADER_BYTES + headLength),
		),
	) as {statusText?: unknown; url?: unknown; headers?: unknown};
	const headers: Array<[string, string]> = [];
	if (Array.isArray(head.headers)) {
		for (const entry of head.headers) {
			if (Array.isArray(entry) && entry.length === 2) {
				headers.push([String(entry[0]), String(entry[1])]);
			}
		}
	}
	return {
		status: state[1],
		statusText: typeof head.statusText === "string" ? head.statusText : "",
		url: typeof head.url === "string" && head.url !== "" ? head.url : load.url,
		headers,
		body: bytes.slice(
			SYNC_HEADER_BYTES + headLength,
			SYNC_HEADER_BYTES + headLength + bodyLength,
		) as Uint8Array<ArrayBuffer>,
	};
}

/**
 * Settle a load while the page's thread waits, as a synchronous
 * XMLHttpRequest asks. It is checked against the document's policies
 * here, then posted to `loader`, or to TermDOM's own worker, which goes
 * to the network. No "fetch" listener hears it: a listener cannot run on
 * the thread that waits for it. Each redirect is checked and posted
 * again. Throws a TypeError for a load that fails and a TimeoutError
 * DOMException past SYNC_LOAD_TIMEOUT_MS.
 */
export function answerRequestSync(
	document: Document,
	load: SyncLoad,
	policy: RequestPolicy,
	loader: SyncLoader | null,
): SyncResponse {
	policy.signal.throwIfAborted();
	let current = new URL(load.url);
	if (!FETCHED_SCHEMES.has(current.protocol)) {
		throw new TypeError(`${load.url} is not a URL TermDOM fetches`);
	}
	// Stands for the load where the policy is asked: a fetch()'s, with no
	// destination.
	const request = new Request(current);
	const context = {initiator: null};
	checkRequest(document, request, current, 0, context, policy);
	if (!canWait()) {
		throw new TypeError("This runtime cannot wait on another thread");
	}
	const deadline = performance.now() + SYNC_LOAD_TIMEOUT_MS;
	const hop = {...load, headers: [...load.headers]};
	for (let redirects = 1; ; redirects++) {
		hop.url = current.href;
		const response = loadHop(loader ?? getSyncWorker(), hop, deadline);
		const location = response.headers.find(([name]) =>
			name.toLowerCase() === "location",
		);
		if (!REDIRECT_STATUSES.has(response.status) || location === undefined) {
			return response;
		}
		if (redirects > REDIRECT_LIMIT) {
			throw new TypeError(`${load.url} redirects too many times`);
		}
		const from = current;
		current = new URL(location[1], current);
		checkRedirectScheme(request, current);
		checkRequest(document, request, current, redirects, context, policy);
		const dropped = current.origin !== from.origin
			? [...CREDENTIAL_HEADERS]
			: [];
		// Fetch's HTTP-redirect fetch: a 303, and a POST's 301 or 302, go on
		// as a GET with no body.
		if (
			(response.status === 303 &&
				hop.method !== "GET" &&
				hop.method !== "HEAD") ||
			((response.status === 301 || response.status === 302) &&
				hop.method === "POST")
		) {
			hop.method = "GET";
			hop.body = null;
			dropped.push(...BODY_HEADERS);
		}
		hop.headers = hop.headers.filter(([name]) =>
			!dropped.includes(name.toLowerCase()),
		);
	}
}

// Fetch's "HTTP-redirect fetch": a redirect goes only to another HTTP(S)
// URL, never to a file, data: or anything the network does not serve.
function checkRedirectScheme(request: Request, url: URL): void {
	if (url.protocol !== "http:" && url.protocol !== "https:") {
		throw new TypeError(
			`${request.url} redirects to a URL that is not HTTP(S)`,
		);
	}
}

function isRedirect(response: Response): boolean {
	return REDIRECT_STATUSES.has(response.status) &&
		response.headers.has("location");
}

// Fetch's "should request be blocked", for the request's URL or a URL it
// was redirected to. As in a browser, a document that is not a file loads
// no file, about:blank included.
function checkRequest(
	document: Document,
	request: Request,
	url: URL,
	redirects: number,
	context: RequestContext,
	policy: RequestPolicy,
): void {
	const documentURL = new URL(document.URL);
	if (url.protocol === "file:" && documentURL.protocol !== "file:") {
		throw new TypeError("A document that is not a file cannot load a file");
	}
	const blocked = getBlockingDirective([
		...policy.policies,
		...getDocumentPolicies(document),
	], url, request.destination, getPolicyURL(document), redirects);
	if (blocked === null) {
		return;
	}
	const at = context.initiator?.isConnected ? context.initiator : document;
	// The URL the document asked for, never where it was redirected
	// (CSP3 §2.4.2), and only as much of it as a report may carry.
	policy.violate(at, {
		documentURI: stripURLForReport(new URL(document.URL)),
		blockedURI: stripURLForReport(new URL(request.url)),
		effectiveDirective: blocked.directive,
		originalPolicy: blocked.policy.text,
		disposition: "enforce",
		bubbles: true,
		composed: true,
	});
	throw new TypeError(
		`The Content Security Policy directive "${blocked.directive}" ` +
		`blocked ${stripURLForReport(new URL(request.url))}`,
	);
}

// An inline event handler runs only where the directive that governs it
// allows 'unsafe-inline', which a nonce or a hash in the same list cancels
// (CSP3 §6.7.3.3). One that does not run is reported.
const INLINE_HANDLER_DIRECTIVES = [
	"script-src-attr",
	"script-src",
	"default-src",
];
const NONCE_OR_HASH = /^'(?:nonce|sha256|sha384|sha512)-/i;

export function checkInlineHandler(
	document: Document,
	element: Element,
	policy: RequestPolicy,
): boolean {
	for (const stated of [...policy.policies, ...getDocumentPolicies(document)]) {
		const directive = INLINE_HANDLER_DIRECTIVES.find((name) =>
			stated.directives.has(name),
		);
		if (directive === undefined) {
			continue;
		}
		const sources = stated.directives.get(directive)!;
		if (
			sources.some((source) => source.toLowerCase() === "'unsafe-inline'") &&
			!sources.some((source) => NONCE_OR_HASH.test(source))
		) {
			continue;
		}
		policy.violate(element.isConnected ? element : document, {
			documentURI: stripURLForReport(new URL(document.URL)),
			blockedURI: "inline",
			effectiveDirective: "script-src-attr",
			originalPolicy: stated.text,
			disposition: "enforce",
			bubbles: true,
			composed: true,
		});
		return false;
	}
	return true;
}

/**
 * Whether the policies let an <embed> run its program. An object-src, or
 * a default-src without one, that matches nothing forbids it, as it
 * forbids plugins in a browser: 'none', or no source at all. A program
 * is not loaded from a URL, so no other source list says anything about
 * it. With "report", a forbidding policy also reports the violation.
 */
export function checkPlugin(
	element: Element,
	policy: RequestPolicy,
	violations: "report" | "silent",
): boolean {
	const document = element.ownerDocument;
	for (const stated of [...policy.policies, ...getDocumentPolicies(document)]) {
		const sources =
			stated.directives.get("object-src") ??
			stated.directives.get("default-src");
		if (
			sources === undefined ||
			sources.some((source) => source.toLowerCase() !== "'none'")
		) {
			continue;
		}
		if (violations === "silent") {
			return false;
		}
		policy.violate(element.isConnected ? element : document, {
			documentURI: stripURLForReport(new URL(document.URL)),
			blockedURI: "",
			effectiveDirective: "object-src",
			originalPolicy: stated.text,
			disposition: "enforce",
			bubbles: true,
			composed: true,
		});
		return false;
	}
	return true;
}

// CSP3 §5.4: a URL that is not HTTP(S) reports as its scheme alone, and
// one that is reports without its fragment and credentials.
function stripURLForReport(url: URL): string {
	if (url.protocol !== "http:" && url.protocol !== "https:") {
		return url.protocol.slice(0, -1);
	}
	const stripped = new URL(url);
	stripped.hash = "";
	stripped.username = "";
	stripped.password = "";
	return stripped.href;
}

// Service Workers' Handle Fetch, as far as a page's load needs it: the
// listener's response, or null when none answered and the load goes to
// the network.
async function dispatchFetchEvent(
	target: EventTarget,
	request: Request,
	policy: RequestPolicy,
): Promise<Response | null> {
	let resolveHandled!: () => void;
	let rejectHandled!: (error: DOMException) => void;
	const handled = new Promise<undefined>((resolve, reject) => {
		resolveHandled = () => resolve(undefined);
		rejectHandled = reject;
	});
	handled.catch(() => {});
	// The engine's own event, on the TermDOM, whatever frame asked.
	const event = runInRealm(null, () =>
		createFetchEvent(request, handled, (promise) => {
			policy.extend(promise);
		}),
	);
	offered.add(request);
	offering++;
	try {
		target.dispatchEvent(event);
	} finally {
		offering--;
	}
	const answer = getFetchResponse(event);
	if (answer === null) {
		if (event.defaultPrevented) {
			rejectHandled(new DOMException("The load was canceled", "NetworkError"));
			throw new TypeError("A fetch listener canceled the load");
		}
		resolveHandled();
		return null;
	}
	try {
		const response = await whileNotAborted(answer, request.signal);
		resolveHandled();
		return response;
	} catch (error) {
		rejectHandled(new DOMException("The load failed", "NetworkError"));
		throw error;
	}
}

// An answer still pending when its request is aborted, by a new source or
// the TermDOM's disposal, ends the load then, as Fetch ends a fetch
// whatever its Service Worker is doing.
function whileNotAborted<T>(
	promise: Promise<T>,
	signal: AbortSignal,
): Promise<T> {
	if (signal.aborted) {
		return Promise.reject(signal.reason);
	}
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(signal.reason);
		signal.addEventListener("abort", onAbort, {once: true});
		promise.then(resolve, reject).finally(() => {
			signal.removeEventListener("abort", onAbort);
		});
	});
}

// Parsed meta policies by their text, the oldest dropped past the limit,
// so that markup stating new ones can't grow the cache without end.
const META_POLICY_LIMIT = 256;
const metaPolicies = new Map<string, ContentSecurityPolicy>();

// The document a frame's document is shown in, or null.
function getEmbedder(document: Document): Document | null {
	const window = document.defaultView;
	return window === null ? null : window.frameElement?.ownerDocument ?? null;
}

// What 'self' is for a document: its URL, or for a frame's about:srcdoc
// or about:blank, that of the document it is in.
function getPolicyURL(document: Document): URL {
	let at = document;
	while (at.URL.startsWith("about:")) {
		const embedder = getEmbedder(at);
		if (embedder === null) {
			break;
		}
		at = embedder;
	}
	return new URL(at.URL);
}

// The <meta> policies of a document and of each document it is framed
// in. A meta policy cannot report, frame or sandbox, so those directives
// are dropped.
function getDocumentPolicies(document: Document): ContentSecurityPolicy[] {
	const texts: string[] = [];
	for (
		let at: Document | null = document; at !== null; at = getEmbedder(at)
	) {
		texts.push(...getMetaPolicyTexts(at));
	}
	return texts.map((content) => {
		let policy = metaPolicies.get(content);
		if (policy === undefined) {
			policy = parseContentSecurityPolicy(content);
			for (const directive of ["report-uri", "frame-ancestors", "sandbox"]) {
				policy.directives.delete(directive);
			}
			if (metaPolicies.size >= META_POLICY_LIMIT) {
				metaPolicies.delete(metaPolicies.keys().next().value!);
			}
			metaPolicies.set(content, policy);
		}
		return policy;
	});
}

// ---------------------------------------------------------------------------
// Content Security Policy (CSP3): which loads a document may make.

/** One parsed policy: each directive's source expressions, by name. */
interface ContentSecurityPolicy {
	text: string;
	directives: Map<string, string[]>;
}

/**
 * A serialized policy list, as a header or a meta tag carries it: policies
 * separated by commas, directives by semicolons (CSP3 §2.2.1). A directive
 * named twice keeps its first value.
 */
export function parseContentSecurityPolicies(
	serialized: string,
): ContentSecurityPolicy[] {
	return serialized.split(",").map(parseContentSecurityPolicy);
}

/**
 * Whether a policy lets no script run at all: its script-src, or its
 * default-src without one, is 'none'.
 */
export function forbidsScripts(policies: ContentSecurityPolicy[]): boolean {
	return policies.some((policy) => {
		const sources =
			policy.directives.get("script-src-attr") ??
			policy.directives.get("script-src") ??
			policy.directives.get("default-src");
		return sources !== undefined &&
			sources.length === 1 &&
			sources[0].toLowerCase() === "'none'";
	});
}

/** One serialized policy, as a meta tag carries it (CSP3 §2.2.1). */
function parseContentSecurityPolicy(text: string): ContentSecurityPolicy {
	const directives = new Map<string, string[]>();
	for (const token of text.split(";")) {
		const [name, ...values] = splitOnASCIIWhitespace(token);
		if (!name || !/^[a-zA-Z0-9-]+$/.test(name)) {
			continue;
		}
		const key = name.toLowerCase();
		if (!directives.has(key)) {
			directives.set(key, values.filter(Boolean));
		}
	}
	return {text: text.trim(), directives};
}

// The directive that governs a destination, and the one it falls back to.
const FETCH_DIRECTIVES: Partial<Record<RequestDestination, string>> = {
	"": "connect-src",
	image: "img-src",
	style: "style-src",
	font: "font-src",
	audio: "media-src",
	video: "media-src",
	track: "media-src",
};

/** The directive a policy enforces for a load, or null when none applies. */
function getEffectiveDirective(
	policy: ContentSecurityPolicy,
	destination: RequestDestination,
): string | null {
	// Deno's Request has no destination, which is a fetch()'s, "".
	const directive = FETCH_DIRECTIVES[destination ?? ""];
	if (directive !== undefined && policy.directives.has(directive)) {
		return directive;
	}
	return policy.directives.has("default-src") ? "default-src" : null;
}

/**
 * The first policy and directive that block a load of `url` for
 * `destination`, from a document at `self`, or null when every policy
 * allows it. `redirects` counts the redirects that led to `url`.
 */
export function getBlockingDirective(
	policies: readonly ContentSecurityPolicy[],
	url: URL,
	destination: RequestDestination,
	self: URL,
	redirects = 0,
): {policy: ContentSecurityPolicy; directive: string} | null {
	for (const policy of policies) {
		const directive = getEffectiveDirective(policy, destination);
		if (
			directive !== null &&
			!matchesSourceList(
				policy.directives.get(directive)!,
				url,
				self,
				redirects,
			)
		) {
			return {policy, directive};
		}
	}
	return null;
}

// CSP3 §6.7.2.6. An empty list, or one that is just 'none', matches nothing.
function matchesSourceList(
	sources: string[],
	url: URL,
	self: URL,
	redirects: number,
): boolean {
	return sources.some((source) => matchesSource(source, url, self, redirects));
}

const NETWORK_SCHEMES = new Set(["http", "https", "ws", "wss"]);

const SCHEME_SOURCE = /^([a-zA-Z][a-zA-Z0-9+.-]*):$/;
const HOST_SOURCE =
	/^(?:([a-zA-Z][a-zA-Z0-9+.-]*):\/\/)?(\*|(?:\*\.)?[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)(?::(\*|\d+))?(\/[^?#]*)?$/;

function matchesSource(
	source: string,
	url: URL,
	self: URL,
	redirects: number,
): boolean {
	const scheme = url.protocol.slice(0, -1);
	const selfScheme = self.protocol.slice(0, -1);
	const lower = source.toLowerCase();
	if (lower === "'self'") {
		return matchesSelf(url, self);
	}
	// Keywords, nonces and hashes govern scripts and styles, never a load.
	if (lower.startsWith("'")) {
		return false;
	}
	// A network scheme, or the document's own (§6.7.2.7, step 1).
	if (lower === "*") {
		return NETWORK_SCHEMES.has(scheme) || scheme === selfScheme;
	}
	const schemeSource = SCHEME_SOURCE.exec(source);
	if (schemeSource !== null) {
		return schemePartMatches(schemeSource[1].toLowerCase(), scheme);
	}
	const hostSource = HOST_SOURCE.exec(source);
	if (hostSource === null || url.host === "") {
		return false;
	}
	const [, sourceScheme, host, port, path] = hostSource;
	// Without a scheme, the document's own (§6.7.2.7, step 4). A document
	// not served over the network, as about:blank and file: are not, has no
	// network scheme to lend, so its host sources mean the network ones.
	if (sourceScheme !== undefined) {
		if (!schemePartMatches(sourceScheme.toLowerCase(), scheme)) {
			return false;
		}
	} else if (
		!schemePartMatches(selfScheme, scheme) &&
		!(!NETWORK_SCHEMES.has(selfScheme) && NETWORK_SCHEMES.has(scheme))
	) {
		return false;
	}
	if (!hostPartMatches(host.toLowerCase(), url.hostname.toLowerCase())) {
		return false;
	}
	if (!portPartMatches(port, url)) {
		return false;
	}
	// A redirect's target is matched without its path, which would tell
	// the page where a cross-origin redirect went (§6.7.2.5).
	return path === undefined || redirects > 0 || pathPartMatches(path, url);
}

// §6.7.2.8: a scheme matches itself and its secure counterpart, and ws
// matches the http schemes too.
function schemePartMatches(expression: string, scheme: string): boolean {
	return (
		expression === scheme ||
		(expression === "http" && scheme === "https") ||
		(expression === "ws" &&
			(scheme === "wss" || scheme === "http" || scheme === "https")) ||
		(expression === "wss" && scheme === "https")
	);
}

// §6.7.2.9: `*.example.com` matches a subdomain, never example.com.
function hostPartMatches(expression: string, host: string): boolean {
	if (expression === "*") {
		return true;
	}
	if (expression.startsWith("*.")) {
		return host.endsWith(expression.slice(1));
	}
	return expression === host;
}

const DEFAULT_PORTS: Record<string, string> = {
	http: "80",
	https: "443",
	ws: "80",
	wss: "443",
};

// §6.7.2.10: no port means the scheme's default, which the URL parser
// leaves empty. Port 80 also matches 443, an upgrade to https.
function portPartMatches(port: string | undefined, url: URL): boolean {
	if (port === "*") {
		return true;
	}
	if (port === undefined) {
		return url.port === "";
	}
	const scheme = url.protocol.slice(0, -1);
	const urlPort = url.port === "" ? DEFAULT_PORTS[scheme] : url.port;
	return port === urlPort || (port === "80" && urlPort === "443");
}

// §6.7.2.11: a path ending in a slash matches what is under it, and any
// other the one resource it names, compared piece by piece once each
// piece is percent-decoded.
function pathPartMatches(path: string, url: URL): boolean {
	if (path === "" || (path === "/" && url.pathname === "")) {
		return true;
	}
	const exact = !path.endsWith("/");
	const expected = path.split("/");
	const actual = url.pathname.split("/");
	if (expected.length > actual.length) {
		return false;
	}
	if (exact && expected.length !== actual.length) {
		return false;
	}
	if (!exact) {
		expected.pop();
	}
	return expected.every((piece, i) =>
		percentDecode(piece) === percentDecode(actual[i]),
	);
}

// The URL Standard's percent-decode, which leaves a malformed sequence as
// it is, comparing as bytes.
function percentDecode(text: string): string {
	const bytes = String.fromCharCode(...new TextEncoder().encode(text));
	return bytes.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) =>
		String.fromCharCode(parseInt(hex, 16)),
	);
}

// §6.7.2.7: the document's own origin, or the same host and port, over
// https or wss, or over http or ws from an http document. The URL parser
// leaves a scheme's default port empty, so two defaults compare equal.
function matchesSelf(url: URL, self: URL): boolean {
	if (self.origin === "null" || url.origin === "null") {
		return false;
	}
	if (url.origin === self.origin) {
		return true;
	}
	const scheme = url.protocol.slice(0, -1);
	const selfScheme = self.protocol.slice(0, -1);
	return (
		url.hostname === self.hostname &&
		url.port === self.port &&
		(scheme === "https" ||
			scheme === "wss" ||
			(selfScheme === "http" && (scheme === "http" || scheme === "ws")))
	);
}
