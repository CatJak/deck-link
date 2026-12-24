# Tests of Deck Link's StreamController plugin (io_github_catjak_decklink) without StreamController:
# its HubDeck lists against the OpenDeck plugin's (the same fixtures through both), its HubDeck client
# and key runs against a stand-in of HubDeck's API, its link against the HubDeck plugin's real link
# code (lib/link.mjs, run with Node), and its side of Deck Link's deck with a stand-in deck.
# Run with `python3 -m unittest discover -s test/sc` from the repository (npm test runs it from
# test/e2e-sc.mjs). Only the standard library; the test that draws HubDeck's pictures runs where
# Python has librsvg (python3-gi, python3-cairo and Rsvg's typelib), as StreamController does.

import base64
import gc
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
import weakref
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import standin_app  # noqa: E402
from standin import CHANGE_PAGE, DESK, OWN_ACTION, ROOT, RUN_COMMAND, TINY_PNG, VOLUME, FakeHubDeck, StandInDeck, fixture  # noqa: E402

from decklink import flatpak  # noqa: E402
from decklink.form_values import decimals_of, defaults_of, host_path, hotkey_name, hotkey_of, number_of  # noqa: E402
from decklink.deck_side import HUBDECK_ACTION, NEEDS_HUBDECK_HALF, DeckSide, app_at_least, disabled_status, is_deck_link_action, version_tuple, write_json  # noqa: E402
from decklink.hubdeck import RUN_SWITCH, UNREACHABLE, HubDeck, HubDeckError, default_folders  # noqa: E402
from decklink.hubdeck_fields import field_of, fields_of, nested_actions, params_for_log, pick_lists, shown_now, used_names  # noqa: E402
from decklink.hubdeck_keys import HubDeckService, KeyRuns  # noqa: E402
from decklink.hubdeck_lists import action_groups, binding_groups, choices, control_name, look_of, parse_control, pick_of, run_body, short_title  # noqa: E402
from decklink import hubdeck, hubdeck_keys, key_picture  # noqa: E402
from decklink.key_picture import KeyPictures  # noqa: E402
from decklink.link import LinkClient, link_file, proof  # noqa: E402
from decklink import threads  # noqa: E402

HD_HALF = os.path.join(ROOT, "for-hubdeck", "io.github.catjak.decklink.for-hubdeck.sdPlugin")
OD_LISTS = os.path.join(ROOT, "for-opendeck", "io.github.catjak.decklink.sdPlugin", "lib", "hubdeck-lists.mjs")
OD_FIELDS = os.path.join(ROOT, "for-opendeck", "io.github.catjak.decklink.sdPlugin", "lib", "hubdeck-fields.mjs")


