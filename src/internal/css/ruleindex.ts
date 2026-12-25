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
	TreeFiling,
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
import {createInvariantError} from "../litest.ts";
import {toASCIILowercase} from "../text.ts";
import {getAttributeList, getLocalName} from "../tree.ts";

export const ruleIndexes = new WeakMap<Cascade, RuleIndex>();

export function getComplex(rule: ParsedCSSRule): CompiledComplex {
	return rule.selector.list[0];
}

// A pseudo-element of a part, as `input::part(label)::before` is. It
// originates on the part element, inside the host's shadow tree.
export function isOfPart(rule: ParsedCSSRule): boolean {
	const complex = getComplex(rule);
	const subject = complex.compounds[complex.compounds.length - 1];
	return subject.pseudoElement?.name === "part";
}

// A rule that selects through `::slotted()` styles the elements assigned
// to a slot in its tree, which live outside it.
export function isOfSlotted(rule: ParsedCSSRule): boolean {
	return getComplex(rule).pseudoElement?.name === "slotted";
}

// `:host` reaches outside the tree its stylesheet belongs to. So does
// `::slotted()`, which isOfSlotted finds.
export function reachesHost(rule: ParsedCSSRule): boolean {
	return rule.scope !== undefined && getComplex(rule).host;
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

// How a tree's rules are filed: as the first tree that held the same
// sheets filed them, when it can be.
function getTreeFiling(tree: TreeRules, quirks: boolean): TreeFiling {
	if (tree.filing !== undefined && tree.filing.quirks === quirks) {
		return tree.filing;
	}
	const kept = tree.sorted ? tree.kept : undefined;
	const shared = kept?.filed;
	if (shared !== undefined && shared.quirks === quirks) {
		if (import.meta.litest) {
			const buckets = createRuleBuckets();
			const bits = tree.rules.map((rule, position) =>
				fileRule(buckets, quirks, position, rule));
			const spell = (filed: RuleBuckets): string =>
				JSON.stringify(filed, (_, value: unknown) =>
					value instanceof Map ? [...value] : value);
			if (
				spell(buckets) !== spell(shared.buckets) ||
				bits.some((bits, at) => bits !== shared.ancestorBits[at])
			) {
				throw createInvariantError("A tree's shared filing is not its own");
			}
		}
		return (tree.filing = shared);
	}
	const buckets = createRuleBuckets();
	const ancestorBits = tree.rules.map((rule, position) =>
		fileRule(buckets, quirks, position, rule));
	tree.filing = {id: tree.serial, buckets, ancestorBits, quirks};
	if (kept !== undefined && kept.filed === undefined) {
		kept.filed = tree.filing;
	}
	return tree.filing;
}

// Origin first (UA below every author rule, later wins), then layer,
// then specificity, then the order the rules were read in, which a stable
// sort keeps, where every document sheet comes before every shadow
// tree's, even one appended after the trees' were read.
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
	if ((a.scope === undefined) !== (b.scope === undefined)) {
		return a.scope === undefined ? -1 : 1;
	}
	return 0;
}

// The keys the element a compound matches must have, and whether it must
// be the root: those every way it can match has, as the compound's own
// and those of a lone argument of :is(), which nesting writes `.nav
// a:hover` with, as `:is(.nav a):hover`. With alternatives, only what all
// of them name is required of the element.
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

// A way's key as a class, id, attribute or tag. A pseudo-class is none.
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

// The parsed rules filed by the id or class their rightmost compound
// requires, as a browser's rule set files them, so an element tries only
// the rules that could match it. Rebuilt when the rule list changes.
interface RuleIndex extends RuleBuckets {
	rules: ParsedCSSRule[];
	length: number;
	// A quirks-mode document matches ids and classes without regard to
	// case, so its rules are filed, and looked up, by the lowercase key.
	quirks: boolean;
	// By position, the bits, in an element's ancestor filter, of the names,
	// ids and classes the rule's compounds left of a descendant or child
	// combinator require, so an element whose ancestors have none of one is
	// ruled out without running the selector. Undefined when the rule
	// requires nothing of its ancestors, or reads them some other way.
	ancestorBits: Array<Uint32Array | undefined>;
	// Candidates by the name, id and classes that chose them, since elements
	// alike in those, like an editor's lines, try the same rules.
	candidates: Map<string, CandidateRules>;
	// Where each candidate stands, by the filings it was drawn from rather
	// than the trees, which trees over the same sheets share.
	orders: Map<string, CandidateOrder>;
}

