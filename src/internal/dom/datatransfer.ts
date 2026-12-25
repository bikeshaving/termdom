/**
 * DataTransfer, its items, and FileList.
 */
import {_, declareSealedRoot, type internals} from "../slots.ts";
import {queueMicrotask} from "../timers.ts";
import {seal} from "../webidl.ts";
import {toLong, toUnsignedLong} from "./conversions.ts";
import {domError} from "./errors.ts";

// A transfer here carries text under format names, and files a script
// adds. There is no drag and drop in a terminal, so `dropEffect`,
// `effectAllowed` and `setDragImage()` exist, return what the interface
// specifies, and do nothing.

// Converts a format name to a lowercase media type. `text` and `url` are
// legacy shorthands, so `"TEXT/Plain "` and `"text"` name the same entry.
function normalizeTransferFormat(format: unknown): string {
	const name = String(format).trim().toLowerCase();
	if (name === "text") {
		return "text/plain";
	}
	if (name === "url") {
		return "text/uri-list";
	}
	return name;
}

/** The brand used to construct an interface that declares no constructor. */
const kInternalConstruction = Symbol("internal construction");

/** Replaces the first `count` index properties of `target` with `values`. */
function setIndexedValues(
	target: object,
	count: number,
	values: readonly unknown[],
): void {
	for (let i = 0; i < count; i++) {
		delete (target as Record<number, unknown>)[i];
	}
	values.forEach((value, i) => {
		Object.defineProperty(target, i, {
			value,
			configurable: true,
			enumerable: true,
		});
	});
}

interface FileListSlots {
	listFiles: globalThis.File[];
}

export interface FileList {
	readonly [internals]: FileListSlots;
}

/** A list of files: a file input's selected files, or a transfer's. */
export class FileList {
	readonly [index: number]: globalThis.File;

	constructor() {
		seal(this, new.target, FileList);
		_(this).listFiles = [];
	}

	get length(): number {
		return _(this).listFiles.length;
	}

	item(index: number): globalThis.File | null {
		return _(this).listFiles[toUnsignedLong(index)] ?? null;
	}

	*[Symbol.iterator](): Generator<globalThis.File, void, unknown> {
		yield *_(this).listFiles;
	}
}

function setListedFiles(list: FileList, files: globalThis.File[]): void {
	setIndexedValues(list, _(list).listFiles.length, files);
	_(list).listFiles = files;
}

declareSealedRoot(FileList);

/** An entry of a transfer: a string or a file, under its type. */
interface TransferEntry {
	type: string;
	data: string | globalThis.File;
}

interface DataTransferItemSlots {
	itemType: string;
	itemData: string | globalThis.File;
}

export interface DataTransferItem {
	readonly [internals]: DataTransferItemSlots;
}

/** One entry of a transfer: a string under a format name, or a file. */
export class DataTransferItem {
	constructor(brand?: unknown, entry?: TransferEntry) {
		seal(this, new.target, DataTransferItem);
		if (brand !== kInternalConstruction) {
			throw new TypeError("Illegal constructor");
		}
		const slots = _(this);
		slots.itemType = entry!.type;
		slots.itemData = entry!.data;
	}

	get kind(): string {
		return typeof _(this).itemData === "string" ? "string" : "file";
	}

	get type(): string {
		return _(this).itemType;
	}

	getAsString(callback: globalThis.FunctionStringCallback | null): void {
		if (callback == null) {
			return;
		}
		if (typeof callback !== "function") {
			throw new TypeError("getAsString needs a function");
		}
		const data = _(this).itemData;
		if (typeof data !== "string") {
			return;
		}
		queueMicrotask(() => {
			(callback as (data: string) => void)(data);
		});
	}

	getAsFile(): globalThis.File | null {
		const data = _(this).itemData;
		return typeof data === "string" ? null : data;
	}

	webkitGetAsEntry(): globalThis.FileSystemEntry | null {
		return null;
	}
}

declareSealedRoot(DataTransferItem);

/** The entries of a transfer, as an indexed, mutable list. */
interface DataTransferItemListSlots {
	listOwner: DataTransfer;
	listIndices: number;
}

export interface DataTransferItemList {
	readonly [internals]: DataTransferItemListSlots;
}

export class DataTransferItemList {
	readonly [index: number]: DataTransferItem;
	constructor(brand?: unknown, owner?: DataTransfer) {
		seal(this, new.target, DataTransferItemList);
		if (brand !== kInternalConstruction) {
			throw new TypeError("Illegal constructor");
		}
		const slots = _(this);
		slots.listOwner = owner as DataTransfer;
		slots.listIndices = 0;
	}

	get length(): number {
		return _(_(this).listOwner).transferEntries.length;
	}

	add(data: string, type: string): DataTransferItem | null;
	add(data: globalThis.File): DataTransferItem | null;
	add(data: string | globalThis.File, type?: string): DataTransferItem | null {
		const owner = _(this).listOwner;
		const ownerSlots = _(owner);
		if (ownerSlots.transferMode !== "readwrite") {
			return null;
		}
		const entries = ownerSlots.transferEntries;
		if (type !== undefined) {
			const format = normalizeTransferFormat(type);
			if (findTextEntry(entries, format) >= 0) {
				throw domError(
					"NotSupportedError",
					`The transfer already carries a ${format} entry`,
				);
			}
			entries.push({type: format, data: String(data)});
		} else if (data instanceof File) {
			entries.push({type: data.type.toLowerCase(), data});
		} else {
			throw new TypeError("Adding a string entry needs a format");
		}
		syncTransferItems(owner);
		return (this as unknown as Record<number, DataTransferItem>)[
			entries.length - 1
		];
	}

