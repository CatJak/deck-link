// HubDeck's controls running OpenDeck's actions, against a real HubDeck *test copy* (not part of
// `npm test`): the test copy starts Deck Link's HubDeck plugin from its plugins folder as it starts
// any Stream Deck-format plugin; the OpenDeck plugin runs against the stand-in OpenDeck
// (fake-opendeck.mjs) with a config folder of its own, whose deck draws real one-colour PNGs.
// Presses go in through the test copy's `POST /api/test/input`; what HubDeck's keys show is read
// back from `GET /api/deck/keys` (the key panel's last picture, a JPEG: compared as bytes here;
// `<save folder>` keeps each one to look at).
//
// The controls are set through HubDeck's API to actions that are on Deck Link's deck already (as
// dragged there in OpenDeck's window): picking in the settings page needs HubDeck's window, which
// this check does not drive (HANDOFF.md says how that was tried).
//
//   node test/hubdeck-deck-check.mjs <the test copy's data folder> [<save folder>]
//
// It puts the plugin into the test copy's plugins folder if it is not there (HubDeck then has to
// be started again), adds a profile "Deck Link check: OpenDeck" and makes it active, and stops the
// plugin's program once to see HubDeck start it again. It refuses a HubDeck that is not a test
// copy (`HUBDECK_AUTOMATION=<folder>`).

import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ACTION_UUID, FakeOpenDeck, furnishConfig, said } from "./fake-opendeck.mjs";
import { api, isTestCopy, runSwitchProblem } from "./hubdeck-world.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sdFolder = join(here, "..", "for-opendeck", "io.github.catjak.decklink.sdPlugin");
const hdSource = join(here, "..", "for-hubdeck", "io.github.catjak.decklink.for-hubdeck.sdPlugin");
const folder = process.argv[2] ? resolve(process.argv[2]) : "";
const saveIn = process.argv[3] ? resolve(process.argv[3]) : "";
if (!folder) {
  console.error("usage: node test/hubdeck-deck-check.mjs <HubDeck test copy's data folder> [<folder to save the key panel's pictures in>]");
  process.exit(2);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PLUGIN = "io.github.catjak.decklink.for-hubdeck";
const ACTION = `${PLUGIN}/${PLUGIN}.opendeck`;
const DEV = "vd-hubdeck";
/** The uuid the stand-in OpenDeck gives another plugin's action of this name. */
const standin = (name) => `com.example.standin.${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
const PROFILE = "Deck Link check: OpenDeck";

const hub = api(folder);
if (!(await isTestCopy(hub))) {
  console.error(`${folder}: this HubDeck is not a test copy (HUBDECK_AUTOMATION); the check changes profiles, so it only runs on one.`);
  process.exit(2);
}
// nothing runs for another program while HubDeck's `run` switch is off: say so before anything is set up
const off = await runSwitchProblem(hub, folder);
if (off) {
  console.error(off);
  process.exit(2);
}

// ---- the plugin in HubDeck's plugins folder ----
const plugins = join(folder, "plugins");
const installed = join(plugins, `${PLUGIN}.sdPlugin`);
const runtime = (path) => /(^|[/\\])(link\.json|debug\.txt|status\.json)$/.test(path);
function filesOf(root, at = root) {
  return readdirSync(at, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesOf(root, join(at, e.name)) : [relative(root, join(at, e.name))])).filter((f) => !runtime(f));
}
if (!existsSync(join(installed, "manifest.json"))) {
  cpSync(hdSource, installed, { recursive: true, filter: (src) => !runtime(src) });
  console.error(`Deck Link's HubDeck plugin put into ${installed}. HubDeck finds plugins when it starts: start the test copy again, then run this again.`);
  process.exit(2);
}
const differs = filesOf(hdSource).filter((f) => !existsSync(join(installed, f)) || !readFileSync(join(installed, f)).equals(readFileSync(join(hdSource, f))));
if (differs.length) {
  console.error(`${installed} is not this repository's plugin (${differs.join(", ")} differ): copy ${hdSource} over it and start the test copy again.`);
  process.exit(2);
}

