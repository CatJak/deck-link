// End-to-end test of the deck Deck Link adds to OpenDeck: both real plugin processes, the OpenDeck
// one started as OpenDeck starts it (fake-opendeck.mjs) and the HubDeck one as HubDeck starts it
// (fake-hubdeck.mjs `FakePluginHost`), with HubDeck's local API beside them (fake-hubdeck.mjs
// `FakeHubDeck`). Run with `npm test`.

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, connect } from "node:net";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { FakeOpenDeck, said } from "./fake-opendeck.mjs";
import { FakeHubDeck, FakePluginHost } from "./fake-hubdeck.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sdFolder = join(here, "..", "io.github.catjak.decklink.sdPlugin");
const hdSource = join(here, "..", "io.github.catjak.decklink.hubdeckPlugin");
const scratch = mkdtempSync(join(tmpdir(), "decklink-deck-"));
const data = join(scratch, "hubdeck");
const installed = join(data, "plugins", "deck-link");
const linkFile = join(installed, "link.json");
const DEV = "vd-hubdeck";
const KEY = "io.github.catjak.decklink/key";
const DIAL = "io.github.catjak.decklink/dial";
const quiet = !process.env.VERBOSE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const api = await new FakeHubDeck({ folder: data }).start();
const odEnv = { DECKLINK_HUBDECK_FOLDER: data, DECKLINK_DEBUG: "1", DECKLINK_WATCH_MS: "300", DECKLINK_LINK_MS: "200" };
let od = await new FakeOpenDeck({ quiet }).start();
let host = null;
/** every link token seen, to check that none is ever logged */
const tokens = new Set();
const readLink = () => {
  const link = JSON.parse(readFileSync(linkFile, "utf8"));
  if (link.token) tokens.add(link.token);
  return link;
};
const odLog = () => od.pluginLog.join("\n");
const count = (lines, re) => lines.filter((l) => re.test(l)).length;
const otherSince = (n, name) => od.otherEvents.slice(n).filter((e) => !name || e.name === name);

/** What OpenDeck has on its deck, put back on a new OpenDeck as it keeps it in its profile. */
function furnish(o) {
  o.place({ device: DEV, position: 0, name: "Run command" });
  o.place({ device: DEV, position: 1, name: "Mute", states: 2 });
  const loop = o.place({ device: DEV, position: 2, kind: "own", settings: { profile: api.desk, control: "keys.2", label: "Back to HubDeck", inputs: ["press"] } });
  const media = o.place({ device: DEV, position: 4, kind: "own", settings: { action: "core.media", params: { command: "next" }, label: "Next", inputs: ["press", "turn"] } });
  o.place({ device: DEV, controller: "Encoder", position: 0, name: "Volume dial" });
  const dialLoop = o.place({ device: DEV, controller: "Encoder", position: 1, kind: "own", settings: { action: DIAL, params: { dial: "2" }, label: "Dial back", inputs: ["press", "turn"] } });
  return { loop, media, dialLoop };
}

