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

import { spawn } from "node:child_process";
import { WebSocketServer } from "ws";

export const PLUGIN_UUID = "io.github.catjak.decklink.sdPlugin";
export const ACTION_UUID = "io.github.catjak.decklink.hubdeck";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class FakeOpenDeck {
  constructor({ uuid = PLUGIN_UUID, action = ACTION_UUID, columns = 5, quiet = false } = {}) {
    this.uuid = uuid;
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
    const needsInstance = ["setSettings", "getSettings", "setTitle", "setImage", "setState", "showAlert", "showOk", "sendToPropertyInspector"];
    if (needsInstance.includes(m.event) && !this.#instance(m.context)) {
      this.dropped.push({ why: `${m.event} for a context that is not an instance of this plugin`, m });
      return;
    }
    switch (m.event) {
      case "setImage":
        if (!m.payload || typeof m.payload !== "object" || (m.payload.image != null && typeof m.payload.image !== "string")) this.dropped.push({ why: "setImage payload", m });
        else this.images[m.context] = m.payload.image ?? "";
        break;
      case "setTitle":
        if (!m.payload || typeof m.payload !== "object" || (m.payload.title != null && typeof m.payload.title !== "string")) this.dropped.push({ why: "setTitle payload", m });
        else this.titles[m.context] = m.payload.title ?? "";
        break;
      case "showAlert":
        this.alerts[m.context] = (this.alerts[m.context] ?? 0) + 1;
        break;
      case "showOk":
        this.oks[m.context] = (this.oks[m.context] ?? 0) + 1;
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
    const coordinates = i.controller === "Encoder" ? { row: 0, column: i.position } : { row: Math.floor(i.position / this.columns), column: i.position % this.columns };
    return { settings: i.settings, coordinates, controller: i.controller, state: 0, isInMultiAction: false };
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

  async stop() {
    if (this.child && !this.exited) {
      this.child.kill();
      await new Promise((r) => (this.exited ? r() : this.child.once("exit", r)));
    }
    for (const client of this.server?.clients ?? []) client.terminate();
    await new Promise((r) => this.server?.close(r) ?? r());
  }
}
