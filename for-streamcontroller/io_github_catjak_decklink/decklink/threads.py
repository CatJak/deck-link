# What every thread of StreamController is doing right now, written to a file when asked: for the
# case that keys stop answering and nothing is logged. A thread that waits for ever writes no line
# anywhere; only its place in the code, read while it waits, tells where.
#
# Asked for with an empty file named threads.txt in the plugin's folder: within a few seconds the
# listing is in threads-listing.txt next to it, and threads.txt is taken away, so it can be asked
# again. Nothing here talks to a deck: it reads what Python and StreamController already hold in
# memory. Only the standard library.
#
# Before the listing is written, a press watch runs for WATCH_S seconds: the fields a key press goes
# through are looked at again and again, so that presses made meanwhile show how far they get.
# A press goes
#   1. from the deck into the deck library, which keeps every key's state (`last_key_states`,
#      StreamDeck.py: set by its reading thread just before it calls StreamController),
#   2. into StreamController's key (`ControllerKey.press_state`, and `down_start_time` on a key
#      down: DeckController.py `ControllerKey.event_callback`, after the `allow_interaction` and
#      screensaver checks),
#   3. into the page's actions, which a thread named `own_actions_event_callback` runs.
# Nothing is wrapped, replaced, locked or written: a look reads fields from this plugin's thread
# only, so the watch cannot change what it watches. The price is that a state shorter than the
# time between two looks can be missed; the listing says so, and asks for keys held about a second.
# Never written: an action's settings or a key's labels (Write Text's settings hold what the owner
# types); actions are named by class and id only.

import collections
import os
import re
import sys
import threading
import time
import traceback

ASK = "threads.txt"
LISTING = "threads-listing.txt"
EVERY_S = 2.0
# how long the press watch runs, and how often it looks: a key held for about a second is seen
# many times over, and a look costs next to nothing (field reads only)
WATCH_S = 8.0
LOOK_EVERY_S = 0.01
# changes written per deck: enough for a few dozen presses, and the file stays readable
TIMELINE_MAX = 300
# DeckController.py `own_actions_event_callback_threaded`: one such thread per event of a key
ACTION_THREAD = "own_actions_event_callback"

_UNREAD = object()


def _field(of, name):
    """One field for the listing; a missing one or one that cannot be read is said, never raised."""
    try:
        value = of
        for part in name.split("."):
            value = getattr(value, part)
        if isinstance(value, threading.Thread):
            return f"{value.name} ({'alive' if value.is_alive() else 'ended'})"
        return repr(value)
    except Exception as e:  # noqa: BLE001
        return f"? ({type(e).__name__})"


def _text(read):
    """Like _field, for a piece that takes more than following attributes."""
    try:
        return read()
    except Exception as e:  # noqa: BLE001
        return f"? ({type(e).__name__})"


def _raw(controller):
    try:
        deck = getattr(controller, "deck", None)
        return getattr(deck, "deck", deck)  # StreamController wraps a deck in a RotatedDeck
    except Exception:  # noqa: BLE001
        return None


def _skipped(controller, skip):
    try:
        return bool(skip and skip(controller))
    except Exception:  # noqa: BLE001
        return False


def _keys_of(controller):
    """StreamController's key inputs of a deck (DeckController.inputs is by input type: Input.Key, Input.Dial, ...)."""
    for kind, inputs in list(controller.inputs.items()):
        if getattr(kind, "input_type", None) == "keys":
            return list(inputs)
    return []


def _name_of(function):
    return getattr(function, "__qualname__", None) or type(function).__name__


def _held(lock):
    """
    Whether a lock is held right now, and by which thread if it says: read from its repr, which
    neither takes nor waits for it (`<locked _thread.RLock object owner=… count=…>`).
    """
    text = repr(lock)
    owner = re.search(r"owner=(\d+)", text)
    return text.startswith("<locked"), int(owner.group(1)) if owner else None


def _same(thing, expected, what):
    """`thing` is `expected`, None, or another object of its kind: said in a word or two."""
    if thing is expected:
        return f"this {what}"
    if thing is None:
        return "None"
    return f"ANOTHER {type(thing).__name__}"


# ---------- what StreamController holds about each deck ----------

