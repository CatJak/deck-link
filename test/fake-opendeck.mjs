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
// With a config folder (`config`), also what Deck Link's deck needs of OpenDeck's files and window,
// read in OpenDeck 2.14.3 and tried with a real one (a deck with several profiles is only read):
// - a device's profiles are read from `profiles/<device>/<profile>.json` when the device registers
//   (instances of plugins that are not installed are dropped, and what is past the device's keys and
//   dials) and saved again, `data:` pictures as files in `images/<device>/<profile>/<context>/`;
//   `deregisterDevice` saves the one that is shown and forgets the device; both are told to the
//   plugins as `deviceDidConnect` and `deviceDidDisconnect` (events/inbound/devices.rs,
//   store/profiles.rs, store/simplified_profile.rs);
// - which profile a device shows is read from `profiles/<device>.json` the first time OpenDeck
//   meets the device's id, and kept from then on (store/profiles.rs `get_selected_profile`);
//   choosing one in the window, new or not: `selectProfile` (events/frontend/profiles.rs);
// - OpenDeck's window reads a device's profile only the first time it sees the device's id
//   (src/components/DeviceSelector.svelte `registered`), so what a file gained while the device was
//   away gets no picture under the same id: `windowSeen`;
// - a settings page registers with `registerPropertyInspector` and its instance's context; a second
//   one for the same context is closed at once (events/mod.rs `register_plugin`), and the window
//   holds the pages of every action, of those that have one, of the profile that the device it
//   shows has chosen (PropertyInspectorView.svelte): `windowShows`;
// - what a settings page saved is in the profile's file up to 30 s later (main.rs `SAVE_PROBE`):
//   `unsaved`, for a device that is not the plugin's own.

import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { deflateSync } from "node:zlib";
import { WebSocketServer } from "ws";

export const PLUGIN_UUID = "io.github.catjak.decklink.sdPlugin";
export const ACTION_UUID = "io.github.catjak.decklink.hubdeck";
/** Another plugin installed in the stand-in's config folder: its actions are the "other" actions. */
export const STANDIN_PLUGIN = "com.example.standin.sdPlugin";

/** store/mod.rs `save`: into another file first, then put in place, so that the plugin never reads half a file. */
function writeWhole(file, text) {
  writeFileSync(`${file}.temp`, text);
  renameSync(`${file}.temp`, file);
}

/**
 * Deck Link's plugin copied from the repository's folder into another one, where it can write its
 * `status.json` without another test, running beside this one, seeing it. What a plugin that was
 * run in the repository's folder left there is not copied.
 */
export function copyPlugin(source, folder) {
  cpSync(source, folder, { recursive: true, filter: (src) => !/(link\.json|debug\.txt|status\.json)$/.test(src) });
  return folder;
}

/**
 * An OpenDeck config folder for the stand-in: `settings.json` with OpenDeck's version, Deck Link's
 * OpenDeck plugin copied into `plugins` as an owner installs it, another plugin with three actions
 * (one with a settings page, one for keys and dials, one hidden from the list), and a Stream Deck
 * ("sd-TEST") with two profiles. Returns the folder of Deck Link's plugin in it.
 */
