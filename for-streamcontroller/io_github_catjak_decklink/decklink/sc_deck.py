# Deck Link's deck in StreamController, "HubDeck (Deck Link)": where the StreamController actions
# live that HubDeck's controls run (deck_side.py talks to HubDeck about it). It is a deck like a
# Stream Deck +, 4 rows of 8 keys and 4 dials, that StreamController drives as it drives a real one:
# the same DeckController, the same page loading and action objects, the same press and dial paths.
# Nobody has to open it in StreamController's window, but it shows there, and what is on it can be
# set up there like on any deck.
#
# What this rests on, in StreamController's source (src/backend/DeckManagement/...):
# - DeckManager.add_newly_connected_deck() and load_fake_decks(): a deck is any object with the
#   methods of a StreamDeck; Subclasses/FakeDeck.py emulates a model without hardware. This file's
#   deck is a FakeDeck of a Stream Deck + whose key and touchscreen pictures are kept, not dropped.
# - DeckController.py: `event_callback(identifier, ...)` is what the deck's reader thread calls for a
#   press (ControllerKey.event_callback(True/False): down, hold, short up, up) and a dial
#   (ControllerDial.event_callback(DialEventType.PUSH, True/False) or (TURN, ±1)). StreamController
#   calls it from other threads too (its key grid on the main thread, `trigger_action` from a thread
#   of its own), and runs the actions' handlers on threads of their own.
# - The pictures: MediaPlayerSetImageTask calls `deck.set_key_image(index, native)` with a JPEG of
#   120 x 120; the dials' pictures are parts of the 800 x 100 touchscreen strip,
#   `deck.set_touchscreen_image(native, x_pos, y_pos, width, height)`, one quarter per dial
#   (ControllerTouchScreen.get_dial_image_area).
# - The deck's page is a page file of its own, outside StreamController's pages folder, so it is not
#   in the owner's list of pages and nothing else is loaded on this deck (DeckController
#   load_default_page and load_page are overridden). The page is changed the way StreamController's
#   InputConfigurator.py changes one (`apply_spec`): its dict is
#   written, then `page.save()`, `page.load()` and `page.reload_similar_pages(identifier, True)`, on
#   the main thread.

import base64
import copy
import io
import json
import os
import threading
import time

from PIL import Image
from gi.repository import GLib

import globals as gl
from src.backend.DeckManagement.DeckController import DeckController
from src.backend.DeckManagement.HelperMethods import recursive_hasattr
from src.backend.DeckManagement.InputIdentifier import Input
from src.backend.DeckManagement.Subclasses.FakeDeck import FakeDeck
from src.backend.PluginManager.ActionInputSupport import ActionInputSupport
from src.backend.PluginManager.PluginBase import PluginBase
from StreamDeck.Devices.StreamDeck import DialEventType

from .deck_side import DeckError

SERIAL = "decklink-hubdeck"
DECK_NAME = "HubDeck (Deck Link)"
ROWS = 4
COLUMNS = 8
DIALS = 4
PAGE_FILE = f"{DECK_NAME}.json"
# a picture of a key goes to HubDeck at most this often (an animated key draws 30 times a second)
PICTURE_EVERY_S = 0.25
# the pictures in the lists for HubDeck's settings page
THUMB = 72


def _data_uri(image, kind="JPEG"):
    out = io.BytesIO()
    image.convert("RGB").save(out, format=kind, quality=90) if kind == "JPEG" else image.save(out, format=kind)
    return f"data:image/{kind.lower()};base64,{base64.b64encode(out.getvalue()).decode('ascii')}"


def on_main(work, timeout=15.0):
    """Run `work()` on GTK's main thread and wait for it (StreamController changes pages there)."""
    if threading.current_thread() is threading.main_thread():
        return work()
    done = threading.Event()
    box = {}

    def call():
        try:
            box["value"] = work()
        except Exception as e:  # noqa: BLE001 - handed to the waiting thread
            box["error"] = e
        finally:
            done.set()
        return False

    GLib.idle_add(call)
    if not done.wait(timeout):
        raise DeckError("busy", "StreamController did not get to it in time (its window busy?); try again.")
    if "error" in box:
        raise box["error"]
    return box.get("value")


def key_index(coords):
    x, y = (int(n) for n in str(coords).split("x"))
    return y * COLUMNS + x


