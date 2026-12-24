// Stand-ins for HubDeck: its local HTTP API (`FakeHubDeck`) and its host of Stream Deck-format
// plugins with their settings pages (`FakePluginHost`, further down).
// The API answers with what a real HubDeck test copy answered
// (test/fixtures, captured 2026-12-17 from the branch personal/multi-hub-linux; the catalog's
// actions and special keys again on 2026-12-19 from feature/run-action, its lists of icons trimmed
// to keep it small). It checks `run` the way HubDeck does for what the tests need (HubDeck:
// app/src-tauri/src/engine/run.rs `check`, api.rs `preview`, plugins.rs `serve_http`).

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";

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

/** HubDeck's answer to any `run` while it is switched off (HubDeck: engine/run.rs, `OFF`). */
export const RUN_OFF_ANSWER = { error: 'run is switched off: switch on "Let other programs run your controls and actions" in HubDeck\'s Settings > Plugins' };

/** A 1 x 1 PNG, for a picture given to HubDeck. */
export const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export class FakeHubDeck {
  /**
   * `folder`: the data folder it writes `api-token` and `api-http-port` into.
   * `mode`: "run" (a HubDeck with `run`, switched on), "off" (with `run`, switched off in its
   * settings: every run is refused with 403 before it is read) or "no-run" (a HubDeck without
   * `run`: every POST to /api/<event> is taken with 202, as HubDeck's generic route does). It can
   * be set while the stand-in runs, as the switch in HubDeck's window can.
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
    /** `GET /api/apps`, `/api/games`, `/api/spotify/playlists`, as a real test copy answered them (shortened) */
    this.apps = {
      installed: [
        { exe: "libreoffice", name: "LibreOffice Writer", source: "startMenu", target: "libreoffice --writer" },
        { exe: "uxterm", name: "UXTerm", source: "startMenu", target: "uxterm" },
      ],
      recent: [{ exe: "spotify", title: "Spotify", running: true }],
    };
    this.games = [{ exe: "", name: "Counter-Strike 2", source: "steam", target: "steam://rungameid/730" }];
    this.playlists = { connected: false, playlists: [] };
    /** pictures given with `POST /api/images` */
    this.images = [];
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
      if (req.method === "POST" && path === "/api/images") return this.#image(res, parsed);
      if (req.method === "POST" && path === "/api/run" && this.mode === "off") return this.#reply(res, 403, RUN_OFF_ANSWER);
      if (req.method === "POST" && path === "/api/run" && this.mode === "run") {
        this.runs.push(parsed);
        // decided now: an answer given late must not be the one a test sets meanwhile for the next run
        const [status, answer] = this.nextRun ? [this.nextRun.status, this.nextRun.answer] : this.#run(parsed);
        this.nextRun = null;
        if (this.runDelay) await new Promise((r) => setTimeout(r, this.runDelay));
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
    // `apiRun` came with the switch; a HubDeck without `run` does not have it
    if (path === "/api/state") return this.#reply(res, 200, this.mode === "no-run" ? fixture.state : { ...fixture.state, apiRun: this.mode === "run" });
    if (path === "/api/apps") return this.#reply(res, 200, this.apps);
    if (path === "/api/games") return this.#reply(res, 200, this.games);
    if (path === "/api/spotify/playlists") return this.#reply(res, 200, this.playlists);
    const m = /^\/api\/profiles\/([^/]+)$/.exec(path);
    if (m) {
      const p = this.profiles.get(decodeURIComponent(m[1]));
      return p ? this.#reply(res, 200, p) : this.#reply(res, 404, { error: `no profile ${m[1]}` });
    }
    this.#reply(res, 404, { error: "use GET /api/state or POST /api/<event>" });
  }

  /** As api.rs `add_image`: an SVG's text or a picture file in base64; the name HubDeck keeps it under. */
  #image(res, b) {
    const svg = typeof b.svg === "string";
    const data = svg ? b.svg : typeof b.base64 === "string" ? b.base64 : typeof b.png === "string" ? b.png : null;
    if (data === null) return this.#reply(res, 400, { error: "give svg (text) or base64 (a PNG, JPEG, GIF or WebP file)" });
    if (svg ? !data.includes("<svg") : !/^[A-Za-z0-9+/=\s]+$/.test(data) || !Buffer.from(data, "base64").subarray(1, 4).equals(Buffer.from("PNG"))) {
      return this.#reply(res, 400, { error: svg ? "not a readable SVG" : "not a picture" });
    }
    const name = `given-${this.images.length + 1}.${svg ? "svg" : "png"}`;
    this.images.push({ name, bytes: svg ? data.length : Buffer.from(data, "base64").length });
    return this.#reply(res, 200, { name });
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
    let params;
    let onDeck = false;
    if (has("control")) {
      const p = has("profile") ? this.profiles.get(m.profile) ?? [...this.profiles.values()].find((x) => x.name === m.profile) : this.profiles.get(this.index.active);
      if (!p) return [404, { error: `no profile ${JSON.stringify(m.profile)}` }];
      const b = p.controls[m.control];
      if (!b || !b.action) return [404, { error: `${m.control} runs nothing in profile ${JSON.stringify(p.name)}` }];
      action = b.action;
      params = b.params;
      onDeck = p.id === this.index.active;
    } else {
      if (has("profile")) return [400, { error: "profile goes with control; an action runs with its own params" }];
      action = m.action;
      params = m.params;
    }
    if (!this.catalog.actions.some((a) => a.id === action)) return [404, { error: `unknown action ${JSON.stringify(action)} (GET /api/catalog lists them)` }];
    if (!onDeck && ON_ITS_CONTROL.includes(action)) return [400, { error: `${action} shows on its own control: run it as a control of a profile the deck shows` }];
    // a page is one of the profile on the deck, whichever profile the control is of
    const page = params?.page;
    if (action === "core.page" && page && !this.profiles.get(this.index.active)?.pages?.some((p) => p.id === page)) return [404, { error: `no page ${JSON.stringify(page)} in the active profile` }];
    const kind = m.kind ?? "press";
    if (!["press", "down", "up", "turn", "slide"].includes(kind)) return [400, { error: "kind is press, down, up, turn or slide" }];
    if (kind === "turn" && !(Number.isInteger(m.value) && m.value !== 0 && Math.abs(m.value) <= 127)) return [400, { error: "a turn's value is its detents, -127 to 127 and not 0" }];
    // a system monitor's turn and its "next value" press only change what its own control shows; its other press opens the system's monitor
    if (!onDeck && action === "core.monitor" && (kind === "turn" || params?.press === "next")) return [400, { error: `${action} shows its values on its own control: run it as a control of a profile the deck shows` }];
    return [200, { ok: true }];
  }
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** sdplugins.rs `place`: keys are a keypad, everything else an encoder. */
export function placeOf(context) {
  const base = String(context).split(":")[0];
  const control = base.includes("/") ? base.slice(base.lastIndexOf("/") + 1) : base;
  const key = /^keys\.(\d+)$/.exec(control);
  if (key) return { controller: "Keypad", coordinates: { column: Number(key[1]) % 5, row: Math.floor(Number(key[1]) / 5) } };
  const n = /\.(\d+)$/.exec(control);
  return { controller: "Encoder", coordinates: { column: control === "dial" || !n ? 0 : Number(n[1]) + 1, row: 0 } };
}

