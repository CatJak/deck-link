# The "HubDeck action" on a StreamController key or dial: it runs a HubDeck control or any HubDeck
# action and shows HubDeck's picture of it. hubdeck_keys.py does the work; this file connects it to
# StreamController (src/backend/PluginManager/ActionCore.py: events through EventAssigners, the
# picture with set_media, the settings below the action in StreamController's window with
# get_custom_config_area, the action's settings in its page with get_settings/set_settings) and
# draws the settings: what it runs, straight under it the picked action's own settings (the fields
# are hubdeck_form.py's), then the lists to pick from ("Already set in HubDeck" and "Any HubDeck
# action" with HubDeck's pictures, Find and Refresh), which fold away once something is picked,
# and HubDeck's data folder.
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
from gi.repository import Gdk, GLib, Gtk
from PIL import Image
import io

import globals as gl

from src.backend.DeckManagement.InputIdentifier import Input
from src.backend.PluginManager.ActionCore import ActionCore
from src.backend.PluginManager.EventAssigner import EventAssigner

from .flatpak import hint as flatpak_hint
from .form_values import defaults_of
from .hubdeck import RUN_SWITCH, RUN_SWITCH_PLACE, UNREACHABLE, HubDeckError
from .hubdeck_form import Form, label
from .hubdeck_keys import KeyRuns, describe
from .hubdeck_lists import pick_of, short_title
from .sc_deck import HubDeckController

PROBLEMS = {
    "no-folder": "HubDeck's data folder was not found. Start HubDeck once on this computer, or set its folder at the bottom of these settings. Deck Link asks again by itself.",
    "not-running": "HubDeck is not running. Start it: these settings notice by themselves.",
    "timeout": "HubDeck did not answer in time. Deck Link asks again by itself.",
    "token": "HubDeck refused Deck Link's token: the data folder in use may belong to another HubDeck. Check the folder at the bottom of these settings.",
    "bad-answer": "Something that is not HubDeck answers on HubDeck's port. Restart HubDeck.",
}
# While something is in the way (HubDeck away, `run` switched off), how often the settings ask again.
WATCH_S = 4
# The lists to pick from: the height they always get, the height of a row, and what else of
# StreamController's sidebar stands above and below them while nothing is picked.
LIST_HEIGHT = 240
LIST_ROW = 44
LIST_AROUND = 560
# What a key says while nothing is picked for it.
NOT_SET = "Not set"
# The size of the words on a key without HubDeck's picture.
FACE_FONT = 18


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


