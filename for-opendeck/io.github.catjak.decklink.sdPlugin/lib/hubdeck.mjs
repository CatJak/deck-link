// The HubDeck side of Deck Link: where HubDeck keeps its local API's port and token, and the HTTP
// calls the plugin makes (catalog, profiles, preview, run). Nothing here knows about OpenDeck, so
// other decks' adapters can use it as it is.
//
// HubDeck writes `api-token` and `api-http-port` into its data folder when it starts
// (HubDeck: app/src-tauri/src/engine/plugins.rs, `start`). The folder is Tauri's app data folder
// for the identifier `dev.hubdeck.app` (app/src-tauri/tauri.conf.json); HubDeck's own helpers find
// it the same way as `defaultFolders` below (app/src-tauri/src/engine/agents.rs, `data_dir`).

import { readFile, access } from "node:fs/promises";
import { endianness, homedir } from "node:os";
import { join } from "node:path";

export const HUBDECK_ID = "dev.hubdeck.app";

/** The environment variable that names HubDeck's data folder (for tests and unusual setups). */
export const FOLDER_ENV = "DECKLINK_HUBDECK_FOLDER";

/**
 * Where HubDeck's data folder may be, most likely first. On Linux both `$XDG_DATA_HOME` and
 * `~/.local/share` are tried: a program started from a Flatpak may see the sandbox's
 * `XDG_DATA_HOME` while HubDeck runs outside it.
 */
export function defaultFolders({ env = process.env, platform = process.platform, home = homedir() } = {}) {
  if (platform === "win32") return env.APPDATA ? [join(env.APPDATA, HUBDECK_ID)] : [];
  if (platform === "darwin") return [join(home, "Library", "Application Support", HUBDECK_ID)];
  const folders = [];
  if (env.XDG_DATA_HOME) folders.push(join(env.XDG_DATA_HOME, HUBDECK_ID));
  folders.push(join(home, ".local", "share", HUBDECK_ID));
  return [...new Set(folders)];
}

// Who hears a connection to 127.0.0.1: a program that listens there, or on every address; as Linux's
// lists of sockets write them (each four bytes as one number of this computer, in hex).
const LITTLE = endianness() === "LE";
const LOCAL = LITTLE ? "0100007F" : "7F000001";
const HEARS = {
  tcp: `(?:${LOCAL}|0{8})`,
  tcp6: `(?:0{16}${LITTLE ? "FFFF0000" : "0000FFFF"}${LOCAL}|0{32})`,
};

/**
 * Whether what listens on this port of 127.0.0.1 belongs to another user of this computer, from
 * Linux's lists of sockets (Documentation/networking/proc_net_tcp.rst: the local address, the state,
 * 0A for listening, and the socket's user). False when they do not say: another system, no such
 * list, nothing that listens there. The StreamController plugin has the same in Python
 * (decklink/hubdeck.py, `another_user_listens`).
 */
export async function anotherUserListens(port, folder = "/proc/net", uid = process.getuid?.()) {
  const end = port.toString(16).toUpperCase().padStart(4, "0");
  let others = false;
  for (const [name, hears] of Object.entries(HEARS)) {
    const list = await readFile(join(folder, name), "latin1").catch(() => "");
    for (const [, user] of list.matchAll(new RegExp(`^ *\\d+: ${hears}:${end} \\S+ 0A \\S+ \\S+ \\S+ +(\\d+)`, "gm"))) {
      if (Number(user) === uid) return false;
      others = true;
    }
  }
  return others;
}

/**
 * Something that went wrong talking to HubDeck. `kind` says what, for the settings page and the
 * key: `no-folder` (no data folder with a token), `not-running` (nothing answers on the port),
 * `timeout`, `token` (HubDeck refused the token), `no-run` (a HubDeck without `run`), `run-off`
 * (`run` is switched off in HubDeck's settings), `refused` (HubDeck answered 400 or 404: it cannot
 * run that), `http` (another answer), `bad-answer` (not HubDeck's JSON). `message` is for people
 * and never holds the token. `about`: what the log says once and not again until something else is
 * wrong (the kind, if not given).
 */