/**
 * A stand-in for HubDeck's host of Stream Deck-format plugins, as far as a plugin and its settings
 * page see it. Modelled on HubDeck's source (branch feature/run-action, 4b624b9, 0.2.8):
 * - which folders: engine/sdplugins.rs `parse` (a manifest with `Actions`; the plugin's uuid is the
 *   manifest's `UUID`, else the folder's name without `.sdPlugin`; an `OS` list must name "mac" or
 *   "windows", `platform`, which is "mac" on Linux too, else the plugin is not started);
 * - start: sdplugins.rs `launch` and `find_node` (`node <CodePath> -port <port> -pluginUUID <a
 *   token made for this run> -registerEvent registerPlugin -info <json>` in the plugin's folder;
 *   `info`: one device, `{id: "hubdeck"}`), engine/plugins.rs `watch` (a plugin that ended is
 *   started again 3 s after it is seen to end, at most 5 times in a row);
 * - the connection: plugins.rs `connection` (the first message must be `registerPlugin` with that
 *   token, else `{"event": "error"}` and the connection closes; then `deviceDidConnect` and
 *   `willAppear` for its controls on screen), sdplugins.rs `outgoing` (willAppear, willDisappear,
 *   keyDown and keyUp for a key, dialDown, dialUp and dialRotate for anything else, with
 *   `{settings, coordinates, controller}`), plugins.rs `set_titles` (`titleParametersDidChange`
 *   with the label the user gave a control, for each control on screen and when it changes);
 * - what it takes: sdplugins.rs `incoming` and `late` (setTitle, setImage, setState, showOk and
 *   showAlert are dropped for a control that does not show this plugin's action; setImage ""
 *   gives back the action's own picture; showOk and showAlert are only logged), engine/mod.rs
 *   `on_plugin` (`sdSettings`: the settings are stored in the profile if the control's action is
 *   this plugin's; a picture must pass images.rs `safe_data_uri`), logMessage;
 * - settings pages: sdplugins.rs `inspector_url` (a token per page), plugins.rs
 *   `inspector_connection` (`registerPropertyInspector` with that token; the plugin hears
 *   `propertyInspectorDidAppear` and `...DidDisappear`), sdplugins.rs `from_inspector` (setSettings
 *   is stored and told to the plugin as `didReceiveSettings`; sendToPlugin goes to the plugin) and
 *   `Incoming::Inspector` (sendToPropertyInspector, and didReceiveSettings after the plugin's own
 *   setSettings, go to the page of that control).
 */
