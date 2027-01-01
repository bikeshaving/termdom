import * as Runtime from "css-tree/dist/csstree.esm";

import {copyString} from "./text.ts";

// The CSS text parser behind this engine's CSSOM: it turns stylesheet,
// selector and value text into ASTs, which cssom.ts serializes per the
// CSSOM algorithms and matches the cascade against. Only the parse,
// generate and lexer surface is consumed.
export interface CSSTreeNode {
	type: string;
	[key: string]: unknown;
}

export interface ParseOptions {
	context?: string;
	atrule?: string;
	positions?: boolean;
	parseAtrulePrelude?: boolean;
	parseRulePrelude?: boolean;
	parseValue?: boolean;
	parseCustomProperty?: boolean;
	onParseError?(error: Error): void;
}

type Parse = (text: string, options?: ParseOptions) => CSSTreeNode;

export interface Span {
	start: {offset: number};
	end: {offset: number};
}

/** A node of a parsed value. */
export interface ValueNode {
	type: string;
	name?: string;
	value?: string;
	unit?: string;
	children?: {toArray(): ValueNode[]};
	left?: ValueNode | null;
	right?: ValueNode | null;
	loc?: Span | null;
}

/** A rule, at-rule or declaration of a parsed stylesheet. */
export interface StyleSheetNode {
	type: string;
	name?: string;
	prelude?: {type: string; value?: string} | null;
	block?: {children: {toArray(): StyleSheetNode[]}} | null;
	property?: string;
	value?: {
		type: string;
		value?: string;
		loc?: Span | null;
		children?: {toArray(): ValueNode[]} | null;
	} | null;
	important?: boolean | string;
	children?: {toArray(): StyleSheetNode[]} | null;
}

/** A selector AST node. */
export interface SelectorNode {
	type: string;
	name?: string | {type: string; name: string};
	matcher?: string | null;
	value?: {type: string; value?: string; name?: string} | null;
	flags?: string | null;
	children?: {toArray(): SelectorNode[]} | SelectorNode[] | null;
	nth?: SelectorNode | null;
	selector?: SelectorNode | null;
	a?: string | null;
	b?: string | null;
}

/** A node of a parsed `@supports` prelude. */
export interface SupportsNode {
	type: string;
	name?: string;
	feature?: string;
	property?: string;
	loc?: Span | null;
	children?: {toArray(): SupportsNode[]} | null;
	declaration?: SupportsNode | null;
	value?: SupportsNode | null;
}

/** A query of a parsed media query list. */
export interface MediaQueryNode {
	modifier?: string | null;
	mediaType?: string | null;
	condition?: MediaConditionNode | null;
}

export interface MediaConditionNode {
	type: string;
	name?: string;
	loc?: Span | null;
	value?: ValueNode | null;
	children?: {toArray(): MediaConditionNode[]} | null;
	left?: ValueNode | null;
	leftComparison?: string | null;
	middle?: ValueNode | null;
	rightComparison?: string | null;
	right?: ValueNode | null;
}

/** A top-level node of a parsed `@container` prelude. */
export interface ContainerPreludeNode {
	type: string;
	name?: string;
	loc?: Span | null;
}

/** A node of a parsed `@scope` prelude. */
export interface ScopePreludeNode {
	type: string;
	loc?: Span | null;
	root?: ScopePreludeNode | null;
	limit?: ScopePreludeNode | null;
}

/** A top-level node of a parsed `@namespace` prelude. */
export interface NamespacePreludeNode {
	type: string;
	name?: string;
	value?: string;
}

/** A node of a parsed `@layer` prelude. */
export interface LayerPreludeNode {
	type: string;
	name?: string;
	children?: {toArray(): LayerPreludeNode[]} | null;
}

/** A node of a parsed `@import` prelude. */
export interface ImportPreludeNode {
	type: string;
	name?: string;
	value?: string;
	loc?: Span | null;
	children?: {toArray(): ImportPreludeNode[]} | null;
}

export const generate: (node: CSSTreeNode) => string = Runtime.generate;

