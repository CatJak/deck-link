// Unit tests of the parts that need no process: control names, lists, run bodies, folders.
// Run with `npm test` (it runs this file, then e2e.mjs).

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { HubDeck, HUBDECK_ID, anotherUserListens, defaultFolders } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/hubdeck.mjs";
import { actionGroups, bindingGroups, choices, controlName, defaultsOf, inputsOf, lookOf, parseControl, pickOf, runBody, shortTitle } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/hubdeck-lists.mjs";
import { fieldOf, fieldsOf, nestedActions, paramsForLog, pickLists, shownNow, usedNames } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/hubdeck-fields.mjs";
import { keyPicture } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/key-picture.mjs";
import { parseArgs } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/opendeck.mjs";
import { DEVICE, HUBDECK_ACTION, HUBDECK_PLUGIN_FOLDER, HUBDECK_PLUGIN_UUID, OWN_PLUGIN, findHubDeckPlugin, isDeckLinkAction } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/deck.mjs";
import { LINK_FILE, LinkClient, LinkServer, proof } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/link.mjs";
import { OpenDeckFiles, checkedVersion, configFolders, isOwnDeck, nextDeckId, profileProblem, slotName, summary } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/opendeck-files.mjs";
import { Apps } from "../for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin/lib/apps.mjs";
import { Controls, targetOf } from "../for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin/lib/controls.mjs";
import { startedByHubDeck } from "../for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin/lib/host.mjs";
import { NEEDS, OPENDECK_HALF, atLeast, configFolders as openDeckFoldersFromHubDeck, lookAtOpenDeck } from "../for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin/lib/opendeck-side.mjs";
import { SC_NEEDS } from "../for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin/lib/streamcontroller-side.mjs";
import { alertPicture, fitted, screenOf, shortTitle as keyTitle } from "../for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin/lib/pictures.mjs";
import { APPS, TITLES, chainOf, pluginLog, pressLine, standingOf, statusOf } from "../for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin/lib/words.mjs";
import { RUN_SWITCH, RUN_SWITCH_PLACE, RunSwitch, readRunSwitch, runSwitchLine } from "../for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin/lib/run-switch.mjs";
import { RUN_SWITCH as OD_RUN_SWITCH, RUN_SWITCH_PLACE as OD_RUN_SWITCH_PLACE } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/hubdeck.mjs";
import { FakeHubDeck, fixture, placeOf, safeDataUri } from "./fake-hubdeck.mjs";
import { SettingsPage, listsOf, stateOf } from "./hubdeck-page.mjs";
import { settingsPage } from "./opendeck-page.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sd = join(root, "for-opendeck", "io.github.catjak.decklink.sdPlugin");
const hd = join(root, "for-hubdeck", "io.github.catjak.decklink.for-hubdeck.sdPlugin");
const sc = join(root, "for-streamcontroller", "io_github_catjak_decklink");
const json = (path) => JSON.parse(readFileSync(path, "utf8"));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

