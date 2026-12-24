// End-to-end test of Deck Link with StreamController, without StreamController: HubDeck's Deck Link
// plugin as HubDeck starts it (fake-hubdeck.mjs `FakePluginHost`, its settings page `FakePage`,
// HubDeck's API `FakeHubDeck`), and Deck Link's StreamController plugin as a Python program with its
// real link, HubDeck client and deck side, and a stand-in where StreamController's deck would be
// (test/sc/standin_plugin.py). First it runs the StreamController plugin's own tests (test/sc).
// Run with `npm test`; it needs `python3` (3.10 or later, as StreamController has).

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { FakeHubDeck, FakePluginHost } from "./fake-hubdeck.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const HD = "io.github.catjak.decklink.for-hubdeck";
const hdSource = join(here, "..", "for-hubdeck", `${HD}.sdPlugin`);
const SC_HALF = "io_github_catjak_decklink";
const scSource = join(here, "..", "for-streamcontroller", SC_HALF);
/** Deck Link's action in HubDeck, as HubDeck names it in a profile. */
const ACTION = `${HD}/${HD}.opendeck`;
const RUN_COMMAND = "com_core447_OSPlugin::RunCommand";
const VOLUME = "com_example_standin::Volume";
const OWN_ACTION = `${SC_HALF}::HubDeckAction`;
const SC = "streamcontroller";

const scratch = mkdtempSync(join(tmpdir(), "decklink-sc-"));
const data = join(scratch, "hubdeck");
const plugins = join(data, "plugins");
const installed = join(plugins, `${HD}.sdPlugin`);
const linkFile = join(data, "deck-link", SC, "link.json");
const scData = join(scratch, "streamcontroller");
const scHalf = join(scData, "plugins", SC_HALF);
const proc = join(scratch, "proc");
const quiet = !process.env.VERBOSE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const notRuntime = (src) => !/(link\.json|debug\.txt|status\.json|__pycache__)$/.test(src);
const python = process.env.PYTHON ?? "python3";

let step = 0;
async function check(name, fn) {
  step++;
  console.log(`- ${name}`);
  await fn();
  console.log(`ok ${step} - ${name}`);
}

const count = (lines, re) => lines.filter((l) => re.test(l)).length;
/** The picture inside a picture fitted to a HubDeck screen (an SVG around the app's JPEG). */
function inner(image) {
  if (typeof image !== "string" || !image.startsWith("data:image/svg+xml;base64,")) return null;
  const svg = Buffer.from(image.slice("data:image/svg+xml;base64,".length), "base64").toString();
  return /xlink:href="([^"]+)"/.exec(svg)?.[1] ?? null;
}

/** Deck Link's StreamController plugin, with a stand-in deck (test/sc/standin_plugin.py). */
class StandIn {
  constructor() {
    this.logs = [];
    this.events = [];
    this.alerts = [];
    this.child = null;
    this.all = [];
  }

