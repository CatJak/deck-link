# The "HubDeck action" on a StreamController key or dial: it runs a HubDeck control or any HubDeck
# action and shows HubDeck's picture of it. hubdeck_keys.py does the work; this file connects it to
# StreamController (src/backend/PluginManager/ActionCore.py: events through EventAssigners, the
# picture with set_media, the settings below the action in StreamController's window with
# get_custom_config_area, the action's settings in its page with get_settings/set_settings) and
# draws the settings: what it runs, Find and Refresh, "Already set in HubDeck" and "Any HubDeck
# action" with HubDeck's pictures, the picked action's own settings, and HubDeck's data folder.
#
# StreamController calls an action's handlers on threads of their own and builds its settings on
# GTK's main thread; everything here that waits for HubDeck runs on another thread and comes back
# to the main thread with GLib.idle_add.

import base64
import json
import threading

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
from gi.repository import Adw, Gdk, GLib, Gtk, Pango
from PIL import Image
import io

from src.backend.DeckManagement.InputIdentifier import Input
from src.backend.PluginManager.ActionCore import ActionCore
from src.backend.PluginManager.EventAssigner import EventAssigner

from .flatpak import hint as flatpak_hint
from .hubdeck import UNREACHABLE, HubDeckError
from .hubdeck_keys import KeyRuns, describe
from .hubdeck_lists import pick_of, short_title
from .sc_deck import SERIAL

PROBLEMS = {
    "no-folder": "HubDeck's data folder was not found. Start HubDeck once on this computer, or set its folder at the bottom of these settings, then press Refresh.",
    "not-running": "HubDeck is not running. Start it, then press Refresh.",
    "timeout": "HubDeck did not answer in time. Press Refresh to ask again.",
    "token": "HubDeck refused Deck Link's token: the data folder in use may belong to another HubDeck. Check the folder at the bottom of these settings, then press Refresh.",
    "bad-answer": "Something that is not HubDeck answers on HubDeck's port. Restart HubDeck, then press Refresh.",
}
TEXT_HINTS = {"target": "A file, a folder, a program or a URL", "hotkey": "e.g. Ctrl+Shift+F13", "app": "A program's name, e.g. spotify"}
KNOWN_TYPES = ("select", "number", "text", "target", "hotkey", "app", "profile", "page")


def texture_of(png_base64):
    try:
        return Gdk.Texture.new_from_bytes(GLib.Bytes.new(base64.b64decode(png_base64)))
    except Exception:  # noqa: BLE001
        return None


def picture_widget(size):
    picture = Gtk.Picture()
    picture.set_size_request(size, size)
    picture.set_can_shrink(True)
    try:
        picture.set_content_fit(Gtk.ContentFit.CONTAIN)
    except AttributeError:
        pass
    picture.add_css_class("card")
    return picture


def label(text="", css=None, wrap=True, xalign=0.0, ellipsize=False):
    widget = Gtk.Label(label=text, xalign=xalign)
    if wrap:
        widget.set_wrap(True)
        widget.set_wrap_mode(Pango.WrapMode.WORD_CHAR)
    if ellipsize:
        widget.set_ellipsize(Pango.EllipsizeMode.END)
    for c in (css or []):
        widget.add_css_class(c)
    return widget


