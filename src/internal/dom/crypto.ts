/**
 * WebCrypto's interfaces, over the runtime's. A page gets objects of its
 * own and never the runtime's, so what it writes on them stays with it.
 */
import {rehomeClone} from "../realms.ts";
import {_, declareSealedRoot, getSlotClass, type internals} from "../slots.ts";
import {getActiveRealm, type Realm, runInRealm, seal} from "../webidl.ts";
import {constructInternal, isInternalConstruction} from "./conversions.ts";
import {domError} from "./errors.ts";

// Node defines globalThis.crypto as a getter. Keep the descriptor without
// calling it, so that if an embedder later puts the window's Crypto on
// globalThis, this still reads the runtime's. Node loads its crypto on the
// first read, at 4 MB per process, so it is only read when first needed.
const runtimeCryptoDescriptor = Object.getOwnPropertyDescriptor(
	globalThis,
	"crypto",
);
let runtimeCrypto: globalThis.Crypto | null = null;

/** The runtime's own Crypto, which no page may be given. */
export function getRuntimeCrypto(): globalThis.Crypto {
	if (runtimeCrypto === null) {
		const descriptor = runtimeCryptoDescriptor;
		runtimeCrypto = (descriptor?.get !== undefined
			? descriptor.get.call(globalThis)
			: descriptor?.value) as globalThis.Crypto;
	}
	return runtimeCrypto;
}

interface CryptoKeySlots {
	runtimeKey: globalThis.CryptoKey;
	realm: Realm | null;
	// The objects a page was given, which stay the same ones.
	algorithm: KeyAlgorithm | null;
	usages: KeyUsage[] | null;
}

export interface CryptoKey {
	readonly [internals]: CryptoKeySlots;
}

export class CryptoKey {
	constructor(runtimeKey?: globalThis.CryptoKey) {
		seal(this, new.target, CryptoKey);
		if (!isInternalConstruction()) {
			throw new TypeError("Illegal constructor");
		}
		const slots = _(this);
		slots.runtimeKey = runtimeKey!;
		slots.realm = getActiveRealm();
		slots.algorithm = null;
		slots.usages = null;
	}

	get type(): KeyType {
		return _(this).runtimeKey.type;
	}

	get extractable(): boolean {
		return _(this).runtimeKey.extractable;
	}

	get algorithm(): KeyAlgorithm {
		const slots = _(this);
		slots.algorithm ??= toPageValue(slots.runtimeKey.algorithm, slots.realm);
		return slots.algorithm;
	}

	get usages(): KeyUsage[] {
		const slots = _(this);
		slots.usages ??= toPageValue(slots.runtimeKey.usages, slots.realm);
		return slots.usages;
	}
}

declareSealedRoot(CryptoKey);

/** A copy of `key` in the active realm, as a structured clone makes one. */
export function cloneCryptoKey(key: CryptoKey): CryptoKey {
	return constructInternal(() => new CryptoKey(_(key).runtimeKey));
}

function toPageValue<T>(value: T, realm: Realm | null): T {
	return realm === null ? value : rehomeClone(value, realm) as T;
}

function toPageKey(
	key: globalThis.CryptoKey,
	realm: Realm | null,
): globalThis.CryptoKey {
	return runInRealm(realm, () =>
		constructInternal(() => new CryptoKey(key))) as unknown as
		globalThis.CryptoKey;
}

function toPageKeys(
	keys: globalThis.CryptoKey | CryptoKeyPair,
	realm: Realm | null,
): globalThis.CryptoKey | CryptoKeyPair {
	return "publicKey" in keys
		? toPageValue({
			publicKey: toPageKey(keys.publicKey, realm),
			privateKey: toPageKey(keys.privateKey, realm),
		}, realm)
		: toPageKey(keys, realm);
}

function isKey(value: unknown): value is CryptoKey {
	return getSlotClass(value) === CryptoKey;
}

// A page's key as the runtime's, on its own or as the `public` of an
// algorithm, where ECDH and X25519 take the other side's key.
function toRuntimeArgument(argument: unknown): unknown {
	if (isKey(argument)) {
		return _(argument).runtimeKey;
	}
	if (typeof argument === "object" && argument !== null) {
		const {public: publicKey} = argument as {public?: unknown};
		if (isKey(publicKey)) {
			return Object.create(argument, {
				public: {value: _(publicKey).runtimeKey, enumerable: true},
			});
		}
	}
	return argument;
}

type SubtleMethod = {
	[K in keyof globalThis.SubtleCrypto]: globalThis.SubtleCrypto[K] extends
	(...args: never[]) => Promise<unknown>
		? K
		: never;
}[keyof globalThis.SubtleCrypto];

