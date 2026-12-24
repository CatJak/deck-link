// What can be seen of OpenDeck's side from here while the two plugins are not linked: whether Deck
// Link's OpenDeck plugin is installed in OpenDeck, which version, and whether it runs. Only reads
// files; nothing here talks to OpenDeck.
//
// OpenDeck keeps its plugins in `<config folder>/plugins/<folder>` (OpenDeck 2.14.3:
// src-tauri/src/shared.rs `config_dir`, the Tauri config folder for the identifier `opendeck`), and
// Deck Link's OpenDeck plugin writes `status.json` into its own folder while it runs: its version,
// its process id, where it looked for this plugin and whether it found it (lib/deck.mjs there).
// An OpenDeck from a package and one from Flathub keep these in folders of their own and may both be
// there, so every folder is looked at.

import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir, uptime } from "node:os";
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

/**
 * Whether the plugin that wrote a `status.json` still runs. The process id in it is not enough: the
 * file stays when the plugin is killed or the computer goes off, and another program may have the
 * number by now. On Linux the process says what it was started with, and OpenDeck gives its plugins
 * their folder's name (OpenDeck: src-tauri/src/plugins/mod.rs, `-pluginUUID`; a Flatpak's too, which
 * it starts outside its sandbox). Where that cannot be read, a file from before the computer
 * started (give or take a minute) is taken for an old one.
 */
async function wroteAndRuns(file, pid, proc) {
  if (!alive(pid)) return false;
  if (proc) {
    try {
      return (await readFile(join(proc, String(pid), "cmdline"), "utf8")).split("\0").includes(OPENDECK_HALF);
    } catch {}
  }
  try {
    return (await stat(file)).mtimeMs > Date.now() - uptime() * 1000 - 60_000;
  } catch {
    return false;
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
 * `looked` the plugins folders looked in, `config` OpenDeck's config folder (null: none found; of
 * several, the one whose Deck Link plugin runs, else the first with one new enough to link),
 * `opendeck` its version, `running` whether Deck Link's OpenDeck plugin runs ("plugin"), only
 * OpenDeck itself ("app"), neither ("no"), `waiting` what the running plugin says about finding
 * this one (`{looked, plugin}`).
 */
export async function lookAtOpenDeck({ folders = configFolders(), proc = process.platform === "linux" ? (process.env.DECKLINK_PROC ?? "/proc") : null } = {}) {
  const looked = folders.map((f) => join(f, "plugins"));
  const halves = [];
  for (const folder of folders) {
    const half = join(folder, "plugins", OPENDECK_HALF);
    if (!existsSync(join(half, "manifest.json"))) continue;
    const version = String((await json(join(half, "manifest.json")))?.Version ?? "");
    const status = await json(join(half, "status.json"));
    halves.push({ folder, half, version, status, runs: Boolean(status) && (await wroteAndRuns(join(half, "status.json"), Number(status.pid), proc)) });
  }
  const found = halves.find((h) => h.runs) ?? halves.find((h) => atLeast(h.version, NEEDS)) ?? halves[0] ?? null;
  const config = found?.folder ?? folders.find((f) => existsSync(join(f, "plugins"))) ?? null;
  const out = { looked, config, opendeck: "", half: "missing", halfVersion: "", halfFolder: null, running: "unknown", waiting: null };
  if (config) out.opendeck = String((await json(join(config, "settings.json")))?.version ?? "");
  if (found) {
    out.halfFolder = found.half;
    out.halfVersion = found.version;
    out.half = atLeast(found.version, NEEDS) ? "ok" : "old";
    if (found.runs) {
      out.running = "plugin";
      out.waiting = found.status.hubdeck && typeof found.status.hubdeck === "object" ? found.status.hubdeck : null;
      return out;
    }
  }
  const app = await appRuns(proc);
  out.running = app === null ? "unknown" : app ? "app" : "no";
  return out;
}
