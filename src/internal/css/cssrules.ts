/**
 * CSSOM style sheets, rules and declaration blocks, and the CSS parser.
 */
import {CSS_AT_RULE_DESCRIPTORS} from "../../generated/cssproperties.ts";
import type {CSSStyleDeclarationSlots} from "../cssom.ts";
import {
	namespacePrefixesDeclared,
	parseSelectorList,
	type SelectorList,
	type SelectorNamespaces,
	serializeSelectorText,
} from "../cssselectors.ts";
import * as CSSTree from "../csstree.ts";
import * as CSSValues from "../cssvalues.ts";
import {beginReactions, endReactions, setAttributeByName} from "../dom.ts";
import {
	_,
	declareSealedRoot,
	defineRecord,
	defineSteps,
	getOwner,
	implementsInterface,
	type internals,
} from "../slots.ts";
import {toASCIILowercase} from "../text.ts";
import {getAttributeValue, getHTMLLocalName} from "../tree.ts";
import {getActiveRealm, seal} from "../webidl.ts";

const NO_DECLARATIONS: CSSValues.CSSDeclaration[] =
	Object.freeze([]) as unknown as CSSValues.CSSDeclaration[];

// Limits the cache of declarations parsed from `style` attribute text. Pages
// repeat the same text, sometimes hundreds of times in an HTML email. Each
// element gets its own copy of the declarations, because setProperty changes
// them.
export const PARSED_STYLE_TEXTS = 1024;
const parsedStyleTexts = new Map<string, readonly CSSValues.CSSDeclaration[]>();

export interface CSSStyleDeclaration {
	readonly [internals]: CSSStyleDeclarationSlots;
}

export class CSSStyleDeclaration {
	[index: number]: string;
	constructor(
		owner: {
			element?: Element;
			parentRule?: CSSRule;
			descriptors?: string;
			keyframe?: boolean;
		} = {},
	) {
		// Never reached. See EventTargetBase.
		if (new.target === undefined) {
			(this as {unused?: undefined}).unused = undefined;
		}
		seal(this, new.target, CSSStyleDeclaration);
		const slots = _(this);
		if (owner.element !== undefined) {
			slots.element = owner.element;
		}
		if (owner.parentRule !== undefined) {
			slots.parentRule = owner.parentRule;
		}
		if (owner.descriptors !== undefined) {
			slots.descriptors = owner.descriptors;
		}
		if (owner.keyframe) {
			slots.keyframe = true;
		}
	}

	get parentRule(): CSSRule | null {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.parentRule;
		}
		return slots.parentRule;
	}

	get length(): number {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.length;
		}
		slots.sync!();
		return slots.declarations.length;
	}

	get cssText(): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.cssText;
		}
		slots.sync!();
		return serializeDeclarations(this);
	}

	set cssText(text: string) {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			slots.computedView.cssText = text;
			return;
		}
		slots.sync!();
		slots.declarations = NO_DECLARATIONS;
		slots.byName = null;
		for (const declaration of CSSValues.parseDeclarationText(text ?? "")) {
			if (!isSupportedDeclaration(this, declaration.name)) {
				continue;
			}
			applyDeclaration(
				this,
				declaration.name,
				declaration.value,
				declaration.important,
				true,
			);
		}
		flushStyleAttribute(this);
	}

	item(index: number): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.item(index);
		}
		slots.sync!();
		return slots.declarations[index]?.name ?? "";
	}

	[Symbol.iterator](): IterableIterator<string> {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView[Symbol.iterator]();
		}
		slots.sync!();
		return slots.declarations.map((entry) => entry.name)[Symbol.iterator]();
	}

	getPropertyValue(property: string): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.getPropertyValue(property);
		}
		slots.sync!();
		const name = CSSValues.normalizePropertyName(property);
		const declared = findDeclaration(this, name);
		if (declared) {
			return CSSValues.readPendingValue(declared.value) === null
				? toAuthorValue(declared.value)
				: "";
		}
		const longhands = CSSValues.getLonghands(name);
		return longhands ? getShorthandValue(this, name, longhands) : "";
	}

	getPropertyPriority(property: string): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.getPropertyPriority(property);
		}
		slots.sync!();
		const name = CSSValues.normalizePropertyName(property);
		const declared = findDeclaration(this, name);
		if (declared) {
			return declared.important ? "important" : "";
		}
		const longhands = CSSValues.getLonghands(name);
		if (
			longhands &&
			longhands.every((longhand) => findDeclaration(this, longhand)?.important)
		) {
			return "important";
		}
		return "";
	}

	setProperty(property: string, value: string, priority?: string): void {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			slots.computedView.setProperty(property, value, priority);
			return;
		}
		slots.sync!();
		const name = CSSValues.normalizePropertyName(property);
		if (!isSupportedDeclaration(this, name)) {
			return;
		}
		// `[LegacyNullToEmptyString]`: null means the empty value, which
		// removes the declaration. Every other value is stringified, and
		// `undefined` stringifies to a value no property accepts, so the call
		// does nothing.
		const text = CSSValues.serializeCSSValue(
			value === null ? "" : String(value),
			name,
		);
		if (text === "") {
			this.removeProperty(name);
			return;
		}
		const priorityText = toASCIILowercase(String(priority ?? ""));
		if (priorityText !== "" && priorityText !== "important") {
			return;
		}
		if (applyDeclaration(this, name, text, priorityText === "important")) {
			flushStyleAttribute(this);
		}
	}

	removeProperty(property: string): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.removeProperty(property);
		}
		slots.sync!();
		const name = CSSValues.normalizePropertyName(property);
		const previous = this.getPropertyValue(name);
		let changed = removeDeclaration(this, name);
		for (const longhand of CSSValues.getLonghands(name) ?? []) {
			changed = removeDeclaration(this, longhand) || changed;
		}
		if (changed) {
			flushStyleAttribute(this);
		}
		return previous;
	}
}

defineSteps(CSSStyleDeclaration, {
	// The values a declaration starts with. One holds only those it changes,
	// and a computed style changes none.
	declarations: NO_DECLARATIONS,
	byName: null,
	attributeText: null,
	serializedLength: -1,
	serializedLast: null,
	block: null,
	indexed: 0,
	element: null,
	parentRule: null,
	descriptors: "",
	keyframe: false,

	/**
	 * Reparse the `style` attribute if it changed since this object last wrote
	 * it.
	 */
	sync(): void {
		const slots = this;
		if (!slots.element) {
			return;
		}
		const text = getAttributeValue(slots.element, "style") ?? "";
		if (text === slots.attributeText) {
			return;
		}
		slots.attributeText = text;
		slots.serializedLength = -1;
		slots.declarations = NO_DECLARATIONS;
		slots.byName = null;
		const parsed = parsedStyleTexts.get(text);
		if (parsed !== undefined) {
			if (parsed.length > 0) {
				slots.declarations = parsed.map((entry) => ({...entry}));
				indexDeclarations(this);
			}
		} else {
			for (const declaration of CSSValues.parseDeclarationText(text)) {
				applyDeclaration(
					getOwner(this),
					declaration.name,
					declaration.value,
					declaration.important,
					true,
				);
			}
			if (parsedStyleTexts.size >= PARSED_STYLE_TEXTS) {
				parsedStyleTexts.clear();
			}
			parsedStyleTexts.set(
				text,
				Object.freeze(
					slots.declarations.map((entry) => Object.freeze({...entry})),
				),
			);
		}
		invalidateDeclaration(getOwner(this));
	},
});

declareSealedRoot(CSSStyleDeclaration);

// Returns the empty string for an empty custom property, which is stored as a
// space.
export function toAuthorValue(value: string): string {
	return value === CSSValues.EMPTY_CUSTOM_VALUE ? "" : value;
}

function serializeDeclarations(block: CSSStyleDeclaration): string {
	const parts: string[] = [];
	const serialized = new Set<string>();
	// Shorthands that can't be serialized from this block. The declarations
	// don't change during the loop, so each is only tried once.
	const unserializable = new Set<string>();
	const blockSlots = _(block);
	// A longhand waiting for var() substitution in its shorthand has no value
	// of its own. The shorthand is written at the position of its first
	// longhand, followed by any longhands declared later, which override it.
	const pendingShorthands = new Map<string, string>();
	for (const declaration of blockSlots.declarations) {
		const pending = CSSValues.readPendingValue(declaration.value);
		if (pending !== null) {
			pendingShorthands.set(pending.shorthand, pending.value);
		}
	}
	for (const declaration of blockSlots.declarations) {
		if (serialized.has(declaration.name)) {
			continue;
		}
		const pendingShorthand = pendingShorthands.size === 0
			? undefined
			: CSSValues.getShorthands(declaration.name)
				.find((shorthand) => pendingShorthands.has(shorthand));
		if (pendingShorthand !== undefined) {
			const priority = declaration.important ? " !important" : "";
			parts.push(
				`${pendingShorthand}: ${
					pendingShorthands.get(pendingShorthand)
				}${priority};`,
			);
			const longhands = new Set(CSSValues.getLonghands(pendingShorthand));
			for (const other of blockSlots.declarations) {
				if (
					longhands.has(other.name) &&
					CSSValues.readPendingValue(other.value) === null
				) {
					parts.push(
						`${CSSValues.serializePropertyName(other.name)}: ${other.value}${
							other.important ? " !important" : ""
						};`,
					);
				}
			}
			for (const longhand of longhands) {
				serialized.add(longhand);
			}
			continue;
		}
		let text = "";
		for (const shorthand of CSSValues.getShorthands(declaration.name)) {
			if (unserializable.has(shorthand)) {
				continue;
			}
			const longhands = CSSValues.getLonghands(shorthand)!;
			// A shorthand with more longhands than the block has declarations can't
			// be serialized. Checking the count first avoids looping over the
			// hundreds of longhands of `all`.
			if (longhands.length > blockSlots.declarations.length) {
				continue;
			}
			const value = getShorthandValue(block, shorthand, longhands);
			if (!value) {
				unserializable.add(shorthand);
				continue;
			}
			const important = findDeclaration(block, longhands[0])!.important;
			text = `${shorthand}: ${value}${important ? " !important" : ""};`;
			for (const longhand of longhands) {
				serialized.add(longhand);
			}
			break;
		}
		if (!text) {
			const priority = declaration.important ? " !important" : "";
			text = `${CSSValues.serializePropertyName(declaration.name)}: ${
				toAuthorValue(declaration.value)
			}${priority};`;
			serialized.add(declaration.name);
		}
		parts.push(text);
	}
	return parts.join(" ");
}

// Serializes to the `style` attribute, which is what invalidation
// observes.
function flushStyleAttribute(declaration: CSSStyleDeclaration): void {
	invalidateDeclaration(declaration);
	const declarationSlots = _(declaration);
	const element = declarationSlots.element;
	if (element) {
		const declarations = declarationSlots.declarations;
		const last = declarations.at(-1);
		declarationSlots.attributeText = appendsToSerialized(declaration)
			? `${
				declarations.length === 1 ? "" : `${declarationSlots.attributeText} `
			}${CSSValues.serializePropertyName(last!.name)}: ${last!.value}${
				last!.important ? " !important" : ""
			};`
			: serializeDeclarations(declaration);
		declarationSlots.serializedLength = declarations.length;
		declarationSlots.serializedLast = last ?? null;
		// The members that get here are [CEReactions], so an observed
		// style attribute's callback runs before they return.
		beginReactions();
		try {
			setAttributeByName(element, "style", declarationSlots.attributeText);
		} finally {
			endReactions();
		}
	}
	if (declarationSlots.parentRule !== null) {
		notifyRule(declarationSlots.parentRule);
	}
}

