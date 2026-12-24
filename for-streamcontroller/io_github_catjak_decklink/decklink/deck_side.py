# The deck Deck Link adds to StreamController, "HubDeck (Deck Link)", as HubDeck's Deck Link plugin
# sees it over the link: what is on it, its pictures, and presses, turns and picks coming from
# HubDeck. The same protocol as lib/deck.mjs of the OpenDeck plugin (that file's `LinkedDeck`); the
# StreamController side of it (the deck itself, its page, the lists) is `deck` here, an object with
# the methods below, made by sc_deck.py. Nothing in this file imports StreamController, so the tests
# run it with a stand-in.
#
# What `deck` has to offer:
#   ready()                    whether the deck is in StreamController now
#   add()                      add it (called once HubDeck's Deck Link plugin is found installed)
#   info()                     {id, keys, dials, columns, name}
#   app_version()              StreamController's version
#   slots()                    [{control, index, action, name, plugin, title, summary, settings}]
#   press_key(index, down)     False when there is no such key
#   dial(index, event, ticks)  event "down" | "up" | "turn"; False when there is no such dial
#   lists()                    {set: {groups, hidden}, any: {groups}, images}
#   put(control, index, source=None, action=None)  a copy of a key of another page, or a new action
#   take(control, index, action)                   take an action off again (if it is still there)
#   inspector(control, index)  {name, actions: [...]} (the settings Deck Link can show and change)
#   configure(control, index, number, values)      change settings of the action `number` there
#   is_own_action(action)      whether an action id is Deck Link's own

import json
import os
import threading
import time

from .link import LinkClient, link_file

HUBDECK_PLUGIN_UUID = "io.github.catjak.decklink.for-hubdeck"
HUBDECK_PLUGIN_FOLDER = f"{HUBDECK_PLUGIN_UUID}.sdPlugin"
# Deck Link's action in HubDeck, as HubDeck names it in a profile (one action for both apps)
HUBDECK_ACTION = f"{HUBDECK_PLUGIN_UUID}/{HUBDECK_PLUGIN_UUID}.opendeck"
# Deck Link 0.2's HubDeck plugin (HubDeck's own format), which has no link for StreamController
OLD_HUBDECK_PLUGIN_ID = "io.github.catjak.decklink"
# The first version of HubDeck's Deck Link plugin that links to StreamController
NEEDS_HUBDECK_HALF = "0.4.0"
APP = "streamcontroller"

# A key put on the deck for HubDeck is not taken away again within this time (its HubDeck control may not be saved yet).
YOUNG_S = 60.0
# The pictures of one answer with the lists together stay under this (a line of the link holds 8,000,000 characters).
MAX_PICTURES = 5_000_000
# How often the status file says this plugin is still running (HubDeck's plugin cannot see a
# process inside StreamController's Flatpak by its pid, only that the file is fresh).
STATUS_EVERY_S = 5.0


def is_deck_link_action(action):
    """Whether a HubDeck action id is Deck Link's own ("OpenDeck or StreamController action"; 0.2's "OpenDeck key" and "OpenDeck dial")."""
    return isinstance(action, str) and (action.startswith(f"{HUBDECK_PLUGIN_UUID}/") or action.startswith(f"{OLD_HUBDECK_PLUGIN_ID}/"))


def version_tuple(text):
    parts = []
    for part in str(text or "").split("-")[0].split("."):
        try:
            parts.append(int(part))
        except ValueError:
            parts.append(0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])


# The order of StreamController's test versions ("1.5.0-beta.16"); a release comes after them all.
_STAGES = {"alpha": 0, "beta": 1, "rc": 2}


def app_version_key(text):
    """
    A StreamController version as something to compare: "1.5.0-beta.16" before "1.5.0". The
    "-beta.N" counts here; StreamController itself leaves it out when it checks a plugin's
    `minimum-app-version` (src/backend/PluginManager/PluginBase.py `_get_parsed_base_version`).
    """
    text = str(text or "").strip()
    base, _, test = text.partition("-")
    stage, number = 3, 0
    if test:
        name = test.split(".")[0].lower()
        stage = _STAGES.get(name, 0)
        try:
            number = int(test.split(".")[1]) if "." in test else 0
        except ValueError:
            number = 0
    return (*version_tuple(base), stage, number)