export function furnishConfig(config, { source, version = "2.14.3" }) {
  rmSync(config, { recursive: true, force: true });
  mkdirSync(join(config, "plugins", STANDIN_PLUGIN, "icons"), { recursive: true });
  mkdirSync(join(config, "plugins", STANDIN_PLUGIN, "pi"), { recursive: true });
  writeFileSync(join(config, "settings.json"), JSON.stringify({ version, language: "en" }));
  copyPlugin(source, join(config, "plugins", PLUGIN_UUID));
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#48c"/></svg>';
  writeFileSync(join(config, "plugins", STANDIN_PLUGIN, "icons", "lamp.svg"), svg);
  writeFileSync(join(config, "plugins", STANDIN_PLUGIN, "pi", "lamp.html"), "<!doctype html><title>Lamp</title>");
  writeFileSync(
    join(config, "plugins", STANDIN_PLUGIN, "manifest.json"),
    JSON.stringify({
      Name: "Stand-in Plugin",
      Category: "Home",
      Version: "1.2.3",
      CodePath: "none.mjs",
      Actions: [
        { UUID: "com.example.standin.lamp", Name: "Lamp", Icon: "icons/lamp", Tooltip: "Switches a lamp", PropertyInspectorPath: "pi/lamp.html", States: [{ Image: "icons/lamp" }, { Image: "icons/lamp" }] },
        { UUID: "com.example.standin.volume", Name: "Volume", Icon: "icons/lamp", Tooltip: "Turns the volume", Controllers: ["Keypad", "Encoder"], States: [{}] },
        { UUID: "com.example.standin.secret", Name: "Secret", Icon: "icons/lamp", VisibleInActionsList: false, States: [{}] },
      ],
    }),
  );
  const state = (text = "") => ({ image: `plugins/${STANDIN_PLUGIN}/icons/lamp.svg`, image_override: null, image_scale: 100, background_colour: "#000000", name: "", text, text_override: null, show: true, colour: "#FFFFFF", stroke_colour: "#000000", alignment: "middle", family: "Liberation Sans", style: "Regular", size: 16, stroke_size: 3, underline: false });
  const action = (name, uuid, plugin, extra = {}) => ({ name, uuid, plugin, tooltip: "", icon: `plugins/${STANDIN_PLUGIN}/icons/lamp.svg`, disable_automatic_states: false, visible_in_action_list: true, supported_in_multi_actions: true, property_inspector: "", controllers: ["Keypad"], encoder: null, states: [state()], ...extra });
  const lamp = action("Lamp", "com.example.standin.lamp", STANDIN_PLUGIN, { property_inspector: `plugins/${STANDIN_PLUGIN}/pi/lamp.html`, states: [state(), state()] });
  const volume = action("Volume", "com.example.standin.volume", STANDIN_PLUGIN, { controllers: ["Keypad", "Encoder"] });
  const own = action("HubDeck action", ACTION_UUID, PLUGIN_UUID);
  const instance = (a, context, settings, text = "") => ({ action: a, context, states: a.states.map(() => state(text)), current_state: 0, settings, children: null });
  mkdirSync(join(config, "profiles", "sd-TEST"), { recursive: true });
  writeFileSync(join(config, "profiles", "sd-TEST.json"), JSON.stringify({ selected_profile: "Default" }));
  writeFileSync(
    join(config, "profiles", "sd-TEST", "Default.json"),
    JSON.stringify({ keys: [instance(lamp, "Keypad.0.0", { room: "desk" }, "Desk lamp"), instance(own, "Keypad.1.0", { action: "core.media" }), null, instance(volume, "Keypad.3.0", {})], sliders: [instance(volume, "Encoder.0.0", { step: 2 })], infobars: [] }),
  );
  writeFileSync(join(config, "profiles", "sd-TEST", "Games.json"), JSON.stringify({ keys: [null, instance(lamp, "Keypad.1.0", { room: "den" }, "Den")], sliders: [], infobars: [] }));
  return join(config, "plugins", PLUGIN_UUID);
}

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
  constructor({ uuid = PLUGIN_UUID, action = ACTION_UUID, columns = 5, quiet = false, pictures = "text", config = null } = {}) {
    this.uuid = uuid;
    /** OpenDeck's config folder, for a plugin that reads OpenDeck's files (null: none) */
    this.config = config;
    /** device id -> the places the window read when it first saw that id */
    this.windowSeen = new Map();
    /** the device OpenDeck's window shows: it holds the settings pages of that device's actions */
    this.windowShows = null;
    /** context -> the socket of the settings page registered for it */
    this.pageSockets = new Map();
    /** what settings pages saved: { context, settings } */
    this.pageSets = [];
    /** context -> its settings now, where the profile's file does not have them yet */
    this.unsaved = new Map();
    /** every context a settings page registered for, in order */
    this.pagesAsked = [];
    /** context -> settings its plugin saved while no page was open: sent to the next one first (events/mod.rs PROPERTY_INSPECTOR_QUEUES) */
    this.pageQueues = new Map();
    /** while true, a deregisterDevice is not answered (an OpenDeck that is busy, or stuck) */
    this.deaf = false;
    /** while true, a registerDevice of a deck it does not know is not taken */
    this.refusesNew = false;
    /** device id -> the profile it shows, as OpenDeck keeps it while it runs */
    this.selected = new Map();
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
    /** instances that went away, until the plugin has heard of it (see `removeKey`) */
    this.leaving = new Set();
    this.images = {};
    this.titles = {};
    /** context -> the layout a dial has: the name of one of OpenDeck's own, or what is in the plugin's file */
    this.layouts = {};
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
      ws.on("pong", (context) => this.leaving.delete(context.toString()));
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
          if (m.event === "registerPropertyInspector") return this.#page(ws, String(m.uuid));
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
    this.pluginFolder = folder;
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
    if (["registerDevice", "deregisterDevice", "keyDown", "keyUp", "encoderChange", "encoderDown", "encoderUp"].includes(m.event)) return this.#fromDeck(m);
    const needsInstance = ["setSettings", "getSettings", "setTitle", "setImage", "setState", "showAlert", "showOk", "sendToPropertyInspector"];
    if (needsInstance.includes(m.event) && !this.#instance(m.context)) {
      if (!this.leaving.has(m.context)) this.dropped.push({ why: `${m.event} for a context that is not an instance of this plugin`, m });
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
      case "setFeedbackLayout": {
        // shared.rs `initialise_encoder_layout`: one of its own, or a .json file inside the plugin's folder
        const layout = m.payload?.layout;
        const file = typeof layout === "string" && join(this.pluginFolder, layout);
        if (/^\$(X1|A0|A1|B1|B2|C1)$/.test(layout)) this.layouts[m.context] = layout;
        else if (file && file.startsWith(this.pluginFolder + sep) && file.endsWith(".json") && existsSync(file)) this.layouts[m.context] = JSON.parse(readFileSync(file, "utf8"));
        else this.dropped.push({ why: "setFeedbackLayout: no such layout", m });
        break;
      }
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
    // what was on its way when the key went is dropped too, but is no mistake of the plugin: all it
    // sent before it heard of this comes before its answer to a ping
    this.leaving.add(context);
    this.socket.ping(context);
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
    const id = m.event === "registerDevice" ? p?.id : m.event === "deregisterDevice" ? p : p?.device;
    // inbound/mod.rs: the device id's first two letters must be this plugin's namespace
    if (typeof id !== "string" || !this.namespace || id.slice(0, 2) !== this.namespace) {
      this.dropped.push({ why: `${m.event} for a device outside the plugin's namespace (${this.namespace})`, m });
      return;
    }
    if (m.event === "registerDevice") return this.#registerDevice(p);
    if (m.event === "deregisterDevice") return this.#deregisterDevice(id);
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
    if (this.refusesNew && !this.selected.has(p.id)) return;
    this.devices.set(p.id, { touchpoints: 0, infobars: 0, ...p });
    if (this.config) {
      for (const id of this.profiles(p.id)) this.#write(p.id, id, this.#read(p.id, id));
      this.#load(p.id);
      this.#save(p.id);
    }
    // the window reads the device's profile now, if it never saw this id
    if (!this.windowSeen.has(p.id)) this.windowSeen.set(p.id, new Set([...this.slots.keys()].filter((name) => name.startsWith(`${p.id}.`))));
    const info = { event: "deviceDidConnect", device: p.id, deviceInfo: { id: p.id, name: p.name, size: { rows: p.rows, columns: p.columns }, type: p.type } };
    this.deviceMessages.push(info);
    this.send(info);
    this.deviceMessages.push({ event: "setBrightness", device: p.id, brightness: this.brightness });
    this.send({ event: "setBrightness", device: p.id, brightness: this.brightness });
    for (const [name, slot] of this.slots) if (name.startsWith(`${p.id}.`)) this.#appear(slot);
    this.#drawDevice(p.id);
  }

  /** events/inbound/devices.rs `deregister_device`: the profile is saved, the device forgotten, the plugins told. */
  #deregisterDevice(id) {
    if (!this.devices.has(id) || this.deaf) return;
    if (this.config) this.#save(id);
    this.devices.delete(id);
    for (const name of [...this.slots.keys()]) if (name.startsWith(`${id}.`)) this.#forget(name);
    for (const name of [...this.deviceImages.keys()]) if (name.startsWith(`${id}.`)) this.deviceImages.delete(name);
    this.deviceMessages.push({ event: "deviceDidDisconnect", device: id });
    this.send({ event: "deviceDidDisconnect", device: id });
  }

  // ---------- OpenDeck's files (with `config`) ----------

  #profileFile(device, profile = this.shown(device)) {
    return join(this.config, "profiles", device, `${profile}.json`);
  }

  /** store/profiles.rs `get_device_profiles`. */
  profiles(device) {
    const folder = join(this.config, "profiles", device);
    const files = existsSync(folder) ? readdirSync(folder, { recursive: true }).filter((f) => f.endsWith(".json")) : [];
    return files.length ? files.map((f) => f.slice(0, -5)) : ["Default"];
  }

  /** The profile a device shows (store/profiles.rs `get_selected_profile`). */
  shown(device) {
    if (!this.config) return "Default";
    if (!this.selected.has(device)) {
      const file = join(this.config, "profiles", `${device}.json`);
      this.selected.set(device, existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).selected_profile : "Default");
    }
    const all = this.profiles(device);
    return all.includes(this.selected.get(device)) ? this.selected.get(device) : all[0];
  }

  /** The owner chooses a profile of a device in OpenDeck's window, or makes one by a new name. */
  selectProfile(device, profile) {
    this.#save(device);
    for (const name of [...this.slots.keys()]) if (name.startsWith(`${device}.`)) this.#forget(name, true);
    this.clearScreen(device);
    this.selected.set(device, profile);
    if (!existsSync(this.#profileFile(device, profile))) this.#write(device, profile, { keys: [], sliders: [] });
    this.#load(device);
    this.#save(device);
    this.windowSeen.set(device, new Set([...this.slots.keys()].filter((name) => name.startsWith(`${device}.`))));
    for (const [name, slot] of this.slots) if (name.startsWith(`${device}.`)) this.#appear(slot);
    this.#drawDevice(device);
  }

  #forget(name, tell = false) {
    const slot = this.slots.get(name);
    for (const s of slot.kind === "multi" ? slot.children : [slot]) {
      if (s.kind !== "own") continue;
      if (tell) this.#event("willDisappear", s.context);
      this.instances.delete(s.context);
    }
    this.slots.delete(name);
  }

  /** A profile's file as OpenDeck takes it: what is past the device's keys and dials is cut off, and what no installed plugin has. */
  #read(device, profile) {
    const d = this.devices.get(device);
    let file = { keys: [], sliders: [] };
    try {
      file = JSON.parse(readFileSync(this.#profileFile(device, profile), "utf8"));
    } catch {}
    const installed = (json) => json && (json.action.plugin === "opendeck" || existsSync(join(this.config, "plugins", json.action.plugin, "manifest.json")));
    const sized = (list, n) => Array.from({ length: n }, (_, i) => (installed(list?.[i]) ? list[i] : null));
    return { keys: sized(file.keys, d.rows * d.columns), sliders: sized(file.sliders, d.encoders) };
  }

  /** A profile's file as OpenDeck writes it: a `data:` picture goes into a file of the key's own (simplified_profile.rs `normalise_image`). */
  #write(device, profile, { keys, sliders }) {
    const file = this.#profileFile(device, profile);
    const text = JSON.stringify({ keys, sliders, infobars: [] }, null, 2);
    const written = JSON.parse(text);
    for (const json of [...written.keys, ...written.sliders].flatMap((i) => (i ? [i, ...(i.children ?? [])] : []))) {
      for (const [n, state] of json.states.entries()) {
        for (const [field, suffix] of [["image", ""], ["image_override", "-user"]]) {
          const data = /^data:image\/(\w+)[^,]*;base64,(.*)$/.exec(state[field] ?? "");
          if (!data) continue;
          const folder = join(this.config, "images", device, profile, json.context);
          mkdirSync(folder, { recursive: true });
          state[field] = `${n}${suffix}.${data[1]}`;
          writeFileSync(join(folder, state[field]), Buffer.from(data[2], "base64"));
        }
      }
    }
    mkdirSync(dirname(file), { recursive: true });
    writeWhole(file, JSON.stringify(written, null, 2));
  }

  /** An instance as OpenDeck keeps it in a profile file, for a slot made with `place`. */
  #jsonOf(slot, controller, position, index = 0) {
    // as read from the profile file, in the state it is in now
    if (slot.json) return slot.kind === "other" ? { ...slot.json, current_state: slot.state ?? slot.json.current_state } : slot.json;
    const own = slot.kind === "own";
    const state = { image: "icon", image_override: null, image_scale: 100, background_colour: "#000000", name: "", text: "", text_override: null, show: true, colour: "#FFFFFF", stroke_colour: "#000000", alignment: "middle", family: "Liberation Sans", style: "Regular", size: 16, stroke_size: 3, underline: false };
    const name = slot.kind === "multi" ? "Multi Action" : own ? "HubDeck action" : slot.name;
    const states = Array.from({ length: slot.states ?? 1 }, () => ({ ...state }));
    return {
      action: {
        name,
        uuid: slot.kind === "multi" ? "opendeck.multiaction" : own ? this.action : `com.example.standin.${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        plugin: slot.kind === "multi" ? "opendeck" : own ? this.uuid : STANDIN_PLUGIN,
        tooltip: "",
        icon: "icon",
        disable_automatic_states: false,
        visible_in_action_list: true,
        supported_in_multi_actions: true,
        property_inspector: "",
        controllers: ["Keypad", "Encoder"],
        encoder: null,
        states,
      },
      context: `${controller}.${position}.${index}`,
      states: structuredClone(states),
      current_state: slot.state ?? 0,
      settings: own ? (this.instances.get(slot.context)?.settings ?? {}) : (slot.settings ?? {}),
      children: slot.kind === "multi" ? slot.children.map((c, i) => this.#jsonOf(c, controller, position, i + 1)) : null,
    };
  }

  /** store/profiles.rs: the profile the device shows, written whole. */
  #save(device) {
    const d = this.devices.get(device);
    if (!d) return;
    const keys = Array.from({ length: d.rows * d.columns }, () => null);
    const sliders = Array.from({ length: d.encoders }, () => null);
    for (const [name, slot] of this.slots) {
      const [dev, controller, position] = name.split(".");
      if (dev !== device) continue;
      const json = this.#jsonOf(slot, controller, Number(position));
      if (slot.kind === "own") json.settings = this.instances.get(slot.context)?.settings ?? json.settings;
      (controller === "Encoder" ? sliders : keys)[Number(position)] = json;
    }
    this.#write(device, this.shown(device), { keys, sliders });
    writeWhole(join(this.config, "profiles", `${device}.json`), JSON.stringify({ selected_profile: this.shown(device) }));
  }

  /** What is on the device now: the profile it shows, as its file has it. */
  #load(device) {
    const profile = this.shown(device);
    const file = this.#read(device, profile);
    for (const [list, controller] of [
      [file.keys ?? [], "Keypad"],
      [file.sliders ?? [], "Encoder"],
    ]) {
      for (const [position, json] of list.entries()) {
        if (!json) continue;
        const where = `${device}.${controller}.${position}`;
        const one = (j, index) => {
          if (j.action.plugin === this.uuid) {
            const context = `${device}.${profile}.${controller}.${position}.${index}`;
            this.instances.set(context, { device, profile, controller, position, index, settings: j.settings ?? {}, state: 0 });
            return { kind: "own", context, where, json: j };
          }
          return { kind: "other", name: j.action.name, states: j.states.length, state: j.current_state ?? 0, where, controller, position, device, index, json: j };
        };
        this.slots.set(where, Array.isArray(json.children) && json.children.length ? { kind: "multi", where, json, children: json.children.map((c, i) => one(c, i + 1)) } : one(json, 0));
      }
    }
  }

  /** An instance as OpenDeck has it now, by its context (`device.profile.Controller.position.index`), of the plugin's deck or any other. */
  #instanceNow(context) {
    const [device, profile, controller, position, index] = context.split(".");
    let json = null;
    if (this.devices.has(device)) {
      const slot = profile === this.shown(device) ? this.slots.get(`${device}.${controller}.${position}`) : null;
      json = slot ? this.#jsonOf(slot, controller, Number(position)) : null;
    } else if (this.config && existsSync(this.#profileFile(device, profile))) {
      const file = JSON.parse(readFileSync(this.#profileFile(device, profile), "utf8"));
      json = (controller === "Encoder" ? file.sliders : file.keys)[Number(position)] ?? null;
      if (Number(index)) json = json?.children?.find((c) => c.context === `${controller}.${position}.${index}`) ?? null;
    }
    return json && this.unsaved.has(context) ? { ...json, settings: this.unsaved.get(context) } : json;
  }

  /** A settings page registered for an instance. */
  #page(ws, context) {
    const [device, profile, controller, position] = context.split(".");
    this.pagesAsked.push(context);
    ws.removeAllListeners("message");
    const window = this.windowShows === device && this.shown(device) === profile && Boolean(this.#instanceNow(context)?.action.property_inspector);
    if (this.pageSockets.has(context) || window) return ws.close();
    this.pageSockets.set(context, ws);
    const received = (settings) => ws.send(JSON.stringify({ event: "didReceiveSettings", action: this.#instanceNow(context)?.action.uuid, context, device, payload: { settings, coordinates: { row: 0, column: 0 }, controller, state: 0, isInMultiAction: false } }));
    for (const settings of this.pageQueues.get(context) ?? []) received(settings);
    this.pageQueues.delete(context);
    ws.on("message", (raw) => {
      let m;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const json = this.#instanceNow(context);
      if (m.context !== context || !json) return;
      if (m.event === "getSettings") received(json.settings);
      else if (m.event === "setSettings") {
        const slot = this.devices.has(device) ? this.slots.get(`${device}.${controller}.${position}`) : null;
        if (slot) slot.json = { ...json, settings: m.payload };
        else this.unsaved.set(context, m.payload);
        this.pageSets.push({ context, settings: m.payload });
      }
    });
    ws.on("close", () => {
      if (this.pageSockets.get(context) === ws) this.pageSockets.delete(context);
    });
  }

  /**
   * Put an action on a key or dial of the plugin's deck, as dragging it there in OpenDeck's window:
   * `own` (this plugin's action, with `settings`), `other` (another plugin's action, `name`, one or
   * two `states`), or `multi` (a multi action of `children`, each `own` or `other`).
   */
  place({ device, controller = "Keypad", position, kind = "other", name = "Other action", states = 1, settings = {}, children = [], profile = this.shown(device) }) {
    const where = `${device}.${controller}.${position}`;
    if (this.slots.has(where)) this.unplace({ device, controller, position });
    const make = (spec, index) => {
      if ((spec.kind ?? "other") === "own") {
        const context = `${device}.${profile}.${controller}.${position}.${index}`;
        this.instances.set(context, { device, profile, controller, position, index, settings: spec.settings ?? {}, state: 0 });
        return { kind: "own", context, where };
      }
      return { kind: "other", name: spec.name ?? "Other action", states: spec.states ?? 1, state: 0, where, controller, position, device, index, settings: spec.settings ?? {} };
    };
    const slot = kind === "multi" ? { kind: "multi", where, children: children.map((c, i) => make(c, i + 1)) } : make({ kind, name, states, settings }, 0);
    this.slots.set(where, slot);
    // the window did this itself: it knows the place, and OpenDeck saves the profile
    this.windowSeen.get(device)?.add(where);
    if (this.config) this.#save(device);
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
    if (this.config) this.#save(device);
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
    } else this.otherEvents.push({ event, name: slot.name, where: slot.where, state: slot.state, settings: (slot.json ?? slot).settings, ...extra });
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
    // the window draws what it read of the device's profile: a place it does not know stays empty
    const seen = this.windowSeen.get(device);
    const slot = !seen || seen.has(where) ? this.slots.get(where) : null;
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
