# Deck Link's StreamController plugin without StreamController, for test/e2e-sc.mjs: its real side of
# the link and of Deck Link's deck (decklink/deck_side.py, link.py, hubdeck.py, hubdeck_keys.py) with
# a stand-in deck (standin.py `StandInDeck`) where sc_deck.py has StreamController's.
#
#   python3 standin_plugin.py <status file> <kept file> <page file>
#
# HubDeck's data folder comes from DECKLINK_HUBDECK_FOLDER, as in the plugin. What happens is printed
# as one JSON object per line: {"log": line}, {"event": {...}} (a press or turn the deck got),
# {"alert": index} (a key showed that its press went nowhere), {"ready": true}. Orders come on stdin,
# one JSON object per line:
#   {"do": "own", "index": i, "settings": {...}}  put Deck Link's own "HubDeck action" on key i of the
#                                                 deck (as dragging it there in StreamController's window does)
#   {"do": "image", "control", "index", "image"}  the deck drew a key anew
#   {"do": "quit"}                                StreamController quits

import json
import os
import sys
import threading

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from standin import OWN_ACTION, ROOT, StandInDeck, key_coords, key_state  # noqa: E402

from decklink.deck_side import DeckSide  # noqa: E402
from decklink.hubdeck import HubDeck  # noqa: E402
from decklink.hubdeck_keys import HubDeckService, KeyRuns  # noqa: E402

out_lock = threading.Lock()


def say(**message):
    with out_lock:
        sys.stdout.write(json.dumps(message) + "\n")
        sys.stdout.flush()


def main():
    status_file, kept_file, page_file = sys.argv[1], sys.argv[2], sys.argv[3]
    log = lambda line: say(log=line)  # noqa: E731

    def load():
        try:
            with open(kept_file, "r", encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return {}

    def save(made):
        with open(kept_file, "w", encoding="utf-8") as f:
            json.dump(made, f)

    hubdeck = HubDeck(log=log)
    service = HubDeckService(hubdeck, log)
    deck = StandInDeck(ready=False, page_file=page_file)
    # the version as the plugin itself reads it (main.py: its manifest.json)
    with open(os.path.join(ROOT, "for-streamcontroller", "io_github_catjak_decklink", "manifest.json"), "r", encoding="utf-8") as f:
        version = json.load(f)["version"]
    side = DeckSide(deck, hubdeck, version, log, store=(load, save), status_file=status_file, retry=0.2, extra_status=lambda: {"daemonOnly": False, "flatpak": None})
    runs = {}

    def own_key(index):
        """Deck Link's own action on a key of the deck: what StreamController would run at a press (hubdeck_action.py)."""
        with deck.lock:
            there = deck.page["keys"].get(key_coords(index))
        actions = there["states"]["0"]["actions"] if there else []
        if not actions or actions[0]["id"] != OWN_ACTION:
            return None
        if index not in runs:
            runs[index] = KeyRuns(service, f"Key {index + 1} of the deck", lambda: actions[0]["settings"], lambda: say(alert=index), own_deck=lambda: True, log=log)
        return runs[index]

    def on_event(e):
        say(event=e)
        if e["event"] == "key":
            run = own_key(e["index"])
            if run:
                (run.down if e["down"] else run.up)()

    deck.on_event = on_event
    side.start()
    say(ready=True)
    for line in sys.stdin:
        try:
            order = json.loads(line)
        except ValueError:
            continue
        what = order.get("do")
        if what == "own":
            deck.set("key", int(order["index"]), key_state([{"id": OWN_ACTION, "settings": order.get("settings") or {}}]))
            side.describe()
        elif what == "image":
            side.image(order["control"], int(order["index"]), order.get("image"))
        elif what == "quit":
            break
    side.stop()


if __name__ == "__main__":
    main()