def app_at_least(have, need):
    """Whether StreamController's version `have` is `need` or later (betas count)."""
    return app_version_key(have) >= app_version_key(need)


def write_json(path, data):
    """Write a JSON file whole: into a file of its own first, then put in place (never half a file to a reader)."""
    temporary = f"{path}.{os.getpid()}.{threading.get_ident()}.tmp"
    with open(temporary, "w", encoding="utf-8") as f:
        f.write(json.dumps(data, indent=2))
    os.replace(temporary, path)


def disabled_status(version, app, reason, needs, flatpak=None):
    """
    The status file while StreamController has turned this plugin off (PluginBase.py `register`:
    reason "app-out-of-date" when StreamController is older than `minimum-app-version`,
    "plugin-out-of-date" when its major version is newer than `app-version`): HubDeck's settings
    page says so instead of "has not loaded Deck Link's plugin".
    """
    return {"version": version, "at": int(time.time() * 1000), "linked": False, "app": app, "deck": False, "disabled": reason or "app-out-of-date", "needs": needs, "hubdeck": None, "flatpak": flatpak}


def find_hubdeck_plugin(data_folders):
    """
    Deck Link's HubDeck plugin in HubDeck's plugins folders: `{folder, data, version}` of this
    version's, `old` the folder of 0.2's if that is there.
    """
    found = {"folder": None, "data": None, "version": None, "old": None}
    for data in data_folders:
        plugins = os.path.join(data, "plugins")
        try:
            entries = sorted(os.listdir(plugins))
        except OSError:
            continue
        for entry in entries:
            if entry.startswith("."):
                continue
            try:
                with open(os.path.join(plugins, entry, "manifest.json"), "r", encoding="utf-8") as f:
                    manifest = json.load(f)
            except (OSError, ValueError):
                continue
            if not isinstance(manifest, dict):
                continue
            uuid = manifest.get("UUID") or (entry[:-9] if entry.endswith(".sdPlugin") else None)
            if uuid == HUBDECK_PLUGIN_UUID and isinstance(manifest.get("Actions"), list):
                if not found["folder"]:
                    found.update(folder=os.path.join(plugins, entry), data=data, version=str(manifest.get("Version") or ""))
            elif manifest.get("id") == OLD_HUBDECK_PLUGIN_ID and not found["old"]:
                found["old"] = os.path.join(plugins, entry)
    return found


class DeckError(Exception):
    """Something a pick could not do; `problem` is for the settings page, the message for people."""

    def __init__(self, problem, message):
        super().__init__(message)
        self.problem = problem


def slot_name(control, index):
    return f"{'Dial' if control == 'dial' else 'Key'} {int(index) + 1}"


def same_source(a, b):
    if not a or not b:
        return False
    return a.get("device") == b.get("device") and a.get("profile") == b.get("profile") and a.get("controller") == b.get("controller") and int(a.get("position", -1)) == int(b.get("position", -2)) and a.get("action") == b.get("action")


