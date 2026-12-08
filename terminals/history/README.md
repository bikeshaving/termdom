# Terminal history

One file per terminal, `<terminal>.json`: the version in which it gained
each sequence, with the release note, changelog entry, commit or
documentation page that says so.

```json
{
	"terminal": "kitty",
	"checked": "2026-12-07",
	"latest": "0.42.1",
	"features": {
		"decset-2026": {
			"since": "0.20.0",
			"source": "https://sw.kovidgoyal.net/kitty/changelog/#id123"
		},
		"osc-52": {
			"since": "0.1.0",
			"source": "https://…",
			"note": "Reading is off by default"
		},
		"xtmodkeys": {"since": false, "source": "https://…"},
		"sm-8": {"since": null}
	}
}
```

- `since` is a version string, `false` for a terminal that does not have
  it as of `latest`, or `null` where no source settles it.
- A version or a `false` always has a `source`. Nothing is from memory.
- A key is a feature's `slug` in `../features.ts`.
- A version is the first release in which the sequence did something,
  not the first that accepted it. Partial support counts, with a note.
- Stable releases only, with two exceptions that the notes name: Windows
  Terminal before 1.0 and xterm.js before npm, which had no stable line.
- Konsole's oldest versions are KDE release numbers, as its tags are;
  the note gives Konsole's own.
