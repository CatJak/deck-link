// What can be picked in HubDeck, made readable: the bindings already set in its profiles and the
// actions of its catalog, and what a pick sends to HubDeck. No OpenDeck here either.
//
// Shapes follow HubDeck's local API (HubDeck: app/src-tauri/src/engine/api.rs `/api/catalog`,
// `/api/profiles`, `/api/profiles/<id>`; profile.rs `Binding`, `Look`; actions.rs `ActionDef`).

import { fieldsOf, nestedActions, usedNames } from "./hubdeck-fields.mjs";

/**
 * Actions that show only on their own control: HubDeck refuses to run them anywhere else (HubDeck:
 * app/src-tauri/src/engine/run.rs, `ON_ITS_CONTROL`), so they are not offered as actions, and a
 * binding of one works only while its profile is on HubDeck's deck.
 */
export const ON_ITS_CONTROL = new Set(["core.timer", "core.clock", "core.pomodoro"]);

const KIND_ORDER = ["keys", "dial", "knobs", "faders", "rollers"];
const KIND_NAMES = { keys: "Key", dial: "Dial", knobs: "Knob", faders: "Fader", rollers: "Roller" };
const GESTURES = { hold: "hold", double: "double press" };

/**
 * A control id as HubDeck writes it: `[h<hub>/][<page>/]<kind>[.<n>][:hold|:double]`, e.g.
 * `keys.3`, `dial`, `tools/keys.2:hold`, `h2/keys.0` (HubDeck: api.rs `control_kind`, deck.rs
 * `split_hub`: only `h2`, `h3`... name a hub, hub 1 has no prefix).
 */
export function parseControl(id) {
  let hub = 1;
  let rest = String(id);
  const hubMatch = /^h([1-9][0-9]*)\/(.*)$/.exec(rest);
  if (hubMatch && Number(hubMatch[1]) > 1) {
    hub = Number(hubMatch[1]);
    rest = hubMatch[2];
  }
  let page = null;
  const slash = rest.indexOf("/");
  if (slash >= 0) {
    page = rest.slice(0, slash);
    rest = rest.slice(slash + 1);
  }
  let gesture = null;
  const colon = rest.indexOf(":");
  if (colon >= 0) {
    gesture = rest.slice(colon + 1);
    rest = rest.slice(0, colon);
  }
  const [kind, number] = rest.split(".");
  const index = number === undefined || number === "" ? null : Number(number);
  return { hub, page, kind, index, gesture };
}

/** "Key 4", "Dial", "Knob 2 · hold": a control's name for people (numbers from 1). */
export function controlName(id) {
  const c = typeof id === "string" ? parseControl(id) : id;
  const base = KIND_NAMES[c.kind] ?? c.kind;
  const name = c.kind === "dial" ? (c.index == null ? "Dial" : `Dial ${c.index + 1}`) : c.index == null ? base : `${base} ${c.index + 1}`;
  return c.gesture ? `${name} · ${GESTURES[c.gesture] ?? c.gesture}` : name;
}

/** Where a control is, for a group's heading: "", "Page Tools", "Hub 2", "Hub 2 · page Mix". */
export function placeName(hub, page, pageNames) {
  const pageText = page == null ? "" : `page ${pageNames.get(page) ?? page}`;
  if (hub > 1) return pageText ? `Hub ${hub} · ${pageText}` : `Hub ${hub}`;
  return pageText ? pageText[0].toUpperCase() + pageText.slice(1) : "";
}

/** A label on one line ("" for none). */
export function oneLine(text) {
  return typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
}

/** The inputs an action takes for these params: a key standing in for a turn (`turnOnPress`) can be pressed too (HubDeck: run.rs, `on_press`). */
export function inputsOf(def, params) {
  const inputs = [...(def?.inputs ?? [])];
  const onPress = Number(params?.turnOnPress ?? 0);
  if (onPress && inputs.includes("turn") && !inputs.includes("press")) inputs.push("press");
  return inputs;
}

/** Each param's default, as the action's settings when it is picked. */
export function defaultsOf(def) {
  const params = {};
  for (const p of def?.params ?? []) if (p && typeof p.key === "string") params[p.key] = p.default ?? "";
  return params;
}

