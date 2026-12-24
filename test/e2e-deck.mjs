// End-to-end test of HubDeck's controls running OpenDeck's actions: both real plugin processes, the
// OpenDeck one started as OpenDeck starts it and given OpenDeck's files and window as far as it
// uses them (fake-opendeck.mjs), the HubDeck one started as HubDeck starts a Stream Deck-format
// plugin, with its settings page's connection (fake-hubdeck.mjs `FakePluginHost`, `FakePage`), and
// HubDeck's local API beside them (`FakeHubDeck`). Run with `npm test`.

import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, connect } from "node:net";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";

import { ACTION_UUID, FakeOpenDeck, PLUGIN_UUID, STANDIN_PLUGIN, furnishConfig, said } from "./fake-opendeck.mjs";
import { FakeHubDeck, FakePluginHost, TINY_PNG, placeOf } from "./fake-hubdeck.mjs";
import { LinkServer } from "../for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin/lib/link.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sdSource = join(here, "..", "for-opendeck", PLUGIN_UUID);
const HD = "io.github.catjak.decklink.for-hubdeck";
const hdSource = join(here, "..", "for-hubdeck", `${HD}.sdPlugin`);
/** Deck Link's action in HubDeck, as HubDeck names it in a profile. */
const ACTION = `${HD}/${HD}.opendeck`;
const LAMP = "com.example.standin.lamp";
const VOLUME = "com.example.standin.volume";

const scratch = mkdtempSync(join(tmpdir(), "decklink-deck-"));
const data = join(scratch, "hubdeck");
const plugins = join(data, "plugins");
const installed = join(plugins, `${HD}.sdPlugin`);
const linkFolder = join(data, "deck-link");
const linkFile = join(linkFolder, "link.json");
const config = join(scratch, "opendeck");
const half = join(config, "plugins", PLUGIN_UUID);
const proc = join(scratch, "proc");
const quiet = !process.env.VERBOSE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const notRuntime = (src) => !/(link\.json|debug\.txt|status\.json)$/.test(src);

let step = 0;
async function check(name, fn) {
  step++;
  console.log(`- ${name}`);
  await fn();
  console.log(`ok ${step} - ${name}`);
}

/** The picture inside a picture fitted to a HubDeck screen (an SVG around OpenDeck's JPEG). */
function inner(image) {
  if (typeof image !== "string" || !image.startsWith("data:image/svg+xml;base64,")) return null;
  const svg = Buffer.from(image.slice("data:image/svg+xml;base64,".length), "base64").toString();
  return /xlink:href="([^"]+)"/.exec(svg)?.[1] ?? null;
}
/** Whether a picture is the sign of a press that went nowhere. */
const isAlert = (image) => typeof image === "string" && image.startsWith("data:image/svg+xml;base64,") && Buffer.from(image.split(",")[1], "base64").toString().includes("#f2b36b") && !inner(image);

mkdirSync(proc);
mkdirSync(plugins, { recursive: true });
cpSync(hdSource, installed, { recursive: true, filter: notRuntime });

const api = await new FakeHubDeck({ folder: data }).start();
// StreamController's data folder: an empty one here (test/e2e-sc.mjs is about StreamController)
const scData = join(dirname(proc), "streamcontroller");
mkdirSync(scData);
const hdEnv = { DECKLINK_OPENDECK_FOLDER: config, DECKLINK_STREAMCONTROLLER_FOLDER: scData, DECKLINK_PROC: proc, DECKLINK_DEBUG: "1", DECKLINK_SETTLE_MS: "0", DECKLINK_RUN_SWITCH_MS: "0" };
const odEnv = { DECKLINK_HUBDECK_FOLDER: data, DECKLINK_OPENDECK_FOLDER: config, DECKLINK_DEBUG: "1", DECKLINK_WATCH_MS: "300", DECKLINK_LINK_MS: "200" };
let od = null;
let host = null;
let page = null;
/** OpenDeck keeps a plugin's global settings from one start to the next */
let kept = {};
/** every link token seen, to check that none is ever logged */
const tokens = new Set();
const readLink = () => {
  const link = json(linkFile);
  if (link.token) tokens.add(link.token);
  return link;
};
const odLog = () => od.pluginLog.join("\n");
const count = (lines, re) => lines.filter((l) => re.test(l)).length;
/** Key and dial events OpenDeck sent the action at a place of Deck Link's deck since `n`. */
const events = (n, where) => od.otherEvents.slice(n).filter((e) => e.where === where && /^(key|dial)/.test(e.event));
/** The id Deck Link's deck has in OpenDeck now. */
const dev = () => [...od.devices.keys()].find((id) => id.startsWith("vd-hubdeck"));
const deckFile = (id = dev()) => json(join(config, "profiles", id, "Default.json"));
const ownDecks = () => readdirSync(join(config, "profiles"), { withFileTypes: true }).filter((e) => e.isDirectory() && e.name.startsWith("vd-")).map((e) => e.name).sort();