// Whether the only change since the block was last serialized is one appended
// declaration that can be serialized on its own. It can't if a shorthand
// covers it, or if it's waiting on a shorthand's value.
function appendsToSerialized(declaration: CSSStyleDeclaration): boolean {
	const {declarations, serializedLength, serializedLast} = _(declaration);
	const last = declarations.at(-1);
	return last !== undefined &&
		serializedLength === declarations.length - 1 &&
		(serializedLength === 0 ||
			declarations[serializedLength - 1] === serializedLast) &&
		CSSValues.getShorthands(last.name).length === 0 &&
		CSSValues.getLonghands(last.name) === undefined &&
		CSSValues.readPendingValue(last.value) === null;
}

function invalidateDeclaration(declaration: CSSStyleDeclaration): void {
	const declarationSlots = _(declaration);
	declarationSlots.block = null;
	const declarations = declarationSlots.declarations;
	for (let i = declarations.length; i < declarationSlots.indexed; i++) {
		delete declaration[i];
	}
	for (let i = 0; i < declarations.length; i++) {
		if (
			i >= declarationSlots.indexed || declaration[i] !== declarations[i].name
		) {
			declaration[i] = declarations[i].name;
		}
	}
	declarationSlots.indexed = declarations.length;
}

function findDeclaration(
	declaration: CSSStyleDeclaration,
	property: string,
): CSSValues.CSSDeclaration | undefined {
	const {byName, declarations} = _(declaration);
	return byName === null
		? declarations.find((entry) => entry.name === property)
		: byName[property];
}

// Most blocks declare a few properties, which are searched. A longer one gets
// a map.
const SEARCHED_DECLARATIONS = 8;

function indexDeclarations(slots: CSSStyleDeclarationSlots): void {
	if (slots.declarations.length > SEARCHED_DECLARATIONS) {
		slots.byName = Object.create(null) as Record<
			string,
			CSSValues.CSSDeclaration
		>;
		for (const entry of slots.declarations) {
			slots.byName[entry.name] = entry;
		}
	}
}

const KEYFRAME_EXCLUDED = /^animation(?:-|$)/;

const DESCRIPTOR_NAMES = new Map(
	Object.entries(CSS_AT_RULE_DESCRIPTORS)
		.map(([atRule, descriptors]) => [atRule, new Set(descriptors)] as const),
);

function isSupportedDeclaration(
	declaration: CSSStyleDeclaration,
	name: string,
): boolean {
	// A keyframe can't set animation properties, which describe the whole
	// animation.
	const declarationSlots = _(declaration);
	if (declarationSlots.keyframe && KEYFRAME_EXCLUDED.test(name)) {
		return false;
	}
	if (declarationSlots.descriptors) {
		// An at-rule's block holds its own descriptors. If there's no descriptor
		// list for the at-rule, accept any name, which @font-feature-values'
		// feature blocks need.
		const names = DESCRIPTOR_NAMES.get(declarationSlots.descriptors);
		return names ? names.has(name) : name !== "";
	}

	return CSSValues.isSupportedProperty(name);
}

// A declaration that changes the value moves to the END of the block.
// Restating one unchanged leaves it in place.
function storeDeclaration(
	declaration: CSSStyleDeclaration,
	name: string,
	value: string,
	important: boolean,
	cascade = false,
): boolean {
	const declared = findDeclaration(declaration, name);
	if (declared) {
		// When parsing a block, a normal declaration doesn't replace an earlier
		// important one.
		if (cascade && declared.important && !important) {
			return false;
		}
		if (declared.value === value && declared.important === important) {
			return false;
		}
		removeDeclaration(declaration, name);
	}
	const entry = {name, value, important};
	const declarationSlots = _(declaration);
	if (declarationSlots.declarations === NO_DECLARATIONS) {
		declarationSlots.declarations = [];
	}
	declarationSlots.declarations.push(entry);
	if (declarationSlots.byName === null) {
		indexDeclarations(declarationSlots);
	} else {
		declarationSlots.byName[name] = entry;
	}
	return true;
}

function removeDeclaration(
	declaration: CSSStyleDeclaration,
	name: string,
): boolean {
	const declarationSlots = _(declaration);
	const index = declarationSlots.declarations.findIndex(
		(entry) => entry.name === name,
	);
	if (index === -1) {
		return false;
	}
	declarationSlots.declarations.splice(index, 1);
	if (declarationSlots.byName !== null) {
		delete declarationSlots.byName[name];
	}
	return true;
}

function applyDeclaration(
	declaration: CSSStyleDeclaration,
	name: string,
	value: string,
	important: boolean,
	cascade = false,
): boolean {
	// A declaration whose value does not parse is not stored at all, so a
	// shorthand with one bad component is dropped whole rather than leaving
	// its good components behind.
	if (!CSSValues.isValidDeclaration(name, value, _(declaration).descriptors)) {
		return false;
	}
	const expanded = CSSValues.expandShorthandValue(name, value);
	// A shorthand that can't be expanded (`font: menu`, a system font) is
	// stored whole. It still replaces any of its longhands declared earlier,
	// per CSSOM's "set a CSS declaration".
	let changed = false;
	if (!expanded) {
		for (const longhand of CSSValues.getLonghands(name) ?? []) {
			if (
				cascade &&
				findDeclaration(declaration, longhand)?.important &&
				!important
			) {
				continue;
			}
			changed = removeDeclaration(declaration, longhand) || changed;
		}
		return storeDeclaration(declaration, name, value, important, cascade) ||
			changed;
	}
	changed = removeDeclaration(declaration, name);
	for (const longhand of CSSValues.getLonghands(name)!) {
		if (longhand in expanded) {
			continue;
		}
		if (
			cascade && findDeclaration(declaration, longhand)?.important && !important
		) {
			continue;
		}
		changed = removeDeclaration(declaration, longhand) || changed;
	}
	for (const [longhand, longhandValue] of Object.entries(expanded)) {
		changed =
			storeDeclaration(
				declaration,
				longhand,
				longhandValue,
				important,
				cascade,
			) || changed;
	}
	return changed;
}

// Returns "" when the longhands do not agree on one value.
function getShorthandValue(
	declaration: CSSStyleDeclaration,
	shorthand: string,
	longhands: readonly string[],
): string {
	let important: boolean | null = null;
	for (const longhand of longhands) {
		const declared = findDeclaration(declaration, longhand);
		if (!declared) {
			return "";
		}
		if (important === null) {
			important = declared.important;
		} else if (important !== declared.important) {
			return "";
		}
	}
	return CSSValues.serializeShorthandValue(
		shorthand,
		longhands,
		(longhand) => findDeclaration(declaration, longhand)!.value,
	);
}

// The declaration block of a style rule, which has an IDL attribute for every
// property. At-rule descriptor blocks don't. `cssFloat` exists here but not
// on an @page rule's block.
export class CSSStyleProperties extends CSSStyleDeclaration {}

// Finds the window whose DOMException a stylesheet error should use. A sheet
// reaches its document through its owner node. A constructed sheet has no
// owner node, so the realm whose bindings are running is used.
function getSheetView(
	sheet: CSSStyleSheet | null | undefined,
): object | undefined {
	const owner = sheet ? sheet.ownerNode : null;
	const document = owner === null ? null : owner.ownerDocument;
	return document === null ? undefined : (document.defaultView ?? undefined);
}

export function typeError(
	message: string,
	sheet?: CSSStyleSheet | null,
): TypeError {
	const view = getSheetView(sheet) ?? getActiveRealm()?.global;
	const Constructor =
		(view as unknown as {TypeError?: typeof TypeError} | undefined)
			?.TypeError ?? TypeError;
	return new Constructor(message);
}

export function domException(
	message: string,
	name: string,
	sheet?: CSSStyleSheet | null,
): DOMException {
	const view = getSheetView(sheet) ?? getActiveRealm()?.global;
	const Exception =
		(view as unknown as {DOMException?: typeof DOMException} | undefined)
			?.DOMException ?? DOMException;
	return new Exception(message, name);
}

// Called when a sheet changes. Kept in a map so that rules can notify the
// sheet's owner without the sheet exposing a method to authors.
export const sheetNotifiers = new WeakMap<
	CSSStyleSheet,
	(added?: CSSRule) => void
>();

// Sheets whose rules are being built. Building a rule changes it, but these
// changes must not notify anyone: otherwise a shadow root's sheet would
// restyle its root once per rule, from inside the parse that the restyle
// started.
const sheetsBeingBuilt = new WeakSet<CSSStyleSheet>();

// Whether the rule never affects computed style. Adding or removing one skips
// reparsing every sheet and restyling the document, which matters for pages
// that add @keyframes one at a time.
function stylesNothing(rule: CSSRule): boolean {
	return (
		implementsInterface(rule, CSSKeyframesRule) ||
		implementsInterface(rule, CSSFontFaceRule) ||
		implementsInterface(rule, CSSPageRule) ||
		implementsInterface(rule, CSSCounterStyleRule) ||
		implementsInterface(rule, CSSPropertyRule) ||
		implementsInterface(rule, CSSFontPaletteValuesRule) ||
		implementsInterface(rule, CSSFontFeatureValuesRule)
	);
}

// Marks a sheet as changed. `added` is the inserted rule, if inserting it was
// the only change.
function sheetChanged(
	sheet: CSSStyleSheet | null | undefined,
	added?: CSSRule,
): void {
	for (
		let changed = sheet;
		changed;
		changed = _(changed).ownerRule?.parentStyleSheet
	) {
		_(changed).version++;
	}
	if (sheet && !sheetsBeingBuilt.has(sheet)) {
		sheetNotifiers.get(sheet)?.(added);
	}
}

function buildRules<T>(sheet: CSSStyleSheet | null, build: () => T): T {
	if (sheet === null || sheetsBeingBuilt.has(sheet)) {
		return build();
	}
	sheetsBeingBuilt.add(sheet);
	try {
		return build();
	} finally {
		sheetsBeingBuilt.delete(sheet);
	}
}

interface IndexedCollection {
	readonly length: number;
	item(index: number): unknown;
	[index: number]: unknown;
}

// How many index properties a list has defined on itself, kept in its
// record.
interface IndexedSlots {
	indexCount?: number;
}

function indexedSlots(list: object): IndexedSlots {
	return _(list) as IndexedSlots;
}

// Defines index properties so that `list[0]` works like `list.item(0)`. They
// read through item() so the values stay live. Accessors are cheaper than a
// Proxy, where every non-index read goes through the get trap and every
// method read needs a bind.
export function syncIndexed(
	collection: object,
	items?: readonly unknown[],
): void {
	const list = collection as IndexedCollection;
	const previous = indexedSlots(list).indexCount ?? 0;
	const length = items ? items.length : list.length;
	for (let index = previous; index < length; index++) {
		Object.defineProperty(list, index, {
			get: items
				? (): unknown => items[index]
				: (): unknown => list.item(index) ?? undefined,
			enumerable: true,
			configurable: true,
		});
	}
	for (let index = length; index < previous; index++) {
		delete list[index];
	}
	indexedSlots(list).indexCount = length;
}