let placed;
try {
  od.spawnPlugin({ folder: sdFolder, env: odEnv });

  await check("OpenDeck first, HubDeck's plugin not installed: no deck, one line in the log", async () => {
    await od.until(() => od.registered, "the plugin to register");
    await sleep(800);
    assert.equal(od.devices.size, 0, "no deck yet");
    assert.equal(count(od.pluginLog, /Deck Link plugin is not installed/), 1, odLog());
  });

  await check("HubDeck's plugin installed: the deck is added to OpenDeck, 3 rows of 8 keys and 4 dials", async () => {
    cpSync(hdSource, installed, { recursive: true, filter: (src) => !/(link\.json|debug\.txt)$/.test(src) });
    await od.until(() => od.devices.has(DEV), "registerDevice", 3000);
    const d = od.devices.get(DEV);
    assert.deepEqual([d.name, d.rows, d.columns, d.encoders, d.type], ["HubDeck (Deck Link)", 3, 8, 4, 7]);
    assert.ok(od.deviceMessages.some((m) => m.event === "deviceDidConnect" && m.device === DEV));
    // OpenDeck's window drew every key and dial: nothing on them yet
    assert.equal(od.deviceImages.size, 28);
    assert.ok([...od.deviceImages.values()].every((i) => i === null));
    await od.until(() => /installed but not running/.test(odLog()), "the line that HubDeck's plugin does not run");
    await sleep(600);
    assert.equal(count(od.pluginLog, /installed but not running/), 1, "said once, not at every try");
  });

  await check("actions put on the deck in OpenDeck: OpenDeck draws them", async () => {
    placed = furnish(od);
    await od.until(() => said(od.deviceImage(DEV, 0)) === "JPEG 144x144 Run command state 0", "the picture of key 1");
    assert.equal(said(od.deviceImage(DEV, 0, "Encoder")), "JPEG 200x100 Volume dial state 0");
    assert.equal(od.deviceImage(DEV, 3), null, "key 4 has no action");
    await od.until(() => /picture/.test(said(od.deviceImage(DEV, 2)) ?? ""), "Deck Link's own HubDeck action drawn with HubDeck's picture");
  });

  const controls = {
    "keys.0": [KEY, { key: "1" }],
    "keys.1": [KEY, { key: "2" }],
    "keys.5": [KEY, { key: "2" }],
    "keys.2": [KEY, { key: "3" }],
    "keys.3": [KEY, { key: "4" }],
    "keys.4": [KEY, { key: "5" }],
    "keys.7:hold": [KEY, { key: "1" }],
    "tools/keys.0": [KEY, { key: "1" }],
    "keys.8": [KEY, { key: "" }],
    dial: [DIAL, { dial: "1" }],
    "dial.1": [DIAL, { dial: "2" }],
    "knobs.0": [DIAL, { dial: "1" }],
    "keys.9": [DIAL, { dial: "1" }],
  };

  await check("HubDeck starts its plugin: linked, and HubDeck's controls show OpenDeck's pictures without a press", async () => {
    host = new FakePluginHost({ folder: installed, quiet, restartMs: 600 });
    for (const [context, [action, settings]] of Object.entries(controls)) host.show(context, action, settings);
    await host.start();
    await od.until(() => /linked to HubDeck's Deck Link plugin/.test(odLog()), "the link, from OpenDeck's side", 5000);
    await host.until(() => host.logs.some((l) => /OpenDeck's Deck Link plugin linked/.test(l)), "the link, from HubDeck's side");
    readLink();
    await host.until(() => host.looks.get("keys.0")?.image === od.deviceImage(DEV, 0), "key 1's picture on keys.0");
    assert.equal(host.looks.get("keys.0").title, "", "no label over OpenDeck's picture");
    await host.until(() => host.looks.get("tools/keys.0")?.image === od.deviceImage(DEV, 0), "a key on a page too");
    await host.until(() => host.looks.get("keys.3")?.title === "Key 4: empty", "key 4 shown as empty");
    await host.until(() => inner(host.looks.get("dial")?.image) === od.deviceImage(DEV, 0, "Encoder") && inner(host.looks.get("keys.9")?.image) === od.deviceImage(DEV, 0, "Encoder"), "the dials' pictures");
    assert.equal(host.looks.get("keys.3").image, null);
    assert.equal(host.looks.get("keys.8").title, "Pick a key");
    // a dial's 200 x 100 strip, whole, on the round dial and on a square key
    assert.equal(inner(host.looks.get("dial").image), od.deviceImage(DEV, 0, "Encoder"));
    assert.equal(inner(host.looks.get("keys.9").image), od.deviceImage(DEV, 0, "Encoder"));
    assert.ok(!host.looks.has("keys.7:hold"), "a gesture is not drawn (HubDeck draws the key's own binding)");
    assert.ok(!host.looks.has("knobs.0"), "a knob has no screen");
  });

  await check("the link file: readable by this user only, and holds no more than the port and the token", async () => {
    assert.equal(statSync(linkFile).mode & 0o777, 0o600);
    const link = readLink();
    assert.deepEqual(Object.keys(link).sort(), ["pid", "port", "token", "version"]);
    assert.ok(link.token.length >= 32);
  });

  await check("a press: key down and key up on OpenDeck's deck, held as long as on HubDeck; the pressed picture comes back", async () => {
    const n = od.otherEvents.length;
    const seen = host.received.length;
    host.down("keys.0");
    await od.until(() => otherSince(n, "Run command").some((e) => e.event === "keyDown"), "keyDown");
    await sleep(400);
    assert.ok(!otherSince(n, "Run command").some((e) => e.event === "keyUp"), "not let go while HubDeck holds it");
    host.up("keys.0");
    await od.until(() => otherSince(n, "Run command").some((e) => e.event === "keyUp"), "keyUp");
    assert.deepEqual(otherSince(n, "Run command").map((e) => e.event), ["keyDown", "keyUp"]);
    await host.until(() => host.looks.get("keys.0").image === od.deviceImage(DEV, 0) && said(od.deviceImage(DEV, 0)) === "JPEG 144x144 Run command state 0", "the plain picture again");
    const pictures = host.received.slice(seen).filter((m) => m.event === "setImage" && m.context === "keys.0").map((m) => said(m.image));
    assert.ok(pictures.includes("JPEG 144x144 Run command state 0 pressed"), `pressed picture shown: ${pictures}`);
  });

  await check("a two-state action: the new state's picture reaches HubDeck's controls without another press", async () => {
    const n = od.otherEvents.length;
    await host.press("keys.1");
    await od.until(() => otherSince(n, "Mute").some((e) => e.event === "keyUp"), "keyUp");
    await host.until(() => said(host.looks.get("keys.1").image) === "JPEG 144x144 Mute state 1", "state 1 on keys.1");
    assert.equal(said(host.looks.get("keys.5").image), "JPEG 144x144 Mute state 1", "and on the other control set to that key");
  });

  await check("two HubDeck controls on one OpenDeck key: down with the first, up with the last", async () => {
    const n = od.otherEvents.length;
    host.down("keys.1");
    await sleep(100);
    host.down("keys.5");
    await sleep(100);
    host.up("keys.1");
    await sleep(300);
    assert.deepEqual(otherSince(n, "Mute").map((e) => e.event), ["keyDown"], "still held by keys.5");
    host.up("keys.5");
    await od.until(() => otherSince(n, "Mute").length === 2, "keyUp");
    assert.deepEqual(otherSince(n, "Mute").map((e) => e.event), ["keyDown", "keyUp"]);
  });

  await check("a control pressed again while it holds its key (as a `run` of the same control would) is not pressed twice", async () => {
    const n = od.otherEvents.length;
    host.down("keys.0");
    host.down("keys.0");
    await sleep(200);
    host.up("keys.0");
    host.up("keys.0");
    await sleep(300);
    assert.deepEqual(otherSince(n, "Run command").map((e) => e.event), ["keyDown", "keyUp"]);
  });

  await check("a press of a key with no OpenDeck action: nothing happens in OpenDeck, nothing fails", async () => {
    const n = od.otherEvents.length;
    await host.press("keys.3");
    await sleep(300);
    assert.equal(od.otherEvents.length, n);
    assert.deepEqual(od.dropped, []);
    assert.equal(host.looks.get("keys.3").title, "Key 4: empty");
    assert.equal(od.exited, null);
  });

  await check("a press of a control with no OpenDeck key picked: its \"on\" look for a moment, one line for many", async () => {
    const n = od.otherEvents.length;
    const seen = host.received.length;
    const logged = host.logs.length;
    await host.press("keys.8");
    await host.press("keys.8");
    await sleep(900);
    assert.equal(od.otherEvents.length, n);
    const states = host.received.slice(seen).filter((m) => m.event === "setState" && m.context === "keys.8").map((m) => m.state);
    assert.ok(states.includes(true) && states.at(-1) === false, `${states}`);
    assert.equal(count(host.logs.slice(logged), /keys\.8: no OpenDeck key picked/), 1);
  });

  await check("a dial: turns go as ticks, a push as down and up; a knob set to it turns it too", async () => {
    const n = od.otherEvents.length;
    host.turn("dial", 3);
    host.turn("dial", -1);
    await host.press("dial");
    host.turn("knobs.0", 2);
    await od.until(() => otherSince(n, "Volume dial").length >= 5, "five events");
    assert.deepEqual(
      otherSince(n, "Volume dial").map((e) => [e.event, e.ticks]),
      [["dialRotate", 3], ["dialRotate", -1], ["dialDown", undefined], ["dialUp", undefined], ["dialRotate", 2]],
    );
  });

  await check("a HubDeck action on the deck that is not one of Deck Link's runs as from any deck", async () => {
    const n = api.runs.length;
    await host.press("keys.4");
    await od.until(() => api.runs.length >= n + 2, "two runs");
    assert.deepEqual(api.runs.slice(n), [
      { action: "core.media", params: { command: "next" }, kind: "down" },
      { action: "core.media", params: { command: "next" }, kind: "up" },
    ]);
  });

  await check("the loop: OpenDeck's key 3 runs the HubDeck control that presses OpenDeck's key 3; not run, one line", async () => {
    api.profiles.get(api.desk).controls["keys.2"] = { action: KEY, params: { key: "3" }, look: { icon: "square" } };
    const n = api.runs.length;
    const logged = od.pluginLog.length;
    const alerts = od.alerts[placed.loop] ?? 0;
    for (let i = 0; i < 3; i++) await host.press("keys.2", 50);
    await od.until(() => (od.alerts[placed.loop] ?? 0) >= alerts + 3, "an alert at each press");
    await sleep(300);
    assert.equal(api.runs.length, n, "HubDeck was not asked to run it");
    const lines = od.pluginLog.slice(logged).filter((l) => !l.includes("debug:"));
    assert.equal(count(lines, /would press this deck again; not run/), 1, lines.join(" | "));
    assert.ok(od.logMessages.some((l) => /would press this deck again/.test(l)), "also in OpenDeck's log");
    await host.until(() => host.received.some((m) => m.event === "setImage" && m.context === "keys.2" && / alert$/.test(said(m.image) ?? "")), "OpenDeck's alert mark on HubDeck's key");
  });

  await check("the loop on a dial: turning HubDeck's dial that turns OpenDeck's dial set to turn it back; not run", async () => {
    const n = api.runs.length;
    host.turn("dial.1", 2);
    host.turn("dial.1", 1);
    await od.until(() => (od.alerts[placed.dialLoop] ?? 0) >= 2, "the alerts");
    await sleep(300);
    assert.equal(api.runs.length, n);
  });

  await check("HubDeck's plugin crashes while a key is held: OpenDeck lets go of it; HubDeck starts it again and the pictures come back", async () => {
    const n = od.otherEvents.length;
    const linked = count(od.pluginLog, /linked to HubDeck's Deck Link plugin/);
    const oldPort = readLink().port;
    host.down("keys.0");
    await od.until(() => otherSince(n, "Run command").some((e) => e.event === "keyDown"), "keyDown");
    host.crash();
    await od.until(() => otherSince(n, "Run command").some((e) => e.event === "keyUp"), "keyUp after the link ended");
    assert.match(odLog(), /let go of key 1: HubDeck went away while they were held/);
    await od.until(() => count(od.pluginLog, /linked to HubDeck's Deck Link plugin/) > linked, "linked again", 6000);
    assert.notEqual(readLink().port, oldPort, "a new port (and token) after the restart");
    await host.until(() => host.looks.get("keys.0")?.image === od.deviceImage(DEV, 0) && host.looks.get("keys.0")?.title === "", "keys.0's picture again");
    // the released key stays up: HubDeck's later release goes nowhere
    host.up("keys.0");
    await sleep(300);
    assert.deepEqual(otherSince(n, "Run command").map((e) => e.event), ["keyDown", "keyUp"]);
  });

  await check("OpenDeck's plugin stops: HubDeck's controls say so; presses flash the control, one line for many", async () => {
    await od.stop();
    await host.until(() => host.logs.some((l) => /OpenDeck's Deck Link plugin went away/.test(l)), "the line");
    await host.until(() => host.looks.get("keys.0").title === "Key 1: no OpenDeck" && host.looks.get("keys.0").image === null, "keys.0 without OpenDeck");
    assert.equal(host.looks.get("dial").title, "Dial 1: no OpenDeck");
    const seen = host.received.length;
    const logged = host.logs.length;
    for (let i = 0; i < 3; i++) await host.press("keys.0", 20);
    await sleep(900);
    const states = host.received.slice(seen).filter((m) => m.event === "setState" && m.context === "keys.0").map((m) => m.state);
    assert.ok(states.includes(true) && states.at(-1) === false, `the "on" look for a moment: ${states}`);
    assert.equal(count(host.logs.slice(logged), /not pressed: OpenDeck's Deck Link plugin is not linked/), 1, host.logs.slice(logged).join(" | "));
  });

  await check("OpenDeck starts again (HubDeck first this time): the deck comes back, links, pictures without a press", async () => {
    od = await new FakeOpenDeck({ quiet }).start();
    placed = furnish(od);
    od.spawnPlugin({ folder: sdFolder, env: odEnv });
    await od.until(() => od.devices.has(DEV), "the deck", 4000);
    await od.until(() => /linked to HubDeck's Deck Link plugin/.test(odLog()), "linked", 4000);
    await host.until(() => host.looks.get("keys.0")?.image === od.deviceImage(DEV, 0) && od.deviceImage(DEV, 0) !== null, "keys.0's picture");
    assert.equal(host.looks.get("keys.0").title, "");
    assert.equal(inner(host.looks.get("dial").image), od.deviceImage(DEV, 0, "Encoder"));
    const n = od.otherEvents.length;
    await host.press("keys.0");
    await od.until(() => otherSince(n, "Run command").length === 2, "a press goes through");
  });

  await check("a sleeping deck: a press from HubDeck wakes it and still goes through", async () => {
    od.sleepDevice(DEV);
    await sleep(200);
    const n = od.otherEvents.length;
    await host.press("keys.0");
    await od.until(() => otherSince(n, "Run command").length === 2, "keyDown and keyUp");
    assert.equal(od.otherEvents[n].event, "keyUp (only woke the deck)");
    assert.deepEqual(otherSince(n, "Run command").map((e) => e.event), ["keyDown", "keyUp"]);
    assert.deepEqual(od.dropped, []);
  });

  await check("a wrong token in the link file: not linked, one line on each side; the right one links again", async () => {
    await od.stop();
    const good = readFileSync(linkFile, "utf8");
    writeFileSync(linkFile, JSON.stringify({ ...JSON.parse(good), token: "0".repeat(64) }), { mode: 0o600 });
    const hostLogged = host.logs.length;
    od = await new FakeOpenDeck({ quiet }).start();
    placed = furnish(od);
    od.spawnPlugin({ folder: sdFolder, env: odEnv });
    await od.until(() => /refused the link: the token/.test(odLog()), "refused", 4000);
    await sleep(800);
    assert.equal(count(od.pluginLog, /refused the link/), 1, "said once, though it tries again");
    assert.ok(!/linked to HubDeck's/.test(odLog()));
    assert.equal(count(host.logs.slice(hostLogged), /refused a link to OpenDeck: it did not prove/), 1, "once on HubDeck's side too");
    writeFileSync(linkFile, JSON.stringify({ version: 1, port: JSON.parse(good).port, pid: 1 }), { mode: 0o600 });
    await od.until(() => /has no port or no token/.test(odLog()), "no token", 3000);
    await sleep(600);
    assert.equal(count(od.pluginLog, /has no port or no token/), 1);
    writeFileSync(linkFile, good, { mode: 0o600 });
    await od.until(() => /linked to HubDeck's Deck Link plugin/.test(odLog()), "linked with the right file", 4000);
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
    await od.stop();
    writeFileSync(linkFile, JSON.stringify({ ...JSON.parse(good), port: rogue.address().port }), { mode: 0o600 });
    od = await new FakeOpenDeck({ quiet }).start();
    placed = furnish(od);
    od.spawnPlugin({ folder: sdFolder, env: odEnv });
    await od.until(() => /did not prove it is HubDeck's Deck Link plugin/.test(odLog()), "the rogue refused", 4000);
    await sleep(600);
    assert.equal(count(od.pluginLog, /did not prove it is HubDeck's/), 1);
    assert.ok(!/linked to HubDeck's/.test(odLog()));
    rogue.close();
    writeFileSync(linkFile, good, { mode: 0o600 });
    await od.until(() => /linked to HubDeck's Deck Link plugin/.test(odLog()), "linked", 4000);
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
    assert.ok(host.logs.slice(hostLogged).some((l) => /refused a link to OpenDeck/.test(l)));
    const n = od.otherEvents.length;
    await host.press("keys.0");
    await od.until(() => otherSince(n, "Run command").length === 2, "the real link still works");
  });

  await check("OpenDeck clears the deck's screen: HubDeck's controls show its keys as empty", async () => {
    od.clearScreen(DEV);
    await host.until(() => host.looks.get("keys.0").title === "Key 1: empty" && host.looks.get("dial").title === "Dial 1: empty", "empty");
  });

  await check("a Stream Deck key's HubDeck action still runs beside the deck (milestone 1)", async () => {
    const key = od.addKey({ position: 0, settings: { action: "core.media", params: { command: "next" }, label: "Next", inputs: ["press"] } });
    const n = api.runs.length;
    await od.press(key);
    await od.until(() => api.runs.length >= n + 2, "two runs");
  });

  await check("HubDeck closes the connection: its plugin stops and takes the link file away", async () => {
    host.held = true;
    const exits = host.exits.length;
    host.socket.close();
    await host.until(() => host.exits.length > exits, "the plugin to stop");
    assert.equal(host.exits.at(-1).code, 0);
    assert.throws(() => statSync(linkFile), /ENOENT/);
    await od.until(() => /the link to HubDeck's Deck Link plugin closed/.test(odLog()), "OpenDeck's side notices");
    await od.until(() => /installed but not running/.test(od.pluginLog.slice(-5).join("\n")), "and waits for it", 3000);
  });

  await check("every message either plugin sent is one its app takes, and no token is ever logged", async () => {
    assert.deepEqual(od.dropped, []);
    assert.deepEqual(host.errorsSent, []);
    const logs = [od.pluginLog, od.logMessages, host.pluginLog, host.logs].map((l) => l.join("\n"));
    for (const token of [...tokens, host.token, api.token]) for (const log of logs) assert.ok(!log.includes(token), "a token in a log");
    assert.ok(tokens.size >= 2, "tokens of two runs of HubDeck's plugin were looked for");
  });

  console.log(`\nAll ${step} deck checks passed.`);
} catch (e) {
  console.error(`\nnot ok ${step}:`, e);
  console.error("\nOpenDeck's plugin's log:\n" + od.pluginLog.map((l) => "  " + l).join("\n"));
  console.error("\nHubDeck's plugin's log:\n" + [...(host?.pluginLog ?? []), ...(host?.logs ?? [])].map((l) => "  " + l).join("\n"));
  process.exitCode = 1;
} finally {
  await od.stop();
  await host?.stop();
  await api.stop();
  rmSync(scratch, { recursive: true, force: true });
}
