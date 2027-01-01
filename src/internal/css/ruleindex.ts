/**
 * Indexes rules by the id, class, attribute or tag in their subject, and
 * looks up the rules that could match an element.
 */
import type {
	CandidateReads,
	CandidateRules,
	Cascade,
	ElementKeys,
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
	getRequiredStates,
	getSiblingPlaces,
	isSettledByNames,
	isSiblingCombinator,
	type PlacedRead,
	placeSelectorReads,
	type ReadPlace,
} from "../cssselectors.ts";
import {
	type Node as DOMNode,
	getClassTokens,
	getParentShadowRoot,
	getShadowRoot,
	getSlotOf,
	isDocumentElement,
	isInQuirksMode,
	isUAShadowTree,
} from "../dom.ts";
import {toASCIILowercase} from "../text.ts";
import {
	getAttributeList,
	getAttributeValue,
	getLocalName,
	getRoot,
	isShadowRoot,
} from "../tree.ts";
import {createKindTable, type KindTable} from "./kinds.ts";

export function getComplex(rule: ParsedCSSRule): CompiledComplex {
	return rule.selector[0];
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
		let kept = 0;
		for (let at = 0; at < positions.length; at++) {
			const position = moved[positions[at]];
			if (position !== -1) {
				positions[kept++] = position;
			}
		}
		positions.length = kept;
	};
	move(buckets.unkeyedPositions);
	move(buckets.pseudoUnkeyedPositions);
	for (const filed of [
		buckets.keyed,
		buckets.tagged,
		buckets.pseudoKeyed,
		buckets.pseudoTagged,
	]) {
		for (const key in filed) {
			move(filed[key]!);
			if (filed[key]!.length === 0) {
				delete filed[key];
			}
		}
	}
}

