// The deck Deck Link adds to OpenDeck, "HubDeck (Deck Link)": the place where the OpenDeck actions
// live that HubDeck's controls run. A HubDeck control set to "OpenDeck or StreamController action"
// (Deck Link's HubDeck plugin) for OpenDeck presses or turns one key or dial of it and shows the
// picture OpenDeck draws for it.
//
// Nobody has to open that deck in OpenDeck: when an action is picked in HubDeck, this file puts it
// on a free key by itself, as a copy of a key of another deck ("Already set in OpenDeck") or as a
// new instance of an action of any plugin ("Any OpenDeck action"). An action dragged onto the deck
// in OpenDeck's window is listed in HubDeck too.
//
// OpenDeck's side of a deck (src-tauri/src/events/inbound/devices.rs, outbound/devices.rs): a plugin
// with `DeviceNamespace` in its manifest registers a device whose id starts with those two letters,
// then sends `keyDown`, `keyUp`, `encoderChange`, `encoderDown` and `encoderUp` for it, as a deck's
// driver does; OpenDeck sends each key's picture back as `setImage {device, controller, position,
// image}` (a JPEG data URI drawn by OpenDeck's window, with the title; a dial's as the Stream Deck +
// strip, 200 x 100; null for a key with no action; no position: every key at once) and
// `setBrightness` (0 while OpenDeck lets the deck sleep, src-tauri/src/device_sleep.rs).
//
// How an action gets onto the deck without OpenDeck's window. OpenDeck has no message that makes
// an instance (src-tauri/src/events/inbound/mod.rs: only its own window can, `create_instance`).
// It does read a device's profile files when the device registers, and saves and forgets them when
// it deregisters. So: deregister the deck (OpenDeck saves it), write its profile file with the new
// instance in it (lib/opendeck-files.mjs), register it again. OpenDeck's window reads a deck's
// profile only the first time it sees the deck's id (src/components/DeviceSelector.svelte,
// `registered`) and draws the pictures from what it read, so the deck comes back under the next id
// (`vd-hubdeck-2`, `-3`, ...): with the old id the new key would run but stay without a picture
// (tried in OpenDeck 2.14.3). Only this deck's own files are ever written.
//
// The deck can have several profiles, as any deck in OpenDeck's window. All of them, their pictures
// and which one is shown go along to the next id. Picks are always put on the same one (`HOME`).
// A press names only a place, and OpenDeck runs what the profile it shows has there
// (outbound/keypad.rs `key_down`), so a pick runs while that one is shown; when it is not, HubDeck
// is told so and the choice is left to the owner.

import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { LINK_FILE, LinkClient } from "./link.mjs";
import { CHECKED_WITH, OWN_DECK, OpenDeckFiles, isOwnDeck, nextDeckId, slotName, summary } from "./opendeck-files.mjs";

export { isOwnDeck };

/** Deck Link's HubDeck plugin (a Stream Deck-format plugin in HubDeck's plugins folder) and its one action, as HubDeck names it in a profile. */
export const HUBDECK_PLUGIN_UUID = "io.github.catjak.decklink.for-hubdeck";
export const HUBDECK_PLUGIN_FOLDER = `${HUBDECK_PLUGIN_UUID}.sdPlugin`;
export const HUBDECK_ACTION = `${HUBDECK_PLUGIN_UUID}/${HUBDECK_PLUGIN_UUID}.opendeck`;
/** Deck Link 0.2's HubDeck plugin (HubDeck's own format), which this version does not link to. */
export const OLD_HUBDECK_PLUGIN_ID = "io.github.catjak.decklink";
/** Where Deck Link's HubDeck plugin keeps the link file: next to HubDeck's plugins folder, not in it (HubDeck serves a plugin's own files to any program on this computer). */
export const LINK_FOLDER = "deck-link";
/** This plugin's folder in OpenDeck, and its own action there: neither is offered to HubDeck. */
export const OWN_PLUGIN = "io.github.catjak.decklink.sdPlugin";

/**
 * The deck in OpenDeck. Its id starts with the manifest's `DeviceNamespace` ("vd"), and sorts after
 * Elgato's `sd-` ids: OpenDeck's window shows the first device by id when it starts. It starts with
 * 3 rows of 8 keys and 4 dials (as much as OpenDeck's window shows without scrolling) and grows by
 * rows as more is picked. Type 7 is the Stream Deck + in the Stream Deck SDK's numbering, a deck
 * with keys and dials.
 */
export const DEVICE = Object.freeze({ id: OWN_DECK, name: "HubDeck (Deck Link)", rows: 3, columns: 8, encoders: 4, type: 7 });
/** OpenDeck counts a deck's places in a byte. */
const MAX_ROWS = 31;
const MAX_DIALS = 32;
/** A key made for HubDeck is not taken away again within this time (its HubDeck control may not be saved yet). */
const YOUNG_MS = 60_000;
/** The pictures of one answer with the lists together stay under this (a line of the link holds 8,000,000 characters). */
const MAX_PICTURES = 5_000_000;
/** How long OpenDeck gets to answer when the deck is taken away or put back. */
const DEVICE_MS = 4000;
/** How long nothing more has to come for the settings OpenDeck sent to be the ones of now. */
const QUIET_MS = 150;
/** The profile picks are put on: the one OpenDeck makes for a new deck (src-tauri/src/store/profiles.rs `get_device_profiles`). */
const HOME = "Default";

/** Whether a HubDeck action id is Deck Link's own ("OpenDeck or StreamController action"; 0.2's "OpenDeck key" and "OpenDeck dial"). */
export function isDeckLinkAction(action) {
  return typeof action === "string" && (action.startsWith(`${HUBDECK_PLUGIN_UUID}/`) || action.startsWith(`${OLD_HUBDECK_PLUGIN_ID}/`));
}

/**
 * Deck Link's HubDeck plugin in HubDeck's plugins folders (the data folders are the candidates of
 * lib/hubdeck.mjs): `{folder, data}` of this version's, `old` the folder of 0.2's if that is there.
 */