def _callback_text(raw, controller):
    """The library's key callback, and what it hands the press to (the callback's closure, read only)."""
    callback = raw.key_callback
    if callback is None:
        return "none: the library drops every key change"
    text = _name_of(callback)
    try:
        cells = dict(zip(callback.__code__.co_freevars, (cell.cell_contents for cell in callback.__closure__ or ())))
    except Exception:  # noqa: BLE001
        cells = {}
    inner = cells.get("callback")
    if inner is not None:
        text += f" → {_name_of(inner)}"
        owner = getattr(inner, "__self__", None)
        if owner is controller:
            text += " of this deck"
        elif owner is not None:
            text += f" of ANOTHER {type(owner).__name__}, not this deck's"
    return text


def _transport_text(raw):
    # only fields: is_open() and connected() would take the transport's lock or ask USB
    device = raw.device
    parts = [type(device).__name__]
    info = getattr(device, "device_info", None)
    if isinstance(info, dict) and "path" in info:
        path = info["path"]
        parts.append(f"path {path.decode(errors='replace') if isinstance(path, bytes) else path!r}")
    parts.append(f"handle (field): {_text(lambda: 'set' if device.device_handle is not None else 'none (closed)')}")
    return ", ".join(parts)


def _cached_page_text(controller, page):
    """
    Whether the page the deck shows is the Page object StreamController's page cache holds for it
    (PageManagerBackend.pages[controller][path]): the window and Change Page fetch pages from there.
    """
    gl = sys.modules.get("globals")
    pages = getattr(getattr(gl, "page_manager", None), "pages", None)
    if not isinstance(pages, dict):
        return "? (no page cache found)"
    held = (pages.get(controller) or {}).get(page.json_path) or {}
    cached = held.get("page") if isinstance(held, dict) else None
    if cached is None:
        return "not in the page cache for this deck"
    return "the page cache's object" if cached is page else "ANOTHER object than the page cache holds for this deck"


def _action_text(action, controller, page, key):
    """
    What decides whether a press reaches an action and it can answer, read from the action object:
    never its settings. An action whose page is None was taken off its page (Page.clear_action_objects).
    """
    if type(action).__name__ in ("ActionOutdated", "NoActionHolderFound"):
        return f"{type(action).__name__} {getattr(action, 'action_id', '?')} — skipped at a press (its plugin is outdated or missing)"
    parts = [f"{type(action).__name__} {getattr(action, 'action_id', '?')}", f"ready (on_ready_called): {_field(action, 'on_ready_called')}"]
    parts.append(_text(lambda: f"its page: {_same(action.page, page, 'page')}, its deck: {_same(action.deck_controller, controller, 'deck')}"))
    parts.append(_text(lambda: f"its key: {action.input_ident.json_identifier}{'' if action.input_ident.json_identifier == key.identifier.json_identifier else ' (NOT this key)'}, state {action.state}"))

    def assigners():
        # EventManager.get_event_map builds a new dict from the action's assigners: no side effects
        down = next((a for event, a in action.event_manager.get_event_map().items() if str(event) == "Key Down"), None)
        return f"event assigners: {len(action.event_manager.get_all_event_assigners())}, Key Down runs: {down.id if down is not None else 'nothing'}"
    parts.append(_text(assigners))

    def backend():
        # ActionCore._raw_event_callback queues a press while a backend is still connecting
        plugin = action.plugin_base
        queued = len(action._pending_action_events) + len(getattr(plugin, "_pending_action_events", None) or [])
        return f"waiting for a backend: action {_field(action, 'backend_launch_pending')}, plugin {_field(plugin, 'backend_launch_pending')}; presses queued for one: {queued}"
    parts.append(_text(backend))
    plugin = getattr(action, "plugin_base", None)
    if hasattr(plugin, "ui"):
        # OSPlugin's keyboard (uinput): Write Text and Hotkey show an error and type nothing without it
        parts.append(f"plugin's keyboard (ui): {'set' if plugin.ui is not None else 'None'}")
    return " — ".join(parts)