class DeckSide:
    """
    `deck`: the StreamController side (see above); `hubdeck`: a HubDeck (hubdeck.py), for where its
    data folder is and which controls use the deck; `store`: `(load, save)` for what this file keeps
    between starts (which keys it put on the deck, and from what); `status_file`: where to write how
    things stand, for HubDeck's plugin to read while the two are not linked; `log(line)`,
    `debug(line)`.
    """

    def __init__(self, deck, hubdeck, version, log, debug=None, store=None, status_file=None, retry=3.0, young=YOUNG_S, extra_status=None):
        self.deck = deck
        self.hd = hubdeck
        self.version = version
        self._log = log
        self._debug = debug or (lambda line: None)
        self._load, self._save = store or (lambda: {}, lambda made: None)
        self._status_file = status_file
        self._extra_status = extra_status or (lambda: {})
        self._retry = retry
        self._young = young
        self._made = {}
        self._images = {}
        self._slots = []
        self._down = set()
        self._found = None
        self._said_missing = False
        self._said_old = False
        self._said_too_old = False
        self._lock = threading.RLock()
        self._place_lock = threading.Lock()
        self._link = None
        self._stopped = False
        self._describe_timer = None
        self._status_said = ""
        # the heartbeat and the link's thread both write the status file
        self._status_lock = threading.Lock()

    @property
    def linked(self):
        return bool(self._link and self._link.connected)

    def start(self):
        made = self._load() or {}
        self._made = dict(made) if isinstance(made, dict) else {}
        self._link = LinkClient(find=self._link_path, log=self._log, retry=self._retry, on_up=self._up, on_down=self._down_link, on_message=self._from_hubdeck)
        self._link.start()
        threading.Thread(target=self._heartbeat, name="DeckLinkStatus", daemon=True).start()

    def stop(self):
        self._stopped = True
        if self._link:
            self._link.close()
        if self._status_file:
            try:
                os.remove(self._status_file)
            except OSError:
                pass

    def soon(self):
        """Look for HubDeck's plugin now (e.g. HubDeck's folder setting changed)."""
        self._found = None
        if self._link:
            self._link.soon()

    # ---------- how things stand, for HubDeck's plugin ----------

    def status(self):
        found = self._found or {}
        return {
            "version": self.version,
            "pid": os.getpid(),
            "at": int(time.time() * 1000),
            "linked": self.linked,
            "app": self.deck.app_version(),
            "deck": self.deck.ready(),
            "hubdeck": {"looked": [os.path.join(f, "plugins") for f in self.hd.candidates()], "plugin": found.get("folder"), "version": found.get("version"), "old": found.get("old")},
            **self._extra_status(),
        }

    def write_status(self):
        if not self._status_file or self._stopped:
            return
        try:
            status = self.status()
            with self._status_lock:
                write_json(self._status_file, status)
        except OSError as e:
            if self._status_said != str(e):
                self._status_said = str(e)
                self._debug(f"status file: {e}")

    def _heartbeat(self):
        while not self._stopped:
            self.write_status()
            time.sleep(STATUS_EVERY_S)

    # ---------- finding HubDeck's plugin ----------

    def _link_path(self):
        """The link file of HubDeck's Deck Link plugin, or None while it is not installed. Adds the deck once it is."""
        looked = self.hd.candidates()
        # looked for at each try (every few seconds while not linked, lib/link.py): a plugin installed,
        # put in place of another version or deleted is noticed without a restart of StreamController
        self._found = find_hubdeck_plugin(looked)
        self.write_status()
        found = self._found
        if found["old"] and not self._said_old:
            self._said_old = True
            self._log(f"HubDeck still has Deck Link 0.2's plugin in {found['old']}: it has no link for StreamController. Delete that folder and install \"{HUBDECK_PLUGIN_FOLDER}\" in HubDeck (see Deck Link's README).")
        if not found["folder"]:
            if not self._said_missing:
                self._said_missing = True
                self._log(f"HubDeck's Deck Link plugin is not installed (looked for {HUBDECK_PLUGIN_FOLDER} in {', '.join(os.path.join(f, 'plugins') for f in looked)}): HubDeck's controls cannot run StreamController's actions until it is.")
            return None
        if version_tuple(found["version"]) < version_tuple(NEEDS_HUBDECK_HALF):
            if not self._said_too_old:
                self._said_too_old = True
                self._log(f"HubDeck's Deck Link plugin in {found['folder']} is version {found['version'] or '?'}; it links to StreamController from version {NEEDS_HUBDECK_HALF} on. Replace it with this version's folder {HUBDECK_PLUGIN_FOLDER} and restart HubDeck.")
            return None
        if self._said_missing or self._said_too_old or not self.deck.ready():
            self._log(f"HubDeck's Deck Link plugin found in {found['folder']}.")
        self._said_missing = False
        self._said_too_old = False
        if not self.deck.ready():
            self.deck.add()
            self.write_status()
        return link_file(found["data"])

    # ---------- StreamController to HubDeck: pictures, and what is on the deck ----------

    def image(self, control, index, image):
        """The deck drew a key or dial anew (`image` a data URI, or None for nothing on it)."""
        name = f"{control}:{index}"
        with self._lock:
            if self._images.get(name, False) == image:
                return
            self._images[name] = image
        if self._link:
            self._link.send({"type": "image", "control": control, "index": int(index), "image": image})

    def describe_soon(self, delay=0.4):
        """What is on the deck changed: tell HubDeck in a moment (many changes come at once)."""
        with self._lock:
            if self._describe_timer:
                self._describe_timer.cancel()
            self._describe_timer = threading.Timer(delay, self._describe_safely)
            self._describe_timer.daemon = True
            self._describe_timer.start()

    def _describe_safely(self):
        try:
            self.describe()
        except Exception as e:  # noqa: BLE001
            self._log(f"reading the deck: {e!r}")

    def describe(self):
        """What is on the deck now, told to HubDeck."""
        if not self.deck.ready():
            return
        slots = []
        for slot in self.deck.slots():
            name = f"{slot['control']}:{slot['index']}"
            made = self._made.get(name)
            mine = made if made and made.get("action") == slot.get("action") else None
            frm = None
            if mine and mine.get("from"):
                frm = dict(mine["from"])
                frm["where"] = frm.get("where") or ""
            slots.append({**slot, "made": bool(mine), "from": frm})
        with self._lock:
            self._slots = slots
        if self._link:
            self._link.send({"type": "slots", "slots": slots, "profile": ""})
        self._debug(f"the deck has {len(slots)} actions")

    def _up(self, info):
        try:
            self.write_status()
            if not self.deck.ready():
                self.deck.add()
            self._link.send({"type": "hello", "version": self.version, "app": self.deck.app_version(), "place": True, "why": ""})
            self._link.send({"type": "deck", **self.deck.info()})
            with self._lock:
                images = list(self._images.items())
            for name, image in images:
                control, index = name.split(":")
                self._link.send({"type": "image", "control": control, "index": int(index), "image": image})
            self._debug(f"sent HubDeck {len(images)} pictures")
            self.describe()
        except Exception as e:  # noqa: BLE001
            self._log(f"link up: {e!r}")

    def _down_link(self):
        self.write_status()
        self.released()

    # ---------- HubDeck to StreamController: presses and turns ----------

    def _from_hubdeck(self, m):
        kind = m.get("type")
        if kind in ("key", "dial"):
            return self._input(m)
        if kind in ("list", "place", "inspect", "configure"):
            # answered on a thread of its own: a press must not wait behind a pick
            threading.Thread(target=self._request, args=(m,), name=f"DeckLink-{kind}", daemon=True).start()
            return
        if kind == "hello":
            self._debug(f"HubDeck's Deck Link plugin is {m.get('version')}")
            return
        self._debug(f"from HubDeck: unknown message {kind}")

    def _input(self, m):
        try:
            index = int(m.get("index"))
        except (TypeError, ValueError):
            return self._debug(f"from HubDeck: no {m.get('type')} {m.get('index')}")
        info = self.deck.info()
        if m["type"] == "key":
            if index < 0 or index >= info["keys"]:
                return self._debug(f"from HubDeck: no key {index}")
            down = bool(m.get("down"))
            self._debug(f"from HubDeck: key {index + 1} {'down' if down else 'up'}")
            if down:
                self._down.add(f"key:{index}")
                self._pressed("key", index, self.deck.press_key(index, True))
            else:
                self._down.discard(f"key:{index}")
                self.deck.press_key(index, False)
        else:
            if index < 0 or index >= info["dials"]:
                return self._debug(f"from HubDeck: no dial {index}")
            event = m.get("event")
            if event == "down":
                self._down.add(f"dial:{index}")
                self._pressed("dial", index, self.deck.dial(index, "down", 0))
            elif event == "up":
                self._down.discard(f"dial:{index}")
                self.deck.dial(index, "up", 0)
            elif event == "turn":
                try:
                    ticks = max(-127, min(127, int(m.get("ticks") or 0)))
                except (TypeError, ValueError):
                    ticks = 0
                if ticks:
                    self.deck.dial(index, "turn", ticks)

    def _pressed(self, control, index, taken):
        """Tell HubDeck's side what became of a press (`taken`: the deck has that key or dial): StreamController itself says nothing about a press of a key with nothing on it."""
        with self._lock:
            slot = next((s for s in self._slots if s["control"] == control and s["index"] == index), None)
        if self._link:
            self._link.send({"type": "pressed", "control": control, "index": index, "ok": bool(slot and taken), "name": slot["name"] if slot else None})
        if not taken:
            self._log(f"from HubDeck: a press of {control} {index + 1} did nothing: the deck in StreamController has no such {control} now.")
        elif not slot:
            self._debug(f"from HubDeck: {control} {index + 1} has no action in StreamController; the press does nothing")

    def released(self, why="HubDeck went away while they were held"):
        """The link ended: what HubDeck held down is let go, so an action that acts while held (push to talk) does not stay on."""
        down = sorted(self._down)
        self._down.clear()
        for name in down:
            control, index = name.split(":")
            try:
                if control == "key":
                    self.deck.press_key(int(index), False)
                else:
                    self.deck.dial(int(index), "up", 0)
            except Exception as e:  # noqa: BLE001
                self._debug(f"letting go of {name}: {e!r}")
        if down:
            self._log(f"let go of {', '.join(slot_name(*n.split(':')) for n in down)}: {why}.")

    def _request(self, m):
        kinds = {"list": "lists", "place": "placed", "inspect": "inspector", "configure": "configured"}
        work = {"list": self._lists, "place": self._place, "inspect": self._inspector, "configure": self._configure}[m["type"]]
        try:
            answer = {"ok": True, **(work(m) or {})}
        except DeckError as e:
            answer = {"ok": False, "problem": e.problem, "message": str(e)}
            self._log(f"{m['type']}: {e}")
        except Exception as e:  # noqa: BLE001
            answer = {"ok": False, "problem": "error", "message": str(e) or repr(e)}
            self._log(f"{m['type']}: {e!r}")
        if self._link:
            self._link.send({"type": kinds[m["type"]], "id": m.get("id"), **answer})

    # ---------- the lists for HubDeck's settings page ----------

    def _lists(self, m):
        if not self.deck.ready():
            raise DeckError("not-ready", "Deck Link's deck is not in StreamController yet.")
        lists = self.deck.lists()
        lists.setdefault("place", True)
        lists.setdefault("why", "")
        return lists

    # ---------- putting an action on the deck ----------

    def _used(self):
        """The places of the deck that HubDeck's controls use ("key:5"), from every HubDeck profile; None when HubDeck does not say."""
        try:
            index = self.hd.profiles()
            used = set()

            def walk(node):
                if isinstance(node, list):
                    for item in node:
                        walk(item)
                    return
                if not isinstance(node, dict):
                    return
                params = node.get("params")
                if node.get("action") == HUBDECK_ACTION and isinstance(params, dict) and params.get("app") == APP:
                    control = params.get("control")
                    try:
                        position = int(params.get("index"))
                    except (TypeError, ValueError):
                        position = None
                    if control in ("key", "dial") and position is not None:
                        used.add(f"{control}:{position}")
                for value in node.values():
                    walk(value)

            for p in (index or {}).get("profiles") or []:
                walk(self.hd.profile(p.get("id")))
            return used
        except Exception as e:  # noqa: BLE001
            self._debug(f"which controls use the deck: HubDeck did not say ({e}); nothing is taken off the deck")
            return None

    def _place(self, m):
        with self._place_lock:
            return self._place_now(m)

    def _place_now(self, m):
        if not self.deck.ready():
            raise DeckError("not-ready", "Deck Link's deck is not in StreamController yet.")
        source = None
        action = None
        if m.get("kind") == "set":
            s = m.get("source") or {}
            try:
                source = {"device": str(s.get("device") or ""), "profile": str(s.get("profile") or ""), "controller": "Encoder" if s.get("controller") == "Encoder" else "Keypad", "position": int(s.get("position")), "action": str(s.get("action") or "")}
            except (TypeError, ValueError):
                raise DeckError("gone", "That key is not one StreamController has.") from None
            control = "dial" if source["controller"] == "Encoder" else "key"
            if not m.get("again"):
                with self._lock:
                    slots = list(self._slots)
                for name, made in self._made.items():
                    if same_source(made.get("from"), source) and any(f"{s['control']}:{s['index']}" == name and s["action"] == source["action"] for s in slots):
                        c, i = name.split(":")
                        self._debug(f"{source['profile']} {source['position']} is on the deck already ({name})")
                        return {"control": c, "index": int(i), "reused": True, "slot": next(s for s in slots if f"{s['control']}:{s['index']}" == name)}
        elif m.get("kind") == "any":
            action = str(m.get("action") or "")
            if not action or self.deck.is_own_action(action):
                raise DeckError("gone", "That is Deck Link's own action.")
            control = None
        else:
            raise DeckError("error", f"unknown kind of pick {m.get('kind')}")

        used = self._used()
        # keys this file put on the deck that no HubDeck control uses any more are taken off (only when HubDeck said which are used)
        if used is not None:
            for name, made in list(self._made.items()):
                if name in used or time.time() - float(made.get("at") or 0) < self._young:
                    continue
                c, i = name.split(":")
                try:
                    self.deck.take(c, int(i), made.get("action"))
                except Exception as e:  # noqa: BLE001
                    self._debug(f"could not take {name} off: {e!r}")
                del self._made[name]
                self._debug(f"took {name} off the deck: no HubDeck control uses it")
            self._save(dict(self._made))

        taken = {f"{s['control']}:{s['index']}" for s in self.deck.slots()}
        info = self.deck.info()
        if m.get("again") and m.get("kind") == "set":
            again = m["again"]
            control = "dial" if again.get("control") == "dial" else "key"
            index = int(again.get("index"))
            if f"{control}:{index}" not in self._made:
                raise DeckError("gone", "That key was not put there by Deck Link.")
            placed = self.deck.put(control, index, source=source)
        else:
            wanted = control or ("dial" if m.get("prefer") == "dial" else "key")
            order = [wanted] if control else [wanted, "key" if wanted == "dial" else "dial"]
            placed = None
            for c in order:
                total = info["keys"] if c == "key" else info["dials"]
                free = next((i for i in range(total) if f"{c}:{i}" not in taken), None)
                if free is None:
                    continue
                try:
                    placed = self.deck.put(c, free, source=source, action=action)
                except DeckError as e:
                    if e.problem == "wrong-input" and not control:
                        continue
                    raise
                break
            if placed is None:
                which = control or wanted
                raise DeckError("full", f"Deck Link's deck in StreamController is full ({info['keys'] if which == 'key' else info['dials']} {which}s): free some by setting HubDeck controls to something else.")
        name = f"{placed['control']}:{placed['index']}"
        frm = None
        if source:
            frm = {**source, "deviceName": "", "where": placed.get("where") or ""}
        self._made[name] = {"action": placed["action"], "from": frm, "at": time.time()}
        self._save(dict(self._made))
        self.describe()
        with self._lock:
            slot = next((s for s in self._slots if s["control"] == placed["control"] and s["index"] == placed["index"]), None)
        if not slot or slot.get("action") != placed["action"]:
            del self._made[name]
            self._save(dict(self._made))
            raise DeckError("dropped", f"StreamController did not keep {placed.get('name') or 'the action'} on Deck Link's deck (is its plugin still installed?).")
        what = f"a copy of {placed.get('where') or 'a key'} of the page {source['profile']}" if source else "a new one"
        self._log(f"put {placed.get('name')} on {placed['control']} {placed['index'] + 1} of the deck \"{info['name']}\" ({what}).")
        return {"control": placed["control"], "index": placed["index"], "reused": False, "slot": slot}

    # ---------- an action's own settings ----------

    def _inspector(self, m):
        control = "dial" if m.get("control") == "dial" else "key"
        index = int(m.get("index"))
        answer = self.deck.inspector(control, index)
        made = self._made.get(f"{control}:{index}")
        answer["copy"] = bool(made and made.get("from"))
        return answer

    def _configure(self, m):
        control = "dial" if m.get("control") == "dial" else "key"
        index = int(m.get("index"))
        number = int(m.get("number") or 0)
        values = m.get("values") if isinstance(m.get("values"), dict) else {}
        self.deck.configure(control, index, number, values)
        self.describe_soon(0.2)
        return self._inspector({"control": control, "index": index})
