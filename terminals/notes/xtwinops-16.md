## Reading the reply

Height comes first. xterm, kitty and most others count the screen's own
pixels, the ones the terminal draws with. iTerm2 counts points, rounded
to whole numbers. Neither is CSS pixels. A terminal with an 11 by 23
pixel cell answers `CSI 6 ; 23 ; 11 t`.

tmux 3.4 and later answer for themselves, with the outer terminal's
size in pixels divided by its cells, or 16 by 32 when they do not know
it. tmux 3.3a and earlier do not answer.

## What the reply cannot tell you

The size of a cell in pixels is the font's size times the screen's
density, and the reply is only the product. These two terminals answer
alike:

| Screen | Font | Reply |
| --- | --- | --- |
| Dense, two pixels to a point | Small, about 10pt | `CSI 6 ; 23 ; 11 t` |
| Plain, one pixel to a point | Large, about 19pt | `CSI 6 ; 23 ; 11 t` |

A browser is told the density by the operating system, and reports it as
`devicePixelRatio`. Only iTerm2's own `ReportCellSize`, below, asks a
terminal for it. The other size
queries, `CSI 14 t` for the text area and `CSI 15 t` for the screen, are
in the same pixels and settle nothing.

So a program cannot learn from this how large a CSS pixel is. A 550px
column is 50 cells in the first terminal if a cell is taken as 11 CSS
pixels wide, and 100 if it is taken as 5.5, and the reply fits both.

## What TermDOM does with it

TermDOM does not try to tell the two apart. It takes a cell to be 8 CSS
pixels wide, which is the width of a character of 16px text, and uses
the reply for what the reply does say:

| From the reply | Used for |
| --- | --- |
| Width over height | The shape of a cell. An `"auto"` cell is 8px wide and as tall as that shape makes it, 16.7px for an 11 by 23 cell. |
| Width over 8 | `window.devicePixelRatio`, 1.375 for an 11 pixel cell. |
| Both, as sent | The pixels of an image or a canvas, which are drawn at the terminal's own resolution. |

A 550px column is then 69 cells in any font on any screen. Zooming the
font changes how many cells the window has and what `devicePixelRatio`
reports, as zooming a browser does, and not how many cells a length
takes.

A program that knows the screen's density can give it, as
`devicePixelRatio: 2`, and an `"auto"` cell is then the reported cell
over that number.

TermDOM asks when it attaches and after every resize. A terminal that
does not answer is taken to have an 8 by 16 cell.

## Other size queries

| Sequence | Asks for | Reply |
| --- | --- | --- |
| `CSI 14 t` | The text area in pixels | `CSI 4 ; height ; width t` |
| `CSI 18 t` | The text area in cells | `CSI 8 ; rows ; columns t` |
| `OSC 1337 ; ReportCellSize ST` | iTerm2's own: the cell in points, and the density | `OSC 1337 ; ReportCellSize=height;width;scale ST`, with decimals. Older versions leave out `;scale`. |

The last is the one query that reports a density. iTerm2 documents it.
Konsole answers it too, always with a scale of 1.0, so only iTerm2's
answer carries a real one. TermDOM does not ask it.
