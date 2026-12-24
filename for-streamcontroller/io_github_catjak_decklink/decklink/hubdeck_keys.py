# What a StreamController key or dial set to "HubDeck action" does, without StreamController: what
# its settings pick, running it at a press, release and turn, HubDeck's picture of it, and the lists
# for its settings. The same rules as lib/action.mjs of the OpenDeck plugin; hubdeck_action.py
# connects it to StreamController's events and drawing.

import json
import queue
import threading
import time

from .deck_side import is_deck_link_action
from .hubdeck import UNREACHABLE, HubDeckError
from .hubdeck_fields import params_for_log, pick_lists
from .hubdeck_lists import action_groups, binding_groups, choices, look_of, pick_of, run_body
from .key_picture import Kept, KeyPictures

# How long the lists for the settings are reused (StreamController builds the settings anew each time a key is picked in its window).
LISTS_FOR_S = 5.0
CATALOG_FOR_S = 60.0
# How long a profile read to check a press on Deck Link's own deck is reused.
PROFILE_FOR_S = 3.0
# How long HubDeck's pictures in the lists are kept.
PICTURES_FOR_S = 60.0
# How long HubDeck's lists of programs, games and playlists are reused.
PICK_LISTS_FOR_S = 60.0
# While a push is out, how often it is asked whether the key is still down.
HELD_CHECK_S = 0.5
# How long a key's thread waits for more to do before it ends; the next press starts another one.
IDLE_S = 5.0


def describe(pick):
    if not pick:
        return "nothing"
    return f"{pick['control']} of profile {pick['profile']}" if pick["type"] == "binding" else f"action {pick['action']}"


