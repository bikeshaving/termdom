/**
 * The internal slots of the objects a page can reach.
 *
 * A browser keeps a node's parent, an event's target and the rest in
 * internal slots that script cannot see: `Reflect.ownKeys(element)` is
 * empty, spreading an element copies nothing, and a Proxy around one
 * fails every call with "Illegal invocation". Each such object here keeps
 * its state in one record, held in a private field, which a Proxy does
 * not forward and reflection does not list. The engine reads the record
 * through `_()`.
 *
 * The record's prototype mirrors the object's class chain, and holds the
 * internal steps defineSteps() gives each class. A step runs with the
 * record as `this`, so it reads its own slots without a lookup, and
 * `super` is the parent class's steps. `getOwner()` gives it the object.
 *
 * A family, such as every element, makes its records one way instead:
 * one constructor and one prototype for all of them, and the slots its
 * root classes declare in one order, so every element's record has one
 * shape and a read of one stays fast however many kinds of element pass
 * through it. A class's own slots go in a second record, its extra, and
 * its steps in a table the record points to, which dispatchers on the
 * family's prototype call.
 */

import {defineFlags} from "./flags.ts";

const kObject = Symbol("object");
// What the class whose constructor made the object gives its records.
const kKind = Symbol("kind");

/**
 * The key a class's merged interface names its internals type under, for
 * _() to return. It exists only in types, and nothing holds it at runtime.
 */
export declare const internals: unique symbol;

/**
 * A record: the internals its class names, and the object they belong to,
 * which `getObject()` returns. It cannot be mistaken for the object itself.
 */
export type Slots<T extends {readonly [internals]: object}> =
	T[typeof internals] & {readonly [kObject]: T};

type SlotRecord = Record<string | symbol, unknown> & {[kObject]: object};
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
type Constructor = Function & {prototype: object};

class Stamp {
	constructor(target: object) {
		return target;
	}
}

class Slot extends Stamp {
	// A private field is the one place a Proxy cannot reach and reflection
	// cannot list, which is how the DOM's internal slots behave.
	// eslint-disable-next-line @b9g/no-private-fields
	#record: SlotRecord;

	constructor(target: object, record: SlotRecord) {
		super(target);
		this.#record = record;
	}

	static has(value: object): boolean {
		return #record in value;
	}

	// The record of an object, or null when it has none.
	static find(value: object): SlotRecord | null {
		return #record in value ? (value as Slot).#record : null;
	}

	// The access itself throws when there is no record. Asking first would
	// look the field up twice.
	static read(value: object): SlotRecord {
		try {
			return (value as Slot).#record;
		} catch (cause) {
			throw new TypeError("Illegal invocation", {cause});
		}
	}
}

// The steps passed to defineSteps() for each class.
const classSteps = new WeakMap<Constructor, object>();
const hiddenPrototypes = new WeakMap<Constructor, object>();
const recordTypes = new WeakMap<Constructor, RecordType>();

// One for each class, which its records share.
interface Kind {
	type: Constructor;
	// The steps a family's dispatchers call. Null outside a family.
	steps: object | null;
}

type RecordClass = new () => SlotRecord;

interface RecordType {
	Record: RecordClass;
	kind: Kind;
}

interface Family {
	prototype: object;
	Record: RecordClass;
	dispatched: Set<string>;
}

interface FamilyPlan {
	Record: Family["Record"];
	kind: Kind;
	Extra: (new () => object) | null;
}

const sealedRoots = new WeakSet<Constructor>();
// The function a page constructs a class through, and the class.
const interfaceObjects = new WeakMap<Constructor, Constructor>();
const sealedParents = new WeakMap<Constructor, Constructor>();
const familyRoots = new WeakSet<Constructor>();
const families = new WeakMap<Constructor, Family>();
const familyPlans = new WeakMap<Constructor, FamilyPlan | null>();
const extraTypes = new WeakSet<Constructor>();
// The booleans a class's extra holds as bits.
const extraFlags = new WeakMap<Constructor, readonly string[]>();
let extraKey: string | symbol = Symbol("unused extra");
const recordTypesByPrototype = new WeakMap<object, RecordClass>();
const definedRecords = new WeakMap<Constructor, RecordClass>();
// The class most records of a family belong to.
const commonTypes = new WeakMap<Constructor, Constructor>();
// The two objects looked up most recently, newest first, since the
// engine often goes back and forth between two, such as an element and
// its computed style. Reading #record sees every element class's shape,
// which makes that read slow, and a comparison here skips it.
let newestObject: object | null = null;
let newestRecord: SlotRecord | null = null;
let olderObject: object | null = null;
let olderRecord: SlotRecord | null = null;