def until(check, what, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        if check():
            return
        time.sleep(0.02)
    raise AssertionError(f"timed out waiting for {what}")


def node(script, *args, **kwargs):
    return subprocess.run(["node", "--input-type=module", "-e", script, *args], capture_output=True, text=True, timeout=30, check=True, **kwargs)


class FormValues(unittest.TestCase):
    """What StreamController's form works out without GTK (decklink/form_values.py)."""

    def test_a_pressed_combination_as_hubdeck_writes_it(self):
        # GDK's name of the key, and which modifiers are down (HubDeck: engine/hotkey.rs `parse`)
        self.assertEqual(hotkey_of("F13", ctrl=True, shift=True), "Ctrl+Shift+F13")
        self.assertEqual(hotkey_of("a", alt=True), "Alt+A")
        self.assertEqual(hotkey_of("7"), "7")
        self.assertEqual(hotkey_of("Page_Up", win=True), "Win+PageUp")
        self.assertEqual(hotkey_of("Return", ctrl=True, alt=True, shift=True, win=True), "Ctrl+Alt+Shift+Win+Enter")
        self.assertEqual(hotkey_of("ISO_Left_Tab", shift=True), "Shift+Tab")
        self.assertEqual(hotkey_of("space"), "Space")
        # only modifiers down, or a key HubDeck has no name for: nothing yet
        for key in ("Control_L", "Shift_R", "Super_L", "Alt_L", "F25", "F0", "ä", "plus", "", None):
            self.assertIsNone(hotkey_of(key, ctrl=True), key)
        self.assertEqual(hotkey_name("F24"), "F24")
        self.assertIsNone(hotkey_name("Fx"))

    def test_a_chosen_file_by_the_path_hubdeck_knows(self):
        asked = []

        def portal(path, name):
            asked.append((path, name))
            return b"/home/me/Pictures/pet.png\0"

        # a path outside the Flatpak's document portal is the file's own
        self.assertEqual(host_path("/home/me/notes.txt", portal), "/home/me/notes.txt")
        self.assertEqual(asked, [])
        # one inside it: the real path is in an attribute of the file
        self.assertEqual(host_path("/run/user/1000/doc/3f2a9c1d/pet.png", portal), "/home/me/Pictures/pet.png")
        self.assertEqual(asked, [("/run/user/1000/doc/3f2a9c1d/pet.png", "user.document-portal.host-path")])

        def no_attribute(path, name):
            raise OSError(61, "No data available")

        self.assertIsNone(host_path("/run/user/1000/doc/3f2a9c1d/pet.png", no_attribute), "said to the user rather than stored as a path HubDeck cannot open")
        self.assertIsNone(host_path("/run/user/1000/doc/3f2a9c1d/pet.png", lambda p, n: b""))
        self.assertIsNone(host_path("", portal))
        self.assertIsNone(host_path(None, portal))

    def test_numbers_and_first_settings_as_they_are_stored(self):
        self.assertEqual([number_of(5.0, 0), number_of(2.50, 2), number_of(0.125, 3), number_of(-1.0, 2)], [5, 2.5, 0.125, -1])
        self.assertIsInstance(number_of(5.0, 2), int)
        self.assertEqual([decimals_of(1), decimals_of(5), decimals_of(0.5), decimals_of(0.05), decimals_of(0.0001)], [0, 0, 1, 2, 3])
        item = {"params": [{"key": "a", "default": 2}, {"key": "steps", "default": [{"action": "x"}]}, {"key": "b"}, {"nokey": 1}, "junk"]}
        first = defaults_of(item)
        self.assertEqual(first, {"a": 2, "steps": [{"action": "x"}], "b": ""})
        first["steps"].append(1)
        self.assertEqual(item["params"][1]["default"], [{"action": "x"}], "a copy: editing a key's steps does not change the catalog's")
        self.assertEqual(defaults_of(None), {})

class Lines:
    """A log that keeps its lines."""

    def __init__(self):
        self.lines = []

    def __call__(self, line):
        self.lines.append(line)

    def count(self, text):
        return sum(1 for line in self.lines if text in line)


class ListsTest(unittest.TestCase):
    def test_the_same_lists_as_the_opendeck_plugin(self):
        # the OpenDeck plugin's lists (lib/hubdeck-lists.mjs) of the same HubDeck answers
        script = (
            f"import {{ actionGroups, bindingGroups, choices, controlName, shortTitle }} from {json.dumps('file://' + OD_LISTS)};"
            "import { readFileSync } from 'node:fs';"
            f"const f = (n) => JSON.parse(readFileSync({json.dumps(os.path.join(ROOT, 'test', 'fixtures'))} + '/' + n, 'utf8'));"
            "const index = f('profiles.json'), desk = f('profile-desk.json'), stream = f('profile-stream.json'), catalog = f('catalog.json');"
            "const profiles = new Map([[desk.id, desk], [stream.id, stream]]);"
            "console.log(JSON.stringify({ bindings: bindingGroups(index, profiles, catalog), actions: actionGroups(catalog), choices: choices(index, profiles, catalog),"
            " names: ['keys.0', 'tools/keys.2:hold', 'h2/dial.1', 'knobs.2', 'rollers.0'].map(controlName), titles: ['Open the web browser', 'Supercalifragilistic word', ''].map((t) => shortTitle(t)) }));"
        )
        theirs = json.loads(node(script).stdout)
        index, catalog = fixture("profiles.json"), fixture("catalog.json")
        profiles = {DESK["id"]: DESK, fixture("profile-stream.json")["id"]: fixture("profile-stream.json")}
        self.assertEqual(binding_groups(index, profiles, catalog), theirs["bindings"])
        self.assertEqual(action_groups(catalog), theirs["actions"])
        self.assertEqual(choices(index, profiles, catalog), theirs["choices"])
        self.assertEqual([control_name(c) for c in ["keys.0", "tools/keys.2:hold", "h2/dial.1", "knobs.2", "rollers.0"]], theirs["names"])
        self.assertEqual([short_title(t) for t in ["Open the web browser", "Supercalifragilistic word", ""]], theirs["titles"])

    def test_a_short_title_cuts_no_emoji(self):
        flag, thumb, family, heart, key = "\U0001f1f5\U0001f1f1", "\U0001f44d\U0001f3fd", "\U0001f468\u200d\U0001f469\u200d\U0001f467", "\u2764\ufe0f", "1\ufe0f\u20e3"
        for emoji in (flag, thumb, family, heart, key, "e\u0301", "\U0001f600"):
            # the eighth letter of a line, whole; then the ninth
            self.assertEqual(short_title("Morning" + emoji), "Morning" + emoji)
            self.assertEqual(short_title("Mornings" + emoji), "Mornings\n" + emoji)
            self.assertEqual(short_title(emoji * 9), emoji * 8 + "\n" + emoji)
            self.assertEqual(short_title("One two three four " + emoji * 7 + "ab c"), "One two\nthree\nfour…", emoji)
            self.assertEqual(short_title("aaaaaaaa bbbbbbbb " + emoji * 8 + " c"), "aaaaaaaa\nbbbbbbbb\n" + emoji * 7 + "…", emoji)

    def test_the_same_fields_as_the_opendeck_plugin(self):
        # every kind of setting HubDeck has, the ones of the catalog and some no catalog should hold
        odd = [
            {"key": "a", "label": "A", "type": "text"},
            {"key": "color", "label": "Colour", "type": "text"},
            {"key": "b", "type": "text", "multiline": True, "help": "Several lines."},
            {"key": "c", "label": "C", "type": "number", "min": 0, "max": 10, "step": 0.5},
            {"key": "d", "label": "D", "type": "number"},
            {"key": "e", "label": "E", "type": "select", "options": [["1", "One"], ["2", "Two"], "bad"], "when": ["a", ["x", "y"]]},
            {"key": "f", "label": "F", "type": "named", "what": "obs.scene"},
            {"key": "g", "label": "G", "type": "named", "what": "spotify.playlist"},
            {"key": "h", "label": "H", "type": "somethingNew", "help": 5},
            {"key": "body", "label": "Picture", "type": "picture"},
            {"key": "bodyFit", "label": "Fit", "type": "petFit"},
            {"label": "no key", "type": "text"},
        ] + [{"key": k, "label": k, "type": k} for k in ("target", "hotkey", "profile", "app", "page", "steps", "modes", "midiPort", "audioDevice", "game", "secret", "place")]
        apps = {"installed": [{"name": "Files", "target": "nautilus", "exe": "nautilus"}, {"name": "", "target": " x ", "exe": ""}, "bad"], "recent": [{"exe": "obs", "title": "OBS"}, {"exe": "nautilus", "title": ""}]}
        games = [{"name": "Portal", "target": "steam://rungameid/620"}, {"name": "", "target": "steam://rungameid/620"}]
        lists = {"connected": True, "playlists": [{"name": "Morning", "playlist": "spotify:playlist:1"}]}
        values = [{}, {"a": "x"}, {"a": 1}, {"body": "cat.png"}, {"body": " "}, None]
        script = (
            f"import {{ fieldOf, fieldsOf, nestedActions, paramsForLog, pickLists, shownNow, usedNames }} from {json.dumps('file://' + OD_FIELDS)};"
            "import { readFileSync } from 'node:fs';"
            f"const f = (n) => JSON.parse(readFileSync({json.dumps(os.path.join(ROOT, 'test', 'fixtures'))} + '/' + n, 'utf8'));"
            "const desk = f('profile-desk.json'), stream = f('profile-stream.json'), catalog = f('catalog.json');"
            "const given = JSON.parse(process.argv[1]);"
            "const fields = fieldsOf({ params: given.odd });"
            "console.log(JSON.stringify({ catalog: catalog.actions.map((a) => fieldsOf(a)), odd: fields, one: [fieldOf(null), fieldOf({})],"
            " shown: given.values.map((v) => fields.map((x) => shownNow(x, v))), nested: nestedActions(catalog, new Set(['core.timer'])),"
            " used: usedNames(new Map([[desk.id, desk], [stream.id, stream], ['x', given.extra]]), catalog),"
            " picks: [pickLists(given.apps, given.games, given.lists), pickLists(null, null, null), pickLists({}, 'x', { connected: 'yes' })],"
            " log: [paramsForLog({ token: 's3cret', text: 'x' }), paramsForLog({}), paramsForLog(null)] }));"
        )
        # a profile that uses the typed kinds, also inside a multi action's steps
        extra = {"controls": {
            "keys.0": {"action": "obs.scene", "params": {"scene": " Gaming "}},
            "keys.1": {"action": "core.multi", "params": {"steps": [{"action": "obs.scene", "params": {"scene": "Break"}}, {"action": "core.sound", "params": {"device": "Headset"}}, "bad"]}},
            "keys.2": {"action": "no.such.action", "params": {"scene": "Nowhere"}},
            "keys.3": "bad",
        }}
        theirs = json.loads(node(script, json.dumps({"odd": odd, "values": values, "apps": apps, "games": games, "lists": lists, "extra": extra})).stdout)
        catalog = fixture("catalog.json")
        kinds = {f["kind"] for a in catalog["actions"] for f in fields_of(a)}
        self.assertGreaterEqual(kinds, {"select", "number", "text", "named", "audioDevice", "target", "hotkey", "steps", "app", "midiPort", "profile", "game", "secret", "place", "modes", "page", "picture", "petFit"})
        self.assertEqual([fields_of(a) for a in catalog["actions"]], theirs["catalog"])
        # no setting of the catalog is left as JSON
        self.assertEqual([f["key"] for a in catalog["actions"] for f in fields_of(a) if f["widget"] == "json"], [])
        fields = fields_of({"params": odd})
        self.assertEqual(fields, theirs["odd"])
        self.assertEqual([field_of(None), field_of({})], theirs["one"])
        self.assertEqual([[shown_now(x, v) for x in fields] for v in values], theirs["shown"])
        self.assertEqual(nested_actions(catalog, {"core.timer"}), theirs["nested"])
        profiles = {DESK["id"]: DESK, fixture("profile-stream.json")["id"]: fixture("profile-stream.json"), "x": extra}
        used = used_names(profiles, catalog)
        self.assertEqual(used, theirs["used"])
        self.assertEqual(list(used.keys()), list(theirs["used"].keys()))
        self.assertTrue(any("Gaming" in names for names in used.values()), used)
        self.assertEqual([pick_lists(apps, games, lists), pick_lists(None, None, None), pick_lists({}, "x", {"connected": "yes"})], theirs["picks"])
        self.assertEqual([params_for_log({"token": "s3cret", "text": "x"}), params_for_log({}), params_for_log(None)], theirs["log"])
        self.assertNotIn("s3cret", params_for_log({"token": "s3cret"}))

    def test_a_press_never_asks_a_deck_for_anything(self):
        # On a real Stream Deck get_serial_number() is a USB request. The code that runs at a press
        # (the action, its runs, its form) must not make one: on the owner's Stream Deck XL every key
        # went dead after a press (2026-12-19), and this request at every press was the one thing
        # the plugin sent the deck itself. Elsewhere it is asked once per deck and kept (sc_deck.py).
        plugin = os.path.join(ROOT, "for-streamcontroller", "io_github_catjak_decklink", "decklink")
        for name in ("hubdeck_action.py", "hubdeck_keys.py", "hubdeck_form.py", "hubdeck.py", "hubdeck_lists.py", "hubdeck_fields.py"):
            with open(os.path.join(plugin, name), encoding="utf-8") as f:
                code = "\n".join(line for line in f.read().splitlines() if not line.strip().startswith("#"))
            self.assertNotIn("get_serial_number(", code, name)
            self.assertNotIn(".serial_number()", code, name)
        with open(os.path.join(plugin, "sc_deck.py"), encoding="utf-8") as f:
            code = "\n".join(line for line in f.read().splitlines() if not line.strip().startswith("#"))
        self.assertEqual(code.count("get_serial_number("), 2, "only in _serial(), which asks once per deck")

    def test_picks_and_run_bodies(self):
        self.assertIsNone(pick_of({}))
        self.assertIsNone(pick_of({"control": "keys.1"}))
        self.assertEqual(pick_of({"profile": "p", "control": "keys.1", "action": "x"}), {"type": "binding", "profile": "p", "control": "keys.1"})
        self.assertEqual(pick_of({"action": "core.media", "params": {"op": "next"}}), {"type": "action", "action": "core.media", "params": {"op": "next"}})
        self.assertEqual(run_body({"type": "binding", "profile": "p", "control": "dial"}, "turn", -3), {"profile": "p", "control": "dial", "kind": "turn", "value": -3})
        self.assertEqual(run_body({"type": "action", "action": "a", "params": {}}, "up"), {"action": "a", "params": {}, "kind": "up"})
        self.assertEqual(parse_control("h3/mix/keys.14:double"), {"hub": 3, "page": "mix", "kind": "keys", "index": 14, "gesture": "double"})
        self.assertEqual(look_of({"icon": "play", "name": "Media"}, {"look": {"bg": "#000"}}), {"bg": "#000", "icon": "play", "label": "Media"})

    def test_deck_link_actions_are_known_by_their_id(self):
        self.assertTrue(is_deck_link_action(HUBDECK_ACTION))
        self.assertFalse(is_deck_link_action("core.media"))
        self.assertFalse(is_deck_link_action(None))
        self.assertLess(version_tuple("0.3.0"), version_tuple(NEEDS_HUBDECK_HALF))
        self.assertEqual(version_tuple("1.5.0-beta.16"), (1, 5, 0))

    def test_streamcontroller_versions_with_their_betas(self):
        with open(os.path.join(ROOT, "for-streamcontroller", "io_github_catjak_decklink", "manifest.json"), encoding="utf-8") as f:
            manifest = json.load(f)
        needs = manifest["minimum-app-version"]
        self.assertEqual((needs, manifest["app-version"]), ("1.5.0-beta.16", "1.5.0-beta.16"))
        self.assertTrue(app_at_least("1.5.0-beta.16", needs))
        for newer in ["1.5.0-beta.17", "1.5.0-rc.1", "1.5.0", "1.5.1", "2.0.0"]:
            self.assertTrue(app_at_least(newer, needs), newer)
        for older in ["1.5.0-beta.10", "1.5.0-alpha.20", "1.4.11", "1.4.11-beta.3"]:
            self.assertFalse(app_at_least(older, needs), older)
        # the same answers as HubDeck's plugin gives (lib/streamcontroller-side.mjs `appAtLeast`)
        versions = ["1.5.0-beta.16", "1.5.0-beta.10", "1.5.0", "1.4.11", "1.5.0-rc.1", "2.0.0"]
        script = f"import {{ SC_APP_NEEDS, appAtLeast }} from {json.dumps('file://' + os.path.join(HD_HALF, 'lib', 'streamcontroller-side.mjs'))}; console.log(JSON.stringify({{ needs: SC_APP_NEEDS, answers: {json.dumps(versions)}.map((v) => appAtLeast(v, {json.dumps(needs)})) }}));"
        theirs = json.loads(node(script).stdout)
        self.assertEqual(theirs["needs"], needs, "HubDeck's plugin names the same StreamController as the manifest")
        self.assertEqual(theirs["answers"], [app_at_least(v, needs) for v in versions])

    def test_the_status_file_while_streamcontroller_has_turned_the_plugin_off(self):
        scratch = tempfile.mkdtemp(prefix="decklink-off-")
        try:
            path = os.path.join(scratch, "status.json")
            write_json(path, disabled_status("0.4.0", "1.4.11", "app-out-of-date", "1.5.0-beta.16", {"network": True}))
            with open(path, encoding="utf-8") as f:
                status = json.load(f)
            self.assertEqual((status["disabled"], status["app"], status["needs"], status["linked"], status["deck"]), ("app-out-of-date", "1.4.11", "1.5.0-beta.16", False, False))
            self.assertTrue(abs(status["at"] - time.time() * 1000) < 5000)
            self.assertEqual(os.listdir(scratch), ["status.json"], "no file of its own is left behind")
            # HubDeck's plugin reads it as "StreamController turned it off" (lib/streamcontroller-side.mjs)
            script = (
                f"import {{ lookAtStreamController }} from {json.dumps('file://' + os.path.join(HD_HALF, 'lib', 'streamcontroller-side.mjs'))};"
                f"import {{ APPS }} from {json.dumps('file://' + os.path.join(HD_HALF, 'lib', 'words.mjs'))};"
                f"const side = await lookAtStreamController({{ folders: [{json.dumps(scratch)}], proc: null }});"
                "console.log(JSON.stringify({ side, status: APPS.streamcontroller.statusOf({ version: '0.4.0', linked: false, side }) }));"
            )
            plugin = os.path.join(scratch, "plugins", "io_github_catjak_decklink")
            os.makedirs(plugin)
            with open(os.path.join(plugin, "manifest.json"), "w", encoding="utf-8") as f:
                json.dump({"version": "0.4.0"}, f)
            write_json(os.path.join(plugin, "status.json"), status | {"at": int(time.time() * 1000)})
            seen = json.loads(node(script).stdout)
            self.assertEqual((seen["side"]["running"], seen["side"]["disabled"]), ("plugin", "app-out-of-date"))
            self.assertEqual(seen["status"]["code"], "app-old")
            self.assertIn("StreamController 1.4.11 turned Deck Link's plugin off: Deck Link needs StreamController 1.5.0-beta.16 or later. Update it (flatpak update com.core447.StreamController)", seen["status"]["text"])
        finally:
            shutil.rmtree(scratch, ignore_errors=True)


class HubDeckClientTest(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.mkdtemp(prefix="decklink-sc-")
        self.data = os.path.join(self.scratch, "dev.hubdeck.app")
        self.api = FakeHubDeck(self.data).start()
        self.log = Lines()
        self.hd = HubDeck(env={"DECKLINK_HUBDECK_FOLDER": self.data}, log=self.log)

    def tearDown(self):
        self.api.stop()
        shutil.rmtree(self.scratch, ignore_errors=True)

    def test_where_hubdeck_keeps_its_data(self):
        home = "/home/u"
        self.assertEqual(default_folders(env={}, platform="linux", home=home), ["/home/u/.local/share/dev.hubdeck.app"])
        # StreamController's Flatpak sets XDG_DATA_HOME to a folder of its own; HubDeck's is still tried
        flat = default_folders(env={"XDG_DATA_HOME": "/home/u/.var/app/com.core447.StreamController/data"}, platform="linux", home=home)
        self.assertEqual(flat, ["/home/u/.var/app/com.core447.StreamController/data/dev.hubdeck.app", "/home/u/.local/share/dev.hubdeck.app"])
        self.assertEqual(default_folders(env={"APPDATA": "C:\\U"}, platform="win32", home=home), [os.path.join("C:\\U", "dev.hubdeck.app")])
        self.assertEqual(HubDeck(folder="/x", env={"DECKLINK_HUBDECK_FOLDER": "/y"}).candidates(), ["/x"])

    def test_catalog_lists_and_runs(self):
        self.assertEqual(len(self.hd.catalog()["actions"]), len(fixture("catalog.json")["actions"]))
        self.assertEqual(self.hd.run_state(), "on")
        self.hd.run({"profile": DESK["id"], "control": "keys.1", "kind": "down"})
        with self.assertRaises(HubDeckError) as e:
            self.hd.run({"profile": DESK["id"], "control": "keys.99", "kind": "down"})
        self.assertEqual(e.exception.kind, "refused")
        self.assertEqual(self.log.count("HubDeck found in"), 1)
        for r in self.api.requests:
            self.assertEqual(r["authorization"], f"Bearer {self.api.token}")

    def test_hubdeck_quits_and_comes_back_on_another_port(self):
        back = []
        self.hd.on_back = lambda: back.append(True)
        self.hd.state()
        self.api.stop()
        for _ in range(3):
            with self.assertRaises(HubDeckError) as e:
                self.hd.state()
            self.assertEqual(e.exception.kind, "not-running")
            self.assertIn(e.exception.kind, UNREACHABLE)
        self.assertEqual(self.log.count("HubDeck is not running"), 1, self.log.lines)
        self.api.restart()
        self.hd.state()
        self.assertEqual(self.log.count("HubDeck answers again"), 1)
        self.assertEqual(back, [True])

    def sockets(self, tcp=(), tcp6=()):
        """Linux's lists of sockets (/proc/net/tcp, tcp6): `(address, state, uid)` on the port of the stand-in for HubDeck."""
        folder = os.path.join(self.scratch, "net")
        os.makedirs(folder, exist_ok=True)
        head = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode"
        for name, rows in (("tcp", tcp), ("tcp6", tcp6)):
            lines = [head, "   0: 0100007F:0016 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 355764 1 0000000063545096 100 0 0 10 0"]
            for address, state, uid in rows:
                lines.append(f"   1: {address}:{self.api.port:04X} {'0' * len(address)}:0000 {state} 00000000:00000000 00:00000000 00000000 {uid:5}        0 357645 1 0000000062011c3c 100 0 0 10 0")
            with open(os.path.join(folder, name), "w", encoding="ascii") as f:
                f.write("\n".join(lines) + "\n")
        return folder

    @unittest.skipUnless(sys.platform == "linux" and sys.byteorder == "little", "the addresses below are as a little-endian Linux lists them")
    def test_nothing_is_sent_to_another_user_on_hubdeck_s_port(self):
        me, other, sandbox = os.getuid(), os.getuid() + 1, 65534
        local, every, local6, every6, elsewhere = "0100007F", "00000000", "0000000000000000FFFF00000100007F", "0" * 32, "0200007F"
        sent_to = lambda **rows: not hubdeck.another_user_listens(self.api.port, self.sockets(**rows))  # noqa: E731
        for address in (local, every):
            self.assertTrue(sent_to(tcp=[(address, "0A", me)]))
            self.assertFalse(sent_to(tcp=[(address, "0A", other)]))
            self.assertFalse(sent_to(tcp=[(address, "0A", sandbox)]))
        for address in (local6, every6):
            self.assertTrue(sent_to(tcp6=[(address, "0A", me)]))
            self.assertFalse(sent_to(tcp6=[(address, "0A", other)]))
        # nothing listens; a connection, not a listener; a listener that hears nothing from 127.0.0.1
        self.assertTrue(sent_to())
        self.assertTrue(sent_to(tcp=[(local, "01", other), (elsewhere, "0A", other)]))
        self.assertFalse(hubdeck.another_user_listens(self.api.port, os.path.join(self.scratch, "no such folder")))

        hd = HubDeck(env={"DECKLINK_HUBDECK_FOLDER": self.data}, log=self.log, sockets=self.sockets(tcp=[(local, "0A", me)]))
        hd.state()
        asked = len(self.api.requests)
        self.sockets(tcp=[(local, "0A", other)])
        for _ in range(3):
            with self.assertRaises(HubDeckError) as e:
                hd.run({"action": "core.media", "params": {}, "kind": "down"})
            self.assertEqual(e.exception.kind, "not-running")
        self.assertEqual(len(self.api.requests), asked, "nothing reached the other user's program")
        self.assertTrue(hd.away())
        self.assertEqual(self.log.count(f"Port {self.api.port}, where it was, belongs to another user of this computer: nothing is sent to it."), 1, self.log.lines)
        self.sockets(tcp=[(local, "0A", me)])
        hd.state()
        self.assertEqual(self.log.count("HubDeck answers again"), 1)

    def test_a_wrong_token_and_a_hubdeck_without_run(self):
        self.api.token = "another-token-of-another-hubdeck"
        with self.assertRaises(HubDeckError) as e:
            self.hd.state()
        self.assertEqual(e.exception.kind, "token")
        self.api.write_files()
        self.hd.state()
        self.api.mode = "no-run"
        self.assertEqual(self.hd.run_state(), "none")
        with self.assertRaises(HubDeckError) as e:
            self.hd.run({"action": "core.media", "params": {}, "kind": "down"})
        self.assertEqual(e.exception.kind, "no-run")
        for line in self.log.lines:
            self.assertNotIn(self.api.token, line)
            self.assertNotIn("fake-token", line)

    def test_run_switched_off_in_hubdeck(self):
        self.assertEqual(self.hd.run_state(), "on")
        self.api.mode = "off"
        self.assertEqual(self.hd.run_state(), "off")
        with self.assertRaises(HubDeckError) as e:
            self.hd.run({"profile": DESK["id"], "control": "keys.1", "kind": "down"})
        self.assertEqual(e.exception.kind, "run-off")
        # the message names the switch and where it is
        self.assertIn(RUN_SWITCH, str(e.exception))
        self.assertIn("Settings > Plugins", str(e.exception))
        # nothing but the empty asks of `run_state` got as far as running
        self.assertEqual([r for r in self.api.runs if r], [])
        self.api.mode = "no-run"
        self.assertEqual(self.hd.run_state(), "none")
        self.api.mode = "run"
        self.hd.run({"profile": DESK["id"], "control": "keys.1", "kind": "down"})

    def test_whether_hubdeck_answered_last(self):
        fresh = HubDeck(folder=self.api.folder)
        self.assertFalse(fresh.away(), "nothing is known before the first request")
        self.assertEqual(self.hd.run_state(), "on")
        self.assertFalse(self.hd.away())
        self.api.stop()
        with self.assertRaises(HubDeckError) as e:
            self.hd.catalog()
        self.assertIn(e.exception.kind, UNREACHABLE)
        self.assertTrue(self.hd.away(), "open settings ask for the lists again and say so")
        self.api.start()
        self.hd.catalog()
        self.assertFalse(self.hd.away())

    def test_programs_games_and_pictures(self):
        self.assertEqual([i["name"] for i in self.hd.apps()["installed"]], ["LibreOffice Writer", "UXTerm"])
        self.assertEqual(self.hd.games()[0]["target"], "steam://rungameid/730")
        self.assertEqual(self.hd.playlists(), {"connected": False, "playlists": []})
        self.assertEqual(self.hd.add_image({"base64": TINY_PNG}), "given-1.png")
        self.assertEqual(self.hd.add_image({"svg": "<svg xmlns='http://www.w3.org/2000/svg'/>"}), "given-2.svg")
        with self.assertRaises(HubDeckError) as e:
            self.hd.add_image({"base64": "bm90IGEgcGljdHVyZQ=="})
        self.assertEqual(e.exception.kind, "refused")
        self.assertEqual(str(e.exception), "not a picture")

    def test_no_folder(self):
        hd = HubDeck(env={"DECKLINK_HUBDECK_FOLDER": os.path.join(self.scratch, "nothing")}, log=self.log)
        with self.assertRaises(HubDeckError) as e:
            hd.catalog()
        self.assertEqual(e.exception.kind, "no-folder")

    def test_flatpak_sandbox_hints(self):
        info = os.path.join(self.scratch, "flatpak-info")
        with open(info, "w", encoding="utf-8") as f:
            f.write("[Application]\nname=com.core447.StreamController\n\n[Context]\nshared=ipc;\nfilesystems=home;\n")
        seen = flatpak.flatpak_info(info)
        self.assertEqual(seen, {"app": "com.core447.StreamController", "network": False, "filesystems": ["home"]})
        self.assertIn(flatpak.NETWORK_COMMAND, flatpak.hint(seen, "not-running"))
        self.assertIn(flatpak.FOLDER_COMMAND, flatpak.hint({**seen, "network": True}, "no-folder"))
        self.assertIsNone(flatpak.hint(None, "not-running"))
        self.assertIsNone(flatpak.flatpak_info(os.path.join(self.scratch, "none")))


class KeyRunsTest(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.mkdtemp(prefix="decklink-sc-")
        self.api = FakeHubDeck(os.path.join(self.scratch, "dev.hubdeck.app")).start()
        self.log = Lines()
        self.hd = HubDeck(env={"DECKLINK_HUBDECK_FOLDER": self.api.folder}, log=self.log)
        self.service = HubDeckService(self.hd, self.log)
        self.settings = {}
        self.alerts = []
        self.own = False
        self.runs = KeyRuns(self.service, "Key 3", lambda: self.settings, lambda: self.alerts.append(True), own_deck=lambda: self.own, log=self.log)

    def tearDown(self):
        self.runs.stop()
        self.api.stop()
        shutil.rmtree(self.scratch, ignore_errors=True)

    def test_hold_and_release_go_out_in_order(self):
        self.settings = {"profile": DESK["id"], "control": "keys.1"}
        self.runs.down()
        self.runs.up()
        self.runs.wait()
        self.assertEqual([r["kind"] for r in self.api.runs], ["down", "up"])
        self.assertEqual(self.api.runs[0], {"profile": DESK["id"], "control": "keys.1", "kind": "down"})

    def test_a_release_follows_only_a_push_hubdeck_took(self):
        self.settings = {"profile": DESK["id"], "control": "keys.99"}
        self.runs.down()
        self.runs.up()
        self.runs.down()
        self.runs.up()
        self.runs.wait()
        self.assertEqual([r["kind"] for r in self.api.runs], ["down", "down"])
        self.assertEqual(len(self.alerts), 2)
        self.assertEqual(self.log.count("failed"), 1, self.log.lines)

    def test_a_page_the_deck_does_not_have_and_a_system_monitor_s_values_are_refused(self):
        def press(settings, turn=None):
            """(how many alerts, what was logged) of one press or turn."""
            alerts, lines = len(self.alerts), len(self.log.lines)
            self.settings = settings
            if turn:
                self.runs.turn(turn)
            else:
                self.runs.down()
                self.runs.up()
            self.runs.wait()
            return len(self.alerts) - alerts, " | ".join(line for line in self.log.lines[lines:] if "failed" in line)

        tools = {"action": "core.page", "params": {"page": "tools"}}
        stored = {"profile": DESK["id"], "control": "keys.13"}
        self.assertEqual(press(tools), (0, ""), "the deck shows the desk, which has the page")
        self.assertEqual(press(stored), (0, ""))
        # another profile on the deck: refused, also as a control stored in the profile that has the page
        self.api.index["active"] = self.api.stream
        for settings in (tools, stored):
            alerts, line = press(settings)
            self.assertEqual(alerts, 1)
            self.assertRegex(line, r'^Key 3: .* \(down\) failed: no page "tools" in the active profile$')
        self.api.index["active"] = self.api.desk
        # a system monitor shows its values on a control of the deck only; a press that opens the system's one runs anywhere
        reason = "failed: core.monitor shows its values on its own control: run it as a control of a profile the deck shows"
        opens = {"action": "core.monitor", "params": {"press": "open"}, "inputs": ["press", "turn"]}
        alerts, line = press({"action": "core.monitor", "params": {"press": "next"}})
        self.assertEqual((alerts, line[-len(reason):]), (1, reason))
        self.assertEqual(press(opens), (0, ""))
        alerts, line = press(opens, turn=1)
        self.assertEqual((alerts, line[-len(reason):]), (1, reason))
        self.api.profiles[DESK["id"]]["controls"]["keys.3"] = {"action": "core.monitor", "params": {"press": "next"}, "look": {}}
        self.assertEqual(press({"profile": DESK["id"], "control": "keys.3"}), (0, ""), "a control of the profile on the deck")

    def test_a_key_streamcontroller_tells_no_release_of_is_let_go_of(self):
        # its page left the deck, the deck was locked or its screensaver came while the key was held
        self.settings = {"profile": DESK["id"], "control": "keys.1"}
        held = [True]
        with mock.patch.object(hubdeck_keys, "HELD_CHECK_S", 0.05):
            runs = KeyRuns(self.service, "Key 6", lambda: self.settings, lambda: None, log=self.log, held=lambda: held[0])
            runs.down()
            time.sleep(0.4)
            self.assertEqual([r["kind"] for r in self.api.runs], ["down"], "held as long as the key is down")
            held[0] = False
            until(lambda: len(self.api.runs) == 2, "the release")
            runs.up()
            runs.wait()
            self.assertEqual([r["kind"] for r in self.api.runs], ["down", "up"], "let go of once")
            runs.stop()

    def test_a_release_that_comes_before_its_push(self):
        # a key with several actions: StreamController runs each event on a thread of its own, the
        # push waits there for the action before this one, and the release does not
        self.settings = {"profile": DESK["id"], "control": "keys.1"}
        runs = KeyRuns(self.service, "Key 6", lambda: self.settings, lambda: None, log=self.log, held=lambda: False)
        runs.up()
        runs.down()
        runs.wait()
        self.assertEqual([r["kind"] for r in self.api.runs], ["down", "up"])
        runs.stop()

    def test_a_key_taken_off_the_page_while_held_is_let_go_of(self):
        self.settings = {"profile": DESK["id"], "control": "keys.1"}
        self.runs.down()
        self.runs.stop()
        until(lambda: len(self.api.runs) == 2, "the release")
        self.assertEqual([r["kind"] for r in self.api.runs], ["down", "up"])

    def test_a_key_has_a_thread_only_while_there_is_something_to_do(self):
        # StreamController never tells an action that its deck was unplugged: a thread that waited for
        # ever kept every action of every time the deck was plugged in
        self.settings = {"profile": DESK["id"], "control": "keys.1"}
        working = lambda: [t for t in threading.enumerate() if t.name == "DeckLinkRuns"]  # noqa: E731
        with mock.patch.object(hubdeck_keys, "IDLE_S", 0.05), mock.patch.object(hubdeck_keys, "HELD_CHECK_S", 0.05):
            until(lambda: not working(), "threads of earlier tests", timeout=10)
            held = [True]
            runs = KeyRuns(self.service, "Key 6", lambda: self.settings, lambda: None, log=self.log, held=lambda: held[0])
            self.assertEqual(working(), [])
            runs.down()
            time.sleep(0.3)
            self.assertEqual(len(working()), 1, "it is there as long as the key is held")
            runs.up()
            until(lambda: not working(), "the end of the thread")
            # and the next press goes out as the first did
            runs.down()
            held[0] = False
            until(lambda: len(self.api.runs) == 4, "the second press and its release")
            self.assertEqual([r["kind"] for r in self.api.runs], ["down", "up", "down", "up"])
            until(lambda: not working(), "the end of the second thread")
            gone = weakref.ref(runs)
            del runs
            gc.collect()
            self.assertIsNone(gone())

    def test_a_push_hubdeck_answers_too_late_is_released(self):
        # HubDeck runs it all the same, once its turn comes
        self.settings = {"profile": DESK["id"], "control": "keys.1"}
        sent = []

        def run(body):
            sent.append(body["kind"])
            if body["kind"] == "down":
                raise HubDeckError("timeout", "HubDeck did not answer within 4 s.")

        with mock.patch.object(self.hd, "run", run):
            self.runs.down()
            self.runs.up()
            self.runs.wait()
        self.assertEqual(sent, ["down", "up"])
        self.assertEqual(self.alerts, [True])

    def test_turns_and_dial_pushes(self):
        self.settings = {"profile": DESK["id"], "control": "dial", "inputs": ["turn", "press"]}
        self.runs.turn(3)
        self.runs.turn(-300)
        self.runs.down()
        self.runs.up()
        self.runs.wait()
        self.assertEqual([(r["kind"], r.get("value")) for r in self.api.runs], [("turn", 3), ("turn", -127), ("down", None), ("up", None)])
        self.settings = {"action": "core.media", "params": {"op": "play"}, "inputs": ["press"]}
        self.runs.turn(2)
        self.runs.wait()
        self.assertEqual(len(self.api.runs), 4)

    def test_nothing_picked(self):
        self.runs.down()
        self.runs.up()
        self.runs.down()
        self.runs.wait()
        self.assertEqual(self.api.runs, [])
        self.assertEqual(len(self.alerts), 2)
        self.assertEqual(self.log.count("nothing picked yet"), 1)

    def test_keys_get_the_drawing_and_the_settings_the_small_png(self):
        for pick in ({"type": "binding", "profile": DESK["id"], "control": "keys.1"}, {"type": "action", "action": "core.media", "params": {}}):
            answer = self.service.preview(pick)
            self.assertEqual((answer["screen"], answer["svg"][:4]), ("key", "<svg"))
            with mock.patch.object(self.service, "_key_pictures") as pictures:
                pictures.png_of.side_effect = lambda given: ("drawn", given)
                self.assertEqual(self.service.key_png(pick), ("drawn", answer))
                pictures.png_of.assert_called_once()
                self.assertEqual(self.service.png(pick), answer["png"])
                pictures.png_of.assert_called_once()

    def test_a_key_of_deck_link_s_deck_that_would_press_itself_is_not_run(self):
        # HubDeck's keys.4 runs Deck Link's action (which presses Deck Link's deck in StreamController)
        self.api.profiles[DESK["id"]]["controls"]["keys.4"] = {"action": HUBDECK_ACTION, "params": {"app": "streamcontroller", "control": "key", "index": 2}, "look": {}}
        self.settings = {"profile": DESK["id"], "control": "keys.4"}
        self.own = True
        for _ in range(3):
            self.runs.down()
            self.runs.up()
        self.runs.wait()
        self.assertEqual(self.api.runs, [])
        self.assertEqual(len(self.alerts), 3)
        self.assertEqual(self.log.count("is HubDeck's Deck Link action, which would press this deck again; not run."), 1, self.log.lines)
        # an action picked from HubDeck's catalog is caught too
        self.settings = {"action": HUBDECK_ACTION, "params": {}}
        self.runs.down()
        self.runs.wait()
        self.assertEqual(self.api.runs, [])
        # on another deck the same key runs: it presses Deck Link's deck, which is no loop
        self.own = False
        self.settings = {"profile": DESK["id"], "control": "keys.4"}
        self.runs.down()
        self.runs.wait()
        self.assertEqual(len(self.api.runs), 1)

    def test_run_switched_off_is_said_once_and_goes_on_by_itself(self):
        self.api.mode = "off"
        self.settings = {"profile": DESK["id"], "control": "keys.1"}
        other = KeyRuns(self.service, "Key 4", lambda: {"action": "core.media", "params": {"command": "next"}}, lambda: self.alerts.append(True), log=self.log)
        for _ in range(3):
            self.runs.down()
            self.runs.up()
            other.down()
            other.up()
        self.runs.wait()
        other.wait()
        self.assertEqual(self.api.runs, [])
        self.assertEqual(len(self.alerts), 6)
        self.assertEqual(self.log.count("HubDeck takes no presses"), 1, self.log.lines)
        self.assertEqual(self.log.count(RUN_SWITCH), 1, self.log.lines)
        self.assertIn("Settings > Plugins, under Advanced", "\n".join(self.log.lines))
        # open settings learn it from the refused press, without asking HubDeck
        self.assertEqual(self.service.refused(), "off")
        self.assertEqual(self.service.lists(fresh=True)["run"], "off")
        self.assertEqual(self.service.run_state(), "off")
        # switched on in HubDeck: the next press goes through and it is said once
        self.api.mode = "run"
        self.assertEqual(self.service.run_state(), "on")
        self.assertIsNone(self.service.refused())
        self.assertEqual(self.service.lists()["run"], "on")
        self.runs.down()
        self.runs.up()
        self.runs.wait()
        self.assertEqual([r["kind"] for r in self.api.runs if r], ["down", "up"])
        self.assertEqual(self.log.count("presses go through again"), 1, self.log.lines)
        other.stop()

    def test_an_action_s_settings_are_never_in_the_log(self):
        debug = Lines()
        runs = KeyRuns(self.service, "Key 5", lambda: {"action": "core.live", "params": {"secret": "tok-9f3a-very-secret", "source": "none"}}, lambda: None, log=self.log, debug=debug)
        runs.down()
        runs.up()
        runs.wait()
        runs.stop()
        self.assertTrue(any("settings secret, source" in line for line in debug.lines), debug.lines)
        for line in debug.lines + self.log.lines:
            self.assertNotIn("tok-9f3a-very-secret", line)

    def test_programs_and_games_to_pick_from(self):
        picks = self.service.pick_lists()
        self.assertEqual(picks["programs"][0], {"value": "libreoffice --writer", "label": "LibreOffice Writer"})
        self.assertEqual(picks["apps"][0], {"value": "spotify", "label": "spotify (Spotify)"})
        self.assertEqual(picks["games"], [{"value": "steam://rungameid/730", "label": "Counter-Strike 2"}])
        self.assertEqual(picks["playlists"], [])
        self.assertFalse(picks["playlistsConnected"])
        asked = len(self.api.requests)
        self.assertEqual(self.service.pick_lists(), picks)
        self.assertEqual(len(self.api.requests), asked)
        # HubDeck away: empty lists, the fields are typed then
        self.api.stop()
        away = self.service.pick_lists(fresh=True)
        self.assertEqual([away[k] for k in ("programs", "apps", "games", "playlists")], [[], [], [], []])

    def test_spotify_s_playlists_are_asked_for_only_when_wanted(self):
        # HubDeck answers nothing else, a press neither, while it asks Spotify for them (up to 6 s)
        self.api.playlists = {"connected": True, "playlists": [{"name": "Morning", "playlist": "spotify:playlist:1"}]}
        asked = lambda: [r["path"] for r in self.api.requests].count("/api/spotify/playlists")  # noqa: E731
        self.service.lists()
        self.service.pick_lists()
        self.service.pick_lists(fresh=True)
        self.assertEqual(asked(), 0)
        morning = [{"value": "spotify:playlist:1", "label": "Morning"}]
        self.assertEqual(self.service.playlists()["playlists"], morning)
        self.assertEqual(self.service.playlists()["games"][0]["label"], "Counter-Strike 2")
        self.assertEqual(self.service.pick_lists()["playlists"], morning, "kept beside the other lists")
        self.assertEqual(asked(), 1)
        # Refresh in the settings
        self.service.forget()
        self.assertEqual(self.service.more()["playlists"], [])
        self.service.playlists()
        self.assertEqual(asked(), 2)

    def test_the_lists_for_the_settings(self):
        lists = self.service.lists()
        self.assertTrue(lists["ok"])
        self.assertTrue(lists["hasRun"])
        self.assertEqual(lists["run"], "on")
        item = next(i for g in lists["actions"]["groups"] for i in g["items"] if i["action"] == "core.launch")
        self.assertEqual([f["widget"] for f in item["fields"]], [f["widget"] for f in fields_of(next(a for a in fixture("catalog.json")["actions"] if a["id"] == "core.launch"))])
        self.assertTrue(lists["choices"]["specialKeys"])
        self.assertTrue(lists["choices"]["steps"])
        self.assertEqual(lists["folder"], self.api.folder)
        self.assertTrue(any(g["title"] == "Everyday desk" for g in lists["bindings"]["groups"]))
        self.api.stop()
        self.service.forget()
        lists = self.service.lists(fresh=True)
        self.assertFalse(lists["ok"])
        self.assertEqual(lists["problem"], "not-running")
        self.assertEqual(lists["looked"], [self.api.folder])


def why_not_draw():
    try:
        key_picture._Drawer()
    except Exception as e:  # noqa: BLE001
        return f"librsvg cannot be used by this Python: {e}"
    return ""


CANNOT_DRAW = why_not_draw()


class KeyPicturesTest(unittest.TestCase):
    """HubDeck's picture on StreamController's keys: its drawing, else HubDeck's own PNG."""

    KEY = fixture("answers.json")["previewLook"]["answer"]
    PNG = base64.b64decode(KEY["png"])

    def test_without_librsvg_keys_get_hubdeck_s_png_and_it_is_said_once(self):
        log = Lines()
        pictures = KeyPictures(log)
        with mock.patch.object(key_picture, "_Drawer", side_effect=ValueError("Namespace Rsvg not available")) as drawer:
            for _ in range(3):
                self.assertEqual(pictures.png_of(self.KEY), self.PNG)
        self.assertEqual(drawer.call_count, 1)
        self.assertEqual(len(log.lines), 1, log.lines)
        self.assertIn("Namespace Rsvg not available", log.lines[0])
        self.assertIn("librsvg is missing", log.lines[0])

    def test_what_is_missing_is_said_at_the_start_and_once(self):
        # without python3-gi-cairo everything loads, and only drawing fails
        for error, missing in (
            (KeyError("could not find foreign type Context"), "python3-gi-cairo"),
            (TypeError("Couldn't find foreign struct converter for 'cairo.Context'"), "python3-gi-cairo"),
            (ModuleNotFoundError("No module named 'cairo'"), "(the package python3-cairo)"),
            (OSError("libfontconfig.so.1: cannot open shared object file"), "libfontconfig.so.1"),
        ):
            log = Lines()
            pictures = KeyPictures(log)
            with mock.patch.object(key_picture, "_Drawer") as drawer:
                drawer.return_value.draw.side_effect = error
                pictures.try_drawing()
                until(lambda: log.lines, "a line in the log before any key is drawn")
                # the keys of a page all at once
                keys = [threading.Thread(target=pictures.png_of, args=(self.KEY,)) for _ in range(8)]
                for key in keys:
                    key.start()
                for key in keys:
                    key.join()
                self.assertEqual(pictures.png_of(self.KEY), self.PNG)
            self.assertEqual(len(log.lines), 1, log.lines)
            self.assertIn("Keys show HubDeck's own pictures, 72 x 72", log.lines[0])
            self.assertIn(missing, log.lines[0])

    def test_what_is_drawn_and_what_is_not(self):
        drawn = []

        class Drawer:
            off = 0.0
            label_off = 0.1

            def draw(self, svg, size):
                drawn.append((svg, size))
                if "broken" in svg:
                    raise ValueError("XML parse error")
                return f"drawn at {size}"

            def difference(self, surface, png):
                assert (surface, png) == ("drawn at 72", KeyPicturesTest.PNG), surface
                return self.off

            def label_difference(self, surface, svg, png):
                assert (surface, png) == ("drawn at 72", KeyPicturesTest.PNG), surface
                return self.label_off

        said, debug = Lines(), Lines()
        pictures = KeyPictures(said, debug)
        sharp = f"drawn at {key_picture.SIZE}"
        with mock.patch.object(key_picture, "_Drawer", Drawer), mock.patch.object(key_picture, "png_bytes", lambda surface: surface):
            self.assertEqual(pictures.png_of(self.KEY), sharp)
            self.assertEqual(drawn, [(key_picture.TRIAL, key_picture.KEY), (self.KEY["svg"], key_picture.KEY), (self.KEY["svg"], key_picture.SIZE)])
            # a drawing librsvg cannot read; the next key is drawn all the same
            self.assertEqual(pictures.png_of({**self.KEY, "svg": "<svg broken"}), self.PNG)
            self.assertIn("XML parse error", debug.lines[-1])
            self.assertEqual(pictures.png_of({**self.KEY, "svg": "<svg another"}), sharp)
            # one it draws without a part of it: not the picture HubDeck shows
            with mock.patch.object(Drawer, "off", 60.0):
                self.assertEqual(pictures.png_of({**self.KEY, "svg": "<svg without a part"}), self.PNG)
            self.assertIn("differently", debug.lines[-1])
            # one with other words, or the same in another font
            with mock.patch.object(Drawer, "label_off", 0.9):
                self.assertEqual(pictures.png_of({**self.KEY, "svg": "<svg other words"}), self.PNG)
            self.assertIn("its label comes out differently", debug.lines[-1])
            # what was drawn once is kept, and that a drawing cannot be used here
            drawn.clear()
            self.assertEqual([pictures.png_of({**self.KEY, "svg": svg}) for svg in (self.KEY["svg"], "<svg other words", "<svg broken")], [sharp, self.PNG, self.PNG])
            # the dial's picture is large already; a HubDeck that sends no drawing
            drawn.clear()
            self.assertEqual(pictures.png_of({**self.KEY, "screen": "dial"}), self.PNG)
            self.assertEqual(pictures.png_of({"screen": "key", "png": self.KEY["png"]}), self.PNG)
            self.assertEqual(drawn, [])
        self.assertEqual(said.lines, [])

    def test_kept_pictures_have_a_limit(self):
        kept = key_picture.Kept(size=10)
        for name in "abc":
            kept.put(name, name.encode() * 4)
        self.assertEqual([kept.get(name) for name in "abc"], [None, b"bbbb", b"cccc"])
        # the one used last stays; one put again counts once
        kept.get("b")
        kept.put("b", b"BBBB")
        kept.put("d", b"dddd")
        self.assertEqual([kept.get(name) for name in "bcd"], [b"BBBB", None, b"dddd"])
        kept.put("large", b"x" * 11)
        self.assertEqual([kept.get(name) for name in ("b", "d", "large")], [None, None, None])

    def test_an_emoji_in_a_label_keeps_its_colours(self):
        # librsvg fills letters with one colour: such a key gets HubDeck's PNG. An emoji that stands
        # as the icon is drawn as a picture of its own.
        icon = '<text x="36" y="33.8" font-size="27.6" text-anchor="middle" font-family="Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji">🔥</text>'
        labelled = lambda text: self.KEY["svg"].replace(">Page<", f">{text}<")  # noqa: E731
        for text in ("Page 🎵", "🎤", "Like ❤️", "Like ❤", "Done ✔", "⏸ Pause", "🇵🇱", "&lt;🔥&gt;"):
            self.assertTrue(key_picture.emoji_in_words(labelled(text)), text)
        for text in ("Page", "Żółć", "日本語", "Up ↑ →", "50 €", "© 2026", "&lt;a&gt; #1"):
            self.assertFalse(key_picture.emoji_in_words(labelled(text)), text)
        self.assertFalse(key_picture.emoji_in_words(self.KEY["svg"].replace("<text", icon + "<text")))
        debug = Lines()
        pictures = KeyPictures(Lines(), debug)
        with mock.patch.object(key_picture, "_Drawer") as drawer:
            self.assertEqual(pictures.png_of({**self.KEY, "svg": labelled("Page 🎵")}), self.PNG)
        drawer.assert_not_called()
        self.assertIn("an emoji in its label", debug.lines[0])

    @unittest.skipIf(CANNOT_DRAW, CANNOT_DRAW)
    def test_a_label_that_comes_out_wrong_is_noticed(self):
        # letters are a small part of a picture: over all of it, other words were near enough
        debug = Lines()
        for name, was in (("previewLook", "Page"), ("previewBinding", "Tools page")):
            pictures = KeyPictures(Lines(), debug)
            answer = fixture("answers.json")[name]["answer"]
            png = base64.b64decode(answer["png"])
            for wrong in (">Stage<", ">Volume<", f' visibility="hidden">{was}<'):
                debug.lines.clear()
                self.assertEqual(pictures.png_of({**answer, "svg": answer["svg"].replace(f">{was}<", wrong)}), png, (was, wrong))
                self.assertIn("its label comes out differently", debug.lines[0])
            debug.lines.clear()
            self.assertNotEqual(pictures.png_of(answer), png)
            self.assertEqual(debug.lines, [])

    @unittest.skipIf(CANNOT_DRAW, CANNOT_DRAW)
    def test_librsvg_draws_hubdeck_s_keys(self):
        debug = Lines()
        pictures = KeyPictures(Lines(), debug)
        for name in ("previewLook", "previewBinding"):
            png = pictures.png_of(fixture("answers.json")[name]["answer"])
            self.assertEqual(debug.lines, [])
            self.assertEqual(struct.unpack(">II", png[16:24]), (key_picture.SIZE, key_picture.SIZE))
        # a picture that is missing in the drawing here is noticed
        without = re.sub(r"<text.*</text>", '<rect x="6" y="6" width="60" height="60" fill="#fff"/>', self.KEY["svg"])
        self.assertNotEqual(without, self.KEY["svg"])
        self.assertEqual(pictures.png_of({**self.KEY, "svg": without}), self.PNG)
        self.assertIn("differently", debug.lines[0])


class InStreamControllerTest(unittest.TestCase):
    """The plugin's files that need StreamController, with stand-ins for it (standin_app.py)."""

    def setUp(self):
        self.app = standin_app.plugin_modules()
        self.gl = standin_app.fresh_globals()
        self.log = Lines()

    def deck(self):
        controller = standin_app.DeckController(self.gl.deck_manager, types.SimpleNamespace(serial_number="xl", key_layout=lambda: (4, 8)))
        self.gl.deck_manager.deck_controller.append(controller)
        return controller

    def plugin(self):
        """The plugin's own object, without what it starts when StreamController makes it."""
        plugin = self.app.main.DeckLink.__new__(self.app.main.DeckLink)
        plugin.actions = weakref.WeakSet()
        plugin.log = self.log
        plugin.debug = lambda line: None
        plugin.service = mock.Mock()
        return plugin

    def action(self, plugin, controller, key="0x0", settings=None):
        """A HubDeck action on a key of a deck, ready as StreamController makes it (Page.py `initialize_actions`)."""
        page = types.SimpleNamespace(settings=settings or {}, get_name=lambda: "Main")
        action = self.app.hubdeck_action.HubDeckAction(deck_controller=controller, page=page, plugin_base=plugin, input_ident=standin_app.Input.Key(key))
        action.on_ready_called = True
        return action

    def service(self, preview):
        """The real service of the plugin's keys, with `preview` as HubDeck's answer to a pick."""
        service = self.app.hubdeck_keys.HubDeckService(types.SimpleNamespace(preview=preview), self.log)
        service._key_pictures = types.SimpleNamespace(png_of=lambda answer: answer)
        return service

    def test_a_page_shown_again_shows_the_last_pictures_at_once(self):
        # StreamController takes the picture off a key each time its page is shown, and asks for it
        plugin, deck = self.plugin(), self.deck()
        answers, asked, may_answer = [b"first"], [], threading.Event()

        def preview(body):
            asked.append(body)
            may_answer.wait(5)
            if isinstance(answers[0], Exception):
                raise answers[0]
            return answers[0]

        plugin.service = self.service(preview)
        plugin.get_asset_path = lambda name: name
        plugin.watch_for_hubdeck = lambda: None
        settings = {"profile": DESK["id"], "control": "keys.1", "label": "Mic"}
        Image = types.SimpleNamespace(open=lambda data: types.SimpleNamespace(load=lambda: None, of=data.getvalue()))
        with mock.patch.object(self.app.hubdeck_action, "Image", Image):
            action = self.action(plugin, deck, settings=settings)
            shown = lambda: [getattr(s, "of", s) for s in action.shown]  # noqa: E731
            idle = lambda: until(lambda: not any(t.name == "DeckLinkPicture" for t in threading.enumerate()), "the last drawing")  # noqa: E731
            action.on_ready()
            self.assertEqual(shown(), [], "nothing is known of it yet")
            may_answer.set()
            until(lambda: shown() == [b"first"], "the picture")
            idle()
            # the page comes back, and HubDeck takes its time: the last picture stands meanwhile
            action.shown.clear()
            asked.clear()
            may_answer.clear()
            answers[0] = b"second"
            for _ in range(5):
                action.on_update()
            self.assertEqual(shown(), [b"first"] * 5)
            may_answer.set()
            until(lambda: shown()[-1] == b"second", "the new picture")
            idle()
            # wanted five times while HubDeck was asked: asked once more, for all of them
            self.assertEqual(len(asked), 2)
            # another action of the same pick, as after a replug
            again = self.action(plugin, self.deck(), settings=settings)
            may_answer.clear()
            again.on_ready()
            self.assertEqual([s.of for s in again.shown], [b"second"])
            # HubDeck is away: a page shown again has its words at once, not the picture of before
            answers[0] = self.app.hubdeck.HubDeckError("not-running", "HubDeck is not running.")
            may_answer.set()
            until(lambda: again.shown[-1] == "key.png", "the words")
            idle()
            action.shown.clear()
            may_answer.clear()
            action.on_update()
            self.assertEqual(shown(), ["key.png"])
            may_answer.set()
            idle()

    def own_deck(self):
        """Deck Link's own deck in StreamController (sc_deck.py)."""
        scratch = tempfile.mkdtemp(prefix="decklink-own-")
        self.addCleanup(shutil.rmtree, scratch, True)
        plugin = types.SimpleNamespace(settings_path=os.path.join(scratch, "settings.json"))
        with mock.patch.object(self.app.sc_deck.ScDeck, "_send_pictures", lambda deck: None):
            deck = self.app.sc_deck.ScDeck(plugin, self.log, lambda line: None)
        deck.add()
        return deck

    def test_streamcontroller_s_rotation_does_not_turn_deck_link_s_deck(self):
        # in its settings from an earlier start, and changed in StreamController's window
        self.gl.settings_manager.decks["decklink-hubdeck"] = {"rotation": 90, "brightness": {"value": 40}}
        deck = self.own_deck()
        for rotation in (0, 90, 180, 270):
            deck.controller.set_rotation(rotation)
            self.assertEqual(deck.controller.deck.key_layout(), (4, 8))
        self.assertEqual(deck.controller.get_deck_settings()["brightness"], {"value": 40})
        self.assertEqual(self.log.count("rotation setting does nothing"), 1, self.log.lines)
        # every key and dial is where HubDeck's controls have it
        side = self.app.deck_side.DeckSide(deck, None, "0.4.0", self.log)
        side._link = link = FakeLink()
        side._slots = [{"control": "key", "index": index, "name": f"Action {index}"} for index in range(32)]
        for index in range(32):
            side._input({"type": "key", "index": index, "down": True})
            self.assertTrue(link.last("pressed")["ok"], index)
        pressed = [(i.identifier.json_identifier, i.events) for i in deck.controller.inputs if i.events]
        self.assertEqual(pressed, [(f"{index % 8}x{index // 8}", [(True,)]) for index in range(32)])

    def test_a_press_that_finds_no_key_is_told_to_hubdeck(self):
        deck = self.own_deck()
        side = self.app.deck_side.DeckSide(deck, None, "0.4.0", self.log)
        side._link = link = FakeLink()
        side._slots = [{"control": "key", "index": 7, "name": "Run Command"}, {"control": "dial", "index": 1, "name": "Volume"}]
        press = lambda: (side._input({"type": "key", "index": 7, "down": True}), side._input({"type": "dial", "index": 1, "event": "down"}), [m["ok"] for m in link.sent[-2:]])[-1]  # noqa: E731
        self.assertEqual(press(), [True, True])
        # StreamController has other keys on the deck than Deck Link gave it
        deck.controller.inputs = [i for i in deck.controller.inputs if i.identifier.json_identifier not in ("7x0", "1")]
        self.assertEqual(press(), [False, False])
        self.assertFalse(deck.press_key(7, True))
        self.assertFalse(deck.dial(1, "turn", 1))
        self.assertEqual(self.log.count("a press of key 8 did nothing"), 1, self.log.lines)

    def test_playlists_are_wanted_when_a_field_for_them_shows(self):
        form = self.app.hubdeck_form
        asked = []
        drawn = form.Form(lambda: None, lambda: None, lambda action: None, None, ask_playlists=lambda: asked.append(True))
        entry = form.Gtk.Entry.return_value
        for param, wanted in (({"key": "playlist", "type": "named", "what": "spotify.playlist"}, [True]), ({"key": "scene", "type": "named", "what": "obs.scene"}, [])):
            entry.reset_mock()
            asked.clear()
            drawn.text_field(self.app.hubdeck_fields.field_of(param), "", lambda *_: None)
            self.assertEqual(asked, [], "a field that is only made may be hidden")
            for connected in entry.connect.call_args_list:
                if connected.args[0] == "map":
                    connected.args[1](entry)
            self.assertEqual(asked, wanted)

    def test_a_drawing_is_tried_when_streamcontroller_starts(self):
        plugin = self.plugin()
        plugin.side = mock.Mock()
        plugin._start_when_ready()
        plugin.service.try_drawing.assert_called_once_with()
        plugin.side.start.assert_called_once_with()

    def test_only_keys_of_a_connected_deck_are_drawn_again(self):
        plugin = self.plugin()
        unplugged, there = self.deck(), self.deck()
        actions = [self.action(plugin, unplugged), self.action(plugin, there)]
        self.gl.deck_manager.deck_controller.remove(unplugged)
        drawn = []
        with mock.patch.object(self.app.hubdeck_action.HubDeckAction, "draw", lambda action: drawn.append(action)):
            plugin.redraw_all()
        self.assertEqual(drawn, [actions[1]])


class LinkTest(unittest.TestCase):
    """The Python side of the link against the HubDeck plugin's own (lib/link.mjs)."""

    def setUp(self):
        self.scratch = tempfile.mkdtemp(prefix="decklink-link-")
        self.folder = os.path.join(self.scratch, "deck-link", "streamcontroller")
        os.makedirs(self.folder)
        script = (
            f"import {{ LinkServer }} from {json.dumps('file://' + os.path.join(HD_HALF, 'lib', 'link.mjs'))};"
            "const server = new LinkServer({ folder: process.argv[1], side: 'streamcontroller', peer: 'StreamController', log: (l) => console.log(JSON.stringify({ log: l })) });"
            "await server.start();"
            "server.on('up', (i) => { console.log(JSON.stringify({ up: i })); server.send({ type: 'hello', version: '0.4.0' }); });"
            "server.on('down', () => console.log(JSON.stringify({ down: true })));"
            "server.on('message', (m) => { console.log(JSON.stringify({ got: m })); server.send({ type: 'echo', m }); });"
            "console.log(JSON.stringify({ port: server.port }));"
            "process.stdin.on('end', async () => { await server.close(); process.exit(0); }); process.stdin.resume();"
        )
        self.server = subprocess.Popen(["node", "--input-type=module", "-e", script, self.folder], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.out = []
        threading.Thread(target=self._read, daemon=True).start()
        until(lambda: any("port" in m for m in self.out), "the link server")

    def _read(self):
        for line in self.server.stdout:
            self.out.append(json.loads(line))

    def tearDown(self):
        self.server.stdin.close()
        self.server.wait(10)
        self.server.stdout.close()
        shutil.rmtree(self.scratch, ignore_errors=True)

    def test_linked_both_ways_and_the_token_never_said(self):
        with open(os.path.join(self.folder, "link.json"), encoding="utf-8") as f:
            token = json.load(f)["token"]
        self.assertEqual(oct(os.stat(os.path.join(self.folder, "link.json")).st_mode & 0o777), "0o600")
        self.assertEqual(link_file(self.scratch), os.path.join(self.folder, "link.json"))
        log = Lines()
        got = []
        ups = []
        client = LinkClient(find=lambda: link_file(self.scratch), log=log, retry=0.2, on_up=ups.append, on_message=got.append)
        client.start()
        until(lambda: client.connected and got, "the link from Python's side")
        self.assertEqual(got[0], {"type": "hello", "version": "0.4.0"})
        client.send({"type": "deck", "keys": 32})
        until(lambda: any(m.get("type") == "echo" for m in got), "the echo")
        self.assertEqual(next(m for m in got if m.get("type") == "echo")["m"], {"type": "deck", "keys": 32})
        client.close()
        until(lambda: any("down" in m for m in self.out), "the server sees the link end")
        for line in log.lines + [json.dumps(m) for m in self.out]:
            self.assertNotIn(token, line)

    def test_opendeck_s_side_cannot_take_streamcontroller_s_place(self):
        log = Lines()
        client = LinkClient(find=lambda: link_file(self.scratch), log=log, retry=0.2, side="opendeck")
        client.start()
        until(lambda: log.count("refused the link") >= 1, "the refusal")
        time.sleep(0.8)
        client.close()
        self.assertFalse(client.connected)
        self.assertEqual(log.count("refused the link"), 1, log.lines)
        self.assertEqual(sum(1 for m in self.out if "log" in m and "refused a link to StreamController" in m["log"]), 1)

    def test_the_proofs(self):
        self.assertEqual(proof("t", "streamcontroller", "n"), node("import { proof } from " + json.dumps("file://" + os.path.join(HD_HALF, "lib", "link.mjs")) + "; console.log(proof('t', 'streamcontroller', 'n'))").stdout.strip())
        self.assertNotEqual(proof("t", "streamcontroller", "n"), proof("t", "opendeck", "n"))


class FakeLink:
    connected = True

    def __init__(self):
        self.sent = []

    def send(self, m):
        self.sent.append(m)

    def last(self, kind):
        return next((m for m in reversed(self.sent) if m.get("type") == kind), None)


class DeckSideTest(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.mkdtemp(prefix="decklink-side-")
        self.data = os.path.join(self.scratch, "dev.hubdeck.app")
        self.api = FakeHubDeck(self.data).start()
        self.log = Lines()
        self.hd = HubDeck(env={"DECKLINK_HUBDECK_FOLDER": self.data}, log=lambda line: None)
        self.deck = StandInDeck(ready=False)
        self.kept = {}
        self.status = os.path.join(self.scratch, "status.json")
        self.side = DeckSide(self.deck, self.hd, "0.4.0", self.log, store=(lambda: self.kept, self.keep), status_file=self.status, young=60, extra_status=lambda: {"daemonOnly": False})
        self.link = FakeLink()
        self.side._link = self.link

    def tearDown(self):
        self.api.stop()
        shutil.rmtree(self.scratch, ignore_errors=True)

    def keep(self, made):
        """What the plugin keeps between starts (in StreamController, its settings)."""
        self.kept.clear()
        self.kept.update(made)

    def install(self, version="0.4.0"):
        folder = os.path.join(self.data, "plugins", "io.github.catjak.decklink.for-hubdeck.sdPlugin")
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump({"UUID": "io.github.catjak.decklink.for-hubdeck", "Version": version, "Actions": []}, f)
        return folder

    def test_hubdeck_s_plugin_missing_old_then_there(self):
        for _ in range(3):
            self.assertIsNone(self.side._link_path())
        self.assertEqual(self.log.count("is not installed"), 1)
        self.install("0.3.0")
        for _ in range(3):
            self.assertIsNone(self.side._link_path())
        self.assertEqual(self.log.count("links to StreamController from version 0.4.0 on"), 1)
        self.assertEqual(self.deck.adds, 0)
        # the newer plugin goes into the same folder: noticed without a restart of StreamController
        self.install("0.4.0")
        self.assertEqual(self.side._link_path(), os.path.join(self.data, "deck-link", "streamcontroller", "link.json"))
        self.assertEqual(self.deck.adds, 1)
        self.assertEqual(self.log.count("HubDeck's Deck Link plugin found in"), 1)
        with open(self.status, encoding="utf-8") as f:
            status = json.load(f)
        self.assertEqual((status["version"], status["app"], status["deck"], status["daemonOnly"]), ("0.4.0", "1.5.0-beta.16", True, False))
        self.assertTrue(abs(status["at"] - time.time() * 1000) < 5000)
        self.assertEqual(status["hubdeck"]["version"], "0.4.0")

    def test_presses_turns_and_letting_go(self):
        self.deck.is_ready = True
        self.deck.put("key", 2, action=RUN_COMMAND)
        self.side.describe()
        self.side._input({"type": "key", "index": 2, "down": True})
        self.assertEqual(self.link.last("pressed"), {"type": "pressed", "control": "key", "index": 2, "ok": True, "name": "Run Command"})
        self.side._input({"type": "key", "index": 5, "down": True})
        self.assertFalse(self.link.last("pressed")["ok"])
        self.side._input({"type": "key", "index": 99, "down": True})
        self.side._input({"type": "dial", "index": 1, "event": "turn", "ticks": 500})
        self.side._input({"type": "dial", "index": 1, "event": "down"})
        self.side._input({"type": "key", "index": 2, "down": False})
        self.assertEqual(self.deck.events, [
            {"event": "key", "index": 2, "down": True},
            {"event": "key", "index": 5, "down": True},
            {"event": "dial", "index": 1, "kind": "turn", "ticks": 127},
            {"event": "dial", "index": 1, "kind": "down", "ticks": 0},
            {"event": "key", "index": 2, "down": False},
        ])
        # the link ends while key 6 and dial 2 are held: both let go, in one line
        self.side.released()
        self.assertEqual(self.deck.events[-2:], [{"event": "dial", "index": 1, "kind": "up", "ticks": 0}, {"event": "key", "index": 5, "down": False}])
        self.assertEqual(self.log.count("let go of Dial 2, Key 6: HubDeck went away while they were held."), 1, self.log.lines)
        self.side.released()
        self.assertEqual(self.log.count("let go of"), 1)

    def test_picks_put_actions_on_the_deck(self):
        self.deck.is_ready = True
        lists = self.side._lists({})
        self.assertEqual([g["title"] for g in lists["set"]["groups"]], ["Main"])
        self.assertEqual(lists["set"]["hidden"]["own"], 1)
        self.assertNotIn("Deck Link", [g["title"] for g in lists["any"]["groups"]])
        source = {"device": "", "profile": "Main", "controller": "Keypad", "position": 0, "action": RUN_COMMAND}
        placed = self.side._place_now({"kind": "set", "source": source})
        self.assertEqual((placed["control"], placed["index"], placed["reused"]), ("key", 0, False))
        self.assertEqual(placed["slot"]["from"]["where"], "Row 1 · key 1")
        self.assertEqual(self.kept["key:0"]["action"], RUN_COMMAND)
        self.assertEqual(self.link.last("slots")["slots"][0]["name"], "Run Command")
        # the same key again is the one already there
        self.assertTrue(self.side._place_now({"kind": "set", "source": source})["reused"])
        # a dial of a page goes on a dial
        dial = self.side._place_now({"kind": "set", "source": {"profile": "Main", "controller": "Encoder", "position": 0, "action": VOLUME}})
        self.assertEqual((dial["control"], dial["index"]), ("dial", 0))
        # any action: on a key, or a dial when it is only for dials, or on the dial a dial control prefers
        self.assertEqual(self.side._place_now({"kind": "any", "action": VOLUME, "prefer": "key"})["control"], "dial")
        change = self.side._place_now({"kind": "any", "action": CHANGE_PAGE, "prefer": "dial"})
        self.assertEqual((change["control"], change["index"]), ("dial", 2))
        # Deck Link's own action, and keys that run it, are never put there
        with self.assertRaises(Exception) as e:
            self.side._place_now({"kind": "any", "action": OWN_ACTION})
        self.assertEqual(e.exception.problem, "gone")
        with self.assertRaises(Exception) as e:
            self.side._place_now({"kind": "set", "source": {"profile": "Main", "controller": "Keypad", "position": 1, "action": OWN_ACTION}})
        self.assertEqual(e.exception.problem, "own")
        with self.assertRaises(Exception) as e:
            self.side._place_now({"kind": "set", "source": {"profile": "Gone", "controller": "Keypad", "position": 0, "action": RUN_COMMAND}})
        self.assertEqual(e.exception.problem, "gone")
        self.assertEqual(self.log.count("put Run Command on key 1"), 1)

    def test_keys_no_hubdeck_control_uses_are_taken_off(self):
        self.deck.is_ready = True
        # keys put there are not taken off within a minute (their HubDeck control may not be saved yet); here at once
        self.side._young = 0
        first = self.side._place_now({"kind": "any", "action": RUN_COMMAND})
        # HubDeck's keys.6 uses key 1; nothing uses the one put next
        self.api.profiles[DESK["id"]]["controls"]["keys.6"] = {"action": HUBDECK_ACTION, "params": {"app": "streamcontroller", "control": "key", "index": first["index"]}, "look": {}}
        second = self.side._place_now({"kind": "any", "action": RUN_COMMAND})
        self.assertEqual((first["index"], second["index"]), (0, 1))
        self.side._place_now({"kind": "any", "action": CHANGE_PAGE})
        self.assertEqual(sorted(self.kept), ["key:0", "key:1"])
        self.assertEqual([s["index"] for s in self.deck.slots() if s["control"] == "key"], [0, 1])
        # an OpenDeck control on the same place does not keep a StreamController key
        self.api.profiles[DESK["id"]]["controls"]["keys.6"]["params"] = {"control": "key", "index": 0}
        self.side._place_now({"kind": "any", "action": CHANGE_PAGE})
        self.assertEqual(list(self.kept), ["key:0"])
        self.assertEqual(self.kept["key:0"]["action"], CHANGE_PAGE)

    def test_a_full_deck(self):
        self.deck.is_ready = True
        for index in range(32):
            self.deck.set("key", index, {"states": {"0": {"actions": [{"id": RUN_COMMAND, "settings": {}}]}}})
        with self.assertRaises(Exception) as e:
            self.side._place_now({"kind": "any", "action": RUN_COMMAND})
        self.assertEqual(e.exception.problem, "full")

    def test_an_action_s_settings_seen_and_changed(self):
        self.deck.is_ready = True
        placed = self.side._place_now({"kind": "any", "action": RUN_COMMAND})
        seen = self.side._inspector({"control": "key", "index": placed["index"]})
        self.assertEqual([f["key"] for f in seen["actions"][0]["fields"]], ["command", "detached"])
        self.assertFalse(seen["copy"])
        changed = self.side._configure({"control": "key", "index": placed["index"], "number": 0, "values": {"command": "xdg-open https://example.org"}})
        self.assertEqual(changed["actions"][0]["settings"], {"command": "xdg-open https://example.org"})

    def test_answers_go_back_with_their_id(self):
        self.deck.is_ready = True
        self.side._request({"type": "list", "id": 7})
        self.assertEqual((self.link.last("lists")["id"], self.link.last("lists")["ok"]), (7, True))
        self.side._request({"type": "place", "id": 8, "kind": "any", "action": "com_gone::Gone"})
        answer = self.link.last("placed")
        self.assertEqual((answer["id"], answer["ok"], answer["problem"]), (8, False, "gone"))

    def test_pictures_go_to_hubdeck_once_each(self):
        self.side.image("key", 3, "data:image/jpeg;base64,AAAA")
        self.side.image("key", 3, "data:image/jpeg;base64,AAAA")
        self.side.image("dial", 0, None)
        self.assertEqual([m for m in self.link.sent if m["type"] == "image"], [
            {"type": "image", "control": "key", "index": 3, "image": "data:image/jpeg;base64,AAAA"},
            {"type": "image", "control": "dial", "index": 0, "image": None},
        ])


class ThreadsTest(unittest.TestCase):
    """What every thread is doing, written when asked (decklink/threads.py)."""

    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="decklink-threads-")
        self.addCleanup(shutil.rmtree, self.folder, True)

    def test_a_thread_that_waits_for_ever_is_shown_where_it_waits(self):
        held = threading.Lock()
        held.acquire()
        self.addCleanup(held.release)

        def waits_for_what_never_comes():
            with held:
                pass

        thread = threading.Thread(target=waits_for_what_never_comes, name="StuckForTheTest", daemon=True)
        thread.start()
        until(lambda: "waits_for_what_never_comes" in threads.listing(), "the stuck thread in the listing")
        text = threads.listing(note="a note")
        self.assertIn("(a note)", text)
        part = text.split("--- StuckForTheTest")[1].split("\n--- ")[0]
        self.assertIn("daemon", part.split("\n")[0])
        self.assertIn("waits_for_what_never_comes", part)
        self.assertIn("with held:", part)
        # the thread that asks is in it too
        self.assertIn("--- MainThread", text)

    def test_asked_with_a_file_and_answered_next_to_it(self):
        said = []
        self.assertFalse(threads.answer(self.folder, log=said.append))
        self.assertEqual(os.listdir(self.folder), [])
        open(os.path.join(self.folder, threads.ASK), "w").close()
        self.assertTrue(threads.answer(self.folder, log=said.append))
        self.assertEqual(os.listdir(self.folder), [threads.LISTING])
        with open(os.path.join(self.folder, threads.LISTING), encoding="utf-8") as f:
            self.assertIn("--- MainThread", f.read())
        self.assertEqual(len(said), 1)
        self.assertIn(threads.LISTING, said[0])
        # asked again: written again
        open(os.path.join(self.folder, threads.ASK), "w").close()
        self.assertTrue(threads.answer(self.folder))
        self.assertEqual(os.listdir(self.folder), [threads.LISTING])

    def test_the_watch_answers_by_itself(self):
        stop = threads.watch(self.folder)
        self.addCleanup(stop.set)
        open(os.path.join(self.folder, threads.ASK), "w").close()
        until(lambda: os.listdir(self.folder) == [threads.LISTING], "the listing", timeout=threads.EVERY_S * 3)

    def test_what_streamcontroller_holds_about_a_deck_without_asking_the_deck(self):
        class Raw:
            run_read_thread = False

            def __init__(self):
                self.read_thread = threading.Thread(target=lambda: None, name="ReaderForTheTest")
                self.read_thread.start()
                self.read_thread.join()

            def get_serial_number(self):
                raise AssertionError("a listing may not ask the deck for anything")

            connected = is_open = get_firmware_version = get_serial_number

        class Rotated:
            def __init__(self):
                self.deck = Raw()

        class ScreenSaver:
            showing = True

        class Page:
            def get_name(self):
                return "First"

        class Controller:
            allow_interaction = False
            screen_saver = ScreenSaver()
            active_page = Page()

            def __init__(self):
                self.deck = Rotated()

            @property
            def media_player(self):
                raise RuntimeError("gone")

        lines = "\n".join(threads.deck_lines([Controller(), object()]))
        self.assertIn("deck Controller / Raw, page 'First':", lines)
        self.assertIn("presses let through (allow_interaction): False", lines)
        self.assertIn("screensaver showing: True", lines)
        self.assertIn("reading thread: ReaderForTheTest (ended), told to run: False", lines)
        # a field that cannot be read is said, and the rest is still there
        self.assertIn("picture thread: ? (RuntimeError)", lines)
        self.assertIn("tick thread: ? (AttributeError)", lines)
        self.assertIn("deck object / NoneType", lines)
        # and a list of decks that cannot be had leaves the threads in the listing
        def no_decks():
            raise RuntimeError("no deck manager yet")
        open(os.path.join(self.folder, threads.ASK), "w").close()
        self.assertTrue(threads.answer(self.folder, controllers=no_decks))

    def test_the_press_watch_shows_how_far_a_held_key_got(self):
        xl, own = watched_decks()
        presses = threading.Thread(target=xl.press, args=(3, 0.3), name="PressesForTheTest", daemon=True)
        timer = threading.Timer(0.1, presses.start)
        timer.start()
        self.addCleanup(timer.cancel)
        # StreamController's page cache (PageManagerBackend.pages), read through its module `globals`
        cache = types.SimpleNamespace(page_manager=types.SimpleNamespace(pages={own: {own.active_page.json_path: {"page": own.active_page}}}))
        with mock.patch.dict(sys.modules, {"globals": cache}):
            text = threads.listing([xl, own], note="watched", watch_s=0.8, skip=lambda c: c is own)
        self.assertFalse(xl.asked, "the watch asked a deck or StreamController for something")
        head = text.split("\n")
        self.assertIn("Press watch: 0.8 s", head[1])
        self.assertIn("about a second", head[2])
        part = text.split("deck StandInController / StandInXL")[1].split("\ndeck ")[0]
        self.assertIn("1 library (last_key_states, the deck's own key numbers from 0): keys seen changing: 3 (1 down, 1 up); down at the end: none", part)
        self.assertIn("2 StreamController (press_state, keys named column x row): keys seen changing: 3x0 (1 down, 1 up, 1 key downs handled)", part)
        self.assertIn("3 actions: threads own_actions_event_callback seen: 3x0 Key Down ×1", part)
        # in the order they came
        order = [part.index(line) for line in ("1 library: key 3 down", "2 StreamController: key 3x0 down", "3 actions: a thread own_actions_event_callback for key 3x0, Key Down", "1 library: key 3 up")]
        self.assertEqual(order, sorted(order))
        self.assertIn("StandInXL.remapper.<locals>.remapper_callback → ", part)
        self.assertIn("StandInController.key_event_callback of this deck; looks for key changes 20 times a second when idle; reconnects in a row: 0; rotation 0", part)
        self.assertIn("transport: StandInTransport, path '1-5.2.4:1.0', handle (field): set", part)
        self.assertIn("page file: '/pages/First.json'; not in the page cache for this deck; sticky page: none", part)
        self.assertIn("inputs: keys 32, dials 0", part)
        self.assertIn("3x0 (key 3, state 0), from the page 'First':", part)
        self.assertIn("StandInWriteText com_core447_OSPlugin::WriteText — ready (on_ready_called): True — its page: this page, its deck: this deck — its key: 3x0, state 0 — event assigners: 2, Key Down runs: Key Down — waiting for a backend: action False, plugin False; presses queued for one: 0 — plugin's keyboard (ui): None", part)
        # Deck Link's own deck is listed, not watched
        self.assertIn("deck StandInController / StandInXL, page 'HubDeck (Deck Link)':\n", text)
        self.assertIn("not watched: Deck Link's own deck", text)
        self.assertIn("Threads that started during the watch:", text)
        self.assertIn("PressesForTheTest", text)
        # never an action's settings or a key's labels, nor the deck's serial number
        self.assertNotIn("typed by the owner", text)
        self.assertNotIn("not to be listed", text)
        # the page the deck shows is the one the cache holds for it, or not
        xl_page = xl.active_page
        cache.page_manager.pages[xl] = {xl_page.json_path: {"page": xl_page}}
        with mock.patch.dict(sys.modules, {"globals": cache}):
            self.assertIn("'/pages/First.json'; the page cache's object;", "\n".join(threads.deck_lines([xl])))
            cache.page_manager.pages[xl] = {xl_page.json_path: {"page": object()}}
            self.assertIn("ANOTHER object than the page cache holds for this deck", "\n".join(threads.deck_lines([xl])))

    def test_a_key_the_library_sees_but_streamcontroller_does_not(self):
        xl, _ = watched_decks()
        # down in the library only, as a key callback that never comes back would leave it
        timer = threading.Timer(0.1, xl.hold_in_library, args=(5,))
        timer.start()
        self.addCleanup(timer.cancel)
        part = threads.listing([xl], watch_s=0.5)
        self.assertIn("keys seen changing: 5 (1 down, 0 up); down at the end: 5", part)
        self.assertIn("2 StreamController (press_state, keys named column x row): keys seen changing: none; down at the end: none", part)
        self.assertIn("3 actions: threads own_actions_event_callback seen: none seen", part)

    def test_an_action_that_lost_its_page_or_deck_is_said(self):
        xl, other = watched_decks()
        action = xl.active_page.actions["3x0"][0]
        action.page = None
        action.deck_controller = other
        action.on_ready_called = False
        lines = "\n".join(threads.deck_lines([xl]))
        self.assertIn("ready (on_ready_called): False — its page: None, its deck: ANOTHER StandInController", lines)
        action.page = object()
        lines = "\n".join(threads.deck_lines([xl]))
        self.assertIn("its page: ANOTHER object", lines)

    def test_a_watch_over_fields_that_cannot_be_read_still_writes_the_listing(self):
        class Broken:
            def __getattr__(self, name):
                raise RuntimeError(name)
        xl, _ = watched_decks()
        xl.deck.deck.last_key_states = None
        text = threads.listing([Broken(), xl], watch_s=0.2)
        self.assertIn("could not be read: 1 library: last_key_states (TypeError)", text)
        self.assertIn("deck Broken: could not be read (RuntimeError('active_page'))", text)
        self.assertIn("--- MainThread", text)

    def test_threads_at_the_same_place_are_written_once(self):
        wait = threading.Event()
        self.addCleanup(wait.set)

        def idle_worker_for_the_test():
            wait.wait()
        for n in range(3):
            threading.Thread(target=idle_worker_for_the_test, name=f"WorkerForTheTest-{n}", daemon=True).start()
        until(lambda: "WorkerForTheTest-2" in threads.listing(), "the workers")
        text = threads.listing()
        self.assertEqual(text.count("idle_worker_for_the_test"), 1)
        self.assertRegex(text, r"--- 3 threads at the same place: WorkerForTheTest-0 \[\d+\], WorkerForTheTest-1 \[\d+\], WorkerForTheTest-2 \[\d+\] daemon")

    def test_asked_with_a_deck_the_file_says_the_watch_runs_first(self):
        xl, _ = watched_decks()
        said = []
        open(os.path.join(self.folder, threads.ASK), "w").close()
        seen = []

        def look():
            with open(os.path.join(self.folder, threads.LISTING), encoding="utf-8") as f:
                seen.append(f.read())
        looker = threading.Timer(0.2, look)
        looker.start()
        self.assertTrue(threads.answer(self.folder, controllers=lambda: [xl], log=said.append, watch_s=0.6))
        self.assertIn("the press watch runs until", seen[0])
        with open(os.path.join(self.folder, threads.LISTING), encoding="utf-8") as f:
            self.assertIn("Press watch: 0.6 s", f.read())
        self.assertEqual(os.listdir(self.folder), [threads.LISTING])
        self.assertEqual(len(said), 2)
        self.assertIn("watching key presses for 0.6 s", said[0])


def watched_decks():
    """A stand-in Stream Deck XL as StreamController holds it (fields only), and Deck Link's own deck."""

    class Asked(AssertionError):
        pass

    class Event:
        def __init__(self, name):
            self.name = name

        def __str__(self):
            return self.name

    class Assigner:
        def __init__(self, id):
            self.id = id

    class EventManager:
        def __init__(self):
            self.assigners = [Assigner("Key Down"), Assigner("Key Up")]

        def get_all_event_assigners(self):
            return self.assigners

        def get_event_map(self):
            return {Event("Key Down"): self.assigners[0], Event("Key Up"): self.assigners[1], Event("Key Hold Start"): None}

    class OSPlugin:
        backend_launch_pending = False
        _pending_action_events = []
        ui = None

    class StandInWriteText:
        def __init__(self, controller, page, key):
            self.action_id = "com_core447_OSPlugin::WriteText"
            self.on_ready_called = True
            self.deck_controller = controller
            self.page = page
            self.input_ident = key.identifier
            self.state = 0
            self.event_manager = EventManager()
            self.backend_launch_pending = False
            self._pending_action_events = []
            self.plugin_base = OSPlugin()
            self.settings = {"text": "typed by the owner"}

    class Identifier:
        def __init__(self, json_identifier):
            self.json_identifier = json_identifier

    class Key:
        input_type = "keys"

    class Dial:
        input_type = "dials"

    class ControllerKey:
        def __init__(self, controller, index):
            self.deck_controller = controller
            self.index = index
            self.identifier = Identifier(f"{index % 8}x{index // 8}")
            self.press_state = False
            self.down_start_time = None
            self.state = 0

    class KeyState:
        def __init__(self, key):
            self.controller_input = key

        def own_actions_event_callback(self, event, data=None, show_notifications=False):
            time.sleep(0.2)

    class Page:
        def __init__(self, name):
            self.name = name
            self.json_path = f"/pages/{name}.json"
            self.action_objects = {}
            self.actions = {}

        def get_name(self):
            return self.name

        def get_all_actions_for_input(self, identifier, state):
            return list(self.actions.get(identifier.json_identifier, []))

    class ScreenSaver:
        showing = False

    class StandInTransport:
        def __init__(self):
            self.device_info = {"path": b"1-5.2.4:1.0", "serial_number": "not to be listed"}
            self.device_handle = object()
            self.mutex = threading.Lock()

        def is_open(self):
            raise Asked("is_open takes the transport's lock")

    class StandInXL:
        def __init__(self, controller):
            self.device = StandInTransport()
            self.last_key_states = [False] * 32
            self.read_thread = threading.current_thread()
            self.run_read_thread = True
            self.read_poll_hz = 20
            self.n_reconnects_in_row = 0
            self.update_lock = threading.RLock()
            self.key_callback = self.remapper(controller.key_event_callback)

        def remapper(self, callback):
            def remapper_callback(deck, key, state):
                callback(self, key, state)
            return remapper_callback

        def get_serial_number(self):
            raise Asked("a listing may not ask the deck for anything")

        connected = is_open = get_firmware_version = get_serial_number

    class Rotated:
        rotation = 0

        def __init__(self, raw):
            self.deck = raw

    class StandInController:
        def __init__(self, page_name):
            self.asked = []
            self.allow_interaction = True
            self.screen_saver = ScreenSaver()
            self.sticky_page = None
            self.active_page = Page(page_name)
            self.deck = Rotated(StandInXL(self))
            keys = [ControllerKey(self, n) for n in range(32)]
            self.inputs = {Key: keys, Dial: []}
            self.active_page.actions["3x0"] = [StandInWriteText(self, self.active_page, keys[3])]

        def key_event_callback(self, deck, key, state):
            pass

        def get_page_for_input(self, identifier):
            return self.active_page

        def get_alive(self):
            self.asked.append("get_alive")
            raise Asked("get_alive asks the deck's transport")

        def get_own_actions(self):
            self.asked.append("get_own_actions")
            raise Asked("get_own_actions calls get_alive")

        def press(self, index, hold):
            # what a working deck does with a held key: the library first, then StreamController's key, then the actions' thread
            key = self.inputs[Key][index]
            self.deck.deck.last_key_states[index] = True
            time.sleep(0.03)
            key.press_state = True
            key.down_start_time = time.time()
            threading.Thread(target=KeyState(key).own_actions_event_callback, args=(Event("Key Down"),), name="own_actions_event_callback").start()
            time.sleep(hold)
            self.deck.deck.last_key_states[index] = False
            time.sleep(0.03)
            key.press_state = False
            key.down_start_time = None

        def hold_in_library(self, index):
            self.deck.deck.last_key_states[index] = True

    return StandInController("First"), StandInController("HubDeck (Deck Link)")


if __name__ == "__main__":
    unittest.main()
