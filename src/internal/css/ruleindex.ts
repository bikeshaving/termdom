/**
 * Indexes rules by the id, class, attribute or tag in their subject, and
 * looks up the rules that could match an element.
 */
import type {
	CandidateReads,
	CandidateRules,
	Cascade,
	ElementKeys,
	Narrowing,
	ParsedCSSRule,
	RequiredKeys,
	RuleBuckets,
	RuleReach,
	SheetFiling,
	SheetRules,
	TreeRules,
} from "../cssom.ts";
import {
	type CompiledComplex,
	type CompiledCompound,
	composePlaces,
	getSiblingPlaces,
	isSiblingCombinator,
	type PlacedRead,
	placeSelectorReads,
	type ReadPlace,
} from "../cssselectors.ts";
import {getClassTokens, getShadowRoot, isDocumentElement} from "../dom.ts";
import {toASCIILowercase} from "../text.ts";
import {getAttributeList, getLocalName} from "../tree.ts";

export function getComplex(rule: ParsedCSSRule): CompiledComplex {
	return rule.selector.list[0];
}

// Whether the rule styles a pseudo-element of a part, such as
// `input::part(label)::before`. The pseudo-element belongs to the part
// element, inside the host's shadow tree.
export function isOfPart(rule: ParsedCSSRule): boolean {
	const complex = getComplex(rule);
	const subject = complex.compounds[complex.compounds.length - 1];
	return subject.pseudoElement?.name === "part";
}

// Whether the rule uses `::slotted()`, which styles elements assigned to a
// slot. Those elements are outside the slot's tree.
export function isOfSlotted(rule: ParsedCSSRule): boolean {
	return getComplex(rule).pseudoElement?.name === "slotted";
}

// Whether the rule uses `:host`, which matches outside the stylesheet's own
// tree. `::slotted()` does too, but isOfSlotted checks for that.
export function reachesHost(rule: ParsedCSSRule): boolean {
	return rule.reach !== null && getComplex(rule).host;
}

function moveRuleBuckets(buckets: RuleBuckets, moved: Int32Array): void {
	const move = (positions: number[]): void => {
		for (let at = 0; at < positions.length; at++) {
			positions[at] = moved[positions[at]];
		}
	};
	move(buckets.unkeyedPositions);
	move(buckets.pseudoUnkeyedPositions);
	for (const filed of [
		buckets.keyed,
		buckets.tagged,
		buckets.pseudoKeyed,
		buckets.pseudoTagged,
	]) {
		for (const positions of filed.values()) {
			move(positions);
		}
	}
}

// Returns the tree's copy of the rule, which names the tree.
export function getScopedRule(
	tree: TreeRules,
	rule: ParsedCSSRule,
): ParsedCSSRule {
	let scoped = tree.scoped.get(rule);
	if (scoped === undefined) {
		tree.scoped.set(rule, (scoped = {...rule, scope: tree.root, id: 0}));
	}
	return scoped;
}

// Returns the index of a sheet's rules, which trees with the sheet share.
function getSheetFiling(
	cascade: Cascade,
	sheet: SheetRules,
	quirks: boolean,
): SheetFiling {
	if (sheet.filing === null || sheet.filing.quirks !== quirks) {
		const buckets = createRuleBuckets();
		const ancestorBits = sheet.rules.map((rule, position) =>
			fileRule(buckets, quirks, position, rule));
		sheet.filing = {id: ++cascade.sheetsFiled, buckets, ancestorBits, quirks};
	}
	return sheet.filing;
}

// Compares two rules in cascade order: origin (UA rules before author rules),
// then layer, then specificity, then document rules before shadow tree rules.
// Rules that tie are left in the order they were read by a stable sort.
// Document rules come first even if their sheet was added after the shadow
// trees were read.
export function compareRules(a: ParsedCSSRule, b: ParsedCSSRule): number {
	if ((a.origin === "ua") !== (b.origin === "ua")) {
		return a.origin === "ua" ? -1 : 1;
	}
	if (a.layerRank !== b.layerRank) {
		return a.layerRank - b.layerRank;
	}
	if (getComplex(a).specificity !== getComplex(b).specificity) {
		return getComplex(a).specificity - getComplex(b).specificity;
	}
	if ((a.reach === null) !== (b.reach === null)) {
		return a.reach === null ? -1 : 1;
	}
	return 0;
}

