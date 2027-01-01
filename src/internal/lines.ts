import type * as CSSValues from "./cssvalues.ts";

// What lays text out beyond the style record: where it breaks, how wide
// it is, and where a line sits in its box.
export interface TextStyle {
	whiteSpace: string;
	direction: string;
	wordBreak: string;
	overflowWrap: string;
	textIndent: string;
	textAlign: string;
	textTransform: string;
	letterSpacing: string;
	tabSize: string;
	listStyleType: string;
	listStylePosition: string;
	verticalAlign: string;
	lineHeightRows: number;
	zeroSized: boolean;
}

// What a line is made of, in order. `style` is that of the element the piece
// is directly in, whose text it is part of.
export interface InlineBlockLeaf {
	type: "inline-block";
	node: Element;
	style: TextStyle;
	breakResult?: Lines;
	boxModel: CSSValues.BoxModel;
	marginLeft: number;
	marginRight: number;
	contentWidth: number;
	contentHeight: number;
	// The narrowest line it measures the same on, or Infinity where any
	// other width may change it.
	sameFrom: number;
	// For a flex or grid item measured with no width to fit, the width it came
	// out at. Given just that width, it measures the same.
	sameAt?: number;
}

// Where an inline box opens or closes on its line (css2 §10.3.1): its
// margin, border and padding on that side, which take cells of the line.
// Only the first fragment has the start edge and only the last the end.
export interface EdgeLeaf {
	type: "edge";
	node: Element;
	style: TextStyle;
	side: "start" | "end";
	margin: number;
	border: number;
	padding: number;
}

// Where a float was met. It takes no cells, and is on no line.
interface FloatLeaf {
	type: "float";
	node: Element;
	style: TextStyle;
}

export type Leaf =
	InlineBlockLeaf |
	EdgeLeaf |
	FloatLeaf |
	{type: "text"; node: Text; style: TextStyle; content: string} |
	{type: "br"; node: HTMLBRElement; style: TextStyle};

type LeafType = Segment["leaf"]["type"];

/** A piece of a line as it is laid out, before it is packed. */
export interface Segment {
	leaf: Exclude<Leaf, FloatLeaf>;
	x: number;
	width: number;
	processedText: string;

	// The raw-data range this segment renders, trimmed to begin and end on
	// a rendered character, so rendering it reproduces processedText
	// exactly. Both zero for a leaf that is not text.
	dataStart: number;
	dataEnd: number;

	// An atomic inline's top below the line's, and its height, as
	// vertical-align puts it on the line. Zero for anything else.
	dy: number;
	height: number;
}

/** A line as it is laid out, before it is packed. */
export interface Line {
	segments: Segment[];
	y: number;
	width: number;
	height: number;
	// The row the line's text sits on, below the line's top: its baseline,
	// which an atomic inline taller above it pushes down.
	textTop: number;
	// Where floats beside the line leave it room: its first column from the
	// content box's left edge, and how many columns, NaN without floats.
	left: number;
	available: number;
	// The direction the characters were reordered into. Null in logical
	// order (no bidi on the line, or a terminal that reorders for itself).
	visualBase: "ltr" | "rtl" | null;
}

// The numbers of a line, and of a segment.
const FIRST = 0;
const Y = 1;
const LINE_WIDTH = 2;
const LINE_HEIGHT = 3;
const TEXT_TOP = 4;
const LEFT = 5;
const AVAILABLE = 6;
const VISUAL_BASE = 7;
const PER_LINE = 8;

const X = 0;
const WIDTH = 1;
const DATA_START = 2;
const DATA_END = 3;
const DY = 4;
const HEIGHT = 5;
const TYPE = 6;
const PER_SEGMENT = 7;

const VISUAL_BASES = [null, "ltr", "rtl"] as const;
const LEAF_TYPES: readonly LeafType[] = ["text", "br", "edge", "inline-block"];

const NO_NUMBERS = new Float64Array(0);

/**
 * The lines a run of text broke into, and the segments on them. A page keeps
 * these for all of its text, so their numbers are in one array: the lines',
 * then the segments'. A segment is known by its place among all of the run's,
 * and a line holds those from its first up to the next line's.
 */
export class Lines {
	numbers: Float64Array;
	// Each segment's node, or its leaf for an edge or an inline-block.
	leaves: Array<Node | EdgeLeaf | InlineBlockLeaf>;
	count: number;
	// The run's text, white space processed, in logical order.
	text: string;
	maxLineWidth: number;
	totalHeight: number;
	// Whether a line ended where nothing forced it to, so the text is wider
	// unbroken than the width it broke against.
	wrapped: boolean;
	// The width lines broke against, for text-align to offset within. Undefined
	// when the constraint was not finite (nothing to center within).
	containerWidth: number | undefined;
	// The narrowest width the run breaks the same at, or Infinity where any
	// other width may change it.
	sameFrom: number;