class HubDeckAction(ActionCore):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.has_configuration = True
        self._drawn_seq = 0
        self._drawing = False
        self._draw_lock = threading.Lock()
        self._show_lock = threading.Lock()
        self.runs = KeyRuns(
            self.plugin_base.service,
            self._name(),
            settings=lambda: dict(self.get_settings() or {}),
            alert=self._alert,
            own_deck=self._on_own_deck,
            log=self.plugin_base.log,
            debug=self.plugin_base.debug,
            ran=self._ran,
            held=self._held,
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
        # By the controller's class, never by asking the deck: on a real Stream Deck
        # get_serial_number() is a USB request, and this runs at every press, on this plugin's
        # thread, at the moment StreamController draws the pressed key. Nothing here may talk to a
        # real deck. (Not by the deck's class: StreamController wraps every deck in a RotatedDeck.)
        try:
            return isinstance(self.deck_controller, HubDeckController)
        except Exception:  # noqa: BLE001
            return False

    def on_connected_deck(self):
        """
        Whether StreamController still has the action's deck. It keeps the pages of an unplugged
        deck, with their actions, and makes new ones when the deck comes back
        (PageManagerBackend.pages, by DeckController).
        """
        try:
            return self.deck_controller in gl.deck_manager.deck_controller
        except Exception:  # noqa: BLE001 - it cannot be told
            return True

    def _held(self):
        """
        Whether the key or dial is down now, as StreamController has it (DeckController.py: a key's
        `press_state`, a dial's `down_start_time`). While the deck takes no input (the screen is
        locked) or is gone, a release would not be seen: that counts as up. Reads fields only and
        asks the deck nothing, for the same reason as above.
        """
        try:
            controller = self.deck_controller
            if not controller.allow_interaction or not self.on_connected_deck():
                return False
            of = controller.get_input(self.input_ident)
            if of is None:
                return False
            return of.down_start_time is not None if isinstance(self.input_ident, Input.Dial) else bool(of.press_state)
        except Exception:  # noqa: BLE001 - it cannot be told: StreamController's release will do
            return True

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
        """
        StreamController asks for the key's picture, having taken it off the key: at the start and
        each time the page is shown (Page.py `initialize_actions`; DeckController.py
        `load_from_input_dict`, by way of `on_update`). HubDeck may have changed it meanwhile, so it
        is asked for a new one; until that is there, the last one stands instead of an empty key.
        """
        settings = dict(self.get_settings() or {})
        pick = pick_of(settings)
        last = self.plugin_base.service.last_key_png(pick) if pick else b""
        if last is not None:
            self._show(last, settings, pick)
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
        with self._draw_lock:
            self._drawn_seq += 1
            if self._drawing:
                return  # the thread at work asks once more, however often it was wanted meanwhile
            self._drawing = True
        threading.Thread(target=self._draw_all, name="DeckLinkPicture", daemon=True).start()

    def _draw_all(self):
        while True:
            seq = self._drawn_seq
            try:
                self._draw_now()
            except Exception as e:  # noqa: BLE001
                self.plugin_base.debug(f"drawing {self._name()}: {e!r}")
            with self._draw_lock:
                if seq == self._drawn_seq:
                    self._drawing = False
                    return

    def _draw_now(self):
        settings = dict(self.get_settings() or {})
        pick = pick_of(settings)
        png = b""
        if pick:
            try:
                png = self.plugin_base.service.key_png(pick)
            except Exception as e:  # noqa: BLE001
                self.plugin_base.debug(f"no picture for {self._name()} ({describe(pick)}): {e}")
                if isinstance(e, HubDeckError) and e.kind in UNREACHABLE:
                    self.plugin_base.watch_for_hubdeck()
        if pick_of(self.get_settings()) == pick:
            self._show(png, settings, pick)

    def _show(self, png, settings, pick):
        """Put a picture on the key (a PNG's bytes); without one, Deck Link's sign and what the key runs."""
        if not self.on_ready_called:
            return
        try:
            image = None
            if png:
                image = Image.open(io.BytesIO(png))
                image.load()
            # called on StreamController's threads and on this file's
            with self._show_lock:
                if image is not None:
                    self.set_media(image=image)
                    self.set_bottom_label("")
                else:
                    text = NOT_SET
                    if pick:
                        label_text = settings.get("label") if isinstance(settings.get("label"), str) else ""
                        text = short_title(label_text or (pick["control"] if pick["type"] == "binding" else pick["action"]))
                    # Deck Link's sign in the upper half and the words under it, not over it, so that
                    # both can be read on a key
                    self.set_media(media_path=self.plugin_base.get_asset_path("key.png"), size=0.5, valign=-0.8)
                    self.set_bottom_label(text, font_size=FACE_FONT)
                self.set_center_label("")
        except Exception as e:  # noqa: BLE001 - the key went away meanwhile
            self.plugin_base.debug(f"drawing {self._name()}: {e!r}")

    # ---------- the settings in StreamController's window ----------

    def get_custom_config_area(self):
        return SettingsArea(self).widget


class SettingsArea:
    """
    The settings of one HubDeck action, below it in StreamController's window. From the top: what
    stands in the way (HubDeck away, `run` switched off), what the key runs, the lists to pick
    from (folded away once something is picked; "Change…" brings them back), the picked action's
    own settings, HubDeck's data folder.
    """

    def __init__(self, action):
        self.action = action
        self.service = action.plugin_base.service
        self.dial = isinstance(action.input_ident, Input.Dial)
        self.settings = dict(action.get_settings() or {})
        self.lists = None
        self.more = None
        self.tab = "actions" if (not self.settings.get("control") and self.settings.get("action")) else "bindings"
        self.query = ""
        self.save_timer = None
        self.alive = True
        self.asking = False
        self.picture_rows = []
        # the lists are open while nothing is picked; once something is, "Change…" opens them
        self.picker_open = not pick_of(self.settings)
        self.form = Form(lambda: self.lists, lambda: self.more, self.find_action, self.service, log=action.plugin_base.log, ask_playlists=self._ask_playlists)

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10, margin_top=8, margin_bottom=8, margin_start=4, margin_end=4)
        box.connect("destroy", self._gone)
        box.connect("unmap", lambda *_: self.flush())
        self.widget = box

        self.status = label()
        self.status.set_use_markup(True)
        self.status.set_margin_top(10)
        self.status.set_margin_bottom(10)
        self.status.set_margin_start(12)
        self.status.set_margin_end(12)
        self.status_box = Gtk.Box(css_classes=["card"])
        self.status_sign = Gtk.Image(icon_name="dialog-warning-symbolic", valign=Gtk.Align.START, margin_top=12, margin_start=12)
        self.status_box.append(self.status_sign)
        self.status_box.append(self.status)
        self.status_box.set_visible(False)
        box.append(self.status_box)

        runs = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        # an image of one size whatever the size of HubDeck's picture, hidden while there is none
        self.picked_picture = Gtk.Image(pixel_size=64, valign=Gtk.Align.START, css_classes=["card"], overflow=Gtk.Overflow.HIDDEN)
        self.picked_picture.set_visible(False)
        self.picture_shown = ""
        runs.append(self.picked_picture)
        texts = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, hexpand=True, valign=Gtk.Align.CENTER)
        texts.append(label("Runs", css=["caption-heading", "dim-label"]))
        self.picked = label("Nothing yet: pick it below.", css=["heading"])
        texts.append(self.picked)
        self.picked_where = label(css=["caption", "dim-label"])
        texts.append(self.picked_where)
        self.picked_note = label(css=["caption", "warning"])
        texts.append(self.picked_note)
        runs.append(texts)
        self.change = Gtk.Button(valign=Gtk.Align.CENTER)
        self.change.connect("clicked", lambda *_: self._open_picker(not self.picker_open))
        runs.append(self.change)
        box.append(runs)

        # the lists to pick from: open while nothing is picked, and when "Change…" asks for them
        picker = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        tools = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        self.search = Gtk.SearchEntry(placeholder_text="Find: name, key, action…", hexpand=True)
        self.search.connect("search-changed", self._on_search)
        tools.append(self.search)
        refresh = Gtk.Button(label="Refresh", tooltip_text="Ask HubDeck for its lists again")
        refresh.connect("clicked", lambda *_: self.load(fresh=True))
        tools.append(refresh)
        picker.append(tools)

        tabs = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, css_classes=["linked"], homogeneous=True)
        self.tab_bindings = Gtk.ToggleButton(label="Already set in HubDeck")
        self.tab_actions = Gtk.ToggleButton(label="Any HubDeck action", group=self.tab_bindings)
        (self.tab_actions if self.tab == "actions" else self.tab_bindings).set_active(True)
        self.tab_bindings.connect("toggled", lambda b: b.get_active() and self._set_tab("bindings"))
        self.tab_actions.connect("toggled", lambda b: b.get_active() and self._set_tab("actions"))
        tabs.append(self.tab_bindings)
        tabs.append(self.tab_actions)
        picker.append(tabs)

        self.list = Gtk.ListBox(selection_mode=Gtk.SelectionMode.NONE, css_classes=["boxed-list"])
        self.list.connect("row-activated", self._on_row)
        scrolled = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER)
        scrolled.set_child(self.list)
        self.scrolled = scrolled
        picker.append(scrolled)
        self.hidden_note = label(css=["caption", "dim-label"])
        picker.append(self.hidden_note)
        self.picker = picker
        box.append(picker)

        # the picked action's own settings: straight under what it runs, the lists being folded away
        self.form_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        self.form_title = label(css=["heading"])
        self.form_box.append(self.form_title)
        self.form_note = label(css=["dim-label"])
        self.form_box.append(self.form_note)
        self.form_fields = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=14, margin_top=12, margin_bottom=12, margin_start=12, margin_end=12)
        self.form_card = Gtk.Box(css_classes=["card"])
        self.form_card.append(self.form_fields)
        self.form_box.append(self.form_card)
        self.form_box.set_visible(False)
        box.append(self.form_box)

        folder = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6, margin_top=6)
        line = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        self.folder_entry = Gtk.Entry(hexpand=True, placeholder_text="Found by itself")
        self.folder_entry.set_text(str(action.plugin_base.get_settings().get("hubdeck-folder", "")))
        self.folder_entry.connect("activate", self._on_folder)
        line.append(self.folder_entry)
        save = Gtk.Button(label="Save")
        save.connect("clicked", self._on_folder)
        line.append(save)
        folder.append(line)
        self.folder_note = label(css=["caption", "dim-label"])
        folder.append(self.folder_note)
        self.folder = Gtk.Expander(label="HubDeck's data folder")
        self.folder.set_child(folder)
        box.append(self.folder)

        self.render()
        self.load(fresh=False)
        GLib.timeout_add_seconds(WATCH_S, self._watch)

    def _gone(self, *_):
        self.flush()
        self.alive = False

    # ---------- loading ----------

    def load(self, fresh):
        """Ask HubDeck for its lists; `fresh`: Refresh was pressed, nothing kept is reused."""
        if fresh:
            self.lists = None
            self.more = None
            self.service.forget()
            self.render()
        self._ask(fresh)

    def _ask(self, fresh=False, away=False):
        """`fresh`: nothing kept is reused; `away`: only the lists are read again, not what is kept beside them."""
        if self.asking:
            return
        self.asking = True

        def work():
            try:
                lists = self.service.lists(fresh=fresh or away)
            except Exception as e:  # noqa: BLE001
                lists = {"ok": False, "problem": "error", "message": str(e) or repr(e), "looked": []}
            GLib.idle_add(self._loaded, lists)
            if fresh:
                self.action.draw()
            if lists.get("ok"):
                # after the lists, so that a slow one holds nothing up
                self.service.pick_lists(fresh=fresh)
                GLib.idle_add(self._more_loaded)

        threading.Thread(target=work, name="DeckLinkLists", daemon=True).start()

    def _ask_playlists(self):
        """A field for Spotify's playlists shows: its "Pick…" button comes once HubDeck has given them."""

        def work():
            self.service.playlists()
            GLib.idle_add(self._more_loaded)

        threading.Thread(target=work, name="DeckLinkPlaylists", daemon=True).start()

    def _loaded(self, lists):
        self.asking = False
        if not self.alive:
            return False
        was = self.lists
        if was is not None and was == lists:
            return False
        self.lists = lists
        if was is not None and was.get("ok") and lists.get("ok") and {**was, "run": None, "hasRun": None} == {**lists, "run": None, "hasRun": None}:
            # only how `run` stands changed: the fields stay as they are
            self.show_status()
            return False
        self.render()
        if lists.get("ok") and was is not None and not was.get("ok"):
            # HubDeck is back: the key's picture too
            self.action.draw()
        return False

    def _more_loaded(self):
        more = self.service.more()
        if self.alive and more != self.more:
            self.more = more
            self.form.refresh_pickers()
        return False

    def _watch(self):
        """While something is in the way, ask again now and then, so that the settings recover by themselves."""
        if not self.alive or self.widget.get_parent() is None:
            # StreamController took these settings out of its window (another key's are shown)
            self.alive = False
            return False
        lists = self.lists
        if lists is None or not self.widget.get_mapped():
            return True
        if not lists.get("ok"):
            self._ask()
        elif lists.get("run") == "off":

            def work():
                try:
                    state = self.service.run_state()
                except Exception:  # noqa: BLE001 - HubDeck went away: the next look says so
                    return
                GLib.idle_add(self._run_now, state)

            threading.Thread(target=work, name="DeckLinkRunState", daemon=True).start()
        elif self.service.hd.away():
            # a press found HubDeck gone while these settings were open
            self._ask(away=True)
        elif self.service.refused():
            # a press was refused while these settings were open
            self._run_now(self.service.refused())
        return True

    def _run_now(self, state):
        if self.alive and self.lists and self.lists.get("ok") and self.lists.get("run") != state:
            self.lists = {**self.lists, "run": state, "hasRun": state != "none"}
            self.show_status()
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
        self.show_form()
        self.show_list()
        self._open_picker(self.picker_open)
        lists = self.lists
        self.folder_note.set_label(f"In use: {lists['folder']}" if lists and lists.get("ok") and lists.get("folder") else "Leave empty to look in the usual place (~/.local/share/dev.hubdeck.app on Linux).")
        if lists and lists.get("problem") in ("no-folder", "token"):
            self.folder.set_expanded(True)
        self.widget.queue_draw()

    def show_status(self):
        lists = self.lists
        esc = GLib.markup_escape_text
        text = ""
        bad = False
        if lists and not lists.get("ok"):
            bad = True
            text = esc(PROBLEMS.get(lists.get("problem"), f"Deck Link could not read HubDeck's lists: {lists.get('message')}"))
            if lists.get("problem") == "no-folder" and lists.get("looked"):
                text += "\n" + esc(f"Looked in: {', '.join(lists['looked'])}")
            sandbox = flatpak_hint(getattr(self.action.plugin_base, "flatpak", None), lists.get("problem"))
            if sandbox:
                text += "\n" + esc(sandbox)
        elif lists and lists.get("run") == "off":
            bad = True
            text = (
                f"HubDeck does not let other programs run anything yet, so {'this dial' if self.dial else 'a press of this key'} does nothing. "
                f"In HubDeck, open <b>{esc(RUN_SWITCH_PLACE)}</b> and switch on <b>“{esc(RUN_SWITCH)}”</b>. "
                "Nothing has to be restarted: these settings notice by themselves."
            )
        elif lists and (lists.get("run") == "none" or lists.get("hasRun") is False):
            text = esc("This HubDeck is too old to run anything for other decks: it has no `run`. You can pick here, but presses do nothing until HubDeck is a build with `run` (see Deck Link's README).")
        self.status.set_markup(text)
        # the words stay as easy to read as the rest; the sign says how bad it is
        self.status_sign.set_from_icon_name("dialog-warning-symbolic" if bad else "dialog-information-symbolic")
        if bad:
            self.status_sign.add_css_class("warning")
        else:
            self.status_sign.remove_css_class("warning")
        self.status_box.set_visible(bool(text))

    def show_picked(self):
        s = self.settings
        note = ""
        where = ""
        found = None
        if self.picked_binding():
            found = self.find_binding()
            if found:
                group, item = found
                text = item["label"]
                where = " › ".join(t for t in (group["title"], group["place"], item["name"]) if t)
                if item.get("onlyOnDeck"):
                    note = "Runs only while this profile is on HubDeck's deck."
            else:
                text = str(s.get("label") or s.get("control"))
                where = str(s.get("control"))
                if self.lists and self.lists.get("ok"):
                    note = "Not found in HubDeck any more: pick it again."
        elif self.picked_action():
            found = self.find_action(s["action"])
            text = str(found[1]["name"] if found else s.get("label") or s["action"])
            where = str(found[0]["title"] if found else s["action"])
            if self.lists and self.lists.get("ok") and not found:
                note = "HubDeck has no such action any more (a plugin removed?)."
        else:
            text = "Nothing yet: pick it below."
        self.picked.set_label(text)
        self.picked_where.set_label(where)
        self.picked_where.set_visible(bool(where))
        self.picked_note.set_label(note)
        self.picked_note.set_visible(bool(note))
        pick = pick_of(s)
        shown = json.dumps(pick, sort_keys=True) if pick else ""
        if shown != self.picture_shown:
            # another pick: its picture takes the place once HubDeck has drawn it. The place is kept
            # meanwhile (unseen), so that nothing under it moves when the picture comes.
            self.picture_shown = shown
            self.picked_picture.set_from_paintable(None)
            self.picked_picture.set_opacity(0)
            self.picked_picture.set_visible(bool(pick))
        if pick:
            def show(texture):
                # no picture while HubDeck is away: no empty frame either
                if self.alive and self.picture_shown == shown:
                    self.picked_picture.set_from_paintable(texture)
                    self.picked_picture.set_opacity(1 if texture is not None else 0)
                return False

            def work():
                try:
                    texture = texture_of(self.service.png(pick))
                except Exception:  # noqa: BLE001
                    texture = None
                GLib.idle_add(show, texture)

            threading.Thread(target=work, name="DeckLinkPicked", daemon=True).start()

    def _open_picker(self, open_):
        picked = bool(pick_of(self.settings))
        self.picker_open = bool(open_) or not picked
        self.picker.set_visible(self.picker_open)
        self.change.set_visible(picked)
        self.change.set_label("Hide the lists" if self.picker_open else "Change…")
        self.change.set_tooltip_text(None if self.picker_open else "Pick something else for this key to run")
        if self.picker_open and open_ and picked:
            # the list the pick is in, at its row
            (self.tab_actions if self.picked_action() else self.tab_bindings).set_active(True)
            self._show_selected()

    def _fit_list(self, later=True):
        """
        The list is as tall as what it lists, up to what StreamController's window has left under
        the rows above it, so that the lists and what stands under them are in sight together.
        """
        if not self.alive:
            return False
        try:
            needs = self.list.measure(Gtk.Orientation.VERTICAL, max(self.list.get_width(), 200))[1]
            around = self.widget.get_ancestor(Gtk.ScrolledWindow)
            room = (around.get_height() if around is not None else 0) or LIST_HEIGHT + LIST_AROUND
            height = max(LIST_ROW, min(needs, max(LIST_HEIGHT, room - LIST_AROUND)))
        except Exception:  # noqa: BLE001 - only a convenience
            height = LIST_HEIGHT
        self.scrolled.set_max_content_height(-1)
        self.scrolled.set_min_content_height(height)
        self.scrolled.set_max_content_height(height)
        if later:
            # rows that were added a moment ago are measured rightly only once GTK has laid them out
            GLib.idle_add(self._fit_list, False)
        return False

    def _show_selected(self):
        """Scroll the list (only the list) to the row that is picked."""
        row = getattr(self, "selected_row", None)
        if row is None:
            return

        def scroll():
            try:
                ok, bounds = row.compute_bounds(self.list)
                if ok and self.alive:
                    adjustment = self.scrolled.get_vadjustment()
                    adjustment.set_value(max(0, min(bounds.get_y() - 80, adjustment.get_upper() - adjustment.get_page_size())))
            except Exception:  # noqa: BLE001 - only a convenience
                pass
            return False

        GLib.timeout_add(200, scroll)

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
            self.selected_row = row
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
        self.selected_row = None
        self.hidden_note.set_label("")
        self.hidden_note.set_visible(False)
        lists = self.lists

        def empty(text):
            self.list.append(self._header(text))

        def note(text):
            self.hidden_note.set_label(text)
            self.hidden_note.set_visible(bool(text))

        if not lists or not lists.get("ok"):
            empty("No lists while HubDeck can't be reached." if lists else "Asking HubDeck…")
            return self._fit_list()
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
                parts.append("1 control that runs nothing" if h["nothing"] == 1 else f"{h['nothing']} controls that run nothing")
            if h.get("unknown"):
                parts.append(f"{h['unknown']} whose action HubDeck doesn't have (a plugin not installed?)")
            if h.get("drafts"):
                parts.append(f"{h['drafts']} draft profile{'' if h['drafts'] == 1 else 's'}")
            note(f"Not listed: {', '.join(parts)}." if parts else "")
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
                note("Not listed: timers, clocks and pomodoros, which HubDeck runs only on its own deck.")
        if not shown:
            empty("Nothing matches." if self.query else "No controls are set in HubDeck's profiles." if self.tab == "bindings" else "HubDeck lists no actions.")
        self._fit_list()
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

    def flush(self):
        """What was typed a moment ago is stored now (the settings are being closed)."""
        if self.save_timer:
            GLib.source_remove(self.save_timer)
            self.save_timer = None
            self.save()

    def pick_binding(self, item):
        self.flush()
        self.settings = {"profile": item["profile"], "control": item["control"], "label": item["label"], "inputs": item["inputs"]}
        self.save()
        self.action.plugin_base.log(f"{self.action._name()}: set to {item['label']} ({item['control']} of profile {item['profile']}).")
        self.picker_open = False
        self.render()

    def pick_action(self, item):
        self.flush()
        self.settings = {"action": item["action"], "params": defaults_of(item), "label": item["name"], "inputs": item["inputs"]}
        self.save()
        self.action.plugin_base.log(f"{self.action._name()}: set to HubDeck's action {item['name']} ({item['action']}).")
        self.picker_open = False
        self.render()

    def _on_row(self, _list, row):
        pick = getattr(row, "decklink_pick", None)
        if pick:
            # after GTK is done with the click: picking takes the row away and folds the lists
            GLib.idle_add(lambda: self.alive and pick() and False)

    def _set_tab(self, tab):
        if self.tab != tab:
            self.tab = tab
            self.show_list()
            # the other list from its start, or at the row that is picked
            if getattr(self, "selected_row", None) is None:
                self.scrolled.get_vadjustment().set_value(0)
            else:
                self._show_selected()

    def _on_search(self, entry):
        self.query = entry.get_text().strip()
        self.show_list()

    def _on_folder(self, *_):
        folder = self.folder_entry.get_text().strip()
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

            self.save_timer = GLib.timeout_add(400, fire)
        else:
            self.save()

    def show_form(self):
        child = self.form_fields.get_first_child()
        while child is not None:
            following = child.get_next_sibling()
            self.form_fields.remove(child)
            child = following
        self.form.pickers = []
        found = self.find_action(self.settings["action"]) if self.picked_action() else None
        if not self.picked_action() or (not found and (not self.lists or not self.lists.get("ok"))):
            self.form_box.set_visible(False)
            return
        fields = found[1].get("fields") or [] if found else []
        self.form_title.set_label(f"{found[1]['name']}: its settings" if found else "Its settings")
        self.form_note.set_label("This action has no settings." if found and not fields else "")
        self.form_note.set_visible(bool(found and not fields))
        self.form_card.set_visible(bool(fields))
        self.form.build(self.form_fields, fields, lambda: self.settings.get("params") or {}, self.set_param)
        self.form_box.set_visible(True)
