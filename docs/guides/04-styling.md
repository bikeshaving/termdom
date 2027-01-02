---
title: Styling
description: How each CSS property maps to what a terminal can draw.
---

A terminal cell holds a character, a foreground color, a background
color, and a few attributes. Every CSS property maps to one of those or
does nothing. The [compatibility matrix](/reference/web/) lists which
properties are supported.

## Units

By default, `1px` and `1ch` are one cell: `width: 10px` is ten columns,
`height: 10px` ten rows. `em`, `rem`, and `ex` scale from `font-size`,
which defaults to `1`. Percentages, `vw`, `vh`, `dvh`, `calc()`, `min()`, `max()`,
and `clamp()` work.
Lengths round to whole cells.

A terminal has one font at one size, so `font-size` and `font-family`
don't change how text looks. `font-size` still sets `em`, `ex`, and
how many rows a `line-height` takes.

## Colors

`color` and `background-color` accept named colors, hex with 3, 4, 6,
or 8 digits, and `rgb()` and `hsl()` in either syntax. `hwb()`, `lab()`,
`lch()`, `oklab()`, `oklch()`, `color()`, and `color-mix()` are converted
to sRGB, and a color outside it is clipped. A relative color
(`rgb(from ...)`) works when its origin is not `currentcolor`.

A translucent `background-color` is blended with what the cell already
shows, or with the terminal's background. Alpha `0` paints nothing.
Gradient stops blend over the color beneath them.

System colors:

| Color | Meaning |
| --- | --- |
| `Canvas` | The terminal's background. A dialog or popover uses it to cover what's behind it. |
| `CanvasText` | The terminal's foreground, and the color of text that sets none. In a dark terminal it is black on a light background, unless the element's `color-scheme` is dark. |
| `Field` | A text field's background: a step from the terminal's background toward its text. With 16 colors, bright black on a dark background and light gray on a light one. |
| `Highlight`, `HighlightText` | Inverse video, used by `::selection`. |
| `SelectedItem`, `SelectedItemText` | Inverse video. |
| `LinkText` | Blue, the color of `<a href>`. |
| `GrayText` | Gray. |

`linear-gradient()` and `radial-gradient()`, and their `repeating-`
forms, paint each cell with the color at its center. Stop positions
take any length; `ch` counts along the gradient, so `3ch` down a column
is three rows. A translucent stop blends with what is under it.
`opacity: 0` hides a box and everything in it; any other opacity draws
it whole. `conic-gradient()`, `filter`, `box-shadow`, and
`mix-blend-mode` do nothing.

`background-image: url()` draws where images use the
[kitty graphics protocol](/guides/images-and-canvas/), with
`background-size`, `background-position`, `background-repeat`,
`background-origin`, and `background-clip`. It loads the formats `<img>`
does, under the same policy. A cell shows one image, so one drawn over
another replaces it there, and text over an image stands on the average
color of the cell's pixels. Elsewhere it isn't loaded, and does nothing.

### Color depth

The `colorDepth` option sets how many colors TermDOM uses. Its values
are the bit counts `screen.colorDepth` reports:

| `colorDepth` | Colors | A CSS color is drawn |
| --- | --- | --- |
| `"auto"` (default) | Whatever the terminal reports | As one of the below |
| `24` | Any | Exactly |
| `8` | 256 | As the nearest of the 256 |
| `4` | 16 | As the nearest basic color |

`"rgb"`, `"256"`, and `"ansi"` are the same three depths.

With `"auto"`, TermDOM asks the terminal on `attach()`. It uses 24 if
the terminal reports 24-bit color or runs tmux, which converts it.
Otherwise it uses 8. It doesn't guess higher, because some terminals
show unsupported 24-bit color as hidden text.

Alacritty, Konsole, and VS Code's terminal support 24-bit color without
reporting it, but set `COLORTERM`. TermDOM doesn't read the
environment, but you can:

