---
title: Images and canvas
description: How <img> and <canvas> draw pixels, and how <embed> runs a program.
---

A cell shows two pixels: a lower half block, `▄`, in the foreground
color over the background color. `<img>` and `<canvas>` draw this way,
so their pixels are ordinary cells that scroll, clip, and work over SSH
and in tmux.

Terminal.app draws block characters from the font, and in Menlo and SF
Mono they sit a little low, so the line between the two pixels is
slightly off center.

The `images` option controls `<img>`, and `canvas` controls the `"2d"`
context:

- `"auto"` (default) uses the best method the terminal supports: the
  kitty graphics protocol where the terminal draws its Unicode
  placeholders, and cells everywhere else.
- `"cells"` always draws cells.
- `"kitty"` always uses the kitty graphics protocol, without asking
  whether the terminal supports it. TermDOM still asks whether it runs
  in tmux, which passes images on only when its `allow-passthrough`
  option is on.
- `"none"` draws nothing. An `<img>` loads nothing and shows its `alt`
  text. `getContext("2d")` returns `null`, so a canvas shows its
  fallback content. A `"termdom-cellgrid"` context still works, but its
  `drawImage()` draws nothing.

With the kitty graphics protocol, an image is sent to the terminal
once, at the terminal's own pixel resolution, and its box is painted
with kitty's Unicode placeholder characters. The placeholders are
still cells, so an image clips, stacks under other boxes, and scrolls
like one drawn in half blocks. The protocol needs 24-bit color, and
it can't number a box more than 297 cells across or down. TermDOM
also sends no image larger than 2^24 pixels (64 MB). Those images,
and every image in a terminal without the protocol, are drawn in
cells. Each frame a canvas draws is sent as a new image, and the
last one is deleted once the screen no longer shows it.

`"auto"` asks the terminal. kitty and Ghostty are known by the name
they give. Any other terminal that names itself and answers the
protocol's query is tested: TermDOM places a transparent pixel for
placeholders and reads the cursor's position on both sides. A terminal
that draws placeholders leaves the cursor where it was. One that
places the image at the cursor, as some that speak the protocol do,
moves it, and gets cells.

Inside tmux, `"auto"` draws the first frame in cells, then asks the
terminal tmux runs in, through tmux. If that terminal is one known by
name and `allow-passthrough` is on, images switch to the protocol.
The test above isn't made through tmux, where the cursor is tmux's own.

Pages written for a browser often read better with `"none"`: half
blocks blur logos and detail, and alt text says what they show.

```ts
new TermDOM({images: "none", canvas: "none"});
```

## `<img>`

```html
<img src="cover.jpg" alt="Album cover">
```

`src` takes any URL scheme, such as `https:`, `data:`, or `file:`.
Relative URLs resolve against the document URL, set by the `url`
option. At the default `about:blank` they resolve to nothing, so a
program that shows local files should set `url` to a `file:` URL.

### Loading

Without a policy, images load from anywhere. To restrict untrusted
markup such as email, set `csp`:

```ts
// Images from the web and data: URLs only.
new TermDOM({csp: "img-src https: data:"});

// A mail client: attachments by cid:, nothing remote.
new TermDOM({csp: "img-src cid: data:"});
```

The value is a `Content-Security-Policy` header. Images load only what
`img-src` allows, or `default-src` if there's no `img-src`. Leaving it
out or setting `""` means no policy.

Which image a page loads can tell its server about the reader, as in a
browser. `srcset`, `sizes` and `<picture>` sources pick a URL by the
viewport's width, the pixel ratio, the color scheme the terminal
reports and `prefers-reduced-motion`, so a remote image in an email
tells its sender those along with the fact the message was opened. A
policy that allows no remote images, or `images: "none"`, keeps them
private too.

