// What can be seen of StreamController's side from here while the two plugins are not linked:
// whether Deck Link's StreamController plugin is installed in StreamController, which version, and
// whether it runs. Only reads files; nothing here talks to StreamController.
//
// StreamController keeps its plugins in `<data folder>/plugins/<folder>` (StreamController
// 1.5.0-beta.16: globals.py, `DATA_PATH` is `~/.var/app/com.core447.StreamController/data` whether
// it runs as a Flatpak or from source, unless `data-path` in
// `~/.var/app/com.core447.StreamController/static/settings.json` or `--data` says otherwise).
// Deck Link's StreamController plugin writes `status.json` into its own folder every few seconds
// while it runs (io_github_catjak_decklink/decklink/deck_side.py): its version, whether it found
// this plugin, and the time. The time tells whether it runs: a Flatpak runs its programs with
// process ids of their own, so the plugin's pid means nothing here.

import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { atLeast } from "./opendeck-side.mjs";

/** The folder of Deck Link's StreamController plugin in StreamController's plugins folder (also its id there). */
export const STREAMCONTROLLER_HALF = "io_github_catjak_decklink";
/** The first version of it that links with this plugin. */
export const SC_NEEDS = "0.4.0";
/** The environment variable that names StreamController's data folder (for tests and unusual setups). */
export const SC_FOLDER_ENV = "DECKLINK_STREAMCONTROLLER_FOLDER";
/** StreamController's Flatpak. */
export const SC_FLATPAK = "com.core447.StreamController";
/** The plugin says it runs at least this often (deck_side.py `STATUS_EVERY_S`, 5 s), with room for a busy moment. */
export const FRESH_MS = 20_000;

async function json(path) {
  try {
    return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

/** Where StreamController's data folder may be, most likely first. */
export async function dataFolders({ env = process.env, home = homedir() } = {}) {
  if (env[SC_FOLDER_ENV]) return [env[SC_FOLDER_ENV]];
  const app = join(home, ".var", "app", SC_FLATPAK);
  const folders = [];
  const moved = (await json(join(app, "static", "settings.json")))?.["data-path"];
  if (typeof moved === "string" && moved) folders.push(moved);
  folders.push(join(app, "data"));
  return [...new Set(folders)];
}

/**
 * On Linux: whether StreamController runs (null where that cannot be told). It names its process
 * "StreamController" (its main.py, `setproctitle`); Linux keeps 15 characters of a name in `comm`.
 */
async function appRuns(proc) {
  if (!proc) return null;
  let entries;
  try {
    entries = await readdir(proc);
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const comm = (await readFile(join(proc, entry, "comm"), "utf8")).trim();
      if (comm === "StreamControlle" || comm === "StreamController") return true;
    } catch {}
  }
  return false;
}

/**
 * Look at StreamController's side. Returns
 * `{looked, data, half: "missing" | "old" | "ok", halfVersion, halfFolder,
 *   running: "plugin" | "app" | "no" | "unknown", waiting, app, daemonOnly}`:
 * `looked` the plugins folders looked in, `data` StreamController's data folder (null: none found),
 * `running` whether Deck Link's StreamController plugin runs ("plugin"), only StreamController
 * itself ("app"), neither ("no"); `waiting` what the running plugin says about finding this one
 * (`{looked, plugin, version, old}`), `app` StreamController's version as the plugin last said it,
 * `daemonOnly` whether StreamController runs without its window (as it does when it starts at login),
 * `flatpak` what the plugin saw of StreamController's Flatpak (`{network}`; null: not a Flatpak).
 */
export async function lookAtStreamController({ folders = null, proc = process.platform === "linux" ? (process.env.DECKLINK_PROC ?? "/proc") : null, now = Date.now() } = {}) {
  folders ??= await dataFolders();
  const looked = folders.map((f) => join(f, "plugins"));
  const withHalf = folders.find((f) => existsSync(join(f, "plugins", STREAMCONTROLLER_HALF, "manifest.json")));
  const data = withHalf ?? folders.find((f) => existsSync(join(f, "plugins"))) ?? null;
  const out = { looked, data, half: "missing", halfVersion: "", halfFolder: null, running: "unknown", waiting: null, app: "", daemonOnly: false, flatpak: null };
  if (withHalf) {
    out.halfFolder = join(withHalf, "plugins", STREAMCONTROLLER_HALF);
    out.halfVersion = String((await json(join(out.halfFolder, "manifest.json")))?.version ?? "");
    out.half = atLeast(out.halfVersion, SC_NEEDS) ? "ok" : "old";
    const status = await json(join(out.halfFolder, "status.json"));
    if (status) {
      out.app = String(status.app ?? "");
      out.daemonOnly = status.daemonOnly === true;
      out.flatpak = status.flatpak && typeof status.flatpak === "object" ? status.flatpak : null;
    }
    if (status && Number.isFinite(Number(status.at)) && Math.abs(now - Number(status.at)) < FRESH_MS) {
      out.running = "plugin";
      out.waiting = status.hubdeck && typeof status.hubdeck === "object" ? status.hubdeck : null;
      return out;
    }
  }
  const app = await appRuns(proc);
  out.running = app === null ? "unknown" : app ? "app" : "no";
  return out;
}