// Returns the tree's copy of the rule, which names the tree.
export function getScopedRule(
	tree: TreeRules,
	rule: ParsedCSSRule,
): ParsedCSSRule {
	let scoped = tree.scoped?.get(rule);
	if (scoped === undefined) {
		scoped = Object.assign(
			Object.create(Object.getPrototypeOf(rule) as object) as ParsedCSSRule,
			rule,
			{scope: tree.root, id: 0},
		);
		(tree.scoped ??= new Map()).set(rule, scoped);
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
		sheet.filing = {
			id: ++cascade.sheetsFiled,
			buckets,
			ancestorBits,
			copied: sheet.rules.some(({reach}) => reach === "beyond"),
			slotted: sheet.rules.some(({reach}) => reach === "slotted"),
			quirks,
		};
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
		keyed: Object.create(null),
		classKeys: new WeakMap(),
		tagged: Object.create(null),
		unkeyedPositions: [],
		pseudoKeyed: Object.create(null),
		pseudoClassKeys: new WeakMap(),
		pseudoTagged: Object.create(null),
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
	ancestorBits: Array<readonly number[] | undefined>;
	// Candidates keyed by the element's name, id and classes. Similar elements,
	// such as an editor's lines, share a list.
	candidates: Map<string, CandidateRules>;
	// Null until asked for.
	kinds: KindTable | null;
}

// A list of rules that can reach an element, and which of them do: those that
// reach the element itself, and those that reach it through its host.
interface RuleSource {
	rules: readonly ParsedCSSRule[];
	buckets: RuleBuckets;
	ancestorBits: ReadonlyArray<readonly number[] | undefined>;
	// Both null for the document's rules.
	filing: SheetFiling | null;
	tree: TreeRules | null;
	element: RuleReach | null;
	host: RuleReach | null;
}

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
			for (const each of pseudo.selects) {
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
				for (const each of selector) {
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
	ancestorBits: readonly number[] | undefined;
	requiredStates: number;
	subjectKey: string | undefined;
	subjectTag: string | undefined;
	// The element names the subject can match, or null if it can match any
	// name.
	subjectTags: string[] | null;
	// The attributes of the element whose values it goes by, if it goes by
	// names for the rest, and otherwise null.
	valued: string[] | null;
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
	const valued: string[] = [];
	return complex.filing = {
		valued: isSettledByNames(complex, valued) ? valued : null,
		ancestorBits: getAncestorBits(complex),
		requiredStates:
			subject.pseudoElement === null &&
				complex.pseudoElement === null
				? getRequiredStates(subject)
				: 0,
		subjectKey: getSubjectKey(required),
		subjectTag,
		subjectTags: subjectTag === undefined
			? getSubjectTagAlternatives(subject)
			: [subjectTag],
	};
}

// The keys the rule is indexed under, or null if any element may match it. A
// ::slotted() rule is tested against the slotted element, but its names, ids
// and classes describe the slot. A :host rule can match the tree's host, unless
// what follows the :host names an element in the tree.
export function getFiledKeys(
	rule: ParsedCSSRule,
	quirks: boolean,
): readonly string[] | null {
	if (
		isOfSlotted(rule) ||
		(reachesHost(rule) && rule.reach !== "own") ||
		isOfPart(rule)
	) {
		return null;
	}
	const {subjectKey, subjectTags} = getRuleFiling(getComplex(rule));
	if (subjectKey === undefined) {
		return subjectTags;
	}
	return [
		quirks && subjectKey[0] !== "[" && subjectKey !== ":root"
			? toASCIILowercase(subjectKey)
			: subjectKey,
	];
}

// Adds the rule at a position to the index, and returns its ancestor bits.
function fileRule(
	filed: RuleBuckets,
	quirks: boolean,
	position: number,
	rule: ParsedCSSRule,
): readonly number[] | undefined {
	const complex = getComplex(rule);
	const pseudo = complex.pseudoElement !== null && !isOfSlotted(rule);
	const filing = getRuleFiling(complex);
	const keys = getFiledKeys(rule, quirks);
	if (keys === null) {
		(pseudo ? filed.pseudoUnkeyedPositions : filed.unkeyedPositions)
			.push(position);
	} else {
		const buckets = filing.subjectKey === undefined
			? pseudo ? filed.pseudoTagged : filed.tagged
			: pseudo ? filed.pseudoKeyed : filed.keyed;
		for (const key of keys) {
			const bucket = buckets[key];
			if (bucket === undefined) {
				buckets[key] = [position];
			} else if (bucket.at(-1) !== position) {
				bucket.push(position);
			}
		}
	}
	return complex.pseudoElement !== null || reachesHost(rule) || rule.scopes
		? undefined
		: filing.ancestorBits;
}

// Past this many new rules, every candidate list is found again.
const MAX_FRESH_CHECKED = 64;

// Drops the candidate lists that new rules may belong in: those with one of a
// rule's keys in their own.
function dropCandidatesNaming(
	index: RuleIndex,
	fresh: readonly ParsedCSSRule[],
): void {
	const names = new Set<string>();
	for (const rule of fresh) {
		const keys = getFiledKeys(rule, index.quirks);
		if (keys === null || fresh.length > MAX_FRESH_CHECKED) {
			index.candidates = new Map();
			return;
		}
		for (const key of keys) {
			names.add(toASCIILowercase(key));
		}
	}
	for (const key of index.candidates.keys()) {
		const lower = toASCIILowercase(key);
		for (const name of names) {
			if (lower.includes(name)) {
				index.candidates.delete(key);
				break;
			}
		}
	}
}

// Updates the index after rules are dropped from its list.
export function dropFromRuleIndex(
	index: RuleIndex,
	kept: ParsedCSSRule[],
	dropped: ReadonlySet<ParsedCSSRule>,
): void {
	const moved = new Int32Array(index.length);
	let next = 0;
	for (let position = 0; position < index.length; position++) {
		moved[position] = dropped.has(index.rules[position]) ? -1 : next++;
	}
	moveRuleBuckets(index, moved);
	index.ancestorBits = index.ancestorBits.filter((_bits, position) =>
		moved[position] !== -1);
	index.rules = kept;
	index.length = kept.length;
	index.kinds = null;
	for (const [key, {rules}] of index.candidates) {
		if (rules.some((rule) => dropped.has(rule))) {
			index.candidates.delete(key);
		}
	}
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
	const bits: Array<readonly number[] | undefined> = new Array(merged.length);
	for (let position = 0; position < start; position++) {
		bits[moved[position]] = index.ancestorBits[position];
	}
	dropCandidatesNaming(index, fresh);
	index.classKeys = new WeakMap();
	index.pseudoClassKeys = new WeakMap();
	index.rules = merged;
	index.length = merged.length;
	index.kinds = null;
	index.ancestorBits = bits;
	for (let order = 0; order < fresh.length; order++) {
		const position = at[order] + order;
		bits[position] = fileRule(index, index.quirks, position, fresh[order]);
	}
}

export function getKindTable(cascade: Cascade): KindTable {
	const index = getRuleIndex(cascade, false);
	return index.kinds ??= createKindTable(index.rules);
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
		kinds: null,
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
// `treesNamed` is for judging what a changed rule restyles: ::slotted() rules
// are listed for the elements in their own tree too, whose slots they select,
// and each names its tree.
export function getCandidateRules(
	cascade: Cascade,
	element: Element | null,
	host: Element | null = null,
	treesNamed = false,
): CandidateRules {
	const subject = (element ?? host)!;
	const root = element === null ? null : getRoot(element);
	const inTree = !isShadowRoot(root)
		? "none"
		: isUAShadowTree(root) ? "ua" : "author";
	// Only ::part() rules reach into a page's tree through its host.
	if (inTree === "author" && getAttributeValue(element!, "part") === null) {
		host = null;
	}
	const quirks = isInQuirksMode(subject as unknown as DOMNode);
	const index = getRuleIndex(cascade, quirks);
	const sources: RuleSource[] = [
		{
			filing: null,
			rules: index.rules,
			buckets: index,
			ancestorBits: index.ancestorBits,
			tree: null,
			element: "own",
			host: "own",
		},
	];
	// Whether the element is given to a slot that is itself given to another.
	// Its ::slotted() rules then name their trees, to tell which slot each is
	// about.
	let nested = false;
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
				const filing = getSheetFiling(cascade, sheet, quirks);
				sources.push({
					rules: sheet.rules,
					buckets: filing.buckets,
					ancestorBits: filing.ancestorBits,
					filing,
					tree,
					element: elementReach,
					host: hostReach,
				});
			}
		};
		if (element !== null) {
			// The host's shadow root is the element's root.
			add(root as Node, "own", host && "host");
			add(getShadowRoot(element), "host", null);
			add(getParentShadowRoot(element), "slotted", null);
			let slot = getSlotOf(element as unknown as DOMNode);
			while (slot !== null && (slot = getSlotOf(slot)) !== null) {
				nested = true;
				add(getRoot(slot), "slotted", null);
			}
		} else {
			add(getShadowRoot(host!), null, "host");
		}
		add(host?.getRootNode(), null, "own");
	}
	treesNamed ||= nested;
	let key = inTree === "none" ? "" : `${inTree}^`;
	for (const {
		filing,
		buckets,
		tree,
		element: reach,
		host: hostReach,
	} of sources) {
		if (filing !== null) {
			key += `@${filing.id} ${reach}/${hostReach} `;
			if (filing.copied || (treesNamed && filing.slotted)) {
				key += `${treesNamed ? "*" : ""}#${tree!.serial} `;
			}
		}
		if (element !== null && reach === "own") {
			key += getCandidateKey(element, quirks, buckets.keyed, buckets.classKeys);
		}
		if (host !== null && hostReach === "own") {
			const hostKey = getCandidateKey(
				host,
				quirks,
				buckets.pseudoKeyed,
				buckets.pseudoClassKeys,
			);
			key += ` ::${hostKey} `;
		}
	}
	// The order of the trees breaks ties between rules, so it is part of the
	// key.
	for (let at = 2; at < sources.length; at++) {
		const before = sources[at - 1].tree!.serial;
		const serial = sources[at].tree!.serial;
		key += before < serial ? "<" : before > serial ? ">" : "";
	}
	let candidates = index.candidates.get(key);
	if (candidates === undefined) {
		candidates = findCandidates(
			sources,
			element,
			host,
			quirks,
			treesNamed,
			inTree,
		);
		if (index.candidates.size < MAX_CANDIDATE_LISTS) {
			index.candidates.set(key, candidates);
		}
	}
	return candidates;
}