Sources match per CSP Level 3: `'none'`, `'self'`, `*`, schemes such as
`https:` or `cid:`, and hosts such as `https://*.example.com:8443/img/`.
`*` covers the network schemes and the document's own scheme, but not
`data:` or `cid:`. A host without a scheme takes the document's scheme,
or the network schemes for an `about:blank` or `file:` document.

A page's `<meta http-equiv="Content-Security-Policy">` adds a policy
when it's inserted into the head. It can only narrow the option's
policy, since a load must pass both. Removing or changing the tag later
does nothing.

A blocked load fires a bubbling `securitypolicyviolation` event at the
element, naming the URL, directive, and policy, and the image shows its
`alt` text. If the program set no policy, the first blocked load is
also reported once where uncaught errors go.

An allowed load first fires a `"fetch"` event, a `FetchEvent`, on the
TermDOM. If no listener calls `respondWith()`, the request goes to the
network. The first `respondWith()` stops the other listeners. The load
fails if a listener responds with `Response.error()` or a rejected
promise, or calls `preventDefault()` without responding.

```ts
const term = new TermDOM({csp: "img-src cid: https:"});
term.addEventListener("fetch", (event) => {
  const {request} = event;
  if (request.destination === "image" && request.url.startsWith("cid:")) {
    event.respondWith(new Response(attachment(request.url)));
  }
});
```

The policy is checked before listeners run, so serving `cid:` URLs
takes both `img-src cid:` and a listener.

- `request.destination` is `"image"`.
- `handled` settles once the load is answered.
- `waitUntil()` makes `dispose()` wait for a listener's remaining work.
- `dispose()` aborts loads in flight, through `request.signal`.

A load waiting on a listener ends when the image's `src` changes or the
TermDOM is disposed.

Redirects, from the network or `Response.redirect()`, are rechecked
against the policy and followed on the network without going back to
the listeners. Only `http:` and `https:` targets are followed, at most
20. A listener that responds with `fetch(event.request)` follows
redirects itself, and the response is checked against its final URL.
So a listener that refuses certain addresses doesn't see where a server
redirects to. To check every hop, answer with
`fetch(event.request, {redirect: "manual"})` and follow redirects
yourself.
Violation reports always name the original URL.

To block images selectively, such as remote images in quoted mail,
edit the markup before inserting it.

With `scripting: "enabled"`, an image with `loading="lazy"` waits until
it's within a screen of the viewport, and doesn't load while it's
`display: none`. Give it a `width` and `height` so the page doesn't move
when it arrives. One that never came near shows as still loading in what
is printed on exit. Without scripting, lazy images load at once, as in a
browser, since waiting would tell a server how far the reader scrolled.
They also load at once when the output isn't a terminal.

Requests start after the script that set `src` finishes, so a listener
added right after inserting markup still sees its images.

Only a `file:` document can load `file:` URLs, whatever the policy
says. Node's `fetch` can't read files; Bun's can. To load
local files on every runtime, answer those requests in a listener.

The page's `window.fetch` resolves relative URLs against the document
and goes through the same steps: `connect-src` (or `default-src`), then
the `"fetch"` listeners, then the network. A listener's own `fetch`
calls go straight to the network.

There is no CORS, so the page can read any response, including one from
a server on your own machine or network. Set `connect-src` for a page
you don't trust.

Handler attributes such as `onerror="..."` run only with
`scripting: "enabled"`, and then with full access to everything the
program can reach. Under a policy, they run only if the first of
`script-src-attr`, `script-src`, and `default-src` that the policy
names allows `'unsafe-inline'` without a nonce or hash. Blocked handlers
fire `securitypolicyviolation`. Leave scripting off for untrusted
markup.

### Formats

| Format | Supported |
| --- | --- |
| PNG | All color types and bit depths, palettes, `tRNS` transparency, Adam7 interlacing |
| JPEG | Baseline and progressive, any chroma subsampling, restart markers, grayscale, CMYK, YCCK. Rotated by Exif orientation |
| GIF | The first frame, with transparency |
| BMP | 1, 4, 8, 16, 24, and 32 bits, RLE4 and RLE8 |