export interface MediaListSlots {
	// Mutated in place, so a list an author holds stays current.
	media: string[];
	onChange: (() => void) | null;
}

export interface MediaList {
	readonly [internals]: MediaListSlots;
}

/** The media queries a sheet or an `@media` rule applies under. */
export class MediaList implements globalThis.MediaList {
	[index: number]: string;

	constructor(mediaText = "", onChange?: () => void) {
		seal(this, new.target, MediaList);
		const slots = _(this);
		slots.media = [];
		slots.onChange = onChange ?? null;
		parseMediaText(this, mediaText);
	}

	get mediaText(): string {
		return _(this).media.join(", ");
	}

	set mediaText(text: string) {
		parseMediaText(this, text);
		_(this).onChange?.();
	}

	get length(): number {
		return _(this).media.length;
	}

	item(index: number): string | null {
		return _(this).media[index] ?? null;
	}

	// Parsed as a SINGLE media query. A comma-separated list parses to
	// nothing and the call does nothing.
	appendMedium(medium: string): void {
		if (arguments.length === 0) {
			throw typeError("appendMedium requires a medium");
		}
		const text = CSSValues.stripCSSComments(String(medium));
		if (
			text.trim() === "" || CSSValues.splitMediaQueryList(text).length !== 1
		) {
			return;
		}
		const query = CSSValues.readMediaQuery(text);
		const slots = _(this);
		if (slots.media.includes(query)) {
			return;
		}
		slots.media.push(query);
		syncIndexed(this);
		slots.onChange?.();
	}

	deleteMedium(medium: string): void {
		if (arguments.length === 0) {
			throw typeError("deleteMedium requires a medium");
		}
		const text = CSSValues.stripCSSComments(String(medium));
		const query = CSSValues.splitMediaQueryList(text).length === 1
			? CSSValues.readMediaQuery(text)
			: "";
		const slots = _(this);
		const kept = slots.media.filter((entry) => entry !== query);
		if (kept.length === slots.media.length) {
			throw domException(`No such medium: ${medium}`, "NotFoundError");
		}
		slots.media.length = 0;
		slots.media.push(...kept);
		syncIndexed(this);
		slots.onChange?.();
	}

	[Symbol.iterator](): ArrayIterator<string> {
		return _(this).media[Symbol.iterator]();
	}

	toString(): string {
		return this.mediaText;
	}
}

declareSealedRoot(MediaList);

export function parseMediaText(list: MediaList, text: string): void {
	const listSlots = _(list);
	listSlots.media.length = 0;
	const stripped = CSSValues.stripCSSComments(String(text ?? ""));
	if (stripped.trim() !== "") {
		for (const query of CSSValues.splitMediaQueryList(stripped)) {
			listSlots.media.push(CSSValues.readMediaQuery(query));
		}
	}
	syncIndexed(list);
}

function detachRule(rule: CSSRule): void {
	_(rule).parentRule = null;
	detachFromSheet(rule);
}

function detachFromSheet(rule: CSSRule): void {
	const slots = _(rule as CSSGroupingRule);
	slots.parentStyleSheet = null;
	for (const child of slots.rules ?? []) {
		detachFromSheet(child);
	}
}

const RULE_TYPES = {
	STYLE_RULE: 1,
	CHARSET_RULE: 2,
	IMPORT_RULE: 3,
	MEDIA_RULE: 4,
	FONT_FACE_RULE: 5,
	PAGE_RULE: 6,
	KEYFRAMES_RULE: 7,
	KEYFRAME_RULE: 8,
	NAMESPACE_RULE: 10,
	COUNTER_STYLE_RULE: 11,
	SUPPORTS_RULE: 12,
	FONT_FEATURE_VALUES_RULE: 14,
} as const;

interface CSSRuleSlots {
	parentRule: CSSRule | null;
	// Null once the rule is removed. Removing a rule also clears its own
	// parentRule, but the rules inside it keep theirs.
	parentStyleSheet: CSSStyleSheet | null;
}

export interface CSSRule {
	readonly [internals]: CSSRuleSlots;
}

export abstract class CSSRule {
	static readonly STYLE_RULE = RULE_TYPES.STYLE_RULE;
	static readonly CHARSET_RULE = RULE_TYPES.CHARSET_RULE;
	static readonly IMPORT_RULE = RULE_TYPES.IMPORT_RULE;
	static readonly MEDIA_RULE = RULE_TYPES.MEDIA_RULE;
	static readonly FONT_FACE_RULE = RULE_TYPES.FONT_FACE_RULE;
	static readonly PAGE_RULE = RULE_TYPES.PAGE_RULE;
	static readonly KEYFRAMES_RULE = RULE_TYPES.KEYFRAMES_RULE;
	static readonly KEYFRAME_RULE = RULE_TYPES.KEYFRAME_RULE;
	static readonly NAMESPACE_RULE = RULE_TYPES.NAMESPACE_RULE;
	static readonly COUNTER_STYLE_RULE = RULE_TYPES.COUNTER_STYLE_RULE;
	static readonly SUPPORTS_RULE = RULE_TYPES.SUPPORTS_RULE;
	static readonly FONT_FEATURE_VALUES_RULE =
		RULE_TYPES.FONT_FEATURE_VALUES_RULE;

	constructor(
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		// Never reached. See EventTargetBase.
		if (new.target === undefined) {
			(this as {unused?: undefined}).unused = undefined;
		}
		seal(this, new.target, CSSRule);
		const slots = _(this);
		slots.parentRule = parentRule;
		slots.parentStyleSheet = parentStyleSheet;
	}

	abstract get type(): number;
	abstract get cssText(): string;

	get parentRule(): CSSRule | null {
		return _(this).parentRule;
	}

	get parentStyleSheet(): CSSStyleSheet | null {
		return _(this).parentStyleSheet;
	}
}

declareSealedRoot(CSSRule);

for (const [name, value] of Object.entries(RULE_TYPES)) {
	Object.defineProperty(CSSRule.prototype, name, {value, enumerable: true});
}

function notifyRule(rule: CSSRule): void {
	sheetChanged(rule.parentStyleSheet);
}

interface CSSGroupingRuleSlots extends CSSRuleSlots {
	// Null until there is a rule, or a list of them for one to be added to.
	rules: CSSRule[] | null;
	ruleList: CSSRuleList | null;
}

export interface CSSGroupingRule {
	readonly [internals]: CSSGroupingRuleSlots;
}

export abstract class CSSGroupingRule extends CSSRule {
	constructor(
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule);
		const rules = build?.(this) ?? [];
		if (rules.length > 0) {
			_(this).rules = rules;
		}
	}

	get cssRules(): CSSRuleList {
		const slots = _(this);
		return slots.ruleList ??= createRuleList(slots.rules ??= []);
	}

	insertRule(text: string, index = 0): number {
		if (arguments.length === 0) {
			throw typeError(
				"insertRule requires a rule",
				this.parentStyleSheet ?? undefined,
			);
		}
		const slots = _(this);
		if (index > (slots.rules?.length ?? 0)) {
			throw domException(
				`Cannot insert at index ${index}`,
				"IndexSizeError",
				this.parentStyleSheet,
			);
		}
		const inserted = parseRuleText(text, this.parentStyleSheet, this);
		if (
			implementsInterface(inserted, CSSImportRule) ||
			implementsInterface(inserted, CSSNamespaceRule)
		) {
			throw domException(
				"Only a stylesheet may hold that rule",
				"HierarchyRequestError",
				this.parentStyleSheet,
			);
		}
		(slots.rules ??= []).splice(index, 0, inserted);
		if (slots.ruleList !== null) {
			syncIndexed(slots.ruleList);
		}
		notifyRule(this);
		return index;
	}

	deleteRule(index: number): void {
		if (arguments.length === 0) {
			throw typeError(
				"deleteRule requires an index",
				this.parentStyleSheet ?? undefined,
			);
		}
		const slots = _(this);
		if (slots.rules === null || index >= slots.rules.length) {
			throw domException(
				`Cannot delete at index ${index}`,
				"IndexSizeError",
				this.parentStyleSheet,
			);
		}
		detachRule(slots.rules[index]);
		slots.rules.splice(index, 1);
		if (slots.ruleList !== null) {
			syncIndexed(slots.ruleList);
		}
		notifyRule(this);
	}
}

const NO_CHILD_RULES: readonly CSSRule[] = Object.freeze([]);

/** The rules in a sheet or a rule, without making a rule's list for a page. */
export function getChildRules(
	container: CSSStyleSheet | CSSGroupingRule,
): readonly CSSRule[] {
	const slots = _(container);
	// A sheet's text may not be parsed yet.
	if ("pendingText" in slots) {
		slots.sync();
	}
	return slots.rules ?? NO_CHILD_RULES;
}

function serializeGroupRules(group: CSSGroupingRule): string {
	return getChildRules(group)
		.map((rule) => `\n  ${rule.cssText.replace(/\n/g, "\n  ")}`)
		.join("");
}

export abstract class CSSConditionRule extends CSSGroupingRule {
	abstract get conditionText(): string;
}

// Applies parsed declarations to a block without serializing and reparsing
// them, as setting cssText would. Filters declarations the same way the
// cssText setter does.
function assignDeclarations(
	block: CSSStyleDeclaration,
	declarations: readonly CSSValues.CSSDeclaration[],
): void {
	applyDeclarations(block, declarations);
	flushStyleAttribute(block);
}

function applyDeclarations(
	block: CSSStyleDeclaration,
	declarations: readonly CSSValues.CSSDeclaration[],
): void {
	for (const declaration of declarations) {
		if (!isSupportedDeclaration(block, declaration.name)) {
			continue;
		}
		const {name, value, important} = declaration;
		applyDeclaration(block, name, value, important, true);
	}
}

// A block is asked for its names several times in a row as its rule is filed,
// and rarely after.
let lastNamed: RuleBlock | null = null;
let lastNames: readonly string[] = [];

/**
 * A style rule's declarations, kept as written until something reads one.
 * Most rules on a page match nothing, and are never parsed.
 */
class RuleBlock implements CSSValues.DeclarationBlock {
	// Null once parsed, unless it holds a shorthand that is not expanded,
	// which the parsed block can't give back.
	declare written: readonly CSSValues.CSSDeclaration[] | null;
	declare parsed: CSSValues.DeclarationBlock | null;

	constructor(written: readonly CSSValues.CSSDeclaration[]) {
		this.written = written;
		this.parsed = null;
	}

	get names(): readonly string[] | null {
		if (this.parsed !== null) {
			return null;
		}
		if (lastNamed !== this) {
			lastNamed = this;
			lastNames = this.written!.flatMap(({name}) =>
				CSSValues.isSupportedProperty(name)
					? CSSValues.getLonghands(name) ?? name
					: []);
		}
		return lastNames;
	}

	get declarations(): Record<string, string> {
		return (this.parsed ?? parseRuleBlock(this)).declarations;
	}

	get important(): Record<string, boolean> | null {
		return (this.parsed ?? parseRuleBlock(this)).important;
	}
}

