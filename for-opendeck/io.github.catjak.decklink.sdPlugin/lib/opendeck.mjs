// The OpenDeck side of Deck Link: the plugin's WebSocket to OpenDeck, in the Stream Deck SDK's
// words, which OpenDeck speaks. Nothing here knows about HubDeck.
//
// Verified in OpenDeck's source (main, 2026-12-13):
// - a `.js`/`.mjs`/`.cjs` CodePath is started as `node <CodePath> -port <port> -pluginUUID <folder
//   name> -registerEvent registerPlugin -info <json>` in the plugin's folder, through
//   `flatpak-spawn --host node` under Flatpak (src-tauri/src/plugins/mod.rs, `initialise_plugin`);
// - the first message must be `{event: <registerEvent>, uuid}` (src-tauri/src/events/inbound/mod.rs,
//   `RegisterEvent`; src-tauri/src/plugins/mod.rs, `accept_connection`);
// - what a plugin may send and its fields (src-tauri/src/events/inbound/mod.rs, `InboundEventType`):
//   a message about an action needs the `context` of one of this plugin's instances, global
//   settings the plugin's own uuid as `context`, a message about a deck a device id that starts
//   with the plugin's `DeviceNamespace`, or OpenDeck drops it without a word.

import { EventEmitter } from "node:events";

/** `-port 57116 -pluginUUID x -registerEvent registerPlugin -info {...}` -> `{port, uuid, registerEvent, info}`. */
export function parseArgs(argv) {
  const named = {};
  for (let i = 0; i < argv.length - 1; i++) {
    if (typeof argv[i] === "string" && argv[i].startsWith("-")) {
      named[argv[i].slice(1)] = argv[i + 1];
      i++;
    }
  }
  let info = {};
  try {
    info = named.info ? JSON.parse(named.info) : {};
  } catch {
    info = {};
  }
  return { port: Number(named.port), uuid: named.pluginUUID ?? "", registerEvent: named.registerEvent ?? "registerPlugin", info };
}

/**
 * The connection to OpenDeck. Every message OpenDeck sends is emitted under its `event` name
 * (`willAppear`, `keyDown`, `sendToPlugin`, ...) with the whole message; `close` when the
 * connection ends.
 */
export class OpenDeck extends EventEmitter {
  #socket = null;
  #uuid;

  constructor({ port, uuid, registerEvent = "registerPlugin" }) {
    super();
    this.port = port;
    this.#uuid = uuid;
    this.registerEvent = registerEvent;
  }

  get uuid() {
    return this.#uuid;
  }

  /** Connect and register; resolves once the socket is open and the registration sent. */
  connect() {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${this.port}`);
      this.#socket = socket;
      let opened = false;
      socket.addEventListener("open", () => {
        opened = true;
        socket.send(JSON.stringify({ event: this.registerEvent, uuid: this.#uuid }));
        resolve();
      });
      socket.addEventListener("message", (event) => {
        let message;
        try {
          message = JSON.parse(typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8"));
        } catch {
          return;
        }
        if (message && typeof message.event === "string") this.emit(message.event, message);
      });
      socket.addEventListener("close", () => {
        if (!opened) reject(new Error(`cannot connect to OpenDeck on port ${this.port}`));
        this.emit("close");
      });
      socket.addEventListener("error", () => {});
    });
  }

  send(message) {
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(message));
  }

  /** The key's picture: a `data:` URI, or "" for the action's own image from the manifest. */
  setImage(context, image) {
    this.send({ event: "setImage", context, payload: { image, target: 0 } });
  }

  /** The key's title ("" for none). A title the user typed in OpenDeck stays over it. */
  setTitle(context, title) {
    this.send({ event: "setTitle", context, payload: { title, target: 0 } });
  }

  /** How a dial's 200 x 100 are laid out: one of OpenDeck's own ("$X1") or a file in the plugin's folder (OpenDeck: src-tauri/src/shared.rs `initialise_encoder_layout`). */
  setFeedbackLayout(context, layout) {
    this.send({ event: "setFeedbackLayout", context, payload: { layout } });
  }

  showAlert(context) {
    this.send({ event: "showAlert", context });
  }

  showOk(context) {
    this.send({ event: "showOk", context });
  }

  setSettings(context, settings) {
    this.send({ event: "setSettings", context, payload: settings });
  }

  /** OpenDeck answers with `didReceiveGlobalSettings`. */
  getGlobalSettings() {
    this.send({ event: "getGlobalSettings", context: this.#uuid });
  }

  setGlobalSettings(settings) {
    this.send({ event: "setGlobalSettings", context: this.#uuid, payload: settings });
  }

  /** To the settings page of one key (OpenDeck keeps it until that page connects). */
  sendToPropertyInspector(context, payload) {
    this.send({ event: "sendToPropertyInspector", context, payload });
  }

  /** A line in OpenDeck's own log, after the plugin's name. */
  logMessage(message) {
    this.send({ event: "logMessage", payload: { message } });
  }

  // ---- a deck of the plugin's own (OpenDeck: src-tauri/src/events/inbound/devices.rs). Its id
  // starts with the manifest's two-letter `DeviceNamespace`, or OpenDeck drops these. ----

  /** `{id, name, rows, columns, encoders, type}`; OpenDeck then sends each key's picture as `setImage`. */
  registerDevice(device) {
    this.send({ event: "registerDevice", payload: device });
  }

  /** Takes the device away again; OpenDeck saves its profile and forgets it until it registers anew. */
  deregisterDevice(id) {
    this.send({ event: "deregisterDevice", payload: id });
  }

  keyDown(device, position) {
    this.send({ event: "keyDown", payload: { device, position } });
  }

  keyUp(device, position) {
    this.send({ event: "keyUp", payload: { device, position } });
  }

  /** A dial turned by `ticks` (> 0 clockwise). */
  encoderChange(device, position, ticks) {
    this.send({ event: "encoderChange", payload: { device, position, ticks } });
  }

  encoderDown(device, position) {
    this.send({ event: "encoderDown", payload: { device, position } });
  }

  encoderUp(device, position) {
    this.send({ event: "encoderUp", payload: { device, position } });
  }

  close() {
    this.#socket?.close();
  }
}