// The class the last object sealed came from, and what seal() found for
// it, since objects are often made many of one kind in a row.
let lastSealedConstructor: Constructor | null = null;
let lastSealedType: Constructor | null = null;
let lastSealedPlan: FamilyPlan | null = null;
// And the one before it, since kinds often alternate, as a span and its
// text do.
let priorSealedConstructor: Constructor | null = null;
let priorSealedType: Constructor | null = null;
let priorSealedPlan: FamilyPlan | null = null;

/**
 * Gives a newly constructed object its slots, and returns the class it
 * is sealed as.
 */
export function seal(
	target: object,
	constructor: Constructor,
	root: Constructor,
): Constructor {
	let type: Constructor;
	let plan: FamilyPlan | null;
	if (constructor === lastSealedConstructor) {
		type = lastSealedType!;
		plan = lastSealedPlan;
	} else if (constructor === priorSealedConstructor) {
		type = priorSealedType!;
		plan = priorSealedPlan;
		priorSealedConstructor = lastSealedConstructor;
		priorSealedType = lastSealedType;
		priorSealedPlan = lastSealedPlan;
		lastSealedConstructor = constructor;
		lastSealedType = type;
		lastSealedPlan = plan;
	} else {
		type = interfaceObjects.get(constructor) ?? constructor;
		let found = familyPlans.get(type);
		if (found === undefined) {
			found = planFamilyRecord(type, root);
			familyPlans.set(type, found);
		}

		plan = found;

		priorSealedConstructor = lastSealedConstructor;
		priorSealedType = lastSealedType;
		priorSealedPlan = lastSealedPlan;
		lastSealedConstructor = constructor;
		lastSealedType = type;
		lastSealedPlan = plan;
	}

	if (plan !== null) {
		const record = new plan.Record();
		record[kObject] = target;
		if (record[kKind] !== plan.kind) {
			record[kKind] = plan.kind;
		}
		if (plan.Extra !== null) {
			record[extraKey] = new plan.Extra();
		}
		new Slot(target, record);
		return type;
	}

	const recordType = getRecordType(type, root);
	const record = new recordType.Record();
	record[kObject] = target;
	if (record[kKind] !== recordType.kind) {
		record[kKind] = recordType.kind;
	}
	new Slot(target, record);
	return type;
}

function getRecordType(type: Constructor, root: Constructor): RecordType {
	let recordType = recordTypes.get(type);
	if (recordType === undefined) {
		const hidden = hiddenPrototype(type, root);
		const kind = {type, steps: null};
		let Record = recordTypesByPrototype.get(hidden);
		if (Record === undefined) {
			Record = createRecordType(type, hidden);
			// Only a class that shares another's records names its own on each.
			(Record.prototype as SlotRecord)[kKind] = kind;
			recordTypesByPrototype.set(hidden, Record);
		}

		recordType = {Record, kind};
		recordTypes.set(type, recordType);
	}
	return recordType;
}

/**
 * Makes a record of `type` with no object, for a class whose objects few
 * pages reach. createObject() makes the object when one does.
 */
export function createRecord<T extends {readonly [internals]: object}>(
	type: Constructor & {prototype: T},
): Slots<T> {
	const {Record} =
		recordTypes.get(type) ?? getRecordType(type, getSealedRoot(type)!);
	return new Record() as unknown as Slots<T>;
}

/** The object of a record createRecord() made, made on the first call. */
export function createObject<T extends {readonly [internals]: object}>(
	type: Constructor & {prototype: T},
	slots: Slots<T>,
): T {
	const record = slots as unknown as SlotRecord;
	if (record[kObject] === undefined) {
		record[kObject] = Object.create(type.prototype) as object;
		new Slot(record[kObject], record);
	}
	return record[kObject] as T;
}

