// What can be seen of OpenDeck's side from here while the two plugins are not linked: whether Deck
// Link's OpenDeck plugin is installed in OpenDeck, which version, and whether it runs. Only reads
// files; nothing here talks to OpenDeck.
//
// OpenDeck keeps its plugins in `<config folder>/plugins/<folder>` (OpenDeck 2.14.3:
// src-tauri/src/shared.rs `config_dir`, the Tauri config folder for the identifier `opendeck`), and
// Deck Link's OpenDeck plugin writes `status.json` into its own folder while it runs: its version,
// its process id, where it looked for this plugin and whether it found it (lib/deck.mjs there).

import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** The folder of Deck Link's OpenDeck plugin in OpenDeck's plugins folder. */
export const OPENDECK_HALF = "io.github.catjak.decklink.sdPlugin";
/** The first version of it that links with this plugin. */
export const NEEDS = "0.4.0";
/** The environment variable that names OpenDeck's config folder (for tests and unusual setups). */
export const CONFIG_ENV = "DECKLINK_OPENDECK_FOLDER";

/** Where OpenDeck's config folder may be, most likely first. */
export function configFolders({ env = process.env, platform = process.platform, home = homedir() } = {}) {
  if (env[CONFIG_ENV]) return [env[CONFIG_ENV]];
  const folders = [];
  if (platform === "win32") {
    if (env.APPDATA) folders.push(join(env.APPDATA, "opendeck"));
  } else if (platform === "darwin") {
    folders.push(join(home, "Library", "Application Support", "opendeck"));
  } else {
    if (env.XDG_CONFIG_HOME) folders.push(join(env.XDG_CONFIG_HOME, "opendeck"));
    folders.push(join(home, ".config", "opendeck"));
    folders.push(join(home, ".var", "app", "me.amankhanna.opendeck", "config", "opendeck"));
  }
  return [...new Set(folders)];
}

/** Whether version `have` ("0.3.1") is `need` ("0.3.0") or later. */
export function atLeast(have, need) {
  const a = String(have ?? "").split(".").map((n) => Number.parseInt(n, 10));
  const b = String(need).split(".").map((n) => Number.parseInt(n, 10));
  for (let i = 0; i < b.length; i++) {
    const x = Number.isFinite(a[i]) ? a[i] : -1;
    if (x !== b[i]) return x > b[i];
  }
  return true;
}

async function json(path) {
  try {
    return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // no right to signal it: it is there
    return e?.code === "EPERM";
  }
}

/** On Linux: whether a program named `opendeck` runs (null where that cannot be told). */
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
      if ((await readFile(join(proc, entry, "comm"), "utf8")).trim() === "opendeck") return true;
    } catch {}
  }
  return false;
}

/**
 * Look at OpenDeck's side. Returns
 * `{looked, config, opendeck, half: "missing" | "old" | "ok", halfVersion, halfFolder,
 *   running: "plugin" | "app" | "no" | "unknown", waiting}`:
 * `looked` the plugins folders looked in, `config` OpenDeck's config folder (null: none found),
 * `opendeck` its version, `running` whether Deck Link's OpenDeck plugin runs ("plugin"), only
 * OpenDeck itself ("app"), neither ("no"), `waiting` what the running plugin says about finding
 * this one (`{looked, plugin, old}`).
 */
export async function lookAtOpenDeck({ folders = configFolders(), proc = process.platform === "linux" ? (process.env.DECKLINK_PROC ?? "/proc") : null } = {}) {
  const looked = folders.map((f) => join(f, "plugins"));
  const withHalf = folders.find((f) => existsSync(join(f, "plugins", OPENDECK_HALF, "manifest.json")));
  const config = withHalf ?? folders.find((f) => existsSync(join(f, "plugins"))) ?? null;
  const out = { looked, config, opendeck: "", half: "missing", halfVersion: "", halfFolder: null, running: "unknown", waiting: null };
  if (config) out.opendeck = String((await json(join(config, "settings.json")))?.version ?? "");
  if (withHalf) {
    out.halfFolder = join(withHalf, "plugins", OPENDECK_HALF);
    out.halfVersion = String((await json(join(out.halfFolder, "manifest.json")))?.Version ?? "");
    out.half = atLeast(out.halfVersion, NEEDS) ? "ok" : "old";
    const status = await json(join(out.halfFolder, "status.json"));
    if (status && alive(Number(status.pid))) {
      out.running = "plugin";
      out.waiting = status.hubdeck && typeof status.hubdeck === "object" ? status.hubdeck : null;
      return out;
    }
  }
  const app = await appRuns(proc);
  out.running = app === null ? "unknown" : app ? "app" : "no";
  return out;
}