class HubDeckAction(ActionCore):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.has_configuration = True
        self._drawn_seq = 0
        self.runs = KeyRuns(
            self.plugin_base.service,
            self._name(),
            settings=lambda: dict(self.get_settings() or {}),
            alert=self._alert,
            own_deck=self._on_own_deck,
            log=self.plugin_base.log,
            debug=self.plugin_base.debug,
            ran=self._ran,
        )
        self._redraw = None
        self.add_event_assigner(EventAssigner(id="Run Down", ui_label="Push", default_events=[Input.Key.Events.DOWN, Input.Dial.Events.DOWN], callback=lambda data=None: self.runs.down()))
        self.add_event_assigner(EventAssigner(id="Run Up", ui_label="Release", default_events=[Input.Key.Events.UP, Input.Dial.Events.UP], callback=lambda data=None: self.runs.up()))
        self.add_event_assigner(EventAssigner(id="Turn Right", ui_label="Turn right", default_events=[Input.Dial.Events.TURN_CW], callback=lambda data=None: self.runs.turn(1)))
        self.add_event_assigner(EventAssigner(id="Turn Left", ui_label="Turn left", default_events=[Input.Dial.Events.TURN_CCW], callback=lambda data=None: self.runs.turn(-1)))
        self.plugin_base.actions.add(self)

    def _name(self):
        try:
            where = f"dial {int(self.input_ident.json_identifier) + 1}" if isinstance(self.input_ident, Input.Dial) else f"key {self.input_ident.json_identifier}"
            return f"{where} of page {self.page.get_name()}"
        except Exception:  # noqa: BLE001
            return "a key"

    def _on_own_deck(self):
        try:
            return self.deck_controller.deck.get_serial_number() == SERIAL
        except Exception:  # noqa: BLE001
            return False

    def _alert(self):
        try:
            if self.on_ready_called:
                self.show_error(duration=1)
        except Exception:  # noqa: BLE001
            pass

    def _ran(self):
        """HubDeck took a push or a turn: its picture of it may have changed (a toggle, a volume)."""
        if self._redraw:
            self._redraw.cancel()
        self._redraw = threading.Timer(0.4, self.draw)
        self._redraw.daemon = True
        self._redraw.start()

    def on_ready(self):
        self.draw()

    def _gone(self):
        self.runs.stop()
        if self._redraw:
            self._redraw.cancel()
        self.plugin_base.actions.discard(self)

    def on_remove(self):
        self._gone()

    def on_removed_from_cache(self):
        self._gone()
        super().on_removed_from_cache()

    # ---------- the picture ----------

    def draw(self):
        """Show HubDeck's picture of what the key picked; without one, a few words."""
        self._drawn_seq += 1
        seq = self._drawn_seq
        settings = dict(self.get_settings() or {})
        pick = pick_of(settings)
        threading.Thread(target=self._draw_now, args=(seq, settings, pick), name="DeckLinkPicture", daemon=True).start()

    def _draw_now(self, seq, settings, pick):
        image = None
        text = ""
        if not pick:
            text = "Pick an\naction"
        else:
            try:
                image = Image.open(io.BytesIO(base64.b64decode(self.plugin_base.service.png(pick))))
                image.load()
            except Exception as e:  # noqa: BLE001
                label_text = settings.get("label") if isinstance(settings.get("label"), str) else ""
                text = short_title(label_text or (pick["control"] if pick["type"] == "binding" else pick["action"]))
                self.plugin_base.debug(f"no picture for {self._name()} ({describe(pick)}): {e}")
                if isinstance(e, HubDeckError) and e.kind in UNREACHABLE:
                    self.plugin_base.watch_for_hubdeck()
        if seq != self._drawn_seq or not self.on_ready_called:
            return
        try:
            if image is not None:
                self.set_media(image=image)
                self.set_center_label("")
            else:
                self.set_media(media_path=self.plugin_base.get_asset_path("key.png"), size=0.75)
                self.set_center_label(text, font_size=12)
        except Exception as e:  # noqa: BLE001 - the key went away meanwhile
            self.plugin_base.debug(f"drawing {self._name()}: {e!r}")

    # ---------- the settings in StreamController's window ----------

    def get_custom_config_area(self):
        return SettingsArea(self).widget


