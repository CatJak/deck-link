# Stand-ins for the tests of Deck Link's StreamController plugin (io_github_catjak_decklink), which
# need no StreamController: HubDeck's local API (`FakeHubDeck`, the Python twin of
# test/fake-hubdeck.mjs `FakeHubDeck`, answering from the same fixtures) and StreamController's side
# of Deck Link's deck (`StandInDeck`, with the methods deck_side.py asks of `deck`, see the top of
# that file; sc_deck.py is the real one). Only the standard library.

import base64
import copy
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PLUGIN = os.path.join(ROOT, "for-streamcontroller", "io_github_catjak_decklink")
FIXTURES = os.path.join(ROOT, "test", "fixtures")
if PLUGIN not in sys.path:
    sys.path.insert(0, PLUGIN)


def fixture(name):
    with open(os.path.join(FIXTURES, name), "r", encoding="utf-8") as f:
        return json.load(f)


CATALOG = fixture("catalog.json")
PROFILES = fixture("profiles.json")
DESK = fixture("profile-desk.json")
STREAM = fixture("profile-stream.json")
STATE = fixture("state.json")
ANSWERS = fixture("answers.json")
ON_ITS_CONTROL = {"core.timer", "core.clock", "core.pomodoro"}
# what HubDeck answers `POST /api/run` with while its switch is off (403)
RUN_OFF_ANSWER = {"error": 'run is switched off: switch on "Let other programs run your controls and actions" in HubDeck\'s Settings > Plugins'}
TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="