def _would_run_lines(controller):
    """
    What a press of each key would run now: the actions of the page that key takes them from.
    The same as ControllerInputState.get_own_actions, without its get_alive(), which asks the
    deck's transport (`is_open()` takes its lock). get_page_for_input and get_all_actions_for_input
    only read fields (StreamController 1.5.0-beta.16).
    """
    lines = []
    try:
        keys = _keys_of(controller)
    except Exception as e:  # noqa: BLE001
        return [f"    ? ({type(e).__name__})"]
    for key in keys:
        try:
            identifier = key.identifier
            page = controller.get_page_for_input(identifier)
            actions = page.get_all_actions_for_input(identifier, key.state) if page is not None and page.action_objects is not None else []
        except Exception as e:  # noqa: BLE001
            lines.append(f"    {_field(key, 'identifier.json_identifier')}: ? ({type(e).__name__})")
            continue
        if not actions:
            continue
        lines.append(f"    {identifier.json_identifier} (key {_field(key, 'index')}, state {_field(key, 'state')}), from the page {_text(lambda: repr(page.get_name()))}:")
        for action in actions:
            lines.append(f"      {_text(lambda: _action_text(action, controller, page, key))}")
    return lines or ["    no key has an action now: a press runs nothing"]


def deck_lines(controllers, watch=None, skip=None):
    """
    What StreamController holds about each deck, by reading fields only (a serial number or
    `connected()` would be a USB request): whether presses are let through
    (DeckController.event_callback: `allow_interaction`; ControllerKey.event_callback: the
    screensaver), and whether the deck's reading thread still runs (StreamDeck.py, `_read`).
    For each deck but `skip`'s (Deck Link's own), more of the same, and what the press watch saw.
    """
    lines = []
    for controller in controllers or []:
        try:
            raw = _raw(controller)
            page = getattr(controller, "active_page", None)
            try:
                page_name = page.get_name() if page is not None else None
            except Exception:  # noqa: BLE001
                page_name = "?"
            lines.append(f"deck {type(controller).__name__} / {type(raw).__name__}, page {page_name!r}:")
            lines.append(f"  presses let through (allow_interaction): {_field(controller, 'allow_interaction')}")
            lines.append(f"  screensaver showing: {_field(controller, 'screen_saver.showing')}")
            lines.append(f"  reading thread: {_field(raw, 'read_thread')}, told to run: {_field(raw, 'run_read_thread')}")
            lines.append(f"  picture thread: {_field(controller, 'media_player')}, paused: {_field(controller, 'media_player.pause')}")
            lines.append(f"  tick thread: {_field(controller, 'tick_thread')}")
            if _skipped(controller, skip):
                lines.append("  not watched: Deck Link's own deck (HubDeck's presses come to it through the link)")
                continue
            lines.append(f"  page file: {_field(page, 'json_path')}; {_text(lambda: _cached_page_text(controller, page))}; sticky page: {_text(lambda: repr(controller.sticky_page.get_name()) if controller.sticky_page is not None else 'none')}")
            lines.append(f"  inputs: {_text(lambda: ', '.join(str(getattr(kind, 'input_type', kind)) + ' ' + str(len(inputs)) for kind, inputs in list(controller.inputs.items())))}")
            lines.append(f"  library: key callback {_text(lambda: _callback_text(raw, controller))}; looks for key changes {_field(raw, 'read_poll_hz')} times a second when idle; reconnects in a row: {_field(raw, 'n_reconnects_in_row')}; rotation {_field(controller, 'deck.rotation')}")
            lines.append(f"  transport: {_text(lambda: _transport_text(raw))}")
            if watch is not None:
                lines.extend(watch.lines_for(controller))
            lines.append("  what a press of each key would run now (read from memory, nothing is called):")
            lines.extend(_would_run_lines(controller))
        except Exception as e:  # noqa: BLE001
            lines.append(f"deck {type(controller).__name__}: could not be read ({e!r})")
    return lines


# ---------- the press watch ----------

