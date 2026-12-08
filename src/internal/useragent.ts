// No painter emits an attribute that did not come from a computed
// style. A selection is inverse because a rule here says
// Highlight/HighlightText.

// Parsed before UA_DOCUMENT_STYLES, so that sheet wins ties. What
// cannot be CSS (a select sized to its widest option, the size
// attribute) is handled by the cascade's getElementDefaults.
export const UA_ELEMENT_STYLES = `
	head { display: none; }
	link { display: none; }
	meta { display: none; }
	script { display: none; }
	style { display: none; }
	title { display: none; }
	@media (scripting: enabled) { noscript { display: none !important; } }
	article { display: block; }
	aside { display: block; }
	blockquote { display: block; border-left: 1px solid; padding-left: 1ch; }
	center { display: block; text-align: -webkit-center; }
	body { display: block; }
	dd { display: block; }
	details { display: block; }
	summary { display: block; cursor: pointer; }
	div { display: block; }
	dl { display: block; }
	dt { display: block; }
	fieldset { display: block; border: 1px solid; padding: 0 1ch; }
	legend { display: block; margin-top: -1lh; font-weight: bold; }
	figcaption { display: block; }
	figure { display: block; }
	footer { display: block; }
	form { display: block; }
	h1 { display: block; }
	h2 { display: block; }
	h3 { display: block; }
	h4 { display: block; }
	h5 { display: block; }
	h6 { display: block; }
	header { display: block; }
	hr { display: block; border-top: 1px solid; }
	html { display: block; }
	li { display: list-item; }
	main { display: block; }
	nav { display: block; }
	ol { display: block; }
	p { display: block; }
	pre { display: block; white-space: pre; }
	progress { display: inline-block; width: 10ch; white-space: pre; }
	meter { display: inline-block; width: 10ch; white-space: pre; }
	section { display: block; }
	ul { display: block; }
	a { display: inline; }
	abbr { display: inline; }
	b { display: inline; font-weight: bold; }
	br { display: inline; }
	cite { display: inline; font-style: italic; }
	code { display: inline; background-color: rgba(0, 0, 0, 0.1); }
	del { display: inline; text-decoration: line-through; }
	dfn { display: inline; font-style: italic; }
	em { display: inline; font-style: italic; }
	i { display: inline; font-style: italic; }
	ins { display: inline; text-decoration: underline; }
	kbd { display: inline; font-weight: bold; text-decoration: underline; }
	label { display: inline; }
	mark { display: inline; }
	q { display: inline; }
	s { display: inline; text-decoration: line-through; }
	samp { display: inline; }
	slot { display: contents; }
	small { display: inline; font-weight: lighter; }
	span { display: inline; }
	strike { display: inline; text-decoration: line-through; }
	strong { display: inline; font-weight: bold; }
	sub { display: inline; }
	sup { display: inline; }
	time { display: inline; }
	u { display: inline; text-decoration: underline; }
	var { display: inline; font-style: italic; }
	button { display: inline-block; cursor: pointer; }
	dialog { display: block; border: 1px solid; padding: 0 1ch; background-color: Canvas; }
	input { display: inline-block; white-space: pre; }
	select { display: inline-block; white-space: pre; }
	textarea { display: inline-block; border: 1px solid; padding: 0 1ch; white-space: pre-wrap; overflow-wrap: break-word; overflow: auto; }
	input, select, textarea { text-align: initial; }
	audio:not([controls]) { display: none !important; }
	caption { display: table-caption; }
	col { display: table-column; }
	colgroup { display: table-column-group; }
	table { display: table; border-collapse: collapse; }
	tbody { display: table-row-group; }
	td { display: table-cell; border-top-width: 1px; border-right-width: 1px; border-bottom-width: 1px; border-left-width: 1px; border-top-style: solid; border-right-style: solid; border-bottom-style: solid; border-left-style: solid; padding-left: 1ch; padding-right: 1ch; }
	tfoot { display: table-footer-group; }
	th { display: table-cell; border-top-width: 1px; border-right-width: 1px; border-bottom-width: 1px; border-left-width: 1px; border-top-style: solid; border-right-style: solid; border-bottom-style: solid; border-left-style: solid; padding-left: 1ch; padding-right: 1ch; font-weight: bold; }
	thead { display: table-header-group; }
	tr { display: table-row; }
	thead, tbody, tfoot, tr { vertical-align: middle; }
	td, th { vertical-align: inherit; }
	input[type=checkbox i], input[type=radio i] { width: 3ch; }
	input[type=range i] { width: 20ch; }
	math { display: inline math; }
	math[display=block i] { display: block math; text-align: center; }
	mi { text-transform: math-auto; }
	annotation, annotation-xml { display: none; }
`;