export class HubDeckError extends Error {
  constructor(kind, message, { status, answer, about = kind } = {}) {
    super(message);
    this.kind = kind;
    this.about = about;
    this.status = status;
    this.answer = answer;
  }
}

/** The switch for `run` in HubDeck's window, as HubDeck names it (HubDeck: app/src/i18n.ts, `plugins.run`), and where it is. */
export const RUN_SWITCH = "Let other programs run your controls and actions";
export const RUN_SWITCH_PLACE = "Settings > Plugins, under Advanced";
export const RUN_OFF = `HubDeck's switch "${RUN_SWITCH}" is off. Switch it on in HubDeck's ${RUN_SWITCH_PLACE}; nothing has to be restarted.`;
export const NO_RUN = "This HubDeck has no `run` (it took the request and did nothing): it needs a build with `run`.";

/** Kinds that mean HubDeck could not be reached at all (as opposed to an answer it gave). */
export const UNREACHABLE = new Set(["no-folder", "not-running", "timeout", "token"]);

const exists = (path) => access(path).then(() => true, () => false);

/**
 * A client of one HubDeck's local HTTP API on 127.0.0.1.
 *
 * - `folder`: HubDeck's data folder, or empty to look for it (`DECKLINK_HUBDECK_FOLDER`, then
 *   `defaultFolders`).
 * - `log(line)`: told when HubDeck stops or starts answering, once per change, never per request.
 * - `sockets`: where Linux lists the TCP sockets.
 */
export class HubDeck {
  #folder;
  #env;
  #log;
  #platform;
  #home;
  #sockets;
  /** { folder, port, token } as last read, or null */
  #conn = null;
  /** the last failure (its `about`), or "ok"; a change is logged once */
  #health = null;
  /** Called when HubDeck answers again after it could not be reached. */
  onBack = null;

  constructor({ folder = "", env = process.env, log = () => {}, platform = process.platform, home = homedir(), sockets = "/proc/net" } = {}) {
    this.#folder = folder;
    this.#env = env;
    this.#log = log;
    this.#platform = platform;
    this.#home = home;
    this.#sockets = sockets;
  }