class FakeHubDeck:
    """HubDeck's local HTTP API on 127.0.0.1, as test/fake-hubdeck.mjs has it."""

    def __init__(self, folder, token="fake-token-0123456789abcdef", mode="run"):
        self.folder = folder
        self.token = token
        self.mode = mode
        self.requests = []
        self.runs = []
        self.previews = []
        self.next_run = None
        self.catalog = copy.deepcopy(CATALOG)
        self.index = copy.deepcopy(PROFILES)
        self.profiles = {p["id"]: copy.deepcopy(p) for p in (DESK, STREAM)}
        # `GET /api/apps`, `/api/games`, `/api/spotify/playlists`, as test/fake-hubdeck.mjs has them
        self.apps = {
            "installed": [
                {"exe": "libreoffice", "name": "LibreOffice Writer", "source": "startMenu", "target": "libreoffice --writer"},
                {"exe": "uxterm", "name": "UXTerm", "source": "startMenu", "target": "uxterm"},
            ],
            "recent": [{"exe": "spotify", "title": "Spotify", "running": True}],
        }
        self.games = [{"exe": "", "name": "Counter-Strike 2", "source": "steam", "target": "steam://rungameid/730"}]
        self.playlists = {"connected": False, "playlists": []}
        self.images = []
        self.server = None
        self.port = 0
        os.makedirs(folder, exist_ok=True)

    desk = DESK["id"]
    stream = STREAM["id"]

    def write_files(self):
        for name, text in (("api-token", self.token), ("api-http-port", str(self.port)), ("api-port", str(self.port + 1))):
            with open(os.path.join(self.folder, name), "w", encoding="utf-8") as f:
                f.write(text)

    def start(self):
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                return

            def _reply(self, status, answer):
                body = json.dumps(answer).encode("utf-8")
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                fake._handle(self, "GET")

            def do_POST(self):
                fake._handle(self, "POST")

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.port = self.server.server_address[1]
        # `stop` waits until the server looks whether it has to end: every half second, if not told otherwise
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()
        self.write_files()
        return self

    def stop(self):
        """Stop answering: connections are refused, the files stay (as when HubDeck quits)."""
        if self.server:
            self.server.shutdown()
            self.server.server_close()
            self.server = None

    def restart(self):
        """Quit and start again on a new port, as HubDeck does at each start."""
        old = self.port
        self.stop()
        self.start()
        if self.port == old:
            self.restart()

    def _handle(self, h, method):
        path = h.path.split("?")[0]
        length = int(h.headers.get("content-length") or 0)
        raw = h.rfile.read(length).decode("utf-8") if length else ""
        try:
            body = json.loads(raw) if raw.strip() else {}
        except ValueError:
            body = None
        self.requests.append({"method": method, "path": path, "body": body, "authorization": h.headers.get("authorization")})
        if h.headers.get("authorization") != f"Bearer {self.token}":
            return h._reply(401, ANSWERS["wrongToken"]["answer"])
        if method == "GET":
            if path == "/api/catalog":
                return h._reply(200, self.catalog)
            if path == "/api/profiles":
                return h._reply(200, self.index)
            if path == "/api/state":
                # `apiRun` came with the switch; a HubDeck without `run` does not have it
                return h._reply(200, STATE if self.mode == "no-run" else {**STATE, "apiRun": self.mode == "run"})
            if path == "/api/apps":
                return h._reply(200, self.apps)
            if path == "/api/games":
                return h._reply(200, self.games)
            if path == "/api/spotify/playlists":
                return h._reply(200, self.playlists)
            if path.startswith("/api/profiles/"):
                from urllib.parse import unquote

                p = self.profiles.get(unquote(path[len("/api/profiles/"):]))
                return h._reply(200, p) if p else h._reply(404, {"error": "no profile"})
            return h._reply(404, {"error": "use GET /api/state or POST /api/<event>"})
        if body is None:
            return h._reply(400, {"error": "not JSON"})
        if path == "/api/preview":
            return self._preview(h, body)
        if path == "/api/images":
            return self._image(h, body)
        if path == "/api/run" and self.mode == "off":
            return h._reply(403, RUN_OFF_ANSWER)
        if path == "/api/run" and self.mode == "run":
            self.runs.append(body)
            if self.next_run:
                status, answer = self.next_run
                self.next_run = None
                return h._reply(status, answer)
            return h._reply(*self._run(body))
        if path.startswith("/api/") and path[5:].isalnum():
            if path == "/api/run":
                self.runs.append(body)
            return h._reply(202, {"ok": True})
        return h._reply(404, {"error": "use GET /api/state or POST /api/<event>"})

    def _image(self, h, b):
        svg = isinstance(b.get("svg"), str) and "<svg" in b["svg"]
        data = b.get("svg") if svg else b.get("base64")
        png = False
        if not svg and isinstance(data, str):
            try:
                png = base64.b64decode(data, validate=True)[:8] == b"\x89PNG\r\n\x1a\n"
            except ValueError:
                png = False
        if not svg and not png:
            return h._reply(400, {"error": "not a picture"})
        name = f"given-{len(self.images) + 1}.{'svg' if svg else 'png'}"
        self.images.append({"name": name, "bytes": len(data) if svg else len(base64.b64decode(data))})
        return h._reply(200, {"name": name})

    def _preview(self, h, b):
        self.previews.append(b)
        if isinstance(b.get("profile"), str) and isinstance(b.get("control"), str):
            p = self.profiles.get(b["profile"])
            if not p:
                return h._reply(404, {"error": f"no profile {b['profile']}"})
            control = b["control"]
            base = control.split("/")[-1].split(".")[0].split(":")[0]
            if base not in ("keys", "dial"):
                return h._reply(400, {"error": f"{control}: only keys and the dial have screens; knobs and faders show look.led"})
            if control not in p["controls"]:
                return h._reply(404, {"error": f"{control} has no binding in this profile"})
            return h._reply(200, ANSWERS["previewBinding"]["answer"])
        return h._reply(200, ANSWERS["previewLook"]["answer"])

    def _run(self, m):
        """As HubDeck's run.rs `check`, for what the tests send."""
        has = lambda k: m.get(k) is not None  # noqa: E731
        if has("control") and has("action"):
            return 400, {"error": "give a control or an action, not both"}
        if not has("control") and not has("action"):
            return 400, ANSWERS["runEmpty"]["answer"]
        on_deck = False
        if has("control"):
            p = self.profiles.get(m.get("profile")) if has("profile") else self.profiles.get(self.index["active"])
            if not p:
                return 404, {"error": f"no profile {m.get('profile')!r}"}
            b = p["controls"].get(m["control"])
            if not b or not b.get("action"):
                return 404, {"error": f"{m['control']} runs nothing in profile {p['name']!r}"}
            action, params = b["action"], b.get("params") or {}
            on_deck = p["id"] == self.index["active"]
        else:
            if has("profile"):
                return 400, {"error": "profile goes with control; an action runs with its own params"}
            action, params = m["action"], m.get("params") or {}
        if not any(a["id"] == action for a in self.catalog["actions"]):
            return 404, {"error": f"unknown action {action!r} (GET /api/catalog lists them)"}
        if not on_deck and action in ON_ITS_CONTROL:
            return 400, {"error": f"{action} shows on its own control: run it as a control of a profile the deck shows"}
        # a page is one of the profile on the deck, whichever profile the control is of
        page = params.get("page")
        if action == "core.page" and page and not any(p["id"] == page for p in self.profiles[self.index["active"]].get("pages") or []):
            return 404, {"error": f"no page {json.dumps(page, ensure_ascii=False)} in the active profile"}
        kind = m.get("kind", "press")
        if kind not in ("press", "down", "up", "turn", "slide"):
            return 400, {"error": "kind is press, down, up, turn or slide"}
        value = m.get("value")
        if kind == "turn" and not (isinstance(value, int) and not isinstance(value, bool) and value != 0 and abs(value) <= 127):
            return 400, {"error": "a turn's value is its detents, -127 to 127 and not 0"}
        # a system monitor's turn and its "next value" press only change what its own control shows; its other press opens the system's monitor
        if not on_deck and action == "core.monitor" and (kind == "turn" or params.get("press") == "next"):
            return 400, {"error": f"{action} shows its values on its own control: run it as a control of a profile the deck shows"}
        return 200, {"ok": True}


