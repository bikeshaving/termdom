# Replays recordings into kitty's screen model, with no window, and prints
# the state at each check. Run as `kitty +launch replay-kitty.py`, with the
# recordings as JSON on stdin; see tests/replay.ts.
import json
import sys

from kitty.fast_data_types import Screen, send_mouse_event

PRESS, DRAG, MOVE = 0, 2, 3
LEFT, NO_BUTTON = 1, -1


class Callbacks:
    def __init__(self):
        self.sent = []

    def write(self, data):
        self.sent.append(bytes(data))

    def __getattr__(self, name):
        return lambda *args, **kwargs: None


def feed(screen, data):
    view = memoryview(data)
    while view:
        written = screen.test_commit_write_buffer(view, screen.test_create_write_buffer())
        view = view[written:]
        screen.test_parse_written_data()


# kitty keeps the tracking mode to itself, so the mode is read from which
# events it would report.
def mouse(screen, callbacks):
    def reports(button, action):
        callbacks.sent.clear()
        return send_mouse_event(screen, 1, 1, button, action, 0)

    mode = "none"
    if reports(NO_BUTTON, MOVE):
        mode = "any"
    elif reports(LEFT, DRAG):
        mode = "drag"
    elif reports(LEFT, PRESS):
        mode = "button"
    sgr = mode != "none" and b"".join(callbacks.sent).startswith(b"\x1b[<")
    callbacks.sent.clear()
    return mode, sgr


def state(screen, callbacks):
    mode, sgr = mouse(screen, callbacks)
    return {
        "cursor": {"row": screen.cursor.y, "col": min(screen.cursor.x, screen.columns - 1)},
        "screen": "main" if screen.is_main_linebuf() else "alternate",
        "modes": {
            "mouse": mode,
            "sgrMouse": sgr,
            "bracketedPaste": bool(screen.in_bracketed_paste_mode),
            "focusReporting": bool(screen.focus_tracking_enabled),
            "cursorVisible": bool(screen.cursor_visible),
            "kittyFlags": screen.current_key_encoding_flags(),
        },
    }


def replay(recording):
    callbacks = Callbacks()
    screen = Screen(callbacks, recording["rows"], recording["cols"], 100, 10, 20, 0, callbacks)
    checks = {}
    for step in recording["steps"]:
        if "write" in step:
            feed(screen, step["write"].encode("utf-8"))
        elif "resize" in step:
            cols, rows = step["resize"]
            screen.resize(rows, cols)
        else:
            checks[step["check"]] = state(screen, callbacks)
    return checks


json.dump([replay(recording) for recording in json.load(sys.stdin)], sys.stdout)
