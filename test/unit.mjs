// Unit tests of the parts that need no process: control names, lists, run bodies, folders.
// Run with `npm test` (it runs this file, then e2e.mjs).

import assert from "node:assert/strict";
import { join } from "node:path";

import { defaultFolders, HUBDECK_ID } from "../io.github.catjak.decklink.sdPlugin/lib/hubdeck.mjs";
import { actionGroups, bindingGroups, controlName, defaultsOf, inputsOf, lookOf, parseControl, pickOf, runBody, shortTitle } from "../io.github.catjak.decklink.sdPlugin/lib/hubdeck-lists.mjs";
import { parseArgs } from "../io.github.catjak.decklink.sdPlugin/lib/opendeck.mjs";
import { fixture } from "./fake-hubdeck.mjs";

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

test("control ids are read as HubDeck writes them", () => {
  assert.deepEqual(parseControl("keys.3"), { hub: 1, page: null, kind: "keys", index: 3, gesture: null });
  assert.deepEqual(parseControl("tools/keys.2:hold"), { hub: 1, page: "tools", kind: "keys", index: 2, gesture: "hold" });
  assert.deepEqual(parseControl("h2/keys.0"), { hub: 2, page: null, kind: "keys", index: 0, gesture: null });
  assert.deepEqual(parseControl("h3/mix/keys.14:double"), { hub: 3, page: "mix", kind: "keys", index: 14, gesture: "double" });
  assert.deepEqual(parseControl("dial"), { hub: 1, page: null, kind: "dial", index: null, gesture: null });
  assert.deepEqual(parseControl("h2/dial.1:hold"), { hub: 2, page: null, kind: "dial", index: 1, gesture: "hold" });
  // only h2, h3... name a hub (HubDeck: deck.rs split_hub); h1 or h02 would be a page
  assert.equal(parseControl("h1/keys.0").hub, 1);
  assert.equal(parseControl("h02/keys.0").hub, 1);
});

test("control names are for people", () => {
  assert.equal(controlName("keys.0"), "Key 1");
  assert.equal(controlName("tools/keys.2:hold"), "Key 3 · hold");
  assert.equal(controlName("keys.12:double"), "Key 13 · double press");
  assert.equal(controlName("dial"), "Dial");
  assert.equal(controlName("dial.1"), "Dial 2");
  assert.equal(controlName("knobs.2"), "Knob 3");
  assert.equal(controlName("h2/faders.4"), "Fader 5");
  assert.equal(controlName("rollers.0"), "Roller 1");
});

test("bindings are grouped by profile, hub and page, and what runs nothing is left out", () => {
  const profiles = new Map([fixture.desk, fixture.stream].map((p) => [p.id, p]));
  const { groups, hidden } = bindingGroups(fixture.profiles, profiles, fixture.catalog);
  const desk = groups.filter((g) => g.profile.id === fixture.desk.id);
  assert.deepEqual(
    desk.map((g) => g.place),
    ["", "Page Tools", "Hub 2", "Hub 2 · page Tools"],
  );
  assert.ok(desk.every((g) => g.active), "the desk is the active profile");
  const item = (control) => groups.flatMap((g) => g.items).find((i) => i.control === control && i.profile === fixture.desk.id);
  assert.equal(item("tools/keys.0:hold").name, "Key 1 · hold");
  assert.equal(item("tools/keys.0:hold").label, "Back (hold)");
  assert.equal(item("h2/keys.0").name, "Key 1");
  assert.equal(item("keys.12:double").name, "Key 13 · double press");
  assert.equal(item("keys.13").action, "Go to page");
  assert.equal(item("knobs.2"), undefined, "a control that only lights runs nothing");
  assert.equal(hidden.nothing, 1);
  // keys in order, then the dial and knobs
  const main = desk[0].items.map((i) => i.control);
  assert.ok(main.indexOf("keys.2") < main.indexOf("keys.10"), "keys by number, not by text");
  assert.ok(main.indexOf("keys.12") < main.indexOf("keys.12:double"));
  assert.ok(main.indexOf("keys.14") < main.indexOf("dial"));
  // a timer of a profile off the deck works only on HubDeck's deck
  const timer = groups.flatMap((g) => g.items).find((i) => i.profile === fixture.stream.id && i.control === "keys.5");
  assert.equal(timer.onlyOnDeck, true);
});