// The candidates in cascade order, each by the list it stands in (0 for
// the document's, then each tree's in turn) and its position there.
interface CandidateOrder extends Narrowing {
	lists: Uint8Array;
	positions: Int32Array;
}

// By the list, the narrowing it shares.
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

// What matching against the candidates can read, worked out once for
// each list. `held` keeps one for all the lists that read the same.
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
		// As getMatchingRules matches each: a ::slotted() rule against the
		// slot, any other rule through a pseudo-element against the host.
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

// ":root" when the rightmost compound must be the root, or else the id or
// a class it requires, as "#id" or ".class", or with neither and no
// element name, an attribute, as "[name]", which files the rule where only
// elements with it look. Undefined when it requires none of them.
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

// The names one of which a subject like `:where(td, th)` requires, one
// for each way it can match, or null when a way requires none.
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

// What a selector is filed under, which the index is built from each time
// the rules change.
interface RuleFiling {
	ancestorBits: Uint32Array | undefined;
	subjectKey: string | undefined;
	subjectTag: string | undefined;
	// The tag or the alternatives, or null when any name could match.
	subjectTags: string[] | null;
}

const ruleFilings = new WeakMap<CompiledComplex, RuleFiling>();

export function getRuleFiling(complex: CompiledComplex): RuleFiling {
	let filing = ruleFilings.get(complex);
	if (filing === undefined) {
		const subject = complex.compounds[complex.compounds.length - 1];
		const required = getRequiredKeys(subject);
		const subjectTag = subject.pseudoElement === null
			? (required.tag ?? undefined)
			: undefined;
		filing = {
			ancestorBits: getAncestorBits(complex),
			subjectKey: getSubjectKey(required),
			subjectTag,
			subjectTags: subjectTag === undefined
				? getSubjectTagAlternatives(subject)
				: [subjectTag],
		};
		ruleFilings.set(complex, filing);
	}
	return filing;
}

// Files the rule at a position, and returns its ancestor bits.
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
	// A ::slotted() rule styles the element it is tried on, and its
	// names describe the slot, so it is filed under no name.
	if (isOfSlotted(rule)) {
		filed.unkeyedPositions.push(position);
		return bits;
	}
	// A :host rule matches through the tree's host, so it is not filed
	// under the element.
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

// The index after rules joined the list it was built from: every position
// moved past the ones that went in before it, and the fresh rules filed.
// `at` is the old position each fresh rule went in before.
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
	let index = ruleIndexes.get(cascade);
	if (
		index !== undefined &&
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
	ruleIndexes.set(cascade, index);
	return index;
}

export function getIdValue(element: Element): string | null {
	const attributes = getAttributeList(element);
	for (let index = 0; index < attributes.length; index++) {
		const attribute = attributes[index];
		if (
			attribute.extra.localName === "id" && attribute.extra.namespace === null
		) {
			return attribute.extra.value;
		}
	}
	return null;
}