function findCandidates(
	sources: readonly RuleSource[],
	element: Element | null,
	host: Element | null,
	quirks: boolean,
	treesNamed: boolean,
	inTree: "none" | "ua" | "author",
): CandidateRules {
	const found: Array<{
		rule: ParsedCSSRule;
		bits: readonly number[] | undefined;
		certain: boolean;
		serial: number;
	}> = [];
	for (const source of sources) {
		const {rules, buckets, tree, element: reach, host: hostReach} = source;
		const at: number[] = [];
		if (element !== null && reach !== null) {
			addCandidatePositions(
				at,
				element,
				quirks,
				reach,
				rules,
				buckets.unkeyedPositions,
				buckets.tagged,
				buckets.keyed,
				treesNamed,
			);
		}
		if (host !== null && hostReach !== null) {
			addCandidatePositions(
				at,
				host,
				quirks,
				hostReach,
				rules,
				buckets.pseudoUnkeyedPositions,
				buckets.pseudoTagged,
				buckets.pseudoKeyed,
			);
		}
		const positions = new Int32Array(at).sort();
		for (let index = 0; index < positions.length; index++) {
			const position = positions[index];
			// Filed under two of the element's keys.
			if (index > 0 && position === positions[index - 1]) {
				continue;
			}
			const rule = rules[position];
			const verdict = element === null
				? null
				: judgeCandidate(element, rule, quirks, inTree);
			if (verdict === false) {
				continue;
			}
			found.push({
				rule:
					rule.reach === "beyond" ||
						(treesNamed && rule.reach === "slotted")
						? getScopedRule(tree!, rule)
						: rule,
				bits: source.ancestorBits[position],
				certain: verdict === true,
				serial: tree === null ? 0 : tree.serial,
			});
		}
	}
	// Merge the document's and the trees' rules in cascade order.
	if (sources.length > 1) {
		found.sort((a, b) =>
			compareRules(a.rule, b.rule) || a.serial - b.serial);
	}
	return {
		rules: found.map(({rule}) => rule),
		ancestorBits: found.map(({bits}) => bits),
		requiredStates: found.map(({rule}) =>
			rule.selector.length === 1
				? getRuleFiling(getComplex(rule)).requiredStates
				: 0,
		),
		certain: found.map(({certain}) => certain),
	};
}

