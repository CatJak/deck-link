// What field each setting of a HubDeck action gets in a settings page, and where its choices come
// from. One description per setting, made here, so that the OpenDeck page and the StreamController
// form show the same fields (the StreamController plugin has the same file in Python,
// decklink/hubdeck_fields.py, and a test holds the two together).
//
// HubDeck's kinds of settings: app/src-tauri/src/engine/actions.rs, `ParamKind`. How its own
// window offers each: app/src/components/Inspector.tsx, `ParamField`. What its local API gives
// other programs to choose from: engine/api.rs (`/api/catalog`, `/api/profiles`, `/api/apps`,
// `/api/games`, `/api/spotify/playlists`, `/api/images`). Audio devices, MIDI ports, the names a
// connected service knows (OBS, Streamlabs, Home Assistant, Twitch), a city search and saving a
// token are only in its window (Tauri commands), so those are typed here, with the names the
// user's own profiles already use offered beside them.

/** What a step of a multi action can wait for (HubDeck: actions.rs, `Step.when`). */
export const STEP_CONDITIONS = [
  ["", "Always"],
  ["micMuted", "Only while the microphone is muted"],
  ["micOn", "Only while the microphone is on"],
  ["soundMuted", "Only while the sound is muted"],
  ["soundOn", "Only while the sound is on"],
  ["obsRecording", "Only while OBS records"],
  ["obsNotRecording", "Only while OBS does not record"],
  ["obsStreaming", "Only while OBS streams"],
  ["obsNotStreaming", "Only while OBS does not stream"],
];

/** Actions that cannot be a step (HubDeck: actions.rs, `steps_at`) or a mode (`modes`). */
const NOT_A_STEP = new Set(["core.multi", "core.toggle"]);
const NOT_A_MODE = new Set(["core.modes", "core.multi"]);

/** The longest wait before a step, in ms (HubDeck: actions.rs, `MAX_STEP_DELAY_MS`). */
export const MAX_STEP_DELAY_MS = 10000;

const SERVICES = { obs: "OBS", streamlabs: "Streamlabs", ha: "Home Assistant", spotify: "Spotify", twitch: "Twitch" };

/** The largest picture HubDeck takes (HubDeck: api.rs, `MAX_PICTURE`). */
export const MAX_PICTURE_BYTES = 15 * 1024 * 1024;

function finite(n) {
  return typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e15;
}

/** Where the list of a `named` setting or of typed names comes from: the key into `choices.used`. */
export function usedKey(param) {
  if (param?.type === "named") return `named:${param.what ?? ""}`;
  return String(param?.type ?? "");
}

/**
 * One setting's field: `widget` says what is drawn, the rest what it needs.
 *
 * - `choice`: a list to pick from: `options` (`[value, label]`), or `from` a list in `choices`
 *   (`profiles`, `pages`) with `empty` as the label of "none".
 * - `number`: `min`, `max`, `step` (null: none).
 * - `text`: one line; `lines`: several. `from` names a list of suggestions in `choices`
 *   (`programs`, `apps`, `games`, `playlists`, `used:<kind>`): what is typed stays possible.
 *   `browse` ("file"): a file chooser fills it where the app has one. `color`: a colour picker
 *   beside it.
 * - `hotkey`: a key combination: typed, recorded, or a special key from `choices.specialKeys`.
 * - `secret`: typed, never shown again and never logged.
 * - `picture`: the name of a picture HubDeck keeps; a chosen file is given to HubDeck first.
 * - `fit`: numbers side by side (`parts`: `[key, label, min, max, step]`), stored as one object.
 * - `steps`, `modes`: a list of actions with their own settings (`conditions`: what a step can
 *   wait for, as `[value, label]`).
 * - `json`: a kind this file does not know yet: its value as JSON.
 *
 * `hint` is one line under the field, always shown. `needs` names another setting that must be
 * set for this one to show.
 */