WebP, AVIF, SVG, and arithmetic-coded or lossless JPEG are not
supported.

`load`, `error`, `decode()`, `complete`, `naturalWidth`,
`naturalHeight`, `currentSrc`, and `new Image()` work. `srcset`,
`sizes`, and `<picture>` with `<source media type>` choose as a browser
does: the least dense candidate at least `window.devicePixelRatio`, or
the densest when none is. The choice is made when the image loads, and
a later change of `devicePixelRatio` or viewport doesn't choose again.

An image that isn't showing:

- If it failed, was blocked, or has no `src`, its `alt` text shows
  inline and wraps like other text.
- If it has a `src` and no `alt` attribute, it's an empty bordered box.
- If it has a size from attributes or CSS, and is loading or in a
  quirks-mode document, it's a bordered box of that size with its `alt`
  text inside, cut off with an ellipsis.
- If `alt` is empty, or there's neither `src` nor `alt`, nothing shows.

### Size

An image's natural size in cells is its pixel size divided by the cell
size. With `cellSize` set, that's the cell size used. With the default
unit cell, TermDOM uses the terminal's real cell size (XTWINOPS 16)
divided by `devicePixelRatio`, assuming 8 by 16 until it answers, so a
400 by 400 image is 50 columns by 25 rows in any font. It asks again
on resize. `term.measureCell()` and the `"cellchange"` event expose the
same measurement.

`naturalWidth` and `naturalHeight` are in CSS pixels. Under the unit
cell that's cells, so a 400 by 200 image with 8 by 16 cells reports 50
by 13. With `cellSize` set, they're the file's pixel size. An image
chosen from a `srcset` divides by its density, as in a browser: a 2x
candidate 400 pixels wide is 200 CSS pixels.

`width` and `height`, as attributes or CSS, are CSS pixels. If only one
is set, the other keeps the aspect ratio. `max-width: 100%` keeps an
image inside its container.

Inline, an image keeps its full height, aligned to the top of the line.

### Fitting

`object-fit` and `object-position` place the image when its box is a
different shape. `fill` is the default; `contain`, `cover`, `none`, and
`scale-down` keep the aspect ratio. `image-rendering: pixelated` or
`crisp-edges` samples the nearest pixel instead of averaging.

### Transparency

Pixels at least half opaque are drawn; others leave the cell as it
was. On an element with a `background-color`, translucent pixels blend
over it.

### Limits

Images that exceed these limits fail to load:

- Responses up to 64 MB, checked against the declared length and as
  bytes arrive.
- At most 32768 pixels a side and 2^26 pixels in total, checked before
  allocating.
- PNG data is inflated only as far as the image needs.
- JPEGs up to four components and 500 scans.

Decoded images keep every pixel, at four bytes each, while loaded, so
`createImageBitmap()` is an exact copy. Images over 2^20 pixels also
keep a 2^20-pixel (4 MB) copy to draw cells from.

An image or 2D canvas whose box would sample more than 2^26 pixels
draws nothing, and creating `ImageData` that large throws `RangeError`.
A cell grid is capped at 2^22 cells.

### Decoding

Images decode one at a time on a web `Worker`, so large images don't
stall the page. Bun has one. Node 26.9 and later have one
behind `--experimental-web-worker`, which you can pass to `node` or set
in `NODE_OPTIONS`.

Without a `Worker`, or in a CommonJS build, images decode on the main
thread in 16 ms slices, with input and frames running between them. A
decode that takes over 10 seconds is stopped and the image fails.

The worker ships with the package and starts on its own. It exits one
second after its last decode, or when the last TermDOM is disposed, and
never keeps a finished program running.