  /** Use another data folder from now on (empty: look for it); whether it is another one. */
  setFolder(folder) {
    if ((folder || "") === (this.#folder || "")) return false;
    this.#folder = folder || "";
    this.#conn = null;
    this.#health = null;
    return true;
  }

  /** The folders looked at, in order. */
  candidates() {
    if (this.#folder) return [this.#folder];
    if (this.#env[FOLDER_ENV]) return [this.#env[FOLDER_ENV]];
    return defaultFolders({ env: this.#env, platform: this.#platform, home: this.#home });
  }

  /** The data folder in use: the first candidate that has HubDeck's token (null: none has). */
  async folder() {
    for (const folder of this.candidates()) if (await exists(join(folder, "api-token"))) return folder;
    return null;
  }

  /** Read the token and the HTTP port from the data folder. */
  async #read() {
    const folder = await this.folder();
    if (!folder) {
      throw new HubDeckError("no-folder", `HubDeck's data folder was not found (looked in ${this.candidates().join(", ")}). Start HubDeck once, or set its folder in Deck Link's settings.`);
    }
    const token = (await readFile(join(folder, "api-token"), "utf8").catch(() => "")).trim();
    const portText = (await readFile(join(folder, "api-http-port"), "utf8").catch(() => "")).trim();
    const port = Number(portText);
    if (!token) throw new HubDeckError("no-folder", `HubDeck's token file in ${folder} is empty or unreadable.`);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new HubDeckError("not-running", `HubDeck's port file in ${folder} is missing or wrong: is HubDeck running?`);
    }
    return { folder, port, token };
  }

  #healthy(conn) {
    const back = this.#health !== null && this.#health !== "ok";
    if (this.#health !== "ok") {
      if (back) this.#log(`HubDeck answers again (port ${conn.port}).`);
      else this.#log(`HubDeck found in ${conn.folder} (port ${conn.port}).`);
    }
    this.#health = "ok";
    if (back) {
      try {
        this.onBack?.();
      } catch (e) {
        this.#log(`after HubDeck came back: ${e?.stack ?? e}`);
      }
    }
  }

  #unhealthy(error) {
    if (this.#health !== error.about) this.#log(error.message);
    this.#health = error.about;
  }

  async #send(conn, method, path, body, timeout) {
    // The port is HubDeck's only while it runs. When it has quit, any program of any user may listen
    // there, and the token would go to it with the request. This user's own programs can read the
    // token's file anyway.
    if (await anotherUserListens(conn.port, this.#sockets)) {
      throw new HubDeckError("not-running", `HubDeck is not running. Port ${conn.port}, where it was, belongs to another user of this computer: nothing is sent to it.`, { about: "another-user" });
    }
    let response;
    try {
      response = await fetch(`http://127.0.0.1:${conn.port}${path}`, {
        method,
        headers: { authorization: `Bearer ${conn.token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
        redirect: "error",
      });
    } catch (e) {
      if (e?.name === "TimeoutError" || e?.name === "AbortError") {
        throw new HubDeckError("timeout", `HubDeck did not answer within ${timeout / 1000} s (port ${conn.port}).`);
      }
      throw new HubDeckError("not-running", `HubDeck is not running (nothing answers on port ${conn.port}).`);
    }
    const text = await response.text().catch(() => "");
    let answer;
    try {
      answer = text ? JSON.parse(text) : {};
    } catch {
      throw new HubDeckError("bad-answer", `Port ${conn.port} does not answer as HubDeck does (status ${response.status}, not JSON). Is another program on HubDeck's old port?`, { status: response.status });
    }
    if (response.status === 401) {
      throw new HubDeckError("token", `HubDeck refused the token in ${conn.folder} (401). Is that folder this HubDeck's?`, { status: 401, answer });
    }
    return { status: response.status, answer };
  }

  /**
   * One request; `{status, answer}` for any answer HubDeck gives except 401. HubDeck gets a new
   * port at each start, and a new token when its data is new: when nothing answers, or the token
   * is refused, the files are read again and, if they changed, the request is sent once more.
   * A request that timed out is not sent again (it may have been carried out).
   */
  async request(method, path, body, { timeout = 4000 } = {}) {
    let conn = this.#conn;
    try {
      if (!conn) conn = this.#conn = await this.#read();
      const result = await this.#send(conn, method, path, body, timeout);
      this.#healthy(conn);
      return result;
    } catch (first) {
      if (!(first instanceof HubDeckError) || !["not-running", "token", "bad-answer", "no-folder"].includes(first.kind)) {
        if (first instanceof HubDeckError) this.#unhealthy(first);
        throw first;
      }
      let fresh;
      try {
        fresh = await this.#read();
      } catch (e) {
        this.#conn = null;
        this.#unhealthy(e);
        throw e;
      }
      if (conn && fresh.port === conn.port && fresh.token === conn.token && fresh.folder === conn.folder) {
        this.#unhealthy(first);
        throw first;
      }
      this.#conn = fresh;
      try {
        const result = await this.#send(fresh, method, path, body, timeout);
        this.#healthy(fresh);
        return result;
      } catch (second) {
        if (second instanceof HubDeckError) this.#unhealthy(second);
        throw second;
      }
    }
  }

  /** GET that must answer 200. */
  async #get(path) {
    const { status, answer } = await this.request("GET", path);
    if (status !== 200) throw new HubDeckError("http", `HubDeck answered ${status} to GET ${path}: ${answer?.error ?? "no reason given"}`, { status, answer });
    return answer;
  }

  /** `GET /api/catalog`: `{actions: [{id, name, group, description, inputs, params, icon}], ...}`. */
  catalog() {
    return this.#get("/api/catalog");
  }

  /** `GET /api/profiles`: `{profiles: [{id, name, hubs, draft, ...}], active, home, shown}`. */
  profiles() {
    return this.#get("/api/profiles");
  }

  /** `GET /api/profiles/<id>`: the whole profile, `{id, name, pages?, controls: {<control>: binding}}`. */
  profile(id) {
    return this.#get(`/api/profiles/${encodeURIComponent(id)}`);
  }

  /** `GET /api/state`: profiles, the active one, its page, what each hub shows. */
  state() {
    return this.#get("/api/state");
  }

  /**
   * `POST /api/preview`: HubDeck's picture of a binding (`{profile, control}`) or of a look
   * (`{look}`), as `{screen, svg, png}` with `png` in base64.
   */
  async preview(body) {
    const { status, answer } = await this.request("POST", "/api/preview", body, { timeout: 8000 });
    if (status === 200 && typeof answer.png === "string") return answer;
    throw new HubDeckError(status === 400 || status === 404 ? "refused" : "http", answer?.error ?? `HubDeck answered ${status} to preview`, { status, answer });
  }

  /** `GET /api/apps`: `{installed: [{name, target, exe, source}], recent: [{exe, title, running}]}`. */
  apps() {
    return this.#get("/api/apps");
  }

  /** `GET /api/games`: `[{name, target, exe, source}]`. */
  games() {
    return this.#get("/api/games");
  }

  /** `GET /api/spotify/playlists`: `{connected, playlists: [{name, playlist}]}`; HubDeck may ask Spotify first, so it gets longer. */
  async playlists() {
    const { status, answer } = await this.request("GET", "/api/spotify/playlists", undefined, { timeout: 8000 });
    if (status !== 200) throw new HubDeckError("http", `HubDeck answered ${status} to GET /api/spotify/playlists`, { status, answer });
    return answer;
  }

  /**
   * `POST /api/images`: gives HubDeck a picture to keep (`{base64}`: a PNG, JPEG, GIF or WebP
   * file; `{svg}`: an SVG's text) and returns the name HubDeck gave it.
   */
  async addImage(body) {
    const { status, answer } = await this.request("POST", "/api/images", body, { timeout: 15000 });
    if (status === 200 && typeof answer?.name === "string" && answer.name) return answer.name;
    throw new HubDeckError(status === 400 ? "refused" : "http", answer?.error ?? `HubDeck answered ${status} to a picture`, { status, answer });
  }

  /**
   * `POST /api/run`. HubDeck answers 200 once it has taken the run, 400 or 404 when it cannot run
   * it (its reason in `error`), 403 while `run` is switched off in its settings. A HubDeck without
   * `run` takes any `POST /api/<event>` with 202 (a generic route that does nothing with it), so
   * 202 means "this HubDeck has no run".
   */
  async run(body) {
    const { status, answer } = await this.request("POST", "/api/run", body, { timeout: 4000 });
    if (status === 200) return answer;
    if (status === 202) throw new HubDeckError("no-run", NO_RUN, { status, answer });
    if (status === 403) throw new HubDeckError("run-off", RUN_OFF, { status, answer });
    throw new HubDeckError(status === 400 || status === 404 ? "refused" : "http", answer?.error ?? `HubDeck answered ${status}`, { status, answer });
  }

  /**
   * How `run` stands in this HubDeck, without running anything: an empty run is refused with 400
   * by one that has it switched on ("on"), with 403 by one that has it switched off ("off"), and
   * taken with 202 by one that has no `run` at all ("none") (HubDeck: engine/run.rs, `check`).
   */
  async runState() {
    const { status } = await this.request("POST", "/api/run", {}, { timeout: 4000 });
    return status === 202 ? "none" : status === 403 ? "off" : "on";
  }

  /** Whether this HubDeck has `run`, switched on or not. */
  async hasRun() {
    return (await this.runState()) !== "none";
  }
}