# ---------- StreamController's side of Deck Link's deck ----------

OWN_PLUGIN = "io_github_catjak_decklink"
OWN_ACTION = f"{OWN_PLUGIN}::HubDeckAction"
RUN_COMMAND = "com_core447_OSPlugin::RunCommand"
CHANGE_PAGE = "com_core447_DeckPlugin::ChangePage"
VOLUME = "com_example_standin::Volume"


def key_state(actions, label=""):
    state = {"actions": actions, "image-control-action": 0, "label-control-actions": [0, 0, 0], "background-control-action": 0}
    if label:
        state["labels"] = {"center": {"text": label}}
    return {"states": {"0": state}}


def standin_plugins():
    """StreamController's plugins as the stand-in has them: id -> {name, actions: id -> {name, key, dial, description, settings}}."""
    return {
        "com_core447_OSPlugin": {"name": "OS", "actions": {RUN_COMMAND: {"name": "Run Command", "key": True, "dial": False, "description": "Runs a command.", "settings": {"command": {"type": "string", "description": "The command to run", "required": True}, "detached": {"type": "boolean", "description": "Run detached", "default": True}}}}},
        "com_core447_DeckPlugin": {"name": "Deck", "actions": {CHANGE_PAGE: {"name": "Change Page", "key": True, "dial": True, "description": "", "settings": {}}}},
        "com_example_standin": {"name": "Stand-in", "actions": {VOLUME: {"name": "Volume", "key": False, "dial": True, "description": "Turns the volume.", "settings": {"step": {"type": "integer", "description": "Per detent", "default": 2}}}}},
        OWN_PLUGIN: {"name": "Deck Link", "actions": {OWN_ACTION: {"name": "HubDeck action", "key": True, "dial": True, "description": "", "settings": {}}}},
    }


def standin_pages():
    """The owner's pages: one with a key that runs a command, a dial, and a key set to Deck Link's own action."""
    return {
        "Main": {
            "keys": {
                "0x0": key_state([{"id": RUN_COMMAND, "settings": {"command": "notify-send hi"}}], "Hello"),
                "1x0": key_state([{"id": OWN_ACTION, "settings": {"profile": DESK["id"], "control": "keys.1"}}]),
                "2x1": key_state([{"id": CHANGE_PAGE, "settings": {}}]),
            },
            "dials": {"0": key_state([{"id": VOLUME, "settings": {"step": 4}}])},
        },
        "Empty": {"keys": {}, "dials": {}},
    }


def key_index(coords):
    x, y = (int(n) for n in coords.split("x"))
    return y * 8 + x


def key_coords(index):
    return f"{index % 8}x{index // 8}"


def where_key(coords):
    x, y = (int(n) for n in coords.split("x"))
    return f"Row {y + 1} · key {x + 1}"


