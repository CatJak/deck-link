// A stand-in for HubDeck's local HTTP API, answering with what a real HubDeck test copy answered
// (test/fixtures, captured 2026-12-17 from the branch personal/multi-hub-linux; the catalog trimmed
// to keep it small). It checks `run` the way HubDeck does for what the tests need (HubDeck:
// app/src-tauri/src/engine/run.rs `check`, api.rs `preview`, plugins.rs `serve_http`).

import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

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
