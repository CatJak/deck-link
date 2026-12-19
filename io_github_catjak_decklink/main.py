# Deck Link for StreamController: a StreamController key or dial runs a HubDeck control or any
# HubDeck action ("HubDeck action", decklink/hubdeck_action.py), and HubDeck's controls run
# StreamController's actions, through a deck Deck Link adds to StreamController, "HubDeck (Deck
# Link)" (decklink/sc_deck.py), linked to Deck Link's HubDeck plugin (decklink/deck_side.py).
#
# StreamController imports a plugin as `plugins.<folder>.main` and makes an object of every
# PluginBase subclass it finds (src/backend/PluginManager/PluginManager.py `load_plugins`,
# `init_plugins`); `register()` reads manifest.json (PluginBase.py). Plugins are loaded before
# StreamController adds its decks (main.py `create_global_objects`, then `load`), so the deck is
# added once StreamController's main loop runs.

import os
import threading
import time
import weakref

import gi

gi.require_version("Gtk", "4.0")
from gi.repository import GLib, Gtk
from loguru import logger as log

import globals as gl
from src.backend.DeckManagement.InputIdentifier import Input
from src.backend.PluginManager.ActionHolder import ActionHolder
from src.backend.PluginManager.ActionInputSupport import ActionInputSupport
from src.backend.PluginManager.PluginBase import PluginBase
from src.Signals.Signals import AppQuit

from .decklink.deck_side import DeckSide
from .decklink.flatpak import NETWORK_COMMAND, flatpak_info
from .decklink.hubdeck import HubDeck
from .decklink.hubdeck_action import HubDeckAction
from .decklink.hubdeck_keys import HubDeckService
from .decklink.sc_deck import ScDeck

# While HubDeck can't be reached and keys show no picture of it, how often to ask whether it answers.
WATCH_S = 15.0