class StandInDeck:
    """StreamController's side of Deck Link's deck, without StreamController (sc_deck.py `ScDeck` is the real one)."""

    def __init__(self, ready=True, page_file=None):
        from decklink.deck_side import DeckError

        self.DeckError = DeckError
        self.is_ready = ready
        self.adds = 0
        # the deck's page, kept in a file between starts as StreamController keeps it
        self.page_file = page_file
        self.page = {"keys": {}, "dials": {}}
        if page_file and os.path.exists(page_file):
            with open(page_file, "r", encoding="utf-8") as f:
                self.page = json.load(f)
        self.pages = standin_pages()
        self.plugins = standin_plugins()
        self.events = []
        self.on_event = None
        self.lock = threading.Lock()

    # what deck_side.py asks
    def ready(self):
        return self.is_ready

    def add(self):
        self.adds += 1
        self.is_ready = True

    def info(self):
        return {"id": "decklink-hubdeck", "keys": 32, "dials": 4, "columns": 8, "name": "HubDeck (Deck Link)"}

    def app_version(self):
        return "1.5.0-beta.16"

    def is_own_action(self, action):
        return isinstance(action, str) and action.startswith(f"{OWN_PLUGIN}::")

    def _holder(self, action):
        for plugin in self.plugins.values():
            if action in plugin["actions"]:
                return plugin, plugin["actions"][action]
        return None, None

    def _names(self, actions):
        names, plugins = [], []
        for a in actions:
            plugin, holder = self._holder(a["id"])
            names.append(holder["name"] if holder else a["id"].split("::")[-1])
            name = plugin["name"] if plugin else a["id"].split("::")[0]
            if name not in plugins:
                plugins.append(name)
        return " → ".join(names), ", ".join(plugins)

    def slots(self):
        slots = []
        with self.lock:
            page = copy.deepcopy(self.page)
        for input_type, control in (("keys", "key"), ("dials", "dial")):
            for json_id, input_dict in page[input_type].items():
                actions = input_dict["states"]["0"]["actions"]
                if not actions:
                    continue
                name, plugin = self._names(actions)
                index = key_index(json_id) if control == "key" else int(json_id)
                labels = input_dict["states"]["0"].get("labels") or {}
                slots.append({"control": control, "index": index, "action": actions[0]["id"], "name": name, "plugin": plugin, "title": (labels.get("center") or {}).get("text", ""), "summary": "", "settings": True})
        slots.sort(key=lambda s: (s["control"] != "key", s["index"]))
        return slots

    def press_key(self, index, down):
        self._event({"event": "key", "index": index, "down": bool(down)})
        return True

    def dial(self, index, event, ticks):
        self._event({"event": "dial", "index": index, "kind": event, "ticks": ticks})
        return True

    def _event(self, e):
        self.events.append(e)
        if self.on_event:
            self.on_event(e)

    def lists(self):
        groups = []
        hidden = {"own": 0, "unreadable": 0}
        for name, page in self.pages.items():
            items = []
            for input_type, controller in (("keys", "Keypad"), ("dials", "Encoder")):
                for json_id, input_dict in page[input_type].items():
                    actions = input_dict["states"]["0"]["actions"]
                    if any(self.is_own_action(a["id"]) for a in actions):
                        hidden["own"] += 1
                        continue
                    if input_type == "keys":
                        x, y = (int(n) for n in json_id.split("x"))
                        position, where = y * 100 + x, where_key(json_id)
                    else:
                        position, where = int(json_id), f"Dial {int(json_id) + 1}"
                    action_names, plugin = self._names(actions)
                    items.append({"device": "", "profile": name, "controller": controller, "position": position, "where": where, "action": actions[0]["id"], "name": action_names, "plugin": plugin, "title": "", "summary": "", "image": None})
            if items:
                groups.append({"device": "", "title": name, "place": "", "connected": True, "shown": False, "items": items})
        any_groups = []
        for plugin_id, plugin in self.plugins.items():
            if plugin_id == OWN_PLUGIN:
                continue
            items = []
            for action, holder in plugin["actions"].items():
                controllers = (["Keypad"] if holder["key"] else []) + (["Encoder"] if holder["dial"] else [])
                items.append({"plugin": plugin_id, "action": action, "name": holder["name"], "tooltip": holder["description"], "controllers": controllers, "settings": bool(holder["settings"]), "image": None})
            any_groups.append({"title": plugin["name"], "plugin": plugin_id, "items": items})
        return {"set": {"groups": groups, "hidden": hidden}, "any": {"groups": any_groups}, "images": []}

    def put(self, control, index, source=None, action=None):
        if source is not None:
            page = self.pages.get(source["profile"])
            if page is None:
                raise self.DeckError("gone", f"StreamController has no page \"{source['profile']}\" any more.")
            if source["controller"] == "Encoder":
                input_type, json_id, where = "dials", str(source["position"]), f"Dial {source['position'] + 1}"
            else:
                json_id = f"{source['position'] % 100}x{source['position'] // 100}"
                input_type, where = "keys", where_key(json_id)
            input_dict = page[input_type].get(json_id)
            actions = (input_dict or {"states": {"0": {"actions": []}}})["states"]["0"]["actions"]
            if not actions or actions[0]["id"] != source["action"]:
                raise self.DeckError("gone", f"{where} of the page \"{source['profile']}\" no longer has that action in StreamController.")
            if any(self.is_own_action(a["id"]) for a in actions):
                raise self.DeckError("own", f"{where} of the page \"{source['profile']}\" runs a HubDeck action: HubDeck would run itself.")
            input_dict = copy.deepcopy(input_dict)
            control = "dial" if source["controller"] == "Encoder" else "key"
        else:
            _, holder = self._holder(action)
            if holder is None:
                raise self.DeckError("gone", f"StreamController has no action {action} any more (a plugin removed?).")
            if not holder["key" if control == "key" else "dial"]:
                raise self.DeckError("wrong-input", f"{holder['name']} is not for {control}s.")
            input_dict = key_state([{"id": action, "settings": {}}])
            where = None
        self.set(control, index, input_dict)
        name, _ = self._names(input_dict["states"]["0"]["actions"])
        return {"control": control, "index": index, "action": input_dict["states"]["0"]["actions"][0]["id"], "name": name, "where": where}

    def set(self, control, index, input_dict):
        with self.lock:
            inputs = self.page["keys" if control == "key" else "dials"]
            json_id = key_coords(index) if control == "key" else str(index)
            if input_dict is None:
                inputs.pop(json_id, None)
            else:
                inputs[json_id] = input_dict
            self._save()

    def _save(self):
        if self.page_file:
            with open(self.page_file, "w", encoding="utf-8") as f:
                json.dump(self.page, f)

    def take(self, control, index, action):
        with self.lock:
            json_id = key_coords(index) if control == "key" else str(index)
            there = self.page["keys" if control == "key" else "dials"].get(json_id)
        if there and there["states"]["0"]["actions"][0]["id"] == action:
            self.set(control, index, None)

    def _actions_at(self, control, index):
        json_id = key_coords(index) if control == "key" else str(index)
        there = self.page["keys" if control == "key" else "dials"].get(json_id)
        if not there:
            raise self.DeckError("gone", f"{'Dial' if control == 'dial' else 'Key'} {index + 1} of Deck Link's deck has no action in StreamController.")
        return json_id, there["states"]["0"]["actions"]

    def inspector(self, control, index):
        json_id, actions = self._actions_at(control, index)
        listed = []
        for number, a in enumerate(actions):
            _, holder = self._holder(a["id"])
            fields = [{"key": k, "type": s.get("type", ""), "description": s.get("description", ""), "values": None, "default": s.get("default"), "example": None, "required": bool(s.get("required"))} for k, s in ((holder or {}).get("settings") or {}).items()]
            name, plugin = self._names([a])
            listed.append({"number": number, "id": a["id"], "name": name, "plugin": plugin, "description": (holder or {}).get("description", ""), "fields": fields, "settings": dict(a.get("settings") or {}), "known": holder is not None})
        return {"name": listed[0]["name"], "none": False, "where": where_key(json_id) if control == "key" else f"Dial {index + 1}", "deck": "HubDeck (Deck Link)", "actions": listed}

    def configure(self, control, index, number, values):
        _, actions = self._actions_at(control, index)
        if number < 0 or number >= len(actions):
            raise self.DeckError("gone", "That action is not on the key any more.")
        with self.lock:
            actions[number].setdefault("settings", {}).update({k: v for k, v in values.items() if isinstance(k, str)})
            self._save()