// Returns the keys an element must have to match the compound, and whether it
// must be the root. A single-argument :is() contributes its argument's keys,
// which matters because nesting writes `.nav a:hover` as `:is(.nav a):hover`.
// If there are several alternatives, only keys that all of them require are
// returned.
export function getRequiredKeys(compound: CompiledCompound): RequiredKeys {
	const required: RequiredKeys = {
		tag: null,
		classes: [],
		ids: [],
		attributes: [],
		root: false,
	};
	const ways = getSiblingPlaces(compound).ways;
	if (ways === null) {
		return required;
	}
	for (const key of ways[0].required) {
		if (!ways.every((way) => way.required.includes(key))) {
			continue;
		}
		if (key === ":root") {
			required.root = true;
		} else {
			addElementKey(required, key);
		}
	}
	return required;
}

// Adds a required key to the matching list of classes, ids, attributes or
// tags. Pseudo-classes are ignored.
export function addElementKey(keys: ElementKeys, key: string): void {
	if (key.startsWith(".")) {
		keys.classes.push(key.slice(1));
	} else if (key.startsWith("#")) {
		keys.ids.push(key.slice(1));
	} else if (key.startsWith("[")) {
		keys.attributes.push(key.slice(1, -1));
	} else if (!key.startsWith(":")) {
		keys.tag ??= key;
	}
}

function createRuleBuckets(): RuleBuckets {
	return {
		keyed: new Map(),
		tagged: new Map(),
		unkeyedPositions: [],
		pseudoKeyed: new Map(),
		pseudoTagged: new Map(),
		pseudoUnkeyedPositions: [],
	};
}

// Indexes the parsed rules by the id or class their rightmost compound
// requires, as browsers do, so an element is only tested against rules that
// could match it. Rebuilt when the rule list changes.
export interface RuleIndex extends RuleBuckets {
	rules: ParsedCSSRule[];
	length: number;
	// A quirks-mode document matches ids and classes without regard to
	// case, so its rules are filed, and looked up, by the lowercase key.
	quirks: boolean;
	// For each rule, the ancestor filter bits of the names, ids and classes it
	// requires of ancestors. If an element's filter is missing any of them, the
	// rule is skipped without running the selector. Undefined if the rule
	// requires nothing of its ancestors, or matches them in a way the filter
	// doesn't cover.
	ancestorBits: Array<Uint32Array | undefined>;
	// Candidates keyed by the element's name, id and classes. Similar elements,
	// such as an editor's lines, share a list.
	candidates: Map<string, CandidateRules>;
	// The order of candidates that include a rule copied for its tree, keyed by
	// rule index instead of by tree, so trees with the same sheets share it.
	orders: Map<string, CandidateOrder>;
}

// The candidates in cascade order. Each has the list it comes from (0 for the
// document, then one per tree) and its position in that list.
interface CandidateOrder extends Narrowing {
	lists: Uint16Array;
	positions: Int32Array;
	// Whether any of them names its tree.
	named: boolean;
}

// A list of rules that can reach an element, and which of them do: those that
// reach the element itself, and those that reach it through its host.
interface RuleSource {
	// The id of the sheet's filing, or 0 for the document's rules.
	id: number;
	rules: readonly ParsedCSSRule[];
	buckets: RuleBuckets;
	ancestorBits: ReadonlyArray<Uint32Array | undefined>;
	// Null for the document's rules.
	tree: TreeRules | null;
	element: RuleReach | null;
	host: RuleReach | null;
}

// The narrowing shared by each candidate list.
export const narrowings = new WeakMap<readonly ParsedCSSRule[], Narrowing>();