	constructor(
		lines: readonly Line[] = [],
		text = "",
		totalHeight = 0,
		wrapped = false,
	) {
		this.count = lines.length;
		this.text = text;
		this.totalHeight = totalHeight;
		this.wrapped = wrapped;
		this.containerWidth = undefined;
		this.sameFrom = Infinity;
		this.maxLineWidth = 0;
		let segmentCount = 0;
		for (let index = 0; index < lines.length; index++) {
			segmentCount += lines[index].segments.length;
		}
		const numbers = lines.length === 0
			? NO_NUMBERS
			: new Float64Array(lines.length * PER_LINE + segmentCount * PER_SEGMENT);
		const leaves: Lines["leaves"] = new Array(segmentCount);
		let segmentIndex = 0;
		for (let index = 0; index < lines.length; index++) {
			const line = lines[index];
			this.maxLineWidth = Math.max(this.maxLineWidth, line.left + line.width);
			const at = index * PER_LINE;
			numbers[at + FIRST] = segmentIndex;
			numbers[at + Y] = line.y;
			numbers[at + LINE_WIDTH] = line.width;
			numbers[at + LINE_HEIGHT] = line.height;
			numbers[at + TEXT_TOP] = line.textTop;
			numbers[at + LEFT] = line.left;
			numbers[at + AVAILABLE] = line.available;
			numbers[at + VISUAL_BASE] = VISUAL_BASES.indexOf(line.visualBase);
			for (const segment of line.segments) {
				const {leaf} = segment;
				const to = lines.length * PER_LINE + segmentIndex * PER_SEGMENT;
				numbers[to + X] = segment.x;
				numbers[to + WIDTH] = segment.width;
				numbers[to + DATA_START] = segment.dataStart;
				numbers[to + DATA_END] = segment.dataEnd;
				numbers[to + DY] = segment.dy;
				numbers[to + HEIGHT] = segment.height;
				numbers[to + TYPE] = LEAF_TYPES.indexOf(leaf.type);
				leaves[segmentIndex++] = leaf.type === "text" || leaf.type === "br"
					? leaf.node
					: leaf;
			}
		}
		this.numbers = numbers;
		this.leaves = leaves;
	}

	/** The same lines, to lay out in a container of another width. */
	copy(): Lines {
		const lines = new Lines(
			undefined,
			this.text,
			this.totalHeight,
			this.wrapped,
		);
		lines.count = this.count;
		lines.numbers = this.numbers;
		lines.leaves = this.leaves;
		lines.maxLineWidth = this.maxLineWidth;
		lines.sameFrom = this.sameFrom;
		return lines;
	}

	/** The line's first segment. */
	getStart(line: number): number {
		return this.numbers[line * PER_LINE + FIRST];
	}

	/** The segment after the line's last. */
	getEnd(line: number): number {
		return line + 1 < this.count
			? this.numbers[(line + 1) * PER_LINE + FIRST]
			: this.leaves.length;
	}

	getY(line: number): number {
		return this.numbers[line * PER_LINE + Y];
	}

	getLineWidth(line: number): number {
		return this.numbers[line * PER_LINE + LINE_WIDTH];
	}

	getLineHeight(line: number): number {
		return this.numbers[line * PER_LINE + LINE_HEIGHT];
	}

	getTextTop(line: number): number {
		return this.numbers[line * PER_LINE + TEXT_TOP];
	}

	getLeft(line: number): number {
		return this.numbers[line * PER_LINE + LEFT];
	}

	getAvailable(line: number): number {
		return this.numbers[line * PER_LINE + AVAILABLE];
	}

	getVisualBase(line: number): "ltr" | "rtl" | null {
		return VISUAL_BASES[this.numbers[line * PER_LINE + VISUAL_BASE]];
	}

	getX(segment: number): number {
		return this.getNumber(segment, X);
	}

	getWidth(segment: number): number {
		return this.getNumber(segment, WIDTH);
	}

	getDataStart(segment: number): number {
		return this.getNumber(segment, DATA_START);
	}

	getDataEnd(segment: number): number {
		return this.getNumber(segment, DATA_END);
	}

	getDY(segment: number): number {
		return this.getNumber(segment, DY);
	}

	getHeight(segment: number): number {
		return this.getNumber(segment, HEIGHT);
	}

	getType(segment: number): LeafType {
		return LEAF_TYPES[this.getNumber(segment, TYPE)];
	}

	getNode(segment: number): Node {
		const type = this.getType(segment);
		const leaf = this.leaves[segment];
		return type === "text" || type === "br"
			? leaf as Node
			: (leaf as EdgeLeaf | InlineBlockLeaf).node;
	}

	/** The segment's leaf if it is an inline box's edge. */
	getEdge(segment: number): EdgeLeaf | null {
		return this.getType(segment) === "edge"
			? this.leaves[segment] as EdgeLeaf
			: null;
	}

	/** The segment's leaf if it is an inline-block. */
	getInlineBlock(segment: number): InlineBlockLeaf | null {
		return this.getType(segment) === "inline-block"
			? this.leaves[segment] as InlineBlockLeaf
			: null;
	}

	getNumber(segment: number, field: number): number {
		return this.numbers[
			this.count * PER_LINE + segment * PER_SEGMENT + field
		];
	}
}

/**
 * Whether two breaks of a run draw the same. An inline-block lays its content
 * out apart, so a line holding one never counts as the same.
 */
export function drawsSameLines(a: Lines, b: Lines): boolean {
	if (
		a.count !== b.count ||
		a.text !== b.text ||
		a.numbers.length !== b.numbers.length
	) {
		return false;
	}
	for (let at = 0; at < a.numbers.length; at++) {
		if (!Object.is(a.numbers[at], b.numbers[at])) {
			return false;
		}
	}
	for (let segment = 0; segment < a.leaves.length; segment++) {
		if (
			a.getNode(segment) !== b.getNode(segment) ||
			a.getInlineBlock(segment) !== null
		) {
			return false;
		}
		const edge = a.getEdge(segment);
		const other = b.getEdge(segment);
		if (
			edge !== null &&
			other !== null &&
			(edge.side !== other.side ||
				edge.margin !== other.margin ||
				edge.border !== other.border ||
				edge.padding !== other.padding)
		) {
			return false;
		}
	}
	return true;
}
