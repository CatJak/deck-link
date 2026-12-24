// HubDeck's side of this plugin: the plugin's WebSocket to HubDeck, in the Stream Deck SDK's
// words, which HubDeck speaks to a Stream Deck-format plugin. Nothing here knows about OpenDeck.
//
// Read in HubDeck's source (0.2.8, app/src-tauri/src/engine/sdplugins.rs and plugins.rs):
// - a folder `<name>.sdPlugin` in `<HubDeck's data folder>/plugins` whose manifest has `Actions` is
//   a Stream Deck plugin; a `.mjs` CodePath is started as `node <CodePath> -port <port> -pluginUUID
//   <a token> -registerEvent registerPlugin -info <json>` in the plugin's folder (`launch`), with
//   the first `node` of the PATH and a few usual folders (`find_node`);
// - the first message must be `{event: "registerPlugin", uuid: <that token>}` (`connection`);
// - `-info` names one device, `{id: "hubdeck", name: "HubDeck"}` (`info`), which is how this plugin
//   knows that HubDeck started it and not another program that runs Stream Deck plugins;
// - a control's `context` is its id in HubDeck: `keys.3`, `tools/keys.2` on a page, `h2/keys.3` on
//   a second hub, `dial`, `knobs.0`; a key (`keys.N`) is a Keypad, everything else an Encoder
//   (`place`), which gets `dialDown`, `dialUp` and `dialRotate {ticks}` (`outgoing`);
// - `setImage` takes a data URI (png, jpeg, gif, webp or svg+xml, under 4,000,000 characters) and
//   "" gives back the action's own picture from the manifest; `setTitle` takes the label: "" is an
//   empty one, which hides the label the user gave the control in HubDeck, and none at all gives
//   the user's back (engine/mod.rs, `plugin_look`); both are dropped for a control that does not
//   show this plugin's action (`late`); `titleParametersDidChange` tells the user's own label;
//   `setSettings` stores
//   the control's settings in the profile on the deck and tells the control's open settings page;
//   `showAlert` and `showOk` are only written to HubDeck's debug log (engine/mod.rs `flash`);
//   `setFeedback {title, value}` of a control without a screen shows on HubDeck's dial for a
//   moment, when that control was pressed or turned in the last two seconds (engine/mod.rs
//   `sdFeedback`, sdplugins.rs `touched_lately`);
//   `logMessage` is a line in HubDeck's log, after `plugin <uuid>:`.

import { EventEmitter } from "node:events";

/** The id of the one device HubDeck names in `-info`. */
export const HUBDECK_DEVICE = "hubdeck";

/** `-port 1234 -pluginUUID x -registerEvent registerPlugin -info {...}` -> `{port, uuid, registerEvent, info}`. */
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

/** Whether the program that started the plugin is HubDeck, by the device it names. */
export function startedByHubDeck(info) {
  return Array.isArray(info?.devices) && info.devices.some((d) => d?.id === HUBDECK_DEVICE);
}

/**
 * The connection to the program that started the plugin. Every message it sends is emitted under
 * its `event` name (`willAppear`, `keyDown`, `sendToPlugin`, ...) with the whole message; `close`
 * when the connection ends.
 */
export class Host extends EventEmitter {
  #socket = null;
  #uuid;

  constructor({ port, uuid, registerEvent = "registerPlugin" }) {
    super();
    this.port = port;
    this.#uuid = uuid;
    this.registerEvent = registerEvent;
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
        if (!opened) reject(new Error(`cannot connect to HubDeck on port ${this.port}`));
        this.emit("close");
      });
      socket.addEventListener("error", () => {});
    });
  }

  send(message) {
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(message));
  }

  /** The control's picture: a `data:` URI, or "" for the action's own picture from the manifest. */
  setImage(context, image) {
    this.send({ event: "setImage", context, payload: { image, target: 0 } });
  }

  /** The control's label: "" for an empty one, null for the one the user gave it in HubDeck, if any. */
  setTitle(context, title) {
    this.send({ event: "setTitle", context, payload: title == null ? { target: 0 } : { title, target: 0 } });
  }

  /** A few words on HubDeck's dial, for a control without a screen that was just used (after the label the user gave it). */
  setFeedback(context, words) {
    this.send({ event: "setFeedback", context, payload: { title: "", value: words } });
  }

  /** Stores the control's settings in HubDeck's profile and tells its open settings page. */
  setSettings(context, settings) {
    this.send({ event: "setSettings", context, payload: settings });
  }

  /** To the open settings page of one control. */
  sendToPropertyInspector(context, payload) {
    this.send({ event: "sendToPropertyInspector", context, payload });
  }

  /** A line in HubDeck's log. */
  logMessage(message) {
    this.send({ event: "logMessage", payload: { message } });
  }

  close() {
    this.#socket?.close();
  }
}