  start() {
    const child = spawn(python, [join(here, "sc", "standin_plugin.py"), join(scHalf, "status.json"), join(scratch, "sc-kept.json"), join(scratch, "sc-page.json")], {
      env: { ...process.env, DECKLINK_HUBDECK_FOLDER: data, PYTHONDONTWRITEBYTECODE: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;
    let rest = "";
    child.stdout.on("data", (chunk) => {
      rest += chunk.toString();
      const lines = rest.split("\n");
      rest = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const m = JSON.parse(line);
        if (m.log !== undefined) {
          this.logs.push(m.log);
          this.all.push(m.log);
          if (!quiet) console.log(`    streamcontroller plugin: ${m.log}`);
        } else if (m.event) this.events.push(m.event);
        else if (m.alert !== undefined) this.alerts.push(m.alert);
      }
    });
    child.stderr.on("data", (chunk) => {
      this.all.push(chunk.toString());
      if (!quiet) process.stderr.write(chunk);
    });
    return this;
  }

  order(o) {
    this.child.stdin.write(JSON.stringify(o) + "\n");
  }

  async quit() {
    const child = this.child;
    if (!child) return;
    this.child = null;
    child.stdin.write(JSON.stringify({ do: "quit" }) + "\n");
    child.stdin.end();
    await new Promise((r) => child.once("exit", r));
  }

  async until(check, what, ms = 6000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (check()) return;
      await sleep(20);
    }
    throw new Error(`timed out waiting for ${what}`);
  }
}

if (spawnSync(python, ["--version"]).status !== 0) {
  console.log(`\nSkipped: no ${python} here (Deck Link's StreamController plugin is Python). Set PYTHON to one.`);
  process.exit(0);
}

mkdirSync(proc);
mkdirSync(plugins, { recursive: true });
cpSync(hdSource, installed, { recursive: true, filter: notRuntime });
const api = await new FakeHubDeck({ folder: data }).start();
const hdEnv = { DECKLINK_OPENDECK_FOLDER: join(scratch, "no-opendeck"), DECKLINK_STREAMCONTROLLER_FOLDER: scData, DECKLINK_PROC: proc, DECKLINK_DEBUG: "1", DECKLINK_SETTLE_MS: "0", DECKLINK_RUN_SWITCH_MS: "0" };
let host = null;
const sc = new StandIn();
const tokens = new Set();
const readLink = () => {
  const link = json(linkFile);
  if (link.token) tokens.add(link.token);
  return link;
};
const pages = new Map();

/** HubDeck stored what the plugin saved for a control: its API gives it from now on. */
function stored(context) {
  api.profiles.get(api.desk).controls[context] = { action: ACTION, params: host.saved.get(context), look: {} };
  return host.saved.get(context);
}
/** A control set to Deck Link's action with these settings, on screen and in HubDeck's profile. */
function bind(context, settings) {
  host.show(context, ACTION, settings);
  api.profiles.get(api.desk).controls[context] = { action: ACTION, params: settings, look: {} };
}
/** The next message of a type from one app to a page. */
async function answerOf(p, payload, type, app = SC, ms = 10000) {
  const from = p.received.length;
  p.toPlugin({ app, ...payload });
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const found = p.received.slice(from).find((m) => m.type === type && m.app === app);
    if (found) return found;
    await sleep(20);
  }
  throw new Error(`the page got no ${type} from ${app} for ${JSON.stringify(payload).slice(0, 120)}`);
}
/** The page of a control, open; asks how things stand, as pi/pi.js does at its start and at Refresh. */
async function pageOf(context) {
  if (!pages.has(context)) pages.set(context, await host.openPage(context));
  return pages.get(context);
}
const controller = (context) => (/^(dial|knobs|faders|rollers)/.test(context.split("/").pop()) ? "Encoder" : "Keypad");
async function state(context, app = SC, ms = undefined) {
  const p = await pageOf(context);
  return answerOf(p, { type: "state", fresh: true, settings: host.visible.get(context)?.settings ?? {}, controller: controller(context) }, "state", app, ms);
}
/**
 * The state of keys.0 once it says `code` (with a text like `text`), asked as Refresh in the page does:
 * it is answered by a look at StreamController's side that is under way already, if there is one, and
 * that may have begun before what the test just changed.
 */
async function refreshed(code, text = /./) {
  const end = Date.now() + 5000;
  let s = await state("keys.0");
  while (!(s.status.code === code && text.test(s.status.text)) && Date.now() < end) s = await state("keys.0");
  return s;
}
async function pick(context, what) {
  const p = await pageOf(context);
  const answer = await answerOf(p, { type: "pick", ...what }, "picked", SC, 16000);
  if (answer.ok) stored(context);
  return answer;
}
/**
 * HubDeck's plugin knows what is on StreamController's deck. It runs nothing there before, though
 * its controls show their names already. Asked again until it is answered, as the page does: HubDeck
 * drops what a page sends before a plugin that was just started has connected.
 */