```ts
const truecolor =
	process.env.COLORTERM === "truecolor" || process.env.COLORTERM === "24bit";
const term = new TermDOM({colorDepth: truecolor ? 24 : "auto"});
```

Media queries match each depth: `color-gamut` for `"rgb"`,
`(color-index: 256)` for `"256"`, and `(color-index: 16)` for `"ansi"`.
`(grid)` matches in every terminal and in no browser, for a page shown in both.

```css
.banner { background: navy; }

@media (color-gamut: srgb) {
	.banner { background: linear-gradient(to right, #1e3a8a, #9333ea); }
}

@media (color-index: 256) {
	.banner { background: #5f00af; }
}
```

## Text attributes

| Property | Terminal attribute |
| --- | --- |
| `font-weight` 600 or more, `bold`, `bolder` | Bold |
| `font-weight` 300 or less, `lighter` | Dim |
| `font-style: italic` | Italic |
| `text-decoration-line: underline` | Underline |
| `text-decoration-line: overline` | Overline, where the terminal draws one |
| `text-decoration-line: line-through` | Strikethrough |
| `text-decoration-style: double` | Double underline where supported, otherwise single |
| `text-transform` | `uppercase`, `lowercase`, and `capitalize` |

`text-decoration-color`, `text-decoration-thickness`, `letter-spacing`,
and `word-spacing` do nothing.

A line takes `line-height / font-size` rows, rounded down, at least
one: `1.5` is one row, `2` is two.

Terminals draw italic and dim inconsistently, and some don't draw them
at all. Use color when it has to look the same everywhere.

## Borders

A border takes one cell per side. The style picks the characters:

| Style | Glyphs |
| --- | --- |
| `solid`, `groove`, `ridge`, `inset`, `outset` | `─ │ ┌ ┐ └ ┘` |
| `double` | `═ ║ ╔ ╗ ╚ ╝` |
| `dashed` | `╌ ┆` |
| `dotted` | `┄ ┊` |
| `hidden`, `none` | Nothing |

Any `border-radius` above zero gives `╭ ╮ ╰ ╯` corners. A box at least
three rows tall with a background color and no visible border has its
corners cut to the real radius instead, by quarters of a cell. Widths
above `1px` still take one cell.

Borders that meet in a cell join:

- A rule that reaches a box's side ends in `├` or `┤`.
- A divider that meets a box's top or bottom makes `┬` or `┴`.
- Two crossing rules make `┼`.

Table borders and a `fieldset`'s `legend` join this way by default.

A border drawn over a character keeps it, and shows as the color behind
it: the border's own, or inverse video where it has none.

### Thin borders at larger cell sizes

With the [`cellSize` option](/guides/api/) set so that a cell is larger
than a pixel, a thin border such as `1px` is less than half a cell and
would round away to nothing. TermDOM draws it as one whole cell so the
line is visible. Three adjustments keep pages looking right once a thin
border takes a whole cell:

- A transparent thin border takes no space. Pages use them as
  placeholders, and each would leave a blank cell.
- A small negative margin, 1px to 3px, becomes a whole cell. Pages
  write `margin: -1px` to lay one box's border over its neighbour's, so
  the margin has to cover the cell the border now takes. The two
  borders are then drawn as one line.
- A box with `box-sizing: border-box` and a `height` or `max-height`
  keeps at least one row for its content. A 32px button is two rows of
  16px cells, and its borders alone would fill both, so it is three
  rows. An image or an empty box keeps the size it is given.

`outline` recolors a box's border. On a box with no border, it draws
as an overline on the top row and an underline on the bottom row, and
takes no space. `outline-offset` does nothing.

`visibility: hidden` keeps the space and paints nothing.

## Generated content

`::before` and `::after` take string `content`, `counter()` and
`counters()`, and counters reset, increment and set as in a browser.

`::marker` styles list bullets and the `<summary>` arrow.
`list-style-type` draws `•` for `disc`, `◦` for `circle`, and `▪` for
`square`. Counting styles such as `decimal`, `lower-roman`, and
`upper-alpha` draw a number and a dot. `<ol start>` and `<li value>`
set the count.

