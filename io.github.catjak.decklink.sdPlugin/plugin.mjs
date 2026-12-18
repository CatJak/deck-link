// Deck Link for OpenDeck: a Stream Deck key runs a HubDeck action, and HubDeck's controls run
// OpenDeck's actions through a deck this plugin adds to OpenDeck.
// OpenDeck starts this file with Node (see lib/opendeck.mjs); everything it needs is in this folder.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function log(line) {
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${now.toTimeString().slice(0, 8)}`;
  process.stdout.write(`${stamp} ${line}\n`);
}

if (typeof WebSocket !== "function" || typeof fetch !== "function") {
  log(`Deck Link needs Node 22 or later; this is Node ${process.version}.`);
  process.exit(1);
}

const { OpenDeck, parseArgs } = await import("./lib/opendeck.mjs");
const { HubDeck, FOLDER_ENV } = await import("./lib/hubdeck.mjs");
const { HubDeckKeys } = await import("./lib/action.mjs");
const { LinkedDeck, DEVICE } = await import("./lib/deck.mjs");

let version = "?";
try {
  version = JSON.parse(readFileSync(join(here, "manifest.json"), "utf8")).Version ?? "?";
} catch {}

const args = parseArgs(process.argv.slice(2));
if (!args.port || !args.uuid) {
  log("Deck Link is an OpenDeck plugin: OpenDeck starts it (no -port or -pluginUUID given).");
  process.exit(1);
}

process.on("uncaughtException", (e) => log(`unexpected: ${e?.stack ?? e}`));
process.on("unhandledRejection", (e) => log(`unexpected: ${e?.stack ?? e}`));

log(`Deck Link ${version} starting (Node ${process.version}, OpenDeck on port ${args.port}${process.env[FOLDER_ENV] ? `, ${FOLDER_ENV} set` : ""})`);

const opendeck = new OpenDeck(args);
const hubdeck = new HubDeck({ log });
const debugFile = join(here, "debug.txt");
const debug = process.env.DECKLINK_DEBUG === "1";
new HubDeckKeys({
  opendeck,
  hubdeck,
  log,
  debugFile,
  debug,
  // how often keys waiting for HubDeck ask whether it answers yet (tests make it short)
  watchMs: Number(process.env.DECKLINK_WATCH_MS) || 15000,
  // the deck below: a HubDeck action on it must not press it again
  deck: DEVICE.id,
});
// how often to look for HubDeck's Deck Link plugin while not linked to it (tests make it short)
const deck = new LinkedDeck({ opendeck, hubdeck, log, debugFile, debug, retryMs: Number(process.env.DECKLINK_LINK_MS) || 3000 });

opendeck.on("close", () => {
  log("OpenDeck closed the connection; stopping.");
  process.exit(0);
});

try {
  await opendeck.connect();
} catch (e) {
  log(`${e?.message ?? e}; stopping.`);
  process.exit(1);
}
opendeck.getGlobalSettings();
deck.start();