async function deckKnown() {
  const end = Date.now() + 10000;
  for (let known = false; !known; ) {
    if (Date.now() > end) throw new Error("timed out waiting for the deck's list on HubDeck's side");
    const s = await state("keys.0", SC, 500).catch(() => null);
    known = s?.slotsKnown;
    if (s && !known) await sleep(20);
  }
}
async function linked() {
  await sc.until(() => /linked to HubDeck's Deck Link plugin/.test(sc.logs.slice(-8).join("\n")), "the link, from StreamController's side");
  await host.until(() => /StreamController's Deck Link plugin linked\./.test(host.logs.slice(-8).join("\n")), "the link, from HubDeck's side", 6000);
  readLink();
  await deckKnown();
}

try {
  await check("Deck Link's StreamController plugin's own tests pass (Python, without StreamController)", async () => {
    const run = spawnSync(python, ["-m", "unittest", "discover", "-s", join(here, "sc")], { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    const ran = /Ran (\d+) tests?/.exec(run.stderr)?.[1];
    assert.equal(run.status, 0, run.stderr);
    console.log(`  ${ran} Python tests passed`);
  });

  host = new FakePluginHost({ folder: installed, quiet, restartMs: 600, env: hdEnv });
  host.show("keys.0", ACTION, {});
  host.show("keys.3", ACTION, {});
  await host.start();

  await check("StreamController not on this computer: the page says so and where it looked; OpenDeck's words are OpenDeck's", async () => {
    await host.until(() => host.logs.some((l) => /^Deck Link 0\.4\.1 started \(Node v[\d.]+\); OpenDeck's Deck Link plugin links on port \d+, StreamController's on port \d+\.$/.test(l)), "the start line");
    const s = await state("keys.0");
    assert.deepEqual([s.linked, s.status.code, s.status.level], [false, "no-app", "bad"]);
    assert.match(s.status.text, /^StreamController was not found on this computer\./);
    assert.ok(s.status.more[0].includes(join(scData, "plugins")));
    assert.deepEqual([s.apps.opendeck.code, s.apps.streamcontroller.code], ["no-opendeck", "no-app"]);
    const o = await state("keys.0", "opendeck");
    assert.equal(o.status.code, "no-opendeck");
    assert.ok(o.chain.every((c) => !/StreamController/.test(c.text)), "OpenDeck's checks say nothing of StreamController");
    assert.ok(s.chain.some((c) => /runs without its window and loads Deck Link's plugin only once its window has been opened/.test(c.text)), "the daemon-only limit is said");
  });

  await check("StreamController there, its plugin not installed, then too old, then installed but StreamController not running, then running without it", async () => {
    mkdirSync(join(scData, "plugins"), { recursive: true });
    let s = await refreshed("half-missing");
    assert.equal(s.status.code, "half-missing");
    assert.equal(s.status.text, `Deck Link's StreamController plugin is not installed in StreamController. Put the folder ${SC_HALF} into ${join(scData, "plugins")}, restart StreamController, then press Refresh.`);
    cpSync(scSource, scHalf, { recursive: true, filter: notRuntime });
    const manifest = json(join(scHalf, "manifest.json"));
    writeFileSync(join(scHalf, "manifest.json"), JSON.stringify({ ...manifest, version: "0.3.0" }));
    s = await refreshed("half-old", /0\.3\.0/);
    assert.equal(s.status.code, "half-old");
    assert.match(s.status.text, /is version 0\.3\.0, too old for this one \(0\.4\.1\)/);
    writeFileSync(join(scHalf, "manifest.json"), JSON.stringify(manifest, null, 4));
    s = await refreshed("not-running");
    assert.deepEqual([s.status.code, s.status.text], ["not-running", "StreamController is not running. Start it, then press Refresh."]);
    mkdirSync(join(proc, "4243"));
    writeFileSync(join(proc, "4243", "comm"), "StreamControlle\n");
    s = await refreshed("not-started");
    assert.equal(s.status.code, "not-started");
    assert.match(s.status.text, /Started at login, StreamController runs without its window and loads only the plugins its pages use: open its window once/);
    const noted = () => count(host.logs, /StreamController is running, but it has not loaded Deck Link's plugin/);
    await host.until(noted, "the line in HubDeck's log");
    assert.equal(noted(), 1);
  });

  await check("StreamController's plugin starts: the two link, each says so once; the page says linked and which app is which", async () => {
    sc.start();
    await linked();
    assert.equal(statSync(linkFile).mode & 0o777, 0o600);
    // the plugin's hello (with StreamController's version) comes right after the link is up, its deck's size in the message after it
    let s = await state("keys.0");
    for (let i = 0; i < 20 && !(s.status.text.includes("1.5.0") && s.deck?.keys === 32); i++) {
      await sleep(100);
      s = await state("keys.0");
    }
    assert.deepEqual([s.linked, s.status.code, s.status.text], [true, "linked", "Linked to StreamController 1.5.0-beta.16."]);
    assert.deepEqual([s.apps.streamcontroller.linked, s.apps.opendeck.linked, s.apps.opendeck.code], [true, false, "no-opendeck"]);
    assert.equal(s.deck.name, "HubDeck (Deck Link)");
    assert.deepEqual([s.deck.keys, s.deck.dials], [32, 4]);
    assert.equal(count(host.logs, /StreamController's Deck Link plugin linked\./), 1);
    assert.equal(count(sc.logs, /linked to HubDeck's Deck Link plugin/), 1);
    const status = json(join(scHalf, "status.json"));
    assert.deepEqual([status.version, status.linked, status.deck], ["0.4.2", true, true]);
  });

  await check('"Already set in StreamController" and "Any StreamController action": the lists, without Deck Link\'s own action', async () => {
    const lists = await answerOf(await pageOf("keys.0"), { type: "lists", fresh: true }, "lists");
    assert.equal(lists.ok, true);
    assert.deepEqual(lists.set.groups.map((g) => g.title), ["Main"]);
    assert.deepEqual(lists.set.groups[0].items.map((i) => i.where), ["Row 1 · key 1", "Row 2 · key 3", "Dial 1"]);
    assert.equal(lists.set.hidden.own, 1);
    assert.deepEqual(lists.any.groups.map((g) => g.title), ["OS", "Deck", "Stand-in"]);
  });

  await check("a key of a page picked: copied onto Deck Link's deck; the control's settings name StreamController; one line in HubDeck's log", async () => {
    const answer = await pick("keys.0", { kind: "set", source: { device: "", profile: "Main", controller: "Keypad", position: 0, action: RUN_COMMAND } });
    assert.deepEqual([answer.ok, answer.control, answer.index], [true, "key", 0]);
    const settings = host.saved.get("keys.0");
    assert.deepEqual([settings.app, settings.control, settings.index, settings.action, settings.name, settings.plugin, settings.title], [SC, "key", 0, RUN_COMMAND, "Run Command", "OS", "Hello"]);
    assert.equal(settings.from.where, "Row 1 · key 1");
    assert.equal(count(host.logs, /^keys\.0: set to "Run Command" \(OS\), key 1 of the deck "HubDeck \(Deck Link\)" in StreamController\.$/), 1);
    assert.equal(count(sc.logs, /^put Run Command on key 1 of the deck "HubDeck \(Deck Link\)" \(a copy of Row 1 · key 1 of the page Main\)\.$/), 1);
    await host.until(() => host.looks.get("keys.0")?.title === "Run\nCommand", "the control shows the action's name");
  });

  await check("a press: down and up reach the deck in that order, a hold stays held; the page says it went through", async () => {
    const n = sc.events.length;
    host.down("keys.0");
    await sc.until(() => sc.events.length > n, "the push");
    await sleep(300);
    assert.equal(sc.events.length, n + 1, "held: nothing more until the release");
    host.up("keys.0");
    await sc.until(() => sc.events.length > n + 1, "the release");
    assert.deepEqual(sc.events.slice(n), [{ event: "key", index: 0, down: true }, { event: "key", index: 0, down: false }]);
    const s = await state("keys.0");
    assert.match(s.control.last.text, /^StreamController's plugin passed it on to "Run Command" \(key 1 of its deck\)\.$/);
    assert.equal(count(host.logs, /keys\.0: first press went through to StreamController \("Run Command", key 1 of its deck\)\./), 1);
  });

  await check("StreamController draws the key: HubDeck's control shows that picture", async () => {
    const picture = "data:image/jpeg;base64," + readFileSync(join(here, "..", "for-streamcontroller", "io_github_catjak_decklink", "assets", "action.png")).toString("base64");
    sc.order({ do: "image", control: "key", index: 0, image: picture });
    // a key's picture on a key goes as it is (lib/pictures.mjs `fitted`); on a dial it is framed
    await host.until(() => host.looks.get("keys.0")?.image === picture && host.looks.get("keys.0").title === null, "the picture on the control, without a title");
  });

  await check('"Any StreamController action" on HubDeck\'s dial: put on a dial of the deck; turns and pushes pass through', async () => {
    host.show("dial", ACTION, {});
    const answer = await pick("dial", { kind: "any", plugin: "com_example_standin", action: VOLUME });
    assert.deepEqual([answer.ok, answer.control, answer.index], [true, "dial", 0]);
    assert.equal(host.saved.get("dial").from, null);
    const n = sc.events.length;
    host.turn("dial", 3);
    host.turn("dial", -2);
    await host.press("dial", 50);
    await sc.until(() => sc.events.length >= n + 4, "the turns and the push");
    assert.deepEqual(sc.events.slice(n), [
      { event: "dial", index: 0, kind: "turn", ticks: 3 },
      { event: "dial", index: 0, kind: "turn", ticks: -2 },
      { event: "dial", index: 0, kind: "down", ticks: 0 },
      { event: "dial", index: 0, kind: "up", ticks: 0 },
    ]);
    assert.equal(count(host.logs, /^dial: first turn sent to StreamController \("Volume", dial 1 of its deck\)\.$/), 1);
    // an action for keys and dials, picked for a knob (OpenDeck's until now), goes on a dial
    host.show("knobs.0", ACTION, {});
    const knob = await pick("knobs.0", { kind: "any", plugin: "com_core447_DeckPlugin", action: "com_core447_DeckPlugin::ChangePage" });
    assert.deepEqual([knob.ok, knob.control], [true, "dial"]);
  });

  await check("the action's own settings, in HubDeck's page: seen, and changed in StreamController", async () => {
    const p = await pageOf("dial");
    const seen = await answerOf(p, { type: "inspect" }, "inspector");
    assert.equal(seen.ok, true);
    assert.deepEqual(seen.actions[0].fields.map((f) => f.key), ["step"]);
    const changed = await answerOf(p, { type: "configure", number: 0, values: { step: 6 } }, "inspector");
    assert.deepEqual([changed.ok, changed.saved, changed.actions[0].settings.step], [true, true, 6]);
    assert.equal(json(join(scratch, "sc-page.json")).dials["0"].states["0"].actions[0].settings.step, 6, "kept in the deck's page");
  });

  await check("a key of the deck set to HubDeck's action runs a HubDeck control (StreamController to HubDeck); one that would press itself is refused with one line", async () => {
    // key 7 of the deck runs HubDeck's keys.1; HubDeck's keys.8 presses that key
    sc.order({ do: "own", index: 6, settings: { profile: api.desk, control: "keys.1" } });
    // key 6 of the deck runs HubDeck's keys.7, and keys.7 presses key 6: round for ever, unless refused
    sc.order({ do: "own", index: 5, settings: { profile: api.desk, control: "keys.7" } });
    await host.until(() => [...host.pluginLog, ...host.logs].some((l) => /StreamController's deck has 5 actions/.test(l)), "the deck's list with both keys");
    bind("keys.8", { app: SC, control: "key", index: 6, action: OWN_ACTION, name: "HubDeck action", plugin: "Deck Link", title: "", from: null });
    bind("keys.7", { app: SC, control: "key", index: 5, action: OWN_ACTION, name: "HubDeck action", plugin: "Deck Link", title: "", from: null });
    const runs = api.runs.length;
    await host.press("keys.8", 120);
    await sc.until(() => api.runs.length >= runs + 2, "HubDeck's keys.1 run, down and up");
    assert.deepEqual(api.runs.slice(runs).map((r) => [r.control, r.kind]), [["keys.1", "down"], ["keys.1", "up"]]);
    const alerts = sc.alerts.length;
    for (let i = 0; i < 3; i++) await host.press("keys.7", 60);
    await sc.until(() => sc.alerts.length >= alerts + 3, "the key shows it was not run, each time");
    await sleep(200);
    assert.deepEqual(api.runs.slice(runs + 2), [], "HubDeck's keys.7 not run");
    assert.equal(count(sc.logs, /^Key 6 of the deck: keys\.7 of profile .* is HubDeck's Deck Link action, which would press this deck again; not run\.$/), 1, sc.logs.join(" | "));
  });

  await check("StreamController quits: HubDeck's controls say so, a press is not run (one line); it comes back and links by itself, its deck as it was", async () => {
    await sc.quit();
    assert.ok(!existsSync(join(scHalf, "status.json")), "its status file goes with it");
    await host.until(() => /StreamController's Deck Link plugin went away/.test(host.logs.join("\n")), "HubDeck's side notices");
    await host.until(() => host.looks.get("keys.0")?.title === "Not\nlinked", "the control says it");
    await host.press("keys.0");
    await host.press("keys.0");
    const notRun = () => count(host.logs, /keys\.0: not run: StreamController's Deck Link plugin is not linked/);
    await host.until(notRun, "the line in HubDeck's log");
    await sleep(100);
    assert.equal(notRun(), 1);
    rmSync(join(proc, "4243"), { recursive: true });
    assert.equal((await refreshed("not-running")).status.code, "not-running");
    sc.start();
    await linked();
    await host.until(() => host.looks.get("keys.0")?.title === "Run\nCommand", "the control shows its action again");
    const n = sc.events.length;
    await host.press("keys.0");
    await sc.until(() => sc.events.length >= n + 2, "the press after it came back");
  });

  await check("HubDeck's plugin stops while a key is held (HubDeck quits): the key is let go with one line; StreamController's side links again by itself", async () => {
    const n = sc.events.length;
    host.down("keys.0");
    await sc.until(() => sc.events.length > n, "the push");
    host.crash();
    await sc.until(() => sc.events.length > n + 1, "the key let go");
    assert.deepEqual(sc.events.at(-1), { event: "key", index: 0, down: false });
    assert.equal(count(sc.logs, /^let go of Key 1: HubDeck went away while they were held\.$/), 1);
    await sc.until(() => /the link to HubDeck's Deck Link plugin closed; trying again\./.test(sc.logs.join("\n")), "StreamController's side notices");
    await host.until(() => host.child, "HubDeck starts its plugin again", 5000);
    await sc.until(() => count(sc.logs, /linked to HubDeck's Deck Link plugin/) >= 3, "linked again", 8000);
    readLink();
    await deckKnown();
    await host.until(() => host.looks.get("keys.0")?.title === "Run\nCommand", "the control shows its action again");
  });

  await check("StreamController first, HubDeck later on another port: both come back by themselves and a StreamController key runs HubDeck's control again", async () => {
    host.hold();
    await api.stop();
    await sc.until(() => /the link to HubDeck's Deck Link plugin closed/.test(sc.logs.slice(-4).join("\n")), "StreamController's side notices");
    await sleep(600);
    await api.restart();
    host.resume();
    await sc.until(() => count(sc.logs, /linked to HubDeck's Deck Link plugin/) >= 4, "linked again", 8000);
    readLink();
    await deckKnown();
    const runs = api.runs.length;
    await host.press("keys.8", 60);
    await sc.until(() => api.runs.length >= runs + 2, "HubDeck's keys.1 run on HubDeck's new port");
    assert.equal(count(sc.logs, /HubDeck is not running/), 0, "HubDeck's new port is read at the first press, without a word");
  });

  await check("OpenDeck's controls are untouched: a control without `app` is OpenDeck's and says OpenDeck is missing", async () => {
    const o = await state("keys.3", "opendeck");
    assert.equal(o.status.code, "no-opendeck");
    assert.equal(o.control?.settings && Object.keys(o.control.settings).length, 0);
    assert.equal(host.looks.get("keys.3").title, "Pick an\naction");
    const s = await state("keys.3");
    assert.equal(s.control, null, "StreamController's side does not take a control that is not its own");
    // HubDeck's window can open the page of keys.3 with the settings of the control selected before it (keys.0's)
    const p = await pageOf("keys.3");
    const stale = await answerOf(p, { type: "state", fresh: true, settings: host.saved.get("keys.0"), controller: "Keypad" }, "state");
    assert.equal(stale.control, null, "a page's settings do not make another app's control StreamController's");
    const own = await answerOf(p, { type: "state", fresh: true, settings: host.saved.get("keys.0"), controller: "Keypad" }, "state", "opendeck");
    assert.deepEqual(own.control.settings, {}, "the settings HubDeck gave the control are the ones that count");
    const n = sc.events.length;
    await host.press("keys.3");
    await sleep(300);
    assert.equal(sc.events.length, n, "pressing it presses nothing in StreamController");
  });

  await check("no token in any log or status file", async () => {
    const texts = [host.pluginLog, host.logs, sc.all].map((l) => l.join("\n"));
    texts.push(readFileSync(join(installed, "status.json"), "utf8"), readFileSync(join(scHalf, "status.json"), "utf8"), readFileSync(join(scratch, "sc-kept.json"), "utf8"));
    for (const token of [...tokens, host.token, api.token]) for (const text of texts) assert.ok(!text.includes(token), "a token in a log");
    assert.ok(tokens.size >= 3, "tokens of three runs of HubDeck's plugin were looked for");
  });

  console.log(`\nAll ${step} StreamController checks passed.`);
} catch (e) {
  console.error(`\nnot ok ${step}:`, e);
  console.error("\nStreamController's plugin's log:\n" + sc.all.map((l) => "  " + l).join("\n"));
  console.error("\nHubDeck's plugin's log:\n" + [...(host?.pluginLog ?? []), ...(host?.logs ?? [])].map((l) => "  " + l).join("\n"));
  process.exitCode = 1;
} finally {
  for (const p of pages.values()) await p.close().catch(() => {});
  await sc.quit();
  await host?.stop();
  await api.stop();
  rmSync(scratch, { recursive: true, force: true });
}
