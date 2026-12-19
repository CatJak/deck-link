# What the form (hubdeck_form.py) works out without GTK, so that it can be tested without it: the
# name HubDeck has for a pressed key, the path of a chosen file as HubDeck knows it, and numbers
# and first settings as they are stored.

import copy
import os

# The names HubDeck takes for keys (HubDeck: engine/hotkey.rs, `parse`), by GDK's names for them.
HOTKEY_NAMES = {
    "space": "Space",
    "Up": "Up",
    "Down": "Down",
    "Left": "Left",
    "Right": "Right",
    "Escape": "Escape",
    "Return": "Enter",
    "KP_Enter": "Enter",
    "Tab": "Tab",
    "ISO_Left_Tab": "Tab",
    "BackSpace": "Backspace",
    "Delete": "Delete",
    "Home": "Home",
    "End": "End",
    "Page_Up": "PageUp",
    "Page_Down": "PageDown",
    "Insert": "Insert",
    "Caps_Lock": "CapsLock",
    "Num_Lock": "NumLock",
    "Scroll_Lock": "ScrollLock",
    "Pause": "Pause",
    "Print": "PrintScreen",
}
PICTURE_PATTERNS = ["*.png", "*.jpg", "*.jpeg", "*.gif", "*.webp", "*.svg"]


def hotkey_name(key):
    """HubDeck's name for a key by GDK's name for it ("a", "F13", "Page_Up"), or None for one it has no name for."""
    if not isinstance(key, str) or not key:
        return None
    if key in HOTKEY_NAMES:
        return HOTKEY_NAMES[key]
    if len(key) == 1:
        return key.upper() if key.isascii() and key.isalnum() else None
    if key[0] == "F" and key[1:].isdigit() and 1 <= int(key[1:]) <= 24:
        return key
    return None


def hotkey_of(key, ctrl=False, alt=False, shift=False, win=False):
    """A pressed combination as HubDeck writes it ("Ctrl+Shift+F13"), or None while only modifiers are down."""
    name = hotkey_name(key)
    if not name:
        return None
    return "+".join([m for m, down in (("Ctrl", ctrl), ("Alt", alt), ("Shift", shift), ("Win", win)) if down] + [name])


def host_path(path, getxattr=None):
    """
    The path a program outside StreamController's Flatpak knows a chosen file by. The file chooser
    hands a sandboxed program a file it may not read otherwise under /run/user/<uid>/doc/, with
    the real path in an attribute of it; None when that cannot be read.
    """
    if not isinstance(path, str) or not path:
        return None
    parts = path.split("/")
    if not (len(parts) > 5 and parts[1] == "run" and parts[2] == "user" and parts[4] == "doc"):
        return path
    try:
        raw = (getxattr or os.getxattr)(path, "user.document-portal.host-path")
    except (OSError, AttributeError):
        return None
    real = raw.split(b"\0")[0].decode("utf-8", "replace")
    return real or None


def defaults_of(item):
    """An action's settings as HubDeck's catalog gives them at first."""
    params = {}
    for p in (item or {}).get("params") or []:
        if isinstance(p, dict) and isinstance(p.get("key"), str):
            params[p["key"]] = copy.deepcopy(p["default"]) if "default" in p else ""
    return params


def number_of(value, digits):
    """A number as it is stored: whole numbers without a fraction, as a page of a browser writes them."""
    value = round(float(value), digits)
    return int(value) if value.is_integer() else value


def decimals_of(step):
    text = f"{float(step):.6f}".rstrip("0")
    return min(3, len(text.split(".")[1])) if "." in text else 0