function addRead(reads: CandidateReads, place: ReadPlace, read: string): void {
	if (place === "self") {
		if (read.startsWith("kids:") || read === "empty") {
			reads.places.add(read);
		}
		return;
	}
	if (place === "under-left" || place === "after-left") {
		reads[place === "under-left" ? "under" : "after"].add(read);
		reads.above.add(read);
		return;
	}
	// A slot's tree ends at its host, which is above the element.
	if (place === "slot") {
		reads.above.add(read);
	}
	reads[place].add(read);
}

// Returns what matching against the candidates can read from the document.
// Computed once per list. `held` stores one shared copy for all lists with
// the same reads.
export function getCandidateReads(
	candidates: CandidateRules,
	held: Map<string, CandidateReads>,
): CandidateReads {
	if (candidates.reads !== undefined) {
		return candidates.reads;
	}
	let reads: CandidateReads = {
		above: new Set(),
		before: new Set(),
		under: new Set(),
		after: new Set(),
		siblings: new Set(),
		slot: new Set(),
		anywhere: new Set(),
		places: new Set(),
	};
	for (const rule of candidates.rules) {
		const complex = getComplex(rule);
		const pseudo = complex.pseudoElement;
		// Follows getMatchingRules: a ::slotted() rule is matched against the
		// slot, and any other pseudo-element rule against the host.
		const place = pseudo === null
			? "self"
			: pseudo.name === "slotted" ? "slot" : "above";
		addReadsAt(reads, place, placeSelectorReads(complex));
		if (pseudo !== null && pseudo.selects !== null) {
			for (const each of pseudo.selects.list) {
				addReadsAt(reads, "self", placeSelectorReads(each));
			}
		}
		if (pseudo !== null && pseudo.after !== null) {
			addReadsAt(reads, "self", getSiblingPlaces(pseudo.after).reads);
		}
		for (const condition of rule.scopes ?? []) {
			for (const selector of [
				...condition.roots ?? [],
				...condition.rootsInOuter,
				...condition.limits,
			]) {
				for (const each of selector.list) {
					addReadsAt(reads, "above", placeSelectorReads(each));
				}
			}
		}
	}
	const text = getReadsText(reads);
	const same = held.get(text);
	if (same === undefined) {
		held.set(text, reads);
	} else {
		reads = same;
	}
	candidates.reads = reads;
	return reads;
}

function addReadsAt(
	reads: CandidateReads,
	place: ReadPlace,
	placed: PlacedRead[],
): void {
	for (const each of placed) {
		addRead(reads, composePlaces(place, each.place), each.read);
	}
}

function getReadsText(reads: CandidateReads): string {
	let text = "";
	for (const [place, names] of Object.entries(reads)) {
		text += `${place}=${[...names as Set<string>].sort().join(" ")};`;
	}
	return text;
}

// Returns the key to index a rule under: ":root" if the rightmost compound
// must be the root, else an id ("#id") or class (".class") it requires. If it
// requires none of these and no element name, returns a required attribute
// ("[name]"). Undefined if there is no key.
function getSubjectKey(required: RequiredKeys): string | undefined {
	return required.root
		? ":root"
		: required.ids.length > 0
		? `#${required.ids[0]}`
		: required.classes.length > 0
		? `.${required.classes[0]}`
		: required.tag === null && required.attributes.length > 0
		? `[${required.attributes[0]}]`
		: undefined;
}

const MAX_CANDIDATE_LISTS = 4096;