test("actions are grouped as the catalog groups them; timers are left out", () => {
  const { groups, hidden } = actionGroups(fixture.catalog);
  assert.equal(groups[0].title, "System");
  const plugin = groups.find((g) => g.title === "Example: counter");
  assert.ok(plugin && plugin.plugin, "a plugin's actions have a group of their own");
  assert.equal(plugin.items[0].action, "dev.hubdeck.example-counter/count");
  assert.ok(!groups.flatMap((g) => g.items).some((i) => i.action === "core.timer"));
  assert.equal(hidden, 3);
});

test("a pick and what it sends", () => {
  assert.equal(pickOf({}), null);
  assert.equal(pickOf({ control: "keys.1" }), null, "a binding needs its profile");
  assert.deepEqual(pickOf({ profile: "p", control: "keys.1", label: "x" }), { type: "binding", profile: "p", control: "keys.1" });
  assert.deepEqual(pickOf({ action: "core.media", params: { command: "next" } }), { type: "action", action: "core.media", params: { command: "next" } });
  assert.deepEqual(pickOf({ action: "core.media", params: [1] }).params, {});
  assert.deepEqual(runBody({ type: "binding", profile: "p", control: "h2/keys.0" }, "down"), { profile: "p", control: "h2/keys.0", kind: "down" });
  assert.deepEqual(runBody({ type: "action", action: "core.mic", params: { mode: "pushToTalk" } }, "up"), { action: "core.mic", params: { mode: "pushToTalk" }, kind: "up" });
  assert.deepEqual(runBody({ type: "action", action: "core.volume", params: {} }, "turn", -2), { action: "core.volume", params: {}, kind: "turn", value: -2 });
});

test("defaults, inputs and looks of actions", () => {
  const media = fixture.catalog.actions.find((a) => a.id === "core.media");
  assert.deepEqual(defaultsOf(media), { command: "playPause" });
  assert.deepEqual(inputsOf({ inputs: ["turn"] }, { turnOnPress: 1 }), ["turn", "press"]);
  assert.deepEqual(lookOf(media, null), { icon: media.icon, label: media.name });
  assert.deepEqual(lookOf(media, { look: { label: "Mine", led: "#ff0000" } }), { label: "Mine", icon: media.icon });
});

test("short titles fit a key", () => {
  assert.equal(shortTitle("Timer"), "Timer");
  assert.equal(shortTitle("Tools page"), "Tools\npage");
  assert.equal(shortTitle("Switch to the stream profile"), "Switch\nto the\nstream…");
  assert.equal(shortTitle("abcdefghijklmnop"), "abcdefgh\nijklmnop");
  assert.equal(shortTitle(""), "");
});

test("HubDeck's data folder on each system", () => {
  const home = "/home/me";
  assert.deepEqual(defaultFolders({ env: {}, platform: "linux", home }), [join(home, ".local/share", HUBDECK_ID)]);
  assert.deepEqual(defaultFolders({ env: { XDG_DATA_HOME: "/data" }, platform: "linux", home }), [join("/data", HUBDECK_ID), join(home, ".local/share", HUBDECK_ID)]);
  assert.deepEqual(defaultFolders({ env: {}, platform: "darwin", home }), [join(home, "Library/Application Support", HUBDECK_ID)]);
  assert.deepEqual(defaultFolders({ env: { APPDATA: "C:\\Users\\me\\AppData\\Roaming" }, platform: "win32", home }), [join("C:\\Users\\me\\AppData\\Roaming", HUBDECK_ID)]);
});

test("OpenDeck's arguments", () => {
  const args = parseArgs(["-port", "57116", "-pluginUUID", "io.github.catjak.decklink.sdPlugin", "-registerEvent", "registerPlugin", "-info", '{"plugin":{"uuid":"x"}}']);
  assert.deepEqual(args, { port: 57116, uuid: "io.github.catjak.decklink.sdPlugin", registerEvent: "registerPlugin", info: { plugin: { uuid: "x" } } });
});

console.log(`${passed} unit tests passed`);