def key_coords(index):
    return f"{index % COLUMNS}x{index // COLUMNS}"


def where_key(coords):
    x, y = (int(n) for n in str(coords).split("x"))
    return f"Row {y + 1} · key {x + 1}"


def labels_of(state):
    labels = state.get("labels") if isinstance(state.get("labels"), dict) else {}
    texts = []
    for position in ("top", "center", "bottom"):
        text = labels.get(position, {}).get("text") if isinstance(labels.get(position), dict) else None
        if isinstance(text, str) and text.strip():
            texts.append(" ".join(text.split()))
    return " ".join(texts)


def summary_of(actions):
    """A few words on what the actions of a key do, from their settings (as lib/opendeck-files.mjs `summary`)."""
    parts = []
    for action in actions:
        settings = action.get("settings") if isinstance(action.get("settings"), dict) else {}
        for key, value in settings.items():
            if len(parts) >= 3:
                break
            if value in ("", None, False) or isinstance(value, (dict, list)):
                continue
            text = " ".join(str(value).split())
            if text:
                parts.append(f"{key}: {text if len(text) <= 60 else text[:59] + '…'}")
    return " · ".join(parts)


def first_state(input_dict):
    states = input_dict.get("states") if isinstance(input_dict, dict) and isinstance(input_dict.get("states"), dict) else {}
    if "0" in states and isinstance(states["0"], dict):
        return states["0"]
    for key in sorted(states, key=lambda k: int(k) if str(k).isdigit() else 99):
        if isinstance(states[key], dict):
            return states[key]
    return {}


def actions_of(state):
    return [a for a in state.get("actions") or [] if isinstance(a, dict) and isinstance(a.get("id"), str) and a["id"]]


class HubDeckDeck(FakeDeck):
    """A Stream Deck + without hardware whose pictures go to `owner` (StreamController's FakeDeck drops them)."""

    def __init__(self, owner):
        self._owner = owner
        super().__init__(serial_number=SERIAL, deck_type="Stream Deck +")
        self._deck_type = DECK_NAME

    def load_key_layout(self):
        return [ROWS, COLUMNS]

    def set_key_layout(self, layout):
        # the size is fixed: HubDeck's controls name keys by their number
        return

    def id(self):
        return SERIAL

    def set_key_image(self, key, image):
        self._owner.key_image(key, image)

    def set_touchscreen_image(self, image, x_pos=0, y_pos=0, width=800, height=100):
        self._owner.touch_image(image, x_pos, y_pos, width, height)


class HubDeckController(DeckController):
    """StreamController's DeckController, with Deck Link's page as the only page it shows."""

    def __init__(self, deck_manager, deck, page_path, owner):
        self._decklink_page_path = page_path
        self._decklink_owner = owner
        super().__init__(deck_manager, deck)

    # StreamController turns a deck by numbering its keys anew, 8 rows of 4 for a deck of 4 rows of 8
    # (`_apply_rotation`): HubDeck's controls would press other keys than the ones picked, or none.
    # The setting is in StreamController's window and kept with the deck's settings, so it is ignored
    # there (`set_rotation`) and when the deck is made (`__init__` reads it with `get_deck_settings`).

    def get_deck_settings(self):
        return {**super().get_deck_settings(), "rotation": 0}

    def set_rotation(self, value):
        self._decklink_owner.refused_rotation()

    def load_default_page(self):
        if not self.get_alive():
            return
        page = gl.page_manager.get_page(self._decklink_page_path, self)
        self.load_page(page)

    def load_page(self, page, *args, **kwargs):
        if page is not None and os.path.abspath(page.json_path) != os.path.abspath(self._decklink_page_path):
            self._decklink_owner.refused_page(page)
            return
        return super().load_page(page, *args, **kwargs)