async function startOpenDeck(env = {}) {
  od = await new FakeOpenDeck({ quiet, config }).start();
  od.global = kept;
  od.spawnPlugin({ folder: half, env: { ...odEnv, ...env } });
}
async function stopOpenDeck() {
  kept = od.global;
  await od.stop();
  // so that `linked` does not take what the page was told before for what it is told next
  await host.until(() => !page.last("state").linked, "the page told that OpenDeck went away");
}
async function linked() {
  await od.until(() => /linked to HubDeck's Deck Link plugin/.test(odLog()), "the link, from OpenDeck's side", 6000);
  await host.until(() => page.last("state")?.status.code.startsWith("linked") && page.last("state").slotsKnown, "the page told that it is linked");
  readLink();
}

/** A HubDeck control set to Deck Link's action: on the deck, and in the profile HubDeck's API gives. */
function bind(context, settings = {}) {
  host.show(context, ACTION, settings);
  api.profiles.get(api.desk).controls[context] = { action: ACTION, params: settings, look: {} };
}
/** HubDeck stored what the plugin saved for a control: its API gives it from now on. */
function stored(context) {
  api.profiles.get(api.desk).controls[context] = { action: ACTION, params: host.saved.get(context), look: {} };
  return host.saved.get(context);
}
/** Select a control in HubDeck's window: its settings page opens and asks for the state, as pi/pi.js does. */
async function openPage(context) {
  const p = await host.openPage(context);
  await p.ask({ type: "state", fresh: true, settings: p.settings, controller: placeOf(context).controller }, "state");
  return p;
}
/** Press Refresh in the page: the state looked at anew. */
const refresh = (p = page) => p.ask({ type: "state", fresh: true, settings: p.settings, controller: placeOf(p.context).controller }, "state");
/**
 * Press Refresh until the page says `code` (with a text like `text`): a press is answered by a look at
 * OpenDeck's side that is under way already, if there is one, and that may have begun before what the
 * test just changed.
 */
async function refreshed(code, text = /./) {
  const end = Date.now() + 5000;
  let state = await refresh();
  while (!(state.status.code === code && text.test(state.status.text)) && Date.now() < end) state = await refresh();
  return state;
}
/** Pick in a control's settings page; HubDeck stores the settings the plugin saves. */
async function pick(context, what) {
  const p = context === page.context ? page : await openPage(context);
  const answer = await p.ask({ type: "pick", ...what }, "picked", 16000);
  if (answer.ok) stored(context);
  if (p !== page) await p.close();
  return answer;
}
const fromSet = (position, action, extra = {}) => ({ kind: "set", source: { device: "sd-TEST", profile: "Default", controller: "Keypad", position, action, ...extra } });

/**
 * The OpenDeck plugin alone, with this test at the other end of its link in place of HubDeck's
 * plugin: `ask` sends what a HubDeck half would and gives the answer as it comes over the link,
 * `got` holds everything the plugin sent. Each has an OpenDeck config folder of its own.
 */
let alone = null;
async function aloneWith(name, prepare = () => {}, env = {}) {
  const folder = join(scratch, name);
  const at = (alone = { config: join(folder, "opendeck"), data: join(folder, "hubdeck"), got: [], kept: {} });
  const plugin = furnishConfig(at.config, { source: sdSource });
  mkdirSync(join(at.data, "plugins", `${HD}.sdPlugin`), { recursive: true });
  writeFileSync(join(at.data, "plugins", `${HD}.sdPlugin`, "manifest.json"), JSON.stringify({ UUID: HD, Actions: [] }));
  mkdirSync(join(at.data, "deck-link"));
  prepare(at);
  at.link = await new LinkServer({ folder: join(at.data, "deck-link") }).start();
  at.link.on("message", (m) => at.got.push(m));
  at.start = async () => {
    at.od = await new FakeOpenDeck({ quiet, config: at.config }).start();
    at.od.global = at.kept;
    at.od.spawnPlugin({ folder: plugin, env: { DECKLINK_HUBDECK_FOLDER: at.data, DECKLINK_OPENDECK_FOLDER: at.config, DECKLINK_DEBUG: "1", DECKLINK_LINK_MS: "200", ...env } });
    const n = at.got.length;
    await at.od.until(() => at.got.slice(n).some((m) => m.type === "slots"), "the link and the deck's list");
  };
  at.stop = async () => {
    at.kept = at.od.global;
    await at.od.stop();
  };
  at.end = async () => {
    alone = null;
    await at.od?.stop();
    await at.link.close();
  };
  let id = 0;
  at.ask = async (message, answer) => {
    at.link.send({ ...message, id: ++id });
    const mine = id;
    await at.od.until(() => at.got.some((m) => m.type === answer && m.id === mine), `${answer} for ${JSON.stringify(message).slice(0, 80)}`, 16000);
    return at.got.find((m) => m.type === answer && m.id === mine);
  };
  /** Pick a key of the Stream Deck "sd-TEST". */
  at.pick = (position, action, extra = {}) => at.ask({ type: "place", ...fromSet(position, action), ...extra }, "placed");
  at.dev = () => [...at.od.devices.keys()].find((d) => d.startsWith("vd-hubdeck"));
  at.file = (profile, device = at.dev()) => json(join(at.config, "profiles", device, `${profile}.json`));
  at.last = (type) => at.got.findLast((m) => m.type === type);
  at.events = (n, where) => at.od.otherEvents.slice(n).filter((e) => e.where === `${at.dev()}.${where}` && /^(key|dial)/.test(e.event));
  await at.start();
  return at;
}

/** Checks of lib/deck.mjs (the OpenDeck half) by itself. */
async function openDeckHalfAlone() {
  const red = `data:image/png;base64,${TINY_PNG}`;

  await check("Deck Link's deck with a second profile shown: a pick takes every profile, their pictures and the shown one along, goes on Default, and says why it does not run yet", async () => {
    const a = await aloneWith("profiles", ({ config: c }) => {
      const file = join(c, "profiles", "sd-TEST", "Default.json");
      const profile = json(file);
      profile.keys[0].states[0].image_override = "0-user.png";
      writeFileSync(file, JSON.stringify(profile));
      mkdirSync(join(c, "images", "sd-TEST", "Default", "Keypad.0.0"), { recursive: true });
      writeFileSync(join(c, "images", "sd-TEST", "Default", "Keypad.0.0", "0-user.png"), Buffer.from(TINY_PNG, "base64"));
    });
    const picture = (profile, context, name) => join(a.config, "images", a.dev(), ...profile.split("/"), context, name);
    assert.deepEqual([(await a.pick(0, LAMP)).index, a.dev()], [0, "vd-hubdeck-2"]);
    assert.ok(existsSync(picture("Default", "Keypad.0.0", "0-user.png")), "the copy has the key's own picture");
    // the owner makes a second profile of the deck in OpenDeck's window, in a folder, and puts two actions on it
    a.od.selectProfile(a.dev(), "Fun/Games");
    a.od.place({ device: a.dev(), position: 1, name: "Scene" });
    a.od.slots.get(`${a.dev()}.Keypad.1`).json = { ...a.file("Fun/Games").keys[1], settings: { scene: 2 }, states: [{ ...a.file("Fun/Games").keys[1].states[0], image: red }] };
    a.od.place({ device: a.dev(), controller: "Encoder", position: 3, name: "Zoom" });
    await a.od.until(() => a.last("slots").slots.length === 3, () => JSON.stringify(a.last("slots")));
    assert.deepEqual(a.last("slots").slots.map((s) => [s.control, s.index, s.name, s.made]).sort(), [["dial", 3, "Zoom", false], ["key", 0, "Lamp", true], ["key", 1, "Scene", false]]);
    assert.equal(a.last("slots").slots.find((s) => s.name === "Lamp").summary, 'Runs once the profile "Default" is chosen in OpenDeck, which shows "Fun/Games"');
    a.link.send({ type: "key", index: 0, down: true });
    a.link.send({ type: "key", index: 0, down: false });
    await a.od.until(() => a.last("pressed"), "what became of the press");
    assert.deepEqual([a.last("pressed").ok, a.last("pressed").why], [false, '"Lamp" does not run now: it is on the profile "Default" of the deck "HubDeck (Deck Link)", and OpenDeck shows the profile "Fun/Games" of that deck. It runs once you choose "Default" for that deck in OpenDeck\'s window.']);
    const inspector = await a.ask({ type: "inspect", control: "key", index: 0 }, "inspector");
    assert.deepEqual([inspector.ok, inspector.problem], [false, "elsewhere"]);

    // two picks: with the second one, the files of the deck the first one left are taken away
    for (const [what, index] of [[{ kind: "set", ...fromSet(3, VOLUME) }, 2], [{ kind: "any", plugin: STANDIN_PLUGIN, action: LAMP }, 3]]) {
      const [first, second] = [a.file("Default"), a.file("Fun/Games")];
      const answer = await a.ask({ type: "place", ...what }, "placed");
      assert.deepEqual([answer.ok, answer.index, answer.slot.index], [true, index, index], "a place that is free on both profiles");
      assert.match(answer.note, /^"(Volume|Lamp)" does not run yet: it is on the profile "Default" .* and OpenDeck shows the profile "Fun\/Games" of that deck\./);
      assert.deepEqual([a.od.profiles(a.dev()).sort(), a.od.shown(a.dev())], [["Default", "Fun/Games"], "Fun/Games"]);
      const added = a.file("Default");
      assert.equal(added.keys[index].action.uuid, answer.slot.action);
      assert.deepEqual({ ...added, keys: added.keys.with(index, null) }, first, "the rest of the first profile as it was");
      assert.deepEqual(a.file("Fun/Games"), second, "the second profile as it was");
      assert.deepEqual([first.keys[0].states[0].image_override, second.keys[1].states[0].image, second.keys[1].settings], ["0-user.png", "0.png", { scene: 2 }]);
      assert.deepEqual([picture("Default", "Keypad.0.0", "0-user.png"), picture("Fun/Games", "Keypad.1.0", "0.png")].map((f) => readFileSync(f, "base64")), [TINY_PNG, TINY_PNG], "their pictures too");
    }
    assert.deepEqual([a.dev(), readdirSync(join(a.config, "profiles")).filter((f) => f.startsWith("vd-")).sort()], ["vd-hubdeck-4", ["vd-hubdeck-3", "vd-hubdeck-3.json", "vd-hubdeck-4", "vd-hubdeck-4.json"]]);

    // the key picked first is known though its profile is not the shown one
    const again = await a.pick(0, LAMP);
    assert.deepEqual([again.reused, again.index, again.slot.name, /does not run yet/.test(again.note)], [true, 0, "Lamp", true]);
    const updated = await a.pick(0, LAMP, { again: { control: "key", index: 0 } });
    assert.deepEqual([updated.ok, updated.index, a.file("Default").keys[0].settings, a.od.shown(a.dev())], [true, 0, { room: "desk" }, "Fun/Games"]);
    // the owner puts an action on the second profile where the first has a copy, of the same kind: a
    // control set to the copy does not run that one instead, and says why
    a.od.place({ device: a.dev(), position: 0, name: "Lamp", settings: { room: "another" } });
    a.od.place({ device: a.dev(), position: 2, name: "Scene" });
    await sleep(700);
    assert.deepEqual(a.last("slots").slots.filter((s) => s.elsewhere).map((s) => [s.index, s.name, s.made]), [[0, "Lamp", true], [2, "Volume", true], [3, "Lamp", true]]);
    for (const index of [0, 2, 3]) {
      const [events, answers] = [a.od.otherEvents.length, a.got.length];
      for (const down of [true, false]) a.link.send({ type: "key", index, down });
      await a.od.until(() => a.got.slice(answers).some((m) => m.type === "pressed"), "what became of the press");
      assert.deepEqual([a.last("pressed").index, a.last("pressed").ok, / does not run now: it is on the profile "Default" /.test(a.last("pressed").why)], [index, false, true]);
      await sleep(100);
      assert.deepEqual(a.od.otherEvents.slice(events), [], "nothing ran");
    }
    a.link.send({ type: "key", index: 1, down: true });
    a.link.send({ type: "key", index: 1, down: false });
    await a.od.until(() => a.last("pressed").index === 1, "a press of the owner's own action there");
    assert.equal(a.last("pressed").ok, true);
    // the owner chooses Default: everything picked runs, each control its own copy, and a pick has nothing to add
    a.od.selectProfile(a.dev(), "Default");
    await a.od.until(() => a.last("slots").profile === "Default" && a.last("slots").slots.every((s) => !/^Runs once/.test(s.summary)), "the deck's list");
    const seen = a.od.otherEvents.length;
    for (const index of [0, 2, 3]) for (const down of [true, false]) a.link.send({ type: "key", index, down });
    await a.od.until(() => a.od.otherEvents.slice(seen).filter((e) => e.event === "keyUp").length === 3, "three presses");
    assert.deepEqual(a.od.otherEvents.slice(seen).filter((e) => e.event === "keyDown").map((e) => [e.where, e.name, e.settings]), [
      [`${a.dev()}.Keypad.0`, "Lamp", { room: "desk" }],
      [`${a.dev()}.Keypad.2`, "Volume", a.file("Default").keys[2].settings],
      [`${a.dev()}.Keypad.3`, "Lamp", {}],
    ]);
    assert.equal((await a.pick(0, LAMP)).note, undefined);
    assert.deepEqual(a.od.dropped, []);
    await a.end();
  });

  await check("Deck Link's deck cannot be put back changed: it comes back as it was, with all its profiles, and the next pick goes through", async () => {
    const a = await aloneWith("half-way");
    await a.pick(0, LAMP);
    a.od.selectProfile(a.dev(), "Games");
    a.od.place({ device: a.dev(), position: 1, name: "Scene" });
    const was = [a.dev(), JSON.stringify([a.file("Default"), a.file("Games")]), JSON.stringify(a.od.global)];
    a.od.refusesNew = true;
    const answer = await a.pick(3, VOLUME);
    assert.deepEqual([answer.ok, answer.problem, answer.message], [false, "opendeck", "OpenDeck did not take Deck Link's changed deck; the deck is as it was."]);
    await a.od.until(() => a.dev() === was[0], "the deck back");
    assert.deepEqual([JSON.stringify([a.file("Default"), a.file("Games")]), JSON.stringify(a.od.global)], was.slice(1));
    a.od.refusesNew = false;
    assert.equal((await a.pick(0, LAMP)).reused, true, "the copy made before is still known");
    // a second profile with more keys than the first: the deck is made for the larger one, and nothing is cut off
    for (let i = 0; i < 24; i++) if (i !== 1) a.od.place({ device: a.dev(), position: i, name: `Scene ${i}` });
    assert.deepEqual([(await a.pick(3, VOLUME)).index, a.od.devices.get(a.dev()).rows], [24, 4]);
    assert.deepEqual([a.file("Games").keys.filter(Boolean).length, a.file("Default").keys.filter(Boolean).map((k) => k.action.name)], [24, ["Lamp", "Volume"]]);
    await a.end();
  });

  await check("Deck Link's deck, its first profile renamed in OpenDeck's window: picks go on with the renamed one; an older deck with a profile that is only there is not thrown away", async () => {
    const a = await aloneWith("renamed", (at) => {
      // as 0.4.1 left it: the deck before the one in use had a profile that was not taken along
      for (const [id, profiles] of [["vd-hubdeck-6", ["Default", "Lost"]], ["vd-hubdeck-7", ["Default"]]]) {
        mkdirSync(join(at.config, "profiles", id), { recursive: true });
        for (const p of profiles) writeFileSync(join(at.config, "profiles", id, `${p}.json`), JSON.stringify({ keys: [], sliders: [], infobars: [] }));
      }
      at.kept = { deck: { id: "vd-hubdeck-7", previous: "vd-hubdeck-6" }, made: {} };
    });
    await a.pick(0, LAMP);
    assert.equal(a.dev(), "vd-hubdeck-8");
    assert.ok(existsSync(join(a.config, "profiles", "vd-hubdeck-6", "Lost.json")), "kept: nothing else has that profile");
    a.od.selectProfile(a.dev(), "Games");
    renameSync(join(a.config, "profiles", a.dev(), "Default.json"), join(a.config, "profiles", a.dev(), "Main.json"));
    a.od.selectProfile(a.dev(), "Main");
    const answer = await a.pick(3, VOLUME);
    assert.deepEqual([answer.ok, answer.index, answer.note], [true, 1, undefined]);
    assert.deepEqual([a.od.profiles(a.dev()).sort(), a.file("Main").keys.filter(Boolean).map((k) => k.action.name)], [["Games", "Main"], ["Lamp", "Volume"]]);
    a.od.selectProfile(a.dev(), "Games");
    assert.equal((await a.pick(0, LAMP)).reused, true);
    assert.equal((await a.ask({ type: "place", kind: "any", plugin: STANDIN_PLUGIN, action: LAMP }, "placed")).index, 2);
    assert.equal(a.file("Main").keys.filter(Boolean).length, 3, "also while another one is shown");
    await a.end();
  });

  await check("a key edited less than 30 s before it is picked: its copy has the settings OpenDeck has now, not those in the file; when OpenDeck's window holds them, the answer says what to do", async () => {
    const a = await aloneWith("just-edited", ({ config: c }) => {
      const file = join(c, "profiles", "sd-TEST", "Default.json");
      const profile = json(file);
      const child = (index) => ({ ...profile.keys[0], context: `Keypad.4.${index}`, settings: { step: index } });
      profile.keys[4] = { ...profile.keys[3], context: "Keypad.4.0", action: { ...profile.keys[3].action, name: "Multi Action", uuid: "opendeck.multiaction", plugin: "opendeck" }, children: [child(1), child(3)] };
      writeFileSync(file, JSON.stringify(profile));
    });
    const key = "sd-TEST.Default.Keypad.0.0";
    a.od.unsaved.set(key, { room: "attic" });
    const answer = await a.pick(0, LAMP);
    assert.deepEqual([answer.ok, answer.note, a.file("Default").keys[0].settings], [true, undefined, { room: "attic" }]);
    await a.od.until(() => !a.od.pageSockets.size, "the page's place left to OpenDeck's window");
    // a multi action: the settings of the actions in it are their own
    a.od.unsaved.set("sd-TEST.Default.Keypad.4.3", { step: "now" });
    const multi = await a.pick(4, "opendeck.multiaction");
    assert.deepEqual([multi.ok, a.file("Default").keys[multi.index].children.map((c) => c.settings)], [true, [{ step: 1 }, { step: "now" }]]);
    // OpenDeck's window shows that key's profile, so it holds its settings page
    a.od.windowShows = "sd-TEST";
    a.od.unsaved.set(key, { room: "cellar" });
    const again = { again: { control: "key", index: 0 } };
    const held = await a.pick(0, LAMP, again);
    assert.deepEqual([held.ok, a.file("Default").keys[0].settings], [true, { room: "desk" }], "as OpenDeck last saved them");
    assert.equal(held.note, 'OpenDeck\'s own window has the settings of key 1 of Test deck open, so this copy has them as OpenDeck last saved them, which it does every 30 seconds. If you changed that key just now, wait half a minute and use "Update from the original".');
    // half a minute later
    const file = join(a.config, "profiles", "sd-TEST", "Default.json");
    const profile = json(file);
    profile.keys[0].settings = a.od.unsaved.get(key);
    writeFileSync(file, JSON.stringify(profile));
    await a.pick(0, LAMP, again);
    assert.deepEqual(a.file("Default").keys[0].settings, { room: "cellar" });
    // a deck that is not connected: OpenDeck saved it when it went, and has nothing to say
    const asked = a.od.pagesAsked.length;
    a.od.send({ event: "deviceDidDisconnect", device: "sd-TEST" });
    assert.deepEqual([(await a.pick(1, LAMP, { source: { device: "sd-TEST", profile: "Games", controller: "Keypad", position: 1, action: LAMP } })).note, a.od.pagesAsked.length], [undefined, asked]);
    await a.end();
  });

  await check("OpenDeck first sends a settings page what it kept for it, old settings among it: the last ones count, for a copy and for the action's own page", async () => {
    const a = await aloneWith("kept-for-the-page");
    const earlier = [{ room: "one" }, { room: "two" }];
    a.od.pageQueues.set("sd-TEST.Default.Keypad.0.0", earlier);
    assert.equal((await a.pick(0, LAMP)).ok, true);
    assert.deepEqual(a.file("Default").keys[0].settings, { room: "desk" });
    a.od.pageQueues.set(`${a.dev()}.Default.Keypad.0.0`, earlier);
    const inspector = await a.ask({ type: "inspect", control: "key", index: 0 }, "inspector");
    assert.deepEqual(inspector.actionInfo.payload.settings, { room: "desk" });
    await a.od.until(() => !a.od.pageSockets.size, "the page's place left to OpenDeck's window");
    assert.equal(a.od.pageQueues.size, 0);
    await a.end();
  });
}

try {
  host = new FakePluginHost({ folder: installed, quiet, restartMs: 600, env: hdEnv });
  bind("keys.0");
  await host.start();

  await check("HubDeck starts the plugin as a Stream Deck-format plugin: it registers with HubDeck's token and says so in HubDeck's log", async () => {
    assert.equal(host.uuid, HD, "the manifest's UUID is the plugin's id in HubDeck");
    assert.ok(host.supported, "its OS list names what HubDeck calls itself");
    await host.until(() => host.logs.some((l) => /^Deck Link 0\.4\.2 started \(Node v[\d.]+\); OpenDeck's Deck Link plugin links on port \d+, StreamController's on port \d+\.$/.test(l)), "the line of its start in HubDeck's log");
    await host.until(() => host.looks.get("keys.0")?.title === "Pick an\naction", "a control with nothing picked says so");
    assert.equal(host.looks.get("keys.0").image, null, "with the plugin's own picture");
    const status = json(join(installed, "status.json"));
    assert.deepEqual([status.version, status.problem, status.pid], ["0.4.2", null, host.child.pid]);
  });

  await check("the link file: next to HubDeck's plugins folder, not in the folder HubDeck serves; for this user only; the port and the token", async () => {
    assert.equal(statSync(linkFile).mode & 0o777, 0o600);
    assert.equal(statSync(linkFolder).mode & 0o777, 0o700);
    assert.ok(!existsSync(join(installed, "link.json")));
    const link = readLink();
    assert.deepEqual(Object.keys(link).sort(), ["pid", "port", "token", "version"]);
    assert.ok(link.token.length >= 32);
    assert.ok(!readFileSync(join(installed, "status.json"), "utf8").includes(link.token));
  });

  await check("the settings page, OpenDeck not on this computer: the message says so and where it looked; one line in the log", async () => {
    page = await openPage("keys.0");
    const state = page.last("state");
    assert.deepEqual([state.linked, state.status.code, state.status.level], [false, "no-opendeck", "bad"]);
    assert.match(state.status.text, /^OpenDeck was not found on this computer\. Install OpenDeck and Deck Link's OpenDeck plugin, start OpenDeck, then press Refresh\.$/);
    assert.ok(state.status.more[0].includes(join(config, "plugins")));
    assert.equal(state.control.standing.code, "nothing");
    assert.deepEqual(state.control.settings, {});
    assert.match(state.chain[0].text, /^HubDeck started Deck Link's plugin \(0\.4\.2, Node v/);
    assert.equal(state.chain[0].ok, true);
    assert.ok(state.chain.some((c) => c.ok === false && /not installed in OpenDeck/.test(c.text)));
    assert.ok(state.chain.some((c) => /^Last press: No press since HubDeck started\.$/.test(c.text)));
    await refresh();
    await refresh();
    assert.equal(count(host.logs, /OpenDeck was not found on this computer/), 1, "said once, however often it is looked at");
  });

  await check("HubDeck's `run` switch: the page is told how it stands; switched off, one line in HubDeck's log, and one when it is on again", async () => {
    const said = (re) => count(host.logs, re);
    const off = /HubDeck's switch "Let other programs run your controls and actions" is off: keys of OpenDeck and StreamController set to "HubDeck action" do nothing until it is on \(HubDeck's Settings > Plugins, under Advanced/;
    assert.deepEqual(await page.ask({ type: "run" }, "run"), { type: "run", run: "on" });
    assert.equal(said(off), 0, "nothing said while it is on");
    api.mode = "off";
    await sleep(60);
    assert.deepEqual(await page.ask({ type: "run" }, "run"), { type: "run", run: "off" });
    assert.deepEqual(await page.ask({ type: "run" }, "run"), { type: "run", run: "off" });
    await host.until(() => said(off) === 1, "the line in HubDeck's log");
    await sleep(60);
    assert.deepEqual(await page.ask({ type: "run" }, "run"), { type: "run", run: "off" });
    assert.equal(said(off), 1, "once, not at every question");
    api.mode = "run";
    await sleep(60);
    assert.deepEqual(await page.ask({ type: "run" }, "run"), { type: "run", run: "on" });
    await host.until(() => said(/is on: keys of OpenDeck and StreamController set to "HubDeck action" run again/) === 1, "the line that it is on again");
    // a HubDeck from before the switch says nothing about it: no note, no line
    api.mode = "no-run";
    await sleep(60);
    assert.deepEqual(await page.ask({ type: "run" }, "run"), { type: "run", run: "on" }, "as last heard");
    api.mode = "run";
    assert.ok(!host.logs.concat(host.pluginLog).some((l) => l.includes(api.token)), "HubDeck's token is in no log");
  });

  await check("OpenDeck there, Deck Link's OpenDeck plugin not installed: the message names the folder to put where", async () => {
    furnishConfig(config, { source: sdSource });
    rmSync(half, { recursive: true });
    const state = await refreshed("half-missing");
    assert.equal(state.status.code, "half-missing");
    assert.equal(state.status.text, `Deck Link's OpenDeck plugin is not installed in OpenDeck. Put the folder ${PLUGIN_UUID} into ${join(config, "plugins")}, restart OpenDeck, then press Refresh.`);
    assert.equal(count(host.logs, /OpenDeck plugin is not installed in OpenDeck/), 1);
  });

  await check("Deck Link 0.3's OpenDeck plugin there: too old, the message says which version is needed", async () => {
    mkdirSync(half);
    writeFileSync(join(half, "manifest.json"), JSON.stringify({ Name: "Deck Link", Version: "0.3.1", Actions: [] }));
    const state = await refreshed("half-old", /0\.3\.1/);
    assert.equal(state.status.code, "half-old");
    assert.match(state.status.text, /is version 0\.3\.1, too old for this one \(0\.4\.2\)\. Replace the folder .* with the one of Deck Link 0\.4\.0 or later, restart OpenDeck, then press Refresh\.$/);
    assert.ok(state.chain.some((c) => c.ok === false && /too old \(0\.3\.1 in /.test(c.text)));
  });

  await check("the right OpenDeck plugin installed, OpenDeck not running, then running without having started it: each said", async () => {
    const logged = host.logs.length;
    furnishConfig(config, { source: sdSource });
    let state = await refreshed("not-running");
    assert.deepEqual([state.status.code, state.status.text], ["not-running", "OpenDeck is not running. Start it, then press Refresh."]);
    assert.ok(state.chain.some((c) => c.ok === true && /is installed in OpenDeck \(0\.4\.2, /.test(c.text)));
    mkdirSync(join(proc, "4242"));
    writeFileSync(join(proc, "4242", "comm"), "opendeck\n");
    state = await refreshed("not-started");
    assert.equal(state.status.code, "not-started");
    assert.match(state.status.text, /^OpenDeck is running, but it has not started Deck Link's plugin\. It needs Node 22 or later/);
    assert.match(state.status.more[0], /logs.plugins.io\.github\.catjak\.decklink\.sdPlugin\.log$/);
    // OpenDeck's plugin runs but looks for HubDeck's somewhere else
    writeFileSync(join(half, "status.json"), JSON.stringify({ version: "0.4.0", pid: process.pid, linked: false, hubdeck: { looked: ["/somewhere/else/plugins"], plugin: null } }));
    state = await refreshed("not-linked");
    assert.equal(state.status.code, "not-linked");
    assert.match(state.status.more[0], /It does not find this plugin: it looked in \/somewhere\/else\/plugins\. If HubDeck keeps its data somewhere else, set "HubDeck's data folder"/);
    rmSync(join(half, "status.json"));
    rmSync(join(proc, "4242"), { recursive: true });
    state = await refreshed("not-running");
    assert.equal(state.status.code, "not-running");
    assert.equal(count(host.logs.slice(logged), /OpenDeck is not running\. Start it/), 2, "said again when it is so again, not at every look");
  });

  await check("a press with nothing picked: a sign on the key for a moment, one line for many presses, and the page says what the press did", async () => {
    const seen = host.received.length;
    for (let i = 0; i < 3; i++) await host.press("keys.0", 20);
    await host.until(() => host.received.slice(seen).some((m) => m.event === "setImage" && m.context === "keys.0" && isAlert(m.payload.image)), "the sign");
    await host.until(() => host.looks.get("keys.0").title === "Pick an\naction" && host.looks.get("keys.0").image === null, "the control as it was, after the sign", 3000);
    assert.equal(count(host.logs, /^keys\.0: not run: Nothing picked yet\.$/), 1, host.logs.join(" | "));
    const last = page.last("state").control.last;
    assert.deepEqual([last.ok, last.text], [false, "not run: Nothing picked yet."]);
    assert.ok(page.last("state").chain.some((c) => c.ok === false && /^Last press: \d\d:\d\d:\d\d: not run: Nothing picked yet\.$/.test(c.text)));
    assert.deepEqual(host.flashes, [], "HubDeck only logs showAlert; the plugin draws the sign itself");
  });

  await check("the same for a control without a screen, a knob or a hold gesture: HubDeck's dial says it for a moment; a control another deck runs shows nothing", async () => {
    host.show("knobs.3", ACTION, {});
    host.show("keys.7:hold", ACTION, {});
    host.label("keys.7:hold", "Lamp");
    host.turn("knobs.3", 1);
    await host.press("keys.7:hold", 20);
    await host.press("run.other/knobs.3", 20, { action: ACTION, settings: {} });
    await host.until(() => host.onDial.length >= 2, "both on the dial");
    assert.deepEqual(host.onDial, [{ context: "knobs.3", words: "Pick an action" }, { context: "keys.7:hold", words: "Lamp Pick an action" }]);
    await sleep(100);
    assert.deepEqual(host.dropped, []);
    await host.until(() => host.logs.includes("run.other/knobs.3: not run: Nothing picked yet."), "the other deck's press in the log all the same");
    for (const context of ["knobs.3", "keys.7:hold"]) host.hide(context);
  });

  await check("OpenDeck starts (HubDeck was first): its plugin finds HubDeck's, adds its deck and links; the page says linked", async () => {
    await startOpenDeck();
    await od.until(() => od.devices.has("vd-hubdeck"), "the deck", 4000);
    const d = od.devices.get("vd-hubdeck");
    assert.deepEqual([d.name, d.rows, d.columns, d.encoders, d.type], ["HubDeck (Deck Link)", 3, 8, 4, 7]);
    await linked();
    const state = page.last("state");
    assert.deepEqual([state.linked, state.status.code, state.status.level, state.status.text, state.place], [true, "linked", "ok", "Linked to OpenDeck 2.14.3.", true]);
    assert.deepEqual([state.deck.id, state.deck.keys, state.deck.dials], ["vd-hubdeck", 24, 4]);
    assert.ok(state.chain.slice(0, 4).every((c) => c.ok === true), JSON.stringify(state.chain));
    assert.match(state.chain[3].text, /^The two plugins are linked \(since \d\d:\d\d:\d\d\)\.$/);
    assert.equal(count(host.logs, /^OpenDeck's Deck Link plugin linked\.$/), 1);
    const status = json(join(half, "status.json"));
    assert.deepEqual([status.version, status.linked, status.hubdeck.plugin], ["0.4.2", true, installed]);
  });

  let lists;
  await check("the page's lists: what is set on the Stream Deck's keys in every profile, and the actions of OpenDeck's plugins, with pictures", async () => {
    lists = await page.ask({ type: "lists", fresh: true }, "lists");
    assert.equal(lists.ok, true);
    assert.deepEqual(lists.set.groups.map((g) => [g.device, g.title, g.place, g.connected, g.shown]), [["sd-TEST", "Test deck", "Default", true, true], ["sd-TEST", "Test deck", "Games", true, false]]);
    assert.deepEqual(
      lists.set.groups[0].items.map((i) => [i.where, i.name, i.plugin, i.title, i.summary]),
      [["Key 1", "Lamp", "Stand-in Plugin", "Desk lamp", "room: desk"], ["Key 4", "Volume", "Stand-in Plugin", "", ""], ["Dial 1", "Volume", "Stand-in Plugin", "", "step: 2"]],
    );
    assert.deepEqual(lists.set.groups[1].items.map((i) => [i.where, i.title, i.summary]), [["Key 2", "Den", "room: den"]]);
    assert.deepEqual(lists.set.hidden, { own: 1, unreadable: 0 }, "a key with Deck Link's own HubDeck action is not offered to HubDeck");
    assert.deepEqual(lists.any.groups.map((g) => [g.title, g.plugin]), [["Home", "Stand-in Plugin"]]);
    assert.deepEqual(
      lists.any.groups[0].items.map((i) => [i.name, i.tooltip, i.plugin, i.action, i.settings, i.controllers.join("+")]),
      [["Lamp", "Switches a lamp", STANDIN_PLUGIN, LAMP, true, "Keypad"], ["Volume", "Turns the volume", STANDIN_PLUGIN, VOLUME, false, "Keypad+Encoder"]],
      "the hidden action and Deck Link's own are left out",
    );
    const items = [...lists.set.groups, ...lists.any.groups].flatMap((g) => g.items);
    assert.ok(items.every((i) => Number.isInteger(i.image) && lists.images[i.image].startsWith("data:image/svg+xml;base64,")), "every item has its picture");
    assert.equal(lists.images.length, 1, "a picture many items show is sent once");
    page.toPlugin({ type: "pageShown", set: 4, any: 2, width: 305 });
    await host.until(() => host.logs.some((l) => /settings page of keys\.0 shown: 4 set in OpenDeck, 2 actions of its plugins listed, 305 px wide/.test(l)), "the page's own line, while debugging is on");
  });

  const streamDeck = () => ["Default", "Games"].map((p) => readFileSync(join(config, "profiles", "sd-TEST", `${p}.json`), "utf8")).join("\n");
  const untouched = streamDeck();

  await check('"Already set in OpenDeck": picking the Stream Deck\'s key 1 puts a copy on Deck Link\'s deck by itself; the control shows its name, where it is from and OpenDeck\'s picture', async () => {
    const answer = await pick("keys.0", fromSet(0, LAMP));
    assert.deepEqual([answer.ok, answer.control, answer.index], [true, "key", 0]);
    assert.equal(dev(), "vd-hubdeck-2", "the deck came back under a new id, which OpenDeck's window reads anew");
    assert.ok(!od.devices.has("vd-hubdeck"));
    const copy = deckFile().keys[0];
    assert.deepEqual([copy.action.uuid, copy.context, copy.settings, copy.states[0].text], [LAMP, "Keypad.0.0", { room: "desk" }, "Desk lamp"]);
    const settings = host.saved.get("keys.0");
    assert.deepEqual(
      [settings.control, settings.index, settings.action, settings.name, settings.plugin, settings.title, settings.from.device, settings.from.profile, settings.from.position, settings.from.deviceName, settings.from.where],
      ["key", 0, LAMP, "Lamp", "Stand-in Plugin", "Desk lamp", "sd-TEST", "Default", 0, "Test deck", "Key 1"],
      "stored in HubDeck's profile",
    );
    await host.until(() => page.last("state").control.standing.code === "ok", "the page's state");
    const control = page.last("state").control;
    assert.equal(control.standing.text, 'Runs "Lamp" on key 1 of the deck "HubDeck (Deck Link)" in OpenDeck.');
    assert.deepEqual([control.slot.name, control.slot.plugin, control.slot.title, control.slot.summary, control.slot.made, control.slot.settings], ["Lamp", "Stand-in Plugin", "Desk lamp", "room: desk", true, true]);
    await host.until(() => said(host.looks.get("keys.0")?.image) === "JPEG 144x144 Lamp state 0", "OpenDeck's picture on the control");
    assert.equal(host.looks.get("keys.0").image, od.deviceImage(dev(), 0));
    assert.equal(host.looks.get("keys.0").title, null, "no label over OpenDeck's picture, and the one it had (\"Pick an action\") taken away");
    assert.equal(host.written("keys.0"), "");
    await host.until(() => page.received.some((p) => p.type === "picture" && p.name === "key:0" && p.image === od.deviceImage(dev(), 0)), "the picture in the page too");
    assert.ok(host.logs.some((l) => l === 'keys.0: set to "Lamp" (Stand-in Plugin), key 1 of the deck "HubDeck (Deck Link)" in OpenDeck.'));
    assert.match(odLog(), /put Lamp on key 1 of the deck "HubDeck \(Deck Link\)" \(a copy of key 1 of Test deck, profile Default\)\./);
    assert.equal(streamDeck(), untouched, "the Stream Deck's own profiles are not written");
    assert.deepEqual([od.global.deck, Object.keys(od.global.made)], [{ id: "vd-hubdeck-2", previous: "vd-hubdeck" }, ["key:0"]]);
  });

  await check("a press: down and up in OpenDeck, held as long as on HubDeck; the new state's picture comes back; the first press is logged once", async () => {
    const where = `${dev()}.Keypad.0`;
    const n = od.otherEvents.length;
    const seen = host.received.length;
    host.down("keys.0");
    await od.until(() => events(n, where).some((e) => e.event === "keyDown"), "keyDown");
    await sleep(400);
    assert.ok(!events(n, where).some((e) => e.event === "keyUp"), "not let go while HubDeck holds it");
    host.up("keys.0");
    await od.until(() => events(n, where).some((e) => e.event === "keyUp"), "keyUp");
    assert.deepEqual(events(n, where).map((e) => e.event), ["keyDown", "keyUp"]);
    await host.until(() => said(host.looks.get("keys.0").image) === "JPEG 144x144 Lamp state 1", "the second state's picture, without another press");
    const pictures = host.received.slice(seen).filter((m) => m.event === "setImage" && m.context === "keys.0").map((m) => said(m.payload.image));
    assert.ok(pictures.includes("JPEG 144x144 Lamp state 0 pressed"), `the pressed picture was shown: ${pictures}`);
    await host.press("keys.0");
    await host.press("keys.0");
    await od.until(() => events(n, where).length === 6, "three presses");
    assert.equal(count(host.logs, /^keys\.0: first press went through to OpenDeck \("Lamp", key 1 of its deck\)\.$/), 1, "once, not at each press");
    await host.until(() => page.last("state").control.last?.ok === true && /^OpenDeck's plugin passed it on to "Lamp" \(key 1 of its deck\)\.$/.test(page.last("state").control.last.text), "the page's last press");
    assert.ok(page.last("state").chain.some((c) => c.ok === true && /^Last press: \d\d:\d\d:\d\d: OpenDeck's plugin passed it on/.test(c.text)));
  });

  await check("the same key picked for another control: one copy for both; down with the first control, up with the last", async () => {
    bind("keys.5");
    const answer = await pick("keys.5", fromSet(0, LAMP));
    assert.deepEqual([answer.ok, answer.index], [true, 0]);
    assert.equal(dev(), "vd-hubdeck-2", "nothing was changed on the deck");
    await host.until(() => host.looks.get("keys.5")?.image === od.deviceImage(dev(), 0), "the same picture on both");
    const where = `${dev()}.Keypad.0`;
    const n = od.otherEvents.length;
    host.down("keys.0");
    await sleep(100);
    host.down("keys.5");
    await sleep(100);
    host.up("keys.0");
    await sleep(300);
    assert.deepEqual(events(n, where).map((e) => e.event), ["keyDown"], "still held by keys.5");
    host.up("keys.5");
    await od.until(() => events(n, where).length === 2, "keyUp");
    // a control pressed again while it holds its key (as a `run` of the same control would)
    host.down("keys.0");
    host.down("keys.0");
    await sleep(200);
    host.up("keys.0");
    host.up("keys.0");
    await sleep(300);
    assert.deepEqual(events(n, where).map((e) => e.event), ["keyDown", "keyUp", "keyDown", "keyUp"]);
  });

  await check('"Any OpenDeck action" for a dial: a new instance on a dial of the deck in one pick; turns go as ticks, a push as down and up', async () => {
    bind("dial");
    const answer = await pick("dial", { kind: "any", plugin: STANDIN_PLUGIN, action: VOLUME });
    assert.deepEqual([answer.ok, answer.control, answer.index], [true, "dial", 0]);
    assert.equal(dev(), "vd-hubdeck-3");
    const made = deckFile().sliders[0];
    assert.deepEqual([made.action.uuid, made.action.plugin, made.context, made.settings, made.children], [VOLUME, STANDIN_PLUGIN, "Encoder.0.0", {}, null]);
    assert.equal(deckFile().keys[0].action.uuid, LAMP, "what was on the deck came along");
    assert.equal(deckFile().keys[0].current_state, 1, "in the state it had");
    assert.deepEqual(ownDecks(), ["vd-hubdeck", "vd-hubdeck-2", "vd-hubdeck-3"].slice(1), "the files of the deck before the last are taken away");
    assert.match(odLog(), /put Volume on dial 1 of the deck "HubDeck \(Deck Link\)" \(a new one\)\./);
    await host.until(() => inner(host.looks.get("dial")?.image) === od.deviceImage(dev(), 0, "Encoder") && od.deviceImage(dev(), 0, "Encoder") !== null, "the dial's strip, whole, on HubDeck's round dial");
    await host.until(() => host.looks.get("keys.0").image === od.deviceImage(dev(), 0) && /Lamp state 1$/.test(said(od.deviceImage(dev(), 0))), "the key's picture again, under the new id");
    const where = `${dev()}.Encoder.0`;
    const n = od.otherEvents.length;
    host.turn("dial", 3);
    host.turn("dial", -1);
    await host.press("dial");
    // a knob has no screen; set to the same dial, it turns it too
    host.show("knobs.0", ACTION, host.saved.get("dial"));
    host.turn("knobs.0", 2);
    await od.until(() => events(n, where).length >= 5, "five events");
    assert.deepEqual(events(n, where).map((e) => [e.event, e.ticks]), [["dialRotate", 3], ["dialRotate", -1], ["dialDown", undefined], ["dialUp", undefined], ["dialRotate", 2]]);
    assert.ok(!host.looks.has("knobs.0"), "nothing is drawn on a knob");
    assert.equal(count(host.logs, /^dial: first turn sent to OpenDeck \("Volume", dial 1 of its deck\)\.$/), 1);
    // a key set to a dial: the strip fitted to the key; a press pushes the dial
    host.show("keys.9", ACTION, host.saved.get("dial"));
    await host.until(() => inner(host.looks.get("keys.9")?.image) === od.deviceImage(dev(), 0, "Encoder"), "the strip on a key");
    await host.press("keys.9");
    await od.until(() => events(n, where).length === 7, "dialDown and dialUp from a key");
    // a dial set to a key: turning it does nothing, said once
    host.show("dial.1", ACTION, host.saved.get("keys.0"));
    host.turn("dial.1", 1);
    host.turn("dial.1", 1);
    await host.until(() => host.logs.some((l) => /^dial\.1: turned, but "Lamp" is on a key of OpenDeck's deck, which can only be pressed\. Turning does nothing\.$/.test(l)), "the line");
    await sleep(200);
    assert.equal(count(host.logs, /^dial\.1: turned, but/), 1);
    host.hide("dial.1");
  });

  await check("a label the user gave a control in HubDeck stays on it over OpenDeck's picture; what the plugin has to say goes before it", async () => {
    host.label("keys.0", "My lamp");
    host.label("dial", "My volume");
    await host.until(() => host.written("keys.0") === "My lamp" && host.written("dial") === "My volume", "both labels");
    assert.ok(host.looks.get("keys.0").image && host.looks.get("dial").image, "over the pictures");
    // a control whose action is gone
    bind("keys.13", { control: "key", index: 17, action: LAMP, name: "Gone" });
    host.label("keys.13", "Mine");
    await host.until(() => host.written("keys.13") === "Pick\nagain", "what is wrong, not the label");
    host.hide("keys.13");
    delete api.profiles.get(api.desk).controls["keys.13"];
    // the label taken away again: nothing on the dial, not the profile's name, which HubDeck writes on a dial without a label
    host.label("keys.0", "");
    host.label("dial", "");
    await host.until(() => host.written("keys.0") === "" && host.written("dial") === "", "no label");
  });

  await check("a key on a page, on a second hub, and as a hold gesture: each runs; the gesture is not drawn", async () => {
    const settings = host.saved.get("keys.0");
    for (const context of ["tools/keys.0", "h2/keys.3", "keys.7:hold"]) host.show(context, ACTION, settings);
    host.show("h2/dial", ACTION, host.saved.get("dial"));
    await host.until(() => host.looks.get("tools/keys.0")?.image === od.deviceImage(dev(), 0) && host.looks.get("h2/keys.3")?.image === od.deviceImage(dev(), 0), "the picture on a page and on a second hub");
    await host.until(() => inner(host.looks.get("h2/dial")?.image) === od.deviceImage(dev(), 0, "Encoder"), "a second hub's dial");
    assert.ok(!host.looks.has("keys.7:hold"), "HubDeck draws a gesture as its key's own action");
    const n = od.otherEvents.length;
    for (const context of ["tools/keys.0", "h2/keys.3", "keys.7:hold"]) await host.press(context);
    await od.until(() => events(n, `${dev()}.Keypad.0`).length === 6, "three presses");
    for (const context of ["tools/keys.0", "h2/keys.3", "keys.7:hold", "h2/dial", "keys.9", "knobs.0"]) host.hide(context);
  });

  let lampContext;
  await check('"Any OpenDeck action" with a settings page: the instance is made with the action\'s own defaults, and the page gets what it needs to show that action\'s settings', async () => {
    bind("keys.1");
    const answer = await pick("keys.1", { kind: "any", plugin: STANDIN_PLUGIN, action: LAMP });
    assert.deepEqual([answer.ok, answer.control, answer.index], [true, "key", 1]);
    const made = deckFile().keys[1];
    assert.deepEqual([made.action.name, made.action.property_inspector, made.settings, made.states.length], ["Lamp", `plugins/${STANDIN_PLUGIN}/pi/lamp.html`, {}, 2]);
    assert.equal(made.states[0].image, `plugins/${STANDIN_PLUGIN}/icons/lamp.svg`, "the icon's file found as OpenDeck finds it");
    assert.equal(host.saved.get("keys.1").from, null);
    const p = await openPage("keys.1");
    const inspector = await p.ask({ type: "inspect", n: 7 }, "inspector");
    assert.equal(inspector.n, 7, "the page's own number comes back with the answer");
    lampContext = `${dev()}.Default.Keypad.1.0`;
    assert.deepEqual([inspector.ok, inspector.none, inspector.copy, inspector.name, inspector.context, inspector.port, inspector.registerEvent], [true, false, false, "Lamp", lampContext, od.port, "registerPropertyInspector"]);
    assert.equal(inspector.url, `http://127.0.0.1:${od.port + 2}/${join(config, "plugins", STANDIN_PLUGIN, "pi", "lamp.html")}`, "on OpenDeck's own web server");
    assert.deepEqual([inspector.actionInfo.action, inspector.actionInfo.context, inspector.actionInfo.device, inspector.actionInfo.payload.settings, inspector.actionInfo.payload.controller], [LAMP, lampContext, dev(), {}, "Keypad"]);
    assert.deepEqual([inspector.info.plugin.uuid, inspector.info.plugin.version], [STANDIN_PLUGIN, "1.2.3"]);
    // the action's own page, shown inside Deck Link's, registers with OpenDeck and saves there
    const socket = new WebSocket(`ws://127.0.0.1:${inspector.port}`);
    await new Promise((r) => socket.once("open", r));
    socket.send(JSON.stringify({ event: inspector.registerEvent, uuid: inspector.context }));
    socket.send(JSON.stringify({ event: "setSettings", context: inspector.context, payload: { room: "attic" } }));
    await od.until(() => od.pageSets.some((s) => s.context === lampContext && s.settings.room === "attic"), "OpenDeck took the settings");
    socket.close();
    await od.until(() => !od.pageSockets.has(lampContext), "the page gone");
    assert.deepEqual((await p.ask({ type: "inspect" }, "inspector")).actionInfo.payload.settings, { room: "attic" }, "asked from OpenDeck itself, not from the file");
    // Refresh pressed twice: the second question comes while OpenDeck is still being asked for the first
    for (const n of [8, 9]) p.toPlugin({ type: "inspect", n });
    const twice = (n) => p.received.find((m) => m.type === "inspector" && m.n === n);
    await host.until(() => twice(8) && twice(9), "both answers");
    for (const n of [8, 9]) assert.deepEqual([twice(n).ok, twice(n).held, twice(n).actionInfo?.payload.settings], [true, undefined, { room: "attic" }], `the answer to question ${n}`);
    // OpenDeck's own window shows Deck Link's deck: it holds the pages of its actions
    od.windowShows = dev();
    const held = await p.ask({ type: "inspect" }, "inspector");
    assert.deepEqual([held.ok, held.held, held.name, held.url], [true, true, "Lamp", undefined]);
    od.windowShows = "sd-TEST";
    await p.close();
    // an action without settings, and a copy
    const dial = await openPage("dial");
    assert.deepEqual([(await dial.ask({ type: "inspect" }, "inspector")).none], [true]);
    await dial.close();
    assert.equal((await page.ask({ type: "inspect" }, "inspector")).copy, true);
  });

  await check('"Update from the original": the copy is made anew from the Stream Deck\'s key as it is now, at the same place', async () => {
    const file = join(config, "profiles", "sd-TEST", "Default.json");
    const profile = json(file);
    profile.keys[0].settings = { room: "kitchen" };
    writeFileSync(file, JSON.stringify(profile));
    const before = dev();
    const answer = await page.ask({ type: "update" }, "picked", 16000);
    stored("keys.0");
    assert.deepEqual([answer.ok, answer.control, answer.index], [true, "key", 0]);
    assert.notEqual(dev(), before);
    assert.deepEqual(deckFile().keys[0].settings, { room: "kitchen" });
    assert.deepEqual(deckFile().keys[1].settings, { room: "attic" }, "the other key keeps what was set in its own page");
    await host.until(() => page.last("state").control.slot?.summary === "room: kitchen", "the page's summary");
    profile.keys[0].settings = { room: "desk" };
    writeFileSync(file, JSON.stringify(profile));
    const p = await openPage("keys.1");
    const not = await p.ask({ type: "update" }, "picked");
    assert.deepEqual([not.ok, not.problem], [false, "gone"], "an action that is not a copy has no original");
    await p.close();
  });

  await check("an action dragged onto Deck Link's deck in OpenDeck's window is listed and can be picked, without a change of the deck", async () => {
    const before = dev();
    od.place({ device: dev(), position: 5, name: "Scene" });
    await host.until(() => page.last("state").slots.some((s) => s.control === "key" && s.index === 5 && s.name === "Scene" && s.made === false), "listed in the page");
    bind("keys.6");
    const answer = await pick("keys.6", { kind: "deck", control: "key", index: 5 });
    assert.deepEqual([answer.ok, answer.index], [true, 5]);
    assert.equal(dev(), before);
    await host.until(() => said(host.looks.get("keys.6")?.image) === "JPEG 144x144 Scene state 0", "its picture");
    const n = od.otherEvents.length;
    await host.press("keys.6");
    await od.until(() => events(n, `${dev()}.Keypad.5`).length === 2, "a press");
  });

  await check("the action taken off the deck in OpenDeck's window: the control says to pick again; a press shows the sign, one line for many; another action there is not run", async () => {
    od.unplace({ device: dev(), position: 5 });
    await host.until(() => host.looks.get("keys.6").title === "Pick\nagain" && host.looks.get("keys.6").image === null, "the control says so");
    const p = await openPage("keys.6");
    assert.equal(p.last("state").control.standing.code, "empty");
    assert.equal(p.last("state").control.standing.text, 'OpenDeck has no action any more where "Scene" was (key 6 of the deck "HubDeck (Deck Link)"): pick it again.');
    const n = od.otherEvents.length;
    const seen = host.received.length;
    for (let i = 0; i < 3; i++) await host.press("keys.6", 20);
    await host.until(() => host.received.slice(seen).some((m) => m.event === "setImage" && m.context === "keys.6" && isAlert(m.payload.image)), "the sign");
    await sleep(300);
    assert.equal(count(host.logs, /^keys\.6: not run: OpenDeck has no action any more where "Scene" was/), 1);
    assert.equal(od.otherEvents.length, n, "nothing was sent to OpenDeck");
    assert.match(p.last("state").control.last.text, /^not run: OpenDeck has no action any more/);
    od.place({ device: dev(), position: 5, name: "Other thing" });
    await host.until(() => p.last("state").control.standing.code === "other", "another action there");
    assert.match(p.last("state").control.standing.text, /^OpenDeck has another action \("Other thing"\) where "Scene" was/);
    await host.press("keys.6", 20);
    await sleep(300);
    assert.equal(events(n, `${dev()}.Keypad.5`).length, 0, "not run: it is not what was picked");
    await p.close();
    od.unplace({ device: dev(), position: 5 });
    host.hide("keys.6");
    delete api.profiles.get(api.desk).controls["keys.6"];
  });

  await check("more than the deck holds: it grows by a row of keys, and by a dial", async () => {
    for (const [i, slot] of deckFile().keys.entries()) if (!slot) od.place({ device: dev(), position: i, name: "Filler" });
    for (const [i, slot] of deckFile().sliders.entries()) if (!slot) od.place({ device: dev(), controller: "Encoder", position: i, name: "Filler" });
    await host.until(() => page.last("state").slots.length === 28, "a full deck in the page");
    bind("keys.6");
    let answer = await pick("keys.6", { kind: "any", plugin: STANDIN_PLUGIN, action: VOLUME });
    assert.deepEqual([answer.ok, answer.control, answer.index], [true, "key", 24]);
    assert.deepEqual([od.devices.get(dev()).rows, od.devices.get(dev()).encoders], [4, 4]);
    await host.until(() => page.last("state").deck.keys === 32, "the page knows the deck's size");
    bind("dial.1");
    answer = await pick("dial.1", { kind: "any", plugin: STANDIN_PLUGIN, action: VOLUME });
    assert.deepEqual([answer.ok, answer.control, answer.index], [true, "dial", 4]);
    assert.deepEqual([od.devices.get(dev()).rows, od.devices.get(dev()).encoders], [4, 5]);
    const n = od.otherEvents.length;
    await host.press("keys.6");
    host.turn("dial.1", -2);
    await od.until(() => events(n, `${dev()}.Keypad.24`).length === 2 && events(n, `${dev()}.Encoder.4`).length === 1, "the new key and dial run");
    await host.until(() => host.looks.get("keys.6").image === od.deviceImage(dev(), 24) && od.deviceImage(dev(), 24), "the new key's picture");
    for (const [i, slot] of deckFile().keys.entries()) if (slot?.action.name === "Filler") od.unplace({ device: dev(), position: i });
    for (const [i, slot] of deckFile().sliders.entries()) if (slot?.action.name === "Filler") od.unplace({ device: dev(), controller: "Encoder", position: i });
    await host.until(() => page.last("state").slots.length === 5, "the fillers gone");
  });

  await check("what cannot be picked says why: a key that changed since it was listed, an action of a plugin OpenDeck no longer has, a broken profile", async () => {
    const before = deckFile();
    let answer = await pick("keys.6", fromSet(2, LAMP));
    assert.deepEqual([answer.ok, answer.problem], [false, "gone"]);
    assert.equal(answer.message, "Key 3 of Test deck (profile Default) no longer has that action in OpenDeck.");
    assert.ok(od.devices.has(dev()), "the deck is back as it was");
    assert.deepEqual(deckFile().keys.map((k) => k?.action.uuid ?? null), before.keys.map((k) => k?.action.uuid ?? null));
    answer = await pick("keys.6", { kind: "any", plugin: "com.example.gone.sdPlugin", action: "x" });
    assert.deepEqual([answer.ok, answer.problem], [false, "gone"]);
    // a profile with a key of a plugin that is not installed: OpenDeck drops such a key when it reads the file
    const ghost = json(join(config, "profiles", "sd-TEST", "Games.json"));
    ghost.keys[1].action = { ...ghost.keys[1].action, name: "Ghost", uuid: "com.example.gone.act", plugin: "com.example.gone.sdPlugin" };
    writeFileSync(join(config, "profiles", "sd-TEST", "Old.json"), JSON.stringify(ghost));
    writeFileSync(join(config, "profiles", "sd-TEST", "Broken.json"), JSON.stringify({ keys: [{ action: "not as OpenDeck writes it" }], sliders: [] }));
    const again = await page.ask({ type: "lists", fresh: true }, "lists");
    assert.deepEqual(again.set.hidden, { own: 1, unreadable: 1 });
    assert.ok(again.set.groups.some((g) => g.place === "Old" && g.items[0].name === "Ghost"));
    answer = await pick("keys.6", { kind: "set", source: { device: "sd-TEST", profile: "Old", controller: "Keypad", position: 1, action: "com.example.gone.act" } });
    assert.deepEqual([answer.ok, answer.problem], [false, "dropped"]);
    assert.match(answer.message, /^OpenDeck did not keep Ghost on Deck Link's deck \(is its plugin still installed in OpenDeck\?\)\.$/);
    assert.equal(host.saved.get("keys.6").index, 24, "the control keeps what it had");
    const n = od.otherEvents.length;
    await host.press("keys.0");
    await od.until(() => events(n, `${dev()}.Keypad.0`).length === 2, "the rest of the deck still runs");
    rmSync(join(config, "profiles", "sd-TEST", "Old.json"));
    rmSync(join(config, "profiles", "sd-TEST", "Broken.json"));
  });

  await check("OpenDeck does not answer when the deck is taken away to change it: nothing is changed, and the page says so", async () => {
    const before = dev();
    od.deaf = true;
    const answer = await pick("keys.6", fromSet(3, VOLUME));
    od.deaf = false;
    assert.deepEqual([answer.ok, answer.problem], [false, "opendeck"]);
    assert.equal(answer.message, "OpenDeck did not answer when Deck Link took its deck away to change it; nothing was changed.");
    assert.equal(dev(), before);
    const n = od.otherEvents.length;
    await host.press("keys.0");
    await od.until(() => events(n, `${dev()}.Keypad.0`).length === 2, "the deck still runs");
  });

  let loop;
  await check("the loop: a key of Deck Link's deck runs the HubDeck control that presses that key; not run, one line", async () => {
    loop = od.place({ device: dev(), position: 8, kind: "own", settings: { profile: api.desk, control: "keys.2", label: "Back to HubDeck", inputs: ["press"] } });
    await host.until(() => page.last("state").slots.some((s) => s.index === 8 && s.action === ACTION_UUID), "listed");
    bind("keys.2");
    assert.equal((await pick("keys.2", { kind: "deck", control: "key", index: 8 })).ok, true);
    const n = api.runs.length;
    const logged = od.pluginLog.length;
    for (let i = 0; i < 3; i++) await host.press("keys.2", 50);
    await od.until(() => (od.alerts[loop] ?? 0) >= 3, "an alert at each press");
    await sleep(300);
    assert.equal(api.runs.length, n, "HubDeck was not asked to run it");
    const lines = od.pluginLog.slice(logged).filter((l) => !l.includes("debug:"));
    assert.equal(count(lines, /is HubDeck's Deck Link action, which would press this deck again; not run/), 1, lines.join(" | "));
    assert.ok(od.logMessages.some((l) => /would press this deck again/.test(l)), "also in OpenDeck's log");
    await host.until(() => host.received.some((m) => m.event === "setImage" && m.context === "keys.2" && / alert$/.test(said(m.payload.image) ?? "")), "OpenDeck's alert mark on HubDeck's key");
    // the same on a dial: turning HubDeck's dial that turns OpenDeck's dial set to turn it back
    const dialLoop = od.place({ device: dev(), controller: "Encoder", position: 2, kind: "own", settings: { action: ACTION, params: { control: "dial", index: 2 }, label: "Dial back", inputs: ["press", "turn"] } });
    await host.until(() => page.last("state").slots.some((s) => s.control === "dial" && s.index === 2), "listed");
    bind("h2/dial");
    assert.equal((await pick("h2/dial", { kind: "deck", control: "dial", index: 2 })).ok, true);
    host.turn("h2/dial", 2);
    host.turn("h2/dial", 1);
    await od.until(() => (od.alerts[dialLoop] ?? 0) >= 2, "the alerts");
    await sleep(300);
    assert.equal(api.runs.length, n);
    // a HubDeck action on the deck that is not Deck Link's runs as from any deck
    od.place({ device: dev(), position: 9, kind: "own", settings: { action: "core.media", params: { command: "next" }, label: "Next", inputs: ["press", "turn"] } });
    await host.until(() => page.last("state").slots.some((s) => s.index === 9), "listed");
    bind("keys.4");
    assert.equal((await pick("keys.4", { kind: "deck", control: "key", index: 9 })).ok, true);
    await host.press("keys.4");
    await od.until(() => api.runs.length >= n + 2, "two runs");
    assert.deepEqual(api.runs.slice(n), [
      { action: "core.media", params: { command: "next" }, kind: "down" },
      { action: "core.media", params: { command: "next" }, kind: "up" },
    ]);
  });

  await check("a sleeping deck: a press from HubDeck wakes it and still goes through", async () => {
    od.sleepDevice(dev());
    await sleep(200);
    const n = od.otherEvents.length;
    await host.press("keys.0");
    await od.until(() => events(n, `${dev()}.Keypad.0`).length === 2, "keyDown and keyUp");
    assert.equal(od.otherEvents[n].event, "keyUp (only woke the deck)");
    assert.deepEqual(od.dropped, []);
  });

  await check("the deck falls asleep while a key and a dial are held from HubDeck: both releases still go through", async () => {
    for (const [context, where] of [
      ["keys.0", `${dev()}.Keypad.0`],
      ["dial", `${dev()}.Encoder.0`],
    ]) {
      const n = od.otherEvents.length;
      host.down(context);
      await od.until(() => events(n, where).length === 1, `${context} down`);
      od.sleepDevice(dev());
      await sleep(200);
      host.up(context);
      await od.until(() => events(n, where).length === 2, `${context} up`);
      assert.match(events(n, where)[1].event, /Up$/);
    }
    assert.deepEqual(od.dropped, []);
  });

  await check("HubDeck changes profiles while another deck holds a control: the release comes under the control's other name and finds its key", async () => {
    // run.rs `check`: `run.<profile>/keys.0` while the profile is off HubDeck's deck, `keys.0` while it is on it
    const binding = { action: ACTION, settings: host.saved.get("keys.0") };
    const other = { action: ACTION, settings: host.saved.get("dial") };
    const where = `${dev()}.Keypad.0`;
    for (const [push, release] of [
      ["run.desk/keys.0", "keys.0"],
      ["keys.0", "run.desk/keys.0"],
    ]) {
      const n = od.otherEvents.length;
      host.down(push, binding);
      await od.until(() => events(n, where).length === 1, `${push} down`);
      // releases of another place, and of a control there that runs something else, are not this one's
      host.up(release.replace("keys.0", "keys.5"), binding);
      host.up(release, other);
      await sleep(200);
      assert.equal(events(n, where).length, 1, "still held");
      host.up(release, binding);
      await od.until(() => events(n, where).length === 2, `${release} up`);
      await host.press("keys.0");
      await od.until(() => events(n, where).length === 4, "the next press goes through");
      assert.deepEqual(events(n, where).map((e) => e.event), ["keyDown", "keyUp", "keyDown", "keyUp"]);
    }
  });

  await check("a key just made is kept though no HubDeck control uses it yet (its control may not be saved yet)", async () => {
    bind("keys.8");
    const p = await openPage("keys.8");
    const first = await p.ask({ type: "pick", kind: "any", plugin: STANDIN_PLUGIN, action: VOLUME }, "picked", 16000);
    // HubDeck has not stored it when the next pick comes
    bind("keys.10");
    const second = await pick("keys.10", fromSet(3, VOLUME));
    assert.deepEqual([first.ok, second.ok], [true, true]);
    assert.notEqual(first.index, second.index);
    assert.equal(deckFile().keys[first.index].action.uuid, VOLUME, "still there");
    stored("keys.8");
    await p.close();
  });

  await check("HubDeck's plugin crashes while a key is held: OpenDeck lets go of it; HubDeck starts it again, it links again and the pictures come back", async () => {
    const where = `${dev()}.Keypad.0`;
    const n = od.otherEvents.length;
    const linkedBefore = count(od.pluginLog, /linked to HubDeck's Deck Link plugin/);
    const oldPort = readLink().port;
    host.down("keys.0");
    await od.until(() => events(n, where).some((e) => e.event === "keyDown"), "keyDown");
    host.crash();
    await od.until(() => events(n, where).some((e) => e.event === "keyUp"), "keyUp after the link ended");
    assert.match(odLog(), /let go of key 1: HubDeck went away while they were held/);
    await od.until(() => count(od.pluginLog, /linked to HubDeck's Deck Link plugin/) > linkedBefore, "linked again", 8000);
    assert.notEqual(readLink().port, oldPort, "a new port (and token) after the restart");
    assert.equal(host.starts, 2);
    // the page that stayed open is not announced again: all it sends by itself is how the `run` switch stands
    const from = page.received.length;
    const told = (app) => page.received.slice(from).findLast((p) => p.type === "state" && p.app === app);
    // (sent again until the new process has connected, as the page does: HubDeck drops it before that)
    await host.until(() => {
      if (!page.received.slice(from).some((p) => p.type === "run")) page.toPlugin({ type: "run", settings: page.settings, controller: "Keypad" });
      return page.received.length > from;
    }, "the switch, asked by the open page");
    await host.until(() => told("opendeck")?.status.code === "linked" && told("opendeck").control.standing.code === "ok" && told("streamcontroller"), () => `the open page is told how both apps stand: ${JSON.stringify(page.received.slice(from)).slice(0, 300)}`);
    await host.until(() => host.looks.get("keys.0")?.image === od.deviceImage(dev(), 0) && host.looks.get("keys.0")?.title === null, "keys.0's picture again");
    await host.until(() => inner(host.looks.get("dial")?.image) === od.deviceImage(dev(), 0, "Encoder"), () => `the dial too: ${JSON.stringify(host.looks.get("dial"))?.slice(0, 300)} / ${said(od.deviceImage(dev(), 0, "Encoder"))} / ${JSON.stringify(host.visible.get("dial"))}`);
    // the released key stays up: HubDeck's later release goes nowhere
    host.up("keys.0");
    await sleep(300);
    assert.deepEqual(events(n, where).map((e) => e.event), ["keyDown", "keyUp"]);
    // and what it asks is answered by the new process
    const state = await page.ask({ type: "state", settings: page.settings, controller: "Keypad" }, "state");
    assert.deepEqual([state.status.code, state.control.standing.code], ["linked", "ok"]);
    await host.until(() => page.received.findLast((p) => p.type === "pictures")?.images["key:0"] === od.deviceImage(dev(), 0), "the pictures for the page");
  });

  await check("OpenDeck quits: the controls and the page say so; a press shows the sign, one line for many", async () => {
    await stopOpenDeck();
    await host.until(() => host.logs.some((l) => /^OpenDeck's Deck Link plugin went away; HubDeck's OpenDeck actions wait for it\.$/.test(l)), "the line");
    await host.until(() => host.looks.get("keys.0").title === "No\nOpenDeck" && host.looks.get("keys.0").image === null, "keys.0 without OpenDeck");
    await host.until(() => host.looks.get("dial").title === "No\nOpenDeck", "the dial without OpenDeck");
    await host.until(() => page.last("state").status.code === "not-running", "the page: OpenDeck is not running", 4000);
    assert.equal(page.last("state").control.standing.text, 'OpenDeck is not linked, so "Desk lamp" cannot run.');
    assert.deepEqual(page.received.findLast((p) => p.type === "pictures").images, {}, "the page's pictures are taken away");
    const seen = host.received.length;
    const logged = host.logs.length;
    for (let i = 0; i < 3; i++) await host.press("keys.0", 20);
    await host.until(() => host.received.slice(seen).some((m) => m.event === "setImage" && m.context === "keys.0" && isAlert(m.payload.image)), "the sign");
    await sleep(900);
    assert.equal(host.looks.get("keys.0").title, "No\nOpenDeck", "the control as it was, after the sign");
    assert.equal(count(host.logs.slice(logged), /not run: OpenDeck's Deck Link plugin is not linked/), 1, host.logs.slice(logged).join(" | "));
    const lists = await page.ask({ type: "lists", fresh: true }, "lists");
    assert.deepEqual([lists.ok, lists.problem], [false, "away"]);
    const answer = await page.ask({ type: "pick", ...fromSet(0, LAMP) }, "picked");
    assert.deepEqual([answer.ok, answer.problem], [false, "away"]);
  });

  await check("OpenDeck starts again: the deck comes back under the id it had, links, pictures without a press", async () => {
    const id = kept.deck.id;
    await startOpenDeck({ DECKLINK_YOUNG_MS: "1" });
    await od.until(() => od.devices.size > 0, "the deck", 4000);
    assert.equal(dev(), id);
    assert.equal(od.devices.get(id).rows, 4, "at the size it had grown to");
    await linked();
    await host.until(() => host.looks.get("keys.0")?.image === od.deviceImage(dev(), 0) && od.deviceImage(dev(), 0) !== null && host.looks.get("keys.0").title === null, "keys.0's picture, without a title");
    await host.until(() => page.last("state").control.slot?.from?.where === "Key 1", "the page still knows where the copy is from");
    const n = od.otherEvents.length;
    await host.press("keys.0");
    await od.until(() => events(n, `${dev()}.Keypad.0`).length === 2, "a press goes through");
  });

  await check("a key Deck Link made that no HubDeck control uses any more is taken off the deck at the next pick; others stay", async () => {
    const was = host.saved.get("keys.8").index;
    // keys.8 is set to something else in HubDeck
    host.hide("keys.8");
    api.profiles.get(api.desk).controls["keys.8"] = { action: "core.media", params: { command: "next" }, look: {} };
    const dragged = deckFile().keys[9];
    bind("keys.11");
    const answer = await pick("keys.11", { kind: "any", plugin: STANDIN_PLUGIN, action: LAMP });
    assert.equal(answer.ok, true);
    assert.match(odLog(), new RegExp(`took key:${was} off the deck: no HubDeck control uses it`));
    assert.equal(answer.index, was, "its place is free for the new pick");
    assert.equal(deckFile().keys[was].action.uuid, LAMP);
    assert.deepEqual(deckFile().keys[9].settings, dragged.settings, "what was dragged there in OpenDeck's window is never taken off");
    assert.equal(deckFile().keys[0].action.uuid, LAMP, "what is in use stays");
    assert.ok(!Object.keys(od.global.made).some((name) => !["key:0", "key:1", "key:24", "dial:0", "dial:4", `key:${was}`, `key:${host.saved.get("keys.10").index}`].includes(name)), JSON.stringify(od.global.made));
  });

  await check("HubDeck's API does not answer: nothing is taken off the deck then", async () => {
    await api.stop();
    host.hide("keys.11");
    const at = host.saved.get("keys.11").index;
    bind("keys.12");
    const p = await openPage("keys.12");
    const answer = await p.ask({ type: "pick", kind: "any", plugin: STANDIN_PLUGIN, action: VOLUME }, "picked", 16000);
    await p.close();
    assert.equal(answer.ok, true);
    assert.equal(deckFile().keys[at].action.uuid, LAMP, "still there");
    assert.match(odLog(), /which controls use the deck: HubDeck did not say .*nothing is taken off the deck/);
    await api.start();
    bind("keys.11", host.saved.get("keys.11"));
    stored("keys.12");
  });

  await check("OpenDeck lost the plugin's settings: the deck's newest files are used, and the controls still run what they ran", async () => {
    const id = dev();
    await stopOpenDeck();
    kept = {};
    await startOpenDeck();
    await od.until(() => od.devices.size > 0, "the deck", 4000);
    assert.equal(dev(), id);
    await linked();
    await host.until(() => host.looks.get("keys.0")?.image === od.deviceImage(dev(), 0) && od.deviceImage(dev(), 0) !== null, "keys.0's picture");
    assert.match(odLog(), /do not say which deck is in use; going on with the newest one it has files of/);
    const n = od.otherEvents.length;
    await host.press("keys.0");
    await od.until(() => events(n, `${dev()}.Keypad.0`).length === 2, "a press goes through");
  });

  await check("an OpenDeck whose profile files Deck Link was not checked with: nothing is written; the page says so and offers what is on the deck", async () => {
    await stopOpenDeck();
    const settings = json(join(config, "settings.json"));
    writeFileSync(join(config, "settings.json"), JSON.stringify({ ...settings, version: "3.0.1" }));
    const logged = host.logs.length;
    await startOpenDeck();
    await linked();
    const state = page.last("state");
    assert.deepEqual([state.status.code, state.status.level, state.place], ["linked-manual", "warn", false]);
    assert.match(state.status.text, /^Linked to OpenDeck 3\.0\.1, but Deck Link puts nothing on its deck by itself here: this is OpenDeck 3\.0\.1; Deck Link was checked with OpenDeck 2\.14\.3/);
    assert.match(state.status.more[0], /^Drag the actions you want onto the deck "HubDeck \(Deck Link\)" in OpenDeck's window, then pick them under "Deck Link's deck in OpenDeck" below\.$/);
    assert.equal(count(host.logs.slice(logged), /OpenDeck's plugin puts nothing on its deck by itself/), 1);
    const before = [dev(), JSON.stringify(deckFile())];
    const answer = await pick("keys.12", fromSet(3, VOLUME));
    assert.deepEqual([answer.ok, answer.problem], [false, "manual"]);
    assert.deepEqual([dev(), JSON.stringify(deckFile())], before, "nothing written");
    // what is on the deck still runs and can be picked
    od.place({ device: dev(), position: 20, name: "By hand" });
    await host.until(() => page.last("state").slots.some((s) => s.index === 20 && s.name === "By hand"), "listed");
    assert.equal((await pick("keys.12", { kind: "deck", control: "key", index: 20 })).ok, true);
    const n = od.otherEvents.length;
    await host.press("keys.12");
    await host.press("keys.0");
    await od.until(() => events(n, `${dev()}.Keypad.20`).length === 2 && events(n, `${dev()}.Keypad.0`).length === 2, "presses go through");
    await stopOpenDeck();
    writeFileSync(join(config, "settings.json"), JSON.stringify(settings));
    await startOpenDeck();
    await linked();
    assert.equal(page.last("state").status.code, "linked");
  });

  await check("a wrong token in the link file: not linked, one line on each side; the right one links again", async () => {
    await stopOpenDeck();
    const good = readFileSync(linkFile, "utf8");
    writeFileSync(linkFile, JSON.stringify({ ...JSON.parse(good), token: "0".repeat(64) }), { mode: 0o600 });
    const hostLogged = host.logs.length;
    await startOpenDeck();
    await od.until(() => /refused the link: the token/.test(odLog()), "refused", 4000);
    await sleep(800);
    assert.equal(count(od.pluginLog, /refused the link/), 1, "said once, though it tries again");
    assert.ok(!/linked to HubDeck's/.test(odLog()));
    const refused = () => count(host.logs.slice(hostLogged), /refused a link to OpenDeck: it did not prove/);
    await host.until(refused, "the line on HubDeck's side too");
    assert.equal(refused(), 1, "once there too");
    // the page meanwhile: OpenDeck's plugin runs and found this one, but is not linked
    const state = await refreshed("not-linked");
    assert.equal(state.status.code, "not-linked");
    assert.deepEqual(state.status.more, ["It links within a few seconds of starting. Press Refresh."]);
    writeFileSync(linkFile, JSON.stringify({ version: 1, port: JSON.parse(good).port, pid: 1 }), { mode: 0o600 });
    await od.until(() => /has no port or no token/.test(odLog()), "no token", 3000);
    await sleep(600);
    assert.equal(count(od.pluginLog, /has no port or no token/), 1);
    writeFileSync(linkFile, good, { mode: 0o600 });
    await linked();
  });

  await check("another program on the link file's port, or one that connects without the token: no link", async () => {
    const good = readFileSync(linkFile, "utf8");
    // a program that answers but cannot prove it read the file
    const rogue = createServer((s) => {
      s.write(JSON.stringify({ type: "hello", version: 1, nonce: "abc" }) + "\n");
      s.on("data", () => s.write(JSON.stringify({ type: "welcome", version: 1, proof: "f".repeat(64) }) + "\n"));
      s.on("error", () => {});
    });
    await new Promise((r) => rogue.listen(0, "127.0.0.1", r));
    await stopOpenDeck();
    writeFileSync(linkFile, JSON.stringify({ ...JSON.parse(good), port: rogue.address().port }), { mode: 0o600 });
    await startOpenDeck();
    await od.until(() => /did not prove it is HubDeck's Deck Link plugin/.test(odLog()), "the rogue refused", 4000);
    await sleep(600);
    assert.equal(count(od.pluginLog, /did not prove it is HubDeck's/), 1);
    assert.ok(!/linked to HubDeck's/.test(odLog()));
    rogue.close();
    writeFileSync(linkFile, good, { mode: 0o600 });
    await linked();
    // a program that connects to HubDeck's plugin with a wrong proof does not take the link's place
    const hostLogged = host.logs.length;
    const port = JSON.parse(good).port;
    const answer = await new Promise((resolve) => {
      const s = connect({ host: "127.0.0.1", port });
      let text = "";
      s.on("data", (d) => {
        text += d;
        if (text.includes('"hello"') && !text.includes("sent")) {
          text += "sent";
          s.write(JSON.stringify({ type: "hello", version: 1, nonce: "x", proof: "0".repeat(64) }) + "\n");
        }
      });
      s.on("close", () => resolve(text));
      s.on("error", () => resolve(text));
    });
    assert.match(answer, /"refused"/);
    await host.until(() => host.logs.slice(hostLogged).some((l) => /refused a link to OpenDeck/.test(l)), "the line in HubDeck's log");
    const n = od.otherEvents.length;
    await host.press("keys.0");
    await od.until(() => events(n, `${dev()}.Keypad.0`).length === 2, "the real link still works");
  });

  await check("a Stream Deck key's HubDeck action still runs beside the deck (milestone 1)", async () => {
    const key = od.addKey({ position: 0, settings: { action: "core.media", params: { command: "next" }, label: "Next", inputs: ["press"] } });
    const n = api.runs.length;
    await od.press(key);
    await od.until(() => api.runs.length >= n + 2, "two runs");
  });

  await check("HubDeck quits and starts again (OpenDeck stays): its plugin links again and the controls show OpenDeck's pictures", async () => {
    const shown = [...host.visible].map(([context, v]) => [context, v.settings]);
    const linkedBefore = count(od.pluginLog, /linked to HubDeck's Deck Link plugin/);
    await page.close();
    await host.stop();
    await od.until(() => /the link to HubDeck's Deck Link plugin closed/.test(od.pluginLog.slice(-6).join("\n")), "OpenDeck's side notices");
    assert.ok(od.devices.has(dev()), "the deck stays in OpenDeck");
    const first = host;
    host = new FakePluginHost({ folder: installed, quiet, restartMs: 600, env: hdEnv });
    for (const [context, settings] of shown) host.show(context, ACTION, settings);
    await host.start();
    await od.until(() => count(od.pluginLog, /linked to HubDeck's Deck Link plugin/) > linkedBefore, "linked again", 8000);
    readLink();
    await host.until(() => host.looks.get("keys.0")?.image === od.deviceImage(dev(), 0) && host.looks.get("keys.0")?.title === null, "keys.0's picture");
    page = await openPage("keys.0");
    assert.equal(page.last("state").status.code, "linked");
    const n = od.otherEvents.length;
    await host.press("keys.0");
    await od.until(() => events(n, `${dev()}.Keypad.0`).length === 2, "a press goes through");
    host.earlier = first;
  });

  await check("the wrong app: HubDeck's half started by OpenDeck, and OpenDeck's half started by HubDeck, each say so in the log and on the key, and do nothing else", async () => {
    const wrongConfig = join(scratch, "wrong-opendeck");
    const inOpenDeck = join(wrongConfig, "plugins", `${HD}.sdPlugin`);
    mkdirSync(dirname(inOpenDeck), { recursive: true });
    cpSync(hdSource, inOpenDeck, { recursive: true, filter: notRuntime });
    const o = await new FakeOpenDeck({ quiet, uuid: `${HD}.sdPlugin`, action: `${HD}.opendeck` }).start();
    o.spawnPlugin({ folder: inOpenDeck });
    await o.until(() => o.registered, "registered");
    const key = o.addKey({ position: 0 });
    await o.until(() => o.titles[key] === "For\nHubDeck", "the key says which app it is for");
    await o.until(() => o.logMessages.some((l) => /is the half for HubDeck, but another program started it\. Take it out of that program's plugins folder; the half for OpenDeck is "io\.github\.catjak\.decklink\.sdPlugin"/.test(l)), "the line in OpenDeck's log");
    assert.equal(count(o.pluginLog, /is the half for HubDeck, but another program started it/), 1);
    assert.equal(json(join(inOpenDeck, "status.json")).problem, "wrong-app");
    assert.ok(!existsSync(join(wrongConfig, "deck-link")), "no link file");
    assert.deepEqual(o.dropped, []);
    await o.stop();

    const wrongData = join(scratch, "wrong-hubdeck");
    const inHubDeck = join(wrongData, "plugins", PLUGIN_UUID);
    mkdirSync(dirname(inHubDeck), { recursive: true });
    cpSync(sdSource, inHubDeck, { recursive: true, filter: notRuntime });
    const h = new FakePluginHost({ folder: inHubDeck, quiet, env: { DECKLINK_HUBDECK_FOLDER: wrongData, DECKLINK_OPENDECK_FOLDER: config, DECKLINK_STREAMCONTROLLER_FOLDER: scData } });
    assert.ok(h.supported, "HubDeck would start it");
    h.show("keys.0", `${h.uuid}/${ACTION_UUID}`, {});
    await h.start();
    await h.until(() => h.looks.get("keys.0")?.title === "For\nOpenDeck", "the key says which app it is for");
    await h.until(() => h.logs.some((l) => /is the half for OpenDeck, but HubDeck started it\. Take it out of HubDeck's plugins folder and put "io\.github\.catjak\.decklink\.for-hubdeck\.sdPlugin" there instead/.test(l)), "the line in HubDeck's log");
    await sleep(300);
    assert.ok(!h.received.some((m) => ["registerDevice", "getGlobalSettings"].includes(m.event)), "no deck, nothing else");
    assert.ok(!existsSync(join(inHubDeck, "status.json")));
    assert.deepEqual(h.dropped, []);
    await h.stop();
  });

  await check("every message either plugin sent is one its app takes, and no token is ever in a log or a status file", async () => {
    assert.deepEqual(od.dropped, []);
    assert.deepEqual([...host.dropped, ...host.earlier.dropped].map((d) => d.why), []);
    const texts = [od.pluginLog, od.logMessages, host.pluginLog, host.logs, host.earlier.pluginLog, host.earlier.logs].map((l) => l.join("\n"));
    texts.push(readFileSync(join(installed, "status.json"), "utf8"), readFileSync(join(half, "status.json"), "utf8"), JSON.stringify(od.global));
    for (const token of [...tokens, host.token, host.earlier.token, api.token]) for (const text of texts) assert.ok(!text.includes(token), "a token in a log");
    assert.ok(tokens.size >= 3, "tokens of three runs of HubDeck's plugin were looked for");
    assert.deepEqual(readdirSync(installed).filter((f) => !readdirSync(hdSource).includes(f)), ["status.json"], "the plugin writes nothing else into the folder HubDeck serves");
  });

  await check("HubDeck closes the connection: its plugin stops and takes the link file and its status file away", async () => {
    host.held = true;
    const exits = host.exits.length;
    host.socket.close();
    await host.until(() => host.exits.length > exits, "the plugin to stop");
    assert.equal(host.exits.at(-1).code, 0);
    assert.ok(!existsSync(linkFile));
    assert.ok(!existsSync(join(installed, "status.json")));
    await od.until(() => /the link to HubDeck's Deck Link plugin closed/.test(od.pluginLog.slice(-6).join("\n")), "OpenDeck's side notices");
    await od.until(() => /installed but not running/.test(od.pluginLog.slice(-6).join("\n")), "and waits for it", 3000);
  });

  await check("HubDeck is gone, and what took its plugins' output too: the plugin stops all the same", async () => {
    const [starts, exits] = [count(host.logs, /Deck Link \S+ started/), host.exits.length];
    host.launch();
    await host.until(() => count(host.logs, /Deck Link \S+ started/) > starts, "the plugin's start");
    // from here on every line the plugin writes to its output is an error
    host.child.stdout.destroy();
    host.child.stderr.destroy();
    host.socket.close();
    await host.until(() => host.exits.length > exits, "the plugin to stop");
    assert.equal(host.exits.at(-1).code, 0);
    assert.ok(!existsSync(linkFile) && !existsSync(join(installed, "status.json")), "its files go with it");
  });

  await openDeckHalfAlone();

  console.log(`\nAll ${step} deck checks passed.`);
} catch (e) {
  console.error(`\nnot ok ${step}:`, e);
  console.error("\nOpenDeck's plugin's log:\n" + (alone?.od?.pluginLog ?? od?.pluginLog ?? []).map((l) => "  " + l).join("\n"));
  console.error("\nHubDeck's plugin's log:\n" + [...(host?.pluginLog ?? []), ...(host?.logs ?? [])].map((l) => "  " + l).join("\n"));
  process.exitCode = 1;
} finally {
  await alone?.end();
  await page?.close().catch(() => {});
  await od?.stop();
  await host?.stop();
  await api.stop();
  rmSync(scratch, { recursive: true, force: true });
}