/**
 * Makes `object` the function a page constructs `type` through, which
 * seal() and the class's descendants take as `type` itself.
 */
export function declareInterfaceObject(
	object: Constructor,
	type: Constructor,
): void {
	interfaceObjects.set(object, type);
	lastSealedConstructor = null;
	priorSealedConstructor = null;
}

/** Whether `value` is a function a page constructs a class through. */
export function isInterfaceObject(value: unknown): boolean {
	return interfaceObjects.has(value as Constructor);
}

/**
 * The class that made `value`, or null when it has no slots, as a
 * Proxy and an object a page made do not.
 */
export function getSlotClass(value: unknown): Constructor | null {
	if (value === newestObject) {
		return getRecordClass(newestRecord!);
	}

	if (value === olderObject) {
		return getRecordClass(olderRecord!);
	}

	if (
		(typeof value !== "object" && typeof value !== "function") || value === null
	) {
		return null;
	}

	const record = Slot.find(value);
	if (record === null) {
		return null;
	}

	remember(value, record);
	return getRecordClass(record);
}

function getRecordClass(record: SlotRecord): Constructor | null {
	const kind = record[kKind] as Kind | null;
	return kind === null ? null : kind.type;
}

// The classes each class takes its slots from, itself first and then the
// nearest.
const lineages = new WeakMap<Constructor, Set<Constructor>>();
// The class looked up last and its lineage, since the objects checked in
// a row are often made by one class, as a run of spans is.
let lastLineageType: Constructor | null = null;
let lastLineage: Set<Constructor> | null = null;
let priorLineageType: Constructor | null = null;
let priorLineage: Set<Constructor> | null = null;

/**
 * Empties the caches here that remember the last classes they saw. A
 * class a frame's page made holds the frame's whole realm, so they forget
 * when a frame goes.
 */
export function forgetRecentClasses(): void {
	lastSealedConstructor = null;
	lastSealedType = null;
	lastSealedPlan = null;
	priorSealedConstructor = null;
	priorSealedType = null;
	priorSealedPlan = null;
	lastLineageType = null;
	lastLineage = null;
	priorLineageType = null;
	priorLineage = null;
}

export function getLineage(type: Constructor): Set<Constructor> {
	if (type === lastLineageType) {
		return lastLineage!;
	}
	if (type === priorLineageType) {
		const lineage = priorLineage!;
		priorLineageType = lastLineageType;
		priorLineage = lastLineage;
		lastLineageType = type;
		lastLineage = lineage;
		return lineage;
	}
	let lineage = lineages.get(type);
	if (lineage === undefined) {
		lineage = new Set();
		for (
			let current: unknown = type;
			typeof current === "function" && current !== Function.prototype;
			current = getParentClass(current as Constructor)
		) {
			lineage.add(current as Constructor);
		}
		lineages.set(type, lineage);
	}
	priorLineageType = lastLineageType;
	priorLineage = lastLineage;
	lastLineageType = type;
	lastLineage = lineage;
	return lineage;
}

/** Whether `type`'s interface is `owner`'s or inherits from it. */
export function inheritsInterface(
	type: Constructor,
	owner: Constructor,
): boolean {
	return getLineage(type).has(owner);
}

/**
 * Whether `value` is an object of `type`'s interface, as its slots say
 * rather than its prototype, which can be another realm's. A Proxy
 * around one is not, nor is an object a page gave its prototype.
 */
export function implementsInterface<T extends object>(
	value: unknown,
	type: Constructor & {prototype: T},
): value is T {
	// Read past the cache of recent records without changing it: the
	// engine checks many objects in passing, and remembering each would
	// push out the ones it is working on.
	let record: SlotRecord | null;
	if (value === newestObject) {
		record = newestRecord;
	} else if (value === olderObject) {
		record = olderRecord;
	} else if (
		(typeof value !== "object" && typeof value !== "function") || value === null
	) {
		return false;
	} else {
		record = Slot.find(value);
	}
	const made = record === null ? null : getRecordClass(record);
	return made !== null && (made === type || getLineage(made).has(type));
}

/**
 * Makes `parent` the class `type`'s slots and steps descend from, for a
 * class that extends some other constructor, such as the runtime's.
 */
