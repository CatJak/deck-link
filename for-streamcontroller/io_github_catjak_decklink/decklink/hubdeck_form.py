# The settings of a picked HubDeck action, drawn with GTK for StreamController's window: one field
# per setting, as hubdeck_fields.py describes it (the OpenDeck page, pi/pi.js, draws the same
# descriptions with HTML, field for field). Nothing here talks to StreamController; what it needs
# from the settings area comes in as functions.
#
# Under every field stand a line on what to type and HubDeck's own help, always visible. A field
# whose choices HubDeck's API gives is a list to pick from; one whose choices it does not give is
# typed, with "Pick…" beside it for what there is (HubDeck's programs and games, names the user's
# profiles already use).

import base64
import copy
import json
import threading

import gi

gi.require_version("Gtk", "4.0")
from gi.repository import Gdk, Gio, GLib, Gtk, Pango

from .form_values import PICTURE_PATTERNS, decimals_of, defaults_of, host_path, hotkey_of, number_of
from .hubdeck import HubDeckError
from .hubdeck_fields import MAX_PICTURE_BYTES, MAX_STEP_DELAY_MS, _text, shown_now

def label(text="", css=None, wrap=True, xalign=0.0, ellipsize=False):
    widget = Gtk.Label(label=text, xalign=xalign)
    if wrap:
        widget.set_wrap(True)
        widget.set_wrap_mode(Pango.WrapMode.WORD_CHAR)
        # without this a wrapping label asks for the width of its whole text
        widget.set_width_chars(8)
        widget.set_max_width_chars(20)
        widget.set_hexpand(True)
    if ellipsize:
        widget.set_ellipsize(Pango.EllipsizeMode.END)
    for c in css or []:
        widget.add_css_class(c)
    return widget


