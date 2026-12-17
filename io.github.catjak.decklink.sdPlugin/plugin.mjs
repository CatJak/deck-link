// Deck Link for OpenDeck: a Stream Deck key runs a HubDeck action.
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
new HubDeckKeys({
  opendeck,
  hubdeck,
  log,
  debugFile: join(here, "debug.txt"),
  debug: process.env.DECKLINK_DEBUG === "1",
  // how often keys waiting for HubDeck ask whether it answers yet (tests make it short)
  watchMs: Number(process.env.DECKLINK_WATCH_MS) || 15000,
});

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