// Whether the rule matches every element with this candidate list, or none, or
// null if each has to be tested. Those elements have the same name, and all
// have the key the rule was found by.
function judgeCandidate(
	element: Element,
	rule: ParsedCSSRule,
	quirks: boolean,
	inTree: "none" | "ua" | "author",
): boolean | null {
	const {compounds, heads, pseudoElement} = getComplex(rule);
	if (pseudoElement !== null) {
		// A pseudo-element of the host is an element only in a built-in control.
		const {name} = pseudoElement;
		return name === "part" || name === "slotted" || inTree === "ua"
			? null
			: false;
	}
	if (isOfPart(rule)) {
		return null;
	}
	// The document's own rules stay outside shadow trees.
	if (inTree !== "none" && rule.reach === null && rule.origin === "author") {
		return false;
	}
	if ((rule.reach !== null && rule.reach !== "own") || reachesHost(rule)) {
		return null;
	}
	const name = getLocalName(element);
	const {subjectTag} = getRuleFiling(getComplex(rule));
	if (
		subjectTag !== undefined &&
		subjectTag !== name &&
		subjectTag !== toASCIILowercase(name)
	) {
		return false;
	}
	const {tests, origin, local, namespace, ids, classes} = compounds[0];
	return compounds.length === 1 &&
			heads === null &&
			tests.length === 0 &&
			origin === null &&
			ids.length + classes.length <= 1 &&
			(local === null || local === name) &&
			namespace === undefined &&
			rule.selector.length === 1 &&
			!rule.scopes &&
			!quirks
		? true
		: null;
}

