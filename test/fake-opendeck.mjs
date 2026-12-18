// A stand-in for OpenDeck, as far as a plugin sees it: it starts the plugin as OpenDeck does and
// speaks OpenDeck's WebSocket protocol. Modelled on OpenDeck's source (main, 2026-12-13):
// - start: src-tauri/src/plugins/mod.rs `initialise_plugin` (node <CodePath> -port -pluginUUID
//   -registerEvent registerPlugin -info, in the plugin's folder, stdout and stderr to one log);
// - registration: src-tauri/src/plugins/mod.rs `accept_connection`, src-tauri/src/events/mod.rs;
// - what it sends: src-tauri/src/events/outbound/{will_appear,keypad,encoder,settings,
//   property_inspector,states}.rs (`GenericInstancePayload` in outbound/mod.rs);
// - what it takes, and what it drops: src-tauri/src/events/inbound/mod.rs `InboundEventType` and
//   `process_incoming_message` (a context must be an instance of this plugin; global settings use
//   the plugin's uuid), inbound/states.rs (setImage, setTitle payloads).
// A deck of the plugin's own (a plugin with `DeviceNamespace` in its manifest, read at load:
// plugins/mod.rs, plugins/manifest.rs), modelled on OpenDeck's source at 42d777d (2026-12-17):
// - registration: events/inbound/devices.rs `register_device` (the id's first two letters must be
//   the plugin's namespace, inbound/mod.rs; then deviceDidConnect to the plugins, the deck's
//   brightness, willAppear for what is on it), shared.rs `DeviceInfo`, plugins/info_param.rs;
// - the deck's keys and dials: inbound/devices.rs (keyDown, keyUp, encoderChange, encoderDown,
//   encoderUp; a sleeping deck takes an event only to wake, device_sleep.rs `note_activity`),
//   outbound/keypad.rs (`KEY_DOWN_TARGETS`: a keyUp goes only where its keyDown went; two-state
//   actions change state at keyUp; a multi action sends keyDown and keyUp to each of its actions
//   at keyDown, 100 ms apart), outbound/encoder.rs (dialRotate, dialDown, dialUp; nothing for a
//   dial with no action);
// - the pictures: OpenDeck's window draws each key (src/components/Key.svelte,
//   src/lib/rendererHelper.ts: a 144 px canvas as a JPEG data URI, with the title, the alert or OK
//   mark for 1.5 s, smaller while pressed; null for a key with no action; drawn again whenever one
//   of those changes), and outbound/devices.rs `update_image` sends it to the deck's plugin as
//   `setImage {device, controller, position, image}` (a dial's as the 200 x 100 strip,
//   encoder_layouts.rs), `clear_screen` with no position (a profile switch, OpenDeck's exit) and
//   `setBrightness` (0 when it sleeps, device_sleep.rs `sleep_device`). The stand-in's JPEGs are
//   not pictures: their bytes say what OpenDeck would draw (see `drawn`). With `pictures: "png"`
//   they are real pictures instead (one colour each, PNG), for a real HubDeck to draw.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { WebSocketServer } from "ws";

export const PLUGIN_UUID = "io.github.catjak.decklink.sdPlugin";
export const ACTION_UUID = "io.github.catjak.decklink.hubdeck";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * What the stand-in's window "draws" for a slot: a JPEG data URI whose bytes say what OpenDeck's
 * window would draw (the action, its state, the title or picture its plugin set, pressed, alert);
 * with `png`, a real PNG of one colour made from that text, which it also carries.
 */
export function drawn({ controller = "Keypad", what, pressed = false, alert = false, ok = false, png = false }) {
  const size = controller === "Encoder" ? "200x100" : "144x144";
  const text = `${png ? "PNG" : "JPEG"} ${size} ${what}${pressed ? " pressed" : ""}${alert ? " alert" : ""}${ok ? " ok" : ""}`;
  if (png) {
    const [w, h] = size.split("x").map(Number);
    return `data:image/png;base64,${onePng(w, h, colourOf(text), text).toString("base64")}`;
  }
  return `data:image/jpeg;base64,${Buffer.from(text).toString("base64")}`;
}