/** Calls `visit` with each token's type and where it starts and ends. */
export const tokenize: (
	text: string,
	visit: (type: number, start: number, end: number) => void,
) => void = Runtime.tokenize;

export interface MatchResult {
	matched: unknown;
	error: Error | null;
}

export const ident: {
	decode(text: string): string;
	encode(text: string): string;
} = {
	// css-tree joins a name a character at a time, which JavaScriptCore keeps
	// as a string object per character.
	decode: (text) => copyString(Runtime.ident.decode(text)),
	encode: Runtime.ident.encode,
};

/** Reads a string token, or a url() token, as the text it stands for. */
export const string: {decode(token: string): string} = Runtime.string;
export const url: {decode(token: string): string} = Runtime.url;

export interface Lexer {

	/** An error for a name the grammars do not describe. */
	checkPropertyName(property: string): Error | undefined;
	checkAtruleDescriptorName(
		atRule: string,
		descriptor: string,
	): Error | undefined;
	match(syntax: string, value: CSSTreeNode | string): MatchResult;
	matchProperty(property: string, value: CSSTreeNode | string): MatchResult;
	matchAtruleDescriptor(
		atRule: string,
		descriptor: string,
		value: CSSTreeNode | string,
	): MatchResult;
}

/** The tokenizer's token type numbers, by name. */
export const tokenTypes: Record<string, number> = Runtime.tokenTypes;

/** How a token changes the number of open brackets. */
export function getNesting(type: number): number {
	switch (type) {
		case tokenTypes.Function:
		case tokenTypes.LeftParenthesis:
		case tokenTypes.LeftSquareBracket:
		case tokenTypes.LeftCurlyBracket:
			return 1;
		case tokenTypes.RightParenthesis:
		case tokenTypes.RightSquareBracket:
		case tokenTypes.RightCurlyBracket:
			return -1;
		default:
			return 0;
	}
}

// css-tree reads a style block's items as declarations, and one that
// fails becomes a Raw node running to the next semicolon, so `.title {}`
// nested in a rule vanished with everything after it. CSS Syntax reads an
// item that is not a declaration as a nested rule (css-nesting-1 §2), and
// so does this: a declaration is tried first, and an item that fails, or
// that holds a {} block without being a custom property, is read again as
// a rule.
const {
	AtKeyword,
	Comma,
	Comment,
	EOF,
	LeftCurlyBracket,
	RightCurlyBracket,
	Semicolon,
	WhiteSpace,
} = Runtime.tokenTypes;

interface BlockParser {
	eof: boolean;
	tokenType: number;
	tokenIndex: number;
	tokenStart: number;
	createList(): {push(node: unknown): void};
	eat(type: number): void;
	next(): void;
	skip(count: number): void;
	getTokenType(index: number): number;
	lookupType(offset: number): number;
	getLocation(start: number, end: number): unknown;
	parseWithFallback(consumer: unknown, fallback: unknown): unknown;
	consumeUntilSemicolonIncluded: unknown;
	Raw(consumer: unknown, excludeWhiteSpace: boolean): unknown;
	Rule(): unknown;
	Declaration(): {property?: string};
	Atrule(isStyleBlock: boolean): unknown;
}

// Whether a token of the type stands between `start` and the parser's place.
function holdsToken(parser: BlockParser, start: number, type: number): boolean {
	for (let index = start; index < parser.tokenIndex; index++) {
		if (parser.getTokenType(index) === type) {
			return true;
		}
	}
	return false;
}

// Whether a {} block comes before the item ends.
function startsRule(parser: BlockParser): boolean {
	for (let offset = 0; ; offset++) {
		switch (parser.lookupType(offset)) {
			case LeftCurlyBracket:
				return true;
			case EOF:
			case RightCurlyBracket:
			case Semicolon:
				return false;
		}
	}
}

