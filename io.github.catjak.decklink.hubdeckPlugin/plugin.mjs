// Deck Link for HubDeck: HubDeck's controls press the keys and turn the dials of the deck Deck
// Link's OpenDeck plugin adds to OpenDeck, and show the pictures OpenDeck draws for them.
// HubDeck starts this file with Node in this folder (`command` in manifest.json), with
// HUBDECK_PORT, HUBDECK_PLUGIN and HUBDECK_TOKEN set (HubDeck's source: docs/PLUGINS.md,
// app/src-tauri/src/engine/plugins.rs `launch`); everything it needs is in this folder.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** Until HubDeck takes this plugin's messages, lines go to the output HubDeck gave it; then to HubDeck's log. */
let toHubDeck = null;

function log(line) {
  if (toHubDeck) return toHubDeck(line);
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${now.toTimeString().slice(0, 8)}`;
  process.stdout.write(`${stamp} Deck Link: ${line}\n`);
}

if (typeof WebSocket !== "function") {
  log(`Deck Link needs Node 22 or later; this is Node ${process.version}.`);
  process.exit(1);
}

const { HUBDECK_PORT: port, HUBDECK_PLUGIN: plugin, HUBDECK_TOKEN: token } = process.env;
if (!port || !plugin || !token) {
  log("Deck Link's HubDeck plugin is started by HubDeck (no HUBDECK_PORT, HUBDECK_PLUGIN or HUBDECK_TOKEN set): put this folder in HubDeck's plugins folder and restart HubDeck.");
  process.exit(1);
}

const { LinkServer } = await import("./lib/link.mjs");
const { OpenDeckKeys } = await import("./lib/keys.mjs");

let version = "?";
try {
  version = JSON.parse(readFileSync(join(here, "manifest.json"), "utf8")).version ?? "?";
} catch {}

// more in the log while a file named debug.txt is in this folder (or with DECKLINK_DEBUG=1)
const debugFile = join(here, "debug.txt");
let debugOn = process.env.DECKLINK_DEBUG === "1";
let debugCheckedAt = 0;
function debug(line) {
  if (process.env.DECKLINK_DEBUG !== "1" && Date.now() - debugCheckedAt > 3000) {
    debugCheckedAt = Date.now();
    debugOn = existsSync(debugFile);
  }
  if (debugOn) log(`debug: ${line}`);
}

process.on("uncaughtException", (e) => log(`unexpected: ${e?.stack ?? e}`));
process.on("unhandledRejection", (e) => log(`unexpected: ${e?.stack ?? e}`));

const link = new LinkServer({ folder: here, log });
try {
  await link.start();
} catch (e) {
  log(`cannot listen for OpenDeck's Deck Link plugin: ${e?.message ?? e}; stopping.`);
  process.exit(1);
}
// link.json goes with this program, however it ends but a kill
process.on("exit", () => link.forget());
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => process.exit(0));

const ws = new WebSocket(`ws://127.0.0.1:${port}`);
const send = (message) => {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
};
const keys = new OpenDeckKeys({ send, link, log, debug });

ws.onopen = () => {
  send({ event: "register", plugin, token });
  toHubDeck = (line) => send({ event: "log", message: line });
  log(`Deck Link ${version} started (Node ${process.version}); OpenDeck's Deck Link plugin links on port ${link.port}.`);
};

ws.onmessage = ({ data }) => {
  let m;
  try {
    m = JSON.parse(String(data));
  } catch {
    return debug("a message from HubDeck that is not JSON");
  }
  if (m?.event === "error" && /unknown plugin or token/.test(String(m.message))) {
    // HubDeck answers a refused register with this, then closes the connection
    toHubDeck = null;
    return log(`HubDeck refused this plugin (${m.message}).`);
  }
  try {
    keys.heard(m);
  } catch (e) {
    log(`${m?.event}: ${e?.stack ?? e}`);
  }
};

// HubDeck closed the connection (it quit, or refused this plugin): stop; HubDeck starts it again
ws.onclose = async () => {
  toHubDeck = null;
  log("HubDeck closed the connection; stopping.");
  await link.close();
  process.exit(0);
};
ws.onerror = () => {};
