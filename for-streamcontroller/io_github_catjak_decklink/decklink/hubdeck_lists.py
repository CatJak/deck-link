# What can be picked in HubDeck, made readable: the bindings already set in its profiles and the
# actions of its catalog, and what a pick sends to HubDeck. The same as lib/hubdeck-lists.mjs of the
# OpenDeck plugin, in Python; nothing here knows about StreamController.
#
# Shapes follow HubDeck's local API (HubDeck: app/src-tauri/src/engine/api.rs `/api/catalog`,
# `/api/profiles`, `/api/profiles/<id>`; profile.rs `Binding`, `Look`; actions.rs `ActionDef`).

import re

from .hubdeck_fields import fields_of, nested_actions, used_names

# Actions that show only on their own control: HubDeck refuses to run them anywhere else (HubDeck:
# app/src-tauri/src/engine/run.rs, `ON_ITS_CONTROL`), so they are not offered as actions, and a
# binding of one works only while its profile is on HubDeck's deck.
ON_ITS_CONTROL = {"core.timer", "core.clock", "core.pomodoro"}

KIND_ORDER = ["keys", "dial", "knobs", "faders", "rollers"]
KIND_NAMES = {"keys": "Key", "dial": "Dial", "knobs": "Knob", "faders": "Fader", "rollers": "Roller"}
GESTURES = {"hold": "hold", "double": "double press"}

_HUB = re.compile(r"^h([1-9][0-9]*)/(.*)$")


def parse_control(control_id):
    """
    A control id as HubDeck writes it: `[h<hub>/][<page>/]<kind>[.<n>][:hold|:double]`, e.g.
    `keys.3`, `dial`, `tools/keys.2:hold`, `h2/keys.0` (HubDeck: api.rs `control_kind`, deck.rs
    `split_hub`: only `h2`, `h3`... name a hub, hub 1 has no prefix).
    """
    hub = 1
    rest = str(control_id)
    match = _HUB.match(rest)
    if match and int(match.group(1)) > 1:
        hub = int(match.group(1))
        rest = match.group(2)
    page = None
    if "/" in rest:
        page, rest = rest.split("/", 1)
    gesture = None
    if ":" in rest:
        rest, gesture = rest.split(":", 1)
    kind, _, number = rest.partition(".")
    index = None
    if number != "":
        try:
            index = int(number)
        except ValueError:
            index = None
    return {"hub": hub, "page": page, "kind": kind, "index": index, "gesture": gesture}


def control_name(control):
    """"Key 4", "Dial", "Knob 2 · hold": a control's name for people (numbers from 1)."""
    c = parse_control(control) if isinstance(control, str) else control
    base = KIND_NAMES.get(c["kind"], c["kind"])
    if c["kind"] == "dial":
        name = "Dial" if c["index"] is None else f"Dial {c['index'] + 1}"
    else:
        name = base if c["index"] is None else f"{base} {c['index'] + 1}"
    if c["gesture"]:
        return f"{name} · {GESTURES.get(c['gesture'], c['gesture'])}"
    return name


def place_name(hub, page, page_names):
    """Where a control is, for a group's heading: "", "Page Tools", "Hub 2", "Hub 2 · page Mix"."""
    page_text = "" if page is None else f"page {page_names.get(page, page)}"
    if hub > 1:
        return f"Hub {hub} · {page_text}" if page_text else f"Hub {hub}"
    return page_text[:1].upper() + page_text[1:] if page_text else ""


def one_line(text):
    """A label on one line ("" for none)."""
    return " ".join(text.split()) if isinstance(text, str) else ""


def inputs_of(definition, params):
    """The inputs an action takes for these params: a key standing in for a turn (`turnOnPress`) can be pressed too (HubDeck: run.rs, `on_press`)."""
    inputs = list((definition or {}).get("inputs") or [])
    try:
        on_press = float((params or {}).get("turnOnPress") or 0)
    except (TypeError, ValueError):
        on_press = 0
    if on_press and "turn" in inputs and "press" not in inputs:
        inputs.append("press")
    return inputs


def defaults_of(definition):
    """Each param's default, as the action's settings when it is picked."""
    params = {}
    for p in (definition or {}).get("params") or []:
        if isinstance(p, dict) and isinstance(p.get("key"), str):
            params[p["key"]] = p.get("default", "")
    return params