class DeckLink(PluginBase):
    def __init__(self):
        super().__init__()
        self._settings_lock = threading.RLock()
        self._debug_on = os.environ.get("DECKLINK_DEBUG") == "1"
        self._debug_checked = 0.0
        self._watching = threading.Event()
        # the HubDeck actions there are now, to draw again when HubDeck comes back
        self.actions = weakref.WeakSet()
        self.version = str(self.get_manifest().get("version") or "?")

        self.hubdeck = HubDeck(folder=str(self.get_settings().get("hubdeck-folder") or ""), log=self.log)
        self.hubdeck.on_back = self._hubdeck_back
        self.service = HubDeckService(self.hubdeck, self.log, self.debug)

        self.add_action_holder(ActionHolder(
            plugin_base=self,
            action_core=HubDeckAction,
            action_id_suffix="HubDeckAction",
            action_name="HubDeck action",
            icon=Gtk.Image.new_from_file(self.get_asset_path("action.png")),
            action_support={
                Input.Key: ActionInputSupport.SUPPORTED,
                Input.Dial: ActionInputSupport.SUPPORTED,
                Input.Touchscreen: ActionInputSupport.UNSUPPORTED,
            },
            description="Runs a HubDeck control or any HubDeck action and shows HubDeck's picture of it. Needs HubDeck running on this computer.",
            settings_schema={
                "profile": {"type": "string", "description": "HubDeck profile of the control to run (with control)"},
                "control": {"type": "string", "description": "HubDeck control to run, e.g. keys.3"},
                "action": {"type": "string", "description": "HubDeck action to run (without control)"},
                "params": {"type": "object", "description": "settings of that HubDeck action"},
            },
        ))
        self.register()
        if not self.registered:
            # StreamController disabled the plugin (its version is not one this plugin is made for): nothing more
            self.log(f"Deck Link {self.version} is not made for StreamController {gl.app_version}; StreamController disabled it.")
            return

        self.flatpak = flatpak_info()
        if self.flatpak and self.flatpak.get("network") is False:
            self.log(f"StreamController's Flatpak may not use the network, which Deck Link needs to reach HubDeck on 127.0.0.1. Allow it with: {NETWORK_COMMAND} — then restart StreamController.")
        daemon_only = bool(getattr(gl.argparser.parse_args(), "daemon_only", False))
        self.deck = ScDeck(self, self.log, self.debug)
        self.side = DeckSide(
            self.deck,
            self.hubdeck,
            self.version,
            self.log,
            self.debug,
            store=(self._load_made, self._save_made),
            status_file=os.path.join(self.PATH, "status.json"),
            extra_status=lambda: {"data": gl.DATA_PATH, "daemonOnly": daemon_only, "flatpak": {"network": self.flatpak.get("network")} if self.flatpak else None},
        )
        self.deck.side = self.side
        # StreamController quits: the link closes and the status file goes (src/app.py `on_quit`)
        gl.signal_manager.connect_signal(AppQuit, self._quit)
        threading.Thread(target=self._start_when_ready, name="DeckLinkStart", daemon=True).start()
        threading.Thread(target=self._watch, name="DeckLinkWatch", daemon=True).start()
        self.log(f"Deck Link {self.version} loaded (StreamController {gl.app_version}).")

    # ---------- log ----------

    def log(self, line):
        log.info(f"Deck Link: {line}")

    def debug(self, line):
        """More in the log while a file named debug.txt is in this plugin's folder (or with DECKLINK_DEBUG=1)."""
        if os.environ.get("DECKLINK_DEBUG") != "1" and time.time() - self._debug_checked > 3:
            self._debug_checked = time.time()
            self._debug_on = os.path.exists(os.path.join(self.PATH, "debug.txt"))
        if self._debug_on:
            log.info(f"Deck Link: debug: {line}")

    # ---------- what is kept between starts ----------

    def _load_made(self):
        with self._settings_lock:
            made = self.get_settings().get("made")
        return made if isinstance(made, dict) else {}

    def _save_made(self, made):
        with self._settings_lock:
            settings = self.get_settings()
            settings["made"] = made
            self.set_settings(settings)

    def set_settings(self, settings):
        with self._settings_lock:
            super().set_settings(settings)

    # ---------- starting ----------

    def _start_when_ready(self):
        # StreamController sets gl.deck_manager once its own decks are loaded; GLib runs the start
        # once its main loop runs (DeckManager.add_newly_connected_deck: GTK work goes to idle_add)
        while getattr(gl, "deck_manager", None) is None:
            time.sleep(0.5)

        def start():
            try:
                self.side.start()
            except Exception as e:  # noqa: BLE001
                self.log(f"could not start the link to HubDeck: {e!r}")
            return False

        GLib.idle_add(start)

    # ---------- HubDeck going and coming back ----------

    def watch_for_hubdeck(self):
        """A key could not show HubDeck's picture: ask now and then whether HubDeck answers again."""
        self._watching.set()

    def _watch(self):
        while True:
            self._watching.wait()
            time.sleep(WATCH_S)
            if not len(self.actions):
                self._watching.clear()
                continue
            try:
                self.hubdeck.state()
                # it answers: `_hubdeck_back` drew the keys if it had been away
                self._watching.clear()
            except Exception:  # noqa: BLE001 - logged once by the HubDeck client
                pass

    def _hubdeck_back(self):
        self.service.forget()
        self.redraw_all()

    def redraw_all(self):
        for action in list(self.actions):
            try:
                action.draw()
            except Exception as e:  # noqa: BLE001
                self.debug(f"drawing a key again: {e!r}")

    def folder_changed(self, folder):
        """HubDeck's data folder was set in the settings of a HubDeck action."""
        self.hubdeck.set_folder(folder)
        self.service.forget()
        self.side.soon()
        self.log(f"HubDeck's data folder set to {folder}." if folder else "HubDeck's data folder: the usual place.")
        self.redraw_all()

    def _quit(self, *args, **kwargs):
        try:
            self.side.stop()
        except Exception as e:  # noqa: BLE001
            self.log(f"stopping: {e!r}")

    def on_uninstall(self):
        self._quit()
        super().on_uninstall()