export function fieldOf(param) {
  const p = param && typeof param === "object" ? param : {};
  const field = {
    key: String(p.key ?? ""),
    label: String(p.label ?? p.key ?? ""),
    kind: String(p.type ?? ""),
    widget: "json",
    help: typeof p.help === "string" ? p.help : "",
    when: Array.isArray(p.when) && p.when.length >= 2 && Array.isArray(p.when[1]) ? [String(p.when[0]), p.when[1].map(String)] : null,
    hint: "",
    from: null,
  };
  switch (p.type) {
    case "select":
      field.widget = "choice";
      field.options = (Array.isArray(p.options) ? p.options : []).filter((o) => Array.isArray(o) && o.length >= 2).map(([value, label]) => [String(value), String(label)]);
      break;
    case "number":
      field.widget = "number";
      field.min = finite(p.min) ? p.min : null;
      field.max = finite(p.max) ? p.max : null;
      field.step = finite(p.step) && p.step > 0 ? p.step : null;
      break;
    case "text":
      field.widget = p.multiline ? "lines" : "text";
      if (!p.multiline && p.key === "color") {
        field.color = true;
        field.hint = "A colour as #rrggbb, e.g. #ff8800.";
      }
      break;
    case "target":
      field.widget = "text";
      field.from = "programs";
      field.browse = "file";
      field.hint = "A file, a folder, a program or a web address, e.g. /home/me/notes.txt, firefox or https://example.org.";
      break;
    case "game":
      field.widget = "text";
      field.from = "games";
      field.hint = "A game HubDeck found on this computer, or a launcher's link, e.g. steam://rungameid/730.";
      break;
    case "app":
      field.widget = "text";
      field.from = "apps";
      field.hint = "A program by the name it runs under, e.g. spotify.";
      break;
    case "hotkey":
      field.widget = "hotkey";
      field.from = "specialKeys";
      field.hint = "Keys joined with +, e.g. Ctrl+Shift+F13.";
      break;
    case "profile":
      field.widget = "choice";
      field.from = "profiles";
      field.empty = "—";
      break;
    case "page":
      field.widget = "choice";
      field.from = "pages";
      field.empty = "The main page";
      break;
    case "audioDevice":
      field.widget = "text";
      field.from = `used:${usedKey(p)}`;
      field.hint = "A speaker, headset or microphone by its name, as HubDeck's window lists it (HubDeck gives other programs no list of them).";
      break;
    case "midiPort":
      field.widget = "text";
      field.from = `used:${usedKey(p)}`;
      field.hint = "A MIDI output by its name, as HubDeck's window lists it (HubDeck gives other programs no list of them).";
      break;
    case "named": {
      const what = String(p.what ?? "");
      const service = SERVICES[what.split(".")[0]] ?? what;
      field.widget = "text";
      field.what = what;
      if (what === "spotify.playlist") {
        field.from = "playlists";
        field.hint = "A playlist of yours: listed while Spotify is connected in HubDeck; its name can be typed too.";
      } else {
        field.from = `used:${usedKey(p)}`;
        field.hint = `Its name exactly as ${service} has it (HubDeck gives other programs no list of them).`;
      }
      break;
    }
    case "place":
      field.widget = "text";
      field.from = `used:${usedKey(p)}`;
      field.hint = "A place as Name|latitude|longitude, e.g. Berlin|52.52|13.41 (HubDeck's own window finds these with a city search).";
      break;
    case "secret":
      field.widget = "secret";
      field.hint = "Never shown again. HubDeck keeps the token itself in the system's password store, and only its own window can save one; this holds the name HubDeck gave it. Easier: set the action up on a HubDeck control and pick that control under Already set in HubDeck.";
      break;
    case "picture":
      field.widget = "picture";
      field.hint = "A picture HubDeck keeps, by its name. Choose a file (PNG, JPEG, GIF, WebP or SVG) and Deck Link gives it to HubDeck.";
      break;
    case "petFit":
      field.widget = "fit";
      field.needs = "body";
      // HubDeck: engine/pet.rs, `body_of`
      field.parts = [
        ["size", "Size (%)", 40, 200, 5],
        ["x", "Left and right", -100, 100, 1],
        ["y", "Up and down", -100, 100, 1],
      ];
      break;
    case "steps":
      field.widget = "steps";
      field.conditions = STEP_CONDITIONS;
      break;
    case "modes":
      field.widget = "modes";
      break;
    default:
      field.hint = "A kind of setting Deck Link does not know yet: its value as JSON.";
  }
  return field;
}

/** The fields of an action's settings, in the catalog's order. */
export function fieldsOf(def) {
  return (Array.isArray(def?.params) ? def.params : []).filter((p) => p && typeof p.key === "string").map(fieldOf);
}

/** Whether a field shows for these settings (`when`: another setting has one of these values; `needs`: another one is set). */
export function shownNow(field, params) {
  const values = params && typeof params === "object" ? params : {};
  if (field.needs && !String(values[field.needs] ?? "").trim()) return false;
  if (!field.when) return true;
  return field.when[1].includes(String(values[field.when[0]] ?? ""));
}