/** What a stand-in picture says (the inverse of `drawn`), or null. */
export function said(image) {
  if (typeof image !== "string") return null;
  if (image.startsWith("data:image/jpeg;base64,")) return Buffer.from(image.slice("data:image/jpeg;base64,".length), "base64").toString();
  if (image.startsWith("data:image/png;base64,")) {
    const png = Buffer.from(image.slice("data:image/png;base64,".length), "base64");
    const at = png.indexOf("tEXtComment\0");
    return at < 0 ? null : png.subarray(at + 12, at + 4 + png.readUInt32BE(at - 4)).toString("latin1");
  }
  return null;
}

/** A colour for a text: the same text, the same colour; bright enough to tell apart. */
export function colourOf(text) {
  let h = 2166136261;
  for (const c of Buffer.from(text)) h = Math.imul(h ^ c, 16777619) >>> 0;
  return [64 + (h & 0xbf), 64 + ((h >> 8) & 0xbf), 64 + ((h >> 16) & 0xbf)];
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** A PNG of one colour, with `text` in a tEXt chunk. */
function onePng(w, h, [r, g, b], text) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("tEXt", Buffer.from(`Comment\0${text}`, "latin1")),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export class FakeOpenDeck {
  constructor({ uuid = PLUGIN_UUID, action = ACTION_UUID, columns = 5, quiet = false, pictures = "text" } = {}) {
    this.uuid = uuid;
    this.pictures = pictures;
    this.action = action;
    this.columns = columns;
    this.quiet = quiet;
    /** context -> { device, profile, controller, position, settings } */
    this.instances = new Map();
    this.global = {};
    this.socket = null;
    this.registered = false;
    /** everything the plugin sent, in order */
    this.received = [];
    /** messages OpenDeck would drop (wrong context, unknown event, bad payload), with why */
    this.dropped = [];
    this.images = {};
    this.titles = {};
    this.alerts = {};
    this.oks = {};
    this.toPI = {};
    this.logMessages = [];
    /** the plugin's stdout and stderr, as OpenDeck writes them to the plugin's log */
    this.pluginLog = [];
    this.child = null;
    this.exited = null;
    /** the plugin's `DeviceNamespace` (its manifest, read when it is started) */
    this.namespace = null;
    /** decks the plugin registered: id -> the registerDevice payload */
    this.devices = new Map();
    /** what is on those decks: "device.Controller.position" -> slot (see `place`) */
    this.slots = new Map();
    /** "device.position" -> the slot its keyDown went to (outbound/keypad.rs KEY_DOWN_TARGETS) */
    this.keyDownTargets = new Map();
    /** what OpenDeck sent other plugins' actions on those decks, in order */
    this.otherEvents = [];
    /** pictures OpenDeck sent the plugin for its decks: "device.Controller.position" -> image (null: no action) */
    this.deviceImages = new Map();
    /** every setImage OpenDeck sent the plugin for its decks, in order */
    this.deviceImageLog = [];
    /** what OpenDeck sent the plugin about its decks besides pictures (deviceDidConnect, setBrightness) */
    this.deviceMessages = [];
    this.brightness = 50;
    this.sleeping = new Set();
    /** "device.Controller.position" held down now (the window draws it smaller) */
    this.pressed = new Set();
    /** "device.Controller.position" showing the alert or OK mark now */
    this.marks = new Map();
  }

  async start() {
    this.server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise((r) => this.server.once("listening", r));
    this.port = this.server.address().port;
    this.server.on("connection", (ws) => {
      let first = true;
      ws.on("message", (raw) => {
        let m;
        try {
          m = JSON.parse(raw.toString());
        } catch {
          this.dropped.push({ why: "not JSON", raw: raw.toString() });
          return;
        }
        if (first) {
          first = false;
          if (m.event === "registerPlugin" && m.uuid === this.uuid) {
            this.socket = ws;
            this.registered = true;
          } else this.dropped.push({ why: "bad registration", m });
          return;
        }
        this.received.push(m);
        this.#take(m);
      });
    });
    return this;
  }

  /** Start the plugin the way OpenDeck starts a Node plugin. */
  spawnPlugin({ folder, codePath = "plugin.mjs", env = {} }) {
    this.namespace = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8")).DeviceNamespace ?? null;
    const info = {
      application: { font: "ui-sans-serif", language: "en", platform: "linux", platformVersion: "24.04", version: "7.1.0" },
      plugin: { uuid: this.uuid, version: "0.1.0" },
      devicePixelRatio: 0,
      colors: {},
      devices: [{ id: "sd-TEST", name: "Test deck", size: { rows: 3, columns: this.columns }, type: 0 }],
    };
    this.child = spawn("node", [codePath, "-port", String(this.port), "-pluginUUID", this.uuid, "-registerEvent", "registerPlugin", "-info", JSON.stringify(info)], {
      cwd: folder,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const take = (chunk) => {
      for (const line of chunk.toString().split("\n").filter(Boolean)) {
        this.pluginLog.push(line);
        if (!this.quiet) console.log(`    plugin: ${line}`);
      }
    };
    this.child.stdout.on("data", take);
    this.child.stderr.on("data", take);
    this.child.on("exit", (code, signal) => (this.exited = { code, signal }));
    return this.child;
  }

  #instance(context) {
    const i = this.instances.get(context);
    return i && this.action ? i : null;
  }

  #take(m) {
    if (["registerDevice", "keyDown", "keyUp", "encoderChange", "encoderDown", "encoderUp"].includes(m.event)) return this.#fromDeck(m);
    const needsInstance = ["setSettings", "getSettings", "setTitle", "setImage", "setState", "showAlert", "showOk", "sendToPropertyInspector"];
    if (needsInstance.includes(m.event) && !this.#instance(m.context)) {
      this.dropped.push({ why: `${m.event} for a context that is not an instance of this plugin`, m });
      return;
    }
    switch (m.event) {
      case "setImage":
        if (!m.payload || typeof m.payload !== "object" || (m.payload.image != null && typeof m.payload.image !== "string")) this.dropped.push({ why: "setImage payload", m });
        else {
          this.images[m.context] = m.payload.image ?? "";
          this.#drawInstance(m.context);
        }
        break;
      case "setTitle":
        if (!m.payload || typeof m.payload !== "object" || (m.payload.title != null && typeof m.payload.title !== "string")) this.dropped.push({ why: "setTitle payload", m });
        else {
          this.titles[m.context] = m.payload.title ?? "";
          this.#drawInstance(m.context);
        }
        break;
      case "showAlert":
        this.alerts[m.context] = (this.alerts[m.context] ?? 0) + 1;
        this.#markInstance(m.context, "alert");
        break;
      case "showOk":
        this.oks[m.context] = (this.oks[m.context] ?? 0) + 1;
        this.#markInstance(m.context, "ok");
        break;
      case "sendToPropertyInspector":
        if (!("payload" in m)) this.dropped.push({ why: "sendToPropertyInspector without payload", m });
        else (this.toPI[m.context] ??= []).push(m.payload);
        break;
      case "setSettings":
        if (!("payload" in m)) this.dropped.push({ why: "setSettings without payload", m });
        else this.instances.get(m.context).settings = m.payload;
        break;
      case "getGlobalSettings":
        if (m.context !== this.uuid) this.dropped.push({ why: "getGlobalSettings: context is not the plugin's uuid", m });
        else this.send({ event: "didReceiveGlobalSettings", payload: { settings: this.global } });
        break;
      case "setGlobalSettings":
        if (m.context !== this.uuid || !("payload" in m)) this.dropped.push({ why: "setGlobalSettings", m });
        else this.global = m.payload;
        break;
      case "logMessage":
        if (typeof m.payload?.message !== "string") this.dropped.push({ why: "logMessage payload", m });
        else this.logMessages.push(m.payload.message);
        break;
      default:
        this.dropped.push({ why: `OpenDeck does not know ${m.event}`, m });
    }
  }

  send(message) {
    this.socket?.send(JSON.stringify(message));
  }

  #generic(i) {
    const columns = this.devices.get(i.device)?.columns ?? this.columns;
    const coordinates = i.controller === "Encoder" ? { row: 0, column: i.position } : { row: Math.floor(i.position / columns), column: i.position % columns };
    return { settings: i.settings, coordinates, controller: i.controller, state: i.state ?? 0, isInMultiAction: Boolean(i.index) };
  }

  #event(event, context, extra = {}) {
    const i = this.instances.get(context);
    this.send({ event, action: this.action, context, device: i.device, payload: this.#generic(i), ...extra });
  }

  /** Put the action on a key (or a dial) and tell the plugin, as OpenDeck does when it shows it. */
  addKey({ position, settings = {}, controller = "Keypad", device = "sd-TEST", profile = "Default" }) {
    const context = `${device}.${profile}.${controller}.${position}.0`;
    this.instances.set(context, { device, profile, controller, position, settings });
    this.#event("willAppear", context);
    const i = this.instances.get(context);
    this.send({
      event: "titleParametersDidChange",
      action: this.action,
      context,
      device,
      payload: { settings, coordinates: { row: Math.floor(position / 3), column: position % 3 }, state: 0, title: "", titleParameters: { fontFamily: "", fontSize: 16, fontStyle: "Regular", fontUnderline: false, showTitle: true, titleAlignment: "middle", titleColor: "#FFFFFF" } },
    });
    return context;
  }

  removeKey(context) {
    this.#event("willDisappear", context);
    this.instances.delete(context);
  }

  keyDown(context) {
    this.#event("keyDown", context);
  }

  keyUp(context) {
    this.#event("keyUp", context);
  }

  async press(context, holdMs = 30) {
    this.keyDown(context);
    await sleep(holdMs);
    this.keyUp(context);
  }

  dialDown(context) {
    const i = this.instances.get(context);
    this.send({ event: "dialDown", action: this.action, context, device: i.device, payload: { controller: "Encoder", settings: i.settings, coordinates: { row: 0, column: i.position } } });
  }

  dialUp(context) {
    const i = this.instances.get(context);
    this.send({ event: "dialUp", action: this.action, context, device: i.device, payload: { controller: "Encoder", settings: i.settings, coordinates: { row: 0, column: i.position } } });
  }

  dialRotate(context, ticks) {
    const i = this.instances.get(context);
    this.send({ event: "dialRotate", action: this.action, context, device: i.device, payload: { controller: "Encoder", settings: i.settings, coordinates: { row: 0, column: i.position }, ticks, pressed: false } });
  }

  /** The settings page saved new settings: OpenDeck stores them and tells the plugin. */
  settingsFromPage(context, settings) {
    this.instances.get(context).settings = settings;
    this.#event("didReceiveSettings", context);
  }

  /** The settings page sent the plugin something. */
  fromPage(context, payload) {
    this.send({ event: "sendToPlugin", action: this.action, context, payload });
  }

  /** The settings page saved global settings: OpenDeck stores them and tells the plugin. */
  globalFromPage(settings) {
    this.global = settings;
    this.send({ event: "didReceiveGlobalSettings", payload: { settings } });
  }

  /** Wait until `check()` holds; `what` says what was awaited (a function gives the state at the end). */
  async until(check, what, ms = 5000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (check()) return;
      await sleep(20);
    }
    throw new Error(`timed out waiting for ${typeof what === "function" ? what() : what}`);
  }

  // ---------- a deck of the plugin's own ----------

  #fromDeck(m) {
    const p = m.payload;
    const id = m.event === "registerDevice" ? p?.id : p?.device;
    // inbound/mod.rs: the device id's first two letters must be this plugin's namespace
    if (typeof id !== "string" || !this.namespace || id.slice(0, 2) !== this.namespace) {
      this.dropped.push({ why: `${m.event} for a device outside the plugin's namespace (${this.namespace})`, m });
      return;
    }
    if (m.event === "registerDevice") return this.#registerDevice(p);
    const device = this.devices.get(id);
    const u8 = (n) => Number.isInteger(n) && n >= 0 && n <= 255;
    if (!device || !u8(p.position) || (m.event === "encoderChange" && !(Number.isInteger(p.ticks) && Math.abs(p.ticks) <= 32767))) {
      this.dropped.push({ why: `${m.event}: no such device or a bad payload`, m });
      return;
    }
    // device_sleep.rs `note_activity`: a sleeping deck wakes, and the event goes no further
    if (this.sleeping.delete(id)) {
      this.deviceMessages.push({ event: "setBrightness", device: id, brightness: this.brightness });
      this.send({ event: "setBrightness", device: id, brightness: this.brightness });
      this.otherEvents.push({ event: `${m.event} (only woke the deck)`, device: id, position: p.position });
      return;
    }
    if (m.event === "keyDown") return this.#keyDown(device, p.position);
    if (m.event === "keyUp") return this.#keyUp(device, p.position);
    const name = `${id}.Encoder.${p.position}`;
    const slot = this.slots.get(name);
    if (!slot) return; // encoder.rs: no action on that dial, nothing happens
    if (m.event === "encoderChange") return this.#deliver(slot, "dialRotate", { ticks: p.ticks, pressed: false });
    if (m.event === "encoderDown") this.pressed.add(name);
    else this.pressed.delete(name);
    this.#draw(name);
    this.#deliver(slot, m.event === "encoderDown" ? "dialDown" : "dialUp");
  }

  #registerDevice(p) {
    const u8 = (n) => Number.isInteger(n) && n >= 0 && n <= 255;
    if (typeof p.name !== "string" || ![p.rows, p.columns, p.encoders, p.type].every(u8)) {
      this.dropped.push({ why: "registerDevice payload (DeviceInfo: id, name, rows, columns, encoders, type)", m: p });
      return;
    }
    this.devices.set(p.id, { touchpoints: 0, infobars: 0, ...p });
    const info = { event: "deviceDidConnect", device: p.id, deviceInfo: { id: p.id, name: p.name, size: { rows: p.rows, columns: p.columns }, type: p.type } };
    this.deviceMessages.push(info);
    this.send(info);
    this.deviceMessages.push({ event: "setBrightness", device: p.id, brightness: this.brightness });
    this.send({ event: "setBrightness", device: p.id, brightness: this.brightness });
    for (const [name, slot] of this.slots) if (name.startsWith(`${p.id}.`)) this.#appear(slot);
    this.#drawDevice(p.id);
  }

  /**
   * Put an action on a key or dial of the plugin's deck, as dragging it there in OpenDeck's window:
   * `own` (this plugin's action, with `settings`), `other` (another plugin's action, `name`, one or
   * two `states`), or `multi` (a multi action of `children`, each `own` or `other`).
   */
  place({ device, controller = "Keypad", position, kind = "other", name = "Other action", states = 1, settings = {}, children = [], profile = "Default" }) {
    const where = `${device}.${controller}.${position}`;
    if (this.slots.has(where)) this.unplace({ device, controller, position });
    const make = (spec, index) => {
      if ((spec.kind ?? "other") === "own") {
        const context = `${device}.${profile}.${controller}.${position}.${index}`;
        this.instances.set(context, { device, profile, controller, position, index, settings: spec.settings ?? {}, state: 0 });
        return { kind: "own", context, where };
      }
      return { kind: "other", name: spec.name ?? "Other action", states: spec.states ?? 1, state: 0, where, controller, position, device, index };
    };
    const slot = kind === "multi" ? { kind: "multi", where, children: children.map((c, i) => make(c, i + 1)) } : make({ kind, name, states, settings }, 0);
    this.slots.set(where, slot);
    if (this.devices.has(device)) {
      this.#appear(slot);
      this.#draw(where);
    }
    return slot.kind === "own" ? slot.context : slot;
  }

  unplace({ device, controller = "Keypad", position }) {
    const where = `${device}.${controller}.${position}`;
    const slot = this.slots.get(where);
    if (!slot) return;
    for (const s of slot.kind === "multi" ? slot.children : [slot]) {
      if (s.kind === "own") {
        if (this.devices.has(device)) this.#event("willDisappear", s.context);
        this.instances.delete(s.context);
      } else if (this.devices.has(device)) this.otherEvents.push({ event: "willDisappear", name: s.name, where });
    }
    this.slots.delete(where);
    if (this.devices.has(device)) this.#draw(where);
  }

  /** OpenDeck lets the deck sleep (its "sleep after" setting ran out). */
  sleepDevice(device) {
    this.sleeping.add(device);
    this.deviceMessages.push({ event: "setBrightness", device, brightness: 0 });
    this.send({ event: "setBrightness", device, brightness: 0 });
  }

  /** OpenDeck clears the deck's screen (a profile switch, or OpenDeck quitting). */
  clearScreen(device) {
    this.#sendImage({ device, controller: null, position: null, image: null });
  }

  #appear(slot) {
    for (const s of slot.kind === "multi" ? slot.children : [slot]) {
      if (s.kind === "own") this.#event("willAppear", s.context);
      else this.otherEvents.push({ event: "willAppear", name: s.name, where: s.where });
    }
  }

  #deliver(slot, event, extra = {}) {
    if (slot.kind === "own") {
      const i = this.instances.get(slot.context);
      if (event === "dialRotate" || event === "dialDown" || event === "dialUp") {
        const payload = { controller: "Encoder", settings: i.settings, coordinates: { row: 0, column: i.position }, ...extra };
        this.send({ event, action: this.action, context: slot.context, device: i.device, payload });
      } else this.#event(event, slot.context);
    } else this.otherEvents.push({ event, name: slot.name, where: slot.where, state: slot.state, ...extra });
  }

  async #keyDown(device, position) {
    const where = `${device.id}.Keypad.${position}`;
    if (position >= device.rows * device.columns) {
      // get_slot_mut indexes the profile's keys: OpenDeck logs the failure
      this.dropped.push({ why: `keyDown: key ${position} is past the deck's ${device.rows * device.columns} keys (index out of bounds)`, m: { device: device.id, position } });
      return;
    }
    this.pressed.add(where);
    this.#draw(where);
    const slot = this.slots.get(where);
    this.keyDownTargets.set(`${device.id}.${position}`, where);
    if (!slot) return;
    if (slot.kind === "multi") {
      for (const child of slot.children) {
        this.#deliver(child, "keyDown");
        await sleep(100);
        this.#deliver(child, "keyUp");
        await sleep(100);
      }
      return;
    }
    this.#deliver(slot, "keyDown");
  }

  #keyUp(device, position) {
    const where = `${device.id}.Keypad.${position}`;
    this.pressed.delete(where);
    if (position < device.rows * device.columns) this.#draw(where);
    const target = this.keyDownTargets.get(`${device.id}.${position}`);
    this.keyDownTargets.delete(`${device.id}.${position}`);
    if (target !== where) return;
    const slot = this.slots.get(where);
    if (!slot || slot.kind === "multi") return;
    if (slot.kind === "other" && slot.states === 2) slot.state = (slot.state + 1) % 2;
    this.#deliver(slot, "keyUp");
    this.#draw(where);
  }

  /** The window draws one key or dial again and sends the picture to the deck's plugin. */
  #draw(where) {
    const [device, controller, position] = where.split(".");
    const slot = this.slots.get(where);
    let image = null;
    if (slot) {
      let what;
      if (slot.kind === "multi") what = "Multi Action";
      else if (slot.kind === "other") what = `${slot.name} state ${slot.state}`;
      else {
        const title = this.titles[slot.context];
        const picture = this.images[slot.context];
        what = `HubDeck action${picture ? ` picture ${picture.length}` : ""}${title ? ` title ${title}` : ""}`;
      }
      image = drawn({ controller, what, pressed: this.pressed.has(where), alert: this.marks.get(where) === "alert", ok: this.marks.get(where) === "ok", png: this.pictures === "png" });
    }
    this.#sendImage({ device, controller, position: Number(position), image });
  }

  #drawDevice(id) {
    const d = this.devices.get(id);
    for (let i = 0; i < d.rows * d.columns; i++) this.#draw(`${id}.Keypad.${i}`);
    for (let i = 0; i < d.encoders; i++) this.#draw(`${id}.Encoder.${i}`);
  }

  #drawInstance(context) {
    const i = this.instances.get(context);
    if (i && this.devices.has(i.device)) this.#draw(`${i.device}.${i.controller}.${i.position}`);
  }

  #markInstance(context, mark) {
    const i = this.instances.get(context);
    if (!i || !this.devices.has(i.device)) return;
    const where = `${i.device}.${i.controller}.${i.position}`;
    this.marks.set(where, mark);
    this.#draw(where);
    setTimeout(() => {
      if (this.marks.get(where) !== mark) return;
      this.marks.delete(where);
      if (this.devices.has(i.device)) this.#draw(where);
    }, 1500).unref?.();
  }

  #sendImage({ device, controller, position, image }) {
    if (position == null) {
      for (const name of [...this.deviceImages.keys()]) if (name.startsWith(`${device}.`)) this.deviceImages.set(name, null);
    } else this.deviceImages.set(`${device}.${controller}.${position}`, image);
    this.deviceImageLog.push({ device, controller, position, image });
    this.send({ event: "setImage", device, controller, position, image });
  }

  /** The last picture OpenDeck sent for a key (or dial) of the plugin's deck. */
  deviceImage(device, position, controller = "Keypad") {
    return this.deviceImages.get(`${device}.${controller}.${position}`);
  }

  async stop() {
    if (this.child && !this.exited) {
      this.child.kill();
      await new Promise((r) => (this.exited ? r() : this.child.once("exit", r)));
    }
    for (const client of this.server?.clients ?? []) client.terminate();
    await new Promise((r) => this.server?.close(r) ?? r());
  }
}