class _DeckWatch:
    """The looks at one deck during the press watch, and what changed from one to the next."""

    def __init__(self, controller, start):
        self.controller = controller
        self.raw = _raw(controller)
        self.start = start
        self.looks = 0
        self.timeline = []
        self.not_written = 0
        self.errors = {}
        self.last = {}
        self.library = collections.defaultdict(lambda: [0, 0])  # key number: [downs, ups]
        self.keys = collections.defaultdict(lambda: [0, 0, 0])  # "0x0": [downs, ups, key downs handled]
        self.runs = collections.Counter()  # (key, event) of the action threads seen
        self.transport_held = 0
        self.deck_lock_held = 0
        self.deck_lock_by = collections.Counter()

    def _say(self, now, text):
        if len(self.timeline) < TIMELINE_MAX:
            self.timeline.append((now - self.start, text))
        else:
            self.not_written += 1

    def _read(self, what, read):
        try:
            return read()
        except Exception as e:  # noqa: BLE001
            self.errors.setdefault(what, type(e).__name__)
            return _UNREAD

    def look(self, now, names):
        self.looks += 1
        controller, raw = self.controller, self.raw
        seen = {
            "library": self._read("1 library: last_key_states", lambda: list(raw.last_key_states)),
            "keys": self._read("2 StreamController: press_state, down_start_time", lambda: {k.identifier.json_identifier: (k.press_state, k.down_start_time) for k in _keys_of(controller)}),
            "page": self._read("page", lambda: controller.active_page),
            "let through": self._read("allow_interaction", lambda: controller.allow_interaction),
            "screensaver": self._read("screensaver", lambda: controller.screen_saver.showing),
            "reader": self._read("reading thread", lambda: (raw.read_thread, raw.run_read_thread)),
        }
        transport = self._read("transport lock", lambda: _held(raw.device.mutex))
        if transport is not _UNREAD and transport[0]:
            self.transport_held += 1
        deck_lock = self._read("deck lock", lambda: _held(raw.update_lock))
        if deck_lock is not _UNREAD and deck_lock[0]:
            self.deck_lock_held += 1
            self.deck_lock_by[names.get(deck_lock[1], "?")] += 1
        if self.last:
            self._compare(now, self.last, seen)
        self.last = seen

    def _compare(self, now, before, after):
        old, new = before["library"], after["library"]
        if old is not _UNREAD and new is not _UNREAD and len(old) == len(new):
            for number, (was, down) in enumerate(zip(old, new)):
                if was != down:
                    self.library[number][0 if down else 1] += 1
                    self._say(now, f"1 library: key {number} {'down' if down else 'up'}")
        old, new = before["keys"], after["keys"]
        if old is not _UNREAD and new is not _UNREAD:
            for name, (down, since) in new.items():
                was, was_since = old.get(name, (down, since))
                if down != was:
                    self.keys[name][0 if down else 1] += 1
                    self._say(now, f"2 StreamController: key {name} {'down' if down else 'up'}")
                if since is not None and since != was_since:
                    self.keys[name][2] += 1
                    self._say(now, f"2 StreamController: key {name} key down handled (down_start_time set; its actions are started next)")
        if after["page"] is not _UNREAD and after["page"] is not before["page"]:
            self._say(now, f"the deck now shows the page {_text(lambda: repr(after['page'].get_name()))}")
        for what, said in (("let through", "presses let through (allow_interaction)"), ("screensaver", "screensaver showing")):
            if after[what] is not _UNREAD and after[what] != before[what]:
                self._say(now, f"{said} is now {after[what]!r}")
        old, new = before["reader"], after["reader"]
        if old is not _UNREAD and new is not _UNREAD and (new[0] is not old[0] or new[1] != old[1]):
            self._say(now, f"the library's reading thread is now {_field(self.raw, 'read_thread')}, told to run: {new[1]!r}")

    def action_thread(self, now, key_input, event):
        name = _text(lambda: key_input.identifier.json_identifier)
        self.runs[(name, event)] += 1
        self._say(now, f"3 actions: a thread {ACTION_THREAD} for key {name}, {event}")

    def lines(self):
        out = [f"  press watch, {self.looks} looks:"]
        library = ", ".join(f"{n} ({d} down, {u} up)" for n, (d, u) in sorted(self.library.items())) or "none"
        now = self.last.get("library")
        now = ", ".join(str(n) for n, down in enumerate(now) if down) if isinstance(now, list) else "?"
        out.append(f"    1 library (last_key_states, the deck's own key numbers from 0): keys seen changing: {library}; down at the end: {now or 'none'}")
        keys = ", ".join(f"{n} ({d} down, {u} up, {h} key downs handled)" for n, (d, u, h) in sorted(self.keys.items())) or "none"
        now = self.last.get("keys")
        now = ", ".join(n for n, (down, _) in sorted(now.items()) if down) if isinstance(now, dict) else "?"
        out.append(f"    2 StreamController (press_state, keys named column x row): keys seen changing: {keys}; down at the end: {now or 'none'}")
        runs = ", ".join(f"{key} {event} ×{count}" for (key, event), count in sorted(self.runs.items())) or "none seen"
        out.append(f"    3 actions: threads {ACTION_THREAD} seen: {runs} (most end within a millisecond: unseen ones are no proof that none ran)")
        by = ", ".join(f"{name} {count}" for name, count in self.deck_lock_by.most_common())
        out.append(f"    transport lock held in {self.transport_held} of {self.looks} looks; deck lock (update_lock) held in {self.deck_lock_held} of {self.looks} looks{f' (by {by})' if by else ''}")
        if self.errors:
            out.append("    could not be read: " + "; ".join(f"{what} ({error})" for what, error in self.errors.items()))
        out.append("    what changed, in seconds from the start of the watch:" if self.timeline else "    nothing changed during the watch")
        out.extend(f"      +{t:6.3f}  {text}" for t, text in self.timeline)
        if self.not_written:
            out.append(f"      … and {self.not_written} more changes, not written")
        return out