export async function findHubDeckPlugin(dataFolders) {
  const found = { folder: null, data: null, old: null };
  for (const data of dataFolders) {
    const plugins = join(data, "plugins");
    let entries = [];
    try {
      entries = await readdir(plugins, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      try {
        const manifest = JSON.parse(await readFile(join(plugins, entry.name, "manifest.json"), "utf8"));
        const uuid = manifest?.UUID ?? (entry.name.endsWith(".sdPlugin") ? entry.name.slice(0, -9) : null);
        if (uuid === HUBDECK_PLUGIN_UUID && Array.isArray(manifest?.Actions)) {
          if (!found.folder) Object.assign(found, { folder: join(plugins, entry.name), data });
        } else if (manifest?.id === OLD_HUBDECK_PLUGIN_ID) found.old ??= join(plugins, entry.name);
      } catch {}
    }
  }
  return found;
}

/** Something a pick could not do; `problem` is for the settings page, `message` for people. */
class DeckError extends Error {
  constructor(problem, message) {
    super(message);
    this.problem = problem;
  }
}

const slotKey = (controller, position) => `${controller === "Encoder" ? "dial" : "key"}:${position}`;
/** What a profile has at a place ("key:5"). */
const at = (profile, name) => (name.startsWith("dial:") ? profile?.sliders : profile?.keys)?.[Number(name.split(":")[1])] ?? null;
/** Why something on the profile `home` of the deck does not run while OpenDeck shows `shown`, and what to do about it. */
const notShown = (home, shown) => `it is on the profile "${home}" of the deck "${DEVICE.name}", and OpenDeck shows the profile "${shown}" of that deck. It runs once you choose "${home}" for that deck in OpenDeck's window.`;
/** The rows and dials a deck needs for all of these profiles: OpenDeck cuts off what a profile has past them (store/profiles.rs `get_profile_store_mut`). */
const sizeFor = (profiles) => ({
  rows: Math.min(MAX_ROWS, Math.max(DEVICE.rows, ...profiles.map((p) => Math.ceil(p.keys.length / DEVICE.columns)))),
  encoders: Math.min(MAX_DIALS, Math.max(DEVICE.encoders, ...profiles.map((p) => p.sliders.length))),
});
const sameSource = (a, b) => Boolean(a && b) && a.device === b.device && a.profile === b.profile && a.controller === b.controller && Number(a.position) === Number(b.position) && a.action === b.action;

export class LinkedDeck {
  #od;
  #hd;
  #files;
  #info;
  #version;
  #log;
  #debugFile;
  #debugCheckedAt = 0;
  #debugOn = false;
  #debugAlways;
  #statusFile;
  #statusSaid = "";
  #retryMs;
  #youngMs;
  #link = null;
  /** the deck as registered with OpenDeck now */
  #device = { ...DEVICE };
  /** the id the deck had before this one: kept until the next change, then taken away */
  #previous = null;
  #registered = false;
  /** global settings as OpenDeck last gave them; `deck` and `made` in them are this file's */
  #global = null;
  #globalWaiting = [];
  /** "key:5" -> { action, from, at }: the keys this file made, and from what */
  #made = {};
  /** where HubDeck's Deck Link plugin was found, and the data folders looked in then */
  #found = null;
  #foundIn = "";
  #saidMissing = false;
  #saidOld = false;
  /** "key:3" / "dial:1" -> the last picture OpenDeck sent for it (null: nothing on it) */
  #images = new Map();
  /** what is on the deck, as last told to HubDeck */
  #slots = [];
  /** the places of the deck ("key:5") with an action on the profile OpenDeck shows */
  #here = new Set();
  /** keys and dials pressed from HubDeck and not let go yet: released if the link ends */
  #down = new Set();
  /** OpenDeck set the deck's brightness to 0: it sleeps, and takes the next press only to wake */
  #asleep = false;
  /** decks OpenDeck has now: id -> { name, rows, columns } */
  #devices = new Map();
  /** who waits for OpenDeck to say a deck came or went: "here vd-hubdeck-2" -> resolve */
  #waiting = new Map();
  /** changes of the deck go one after the other */
  #chain = Promise.resolve();
  #changing = false;
  /** the deck being added in place of the one taken away: `{id, early}`, `early` the pictures OpenDeck sent for it before it took over */
  #coming = null;
  #describeTimer = null;

  /**
   * `opendeck`: an OpenDeck (lib/opendeck.mjs); `hubdeck`: a HubDeck (lib/hubdeck.mjs), for where
   * its data folder is and which controls use the deck; `files`: an OpenDeckFiles; `info`: what
   * OpenDeck gave the plugin at its start; `version`: Deck Link's; `statusFile`: where to write how
   * things stand, for HubDeck's plugin to read while the two are not linked; `retryMs`: how often
   * to look for HubDeck's plugin while not linked; `youngMs`: how long a key made for HubDeck is
   * kept though no HubDeck control uses it (its control may not be saved yet).
   */
  constructor({ opendeck, hubdeck, files, info = {}, version = "?", log, debugFile = null, debug = false, statusFile = null, retryMs = 3000, youngMs = YOUNG_MS }) {
    this.#od = opendeck;
    this.#hd = hubdeck;
    this.#files = files;
    this.#info = info;
    this.#version = version;
    this.#log = log;
    this.#debugFile = debugFile;
    this.#debugAlways = debug;
    this.#statusFile = statusFile;
    this.#retryMs = retryMs;
    this.#youngMs = youngMs;
    for (const d of Array.isArray(info?.devices) ? info.devices : []) if (d?.id) this.#devices.set(d.id, { name: d.name ?? d.id, rows: d.size?.rows, columns: d.size?.columns });
    const on = (event, handler) =>
      opendeck.on(event, (m) => {
        try {
          handler.call(this, m);
        } catch (e) {
          this.#log(`${event}: ${e?.stack ?? e}`);
        }
      });
    on("setImage", this.#image);
    on("setBrightness", (m) => {
      if (m.device === this.#device.id) this.#asleep = Number(m.brightness) === 0;
    });
    on("deviceDidConnect", (m) => {
      this.#devices.set(m.device, { name: m.deviceInfo?.name ?? m.device, rows: m.deviceInfo?.size?.rows, columns: m.deviceInfo?.size?.columns });
      this.#heard(`here ${m.device}`);
    });
    on("deviceDidDisconnect", (m) => {
      this.#devices.delete(m.device);
      this.#heard(`gone ${m.device}`);
    });
    on("didReceiveGlobalSettings", this.#globalSettings);
  }

  #debug(line) {
    if (this.#debugFile && Date.now() - this.#debugCheckedAt > 3000) {
      this.#debugCheckedAt = Date.now();
      this.#debugOn = existsSync(this.#debugFile);
    }
    if (this.#debugOn || this.#debugAlways) this.#log(`debug: ${line}`);
  }

  get linked() {
    return Boolean(this.#link?.connected);
  }

  get device() {
    return this.#device.id;
  }

  /** Starts once OpenDeck has given the plugin's global settings (they say which deck id is in use). */
  async start() {
    await this.#haveGlobal();
    await this.#restore();
    this.#link = new LinkClient({ find: () => this.#linkFile(), log: (line) => this.#log(line), retryMs: this.#retryMs });
    this.#link.on("up", () => {
      this.#status();
      this.#up().catch((e) => this.#log(`link up: ${e?.stack ?? e}`));
    });
    this.#link.on("down", () => {
      this.#status();
      this.#released();
    });
    this.#link.on("message", (m) => {
      Promise.resolve()
        .then(() => this.#fromHubDeck(m))
        .catch((e) => this.#log(`from HubDeck: ${e?.stack ?? e}`));
    });
    this.#link.start();
  }

  stop() {
    this.#link?.close();
  }

  /**
   * How things stand, in a file in the plugin's own folder: no secrets. HubDeck's plugin reads it
   * while the two are not linked, to say what is missing (its lib/opendeck-side.mjs).
   */
  #status() {
    if (!this.#statusFile) return;
    const status = { version: this.#version, pid: process.pid, linked: this.linked, hubdeck: { looked: this.#hd.candidates().map((f) => join(f, "plugins")), plugin: this.#found?.folder ?? null, old: this.#found?.old ?? null } };
    const text = JSON.stringify(status, null, 2);
    if (text === this.#statusSaid) return;
    this.#statusSaid = text;
    writeFile(this.#statusFile, text).catch((e) => this.#debug(`status file: ${e?.message ?? e}`));
  }

  // ---------- which deck, and what this file made on it ----------

  #haveGlobal() {
    if (this.#global) return Promise.resolve();
    return new Promise((resolve) => {
      this.#globalWaiting.push(resolve);
      // an OpenDeck that never answers: go on with the first deck id
      const timer = setTimeout(resolve, 2000);
      timer.unref?.();
    });
  }

  #globalSettings(m) {
    const settings = m.payload?.settings && typeof m.payload.settings === "object" ? m.payload.settings : {};
    const first = !this.#global;
    this.#global = settings;
    if (first) {
      if (settings.made && typeof settings.made === "object") this.#made = { ...settings.made };
      for (const resolve of this.#globalWaiting.splice(0)) resolve();
    } else if (JSON.stringify(settings.deck ?? null) !== JSON.stringify(this.#deckSetting()) || JSON.stringify(settings.made ?? {}) !== JSON.stringify(this.#made)) {
      // a settings page saved the settings it had read earlier: this file's part is put back
      this.#saveGlobal();
    }
    // HubDeck's data folder may have changed in the settings page
    this.#found = null;
    this.#link?.soon();
  }

  #deckSetting() {
    return this.#device.id === OWN_DECK && !this.#previous ? null : { id: this.#device.id, previous: this.#previous ?? null };
  }

  #saveGlobal() {
    const settings = { ...(this.#global ?? {}), made: this.#made };
    const deck = this.#deckSetting();
    if (deck) settings.deck = deck;
    else delete settings.deck;
    this.#global = settings;
    this.#od.setGlobalSettings(settings);
  }

  /** The deck as it was left: its id from the global settings, its size from its profile file. */
  async #restore() {
    const wanted = this.#global?.deck?.id;
    let id = OWN_DECK;
    if (isOwnDeck(wanted) && (await this.#files.hasOwnDeck(wanted))) {
      id = wanted;
      this.#previous = isOwnDeck(this.#global.deck.previous) ? this.#global.deck.previous : null;
    } else {
      // OpenDeck lost the plugin's settings (or never had them): the newest deck it has files of
      const number = (d) => Number(d.split("-")[2] ?? 1);
      const had = (await this.#files.devices()).map((d) => d.id).filter(isOwnDeck).sort((a, b) => number(b) - number(a));
      if (had.length) id = had[0];
      if (wanted || had.length > 1) this.#log(`OpenDeck's settings of Deck Link do not say which deck is in use${had.length ? `; going on with the newest one it has files of (${id})` : ""}.`);
    }
    this.#device = { ...DEVICE, id, ...sizeFor([...(await this.#profilesOf(id)).values()]) };
  }

  /** Every profile of a deck of ours, by its id; one that cannot be read as an empty one, said in the log. */
  async #profilesOf(id) {
    const profiles = new Map();
    for (const profileId of await this.#files.profiles(id)) {
      const profile = await this.#files.profile(id, profileId).catch((e) => void this.#log(e?.message ?? String(e)));
      profiles.set(profileId, profile ?? { keys: [], sliders: [] });
    }
    return profiles;
  }

  /**
   * The profile of the deck that picks are put on. When the owner renamed it in OpenDeck's window,
   * it is the one with the keys made here.
   */
  async #home(id) {
    const all = await this.#files.profiles(id);
    if (!all.length || all.includes(HOME)) return HOME;
    const profiles = await this.#profilesOf(id);
    const made = (profile) => Object.entries(this.#made).filter(([name, m]) => at(profile, name)?.action.uuid === m.action).length;
    let home = await this.#files.selected(id);
    for (const [profileId, profile] of profiles) if (made(profile) > made(profiles.get(home))) home = profileId;
    return home;
  }

  /** `link.json` of HubDeck's Deck Link plugin, or null while it is not installed. Adds the deck once it is. */
  async #linkFile() {
    const looked = this.#hd.candidates();
    const key = looked.join("\u0000");
    if (!this.#found?.folder || this.#foundIn !== key || !existsSync(join(this.#found.folder, "manifest.json"))) {
      this.#found = await findHubDeckPlugin(looked);
      this.#foundIn = key;
    }
    this.#status();
    if (this.#found.old && !this.#saidOld) {
      this.#saidOld = true;
      this.#log(`HubDeck still has Deck Link 0.2's plugin in ${this.#found.old}: this version does not link to it. Delete that folder and install "${HUBDECK_PLUGIN_FOLDER}" in HubDeck (see Deck Link's README).`);
    }
    if (!this.#found.folder) {
      if (!this.#saidMissing) {
        this.#saidMissing = true;
        this.#log(`HubDeck's Deck Link plugin is not installed (looked for ${HUBDECK_PLUGIN_FOLDER} in ${looked.map((f) => join(f, "plugins")).join(", ")}): HubDeck's controls cannot run OpenDeck's actions until it is.`);
      }
      return null;
    }
    if (this.#saidMissing || !this.#registered) this.#log(`HubDeck's Deck Link plugin found in ${this.#found.folder}.`);
    this.#saidMissing = false;
    this.#register();
    return join(this.#found.data, LINK_FOLDER, LINK_FILE);
  }

  #register() {
    if (this.#registered || this.#changing) return;
    this.#registered = true;
    this.#od.registerDevice({ ...this.#device });
    this.#log(`added the deck "${this.#device.name}" to OpenDeck (${this.#device.rows} x ${this.#device.columns} keys, ${this.#device.encoders} dials, id ${this.#device.id}).`);
  }

  #heard(what) {
    const resolve = this.#waiting.get(what);
    if (!resolve) return;
    this.#waiting.delete(what);
    resolve(true);
  }

  /** Resolves true once OpenDeck says the deck came ("here") or went ("gone"), false when it does not within `ms`. */
  #waitFor(what, ms = DEVICE_MS) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(what);
        resolve(false);
      }, ms);
      this.#waiting.set(what, (ok) => {
        clearTimeout(timer);
        resolve(ok);
      });
    });
  }

  // ---------- OpenDeck to HubDeck: pictures, and what is on the deck ----------

  #image(m) {
    if (this.#coming && m.device === this.#coming.id) return void this.#coming.early.push(m);
    if (m.device !== this.#device.id) return;
    const image = typeof m.image === "string" && m.image.startsWith("data:") ? m.image : null;
    if (m.position == null) {
      // the whole deck cleared (another profile of it was chosen in OpenDeck's window)
      for (const name of [...this.#images.keys()]) this.#picture(name, null);
      this.#describeSoon();
      return;
    }
    const controller = m.controller === "Encoder" ? "Encoder" : "Keypad";
    const index = Number(m.position);
    if (!Number.isInteger(index) || index < 0 || index >= (controller === "Encoder" ? this.#device.encoders : this.#device.rows * this.#device.columns)) return;
    this.#picture(slotKey(controller, index), image);
    // a key that got its first picture, or lost it: something was put on the deck in OpenDeck's window, or taken off
    if (Boolean(image) !== this.#here.has(slotKey(controller, index))) this.#describeSoon();
  }

  #picture(name, image) {
    if (this.#images.has(name) && this.#images.get(name) === image) return;
    this.#images.set(name, image);
    const [control, index] = name.split(":");
    this.#link?.send({ type: "image", control, index: Number(index), image });
  }

  #describeSoon() {
    clearTimeout(this.#describeTimer);
    this.#describeTimer = setTimeout(() => this.#describe().catch((e) => this.#log(`reading the deck's profile: ${e?.message ?? e}`)), 400);
    this.#describeTimer.unref?.();
  }

  /** Plugin folder -> the plugin's name. */
  async #pluginNames() {
    const names = new Map([["opendeck", "OpenDeck"]]);
    for (const p of await this.#files.plugins()) names.set(p.id, p.name);
    return names;
  }

  #deviceName(id) {
    return this.#devices.get(id)?.name ?? id;
  }

  /** What HubDeck is told of an action on the deck. */
  #slot(instance, controller, position, names, made) {
    return {
      control: controller === "Encoder" ? "dial" : "key",
      index: position,
      action: instance.action.uuid,
      name: instance.action.name,
      plugin: names.get(instance.action.plugin) ?? instance.action.plugin,
      title: OpenDeckFiles.titleOf(instance),
      summary: summary(instance),
      settings: Boolean(instance.action.property_inspector),
      made: Boolean(made),
      from: made?.from ? { ...made.from, deviceName: this.#deviceName(made.from.device), where: slotName(made.from.controller, made.from.position) } : null,
    };
  }

  /**
   * What is on the deck now, read from its profile file, and told to HubDeck: what the profile
   * OpenDeck shows has. While that is not the one picks are put on, the keys made here are told of
   * instead at their places (`elsewhere`), with what to do for them to run: a HubDeck control names
   * a place, and what the shown profile has there is not what was picked for it.
   */
  async #describe() {
    if (this.#changing) return;
    const id = this.#device.id;
    const shown = await this.#files.selected(id);
    const home = await this.#home(id);
    const names = await this.#pluginNames();
    const slots = [];
    const here = new Set();
    for (const profileId of new Set([home, shown])) {
      const profile = await this.#files.profile(id, profileId);
      for (const [list, controller] of [
        [profile?.keys ?? [], "Keypad"],
        [profile?.sliders ?? [], "Encoder"],
      ]) {
        for (const [position, instance] of list.entries()) {
          if (!instance) continue;
          const made = profileId === home ? this.#made[slotKey(controller, position)] : null;
          const mine = made && made.action === instance.action.uuid ? made : null;
          const slot = this.#slot(instance, controller, position, names, mine);
          if (profileId === shown) {
            here.add(slotKey(controller, position));
            if (!slots.some((s) => s.control === slot.control && s.index === slot.index)) slots.push(slot);
          } else if (mine) slots.push({ ...slot, summary: `Runs once the profile "${home}" is chosen in OpenDeck, which shows "${shown}"`, elsewhere: notShown(home, shown) });
        }
      }
    }
    this.#slots = slots;
    this.#here = here;
    this.#link?.send({ type: "slots", slots, profile: shown });
    this.#debug(`the deck has ${slots.length} actions (profile ${shown})`);
  }

  async #up() {
    const can = await this.#files.canWrite();
    this.#link.send({ type: "hello", version: this.#version, opendeck: can.version ?? (await this.#files.version()), place: can.ok, why: can.ok ? "" : can.why });
    this.#link.send({ type: "deck", id: this.#device.id, keys: this.#device.rows * this.#device.columns, dials: this.#device.encoders, columns: this.#device.columns, name: this.#device.name });
    for (const [name, image] of this.#images) {
      const [control, index] = name.split(":");
      this.#link.send({ type: "image", control, index: Number(index), image });
    }
    this.#debug(`sent HubDeck ${this.#images.size} pictures`);
    await this.#describe().catch((e) => this.#log(`reading the deck's profile: ${e?.message ?? e}`));
  }

  // ---------- HubDeck to OpenDeck: presses and turns ----------

  /**
   * With OpenDeck's "sleep after" set, a sleeping deck takes the next key or dial event only to wake
   * (device_sleep.rs `note_activity`). A release of a position past the keys wakes it and does
   * nothing else (outbound/keypad.rs `key_up`: no key went down there), so the press after it
   * counts, or the release of a key that was held until the deck slept.
   */
  #wake() {
    if (!this.#asleep) return;
    this.#asleep = false;
    this.#od.keyUp(this.#device.id, this.#device.rows * this.#device.columns);
    this.#debug("woke the deck first: OpenDeck had it asleep");
  }

  #fromHubDeck(m) {
    const index = Number(m.index);
    const id = this.#device.id;
    // What was picked is on another profile than the one OpenDeck shows: OpenDeck would run whatever
    // that one has at the place. Only the release of a push from before still goes to OpenDeck.
    const elsewhere = ["key", "dial"].includes(m.type) ? this.#slotAt(m.type, index)?.elsewhere : null;
    if (elsewhere && !this.#down.has(`${m.type}:${index}`)) {
      if (m.type === "key" ? m.down : m.event === "down") this.#pressed(m.type, index);
      return this.#debug(`from HubDeck: ${m.type} ${index + 1} does not run: ${elsewhere}`);
    }
    if (m.type === "key") {
      if (!Number.isInteger(index) || index < 0 || index >= this.#device.rows * this.#device.columns) return this.#debug(`from HubDeck: no key ${m.index}`);
      this.#debug(`from HubDeck: key ${index + 1} ${m.down ? "down" : "up"}`);
      if (m.down) {
        this.#wake();
        this.#down.add(`key:${index}`);
        this.#od.keyDown(id, index);
        this.#pressed("key", index);
      } else {
        this.#wake();
        this.#down.delete(`key:${index}`);
        this.#od.keyUp(id, index);
      }
    } else if (m.type === "dial") {
      if (!Number.isInteger(index) || index < 0 || index >= this.#device.encoders) return this.#debug(`from HubDeck: no dial ${m.index}`);
      this.#debug(`from HubDeck: dial ${index + 1} ${m.event}${m.event === "turn" ? ` ${m.ticks}` : ""}`);
      if (m.event === "down") {
        this.#wake();
        this.#down.add(`dial:${index}`);
        this.#od.encoderDown(id, index);
        this.#pressed("dial", index);
      } else if (m.event === "up") {
        this.#wake();
        this.#down.delete(`dial:${index}`);
        this.#od.encoderUp(id, index);
      } else if (m.event === "turn") {
        const ticks = Math.max(-32768, Math.min(32767, Math.trunc(Number(m.ticks) || 0)));
        if (!ticks) return;
        this.#wake();
        this.#od.encoderChange(id, index, ticks);
      }
    } else if (m.type === "list") {
      return this.#answer(m, "lists", () => this.#lists());
    } else if (m.type === "place") {
      return this.#answer(m, "placed", () => this.#place(m));
    } else if (m.type === "inspect") {
      return this.#answer(m, "inspector", () => this.#inspector(m));
    } else if (m.type === "hello") {
      this.#debug(`HubDeck's Deck Link plugin is ${m.version}`);
    } else {
      this.#debug(`from HubDeck: unknown message ${m.type}`);
    }
  }

  #slotAt(control, index) {
    return this.#slots.find((s) => s.control === control && s.index === index);
  }

  /** Tell HubDeck's side what became of a press: OpenDeck itself says nothing about a press of a key with no action. */
  #pressed(control, index) {
    const slot = this.#slotAt(control, index);
    this.#link?.send({ type: "pressed", control, index, ok: Boolean(slot) && !slot.elsewhere, name: slot?.name, ...(slot?.elsewhere ? { why: `"${slot.name}" does not run now: ${slot.elsewhere}` } : {}) });
    if (!slot) this.#debug(`from HubDeck: ${control} ${index + 1} has no action in OpenDeck; the press does nothing`);
  }

  /** Answer a request of HubDeck's side: `{type, id, ok: true, ...}` or `{type, id, ok: false, problem, message}`. */
  async #answer(m, type, work) {
    let answer;
    try {
      answer = { ok: true, ...(await work()) };
    } catch (e) {
      answer = { ok: false, problem: e?.problem ?? "error", message: e?.message ?? String(e) };
      if (!e?.problem) this.#log(`${m.type}: ${e?.stack ?? e}`);
      else this.#log(`${m.type}: ${e.message}`);
    }
    this.#link?.send({ type, id: m.id, ...answer });
  }

  /** The link ended (or the deck is about to change): what HubDeck held down is let go, so an action that acts while held (push to talk) does not stay on. */
  #released(why = "HubDeck went away while they were held") {
    if (this.#down.size) this.#wake();
    for (const name of this.#down) {
      const [control, index] = name.split(":");
      if (control === "key") this.#od.keyUp(this.#device.id, Number(index));
      else this.#od.encoderUp(this.#device.id, Number(index));
    }
    if (this.#down.size) this.#log(`let go of ${[...this.#down].map((n) => `${n.split(":")[0]} ${Number(n.split(":")[1]) + 1}`).join(", ")}: ${why}.`);
    this.#down.clear();
  }

  // ---------- the lists for HubDeck's settings page ----------

  /** What is set on the other decks' keys and dials, and the actions of OpenDeck's plugins. */
  async #lists() {
    if (!this.#files.folder()) throw new DeckError("no-folder", `OpenDeck's config folder was not found (looked in ${this.#files.candidates().join(", ")}).`);
    const plugins = await this.#files.plugins();
    const names = new Map([["opendeck", "OpenDeck"], ...plugins.map((p) => [p.id, p.name])]);
    const groups = [];
    const hidden = { own: 0, unreadable: 0 };
    // every picture once, however many keys show it; items name it by its place in `images`
    const images = [];
    const places = new Map();
    let size = 0;
    const image = (uri) => {
      if (!uri) return null;
      if (places.has(uri)) return places.get(uri);
      if (size + uri.length > MAX_PICTURES) return null;
      size += uri.length;
      places.set(uri, images.length);
      images.push(uri);
      return images.length - 1;
    };
    for (const device of await this.#files.devices()) {
      if (isOwnDeck(device.id)) continue;
      const shown = await this.#files.selected(device.id);
      for (const profileId of device.profiles) {
        let profile;
        try {
          profile = await this.#files.profile(device.id, profileId);
        } catch (e) {
          hidden.unreadable++;
          this.#debug(e?.message ?? String(e));
          continue;
        }
        const items = [];
        for (const [list, controller] of [
          [profile?.keys ?? [], "Keypad"],
          [profile?.sliders ?? [], "Encoder"],
        ]) {
          for (const [position, instance] of list.entries()) {
            if (!instance) continue;
            if (instance.action.plugin === OWN_PLUGIN) {
              hidden.own++;
              continue;
            }
            items.push({
              device: device.id,
              profile: profileId,
              controller,
              position,
              where: slotName(controller, position),
              action: instance.action.uuid,
              name: instance.action.name,
              plugin: names.get(instance.action.plugin) ?? instance.action.plugin,
              title: OpenDeckFiles.titleOf(instance),
              summary: summary(instance),
              image: image(await this.#files.pictureOf(device.id, profileId, instance)),
            });
          }
        }
        if (items.length) groups.push({ device: device.id, title: this.#deviceName(device.id), place: profileId, connected: this.#devices.has(device.id), shown: this.#devices.has(device.id) && profileId === shown, items });
      }
    }
    const any = [];
    const byCategory = new Map();
    for (const p of plugins) {
      if (p.id === OWN_PLUGIN) continue;
      const actions = p.manifest.Actions ?? p.manifest.actions;
      // OpenDeck takes a manifest whole or not at all: every action needs its states
      if (!actions.every((a) => Array.isArray(a?.States ?? a?.states) && typeof (a?.UUID ?? a?.uuid) === "string")) continue;
      for (const a of actions) {
        if ((a.VisibleInActionsList ?? a.visible_in_action_list) === false) continue;
        const action = this.#files.actionFromManifest(p.id, p.manifest, a);
        const item = {
          plugin: p.id,
          action: action.uuid,
          name: action.name,
          tooltip: action.tooltip,
          controllers: action.controllers,
          settings: Boolean(action.property_inspector),
          image: image(await this.#files.picture("", "", "", action.icon)),
        };
        const title = p.category === "Custom" ? p.name : p.category;
        if (!byCategory.has(title)) byCategory.set(title, { title, plugin: p.name, items: [] });
        byCategory.get(title).items.push(item);
      }
    }
    for (const group of byCategory.values()) any.push(group);
    const can = await this.#files.canWrite();
    // not offered: OpenDeck's own Multi Action and Toggle Action, which hold other actions that only OpenDeck's window can put in
    return { set: { groups, hidden }, any: { groups: any }, images, place: can.ok, why: can.ok ? "" : can.why };
  }

  // ---------- putting an action on the deck ----------

  /**
   * The places of the deck that HubDeck's controls use ("key:5"), from every HubDeck profile; null
   * when HubDeck does not say. A control set to a StreamController action (`app`) uses the deck
   * Deck Link adds to StreamController, not this one.
   */
  async #used() {
    try {
      const index = await this.#hd.profiles();
      const used = new Set();
      const walk = (node) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.action === HUBDECK_ACTION && node.params && typeof node.params === "object" && node.params.app !== "streamcontroller") {
          const control = node.params.control === "dial" ? "dial" : node.params.control === "key" ? "key" : null;
          if (control && Number.isInteger(Number(node.params.index))) used.add(`${control}:${Number(node.params.index)}`);
        }
        for (const value of Object.values(node)) walk(value);
      };
      for (const p of index?.profiles ?? []) walk(await this.#hd.profile(p.id));
      return used;
    } catch (e) {
      this.#debug(`which controls use the deck: HubDeck did not say (${e?.message ?? e}); nothing is taken off the deck`);
      return null;
    }
  }

  /**
   * `{kind: "set", source: {device, profile, controller, position, action}}`: a copy of that key;
   * `{kind: "any", plugin, action, prefer: "key" | "dial"}`: a new instance of that action;
   * `again: {control, index}` with `kind: "set"`: that copy made anew from its original.
   * The answer's `note` is something the owner has to know of a pick that went through.
   */
  #place(m) {
    const work = this.#chain.then(() => this.#placeNow(m));
    this.#chain = work.catch(() => {});
    return work;
  }

  async #placeNow(m) {
    const can = await this.#files.canWrite();
    if (!can.ok) throw new DeckError("manual", `Deck Link puts nothing on its deck by itself here: ${can.why}.`);
    if (!this.#registered) throw new DeckError("not-ready", "Deck Link's deck is not in OpenDeck yet.");
    let source = null;
    let fresh = null;
    let controller;
    if (m.kind === "set") {
      const s = m.source ?? {};
      source = { device: String(s.device), profile: String(s.profile), controller: s.controller === "Encoder" ? "Encoder" : "Keypad", position: Number(s.position), action: String(s.action) };
      if (isOwnDeck(source.device)) throw new DeckError("gone", "That is a key of Deck Link's own deck.");
      controller = source.controller;
      // the same key picked for another HubDeck control: one copy for both
      if (!m.again) {
        const here = await this.#files.profile(this.#device.id, await this.#home(this.#device.id));
        const had = Object.entries(this.#made).find(([name, made]) => sameSource(made.from, source) && at(here, name)?.action.uuid === source.action);
        if (had) {
          const [control, index] = had[0].split(":");
          this.#debug(`${slotName(controller, source.position)} of ${source.device} is on the deck already (${had[0]})`);
          return { control, index: Number(index), reused: true, ...(await this.#placed(control, Number(index))) };
        }
      }
    } else if (m.kind === "any") {
      const plugin = (await this.#files.plugins()).find((p) => p.id === m.plugin);
      const a = (plugin?.manifest.Actions ?? plugin?.manifest.actions ?? []).find((x) => (x?.UUID ?? x?.uuid) === m.action);
      if (!a) throw new DeckError("gone", `OpenDeck has no action ${m.action} of ${m.plugin} any more (a plugin removed?).`);
      fresh = this.#files.actionFromManifest(plugin.id, plugin.manifest, a);
      const wanted = m.prefer === "dial" ? "Encoder" : "Keypad";
      controller = fresh.controllers.includes(wanted) ? wanted : fresh.controllers.includes("Keypad") ? "Keypad" : "Encoder";
      if (!fresh.controllers.includes(controller)) throw new DeckError("gone", `${fresh.name} is for neither keys nor dials.`);
    } else throw new DeckError("error", `unknown kind of pick ${m.kind}`);

    let original = null;
    let unsure = "";
    if (source) {
      const profile = await this.#files.profile(source.device, source.profile);
      original = (source.controller === "Encoder" ? profile?.sliders : profile?.keys)?.[source.position];
      if (!original || original.action.uuid !== source.action) throw new DeckError("gone", `${slotName(source.controller, source.position)} of ${this.#deviceName(source.device)} (profile ${source.profile}) no longer has that action in OpenDeck.`);
      unsure = await this.#asNow(source, original);
    }

    const used = await this.#used();
    const result = await this.#change(async (next, others) => {
      const list = controller === "Encoder" ? next.sliders : next.keys;
      const control = controller === "Encoder" ? "dial" : "key";
      const instance = (position) => (original ? this.#files.copyOf(source.device, source.profile, original, controller, position) : OpenDeckFiles.newInstance(fresh, controller, position));

      // keys this file made that no HubDeck control uses any more are taken off (only when HubDeck said which are used)
      if (used) {
        for (const [name, made] of Object.entries(this.#made)) {
          if (used.has(name) || Date.now() - (made.at ?? 0) < this.#youngMs) continue;
          const [c, i] = name.split(":");
          const there = (c === "dial" ? next.sliders : next.keys)[Number(i)];
          if (there && there.action.uuid === made.action) (c === "dial" ? next.sliders : next.keys)[Number(i)] = null;
          delete this.#made[name];
          this.#debug(`took ${name} off the deck: no HubDeck control uses it`);
        }
      }
      let position;
      if (m.again && m.kind === "set") {
        position = Number(m.again.index);
        if (!this.#made[`${control}:${position}`]) throw new DeckError("gone", "That key was not made by Deck Link.");
      } else {
        // free on every profile of the deck: a press names the place, not the profile
        position = 0;
        while ([next, ...others].some((profile) => at(profile, `${control}:${position}`))) position++;
        if (position >= (controller === "Encoder" ? MAX_DIALS : MAX_ROWS * DEVICE.columns)) throw new DeckError("full", `Deck Link's deck in OpenDeck is full (${list.length} ${control}s): free some by setting HubDeck controls to something else.`);
      }
      while (list.length <= position) list.push(null);
      list[position] = await instance(position);
      this.#made[`${control}:${position}`] = { action: list[position].action.uuid, from: source, at: Date.now() };
      return { control, index: position, action: list[position].action.uuid, name: list[position].action.name };
    });
    // OpenDeck read the file and saved it again: is the new key in it?
    const profile = await this.#files.profile(this.#device.id, await this.#home(this.#device.id)).catch(() => null);
    if (at(profile, `${result.control}:${result.index}`)?.action.uuid !== result.action) {
      delete this.#made[`${result.control}:${result.index}`];
      this.#saveGlobal();
      throw new DeckError("dropped", `OpenDeck did not keep ${result.name} on Deck Link's deck (is its plugin still installed in OpenDeck?).`);
    }
    this.#log(`put ${result.name} on ${result.control} ${result.index + 1} of the deck "${this.#device.name}" (${source ? `a copy of ${slotName(source.controller, source.position).toLowerCase()} of ${this.#deviceName(source.device)}, profile ${source.profile}` : "a new one"}).`);
    if (unsure) this.#log(unsure);
    const { slot, note } = await this.#placed(result.control, result.index);
    return { control: result.control, index: result.index, reused: false, slot, ...(note || unsure ? { note: [note, unsure].filter(Boolean).join(" ") } : {}) };
  }

  /**
   * Give `instance`, read from the profile file, the settings the key and the actions in it have
   * now: OpenDeck writes changed settings into the file up to 30 s later (src-tauri/src/main.rs
   * `SAVE_PROBE`). Returns what to tell the owner when OpenDeck does not say them, else "".
   */
  async #asNow(source, instance) {
    // a deck that is not there: OpenDeck saved its profile when it went
    if (!this.#devices.has(source.device)) return "";
    const all = [instance, ...(instance.children ?? [])];
    const live = await Promise.all(all.map((i) => this.#settingsNow(`${source.device}.${source.profile}.${i.context}`)));
    for (const [i, { settings }] of live.entries()) if (settings !== undefined) all[i].settings = settings;
    if (live.every((now) => "settings" in now)) return "";
    const key = `${slotName(source.controller, source.position).toLowerCase()} of ${this.#deviceName(source.device)}`;
    return `${live.some((now) => now.held) ? `OpenDeck's own window has the settings of ${key} open` : `OpenDeck did not say the settings of ${key}`}, so this copy has them as OpenDeck last saved them, which it does every 30 seconds. If you changed that key just now, wait half a minute and use "Update from the original".`;
  }

  /** A key made here, for the answer to its pick: `{slot}`, and a `note` when OpenDeck shows another profile of the deck. */
  async #placed(control, index) {
    const id = this.#device.id;
    const home = await this.#home(id);
    const shown = await this.#files.selected(id);
    const name = `${control}:${index}`;
    const instance = at(await this.#files.profile(id, home), name);
    const slot = this.#slots.find((s) => `${s.control}:${s.index}` === name && s.made) ?? this.#slot(instance, control === "dial" ? "Encoder" : "Keypad", index, await this.#pluginNames(), this.#made[name]);
    if (home === shown) return { slot };
    const why = notShown(home, shown);
    this.#log(`${instance.action.name} (${control} ${index + 1}) does not run now: ${why}`);
    return { slot, note: `"${slot.title || slot.name}" does not run yet: ${why}` };
  }

  /**
   * Change what is on the deck: take the deck away from OpenDeck (it saves the profile), let
   * `change({keys, sliders}, others)` edit the profile picks are put on (`others`: the deck's other
   * profiles, only to look at), write the deck with all its profiles under its next id and add
   * that deck. When anything fails, the deck comes back as it was, from its own files, which this
   * leaves alone.
   */
  async #change(change) {
    const old = { ...this.#device };
    const made = { ...this.#made };
    this.#changing = true;
    this.#released("an action is being put on the deck");
    this.#od.deregisterDevice(old.id);
    if (!(await this.#waitFor(`gone ${old.id}`))) {
      this.#changing = false;
      this.#od.registerDevice(old);
      throw new DeckError("opendeck", "OpenDeck did not answer when Deck Link took its deck away to change it; nothing was changed.");
    }
    let device = null;
    let result;
    try {
      const home = await this.#home(old.id);
      const had = (await this.#files.profile(old.id, home)) ?? { keys: [], sliders: [] };
      const others = [...(await this.#profilesOf(old.id))].filter(([profileId]) => profileId !== home).map(([, profile]) => profile);
      const next = { keys: [...had.keys], sliders: [...had.sliders] };
      result = await change(next, others);
      const { rows, encoders } = sizeFor([next, ...others]);
      while (next.keys.length < rows * DEVICE.columns) next.keys.push(null);
      while (next.sliders.length < encoders) next.sliders.push(null);
      // an id OpenDeck's window has not seen: after every one this deck had
      let id = nextDeckId(old.id);
      for (const d of await this.#files.devices()) if (isOwnDeck(d.id) && d.id !== old.id && Number(d.id.split("-")[2] ?? 1) >= Number(id.split("-")[2])) id = nextDeckId(d.id);
      try {
        await this.#files.writeOwnDeck(id, { from: old.id, profile: home, had, next });
      } catch (e) {
        await this.#files.forgetOwnDeck(id).catch(() => {});
        throw e;
      }
      device = { ...DEVICE, id, rows, encoders };
      this.#coming = { id, early: [] };
      this.#od.registerDevice(device);
      if (!(await this.#waitFor(`here ${id}`))) {
        // should OpenDeck take it after all, it is taken away again: OpenDeck does one message after the other
        this.#od.deregisterDevice(id);
        throw new DeckError("opendeck", "OpenDeck did not take Deck Link's changed deck; the deck is as it was.");
      }
    } catch (e) {
      this.#changing = false;
      this.#coming = null;
      this.#made = made;
      this.#od.registerDevice(old);
      throw e;
    }
    const early = this.#coming.early;
    this.#coming = null;
    // the decks before the one just left are not needed any more; the one just left stays until the next change
    this.#previous = old.id;
    this.#device = device;
    this.#asleep = false;
    this.#changing = false;
    this.#link?.send({ type: "deck", id: device.id, keys: device.rows * device.columns, dials: device.encoders, columns: device.columns, name: device.name });
    // OpenDeck's window draws the new deck's pictures now; a key that gets none within a moment has nothing on it
    const shown = new Map(this.#images);
    this.#images = new Map();
    for (const m of early) this.#image(m);
    const settle = setTimeout(() => {
      for (const name of shown.keys()) if (!this.#images.has(name)) this.#picture(name, null);
    }, 2500);
    settle.unref?.();
    this.#saveGlobal();
    const kept = await this.#files.profiles(device.id);
    for (const d of await this.#files.devices()) {
      if (!isOwnDeck(d.id) || d.id === old.id || d.id === device.id) continue;
      // Deck Link up to 0.4.1 took only the shown profile along: what is only there is not thrown away
      const only = d.profiles.filter((p) => !kept.includes(p));
      if (only.length) {
        this.#debug(`the files of ${d.id} stay: only they have the profile ${only.join(", ")}`);
        continue;
      }
      await this.#files.forgetOwnDeck(d.id).catch((e) => this.#debug(`could not take away ${d.id}: ${e?.message ?? e}`));
    }
    this.#debug(`the deck is ${device.id} now (${device.rows} x ${device.columns} keys, ${device.encoders} dials); it was ${old.id}`);
    await new Promise((r) => setTimeout(r, 150));
    await this.#describe().catch((e) => this.#log(`reading the deck's profile: ${e?.message ?? e}`));
    return result;
  }

  // ---------- an action's own settings page, for HubDeck's settings page to show ----------

  /**
   * The settings an instance has now, asked from OpenDeck as its settings page would (the file is
   * up to 30 s behind): `{settings}`, or `{held: true}` when OpenDeck closes the connection at
   * once, which it does when the instance's settings page is registered already: OpenDeck's own
   * window opens the pages of every action of the deck it shows (src-tauri/src/events/mod.rs
   * `register_plugin`; src/components/PropertyInspectorView.svelte). Before its answer OpenDeck
   * sends what it kept for the page while none was open, settings the plugin saved earlier among
   * it, so the last ones that come count.
   */
  #settingsNow(context) {
    return new Promise((resolve) => {
      let done = false;
      const answer = {};
      let quiet;
      const socket = new WebSocket(`ws://127.0.0.1:${this.#od.port}`);
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(answer);
      };
      const timer = setTimeout(() => {
        answer.late = true;
        socket.close();
        finish();
      }, 800);
      socket.addEventListener("open", () => {
        socket.send(JSON.stringify({ event: "registerPropertyInspector", uuid: context }));
        socket.send(JSON.stringify({ event: "getSettings", context }));
      });
      socket.addEventListener("message", (event) => {
        try {
          const m = JSON.parse(String(event.data));
          if (m.event === "didReceiveSettings") {
            answer.settings = m.payload?.settings;
            clearTimeout(quiet);
            quiet = setTimeout(() => socket.close(), QUIET_MS);
          }
        } catch {}
      });
      // OpenDeck forgets this page once the connection has closed; only then may the real one register
      socket.addEventListener("close", () => {
        if (!("settings" in answer) && !answer.late) answer.held = true;
        finish();
      });
      socket.addEventListener("error", () => {});
    });
  }

  /**
   * What a page needs to show the settings page of the action on a key of the deck, the way
   * OpenDeck's window does (src/components/PropertyInspectorView.svelte, plugins/webserver.rs):
   * the page's address on OpenDeck's web server (the port after next of the plugins' port), and
   * the arguments of `connectElgatoStreamDeckSocket`.
   */
  async #inspector(m) {
    const controller = m.control === "dial" ? "Encoder" : "Keypad";
    const index = Number(m.index);
    const profileId = await this.#files.selected(this.#device.id);
    const elsewhere = this.#slotAt(m.control === "dial" ? "dial" : "key", index)?.elsewhere;
    // OpenDeck would take its settings but save them with the profile it shows (store/profiles.rs `mark_profile_stale`)
    if (elsewhere) throw new DeckError("elsewhere", elsewhere);
    const profile = await this.#files.profile(this.#device.id, profileId);
    const instance = at(profile, slotKey(controller, index));
    if (!instance) throw new DeckError("gone", `${slotName(controller, index)} of Deck Link's deck has no action in OpenDeck.`);
    if (!instance.action.property_inspector) return { none: true, name: instance.action.name };
    const config = this.#files.folder();
    const path = instance.action.property_inspector.startsWith("/") || /^[A-Za-z]:/.test(instance.action.property_inspector) ? instance.action.property_inspector : join(config, ...instance.action.property_inspector.split("/"));
    const context = `${this.#device.id}.${profileId}.${controller}.${index}.0`;
    const live = await this.#settingsNow(context);
    if (live.held) return { none: false, held: true, name: instance.action.name };
    let version = "";
    try {
      version = String(JSON.parse(await readFile(join(config, "plugins", instance.action.plugin, "manifest.json"), "utf8")).Version ?? "");
    } catch {}
    const info = { ...this.#info, plugin: { uuid: instance.action.plugin, version }, devices: [...this.#devices].map(([id, d]) => ({ id, name: d.name, size: { rows: d.rows, columns: d.columns }, type: id === this.#device.id ? DEVICE.type : 0 })) };
    const actionInfo = {
      action: instance.action.uuid,
      context,
      device: this.#device.id,
      payload: {
        settings: live.settings ?? instance.settings ?? {},
        coordinates: controller === "Encoder" ? { row: 0, column: index } : { row: Math.floor(index / this.#device.columns), column: index % this.#device.columns },
        controller,
        state: instance.current_state,
        isInMultiAction: false,
      },
    };
    const made = this.#made[slotKey(controller, index)];
    return { none: false, copy: Boolean(made?.from), name: instance.action.name, url: `http://127.0.0.1:${this.#od.port + 2}/${path}`, port: this.#od.port, context, registerEvent: "registerPropertyInspector", info, actionInfo };
  }
}

export { CHECKED_WITH };