class ScDeck:
    """The StreamController side of deck_side.DeckSide."""

    def __init__(self, plugin, log, debug):
        self.plugin = plugin
        self._log = log
        self._debug = debug
        self.side = None
        self.controller = None
        self._serials = {}
        self._adding = threading.Lock()
        self._page_path = os.path.join(os.path.dirname(plugin.settings_path), PAGE_FILE)
        self._pending = {}
        self._sent = {}
        self._pictures_lock = threading.Lock()
        self._strip = None
        self._refused = set()
        self._said_rotation = False
        self._docs = {}
        self._page_stamp = None
        threading.Thread(target=self._send_pictures, name="DeckLinkPictures", daemon=True).start()

    # ---------- the deck in StreamController ----------

    def ready(self):
        manager = getattr(gl, "deck_manager", None)
        return self.controller is not None and manager is not None and self.controller in manager.deck_controller

    def app_version(self):
        return str(getattr(gl, "app_version", "") or "")

    def info(self):
        return {"id": SERIAL, "keys": ROWS * COLUMNS, "dials": DIALS, "columns": COLUMNS, "name": DECK_NAME}

    def is_own_action(self, action):
        return isinstance(action, str) and action.startswith(f"{self.plugin.get_plugin_id()}::")

    def _page_file(self):
        if not os.path.exists(self._page_path):
            os.makedirs(os.path.dirname(self._page_path), exist_ok=True)
            # no screen saver on this deck: a press during one only wakes the deck (ControllerKey.event_callback)
            page = {"settings": {"screensaver": {"overwrite": True, "enable": False}}, "keys": {}, "dials": {}}
            with open(self._page_path, "w", encoding="utf-8") as f:
                json.dump(page, f, indent=4)
        return self._page_path

    def add(self):
        """Add the deck to StreamController (as DeckManager.add_newly_connected_deck does), once."""
        manager = getattr(gl, "deck_manager", None)
        if manager is None:
            return
        with self._adding:
            if self.ready():
                return
            page_path = self._page_file()
            controller = HubDeckController(manager, HubDeckDeck(self), page_path, self)
            if getattr(controller, "deck", None) is None or getattr(controller, "media_player", None) is None:
                self._log(f"StreamController could not add the deck \"{DECK_NAME}\".")
                return
            self.controller = controller
            manager.deck_controller.append(controller)
            if recursive_hasattr(gl, "app.main_win.leftArea.deck_stack"):
                GLib.idle_add(gl.app.main_win.leftArea.deck_stack.add_page, controller)
            if recursive_hasattr(gl, "app.main_win.sidebar.page_selector"):
                GLib.idle_add(gl.app.main_win.sidebar.page_selector.update)
            self._log(f"added the deck \"{DECK_NAME}\" to StreamController ({ROWS} x {COLUMNS} keys, {DIALS} dials); its page is {page_path}.")
        if self.side:
            self.side.describe_soon()

    def refused_page(self, page):
        path = getattr(page, "json_path", "?")
        if path in self._refused:
            return
        self._refused.add(path)
        self._log(f"the deck \"{DECK_NAME}\" shows Deck Link's own page only; StreamController was asked to show the page \"{page.get_name()}\" on it (in its window, or by an action such as Change Page on a key HubDeck runs: set that action's deck to your own Stream Deck). It stays on Deck Link's page.")

    def refused_rotation(self):
        if self._said_rotation:
            return
        self._said_rotation = True
        self._log(f"the deck \"{DECK_NAME}\" stays as it is: StreamController's rotation setting does nothing on it, because HubDeck's controls know its keys by their number.")

    def page(self):
        if not self.ready():
            raise DeckError("not-ready", "Deck Link's deck is not in StreamController yet.")
        page = self.controller.active_page
        if page is None or os.path.abspath(page.json_path) != os.path.abspath(self._page_path):
            page = gl.page_manager.get_page(self._page_path, self.controller)
        return page

    # ---------- pictures ----------

    def key_image(self, key, native):
        if not isinstance(native, (bytes, bytearray)) or key >= ROWS * COLUMNS:
            return
        with self._pictures_lock:
            self._pending[f"key:{key}"] = ("bytes", bytes(native))

    def touch_image(self, native, x, y, width, height):
        try:
            part = Image.open(io.BytesIO(bytes(native))).convert("RGB")
        except Exception:  # noqa: BLE001
            return
        with self._pictures_lock:
            if self._strip is None:
                self._strip = Image.new("RGB", (800, 100))
            self._strip.paste(part, (int(x), int(y)))
            for dial in range(DIALS):
                left, right = dial * 200, (dial + 1) * 200
                if int(x) < right and int(x) + int(width) > left:
                    self._pending[f"dial:{dial}"] = ("image", self._strip.crop((left, 0, right, 100)))

    def _send_pictures(self):
        while True:
            time.sleep(PICTURE_EVERY_S)
            self._watch_page()
            with self._pictures_lock:
                pending, self._pending = self._pending, {}
            for name, (kind, value) in pending.items():
                try:
                    uri = f"data:image/jpeg;base64,{base64.b64encode(value).decode('ascii')}" if kind == "bytes" else _data_uri(value)
                except Exception:  # noqa: BLE001
                    continue
                if self._sent.get(name) == uri:
                    continue
                self._sent[name] = uri
                control, index = name.split(":")
                if self.side:
                    self.side.image(control, int(index), uri)

    def _watch_page(self):
        """
        The deck's page was saved (changed in StreamController's window, or an action's settings):
        tell HubDeck what is on it. And if StreamController let go of the deck (DeckManager
        on_resumed drops a deck it cannot find on USB after a suspend), it is added again.
        """
        manager = getattr(gl, "deck_manager", None)
        if self.controller is not None and manager is not None and self.controller not in manager.deck_controller:
            self.controller = None
            self._log(f"StreamController let go of the deck \"{DECK_NAME}\"; adding it again.")
            try:
                self.add()
            except Exception as e:  # noqa: BLE001
                self._log(f"adding the deck again: {e!r}")
        try:
            stamp = os.path.getmtime(self._page_path)
        except OSError:
            return
        if stamp != self._page_stamp:
            first = self._page_stamp is None
            self._page_stamp = stamp
            if not first and self.side and self.ready():
                self.side.describe_soon()

    # ---------- what is on the deck ----------

    def _holder(self, action_id):
        manager = getattr(gl, "plugin_manager", None)
        return (getattr(manager, "action_index", None) or {}).get(action_id)

    def _names(self, actions):
        names, plugins = [], []
        for action in actions:
            holder = self._holder(action["id"])
            names.append(getattr(holder, "action_name", None) or action["id"].split("::")[-1])
            plugin = getattr(getattr(holder, "plugin_base", None), "plugin_name", None) or action["id"].split("::")[0]
            if plugin not in plugins:
                plugins.append(plugin)
        return " → ".join(names), ", ".join(plugins)

    def slots(self):
        page = self.page()
        data = page.dict
        slots = []
        for input_type, control in (("keys", "key"), ("dials", "dial")):
            for json_id, input_dict in (data.get(input_type) or {}).items():
                state = first_state(input_dict)
                actions = actions_of(state)
                if not actions:
                    continue
                try:
                    index = key_index(json_id) if control == "key" else int(json_id)
                except ValueError:
                    continue
                if index < 0 or index >= (ROWS * COLUMNS if control == "key" else DIALS):
                    continue
                name, plugin = self._names(actions)
                slots.append({
                    "control": control,
                    "index": index,
                    "action": actions[0]["id"],
                    "name": name,
                    "plugin": plugin,
                    "title": labels_of(state),
                    "summary": summary_of(actions),
                    "settings": True,
                })
        slots.sort(key=lambda s: (s["control"] != "key", s["index"]))
        return slots

    # ---------- presses and turns from HubDeck ----------

    def press_key(self, index, down):
        if not self.ready() or index < 0 or index >= ROWS * COLUMNS:
            return False
        identifier = Input.Key(key_coords(index))
        if self.controller.get_input(identifier) is None:
            return False  # `event_callback` would drop it without a word
        self.controller.event_callback(identifier, bool(down))
        return True

    def dial(self, index, event, ticks):
        if not self.ready() or index < 0 or index >= DIALS:
            return False
        identifier = Input.Dial(str(index))
        if self.controller.get_input(identifier) is None:
            return False
        if event == "down":
            self.controller.event_callback(identifier, DialEventType.PUSH, True)
        elif event == "up":
            self.controller.event_callback(identifier, DialEventType.PUSH, False)
        elif event == "turn":
            # StreamController makes one step of each turn event, whatever its size
            # (ControllerDial.event_callback); HubDeck's detents are each a step
            step = 1 if ticks > 0 else -1
            for _ in range(min(127, abs(int(ticks)))):
                self.controller.event_callback(identifier, DialEventType.TURN, step)
        return True

    # ---------- the lists for HubDeck's settings page ----------

    def _serial(self, controller):
        """
        A deck's serial number, asked from the deck once and kept. On a real Stream Deck it is a USB
        request; it is made with the deck's own lock held, as StreamController holds it while it
        sends a picture, so that it never falls into the middle of one.
        """
        serial = self._serials.get(controller)
        if serial is None:
            deck = controller.deck
            if hasattr(deck, "__enter__"):
                with deck:
                    serial = deck.get_serial_number()
            else:
                serial = deck.get_serial_number()
            self._serials[controller] = serial
        return serial

    def _deck_name(self, controller):
        try:
            serial = self._serial(controller)
            name = gl.settings_manager.get_deck_settings(serial).get("name")
            return name or controller.deck.deck_type()
        except Exception:  # noqa: BLE001
            return "a deck"

    def docs(self, plugin):
        """A plugin's `actions.json` (as StreamController's ActionDocs.py reads it), or {}."""
        path = os.path.join(getattr(plugin, "PATH", ""), "actions.json")
        try:
            stamp = os.path.getmtime(path)
        except OSError:
            return {}
        had = self._docs.get(path)
        if had and had[0] == stamp:
            return had[1]
        try:
            with open(path, "r", encoding="utf-8") as f:
                docs = json.load(f)
        except (OSError, ValueError):
            docs = {}
        docs = docs if isinstance(docs, dict) else {}
        self._docs[path] = (stamp, docs)
        return docs

    def doc_of(self, holder):
        """What an action says about itself: `{description, settings}` from actions.json, else from its ActionHolder."""
        plugin = getattr(holder, "plugin_base", None)
        actions = self.docs(plugin).get("actions") if plugin else None
        doc = None
        if isinstance(actions, dict):
            doc = actions.get(holder.action_id) or actions.get(getattr(holder, "action_id_suffix", None) or holder.action_id.split("::")[-1])
        if isinstance(doc, dict):
            return {"description": doc.get("description") or "", "settings": doc.get("settings") if isinstance(doc.get("settings"), dict) else {}}
        return {"description": getattr(holder, "description", None) or "", "settings": getattr(holder, "settings_schema", None) or {}}

    def _picture_of(self, page_path, input_type, json_id, state, shown_on):
        """A picture of a key of another page: as it is drawn now, if the page is shown on a deck; else its own image, if it has one."""
        try:
            for controller in shown_on:
                if input_type == "keys":
                    controller_input = controller.get_input(Input.Key(json_id))
                    if controller_input is not None:
                        image = controller_input.get_current_image()
                        if image is not None:
                            return _data_uri(image.resize((THUMB, THUMB)))
                elif input_type == "dials":
                    controller_input = controller.get_input(Input.Dial(json_id))
                    if controller_input is not None:
                        image = controller_input.get_active_state().get_rendered_touch_image()
                        if image is not None:
                            image = image.copy()
                            image.thumbnail((THUMB * 2, THUMB))
                            return _data_uri(image)
            media = state.get("media") if isinstance(state.get("media"), dict) else {}
            path = media.get("path")
            if isinstance(path, str) and os.path.isfile(path) and not path.lower().endswith((".mp4", ".webm", ".mov", ".avi", ".mkv")):
                with Image.open(path) as image:
                    picture = image.convert("RGBA")
                    picture.thumbnail((THUMB, THUMB))
                    return _data_uri(picture, "PNG")
        except Exception as e:  # noqa: BLE001 - a key without a picture is still listed
            self._debug(f"no picture of {json_id} of {page_path}: {e!r}")
        return None

    def lists(self):
        groups = []
        hidden = {"own": 0, "unreadable": 0}
        images = []
        places = {}
        size = [0]

        def picture(uri):
            if not uri:
                return None
            if uri in places:
                return places[uri]
            if size[0] + len(uri) > 5_000_000:
                return None
            size[0] += len(uri)
            places[uri] = len(images)
            images.append(uri)
            return len(images) - 1

        shown = {}
        for controller in list(gl.deck_manager.deck_controller):
            if controller is self.controller or controller.active_page is None:
                continue
            shown.setdefault(os.path.abspath(controller.active_page.json_path), []).append(controller)
        for path in gl.page_manager.get_pages():
            name = os.path.splitext(os.path.basename(path))[0]
            try:
                data = gl.page_manager.get_page_data(path)
            except Exception as e:  # noqa: BLE001
                hidden["unreadable"] += 1
                self._debug(f"page {path}: {e!r}")
                continue
            on = shown.get(os.path.abspath(path), [])
            items = []
            for input_type, controller_name in (("keys", "Keypad"), ("dials", "Encoder")):
                for json_id, input_dict in (data.get(input_type) or {}).items():
                    state = first_state(input_dict)
                    actions = actions_of(state)
                    if not actions:
                        continue
                    if any(self.is_own_action(a["id"]) for a in actions):
                        hidden["own"] += 1
                        continue
                    try:
                        if input_type == "keys":
                            x, y = (int(n) for n in json_id.split("x"))
                            position, where, order = y * 100 + x, where_key(json_id), (0, y, x)
                        else:
                            position = int(json_id)
                            where, order = f"Dial {position + 1}", (1, 0, position)
                    except ValueError:
                        continue
                    action_names, plugin = self._names(actions)
                    items.append({
                        "device": "",
                        "profile": name,
                        "controller": controller_name,
                        "position": position,
                        "where": where,
                        "action": actions[0]["id"],
                        "name": action_names,
                        "plugin": plugin,
                        "title": labels_of(state),
                        "summary": summary_of(actions),
                        "image": picture(self._picture_of(path, input_type, json_id, state, on)),
                        "order": order,
                    })
            items.sort(key=lambda item: item.pop("order"))
            if items:
                groups.append({"device": "", "title": name, "place": f"shown on {', '.join(self._deck_name(c) for c in on)}" if on else "", "connected": True, "shown": bool(on), "items": items})

        any_groups = []
        for plugin_id, entry in sorted(PluginBase.plugins.items(), key=lambda kv: str(getattr(kv[1].get("object"), "plugin_name", kv[0])).lower()):
            plugin = entry.get("object")
            if plugin is None or plugin is self.plugin:
                continue
            items = []
            for holder in plugin.action_holders.values():
                if self.is_own_action(holder.action_id):
                    continue
                controllers = []
                if holder.get_input_compatibility(Input.Key("0x0")) != ActionInputSupport.UNSUPPORTED:
                    controllers.append("Keypad")
                if holder.get_input_compatibility(Input.Dial("0")) != ActionInputSupport.UNSUPPORTED:
                    controllers.append("Encoder")
                if not controllers:
                    continue
                doc = self.doc_of(holder)
                items.append({"plugin": plugin_id, "action": holder.action_id, "name": holder.action_name, "tooltip": doc["description"], "controllers": controllers, "settings": bool(doc["settings"]), "image": None})
            if items:
                any_groups.append({"title": plugin.plugin_name or plugin_id, "plugin": plugin_id, "items": items})
        return {"set": {"groups": groups, "hidden": hidden}, "any": {"groups": any_groups}, "images": images}

    # ---------- changing the deck's page ----------

    def _identifier(self, control, index):
        return Input.Key(key_coords(index)) if control == "key" else Input.Dial(str(index))

    def _write(self, identifier, input_dict):
        """Put `input_dict` (None: nothing) on one key or dial of the deck's page, as apply_spec does."""

        def work():
            page = self.page()
            inputs = page.dict.setdefault(identifier.input_type, {})
            if input_dict is None:
                inputs.pop(identifier.json_identifier, None)
            else:
                inputs[identifier.json_identifier] = input_dict
            page.save()
            page.load()
            page.reload_similar_pages(identifier=identifier, reload_self=True)

        on_main(work)

    def _source(self, source):
        page_path = None
        for path in gl.page_manager.get_pages():
            if os.path.splitext(os.path.basename(path))[0] == source["profile"]:
                page_path = path
                break
        if page_path is None:
            raise DeckError("gone", f"StreamController has no page \"{source['profile']}\" any more.")
        data = gl.page_manager.get_page_data(page_path)
        if source["controller"] == "Encoder":
            input_type, json_id = "dials", str(int(source["position"]))
            where = f"Dial {int(source['position']) + 1}"
        else:
            position = int(source["position"])
            json_id = f"{position % 100}x{position // 100}"
            input_type, where = "keys", where_key(json_id)
        input_dict = (data.get(input_type) or {}).get(json_id)
        actions = actions_of(first_state(input_dict or {}))
        if not actions or actions[0]["id"] != source["action"]:
            raise DeckError("gone", f"{where} of the page \"{source['profile']}\" no longer has that action in StreamController.")
        return copy.deepcopy(input_dict), where

    def put(self, control, index, source=None, action=None):
        if source is not None:
            input_dict, where = self._source(source)
            control = "dial" if source["controller"] == "Encoder" else "key"
            # a key that runs a HubDeck action would make HubDeck run itself (the lists leave such keys out)
            if any(self.is_own_action(a["id"]) for state in (input_dict.get("states") or {}).values() if isinstance(state, dict) for a in actions_of(state)):
                raise DeckError("own", f"{where} of the page \"{source['profile']}\" runs a HubDeck action: HubDeck would run itself.")
        else:
            holder = self._holder(action)
            if holder is None:
                raise DeckError("gone", f"StreamController has no action {action} any more (a plugin removed?).")
            probe = Input.Key("0x0") if control == "key" else Input.Dial("0")
            if holder.get_input_compatibility(probe) == ActionInputSupport.UNSUPPORTED:
                raise DeckError("wrong-input", f"{holder.action_name} is not for {control}s.")
            input_dict = {"states": {"0": {"actions": [{"id": action, "settings": {}}], "image-control-action": 0, "label-control-actions": [0, 0, 0], "background-control-action": 0}}}
            where = None
        self._write(self._identifier(control, index), input_dict)
        actions = actions_of(first_state(input_dict))
        name, _ = self._names(actions)
        return {"control": control, "index": index, "action": actions[0]["id"], "name": name, "where": where}

    def take(self, control, index, action):
        identifier = self._identifier(control, index)
        there = actions_of(first_state((self.page().dict.get(identifier.input_type) or {}).get(identifier.json_identifier) or {}))
        if there and there[0]["id"] == action:
            self._write(identifier, None)

    # ---------- an action's own settings ----------

    def _actions_at(self, control, index):
        identifier = self._identifier(control, index)
        input_dict = (self.page().dict.get(identifier.input_type) or {}).get(identifier.json_identifier)
        actions = actions_of(first_state(input_dict or {}))
        if not actions:
            raise DeckError("gone", f"{'Dial' if control == 'dial' else 'Key'} {index + 1} of Deck Link's deck has no action in StreamController.")
        return identifier, actions

    def inspector(self, control, index):
        identifier, actions = self._actions_at(control, index)
        listed = []
        for number, action in enumerate(actions):
            holder = self._holder(action["id"])
            doc = self.doc_of(holder) if holder is not None else {"description": "", "settings": {}}
            fields = []
            for key, spec in (doc["settings"] or {}).items():
                spec = spec if isinstance(spec, dict) else {"description": str(spec)}
                fields.append({
                    "key": key,
                    "type": str(spec.get("type") or ""),
                    "description": str(spec.get("description") or ""),
                    "values": spec.get("values") if isinstance(spec.get("values"), list) else None,
                    "default": spec.get("default"),
                    "example": spec.get("example"),
                    "required": bool(spec.get("required")),
                })
            settings = action.get("settings") if isinstance(action.get("settings"), dict) else {}
            name, plugin = self._names([action])
            listed.append({"number": number, "id": action["id"], "name": name, "plugin": plugin, "description": doc["description"], "fields": fields, "settings": settings, "known": holder is not None})
        where = where_key(identifier.json_identifier) if control == "key" else f"Dial {index + 1}"
        return {"name": listed[0]["name"], "none": False, "where": where, "deck": DECK_NAME, "actions": listed}

    def configure(self, control, index, number, values):
        identifier, actions = self._actions_at(control, index)
        if number < 0 or number >= len(actions):
            raise DeckError("gone", "That action is not on the key any more.")

        def work():
            page = self.page()
            state = first_state(page.dict[identifier.input_type][identifier.json_identifier])
            action = actions_of(state)[number]
            settings = action.setdefault("settings", {})
            for key, value in values.items():
                if isinstance(key, str):
                    settings[key] = value
            page.save()
            page.load()
            page.reload_similar_pages(identifier=identifier, reload_self=True)

        on_main(work)
        names = ", ".join(sorted(k for k in values if isinstance(k, str)))
        self._log(f"changed {names} of {actions[number]['id']} on {'dial' if control == 'dial' else 'key'} {index + 1} of the deck \"{DECK_NAME}\" (from HubDeck's settings page).")