	remove(index: number): void {
		const owner = _(this).listOwner;
		const ownerSlots = _(owner);
		if (ownerSlots.transferMode !== "readwrite") {
			throw domError("InvalidStateError", "That transfer cannot be modified");
		}
		const at = toLong(index);
		if (at < 0 || at >= ownerSlots.transferEntries.length) {
			return;
		}
		ownerSlots.transferEntries.splice(at, 1);
		syncTransferItems(owner);
	}

	clear(): void {
		const owner = _(this).listOwner;
		const ownerSlots = _(owner);
		if (ownerSlots.transferMode !== "readwrite") {
			return;
		}
		ownerSlots.transferEntries.length = 0;
		syncTransferItems(owner);
	}
}

declareSealedRoot(DataTransferItemList);

/** The index of the string entry under `format`, or -1. */
function findTextEntry(entries: TransferEntry[], format: string): number {
	return entries.findIndex(
		(entry) => typeof entry.data === "string" && entry.type === format,
	);
}

/**
 * Update the item list's indexed properties and the file list to match
 * the entries behind them.
 */
function syncTransferItems(transfer: DataTransfer): void {
	const transferSlots = _(transfer);
	const entries = transferSlots.transferEntries;
	const items = _(transferSlots.transferItems);
	setIndexedValues(
		transferSlots.transferItems,
		items.listIndices,
		entries.map((entry) => new DataTransferItem(kInternalConstruction, entry)),
	);
	items.listIndices = entries.length;
	setListedFiles(
		transferSlots.transferFiles,
		entries.flatMap((entry) =>
			typeof entry.data === "string" ? [] : [entry.data],
		),
	);
}

const EFFECTS_ALLOWED = new Set([
	"none",
	"copy",
	"copyLink",
	"copyMove",
	"link",
	"linkMove",
	"move",
	"all",
	"uninitialized",
]);

interface DataTransferSlots {
	transferEntries: TransferEntry[];
	transferItems: DataTransferItemList;
	transferFiles: FileList;
	transferMode: "readwrite" | "readonly" | "protected";
	dropEffect: "none" | "copy" | "link" | "move";
	effectAllowed: "none" |
		"copy" |
		"copyLink" |
		"copyMove" |
		"link" |
		"linkMove" |
		"move" |
		"all" |
		"uninitialized";
}

export interface DataTransfer {
	readonly [internals]: DataTransferSlots;
}

/** A transfer's payload: text under format names, and files. */
export class DataTransfer {
	constructor() {
		seal(this, new.target, DataTransfer);
		const slots = _(this);
		slots.transferEntries = [];
		slots.transferItems = new DataTransferItemList(kInternalConstruction, this);
		slots.transferFiles = new FileList();
		slots.transferMode = "readwrite";
		slots.dropEffect = "none";
		slots.effectAllowed = "uninitialized";
	}

	get dropEffect(): "none" | "copy" | "link" | "move" {
		return _(this).dropEffect;
	}

	set dropEffect(value: "none" | "copy" | "link" | "move") {
		const effect = String(value);
		if (["none", "copy", "link", "move"].includes(effect)) {
			_(this).dropEffect = effect as "none" | "copy" | "link" | "move";
		}
	}

	get effectAllowed():
		"none" |
		"copy" |
		"copyLink" |
		"copyMove" |
		"link" |
		"linkMove" |
		"move" |
		"all" |
		"uninitialized" {
		return _(this).effectAllowed;
	}

	set effectAllowed(
		value:
			"none" |
			"copy" |
			"copyLink" |
			"copyMove" |
			"link" |
			"linkMove" |
			"move" |
			"all" |
			"uninitialized",
	) {
		const effect = String(value);
		if (EFFECTS_ALLOWED.has(effect)) {
			_(this).effectAllowed = effect as typeof value;
		}
	}

	get items(): DataTransferItemList {
		return _(this).transferItems;
	}

	get types(): readonly string[] {
		const slots = _(this);
		if (slots.transferMode === "protected") {
			return Object.freeze([]);
		}
		const entries = slots.transferEntries;
		const types = entries.flatMap((entry) =>
			typeof entry.data === "string" ? [entry.type] : [],
		);
		if (types.length < entries.length) {
			types.push("Files");
		}
		return Object.freeze(types);
	}

	get files(): FileList {
		return _(this).transferFiles;
	}

	setDragImage(_image: globalThis.Element, _x: number, _y: number): void {}

	getData(format: string): string {
		const slots = _(this);
		if (slots.transferMode === "protected") {
			return "";
		}
		const entries = slots.transferEntries;
		const found = findTextEntry(entries, normalizeTransferFormat(format));
		return found < 0 ? "" : entries[found].data as string;
	}

	setData(format: string, data: string): void {
		const slots = _(this);
		if (slots.transferMode !== "readwrite") {
			return;
		}
		const entries = slots.transferEntries;
		const type = normalizeTransferFormat(format);
		const found = findTextEntry(entries, type);
		if (found >= 0) {
			entries.splice(found, 1);
		}
		entries.push({type, data: String(data)});
		syncTransferItems(this);
	}

	clearData(format?: string): void {
		const slots = _(this);
		if (slots.transferMode !== "readwrite") {
			return;
		}
		const type = format === undefined ? null : normalizeTransferFormat(format);
		slots.transferEntries = slots.transferEntries.filter(
			(entry) =>
				typeof entry.data !== "string" ||
				(type !== null && entry.type !== type),
		);
		syncTransferItems(this);
	}
}

declareSealedRoot(DataTransfer);