// Applies in every tree scope, as a browser's UA sheet styles shadow
// trees. A modal dialog centers by inset: 0 and auto margins, as a
// browser's sheet does. Its ::backdrop is Canvas because a cell cannot
// blend a scrim. A popover's ::backdrop is transparent, which keeps a
// dialog shown as a popover from clearing the viewport.
export const UA_DOCUMENT_STYLES = `
	*::selection { background-color: Highlight; color: HighlightText; }
	button::before { content: "[ "; }
	button::after { content: " ]"; }
	input[type=hidden i] { display: none !important; }
	[hidden]:not([hidden=until-found i]) { display: none; }
	a[href] { color: LinkText; text-decoration: underline; }
	/*
	 * Explicit dir values as attribute selectors, so an unrecognized value
	 * matches nothing and inherits; :dir() carries the cases that read the
	 * content. The unicode-bidi halves are not here: nothing reads the
	 * property, since reordering runs per line over the paragraph direction.
	 */
	[dir=ltr i] { direction: ltr; }
	[dir=rtl i] { direction: rtl; }
	[dir=auto i]:dir(ltr), bdi:dir(ltr), input[type=tel i]:dir(ltr) { direction: ltr; }
	[dir=auto i]:dir(rtl), bdi:dir(rtl) { direction: rtl; }
	datalist { display: none; }
	dialog:not([open]) { display: none; }
	dialog:modal {
		position: fixed;
		top: 0; right: 0; bottom: 0; left: 0;
		margin: auto;
	}
	dialog::backdrop { background-color: Canvas; }
	[popover]:not(:popover-open):not(dialog[open]) { display: none; }
	dialog:popover-open { display: block; }
	[popover] {
		position: fixed;
		top: 0; right: 0; bottom: 0; left: 0;
		margin: auto;
		border: 1px solid;
		padding: 0 1ch;
		background-color: Canvas;
	}
	:popover-open::backdrop { background-color: transparent; }
	details > summary:first-of-type {
		display: list-item;
		counter-increment: list-item 0;
		list-style: disclosure-closed inside;
	}
	details[open] > summary:first-of-type { list-style-type: disclosure-open; }
	legend::before, legend::after { content: " "; white-space: pre; }
	/*
	 * Focus on an element that edits text shows as the terminal cursor,
	 * and on a program's embed as that program's cursor. Every other
	 * focused element takes an outline instead. The type list matches
	 * takesTextCursor in dom.ts.
	 */
	:focus-visible { outline-width: 1px; outline-style: solid; }
	textarea:focus-visible,
	input:not([type=button i], [type=checkbox i], [type=color i], [type=file i], [type=image i], [type=radio i], [type=range i], [type=reset i], [type=submit i]):focus-visible,
	[contenteditable]:not([contenteditable=false i]):focus-visible,
	embed[type="application/x-pty" i]:focus-visible { outline-style: none; }
	a[href]:focus-visible { background-color: Highlight; color: HighlightText; }
`;

// The insides of the built-in controls. A page reaches the ones a browser
// lets it, through ::placeholder, ::picker(select), ::picker-icon,
// ::details-content, a gauge's ::slider-track and ::slider-fill with
// their prefixed aliases, and a range input's ::slider-track,
// ::slider-fill and ::slider-thumb. The rest are this sheet's alone,
// through ::part(), which reaches no page's rules into a built-in control.
//
// A text field's value and placeholder clip their text, and the render
// loop sets scrollLeft to follow the caret. A textarea's value text node
// lays out and paints like any document text. The sync hides a
// placeholder inline whenever a value exists.
//
// A details element's disclosure flips the content container's display
// inline from `open`, which hides a closed details' text children
// without any rule in the light tree.
//
// A gauge's bar is as wide as the fraction filled, and its track and bar
// are painted by their backgrounds, as in a browser, so an empty or
// indeterminate bar shows the track alone. A meter's bar also has the
// part name of its level against low, high and optimum, so the color is
// a rule and not a choice the painter makes. A range input's
// track keeps a cell clear at its end for the thumb, which follows the
// fill, so the thumb shows at either end of the range.
//
// A select's picker rows also have the part names highlighted, disabled
// and grouped while those apply.
export const UA_CONTROL_STYLES = `
	input::placeholder, textarea::placeholder { color: #808080; }
	textarea:not(:focus)::placeholder { font-weight: lighter; }
	input::part(value), input::placeholder { display: inline-block; white-space: pre; overflow: hidden; min-width: 1ch; max-width: 100%; vertical-align: top; }
	input::part(label) { white-space: pre; }
	input::part(label)::before { content: "[ "; }
	input::part(label)::after { content: " ]"; }

	details::details-content { display: block; }

	meter::part(track), progress::part(track) { display: inline-block; width: 100%; height: 1lh; overflow: hidden; vertical-align: top; background-color: #585858; }
	meter::part(bar), progress::part(bar) { display: inline-block; height: 100%; vertical-align: top; }
	progress::part(bar) { background-color: #5fafff; }
	input::part(track) { display: inline-block; box-sizing: border-box; width: 100%; padding-right: 1ch; overflow: hidden; white-space: pre; vertical-align: top; color: #808080; }
	input::part(fill) { display: inline-block; overflow: hidden; white-space: pre; vertical-align: top; color: #5fafff; }
	input::part(thumb) { color: CanvasText; }
	meter::part(bar optimum) { background-color: #5faf5f; }
	meter::part(bar suboptimum) { background-color: #d7af5f; }
	meter::part(bar even-less-good) { background-color: #d75f5f; }

	select::picker-icon { font-weight: lighter; }
	select::picker(select) {
		display: none;
		position: absolute;
		width: max-content;
		background-color: Canvas;
		text-decoration: none;
		border-top-width: 1px; border-right-width: 1px;
		border-bottom-width: 1px; border-left-width: 1px;
		border-top-style: solid; border-right-style: solid;
		border-bottom-style: solid; border-left-style: solid;
	}
	select::part(option) { display: block; white-space: pre; }
	select::part(option highlighted) { background-color: Highlight; color: HighlightText; }
	select::part(option disabled) { font-weight: lighter; }
	select::part(optgroup) { display: block; white-space: pre; font-weight: bold; }
	select::part(option grouped) { padding-left: 2ch; }
`;