function parseRuleBlock(block: RuleBlock): CSSValues.DeclarationBlock {
	const style = new CSSStyleProperties({});
	applyDeclarations(style, CSSValues.serializeWritten(block.written!));
	const {declarations} = _(style);
	const parsed = CSSValues.createDeclarationBlock(declarations);
	if (import.meta.litest) {
		for (const name of Object.keys(parsed.declarations)) {
			for (const each of CSSValues.getLonghands(name) ?? [name]) {
				if (!block.names!.includes(each)) {
					throw new Error(`A rule declares ${each}, which it did not name`);
				}
			}
		}
	}
	block.parsed = parsed;
	if (declarations.every(({name}) =>
		CSSValues.getLonghands(name) === undefined)) {
		block.written = null;
	}
	return parsed;
}

defineSteps(CSSGroupingRule, {rules: null, ruleList: null});

interface CSSStyleRuleSlots extends CSSGroupingRuleSlots {
	// Text once it has been read as text.
	selector: SelectorList | string;
	// Null once the cascade has its block, unless the page has read it. The
	// block can make it again.
	style: CSSStyleDeclaration | null;
	styleRead: boolean;
	block: CSSValues.DeclarationBlock | null;
}

export interface CSSStyleRule {
	readonly [internals]: CSSStyleRuleSlots;
}

export class CSSStyleRule extends CSSGroupingRule {
	constructor(
		selectors: SelectorList,
		written: readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		const slots = _(this);
		slots.selector = selectors;
		slots.block = new RuleBlock(written);
	}

	get type(): number {
		return RULE_TYPES.STYLE_RULE;
	}

	// Serialized on first read, because whether `*|E` keeps its prefix
	// depends on `@namespace` rules that are only in place once parsing
	// finishes.
	get selectorText(): string {
		const slots = _(this);
		if (typeof slots.selector !== "string") {
			slots.selector = serializeSelectorText(
				slots.selector,
				getSheetNamespaces(this.parentStyleSheet),
			);
		}
		return slots.selector;
	}

	/** A selector that does not parse leaves the rule unchanged. */
	set selectorText(selector: string) {
		const selectors = parseSelectorList(selector);
		if (!selectors) {
			return;
		}
		_(this).selector = selectors;
		notifyRule(this);
	}

	get style(): CSSStyleDeclaration {
		_(this).styleRead = true;
		return getRuleStyle(this);
	}

	/** `[PutForwards=cssText]`: assigning a block assigns its text. */
	set style(text: string) {
		this.style.cssText = String(text);
	}

	get cssText(): string {
		const declarations = getRuleStyle(this).cssText;
		const nested = serializeGroupRules(this);
		const selector = this.selectorText;
		if (nested) {
			return `${selector} { ${declarations}${nested}\n}`;
		}
		return declarations ? `${selector} { ${declarations} }` : `${selector} { }`;
	}
}

defineSteps(CSSStyleRule, {styleRead: false});

/** A rule's selectors, compiled, without making their text for a page. */
export function getRuleSelectors(rule: CSSStyleRule): SelectorList {
	const {selector} = _(rule);
	return typeof selector === "string" ? parseSelectorList(selector)! : selector;
}

interface CSSStyleRuleRecord extends CSSStyleRuleSlots {}

class CSSStyleRuleRecord {
	constructor() {
		this.parentRule = null;
		this.parentStyleSheet = null;
		this.selector = "";
		this.block = null;
		this.style = null;
	}
}

defineRecord(CSSStyleRule, CSSStyleRuleRecord);

function getRuleStyle(rule: CSSStyleRule): CSSStyleDeclaration {
	const slots = _(rule);
	if (slots.style === null) {
		const block = slots.block!;
		slots.style = new CSSStyleProperties({parentRule: rule});
		const {written} = block;
		if (written != null) {
			applyDeclarations(slots.style, CSSValues.serializeWritten(written));
		} else {
			for (const [name, value] of Object.entries(block.declarations)) {
				storeDeclaration(
					slots.style,
					name,
					value,
					block.important?.[name] === true,
				);
			}
		}
		invalidateDeclaration(slots.style);
		_(slots.style).block = block;
		slots.block = null;
	}
	return slots.style;
}

// The order of rules at the start of a sheet: @layer statements, then @import
// rules, then @namespace rules. An @import or @namespace anywhere else is
// dropped, per css-cascade-5 and css-namespaces-3.
const PRELUDE_LAYERS = 0;
const PRELUDE_IMPORTS = 1;
const PRELUDE_NAMESPACES = 2;
const PRELUDE_OVER = 3;

function getPreludeStage(rule: CSSRule): number {
	if (implementsInterface(rule, CSSLayerStatementRule)) {
		return PRELUDE_LAYERS;
	}
	if (implementsInterface(rule, CSSImportRule)) {
		return PRELUDE_IMPORTS;
	}
	if (implementsInterface(rule, CSSNamespaceRule)) {
		return PRELUDE_NAMESPACES;
	}
	return PRELUDE_OVER;
}

function addNamespace(
	namespaces: SelectorNamespaces,
	rule: CSSNamespaceRule,
): void {
	if (rule.prefix === "") {
		namespaces.default = rule.namespaceURI;
	} else {
		namespaces.prefixes.set(
			CSSTree.ident.decode(rule.prefix),
			rule.namespaceURI,
		);
	}
}

export function getSheetNamespaces(
	sheet: CSSStyleSheet | null,
): SelectorNamespaces | undefined {
	if (!sheet) {
		return undefined;
	}
	const namespaces: SelectorNamespaces = {default: null, prefixes: new Map()};
	const rules = _(sheet).rules;
	for (let index = 0; index < rules.length; index++) {
		const rule = rules[index];
		if (getPreludeStage(rule) === PRELUDE_OVER) {
			break;
		}
		if (!(implementsInterface(rule, CSSNamespaceRule))) {
			continue;
		}
		addNamespace(namespaces, rule);
	}
	return namespaces;
}

// One class per at-rule that declares descriptors. A descriptor is
// named only inside its own at-rule, so `src` exists on
// CSSFontFaceDescriptors and nothing else.

export const DESCRIPTOR_BLOCKS = new Map<string, typeof CSSStyleDeclaration>();

interface CSSDeclarationBlockOwnerSlots extends CSSRuleSlots {
	style: CSSStyleDeclaration;
}

interface CSSDeclarationBlockOwner extends CSSRule {
	readonly [internals]: CSSDeclarationBlockOwnerSlots;
}

// Creates the declaration block of an at-rule. Called by the constructors of
// @font-face, @page, keyframe, @counter-style, @property and
// @font-palette-values rules.
function initDeclarationBlock(
	rule: CSSDeclarationBlockOwner,
	atRule: string,
	block: string | readonly CSSValues.CSSDeclaration[],
): void {
	const Block =
		(atRule ? DESCRIPTOR_BLOCKS.get(atRule) : undefined) ?? CSSStyleProperties;
	const ruleSlots = _(rule);
	ruleSlots.style = new Block({
		parentRule: rule,
		// A descriptor block declares descriptors, not CSS properties, so
		// the property index does not restrict what it may hold.
		descriptors: atRule,
		keyframe: implementsInterface(rule, CSSKeyframeRule),
	});
	if (typeof block === "string") {
		ruleSlots.style.cssText = block;
	} else {
		assignDeclarations(ruleSlots.style, block);
	}
}

function declarationBlockText(
	prelude: string,
	style: CSSStyleDeclaration,
): string {
	const declarations = style.cssText;
	return declarations ? `${prelude} { ${declarations} }` : `${prelude} { }`;
}

export interface CSSFontFaceRule {
	readonly [internals]: CSSDeclarationBlockOwnerSlots;
}

/** `@font-face`: parsed, but fonts are never loaded. */
export class CSSFontFaceRule extends CSSRule {
	constructor(
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		super(parentStyleSheet, parentRule);
		initDeclarationBlock(this, "@font-face", block);
	}

	get type(): number {
		return RULE_TYPES.FONT_FACE_RULE;
	}

	get style(): CSSStyleDeclaration {
		return _(this).style;
	}

	/** `[PutForwards=cssText]`: assigning a block assigns its text. */
	set style(text: string) {
		_(this).style.cssText = String(text);
	}

	get cssText(): string {
		return declarationBlockText("@font-face", _(this).style);
	}
}

// Declarations that follow a nested rule, or sit in a conditional rule
// nested in a style rule. They apply with the enclosing style rule's
// selectors, in the place they were written.
interface CSSNestedDeclarationsSlots extends CSSRuleSlots {
	style: CSSStyleProperties;
}

export interface CSSNestedDeclarations {
	readonly [internals]: CSSNestedDeclarationsSlots;
}

export class CSSNestedDeclarations extends CSSRule {
	constructor(
		block: readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		super(parentStyleSheet, parentRule);
		const slots = _(this);
		slots.style = new CSSStyleProperties({parentRule: this});
		assignDeclarations(slots.style, block);
	}

	get type(): number {
		return 0;
	}

	get style(): CSSStyleDeclaration {
		return _(this).style;
	}

	/** `[PutForwards=cssText]`: assigning a block assigns its text. */
	set style(text: string) {
		_(this).style.cssText = String(text);
	}

	get cssText(): string {
		return _(this).style.cssText;
	}
}

Object.defineProperty(CSSNestedDeclarations.prototype, Symbol.toStringTag, {
	value: "CSSNestedDeclarations",
	configurable: true,
});

interface CSSPageRuleSlots extends CSSDeclarationBlockOwnerSlots {
	selectorText: string;
}

export interface CSSPageRule {
	readonly [internals]: CSSPageRuleSlots;
}

/** `@page`: the page selector and its descriptors. */
export class CSSPageRule extends CSSRule {
	constructor(
		selectorText: string,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		super(parentStyleSheet, parentRule);
		initDeclarationBlock(this, "@page", block);
		_(this).selectorText = CSSValues.serializePageSelector(selectorText);
	}

	get type(): number {
		return RULE_TYPES.PAGE_RULE;
	}

	get selectorText(): string {
		return _(this).selectorText;
	}

	set selectorText(selector: string) {
		_(this).selectorText = CSSValues.serializePageSelector(String(selector));
		notifyRule(this);
	}

	get style(): CSSStyleDeclaration {
		return _(this).style;
	}

	/** `[PutForwards=cssText]`: assigning a block assigns its text. */
	set style(text: string) {
		_(this).style.cssText = String(text);
	}

	get cssText(): string {
		const slots = _(this);
		return declarationBlockText(
			slots.selectorText ? `@page ${slots.selectorText}` : "@page",
			slots.style,
		);
	}
}

// A named at-rule with a descriptor block, `@counter-style x { ... }`
// and the like: the name is the prelude and the block holds the
// descriptors.
interface CSSNamedRuleSlots extends CSSDeclarationBlockOwnerSlots {
	name: string;
}

interface CSSNamedRule extends CSSDeclarationBlockOwner {
	readonly [internals]: CSSNamedRuleSlots;
}

function initNamedRule(
	rule: CSSNamedRule,
	atRule: string,
	name: string,
	block: string | readonly CSSValues.CSSDeclaration[],
): void {
	initDeclarationBlock(rule, atRule, block);
	_(rule).name = name.trim();
}

