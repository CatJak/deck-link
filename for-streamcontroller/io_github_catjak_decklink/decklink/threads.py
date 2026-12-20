# What every thread of StreamController is doing right now, written to a file when asked: for the
# case that keys stop answering and nothing is logged. A thread that waits for ever writes no line
# anywhere; only its place in the code, read while it waits, tells where.
#
# Asked for with an empty file named threads.txt in the plugin's folder: within a few seconds the
# listing is in threads-listing.txt next to it, and threads.txt is taken away, so it can be asked
# again. Nothing here talks to a deck: it reads what Python and StreamController already hold in
# memory. Only the standard library.

import os
import sys
import threading
import time
import traceback

ASK = "threads.txt"
LISTING = "threads-listing.txt"
EVERY_S = 2.0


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


def deck_lines(controllers):
    """
    What StreamController holds about each deck, by reading fields only (a serial number or
    `connected()` would be a USB request): whether presses are let through
    (DeckController.event_callback: `allow_interaction`; ControllerKey.event_callback: the
    screensaver), and whether the deck's reading thread still runs (StreamDeck.py, `_read`).
    """
    lines = []
    for controller in controllers or []:
        try:
            deck = getattr(controller, "deck", None)
            raw = getattr(deck, "deck", deck)  # StreamController wraps a deck in a RotatedDeck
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
        except Exception as e:  # noqa: BLE001
            lines.append(f"deck {type(controller).__name__}: could not be read ({e!r})")
    return lines


def thread_lines():
    """Every thread with the lines of code it is in, the innermost last."""
    frames = sys._current_frames()
    threads = {t.ident: t for t in threading.enumerate()}
    lines = []
    for ident, frame in sorted(frames.items(), key=lambda item: (threads[item[0]].name if item[0] in threads else "~", item[0])):
        thread = threads.get(ident)
        name = thread.name if thread else "(not one of Python's threads)"
        kind = "" if not thread else (" daemon" if thread.daemon else " not daemon")
        lines.append(f"--- {name} [{ident}]{kind}")
        for entry in traceback.format_stack(frame):
            lines.extend(entry.rstrip("\n").split("\n"))
    return lines


def listing(controllers=None, note=""):
    at = time.strftime("%Y-%m-%d %H:%M:%S")
    head = [f"Deck Link: what each thread is doing, {at}{f' ({note})' if note else ''}", f"{threading.active_count()} threads", ""]
    return "\n".join(head + deck_lines(controllers) + [""] + thread_lines()) + "\n"


def answer(folder, controllers=lambda: [], note="", log=None):
    """If threads.txt is in `folder`: write the listing next to it and take threads.txt away. True if written."""
    ask = os.path.join(folder, ASK)
    if not os.path.exists(ask):
        return False
    try:
        found = list(controllers())
    except Exception:  # noqa: BLE001
        found = []
    path = os.path.join(folder, LISTING)
    with open(path, "w", encoding="utf-8") as f:
        f.write(listing(found, note))
    try:
        os.remove(ask)
    except OSError:
        pass
    if log:
        log(f"wrote what each thread is doing to {path}.")
    return True


def watch(folder, controllers=lambda: [], note="", log=None, stop=None):
    """Looks for threads.txt every two seconds, on a thread of its own, for as long as StreamController runs."""
    stop = stop or threading.Event()

    def run():
        while not stop.wait(EVERY_S):
            try:
                answer(folder, controllers, note, log)
            except Exception as e:  # noqa: BLE001 - a listing that cannot be written must not end the watch
                if log:
                    try:
                        log(f"could not write what each thread is doing: {e!r}")
                    except Exception:  # noqa: BLE001
                        pass

    thread = threading.Thread(target=run, name="DeckLinkThreads", daemon=True)
    thread.start()
    return stop
