// The link between Deck Link's halves: the OpenDeck plugin (started by OpenDeck) or the
// StreamController plugin (started by StreamController), and the HubDeck plugin (started by
// HubDeck). They are started by different apps, in any order, and either may stop and start again
// on its own. This file is the same in both Node plugin folders (test/unit.mjs checks that), so each
// folder works on its own when copied; the StreamController plugin has the same in Python
// (io_github_catjak_decklink/decklink/link.py).
//
// - The connection: TCP on 127.0.0.1, one JSON object per line (node:net, no packages). Both apps
//   already talk to their own plugins on 127.0.0.1. A Unix socket would need another path on
//   Windows (a named pipe), and its path inside HubDeck's data folder can pass the 104 bytes macOS
//   allows.
// - Where to find it: the HubDeck plugin listens on a port the system picks and writes the port and
//   a new random token to `link.json` in the folder `deck-link` of HubDeck's data folder, readable
//   by this user only (not in its own folder: HubDeck serves the files of a plugin's folder to any
//   program on this computer). The OpenDeck plugin finds HubDeck's data folder as it does for
//   HubDeck's own token, reads the file and connects; it reads the file again until it is
//   connected, and after the connection ends. HubDeck starts its plugin again after a crash, on a
//   new port with a new token.
// - The token never crosses the connection: the listener sends a random nonce, the other side
//   answers HMAC-SHA256(token, "opendeck:" + nonce) and a nonce of its own, and the listener
//   answers HMAC-SHA256(token, "hubdeck:" + that nonce). Each side so knows that the other read the
//   same file, and a program that took an old port learns nothing from it. The StreamController
//   plugin answers with "streamcontroller:" in place of "opendeck:", to a listener and link file of
//   its own (`deck-link/streamcontroller`), so neither plugin can take the other's place.

import { EventEmitter } from "node:events";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { createServer, connect } from "node:net";
import { join } from "node:path";

export const LINK_FILE = "link.json";
export const LINK_VERSION = 1;

/** Longest line taken (a picture is a data URI; HubDeck takes up to 4 MB). */
const MAX_LINE = 8_000_000;
const HANDSHAKE_MS = 3000;

/** The answer that proves knowing the token, for one side and the other side's nonce. */
export function proof(token, side, nonce) {
  return createHmac("sha256", String(token)).update(`${side}:${nonce}`).digest("hex");
}

function sameText(a, b) {
  const x = Buffer.from(String(a ?? ""));
  const y = Buffer.from(String(b ?? ""));
  return x.length === y.length && timingSafeEqual(x, y);
}

const nonce = () => randomBytes(16).toString("hex");

/** Read lines of JSON from a socket; `take(object)` for each, `bad(why)` for what is not one. */
function readLines(socket, take, bad) {
  let buffer = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk) => {
    buffer += chunk;
    if (buffer.length > MAX_LINE && !buffer.includes("\n")) {
      bad("a line too long");
      socket.destroy();
      return;
    }
    let end;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      if (!line.trim()) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        bad("not JSON");
        continue;
      }
      if (message && typeof message === "object" && typeof message.type === "string") take(message);
      else bad("not a message");
    }
  });
}

function write(socket, message) {
  if (socket && !socket.destroyed && socket.writable) socket.write(JSON.stringify(message) + "\n");
}

/**
 * The HubDeck plugin's side: listens, writes `link.json`, and takes one plugin of the other app at
 * a time (a newer one that proves itself takes the place of the older one). Emits `up` and `down`
 * as the other side comes and goes, and `message` for each message from it. `side`: the word the
 * other side's proof starts with; `peer`: the other app's name, for the log.
 */
export class LinkServer extends EventEmitter {
  #folder;
  #log;
  #token;
  #side;
  #peerName;
  #server = null;
  #peer = null;
  #pending = new Set();
  /** a refusal was logged since the last link (one line, not one per try) */
  #saidRefused = false;
  port = 0;

  constructor({ folder, log = () => {}, token = randomBytes(32).toString("hex"), side = "opendeck", peer = "OpenDeck" }) {
    super();
    this.#folder = folder;
    this.#log = log;
    this.#token = token;
    this.#side = side;
    this.#peerName = peer;
  }