function consumeBlockItem(this: BlockParser, nests: boolean): unknown {
	if (this.tokenType === Semicolon) {
		return this.Raw(this.consumeUntilSemicolonIncluded, true);
	}
	const start = this.tokenIndex;
	let declaration: {property?: string} | null;
	try {
		declaration = this.Declaration();
	} catch (_err) {
		declaration = null;
	}
	if (
		declaration !== null &&
		(String(declaration.property ?? "").startsWith("--") ||
			!holdsToken(this, start, LeftCurlyBracket))
	) {
		if (this.tokenType === Semicolon) {
			this.next();
		}
		return declaration;
	}
	this.skip(start - this.tokenIndex);
	const consumeRaw = function (this: BlockParser): unknown {
		return this.Raw(this.consumeUntilSemicolonIncluded, true);
	};
	return nests && startsRule(this)
		? this.parseWithFallback(this.Rule, consumeRaw)
		: consumeRaw.call(this);
}

// Reads items up to the end of the text or a closing bracket.
function readBlockItems(
	this: BlockParser,
	children: {push(node: unknown): void},
	isStyleBlock: boolean,
	nests: boolean,
): void {
	while (!this.eof) {
		switch (this.tokenType) {
			case RightCurlyBracket:
				return;
			case WhiteSpace:
			case Comment:
				this.next();
				break;
			case AtKeyword:
				children.push(
					this.parseWithFallback(
						() => this.Atrule(isStyleBlock),
						function (this: BlockParser) {
							return this.Raw(null, true);
						},
					),
				);
				break;
			default:
				children.push(
					isStyleBlock
						? consumeBlockItem.call(this, nests)
						: this.parseWithFallback(this.Rule, function (this: BlockParser) {
							return this.Raw(null, true);
						}),
				);
		}
	}
}

function parseBlock(this: BlockParser, isStyleBlock: boolean): unknown {
	const start = this.tokenStart;
	const children = this.createList();
	this.eat(LeftCurlyBracket);
	readBlockItems.call(this, children, isStyleBlock, true);
	if (!this.eof) {
		this.eat(RightCurlyBracket);
	}
	return {
		type: "Block",
		loc: this.getLocation(start, this.tokenStart),
		children,
	};
}

// A style attribute's text, which reads as what stands inside a style block,
// except that a nested rule is a bad declaration, and runs on to the next `;`.
function parseDeclarationList(this: BlockParser): unknown {
	const children = this.createList();
	readBlockItems.call(this, children, true, false);
	while (!this.eof) {
		// A bracket that closes nothing starts a bad declaration.
		children.push(this.Raw(this.consumeUntilSemicolonIncluded, true));
		readBlockItems.call(this, children, true, false);
	}
	return {type: "DeclarationList", loc: null, children};
}

interface SelectorListParser {
	eof: boolean;
	tokenType: number;
	createList(): {push(node: unknown): void};
	next(): void;
	error(message: string): never;
	getLocationFromList(list: unknown): unknown;
	Selector(): unknown;
}

// css-tree's own takes a list that ends in a comma, which has an empty
// selector at its end.
function parseSelectorList(this: SelectorListParser): unknown {
	const children = this.createList();
	while (true) {
		if (this.eof) {
			this.error("Selector is expected");
		}
		children.push(this.Selector());
		if (this.tokenType !== Comma) {
			break;
		}
		this.next();
	}
	return {
		type: "SelectorList",
		loc: this.getLocationFromList(children),
		children,
	};
}

interface GrammarLexer extends Lexer {
	properties: Record<string, {syntax: unknown}>;
	types: Record<string, {syntax: unknown}>;
	addProperty_(name: string, syntax: string): void;
	addType_(name: string, syntax: string): void;
}

interface SyntaxConfig {
	node: Record<string, object>;
	[key: string]: unknown;
}

// The property index's grammars, with entries the index states from an
// older spec level brought up to date. The deprecated system colors still
// parse, per CSS Color 4. Each entry extends the grammar the index states.
const PROPERTY_GRAMMARS: Record<string, string> = {
	"alignment-baseline": "| text-bottom | text-top",
	"text-align":
		"| -webkit-left | -webkit-center | -webkit-right | -moz-left | -moz-center | -moz-right",
	"baseline-shift": "| top | center | bottom",
	display: "| [ block | inline ]? math",
	"outline-color": "| invert",
};