/**
 * The actions a multi action's step can run, and the ones a mode of a dial can turn, as
 * `{action, label}`; `skip`: ids that are not offered at all.
 */
export function nestedActions(catalog, skip = new Set()) {
  const steps = [];
  const modes = [];
  for (const def of catalog?.actions ?? []) {
    if (!def || typeof def.id !== "string" || skip.has(def.id)) continue;
    const inputs = Array.isArray(def.inputs) ? def.inputs : [];
    const label = `${def.group || (def.id.includes("/") ? def.id.split("/")[0] : "Other")} · ${def.name}`;
    if (inputs.includes("press") && !NOT_A_STEP.has(def.id)) steps.push({ action: def.id, label });
    if (inputs.includes("turn") && !NOT_A_MODE.has(def.id)) modes.push({ action: def.id, label });
  }
  return { steps, modes };
}

/**
 * The names the user's own profiles already use for the kinds that are typed (an audio device, a
 * MIDI port, a scene of OBS...), by `usedKey`, sorted: offered beside the field. Steps and modes
 * are looked into as well.
 */
export function usedNames(profiles, catalog) {
  const defs = new Map((catalog?.actions ?? []).filter((a) => a && typeof a.id === "string").map((a) => [a.id, a]));
  const typed = new Set(["audioDevice", "midiPort", "named", "place"]);
  const found = new Map();
  const look = (action, params, depth) => {
    const def = defs.get(action);
    if (!def || !params || typeof params !== "object" || depth > 2) return;
    for (const p of def.params ?? []) {
      if (!p || typeof p.key !== "string") continue;
      const value = params[p.key];
      if (typed.has(p.type) && typeof value === "string" && value.trim()) {
        const key = usedKey(p);
        if (!found.has(key)) found.set(key, new Set());
        found.get(key).add(value.trim());
      } else if ((p.type === "steps" || p.type === "modes") && Array.isArray(value)) {
        for (const inner of value) if (inner && typeof inner.action === "string") look(inner.action, inner.params, depth + 1);
      }
    }
  };
  const all = profiles instanceof Map ? [...profiles.values()] : Object.values(profiles ?? {});
  for (const profile of all) {
    for (const binding of Object.values(profile?.controls ?? {})) {
      if (binding && typeof binding.action === "string") look(binding.action, binding.params, 0);
    }
  }
  const out = {};
  for (const key of [...found.keys()].sort()) out[key] = [...found.get(key)].sort();
  return out;
}

/**
 * What HubDeck's lists of programs, games and playlists give a field to pick from, as
 * `{value, label}`: `apps` is `GET /api/apps`, `games` `GET /api/games`, `playlists`
 * `GET /api/spotify/playlists` (null for one that could not be read).
 */
export function pickLists(apps, games, playlists) {
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  const unique = (items) => {
    const seen = new Set();
    return items.filter((i) => i.value && !seen.has(i.value) && seen.add(i.value));
  };
  const installed = Array.isArray(apps?.installed) ? apps.installed : [];
  const recent = Array.isArray(apps?.recent) ? apps.recent : [];
  return {
    // what `core.launch` opens: an installed program's own way to start it
    programs: unique(installed.map((i) => ({ value: text(i?.target), label: text(i?.name) || text(i?.target) }))),
    // a program by the name it runs under: the ones seen running first, then the installed ones
    apps: unique([
      ...recent.map((a) => ({ value: text(a?.exe), label: text(a?.title) ? `${text(a.exe)} (${text(a.title)})` : text(a?.exe) })),
      ...installed.map((i) => ({ value: text(i?.exe), label: text(i?.name) ? `${text(i.exe)} (${text(i.name)})` : text(i?.exe) })),
    ]),
    games: unique((Array.isArray(games) ? games : []).map((g) => ({ value: text(g?.target), label: text(g?.name) || text(g?.target) }))),
    playlists: unique((Array.isArray(playlists?.playlists) ? playlists.playlists : []).map((p) => ({ value: text(p?.playlist), label: text(p?.name) || text(p?.playlist) }))),
    playlistsConnected: playlists?.connected === true,
  };
}

/** An action's settings for a log line: which are set, never their values (one may name a token). */
export function paramsForLog(params) {
  const keys = params && typeof params === "object" && !Array.isArray(params) ? Object.keys(params) : [];
  return keys.length ? `settings ${keys.join(", ")}` : "no settings";
}
