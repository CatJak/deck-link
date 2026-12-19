# What field each setting of a HubDeck action gets in the settings, and where its choices come
# from. One description per setting, so that StreamController's form and the OpenDeck page show the
# same fields. The same as lib/hubdeck-fields.mjs of the OpenDeck plugin, in Python (a test holds
# the two together); nothing here knows about StreamController.
#
# HubDeck's kinds of settings: app/src-tauri/src/engine/actions.rs, `ParamKind`. How its own
# window offers each: app/src/components/Inspector.tsx, `ParamField`. What its local API gives
# other programs to choose from: engine/api.rs (`/api/catalog`, `/api/profiles`, `/api/apps`,
# `/api/games`, `/api/spotify/playlists`, `/api/images`). Audio devices, MIDI ports, the names a
# connected service knows (OBS, Streamlabs, Home Assistant, Twitch), a city search and saving a
# token are only in its window (Tauri commands), so those are typed here, with the names the
# user's own profiles already use offered beside them.

import math

# What a step of a multi action can wait for (HubDeck: actions.rs, `Step.when`).
STEP_CONDITIONS = [
    ["", "Always"],
    ["micMuted", "Only while the microphone is muted"],
    ["micOn", "Only while the microphone is on"],
    ["soundMuted", "Only while the sound is muted"],
    ["soundOn", "Only while the sound is on"],
    ["obsRecording", "Only while OBS records"],
    ["obsNotRecording", "Only while OBS does not record"],
    ["obsStreaming", "Only while OBS streams"],
    ["obsNotStreaming", "Only while OBS does not stream"],
]

# Actions that cannot be a step (HubDeck: actions.rs, `steps_at`) or a mode (`modes`).
NOT_A_STEP = {"core.multi", "core.toggle"}
NOT_A_MODE = {"core.modes", "core.multi"}

# The longest wait before a step, in ms (HubDeck: actions.rs, `MAX_STEP_DELAY_MS`).
MAX_STEP_DELAY_MS = 10000

SERVICES = {"obs": "OBS", "streamlabs": "Streamlabs", "ha": "Home Assistant", "spotify": "Spotify", "twitch": "Twitch"}

# The largest picture HubDeck takes (HubDeck: api.rs, `MAX_PICTURE`).
MAX_PICTURE_BYTES = 15 * 1024 * 1024


def _finite(n):
    return isinstance(n, (int, float)) and not isinstance(n, bool) and math.isfinite(n) and abs(n) < 1e15