export function declareSealedParent(
	type: Constructor,
	parent: Constructor,
): void {
	sealedParents.set(type, parent);
}

/**
 * The class `type` takes its slots and steps from: the one it extends,
 * or the one declareSealedParent() named.
 */
export function getParentClass(type: Constructor): Constructor {
	const parent =
		sealedParents.get(type) ?? (Object.getPrototypeOf(type) as Constructor);
	return interfaceObjects.get(parent) ?? parent;
}

/**
 * Marks `root` as a class whose constructor seals what it makes, so
 * prepareClasses() can find the classes below it.
 */
export function declareSealedRoot(root: Constructor): void {
	sealedRoots.add(root);
}

/**
 * Defines internal methods on the slots of `type` and its subclasses, where
 * pages can't reach them. Must be called before any instance is created.
 */
export function defineSteps<T extends {readonly [internals]: object}>(
	type: Constructor & {prototype: T},
	steps: Partial<T[typeof internals]> & ThisType<Slots<T>>,
): void {
	if (hiddenPrototypes.has(type)) {
		throw new Error(`${type.name} made records before its steps`);
	}
	classSteps.set(type, steps);
}

/**
 * Defines `key` on the hidden prototype of `type`, where every record of
 * the class and the classes below it finds it and no page can.
 */
export function defineHiddenMember(
	type: Constructor,
	key: string | symbol,
	descriptor: PropertyDescriptor,
): void {
	Object.defineProperty(
		hiddenPrototype(type, getSealedRoot(type) ?? type),
		key,
		descriptor,
	);
}

/** Whether the objects `type` makes are sealed. */
export function isSealedClass(type: Constructor): boolean {
	return getSealedRoot(type) !== null;
}

// The sealed root at or above `type`, or null when it has none.
function getSealedRoot(type: Constructor): Constructor | null {
	for (
		let current: unknown = type;
		typeof current === "function";
		current = getParentClass(current as Constructor)
	) {
		if (sealedRoots.has(current as Constructor)) {
			return current as Constructor;
		}
	}

	return null;
}

/**
 * Makes each of `roots` the root of a family, whose records share one
 * shape. `extra` is the key a record keeps its class's own slots under.
 * Called before any object of a family is made.
 */
export function defineFamilies(
	extra: string | symbol,
	roots: Constructor[],
): void {
	extraKey = extra;
	for (const root of roots) {
		if (hiddenPrototypes.has(root)) {
			throw new Error(`${root.name} made records before its family`);
		}

		familyRoots.add(root);
	}
}

/**
 * Makes the records of `type` with `Record`, whose constructor assigns the
 * slots they hold. JavaScriptCore keeps a field in the object only if the
 * constructor names it. The rest go in a second block, twice as large as the
 * last each time it fills. A subclass of a record class loses that, so none
 * extends another. When most of the objects are of one class below `type`,
 * `common` names it, and only the others' records hold which class they are.
 */
export function defineRecord(
	type: Constructor,
	Record: new () => object,
	common?: Constructor,
): void {
	definedRecords.set(type, Record as RecordClass);
	if (common !== undefined) {
		commonTypes.set(type, common);
	}
}

/** Holds `names`, booleans of `type`'s slots, as bits of their `flags`. */
export function defineSlotFlags(
	type: Constructor,
	names: readonly string[],
): void {
	defineFlags(hiddenPrototype(type, getSealedRoot(type) ?? type), names);
}

/**
 * Marks `type` as declaring slots of its own, which its records keep in
 * their extra.
 */
export function declareExtraSlots(type: Constructor): void {
	extraTypes.add(type);
}

/**
 * Marks `names` as booleans of `type`'s slots that its records' extra
 * holds as bits of a `flags` number. A subclass's extra holds its
 * ancestors' too. Called before any object of the class is made.
 */
export function declareExtraFlags(
	type: Constructor,
	names: readonly string[],
): void {
	extraTypes.add(type);
	extraFlags.set(type, names);
}