def _sort_key(c):
    kind = KIND_ORDER.index(c["kind"]) if c["kind"] in KIND_ORDER else 99
    gesture = 0 if c["gesture"] is None else 1 if c["gesture"] == "hold" else 2
    return (kind, -1 if c["index"] is None else c["index"], gesture)


def binding_groups(index, profiles, catalog):
    """
    Every binding of every profile, grouped by profile, then hub and page, as the settings lists
    them. `index` is `GET /api/profiles`, `profiles` a dict of id -> `GET /api/profiles/<id>`.
    Controls that run nothing, actions HubDeck does not know (a plugin not installed) and drafts are
    left out and counted in `hidden`.
    """
    defs = {a.get("id"): a for a in (catalog or {}).get("actions") or [] if isinstance(a, dict)}
    groups = []
    hidden = {"nothing": 0, "unknown": 0, "drafts": 0}
    for summary in (index or {}).get("profiles") or []:
        if summary.get("draft"):
            hidden["drafts"] += 1
            continue
        profile = profiles.get(summary.get("id"))
        if not profile:
            continue
        pages = profile.get("pages") or []
        page_order = [p.get("id") for p in pages]
        page_names = {p.get("id"): p.get("name") for p in pages}
        buckets = {}
        for control, binding in (profile.get("controls") or {}).items():
            if not isinstance(binding, dict) or not isinstance(binding.get("action"), str) or not binding["action"]:
                hidden["nothing"] += 1
                continue
            definition = defs.get(binding["action"])
            if not definition:
                hidden["unknown"] += 1
                continue
            c = parse_control(control)
            key = (c["hub"], c["page"] or "")
            bucket = buckets.setdefault(key, {"hub": c["hub"], "page": c["page"], "items": []})
            bucket["items"].append({
                "profile": profile.get("id"),
                "control": control,
                "name": control_name(c),
                "label": one_line((binding.get("look") or {}).get("label")) or definition.get("name"),
                "action": definition.get("name"),
                "actionId": definition.get("id"),
                "inputs": inputs_of(definition, binding.get("params")),
                "onlyOnDeck": definition.get("id") in ON_ITS_CONTROL,
                "sort": _sort_key(c),
            })

        def page_place(page):
            if page is None:
                return -1
            return page_order.index(page) if page in page_order else 999

        ordered = sorted(buckets.values(), key=lambda b: (b["hub"], page_place(b["page"]), str(b["page"])))
        for bucket in ordered:
            bucket["items"].sort(key=lambda item: item["sort"])
            groups.append({
                "profile": {"id": profile.get("id"), "name": profile.get("name")},
                "title": profile.get("name"),
                "place": place_name(bucket["hub"], bucket["page"], page_names),
                "active": (index or {}).get("active") == profile.get("id"),
                "items": [{k: v for k, v in item.items() if k != "sort"} for item in bucket["items"]],
            })
    return {"groups": groups, "hidden": hidden}


def action_groups(catalog):
    """
    Every action of the catalog, grouped as the catalog groups them (HubDeck's own groups, then one
    per plugin: a plugin's action ids are `<plugin id>/<action id>`). Actions HubDeck runs only on
    their own control are left out and counted.
    """
    groups = []
    by_title = {}
    hidden = 0
    for definition in (catalog or {}).get("actions") or []:
        if not isinstance(definition, dict) or not isinstance(definition.get("id"), str):
            continue
        if definition["id"] in ON_ITS_CONTROL:
            hidden += 1
            continue
        plugin = "/" in definition["id"]
        title = definition.get("group") or (definition["id"].split("/")[0] if plugin else "Other")
        if title not in by_title:
            group = {"title": title, "plugin": plugin, "items": []}
            by_title[title] = group
            groups.append(group)
        params = definition.get("params")
        by_title[title]["items"].append({
            "action": definition["id"],
            "name": definition.get("name"),
            "description": definition.get("description") or "",
            "icon": definition.get("icon") or "",
            "inputs": definition.get("inputs") or [],
            "params": params if isinstance(params, list) else [],
            # each setting's field, for the settings (hubdeck_fields.py)
            "fields": fields_of(definition),
        })
    return {"groups": groups, "hidden": hidden}