export interface CSSCounterStyleRule {
	readonly [internals]: CSSNamedRuleSlots;
}

/** `@counter-style`: a counter's name and the descriptors that define it. */
export class CSSCounterStyleRule extends CSSRule {
	constructor(
		name: string,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		initNamedRule(this, "@counter-style", name, block);
	}

	get type(): number {
		return RULE_TYPES.COUNTER_STYLE_RULE;
	}

	get name(): string {
		return _(this).name;
	}

	set name(name: string) {
		const text = String(name).trim();
		if (!text) {
			return;
		}
		_(this).name = text;
		notifyRule(this);
	}

	get cssText(): string {
		const slots = _(this);
		return declarationBlockText(`@counter-style ${slots.name}`, slots.style);
	}
}

export interface CSSPropertyRule {
	readonly [internals]: CSSNamedRuleSlots;
}

/** `@property`: a custom property's registration. */
export class CSSPropertyRule extends CSSRule {
	constructor(
		name: string,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		initNamedRule(this, "@property", name, block);
	}

	get type(): number {
		return 0;
	}

	get name(): string {
		return _(this).name;
	}

	get syntax(): string {
		return _(this).style.getPropertyValue("syntax");
	}

	get inherits(): boolean {
		return _(this).style.getPropertyValue("inherits") === "true";
	}

	get initialValue(): string | null {
		return _(this).style.getPropertyValue("initial-value") || null;
	}

	get cssText(): string {
		const slots = _(this);
		return declarationBlockText(`@property ${slots.name}`, slots.style);
	}
}

export interface CSSFontPaletteValuesRule {
	readonly [internals]: CSSNamedRuleSlots;
}

/** `@font-palette-values`: a palette's name and its descriptors. */
export class CSSFontPaletteValuesRule extends CSSRule {
	constructor(
		name: string,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		initNamedRule(this, "@font-palette-values", name, block);
	}

	get type(): number {
		return 0;
	}

	get name(): string {
		return _(this).name;
	}

	get fontFamily(): string {
		return _(this).style.getPropertyValue("font-family");
	}

	get basePalette(): string {
		return _(this).style.getPropertyValue("base-palette");
	}

	get overrideColors(): string {
		return _(this).style.getPropertyValue("override-colors");
	}

	get cssText(): string {
		const slots = _(this);
		return declarationBlockText(
			`@font-palette-values ${slots.name}`,
			slots.style,
		);
	}
}

interface CSSKeyframeRuleSlots extends CSSDeclarationBlockOwnerSlots {
	keyText: string;
}

export interface CSSKeyframeRule {
	readonly [internals]: CSSKeyframeRuleSlots;
}

/** One keyframe of an `@keyframes` rule: its offsets and its declarations. */
export class CSSKeyframeRule extends CSSRule {
	constructor(
		keyText: string,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		super(parentStyleSheet, parentRule);
		initDeclarationBlock(this, "", block);
		_(this).keyText = CSSValues.serializeKeyText(keyText);
	}

	get type(): number {
		return RULE_TYPES.KEYFRAME_RULE;
	}

	get keyText(): string {
		return _(this).keyText;
	}

	set keyText(text: string) {
		const serialized = CSSValues.serializeKeyText(String(text));
		if (!serialized) {
			throw domException(
				`Cannot parse keyText: ${text}`,
				"SyntaxError",
				this.parentStyleSheet,
			);
		}
		_(this).keyText = serialized;
		notifyRule(this);
	}

	get style(): CSSStyleDeclaration {
		return _(this).style;
	}

	/** `[PutForwards=cssText]`: assigning a block assigns its text. */
	set style(text: string) {
		_(this).style.cssText = String(text);
	}

	get cssText(): string {
		const slots = _(this);
		return declarationBlockText(slots.keyText, slots.style);
	}
}

interface CSSMediaRuleSlots extends CSSGroupingRuleSlots {
	media: MediaList;
}

export interface CSSMediaRule {
	readonly [internals]: CSSMediaRuleSlots;
}

/** `@media`: the rules that apply when the viewport matches. */
export class CSSMediaRule extends CSSConditionRule {
	constructor(
		mediaText: string,
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		_(this).media = new MediaList(mediaText, () => notifyRule(this));
	}

	get type(): number {
		return RULE_TYPES.MEDIA_RULE;
	}

	get media(): MediaList {
		return _(this).media;
	}

	/** `[PutForwards=mediaText]`: assigning a media list assigns its text. */
	set media(text: string) {
		_(this).media.mediaText = String(text);
	}

	/** Read-only. Authors change it through `media`. */
	get conditionText(): string {
		return _(this).media.mediaText;
	}

	get cssText(): string {
		return `@media ${this.conditionText} {${serializeGroupRules(this)}\n}`;
	}
}

// Serializes a condition rule whose condition is kept as authored:
// `@supports` or `@container`.
function conditionRuleText(
	atKeyword: string,
	conditionText: string,
	rule: CSSGroupingRule,
): string {
	const condition = conditionText ? ` ${conditionText}` : "";
	return `${atKeyword}${condition} {${serializeGroupRules(rule)}\n}`;
}

/** `@supports`: its rules apply if its condition is supported. */
interface CSSSupportsRuleSlots extends CSSGroupingRuleSlots {
	conditionText: string;
}

export interface CSSSupportsRule {
	readonly [internals]: CSSSupportsRuleSlots;
}

export class CSSSupportsRule extends CSSConditionRule {
	constructor(
		conditionText: string,
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		_(this).conditionText = conditionText.trim();
	}

	get type(): number {
		return RULE_TYPES.SUPPORTS_RULE;
	}

	get conditionText(): string {
		return _(this).conditionText;
	}

	get cssText(): string {
		return conditionRuleText("@supports", _(this).conditionText, this);
	}
}

interface CSSContainerRuleSlots extends CSSGroupingRuleSlots {
	conditionText: string;
	containerName: string;
	containerQuery: string;
}

export interface CSSContainerRule {
	readonly [internals]: CSSContainerRuleSlots;
}

/**
 * `@container`: parsed, but its condition is never evaluated. Its rules
 * always apply, unless it is nested in a style rule, where they are ignored.
 */
export class CSSContainerRule extends CSSConditionRule {
	constructor(
		conditionText: string,
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		const slots = _(this);
		slots.conditionText = conditionText.trim();
		// The prelude does not change for this rule, so its parts are read
		// once here.
		const parts = CSSValues.getContainerParts(this.conditionText);
		slots.containerName = parts.name;
		slots.containerQuery = parts.query;
	}

	get type(): number {
		return 0;
	}

	get conditionText(): string {
		return _(this).conditionText;
	}

	get cssText(): string {
		return conditionRuleText("@container", _(this).conditionText, this);
	}

	get containerName(): string {
		return _(this).containerName;
	}

	get containerQuery(): string {
		return _(this).containerQuery;
	}
}

interface CSSScopeRuleSlots extends CSSGroupingRuleSlots {
	prelude: string;
	scopeStart: string | null;
	scopeEnd: string | null;
}

export interface CSSScopeRule {
	readonly [internals]: CSSScopeRuleSlots;
}

/** `@scope`: its rules apply between its scoping roots and limits. */
export class CSSScopeRule extends CSSGroupingRule {
	constructor(
		prelude: string,
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		const slots = _(this);
		slots.prelude = prelude.trim();
		// The prelude does not change for this rule, so its parts are read
		// once here.
		const limits = CSSValues.getScopeLimits(slots.prelude);
		slots.scopeStart = limits.start;
		slots.scopeEnd = limits.end;
	}

	get type(): number {
		return 0;
	}

	get start(): string | null {
		return _(this).scopeStart;
	}

	get end(): string | null {
		return _(this).scopeEnd;
	}

	get cssText(): string {
		const slots = _(this);
		const prelude = slots.prelude ? ` ${slots.prelude}` : "";
		return `@scope${prelude} {${serializeGroupRules(this)}\n}`;
	}
}

/** `@starting-style`: parsed, but its rules never apply. */
export class CSSStartingStyleRule extends CSSGroupingRule {
	get type(): number {
		return 0;
	}

	get cssText(): string {
		return `@starting-style {${serializeGroupRules(this)}\n}`;
	}
}

interface CSSLayerBlockRuleSlots extends CSSGroupingRuleSlots {
	name: string;
}

export interface CSSLayerBlockRule {
	readonly [internals]: CSSLayerBlockRuleSlots;
}

/**
 * `@layer name { ... }`: its rules cascade in the named layer, or in an
 * anonymous one if it has no name.
 */
export class CSSLayerBlockRule extends CSSGroupingRule {
	constructor(
		name: string,
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		_(this).name = name;
	}

	get type(): number {
		return 0;
	}

	get name(): string {
		return _(this).name;
	}

	get cssText(): string {
		const slots = _(this);
		const name = slots.name ? ` ${slots.name}` : "";
		return `@layer${name} {${serializeGroupRules(this)}\n}`;
	}
}

interface CSSLayerStatementRuleSlots extends CSSRuleSlots {
	names: string[];
}

export interface CSSLayerStatementRule {
	readonly [internals]: CSSLayerStatementRuleSlots;
}

/** `@layer a, b;`: the layer order, declared without a block. */
export class CSSLayerStatementRule extends CSSRule {
	constructor(
		names: readonly string[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
	) {
		super(parentStyleSheet, parentRule);
		_(this).names = [...names];
	}

	get type(): number {
		return 0;
	}

	get nameList(): readonly string[] {
		return _(this).names;
	}

	get cssText(): string {
		return `@layer ${_(this).names.join(", ")};`;
	}
}

interface CSSNamespaceRuleSlots extends CSSRuleSlots {
	prefix: string;
	namespaceURI: string;
}

export interface CSSNamespaceRule {
	readonly [internals]: CSSNamespaceRuleSlots;
}

/** `@namespace`: a prefix bound to a namespace URI. */
export class CSSNamespaceRule extends CSSRule {
	constructor(
		prefix: string,
		namespaceURI: string,
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		const slots = _(this);
		slots.prefix = prefix;
		slots.namespaceURI = namespaceURI;
	}

	get type(): number {
		return RULE_TYPES.NAMESPACE_RULE;
	}

	get prefix(): string {
		return _(this).prefix;
	}

	get namespaceURI(): string {
		return _(this).namespaceURI;
	}

	get cssText(): string {
		const slots = _(this);
		const prefix = slots.prefix ? `${slots.prefix} ` : "";
		return `@namespace ${prefix}url(${CSSValues.serializeCSSString(slots.namespaceURI)});`;
	}
}

// `@import`: parsed, but nothing is fetched, so it adds no rules and its
// styleSheet is always null.
interface CSSImportRuleSlots extends CSSRuleSlots {
	href: string;
	media: MediaList;
	layerName: string | null;
	supportsText: string | null;
}

export interface CSSImportRule {
	readonly [internals]: CSSImportRuleSlots;
}

export class CSSImportRule extends CSSRule {
	constructor(
		href: string,
		mediaText: string,
		layerName: string | null,
		supportsText: string | null,
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		const slots = _(this);
		slots.href = href;
		slots.media = new MediaList(mediaText);
		slots.layerName = layerName;
		slots.supportsText = supportsText;
	}

	get type(): number {
		return RULE_TYPES.IMPORT_RULE;
	}

