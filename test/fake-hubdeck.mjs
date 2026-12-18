// A stand-in for HubDeck's local HTTP API, answering with what a real HubDeck test copy answered
// (test/fixtures, captured 2026-12-17 from the branch personal/multi-hub-linux; the catalog trimmed
// to keep it small). It checks `run` the way HubDeck does for what the tests need (HubDeck:
// app/src-tauri/src/engine/run.rs `check`, api.rs `preview`, plugins.rs `serve_http`).

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const load = (name) => JSON.parse(readFileSync(join(fixtures, name), "utf8"));

export const fixture = {
  catalog: load("catalog.json"),
  profiles: load("profiles.json"),
  desk: load("profile-desk.json"),
  stream: load("profile-stream.json"),
  state: load("state.json"),
  answers: load("answers.json"),
};

const ON_ITS_CONTROL = ["core.timer", "core.clock", "core.pomodoro"];

export class FakeHubDeck {
  /**
   * `folder`: the data folder it writes `api-token` and `api-http-port` into.
   * `mode`: "run" (a HubDeck with `run`) or "no-run" (one without: every POST to /api/<event>
   * is taken with 202, as HubDeck's generic route does).
   */
  constructor({ folder, token = "fake-token-0123456789abcdef", mode = "run" }) {
    this.folder = folder;
    this.token = token;
    this.mode = mode;
    this.requests = [];
    this.runs = [];
    this.previews = [];
    /** ms to wait before answering a run (to see that a release waits for its push) */
    this.runDelay = 0;
    /** a run answer to give instead, once: { status, answer } */
    this.nextRun = null;
    this.catalog = structuredClone(fixture.catalog);
    this.index = structuredClone(fixture.profiles);
    this.profiles = new Map([fixture.desk, fixture.stream].map((p) => [p.id, structuredClone(p)]));
    this.server = null;
    this.port = 0;
    mkdirSync(folder, { recursive: true });
  }

  get desk() {
    return fixture.desk.id;
  }

  get stream() {
    return fixture.stream.id;
  }

  writeFiles() {
    writeFileSync(join(this.folder, "api-token"), this.token);
    writeFileSync(join(this.folder, "api-http-port"), String(this.port));
    writeFileSync(join(this.folder, "api-port"), String(this.port + 1));
  }

  async start() {
    this.server = createServer((req, res) => this.#handle(req, res));
    await new Promise((r) => this.server.listen(0, "127.0.0.1", r));
    this.port = this.server.address().port;
    this.writeFiles();
    return this;
  }

  /** Stop answering: connections are refused, the files stay (as when HubDeck quits). */
  async stop() {
    if (!this.server) return;
    this.server.closeAllConnections?.();
    await new Promise((r) => this.server.close(r));
    this.server = null;
  }

  /** Quit and start again on a new port, as HubDeck does at each start. */
  async restart() {
    const old = this.port;
    await this.stop();
    await this.start();
    if (this.port === old) await this.restart();
  }

  #reply(res, status, answer) {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(answer));
  }