// The rules an element could match, in the order they were parsed, which
// the cascade's order of appearance relies on.
// The rules that could match the element, in cascade order: its own,
// and with a host given, the pseudo-element rules that could match
// through that host.
export function getCandidateRules(
	cascade: Cascade,
	element: Element | null,
	host: Element | null = null,
): CandidateRules {
	const subject = (element ?? host)!;
	const quirks = subject.ownerDocument?.compatMode === "BackCompat";
	const index = getRuleIndex(cascade, quirks);
	// The trees that reach the element: its own, the one it hosts, and the
	// one it is slotted into.
	const trees: TreeRules[] = [];
	if (cascade.trees.size > 0) {
		for (
			const node of element === null
				? [host!.getRootNode(), getShadowRoot(host!)]
				: [
					element.getRootNode(),
					getShadowRoot(element),
					element.parentElement && getShadowRoot(element.parentElement),
					host && host.getRootNode(),
				]
		) {
			const tree = node
				? cascade.trees.get(node as unknown as ShadowRoot)
				: undefined;
			if (tree !== undefined && !trees.includes(tree)) {
				trees.push(tree);
			}
		}
	}
	const filed: RuleBuckets[] = [index];
	for (const tree of trees) {
		filed.push(getTreeFiling(tree, quirks).buckets);
	}
	let shape = "";
	for (let at = 0; at < filed.length; at++) {
		const buckets = filed[at];
		if (at > 0) {
			shape += `@${trees[at - 1].filing!.id} `;
		}
		if (element !== null) {
			shape += getCandidateKey(element, quirks, buckets.keyed);
		}
		if (host !== null) {
			shape += ` ::${getCandidateKey(host, quirks, buckets.pseudoKeyed)} `;
		}
	}
	// Which of the trees comes first decides between rules that tie.
	for (let at = 1; at < trees.length; at++) {
		shape += trees[at - 1].serial < trees[at].serial ? "<" : ">";
	}
	const key = trees.length === 0
		? shape
		: `${shape}|${trees.map((tree) => tree.serial).join(" ")}`;
	let candidates = index.candidates.get(key);
	if (candidates !== undefined) {
		return candidates;
	}
	const lists = (list: number): readonly ParsedCSSRule[] =>
		list === 0 ? index.rules : trees[list - 1].rules;
	let order = trees.length === 0 ? undefined : index.orders.get(shape);
	if (order === undefined) {
		const drawn: number[] = [];
		const positions: number[] = [];
		for (let at = 0; at < filed.length; at++) {
			const buckets = filed[at];
			const found = new Set<number>();
			if (element !== null) {
				addCandidatePositions(
					found,
					element,
					quirks,
					buckets.unkeyedPositions,
					buckets.tagged,
					buckets.keyed,
				);
			}
			if (host !== null) {
				addCandidatePositions(
					found,
					host,
					quirks,
					buckets.pseudoUnkeyedPositions,
					buckets.pseudoTagged,
					buckets.pseudoKeyed,
				);
			}
			for (const position of Int32Array.from(found).sort()) {
				drawn.push(at);
				positions.push(position);
			}
		}
		const sorted = Array.from(positions.keys());
		// The trees' rules go among the document's, and among each other's,
		// in cascade order.
		if (trees.length > 0) {
			const serial = (at: number): number =>
				drawn[at] === 0 ? 0 : trees[drawn[at] - 1].serial;
			sorted.sort(
				(a, b) =>
					compareRules(
						lists(drawn[a])[positions[a]],
						lists(drawn[b])[positions[b]],
					) || serial(a) - serial(b) || a - b,
			);
		}
		order = {
			lists: Uint8Array.from(sorted, (at) => drawn[at]),
			positions: Int32Array.from(sorted, (at) => positions[at]),
		};
		if (trees.length > 0 && index.orders.size < MAX_CANDIDATE_LISTS) {
			index.orders.set(shape, order);
		}
	}
	const rules: ParsedCSSRule[] = new Array(order.positions.length);
	const ancestorBits: Array<Uint32Array | undefined> =
		new Array(order.positions.length);
	for (let at = 0; at < order.positions.length; at++) {
		const list = order.lists[at];
		const position = order.positions[at];
		rules[at] = lists(list)[position];
		ancestorBits[at] = list === 0
			? index.ancestorBits[position]
			: trees[list - 1].filing!.ancestorBits[position];
	}
	candidates = {rules, ancestorBits};
	narrowings.set(rules, order);
	if (index.candidates.size < MAX_CANDIDATE_LISTS) {
		index.candidates.set(key, candidates);
	}
	return candidates;
}

// The name, and only the id and classes some rule is filed under, so a
// table of rows with ids of their own still shares one candidate list.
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
		const token = getAttributeKey(attribute.extra.localName);
		if (keyed.has(token)) {
			key += ` ${token}`;
		}
	}
	if (isDocumentElement(element)) {
		key += " :root";
	}
	return key;
}

// By name, as a page writes a few names many times. A name the map
// cannot hold is spelled each time.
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
	unkeyed: readonly number[],
	tagged: Map<string, number[]>,
	keyed: Map<string, number[]>,
): void {
	for (const position of unkeyed) {
		positions.add(position);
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
			const position of keyed.get(getAttributeKey(attribute.extra.localName)) ??
				[]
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

// An element's ancestor filter: two bits for the name, id and each class
// of every ancestor, a shadow tree's host and its own ancestors included,
// folded to lowercase. A key whose bits are missing is on no ancestor.
// Folding and shared bits only let more rules through to their selectors.
// Mutations drop every filter, as they drop what else the cascade holds.
export const FILTER_WORDS = 8;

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

// The keys a selector's compounds require of the subject's ancestors: a
// compound followed by a descendant or child combinator matches an
// ancestor of the compound after it, and that compound is the subject,
// one of its ancestors, or a sibling of one, so an ancestor of the
// subject either way. One followed by a sibling combinator need not be.
export function getAncestorBits(
	complex: CompiledComplex,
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
			addFilterKey(bits, `.${toASCIILowercase(name)}`);
			any = true;
		}
	}
	return any ? bits : undefined;
}