export class FakePluginHost {
  constructor({ folder, quiet = false, restartMs = 3000, env = {} }) {
    this.folder = folder;
    this.quiet = quiet;
    this.restartMs = restartMs;
    this.env = env;
    this.manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
    this.uuid = this.manifest.UUID ?? basename(folder).replace(/\.sdPlugin$/, "");
    this.token = randomBytes(16).toString("hex");
    /** context -> { action (as the binding stores it, "<plugin>/<action uuid>"), settings } on screen now */
    this.visible = new Map();
    /** context -> { title, image, state } as the plugin set them */
    this.looks = new Map();
    /** context -> the label the user gave the control in HubDeck, and as the plugin was last told it */
    this.labels = new Map();
    this.toldLabels = new Map();
    /** context -> the settings stored in the profile (`binding.params`) by a setSettings */
    this.saved = new Map();
    /** what the plugin sent, in order */
    this.received = [];
    /** what HubDeck drops, with why (the `late` rule) */
    this.dropped = [];
    /** controls that left the screen, until the plugin has heard of it (see `hide`) */
    this.leaving = new Set();
    /** showOk and showAlert: HubDeck only writes them to its debug log */
    this.flashes = [];
    /** words of controls without a screen, as HubDeck's dial showed them: { context, words } (engine/mod.rs `sdFeedback`) */
    this.onDial = [];
    this.touched = new Map();
    /** lines the plugin sent to HubDeck's log */
    this.logs = [];
    /** the plugin's output (HubDeck does not keep it) */
    this.pluginLog = [];
    this.global = {};
    this.socket = null;
    this.child = null;
    this.starts = 0;
    this.exits = [];
    this.held = false;
    this.restarts = 0;
    /** page token -> context, and context -> the page's socket */
    this.inspectors = new Map();
    this.pageSockets = new Map();
  }

  get info() {
    return {
      application: { font: ".AppleSystemUIFont", language: "en", platform: "mac", platformVersion: "14.0.0", version: "6.9.0" },
      plugin: { uuid: this.uuid, version: this.manifest.Version ?? "" },
      devicePixelRatio: 2,
      colors: {},
      devices: [{ id: "hubdeck", name: "HubDeck", size: { columns: 5, rows: 3 }, type: 7 }],
    };
  }