## Pseudo-classes and pseudo-elements

`:hover` matches the element under the mouse. While a rule uses it,
TermDOM turns on mouse motion reporting. `:focus` and `:focus-visible`
match the focused element. Also supported:

- `:fullscreen`, `:popover-open`, and `:modal`
- `:checked`, `:disabled`, and `:placeholder-shown`
- `:dir()`
- the tree-structural pseudo-classes

`::selection` styles selected text, `::highlight()` styles ranges in
`CSS.highlights`, `::placeholder` styles placeholders, and `::backdrop`
styles what a modal dialog or popover covers.

The built-in controls take these pseudo-elements:

- `<select>`: `::picker(select)` and `::picker-icon`.
- `<details>`: `::details-content`.
- `<progress>` and `<meter>`: `::slider-track` and `::slider-fill`.
- `<input type="range">`: `::slider-track`, `::slider-fill`, and
  `::slider-thumb`.

A meter matches `:optimal-value`, `:low-value`, or `:high-value` by
its level.

These names come from a CSS draft and may change. The API guide lists
the stable WebKit and Firefox names. `::part()` doesn't reach inside
the built-in controls.

`CSS.highlights.set("hit", new Highlight(...ranges))` colors ranges
through `::highlight(hit)`, which can set `color`, `background-color`,
`text-decoration-line`, `font-weight`, and `font-style`. Highlights
don't change layout. Where they overlap, the higher `priority` wins,
and `::selection` paints over all of them. See
`examples/highlights.ts`.

CSS keeps `font-weight` and `font-style` out of highlights, because in
a browser they change how wide text is. A cell is as wide bold or
italic as it is plain, so a highlight here can make text bold, faint,
or italic, and `normal` takes them away. A browser ignores both
properties in a `::highlight()` rule.

## Default styles

The user-agent stylesheet sets these, and any rule can override them:

| Element | Default |
| --- | --- |
| `*`, `::before`, `::after` | `box-sizing: border-box` |
| `b`, `strong`, `th`, `legend` | Bold |
| `i`, `em`, `cite`, `dfn`, `var` | Italic |
| `u`, `ins` | Underline |
| `s`, `del`, `strike` | Strikethrough |
| `kbd` | Bold and underlined |
| `small` | Dim |
| `code` | A faint tinted background |
| `a[href]` | `LinkText`, underlined; inverse when focused |
| `hr` | A one-row horizontal rule |
| `blockquote` | A solid left border with `1ch` padding |
| `pre` | `white-space: pre` |
| `fieldset`, `textarea`, `dialog`, `[popover]` | A solid border with `0 1ch` padding |
| `td`, `th` | A solid border with `0 1ch` padding, collapsed into the table's |
| `table[border="0"]` `td`, `th` | No border, for layout tables. Nested tables follow their own `border` |
| `button` | The label between `[` and `]`, while it has its native appearance |
| `summary` | A `▸` marker when closed, `▾` when open; `list-style: none` hides it |
| `progress`, `meter` | A `10ch` bar over a gray track. `progress` is blue; `meter` is green, yellow, or red by level |
| `input`, `select` | Inline, `white-space: pre` |
| `input` text fields | A `Field` background, a step off the terminal's, while it has its native appearance |
| `input[type=checkbox]`, `input[type=radio]` | `3ch` wide, drawn as `[x]` or `(x)` |
| `input[type=range]` | A `20ch` slider: a blue fill and a `●` thumb over a gray track |
| `dialog:modal`, `[popover]` | Centered, `position: fixed`, on a `Canvas` background |
| `math` | Inline; `display="block"` centers it |

Headings have no default style, since a terminal has one font size:

```css
h1 { font-weight: bold; text-decoration: underline; }
h2 { font-weight: bold; }
```

How a focused element shows its focus:

- A text field or editing host shows the cursor at its caret.
- A button, select, checkbox, radio or range with its native appearance
  is drawn inverse, as a focused link is.