	get href(): string {
		return _(this).href;
	}

	get media(): MediaList {
		return _(this).media;
	}

	/** `[PutForwards=mediaText]`: assigning a media list assigns its text. */
	set media(text: string) {
		_(this).media.mediaText = String(text);
	}

	get layerName(): string | null {
		return _(this).layerName;
	}

	get supportsText(): string | null {
		return _(this).supportsText;
	}

	get styleSheet(): CSSStyleSheet | null {
		return null;
	}

	get cssText(): string {
		const slots = _(this);
		let out = `@import url(${CSSValues.serializeCSSString(slots.href)})`;
		if (slots.layerName !== null) {
			out += slots.layerName ? ` layer(${slots.layerName})` : " layer";
		}
		if (slots.supportsText !== null) {
			out += ` supports(${slots.supportsText})`;
		}
		const media = slots.media.mediaText;
		if (media) {
			out += ` ${media}`;
		}
		return `${out};`;
	}
}

interface CSSFontFeatureValuesRuleSlots extends CSSRuleSlots {
	fontFamily: string;
	blocks: Map<string, CSSStyleDeclaration>;
}

export interface CSSFontFeatureValuesRule {
	readonly [internals]: CSSFontFeatureValuesRuleSlots;
}

/** `@font-feature-values`: a font family and the feature blocks it names. */
export class CSSFontFeatureValuesRule extends CSSRule {
	constructor(
		fontFamily: string,
		node: CSSTree.StyleSheetNode,
		source: string,
		parentStyleSheet: CSSStyleSheet | null,
	) {
		super(parentStyleSheet, null);
		const slots = _(this);
		slots.blocks = new Map<string, CSSStyleDeclaration>();
		slots.fontFamily = fontFamily.trim();
		for (const child of CSSValues.getNodes(node.block ?? {})) {
			if (child.type !== "Atrule" || !child.name) {
				continue;
			}
			const block = new CSSStyleDeclaration({
				parentRule: this,
				descriptors: "@font-feature-values",
			});
			assignDeclarations(block, CSSValues.getBlockDeclarations(child, source));
			slots.blocks.set(toASCIILowercase(child.name), block);
		}
	}

	get type(): number {
		return RULE_TYPES.FONT_FEATURE_VALUES_RULE;
	}

	get fontFamily(): string {
		return _(this).fontFamily;
	}

	set fontFamily(family: string) {
		_(this).fontFamily = String(family).trim();
		notifyRule(this);
	}

	get annotation(): CSSStyleDeclaration {
		return getFeatureBlock(this, "annotation");
	}

	get ornaments(): CSSStyleDeclaration {
		return getFeatureBlock(this, "ornaments");
	}

	get stylistic(): CSSStyleDeclaration {
		return getFeatureBlock(this, "stylistic");
	}

	get swash(): CSSStyleDeclaration {
		return getFeatureBlock(this, "swash");
	}

	get characterVariant(): CSSStyleDeclaration {
		return getFeatureBlock(this, "character-variant");
	}

	get styleset(): CSSStyleDeclaration {
		return getFeatureBlock(this, "styleset");
	}

	get cssText(): string {
		const blocks: string[] = [];
		const slots = _(this);
		for (const [name, block] of slots.blocks) {
			const declarations = block.cssText;
			if (declarations) {
				blocks.push(`\n  @${name} { ${declarations} }`);
			}
		}
		return `@font-feature-values ${slots.fontFamily} {${blocks.join("")}\n}`;
	}
}

function getFeatureBlock(
	rule: CSSFontFeatureValuesRule,
	name: string,
): CSSStyleDeclaration {
	const ruleSlots = _(rule);
	let block = ruleSlots.blocks.get(name);
	if (!block) {
		block = new CSSStyleDeclaration({
			parentRule: rule,
			descriptors: "@font-feature-values",
		});
		ruleSlots.blocks.set(name, block);
	}
	return block;
}

interface CSSKeyframesRuleSlots extends CSSRuleSlots {
	name: string;
	rules: CSSRule[];
	ruleList: CSSRuleList;
}

export interface CSSKeyframesRule {
	readonly [internals]: CSSKeyframesRuleSlots;
}

/** `@keyframes`: its name and the keyframes it holds. */
export class CSSKeyframesRule extends CSSRule {
	constructor(
		name: string,
		parentStyleSheet: CSSStyleSheet | null,
		build?: (rule: CSSKeyframesRule) => CSSRule[],
	) {
		super(parentStyleSheet, null);
		const slots = _(this);
		slots.rules = [];
		slots.name = name.trim();
		slots.ruleList = createRuleList(slots.rules);
		if (build) {
			slots.rules.push(...build(this));
			syncIndexed(slots.ruleList);
		}
		syncIndexed(this, slots.rules);
	}

	get type(): number {
		return RULE_TYPES.KEYFRAMES_RULE;
	}

	get name(): string {
		return _(this).name;
	}

	set name(name: string) {
		_(this).name = String(name);
		notifyRule(this);
	}

	get cssRules(): CSSRuleList {
		return _(this).ruleList;
	}

	get length(): number {
		return _(this).rules.length;
	}

	get cssText(): string {
		const slots = _(this);
		const frames = slots.rules.map((rule) => `\n  ${rule.cssText}`).join("");
		const name = CSSValues.serializeKeyframesName(slots.name);
		return `@keyframes ${name} {${frames}\n}`;
	}

	// Ignores text that isn't exactly one keyframe.
	appendRule(text: string): void {
		let rule: CSSRule;
		try {
			rule = parseRuleText(
				`@keyframes k { ${text} }`,
				this.parentStyleSheet,
				this,
			);
		} catch (_err) {
			return;
		}
		const slots = _(this);
		if (
			implementsInterface(rule, CSSKeyframesRule) &&
			rule.cssRules.length === 1 &&
			parseOnlyRule(String(text))?.type === "Rule"
		) {
			slots.rules.push(...Array.from(rule.cssRules));
			syncIndexed(slots.ruleList);
			syncIndexed(this, slots.rules);
			notifyRule(this);
		}
	}

	deleteRule(select: string): void {
		const key = CSSValues.serializeKeyText(String(select));
		const slots = _(this);
		for (let index = slots.rules.length - 1; index >= 0; index--) {
			if ((slots.rules[index] as CSSKeyframeRule).keyText !== key) {
				continue;
			}
			detachRule(slots.rules[index]);
			slots.rules.splice(index, 1);
			syncIndexed(slots.ruleList);
			syncIndexed(this, slots.rules);
			notifyRule(this);
			return;
		}
	}

	findRule(select: string): CSSKeyframeRule | null {
		const key = CSSValues.serializeKeyText(String(select));
		const slots = _(this);
		for (let index = slots.rules.length - 1; index >= 0; index--) {
			const rule = slots.rules[index] as CSSKeyframeRule;
			if (rule.keyText === key) {
				return rule;
			}
		}
		return null;
	}
}

interface CSSRuleListSlots {
	rules: readonly CSSRule[];
}

export interface CSSRuleList {
	readonly [internals]: CSSRuleListSlots;
}

/** The rules of a stylesheet or a grouping rule. */
export class CSSRuleList {
	constructor(rules: readonly CSSRule[]) {
		seal(this, new.target, CSSRuleList);
		_(this).rules = rules;
	}

	get length(): number {
		return _(this).rules.length;
	}

	item(index: number): CSSRule | null {
		return _(this).rules[index] ?? null;
	}

	[Symbol.iterator](): IterableIterator<CSSRule> {
		return _(this).rules[Symbol.iterator]();
	}
}

declareSealedRoot(CSSRuleList);

function createRuleList(rules: readonly CSSRule[]): CSSRuleList {
	const list = new CSSRuleList(rules);
	syncIndexed(list);
	return list;
}

interface StyleSheetListSlots {
	sheets: readonly CSSStyleSheet[];
}

export interface StyleSheetList {
	readonly [internals]: StyleSheetListSlots;
}

/** The stylesheets of a document or a shadow root. */
export class StyleSheetList {
	constructor(sheets: readonly CSSStyleSheet[]) {
		seal(this, new.target, StyleSheetList);
		_(this).sheets = sheets;
	}

	get length(): number {
		return _(this).sheets.length;
	}

	item(index: number): CSSStyleSheet | null {
		return _(this).sheets[index] ?? null;
	}

	[Symbol.iterator](): IterableIterator<CSSStyleSheet> {
		return _(this).sheets[Symbol.iterator]();
	}
}

declareSealedRoot(StyleSheetList);

/** Only a constructed sheet may be adopted, per spec. */
export const constructedSheets = new WeakSet<CSSStyleSheet>();

// The cascade reads these rules directly instead of reparsing text, so every
// change to them must trigger the same invalidation as changing a `<style>`'s
// text.
interface CSSStyleSheetSlots {
	rules: CSSRule[];
	ruleList: CSSRuleList;
	media: MediaList;
	ownerNode: Element | null;
	ownerRule: CSSRule | null;
	constructed: boolean;
	disabled: boolean;
	href: string | null;
	title: string | null;
	// The owner node's text when this sheet last parsed it.
	text: string | null;
	// Text to parse when the rules are first read, so a copy of a shared sheet
	// costs a parse only if it is used.
	pendingText: string | null;
	// The value of `deliveredBatches` when the text was last parsed.
	textReadAfter: number;
	// Identifies the sheet in cache keys for shadow roots that hold the same
	// sheets.
	serial: number;
	// Incremented when the sheet's rules change, so data derived from them can
	// be checked for staleness.
	version: number;
	// Whether the rules are the same in every shadow root that holds the sheet.
	// Computed at version `sharedAt`.
	shared: boolean;
	sharedAt: number;
	sync(): void;
}

// The number of mutation record batches delivered to any cascade.
let deliveredBatches = 0;

export function countDeliveredBatch(): void {
	deliveredBatches++;
}

// Whether the sheet's text was read since the last batch was delivered.
export function hasReadSinceBatch(sheet: CSSStyleSheet): boolean {
	return _(sheet).textReadAfter === deliveredBatches;
}

let sheetSerial = 0;

export interface CSSStyleSheet {
	readonly [internals]: CSSStyleSheetSlots;
}

export class CSSStyleSheet {
	// A sheet with an owner element belongs to the document. replace() and
	// replaceSync() throw on it, and its rules follow the element's text. The
	// exposed constructor only takes options, so authors can only make
	// constructed sheets.
	constructor(
		options: {media?: string; title?: string; disabled?: boolean} = {},
		ownerNode: Element | null = null,
	) {
		seal(this, new.target, CSSStyleSheet);
		const slots = _(this);
		slots.rules = [];
		slots.ownerRule = null;
		slots.text = null;
		slots.pendingText = null;
		slots.textReadAfter = -1;
		slots.serial = sheetSerial++;
		slots.version = 0;
		slots.shared = false;
		slots.sharedAt = -1;
		slots.ownerNode = ownerNode;
		slots.constructed = ownerNode === null;
		if (slots.constructed) {
			constructedSheets.add(this);
		}
		slots.href = ownerNode?.getAttribute("href") ?? null;
		slots.title = ownerNode?.getAttribute("title") ?? options.title ?? null;
		slots.disabled = Boolean(options.disabled);
		slots.media = new MediaList(
			ownerNode?.getAttribute("media") ?? options.media ?? "",
			() => sheetChanged(this),
		);
		slots.ruleList = createRuleList(slots.rules);
	}