// Returns the element names a subject like `:where(td, th)` can match, or
// null if some alternative doesn't require a name.
function getSubjectTagAlternatives(subject: CompiledCompound): string[] | null {
	if (subject.pseudoElement !== null) {
		return null;
	}
	const ways = getSiblingPlaces(subject).ways;
	if (ways === null) {
		return null;
	}
	const tags: string[] = [];
	for (const {required} of ways) {
		const tag = required.find((key) => !/^[.#[:]/.test(key));
		if (tag === undefined) {
			return null;
		}
		if (!tags.includes(tag)) {
			tags.push(tag);
		}
	}
	return tags;
}

// The keys a rule is indexed under.
export interface RuleFiling {
	ancestorBits: Uint32Array | undefined;
	subjectKey: string | undefined;
	subjectTag: string | undefined;
	// The element names the subject can match, or null if it can match any
	// name.
	subjectTags: string[] | null;
}

export function getRuleFiling(complex: CompiledComplex): RuleFiling {
	if (complex.filing !== null) {
		return complex.filing;
	}
	const subject = complex.compounds[complex.compounds.length - 1];
	const required = getRequiredKeys(subject);
	const subjectTag = subject.pseudoElement === null
		? (required.tag ?? undefined)
		: undefined;
	return complex.filing = {
		ancestorBits: getAncestorBits(complex),
		subjectKey: getSubjectKey(required),
		subjectTag,
		subjectTags: subjectTag === undefined
			? getSubjectTagAlternatives(subject)
			: [subjectTag],
	};
}

// Adds the rule at a position to the index, and returns its ancestor bits.
function fileRule(
	filed: RuleBuckets,
	quirks: boolean,
	position: number,
	rule: ParsedCSSRule,
): Uint32Array | undefined {
	const complex = getComplex(rule);
	const pseudo = complex.pseudoElement !== null;
	const host = reachesHost(rule);
	const filing = getRuleFiling(complex);
	const bits = pseudo || host || rule.scopes ? undefined : filing.ancestorBits;
	// A ::slotted() rule is tested against the slotted element, but its names,
	// ids and classes describe the slot, so it can't be indexed by them.
	if (isOfSlotted(rule)) {
		filed.unkeyedPositions.push(position);
		return bits;
	}
	// A :host rule matches through the tree's host, so it can't be indexed by
	// the element's own keys.
	if (host || isOfPart(rule)) {
		(pseudo ? filed.pseudoUnkeyedPositions : filed.unkeyedPositions)
			.push(position);
		return bits;
	}
	const subjectKey = filing.subjectKey;
	const key = subjectKey === undefined
		? filing.subjectTag
		: quirks && subjectKey[0] !== "[" && subjectKey !== ":root"
			? toASCIILowercase(subjectKey)
			: subjectKey;
	if (key === undefined) {
		const tags = filing.subjectTags;
		if (tags === null) {
			(pseudo ? filed.pseudoUnkeyedPositions : filed.unkeyedPositions)
				.push(position);
			return bits;
		}
		const tagged = pseudo ? filed.pseudoTagged : filed.tagged;
		for (const tag of tags) {
			const bucket = tagged.get(tag);
			if (bucket === undefined) {
				tagged.set(tag, [position]);
			} else if (bucket.at(-1) !== position) {
				bucket.push(position);
			}
		}
		return bits;
	}
	const buckets = subjectKey === undefined
		? pseudo ? filed.pseudoTagged : filed.tagged
		: pseudo ? filed.pseudoKeyed : filed.keyed;
	const bucket = buckets.get(key);
	if (bucket === undefined) {
		buckets.set(key, [position]);
	} else {
		bucket.push(position);
	}
	return bits;
}

// Updates the index after new rules are merged into its list. Existing
// positions are shifted, and the new rules are indexed. `at` holds the old
// position that each new rule was inserted before.
export function shiftRuleIndex(
	index: RuleIndex,
	merged: ParsedCSSRule[],
	fresh: ParsedCSSRule[],
	at: Int32Array,
): void {
	const start = index.length;
	const moved = new Int32Array(start);
	for (let position = 0, before = 0; position < start; position++) {
		while (before < at.length && at[before] <= position) {
			before++;
		}
		moved[position] = position + before;
	}
	moveRuleBuckets(index, moved);
	const bits: Array<Uint32Array | undefined> = new Array(merged.length);
	for (let position = 0; position < start; position++) {
		bits[moved[position]] = index.ancestorBits[position];
	}
	index.candidates = new Map();
	index.orders = new Map();
	index.rules = merged;
	index.length = merged.length;
	index.ancestorBits = bits;
	for (let order = 0; order < fresh.length; order++) {
		const position = at[order] + order;
		bits[position] = fileRule(index, index.quirks, position, fresh[order]);
	}
}

function getRuleIndex(cascade: Cascade, quirks: boolean): RuleIndex {
	const rules = cascade.parsedRules;
	let index = cascade.ruleIndex;
	if (
		index !== null &&
		index.rules === rules &&
		index.length === rules.length &&
		index.quirks === quirks
	) {
		return index;
	}
	index = {
		...createRuleBuckets(),
		rules,
		length: rules.length,
		quirks,
		ancestorBits: [],
		candidates: new Map(),
		orders: new Map(),
	};
	for (let position = 0; position < rules.length; position++) {
		index.ancestorBits.push(fileRule(index, quirks, position, rules[position]));
	}
	cascade.ruleIndex = index;
	return index;
}

export function getIdValue(element: Element): string | null {
	const attributes = getAttributeList(element);
	for (let index = 0; index < attributes.length; index++) {
		const attribute = attributes[index];
		if (attribute.localName === "id" && attribute.namespace === null) {
			return attribute.value;
		}
	}
	return null;
}

// Returns the rules that could match the element, in cascade order. If a host
// is given, includes the pseudo-element rules that could match through it.
export function getCandidateRules(
	cascade: Cascade,
	element: Element | null,
	host: Element | null = null,
): CandidateRules {
	const subject = (element ?? host)!;
	const quirks = subject.ownerDocument?.compatMode === "BackCompat";
	const index = getRuleIndex(cascade, quirks);
	const sources: RuleSource[] = [
		{
			id: 0,
			rules: index.rules,
			buckets: index,
			ancestorBits: index.ancestorBits,
			tree: null,
			element: "own",
			host: "own",
		},
	];
	if (cascade.trees.size > 0) {
		// A tree's rules reach the elements in it, its host and the elements
		// slotted into it. They also reach through the host.
		const add = (
			node: Node | null | undefined,
			elementReach: RuleReach | null,
			hostReach: RuleReach | null,
		): void => {
			const tree = node
				? cascade.trees.get(node as unknown as ShadowRoot)
				: undefined;
			if (tree === undefined) {
				return;
			}
			for (const sheet of tree.kept.sheets) {
				const {id, buckets, ancestorBits} = getSheetFiling(
					cascade,
					sheet,
					quirks,
				);
				sources.push({
					id,
					rules: sheet.rules,
					buckets,
					ancestorBits,
					tree,
					element: elementReach,
					host: hostReach,
				});
			}
		};
		if (element !== null) {
			// The host's shadow root is the element's root.
			add(element.getRootNode(), "own", host && "host");
			add(getShadowRoot(element), "host", null);
			add(
				element.parentElement && getShadowRoot(element.parentElement),
				"beyond",
				null,
			);
		} else {
			add(getShadowRoot(host!), null, "host");
		}
		add(host?.getRootNode(), null, "own");
	}
	let shape = "";
	for (const {id, buckets, element: reach, host: hostReach} of sources) {
		if (id > 0) {
			shape += `@${id} ${reach}/${hostReach} `;
		}
		if (element !== null && reach === "own") {
			shape += getCandidateKey(element, quirks, buckets.keyed);
		}
		if (host !== null && hostReach === "own") {
			shape += ` ::${getCandidateKey(host, quirks, buckets.pseudoKeyed)} `;
		}
	}
	// The order of the trees breaks ties between rules, so it is part of the
	// key.
	for (let at = 2; at < sources.length; at++) {
		const before = sources[at - 1].tree!.serial;
		const serial = sources[at].tree!.serial;
		shape += before < serial ? "<" : before > serial ? ">" : "";
	}
	const shared = index.candidates.get(shape);
	if (shared !== undefined) {
		return shared;
	}
	// Only a list with rules that name their tree has its order kept, since
	// other lists are shared whole.
	let order = index.orders.get(shape);
	let key = shape;
	if (order !== undefined) {
		key = getTreesKey(shape, sources);
		const own = index.candidates.get(key);
		if (own !== undefined) {
			return own;
		}
	} else {
		order = orderCandidates(sources, element, host, quirks);
		if (order.named) {
			key = getTreesKey(shape, sources);
			if (index.orders.size < MAX_CANDIDATE_LISTS) {
				index.orders.set(shape, order);
			}
		}
	}
	const rules: ParsedCSSRule[] = new Array(order.positions.length);
	const ancestorBits: Array<Uint32Array | undefined> =
		new Array(order.positions.length);
	for (let at = 0; at < order.positions.length; at++) {
		const source = sources[order.lists[at]];
		const position = order.positions[at];
		const rule = source.rules[position];
		rules[at] = rule.reach === "beyond"
			? getScopedRule(source.tree!, rule)
			: rule;
		ancestorBits[at] = source.ancestorBits[position];
	}
	const candidates: CandidateRules = {rules, ancestorBits};
	narrowings.set(rules, order);
	if (index.candidates.size < MAX_CANDIDATE_LISTS) {
		index.candidates.set(key, candidates);
	}
	return candidates;
}

function getTreesKey(shape: string, sources: readonly RuleSource[]): string {
	return `${shape}|${sources.map(({tree}) => tree?.serial).join(" ")}`;
}

function orderCandidates(
	sources: readonly RuleSource[],
	element: Element | null,
	host: Element | null,
	quirks: boolean,
): CandidateOrder {
	const lists: number[] = [];
	const positions: number[] = [];
	let named = false;
	for (let at = 0; at < sources.length; at++) {
		const {rules, buckets, element: reach, host: hostReach} = sources[at];
		const found = new Set<number>();
		if (element !== null && reach !== null) {
			addCandidatePositions(
				found,
				element,
				quirks,
				reach,
				rules,
				buckets.unkeyedPositions,
				buckets.tagged,
				buckets.keyed,
			);
		}
		if (host !== null && hostReach !== null) {
			addCandidatePositions(
				found,
				host,
				quirks,
				hostReach,
				rules,
				buckets.pseudoUnkeyedPositions,
				buckets.pseudoTagged,
				buckets.pseudoKeyed,
			);
		}
		for (const position of Int32Array.from(found).sort()) {
			lists.push(at);
			positions.push(position);
			named ||= rules[position].reach === "beyond";
		}
	}
	const sorted = Array.from(positions.keys());
	// Merge the document's and the trees' rules in cascade order.
	if (sources.length > 1) {
		const serial = (at: number): number => sources[lists[at]].tree?.serial ?? 0;
		sorted.sort(
			(a, b) =>
				compareRules(
					sources[lists[a]].rules[positions[a]],
					sources[lists[b]].rules[positions[b]],
				) || serial(a) - serial(b) || a - b,
		);
	}
	return {
		lists: Uint16Array.from(sorted, (at) => lists[at]),
		positions: Int32Array.from(sorted, (at) => positions[at]),
		named,
	};
}

// Returns the element's name plus only the ids, classes and attributes that
// some rule is indexed under, so table rows with unique ids still share a
// candidate list.
function getCandidateKey(
	element: Element,
	quirks: boolean,
	keyed: Map<string, number[]>,
): string {
	const ownId = getIdValue(element);
	const id = quirks && ownId !== null ? toASCIILowercase(ownId) : ownId;
	let key = getLocalName(element);
	if (id !== null && keyed.has(`#${id}`)) {
		key += ` #${id}`;
	}
	for (const name of getClassTokens(element)) {
		const token = `.${quirks ? toASCIILowercase(name) : name}`;
		if (keyed.has(token)) {
			key += ` ${token}`;
		}
	}
	const attributes = getAttributeList(element);
	for (let index = 0; index < attributes.length; index++) {
		const attribute = attributes[index];
		const token = getAttributeKey(attribute.localName);
		if (keyed.has(token)) {
			key += ` ${token}`;
		}
	}
	if (isDocumentElement(element)) {
		key += " :root";
	}
	return key;
}

// Attribute keys by name, since pages use the same few names many times. Once
// the map is full, keys for new names are built on each call.
const attributeKeys = new Map<string, string>();

export function getAttributeKey(localName: string): string {
	let key = attributeKeys.get(localName);
	if (key === undefined) {
		key = `[${toASCIILowercase(localName)}]`;
		if (attributeKeys.size < 1024) {
			attributeKeys.set(localName, key);
		}
	}
	return key;
}

function addCandidatePositions(
	positions: Set<number>,
	element: Element,
	quirks: boolean,
	reach: RuleReach,
	rules: readonly ParsedCSSRule[],
	unkeyed: readonly number[],
	tagged: Map<string, number[]>,
	keyed: Map<string, number[]>,
): void {
	for (const position of unkeyed) {
		const reached = rules[position].reach;
		if (reached === null || reached === "beyond" || reached === reach) {
			positions.add(position);
		}
	}
	// Only a rule for the tree's own elements has a key.
	if (reach !== "own") {
		return;
	}
	// A foreign element's name keeps its case, and a type selector may
	// still match it lowercased, as isRuleMatch allows.
	const tag = getLocalName(element);
	const lower = toASCIILowercase(tag);
	for (const name of lower === tag ? [tag] : [tag, lower]) {
		for (const position of tagged.get(name) ?? []) {
			positions.add(position);
		}
	}
	const ownId = getIdValue(element);
	if (ownId !== null) {
		const id = quirks ? toASCIILowercase(ownId) : ownId;
		for (const position of keyed.get(`#${id}`) ?? []) {
			positions.add(position);
		}
	}
	for (const name of getClassTokens(element)) {
		const token = quirks ? toASCIILowercase(name) : name;
		for (const position of keyed.get(`.${token}`) ?? []) {
			positions.add(position);
		}
	}
	for (const attribute of getAttributeList(element)) {
		for (
			const position of keyed.get(getAttributeKey(attribute.localName)) ?? []
		) {
			positions.add(position);
		}
	}
	if (isDocumentElement(element)) {
		for (const position of keyed.get(":root") ?? []) {
			positions.add(position);
		}
	}
}

// An element's ancestor filter is a Bloom filter. It sets two bits for the
// name, id and each class of every ancestor, including a shadow tree's host
// and its ancestors, all in lowercase. If a key's bits are missing, no
// ancestor has it. Lowercasing and collisions can only cause false positives,
// which the selector itself then rejects. All filters are dropped on
// mutation, like the cascade's other caches.
export const FILTER_WORDS = 8;
export const EMPTY_FILTER = new Uint32Array(FILTER_WORDS);

export function addFilterKey(filter: Uint32Array, key: string): void {
	const hash = hashFilterKey(key);
	filter[(hash & 255) >>> 5] |= 1 << (hash & 31);
	filter[((hash >>> 8) & 255) >>> 5] |= 1 << ((hash >>> 8) & 31);
}

// FNV-1a.
function hashFilterKey(key: string): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < key.length; i++) {
		hash ^= key.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

// Returns the ancestor filter bits of the compounds that must match an
// ancestor of the subject. Those are the compounds followed by a descendant
// or child combinator: each matches an ancestor of the next compound, which
// is the subject, one of its ancestors, or a sibling of either. A compound
// followed by a sibling combinator need not match an ancestor.
export function getAncestorBits(
	complex: CompiledComplex,
	// Lowercase class names to leave out.
	without?: ReadonlySet<string>,
): Uint32Array | undefined {
	const bits = new Uint32Array(FILTER_WORDS);
	let any = false;
	for (let i = 0; i < complex.compounds.length - 1; i++) {
		if (isSiblingCombinator(complex.combinators[i])) {
			continue;
		}
		const {tag, ids, classes} = getRequiredKeys(complex.compounds[i]);
		if (tag !== null) {
			addFilterKey(bits, `<${toASCIILowercase(tag)}`);
			any = true;
		}
		for (const id of ids) {
			addFilterKey(bits, `#${toASCIILowercase(id)}`);
			any = true;
		}
		for (const name of classes) {
			const folded = toASCIILowercase(name);
			if (without?.has(folded)) {
				continue;
			}
			addFilterKey(bits, `.${folded}`);
			any = true;
		}
	}
	return any ? bits : undefined;
}