// Runs the runtime's `name`. The promise, what it resolves with and the
// errors it rejects with are all made in the realm of the page's object.
function run<T>(
	subtle: SubtleCrypto,
	name: SubtleMethod,
	args: unknown[],
	toPage: (value: T, realm: Realm | null) => T = toPageValue,
): Promise<T> {
	const {realm} = _(subtle);
	const result = (async () => {
		const runtime = getRuntimeCrypto().subtle;
		const method = runtime[name] as (...args: unknown[]) => Promise<T>;
		return toPage(
			await method.apply(runtime, args.map(toRuntimeArgument)),
			realm,
		);
	})();
	if (realm === null) {
		return result;
	}
	const RealmPromise = realm.intrinsics.Promise as PromiseConstructor;
	return new RealmPromise<T>((resolve, reject) => {
		result.then(resolve, (error) => reject(toPageValue(error, realm)));
	});
}

interface SubtleCryptoSlots {
	realm: Realm | null;
}

export interface SubtleCrypto {
	readonly [internals]: SubtleCryptoSlots;
}

export class SubtleCrypto {
	constructor(realm: Realm | null = null) {
		seal(this, new.target, SubtleCrypto);
		if (!isInternalConstruction()) {
			throw new TypeError("Illegal constructor");
		}
		_(this).realm = realm;
	}

	encrypt(...args: unknown[]): Promise<ArrayBuffer> {
		return run(this, "encrypt", args);
	}

	decrypt(...args: unknown[]): Promise<ArrayBuffer> {
		return run(this, "decrypt", args);
	}

	sign(...args: unknown[]): Promise<ArrayBuffer> {
		return run(this, "sign", args);
	}

	verify(...args: unknown[]): Promise<boolean> {
		return run(this, "verify", args);
	}

	digest(...args: unknown[]): Promise<ArrayBuffer> {
		return run(this, "digest", args);
	}

	generateKey(
		...args: unknown[]
	): Promise<globalThis.CryptoKey | CryptoKeyPair> {
		return run(this, "generateKey", args, toPageKeys);
	}

	deriveKey(...args: unknown[]): Promise<globalThis.CryptoKey> {
		return run(this, "deriveKey", args, toPageKey);
	}

	deriveBits(...args: unknown[]): Promise<ArrayBuffer> {
		return run(this, "deriveBits", args);
	}

	importKey(...args: unknown[]): Promise<globalThis.CryptoKey> {
		return run(this, "importKey", args, toPageKey);
	}

	exportKey(...args: unknown[]): Promise<ArrayBuffer | JsonWebKey> {
		return run(this, "exportKey", args);
	}

	wrapKey(...args: unknown[]): Promise<ArrayBuffer> {
		return run(this, "wrapKey", args);
	}

	unwrapKey(...args: unknown[]): Promise<globalThis.CryptoKey> {
		return run(this, "unwrapKey", args, toPageKey);
	}
}

declareSealedRoot(SubtleCrypto);

const RANDOM_VALUE_ARRAYS = new Set([
	"Int8Array",
	"Uint8Array",
	"Uint8ClampedArray",
	"Int16Array",
	"Uint16Array",
	"Int32Array",
	"Uint32Array",
	"BigInt64Array",
	"BigUint64Array",
]);

// Names a typed array of any realm, and nothing else.
const getTypedArrayName = Object.getOwnPropertyDescriptor(
	Object.getPrototypeOf(Uint8Array.prototype),
	Symbol.toStringTag,
)!.get!;

interface CryptoSlots {
	subtle: SubtleCrypto | null;
	realm: Realm | null;
}

export interface Crypto {
	readonly [internals]: CryptoSlots;
}

export class Crypto {
	constructor(secure = true, realm: Realm | null = null) {
		seal(this, new.target, Crypto);
		if (!isInternalConstruction()) {
			throw new TypeError("Illegal constructor");
		}
		const slots = _(this);
		slots.subtle = null;
		slots.realm = realm;
		if (!secure) {
			// Writable, for the page's own fallbacks.
			for (const name of ["subtle", "randomUUID"]) {
				Object.defineProperty(this, name, {
					value: undefined,
					writable: true,
					configurable: true,
				});
			}
		}
	}

	get subtle(): globalThis.SubtleCrypto {
		const slots = _(this);
		slots.subtle ??= runInRealm(slots.realm, () =>
			constructInternal(() => new SubtleCrypto(slots.realm)),
		);
		return slots.subtle as unknown as globalThis.SubtleCrypto;
	}

	getRandomValues<T extends ArrayBufferView | null>(array: T): T {
		_(this);
		if (
			array === null || !RANDOM_VALUE_ARRAYS.has(getTypedArrayName.call(array))
		) {
			throw domError(
				"TypeMismatchError",
				"getRandomValues takes an integer typed array",
			);
		}
		if (array.byteLength > 65536) {
			throw domError(
				"QuotaExceededError",
				"getRandomValues fills at most 65536 bytes",
			);
		}
		getRuntimeCrypto().getRandomValues(array as ArrayBufferView<ArrayBuffer>);
		return array;
	}

	// eslint-disable-next-line acrocase/acrocase
	randomUUID(): `${string}-${string}-${string}-${string}-${string}` {
		_(this);
		return getRuntimeCrypto().randomUUID();
	}
}

declareSealedRoot(Crypto);
