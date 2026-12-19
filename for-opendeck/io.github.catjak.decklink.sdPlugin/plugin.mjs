// Deck Link for OpenDeck (the half that goes into OpenDeck's plugins folder): a Stream Deck key
// runs a HubDeck action, and HubDeck's controls run OpenDeck's actions through a deck this plugin
// adds to OpenDeck. The other half, "io.github.catjak.decklink.for-hubdeck.sdPlugin", goes into
// HubDeck. OpenDeck starts this file with Node (see lib/opendeck.mjs); everything it needs is in
// this folder.

import { readFileSync, rmSync } from "node:fs";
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
const { LinkedDeck } = await import("./lib/deck.mjs");
const { OpenDeckFiles, configFolders } = await import("./lib/opendeck-files.mjs");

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

// HubDeck runs Stream Deck plugins too, and gives every plugin one device with the id "hubdeck"
// (HubDeck: app/src-tauri/src/engine/sdplugins.rs `info`). This half does nothing useful there.
const inHubDeck = Array.isArray(args.info?.devices) && args.info.devices.some((d) => d?.id === "hubdeck");
if (inHubDeck) {
  const line = `Deck Link ${version}: this folder (io.github.catjak.decklink.sdPlugin) is the half for OpenDeck, but HubDeck started it. Take it out of HubDeck's plugins folder and put "io.github.catjak.decklink.for-hubdeck.sdPlugin" there instead (see Deck Link's README).`;
  log(line);
  opendeck.on("willAppear", (m) => {
    opendeck.setImage(m.context, "");
    opendeck.setTitle(m.context, "For\nOpenDeck");
  });
  opendeck.on("close", () => process.exit(0));
  try {
    await opendeck.connect();
    opendeck.logMessage(line);
  } catch (e) {
    log(`${e?.message ?? e}; stopping.`);
    process.exit(1);
  }
} else {
  await asOpenDeckPlugin();
}

async function asOpenDeckPlugin() {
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
  });
  const files = new OpenDeckFiles({ folders: configFolders({ here }) });
  // how often to look for HubDeck's Deck Link plugin while not linked to it, and how long a key made
  // for HubDeck is kept though no control uses it (tests make both short)
  const statusFile = join(here, "status.json");
  process.on("exit", () => rmSync(statusFile, { force: true }));
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => process.exit(0));
  const deck = new LinkedDeck({ opendeck, hubdeck, files, info: args.info, version, log, debugFile, debug, statusFile, retryMs: Number(process.env.DECKLINK_LINK_MS) || 3000, youngMs: process.env.DECKLINK_YOUNG_MS ? Number(process.env.DECKLINK_YOUNG_MS) : undefined });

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
  await deck.start();
}

