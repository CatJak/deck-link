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

from .decklink.deck_side import STATUS_EVERY_S, DeckSide, app_at_least, disabled_status, write_json
from .decklink.flatpak import NETWORK_COMMAND, flatpak_info
from .decklink.hubdeck import HubDeck
from .decklink.hubdeck_action import HubDeckAction
from .decklink.hubdeck_keys import HubDeckService
from .decklink.sc_deck import ScDeck
from .decklink import threads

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
        # an empty file named threads.txt in this plugin's folder asks what every thread is doing
        # (decklink/threads.py), after watching for a few seconds how far key presses get: for keys
        # that stop answering without a line in the log
        threads.watch(self.PATH, self._deck_controllers, note=f"Deck Link {self.version}, StreamController {gl.app_version}", log=self.log, skip=self._is_own_deck)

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
        self.flatpak = flatpak_info()
        needs = str(self.get_manifest().get("minimum-app-version") or "")
        if not self.registered:
            # StreamController turned the plugin off (PluginBase.py `register`): only the status file says
            # why, so that HubDeck's settings page can tell; nothing else of the plugin runs
            turned_off = PluginBase.disabled_plugins.get(self.plugin_id)
            reason = (turned_off or {}).get("reason") or ("app-out-of-date" if turned_off else "not-registered")
            if reason == "not-registered":
                self.log(f"StreamController did not take Deck Link {self.version} (its log says why, just above).")
            elif reason == "plugin-out-of-date":
                self.log(f"StreamController {gl.app_version} turned Deck Link {self.version} off: it is made for StreamController {needs} up to the next major version. Look for a newer Deck Link.")
            else:
                self.log(f"StreamController {gl.app_version} turned Deck Link {self.version} off: Deck Link needs StreamController {needs} or later. Update StreamController, then quit it and start it again.")
            self._disabled_heartbeat(reason, needs)
            return
        if not app_at_least(gl.app_version, needs):
            # StreamController leaves "-beta.N" out of its check (PluginBase.py `_get_parsed_base_version`), so an older beta loads the plugin
            self.log(f"StreamController {gl.app_version} is older than {needs}, the version Deck Link was made and checked for. If something does not work, update StreamController.")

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

    def _deck_controllers(self):
        return list(getattr(getattr(gl, "deck_manager", None), "deck_controller", None) or [])

    def _is_own_deck(self, controller):
        # Deck Link's own deck has no reading thread: HubDeck's presses come to it through the link
        return controller is getattr(getattr(self, "deck", None), "controller", None)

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
        # from this thread and not from StreamController's: the thread that draws takes from the one
        # that starts it whether StreamController waits for it when it quits (src/app.py `on_quit`)
        self.service.try_drawing()

        def start():
            try:
                self.side.start()
            except Exception as e:  # noqa: BLE001
                self.log(f"could not start the link to HubDeck: {e!r}")
            return False

        GLib.idle_add(start)

    # ---------- turned off by StreamController ----------

    def _disabled_heartbeat(self, reason, needs):
        """While StreamController runs with the plugin turned off, the status file says so (and goes when it quits)."""
        path = os.path.join(self.PATH, "status.json")
        stop = threading.Event()

        def beat():
            while not stop.is_set():
                try:
                    write_json(path, disabled_status(self.version, gl.app_version, reason, needs, {"network": self.flatpak.get("network")} if self.flatpak else None))
                except OSError:
                    pass
                stop.wait(STATUS_EVERY_S)

        def quit_(*args, **kwargs):
            stop.set()
            try:
                os.remove(path)
            except OSError:
                pass

        gl.signal_manager.connect_signal(AppQuit, quit_)
        threading.Thread(target=beat, name="DeckLinkDisabled", daemon=True).start()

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
                if action.on_connected_deck():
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