let failed = 0;
let passed = 0;
function report(ok, what, detail) {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail === undefined ? "" : `\n      ${detail}`}`);
}
async function must(what, result) {
  const r = await result;
  if (r.status !== 200) throw new Error(`${what}: HubDeck answered ${r.status} ${JSON.stringify(r.answer)}`);
  return r.answer;
}
async function until(check, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await sleep(100);
  }
  return false;
}
const logFile = join(folder, "logs", "hubdeck.log");
const hubLog = () => readFileSync(logFile, "utf8");
const logStart = hubLog().length;
const logSince = (at) => hubLog().slice(at);
const linkFile = join(folder, "deck-link", "link.json");
const tokens = new Set([readFileSync(join(folder, "api-token"), "utf8").trim()]);
const readLink = () => {
  const link = JSON.parse(readFileSync(linkFile, "utf8"));
  tokens.add(link.token);
  return link;
};

// the key panel as HubDeck last drew it
let saved = 0;
async function panel(name) {
  const r = await hub.get("deck/keys");
  if (r.status !== 200) return null;
  if (saveIn && name) {
    mkdirSync(saveIn, { recursive: true });
    writeFileSync(join(saveIn, `${String(++saved).padStart(2, "0")}-${name}.jpg`), Buffer.from(r.answer.jpeg, "base64"));
  }
  return r.answer.jpeg;
}
/** Wait until the key panel's picture differs from `from` and stays the same for a moment. */
async function panelAfter(from, name) {
  let now = null;
  await until(async () => {
    now = await panel();
    return now && now !== from;
  });
  await sleep(700);
  return panel(name);
}

let od = null;
const config = join(mkdtempSync(join(tmpdir(), "decklink-check-")), "opendeck");
try {
  // ---- HubDeck's side, before OpenDeck ----
  const catalog = await must("GET catalog", hub.get("catalog"));
  const ours = catalog.actions.filter((a) => a.id.startsWith(`${PLUGIN}/`));
  report(ours.length === 1 && ours[0].id === ACTION && ours[0].name === JSON.parse(readFileSync(join(installed, "manifest.json"), "utf8")).Actions[0].Name, "HubDeck lists the plugin's action, by the name in its manifest", ours.map((a) => `${a.id} "${a.name}"`).join(", "));
  report(/plugin io\.github\.catjak\.decklink\.for-hubdeck: Deck Link [\d.]+ started/.test(hubLog()), "HubDeck started the plugin, and its line is in HubDeck's log", hubLog().split("\n").filter((l) => l.includes(`plugin ${PLUGIN}`)).slice(-1)[0]);
  report(existsSync(linkFile) && (statSync(linkFile).mode & 0o777) === 0o600 && !existsSync(join(installed, "link.json")), "the plugin wrote link.json next to HubDeck's plugins folder (not into the folder HubDeck serves), readable by this user only", existsSync(linkFile) ? (statSync(linkFile).mode & 0o777).toString(8) : "no link.json");
  const firstLink = readLink();

  // ---- a profile of HubDeck's controls set to OpenDeck's keys and dials ----
  let index = await must("GET profiles", hub.get("profiles"));
  let profile = index.profiles.find((p) => p.name === PROFILE);
  if (!profile) {
    await must("create the profile", hub.post("profiles", { name: PROFILE }));
    index = await must("GET profiles", hub.get("profiles"));
    profile = index.profiles.find((p) => p.name === PROFILE);
  }
  // what the plugin stores for a control when its settings page picks an action (lib/controls.mjs)
  const set = (control, where, index, action, name) => must(`set ${control}`, hub.post(`profiles/${profile.id}/controls`, { control, binding: { action: ACTION, params: { control: where, index, action, name, plugin: "Stand-in Plugin", title: "", from: null }, look: {} } }));
  await set("keys.0", "key", 0, standin("Run command"), "Run command");
  await set("keys.1", "key", 1, standin("Mute"), "Mute");
  await set("keys.2", "key", 2, ACTION_UUID, "HubDeck action");
  await set("keys.3", "key", 3, standin("Gone"), "Gone");
  await set("keys.4", "key", 1, standin("Mute"), "Mute");
  await set("dial", "dial", 0, standin("Volume dial"), "Volume dial");
  await set("knobs.0", "dial", 0, standin("Volume dial"), "Volume dial");
  await must("activate", hub.post(`profiles/${profile.id}/activate`));
  await sleep(1500);
  const before = await panel("before-opendeck");
  report(Boolean(before), "the key panel's picture can be read back (GET /api/deck/keys)");

  // ---- OpenDeck's side: the real plugin, the stand-in OpenDeck with real pictures ----
  const half = furnishConfig(config, { source: sdFolder });
  od = await new FakeOpenDeck({ quiet: true, pictures: "png", config }).start();
  od.place({ device: DEV, position: 0, name: "Run command" });
  od.place({ device: DEV, position: 1, name: "Mute", states: 2 });
  const loop = od.place({ device: DEV, position: 2, kind: "own", settings: { profile: profile.id, control: "keys.2", label: "Back to HubDeck", inputs: ["press"] } });
  od.place({ device: DEV, controller: "Encoder", position: 0, name: "Volume dial" });
  let logAt = hubLog().length;
  od.spawnPlugin({ folder: half, env: { DECKLINK_HUBDECK_FOLDER: folder, DECKLINK_OPENDECK_FOLDER: config, DECKLINK_DEBUG: "1", DECKLINK_LINK_MS: "500" } });
  const linked = await until(() => /linked to HubDeck's Deck Link plugin/.test(od.pluginLog.join("\n")) && /OpenDeck's Deck Link plugin linked/.test(logSince(logAt)));
  report(linked && od.devices.has(DEV), "OpenDeck's plugin adds the deck and links to the plugin HubDeck started", od.pluginLog.filter((l) => /deck|link/i.test(l) && !l.includes("debug:")).join(" | "));
  const shown = await panelAfter(before, "pictures");
  report(shown && shown !== before, "HubDeck's keys show OpenDeck's pictures without a press", `key 1 is ${said(od.deviceImage(DEV, 0))}`);

  // ---- presses ----
  const events = (name, from) => od.otherEvents.slice(from).filter((e) => e.name === name);
  let n = od.otherEvents.length;
  await hub.post("test/input", { kind: "keys", index: 0, gesture: "down" });
  await until(() => events("Run command", n).length >= 1, 3000);
  await sleep(500);
  const held = events("Run command", n).map((e) => e.event).join(", ");
  await hub.post("test/input", { kind: "keys", index: 0, gesture: "up" });
  await until(() => events("Run command", n).length >= 2, 3000);
  report(held === "keyDown" && events("Run command", n).map((e) => e.event).join(", ") === "keyDown, keyUp", "keys.0 held and let go: OpenDeck's key 1 goes down, stays down, goes up", `while held: ${held}; after: ${events("Run command", n).map((e) => e.event).join(", ")}`);

  const plain = await panel("after-press");
  n = od.otherEvents.length;
  await hub.post("test/input", { kind: "keys", index: 1, gesture: "press" });
  await until(() => events("Mute", n).length >= 2, 3000);
  const second = await panelAfter(plain, "mute-on");
  report(said(od.deviceImage(DEV, 1)) === "PNG 144x144 Mute state 1" && second !== plain, "a two-state action's new state reaches HubDeck's key without another press", said(od.deviceImage(DEV, 1)));
  await hub.post("test/input", { kind: "keys", index: 1, gesture: "press" });
  const back = await panelAfter(second, "mute-off");
  report(back === plain, "pressed again: HubDeck's key panel is the same picture as before, byte for byte");

  n = od.otherEvents.length;
  await hub.post("test/input", { kind: "keys", index: 1, gesture: "down" });
  await sleep(200);
  await hub.post("test/input", { kind: "keys", index: 4, gesture: "down" });
  await sleep(200);
  await hub.post("test/input", { kind: "keys", index: 1, gesture: "up" });
  await sleep(500);
  const middle = events("Mute", n).map((e) => e.event).join(", ");
  await hub.post("test/input", { kind: "keys", index: 4, gesture: "up" });
  await until(() => events("Mute", n).length >= 2, 3000);
  report(middle === "keyDown" && events("Mute", n).map((e) => e.event).join(", ") === "keyDown, keyUp", "two HubDeck keys on OpenDeck's key 2: down with the first, up with the last", `after the first let go: ${middle}; at the end: ${events("Mute", n).map((e) => e.event).join(", ")}`);
  // Mute back to its first state
  await hub.post("test/input", { kind: "keys", index: 1, gesture: "press" });
  await until(() => events("Mute", n).length >= 4, 3000);

  // turns a moment apart: HubDeck merges turns of a control that queue up together (engine/mod.rs
  // `coalesce_turns`: +3 and -1 at once arrive as +2)
  n = od.otherEvents.length;
  for (const input of [
    { kind: "dial", index: 0, gesture: "turn", value: 3 },
    { kind: "dial", index: 0, gesture: "turn", value: -1 },
    { kind: "dial", index: 0, gesture: "press" },
    { kind: "knobs", index: 0, gesture: "turn", value: 2 },
  ]) {
    await hub.post("test/input", input);
    await sleep(300);
  }
  await until(() => events("Volume dial", n).length >= 5, 3000);
  const dialSeen = events("Volume dial", n).map((e) => `${e.event}${e.ticks ? ` ${e.ticks}` : ""}`).join(", ");
  report(dialSeen === "dialRotate 3, dialRotate -1, dialDown, dialUp, dialRotate 2", "HubDeck's dial turned and pushed, and a knob turned: OpenDeck's dial 1 gets the ticks, down and up", dialSeen);

  n = od.otherEvents.length;
  await hub.post("test/input", { kind: "keys", index: 3, gesture: "press" });
  await sleep(800);
  const notRun = logSince(logStart).split("\n").filter((l) => /keys\.3: not run: OpenDeck has no action any more where "Gone" was/.test(l));
  report(od.otherEvents.length === n && od.dropped.length === 0 && od.exited === null && notRun.length === 1, "a control whose action is no longer on OpenDeck's deck: nothing is sent, nothing fails, one line says to pick again", notRun[0]?.replace(/^\[[^\]]+\]\[[^\]]+\]/, "").trim());
  const firsts = logSince(logStart).split("\n").filter((l) => /keys\.0: first press went through to OpenDeck \("Run command", key 1 of its deck\)/.test(l));
  report(firsts.length === 1, "the first press of a control that went through is in HubDeck's log, once", firsts[0]?.replace(/^\[[^\]]+\]\[[^\]]+\]/, "").trim());

  // ---- the loop ----
  logAt = hubLog().length;
  const odLogAt = od.pluginLog.length;
  n = od.otherEvents.length;
  const alerts = od.alerts[loop] ?? 0;
  for (let i = 0; i < 3; i++) {
    await hub.post("test/input", { kind: "keys", index: 2, gesture: "press" });
    await sleep(400);
  }
  await until(() => (od.alerts[loop] ?? 0) >= alerts + 3, 3000);
  const refusals = od.pluginLog.slice(odLogAt).filter((l) => /would press this deck again; not run/.test(l));
  const ran = logSince(logAt).split("\n").filter((l) => /run|keys\.2/.test(l) && !l.includes(`plugin ${PLUGIN}:`));
  report((od.alerts[loop] ?? 0) === alerts + 3 && refusals.length === 1, "the loop: key 3 of Deck Link's deck is set to run keys.2, which presses that key: not run, one line", `${refusals[0] ?? "no line"}${ran.length ? ` | HubDeck: ${ran.join(" | ")}` : ""}`);

  // ---- HubDeck starts the plugin again after it stops ----
  n = od.otherEvents.length;
  await hub.post("test/input", { kind: "keys", index: 0, gesture: "down" });
  await until(() => events("Run command", n).length >= 1, 3000);
  logAt = hubLog().length;
  const pid = readLink().pid;
  process.kill(pid, "SIGKILL");
  const letGo = await until(() => events("Run command", n).some((e) => e.event === "keyUp"), 5000);
  report(letGo && od.pluginLog.some((l) => /let go of key 1/.test(l)), "the plugin's program killed while keys.0 holds OpenDeck's key 1: OpenDeck lets go of it");
  const restarted = await until(() => /plugin io\.github\.catjak\.decklink\.for-hubdeck stopped/.test(logSince(logAt)) && /plugin io\.github\.catjak\.decklink\.for-hubdeck [\d.]+ started/.test(logSince(logAt)), 12000);
  const relinked = await until(() => /OpenDeck's Deck Link plugin linked/.test(logSince(logAt)), 10000);
  const link = readLink();
  report(restarted && relinked && link.pid !== pid && link.port !== firstLink.port, "HubDeck starts it again; it links again on a new port", logSince(logAt).split("\n").filter((l) => l.includes(PLUGIN)).map((l) => l.replace(/^\[[^\]]+\]\[[^\]]+\]/, "").trim()).join(" | "));
  await hub.post("test/input", { kind: "keys", index: 0, gesture: "up" });
  const again = await panelAfter(null, "after-restart");
  await sleep(1500);
  const settled = await panel("after-restart-settled");
  report(settled === plain, "after the restart HubDeck's keys show OpenDeck's pictures again without a press (the same panel, byte for byte)", again === settled ? "" : "it changed while settling");

  // ---- OpenDeck away ----
  logAt = hubLog().length;
  await od.stop();
  const away = await until(() => /OpenDeck's Deck Link plugin went away/.test(logSince(logAt)), 5000);
  const without = await panelAfter(plain, "opendeck-away");
  for (let i = 0; i < 3; i++) {
    await hub.post("test/input", { kind: "keys", index: 0, gesture: "press" });
    await sleep(300);
  }
  await sleep(1000);
  const notPressed = logSince(logAt).split("\n").filter((l) => /not run: OpenDeck's Deck Link plugin is not linked/.test(l));
  report(away && without !== plain && notPressed.length === 1, "OpenDeck's plugin stops: HubDeck's keys change, three presses give one line", notPressed[0]?.replace(/^\[[^\]]+\]\[[^\]]+\]/, "").trim());

  const all = logSince(logStart) + od.pluginLog.join("\n");
  report([...tokens].every((t) => t && !all.includes(t)), "no token in HubDeck's log or OpenDeck's plugin's log", `${tokens.size} tokens looked for`);
  report(od.dropped.length === 0, "OpenDeck would take every message its plugin sent", JSON.stringify(od.dropped.slice(0, 2)));
} catch (e) {
  report(false, "the check itself", e?.stack ?? String(e));
} finally {
  await od?.stop();
  rmSync(dirname(config), { recursive: true, force: true });
  const desk = (await hub.get("profiles")).answer?.profiles?.find((p) => p.name === "Everyday desk");
  if (desk) await hub.post(`profiles/${desk.id}/activate`);
}
console.log(`\n${passed} passed, ${failed} failed`);
console.log(failed ? `${failed} FAILED` : "all passed");
process.exitCode = failed ? 1 : 0;