  /** Whether HubDeck starts this plugin at all (sdplugins.rs `launch`: its `OS` list, if any, names this platform). */
  get supported() {
    const systems = (this.manifest.OS ?? []).map((o) => o?.Platform);
    return !systems.length || systems.includes("mac");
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
    if (!this.supported) return null;
    this.starts++;
    const child = spawn("node", [this.manifest.CodePath, "-port", String(this.port), "-pluginUUID", this.token, "-registerEvent", "registerPlugin", "-info", JSON.stringify(this.info)], {
      cwd: this.folder,
      env: { ...process.env, ...this.env },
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

  #words(event, context, extra = {}) {
    const v = extra.binding ?? this.visible.get(context);
    if (/^(key|dial)[A-Z]/.test(event)) this.touched.set(context, Date.now());
    const { controller, coordinates } = placeOf(context);
    const payload = { settings: v?.settings ?? {}, coordinates, controller, ...(controller === "Encoder" ? {} : { isInMultiAction: false }), ...(extra.payload ?? {}) };
    return { event, action: (v?.action ?? "").split("/")[1] ?? "", context, device: "hubdeck", payload };
  }

  #tellLabel(context, again = false) {
    const title = this.labels.get(context) ?? "";
    if (!this.visible.has(context) || (!again && this.toldLabels.get(context) === title)) return;
    this.toldLabels.set(context, title);
    const m = this.#words("titleParametersDidChange", context, { payload: { title, titleParameters: { showTitle: true } } });
    delete m.payload.isInMultiAction;
    this.send(m);
  }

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
        if (m.event === "registerPropertyInspector") {
          who = "page";
          return this.#page(ws, m.uuid);
        }
        if (m.event === "registerPlugin" && m.uuid === this.token) {
          who = "plugin";
          this.socket?.close();
          this.socket = ws;
          this.#to(ws, { event: "deviceDidConnect", device: "hubdeck", deviceInfo: { name: "HubDeck", size: { columns: 5, rows: 3 }, type: 7 } });
          for (const context of this.visible.keys()) {
            this.#to(ws, this.#words("willAppear", context));
            this.#tellLabel(context, true);
          }
        } else {
          ws.send(JSON.stringify({ event: "error", message: "unknown plugin or token" }));
          ws.close();
        }
        return;
      }
      if (who === "page") return;
      this.received.push(m);
      this.#take(m);
    });
    ws.on("pong", (context) => this.leaving.delete(context.toString()));
    ws.on("close", () => {
      if (this.socket !== ws) return;
      this.socket = null;
      this.leaving.clear();
    });
  }

  #to(ws, message) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(message));
  }

  send(message) {
    this.#to(this.socket, message);
  }

  #take(m) {
    const context = typeof m.context === "string" ? m.context : "";
    const shown = this.visible.get(context);
    const mine = shown && shown.action.split("/")[0] === this.uuid;
    const p = m.payload;
    if (["setTitle", "setImage", "setState", "setFeedback", "setFeedbackLayout", "showOk", "showAlert"].includes(m.event) && !mine) {
      if (!this.leaving.has(context)) this.dropped.push({ why: `${m.event} for a control that does not show this plugin's action (late)`, m });
      return;
    }
    const look = { ...(this.looks.get(context) ?? {}) };
    switch (m.event) {
      case "setTitle":
        look.title = typeof p?.title === "string" ? p.title : null;
        break;
      case "setImage": {
        const image = typeof p?.image === "string" && p.image.trim() ? p.image.trim() : null;
        look.image = image && safeDataUri(image) ? image : null;
        break;
      }
      case "setState":
        look.state = Number.isInteger(p?.state) ? p.state : 0;
        break;
      case "setFeedback": {
        // on the dial for a moment, for a control pressed or turned in the last two seconds; the user's label for it comes first
        const words = [this.labels.get(context) || p?.title, p?.value].filter(Boolean).join(" ");
        if (!screenIsDial(context) && Date.now() - (this.touched.get(context) ?? 0) < 2000) this.onDial.push({ context, words });
        return;
      }
      case "showOk":
      case "showAlert":
        this.flashes.push(m);
        return;
      case "setSettings": {
        if (shown && !mine) {
          this.dropped.push({ why: "setSettings for a control that shows another plugin's action (late)", m });
          return;
        }
        const settings = p && typeof p === "object" && !Array.isArray(p) ? p : {};
        if (mine) {
          shown.settings = settings;
          this.saved.set(context, settings);
        }
        this.#to(this.pageSockets.get(context), { event: "didReceiveSettings", action: m.action, context, device: "hubdeck", payload: { settings } });
        return;
      }
      case "getSettings":
        this.send({ event: "didReceiveSettings", action: m.action, context, device: "hubdeck", id: m.id, payload: { settings: shown?.settings ?? {}, ...placeOf(context), isInMultiAction: false } });
        return;
      case "setGlobalSettings":
        this.global = p && typeof p === "object" ? p : {};
        return;
      case "getGlobalSettings":
        this.send({ event: "didReceiveGlobalSettings", id: m.id, payload: { settings: this.global } });
        return;
      case "sendToPropertyInspector":
        this.#to(this.pageSockets.get(context), { event: "sendToPropertyInspector", action: m.action, context, payload: p });
        return;
      case "logMessage":
        this.logs.push(String(p?.message ?? ""));
        if (!this.quiet) console.log(`    hubdeck log: plugin ${this.uuid}: ${p?.message}`);
        return;
      default:
        // sdplugins.rs `incoming`: anything else is not used by HubDeck
        return;
    }
    if (context) this.looks.set(context, look);
  }

  // ---------- settings pages ----------

  /** A settings page registered with the token HubDeck put into its address. */
  #page(ws, token) {
    const context = this.inspectors.get(token);
    if (!context) return ws.close();
    const v = this.visible.get(context);
    const action = (v?.action ?? "").split("/")[1] ?? "";
    this.pageSockets.set(context, ws);
    this.send({ event: "propertyInspectorDidAppear", action, context, device: "hubdeck" });
    ws.removeAllListeners("message");
    ws.on("message", (raw) => {
      let m;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const p = m.payload;
      if (m.event === "setSettings") {
        const settings = p && typeof p === "object" && !Array.isArray(p) ? p : {};
        const shown = this.visible.get(context);
        if (shown && shown.action.split("/")[0] === this.uuid) {
          shown.settings = settings;
          this.saved.set(context, settings);
        }
        this.send({ event: "didReceiveSettings", action, context, device: "hubdeck", payload: { settings, ...placeOf(context), isInMultiAction: false } });
      } else if (m.event === "getSettings") this.#to(ws, { event: "didReceiveSettings", action, context, device: "hubdeck", id: m.id, payload: { settings: this.visible.get(context)?.settings ?? {} } });
      else if (m.event === "sendToPlugin") this.send({ event: "sendToPlugin", action, context, payload: p });
      else if (m.event === "logMessage") this.logs.push(String(p?.message ?? ""));
    });
    ws.on("close", () => {
      if (this.pageSockets.get(context) === ws) this.pageSockets.delete(context);
      this.send({ event: "propertyInspectorDidDisappear", action, context, device: "hubdeck" });
    });
  }

  /**
   * Open the settings page of a control, as selecting the control in HubDeck's window does: the
   * page's address carries a new token, and the page registers with it (here a `FakePage`, which
   * does what pi/pi.js does with its socket).
   */
  async openPage(context) {
    const token = randomBytes(16).toString("hex");
    this.inspectors.set(token, context);
    const v = this.visible.get(context);
    const page = new FakePage({ port: this.port, token, action: (v?.action ?? "").split("/")[1] ?? "", context, settings: v?.settings ?? {} });
    await page.open();
    return page;
  }

  // ---------- controls ----------

  /** A control set to one of the plugin's actions comes on screen (or its settings change). */
  show(context, action, settings) {
    const was = this.visible.get(context);
    if (was && was.action !== action) this.hide(context);
    const same = was && was.action === action && JSON.stringify(was.settings) === JSON.stringify(settings);
    this.visible.set(context, { action, settings });
    if (!same) this.send(this.#words("willAppear", context));
    this.#tellLabel(context);
  }

  /** The user gives a control a label of their own in HubDeck's window ("": none). */
  label(context, text) {
    this.labels.set(context, text);
    this.#tellLabel(context);
  }

  /** What HubDeck writes on a control: the plugin's title, else the user's label, else on a dial the profile's name (engine/mod.rs `plugin_look`, `sd_look`, and "look.label.is_none()"). */
  written(context) {
    return this.looks.get(context)?.title ?? (this.labels.get(context) || null) ?? (screenIsDial(context) ? "the profile's name" : "");
  }

  /** The control leaves the screen (another page or profile, or another action). */
  hide(context) {
    const was = this.visible.get(context);
    if (!was) return;
    this.send(this.#words("willDisappear", context));
    // what was on its way when the control left is dropped too, but is no mistake of the plugin: all
    // it sent before it heard of this comes before its answer to a ping
    if (this.socket?.readyState === 1) {
      this.leaving.add(context);
      this.socket.ping(context);
    }
    this.visible.delete(context);
    this.looks.delete(context);
    this.toldLabels.delete(context);
  }

  /** `binding`: what is pressed (`{action, settings}`), for a control that is not on screen or shows something else. */
  down(context, binding) {
    this.send(this.#words(placeOf(context).controller === "Encoder" ? "dialDown" : "keyDown", context, { binding }));
  }

  up(context, binding) {
    this.send(this.#words(placeOf(context).controller === "Encoder" ? "dialUp" : "keyUp", context, { binding }));
  }

  async press(context, holdMs = 30, binding) {
    this.down(context, binding);
    await pause(holdMs);
    this.up(context, binding);
  }

  turn(context, ticks, binding) {
    this.send(this.#words("dialRotate", context, { binding, payload: { ticks, pressed: false } }));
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

/** What Deck Link's settings page does with its socket (pi/pi.js), without a browser. */
export class FakePage {
  constructor({ port, token, action, context, settings }) {
    this.port = port;
    this.token = token;
    this.action = action;
    this.context = context;
    this.settings = settings;
    /** every `sendToPropertyInspector` payload, in order */
    this.received = [];
    this.socket = null;
  }

  open() {
    return new Promise((resolve, reject) => {
      this.socket = new WebSocket(`ws://127.0.0.1:${this.port}`);
      this.socket.on("open", () => {
        this.socket.send(JSON.stringify({ event: "registerPropertyInspector", uuid: this.token }));
        resolve();
      });
      this.socket.on("error", reject);
      this.socket.on("message", (raw) => {
        const m = JSON.parse(raw.toString());
        if (m.event === "sendToPropertyInspector") this.received.push(m.payload);
        else if (m.event === "didReceiveSettings") this.settings = m.payload.settings;
      });
    });
  }

  /** `sendToPlugin`, with the page's token as the context, as pi.js sends it (HubDeck puts the control's in). */
  toPlugin(payload) {
    this.socket.send(JSON.stringify({ event: "sendToPlugin", action: this.action, context: this.token, payload }));
  }

  /** The last message of a type, or undefined. */
  last(type) {
    return this.received.findLast((p) => p.type === type);
  }

  /** Send, and wait for the next answer of a type. */
  async ask(payload, type, ms = 8000) {
    const from = this.received.length;
    this.toPlugin(payload);
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const found = this.received.slice(from).find((p) => p.type === type);
      if (found) return found;
      await pause(20);
    }
    throw new Error(`the page got no ${type} for ${JSON.stringify(payload).slice(0, 120)}`);
  }

  async until(check, what, ms = 5000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (check()) return;
      await pause(20);
    }
    throw new Error(`timed out waiting for ${typeof what === "function" ? what() : what}`);
  }

  async close() {
    if (!this.socket || this.socket.readyState > 1) return;
    await new Promise((r) => {
      this.socket.once("close", r);
      this.socket.close();
    });
  }
}

const screenIsDial = (context) => /^(.*\/)?dial(\.\d+)?$/.test(context);

/** images.rs `safe_data_uri`. */
export function safeDataUri(s) {
  const m = /^data:image\/([^;]+);base64,(.*)$/s.exec(s);
  return Boolean(m) && ["png", "jpeg", "gif", "webp", "svg+xml"].includes(m[1]) && s.length < 4_000_000 && /^[A-Za-z0-9+/=]*$/.test(m[2]);
}