await test("control ids are read as HubDeck writes them", () => {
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

await test("control names are for people", () => {
  assert.equal(controlName("keys.0"), "Key 1");
  assert.equal(controlName("tools/keys.2:hold"), "Key 3 · hold");
  assert.equal(controlName("keys.12:double"), "Key 13 · double press");
  assert.equal(controlName("dial"), "Dial");
  assert.equal(controlName("dial.1"), "Dial 2");
  assert.equal(controlName("knobs.2"), "Knob 3");
  assert.equal(controlName("h2/faders.4"), "Fader 5");
  assert.equal(controlName("rollers.0"), "Roller 1");
});

await test("bindings are grouped by profile, hub and page, and what runs nothing is left out", () => {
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

await test("actions are grouped as the catalog groups them; timers are left out", () => {
  const { groups, hidden } = actionGroups(fixture.catalog);
  assert.equal(groups[0].title, "System");
  const plugin = groups.find((g) => g.title === "Example: counter");
  assert.ok(plugin && plugin.plugin, "a plugin's actions have a group of their own");
  assert.equal(plugin.items[0].action, "dev.hubdeck.example-counter/count");
  assert.ok(!groups.flatMap((g) => g.items).some((i) => i.action === "core.timer"));
  assert.equal(hidden, 3);
});

await test("every kind of setting HubDeck has gets a field of its own", () => {
  const widgets = new Map();
  for (const a of fixture.catalog.actions) for (const f of fieldsOf(a)) widgets.set(f.kind, [...new Set([...(widgets.get(f.kind)?.split(" or ") ?? []), f.widget])].sort().join(" or "));
  // the 18 kinds of HubDeck's actions.rs `ParamKind`, all of them in the catalog
  assert.deepEqual(Object.fromEntries([...widgets].sort()), {
    app: "text",
    audioDevice: "text",
    game: "text",
    hotkey: "hotkey",
    midiPort: "text",
    modes: "modes",
    named: "text",
    number: "number",
    page: "choice",
    petFit: "fit",
    picture: "picture",
    place: "text",
    profile: "choice",
    secret: "secret",
    select: "choice",
    steps: "steps",
    target: "text",
    text: "lines or text",
  });
  const of = (id, key) => fieldsOf(fixture.catalog.actions.find((a) => a.id === id)).find((f) => f.key === key);
  // where each one's choices come from
  assert.deepEqual([of("core.launch", "target").from, of("core.launch", "target").browse], ["programs", "file"]);
  assert.equal(of("core.game", "game").from, "games");
  assert.equal(of("core.hotkey", "keys").from, "specialKeys");
  assert.deepEqual([of("core.profile", "profile").from, of("core.page", "page").from, of("core.page", "page").empty], ["profiles", "pages", "The main page"]);
  assert.equal(of("spotify.add", "playlist").from, "playlists");
  // what HubDeck's API has no list of is typed, with the names already used offered and a hint that says so
  assert.equal(of("obs.scene", "scene").from, "used:named:obs.scene");
  assert.match(of("obs.scene", "scene").hint, /exactly as OBS has it/);
  assert.equal(of("core.sound", "device").from, "used:audioDevice");
  assert.match(of("core.live", "place").hint, /Name\|latitude\|longitude/);
  assert.equal(of("core.pet", "bodyFit").needs, "body");
  assert.equal(of("core.multi", "steps").conditions.length, 9);
  // a kind of a later HubDeck: its value as JSON, and it says so
  const later = fieldOf({ key: "x", label: "X", type: "somethingNew" });
  assert.deepEqual([later.widget, later.kind], ["json", "somethingNew"]);
  assert.match(later.hint, /does not know yet/);
  // a setting shows when the one it depends on has one of the values, or is set
  const live = fieldsOf(fixture.catalog.actions.find((a) => a.id === "core.live"));
  const shown = (params) => live.filter((f) => shownNow(f, params)).map((f) => f.key);
  assert.ok(shown({ source: "url" }).includes("secret") && !shown({ source: "weather" }).includes("secret"));
  assert.ok(shown({ source: "weather" }).includes("place"));
  assert.ok(!shownNow(of("core.pet", "bodyFit"), {}) && shownNow(of("core.pet", "bodyFit"), { body: "cat.png" }));
});

await test("what the fields pick from: steps, modes, names already used, HubDeck's programs", () => {
  const { steps, modes } = nestedActions(fixture.catalog, new Set(["core.timer", "core.clock", "core.pomodoro"]));
  const ids = (list) => list.map((i) => i.action);
  assert.ok(ids(steps).includes("core.launch") && !ids(steps).includes("core.multi") && !ids(steps).includes("core.toggle") && !ids(steps).includes("core.timer"));
  assert.ok(ids(modes).includes("core.volume") && !ids(modes).includes("core.modes") && !ids(modes).includes("core.launch"));
  assert.match(steps[0].label, / · /);
  const profiles = new Map([
    ["a", { controls: { "keys.0": { action: "obs.scene", params: { scene: "Gaming" } }, "keys.1": { action: "core.multi", params: { steps: [{ action: "obs.scene", params: { scene: " Break " } }] } } } }],
    ["b", { controls: { "keys.0": { action: "obs.scene", params: { scene: "Gaming" } }, "keys.1": { action: "core.sound", params: { device: "Headset" } } } }],
  ]);
  assert.deepEqual(usedNames(profiles, fixture.catalog), { audioDevice: ["Headset"], "named:obs.scene": ["Break", "Gaming"] });
  const all = choices(fixture.profiles, new Map([[fixture.desk.id, fixture.desk], [fixture.stream.id, fixture.stream]]), fixture.catalog);
  assert.deepEqual(Object.keys(all), ["profiles", "pages", "specialKeys", "steps", "modes", "used"]);
  assert.equal(all.specialKeys.length, fixture.catalog.specialKeys.length);
  const picks = pickLists(
    { installed: [{ name: "Files", target: "nautilus", exe: "nautilus" }, { name: "Twice", target: "nautilus", exe: "" }], recent: [{ exe: "obs", title: "OBS", running: true }] },
    [{ name: "Portal 2", target: "steam://rungameid/620" }],
    { connected: true, playlists: [{ name: "Morning", playlist: "spotify:playlist:1" }] },
  );
  assert.deepEqual(picks.programs, [{ value: "nautilus", label: "Files" }]);
  assert.deepEqual(picks.apps, [{ value: "obs", label: "obs (OBS)" }, { value: "nautilus", label: "nautilus (Files)" }]);
  assert.deepEqual(picks.games, [{ value: "steam://rungameid/620", label: "Portal 2" }]);
  assert.deepEqual([picks.playlists, picks.playlistsConnected], [[{ value: "spotify:playlist:1", label: "Morning" }], true]);
  // lists that could not be read are empty lists
  assert.deepEqual(pickLists(null, null, null), { programs: [], apps: [], games: [], playlists: [], playlistsConnected: false });
  // a log line says which settings are set, never what they are
  assert.equal(paramsForLog({ secret: "tok-1", source: "url" }), "settings secret, source");
  assert.equal(paramsForLog({}), "no settings");
});

/** The lists as the plugin sends them to OpenDeck's settings page (action.mjs, `#listsNow`), from the fixtures. */
function listsOfFixtures() {
  const profiles = new Map([fixture.desk, fixture.stream].map((p) => [p.id, p]));
  return { type: "lists", ok: true, run: "on", hasRun: true, folder: "/hubdeck", bindings: bindingGroups(fixture.profiles, profiles, fixture.catalog), actions: actionGroups(fixture.catalog), choices: choices(fixture.profiles, profiles, fixture.catalog) };
}

await test("OpenDeck's settings page asks for Spotify's playlists once a field for them is seen, not before", () => {
  const asked = (page) => page.sent.filter((m) => m.type === "playlists").length;
  const other = settingsPage({ settings: { action: "core.media", params: { command: "next" } } });
  other.fromPlugin(listsOfFixtures());
  other.see();
  assert.equal(asked(other), 0, "an action without such a field");

  const page = settingsPage({ settings: { action: "spotify.add", params: { playlist: "" } } });
  page.$("form").parent.hidden = true; // OpenDeck loads the page of every key and shows one
  page.fromPlugin(listsOfFixtures());
  page.see();
  assert.equal(asked(page), 0, "a page nobody sees");
  page.$("form").parent.hidden = false;
  page.see();
  page.see();
  assert.equal(asked(page), 1);
  const pick = page.$("form").querySelector(".pick");
  assert.equal(pick.hidden, true, "nothing to pick from yet");
  page.fromPlugin({ type: "more", ...pickLists(null, null, { connected: true, playlists: [{ name: "Morning", playlist: "spotify:playlist:1" }] }) });
  assert.deepEqual([pick.hidden, pick.options.map((o) => o.textContent)], [false, ["Pick…", "Morning"]]);
});

await test("OpenDeck's settings page: the list is one stop for Tab; arrow keys, Home and End in it; a pick keeps the focus", () => {
  const page = settingsPage();
  page.fromPlugin(listsOfFixtures());
  const rows = () => page.$("list").querySelectorAll(".item");
  // rows by their number: the page's own objects are far too much to print when a test fails
  const stops = () => rows().flatMap((r, i) => (r.tabIndex === 0 ? [i] : []));
  const at = () => rows().indexOf(page.active);
  const press = (key) => page.active.fire("keydown", { key });
  assert.ok(rows().length > 20);
  assert.deepEqual(stops(), [0], "nothing picked: the first row");
  rows()[0].focus();
  const seen = ["ArrowUp", "ArrowDown", "ArrowDown", "ArrowUp", "End", "ArrowDown", "Home", "ArrowDown", "ArrowDown"].map((key) => (assert.ok(press(key).defaultPrevented), at()));
  const last = rows().length - 1;
  assert.deepEqual(seen, [0, 1, 2, 1, last, last, 0, 1, 2]);
  assert.equal(press("a").defaultPrevented, false);
  press("Enter");
  assert.deepEqual([at(), stops(), rows()[2].getAttribute("aria-selected")], [2, [2], "true"], "picked, and the keyboard is still there");
  assert.equal(page.messages.at(-1).event, "setSettings");
  press("ArrowDown");
  assert.equal(at(), 3);
  // Tab comes back to the row it left, a list with other rows to the one picked, else to the first
  page.$("search").focus();
  assert.deepEqual(stops(), [3]);
  page.$("tab-actions").click();
  assert.deepEqual([stops(), page.active.id], [[0], "search"], "the focus is not taken from elsewhere");
  page.$("tab-bindings").click();
  assert.deepEqual(stops(), [2]);
});

await test("a pick and what it sends", () => {
  assert.equal(pickOf({}), null);
  assert.equal(pickOf({ control: "keys.1" }), null, "a binding needs its profile");
  assert.deepEqual(pickOf({ profile: "p", control: "keys.1", label: "x" }), { type: "binding", profile: "p", control: "keys.1" });
  assert.deepEqual(pickOf({ action: "core.media", params: { command: "next" } }), { type: "action", action: "core.media", params: { command: "next" } });
  assert.deepEqual(pickOf({ action: "core.media", params: [1] }).params, {});
  assert.deepEqual(runBody({ type: "binding", profile: "p", control: "h2/keys.0" }, "down"), { profile: "p", control: "h2/keys.0", kind: "down" });
  assert.deepEqual(runBody({ type: "action", action: "core.mic", params: { mode: "pushToTalk" } }, "up"), { action: "core.mic", params: { mode: "pushToTalk" }, kind: "up" });
  assert.deepEqual(runBody({ type: "action", action: "core.volume", params: {} }, "turn", -2), { action: "core.volume", params: {}, kind: "turn", value: -2 });
});

await test("defaults, inputs and looks of actions", () => {
  const media = fixture.catalog.actions.find((a) => a.id === "core.media");
  assert.deepEqual(defaultsOf(media), { command: "playPause" });
  assert.deepEqual(inputsOf({ inputs: ["turn"] }, { turnOnPress: 1 }), ["turn", "press"]);
  assert.deepEqual(lookOf(media, null), { icon: media.icon, label: media.name });
  assert.deepEqual(lookOf(media, { look: { label: "Mine", led: "#ff0000" } }), { label: "Mine", icon: media.icon });
});

await test("short titles fit a key", () => {
  assert.equal(shortTitle("Timer"), "Timer");
  assert.equal(shortTitle("Tools page"), "Tools\npage");
  assert.equal(shortTitle("Switch to the stream profile"), "Switch\nto the\nstream…");
  assert.equal(shortTitle("abcdefghijklmnop"), "abcdefgh\nijklmnop");
  // an emoji is one letter and stays whole: at the end of a line, where the title is cut, joined ones, flags
  assert.equal(shortTitle("abcdefg😀hi"), "abcdefg😀\nhi");
  assert.equal(shortTitle("one two three four 5678😀😀😀😀😀"), "one two\nthree\nfour…");
  assert.equal(shortTitle("a b c d e f g h 123456😀😀 i"), "a b c d\ne f g h\n123456😀…");
  assert.equal(shortTitle("👨‍👩‍👧‍👦👍🏽🇩🇪🇫🇷❤️1️⃣éxyz"), "👨‍👩‍👧‍👦👍🏽🇩🇪🇫🇷❤️1️⃣éx\nyz");
  assert.equal(shortTitle(""), "");
});

await test("HubDeck's data folder on each system", () => {
  const home = "/home/me";
  assert.deepEqual(defaultFolders({ env: {}, platform: "linux", home }), [join(home, ".local/share", HUBDECK_ID)]);
  assert.deepEqual(defaultFolders({ env: { XDG_DATA_HOME: "/data" }, platform: "linux", home }), [join("/data", HUBDECK_ID), join(home, ".local/share", HUBDECK_ID)]);
  assert.deepEqual(defaultFolders({ env: {}, platform: "darwin", home }), [join(home, "Library/Application Support", HUBDECK_ID)]);
  assert.deepEqual(defaultFolders({ env: { APPDATA: "C:\\Users\\me\\AppData\\Roaming" }, platform: "win32", home }), [join("C:\\Users\\me\\AppData\\Roaming", HUBDECK_ID)]);
});

await test("HubDeck's token is not sent to another user's program on HubDeck's old port", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "decklink-port-"));
  const hub = await new FakeHubDeck({ folder: join(scratch, "hubdeck") }).start();
  try {
    // Linux's lists of sockets (/proc/net/tcp, tcp6), `[address, state, uid]` on the port of the stand-in
    const net = join(scratch, "net");
    const listed = (tcp, tcp6 = []) => {
      const line = ([address, state, uid], port = hub.port.toString(16).toUpperCase().padStart(4, "0")) =>
        `   1: ${address}:${port} ${"0".repeat(address.length)}:0000 ${state} 00000000:00000000 00:00000000 00000000 ${String(uid).padStart(5)}        0 357645 1 0000000062011c3c 100 0 0 10 0`;
      mkdirSync(net, { recursive: true });
      for (const [name, rows] of [["tcp", tcp], ["tcp6", tcp6]]) {
        writeFileSync(join(net, name), ["  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode", line(["0100007F", "0A", 0], "0016"), ...rows.map((r) => line(r)), ""].join("\n"));
      }
    };
    const me = 1000;
    const other = 1001;
    const [local, every, elsewhere] = ["0100007F", "00000000", "0200007F"]; // as a little-endian computer lists them
    const others = (...rows) => (listed(...rows), anotherUserListens(hub.port, net, me));
    for (const address of [local, every]) assert.deepEqual([await others([[address, "0A", me]]), await others([[address, "0A", other]])], [false, true], address);
    for (const address of [`0000000000000000FFFF0000${local}`, "0".repeat(32)]) assert.deepEqual([await others([], [[address, "0A", me]]), await others([], [[address, "0A", other]])], [false, true], address);
    // nothing listens; a connection, not a listener; a listener that hears nothing from 127.0.0.1; both users
    for (const rows of [[], [[local, "01", other], [elsewhere, "0A", other]], [[every, "0A", other], [local, "0A", me]]]) assert.equal(await others(rows), false);
    assert.equal(await anotherUserListens(hub.port, join(scratch, "no such folder"), me), false);

    const log = [];
    const mine = process.getuid();
    listed([[local, "0A", mine]]);
    const hd = new HubDeck({ folder: hub.folder, log: (line) => log.push(line), sockets: net });
    await hd.state();
    const asked = hub.requests.length;
    listed([[local, "0A", mine + 1]]);
    for (let i = 0; i < 3; i++) await assert.rejects(hd.run({ action: "core.media", params: {}, kind: "down" }), { kind: "not-running" });
    assert.equal(hub.requests.length, asked, "nothing reached the other user's program");
    assert.deepEqual(log.slice(1), [`HubDeck is not running. Port ${hub.port}, where it was, belongs to another user of this computer: nothing is sent to it.`], "said once");
    listed([[local, "0A", mine]]);
    await hd.state();
    assert.match(log.at(-1), /HubDeck answers again/);
  } finally {
    await hub.stop();
    rmSync(scratch, { recursive: true, force: true });
  }
});

await test("OpenDeck's arguments", () => {
  const args = parseArgs(["-port", "57116", "-pluginUUID", "io.github.catjak.decklink.sdPlugin", "-registerEvent", "registerPlugin", "-info", '{"plugin":{"uuid":"x"}}']);
  assert.deepEqual(args, { port: 57116, uuid: "io.github.catjak.decklink.sdPlugin", registerEvent: "registerPlugin", info: { plugin: { uuid: "x" } } });
});

await test("the link's code is the same in both plugin folders", () => {
  assert.equal(readFileSync(join(hd, "lib", "link.mjs"), "utf8"), readFileSync(join(sd, "lib", "link.mjs"), "utf8"));
});

await test("the link's proofs: each side's own, and only with the token", () => {
  const token = "a".repeat(64);
  assert.equal(proof(token, "opendeck", "n1"), proof(token, "opendeck", "n1"));
  assert.notEqual(proof(token, "opendeck", "n1"), proof(token, "hubdeck", "n1"), "one side's answer is not the other's");
  assert.notEqual(proof(token, "opendeck", "n1"), proof(token, "opendeck", "n2"));
  assert.notEqual(proof(token, "opendeck", "n1"), proof("b".repeat(64), "opendeck", "n1"));
  assert.ok(!proof(token, "opendeck", "n1").includes(token));
});

await test("the link: a program without the token gets a few lines, one bad line ends it, the log says it once, and many of them do not keep the plugin out", async () => {
  const folder = mkdtempSync(join(tmpdir(), "decklink-link-"));
  const logs = [];
  const server = await new LinkServer({ folder, log: (l) => logs.push(l) }).start();
  const sockets = [];
  /** Connect, send `text` once the server has greeted, and give what came back when it is closed (null: still open after `ms`). */
  const stranger = (text, ms = 1500) =>
    new Promise((resolve) => {
      const s = connect({ host: "127.0.0.1", port: server.port });
      sockets.push(s);
      let got = "";
      s.once("data", () => s.write(text));
      s.on("data", (d) => (got += d));
      s.on("error", () => {});
      s.on("close", () => resolve(got));
      setTimeout(() => resolve(null), ms).unref();
    });
  const got = [];
  let client = null;
  let rogue = null;
  try {
    // bad lines: closed at the first one, long before the handshake's time is up
    for (const text of ["no JSON\n".repeat(5000), "[1]\n", "\n".repeat(5000), "x".repeat(5000)]) assert.notEqual(await stranger(text), null, `closed: ${text.slice(0, 10)}`);
    assert.equal(logs.length, 1, logs.slice(0, 5).join(" | "));
    assert.match(logs[0], /^refused a link to OpenDeck: a program connected that is not Deck Link's plugin \(not JSON\)\.$/);
    // a hello without the token, again and again on one connection: refused once, and said in words of its own
    const answer = await stranger(`${JSON.stringify({ type: "hello", version: 1, nonce: "x", proof: "0" })}\n`.repeat(20));
    assert.equal(answer.split('"refused"').length - 1, 1, answer);
    await stranger(`${JSON.stringify({ type: "hello", nonce: "x" })}\n`);
    assert.equal(logs.length, 2, logs.join(" | "));
    assert.match(logs[1], /^refused a link to OpenDeck: it did not prove it read this plugin's link file/);
    // connections that say nothing: only some are kept, and the plugin still gets in between them
    const idle = Array.from({ length: 300 }, () => {
      const s = connect({ host: "127.0.0.1", port: server.port });
      s.on("error", () => {});
      s.on("close", () => (s.gone = true));
      s.resume();
      sockets.push(s);
      return s;
    });
    await Promise.all(idle.map((s) => new Promise((r) => (s.once("connect", r), s.once("close", r)))));
    client = new LinkClient({ find: () => join(folder, LINK_FILE), retryMs: 100 });
    server.on("message", (m) => got.push(m));
    const up = new Promise((r) => client.once("up", r));
    client.start();
    await up;
    await new Promise((r) => setTimeout(r, 200));
    const open = idle.filter((s) => !s.gone).length;
    assert.ok(open <= 64, `${open} of 300 still open`);
    client.send({ type: "hello", version: "0.4.0" });
    client.send({ type: "big", text: "y".repeat(20_000) });
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(got.map((m) => m.type), ["hello", "big"], "after the proof, lines of any length");
    assert.equal(logs.length, 2);
    client.close();
    // the other way round: a program on HubDeck's plugin's old port
    rogue = createServer((s) => {
      s.on("error", () => {});
      s.write("no JSON\n".repeat(50));
    });
    await new Promise((r) => rogue.listen(0, "127.0.0.1", r));
    writeFileSync(join(folder, "rogue.json"), JSON.stringify({ port: rogue.address().port, token: "t" }));
    const said = [];
    client = new LinkClient({ find: () => join(folder, "rogue.json"), retryMs: 50, log: (l) => said.push(l) });
    client.start();
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(said, [`the program on port ${rogue.address().port} did not prove it is HubDeck's Deck Link plugin; not linked.`]);
  } finally {
    client?.close();
    for (const s of sockets) s.destroy();
    rogue?.close();
    await server.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

await test("one version in the three manifests and package.json", () => {
  const version = json(join(root, "package.json")).version;
  assert.equal(version, "0.4.2");
  assert.equal(json(join(sd, "manifest.json")).Version, version);
  assert.equal(json(join(hd, "manifest.json")).Version, version);
  assert.equal(json(join(sc, "manifest.json")).version, version);
  assert.equal(json(join(root, "package-lock.json")).version, version);
  // what the links say more since 0.4.0 can be left out: a half of 0.4.0 still links with the others of this version
  assert.deepEqual([NEEDS, SC_NEEDS], ["0.4.0", "0.4.0"], "the first versions of the other halves that HubDeck's half links with");
  assert.ok(atLeast(version, NEEDS) && atLeast(version, SC_NEEDS));
});

await test("HubDeck's `run` switch as HubDeck's own plugin reads it: on, off, or not known; said once per change, and no token in it", async () => {
  const folder = mkdtempSync(join(tmpdir(), "decklink-run-"));
  const api = await new FakeHubDeck({ folder }).start();
  try {
    assert.equal(await readRunSwitch(folder), "on");
    assert.equal(api.requests.at(-1).path, "/api/state", "HubDeck's own word, from its local API");
    api.mode = "off";
    assert.equal(await readRunSwitch(folder), "off");
    api.mode = "no-run";
    assert.equal(await readRunSwitch(folder), "unknown", "a HubDeck from before the switch");
    assert.equal(await readRunSwitch(join(folder, "nowhere")), "unknown", "no data folder");
    writeFileSync(join(folder, "api-token"), "not-the-token");
    assert.equal(await readRunSwitch(folder), "unknown", "refused");
    api.writeFiles();
    await api.stop();
    assert.equal(await readRunSwitch(folder), "unknown", "HubDeck's API away");
    await api.start();

    const lines = [];
    let stand = "off";
    const run = new RunSwitch({ folder, log: (l) => lines.push(l), forMs: 0, read: async () => stand });
    assert.equal(run.stand, "unknown");
    assert.equal(await run.now(), "off");
    assert.equal(await run.now(), "off");
    assert.equal(lines.length, 1, "once, not at every look");
    assert.ok(lines[0].includes(`"${RUN_SWITCH}" is off`) && lines[0].includes(RUN_SWITCH_PLACE) && /HubDeck's own controls are not affected/.test(lines[0]), lines[0]);
    stand = "unknown";
    assert.equal(await run.now(), "off", "the API not answering for a moment is no news about the switch");
    stand = "on";
    assert.equal(await run.now(), "on");
    assert.equal(lines.length, 2);
    assert.match(lines[1], /is on: keys of OpenDeck and StreamController set to "HubDeck action" run again/);
    assert.equal(await run.now(), "on");
    assert.equal(lines.length, 2);
    // found on at the start: nothing to say
    const quiet = [];
    await new RunSwitch({ folder, log: (l) => quiet.push(l), read: async () => "on" }).now();
    assert.deepEqual(quiet, []);
    assert.equal(runSwitchLine("unknown", "on"), "");
    // asked at most every `forMs`, however many pages ask
    let asked = 0;
    const slow = new RunSwitch({ folder, forMs: 60000, read: async () => (asked++, "off") });
    await Promise.all([slow.now(), slow.now(), slow.now()]);
    await slow.now();
    assert.equal(asked, 1);
    assert.ok(!lines.join(" ").includes(api.token));
    // the three plugins name the switch alike
    assert.deepEqual([RUN_SWITCH, RUN_SWITCH_PLACE], [OD_RUN_SWITCH, OD_RUN_SWITCH_PLACE]);
  } finally {
    await api.stop();
    rmSync(folder, { recursive: true, force: true });
  }
});

await test("the deck: its id is in the plugin's namespace, and it fits OpenDeck's window", () => {
  assert.equal(DEVICE.id.slice(0, 2), json(join(sd, "manifest.json")).DeviceNamespace);
  assert.ok(DEVICE.id > "sd-", "sorts after Elgato's decks, which OpenDeck shows first");
  // DeviceView.svelte scrolls past 8 columns or 4 rows (a row of dials counts as one)
  assert.ok(DEVICE.columns <= 8 && DEVICE.rows + (DEVICE.encoders ? 1 : 0) <= 4);
  assert.ok(isOwnDeck(DEVICE.id) && isOwnDeck("vd-hubdeck-2") && isOwnDeck("vd-hubdeck-117"));
  for (const other of ["sd-TEST", "vd-hubdeck-", "vd-hubdeck-x", "vd-other", "xvd-hubdeck", "vd-hubdeck-2/..", null]) assert.ok(!isOwnDeck(other), String(other));
  assert.equal(nextDeckId("vd-hubdeck"), "vd-hubdeck-2");
  assert.equal(nextDeckId("vd-hubdeck-9"), "vd-hubdeck-10");
});

await test("the two halves: ids, folders and actions of their own, and each manifest as its app reads it", () => {
  const forHubDeck = json(join(hd, "manifest.json"));
  const forOpenDeck = json(join(sd, "manifest.json"));
  // HubDeck (sdplugins.rs `parse`): the id is the manifest's UUID; a folder named <id>.sdPlugin; started with Node
  assert.equal(forHubDeck.UUID, HUBDECK_PLUGIN_UUID);
  assert.ok(existsSync(join(root, "for-hubdeck", HUBDECK_PLUGIN_FOLDER, "manifest.json")));
  assert.equal(HUBDECK_PLUGIN_FOLDER, `${forHubDeck.UUID}.sdPlugin`);
  assert.ok(forHubDeck.CodePath.endsWith(".mjs") && existsSync(join(hd, forHubDeck.CodePath)));
  assert.ok(forHubDeck.OS.some((o) => o.Platform === "mac"), "HubDeck calls itself mac on every system");
  assert.ok(existsSync(join(hd, forHubDeck.PropertyInspectorPath)));
  assert.equal(forHubDeck.DeviceNamespace, undefined);
  assert.equal(forHubDeck.Actions.length, 1);
  const action = forHubDeck.Actions[0];
  assert.equal(HUBDECK_ACTION, `${forHubDeck.UUID}/${action.UUID}`, "as HubDeck names it in a profile");
  assert.deepEqual(action.Controllers, ["Keypad", "Encoder"]);
  for (const icon of [forHubDeck.Icon, forHubDeck.CategoryIcon, action.Icon, action.States[0].Image]) assert.ok(existsSync(join(hd, `${icon}.svg`)), icon);
  // the halves do not share an id, a folder or an action
  assert.equal(OWN_PLUGIN, "io.github.catjak.decklink.sdPlugin");
  assert.equal(OPENDECK_HALF, OWN_PLUGIN);
  assert.notEqual(HUBDECK_PLUGIN_FOLDER, OWN_PLUGIN);
  assert.ok(!forOpenDeck.Actions.some((a) => a.UUID === action.UUID));
  assert.ok(forOpenDeck.OS.some((o) => o.Platform === "linux"));
  assert.ok(isDeckLinkAction(HUBDECK_ACTION));
  assert.ok(!isDeckLinkAction("core.media") && !isDeckLinkAction(`${HUBDECK_PLUGIN_UUID}.other/key`) && !isDeckLinkAction(null));
  // each half tells which app started it by the devices in `-info`
  assert.ok(startedByHubDeck({ devices: [{ id: "hubdeck", name: "HubDeck" }] }));
  assert.ok(!startedByHubDeck({ devices: [{ id: "sd-ABC" }] }) && !startedByHubDeck({ devices: [] }) && !startedByHubDeck({}));
});

await test("HubDeck's Deck Link plugin is found in HubDeck's plugins folder by its manifest", async () => {
  const data = mkdtempSync(join(tmpdir(), "decklink-unit-"));
  try {
    assert.deepEqual(await findHubDeckPlugin([join(data, "none"), data]), { folder: null, data: null });
    mkdirSync(join(data, "plugins", "any-name.sdPlugin"), { recursive: true });
    writeFileSync(join(data, "plugins", "any-name.sdPlugin", "manifest.json"), readFileSync(join(hd, "manifest.json")));
    mkdirSync(join(data, "plugins", "other.sdPlugin"));
    writeFileSync(join(data, "plugins", "other.sdPlugin", "manifest.json"), JSON.stringify({ Actions: [] }));
    assert.deepEqual(await findHubDeckPlugin([data]), { folder: join(data, "plugins", "any-name.sdPlugin"), data });
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});

await test("what HubDeck's plugin sees of OpenDeck: an old status file whose process id another program has now, and two OpenDecks, a package's and Flathub's", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "decklink-side-"));
  const [first, second] = ["package", "flathub"].map((name) => join(scratch, name));
  const proc = join(scratch, "proc");
  const half = (folder) => join(folder, "plugins", OPENDECK_HALF);
  const install = (folder, Version) => {
    mkdirSync(half(folder), { recursive: true });
    writeFileSync(join(half(folder), "manifest.json"), JSON.stringify({ Version }));
  };
  const status = (folder, hubdeck) => writeFileSync(join(half(folder), "status.json"), JSON.stringify({ version: "0.4.0", pid: process.pid, hubdeck }));
  /** what the process with this test's id was started with */
  const startedWith = (...args) => {
    mkdirSync(join(proc, String(process.pid)), { recursive: true });
    writeFileSync(join(proc, String(process.pid), "cmdline"), args.join("\0") + "\0");
  };
  const look = async (from = proc) => {
    const side = await lookAtOpenDeck({ folders: [first, second], proc: from });
    return [side.config, side.half, side.halfVersion, side.running];
  };
  try {
    install(first, "0.4.0");
    status(first, { looked: ["/first"], plugin: null });
    startedWith("node", "/some/other/program.js");
    assert.deepEqual(await look(), [first, "ok", "0.4.0", "no"], "alive, but not the plugin");
    startedWith("node", "plugin.mjs", "-port", "57116", "-pluginUUID", OPENDECK_HALF, "-registerEvent", "registerPlugin");
    assert.deepEqual(await look(), [first, "ok", "0.4.0", "plugin"]);
    // both have the plugin; only the second one's runs
    rmSync(join(half(first), "status.json"));
    install(second, "0.4.1");
    status(second, { looked: ["/second"], plugin: null });
    assert.deepEqual(await look(), [second, "ok", "0.4.1", "plugin"]);
    assert.deepEqual((await lookAtOpenDeck({ folders: [first, second], proc })).waiting.looked, ["/second"]);
    // none runs: the one that can link counts, not one left from before
    rmSync(join(half(second), "status.json"));
    assert.deepEqual(await look(), [first, "ok", "0.4.0", "no"]);
    install(first, "0.3.1");
    assert.deepEqual(await look(), [second, "ok", "0.4.1", "no"]);
    // the one that runs counts, also when it is too old
    status(first, null);
    assert.deepEqual(await look(), [first, "old", "0.3.1", "plugin"]);
    // macOS and Windows do not say what a process was started with: a file from before the computer started is an old one
    assert.deepEqual(await look(null), [first, "old", "0.3.1", "plugin"]);
    utimesSync(join(half(first), "status.json"), 1_000_000_000, 1_000_000_000);
    assert.deepEqual(await look(null), [second, "ok", "0.4.1", "unknown"]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

await test("HubDeck's plugin: what a control's settings run, and where it draws", () => {
  assert.deepEqual(targetOf({ control: "key", index: 2 }), { control: "key", index: 2 });
  assert.deepEqual(targetOf({ control: "dial", index: 0, action: "x" }), { control: "dial", index: 0 });
  for (const none of [{}, null, { control: "key" }, { control: "key", index: -1 }, { control: "key", index: 1.5 }, { control: "knob", index: 1 }, { control: "key", index: null }, { key: "3" }]) assert.equal(targetOf(none), null, JSON.stringify(none));
  assert.equal(screenOf("keys.4"), "key");
  assert.equal(screenOf("tools/keys.4"), "key");
  assert.equal(screenOf("h2/keys.0"), "key");
  assert.equal(screenOf("h2/tools/keys.0"), "key");
  assert.equal(screenOf("dial"), "dial");
  assert.equal(screenOf("dial.1"), "dial");
  assert.equal(screenOf("h2/dial"), "dial", "a second hub's dial");
  for (const none of ["keys.4:hold", "keys.4:double", "knobs.0", "faders.1", "rollers.0", "h2/knobs.1", `run.${HUBDECK_ACTION}`]) assert.equal(screenOf(none), null, none);
  // HubDeck sends a key the keypad's events and everything else the encoder's (sdplugins.rs `place`)
  assert.equal(placeOf("h2/keys.7").controller, "Keypad");
  for (const encoder of ["dial", "dial.1", "knobs.0", "h2/dial"]) assert.equal(placeOf(encoder).controller, "Encoder", encoder);
});

await test("OpenDeck's pictures fitted to HubDeck's screens; the sign of a press that went nowhere", () => {
  const jpeg = `data:image/jpeg;base64,${Buffer.from("a key").toString("base64")}`;
  assert.equal(fitted(jpeg, "key", "key"), jpeg, "a key's picture on a key as it is");
  for (const [from, screen] of [["dial", "key"], ["key", "dial"], ["dial", "dial"]]) {
    const out = fitted(jpeg, from, screen);
    assert.ok(out.startsWith("data:image/svg+xml;base64,") && safeDataUri(out), `${from} on ${screen}`);
    assert.ok(Buffer.from(out.split(",")[1], "base64").toString().includes(jpeg), "the picture inside, whole");
  }
  assert.equal(fitted(`data:image/jpeg;base64,${"A".repeat(4_000_000)}`, "key", "key"), null, "HubDeck refuses pictures this big");
  assert.equal(fitted(null, "key", "key"), null);
  for (const screen of ["key", "dial"]) assert.ok(safeDataUri(alertPicture(screen)), screen);
  assert.notEqual(alertPicture("key"), alertPicture("dial"));
  assert.equal(keyTitle("Run Command"), "Run\nCommand");
  for (const title of Object.values(TITLES)) assert.ok(title.split("\n").every((line) => line.length <= 8) && title.split("\n").length <= 3, title);
});

await test("HubDeck's picture on OpenDeck's keys: its drawing, sharp and with its font; its PNG where that will not do", () => {
  const drawn = (uri) => {
    assert.ok(uri.startsWith("data:image/svg+xml;base64,"), uri.slice(0, 40));
    return Buffer.from(uri.split(",")[1], "base64").toString();
  };
  for (const { answer } of [fixture.answers.previewBinding, fixture.answers.previewLook]) {
    assert.equal(answer.screen, "key");
    const svg = drawn(keyPicture(answer));
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="288" height="288" viewBox="0 0 72 72"><style>@font-face\{font-family:"IBM Plex Sans";font-weight:600;src:url\(data:font\/woff2;base64,/);
    assert.equal(svg.replace(/<style>.*?<\/style>/, "").replace('width="288" height="288"', 'width="72" height="72"'), answer.svg, "nothing else of it is changed");
  }
  const png = "iVBORw0KGgo=";
  const root = '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72">';
  // letters in a font of the computer's, or none: HubDeck's font stays out of it
  for (const inside of ["<rect/>", '<text font-family="Noto Sans">a</text>']) assert.equal(drawn(keyPicture({ screen: "key", svg: `${root}${inside}</svg>`, png })), `${root.replaceAll('"72"', '"288"')}${inside}</svg>`);
  const asPng = `data:image/png;base64,${png}`;
  assert.equal(keyPicture({ screen: "dial", svg: `${root}</svg>`, png }), asPng, "the dial's picture is large already");
  assert.equal(keyPicture({ screen: "key", svg: `${root}${"<!---->".repeat(200_000)}</svg>`, png }), asPng, "a photo of megabytes in it");
  for (const svg of [undefined, "", `${root}<rect`, "<svg><rect/></svg>"]) assert.equal(keyPicture({ screen: "key", svg, png }), asPng, String(svg));
  // an animation: its first frame alone, as in HubDeck's PNG; one that cannot be cut to that
  const withPicture = (kind, bytes) => ({ screen: "key", svg: `${root}<image href="data:image/${kind};base64,${Buffer.from(bytes).toString("base64")}"/></svg>`, png });
  const gifStart = [...Buffer.from("GIF89a"), 1, 0, 1, 0, 0x80, 0, 0, 255, 0, 0, 0, 0, 255, 0x21, 0xff, 3, 1, 2, 3, 0, 0x21, 0xf9, 4, 0, 10, 0, 0, 0];
  const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0];
  const ownColours = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x80, 9, 9, 9, 8, 8, 8, 2, 2, 0x4c, 1, 0];
  for (const first of [frame, ownColours]) {
    const shown = drawn(keyPicture(withPicture("gif", [...gifStart, ...first, 0x21, 0xf9, 4, 0, 10, 0, 0, 0, ...frame, 0x3b])));
    assert.deepEqual([...Buffer.from(/base64,([^"]+)/.exec(shown)[1], "base64")], [...gifStart, ...first, 0x3b]);
  }
  assert.equal(keyPicture(withPicture("gif", [...gifStart, ...frame.slice(0, 12)])), asPng, "a GIF cut off in its first frame");
  const chunk = (name) => [0, 0, 0, 0, ...Buffer.from(name), 0, 0, 0, 0];
  assert.equal(keyPicture(withPicture("png", [...chunk("IHDR"), ...chunk("acTL"), ...chunk("IDAT")])), asPng);
  assert.match(keyPicture(withPicture("png", [...chunk("IHDR"), ...chunk("IDAT")])), /svg/);
  const webp = (flags) => [...Buffer.from("RIFF\0\0\0\0WEBPVP8X"), 10, 0, 0, 0, flags, 0, 0, 0];
  assert.equal(keyPicture(withPicture("webp", webp(0x12))), asPng);
  assert.match(keyPicture(withPicture("webp", webp(0x10))), /svg/);
  // the font comes with its licence, in both plugins
  assert.equal(readFileSync(join(sd, "fonts", "IBMPlexSans-SemiBold.woff2")).subarray(0, 4).toString(), "wOF2");
  for (const folder of [join(sd, "fonts"), join(sc, "assets", "fonts")]) assert.match(readFileSync(join(folder, "OFL.txt"), "utf8"), /IBM Corp\.[^]*SIL OPEN FONT LICENSE Version 1\.1/);
});

await test("the message at the top of HubDeck's settings page, for every state", () => {
  const side = (extra) => ({ looked: ["/c/opendeck/plugins"], config: "/home/me/.config/opendeck", opendeck: "2.14.3", half: "ok", halfVersion: "0.3.0", halfFolder: "/home/me/.config/opendeck/plugins/x", running: "no", waiting: null, ...extra });
  const code = (facts) => statusOf({ version: "0.3.0", linked: false, hello: null, side: null, ...facts }).code;
  assert.equal(code({}), "looking");
  assert.equal(code({ side: side({ config: null, half: "missing" }) }), "no-opendeck");
  assert.equal(code({ side: side({ half: "missing" }) }), "half-missing");
  assert.equal(code({ side: side({ half: "old", halfVersion: "0.2.0" }) }), "half-old");
  assert.equal(code({ side: side({ running: "no" }) }), "not-running");
  // macOS and Windows: what cannot be known is not said, and the hint about Node is there as on Linux
  const unknown = statusOf({ version: "0.3.0", linked: false, hello: null, side: side({ running: "unknown" }) });
  assert.equal(unknown.code, "not-known");
  assert.doesNotMatch(unknown.text, /OpenDeck is not running/);
  assert.match(unknown.text, /cannot see whether OpenDeck is\. Start OpenDeck\. .* needs Node 22 or later where OpenDeck finds it/);
  assert.match(unknown.more[0], /^OpenDeck's log of the plugin: /);
  assert.equal(code({ side: side({ running: "app" }) }), "not-started");
  assert.equal(code({ side: side({ running: "plugin" }) }), "not-linked");
  // OpenDeck seen starting a moment ago: no alarm yet
  assert.equal(code({ side: side({ running: "app", fresh: true }) }), "looking");
  assert.equal(code({ side: side({ running: "plugin", fresh: true }) }), "looking");
  assert.equal(code({ side: side({ running: "no", fresh: true }) }), "not-running");
  assert.equal(code({ linked: true, hello: { version: "0.3.0", opendeck: "2.14.3", place: true } }), "linked");
  assert.equal(code({ linked: true, hello: { version: "0.3.0", opendeck: "3.0.0", place: false, why: "x" } }), "linked-manual");
  // every message that is not "linked" says what to do
  for (const s of [side({ config: null, half: "missing" }), side({ half: "missing" }), side({ half: "old" }), side({ running: "no" }), side({ running: "app" }), side({ running: "unknown" })]) {
    const status = statusOf({ version: "0.3.0", linked: false, hello: null, side: s });
    assert.equal(status.level, "bad");
    assert.match(status.text, /then press Refresh\.$/, status.code);
  }
  assert.equal(statusOf({ version: "0.3.0", linked: true, hello: { opendeck: "2.14.3" } }).text, "Linked to OpenDeck 2.14.3.");
  // where OpenDeck keeps its log of the plugin: beside its data, not its config
  assert.equal(pluginLog("/home/me/.config/opendeck", "linux"), "/home/me/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log");
  assert.equal(pluginLog("/home/me/.var/app/me.amankhanna.opendeck/config/opendeck", "linux"), "/home/me/.var/app/me.amankhanna.opendeck/data/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log");
});

await test("what a control stands for, and the list of what Deck Link checks", () => {
  const settings = { control: "key", index: 2, action: "a.lamp", name: "Lamp" };
  const target = targetOf(settings);
  const slot = { control: "key", index: 2, action: "a.lamp", name: "Lamp" };
  const code = (facts) => standingOf({ target, settings, linked: true, slotsKnown: true, slot, ...facts }).code;
  assert.equal(code({ target: null }), "nothing");
  assert.equal(code({ linked: false }), "away");
  assert.equal(code({ slotsKnown: false }), "waiting");
  assert.equal(code({ slot: null }), "empty");
  assert.equal(code({ slot: { ...slot, action: "a.other", name: "Other" } }), "other");
  assert.equal(code({}), "ok");
  assert.equal(standingOf({ target, settings, linked: true, slotsKnown: true, slot }).text, 'Runs "Lamp" on key 3 of the deck "HubDeck (Deck Link)" in OpenDeck.');
  assert.equal(pressLine(null), "No press since HubDeck started.");
  assert.match(pressLine({ at: Date.now(), ok: true, text: "sent." }), /^\d\d:\d\d:\d\d: sent\.$/);
  // each link of the chain: started, installed, running, linked, this control, the last press
  const linked = chainOf({ version: "0.3.0", node: "v22.1.0", linked: true, since: Date.now(), hello: { version: "0.3.0", opendeck: "2.14.3" }, side: null, standing: standingOf({ target, settings, linked: true, slotsKnown: true, slot }), last: null });
  assert.deepEqual(linked.map((c) => c.ok), [true, true, true, true, true, null]);
  const away = chainOf({ version: "0.3.0", node: "v22.1.0", linked: false, hello: null, side: { looked: ["/p"], config: "/c", half: "ok", halfVersion: "0.3.0", halfFolder: "/c/plugins/x", running: "no" }, standing: standingOf({ target, settings, linked: false }), last: { at: 0, ok: false, text: "not run" } });
  assert.deepEqual(away.map((c) => c.ok), [true, true, false, null, null, false]);
});

await test("HubDeck's plugin: OpenDeck's plugin says a press found no action (the key was emptied a moment before): shown and said once", () => {
  const sent = [];
  const logs = [];
  const host = Object.assign(new EventEmitter(), {
    setImage: (context, image) => sent.push(["image", context, image]),
    setTitle: (context, title) => sent.push(["title", context, title]),
    setSettings: () => {},
    sendToPropertyInspector: (context, payload) => sent.push(["page", context, payload]),
  });
  const toOpenDeck = [];
  const link = Object.assign(new EventEmitter(), { connected: false, send: (m) => toOpenDeck.push(m) });
  new Controls({ host, link, look: async () => null, version: "0.3.0", log: (line) => logs.push(line) });
  const settings = { control: "key", index: 4, action: "a.lamp", name: "Lamp" };
  host.emit("willAppear", { event: "willAppear", context: "keys.1", action: "x.opendeck", payload: { settings, controller: "Keypad" } });
  host.emit("propertyInspectorDidAppear", { context: "keys.1" });
  link.connected = true;
  link.emit("up");
  link.emit("message", { type: "slots", slots: [{ control: "key", index: 4, action: "a.lamp", name: "Lamp" }] });
  for (let i = 0; i < 2; i++) {
    host.emit("keyDown", { context: "keys.1", payload: { settings, controller: "Keypad" } });
    host.emit("keyUp", { context: "keys.1", payload: { settings, controller: "Keypad" } });
    link.emit("message", { type: "pressed", control: "key", index: 4, ok: false });
  }
  assert.deepEqual(toOpenDeck.filter((m) => m.type === "key"), [{ type: "key", index: 4, down: true }, { type: "key", index: 4, down: false }, { type: "key", index: 4, down: true }, { type: "key", index: 4, down: false }]);
  assert.equal(logs.filter((l) => /^keys\.1: pressed, but OpenDeck has no action on key 5 of its deck any more: pick it again in the control's settings\.$/.test(l)).length, 1, logs.join(" | "));
  assert.ok(sent.some(([what, context, image]) => what === "image" && context === "keys.1" && image === alertPicture("key")), "the sign on the control");
  const state = sent.findLast(([what]) => what === "page")[2];
  assert.deepEqual([state.type, state.control.last.ok, state.control.last.text], ["state", false, "not run: OpenDeck has no action on key 5 of its deck any more."]);
  link.connected = false;
  link.emit("down");
});

await test("HubDeck's plugin: what the app's plugin says about a pick or a press goes to the user as it is; from a plugin that says nothing, all stays as it was", async () => {
  const why = "This key is on the profile Games of Deck Link's deck, and OpenDeck shows Default now.";
  const note = "OpenDeck's window has the key's settings open: press Update from the original once they are saved.";
  const { host, links, sent, toApp, logs } = bothApps();
  const page = () => sent.filter((m) => m.event === "page").map((m) => m.value);
  const settings = { control: "key", index: 4, action: "a.lamp", name: "Lamp" };
  const lamp = { control: "key", index: 4, action: "a.lamp", name: "Lamp", from: { device: "sd-TEST", profile: "Default", controller: "Keypad", position: 0 } };
  host.emit("willAppear", { context: "keys.1", action: "x.opendeck", payload: { settings, controller: "Keypad" } });
  host.emit("willAppear", { context: "dials.0.press", action: "x.opendeck", payload: { settings, controller: "Keypad" } });
  host.emit("propertyInspectorDidAppear", { context: "keys.1" });
  const slots = () => links.opendeck.emit("message", { type: "slots", slots: [lamp] });
  const press = (answer) => {
    host.emit("keyDown", { context: "keys.1", payload: { settings, controller: "Keypad" } });
    host.emit("keyUp", { context: "keys.1", payload: { settings, controller: "Keypad" } });
    links.opendeck.emit("message", { type: "pressed", control: "key", index: 4, ok: false, ...answer });
    return page().findLast((p) => p.type === "state" && p.app === "opendeck").control.last.text;
  };
  slots();
  assert.equal(press({ why }), `not run: ${why}`);
  assert.equal(press({ why }), `not run: ${why}`);
  assert.deepEqual(logs.filter((l) => l.startsWith("keys.1: ")), [`keys.1: not run: ${why}`], "once, and nothing about picking it again");
  slots();
  assert.equal(press({}), "not run: OpenDeck has no action on key 5 of its deck any more.");
  assert.equal(logs.filter((l) => l.startsWith("keys.1: ")).at(-1), "keys.1: pressed, but OpenDeck has no action on key 5 of its deck any more: pick it again in the control's settings.");

  const answered = async (ask, answer) => {
    host.emit("sendToPlugin", { context: "keys.1", action: "x.opendeck", payload: { app: "opendeck", ...ask } });
    await new Promise((resolve) => setImmediate(resolve));
    links.opendeck.emit("message", { type: "placed", id: toApp.opendeck.findLast((m) => m.type === "place").id, control: "key", index: 4, slot: lamp, ...answer });
    await new Promise((resolve) => setImmediate(resolve));
    return page().findLast((p) => p.type === "picked");
  };
  const pick = { type: "pick", kind: "set", source: { ...lamp.from, action: "a.lamp" } };
  assert.deepEqual(await answered(pick, { ok: true, note }), { type: "picked", ok: true, control: "key", index: 4, note, app: "opendeck" });
  assert.equal((await answered({ type: "update" }, { ok: true, note })).note, note, "and for Update from the original");
  assert.deepEqual(await answered(pick, { ok: true }), { type: "picked", ok: true, control: "key", index: 4, app: "opendeck" });
  for (const link of Object.values(links)) link.emit("down");
});

await test("HubDeck's settings page: what the app's plugin says about a pick that went well stands under it, as text, until the next pick, Refresh or the other app", () => {
  const note = "OpenDeck's window holds <b>this</b> page: use Update from the original once it is saved.";
  const slot = { control: "key", index: 0, action: "a.Lamp", name: "Lamp", settings: false };
  const page = new SettingsPage();
  const runs = () => page.$("picked").textContent;
  page.give(stateOf());
  const pick = (answer) => {
    page.give(listsOf({ set: ["Lamp", "Fan"] }));
    page.rows()[0].click();
    assert.ok(!runs().includes(note), "gone with the next pick");
    page.give(stateOf({ slot }));
    page.give({ type: "picked", app: "opendeck", control: "key", index: 0, ...answer });
    return runs();
  };
  assert.ok(pick({ ok: true, note }).endsWith(note));
  assert.ok(!runs().includes("Not picked"));
  assert.equal(page.$("picked").querySelectorAll("b").length, 0);
  page.give(stateOf({ slot }));
  assert.ok(runs().endsWith(note), "it stays while news comes in");
  const plain = pick({ ok: true });
  assert.match(plain, /Put on the deck "HubDeck \(Deck Link\)" in OpenDeck's window\.$/, "without one, nothing is added");
  pick({ ok: true, note });
  page.$("refresh").click();
  assert.equal(runs(), plain);
  pick({ ok: true, note });
  page.$("app-streamcontroller").click();
  assert.equal(runs(), plain);
  page.$("app-opendeck").click();
  assert.ok(pick({ ok: false, message: "OpenDeck did not answer." }).endsWith("Not picked: OpenDeck did not answer."));
});

/** Both apps' Controls behind the one connection to HubDeck, as plugin.mjs has them: `host` sends HubDeck's events, `sent` is what went to HubDeck, `toApp` what went over each link. */
function bothApps() {
  const sent = [];
  const logs = [];
  const say = (event) => (context, value) => sent.push({ event, context, value });
  const host = Object.assign(new EventEmitter(), { setImage: say("setImage"), setTitle: say("setTitle"), setSettings: say("setSettings"), sendToPropertyInspector: say("page"), logMessage: (line) => logs.push(line) });
  const apps = new Apps({ host, ids: ["opendeck", "streamcontroller"], log: (line) => logs.push(line) });
  const links = {};
  const toApp = { opendeck: [], streamcontroller: [] };
  for (const id of ["opendeck", "streamcontroller"]) {
    const link = (links[id] = Object.assign(new EventEmitter(), { connected: true, send: (m) => toApp[id].push(m) }));
    const controls = new Controls({ host: apps.hostFor(id), link, app: APPS[id], look: async () => null, version: "0.4.0", log: (line) => logs.push(line) });
    apps.summarize(id, () => controls.summary());
    link.emit("up");
    link.emit("message", { type: "slots", slots: [{ control: "key", index: 4, action: "a.lamp", name: "Lamp" }] });
  }
  const last = (event, context) => sent.findLast((m) => m.event === event && m.context === context)?.value;
  return { host, links, sent, logs, toApp, last };
}

await test("HubDeck's plugin: a key held while HubDeck changes profiles, OpenDeck's action before and StreamController's after: the release goes to OpenDeck, the key stays StreamController's", () => {
  const { host, links, toApp, last } = bothApps();
  const jpeg = (what) => `data:image/jpeg;base64,${Buffer.from(what).toString("base64")}`;
  links.opendeck.emit("message", { type: "image", control: "key", index: 4, image: jpeg("OpenDeck's") });
  links.streamcontroller.emit("message", { type: "image", control: "key", index: 4, image: jpeg("StreamController's") });
  const before = { control: "key", index: 4, action: "a.lamp", name: "Lamp" };
  const after = { app: "streamcontroller", ...before };
  const tell = (event, settings, context = "keys.0") => host.emit(event, { event, context, action: "x.opendeck", payload: { settings, controller: "Keypad" } });
  tell("willAppear", before);
  assert.equal(last("setImage", "keys.0"), jpeg("OpenDeck's"));
  tell("keyDown", before);
  tell("willAppear", after);
  assert.equal(last("setImage", "keys.0"), jpeg("StreamController's"));
  // HubDeck sends the release to what was pressed (its engine/mod.rs, `on_input`)
  tell("keyUp", before);
  assert.equal(last("setImage", "keys.0"), jpeg("StreamController's"), "the release brings no picture of the other profile back");
  assert.deepEqual(toApp.opendeck.filter((m) => m.type === "key").map((m) => m.down), [true, false]);
  assert.deepEqual(toApp.streamcontroller.filter((m) => m.type === "key"), []);
  links.streamcontroller.emit("message", { type: "image", control: "key", index: 4, image: jpeg("StreamController's, new") });
  assert.equal(last("setImage", "keys.0"), jpeg("StreamController's, new"), "and the key still follows its app");
  // pressed under the name it has while its profile is off HubDeck's deck, let go under the other
  // (run.rs `check`), while a control of the other app has that name
  tell("keyDown", before, "run.desk/keys.0");
  tell("keyUp", before);
  assert.deepEqual(toApp.opendeck.filter((m) => m.type === "key").map((m) => m.down), [true, false, true, false]);
  assert.equal(last("setImage", "keys.0"), jpeg("StreamController's, new"));
});

await test("HubDeck's plugin: OpenDeck seen starting is no problem for a moment; still without its plugin after that, said once", async () => {
  const logs = [];
  const sent = [];
  const host = Object.assign(new EventEmitter(), { setImage() {}, setTitle() {}, setSettings() {}, sendToPropertyInspector: (context, payload) => sent.push(payload) });
  const link = Object.assign(new EventEmitter(), { connected: false, send() {} });
  const seen = { looked: ["/c/opendeck/plugins"], config: "/c/opendeck", opendeck: "2.14.3", half: "ok", halfVersion: "0.3.0", halfFolder: "/c/opendeck/plugins/x", running: "app", waiting: null };
  const controls = new Controls({ host, link, look: async () => ({ ...seen }), version: "0.3.0", settleMs: 300, log: (line) => logs.push(line) });
  host.emit("willAppear", { event: "willAppear", context: "keys.1", action: "x.opendeck", payload: { settings: {}, controller: "Keypad" } });
  host.emit("propertyInspectorDidAppear", { context: "keys.1" });
  controls.start();
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(sent.findLast((m) => m.type === "state").status.text, "OpenDeck is running; waiting for it to start Deck Link's plugin…");
  assert.deepEqual(logs.filter((l) => /OpenDeck/.test(l)), [], "nothing said while it may still be starting");
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(sent.findLast((m) => m.type === "state").status.code, "not-started");
  assert.equal(logs.filter((l) => /^OpenDeck is running, but it has not started Deck Link's plugin\./.test(l)).length, 1, logs.join(" | "));
  host.emit("propertyInspectorDidDisappear", { context: "keys.1" });
  link.connected = true;
  link.emit("up");
});

await test("HubDeck's settings page: the picked action's own settings page opens web pages in the browser, and Refresh pressed twice shows it once", async () => {
  const slot = { control: "key", index: 4, action: "a.lamp", name: "Lamp", settings: true };
  const url = "http://127.0.0.1:57118/plugins/lamp/pi/lamp.html";
  const answer = (n) => ({ type: "inspector", app: "opendeck", ok: true, none: false, name: "Lamp", control: "key", index: 4, url, port: 57116, context: "vd-hubdeck.Default.Keypad.4.0", registerEvent: "registerPropertyInspector", info: {}, actionInfo: {}, ...(n === undefined ? {} : { n }) });
  const page = new SettingsPage({ settings: { control: "key", index: 4, action: "a.lamp", name: "Lamp" } });
  page.files.set(url, "<html><head></head><body>the lamp</body></html>");
  page.give(stateOf({ slot }));
  page.give(answer(page.asked("inspect").at(-1).n));
  await page.pass(50);
  assert.equal(page.connected.length, 1);
  // a window it opens: HubDeck shows none, and opens a web address in the browser when asked
  const opened = () => page.sent.filter((m) => m.event === "openUrl").map((m) => m.payload.url);
  const inner = page.connected[0].frame.contentWindow;
  for (const address of ["https://example.com/help?a=1", "http://example.com/", "help.html", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "http://", "", undefined]) assert.equal(inner.open(address, "_blank"), null);
  assert.deepEqual(opened(), ["https://example.com/help?a=1", "http://example.com/", "http://127.0.0.1:57118/plugins/lamp/pi/help.html"]);
  const before = page.asked("inspect").length;
  page.$("refresh").click();
  page.$("refresh").click();
  const asked = page.asked("inspect").slice(before);
  assert.equal(asked.length, 2);
  // both are answered, the first while its page still loads
  page.give(answer(asked[0].n));
  page.give(answer(asked[1].n));
  await page.pass(50);
  const frames = () => page.$("form").querySelectorAll("iframe");
  assert.equal(frames().length, 1, "one frame, not one per press");
  assert.equal(page.connected.length, 2, "and OpenDeck hears of one page");
  assert.equal(page.connected.at(-1).frame, frames()[0]);
  // the page of the answer still loads when Refresh is pressed again
  page.$("refresh").click();
  page.give(answer(page.asked("inspect").at(-1).n));
  page.$("refresh").click();
  await page.pass(50);
  assert.equal(frames().length, 0, "not the earlier one");
  page.give(answer(page.asked("inspect").at(-1).n));
  await page.pass(50);
  assert.equal(frames().length, 1);
});

await test("HubDeck's settings page: it keeps its height after Refresh, so a second click lands on Refresh too", async () => {
  // HubDeck makes its frame as high as the lowest thing drawn (sdplugins.rs `drawnEdges`): a page that
  // shrinks slides down under the pointer. Nothing is laid out here, so the heights are given.
  const slot = { control: "key", index: 4, action: "a.lamp", name: "Lamp", settings: true };
  const inspector = (n) => ({ type: "inspector", app: "opendeck", ok: true, none: true, name: "Lamp", control: "key", index: 4, n });
  const page = new SettingsPage({ settings: { control: "key", index: 4, action: "a.lamp", name: "Lamp" } });
  const body = page.document.body;
  // HubDeck's own `min-height: 0 !important` for the body gives way only to another `!important`
  const ofBody = () => (body.style.getPropertyPriority("min-height") === "important" ? body.style.minHeight : "");
  const heights = () => [page.$("hold").style.height, ofBody(), page.$("status").style.minHeight, page.$("picked").style.minHeight].map((h) => h || "");
  const NONE = ["", "", "", ""];
  page.give(stateOf({ slot }));
  page.give(listsOf());
  page.give(inspector(page.asked("inspect").at(-1).n));
  await page.pass(50);
  assert.deepEqual(heights(), NONE);
  page.$("checks").offsetTop = 900;
  page.$("picked").offsetHeight = 94;
  page.$("refresh").click();
  assert.deepEqual(heights(), ["920px", "920px", "20px", "94px"]);
  // pressed again while the page is short
  page.$("checks").offsetTop = 300;
  await page.pass(200);
  page.$("refresh").click();
  assert.deepEqual(heights(), ["920px", "920px", "20px", "94px"]);
  // until both answers are there and laid out
  page.give(stateOf({ slot }));
  page.give(listsOf());
  await page.pass(5000);
  assert.equal(heights()[0], "920px", "the action's settings are still waited for");
  page.give(inspector(page.asked("inspect").at(-1).n));
  await page.pass(500);
  assert.equal(heights()[0], "920px");
  await page.pass(1000);
  assert.deepEqual(heights(), NONE);
  // an answer that never comes does not keep it for good
  page.$("refresh").click();
  assert.equal(heights()[0], "320px");
  await page.pass(21000);
  assert.deepEqual(heights(), NONE);
  // nor is it kept for the other app, or for a pick
  page.$("refresh").click();
  page.$("app-streamcontroller").click();
  assert.deepEqual(heights(), NONE);
  page.$("app-opendeck").click();
  page.give(listsOf({ any: ["Lamp"] }));
  page.$("tab-any").click();
  page.$("refresh").click();
  page.give(listsOf({ any: ["Lamp"] }));
  assert.equal(heights()[0], "320px");
  page.rows()[0].click();
  assert.deepEqual(heights(), NONE);
});

await test("HubDeck's settings page: a plugin that comes late, or dies while it is asked something, does not leave the page stuck", async () => {
  const status = (page) => page.$("status").textContent;
  // opened before the plugin has connected: HubDeck drops what it asks
  const page = new SettingsPage();
  assert.match(status(page), /^Asking Deck Link's plugin/);
  await page.pass(3000);
  assert.match(status(page), /HubDeck has not started Deck Link's plugin/);
  let from = page.sent.length;
  await page.pass(4000);
  assert.deepEqual(page.asked("state", from).map((p) => p.app).sort(), ["opendeck", "streamcontroller"], "asked again");
  const { apps } = stateOf();
  page.give(stateOf());
  page.give(stateOf({ app: "streamcontroller", linked: false, apps }));
  assert.equal(status(page), "Linked to OpenDeck.");
  page.$("app-streamcontroller").click();
  assert.match(status(page), /^StreamController is not running/);
  page.$("app-opendeck").click();
  from = page.sent.length;
  await page.pass(30_000);
  assert.deepEqual(page.asked("state", from), [], "answered: not asked again");
  assert.equal(page.asked("run", from).at(-1).controller, "Keypad", "what the page sends by itself says which control it is for");

  // the plugin dies during a pick
  page.give(listsOf({ set: ["Lamp", "Fan"] }));
  const waits = () => page.$("list").contentDocument.body.classList.contains("waits");
  page.rows()[0].click();
  assert.match(page.$("picked").textContent, /^Putting "Lamp" on Deck Link's deck/);
  await page.pass(15_000);
  assert.ok(waits(), "the plugin's own question to OpenDeck may take this long");
  from = page.sent.length;
  await page.pass(6000);
  assert.ok(!waits());
  assert.match(page.$("picked").textContent, /Deck Link's plugin did not answer\. Pick it again\.$/);
  assert.equal(page.asked("state", from).length > 0, true, "it may have been picked all the same");
  // picked again, and answered: the first pick's time does not end the second
  page.rows()[0].click();
  await page.pass(10_000);
  page.give({ type: "picked", app: "opendeck", ok: true });
  page.give(listsOf({ set: ["Lamp", "Fan"] }));
  page.rows()[1].click();
  await page.pass(15_000);
  assert.ok(waits());
  // Refresh ends the waiting at once, and says so when nothing answers it
  page.$("refresh").click();
  assert.ok(!page.$("picked").textContent.includes("Putting"));
  await page.pass(3000);
  assert.match(status(page), /HubDeck has not started Deck Link's plugin/);
  page.give(stateOf());
  assert.equal(status(page), "Linked to OpenDeck.");

  // the plugin dies while it is asked for the picked action's settings
  const slot = { control: "key", index: 4, action: "a.lamp", name: "Lamp", settings: true };
  page.give(stateOf({ slot }));
  from = page.sent.length;
  await page.pass(16_000);
  assert.equal(page.asked("inspect", from).length, 0);
  await page.pass(9000);
  assert.equal(page.asked("inspect", from).length, 1, "asked again");
  page.give({ type: "inspector", app: "opendeck", ok: true, none: true, control: "key", index: 4, n: page.asked("inspect", from)[0].n });
  assert.match(page.$("form").textContent, /This action has no settings/);
  from = page.sent.length;
  await page.pass(60_000);
  assert.equal(page.asked("inspect", from).length, 0);
});

await test("HubDeck's settings page: a list is one stop for Tab, with the arrow keys, Home and End in it, and the focus stays on the row that was picked", async () => {
  const names = ["Lamp", "Fan", "Door", "Radio"];
  const page = new SettingsPage();
  page.give(stateOf());
  page.give(listsOf({ set: names, any: names }));
  const list = page.$("list").contentDocument;
  const stops = () => page.rows().flatMap((row, i) => (row.getAttribute("tabindex") === "0" ? [i] : []));
  const at = () => page.rows().indexOf(list.activeElement);
  const press = (key, more = {}) => list.activeElement.dispatch("keydown", { key, ...more });
  assert.deepEqual(stops(), [0], "one stop, not one for each row");
  assert.equal(page.document.activeElement, page.document.body, "and the list takes no focus by itself");
  page.rows()[0].focus();
  for (const [key, row] of [["ArrowDown", 1], ["ArrowDown", 2], ["ArrowUp", 1], ["End", 3], ["ArrowDown", 3], ["Home", 0], ["ArrowUp", 0], ["End", 3], ["ArrowUp", 2]]) {
    assert.equal(press(key).defaultPrevented, true, "the page does not scroll as well");
    assert.equal(at(), row, key);
    assert.deepEqual(stops(), [row]);
  }
  assert.equal(press("ArrowUp", { altKey: true }).defaultPrevented, false);
  assert.equal(press("a").defaultPrevented, false);
  assert.equal(at(), 2);
  // picked with the keyboard: the list is drawn again three times until all is answered
  press("Enter");
  assert.equal(page.asked("pick").at(-1).source.position, 2);
  assert.deepEqual([at(), stops()], [2, [2]]);
  const slot = { control: "key", index: 0, action: "a.Door", name: "Door", settings: false, from: { device: "sd-TEST", profile: "Default", controller: "Keypad", position: 2 } };
  page.give(stateOf({ slot }));
  page.give({ type: "picked", app: "opendeck", ok: true });
  assert.deepEqual([at(), stops()], [2, [2]]);
  await page.pass(10);
  page.give(listsOf({ set: names, any: names }));
  assert.deepEqual([at(), stops()], [2, [2]]);
  assert.equal(page.rows()[2].getAttribute("aria-selected"), "true");
  // the focus goes elsewhere: a list drawn anew does not take it back
  page.$("search").focus();
  page.$("search").value = "door";
  page.$("search").dispatch("input");
  assert.equal(page.document.activeElement, page.$("search"));
  assert.deepEqual([page.rows().length, stops()], [1, [0]]);
  // another list: from its first row, or the one that is picked
  page.$("search").value = "";
  page.$("search").dispatch("input");
  page.$("tab-any").click();
  assert.deepEqual(stops(), [0]);
  const picked = new SettingsPage();
  picked.give(stateOf({ slot }));
  picked.give(listsOf({ set: names }));
  assert.deepEqual(picked.rows().map((row) => row.getAttribute("tabindex")), ["-1", "-1", "0", "-1"]);
  assert.equal(picked.rows("deck-list")[0].getAttribute("tabindex"), "0", "Deck Link's deck too");
});

await test("HubDeck's settings page: the second line of the picked row can be read on its blue", () => {
  const css = readFileSync(join(hd, "pi", "pi.css"), "utf8");
  const value = (rule, property) => {
    const found = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].findLast(([, name]) => name.replace(/\/\*[^]*?\*\//g, "").trim() === rule);
    const said = new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`).exec(found?.[2] ?? "")?.[1] ?? null;
    const name = /^var\((--[\w-]+)\)$/.exec(said ?? "")?.[1];
    return name ? value(":root", name) : said;
  };
  // WCAG 2: the light of a colour, and the contrast of two
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  const text = value('.item[aria-selected="true"] .more', "color") ?? value(".item .more", "color");
  const ratio = contrast(text, value('.item[aria-selected="true"]', "background"));
  assert.ok(ratio >= 4.5, `${ratio.toFixed(2)} to 1`);
});

await test("OpenDeck's files: which versions Deck Link writes for, and what a profile file must look like", () => {
  for (const ok of ["2.14.0", "2.14.3", "2.15.1", "2.99.0"]) assert.ok(checkedVersion(ok), ok);
  for (const no of ["2.13.9", "3.0.0", "1.14.0", "", null, "2.14", "v2.14.3"]) assert.ok(!checkedVersion(no), String(no));
  const state = { image: "x", text: "" };
  const action = { name: "Lamp", uuid: "a.lamp", plugin: "a.sdPlugin", states: [state] };
  const instance = { action, context: "Keypad.0.0", states: [state], current_state: 0, settings: {}, children: null };
  assert.equal(profileProblem({ keys: [instance, null], sliders: [] }), null);
  assert.equal(profileProblem({ keys: [{ ...instance, children: [{ ...instance, context: "Keypad.0.1" }] }], sliders: [null] }), null);
  for (const bad of [null, {}, { keys: [] }, { keys: [{}], sliders: [] }, { keys: [{ ...instance, context: "0,0" }], sliders: [] }, { keys: [{ ...instance, action: "a.lamp" }], sliders: [] }, { keys: [{ ...instance, current_state: "0" }], sliders: [] }, { keys: [{ ...instance, children: [{ ...instance, children: [] }] }], sliders: [] }]) {
    assert.ok(profileProblem(bad), JSON.stringify(bad));
  }
  assert.equal(summary({ ...instance, settings: { down: "notify-send  hi", show: true, file: "", nested: { a: 1 }, n: 0 } }), "down: notify-send hi · show: true · n: 0");
  assert.equal(summary({ ...instance, children: [{ action: { name: "A" } }, { action: { name: "B" } }] }), "A → B");
  assert.equal(slotName("Keypad", 0), "Key 1");
  assert.equal(slotName("Encoder", 3), "Dial 4");
  // OpenDeck starts a plugin in <config>/plugins/<folder>: that config folder comes first
  assert.deepEqual(configFolders({ env: {}, platform: "linux", home: "/home/me", here: "/x/opendeck/plugins/p.sdPlugin" }), ["/x/opendeck", "/home/me/.config/opendeck", "/home/me/.var/app/me.amankhanna.opendeck/config/opendeck"]);
  assert.deepEqual(configFolders({ env: { DECKLINK_OPENDECK_FOLDER: "/set" }, platform: "linux", home: "/home/me", here: "/x/opendeck/plugins/p" }), ["/set"]);
  assert.deepEqual(openDeckFoldersFromHubDeck({ env: { XDG_CONFIG_HOME: "/cfg" }, platform: "linux", home: "/home/me" }), ["/cfg/opendeck", "/home/me/.config/opendeck", "/home/me/.var/app/me.amankhanna.opendeck/config/opendeck"]);
  assert.ok(atLeast("0.3.0", "0.3.0") && atLeast("0.3.1", "0.3.0") && atLeast("1.0.0", "0.3.0") && atLeast("0.10.0", "0.3.0"));
  assert.ok(!atLeast("0.2.9", "0.3.0") && !atLeast("", "0.3.0") && !atLeast(undefined, "0.3.0"));
});

await test("OpenDeck's files: only those of Deck Link's own deck are ever written or taken away", async () => {
  const config = mkdtempSync(join(tmpdir(), "decklink-unit-"));
  try {
    mkdirSync(join(config, "plugins"));
    mkdirSync(join(config, "profiles", "sd-TEST"), { recursive: true });
    writeFileSync(join(config, "profiles", "sd-TEST", "Default.json"), '{"keys":[],"sliders":[]}');
    writeFileSync(join(config, "profiles", "sd-TEST.json"), '{"selected_profile":"Default"}');
    writeFileSync(join(config, "settings.json"), '{"version":"2.14.3"}');
    const files = new OpenDeckFiles({ folders: [join(config, "none"), config] });
    assert.equal(files.folder(), config);
    assert.deepEqual(await files.canWrite(), { ok: true, version: "2.14.3" });
    const good = { keys: [null], sliders: [] };
    for (const other of ["sd-TEST", "vd-other", "../vd-hubdeck", "vd-hubdeck/../sd-TEST"]) {
      await assert.rejects(files.writeOwnProfile(other, "Default", good), /is not Deck Link's deck; not written/, other);
      await assert.rejects(files.writeOwnDeck(other, { from: "sd-TEST", profile: "Default", had: good, next: good }), /is not Deck Link's deck; not written/, other);
      await files.forgetOwnDeck(other);
    }
    assert.equal(readFileSync(join(config, "profiles", "sd-TEST", "Default.json"), "utf8"), '{"keys":[],"sliders":[]}');
    assert.ok(existsSync(join(config, "profiles", "sd-TEST.json")));
    await assert.rejects(files.writeOwnProfile("vd-hubdeck-2", "Default", { keys: [{ nothing: true }], sliders: [] }), /not written: the profile made for vd-hubdeck-2 has/);
    assert.ok(!existsSync(join(config, "profiles", "vd-hubdeck-2")), "a profile that is not as OpenDeck writes them is not written");
    await files.writeOwnProfile("vd-hubdeck-2", "Default", good);
    assert.deepEqual(json(join(config, "profiles", "vd-hubdeck-2", "Default.json")), { keys: [null], sliders: [], infobars: [] });
    assert.ok(await files.hasOwnDeck("vd-hubdeck-2"));
    // the deck as a new one: pictures go along, except those of what is no longer on it
    const state = { image: "0.png", text: "" };
    const instance = (context, image) => ({ action: { name: "Lamp", uuid: "a.lamp", plugin: "a.sdPlugin", states: [state] }, context, states: [{ ...state, image }], current_state: 0, settings: {}, children: null });
    const had = { keys: [instance("Keypad.0.0", "0.png"), instance("Keypad.1.0", "images/vd-hubdeck-2/Default/Keypad.7.0/0.png")], sliders: [] };
    for (const context of ["Keypad.0.0", "Keypad.1.0", "Keypad.7.0"]) {
      mkdirSync(join(config, "images", "vd-hubdeck-2", "Default", context), { recursive: true });
      writeFileSync(join(config, "images", "vd-hubdeck-2", "Default", context, "0.png"), "x");
    }
    await files.writeOwnProfile("vd-hubdeck-2", "Default", had);
    await files.writeOwnDeck("vd-hubdeck-3", { from: "vd-hubdeck-2", profile: "Default", had, next: { keys: [null, had.keys[1]], sliders: [null] } });
    assert.deepEqual(json(join(config, "profiles", "vd-hubdeck-3", "Default.json")).keys.map((k) => k?.states[0].image ?? null), [null, "images/vd-hubdeck-3/Default/Keypad.7.0/0.png"]);
    assert.deepEqual(["Keypad.0.0", "Keypad.1.0", "Keypad.7.0"].map((context) => existsSync(join(config, "images", "vd-hubdeck-3", "Default", context, "0.png"))), [false, true, true]);
    assert.deepEqual(json(join(config, "profiles", "vd-hubdeck-3.json")), { selected_profile: "Default" });
    assert.deepEqual(json(join(config, "profiles", "vd-hubdeck-2", "Default.json")).keys, had.keys, "the deck it was made from is left alone");
    await files.forgetOwnDeck("vd-hubdeck-3");
    await files.forgetOwnDeck("vd-hubdeck-2");
    assert.ok(!existsSync(join(config, "profiles", "vd-hubdeck-2")) && !existsSync(join(config, "images", "vd-hubdeck-3")));
    // another OpenDeck: nothing is written
    writeFileSync(join(config, "settings.json"), '{"version":"3.1.0"}');
    const can = await files.canWrite();
    assert.deepEqual([can.ok, can.version], [false, "3.1.0"]);
    assert.match(can.why, /^this is OpenDeck 3\.1\.0; Deck Link was checked with OpenDeck 2\.14\.3/);
  } finally {
    rmSync(config, { recursive: true, force: true });
  }
});

console.log(`${passed} unit tests passed`);