class PressWatch:
    """Looks at the decks' fields for `seconds`, every `every` seconds, from the calling thread."""

    def __init__(self, controllers, seconds=WATCH_S, every=LOOK_EVERY_S, skip=None):
        self.seconds = seconds
        self.every = every
        self.controllers = [c for c in controllers if not _skipped(c, skip)]
        self.decks = {}
        self.began = self.ended = None
        self.started = collections.Counter()
        self.gone = collections.Counter()
        self.unknown_runs = 0

    def run(self):
        start = time.monotonic()
        self.began = time.time()
        self.decks = {id(c): _DeckWatch(c, start) for c in self.controllers}
        # the thread objects themselves: a number a finished thread leaves behind is not taken for it
        at_start = set(threading.enumerate())
        seen = set(at_start)
        while True:
            now = time.monotonic()
            alive = threading.enumerate()
            names = {t.ident: t.name for t in alive}
            # the keys first: a key down and the action thread it starts, seen in one look, are
            # written in the order they happen
            for deck in self.decks.values():
                deck.look(now, names)
            for thread in alive:
                if thread in seen:
                    continue
                seen.add(thread)
                self.started[thread.name] += 1
                if thread.name == ACTION_THREAD:
                    self._action_thread(now, thread)
            if now - start >= self.seconds:
                break
            time.sleep(self.every)
        self.ended = time.time()
        alive = set(threading.enumerate())
        for thread in at_start - alive:
            self.gone[thread.name] += 1
        return self

    def _action_thread(self, now, thread):
        # what it runs is in the thread object until its target returns (threading.Thread.run
        # deletes _target and _args then): the key's state object and the event
        try:
            key_input = thread._target.__self__.controller_input
            event = str(thread._args[0])
            deck = self.decks.get(id(key_input.deck_controller))
        except Exception:  # noqa: BLE001
            deck = None
        if deck is None:
            self.unknown_runs += 1
            return
        deck.action_thread(now, key_input, event)

    def lines_for(self, controller):
        deck = self.decks.get(id(controller))
        return deck.lines() if deck is not None else []

    def head(self):
        def clock(t):
            return time.strftime("%H:%M:%S", time.localtime(t))
        return [
            f"Press watch: {self.seconds:g} s, from {clock(self.began)} to {clock(self.ended)}, a look every {self.every:g} s.",
            "Hold each key of the deck that does not answer down for about a second, one key after another, while the watch runs.",
            "How far each press got is written per deck below, in three layers:",
            "  1 the deck library (last_key_states, set by its reading thread when the deck reports a key),",
            "  2 StreamController's key (press_state; down_start_time when a key down is handled),",
            f"  3 the page's actions: after a key down handled at 2, a thread {ACTION_THREAD} runs what \"what a press of each key would run\" lists for that key.",
            "Reading it:",
            "- a key held down that shows at 1 but never at 2 was lost between the library and StreamController;",
            "- a key held down that shows at no layer never came in from the deck;",
            "- a key down handled at 2 calls the actions listed for that key: if Key Down runs something, no backend is waited for and the transport's handle is set (an error there goes to StreamController's log); a key not listed runs nothing;",
            f"- {ACTION_THREAD} threads are seen only if they last longer than a look, and most end within a few milliseconds: not seeing one is no proof that no action ran;",
            f"- a tap shorter than {self.every:g} s, or a down and up the library reads in one go, can fall between two looks and then shows at no layer: that is a missed look, not a lost press.",
        ] + ([f"{self.unknown_runs} {ACTION_THREAD} threads could not be told to a deck."] if self.unknown_runs else [])

    def threads_lines(self):
        def counted(counter):
            return ", ".join(f"{name} ×{count}" if count > 1 else name for name, count in sorted(counter.items())) or "none"
        return [f"Threads that started during the watch: {counted(self.started)}", f"Threads that ended during the watch: {counted(self.gone)}"]