class SettingsArea:
    """The settings of one HubDeck action, below it in StreamController's window."""

    def __init__(self, action):
        self.action = action
        self.service = action.plugin_base.service
        self.dial = isinstance(action.input_ident, Input.Dial)
        self.settings = dict(action.get_settings() or {})
        self.lists = None
        self.tab = "actions" if (not self.settings.get("control") and self.settings.get("action")) else "bindings"
        self.query = ""
        self.save_timer = None
        self.alive = True
        self.picture_rows = []

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8, margin_top=8, margin_bottom=8, margin_start=4, margin_end=4)
        box.connect("destroy", lambda *_: setattr(self, "alive", False))
        self.widget = box

        self.status = label(css=["error"])
        self.status.set_visible(False)
        box.append(self.status)

        runs = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        self.picked_picture = picture_widget(56)
        runs.append(self.picked_picture)
        texts = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, hexpand=True)
        texts.append(label("Runs", css=["caption-heading", "dim-label"]))
        self.picked = label("Nothing yet: pick it below.")
        texts.append(self.picked)
        self.picked_note = label(css=["caption", "dim-label"])
        texts.append(self.picked_note)
        runs.append(texts)
        box.append(runs)

        tools = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        self.search = Gtk.SearchEntry(placeholder_text="Find: name, key, action…", hexpand=True)
        self.search.connect("search-changed", self._on_search)
        tools.append(self.search)
        refresh = Gtk.Button(label="Refresh", tooltip_text="Ask HubDeck for its lists again")
        refresh.connect("clicked", lambda *_: self.load(fresh=True))
        tools.append(refresh)
        box.append(tools)

        tabs = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, css_classes=["linked"], homogeneous=True)
        self.tab_bindings = Gtk.ToggleButton(label="Already set in HubDeck")
        self.tab_actions = Gtk.ToggleButton(label="Any HubDeck action", group=self.tab_bindings)
        (self.tab_actions if self.tab == "actions" else self.tab_bindings).set_active(True)
        self.tab_bindings.connect("toggled", lambda b: b.get_active() and self._set_tab("bindings"))
        self.tab_actions.connect("toggled", lambda b: b.get_active() and self._set_tab("actions"))
        tabs.append(self.tab_bindings)
        tabs.append(self.tab_actions)
        box.append(tabs)

        self.list = Gtk.ListBox(selection_mode=Gtk.SelectionMode.NONE, css_classes=["boxed-list"])
        self.list.connect("row-activated", self._on_row)
        scrolled = Gtk.ScrolledWindow(min_content_height=320, max_content_height=320, hscrollbar_policy=Gtk.PolicyType.NEVER)
        scrolled.set_child(self.list)
        self.scrolled = scrolled
        box.append(scrolled)
        self.hidden_note = label(css=["caption", "dim-label"])
        box.append(self.hidden_note)

        self.form = Adw.PreferencesGroup()
        self.form_rows = []
        self.form.set_visible(False)
        box.append(self.form)

        folder_group = Adw.PreferencesGroup(title="HubDeck's data folder")
        self.folder_row = Adw.EntryRow(title="Folder (empty: the usual place)", show_apply_button=True)
        self.folder_row.set_text(str(action.plugin_base.get_settings().get("hubdeck-folder", "")))
        self.folder_row.connect("apply", self._on_folder)
        folder_group.add(self.folder_row)
        box.append(folder_group)
        self.folder_note = label(css=["caption", "dim-label"])
        box.append(self.folder_note)

        self.render()
        self.load(fresh=False)

    # ---------- loading ----------

    def load(self, fresh):
        self.lists = None if fresh else self.lists
        if fresh:
            self.service.forget()
        self.render()

        def work():
            lists = self.service.lists(fresh=fresh)
            GLib.idle_add(self._loaded, lists)
            if fresh:
                self.action.draw()

        threading.Thread(target=work, name="DeckLinkLists", daemon=True).start()

    def _loaded(self, lists):
        if not self.alive:
            return False
        self.lists = lists
        self.render()
        return False

    # ---------- what the key can do ----------

    def usable(self, inputs):
        inputs = inputs if isinstance(inputs, list) else []
        return ("press" in inputs or "turn" in inputs) if self.dial else "press" in inputs

    def matches(self, *texts):
        if not self.query:
            return True
        hay = " ".join(t for t in texts if t).lower()
        return all(word in hay for word in self.query.lower().split())

    def picked_binding(self):
        s = self.settings
        return isinstance(s.get("control"), str) and s.get("control") and isinstance(s.get("profile"), str) and s.get("profile")

    def picked_action(self):
        return not self.picked_binding() and isinstance(self.settings.get("action"), str) and self.settings.get("action")

    def find_binding(self):
        if not self.lists or not self.lists.get("ok"):
            return None
        for group in self.lists["bindings"]["groups"]:
            for item in group["items"]:
                if item["profile"] == self.settings.get("profile") and item["control"] == self.settings.get("control"):
                    return group, item
        return None

    def find_action(self, action_id):
        if not self.lists or not self.lists.get("ok"):
            return None
        for group in self.lists["actions"]["groups"]:
            for item in group["items"]:
                if item["action"] == action_id:
                    return group, item
        return None

    # ---------- drawing ----------

    def render(self):
        self.show_status()
        self.show_picked()
        self.show_list()
        self.show_form()
        lists = self.lists
        self.folder_note.set_label(f"In use: {lists['folder']}" if lists and lists.get("ok") and lists.get("folder") else "Leave empty to look in the usual place (~/.local/share/dev.hubdeck.app on Linux).")

    def show_status(self):
        lists = self.lists
        text = ""
        if lists and not lists.get("ok"):
            text = PROBLEMS.get(lists.get("problem"), f"Deck Link could not read HubDeck's lists: {lists.get('message')}")
            if lists.get("problem") == "no-folder" and lists.get("looked"):
                text += f"\nLooked in: {', '.join(lists['looked'])}"
            sandbox = flatpak_hint(getattr(self.action.plugin_base, "flatpak", None), lists.get("problem"))
            if sandbox:
                text += f"\n{sandbox}"
        elif lists and not lists.get("hasRun"):
            text = "This HubDeck cannot run actions for other decks: it has no `run`. You can pick here, but presses do nothing until HubDeck is a build with `run` (see Deck Link's README)."
        self.status.set_label(text)
        self.status.set_visible(bool(text))

    def show_picked(self):
        s = self.settings
        note = ""
        found = None
        if self.picked_binding():
            found = self.find_binding()
            if found:
                group, item = found
                where = " › ".join(t for t in (group["title"], group["place"], item["name"]) if t)
                text = f"{item['label']}  ({where})"
                if item.get("onlyOnDeck"):
                    note = "Runs only while this profile is on HubDeck's deck."
            else:
                text = f"{s.get('label') or s.get('control')}  ({s.get('control')})"
                if self.lists and self.lists.get("ok"):
                    note = "Not found in HubDeck any more: pick it again."
        elif self.picked_action():
            found = self.find_action(s["action"])
            text = f"{found[1]['name'] if found else s.get('label') or s['action']}  ({found[0]['title'] if found else s['action']})"
            if self.lists and self.lists.get("ok") and not found:
                note = "HubDeck has no such action any more (a plugin removed?)."
        else:
            text = "Nothing yet: pick it below."
        self.picked.set_label(text)
        self.picked_note.set_label(note)
        self.picked_note.set_visible(bool(note))
        self.picked_picture.set_paintable(None)
        pick = pick_of(s)
        if pick:
            def work():
                try:
                    texture = texture_of(self.service.png(pick))
                except Exception:  # noqa: BLE001
                    texture = None
                GLib.idle_add(lambda: self.alive and self.picked_picture.set_paintable(texture) and False)

            threading.Thread(target=work, name="DeckLinkPicked", daemon=True).start()

    def _row(self, picture, title, subtitle, selected, on_pick, tag=None):
        row = Gtk.ListBoxRow(activatable=True)
        row.decklink_pick = on_pick
        line = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10, margin_top=6, margin_bottom=6, margin_start=8, margin_end=8)
        line.append(picture)
        texts = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, hexpand=True, valign=Gtk.Align.CENTER)
        head = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        head.append(label(title, css=["heading"] if selected else [], wrap=False, ellipsize=True))
        if tag:
            head.append(label(tag, css=["caption", "warning"], wrap=False))
        texts.append(head)
        if subtitle:
            sub = label(subtitle, css=["caption", "dim-label"], wrap=False, ellipsize=True)
            sub.set_tooltip_text(subtitle)
            texts.append(sub)
        line.append(texts)
        if selected:
            line.append(Gtk.Image(icon_name="object-select-symbolic"))
            row.add_css_class("activatable")
        row.set_child(line)
        return row

    def _header(self, title, place=None, tag=None):
        row = Gtk.ListBoxRow(activatable=False, selectable=False)
        line = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6, margin_top=8, margin_bottom=2, margin_start=8, margin_end=8)
        line.append(label(title, css=["heading"], wrap=False, ellipsize=True))
        if place:
            line.append(label(f"· {place}", css=["dim-label"], wrap=False, ellipsize=True))
        if tag:
            line.append(label(tag, css=["caption", "accent"], wrap=False))
        row.set_child(line)
        return row

    def show_list(self):
        child = self.list.get_first_child()
        while child is not None:
            following = child.get_next_sibling()
            self.list.remove(child)
            child = following
        self.picture_rows = []
        self.hidden_note.set_label("")
        lists = self.lists

        def empty(text):
            self.list.append(self._header(text))

        if not lists:
            return empty("Asking HubDeck…")
        if not lists.get("ok"):
            return empty("No lists while HubDeck can't be reached.")
        shown = 0
        if self.tab == "bindings":
            for group in lists["bindings"]["groups"]:
                items = [i for i in group["items"] if self.usable(i["inputs"]) and self.matches(i["label"], i["name"], i["action"], i["control"], group["title"], group["place"])]
                if not items:
                    continue
                self.list.append(self._header(group["title"], group["place"], "on the deck" if group.get("active") else None))
                for item in items:
                    selected = self.settings.get("profile") == item["profile"] and self.settings.get("control") == item["control"]
                    picture = picture_widget(40)
                    subtitle = " · ".join(t for t in (item["name"], item["action"] if item["label"] != item["action"] else None) if t)
                    self.list.append(self._row(picture, item["label"], subtitle, selected, lambda item=item: self.pick_binding(item), "only on HubDeck's deck" if item.get("onlyOnDeck") else None))
                    self.picture_rows.append((picture, "binding", item))
                    shown += 1
            h = lists["bindings"].get("hidden") or {}
            parts = []
            if h.get("nothing"):
                parts.append(f"{h['nothing']} control{'' if h['nothing'] == 1 else 's'} that run nothing")
            if h.get("unknown"):
                parts.append(f"{h['unknown']} whose action HubDeck doesn't have (a plugin not installed?)")
            if h.get("drafts"):
                parts.append(f"{h['drafts']} draft profile{'' if h['drafts'] == 1 else 's'}")
            self.hidden_note.set_label(f"Not listed: {', '.join(parts)}." if parts else "")
        else:
            for group in lists["actions"]["groups"]:
                items = [i for i in group["items"] if self.usable(i["inputs"]) and self.matches(i["name"], i["description"], i["action"], group["title"])]
                if not items:
                    continue
                self.list.append(self._header(group["title"], None, "plugin" if group.get("plugin") else None))
                for item in items:
                    selected = bool(self.picked_action()) and self.settings.get("action") == item["action"]
                    picture = picture_widget(40)
                    self.list.append(self._row(picture, item["name"], item["description"], selected, lambda item=item: self.pick_action(item)))
                    self.picture_rows.append((picture, "action", item))
                    shown += 1
            if lists["actions"].get("hidden"):
                self.hidden_note.set_label("Not listed: timers, clocks and pomodoros, which HubDeck runs only on its own deck.")
        if not shown:
            empty("Nothing matches." if self.query else "No controls are set in HubDeck's profiles." if self.tab == "bindings" else "HubDeck lists no actions.")
        self._load_pictures(list(self.picture_rows))

    def _load_pictures(self, rows):
        def work():
            for picture, kind, item in rows[:200]:
                if not self.alive or rows is not None and self.picture_rows and rows[0][0] is not self.picture_rows[0][0]:
                    return
                png = self.service.picture_of_item(kind, item)
                if png:
                    texture = texture_of(png)
                    GLib.idle_add(lambda p=picture, t=texture: self.alive and p.set_paintable(t) and False)

        if rows:
            threading.Thread(target=work, name="DeckLinkListPictures", daemon=True).start()

    # ---------- picking ----------

    def save(self):
        self.action.set_settings(dict(self.settings))
        self.action.draw()

    def pick_binding(self, item):
        self.settings = {"profile": item["profile"], "control": item["control"], "label": item["label"], "inputs": item["inputs"]}
        self.save()
        self.action.plugin_base.log(f"{self.action._name()}: set to {item['label']} ({item['control']} of profile {item['profile']}).")
        self.render()

    def pick_action(self, item):
        params = {}
        for p in item["params"]:
            if isinstance(p, dict) and isinstance(p.get("key"), str):
                params[p["key"]] = p.get("default", "")
        self.settings = {"action": item["action"], "params": params, "label": item["name"], "inputs": item["inputs"]}
        self.save()
        self.action.plugin_base.log(f"{self.action._name()}: set to HubDeck's action {item['name']} ({item['action']}).")
        self.render()

    def _on_row(self, _list, row):
        pick = getattr(row, "decklink_pick", None)
        if pick:
            pick()

    def _set_tab(self, tab):
        if self.tab != tab:
            self.tab = tab
            self.show_list()

    def _on_search(self, entry):
        self.query = entry.get_text().strip()
        self.show_list()

    def _on_folder(self, row):
        folder = row.get_text().strip()
        settings = self.action.plugin_base.get_settings()
        settings["hubdeck-folder"] = folder
        self.action.plugin_base.set_settings(settings)
        self.action.plugin_base.folder_changed(folder)
        self.load(fresh=True)

    # ---------- the picked action's settings ----------

    def set_param(self, key, value, later=False):
        params = dict(self.settings.get("params") or {})
        params[key] = value
        self.settings = {**self.settings, "params": params}
        if self.save_timer:
            GLib.source_remove(self.save_timer)
            self.save_timer = None
        if later:
            def fire():
                self.save_timer = None
                self.save()
                return False

            self.save_timer = GLib.timeout_add(500, fire)
        else:
            self.save()
        self.refresh_visibility()

    def refresh_visibility(self):
        params = self.settings.get("params") or {}
        for row, param in self.form_rows:
            when = param.get("when")
            visible = True
            if isinstance(when, list) and len(when) >= 2 and isinstance(when[1], list):
                visible = str(params.get(when[0], "")) in [str(v) for v in when[1]]
            row.set_visible(visible)

    def field(self, param, value):
        kind = param.get("type")
        title = param.get("label") or param.get("key")
        if kind not in KNOWN_TYPES:
            title = f"{title} (as JSON)"
        if kind in ("select", "profile", "page"):
            if kind == "select":
                options = [(str(v), str(text)) for v, text in (param.get("options") or []) if True]
            else:
                lists = self.lists if self.lists and self.lists.get("ok") else {"choices": {"profiles": [], "pages": []}}
                if kind == "profile":
                    options = [("", "—")] + [(p["id"], p["name"]) for p in lists["choices"]["profiles"]]
                else:
                    options = [("", "The main page")] + [(p["id"], f"{p['name']} ({p['profile']})") for p in lists["choices"]["pages"]]
            if not any(v == str(value if value is not None else "") for v, _ in options):
                options.append((str(value if value is not None else ""), str(value if value is not None else "")))
            row = Adw.ComboRow(title=title, model=Gtk.StringList.new([text for _, text in options]))
            row.set_selected(next(i for i, (v, _) in enumerate(options) if v == str(value if value is not None else "")))
            row.connect("notify::selected", lambda r, *_: self.set_param(param["key"], options[r.get_selected()][0] if kind != "select" else self._typed(param, options[r.get_selected()][0])))
            return row
        if kind == "number":
            def finite(n):
                return isinstance(n, (int, float)) and abs(n) < 1e15

            low = param.get("min") if finite(param.get("min")) else -1e9
            high = param.get("max") if finite(param.get("max")) else 1e9
            step = param.get("step") if finite(param.get("step")) and param.get("step") else 1
            row = Adw.SpinRow.new_with_range(low, high, step)
            row.set_title(title)
            try:
                row.set_value(float(value))
            except (TypeError, ValueError):
                pass
            row.set_digits(0 if float(step).is_integer() else 2)
            row.connect("notify::value", lambda r, *_: self.set_param(param["key"], int(r.get_value()) if float(step).is_integer() else r.get_value(), later=True))
            return row
        if kind in ("text", "target", "hotkey", "app"):
            row = Adw.EntryRow(title=title)
            row.set_text("" if value is None else str(value))
            if kind in TEXT_HINTS:
                row.set_tooltip_text(TEXT_HINTS[kind])
            row.connect("changed", lambda r: self.set_param(param["key"], r.get_text(), later=True))
            return row
        row = Adw.EntryRow(title=title)
        row.set_text(json.dumps(value))

        def changed(r):
            try:
                parsed = json.loads(r.get_text())
            except ValueError:
                r.add_css_class("error")
                return
            r.remove_css_class("error")
            self.set_param(param["key"], parsed, later=True)

        row.connect("changed", changed)
        return row

    @staticmethod
    def _typed(param, text):
        for v, _ in param.get("options") or []:
            if str(v) == text:
                return v
        return text

    def show_form(self):
        for row, _ in self.form_rows:
            self.form.remove(row)
        self.form_rows = []
        if not self.picked_action():
            self.form.set_visible(False)
            return
        found = self.find_action(self.settings["action"])
        if not found and (not self.lists or not self.lists.get("ok")):
            self.form.set_visible(False)
            return
        params = self.settings.get("params") or {}
        definitions = found[1]["params"] if found else []
        self.form.set_title(f"{found[1]['name']}: its settings" if found else "Its settings")
        self.form.set_description("This action has no settings." if found and not definitions else None)
        for param in definitions:
            if not isinstance(param, dict) or not isinstance(param.get("key"), str):
                continue
            row = self.field(param, params.get(param["key"]))
            if param.get("help"):
                row.set_tooltip_text(param["help"])
                if hasattr(row, "set_subtitle"):
                    row.set_subtitle(param["help"])
            self.form.add(row)
            self.form_rows.append((row, param))
        self.form.set_visible(True)
        self.refresh_visibility()
