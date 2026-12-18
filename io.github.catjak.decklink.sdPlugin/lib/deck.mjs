// The deck Deck Link adds to OpenDeck: HubDeck's controls, as a deck of keys and dials of its own
// in OpenDeck's window. Any OpenDeck action can be put on its keys; a HubDeck control set to "OpenDeck
// key" or "OpenDeck dial" (Deck Link's HubDeck plugin, in HubDeck's data folder) presses or turns it,
// and shows the picture OpenDeck draws for it.
//
// OpenDeck's side of a deck (src-tauri/src/events/inbound/devices.rs, outbound/devices.rs): a plugin
// with `DeviceNamespace` in its manifest registers a device whose id starts with those two letters,
// then sends `keyDown`, `keyUp`, `encoderChange`, `encoderDown` and `encoderUp` for it, as a deck's
// driver does; OpenDeck sends each key's picture back as `setImage {device, controller, position,
// image}` (a JPEG data URI drawn by OpenDeck's window, with the title; a dial's as the Stream Deck +
// strip, 200 x 100; null for a key with no action; no position: every key at once) and
// `setBrightness` (0 while OpenDeck lets the deck sleep, src-tauri/src/device_sleep.rs).
//
// The deck is added once HubDeck's Deck Link plugin is found installed, and stays while OpenDeck
// runs, whether HubDeck runs or not: its keys keep what was put on them (OpenDeck keeps profiles per
// device id).

import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { LINK_FILE, LinkClient } from "./link.mjs";

/** The id of Deck Link's HubDeck plugin (its manifest in HubDeck's plugins folder); its actions are `<id>/key` and `<id>/dial`. */
export const HUBDECK_PLUGIN_ID = "io.github.catjak.decklink";

/**
 * The deck in OpenDeck. Its id starts with the manifest's `DeviceNamespace` ("vd"), and sorts after
 * Elgato's `sd-` ids: OpenDeck's window shows the first device by id when it starts. 3 rows of 8 keys
 * and a row of 4 dials is as much as OpenDeck's window shows without scrolling (DeviceView.svelte:
 * more than 4 rows, or more than 8 columns, scroll with faded edges). Type 7 is the Stream Deck +
 * in the Stream Deck SDK's numbering, a deck with keys and dials.
 */
export const DEVICE = Object.freeze({ id: "vd-hubdeck", name: "HubDeck (Deck Link)", rows: 3, columns: 8, encoders: 4, type: 7 });
export const KEYS = DEVICE.rows * DEVICE.columns;
export const DIALS = DEVICE.encoders;

/** Whether a HubDeck action id is one of Deck Link's own ("OpenDeck key", "OpenDeck dial"). */
export function isDeckLinkAction(action) {
  return typeof action === "string" && action.startsWith(`${HUBDECK_PLUGIN_ID}/`);
}