	get cssRules(): CSSRuleList {
		const slots = _(this);
		slots.sync!();
		return slots.ruleList;
	}

	// The legacy alias every engine still supports.
	get rules(): CSSRuleList {
		return this.cssRules;
	}

	get type(): string {
		return "text/css";
	}

	get href(): string | null {
		return _(this).href;
	}

	get title(): string | null {
		return _(this).title;
	}

	// Null once the owner element is disconnected.
	get ownerNode(): Element | null {
		const owner = _(this).ownerNode;
		return owner !== null && !owner.isConnected ? null : owner;
	}

	get ownerRule(): CSSRule | null {
		return _(this).ownerRule;
	}

	get parentStyleSheet(): CSSStyleSheet | null {
		return _(this).ownerRule?.parentStyleSheet ?? null;
	}

	get media(): MediaList {
		return _(this).media;
	}

	/** `[PutForwards=mediaText]`: assigning a media list assigns its text. */
	set media(text: string) {
		_(this).media.mediaText = String(text);
	}

	get disabled(): boolean {
		return _(this).disabled;
	}

	set disabled(disabled: boolean) {
		const value = Boolean(disabled);
		const slots = _(this);
		if (value === slots.disabled) {
			return;
		}
		slots.disabled = value;
		sheetChanged(this);
	}

	insertRule(text: string, index = 0): number {
		if (arguments.length === 0) {
			throw typeError("insertRule requires a rule", this);
		}
		const slots = _(this);
		slots.sync!();
		if (index > slots.rules.length) {
			throw domException(
				`Cannot insert at index ${index}`,
				"IndexSizeError",
				this,
			);
		}
		const inserted = parseRuleText(text, this, null);
		// A constructed sheet cannot import another. `@import` is not a rule it
		// accepts.
		if (implementsInterface(inserted, CSSImportRule) && slots.constructed) {
			throw domException(
				"A constructed stylesheet holds no @import rule",
				"SyntaxError",
				this,
			);
		}
		checkRuleOrder(this, inserted, index);
		slots.rules.splice(index, 0, inserted);
		syncIndexed(slots.ruleList);
		if (stylesNothing(inserted)) {
			return index;
		}
		sheetChanged(
			this,
			implementsInterface(inserted, CSSStyleRule) ||
				implementsInterface(inserted, CSSMediaRule) ||
				implementsInterface(inserted, CSSSupportsRule) ||
				implementsInterface(inserted, CSSContainerRule)
				? inserted
				: undefined,
		);
		return index;
	}

	deleteRule(index: number): void {
		if (arguments.length === 0) {
			throw typeError("deleteRule requires an index", this);
		}
		const slots = _(this);
		slots.sync!();
		if (index >= slots.rules.length) {
			throw domException(
				`Cannot delete at index ${index}`,
				"IndexSizeError",
				this,
			);
		}
		const removed = slots.rules[index];
		// Removing a namespace declaration would change the meaning of
		// selectors already parsed against it, so a sheet holding any other
		// rule keeps it.
		if (
			implementsInterface(removed, CSSNamespaceRule) &&
			slots.rules.some((other) =>
				!(
					implementsInterface(other, CSSImportRule) ||
					implementsInterface(other, CSSNamespaceRule)
				))
		) {
			throw domException(
				"A @namespace rule cannot be removed from a sheet that holds other rules",
				"InvalidStateError",
				this,
			);
		}
		detachRule(removed);
		slots.rules.splice(index, 1);
		syncIndexed(slots.ruleList);
		if (!stylesNothing(removed)) {
			sheetChanged(this);
		}
	}

	// Legacy IE equivalents of insertRule() and deleteRule().
	addRule(selector = "undefined", block = "", index?: number): number {
		this.insertRule(`${selector} { ${block} }`, index ?? this.cssRules.length);
		return -1;
	}

	removeRule(index = 0): void {
		_(this).sync!();
		if (index >= this.cssRules.length) {
			throw domException(
				`Cannot delete at index ${index}`,
				"IndexSizeError",
				this,
			);
		}
		this.deleteRule(index);
	}

	replaceSync(text: string): void {
		const slots = _(this);
		if (!slots.constructed) {
			throw domException(
				"replaceSync is only allowed on a constructed stylesheet",
				"NotAllowedError",
				this,
			);
		}
		// `@import` rules are dropped, because a constructed sheet can't contain
		// them.
		for (const rule of slots.rules) {
			detachRule(rule);
		}
		slots.rules.length = 0;
		slots.pendingText = null;
		slots.rules.push(
			...parseRules(String(text ?? ""), this, null).filter(
				(rule) => !(implementsInterface(rule, CSSImportRule)),
			),
		);
		syncIndexed(slots.ruleList);
		sheetChanged(this);
	}