- Any other element shows a solid outline.

A page rule that tests `:focus`, `:focus-visible` or `:focus-within`,
matches the element and sets something the terminal draws (a color, a
background, a border, an outline, a text decoration, a weight or a
style) shows the focus itself, and the outline and the inverse give way
to it. A `box-shadow` ring, a `transform` or an `opacity` is not drawn,
so the outline stays under one. `outline: none` takes it away, as in a
browser.

### appearance

A control has its native appearance, the look in the table above,
until the page draws its own (css-ui-4 §7.2). `-webkit-appearance` and
`-moz-appearance` are the same property.

- `appearance: none` takes the native look away. A button and a text
  field lose their brackets, a checkbox or radio its mark, a range all
  but its thumb, a meter or progress its bar, and a select its icon.
- A button loses its brackets when the page gives it a border, or a
  background other than the page's own. `border: none` with no background
  keeps them, since the label would look like plain text. A style for
  `:hover`, `:active` or focus never adds or removes them.
  A button laid out as a grid or a flex column has none either, since
  they would take up cells of it.
- A text field, textarea or select also loses it when the page
  declares a `background-*` (but `background-repeat`), a border side's
  color, style or width, a `border-image-*`, or a corner radius on it.
  Only that the page declares one counts, not its value. A textarea
  keeps its default border on the sides the page does not set.
- A checkbox, radio, range, meter or progress keeps its native look
  under the page's borders and backgrounds.
- Any other value, `base` included, is `auto`.

A declaration counts where it applies, so a button styled only on
`:hover` loses its brackets while hovered, as in a browser.

### Changing the defaults

`term.userAgentStyleSheet` holds these rules. Changing it changes the
defaults for every page the TermDOM shows, beneath the page's own rules.
A rule is found by its `selectorText`. Attribute values in a selector
are quoted, as `input[type="range" i]`.

A page made for a browser draws buttons without brackets:

```ts
const sheet = term.userAgentStyleSheet;
for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
  const selector = (sheet.cssRules[i] as CSSStyleRule).selectorText;
  if (
    selector === "button:-termdom-native-appearance::before" ||
    selector === "button:-termdom-native-appearance::after"
  ) {
    sheet.deleteRule(i);
  }
}
```

and sizes boxes by their content, as a browser does, by deleting the
rules that make boxes `border-box`:

```ts
const sheet = term.userAgentStyleSheet;
for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
  if ((sheet.cssRules[i] as CSSStyleRule).style?.boxSizing) {
    sheet.deleteRule(i);
  }
}
```

The selectors in the table above are stable. The order of the rules,
and so their indexes, may change in any release.

The `userAgentStyles` option replaces the whole sheet with CSS text.
The built-in controls keep the rules they need either way, including
their `appearance: auto` and the looks drawn inside them: a checkbox's
mark, a gauge's bar, a range's track, a select's icon, a submit
input's brackets and a text field's shade.

A user-agent sheet, the default or an embedder's, may test a control's
used appearance with two pseudo-classes no page can write:

- `:-termdom-native-appearance` matches a control drawn with its native
  look.
- `:-termdom-primitive-appearance` matches one under `appearance: none`.

A rule of an embedder's sheet that draws a native look names the first,
so it gives way when the page styles the control, as the default
button rules do:

```css
button:-termdom-native-appearance { background-color: #303030; }
```

A rule without it applies whatever the page does. A border or
background in an embedder's sheet is not the page's, so it devolves
nothing.

## Where terminals differ

TermDOM asks the terminal what it supports rather than checking its
name:

- Overlines are drawn only when the terminal confirms it supports them.
  Otherwise a MathML root draws an underlined row above the radicand.
- Double underlines are sent in a form that falls back to a single
  underline.
- Emoji sequences are measured by grapheme cluster when the terminal
  does the same, and by code point otherwise, so flags and skin-toned
  emoji line up.
- Right-to-left text is reordered unless the terminal does it.
