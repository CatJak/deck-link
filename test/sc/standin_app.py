# Stand-ins for what the plugin's files import of StreamController and GTK, so that main.py,
# decklink/hubdeck_action.py and decklink/sc_deck.py can be loaded and their code run without either.
# What the tests need works here as in the file of StreamController's source named beside it; any other
# name of GTK or StreamController is an object that takes every call. How StreamController itself
# behaves cannot be learned from this. Only the standard library (Pillow is used where it is there).

import importlib
import os
import sys
import types
from enum import Enum
from unittest import mock

from standin import ROOT

FOLDER = os.path.join(ROOT, "for-streamcontroller")

try:
    import PIL.Image  # noqa: F401 - before the stand-ins are in place
except ImportError:
    pass


# ---------- src/backend/DeckManagement/InputIdentifier.py ----------

class InputEvent(Enum):
    def __new__(cls, string_name):
        one = object.__new__(cls)
        one._value_ = one.string_name = string_name
        return one


class InputIdentifier:
    input_type = ""

    def __init__(self, json_identifier):
        self.json_identifier = json_identifier

    def __eq__(self, other):
        return isinstance(other, InputIdentifier) and (self.input_type, self.json_identifier) == (other.input_type, other.json_identifier)

    def __hash__(self):
        return hash((self.input_type, self.json_identifier))


class Input:
    class Key(InputIdentifier):
        input_type = "keys"

        class Events(InputEvent):
            DOWN = "Key Down"
            UP = "Key Up"

    class Dial(InputIdentifier):
        input_type = "dials"

        class Events(InputEvent):
            DOWN = "Dial Down"
            UP = "Dial Up"
            TURN_CW = "Dial Turn CW"
            TURN_CCW = "Dial Turn CCW"

    class Touchscreen(InputIdentifier):
        input_type = "touchscreens"


class DialEventType(Enum):
    TURN = 1
    PUSH = 2


# ---------- src/backend/DeckManagement/DeckController.py ----------

class RotatedDeck:
    """The deck as DeckController holds it (StreamDeck/Devices/RotatedDeck.py): turned by 90 or 270 degrees it has its rows and columns swapped."""

    def __init__(self, deck, rotation=0):
        self.deck = deck
        self.rotation = rotation

    def key_layout(self):
        rows, columns = self.deck.key_layout()
        return (rows, columns) if self.rotation in (0, 180) else (columns, rows)

    def get_rotation(self):
        return self.rotation

    def set_rotation(self, rotation):
        self.rotation = rotation


class ControllerInput:
    def __init__(self, identifier):
        self.identifier = identifier
        self.press_state = False
        self.down_start_time = None
        self.events = []

    def event_callback(self, *event):
        self.events.append(event)


class DeckController:
    def __init__(self, deck_manager, deck):
        self.deck_manager = deck_manager
        self.deck = deck
        self.deck = RotatedDeck(deck, self.get_deck_settings().get("rotation", 0))
        self.media_player = object()
        self.allow_interaction = True
        self.active_page = None
        self.init_inputs()

    def init_inputs(self):
        rows, columns = self.deck.key_layout()
        self.inputs = [ControllerInput(Input.Key(f"{x}x{y}")) for y in range(rows) for x in range(columns)] + [ControllerInput(Input.Dial(str(n))) for n in range(4)]

    def get_input(self, identifier):
        return next((i for i in self.inputs if i.identifier == identifier), None)

    def get_alive(self):
        return True

    def get_deck_settings(self):
        return gl.settings_manager.get_deck_settings(self.deck.deck.serial_number if isinstance(self.deck, RotatedDeck) else self.deck.serial_number)

    def event_callback(self, identifier, *args):
        # a press that finds no input is dropped without a word
        if not self.allow_interaction:
            return
        found = self.get_input(identifier)
        if found:
            found.event_callback(*args)

    def set_rotation(self, value):
        if value != self.deck.get_rotation():
            self.deck.set_rotation(value)
            self.init_inputs()


class FakeDeck:
    """src/backend/DeckManagement/Subclasses/FakeDeck.py"""

    def __init__(self, serial_number=None, deck_type=None):
        self.serial_number = serial_number
        self._key_layout = self.load_key_layout()

    def key_layout(self):
        return self._key_layout


# ---------- src/backend/PluginManager ----------

class EventAssigner:
    def __init__(self, id, ui_label, callback, default_events=None):
        self.id = id
        self.callback = callback