function planFamilyRecord(
	type: Constructor,
	root: Constructor,
): FamilyPlan | null {
	let familyRoot: Constructor | null = null;
	let extra = false;
	// The ancestors' flags come first, so each name keeps its bit in every
	// class below the one that declares it.
	let flags: readonly string[] = [];
	for (
		let current = type;
		current !== root && familyRoot === null;
		current = getParentClass(current)
	) {
		if (familyRoots.has(current)) {
			familyRoot = current;
		} else if (extraTypes.has(current)) {
			extra = true;
			const names = extraFlags.get(current);
			if (names !== undefined) {
				flags = [...names, ...flags];
			}
		}
	}

	if (familyRoot === null && familyRoots.has(root)) {
		familyRoot = root;
	}

	if (familyRoot === null) {
		return null;
	}

	const family = getFamily(familyRoot, root);
	const steps = hiddenPrototype(type, root);
	for (
		let current = type;
		current !== familyRoot;
		current = getParentClass(current)
	) {
		// A class without steps shares its parent's, down to the family root's,
		// which the record already inherits.
		const hidden = hiddenPrototype(current, root);
		if (hidden !== Object.getPrototypeOf(family.prototype)) {
			addDispatchers(family, hidden);
		}
	}

	const kind = {type, steps};
	if (commonTypes.get(familyRoot) === type) {
		(hiddenPrototype(familyRoot, root) as SlotRecord)[kKind] = kind;
	}

	return {
		Record: family.Record,
		kind,
		Extra: extra ? createExtraType(flags) : null,
	};
}

function getFamily(familyRoot: Constructor, root: Constructor): Family {
	let family = families.get(familyRoot);
	if (family === undefined) {
		const Record = definedRecords.get(familyRoot)!;
		const prototype = Record.prototype as object;
		Object.setPrototypeOf(prototype, hiddenPrototype(familyRoot, root));
		// Few classes have an extra, so the rest read none here.
		(prototype as SlotRecord)[extraKey] = null;
		family = {prototype, Record, dispatched: new Set()};
		families.set(familyRoot, family);
	}

	return family;
}

// A step a class below the family's root defines is found through the
// record's table, since the record's prototype is the family's.
function addDispatchers(family: Family, hidden: object): void {
	for (const key of Object.getOwnPropertyNames(hidden)) {
		if (family.dispatched.has(key)) {
			continue;
		}

		family.dispatched.add(key);
		const descriptor = Object.getOwnPropertyDescriptor(hidden, key)!;
		if (descriptor.get !== undefined || descriptor.set !== undefined) {
			Object.defineProperty(family.prototype, key, {
				get(this: SlotRecord): unknown {
					return Reflect.get((this[kKind] as Kind).steps!, key, this);
				},
				set(this: SlotRecord, value: unknown): void {
					Reflect.set((this[kKind] as Kind).steps!, key, value, this);
				},
				configurable: true,
			});
		} else {
			Object.defineProperty(family.prototype, key, {
				value(this: SlotRecord, ...args: unknown[]): unknown {
					const {steps} = this[kKind] as Kind;
					const step = (steps as Record<string, unknown>)[key] as
						((...stepArgs: unknown[]) => unknown) | undefined;
					return step === undefined ? undefined : step.apply(this, args);
				},
				configurable: true,
				writable: true,
			});
		}
	}
}

function createExtraType(flags: readonly string[]): new () => object {
	function Extra(): void {}

	function FlaggedExtra(this: {flags: number}): void {
		this.flags = 0;
	}

	const Type = flags.length === 0 ? Extra : FlaggedExtra;
	Type.prototype = Object.create(null) as object;
	defineFlags(Type.prototype, flags);
	return Type as unknown as new () => object;
}

function createRecordType(type: Constructor, hidden: object): RecordClass {
	const Defined = definedRecords.get(type);
	if (Defined !== undefined) {
		Object.setPrototypeOf(Defined.prototype as object, hidden);
		return Defined;
	}

	function SlotRecord(): void {}

	SlotRecord.prototype = hidden;
	return SlotRecord as unknown as RecordClass;
}

/**
 * The internal slots of a public object, typed as the object so the
 * slots its class declares type-check. Throws "Illegal invocation" for
 * anything without slots, a Proxy around a node among them, as a browser
 * does.
 */
