// OpenDeck's own files, as Deck Link uses them: what is set on every deck's keys and dials (its
// profiles), which actions its plugins have (their manifests), and the only files Deck Link writes:
// those of the deck it adds to OpenDeck itself. Nothing here talks to OpenDeck or HubDeck.
//
// Read in OpenDeck's source (2.14.3) and checked against the files a real OpenDeck 2.14.3 wrote:
// - the config folder is Tauri's for the identifier `opendeck` (src-tauri/tauri.conf.json;
//   src-tauri/src/shared.rs `config_dir`); it holds `settings.json` (with OpenDeck's `version`),
//   `plugins/<folder>/manifest.json`, `profiles/<device>.json` (`{selected_profile}`),
//   `profiles/<device>/<profile>.json` (a profile in a folder is `<folder>/<name>.json`) and
//   `images/<device>/<profile>/<context>/<n>.<ext>` (src-tauri/src/store/profiles.rs,
//   store/simplified_profile.rs);
// - a profile file is `{keys: [instance | null], sliders: [instance | null], infobars: []}`, an
//   instance `{action, context: "Keypad.3.0", states, current_state, settings, children}` with the
//   action as OpenDeck made it from the plugin's manifest (src-tauri/src/shared.rs `Action`,
//   `ActionState`; src-tauri/src/plugins/mod.rs `initialise_plugin`); paths inside OpenDeck's config
//   folder are kept relative to it, a picture of the key's own is a file name in its images folder,
//   and a `data:` picture is taken as it is and put into a file by OpenDeck at its next save;
// - OpenDeck reads a device's profile files when the device registers and forgets them when it
//   deregisters, after saving the selected one (src-tauri/src/events/inbound/devices.rs).

import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, sep } from "node:path";

/** The environment variable that names OpenDeck's config folder (for tests and unusual setups). */
export const CONFIG_ENV = "DECKLINK_OPENDECK_FOLDER";

/** The OpenDeck versions whose profile files Deck Link was checked with: 2.14 and later 2.x. */
export const CHECKED_WITH = "2.14.3";

/** A picture bigger than this is left out of a list (a key's icon is a few kilobytes). */
const MAX_PICTURE = 400_000;

/**
 * Where OpenDeck's config folder may be, most likely first. `here` is the plugin's own folder:
 * OpenDeck starts a plugin in `<config>/plugins/<folder>`.
 */
export function configFolders({ env = process.env, platform = process.platform, home = homedir(), here = "" } = {}) {
  if (env[CONFIG_ENV]) return [env[CONFIG_ENV]];
  const folders = [];
  if (here && basename(dirname(here)) === "plugins") folders.push(dirname(dirname(here)));
  if (platform === "win32") {
    if (env.APPDATA) folders.push(join(env.APPDATA, "opendeck"));
  } else if (platform === "darwin") {
    folders.push(join(home, "Library", "Application Support", "opendeck"));
  } else {
    if (env.XDG_CONFIG_HOME) folders.push(join(env.XDG_CONFIG_HOME, "opendeck"));
    folders.push(join(home, ".config", "opendeck"));
    folders.push(join(home, ".var", "app", "me.amankhanna.opendeck", "config", "opendeck"));
  }
  return [...new Set(folders)];
}

/** Whether Deck Link was checked with this OpenDeck's way of keeping profiles (its `version` in settings.json). */
export function checkedVersion(version) {
  const m = /^(\d+)\.(\d+)\./.exec(String(version ?? ""));
  return Boolean(m) && Number(m[1]) === 2 && Number(m[2]) >= 14;
}

const CONTEXT = /^(Keypad|Encoder)\.(\d+)\.(\d+)$/;

function instanceProblem(i, child = false) {
  if (!i || typeof i !== "object") return "an instance that is not an object";
  const a = i.action;
  if (!a || typeof a !== "object" || typeof a.uuid !== "string" || typeof a.plugin !== "string" || typeof a.name !== "string" || !Array.isArray(a.states)) return "an instance without OpenDeck's action fields";
  if (typeof i.context !== "string" || !CONTEXT.test(i.context)) return `a context that is not "Keypad.<n>.<n>" (${String(i.context).slice(0, 40)})`;
  if (!Array.isArray(i.states) || !Number.isInteger(i.current_state) || !("settings" in i)) return "an instance without states, current_state or settings";
  if (i.children != null) {
    if (child || !Array.isArray(i.children)) return "children where OpenDeck 2.14 has none";
    for (const c of i.children) {
      const why = instanceProblem(c, true);
      if (why) return why;
    }
  }
  return null;
}

