import {
	CSS_AT_RULE_DESCRIPTORS,
	CSS_INITIAL_VALUES,
	CSS_LONGHANDS,
	CSS_PROPERTIES,
	CSS_SHORTHANDS,
} from "../generated/cssproperties.ts";
import {type CornerRadii, LINE_STYLES, type LineStyle} from "./cells.ts";
import {
	constructedSheets,
	countDeliveredBatch,
	CSSConditionRule,
	CSSContainerRule,
	CSSCounterStyleRule,
	CSSFontFaceRule,
	CSSFontFeatureValuesRule,
	CSSFontPaletteValuesRule,
	CSSGroupingRule,
	CSSImportRule,
	CSSKeyframeRule,
	CSSKeyframesRule,
	CSSLayerBlockRule,
	CSSLayerStatementRule,
	CSSMediaRule,
	CSSNamespaceRule,
	CSSNestedDeclarations,
	CSSPageRule,
	CSSPropertyRule,
	CSSRule,
	CSSRuleList,
	CSSScopeRule,
	CSSStartingStyleRule,
	CSSStyleDeclaration,
	CSSStyleProperties,
	CSSStyleRule,
	CSSStyleSheet,
	CSSSupportsRule,
	DESCRIPTOR_BLOCKS,
	domException,
	getChildRules,
	getRuleSelectors,
	getSheetNamespaces,
	hasReadSinceBatch,
	MediaList,
	PARSED_STYLE_TEXTS,
	parseMediaText,
	shareSheetTrees,
	sheetNotifiers,
	StyleSheetList,
	syncIndexed,
	toAuthorValue,
	typeError,
} from "./css/cssrules.ts";
import {
	forgetKinds,
	getKind,
	getKindTable,
	isNamed,
	isSettledByKind,
	type Kind,
} from "./css/kinds.ts";
import {
	getColorScheme,
	mediaQueryNodeMatches,
	reducedMotionDocuments,
	resolveMediaLength,
} from "./css/mediaqueries.ts";
import {
	addElementKey,
	addFilterClasses,
	addFilterKey,
	compareRules,
	dropFromRuleIndex,
	EMPTY_FILTER,
	getAncestorBits,
	getCandidateReads,
	getCandidateRules,
	getComplex,
	getFiledKeys,
	getIdValue,
	getRequiredKeys,
	getRuleFiling,
	getScopedRule,
	hasFilterBits,
	isOfPart,
	isOfSlotted,
	reachesHost,
	type RuleIndex,
	shiftRuleIndex,
} from "./css/ruleindex.ts";
import {
	evaluateMath,
	isLengthUnit,
	type LengthContext,
	type MathExpression,
	reduceMath,
	scaleLengths,
} from "./cssmath.ts";
import {
	addPlacesRead,
	answersChanged,
	AnswerStore,
	ARGUMENT_COMBINATOR,
	ARGUMENT_SIBLING,
	beginMatchReads,
	type CompiledComplex,
	type CompiledCompound,
	type CompiledSelector,
	compileSelector,
	compileSelectors,
	copySiblingPlaces,
	countOwnKeys,
	COUNTS_IN_ARGUMENT,
	COUNTS_MATCHING,
	COUNTS_MATCHING_FROM_END,
	countStyleStep,
	createMatchState,
	endMatchReads,
	type FilteredSiblingIndexes,
	getAskedPlaces,
	getNamingKeys,
	getOwnReads,
	getRareStates,
	getSiblingPlaces,
	HAS_COMBINATOR,
	HAS_SIBLING,
	hasClass,
	hasId,
	isBlankButton,
	isSiblingCombinator,
	matchesCompiled,
	matchesCompound,
	matchesNames,
	type MatchState,
	type NamesRead,
	NO_CHILDREN,
	opensWithCombinator,
	parsePseudoElementArgument,
	parseSelectorList,
	READ_ABOVE,
	READ_AFTER,
	READ_BEFORE,
	READ_ELSEWHERE,
	READ_FILTERED,
	READ_SIBLINGS,
	READ_UNDER,
	readingAttributesBefore,
	resolveNestedSelector,
	selectAllCompiled,
	type SelectorNamespaces,
	setPageFocusStyleReader,
	setUsedAppearanceReader,
	SIBLING_AFTER,
	SIBLING_BEFORE,
	type SiblingIndexes,
	type SiblingPlaces,
	SIBLINGS_AFTER,
	SIBLINGS_BEFORE,
	takePlacesRead,
	THROUGH_PSEUDO_ELEMENT,
	THROUGH_SLOTTED,
	type TouchedElements,
} from "./cssselectors.ts";
import type * as CSSTree from "./csstree.ts";
import * as CSSValues from "./cssvalues.ts";
import {defineDefaults} from "./defaults.ts";
import {
	appendChildNode,
	Document as DOMDocument,
	type Element as DOMElement,
	HTMLElement as DOMHTMLElement,
	HTMLStyleElement as DOMHTMLStyleElement,
	MathMLElement as DOMMathMLElement,
	type Node as DOMNode,
	ShadowRoot as DOMShadowRoot,
	SVGElement as DOMSVGElement,
	dropPseudoElement,
	ensurePseudoElement,
	flatChildren,
	flatParentElement,
	flushLayout,
	flushStyle,
	getClassTokens,
	getEarliestRevision,
	getFullscreenElement,
	getParentShadowRoot,
	getPseudoHost,
	getPseudoName,
	getShadowRoot,
	getSlotOf,
	getTopLayer,
	getTracedAt,
	getValueTokens,
	hasStyleTrees,
	isAnyElementInUse,
	isBodyElement,
	isButtonInput,
	isConnectedNode,
	isDocumentElement,
	isInQuirksMode,
	isUAShadowTree,
	pseudoElement,
	pseudoElementCount,
	readingClassesBefore,
	releaseLater,
	reobserveShadowRoot,
	requestRender,
	takeDeparted,
	takeStyleTrees,
	type Window,
} from "./dom.ts";
import {constructInternal} from "./dom/conversions.ts";
import {dispatchAsUserAgent, TransitionEvent} from "./dom/events.ts";
import {getHighlightRegistry} from "./dom/highlights.ts";
import {
	getAddedNodes,
	getRemovedNodes,
	releaseRemovedNodes,
} from "./dom/observers.ts";
import {
	getPresentationalHints,
	isHintAttribute,
	isLayoutHintAttribute,
} from "./hints.ts";
import {isReplacedElement} from "./images.ts";
import type {Layout} from "./layout.ts";
import {
	createInvariantError,
	getElementLabel,
	getEnvVar,
	writeTraceFile,
} from "./litest.ts";
import {
	_,
	_maybe,
	adopt as adoptSlots,
	createObject,
	createRecord,
	defineRecord,
	defineSteps,
	getOwner,
	implementsInterface,
	type internals,
	MAX_RESTYLED,
	type Slots,
} from "./slots.ts";
import {copyString, splitOnASCIIWhitespace, toASCIILowercase} from "./text.ts";
import {
	clearTimeout,
	performanceNow,
	queueMicrotask,
	setTimeout,
} from "./timers.ts";
import {
	ELEMENT_NODE,
	getAttributeList,
	getAttributeValue,
	getClusterWidths,
	getDeclaredDirection,
	getDefaultView,
	getDirectionality,
	getDocumentExchange,
	getFirstChildNode,
	getHTMLLocalName,
	getLocalName,
	getNamespace,
	getNextSiblingNode,
	getNodeType,
	getOwnerDocument,
	getParentElement,
	getParentNode,
	getParentOrHost,
	getRoot,
	hasAttributeByName,
	HTML_NAMESPACE,
	isElement,
	isShadowRoot,
	MATHML_NAMESPACE,
	nextInTree,
	nodeContains,
} from "./tree.ts";
import {cellsFromPx, getCellSize, pxFromCells, UNIT_CELL} from "./units.ts";
import {UA_CONTROL_STYLES, UA_STYLES} from "./useragent.ts";
import {isInRealm, runInRealm, seal, windowMember} from "./webidl.ts";

// Per-element defaults that depend on state, so they can't be in a
// stylesheet: the fullscreen element's viewport block, a select sized to its
// widest option label so the control never changes width, and an input's
// width from its size attribute. Everything expressible as CSS is in
// UA_STYLES.
export function getElementDefaults(
	element: Element,
): Record<string, string> | undefined {
	if (getNamespace(element) === MATHML_NAMESPACE) {
		return getMathMLDefaults(element);
	}
	if (getNamespace(element) !== HTML_NAMESPACE) {
		return undefined;
	}
	const name = getLocalName(element);
	const document = getOwnerDocument(element);
	if (document !== null && getFullscreenElement(document) === element) {
		const window = getDefaultView(document);
		if (window) {
			const box = {
				width: `${window.innerWidth}px`,
				height: `${window.innerHeight}px`,
				"background-color": "Canvas",
			};
			// The root stays in the flow, where the page still scrolls.
			return isDocumentElement(element)
				? box
				: {...box, position: "fixed", top: "0px", left: "0px"};
		}
	}
	if (name === "select") {
		const select = element as HTMLSelectElement;
		const clusterWidths = getClusterWidths(element);
		let widest = 0;
		for (const option of select.options) {
			widest = Math.max(widest, clusterWidths.measure(option.label));
		}
		return {width: `${widest + 2}ch`};
	}
	if (name === "input") {
		const input = element as HTMLInputElement;
		if (
			input.type === "checkbox" ||
			input.type === "radio" ||
			input.type === "range" ||
			isButtonInput(input)
		) {
			return undefined;
		}
		// A text input's width comes from its size attribute, or the spec's
		// default of 20 columns. It is set here because the sheet can't express
		// it (there is no attr() length).
		const size = parseInt(getAttributeValue(input, "size") ?? "", 10);
		return {width: `${Number.isFinite(size) && size > 0 ? size : 20}ch`};
	}
	return undefined;
}

// MathML Core's presentational hints: mathcolor, mathbackground and
// displaystyle map onto color, background-color and math-style.
function getMathMLDefaults(
	element: Element,
): Record<string, string> | undefined {
	let defaults: Record<string, string> | undefined;
	const color = getAttributeValue(element, "mathcolor");
	if (color !== null && color.trim() !== "") {
		(defaults ??= {}).color = color.trim();
	}
	const background = getAttributeValue(element, "mathbackground");
	if (background !== null && background.trim() !== "") {
		(defaults ??= {})["background-color"] = background.trim();
	}
	const displaystyle = toASCIILowercase(
		getAttributeValue(element, "displaystyle")?.trim() ?? "",
	);
	if (displaystyle === "true" || displaystyle === "false") {
		(defaults ??= {})["math-style"] = displaystyle === "true"
			? "normal"
			: "compact";
	}
	return defaults;
}

// The initial font-size is a cell's height, since one line of text is one
// row.
function getInitialValueFor(node: Node | null, property: string): string {
	return property === "font-size"
		? `${getCellSize(node).height}px`
		: CSSValues.getInitialValue(property);
}

/**
 * Converts a length to whole cells along its axis. A percentage is returned
 * unchanged, for the caller to resolve against a basis in cells.
 */
export function toCellLength(
	value: CSSValues.UnitValue,
	vertical: boolean,
	node: Node,
): CSSValues.UnitValue {
	if (typeof value === "number") {
		return cellsFromPx(value, vertical, node);
	}
	const factor = value?.math ? cellsFromPx(1, vertical, node) : 1;
	return value?.math && factor !== 1
		? {percentage: 0, math: scaleLengths(value.math, factor)}
		: value;
}

// Converts a border width to cells. A terminal draws a border as a line of
// glyphs, so any nonzero width is at least one cell.
function toCellBorder(
	value: CSSValues.UnitValue,
	vertical: boolean,
	node: Node,
): CSSValues.UnitValue {
	if (typeof value !== "number" || value <= 0) {
		return value;
	}
	const cell = getCellSize(node);
	return (vertical ? cell.height : cell.width) === 1
		? value
		: Math.max(1, Math.round(cellsFromPx(value, vertical, node)));
}

// No terminal is wider than this, and every tab is padded to its stop with
// spaces, so a larger value only adds work.
const MAX_TAB_SIZE = 256;

/**
 * Returns the width of a tab stop in cells, from a count of spaces or a
 * horizontal length. Returns 8 if the value is neither.
 */
export function getTabSize(element: Element | null): number {
	if (element === null) {
		return 8;
	}
	const value = getComputedValue(element, "tab-size").trim();
	const count = CSSValues.parseCSSNumber(value);
	if (count !== null && count >= 0) {
		return Math.min(count, MAX_TAB_SIZE);
	}
	const length = toCellLength(CSSValues.parseUnitValue(value), false, element);
	return typeof length === "number" && length >= 0
		? Math.min(Math.round(length), MAX_TAB_SIZE)
		: 8;
}

/**
 * Rounds a length to whole cells, with an exact half rounding toward zero.
 */
export function toWholeCells(cells: number): number {
	return Math.sign(cells) * Math.ceil(Math.abs(cells) - 0.5);
}

// The thinnest border and the `medium` one, in CSS pixels. A negative margin
// between these sizes is treated as overlapping two borders. Any other just
// moves the box.
const MIN_OVERLAP_MARGIN = 1;
const MAX_OVERLAP_MARGIN = 3;

export type Edge = "top" | "right" | "bottom" | "left";

const EDGES: readonly Edge[] = ["top", "right", "bottom", "left"];
export const OPPOSITE_EDGE: Record<Edge, Edge> = {
	top: "bottom",
	right: "left",
	bottom: "top",
	left: "right",
};

/**
 * Returns an element's margins in cells, or toCellLength's result for a side
 * that can't be resolved yet. Vertical margins are rounded to whole rows, so
 * equal margins draw equal gaps. Pages overlap two borders with a negative
 * margin of the border's width, so where two thin borders of a cell meet,
 * such a margin is also one cell. Anywhere else a cell would cover content.
 * `read` gets how many levels up the boxes that were read reach.
 */
export function getCellMargins(
	element: Element,
	read: {levels: number} | null = null,
): Record<Edge, ReturnType<typeof toCellLength>> {
	return {
		top: readMargin(element, "top", true, read),
		right: readMargin(element, "right", false, read),
		bottom: readMargin(element, "bottom", true, read),
		left: readMargin(element, "left", false, read),
	};
}

/**
 * Returns the margins an inline-level box takes on its line, in cells, 0 for
 * one with no fixed size.
 */
export function getLineMargins(element: Element): {
	marginLeft: number;
	marginRight: number;
} {
	const box = getBoxModel(element);
	if (!box.overlapMargins) {
		return box;
	}
	const left = readMargin(element, "left", false);
	const right = readMargin(element, "right", false);
	return {
		marginLeft: typeof left === "number" ? left : 0,
		marginRight: typeof right === "number" ? right : 0,
	};
}

function readMargin(
	element: Element,
	edge: Edge,
	vertical: boolean,
	read: {levels: number} | null = null,
): ReturnType<typeof toCellLength> {
	const px = CSSValues.parseSignedUnitValue(
		getComputedValue(element, `margin-${edge}`),
	);
	if (
		isOverlapMargin(px, vertical, element) &&
		hasThinEdge(element, edge) &&
		meetsThinEdge(element, edge, read)
	) {
		return -1;
	}
	if (
		px === 0 &&
		(edge === "top" || edge === "bottom") &&
		sharesBorderRow(element, edge)
	) {
		return -1;
	}
	const margin = toCellLength(px, vertical, element);
	return vertical && typeof margin === "number" ? toWholeCells(margin) : margin;
}

function isOverlapMargin(
	px: ReturnType<typeof CSSValues.parseSignedUnitValue>,
	vertical: boolean,
	element: Element,
): boolean {
	return (
		typeof px === "number" &&
		px <= -MIN_OVERLAP_MARGIN &&
		px >= -MAX_OVERLAP_MARGIN &&
		isThinBorder(-px, vertical, element)
	);
}

// Whether a margin's size in cells depends on the boxes around the element.
function hasOverlapMargin(element: Element): boolean {
	return EDGES.some((edge) =>
		isOverlapMargin(
			CSSValues.parseSignedUnitValue(
				getComputedValue(element, `margin-${edge}`),
			),
			isVerticalEdge(edge),
			element,
		),
	);
}

function isVerticalEdge(edge: Edge): boolean {
	return edge === "top" || edge === "bottom";
}

function isOutOfFlow(element: Element): boolean {
	const position = getComputedValue(element, "position");
	return position === "absolute" || position === "fixed";
}

function isFloated(element: Element): boolean {
	return getComputedValue(element, "float") !== "none";
}

function isFlex(element: Element): boolean {
	return getComputedValue(element, "display").endsWith("flex");
}

function isInline(element: Element): boolean {
	return getComputedValue(element, "display").startsWith("inline");
}

function isFlexRow(element: Element): boolean {
	return isFlex(element) &&
		!getComputedValue(element, "flex-direction").startsWith("column");
}

function hasText(node: Node): boolean {
	return node.nodeType === 3 && /[^\t\n\f\r ]/.test(node.nodeValue!);
}

// Whether a box's outermost line on `edge` is a border of one cell that the
// page counted as thinner, either its own or that of the box at its end
// where nothing is between the two.
function hasThinEdge(element: Element, edge: Edge): boolean {
	const vertical = isVerticalEdge(edge);
	for (let box: Element | null = element; box !== null;) {
		const border = readBorderEdge(box, edge, vertical);
		if (border.cells > 0) {
			return border.thin && border.cells === 1;
		}
		if (readPadding(box, edge, vertical) !== 0) {
			return false;
		}
		const children = flatChildren(box);
		const step = edge === "bottom" || edge === "right" ? -1 : 1;
		box = null;
		for (
			let index = step === 1 ? 0 : children.length - 1;
			index >= 0 && index < children.length;
			index += step
		) {
			const child = children[index];
			if (child.nodeType === 1) {
				if (isInFlow(child as Element)) {
					box = child as Element;
					break;
				}
			} else if (hasText(child)) {
				break;
			}
		}
	}
	return false;
}

function isInFlow(element: Element): boolean {
	return getComputedValue(element, "display") !== "none" &&
		!isOutOfFlow(element) &&
		!isFloated(element);
}

// Whether the edge that a box's margin on `edge` lays it over is thin: that
// of the box beside it or, at its container's end, the container's own. An
// out-of-flow box is laid over whatever it was placed by.
function meetsThinEdge(
	element: Element,
	edge: Edge,
	read: {levels: number} | null,
): boolean {
	if (isOutOfFlow(element)) {
		return true;
	}
	const vertical = isVerticalEdge(edge);
	let levels = 0;
	for (let box = element; ;) {
		const parent = flatParentElement(box);
		if (parent === null) {
			return false;
		}
		levels++;
		if (read !== null) {
			read.levels = Math.max(read.levels, levels);
		}
		let container = parent;
		for (
			let above = levels + 1;
			getComputedValue(container, "display") === "contents";
			above++
		) {
			const outer = flatParentElement(container);
			if (outer === null) {
				return false;
			}
			container = outer;
			if (read !== null) {
				read.levels = Math.max(read.levels, above);
			}
		}
		const row = isFlexRow(container);
		const flex = isFlex(container);
		// Boxes that may be on another line than the one before them can meet
		// it or the container.
		const wraps =
			getComputedValue(container, "display").endsWith("grid") ||
			(flex && getComputedValue(container, "flex-wrap") !== "nowrap") ||
			(!flex && vertical && isFloated(box));
		const inline = isInline(box) && !isFloated(box);
		const besideAlong = flex
			? row !== vertical
			: (inline || isFloated(box)) !== vertical;
		if (wraps || besideAlong) {
			const reversed =
				flex &&
				getComputedValue(container, "flex-direction").endsWith("reverse");
			const beside = getBoxBeside(
				box,
				(edge === "top" || edge === "left") !== reversed,
			);
			// A block after an inline-level box starts on the next line.
			if (beside !== null && !(inline && !flex && isBlockLevel(beside))) {
				const meets =
					beside.nodeType === 1 &&
					!hasMarginToward(beside as Element, OPPOSITE_EDGE[edge]) &&
					hasThinEdge(beside as Element, OPPOSITE_EDGE[edge]);
				if (meets || !wraps) {
					return meets;
				}
			}
		}
		if (parent !== container) {
			box = parent;
			continue;
		}
		const border = readBorderEdge(parent, edge, vertical);
		if (border.cells > 0) {
			return border.thin && border.cells === 1;
		}
		if (readPadding(parent, edge, vertical) !== 0) {
			return false;
		}
		box = parent;
	}
}

function isBlockLevel(node: Node): boolean {
	return node.nodeType === 1 &&
		!isInline(node as Element) &&
		getComputedValue(node as Element, "display") !== "contents";
}

function hasMarginToward(element: Element, edge: Edge): boolean {
	const px = CSSValues.parseSignedUnitValue(
		getComputedValue(element, `margin-${edge}`),
	);
	return typeof px !== "number" || px > 0;
}

// The box or text before or after a box in its parent. A float is beside
// other floats only, and a box in the flow beside no float.
function getBoxBeside(element: Element, before: boolean): Node | null {
	const parent = flatParentElement(element);
	const floated = isFloated(element);
	const step = before ? "previousSibling" : "nextSibling";
	for (let node = element[step]; node !== null; node = node[step]) {
		if (hasText(node) && !floated) {
			return node;
		}
		if (
			node.nodeType === 1 &&
			flatParentElement(node) === parent &&
			getComputedValue(node as Element, "display") !== "none" &&
			!isOutOfFlow(node as Element) &&
			isFloated(node as Element) === floated
		) {
			return node;
		}
	}
	return null;
}

// Whether a box has a definite height, either its own or from being stretched
// by a flex row with a set height.
function hasDefiniteRows(element: Element): boolean {
	if (typeof getCellBlockSize(element, "height") === "number") {
		return true;
	}
	const row = flatParentElement(element);
	if (
		row === null ||
		!isFlex(row) ||
		getComputedValue(row, "flex-direction").startsWith("column") ||
		typeof getCellBlockSize(row, "height") !== "number"
	) {
		return false;
	}
	const align = getComputedValue(element, "align-self");
	const items = getComputedValue(row, "align-items");
	return (align === "auto" || align === "normal" || align === "stretch") &&
		(align === "stretch" || items === "normal" || items === "stretch");
}

/**
 * Whether a box's padding on `edge` shares a row with its parent's thin
 * border on that side. The page counted the border as a pixel but it takes a
 * row, so in a parent with a set height the box would overflow by that row.
 * GitHub's sign-up field drew its text on its wrapper's bottom border this
 * way. If the box has at least a row of padding on that side, it shares the
 * border's row, and the parent strokes the border again over the cells the
 * box left blank.
 */
export function sharesBorderRow(
	element: Element,
	edge: "top" | "bottom",
): boolean {
	const padding = readPadding(element, edge, true);
	if (typeof padding !== "number" || toWholeCells(padding) < 1) {
		return false;
	}
	const parent = flatParentElement(element);
	if (
		parent === null ||
		getCellSize(element).height === 1 ||
		!hasDefiniteRows(parent) ||
		readPadding(parent, edge, true) !== 0
	) {
		return false;
	}
	const border = readBorderEdge(parent, edge, true);
	if (!border.thin || border.cells !== 1) {
		return false;
	}
	if (isOutOfFlow(element) || isFloated(element)) {
		return false;
	}
	// In a flex row, every item touches the top and bottom edges. Otherwise
	// only the first box touches the top and only the last touches the bottom.
	if (isFlexRow(parent)) {
		return true;
	}
	const step = edge === "top" ? "previousSibling" : "nextSibling";
	for (let node = element[step]; node !== null; node = node[step]) {
		if (node.nodeType === 1 || hasText(node)) {
			return false;
		}
	}
	return true;
}

/** The form controls that show one line of text, in the middle. */
export const ONE_LINE_CONTROLS = new Set(["button", "input", "select"]);

/**
 * Returns a vertical size, rounded to whole rows as vertical margins are. Half
 * a row goes to a control of one line where that leaves as many rows above
 * the line as below it.
 */
export function getCellBlockSize(
	element: Element,
	property: "height" | "min-height" | "max-height",
): ReturnType<typeof toCellLength> {
	const size = toCellLength(
		CSSValues.parseUnitValue(getComputedValue(element, property)),
		true,
		element,
	);
	if (typeof size !== "number") {
		return size;
	}
	const rows = toWholeCells(size);
	return size - rows === 0.5 &&
			rows > 0 &&
			rows % 2 === 0 &&
			ONE_LINE_CONTROLS.has(getHTMLLocalName(element) as string)
		? rows + 1
		: rows;
}

/**
 * Returns the rows a border-box needs to show one row of content between its
 * thin top and bottom borders, which take a row each where the page counted a
 * pixel. Returns 0 if neither border is thin.
 */
export function getThinBorderFloor(element: Element): number {
	if (getCellSize(element).height === 1) {
		return 0;
	}
	const top = readBorderEdge(element, "top", true);
	const bottom = readBorderEdge(element, "bottom", true);
	if (
		!(top.thin || bottom.thin) ||
		getComputedValue(element, "box-sizing") !== "border-box"
	) {
		return 0;
	}
	const padding = getCellPadding(element);
	return (
		top.cells +
		bottom.cells +
		(typeof padding.top === "number" ? padding.top : 0) +
		(typeof padding.bottom === "number" ? padding.bottom : 0) +
		1
	);
}

/**
 * Returns the row that rounding equal padding above and below each to whole
 * rows takes from the two together: 1 for 8px each of 16px rows, or 0.
 */
export function getPaddingRemainder(element: Element): number {
	const top = readPadding(element, "top", true);
	return typeof top === "number" && top === readPadding(element, "bottom", true)
		? Math.max(0, toWholeCells(2 * top) - 2 * toWholeCells(top))
		: 0;
}

/**
 * Returns an element's padding in cells, or toCellLength's result for a side
 * that can't be resolved yet. Equal opposite sides are rounded to whole
 * cells, with an exact half rounding down, so they stay equal.
 */
export function getCellPadding(
	element: Element,
): Record<Edge, ReturnType<typeof toCellLength>> {
	const padding = {
		top: readPadding(element, "top", true),
		right: readPadding(element, "right", false),
		bottom: readPadding(element, "bottom", true),
		left: readPadding(element, "left", false),
	};
	if (typeof padding.top === "number" && padding.top === padding.bottom) {
		padding.top = padding.bottom = toWholeCells(padding.top);
	}
	if (typeof padding.left === "number" && padding.left === padding.right) {
		padding.left = padding.right = toWholeCells(padding.left);
	}
	return padding;
}

function readPadding(
	element: Element,
	edge: Edge,
	vertical: boolean,
): ReturnType<typeof toCellLength> {
	return toCellLength(
		CSSValues.parseUnitValue(getComputedValue(element, `padding-${edge}`)),
		vertical,
		element,
	);
}

// Whether a length is under half a cell where cells are measured in pixels. A
// border this thin takes a cell only so its line can be drawn.
function isThinBorder(px: number, vertical: boolean, node: Node): boolean {
	const cell = getCellSize(node);
	return (
		(vertical ? cell.height : cell.width) !== 1 &&
		cellsFromPx(px, vertical, node) < 0.5
	);
}

function readBorderEdge(
	element: Element,
	edge: Edge,
	vertical: boolean,
): {cells: number; thin: boolean} {
	// The used width is 0 when the side's style is none or hidden
	// (css-backgrounds §3.3), so `border-style: none` must take no space.
	const style = getComputedValue(element, `border-${edge}-style`);
	if (!style || style === "none" || style === "hidden") {
		return {cells: 0, thin: false};
	}
	const px = CSSValues.parseBorderWidthValue(
		getComputedValue(element, `border-${edge}-width`),
	);
	if (typeof px !== "number" || px <= 0) {
		return {cells: 0, thin: false};
	}
	const thin = isThinBorder(px, vertical, element);
	// A thin transparent border has no line to draw, so it takes no cells.
	if (
		thin &&
		CSSValues.isTransparentColor(
			getComputedValue(element, `border-${edge}-color`),
		)
	) {
		return {cells: 0, thin: false};
	}
	return {cells: toCellBorder(px, vertical, element) as number, thin};
}

/**
 * Returns an element's border widths in cells, 0 for a side with no border.
 */
export function getCellBorderWidths(element: Element): Record<Edge, number> {
	return {
		top: readBorderEdge(element, "top", true).cells,
		right: readBorderEdge(element, "right", false).cells,
		bottom: readBorderEdge(element, "bottom", true).cells,
		left: readBorderEdge(element, "left", false).cells,
	};
}

// Each document's cascade, used by every read that starts from a node,
// including reads inside the cascade that have no Cascade at hand.
const documentCascades = new WeakMap<object, Cascade>();

/**
 * Computed values that a reader uses together, in the types it needs. A group
 * is read once for all elements that share resolved values. Equal results are
 * interned as one frozen object. `read` may only read the element's shared
 * values and things that are the same across its document, such as the cell
 * size. It may not read a value kept per element, or another element.
 */
export interface StyleGroup<T extends object> {
	readonly name: string;
	read(element: Element): T;
}

const internedGroups = new Map<StyleGroup<object>, Map<string, object>>();
// How many value resolutions are currently nested.
let valueDepth = 0;
// The element a group is being read for, when all elements of its style are to
// share it. The group may not read values kept per element.
let sharedRead: {element: Element; depth: number; group: string} | null = null;

// Only the group's own reads are checked. Reads made while resolving the
// element's values, such as those of its parent or children, are allowed.
function checkSharedRead(
	element: Element,
	property: string,
	pseudoElement: string,
): void {
	if (
		sharedRead !== null &&
		sharedRead.element === element &&
		sharedRead.depth === valueDepth &&
		(pseudoElement !== "" || isOwnProperty(property))
	) {
		throw new Error(
			`The ${sharedRead.group} group read ${property}, not shared`,
		);
	}
}

/**
 * Returns the element's values for a group, as one object for all elements
 * whose values are equal.
 */
export function getStyleGroup<T extends object>(
	element: Element,
	group: StyleGroup<T>,
): T {
	let style = getReadyStyle(element);
	if (style === null) {
		const host = getPseudoHost(element);
		if (host !== null) {
			return readPseudoGroup(host, element, group);
		}
		const cascade = getTreeCascade(element);
		if (cascade === undefined || cascade.getStyleKey(element) === null) {
			return readUnsharedGroup(element, group);
		}
		style = computedSlotsFor(cascade, element);
	}
	const values = style.resolved;
	let value = values.getGroup(group);
	if (value === undefined) {
		value = readSharedGroup(element, group);
		values.setGroup(group, value);
	}
	return value;
}

// A pseudo-element node's groups are stored with its host's declaration for
// it, whose resolved values are replaced when they go stale.
function readPseudoGroup<T extends object>(
	host: Element,
	element: Element,
	group: StyleGroup<T>,
): T {
	const cascade = getTreeCascade(host);
	if (cascade === undefined || isTransitioning(cascade, host)) {
		return readUnsharedGroup(element, group);
	}
	const slots = _(
		getPseudoDeclaration(cascade, host, getPseudoName(element) as string),
	);
	if (!isCurrent(slots)) {
		slots.syncResolved();
	}
	let value = slots.resolved.getGroup(group);
	if (value === undefined) {
		value = readSharedGroup(element, group);
		slots.resolved.setGroup(group, value);
	}
	return value;
}

/**
 * Values an element's rules give a pseudo-element that has no node, such as
 * `::highlight(name)`, read together. The group is stored with the element's
 * declaration for that pseudo-element, and read again when that declaration's
 * values are replaced.
 */
export interface PseudoStyleGroup<T extends object> {
	readonly name: string;
	read(cascade: Cascade, element: Element, pseudoElement: string): T;
}

export function getPseudoStyleGroup<T extends object>(
	cascade: Cascade,
	element: Element,
	pseudoElement: string,
	group: PseudoStyleGroup<T>,
): T {
	parseStylesheetsIfStale(cascade);
	if (cascade.activeTransitions.size > 0) {
		return group.read(cascade, element, pseudoElement);
	}
	const slots = _(getPseudoDeclaration(cascade, element, pseudoElement));
	if (!isCurrent(slots)) {
		slots.syncResolved();
	}
	let value = slots.resolved.getGroup(group);
	if (value === undefined) {
		const outer = sharedRead;
		sharedRead = null;
		try {
			value = group.read(cascade, element, pseudoElement);
		} finally {
			sharedRead = outer;
		}
		value = internGroup(group as unknown as StyleGroup<T>, value);
		slots.resolved.setGroup(group, value);
	}
	return value;
}

function readGroup<T extends object>(
	element: Element,
	group: StyleGroup<T>,
	shared: typeof sharedRead,
): T {
	const outer = sharedRead;
	sharedRead = shared;
	let value: T;
	try {
		value = group.read(element);
	} finally {
		sharedRead = outer;
	}
	return internGroup(group, value);
}

function readUnsharedGroup<T extends object>(
	element: Element,
	group: StyleGroup<T>,
): T {
	return readGroup(element, group, null);
}

function readSharedGroup<T extends object>(
	element: Element,
	group: StyleGroup<T>,
): T {
	return readGroup(element, group, {
		element,
		depth: valueDepth,
		group: group.name,
	});
}

// Groups with the same JSON are equal. NaN, infinities and undefined are
// encoded as objects, so they can't collide with a string.
function getGroupKey(group: object): string {
	return JSON.stringify(group, spellUnserializable);
}

function spellUnserializable(_key: string, value: unknown): unknown {
	return value === undefined ||
		(typeof value === "number" && !Number.isFinite(value))
		? {"": String(value)}
		: value;
}

function internGroup<T extends object>(group: StyleGroup<T>, value: T): T {
	let interned = internedGroups.get(group as StyleGroup<object>);
	if (interned === undefined) {
		interned = new Map();
		internedGroups.set(group as StyleGroup<object>, interned);
	}
	const key = getGroupKey(value);
	const held = interned.get(key) as T | undefined;
	if (held !== undefined) {
		return held;
	}
	if (interned.size > 4096) {
		interned.clear();
	}
	interned.set(key, freezeDeep(value));
	return value;
}

function freezeDeep<T>(value: T): T {
	if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const field of Object.values(value)) {
			freezeDeep(field);
		}
	}
	return value;
}

/**
 * The values an element shares with others of the same style, or null for a
 * pseudo-element and while a transition runs. They are replaced when they
 * change, so what depends on them alone can be kept with them.
 */
export function getSharedValues(element: Element): ResolvedValues | null {
	const cascade = getTreeCascade(element);
	if (
		cascade === undefined ||
		cascade.activeTransitions.size > 0 ||
		getPseudoHost(element) !== null
	) {
		return null;
	}
	const slots = computedSlotsFor(cascade, element);
	if (!isCurrent(slots)) {
		slots.syncResolved();
	}
	return slots.resolved;
}

/** Returns the element's style key from its document's cascade. */
export function getStyleKey(element: Element): object | null {
	const cascade = getTreeCascade(element);
	return cascade?.getStyleKey(element) ?? null;
}

const BOX_MODEL: StyleGroup<CSSValues.BoxModel> = {
	name: "box-model",
	read: readBoxModel,
};

/**
 * Returns an element's borders and padding in cells, and its horizontal
 * margins as getLineMargins() reads them. The result is shared with elements
 * of the same style and frozen, so copy it before changing it.
 */
export function getBoxModel(element: Element): CSSValues.BoxModel {
	return getStyleGroup(element, BOX_MODEL);
}

function readBoxModel(element: Element): CSSValues.BoxModel {
	// Reads the cascade's declaration directly, without the resolved-value work
	// done for author reads.
	const length = (property: string, vertical: boolean, signed = false) =>
		toCellLength(
			signed
				? CSSValues.parseSignedUnitValue(getComputedValue(element, property))
				: CSSValues.parseUnitValue(getComputedValue(element, property)),
			vertical,
			element,
		);
	const widthValue = length("width", false);
	const heightValue = getCellBlockSize(element, "height");
	const marginLeft = length("margin-left", false, true);
	const marginRight = length("margin-right", false, true);

	const {
		top: paddingTop,
		right: paddingRight,
		bottom: paddingBottom,
		left: paddingLeft,
	} = getCellPadding(element);

	const {
		top: borderTopWidth,
		right: borderRightWidth,
		bottom: borderBottomWidth,
		left: borderLeftWidth,
	} = getCellBorderWidths(element);

	return {
		width: typeof widthValue === "number" ? widthValue : undefined,
		height: typeof heightValue === "number" ? heightValue : undefined,
		paddingTop: typeof paddingTop === "number" ? paddingTop : 0,
		paddingRight: typeof paddingRight === "number" ? paddingRight : 0,
		paddingBottom: typeof paddingBottom === "number" ? paddingBottom : 0,
		paddingLeft: typeof paddingLeft === "number" ? paddingLeft : 0,
		marginLeft: typeof marginLeft === "number" ? marginLeft : 0,
		marginRight: typeof marginRight === "number" ? marginRight : 0,
		overlapMargins: hasOverlapMargin(element),
		borderTopWidth,
		borderRightWidth,
		borderBottomWidth,
		borderLeftWidth,
	};
}

// Returns the default marker for the element's list-style-type, or null
// outside a list.
function getDefaultMarker(hostElement: Element): string | null {
	const listParent = getParentNode(hostElement as unknown as DOMNode);
	if (
		listParent === null ||
		(getNodeType(listParent) !== ELEMENT_NODE && !isShadowRoot(listParent))
	) {
		return null;
	}
	const marker = getListMarker(
		hostElement,
		listParent as unknown as ListParent,
	);
	return marker ? CSSValues.withMarkerSeparator(marker) : null;
}

// Whether a list numbers this element: an li, or anything styled as a list
// item. The parent can be any element, though `start` and `reversed` are
// normally only set on an ol.
function isListItem(element: Element): boolean {
	return (
		(getLocalName(element) === "li" &&
			getNamespace(element) === HTML_NAMESPACE) ||
		getComputedValue(element, "display") === "list-item"
	);
}

// The items at the top of a shadow tree have no parent element.
type ListParent = Element | ShadowRoot;

interface ListNumbering {
	items: Element[];
	ordinals: Map<Element, number>;
}

// Returns a list's items and their numbers, cached until something in the
// list changes because every item reads them. `<ol start>` sets the first
// number, `<ol reversed>` counts down, and `<li value>` resets the count from
// that item on.
function getListNumbering(listParent: ListParent): ListNumbering {
	const cascade = documentCascades.get(listParent.ownerDocument);
	if (cascade !== undefined) {
		settleAll(cascade);
	}
	const kept = cascade?.listNumberings.get(listParent);
	if (kept) {
		return kept;
	}
	const items = Array.from(listParent.children).filter(isListItem);
	const step = getListStep(listParent);
	let counter = getFirstNumber(listParent, items);
	const ordinals = new Map<Element, number>();
	for (const item of items) {
		const value = parseInt(getAttributeValue(item, "value") ?? "", 10);
		if (Number.isFinite(value)) {
			counter = value;
		}
		ordinals.set(item, counter);
		counter += step;
	}
	const numbering = {items, ordinals};
	cascade?.listNumberings.set(listParent, numbering);
	return numbering;
}

// Only an ol reads `start` and `reversed` (HTML §4.4.5).
function isOrderedList(parent: ListParent): boolean {
	return !isShadowRoot(parent) && getHTMLLocalName(parent as Element) === "ol";
}

function getListStep(parent: ListParent): number {
	return isOrderedList(parent) &&
		hasAttributeByName(parent as Element, "reversed")
		? -1
		: 1;
}

// The number of a list's first item. `items` are found if they are needed
// and not given.
function getFirstNumber(parent: ListParent, items?: Element[]): number {
	if (!isOrderedList(parent)) {
		return 1;
	}
	const start = parseInt(
		getAttributeValue(parent as Element, "start") ?? "",
		10,
	);
	return Number.isFinite(start)
		? start
		: getListStep(parent) === -1
			? (items ?? getListNumbering(parent).items).length
			: 1;
}

function getListNestingDepth(element: Element): number {
	let depth = 0;
	for (
		let parent = getParentElement(element);
		parent;
		parent = getParentElement(parent)
	) {
		if (isListElement(parent)) {
			depth++;
		}
	}
	return depth;
}

/** Lists whose gutter is being measured, to stop re-entrant computation. */
const listGutterInProgress = new WeakSet<Element>();

/** Minimum gutter a UL/OL reserves for its markers, in cells. */
const DEFAULT_LIST_GUTTER = 4;

// Markers are right-aligned against the content edge, so the gutter must fit
// the widest one. The width is measured in cells from the resolved ::marker
// content, because the default marker misses `::marker { content: ">>>>>> "
// }` and .length undercounts wide characters.
function getListGutterWidth(listElement: Element): number {
	if (listGutterInProgress.has(listElement)) {
		return DEFAULT_LIST_GUTTER;
	}
	listGutterInProgress.add(listElement);
	try {
		const cascade = documentCascades.get(listElement.ownerDocument);
		const clusterWidths = getClusterWidths(listElement);

		let widest = 0;
		for (const child of Array.from(listElement.children)) {
			if (getHTMLLocalName(child) !== "li") {
				continue;
			}
			const marker = cascade
				? getMarkerContent(cascade, child)
				: CSSValues.withMarkerSeparator(getListMarker(child, listElement));
			if (!marker) {
				continue;
			}
			widest = Math.max(widest, clusterWidths.measure(marker));
		}
		return Math.max(DEFAULT_LIST_GUTTER, widest);
	} finally {
		listGutterInProgress.delete(listElement);
	}
}

const CSSNamespace = {
	escape(ident: string): string {
		if (arguments.length === 0) {
			throw typeError("escape requires an identifier");
		}
		return CSSValues.serializeCSSIdentifier(String(ident));
	},
	supports(conditionOrProperty: string, value?: string): boolean {
		if (arguments.length === 0) {
			throw typeError("supports requires a condition or a property");
		}
		return arguments.length === 1
			? cssSupports(conditionOrProperty)
			: cssSupports(conditionOrProperty, value);
	},
};
// A namespace object's class string is its name and is read-only.
Object.defineProperty(CSSNamespace, Symbol.toStringTag, {
	value: "CSS",
	writable: false,
	enumerable: false,
	configurable: true,
});

function supportsCondition(text: string): boolean {
	const nodes = CSSValues.parseAtrulePrelude<CSSTree.SupportsNode>(
		"supports",
		text,
	);
	if (nodes?.length !== 1 || nodes[0].type !== "Condition") {
		return false;
	}
	return supportsConditionMatches(nodes[0], text);
}

// Cached results of @supports conditions, which can't change while the engine
// runs.
const supportsAnswers = new Map<string, boolean>();

function supportsRuleMatches(rule: CSSSupportsRule): boolean {
	const condition = rule.conditionText;
	let answer = supportsAnswers.get(condition);
	if (answer === undefined) {
		answer = supportsCondition(condition);
		if (supportsAnswers.size >= 512) {
			supportsAnswers.clear();
		}
		supportsAnswers.set(condition, answer);
	}
	return answer;
}

// Evaluates a condition by css-conditional-3's grammar: `not` starts its own
// condition, a joined condition uses only `and` or only `or`, and operands
// and joiners alternate. A condition outside that grammar is false.
function supportsConditionMatches(
	condition: CSSTree.SupportsNode,
	source: string,
): boolean {
	let matches: boolean | null = null;
	let joiner: string | null = null;
	let negate = false;
	let awaited = true;
	for (const part of condition.children?.toArray() ?? []) {
		if (part.type === "Identifier") {
			const word = toASCIILowercase(part.name ?? "");
			if (word === "not") {
				if (matches !== null || negate || !awaited) {
					return false;
				}
				negate = true;
				continue;
			}
			if ((word !== "and" && word !== "or") || awaited) {
				return false;
			}
			if (joiner !== null && joiner !== word) {
				return false;
			}
			joiner = word;
			awaited = true;
			continue;
		}
		if (!awaited || (joiner !== null && matches === null)) {
			return false;
		}
		let operand = supportsOperandMatches(part, source);
		if (negate) {
			operand = !operand;
		}
		matches = matches === null
			? operand
			: joiner === "or" ? matches || operand : matches && operand;
		awaited = false;
	}
	// A negated operand is a whole condition, so nothing can be joined to it.
	if (awaited || matches === null || (negate && joiner !== null)) {
		return false;
	}
	return matches;
}

// Any other kind of condition, such as font-format() or font-tech(), is
// unsupported.
function supportsOperandMatches(
	part: CSSTree.SupportsNode,
	source: string,
): boolean {
	const getSlice = (
		node: CSSTree.SupportsNode | null | undefined,
	): string | null =>
		node?.loc ? source.slice(node.loc.start.offset, node.loc.end.offset) : null;
	if (part.type === "Condition") {
		return supportsConditionMatches(part, source);
	}
	if (part.type === "SupportsDeclaration") {
		const value = getSlice(part.declaration?.value);
		return (
			value !== null &&
			CSSValues.supportsDeclaration(part.declaration?.property ?? "", value)
		);
	}
	// `selector(...)` tests whether a selector parses, so use the cascade's own
	// selector parser.
	if (part.type === "FeatureFunction" && part.feature === "selector") {
		const selector = getSlice(part.value);
		return selector !== null && parseSelectorList(selector)?.internal === false;
	}
	return false;
}

// The one-argument form parses its text as a condition and, if that fails, as
// a condition wrapped in parentheses (css-conditional-3).
function cssSupports(conditionOrProperty: string, value?: string): boolean {
	if (value === undefined) {
		const condition = String(conditionOrProperty).trim();
		return supportsCondition(condition) || supportsCondition(`(${condition})`);
	}
	return CSSValues.supportsDeclaration(conditionOrProperty, value);
}

// Each window gets its own CSS object, because the highlight registry belongs
// to one document. A namespace object's members, including its class string,
// are its own properties, so they are copied rather than inherited.
function createCSSNamespace(document: Document): typeof CSSNamespace {
	const namespace =
		Object.defineProperties({}, Object.getOwnPropertyDescriptors(
			CSSNamespace,
		)) as typeof CSSNamespace;
	Object.defineProperty(namespace, "highlights", {
		value: getHighlightRegistry(document),
		enumerable: true,
	});
	return namespace;
}

const inlineStyles = new WeakMap<Element, CSSStyleDeclaration>();

// Declarations are stored as longhands. Writing a shorthand expands it and
// reading one reconstructs it. An element's block and its `style` attribute
// are kept in sync. A property write serializes through setAttribute, so
// attribute invalidation always runs. An attribute write is reparsed on the
// next read, detected by comparing its text with what this object last
// serialized.
export interface CSSStyleDeclarationSlots {
	// Set on the object getComputedStyle() returns to a page, which reads
	// through to the engine's own computed declaration.
	computedView?: CSSStyleDeclaration;
	element: Element | null;
	parentRule: CSSRule | null;
	// The at-rule whose descriptors this block holds, or empty for a block of
	// CSS properties. Descriptors can only be validated by their at-rule's
	// grammar.
	descriptors: string;
	keyframe: boolean;
	declarations: CSSValues.CSSDeclaration[];
	// Declarations indexed by name. `all` expands to every longhand, and
	// scanning on each lookup would make serializing such a block cubic in its
	// size.
	byName: Record<string, CSSValues.CSSDeclaration> | null;
	// The `style` attribute text this object last serialized or parsed.
	attributeText: string | null;
	// The declaration count and last entry when attributeText was serialized,
	// so a declaration appended after it can be added to the text. The count is
	// -1 if the text was parsed.
	serializedLength: number;
	serializedLast: CSSValues.CSSDeclaration | null;
	// The declarations expanded to longhands for the cascade.
	block: CSSValues.DeclarationBlock | null;
	// How many numeric index properties currently name a declaration.
	indexed: number;
	sync(): void;
}

const EMPTY_DECLARATIONS: CSSValues.DeclarationBlock = Object.freeze({
	declarations: Object.freeze(Object.create(null)),
	important: null,
});

// Drops the rule's style object if the page hasn't read it. One that holds a
// shorthand is kept, since the block has only its longhands.
function getRuleBlock(rule: CSSStyleRule): CSSValues.DeclarationBlock {
	const slots = _(rule);
	const style = slots.style;
	if (style === null) {
		const block = slots.block!;
		return block.names?.length === 0 ? EMPTY_DECLARATIONS : block;
	}
	const block = getDeclarationBlock(style);
	if (
		!slots.styleRead && _(style).declarations.every(({name}) =>
			CSSValues.getLonghands(name) === undefined)
	) {
		slots.block = block;
		slots.style = null;
	}
	return block;
}

function getDeclarationBlock(
	style: CSSStyleDeclaration,
): CSSValues.DeclarationBlock {
	const styleSlots = _(style);
	styleSlots.sync!();
	if (styleSlots.declarations.length === 0) {
		return EMPTY_DECLARATIONS;
	}
	if (styleSlots.block) {
		return styleSlots.block;
	}

	styleSlots.block = CSSValues.createDeclarationBlock(styleSlots.declarations);
	// Inline transitions are detected here because both attribute writes and
	// setProperty go through this function.
	const cascade = styleSlots.element
		? getTreeCascade(styleSlots.element)
		: undefined;
	if (cascade && startsTransitions(styleSlots.block)) {
		cascade.transitionsExist = true;
	}
	return styleSlots.block;
}

// Only a duration or delay can make a transition run, so the property list
// alone doesn't set transitionsExist.
function startsTransitions(block: CSSValues.DeclarationBlock): boolean {
	return Boolean(
		CSSValues.getDeclaredValue(block, "transition-duration") ||
		CSSValues.getDeclaredValue(block, "transition-delay"),
	);
}

// Converts a [LegacyNullToEmptyString] CSSOMString: null becomes empty,
// undefined becomes "undefined", and a value with no string conversion, such
// as a Symbol, throws.
function toNullableString(value: unknown): string {
	return value === null ? "" : `${value as string}`;
}

for (const property of CSS_PROPERTIES) {
	const descriptor: PropertyDescriptor = {
		get(this: CSSStyleDeclaration) {
			return this.getPropertyValue(property);
		},
		set(this: CSSStyleDeclaration, value: unknown) {
			this.setProperty(property, toNullableString(value));
		},
		configurable: true,
		enumerable: true,
	};
	const names = [CSSValues.camelCaseProperty(property)];
	if (property.startsWith("-webkit-")) {
		names.push(CSSValues.camelCaseProperty(property, true));
	}
	if (property !== names[0]) {
		names.push(property);
	}
	if (property === "float") {
		names.push("cssFloat");
	}
	for (const [index, name] of names.entries()) {
		Object.defineProperty(CSSStyleProperties.prototype, name, {
			...descriptor,
			enumerable: index === 0,
		});
	}
}

const pageViews = new WeakMap<Element, Map<string, CSSStyleProperties>>();

// Returns the CSSStyleProperties a page sees for a computed style. The engine
// uses its own subclasses, which must not appear in a page's prototype chain,
// so the page gets a plain object that reads through to the engine's. There
// is one per element and pseudo-element, so repeated calls return the same
// object. A restyle can give the element a new declaration, and the view then
// reads from that.
function getPageView(
	source: CSSStyleDeclaration,
	element: Element,
	pseudoElement: string,
): CSSStyleProperties {
	let views = pageViews.get(element);
	if (views === undefined) {
		views = new Map();
		pageViews.set(element, views);
	}
	let view = views.get(pseudoElement);
	if (view === undefined) {
		view = createIndexedView();
		seal(view, CSSStyleProperties, CSSStyleDeclaration);
		views.set(pseudoElement, view);
	}
	_(view).computedView = source;
	return view;
}

// Returns the array index a property key represents, or -1.
function toArrayIndex(key: string | symbol): number {
	if (typeof key !== "string" || key === "") {
		return -1;
	}
	const code = key.charCodeAt(0);
	if (code < 48 || code > 57) {
		return -1;
	}
	const index = Number(key);
	return String(index) === key && index < 4294967295 ? index : -1;
}

// A computed style has several hundred indices, one per property, and pages
// read the styles of elements they have just made. Defining each index as a
// property took most of a getComputedStyle call, so a proxy handles them as
// Web IDL's legacy platform objects do (§3.9). An index below the length is a
// read-only property whose value is read on demand, and no index can be
// written or defined.
class IndexedViewHandler implements ProxyHandler<CSSStyleProperties> {
	view!: CSSStyleProperties;

	supported(key: string | symbol): number {
		const index = toArrayIndex(key);
		return index !== -1 && index < this.view.length ? index : -1;
	}

	get(
		object: CSSStyleProperties,
		key: string | symbol,
		receiver: unknown,
	): unknown {
		const index = this.supported(key);
		return index === -1
			? Reflect.get(object, key, receiver)
			: this.view.item(index);
	}

	getOwnPropertyDescriptor(
		object: CSSStyleProperties,
		key: string | symbol,
	): PropertyDescriptor | undefined {
		const index = this.supported(key);
		return index === -1
			? Reflect.getOwnPropertyDescriptor(object, key)
			: {
				value: this.view.item(index),
				writable: false,
				enumerable: true,
				configurable: true,
			};
	}

	has(object: CSSStyleProperties, key: string | symbol): boolean {
		return this.supported(key) !== -1 || Reflect.has(object, key);
	}

	set(
		object: CSSStyleProperties,
		key: string | symbol,
		value: unknown,
		receiver: unknown,
	): boolean {
		return toArrayIndex(key) === -1 &&
			Reflect.set(object, key, value, receiver);
	}

	defineProperty(
		object: CSSStyleProperties,
		key: string | symbol,
		descriptor: PropertyDescriptor,
	): boolean {
		return toArrayIndex(key) === -1 &&
			Reflect.defineProperty(object, key, descriptor);
	}

	deleteProperty(object: CSSStyleProperties, key: string | symbol): boolean {
		const index = toArrayIndex(key);
		return index === -1
			? Reflect.deleteProperty(object, key)
			: index >= this.view.length;
	}

	ownKeys(object: CSSStyleProperties): Array<string | symbol> {
		const keys: Array<string | symbol> = [];
		for (let index = 0, end = this.view.length; index < end; index++) {
			keys.push(String(index));
		}
		return [...keys, ...Reflect.ownKeys(object)];
	}

	preventExtensions(): boolean {
		return false;
	}
}

function createIndexedView(): CSSStyleProperties {
	const handler = new IndexedViewHandler();
	// eslint-disable-next-line no-restricted-globals
	handler.view = new Proxy(
		Object.create(CSSStyleProperties.prototype) as CSSStyleProperties,
		handler,
	);
	return handler.view;
}

for (const [atRule, descriptors] of Object.entries(CSS_AT_RULE_DESCRIPTORS)) {
	const name = `CSS${atRule.slice(1).replace(
		/(?:^|-)([a-z])/g,
		(_, letter: string) => letter.toUpperCase(),
	)}Descriptors`;
	const block = class extends CSSStyleDeclaration {};
	Object.defineProperty(block, "name", {value: name, configurable: true});
	Object.defineProperty(block.prototype, Symbol.toStringTag, {
		value: name,
		configurable: true,
	});
	for (const descriptor of descriptors) {
		const attribute = CSSValues.camelCaseProperty(descriptor);
		for (const [index, key] of [attribute, descriptor].entries()) {
			if (index === 1 && key === attribute) {
				continue;
			}
			Object.defineProperty(block.prototype, key, {
				get(this: CSSStyleDeclaration) {
					return this.getPropertyValue(descriptor);
				},
				set(this: CSSStyleDeclaration, value: unknown) {
					this.setProperty(descriptor, toNullableString(value));
				},
				configurable: true,
				enumerable: index === 0,
			});
		}
	}
	DESCRIPTOR_BLOCKS.set(atRule, block);
}

const elementSheets = new WeakMap<Element, CSSStyleSheet>();

const adoptedSheets = new WeakMap<Node, CSSStyleSheet[]>();
// The documents that read each adopted sheet, for themselves or a shadow tree.
const adoptedSheetReaders = new WeakMap<CSSStyleSheet, Set<Document>>();

function getSheet(element: Element): CSSStyleSheet {
	let sheet = elementSheets.get(element);
	if (!sheet) {
		sheet = new CSSStyleSheet({}, element);
		sheetNotifiers.set(sheet, (added) => {
			const cascade = getTreeCascade(element);
			if (!cascade) {
				return;
			}
			// A change to a shadow tree's sheet only syncs its root. A change to a
			// document sheet rebuilds the document cascade.
			const root = getRoot(element);
			if (isShadowRoot(root)) {
				syncShadowRoot(cascade, root);
			} else if (added === undefined || !cascade.ruleAdded(sheet!, added)) {
				cascade.stylesheetEdited();
			}
			requestSheetFrame(cascade);
		});
		elementSheets.set(element, sheet);
	}
	return sheet;
}

// Marks a <style>'s sheet for reparsing. Changing the element's children
// replaces the rules even if the resulting text is the same.
function reparseOwnerText(sheet: CSSStyleSheet): void {
	_(sheet).text = null;
}

// Returns the sheets listed by `styleSheets`. Adopted sheets belong to no
// element and are not included.
function getDeclaredStyleSheets(root: Document | ShadowRoot): CSSStyleSheet[] {
	return Array.from(root.querySelectorAll("style"), getSheet);
}

// Returns the sheets a tree adopts, and has each tell the document when its
// rules change. A sheet can be adopted by many trees. It keeps only their
// documents, so it doesn't hold on to shadow roots the page has dropped.
function getAdoptedSheets(
	tree: Node,
	document: Document,
): readonly CSSStyleSheet[] {
	const sheets = adoptedSheets.get(tree) ?? [];
	for (const sheet of sheets) {
		let readers = adoptedSheetReaders.get(sheet);
		if (readers === undefined) {
			const documents = readers = new Set<Document>();
			adoptedSheetReaders.set(sheet, documents);
			sheetNotifiers.set(sheet, () => {
				for (const reader of documents) {
					adoptedSheetChanged(reader, sheet);
				}
			});
		}
		readers.add(document);
	}
	return sheets;
}

// A `<link>` never resolves to a sheet, because a terminal document has no
// network.
function getDocumentStyleSheets(document: Document): CSSStyleSheet[] {
	return [
		...getDeclaredStyleSheets(document),
		...getAdoptedSheets(document, document),
	];
}

function getShadowStyleSheets(root: ShadowRoot): CSSStyleSheet[] {
	return [
		...getDeclaredStyleSheets(root),
		...getAdoptedSheets(root, getOwnerDocument(root)!),
	];
}

function getTreeCascade(tree: Node): Cascade | undefined {
	const document = getNodeType(tree) === tree.DOCUMENT_NODE
		? (tree as Document)
		: getOwnerDocument(tree);
	return document ? documentCascades.get(document) : undefined;
}

function checkAdoptable(sheet: unknown): CSSStyleSheet {
	if (!(implementsInterface(sheet, CSSStyleSheet))) {
		throw typeError("adoptedStyleSheets takes CSSStyleSheet objects");
	}
	if (!constructedSheets.has(sheet)) {
		throw domException(
			"Can't adopt a stylesheet that was not constructed",
			"NotAllowedError",
			sheet,
		);
	}
	return sheet;
}

// Replaces the sheets a tree adopts. A constructed sheet has no effect until
// it is adopted.
function adopt(target: Node, sheets: unknown): void {
	const adopted = Array.from(sheets as Iterable<unknown>)
		.map((sheet) => checkAdoptable(sheet));
	// Each tree has one array, which is updated in place, so the observable
	// array an author holds is still the same object after the property is
	// reassigned.
	let list = adoptedSheets.get(target);
	if (!list) {
		adoptedSheets.set(target, (list = []));
	}
	list.length = 0;
	for (const [index, sheet] of adopted.entries()) {
		defineIndex(list, index, sheet);
	}
}

// Defines the property instead of assigning it. Assignment looks up the
// prototype chain, so an accessor installed at Array.prototype[1] would run
// with the backing list as its receiver, exposing the list and swallowing the
// write.
function defineIndex(
	list: CSSStyleSheet[],
	index: number | string,
	sheet: unknown,
): boolean {
	return Reflect.defineProperty(list, index, {
		value: sheet,
		writable: true,
		enumerable: true,
		configurable: true,
	});
}

const adoptedProxies = new WeakMap<Node, CSSStyleSheet[]>();

// Returns a proxy over the list the cascade reads, so push, splice and
// indexed writes take effect just as reassigning the property does.
function observableAdopted(
	target: Node,
	list: CSSStyleSheet[],
): CSSStyleSheet[] {
	let proxy = adoptedProxies.get(target);
	if (proxy) {
		return proxy;
	}
	const changed = (): void => {
		syncAdoptedSheets(target);
	};
	// Assignment to arbitrary indices of adoptedStyleSheets must be
	// observed.
	// eslint-disable-next-line no-restricted-globals
	proxy = new Proxy(list, {
		set(array, property, value) {
			if (typeof property === "string" && /^\d+$/.test(property)) {
				checkAdoptable(value);
				const defined = defineIndex(array, property, value);
				if (defined) {
					changed();
				}
				return defined;
			}
			const ok = Reflect.set(array, property, value);
			if (ok) {
				changed();
			}
			return ok;
		},
		deleteProperty(array, property) {
			// Don't notify here. An array method that deletes an index (`pop`,
			// `shift`) writes the new length right after, and the cascade must not
			// read the list in between.
			return Reflect.deleteProperty(array, property);
		},
	});
	adoptedProxies.set(target, proxy);
	return proxy;
}

// User-agent sheets by text, each parsed once. Pages and embedders can't
// reach them, so their rules never change and every TermDOM using that text
// can share them.
const sharedUASheets = new Map<string, CSSStyleSheet>();

function getSharedUASheet(text: string): CSSStyleSheet {
	let sheet = sharedUASheets.get(text);
	if (sheet === undefined) {
		sheet = new CSSStyleSheet();
		sheet.replaceSync(text);
		sharedUASheets.set(text, sheet);
	}
	return sheet;
}

/**
 * A TermDOM's user-agent sheet, shared by its documents and frames. They read
 * the shared parse of its text until the embedder changes its own copy, and
 * that copy from then on.
 */
export interface UserAgentStyles {
	text: string;
	shared: CSSStyleSheet;
	exposed: CSSStyleSheet | null;
	changed: boolean;
	cascades: Set<Cascade>;
}

export function createUserAgentStyles(text = UA_STYLES): UserAgentStyles {
	return {
		text,
		shared: getSharedUASheet(text),
		exposed: null,
		changed: false,
		cascades: new Set(),
	};
}

/**
 * Returns the user-agent sheet given to an embedder. It is constructed, so it
 * accepts no @import, and it has no constructor document, so no tree can
 * adopt it.
 */
export function getUserAgentStyleSheet(styles: UserAgentStyles): CSSStyleSheet {
	if (styles.exposed === null) {
		const sheet = styles.exposed = new CSSStyleSheet();
		constructedSheets.delete(sheet);
		_(sheet).pendingText = styles.text;
		sheetNotifiers.set(sheet, () => {
			styles.changed = true;
			for (const cascade of styles.cascades) {
				cascade.stylesheetEdited();
				requestSheetFrame(cascade);
			}
		});
	}
	return styles.exposed;
}

function getUserAgentSheet(styles: UserAgentStyles): CSSStyleSheet {
	return styles.changed ? styles.exposed! : styles.shared;
}

// Whether the cascade uses TermDOM's own user-agent sheet. That sheet makes
// list items only of elements that the marker gates check by tag. Rules in
// any other sheet are gated like a page's.
function hasOwnUASheet(cascade: Cascade): boolean {
	return getUserAgentSheet(cascade.userAgentStyles) ===
		getSharedUASheet(UA_STYLES);
}

let readingOtherUASheet = false;

// What used-value measurement reads. A pseudo-element is measured through a
// view whose element is its own node, so elements and pseudo-elements share
// the same arithmetic.
interface MeasuredSlots {
	element: Element;
	cascade: Cascade | null;
	computedValue(property: string): string;
}

interface MeasuredDeclaration {
	readonly [internals]: MeasuredSlots;
	getPropertyValue(property: string): string;
}

/**
 * Returns the COMPUTED value, before any box exists. getComputedStyle returns
 * resolved values instead (see getResolvedStyle). This must never need
 * layout: a used value here would feed layout its own output, and this is
 * called thousands of times a frame. For a pseudo-element name, it returns
 * only what is declared, and empty means no rule matched. For a
 * pseudo-element's NODE, it fills in initial values, so its box always has a
 * `display`.
 */
export function getComputedValue(
	element: Element,
	property: string,
	pseudoElement = "",
): string {
	if (import.meta.litest) {
		checkSharedRead(element, property, pseudoElement);
	}
	return readComputedValue(element, property, pseudoElement);
}

// The style an element holds, if it can be read as it is: nothing is waiting
// to be matched again and no transition is running. Null otherwise, and for a
// pseudo-element. Layout reads several hundred thousand values this way.
function getReadyStyle(element: Element): ComputedStyleSlots | null {
	const {computedStyle: style, document, pseudoHost} = _(element as DOMElement);
	if (style === null || pseudoHost !== null) {
		return null;
	}
	const {cascade} = style;
	return cascade !== null &&
			style.era === cascade.era &&
			cascade.unsettled.size === 0 &&
			cascade.activeTransitions.size === 0 &&
			cascade.document === (document as unknown)
		? style
		: null;
}

function readComputedValue(
	element: Element,
	property: string,
	pseudoElement: string,
): string {
	const ready = pseudoElement === "" ? getReadyStyle(element) : null;
	if (ready !== null) {
		return readBaseValue(ready, property);
	}
	// A pseudo-element node matches no selectors. Its style is its host's
	// declaration for that pseudo-element.
	const host = getPseudoHost(element);
	if (host !== null) {
		const name = getPseudoName(element) as string;
		const cascade = getTreeCascade(host);
		return cascade
			? getPseudoDeclaration(cascade, host, name).nodeValue(property)
			: getComputedValue(host, property, name);
	}
	const document = getOwnerDocument(element);
	if (!document) {
		return "";
	}
	const cascade = documentCascades.get(document);
	if (!cascade) {
		return "";
	}
	if (pseudoElement) {
		return _(
			getPseudoDeclaration(cascade, element, pseudoElement),
		).computedValue(property);
	}
	return computedSlotsFor(cascade, element).computedValue(property);
}

export const OUT_OF_FLOW = 1;
export const FLOATING = 2;
const FLAG_PROPERTIES = {[OUT_OF_FLOW]: "position", [FLOATING]: "float"};

/**
 * Whether an element's position takes it out of flow, or its float is not
 * none. Layout asks both many times for each element.
 */
export function getBoxFlag(
	element: Element,
	flag: typeof OUT_OF_FLOW | typeof FLOATING,
): boolean {
	return (toBoxFlag(getComputedValue(element, FLAG_PROPERTIES[flag])) &
		flag) !==
		0;
}

function toBoxFlag(value: string): number {
	switch (value) {
		case "absolute":
		case "fixed":
			return OUT_OF_FLOW;
		case "left":
		case "right":
		case "inline-start":
		case "inline-end":
			return FLOATING;
		default:
			return 0;
	}
}

// Displays that can't be contained or transformed because they generate no
// box or a plain inline one. Containment also skips ruby parts and table
// parts other than cells (css-contain-2 §3.2, css-transforms-1's
// transformable element).
const BOXLESS_DISPLAYS = new Set([
	"none",
	"contents",
	"inline",
	"table-column",
	"table-column-group",
]);
const UNCONTAINED_DISPLAYS = new Set([
	"table-row",
	"table-row-group",
	"table-header-group",
	"table-footer-group",
	"ruby-base",
	"ruby-text",
	"ruby-base-container",
	"ruby-text-container",
]);
const PAINT_CONTAINMENT = new Set(["paint", "content", "strict"]);
const FIXED_CONTAINING_PROPERTIES = [
	"transform",
	"translate",
	"rotate",
	"scale",
	"perspective",
	"filter",
	"backdrop-filter",
];
// A will-change naming one of these properties makes the box a containing
// block immediately, because some value of the property would.
const FIXED_CONTAINING_WILL_CHANGE = new Set([
	...FIXED_CONTAINING_PROPERTIES,
	"contain",
]);

// What makes a box contain its fixed descendants. Every ancestor of a fixed
// box is asked, each time its position is read.
interface Containment {
	// By layout or paint containment, which some displays don't have.
	contain: boolean;
	paint: boolean;
	// By a transform, a perspective, a filter or a will-change.
	effect: boolean;
}

const CONTAINMENT: StyleGroup<Containment> = {
	name: "containment",
	read: (element) => {
		const keywords = CSSValues.splitComponents(
			getComputedValue(element, "contain"),
		);
		const paint = keywords.some((keyword) => PAINT_CONTAINMENT.has(keyword));
		return {
			contain: paint || keywords.includes("layout"),
			paint,
			effect:
				FIXED_CONTAINING_PROPERTIES.some((property) => {
					const value = getComputedValue(element, property);
					return value !== "" && value !== "none";
				}) ||
				CSSValues.splitCommaList(getComputedValue(element, "will-change"))
					.some((name) =>
						FIXED_CONTAINING_WILL_CHANGE.has(toASCIILowercase(name))),
		};
	},
};

// Whether the element's box is one that containment applies to.
function isContainable(element: Element): boolean {
	const display = getComputedValue(element, "display");
	return !BOXLESS_DISPLAYS.has(display) && !UNCONTAINED_DISPLAYS.has(display);
}

export function hasLayoutOrPaintContainment(element: Element): boolean {
	return getStyleGroup(element, CONTAINMENT).contain && isContainable(element);
}

// An unset longhand takes the shorthand's value.
function getOwnOverflow(element: Element, axis: "x" | "y"): string {
	return (
		getComputedValue(element, axis === "x" ? "overflow-x" : "overflow-y") ||
		getComputedValue(element, "overflow")
	);
}

function hasVisibleOverflow(element: Element): boolean {
	return (
		getOwnOverflow(element, "x") === "visible" &&
		getOwnOverflow(element, "y") === "visible"
	);
}

// Returns the element whose overflow applies to the viewport: the root, or
// the body when the root's is visible on both axes. That element's own used
// overflow is then visible (css-overflow-3 §3.3).
function getViewportOverflowElement(document: Document): Element | null {
	const root = document.documentElement as Element | null;
	if (root === null) {
		return null;
	}
	if (!hasVisibleOverflow(root)) {
		return root;
	}
	const body = document.body as Element | null;
	return body !== null && !hasVisibleOverflow(body) ? body : null;
}

export function getViewportOverflow(
	document: Document,
	axis: "x" | "y",
): string {
	const element = getViewportOverflowElement(document);
	return element === null ? "visible" : getOwnOverflow(element, axis);
}

// Whether this is the root or one of its children. Their used overflow
// depends on the root's and body's styles as well as their own.
function mayGiveViewportOverflow(element: Element): boolean {
	const parent = getParentNode(element as DOMElement);
	return parent !== null &&
		(isDocumentElement(element) || isDocumentElement(parent));
}

function givesViewportOverflow(element: Element): boolean {
	return (
		mayGiveViewportOverflow(element) &&
		getViewportOverflowElement(getOwnerDocument(element)!) === element
	);
}

// Paint containment clips like `overflow: clip` on each axis where overflow
// is visible (css-contain-2 §3.4). Overflow doesn't apply to an inline box
// (css-overflow-3 §3.1), only to a replaced one.
export function getUsedOverflow(element: Element, axis: "x" | "y"): string {
	const own = getOwnOverflow(element, axis);
	const overflow =
		own === "visible" &&
		getStyleGroup(element, CONTAINMENT).paint &&
		isContainable(element)
			? "clip"
			: own;
	return overflow === "visible" ||
		givesViewportOverflow(element) ||
		(getComputedValue(element, "display") === "inline" &&
			!isReplacedElement(element))
		? "visible"
		: overflow;
}

// Whether a box is the containing block for all positioned descendants,
// including fixed ones, even if it isn't positioned itself. Layout or paint
// containment, a transform, a perspective, a filter, or a will-change naming
// one of them does this (css-contain-2 §3.2 and §3.4, css-transforms-1,
// filter-effects-1, css-will-change-1).
export function establishesFixedContainingBlock(element: Element): boolean {
	const {contain, effect} = getStyleGroup(element, CONTAINMENT);
	if (!contain && !effect) {
		return false;
	}
	const display = getComputedValue(element, "display");
	return !BOXLESS_DISPLAYS.has(display) &&
		(effect || !UNCONTAINED_DISPLAYS.has(display));
}

// Returns the flat-tree ancestor that contains a fixed box, or null for the
// viewport. Top layer elements are always contained by the viewport
// (css-position-4).
export function getFixedContainingBlock(element: Element): Element | null {
	if (getTopLayer(element.ownerDocument).has(element as DOMElement)) {
		return null;
	}
	for (
		let ancestor = flatParentElement(element);
		ancestor;
		ancestor = flatParentElement(ancestor)
	) {
		if (establishesFixedContainingBlock(ancestor)) {
			return ancestor;
		}
	}
	return null;
}

// Creates the error thrown when a computed style is written. It uses the
// document's own DOMException, because authors don't catch one from another
// global.
function readOnlyDeclaration(element?: Element): DOMException {
	const document = element ? element.ownerDocument : null;
	const view = document ? document.defaultView : null;
	const Exception =
		(view as unknown as {DOMException?: typeof DOMException} | null)
			?.DOMException ?? DOMException;
	return new Exception(
		"A computed style declaration is read-only",
		"NoModificationAllowedError",
	);
}

// These resolve to the USED track sizes instead of the author's sizing
// functions (css-grid-2 §7.2).
const USED_TRACK_PROPERTIES = new Set([
	"grid-template-columns",
	"grid-template-rows",
]);

// `auto` here is an automatic minimum that only some boxes have.
const MIN_SIZE_PROPERTIES = new Set(["min-width", "min-height"]);

// `auto` on these means the element's own color, and CSSOM's resolved value
// is that color.
const AUTO_COLOR_PROPERTIES = new Set(["caret-color", "outline-color"]);

// The properties whose resolved value is the used value, per CSSOM. All
// others resolve to the computed value.
const USED_VALUE_PROPERTIES = new Set([
	"border-bottom-width",
	"border-left-width",
	"border-right-width",
	"border-top-width",
	"bottom",
	"height",
	"left",
	"margin-bottom",
	"margin-left",
	"margin-right",
	"margin-top",
	"padding-bottom",
	"padding-left",
	"padding-right",
	"padding-top",
	"right",
	"top",
	"width",
]);

// Style sharing. An element's computed values depend only on its matched
// rules, its tag, the few attributes that resolution reads directly, and the
// values its flat-tree parent passes down. Elements that match in all of
// these share one table of resolved values, filled in as any of them is read.
// Other attributes affect style only through selectors or presentational
// hints, which are already among the rules, so two comments that differ only
// in their ids and links still share. The children's tables are keyed by the
// values the parent passes down, and are freed with them. The page-facing
// declaration stays per element, because its used values read the element's
// own boxes.
//
// The attributes resolution reads directly: the inline style, a text input's
// type and size, a list item's value, and the element's direction and
// language.
const KEYED_ATTRIBUTES = ["style", "type", "size", "value", "dir", "lang"];
let nextRuleId = 0;
const childTables = new WeakMap<object, Map<string, ResolvedValues>>();

// Counters depend on document order, so a block that sets them, or calls
// counter() or counters() in its content, gives each element its own values.
function usesCounters(block: CSSValues.DeclarationBlock): boolean {
	return setsCounter(CSSValues.getDeclaredValue(block, "counter-reset")) ||
		setsCounter(CSSValues.getDeclaredValue(block, "counter-increment")) ||
		setsCounter(CSSValues.getDeclaredValue(block, "counter-set")) ||
		readsCounters(CSSValues.getDeclaredValue(block, "content") ?? "");
}

// An `all: revert` gives the counter properties its keyword too, which names no
// counter.
const COUNTERLESS = new Set(["", "initial", "revert", "revert-layer", "unset"]);

function setsCounter(value: string | undefined): boolean {
	return value !== undefined && !COUNTERLESS.has(value);
}

function readsCounters(content: string): boolean {
	for (const node of CSSValues.getCSSValueChildren(content) ?? []) {
		if (node.type === "Function" && /^counters?$/i.test(node.name!)) {
			return true;
		}
	}
	return false;
}

// One rule per set of hints, so elements with the same attributes can share
// computed values.
const hintRules = new Map<string, CascadedRule>();

function getHintRule(element: Element): CascadedRule | null {
	const hints = getPresentationalHints(element);
	if (hints === null) {
		return null;
	}
	const key = JSON.stringify(hints);
	let rule = hintRules.get(key);
	if (rule === undefined) {
		rule = {
			block: {declarations: hints, important: null},
			origin: "author",
			layerRank: -1,
			reach: null,
			id: 0,
		};
		if (hintRules.size > 1024) {
			hintRules.clear();
		}
		hintRules.set(key, rule);
	}
	return rule;
}

function getRuleId(rule: CascadedRule): number {
	if (rule.id === 0) {
		rule.id = usesCounters(rule.block) ? -1 : ++nextRuleId;
	}
	return rule.id;
}

// Elements whose values depend on more than those inputs don't share: the
// fullscreen element, a select (sized by its options), a list (gutter sized
// by its markers, marker type set by its depth), a dir=auto element
// (direction set by its text), and MathML, which reads its ancestors.
const UNSHARED_ELEMENTS = new Set(["select", "ul", "ol"]);

const OWN_LONGHANDS = new Set(["display", "flex-basis"]);
const TABLE_DISPLAYS = new Set(["table", "inline-table"]);

// A shorthand is stored per element if any longhand it covers is, as with
// `flex` and `all`.
const OWN_PROPERTIES = new Set([
	...OWN_LONGHANDS,
	...Object.keys(CSS_SHORTHANDS).filter((shorthand) =>
		CSSValues.getLonghands(shorthand)?.some((longhand) =>
			OWN_LONGHANDS.has(longhand))),
]);

function isOwnProperty(property: string): boolean {
	return OWN_PROPERTIES.has(property);
}

// Each supported property's index in a table of resolved values. Indexes are
// assigned in the order the engine first reads the properties, so the most
// read ones come first and the bits below stay few. Properties stored per
// element come before those, since a per-element table holds only them.
const propertyPlaces = new Map<string, number>();
const placedProperties: string[] = [];
// The first value read of each placed property. It is nearly always the
// initial one, and nine in ten later reads find the same.
const commonValues: Array<string | undefined> = [];
// Enough zeros for a bit per placed property.
const NO_BITS: number[] = [];

function getPropertyPlace(property: string): number {
	let place = propertyPlaces.get(property);
	if (place === undefined) {
		if (property.startsWith("--") || !CSSValues.isSupportedProperty(property)) {
			return -1;
		}
		place = placedProperties.length;
		placedProperties.push(property);
		commonValues.push(undefined);
		if ((place & 31) === 0) {
			NO_BITS.push(0);
		}
		propertyPlaces.set(property, place);
	}
	return place;
}

for (const property of OWN_PROPERTIES) {
	getPropertyPlace(property);
}

// Indexes below this belong to the properties stored per element.
const OWN_PLACES =
	placedProperties.length === OWN_PROPERTIES.size &&
		placedProperties.every((property) => OWN_PROPERTIES.has(property))
		? OWN_PROPERTIES.size
		: -1;

/**
 * Resolved values by property. A supported property with its common value
 * takes one bit, and one with another value an entry in a short list. Custom
 * properties are stored by name. The style groups read from these values are
 * stored here too, as alternating group and value.
 */
class ResolvedValues {
	declare readonly common: number[];
	// Alternating place and value.
	declare others: Array<number | string> | null;
	// An element's custom properties, over its parent's as a prototype. One it
	// declares is undefined until it is read.
	declare custom: Record<string, string | undefined> | null;
	// Whether no other values read `custom`.
	declare detached: boolean;
	declare size: number;
	declare groups: object[] | null;
	// For shared values, what they are filed under. `key` is the element's
	// name, rules and keyed attributes. `under` is what its parent passes down,
	// or the parent's own values for an element that reads more of its parent.
	declare key: string | null;
	declare under: PassedToken | ResolvedValues | null;
	// What an element with these values passes down. Null until it is asked for.
	declare passed: PassedToken | null;
	// The properties that don't inherit but that a child has used `inherit` for.
	declare taken: Set<string> | null;

	constructor() {
		this.common = NO_BITS.slice();
		this.others = null;
		this.custom = null;
		this.passed = null;
		this.taken = null;
		this.size = 0;
		this.groups = null;
		this.key = null;
		this.under = null;
	}

	getGroup<T extends object>(
		group: StyleGroup<T> | PseudoStyleGroup<T>,
	): T | undefined {
		const groups = this.groups;
		if (groups !== null) {
			for (let index = 0; index < groups.length; index += 2) {
				if (groups[index] === group) {
					return groups[index + 1] as T;
				}
			}
		}
		return undefined;
	}

	setGroup(group: object, value: object): void {
		(this.groups ??= []).push(group, value);
	}

	get(property: string): string | undefined {
		const place = propertyPlaces.get(property);
		return place === undefined
			? this.custom?.[property]
			: this.getPlaced(place);
	}

	getPlaced(place: number): string | undefined {
		if ((this.common[place >> 5] & (1 << (place & 31))) !== 0) {
			return commonValues[place];
		}
		const others = this.others;
		if (others !== null) {
			for (let index = 0; index < others.length; index += 2) {
				if (others[index] === place) {
					return others[index + 1] as string;
				}
			}
		}
		return undefined;
	}

	set(property: string, value: string): void {
		const place = getPropertyPlace(property);
		if (place === -1) {
			this.custom ??= Object.create(null) as Record<string, string>;
			if (this.custom[property] === undefined) {
				this.size++;
			}
			this.custom[property] = value;
		} else {
			if (this.getPlaced(place) !== undefined) {
				return;
			}
			this.size++;
			if (value === (commonValues[place] ??= value)) {
				while (this.common.length <= place >> 5) {
					this.common.push(0);
				}
				this.common[place >> 5] |= 1 << (place & 31);
			} else {
				(this.others ??= []).push(place, value);
			}
		}
	}

	// Gives these values a map of their own for custom properties, over the
	// one they share with the parent.
	detachCustom(): void {
		if (!this.detached) {
			this.custom = Object.create(this.custom) as Record<string, string>;
			this.detached = true;
		}
	}

	*keys(): IterableIterator<string> {
		for (let place = 0; place < placedProperties.length; place++) {
			if (this.getPlaced(place) !== undefined) {
				yield placedProperties[place];
			}
		}
		for (const name in this.custom) {
			if (this.custom[name] !== undefined) {
				yield name;
			}
		}
	}
}

defineDefaults(ResolvedValues, {detached: false});

/**
 * The values in OWN_LONGHANDS, which a style keeps for its one element. The
 * shorthands that cover them are rarely read, so they are resolved on each
 * read.
 */
interface OwnValues {
	display: string | null;
	flexBasis: string | null;
}

function getOwnValue(values: OwnValues, property: string): string | undefined {
	return (
		property === "display"
			? values.display
			: property === "flex-basis" ? values.flexBasis : null
	) ?? undefined;
}

function setOwnValue(
	values: OwnValues,
	property: string,
	value: string | null,
): void {
	if (property === "display") {
		values.display = value;
	} else if (property === "flex-basis" && values.flexBasis !== value) {
		values.flexBasis = value;
	}
}

// The values an element passes down: its parent's, overridden by the
// inherited properties its own rules and inline style declare. Elements that
// pass down the same values get the same token, so their children can share
// even if the elements differ in other ways, such as width or background.
// Null for an element in a transition.

interface PassedToken {
	readonly id: number;
	// The inherited values the element's own declarations set on top of `base`,
	// or null if it passes down more than those.
	readonly signature: string | null;
	readonly base: PassedToken | null;
}

let nextPassedId = 0;

// The token the root's values are filed under.
const ROOT_TOKEN: PassedToken = {id: 0, signature: null, base: null};

// Whether two tokens have the same values. Tokens made before and after the
// token table is cleared are different objects, so identity isn't enough.
function isSameToken(a: PassedToken, b: PassedToken): boolean {
	for (;;) {
		// The root of a shadow tree that declares nothing passes down exactly
		// what it inherits, as does a slot.
		while (a.signature === "" && a.base !== null) {
			a = a.base;
		}
		while (b.signature === "" && b.base !== null) {
			b = b.base;
		}
		if (a === b) {
			return true;
		}
		if (
			a.signature === null ||
			a.signature !== b.signature ||
			a.base === null ||
			b.base === null
		) {
			return false;
		}
		a = a.base;
		b = b.base;
	}
}

// Whether two shared tables hold the same values: they are the same table, or
// have the same key under equivalent tokens.
function holdSameValues(a: ResolvedValues, b: ResolvedValues): boolean {
	if (a === b) {
		return true;
	}
	if (
		a.key === null || a.key !== b.key || a.under === null || b.under === null
	) {
		return false;
	}
	return a.under === b.under ||
		(!(a.under instanceof ResolvedValues) &&
			!(b.under instanceof ResolvedValues) &&
			isSameToken(a.under, b.under));
}

// Returns the rules of the tree the element is at the top of, or null. What the
// tree's elements share is kept with them, so that it is freed with the last
// tree that holds the same sheets. The host's values outlive its tree.
function getRulesOfTreeTop(
	cascade: Cascade,
	element: Element | null,
): RootRules | null {
	const parent = element?.parentNode ?? null;
	return parent !== null && isShadowRoot(parent)
		? (cascade.trees.get(parent)?.kept ?? null)
		: null;
}

function getPassedValues(
	cascade: Cascade,
	element: Element,
	values: ResolvedValues,
): PassedToken | null {
	if (values.passed !== null) {
		return values.passed;
	}
	const parent = flatParentElement(element);
	let base: PassedToken | null = null;
	if (parent !== null) {
		const parentValues = getResolvedValues(cascade, parent);
		base = parentValues && getPassedValues(cascade, parent, parentValues);
		if (base === null) {
			return null;
		}
	}
	const slots = computedSlotsFor(cascade, element);
	let token: PassedToken | undefined;
	if (!canPassToken(element)) {
		token = {id: ++nextPassedId, signature: null, base};
	} else {
		const names = getDeclaredInheritedNames(slots);
		let written = "";
		for (const name of names) {
			written += `\0${name}=${slots.baseValue(name)}`;
		}
		const declared = copyString(written);
		const kept = getRulesOfTreeTop(cascade, element);
		let tokens = cascade.passedTokens;
		let signature = (base === null ? "" : `${base.id}`) + declared;
		if (kept !== null && base !== null) {
			kept.tokens ??= new WeakMap();
			tokens = kept.tokens.get(base) ?? new Map<string, PassedToken>();
			kept.tokens.set(base, tokens);
			signature = declared;
		} else if (names.length === 0 && base !== null) {
			return (values.passed = base);
		}
		token = tokens.get(signature);
		if (token === undefined) {
			token = {id: ++nextPassedId, signature: declared, base};
			if (tokens.size > 4096) {
				tokens.clear();
			}
			tokens.set(signature, token);
		}
	}
	values.passed = token;
	return token;
}

function getDeclaredInheritedNames(
	slots: Slots<ComputedStyleDeclaration>,
): string[] {
	const names = new Set<string>();
	const rules = slots.cssRules;
	for (let index = 0; index <= rules.length; index++) {
		const {declarations} = index < rules.length
			? rules[index].block
			: getInlineDeclarations(slots);
		for (const name in declarations) {
			if (CSSValues.isInheritedProperty(name)) {
				names.add(name);
			}
		}
	}
	// A table resets a legacy alignment that it would otherwise pass down.
	if (TABLE_DISPLAYS.has(getDeclaredDisplay(slots.element))) {
		names.add("text-align");
	}
	if (UNSHARED_ELEMENTS.has(getLocalName(slots.element))) {
		names.add("list-style-type");
	}
	if (getAttributeValue(slots.element, "dir") === "auto") {
		names.add("direction");
	}
	return [...names].sort();
}

// Whether a rule or the inline style sets a non-inherited property to
// `inherit`, which reads the parent's value for it.
const resetInheritors = new WeakMap<object, boolean>();

function inheritsReset(
	rules: readonly CascadedRule[],
	inline: CSSValues.DeclarationBlock,
): boolean {
	for (let index = 0; index < rules.length; index++) {
		if (blockInheritsReset(rules[index].block)) {
			return true;
		}
	}
	return blockInheritsReset(inline);
}

// Whether a declared value is `inherit`, or can come to it through a fallback.
function usesInherit(value: string): boolean {
	return value === "inherit" ||
		(CSSValues.holdsVariables(value) && CSSValues.mentions(value, "inherit"));
}

function blockInheritsReset(
	block: {readonly declarations: Readonly<Record<string, string>>},
): boolean {
	let inherits = resetInheritors.get(block);
	if (inherits === undefined) {
		inherits = Object.entries(block.declarations).some(([name, value]) =>
			usesInherit(value) && !CSSValues.isInheritedProperty(name));
		resetInheritors.set(block, inherits);
	}
	return inherits;
}

// The resolved values of a dropped style. Use readDroppedValue, which checks
// the element's own values before the shared ones. The tables are referenced
// rather than copied, because a style is dropped on every restyle but only
// read here when a transition is declared.
interface DroppedValues {
	// The pseudo-element the style was for, or "".
	pseudo: string;
	display: string | null;
	flexBasis: string | null;
	resolved: ResolvedValues;
}

function readDroppedValue(
	dropped: DroppedValues,
	property: string,
): string | undefined {
	return getOwnValue(dropped, property) ?? dropped.resolved.get(property);
}

function getAllResolved(slots: Slots<ComputedStyleDeclaration>): Set<string> {
	const names = new Set(slots.resolved.keys());
	for (const property of OWN_LONGHANDS) {
		if (getOwnValue(slots, property) !== undefined) {
			names.add(property);
		}
	}
	return names;
}

function isShareable(element: Element): boolean {
	return !UNSHARED_ELEMENTS.has(getLocalName(element)) &&
		getAttributeValue(element, "dir") !== "auto" &&
		canPassToken(element);
}

// Whether what the element passes down can be named by its values: those its
// rules declare, a list's marker type and the direction of its text.
function canPassToken(element: Element): boolean {
	return (
		getNamespace(element) !== MATHML_NAMESPACE &&
		getFullscreenElement(getOwnerDocument(element)!) !== element &&
		getPseudoHost(element) === null
	);
}

// Returns the element's current resolved values, or null while it is in a
// transition, when its values can't be shared.
function getResolvedValues(
	cascade: Cascade,
	element: Element,
): ResolvedValues | null {
	// Building the style can start a transition, so check for one afterwards.
	// This keeps children's values from being filed under a parent in
	// transition.
	const values = computedSlotsFor(cascade, element).resolved;
	return cascade.getStyleKey(element) === null ? null : values;
}

// Returns the custom properties the rules and the inline style declare, each
// undefined, or null if there are none.
function getDeclaredCustom(
	rules: readonly CascadedRule[],
	inline: CSSValues.DeclarationBlock,
): Record<string, undefined> | null {
	let declared: Record<string, undefined> | null = null;
	const add = (block: CSSValues.DeclarationBlock): void => {
		for (const name in block.declarations) {
			if (name.startsWith("--")) {
				(declared ??= Object.create(null) as Record<string, undefined>)[name] =
					undefined;
			}
		}
	};
	for (const rule of rules) {
		add(rule.block);
	}
	add(inline);
	return declared;
}

function getSharedResolved(
	cascade: Cascade,
	element: Element,
	rules: readonly CascadedRule[],
): ResolvedValues {
	if (!isShareable(element)) {
		return new ResolvedValues();
	}
	const ids = getRulesKey(rules);
	if (ids === null) {
		return new ResolvedValues();
	}
	const namespace = getNamespace(element);
	let key = getLocalName(element) + ids;
	if (namespace !== HTML_NAMESPACE) {
		key += `\0${namespace}`;
	}
	for (let index = 0; index < KEYED_ATTRIBUTES.length; index++) {
		const name = KEYED_ATTRIBUTES[index];
		const value = getAttributeValue(element, name);
		if (value !== null) {
			key += `\0${name}=${value}`;
		}
	}
	return findSharedResolved(
		cascade,
		element,
		flatParentElement(element),
		key,
		rules,
		readInlineBlock(element),
	);
}

// The pseudo-elements of two elements share values if they match the same
// rules and their elements pass down the same values.
function getSharedPseudoResolved(
	slots: Slots<PseudoStyleDeclaration>,
): ResolvedValues {
	const ids = getRulesKey(slots.cssRules);
	return ids === null
		? new ResolvedValues()
		: findSharedResolved(
			slots.cascade,
			null,
			slots.element,
			slots.pseudoElement + ids,
			slots.cssRules,
			EMPTY_DECLARATIONS,
		);
}

// Returns null if an element that matches the rules can't share its values.
function getRulesKey(rules: readonly CascadedRule[]): string | null {
	let key = "";
	// An index loop, because a frozen array's iterator deoptimizes each time a
	// loop over it ends.
	for (let index = 0; index < rules.length; index++) {
		const id = getRuleId(rules[index]);
		if (id === -1) {
			return null;
		}
		key += `,${id}`;
	}
	return key;
}

// Finds or makes the values filed under what `parent` passes down. `element`
// is null for a pseudo-element.
function findSharedResolved(
	cascade: Cascade,
	element: Element | null,
	parent: Element | null,
	key: string,
	rules: readonly CascadedRule[],
	inline: CSSValues.DeclarationBlock,
): ResolvedValues {
	let table: Map<string, ResolvedValues>;
	let under: PassedToken | ResolvedValues = ROOT_TOKEN;
	if (parent === null) {
		table = cascade.sharedRoot;
		if (table.size > 256) {
			table.clear();
		}
	} else {
		const parentValues = getResolvedValues(cascade, parent);
		if (parentValues === null) {
			return new ResolvedValues();
		}
		// An element that inherits a normally non-inherited property reads more
		// of its parent than the parent passes down, so its table is filed under
		// the parent's own values.
		const passed = inheritsReset(rules, inline)
			? parentValues
			: getPassedValues(cascade, parent, parentValues);
		if (passed === null) {
			return new ResolvedValues();
		}
		under = passed;
		if (import.meta.litest) {
			// The values passed down change over time, and the table would outlive
			// them.
			if (isTransitioning(cascade, parent)) {
				throw createInvariantError(
					"A style was shared under a parent in transition",
				);
			}
		}
		const kept = getRulesOfTreeTop(cascade, element);
		const tables = kept === null
			? childTables
			: (kept.tables ??= new WeakMap());
		table = tables.get(passed) ?? new Map();
		tables.set(passed, table);
		// Capped like the root's table, because each child with its own inline
		// style adds an entry.
		if (table.size > 256) {
			table.clear();
		}
	}
	let shared = table.get(key);
	if (shared === undefined) {
		shared = new ResolvedValues();
		shared.key = key;
		shared.under = under;
		const above = parent === null ? null : getResolvedValues(cascade, parent);
		if (above !== null) {
			shared.custom = above.custom ??= Object.create(null) as Record<
				string,
				string
			>;
			const declared = getDeclaredCustom(rules, inline);
			if (declared !== null) {
				shared.custom = Object.assign(Object.create(shared.custom), declared);
			}
		}
		table.set(key, shared);
	}
	return shared;
}

// A computed declaration is live. The one an author holds stays valid across
// class changes and sheet replacements, because it re-resolves when stale.
interface ComputedStyleDeclarationSlots extends CSSStyleDeclarationSlots {
	element: Element;
	cssRules: CascadedRule[];
	cascade: Cascade | null;
	// The cascade's revision when the style was made. The style reflects every
	// write up to that revision and none after.
	madeAt: number;
	// See Cascade.era.
	era: number;
	inlineBlock: CSSValues.DeclarationBlock | null;
	// Computed strings, memoized once per property per resolution, including ""
	// results. Without this, every read of an inherited property would walk the
	// whole ancestor chain, thousands of times per keystroke. The table is
	// replaced when the declaration is re-resolved, so entries are never
	// invalidated individually.
	resolved: ResolvedValues;
	// Values that read more of the parent than it passes down, memoized for
	// this element alone so the shared values depend only on inherited ones.
	// They are display, which is blockified inside a flex or grid container,
	// and flex-basis, whose lengths follow the container's axis.
	display: string | null;
	flexBasis: string | null;
	// The display before a flex or grid container, float or position makes it
	// a block.
	declaredDisplay: string | null;
	custom: string[] | null;
	// Always "": the style is the element's own.
	pseudoElement: string;
	usedValue(property: string): string;
	baseValue(property: string): string;
	syncResolved(): void;
	computedValue(property: string): string;
}

export type ComputedStyleSlots = Slots<ComputedStyleDeclaration>;

// Eras are never reused, so one cascade's can't be taken for another's.
let lastEra = 0;

// Whether a declaration was resolved in its cascade's current era. One without
// a cascade never goes stale.
function isCurrent(
	slots: {readonly cascade: Cascade | null; readonly era: number},
): boolean {
	return slots.cascade === null || slots.era === slots.cascade.era;
}

// A placeholder for a cascade declaration's values until its shared values
// are found. Never read or written.
const UNRESOLVED = new ResolvedValues();

// How many substitutions have been cut off at MAX_SUBSTITUTION_DEPTH. A value
// resolved while this changed must not be memoized, because its own chain may
// be short enough when read directly.
let substitutionCuts = 0;

// An element to match again before its style is next read. `since` is the
// revision of the change that marked it. A style made at or after that
// revision can't be used to tell whether descendants need restyling. `under`
// is set when a rule that may now match differently affects descendants.
// `stale` is set when the style must be dropped even if its rules turn out
// the same, and `notified` when layout has been told of that. `notifyLayout`
// and `boxes` are passed to restyleInherited.
interface UnsettledStyle {
	since: number;
	under: boolean;
	stale: boolean;
	notified: boolean;
	notifyLayout: boolean;
	boxes: boolean;
}

// What getComputedStyle returns for a property, of an element or of a
// pseudo-element.
function readAuthorValue(
	declaration: StyleDeclaration,
	property: string,
): string {
	// A legacy alias reads the property it maps to.
	property = CSSValues.normalizePropertyName(property);
	if (!CSSValues.isSupportedProperty(property)) {
		return "";
	}
	// An author's read must describe the current DOM, so it flushes. The
	// engine reads through getComputedValue, which doesn't flush, because
	// layout resolves styles and a flush would re-enter it.
	const slots: Slots<StyleDeclaration> = _(declaration);
	const live = getLiveStyle(slots);
	if (live !== null) {
		return live.getPropertyValue(property);
	}
	const {cascade, element} = slots;
	const ofElement = slots.pseudoElement === "";
	const read = (name: string): string =>
		declaration instanceof PseudoStyleDeclaration
			? declaration.nodeValue(name)
			: slots.computedValue(name);
	// A flow-relative longhand resolves as the physical longhand it maps to.
	property = toPhysicalProperty(slots, property);
	if (cascade && USED_VALUE_PROPERTIES.has(property)) {
		return slots.usedValue(property, read(property));
	}
	if (cascade && MIN_SIZE_PROPERTIES.has(property)) {
		return getResolvedMinSize(slots, read(property));
	}
	if (cascade && ofElement && USED_TRACK_PROPERTIES.has(property)) {
		const tracks = usedGridTracks(
			cascade,
			element,
			property === "grid-template-rows",
		);
		if (tracks) {
			return tracks.length > 0
				? tracks.map(CSSValues.getUsedLength).join(" ")
				: "none";
		}
	}
	const longhands = CSSValues.getLonghands(property);
	if (longhands) {
		return CSSValues.resolveShorthand(property, longhands, (longhand) =>
			declaration.getPropertyValue(longhand),
		);
	}
	let computed = read(property);
	if (import.meta.litest) {
		if (cascade && ofElement) {
			checkReadFromScratch(cascade, element, property, computed);
		}
	}
	if (AUTO_COLOR_PROPERTIES.has(property) && computed === "auto") {
		computed = read("color");
	}
	// A system color computes to its keyword, but reads back as the actual
	// color.
	if (cascade && CSSValues.isColorProperty(property)) {
		if (CSSValues.isFieldColor(computed)) {
			const shade = getFieldBackground(element, false);
			return `rgb(${(shade >> 16) & 0xff}, ${(shade >> 8) & 0xff}, ${shade & 0xff})`;
		}
		return CSSValues.resolveSystemColor(
			computed,
			getColorScheme(element.ownerDocument),
			getTerminalBackground(element.ownerDocument),
		) ?? computed;
	}
	return toAuthorValue(computed);
}

interface ComputedStyleDeclaration {
	readonly [internals]: ComputedStyleDeclarationSlots;
}

class ComputedStyleDeclaration extends CSSStyleProperties {
	override get length(): number {
		return CSS_LONGHANDS.length + getCustomNames(_(this)).length;
	}

	override get cssText(): string {
		return "";
	}

	override set cssText(_text: string) {
		throw readOnlyDeclaration(_(this).element);
	}

	override get parentRule(): CSSRule | null {
		return null;
	}

	// Values are resolved lazily, because most elements are only read for a few
	// properties. The composition walker reads only `display`.
	override getPropertyValue(property: string): string {
		return readAuthorValue(this, property);
	}

	override setProperty(): void {
		throw readOnlyDeclaration(_(this).element);
	}

	override removeProperty(): string {
		throw readOnlyDeclaration(_(this).element);
	}

	override getPropertyPriority(): string {
		return "";
	}

	// Returns the supported longhands in the property index's order, then the
	// custom properties in effect, which aren't in that index.
	override item(index: number): string {
		return (
			CSS_LONGHANDS[index] ??
			getCustomNames(_(this))[index - CSS_LONGHANDS.length] ??
			""
		);
	}

	override [Symbol.iterator](): IterableIterator<string> {
		return [...CSS_LONGHANDS, ...getCustomNames(_(this))][Symbol.iterator]();
	}
}

defineSteps(ComputedStyleDeclaration, {
	custom: null,
	pseudoElement: "",
	inlineBlock: null,
	flexBasis: null,

	// Measured after the same flush that geometry reads use, and memoized so a
	// caller reading many properties measures once per layout. The memo is
	// stored on the cascade so a flush can drop every entry at once.
	usedValue(property: string): string {
		const slots = this;
		const cascade = slots.cascade!;
		const memoized = cascade.usedStale
			? undefined
			: getUsedValues(cascade, slots).get(property);
		if (memoized !== undefined) {
			return memoized;
		}

		const computed = slots.computedValue(property);
		const value = measureUsedValue(
			getComputedObject(slots),
			property,
			computed,
		);
		// Measuring can run layout, which starts a new memo.
		getUsedValues(cascade, slots).set(property, value);
		return value;
	},

	baseValue(property: string): string {
		return readBaseValue(this, property);
	},

	// Resolves the declaration again. Reads call this only when the declaration
	// isn't current.
	syncResolved(): void {
		const slots = this;
		if (!slots.cascade) {
			return;
		}
		// The element's next style is a new one. This one's values are about to
		// change, and the painter takes a style it has drawn to be the same.
		if (_(slots.element as DOMElement).computedStyle === slots) {
			setComputedStyle(slots.element, null);
		}
		// Do this first, because resolving below reads back through this
		// declaration.
		slots.era = slots.cascade.era;
		slots.madeAt = slots.cascade.revision;
		slots.cssRules = getCascadeRules(slots.cascade, slots.element);
		if (slots.inlineBlock !== null) {
			slots.inlineBlock = null;
		}
		if (slots.custom !== null) {
			slots.custom = null;
		}
		storeTransitionFallback(
			slots.cascade,
			slots.element,
			"",
			slots,
			slots.resolved,
		);
		slots.resolved = getSharedResolved(
			slots.cascade,
			slots.element,
			slots.cssRules,
		);
		clearOwnValues(slots);
		dropUsedValues(slots.cascade, slots);
		// Re-resolving is a style change event. Any value that differs from the
		// last snapshot starts, retargets or cancels a transition.
		processTransitionStyle(slots.cascade, slots.element, slots, "");
	},

	computedValue(property: string): string {
		const slots = this;
		if (!isCurrent(slots)) {
			slots.syncResolved();
		}
		const value = slots.baseValue(property);
		const cascade = slots.cascade;
		if (cascade !== null && cascade.activeTransitions.size > 0) {
			const transitional = getTransitionValue(
				cascade,
				slots.element,
				"",
				property,
			);
			if (transitional !== null) {
				return transitional;
			}
		}
		return value;
	},
});

interface ComputedStyleRecord extends ComputedStyleDeclarationSlots {}

class ComputedStyleRecord {
	constructor() {
		this.cascade = null;
		this.resolved = UNRESOLVED;
		this.display = null;
		this.declaredDisplay = null;
		this.element = null!;
		this.cssRules = null!;
		this.madeAt = 0;
		this.era = 0;
	}
}

defineRecord(ComputedStyleDeclaration, ComputedStyleRecord);

// A style is its record. The object a page reads it through is made when a
// page asks, which few pages do of more than a few elements.
function createComputedStyle(
	element: Element,
	rules: CascadedRule[],
	cascade: Cascade | null,
): ComputedStyleSlots {
	const slots =
		createRecord<ComputedStyleDeclaration>(ComputedStyleDeclaration);
	slots.element = element;
	slots.cssRules = rules;
	if (cascade === null) {
		slots.resolved = new ResolvedValues();
	} else {
		slots.cascade = cascade;
		slots.madeAt = cascade.revision;
		slots.era = cascade.era;
		slots.resolved = getSharedResolved(cascade, element, rules);
	}
	return slots;
}

function getComputedObject(
	slots: ComputedStyleSlots,
): ComputedStyleDeclaration {
	return createObject<ComputedStyleDeclaration>(
		ComputedStyleDeclaration,
		slots,
	);
}

function clearOwnValues(slots: Slots<StyleDeclaration>): void {
	slots.display = null;
	slots.declaredDisplay = null;
	if (slots.flexBasis !== null) {
		slots.flexBasis = null;
	}
}

function getDeclaredCustomNames(
	slots: Slots<ComputedStyleDeclaration>,
): string[] {
	const declared = getDeclaredCustom(
		slots.cssRules,
		getInlineDeclarations(slots),
	);
	return declared === null ? [] : Object.keys(declared);
}

// A pseudo-element's style resolves as an element's does, except that it has
// its own rules only and its parent is its originating element.
type StyleDeclaration = ComputedStyleDeclaration | PseudoStyleDeclaration;

function getStyleParent(slots: Slots<StyleDeclaration>): Element | null {
	return slots.pseudoElement === ""
		? flatParentElement(slots.element)
		: slots.element;
}

// Returns the interned computed value, with lengths made absolute against
// this element when the value depends on it.
function getAbsolutizedValue(
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
): string {
	let entry = CSSValues.getComputedEntry(
		property,
		resolvePropertyValue(declarationSlots, property),
	);
	if (entry.schemed) {
		entry = CSSValues.getComputedEntry(
			property,
			CSSValues.resolveLightDark(
				entry.value,
				toUsedColorScheme(
					declarationSlots.computedValue("color-scheme"),
					declarationSlots.element.ownerDocument,
				) === "dark",
			),
		);
	}
	if (!entry.contextual) {
		return entry.value;
	}
	const absolute = CSSValues.absolutizeLengths(
		entry.value,
		getPropertyLengthContext(declarationSlots, property),
	);
	// Two radii written differently (`1ch 1px`) can come out equal, and a
	// corner with equal radii serializes as one value.
	return CSSValues.collapseRadius(property, absolute);
}

// Whether a property's lengths are vertical. Font size and line height are
// heights, and a flex basis follows its container's axis.
const VERTICAL_LENGTH = /(?:^|-)(?:top|bottom|height|block|rows?)(?:-|$)/;

function isVerticalLength(
	slots: Slots<StyleDeclaration>,
	property: string,
): boolean {
	if (property === "flex-basis") {
		const parent = getStyleParent(slots);
		return parent !== null &&
			getComputedValue(parent, "flex-direction").startsWith("column");
	}
	return (
		VERTICAL_LENGTH.test(property) ||
		property === "row-gap" ||
		property === "line-height" ||
		property === "font-size" ||
		property === "vertical-align"
	);
}

// `font-size` is relative to the PARENT's font size, so it is the one
// property that can't use the element's own.
function getPropertyLengthContext(
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
): LengthContext {
	const own = property === "font-size";
	const parent = own ? getStyleParent(declarationSlots) : null;
	const initial = getCellSize(declarationSlots.element).height;
	const font = CSSValues.getFontSize(
		own
			? parent ? getComputedValue(parent, "font-size") : ""
			: declarationSlots.computedValue("font-size"),
		initial,
	);
	return createLengthContext(
		declarationSlots.element,
		declarationSlots.cascade,
		font,
		getRootFontSize(declarationSlots, own),
		isVerticalLength(declarationSlots, property),
		// A percentage is font-relative on only two properties: `font-size` uses
		// the parent's font size, and `line-height` uses the element's own. On
		// other properties it stays a percentage until used.
		CSSValues.isFontRelativePercentage(property) ? font / 100 : null,
	);
}

function createLengthContext(
	element: Element,
	cascade: Cascade | null,
	font: number,
	root: number,
	vertical: boolean,
	percent: number | null,
): LengthContext {
	const block = cascade ? cascade.layout.initialContainingBlock : null;
	const cell = getCellSize(element);
	return {
		font,
		root,
		cellWidth: cell.width,
		cellAlong: vertical ? cell.height : cell.width,
		vertical,
		// Every line is drawn one row tall, so `lh` is a cell's height regardless
		// of line-height.
		line: cell.height,
		viewportWidth: block ? block.width * cell.width : 0,
		viewportHeight: block ? block.height * cell.height : 0,
		readsViewport: cascade?.noteViewportRead,
		percent,
	};
}

/**
 * Resolves a length inside a value the cascade keeps as written, such as a
 * gradient's stops, to CSS pixels along one axis. Returns null if it isn't a
 * length.
 */
export function resolveLength(
	element: Element,
	length: number,
	unit: string,
	vertical: boolean,
): number | null {
	const math: MathExpression = {
		type: "value",
		value: length,
		unit: toASCIILowercase(unit),
	};
	return isLengthUnit(math.unit)
		? evaluateMath(reduceMath(math, getLengthContext(element, vertical)), 0)
		: null;
}

/**
 * Resolves every length in the text to CSS pixels, leaving percentages as
 * they are.
 */
function resolveLengths(
	element: Element,
	text: string,
	vertical: boolean,
): string {
	return CSSValues.absolutizeLengths(text, getLengthContext(element, vertical));
}

/** A length's text in cells, as toCellLength gives them. */
export function readCellLength(
	element: Element,
	text: string,
	vertical: boolean,
): CSSValues.UnitValue {
	return toCellLength(
		CSSValues.parseSignedUnitValue(resolveLengths(element, text, vertical)),
		vertical,
		element,
	);
}

/** What an element's lengths are measured from, outside its own style. */
export function getLengthContext(
	element: Element,
	vertical: boolean,
): LengthContext {
	const initial = getCellSize(element).height;
	const root = element.ownerDocument?.documentElement;
	return createLengthContext(
		element,
		getTreeCascade(element) ?? null,
		CSSValues.getFontSize(getComputedValue(element, "font-size"), initial),
		CSSValues.getFontSize(
			root ? getComputedValue(root, "font-size") : "",
			initial,
		),
		vertical,
		null,
	);
}

function getRootFontSize(
	declarationSlots: Slots<StyleDeclaration>,
	ownFontSize: boolean,
): number {
	const root = declarationSlots.element.ownerDocument?.documentElement;
	const isRoot =
		root === declarationSlots.element && declarationSlots.pseudoElement === "";
	// `rem` in the root's own font-size refers to the initial value, since the
	// root's value is still being computed.
	return CSSValues.getFontSize(
		!root || (ownFontSize && isRoot)
			? ""
			: isRoot
				? declarationSlots.computedValue("font-size")
				: getComputedValue(root, "font-size"),
		getCellSize(declarationSlots.element).height,
	);
}

function toPhysicalProperty(
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
): string {
	if (!CSSValues.isFlowRelative(property)) {
		return property;
	}
	return (
		CSSValues.getPhysicalProperty(
			property,
			declarationSlots.computedValue("direction"),
		) ?? property
	);
}

const INSET_PROPERTIES = new Set(["top", "right", "bottom", "left"]);

function measureUsedValue(
	declaration: MeasuredDeclaration,
	property: string,
	computed: string,
): string {
	// A border with no style draws nothing and takes no space, regardless of
	// its declared width.
	if (property.startsWith("border-") && property.endsWith("-width")) {
		const style = _(declaration).computedValue(
			`${property.slice(0, -"-width".length)}-style`,
		);
		if (!style || style === "none" || style === "hidden") {
			return "0px";
		}
	}
	const inset = INSET_PROPERTIES.has(property);
	// Insets only apply to positioned boxes. On a static box they stay as
	// declared.
	const position = inset ? declaration.getPropertyValue("position") : "";
	if (inset && position === "static") {
		return computed;
	}

	const rect = getUsedRect(_(declaration).cascade!, _(declaration).element);
	// With no box (display:none, or a tree layout never reached), CSSOM
	// resolves to the computed value.
	if (!rect) {
		return computed;
	}

	if (inset) {
		return getUsedInset(declaration, property, computed, rect, position);
	}

	if (property === "width" || property === "height") {
		const vertical = property === "height";
		const border = vertical ? rect.height : rect.width;
		// The used width is that of the box named by box-sizing, so a border-box
		// element returns its border box (css-sizing-3 §3.1).
		if (_(declaration).computedValue("box-sizing") === "border-box") {
			return CSSValues.getUsedLength(Math.max(0, border));
		}
		const edges =
			getEdgeLength(
				declaration,
				vertical ? "border-top-width" : "border-left-width",
			) +
			getEdgeLength(
				declaration,
				vertical ? "border-bottom-width" : "border-right-width",
			) +
			getEdgeLength(declaration, vertical ? "padding-top" : "padding-left") +
			getEdgeLength(declaration, vertical ? "padding-bottom" : "padding-right");
		// The content box as drawn, in whole cells.
		const cell = pxFromCells(1, vertical, _(declaration).element);
		return CSSValues.getUsedLength(
			Math.max(0, Math.round((border - edges) / cell) * cell),
		);
	}

	// The used value of an `auto` margin is the distance between the element's
	// border box and its containing block's content edge.
	if (computed === "auto" && property.startsWith("margin-")) {
		return CSSValues.getUsedLength(getAutoMargin(declaration, property, rect));
	}

	// Every other used length is already absolute, so the computed value is
	// correct. Only percentages still have to be resolved, against the
	// containing block's width.
	const percentage = CSSValues.parsePercentage(computed);
	if (percentage !== null) {
		// A sticky box moves within its scrollport, and is sized by its parent.
		const position = declaration.getPropertyValue("position");
		const block = getContainingBlockBox(
			declaration,
			position === "sticky" ? "static" : position,
		);
		if (block === null) {
			return computed;
		}
		return CSSValues.getUsedLength((percentage / 100) * block.width);
	}
	return computed || "0px";
}

// Returns a declared inset's length. `auto` has to be measured from where the
// box ended up.
function getUsedInset(
	declaration: MeasuredDeclaration,
	property: string,
	computed: string,
	rect: DOMRect,
	position: string,
): string {
	const block = getContainingBlockBox(declaration, position);
	if (!block) {
		return computed;
	}
	const vertical = property === "top" || property === "bottom";
	const basis = vertical ? block.height : block.width;
	const own = CSSValues.getInsetLength(computed, basis);
	if (own !== null) {
		return CSSValues.getUsedLength(own);
	}
	// A sticky box keeps `auto`, which means that edge has no constraint.
	if (position === "sticky") {
		return computed;
	}

	const opposite = OPPOSITE_EDGE[property as Edge];
	const other = CSSValues.getInsetLength(
		_(declaration).computedValue(opposite),
		basis,
	);
	// A relatively positioned box is offset from its normal position, so an
	// `auto` inset is the negative of its opposite, or zero when both are auto.
	if (position === "relative") {
		return CSSValues.getUsedLength(other === null ? 0 : -other);
	}

	// For an out-of-flow box, the used inset is the distance from its
	// containing block's edge to its margin edge. That comes from the opposite
	// inset if one is set, and from the box's static position otherwise.
	const start = vertical ? "margin-top" : "margin-left";
	const end = vertical ? "margin-bottom" : "margin-right";
	if (other !== null) {
		const size =
			(vertical ? rect.height : rect.width) +
			getEdgeLength(declaration, start) +
			getEdgeLength(declaration, end);
		return CSSValues.getUsedLength(basis - other - size);
	}
	switch (property) {
		case "top":
			return CSSValues.getUsedLength(
				rect.y - getEdgeLength(declaration, start) - block.y,
			);
		case "left":
			return CSSValues.getUsedLength(
				rect.x - getEdgeLength(declaration, start) - block.x,
			);
		case "bottom":
			return CSSValues.getUsedLength(
				block.y +
				block.height -
				(rect.y + rect.height + getEdgeLength(declaration, end)),
			);
		default:
			return CSSValues.getUsedLength(
				block.x +
				block.width -
				(rect.x + rect.width + getEdgeLength(declaration, end)),
			);
	}
}

// Returns the padding box of an out-of-flow box's containing block, the
// scrollport that constrains a sticky box, or otherwise the content box of
// the box this one flows in.
function getContainingBlockBox(
	declaration: MeasuredDeclaration,
	position: string,
): DOMRect | null {
	if (position === "fixed") {
		const block = getFixedContainingBlock(_(declaration).element);
		return block
			? getUsedBoxRect(declaration, block, false)
			: getViewportBox(declaration);
	}
	if (position === "absolute") {
		for (
			let ancestor = flatParentElement(_(declaration).element);
			ancestor;
			ancestor = flatParentElement(ancestor)
		) {
			const ancestorPosition = getComputedValue(ancestor, "position");
			if (
				(ancestorPosition && ancestorPosition !== "static") ||
				establishesFixedContainingBlock(ancestor)
			) {
				return getUsedBoxRect(declaration, ancestor, false);
			}
		}
		return getViewportBox(declaration);
	}
	if (position === "sticky") {
		for (
			let ancestor = flatParentElement(_(declaration).element);
			ancestor;
			ancestor = flatParentElement(ancestor)
		) {
			const overflow = getComputedValue(ancestor, "overflow");
			if (overflow && overflow !== "visible") {
				return getUsedBoxRect(declaration, ancestor, true);
			}
		}
	}
	const parent = flatParentElement(_(declaration).element);
	return parent
		? getUsedBoxRect(declaration, parent, true)
		: getViewportBox(declaration);
}

function getUsedBoxRect(
	declaration: MeasuredDeclaration,
	element: Element,
	content: boolean,
): DOMRect | null {
	const rect = getUsedRect(_(declaration).cascade!, element);
	if (!rect) {
		return null;
	}
	const edge = (name: string): number =>
		toDrawnEdge(
			element,
			name,
			CSSValues.parsePixels(getComputedValue(element, name)) ?? 0,
		);
	let top = edge("border-top-width");
	let left = edge("border-left-width");
	let bottom = edge("border-bottom-width");
	let right = edge("border-right-width");
	if (content) {
		top += edge("padding-top");
		left += edge("padding-left");
		bottom += edge("padding-bottom");
		right += edge("padding-right");
	}
	return new (rect.constructor as typeof DOMRect)(
		rect.x + left,
		rect.y + top,
		rect.width - left - right,
		rect.height - top - bottom,
	);
}

// Returns the initial containing block, which is the terminal grid.
function getViewportBox(declaration: MeasuredDeclaration): DOMRect | null {
	const block = _(declaration).cascade!.layout.initialContainingBlock;
	const rect = getUsedRect(_(declaration).cascade!, _(declaration).element);
	if (!rect) {
		return null;
	}
	return new (rect.constructor as typeof DOMRect)(
		0,
		0,
		pxFromCells(block.width, false, _(declaration).element),
		pxFromCells(block.height, true, _(declaration).element),
	);
}

const ITEM_DISPLAYS = new Set(["flex", "grid", "inline-flex", "inline-grid"]);

// `auto` is an automatic minimum that only flex and grid items and boxes with
// an aspect ratio have. Elsewhere it resolves to 0px.
function getResolvedMinSize(
	declarationSlots: Slots<StyleDeclaration>,
	computed: string,
): string {
	if (computed !== "auto") {
		return computed;
	}
	// An element with no box has no automatic minimum.
	for (
		let element: Element | null = declarationSlots.element;
		element;
		element = flatParentElement(element)
	) {
		if (getComputedValue(element, "display") === "none") {
			return "0px";
		}
	}
	const ratio = declarationSlots.computedValue("aspect-ratio");
	if (ratio !== "" && ratio !== "auto") {
		return "auto";
	}
	const parent = getStyleParent(declarationSlots);
	const display = parent ? getComputedValue(parent, "display") : "";
	return ITEM_DISPLAYS.has(display) ? "auto" : "0px";
}

// Returns an edge's length as layout drew it, a whole number of cells
// converted back to CSS pixels, so it can be subtracted from measured rects.
function getEdgeLength(
	declaration: MeasuredDeclaration,
	property: string,
): number {
	return toDrawnEdge(
		_(declaration).element,
		property,
		CSSValues.parsePixels(declaration.getPropertyValue(property)) ?? 0,
	);
}

function toDrawnEdge(element: Element, property: string, px: number): number {
	const vertical = /-(?:top|bottom)(?:-|$)/.test(property);
	const border = /^border-(top|right|bottom|left)-width$/.exec(property);
	if (border) {
		return pxFromCells(
			getCellBorderWidths(element)[border[1] as "top"],
			vertical,
			element,
		);
	}
	if (property.startsWith("border-")) {
		return pxFromCells(
			toCellBorder(px, vertical, element) as number,
			vertical,
			element,
		);
	}
	const paired = property.startsWith("padding-")
		? getCellPadding(element)[
			property.slice("padding-".length) as "top" | "right" | "bottom" | "left"
		]
		: undefined;
	const cells = typeof paired === "number"
		? paired
		: toCellLength(px, vertical, element);
	return pxFromCells(cells as number, vertical, element);
}

// Measures the space an `auto` margin took, from the two boxes.
function getAutoMargin(
	declaration: MeasuredDeclaration,
	property: string,
	rect: DOMRect,
): number {
	const parent = flatParentElement(_(declaration).element);
	const block = parent && getUsedBoxRect(declaration, parent, true);
	if (!block) {
		return 0;
	}
	switch (property) {
		case "margin-left":
			return Math.max(0, rect.x - block.x);
		case "margin-top":
			return Math.max(0, rect.y - block.y);
		case "margin-right":
			return Math.max(0, block.x + block.width - (rect.x + rect.width));
		default:
			return Math.max(0, block.y + block.height - (rect.y + rect.height));
	}
}

// Parsed blocks by `style` attribute text. Elements with the same text share
// a block until a script reads an element's style, which then gets its own.
const inlineBlocks = new Map<string, CSSValues.DeclarationBlock>();

function readInlineBlock(element: Element): CSSValues.DeclarationBlock {
	const style = inlineStyles.get(element);
	if (style !== undefined) {
		return getDeclarationBlock(style);
	}
	const text = getAttributeValue(element, "style");
	if (text === null) {
		return EMPTY_DECLARATIONS;
	}
	let block = inlineBlocks.get(text);
	if (block === undefined) {
		block = getDeclarationBlock(new CSSStyleProperties({element}));
		if (inlineBlocks.size >= PARSED_STYLE_TEXTS) {
			inlineBlocks.clear();
		}
		inlineBlocks.set(text, block);
	}
	return block;
}

// Returns the inline block with shorthands expanded, so a shorthand's
// `!important` covers every longhand it declares.
function getInlineDeclarations(
	declarationSlots: Slots<StyleDeclaration>,
): CSSValues.DeclarationBlock {
	let block = declarationSlots.inlineBlock;
	if (block === null) {
		block = declarationSlots.pseudoElement === ""
			? readInlineBlock(declarationSlots.element)
			: EMPTY_DECLARATIONS;
		// Most elements have no style attribute, and their styles hold no block.
		if (block !== EMPTY_DECLARATIONS) {
			declarationSlots.inlineBlock = block;
		}
	}
	return block;
}

// Notes that the element uses `inherit` for a value its parent doesn't pass
// down. A pseudo-element's style is dropped with its host's.
function noteTaken(slots: Slots<StyleDeclaration>, property: string): void {
	const {cascade} = slots;
	const parent = slots.pseudoElement === "" ? getStyleParent(slots) : null;
	if (cascade !== null && parent && !CSSValues.isInheritedProperty(property)) {
		(computedSlotsFor(cascade, parent).resolved.taken ??= new Set())
			.add(property);
	}
}

function resolveFromParent(
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
): string | null {
	const parent = getStyleParent(declarationSlots);
	if (!parent) {
		return null;
	}
	return getComputedValue(parent, property) || null;
}

// css-variables-1 lets a UA treat a substituted value that is too long as
// invalid, so a chain where each property doubles the last can't exhaust time
// or memory. Each custom property keeps its own copy, so the limit is well
// under what browsers allow, but still fits an inline image.
const MAX_SUBSTITUTED_LENGTH = 64 * 1024;
// The longest allowed chain of custom properties that each reference the
// next.
const MAX_SUBSTITUTION_DEPTH = 256;
// How many var() a fallback can be nested in. Each level is read again.
const MAX_FALLBACK_DEPTH = 64;

// The custom properties being substituted, innermost last. A reference to a
// property already on this stack closes a cycle, which includes every
// property from there up.
const substitutingProperties: Array<{
	declarationSlots: Slots<StyleDeclaration>;
	name: string;
	cyclic: boolean;
}> = [];

// Returns a custom property's value with its own var() references
// substituted. Returns an empty string, the guaranteed-invalid value, if the
// property is in a cycle, exceeds the depth limit, or its value would be too
// long.
function substituteCustomProperty(
	declarationSlots: Slots<StyleDeclaration>,
	name: string,
	value: string,
): string {
	if (substitutingProperties.length >= MAX_SUBSTITUTION_DEPTH) {
		substitutionCuts++;
		return "";
	}
	const entry = {declarationSlots, name, cyclic: false};
	substitutingProperties.push(entry);
	let substituted: string | null;
	try {
		substituted = substituteVar(declarationSlots, value);
	} finally {
		substitutingProperties.pop();
	}
	if (entry.cyclic || substituted === null) {
		return "";
	}
	return substituted || CSSValues.EMPTY_CUSTOM_VALUE;
}

// What env() names: how far a device's notch or rounded corners reach into
// each side of the screen, which a terminal has none of (css-env-1 §2.1).
const ENVIRONMENT_VARIABLE = /^safe-area-(?:max-)?inset-(?:top|right|bottom|left)$/;

// Substitutes the var() and env() references in a value. Returns null if the value is
// invalid at computed-value time, because a reference has no value and no
// fallback, or the result is too long. Each custom property is read as its
// element's computed value, which is substituted once and memoized, so a
// chain costs one pass per property.
function substituteVar(
	declarationSlots: Slots<StyleDeclaration>,
	value: string,
	depth = 0,
): string | null {
	if (depth > MAX_FALLBACK_DEPTH) {
		return null;
	}
	const references = CSSValues.getVariableReferences(value);
	if (references === null) {
		return value;
	}

	let out = "";
	let at = 0;
	for (const {start, end, environment, name, fallback} of references) {
		let resolved: string | null = null;
		if (environment) {
			resolved = ENVIRONMENT_VARIABLE.test(name) ? "0px" : null;
		} else if (name.startsWith("--")) {
			const at = substitutingProperties.findIndex((entry) =>
				entry.declarationSlots === declarationSlots && entry.name === name);
			if (at === -1) {
				const base = declarationSlots.baseValue(name);
				resolved = base === CSSValues.EMPTY_CUSTOM_VALUE ? "" : base || null;
			} else {
				for (let k = at; k < substitutingProperties.length; k++) {
					substitutingProperties[k].cyclic = true;
				}
			}
		}
		if (resolved === null && fallback !== null) {
			resolved = substituteVar(declarationSlots, fallback, depth + 1);
		}
		if (resolved === null) {
			return null;
		}
		out += value.slice(at, start) + resolved;
		if (out.length > MAX_SUBSTITUTED_LENGTH) {
			return null;
		}
		at = end;
	}
	out += value.slice(at);
	return out.length > MAX_SUBSTITUTED_LENGTH ? null : out;
}

/**
 * Returns the white-space keyword layout uses for an element's text, or the
 * nearest one if no keyword matches its two longhands.
 */
export function getWhiteSpace(element: Element): string {
	return CSSValues.getLayoutWhiteSpace(
		getComputedValue(element, "white-space-collapse"),
		getComputedValue(element, "text-wrap-mode"),
	);
}

/**
 * Returns an element's display before blockification. Layout uses this and
 * blockifies the used value itself, since an inline item still measures its
 * content as lines. Everything else reads the blockified computed display.
 */
export function getDeclaredDisplay(element: Element): string {
	const ready = getReadyStyle(element);
	if (ready !== null) {
		return readDeclaredDisplay(ready);
	}
	const host = getPseudoHost(element);
	const cascade = getTreeCascade(host ?? element);
	if (cascade === undefined) {
		return getComputedValue(element, "display");
	}
	if (host === null) {
		return readDeclaredDisplay(computedSlotsFor(cascade, element));
	}
	const slots = _(
		getPseudoDeclaration(cascade, host, getPseudoName(element) as string),
	);
	if (!isCurrent(slots)) {
		slots.syncResolved();
	}
	return readDeclaredDisplay(slots);
}

function readDeclaredDisplay(slots: Slots<StyleDeclaration>): string {
	return slots.declaredDisplay ??= CSSValues.getComputedEntry(
		"display",
		getUnblockifiedDisplay(slots, resolveCascadedValue(slots, "display")),
	).value;
}

// `contents` on a replaced element is `none`, as nothing inside it has a box
// to show in its place (css-display-3 Appendix B).
function getUnblockifiedDisplay(
	slots: Slots<StyleDeclaration>,
	cascaded: string,
): string {
	return cascaded === "contents" &&
			slots.pseudoElement === "" &&
			isReplacedElement(slots.element)
		? "none"
		: cascaded || getInitialValueFor(null, "display");
}

// css-display-3 §2.7: the root element, absolutely positioned and floated
// boxes, and flex and grid items have their computed display blockified.
// `contents` on the root also becomes block, since the root has no parent box
// for its children.
function blockifyDisplay(
	slots: Slots<StyleDeclaration>,
	display: string,
): string {
	if (display === "none") {
		return display;
	}
	if (slots.pseudoElement === "" && isDocumentElement(slots.element)) {
		return display === "contents"
			? "block"
			: CSSValues.getBlockifiedDisplay(display);
	}
	const position = slots.computedValue("position");
	let parent = getStyleParent(slots);
	while (
		parent !== null && getComputedValue(parent, "display") === "contents"
	) {
		parent = flatParentElement(parent);
	}
	if (
		position === "absolute" ||
		position === "fixed" ||
		(slots.computedValue("float") || "none") !== "none" ||
		(parent !== null && ITEM_DISPLAYS.has(getComputedValue(parent, "display")))
	) {
		return CSSValues.getBlockifiedDisplay(display);
	}
	return display;
}

// Returns the cascaded value with var() substituted, `currentcolor` replaced
// by its color, and display blockified.
function resolvePropertyValue(
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
): string {
	if (property === "display") {
		return blockifyDisplay(
			declarationSlots,
			readDeclaredDisplay(declarationSlots),
		);
	}
	const value = resolveCascadedValue(declarationSlots, property);
	if (property === "font-weight") {
		return computeFontWeight(getStyleParent(declarationSlots), value);
	}
	// Every browser resets a legacy alignment at a table, so the text in a
	// centered table's cells still starts at the start edge.
	if (
		property === "text-align" &&
		CSSValues.getLegacyAlignment(value) !== null &&
		TABLE_DISPLAYS.has(
			declarationSlots.pseudoElement === ""
				? getDeclaredDisplay(declarationSlots.element)
				: declarationSlots.computedValue("display"),
		)
	) {
		return "start";
	}
	// css2 §9.7: an absolutely positioned box does not float.
	if (property === "float" && value !== "" && value !== "none") {
		const position = declarationSlots.computedValue("position");
		if (position === "absolute" || position === "fixed") {
			return "none";
		}
	}
	return value;
}

// css-fonts-4 §2.2: a weight computes to a number. `bolder` and `lighter`
// step from the parent's weight by the specification's table.
function computeFontWeight(parent: Element | null, value: string): string {
	const keyword = toASCIILowercase(value.trim());
	if (keyword === "normal") {
		return "400";
	}
	if (keyword === "bold") {
		return "700";
	}
	if (keyword !== "bolder" && keyword !== "lighter") {
		return value;
	}
	const inherited = parent === null
		? 400
		: CSSValues.parseFontWeight(getComputedValue(parent, "font-weight"));
	if (keyword === "bolder") {
		return inherited < 350 ? "400" : inherited < 550 ? "700" : "900";
	}
	return inherited < 550 ? "100" : inherited < 750 ? "400" : "700";
}

function resolveCascadedValue(
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
): string {
	const declared = readDeclaredValue(declarationSlots, property);
	const pending = CSSValues.readPendingValue(declared);
	// A custom property keeps its tokens as written. When they are substituted
	// into another property, they are serialized again by that property's
	// grammar.
	let value = pending === null
		? declared
		: resolvePendingValue(declarationSlots, property, pending);
	if (pending === null && CSSValues.holdsVariables(declared)) {
		if (property.startsWith("--")) {
			value = substituteCustomProperty(declarationSlots, property, declared);
		} else {
			const substituted = substituteVar(declarationSlots, declared);
			value = substituted === null
				? ""
				: CSSValues.serializeCSSValue(substituted, property);
			if (!CSSValues.isValidDeclaration(property, value)) {
				value = "";
			}
		}
	}
	// With nothing declared, or a value that is invalid once its variables are
	// substituted, it is as `unset`.
	if (
		value === ""
			? declared === "" ||
				!property.startsWith("--") ||
				getRegistration(declarationSlots, property) !== null
			: CSSValues.isCSSWideKeyword(value)
	) {
		value = getDefaultValue(declarationSlots, property, value);
	}
	// `currentcolor` resolves to the element's own color, alone or inside a
	// color-mix(). On `color` itself it is the parent's color.
	if (
		CSSValues.isColorProperty(property) &&
		CSSValues.mentions(value, "currentcolor")
	) {
		// Read the COMPUTED color through the engine's path. An author read would
		// flush while layout is waiting on this style.
		const current = property === "color"
			? (resolveFromParent(declarationSlots, "color") ?? "")
			: declarationSlots.computedValue("color");
		if (toASCIILowercase(value) === "currentcolor") {
			return current;
		}
		// Inside color-mix(), a system color is replaced by its actual color, and
		// the root's `currentcolor` by the initial color.
		const mixed =
			CSSValues.resolveSystemColor(
				current || "canvastext",
				getColorScheme(declarationSlots.element.ownerDocument),
				getTerminalBackground(declarationSlots.element.ownerDocument),
			) ?? current;
		return CSSValues.replaceCurrentColor(value, mixed);
	}
	return value;
}

// Substitutes a shorthand's variables, splits it, and returns the part for
// this longhand. If it can't be split the value is invalid, as when a
// longhand's substitution fails.
function resolvePendingValue(
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
	pending: {shorthand: string; value: string},
): string {
	const substituted =
		substituteVar(declarationSlots, pending.value)?.trim() ?? "";
	if (substituted === "" || CSSValues.holdsVariables(substituted)) {
		return "";
	}
	const parts =
		CSSValues.expandShorthandValue(pending.shorthand, substituted) ?? {};
	// A flow-relative shorthand splits into flow-relative longhands, so find
	// the one that maps to this physical property.
	const name = property in parts
		? property
		: Object.keys(parts)
			.find((part) => fillsSlot(declarationSlots, property, part));
	const value = name === undefined ? undefined : parts[name];
	return value === undefined
		? ""
		: CSSValues.serializeCSSValue(value, property);
}

// For a list of matched rules, the last rule that declares each property
// without !important, the properties declared with it, and the rules that
// do so. This makes finding a cascaded value a lookup instead of a scan of every rule.
// Lists of the same blocks share one index, whichever trees their rules are in.
interface RuleListIndex {
	lastNormal: Record<string, number>;
	important: Record<string, true | undefined>;
	withImportant: number[];
}

const ruleListIndexes = new WeakMap<readonly CascadedRule[], RuleListIndex>();
const blockIds = new WeakMap<CSSValues.DeclarationBlock, number>();
let nextBlockId = 0;
// Indexes by the ids of the blocks, in order.
const blockListIndexes = new Map<string, RuleListIndex>();
const BLOCK_LIST_INDEXES = 1024;

function getBlockListKey(rules: readonly CascadedRule[]): string {
	let key = "";
	for (let at = 0; at < rules.length; at++) {
		const block = rules[at].block;
		let id = blockIds.get(block);
		if (id === undefined) {
			blockIds.set(block, (id = ++nextBlockId));
		}
		key += `${id} `;
	}
	return key;
}

function getRuleListIndex(rules: readonly CascadedRule[]): RuleListIndex {
	let index = ruleListIndexes.get(rules);
	if (index !== undefined) {
		return index;
	}
	const key = getBlockListKey(rules);
	index = blockListIndexes.get(key);
	if (index === undefined) {
		index = {
			lastNormal: Object.create(null),
			important: Object.create(null),
			withImportant: [],
		};
		for (let at = 0; at < rules.length; at++) {
			const rule = rules[at];
			let important = false;
			for (const name in rule.block.declarations) {
				if (rule.block.important?.[name]) {
					important = true;
					index.important[name] = true;
				} else {
					index.lastNormal[name] = at;
				}
			}
			if (important) {
				index.withImportant.push(at);
			}
		}
		if (blockListIndexes.size >= BLOCK_LIST_INDEXES) {
			blockListIndexes.clear();
		}
		blockListIndexes.set(key, index);
	}
	ruleListIndexes.set(rules, index);
	return index;
}

// Whether a declaration of `name` sets `property`. The direction is read only
// for a flow-relative name.
function fillsSlot(
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
	name: string,
): boolean {
	return name === property ||
		CSSValues.getPhysicalProperty(
			name,
			declarationSlots.computedValue("direction"),
		) === property;
}

// Returns the name under which a block declares the property with the given
// importance. If several names apply, the last one declared wins.
function getDeclaredSlotName(
	block: CSSValues.DeclarationBlock,
	names: readonly string[],
	important: boolean,
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
): string | null {
	let winner: string | null = null;
	for (let index = 0; index < names.length; index++) {
		const name = names[index];
		if (block.declarations[name] === undefined) {
			continue;
		}
		if (Boolean(block.important?.[name]) !== important) {
			continue;
		}
		if (
			(winner !== null && isDeclaredBefore(block, name, winner)) ||
			(names.length > 1 && !fillsSlot(declarationSlots, property, name))
		) {
			continue;
		}
		winner = name;
	}
	return winner;
}

// Whether each pair asked of a block is declared in that order. An `all` sets
// hundreds of names, so finding two of them takes a while.
const declaredOrders = new WeakMap<
	CSSValues.DeclarationBlock,
	Record<string, boolean>
>();

function isDeclaredBefore(
	block: CSSValues.DeclarationBlock,
	name: string,
	other: string,
): boolean {
	let orders = declaredOrders.get(block);
	if (orders === undefined) {
		orders = Object.create(null) as Record<string, boolean>;
		declaredOrders.set(block, orders);
	}
	return orders[`${name} ${other}`] ??= isFirstDeclared(block, name, other);
}

function isFirstDeclared(
	block: CSSValues.DeclarationBlock,
	name: string,
	other: string,
): boolean {
	for (const each in block.declarations) {
		if (each === name || each === other) {
			return each === name;
		}
	}
	return false;
}

// An empty custom property is stored as a space, which must not be trimmed.
function trimDeclared(value: string): string {
	return value === CSSValues.EMPTY_CUSTOM_VALUE ? value : value.trim();
}

// Returns the defaults an element gets from its state, such as a select's
// width. They take precedence over inherited values.
function getElementDefault(element: Element, property: string): string | null {
	const isList = isListElement(element);

	// A list's marker gutter depends on its widest marker, so it is computed
	// here instead of being set in the UA sheet.
	if (property === "padding-left" && isList) {
		return `${getListGutterWidth(element)}ch`;
	}

	// The default marker type depends on nesting depth, as with a browser's `ul
	// ul { list-style-type: circle }` rules. It is resolved here rather than
	// inherited, so an author value on an outer list doesn't leak into a nested
	// one. An author rule that matches the nested list still wins, because it is
	// read before this.
	if (property === "list-style-type" && isList) {
		if (getLocalName(element) === "ol") {
			return "decimal";
		}
		const bullets = ["disc", "circle", "square"];
		return bullets[Math.min(getListNestingDepth(element), bullets.length - 1)];
	}
	return getElementDefaults(element)?.[property] || null;
}

function readDeclaredValue(
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
): string {
	// A physical property and its flow-relative names share ONE cascade slot
	// (css-logical-1 §2.1). The candidates include both inline edges, and
	// `direction` is read to pick one only when a block declares a
	// flow-relative name.
	const names = CSSValues.getSlotCandidates(property);

	const inline = getInlineDeclarations(declarationSlots);
	const inlineName = getDeclaredSlotName(
		inline,
		names,
		false,
		declarationSlots,
		property,
	);
	const inlineValue = inlineName !== null
		? trimDeclared(inline.declarations[inlineName])
		: "";
	const inlineImportantName = getDeclaredSlotName(
		inline,
		names,
		true,
		declarationSlots,
		property,
	);
	const inlineImportantValue = inlineImportantName !== null
		? trimDeclared(inline.declarations[inlineImportantName])
		: "";

	// 1 & 2. Inline style and stylesheet rules, with an !important tier above
	// the normal cascade. The rules are already sorted into cascade order, so
	// within each tier the last match wins.
	let ruleValue = "";
	let importantRuleValue = "";
	// `!important` reverses the origin and layer order (css-cascade-5 §6.1,
	// §6.4.4). A UA declaration beats an author one, the EARLIEST layer wins,
	// and unlayered declarations lose to every layer. The rules arrive UA first
	// and earliest layer first, so the first origin and layer to declare the
	// property wins, and later rules can only override it within that same
	// origin and layer.
	let importantOrigin = false;
	let importantLayer = 0;
	let importantInner = false;
	let importantRule: CascadedRule | null = null;
	const rules = declarationSlots.cssRules;
	const index = getRuleListIndex(rules);
	let winner = -1;
	let important = false;
	for (let position = 0; position < names.length; position++) {
		const name = names[position];
		important ||= index.important[name] === true;
		const at: number | undefined = index.lastNormal[name];
		if (
			at !== undefined &&
			at > winner &&
			(names.length === 1 || fillsSlot(declarationSlots, property, name))
		) {
			winner = at;
		}
	}
	if (winner !== -1) {
		const rule = rules[winner];
		ruleValue = rule.block.declarations[
			getDeclaredSlotName(rule.block, names, false, declarationSlots, property)!
		];
	}
	for (
		let position = 0;
		important && position < index.withImportant.length;
		position++
	) {
		const at = index.withImportant[position];
		const rule = rules[at];
		const importantName = getDeclaredSlotName(
			rule.block,
			names,
			true,
			declarationSlots,
			property,
		);
		if (importantName === null) {
			continue;
		}
		const inner =
			rule.reach !== null &&
			isFromInnerTree(rule, getRoot(declarationSlots.element));
		if (
			importantRuleValue === "" ||
			((rule.origin === "ua") === importantOrigin &&
				rule.layerRank === importantLayer &&
				inner === importantInner &&
				// Of several inner trees, the furthest in wins.
				(!inner ||
					(rule.scope === importantRule!.scope &&
						rule.reach === importantRule!.reach)))
		) {
			importantRule = rule;
			importantRuleValue = rule.block.declarations[importantName];
			importantOrigin = (rule.origin === "ua");
			importantLayer = rule.layerRank;
			importantInner = inner;
		}
	}

	// An important declaration from a tree the element hosts or is slotted
	// into beats the element's own, inline ones included (css-cascade-5 §6.1).
	return (importantInner ? importantRuleValue : "") ||
		inlineImportantValue ||
		importantRuleValue ||
		inlineValue ||
		ruleValue;
}

// Returns the value of a property that is declared as a CSS-wide keyword, or
// not at all if `declared` is empty. `inherit` takes the parent's value even
// if the property doesn't inherit, and `initial` takes the initial value. The
// other keywords are as if nothing were declared.
function getDefaultValue(
	declarationSlots: Slots<StyleDeclaration>,
	property: string,
	declared: string,
): string {
	const registration = getRegistration(declarationSlots, property);
	const initial = registration === null
		? getInitialValueFor(declarationSlots.element, property)
		: registration.initialValue ?? "";
	if (declared === "inherit") {
		noteTaken(declarationSlots, property);
		return resolveFromParent(declarationSlots, property) || initial;
	}
	if (declared === "initial" || registration?.inherits === false) {
		return initial;
	}

	// The UA's per-element defaults that depend on state.
	if (declarationSlots.pseudoElement === "") {
		const value = getElementDefault(declarationSlots.element, property);
		if (value !== null) {
			return value;
		}
	}

	// The inherited value: the flat-tree parent's computed value, which
	// already includes what the parent inherited. Custom properties always
	// inherit. Inheritance goes from a shadow host to its shadow tree, and
	// reaches slotted content through its slot, as in a browser.
	if (
		CSSValues.isInheritedProperty(property) &&
		!CSSValues.isPropagatedProperty(property)
	) {
		const document = getOwnerDocument(declarationSlots.element);
		const parent = document && getDefaultView(document)
			? getStyleParent(declarationSlots)
			: null;
		const parentValue = parent ? getComputedValue(parent, property) : "";
		if (parentValue) {
			return parentValue;
		}
	}

	// The property's initial value. A pseudo-element's readers ask for that
	// themselves, since an empty value tells them no rule matched.
	return declarationSlots.pseudoElement !== "" && registration === null
		? ""
		: initial;
}

const NO_CUSTOM_NAMES: string[] = Object.freeze([]) as unknown as string[];

// Returns the names of this element's custom properties and its ancestors',
// since custom properties inherit.
function getCustomNames(computedSlots: ComputedStyleSlots): string[] {
	const live = getLiveStyle(computedSlots);
	if (live !== null) {
		return [...live].slice(CSS_LONGHANDS.length);
	}
	if (computedSlots.custom) {
		return computedSlots.custom;
	}
	const names = new Set<string>();
	for (
		let element: Element | null = computedSlots.element;
		element;
		element = flatParentElement(element)
	) {
		const {cascade} = computedSlots;
		const slots = cascade && computedSlotsFor(cascade, element);
		for (const name of slots ? getDeclaredCustomNames(slots) : []) {
			names.add(name);
		}
	}
	computedSlots.custom = names.size === 0 ? NO_CUSTOM_NAMES : [...names];
	return computedSlots.custom;
}

// The declarations of a pseudo-element's matched rules, plus what it inherits
// from its originating element. Live, as an element's computed declaration
// is.
interface PseudoStyleDeclarationSlots extends CSSStyleDeclarationSlots {
	cssRules: CascadedRule[];
	resolved: ResolvedValues;
	display: string | null;
	flexBasis: string | null;
	declaredDisplay: string | null;
	// The originating element.
	element: Element;
	pseudoElement: string;
	cascade: Cascade;
	era: number;
	inlineBlock: CSSValues.DeclarationBlock | null;
	boxView: MeasuredDeclaration | null;
	syncResolved(): void;
	baseValue(property: string): string;
	usedValue(property: string, computed: string): string;
	computedValue(property: string): string;
}

interface PseudoStyleDeclaration {
	readonly [internals]: PseudoStyleDeclarationSlots;
}

class PseudoStyleDeclaration extends CSSStyleProperties {
	constructor(
		cssRules: CascadedRule[],
		element: Element,
		cascade: Cascade,
		pseudoElement: string,
	) {
		super();
		const slots = _(this);
		slots.resolved = UNRESOLVED;
		slots.display = null;
		slots.declaredDisplay = null;
		slots.boxView = null;
		slots.cssRules = cssRules;
		slots.element = element;
		slots.pseudoElement = pseudoElement;
		slots.cascade = cascade;
		slots.era = cascade.era;
		slots.inlineBlock = null;
		slots.resolved = getSharedPseudoResolved(slots);
	}

	override get length(): number {
		return CSS_LONGHANDS.length;
	}

	override get cssText(): string {
		return "";
	}

	override set cssText(_text: string) {
		throw readOnlyDeclaration(_(this).element);
	}

	// Returns the style of a pseudo-element's NODE. Initial values are filled
	// in, so its box always has a `display`.
	nodeValue(property: string): string {
		const value = _(this).computedValue(property);
		if (value !== "") {
			return value;
		}
		const initial = CSSValues.getComputedValueEntry(
			property,
			getInitialValueFor(null, property),
		);
		return toASCIILowercase(initial) === "currentcolor"
			? this.nodeValue("color")
			: initial;
	}

	override getPropertyValue(property: string): string {
		return readAuthorValue(this, property);
	}

	override setProperty(): void {
		throw readOnlyDeclaration(_(this).element);
	}

	override removeProperty(): string {
		throw readOnlyDeclaration(_(this).element);
	}

	override getPropertyPriority(): string {
		return "";
	}

	override item(index: number): string {
		return CSS_LONGHANDS[index] ?? "";
	}
}

defineSteps(PseudoStyleDeclaration, {
	flexBasis: null,

	syncResolved(): void {
		// Do this first, because resolving below reads back through this
		// declaration.
		const slots = this;
		const {cascade, element, pseudoElement} = slots;
		slots.era = cascade.era;
		slots.cssRules = matchPseudoRules(cascade, element, pseudoElement).rules;
		storeTransitionFallback(
			cascade,
			element,
			pseudoElement,
			slots,
			slots.resolved,
		);
		slots.resolved = getSharedPseudoResolved(slots);
		clearOwnValues(slots);
		processTransitionStyle(cascade, element, slots, pseudoElement);
	},

	baseValue(property: string): string {
		return readBaseValue(this, property);
	},

	// Measured from the pseudo-element's node, created by the composition pass,
	// with the same arithmetic as an element. A pseudo-element with no node
	// uses the percentage resolution below, against the box it would be in.
	usedValue(property: string, computed: string): string {
		const slots = this;
		const originating = slots.element;
		const cascade = slots.cascade;
		// Flush before looking up the node. The flush runs the composition pass
		// that creates it, so an earlier lookup could miss a box that is about to
		// exist.
		getUsedRect(cascade, originating);
		const node = pseudoElement<Element>(originating, slots.pseudoElement);
		if (node) {
			return measureUsedValue(
				getBoxView(getOwner(this), node),
				property,
				computed,
			);
		}
		const percentage = CSSValues.parsePercentage(computed);
		if (percentage === null) {
			return computed;
		}
		const display = getOwner(this).getPropertyValue("display");
		if (display === "none" || display === "contents") {
			return computed;
		}
		// An originating element with `display: contents` has no box, so its
		// pseudo-elements, like its children, go in its parent's box.
		let host: Element | null = slots.element;
		while (host && getComputedValue(host, "display") === "contents") {
			host = flatParentElement(host);
		}
		const box = host && contentBox(cascade, host);
		if (!box) {
			return computed;
		}
		// Percentages resolve against the containing block's width, except for
		// height, top and bottom.
		const vertical =
			property === "height" || property === "top" || property === "bottom";
		const basis = vertical ? box.height : box.width;
		return CSSValues.getUsedLength((percentage / 100) * basis);
	},

	// The engine's read. The ::selection and ::marker painters rely on an empty
	// result meaning that no rule matched the pseudo-element.
	computedValue(property: string): string {
		const slots = this;
		if (!isCurrent(slots)) {
			slots.syncResolved();
		}
		const value = slots.baseValue(property);
		const transitional = getPseudoTransitionValue(getOwner(this), property);
		return transitional ?? value;
	},
});

// Returns a view of the same declaration with the pseudo-element's own node
// as its element. The view is remade when the node changes, because
// composition may replace the node, and layout has no box for the old one.
function getBoxView(
	declaration: PseudoStyleDeclaration,
	node: Element,
): MeasuredDeclaration {
	const declarationSlots = _(declaration);
	let view = declarationSlots.boxView;
	if (!view || _(view).element !== node) {
		const measured = {
			getPropertyValue: (property: string): string =>
				declaration.getPropertyValue(property),
		};
		adoptSlots(measured, {
			element: node,
			cascade: declarationSlots.cascade,
			computedValue: (property: string): string =>
				declaration.nodeValue(property),
		});
		view = measured as MeasuredDeclaration;
		declarationSlots.boxView = view;
	}
	return view;
}

// An empty declaration, which CSSOM requires for an invalid pseudo-element
// argument.
interface EmptyStyleDeclarationSlots extends CSSStyleDeclarationSlots {
	element: Element | null;
}

interface EmptyStyleDeclaration {
	readonly [internals]: EmptyStyleDeclarationSlots;
}

class EmptyStyleDeclaration extends CSSStyleProperties {
	constructor(element?: Element) {
		super();
		_(this).element = element ?? null;
	}

	override get length(): number {
		return 0;
	}

	override get cssText(): string {
		return "";
	}

	override set cssText(_text: string) {
		throw readOnlyDeclaration(_(this).element ?? undefined);
	}

	override getPropertyValue(): string {
		return "";
	}

	override getPropertyPriority(): string {
		return "";
	}

	override setProperty(): void {
		throw readOnlyDeclaration(_(this).element ?? undefined);
	}

	override removeProperty(): string {
		throw readOnlyDeclaration(_(this).element ?? undefined);
	}

	override item(): string {
		return "";
	}
}

interface BorderSides {
	top?: LineStyle["style"];
	right?: LineStyle["style"];
	bottom?: LineStyle["style"];
	left?: LineStyle["style"];
	topLeft?: "round";
	topRight?: "round";
	bottomRight?: "round";
	bottomLeft?: "round";
}

const LINE_KEYWORDS = new Set<string>(LINE_STYLES);

export function resolveBorderSides(element: Element): BorderSides {
	const cells = getCellBorderWidths(element);
	return {
		top: getBorderSide(element, "top", cells),
		right: getBorderSide(element, "right", cells),
		bottom: getBorderSide(element, "bottom", cells),
		left: getBorderSide(element, "left", cells),
		topLeft: getRoundedCorner(element, "top-left"),
		topRight: getRoundedCorner(element, "top-right"),
		bottomRight: getRoundedCorner(element, "bottom-right"),
		bottomLeft: getRoundedCorner(element, "bottom-left"),
	};
}

function getBorderSide(
	element: Element,
	side: "top" | "right" | "bottom" | "left",
	cells: Record<"top" | "right" | "bottom" | "left", number>,
): LineStyle["style"] | undefined {
	if (cells[side] === 0) {
		return undefined;
	}
	const style = getComputedValue(element, `border-${side}-style`);
	// An unknown style keyword draws as solid.
	return LINE_KEYWORDS.has(style) ? (style as LineStyle["style"]) : "solid";
}

/**
 * How far the corners of a box of `width` columns and `height` rows curve, or
 * null for square ones. Radii too long for a side shrink together
 * (css-backgrounds-3 §5.5).
 */
export function getCornerRadii(
	element: Element,
	width: number,
	height: number,
): CornerRadii | null {
	const cell = getCellSize(element);
	const read = (corner: string): {x: number; y: number} => {
		const [across, down = across] = CSSValues.splitComponents(
			getComputedValue(element, `border-${corner}-radius`),
		);
		const measure = (radius: string, size: number, unit: number): number => {
			const percentage = CSSValues.parsePercentage(radius);
			return percentage === null
				? (CSSValues.parsePixels(radius) ?? 0) / unit
				: (percentage / 100) * size;
		};
		return {
			x: measure(across, width, cell.width),
			y: measure(down, height, cell.height),
		};
	};
	const radii = {
		topLeft: read("top-left"),
		topRight: read("top-right"),
		bottomRight: read("bottom-right"),
		bottomLeft: read("bottom-left"),
	};
	const {topLeft, topRight, bottomRight, bottomLeft} = radii;
	const corners = Object.values(radii);
	if (corners.every((radius) => !(radius.x > 0 && radius.y > 0))) {
		return null;
	}
	const shrink = Math.min(
		1,
		width / (topLeft.x + topRight.x),
		width / (bottomLeft.x + bottomRight.x),
		height / (topLeft.y + bottomLeft.y),
		height / (topRight.y + bottomRight.y),
	);
	for (const radius of corners) {
		radius.x *= shrink;
		radius.y *= shrink;
	}
	return radii;
}

// Returns "round" if the radius is nonzero on BOTH axes, since browsers draw
// a square corner otherwise. A cell grid has only one size of curve.
function getRoundedCorner(
	element: Element,
	corner: string,
): "round" | undefined {
	const radii = CSSValues.splitComponents(
		getComputedValue(element, `border-${corner}-radius`),
	);
	let any = false;
	for (let index = 0; index < radii.length; index++) {
		const radius = radii[index];
		if (radius === "") {
			continue;
		}
		if (
			!((CSSValues.parsePixels(radius) ??
				CSSValues.parsePercentage(radius) ??
				0) > 0)
		) {
			return undefined;
		}
		any = true;
	}
	return any ? "round" : undefined;
}

// Uses the COMPUTED list-style-type instead of the parent's tag name. A ul
// can be decimal, an ol disc, and either can be none.
function getListMarker(listItem: Element, listParent: ListParent): string {
	const listStyleType = getComputedValue(listItem, "list-style-type");

	if (!listStyleType || listStyleType === "none") {
		return "";
	}

	const bullet = CSSValues.getBulletMarker(listStyleType);
	if (bullet) {
		return bullet;
	}

	if (CSSValues.isCounterStyle(listStyleType)) {
		const ordinal = getListNumbering(listParent).ordinals.get(listItem);
		if (ordinal === undefined) {
			return "";
		}
		return `${CSSValues.formatOrdinal(ordinal, listStyleType)}.`;
	}

	return "";
}

// What an element's values are filed under for the custom properties that an
// @property rule keeps from inheriting.
const UNINHERITED = {} as StyleGroup<Record<string, string>>;

function readUninherited(
	slots: Slots<StyleDeclaration>,
	property: string,
): string {
	const values = slots.resolved;
	const known = values.getGroup(UNINHERITED)?.[property];
	if (known !== undefined) {
		return known;
	}
	const cuts = substitutionCuts;
	const value = resolveBaseValue(slots, property);
	if (cuts === substitutionCuts) {
		let group = values.getGroup(UNINHERITED);
		if (group === undefined) {
			group = Object.create(null) as Record<string, string>;
			values.setGroup(UNINHERITED, group);
		}
		group[property] = value;
	}
	return value;
}

// Returns the cascade's value before any running transition overrides it
// (the after-change style). Interpolated values change every frame and must
// never be memoized here.
function readBaseValue(
	slots: Slots<StyleDeclaration>,
	property: string,
): string {
	const place = propertyPlaces.get(property);
	const own = place === undefined || OWN_PLACES === -1
		? isOwnProperty(property)
		: place < OWN_PLACES;
	const values = slots.resolved;
	let value: string | undefined;
	if (own) {
		value = getOwnValue(slots, property);
	} else if (place === undefined) {
		// An element that declares no custom property shares its parent's map,
		// so a value that doesn't inherit can't be kept there.
		if (getRegistration(slots, property)?.inherits === false) {
			return readUninherited(slots, property);
		}
		value = values.custom?.[property];
	} else {
		value = values.getPlaced(place);
	}
	if (value === undefined) {
		const cuts = substitutionCuts;
		value = resolveBaseValue(slots, property);
		if (cuts === substitutionCuts) {
			if (own) {
				setOwnValue(slots, property, value);
			} else {
				// A custom property's map can be the parent's too, whose value is
				// not the one a transition is changing.
				if (place === undefined && slots.cascade?.activeTransitions.size) {
					values.detachCustom();
				}
				values.set(property, value);
			}
		}
	}
	return value;
}

// Resolves a value that isn't memoized. This is separate from the lookup,
// which runs on every read, because a closure there would make each call
// allocate a scope.
function resolveBaseValue(
	slots: Slots<StyleDeclaration>,
	property: string,
): string {
	const longhands = CSSValues.getLonghands(property);
	valueDepth++;
	try {
		return longhands
			? CSSValues.resolveShorthand(property, longhands, (longhand) =>
				slots.baseValue(longhand),
			)
			: getAbsolutizedValue(slots, toPhysicalProperty(slots, property));
	} finally {
		valueDepth--;
	}
}

// One selector of a style rule, compiled, with the rule's declarations and
// its place in the cascade. A CSSStyleRule with n selectors makes n of these.
export class ParsedCSSRule {
	// Compiled once at parse, against the sheet's declared namespaces. It is
	// relative to a scoping root, as in `@scope { > .a { } }`. Outside an
	// @scope, a selector starting with a combinator matches nothing, so no rule
	// is made for it. Rules are always matched with this and never with their
	// text.
	declare selector: CompiledSelector;

	declare block: CSSValues.DeclarationBlock;

	// The cascade ORIGIN, which ranks above specificity. Every author rule
	// beats every UA rule, so `input::placeholder { color }` beats the UA
	// sheet's gray even though the UA selector is more specific.
	declare origin: "ua" | "author";

	// What a shadow tree's rule can match, or null for a document rule. Trees
	// with the same sheets share their rules, so except for "beyond" the tree is
	// read from the element: the one it is in, it hosts or its parent hosts.
	declare reach: RuleReach | null;
	// The shadow tree of a rule that isn't shared. A "beyond" rule is copied
	// for each tree, and so is any rule that elements are looked up from.
	declare scope?: Node;

	// The document sheet that holds this rule, directly or through an @import.
	// Used to order document rules that tie in the cascade.
	declare documentSheet?: CSSStyleSheet;
	// The position in its sheet of the rule this came from.
	declare order?: number;

	// The path of the @layer around the rule, as in Cascade.layerPaths. Null for
	// a rule in no layer.
	declare layer: string | null;

	// The layer's position in declaration order. Unlayered rules rank last, so
	// they win the normal cascade. Set once all layers are known.
	declare layerRank: number;

	// The @scope conditions around the rule, outermost first. Absent for a rule
	// outside any @scope, which applies everywhere.
	declare scopes?: readonly CSSValues.ScopeCondition[];

	// Null until a class change asks for them.
	declare classTests: ClassTests | null;
	// See getRuleId. 0 until one is given.
	declare id: number;

	constructor(
		selector: CompiledSelector,
		block: CSSValues.DeclarationBlock,
		origin: "ua" | "author",
		reach: RuleReach | null,
	) {
		this.selector = selector;
		this.block = block;
		this.origin = origin;
		this.reach = reach;
		this.layerRank = 0;
	}
}

// Few rules hold these, so the rest read them here.
defineDefaults(ParsedCSSRule, {
	scope: undefined,
	documentSheet: undefined,
	order: undefined,
	layer: null,
	scopes: undefined,
	classTests: null,
	id: 0,
});

// "own" matches elements in the rule's tree, "host" the tree's host, and
// "slotted" the host's children in the tree's slots. "beyond" is any other:
// `::part()` and `:is(:host, .a)`.
export type RuleReach = "own" | "host" | "slotted" | "beyond";

// The parts of a matched rule that the cascade reads. A presentational hint
// has these but no selector or layer.
type CascadedRule = Pick<
	ParsedCSSRule,
	"block" | "origin" | "layerRank" | "reach" | "scope" | "id"
>;

// Returns the pseudo-element the rule styles, named as in getComputedStyle(),
// such as `::before` or `::part(label)`. This includes pseudo-elements the
// engine makes no box for, because a rule for `::highlight(x)` must still be
// visible through getComputedStyle.
function getPseudoElement(rule: ParsedCSSRule): string | undefined {
	const pseudo = getComplex(rule).pseudoElement;
	if (pseudo === null) {
		return undefined;
	}
	return pseudo.argument === null
		? `::${pseudo.name}`
		: `::${pseudo.name}(${pseudo.argument})`;
}

// Returns the tag the rule's subject requires, used to reject most elements
// without running the selector engine. Returns undefined if any element could
// match, or if the subject selects through a pseudo-element, since its names
// then describe another element.
function getSubjectTag(rule: ParsedCSSRule): string | undefined {
	return getRuleFiling(getComplex(rule)).subjectTag;
}

function isScopeRootMatch(
	element: Element,
	condition: CSSValues.ScopeCondition,
	outer: Element | null,
): boolean {
	if (condition.roots === null) {
		return element === condition.owner;
	}
	// Match relative to the enclosing scope's root, which is what `:scope`
	// refers to.
	return outer
		? condition.rootsInOuter.some((root) => isSelectedBy(element, root, outer))
		: condition.roots.some((root) => isSelectedBy(element, root, element));
}

// Whether an element is inside the root with no scoping limit in between. The
// root is always in its own scope.
function isInScope(
	element: Element,
	root: Element,
	condition: CSSValues.ScopeCondition,
): boolean {
	let node: Element | null = element;
	for (; node && node !== root; node = getParentElement(node)) {
		if (condition.limits.some((limit) => isSelectedBy(node!, limit, root))) {
			return false;
		}
	}
	return node === root;
}

// Matches a compiled selector against an element. The cascade types nodes as
// platform interfaces and the matcher uses this DOM's own classes. They are
// the same objects, so they are cast here.
function isSelectedBy(
	element: Element,
	selector: CompiledSelector | CompiledCompound,
	scope: Node,
	shadow: Node | null = null,
): boolean {
	const state = createElementMatchState(element, scope, shadow);
	const subject = element as unknown as DOMElement;
	return Array.isArray(selector)
		? matchesCompiled(subject, selector, state)
		: matchesCompound(subject, selector, state);
}

// The state to match selectors against an element with, which keeps what is
// worked out in the cascade's stores.
function createElementMatchState(
	element: Element,
	scope: Node,
	shadow: Node | null,
): MatchState {
	const cascade = documentCascades.get(getOwnerDocument(element) as object);
	return createMatchState({
		scope: scope as unknown as DOMNode,
		shadow: shadow as DOMNode | null,
		hasResults: cascade === undefined
			? null
			: (cascade.hasResults ??= new AnswerStore()),
		asked: cascade === undefined ? null : cascade.asked,
		siblings: cascade === undefined
			? null
			: (cascade.siblingIndexesForMatching ??= new WeakMap()),
		filteredSiblings: cascade === undefined
			? null
			: (cascade.filteredSiblingsForMatching ??= new WeakMap()),
	});
}

const NO_RULES: readonly ParsedCSSRule[] = Object.freeze([]);

// Whether an element's marker is inside its box and so needs a node. An
// outside marker is painted in the gutter and has none.
function hasInsideMarker(cascade: Cascade, element: Element): boolean {
	const style = computedSlotsFor(cascade, element);
	return style.computedValue("display") === "list-item" &&
		(style.computedValue("list-style-position") || "outside") !== "outside";
}

// The pseudo-elements this engine creates nodes for.
const PSEUDO_ELEMENT_NAMES = ["::before", "::after", "::marker"];

// Whether an element could have pseudo-elements. Attaching looks up the
// element's rules, so skip it if no rule that could give it one names it and
// it has no existing pseudo-elements to update. Counters are built when a
// content value first reads them.
function mayHavePseudoElements(cascade: Cascade, element: Element): boolean {
	if (cascade.pseudoElementsPending) {
		return false;
	}
	const {generating, listItems} = getPseudoSubjects(cascade);
	return couldBeSubject(cascade, generating, element) ||
		couldBeSubject(cascade, listItems, element) ||
		pseudoElementCount(element) > 0 ||
		isListItemBlock(readInlineBlock(element));
}

// Whether one of the rules may match the element, going by its names.
function couldBeSubject(
	cascade: Cascade,
	subjects: RuleSubjects,
	element: Element,
): boolean {
	if (
		subjects.any ||
		hasKey(subjects.keys, element) ||
		(subjects.slotted &&
			getSlotOf(element as unknown as DOMElement) !== null) ||
		(hasAttributeByName(element, "part") &&
			(subjects.parts || isUAShadowTree(getRoot(element) as Node)))
	) {
		return true;
	}
	const shadow = subjects.hostSheets === null ? null : getShadowRoot(element);
	const tree = shadow === null ? undefined : cascade.trees.get(shadow);
	return tree !== undefined &&
		tree.kept.sheets.some((sheet) => subjects.hostSheets!.has(sheet));
}

// Marks an element whose ::before, ::after and ::marker may have to be
// attached, updated or removed. That is done once before the next layout,
// however many changes reach the element until then. While every element is
// due to be attached, none is marked.
function attachPseudoElementsToElement(
	cascade: Cascade,
	element: Element,
): void {
	dropPseudoDeclared(cascade, element);
	if (!cascade.pseudoElementsPending) {
		(cascade.pseudoWaiting ??= new Map()).set(element, true);
	}
}

// Marks only the ::marker. A restyle that leaves ::before and ::after
// unchanged still needs this, because the marker depends on the inherited
// list-style-position.
function attachMarkerToElement(cascade: Cascade, element: Element): void {
	if (cascade.pseudoElementsPending) {
		return;
	}
	const waiting = (cascade.pseudoWaiting ??= new Map());
	if (!waiting.has(element)) {
		waiting.set(element, false);
	}
}

// Attaches, updates or removes the pseudo-elements that wait. Reading a style
// can add more, which are visited too.
function attachWaitingPseudoElements(cascade: Cascade): void {
	const waiting = cascade.pseudoWaiting;
	if (waiting === null) {
		return;
	}
	for (const [element, all] of waiting) {
		waiting.delete(element);
		renumberIfChanged(
			cascade,
			getParentNode(element as unknown as DOMNode) as ListParent | null,
		);
		// It can have moved to a frame's document since it was marked.
		if (
			!element.isConnected ||
			getOwnerDocument(element) !== cascade.document ||
			!mayHavePseudoElements(cascade, element)
		) {
			continue;
		}
		// Only a rule gives an element a ::before or ::after.
		if (
			all &&
			(pseudoElementCount(element) > 0 ||
				couldBeSubject(cascade, getPseudoSubjects(cascade).generating, element))
		) {
			for (const type of ["::before", "::after"]) {
				attachPseudoElementToElementForType(cascade, element, type);
			}
		}
		attachPseudoElementToElementForType(cascade, element, "::marker");
	}
	cascade.pseudoWaiting = null;
}

const FOCUS_STATES = ["focus", "focus-within", "focus-visible"];
const FOCUS_WITHIN = ["focus-within"];

function isListElement(element: Element): boolean {
	const name = getHTMLLocalName(element);
	return name === "ul" || name === "ol";
}

function isStyleElement(element: Element): boolean {
	return getHTMLLocalName(element) === "style";
}

// Whether an HTML element of this name is among the node's descendants.
function holdsElement(top: DOMNode, name: string): boolean {
	for (
		let next = nextInTree(top, top); next !== null; next = nextInTree(next, top)
	) {
		if (
			getNodeType(next) === ELEMENT_NODE &&
			getHTMLLocalName(next as unknown as Element) === name
		) {
			return true;
		}
	}
	return false;
}

// Whether a mutation can change a list's gutter. The list's padding-left
// depends on its items' markers and their numbers. Only the NEAREST list is
// affected. TODO(box-tree): the gutter is a layout question answered here in
// the cascade. Computing it during block layout would remove this.
function mutationChangesListItems(mutation: MutationRecord): boolean {
	const target = mutation.target;
	if (
		getNodeType(target) === ELEMENT_NODE && isListElement(target as Element)
	) {
		return true;
	}
	for (const list of [getAddedNodes(mutation), getRemovedNodes(mutation)]) {
		for (const node of list) {
			if (getNodeType(node) !== ELEMENT_NODE) {
				continue;
			}
			if (
				getHTMLLocalName(node as Element) === "li" ||
				holdsElement(node as unknown as DOMNode, "li")
			) {
				return true;
			}
		}
	}
	return false;
}

// What the last full parse found in the rules, so hot paths don't have to
// walk them. Each full parse replaces it.
interface RuleSummary {
	// What each tree's sibling selectors can reach, keyed by the document or
	// shadow root whose sheets declared them. A rule matches only in its own
	// tree (css-scoping-1 §3.3), so `* + *` in a shadow root restyles nothing
	// in the document.
	siblingRuleIndexes: Map<Node, SiblingRuleIndex>;
	uaSiblingRuleIndex: SiblingRuleIndex | undefined;
	// The parsed rules for each set of sheets held by shadow roots, kept while
	// a root holds the set and until any of its sheets change.
	rootRules: Map<string, RootRules>;
	// The rules of each of their sheets, which those sets share.
	sheetRules: Map<string, SheetRules>;

	// The keys whose change can affect an element's DESCENDANTS: those a
	// selector tests left of a combinator (`.editing .view`), and those on
	// rules that declare an inherited property. This may include extra keys,
	// which only make invalidation wider.
	reachingClasses: Set<string>;
	// The keys (`.class`, `#id`, `[attribute]`) tested by rules that declare
	// more than paint properties. Changing any other key can't affect layout.
	keysBeyondPaint: Set<string>;
	reachingIds: Set<string>;
	reachingAttributes: Set<string>;
	// Attributes tested on a compound whose other keys identify the elements it
	// can match. They are listed here instead of in reachingAttributes. Each
	// entry has the element's anchor and the subjects the rule can style under
	// it, or null if it can style any descendant.
	attributeReaches: Map<string, AttributeReach[]>;

	// Whether any of those keys is a STATE pseudo-class (`:checked ~`), which
	// depends on attributes not in the sets above. If so, a change to any state
	// attribute invalidates widely.
	reachingStates: boolean;
	// Whether any shadow tree's ScopeRules read across trees, and whether any
	// do so through :host-context().
	readsAcrossTrees: boolean;
	contextReadsSiblings: boolean;
	// Whether any author rule uses ::part().
	authorPartRules: boolean;
	// The shadow trees with a :has() inside a :host() or :host-context(), whose
	// anchors are in the host's tree.
	hasAcrossTrees: ScopeRules[];
	// The pseudo-classes whose change on an element can restyle its
	// descendants, because they are tested on a compound that isn't the subject
	// or on a rule that sets an inherited property. siblingPseudoClasses holds
	// those tested before a sibling combinator, which can restyle later
	// siblings.
	descendantPseudoClasses: Map<string, StateAnchor[]>;
	// Those tested on a rule's subject, whose change can restyle the element.
	ownPseudoClasses: Map<string, StateAnchor[]>;
	// For each class tested above a rule's subject, the subjects that rule can
	// style. Null if it can style any descendant, because its subject could be
	// any element or it sets an inherited property.
	classSubjects: Map<string, StateAnchor[] | null>;
	siblingPseudoClasses: Map<string, StateAnchor[]>;

	// Flags that let hot paths skip work, read together with the cascade's
	// pseudoRulesByType: whether any rule sets or uses counters, and whether an
	// author rule makes a list item.
	counterRulesExist: boolean;
	listItemRulesExist: boolean;
	// Whether an author rule may set list-style-position to anything but
	// outside. Only outside markers have no node.
	insideMarkerRulesExist: boolean;
	// Whether an author rule styles a ::marker, whose content can widen its
	// list's gutter.
	markerRulesExist: boolean;

	// Whether any rule is scoped. If so, sorting must also compare scope
	// proximity.
	scopedRulesExist: boolean;

	// The keys whose change on an element can change the content of a
	// DESCENDANT's ::before or ::after. These are the keys that rules which may
	// set content test outside their subject's own compound, as `.open
	// .x::before` tests `.open`. Each key is also stored in lowercase for
	// quirks-mode pages. Null if any key can, because a scoped rule's roots are
	// not checked here.
	pseudoContentKeys: Set<string> | null;
	// pseudoContentInputs holds the inherited values such a rule's content may
	// read: the custom properties in its var() references, `quotes` for a
	// quote, and `content` for content that inherits. inputKeys maps each one
	// to the keys of the rules that declare it, or null if they can't be
	// listed. customPropertyReads maps each custom property to the custom
	// properties its values reference.
	pseudoContentInputs: Set<string>;
	inputKeys: Map<string, Set<string> | null>;
	customPropertyReads: Map<string, Set<string>>;

	// What each tree's rules depend on, keyed by the document or shadow root
	// whose sheets declared them.
	scopeRules: Map<Node, ScopeRules>;
}

function createRuleSummary(): RuleSummary {
	return {
		siblingRuleIndexes: new Map(),
		uaSiblingRuleIndex: undefined,
		rootRules: new Map(),
		sheetRules: new Map(),
		reachingClasses: new Set(),
		keysBeyondPaint: new Set(),
		reachingIds: new Set(),
		reachingAttributes: new Set(),
		attributeReaches: new Map(),
		reachingStates: false,
		readsAcrossTrees: false,
		contextReadsSiblings: false,
		authorPartRules: false,
		hasAcrossTrees: [],
		descendantPseudoClasses: new Map(),
		ownPseudoClasses: new Map(),
		classSubjects: new Map(),
		siblingPseudoClasses: new Map(),
		counterRulesExist: false,
		listItemRulesExist: false,
		insideMarkerRulesExist: false,
		markerRulesExist: false,
		scopedRulesExist: false,
		pseudoContentKeys: new Set(),
		pseudoContentInputs: new Set(),
		inputKeys: new Map(),
		customPropertyReads: new Map(),
		scopeRules: new Map(),
	};
}

// The buttons that were empty when their used appearance was computed.
const blankAppearances = new WeakSet<Element>();

// The styles overwritten while a check styles from nothing, to put back after.
let displacedStyles: Map<Element, ComputedStyleSlots | null> | null = null;

function setComputedStyle(
	element: Element,
	style: ComputedStyleSlots | null,
): void {
	const slots = _(element as DOMElement);
	if (import.meta.litest) {
		if (displacedStyles !== null && !displacedStyles.has(element)) {
			displacedStyles.set(element, slots.computedStyle);
		}
	}
	slots.computedStyle = style;
}

/**
 * Each element's computed style, which the element itself holds. A style
 * counts only while it is of the cache's era, so a new cache starts out
 * empty.
 */
class StyleCache {
	declare readonly era: number;

	constructor(era: number) {
		this.era = era;
	}

	get(element: Element): ComputedStyleSlots | undefined {
		const style = _(element as DOMElement).computedStyle;
		return style !== null && style.era === this.era ? style : undefined;
	}

	has(element: Element): boolean {
		return this.get(element) !== undefined;
	}

	set(element: Element, style: ComputedStyleSlots): void {
		style.era = this.era;
		setComputedStyle(element, style);
	}

	delete(element: Element): void {
		if (this.has(element)) {
			setComputedStyle(element, null);
		}
	}
}

function clearStyleCache(cascade: Cascade): void {
	cascade.era = ++lastEra;
	cascade.computedStyleCache = new StyleCache(cascade.era);
}

export class Cascade {
	computedStyleCache: StyleCache;

	// The rule lists most recently shared by shareRuleList. The oldest is
	// replaced first.
	recentRuleLists: CascadedRule[][];
	nextRecentRuleList: number;

	// Changes when every style must be resolved again. A declaration stores the
	// era it was resolved in, or 0 once dropped, and its next read in another
	// era resolves it again.
	era: number;

	// The shadow roots whose sheets a parse must read. Nothing else tracks
	// them.
	shadowRoots: Set<ShadowRoot>;

	// The shared tables for root elements. A full parse replaces it: every key
	// contains rule ids, which a parse renews, so nothing under the old map can
	// be found again.
	sharedRoot: Map<string, ResolvedValues>;
	// Null until a lookup builds it from parsedRules.
	ruleIndex: RuleIndex | null;
	// Tokens for the values parents pass down, keyed by those values. Cleared
	// with sharedRoot, and when a shadow tree's sheets change, so the tables
	// under them are freed too.
	passedTokens: Map<string, PassedToken>;
	// The ancestor filter shared by each element's children, keyed by the
	// element. All are dropped when the tree changes. A class or id change
	// drops only the filters under that element.
	ancestorFilters: WeakMap<Element, Uint32Array>;
	// The last filter made, which the next element often makes again: one
	// list item or table cell after another.
	lastFilter: Uint32Array;
	// Each element's few, by the pseudo-element each is for.
	pseudoElementStyleCache: WeakMap<Element, PseudoStyleDeclaration[]>;

	// What the matching rules declare for each element's pseudo-elements, by
	// type. Dropped with the element's style.
	pseudoDeclared: Map<string, WeakMap<Element, PseudoMatch>>;
	// The declarations of pseudo-element rules, combined, by the ids of their
	// blocks, and the direction if one is flow-relative.
	combinedDeclarations: Map<string, PseudoMatch>;

	// The document's rules, in cascade order. Shadow trees' rules are in
	// `trees`.
	parsedRules: ParsedCSSRule[];
	// Each shadow tree's rules, in the order the trees were read. Trees share
	// the rules of a sheet that several of them hold, and its index.
	trees: Map<ShadowRoot, TreeRules>;
	// How many trees have been read. Used to number the next one.
	treesRead: number;
	// How many of their sheets have been indexed. Used to number the next one.
	sheetsFiled: number;
	// The shadow trees whose own sheets declare any rules.
	scopedTrees: WeakSet<Node>;
	stylesheetsDirty: boolean;
	parsing: boolean;
	// Whether every rule has been parsed again since the boxes were last built
	// from the root.
	boxesPredateParse: boolean;
	// Whether a sheet was edited through the CSSOM since the last layout.
	sheetsEdited: boolean;
	// Rules inserted since the last parse, which can be parsed on their own.
	appendedRules: CSSRule[];
	// Shadow roots registered or changed since styles were last read, parsed
	// together at the next read. Parsing each on its own merged its rules into
	// every other root's, and a feed adding posts of a hundred components each
	// did that a hundred times.
	rootsPending: Set<ShadowRoot> | null;
	// Whether a batch of mutation records is being handled, and whether the
	// :has() results have already been cleared for it. Elements restyled in the
	// same batch can then share new results.
	batching: boolean;
	answersCurrent: boolean;
	// Elements added in this batch that are marked and have no style yet, along
	// with everything under them. Marking them again would do nothing. Null as
	// soon as one of them gets a style.
	unstyledArrivals: Set<Element> | null;
	unsettled: Map<Element, UnsettledStyle>;
	// Elements with no unsettled style on them or above them, so reading a
	// style doesn't have to walk to the root to check. Reset when a flat-tree
	// parent changes or a style is left unsettled.
	clearAbove: WeakSet<Element> | null;
	// What tests record about matching, or null. Used only in tests.
	declare trace: MatchTrace | null;
	// Whether a read is being checked against a style computed from scratch.
	// Used only in tests.
	declare checkingRead: boolean;
	// How many style replacements are in progress. Only a replacement may
	// overwrite an existing style. Used only in tests.
	declare replacing: number;
	// The places read by the last match of an element's rules. Used only in
	// tests.
	declare placesRead: number;
	// Counts the writes to the document. Each mutation record stores the count
	// at its write, and each style the count when it was made.
	revision: number;
	// The revision of the earliest write among the records being handled, or of
	// the state change being handled. Infinity otherwise. A style made at or
	// after it may already reflect the change, so it can't be used as the style
	// from before.
	changedSince: number;
	// The position of each document sheet rule in its sheet. Later rules have
	// greater numbers.
	ruleOrders: WeakMap<CSSRule, number>;
	lastOrder: number;
	// Every element with a pseudo-element node, so a sheet change can update
	// them without walking the document.
	pseudoHosts: Set<Element>;
	// Whether attaching every element's pseudo-elements is deferred until the
	// first layout pass.
	pseudoElementsPending: boolean;
	// The elements whose pseudo-elements are to be attached again before the
	// next layout. False if only the ::marker is.
	pseudoWaiting: Map<Element, boolean> | null;
	summary: RuleSummary;

	// Pseudo-element rules by type. Attaching pseudo-elements and initializing
	// counters both build full computed-style declarations per element per
	// mutation, which a document with no such rules shouldn't pay for. With the
	// summary's flags, this lets hot paths decide whether any rule could apply
	// with a few matches() calls.
	pseudoRulesByType: Map<string, ParsedCSSRule[]>;
	// The same for the rules the trees share, which have no scope and so can't
	// be matched. Null until read after a tree comes or goes.
	treePseudoRules: Map<string, ParsedCSSRule[]> | null;
	// Elements whose generated content reads a counter, with the content and
	// resulting text of each such pseudo-element. When one element changes a
	// counter, the content of others can be renumbered without anything
	// restyling them. A change forgets the counts after it in tree order, and
	// adds the later elements that read a changed counter to staleCounterUsers.
	// After a few such changes it sets countersStale instead, and everything is
	// counted again. Only elements whose text then differs are restyled.
	counterUsers: Map<Element, Map<string, CounterRead>>;

	// The parents of elements with an inside marker, now or before, and the
	// numbers their markers were given.
	markerParents: WeakMap<object, ListNumbering> | null;
	staleCounterUsers: Set<Element>;
	// The counter names a full recount can change, or null for every name.
	staleCounterNames: Set<string> | null;
	countsForgotten: number;
	countersStale: boolean;
	// Each element's counters at the start and end of its subtree, the inputs
	// they were computed from, and whether any counting has been done.
	counterSets: WeakMap<Element, CounterStart>;
	counterEnds: WeakMap<Element, CounterEnd>;
	counterKeys: WeakMap<Element, CounterKey>;
	countersCounted: boolean;
	// Elements restyled since the counts were made. Their inputs are compared
	// with counterKeys before the counts are read again.
	uncheckedCounters: Set<Element>;
	// The flat-tree elements walked for counting, kept until a node moves.
	flatTree: FlatElementTree | null;
	// Each list's items and their numbers, dropped when its items, their
	// display or its numbering attributes change.
	listNumberings: WeakMap<ListParent, ListNumbering>;

	// The subtrees that left the document with their styles, by their top, and
	// what each needs to be the same to have them back. Null until one leaves.
	departures: WeakMap<Element, Departure> | null;
	// The revision at which what is under an element was last restyled, by that
	// element. What had left by then missed it.
	restyledUnder: WeakMap<Element, number>;
	// The revision of the last change that can restyle anything, and that what
	// had left by then missed.
	missedAt: number;
	// The rules each shadow tree had when it left.
	departedRules: WeakMap<ShadowRoot, RootRules>;
	// The shadow trees that came back in this batch with their styles.
	returnedRoots: Set<ShadowRoot> | null;
	// The document's sheets during this batch, once a returning subtree asks.
	batchSheets: CSSStyleSheet[] | null;
	// The document's sheets before they last changed, and the revisions of that
	// change and the one before it.
	earlierSheets: CSSStyleSheet[] | null;
	sheetsChangedAt: number;
	earlierSheetsChangedAt: number;

	// The document's own sheets in order, as of the last parse, or null before
	// the first one. A style element added since is read on the next style
	// computation, so a sheet appended right before the first paint applies
	// even with no MutationObserver attached.
	documentSheets: CSSStyleSheet[] | null;

	// Whether anything has ever declared a transition. Once set it is never
	// cleared. A document with no transitions pays only two checks per style
	// change event. Snapshots are in a WeakMap, and only elements with RUNNING
	// transitions are in the strong map that each tick iterates.
	transitionsExist: boolean;
	transitionSnapshots: WeakMap<Element, Map<string, Map<string, string>>>;

	// A dropped declaration's resolved values, kept as the before-change style
	// for a transition declared and retargeted in one style change, which the
	// snapshot can't cover. These are the original tables instead of copies,
	// which is safe because the declaration gets a new table when it
	// re-resolves.
	transitionFallback: WeakMap<Element, DroppedValues[]>;

	// The styles dropped by each drop of the whole cache, newest first. A
	// rebuilt style takes its transitions' before-change values from here,
	// which removes its entry. A new drop discards older ones once a layout
	// pass has finished since, because that pass rebuilt every rendered style.
	droppedStyles: DroppedStyles[];

	activeTransitions: Map<
		Element,
		Map<string, Map<string, CSSValues.RunningTransition>>
	>;

	// Elements with no running transition on them or above them. Reset when a
	// transition starts or a node moves.
	steadyElements: WeakMap<Element, true>;

	// The timeline time that reads in the current frame interpolate at.
	transitionClock: number;
	transitionTimer: ReturnType<typeof setTimeout> | null;
	transitionEvents: QueuedTransitionEvent[];
	transitionFlushQueued: boolean;

	// These don't change for the window's lifetime, so they are stored
	// directly.
	document: Document;
	window: Window;
	layout: Layout;

	flushing: boolean;

	// Used values measured since the last flush. They are stored here instead
	// of on the declarations so a cascade rebuild can drop them all at once.
	usedValues: WeakMap<object, Map<string, string>>;

	// `:has()` results. They go stale whenever computed styles do, so they are
	// dropped wherever a computed style is.
	hasResults: AnswerStore | null;

	// The index of each element child, by parent, for selectors that count
	// siblings. Kept until the tree changes, because otherwise every element's
	// index would be counted through its siblings each time.
	siblingIndexesForMatching: SiblingIndexes | null;
	// The siblings matched by each `of S` list. Dropped on any change, since an
	// attribute change can alter them.
	filteredSiblingsForMatching: FilteredSiblingIndexes | null;

	// Each element's last answers for :has() arguments and for selector heads
	// that store answers. If a change leaves every answer the same, nothing is
	// restyled for them.
	asked: AnswerStore;

	// Set by the layout engine when geometry changes and used values go stale.
	usedStale: boolean;

	// Each control's used appearance under the current styles: native, devolved
	// or primitive.
	usedAppearances: WeakMap<Element, UsedAppearance>;
	// The direction each `dir=auto` element had when its rules were matched,
	// which its text decides. Null until there is one.
	autoDirections: WeakMap<Element, "ltr" | "rtl"> | null;
	// The controls whose appearance is being computed. Rules that test the
	// appearance don't match them yet.
	resolvingAppearances: Set<Element>;
	// The previous appearance of each control restyled since the last layout,
	// compared with the new one once styles have settled. appearancesBefore
	// holds the previous appearances of all controls if every style was
	// dropped.
	// It is null for a button that gained or lost its content, which restyles
	// whatever its appearance.
	staleAppearances: Map<Element, UsedAppearance | null>;
	appearancesBefore: WeakMap<Element, UsedAppearance> | null;
	// The page color that a button's background was last compared with, or null
	// if none was.
	comparedPageColor: string | null;
	// The result of each media condition the rules were parsed under, and
	// whether any style has read the viewport's size.
	mediaResults: Map<string, boolean>;
	viewportRead: boolean;
	noteViewportRead: () => void;

	// Every cascade layer's path, in the order it was first declared, with the
	// path of the layer it is in. A path is the names from the outermost in,
	// joined by a NUL, which no name has.
	layerPaths: Map<string, string>;
	anonymousLayers: number;
	// The page's @property rules by name, or null if it has none.
	registrations: Map<string, CSSPropertyRule> | null;

	// The rank of an unlayered rule, which comes after every layer.
	unlayeredRank: number;

	// Which elements could need a pseudo-element, or null until computed.
	pseudoSubjects: PseudoSubjects | null;

	userAgentStyles: UserAgentStyles;

	constructor(
		window: Window,
		layout: Layout,
		userAgentStyles: UserAgentStyles,
	) {
		this.era = ++lastEra;
		this.computedStyleCache = new StyleCache(this.era);
		this.recentRuleLists = [];
		this.nextRecentRuleList = 0;
		this.shadowRoots = new Set<ShadowRoot>();
		this.sharedRoot = new Map();
		this.ruleIndex = null;
		this.passedTokens = new Map();
		this.ancestorFilters = new WeakMap();
		this.lastFilter = EMPTY_FILTER;
		this.pseudoElementStyleCache = new WeakMap();
		this.pseudoDeclared = new Map();
		this.combinedDeclarations = new Map();
		this.parsedRules = [];
		this.trees = new Map();
		this.treesRead = 0;
		this.sheetsFiled = 0;
		this.scopedTrees = new WeakSet();
		this.stylesheetsDirty = false;
		this.boxesPredateParse = false;
		this.sheetsEdited = false;
		this.appendedRules = [];
		this.rootsPending = null;
		this.batching = false;
		this.answersCurrent = false;
		this.unstyledArrivals = null;
		this.unsettled = new Map();
		this.clearAbove = null;
		if (import.meta.litest) {
			this.trace = createMatchTrace();
			this.checkingRead = false;
			this.replacing = 0;
			this.placesRead = 0;
		}
		this.departures = null;
		this.restyledUnder = new WeakMap();
		this.missedAt = 0;
		this.departedRules = new WeakMap();
		this.returnedRoots = null;
		this.batchSheets = null;
		this.earlierSheets = null;
		this.sheetsChangedAt = 0;
		this.earlierSheetsChangedAt = 0;
		this.revision = 0;
		this.changedSince = Infinity;
		this.ruleOrders = new WeakMap();
		this.lastOrder = 0;
		this.parsing = false;
		this.pseudoHosts = new Set();
		this.pseudoElementsPending = false;
		this.pseudoWaiting = null;
		this.summary = createRuleSummary();
		this.pseudoRulesByType = new Map<string, ParsedCSSRule[]>();
		this.treePseudoRules = null;
		this.counterUsers = new Map();
		this.markerParents = null;
		this.staleCounterUsers = new Set();
		this.staleCounterNames = new Set();
		this.countsForgotten = 0;
		this.countersStale = false;
		this.counterSets = new WeakMap();
		this.counterEnds = new WeakMap();
		this.counterKeys = new WeakMap();
		this.countersCounted = false;
		this.uncheckedCounters = new Set();
		this.flatTree = null;
		this.listNumberings = new WeakMap();
		this.asked = new AnswerStore();
		// The first read parses the sheets. The document has no size until it is
		// attached, so a parse here would be done again.
		this.documentSheets = null;
		this.flushing = false;
		this.usedValues = new WeakMap();
		this.hasResults = null;
		this.siblingIndexesForMatching = null;
		this.filteredSiblingsForMatching = null;
		this.usedStale = true;
		this.usedAppearances = new WeakMap();
		this.pseudoSubjects = null;
		this.autoDirections = null;
		this.resolvingAppearances = new Set();
		this.staleAppearances = new Map();
		this.appearancesBefore = null;
		this.comparedPageColor = null;
		this.mediaResults = new Map();
		this.viewportRead = false;
		this.noteViewportRead = () => {
			this.viewportRead = true;
		};
		this.layerPaths = new Map();
		this.anonymousLayers = 0;
		this.registrations = null;
		this.unlayeredRank = 0;
		this.transitionsExist = false;
		this.transitionSnapshots = new WeakMap();
		this.transitionFallback = new WeakMap();
		this.droppedStyles = [];
		this.activeTransitions = new Map();
		this.steadyElements = new WeakMap();
		this.transitionClock = 0;
		this.transitionTimer = null;
		this.transitionEvents = [];
		this.transitionFlushQueued = false;
		this.window = window;
		this.layout = layout;
		this.document = window.document;
		this.userAgentStyles = userAgentStyles;
		userAgentStyles.cascades.add(this);

		documentCascades.set(this.document, this);
		installWindowMembers(this);
	}

	registerShadowRoot(root: ShadowRoot): void {
		if (this.shadowRoots.has(root)) {
			return;
		}
		this.shadowRoots.add(root);
		if (!root.isConnected) {
			// Nothing may change on the page to release it, if it stays outside.
			releaseLater(root, this.document);
			queueMicrotask(() => releaseDeparted(this));
		}
		noteShadowHost(this, root.host);
		// Sync only this root. Rebuilding every sheet for each UA shadow tree
		// made a document with n of them reparse everything n times.
		syncShadowRoot(this, root);
	}

	// Called when a node joins or leaves a parent, or is assigned to a slot.
	flatParentChanged(): void {
		this.clearAbove = null;
	}

	/**
	 * Notes a change the cascade gets no record of. It matters outside the
	 * document, and in a shadow tree that is back in it but not observed again
	 * yet.
	 */
	changedUnrecorded(node: Node): void {
		if (node.isConnected) {
			const root = getRoot(node) as Node;
			if (
				!isShadowRoot(root) ||
				isUAShadowTree(root) ||
				this.shadowRoots.has(root)
			) {
				return;
			}
		}
		this.changedAway(node);
	}

	/**
	 * Notes that a subtree leaving the document, or outside it, can't keep the
	 * styles it left with.
	 */
	changedAway(node: Node): void {
		// The nearest element with a style stands for the subtree.
		for (let at: Node | null = node; at !== null;) {
			if (getNodeType(at) === ELEMENT_NODE) {
				const style = this.computedStyleCache.get(at as Element);
				if (style !== undefined) {
					style.madeAt = Infinity;
					return;
				}
			}
			at = isShadowRoot(at) ? at.host as Element : at.parentNode;
		}
	}

	/** Notes that the element :target matches changed. */
	targetChanged(): void {
		this.missedAt = this.revision;
	}

	/** Restyles a select, which is as wide as its longest option. */
	optionsChanged(select: Element): void {
		this.handleAsOneChange(() => markStale(this, select));
	}

	/** Restyles a node slot.assign() moved, which no record says. */
	slotReassigned(node: Node): void {
		this.changedAway(node);
		if (node.isConnected && getNodeType(node) === ELEMENT_NODE) {
			this.handleAsOneChange(() => restyleSlotted(this, node as Element));
		}
	}

	// Called when a slot's assigned nodes change, since they now inherit
	// through it.
	slotsChanged(): void {
		noteFlatTreeChange(this);
	}

	// Reads a root's sheets again. A declarative shadow root, for example, is
	// filled with content after it registers, so registration didn't see its
	// sheets.
	syncShadowRoot(root: ShadowRoot): void {
		if (this.shadowRoots.has(root)) {
			syncShadowRoot(this, root);
		} else {
			this.registerShadowRoot(root);
		}
	}

	getComputedValue(element: Element, property: string): string {
		return getComputedValue(element, property);
	}

	getBoxModel(element: Element): CSSValues.BoxModel {
		return getBoxModel(element);
	}

	// Restyles every element whose state was moved by one change. Restyling one
	// element can rebuild another's style before its turn, and a style made
	// since the change began must not be treated as the style from before it.
	handleAsOneChange(restyle: () => void): void {
		if (this.batching || this.changedSince !== Infinity) {
			restyle();
			return;
		}
		this.changedSince = ++this.revision;
		try {
			restyle();
		} finally {
			this.changedSince = Infinity;
		}
	}

	// Invalidates styles after a focus move. Focus is not a mutation, so
	// nothing else does this. The cached declarations of the two elements hold
	// rules matched BEFORE the move, so a :focus rule would never start or stop
	// applying.
	handleFocusChange(...elements: Array<Element | null>): void {
		// Every flat-tree ancestor can depend on focus (:focus-within,
		// :host(:focus)), so the whole chain goes stale together.
		const changed = new Set<Element>();
		for (const element of elements) {
			for (
				let node: Element | null = element; node; node = flatParentElement(node)
			) {
				changed.add(node);
			}
		}
		// Ancestors only change :focus-within, except that a shadow host also
		// matches :focus while its tree has focus. Go outermost first, so one
		// scan for :host-context() covers the elements below it.
		const contextScans = new Set<Element>();
		this.handleAsOneChange(() => {
			for (const node of [...changed].reverse()) {
				invalidateForState(
					this,
					node,
					elements.includes(node) || getShadowRoot(node) !== null
						? FOCUS_STATES
						: FOCUS_WITHIN,
					contextScans,
				);
			}
			if (FOCUS_STATES.some((state) => hasStateRules(this, state))) {
				restyleHasStateAnchors(this, changed);
			}
		});
		if (import.meta.litest) {
			if (this.trace !== null) {
				const traced = getTracedStateChanges(this.trace, changed, FOCUS_STATES);
				for (const change of traced) {
					// The focus had already moved when the cascade was notified.
					change.at = Infinity;
					if (
						!elements.includes(change.node as Element) &&
						getShadowRoot(change.node as Element) === null
					) {
						change.reads = new Set([":focus-within"]);
					}
				}
				this.trace.unchecked.push(...traced);
			}
		}
	}

	// Restyles for a state change that has no mutation record, such as a
	// checkbox being checked, a custom element being defined or a popover being
	// shown. `states` names the pseudo-classes that depend on it. A rule can
	// test the state on the element itself, on an ancestor of its subject, or
	// before a sibling combinator, so the element's subtree and later siblings
	// restyle. If a rule tests it inside :has(), the anchors it reaches
	// restyle.
	handleStateChange(element: Element, states: readonly string[]): void {
		// No sheet has been read, so nothing has a style.
		if (this.documentSheets === null) {
			return;
		}
		let traced: TracedChange[] | null = null;
		if (import.meta.litest) {
			if (this.trace !== null) {
				traced = getTracedStateChanges(this.trace, [element], states);
				for (const change of traced) {
					change.at = Infinity;
				}
			}
		}
		this.handleAsOneChange(() => {
			invalidateForState(this, element, states);
			if (states.some((state) => hasStateRules(this, state))) {
				restyleHasStateAnchors(this, [element]);
			}
		});
		// No mutation record describes the change, so tell layout here that a
		// frame is needed. The restyled elements report which rows to repaint.
		this.layout.invalidateFrame(false);
		if (import.meta.litest) {
			if (traced !== null) {
				this.trace!.unchecked.push(...traced);
			}
		}
	}

	// A text control's value, which no mutation record describes, is the text
	// its own `dir=auto` reads.
	handleValueChange(element: Element): void {
		if (hasNewAutoDirection(this, element)) {
			this.handleStateChange(element, ["dir"]);
			this.handleAsOneChange(() => invalidateSubtree(this, element));
		}
	}

	// Restyles for a hover change, as handleFocusChange does for focus, but
	// only for elements in one of the two flat-tree chains. Their shared
	// ancestors were hovered before and still are. `apply` changes the hover
	// state, and is called before anything is restyled.
	handleHoverChange(
		previous: Element | null,
		next: Element | null,
		apply: () => void,
	): void {
		chainStateChange(this, previous, next, "hover", apply);
	}

	// Does the same for the element a mouse button is held down on, which is
	// :active along with its ancestors.
	handleActiveChange(
		previous: Element | null,
		next: Element | null,
		apply: () => void,
	): void {
		chainStateChange(this, previous, next, "active", apply);
	}

	handleMutations(mutations: MutationRecord[]): void {
		this.batching = true;
		this.answersCurrent = false;
		try {
			this.changedSince = getEarliestRevision(mutations);
			this.hasResults = null;
			this.listNumberings = new WeakMap();
			this.flatTree = null;
			this.steadyElements = new WeakMap();
			// An attribute change doesn't reorder siblings. It can only change
			// which of them an `of S` list matches. It doesn't change ancestors
			// either, so only a class or id change affects the ancestor filters,
			// and only those under that element.
			if (mutations.some((mutation) => mutation.type === "childList")) {
				this.siblingIndexesForMatching = null;
				this.ancestorFilters = new WeakMap();
			} else {
				for (let index = 0; index < mutations.length; index++) {
					const {attributeName, target} = mutations[index];
					if (attributeName === "class" || attributeName === "id") {
						dropFiltersUnder(this, target as Element);
					}
				}
			}
			forgetChangedKinds(this, mutations);
			this.filteredSiblingsForMatching = null;
			// If a sheet was removed, parse now. Attaching pseudo-elements below
			// collects candidate rules and then reads styles, and that read would
			// trigger a parse while the candidates are in use. If sheets were only
			// added, they restyle what their rules match later.
			const sheets = this.documentSheets;
			if (
				sheets !== null &&
				hasStyleTrees(this.document as unknown as DOMDocument) &&
				findAddedSheets(sheets, getDocumentStyleSheets(this.document)) === null
			) {
				parseStylesheetsIfStale(this);
			}
			const batch = createMutationBatch();
			invalidateHasAnchors(this, batch, mutations);
			for (const mutation of mutations) {
				if (!mutation.target.isConnected) {
					this.changedAway(mutation.target);
				}
				noteAutoDirection(this, batch, mutation);
				if (mutation.type === "childList") {
					handleChildListMutation(this, batch, mutation);
				} else if (mutation.type === "attributes") {
					handleAttributeMutation(this, batch, mutation);
				} else if (mutation.type === "characterData") {
					const owner = getParentElement(mutation.target);
					if (owner !== null && getHTMLLocalName(owner) === "style") {
						noteStyleText(batch, owner);
					}
					if (owner !== null) {
						noteButtonChildren(this, batch, owner);
						const {data} = mutation.target as CharacterData;
						if (mutation.oldValue === "" || data === "") {
							invalidateForState(this, owner, ["empty"]);
						}
					}
				}
			}
			for (const button of batch.buttons) {
				if (isBlankButton(button) !== blankAppearances.has(button)) {
					markStale(this, button);
					this.staleAppearances.set(button, null);
				}
			}
			for (const element of batch.textChanged ?? []) {
				if (hasNewAutoDirection(this, element)) {
					invalidateForState(this, element, ["dir"]);
					invalidateSubtree(this, element);
				}
			}
			if (batch.classWalks.size > 0 || batch.hasWalks.size > 0) {
				restyleForClassChanges(this, batch, mutations);
			}
			if (batch.slotMoved) {
				for (const root of batch.rootsChanged) {
					invalidateAssigned(this, root.host as Element);
				}
			}
			for (const root of batch.rootsToSync) {
				// One released outside the document is read when it comes back.
				if (root.isConnected || this.shadowRoots.has(root)) {
					syncShadowRoot(this, root);
				}
			}
			syncPendingRoots(this);

			for (const list of batch.renumbered ?? []) {
				renumberMarkers(this, list);
				// Its gutter is as wide as its widest marker.
				if (!isShadowRoot(list) && isListElement(list as Element)) {
					markStale(this, list as Element);
					this.layout.invalidate(list as Element);
				}
			}
			for (const [parent, from] of batch.changedParents) {
				renumberMarkers(this, parent);
				invalidateChildren(
					this,
					parent,
					from,
					batch.changedChildren.get(parent)!,
				);
			}
			releaseDeparted(this);
			if (batch.sheetTextChanged) {
				this.syncStylesheets();
			} else if (batch.sheetsMoved) {
				parseStylesheetsIfStale(this);
				// If a sheet was removed or moved, all sheets were parsed again,
				// either here or by a read before the batch, so rebuild the boxes as
				// syncStylesheets() does. Appended sheets only restyle what their
				// rules match.
				const body = this.document.body;
				if (this.boxesPredateParse && body) {
					this.boxesPredateParse = false;
					this.layout.invalidate(body);
				}
			}
			countDeliveredBatch();
		} finally {
			this.batching = false;
			this.answersCurrent = false;
			this.unstyledArrivals = null;
			this.changedSince = Infinity;
			this.returnedRoots = null;
			this.batchSheets = null;
		}
		if (import.meta.litest) {
			if (this.trace !== null) {
				checkReadersRestyled(this, getTracedChanges(mutations));
			}
		}
	}

	// Public because window.matchMedia uses the SAME evaluator as @media, so
	// stylesheets and scripts always agree. A query that doesn't parse is
	// treated as `not all`, and the rest of its list still counts.
	mediaQueryMatches(mediaText: string): boolean {
		const text = mediaText.trim();
		if (!text) {
			return true;
		}
		const queries = CSSValues.parseMediaQueryList(text);
		if (queries) {
			return queries.some((query) => mediaQueryNodeMatches(this, query));
		}
		return CSSValues.readMediaQueries(text).some((query) => {
			const parsed = CSSValues.parseMediaQueryList(query);
			return parsed?.length === 1 && mediaQueryNodeMatches(this, parsed[0]);
		});
	}

	// Resolves a length, such as one in an image's sizes attribute, to CSS
	// pixels. Relative units resolve as in a media query. Returns null if the
	// value isn't a length.
	mediaLength(value: string): number | null {
		const text = value.trim();
		return text === "0" ? 0 : resolveMediaLength(this, text, false);
	}

	getWhiteSpace(element: Element): string {
		return getWhiteSpace(element);
	}

	// Called from the DOM's own attribute change algorithms, so classList,
	// className and the parser invalidate the same way setAttribute does.
	attributeChanged(element: Element, localName: string): void {
		if (localName === "style" || localName === "class" || localName === "id") {
			invalidateElement(this, element);
		}
	}

	// Whether user-select allows selection, with `auto` resolved through the
	// parent per css-ui-4. `text`, `all` and `contain` are all treated as plain
	// selectable. The special behavior of `all` and `contain` is not
	// implemented.
	isSelectable(element: Node): boolean {
		let current = element as Element | null;
		while (current) {
			const value = getComputedValue(current, "user-select");
			if (value === "none") {
				return false;
			}
			if (value !== "auto" && value !== "") {
				return true;
			}
			current = flatParentElement(current);
		}
		return true;
	}

	// The engine's own read path, with no pseudo-element parsing,
	// being-rendered check or resolved-value handling. It is called thousands
	// of times per frame, so keep it minimal.
	declarationFor(element: Element): ComputedStyleDeclaration {
		return getComputedObject(computedSlotsFor(this, element));
	}

	/**
	 * Returns an object that stays the same until the element's style changes.
	 * Returns null for a pseudo-element and while a transition runs.
	 */
	getStyleKey(element: Element): object | null {
		if (getPseudoHost(element) !== null || isTransitioning(this, element)) {
			return null;
		}
		const declarationSlots = computedSlotsFor(this, element);
		if (!isCurrent(declarationSlots)) {
			declarationSlots.syncResolved();
		}
		return declarationSlots;
	}

	// A resize can change the result of a media condition the rules were parsed
	// under, or a viewport unit in a cached style. Before the first layout,
	// nothing else has read the size.
	viewportResized(): void {
		if (
			this.layout.built ||
			this.viewportRead ||
			getFullscreenElement(this.document as unknown as DOMDocument) !== null ||
			[...this.mediaResults].some(([text, matched]) =>
				this.mediaQueryMatches(text) !== matched)
		) {
			this.syncStylesheets();
		}
	}

	syncStylesheets(): void {
		// A sheet that creates its rules during the current parse notifies once
		// per rule. That parse already reads them, so ignore the notification.
		if (this.parsing) {
			return;
		}
		parseStylesheets(this);

		// Boxes may have been built with the styles from before the parse, such
		// as a subtree that a .view{display:none} in the same batch hides.
		// Rebuild from the root, since stylesheet changes are rare.
		const body = this.document.body;
		this.boxesPredateParse = false;
		if (body) {
			this.layout.invalidate(body);
		}
	}

	// Queues a rule inserted through the CSSOM to be parsed on its own at the
	// next style read. Returns false if it can't be, and the caller then calls
	// stylesheetEdited(), which parses every sheet at the next read and
	// rebuilds the boxes once before the next layout, even after many edits in
	// a row.
	ruleAdded(sheet: CSSStyleSheet, rule: CSSRule): boolean {
		if (this.parsing) {
			return true;
		}
		if (
			this.stylesheetsDirty ||
			this.documentSheets === null ||
			!this.documentSheets.includes(sheet)
		) {
			return false;
		}
		this.appendedRules.push(rule);
		return true;
	}

	stylesheetEdited(): void {
		if (this.parsing) {
			return;
		}
		this.stylesheetsDirty = true;
		this.sheetsEdited = true;
		dropCache(this);
		this.layout.invalidateFrame();
	}
}

const LIST_NUMBERING_ATTRIBUTES = new Set([
	"start",
	"value",
	"reversed",
	"type",
]);

// State collected while handling one batch of mutation records, for work done
// once the batch ends.
interface MutationBatch {
	// Lists that an attribute renumbers. Null until there is one.
	renumbered: Set<ListParent> | null;

	// Roots whose sheets are synced once, after the batch's records. Each sync
	// restyles the whole tree, and a page that fills its sheets a rule at a
	// time sends a record per rule.
	rootsToSync: Set<ShadowRoot>;

	// Buttons whose children changed, checked once after the batch to see
	// whether they are now empty or have content.
	buttons: Set<Element>;

	// The elements whose text changed and those above them, up to the ones
	// that give a direction. Null until there is one.
	textChanged: Set<Element> | null;

	// sheetTextChanged is set when a <style>'s text changed, so its rules
	// differ from the ones the cascade read. sheetsMoved is set when a sheet
	// joined or left a tree, which can be handled without parsing every sheet.
	sheetTextChanged: boolean;
	sheetsMoved: boolean;

	// Each parent whose children were added or removed, with the first child
	// that a forward sibling selector could now match differently. That is the
	// child after the change, null for every child, or undefined for none.
	changedParents: Map<Element | ShadowRoot, Element | null | undefined>;
	// For each parent, the records of added or removed children, used only when
	// there are sibling rules.
	changedChildren: Map<Element | ShadowRoot, MutationRecord[]>;

	// Subtrees already invalidated, so a later record doesn't walk them again.
	// Every record describes the tree as the batch left it. A page setting
	// hundreds of custom properties on <html> one at a time sent a record for
	// each.
	invalidated: Map<Element, boolean>;
	// The subtrees whose walk also updated each element's ::before and ::after,
	// in the same form as `invalidated`.
	reattached: Map<Element, boolean>;
	// Elements whose class change can restyle their descendants, walked once
	// the batch's records are read. The value is whether to notify layout.
	classWalks: Map<Element, boolean>;
	// Elements whose :has() answers changed, walked with those.
	hasWalks: Set<Element>;
	// The elements whose style attribute has been compared with the batch's
	// last one, which a later change in the batch ends at too.
	inlineStyled: Set<Element>;
	// Siblings already restyled because of a change to an earlier or later
	// sibling.
	laterSiblings: Set<Element>;
	earlierSiblings: Set<Element>;
	// The parents whose children were already restyled for a shadow tree's
	// rules.
	parentsAcrossTrees: Set<Element>;
	// Whether a slot was added or removed, and the shadow trees whose nodes
	// changed. Each of their hosts' children are assigned to slots again.
	slotMoved: boolean;
	rootsChanged: Set<ShadowRoot>;
}

function createMutationBatch(): MutationBatch {
	return {
		rootsToSync: new Set(),
		buttons: new Set(),
		textChanged: null,
		sheetTextChanged: false,
		sheetsMoved: false,
		changedParents: new Map(),
		renumbered: null,
		changedChildren: new Map(),
		invalidated: new Map(),
		reattached: new Map(),
		classWalks: new Map(),
		hasWalks: new Set(),
		inlineStyled: new Set(),
		laterSiblings: new Set(),
		earlierSiblings: new Set(),
		parentsAcrossTrees: new Set(),
		slotMoved: false,
		rootsChanged: new Set(),
	};
}

// Invalidates a subtree unless the batch already has. If `reattach` is false,
// the descendants' ::before and ::after are kept, as in invalidateSubtree.
function invalidateOnce(
	cascade: Cascade,
	batch: MutationBatch,
	element: Element,
	notifyLayout = true,
	reattach = true,
): void {
	if (!isInvalidatedUnder(batch.invalidated, element, notifyLayout)) {
		batch.invalidated.set(element, notifyLayout);
		if (notifyLayout && reattach) {
			batch.reattached.set(element, true);
		}
		invalidateSubtree(cascade, element, notifyLayout, reattach);
	} else if (notifyLayout) {
		reattachUncovered(cascade, batch, element, reattach);
	}
}

// Updates pseudo-elements for an element that changed itself but was already
// restyled as part of a subtree the batch walked. If that walk kept ::before
// and ::after, it did so based on its own change only, so they are updated
// here for this one: the element's own, and its descendants' if `descendants`
// is set.
function reattachUncovered(
	cascade: Cascade,
	batch: MutationBatch,
	element: Element,
	descendants: boolean,
): void {
	if (isInvalidatedUnder(batch.reattached, element, true)) {
		return;
	}
	if (!descendants) {
		attachPseudoElementsToElement(cascade, element);
		return;
	}
	batch.reattached.set(element, true);
	reattachSubtree(cascade, element);
}

function reattachSubtree(cascade: Cascade, element: Element): void {
	for (
		let node: Element | null = element;
		node !== null;
		node = nextElementUnder(node, element)
	) {
		attachPseudoElementsToElement(cascade, node);
		const root = getShadowRoot(node);
		for (
			let child = root?.firstElementChild ?? null;
			child !== null;
			child = child.nextElementSibling
		) {
			reattachSubtree(cascade, child as Element);
		}
	}
}

// Notes that a <style>'s text changed. A sheet in a shadow tree only needs
// its root synced.
function noteStyleText(batch: MutationBatch, style: Element): void {
	const sheet = getSheet(style);
	// Skip the reparse if the sheet has read this same text since the last
	// batch. It already reflects the change in this record, and may contain
	// rules inserted since.
	if (
		!hasReadSinceBatch(sheet) || _(sheet).text !== (style.textContent ?? "")
	) {
		reparseOwnerText(sheet);
	}
	const root = getRoot(style);
	if (isShadowRoot(root)) {
		batch.rootsToSync.add(root);
	} else {
		batch.sheetTextChanged = true;
	}
}

// Notes that a sheet joined a tree. `style` is null if the sheet's tree isn't
// known to be a shadow tree. A <style> whose text changed while it was out of
// the document has no record of that, so it is parsed again here.
function noteSheetMoved(batch: MutationBatch, style: Element): void {
	const parsed = _(getSheet(style)).text;
	if (parsed !== null && parsed !== (style.textContent ?? "")) {
		noteStyleText(batch, style);
		return;
	}
	const root = style.getRootNode();
	if (isShadowRoot(root)) {
		batch.rootsToSync.add(root);
	} else {
		batch.sheetsMoved = true;
	}
}

// Restyles the elements a :has() could be tested on, with everything under
// them. An anchor is an ancestor of the change, or an earlier sibling for
// :has(+ x) and :has(~ x). The rule can also style the anchor's descendants,
// and its later siblings when a + or ~ follows the :has().
function invalidateHasAnchors(
	cascade: Cascade,
	batch: MutationBatch,
	records: MutationRecord[],
): void {
	const untestable = someScopeRules(cascade, (rules) => rules.hasUntestable);
	const named: HasNames = new Map();
	const mutations = records.filter(
		(record) =>
			record.type !== "attributes" ||
		untestable ||
		changesHasAnswer(cascade, record, named),
	);
	const walk = createHasAnchorWalk(cascade, batch, getTouched(mutations));
	if (walk === null) {
		return;
	}
	// The siblings already visited by a backward walk. Each walk covers every
	// earlier sibling, so a later walk stops when it reaches one of these.
	// Without this, n children appended one at a time walked n squared
	// siblings.
	const walkedBack = new Set<Element>();
	for (const mutation of mutations) {
		const start = getNodeType(mutation.target) === ELEMENT_NODE
			? (mutation.target as Element)
			: getParentElement(mutation.target);
		// The anchors under the change are not checked one by one, so drop their
		// stored answers along with their styles.
		if (
			walk.reachesAbove &&
			mutation.type === "attributes" &&
			start !== null &&
			!walk.under(start)
		) {
			forgetHasAnswersUnder(cascade, start);
			invalidateOnce(cascade, batch, start);
		}
		if (start !== null) {
			walk.from(start);
		}
		// Adding or removing a child can change the result of :has(+ x) and
		// :has(~ x) on the children before it.
		if (walk.siblings && mutation.type === "childList") {
			let before = mutation.previousSibling;
			while (before !== null && getNodeType(before) !== ELEMENT_NODE) {
				before = before.previousSibling;
			}
			for (
				let element = before as Element | null;
				element !== null && !walkedBack.has(element);
				element = element.previousElementSibling
			) {
				walkedBack.add(element);
				walk.visit(element);
			}
		}
	}
}

// The elements that were added or whose attributes changed, less those under
// another, by each node above them. One of them has null itself.
function getTouched(records: MutationRecord[]): TouchedElements {
	const touched = new Set<Node>();
	for (const record of records) {
		if (record.type === "attributes") {
			touched.add(record.target);
		}
		for (const node of getAddedNodes(record)) {
			if (getNodeType(node) === ELEMENT_NODE) {
				touched.add(node);
			}
		}
	}
	const under: TouchedElements = new Map();
	for (const node of touched) {
		const above: Node[] = [];
		let parent = node.parentNode;
		while (parent !== null && !touched.has(parent)) {
			above.push(parent);
			parent = parent.parentNode;
		}
		if (parent !== null) {
			continue;
		}
		under.set(node, null);
		for (const each of above) {
			const held = under.get(each);
			if (held) {
				held.push(node as unknown as DOMElement);
			} else {
				under.set(each, [node as unknown as DOMElement]);
			}
		}
	}
	return under;
}

// What isNamedInHas() answered, for one batch.
type HasNames = Map<string, boolean>;

// Whether a compound that contains a :has() names a class or an attribute, in
// its arguments or beside them.
function isNamedInHas(
	cascade: Cascade,
	named: HasNames,
	name: string,
	kind: "hasClasses" | "hasAttributes",
): boolean {
	const key = kind + name;
	let answer = named.get(key);
	if (answer === undefined) {
		answer = someScopeRules(cascade, (rules) => rules[kind].has(name));
		named.set(key, answer);
	}
	return answer;
}

// Whether an attribute change could change the result of a :has(). A class,
// data-* attribute or style that no :has() names can't, and no pseudo-class
// reads those. This check matters because an anchor tested for the first time
// counts as changed. Without it, a class toggled on a leaf restyled every
// ancestor a :has() could be tested on, and so the page.
function changesHasAnswer(
	cascade: Cascade,
	mutation: MutationRecord,
	named: HasNames,
): boolean {
	// Lowercased to match the stored names, because attributes outside HTML
	// keep their case.
	const name = toASCIILowercase(mutation.attributeName!);
	if (name !== "class" && name !== "style" && !name.startsWith("data-")) {
		return true;
	}
	if (
		mutation.attributeNamespace !== null ||
		isNamedInHas(cascade, named, name, "hasAttributes")
	) {
		return true;
	}
	if (name !== "class") {
		return false;
	}
	return getChangedClasses(mutation.target as Element, mutation.oldValue)
		.some((token) =>
			isNamedInHas(cascade, named, toASCIILowercase(token), "hasClasses"));
}

const NO_CLASSES: readonly string[] = [];

// The classes the element has gained or lost since its class attribute held
// `oldValue`.
function getChangedClasses(
	element: Element,
	oldValue: string | null,
): string[] {
	return getChangedTokens(
		getValueTokens(oldValue ?? ""),
		getClassTokens(element),
	);
}

function getChangedTokens(
	before: ReadonlySet<string>,
	after: ReadonlySet<string>,
): string[] {
	const changed: string[] = [];
	for (const token of before) {
		if (!after.has(token)) {
			changed.push(token);
		}
	}
	for (const token of after) {
		if (!before.has(token)) {
			changed.push(token);
		}
	}
	return changed;
}

interface HasAnchorWalk {
	reachesAbove: boolean;
	siblings: boolean;
	// Visits an element a :has() could be tested on, at most once, and adds it
	// to the batch's `hasWalks` if its answer changed.
	visit(element: Element): void;
	// Visits the anchors a change on `start` can reach: its ancestors, and the
	// earlier siblings that :has(+ x) and :has(~ x) are tested on.
	from(start: Element): void;
	// Visits each anchor under `root` whose answer could change because an
	// argument reaches above its anchor. Returns false without visiting any if
	// every element could be an anchor, since testing each would match the
	// whole subtree.
	under(root: Element): boolean;
}

function createHasAnchorWalk(
	cascade: Cascade,
	batch: MutationBatch,
	touched: TouchedElements | null,
): HasAnchorWalk | null {
	let anchored = false;
	let siblings = false;
	let siblingsDescend = false;
	let stylesSiblings = false;
	let reachesAbove = false;
	let countsSiblings = false;
	for (const rules of cascade.summary.scopeRules.values()) {
		anchored ||= rules.hasAnchors.size > 0;
		siblings ||= rules.hasSiblings;
		siblingsDescend ||= rules.hasSiblingsDescend;
		stylesSiblings ||= rules.hasStylesSiblings;
		reachesAbove ||= rules.hasReachesAbove;
		countsSiblings ||= rules.hasCountsSiblings;
	}
	if (!anchored) {
		return null;
	}
	const anchors = new Set<Element>();
	const visit = (element: Element, above = false): void => {
		if (anchors.has(element) || !couldAnchorHas(cascade, element, above)) {
			return;
		}
		anchors.add(element);
		if (hasAnswersChanged(cascade, element, touched)) {
			// The rules' candidates are read by the classes elements had before,
			// which quirks mode folds.
			if (
				holdsUntestableHas(cascade, element) ||
				cascade.document.compatMode === "BackCompat"
			) {
				invalidateOnce(cascade, batch, element);
			} else {
				batch.hasWalks.add(element);
			}
			// A slot's ::slotted() rules style its assigned nodes.
			if (getHTMLLocalName(element) === "slot") {
				for (const child of flatChildren(element)) {
					if (getNodeType(child as unknown as Node) === ELEMENT_NODE) {
						invalidateOnce(cascade, batch, child as unknown as Element);
					}
				}
				forEachAssigned(element, (assigned) => {
					invalidateOnce(cascade, batch, assigned);
				});
			}
			for (
				let later = stylesSiblings ? element.nextElementSibling : null;
				later !== null;
				later = later.nextElementSibling
			) {
				invalidateOnce(cascade, batch, later);
			}
			// If the :has() is in an `of S` list, its answer changes how the
			// element's siblings are counted.
			for (
				let sibling = countsSiblings
					? element.parentNode?.firstElementChild ?? null
					: null; sibling !== null; sibling = sibling.nextElementSibling
			) {
				invalidateOnce(cascade, batch, sibling);
			}
		}
	};
	const from = (start: Element): void => {
		for (
			let ancestor: Element | null = start;
			ancestor;
			ancestor = flatParentElement(ancestor)
		) {
			const earlier = siblings && (siblingsDescend || ancestor === start);
			for (
				let element: Element | null = ancestor;
				element !== null;
				element = earlier ? element.previousElementSibling : null
			) {
				visit(element);
			}
		}
	};
	const under = (root: Element): boolean => {
		const keys = new Set<string>();
		for (const rules of cascade.summary.scopeRules.values()) {
			for (const key of rules.hasAnchorsAbove) {
				keys.add(key);
			}
		}
		if (keys.has("*")) {
			return false;
		}
		const walkTree = (top: Element): void => {
			for (
				let node: Element | null = top;
				node !== null;
				node = nextElementUnder(node, top)
			) {
				if (hasAnchorKey(node, keys)) {
					visit(node, true);
				}
				const shadow = getShadowRoot(node);
				for (
					let child = shadow?.firstElementChild ?? null;
					child !== null;
					child = child.nextElementSibling
				) {
					walkTree(child as Element);
				}
			}
		};
		walkTree(root);
		return true;
	};
	return {reachesAbove, siblings, visit, from, under};
}

// The attributes each element's generated content reads with attr(), so a
// change to one restyles the element.
const attributeReaders = new WeakMap<Element, Set<string>>();

// Notes a button whose children changed. Whether it is empty decides its
// appearance and label. It is checked once per batch, however many records
// affect it.
function noteButtonChildren(
	cascade: Cascade,
	batch: MutationBatch,
	owner: Element,
): void {
	if (
		cascade.usedAppearances.has(owner) && getHTMLLocalName(owner) === "button"
	) {
		batch.buttons.add(owner);
	}
}

function hasNewAutoDirection(cascade: Cascade, element: Element): boolean {
	const direction = cascade.autoDirections?.get(element);
	return direction !== undefined && direction !== getDirectionality(element);
}

// Notes the elements whose `dir=auto` may read the text a record changed.
function noteAutoDirection(
	cascade: Cascade,
	batch: MutationBatch,
	mutation: MutationRecord,
): void {
	if (cascade.autoDirections === null) {
		return;
	}
	const {type, attributeName, target} = mutation;
	let node: Element | null;
	if (type === "attributes") {
		node = attributeName === "dir"
			? getParentElement(target)
			: attributeName === "value" || attributeName === "type"
				? target as Element
				: null;
	} else {
		node = getNodeType(target) === ELEMENT_NODE
			? target as Element
			: getParentElement(target);
	}
	while (node !== null && !batch.textChanged?.has(node)) {
		(batch.textChanged ??= new Set()).add(node);
		if (getDeclaredDirection(node) !== null) {
			return;
		}
		node = getParentElement(node);
	}
}

// Restyles a host's children, which are assigned to its slots. When a slot is
// added, removed or renamed, each child may inherit from a different slot and
// match different ::slotted() rules. If a child is itself a slot, so may its
// assigned nodes. Their descendants only need inherited values updated.
function invalidateAssigned(cascade: Cascade, host: Element): void {
	noteRestyledUnder(cascade, host);
	for (
		let child = host.firstElementChild;
		child !== null;
		child = child.nextElementSibling
	) {
		restyleSlotted(cascade, child);
	}
}

function restyleSlotted(cascade: Cascade, element: Element): void {
	if (getHTMLLocalName(element) === "slot") {
		forEachAssigned(element, (assigned) => {
			markStale(cascade, assigned);
		});
	}
	restyleInherited(cascade, element);
	if (getHTMLLocalName(element) === "slot") {
		forEachAssigned(element, (assigned) => {
			restyleInherited(cascade, assigned);
		});
	}
}

function noteSlotsMoved(
	cascade: Cascade,
	batch: MutationBatch,
	mutation: MutationRecord,
): void {
	if (cascade.shadowRoots.size === 0) {
		return;
	}
	const root = getRoot(mutation.target);
	if (isShadowRoot(root)) {
		batch.rootsChanged.add(root);
	}
	if (batch.slotMoved) {
		return;
	}
	for (const nodes of [getAddedNodes(mutation), getRemovedNodes(mutation)]) {
		for (const node of nodes) {
			if (
				isSlotElement(node as Element) ||
				holdsElement(node as unknown as DOMNode, "slot")
			) {
				batch.slotMoved = true;
				return;
			}
		}
	}
}

// What a subtree left, for its styles to be kept if it comes back.
interface Departure {
	parent: Node;
	revision: number;
	// The document's sheets its styles were made under.
	sheets: CSSStyleSheet[];
}

function noteDeparture(
	cascade: Cascade,
	mutation: MutationRecord,
	element: Element,
): void {
	const revision = getEarliestRevision([mutation]);
	const sheets = revision > cascade.sheetsChangedAt
		? cascade.documentSheets
		: revision > cascade.earlierSheetsChangedAt ? cascade.earlierSheets : null;
	if (
		sheets === null ||
		revision === 0 ||
		revision === Infinity ||
		!cascade.computedStyleCache.has(element)
	) {
		cascade.departures?.delete(element);
		return;
	}
	(cascade.departures ??= new WeakMap()).set(element, {
		parent: mutation.target,
		revision,
		sheets,
	});
}

// Notes that what is under the element restyles, which reaches only what is in
// the document.
function noteRestyledUnder(cascade: Cascade, element: Element): void {
	cascade.restyledUnder.set(element, cascade.revision);
}

// Keeps the styles of a subtree that came back to where it was, if nothing they
// depend on changed while it was away. `elements` are those in it, with the ones
// in its shadow trees. Returns whether it did.
function keepReturningStyles(
	cascade: Cascade,
	top: Element,
	elements: readonly Element[],
): boolean {
	const departure = cascade.departures?.get(top);
	if (departure === undefined) {
		return false;
	}
	cascade.departures!.delete(top);
	const {parent, revision, sheets} = departure;
	const now = cascade.batchSheets ??= getDocumentStyleSheets(cascade.document);
	if (
		top.parentNode !== parent ||
		revision <= cascade.missedAt ||
		// Dropped while away, for a change to the top itself.
		!cascade.computedStyleCache.has(top) ||
		sheets.length !== now.length ||
		sheets.some((sheet, index) => sheet !== now[index])
	) {
		return false;
	}
	let above = flatParentElement(top);
	if (above === null) {
		return false;
	}
	for (; above !== null; above = flatParentElement(above)) {
		if (
			(cascade.restyledUnder.get(above) ?? -1) >= revision ||
			cascade.unsettled.has(above)
		) {
			return false;
		}
	}
	for (let index = 0; index < elements.length; index++) {
		const style = cascade.computedStyleCache.get(elements[index]);
		if (style !== undefined && style.madeAt >= revision) {
			return false;
		}
	}
	const counted = cascade.countersCounted && !cascade.countersStale;
	for (let index = 0; index < elements.length; index++) {
		const each = elements[index];
		const root = getShadowRoot(each) as ShadowRoot | null;
		if (!cascade.computedStyleCache.has(each) || cascade.unsettled.has(each)) {
			markStale(cascade, each);
			attachPseudoElementsToElement(cascade, each);
		} else {
			if (counted) {
				forgetElementCounts(cascade, each);
				noteRestyledCounters(cascade, each);
			}
			if (pseudoElementCount(each) > 0) {
				attachPseudoElementsToElement(cascade, each);
				// What it reads is only known once the whole batch is in.
				if (counted && cascade.counterUsers.has(each)) {
					cascade.staleCounterUsers.add(each);
				}
			}
			if (root !== null) {
				(cascade.returnedRoots ??= new Set()).add(root);
			}
		}
		if (root !== null) {
			registerConnectedShadowRoots(cascade, each);
		}
	}
	// Its siblings may not be those it left.
	invalidateSibling(cascade, top);
	return true;
}

function handleChildListMutation(
	cascade: Cascade,
	batch: MutationBatch,
	mutation: MutationRecord,
): void {
	noteButtonChildren(cascade, batch, mutation.target as Element);
	noteSlotsMoved(cascade, batch, mutation);
	// A <style>'s children ARE its stylesheet text.
	if (getHTMLLocalName(mutation.target as Element) === "style") {
		noteStyleText(batch, mutation.target as Element);
	}
	// A list's gutter depends on its items' markers, so a change to the ITEMS
	// invalidates the list. Otherwise a wider marker added later would overrun
	// the gutter. A change inside an item's content doesn't affect markers.
	if (mutationChangesListItems(mutation)) {
		invalidateEnclosingList(cascade, mutation);
	}

	for (const node of getAddedNodes(mutation)) {
		if (getNodeType(node) === ELEMENT_NODE) {
			const element = node as Element;
			if (isStyleElement(element)) {
				noteSheetMoved(batch, element);
				attachPseudoElementsToElement(cascade, element);
			} else if (!cascade.unstyledArrivals?.has(element)) {
				// A detached tree gets no pseudo-elements or registered shadow roots
				// until a record brings it into the document. Its styles still work
				// in getComputedStyle.
				const connected = isConnectedNode(element);
				// If the element moved, its counters now affect what follows its new
				// position.
				if (connected && cascade.countersCounted && !cascade.countersStale) {
					const names = getDeclaredCounters(cascade, element);
					if (names.size > 0) {
						forgetCountsFrom(
							cascade,
							flatParentElement(element),
							element,
							names,
						);
					}
				}
				const elements: Element[] = [];
				// Elements inside a shadow tree. They were already styled in that
				// tree before the host was added, and inherit from it.
				const inShadow = new Set<Element>();
				const collect = (top: DOMNode, shadowed: boolean): void => {
					for (
						let next: DOMNode | null = top;
						next !== null;
						next = nextInTree(next, top)
					) {
						if (getNodeType(next) !== ELEMENT_NODE) {
							continue;
						}
						const each = next as unknown as Element;
						elements.push(each);
						if (shadowed) {
							inShadow.add(each);
						}
						const shadow = getShadowRoot(each);
						for (
							let child = shadow?.firstElementChild ?? null;
							child !== null;
							child = child.nextElementSibling
						) {
							collect(child as unknown as DOMNode, true);
						}
					}
				};
				collect(element as unknown as DOMNode, false);
				if (connected && keepReturningStyles(cascade, element, elements)) {
					for (const each of elements) {
						if (!inShadow.has(each) && isStyleElement(each)) {
							noteSheetMoved(batch, each);
						}
					}
					continue;
				}
				noteRestyledUnder(cascade, element);
				let unstyled = connected && !isShadowRoot(getRoot(element));
				for (const each of elements) {
					// A sheet inside the added subtree, such as a <style> in an added
					// <head>, is synced like one added directly.
					if (each !== element && !inShadow.has(each) && isStyleElement(each)) {
						noteSheetMoved(batch, each);
					}
					markStaleAlone(cascade, each, true);
					if (connected) {
						attachPseudoElementsToElement(cascade, each);
						registerConnectedShadowRoots(cascade, each);
					}
					unstyled &&= !cascade.computedStyleCache.has(each);
				}
				// A slot in a tree that was already there also restyles what it
				// holds.
				if (unstyled) {
					const arrivals = (cascade.unstyledArrivals ??= new Set());
					for (const each of elements) {
						arrivals.add(each);
					}
				}
			}
		}
	}

	for (const node of getRemovedNodes(mutation)) {
		if (getNodeType(node) === ELEMENT_NODE) {
			const element = node as Element;
			if (isStyleElement(element)) {
				batch.sheetsMoved = true;
			}
			noteDeparture(cascade, mutation, element);
			if (cascade.countersCounted && !cascade.countersStale) {
				const names = getDeclaredCounters(cascade, element);
				if (names.size > 0) {
					forgetCountsWhereRemoved(cascade, mutation, names);
				}
			}
		}
	}
	// Adding or removing a child changes what `li + li`, `:first-child` and
	// `:empty` match on its siblings and parent, which the mutation doesn't
	// name. This is done once per parent per batch, because appending n
	// children one at a time sends n records for the same parent.
	if (getNodeType(mutation.target) === ELEMENT_NODE) {
		restyleAcrossTrees(cascade, mutation.target as Element, {batch});
	}
	const parent = mutation.target as Element | ShadowRoot;
	if (
		(getNodeType(parent) === ELEMENT_NODE || isShadowRoot(parent)) &&
		getSiblingRuleIndex(cascade, parent)?.reachesSiblings
	) {
		const from = getFirstChildAfterChange(mutation);
		batch.changedParents.set(
			parent,
			batch.changedParents.has(parent)
				? earlierChild(batch.changedParents.get(parent), from)
				: from,
		);
		const records = batch.changedChildren.get(parent);
		if (records === undefined) {
			batch.changedChildren.set(parent, [mutation]);
		} else {
			records.push(mutation);
		}
	}
}

function handleAttributeMutation(
	cascade: Cascade,
	batch: MutationBatch,
	mutation: MutationRecord,
): void {
	const element = mutation.target as Element;
	// Setting an attribute to its current value changes no style.
	if (
		mutation.oldValue !== null &&
		mutation.oldValue === getAttributeValue(element, mutation.attributeName!)
	) {
		return;
	}
	if (mutation.attributeName === "style") {
		if (batch.inlineStyled.has(element)) {
			return;
		}
		batch.inlineStyled.add(element);
	}
	if (attributeReaders.get(element)?.has(mutation.attributeName!)) {
		markStale(cascade, element);
	}
	if (
		mutation.attributeName === "name" && getHTMLLocalName(element) === "slot"
	) {
		const root = getRoot(element);
		if (isShadowRoot(root)) {
			invalidateAssigned(cascade, root.host as Element);
		}
	}
	// A host's child whose slot attribute changed now inherits from another
	// slot.
	if (
		mutation.attributeName === "slot" && getParentShadowRoot(element) !== null
	) {
		restyleSlotted(cascade, element);
	}
	// A <style>'s media attribute is its sheet's media, which decides whether
	// its rules apply.
	if (
		mutation.attributeName === "media" && getHTMLLocalName(element) === "style"
	) {
		const sheet = getSheet(element);
		parseMediaText(_(sheet).media, getAttributeValue(element, "media") ?? "");
		const root = getRoot(element);
		if (isShadowRoot(root)) {
			batch.rootsToSync.add(root);
		} else {
			batch.sheetTextChanged = true;
		}
	}
	// A list's numbering reads these attributes, and a change can renumber the
	// markers of other elements.
	if (
		LIST_NUMBERING_ATTRIBUTES.has(mutation.attributeName!) &&
		(getLocalName(element) === "ol" || getLocalName(element) === "li")
	) {
		noteRestyledCounters(cascade, element);
		cascade.layout.invalidateFrame();
		const list = getLocalName(element) === "ol"
			? element
			: getParentNode(element as unknown as DOMNode) as ListParent | null;
		if (list !== null) {
			(batch.renumbered ??= new Set()).add(list);
		}
	}
	// If the rules testing the changed keys declare only paint properties, no
	// box moves. The styles are dropped so the next read resolves them, and
	// layout isn't notified. If the batch has already restyled this subtree and
	// notified layout, nothing more needs checking.
	const covered = isInvalidatedUnder(batch.invalidated, element, true);
	const classes = mutation.attributeName === "class"
		? getChangedClasses(element, mutation.oldValue)
		: NO_CLASSES;
	const declared = !covered && mutation.attributeName === "style"
		? getChangedDeclarations(
			mutation.oldValue ?? "",
			getAttributeValue(element, "style") ?? "",
		)
		: [];
	const notifyLayout =
		covered ||
		!isPaintOnlyChange(
			cascade,
			element,
			mutation.attributeName!,
			mutation.oldValue,
			declared,
			classes,
		);
	// Descendants restyle only if the sheets use the changed class in a way
	// that reaches them. If no rule tests it outside its subject and none
	// declares an inherited property, descendant styles don't change.
	const subjects = !covered && mutation.attributeName === "class"
		? classChangeSubjects(cascade, element, mutation.oldValue, classes)
		: null;
	if (covered) {
		// Restyled with the subtree it is in.
		reattachUncovered(
			cascade,
			batch,
			element,
			attributeReachesPseudoContent(
				cascade,
				element,
				mutation.attributeName!,
				mutation.oldValue,
				classes,
			),
		);
	} else if (subjects !== null) {
		markStale(cascade, element, notifyLayout);
		attachPseudoElementsToElement(cascade, element);
		if (subjects.length > 0) {
			noteRestyledUnder(cascade, element);
			// Walk the flat tree, because boxes follow it. A host's children there
			// come from its shadow tree, including a form control's.
			for (const descendant of flatDescendants(element)) {
				const parent = flatParentElement(descendant);
				if (
					subjects.some(
						(anchor) =>
							couldAnchor(cascade, descendant, anchor) ||
							// A display change blockifies the children of the changed
							// element, and of any other element the rule matches.
							(anchor.children === true &&
								parent !== null &&
								(parent === element || couldAnchor(cascade, parent, anchor))),
					)
				) {
					if (getDeclaredDisplay(descendant) === "contents") {
						// A `contents` element has no box, so the display change applies
						// to its children's boxes.
						restyleInherited(cascade, descendant, {notifyLayout, boxes: true});
						continue;
					}
					markStale(cascade, descendant, notifyLayout);
					attachPseudoElementsToElement(cascade, descendant);
				}
			}
		}
	} else if (
		attributeReachesDescendants(
			cascade,
			element,
			mutation.attributeName!,
			mutation.oldValue,
			declared,
			classes,
		)
	) {
		if (
			mutation.attributeName === "class" &&
			getOwnerDocument(element)?.compatMode !== "BackCompat"
		) {
			markStale(cascade, element, notifyLayout);
			attachPseudoElementsToElement(cascade, element);
			batch.classWalks.set(
				element,
				(batch.classWalks.get(element) ?? false) || notifyLayout,
			);
		} else if (attributeOnlyPasses(cascade, element, mutation.attributeName!)) {
			restyleInherited(cascade, element, {notifyLayout});
		} else {
			invalidateOnce(
				cascade,
				batch,
				element,
				notifyLayout,
				attributeReachesPseudoContent(
					cascade,
					element,
					mutation.attributeName!,
					mutation.oldValue,
					classes,
				),
			);
		}
	} else {
		markStale(cascade, element, notifyLayout);
		attachPseudoElementsToElement(cascade, element);
	}
	// Layout wasn't notified, so request a frame. Each restyled element reports
	// which rows to repaint.
	if (!notifyLayout) {
		cascade.layout.invalidateFrame(false);
	}
	// `.on ~ .light` matches a FOLLOWING sibling, whose cached styles predate
	// this change.
	const siblingIndex = getSiblingRuleIndex(cascade, element);
	if (
		changeReachesLaterSiblings(
			cascade,
			siblingIndex,
			element,
			mutation.attributeName!,
			mutation.oldValue,
			classes,
		)
	) {
		// :nth-last-child(n of S) counts the siblings after its element.
		for (
			let sibling = siblingIndex!.anchorsFromEnd
				? element.previousElementSibling
				: null;
			sibling && !batch.earlierSiblings.has(sibling);
			sibling = sibling.previousElementSibling
		) {
			batch.earlierSiblings.add(sibling);
			invalidateSibling(cascade, sibling);
		}
		// Each walk runs to the last sibling, so stop at a sibling the batch has
		// already walked from. Without this, a batch that changed every child of
		// a parent walked them n squared times.
		for (
			let sibling = element.nextElementSibling;
			sibling && !batch.laterSiblings.has(sibling);
			sibling = sibling.nextElementSibling
		) {
			batch.laterSiblings.add(sibling);
			invalidateSibling(cascade, sibling);
		}
	}
	invalidateSlotted(cascade, element);
	const parent = getParentElement(element);
	if (parent !== null) {
		restyleAcrossTrees(cascade, parent, {batch});
	}
	// The element's own tree doesn't see ::part() rules, so restyle the part
	// here, along with what it passes down.
	if (mutation.attributeName === "part" && isShadowRoot(getRoot(element))) {
		restyleInherited(cascade, element, {notifyLayout: true});
	}
}

// Restyles for shadow tree rules that depend on siblings outside their tree:
// where the host is among its siblings, or what is slotted into it. The index
// for the parent's own tree doesn't include those rules. Called when a
// parent's children are added, removed or changed.
function restyleAcrossTrees(
	cascade: Cascade,
	parent: Element,
	{batch, states, contextScans}: {
		batch?: MutationBatch;
		states?: readonly string[];
		// The parents in a state chain whose subtrees have been scanned for
		// :host-context(). A scan covers every parent below it in the same tree.
		contextScans?: Set<Element>;
	} = {},
): void {
	if (
		!cascade.summary.readsAcrossTrees || batch?.parentsAcrossTrees.has(parent)
	) {
		return;
	}
	batch?.parentsAcrossTrees.add(parent);
	const readsAt = (host: Element | null, slotted: boolean): boolean => {
		const shadow = host === null ? null : getShadowRoot(host);
		const rules = shadow === null
			? undefined
			: cascade.summary.scopeRules.get(shadow as unknown as Node);
		return rules !== undefined &&
			(slotted ? rules.slottedReadsSiblings : rules.hostReadsSiblings);
	};
	// A state change affects :host-context() rules only if they test that
	// state.
	const contextReached =
		cascade.summary.contextReadsSiblings &&
		(states === undefined ||
			[...cascade.summary.scopeRules.values()].some(
				(rules) =>
					rules.contextReadsSiblings &&
					states.some((state) => rules.contextStates.has(state)),
			));
	if (contextReached) {
		const visit = (root: ParentNode): void => {
			for (const each of root.querySelectorAll("*")) {
				const shadow = getShadowRoot(each as unknown as Element);
				if (shadow === null) {
					continue;
				}
				if (cascade.summary.scopeRules.get(shadow as unknown as Node)
					?.contextReadsSiblings) {
					invalidateSubtree(cascade, each as unknown as Element);
				} else {
					visit(shadow as unknown as ParentNode);
				}
			}
		};
		// :host-context() can also match the host itself, including with :empty.
		const own = getShadowRoot(parent);
		if (
			own !== null && cascade.summary.scopeRules.get(own as unknown as Node)
				?.contextReadsSiblings
		) {
			invalidateSubtree(cascade, parent);
		} else {
			let covered = false;
			if (contextScans !== undefined) {
				for (
					let node: Element | null = parent;
					node !== null && !covered;
					node = getParentElement(node)
				) {
					covered = contextScans.has(node);
				}
				contextScans.add(parent);
			}
			if (!covered) {
				noteRestyledUnder(cascade, parent);
				visit(parent as unknown as ParentNode);
			}
		}
	}
	if (readsAt(parent, false)) {
		invalidateSubtree(cascade, parent);
	}
	if (readsAt(getParentElement(parent), true)) {
		restyleInherited(cascade, parent, {soft: true});
	}
	const slotted = readsAt(parent, true);
	for (
		let child = parent.firstElementChild;
		child !== null;
		child = child.nextElementSibling
	) {
		if (readsAt(child, false)) {
			invalidateSubtree(cascade, child);
		} else if (slotted) {
			restyleInherited(cascade, child, {soft: true});
		}
	}
}

// Restyles a host's parts. ::part() rules are matched against the host, so
// when it is matched again its parts must be too.
function restyleParts(cascade: Cascade, host: Element): void {
	if (!cascade.summary.authorPartRules) {
		return;
	}
	const shadow = getShadowRoot(host);
	if (shadow === null || isUAShadowTree(shadow)) {
		return;
	}
	noteRestyledUnder(cascade, host);
	for (const part of shadow.querySelectorAll("[part]")) {
		restyleInherited(cascade, part as unknown as Element, {soft: true});
	}
}

// Restyles a slot's assigned nodes, since what its ::slotted() rules match
// can change with the slot.
function invalidateSlotted(cascade: Cascade, element: Element): void {
	if (
		!hasPseudoRules(cascade, "::slotted") ||
		getNamespace(element) !== HTML_NAMESPACE ||
		getLocalName(element) !== "slot"
	) {
		return;
	}
	noteRestyledUnder(cascade, element);
	for (const child of flatChildren(element)) {
		if (
			getNodeType(child as unknown as Node) === ELEMENT_NODE &&
			getPseudoHost(child as unknown as Element) === null
		) {
			restyleSlotted(cascade, child as unknown as Element);
		}
	}
}

// Whether any rule tests :hover. Stale sheets are parsed first, so the result
// is correct for the current document even between frames.
export function hoverRulesExist(cascade: Cascade): boolean {
	parseStylesheetsIfStale(cascade);
	return someScopeRules(cascade, (rules) => rules.hover);
}

// Returns the slots of an element's computed declaration, building it if
// needed. The cache stores slots so that reading a value needs no further
// lookup.
function computedSlotsFor(
	cascade: Cascade,
	element: Element,
): Slots<ComputedStyleDeclaration> {
	if (cascade.unsettled.size > 0) {
		settleAbove(cascade, element);
		if (import.meta.litest) {
			for (
				let at: Element | null = element;
				at !== null;
				at = flatParentElement(at)
			) {
				if (cascade.unsettled.has(at)) {
					throw createInvariantError(
						`An unsettled style was read: <${getLocalName(element)}> under <${
							getLocalName(at)
						}>`,
					);
				}
			}
		}
	}
	return cascade.computedStyleCache.get(element) ??
		buildComputedSlots(cascade, element);
}

// Matches an element and its ancestors again where a change deferred that to
// the next read. This goes outermost first, because each resolves from the
// one above it.
function settleAbove(cascade: Cascade, element: Element): void {
	if (cascade.unsettled.size === 0) {
		return;
	}
	const clear = (cascade.clearAbove ??= new WeakSet());
	let unsettled: Element[] | null = null;
	let at: Element | null = element;
	for (; at !== null && !clear.has(at); at = flatParentElement(at)) {
		if (cascade.unsettled.has(at)) {
			(unsettled ??= []).push(at);
		}
	}
	if (unsettled === null) {
		for (
			let walked: Element | null = element;
			walked !== at;
			walked = flatParentElement(walked!)
		) {
			clear.add(walked!);
		}
	} else {
		for (let index = unsettled.length - 1; index >= 0; index--) {
			settle(cascade, unsettled[index]);
		}
	}
}

function settle(cascade: Cascade, element: Element): void {
	const waiting = cascade.unsettled.get(element);
	if (waiting === undefined) {
		return;
	}
	if (import.meta.litest) {
		cascade.replacing++;
	}
	try {
		// An element that left the document is styled again if it returns.
		if (!element.isConnected) {
			dropStyle(cascade, element, false);
			cascade.unsettled.delete(element);
			cascade.changedAway(element);
		} else if (waiting.stale && !waiting.under) {
			const before = cascade.computedStyleCache.get(element);
			dropStyle(cascade, element, false);
			restyleTakers(cascade, element, before, waiting.notifyLayout);
		} else {
			restyleInherited(cascade, element, {
				notifyLayout: waiting.notifyLayout,
				soft: true,
				under: waiting.under,
				boxes: waiting.boxes,
				settling: true,
			});
		}
	} finally {
		if (import.meta.litest) {
			cascade.replacing--;
		}
	}
}

// Settles every deferred style. Called before code that reads styles outside
// an element's inheritance chain, such as layout and list numbering. Counts
// are checked again for each element as it restyles.
function settleAll(cascade: Cascade): void {
	for (const element of cascade.unsettled.keys()) {
		settleAbove(cascade, element);
		settle(cascade, element);
	}
}

// Separate from computedSlotsFor, which runs for every value read, because
// the closures here would make each call allocate a scope.
function buildComputedSlots(
	cascade: Cascade,
	element: Element,
): Slots<ComputedStyleDeclaration> {
	if (import.meta.litest) {
		if (getPseudoHost(element) !== null) {
			throw createInvariantError(
				`${getLocalName(element)} was styled apart from its host`,
			);
		}
	}
	parseStylesheetsIfStale(cascade);
	// Parsing the sheets restyles what their rules reach, which can build this
	// element's style or leave an ancestor to be matched again.
	settleAbove(cascade, element);
	const made = cascade.computedStyleCache.get(element);
	if (made !== undefined) {
		return made;
	}
	const rules = getCascadeRules(cascade, element);
	const fresh = createComputedStyle(element, rules, cascade);
	installComputedSlots(cascade, element, fresh);
	return fresh;
}

function installComputedSlots(
	cascade: Cascade,
	element: Element,
	fresh: Slots<ComputedStyleDeclaration>,
): void {
	if (import.meta.litest) {
		if (
			cascade.replacing === 0 &&
			(cascade.computedStyleCache.has(element) ||
				cascade.unsettled.has(element))
		) {
			throw createInvariantError(
				`A style was written outside a replacement: <${
					getLocalName(element)
				}>${cascade.unsettled.has(element) ? " unsettled" : ""}`,
			);
		}
	}
	const dropped = _(element as DOMElement).computedStyle;
	cascade.computedStyleCache.set(element, fresh);
	if (cascade.unstyledArrivals?.has(element)) {
		cascade.unstyledArrivals = null;
	}
	if (
		dropped !== null &&
		cascade.transitionsExist &&
		cascade.droppedStyles.some(({styles}) => styles.era === dropped.era)
	) {
		storeTransitionFallback(cascade, element, "", dropped, dropped.resolved);
	}
	// Building a fresh declaration is the other form of the style change
	// event syncResolved sees.
	processTransitionStyle(cascade, element, fresh, "");
}

/**
 * Returns the declarations a pseudo-element's own rules set on this element,
 * by property, or null if there are none. Unlike getComputedValue, this
 * doesn't include values inherited from the originating element.
 */
export function declaredPseudoProperties(
	cascade: Cascade,
	element: Element,
	pseudoElement: string,
): Readonly<Record<string, string>> | null {
	parseStylesheetsIfStale(cascade);
	const declared = computePseudoElementStyle(cascade, element, pseudoElement);
	for (const _name in declared) {
		return declared;
	}
	return null;
}

/** The text a list item's marker draws, or null when it draws none. */
export function getMarkerContent(
	cascade: Cascade,
	hostElement: Element,
): string | null {
	if (!hostElement || getNodeType(hostElement) !== hostElement.ELEMENT_NODE) {
		return null;
	}

	const display = computedSlotsFor(cascade, hostElement)
		.computedValue("display");

	if (display !== "list-item") {
		return null;
	}

	return getPseudoContent(
		cascade,
		hostElement,
		"::marker",
		computePseudoElementStyle(cascade, hostElement, "::marker"),
	);
}

// Releases the cascade's state when its document is torn down.
export function dispose(cascade: Cascade): void {
	cascade.userAgentStyles.cascades.delete(cascade);
	clearStyleCache(cascade);
	cascade.unsettled.clear();
	cascade.droppedStyles = [];
	cascade.hasResults = null;
	cascade.pseudoElementStyleCache = new WeakMap();
	cascade.pseudoDeclared = new Map();
	forgetCounters(cascade);
	if (cascade.transitionTimer !== null) {
		clearTimeout(cascade.transitionTimer);
		cascade.transitionTimer = null;
	}
	cascade.activeTransitions.clear();
	cascade.transitionEvents = [];
}

// Returns null for a box with no grid. The resolved value is then the
// computed track list, per CSSOM.
function usedGridTracks(
	cascade: Cascade,
	element: Element,
	rows: boolean,
): number[] | null {
	if (!getUsedRect(cascade, element)) {
		return null;
	}
	return cascade.layout.gridTracks(element, rows)
		?.map((size) => pxFromCells(size, rows, element),
		) ?? null;
}

// Registers the shadow tree of an element that was connected, and any nested
// in it. A root registered when it was attached is released when its host
// leaves the document.
function registerConnectedShadowRoots(
	cascade: Cascade,
	element: Element,
): void {
	const root = getShadowRoot(element) as ShadowRoot | null;
	if (root === null || !element.isConnected || cascade.shadowRoots.has(root)) {
		return;
	}
	reobserveShadowRoot(root);
	cascade.registerShadowRoot(root);
	for (const child of root.querySelectorAll("*")) {
		registerConnectedShadowRoots(cascade, child);
	}
}

// What one tree's rules depend on, used to decide what a change can restyle.
interface ScopeRules {

	// Whether any rule tests :hover. The engine uses this to decide whether the
	// terminal must report pointer motion, which costs something for every cell
	// the pointer crosses.
	hover: boolean;

	// What an element must have for a :has() to be tested on it: an id as
	// "#id", a class as ".class", a local name, or "*" for any element. A
	// change inside an element with none of these leaves every :has() result
	// unchanged.
	hasAnchors: Set<string>;

	// Whether a :has() argument starts with + or ~, so it can be anchored on an
	// element's earlier siblings as well as its ancestors. hasSiblingsDescend
	// is set when the argument then descends, as in :has(+ .a .b), so the
	// earlier siblings of a change's ancestors can be affected too.
	hasSiblings: boolean;
	hasSiblingsDescend: boolean;

	// Whether a compound with a :has() is followed by + or ~, so the rule
	// styles the anchor's later siblings and their contents.
	hasStylesSiblings: boolean;

	// Whether a :has() argument has a complex selector inside a pseudo-class,
	// as in :has(:is(.a .b)), which can test elements above the anchor. A
	// change to one of those restyles its subtree.
	hasReachesAbove: boolean;
	// The hasAnchors keys for those :has() selectors.
	hasAnchorsAbove: Set<string>;

	// The pseudo-classes used anywhere inside a :has() argument. A change to
	// one of those states can restyle an anchor's whole subtree, far from the
	// element whose state changed.
	hasStates: Set<string>;

	// Whether some :has() can't be tested on its own. hasClasses and
	// hasAttributes are the names used by the compounds containing the others,
	// both in the :has() arguments and in the compounds themselves, in
	// lowercase.
	hasUntestable: boolean;
	hasClasses: Set<string>;
	hasAttributes: Set<string>;
	// Whether a :has() is in an `of S` list, so its result changes how the
	// anchor's siblings are counted.
	hasCountsSiblings: boolean;

	// Whether a compound with ::slotted() or :host depends on its element's
	// position among its siblings, or on its children. Those elements are in
	// the host's tree, whose sibling index has none of this tree's rules.
	slottedReadsSiblings: boolean;
	hostReadsSiblings: boolean;
	// The same for :host-context(), which tests the host's ancestors, so a
	// change among the children of any of them can affect it.
	contextReadsSiblings: boolean;
	// The pseudo-classes tested by those :host-context() rules. A state change
	// affects the rules only through these.
	contextStates: Set<string>;

	// Those of a tree's several sheets, which these combine.
	sheets: ScopeRules[];
}

function createScopeRules(): ScopeRules {
	return {
		hover: false,
		hasAnchors: new Set(),
		hasSiblings: false,
		hasSiblingsDescend: false,
		hasStylesSiblings: false,
		hasReachesAbove: false,
		hasAnchorsAbove: new Set(),
		hasStates: new Set(),
		hasUntestable: false,
		hasClasses: new Set(),
		hasAttributes: new Set(),
		hasCountsSiblings: false,
		slottedReadsSiblings: false,
		hostReadsSiblings: false,
		contextReadsSiblings: false,
		contextStates: new Set(),
		sheets: [],
	};
}

function getScopeRules(cascade: Cascade, scope: Node | undefined): ScopeRules {
	const key = scope ?? cascade.document;
	let rules = cascade.summary.scopeRules.get(key);
	if (rules === undefined) {
		rules = createScopeRules();
		cascade.summary.scopeRules.set(key, rules);
	}
	return rules;
}

// Returns what a tree's sheets read together, or undefined if none reads
// anything.
function combineScopeRules(
	sheets: readonly SheetRules[],
): ScopeRules | undefined {
	const each = sheets.flatMap(({scopeRules}) => scopeRules ?? []);
	if (each.length <= 1) {
		return each[0];
	}
	const all = createScopeRules();
	each.forEach((rules) => addReads(all, rules));
	all.sheets = each;
	return all;
}

function combineSiblingIndexes(
	sheets: readonly SheetRules[],
): SiblingRuleIndex | undefined {
	const each = sheets.flatMap(({siblingIndex}) => siblingIndex ?? []);
	if (each.length <= 1) {
		return each[0];
	}
	const all = copySiblingRuleIndex(each[0]);
	each.slice(1).forEach((index) => addReads(all, index));
	return all;
}

// Adds each set, list and flag in `from` to the one with the same name.
function addReads<T extends object>(to: T, from: T): void {
	for (const name of Object.keys(from) as Array<keyof T>) {
		const value: unknown = from[name];
		const held: unknown = to[name];
		if (value === true) {
			to[name] = value as T[keyof T];
		} else if (value instanceof Set) {
			for (const each of value) {
				(held as Set<unknown>).add(each);
			}
		} else if (Array.isArray(value)) {
			for (const each of value) {
				if (!(held as unknown[]).includes(each)) {
					(held as unknown[]).push(each);
				}
			}
		} else if (typeof value === "number") {
			to[name] = (held as number) + value as T[keyof T];
		} else if (typeof value === "object" && value !== null) {
			addReads((to[name] ??= Object.create(null) as T[keyof T])!, value);
		}
	}
}

function someScopeRules(
	cascade: Cascade,
	test: (rules: ScopeRules) => boolean,
): boolean {
	for (const rules of cascade.summary.scopeRules.values()) {
		if (test(rules)) {
			return true;
		}
	}
	return false;
}

function hasStateRules(cascade: Cascade, state: string): boolean {
	return someScopeRules(cascade, (rules) => rules.hasStates.has(state));
}

// Records what the :has() arguments in a selector depend on, at any depth. A
// :has() on a pseudo-element or with :host only has meaning in its own tree,
// so it can't be tested on its own.
function fileHasRules(rules: ScopeRules, complex: CompiledComplex): void {
	const count = complex.compounds.length;
	for (let index = 0; index <= count; index++) {
		const compound = index < count ? complex.compounds[index] : null;
		const places = compound === null
			? getAskedPlaces(complex.pseudoElement)
			: compound.pseudoClasses.length > 0 ||
				compound.pseudoElement?.selects != null
			? getSiblingPlaces(compound)
			: null;
		for (const held of places?.held ?? []) {
			if (
				held.stylesSiblings ||
				(held.own && isSiblingCombinator(complex.combinators[index]))
			) {
				rules.hasStylesSiblings = true;
			}
			if (held.counted) {
				rules.hasCountsSiblings = true;
			}
			const keys = index < count && held.keys !== null ? held.keys : ["*"];
			for (const key of keys) {
				rules.hasAnchors.add(key);
				if (held.above) {
					rules.hasAnchorsAbove.add(key);
				}
			}
			rules.hasReachesAbove ||= held.above;
			rules.hasSiblings ||= held.after;
			rules.hasSiblingsDescend ||= held.descends;
			for (const state of held.states) {
				rules.hasStates.add(state);
			}
			if (held.untestable || index === count) {
				rules.hasUntestable = true;
				continue;
			}
			for (const key of held.names) {
				if (key.startsWith(".")) {
					rules.hasClasses.add(toASCIILowercase(key.slice(1)));
				} else if (key.startsWith("[")) {
					rules.hasAttributes.add(toASCIILowercase(key.slice(1, -1)));
				}
			}
		}
	}
}

// Returns the rule summaries that can affect an element: the document's, its
// own tree's, those of the tree it hosts and the tree it is slotted into, and
// those with a :has() that reads across trees. Other components' trees are
// skipped.
function getReachingScopeRules(
	cascade: Cascade,
	element: Element,
): ScopeRules[] {
	const scopeRules = cascade.summary.scopeRules;
	const reaching: ScopeRules[] = [];
	for (
		const tree of [
			cascade.document,
			getRoot(element),
			getShadowRoot(element),
			getParentShadowRoot(element),
		]
	) {
		const rules = tree ? scopeRules.get(tree as Node) : undefined;
		if (rules !== undefined && !reaching.includes(rules)) {
			reaching.push(rules);
		}
	}
	let slot = getSlotOf(element as unknown as DOMElement);
	while (slot !== null && (slot = getSlotOf(slot)) !== null) {
		const rules = scopeRules.get(getRoot(slot) as Node);
		if (rules !== undefined && !reaching.includes(rules)) {
			reaching.push(rules);
		}
	}
	for (const rules of cascade.summary.hasAcrossTrees) {
		if (!reaching.includes(rules)) {
			reaching.push(rules);
		}
	}
	return reaching;
}

// Whether the element has a tag, id or class among the keys.
function hasAnchorKey(element: Element, keys: ReadonlySet<string>): boolean {
	if (keys.has(toASCIILowercase(getLocalName(element)))) {
		return true;
	}
	const id = getAttributeValue(element, "id");
	if (id !== null && keys.has(`#${id}`)) {
		return true;
	}
	for (const name of getClassTokens(element)) {
		if (keys.has(`.${name}`)) {
			return true;
		}
	}
	return false;
}

function couldAnchorHas(
	cascade: Cascade,
	element: Element,
	above = false,
): boolean {
	return getReachingScopeRules(cascade, element).some((rules) => {
		const anchors = above ? rules.hasAnchorsAbove : rules.hasAnchors;
		return anchors.size > 0 &&
			(anchors.has("*") || hasAnchorKey(element, anchors));
	});
}

// Forgets every :has() answer given so far. When the document changes, only
// recorded answers are recomputed, and an element restyles if its answer
// changed. An anchor that was never tested can't have styled anything.
// Testing every anchor above a change against every :has() took half of a
// large page's load time.
function forgetHasAnswers(cascade: Cascade): void {
	cascade.asked = new AnswerStore();
	// A result cached here would be returned without being recorded in `asked`.
	cascade.hasResults = null;
}

// Forgets the :has() answers in a subtree that is fully restyled, including
// its shadow trees. The rest of the document keeps its answers, since nothing
// else would record them again.
function forgetHasAnswersUnder(cascade: Cascade, top: Element): void {
	cascade.hasResults = null;
	for (
		let node: Element | null = top;
		node !== null;
		node = nextElementUnder(node, top)
	) {
		cascade.asked.delete(node as unknown as DOMElement);
		const shadow = getShadowRoot(node);
		for (
			let child = shadow?.firstElementChild ?? null;
			child !== null;
			child = child.nextElementSibling
		) {
			forgetHasAnswersUnder(cascade, child as Element);
		}
	}
}

function answersOtherwise(
	cascade: Cascade,
	element: Element,
	of: "has" | "heads",
	touched: TouchedElements | null = null,
): boolean {
	return answersChanged(
		element as unknown as DOMElement,
		cascade.asked,
		of,
		{
			asked: cascade.asked,
			hasResults: (cascade.hasResults ??= new AnswerStore()),
			siblings: (cascade.siblingIndexesForMatching ??= new WeakMap()),
			filteredSiblings: (cascade.filteredSiblingsForMatching ??= new WeakMap()),
		},
		touched,
	);
}

function holdsUntestableHas(cascade: Cascade, element: Element): boolean {
	return getReachingScopeRules(cascade, element).some((rules) =>
		rules.hasUntestable);
}

// Whether any of the element's :has() answers changed since it was last
// tested.
function hasAnswersChanged(
	cascade: Cascade,
	element: Element,
	touched: TouchedElements | null,
): boolean {
	if (holdsUntestableHas(cascade, element)) {
		return true;
	}
	if (import.meta.litest) {
		if (cascade.trace !== null && cascade.asked.has(element as never)) {
			cascade.trace.asked.set(element, ++cascade.trace.clock);
		}
	}
	return answersOtherwise(cascade, element, "has", touched);
}

// Releases what left the document: elements with styles to settle or with
// pseudo-elements, and shadow roots with their rules. A host that is connected
// again registers its root then.
function releaseDeparted(cascade: Cascade): void {
	const gone = takeDeparted(cascade.document);
	if (gone === null) {
		return;
	}
	const roots = new Set<ShadowRoot>();
	for (const node of gone) {
		if (isShadowRoot(node)) {
			if (cascade.shadowRoots.delete(node)) {
				roots.add(node);
			}
		} else if (getNodeType(node) === ELEMENT_NODE) {
			const element = node as unknown as Element;
			if (cascade.unsettled.has(element)) {
				settle(cascade, element);
			}
			cascade.pseudoHosts.delete(element);
			if (cascade.pseudoWaiting?.delete(element)) {
				cascade.changedAway(element);
			}
			cascade.counterUsers.delete(element);
		}
	}
	forgetShadowRoots(cascade, roots);
	releaseRemovedNodes(cascade.document, gone);
	cascade.layout.nodesDeparted(gone);
}

// Removes the roots' rules and summaries without a full parse, which would
// renew every rule's id and invalidate every shared table. Roots that left
// the document together are handled in one pass. With one pass each, a feed
// that drops posts of a hundred components walked the whole cascade a hundred
// times.
function forgetShadowRoots(
	cascade: Cascade,
	roots: ReadonlySet<ShadowRoot>,
): void {
	if (roots.size === 0) {
		return;
	}
	const summary = cascade.summary;
	for (const root of roots) {
		const kept = cascade.trees.get(root)?.kept;
		if (kept === undefined) {
			cascade.departedRules.delete(root);
		} else {
			cascade.departedRules.set(root, kept);
		}
		cascade.rootsPending?.delete(root);
		summary.siblingRuleIndexes.delete(root);
		summary.scopeRules.delete(root);
	}
	// Recompute the cross-tree flags from the remaining trees.
	const live = new Set(
		[...summary.scopeRules.values()].flatMap((rules) =>
			[rules, ...rules.sheets]),
	);
	summary.hasAcrossTrees = summary.hasAcrossTrees.filter((rules) =>
		live.has(rules));
	summary.readsAcrossTrees = false;
	summary.contextReadsSiblings = false;
	for (const rules of live) {
		summary.readsAcrossTrees ||=
			rules.slottedReadsSiblings ||
			rules.hostReadsSiblings ||
			rules.contextReadsSiblings;
		summary.contextReadsSiblings ||= rules.contextReadsSiblings;
	}
	dropScopedRules(cascade, roots);
	dropUnusedRootRules(cascade);
	// Recorded :has() answers are kept, since no element outside the tree is
	// restyled to record them again.
	cascade.hasResults = null;
}

// How many tokens, candidate lists and unused root rules are kept when a
// shadow tree leaves.
const KEPT_TOKENS = 1024;
const KEPT_CANDIDATE_LISTS = 2048;
const KEPT_ROOT_RULES = 64;

// Drops the shared tables after rules are dropped, once there are many. Their
// keys hold the ids of the rules, and tables a token reaches outlive the
// elements that filled them. A few are kept for elements that come back.
function trimSharedTables(cascade: Cascade): void {
	if (cascade.passedTokens.size > KEPT_TOKENS) {
		cascade.sharedRoot = new Map();
		cascade.passedTokens = new Map();
	}
}

// Drops rules that no tree uses, once there are many. A component can adopt a
// separate sheet for each instance, so these would otherwise accumulate. A few
// are kept for components that come back.
function dropUnusedRootRules(cascade: Cascade): void {
	const used = new Set<RootRules | undefined>();
	for (const tree of cascade.trees.values()) {
		used.add(tree.kept);
	}
	const {rootRules, sheetRules} = cascade.summary;
	const unused: string[] = [];
	for (const [key, kept] of rootRules) {
		if (!used.has(kept)) {
			unused.push(key);
		}
	}
	if (unused.length <= KEPT_ROOT_RULES) {
		return;
	}
	for (const key of unused) {
		rootRules.delete(key);
	}
	const sheets = getTreeSheets(cascade);
	for (const [key, sheet] of sheetRules) {
		if (!sheets.has(sheet)) {
			sheetRules.delete(key);
		}
	}
}

// Removes the trees' rules from everywhere the cascade files them.
function dropScopedRules(
	cascade: Cascade,
	roots: ReadonlySet<ShadowRoot>,
): void {
	for (const root of roots) {
		cascade.trees.delete(root);
	}
	treesChanged(cascade);
	const index = cascade.ruleIndex;
	if (index !== null && index.candidates.size > KEPT_CANDIDATE_LISTS) {
		index.candidates = new Map();
	}
}

// Queues the root's sheets to be read at the next style read, together with
// any other roots that changed.
function syncShadowRoot(cascade: Cascade, root: ShadowRoot): void {
	(cascade.rootsPending ??= new Set()).add(root);
}

// The rules parsed from a root's sheets, with the summaries filed for them.
// Shared by every root that holds the same sheets, such as the instances of a
// component that adopts them.
interface RootRules {
	// One for each sheet that has rules.
	sheets: SheetRules[];
	scopeRules: ScopeRules | undefined;
	siblingIndex: SiblingRuleIndex | undefined;
	// What the elements at the top of the trees share and pass down, by what
	// their host passes down.
	tables: WeakMap<object, Map<string, ResolvedValues>> | null;
	tokens: WeakMap<PassedToken, Map<string, PassedToken>> | null;
}

// The rules of one of a shadow root's sheets, in the order they are written.
// Shared by every root that holds the sheet, whatever other sheets it holds.
export interface SheetRules {
	rules: ParsedCSSRule[];
	// Whether the rules have their layer ranks.
	ranked: boolean;
	// Those that style pseudo-elements, once read.
	pseudo: readonly ParsedCSSRule[] | null;
	filing: SheetFiling | null;
	scopeRules: ScopeRules | undefined;
	siblingIndex: SiblingRuleIndex | undefined;
}

// A shadow root's sheet, filed for lookup.
export interface SheetFiling {
	// Unique to this filing, so candidate lists can be keyed by it.
	id: number;
	buckets: RuleBuckets;
	ancestorBits: Array<readonly number[] | undefined>;
	// Whether any of the rules is copied for each tree.
	copied: boolean;
	// Whether any of the rules is a ::slotted() rule.
	slotted: boolean;
	quirks: boolean;
}

// Parses the root's sheets, or takes the rules of another root that holds the
// same sheets.
function parseRootSheets(
	cascade: Cascade,
	root: ShadowRoot,
): TreeRules | undefined {
	const sheets = getShadowStyleSheets(root);
	if (sheets.length === 0) {
		return undefined;
	}
	for (const sheet of sheets) {
		_(sheet).sync!();
	}
	const {rootRules, scopeRules, siblingRuleIndexes} = cascade.summary;
	const known = getRootKey(root, sheets);
	let kept = known === null ? undefined : rootRules.get(known);
	if (kept === undefined) {
		const read = sheets
			.map((sheet) => parseRootSheet(cascade, root, sheet))
			.filter(({rules}) => rules.length > 0);
		kept = {
			sheets: read,
			scopeRules: combineScopeRules(read),
			siblingIndex: combineSiblingIndexes(read),
			tables: null,
			tokens: null,
		};
		// A tree whose sheets are already known adds no rules.
		treesChanged(cascade);
		// Reading a sheet's rules for the first time can change its version, so
		// the key is made again.
		const key = getRootKey(root, sheets);
		if (key !== null) {
			rootRules.set(key, kept);
		}
	}
	if (kept.sheets.length === 0) {
		return undefined;
	}
	if (kept.scopeRules !== undefined) {
		scopeRules.set(root, kept.scopeRules);
	}
	if (kept.siblingIndex !== undefined) {
		siblingRuleIndexes.set(root, kept.siblingIndex);
	}
	cascade.scopedTrees.add(root);
	const tree: TreeRules = {
		root,
		serial: ++cascade.treesRead,
		kept,
		scoped: null,
	};
	cascade.trees.set(root, tree);
	return tree;
}

// Returns the keys of the root's sheets, or null if no other root can hold the
// same ones. A root's own <style> is never in another.
function getRootKey(
	root: ShadowRoot,
	sheets: readonly CSSStyleSheet[],
): string | null {
	const keys = sheets.map((sheet) =>
		_(sheet).ownerNode === null ? getSheetKey(root, sheet) : null);
	return keys.includes(null) ? null : keys.join(" ");
}

// Returns what the rules of the root's sheet depend on, or null if they are
// different each time they are read.
function getSheetKey(root: ShadowRoot, sheet: CSSStyleSheet): string | null {
	const {serial, version, disabled} = _(sheet);
	return isUAShadowTree(root) || !isSharedAcrossRoots(sheet)
		? null
		: `${serial}.${version}${disabled ? "!" : ""}@${sheet.media.mediaText}`;
}

// Parses one of the root's sheets, or returns the rules already read from it.
function parseRootSheet(
	cascade: Cascade,
	root: ShadowRoot,
	sheet: CSSStyleSheet,
): SheetRules {
	const {scopeRules, sheetRules, siblingRuleIndexes} = cascade.summary;
	const known = getSheetKey(root, sheet);
	const kept = known === null ? undefined : sheetRules.get(known);
	if (kept !== undefined) {
		return kept;
	}
	const document = cascade.parsedRules;
	const rules = cascade.parsedRules = [] as ParsedCSSRule[];
	try {
		parseStyleSheet(cascade, sheet, root);
	} finally {
		cascade.parsedRules = document;
	}
	const read: SheetRules = {
		rules,
		ranked: false,
		pseudo: null,
		filing: null,
		scopeRules: scopeRules.get(root),
		siblingIndex: siblingRuleIndexes.get(root),
	};
	// The next sheet's are filed under the root as well.
	scopeRules.delete(root);
	siblingRuleIndexes.delete(root);
	const key = getSheetKey(root, sheet);
	if (key !== null) {
		sheetRules.set(key, read);
	}
	return read;
}

function isSharedAcrossRoots(sheet: CSSStyleSheet): boolean {
	const slots = _(sheet);
	if (slots.sharedAt !== slots.version) {
		slots.shared = sharesAcrossRoots(sheet);
		slots.sharedAt = slots.version;
	}
	return slots.shared;
}

// Whether a sheet's rules are the same in every root that holds it. An
// unnamed layer is a layer of its own each time it is read.
function sharesAcrossRoots(
	container: CSSStyleSheet | CSSGroupingRule,
): boolean {
	for (const rule of getChildRules(container)) {
		if (implementsInterface(rule, CSSLayerBlockRule) && !rule.name) {
			return false;
		}
		if (
			implementsInterface(rule, CSSGroupingRule) && !sharesAcrossRoots(rule)
		) {
			return false;
		}
	}
	return true;
}

// Reads the sheets of the roots collected during a mutation batch in one
// pass.
function syncPendingRoots(cascade: Cascade): void {
	const roots = cascade.rootsPending;
	cascade.rootsPending = null;
	if (roots !== null && roots.size > 0) {
		syncShadowRoots(cascade, roots);
	}
}

// The roots' sheets are read again, and their rules filed among the rest
// in one merge.
function syncShadowRoots(
	cascade: Cascade,
	roots: ReadonlySet<ShadowRoot>,
): void {
	if (cascade.stylesheetsDirty || cascade.documentSheets === null) {
		cascade.stylesheetsDirty = true;
		return;
	}
	// A root's first sheets, such as those a component adopts, replace nothing,
	// so the shared tables can be kept.
	const dropped = new Set<ShadowRoot>();
	for (const root of roots) {
		if (cascade.scopedTrees.delete(root) || cascade.trees.has(root)) {
			dropped.add(root);
		}
		cascade.summary.siblingRuleIndexes.delete(root);
		cascade.summary.scopeRules.delete(root);
	}
	if (dropped.size > 0) {
		dropScopedRules(cascade, dropped);
		trimSharedTables(cascade);
	}
	const read: ShadowRoot[] = [];
	const fresh: TreeRules[] = [];
	for (const root of roots) {
		const tree = parseRootSheets(cascade, root);
		if (tree !== undefined) {
			fresh.push(tree);
		}
		if (tree !== undefined || dropped.has(root)) {
			read.push(root);
		}
	}
	if (dropped.size > 0) {
		dropUnusedRootRules(cascade);
	}
	if (fresh.length > 0) {
		if (rankRules(cascade, cascade.parsedRules.length, fresh)) {
			sortRulesForCascade(cascade);
		}
	}
	// A tree's rules can select its own elements, parts in the trees below
	// them, its host and its slotted elements. Each gets its pseudo-elements as
	// it is restyled. The host's other descendants only inherit. A tree nested
	// in another tree in this list restyles with that tree, so each subtree is
	// restyled once.
	const trees = new Set(
		read.filter(
			(root) =>
				!cascade.returnedRoots?.has(root) ||
		cascade.departedRules.get(root) !== cascade.trees.get(root)?.kept,
		),
	);
	for (const root of trees) {
		const host = root.host as Element | null;
		if (host !== null && isUnderTrees(host, trees)) {
			continue;
		}
		if (host !== null) {
			if (!host.isConnected) {
				cascade.changedAway(host);
			}
			noteRestyledUnder(cascade, host);
			markStale(cascade, host);
		}
		for (const child of root.children) {
			invalidateSubtree(cascade, child, true, true, true);
		}
		// The tree was restyled above. What remains is what inherits from it or
		// the host: slotted elements, and the host's children that no slot took.
		if (host !== null) {
			attachPseudoElementsToElement(cascade, host);
			for (const slot of root.querySelectorAll("slot")) {
				forEachAssigned(slot, (assigned) => {
					restyleInherited(cascade, assigned);
				});
			}
			for (
				let child = host.firstElementChild;
				child !== null;
				child = child.nextElementSibling
			) {
				if (flatParentElement(child) === host) {
					restyleInherited(cascade, child as Element);
				}
			}
		}
	}
}

// Whether the element is in one of the trees, or in a tree under one.
function isUnderTrees(
	element: Element,
	trees: ReadonlySet<ShadowRoot>,
): boolean {
	for (
		let root = getRoot(element); isShadowRoot(root); root = getRoot(root.host)
	) {
		if (trees.has(root)) {
			return true;
		}
	}
	return false;
}

// Visits the elements assigned to a slot. If one is itself a slot, visits its
// assigned elements too.
function forEachAssigned(
	slot: Element,
	visit: (assigned: Element) => void,
): void {
	for (const child of flatChildren(slot)) {
		if (!isAssignedTo(child, slot)) {
			continue;
		}
		const assigned = child as unknown as Element;
		visit(assigned);
		if (getHTMLLocalName(assigned) === "slot") {
			forEachAssigned(assigned, visit);
		}
	}
}

// Whether a flat child of the slot is an element the slot was given.
function isAssignedTo(child: globalThis.Node, slot: Element): boolean {
	return getNodeType(child as unknown as Node) === ELEMENT_NODE &&
		child.parentNode !== (slot as unknown as typeof child.parentNode) &&
		flatParentElement(child) === slot;
}

export interface TreeRules {
	root: ShadowRoot;
	// The order in which trees were read, which breaks ties between rules of
	// different trees.
	serial: number;
	kept: RootRules;
	// This tree's own copy of each kept rule that needs to name its tree.
	scoped: Map<ParsedCSSRule, ParsedCSSRule> | null;
}

// The sheets of every tree, once each.
function getTreeSheets(cascade: Cascade): Set<SheetRules> {
	const sheets = new Set<SheetRules>();
	for (const kept of cascade.summary.rootRules.values()) {
		for (const sheet of kept.sheets) {
			sheets.add(sheet);
		}
	}
	for (const {kept} of cascade.trees.values()) {
		for (const sheet of kept.sheets) {
			sheets.add(sheet);
		}
	}
	return sheets;
}

function treesChanged(cascade: Cascade): void {
	cascade.treePseudoRules = null;
	if (cascade.pseudoSubjects !== null) {
		cascade.pseudoSubjects.current = false;
	}
	cascade.combinedDeclarations.clear();
}

function getTreePseudoRules(
	cascade: Cascade,
): ReadonlyMap<string, readonly ParsedCSSRule[]> {
	let byType = cascade.treePseudoRules;
	if (byType === null) {
		byType = new Map();
		for (const sheet of getTreeSheets(cascade)) {
			sheet.pseudo ??= sheet.rules.filter((rule) =>
				getPseudoElement(rule) !== undefined);
			for (const rule of sheet.pseudo) {
				addToType(byType, rule);
			}
		}
		cascade.treePseudoRules = byType;
	}
	return byType;
}

function addToType(
	byType: Map<string, ParsedCSSRule[]>,
	rule: ParsedCSSRule,
): void {
	const type = getPseudoElement(rule)!;
	const rules = byType.get(type);
	if (rules === undefined) {
		byType.set(type, [rule]);
	} else {
		rules.push(rule);
	}
}

export function hasPseudoRules(cascade: Cascade, type: string): boolean {
	return cascade.pseudoRulesByType.has(type) ||
		getTreePseudoRules(cascade).has(type);
}

// Everything restyles, as it does when a stylesheet changes.
function restyleAll(cascade: Cascade): void {
	dropCache(cascade);
	forgetHasAnswers(cascade);
	const root = cascade.document.documentElement;
	if (root) {
		cascade.layout.invalidate(root);
	} else {
		cascade.layout.invalidateFrame();
	}
}

// Returns the text of a content value: its strings, the values of counter()
// and counters() at the pseudo-element, and the element's attributes for
// attr() (CSS 2 §12.2).
function evaluateContent(
	cascade: Cascade,
	element: Element,
	pseudoType: string,
	content: string,
): string {
	let names: Set<string> | null = null;
	const text = CSSValues.getContentText(content, (name, args) => {
		if (name === "attr") {
			const attribute = toASCIILowercase(args[0]?.name ?? "");
			let read = attributeReaders.get(element);
			if (read === undefined) {
				attributeReaders.set(element, (read = new Set()));
			}
			read.add(attribute);
			return getAttributeValue(element, attribute) ?? "";
		}
		if (name !== "counter" && name !== "counters") {
			return null;
		}
		const counterName = args[0]?.name ?? "";
		const style = args[name === "counter" ? 1 : 2]?.name || "decimal";
		(names ??= new Set()).add(counterName);
		const counters = getCounters(cascade, element, pseudoType);
		const values = counters
			.filter((counter) => counter.name === counterName)
			.map((counter) => counter.value);
		if (values.length === 0) {
			values.push(0);
		}
		if (name === "counter") {
			return CSSValues.formatCounterValue(values.at(-1)!, style);
		}
		const separator = args[1]?.value ?? "";
		return values
			.map((value) => CSSValues.formatCounterValue(value, style))
			.join(separator);
	});
	if (names !== null) {
		let read = cascade.counterUsers.get(element);
		if (read === undefined) {
			cascade.counterUsers.set(element, (read = new Map()));
		}
		read.set(pseudoType, {content, text, names});
	}
	return text;
}

interface CounterRead {
	content: string;
	text: string;
	names: ReadonlySet<string>;
}

// Whether the element's generated content reads a counter in `names`. Null
// means any counter.
function readsCounterNames(
	cascade: Cascade,
	element: Element,
	names: ReadonlySet<string> | null,
): boolean {
	const read = cascade.counterUsers.get(element);
	if (read === undefined) {
		return false;
	}
	if (names === null) {
		return true;
	}
	for (const each of read.values()) {
		for (const name of each.names) {
			if (names.has(name)) {
				return true;
			}
		}
	}
	return false;
}

// Adds the counter names that a key resets, steps or sets to `names`.
function addCounterKeyNames(key: CounterKey | null, names: Set<string>): void {
	for (const name of key?.names ?? []) {
		names.add(name);
	}
}

function isHiddenKey(key: CounterKey | null): boolean {
	return key?.hidden === true;
}

function noteStaleCounterNames(
	cascade: Cascade,
	names: ReadonlySet<string> | null,
): void {
	cascade.countersStale = true;
	if (names === null) {
		cascade.staleCounterNames = null;
	} else if (cascade.staleCounterNames !== null) {
		for (const name of names) {
			cascade.staleCounterNames.add(name);
		}
	}
}

function flatDescendants(element: Element): Element[] {
	return addFlatDescendants(element, []);
}

function addFlatDescendants(element: Element, found: Element[]): Element[] {
	for (const child of flatChildren(element)) {
		if (getNodeType(child) === ELEMENT_NODE) {
			found.push(child as Element);
			addFlatDescendants(child as Element, found);
		}
	}
	return found;
}

// Whether the element, and what it is in, have the keys of a rule that tests
// a state on it.
function isStateAnchor(
	cascade: Cascade,
	element: Element,
	anchor: StateAnchor,
): boolean {
	return couldAnchor(cascade, element, anchor) &&
		(anchor.ancestorBits === undefined ||
			hasFilterBits(getAncestorFilter(cascade, element), anchor.ancestorBits));
}

// Returns which descendants a change to these states on the element can
// restyle: an empty list for none, the subjects that describe them, or null
// for any.
function getStateSubjects(
	cascade: Cascade,
	element: Element,
	states: readonly string[],
): {subjects: StateAnchor[]; passes: boolean} | null {
	parseStylesheetsIfStale(cascade);
	const subjects: StateAnchor[] = [];
	let passes = false;
	for (const state of states) {
		for (const anchor of cascade.summary.descendantPseudoClasses.get(state) ??
			[]) {
			if (isStateAnchor(cascade, element, anchor)) {
				if (anchor.passes) {
					passes = true;
				} else if (anchor.reach == null) {
					return null;
				} else {
					subjects.push(anchor.reach);
				}
			}
		}
	}
	return {subjects, passes};
}

// Restyles each element under `root`, including in shadow trees, that matches
// a subject or is a child of one whose display blockifies it.
function restyleSubjectsUnder(
	cascade: Cascade,
	root: Element,
	subjects: readonly StateAnchor[],
): void {
	noteRestyledUnder(cascade, root);
	// Subjects whose rules set inherited values. These are walked after every
	// subject under the root has been restyled for its own rules.
	const passing: Element[] = [];
	const visit = (top: Element, self: boolean): void => {
		for (
			let node: Element | null = top;
			node !== null;
			node = nextElementUnder(node, top)
		) {
			if (node !== root || !self) {
				const parent = flatParentElement(node);
				const named = subjects.filter(
					(subject) =>
						couldAnchor(cascade, node!, subject) ||
					(subject.children === true &&
						parent !== null &&
						(parent === root || couldAnchor(cascade, parent, subject))),
				);
				if (named.some((subject) =>
					subject.subtree === true && subject.selects === true)) {
					invalidateSubtree(cascade, node);
					node = lastElementUnder(node);
					continue;
				}
				if (named.some((subject) => subject.subtree === true)) {
					passing.push(node);
				} else if (named.length > 0) {
					markStale(cascade, node);
					attachPseudoElementsToElement(cascade, node);
				}
			}
			const shadow = getShadowRoot(node);
			for (
				let child = shadow?.firstElementChild ?? null;
				child !== null;
				child = child.nextElementSibling
			) {
				visit(child as Element, false);
			}
		}
	};
	visit(root, true);
	for (const node of passing) {
		restyleInherited(cascade, node);
	}
}

// Returns the keys a later sibling needs in order to be styled through a
// state that changed on the element. They come from the compound after each
// sibling combinator. Null means any sibling, and an empty list means none.
function getSiblingTargets(
	cascade: Cascade,
	element: Element,
	states: readonly string[],
): ElementKeys[] | null {
	parseStylesheetsIfStale(cascade);
	const targets: ElementKeys[] = [];
	for (const state of states) {
		for (const anchor of cascade.summary.siblingPseudoClasses.get(state) ??
			[]) {
			if (couldAnchor(cascade, element, anchor)) {
				if (anchor.siblingTarget === undefined) {
					return null;
				}
				targets.push(...anchor.siblingTarget);
			}
		}
	}
	return targets;
}

const RECENT_RULE_LISTS = 16;

// Siblings such as list items or table cells usually match the same rules, so
// a finished list is compared with the last few shared lists and reused if
// equal. Shared lists are frozen. A list with a rule that names its tree
// isn't shared, since the cascade outlives the tree.
function isSameRuleList(
	recent: readonly CascadedRule[],
	rules: readonly CascadedRule[],
): boolean {
	if (recent.length !== rules.length) {
		return false;
	}
	for (let index = 0; index < rules.length; index++) {
		if (recent[index] !== rules[index]) {
			return false;
		}
	}
	return true;
}

function shareRuleList(
	cascade: Cascade,
	rules: CascadedRule[],
): CascadedRule[] {
	const recents = cascade.recentRuleLists;
	for (let index = 0; index < recents.length; index++) {
		if (isSameRuleList(recents[index], rules)) {
			return recents[index];
		}
	}
	for (let index = 0; index < rules.length; index++) {
		if (rules[index].scope !== undefined) {
			return rules;
		}
	}
	const shared = Object.freeze(rules.slice()) as CascadedRule[];
	cascade.recentRuleLists[cascade.nextRecentRuleList] = shared;
	cascade.nextRecentRuleList =
		(cascade.nextRecentRuleList + 1) % RECENT_RULE_LISTS;
	return shared;
}

function getCascadeRules(cascade: Cascade, element: Element): CascadedRule[] {
	parseStylesheetsIfStale(cascade);
	let outerReads: unknown[] | null = null;
	let outerPlaces = 0;
	if (import.meta.litest) {
		if (cascade.trace !== null) {
			outerReads = beginMatchReads((cascade.trace.reads = []));
		}
		outerPlaces = takePlacesRead();
	}
	const rules = getMatchingRules(cascade, element);
	if (getDeclaredDirection(element) === "auto") {
		(cascade.autoDirections ??= new WeakMap())
			.set(element, getDirectionality(element));
	}
	if (import.meta.litest) {
		cascade.placesRead = takePlacesRead();
		addPlacesRead(outerPlaces);
		if (cascade.trace !== null) {
			const reads = cascade.trace.reads!;
			cascade.trace.reads = outerReads;
			endMatchReads(outerReads);
			fileMatchReads(cascade.trace, element, reads);
			checkReadsNamed(cascade.trace, element, reads, cascade.placesRead);
			if (cascade.trace.candidates !== null) {
				cascade.trace.labels.set(
					element,
					getCandidateReads(cascade.trace.candidates, cascade.trace.readSets),
				);
			}
		}
	}
	const hints = getHintRule(element);
	if (hints === null) {
		return shareRuleList(cascade, rules);
	}
	// Author level, zero specificity, ahead of the author rules and layers
	// of the element's own tree (HTML §15.1).
	const root = getRoot(element) as unknown as Node;
	let at = 0;
	while (
		at < rules.length &&
		(rules[at].origin === "ua" || isFromInnerTree(rules[at], root))
	) {
		at++;
	}
	return shareRuleList(cascade, [
		...rules.slice(0, at),
		hints,
		...rules.slice(at),
	]);
}

// Returns the revision to compare against for a style left unsettled now: the
// revision of the change being handled, or a new one if there is none.
function getChangeRevision(cascade: Cascade): number {
	return cascade.batching || cascade.changedSince !== Infinity
		? cascade.changedSince
		: ++cascade.revision;
}

// Handles a state change on the element, which restyles if a rule tests the
// state on its subject and could match it. Its subtree and shadow tree restyle
// if a rule tests the state above its subject, as in `:hover .x` or
// `:host(:focus)`, or sets an inherited property. Its later siblings restyle if
// a rule tests the state before + or ~.
function invalidateForState(
	cascade: Cascade,
	element: Element,
	states: readonly string[],
	contextScans?: Set<Element>,
): void {
	if (!element.isConnected) {
		cascade.changedAway(element);
	}
	// An `of S` list can test the state, so its matching siblings must be
	// counted again.
	cascade.filteredSiblingsForMatching = null;
	const reach = getStateSubjects(cascade, element, states);
	const subjects = reach === null ? null : reach.subjects;
	if (reach !== null && reach.passes) {
		// Subjects are restyled first, since they may match different rules than
		// before.
		if (reach.subjects.length > 0) {
			restyleSubjectsUnder(cascade, element, reach.subjects);
		}
		restyleInherited(cascade, element);
	} else if (subjects === null) {
		invalidateSubtree(cascade, element);
	} else {
		// The box of a fullscreen element comes from no rule.
		if (
			states.includes("fullscreen") || states.some((state) =>
				cascade.summary.ownPseudoClasses.get(state)?.some((anchor) =>
					isStateAnchor(cascade, element, anchor)))
		) {
			markStale(cascade, element);
			attachPseudoElementsToElement(cascade, element);
		}
		if (subjects.length > 0) {
			restyleSubjectsUnder(cascade, element, subjects);
		}
	}
	const targets = getSiblingTargets(cascade, element, states);
	if (targets === null || targets.length > 0) {
		invalidateLaterSiblings(cascade, element, targets);
	}
	invalidateSlotted(cascade, element);
	const parent = getParentElement(element);
	if (parent !== null) {
		restyleAcrossTrees(cascade, parent, {states, contextScans});
	}
}

// Flushes pending changes. Every author-facing style read calls this, so a
// value read right after a DOM change is current. It only settles style.
// Values that need measuring run layout first, through getUsedRect. The
// engine's own reads never flush. Not re-entrant: layout and paint resolve
// styles as they run, so a flush from inside them would recurse.
function flushCascadeStyle(cascade: Cascade): void {
	if (cascade.flushing) {
		return;
	}
	cascade.flushing = true;
	try {
		if (flushStyle(cascade.document)) {
			cascade.usedValues = new WeakMap();
		}
	} finally {
		cascade.flushing = false;
	}
}

/**
 * Test check that compares each frame's cached styles with styles computed
 * with every cache dropped. Throws, naming the values, if any value served
 * from an element's cached style differs.
 */
export function checkStylesFromScratch(cascade: Cascade): void {
	// As layout does before it reads a style.
	if (cascade.appendedRules.length > 0 || cascade.rootsPending !== null) {
		parseStylesheetsIfStale(cascade);
	}
	if (import.meta.litest) {
		// Run even when no change was traced. After a rule is added or removed, a
		// shadow root is attached or a slot's children change, every style must
		// still hold the rules its element matches.
		if (cascade.trace !== null) {
			checkReadersRestyled(cascade, []);
		}
	}
	settleAll(cascade);
	// Layout does this first too. A control whose appearance changed restyles
	// its parts.
	settleAppearances(cascade);
	const elements: Element[] =
		[...cascade.document.querySelectorAll("*")] as Element[];
	for (const root of cascade.shadowRoots) {
		elements.push(...root.querySelectorAll("*") as unknown as Element[]);
	}
	const before = new Map<Element, Map<string, string>>();
	for (const element of elements) {
		const slots = cascade.computedStyleCache.get(element);
		// A transition's values move with time, and resolving again would
		// restart it.
		if (slots === undefined || cascade.activeTransitions.has(element)) {
			continue;
		}
		const values = new Map<string, string>();
		for (const property of getAllResolved(slots)) {
			values.set(property, getComputedValue(element, property));
		}
		before.set(element, values);
	}
	const differences: string[] = [];
	styleFromNothing(cascade, () => {
		for (const [element, values] of before) {
			for (const [property, value] of values) {
				const now = getComputedValue(element, property);
				if (now !== value) {
					differences.push(
						`${getElementLabel(element)} ` +
							`${property} ${JSON.stringify(value)}, from nothing ${
								JSON.stringify(now)
							}`,
					);
				}
			}
		}
	});
	if (differences.length > 0) {
		throw createInvariantError(
			`A style differs from one from nothing at ${
				differences.slice(0, 8).join("; ")
			}`,
		);
	}
}

// Runs `read` with every style cache empty, then restores the caches, so the
// check has no effect the page could observe.
function styleFromNothing(cascade: Cascade, read: () => void): void {
	const kept = {
		era: cascade.era,
		usedValues: cascade.usedValues,
		computedStyleCache: cascade.computedStyleCache,
		droppedStyles: cascade.droppedStyles,
		unsettled: cascade.unsettled,
		hasResults: cascade.hasResults,
		asked: cascade.asked,
		pseudoElementStyleCache: cascade.pseudoElementStyleCache,
		pseudoDeclared: cascade.pseudoDeclared,
		listNumberings: cascade.listNumberings,
		counterSets: cascade.counterSets,
		counterEnds: cascade.counterEnds,
		counterKeys: cascade.counterKeys,
		countersCounted: cascade.countersCounted,
		countersStale: cascade.countersStale,
		staleCounterNames: cascade.staleCounterNames,
		uncheckedCounters: cascade.uncheckedCounters,
		sharedRoot: cascade.sharedRoot,
		passedTokens: cascade.passedTokens,
		usedAppearances: cascade.usedAppearances,
		appearancesBefore: cascade.appearancesBefore,
	};
	// dropCache() clears this map in place, whereas it replaces the others.
	cascade.unsettled = new Map();
	dropCache(cascade);
	cascade.droppedStyles = [];
	cascade.sharedRoot = new Map();
	cascade.passedTokens = new Map();
	// :has() answers given during the check must not be recorded as the page's.
	cascade.asked = new AnswerStore();
	const displaced = new Map<Element, ComputedStyleSlots | null>();
	displacedStyles = displaced;
	try {
		read();
	} finally {
		displacedStyles = null;
		for (const [element, style] of displaced) {
			_(element as DOMElement).computedStyle = style;
		}
		Object.assign(cascade, kept);
	}
}

// Checks that a style value read by the page equals the value computed from
// empty caches at that moment, whatever was written and read before. The
// per-frame check only sees the styles that exist at a frame, as of the
// frame's time.
function checkReadFromScratch(
	cascade: Cascade,
	element: Element,
	property: string,
	value: string,
): void {
	if (
		cascade.checkingRead ||
		cascade.batching ||
		cascade.layout.inPass ||
		cascade.appendedRules.length > 0 ||
		cascade.rootsPending !== null ||
		getPseudoHost(element) !== null ||
		!element.isConnected ||
		isTransitioning(cascade, element)
	) {
		return;
	}
	cascade.checkingRead = true;
	let now = value;
	try {
		styleFromNothing(cascade, () => {
			now = getComputedValue(element, property);
		});
	} finally {
		cascade.checkingRead = false;
	}
	if (now !== value) {
		throw createInvariantError(
			`A style read differs from one from nothing at ${
				getElementLabel(element)
			} ${property} ${
				JSON.stringify(value)
			}, from nothing ${JSON.stringify(now)}`,
		);
	}
}

interface DroppedStyles {
	styles: StyleCache;
	pseudoStyles: WeakMap<Element, PseudoStyleDeclaration[]>;
	// The layout pass the drop came in, or the one running then.
	pass: number;
}

function dropCache(cascade: Cascade): void {
	// Every computed style ever handed out re-resolves on its next read.
	cascade.appearancesBefore ??= cascade.usedAppearances;
	cascade.usedAppearances = new WeakMap();
	cascade.siblingIndexesForMatching = null;
	cascade.filteredSiblingsForMatching = null;
	cascade.usedValues = new WeakMap();
	const {layout} = cascade;
	cascade.droppedStyles = [
		{
			styles: cascade.computedStyleCache,
			pseudoStyles: cascade.pseudoElementStyleCache,
			pass: layout.pass,
		},
		...cascade.droppedStyles.filter(({pass}) =>
			pass === layout.pass || (layout.inPass && pass === layout.pass - 1),
		),
	];
	clearStyleCache(cascade);
	cascade.unsettled.clear();
	cascade.hasResults = null;
	cascade.pseudoElementStyleCache = new WeakMap();
	cascade.pseudoDeclared = new Map();
	cascade.listNumberings = new WeakMap();
	forgetCounters(cascade);
}

// The box a child's or a pseudo-element's percentage resolves against,
// measured behind the same flush a rect read takes.
function contentBox(cascade: Cascade, element: Element): DOMRect | null {
	if (!getUsedRect(cascade, element)) {
		return null;
	}
	return toPxRect(cascade.layout.contentRect(element), element);
}

// Returns the subjects that describe which descendants a class change can
// restyle, from the rules that test the added and removed classes. Null if
// any descendant may restyle or the old value is unknown.
function classChangeSubjects(
	cascade: Cascade,
	element: Element,
	oldValue: string | null,
	classes: readonly string[],
): StateAnchor[] | null {
	if (oldValue === null || cascade.summary.reachingAttributes.has("class")) {
		return null;
	}
	const anchors: StateAnchor[] = [];
	for (const reach of cascade.summary.attributeReaches.get("class") ?? []) {
		if (couldAnchor(cascade, element, reach.anchor)) {
			if (reach.subjects === null) {
				return null;
			}
			anchors.push(reach.subjects);
		}
	}
	return classes.every((token) => addClassSubjects(cascade, token, anchors))
		? anchors
		: null;
}

// Adds the subjects for an added or removed class. Returns false if they
// can't be listed.
function addClassSubjects(
	cascade: Cascade,
	token: string,
	anchors: StateAnchor[],
): boolean {
	const subjects = cascade.summary.classSubjects.get(token);
	if (subjects === null) {
		return false;
	}
	if (subjects !== undefined) {
		for (let index = 0; index < subjects.length; index++) {
			anchors.push(subjects[index]);
		}
	}
	return true;
}

// Handles :hover or :active moving from one element to another. The state
// applies to an element and its flat-tree ancestors, so only elements in one
// of the two chains but not both have changed.
function chainStateChange(
	cascade: Cascade,
	previous: Element | null,
	next: Element | null,
	state: string,
	apply: () => void,
): void {
	const getChain = (element: Element | null): Set<Element> => {
		const chain = new Set<Element>();
		for (
			let node: Element | null = element; node; node = flatParentElement(node)
		) {
			chain.add(node);
		}
		return chain;
	};
	const previousChain = getChain(previous);
	const nextChain = getChain(next);
	const changed = new Set<Element>();
	for (const node of previousChain) {
		if (!nextChain.has(node)) {
			changed.add(node);
		}
	}
	for (const node of nextChain) {
		if (!previousChain.has(node)) {
			changed.add(node);
		}
	}
	const hasRules = hasStateRules(cascade, state);
	let traced: TracedChange[] | null = null;
	if (import.meta.litest) {
		if (cascade.trace !== null) {
			traced = getTracedStateChanges(cascade.trace, changed, [state]);
		}
	}
	apply();
	// Outermost first, so one scan for :host-context() covers those below
	// it.
	const contextScans = new Set<Element>();
	cascade.handleAsOneChange(() => {
		for (const node of [...changed].reverse()) {
			invalidateForState(cascade, node, [state], contextScans);
		}
		if (hasRules) {
			restyleHasStateAnchors(cascade, changed);
		}
	});
	if (import.meta.litest) {
		if (traced !== null) {
			cascade.trace!.unchecked.push(...traced);
		}
	}
}

// Restyles :has() anchors after a state tested in a :has() argument changed
// on these elements. Anchors are found the same way as for a mutation. If an
// argument reads above its anchor, any answer may change.
function restyleHasStateAnchors(
	cascade: Cascade,
	changed: Iterable<Element>,
): void {
	const batch = createMutationBatch();
	const walk = createHasAnchorWalk(cascade, batch, null);
	if (walk === null) {
		return;
	}
	const set = new Set(changed);
	for (const element of set) {
		walk.from(element);
		// Walk each subtree once: the anchors under the topmost changed element
		// include those under the others.
		if (walk.reachesAbove) {
			const parent = flatParentElement(element);
			if ((parent === null || !set.has(parent)) && !walk.under(element)) {
				restyleAll(cascade);
				return;
			}
		}
	}
	restyleForClassChanges(cascade, batch, []);
}

// Whether an attribute change can affect a descendant's style, either through
// a rule that matches the descendant or through an inherited value.
// `declared` is what a change to the style attribute declares differently,
// and `classes` what a change to the class attribute added and removed.
function attributeReachesDescendants(
	cascade: Cascade,
	element: Element,
	name: string,
	oldValue: string | null,
	declared: readonly string[],
	classes: readonly string[],
): boolean {
	// What is in an editable element is editable, which :read-write tests.
	if (isHintAttribute(element, name) || name === "contenteditable") {
		return true;
	}
	if (name === "style") {
		// Only an inherited property, `all`, or `display`, which changes how
		// children are laid out, reaches them. An inline height or margin affects
		// only the element.
		return attributeReaches(cascade, element, "style") ||
			declared.some(
				(property) =>
					property === "all" ||
				property === "display" ||
				CSSValues.isInheritedProperty(property),
			);
	}
	if (name === "class") {
		if (attributeReaches(cascade, element, "class")) {
			return true;
		}
		if (cascade.summary.reachingClasses.size === 0) {
			return false;
		}
		// Without the old value, the removed classes are unknown.
		if (oldValue === null) {
			return hasAttributeByName(element, "class");
		}
		// Only the classes that came or went can have changed a match.
		return classes.some((token) => cascade.summary.reachingClasses.has(token));
	}
	if (name === "id") {
		if (attributeReaches(cascade, element, "id")) {
			return true;
		}
		if (oldValue !== null && cascade.summary.reachingIds.has(oldValue)) {
			return true;
		}
		const id = getAttributeValue(element, "id");
		return id !== null && cascade.summary.reachingIds.has(id);
	}
	if (attributeReaches(cascade, element, name)) {
		return true;
	}
	return cascade.summary.reachingStates && CSSValues.isStateAttribute(name);
}

// Returns the element's rect in CSS pixels, the unit of every used value. The
// flush runs once per change, not once per read, so reading four properties
// of two hundred elements costs one flush. Nothing in the flush can call back
// into this.
function getUsedRect(cascade: Cascade, element: Element): DOMRect | null {
	if (cascade.usedStale) {
		flushLayout(cascade.document);
		cascade.usedStale = false;
		cascade.usedValues = new WeakMap();
	}
	return toPxRect(cascade.layout.getRect(element), element);
}

function toPxRect(rect: DOMRect | null, node: Node): DOMRect | null {
	if (rect === null || getCellSize(node) === UNIT_CELL) {
		return rect;
	}
	return new (rect.constructor as typeof DOMRect)(
		pxFromCells(rect.x, false, node),
		pxFromCells(rect.y, true, node),
		pxFromCells(rect.width, false, node),
		pxFromCells(rect.height, true, node),
	);
}

function findPseudoStyle(
	styles: readonly PseudoStyleDeclaration[] | undefined,
	pseudoElement: string,
): PseudoStyleDeclaration | undefined {
	return styles?.find((style) => _(style).pseudoElement === pseudoElement);
}

// Returns a pseudo-element's declaration, for internal reads.
function getPseudoDeclaration(
	cascade: Cascade,
	element: Element,
	pseudoElement: string,
): PseudoStyleDeclaration {
	settleAbove(cascade, element);
	const cached = findPseudoStyle(
		cascade.pseudoElementStyleCache.get(element),
		pseudoElement,
	);
	if (cached) {
		return cached;
	}
	const {rules} = matchPseudoRules(cascade, element, pseudoElement);
	const declaration = isInRealm(null)
		? new PseudoStyleDeclaration(rules, element, cascade, pseudoElement)
		: runInRealm(null, () =>
			new PseudoStyleDeclaration(rules, element, cascade, pseudoElement),
		);
	// Get the cache only now. Resolving the host's style can reparse the
	// stylesheets, which replaces every cache, so a list fetched earlier could
	// be stale. It can also have made this declaration, which is replaced.
	const styles = cascade.pseudoElementStyleCache.get(element);
	const made = findPseudoStyle(styles, pseudoElement);
	if (styles === undefined) {
		cascade.pseudoElementStyleCache.set(element, [declaration]);
	} else if (made === undefined) {
		styles.push(declaration);
	} else {
		styles[styles.indexOf(made)] = declaration;
	}
	for (const {pseudoStyles} of cascade.droppedStyles) {
		const styles = pseudoStyles.get(element);
		const dropped = findPseudoStyle(styles, pseudoElement);
		if (styles !== undefined && dropped !== undefined) {
			styles.splice(styles.indexOf(dropped), 1);
			storeTransitionFallback(
				cascade,
				element,
				pseudoElement,
				_(dropped),
				_(dropped).resolved,
			);
			break;
		}
	}
	processTransitionStyle(cascade, element, _(declaration), pseudoElement);
	return declaration;
}

// The pseudo-elements a page can use to style a built-in control's parts, by
// part name in the UA shadow tree. Author shadow trees aren't included, since
// their parts are styled from inside. Meter and progress use the names from
// css-forms-1, with the prefixed WebKit and Firefox names as aliases
// (css-forms-1 §4.10).
const PART_PSEUDOS: Readonly<Record<
	string,
	Readonly<Record<string, readonly string[]>>
>> = {
	"*": {
		placeholder: ["::placeholder"],
		selection: ["::selection"],
		"details-content": ["::details-content"],
	},
	select: {picker: ["::picker(select)"], indicator: ["::picker-icon"]},
	input: {
		track: ["::slider-track"],
		fill: ["::slider-fill"],
		thumb: ["::slider-thumb"],
	},
	progress: {
		track: ["::slider-track", "::-webkit-progress-bar"],
		bar: ["::slider-fill", "::-webkit-progress-value", "::-moz-progress-bar"],
	},
	meter: {
		track: ["::slider-track", "::-webkit-meter-bar"],
		bar: ["::slider-fill", "::-moz-meter-bar"],
		optimum: ["::-webkit-meter-optimum-value"],
		suboptimum: ["::-webkit-meter-suboptimum-value"],
		"even-less-good": ["::-webkit-meter-even-less-good-value"],
	},
};

const PART_PSEUDO_NAMES = new Set(
	Object.values(PART_PSEUDOS).flatMap((names) => Object.values(names).flat()),
);

// Whether a pseudo-element needs its own node in the tree. The others, such
// as ::placeholder, ::selection, ::part() and ::highlight(), style boxes that
// already exist.
function generatesPseudoElement(
	pseudoElement: string | undefined,
): pseudoElement is string {
	return Boolean(
		pseudoElement &&
		pseudoElement !== "::slotted" &&
		!PART_PSEUDO_NAMES.has(pseudoElement) &&
		!pseudoElement.startsWith("::part(") &&
		!pseudoElement.startsWith("::highlight("),
	);
}

// Only a rule that sets content creates a pseudo-element. Up to this many
// such rules, elements are found from the rules, so the cost depends on the
// sheets and not on the size of the document. Above it, each element is
// checked once against the rules its host could match.
const RULE_DRIVEN_PSEUDO_RULES = 16;

// The document's rules that pass the test, then each tree's, until more than
// `limit` are found.
function findRules(
	cascade: Cascade,
	test: (rule: ParsedCSSRule) => boolean,
	limit = Infinity,
): ParsedCSSRule[] {
	const found = cascade.parsedRules.filter(test);
	const passing = new Map<SheetRules, ParsedCSSRule[]>();
	for (const tree of cascade.trees.values()) {
		if (found.length > limit) {
			break;
		}
		for (const sheet of tree.kept.sheets) {
			let rules = passing.get(sheet);
			if (rules === undefined) {
				passing.set(sheet, (rules = sheet.rules.filter(test)));
			}
			for (const rule of rules) {
				found.push(getScopedRule(tree, rule));
			}
		}
	}
	return found;
}

function attachPseudoElementsToDocument(cascade: Cascade): void {
	const isGenerated = (type: string | undefined): type is string =>
		generatesPseudoElement(type) && type !== "::marker";
	const generating = findRules(
		cascade,
		(rule) => isGenerated(getPseudoElement(rule)) && mayGiveContent(rule),
		RULE_DRIVEN_PSEUDO_RULES,
	);
	if (generating.length > RULE_DRIVEN_PSEUDO_RULES) {
		const types = new Set(
			[
				...cascade.pseudoRulesByType.keys(),
				...getTreePseudoRules(cascade).keys(),
			].filter(isGenerated),
		);
		const elements: Element[] = [...cascade.document.querySelectorAll("*")];
		for (const root of cascade.shadowRoots) {
			elements.push(...root.querySelectorAll("*"));
		}
		const {generating: subjects} = getPseudoSubjects(cascade);
		for (const element of elements) {
			if (
				pseudoElementCount(element) === 0 &&
				!couldBeSubject(cascade, subjects, element)
			) {
				continue;
			}
			for (const pseudoType of types) {
				attachPseudoElementToElementForType(cascade, element, pseudoType);
			}
		}
	} else {
		const byType = new Map<string, ParsedCSSRule[]>();
		for (const rule of generating) {
			addToType(byType, rule);
		}
		attachPseudoElementsFromRules(cascade, byType);
	}

	// Only a marker inside its box is a node. If no rule puts one there, a
	// <summary> or a style attribute has to.
	if (
		!cascade.summary.insideMarkerRulesExist &&
		![cascade.document, ...cascade.shadowRoots].some((tree) =>
			tree.querySelector("summary") !== null ||
			[...tree.querySelectorAll("[style]")].some((element) =>
				mayPlaceMarkerInside(readInlineBlock(element))))
	) {
		return;
	}

	// A ::marker needs no rule, since list-style-type gives it content. List
	// items are found by tag, by inline style, and by every rule that declares
	// the display.
	const listItems = new Set<Element>();
	const addLikely = (tree: Document | ShadowRoot): void => {
		for (const element of tree.querySelectorAll("li, summary, [style]")) {
			if (
				getLocalName(element) === "li" ||
				getLocalName(element) === "summary" ||
				isListItemBlock(readInlineBlock(element))
			) {
				listItems.add(element);
			}
		}
	};
	addLikely(cascade.document);
	const {parts, slotted} = getPseudoSubjects(cascade).listItems;
	for (const root of cascade.shadowRoots) {
		addLikely(root);
		for (const element of parts ? root.querySelectorAll("[part]") : []) {
			listItems.add(element);
		}
		for (const element of slotted ? root.host.children : []) {
			listItems.add(element);
		}
	}
	const ownUASheet = hasOwnUASheet(cascade);
	const isListItemRule = (rule: ParsedCSSRule): boolean =>
		isListItemBlock(rule.block) && (rule.origin !== "ua" || !ownUASheet);
	const listItemRules = findRules(cascade, isListItemRule);
	for (const rule of listItemRules) {
		addMatchingElements(cascade, rule, listItems);
	}
	for (const element of listItems) {
		if (!markerMayBeInside(cascade, element)) {
			continue;
		}
		if (hasInsideMarker(cascade, element)) {
			attachPseudoElementToElementForType(cascade, element, "::marker");
		}
	}
}

// Adds every element the rule matches, in whatever tree it is.
function addMatchingElements(
	cascade: Cascade,
	rule: ParsedCSSRule,
	elements: Set<Element>,
): void {
	const scope = (rule.scope ?? cascade.document) as Node;
	for (const element of selectForRule(scope, rule)) {
		elements.add(element);
	}
	// A ::part() rule reaches into the trees below, and a UA rule matches in
	// every tree.
	if (isOfPart(rule) || rule.origin === "ua") {
		for (const root of cascade.shadowRoots) {
			for (const element of selectForRule(root, rule)) {
				elements.add(element);
			}
		}
	}
	// A :host rule reaches the one element outside its tree.
	const host = reachesHost(rule)
		? ((rule.scope as ShadowRoot).host as Element | null)
		: null;
	if (host && ruleSelectorMatches(host, rule)) {
		elements.add(host);
	}
}

function attachPseudoElementsFromRules(
	cascade: Cascade,
	pseudoRulesByType: Map<string, ParsedCSSRule[]>,
): void {
	for (const [pseudoType, rules] of pseudoRulesByType) {
		const matchingElements = new Set<Element>();
		for (const rule of rules) {
			addMatchingElements(cascade, rule, matchingElements);
		}
		for (const element of matchingElements) {
			attachPseudoElementToElementForType(cascade, element, pseudoType);
		}
	}
}

// Everything an element's counters are computed from: whether it shows,
// and what it, its ::before and its ::after reset, step and set. The key
// that says when to count again is made from these, and counting applies
// them, so the two cannot disagree.
interface CounterInputs {
	hidden: boolean;
	own: CounterEffects;
	before: CounterEffects | null;
	after: CounterEffects | null;
}

// What an element's counters were counted from, to tell whether they have to
// be counted again, and the names of the counters it changes.
interface CounterKey {
	text: string;
	hidden: boolean;
	names: readonly string[];
}

function readCounterInputs(cascade: Cascade, element: Element): CounterInputs {
	const candidates =
		cascade.summary.counterRulesExist &&
			couldBeSubject(cascade, getPseudoSubjects(cascade).counting, element)
			? getPseudoCandidates(cascade, element)
			: null;
	return {
		hidden:
			computedSlotsFor(cascade, element).computedValue("display") === "none",
		own: getElementCounterEffects(cascade, element),
		before: getPseudoCounterEffects(cascade, element, "::before", candidates),
		after: getPseudoCounterEffects(cascade, element, "::after", candidates),
	};
}

// Null for an element that changes no counter. Such an element passes on
// what it inherits, so adding or removing it leaves every other
// element's counters as they were.
function getCounterKey(inputs: CounterInputs): CounterKey | null {
	const parts: string[] = [];
	if (inputs.hidden) {
		parts.push("hidden");
	}
	const own = describeCounterEffects(inputs.own);
	if (own !== "") {
		parts.push(own);
	}
	if (inputs.before !== null) {
		parts.push(`::before ${describeCounterEffects(inputs.before)}`);
	}
	if (inputs.after !== null) {
		parts.push(`::after ${describeCounterEffects(inputs.after)}`);
	}
	return parts.length === 0
		? null
		: {
			text: parts.join("|"),
			hidden: inputs.hidden,
			names: getCounterNames(inputs),
		};
}

const LIST_ITEM_NAMES: readonly string[] = ["list-item"];

function getCounterNames({
	own,
	before,
	after,
}: CounterInputs): readonly string[] {
	const names = new Set<string>();
	for (const effects of [own, before, after]) {
		if (effects !== null) {
			for (const pairs of [effects.resets, effects.increments, effects.sets]) {
				for (const [name] of pairs) {
					names.add(name);
				}
			}
		}
	}
	return names.size === 1 && names.has("list-item")
		? LIST_ITEM_NAMES
		: [...names];
}

// Queues a restyled element to have its counters checked at the next count
// read, when it is styled again anyway.
function noteRestyledCounters(cascade: Cascade, element: Element): void {
	if (cascade.countersCounted && !cascade.countersStale) {
		cascade.uncheckedCounters.add(element);
	}
}

// Updates counts when a host gets a shadow tree and so renders different
// children. If any of its old content changed or read a counter, the counts
// after it are forgotten. Otherwise only the counts of the host and its old
// content are, and the shadow tree's elements are checked as they are
// restyled.
function noteShadowHost(cascade: Cascade, host: Element): void {
	cascade.flatTree = null;
	cascade.steadyElements = new WeakMap();
	if (!cascade.countersCounted || cascade.countersStale) {
		return;
	}
	const held: Element[] = [];
	for (
		let node: Element | null = host;
		node !== null;
		node = nextElementUnder(node, host)
	) {
		held.push(node);
	}
	if (held.some((each) =>
		each !== host &&
			(cascade.counterUsers.has(each) ||
				changesCounters(cascade.counterKeys.get(each) ?? null)),
	)) {
		forgetCountsFrom(cascade, flatParentElement(host), host);
		return;
	}
	for (const each of held) {
		forgetElementCounts(cascade, each);
	}
}

function checkCounterChanges(cascade: Cascade): void {
	for (const element of cascade.uncheckedCounters) {
		cascade.uncheckedCounters.delete(element);
		if (element.isConnected) {
			noteCounterChange(cascade, element);
		}
	}
}

// Forgets the counts that depend on a restyled element if its counter inputs
// changed. If it was only shown or hidden and nothing under it changes or
// reads a counter, only the counts under it are dropped, since they record
// whether the element was hidden.
function noteCounterChange(cascade: Cascade, element: Element): void {
	if (!cascade.countersCounted || cascade.countersStale) {
		return;
	}
	const parent = flatParentElement(element) as Element | null;
	if (parent !== null && cascade.counterSets.get(parent)?.hidden) {
		return;
	}
	const before = cascade.counterKeys.get(element) ?? null;
	const after = getCounterKey(readCounterInputs(cascade, element));
	if (before?.text === after?.text) {
		return;
	}
	// What follows the element is only affected through counters changed by
	// the element or, if it was shown or hidden, by its descendants.
	const names = new Set<string>();
	addCounterKeyNames(before, names);
	addCounterKeyNames(after, names);
	const shows = isHiddenKey(before) !== isHiddenKey(after);
	const under = shows ? flatDescendants(element) : [];
	if (shows && !isHiddenKey(after)) {
		addCounterNamesUnder(cascade, element, names);
	}
	for (const each of under) {
		addCounterKeyNames(cascade.counterKeys.get(each) ?? null, names);
	}
	if (
		names.size > 0 ||
		[element, ...under].some((each) => cascade.counterUsers.has(each))
	) {
		forgetCountsFrom(cascade, flatParentElement(element), element, names);
	} else {
		for (const each of under) {
			forgetElementCounts(cascade, each);
		}
	}
	if (after === null) {
		cascade.counterKeys.delete(element);
	} else {
		cascade.counterKeys.set(element, after);
	}
}

// Adds the counters the elements shown under `parent` change, which have no
// keys while it is hidden.
function addCounterNamesUnder(
	cascade: Cascade,
	parent: Element,
	names: Set<string>,
): void {
	for (const child of flatElementChildren(parent)) {
		const key = getPseudoHost(child) === null
			? getCounterKey(readCounterInputs(cascade, child))
			: null;
		addCounterKeyNames(key, names);
		if (!isHiddenKey(key)) {
			addCounterNamesUnder(cascade, child, names);
		}
	}
}

// Forgets the counts at an element, which hold its pseudo-elements'.
function forgetElementCounts(cascade: Cascade, element: Element): void {
	cascade.counterSets.delete(element);
	cascade.counterEnds.delete(element);
}

function changesCounters(key: CounterKey | null): boolean {
	return key !== null && key.names.length > 0;
}

// Returns the counters changed by a subtree's elements, which affect
// everything after it.
function getDeclaredCounters(cascade: Cascade, root: Element): Set<string> {
	const names = new Set<string>();
	for (const element of [root, ...flatDescendants(root)]) {
		addCounterKeyNames(cascade.counterKeys.get(element) ?? null, names);
	}
	return names;
}

function forgetCountsWhereRemoved(
	cascade: Cascade,
	mutation: MutationRecord,
	names: ReadonlySet<string>,
): void {
	const parent = mutation.target as Element;
	if (
		getNodeType(parent) !== ELEMENT_NODE ||
		getShadowRoot(parent) !== null ||
		getHTMLLocalName(parent) === "slot"
	) {
		noteStaleCounterNames(cascade, names);
		return;
	}
	let next =
		mutation.nextSibling === null ||
			mutation.nextSibling.parentNode === parent
			? mutation.nextSibling
			: parent.firstChild;
	while (next !== null && getNodeType(next) !== ELEMENT_NODE) {
		next = next.nextSibling;
	}
	forgetCountsFrom(cascade, parent, next as Element | null, names);
}

// After forgetting this many elements' counts in a batch, recount everything
// instead of forgetting what follows each change.
const MAX_FORGOTTEN = 1 << 16;

/**
 * Forgets the counts affected by a change at `child` in the flat children of
 * `parent`, or after its last child if null. That is everything from there on
 * in tree order, plus the end counts of each ancestor. Counts before it don't
 * depend on it. A counter an ancestor resets is seen by that ancestor's later
 * siblings and no further out, so once every counter in `names` is one of
 * those, the rest keeps its counts. A reversed list numbers from its item
 * count, so a change in one starts at the list. Content is read again if it
 * reads a counter in `names`, or any counter if null.
 */
function forgetCountsFrom(
	cascade: Cascade,
	parent: Element | null,
	child: Element | null,
	names: ReadonlySet<string> | null = null,
): void {
	if (
		parent !== null &&
		getListStep(parent) === -1 &&
		!hasAttributeByName(parent, "start")
	) {
		child = parent;
		parent = flatParentElement(parent);
	}
	const forget = (element: Element, start: boolean, read: boolean): void => {
		cascade.countsForgotten++;
		if (start) {
			cascade.counterSets.delete(element);
		}
		cascade.counterEnds.delete(element);
		if (read && cascade.counterUsers.has(element)) {
			cascade.staleCounterUsers.add(element);
		}
	};
	if (
		parent === null ||
		!parent.isConnected ||
		cascade.countsForgotten > MAX_FORGOTTEN
	) {
		noteStaleCounterNames(cascade, names);
		return;
	}
	let siblings = flatElementChildren(parent);
	child ??= pseudoElement(parent, "::after");
	let index = child === null ? siblings.length : siblings.indexOf(child);
	if (index === -1) {
		noteStaleCounterNames(cascade, names);
		return;
	}
	// The counters that no ancestor passed so far resets.
	const outer = names === null ? null : new Set(names);
	for (let at: Element | null = parent; at !== null;) {
		for (const sibling of siblings.slice(index)) {
			forget(sibling, true, readsCounterNames(cascade, sibling, names));
			for (const each of flatDescendants(sibling)) {
				forget(each, true, readsCounterNames(cascade, each, names));
			}
		}
		forget(at, false, readsCounterNames(cascade, at, names));
		if (outer?.size === 0) {
			return;
		}
		if (outer !== null) {
			for (const [name] of getElementCounterEffects(cascade, at).resets) {
				outer.delete(name);
			}
		}
		const up = flatParentElement(at) as Element | null;
		if (up !== null) {
			siblings = flatElementChildren(up);
			index = siblings.indexOf(at) + 1;
		}
		at = up;
	}
}

function flatElementChildren(parent: Element): Element[] {
	return flatChildren(parent).filter((child) =>
		getNodeType(child) === ELEMENT_NODE,
	) as Element[];
}

/**
 * Marks every count stale after elements moved in the flat tree without
 * changing themselves, as when a slot gets other nodes or a host gets a
 * shadow root. They now inherit counters from elsewhere.
 */
function noteFlatTreeChange(cascade: Cascade): void {
	cascade.flatTree = null;
	cascade.steadyElements = new WeakMap();
	if (cascade.countersCounted) {
		noteStaleCounterNames(cascade, null);
	}
}

// Re-evaluates content that read a forgotten count and restyles elements
// whose text changed.
function refreshCounters(cascade: Cascade): void {
	checkCounterChanges(cascade);
	let users: Element[];
	const names = cascade.staleCounterNames;
	if (cascade.countersStale && names === null) {
		forgetCounters(cascade);
		users = [...cascade.counterUsers.keys()];
	} else if (cascade.countersStale) {
		// The keys still say what each element was counted with.
		cascade.countersStale = false;
		cascade.staleCounterNames = new Set();
		cascade.flatTree = null;
		cascade.counterSets = new WeakMap();
		cascade.counterEnds = new WeakMap();
		users = [...cascade.counterUsers.keys()].filter((user) =>
			cascade.staleCounterUsers.has(user) ||
			readsCounterNames(cascade, user, names),
		);
	} else if (cascade.staleCounterUsers.size > 0) {
		users = [...cascade.staleCounterUsers];
	} else {
		cascade.countsForgotten = 0;
		return;
	}
	cascade.staleCounterUsers.clear();
	cascade.countsForgotten = 0;
	for (const element of users) {
		const read = cascade.counterUsers.get(element);
		cascade.counterUsers.delete(element);
		if (read === undefined || !element.isConnected) {
			continue;
		}
		let changed = false;
		for (const [pseudoType, {content, text}] of read) {
			if (evaluateContent(cascade, element, pseudoType, content) !== text) {
				changed = true;
			}
		}
		if (changed) {
			markStale(cascade, element);
			attachPseudoElementsToElement(cascade, element);
		}
	}
}

function forgetCounters(cascade: Cascade): void {
	cascade.countersStale = false;
	cascade.staleCounterNames = new Set();
	cascade.countersCounted = false;
	cascade.uncheckedCounters = new Set();
	cascade.flatTree = null;
	cascade.counterSets = new WeakMap();
	cascade.counterEnds = new WeakMap();
	cascade.counterKeys = new WeakMap();
}

interface CounterEntry {
	name: string;
	// The box that made the counter, and the node holding it, whose other
	// children are its siblings. A pseudo-element is held by its host.
	origin: object;
	holder: Node | null;
	value: number;
}

// An element's counters at its start. `own` is after its own properties are
// applied, and `inner` is after its ::before, which is where its first child
// starts.
interface CounterStart {
	own: readonly CounterEntry[];
	inner: readonly CounterEntry[];
	hidden: boolean;
	// What its ::after resets, steps and sets, counted where it ends.
	after: CounterEffects | null;
}

// An element's counters at its end: those its ::after reads, if it has one,
// and those left after the whole subtree including ::after, which the next
// sibling inherits values from.
interface CounterEnd {
	after: readonly CounterEntry[] | null;
	end: readonly CounterEntry[];
	unchanged: readonly CounterEntry[] | null;
}

interface CounterEffects {
	resets: Array<[string, number]>;
	increments: Array<[string, number]>;
	sets: Array<[string, number]>;
}

const NO_EFFECTS: CounterEffects = Object.freeze({
	resets: Object.freeze([]) as unknown as CounterEffects["resets"],
	increments: Object.freeze([]) as unknown as CounterEffects["increments"],
	sets: Object.freeze([]) as unknown as CounterEffects["sets"],
});

const NO_COUNTERS: readonly CounterEntry[] = Object.freeze([]);

/**
 * The counters in scope where an element's content reads them, innermost
 * last (css-lists-3 §4.4): the element's own for its ::marker, after its
 * ::before for its ::before, and after its last child for its ::after.
 * A box inherits the counters of its parent and of its previous sibling,
 * at the values the box before it in tree order left, then applies its
 * own counter-reset, counter-increment and counter-set. ::before is its
 * host's first child and ::after its last.
 *
 * By induction on tree order, a box's counters begin with its parent's,
 * and so with those of every ancestor: it starts from its parent's and
 * appends, and only ever removes a counter one of its siblings made. The
 * box before B in tree order is B's previous sibling, or one of that
 * sibling's descendants, or B's parent, so its counters begin with the
 * ones B inherits, at the values B inherits them with. Inheriting is
 * cutting that list to the length of the previous sibling's, or the
 * parent's.
 */
function getCounters(
	cascade: Cascade,
	element: Element,
	pseudoType: string | null,
): readonly CounterEntry[] {
	if (pseudoType === "::after") {
		countCounters(cascade, element, "end");
		const counted = cascade.counterEnds.get(element)!;
		return counted.after ??
			(counted.unchanged !== null &&
					hasGeneratedContent(cascade, element, "::after")
				? counted.unchanged
				: NO_COUNTERS);
	}
	countCounters(cascade, element, "start");
	const start = cascade.counterSets.get(element)!;
	return pseudoType === "::before" ? start.inner : start.own;
}

// Computes an element's counters after those they depend on, which come
// earlier in tree order. Uses a stack instead of recursion, since a long list
// depends on every item before.
function countCounters(
	cascade: Cascade,
	element: Element,
	part: "start" | "end",
): void {
	checkCounterChanges(cascade);
	const tree = (cascade.flatTree ??= createFlatElementTree());
	const isCounted = ([each, which]: [Element, "start" | "end"]) =>
		which === "start"
			? cascade.counterSets.has(each)
			: cascade.counterEnds.has(each);
	const stack: Array<[Element, "start" | "end"]> = [[element, part]];
	while (stack.length > 0) {
		const top = stack.at(-1)!;
		if (isCounted(top)) {
			stack.pop();
			continue;
		}
		const [each, which] = top;
		const needs: Array<[Element, "start" | "end"]> = [];
		if (which === "start") {
			const sibling = tree.getPreviousSibling(each);
			const parent = tree.getParent(each);
			if (sibling !== null) {
				needs.push([sibling, "start"], [sibling, "end"]);
			} else if (parent !== null) {
				needs.push([parent, "start"]);
			}
		} else {
			needs.push([each, "start"]);
			const start = cascade.counterSets.get(each);
			const last = start === undefined || start.hidden
				? null
				: tree.getLastChild(each);
			if (last !== null) {
				needs.push([last, "start"], [last, "end"]);
			}
		}
		const missing = needs.filter((need) => !isCounted(need));
		if (missing.length > 0) {
			stack.push(...missing);
			continue;
		}
		stack.pop();
		if (which === "start") {
			countStart(cascade, each, tree);
		} else {
			countEnd(cascade, each, tree);
		}
	}
}

// Navigates the elements of the flat tree, which counters inherit through.
// Each parent's children are listed once per count.
interface FlatElementTree {
	getParent(element: Element): Element | null;
	getPreviousSibling(element: Element): Element | null;
	getLastChild(element: Element): Element | null;
	// The last start and end made for an element that changes no counter.
	// The elements after it mostly start and end with the same counters, and
	// share them.
	passedStart: CounterStart | null;
	passedEnd: CounterEnd | null;
}

function createFlatElementTree(): FlatElementTree {
	const children = new Map<Element, Element[]>();
	const indices = new Map<Element, number>();
	const getChildList = (parent: Element): Element[] => {
		let list = children.get(parent);
		if (list === undefined) {
			list = [];
			for (const child of flatChildren(parent)) {
				// A pseudo-element is counted with its host.
				if (
					getNodeType(child) === ELEMENT_NODE &&
					getPseudoHost(child as Element) === null
				) {
					indices.set(child as Element, list.length);
					list.push(child as Element);
				}
			}
			children.set(parent, list);
		}
		return list;
	};
	return {
		getParent: (element) => flatParentElement(element) as Element | null,
		getPreviousSibling: (element) => {
			const parent = flatParentElement(element) as Element | null;
			if (parent === null) {
				return null;
			}
			const list = getChildList(parent);
			const index = indices.get(element) ?? -1;
			return index > 0 ? list[index - 1] : null;
		},
		getLastChild: (element) => getChildList(element).at(-1) ?? null,
		passedStart: null,
		passedEnd: null,
	};
}

function inherit(
	base: readonly CounterEntry[],
	preceding: readonly CounterEntry[],
): readonly CounterEntry[] {
	return preceding.length === base.length
		? preceding
		: preceding.slice(0, base.length);
}

function countStart(
	cascade: Cascade,
	element: Element,
	tree: FlatElementTree,
): void {
	cascade.countersCounted = true;
	const sibling = tree.getPreviousSibling(element);
	const parent = tree.getParent(element);
	const parentStart = parent === null ? null : cascade.counterSets.get(parent)!;
	const inherited = sibling !== null
		? inherit(
			cascade.counterSets.get(sibling)!.own,
			cascade.counterEnds.get(sibling)!.end,
		)
		: parentStart?.inner ?? NO_COUNTERS;
	// Nothing in a hidden element counts, so its style isn't asked for.
	const inputs = parentStart?.hidden === true
		? null
		: readCounterInputs(cascade, element);
	const key = inputs === null ? null : getCounterKey(inputs);
	if (key !== null) {
		cascade.counterKeys.set(element, key);
	} else {
		cascade.counterKeys.delete(element);
	}
	const hidden = inputs === null || inputs.hidden;
	if (key === null || hidden) {
		let passed = tree.passedStart;
		if (passed?.own !== inherited || passed.hidden !== hidden) {
			passed = {own: inherited, inner: inherited, hidden, after: null};
			tree.passedStart = passed;
		}
		cascade.counterSets.set(element, passed);
		return;
	}
	const own = applyCounters(inputs.own, inherited, element, element.parentNode);
	cascade.counterSets.set(element, {
		own,
		inner: inputs.before === null
			? own
			: applyCounters(inputs.before, own, {}, element),
		hidden,
		after: inputs.after,
	});
}

function countEnd(
	cascade: Cascade,
	element: Element,
	tree: FlatElementTree,
): void {
	const start = cascade.counterSets.get(element)!;
	const last = start.hidden ? null : tree.getLastChild(element);
	const base = last === null ? start.inner : cascade.counterSets.get(last)!.own;
	const preceding = last === null
		? start.inner
		: cascade.counterEnds.get(last)!.end;
	if (
		!start.hidden && start.after === null && preceding.length === base.length
	) {
		let passed = tree.passedEnd;
		if (passed?.end !== preceding) {
			passed = {after: null, end: preceding, unchanged: preceding};
			tree.passedEnd = passed;
		}
		cascade.counterEnds.set(element, passed);
		return;
	}
	const after =
		start.hidden ||
			!hasGeneratedContent(cascade, element, "::after")
			? null
			: applyCounters(
				start.after ?? NO_EFFECTS,
				inherit(base, preceding),
				{},
				element,
			);
	cascade.counterEnds.set(element, {
		after,
		end: after ?? preceding,
		unchanged: null,
	});
}

function describeCounterEffects(effects: CounterEffects): string {
	const describe = (pairs: Array<[string, number]>) =>
		pairs.map(([name, value]) => `${name} ${value}`).join(" ");
	return effects.resets.length === 0 &&
			effects.increments.length === 0 &&
			effects.sets.length === 0
		? ""
		: `reset:${describe(effects.resets)};increment:${
			describe(effects.increments)
		};set:${describe(effects.sets)}`;
}

function readCounterEffects(
	read: (property: string) => string | undefined,
): CounterEffects {
	const declared = (property: string, fallback: number) => {
		const value = read(property);
		return value && value !== "none"
			? CSSValues.getCounterPairs(value, fallback)
			: [];
	};
	return {
		resets: declared("counter-reset", 0),
		increments: declared("counter-increment", 1),
		sets: declared("counter-set", 0),
	};
}

// Returns an element's own counter-reset, counter-increment and counter-set,
// plus HTML's implicit list-item counter: a list resets it, an item steps it,
// and an item's value attribute sets it.
function getElementCounterEffects(
	cascade: Cascade,
	element: Element,
): CounterEffects {
	const slots = computedSlotsFor(cascade, element);
	const declares =
		cascade.summary.counterRulesExist || usesCounters(readInlineBlock(element));
	const effects = readCounterEffects((property) =>
		declares ? (slots.computedValue(property) ?? undefined) : undefined,
	);
	const names = (pairs: Array<[string, number]>) => pairs.map(([name]) => name);
	const tag = getHTMLLocalName(element);
	if (
		(tag === "ol" || tag === "ul") &&
		!names(effects.resets).includes("list-item")
	) {
		// The first item steps to its own number.
		effects.resets.push([
			"list-item",
			getFirstNumber(element) - getListStep(element),
		]);
	}
	if (tag === "li") {
		const list = getParentElement(element);
		if (!names(effects.increments).includes("list-item")) {
			effects.increments.push([
				"list-item",
				list === null ? 1 : getListStep(list),
			]);
		}
		const value = parseInt(getAttributeValue(element, "value") ?? "", 10);
		if (Number.isFinite(value) && !names(effects.sets).includes("list-item")) {
			effects.sets.push(["list-item", value]);
		}
	}
	return effects;
}

// Returns a pseudo-element's counter properties, or null if it generates no
// box or sets none. A ::before or ::after without content has no box. The
// properties aren't inherited, so only a candidate rule that declares one
// matters. `candidates` is the result of getPseudoCandidates, or null when no
// rule uses counters.
function getPseudoCounterEffects(
	cascade: Cascade,
	element: Element,
	type: string,
	candidates: ReadonlyMap<string, readonly ParsedCSSRule[]> | null,
): CounterEffects | null {
	const rules = candidates?.get(type) ?? NO_RULES;
	const counting = narrowCandidates(
		rules,
		"counters",
		declaresCounterProperties,
	);
	if (counting.length === 0) {
		return null;
	}
	const root = getRoot(element) as unknown as Node;
	const filter = getAncestorFilter(cascade, element);
	if (
		!counting.some(
			(rule) =>
				hostAncestorsCouldMatch(filter, rule) &&
				isRuleMatch(element, rule, root),
		)
	) {
		return null;
	}
	const style = computePseudoElementStyle(cascade, element, type, rules);
	if (!showsGeneratedContent(cascade, element, type, style)) {
		return null;
	}
	const effects = readCounterEffects((property) =>
		readPseudoDeclared(cascade, element, type, style, property));
	return describeCounterEffects(effects) === "" ? null : effects;
}

function declaresCounterProperties(rule: ParsedCSSRule): boolean {
	return ["counter-reset", "counter-increment", "counter-set", "all"].some(
		(name) => CSSValues.getDeclaredValue(rule.block, name) !== undefined,
	);
}

// Whether the pseudo-element has generated content. Content isn't inherited,
// so there is none unless a candidate rule can set it.
function hasGeneratedContent(
	cascade: Cascade,
	element: Element,
	type: string,
): boolean {
	if (!hasPseudoRules(cascade, type)) {
		return false;
	}
	const rules = getPseudoCandidates(cascade, element).get(type) ?? NO_RULES;
	if (narrowCandidates(rules, "content", mayGiveContent).length === 0) {
		return false;
	}
	return showsGeneratedContent(
		cascade,
		element,
		type,
		computePseudoElementStyle(cascade, element, type, rules),
	);
}

function showsGeneratedContent(
	cascade: Cascade,
	element: Element,
	type: string,
	style: PseudoDeclarations,
): boolean {
	const content = readPseudoDeclared(cascade, element, type, style, "content");
	return Boolean(content) &&
		content !== "none" &&
		content !== "normal" &&
		readPseudoDeclared(cascade, element, type, style, "display") !== "none";
}

// Returns a declared value of a pseudo-element with its variables
// substituted. Most declare none, and need no style made to read them.
function readPseudoDeclared(
	cascade: Cascade,
	element: Element,
	type: string,
	declared: PseudoDeclarations,
	property: string,
): string | undefined {
	const value = declared[property];
	return value !== undefined && CSSValues.holdsVariables(value)
		? _(getPseudoDeclaration(cascade, element, type)).computedValue(property)
		: value;
}

// Applies counter effects to the inherited counters. A reset creates a
// counter, replacing one of the same name created by a sibling. A step or set
// applies to the innermost counter of that name, or creates one at zero.
function applyCounters(
	effects: CounterEffects,
	inherited: readonly CounterEntry[],
	origin: object,
	holder: Node | null,
): readonly CounterEntry[] {
	const counters = [...inherited];
	const instantiate = (name: string, value: number): number => {
		const index = counters.findIndex((counter) =>
			counter.name === name &&
			(counter.origin === origin || counter.holder === holder),
		);
		if (index !== -1) {
			counters.splice(index, 1);
		}
		counters.push({name, origin, holder, value});
		return counters.length - 1;
	};
	const innermost = (name: string): number => {
		const index = findInnermost(counters, name);
		return index === -1 ? instantiate(name, 0) : index;
	};
	for (const [name, value] of effects.resets) {
		instantiate(name, value);
	}
	for (const [name, step] of effects.increments) {
		const index = innermost(name);
		counters[index] = {...counters[index], value: counters[index].value + step};
	}
	for (const [name, value] of effects.sets) {
		const index = innermost(name);
		counters[index] = {...counters[index], value};
	}
	return counters;
}

function findInnermost(
	counters: readonly CounterEntry[],
	name: string,
): number {
	for (let index = counters.length - 1; index >= 0; index--) {
		if (counters[index].name === name) {
			return index;
		}
	}
	return -1;
}

function getUsedValues(
	cascade: Cascade,
	declaration: object,
): Map<string, string> {
	let values = cascade.usedValues.get(declaration);
	if (!values) {
		values = new Map();
		cascade.usedValues.set(declaration, values);
	}
	return values;
}

function dropUsedValues(cascade: Cascade, declaration: object): void {
	cascade.usedValues.delete(declaration);
}

// In a document, and reachable through the flat tree it composes. A
// light-DOM child its host never slots has no computed style to report.
function isBeingRendered(element: Element): boolean {
	if (!element.isConnected) {
		return false;
	}
	// A light-DOM child that isn't slotted by an open shadow root is outside
	// the flat tree. Closed roots are skipped, since they include the engine's
	// own UA shadow trees, which read styles for their own parts.
	for (
		let child: Element | null = element; child; child = getParentElement(child)
	) {
		const parent = getParentElement(child);
		if (
			parent?.shadowRoot &&
			parent.shadowRoot.mode === "open" &&
			!(child as HTMLElement).assignedSlot
		) {
			return false;
		}
	}
	return true;
}

// Returns the style a page's read of the declaration must come from, or null
// if the declaration is up to date. A change to the element drops its
// declaration for a new one. The dropped one isn't told of later changes, so
// a page that still holds it reads the new one.
function getLiveStyle(
	slots: Slots<StyleDeclaration>,
): globalThis.CSSStyleDeclaration | null {
	const {cascade, element, pseudoElement} = slots;
	if (cascade !== null) {
		flushCascadeStyle(cascade);
		parseStylesheetsIfStale(cascade);
		settleAbove(cascade, element);
		if (!isCurrent(slots) || !element.isConnected) {
			return getResolvedStyle(cascade, element, pseudoElement);
		}
	}
	return null;
}

// Implements window.getComputedStyle. Despite the name, it returns the
// resolved value: the computed value for most properties, and the used value
// for those that need layout.
function getResolvedStyle(
	cascade: Cascade,
	element: Element,
	pseudoElt?: string | null,
): globalThis.CSSStyleDeclaration {
	flushCascadeStyle(cascade);
	parseStylesheetsIfStale(cascade);
	// An element out of the document, or out of the flat tree it composes,
	// has no style to report. Only an author read comes through here.
	if (!isBeingRendered(element)) {
		return runInRealm(null, () =>
			new EmptyStyleDeclaration(element),
		) as unknown as globalThis.CSSStyleDeclaration;
	}

	let pseudoElement = "";
	if (pseudoElt) {
		const parsed = parsePseudoElementArgument(String(pseudoElt));
		// ::part() and ::slotted() name other elements, which have styles of
		// their own, so the element has no such pseudo-element to report.
		if (
			parsed === null || parsed.name === "part" || parsed.name === "slotted"
		) {
			return runInRealm(null, () =>
				new EmptyStyleDeclaration(element),
			) as unknown as globalThis.CSSStyleDeclaration;
		}
		pseudoElement = parsed.text;
	}

	if (pseudoElement) {
		return getPseudoDeclaration(
			cascade,
			element,
			pseudoElement,
		) as unknown as globalThis.CSSStyleDeclaration;
	}

	return cascade.declarationFor(
		element,
	) as unknown as globalThis.CSSStyleDeclaration;
}

function getPseudoTransitionValue(
	declaration: PseudoStyleDeclaration,
	property: string,
): string | null {
	const declarationSlots = _(declaration);
	const cascade = declarationSlots.cascade;
	if (cascade.activeTransitions.size === 0) {
		return null;
	}
	return getTransitionValue(
		cascade,
		declarationSlots.element,
		declarationSlots.pseudoElement,
		property,
	);
}

// Whether the element or a flat-tree ancestor has an active transition.
// Descendants inherit transitioning values, so the style cache can't hold
// values anywhere in that subtree.
function isTransitioning(cascade: Cascade, element: Element): boolean {
	const active = cascade.activeTransitions;
	if (active.size === 0) {
		return false;
	}
	const steady = cascade.steadyElements;
	let node: Element | null = element;
	while (node !== null && !steady.has(node)) {
		if (active.has(node)) {
			return true;
		}
		node = flatParentElement(node);
	}
	for (let each = element; each !== node; each = flatParentElement(each)!) {
		steady.set(each, true);
	}
	return false;
}

interface QueuedTransitionEvent {
	element: Element;
	type: string;
	propertyName: string;
	elapsedTime: number;
	pseudoElement: string;
}

// Keeps a dropped style's values as the start values for transitions. Only
// properties that were read are here, which is enough, since a value that was
// never computed has nothing to transition from. This runs even if no
// transition is known yet, because the write that declares an element's first
// transition comes after the invalidation that drops the old values.
function storeTransitionFallback(
	cascade: Cascade,
	element: Element,
	pseudo: string,
	own: OwnValues,
	resolved: ResolvedValues,
): void {
	const {display, flexBasis} = own;
	if (display === null && flexBasis === null && resolved.size === 0) {
		return;
	}
	const values: DroppedValues = {pseudo, display, flexBasis, resolved};
	const fallbacks = cascade.transitionFallback.get(element);
	if (fallbacks === undefined) {
		cascade.transitionFallback.set(element, [values]);
		return;
	}
	const at = fallbacks.findIndex((each) => each.pseudo === pseudo);
	if (at === -1) {
		fallbacks.push(values);
	} else {
		fallbacks[at] = values;
	}
}

// Handles one style change event: compares the new base values with the last
// snapshot, starts, retargets or cancels transitions, and stores the new
// snapshot. In a document without transitions, only the early returns run.
function processTransitionStyle(
	cascade: Cascade,
	element: Element,
	values: CSSValues.BaseValues,
	pseudo: string,
): void {
	const active = cascade.activeTransitions.get(element)?.get(pseudo);
	if (!cascade.transitionsExist && !active) {
		// An inline transition written right before this event may not have
		// parsed yet.
		if (!startsTransitions(readInlineBlock(element))) {
			return;
		}
		cascade.transitionsExist = true;
	}
	const candidates = CSSValues.getMatchedTransitions(values);
	let snapshots = cascade.transitionSnapshots.get(element);
	const previous = snapshots?.get(pseudo);
	const fallbacks = cascade.transitionFallback.get(element);
	const fallback = fallbacks?.find((each) => each.pseudo === pseudo);
	if (fallbacks !== undefined && fallback !== undefined) {
		if (fallbacks.length === 1) {
			cascade.transitionFallback.delete(element);
		} else {
			fallbacks.splice(fallbacks.indexOf(fallback), 1);
		}
	}
	if (!candidates && !active && !previous) {
		return;
	}
	const now = performanceNow();
	const names = new Set<string>([
		...(candidates?.keys() ?? []),
		...(active?.keys() ?? []),
	]);
	const snapshot = new Map<string, string>();
	for (const property of names) {
		const after = CSSValues.getTransitionBase(values, property);
		const timing = candidates?.get(property);
		if (timing !== undefined) {
			snapshot.set(property, after);
		}
		const running = active?.get(property);
		if (running) {
			if (timing === undefined) {
				cancelTransition(cascade, element, pseudo, property, now);
				continue;
			}
			if (after === running.to) {
				continue;
			}
			const current = CSSValues.getCurrentTransitionValue(running, now);
			cancelTransition(cascade, element, pseudo, property, now);
			if (current === after) {
				continue;
			}
			// Reversing an unfinished transition takes only as long as the part
			// already played (css-transitions-1 §3).
			let duration = timing.duration;
			let factor = 1;
			if (after === running.reversingAdjustedStartValue) {
				const progress = CSSValues.getTransitionProgress(running, now);
				factor = Math.min(
					Math.max(
						progress * running.reversingShorteningFactor +
						(1 - running.reversingShorteningFactor),
						0,
					),
					1,
				);
				duration *= factor;
			}
			startTransition(cascade, element, pseudo, property, {
				from: current,
				to: after,
				timing: {...timing, duration},
				now,
				reversingAdjustedStartValue: running.to,
				reversingShorteningFactor: factor,
			});
			continue;
		}
		// An element styled for the first time transitions nothing. The
		// fallback's raw entries store "no declaration" as the empty string,
		// and the snapshot stores the initial value explicitly.
		const raw =
			previous?.get(property) ??
			(fallback === undefined
				? undefined
				: readDroppedValue(fallback, property));
		const before = raw === ""
			? CSSValues.getComputedValueEntry(
				property,
				CSS_INITIAL_VALUES[property] ?? "",
			)
			: raw;
		if (before === undefined || before === after || timing === undefined) {
			continue;
		}
		startTransition(cascade, element, pseudo, property, {
			from: before,
			to: after,
			timing,
			now,
			reversingAdjustedStartValue: before,
			reversingShorteningFactor: 1,
		});
	}
	if (candidates) {
		if (!snapshots) {
			snapshots = new Map();
			cascade.transitionSnapshots.set(element, snapshots);
		}
		snapshots.set(pseudo, snapshot);
	} else if (previous) {
		snapshots!.delete(pseudo);
	}
}

function startTransition(
	cascade: Cascade,
	element: Element,
	pseudo: string,
	property: string,
	options: {
		from: string;
		to: string;
		timing: CSSValues.TransitionTiming;
		now: number;
		reversingAdjustedStartValue: string;
		reversingShorteningFactor: number;
	},
): void {
	let byPseudo = cascade.activeTransitions.get(element);
	if (!byPseudo) {
		byPseudo = new Map();
		cascade.activeTransitions.set(element, byPseudo);
		cascade.steadyElements = new WeakMap();
	}
	let transitions = byPseudo.get(pseudo);
	if (!transitions) {
		transitions = new Map();
		byPseudo.set(pseudo, transitions);
	}
	const {timing, now} = options;
	const transition: CSSValues.RunningTransition = {
		property,
		from: options.from,
		to: options.to,
		start: now,
		delay: timing.delay,
		duration: timing.duration,
		easing: CSSValues.parseEasing(timing.easing),
		started: timing.delay <= 0,
		reversingAdjustedStartValue: options.reversingAdjustedStartValue,
		reversingShorteningFactor: options.reversingShorteningFactor,
	};
	transitions.set(property, transition);
	cascade.transitionClock = now;
	// A negative delay starts partway in, which is what elapsedTime
	// reports.
	const elapsed = Math.min(Math.max(-timing.delay, 0), timing.duration) / 1000;
	queueTransitionEvent(
		cascade,
		element,
		"transitionrun",
		property,
		elapsed,
		pseudo,
	);
	if (transition.started) {
		queueTransitionEvent(
			cascade,
			element,
			"transitionstart",
			property,
			elapsed,
			pseudo,
		);
	}
	scheduleTransitionTick(cascade);
}

function cancelTransition(
	cascade: Cascade,
	element: Element,
	pseudo: string,
	property: string,
	now: number,
): void {
	const byPseudo = cascade.activeTransitions.get(element);
	const transitions = byPseudo?.get(pseudo);
	const transition = transitions?.get(property);
	if (!transition || !transitions || !byPseudo) {
		return;
	}
	transitions.delete(property);
	if (transitions.size === 0) {
		byPseudo.delete(pseudo);
	}
	if (byPseudo.size === 0) {
		cascade.activeTransitions.delete(element);
	}
	const elapsed = Math.min(
		Math.max((now - transition.start - transition.delay) / 1000, 0),
		transition.duration / 1000,
	);
	queueTransitionEvent(
		cascade,
		element,
		"transitioncancel",
		property,
		elapsed,
		pseudo,
	);
}

// Interpolates against the cascade's clock rather than the wall clock.
// The clock moves once per tick, so a frame's reads agree with each
// other and with what the painter draws.
function getTransitionValue(
	cascade: Cascade,
	element: Element,
	pseudo: string,
	property: string,
): string | null {
	const transitions = cascade.activeTransitions.get(element)?.get(pseudo);
	const transition = transitions ? transitions.get(property) : undefined;
	if (!transition) {
		return null;
	}
	return CSSValues.getCurrentTransitionValue(
		transition,
		cascade.transitionClock,
	);
}

function queueTransitionEvent(
	cascade: Cascade,
	element: Element,
	type: string,
	propertyName: string,
	elapsedTime: number,
	pseudoElement: string,
): void {
	cascade.transitionEvents.push({
		element,
		type,
		propertyName,
		elapsedTime,
		pseudoElement,
	});
	if (cascade.transitionFlushQueued) {
		return;
	}
	cascade.transitionFlushQueued = true;
	// Style change events run under layout, and a listener can mutate the
	// DOM, so dispatch waits for the stack that queued it to unwind.
	queueMicrotask(() => flushTransitionEvents(cascade));
}

function flushTransitionEvents(cascade: Cascade): void {
	cascade.transitionFlushQueued = false;
	if (cascade.transitionEvents.length === 0) {
		return;
	}
	const queued = cascade.transitionEvents;
	cascade.transitionEvents = [];
	for (const item of queued) {
		const event = constructInternal(() =>
			new TransitionEvent(item.type, {
				bubbles: true,
				cancelable: item.type === "transitionend",
				propertyName: item.propertyName,
				elapsedTime: item.elapsedTime,
				pseudoElement: item.pseudoElement,
			}),
		);
		dispatchAsUserAgent(item.element, event);
	}
}

function scheduleTransitionTick(cascade: Cascade): void {
	if (
		cascade.transitionTimer !== null || cascade.activeTransitions.size === 0
	) {
		return;
	}
	cascade.transitionTimer = setTimeout(() => {
		cascade.transitionTimer = null;
		tickTransitions(cascade);
	}, 16);
}

// Promote delayed transitions, finish elapsed ones, cancel those whose
// element left the document, then invalidate so the next read returns
// the new interpolated values.
function tickTransitions(cascade: Cascade): void {
	const now = performanceNow();
	cascade.transitionClock = now;
	for (const [element, byPseudo] of [...cascade.activeTransitions]) {
		const disconnected = !element.isConnected;
		// Descendants that inherit an animating value must be invalidated too.
		let inherited = false;
		let paintOnly = true;
		for (const [pseudo, transitions] of [...byPseudo]) {
			for (const [property, transition] of [...transitions]) {
				if (pseudo === "" && CSSValues.isInheritedProperty(property)) {
					inherited = true;
					paintOnly &&= isPaintOnlyProperty(property);
				}
				if (disconnected) {
					cancelTransition(cascade, element, pseudo, property, now);
					continue;
				}
				if (!transition.started && now >= transition.start + transition.delay) {
					transition.started = true;
					queueTransitionEvent(
						cascade,
						element,
						"transitionstart",
						property,
						Math.min(Math.max(-transition.delay, 0), transition.duration) /
						1000,
						pseudo,
					);
				}
				if (now >= transition.start + transition.delay + transition.duration) {
					transitions.delete(property);
					queueTransitionEvent(
						cascade,
						element,
						"transitionend",
						property,
						transition.duration / 1000,
						pseudo,
					);
				}
			}
			if (transitions.size === 0) {
				byPseudo.delete(pseudo);
			}
		}
		if (byPseudo.size === 0) {
			cascade.activeTransitions.delete(element);
		}
		markStale(cascade, element);
		if (disconnected) {
			cascade.changedAway(element);
		} else if (inherited) {
			noteRestyledUnder(cascade, element);
			for (const descendant of flatDescendants(element)) {
				markStale(cascade, descendant, !paintOnly);
			}
		}
	}
	cascade.layout.invalidateFrame(false);
	flushTransitionEvents(cascade);
	requestRender(cascade.document);
	scheduleTransitionTick(cascade);
}

const UNCONDITIONAL: CSSValues.RuleContext = {layer: null, scopes: []};

// The document notes each tree a <style> joins or leaves, so this is
// cheap enough to poll on every computed-style read. That catches a sheet
// appended in the same tick, before the mutation observer delivers.
function parseStylesheetsIfStale(cascade: Cascade): void {
	syncPendingRoots(cascade);
	if (cascade.stylesheetsDirty || cascade.documentSheets === null) {
		parseStylesheets(cascade);
		return;
	}
	if (cascade.parsing) {
		return;
	}
	if (cascade.appendedRules.length > 0 && !readAppendedRules(cascade)) {
		parseStylesheets(cascade);
		return;
	}
	const trees = takeStyleTrees(cascade.document as unknown as DOMDocument);
	if (trees === null) {
		return;
	}
	for (const tree of trees) {
		if (tree === (cascade.document as unknown as Node)) {
			if (!appendDocumentSheets(cascade)) {
				parseStylesheets(cascade);
				return;
			}
		} else if (cascade.shadowRoots.has(tree as unknown as ShadowRoot)) {
			syncShadowRoot(cascade, tree as unknown as ShadowRoot);
		}
	}
	syncPendingRoots(cascade);
}

function parseDocumentSheet(cascade: Cascade, sheet: CSSStyleSheet): void {
	if (sheet.disabled || !readMedia(cascade, sheet.media.mediaText)) {
		return;
	}
	for (const rule of getChildRules(sheet)) {
		parseDocumentRule(cascade, sheet, rule, ++cascade.lastOrder);
	}
}

function parseDocumentRule(
	cascade: Cascade,
	sheet: CSSStyleSheet,
	rule: CSSRule,
	order: number,
): void {
	cascade.ruleOrders.set(rule, order);
	const start = cascade.parsedRules.length;
	parseRule(cascade, rule, undefined, undefined, UNCONDITIONAL);
	const rules = cascade.parsedRules;
	for (let index = start; index < rules.length; index++) {
		rules[index].documentSheet = sheet;
		rules[index].order = order;
	}
}

// Returns an order number for an inserted rule, between those of its nearest
// numbered neighbors, or null if no number is left between them. A neighbor
// without a number was inserted later and will be ordered relative to this
// one.
function getOrderBetween(
	cascade: Cascade,
	sheet: CSSStyleSheet,
	rule: CSSRule,
): number | null {
	const rules = _(sheet).rules;
	const at = rules.indexOf(rule);
	if (at === -1) {
		return null;
	}
	let before: number | undefined;
	for (let index = at - 1; index >= 0 && before === undefined; index--) {
		before = cascade.ruleOrders.get(rules[index]);
	}
	let after: number | undefined;
	for (let index = at + 1;
		index < rules.length && after === undefined;
		index++) {
		after = cascade.ruleOrders.get(rules[index]);
	}
	if (before === undefined) {
		return after === undefined ? 0 : after - 1;
	}
	if (after === undefined) {
		return before + 1;
	}
	const order = (before + after) / 2;
	return before < order && order < after ? order : null;
}

// Renumbers a sheet's rules with whole numbers in their current order. Each
// rule inserted at the same place halves the gap between two numbers, so
// about fifty inserts use it up. Reparsing every sheet at that point cost a
// sheet of thousands of rules a second per fifty inserts.
function renumberRules(cascade: Cascade, sheet: CSSStyleSheet): void {
	const renumbered = new Map<number, number>();
	let next = 0;
	for (const rule of _(sheet).rules) {
		const order = cascade.ruleOrders.get(rule);
		if (order !== undefined) {
			renumbered.set(order, ++next);
			cascade.ruleOrders.set(rule, next);
		}
	}
	for (const rule of cascade.parsedRules) {
		if (rule.documentSheet === sheet && rule.order !== undefined) {
			rule.order = renumbered.get(rule.order) ?? rule.order;
		}
	}
}

// The sheets in `sheets` that `parsed` does not hold, or null when one of
// `parsed` left or moved. A page that keeps a <style> in its body and
// appends more to its head adds each one before that body style.
function findAddedSheets(
	parsed: CSSStyleSheet[],
	sheets: CSSStyleSheet[],
): CSSStyleSheet[] | null {
	const old = new Set(parsed);
	const added: CSSStyleSheet[] = [];
	let next = 0;
	for (const sheet of sheets) {
		if (sheet === parsed[next]) {
			next++;
		} else if (old.has(sheet)) {
			return null;
		} else {
			added.push(sheet);
		}
	}
	return next === parsed.length ? added : null;
}

// Returns the sheets that were removed since the last parse, or null if a
// full parse is needed. That is the case if a removed sheet had a layer or an
// @import, which can affect the ranking of other sheets' rules.
function findRemovedSheets(
	parsed: CSSStyleSheet[],
	sheets: CSSStyleSheet[],
): Set<CSSStyleSheet> | null {
	const now = new Set(sheets);
	const removed = new Set<CSSStyleSheet>();
	for (const sheet of parsed) {
		if (!now.has(sheet)) {
			if (affectsOtherRules(sheet)) {
				return null;
			}
			removed.add(sheet);
		}
	}
	return removed;
}

// Whether the container holds a layer, an @import or an @property. A style
// rule's nested rules may declare a layer too.
function affectsOtherRules(
	container: CSSStyleSheet | CSSGroupingRule,
): boolean {
	for (const rule of getChildRules(container)) {
		if (
			implementsInterface(rule, CSSLayerBlockRule) ||
			implementsInterface(rule, CSSLayerStatementRule) ||
			implementsInterface(rule, CSSPropertyRule) ||
			implementsInterface(rule, CSSImportRule)
		) {
			return true;
		}
		if (
			(implementsInterface(rule, CSSStyleRule) ||
				implementsInterface(rule, CSSGroupingRule)) &&
			affectsOtherRules(rule as CSSGroupingRule)
		) {
			return true;
		}
	}
	return false;
}

// In order, so that the greater of two verdicts covers both.
const UNTOUCHED = 0;
const RESTYLED_PSEUDO = 1;
const RESTYLED = 2;
const RESTYLED_UNDER = 3;
// Everything under the element is matched again. A rule through a
// pseudo-element may style another element there, such as a part or slotted
// content.
const RESTYLED_THROUGH = 4;

// Drops the rules of sheets removed from the document and restyles what they
// matched. Without this, a virtual list whose rows each contain a <style>
// reparsed every sheet for each row it dropped.
function dropDocumentSheets(
	cascade: Cascade,
	removed: ReadonlySet<CSSStyleSheet>,
): void {
	const from = (rule: ParsedCSSRule): boolean =>
		rule.documentSheet !== undefined && removed.has(rule.documentSheet);
	const dropped = cascade.parsedRules.filter(from);
	if (dropped.length === 0) {
		return;
	}
	// Matches must be found while the rules are still filed, but restyled after
	// they are gone, since attaching pseudo-elements reads the element's style.
	const found = findWhereRulesMatch(cascade, dropped);
	const kept = cascade.parsedRules.filter((rule) => !from(rule));
	const index = cascade.ruleIndex;
	if (
		index !== null &&
		index.rules === cascade.parsedRules &&
		index.length === cascade.parsedRules.length
	) {
		dropFromRuleIndex(index, kept, new Set(dropped));
	} else {
		cascade.ruleIndex = null;
	}
	cascade.parsedRules = kept;
	for (const [type, rules] of cascade.pseudoRulesByType) {
		const kept = rules.filter((rule) => !from(rule));
		if (kept.length === 0) {
			cascade.pseudoRulesByType.delete(type);
		} else if (kept.length !== rules.length) {
			cascade.pseudoRulesByType.set(type, kept);
		}
	}
	trimSharedTables(cascade);
	if (dropped.some(mayAttachPseudoElement)) {
		cascade.pseudoSubjects = null;
	}
	cascade.hasResults = null;
	// Recompute whether hover needs tracking. Other flags set by a dropped rule
	// only cost a little until the next parse.
	getScopeRules(cascade, undefined).hover = cascade.parsedRules.some((rule) =>
		rule.scope === undefined && namesHover(rule));
	if (found === null) {
		dropCache(cascade);
		forgetHasAnswers(cascade);
		cascade.layout.invalidate();
		return;
	}
	const passing: Element[] = [];
	for (const [element, verdict] of found) {
		if (verdict === RESTYLED_THROUGH) {
			invalidateSubtree(cascade, element);
		} else if (verdict === RESTYLED_UNDER) {
			passing.push(element);
		} else {
			markStale(cascade, element);
			attachPseudoElementsToElement(cascade, element);
		}
	}
	for (const element of passing) {
		restyleInherited(cascade, element, {boxes: isSlotElement(element)});
	}
	if (found.length > 0) {
		cascade.layout.invalidateFrame(false);
	}
}

function namesHover(rule: ParsedCSSRule): boolean {
	const complex = getComplex(rule);
	return complex.compounds.some((_compound, index) =>
		getCompoundRead(complex, index).tested.includes("hover"));
}

// Whether the rules all belong to the document's own sheets and don't use
// ::part(). Such rules affect a shadow tree only through what its host passes
// down.
function isOutsideTrees(rules: readonly ParsedCSSRule[]): boolean {
	return rules.every((rule) => rule.scope === undefined && !isOfPart(rule));
}

// Returns the change to use when these rules are added to or removed from the
// document.
function getChangeForRules(
	cascade: Cascade,
	rules: readonly ParsedCSSRule[],
): RuleChange {
	const joined = new Set(rules);
	const holds = getKeyHolderTest(cascade, rules);
	return {
		among: (candidates) => candidates.filter((rule) => joined.has(rule)),
		matches: (element, rule, select) => select(element, rule),
		earlier: () => null,
		couldMatch: holds === null
			? undefined
			: (element, host) => holds(element) || (host !== null && holds(host)),
		outsideTrees: isOutsideTrees(rules),
	};
}

function findWhereRulesMatch(
	cascade: Cascade,
	rules: readonly ParsedCSSRule[],
): Array<[Element, number]> | null {
	const top = cascade.document.documentElement;
	if (top === null) {
		return [];
	}
	if (cascade.pseudoElementsPending) {
		return null;
	}
	const found: Array<[Element, number]> = [];
	restyleWhereRulesMatch(
		cascade,
		top,
		null,
		getChangeForRules(cascade, rules),
		true,
		found,
	);
	return found;
}

function noteSheetsChange(cascade: Cascade): void {
	cascade.earlierSheets = cascade.documentSheets;
	cascade.earlierSheetsChangedAt = cascade.sheetsChangedAt;
	cascade.sheetsChangedAt = cascade.revision;
}

// Parses only the sheets added since the last parse and ranks their rules by
// sheet position. Returns false if a full parse is needed, because a sheet
// moved, a removed one could affect ranking, or a new one declares a layer.
function appendDocumentSheets(cascade: Cascade): boolean {
	const sheets = getDocumentStyleSheets(cascade.document);
	const removed = findRemovedSheets(cascade.documentSheets!, sheets);
	if (removed === null) {
		return false;
	}
	if (removed.size > 0) {
		dropDocumentSheets(cascade, removed);
		noteSheetsChange(cascade);
		cascade.documentSheets = cascade.documentSheets!.filter((sheet) =>
			!removed.has(sheet));
	}
	const added = findAddedSheets(cascade.documentSheets!, sheets);
	if (added === null) {
		return false;
	}
	if (added.length === 0) {
		return true;
	}
	const layers = cascade.layerPaths.size;
	const anonymousLayers = cascade.anonymousLayers;
	const registrations = cascade.registrations;
	cascade.registrations = null;
	const before = cascade.parsedRules.length;
	for (const sheet of added) {
		parseDocumentSheet(cascade, sheet);
	}
	if (
		cascade.layerPaths.size !== layers ||
		cascade.anonymousLayers !== anonymousLayers ||
		cascade.registrations !== null
	) {
		return false;
	}
	cascade.registrations = registrations;
	noteSheetsChange(cascade);
	cascade.documentSheets = sheets;
	fileFreshDocumentRules(cascade, before);
	return true;
}

// Parses only the rules inserted into existing sheets and files them like
// those of an added sheet. Returns false if a full parse is needed. Some
// libraries insert styles one rule at a time, and each read between two
// inserts reparsed every sheet.
function readAppendedRules(cascade: Cascade): boolean {
	const appended = cascade.appendedRules;
	cascade.appendedRules = [];
	const sheets = new Set(cascade.documentSheets!);
	const layers = cascade.layerPaths.size;
	const anonymousLayers = cascade.anonymousLayers;
	const registrations = cascade.registrations;
	cascade.registrations = null;
	const before = cascade.parsedRules.length;
	for (const rule of appended) {
		const sheet = rule.parentStyleSheet;
		if (sheet === null || !sheets.has(sheet)) {
			return false;
		}
		if (sheet.disabled || !readMedia(cascade, sheet.media.mediaText)) {
			continue;
		}
		let order = getOrderBetween(cascade, sheet, rule);
		if (order === null) {
			renumberRules(cascade, sheet);
			order = getOrderBetween(cascade, sheet, rule);
		}
		if (order === null) {
			return false;
		}
		parseDocumentRule(cascade, sheet, rule, order);
	}
	if (
		cascade.layerPaths.size !== layers ||
		cascade.anonymousLayers !== anonymousLayers ||
		cascade.registrations !== null
	) {
		return false;
	}
	cascade.registrations = registrations;
	cascade.missedAt = cascade.revision;
	fileFreshDocumentRules(cascade, before);
	return true;
}

// Ranks and files the document rules from index `before` on, by sheet
// position, and restyles what they match.
function fileFreshDocumentRules(cascade: Cascade, before: number): void {
	const sheets = cascade.documentSheets!;
	const fresh = cascade.parsedRules.slice(before);
	if (fresh.length === 0) {
		return;
	}
	const positions = new Map(sheets.map((sheet, index) => [sheet, index]));
	const compare = (a: ParsedCSSRule, b: ParsedCSSRule): number =>
		compareRules(a, b) ||
		(a.documentSheet && b.documentSheet
			? positions.get(a.documentSheet)! - positions.get(b.documentSheet)! ||
				a.order! - b.order!
			: 0);
	if (rankRules(cascade, before)) {
		sortRulesForCascade(cascade, compare);
	} else {
		fileFreshRules(cascade, before, compare);
	}
	if (cascade.pseudoSubjects !== null) {
		const quirks = cascade.document.compatMode === "BackCompat";
		addPseudoSubjects(cascade.pseudoSubjects, fresh, null, quirks);
	}
	restyleForFreshRules(cascade, fresh);
}

function isSlotElement(element: Element): boolean {
	return getHTMLLocalName(element) === "slot";
}

function styledThroughPseudo(complex: CompiledComplex): boolean {
	return complex.pseudoElement !== null ||
		complex.compounds.some((compound) => compound.pseudoElement !== null);
}

// The rules a walk should check, and how to test whether one matches.
interface RuleChange {
	among(rules: readonly ParsedCSSRule[]): readonly ParsedCSSRule[];
	matches(
		element: Element,
		rule: ParsedCSSRule,
		select: (element: Element, rule: ParsedCSSRule) => boolean,
	): boolean;
	// Returns the element's previous candidates if its own keys changed.
	earlier(element: Element, host: Element | null): CandidateLists | null;
	// Returns false if none of the changed rules are among the element's
	// candidates. The element is then skipped unless its parent restyled.
	couldMatch?(element: Element, host: Element | null): boolean;
	// Whether the changed rules select nothing in a page's shadow trees, which
	// is true of document rules without ::part(). Such a tree is only walked
	// for what its host passes down. A control's own tree is always walked,
	// since it holds the elements styled by pseudo-elements such as
	// ::placeholder.
	outsideTrees?: boolean;
}

interface CandidateLists {
	own: readonly ParsedCSSRule[];
	pseudo: readonly ParsedCSSRule[];
}

function getCandidateLists(
	cascade: Cascade,
	element: Element,
	host: Element | null,
): CandidateLists {
	return {
		own: getCandidateRules(cascade, element, host, true).rules,
		pseudo: getPseudoCandidates(cascade, element).get("")!,
	};
}

// Restyles the elements that newly added rules match, directly or through a
// pseudo-element. Descendants restyle too if a rule sets an inherited
// property or a display that blockifies children. A child that explicitly
// inherits a normally non-inherited property restyles with its parent.
function restyleForFreshRules(
	cascade: Cascade,
	fresh: readonly ParsedCSSRule[],
): void {
	const top = cascade.document.documentElement;
	if (top === null) {
		return;
	}
	// Every element waits to be restyled and given its pseudo-elements.
	if (cascade.pseudoElementsPending) {
		dropCache(cascade);
		forgetHasAnswers(cascade);
		cascade.layout.invalidate();
		return;
	}
	const restyled = restyleWhereRulesMatch(
		cascade,
		top,
		null,
		getChangeForRules(cascade, fresh),
		true,
	);
	if (restyled === null) {
		return;
	}
	if (restyled) {
		cascade.layout.invalidateFrame(false);
	}
}

// Returns a test for whether an element has a tag, id, class or attribute
// that one of the document's rules is filed under by fileRule. For a
// pseudo-element's rule these are the host's. A rule filed under no key is
// matched against the element. Returns null if one of those can style more than
// the element it is matched against, or if the index folds case.
function getKeyHolderTest(
	cascade: Cascade,
	rules: readonly ParsedCSSRule[],
): ((element: Element) => boolean) | null {
	if (cascade.document.compatMode === "BackCompat") {
		return null;
	}
	const keys = copyKeySet(undefined);
	// Rules whose subject has no name to look for, which are matched instead.
	const unnamed: ParsedCSSRule[] = [];
	let root = false;
	for (const rule of rules) {
		const filing = getRuleFiling(getComplex(rule));
		const key = filing.subjectKey;
		if (key !== undefined) {
			if (key === ":root") {
				root = true;
			} else {
				addKey(keys, key);
			}
			continue;
		}
		const alternatives = filing.subjectTags;
		if (alternatives === null) {
			if (isOfPart(rule) || isOfSlotted(rule) || reachesHost(rule)) {
				return null;
			}
			unnamed.push(rule);
			continue;
		}
		for (const name of alternatives) {
			addKey(keys, name);
		}
	}
	return (element) => {
		if (hasKey(keys, element)) {
			return true;
		}
		if (root && isDocumentElement(element)) {
			return true;
		}
		for (let index = 0; index < unnamed.length; index++) {
			const rule = unnamed[index];
			const select = getComplex(rule).pseudoElement === null
				? isRuleMatch
				: ruleSelectorMatches;
			if (select(element, rule)) {
				return true;
			}
		}
		return false;
	};
}

// Restyles the elements at or under `top` that the change's rules match.
// Returns whether any restyled, or null if the whole document did. If `found`
// is given, nothing is restyled. Each element is added to it, with how far
// its restyle reaches.
function restyleWhereRulesMatch(
	cascade: Cascade,
	top: Element,
	topHost: Element | null,
	change: RuleChange,
	notifyLayout: boolean,
	found?: Array<[Element, number]>,
): boolean | null {
	const amongByList = new Map<
		readonly ParsedCSSRule[],
		readonly ParsedCSSRule[]
	>();
	const among = (rules: readonly ParsedCSSRule[]): readonly ParsedCSSRule[] => {
		let kept = amongByList.get(rules);
		if (kept === undefined) {
			kept = change.among(rules);
			amongByList.set(rules, kept);
		}
		return kept;
	};
	const reach = (rule: ParsedCSSRule): number => {
		for (const property in rule.block.declarations) {
			if (property === "all" || CSSValues.isInheritedProperty(property)) {
				return RESTYLED_UNDER;
			}
		}
		return RESTYLED;
	};
	// The change can affect which slots of its own tree a ::slotted() rule
	// selects. Any other element is tested itself, so slotted content the rule
	// doesn't match is not restyled.
	const isUnderSlottedRule = (element: Element, rule: ParsedCSSRule): boolean =>
		isSlotElement(element) &&
		rule.scope !== undefined &&
		getRoot(element) === rule.scope;
	// Whether a rule that matches the element being judged declares `display`.
	let displayChanged = false;
	// A rule through a host's part or :host is assumed to
	// match, since the cascade decides the rest.
	const judgeLists = (
		element: Element,
		lists: CandidateLists,
		parentDisplayChanged: boolean,
	): number => {
		let verdict = UNTOUCHED;
		if (parentDisplayChanged) {
			// A display change blockifies children, or grandchildren if a child
			// has display: contents. A slot's children are its assigned nodes.
			verdict = RESTYLED;
			if (getDeclaredDisplay(element) === "contents") {
				if (isSlotElement(element)) {
					verdict = RESTYLED_UNDER;
				} else {
					displayChanged = true;
				}
			}
		}
		for (const rule of among(lists.own)) {
			if (
				getComplex(rule).pseudoElement === null
					? change.matches(element, rule, isRuleMatch)
					: !isOfSlotted(rule) ||
						isUnderSlottedRule(element, rule) ||
						change.matches(element, rule, matchesSlotted)
			) {
				const reached = reach(rule);
				if (
					reached === RESTYLED_UNDER && styledThroughPseudo(getComplex(rule))
				) {
					return RESTYLED_THROUGH;
				}
				verdict = Math.max(verdict, reached);
				if (getComplex(rule).pseudoElement === null) {
					const {declarations} = rule.block;
					displayChanged ||= "display" in declarations || "all" in declarations;
					if ("display" in declarations && isSlotElement(element)) {
						verdict = RESTYLED_UNDER;
					}
				}
			}
		}
		if (verdict !== UNTOUCHED) {
			return verdict;
		}
		for (const rule of among(lists.pseudo)) {
			if (
				isOfPart(rule) ||
				reachesHost(rule) ||
				change.matches(element, rule, ruleSelectorMatches)
			) {
				return RESTYLED_PSEUDO;
			}
		}
		return UNTOUCHED;
	};
	const judge = (
		element: Element,
		host: Element | null,
		parentDisplayChanged: boolean,
	): number => {
		if (
			!parentDisplayChanged &&
			change.couldMatch !== undefined &&
			!change.couldMatch(element, host)
		) {
			return UNTOUCHED;
		}
		const verdict = judgeLists(
			element,
			getCandidateLists(cascade, element, host),
			parentDisplayChanged,
		);
		const earlier = verdict === RESTYLED_THROUGH
			? null
			: change.earlier(element, host);
		const before = earlier === null
			? UNTOUCHED
			: judgeLists(element, earlier, parentDisplayChanged);
		return Math.max(verdict, before);
	};
	// Each entry is an element, its shadow host, and whether its parent's
	// display may have changed.
	const stack: Array<[Element, Element | null, boolean]> = [
		[top, topHost, false],
	];
	let restyled = false;
	// Elements whose restyle affects their descendants through inheritance.
	// They are walked after every element has been judged, because a descendant
	// keeps its matched rules unless it was restyled itself.
	const passing: Element[] = [];
	const pushChildren = (
		parent: ParentNode,
		host: Element | null,
		parentDisplayChanged: boolean,
	): void => {
		for (
			let child = parent.lastElementChild;
			child !== null;
			child = child.previousElementSibling
		) {
			stack.push([child as Element, host, parentDisplayChanged]);
		}
	};
	while (stack.length > 0) {
		const [element, host, parentDisplayChanged] = stack.pop()!;
		displayChanged = false;
		const verdict = judge(element, host, parentDisplayChanged);
		restyled ||= verdict !== UNTOUCHED;
		if (found !== undefined) {
			if (
				verdict === RESTYLED_THROUGH ||
				(verdict === RESTYLED_UNDER && isDocumentElement(element))
			) {
				found.push([element, RESTYLED_THROUGH]);
				continue;
			}
			if (verdict !== UNTOUCHED) {
				found.push([element, verdict]);
			}
			if (
				(verdict === RESTYLED || verdict === RESTYLED_PSEUDO) &&
				isSlotElement(element)
			) {
				forEachAssigned(element, (assigned) => {
					found.push([assigned, RESTYLED]);
				});
			}
		} else if (
			// The whole document restyles, so drop everything as a full parse does.
			element === cascade.document.documentElement && verdict >= RESTYLED_UNDER
		) {
			dropCache(cascade);
			cascade.layout.invalidate(element);
			attachPseudoElements(cascade);
			return null;
		}
		if (found === undefined && verdict === RESTYLED_THROUGH) {
			invalidateSubtree(cascade, element, notifyLayout);
			continue;
		}
		if (verdict === RESTYLED_UNDER) {
			if (found === undefined) {
				passing.push(element);
			}
			pushChildren(element, host, false);
			const shadow = getShadowRoot(element);
			if (shadow !== null && (!change.outsideTrees || isUAShadowTree(shadow))) {
				pushChildren(shadow, element, false);
			}
			continue;
		}
		if (found === undefined && verdict !== UNTOUCHED) {
			markStale(cascade, element, notifyLayout);
			if (notifyLayout) {
				attachPseudoElementsToElement(cascade, element);
			}
			if (isSlotElement(element)) {
				forEachAssigned(element, (assigned) => {
					restyleInherited(cascade, assigned, {notifyLayout, soft: true});
				});
			}
		}
		// A pseudo-element without its own node, such as an outside marker, has
		// no previous style to compare with, so force a repaint.
		if (
			verdict === RESTYLED_PSEUDO &&
			cascade.layout.restyledForPaint.has(element)
		) {
			cascade.layout.restyledForPaint.set(element, null);
		}
		const passed = verdict === RESTYLED && displayChanged;
		pushChildren(element, host, passed);
		const shadow = getShadowRoot(element);
		if (
			shadow !== null &&
			(!change.outsideTrees || passed || isUAShadowTree(shadow))
		) {
			pushChildren(shadow, element, passed);
		}
	}
	// A slot has display: contents, so the boxes of its assigned nodes depend
	// on the display above the slot.
	for (const element of passing) {
		restyleInherited(cascade, element, {
			notifyLayout,
			boxes: isSlotElement(element),
		});
	}
	return restyled;
}

// The classes that a rule's selector and scope roots depend on.
interface ClassTests {
	// The classes it names, in arguments too. This and the two below are null
	// when there are none.
	classes: readonly string[] | null;
	// Whether it may read the class attribute in a way not listed here, such as
	// `[class]` in an argument or a scope root.
	opaque: boolean;
	// The rule's own compounds that test `[class]`, with what else each
	// requires of its element. A class change matters only on an element that
	// could match one of them and whose result changes.
	byAttribute: ReadonlyArray<{
		compound: CompiledCompound;
		required: RequiredKeys;
	}> | null;
	// The classes named in a :has() or `of S` argument. Their cached answers
	// use the elements' current classes.
	kept: readonly string[] | null;
	// Whether its selector or a scope root may hold a :has().
	has: boolean;
}

function getClassTests(rule: ParsedCSSRule): ClassTests {
	if (rule.classTests !== null) {
		return rule.classTests;
	}
	const complex = getComplex(rule);
	const classes: string[] = [];
	const kept: string[] = [];
	let byAttribute: Array<{compound: CompiledCompound; required: RequiredKeys}> |
		null = null;
	let opaque = rule.scopes !== undefined;
	let has = opaque;
	const last = complex.compounds.length - 1;
	for (const [index, own] of complex.compounds.entries()) {
		const places = getSiblingPlaces(own);
		// Tests written after the pseudo-element apply to it, not to the element.
		const asked = index === last ? getAskedPlaces(complex.pseudoElement) : null;
		const beyond = asked === null
			? places.beyond
			: [...places.beyond, ...asked.self, ...asked.beyond];
		if (places.self.includes("[class]")) {
			(byAttribute ??= []).push({
				compound: own,
				required: getRequiredKeys(own),
			});
		}
		opaque ||=
			beyond.includes("[class]") ||
			((places.bits | (asked?.bits ?? 0)) & THROUGH_SLOTTED) !== 0;
		for (const read of asked === null ? [places] : [places, asked]) {
			has ||= read.tested.includes("has");
			for (const key of read.names) {
				if (key.startsWith(".") && !classes.includes(key.slice(1))) {
					classes.push(key.slice(1));
				}
			}
			for (const key of read.kept) {
				if (key.startsWith(".") && !kept.includes(key.slice(1))) {
					kept.push(key.slice(1));
				}
			}
		}
	}
	return rule.classTests = {
		classes: classes.length > 0 ? classes : null,
		opaque,
		kept: kept.length > 0 ? kept : null,
		byAttribute,
		has,
	};
}

// Whether the element meets a compound's requirements that no batch of
// changes can affect: its tag name, and being the root.
function couldRequire(element: Element, required: RequiredKeys): boolean {
	return (required.tag === null || required.tag === getLocalName(element)) &&
		(!required.root || element === element.ownerDocument.documentElement);
}

// Whether a compound above the rule's subject requires an id.
function requiresIdAbove(complex: CompiledComplex): boolean {
	return complex.compounds.slice(0, -1).some((compound) =>
		getRequiredKeys(compound).ids.length > 0);
}

// For each element whose classes changed in the batch, restyles what is under
// it that a rule testing those classes matches now or matched before.
// "Before" uses the first class list of all the changed elements together,
// since one rule can test two of them. Also restyles what a rule with a :has()
// could match at or under each element whose :has() answers changed. What such
// a rule matched before is not known, so it is not tested.
function restyleForClassChanges(
	cascade: Cascade,
	batch: MutationBatch,
	mutations: readonly MutationRecord[],
): void {
	const earlier = new Map<Element, ReadonlySet<string>>();
	// The original value of every attribute changed in the batch, since a
	// compound can test a class together with another changed attribute.
	const earlierValues = new Map<Element, Map<string, string | null>>();
	for (const mutation of mutations) {
		const target = mutation.target as Element;
		if (
			mutation.type !== "attributes" || mutation.attributeNamespace !== null
		) {
			continue;
		}
		const name = mutation.attributeName!;
		let values = earlierValues.get(target);
		if (values === undefined) {
			values = new Map();
			earlierValues.set(target, values);
		}
		if (!values.has(name)) {
			values.set(name, mutation.oldValue);
		}
		if (name === "class" && !earlier.has(target)) {
			earlier.set(target, getValueTokens(mutation.oldValue ?? ""));
		}
	}
	const changedClasses = new Map<Element, readonly string[]>();
	const batchChanged = new Set<string>();
	let idsChanged = false;
	for (const values of earlierValues.values()) {
		idsChanged ||= values.has("id");
	}
	for (const [element, before] of earlier) {
		const tokens = getChangedTokens(before, getClassTokens(element));
		changedClasses.set(element, tokens);
		for (const token of tokens) {
			batchChanged.add(token);
		}
	}
	// Runs `read` with the batch's elements reading their old classes and
	// attributes. Swapping each element's tokens in and out for every test was
	// quadratic in the batch size.
	const asBefore = <T>(read: () => T): T => readingClassesBefore(earlier, () =>
		readingAttributesBefore(earlierValues, read));
	const foldedChanged = new Set(
		[...batchChanged].map((token) => toASCIILowercase(token)),
	);
	// Whether the element's ancestors meet what a rule requires of them, now
	// or before the batch, apart from the classes that changed. Most rules
	// under a changed class on <html> name another part of the page or
	// another skin, and this rejects them without matching.
	const bitsAbove = new Map<ParsedCSSRule, readonly number[] | undefined>();
	const couldReach = (candidate: Element, rule: ParsedCSSRule): boolean => {
		let bits = bitsAbove.get(rule);
		if (bits === undefined && !bitsAbove.has(rule)) {
			const complex = getComplex(rule);
			bits =
				complex.pseudoElement !== null ||
				complex.host ||
				rule.scopes ||
				(idsChanged && requiresIdAbove(complex))
					? undefined
					: getAncestorBits(complex, foldedChanged);
			bitsAbove.set(rule, bits);
		}
		return bits === undefined ||
			hasFilterBits(getAncestorFilter(cascade, candidate), bits);
	};
	const listEarlier = (
		candidate: Element,
		host: Element | null,
	): CandidateLists | null =>
		earlier.has(candidate)
			? asBefore(() => getCandidateLists(cascade, candidate, host))
			: null;
	for (const element of batch.hasWalks) {
		if (!element.isConnected) {
			cascade.changedAway(element);
			continue;
		}
		if (isInvalidatedUnder(batch.invalidated, element, true)) {
			continue;
		}
		const root = getRoot(element);
		noteRestyledUnder(cascade, element);
		restyleWhereRulesMatch(
			cascade,
			element,
			isShadowRoot(root) ? root.host : null,
			{
				among: (rules) => rules.filter((rule) => getClassTests(rule).has),
				matches: couldReach,
				earlier: listEarlier,
			},
			true,
		);
	}
	for (const [element, notifyLayout] of batch.classWalks) {
		if (!element.isConnected) {
			cascade.changedAway(element);
			continue;
		}
		if (isInvalidatedUnder(batch.invalidated, element, notifyLayout)) {
			continue;
		}
		const changed = changedClasses.get(element)!;
		if (changed.length === 0) {
			continue;
		}
		const root = getRoot(element);
		const answers = new Map<CompiledCompound, boolean>();
		const answersOtherwise = (compound: CompiledCompound): boolean => {
			let otherwise = answers.get(compound);
			if (otherwise === undefined) {
				const match = (): boolean =>
					matchesCompound(
						element as unknown as DOMElement,
						compound,
						createMatchState({asked: cascade.asked}),
					);
				otherwise = match() !== asBefore(match);
				answers.set(compound, otherwise);
			}
			return otherwise;
		};
		noteRestyledUnder(cascade, element);
		restyleWhereRulesMatch(
			cascade,
			element,
			isShadowRoot(root) ? root.host : null,
			{
				among: (rules) => rules.filter((rule) => {
					const tests = getClassTests(rule);
					return tests.opaque ||
						tests.classes?.some((name) => changed.includes(name)) ||
						tests.byAttribute?.some(({compound, required}) =>
							couldRequire(element, required) && answersOtherwise(compound));
				}),
				// Previous matches of `[class]` are tested with the old class
				// attribute.
				matches: (candidate, rule, select) => {
					if (!couldReach(candidate, rule)) {
						return false;
					}
					const tests = getClassTests(rule);
					return tests.opaque ||
						tests.kept?.some((name) => batchChanged.has(name)) ||
						select(candidate, rule) ||
						asBefore(() => select(candidate, rule));
				},
				earlier: listEarlier,
			},
			notifyLayout,
		);
	}
}

// Whether the batch already invalidated the element's subtree, directly or
// through an ancestor, and notified layout if `notifyLayout` is set. Walks up
// the same path that invalidateSubtree walks down: parents, and from a shadow
// root to its host.
function isInvalidatedUnder(
	invalidated: Map<Element, boolean>,
	element: Element,
	notifyLayout: boolean,
): boolean {
	if (invalidated.size === 0) {
		return false;
	}
	for (let at: Element | null = element; at !== null;) {
		const notified = invalidated.get(at);
		if (notified !== undefined && (notified || !notifyLayout)) {
			return true;
		}
		const parent: Node | null = at.parentNode;
		at = parent !== null && isShadowRoot(parent)
			? parent.host as Element
			: getParentElement(at) as Element | null;
	}
	return false;
}

// Invalidates the element, its descendants and its shadow tree, since
// inheritance crosses that boundary. Pass `reattach` false for a change that
// pseudoContentReached rules out. Descendants then keep their ::before and
// ::after, and only markers and content that reads counters are updated,
// since the change may renumber them.
function invalidateSubtree(
	cascade: Cascade,
	element: Element,
	notifyLayout = true,
	reattach = true,
	// Whether the host's children were already walked, which is true when the
	// shadow tree was reached through its host.
	slottedWalked = false,
): void {
	noteRestyledUnder(cascade, element);
	// A paint-only change cannot create or remove a pseudo-element, since
	// `content` is not a paint property, so the attachment pass is skipped
	// with layout.
	for (
		let node: Element | null = element;
		node !== null;
		node = nextElementUnder(node, element)
	) {
		if (!cascade.unstyledArrivals?.has(node)) {
			markStaleAlone(cascade, node, notifyLayout);
		}
		if (notifyLayout) {
			if (reattach || node === element || cascade.counterUsers.has(node)) {
				attachPseudoElementsToElement(cascade, node);
			} else {
				attachMarkerToElement(cascade, node);
			}
		}
		// Closed and UA shadow trees inherit as an open one does.
		const root = getShadowRoot(node);
		for (
			let child = root?.firstElementChild ?? null;
			child !== null;
			child = child.nextElementSibling
		) {
			invalidateSubtree(
				cascade,
				child as Element,
				notifyLayout,
				reattach,
				true,
			);
		}
		// Slotted content inherits through its slot. It is skipped if already
		// walked, or it would be visited once for each shadow tree above it.
		if (!slottedWalked && getHTMLLocalName(node) === "slot") {
			for (const child of flatChildren(node)) {
				if (
					getNodeType(child as unknown as Node) === ELEMENT_NODE &&
					child.parentNode !== (node as unknown as typeof child.parentNode)
				) {
					invalidateSubtree(
						cascade,
						child as unknown as Element,
						notifyLayout,
						reattach,
					);
				}
			}
		}
	}
}

// Resolves the element's style again under `rules`. Returns null if nothing
// changed: the shared values are the same, and so are the element's own
// values that were read.
function computeChangedStyle(
	cascade: Cascade,
	element: Element,
	before: Slots<ComputedStyleDeclaration>,
	rules: CascadedRule[],
): Slots<ComputedStyleDeclaration> | null {
	const fresh = createComputedStyle(element, rules, cascade);
	// Keep the revision of the previous style. The caller walks the descendants
	// for any difference, so the new style is just as good to compare a later
	// restyle with.
	fresh.madeAt = before.madeAt;
	if (
		!isCurrent(before) ||
		!holdSameValues(before.resolved, fresh.resolved) ||
		isTransitioning(cascade, element)
	) {
		return fresh;
	}
	// Resolving the element's own values reads the cache for this element, so
	// the new style is put there while they resolve.
	const cache = cascade.computedStyleCache;
	let same = true;
	cache.set(element, fresh);
	try {
		for (const property of OWN_LONGHANDS) {
			const was = getOwnValue(before, property);
			if (was !== undefined && fresh.baseValue(property) !== was) {
				same = false;
				break;
			}
		}
	} finally {
		if (cascade.computedStyleCache === cache) {
			cache.set(element, before);
		}
	}
	if (cascade.computedStyleCache !== cache) {
		return fresh;
	}
	return same ? null : fresh;
}

// Whether the new style passes different values to its children, or changes
// how their boxes are made.
function changesInheritance(
	before: Slots<ComputedStyleDeclaration>,
	fresh: Slots<ComputedStyleDeclaration>,
): boolean {
	return fresh.resolved !== before.resolved || changesDisplay(before, fresh);
}

function changesDisplay(
	before: Slots<ComputedStyleDeclaration>,
	fresh: Slots<ComputedStyleDeclaration>,
): boolean {
	const was = before.display ?? undefined;
	// If display was never read from this style, it may have been read from the
	// one before it and used to make boxes.
	return was === undefined
		? !holdSameValues(before.resolved, fresh.resolved)
		: fresh.baseValue("display") !== was;
}

// Visits the elements that inherit from the element: its children that aren't
// slotted, the top-level elements of its shadow tree, and a slot's assigned
// elements.
function forEachInheritor(
	element: Element,
	visit: (child: Element) => void,
): void {
	for (
		let child = getFirstChildNode(element as DOMElement);
		child !== null;
		child = getNextSiblingNode(child)
	) {
		if (isElement(child) && flatParentElement(child) === element) {
			visit(child);
		}
	}
	const root = getShadowRoot(element);
	for (
		let child = root === null ? null : getFirstChildNode(root as DOMShadowRoot);
		child !== null;
		child = getNextSiblingNode(child)
	) {
		if (isElement(child)) {
			visit(child);
		}
	}
	if (getHTMLLocalName(element) === "slot") {
		for (const child of flatChildren(element)) {
			if (isAssignedTo(child, element)) {
				visit(child as unknown as Element);
			}
		}
	}
}

interface InheritedRestyle {
	notifyLayout: boolean;
	reattach: boolean;
}

// Restyles an element whose change affects its descendants only through
// inheritance or a display that changes its children's boxes. Descendants
// keep their matched rules, and one whose style comes out the same is kept
// along with everything under it. With `soft`, the element itself is matched
// again at its next style read, and kept if nothing changed. Until then it is
// marked unsettled. Marking it twice costs nothing, whereas matching eagerly
// rematched every item of a list for each one appended.
function restyleInherited(
	cascade: Cascade,
	element: Element,
	{
		notifyLayout = true,
		reattach = true,
		soft = false,
		under = true,
		boxes = false,
		settling = false,
	}: {
		notifyLayout?: boolean;
		reattach?: boolean;
		soft?: boolean;
		// Whether descendants can be affected at all.
		under?: boolean;
		// Whether the boxes of the element's children may have changed although
		// its own style has not, as when display changes above an element with
		// display: contents.
		boxes?: boolean;
		// Whether this is the style read that a soft restyle was waiting for.
		settling?: boolean;
	} = {},
): void {
	parseStylesheetsIfStale(cascade);
	if (cascade.unstyledArrivals?.has(element)) {
		return;
	}
	if (under) {
		noteRestyledUnder(cascade, element);
	}
	if (soft && !settling) {
		restyleParts(cascade, element);
	}
	// Clear :has() results before matching anything, as dropping a style does.
	// This happens once per batch, since all of a batch's changes are made
	// before any restyle. When settling, the results are already newer than the
	// change.
	if (!settling && !cascade.answersCurrent) {
		cascade.hasResults = null;
		cascade.answersCurrent = cascade.batching;
	}
	let before = cascade.computedStyleCache.get(element);
	let waiting = cascade.unsettled.get(element);
	// A style made after the change can't show what changed for descendants, so
	// they are walked as if the style had never been read.
	if (
		before !== undefined &&
		before.madeAt >= Math.min(cascade.changedSince, waiting?.since ?? Infinity)
	) {
		before = undefined;
	}
	let fresh: Slots<ComputedStyleDeclaration> | null = null;
	// Leave the restyle until the next style read, except in a layout pass,
	// where layout has already read the styles.
	if (before !== undefined && !settling && !cascade.layout.inPass) {
		if (!soft) {
			markStale(cascade, element, notifyLayout);
			waiting = cascade.unsettled.get(element);
		}
		if (waiting === undefined) {
			// Outside a batch, the change is the one being reported now, and every
			// style made after this reflects it.
			cascade.clearAbove = null;
			cascade.unsettled.set(element, {
				since: getChangeRevision(cascade),
				under,
				stale: false,
				notified: false,
				notifyLayout,
				boxes,
			});
		} else {
			waiting.under ||= under;
			waiting.notifyLayout ||= notifyLayout;
			waiting.boxes ||= boxes;
		}
		if (import.meta.litest) {
			if (cascade.trace !== null) {
				cascade.trace.restyled.add(element);
			}
		}
		return;
	}
	if (import.meta.litest) {
		cascade.replacing++;
	}
	try {
		let stale = false;
		if (waiting !== undefined) {
			cascade.unsettled.delete(element);
			under ||= waiting.under;
			stale = waiting.stale;
			if (under) {
				noteRestyledUnder(cascade, element);
			}
		}
		if (soft && before !== undefined && !stale) {
			const rules = getCascadeRules(cascade, element);
			fresh = computeChangedStyle(cascade, element, before, rules);
			if (fresh === null && !pseudoRulesTestSiblings(cascade, element)) {
				return;
			}
		}
		const cache = cascade.computedStyleCache;
		const dropped = cache.get(element);
		dropStyle(cascade, element, notifyLayout);
		if (
			fresh !== null &&
			cascade.computedStyleCache === cache &&
			!cache.has(element)
		) {
			installComputedSlots(cascade, element, fresh);
		}
		if (notifyLayout) {
			attachPseudoElementsToElement(cascade, element);
		}
		if (!under) {
			restyleTakers(cascade, element, dropped, notifyLayout);
			return;
		}
		const restyle: InheritedRestyle = {notifyLayout, reattach};
		let display = true;
		if (before !== undefined && cascade.computedStyleCache === cache) {
			const after = computedSlotsFor(cascade, element);
			if (!boxes && !changesInheritance(before, after)) {
				return;
			}
			display = boxes || changesDisplay(before, after);
		}
		forEachInheritor(element, (child) => {
			restyleInheritor(cascade, child, display, restyle);
		});
	} finally {
		if (import.meta.litest) {
			cascade.replacing--;
		}
	}
}

// Restyles the children of an element whose own style was dropped, if a value
// that one of them used `inherit` for has changed.
function restyleTakers(
	cascade: Cascade,
	element: Element,
	before: Slots<ComputedStyleDeclaration> | undefined,
	notifyLayout: boolean,
): void {
	const taken = before?.resolved.taken;
	if (before === undefined || !taken) {
		return;
	}
	const fresh = computedSlotsFor(cascade, element);
	const changed: string[] = [];
	for (const property of taken) {
		const was = getOwnValue(before, property) ?? before.resolved.get(property);
		if (was !== fresh.baseValue(property)) {
			changed.push(property);
		}
	}
	// A child that isn't restyled keeps what it took from the style before.
	fresh.resolved.taken = new Set([...taken, ...fresh.resolved.taken ?? []]);
	if (changed.length === 0) {
		return;
	}
	noteRestyledUnder(cascade, element);
	const restyle: InheritedRestyle = {notifyLayout, reattach: true};
	forEachInheritor(element, (child) => {
		const style = cascade.computedStyleCache.get(child);
		if (style !== undefined && inheritsAny(style, changed)) {
			restyleInheritor(cascade, child, false, restyle);
		}
	});
}

// Whether the style's declarations use `inherit` for one of the properties.
function inheritsAny(
	slots: Slots<ComputedStyleDeclaration>,
	properties: readonly string[],
): boolean {
	return [...slots.cssRules, {block: getInlineDeclarations(slots)}].some(
		({block}) =>
			blockInheritsReset(block) &&
			Object.entries(block.declarations).some(
				([name, value]) =>
					usesInherit(value) && properties.some(
						(property) =>
							name === "all" ||
							CSSValues.getSlotCandidates(property).includes(name),
					),
			),
	);
}

// `display` says whether the boxes the parent makes of its children may have
// changed. This carries through an element with display: contents.
function restyleInheritor(
	cascade: Cascade,
	element: Element,
	display: boolean,
	restyle: InheritedRestyle,
): void {
	if (cascade.unstyledArrivals?.has(element)) {
		return;
	}
	const before = cascade.computedStyleCache.get(element);
	let passesDisplay = true;
	// Skip a style that is no longer current, since its rules may have changed,
	// and one waiting to be matched again. Resolving the latter under its
	// current rules would settle it partway through, and the old style would
	// then overwrite the new one.
	if (
		before !== undefined &&
		isCurrent(before) &&
		!(cascade.unsettled.size > 0 && cascade.unsettled.has(element))
	) {
		const fresh = computeChangedStyle(
			cascade,
			element,
			before,
			before.cssRules,
		);
		if (fresh === null) {
			if (
				!display ||
				computedSlotsFor(cascade, element).baseValue("display") !== "contents"
			) {
				return;
			}
			// What it generates is a box of the element above it too.
			dropPseudoStyles(cascade, element);
			reattachInheritor(cascade, element, restyle);
		} else {
			const cache = cascade.computedStyleCache;
			dropStyle(cascade, element, restyle.notifyLayout);
			if (cascade.computedStyleCache === cache && !cache.has(element)) {
				installComputedSlots(cascade, element, fresh);
				passesDisplay =
					changesDisplay(before, fresh) ||
					(display && fresh.baseValue("display") === "contents");
			}
			reattachInheritor(cascade, element, restyle);
		}
	} else {
		dropStyle(cascade, element, restyle.notifyLayout);
		reattachInheritor(cascade, element, restyle);
	}
	forEachInheritor(element, (child) => {
		restyleInheritor(cascade, child, passesDisplay, restyle);
	});
}

function reattachInheritor(
	cascade: Cascade,
	element: Element,
	restyle: InheritedRestyle,
): void {
	if (!restyle.notifyLayout) {
		return;
	}
	if (restyle.reattach || cascade.counterUsers.has(element)) {
		attachPseudoElementsToElement(cascade, element);
	} else {
		attachMarkerToElement(cascade, element);
	}
}

// Whether a rule for one of the element's pseudo-elements depends on siblings
// or children, and so can change even when the element's own style doesn't.
function pseudoRulesTestSiblings(cascade: Cascade, element: Element): boolean {
	if (
		cascade.pseudoRulesByType.size === 0 &&
		getTreePseudoRules(cascade).size === 0
	) {
		return false;
	}
	// A rule with ::part() only applies to an element that has a part.
	if (hasAttributeByName(element, "part")) {
		return true;
	}
	const candidates = getPseudoCandidates(cascade, element).get("")!;
	// Cached alongside the pseudo-element names, which "~" can't collide with.
	return narrowCandidates(candidates, "~", (rule) => {
		const complex = getComplex(rule);
		return complex.host ||
			rule.scopes !== undefined ||
			isOfSlotted(rule) ||
			complex.compounds.some((_compound, index) =>
				readsSiblings(complex, index, getCompoundRead(complex, index)));
	}).length > 0;
}

// The last element in tree order under `node`, or `node` itself.
function lastElementUnder(node: Element): Element {
	let last = node;
	while (last.lastElementChild !== null) {
		last = last.lastElementChild as Element;
	}
	return last;
}

// The element after `node` in tree order, never leaving `root`. A walk
// rather than a query, which would build a list of the whole subtree.
function nextElementUnder(node: Element, root: Element): Element | null {
	const first = node.firstElementChild;
	if (first !== null) {
		return first as Element;
	}
	for (let at: Element | null = node; at !== null && at !== root;) {
		const next = at.nextElementSibling;
		if (next !== null) {
			return next as Element;
		}
		at = getParentElement(at) as Element | null;
	}
	return null;
}

function invalidateElement(cascade: Cascade, element: Element): void {
	// A style change can toggle display: contents, which moves the node's box
	// parent in the flat tree, so every box list is stale. For a change that
	// layout sees, layout repaints what moves. For one it doesn't, the
	// element's own rows repaint.
	cascade.layout.invalidateFrame(false);
	markStale(cascade, element, false);
}

// Drops the element's pseudo-element styles, keeping their values as the
// start values for transitions. Returns whether it had any.
function dropPseudoStyles(cascade: Cascade, element: Element): boolean {
	dropPseudoDeclared(cascade, element);
	const dropped = cascade.pseudoElementStyleCache.get(element);
	if (dropped === undefined) {
		return false;
	}
	for (const declaration of dropped) {
		const slots = _(declaration);
		slots.era = 0;
		storeTransitionFallback(
			cascade,
			element,
			slots.pseudoElement,
			slots,
			slots.resolved,
		);
	}
	cascade.pseudoElementStyleCache.delete(element);
	return true;
}

// Records the style an element was painted with, to compare with the new one
// at the next frame. An element with pseudo-element styles is recorded
// without one, since those aren't compared.
function recordRestyle(
	cascade: Cascade,
	element: Element,
	dropped: Slots<ComputedStyleDeclaration> | undefined,
	hadPseudoStyles: boolean,
): void {
	// The new style can move or hide other elements' boxes too.
	cascade.usedStale = true;
	// An element with no style has not been painted, and is as a new box.
	if (
		dropped === undefined &&
		!hadPseudoStyles &&
		!isDocumentElement(element) &&
		!isBodyElement(element)
	) {
		return;
	}
	if (cascade.layout.restyledForPaint.size >= MAX_RESTYLED) {
		cascade.layout.restyledForPaint.clear();
		cascade.layout.invalidateFrame();
		return;
	}
	const isRoot = isDocumentElement(element);
	if (!cascade.layout.restyledForPaint.has(element)) {
		const key = dropped && !hadPseudoStyles ? dropped : null;
		cascade.layout.restyledForPaint.set(element, key);
		// The root's or body's background covers the whole canvas, beyond its own
		// box. With no style to compare, assume it changed.
		if (key === null && dropped && (isRoot || isBodyElement(element))) {
			cascade.layout.invalidateFrame();
		}
	}
	// The body's used overflow depends on the root's, even if its own style is
	// unchanged.
	const body = isRoot ? (element.ownerDocument.body as Element | null) : null;
	if (body !== null && !cascade.layout.restyledForPaint.has(body)) {
		cascade.layout.restyledForPaint.set(body, cascade.getStyleKey(body));
	}
}

// Restyles what adding or removing children can affect: the parent through
// :empty, and its other children through sibling tests. Only children that a
// sibling-tested compound could match restyle, and their descendants only if
// a rule reaches them.
//
// Covers the children from `from` on, or all of them if a test counts from
// the end. `li:nth-child(2n)` and `li + li` depend only on what comes before
// a child, so appending a child affects neither.
function invalidateChildren(
	cascade: Cascade,
	parent: Element | ShadowRoot,
	from: Element | null | undefined,
	records: readonly MutationRecord[],
): void {
	const index = getSiblingRuleIndex(cascade, parent);
	const element = (isShadowRoot(parent) ? parent.host : parent) as Element;
	if (
		index !== undefined &&
		element === parent &&
		namesSibling(index.empty, element)
	) {
		invalidateSibling(cascade, element);
		if (namesSibling(index.emptyBeside, element)) {
			invalidateLaterSiblings(cascade, element);
		}
	}
	let child = from === null || index !== undefined
		? parent.firstElementChild
		: from ?? null;
	if (from !== null && index !== undefined) {
		const fromEnd = index.fromEnd;
		const counts =
			fromEnd.universal ||
			fromEnd.keys.size > 0 ||
			namesUnder(fromEnd, element);
		// Only the last existing child before the earliest change can gain or
		// lose a following sibling.
		let before: Element | null = null;
		if (hasAnyKey(index.lastChild)) {
			const added = new Set<Node>();
			for (const record of records) {
				for (const node of getAddedNodes(record)) {
					added.add(node);
				}
			}
			before = from === undefined
				? parent.lastElementChild
				: from.previousElementSibling;
			while (before !== null && added.has(before)) {
				before = before.previousElementSibling;
			}
		}
		if (before !== null && namesSibling(index.lastChild, before as Element)) {
			invalidateSibling(cascade, before as Element);
		}
		if (!counts) {
			child = from ?? null;
		}
		for (; child && child !== from; child = child.nextElementSibling) {
			if (namesSibling(fromEnd, child as Element)) {
				invalidateSibling(cascade, child as Element);
			}
		}
	}
	// If no added or removed child could be the compound before a sibling
	// combinator, later children are affected only by position tests, except
	// for the one right after the change, whose previous sibling changed.
	// Without this, Reddit's feed restyled every post and its subtree for each
	// post it dropped, because of rules like `:not([hidden]) ~ :not([hidden])`.
	const after = index !== undefined
		? getChildrenAfterChanges(index, element, records)
		: null;
	if (index !== undefined && after !== null) {
		for (; child; child = child.nextElementSibling) {
			if (
				after.has(child as Element) ||
				namesSibling(index.structural, child as Element)
			) {
				invalidateSibling(cascade, child as Element);
			}
		}
		return;
	}
	for (; child; child = child.nextElementSibling) {
		invalidateSibling(cascade, child as Element);
	}
}

// Whether the keys name anything.
function hasAnyKey(keys: SiblingKeys): boolean {
	return keys.universal ||
		keys.keys.size > 0 ||
		keys.parentKeys.size > 0 ||
		keys.ancestorKeys.size > 0;
}

// Returns the child right after each change, whose previous sibling is now
// different. Returns null if an added or removed child could be the compound
// before a sibling combinator, or if a change's position is unknown. A
// removed child may have changed since, so its own keys can't rule it out,
// only its parent's.
function getChildrenAfterChanges(
	index: SiblingRuleIndex,
	parent: Element,
	records: readonly MutationRecord[],
): Set<Element> | null {
	const after = new Set<Element>();
	for (const record of records) {
		for (const node of getAddedNodes(record)) {
			if (
				getNodeType(node) === ELEMENT_NODE &&
				namesSibling(index.anchors, node as Element, parent)
			) {
				return null;
			}
		}
		const anchors = index.anchors;
		if (
			(anchors.universal ||
				anchors.keys.size > 0 ||
				namesUnder(anchors, parent)) &&
			getRemovedNodes(record).some((node) => getNodeType(node) === ELEMENT_NODE)
		) {
			return null;
		}
		const from = getFirstChildAfterChange(record);
		const next = getFirstChildAtOrAfter(record.nextSibling, parent);
		if (from === null || next === null) {
			return null;
		}
		for (const child of [from, next]) {
			if (child) {
				after.add(child);
			}
		}
	}
	return after;
}

// Returns the first element child after a childList record's change, read
// from the current tree, or null if that is unknown.
function getFirstChildAfterChange(
	mutation: MutationRecord,
): Element | null | undefined {
	const before = mutation.previousSibling;
	if (before === null || before.parentNode !== mutation.target) {
		return null;
	}
	return getFirstChildAtOrAfter(before.nextSibling, mutation.target as Element);
}

// The first element child at or after `node`, undefined when there is
// none, and null when `node` is no longer the parent's.
function getFirstChildAtOrAfter(
	node: Node | null,
	parent: Element,
): Element | null | undefined {
	if (node !== null && node.parentNode !== parent) {
		return null;
	}
	for (let at = node; at !== null; at = at.nextSibling) {
		if (getNodeType(at) === ELEMENT_NODE) {
			return at as Element;
		}
	}
	return undefined;
}

function earlierChild(
	a: Element | null | undefined,
	b: Element | null | undefined,
): Element | null | undefined {
	if (a === null || b === null) {
		return null;
	}
	if (a === undefined || b === undefined) {
		return a ?? b;
	}
	return a.compareDocumentPosition(b) & 4 ? a : b;
}

// Invalidates the siblings after an element whose state or attribute changed,
// for rules such as `:focus ~ .card` and `:hover + label`. With `targets`,
// only siblings that have the keys of one of them.
function invalidateLaterSiblings(
	cascade: Cascade,
	element: Element,
	targets: readonly ElementKeys[] | null = null,
): void {
	if (!getSiblingRuleIndex(cascade, element)?.reachesSiblings) {
		return;
	}
	for (
		let sibling = element.nextElementSibling;
		sibling;
		sibling = sibling.nextElementSibling
	) {
		if (
			targets === null ||
			targets.some((keys) => hasRequiredKeys(sibling!, keys))
		) {
			invalidateSibling(cascade, sibling);
		}
	}
}

function invalidateSibling(cascade: Cascade, element: Element): void {
	const index = getSiblingRuleIndex(cascade, element);
	if (index === undefined || !namesSibling(index.tested, element)) {
		return;
	}
	// Descendants may match different rules, or may only inherit from the
	// element.
	if (
		answersOtherwise(cascade, element, "heads") ||
		namesSibling(index.unasked, element)
	) {
		invalidateSubtree(cascade, element);
	} else {
		restyleInherited(cascade, element, {
			soft: true,
			under: namesSibling(index.descendants, element),
		});
	}
}

interface SiblingRuleIndex {
	// Whether any selector depends on siblings, so that a change to an element
	// can affect its later siblings.
	reachesSiblings: boolean;
	// `tested`: elements that a sibling-tested compound could match, so a
	// change among an element's children restyles only those. `descendants`:
	// the ones whose rule passes values down. `unasked`: the ones a rule
	// selects under without recording an answer to compare. `fromEnd`: the ones
	// tested by a rule that counts from the end, whose match changes when a
	// child after them is added or removed.
	tested: SiblingKeys;
	descendants: SiblingKeys;
	unasked: SiblingKeys;
	fromEnd: SiblingKeys;
	// Compounds that only test whether anything follows, as :last-child and
	// :only-child do. Of the children before a change, only the one right
	// before it is affected.
	lastChild: SiblingKeys;
	// `structural`: the tested elements whose position matters, as in
	// :first-child and :nth-child(), or in an argument that reads siblings. All
	// others are tested through a sibling combinator. Adding or removing a
	// child affects those only if it could be the compound before the
	// combinator, which `anchors` describes, or if they come right after the
	// change.
	structural: SiblingKeys;
	anchors: SiblingKeys;
	// The class, id and attribute keys of every compound before a sibling
	// combinator, such as `.on` in `.on ~ .light`. A change to one affects what
	// later siblings match. `anchorsUniversal` is set when keys can't tell, as
	// with a pseudo-class that depends on something else. `anchorStates` is set
	// when a compound uses a pseudo-class that a state attribute controls, such
	// as :checked, and then any state attribute counts.
	anchorKeys: Set<string>;
	anchorsUniversal: boolean;
	anchorStates: boolean;
	// For each rule that counts siblings with `of S`, what it requires above
	// them. S may read any attribute, but only on an element with those
	// ancestors.
	anchorsUnder: Array<readonly number[]>;
	// Whether a rule counts `of S` from the end, so that a change to one
	// sibling changes what those before it match too.
	anchorsFromEnd: boolean;
	// `empty`: elements that a compound testing :empty could match. It is the
	// only test on an element that depends on its own children. `emptyBeside`:
	// those before a sibling combinator, where later siblings are affected too.
	empty: SiblingKeys;
	emptyBeside: SiblingKeys;
}

// The index of the tree whose rules could match the element: its shadow
// root's, or the document's. The UA sheet's rules match in every tree, so
// each tree's index starts from theirs.
function getSiblingRuleIndex(
	cascade: Cascade,
	element: Element | ShadowRoot,
): SiblingRuleIndex | undefined {
	const root = getRoot(element);
	return cascade.summary.siblingRuleIndexes.get(
		isShadowRoot(root) ? root : cascade.document,
	) ?? cascade.summary.uaSiblingRuleIndex;
}

function getOrCreateSiblingRuleIndex(
	cascade: Cascade,
	scope: Node | undefined,
): SiblingRuleIndex {
	const key = scope ?? cascade.document;
	let index = cascade.summary.siblingRuleIndexes.get(key);
	if (index === undefined) {
		const ua = cascade.summary.uaSiblingRuleIndex;
		index = copySiblingRuleIndex(ua);
		cascade.summary.siblingRuleIndexes.set(key, index);
	}
	return index;
}

function copySiblingRuleIndex(
	index: SiblingRuleIndex | undefined,
): SiblingRuleIndex {
	return {
		reachesSiblings: index?.reachesSiblings ?? false,
		tested: copySiblingKeys(index?.tested),
		descendants: copySiblingKeys(index?.descendants),
		unasked: copySiblingKeys(index?.unasked),
		fromEnd: copySiblingKeys(index?.fromEnd),
		lastChild: copySiblingKeys(index?.lastChild),
		structural: copySiblingKeys(index?.structural),
		anchors: copySiblingKeys(index?.anchors),
		anchorKeys: new Set(index?.anchorKeys),
		anchorsUniversal: index?.anchorsUniversal ?? false,
		anchorStates: index?.anchorStates ?? false,
		anchorsUnder: [...index?.anchorsUnder ?? []],
		anchorsFromEnd: index?.anchorsFromEnd ?? false,
		empty: copySiblingKeys(index?.empty),
		emptyBeside: copySiblingKeys(index?.emptyBeside),
	};
}

// Tag, class, id and attribute keys, of which a matching element must have at
// least one, or its parent must. For example, `.list > :not(:last-child)`
// matches only children of `.list`. `universal` is set when any element could
// match.
interface SiblingKeys {
	keys: KeySet;
	parentKeys: KeySet;
	universal: boolean;
	// Keys that an ancestor must have, for a compound that follows a descendant
	// combinator.
	ancestorKeys: KeySet;
}

// Keys written as `tag`, `.class`, `#id` and `[attribute]`, stored by kind
// without the punctuation so an element's own names can be looked up
// directly.
interface KeySet {
	tags: Record<string, true> | null;
	classes: Record<string, true> | null;
	ids: Record<string, true> | null;
	attributes: Record<string, true> | null;
	size: number;
}

function copyNames(
	names: Record<string, true> | null | undefined,
): Record<string, true> | null {
	return names ? Object.assign(Object.create(null), names) : null;
}

function copyKeySet(keys: KeySet | undefined): KeySet {
	return {
		tags: copyNames(keys?.tags),
		classes: copyNames(keys?.classes),
		ids: copyNames(keys?.ids),
		attributes: copyNames(keys?.attributes),
		size: keys?.size ?? 0,
	};
}

function addKey(keys: KeySet, key: string): void {
	const kind = key[0];
	const field = kind === "."
		? "classes"
		: kind === "#" ? "ids" : kind === "[" ? "attributes" : "tags";
	const name = field === "tags"
		? key
		: field === "attributes" ? key.slice(1, -1) : key.slice(1);
	const names = (keys[field] ??= Object.create(null) as Record<string, true>);
	if (!names[name]) {
		names[name] = true;
		keys.size++;
	}
}

function copySiblingKeys(keys: SiblingKeys | undefined): SiblingKeys {
	return {
		keys: copyKeySet(keys?.keys),
		parentKeys: copyKeySet(keys?.parentKeys),
		universal: keys?.universal ?? false,
		ancestorKeys: copyKeySet(keys?.ancestorKeys),
	};
}

// Whether an attribute change on the element could change what its later
// siblings match. Only a class, id or attribute named by a compound before a
// sibling combinator matters: `.on ~ .light` depends on `on`, and
// `summary:first-of-type` on no attribute.
function changeReachesLaterSiblings(
	cascade: Cascade,
	index: SiblingRuleIndex | undefined,
	element: Element,
	attributeName: string,
	oldValue: string | null,
	classes: readonly string[],
): boolean {
	if (index === undefined || !index.reachesSiblings) {
		return false;
	}
	if (
		index.anchorsUniversal ||
		(index.anchorStates && CSSValues.isStateAttribute(attributeName))
	) {
		return true;
	}
	if (index.anchorsUnder.length > 0) {
		const filter = getAncestorFilter(cascade, element);
		if (index.anchorsUnder.some((bits) => hasFilterBits(filter, bits))) {
			return true;
		}
	}
	const keys = index.anchorKeys;
	if (attributeName === "class") {
		// `[class*="on"] ~ p` reads every class.
		return keys.has("[class]") ||
			classes.some((token) => keys.has(`.${token}`));
	}
	if (attributeName === "id") {
		const id = getAttributeValue(element, "id");
		return (oldValue !== null && keys.has(`#${oldValue}`)) ||
			(id !== null && keys.has(`#${id}`)) ||
			keys.has("[id]");
	}
	const local = attributeName.slice(attributeName.indexOf(":") + 1);
	return keys.has(`[${local}]`) || keys.has(`[${toASCIILowercase(local)}]`);
}

// Whether a compound described by the keys could match the element as a child
// of `parent`. Pass `parent` if a batch has since moved the element.
function namesSibling(
	keys: SiblingKeys,
	element: Element,
	parent: Element | null = getElementAbove(element),
): boolean {
	if (keys.universal || hasKey(keys.keys, element)) {
		return true;
	}
	return parent !== null && namesUnder(keys, parent);
}

// Returns the parent element, or the host for a top-level element of a shadow
// tree, which a :host compound can match.
function getElementAbove(element: Element): Element | null {
	const parent = element.parentNode as Node | null;
	return parent !== null && isShadowRoot(parent)
		? parent.host as Element
		: getParentElement(element);
}

// Whether the keys could name a child of `parent` through the parent or
// its ancestors.
function namesUnder(keys: SiblingKeys, parent: Element): boolean {
	if (keys.parentKeys.size > 0 && hasKey(keys.parentKeys, parent)) {
		return true;
	}
	if (keys.ancestorKeys.size > 0) {
		for (
			let ancestor: Element | null = parent;
			ancestor !== null;
			ancestor = getElementAbove(ancestor)
		) {
			if (hasKey(keys.ancestorKeys, ancestor)) {
				return true;
			}
		}
	}
	return false;
}

function hasKey(keys: KeySet, element: Element): boolean {
	if (keys.size === 0) {
		return false;
	}
	// A foreign element's names keep their case, and the keys are lowercase.
	const tag = getLocalName(element);
	if (keys.tags?.[tag] || keys.tags?.[toASCIILowercase(tag)]) {
		return true;
	}
	if (keys.classes !== null) {
		for (const name of getClassTokens(element)) {
			if (keys.classes[name]) {
				return true;
			}
		}
	}
	if (keys.ids !== null) {
		const id = getAttributeValue(element, "id");
		if (id !== null && keys.ids[id]) {
			return true;
		}
	}
	if (keys.attributes !== null) {
		const attributes = getAttributeList(element);
		for (let index = 0; index < attributes.length; index++) {
			if (keys.attributes[toASCIILowercase(attributes[index].localName)]) {
				return true;
			}
		}
	}
	return false;
}

/**
 * How a control is drawn (css-ui-4 §7.2). "native" is the default sheet's
 * look, "primitive" is the result of appearance: none, and "devolved" is a
 * control that the page gave its own border or background. Functions return
 * null for an element that isn't a control.
 */
type UsedAppearance = "native" | "devolved" | "primitive";

// Returns whether a control that can have a native appearance (HTML §15.5.1)
// loses it when the page sets a border or background, or null for other
// elements. In HTML, meter and progress devolve too. Here they keep their
// bars until appearance: none, as a checkbox keeps its mark.
function getWidgetKind(element: Element): "devolves" | "keeps" | null {
	if (getNamespace(element) !== HTML_NAMESPACE) {
		return null;
	}
	switch (getLocalName(element)) {
		case "button":
		case "select":
		case "textarea":
			return "devolves";
		case "meter":
		case "progress":
			return "keeps";
		case "input": {
			const type = toASCIILowercase(getAttributeValue(element, "type") ?? "");
			return type === "checkbox" || type === "radio" || type === "range"
				? "keeps"
				: "devolves";
		}
		default:
			return null;
	}
}

function isButton(element: Element): boolean {
	return getLocalName(element) === "button" ||
		/^(?:button|reset|submit)$/i.test(getAttributeValue(element, "type") ?? "");
}

// css-ui-4 §7.2.1. A block holds a shorthand, `all` included, as the
// longhands it sets.
const APPEARANCE_DISABLING = new Set([
	"background-color",
	"background-image",
	"background-attachment",
	"background-position",
	"background-position-x",
	"background-position-y",
	"background-clip",
	"background-origin",
	"background-size",
	"border-image-source",
	"border-image-slice",
	"border-image-width",
	"border-image-outset",
	"border-image-repeat",
	"border-top-left-radius",
	"border-top-right-radius",
	"border-bottom-right-radius",
	"border-bottom-left-radius",
	"border-start-start-radius",
	"border-start-end-radius",
	"border-end-start-radius",
	"border-end-end-radius",
]);
for (
	const side of [
		"top",
		"right",
		"bottom",
		"left",
		"block-start",
		"block-end",
		"inline-start",
		"inline-end",
	]
) {
	for (const part of ["color", "style", "width"]) {
		APPEARANCE_DISABLING.add(`border-${side}-${part}`);
	}
}

const NOT_DISABLING = 0;
const DISABLING = 1;
const DISABLING_WITH_REVERT = 2;
const disablingBlocks = new WeakMap<object, number>();

function getBlockDisabling(block: CSSValues.DeclarationBlock): number {
	let disabling = disablingBlocks.get(block);
	if (disabling === undefined) {
		disabling = NOT_DISABLING;
		for (const name in block.declarations) {
			if (!APPEARANCE_DISABLING.has(name)) {
				continue;
			}
			if (isRevert(block.declarations[name])) {
				disabling = DISABLING_WITH_REVERT;
				break;
			}
			disabling = DISABLING;
		}
		disablingBlocks.set(block, disabling);
	}
	return disabling;
}

function isRevert(value: string): boolean {
	return value === "revert" || value === "revert-layer";
}

const INTERACTION_PSEUDO_CLASSES = new Set([
	"active",
	"focus",
	"focus-visible",
	"focus-within",
	"hover",
]);

function testsInteraction(rule: ParsedCSSRule): boolean {
	const complex = getComplex(rule);
	return complex.compounds.some((_compound, index) =>
		getCompoundRead(complex, index).tested
			.some((name) => INTERACTION_PSEUDO_CLASSES.has(name)));
}

// The buttons whose background was compared with the page's color.
const comparedButtons = new WeakSet<Element>();

// Whether the page draws a button itself. What it looks like under the
// pointer or in focus doesn't count, so its brackets never come and go as it
// is used.
function isDrawnByPage(
	cascade: Cascade,
	element: Element,
	rules: readonly CascadedRule[],
): boolean {
	const style = createComputedStyle(
		element,
		rules.filter((rule) =>
			rule.origin === "author" && !testsInteraction(rule as ParsedCSSRule)),
		null,
	);
	return stacksContent(style) ||
		(disablesNativeAppearance(rules, readInlineBlock(element)) &&
			hasEdge(cascade, element, style));
}

// Whether a button's content is laid out as a grid or a column, where the
// brackets would take a place of their own.
function stacksContent(style: ComputedStyleSlots): boolean {
	const display = style.computedValue("display");
	return display === "grid" ||
		display === "inline-grid" ||
		((display === "flex" || display === "inline-flex") &&
			style.computedValue("flex-direction").startsWith("column"));
}

// Whether a button has a border, or a background other than the page's own.
// Without one, its label would look like plain text.
function hasEdge(
	cascade: Cascade,
	element: Element,
	style: ComputedStyleSlots,
): boolean {
	for (const side of ["top", "right", "bottom", "left"]) {
		const line = style.computedValue(`border-${side}-style`);
		if (
			line !== "" &&
			line !== "none" &&
			line !== "hidden" &&
			CSSValues.parsePixels(style.computedValue(`border-${side}-width`)) !== 0
		) {
			return true;
		}
	}
	const image = style.computedValue("background-image");
	if (image !== "" && image !== "none") {
		return true;
	}
	const color = style.computedValue("background-color");
	if (CSSValues.isTransparentColor(color)) {
		return false;
	}
	recheckPageColor(cascade);
	const page = cascade.comparedPageColor = getPageColor(cascade);
	comparedButtons.add(element);
	if (CSSValues.isCanvasColor(color) && CSSValues.isCanvasColor(page)) {
		return false;
	}
	const own = CSSValues.parseColor(color);
	const under = CSSValues.parseColor(page);
	return own === null ||
		under === null ||
		own.color !== under.color ||
		own.alpha !== under.alpha;
}

// Returns the page's background color: the root's, or its body's if the root
// has none (css-backgrounds-3 §2.11.2).
function getPageColor(cascade: Cascade): string {
	const {documentElement, body} = cascade.document;
	for (const element of [documentElement, body] as Array<Element | null>) {
		if (element !== null) {
			const color = computedSlotsFor(cascade, element)
				.baseValue("background-color");
			if (!CSSValues.isTransparentColor(color)) {
				return color;
			}
		}
	}
	return "canvas";
}

// Restyles the buttons whose background was compared with the page's color if
// that color has changed.
function recheckPageColor(cascade: Cascade): void {
	if (
		cascade.comparedPageColor === null ||
		cascade.comparedPageColor === getPageColor(cascade)
	) {
		return;
	}
	cascade.comparedPageColor = null;
	const roots: ParentNode[] = [cascade.document, ...cascade.shadowRoots];
	for (const root of roots) {
		for (const button of root.querySelectorAll("button, input")) {
			if (comparedButtons.delete(button)) {
				cascade.usedAppearances.delete(button);
				cascade.staleAppearances.set(button, null);
			}
		}
	}
}

// Whether the page's own declarations set any property that disables native
// appearance, after revert falls back to the UA and revert-layer to the
// previous layer (css-ui-4 §7.2.1). The value itself doesn't matter.
function disablesNativeAppearance(
	rules: readonly CascadedRule[],
	inline: CSSValues.DeclarationBlock,
): boolean {
	let reverts = false;
	let disables = false;
	const blocks: Array<{block: CSSValues.DeclarationBlock; layer: number}> = [];
	for (let index = 0; index < rules.length; index++) {
		const rule = rules[index];
		if (rule.origin !== "author") {
			continue;
		}
		const disabling = getBlockDisabling(rule.block);
		if (disabling !== NOT_DISABLING) {
			disables = true;
			reverts ||= disabling === DISABLING_WITH_REVERT;
			blocks.push({block: rule.block, layer: rule.layerRank});
		}
	}
	const disabling = getBlockDisabling(inline);
	if (disabling !== NOT_DISABLING) {
		disables = true;
		reverts ||= disabling === DISABLING_WITH_REVERT;
		// A style attribute is above every layer.
		blocks.push({block: inline, layer: Infinity});
	}
	if (!disables || !reverts) {
		return disables;
	}
	// Each property's declarations, later ones winning as the rules are
	// ordered, an important one over a normal one and from the earliest
	// layer first.
	const declared = new Map<
		string,
		Array<{value: string; rank: number; layer: number; important: boolean}>
	>();
	for (let order = 0; order < blocks.length; order++) {
		const {block, layer} = blocks[order];
		for (const name in block.declarations) {
			const important = block.important?.[name] === true;
			if (!APPEARANCE_DISABLING.has(name)) {
				continue;
			}
			let list = declared.get(name);
			if (list === undefined) {
				declared.set(name, (list = []));
			}
			list.push({
				value: toASCIILowercase(block.declarations[name].trim()),
				important,
				layer,
				rank: important
					? (layer === Infinity ? 3e9 : 2e9 - layer)
					: layer === Infinity ? 1e9 : layer,
			});
		}
	}
	for (const list of declared.values()) {
		let from = list;
		while (from.length > 0) {
			let winner = from[0];
			for (let index = 1; index < from.length; index++) {
				if (from[index].rank >= winner.rank) {
					winner = from[index];
				}
			}
			if (winner.value === "revert") {
				break;
			}
			if (winner.value !== "revert-layer") {
				return true;
			}
			const {layer, important} = winner;
			from = from.filter((each) =>
				each.layer !== layer || each.important !== important);
		}
	}
	return false;
}

/**
 * Returns the appearance a control is drawn with, or null if the element
 * isn't a control.
 */
export function getUsedAppearance(element: Element): UsedAppearance | null {
	const kind = getWidgetKind(element);
	if (kind === null) {
		return null;
	}
	const cascade = getTreeCascade(element);
	if (cascade === undefined) {
		return null;
	}
	settleAbove(cascade, element);
	let used = cascade.usedAppearances.get(element);
	if (used !== undefined) {
		return used;
	}
	// A rule that tests the appearance can't take part in deciding it.
	if (cascade.resolvingAppearances.has(element)) {
		return null;
	}
	parseStylesheetsIfStale(cascade);
	// Only the UA's rules test it, and none of those sets it, so a style the
	// element already has gives the same answer. That style also holds the
	// element's presentational hints as a rule, which are no part of this.
	const style = cascade.computedStyleCache.get(element);
	let rules: readonly CascadedRule[];
	let appearance: string;
	if (
		style !== undefined && isCurrent(style) && getHintRule(element) === null
	) {
		rules = style.cssRules;
		appearance = style.computedValue("appearance");
	} else {
		cascade.resolvingAppearances.add(element);
		if (import.meta.litest) {
			if (cascade.trace !== null) {
				cascade.trace.reads?.push(element, "appearance");
			}
		}
		let matched: ParsedCSSRule[];
		try {
			matched = getMatchingRules(cascade, element);
		} finally {
			cascade.resolvingAppearances.delete(element);
			if (import.meta.litest) {
				if (cascade.trace !== null) {
					cascade.trace.reads?.push(element, "appearance read");
				}
			}
		}
		const read = (): string => createComputedStyle(element, matched, null)
			.computedValue("appearance");
		appearance = isInRealm(null) ? read() : runInRealm(null, read);
		rules = matched;
	}
	// An empty button keeps its brackets, as an image the terminal can't draw
	// keeps its alt text.
	used = appearance === "none"
		? "primitive"
		: kind === "devolves" &&
				!isBlankButton(element) &&
				(isButton(element)
					? isDrawnByPage(cascade, element, rules)
					: disablesNativeAppearance(rules, readInlineBlock(element)))
		? "devolved"
		: "native";
	cascade.usedAppearances.set(element, used);
	if (isBlankButton(element)) {
		blankAppearances.add(element);
	} else {
		blankAppearances.delete(element);
	}
	return used;
}

setUsedAppearanceReader(getUsedAppearance);

// What the terminal paints. A page rule that tests focus and sets one of
// these shows the focus itself. A box-shadow ring, a transform or an
// opacity is not drawn, so a page that shows focus only by those keeps
// the outline.
const FOCUS_PAINTED =
	/^(?:color|background(?:-color|-image)?|border(?:-[a-z-]+)?|outline(?:-[a-z-]+)?|text-decoration(?:-[a-z-]+)?|font-weight|font-style)$/;

const FOCUS_PSEUDO_CLASSES =
	new Set(["focus", "focus-visible", "focus-within"]);

// Whether a rule's selector tests focus, and its block sets something the
// terminal paints.
const showsFocus = new WeakMap<ParsedCSSRule, boolean>();

function ruleShowsFocus(rule: ParsedCSSRule): boolean {
	let shows = showsFocus.get(rule);
	if (shows === undefined) {
		const complex = getComplex(rule);
		shows =
			complex.pseudoElement === null &&
			complex.compounds.some((_compound, index) =>
				getCompoundRead(complex, index).tested
					.some((name) => FOCUS_PSEUDO_CLASSES.has(name))) &&
			Object.keys(rule.block.declarations)
				.some((property) => FOCUS_PAINTED.test(property));
		showsFocus.set(rule, shows);
	}
	return shows;
}

const checkingFocusStyle = new Set<Element>();

/**
 * Whether a page rule that tests focus matches the element and sets something
 * the terminal can paint. If so, the page shows focus itself and the default
 * sheet's outline is dropped.
 */
function hasPageFocusStyle(element: Element): boolean {
	const cascade = getTreeCascade(element);
	if (cascade === undefined || checkingFocusStyle.has(element)) {
		return false;
	}
	parseStylesheetsIfStale(cascade);
	const root = getRoot(element);
	const host = isShadowRoot(root) ? root.host : null;
	checkingFocusStyle.add(element);
	try {
		const {rules} = getCandidateRules(cascade, element, host);
		for (const rule of rules) {
			if (
				rule.origin === "author" &&
				ruleShowsFocus(rule) &&
				isRuleMatch(element, rule, root as unknown as Node)
			) {
				return true;
			}
		}
		return false;
	} finally {
		checkingFocusStyle.delete(element);
	}
}

setPageFocusStyleReader(hasPageFocusStyle);

const WIDGET_SELECTOR = "button, input, select, textarea, meter, progress";

// Restyles controls whose used appearance changed, since different rules then
// apply to the control, its pseudo-elements and its inner parts. A background
// from the page looks like a paint-only change, but it can move boxes by
// removing the control's brackets.
function settleAppearances(cascade: Cascade): void {
	recheckPageColor(cascade);
	const before = cascade.appearancesBefore;
	if (before === null && cascade.staleAppearances.size === 0) {
		return;
	}
	const stale = [...cascade.staleAppearances];
	cascade.staleAppearances.clear();
	cascade.appearancesBefore = null;
	// The first layout builds every box from the styles as they are.
	if (!cascade.layout.built) {
		return;
	}
	if (before !== null) {
		const roots: ParentNode[] = [cascade.document, ...cascade.shadowRoots];
		for (const root of roots) {
			for (const control of root.querySelectorAll(WIDGET_SELECTOR)) {
				const was = before.get(control);
				if (was !== undefined) {
					stale.push([control, was]);
				}
			}
		}
	}
	for (const [control, was] of stale) {
		if (!control.isConnected || getUsedAppearance(control) === was) {
			continue;
		}
		markStale(cascade, control);
		attachPseudoElementsToElement(cascade, control);
		const shadow = getShadowRoot(control);
		if (shadow !== null) {
			for (const part of shadow.querySelectorAll("*")) {
				markStale(cascade, part);
				attachPseudoElementsToElement(cascade, part);
			}
		}
		cascade.layout.invalidateFrame();
	}
}

function markStale(
	cascade: Cascade,
	element: Element,
	notifyLayout = true,
): void {
	if (!cascade.unstyledArrivals?.has(element)) {
		restyleParts(cascade, element);
		markStaleAlone(cascade, element, notifyLayout);
	}
}

// Marks the element's style to be dropped before its next read, even if its
// rules turn out the same. Layout, paint and the counters are notified now.
// This leaves out the element's parts, for a caller that marks everything in
// its shadow tree too.
function markStaleAlone(
	cascade: Cascade,
	element: Element,
	notifyLayout: boolean,
): void {
	dropPseudoDeclared(cascade, element);
	const style = cascade.computedStyleCache.get(element);
	// During a layout pass, drop the style now, since layout has already read
	// it.
	if (style === undefined || cascade.layout.inPass) {
		if (import.meta.litest) {
			cascade.replacing++;
		}
		try {
			dropStyle(cascade, element, notifyLayout);
		} finally {
			if (import.meta.litest) {
				cascade.replacing--;
			}
		}
		return;
	}
	if (notifyLayout) {
		cascade.layout.styleInvalidated(element);
	}
	if (import.meta.litest) {
		if (cascade.trace !== null) {
			cascade.trace.restyled.add(element);
		}
	}
	recordRestyle(
		cascade,
		element,
		style,
		cascade.pseudoElementStyleCache.has(element),
	);
	const waiting = cascade.unsettled.get(element);
	if (waiting === undefined) {
		cascade.clearAbove = null;
		cascade.unsettled.set(element, {
			since: getChangeRevision(cascade),
			under: false,
			stale: true,
			notified: notifyLayout,
			notifyLayout,
			boxes: false,
		});
	} else {
		waiting.stale = true;
		waiting.notified ||= notifyLayout;
		waiting.notifyLayout ||= notifyLayout;
	}
	cascade.hasResults = null;
	forgetElementCounts(cascade, element);
	cascade.listNumberings.delete(element);
	const parent = getParentNode(element as unknown as DOMNode);
	if (parent !== null) {
		cascade.listNumberings.delete(parent as unknown as ListParent);
	}
	noteRestyledCounters(cascade, element);
}

function dropStyle(
	cascade: Cascade,
	element: Element,
	notifyLayout = true,
): void {
	if (import.meta.litest) {
		if (cascade.replacing === 0) {
			throw createInvariantError(
				`A style was dropped outside a replacement: <${
					getLocalName(element)
				}>`,
			);
		}
		// A stale style was already counted when it was marked.
		if (
			cascade.trace !== null &&
			cascade.computedStyleCache.has(element) &&
			!cascade.unsettled.get(element)?.stale
		) {
			cascade.trace.restyled.add(element);
		}
	}
	// Layout was already notified of a stale style when it was marked, and the
	// :has() results were dropped.
	let notified = false;
	const waiting = cascade.unsettled.get(element);
	if (waiting === undefined || !waiting.stale) {
		cascade.hasResults = null;
	} else {
		notified = waiting.notified;
		if (waiting.under) {
			waiting.stale = false;
		} else {
			cascade.unsettled.delete(element);
		}
	}
	// Layout measured the element under the style being dropped, and is
	// told unless the caller knows nothing layout reads changed.
	if (notifyLayout && !notified) {
		cascade.layout.styleInvalidated(element);
	}
	// An author may still hold this computed style object, so mark it as out of
	// date as well as removing it from the cache.
	const dropped = cascade.computedStyleCache.get(element);
	recordRestyle(
		cascade,
		element,
		dropped,
		cascade.pseudoElementStyleCache.has(element),
	);
	cascade.computedStyleCache.delete(element);
	if (dropped) {
		dropped.era = 0;
		storeTransitionFallback(cascade, element, "", dropped, dropped.resolved);
	}
	const appearance = cascade.usedAppearances.get(element);
	if (appearance !== undefined) {
		cascade.usedAppearances.delete(element);
		if (!cascade.staleAppearances.has(element)) {
			cascade.staleAppearances.set(element, appearance);
		}
	}
	dropPseudoStyles(cascade, element);
	forgetElementCounts(cascade, element);
	cascade.listNumberings.delete(element);
	const list = getParentNode(element as unknown as DOMNode);
	if (list !== null) {
		cascade.listNumberings.delete(list as unknown as ListParent);
	}
	const parent = getParentElement(element);
	if (parent) {
		// A list's gutter is as wide as its items' markers, which a restyle
		// of an item can change where a rule styles them.
		if (
			(notifyLayout || notified) &&
			cascade.summary.markerRulesExist &&
			isListElement(parent) &&
			cascade.computedStyleCache.has(parent)
		) {
			dropStyle(cascade, parent);
		}
	}
	noteRestyledCounters(cascade, element);
}

// Properties the painter reads and layout never does. A rule declaring
// only these moves nothing when it starts or stops matching. A border's color
// is not one, as a transparent border takes no cells.
const PAINT_ONLY_PROPERTIES = new Set([
	"color",
	"background",
	"background-color",
	"background-image",
	"background-position",
	"background-position-x",
	"background-position-y",
	"background-repeat",
	"background-size",
	"background-attachment",
	"background-clip",
	"background-origin",
	"outline",
	"outline-color",
	"outline-style",
	"outline-width",
	"outline-offset",
	"text-decoration",
	"text-decoration-line",
	"text-decoration-color",
	"text-decoration-style",
	"text-decoration-thickness",
	"font-weight",
	"font-style",
	"caret-color",
	"accent-color",
	"cursor",
	"visibility",
	"opacity",
	"user-select",
	"pointer-events",
]);

function isPaintOnlyProperty(property: string): boolean {
	return PAINT_ONLY_PROPERTIES.has(property);
}

// The properties two style attributes declare differently.
function getChangedDeclarations(before: string, after: string): string[] {
	const read = (text: string): Map<string, string> => {
		const values = new Map<string, string>();
		for (const declaration of CSSValues.parseDeclarationText(text)) {
			values.set(
				declaration.name,
				`${declaration.value}${declaration.important ? "!" : ""}`,
			);
		}
		return values;
	};
	const was = read(before);
	const now = read(after);
	return [...new Set([...was.keys(), ...now.keys()])].filter((property) =>
		was.get(property) !== now.get(property));
}

// Whether every rule an attribute change can turn on or off declares only
// paint properties, and so does what it changes in a style attribute. A key
// no rule tests changes nothing.
function isPaintOnlyChange(
	cascade: Cascade,
	element: Element,
	name: string,
	oldValue: string | null,
	declared: readonly string[],
	classes: readonly string[],
): boolean {
	if (
		!declared.every(isPaintOnlyProperty) ||
		// Any rule can test :read-write, which this sets on what is inside too.
		name === "contenteditable" ||
		isLayoutHintAttribute(element, name) ||
		(cascade.summary.reachingStates && CSSValues.isStateAttribute(name))
	) {
		return false;
	}
	if (cascade.summary.keysBeyondPaint.has(`[${name}]`)) {
		return false;
	}
	if (name === "class") {
		return classes.every((token) =>
			!cascade.summary.keysBeyondPaint.has(`.${token}`));
	} else if (name === "id") {
		const id = getAttributeValue(element, "id");
		return idPaintsOnly(cascade, oldValue) && idPaintsOnly(cascade, id);
	}
	return true;
}

function idPaintsOnly(cascade: Cascade, id: string | null): boolean {
	return id === null ||
		id === "" ||
		!cascade.summary.keysBeyondPaint.has(`#${id}`);
}

// The list's padding-left is a function of its items' markers and
// their ordinals. Only the NEAREST list is affected. See
// mutationChangesListItems for why this lives in the cascade.
function invalidateEnclosingList(
	cascade: Cascade,
	mutation: MutationRecord,
): void {
	const target = mutation.target;
	let element: Element | null =
		getNodeType(target) ===
		cascade.window.Node.ELEMENT_NODE
			? (target as Element)
			: getParentElement(target);

	for (; element; element = getParentElement(element)) {
		if (!isListElement(element)) {
			continue;
		}
		if (!couldChangeMarkers(element, mutation)) {
			return;
		}

		markStale(cascade, element);
		cascade.layout.invalidate(element);
		for (const item of Array.from(element.children)) {
			markStale(cascade, item);
		}
		return;
	}
}

// Updates the numbers of the items whose markers are inside, which are text.
// Outside markers are read when they are painted.
function renumberMarkers(cascade: Cascade, parent: ListParent | null): void {
	if (parent === null || !cascade.markerParents?.has(parent)) {
		return;
	}
	for (
		let item = parent.firstElementChild;
		item !== null;
		item = item.nextElementSibling
	) {
		if (pseudoElement(item, "::marker") !== null) {
			attachMarkerToElement(cascade, item);
		}
	}
}

// An element that starts or stops being a list item renumbers those after it.
function renumberIfChanged(cascade: Cascade, parent: ListParent | null): void {
	const last = parent === null ? undefined : cascade.markerParents?.get(parent);
	if (last === undefined) {
		return;
	}
	const now = getListNumbering(parent!);
	if (now === last) {
		return;
	}
	cascade.markerParents!.set(parent!, now);
	if (
		now.items.length !== last.items.length ||
		now.items.some((item) => now.ordinals.get(item) !== last.ordinals.get(item))
	) {
		renumberMarkers(cascade, parent);
	}
}

// Whether the change can affect a list's markers, and so its gutter: an item
// has a marker, or an added or removed node has or could have one. A list of
// results styled as blocks has none to renumber, and restyling all of it for
// each added item made a page drop frames.
function couldChangeMarkers(list: Element, mutation: MutationRecord): boolean {
	for (const item of list.children) {
		if (pseudoElement(item, "::marker") !== null) {
			return true;
		}
	}
	for (const nodes of [getAddedNodes(mutation), getRemovedNodes(mutation)]) {
		for (const node of nodes) {
			if (getNodeType(node) !== ELEMENT_NODE) {
				continue;
			}
			const element = node as Element;
			if (
				pseudoElement(element, "::marker") !== null ||
				holdsElement(element as unknown as DOMNode, "li") ||
				(element.isConnected &&
					CSSValues.mentions(getComputedValue(element, "display"), "list-item"))
			) {
				return true;
			}
		}
	}
	return false;
}

// Every style cached against the previous rule set is dropped. A
// declaration built before this parse was resolved against rules that
// no longer describe the cascade, and nothing else would tell it.
function parseStylesheets(cascade: Cascade): void {
	// Materializing a sheet's rules notifies the sheet once per rule, and
	// each notification asked for a parse from inside this one. The parse
	// under way reads those rules itself.
	if (cascade.parsing) {
		return;
	}
	cascade.parsing = true;
	try {
		parseStylesheetsNow(cascade);
	} finally {
		cascade.parsing = false;
	}
}

function parseStylesheetsNow(cascade: Cascade): void {
	shareSheetTrees(() => parseAllStylesheets(cascade));
}

const rankedLayers = new WeakMap<Cascade, string>();

function parseAllStylesheets(cascade: Cascade): void {
	const document = cascade.document;
	cascade.parsedRules = [];
	cascade.trees = new Map();
	treesChanged(cascade);
	cascade.scopedTrees = new WeakSet();
	rankedLayers.delete(cascade);
	cascade.summary = createRuleSummary();
	cascade.sharedRoot = new Map();
	cascade.passedTokens = new Map();
	cascade.pseudoRulesByType = new Map();
	cascade.pseudoSubjects = null;
	forgetHasAnswers(cascade);
	cascade.stylesheetsDirty = false;
	cascade.appendedRules = [];
	cascade.ruleOrders = new WeakMap();
	cascade.lastOrder = 0;
	cascade.layerPaths = new Map();
	cascade.anonymousLayers = 0;
	cascade.registrations = null;
	takeStyleTrees(document as unknown as DOMDocument);

	// Origin ordering, not source order, keeps the UA sheet beneath every
	// author rule.
	readingOtherUASheet = !hasOwnUASheet(cascade);
	try {
		parseStyleSheet(
			cascade,
			getUserAgentSheet(cascade.userAgentStyles),
			undefined,
			true,
		);
	} finally {
		readingOtherUASheet = false;
	}
	parseStyleSheet(
		cascade,
		getSharedUASheet(UA_CONTROL_STYLES),
		undefined,
		true,
	);
	const uaIndex = cascade.summary.siblingRuleIndexes.get(document);
	if (uaIndex !== undefined) {
		cascade.summary.uaSiblingRuleIndex = copySiblingRuleIndex(uaIndex);
	}

	cascade.documentSheets = getDocumentStyleSheets(document);
	for (const sheet of cascade.documentSheets) {
		parseDocumentSheet(cascade, sheet);
	}
	// Every root's sheets are read below.
	cascade.rootsPending = null;

	// Disconnected roots parse too. attach-populate-connect is the standard
	// order, and a scope-gated rule matches nothing until its tree renders.
	for (const root of cascade.shadowRoots) {
		parseRootSheets(cascade, root);
	}

	rankRules(cascade, 0);
	sortRulesForCascade(cascade);
	dropCache(cascade);
	cascade.boxesPredateParse = cascade.layout.built;
	// Only now, because invalidated layout re-derives boxes by asking the
	// cascade for display, and the result must come from the rules just
	// parsed.
	cascade.layout.invalidate();
	attachPseudoElements(cascade);
}

// Sorts the document's rules into cascade order and drops their index, with
// the lists of candidates. Trees' rules are sorted among those.
function sortRulesForCascade(cascade: Cascade, compare = compareRules): void {
	cascade.parsedRules.sort(compare);
	cascade.ruleIndex = null;
	fileRulesByPseudoElement(cascade);
}

// Merges the rules from `start` on into the earlier ones, which are already
// sorted and keep their ranks. Only the new rules are sorted. Each goes after
// any earlier rule it ties with.
function fileFreshRules(
	cascade: Cascade,
	start: number,
	compare = compareRules,
): void {
	const rules = cascade.parsedRules;
	const fresh = rules.slice(start).sort(compare);
	const {merged, at} = mergeRules(rules, start, fresh, compare);
	const index = cascade.ruleIndex;
	if (index !== null && index.rules === rules && index.length === start) {
		shiftRuleIndex(index, merged, fresh, at);
	}
	cascade.parsedRules = merged;
	filePseudoRules(cascade, fresh, compare);
}

// Merges sorted new rules into the first `length` of a sorted list, each after
// every rule it ties with. `at` holds the old index each goes before.
function mergeRules(
	old: readonly ParsedCSSRule[],
	length: number,
	fresh: readonly ParsedCSSRule[],
	compare: (a: ParsedCSSRule, b: ParsedCSSRule) => number,
): {merged: ParsedCSSRule[]; at: Int32Array} {
	const merged: ParsedCSSRule[] = [];
	const at = new Int32Array(fresh.length);
	let taken = 0;
	for (let order = 0; order < fresh.length; order++) {
		let low = taken;
		let high = length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (compare(old[middle], fresh[order]) <= 0) {
				low = middle + 1;
			} else {
				high = middle;
			}
		}
		while (taken < low) {
			merged.push(old[taken++]);
		}
		at[order] = low;
		merged.push(fresh[order]);
	}
	while (taken < length) {
		merged.push(old[taken++]);
	}
	return {merged, at};
}

// Merges new pseudo-element rules into the lists they belong to, in cascade
// order.
function filePseudoRules(
	cascade: Cascade,
	fresh: readonly ParsedCSSRule[],
	compare: (a: ParsedCSSRule, b: ParsedCSSRule) => number,
): void {
	const freshByType = new Map<string, ParsedCSSRule[]>();
	for (const rule of fresh) {
		if (getPseudoElement(rule) !== undefined) {
			addToType(freshByType, rule);
		}
	}
	for (const [type, added] of freshByType) {
		const old = cascade.pseudoRulesByType.get(type) ?? [];
		cascade.pseudoRulesByType.set(
			type,
			mergeRules(old, old.length, added, compare).merged,
		);
	}
}

// Ranks the rules by layer. Returns whether an already ranked rule moved,
// which happens when a new layer falls between old ones. The new rules are
// the document's from `start` on and those of the `fresh` trees.
function rankRules(
	cascade: Cascade,
	start: number,
	fresh: readonly TreeRules[] = [],
): boolean {
	const layerRanks = rankLayers(cascade);
	// If the layers are the same as last time, the earlier rules keep their
	// ranks.
	const layers = [...cascade.layerPaths.keys()].join("\0\0");
	const same = rankedLayers.get(cascade) === layers;
	rankedLayers.set(cascade, layers);
	let moved = false;
	const rank = (
		rules: readonly ParsedCSSRule[],
		from: number,
		old: number,
	): void => {
		for (let index = from; index < rules.length; index++) {
			const rule = rules[index];
			const rank = rule.layer === null
				? cascade.unlayeredRank
				: (layerRanks.get(rule.layer) ?? cascade.unlayeredRank);
			if (index < old && rule.layerRank !== rank) {
				moved = true;
			}
			rule.layerRank = rank;
		}
	};
	rank(cascade.parsedRules, same ? start : 0, start);
	if (same) {
		for (const {kept} of fresh) {
			for (const sheet of kept.sheets) {
				if (!sheet.ranked) {
					rank(sheet.rules, 0, 0);
					sheet.ranked = true;
				}
			}
		}
		return false;
	}
	for (const sheet of getTreeSheets(cascade)) {
		rank(sheet.rules, 0, sheet.ranked ? sheet.rules.length : 0);
		sheet.ranked = true;
	}
	for (const tree of cascade.trees.values()) {
		for (const [rule, scoped] of tree.scoped ?? []) {
			scoped.layerRank = rule.layerRank;
		}
	}
	return moved;
}

// Files the document's pseudo-element rules again, in cascade order.
function fileRulesByPseudoElement(cascade: Cascade): void {
	cascade.pseudoRulesByType = new Map();
	for (const rule of cascade.parsedRules) {
		if (getPseudoElement(rule) !== undefined) {
			addToType(cascade.pseudoRulesByType, rule);
		}
	}
}

// Declares a layer and every layer its name nests it inside.
function declareLayer(
	cascade: Cascade,
	outer: string | null,
	names: readonly string[],
): string {
	let path = outer ?? "";
	for (const name of names) {
		const above = path;
		path = above === "" ? name : `${above}\0${name}`;
		if (!cascade.layerPaths.has(path)) {
			cascade.layerPaths.set(path, above);
		}
	}
	return path;
}

// A layer's OWN rules sort after every layer nested inside it, the same
// relation unlayered rules have to layers, one level down. The important
// cascade reads the same order backwards.
function rankLayers(cascade: Cascade): Map<string, number> {
	const nested = new Map<string, string[]>();
	for (const [path, outer] of cascade.layerPaths) {
		const siblings = nested.get(outer);
		if (siblings) {
			siblings.push(path);
		} else {
			nested.set(outer, [path]);
		}
	}
	const ranks = new Map<string, number>();
	let next = 0;
	const rank = (path: string): void => {
		for (const inner of nested.get(path) ?? []) {
			rank(inner);
		}
		if (path !== "") {
			ranks.set(path, next++);
		}
	};
	rank("");
	cascade.unlayeredRank = next;
	return ranks;
}

// Evaluates a media query and records the result.
function readMedia(cascade: Cascade, text: string): boolean {
	const matches = cascade.mediaQueryMatches(text);
	cascade.mediaResults.set(text, matches);
	return matches;
}

function parseStyleSheet(
	cascade: Cascade,
	container: CSSStyleSheet | CSSGroupingRule,
	scope?: Node,
	uaOrigin?: boolean,
	context: CSSValues.RuleContext = UNCONDITIONAL,
	parent?: string,
): void {
	if (implementsInterface(container, CSSStyleSheet)) {
		if (container.disabled) {
			return;
		}
		if (!readMedia(cascade, container.media.mediaText)) {
			return;
		}
	}
	for (const rule of getChildRules(container)) {
		parseRule(cascade, rule, scope, uaOrigin, context, parent);
	}
}

// css-properties-values-api-1 §2: the syntax and whether it inherits are
// required, and so is an initial value unless the syntax takes anything.
function isValidRegistration(rule: CSSPropertyRule): boolean {
	const {style} = _(rule);
	const inherits = style.getPropertyValue("inherits");
	return (inherits === "true" || inherits === "false") &&
		rule.syntax !== "" &&
		(rule.initialValue !== null || /^["']\*["']$/.test(rule.syntax));
}

// Returns the @property rule for a custom property, or null if it has none.
function getRegistration(
	slots: Slots<StyleDeclaration>,
	property: string,
): CSSPropertyRule | null {
	if (!property.startsWith("--")) {
		return null;
	}
	const cascade = slots.cascade ?? getTreeCascade(slots.element);
	const registrations = cascade?.registrations ?? null;
	return registrations === null ? null : registrations.get(property) ?? null;
}

// A disabled sheet, or a @media or @supports whose condition fails,
// contributes nothing. A grouping rule with no branch here still contributes
// its rules, because an author can see a rule that applies too widely but
// not one that is missing.
function parseRule(
	cascade: Cascade,
	rule: CSSRule,
	scope: Node | undefined,
	uaOrigin: boolean | undefined,
	context: CSSValues.RuleContext,
	// The selectors of the style rule this one is nested in.
	parent?: string,
): void {
	if (rule instanceof CSSNestedDeclarations) {
		if (parent !== undefined) {
			const block = getDeclarationBlock(rule.style);
			const namespaces = getSheetNamespaces(rule.parentStyleSheet);
			for (const selector of CSSValues.splitCommaList(parent)) {
				parseSelector(
					cascade,
					selector,
					block,
					scope,
					uaOrigin,
					namespaces,
					context,
				);
			}
		}
	} else if (implementsInterface(rule, CSSStyleRule)) {
		parseStyleRule(cascade, rule, scope, uaOrigin, context, parent);
	} else if (implementsInterface(rule, CSSMediaRule)) {
		if (readMedia(cascade, rule.conditionText)) {
			parseStyleSheet(cascade, rule, scope, uaOrigin, context, parent);
		}
	} else if (implementsInterface(rule, CSSSupportsRule)) {
		if (supportsRuleMatches(rule)) {
			parseStyleSheet(cascade, rule, scope, uaOrigin, context, parent);
		}
	} else if (implementsInterface(rule, CSSPropertyRule)) {
		if (scope === undefined && isValidRegistration(rule)) {
			(cascade.registrations ??= new Map()).set(rule.name, rule);
		}
	} else if (implementsInterface(rule, CSSLayerStatementRule)) {
		// `@layer a, b;` declares layer order and nothing else.
		for (const name of rule.nameList) {
			declareLayer(cascade, context.layer, CSSValues.splitLayerName(name));
		}
	} else if (implementsInterface(rule, CSSLayerBlockRule)) {
		// An unnamed block opens a layer nothing else can name or reach.
		const names = rule.name
			? CSSValues.splitLayerName(rule.name)
			: [`\0${cascade.anonymousLayers++}`];
		const layer = declareLayer(cascade, context.layer, names);
		parseStyleSheet(
			cascade,
			rule,
			scope,
			uaOrigin,
			{...context, layer},
			parent,
		);
	} else if (implementsInterface(rule, CSSScopeRule)) {
		parseStyleSheet(cascade, rule, scope, uaOrigin, {
			...context,
			scopes: [...context.scopes, readScopeCondition(rule)],
		});
	} else if (implementsInterface(rule, CSSStartingStyleRule)) {
		// `@starting-style` declares the style a transition starts from, which
		// isn't implemented. Its rules would apply permanently, so they are
		// skipped.
		return;
	} else if (
		implementsInterface(rule, CSSGroupingRule) && parent === undefined
	) {
		// @container. Its condition isn't evaluated.
		parseStyleSheet(cascade, rule, scope, uaOrigin, context);
	}
}

export function setReducedMotion(
	document: globalThis.Document,
	reduce: boolean,
): void {
	if (reduce) {
		reducedMotionDocuments.add(document);
	} else {
		reducedMotionDocuments.delete(document);
	}
}

/**
 * The used color scheme (CSS Color Adjust 1 §2.2): the preferred one if
 * `color-scheme` supports it, else the one it does support, and light where
 * it names neither, as `normal` does.
 */
export function toUsedColorScheme(
	colorScheme: string,
	document: globalThis.Document | null,
): "light" | "dark" {
	const schemes = CSSValues.splitComponents(colorScheme);
	const light = schemes.includes("light");
	const dark = schemes.includes("dark");
	if (light && dark) {
		return getColorScheme(document);
	}
	return dark ? "dark" : "light";
}

function getTerminalBackground(
	document: globalThis.Document | null,
): number | null {
	return getDocumentExchange(document)?.terminalBackground ?? null;
}

// Returns the background color behind a field: the nearest opaque one painted
// by an ancestor, or null if it is the terminal's own.
function getFieldBackdrop(element: Element): number | null {
	for (
		let ancestor = flatParentElement(element);
		ancestor !== null;
		ancestor = flatParentElement(ancestor)
	) {
		const value = getComputedValue(ancestor, "background-color");
		if (CSSValues.isCanvasColor(value)) {
			return null;
		}
		const parsed = CSSValues.parseColor(value);
		if (parsed !== null && parsed.alpha === 1) {
			return parsed.color;
		}
	}
	return null;
}

/**
 * Returns the color Field paints behind this element: the background behind
 * it, shifted a little lighter if dark or darker if light. A page's
 * background is treated the same as the terminal's.
 */
export function getFieldBackground(element: Element, ansi?: boolean): number {
	const document = element.ownerDocument;
	return CSSValues.getFieldShade(
		getColorScheme(document),
		getFieldBackdrop(element) ?? getTerminalBackground(document),
		ansi ?? getDocumentExchange(document)?.framebuffer.colorDepth === "ansi",
	);
}

function readScopeCondition(rule: CSSScopeRule): CSSValues.ScopeCondition {
	const namespaces = getSheetNamespaces(rule.parentStyleSheet);
	const start = rule.start;
	const owner = rule.parentStyleSheet?.ownerNode ?? null;
	return {
		roots: start === null ? null : compileSelectors(start, {namespaces}),
		rootsInOuter: start === null
			? []
			: compileSelectors(start, {namespaces, relative: true}),
		limits: rule.end
			? compileSelectors(rule.end, {namespaces, relative: true})
			: [],
		owner: owner ? getParentElement(owner) : null,
	};
}

// A nested rule whose selectors are longer than this together, once resolved
// against the rules around it, is dropped with what it holds.
const MAX_NESTED_SELECTOR_LENGTH = 8192;

// `parent` is the selector list of the rule this one is nested in, which
// its own selectors are resolved against.
function parseStyleRule(
	cascade: Cascade,
	styleRule: CSSStyleRule,
	scope?: Node,
	uaOriginSheet?: boolean,
	context: CSSValues.RuleContext = UNCONDITIONAL,
	parent?: string,
): void {
	// Each selector of the list is matched and weighed on its own.
	// `#a::before, #b` is one pseudo rule and one ordinary rule.
	const block = getRuleBlock(styleRule);
	const namespaces = getSheetNamespaces(styleRule.parentStyleSheet);
	const written = getRuleSelectors(styleRule);
	const compiled =
		parent === undefined &&
			!written.prefixed &&
			!written.nesting &&
			(namespaces === undefined ||
				(namespaces.default === null && namespaces.prefixes.size === 0))
			? written.selectors
			: null;
	const nested = getChildRules(styleRule);
	let selectors = compiled !== null && nested.length === 0
		? [written.text]
		: CSSValues.splitCommaList(styleRule.selectorText);
	if (parent !== undefined) {
		const resolved: string[] = [];
		let room = MAX_NESTED_SELECTOR_LENGTH;
		for (const selector of selectors) {
			const absolute = resolveNestedSelector(selector, parent, room);
			if (absolute === null) {
				return;
			}
			room -= absolute.length;
			resolved.push(absolute);
		}
		selectors = resolved;
	}
	// One selector a page may not write makes its whole list invalid.
	const internal = uaOriginSheet || (scope != null && isUAShadowTree(scope));
	if (written.internal && !internal) {
		return;
	}
	for (const selector of compiled ?? selectors) {
		parseSelector(
			cascade,
			selector,
			block,
			scope,
			uaOriginSheet,
			namespaces,
			context,
		);
	}
	if (nested.length > 0) {
		const list = selectors.join(", ");
		for (const rule of nested) {
			parseRule(cascade, rule, scope, uaOriginSheet, context, list);
		}
	}
}

// Describes the elements a compound's state can be tested on. Such an element
// has every key the compound names outside its arguments. If an argument
// contains a combinator, the compound also describes other elements, so it
// could be any element. :host tests only a shadow host, and :host-context()
// its ancestors.
interface StateAnchor {
	anyElement: boolean;
	// Whether the element's children restyle with it, as a display change
	// blockifies them.
	children?: boolean;
	// For a state tested above a rule's subject, the descendants it can
	// restyle, or null for any.
	reach?: StateAnchor | null;
	// `subtree`: whether the element's descendants restyle with it because they
	// inherit from it. `selects`: whether its rule may style another element
	// under it, as one with ::part() does.
	subtree?: boolean;
	selects?: boolean;
	// For a state tested on a rule's subject, whether the rule affects
	// descendants only through inheritance.
	passes?: boolean;
	// The keys for each way the compound can match. The element must have every
	// key of at least one.
	ways: ElementKeys[];
	// The reads of the shadow root's sheet that holds the rule. An element
	// tested by its keys alone is in a tree with that sheet or hosts one.
	sheet?: ScopeRules;
	// The ancestor filter bits of the compounds left of it in the rule.
	ancestorBits?: readonly number[];
	// For a state before a sibling combinator, the keys for each way the next
	// compound can match. A later sibling must have those of at least one to be
	// affected.
	siblingTarget?: ElementKeys[];
}

function getStateAnchor(
	complex: CompiledComplex,
	index: number,
	read: CompoundRead,
): StateAnchor {
	const ways = getKeysByWay(complex, index);
	return {
		anyElement:
			ways === null ||
			holdsCombinator(read) ||
			read.tested.includes("host-context"),
		ways: ways ?? [],
	};
}

// Returns the keys an element must have for each way it can match compound
// `index`. Returns null if there are too many ways, or for ::slotted() and
// ::part(), whose compound describes the slot or the host.
function getKeysByWay(
	complex: CompiledComplex,
	index: number,
): ElementKeys[] | null {
	const compound = complex.compounds[index];
	const {ways} = getSiblingPlaces(compound);
	if (
		ways === null ||
		compound.origin !== null ||
		(index === complex.compounds.length - 1 &&
			(complex.pseudoElement?.name === "slotted" ||
				complex.pseudoElement?.name === "part"))
	) {
		return null;
	}
	return ways.map((way) => {
		const keys: ElementKeys = {tag: null, classes: [], ids: [], attributes: []};
		for (const key of way.required) {
			if (key === ":host") {
				keys.host = true;
			} else {
				addElementKey(keys, key);
			}
		}
		return keys;
	});
}

function namesAnyKey(keys: ElementKeys): boolean {
	return keys.tag !== null ||
		keys.classes.length > 0 ||
		keys.ids.length > 0 ||
		keys.attributes.length > 0;
}

// A selector testing one of these on an ancestor affects the ancestor's
// descendants when the attribute behind it changes, and no attribute
// NAME in the selector reveals that.
const STATE_PSEUDO_CLASSES = new Set([
	"-moz-meter-optimum",
	"-moz-meter-sub-optimum",
	"-moz-meter-sub-sub-optimum",
	"any-link",
	"checked",
	"heading",
	"high-value",
	"closed",
	"default",
	"defined",
	"disabled",
	"enabled",
	"in-range",
	"indeterminate",
	"invalid",
	"link",
	"low-value",
	"open",
	"optimal-value",
	"optional",
	"out-of-range",
	"placeholder-shown",
	"popover-open",
	"read-only",
	"read-write",
	"required",
	"target",
	"valid",
	"visited",
]);

const STRUCTURAL_PSEUDO_CLASS = /^(?:nth-|first-|last-|only-|empty)/;

// Pseudo-classes decided by the element's keys, its position, or a state that
// no attribute controls. A change to an attribute the selector doesn't name
// can't affect them. The keys in the arguments of :is(), :not(), :host() and
// :host-context() are recorded with the selector's own, and being a host
// doesn't depend on attributes.
const KEYED_PSEUDO_CLASSES = new Set([
	"is",
	"where",
	"matches",
	"not",
	"-moz-any",
	"-webkit-any",
	"hover",
	"active",
	"focus",
	"focus-within",
	"focus-visible",
	"root",
	"scope",
	"host",
	"host-context",
]);

export interface ElementKeys {
	// Whether the element is a shadow host.
	host?: boolean;
	tag: string | null;
	classes: string[];
	ids: string[];
	attributes: string[];
}

export interface RequiredKeys extends ElementKeys {
	root: boolean;
}

function addStateAnchor(
	anchors: Map<string, StateAnchor[]>,
	name: string,
	anchor: StateAnchor,
): void {
	const list = anchors.get(name);
	if (list === undefined) {
		anchors.set(name, [anchor]);
	} else {
		list.push(anchor);
	}
}

function holdsSheet(
	cascade: Cascade,
	root: Node | null,
	sheet: ScopeRules,
): boolean {
	const rules = root === null
		? undefined
		: cascade.summary.scopeRules.get(root);
	return rules !== undefined &&
		(rules === sheet || rules.sheets.includes(sheet));
}

function couldAnchor(cascade: Cascade, element: Element, {
	anyElement,
	ways,
	sheet,
}: StateAnchor): boolean {
	if (anyElement) {
		return true;
	}
	for (let index = 0; index < ways.length; index++) {
		if (hasRequiredKeys(element, ways[index])) {
			return sheet === undefined ||
				holdsSheet(cascade, getShadowRoot(element), sheet) ||
				holdsSheet(cascade, getRoot(element) as unknown as Node, sheet);
		}
	}
	return false;
}

function hasRequiredKeys(element: Element, keys: ElementKeys): boolean {
	return (
		(keys.host !== true || getShadowRoot(element) !== null) &&
		(keys.tag === null || keys.tag === getLocalName(element)) &&
		keys.classes.every((name) => hasClass(element as DOMElement, name)) &&
		keys.ids.every((id) => hasId(element as DOMElement, id)) &&
		keys.attributes.every((name) => hasAttributeByName(element, name))
	);
}

const READS_WHERE_IT_STANDS =
	SIBLING_BEFORE |
	SIBLINGS_BEFORE |
	SIBLING_AFTER |
	SIBLINGS_AFTER |
	NO_CHILDREN |
	ARGUMENT_SIBLING;

const READS_ACROSS_TREES =
	READS_WHERE_IT_STANDS | HAS_SIBLING | COUNTS_MATCHING;

// Records how a rule depends on changes among an element's children, by the
// keys of the elements whose match reads their siblings.
function fileSiblingReads(
	index: SiblingRuleIndex,
	complex: CompiledComplex,
	inherits: boolean,
	throughPseudo: boolean,
	scoped: boolean,
): void {
	const count = complex.compounds.length;
	// Answers aren't recorded for a selector that depends on a scoping root or
	// host, or that describes an element other than the one tested, because
	// those can't be recomputed from the element alone.
	const keepsAnswers =
		!scoped && !complex.host && complex.compounds.every((compound) =>
			compound.origin === null && !testsScope(compound));
	index.reachesSiblings = true;
	const places = complex.compounds.map((compound, at) => {
		const own = copySiblingPlaces(getSiblingPlaces(compound));
		const asked = at === count - 1
			? getAskedPlaces(complex.pseudoElement)
			: null;
		if (asked !== null) {
			// These tests apply to the pseudo-element, whose keys are not the
			// element's.
			own.bits |= asked.bits;
			own.others.push(...asked.others);
			if (asked.ways === null || asked.ways.some((way) => way.reads)) {
				for (const way of own.ways ?? []) {
					way.reads = true;
				}
			}
			own.counted.names.push(...asked.counted.names);
			own.counted.tested.push(...asked.counted.tested);
			if ((asked.bits & COUNTS_MATCHING) !== 0) {
				own.bits |= COUNTS_IN_ARGUMENT;
			}
		}
		return own;
	});
	fileAnchorReads(index, complex, places);
	for (let at = 0; at < count; at++) {
		if (isSiblingCombinator(complex.combinators[at])) {
			addAnchorKeys(index.anchors, complex, places, at);
		}
	}
	let countsFromEnd = false;
	for (let at = 0; at < count; at++) {
		const bits = places[at].bits;
		const follows = isSiblingCombinator(complex.combinators[at - 1]);
		const carried: boolean = countsFromEnd && follows;
		const fromEnd = (bits & (SIBLING_AFTER | SIBLINGS_AFTER)) !== 0;
		const besideHas = (bits & HAS_SIBLING) !== 0;
		countsFromEnd = carried || fromEnd || besideHas;
		const lastOnly =
			!carried && !besideHas && fromEnd && (bits & SIBLINGS_AFTER) === 0;
		const stands = (bits & READS_WHERE_IT_STANDS) !== 0;
		if (!follows && !stands) {
			continue;
		}
		const add = (target: SiblingKeys): void =>
			addReaderKeys(target, complex, places, at);
		add(index.tested);
		if ((bits & NO_CHILDREN) !== 0) {
			add(index.empty);
			if (
				isSiblingCombinator(complex.combinators[at]) ||
				(bits & ARGUMENT_SIBLING) !== 0
			) {
				add(index.emptyBeside);
			}
		}
		const subject = at === count - 1;
		if (
			(bits & ARGUMENT_COMBINATOR) !== 0 ||
			(subject ? throughPseudo : !keepsAnswers)
		) {
			add(index.unasked);
		} else if (!subject && !isSiblingCombinator(complex.combinators[at])) {
			complex.heads ??= [];
			complex.heads[at] ??= {
				...complex,
				compounds: complex.compounds.slice(0, at + 1),
				combinators: complex.combinators.slice(0, at),
				filing: null,
			};
		}
		if (subject && inherits) {
			add(index.descendants);
		}
		const chained =
			at > 0 &&
			follows &&
			((places[at - 1].bits & READS_WHERE_IT_STANDS) !== 0 ||
				(at > 1 && isSiblingCombinator(complex.combinators[at - 2])));
		if (chained || stands) {
			add(index.structural);
		}
		if (countsFromEnd) {
			add(lastOnly ? index.lastChild : index.fromEnd);
		}
	}
}

// Records the states a selector of @scope tests, any of which can restyle the
// element, what is under it and what follows it.
function fileScopeStates(cascade: Cascade, complex: CompiledComplex): void {
	const {ownPseudoClasses, descendantPseudoClasses, siblingPseudoClasses} =
		cascade.summary;
	const besideOthers = complex.combinators.some(isSiblingCombinator);
	const anchor: StateAnchor = {anyElement: true, ways: []};
	for (let at = 0; at < complex.compounds.length; at++) {
		for (const name of getCompoundRead(complex, at).tested) {
			addStateAnchor(ownPseudoClasses, name, anchor);
			addStateAnchor(descendantPseudoClasses, name, anchor);
			if (besideOthers) {
				addStateAnchor(siblingPseudoClasses, name, anchor);
			}
		}
	}
}

// Records what the selectors of @scope depend on. When an element starts or
// stops being a scoping root or limit, what the rule matches under it
// changes.
function fileScopeReads(
	cascade: Cascade,
	scopes: readonly CSSValues.ScopeCondition[],
	scope: Node | undefined,
): void {
	for (const {roots, rootsInOuter, limits} of scopes) {
		for (const selector of [...roots ?? [], ...rootsInOuter, ...limits]) {
			for (const complex of selector) {
				fileHasRules(getScopeRules(cascade, scope), complex);
				fileReachingSelector(cascade, complex);
				fileScopeStates(cascade, complex);
				if (complex.compounds.some((_compound, at) =>
					readsSiblings(complex, at, getCompoundRead(complex, at)))) {
					const index = getOrCreateSiblingRuleIndex(cascade, scope);
					fileSiblingReads(index, complex, true, true, true);
				}
			}
		}
	}
}

function testsScope(compound: CompiledCompound): boolean {
	return compound.pseudoClasses.some(
		({name, args}) =>
			name === "scope" ||
			(args?.some((complex) => complex.compounds.some(testsScope)) ?? false),
	);
}

// Records how a rule depends on attribute changes to an element before a
// sibling combinator, or to one counted by `of S`.
function fileAnchorReads(
	index: SiblingRuleIndex,
	complex: CompiledComplex,
	places: SiblingPlaces[],
): void {
	let bits = 0;
	for (const each of places) {
		bits |= each.bits;
	}
	if ((bits & COUNTS_MATCHING) !== 0) {
		index.anchorsFromEnd ||= (bits & COUNTS_MATCHING_FROM_END) !== 0;
		// The counted siblings share the ancestors of the first compound that
		// counts, which the compounds before it describe. Siblings counted inside
		// an argument, as in `:is(:nth-child(1 of .b) i)`, may be above the
		// rule's compounds, so nothing can be required above them.
		const first = places.findIndex((each) =>
			(each.bits & COUNTS_MATCHING) !== 0);
		const above = complex.host || (bits & COUNTS_IN_ARGUMENT) !== 0
			? undefined
			: getAncestorBits(complex, undefined, first);
		if (above !== undefined) {
			index.anchorsUnder.push(above);
		} else {
			// With no ancestor requirement, a change to an element matters only if
			// it affects a name or state that the count reads.
			for (const each of places) {
				addAnchorNames(index, each.counted);
			}
		}
	}
	for (let at = 0; at < places.length; at++) {
		// The `.b` in `:not(.b ~ *)` precedes a combinator inside the argument,
		// not one of the rule's own.
		addAnchorNames(index, places[at].anchors);
		if (isSiblingCombinator(complex.combinators[at])) {
			addAnchorNames(index, places[at]);
		}
	}
}

function addAnchorNames(index: SiblingRuleIndex, read: NamesRead): void {
	for (const name of read.names) {
		index.anchorKeys.add(name);
	}
	for (const name of read.tested) {
		if (STATE_PSEUDO_CLASSES.has(name)) {
			index.anchorStates = true;
		} else if (
			// A :has() depends on what is under or after its element, and the names
			// in its arguments are recorded with it individually. Treating it as
			// universal made a page with hundreds of `.a:has(.b) + .c` rules
			// restyle every later sibling and its subtree at each attribute change.
			name !== "has" &&
			!KEYED_PSEUDO_CLASSES.has(name) &&
			!STRUCTURAL_PSEUDO_CLASS.test(name)
		) {
			index.anchorsUniversal = true;
		}
	}
}

// Adds the keys of the compound above compound `at`, skipping back over
// sibling combinators, as keys of the parent or an ancestor. If there are
// none, any element can match.
function addKeysAbove(
	target: SiblingKeys,
	complex: CompiledComplex,
	places: SiblingPlaces[],
	at: number,
): void {
	let above = at;
	while (above > 0 && isSiblingCombinator(complex.combinators[above - 1])) {
		above--;
	}
	const keys = above > 0 ? getNamingKeys(places[above - 1]) : null;
	if (keys === null) {
		target.universal = true;
		return;
	}
	const kept = complex.combinators[above - 1] === ">"
		? target.parentKeys
		: target.ancestorKeys;
	for (const key of keys) {
		addKey(kept, key);
	}
}

// Adds the keys of the elements whose siblings are read when matching
// compound `at`: elements reached by its arguments, and its own element for
// each way of matching that reads siblings.
function addReaderKeys(
	target: SiblingKeys,
	complex: CompiledComplex,
	places: SiblingPlaces[],
	at: number,
): void {
	const {ways, others, described} = places[at];
	for (const keys of others) {
		if (keys === null) {
			target.universal = true;
			return;
		}
		for (const key of keys) {
			addKey(target.keys, key);
		}
	}
	if (ways === null || !described) {
		addKeysAbove(target, complex, places, at);
		return;
	}
	let reading = isSiblingCombinator(complex.combinators[at - 1])
		? ways
		: ways.filter((way) => way.reads);
	// The sibling reads come only from a :has() argument, which is about
	// elements under or after this one, so use every way.
	if (reading.length === 0 && others.length === 0) {
		reading = ways;
	}
	if (reading.some((way) => way.keys.length === 0)) {
		addKeysAbove(target, complex, places, at);
		return;
	}
	for (const way of reading) {
		for (const key of way.keys) {
			addKey(target.keys, key);
		}
	}
}

function addAnchorKeys(
	target: SiblingKeys,
	complex: CompiledComplex,
	places: SiblingPlaces[],
	at: number,
): void {
	const keys = getNamingKeys(places[at]);
	if (keys === null) {
		addKeysAbove(target, complex, places, at);
		return;
	}
	for (const key of keys) {
		addKey(target.keys, key);
	}
}

// Records which keys can affect descendants. A key does if it is tested on a
// compound other than the subject, or if the rule declares an inherited
// property. Otherwise it affects only the element's own box.
function indexReachingKeys(
	cascade: Cascade,
	complex: CompiledComplex,
	reads: CompoundRead[],
	block: CSSValues.DeclarationBlock,
	scope: Node | undefined,
	scoped: boolean,
): void {
	let inherits = false;
	let blockifies = false;
	let paintsOnly = true;
	for (const property of CSSValues.getDeclaredNames(block)) {
		// `display` isn't inherited but still affects children, since a flex
		// container blockifies them (css-display-3 §2.7).
		if (property === "display") {
			blockifies = true;
		} else if (
			!inherits &&
			(property === "all" || CSSValues.isInheritedProperty(property))
		) {
			inherits = true;
		}
		if (paintsOnly && !PAINT_ONLY_PROPERTIES.has(property)) {
			paintsOnly = false;
		}
	}
	// What ::before and its like pass down stays inside them.
	const {pseudoElement} = complex;
	if (
		pseudoElement !== null &&
		PSEUDO_ELEMENT_NAMES.includes(`::${pseudoElement.name}`)
	) {
		inherits = blockifies = false;
	}
	const subjectInherits = inherits;
	inherits ||= blockifies;
	const count = reads.length;
	const throughPseudo = styledThroughPseudo(complex);
	if (reads.some((read, at) => readsSiblings(complex, at, read))) {
		const index = getOrCreateSiblingRuleIndex(cascade, scope);
		fileSiblingReads(index, complex, inherits, throughPseudo, scoped);
	}
	if (!paintsOnly) {
		for (const read of reads) {
			for (const key of read.names) {
				cascade.summary.keysBeyondPaint.add(key);
			}
		}
	}
	const last = inherits ? count : count - 1;
	const sheet = scope === undefined ? undefined : getScopeRules(cascade, scope);
	// The descendants that a state above the subject can restyle: those with
	// the subject's keys, or null for any if the keys can't tell.
	const subjectCompound = complex.compounds[count - 1];
	const subject = getStateAnchor(complex, count - 1, reads[count - 1]);
	const stateReach: StateAnchor | null =
		subject.anyElement ||
		getNamingKeys(getSiblingPlaces(subjectCompound)) === null
			? null
			: {
				...subject,
				children: blockifies,
				subtree: subjectInherits,
				selects: throughPseudo,
			};
	for (let i = 0; i < count; i++) {
		const read = reads[i];
		const nestedNames = read.tested;
		if (nestedNames.length === 0) {
			continue;
		}
		// If an argument of the compound contains a combinator, it also describes
		// other elements, so its tests can apply to any element and affect any
		// element.
		const inner = holdsCombinator(read);
		// An element whose ancestors can't match the compounds to the left can't
		// match the rule, whatever its state.
		const ancestorBits = complex.pseudoElement === null && !complex.host
			? getAncestorBits(complex, undefined, i)
			: undefined;
		const anchor = {...getStateAnchor(complex, i, read), sheet};
		const ownAnchor = inner
			? {
				...anchor,
				anyElement:
					nestedNames.includes("host-context") ||
					getKeysByWay(complex, i) === null,
			}
			: anchor;
		for (const name of nestedNames) {
			if (!read.outside.includes(name)) {
				continue;
			}
			// A state tested only on the matched element is limited to elements
			// with the compound's keys.
			const reachesAny = inner && read.away.includes(name);
			const named = reachesAny ? anchor : ownAnchor;
			if (i === count - 1) {
				addStateAnchor(cascade.summary.ownPseudoClasses, name, {
					...named,
					ancestorBits: ancestorBits ?? undefined,
				});
			}
			if (i < last || reachesAny) {
				addStateAnchor(cascade.summary.descendantPseudoClasses, name, {
					...named,
					ancestorBits: ancestorBits ?? undefined,
					reach: i < count - 1 && !reachesAny ? stateReach : null,
					passes: i === count - 1 && !reachesAny && !throughPseudo,
				});
			}
			if (isSiblingCombinator(complex.combinators[i]) || reachesAny) {
				// The next compound describes the affected sibling only if it isn't
				// followed by another sibling combinator.
				const target =
					reachesAny ||
						isSiblingCombinator(complex.combinators[i + 1])
						? null
						: getKeysByWay(complex, i + 1);
				addStateAnchor(
					cascade.summary.siblingPseudoClasses,
					name,
					target !== null && target.every(namesAnyKey)
						? {...named, siblingTarget: target}
						: named,
				);
			}
		}
	}
	// Anything a compound above the subject names, at any depth, can affect the
	// subject, and so can what the subject's arguments name on other elements,
	// as in `.a:is(.dark *)`.
	let reach: StateAnchor | null | undefined;
	for (let i = 0; i < count; i++) {
		const read = reads[i];
		addInheritedReads(cascade, read);
		const above = i < last;
		if (!above && (read.bits & ARGUMENT_COMBINATOR) === 0) {
			continue;
		}
		for (const key of above ? read.names : read.beyond) {
			if (reach === undefined && !key.startsWith("#")) {
				reach = subjectInherits || subject.anyElement
					? null
					: {...subject, children: blockifies};
			}
			const name = key.slice(1);
			if (key.startsWith(".")) {
				cascade.summary.reachingClasses.add(name);
				const subjects = cascade.summary.classSubjects.get(name);
				if (reach == null || subjects === null) {
					cascade.summary.classSubjects.set(name, null);
				} else if (subjects === undefined) {
					cascade.summary.classSubjects.set(name, [reach]);
				} else {
					subjects.push(reach);
				}
			} else if (key.startsWith("#")) {
				cascade.summary.reachingIds.add(name);
			} else {
				addReachingAttribute(
					cascade,
					complex,
					i,
					read,
					name.slice(0, -1),
					reach ?? null,
				);
			}
		}
		const states = above ? read.tested : read.away;
		if (states.some((name) => STATE_PSEUDO_CLASSES.has(name))) {
			cascade.summary.reachingStates = true;
		}
	}
}

// :lang() and :dir() read attributes of the elements above.
function addInheritedReads(cascade: Cascade, read: NamesRead): void {
	for (const name of ["lang", "dir"]) {
		if (read.tested.includes(name)) {
			cascade.summary.reachingAttributes.add(name);
			cascade.summary.keysBeyondPaint.add(`[${name}]`);
		}
	}
}

// Records that a change to anything the selector names can restyle whatever
// is under the changed element.
function fileReachingSelector(
	cascade: Cascade,
	complex: CompiledComplex,
): void {
	const {summary} = cascade;
	for (let at = 0; at < complex.compounds.length; at++) {
		const read = getCompoundRead(complex, at);
		addInheritedReads(cascade, read);
		for (const key of read.names) {
			const name = key.slice(1);
			summary.keysBeyondPaint.add(key);
			if (key.startsWith(".")) {
				summary.reachingClasses.add(name);
				summary.classSubjects.set(name, null);
			} else if (key.startsWith("#")) {
				summary.reachingIds.add(name);
			} else {
				summary.reachingAttributes.add(name.slice(0, -1));
			}
		}
		if (read.tested.some((name) => STATE_PSEUDO_CLASSES.has(name))) {
			summary.reachingStates = true;
		}
	}
}

// What compound `index` of a selector reads at any depth, including tests
// written after the selector's final pseudo-element: the keys, the
// pseudo-classes and where they are tested, the flag bits, and how many of
// the keys are the compound's own.
interface CompoundRead extends NamesRead {
	outside: string[];
	away: string[];
	beyond: string[];
	bits: number;
	own: number;
}

function getCompoundRead(
	complex: CompiledComplex,
	index: number,
): CompoundRead {
	const compound = complex.compounds[index];
	const {names, tested, outside, away, beyond, bits} =
		getSiblingPlaces(compound);
	const read: CompoundRead = {
		names,
		tested,
		outside,
		away,
		beyond,
		bits,
		own: countOwnKeys(compound),
	};
	const asked = index === complex.compounds.length - 1
		? getAskedPlaces(complex.pseudoElement)
		: null;
	if (asked !== null) {
		read.names = [...names, ...asked.names];
		read.tested = [...tested, ...asked.tested];
		read.outside = [...outside, ...asked.outside];
		read.away = [...away, ...asked.away];
		read.beyond = [...beyond, ...asked.beyond];
		read.bits |= asked.bits;
	}
	return read;
}

// Whether a combinator is written in an argument of the compound, at any
// depth.
function holdsCombinator(read: CompoundRead): boolean {
	return (read.bits & (ARGUMENT_COMBINATOR | HAS_COMBINATOR)) !== 0;
}

// Whether matching compound `index` reads the element's siblings or
// children: it follows a sibling combinator, or tests a tree-structural
// pseudo-class or :empty, or holds an argument with a sibling combinator.
function readsSiblings(
	complex: CompiledComplex,
	index: number,
	read: CompoundRead,
): boolean {
	return isSiblingCombinator(complex.combinators[index - 1]) ||
		(read.bits & (READS_WHERE_IT_STANDS | HAS_SIBLING | COUNTS_MATCHING)) !== 0;
}

interface AttributeReach {
	anchor: StateAnchor;
	subjects: StateAnchor | null;
	// Whether the rule styles the tested element itself, so its descendants
	// only take what they inherit from it.
	passes: boolean;
}

// Records an attribute that can affect descendants, limited to elements with
// the compound's tag, classes and ids where possible. The attribute being
// tested is left out of those keys, and so are other required attributes,
// since one batch can change them together. An attribute tested through
// :has(), a pseudo-element or a combinator could be on any element.
function addReachingAttribute(
	cascade: Cascade,
	complex: CompiledComplex,
	index: number,
	read: CompoundRead,
	name: string,
	subjects: StateAnchor | null,
): void {
	const anchor = getStateAnchor(complex, index, read);
	if (
		anchor.anyElement ||
		read.tested.includes("has") ||
		(read.bits & THROUGH_PSEUDO_ELEMENT) !== 0
	) {
		cascade.summary.reachingAttributes.add(name);
		return;
	}
	const reach: AttributeReach = {
		anchor: {
			...anchor,
			ways: anchor.ways.map((keys) => ({
				host: keys.host,
				tag: keys.tag,
				classes: name === "class" ? [] : keys.classes,
				ids: name === "id" ? [] : keys.ids,
				attributes: [],
			})),
		},
		subjects,
		passes:
			index === complex.compounds.length - 1 && !styledThroughPseudo(complex),
	};
	const reaches = cascade.summary.attributeReaches.get(name);
	if (reaches === undefined) {
		cascade.summary.attributeReaches.set(name, [reach]);
	} else {
		reaches.push(reach);
	}
}

// Whether a change to the attribute on the element can reach its
// descendants by a rule that tests it.
function attributeReaches(
	cascade: Cascade,
	element: Element,
	name: string,
): boolean {
	if (cascade.summary.reachingAttributes.has(name)) {
		return true;
	}
	const reaches = cascade.summary.attributeReaches.get(name);
	return reaches !== undefined &&
		reaches.some(({anchor}) => couldAnchor(cascade, element, anchor));
}

// Whether a change to the attribute can restyle the element's descendants only
// through what they inherit from it. Classes and ids are checked on their
// own.
function attributeOnlyPasses(
	cascade: Cascade,
	element: Element,
	name: string,
): boolean {
	const {summary} = cascade;
	return name !== "class" &&
		name !== "id" &&
		name !== "contenteditable" &&
		!isHintAttribute(element, name) &&
		!summary.reachingAttributes.has(name) &&
		!(summary.reachingStates && CSSValues.isStateAttribute(name)) &&
		(summary.attributeReaches.get(name) ?? []).every(({anchor, passes}) =>
			passes || !couldAnchor(cascade, element, anchor));
}

// What a rule adds to the summary pseudoContentReached reads.
function indexPseudoContentKeys(
	cascade: Cascade,
	complex: CompiledComplex,
	reads: CompoundRead[],
	block: CSSValues.DeclarationBlock,
	scoped: boolean,
): void {
	const summary = cascade.summary;
	let keys: string[] | undefined;
	for (const property of CSSValues.getDeclaredNames(block)) {
		const custom = property.startsWith("--");
		const inputs = property === "all"
			? ["quotes", "content"]
			: custom || property === "quotes" || property === "content"
			? [property]
			: [];
		for (const input of inputs) {
			keys ??= reads.flatMap((read) => read.names);
			addInputKeys(summary, input, scoped ? null : keys);
		}
	}
	for (const property of CSSValues.getVarReaders(block)) {
		const names = getVarNames(block.declarations[property] ?? "");
		if (names === null) {
			summary.pseudoContentKeys = null;
		} else if (names.length > 0) {
			let reads = summary.customPropertyReads.get(property);
			if (reads === undefined) {
				summary.customPropertyReads.set(property, (reads = new Set()));
			}
			for (const name of names) {
				reads.add(name);
			}
		}
	}
	if (complex.pseudoElement === null) {
		return;
	}
	const declared = CSSValues.getDeclaredValue(block, "content");
	const all = CSSValues.getDeclaredValue(block, "all");
	if (declared === undefined && all === undefined) {
		return;
	}
	const content = declared ?? "";
	if (all !== undefined) {
		summary.pseudoContentInputs.add("quotes");
		summary.pseudoContentInputs.add("content");
	}
	if (content === "inherit") {
		summary.pseudoContentInputs.add("content");
	}
	if (CSSValues.splitComponents(toASCIILowercase(content)).some((word) =>
		word === "open-quote" || word === "close-quote")) {
		summary.pseudoContentInputs.add("quotes");
	}
	const names = getVarNames(content);
	if (names === null || scoped) {
		summary.pseudoContentKeys = null;
		return;
	}
	for (const name of names) {
		summary.pseudoContentInputs.add(name);
	}
	if (summary.pseudoContentKeys === null) {
		return;
	}
	// The subject's own compound tests the element whose pseudo-element it
	// is, unless it selects through ::part() or ::slotted(), or is :host.
	const last = reads.length - 1;
	const ownCompound =
		complex.compounds[last].pseudoElement === null && !complex.host;
	for (const [index, read] of reads.entries()) {
		const tested = index === last && ownCompound
			? read.names.slice(read.own)
			: read.names;
		for (const key of tested) {
			summary.pseudoContentKeys.add(key);
			summary.pseudoContentKeys.add(toASCIILowercase(key));
		}
	}
}

function addInputKeys(
	summary: RuleSummary,
	input: string,
	keys: readonly string[] | null,
): void {
	let declaring = summary.inputKeys.get(input);
	if (declaring === null) {
		return;
	}
	if (keys === null) {
		summary.inputKeys.set(input, null);
		return;
	}
	if (declaring === undefined) {
		summary.inputKeys.set(input, (declaring = new Set()));
	}
	for (const key of keys) {
		declaring.add(key);
		declaring.add(toASCIILowercase(key));
	}
}

// Returns the custom properties named in a value's var() calls, or null if
// they nest too deep.
function getVarNames(value: string, depth = 0): string[] | null {
	if (depth > MAX_FALLBACK_DEPTH) {
		return null;
	}
	const names: string[] = [];
	for (
		const {name, fallback} of CSSValues.getVariableReferences(value) ?? []
	) {
		const nested = fallback === null ? [] : getVarNames(fallback, depth + 1);
		if (nested === null) {
			return null;
		}
		names.push(name, ...nested);
	}
	return names;
}

// Whether a change to these keys on an element can change, add or remove the
// ::before or ::after content of its descendants. A key is `.name`, `#name`
// or `[name]`, lowercased on a quirks-mode page. Content isn't inherited, so
// this takes a rule that tests the key above or beside its subject, or one
// that declares an inherited value or custom property that the content reads.
function pseudoContentReached(
	cascade: Cascade,
	keys: readonly string[],
): boolean {
	const summary = cascade.summary;
	const tested = summary.pseudoContentKeys;
	if (tested === null || keys.some((key) => tested.has(key))) {
		return true;
	}
	const inputs = [...summary.pseudoContentInputs];
	const seen = new Set(inputs);
	for (let index = 0; index < inputs.length; index++) {
		const declaring = summary.inputKeys.get(inputs[index]);
		if (
			declaring === null ||
			(declaring !== undefined && keys.some((key) => declaring.has(key)))
		) {
			return true;
		}
		for (const name of summary.customPropertyReads.get(inputs[index]) ?? []) {
			if (!seen.has(name)) {
				seen.add(name);
				inputs.push(name);
			}
		}
	}
	return false;
}

// Whether a change to the attribute can change the ::before or ::after
// content of the element's descendants. Assumed true except for a class
// change with a known old value, where the added and removed classes can be
// checked.
function attributeReachesPseudoContent(
	cascade: Cascade,
	element: Element,
	name: string,
	oldValue: string | null,
	classes: readonly string[],
): boolean {
	if (name !== "class" || oldValue === null) {
		return true;
	}
	const quirks = getOwnerDocument(element)?.compatMode === "BackCompat";
	const keys = ["[class]"];
	for (const token of classes) {
		keys.push(`.${quirks ? toASCIILowercase(token) : token}`);
	}
	return pseudoContentReached(cascade, keys);
}

function parseSelector(
	cascade: Cascade,
	selector: string | CompiledSelector,
	block: CSSValues.DeclarationBlock,
	scope?: Node,
	uaOriginSheet?: boolean,
	namespaces?: SelectorNamespaces,
	context: CSSValues.RuleContext = UNCONDITIONAL,
): void {
	if (import.meta.litest) {
		countStyleStep();
	}
	// Each of these questions can parse the block, so none is asked again once
	// a rule has answered it.
	cascade.transitionsExist ||= startsTransitions(block);
	const layer = context.layer;
	let compiled: CompiledSelector;
	try {
		compiled = typeof selector !== "string"
			? selector
			: compileSelector(selector, {
				namespaces,
				relative: true,
				pseudoElements: true,
				internal: uaOriginSheet || (scope != null && isUAShadowTree(scope)),
			});
	} catch (_err) {
		// Only the shape of a sheet's selector was checked when the rule was
		// parsed. A prefix no `@namespace` declared is rejected here.
		return;
	}
	const complex = compiled[0];
	// Outside an @scope, a selector opening with a combinator has nothing to
	// be relative to, and selects nothing.
	if (context.scopes.length === 0 && opensWithCombinator(complex)) {
		return;
	}
	// A :has() rule makes an element depend on its descendants, which
	// per-target invalidation doesn't cover. Its anchors are recorded so that
	// only documents that use :has() pay for the ancestor walk.
	const rules = getScopeRules(cascade, scope);
	fileHasRules(rules, complex);
	// Made now, while what its compounds read is at hand.
	getRuleFiling(complex);
	const reads = complex.compounds.map((_compound, index) =>
		getCompoundRead(complex, index));
	if (reads.some((read) => read.tested.includes("hover"))) {
		rules.hover = true;
	}
	if (
		scope !== undefined &&
		!cascade.summary.hasAcrossTrees.includes(rules) &&
		reads.some(
			(read) =>
				read.tested.includes("has") &&
				read.tested.some((name) => name.startsWith("host")),
		)
	) {
		cascade.summary.hasAcrossTrees.push(rules);
	}
	if (
		!uaOriginSheet &&
		(complex.pseudoElement?.name === "part" ||
			complex.compounds.some((compound) =>
				compound.pseudoElement?.name === "part"))
	) {
		cascade.summary.authorPartRules = true;
	}
	if (scope !== undefined) {
		for (const read of reads) {
			if ((read.bits & READS_ACROSS_TREES) === 0) {
				continue;
			}
			if ((read.bits & THROUGH_SLOTTED) !== 0) {
				rules.slottedReadsSiblings = true;
				cascade.summary.readsAcrossTrees = true;
			}
			if (read.tested.includes("host")) {
				rules.hostReadsSiblings = true;
				cascade.summary.readsAcrossTrees = true;
			}
			if (read.tested.includes("host-context")) {
				for (const name of read.tested) {
					rules.contextStates.add(name);
				}
				rules.contextReadsSiblings = true;
				cascade.summary.contextReadsSiblings = true;
				cascade.summary.readsAcrossTrees = true;
			}
		}
	}
	if (context.scopes.length > 0) {
		cascade.summary.scopedRulesExist = true;
		fileScopeReads(cascade, context.scopes, scope);
	}
	indexReachingKeys(
		cascade,
		complex,
		reads,
		block,
		scope,
		context.scopes.length > 0,
	);
	indexPseudoContentKeys(
		cascade,
		complex,
		reads,
		block,
		context.scopes.length > 0,
	);
	cascade.summary.counterRulesExist ||= usesCounters(block);
	const origin = uaOriginSheet || (scope != null && isUAShadowTree(scope))
		? "ua"
		: "author";
	// The UA sheet's own `li { display: list-item }` is handled by the tag
	// tests that read this flag. If that rule set it too, the flag would always
	// be on, and every element would be checked for a ::marker.
	const gated = origin === "author" || readingOtherUASheet;
	if (gated) {
		cascade.summary.listItemRulesExist ||= isListItemBlock(block);
		cascade.summary.insideMarkerRulesExist ||= mayPlaceMarkerInside(block);
	}
	if (origin === "author" && complex.pseudoElement?.name === "marker") {
		cascade.summary.markerRulesExist = true;
	}
	if (scope != null) {
		cascade.scopedTrees.add(scope);
	}
	const rule = new ParsedCSSRule(
		compiled,
		block,
		origin,
		scope == null ? null : getRuleReach(complex),
	);
	if (layer !== null) {
		rule.layer = layer;
	}
	if (context.scopes.length > 0) {
		rule.scopes = context.scopes;
	}
	cascade.parsedRules.push(rule);
}

function getRuleReach(complex: CompiledComplex): RuleReach {
	const subject = complex.compounds[complex.compounds.length - 1];
	if (complex.pseudoElement?.name === "slotted") {
		return "slotted";
	}
	if (subject.pseudoElement !== null) {
		return "beyond";
	}
	if (!complex.host) {
		return "own";
	}
	return requiresHost(subject)
		? "host"
		: subject.pseudoClasses.some(({args}) => args?.some((arg) => arg.host))
		? "beyond"
		: "own";
}

// Whether the compound can match only a shadow host. Nesting writes
// `:host { &:hover {} }` as `:is(:host):hover`.
function requiresHost(compound: CompiledCompound): boolean {
	return compound.pseudoClasses.some(({name, args}) =>
		name.startsWith("host") ||
		((name === "is" || name === "where") && args!.every((arg) =>
			requiresHost(arg.compounds[arg.compounds.length - 1]))));
}

// Positions in the rule list, filed by what a rule's subject requires.
export interface RuleBuckets {
	keyed: Record<string, number[] | undefined>;
	// The classes that rules are filed under, by an element's classes. Emptied
	// when rules are filed.
	classKeys: WeakMap<ReadonlySet<string>, string>;
	// The remaining rules by the tag name their subject requires, so a span
	// never tries the rules for inputs or table cells.
	tagged: Record<string, number[] | undefined>;
	unkeyedPositions: number[];
	// Pseudo-element rules, filed separately by what they require of the host,
	// since they match through it and don't style ordinary elements. Rules with
	// ::part() or :host stay unkeyed.
	pseudoKeyed: Record<string, number[] | undefined>;
	pseudoClassKeys: WeakMap<ReadonlySet<string>, string>;
	pseudoTagged: Record<string, number[] | undefined>;
	pseudoUnkeyedPositions: number[];
}

// Farther from any element than any scoping root can be.
const UNSCOPED = Number.MAX_SAFE_INTEGER;

// The rules an element could match, in cascade order, with the ancestor
// bits of each and the states its subject must be in.
export interface CandidateRules {
	rules: ParsedCSSRule[];
	ancestorBits: Array<readonly number[] | undefined>;
	requiredStates: number[];
	// Whether each rule matches every element with this list.
	certain: boolean[];
	// What matching these rules can read. Computed on demand.
	reads?: CandidateReads;
}

// What matching an element against a list of candidate rules can read from
// the document, grouped by where the node read is relative to the element.
// Classes, ids and attributes are written `.name`, `#name` and `@name`, and
// states `:name`. `kids:` and `empty` are for the position of a node other
// than the element. `places` holds the reads of the element's own position.
// Derived from the selectors alone, following matchFrom, so it covers every
// read that any match with these candidates can make.
export interface CandidateReads {
	above: Set<string>;
	before: Set<string>;
	under: Set<string>;
	after: Set<string>;
	siblings: Set<string>;
	slot: Set<string>;
	anywhere: Set<string>;
	places: Set<string>;
}
const SCRATCH_FILTER = EMPTY_FILTER.slice();

function getAncestorFilter(cascade: Cascade, element: Element): Uint32Array {
	const above = getFilterParent(element);
	return above === null ? EMPTY_FILTER : getChildFilter(cascade, above);
}

// Returns the element whose keys come next in the ancestor filter: the
// parent, or the host of a shadow tree.
function getFilterParent(element: Element): Element | null {
	const parent: Node | null = element.parentNode;
	return parent === null
		? null
		: isShadowRoot(parent)
		? parent.host as Element
		: getNodeType(parent) === ELEMENT_NODE ? parent as Element : null;
}

// Returns the ancestor filter for the children of `parent`, which contains
// the keys of `parent` and its ancestors. All children share it.
function getChildFilter(cascade: Cascade, parent: Element): Uint32Array {
	const filters = cascade.ancestorFilters;
	const chain: Element[] = [];
	let filter: Uint32Array | undefined;
	for (let at: Element | null = parent; at !== null; at = getFilterParent(at)) {
		filter = filters.get(at);
		if (filter !== undefined) {
			break;
		}
		chain.push(at);
	}
	for (let i = chain.length - 1; i >= 0; i--) {
		const at = chain[i];
		const next = SCRATCH_FILTER;
		next.set(filter ?? EMPTY_FILTER);
		let added = addFilterKey(next, `<${toASCIILowercase(getLocalName(at))}`);
		const id = getIdValue(at);
		if (id !== null) {
			added = addFilterKey(next, `#${toASCIILowercase(id)}`) || added;
		}
		added = addFilterClasses(next, getClassTokens(at)) || added;
		if (filter === undefined || added) {
			if (!isSameFilter(cascade.lastFilter, next)) {
				cascade.lastFilter = next.slice();
			}
			filter = cascade.lastFilter;
		}
		filters.set(at, filter);
	}
	return filter!;
}

function isSameFilter(a: Uint32Array, b: Uint32Array): boolean {
	for (let word = 0; word < a.length; word++) {
		if (a[word] !== b[word]) {
			return false;
		}
	}
	return true;
}

// Drops the filters of the element and its descendants. A filter is only
// cached if the parent's is, so if an element has none, neither do its
// descendants.
function dropFiltersUnder(cascade: Cascade, element: Element): void {
	if (!cascade.ancestorFilters.delete(element)) {
		return;
	}
	for (
		let child = element.firstElementChild;
		child !== null;
		child = child.nextElementSibling
	) {
		dropFiltersUnder(cascade, child as Element);
	}
	const shadow = getShadowRoot(element);
	if (shadow !== null) {
		for (
			let child = shadow.firstElementChild;
			child !== null;
			child = child.nextElementSibling
		) {
			dropFiltersUnder(cascade, child as Element);
		}
	}
}

// Forgets the kinds of elements that moved or changed their names.
function forgetChangedKinds(
	cascade: Cascade,
	mutations: readonly MutationRecord[],
): void {
	const table = cascade.ruleIndex?.kinds ?? null;
	if (table === null) {
		return;
	}
	for (let index = 0; index < mutations.length; index++) {
		const {attributeName, target, addedNodes, removedNodes} = mutations[index];
		if (attributeName !== null) {
			if (isNamed(table, attributeName)) {
				forgetKinds(table, target as Element);
			}
			continue;
		}
		for (const nodes of [addedNodes, removedNodes]) {
			for (const node of nodes) {
				if (getNodeType(node) === ELEMENT_NODE) {
					forgetKinds(table, node as Element);
				}
			}
		}
	}
}

// A record of what each element's match read from which nodes. Tests use it
// to find elements that a change should have restyled but didn't.
interface MatchTrace {
	// Counts matches, changes and :has() re-evaluations, so that any two can be
	// put in order.
	clock: number;
	// The list that the current match records its reads in.
	reads: unknown[] | null;
	// When each element was last matched.
	matched: WeakMap<Element, number>;
	// For each node and what was read of it, the elements whose match read it,
	// with the time and the rule.
	readers: WeakMap<Node, Map<string, Map<Element, TracedRead>>>;
	// When each :has() anchor was last re-evaluated.
	asked: WeakMap<Element, number>;
	// The styles already noted as missed.
	missed: WeakSet<object>;
	// The readers noted as unmarked in the check running.
	unmarked: WeakSet<Element>;
	// The candidates of the match being traced.
	candidates: CandidateRules | null;
	// Read sets, shared by candidate lists that read the same things.
	readSets: Map<string, CandidateReads>;
	// The reads each element's last match could make.
	labels: WeakMap<Element, CandidateReads>;
	// The elements whose style was dropped or left to be matched again
	// since the last check.
	restyled: Set<Element>;
	// State changes not yet checked. A state can change while other mutation
	// records are waiting, so it is checked with the next records handled, or
	// at the frame.
	unchecked: TracedChange[];
}

type TracedRead = [at: number, rule: ParsedCSSRule | null];

interface TracedChange {
	node: Node;
	kind: "attribute" | "state" | "children" | "text";
	// What of the node changed, named as a match's reads are.
	reads: Set<string>;
	// The attribute changed, where a pseudo-class may read it.
	attribute?: string;
	at: number;
	record: MutationRecord | null;
	text: string;
}

function createMatchTrace(): MatchTrace | null {
	if (!getEnvVar("TERMDOM_TRACE")) {
		return null;
	}
	return {
		clock: 0,
		reads: null,
		matched: new WeakMap(),
		readers: new WeakMap(),
		asked: new WeakMap(),
		missed: new WeakSet(),
		unmarked: new WeakSet(),
		candidates: null,
		readSets: new Map(),
		labels: new WeakMap(),
		restyled: new Set(),
		unchecked: [],
	};
}

function fileMatchReads(
	trace: MatchTrace,
	element: Element,
	reads: unknown[],
): void {
	const at = ++trace.clock;
	trace.matched.set(element, at);
	let rule: ParsedCSSRule | null = null;
	for (let index = 0; index < reads.length; index += 2) {
		const node = reads[index] as Node;
		const read = reads[index + 1] as string;
		if (read === "rule") {
			rule = node as unknown as ParsedCSSRule;
			continue;
		}
		if (read === "appearance" || read === "appearance read") {
			continue;
		}
		let byRead = trace.readers.get(node);
		if (byRead === undefined) {
			trace.readers.set(node, (byRead = new Map()));
		}
		let readers = byRead.get(read);
		if (readers === undefined) {
			byRead.set(read, (readers = new Map()));
		}
		readers.set(element, [at, rule]);
	}
}

// Records the reads of a rule that the ancestor filter rejected. The filter
// reads only the classes and ids above the element, so the rule is matched
// anyway to find their names.
function traceFilteredRule(
	cascade: Cascade,
	element: Element,
	rule: ParsedCSSRule,
	root: Node,
): void {
	const reads = cascade.trace!.reads!;
	const from = reads.length;
	const kept = {asked: cascade.asked, hasResults: cascade.hasResults};
	cascade.asked = new AnswerStore();
	cascade.hasResults = null;
	// This extra match's reads don't count as places the page's match read.
	const places = takePlacesRead();
	let matches: boolean;
	try {
		matches = isRuleMatch(element, rule, root);
	} finally {
		Object.assign(cascade, kept);
		takePlacesRead();
		addPlacesRead(places);
	}
	const read = reads.splice(from);
	for (let index = 0; index < read.length; index += 2) {
		const name = read[index + 1] as string;
		if (name[0] !== "." && name[0] !== "#") {
			continue;
		}
		for (
			let above = getParentOrHost(element as unknown as Node);
			above !== null;
			above = getParentOrHost(above)
		) {
			if (above === read[index]) {
				reads.push(above, name);
				break;
			}
		}
	}
	if (matches) {
		throw createInvariantError(
			"The ancestor filter rejected a rule that matches",
		);
	}
}

// Returns the rules the element matches now.
function matchUntraced(cascade: Cascade, element: Element): ParsedCSSRule[] {
	return withoutTrace(cascade, () => matchCandidates(cascade, element));
}

// Runs `read` without tracing or recording :has() answers.
function withoutTrace<T>(cascade: Cascade, read: () => T): T {
	const {trace} = cascade;
	const kept = {asked: cascade.asked, hasResults: cascade.hasResults};
	const reads = trace?.reads ?? null;
	if (trace !== null) {
		trace.reads = null;
	}
	const outer = beginMatchReads(null);
	cascade.asked = new AnswerStore();
	cascade.hasResults = null;
	try {
		return read();
	} finally {
		Object.assign(cascade, kept);
		if (trace !== null) {
			trace.reads = reads;
		}
		endMatchReads(outer);
	}
}

function findDifferingRule(
	slots: Slots<ComputedStyleDeclaration>,
	rules: ParsedCSSRule[],
): ParsedCSSRule | null | undefined {
	const held = slots.cssRules.filter((rule) => "selector" in rule) as
		ParsedCSSRule[];
	for (let index = 0; index < Math.max(held.length, rules.length); index++) {
		if (held[index] !== rules[index]) {
			return held[index] ?? rules[index] ?? null;
		}
	}
	return undefined;
}

function describeComplex(complex: CompiledComplex, relative = false): string {
	let text = "";
	complex.compounds.forEach((compound, index) => {
		if (index > 0) {
			const combinator = complex.combinators[index - 1];
			text += combinator === " " ? " " : ` ${combinator} `;
		}
		if (relative && index === 0) {
			return;
		}
		text +=
			(compound.tag === null ? "" : "t") +
			"#i".repeat(compound.ids.length) +
			".c".repeat(compound.classes.length) +
			"[a]".repeat(compound.attributes.length) +
			compound.pseudoClasses.map(({name, args}) =>
				`:${name}` + (args !== null && args.length > 0
					? `(${
						args.map((argument) =>
							describeComplex(argument, name === "has"))
							.join(", ")
					})`
					: "")).join("") +
			(compound.pseudoElement === null
				? ""
				: `::${compound.pseudoElement.name}`) || "*";
	});
	return text.trim() +
		(complex.pseudoElement === null ? "" : `::${complex.pseudoElement.name}`);
}

function describeElement(element: Element): string {
	return `${getElementLabel(element)}${
		[...element.classList].map((name) => `.${name}`).join("")
	}`;
}

const STATES_NO_ATTRIBUTE_SETS = new Set([
	":hover",
	":active",
	":focus",
	":focus-visible",
	":focus-within",
	":empty",
	":first-child",
	":last-child",
	":only-child",
	":nth-child",
	":nth-last-child",
	":first-of-type",
	":last-of-type",
	":only-of-type",
	":nth-of-type",
	":nth-last-of-type",
]);

function changeReaches(
	change: TracedChange,
	read: string,
	prefix: string,
): boolean {
	switch (change.kind) {
		case "children":
			return prefix === ""
				? read.startsWith("kids:") || read === "empty"
				: prefix !== "child:" && read === "*";
		case "text":
			return read === (prefix === "" ? "empty" : ":empty");
		case "state":
			return change.reads.has(read);
		default:
			return change.reads.has(read) ||
				(change.attribute !== undefined &&
					attributeReachesPseudoClass(change.attribute, read));
	}
}

// Whether a change to the attribute can change whether the pseudo-class
// matches its element. A state pseudo-class depends only on state attributes.
// One decided by keys or position depends on none, and any other may depend
// on any attribute.
function attributeReachesPseudoClass(attribute: string, read: string): boolean {
	if (read[0] !== ":" || STATES_NO_ATTRIBUTE_SETS.has(read)) {
		return false;
	}
	const name = read.slice(1);
	if (KEYED_PSEUDO_CLASSES.has(name)) {
		return false;
	}
	return !STATE_PSEUDO_CLASSES.has(name) ||
		CSSValues.isStateAttribute(attribute);
}

// Whether adding or removing a child changes the reader's position, as
// counted by the test that read it.
function standsWhereChanged(
	record: MutationRecord,
	read: string,
	reader: Element,
): boolean {
	if (read === "empty" || reader.parentNode !== record.target) {
		return true;
	}
	const {previousSibling, nextSibling, target} = record;
	if (
		(previousSibling !== null && previousSibling.parentNode !== target) ||
		(nextSibling !== null && nextSibling.parentNode !== target)
	) {
		return true;
	}
	switch (read) {
		case "kids:end":
			return nextSibling === null ||
				(reader.compareDocumentPosition(nextSibling) & 4) !== 0;
		case "kids:start":
			return previousSibling === null ||
				(previousSibling.compareDocumentPosition(reader) & 4) !== 0;
		case "kids:prev":
			// Only the element right after the change has a new previous sibling.
			for (let node = nextSibling; node !== null; node = node.nextSibling) {
				if (getNodeType(node) === ELEMENT_NODE) {
					return node === reader;
				}
			}
			return false;
		default:
			for (
				let node = previousSibling; node !== null; node = node.previousSibling
			) {
				if (getNodeType(node) === ELEMENT_NODE) {
					return node === reader;
				}
			}
			return false;
	}
}

function forEachReader(
	trace: MatchTrace,
	change: TracedChange,
	visit: (
		reader: Element,
		read: string,
		traced: TracedRead,
		anchor: Element | null,
	) => void,
): void {
	const visitAt = (node: Node, prefix: string): void => {
		const byRead = trace.readers.get(node);
		if (byRead === undefined) {
			return;
		}
		for (const [read, readers] of byRead) {
			const prefixed = /^(?:under|after|child):/.exec(read)?.[0] ?? "";
			if (
				prefixed !== prefix ||
				!changeReaches(change, read.slice(prefix.length), prefix)
			) {
				continue;
			}
			for (const [reader, traced] of readers) {
				if (
					prefix === "" &&
					change.kind === "children" &&
					!standsWhereChanged(change.record!, read, reader)
				) {
					continue;
				}
				visit(
					reader,
					read,
					traced,
					prefix === "under:" || prefix === "after:" ? node as Element : null,
				);
			}
		}
	};
	const {node} = change;
	visitAt(node, "");
	const parent = node.parentNode as Node | null;
	if (parent !== null && change.kind !== "children") {
		visitAt(parent, "child:");
	}
	if (change.kind === "children") {
		visitAt(node, "under:");
		// For children before the change, the added or removed child comes after
		// them.
		const next = change.record!.nextSibling;
		for (
			let child = node.firstChild;
			child !== null && child !== next;
			child = child.nextSibling
		) {
			visitAt(child as Node, "after:");
		}
	}
	for (
		let above: Node | null = node;
		above !== null;
		above = getParentOrHost(above)
	) {
		if (above !== node) {
			visitAt(above, "under:");
		}
		for (
			let before = above.previousSibling;
			before !== null;
			before = before.previousSibling
		) {
			visitAt(before as Node, "after:");
		}
	}
}

function noteMiss(
	kind: string,
	rule: ParsedCSSRule | null,
	read: string,
	text: string,
	reader: Element,
): void {
	const scope = globalThis as {termdomMisses?: Map<
		string,
		{count: number; examples: string[]}
	>;};
	const misses = (scope.termdomMisses ??= new Map());
	const shape = rule === null ? "?" : describeComplex(getComplex(rule));
	const key = `${kind}\t${shape}\t${
		read.replace(/[.#@][^:]*$/, (name) => name[0])
	}`;
	let miss = misses.get(key);
	if (miss === undefined) {
		misses.set(key, (miss = {count: 0, examples: []}));
	}
	miss.count++;
	if (kind !== "latent" && miss.examples.length < 4) {
		miss.examples.push(`${text} -> ${describeElement(reader)}`);
	}
	if ((miss.count & (miss.count - 1)) !== 0) {
		return;
	}
	writeTraceFile("json", () => JSON.stringify([...misses], null, "\t"));
	if (kind === "live" && getEnvVar("TERMDOM_TRACE_THROW")) {
		throw createInvariantError(`Not restyled: ${key} ${text}`);
	}
}

// Returns the names that candidate read sets use for a read. A pseudo-class
// is replaced by what it reads from the document.
function getNamedReads(read: string): readonly string[] {
	if (read[0] !== ":") {
		return [read];
	}
	return getOwnReads(read.slice(1));
}

function countPlaces(places: number): number {
	let count = 0;
	for (let rest = places & ~READ_FILTERED; rest !== 0; rest &= rest - 1) {
		count++;
	}
	return count;
}

// Checks that every traced read is covered by the candidates' read sets for
// that node's position, and that the match noted reading that position. A
// restyle that relies on these two is only correct if this holds.
function checkReadsNamed(
	trace: MatchTrace,
	element: Element,
	reads: unknown[],
	places: number,
): void {
	const named = trace.candidates === null
		? null
		: getCandidateReads(trace.candidates, trace.readSets);
	if (named === null) {
		return;
	}
	const own = element as unknown as Node;
	const parent = own.parentNode as Node | null;
	const slot = getSlotOf(element as unknown as DOMElement) as unknown as
		Node | null;
	let rule: ParsedCSSRule | null = null;
	let depth = 0;
	for (let index = 0; index < reads.length; index += 2) {
		const node = reads[index] as Node;
		let read = reads[index + 1] as string;
		if (read === "rule") {
			rule = node as unknown as ParsedCSSRule;
			continue;
		}
		// An element's appearance is one read, made by matching all of its own
		// rules, and what depends on it is restyled when it changes. The reads
		// made while computing it don't belong to this match's candidates.
		if (read === "appearance" || read === "appearance read") {
			depth += read === "appearance" ? 1 : -1;
			continue;
		}
		if (depth > 0) {
			continue;
		}
		// The node's position relative to the element, the read sets that may
		// cover it there, and the places a match that read it should have noted.
		let stands: string;
		let sets: Array<Set<string>>;
		let noted: number;
		const prefix = /^(under|after|child):/.exec(read);
		const kids = read.startsWith("kids:");
		if (prefix !== null) {
			read = read.slice(prefix[0].length);
			if (prefix[1] === "child") {
				// Without a parent, the list is recorded on the element.
				const beside = node === (parent ?? own);
				stands = beside ? "siblings" : "anywhere";
				// Recorded as one list, even when the part read is above a sibling.
				sets = beside ? [named.siblings, named.above] : [];
				noted = READ_SIBLINGS;
			} else {
				// A :has() on a node reached from the element still reads nodes under
				// or after the element.
				stands = "anywhere";
				if (node === own) {
					stands = prefix[1];
				} else if (isUnder(node, own)) {
					stands = "under";
				} else if (
					parent !== null &&
					(node.parentNode === parent || isUnder(node, parent)) &&
					(own.compareDocumentPosition(node) &
						own.DOCUMENT_POSITION_FOLLOWING) !==
						0
				) {
					stands = "after";
				}
				sets = stands === "under"
					? [named.under]
					: stands === "after" ? [named.after] : [];
				noted = stands === "anywhere"
					? prefix[1] === "under" ? READ_UNDER : READ_AFTER
					: stands === "under" ? READ_UNDER : READ_AFTER;
			}
		} else if (node === own) {
			// Without a parent, the element's position is recorded on the element
			// itself.
			if (!kids || parent === null) {
				continue;
			}
			stands = "under";
			sets = [named.under];
			noted = READ_UNDER;
		} else if (kids && node === parent) {
			stands = "places";
			sets = [named.places, named.before, named.after, named.siblings];
			noted = READ_BEFORE | READ_AFTER | READ_SIBLINGS;
			// Reading the element's own position doesn't involve another node.
			if (named.places.has(read)) {
				continue;
			}
		} else if (isUnder(own, node)) {
			stands = "above";
			sets = [named.above];
			noted =
				READ_ABOVE | (read[0] === "." || read[0] === "#" ? READ_FILTERED : 0);
		} else if (isUnder(node, own)) {
			stands = "under";
			sets = [named.under];
			noted = READ_UNDER;
		} else if (node.parentNode === parent && parent !== null) {
			const before =
				(own.compareDocumentPosition(node) &
					own.DOCUMENT_POSITION_PRECEDING) !==
				0;
			stands = before ? "before" : "after";
			sets = [before ? named.before : named.after, named.siblings];
			noted = (before ? READ_BEFORE : READ_AFTER) | READ_SIBLINGS;
		} else if (slot !== null && (node === slot || isUnder(slot, node))) {
			stands = "slot";
			sets = [named.slot];
			noted = READ_ELSEWHERE;
		} else if (parent !== null && isUnder(node, parent)) {
			const before =
				(own.compareDocumentPosition(node) &
					own.DOCUMENT_POSITION_PRECEDING) !==
				0;
			stands = before ? "anywhere" : "after";
			sets = before ? [] : [named.after];
			noted = before ? 0 : READ_AFTER;
		} else {
			stands = "anywhere";
			sets = [];
			noted = 0;
		}
		sets.push(named.anywhere);
		const text = `${describeElement(element)} of ${
			(node as unknown as Element).localName ?? "#"
		}`;
		for (const each of read === "*" ? [] : getNamedReads(read)) {
			if (!sets.some((reads) => reads.has(each))) {
				noteMiss("unnamed", rule, `${stands}:${each}`, text, element);
			}
		}
		if (
			(places & noted) === 0 &&
			(places & READ_ELSEWHERE) === 0 &&
			countPlaces(places) < 2
		) {
			noteMiss("unnoted", rule, `${stands}:${read}`, text, element);
		}
	}
}

// Whether `above` is reached from `node` by steps to a parent or, from a
// shadow root, to its host.
function isUnder(node: Node, above: Node): boolean {
	for (
		let each = getParentOrHost(node);
		each !== null;
		each = getParentOrHost(each)
	) {
		if (each === above) {
			return true;
		}
	}
	return false;
}

function getTracedChanges(mutations: MutationRecord[]): TracedChange[] {
	const changes: TracedChange[] = [];
	for (const record of mutations) {
		const at = getTracedAt(record);
		if (record.type === "childList") {
			changes.push({
				node: record.target,
				kind: "children",
				reads: new Set(),
				at,
				record,
				text: `children of ${
					getNodeType(record.target) === ELEMENT_NODE ? describeElement(record.target as Element) : "root"
				} +${record.addedNodes.length} -${record.removedNodes.length}`,
			});
		} else if (record.type === "characterData") {
			const parent = record.target.parentNode;
			if (parent !== null) {
				changes.push({
					node: parent,
					kind: "text",
					reads: new Set(),
					at,
					record,
					text: "text",
				});
			}
		} else {
			const element = record.target as Element;
			const name = toASCIILowercase(record.attributeName!);
			const now = getAttributeValue(element, record.attributeName!);
			if (record.attributeNamespace !== null || record.oldValue === now) {
				continue;
			}
			const reads = new Set([`@${name}`]);
			if (name === "class") {
				for (const token of getChangedClasses(element, record.oldValue)) {
					reads.add(`.${token}`);
				}
			} else if (name === "id") {
				reads.add(`#${record.oldValue}`).add(`#${now}`);
			}
			changes.push({
				node: element,
				kind: "attribute",
				attribute:
					name === "class" ||
						name === "style" ||
						name.startsWith("data-")
						? undefined
						: name,
				reads,
				at,
				record,
				text: `${name} of ${describeElement(element)} from ${
					JSON.stringify(record.oldValue)
				}`,
			});
		}
	}
	return changes;
}

function getTracedStateChanges(
	trace: MatchTrace,
	elements: Iterable<Element>,
	states: readonly string[],
): TracedChange[] {
	const at = ++trace.clock;
	return Array.from(elements, (node) => ({
		node,
		kind: "state" as const,
		reads: new Set(states.map((state) => `:${state}`)),
		at,
		record: null,
		text: `${states.join(" ")} of ${describeElement(node)}`,
	}));
}

// Whether any of the sets names something that changed.
function namesChange(
	sets: ReadonlyArray<Set<string>>,
	change: TracedChange,
): boolean {
	for (const names of sets) {
		if (names.size === 0) {
			continue;
		}
		if (change.kind === "children") {
			return true;
		}
		if (change.kind === "text") {
			if (names.has("empty")) {
				return true;
			}
			continue;
		}
		for (const read of change.reads) {
			if (names.has(read)) {
				return true;
			}
		}
		if (change.attribute !== undefined) {
			for (const name of names) {
				if (attributeReachesPseudoClass(change.attribute, name)) {
					return true;
				}
			}
		}
	}
	return false;
}

// Whether a change affects an element's match, according to its candidates'
// read sets. This is independent of how the change is actually handled. For
// an added or removed child, the change is to whatever is at the child's
// position.
function marksReader(
	element: Element,
	reads: CandidateReads,
	change: TracedChange,
): boolean {
	const own = element as unknown as Node;
	const node = change.node;
	const parent = own.parentNode as Node | null;
	const within = change.kind === "children" || change.kind === "text";
	if (node === own) {
		// A node under the element is also under its ancestors, so reads made
		// from those count too.
		return within
			? reads.places.has("empty") ||
				namesChange([reads.under, reads.anywhere], change)
			: true;
	}
	const slot = getSlotOf(element as unknown as DOMElement) as unknown as
		Node | null;
	if (slot !== null && (node === slot || isUnder(slot, node))) {
		if (namesChange([reads.slot], change)) {
			return true;
		}
	}
	// Reads at the slot's position also cover the host's tree, through :host()
	// and :host-context(). Renaming a slot can also release a child that was
	// assigned to the element's slot.
	const host = parent !== null && getNodeType(parent) === ELEMENT_NODE
		? getShadowRoot(parent as unknown as Element)
		: null;
	if (
		host !== null &&
		(node === parent ||
			(getNodeType(node) === ELEMENT_NODE &&
				getHTMLLocalName(node as unknown as Element) === "slot" &&
				getRoot(node) === (host as unknown as Node))) &&
		namesChange([reads.slot], change)
	) {
		return true;
	}
	if (isUnder(node, own)) {
		return namesChange([reads.under, reads.anywhere], change);
	}
	if (isUnder(own, node)) {
		if (!within) {
			return namesChange([reads.above, reads.anywhere], change);
		}
		if (node !== parent) {
			// The child is a sibling of one of the element's ancestors, or under
			// such a sibling.
			if (reads.anywhere.size > 0) {
				return true;
			}
			if (change.kind === "text") {
				return false;
			}
			let below = own;
			while (below.parentNode !== node && getParentOrHost(below) !== node) {
				below = getParentOrHost(below)!;
			}
			for (const read of reads.above) {
				if (
					read.startsWith("kids:") &&
					standsWhereChanged(change.record!, read, below as unknown as Element)
				) {
					return true;
				}
			}
			return false;
		}
		// The child is a sibling of the element.
		if (change.kind === "text") {
			return false;
		}
		for (const read of reads.places) {
			if (
				read !== "empty" && standsWhereChanged(change.record!, read, element)
			) {
				return true;
			}
		}
		const next = change.record!.nextSibling;
		const before =
			next !== null &&
			next.parentNode === node &&
			(next === own ||
				(next.compareDocumentPosition(own) &
					own.DOCUMENT_POSITION_FOLLOWING) !==
					0);
		// A sibling on the other side of the element may count from the end where
		// the change is.
		const across = before
			? reads.after.has("kids:start") || reads.after.has("kids:prev")
			: reads.before.has("kids:end") || reads.before.has("kids:next");
		return across ||
			namesChange([
				before ? reads.before : reads.after,
				reads.siblings,
				reads.anywhere,
			], change);
	}
	if (parent !== null && node.parentNode === parent) {
		const before =
			(own.compareDocumentPosition(node) & own.DOCUMENT_POSITION_PRECEDING) !==
			0;
		if (within) {
			// A sibling before the element that stopped or started being
			// empty.
			if (before && reads.before.has("empty")) {
				return true;
			}
			return namesChange(
				before ? [reads.anywhere] : [reads.after, reads.anywhere],
				change,
			);
		}
		return namesChange([
			before ? reads.before : reads.after,
			reads.siblings,
			reads.anywhere,
		], change);
	}
	if (
		parent !== null &&
		isUnder(node, parent) &&
		(own.compareDocumentPosition(node) & own.DOCUMENT_POSITION_FOLLOWING) !== 0
	) {
		return namesChange([reads.after, reads.anywhere], change);
	}
	return namesChange([reads.anywhere], change);
}

// Returns the elements that the changes should affect according to their read
// sets, and all the elements that have a style to match again.
function getMarkedReaders(
	cascade: Cascade,
	trace: MatchTrace,
	changes: TracedChange[],
	elements: Element[],
): {marked: Set<Element>; styled: Set<Element>} {
	const marked = new Set<Element>();
	const styled = new Set<Element>();
	for (const element of elements) {
		const reads = trace.labels.get(element);
		const dropped = trace.restyled.has(element);
		if (
			reads === undefined ||
			(!dropped && !cascade.computedStyleCache.has(element))
		) {
			continue;
		}
		styled.add(element);
		for (const change of changes) {
			if (marksReader(element, reads, change)) {
				marked.add(element);
				break;
			}
		}
	}
	// A control's parts test its appearance, which any of its own rules can
	// affect, so they are marked with it.
	for (const element of [...marked]) {
		const shadow = getWidgetKind(element) === null
			? null
			: getShadowRoot(element);
		for (const part of shadow?.querySelectorAll("*") ?? []) {
			if (styled.has(part as unknown as Element)) {
				marked.add(part as unknown as Element);
			}
		}
	}
	return {marked, styled};
}

// Counts the elements marked by the read sets and the styles dropped since
// the last check, by kind of change, in a file next to the trace.
function noteMarks(
	trace: MatchTrace,
	changes: TracedChange[],
	marked: Set<Element>,
	styled: Set<Element>,
): void {
	let restyled = 0;
	for (const element of styled) {
		if (trace.restyled.has(element)) {
			restyled++;
		}
	}
	trace.restyled.clear();
	const scope = globalThis as {termdomMarks?: Map<
		string,
		Record<string, number>
	>;};
	const marks = (scope.termdomMarks ??= new Map());
	const key = [...new Set(changes.map((change) => change.kind))]
		.sort()
		.join("+");
	let counts = marks.get(key);
	if (counts === undefined) {
		marks.set(
			key,
			(counts = {checks: 0, changes: 0, styled: 0, marked: 0, restyled: 0}),
		);
	}
	counts.checks++;
	counts.changes += changes.length;
	counts.styled += styled.size;
	counts.marked += marked.size;
	counts.restyled += restyled;
	// Written when the process exits, and also at each power of two in case it
	// doesn't exit cleanly.
	if ((counts.checks & (counts.checks - 1)) === 0) {
		writeTraceFile(
			"marks",
			() => JSON.stringify([...marks], null, "\t"),
			marks.size === 1 && counts.checks === 1,
		);
	}
}

// Checks that every element whose match read something that changed was
// restyled, or marked for rematching. Otherwise it is reported as missed:
// "live" if it now matches different rules than its style holds, or "latent"
// if the rules are the same. Then checks that every style holds the rules its
// element matches, to cover what the trace doesn't follow.
function checkReadersRestyled(cascade: Cascade, changes: TracedChange[]): void {
	const trace = cascade.trace;
	if (
		trace === null ||
		cascade.parsing ||
		cascade.stylesheetsDirty ||
		cascade.appendedRules.length > 0 ||
		cascade.rootsPending !== null
	) {
		return;
	}
	const standing = (
		element: Element,
	): Slots<ComputedStyleDeclaration> | undefined => {
		const slots = cascade.computedStyleCache.get(element);
		return slots !== undefined &&
			element.isConnected &&
			isCurrent(slots) &&
			!cascade.unsettled.has(element)
			? slots
			: undefined;
	};
	changes = [...trace.unchecked, ...changes];
	trace.unchecked = [];
	const elements: Element[] =
		[...cascade.document.querySelectorAll("*")] as Element[];
	for (const root of cascade.shadowRoots) {
		elements.push(...root.querySelectorAll("*") as unknown as Element[]);
	}
	const {marked, styled} = getMarkedReaders(cascade, trace, changes, elements);
	noteMarks(trace, changes, marked, styled);
	const noted = new Set<Element>();
	for (const change of changes) {
		forEachReader(trace, change, (reader, read, [at, rule], anchor) => {
			if (trace.matched.get(reader) !== at || at > change.at) {
				return;
			}
			// Every reader the trace knows of should be marked by the read sets.
			// Child positions are traced on the parent, so for a reader deeper
			// down, the trace can't tell which child was read.
			if (
				!marked.has(reader) &&
				styled.has(reader) &&
				!trace.unmarked.has(reader) &&
				!(read.startsWith("kids:") && reader.parentNode !== change.node) &&
				// An ancestor of the reader contains it, so it isn't empty before or
				// after.
				!(read === "empty" && isUnder(reader, change.node))
			) {
				trace.unmarked.add(reader);
				noteMiss("unmarked", rule, read, change.text, reader);
			}
			if (anchor !== null && (trace.asked.get(anchor) ?? 0) > change.at) {
				return;
			}
			const slots = standing(reader);
			if (slots === undefined || noted.has(reader)) {
				return;
			}
			noted.add(reader);
			if (trace.missed.has(slots)) {
				return;
			}
			const differs = findDifferingRule(slots, matchUntraced(cascade, reader));
			if (differs !== undefined) {
				trace.missed.add(slots);
			}
			noteMiss(
				differs === undefined ? "latent" : "live",
				rule,
				read,
				change.text,
				reader,
			);
		});
	}
	trace.unmarked = new WeakSet();
	for (const element of elements) {
		const slots = standing(element);
		if (slots === undefined || noted.has(element) || trace.missed.has(slots)) {
			continue;
		}
		const differs = findDifferingRule(slots, matchUntraced(cascade, element));
		if (differs !== undefined) {
			trace.missed.add(slots);
			noteMiss(
				"live",
				differs,
				"untraced",
				changes[0]?.text ?? "no change traced",
				element,
			);
		}
	}
}

// A ::slotted() rule's compounds describe the slot, in the rule's tree,
// and its argument the element given to it, directly or through the slots of
// outer trees.
function matchesSlotted(element: Element, rule: ParsedCSSRule): boolean {
	const pseudo = getComplex(rule).pseudoElement!;
	let slot = getSlotOf(element as unknown as DOMElement);
	while (
		slot !== null && rule.scope !== undefined && getRoot(slot) !== rule.scope
	) {
		slot = getSlotOf(slot);
	}
	return slot !== null &&
		pseudo.after === null &&
		isSelectedBy(element, pseudo.selects!, element) &&
		isRuleMatch(slot as unknown as Element, rule);
}

// The kind that tells an element's rules, or null for one that other trees'
// rules reach, or where the order or the names of rules depend on more.
function getRuleKind(cascade: Cascade, element: Element): Kind | null {
	return cascade.summary.scopedRulesExist ||
			(cascade.trees.size > 0 &&
				(getShadowRoot(element) !== null ||
					getParentShadowRoot(element) !== null)) ||
			isInQuirksMode(element as unknown as DOMNode)
		? null
		: getKind(getKindTable(cascade), element);
}

function getMatchingRules(cascade: Cascade, element: Element): ParsedCSSRule[] {
	// The few elements in a rare state are matched on their own, so a kind
	// leaves out the rules for one.
	const kind =
		isAnyElementInUse(element as unknown as DOMElement) &&
			getRareStates(element as unknown as DOMElement) !== 0
			? null
			: getRuleKind(cascade, element);
	if (kind === null) {
		return matchCandidates(cascade, element);
	}
	if (import.meta.litest) {
		const matched = matchCandidates(cascade, element);
		checkKind(cascade, element, kind, matched);
		return matched;
	}
	return matchKind(cascade, element, kind);
}

function matchKind(
	cascade: Cascade,
	element: Element,
	kind: Kind,
): ParsedCSSRule[] {
	const root = getRoot(element) as unknown as Node;
	if (kind.rules === null) {
		learnRules(cascade, element, kind, root);
	}
	const {tested} = kind;
	const rules = kind.rules!;
	if (tested === null) {
		return rules;
	}
	const matched: ParsedCSSRule[] = [];
	const state = createElementMatchState(element, element, null);
	for (let index = 0; index < rules.length; index++) {
		if (
			tested[index] === 0 || isRuleMatch(element, rules[index], root, state)
		) {
			matched.push(rules[index]);
		}
	}
	return matched;
}

// Finds the rules for a kind from the first of its elements to be matched.
function learnRules(
	cascade: Cascade,
	element: Element,
	kind: Kind,
	root: Node,
): void {
	const {rules, ancestorBits, requiredStates, certain} = getCandidateRules(
		cascade,
		element,
	);
	const filter = getAncestorFilter(cascade, element);
	const state = createElementMatchState(element, element, null);
	const kept: ParsedCSSRule[] = [];
	const tested: number[] = [];
	for (let index = 0; index < rules.length; index++) {
		const rule = rules[index];
		const complex = getComplex(rule);
		const bits = ancestorBits[index];
		if (
			requiredStates[index] !== 0 ||
			complex.pseudoElement !== null ||
			(bits !== undefined && !hasFilterBits(filter, bits))
		) {
			continue;
		}
		const settled = certain[index] || isSettledByKind(complex, element);
		if (!settled || certain[index] || isRuleMatch(element, rule, root, state)) {
			kept.push(rule);
			tested.push(settled ? 0 : 1);
		}
	}
	kind.rules = kept;
	kind.tested = tested.includes(1) ? Uint8Array.from(tested) : null;
}

// Whether a rule could give a pseudo-element of the element content.
function kindGivesContent(
	cascade: Cascade,
	element: Element,
	kind: Kind,
	type: string,
): boolean {
	let content = kind.content?.get(type);
	if (content === undefined) {
		content = [];
		const filter = getAncestorFilter(cascade, element);
		const rules = narrowCandidates(
			getPseudoCandidates(cascade, element).get(type) ?? NO_RULES,
			"content",
			mayGiveContent,
		);
		for (const rule of rules) {
			if (
				!subjectCouldMatch(element, rule) ||
				!hostAncestorsCouldMatch(filter, rule)
			) {
				continue;
			}
			if (!isSettledByKind(getComplex(rule), element)) {
				content.push(rule);
			} else if (ruleSelectorMatches(element, rule)) {
				content = true;
				break;
			}
		}
		(kind.content ??= new Map()).set(type, content);
	}
	return content === true ||
		content.some((rule) => ruleSelectorMatches(element, rule));
}

// Tests match every element both ways, which must agree.
function checkKind(
	cascade: Cascade,
	element: Element,
	kind: Kind,
	matched: readonly ParsedCSSRule[],
): void {
	const found = withoutTrace(cascade, () => matchKind(cascade, element, kind));
	if (
		found.length !== matched.length ||
		found.some((rule, index) => rule !== matched[index])
	) {
		throw createInvariantError(
			`The kind of <${getLocalName(element)}> has other rules than it does`,
		);
	}
}

function matchCandidates(cascade: Cascade, element: Element): ParsedCSSRule[] {
	if (import.meta.litest) {
		countStyleStep();
	}
	// The host's part pseudo-elements style the part elements of a UA shadow
	// tree directly. For example, ::placeholder rules apply to the
	// [part="placeholder"] span.
	const root = getRoot(element);
	const partPseudos = getPartPseudos(element, root as unknown as Node);
	const rootNode = root as unknown as Node;
	const shadowHost = isShadowRoot(root) ? root.host : null;
	let partNames: string[] | null = null;
	let crossing = false;
	const filter = getAncestorFilter(cascade, element);
	const listed = getCandidateRules(cascade, element, shadowHost);
	const {rules: candidates, ancestorBits, requiredStates, certain} = listed;
	let states = -1;
	let state: MatchState | null = null;
	const matched: ParsedCSSRule[] = [];
	for (let index = 0; index < candidates.length; index++) {
		const rule = candidates[index];
		if (import.meta.litest) {
			if (cascade.trace !== null) {
				cascade.trace.reads?.push(rule, "rule");
			}
		}
		// Most candidates end here, without their selector being read. Only
		// rules for the element itself have these bits.
		const bits = ancestorBits[index];
		if (bits !== undefined && !hasFilterBits(filter, bits)) {
			if (import.meta.litest) {
				if (cascade.trace !== null && cascade.trace.reads !== null) {
					traceFilteredRule(cascade, element, rule, rootNode);
				}
				addPlacesRead(READ_FILTERED);
			}
			continue;
		}
		const required = requiredStates[index];
		if (required !== 0) {
			if (states === -1) {
				states = getRareStates(element as unknown as DOMElement);
			}
			if ((states & required) !== required) {
				if (import.meta.litest) {
					if (isRuleMatch(element, rule, rootNode)) {
						throw createInvariantError(
							`A state was taken to rule out <${getLocalName(element)}>`,
						);
					}
				}
				continue;
			}
		}
		if (certain[index]) {
			if (import.meta.litest) {
				if (!isRuleMatch(element, rule, rootNode)) {
					throw createInvariantError(
						`A rule was taken to match <${getLocalName(element)}>`,
					);
				}
			}
			matched.push(rule);
			continue;
		}
		const pseudo = getComplex(rule).pseudoElement;
		if (pseudo !== null) {
			// The rule's compounds describe the slot, and its argument the
			// element assigned to it.
			if (pseudo.name === "slotted") {
				if (
					import.meta.litest &&
					getSlotOf(element as unknown as DOMElement) !== null
				) {
					addPlacesRead(READ_ELSEWHERE);
				}
				if (matchesSlotted(element, rule)) {
					matched.push(rule);
					crossing = true;
				}
				continue;
			}
			if (shadowHost === null) {
				continue;
			}
			if (import.meta.litest) {
				addPlacesRead(READ_ABOVE);
			}
			// ::part(name) matches the shadow's HOST, and its declarations
			// cascade onto the part element. This is the standard CSS Shadow
			// Parts crossing. A built-in control's parts are the UA's, as in
			// every browser, and a page reaches them only through the
			// pseudo-elements above.
			if (pseudo.name === "part") {
				partNames ??= splitOnASCIIWhitespace(
					getAttributeValue(element, "part") ?? "",
				);
				const names = partNames;
				if (
					(rule.origin === "ua" || !isUAShadowTree(root)) &&
					splitOnASCIIWhitespace(pseudo.argument!)
						.every((name) => names.includes(name)) &&
					isRuleMatch(shadowHost, rule) &&
					(pseudo.after === null ||
						isSelectedBy(element, pseudo.after, element))
				) {
					matched.push(rule);
				}
			} else if (
				partPseudos.includes(getPseudoElement(rule)!) &&
				isRuleMatch(shadowHost, rule)
			) {
				matched.push(rule);
			}
			continue;
		}
		// The scoping root is searched for among the element's ancestors.
		if (import.meta.litest && rule.scopes) {
			addPlacesRead(READ_ABOVE);
		}
		state ??= createElementMatchState(element, element, null);
		if (isRuleMatch(element, rule, rootNode, state)) {
			matched.push(rule);
			crossing ||= isFromInnerTree(rule, rootNode);
		}
	}
	if (import.meta.litest) {
		// Set this again, since a nested match may have replaced it.
		if (cascade.trace !== null) {
			cascade.trace.candidates = listed;
		}
	}
	// Scope proximity sorts between specificity and order of appearance
	// (css-cascade-6 §3.1.3), and unlike either it depends on THIS element.
	// The sort is stable, so a comparison that only compares proximity
	// leaves every other tier as it was.
	if (!cascade.summary.scopedRulesExist) {
		return crossing ? putInnerTreesFirst(element, matched, rootNode) : matched;
	}
	const proximity = new Map(
		matched.map(
			(rule) =>
				[
					rule,
					rule.scopes ? getScopeProximity(element, rule) : UNSCOPED,
				] as const,
		),
	);
	matched.sort((a, b) => {
		if ((a.origin === "ua") !== (b.origin === "ua")) {
			return 0;
		}
		if (a.layerRank !== b.layerRank) {
			return 0;
		}
		if (getComplex(a).specificity !== getComplex(b).specificity) {
			return 0;
		}
		return proximity.get(b)! - proximity.get(a)!;
	});
	return crossing ? putInnerTreesFirst(element, matched, rootNode) : matched;
}

// Moves author rules from inner shadow trees, which the element hosts or is
// slotted into, before those of the element's own tree. In the normal cascade
// they lose to the own tree's rules before layers and specificity are
// compared (css-cascade-5 §6.1, Context). UA rules stay first, in order.
function putInnerTreesFirst(
	element: Element,
	rules: ParsedCSSRule[],
	root: Node,
): ParsedCSSRule[] {
	const inner: ParsedCSSRule[] = [];
	const own: ParsedCSSRule[] = [];
	let at = 0;
	while (at < rules.length && rules[at].origin === "ua") {
		at++;
	}
	for (let index = at; index < rules.length; index++) {
		const rule = rules[index];
		(isFromInnerTree(rule, root) ? inner : own).push(rule);
	}
	// The tree the element hosts comes first, then those it is slotted into,
	// from the furthest in.
	if (inner.length > 1) {
		const getDepth = (rule: ParsedCSSRule): number => {
			if (rule.reach !== "slotted") {
				return Number.MAX_SAFE_INTEGER;
			}
			let depth = 0;
			let slot = getSlotOf(element as unknown as DOMElement);
			while (
				slot !== null &&
				rule.scope !== undefined &&
				getRoot(slot) !== rule.scope
			) {
				depth++;
				slot = getSlotOf(slot);
			}
			return depth;
		};
		inner.sort((a, b) => getDepth(b) - getDepth(a));
	}
	return [...rules.slice(0, at), ...inner, ...own];
}

function isFromInnerTree(rule: CascadedRule, root: Node): boolean {
	return rule.origin !== "ua" &&
		(rule.scope === undefined
			? rule.reach === "host" || rule.reach === "slotted"
			: rule.scope !== root);
}

function ruleSelectorMatches(
	element: Element,
	rule: ParsedCSSRule,
	root?: Element,
	state: MatchState | null = null,
): boolean {
	if (import.meta.litest) {
		countStyleStep();
	}
	// A selector opening with a combinator is read from a scoping root, and
	// selects nothing without one.
	if (root === undefined && opensWithCombinator(getComplex(rule))) {
		return false;
	}
	const subject = element as unknown as DOMElement;
	const named = matchesNames(subject, rule.selector);
	if (named !== null) {
		return named;
	}
	const shadow = getRuleShadow(element, rule);
	if (state === null) {
		state = createElementMatchState(element, root ?? element, shadow);
	} else {
		state.shadow = shadow as DOMNode | null;
	}
	return matchesCompiled(subject, rule.selector, state);
}

function selectForRule(root: Node, rule: ParsedCSSRule): Element[] {
	if (opensWithCombinator(getComplex(rule))) {
		return [];
	}
	// Passing `asked` records the :has() answers of elements the rule doesn't
	// match, as for elements it styles.
	const document = getNodeType(root) === root.DOCUMENT_NODE
		? root
		: getOwnerDocument(root as unknown as Element);
	const cascade = documentCascades.get(document as object);
	return selectAllCompiled(root as unknown as DOMNode, rule.selector, {
		scope: root as unknown as DOMNode,
		shadow: (reachesHost(rule) ? rule.scope! : null) as DOMNode | null,
		asked: cascade?.asked ?? null,
	}) as unknown as Element[];
}

// The shadow root that `:host` in the rule stands for.
function getRuleShadow(element: Element, rule: ParsedCSSRule): Node | null {
	if (!reachesHost(rule)) {
		return null;
	}
	return rule.scope ??
		(rule.reach === "host"
			? getShadowRoot(element)
			: getRoot(element)) as Node |
			null;
}

function matchesRule(
	element: Element,
	rule: ParsedCSSRule,
	state: MatchState | null,
): boolean {
	if (!rule.scopes) {
		return ruleSelectorMatches(element, rule, undefined, state);
	}
	return getScopingRoot(element, rule) !== null;
}

// Only called for a rule that matches. One out of scope everywhere has
// already been filtered out.
function getScopeProximity(element: Element, rule: ParsedCSSRule): number {
	const root = getScopingRoot(element, rule);
	if (!root) {
		return UNSCOPED;
	}
	let generations = 0;
	for (
		let node: Element | null = element;
		node && node !== root;
		node = getParentElement(node)
	) {
		generations++;
	}
	return generations;
}

// Returns the scoping root for a rule, or null if the element is out of
// scope. Conditions are read outermost first. Each outer one takes the
// highest root it can, which constrains the inner roots least. The innermost
// takes the nearest, which the selector and proximity are measured from.
function getScopingRoot(element: Element, rule: ParsedCSSRule): Element | null {
	const conditions = rule.scopes!;
	let outer: Element | null = null;
	for (let index = 0; index < conditions.length; index++) {
		const condition = conditions[index];
		const innermost = index === conditions.length - 1;
		let found: Element | null = null;
		for (
			let candidate: Element | null = element;
			candidate;
			candidate = getParentElement(candidate)
		) {
			if (outer && candidate !== outer && !nodeContains(outer, candidate)) {
				break;
			}
			if (!isScopeRootMatch(candidate, condition, outer)) {
				continue;
			}
			if (!isInScope(element, candidate, condition)) {
				continue;
			}
			if (innermost) {
				if (!ruleSelectorMatches(element, rule, candidate)) {
					continue;
				}
				// The nearest root the rule reaches the element from.
				found = candidate;
				break;
			}
			found = candidate;
		}
		if (!found) {
			return null;
		}
		outer = found;
	}
	return outer;
}

function getPartPseudos(element: Element, root: Node): string[] {
	if (!isUAShadowTree(root)) {
		return [];
	}
	const part = getAttributeValue(element, "part");
	if (part === null) {
		return [];
	}
	const host = getHTMLLocalName((root as unknown as ShadowRoot).host) ?? "";
	const pseudos: string[] = [];
	for (const name of splitOnASCIIWhitespace(part)) {
		pseudos.push(
			...(PART_PSEUDOS["*"][name] ?? PART_PSEUDOS[host]?.[name] ?? []),
		);
	}
	return pseudos;
}

// Whether a rule matches the element. A rule matches only elements in its
// stylesheet's tree, except that :host matches the host. A tree's rule with no
// scope must be one of the element's candidates, which come from the right
// tree. getMatchingRules handles ::slotted() rules by testing the slot.
function isRuleMatch(
	element: Element,
	rule: ParsedCSSRule,
	elementRoot?: Node,
	state: MatchState | null = null,
): boolean {
	// The cheapest rejections come first. One identity check rejects a
	// UA shadow tree's whole sheet for every element outside it.
	const root = elementRoot ?? getRoot(element);
	if (rule.scope !== undefined && rule.scope !== root) {
		// A :host rule's subject is outside the tree it was written in.
		if (!reachesHost(rule) || element !== (rule.scope as ShadowRoot).host) {
			return false;
		}
	} else if (getSubjectTag(rule) !== undefined && !reachesHost(rule)) {
		const local = getLocalName(element);
		// A foreign element's local name keeps its case (feGaussianBlur), so
		// the rejection fires only when neither reading matches. The matcher
		// decides the case sensitivity a selector really has.
		if (
			local !== getSubjectTag(rule) &&
			toASCIILowercase(local) !== getSubjectTag(rule)
		) {
			return false;
		}
	}
	if (rule.reach !== null) {
		return matchesRule(element, rule, state);
	}
	// The selector itself tests the host that the part belongs to. Only UA
	// rules can style a built-in control's parts.
	if (isOfPart(rule)) {
		return (rule.origin === "ua" || !isUAShadowTree(root)) &&
			matchesRule(element, rule, state);
	}
	// UA document rules apply in EVERY tree scope, as a browser's own UA
	// sheet styles shadow trees.
	if (rule.origin === "ua") {
		return matchesRule(element, rule, state);
	}
	// Author document rules match everything outside shadow trees,
	// detached elements included, because styles resolve before insertion.
	return !isShadowRoot(root) && matchesRule(element, rule, state);
}

// The declarations of a pseudo-element that no rule matches.
const NO_PSEUDO_DECLARATIONS: Readonly<Record<string, string>> = Object.freeze(
	Object.create(null),
);

// The rules given are the element's candidates for the pseudo-element,
// as getPseudoCandidates files them.
type PseudoDeclarations = Readonly<Record<string, string>>;

// The rules that match a pseudo-element, and what they declare together.
// Elements that match the same rules share one.
interface PseudoMatch {
	readonly rules: CascadedRule[];
	readonly declarations: PseudoDeclarations;
}

const NO_PSEUDO_MATCH: PseudoMatch = {
	rules: [],
	declarations: NO_PSEUDO_DECLARATIONS,
};

function matchPseudoRules(
	cascade: Cascade,
	element: Element,
	pseudoElement: string,
	rules?: readonly ParsedCSSRule[],
): PseudoMatch {
	if (!hasPseudoRules(cascade, pseudoElement)) {
		return NO_PSEUDO_MATCH;
	}
	let declared = cascade.pseudoDeclared.get(pseudoElement);
	let match = declared?.get(element);
	if (match !== undefined) {
		return match;
	}
	const root = getRoot(element) as unknown as Node;
	const candidates =
		rules ??
		getPseudoCandidates(cascade, element).get(pseudoElement) ??
		NO_RULES;
	const filter = getAncestorFilter(cascade, element);
	const matching: ParsedCSSRule[] = [];
	for (let index = 0; index < candidates.length; index++) {
		const rule = candidates[index];
		if (
			hostAncestorsCouldMatch(filter, rule) && isRuleMatch(element, rule, root)
		) {
			matching.push(rule);
		}
	}
	match = matching.length === 0
		? NO_PSEUDO_MATCH
		: combineDeclarations(cascade, element, matching);
	// Reading the direction can drop every cache.
	declared = cascade.pseudoDeclared.get(pseudoElement);
	if (declared === undefined) {
		cascade.pseudoDeclared.set(pseudoElement, (declared = new WeakMap()));
	}
	declared.set(element, match);
	return match;
}

// Returns what the rules of a pseudo-element declare, as written.
function computePseudoElementStyle(
	cascade: Cascade,
	element: Element,
	pseudoElement: string,
	rules?: readonly ParsedCSSRule[],
): PseudoDeclarations {
	return matchPseudoRules(cascade, element, pseudoElement, rules).declarations;
}

function dropPseudoDeclared(cascade: Cascade, element: Element): void {
	for (const declared of cascade.pseudoDeclared.values()) {
		declared.delete(element);
	}
}

const COMBINED_DECLARATIONS = 1024;

// The result has no cascade per property, so a flow-relative declaration sets
// both of its names, and a later rule that declares either one overwrites it.
function combineDeclarations(
	cascade: Cascade,
	element: Element,
	rules: ParsedCSSRule[],
): PseudoMatch {
	let key = getBlockListKey(rules);
	let direction = "ltr";
	if (rules.some((rule) =>
		Object.keys(rule.block.declarations).some(CSSValues.hasSlotAliases))) {
		direction = computedSlotsFor(cascade, element).computedValue("direction");
		key += direction;
	}
	const {combinedDeclarations} = cascade;
	let combined = combinedDeclarations.get(key);
	if (combined === undefined) {
		const declarations: Record<string, string> = Object.create(null);
		for (const {block} of rules) {
			for (const name of Object.keys(block.declarations)) {
				const value = block.declarations[name];
				declarations[name] = value;
				if (CSSValues.hasSlotAliases(name)) {
					for (const other of CSSValues.getSlotNames(name, direction)) {
						declarations[other] = value;
					}
				}
			}
		}
		combined = {rules, declarations};
		// Which tree an important rule is from decides whether it wins.
		if (
			rules.some((rule) => rule.reach !== null && rule.block.important !== null)
		) {
			return combined;
		}
		if (combinedDeclarations.size >= COMBINED_DECLARATIONS) {
			combinedDeclarations.clear();
		}
		combinedDeclarations.set(key, combined);
	}
	return combined;
}

// Returns the pseudo-element's content, or null. `styles` comes from
// computePseudoElementStyle.
function getPseudoContent(
	cascade: Cascade,
	hostElement: Element,
	pseudoType: string,
	styles: Readonly<Record<string, string>>,
): string | null {
	const content = readPseudoDeclared(
		cascade,
		hostElement,
		pseudoType,
		styles,
		"content",
	);
	if (content && content !== "none" && content !== "normal") {
		return evaluateContent(cascade, hostElement, pseudoType, content);
	}
	return pseudoType === "::marker" ? getDefaultMarker(hostElement) : null;
}

// Attaches all pseudo-elements, or defers it until the first layout pass.
// Nothing reads the nodes before then, and a page whose sheets arrive one by
// one would attach them all for each sheet.
function attachPseudoElements(cascade: Cascade): void {
	if (cascade.layout.pass === 0) {
		cascade.pseudoElementsPending = true;
		return;
	}
	attachEveryPseudoElement(cascade);
}

/** Whether settleBeforeLayout() has nothing to do. */
export function isSettledForLayout(document: Document): boolean {
	const cascade = documentCascades.get(document);
	return cascade === undefined || (
		cascade.appendedRules.length === 0 &&
		cascade.rootsPending === null &&
		!cascade.sheetsEdited &&
		cascade.unsettled.size === 0 &&
		!cascade.pseudoElementsPending &&
		cascade.pseudoWaiting === null &&
		cascade.appearancesBefore === null &&
		cascade.staleAppearances.size === 0 &&
		cascade.uncheckedCounters.size === 0 &&
		!cascade.countersStale &&
		cascade.staleCounterUsers.size === 0
	);
}

/**
 * Does the work deferred until a layout pass: applies pending sheet and style
 * changes, attaches pending pseudo-elements, and updates content whose
 * counters are stale.
 */
export function settleBeforeLayout(document: Document): void {
	const cascade = documentCascades.get(document);
	if (cascade === undefined) {
		return;
	}
	if (cascade.appendedRules.length > 0 || cascade.rootsPending !== null) {
		parseStylesheetsIfStale(cascade);
	}
	if (cascade.sheetsEdited) {
		cascade.sheetsEdited = false;
		parseStylesheetsIfStale(cascade);
		const body = cascade.document.body;
		cascade.boxesPredateParse = false;
		if (body) {
			cascade.layout.invalidate(body);
		}
	}
	settleAll(cascade);
	if (cascade.pseudoElementsPending) {
		attachEveryPseudoElement(cascade);
	}
	attachWaitingPseudoElements(cascade);
	settleAppearances(cascade);
	attachWaitingPseudoElements(cascade);
	refreshCounters(cascade);
	attachWaitingPseudoElements(cascade);
	// Last, as a pseudo-element can go in the steps above.
	releaseDeparted(cascade);
}

function attachEveryPseudoElement(cascade: Cascade): void {
	cascade.pseudoElementsPending = false;
	// Keep existing nodes instead of clearing them all. Layout keys a
	// pseudo-element's boxes by its node, so replacing the nodes would orphan
	// the boxes.
	if (!cascade.document.documentElement) {
		return;
	}
	for (const element of [...cascade.pseudoHosts]) {
		if (element.isConnected && pseudoElementCount(element) > 0) {
			attachPseudoElementsToElement(cascade, element);
		} else {
			cascade.pseudoHosts.delete(element);
		}
	}

	attachPseudoElementsToDocument(cascade);
}

// What a set of rules require of the elements they match.
interface RuleSubjects {
	// Whether one could match any element.
	any: boolean;
	keys: KeySet;
	// The shadow trees' sheets with a rule for their host, which no key
	// describes.
	hostSheets: Set<SheetRules> | null;
	// Whether a rule matches slotted elements, or the parts of a page's trees.
	slotted: boolean;
	parts: boolean;
}

interface PseudoSubjects {
	// The rules that give an element a ::before or ::after.
	generating: RuleSubjects;
	// The rules by which a ::before or ::after changes a counter.
	counting: RuleSubjects;
	// The rules that make it a list item, which has a ::marker.
	listItems: RuleSubjects;
	// The shadow trees' sheets that are included. One no tree uses any more
	// stays, since extra keys only cost a lookup.
	sheets: Set<SheetRules>;
	// Whether every tree's sheets are.
	current: boolean;
}

function createRuleSubjects(): RuleSubjects {
	return {
		any: false,
		keys: copyKeySet(undefined),
		hostSheets: null,
		slotted: false,
		parts: false,
	};
}

function getPseudoSubjects(cascade: Cascade): PseudoSubjects {
	let subjects = cascade.pseudoSubjects;
	if (subjects?.current) {
		return subjects;
	}
	const quirks = cascade.document.compatMode === "BackCompat";
	if (subjects === null) {
		subjects =
			cascade.pseudoSubjects =
			{
				generating: createRuleSubjects(),
				counting: createRuleSubjects(),
				listItems: createRuleSubjects(),
				sheets: new Set(),
				current: false,
			};
		// Lists reset the implicit list-item counter, and their items have the
		// markers it numbers. The UA sheet makes a details' summary a list item
		// for its disclosure marker.
		for (const tag of ["ol", "ul", "li", "summary"]) {
			addKey(subjects.listItems.keys, tag);
		}
		addPseudoSubjects(subjects, cascade.parsedRules, null, quirks);
	}
	for (const sheet of getTreeSheets(cascade)) {
		if (!subjects.sheets.has(sheet)) {
			subjects.sheets.add(sheet);
			addPseudoSubjects(subjects, sheet.rules, sheet, quirks);
		}
	}
	subjects.current = true;
	return subjects;
}

// Whether the rule could give an element a pseudo-element that is attached.
// ::placeholder, ::selection and ::part style nodes already in the UA shadow
// trees.
function mayAttachPseudoElement(rule: ParsedCSSRule): boolean {
	const type = getComplex(rule).pseudoElement?.name;
	if (type === "before" || type === "after") {
		return mayGiveContent(rule);
	}
	return (type === undefined || type === "part" || type === "slotted") &&
		isListItemRule(rule);
}

// Adds what the rules that could give an element a pseudo-element require of
// it.
function addPseudoSubjects(
	subjects: PseudoSubjects,
	rules: readonly ParsedCSSRule[],
	sheet: SheetRules | null,
	quirks: boolean,
): void {
	for (let index = 0; index < rules.length; index++) {
		const rule = rules[index];
		const type = getComplex(rule).pseudoElement?.name;
		const generated = type === "before" || type === "after";
		if (mayAttachPseudoElement(rule)) {
			addRuleSubject(
				generated ? subjects.generating : subjects.listItems,
				rule,
				sheet,
				quirks,
			);
		}
		if (generated && declaresCounterProperties(rule)) {
			addRuleSubject(subjects.counting, rule, sheet, quirks);
		}
	}
}

function addRuleSubject(
	subjects: RuleSubjects,
	rule: ParsedCSSRule,
	sheet: SheetRules | null,
	quirks: boolean,
): void {
	if (getComplex(rule).pseudoElement?.name === "part" || isOfPart(rule)) {
		// The UA sheet's are for the parts of built-in controls.
		subjects.parts ||= rule.origin === "author";
	} else if (isOfSlotted(rule)) {
		subjects.slotted = true;
	} else if (rule.reach === "host" && sheet !== null) {
		(subjects.hostSheets ??= new Set()).add(sheet);
	} else {
		const filed = quirks ? null : getFiledKeys(rule, quirks);
		if (filed === null) {
			subjects.any = true;
			return;
		}
		for (const key of filed) {
			addKey(subjects.keys, key === ":root" ? "html" : key);
		}
	}
}

// Whether a rule could give the pseudo-element content. This avoids building
// the full pseudo-element style only to find that `content` is "none". False
// positives are safe. It returns false early when a document has no
// pseudo-element rules beyond the UA button brackets.
function pseudoRuleCouldMatch(
	cascade: Cascade,
	element: Element,
	pseudoType: string,
): boolean {
	if (pseudoType === "::marker") {
		// Markers exist only on display:list-item boxes, and only one inside
		// the box is a node.
		return mayBeListItem(cascade, element) &&
			markerMayBeInside(cascade, element);
	}
	if (!hasPseudoRules(cascade, pseudoType)) {
		return false;
	}
	const kind = getRuleKind(cascade, element);
	if (kind !== null && !import.meta.litest) {
		return kindGivesContent(cascade, element, kind, pseudoType);
	}
	const gives = anyGivesContent(
		cascade,
		element,
		getPseudoCandidates(cascade, element).get(pseudoType) ?? NO_RULES,
	);
	if (
		kind !== null && gives !== withoutTrace(cascade, () =>
			kindGivesContent(cascade, element, kind, pseudoType))
	) {
		throw createInvariantError(
			`The kind of <${getLocalName(element)}> is wrong about its ${pseudoType}`,
		);
	}
	return gives;
}

function anyGivesContent(
	cascade: Cascade,
	element: Element,
	rules: readonly ParsedCSSRule[],
): boolean {
	// Rules with the same selector share its matcher, so one that failed fails
	// again.
	let missed: Set<CompiledSelector> | null = null;
	const candidates = narrowCandidates(rules, "content", mayGiveContent);
	const filter = getAncestorFilter(cascade, element);
	for (let index = 0; index < candidates.length; index++) {
		const rule = candidates[index];
		if (
			(missed !== null && !reachesHost(rule) && missed.has(rule.selector)) ||
			!subjectCouldMatch(element, rule) ||
			!hostAncestorsCouldMatch(filter, rule)
		) {
			continue;
		}
		if (ruleSelectorMatches(element, rule)) {
			return true;
		}
		if (!reachesHost(rule)) {
			(missed ??= new Set()).add(rule.selector);
		}
	}
	return false;
}

function mayBeListItem(cascade: Cascade, element: Element): boolean {
	const name = getHTMLLocalName(element);
	if (name === "li" || name === "summary") {
		return true;
	}
	// A style that is already made tells without matching.
	const slots = cascade.unsettled.size > 0
		? undefined
		: cascade.computedStyleCache.get(element);
	if (slots === undefined) {
		if (isListItemBlock(readInlineBlock(element))) {
			return true;
		}
		if (!cascade.summary.listItemRulesExist) {
			return false;
		}
		const {listItems} = getPseudoSubjects(cascade);
		if (!couldBeSubject(cascade, listItems, element)) {
			return false;
		}
		// A rule for a part or a slotted element selects it from another tree.
		if (
			!(listItems.parts && hasAttributeByName(element, "part")) &&
			!(listItems.slotted &&
				getSlotOf(element as unknown as DOMElement) !== null)
		) {
			return anyRuleMatches(cascade, element, "list-item", isListItemRule);
		}
	}
	return (slots ?? computedSlotsFor(cascade, element))
		.computedValue("display") === "list-item";
}

// Whether a list item's marker may be inside, which its style then tells for
// certain. Page rules seldom put one there, and without one only a style
// attribute or the UA sheet's summary rule does.
function markerMayBeInside(cascade: Cascade, element: Element): boolean {
	return cascade.summary.insideMarkerRulesExist ||
		mayInheritInsideMarker(element);
}

// Whether an inside marker position may be inherited when no author rule sets
// it. Then it can only come from a style attribute or the UA sheet's summary
// rule.
function mayInheritInsideMarker(element: Element): boolean {
	for (
		let at: Element | null = element; at !== null; at = flatParentElement(at)
	) {
		if (
			getHTMLLocalName(at) === "summary" ||
			mayPlaceMarkerInside(readInlineBlock(at))
		) {
			return true;
		}
	}
	return false;
}

// Whether the block may make a list item, by its own display, its parent's or
// one in a variable.
function isListItemBlock(block: CSSValues.DeclarationBlock): boolean {
	return ["display", "all"].some((property) => {
		const value = CSSValues.getDeclaredValue(block, property);
		return value !== undefined && (
			CSSValues.mentions(value, "list-item") ||
			CSSValues.mentions(value, "inherit") ||
			CSSValues.holdsVariables(value)
		);
	});
}

function isListItemRule(rule: ParsedCSSRule): boolean {
	return isListItemBlock(rule.block);
}

// Whether the block may put its markers inside: it declares a
// list-style-position other than outside, or `all`.
function mayPlaceMarkerInside(block: CSSValues.DeclarationBlock): boolean {
	const position = CSSValues.getDeclaredValue(block, "list-style-position");
	return (position !== undefined && position !== "outside") ||
		CSSValues.getDeclaredValue(block, "all") !== undefined;
}

// Caches the rules in a candidate list that pass the test called `name`. A
// list keeps the same rules until they change, so each test runs once per
// list, not once per element.
const narrowedCandidates = new WeakMap<
	readonly ParsedCSSRule[],
	Map<string, ParsedCSSRule[]>
>();

function narrowCandidates(
	candidates: readonly ParsedCSSRule[],
	name: string,
	keep: (rule: ParsedCSSRule) => boolean,
): ParsedCSSRule[] {
	let byName = narrowedCandidates.get(candidates);
	if (byName === undefined) {
		narrowedCandidates.set(candidates, (byName = new Map()));
	}
	let kept = byName.get(name);
	if (kept === undefined) {
		byName.set(name, (kept = candidates.filter(keep)));
	}
	return kept;
}

// Returns the pseudo-element rules that could match through the host, in
// cascade order, by pseudo-element. All types are filed in one pass at the
// first request, in the cache that narrowCandidates uses, with the whole list
// under "".
function getPseudoCandidates(
	cascade: Cascade,
	host: Element,
): ReadonlyMap<string, readonly ParsedCSSRule[]> {
	const candidates = getCandidateRules(cascade, null, host).rules;
	let byName = narrowedCandidates.get(candidates);
	if (byName === undefined) {
		narrowedCandidates.set(candidates, (byName = new Map()));
	}
	if (!byName.has("")) {
		byName.set("", candidates);
		for (const rule of candidates) {
			addToType(byName, rule);
		}
	}
	return byName;
}

// Whether a rule for the element itself, not one of its pseudo-elements,
// that `wanted` picks matches it. `name` names the test.
function anyRuleMatches(
	cascade: Cascade,
	element: Element,
	name: string,
	wanted: (rule: ParsedCSSRule) => boolean,
): boolean {
	const candidates = narrowCandidates(
		getCandidateRules(cascade, element).rules,
		name,
		(rule) => getPseudoElement(rule) === undefined && wanted(rule),
	);
	for (const rule of candidates) {
		if (
			subjectCouldMatch(element, rule) && ruleSelectorMatches(element, rule)
		) {
			return true;
		}
	}
	return false;
}

// Whether a pseudo-element rule passes the host's ancestor filter. The rule's
// compounds describe its host, so the filter applies as it does to an
// element's rules, unless they describe a shadow host or a slot.
function hostAncestorsCouldMatch(
	filter: Uint32Array,
	rule: ParsedCSSRule,
): boolean {
	const complex = getComplex(rule);
	const bits = getRuleFiling(complex).ancestorBits;
	return bits === undefined ||
		hasFilterBits(filter, bits) ||
		isOfPart(rule) ||
		isOfSlotted(rule) ||
		complex.host ||
		!!rule.scopes;
}

// Whether the element has the tag the rule's subject requires. This rules out
// most elements without running the selector. Ids and classes were already
// checked when the candidates were found. A ::part() rule only applies to an
// element with a part attribute, and its compounds describe the host, as do
// those of a :host rule.
function subjectCouldMatch(element: Element, rule: ParsedCSSRule): boolean {
	if (isOfPart(rule)) {
		return hasAttributeByName(element, "part");
	}
	if (reachesHost(rule)) {
		return true;
	}
	const tag = getSubjectTag(rule);
	if (tag === undefined) {
		return true;
	}
	const local = getLocalName(element);
	return local === tag || toASCIILowercase(local) === tag;
}

// Whether the rule can create a ::before or ::after. They exist only if they
// have content, which isn't inherited, so a rule must set it. The common
// reset `*, ::before, ::after { box-sizing: border-box }` matches everything
// and creates none.
function mayGiveContent(rule: ParsedCSSRule): boolean {
	return CSSValues.getDeclaredValue(rule.block, "content") !== undefined ||
		CSSValues.getDeclaredValue(rule.block, "all") !== undefined;
}

function attachPseudoElementToElementForType(
	cascade: Cascade,
	element: Element,
	pseudoType: string,
): void {
	// Continue if the pseudo-element already exists, so that it is removed when
	// its rule stops matching.
	if (
		!pseudoRuleCouldMatch(cascade, element, pseudoType) &&
		!pseudoElement(element, pseudoType)
	) {
		return;
	}

	if (pseudoType === "::marker" && !hasInsideMarker(cascade, element)) {
		removePseudoElement(cascade, element, "::marker");
		return;
	}

	const styles = computePseudoElementStyle(cascade, element, pseudoType);
	const content = getPseudoContent(cascade, element, pseudoType, styles);
	const existing = pseudoElement<Element>(element, pseudoType);

	// Keep the existing node and change only its text. Layout keys the
	// pseudo-element's boxes by node, so a new node would orphan them.
	if (content === null) {
		if (existing) {
			removePseudoElement(cascade, element, pseudoType);
		}
		return;
	}
	if (pseudoType === "::marker") {
		const parent = getParentNode(element as unknown as DOMNode)!;
		const lists = (cascade.markerParents ??= new WeakMap());
		if (!lists.has(parent)) {
			lists.set(parent, getListNumbering(parent as unknown as ListParent));
		}
	}
	if (existing) {
		const text = existing.firstChild as Text;
		if (text.data !== content) {
			text.data = content;
			cascade.layout.invalidate(text);
		}
		return;
	}
	const node = ensurePseudoElement<Element>(element, pseudoType);
	cascade.pseudoHosts.add(element);
	appendChildNode(node, element.ownerDocument.createTextNode(content));
	cascade.layout.invalidate(element);
}

function removePseudoElement(
	cascade: Cascade,
	element: Element,
	pseudoType: string,
): void {
	if (!pseudoElement(element, pseudoType)) {
		return;
	}
	dropPseudoElement(element, pseudoType);
	cascade.layout.invalidate(element);
}

/** The CSSOM interfaces a window exposes, by name. */
export const CSSOM_INTERFACES = {
	CSSStyleSheet,
	StyleSheetList,
	CSSRuleList,
	CSSRule,
	CSSStyleRule,
	CSSGroupingRule,
	CSSConditionRule,
	CSSMediaRule,
	CSSSupportsRule,
	CSSImportRule,
	CSSKeyframesRule,
	CSSKeyframeRule,
	CSSNamespaceRule,
	CSSPageRule,
	CSSFontFaceRule,
	CSSCounterStyleRule,
	CSSPropertyRule,
	CSSFontPaletteValuesRule,
	CSSFontFeatureValuesRule,
	CSSContainerRule,
	CSSLayerBlockRule,
	CSSLayerStatementRule,
	CSSScopeRule,
	CSSStartingStyleRule,
	MediaList,
	CSSStyleDeclaration,
	CSSStyleProperties,
};

// The window's getComputedStyle and CSS namespace, which read this
// cascade.
function installWindowMembers(cascade: Cascade): void {
	const window = cascade.window;
	window.getComputedStyle = windowMember(
		window,
		"getComputedStyle",
		(
			element: Element,
			pseudoElt?: string | null,
		): globalThis.CSSStyleDeclaration =>
			getPageView(
				getResolvedStyle(cascade, element, pseudoElt) as unknown as
					CSSStyleDeclaration,
				element,
				pseudoElt ?? "",
			) as unknown as globalThis.CSSStyleDeclaration,
	) as typeof window.getComputedStyle;
	Object.assign(window, {CSS: createCSSNamespace(cascade.document)});
}

// The element's inline style declaration, one per element for its lifetime.
function getInlineStyle(element: Element): globalThis.CSSStyleDeclaration {
	let style = inlineStyles.get(element);
	if (!style) {
		style = new CSSStyleProperties({element});
		inlineStyles.set(element, style);
	}
	return style as unknown as globalThis.CSSStyleDeclaration;
}

/**
 * The sheets a tree declares, as document.styleSheets lists them. A
 * disconnected shadow root has none, since its <style>s have none.
 */
function getStyleSheets(
	tree: Document | ShadowRoot,
): globalThis.StyleSheetList {
	const list = new StyleSheetList(
		isShadowRoot(tree) && !tree.isConnected ? [] : getDeclaredStyleSheets(tree),
	);
	syncIndexed(list);
	return list as unknown as globalThis.StyleSheetList;
}

/** The tree's adopted sheets, as the observable array the setter replaces. */
function getAdoptedStyleSheets(tree: Node): globalThis.CSSStyleSheet[] {
	let list = adoptedSheets.get(tree);
	if (!list) {
		adoptedSheets.set(tree, (list = []));
	}
	return observableAdopted(tree, list) as unknown as globalThis.CSSStyleSheet[];
}

function adoptStyleSheets(tree: Node, sheets: unknown): void {
	adopt(tree, sheets);
	syncAdoptedSheets(tree);
}

// Updates the cascade after a tree's adopted sheets change. A shadow tree
// only updates its own sheets, and one whose host isn't connected reads them
// when it is registered. The document's adopted sheets come after its other
// sheets, so appended ones can be parsed alone, like an appended <style>.
function syncAdoptedSheets(tree: Node): void {
	const cascade = getTreeCascade(tree);
	if (cascade === undefined) {
		return;
	}
	if (isShadowRoot(tree)) {
		if (cascade.shadowRoots.has(tree) || tree.host.isConnected) {
			cascade.syncShadowRoot(tree);
			requestSheetFrame(cascade);
		}
		return;
	}
	if (
		cascade.stylesheetsDirty ||
		cascade.documentSheets === null ||
		cascade.parsing ||
		!appendDocumentSheets(cascade)
	) {
		cascade.syncStylesheets();
	}
	requestSheetFrame(cascade);
}

// Updates a document's cascade after the rules of a sheet it or its shadow
// trees adopt change.
function adoptedSheetChanged(document: Document, sheet: CSSStyleSheet): void {
	const cascade = documentCascades.get(document);
	if (cascade === undefined) {
		return;
	}
	if (adoptedSheets.get(document)?.includes(sheet)) {
		cascade.syncStylesheets();
	}
	for (const root of cascade.shadowRoots) {
		if (adoptedSheets.get(root)?.includes(sheet)) {
			syncShadowRoot(cascade, root);
		}
	}
	requestSheetFrame(cascade);
}

// Requests a frame after a sheet changed through the CSSOM. No mutation
// record covers such a change, so the request is made from a microtask, as it
// is when records are delivered.
function requestSheetFrame(cascade: Cascade): void {
	if (!cascade.layout.built) {
		return;
	}
	cascade.layout.invalidateFrame(false);
	const document = cascade.document;
	queueMicrotask(() => requestRender(document));
}

/**
 * The layout engine moved geometry, so the used values measured under it are
 * stale.
 */
export function usedValuesChanged(document: object): void {
	const cascade = documentCascades.get(document);
	if (cascade !== undefined) {
		cascade.usedStale = true;
	}
}

const inlineStyle: PropertyDescriptor = {
	get(this: Element): globalThis.CSSStyleDeclaration {
		return getInlineStyle(this);
	},
	set(this: Element, value: unknown): void {
		getInlineStyle(this).cssText = value == null ? "" : `${value}`;
	},
	configurable: true,
	enumerable: true,
};
for (const type of [DOMHTMLElement, DOMSVGElement, DOMMathMLElement]) {
	Object.defineProperty(type.prototype, "style", inlineStyle);
}

const treeSheets: PropertyDescriptorMap = {
	styleSheets: {
		get(this: DOMDocument | DOMShadowRoot): globalThis.StyleSheetList {
			return getStyleSheets(this);
		},
		configurable: true,
		enumerable: true,
	},
	adoptedStyleSheets: {
		get(this: DOMDocument | DOMShadowRoot): globalThis.CSSStyleSheet[] {
			return getAdoptedStyleSheets(this);
		},
		set(this: DOMDocument | DOMShadowRoot, value: unknown): void {
			adoptStyleSheets(this, value);
		},
		configurable: true,
		enumerable: true,
	},
};
Object.defineProperties(DOMDocument.prototype, treeSheets);
Object.defineProperties(DOMShadowRoot.prototype, treeSheets);

Object.defineProperty(DOMHTMLStyleElement.prototype, "sheet", {
	// Null out of the document, as in a browser.
	get(this: DOMHTMLStyleElement): globalThis.CSSStyleSheet | null {
		return this.isConnected
			? (getSheet(this) as unknown as globalThis.CSSStyleSheet)
			: null;
	},
	configurable: true,
	enumerable: true,
});