  get file() {
    return join(this.#folder, LINK_FILE);
  }

  get connected() {
    return Boolean(this.#peer);
  }

  async start() {
    this.#server = createServer((socket) => this.#accept(socket));
    await new Promise((resolve, reject) => {
      this.#server.once("error", reject);
      this.#server.listen(0, "127.0.0.1", () => {
        this.#server.off("error", reject);
        resolve();
      });
    });
    this.port = this.#server.address().port;
    // written whole or not at all, readable by this user only (the mode does nothing on Windows,
    // where the folder is in the user's own profile)
    const temporary = `${this.file}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify({ version: LINK_VERSION, port: this.port, token: this.#token, pid: process.pid }) + "\n", { mode: 0o600 });
    await rename(temporary, this.file);
    return this;
  }

  #accept(socket) {
    socket.setNoDelay(true);
    this.#pending.add(socket);
    const mine = nonce();
    let theirs = null;
    let proven = false;
    const timer = setTimeout(() => {
      if (!proven) socket.destroy();
    }, HANDSHAKE_MS);
    socket.on("error", () => {});
    socket.on("close", () => {
      clearTimeout(timer);
      this.#pending.delete(socket);
      if (this.#peer === socket) {
        this.#peer = null;
        this.emit("down");
      }
    });
    readLines(
      socket,
      (m) => {
        if (proven) return this.emit("message", m);
        if (m.type !== "hello" || typeof m.nonce !== "string" || !sameText(m.proof, proof(this.#token, this.#side, mine))) {
          if (!this.#saidRefused) this.#log(`refused a link to ${this.#peerName}: it did not prove it read this plugin's link file (an old link file, or another program).`);
          this.#saidRefused = true;
          write(socket, { type: "refused", reason: "proof" });
          socket.end();
          return;
        }
        proven = true;
        this.#saidRefused = false;
        theirs = m.nonce;
        clearTimeout(timer);
        this.#pending.delete(socket);
        write(socket, { type: "welcome", version: LINK_VERSION, proof: proof(this.#token, "hubdeck", theirs) });
        const older = this.#peer;
        this.#peer = socket;
        if (older) {
          older.removeAllListeners("close");
          older.destroy();
        }
        this.emit("up", { version: m.version, older: Boolean(older) });
      },
      (why) => this.#log(`link: ${why} from ${this.#peerName}'s side; dropped.`),
    );
    write(socket, { type: "hello", version: LINK_VERSION, nonce: mine });
  }

  send(message) {
    write(this.#peer, message);
  }

  /** Stop listening and take `link.json` away if it is still this program's. */
  async close() {
    for (const s of this.#pending) s.destroy();
    if (this.#peer) {
      this.#peer.removeAllListeners("close");
      this.#peer.destroy();
      this.#peer = null;
    }
    await new Promise((r) => (this.#server ? this.#server.close(() => r()) : r()));
    this.forget();
  }

  /** Take `link.json` away if it is still this program's (also from `process.on("exit")`). */
  forget() {
    try {
      const now = JSON.parse(readFileSync(this.file, "utf8"));
      if (now.pid === process.pid && now.port === this.port) rmSync(this.file, { force: true });
    } catch {}
  }
}

/**
 * The OpenDeck plugin's side: finds `link.json` (`find()` gives its path, or null), connects,
 * proves itself and checks the other side's proof; when that fails or the connection ends, it
 * tries again every `retryMs`. Emits `up`, `down` and `message` as the server does. `log` is told
 * of changes only, never of each try. `side`: the word its proof starts with.
 */
export class LinkClient extends EventEmitter {
  #find;
  #log;
  #retryMs;
  #side;
  #socket = null;
  #up = false;
  #timer = null;
  #stopped = false;
  #trying = false;
  /** the last thing logged about why there is no link, so it is logged once */
  #said = null;

  constructor({ find, log = () => {}, retryMs = 3000, side = "opendeck" }) {
    super();
    this.#find = find;
    this.#log = log;
    this.#retryMs = retryMs;
    this.#side = side;
  }

  get connected() {
    return this.#up;
  }

  start() {
    this.#stopped = false;
    this.#attempt();
  }

  /** Try now instead of at the next turn (e.g. HubDeck's folder setting changed). */
  soon() {
    if (this.#up || this.#trying || this.#stopped) return;
    clearTimeout(this.#timer);
    this.#attempt();
  }

  #say(key, line) {
    if (this.#said === key) return;
    this.#said = key;
    if (line) this.#log(line);
  }

  #later() {
    clearTimeout(this.#timer);
    if (this.#stopped) return;
    this.#timer = setTimeout(() => this.#attempt(), this.#retryMs);
    this.#timer.unref?.();
  }

  async #attempt() {
    if (this.#stopped || this.#up || this.#trying) return;
    this.#trying = true;
    try {
      const file = await this.#find();
      if (!file) {
        this.#say("no-plugin", null);
        return this.#later();
      }
      let found;
      try {
        found = JSON.parse(await readFile(file, "utf8"));
      } catch {
        this.#say(`no-file:${file}`, `HubDeck's Deck Link plugin is installed but not running (no ${file}): is HubDeck running?`);
        return this.#later();
      }
      const port = Number(found?.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof found?.token !== "string" || !found.token) {
        this.#say(`bad-file:${file}`, `${file} has no port or no token; waiting for HubDeck to start its Deck Link plugin again.`);
        return this.#later();
      }
      await this.#connect(port, found.token, file);
    } catch (e) {
      this.#say(`error:${e?.message}`, `link: ${e?.message ?? e}`);
      this.#later();
    } finally {
      this.#trying = false;
    }
  }

  #connect(port, token, file) {
    return new Promise((resolve) => {
      const socket = connect({ host: "127.0.0.1", port });
      socket.setNoDelay(true);
      const mine = nonce();
      let proven = false;
      let ended = false;
      const fail = (key, line) => {
        if (ended) return;
        this.#say(key, line);
        socket.destroy();
      };
      const timer = setTimeout(() => fail(`quiet:${port}`, `the program on port ${port} did not answer as HubDeck's Deck Link plugin does; not linked.`), HANDSHAKE_MS);
      socket.on("error", (e) => {
        if (!proven) this.#say(`down:${port}`, `HubDeck's Deck Link plugin does not answer on port ${port} (${e.code ?? e.message}): is HubDeck running?`);
      });
      socket.on("close", () => {
        ended = true;
        clearTimeout(timer);
        if (this.#socket === socket) this.#socket = null;
        if (proven) {
          this.#up = false;
          this.#said = null;
          if (!this.#stopped) this.#log("the link to HubDeck's Deck Link plugin closed; trying again.");
          this.emit("down");
        }
        resolve();
        this.#later();
      });
      readLines(
        socket,
        (m) => {
          if (proven) return this.emit("message", m);
          if (m.type === "refused") return fail(`refused:${file}`, `HubDeck's Deck Link plugin on port ${port} refused the link: the token in ${file} is not its own (an old copy of the file?); trying again.`);
          if (m.type === "hello" && typeof m.nonce === "string") {
            write(socket, { type: "hello", version: LINK_VERSION, nonce: mine, proof: proof(token, this.#side, m.nonce) });
            return;
          }
          if (m.type === "welcome" && sameText(m.proof, proof(token, "hubdeck", mine))) {
            proven = true;
            clearTimeout(timer);
            this.#socket = socket;
            this.#up = true;
            this.#said = null;
            this.#log(`linked to HubDeck's Deck Link plugin (port ${port}).`);
            this.emit("up", { version: m.version });
            return;
          }
          fail(`proof:${port}`, `the program on port ${port} did not prove it is HubDeck's Deck Link plugin; not linked.`);
        },
        (why) => this.#log(`link: ${why} from HubDeck's side; dropped.`),
      );
    });
  }

  send(message) {
    if (this.#up) write(this.#socket, message);
  }

  close() {
    this.#stopped = true;
    clearTimeout(this.#timer);
    this.#socket?.destroy();
  }
}
