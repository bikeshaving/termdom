# Runs conformance programs in kitty's screen model, with no window, and
# prints what each program read. Run as `kitty +launch conformance-kitty.py`,
# with the programs as JSON on stdin; see tests/conformance.ts.
#
# The screen hands some sequences to its window: DA1, the dynamic colors,
# XTGETTCAP and the title stack. Those are answered by kitty's own Window
# methods, bound to a stand-in that has the screen and default options.
import base64
import json
import sys

from kitty import window as kitty_window
from kitty.cli import create_default_opts
from kitty.fast_data_types import (
    GLFW_FKEY_ENTER,
    GLFW_MOD_CONTROL,
    GLFW_MOD_SHIFT,
    Screen,
    encode_key_for_tty,
    get_options,
    send_mouse_event,
    set_options,
)

set_options(create_default_opts())

PRESS, RELEASE, DRAG, MOVE = 0, 1, 2, 3
BUTTONS = {"left": 1, "middle": 2, "right": 3, "wheelUp": 4, "wheelDown": 5, "none": -1}
CELL_WIDTH, CELL_HEIGHT = 10, 20


class Window:
    set_dynamic_color = kitty_window.Window.set_dynamic_color
    report_color = kitty_window.Window.report_color
    request_capabilities = kitty_window.Window.request_capabilities
    manipulate_title_stack = kitty_window.Window.manipulate_title_stack
    id = 1
    os_window_id = 1

    def __init__(self):
        self.screen = None
        self.sent = bytearray()
        self.child_title = ""
        self.title_stack = []
        self.clipboard = None
        self.watchers = self

    # Called by the screen.
    def write(self, data):
        self.sent += bytes(data)

    def on_da1(self):
        self.screen.send_escape_code_to_child(
            kitty_window.ESC_CSI, kitty_window.da1(get_options())
        )

    def title_changed(self, title, is_base64=False):
        raw = bytes(title or b"")
        self.child_title = (base64.b64decode(raw) if is_base64 else raw).decode("utf-8", "replace")

    def clipboard_control(self, data, is_partial=False):
        self.clipboard = bytes(data).decode("utf-8", "replace")

    # Called by the borrowed Window methods.
    on_title_change = None

    def call_watchers(self, *args):
        pass

    def title_updated(self):
        pass

    def __getattr__(self, name):
        return lambda *args, **kwargs: None


def feed(screen, data):
    view = memoryview(data)
    while view:
        written = screen.test_commit_write_buffer(view, screen.test_create_write_buffer())
        view = view[written:]
        screen.test_parse_written_data()


def color(value):
    kind = value & 0xFF
    if kind != 2:
        return None
    return [(value >> 24) & 0xFF, (value >> 16) & 0xFF, (value >> 8) & 0xFF]


def hex_color(value):
    return None if value is None else "#%02x%02x%02x" % (value.red, value.green, value.blue)


def mouse(screen, event):
    mods = (GLFW_MOD_SHIFT if event.get("shift") else 0) | (GLFW_MOD_CONTROL if event.get("ctrl") else 0)
    button = BUTTONS[event["button"]]
    action = {"press": PRESS, "release": RELEASE}.get(event["action"])
    if action is None:
        action = MOVE if button == -1 else DRAG
    send_mouse_event(screen, event["col"], event["row"], button, action, mods)


# kitty keeps the tracking mode to itself, so it is read from the events
# it would report, as tests/replay-kitty.py does.
def mouse_mode(screen, window):
    saved = bytes(window.sent)

    def reports(button, action):
        window.sent.clear()
        return send_mouse_event(screen, 1, 1, button, action, 0)

    mode = 0
    if reports(-1, MOVE):
        mode = 1003
    elif reports(1, DRAG):
        mode = 1002
    elif reports(1, PRESS):
        mode = 1000
    window.sent[:] = saved
    return mode


def read(screen, window, op):
    what = op["read"]
    if what == "replies":
        sent = bytes(window.sent).decode("utf-8", "replace")
        window.sent.clear()
        return sent
    if what == "cell":
        cursor = screen.line(op["row"]).cursor_from(op["col"])
        return {"fg": color(cursor.fg), "bg": color(cursor.bg), "overline": {"untestable": "kitty's cells have no overline attribute"}}
    if what == "cursor":
        return {"row": screen.cursor.y, "col": screen.cursor.x}
    if what == "line":
        return str(screen.line(op["row"])).rstrip()
    if what == "screen":
        return "main" if screen.is_main_linebuf() else "alternate"
    if what == "title":
        return window.child_title
    if what == "cursorColor":
        return hex_color(screen.color_profile.cursor_color)
    if what == "clipboard":
        if window.clipboard is None:
            return None
        where, _, data = window.clipboard.partition(";")
        return base64.b64decode(data).decode("utf-8", "replace") if "c" in where else None
    if what == "mode":
        number = op["mode"]
        if number == 2004:
            return bool(screen.in_bracketed_paste_mode)
        if number == 1004:
            return bool(screen.focus_tracking_enabled)
        if number in (1002, 1003):
            return mouse_mode(screen, window) == number
        return {"untestable": f"kitty's screen does not expose mode {number}"}
    return {"untestable": f"no way to read {what}"}


def run(program):
    window = Window()
    screen = Screen(window, program["rows"], program["cols"], 100, CELL_WIDTH, CELL_HEIGHT, 0, window)
    window.screen = screen
    screen.focus_changed(True)
    values = []
    for op in program["steps"]:
        if "write" in op:
            feed(screen, op["write"].encode("utf-8"))
        elif "raw" in op:
            feed(screen, bytes(op["raw"]))
        elif "paste" in op:
            screen.paste(op["paste"].encode("utf-8"))
        elif "mouse" in op:
            mouse(screen, op["mouse"])
        elif "focus" in op:
            screen.focus_changed(op["focus"])
        elif "key" in op:
            window.sent += encode_key_for_tty(
                key=GLFW_FKEY_ENTER,
                mods=GLFW_MOD_SHIFT,
                key_encoding_flags=screen.current_key_encoding_flags(),
                cursor_key_mode=screen.cursor_key_mode,
            ).encode("utf-8")
        else:
            values.append(read(screen, window, op))
    return values


json.dump([run(program) for program in json.load(sys.stdin)], sys.stdout)
