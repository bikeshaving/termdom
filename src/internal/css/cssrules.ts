/**
 * The CSSOM's style sheets, rules and declaration blocks, and the parser
 * that builds them.
 */
import {CSS_AT_RULE_DESCRIPTORS} from "../../generated/cssproperties.ts";
import type {CSSStyleDeclarationSlots} from "../cssom.ts";
import {
	namespacePrefixesDeclared,
	parseSelectorList,
	type SelectorNamespaces,
	serializeSelectorList,
} from "../cssselectors.ts";
import * as CSSTree from "../csstree.ts";
import * as CSSValues from "../cssvalues.ts";
import {beginReactions, endReactions, setAttributeByName} from "../dom.ts";
import {
	_,
	declareSealedRoot,
	getOwner,
	implementsInterface,
	type internals,
	type Slots,
	type Step,
} from "../slots.ts";
import {toASCIILowercase} from "../text.ts";
import {getAttributeValue, getHTMLLocalName} from "../tree.ts";
import {getActiveRealm, seal} from "../webidl.ts";

const NO_DECLARATIONS: CSSValues.CSSDeclaration[] =
	Object.freeze([]) as unknown as CSSValues.CSSDeclaration[];

// A page repeats its style attributes, a mail client's in the hundreds,
// and what one parses to follows from its text alone. Each element gets
// its own copies, which setProperty writes to.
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
			onChange?: () => void;
			descriptors?: string;
			keyframe?: boolean;
		} = {},
	) {
		seal(this, new.target, CSSStyleDeclaration);
		const slots = _(this);
		slots.declarations = NO_DECLARATIONS;
		slots.byName = null;
		slots.attributeText = null;
		slots.serializedLength = -1;
		slots.serializedLast = null;
		slots.block = null;
		slots.indexed = 0;
		slots.element = owner.element ?? null;
		slots.parentRule = owner.parentRule ?? null;
		slots.onChange = owner.onChange ?? null;
		slots.descriptors = owner.descriptors ?? "";
		slots.keyframe = Boolean(owner.keyframe);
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
		slots._sync!();
		return slots.declarations.length;
	}

	get cssText(): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.cssText;
		}
		slots._sync!();
		return serializeDeclarations(this);
	}

	set cssText(text: string) {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			slots.computedView.cssText = text;
			return;
		}
		slots._sync!();
		slots.declarations = NO_DECLARATIONS;
		slots.byName?.clear();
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
		slots._sync!();
		return slots.declarations[index]?.name ?? "";
	}

	[Symbol.iterator](): IterableIterator<string> {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView[Symbol.iterator]();
		}
		slots._sync!();
		return slots.declarations.map((entry) => entry.name)[Symbol.iterator]();
	}

	getPropertyValue(property: string): string {
		const slots = _(this);
		if (slots.computedView !== undefined) {
			return slots.computedView.getPropertyValue(property);
		}
		slots._sync!();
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
		slots._sync!();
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
		slots._sync!();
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
		slots._sync!();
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

	/**
	 * Reparse the `style` attribute if it changed since this object last wrote
	 * it.
	 */
	_sync?(this: Slots<CSSStyleDeclaration>): void {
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
		slots.byName?.clear();
		const parsed = parsedStyleTexts.get(text);
		if (parsed !== undefined) {
			if (parsed.length > 0) {
				slots.declarations = parsed.map((entry) => ({...entry}));
				slots.byName ??= new Map();
				for (const entry of slots.declarations) {
					slots.byName.set(entry.name, entry);
				}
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
	}
}

declareSealedRoot(CSSStyleDeclaration);

// Reconstructs shorthands and keeps priority.
// An empty custom property, held as a space, reads as the empty string.
export function toAuthorValue(value: string): string {
	return value === CSSValues.EMPTY_CUSTOM_VALUE ? "" : value;
}

function serializeDeclarations(block: CSSStyleDeclaration): string {
	const parts: string[] = [];
	const serialized = new Set<string>();
	// A shorthand this block cannot express is unexpressible at every one
	// of its longhands, because the declarations do not change during the
	// walk.
	const unserializable = new Set<string>();
	const blockSlots = _(block);
	// A longhand pending its shorthand's substitution has no value of its
	// own to write, so the shorthand is written where its first longhand
	// is, and the longhands declared since, which override it, after it.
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
			// A shorthand covering more properties than the block holds cannot
			// be serialized from it, and `all` covers hundreds.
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
	declarationSlots.onChange?.();
}

// Whether the block is what it last serialized with one declaration after,
// and that declaration serializes the same at the end of a block as on its
// own: no shorthand covers it and it waits on no shorthand's value.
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
	return _(declaration).byName?.get(property);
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
	// A keyframe's block is one step of an animation, and the animation's
	// own properties describe the whole rather than the step.
	const declarationSlots = _(declaration);
	if (declarationSlots.keyframe && KEYFRAME_EXCLUDED.test(name)) {
		return false;
	}
	if (declarationSlots.descriptors) {
		// An at-rule's block holds its own descriptors. One this engine has no
		// descriptor list for accepts whatever it is given, which keeps
		// @font-feature-values' feature blocks working.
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
		// Parsing a block is a cascade in miniature. A normal declaration does
		// not displace an important one already there.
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
	(declarationSlots.byName ??= new Map()).set(name, entry);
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
	declarationSlots.byName?.delete(name);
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
	// A shorthand this engine does not decompose (`font: menu`, a system
	// font) is stored whole, and still covers its longhands: any declared
	// on their own are dropped, as the standard's set-a-declaration does.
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

// Reflects every property in the index as an IDL attribute, which is
// what separates it from an at-rule's descriptor blocks. `cssFloat`
// exists on a style rule's block and not on an @page's.
export class CSSStyleProperties extends CSSStyleDeclaration {}

// An error thrown out of a stylesheet has to be the document's own
// DOMException. A sheet reaches its document through its owner node. A
// constructed sheet has none, and uses the realm whose bindings are
// running, the one its methods came from.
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

// Registered per sheet rather than exposed on it, so a rule can reach
// its sheet's consumer without the sheet exposing a method authors
// should not see.
export const sheetNotifiers = new WeakMap<
	CSSStyleSheet,
	(added?: CSSRule) => void
>();

// A rule tells its sheet when it changes, and a rule being built changes
// as it is filled in. Those changes are the sheet's own construction, so
// they reach no one: told per rule, a shadow root's sheet re-ran its
// root's restyle once for every rule, from inside the parse that restyle
// had started.
const sheetsBeingBuilt = new WeakSet<CSSStyleSheet>();

// The rules no style is read from: a page that adds its @keyframes one
// at a time had every sheet parsed again, and the document restyled,
// for each.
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

// `added` is the rule the change put among the sheet's others, when
// that is all the change was.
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

// Provides `list[0]` alongside `list.item(0)`, reading through item() so
// the values stay live. Accessors beat a Proxy: every non-index read of
// a proxied list pays the get trap, and each method read pays a bind.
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

// Stored beside the rule so deleting one can cut the link. A removed
// rule belongs to no stylesheet, and reports that. The removed rule
// itself has no parent rule either. The rules inside it keep theirs.
const ruleSheets = new WeakMap<CSSRule, CSSStyleSheet | null>();

function detachRule(rule: CSSRule): void {
	_(rule).parentRule = null;
	detachFromSheet(rule);
}

function detachFromSheet(rule: CSSRule): void {
	ruleSheets.set(rule, null);
	const group = rule as {cssRules?: CSSRuleList};
	if (group.cssRules) {
		for (const child of Array.from(group.cssRules)) {
			detachFromSheet(child);
		}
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
		seal(this, new.target, CSSRule);
		ruleSheets.set(this, parentStyleSheet);
		_(this).parentRule = parentRule;
	}

	abstract get type(): number;
	abstract get cssText(): string;

	get parentRule(): CSSRule | null {
		return _(this).parentRule;
	}

	get parentStyleSheet(): CSSStyleSheet | null {
		return ruleSheets.get(this) ?? null;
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
	rules: CSSRule[];
	ruleList: CSSRuleList;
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
		const slots = _(this);
		slots.rules = [];
		slots.ruleList = createRuleList(slots.rules);
		if (build) {
			slots.rules.push(...build(this));
			syncIndexed(slots.ruleList);
		}
	}

	get cssRules(): CSSRuleList {
		return _(this).ruleList;
	}

	insertRule(text: string, index = 0): number {
		if (arguments.length === 0) {
			throw typeError(
				"insertRule requires a rule",
				this.parentStyleSheet ?? undefined,
			);
		}
		const slots = _(this);
		if (index > slots.rules.length) {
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
		slots.rules.splice(index, 0, inserted);
		syncIndexed(slots.ruleList);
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
		if (index >= slots.rules.length) {
			throw domException(
				`Cannot delete at index ${index}`,
				"IndexSizeError",
				this.parentStyleSheet,
			);
		}
		detachRule(slots.rules[index]);
		slots.rules.splice(index, 1);
		syncIndexed(slots.ruleList);
		notifyRule(this);
	}
}

function serializeGroupRules(group: CSSGroupingRule): string {
	return Array.from(group.cssRules)
		.map((rule) => `\n  ${rule.cssText.replace(/\n/g, "\n  ")}`)
		.join("");
}

export abstract class CSSConditionRule extends CSSGroupingRule {
	abstract get conditionText(): string;
}

// Avoids the serialize-and-reparse a cssText assignment would run. The
// filters are the cssText setter's.
function assignDeclarations(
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
	flushStyleAttribute(block);
}

interface CSSStyleRuleSlots extends CSSGroupingRuleSlots {
	selectors: CSSTree.SelectorNode;
	selectorText: string | null;
	style: CSSStyleDeclaration;
}

export interface CSSStyleRule {
	readonly [internals]: CSSStyleRuleSlots;
}

export class CSSStyleRule extends CSSGroupingRule {
	constructor(
		selectors: CSSTree.SelectorNode,
		block: string | readonly CSSValues.CSSDeclaration[],
		parentStyleSheet: CSSStyleSheet | null,
		parentRule: CSSRule | null,
		build?: (group: CSSGroupingRule) => CSSRule[],
	) {
		super(parentStyleSheet, parentRule, build);
		const slots = _(this);
		slots.selectorText = null;
		slots.selectors = selectors;
		slots.style = new CSSStyleProperties({
			parentRule: this,
			onChange: () => notifyRule(this),
		});
		if (typeof block === "string") {
			slots.style.cssText = block;
		} else {
			assignDeclarations(slots.style, block);
		}
	}

	get type(): number {
		return RULE_TYPES.STYLE_RULE;
	}

	// Serialized on first read, because whether `*|E` keeps its prefix
	// depends on `@namespace` rules that are only in place once parsing
	// finishes.
	get selectorText(): string {
		const slots = _(this);
		return (
			slots.selectorText ??= serializeSelectorList(
				slots.selectors,
				getSheetNamespaces(this.parentStyleSheet),
			)
		);
	}

	/** A selector that does not parse leaves the rule unchanged. */
	set selectorText(selector: string) {
		const selectors = parseSelectorList(selector);
		if (!selectors) {
			return;
		}
		const slots = _(this);
		slots.selectors = selectors;
		slots.selectorText = null;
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
		const declarations = _(this).style.cssText;
		const nested = serializeGroupRules(this);
		const selector = this.selectorText;
		if (nested) {
			return `${selector} { ${declarations}${nested}\n}`;
		}
		return declarations ? `${selector} { ${declarations} }` : `${selector} { }`;
	}
}

// A sheet opens with @layer statements, then @import rules, then
// @namespace rules, and either of the last two anywhere else is dropped,
// as css-cascade-5 and css-namespaces-3 place them.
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

// The block an at-rule with descriptors holds: @font-face, @page, a
// keyframe, @counter-style, @property and @font-palette-values each call
// this from their constructor.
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
		onChange: () => notifyRule(rule),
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

/** `@font-face`: the descriptors of a font this terminal will never load. */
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
		slots.style = new CSSStyleProperties({
			parentRule: this,
			onChange: () => notifyRule(this),
		});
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

	/** Read-only. The media list behind it is what an author sets. */
	get conditionText(): string {
		return _(this).media.mediaText;
	}

	get cssText(): string {
		return `@media ${this.conditionText} {${serializeGroupRules(this)}\n}`;
	}
}

// The text of a condition rule this engine keeps as authored:
// `@supports` and `@container`.
function conditionRuleText(
	atKeyword: string,
	conditionText: string,
	rule: CSSGroupingRule,
): string {
	const condition = conditionText ? ` ${conditionText}` : "";
	return `${atKeyword}${condition} {${serializeGroupRules(rule)}\n}`;
}

/** `@supports`: its rules apply, since what this engine supports it renders. */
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

/** `@container`: parsed, with no container query engine behind it. */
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

/** `@scope`: parsed, and its rules apply unscoped. */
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

/** `@starting-style`: parsed, and its rules never apply. */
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

/** `@layer name { ... }`: its rules cascade in source order. */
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

// There is no network behind a terminal document. Nothing is fetched,
// the rule declares nothing, and its styleSheet is null.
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
				onChange: () => notifyRule(this),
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
			onChange: () => notifyRule(rule),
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

	// Text that is not one keyframe appends nothing, and throws nothing.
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

// The rules belong to this object. The cascade reads them rather than
// re-parsing text, so every mutation path reaches the render through the
// same invalidation a `<style>` text change does.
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
	// The owner node's text CSSStyleSheet sheet last parsed.
	text: string | null;
	// Text whose rules this sheet takes on first being read, so a copy
	// of a shared sheet costs a parse only once it is used.
	pendingText: string | null;
	// How many batches of records had been delivered when it was parsed.
	textReadAfter: number;
	// Tells the sheet apart in the key of the roots that hold it.
	serial: number;
	// Counts changes to its rules, and to those of the sheets it imports,
	// so what was read of it is known to be what it holds.
	version: number;
	// Whether its rules are the same in every root, as of `sharedAt`.
	shared: boolean;
	sharedAt: number;
	_sync: Step<CSSStyleSheet["_sync"]>;
}

// The batches of mutation records delivered to any cascade.
let deliveredBatches = 0;

export function countDeliveredBatch(): void {
	deliveredBatches++;
}

// Whether the sheet read its text after the last batch was delivered.
export function hasReadSinceBatch(sheet: CSSStyleSheet): boolean {
	return _(sheet).textReadAfter === deliveredBatches;
}

let sheetSerial = 0;

export interface CSSStyleSheet {
	readonly [internals]: CSSStyleSheetSlots;
}

export class CSSStyleSheet {
	// A sheet with an owner element is one the document parsed:
	// replace(Sync) is refused on it, and its rules follow the element's
	// text. The exposed constructor takes options only, so authors can only
	// make the constructed kind.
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
		slots._sync!();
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

	// A <style> taken out of the document takes its sheet with it.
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
		slots._sync!();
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
		slots._sync!();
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

	// The legacy IE spellings, defined in terms of the modern pair.
	addRule(selector = "undefined", block = "", index?: number): number {
		this.insertRule(`${selector} { ${block} }`, index ?? this.cssRules.length);
		return -1;
	}

	removeRule(index = 0): void {
		_(this)._sync!();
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
		// An adopted sheet cannot import another. `@import` is dropped rather
		// than parsed, per the constructable-stylesheet rules.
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

	// Reparse the owner element's text if it changed.
	_sync?(this: Slots<CSSStyleSheet>): void {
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
		slots.text = text;
		slots.textReadAfter = deliveredBatches;
		slots.rules.length = 0;
		slots.rules.push(...parseRules(text, getOwner(this), null));
		syncIndexed(slots.ruleList);
	}
}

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
	// An @import or @namespace stands only among a sheet's first rules,
	// with nothing but @layer statements between them. Reading every rule
	// after the index cost a sheet of thousands its length at each insert
	// near its start.
	for (let at = index; at < rules.length; at++) {
		if (prelude(rules[at])) {
			hierarchy();
		}
		if (!implementsInterface(rules[at], CSSLayerStatementRule)) {
			return;
		}
	}
}

// While the cascade parses every sheet, the trees of the texts it has
// read, which building rules only reads, so a page that links a sheet
// more than once parses its text once. Dropped when the parse ends.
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
			// Values parse to nodes in this one pass. A value outside its
			// grammar falls back to a Raw node rather than an error, so the
			// sheet keeps what a raw-text parse would keep. Positions are on
			// because the value TEXT serializes from the authored source, not
			// from the parsed spelling.
			ast = CSSTree.syntax.parse(text, {
				parseValue: true,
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

// The rule a text is, or null when it is not one rule alone.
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
	// Declarations among rules nested in a style rule, directly or in a
	// conditional rule inside one, are gathered into runs.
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

// Rules nested deeper than this are dropped, so a sheet cannot recurse
// the converter off the stack.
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
		// A prefix no @namespace declared names no namespace, and a selector
		// using one does not parse.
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
			CSSValues.getDeclarations(own, source),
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
				// `@layer;` orders nothing and names nothing to order.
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

// A prefix keeps its authored spelling, which is what it serializes
// back as and what a selector's prefix is decoded against. Null drops
// the at-rule.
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
		// The slice spans the function: its name, its parentheses and the
		// condition between them. A function whose parenthesis never closes is
		// recovered ending at the text, with no `)` to leave off.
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

// Every CSSOM interface names itself, as any platform object does.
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