function sortKey(c) {
  const kind = KIND_ORDER.indexOf(c.kind);
  const gesture = c.gesture == null ? 0 : c.gesture === "hold" ? 1 : 2;
  return [kind < 0 ? 99 : kind, c.index ?? -1, gesture];
}

function compareKeys(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/**
 * Every binding of every profile, grouped by profile, then hub and page, as the settings page
 * lists them. `index` is `GET /api/profiles`, `profiles` a Map of id -> `GET /api/profiles/<id>`.
 * Controls that run nothing, actions HubDeck does not know (a plugin not installed) and drafts are
 * left out and counted in `hidden`.
 */
export function bindingGroups(index, profiles, catalog) {
  const defs = new Map((catalog?.actions ?? []).map((a) => [a.id, a]));
  const groups = [];
  const hidden = { nothing: 0, unknown: 0, drafts: 0 };
  for (const summary of index?.profiles ?? []) {
    if (summary.draft) {
      hidden.drafts++;
      continue;
    }
    const profile = profiles.get(summary.id);
    if (!profile) continue;
    const pageOrder = (profile.pages ?? []).map((p) => p.id);
    const pageNames = new Map((profile.pages ?? []).map((p) => [p.id, p.name]));
    const buckets = new Map();
    for (const [control, binding] of Object.entries(profile.controls ?? {})) {
      if (!binding || typeof binding.action !== "string" || !binding.action) {
        hidden.nothing++;
        continue;
      }
      const def = defs.get(binding.action);
      if (!def) {
        hidden.unknown++;
        continue;
      }
      const c = parseControl(control);
      const key = `${c.hub}\u0000${c.page ?? ""}`;
      if (!buckets.has(key)) buckets.set(key, { hub: c.hub, page: c.page, items: [] });
      buckets.get(key).items.push({
        profile: profile.id,
        control,
        name: controlName(c),
        label: oneLine(binding.look?.label) || def.name,
        action: def.name,
        actionId: def.id,
        inputs: inputsOf(def, binding.params),
        onlyOnDeck: ON_ITS_CONTROL.has(def.id),
        sort: sortKey(c),
      });
    }
    const pagePlace = (page) => (page == null ? -1 : pageOrder.indexOf(page) < 0 ? 999 : pageOrder.indexOf(page));
    const ordered = [...buckets.values()].sort((a, b) => a.hub - b.hub || pagePlace(a.page) - pagePlace(b.page) || String(a.page).localeCompare(String(b.page)));
    for (const bucket of ordered) {
      bucket.items.sort((a, b) => compareKeys(a.sort, b.sort));
      groups.push({
        profile: { id: profile.id, name: profile.name },
        title: profile.name,
        place: placeName(bucket.hub, bucket.page, pageNames),
        active: index.active === profile.id,
        items: bucket.items.map(({ sort, ...item }) => item),
      });
    }
  }
  return { groups, hidden };
}

/**
 * Every action of the catalog, grouped as the catalog groups them (HubDeck's own groups, then one
 * per plugin: a plugin's action ids are `<plugin id>/<action id>`). Actions HubDeck runs only on
 * their own control are left out and counted.
 */
export function actionGroups(catalog) {
  const groups = [];
  const byTitle = new Map();
  let hidden = 0;
  for (const def of catalog?.actions ?? []) {
    if (!def || typeof def.id !== "string") continue;
    if (ON_ITS_CONTROL.has(def.id)) {
      hidden++;
      continue;
    }
    const plugin = def.id.includes("/");
    const title = def.group || (plugin ? def.id.split("/")[0] : "Other");
    if (!byTitle.has(title)) {
      const group = { title, plugin, items: [] };
      byTitle.set(title, group);
      groups.push(group);
    }
    byTitle.get(title).items.push({
      action: def.id,
      name: def.name,
      description: def.description ?? "",
      icon: def.icon ?? "",
      inputs: def.inputs ?? [],
      params: Array.isArray(def.params) ? def.params : [],
      // each setting's field, for the settings page (lib/hubdeck-fields.mjs)
      fields: fieldsOf(def),
    });
  }
  return { groups, hidden };
}

/**
 * What the fields of an action's settings pick from: profiles and pages, HubDeck's special keys,
 * the actions a step or a mode can run, and the names the user's profiles already use for the
 * kinds that are typed (lib/hubdeck-fields.mjs).
 */
export function choices(index, profiles, catalog) {
  const list = (index?.profiles ?? []).filter((p) => !p.draft).map((p) => ({ id: p.id, name: p.name }));
  const pages = [];
  for (const p of list) for (const page of profiles.get(p.id)?.pages ?? []) pages.push({ id: page.id, name: page.name, profile: p.name });
  const nested = nestedActions(catalog, ON_ITS_CONTROL);
  return {
    profiles: list,
    pages,
    specialKeys: (Array.isArray(catalog?.specialKeys) ? catalog.specialKeys : []).filter((k) => typeof k === "string"),
    steps: nested.steps,
    modes: nested.modes,
    used: usedNames(profiles, catalog),
  };
}

/**
 * What a key's settings pick: `{type: "binding", profile, control}`, `{type: "action", action,
 * params}`, or null for nothing (or settings that make no sense).
 */
export function pickOf(settings) {
  const s = settings && typeof settings === "object" ? settings : {};
  if (typeof s.control === "string" && s.control && typeof s.profile === "string" && s.profile) {
    return { type: "binding", profile: s.profile, control: s.control };
  }
  if (typeof s.action === "string" && s.action) {
    const params = s.params && typeof s.params === "object" && !Array.isArray(s.params) ? s.params : {};
    return { type: "action", action: s.action, params };
  }
  return null;
}

/**
 * The body of `POST /api/run` for a pick (HubDeck: docs/PLUGINS.md, "Running an action"; run.rs
 * `check`): `kind` is `down`, `up`, `press` or `turn` (with `value`, the detents).
 */
export function runBody(pick, kind, value) {
  const body = pick.type === "binding" ? { profile: pick.profile, control: pick.control } : { action: pick.action, params: pick.params };
  body.kind = kind;
  if (kind === "turn") body.value = value;
  return body;
}

/** Fields of a look that a key picture shows (no lights). */
const DRAWN = ["label", "icon", "bg", "fg", "iconColor", "style", "image", "fit", "labelPos", "iconSize", "bg2", "angle", "gloss", "pattern", "skin"];

/**
 * A look to draw with `POST /api/preview {look}` (HubDeck: api.rs `preview`) when HubDeck has no
 * picture of the pick itself: an action's icon and name, or a binding's own look (on a knob,
 * fader or roller, which have no screen) with the action's icon and name where it has none.
 */
export function lookOf(def, binding) {
  const look = {};
  for (const field of DRAWN) if (binding?.look?.[field] != null) look[field] = binding.look[field];
  if (!look.icon && !look.image && def?.icon) look.icon = def.icon;
  if (!look.label && def?.name) look.label = def.name;
  return look;
}

/**
 * One letter as people count them: an emoji can be several code points (a flag, a skin tone, several
 * joined by U+200D), and each of them two characters here. The StreamController plugin counts by the
 * same rules (decklink/hubdeck_lists.py, `_LETTER`).
 */
const JOINS = "[\\u0300-\\u036f\\u20e3\\ufe0e\\ufe0f\\u{1f3fb}-\\u{1f3ff}\\u{e0020}-\\u{e007f}]*";
const LETTER = new RegExp(`[\\u{1f1e6}-\\u{1f1ff}]{2}|.${JOINS}(?:\\u200d.${JOINS})*`, "gsu");

/**
 * A short title for a key, at most three lines of eight letters (what fits on a key at OpenDeck's
 * default title size). No emoji is cut in pieces: OpenDeck throws a message with half of one away.
 */
export function shortTitle(text, width = 8, lines = 3) {
  const words = oneLine(text).split(" ").filter(Boolean).map((w) => w.match(LETTER));
  const out = [];
  let line = [];
  for (let word of words) {
    while (word.length > width) {
      if (line.length) {
        out.push(line);
        line = [];
      }
      out.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!line.length) line = word;
    else if (line.length + 1 + word.length <= width) line = [...line, " ", ...word];
    else {
      out.push(line);
      line = word;
    }
  }
  if (line.length) out.push(line);
  if (out.length > lines) {
    out.length = lines;
    out[lines - 1] = [...out[lines - 1].slice(0, width - 1), "…"];
  }
  return out.map((l) => l.join("")).join("\n");
}