class ActionCore:
    """An action on a key; what it shows is in `shown`, in order."""

    def __init__(self, action_id="", action_name="", deck_controller=None, page=None, plugin_base=None, state=0, input_ident=None):
        self.deck_controller = deck_controller
        self.page = page
        self.plugin_base = plugin_base
        self.input_ident = input_ident
        self.on_ready_called = False
        self.assigners = {}
        self.shown = []

    def add_event_assigner(self, assigner):
        self.assigners[assigner.id] = assigner

    def get_settings(self):
        return self.page.settings

    def on_ready(self):
        pass

    def on_update(self):
        self.on_ready()

    def on_removed_from_cache(self):
        pass

    def set_media(self, image=None, media_path=None, size=None, valign=None, halign=None, update=True):
        self.shown.append(image if image is not None else media_path)

    def set_bottom_label(self, text, font_size=None, update=True):
        pass

    def set_center_label(self, text, update=True):
        pass

    def show_error(self, duration=-1):
        self.shown.append("error")


class PluginBase:
    plugins = {}
    disabled_plugins = {}


class ActionInputSupport(Enum):
    UNSUPPORTED = 0
    UNTESTED = 1
    SUPPORTED = 2


class DeckSettings:
    """src/backend/SettingsManager.py, for the settings of decks."""

    def __init__(self):
        self.decks = {}

    def get_deck_settings(self, serial):
        return dict(self.decks.get(serial, {}))


def fresh_globals():
    """StreamController's `globals`, as it is once its decks are loaded (globals.py)."""
    gl.app = None
    gl.app_version = "1.5.0-beta.16"
    gl.settings_manager = DeckSettings()
    gl.deck_manager = types.SimpleNamespace(deck_controller=[])
    gl.page_manager = mock.MagicMock()
    return gl


gl = types.ModuleType("globals")
fresh_globals()


# ---------- loading the plugin ----------

def _module(name, **names):
    """A module with these names; any other one is an object that takes every call."""
    module = types.ModuleType(name)
    module.__path__ = []
    module.__getattr__ = lambda attribute: mock.MagicMock(name=f"{name}.{attribute}")
    for key, value in names.items():
        setattr(module, key, value)
    return module


def _modules():
    glib = _module("gi.repository.GLib", idle_add=lambda work, *args: work(*args), Error=type("GLibError", (Exception,), {}))
    modules = {
        "gi": _module("gi", require_version=lambda *_: None),
        "gi.repository": _module("gi.repository", GLib=glib),
        "loguru": _module("loguru"),
        "globals": gl,
        "StreamDeck": _module("StreamDeck"),
        "StreamDeck.Devices": _module("StreamDeck.Devices"),
        "StreamDeck.Devices.StreamDeck": _module("StreamDeck.Devices.StreamDeck", DialEventType=DialEventType),
        "src": _module("src"),
        "src.Signals": _module("src.Signals"),
        "src.Signals.Signals": _module("src.Signals.Signals"),
        "src.backend": _module("src.backend"),
        "src.backend.DeckManagement": _module("src.backend.DeckManagement"),
        "src.backend.DeckManagement.DeckController": _module("DeckController", DeckController=DeckController),
        "src.backend.DeckManagement.HelperMethods": _module("HelperMethods", recursive_hasattr=lambda *_: False),
        "src.backend.DeckManagement.InputIdentifier": _module("InputIdentifier", Input=Input, InputEvent=InputEvent, InputIdentifier=InputIdentifier),
        "src.backend.DeckManagement.Subclasses": _module("Subclasses"),
        "src.backend.DeckManagement.Subclasses.FakeDeck": _module("FakeDeck", FakeDeck=FakeDeck),
        "src.backend.PluginManager": _module("src.backend.PluginManager"),
        "src.backend.PluginManager.ActionCore": _module("ActionCore", ActionCore=ActionCore),
        "src.backend.PluginManager.ActionHolder": _module("ActionHolder"),
        "src.backend.PluginManager.ActionInputSupport": _module("ActionInputSupport", ActionInputSupport=ActionInputSupport),
        "src.backend.PluginManager.EventAssigner": _module("EventAssigner", EventAssigner=EventAssigner),
        "src.backend.PluginManager.PluginBase": _module("PluginBase", PluginBase=PluginBase),
    }
    if "PIL" not in sys.modules:
        modules["PIL"] = _module("PIL")
    return modules


_loaded = None


def plugin_modules():
    """The plugin's files as StreamController imports them, `<folder>.main` and what that imports: `main`, `hubdeck_action`, `hubdeck_keys`, `sc_deck`..."""
    global _loaded
    if _loaded is None:
        # the stand-ins are there only while the plugin is imported: librsvg's tests want the real `gi`
        with mock.patch.dict(sys.modules, _modules()), mock.patch.object(sys, "path", [FOLDER, *sys.path]):
            main = importlib.import_module("io_github_catjak_decklink.main")
            inside = "io_github_catjak_decklink.decklink."
            _loaded = types.SimpleNamespace(main=main, **{name[len(inside):]: module for name, module in sys.modules.items() if name.startswith(inside)})
    return _loaded

