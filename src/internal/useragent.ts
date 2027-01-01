// The sheet the userAgentStyles option replaces, and the sheet
// TermDOM.userAgentStyleSheet holds. One behaviour to a rule, in groups,
// and no rule wins over another by order alone, so a rule can be taken
// out or added without changing what the others do. Selectors are
// written as selectorText serializes them. What cannot be CSS (a select
// sized to its widest option, the size attribute) is handled by the
// cascade's getElementDefaults.
//
// The selection is inverse because a rule here says Highlight and
// HighlightText: no painter emits an attribute that did not come from a
// computed style.
//
// The dir values are attribute selectors, so an unrecognized value
// matches nothing and inherits; :dir() carries the cases that read the
// content. Their unicode-bidi halves are not here: nothing reads the
// property, since reordering runs per line over the paragraph
// direction.
//
// A modal dialog centers by inset: 0 and auto margins, as a browser's
// sheet does. Its ::backdrop is Canvas because a cell cannot blend a
// scrim. A popover's ::backdrop is transparent, which keeps a dialog
// shown as a popover from clearing the viewport.
//
// Focus on an element that edits text shows as the terminal cursor, and
// on a program's embed as that program's cursor. A control with its
// native look shows it inverse. Every other focused element takes an
// outline, unless a page rule that tests focus paints it already. The
// input types listed match takesTextCursor in dom.ts.
export const UA_STYLES = `
	/* Sizing */
	*, ::before, ::after { box-sizing: border-box; }

	/* Not rendered */
	head, link, meta, script, style, title, datalist { display: none; }
	@media (scripting: enabled) { noscript { display: none !important; } }
	[hidden]:not([hidden="until-found" i]) { display: none; }
	input[type="hidden" i] { display: none !important; }
	audio:not([controls]) { display: none !important; }
	br > * { display: none !important; }
	svg clipPath, svg defs, svg desc, svg linearGradient, svg marker, svg mask, svg metadata, svg pattern, svg radialGradient, svg symbol { display: none !important; }

	/* Display types */
	html, body, article, aside, blockquote, center, details, summary, div, dl, dd, dt, fieldset, legend, figcaption, figure, footer, form, h1, h2, h3, h4, h5, h6, header, hr, main, nav, ol, p, pre, section, ul { display: block; }
	a, abbr, b, br, cite, code, del, dfn, em, i, ins, kbd, label, mark, q, s, samp, small, span, strike, strong, sub, sup, time, u, var { display: inline; }
	button, input, select, textarea, progress, meter { display: inline-block; }
	li { display: list-item; }

	/* Text */
	b, strong { font-weight: bold; }
	small { font-weight: lighter; }
	cite, dfn, em, i, var { font-style: italic; }
	del, s, strike { text-decoration: line-through; }
	ins, u { text-decoration: underline; }
	kbd { font-weight: bold; text-decoration: underline; }
	code { background-color: rgba(0, 0, 0, 0.1); }
	pre { white-space: pre; }
	center { text-align: -webkit-center; }

	/* Links */
	a[href] { color: LinkText; text-decoration: underline; }

	/* Grouping */
	blockquote { border-left: 1px solid; padding-left: 1ch; }
	hr { border-top: 1px solid; }
	fieldset { border: 1px solid; padding: 0 1ch; }
	legend { margin-top: -1lh; font-weight: bold; }
	legend::before, legend::after { content: " "; white-space: pre; }

	/* Disclosure */
	summary { cursor: pointer; }
	details > summary:first-of-type { display: list-item; counter-increment: list-item 0; list-style: disclosure-closed inside; }
	details[open] > summary:first-of-type { list-style-type: disclosure-open; }

	/* Tables */
	table { display: table; }
	caption { display: table-caption; }
	col { display: table-column; }
	colgroup { display: table-column-group; }
	thead { display: table-header-group; }
	tbody { display: table-row-group; }
	tfoot { display: table-footer-group; }
	tr { display: table-row; }
	td, th { display: table-cell; }
	table { border-collapse: collapse; }
	td, th { border-top-width: 1px; border-right-width: 1px; border-bottom-width: 1px; border-left-width: 1px; border-top-style: solid; border-right-style: solid; border-bottom-style: solid; border-left-style: solid; padding-left: 1ch; padding-right: 1ch; }
	th { font-weight: bold; }
	thead, tbody, tfoot, tr { vertical-align: middle; }
	td, th { vertical-align: inherit; }

	/* Forms */
	button:-termdom-native-appearance::before { content: "[ "; }
	button:-termdom-native-appearance::after { content: " ]"; }
	button:-termdom-native-appearance:-termdom-blank-button[title]::before { content: "[ " attr(title); }
	button:-termdom-native-appearance:-termdom-blank-button[aria-label]::before { content: "[ " attr(aria-label); }
	button { cursor: pointer; }
	button, input, select, textarea, button::before, button::after, input::part(glyph), input::part(label)::before, input::part(label)::after { font-size: initial; line-height: normal; }
	input, select, progress, meter { white-space: pre; }
	input, select, textarea { text-align: initial; }
	input[type="checkbox" i], input[type="radio" i] { width: 3ch; }
	input[type="range" i] { width: 20ch; }
	textarea { border: 1px solid; padding: 0 1ch; white-space: pre-wrap; overflow-wrap: break-word; overflow: auto; }
	progress, meter { width: 10ch; }

	/* Dialogs and popovers */
	dialog { display: block; border: 1px solid; padding: 0 1ch; background-color: Canvas; }
	dialog:not([open]):not(:popover-open) { display: none; }
	dialog:modal { position: fixed; top: 0; right: 0; bottom: 0; left: 0; margin: auto; }
	dialog::backdrop { background-color: Canvas; }
	[popover] { position: fixed; top: 0; right: 0; bottom: 0; left: 0; margin: auto; border: 1px solid; padding: 0 1ch; background-color: Canvas; }
	[popover]:not(:popover-open):not(dialog[open]) { display: none; }
	:popover-open::backdrop { background-color: transparent; }

	/* Focus and selection */
	:focus-visible:not(:-termdom-page-focus-style) { outline-width: 1px; outline-style: solid; }
	:is(button, select, input:is([type="button" i], [type="checkbox" i], [type="color" i], [type="image" i], [type="radio" i], [type="range" i], [type="reset" i], [type="submit" i])):focus-visible:-termdom-native-appearance:not(:-termdom-page-focus-style) { outline-style: none; background-color: Highlight; color: HighlightText; }
	textarea:focus-visible, input:not([type="button" i], [type="checkbox" i], [type="color" i], [type="file" i], [type="image" i], [type="radio" i], [type="range" i], [type="reset" i], [type="submit" i]):focus-visible, [contenteditable]:not([contenteditable="false" i]):focus-visible, embed[type="application/x-pty" i]:focus-visible { outline-style: none; }
	a[href]:focus-visible { background-color: Highlight; color: HighlightText; }
	::selection { background-color: Highlight; color: HighlightText; }

	/* Direction */
	[dir=ltr i] { direction: ltr; }
	[dir=rtl i] { direction: rtl; }
	[dir=auto i]:dir(ltr), bdi:dir(ltr), input[type=tel i]:dir(ltr) { direction: ltr; }
	[dir=auto i]:dir(rtl), bdi:dir(rtl) { direction: rtl; }

	/* MathML */
	math { display: inline math; }
	math[display="block" i] { display: block math; text-align: center; }
	mi { text-transform: math-auto; }
	annotation, annotation-xml { display: none; }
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
//
// A details' shadow tree places its children through slots, which take
// no box, and a picker keeps its border inside the width it is given.
// Both hold whatever sheet an embedder gives.
//
// A control's appearance: auto is here, under :where() so that any rule
// of an embedder's sheet outranks it. A rule that draws a native look
// tests :-termdom-native-appearance or :-termdom-primitive-appearance.
export const UA_CONTROL_STYLES = `
	slot { display: contents; }
	:where(button, input, select, textarea, meter, progress) { appearance: auto; }
	:where(input[type="hidden" i], input[type="file" i]) { appearance: none; }
	input::placeholder, textarea::placeholder { color: #808080; }
	textarea:not(:focus)::placeholder { font-weight: lighter; }
	input::part(value), input::placeholder { display: inline-block; white-space: pre; overflow: hidden; min-width: 1ch; max-width: 100%; vertical-align: top; }
	input::part(label) { white-space: pre; }
	input:-termdom-native-appearance::part(label)::before { content: "[ "; }
	input:-termdom-native-appearance::part(label)::after { content: " ]"; }
	input:-termdom-primitive-appearance::part(glyph) { display: none; }
	input:-termdom-native-appearance:not([type="button" i], [type="checkbox" i], [type="color" i], [type="file" i], [type="image" i], [type="radio" i], [type="range" i], [type="reset" i], [type="submit" i]) { background-color: Field; }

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
	meter:-termdom-primitive-appearance::part(track), progress:-termdom-primitive-appearance::part(track) { display: none; }
	input:-termdom-primitive-appearance::part(track) { visibility: hidden; }
	input:-termdom-primitive-appearance::part(thumb) { visibility: visible; }

	select::picker-icon { font-weight: lighter; }
	select:-termdom-primitive-appearance::picker-icon { display: none; }
	select::picker(select) {
		display: none;
		position: absolute;
		box-sizing: border-box;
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