class HubDeckService:
    """What all HubDeck actions share: the HubDeck client, its catalog and lists, and pictures."""

    def __init__(self, hubdeck, log, debug=None):
        self.hd = hubdeck
        self._log = log
        self._debug = debug or (lambda line: None)
        self._lock = threading.Lock()
        self._catalog = None
        self._catalog_at = 0.0
        self._lists = None
        self._lists_at = 0.0
        self._lists_loading = threading.Lock()
        self._profiles = {}
        self._pictures = {}
        self._key_pictures = KeyPictures(log, self._debug)
        # what keys showed last, by their pick; empty when HubDeck had no picture of it
        self._last_pictures = Kept()
        # HubDeck's programs and games, as it gave them: `(apps, games)`
        self._pick_lists = None
        self._pick_lists_at = 0.0
        self._pick_lists_loading = threading.Lock()
        # Spotify's playlists, once settings showed a field for them
        self._playlists = None
        self._playlists_at = 0.0
        self._playlists_loading = threading.Lock()
        # why HubDeck takes no run at all ("run-off", "no-run"), said once until a run goes through again
        self._no_runs = None

    def runs_stand(self, kind, message=""):
        """
        HubDeck takes no run at all: `run` is switched off in its settings, or it is a build without
        it. Said once for all keys, not at every press, and once more when runs go through again.
        """
        with self._lock:
            was = self._no_runs
            if was == kind:
                return
            self._no_runs = kind
        if kind:
            self._log(f"HubDeck takes no presses: {message}")
        elif was == "run-off":
            self._log("HubDeck's `run` is switched on: presses go through again.")
        else:
            self._log("HubDeck takes presses again.")

    def refused(self):
        """What the last press learned, without asking HubDeck: "off", "none", or None while runs go through."""
        with self._lock:
            return {"run-off": "off", "no-run": "none"}.get(self._no_runs)

    def run_state(self):
        """"on", "off" or "none" (hubdeck.py `run_state`); the lists kept for a moment learn it too."""
        state = self.hd.run_state()
        if state == "on":
            self.runs_stand(None)
        with self._lock:
            if self._lists is not None:
                self._lists = {**self._lists, "run": state, "hasRun": state != "none"}
        return state

    def pick_lists(self, fresh=False):
        """
        HubDeck's programs and games for the fields that pick from them; each list that cannot be
        read is left empty (its field is typed then). Asked after the lists, so that a slow one
        never holds the settings up. Returns `more()`.
        """
        with self._pick_lists_loading:
            with self._lock:
                kept = not fresh and self._pick_lists is not None and time.time() - self._pick_lists_at < PICK_LISTS_FOR_S
            if not kept:
                lists = (self._read(self.hd.apps), self._read(self.hd.games))
                with self._lock:
                    self._pick_lists = lists
                    self._pick_lists_at = time.time()
        return self.more()

    def playlists(self):
        """
        Spotify's playlists, for a field that settings show, and only then: HubDeck asks Spotify each
        time and waits up to 6 s for it (HubDeck: api.rs, `/api/spotify/playlists`), and its local
        API answers nothing else meanwhile, a press neither (plugins.rs, `serve_http`). One that
        could not be read is not asked for again at once either. Returns `more()`.
        """
        with self._playlists_loading:
            with self._lock:
                kept = time.time() - self._playlists_at < PICK_LISTS_FOR_S
            if not kept:
                playlists = self._read(self.hd.playlists)
                with self._lock:
                    self._playlists = playlists
                    self._playlists_at = time.time()
        return self.more()

    @staticmethod
    def _read(call):
        try:
            return call()
        except Exception:  # noqa: BLE001 - a list that cannot be read is an empty list
            return None

    def more(self):
        """What fields pick from beside the lists, as far as it was asked for (hubdeck_fields.py `pick_lists`)."""
        with self._lock:
            apps, games = self._pick_lists or (None, None)
            return pick_lists(apps, games, self._playlists)

    def catalog(self):
        with self._lock:
            if self._catalog is not None and time.time() - self._catalog_at < CATALOG_FOR_S:
                return self._catalog
        catalog = self.hd.catalog()
        with self._lock:
            self._catalog = catalog
            self._catalog_at = time.time()
        return catalog

    def forget(self):
        """HubDeck's folder setting changed, or Refresh: read everything again."""
        with self._lock:
            self._catalog = None
            self._lists = None
            self._pictures = {}
            self._pick_lists = None
            self._playlists = None
            self._playlists_at = 0.0

    def lists(self, fresh=False):
        """
        HubDeck's lists for the settings: `{ok, folder, run, hasRun, bindings, actions, choices}` or
        `{ok: False, problem, message, looked}`. `run` is "on", "off" (switched off in HubDeck's
        settings) or "none" (a HubDeck without `run`).
        """
        with self._lists_loading:
            with self._lock:
                if not fresh and self._lists is not None and time.time() - self._lists_at < LISTS_FOR_S:
                    return self._lists
            try:
                catalog = self.hd.catalog()
                index = self.hd.profiles()
                profiles = {}
                for p in (index or {}).get("profiles") or []:
                    if p.get("draft"):
                        continue
                    try:
                        profiles[p.get("id")] = self.hd.profile(p.get("id"))
                    except HubDeckError:
                        continue
                run = self.hd.run_state()
                if run == "on":
                    self.runs_stand(None)
                lists = {
                    "ok": True,
                    "folder": self.hd.folder(),
                    "run": run,
                    "hasRun": run != "none",
                    "bindings": binding_groups(index, profiles, catalog),
                    "actions": action_groups(catalog),
                    "choices": choices(index, profiles, catalog),
                }
                with self._lock:
                    self._catalog = catalog
                    self._catalog_at = time.time()
            except HubDeckError as e:
                return {"ok": False, "problem": e.kind, "message": str(e), "looked": self.hd.candidates()}
            except Exception as e:  # noqa: BLE001
                self._log(f"lists for the settings: {e!r}")
                return {"ok": False, "problem": "error", "message": str(e) or repr(e), "looked": self.hd.candidates()}
            with self._lock:
                self._lists = lists
                self._lists_at = time.time()
            return lists

    def profile_now(self, profile_id):
        with self._lock:
            had = self._profiles.get(profile_id)
            if had and time.time() - had[0] < PROFILE_FOR_S:
                return had[1]
        profile = self.hd.profile(profile_id)
        with self._lock:
            self._profiles[profile_id] = (time.time(), profile)
        return profile

    def try_drawing(self):
        """Say in the log when keys cannot be drawn sharp here. Returns at once."""
        self._key_pictures.try_drawing()

    def key_png(self, pick):
        """What a key shows for a pick: HubDeck's picture drawn sharp, as a PNG's bytes."""
        png = b""
        try:
            png = self._key_pictures.png_of(self.preview(pick))
        finally:
            self._last_pictures.put(json.dumps(pick, sort_keys=True), png)
        return png

    def last_key_png(self, pick):
        """What `key_png` gave last for a pick, without asking HubDeck: empty when it had no picture, None when it was not asked yet."""
        return self._last_pictures.get(json.dumps(pick, sort_keys=True))

    def png(self, pick):
        """HubDeck's own small picture of a pick (72 x 72 for a key), as base64 PNG: for the settings."""
        return self.preview(pick)["png"]

    def preview(self, pick):
        """HubDeck's picture of a pick: `{screen, svg, png}`."""
        if pick["type"] == "binding":
            try:
                return self.hd.preview({"profile": pick["profile"], "control": pick["control"]})
            except HubDeckError as e:
                # knobs, faders and rollers have no screen: their binding's own look, drawn as a key
                if e.kind != "refused" or e.status != 400:
                    raise
                profile = self.hd.profile(pick["profile"])
                binding = ((profile or {}).get("controls") or {}).get(pick["control"])
                definition = next((a for a in self.catalog().get("actions") or [] if a.get("id") == (binding or {}).get("action")), None)
                return self.hd.preview({"look": look_of(definition, binding)})
        definition = next((a for a in self.catalog().get("actions") or [] if a.get("id") == pick["action"]), None)
        if not definition:
            raise HubDeckError("refused", f"HubDeck has no action {pick['action']}")
        return self.hd.preview({"look": look_of(definition, None)})

    def picture_of_item(self, kind, item):
        """A picture for a row of the lists (base64 PNG, or None), kept for a while."""
        key = (kind, item.get("profile"), item.get("control"), item.get("action"))
        with self._lock:
            had = self._pictures.get(key)
            if had and time.time() - had[0] < PICTURES_FOR_S:
                return had[1]
        try:
            if kind == "binding":
                png = self.png({"type": "binding", "profile": item["profile"], "control": item["control"]})
            else:
                png = self.hd.preview({"look": look_of({"icon": item.get("icon"), "name": item.get("name")}, None)})["png"]
        except Exception:  # noqa: BLE001 - a row without a picture is still a row
            png = None
        with self._lock:
            self._pictures[key] = (time.time(), png)
        return png