# ---------- every thread ----------

def thread_lines(fold=True):
    """
    Every thread with the lines of code it is in, the innermost last. Threads that stand at the
    very same place (the idle workers of a pool) are written once, with all their names.
    """
    frames = sys._current_frames()
    threads = {t.ident: t for t in threading.enumerate()}
    places = {}
    for ident, frame in frames.items():
        thread = threads.get(ident)
        name = thread.name if thread else "(not one of Python's threads)"
        kind = "" if not thread else (" daemon" if thread.daemon else " not daemon")
        stack = []
        for entry in traceback.format_stack(frame):
            stack.extend(entry.rstrip("\n").split("\n"))
        key = (kind, tuple(stack)) if fold else (ident,)
        places.setdefault(key, {"kind": kind, "stack": stack, "threads": []})["threads"].append((name, ident))
    lines = []
    for place in sorted(places.values(), key=lambda p: min(p["threads"])):
        members = sorted(place["threads"])
        if len(members) == 1:
            name, ident = members[0]
            lines.append(f"--- {name} [{ident}]{place['kind']}")
        else:
            lines.append(f"--- {len(members)} threads at the same place: {', '.join(f'{name} [{ident}]' for name, ident in members)}{place['kind']}")
        lines.extend(place["stack"])
    return lines


def listing(controllers=None, note="", watch_s=0, skip=None):
    """The listing; with `watch_s`, the press watch runs first and the rest is read at its end."""
    controllers = list(controllers or [])
    watch = None
    if watch_s and watch_s > 0 and any(not _skipped(c, skip) for c in controllers):
        watch = PressWatch(controllers, seconds=watch_s, skip=skip).run()
    at = time.strftime("%Y-%m-%d %H:%M:%S")
    head = [f"Deck Link: what each thread is doing, {at}{f' ({note})' if note else ''}"]
    if watch is not None:
        head += watch.head()
    head += [f"{threading.active_count()} threads", ""]
    tail = [""]
    if watch is not None:
        tail += watch.threads_lines() + ["", "Where each thread is at the end of the watch:"]
    return "\n".join(head + deck_lines(controllers, watch, skip) + tail + thread_lines()) + "\n"


def answer(folder, controllers=lambda: [], note="", log=None, watch_s=WATCH_S, skip=None):
    """If threads.txt is in `folder`: write the listing next to it and take threads.txt away. True if written."""
    ask = os.path.join(folder, ASK)
    if not os.path.exists(ask):
        return False
    try:
        found = list(controllers())
    except Exception:  # noqa: BLE001
        found = []
    path = os.path.join(folder, LISTING)
    if watch_s and watch_s > 0 and any(not _skipped(c, skip) for c in found):
        # a listing from an earlier time is not to be read as this one while the watch runs
        until = time.strftime("%H:%M:%S", time.localtime(time.time() + watch_s))
        with open(path, "w", encoding="utf-8") as f:
            f.write(f"Deck Link: the press watch runs until {until}; this file is written anew then.\n"
                    "Hold the keys of the deck that does not answer down, about a second each, one after another, until then.\n")
        if log:
            log(f"watching key presses for {watch_s:g} s (until {until}), then writing what each thread is doing to {path}.")
    text = listing(found, note, watch_s=watch_s, skip=skip)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    try:
        os.remove(ask)
    except OSError:
        pass
    if log:
        log(f"wrote what each thread is doing to {path}.")
    return True


def watch(folder, controllers=lambda: [], note="", log=None, stop=None, watch_s=WATCH_S, skip=None):
    """Looks for threads.txt every two seconds, on a thread of its own, for as long as StreamController runs."""
    stop = stop or threading.Event()

    def run():
        while not stop.wait(EVERY_S):
            try:
                answer(folder, controllers, note, log, watch_s=watch_s, skip=skip)
            except Exception as e:  # noqa: BLE001 - a listing that cannot be written must not end the watch
                if log:
                    try:
                        log(f"could not write what each thread is doing: {e!r}")
                    except Exception:  # noqa: BLE001
                        pass

    thread = threading.Thread(target=run, name="DeckLinkThreads", daemon=True)
    thread.start()
    return stop