def choices(index, profiles, catalog=None):
    """
    What the fields of an action's settings pick from: profiles and pages, HubDeck's special keys,
    the actions a step or a mode can run, and the names the user's profiles already use for the
    kinds that are typed (hubdeck_fields.py).
    """
    listed = [{"id": p.get("id"), "name": p.get("name")} for p in (index or {}).get("profiles") or [] if not p.get("draft")]
    pages = []
    for p in listed:
        for page in (profiles.get(p["id"]) or {}).get("pages") or []:
            pages.append({"id": page.get("id"), "name": page.get("name"), "profile": p["name"]})
    nested = nested_actions(catalog, ON_ITS_CONTROL)
    special = (catalog or {}).get("specialKeys")
    return {
        "profiles": listed,
        "pages": pages,
        "specialKeys": [k for k in (special if isinstance(special, list) else []) if isinstance(k, str)],
        "steps": nested["steps"],
        "modes": nested["modes"],
        "used": used_names(profiles, catalog),
    }


def pick_of(settings):
    """
    What a key's settings pick: `{type: "binding", profile, control}`, `{type: "action", action,
    params}`, or None for nothing (or settings that make no sense).
    """
    s = settings if isinstance(settings, dict) else {}
    if isinstance(s.get("control"), str) and s["control"] and isinstance(s.get("profile"), str) and s["profile"]:
        return {"type": "binding", "profile": s["profile"], "control": s["control"]}
    if isinstance(s.get("action"), str) and s["action"]:
        params = s.get("params") if isinstance(s.get("params"), dict) else {}
        return {"type": "action", "action": s["action"], "params": params}
    return None


def run_body(pick, kind, value=None):
    """
    The body of `POST /api/run` for a pick (HubDeck: docs/PLUGINS.md, "Running an action"; run.rs
    `check`): `kind` is `down`, `up`, `press` or `turn` (with `value`, the detents).
    """
    if pick["type"] == "binding":
        body = {"profile": pick["profile"], "control": pick["control"]}
    else:
        body = {"action": pick["action"], "params": pick["params"]}
    body["kind"] = kind
    if kind == "turn":
        body["value"] = value
    return body


# Fields of a look that a key picture shows (no lights).
DRAWN = ["label", "icon", "bg", "fg", "iconColor", "style", "image", "fit", "labelPos", "iconSize", "bg2", "angle", "gloss", "pattern", "skin"]


def look_of(definition, binding):
    """
    A look to draw with `POST /api/preview {look}` (HubDeck: api.rs `preview`) when HubDeck has no
    picture of the pick itself: an action's icon and name, or a binding's own look (on a knob,
    fader or roller, which have no screen) with the action's icon and name where it has none.
    """
    look = {}
    own = (binding or {}).get("look") or {}
    for field in DRAWN:
        if own.get(field) is not None:
            look[field] = own[field]
    if not look.get("icon") and not look.get("image") and (definition or {}).get("icon"):
        look["icon"] = definition["icon"]
    if not look.get("label") and (definition or {}).get("name"):
        look["label"] = definition["name"]
    return look


# One letter as people count them. An emoji can be several code points: a flag, a skin tone, several
# joined by U+200D (Unicode's UAX #29 has the full rules; the emoji and the accents are enough here).
_JOINS = "[\u0300-\u036f\u20e3\ufe0e\ufe0f\U0001f3fb-\U0001f3ff\U000e0020-\U000e007f]*"
_LETTER = re.compile(f"[\U0001f1e6-\U0001f1ff]{{2}}|.{_JOINS}(?:\u200d.{_JOINS})*", re.DOTALL)


def short_title(text, width=8, lines=3):
    """A short title for a key, at most three lines of eight letters; no emoji is cut in pieces."""
    words = [_LETTER.findall(w) for w in one_line(text).split(" ") if w]
    out = []
    line = []
    for word in words:
        while len(word) > width:
            if line:
                out.append(line)
                line = []
            out.append(word[:width])
            word = word[width:]
        if not line:
            line = word
        elif len(line) + 1 + len(word) <= width:
            line = [*line, " ", *word]
        else:
            out.append(line)
            line = word
    if line:
        out.append(line)
    if len(out) > lines:
        out = out[:lines]
        out[-1] = [*out[-1][: width - 1], "…"]
    return "\n".join("".join(line) for line in out)