const TYPE_GRAMMARS: Record<string, string> = {
	color: "| <deprecated-system-color>",
	"family-name":
		"| generic( <custom-ident>+ ) | -webkit-generic( <custom-ident>+ )",
};

// css-tree builds its default syntax, lexer included, when it loads, and a
// fork builds a second lexer of over a thousand grammar entries. The
// default lexer takes the amended grammars, and the fork holds the parser
// that reads nested rules, with an empty dictionary.
const grammarLexer = Runtime.lexer as GrammarLexer;
export const lexer: Lexer = grammarLexer;
const generateGrammar: (ast: unknown) => string =
	Runtime.definitionSyntax.generate;
for (const [name, extension] of Object.entries(PROPERTY_GRAMMARS)) {
	grammarLexer.addProperty_(
		name,
		generateGrammar(grammarLexer.properties[name].syntax) + " " + extension,
	);
}
for (const [name, extension] of Object.entries(TYPE_GRAMMARS)) {
	grammarLexer.addType_(
		name,
		generateGrammar(grammarLexer.types[name].syntax) + " " + extension,
	);
}

interface TokenBuffers {
	offsetAndType: Uint32Array | null;
	balance: Uint32Array | null;
	tokenStart: number;
	getFirstListNode(list: unknown): {loc: Span} | null;
	getLastListNode(list: unknown): {loc: Span} | null;
	getLocation(start: number, end: number): Span | null;
	getLocationFromList(list: unknown): Span | null;
}

const parser = (
	Runtime.fork as (
		extend: (base: SyntaxConfig) => SyntaxConfig,
	) => {parse: Parse}
)((base) => ({
	...base,
	generic: false,
	types: null,
	properties: null,
	atrules: null,
	parseContext: {
		...(base.parseContext as object),
		tokenBuffers(this: TokenBuffers): TokenBuffers {
			return this;
		},
	},
	node: {
		...base.node,
		Block: {...base.node.Block, parse: parseBlock},
		DeclarationList: {
			...base.node.DeclarationList,
			parse: parseDeclarationList,
		},
		SelectorList: {...base.node.SelectorList, parse: parseSelectorList},
	},
}));

// The parser clears its whole balance buffer before each parse (css-tree issue
// #379), and css-tree never makes one under 16K entries. So each parse gets
// only as much of this one as its text can fill. A longer text gets buffers of
// its own, let go after it.
const MAX_KEPT_TEXT = 16 * 1024 - 1;
const balanceBuffer = new Uint32Array(MAX_KEPT_TEXT + 1);
const tokenBuffers = (
	parser.parse as unknown as (
		text: string,
		options: {context: string},
	) => TokenBuffers
)("", {context: "tokenBuffers"});

// A node's position is read for its offsets alone, so a parse with
// positions records those and skips css-tree's line and column table,
// which it builds over the whole text.
let recordsOffsets = false;
tokenBuffers.getLocation = (start, end) =>
	recordsOffsets ? {start: {offset: start}, end: {offset: end}} : null;
tokenBuffers.getLocationFromList = function (
	this: TokenBuffers,
	list: unknown,
): Span | null {
	if (!recordsOffsets) {
		return null;
	}
	const head = this.getFirstListNode(list);
	const tail = this.getLastListNode(list);
	return {
		start: {offset: head === null ? this.tokenStart : head.loc.start.offset},
		end: {offset: tail === null ? this.tokenStart : tail.loc.end.offset},
	};
};

/**
 * Parses CSS text. Selectors, values and preludes never reach a block,
 * so they read as css-tree's default syntax reads them.
 */
export function parse(text: string, options?: ParseOptions): CSSTreeNode {
	recordsOffsets = options?.positions === true;
	const fits = text.length <= MAX_KEPT_TEXT;
	tokenBuffers.balance = fits
		? balanceBuffer.subarray(0, text.length + 1)
		: null;
	try {
		return parser.parse(text, options);
	} finally {
		if (!fits) {
			tokenBuffers.offsetAndType = null;
			tokenBuffers.balance = null;
		}
	}
}