	replace(text: string): Promise<CSSStyleSheet> {
		try {
			this.replaceSync(text);
		} catch (error) {
			return Promise.reject(error);
		}
		return Promise.resolve(this);
	}
}

defineSteps(CSSStyleSheet, {
	// Reparse the owner element's text if it changed.
	sync(): void {
		const slots = this;
		if (slots.pendingText !== null) {
			const text = slots.pendingText;
			slots.pendingText = null;
			slots.rules.push(
				...parseRules(text, getOwner(this), null).filter(
					(rule) => !(implementsInterface(rule, CSSImportRule)),
				),
			);
			syncIndexed(slots.ruleList);
			return;
		}
		const node = slots.ownerNode;
		if (!node || getHTMLLocalName(node as Element) !== "style") {
			return;
		}
		const text = node.textContent ?? "";
		if (text === slots.text) {
			return;
		}
		slots.version++;
		slots.text = text;
		slots.textReadAfter = deliveredBatches;
		slots.rules.length = 0;
		slots.rules.push(...parseRules(text, getOwner(this), null));
		syncIndexed(slots.ruleList);
	},
});

declareSealedRoot(CSSStyleSheet);

// `@import` must precede every rule except another `@import`, and
// `@namespace` every rule except those two. A `@namespace` also needs a
// sheet holding nothing else, because a selector parsed before the
// declaration cannot use it.
function checkRuleOrder(
	sheet: CSSStyleSheet,
	rule: CSSRule,
	index: number,
): void {
	const hierarchy = (): never => {
		throw domException(
			"That rule cannot stand at that index",
			"HierarchyRequestError",
			sheet,
		);
	};
	const prelude = (other: CSSRule): boolean =>
		implementsInterface(other, CSSImportRule) ||
		implementsInterface(other, CSSNamespaceRule);
	const sheetSlots = _(sheet);
	const {rules} = sheetSlots;
	if (implementsInterface(rule, CSSImportRule)) {
		const before = rules.slice(0, index);
		if (before.some((other) => !(implementsInterface(other, CSSImportRule)))) {
			hierarchy();
		}
		return;
	}
	if (implementsInterface(rule, CSSNamespaceRule)) {
		const before = rules.slice(0, index);
		const after = rules.slice(index);
		if (before.some((other) => !prelude(other))) {
			hierarchy();
		}
		if (after.some((other) => implementsInterface(other, CSSImportRule))) {
			hierarchy();
		}
		if (sheetSlots.rules.some((other) => !prelude(other))) {
			throw domException(
				"A @namespace rule needs a sheet of nothing but @import and @namespace rules",
				"InvalidStateError",
				sheet,
			);
		}
		return;
	}
	// Only @layer statements can come before or between @import and @namespace
	// rules, so stop at the first other rule. Scanning to the end would make
	// inserting near the start of a sheet with thousands of rules linear in its
	// length.
	for (let at = index; at < rules.length; at++) {
		if (prelude(rules[at])) {
			hierarchy();
		}
		if (!implementsInterface(rules[at], CSSLayerStatementRule)) {
			return;
		}
	}
}

// Syntax trees by sheet text, kept only while the cascade parses every sheet,
// so a page that links the same sheet more than once parses it once. Building
// rules doesn't change the trees, so they can be shared.
let sharedSheetTrees: Map<
	string,
	{children: {toArray(): CSSTree.StyleSheetNode[]}}
> | null = null;

export function shareSheetTrees(parse: () => void): void {
	const outer = sharedSheetTrees;
	sharedSheetTrees ??= new Map();
	try {
		parse();
	} finally {
		sharedSheetTrees = outer;
	}
}

function parseRules(
	text: string,
	sheet: CSSStyleSheet | null,
	parentRule: CSSRule | null,
): CSSRule[] {
	let ast = sharedSheetTrees?.get(text);
	if (ast === undefined) {
		try {
			// Values are kept as text, and parsed when a rule's block is read.
			ast = CSSTree.syntax.parse(text, {
				parseValue: false,
				parseAtrulePrelude: false,
				parseRulePrelude: false,
				parseCustomProperty: false,
				positions: true,
			}) as never;
		} catch (_err) {
			return [];
		}
		sharedSheetTrees?.set(text, ast!);
	}
	return buildRules(sheet, () =>
		convertRules(ast.children.toArray(), text, sheet, parentRule),
	);
}

// Parses text that contains exactly one rule. Returns null for anything else.
function parseOnlyRule(text: string): CSSTree.StyleSheetNode | null {
	try {
		const ast = CSSTree.syntax.parse(text, {
			parseValue: false,
			parseAtrulePrelude: false,
			parseRulePrelude: false,
			parseCustomProperty: false,
			onParseError(error: Error) {
				throw error;
			},
		}) as never as {children: {toArray(): CSSTree.StyleSheetNode[]}};
		const nodes = ast.children.toArray();
		return nodes.length === 1 ? nodes[0] : null;
	} catch (_err) {
		return null;
	}
}

function parseRuleText(
	text: string,
	sheet: CSSStyleSheet | null,
	parentRule: CSSRule | null,
): CSSRule {
	const source = String(text ?? "");
	const node = parseOnlyRule(source);
	const rule =
		node &&
		buildRules(sheet, () =>
			convertRule(node, source, sheet, parentRule, getSheetNamespaces(sheet)),
		);
	if (!rule) {
		throw domException(`Cannot parse rule: ${source}`, "SyntaxError", sheet);
	}
	return rule;
}

// An @namespace applies only to the rules that follow it, so the
// namespace map is built during the walk rather than read from a sheet
// still being built.
function convertRules(
	nodes: readonly CSSTree.StyleSheetNode[],
	source: string,
	sheet: CSSStyleSheet | null,
	parentRule: CSSRule | null,
	namespaces: SelectorNamespaces = {default: null, prefixes: new Map()},
): CSSRule[] {
	const rules: CSSRule[] = [];
	// Inside a style rule, or a conditional rule nested in one, consecutive
	// declarations are grouped into one nested declarations rule.
	const nestedContext = isInStyleRule(parentRule);
	let run: CSSTree.StyleSheetNode[] = [];
	const closeRun = (): void => {
		if (run.length > 0) {
			rules.push(
				new CSSNestedDeclarations(
					CSSValues.getDeclarations(run, source),
					sheet,
					parentRule,
				),
			);
			run = [];
		}
	};
	let stage = PRELUDE_LAYERS;
	for (const node of nodes) {
		if (node.type === "Declaration") {
			if (nestedContext) {
				run.push(node);
			}
			continue;
		}
		closeRun();
		const rule = convertRule(node, source, sheet, parentRule, namespaces);
		if (!rule) {
			continue;
		}
		const ruleStage = getPreludeStage(rule);
		if (ruleStage !== PRELUDE_LAYERS && ruleStage !== PRELUDE_OVER) {
			if (parentRule !== null || ruleStage < stage) {
				continue;
			}
			stage = ruleStage;
		} else if (stage !== PRELUDE_LAYERS || ruleStage === PRELUDE_OVER) {
			stage = PRELUDE_OVER;
		}
		if (implementsInterface(rule, CSSNamespaceRule)) {
			addNamespace(namespaces, rule);
		}
		rules.push(rule);
	}
	closeRun();
	return rules;
}

// Rules nested deeper than this are dropped, to prevent a stack overflow.
const MAX_RULE_DEPTH = 32;

function isTooDeep(parentRule: CSSRule | null): boolean {
	let depth = 0;
	for (let rule = parentRule; rule !== null; rule = rule.parentRule) {
		if (++depth >= MAX_RULE_DEPTH) {
			return true;
		}
	}
	return false;
}

function isInStyleRule(rule: CSSRule | null): boolean {
	for (let current = rule; current !== null; current = current.parentRule) {
		if (implementsInterface(current, CSSStyleRule)) {
			return true;
		}
	}
	return false;
}

function convertRule(
	node: CSSTree.StyleSheetNode,
	source: string,
	sheet: CSSStyleSheet | null,
	parentRule: CSSRule | null,
	namespaces?: SelectorNamespaces,
): CSSRule | null {
	if (isTooDeep(parentRule)) {
		return null;
	}
	if (node.type === "Rule") {
		const prelude = CSSValues.getPreludeText(node);
		const selectors = parseSelectorList(prelude);
		if (!selectors) {
			return null;
		}
		// A selector that uses an undeclared namespace prefix is invalid.
		if (
			prelude.includes("|") && !namespacePrefixesDeclared(prelude, namespaces)
		) {
			return null;
		}
		// The declarations before the first nested rule are the rule's own.
		// Any that follow a nested rule keep their place among the rules as
		// nested declarations (css-nesting-1 §3.2).
		const items = CSSValues.getNodes(node.block ?? {});
		const split = items.findIndex(
			(item) => item.type === "Rule" || item.type === "Atrule",
		);
		const own = split === -1 ? items : items.slice(0, split);
		const nested = split === -1 ? [] : items.slice(split);
		return new CSSStyleRule(
			selectors,
			CSSValues.getWrittenDeclarations(own, source),
			sheet,
			parentRule,
			(rule) => convertRules(nested, source, sheet, rule, namespaces),
		);
	}
	if (node.type !== "Atrule") {
		return null;
	}
	const prelude = CSSValues.getPreludeText(node);
	const convertBlock = (group: CSSRule): CSSRule[] =>
		convertRules(
			CSSValues.getNodes(node.block ?? {}),
			source,
			sheet,
			group,
			namespaces,
		);
	switch (toASCIILowercase(node.name ?? "")) {
		// A charset rule is not exposed in a sheet's rule list, per CSSOM.
		case "charset":
			return null;
		case "container":
			return new CSSContainerRule(prelude, sheet, parentRule, convertBlock);
		case "counter-style":
			return new CSSCounterStyleRule(
				prelude,
				CSSValues.getBlockDeclarations(node, source),
				sheet,
			);
		case "font-face":
			return new CSSFontFaceRule(
				CSSValues.getBlockDeclarations(node, source),
				sheet,
				parentRule,
			);
		case "font-feature-values":
			return new CSSFontFeatureValuesRule(prelude, node, source, sheet);
		case "font-palette-values":
			return new CSSFontPaletteValuesRule(
				prelude,
				CSSValues.getBlockDeclarations(node, source),
				sheet,
			);
		case "import":
			return convertImportRule(prelude, sheet);
		case "keyframes":
		case "-webkit-keyframes":
			return new CSSKeyframesRule(prelude, sheet, (rule) =>
				CSSValues.getNodes(node.block ?? {})
					.filter(
						(frame) =>
							frame.type === "Rule" &&
							CSSValues.serializeKeyText(CSSValues.getPreludeText(frame)) !==
								"",
					)
					.map((frame) =>
						new CSSKeyframeRule(
							CSSValues.getPreludeText(frame),
							CSSValues.getBlockDeclarations(frame, source),
							sheet,
							rule,
						),
					),
			);
		case "layer": {
			const names = CSSValues.getLayerNames(prelude);
			if (!names) {
				return null;
			}
			if (!node.block) {
				// `@layer;` without names is invalid.
				return names.length === 0
					? null
					: new CSSLayerStatementRule(names, sheet, parentRule);
			}
			// A block opens one layer. A list of names is only valid in the
			// statement form.
			if (names.length > 1) {
				return null;
			}
			return new CSSLayerBlockRule(
				names[0] ?? "",
				sheet,
				parentRule,
				convertBlock,
			);
		}
		case "media":
			return new CSSMediaRule(prelude, sheet, parentRule, convertBlock);
		case "namespace":
			return convertNamespaceRule(prelude, sheet);
		case "page":
			return new CSSPageRule(
				prelude,
				CSSValues.getBlockDeclarations(node, source),
				sheet,
				parentRule,
			);
		case "property":
			return new CSSPropertyRule(
				prelude,
				CSSValues.getBlockDeclarations(node, source),
				sheet,
			);
		case "scope":
			return new CSSScopeRule(prelude, sheet, parentRule, convertBlock);
		case "starting-style":
			return new CSSStartingStyleRule(sheet, parentRule, convertBlock);
		case "supports":
			return new CSSSupportsRule(prelude, sheet, parentRule, convertBlock);
		default:
			return null;
	}
}

// Returns null for an invalid prelude. The prefix is kept as authored, for
// serializing and because selector prefixes are decoded against it.
function convertNamespaceRule(
	prelude: string,
	sheet: CSSStyleSheet | null,
): CSSNamespaceRule | null {
	const nodes = CSSValues.parseAtrulePrelude<CSSTree.NamespacePreludeNode>(
		"namespace",
		prelude,
	);
	if (nodes === null) {
		return null;
	}
	let index = 0;
	let prefix = "";
	if (nodes[index]?.type === "Identifier") {
		prefix = nodes[index].name ?? "";
		index++;
	}
	const uri = nodes[index];
	if (
		nodes.length !== index + 1 || (uri.type !== "Url" && uri.type !== "String")
	) {
		return null;
	}
	return new CSSNamespaceRule(prefix, uri.value ?? "", sheet);
}

// The supports condition and the media list keep their authored text,
// sliced at their nodes' positions. Null for a prelude outside the
// grammar.
function convertImportRule(
	prelude: string,
	sheet: CSSStyleSheet | null,
): CSSImportRule | null {
	const text = prelude.trim();
	const nodes = CSSValues.parseAtrulePrelude<CSSTree.ImportPreludeNode>(
		"import",
		text,
	);
	if (nodes === null) {
		return null;
	}
	const getSlice = (node: CSSTree.ImportPreludeNode): string =>
		node.loc ? text.slice(node.loc.start.offset, node.loc.end.offset) : "";
	const head = nodes[0];
	if (!head || (head.type !== "Url" && head.type !== "String")) {
		return null;
	}
	const href = head.value ?? "";
	let index = 1;

	let layerName: string | null = null;
	let node: CSSTree.ImportPreludeNode | undefined = nodes[index];
	if (
		node &&
		(node.type === "Identifier" || node.type === "Function") &&
		toASCIILowercase(node.name ?? "") === "layer"
	) {
		const layer = (node.children?.toArray() ?? []).find(
			(child) => child.type === "Layer",
		);
		if (node.type === "Function" && !layer) {
			// `layer()` takes a layer name and nothing else, so a name outside
			// the grammar invalidates the prelude. The bare word `layer` means
			// the anonymous layer.
			return null;
		}
		layerName = layer?.name ?? "";
		index++;
	}

	let supportsText: string | null = null;
	node = nodes[index];
	if (
		node?.loc &&
		node.type === "Function" &&
		toASCIILowercase(node.name ?? "") === "supports"
	) {
		// The slice covers the whole function, including its name and
		// parentheses. If the closing parenthesis is missing, the slice ends with
		// the text.
		const spelled = getSlice(node);
		const opened = (node.name ?? "").length + 1;
		supportsText = (
			spelled.endsWith(")") ? spelled.slice(opened, -1) : spelled.slice(opened)
		).trim();
		index++;
	}

	let mediaText = "";
	node = nodes[index];
	if (node) {
		if (node.type !== "MediaQueryList") {
			return null;
		}
		mediaText = getSlice(node);
		index++;
	}
	if (index !== nodes.length) {
		return null;
	}
	return new CSSImportRule(href, mediaText, layerName, supportsText, sheet);
}

// Assigning a rule's text does nothing, as in every engine, but the
// attribute exists, so every rule type gets the setter alongside the
// serialization its own class defines.
for (const type of [
	CSSStyleRule,
	CSSMediaRule,
	CSSSupportsRule,
	CSSContainerRule,
	CSSScopeRule,
	CSSStartingStyleRule,
	CSSLayerBlockRule,
	CSSLayerStatementRule,
	CSSNamespaceRule,
	CSSImportRule,
	CSSFontFaceRule,
	CSSNestedDeclarations,
	CSSPageRule,
	CSSCounterStyleRule,
	CSSPropertyRule,
	CSSFontPaletteValuesRule,
	CSSKeyframeRule,
	CSSFontFeatureValuesRule,
	CSSKeyframesRule,
]) {
	// The getter may live on a base class, so the chain is walked to find
	// it.
	let prototype: object | null = type.prototype;
	let descriptor: PropertyDescriptor | undefined;
	while (prototype && !descriptor) {
		descriptor = Object.getOwnPropertyDescriptor(prototype, "cssText");
		prototype = Object.getPrototypeOf(prototype);
	}
	if (!descriptor?.get) {
		continue;
	}
	Object.defineProperty(type.prototype, "cssText", {...descriptor, set() {}});
}

// Sets Symbol.toStringTag on every CSSOM interface.
for (const [name, type] of Object.entries({
	CSSStyleSheet,
	StyleSheetList,
	CSSRuleList,
	CSSRule,
	CSSStyleRule,
	CSSGroupingRule,
	CSSConditionRule,
	CSSMediaRule,
	CSSSupportsRule,
	CSSContainerRule,
	CSSImportRule,
	CSSNamespaceRule,
	CSSKeyframesRule,
	CSSKeyframeRule,
	CSSFontFaceRule,
	CSSPageRule,
	CSSCounterStyleRule,
	CSSPropertyRule,
	CSSFontPaletteValuesRule,
	CSSFontFeatureValuesRule,
	CSSLayerBlockRule,
	CSSLayerStatementRule,
	CSSScopeRule,
	CSSStartingStyleRule,
	MediaList,
	CSSStyleDeclaration,
	CSSStyleProperties,
})) {
	Object.defineProperty(
		(type as {prototype: object}).prototype,
		Symbol.toStringTag,
		{value: name, configurable: true},
	);
}