// Returns the element's name plus only the ids, classes and attributes that
// some rule is indexed under, so table rows with unique ids still share a
// candidate list.
export function getCandidateKey(
	element: Element,
	quirks: boolean,
	keyed: Record<string, unknown>,
	classKeys: WeakMap<ReadonlySet<string>, string>,
): string {
	let key = getLocalName(element);
	const classes = getClassTokens(element);
	if (classes.size > 0) {
		let classKey = classKeys.get(classes);
		if (classKey === undefined) {
			classKey = "";
			for (const name of classes) {
				const token = `.${quirks ? toASCIILowercase(name) : name}`;
				if (keyed[token] !== undefined) {
					classKey += ` ${token}`;
				}
			}
			classKeys.set(classes, classKey);
		}
		key += classKey;
	}
	const attributes = getAttributeList(element);
	for (let index = 0; index < attributes.length; index++) {
		const attribute = attributes[index];
		const token = getAttributeKey(attribute.localName);
		if (keyed[token] !== undefined) {
			key += ` ${token}`;
		}
		if (attribute.localName === "id" && attribute.namespace === null) {
			const id = quirks ? toASCIILowercase(attribute.value) : attribute.value;
			if (keyed[`#${id}`] !== undefined) {
				key += ` #${id}`;
			}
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

function getAttributeKey(localName: string): string {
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
	positions: number[],
	element: Element,
	quirks: boolean,
	reach: RuleReach,
	rules: readonly ParsedCSSRule[],
	unkeyed: readonly number[],
	tagged: Record<string, number[] | undefined>,
	keyed: Record<string, number[] | undefined>,
	slotted = false,
): void {
	for (const position of unkeyed) {
		const reached = rules[position].reach;
		if (
			reached === null ||
			reached === "beyond" ||
			reached === reach ||
			(slotted && reached === "slotted")
		) {
			positions.push(position);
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
		for (const position of tagged[name] ?? []) {
			positions.push(position);
		}
	}
	const ownId = getIdValue(element);
	if (ownId !== null) {
		const id = quirks ? toASCIILowercase(ownId) : ownId;
		for (const position of keyed[`#${id}`] ?? []) {
			positions.push(position);
		}
	}
	for (const name of getClassTokens(element)) {
		const token = quirks ? toASCIILowercase(name) : name;
		for (const position of keyed[`.${token}`] ?? []) {
			positions.push(position);
		}
	}
	for (const attribute of getAttributeList(element)) {
		for (
			const position of keyed[getAttributeKey(attribute.localName)] ?? []
		) {
			positions.push(position);
		}
	}
	if (isDocumentElement(element)) {
		for (const position of keyed[":root"] ?? []) {
			positions.push(position);
		}
	}
}

// An element's ancestor filter is a Bloom filter. It sets two bits for the
// name, id and each class of every ancestor, including a shadow tree's host
// and its ancestors, all in lowercase. If a key's bits are missing, no
// ancestor has it. Lowercasing and collisions can only cause false positives,
// which the selector itself then rejects. A page nested thirty deep in utility
// classes has hundreds of keys, so the filter is large enough to hold them. All
// filters are dropped on mutation, like the cascade's other caches.
const FILTER_BITS = 2048;
export const EMPTY_FILTER = new Uint32Array(FILTER_BITS / 32);

// Sets the key's bits. Returns whether any wasn't set.
export function addFilterKey(filter: Uint32Array, key: string): boolean {
	const hash = hashFilterKey(key);
	const added = setFilterBit(filter, getFirstBit(hash));
	return setFilterBit(filter, getSecondBit(hash)) || added;
}

function setFilterBit(filter: Uint32Array, bit: number): boolean {
	const before = filter[bit >>> 5];
	const after = (before | (1 << (bit & 31))) >>> 0;
	filter[bit >>> 5] = after;
	return after !== before;
}

function getFirstBit(hash: number): number {
	return hash & (FILTER_BITS - 1);
}

function getSecondBit(hash: number): number {
	return (hash >>> 16) & (FILTER_BITS - 1);
}

// Whether the filter has every one of the bits.
export function hasFilterBits(
	filter: Uint32Array,
	bits: readonly number[],
): boolean {
	for (let index = 0; index < bits.length; index++) {
		const bit = bits[index];
		if ((filter[bit >>> 5] & (1 << (bit & 31))) === 0) {
			return false;
		}
	}
	return true;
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

// The filter bits of each class list, which elements with the same class
// attribute share.
const classBits = new WeakMap<ReadonlySet<string>, readonly number[]>();

// Sets the bits of the classes. Returns whether any wasn't set.
export function addFilterClasses(
	filter: Uint32Array,
	classes: ReadonlySet<string>,
): boolean {
	if (classes.size === 0) {
		return false;
	}
	let bits = classBits.get(classes);
	if (bits === undefined) {
		const found: number[] = [];
		for (const name of classes) {
			const hash = hashFilterKey(`.${toASCIILowercase(name)}`);
			found.push(getFirstBit(hash), getSecondBit(hash));
		}
		classBits.set(classes, (bits = found));
	}
	let added = false;
	for (let index = 0; index < bits.length; index++) {
		added = setFilterBit(filter, bits[index]) || added;
	}
	return added;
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
	// The compound whose ancestors are asked about.
	subject = complex.compounds.length - 1,
): readonly number[] | undefined {
	const bits: number[] = [];
	const add = (key: string): void => {
		const hash = hashFilterKey(key);
		bits.push(getFirstBit(hash), getSecondBit(hash));
	};
	for (let i = 0; i < subject; i++) {
		if (isSiblingCombinator(complex.combinators[i])) {
			continue;
		}
		const {tag, ids, classes} = getRequiredKeys(complex.compounds[i]);
		if (tag !== null) {
			add(`<${toASCIILowercase(tag)}`);
		}
		for (const id of ids) {
			add(`#${toASCIILowercase(id)}`);
		}
		for (const name of classes) {
			const folded = toASCIILowercase(name);
			if (without?.has(folded)) {
				continue;
			}
			add(`.${folded}`);
		}
	}
	return bits.length > 0 ? bits : undefined;
}
