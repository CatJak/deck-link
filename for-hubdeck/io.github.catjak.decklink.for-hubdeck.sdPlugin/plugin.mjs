// Deck Link for HubDeck (the half that goes into HubDeck's plugins folder): a HubDeck control set
// to "OpenDeck or StreamController action" runs an action of OpenDeck or of StreamController and
// shows the picture that app draws for it. The other halves, "io.github.catjak.decklink.sdPlugin"
// and "io_github_catjak_decklink", go into OpenDeck and StreamController.
// HubDeck starts this file with Node (see lib/host.mjs); everything it needs is in this folder.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

let version = "?";
try {
  version = JSON.parse(readFileSync(join(here, "manifest.json"), "utf8")).Version ?? "?";
} catch {}

/** Until HubDeck takes this plugin's messages, lines go to the plugin's output; then to HubDeck's log. */
let toHost = null;

function log(line) {
  if (toHost) return toHost(line);
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${now.toTimeString().slice(0, 8)}`;
  process.stdout.write(`${stamp} ${line}\n`);
}

// How this start went, in a file the settings page can read when the plugin itself does not answer
// (HubDeck does not keep what a plugin writes to its output). No secrets in it.
const statusFile = join(here, "status.json");
function status(problem = null, message = "") {
  try {
    writeFileSync(statusFile, JSON.stringify({ version, node: process.version, pid: process.pid, started: new Date().toISOString(), problem, message }, null, 2));
  } catch {}
}

function stop(problem, message) {
  status(problem, message);
  log(message);
  process.exit(1);
}

if (typeof WebSocket !== "function") stop("node", `Deck Link needs Node 22 or later; HubDeck started it with Node ${process.version}.`);

const { Host, parseArgs, startedByHubDeck } = await import("./lib/host.mjs");
const args = parseArgs(process.argv.slice(2));
if (!args.port || !args.uuid) stop("not-started-by-hubdeck", "Deck Link's HubDeck plugin is started by HubDeck (no -port or -pluginUUID given): install it in HubDeck, see Deck Link's README.");

process.on("uncaughtException", (e) => log(`unexpected: ${e?.stack ?? e}`));
process.on("unhandledRejection", (e) => log(`unexpected: ${e?.stack ?? e}`));

const host = new Host(args);

if (!startedByHubDeck(args.info)) {
  // OpenDeck and the Stream Deck software run this format too; this half does nothing useful there
  const line = `Deck Link ${version}: this folder (io.github.catjak.decklink.for-hubdeck.sdPlugin) is the half for HubDeck, but another program started it. Take it out of that program's plugins folder; the half for OpenDeck is "io.github.catjak.decklink.sdPlugin", the one for StreamController "io_github_catjak_decklink" (see Deck Link's README).`;
  status("wrong-app", line);
  log(line);
  host.on("willAppear", (m) => {
    host.setImage(m.context, "");
    host.setTitle(m.context, "For\nHubDeck");
  });
  host.on("close", () => process.exit(0));
  try {
    await host.connect();
    host.logMessage(line);
  } catch (e) {
    log(`${e?.message ?? e}; stopping.`);
    process.exit(1);
  }
} else {
  await asHubDeckPlugin();
}

async function asHubDeckPlugin() {
  const { LinkServer } = await import("./lib/link.mjs");
  const { Controls } = await import("./lib/controls.mjs");
  const { Apps } = await import("./lib/apps.mjs");
  const { APPS, ACTION_NAME } = await import("./lib/words.mjs");
  const { lookAtOpenDeck } = await import("./lib/opendeck-side.mjs");
  const { lookAtStreamController } = await import("./lib/streamcontroller-side.mjs");
  const { RunSwitch } = await import("./lib/run-switch.mjs");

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

  // HubDeck keeps its plugins in `<data folder>/plugins/<folder>`. The link files go next to that
  // folder, not into this one: HubDeck serves a plugin's own files to any program on this computer
  // (engine/sdplugins.rs `start_files`), and the files hold the links' tokens. OpenDeck's plugin
  // reads `deck-link/link.json` (as in 0.3), StreamController's `deck-link/streamcontroller/link.json`.
  const plugins = dirname(here);
  if (basename(plugins) !== "plugins") stop("not-installed", `Deck Link's HubDeck plugin runs from HubDeck's plugins folder; this is ${here}. Install it in HubDeck, see Deck Link's README.`);
  const linkFolder = join(dirname(plugins), "deck-link");
  const scLinkFolder = join(linkFolder, "streamcontroller");

  // Deck Link 0.2's HubDeck plugin (HubDeck's own format), if it is still installed
  let old = null;
  try {
    for (const entry of readdirSync(plugins)) {
      try {
        if (JSON.parse(readFileSync(join(plugins, entry, "manifest.json"), "utf8"))?.id === "io.github.catjak.decklink") old = join(plugins, entry);
      } catch {}
    }
  } catch {}

  let link;
  let scLink;
  try {
    mkdirSync(linkFolder, { recursive: true, mode: 0o700 });
    link = new LinkServer({ folder: linkFolder, log });
    await link.start();
  } catch (e) {
    stop("link", `Deck Link cannot listen for OpenDeck's Deck Link plugin: ${e?.message ?? e}; stopping.`);
  }
  try {
    mkdirSync(scLinkFolder, { recursive: true, mode: 0o700 });
    scLink = new LinkServer({ folder: scLinkFolder, log, side: "streamcontroller", peer: "StreamController" });
    await scLink.start();
  } catch (e) {
    link.forget();
    stop("link", `Deck Link cannot listen for StreamController's Deck Link plugin: ${e?.message ?? e}; stopping.`);
  }
  // the link files and the status file go with this program, however it ends but a kill
  process.on("exit", () => {
    link.forget();
    scLink.forget();
    rmSync(statusFile, { force: true });
  });
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => process.exit(0));

  const settleMs = process.env.DECKLINK_SETTLE_MS ? Number(process.env.DECKLINK_SETTLE_MS) : undefined;
  // HubDeck's data folder is the one its plugins folder is in
  const run = new RunSwitch({ folder: dirname(plugins), log, forMs: process.env.DECKLINK_RUN_SWITCH_MS ? Number(process.env.DECKLINK_RUN_SWITCH_MS) : undefined });
  const apps = new Apps({ host, ids: ["opendeck", "streamcontroller"], run, log });
  const controls = new Controls({ host: apps.hostFor("opendeck"), link, app: APPS.opendeck, look: () => lookAtOpenDeck(), version, old, settleMs, log, debug });
  const scControls = new Controls({ host: apps.hostFor("streamcontroller"), link: scLink, app: APPS.streamcontroller, look: () => lookAtStreamController(), version, old, settleMs, log, debug });
  apps.summarize("opendeck", () => controls.summary());
  apps.summarize("streamcontroller", () => scControls.summary());

  // HubDeck closed the connection (it quit, or started the plugin anew): stop
  host.on("close", async () => {
    toHost = null;
    log("HubDeck closed the connection; stopping.");
    await Promise.all([link.close(), scLink.close()]);
    process.exit(0);
  });

  try {
    await host.connect();
  } catch (e) {
    stop("hubdeck", `${e?.message ?? e}; stopping.`);
  }
  toHost = (line) => host.logMessage(line);
  status();
  log(`Deck Link ${version} started (Node ${process.version}); OpenDeck's Deck Link plugin links on port ${link.port}, StreamController's on port ${scLink.port}.`);
  if (old) log(`Deck Link 0.2's HubDeck plugin is still installed in ${old}: delete that folder and restart HubDeck. Controls set to its "OpenDeck key" or "OpenDeck dial" do nothing with this version: set them to "${ACTION_NAME}".`);
  controls.start();
  scControls.start();
  // said once in HubDeck's log while the switch is off (and once more when it is on again)
  run.now();
}