/** HubDeck's plugins folders, by HubDeck's data folders (the candidates of lib/hubdeck.mjs). */
export async function findHubDeckPlugin(dataFolders) {
  for (const data of dataFolders) {
    const plugins = join(data, "plugins");
    let entries = [];
    try {
      entries = await readdir(plugins, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      try {
        const manifest = JSON.parse(await readFile(join(plugins, entry.name, "manifest.json"), "utf8"));
        if (manifest?.id === HUBDECK_PLUGIN_ID) return join(plugins, entry.name);
      } catch {}
    }
  }
  return null;
}

export class LinkedDeck {
  #od;
  #hd;
  #log;
  #debugFile;
  #debugCheckedAt = 0;
  #debugOn = false;
  #debugAlways;
  #retryMs;
  #link = null;
  #registered = false;
  /** where HubDeck's Deck Link plugin was found, and the data folders looked in then */
  #found = null;
  #foundIn = "";
  #saidMissing = false;
  /** "key:3" / "dial:1" -> the last picture OpenDeck sent for it (null: nothing on it) */
  #images = new Map();
  /** keys and dials pressed from HubDeck and not let go yet: released if the link ends */
  #down = new Set();
  /** OpenDeck set the deck's brightness to 0: it sleeps, and takes the next press only to wake */
  #asleep = false;

  /**
   * `opendeck`: an OpenDeck (lib/opendeck.mjs); `hubdeck`: a HubDeck (lib/hubdeck.mjs), for where
   * its data folder is; `retryMs`: how often to look for HubDeck's plugin while not linked.
   */
  constructor({ opendeck, hubdeck, log, debugFile = null, debug = false, retryMs = 3000 }) {
    this.#od = opendeck;
    this.#hd = hubdeck;
    this.#log = log;
    this.#debugFile = debugFile;
    this.#debugAlways = debug;
    this.#retryMs = retryMs;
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
      if (m.device === DEVICE.id) this.#asleep = Number(m.brightness) === 0;
    });
    // HubDeck's data folder may have changed in the settings page
    on("didReceiveGlobalSettings", () => {
      this.#found = null;
      this.#link?.soon();
    });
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

  start() {
    this.#link = new LinkClient({ find: () => this.#linkFile(), log: (line) => this.#log(line), retryMs: this.#retryMs });
    this.#link.on("up", () => this.#up());
    this.#link.on("down", () => this.#released());
    this.#link.on("message", (m) => {
      try {
        this.#fromHubDeck(m);
      } catch (e) {
        this.#log(`from HubDeck: ${e?.stack ?? e}`);
      }
    });
    this.#link.start();
  }

  stop() {
    this.#link?.close();
  }

  /** `link.json` of HubDeck's Deck Link plugin, or null while it is not installed. Adds the deck once it is. */
  async #linkFile() {
    const looked = this.#hd.candidates();
    const key = looked.join("\u0000");
    if (!this.#found || this.#foundIn !== key || !existsSync(join(this.#found, "manifest.json"))) {
      this.#found = await findHubDeckPlugin(looked);
      this.#foundIn = key;
    }
    if (!this.#found) {
      if (!this.#saidMissing) {
        this.#saidMissing = true;
        this.#log(`HubDeck's Deck Link plugin is not installed (looked in ${looked.map((f) => join(f, "plugins")).join(", ")}): HubDeck's controls cannot run OpenDeck's actions until it is.`);
      }
      return null;
    }
    if (this.#saidMissing || !this.#registered) this.#log(`HubDeck's Deck Link plugin found in ${this.#found}.`);
    this.#saidMissing = false;
    this.#register();
    return join(this.#found, LINK_FILE);
  }

  #register() {
    if (this.#registered) return;
    this.#registered = true;
    this.#od.registerDevice({ ...DEVICE });
    this.#log(`added the deck "${DEVICE.name}" to OpenDeck (${DEVICE.rows} x ${DEVICE.columns} keys, ${DEVICE.encoders} dials, id ${DEVICE.id}).`);
  }

  // ---------- OpenDeck to HubDeck: pictures ----------

  #image(m) {
    if (m.device !== DEVICE.id) return;
    const image = typeof m.image === "string" && m.image.startsWith("data:") ? m.image : null;
    if (m.position == null) {
      // the whole deck cleared
      for (let i = 0; i < KEYS; i++) this.#picture("key", i, null);
      for (let i = 0; i < DIALS; i++) this.#picture("dial", i, null);
      return;
    }
    const control = m.controller === "Encoder" ? "dial" : "key";
    const index = Number(m.position);
    if (!Number.isInteger(index) || index < 0 || index >= (control === "dial" ? DIALS : KEYS)) return;
    this.#picture(control, index, image);
  }

  #picture(control, index, image) {
    const name = `${control}:${index}`;
    if (this.#images.has(name) && this.#images.get(name) === image) return;
    this.#images.set(name, image);
    this.#link?.send({ type: "image", control, index, image });
  }

  #up() {
    this.#link.send({ type: "deck", keys: KEYS, dials: DIALS, columns: DEVICE.columns, name: DEVICE.name });
    for (const [name, image] of this.#images) {
      const [control, index] = name.split(":");
      this.#link.send({ type: "image", control, index: Number(index), image });
    }
    this.#debug(`sent HubDeck ${this.#images.size} pictures`);
  }

  // ---------- HubDeck to OpenDeck: presses and turns ----------

  /**
   * With OpenDeck's "sleep after" set, a sleeping deck takes the next key or dial event only to wake
   * (device_sleep.rs `note_activity`). A release of a position past the keys wakes it and does
   * nothing else (outbound/keypad.rs `key_up`: no key went down there), so the press after it counts.
   */
  #wake() {
    if (!this.#asleep) return;
    this.#asleep = false;
    this.#od.keyUp(DEVICE.id, KEYS);
    this.#debug("woke the deck first: OpenDeck had it asleep");
  }

  #fromHubDeck(m) {
    const index = Number(m.index);
    if (m.type === "key") {
      if (!Number.isInteger(index) || index < 0 || index >= KEYS) return this.#debug(`from HubDeck: no key ${m.index}`);
      this.#debug(`from HubDeck: key ${index + 1} ${m.down ? "down" : "up"}`);
      if (m.down) {
        this.#wake();
        this.#down.add(`key:${index}`);
        this.#od.keyDown(DEVICE.id, index);
      } else {
        this.#down.delete(`key:${index}`);
        this.#od.keyUp(DEVICE.id, index);
      }
    } else if (m.type === "dial") {
      if (!Number.isInteger(index) || index < 0 || index >= DIALS) return this.#debug(`from HubDeck: no dial ${m.index}`);
      this.#debug(`from HubDeck: dial ${index + 1} ${m.event}${m.event === "turn" ? ` ${m.ticks}` : ""}`);
      if (m.event === "down") {
        this.#wake();
        this.#down.add(`dial:${index}`);
        this.#od.encoderDown(DEVICE.id, index);
      } else if (m.event === "up") {
        this.#down.delete(`dial:${index}`);
        this.#od.encoderUp(DEVICE.id, index);
      } else if (m.event === "turn") {
        const ticks = Math.max(-32768, Math.min(32767, Math.trunc(Number(m.ticks) || 0)));
        if (!ticks) return;
        this.#wake();
        this.#od.encoderChange(DEVICE.id, index, ticks);
      }
    } else {
      this.#debug(`from HubDeck: unknown message ${m.type}`);
    }
  }

  /** The link ended: what HubDeck held down is let go, so an action that acts while held (push to talk) does not stay on. */
  #released() {
    for (const name of this.#down) {
      const [control, index] = name.split(":");
      if (control === "key") this.#od.keyUp(DEVICE.id, Number(index));
      else this.#od.encoderUp(DEVICE.id, Number(index));
    }
    if (this.#down.size) this.#log(`let go of ${[...this.#down].map((n) => `${n.split(":")[0]} ${Number(n.split(":")[1]) + 1}`).join(", ")}: HubDeck went away while they were held.`);
    this.#down.clear();
  }
}