export function _<T extends {readonly [internals]: object}>(
	value: T & {readonly [kObject]?: never},
): Slots<T>;
export function _<T extends object>(
	value: T & {readonly [kObject]?: never},
): T;
export function _<T extends object>(
	value: T & {readonly [kObject]?: never},
): T {
	if (value === newestObject) {
		return newestRecord as unknown as T;
	}

	if (value === olderObject) {
		return olderRecord as unknown as T;
	}

	const record = Slot.read(value);
	remember(value, record);
	return record as unknown as T;
}

// A remembered record holds its object, and through its links a whole
// tree, so the cache empties at the next microtask checkpoint. A tree
// removed before then is free to go once it has.
let forgetting = false;

function forget(): void {
	forgetting = false;
	newestObject = null;
	newestRecord = null;
	olderObject = null;
	olderRecord = null;
}

function remember(value: object, record: SlotRecord): void {
	if (!forgetting) {
		forgetting = true;
		queueMicrotask(forget);
	}

	if (value !== newestObject) {
		olderObject = newestObject;
		olderRecord = newestRecord;
		newestObject = value;
		newestRecord = record;
	}
}

/** The record of `value`, typed as the tree links hold it. */
export function getSlots<T extends {readonly [internals]: object}>(
	value: T & {readonly [kObject]?: never},
): Slots<T> {
	return _(value) as unknown as Slots<T>;
}

/**
 * The object a record belongs to.
 */
export function getObject<T extends {readonly [internals]:
	object;}>(record: Slots<T>): T;
export function getObject<T extends {readonly [internals]:
	object;}>(record: Slots<T> |
	null): T | null;
export function getObject<T extends {readonly [internals]: object}>(
	record: Slots<T> | null,
): T | null {
	return record === null ? null : record[kObject];
}

/**
 * The object a record belongs to, remembered as the last lookup, for a
 * walk that hands the object on to code that reads its slots.
 */
export function rememberObject<T extends {readonly [internals]:
	object;}>(record: Slots<T>): T;
export function rememberObject<T extends {readonly [internals]: object}>(
	record: Slots<T> | null,
): T | null;
export function rememberObject<T extends {readonly [internals]: object}>(
	record: Slots<T> | null,
): T | null {
	if (record === null) {
		return null;
	}

	const object = record[kObject];
	remember(object, record as unknown as SlotRecord);
	return object;
}

/** `_()` for an optional chain: undefined for null or undefined. */
export function _maybe<T extends {readonly [internals]: object}>(
	value: T | null | undefined,
): Slots<T> | undefined;
export function _maybe<T>(value: T): NonNullable<T> | undefined;
export function _maybe<T>(value: T): NonNullable<T> | undefined {
	return value == null ? undefined : (_(value as object) as NonNullable<T>);
}

/**
 * Gives slots to a plain object the engine made, such as the view a
 * pseudo-element's style is measured through, which no constructor here
 * sealed.
 */
export function adopt(
	target: object,
	state: Record<string | symbol, unknown>,
): void {
	const record = Object.assign(Object.create(null), state) as SlotRecord;
	record[kObject] = target;
	record[kKind] = null;
	new Slot(target, record);
}

/**
 * The object a record belongs to, for an internal step, which runs with
 * the record as `this`, to hand the object on.
 */
export function getOwner<T extends object>(record: {readonly [kObject]: T}): T {
	return record[kObject];
}

/** Whether `value` has slots. */
export function isSealed(value: object): boolean {
	return Slot.has(value);
}

function hiddenPrototype(type: Constructor, root: Constructor): object {
	let hidden = hiddenPrototypes.get(type);
	if (hidden === undefined) {
		const parent = type === root
			? null
			: hiddenPrototype(getParentClass(type), root);
		const steps = classSteps.get(type);
		// A class without its own steps shares its parent's, so div and span
		// records have the same shape and reads stay fast.
		hidden = steps === undefined
			? parent ?? (Object.create(null) as object)
			: (Object.setPrototypeOf(steps, parent) as object);
		hiddenPrototypes.set(type, hidden);
	}

	return hidden;
}

// Past this many restyled elements a frame repaints whole instead of comparing
// them. It bounds what a document never painted keeps too.
export const MAX_RESTYLED = 256;