def _text(value):
    """A value as JavaScript's String() gives it, for the ones a catalog holds."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def used_key(param):
    """Where the list of a `named` setting or of typed names comes from: the key into `choices["used"]`."""
    param = param if isinstance(param, dict) else {}
    if param.get("type") == "named":
        return f"named:{_text(param.get('what'))}"
    return _text(param.get("type"))


def field_of(param):
    """
    One setting's field: `widget` says what is drawn, the rest what it needs.

    - `choice`: a list to pick from: `options` (`[value, label]`), or `from` a list in `choices`
      (`profiles`, `pages`) with `empty` as the label of "none".
    - `number`: `min`, `max`, `step` (None: none).
    - `text`: one line; `lines`: several. `from` names a list of suggestions in `choices`
      (`programs`, `apps`, `games`, `playlists`, `used:<kind>`): what is typed stays possible.
      `browse` ("file"): a file chooser fills it. `color`: a colour picker beside it.
    - `hotkey`: a key combination: typed, recorded, or a special key from `choices["specialKeys"]`.
    - `secret`: typed, never shown again and never logged.
    - `picture`: the name of a picture HubDeck keeps; a chosen file is given to HubDeck first.
    - `fit`: numbers side by side (`parts`: `[key, label, min, max, step]`), stored as one object.
    - `steps`, `modes`: a list of actions with their own settings (`conditions`: what a step can
      wait for, as `[value, label]`).
    - `json`: a kind this file does not know yet: its value as JSON.

    `hint` is one line under the field, always shown. `needs` names another setting that must be
    set for this one to show.
    """
    p = param if isinstance(param, dict) else {}
    when = p.get("when")
    field = {
        "key": _text(p.get("key")),
        "label": _text(p.get("label") if p.get("label") is not None else p.get("key")),
        "kind": _text(p.get("type")),
        "widget": "json",
        "help": p["help"] if isinstance(p.get("help"), str) else "",
        "when": [_text(when[0]), [_text(v) for v in when[1]]] if isinstance(when, list) and len(when) >= 2 and isinstance(when[1], list) else None,
        "hint": "",
        "from": None,
    }
    kind = p.get("type")
    if kind == "select":
        field["widget"] = "choice"
        options = p.get("options") if isinstance(p.get("options"), list) else []
        field["options"] = [[_text(o[0]), _text(o[1])] for o in options if isinstance(o, list) and len(o) >= 2]
    elif kind == "number":
        field["widget"] = "number"
        field["min"] = p.get("min") if _finite(p.get("min")) else None
        field["max"] = p.get("max") if _finite(p.get("max")) else None
        field["step"] = p.get("step") if _finite(p.get("step")) and p.get("step") > 0 else None
    elif kind == "text":
        field["widget"] = "lines" if p.get("multiline") else "text"
        if not p.get("multiline") and p.get("key") == "color":
            field["color"] = True
            field["hint"] = "A colour as #rrggbb, e.g. #ff8800."
    elif kind == "target":
        field["widget"] = "text"
        field["from"] = "programs"
        field["browse"] = "file"
        field["hint"] = "A file, a folder, a program or a web address, e.g. /home/me/notes.txt, firefox or https://example.org."
    elif kind == "game":
        field["widget"] = "text"
        field["from"] = "games"
        field["hint"] = "A game HubDeck found on this computer, or a launcher's link, e.g. steam://rungameid/730."
    elif kind == "app":
        field["widget"] = "text"
        field["from"] = "apps"
        field["hint"] = "A program by the name it runs under, e.g. spotify."
    elif kind == "hotkey":
        field["widget"] = "hotkey"
        field["from"] = "specialKeys"
        field["hint"] = "Keys joined with +, e.g. Ctrl+Shift+F13."
    elif kind == "profile":
        field["widget"] = "choice"
        field["from"] = "profiles"
        field["empty"] = "—"
    elif kind == "page":
        field["widget"] = "choice"
        field["from"] = "pages"
        field["empty"] = "The main page"
    elif kind == "audioDevice":
        field["widget"] = "text"
        field["from"] = f"used:{used_key(p)}"
        field["hint"] = "A speaker, headset or microphone by its name, as HubDeck's window lists it (HubDeck gives other programs no list of them)."
    elif kind == "midiPort":
        field["widget"] = "text"
        field["from"] = f"used:{used_key(p)}"
        field["hint"] = "A MIDI output by its name, as HubDeck's window lists it (HubDeck gives other programs no list of them)."
    elif kind == "named":
        what = _text(p.get("what"))
        service = SERVICES.get(what.split(".")[0], what)
        field["widget"] = "text"
        field["what"] = what
        if what == "spotify.playlist":
            field["from"] = "playlists"
            field["hint"] = "A playlist of yours: listed while Spotify is connected in HubDeck; its name can be typed too."
        else:
            field["from"] = f"used:{used_key(p)}"
            field["hint"] = f"Its name exactly as {service} has it (HubDeck gives other programs no list of them)."
    elif kind == "place":
        field["widget"] = "text"
        field["from"] = f"used:{used_key(p)}"
        field["hint"] = "A place as Name|latitude|longitude, e.g. Berlin|52.52|13.41 (HubDeck's own window finds these with a city search)."
    elif kind == "secret":
        field["widget"] = "secret"
        field["hint"] = "Never shown again. HubDeck keeps the token itself in the system's password store, and only its own window can save one; this holds the name HubDeck gave it. Easier: set the action up on a HubDeck control and pick that control under Already set in HubDeck."
    elif kind == "picture":
        field["widget"] = "picture"
        field["hint"] = "A picture HubDeck keeps, by its name. Choose a file (PNG, JPEG, GIF, WebP or SVG) and Deck Link gives it to HubDeck."
    elif kind == "petFit":
        field["widget"] = "fit"
        field["needs"] = "body"
        # HubDeck: engine/pet.rs, `body_of`
        field["parts"] = [
            ["size", "Size (%)", 40, 200, 5],
            ["x", "Left and right", -100, 100, 1],
            ["y", "Up and down", -100, 100, 1],
        ]
    elif kind == "steps":
        field["widget"] = "steps"
        field["conditions"] = STEP_CONDITIONS
    elif kind == "modes":
        field["widget"] = "modes"
    else:
        field["hint"] = "A kind of setting Deck Link does not know yet: its value as JSON."
    return field


def fields_of(definition):
    """The fields of an action's settings, in the catalog's order."""
    params = (definition or {}).get("params") if isinstance(definition, dict) else None
    return [field_of(p) for p in (params if isinstance(params, list) else []) if isinstance(p, dict) and isinstance(p.get("key"), str)]


def shown_now(field, params):
    """Whether a field shows for these settings (`when`: another setting has one of these values; `needs`: another one is set)."""
    values = params if isinstance(params, dict) else {}
    if field.get("needs") and not _text(values.get(field["needs"])).strip():
        return False
    if not field.get("when"):
        return True
    return _text(values.get(field["when"][0])) in field["when"][1]


def nested_actions(catalog, skip=()):
    """
    The actions a multi action's step can run, and the ones a mode of a dial can turn, as
    `{action, label}`; `skip`: ids that are not offered at all.
    """
    steps = []
    modes = []
    for definition in (catalog or {}).get("actions") or []:
        if not isinstance(definition, dict) or not isinstance(definition.get("id"), str) or definition["id"] in skip:
            continue
        inputs = definition.get("inputs") if isinstance(definition.get("inputs"), list) else []
        group = definition.get("group") or (definition["id"].split("/")[0] if "/" in definition["id"] else "Other")
        label = f"{group} · {definition.get('name')}"
        if "press" in inputs and definition["id"] not in NOT_A_STEP:
            steps.append({"action": definition["id"], "label": label})
        if "turn" in inputs and definition["id"] not in NOT_A_MODE:
            modes.append({"action": definition["id"], "label": label})
    return {"steps": steps, "modes": modes}


def used_names(profiles, catalog):
    """
    The names the user's own profiles already use for the kinds that are typed (an audio device, a
    MIDI port, a scene of OBS...), by `used_key`, sorted: offered beside the field. Steps and modes
    are looked into as well.
    """
    definitions = {a["id"]: a for a in (catalog or {}).get("actions") or [] if isinstance(a, dict) and isinstance(a.get("id"), str)}
    typed = {"audioDevice", "midiPort", "named", "place"}
    found = {}

    def look(action, params, depth):
        definition = definitions.get(action)
        if not definition or not isinstance(params, dict) or depth > 2:
            return
        for p in definition.get("params") or []:
            if not isinstance(p, dict) or not isinstance(p.get("key"), str):
                continue
            value = params.get(p["key"])
            if p.get("type") in typed and isinstance(value, str) and value.strip():
                found.setdefault(used_key(p), set()).add(value.strip())
            elif p.get("type") in ("steps", "modes") and isinstance(value, list):
                for inner in value:
                    if isinstance(inner, dict) and isinstance(inner.get("action"), str):
                        look(inner["action"], inner.get("params"), depth + 1)

    for profile in (profiles or {}).values():
        for binding in ((profile or {}).get("controls") or {}).values():
            if isinstance(binding, dict) and isinstance(binding.get("action"), str):
                look(binding["action"], binding.get("params"), 0)
    return {key: sorted(found[key]) for key in sorted(found)}


def pick_lists(apps, games, playlists):
    """
    What HubDeck's lists of programs, games and playlists give a field to pick from, as
    `{value, label}`: `apps` is `GET /api/apps`, `games` `GET /api/games`, `playlists`
    `GET /api/spotify/playlists` (None for one that could not be read).
    """

    def text(v):
        return v.strip() if isinstance(v, str) else ""

    def unique(items):
        seen = set()
        out = []
        for item in items:
            if item["value"] and item["value"] not in seen:
                seen.add(item["value"])
                out.append(item)
        return out

    def get(item, key):
        return item.get(key) if isinstance(item, dict) else None

    installed = apps.get("installed") if isinstance(apps, dict) and isinstance(apps.get("installed"), list) else []
    recent = apps.get("recent") if isinstance(apps, dict) and isinstance(apps.get("recent"), list) else []
    listed = playlists.get("playlists") if isinstance(playlists, dict) and isinstance(playlists.get("playlists"), list) else []
    return {
        # what `core.launch` opens: an installed program's own way to start it
        "programs": unique([{"value": text(get(i, "target")), "label": text(get(i, "name")) or text(get(i, "target"))} for i in installed]),
        # a program by the name it runs under: the ones seen running first, then the installed ones
        "apps": unique(
            [{"value": text(get(a, "exe")), "label": f"{text(get(a, 'exe'))} ({text(get(a, 'title'))})" if text(get(a, "title")) else text(get(a, "exe"))} for a in recent]
            + [{"value": text(get(i, "exe")), "label": f"{text(get(i, 'exe'))} ({text(get(i, 'name'))})" if text(get(i, "name")) else text(get(i, "exe"))} for i in installed]
        ),
        "games": unique([{"value": text(get(g, "target")), "label": text(get(g, "name")) or text(get(g, "target"))} for g in (games if isinstance(games, list) else [])]),
        "playlists": unique([{"value": text(get(p, "playlist")), "label": text(get(p, "name")) or text(get(p, "playlist"))} for p in listed]),
        "playlistsConnected": isinstance(playlists, dict) and playlists.get("connected") is True,
    }


def params_for_log(params):
    """An action's settings for a log line: which are set, never their values (one may name a token)."""
    keys = list(params.keys()) if isinstance(params, dict) else []
    return f"settings {', '.join(keys)}" if keys else "no settings"