class KeyRuns:
    """
    The runs of one key or dial: a push (`down`) and a release (`up`) as two runs, as the OpenDeck
    plugin does: an action that hears the release (push to talk) gets both, any other one does its
    work at the push and HubDeck ignores the release (HubDeck: run.rs, `check`). Runs of one key go
    out one after the other, on a thread of their own, so the release never overtakes its push and
    StreamController's thread is never kept waiting. A release follows only a push HubDeck took or
    may have taken, with the push's pick. The thread is there only while there is something to do:
    StreamController tells no action that its deck was unplugged (DeckManager.remove_controller),
    and a thread that waits for ever would keep the action, its page and its deck with it.

    StreamController does not tell every release: not after it changed pages, locked the deck or
    showed its screensaver while the key was held, and on a key with several actions, whose events
    run on threads of their own, a quick release comes before the push. So `held()` is asked right
    after a push and while one is out, and when the key is up, it is let go of here.

    `name`: the key in log lines; `settings()`: its settings now; `alert()`: show that a press went
    nowhere; `own_deck()`: whether the key is on Deck Link's own deck in StreamController; `ran()`:
    after HubDeck took a push or a turn (its picture may have changed); `held()`: whether the key is
    down now.
    """

    def __init__(self, service, name, settings, alert, own_deck=lambda: False, log=None, debug=None, ran=None, held=lambda: True):
        self.service = service
        self.name = name
        self._settings = settings
        self._alert = alert
        self._own_deck = own_deck
        self._ran = ran or (lambda: None)
        self._held = held
        self._log = log or (lambda line: None)
        self._debug = debug or (lambda line: None)
        # the push that is out; whoever takes it sends its release, once
        self._down = None
        # also held while the thread is started and while it ends
        self._down_lock = threading.RLock()
        self._queue = queue.Queue()
        self._said = set()
        self._thread = None

    def _put(self, job):
        with self._down_lock:
            self._queue.put(job)
            if self._thread is None:
                self._thread = threading.Thread(target=self._work, name="DeckLinkRuns", daemon=True)
                self._thread.start()

    def _work(self):
        while True:
            try:
                job = self._queue.get(timeout=HELD_CHECK_S if self._down else IDLE_S)
            except queue.Empty:
                with self._down_lock:
                    if not self._down and self._queue.empty():
                        self._thread = None
                        return
                job = self._up_if_let_go
            try:
                job()
            except Exception as e:  # noqa: BLE001
                self._log(f"{self.name}: {e!r}")

    def stop(self):
        """The key is gone: what it holds is let go of."""
        self.up()

    def _up_if_let_go(self):
        if self._down and not self._held():
            self._debug(f"{self.name}: it is up, or the deck no longer tells; letting go")
            self.up()

    def wait(self, timeout=5.0):
        """For tests: until what was queued so far is done."""
        done = threading.Event()
        self._put(done.set)
        return done.wait(timeout)

    def _once(self, key, line):
        if key in self._said:
            return
        self._said.add(key)
        self._log(line)

    def down(self):
        self.up()  # a push whose release never came
        pick = pick_of(self._settings())
        if not pick:
            self._alert()
            self._once("nothing", f"{self.name}: nothing picked yet; pick what it runs in its settings.")
            return
        state = {"pick": pick, "taken": False}

        def job():
            if self._echoes(pick):
                return
            state["taken"] = self._run(pick, "down")

        with self._down_lock:
            self._down = state
            self._put(job)
        self._up_if_let_go()

    def up(self):
        with self._down_lock:
            state, self._down = self._down, None
        if not state:
            return

        def job():
            if state["taken"]:
                self._run(state["pick"], "up")

        self._put(job)

    def turn(self, ticks):
        settings = self._settings()
        pick = pick_of(settings)
        ticks = max(-127, min(127, int(ticks)))
        if not pick or not ticks:
            return
        inputs = settings.get("inputs")
        if isinstance(inputs, list) and "turn" not in inputs:
            self._debug(f"{self.name}: turned, but {describe(pick)} does not turn")
            return

        def job():
            if not self._echoes(pick):
                self._run(pick, "turn", ticks)

        self._put(job)

    def _echoes(self, pick):
        """
        On Deck Link's own deck, a key may not run HubDeck's Deck Link action: that presses this deck
        again, and a key set to press itself would go round for ever. Such a press is not run: the
        key shows the alert, and it is logged once per pick.
        """
        if not self._own_deck():
            return False
        action = pick.get("action")
        if pick["type"] == "binding":
            try:
                action = (((self.service.profile_now(pick["profile"]) or {}).get("controls") or {}).get(pick["control"]) or {}).get("action")
            except Exception:  # noqa: BLE001 - HubDeck can't tell: the press goes on
                return False
        if not is_deck_link_action(action):
            return False
        self._alert()
        self._once(f"echo {describe(pick)}", f"{self.name}: {describe(pick)} is HubDeck's Deck Link action, which would press this deck again; not run.")
        return True

    def _run(self, pick, kind, value=None):
        """
        One run; True when HubDeck took it, or may have: it runs a request that waited too long all
        the same, once its turn comes (HubDeck: plugins.rs `serve_http`, one request after the
        other). A failure shows the alert and is logged once (until a run goes through).
        """
        body = run_body(pick, kind, value)
        # never an action's settings themselves in the log: one of them may name a token
        what = f"{body['control']} of profile {body['profile']}" if pick["type"] == "binding" else f"action {body['action']} ({params_for_log(body.get('params'))})"
        self._debug(f"run {what} {kind}{f' {value}' if kind == 'turn' else ''}")
        try:
            self.service.hd.run(body)
            self.service.runs_stand(None)
            self._said = {s for s in self._said if not s.startswith("failed ")}
            if kind != "up":
                self._ran()
            return True
        except HubDeckError as e:
            self._alert()
            if e.kind in ("run-off", "no-run"):
                self.service.runs_stand(e.kind, str(e))
                return False
            # HubDeck down is logged once by the HubDeck client, not at every press
            if e.kind not in UNREACHABLE:
                self._once(f"failed {describe(pick)} {e}", f"{self.name}: {describe(pick)} ({kind}) failed: {e}")
            return e.kind == "timeout"