class Form:
    """
    Draws fields and keeps them in step with the settings.

    `lists()`: HubDeck's lists as the settings area has them now, or None; `more()`: HubDeck's
    programs, games and playlists, or None while they are not read yet; `find_action(id)`: an
    action of the lists as `(group, item)`; `service`: HubDeckService, for giving HubDeck a picture;
    `ask_playlists()`: a field for Spotify's playlists shows (they are asked for only then).
    """

    def __init__(self, lists, more, find_action, service, log=None, ask_playlists=None):
        self._lists = lists
        self._more = more
        self._ask_playlists = ask_playlists or (lambda: None)
        self.find_action = find_action
        self.service = service
        self._log = log or (lambda line: None)
        self.pickers = []

    # ---------- what the fields pick from ----------

    def list_of(self, source):
        """What a field picks from, as `(value, label)`."""
        lists = self._lists()
        choices = (lists or {}).get("choices") or {} if lists and lists.get("ok") else {}
        if source == "profiles":
            return [(p["id"], p["name"]) for p in choices.get("profiles") or []]
        if source == "pages":
            return [(p["id"], f"{p['name']} ({p['profile']})") for p in choices.get("pages") or []]
        if source == "specialKeys":
            return [(str(k), str(k)) for k in choices.get("specialKeys") or []]
        if isinstance(source, str) and source.startswith("used:"):
            return [(str(n), str(n)) for n in (choices.get("used") or {}).get(source[5:]) or []]
        if source in ("programs", "apps", "games", "playlists"):
            more = self._more() or {}
            return [(str(i["value"]), str(i["label"])) for i in more.get(source) or []]
        return []

    def refresh_pickers(self):
        """HubDeck's programs and games came: the "Pick…" buttons that were waiting for them show."""
        self.pickers = [p for p in self.pickers if p[0].get_root() is not None]
        for _, refresh in self.pickers:
            refresh()

    # ---------- small parts ----------

    @staticmethod
    def dropdown(options, value, on_set, name=None):
        """A list to pick from; a stored value the list does not have stays, so nothing is lost."""
        options = [(str(v), str(text)) for v, text in options]
        now = _text(value)
        if not any(v == now for v, _ in options):
            options.append((now, now))
        widget = Gtk.DropDown.new_from_strings([text for _, text in options])
        widget.set_hexpand(True)

        def factory_of(ellipsize):
            factory = Gtk.SignalListItemFactory()
            factory.connect("setup", lambda _f, item: item.set_child(Gtk.Label(xalign=0.0, ellipsize=ellipsize)))
            factory.connect("bind", lambda _f, item: item.get_child().set_label(item.get_item().get_string()))
            return factory

        # the button shortens a long name instead of widening the whole sidebar; the list shows it whole
        widget.set_factory(factory_of(Pango.EllipsizeMode.END))
        widget.set_list_factory(factory_of(Pango.EllipsizeMode.NONE))
        if len(options) > 12:
            try:
                widget.set_expression(Gtk.PropertyExpression.new(Gtk.StringObject, None, "string"))
                widget.set_enable_search(True)
            except Exception:  # noqa: BLE001 - a list without search is still a list
                pass
        widget.set_selected(next(i for i, (v, _) in enumerate(options) if v == now))
        widget.connect("notify::selected", lambda w, *_: 0 <= w.get_selected() < len(options) and on_set(options[w.get_selected()][0]))
        if name:
            widget.set_tooltip_text(name)
        return widget

    @staticmethod
    def spin(low, high, step, value, on_set, later=True):
        """A number; nothing is stored until it is changed."""
        digits = decimals_of(step) if step else 2
        widget = Gtk.SpinButton.new_with_range(low if low is not None else -1e9, high if high is not None else 1e9, step or 1)
        widget.set_digits(digits)
        widget.set_numeric(True)
        widget.set_valign(Gtk.Align.CENTER)
        try:
            widget.set_value(float(value))
        except (TypeError, ValueError):
            pass
        widget.connect("value-changed", lambda w: on_set(number_of(w.get_value(), digits), later))
        return widget

    def pick_button(self, source, on_pick, text):
        """
        "Pick…" beside a typed field: fills it from a list. Hidden while the list is empty; a list
        that comes later (HubDeck's programs) shows it then.
        """
        button = Gtk.MenuButton(label=text, valign=Gtk.Align.CENTER)
        popover = Gtk.Popover()
        button.set_popover(popover)

        def fill(*_):
            items = self.list_of(source)
            box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
            rows = Gtk.ListBox(selection_mode=Gtk.SelectionMode.NONE)
            rows.add_css_class("boxed-list")
            for value, name in items:
                row = Gtk.ListBoxRow(activatable=True)
                row.decklink_value = value
                row.decklink_text = f"{name} {value}".lower()
                line = Gtk.Label(label=name, xalign=0.0, ellipsize=Pango.EllipsizeMode.END, max_width_chars=44, margin_top=6, margin_bottom=6, margin_start=8, margin_end=8)
                if name != value:
                    line.set_tooltip_text(value)
                row.set_child(line)
                rows.append(row)

            def activated(_list, row):
                popover.popdown()
                on_pick(row.decklink_value)

            rows.connect("row-activated", activated)
            if len(items) > 8:
                search = Gtk.SearchEntry(placeholder_text="Find…")
                rows.set_filter_func(lambda row: all(word in row.decklink_text for word in search.get_text().lower().split()))
                search.connect("search-changed", lambda *_: rows.invalidate_filter())
                box.append(search)
            scrolled = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, propagate_natural_height=True, max_content_height=280)
            # names that are shortened ask for no width of their own
            scrolled.set_size_request(300, -1)
            scrolled.set_child(rows)
            box.append(scrolled)
            popover.set_child(box)

        popover.connect("show", fill)

        def refresh():
            button.set_visible(bool(self.list_of(source)))

        refresh()
        self.pickers.append((button, refresh))
        return button

    def window_of(self, widget):
        root = widget.get_root()
        return root if isinstance(root, Gtk.Window) else None

    def choose_file(self, widget, title, patterns, done):
        """The system's file chooser; `done(Gio.File)` when one was chosen."""
        dialog = Gtk.FileDialog(title=title)
        if patterns:
            pictures = Gtk.FileFilter()
            pictures.set_name("Pictures")
            for pattern in patterns:
                pictures.add_pattern(pattern)
                pictures.add_pattern(pattern.upper())
            filters = Gio.ListStore.new(Gtk.FileFilter)
            filters.append(pictures)
            dialog.set_filters(filters)
            dialog.set_default_filter(pictures)

        def finished(dialog, result):
            try:
                chosen = dialog.open_finish(result)
            except GLib.Error:
                return  # closed without a file
            if chosen is not None:
                done(chosen)

        dialog.open(self.window_of(widget), None, finished)

    # ---------- the fields ----------

    def text_field(self, field, value, on_set):
        entry = Gtk.Entry(hexpand=True)
        entry.set_text(_text(value))
        entry.connect("changed", lambda e: on_set(e.get_text(), True))
        line = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        line.append(entry)
        said = None
        if field.get("color"):
            busy = []

            def rgba_of(text):
                rgba = Gdk.RGBA()
                text = text.strip()
                if not (len(text) == 7 and text[0] == "#" and all(c in "0123456789abcdefABCDEF" for c in text[1:]) and rgba.parse(text)):
                    rgba.parse("#808080")
                return rgba

            color = Gtk.ColorDialogButton.new(Gtk.ColorDialog(with_alpha=False))
            color.set_valign(Gtk.Align.CENTER)
            color.set_tooltip_text(f"{field['label']}: pick a colour")
            color.set_rgba(rgba_of(entry.get_text()))

            def picked(button, *_):
                if busy:
                    return
                c = button.get_rgba()
                text = "#%02x%02x%02x" % (round(c.red * 255), round(c.green * 255), round(c.blue * 255))
                if text != entry.get_text().strip().lower():
                    entry.set_text(text)

            def typed(e):
                busy.append(True)
                color.set_rgba(rgba_of(e.get_text()))
                busy.pop()

            color.connect("notify::rgba", picked)
            entry.connect("changed", typed)
            line.append(color)
        if field.get("browse") == "file":
            said = label(css=["caption", "warning"])
            said.set_visible(False)
            browse = Gtk.Button(label="Browse…", valign=Gtk.Align.CENTER, tooltip_text="Choose a file on this computer")

            def chosen(file):
                path = host_path(file.get_path())
                said.set_visible(not path)
                if path:
                    entry.set_text(path)
                    on_set(path, False)
                else:
                    said.set_label("StreamController's sandbox did not say where that file really is. Type its path instead.")

            browse.connect("clicked", lambda b: self.choose_file(b, f"{field['label']}: choose a file", None, chosen))
            line.append(browse)
        if field.get("from"):

            def pick(v):
                entry.set_text(v)
                on_set(v, False)

            line.append(self.pick_button(field["from"], pick, "Pick…"))
        if field.get("from") == "playlists":
            # "map": GTK shows the field now, and not only the ones beside it
            entry.connect("map", lambda _entry: self._ask_playlists())
        if said is None:
            return line
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        box.append(line)
        box.append(said)
        return box

    @staticmethod
    def lines_field(value, on_set, monospace=False):
        view = Gtk.TextView(wrap_mode=Gtk.WrapMode.WORD_CHAR, top_margin=6, bottom_margin=6, left_margin=8, right_margin=8, monospace=monospace)
        view.get_buffer().set_text(value)
        view.get_buffer().connect("changed", lambda b: on_set(b.get_text(b.get_start_iter(), b.get_end_iter(), False)))
        scrolled = Gtk.ScrolledWindow(min_content_height=76, max_content_height=160, propagate_natural_height=True, hscrollbar_policy=Gtk.PolicyType.NEVER, hexpand=True)
        scrolled.set_child(view)
        frame = Gtk.Frame()
        frame.set_child(scrolled)
        frame.decklink_view = view
        return frame

    def hotkey_field(self, field, value, on_set):
        entry = Gtk.Entry(hexpand=True)
        entry.set_text(_text(value))
        entry.connect("changed", lambda e: on_set(e.get_text(), True))
        record = Gtk.ToggleButton(label="Record", valign=Gtk.Align.CENTER, tooltip_text="Then press the keys")

        def toggled(button):
            on = button.get_active()
            button.set_label("Stop" if on else "Record")
            entry.set_placeholder_text("Press the keys…" if on else "")
            if on:
                entry.grab_focus()

        record.connect("toggled", toggled)
        keys = Gtk.EventControllerKey()
        keys.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)

        def pressed(_controller, keyval, _keycode, state):
            if not record.get_active():
                return False
            M = Gdk.ModifierType
            combination = hotkey_of(Gdk.keyval_name(keyval), bool(state & M.CONTROL_MASK), bool(state & M.ALT_MASK), bool(state & M.SHIFT_MASK), bool(state & M.SUPER_MASK))
            if combination:
                entry.set_text(combination)
                on_set(combination, False)
                record.set_active(False)
            return True

        keys.connect("key-pressed", pressed)
        entry.add_controller(keys)

        def pick(v):
            entry.set_text(v)
            on_set(v, False)

        line = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        line.append(entry)
        line.append(record)
        line.append(self.pick_button(field.get("from"), pick, "Special key…"))
        return line

    @staticmethod
    def secret_field(value, on_set):
        """Typed, never shown again: the stored value is not put back into the field."""
        has = bool(_text(value))
        entry = Gtk.PasswordEntry(hexpand=True, show_peek_icon=False)
        entry.set_property("placeholder-text", "Set (not shown)" if has else "Not set")
        clear = Gtk.Button(label="Clear", valign=Gtk.Align.CENTER)
        clear.set_visible(has)

        def typed(e):
            if not e.get_text():
                return
            on_set(e.get_text(), True)
            clear.set_visible(True)

        def cleared(_button):
            entry.set_text("")
            entry.set_property("placeholder-text", "Not set")
            clear.set_visible(False)
            on_set("", False)

        entry.connect("changed", typed)
        clear.connect("clicked", cleared)
        line = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        line.append(entry)
        line.append(clear)
        return line

    def picture_field(self, value, on_set):
        entry = Gtk.Entry(hexpand=True, placeholder_text="None")
        entry.set_text(_text(value))
        choose = Gtk.Button(label="Choose a picture…", valign=Gtk.Align.CENTER)
        remove = Gtk.Button(label="Remove", valign=Gtk.Align.CENTER)
        remove.set_visible(bool(entry.get_text()))

        def typed(e):
            remove.set_visible(bool(e.get_text()))
            on_set(e.get_text(), True)

        entry.connect("changed", typed)
        said = label(css=["caption", "dim-label"])
        said.set_visible(False)

        def say(text):
            said.set_label(text)
            said.set_visible(bool(text))

        def removed(_button):
            entry.set_text("")
            remove.set_visible(False)
            on_set("", False)

        def given(name, kept, problem):
            if entry.get_root() is None:
                return False
            if problem:
                say(f"HubDeck did not take {name}: {problem}")
                return False
            entry.set_text(kept)
            remove.set_visible(True)
            say(f"HubDeck keeps {name} as {kept}.")
            on_set(kept, False)
            return False

        def chosen(file):
            name = file.get_basename() or "the picture"
            say(f"Giving {name} to HubDeck…")

            def work():
                try:
                    ok, data, _etag = file.load_contents(None)
                    if not ok:
                        raise OSError("it could not be read")
                    if len(data) > MAX_PICTURE_BYTES:
                        raise OSError(f"it is larger than {MAX_PICTURE_BYTES // 1048576} MB")
                    svg = name.lower().endswith(".svg")
                    body = {"svg": bytes(data).decode("utf-8")} if svg else {"base64": base64.b64encode(bytes(data)).decode("ascii")}
                    kept = self.service.hd.add_image(body)
                    GLib.idle_add(given, name, kept, None)
                except (HubDeckError, OSError, UnicodeDecodeError, GLib.Error) as e:
                    GLib.idle_add(given, name, None, getattr(e, "message", None) or str(e))

            threading.Thread(target=work, name="DeckLinkPictureGiven", daemon=True).start()

        choose.connect("clicked", lambda b: self.choose_file(b, "Choose a picture", PICTURE_PATTERNS, chosen))
        remove.connect("clicked", removed)
        line = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        line.append(entry)
        line.append(choose)
        line.append(remove)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        box.append(line)
        box.append(said)
        return box

    def fit_field(self, field, value, on_set):
        """Numbers side by side, kept as one object."""
        now = dict(value) if isinstance(value, dict) else {}
        box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10, homogeneous=True)
        for key, name, low, high, step in field.get("parts") or []:

            def changed(n, _later, key=key, low=low, high=high):
                now[key] = max(low, min(high, n))
                on_set(dict(now), True)

            part = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
            part.append(label(name, css=["caption", "dim-label"], wrap=False, ellipsize=True))
            part.append(self.spin(low, high, step, now.get(key), changed))
            box.append(part)
        return box

    def json_field(self, value, on_set):
        """The value as JSON, for a kind of setting there is no field for."""

        def changed(text):
            try:
                parsed = json.loads(text)
            except ValueError:
                frame.add_css_class("error")
                return
            frame.remove_css_class("error")
            on_set(parsed, True)

        frame = self.lines_field(json.dumps(value, indent=1, ensure_ascii=False), changed, monospace=True)
        return frame

    def nested_field(self, field, value, on_set, depth):
        """
        The steps of a multi action (`{action, params, delay, when}`) or the modes of a dial
        (`{label, action, params}`): each with the settings of its own action. What else a step or
        a mode holds is kept as it is.
        """
        steps = field["widget"] == "steps"
        items = [copy.deepcopy(i) for i in value if isinstance(i, dict)] if isinstance(value, list) else []
        lists = self._lists()
        offered = ((lists or {}).get("choices") or {}).get("steps" if steps else "modes") or [] if lists and lists.get("ok") else []
        actions = [a for a in offered if self.find_action(a["action"])]
        noun = "step" if steps else "mode"
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)

        def commit(later=False):
            on_set(copy.deepcopy(items), later)

        def tool(icon, tip, sensitive, clicked):
            button = Gtk.Button(icon_name=icon, tooltip_text=tip, sensitive=sensitive, valign=Gtk.Align.CENTER)
            button.add_css_class("flat")
            button.connect("clicked", lambda *_: clicked())
            return button

        def draw():
            child = box.get_first_child()
            while child is not None:
                following = child.get_next_sibling()
                box.remove(child)
                child = following
            for i, item in enumerate(items):
                if not isinstance(item.get("params"), dict):
                    item["params"] = {}
                found = self.find_action(item.get("action"))

                def set_action(action_id, item=item, found=found):
                    following = self.find_action(action_id)
                    item["action"] = action_id
                    item["params"] = defaults_of(following[1] if following else None)
                    if not steps and following and (not item.get("label") or (found and item.get("label") == found[1]["name"])):
                        item["label"] = following[1]["name"]
                    commit()
                    GLib.idle_add(lambda: draw() and False)

                def move(by, i=i):
                    items.insert(i + by, items.pop(i))
                    commit()
                    draw()

                def remove(i=i):
                    items.pop(i)
                    commit()
                    draw()

                head = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
                head.append(label(str(i + 1), css=["heading", "dim-label"], wrap=False))
                head.append(self.dropdown([(a["action"], a["label"]) for a in actions], item.get("action"), set_action, name=f"The action of {noun} {i + 1}"))
                if steps:
                    head.append(tool("go-up-symbolic", "Move up", i > 0, lambda: move(-1)))
                    head.append(tool("go-down-symbolic", "Move down", i < len(items) - 1, lambda: move(1)))
                head.append(tool("user-trash-symbolic", f"Remove this {noun}", True, remove))
                body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
                if steps:

                    def set_delay(n, _later, item=item):
                        item["delay"] = max(0, min(MAX_STEP_DELAY_MS, int(round(n))))
                        commit(True)

                    def set_when(v, item=item):
                        if v:
                            item["when"] = v
                        else:
                            item.pop("when", None)
                        commit()

                    try:
                        delay = float(item.get("delay") or 0)
                    except (TypeError, ValueError):
                        delay = 0
                    body.append(self.row_of("Wait first (ms)", self.spin(0, MAX_STEP_DELAY_MS, 50, delay, set_delay), beside=True))
                    body.append(self.row_of("Runs", self.dropdown(field.get("conditions") or [["", "Always"]], item.get("when") or "", set_when), beside=True))
                else:
                    name = Gtk.Entry(hexpand=True)
                    name.set_text(item["label"] if isinstance(item.get("label"), str) else "")

                    def set_name(e, item=item):
                        item["label"] = e.get_text()
                        commit(True)

                    name.connect("changed", set_name)
                    body.append(self.row_of("Name", name, beside=True))
                if found and depth < 2:
                    inner = [f for f in found[1].get("fields") or [] if f["widget"] not in ("steps", "modes")]

                    def set_inner(key, v, later, item=item):
                        item["params"] = {**item["params"], key: v}
                        commit(later)

                    self.build(body, inner, lambda item=item: item["params"], set_inner, depth + 1)
                elif not found:
                    body.append(label(f"HubDeck has no action {item.get('action')} (a plugin removed?).", css=["caption", "warning"]))
                card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8, margin_top=8, margin_bottom=8, margin_start=8, margin_end=8)
                card.append(head)
                card.append(body)
                frame = Gtk.Frame()
                frame.set_child(card)
                box.append(frame)
            if not items:
                box.append(label("No steps yet: this runs nothing." if steps else "No modes yet: this turns nothing.", css=["caption", "dim-label"]))
            add = Gtk.Button(label="Add a step" if steps else "Add a mode", halign=Gtk.Align.START, sensitive=bool(actions))

            def added(_button):
                first = next((a for a in actions if a["action"] == ("core.hotkey" if steps else "core.volume")), actions[0])
                found = self.find_action(first["action"])
                if steps:
                    items.append({"action": first["action"], "params": defaults_of(found[1]), "delay": 100 if items else 0})
                else:
                    items.append({"label": found[1]["name"], "action": first["action"], "params": defaults_of(found[1])})
                commit()
                draw()

            add.connect("clicked", added)
            box.append(add)
            return False

        draw()
        return box

    # ---------- rows ----------

    @staticmethod
    def row_of(title, control, hint="", help_text="", beside=False):
        """
        One setting: its name, its field, then what to type and HubDeck's own help as lines under
        it. `beside`: a small field stands to the right of its name instead of under it.
        """
        row = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        name = label(title, css=["heading"])
        if beside:
            line = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
            name.set_valign(Gtk.Align.CENTER)
            control.set_hexpand(False)
            control.set_halign(Gtk.Align.END)
            control.set_valign(Gtk.Align.CENTER)
            line.append(name)
            line.append(control)
            row.append(line)
        else:
            row.append(name)
            row.append(control)
        if hint:
            row.append(label(hint, css=["caption", "dim-label"]))
        if help_text:
            row.append(label(help_text, css=["caption", "dim-label"]))
        return row

    def field_row(self, field, value, on_set, depth):
        widget = field["widget"]
        beside = False
        if widget == "choice":
            options = self.list_of(field["from"]) if field.get("from") else [(v, text) for v, text in field.get("options") or []]
            if field.get("from") and field.get("empty") is not None:
                options = [("", field["empty"])] + options
            control = self.dropdown(options, value, lambda v: on_set(v, False))
            control.set_size_request(220, -1)
            beside = True
        elif widget == "number":
            control = self.spin(field.get("min"), field.get("max"), field.get("step"), value, on_set)
            beside = True
        elif widget == "lines":
            control = self.lines_field(_text(value), lambda text: on_set(text, True))
        elif widget == "text":
            control = self.text_field(field, value, on_set)
        elif widget == "hotkey":
            control = self.hotkey_field(field, value, on_set)
        elif widget == "secret":
            control = self.secret_field(value, on_set)
        elif widget == "picture":
            control = self.picture_field(value, on_set)
        elif widget == "fit":
            control = self.fit_field(field, value, on_set)
        elif widget in ("steps", "modes"):
            control = self.nested_field(field, value, on_set, depth)
        else:
            control = self.json_field(value, on_set)
        row = self.row_of(f"{field['label']} (as JSON)" if widget == "json" else field["label"], control, field.get("hint") or "", field.get("help") or "", beside=beside)
        row.decklink_field = field
        return row

    def build(self, container, fields, params, on_set, depth=0):
        """
        Draws `fields` into `container`: `params()` are the settings now, `on_set(key, value,
        later)` stores one (`later`: the user is still typing). Fields that depend on another
        setting show and hide as it changes. Returns the rows.
        """
        rows = []

        def refresh():
            now = params() or {}
            for row in rows:
                row.set_visible(shown_now(row.decklink_field, now))

        def set_one(key, value, later):
            on_set(key, value, later)
            refresh()

        for field in fields:
            row = self.field_row(field, (params() or {}).get(field["key"]), lambda value, later=False, key=field["key"]: set_one(key, value, later), depth)
            rows.append(row)
            container.append(row)
        refresh()
        return rows