/** Why a profile file is not as OpenDeck 2.14 writes it, or null when it is. */
export function profileProblem(json) {
  if (!json || typeof json !== "object" || !Array.isArray(json.keys) || !Array.isArray(json.sliders)) return "no keys or sliders list";
  for (const slot of [...json.keys, ...json.sliders]) {
    if (slot === null) continue;
    const why = instanceProblem(slot);
    if (why) return why;
  }
  return null;
}

const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

async function fileAsDataUri(path) {
  const mime = MIME[extname(path).slice(1).toLowerCase()];
  if (!mime) return null;
  try {
    const bytes = await readFile(path);
    if (bytes.length > MAX_PICTURE) return null;
    return `data:${mime};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

/** OpenDeck's `convert_icon`: a manifest's icon without its ending is `.svg`, `@2x.png` or `.png`. */
function convertIcon(path) {
  for (const ending of [".svg", "@2x.png", ".png"]) if (existsSync(path + ending)) return path + ending;
  return path;
}

const FAMILIES = {
  arial: "Liberation Sans",
  "arial black": "Archivo Black",
  "comic sans ms": "Comic Neue",
  courier: "Courier Prime",
  georgia: "Tinos",
  impact: "Anton",
  "microsoft sans serif": "Liberation Serif",
  tahoma: "Open Sans",
  "trebuchet ms": "Fira Sans",
};

const pick = (object, ...names) => {
  for (const name of names) if (object && object[name] !== undefined && object[name] !== null) return object[name];
  return undefined;
};

/** A few words on what an instance does, from its settings: `down: notify-send hi · show: true`. */
export function summary(instance) {
  if (Array.isArray(instance?.children) && instance.children.length) return instance.children.map((c) => c?.action?.name).filter(Boolean).join(instance.action?.uuid === "opendeck.toggleaction" ? " / " : " → ");
  const settings = instance?.settings;
  if (!settings || typeof settings !== "object") return "";
  const parts = [];
  for (const [key, value] of Object.entries(settings)) {
    if (parts.length >= 3) break;
    if (value === "" || value === null || value === false || typeof value === "object") continue;
    const text = String(value).replace(/\s+/g, " ").trim();
    if (!text) continue;
    parts.push(`${key}: ${text.length > 60 ? `${text.slice(0, 59)}…` : text}`);
  }
  return parts.join(" · ");
}

export const slotName = (controller, position) => `${controller === "Encoder" ? "Dial" : "Key"} ${Number(position) + 1}`;

export class OpenDeckFiles {
  #candidates;
  #folder = null;

  /** `folders`: where OpenDeck's config folder may be (see `configFolders`). */
  constructor({ folders }) {
    this.#candidates = folders;
  }

  candidates() {
    return [...this.#candidates];
  }

  /** OpenDeck's config folder: the first candidate that has a `plugins` folder (null: none has). */
  folder() {
    if (this.#folder && existsSync(join(this.#folder, "plugins"))) return this.#folder;
    this.#folder = this.#candidates.find((f) => existsSync(join(f, "plugins"))) ?? null;
    return this.#folder;
  }

  /** OpenDeck's version, from its settings file ("" when it can't be read). */
  async version() {
    try {
      return String(JSON.parse(await readFile(join(this.folder() ?? "", "settings.json"), "utf8")).version ?? "");
    } catch {
      return "";
    }
  }

  /** `{ok: true}` when Deck Link may write its own deck's profile, or `{ok: false, why}`. */
  async canWrite() {
    if (!this.folder()) return { ok: false, why: `OpenDeck's config folder was not found (looked in ${this.#candidates.join(", ")})` };
    const version = await this.version();
    if (!checkedVersion(version)) {
      return { ok: false, version, why: `this is OpenDeck ${version || "of an unknown version"}; Deck Link was checked with OpenDeck ${CHECKED_WITH} and puts nothing on its deck by itself in another` };
    }
    return { ok: true, version };
  }

  // ---------- reading ----------

  /** The plugins in OpenDeck's plugins folder: `[{id (the folder), name, category, manifest}]`. */
  async plugins() {
    const folder = this.folder();
    if (!folder) return [];
    const out = [];
    let entries = [];
    try {
      entries = await readdir(join(folder, "plugins"));
    } catch {
      return [];
    }
    for (const id of entries.sort()) {
      try {
        const manifest = JSON.parse((await readFile(join(folder, "plugins", id, "manifest.json"), "utf8")).replace(/^\uFEFF/, ""));
        if (!Array.isArray(manifest?.Actions ?? manifest?.actions)) continue;
        out.push({ id, name: String(pick(manifest, "Name", "name") ?? id), category: String(pick(manifest, "Category", "category") ?? "Custom"), manifest });
      } catch {}
    }
    return out;
  }

  /** The decks OpenDeck has profiles of: `[{id, profiles: [profile ids]}]`. */
  async devices() {
    const folder = this.folder();
    if (!folder) return [];
    const root = join(folder, "profiles");
    const out = [];
    let entries = [];
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      return [];
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory()) continue;
      out.push({ id: entry.name, profiles: await this.profiles(entry.name) });
    }
    return out;
  }

  /** A deck's profile ids, as OpenDeck lists them (`get_device_profiles`): files, and files one folder down. */
  async profiles(device) {
    const root = join(this.folder() ?? "", "profiles", device);
    const ids = [];
    let entries = [];
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      return [];
    }
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith(".json")) ids.push(entry.name.slice(0, -5));
      else if (entry.isDirectory()) {
        for (const sub of await readdir(join(root, entry.name), { withFileTypes: true }).catch(() => [])) {
          if (sub.isFile() && sub.name.endsWith(".json")) ids.push(`${entry.name}/${sub.name.slice(0, -5)}`);
        }
      }
    }
    return ids.sort();
  }

  /** The profile a deck shows (`profiles/<device>.json`), "Default" when nothing says. */
  async selected(device) {
    const all = await this.profiles(device);
    let wanted = "Default";
    try {
      wanted = String(JSON.parse(await readFile(join(this.folder() ?? "", "profiles", `${device}.json`), "utf8")).selected_profile ?? "Default");
    } catch {}
    return all.includes(wanted) || !all.length ? wanted : all[0];
  }

  profilePath(device, profile) {
    return join(this.folder() ?? "", "profiles", device, ...`${profile}.json`.split("/"));
  }

  /** A profile file: `{keys, sliders}`, null when there is none; throws when it is not as OpenDeck 2.14 writes it. */
  async profile(device, profile) {
    let text;
    try {
      text = await readFile(this.profilePath(device, profile), "utf8");
    } catch {
      return null;
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`${this.profilePath(device, profile)} is not JSON`);
    }
    const why = profileProblem(json);
    if (why) throw new Error(`${this.profilePath(device, profile)} is not as OpenDeck ${CHECKED_WITH} writes profiles (${why})`);
    return json;
  }

  /** A picture named in a profile file, as a `data:` URI (null: none, built into OpenDeck, or unreadable). */
  async picture(device, profile, context, value) {
    if (typeof value !== "string" || !value || value === "actionDefaultImage") return null;
    if (value.startsWith("data:")) return value.length <= MAX_PICTURE * 1.4 ? value : null;
    if (value.startsWith("opendeck/")) return null;
    const folder = this.folder() ?? "";
    const path = /^\d/.test(value) ? join(folder, "images", device, ...profile.split("/"), context, value) : isAbsolute(value) ? value : join(folder, ...value.split("/"));
    return fileAsDataUri(path);
  }

  /** The picture an instance shows before its plugin draws one: its state's own, else the action's. */
  async pictureOf(device, profile, instance) {
    const state = instance.states?.[instance.current_state] ?? instance.states?.[0] ?? {};
    for (const value of [state.image_override, state.image, instance.action?.states?.[instance.current_state]?.image, instance.action?.icon]) {
      const found = await this.picture(device, profile, instance.context, value);
      if (found) return found;
    }
    return null;
  }

  /** The title an instance shows ("" for none). */
  static titleOf(instance) {
    const state = instance.states?.[instance.current_state] ?? instance.states?.[0] ?? {};
    if (state.show === false) return "";
    return String(state.text_override || state.text || "").replace(/\s+/g, " ").trim();
  }

  // ---------- making instances ----------

  /**
   * An action as OpenDeck keeps it in a profile file, made from its plugin's manifest the way
   * OpenDeck does when the plugin starts (`initialise_plugin`): the plugin's folder as `plugin`,
   * icons with their endings, a state without a picture gets the action's icon, Stream Deck's font
   * names become OpenDeck's.
   */
  actionFromManifest(plugin, manifest, a) {
    const config = this.folder() ?? "";
    const dir = join(config, "plugins", plugin);
    const relative = (path) => (path.startsWith(config + sep) ? path.slice(config.length + 1) : path).split(sep).join("/");
    const icon = convertIcon(join(dir, String(pick(a, "Icon", "icon") ?? "")));
    const ownPage = String(pick(a, "PropertyInspectorPath", "property_inspector") ?? "");
    const pluginPage = String(pick(manifest, "PropertyInspectorPath", "property_inspector_path") ?? "");
    const page = ownPage ? join(dir, ownPage) : pluginPage ? join(dir, pluginPage) : "";
    const states = (pick(a, "States", "states") ?? []).map((s) => {
      const image = String(pick(s, "Image", "image") ?? "actionDefaultImage");
      const family = String(pick(s, "FontFamily", "family") ?? "Liberation Sans");
      return {
        image: relative(image === "actionDefaultImage" ? icon : convertIcon(join(dir, image))),
        image_override: pick(s, "ImageOverride", "image_override") ?? null,
        image_scale: Number(pick(s, "ImageScale", "image_scale") ?? 100),
        background_colour: String(pick(s, "BackgroundColour", "background_colour") ?? "#000000"),
        name: String(pick(s, "Name", "name") ?? ""),
        text: String(pick(s, "Title", "text") ?? ""),
        text_override: pick(s, "TitleOverride", "text_override") ?? null,
        show: Boolean(pick(s, "ShowTitle", "show") ?? true),
        colour: String(pick(s, "TitleColor", "colour") ?? "#FFFFFF"),
        stroke_colour: String(pick(s, "TitleStroke", "stroke_colour") ?? "#000000"),
        alignment: String(pick(s, "TitleAlignment", "alignment") ?? "middle"),
        family: FAMILIES[family.toLowerCase().trim()] ?? family,
        style: String(pick(s, "FontStyle", "style") ?? "Regular"),
        size: Number(pick(s, "FontSize", "size") ?? 16) || 16,
        stroke_size: Number(pick(s, "StrokeSize", "stroke_size") ?? 3) || 3,
        underline: Boolean(pick(s, "FontUnderline", "underline") ?? false),
      };
    });
    const e = pick(a, "Encoder", "encoder");
    const t = pick(e, "TriggerDescription", "trigger_description") ?? {};
    const encoderIcon = String(pick(e, "Icon", "icon") ?? "");
    const background = String(pick(e, "background") ?? "");
    return {
      name: String(pick(a, "Name", "name") ?? ""),
      uuid: String(pick(a, "UUID", "uuid") ?? ""),
      plugin,
      tooltip: String(pick(a, "Tooltip", "tooltip") ?? ""),
      icon: relative(icon),
      disable_automatic_states: Boolean(pick(a, "DisableAutomaticStates", "disable_automatic_states") ?? false),
      visible_in_action_list: Boolean(pick(a, "VisibleInActionsList", "visible_in_action_list") ?? true),
      supported_in_multi_actions: Boolean(pick(a, "SupportedInMultiActions", "supported_in_multi_actions") ?? true),
      property_inspector: page ? relative(page) : "",
      controllers: (pick(a, "Controllers", "controllers") ?? ["Keypad"]).map(String),
      encoder: e
        ? {
            // OpenDeck keeps an encoder's own pictures by their whole path, also in the file
            icon: encoderIcon ? convertIcon(join(dir, encoderIcon)) : "",
            stack_color: String(pick(e, "StackColor", "stack_color") ?? ""),
            trigger_description: {
              long_touch: String(pick(t, "LongTouch", "long_touch") ?? ""),
              push: String(pick(t, "Push", "push") ?? ""),
              rotate: String(pick(t, "Rotate", "rotate") ?? ""),
              touch: String(pick(t, "Touch", "touch") ?? ""),
            },
            background: background ? convertIcon(join(dir, background)) : "",
            layout: String(pick(e, "layout") ?? "$X1"),
          }
        : null,
      states,
    };
  }

  /** A new instance of an action, as OpenDeck's `create_instance` makes it: the action's states, no settings. */
  static newInstance(action, controller, position) {
    return { action, context: `${controller}.${position}.0`, states: structuredClone(action.states), current_state: 0, settings: {}, children: null };
  }

  /**
   * A copy of an instance for another place, as OpenDeck's own copy does it (`move_instance` with
   * `retain`): its settings, states and children; a child shows its action's own picture again.
   * The key's own pictures (files in its images folder) come along as `data:` pictures, which
   * OpenDeck puts into the copy's own folder at its next save.
   */
  async copyOf(device, profile, instance, controller, position) {
    const copy = structuredClone(instance);
    copy.context = `${controller}.${position}.0`;
    for (const [i, state] of copy.states.entries()) {
      for (const field of ["image", "image_override"]) {
        const value = state[field];
        if (typeof value !== "string" || !/^\d/.test(value)) continue;
        state[field] = (await this.picture(device, profile, instance.context, value)) ?? (field === "image" ? (copy.action.states?.[i]?.image ?? copy.action.icon) : null);
      }
    }
    if (Array.isArray(copy.children)) {
      for (const [index, child] of copy.children.entries()) {
        child.context = `${controller}.${position}.${index + 1}`;
        child.children = null;
        for (const [i, state] of child.states.entries()) state.image = child.action.states?.[i]?.image || child.action.icon;
      }
    }
    return copy;
  }

  // ---------- writing: only ever the files of Deck Link's own deck ----------

  /** Write a file whole or not at all. */
  async #write(path, text) {
    await mkdir(dirname(path), { recursive: true });
    // OpenDeck takes any `.json`, `.json.temp` and `.json.bak` in the folder for a profile: another ending
    const temporary = `${path}.decklink`;
    await writeFile(temporary, text);
    await rename(temporary, path);
  }

  /** Write a profile of one of Deck Link's own decks, whole or not at all. */
  async writeOwnProfile(device, profile, json) {
    if (!isOwnDeck(device)) throw new Error(`${device} is not Deck Link's deck; not written`);
    const why = profileProblem(json);
    if (why) throw new Error(`not written: the profile made for ${device} has ${why}`);
    await this.#write(this.profilePath(device, profile), JSON.stringify({ keys: json.keys, sliders: json.sliders, infobars: [] }, null, 2));
  }

  /**
   * One of Deck Link's own decks as a new one, `device`: every profile of the deck `from`, their
   * pictures (files in OpenDeck's images folder, which a profile names by their file name alone)
   * and which profile is shown. Its profile `profile`, `had` until now, becomes `next`; the
   * pictures of what is no longer on it are left behind. Nothing of `from` is changed.
   */
  async writeOwnDeck(device, { from, profile, had, next }) {
    if (!isOwnDeck(device)) throw new Error(`${device} is not Deck Link's deck; not written`);
    const pictures = (id) => join(this.folder(), "images", id);
    // OpenDeck names a picture in another key's folder by its path (simplified_profile.rs `normalise_path`)
    const moved = (text) => text.replaceAll(`"images/${from}/`, `"images/${device}/`);
    for (const id of await this.profiles(from)) if (id !== profile) await this.#write(this.profilePath(device, id), moved(await readFile(this.profilePath(from, id), "utf8")));
    await this.writeOwnProfile(device, profile, JSON.parse(moved(JSON.stringify(next))));
    if (existsSync(pictures(from))) {
      const gone = new Set();
      for (const list of ["keys", "sliders"]) for (const [i, was] of had[list].entries()) if (was && next[list][i] !== was) for (const one of [was, ...(was.children ?? [])]) gone.add(join(pictures(from), ...profile.split("/"), one.context));
      await cp(pictures(from), pictures(device), { recursive: true, filter: (path) => !gone.has(path) });
    }
    // as OpenDeck keeps it (store/profiles.rs `DeviceConfig`); it reads it when it first sees the deck
    await this.#write(join(this.folder(), "profiles", `${device}.json`), JSON.stringify({ selected_profile: await this.selected(from) }, null, 2));
  }

  /** Take away what OpenDeck kept for one of Deck Link's own decks that is no longer used. */
  async forgetOwnDeck(device) {
    if (!isOwnDeck(device) || !this.folder()) return;
    const folder = this.folder();
    await rm(join(folder, "profiles", device), { recursive: true, force: true });
    await rm(join(folder, "profiles", `${device}.json`), { force: true });
    await rm(join(folder, "images", device), { recursive: true, force: true });
  }

  async hasOwnDeck(device) {
    return isOwnDeck(device) && Boolean(this.folder()) && (await stat(join(this.folder(), "profiles", device)).then((s) => s.isDirectory(), () => false));
  }
}

/** The ids of the decks Deck Link adds to OpenDeck: `vd-hubdeck`, then `vd-hubdeck-2`, `vd-hubdeck-3`, ... */
export const OWN_DECK = "vd-hubdeck";

export function isOwnDeck(device) {
  return typeof device === "string" && /^vd-hubdeck(-\d+)?$/.test(device);
}

/** The id after this one: OpenDeck's window reads a deck's profile only the first time it sees the deck's id. */
export function nextDeckId(device) {
  const n = /^vd-hubdeck-(\d+)$/.exec(String(device));
  return `${OWN_DECK}-${n ? Number(n[1]) + 1 : 2}`;
}