On Node without the flag, any global `Worker` is used, such as the
[`@b9g/node-webworker`](https://www.npmjs.com/package/@b9g/node-webworker)
shim for Node 18 and later:

```ts
import {Worker} from "@b9g/node-webworker";
globalThis.Worker ??= Worker;
```

A bundled program has no worker file beside it, so its images decode on
the main thread. To keep them off it, bundle
`@b9g/termdom/image-worker` as a second file, start it, and pass it to
TermDOM:

```ts
const imageWorker = new Worker(new URL("./image-worker.js", import.meta.url), {
  type: "module",
});
const term = new TermDOM({imageWorker});
```

The worker has to come from the same version of TermDOM as the program.
Several TermDOMs can share one. TermDOM never ends it, so call
`imageWorker.terminate()` when you're done, or it can keep the program
running. If it fails, images decode on the main thread until it works
again. If you share it with work of your own, leave messages whose `type`
is `"termdom-image"` alone.

Anything with a worker's `postMessage()`, `addEventListener()`, and
`removeEventListener()` works too, such as an object that passes messages
to a thread started somewhere else. Pass them along unchanged. What they
hold can change in any release.

Changing an image's `src` cancels the old request, and its decode if it
hasn't started.

## `<canvas>`

A canvas is `width` by `height` CSS pixels. Under the unit cell,
`<canvas width="40" height="10">` is 40 columns by 10 rows. With
`cellSize` set, the attributes are pixels. CSS can size it like any
element.

Without attributes, a canvas is HTML's default 300 by 150 pixels, which
under the unit cell becomes 38 by 9 cells, the cells 300 by 150 pixels
fill at 8 by 16.

`getContext()` takes `"2d"` and `"termdom-cellgrid"`.

### `"2d"`

The 2D context draws into a `width` by `height` bitmap, scaled to the
canvas's box at two pixels per cell, one above the other. A bitmap
twice as tall as the box in cells shows every pixel. It supports:

- rectangles, paths (lines, arcs, ellipses, Bézier curves, `arcTo`,
  `roundRect`), `Path2D` with SVG path data, `nonzero` and `evenodd`
  fills, strokes with widths, caps, joins, and dashes, and `clip()`
- transforms, `save()`, and `restore()`
- colors, linear, radial, and conic gradients, and patterns
- `globalAlpha`, the Porter-Duff `globalCompositeOperation` values, and
  `lighter`
- `drawImage()` from an `<img>`, `<canvas>`, or `ImageBitmap`, scaled
  and cropped. `drawImage(image, x, y)` draws at natural size; source
  rectangles use the file's real pixels.
- `getImageData()`, `putImageData()`, and `createImageData()`
- `toDataURL()` and `toBlob()`, as PNG
- `isPointInPath()` and `isPointInStroke()`

There are no fonts to rasterize, so `fillText()` and `strokeText()`
draw text as cells over the pixels, from the cell holding the anchor
point, honoring `textAlign`, `textBaseline`, and `direction`. Pixels
drawn over the anchor cover the text. `measureText()` counts each
column as one cell's width in pixels. Shadows and `filter` draw
nothing.

This draws 60 by 40 pixels into 60 columns by 20 rows, so the circle is
round:

```ts
const canvas = document.createElement("canvas");
canvas.width = 60;
canvas.height = 40;
canvas.style.width = "60ch";
canvas.style.height = "20lh";
const ctx = canvas.getContext("2d")!;
ctx.fillStyle = "#1e3a5f";
ctx.fillRect(0, 0, 60, 40);
ctx.fillStyle = "#ffd27f";
ctx.beginPath();
ctx.arc(30, 20, 15, 0, Math.PI * 2);
ctx.fill();
document.body.append(canvas);
```

Drawing shows on the next frame.

### `"termdom-cellgrid"`

Experimental and specific to TermDOM. It may change in a minor release.

This context draws cells instead of pixels. `cols` and `rows` are how
many cells the canvas's box holds: `width` by `height` under the unit
cell, or exactly what CSS sets, so `width: 40ch; height: 10ch` holds 40
by 10.

When the box resizes, cells that still fit keep their contents and new
cells start empty. Use a `ResizeObserver` to know when to redraw.

The `@b9g/termdom` package exports the type `CanvasCellGridContext`,
and importing it types `getContext("termdom-cellgrid")`.

```ts
const canvas = document.createElement("canvas");
canvas.width = 20;
canvas.height = 3;
const grid = canvas.getContext("termdom-cellgrid")!;
grid.fillStyle = "#003366";
grid.fillRect(0, 0, 20, 3);
grid.fillStyle = "#ffcc00";
grid.font = "bold 1px monospace";
grid.fillText("score: 42", 1, 1);
grid.strokeStyle = "#5fafff";
grid.lineJoin = "round";
grid.strokeRect(0, 0, 20, 3);
document.body.append(canvas);
```

Coordinates are cells, rounded to the nearest. Lines use box-drawing
characters and join each other into corners, tees, and crosses, but not
the page's borders.

| Member | What it does |
| --- | --- |
| `cols`, `rows` | Columns and rows the box holds |
| `fillStyle` | A CSS color. Defaults to `CanvasText`, the terminal's text color; `Canvas` is its background; `currentcolor` is the element's `color`. Translucent fills blend; text under half opacity draws nothing |
| `strokeStyle` | Line color, like `fillStyle` |
| `lineStyle` | A `border-style`: `solid` (default), `double`, `dashed`, `dotted`, `none`, and so on |
| `lineJoin` | `miter` (default), `round` for rounded `strokeRect()` corners, or `bevel`, drawn as `miter` |
| `font` | A CSS `font` shorthand such as `"bold 1px monospace"`. Weight and style give bold, dim, or italic; size and family do nothing. Invalid values are ignored |
| `textAlign` | `start` (default), `end`, `left`, `right`, or `center` |
| `direction` | `inherit` (default, the element's CSS `direction`), `ltr`, or `rtl`. Sets which side is `start` |
| `textDecoration` | `none`, `underline`, `line-through`, or both |
| `save()`, `restore()` | Push and pop the settings above |
| `fillText(text, x, y, maxWidth?)` | Writes text in the fill color over the cells' backgrounds. Wide characters take two columns. Text past `maxWidth` columns is cut; a `maxWidth` of zero or less, or `NaN`, draws nothing |
| `fillRect(x, y, w, h)` | Sets cell backgrounds to the fill color. A `CanvasText` fill draws inverse video |
| `clearRect(x, y, w, h)` | Empties cells |
| `strokeLine(x1, y1, x2, y2)` | A line between two cells, inclusive, along a row or column. Diagonals draw nothing |
| `strokeRect(x, y, w, h)` | A box around `w` by `h` cells at (x, y) |
| `drawImage(image, ...)` | An image's pixels, two per cell, at natural size unless sized |
| `getCell(x, y)` | The cell's `char`, `color`, `background`, and `bold`, `italic`, `dim`, `underline`, `strikethrough`, `inverse`, or `null` if empty |
| `measureText(text)` | Width in columns |
| `reset()` | Clears the grid and settings |
| `isContextLost()` | Always `false` |

## `<embed type="application/x-pty">`

Experimental. It may change in a minor release.

The embed runs `src` with `/bin/sh -c` and draws the program's screen
in its box. `src` is a shell command, so quote what you put in it.
Removing the embed or its `src` stops the program.

```html
<embed type="application/x-pty" src="htop" style="width: 80ch; height: 24lh">
```

Nothing runs unless the `ptyEmbeds` option allows it:

```ts
new TermDOM({ptyEmbeds: "shell"});
```

Leave it off for untrusted markup: any embed in the document runs its
command, however it got there.

Under `"shell"`, Bun uses its own pseudo-terminal and Node uses
`node-pty` if it is installed. The program gets the process's
environment and working directory, with `TERM` set to `xterm-256color`.
It needs `/bin/sh`, so nothing runs on Windows.

On macOS, node-pty 1.1.0's published package ships its `spawn-helper`
without the execute bit, so every program fails to start with
`posix_spawnp failed`; it also has no Linux prebuilds, so installing it
needs a compiler. The 1.2.0 betas fix both, and TermDOM accepts them.

Only the page runs programs. An embed in an iframe fires `error`, and
so does one in a document whose Content-Security-Policy has
`object-src 'none'`, or `default-src 'none'` and no `object-src`.

### Your own programs

Each embed fires a `"ptyembed"` event, a `PTYEmbedEvent`, at the
TermDOM as it starts, as each load fires `"fetch"`. A listener that
calls `preventDefault()` runs the program itself, on `event.transport`:
the embed as a `TerminalTransport`, the same type TermDOM's own
`transport` option takes. The program behind it can be another TermDOM
in the same process, a socket, or an SSH channel. Embeds no listener
takes go to the `ptyEmbeds` option, so one page can run its own
programs for some and the shell for others. Add the listener before
setting any markup: an embed that starts first goes to the option.

```ts
const term = new TermDOM({ptyEmbeds: "shell"});
term.addEventListener("ptyembed", (event) => {
  if (event.src.startsWith("app:")) {
    event.preventDefault();
    runOwn(event.src, event.transport);
  }
});
```

Another TermDOM takes the embed as its transport:

```ts
term.addEventListener("ptyembed", (event) => {
  const {src, transport} = event;
  if (src in pages) {
    event.preventDefault();
    const page = new TermDOM({transport, html: pages[src]});
    void page.attach();
    void transport.closed.then(() => page.dispose());
  }
});
```

A socket is piped to its streams:

```ts
import {connect} from "node:net";
import {Duplex} from "node:stream";

term.addEventListener("ptyembed", (event) => {
  const {src, transport} = event;
  const url = URL.parse(src);
  if (url?.protocol !== "tcp:" || !allowed(url.host)) {
    return;
  }
  event.preventDefault();
  const socket = connect({host: url.hostname, port: Number(url.port)});
  const {readable, writable} = Duplex.toWeb(socket);
  void readable.pipeThrough(new TextDecoderStream())
    .pipeTo(transport.writable).catch(() => {});
  void transport.readable.pipeThrough(new TextEncoderStream())
    .pipeTo(writable).catch(() => {});
  void transport.closed.then(() => socket.destroy());
});
```

The event fires once each time an embed starts, only for an embed the
page may run: never in a frame, or under a Content-Security-Policy that
forbids it. `src` is the
attribute, trimmed. It is whatever the markup says and is not resolved
against the document's URL, so check it before taking the embed.

A program that starts asynchronously passes its promise to
`event.waitUntil()`: `load` fires once it settles, and a rejection
fires `error` with its message, which is also how a listener refuses an
embed the option would run. As for `"fetch"`, `dispose()` waits for
these promises too, so a start should give up once `transport.closed`
settles.

`transport` is a [`TerminalTransport`](/guides/api/#terminaltransport),
used as TermDOM uses one. What is particular to an embed's:

- What the program writes before the event, and the promises given to
  `waitUntil()`, are done is drawn after `load`.
- `closed` settles when the embed is done with the program: it was
  removed, `src` or `type` changed, the TermDOM was disposed, or the
  program ended.
- `close({status})` ends the program after what it wrote. Closing
  `writable` ends it cleanly with status 0; aborting it, with status 1.
- `readable` queues until the program reads it, without bound.

The embed is an xterm-256color terminal, as under `"shell"`. The program
gets no environment or working directory, and asks for pixel sizes and
colors with the usual queries.

### Size

The program gets the embed's content box. Size it with CSS: `ch` and
`lh` count cells at any cell size. The `width` and `height` attributes
are CSS pixels, which are cells only under the unit cell. Without
either, the embed is 80 by 24 cells. As for every element, a border and
padding come out of the size, not on top of it.

The embed keeps 2000 lines of scrollback. `scrollback` sets another
number, and `0` keeps none.

### Input

A focused embed sends every key to the program, Tab, Escape and Ctrl+C
included, and pastes too. Embeds are in the Tab order, so the keyboard
can't leave one by itself. Give the page a key that does, by cancelling
its `keydown`:

```ts
document.addEventListener("keydown", (event) => {
  if (event.ctrlKey && event.key === "q") {
    event.preventDefault();
    leave();
  }
});
```

A key whose `keydown` moves the focus off the embed isn't sent either,
but still does what it does in the page. This lets `Ctrl+Z` suspend the
whole app:

```ts
document.addEventListener("keydown", (event) => {
  const embed = document.activeElement;
  if (event.ctrlKey && event.key === "z" && embed.localName === "embed") {
    embed.blur();
    setTimeout(() => embed.focus());
  }
});
```

A program that asks for the mouse gets clicks, drags and the wheel in
its box. Cancel `pointerdown`, `mousedown` or `wheel` to keep one.
Otherwise the wheel scrolls the scrollback, then the page.

A program that asks for focus reports is told when the embed gains and
loses focus.

`postMessage()` sends input. A string goes as is, so `\r` is Enter. A
`keydown` or `paste` event, or an object with its fields, goes as the
user's would. With no program running it throws `InvalidStateError`,
and anything else throws `TypeError`.

```ts
embed.postMessage("make\r");
embed.postMessage({type: "keydown", key: "c", ctrlKey: true});
```

A pasted ESC reaches the program as a space, as in xterm, so pasted
text can't end a bracketed paste and go on as typed keys.

### Clipboard

A program's OSC 52 reaches no clipboard by itself. A copy fires
`clipboardwrite` at the embed with the text, and a query fires
`clipboardread`, which a listener answers with `respondWith()`. Both
count as user events, so a listener may use `navigator.clipboard` in
them, as in a key or a click. This lets the program copy:

```ts
embed.addEventListener("clipboardwrite", (event) => {
	void navigator.clipboard.writeText(event.detail);
});
```

And this lets it read what was copied:

```ts
embed.addEventListener("clipboardread", (event) => {
	event.respondWith(navigator.clipboard.readText());
});
```

With no listener a copy is dropped and a query gets no answer.

### Events

- `load`: the program started.
- `error`: it didn't. An `ErrorEvent` whose `message` says why.
- `close`: it ended. A `CloseEvent` whose `code` is the exit code. When
  a signal ended it, `wasClean` is false, `reason` is the signal's name,
  such as `"SIGKILL"`, and `code` is 128 plus its number. For a
  function's program that failed, `reason` is the error's message. The
  last screen stays.
- `titlechange`: a `CustomEvent` with the new title in `detail`.
- `bell`: the program rang the bell.
- `clipboardwrite`: the program copied. A `CustomEvent` with the text
  in `detail`.
- `clipboardread`: the program asked for the clipboard. A
  `PTYClipboardReadEvent`, whose `respondWith()` takes the text or a
  promise for it. Unanswered, or answered with a promise that rejects,
  the program is told nothing.

### Limits

- The 16 basic colors are xterm's, not the outer terminal's.
- Images show only when sent with the kitty graphics protocol and
  placed with Unicode placeholders.
- Links (OSC 8) show underlined, but can't be followed.

## Pixels as text

You can also write pixels as text: a lower half block in a span whose
`color` is the lower pixel and `background-color` the upper.

```html
<pre><span style="color: #61afef; background-color: #e06c75">▄▄▄</span>
<span style="color: #e5c07b; background-color: #98c379">▄▄▄</span></pre>
```

Each run of one color pair needs its own element, while an `<img>` or
`<canvas>` is one element however many pixels it has.
