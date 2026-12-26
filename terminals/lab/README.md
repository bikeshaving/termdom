# Terminal lab

The lab runs `scripts/terminal-report.ts` inside real terminals, several
versions of each, so that the reports in `../reports/` are measured
rather than typed in, and the release each feature arrived in, which
`../history/` gives from changelogs, can be checked from both sides.

- `terminals.ts`: one entry per terminal and OS: how it is installed, how
  its version is read, and how it is started with the report inside it.
- `versions.ts`: the versions measured, and the claim each one tests.
- `run.ts`: installs one, starts it under Xvfb or cage where it needs a
  display, waits for the report, and checks that it came from a working
  terminal (an empty DA1 answer means it did not).
- `observe.ts`: on a runner, watches for what a person would: the window
  title, the cursor colour, the clipboard, and the bytes Shift+Enter sends.
- `WIDTH_CASES` in `../queries.ts`: text terminals give different widths,
  one case of each kind. A report keeps the cells the cursor moved for
  each, and again with mode 2027 on where the terminal starts with it off.
- `exceptions.json`: measurements that contradict the history for a known
  reason, such as tmux run with no outer terminal. They are printed with
  the reason, not hidden. `needs` names the setting that turns a feature
  on, which the reference shows in place of a no.

## On your Mac

Each run opens one window of a terminal you have installed, and closes
it. Nothing is installed.

```sh
bun terminals/lab/run.ts kitty --out /tmp/lab
bun terminals/lab/run.ts ghostty --out /tmp/lab
bun terminals/lab/run.ts terminal-app --out /tmp/lab   # not while Terminal is open
bun terminals/lab/run.ts tmux --out /tmp/lab --observe # its own server
bun scripts/terminal-compare.ts --reports /tmp/lab
```

Don't pass `--observe` for a terminal with a window on your own machine:
it replaces the clipboard and presses Shift+Enter in whatever has focus.
For tmux it only talks to the lab's own tmux server, so it is safe.

## The workflow

A pinned version of a terminal answers the same way every time, so the
lab measures each row once and keeps the report. A report records the row
that made it and a name for the questions it was asked; when the questions
in `../queries.ts` change, every row is due again.

`.github/workflows/terminals.yml` takes a scope:

- `moving`, the default and what runs on the first of each month: the rows
  whose version is whatever Arch, Homebrew or the runner has that day.
- `due`: those, and every pinned row with no report for today's questions.
- a terminal's name: that terminal's due rows.
- `all`: every row again. There is rarely a reason to.

`gh workflow run terminals.yml -f scope=kitty`. Four jobs run at a time.
A row that cannot be made to run goes in `unavailable.json` with the
reason, and is left out until someone fixes it and removes the entry.
Each row is a job: Linux rows run in the container they name, macOS rows on
a macOS runner, Windows rows on a Windows runner. The last job merges the
reports into `terminals/reports/`, compares them with `terminals/history/`,
and opens or updates one pull request from the `terminal-lab/reports`
branch, with the comparison as its body. A person merges it.

- A report is `<terminal>-<version>-<os>.json`. It is rewritten only when
  an answer changed. The cursor's row, the background colour and the cell
  size differ from run to run, so for those only whether an answer came
  counts.
- The pull request is opened with the workflow's own token, so the
  repository has to allow Actions to create pull requests (Settings,
  Actions, General), and CI does not run on it by itself.
- A dispatch from any branch but main writes the comparison to the run's
  summary and opens no pull request.

## Who watches

| | Xvfb | cage | macOS | tmux | Windows |
| --- | --- | --- | --- | --- | --- |
| Window title | xdotool | a person | System Events | pane title | a person |
| Cursor colour | screenshot | screenshot | a person | a person | a person |
| Clipboard | xclip | wl-paste | pbpaste | tmux buffer | a person |
| Shift+Enter | xdotool | wtype | System Events | send-keys | a person |

## Adding a terminal or a version

A terminal is one entry in `TERMINALS`, with an install snippet per method
(`distro`, `release`, `build`, `local`), a snippet that prints its version,
and a launch snippet that runs `$REPORT`. Its `name` is the `terminal` of
its history file.

A version is one row in `ROWS`: a distribution image, a release URL, or a
tag to build, and the claim it tests. Pick versions on both sides of a
`since` in the history.

## What the lab can't measure

These cells have research as their only evidence:

- Releases older than anything that still installs or builds: xterm
  before patch 261, kitty before 0.10.1, WezTerm before 20200503,
  Alacritty before 0.10 on macOS and 0.11 on Linux, foot before 1.6.4, VTE
  before 0.60, Konsole before 19.12, tmux before 3.0a, iTerm2 before 3.4,
  Windows Terminal before 1.18 (the first with a zip to unpack). So the
  early `since` versions (xterm's mouse modes, kitty's 0.1.0 to 0.6.0,
  tmux's 1.x) are checked only from after.
- Terminal.app on any macOS that GitHub does not offer a runner for, and
  its history in general: Apple publishes none, so the reports are the
  only evidence there is.
- mintty: a native program, which the report is, sees a console or a pipe
  under it, not mintty itself.
- xterm.js in a browser; `terminal-report.ts --headless` covers the
  headless package in process.
- What a person still has to watch, in the table above.
- What a terminal does only with a setting on (WezTerm's kitty keyboard,
  tmux's extended keys): the lab runs every terminal with no config.