  #handle(req, res) {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      const path = req.url.split("?")[0];
      let parsed = {};
      try {
        parsed = body.trim() ? JSON.parse(body) : {};
      } catch {
        parsed = null;
      }
      this.requests.push({ method: req.method, path, body: parsed, authorization: req.headers.authorization });
      if (req.headers.authorization !== `Bearer ${this.token}`) return this.#reply(res, 401, fixture.answers.wrongToken.answer);
      if (req.method === "GET") return this.#get(res, path);
      if (req.method === "POST" && parsed === null) return this.#reply(res, 400, { error: "not JSON" });
      if (req.method === "POST" && path === "/api/preview") return this.#preview(res, parsed);
      if (req.method === "POST" && path === "/api/run" && this.mode === "run") {
        this.runs.push(parsed);
        if (this.runDelay) await new Promise((r) => setTimeout(r, this.runDelay));
        if (this.nextRun) {
          const { status, answer } = this.nextRun;
          this.nextRun = null;
          return this.#reply(res, status, answer);
        }
        const [status, answer] = this.#run(parsed);
        return this.#reply(res, status, answer);
      }
      if (req.method === "POST" && /^\/api\/[A-Za-z0-9]+$/.test(path)) {
        if (path === "/api/run") this.runs.push(parsed);
        return this.#reply(res, 202, { ok: true });
      }
      this.#reply(res, 404, { error: "use GET /api/state or POST /api/<event>" });
    });
  }

  #get(res, path) {
    if (path === "/api/catalog") return this.#reply(res, 200, this.catalog);
    if (path === "/api/profiles") return this.#reply(res, 200, this.index);
    if (path === "/api/state") return this.#reply(res, 200, fixture.state);
    const m = /^\/api\/profiles\/([^/]+)$/.exec(path);
    if (m) {
      const p = this.profiles.get(decodeURIComponent(m[1]));
      return p ? this.#reply(res, 200, p) : this.#reply(res, 404, { error: `no profile ${m[1]}` });
    }
    this.#reply(res, 404, { error: "use GET /api/state or POST /api/<event>" });
  }

  #preview(res, b) {
    this.previews.push(b);
    if (typeof b.profile === "string" && typeof b.control === "string") {
      const p = this.profiles.get(b.profile);
      if (!p) return this.#reply(res, 404, { error: `no profile ${b.profile}` });
      const kind = b.control.replace(/^h[2-9]\//, "").replace(/^[^/]*\//, "").split(/[.:]/)[0];
      if (!["keys", "dial"].includes(kind)) return this.#reply(res, 400, { error: `${b.control}: only keys and the dial have screens; knobs and faders show look.led` });
      if (!p.controls[b.control]) return this.#reply(res, 404, { error: `${b.control} has no binding in this profile` });
      return this.#reply(res, 200, fixture.answers.previewBinding.answer);
    }
    return this.#reply(res, 200, fixture.answers.previewLook.answer);
  }

  /** As run.rs `check`, for what the tests send. */
  #run(m) {
    const has = (k) => m[k] !== undefined && m[k] !== null;
    if (has("control") && has("action")) return [400, { error: "give a control or an action, not both" }];
    if (!has("control") && !has("action")) return [400, fixture.answers.runEmpty.answer];
    let action;
    let onDeck = false;
    if (has("control")) {
      const p = has("profile") ? this.profiles.get(m.profile) ?? [...this.profiles.values()].find((x) => x.name === m.profile) : this.profiles.get(this.index.active);
      if (!p) return [404, { error: `no profile ${JSON.stringify(m.profile)}` }];
      const b = p.controls[m.control];
      if (!b || !b.action) return [404, { error: `${m.control} runs nothing in profile ${JSON.stringify(p.name)}` }];
      action = b.action;
      onDeck = p.id === this.index.active;
    } else {
      if (has("profile")) return [400, { error: "profile goes with control; an action runs with its own params" }];
      action = m.action;
    }
    if (!this.catalog.actions.some((a) => a.id === action)) return [404, { error: `unknown action ${JSON.stringify(action)} (GET /api/catalog lists them)` }];
    if (!onDeck && ON_ITS_CONTROL.includes(action)) return [400, { error: `${action} shows on its own control: run it as a control of a profile the deck shows` }];
    const kind = m.kind ?? "press";
    if (!["press", "down", "up", "turn", "slide"].includes(kind)) return [400, { error: "kind is press, down, up, turn or slide" }];
    if (kind === "turn" && !(Number.isInteger(m.value) && m.value !== 0 && Math.abs(m.value) <= 127)) return [400, { error: "a turn's value is its detents, -127 to 127 and not 0" }];
    return [200, { ok: true }];
  }
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A stand-in for HubDeck's host of its own (not Stream Deck) plugins, as far as a plugin sees it.
 * Modelled on HubDeck's source (branch feature/run-action, 4b624b9, 0.2.8 and `run`):
 * - start: engine/plugins.rs `launch` (the manifest's `command` split at spaces, a program in the
 *   plugin's folder before one on the PATH, run in the plugin's folder with HUBDECK_PORT,
 *   HUBDECK_PLUGIN and HUBDECK_TOKEN; the token is made once per HubDeck run, `start`;
 *   output not redirected), `watch` (a plugin that ended is started again 3 s after it is seen
 *   to end, checked every 2 s, at most 5 times in a row);
 * - the connection: plugins.rs `connection` (the first message must be `register` with the
 *   plugin's id and token, else `{"event": "error", "message": "unknown plugin or token"}` and the
 *   connection closes; then `willAppear` for its controls on screen), `set_visible` (willDisappear
 *   when a control's action goes, willAppear when it comes or its settings change), `input`
 *   (keyDown, keyUp, dialRotate with the binding's settings), `Outbox` (a message for a plugin that
 *   is not connected is dropped);
 * - what it takes: engine/mod.rs `on_plugin` (setTitle, setImage if images.rs `safe_data_uri`
 *   passes, else the picture is cleared; setState; log; anything else is answered with `error`),
 *   `report_visible` (what a plugin set on a control that left the screen is forgotten).
 */
export class FakePluginHost {
  constructor({ folder, quiet = false, restartMs = 3000 }) {
    this.folder = folder;
    this.quiet = quiet;
    this.restartMs = restartMs;
    this.manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
    this.token = randomBytes(16).toString("hex");
    /** context -> { action (as the binding stores it), settings } on screen now */
    this.visible = new Map();
    /** context -> { title, image, state } as the plugin set them */
    this.looks = new Map();
    /** what the plugin sent, in order */
    this.received = [];
    /** lines the plugin sent to HubDeck's log */
    this.logs = [];
    /** the plugin's output (HubDeck leaves it where HubDeck's own goes) */
    this.pluginLog = [];
    this.errorsSent = [];
    this.socket = null;
    this.child = null;
    this.starts = 0;
    this.exits = [];
    this.held = false;
    this.restarts = 0;
  }

  async start() {
    this.server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise((r) => this.server.once("listening", r));
    this.port = this.server.address().port;
    this.server.on("connection", (ws) => this.#connection(ws));
    this.launch();
    return this;
  }

  launch() {
    const [program, ...args] = this.manifest.command.split(/\s+/).filter(Boolean);
    const local = join(this.folder, program);
    this.starts++;
    const child = spawn(existsSync(local) ? local : program, args, {
      cwd: this.folder,
      env: { ...process.env, HUBDECK_PORT: String(this.port), HUBDECK_PLUGIN: this.manifest.id, HUBDECK_TOKEN: this.token },
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child = child;
    const take = (chunk) => {
      for (const line of chunk.toString().split("\n").filter(Boolean)) {
        this.pluginLog.push(line);
        if (!this.quiet) console.log(`    hubdeck plugin: ${line}`);
      }
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("exit", (code, signal) => {
      this.exits.push({ code, signal });
      if (this.child === child) this.child = null;
      if (this.held || this.restarts >= 5) return;
      // the watchdog sees it within 2 s and starts it 3 s later
      this.#restartTimer = setTimeout(() => {
        if (this.held || this.child) return;
        this.restarts++;
        this.launch();
      }, this.restartMs);
    });
    return child;
  }

  #restartTimer = null;

  #connection(ws) {
    let who = null;
    ws.on("message", (raw) => {
      let m;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!who) {
        if (m.event === "register" && m.plugin === this.manifest.id && m.token === this.token) {
          who = m.plugin;
          this.socket?.close();
          this.socket = ws;
          for (const [context, v] of this.visible) this.#to(ws, { event: "willAppear", action: v.action.split("/")[1], context, settings: v.settings });
        } else {
          ws.send(JSON.stringify({ event: "error", message: "unknown plugin or token" }));
          ws.close();
        }
        return;
      }
      this.received.push(m);
      this.#take(m);
    });
    ws.on("close", () => {
      if (this.socket === ws) this.socket = null;
    });
  }

  #to(ws, message) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(message));
  }

  send(message) {
    this.#to(this.socket, message);
  }

  #take(m) {
    const context = m.context ?? m.control ?? "";
    const look = { ...(this.looks.get(context) ?? {}) };
    switch (m.event) {
      case "setTitle":
        look.title = typeof m.title === "string" ? m.title : null;
        break;
      case "setImage":
        look.image = typeof m.image === "string" && safeDataUri(m.image) ? m.image : null;
        break;
      case "setState":
        look.state = typeof m.state === "number" ? m.state : typeof m.state === "boolean" ? Number(m.state) : null;
        break;
      case "log":
        this.logs.push(String(m.message ?? ""));
        if (!this.quiet) console.log(`    hubdeck log: plugin ${this.manifest.id}: ${m.message}`);
        return;
      default:
        this.errorsSent.push(m);
        this.send({ event: "error", message: `unknown event ${JSON.stringify(m.event)}` });
        return;
    }
    if (context) this.looks.set(context, look);
  }

  /** A control set to one of the plugin's actions comes on screen (or its settings change). */
  show(context, action, settings) {
    const was = this.visible.get(context);
    if (was && was.action !== action) this.hide(context);
    const same = was && was.action === action && JSON.stringify(was.settings) === JSON.stringify(settings);
    this.visible.set(context, { action, settings });
    if (!same) this.send({ event: "willAppear", action: action.split("/")[1], context, settings });
  }

  /** The control leaves the screen (another page or profile, or another action). */
  hide(context) {
    const was = this.visible.get(context);
    if (!was) return;
    this.visible.delete(context);
    this.looks.delete(context);
    this.send({ event: "willDisappear", action: was.action.split("/")[1], context });
  }

  #input(context, event, extra = {}, binding = this.visible.get(context)) {
    this.send({ event, action: binding.action.split("/")[1], context, settings: binding.settings, ...extra });
  }

  down(context, binding) {
    this.#input(context, "keyDown", {}, binding);
  }

  up(context, binding) {
    this.#input(context, "keyUp", {}, binding);
  }

  async press(context, holdMs = 30, binding) {
    this.down(context, binding);
    await pause(holdMs);
    this.up(context, binding);
  }

  turn(context, ticks, binding) {
    this.#input(context, "dialRotate", { ticks }, binding);
  }

  /** The plugin's program crashes (HubDeck starts it again). */
  crash() {
    this.child?.kill("SIGKILL");
  }

  /** Stopped on the Plugins page: it stays stopped until `resume`. */
  hold() {
    this.held = true;
    this.child?.kill("SIGKILL");
  }

  resume() {
    this.held = false;
    this.restarts = 0;
    if (!this.child) this.launch();
  }

  /** HubDeck quits: it kills its plugins (plugins.rs `stop`) and its server goes. */
  async stop() {
    this.held = true;
    clearTimeout(this.#restartTimer);
    const child = this.child;
    if (child) {
      child.kill("SIGKILL");
      await new Promise((r) => child.once("exit", r));
    }
    for (const client of this.server?.clients ?? []) client.terminate();
    await new Promise((r) => (this.server ? this.server.close(r) : r()));
    this.server = null;
  }

  async until(check, what, ms = 5000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (check()) return;
      await pause(20);
    }
    throw new Error(`timed out waiting for ${typeof what === "function" ? what() : what}`);
  }
}

/** images.rs `safe_data_uri`. */
export function safeDataUri(s) {
  const m = /^data:image\/([^;]+);base64,(.*)$/s.exec(s);
  return Boolean(m) && ["png", "jpeg", "gif", "webp", "svg+xml"].includes(m[1]) && s.length < 4_000_000 && /^[A-Za-z0-9+/=]*$/.test(m[2]);
}
