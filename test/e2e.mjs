// End-to-end test: the real plugin process, started as OpenDeck starts it, against a fake OpenDeck
// (fake-opendeck.mjs) and a fake HubDeck (fake-hubdeck.mjs, answering as a real HubDeck test copy
// did). Run with `npm test`.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { FakeOpenDeck, PLUGIN_UUID, copyPlugin } from "./fake-opendeck.mjs";
import { FakeHubDeck, TINY_PNG, fixture } from "./fake-hubdeck.mjs";
import { keyPicture } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/key-picture.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "decklink-"));
const pluginFolder = copyPlugin(join(here, "..", "for-opendeck", PLUGIN_UUID), join(scratch, PLUGIN_UUID));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// what keys show for HubDeck's two answers (unit.mjs checks what keyPicture makes of them)
const PICTURE = keyPicture(fixture.answers.previewBinding.answer);
const LOOK_PICTURE = keyPicture(fixture.answers.previewLook.answer);

let step = 0;
async function check(name, fn) {
  step++;
  console.log(`- ${name}`);
  await fn();
  console.log(`ok ${step} - ${name}`);
}

const hub = await new FakeHubDeck({ folder: join(scratch, "hubdeck") }).start();
const od = await new FakeOpenDeck({ quiet: !process.env.VERBOSE }).start();
od.spawnPlugin({ folder: pluginFolder, env: { DECKLINK_HUBDECK_FOLDER: hub.folder, DECKLINK_OPENDECK_FOLDER: join(scratch, "opendeck"), DECKLINK_DEBUG: "1", DECKLINK_WATCH_MS: "300" } });

const runsSince = (n) => hub.runs.slice(n);
const logSince = (n) => od.pluginLog.slice(n).join("\n");
/** What the plugin answers a settings page with: the first message of `type` after the page's own. */
const answerFor = async (context, payload, type = payload.type) => {
  const before = od.toPI[context]?.length ?? 0;
  od.fromPage(context, payload);
  const answer = () => od.toPI[context]?.slice(before).find((m) => m.type === type);
  await od.until(answer, `${type} for ${context}`);
  return answer();
};
/** Another folder of HubDeck in the plugin's global settings, until every key is drawn again for it. */
const folderFromPage = async (settings) => {
  const sent = od.received.length;
  od.globalFromPage(settings);
  await od.until(() => od.received.slice(sent).filter((m) => m.event === "setImage").length >= od.instances.size, "every key drawn again");
};
const listsFor = async (context, payload = { type: "lists" }) => {
  const before = od.toPI[context]?.length ?? 0;
  const lists = await answerFor(context, payload, "lists");
  // what the fields pick from follows by itself: not to be taken for the answer to what is asked next
  if (lists.ok) await od.until(() => od.toPI[context].slice(before).some((m) => m.type === "more"), `more for ${context}`);
  return lists;
};

try {
  await check("registers as OpenDeck expects and asks for its global settings", async () => {
    await od.until(() => od.registered, "the plugin to register with its uuid");
    await od.until(() => od.received.some((m) => m.event === "getGlobalSettings" && m.context === PLUGIN_UUID), "getGlobalSettings with the plugin's uuid");
  });

  const binding = od.addKey({ position: 0, settings: { profile: hub.desk, control: "keys.13", label: "Tools page", inputs: ["press"] } });
  const action = od.addKey({ position: 1, settings: { action: "core.media", params: { command: "next" }, label: "Multimedia", inputs: ["press", "turn"] } });
  const knob = od.addKey({ position: 2, settings: { profile: hub.desk, control: "knobs.0", label: "Knob" } });
  const empty = od.addKey({ position: 3, settings: {} });

  await check("willAppear: HubDeck's picture of a binding and of an action", async () => {
    await od.until(() => od.images[binding] && od.images[action] && od.titles[binding] !== undefined, "pictures");
    assert.equal(od.images[binding], PICTURE);
    assert.equal(od.titles[binding], "", "no title over HubDeck's own picture");
    assert.equal(od.images[action], LOOK_PICTURE);
    const media = fixture.catalog.actions.find((a) => a.id === "core.media");
    assert.ok(hub.previews.some((p) => p.profile === hub.desk && p.control === "keys.13"), "a binding's own picture");
    assert.ok(hub.previews.some((p) => p.look?.icon === media.icon && p.look?.label === media.name), "an action: its catalog icon and name");
  });

  await check("OpenDeck's answer to the question for the global settings: no key is drawn a second time", async () => {
    await od.until(() => od.images[knob], "the last picture");
    await sleep(200);
    const drawn = hub.previews.length;
    od.globalFromPage({});
    await sleep(300);
    assert.equal(hub.previews.length, drawn);
    assert.equal(hub.previews.filter((p) => p.control === "keys.13").length, 1, "once since the start");
  });

  await check("a knob has no screen: its binding's look is drawn as a key", async () => {
    await od.until(() => od.images[knob], "the knob's picture");
    assert.equal(od.images[knob], LOOK_PICTURE);
    const knobLook = fixture.desk.controls["knobs.0"].look;
    assert.ok(hub.previews.some((p) => p.look?.label === knobLook.label), "drawn with the binding's own label");
  });

  await check("nothing picked: the action's own icon, no title", async () => {
    await od.until(() => od.images[empty] !== undefined && od.titles[empty] !== undefined, "the empty key's picture");
    assert.equal(od.images[empty], "");
    assert.equal(od.titles[empty], "");
  });

  await check("the settings page asks for the lists: bindings with hub-2 and page ids, actions by group", async () => {
    const lists = await listsFor(binding);
    assert.equal(lists.ok, true);
    assert.equal(lists.hasRun, true);
    assert.equal(lists.folder, hub.folder);
    const groups = lists.bindings.groups;
    const deskPlaces = groups.filter((g) => g.profile.id === hub.desk).map((g) => g.place);
    assert.deepEqual(deskPlaces, ["", "Page Tools", "Hub 2", "Hub 2 · page Tools"]);
    const item = (control) => groups.flatMap((g) => g.items).find((i) => i.control === control);
    assert.deepEqual(
      ["h2/keys.0", "h2/tools/keys.1", "tools/keys.0:hold", "keys.12:double"].map((c) => [c, item(c).name, item(c).label]),
      [
        ["h2/keys.0", "Key 1", "Hub 2 tools"],
        ["h2/tools/keys.1", "Key 2", "Hub 2 back"],
        ["tools/keys.0:hold", "Key 1 · hold", "Back (hold)"],
        ["keys.12:double", "Key 13 · double press", "Next (double)"],
      ],
    );
    assert.equal(lists.bindings.hidden.nothing, 1, "the knob that only lights");
    const titles = lists.actions.groups.map((g) => g.title);
    assert.equal(titles[0], "System");
    assert.ok(lists.actions.groups.find((g) => g.title === "Example: counter").plugin);
    assert.deepEqual(lists.choices.profiles.map((p) => p.name).sort(), ["Deck Link check: Stream", "Everyday desk"]);
    assert.ok(!JSON.stringify(lists).includes(hub.token), "the token never goes to the settings page");
  });

  await check("every setting of every action comes with its field; none is left as JSON", async () => {
    const lists = await listsFor(binding);
    const items = lists.actions.groups.flatMap((g) => g.items);
    const fields = items.flatMap((i) => i.fields.map((f) => ({ ...f, action: i.action })));
    assert.equal(fields.length, items.reduce((n, i) => n + i.params.length, 0), "one field per setting");
    assert.deepEqual(fields.filter((f) => f.widget === "json"), [], "no setting of this catalog is left as JSON");
    const kinds = [...new Set(fields.map((f) => f.kind))].sort();
    assert.deepEqual(kinds, ["app", "audioDevice", "game", "hotkey", "midiPort", "modes", "named", "number", "page", "petFit", "picture", "place", "profile", "secret", "select", "steps", "target", "text"]);
    const field = (action, key) => fields.find((f) => f.action === action && f.key === key);
    assert.equal(field("core.launch", "target").from, "programs");
    assert.equal(field("core.game", "game").from, "games");
    assert.equal(field("core.volume", "app").from, "apps");
    assert.equal(field("core.hotkey", "keys").widget, "hotkey");
    assert.equal(field("core.audioDevice", "device").from, "used:audioDevice");
    assert.equal(field("obs.scene", "scene").from, "used:named:obs.scene");
    assert.equal(field("spotify.add", "playlist").from, "playlists");
    assert.equal(field("core.live", "secret").widget, "secret");
    assert.equal(field("core.multi", "steps").widget, "steps");
    assert.equal(field("core.modes", "modes").widget, "modes");
    assert.equal(field("core.pet", "bodyFit").needs, "body");
    assert.ok(lists.choices.specialKeys.includes("F13"));
    assert.ok(lists.choices.steps.some((a) => a.action === "core.hotkey") && !lists.choices.steps.some((a) => a.action === "core.multi" || a.action === "core.timer"));
    assert.ok(lists.choices.modes.some((a) => a.action === "core.volume") && !lists.choices.modes.some((a) => a.action === "core.modes"));
  });

  await check("after the lists come HubDeck's programs and games to pick from", async () => {
    const more = await answerFor(binding, { type: "lists" }, "more");
    assert.deepEqual(more.programs, [
      { value: "libreoffice --writer", label: "LibreOffice Writer" },
      { value: "uxterm", label: "UXTerm" },
    ]);
    assert.deepEqual(more.apps.map((a) => a.value), ["spotify", "libreoffice", "uxterm"]);
    assert.deepEqual(more.games, [{ value: "steam://rungameid/730", label: "Counter-Strike 2" }]);
    assert.deepEqual(more.playlists, []);
    assert.equal(more.playlistsConnected, false);
  });

  await check("Spotify's playlists are asked for only when a page shows a field for them, once for many", async () => {
    const asked = () => hub.requests.filter((r) => r.path === "/api/spotify/playlists").length;
    await answerFor(binding, { type: "lists", fresh: true }, "more");
    assert.equal(asked(), 0, "HubDeck waits for Spotify with them, and with every press meanwhile");
    hub.playlists = { connected: true, playlists: [{ name: "Morning", playlist: "spotify:playlist:1" }] };
    const [more] = await Promise.all([answerFor(binding, { type: "playlists" }, "more"), answerFor(action, { type: "playlists" }, "more")]);
    assert.deepEqual(more.playlists, [{ value: "spotify:playlist:1", label: "Morning" }]);
    assert.equal(more.games.length, 1, "the other lists stay");
    assert.equal(asked(), 1);
    assert.equal((await answerFor(binding, { type: "lists" }, "more")).playlists.length, 1, "known from now on, for a while");
    assert.equal(asked(), 1);
    // Refresh: asked again, once the field is seen again
    hub.playlists.playlists = [];
    await answerFor(binding, { type: "lists", fresh: true }, "more");
    assert.deepEqual((await answerFor(binding, { type: "playlists" }, "more")).playlists, []);
    assert.equal(asked(), 2);
  });

  await check("a picture chosen in the settings page is given to HubDeck; one HubDeck does not take is said", async () => {
    const given = await answerFor(action, { type: "picture", id: "p1", base64: TINY_PNG });
    assert.deepEqual(given, { type: "picture", id: "p1", ok: true, name: "given-1.png" });
    assert.equal(hub.images.length, 1);
    const refused = await answerFor(action, { type: "picture", id: "p2", base64: "bm90IGEgcGljdHVyZQ==" });
    assert.equal(refused.ok, false);
    assert.equal(refused.message, "not a picture");
  });

  await check("many settings pages at once share one load of HubDeck's lists", async () => {
    const before = hub.requests.filter((r) => r.path === "/api/catalog").length;
    od.fromPage(action, { type: "lists" });
    od.fromPage(knob, { type: "lists" });
    await od.until(() => od.toPI[action]?.length && od.toPI[knob]?.length, "both answers");
    assert.equal(hub.requests.filter((r) => r.path === "/api/catalog").length, before, "the lists of a moment ago are reused");
    await listsFor(action, { type: "lists", fresh: true });
    assert.equal(hub.requests.filter((r) => r.path === "/api/catalog").length, before + 1, "Refresh asks HubDeck again");
  });

  await check("Refresh on the page: fresh lists and the key's picture drawn again", async () => {
    const previews = hub.previews.length;
    const lists = await listsFor(binding, { type: "lists", fresh: true });
    assert.equal(lists.ok, true);
    await od.until(() => hub.previews.slice(previews).some((p) => p.control === "keys.13"), "a new picture of the key");
  });

  await check("a press of a stored binding: down, then up", async () => {
    const n = hub.runs.length;
    await od.press(binding);
    await od.until(() => hub.runs.length >= n + 2, "two runs");
    assert.deepEqual(runsSince(n), [
      { profile: hub.desk, control: "keys.13", kind: "down" },
      { profile: hub.desk, control: "keys.13", kind: "up" },
    ]);
    assert.equal(od.alerts[binding], undefined);
    assert.equal(od.oks[binding], undefined, "no OK mark at every press");
  });

  await check("a press of an action with its settings", async () => {
    const n = hub.runs.length;
    await od.press(action);
    await od.until(() => hub.runs.length >= n + 2, "two runs");
    assert.deepEqual(runsSince(n), [
      { action: "core.media", params: { command: "next" }, kind: "down" },
      { action: "core.media", params: { command: "next" }, kind: "up" },
    ]);
  });

  await check("keyUp waits for its keyDown's answer (push to talk keeps its order)", async () => {
    const ptt = od.addKey({ position: 4, settings: { action: "core.mic", params: { mode: "pushToTalk" }, label: "Talk" } });
    hub.runDelay = 300;
    const n = hub.runs.length;
    od.keyDown(ptt);
    od.keyUp(ptt);
    await od.until(() => hub.runs.length >= n + 2, "two runs", 4000);
    hub.runDelay = 0;
    assert.deepEqual(runsSince(n).map((r) => r.kind), ["down", "up"]);
    assert.deepEqual(runsSince(n)[0], { action: "core.mic", params: { mode: "pushToTalk" }, kind: "down" });
  });

  await check("a key or dial that goes away while it is held (another profile shown): let go of in HubDeck, once", async () => {
    const settings = { action: "core.mic", params: { mode: "pushToTalk" }, label: "Talk" };
    for (const controller of ["Keypad", "Encoder"]) {
      const held = od.addKey({ position: 10, controller, settings });
      await od.until(() => od.images[held], "its picture");
      const n = hub.runs.length;
      if (controller === "Encoder") od.dialDown(held);
      else od.keyDown(held);
      await od.until(() => hub.runs.length > n, "the push");
      od.removeKey(held);
      await od.until(() => hub.runs.length >= n + 2, `the release of a ${controller}`);
      // the profile is shown again, and OpenDeck tells of the release after all
      od.addKey({ position: 10, controller, settings });
      if (controller === "Encoder") od.dialUp(held);
      else od.keyUp(held);
      await sleep(200);
      assert.deepEqual(runsSince(n).map((r) => [r.action, r.kind]), [["core.mic", "down"], ["core.mic", "up"]]);
    }
  });

  await check("HubDeck answers a push too late: it may have run it, so the release follows", async () => {
    const ptt = od.addKey({ position: 11, settings: { action: "core.mic", params: { mode: "pushToTalk" }, label: "Talk" } });
    const n = hub.runs.length;
    hub.runDelay = 4500;
    od.keyDown(ptt);
    await od.until(() => hub.runs.length > n, "the push");
    hub.runDelay = 0;
    od.keyUp(ptt);
    await od.until(() => hub.runs.length >= n + 2, "the release", 6000);
    assert.deepEqual(runsSince(n).map((r) => r.kind), ["down", "up"]);
    await od.until(() => od.alerts[ptt], "the alert for the push that got no answer");
    assert.equal(od.alerts[ptt], 1);
  });

  await check("settings changed on the page: a new picture, and the next press runs the new pick", async () => {
    const shown = hub.previews.length;
    od.settingsFromPage(empty, { profile: hub.desk, control: "h2/keys.0", label: "Hub 2 tools", inputs: ["press"] });
    await od.until(() => hub.previews.length > shown && od.images[empty] === PICTURE, "the new picture");
    const n = hub.runs.length;
    await od.press(empty);
    await od.until(() => hub.runs.length >= n + 2, "two runs");
    assert.deepEqual(runsSince(n)[0], { profile: hub.desk, control: "h2/keys.0", kind: "down" });
  });

  await check("an error answer: the alert on the key and HubDeck's reason in the log", async () => {
    const timer = od.addKey({ position: 5, settings: { profile: hub.stream, control: "keys.5", label: "Timer" } });
    const n = hub.runs.length;
    const logged = od.pluginLog.length;
    await od.press(timer);
    await od.until(() => od.alerts[timer] === 1, "the alert");
    await sleep(200);
    assert.equal(runsSince(n).length, 1, "no release after a push HubDeck refused");
    const said = () => od.pluginLog.slice(logged).filter((l) => /key 6 .*failed/.test(l)).length;
    assert.match(logSince(logged), /core\.timer shows on its own control/);
    assert.ok(od.logMessages.some((m) => m.includes("core.timer shows on its own control")), "also in OpenDeck's log");
    hub.nextRun = { status: 404, answer: { error: "keys.13 runs nothing in profile \"Everyday desk\"" } };
    await od.press(binding);
    await od.until(() => od.alerts[binding] === 1, "the alert for a 404");
    assert.match(logSince(logged), /keys\.13 runs nothing/);
    // said once, not at every press; another reason is news, and so is the same one after a run went through
    const refuse = async (answer, alerts) => {
      if (answer) hub.nextRun = answer;
      await od.press(timer);
      await od.until(() => od.alerts[timer] === alerts, "the alert");
      await sleep(100);
      return said();
    };
    assert.deepEqual([await refuse(null, 2), await refuse(null, 3)], [1, 1]);
    assert.equal(await refuse({ status: 400, answer: { error: "another reason" } }, 4), 2);
    const runs = hub.runs.length;
    hub.nextRun = { status: 200, answer: { ok: true } };
    await od.press(timer);
    await od.until(() => hub.runs.length >= runs + 2, "a push that HubDeck took, and its release");
    assert.equal(await refuse(null, 6), 3, "the release was refused and said again, the next push not");
  });

  await check("a page that the profile on the deck does not have, and a system monitor turned or set to show the next value: the alert, and HubDeck's reason in the log", async () => {
    const page = od.addKey({ position: 8, settings: { action: "core.page", params: { page: "tools" }, label: "Tools", inputs: ["press"] } });
    const stored = od.addKey({ position: 9, settings: { profile: hub.desk, control: "keys.13", label: "Tools page", inputs: ["press"] } });
    const next = od.addKey({ position: 13, settings: { action: "core.monitor", params: { press: "next" }, label: "CPU", inputs: ["press"] } });
    const dial = od.addKey({ position: 4, controller: "Encoder", settings: { action: "core.monitor", params: { press: "open" }, label: "CPU", inputs: ["press", "turn"] } });
    const refused = async (key, act, reason) => {
      const [alerts, logged] = [od.alerts[key] ?? 0, od.pluginLog.length];
      await act();
      await od.until(() => (od.alerts[key] ?? 0) > alerts && reason.test(logSince(logged)), () => `the alert and the line: ${logSince(logged)}`);
    };
    const taken = async (act, runs) => {
      const n = hub.runs.length;
      await act();
      await od.until(() => hub.runs.length >= n + runs, "the runs");
    };
    // the deck shows the desk, which has the page
    await taken(() => od.press(page), 2);
    await taken(() => od.press(stored), 2);
    // it shows a profile without that page: refused, also as a control stored in the profile that has it
    hub.index.active = hub.stream;
    await refused(page, () => od.press(page), /key 9 .*\(down\) failed: no page "tools" in the active profile/);
    await refused(stored, () => od.press(stored), /key 10 .*\(down\) failed: no page "tools" in the active profile/);
    hub.index.active = hub.desk;
    // a system monitor shows its values on a control of the deck only; a press that opens the system's one runs anywhere
    await refused(next, () => od.press(next), /key 14 .*\(down\) failed: core\.monitor shows its values on its own control: run it as a control of a profile the deck shows/);
    await refused(dial, () => od.dialRotate(dial, 1), /dial 5 .*\(turn\) failed: core\.monitor shows its values on its own control/);
    const alerts = od.alerts[dial];
    await taken(() => (od.dialDown(dial), od.dialUp(dial)), 2);
    hub.profiles.get(hub.desk).controls["keys.3"] = { action: "core.monitor", params: { press: "next" }, look: {} };
    od.settingsFromPage(next, { profile: hub.desk, control: "keys.3", label: "CPU", inputs: ["press"] });
    await taken(() => od.press(next), 2);
    await sleep(100);
    assert.deepEqual([od.alerts[page], od.alerts[stored], od.alerts[next], od.alerts[dial]], [1, 1, 1, alerts], "no alert for what HubDeck took");
    for (const key of [page, stored, next, dial]) od.removeKey(key);
  });

  await check("nothing picked: a press shows the alert and runs nothing", async () => {
    const blank = od.addKey({ position: 6, settings: {} });
    const n = hub.runs.length;
    const logged = od.pluginLog.length;
    for (let i = 0; i < 3; i++) await od.press(blank);
    await od.until(() => od.alerts[blank] === 3, "the alerts");
    await sleep(100);
    assert.equal(hub.runs.length, n);
    assert.equal(od.pluginLog.slice(logged).filter((l) => /key 7 .*nothing picked yet/.test(l)).length, 1, "said once");
  });

  await check("a dial: turns as `turn` with the ticks, pushes as down and up", async () => {
    const dial = od.addKey({ position: 0, controller: "Encoder", settings: { action: "core.volume", params: { target: "system" }, label: "Volume", inputs: ["press", "turn", "slide"] } });
    const n = hub.runs.length;
    od.dialRotate(dial, 3);
    od.dialRotate(dial, -1);
    od.dialDown(dial);
    od.dialUp(dial);
    await od.until(() => hub.runs.length >= n + 4, "four runs");
    assert.deepEqual(runsSince(n), [
      { action: "core.volume", params: { target: "system" }, kind: "turn", value: 3 },
      { action: "core.volume", params: { target: "system" }, kind: "turn", value: -1 },
      { action: "core.volume", params: { target: "system" }, kind: "down" },
      { action: "core.volume", params: { target: "system" }, kind: "up" },
    ]);
    const pressOnly = od.addKey({ position: 1, controller: "Encoder", settings: { profile: hub.desk, control: "keys.13", inputs: ["press"] } });
    const m = hub.runs.length;
    od.dialRotate(pressOnly, 2);
    await sleep(200);
    assert.equal(hub.runs.length, m, "a pick that does not turn is not sent turns");
  });

  await check("a dial shows HubDeck's PNG, which OpenDeck's own drawing of dials takes; a key beside it the drawing", async () => {
    const settings = { profile: hub.desk, control: "keys.13", label: "Tools page", inputs: ["press"] };
    const dial = od.addKey({ position: 2, controller: "Encoder", settings });
    const key = od.addKey({ position: 12, settings });
    await od.until(() => od.images[dial] && od.images[key], "both pictures");
    assert.equal(od.images[dial], `data:image/png;base64,${fixture.answers.previewBinding.answer.png}`);
    assert.match(od.images[key], /^data:image\/svg\+xml;base64,/);
  });

  await check("a dial's picture is as large as the dial is high; without one it has OpenDeck's own layout, with a title", async () => {
    const settings = { profile: hub.desk, control: "keys.13", label: "Tools page", inputs: ["press"] };
    const dial = od.addKey({ position: 3, controller: "Encoder", settings });
    await od.until(() => od.images[dial], "the picture");
    const items = od.layouts[dial].items;
    assert.deepEqual(items.find((i) => i.key === "icon").rect, [50, 0, 100, 100]);
    assert.ok(items.every((i) => i.rect[0] + i.rect[2] <= 200 && i.rect[1] + i.rect[3] <= 100), "inside the dial's part of the strip");
    assert.equal(items.find((i) => i.key === "title").value, " ", "else OpenDeck writes the action's name over the picture");
    od.settingsFromPage(dial, {});
    await od.until(() => od.layouts[dial] === "$X1" && od.images[dial] === "", "nothing picked");
    od.settingsFromPage(dial, settings);
    await od.until(() => od.images[dial], "the picture again");
    assert.ok(od.layouts[dial].items);
    od.removeKey(dial);
    assert.ok(!od.received.some((m) => m.event === "setFeedbackLayout" && !m.context.includes(".Encoder.")), "keys have no layout");
  });

  await check("HubDeck not running: the alert, no crash, and one log line for many presses", async () => {
    await hub.stop();
    const logged = od.pluginLog.length;
    for (let i = 0; i < 3; i++) await od.press(action);
    await od.until(() => od.alerts[action] === 3, "three alerts");
    const lines = od.pluginLog.slice(logged).filter((l) => !l.includes("debug:"));
    assert.equal(lines.filter((l) => /not running/.test(l)).length, 1, `one line, not one per press: ${lines.join(" | ")}`);
    assert.ok(od.toPI[action].some((m) => m.type === "away"), "an open settings page of the key is told, so that it asks again and says so");
    const lists = await listsFor(binding, { type: "lists", fresh: true });
    assert.equal(lists.ok, false);
    assert.equal(lists.problem, "not-running");
    assert.equal(od.exited, null, "the plugin still runs");
  });

  let later;
  await check("a picture while HubDeck is down: the action's icon and the key's label as a title", async () => {
    later = od.addKey({ position: 7, settings: { action: "core.media", params: {}, label: "Next track please now" } });
    await od.until(() => od.titles[later] !== undefined, "the title");
    assert.equal(od.images[later], "");
    assert.equal(od.titles[later], "Next\ntrack\nplease…");
  });

  await check("HubDeck starts again (on a new port): the keys get their pictures back without a press", async () => {
    const requests = hub.requests.length;
    await hub.start();
    // the title is taken off in a message of its own, after the picture
    await od.until(() => od.images[later] === LOOK_PICTURE && od.images[binding] === PICTURE && od.titles[later] === "", "the pictures drawn again, without a title over them", 5000);
    assert.match(od.pluginLog.join("\n"), /HubDeck answers again \(port \d+\)/);
    await sleep(1000);
    const asked = hub.requests.slice(requests).filter((r) => r.path === "/api/state").length;
    assert.ok(asked <= 1, `it stops asking once HubDeck answers (asked ${asked} times)`);
  });

  await check("HubDeck back: a press goes through, no alert", async () => {
    const n = hub.runs.length;
    const alerts = od.alerts[action];
    await od.press(action);
    await od.until(() => hub.runs.length >= n + 2, "two runs");
    assert.equal(od.alerts[action], alerts, "no alert");
  });

  await check("HubDeck restarted while the plugin had its old port: retried once, no alert", async () => {
    await hub.restart();
    const n = hub.runs.length;
    await od.press(binding);
    await od.until(() => hub.runs.length >= n + 2, "two runs");
    assert.deepEqual(runsSince(n)[0], { profile: hub.desk, control: "keys.13", kind: "down" });
    assert.equal(od.alerts[binding], 1, "only the earlier 404's alert");
  });

  await check("401: a new token is read again and the request sent once more", async () => {
    hub.token = "a-new-token-after-new-data-000";
    hub.writeFiles();
    const n = hub.runs.length;
    const before = hub.requests.length;
    await od.press(binding);
    await od.until(() => hub.runs.length >= n + 2, "two runs");
    const tries = hub.requests.slice(before).filter((r) => r.path === "/api/run");
    assert.equal(tries[0].authorization.endsWith("a-new-token-after-new-data-000"), false, "the first try had the old token");
    assert.equal(tries.length, 3, "a refused try, then down and up");
    assert.equal(od.alerts[binding], 1);
  });

  await check("401 that stays: the settings page says the token is wrong; a press alerts", async () => {
    hub.token = "the-token-hubdeck-has-now-0000";
    writeFileSync(join(hub.folder, "api-token"), "not-this-hubdecks-token-at-all");
    const lists = await listsFor(binding, { type: "lists", fresh: true });
    assert.equal(lists.problem, "token");
    await od.press(binding);
    await od.until(() => od.alerts[binding] === 2, "the alert");
    hub.writeFiles();
  });

  await check("a HubDeck without `run`: 202 means no run; the page and the log say so", async () => {
    hub.mode = "no-run";
    const logged = od.pluginLog.length;
    await od.press(action);
    await od.until(() => (od.alerts[action] ?? 0) >= 4 && /has no `run`/.test(logSince(logged)), "the alert and the line in the log");
    const lists = await listsFor(binding, { type: "lists", fresh: true });
    assert.equal(lists.ok, true);
    assert.equal(lists.hasRun, false);
    hub.mode = "run";
  });

  await check("`run` switched off in HubDeck: the page is told, presses say it once; switched on, it goes on by itself", async () => {
    hub.mode = "off";
    const logged = od.pluginLog.length;
    const alerts = od.alerts[action] ?? 0;
    const runs = hub.runs.length;
    for (let i = 0; i < 3; i++) await od.press(action);
    await od.press(binding);
    await od.until(() => (od.alerts[action] ?? 0) >= alerts + 3, "an alert for each press");
    assert.equal(hub.runs.length, runs, "nothing ran");
    const said = od.pluginLog.slice(logged).filter((l) => /Let other programs run your controls and actions/.test(l));
    assert.equal(said.length, 1, "one line for four presses");
    assert.match(said[0], /is off\. Switch it on in HubDeck's Settings > Plugins, under Advanced/);
    assert.deepEqual(od.toPI[action].at(-1), { type: "run", run: "off" }, "an open settings page of the key is told without asking");
    assert.doesNotMatch(logSince(logged), /has no `run`/, "not taken for a HubDeck without `run`");
    const lists = await listsFor(binding, { type: "lists", fresh: true });
    assert.equal(lists.ok, true);
    assert.equal(lists.run, "off");
    assert.equal(lists.hasRun, true, "it has `run`; it is switched off");
    assert.deepEqual(await answerFor(binding, { type: "run" }), { type: "run", run: "off" });
    hub.mode = "run";
    assert.deepEqual(await answerFor(binding, { type: "run" }), { type: "run", run: "on" });
    assert.match(logSince(logged), /`run` is switched on: presses go through again/);
    assert.equal((await listsFor(binding)).run, "on", "the lists kept for a moment know it too");
    const n = hub.runs.length;
    await od.press(action);
    await od.until(() => hub.runs.length >= n + 2, "runs again");
  });

  await check("an action's settings are never in the log, only which are set", async () => {
    const secret = od.addKey({ position: 5, settings: { action: "core.live", params: { source: "url", url: "https://example.org/value", secret: "tname-not-for-logs" }, label: "Live value", inputs: ["press"] } });
    const n = hub.runs.length;
    await od.press(secret);
    await od.until(() => hub.runs.length >= n + 2, "the runs");
    assert.equal(hub.runs.at(-2).params.secret, "tname-not-for-logs", "HubDeck gets the settings");
    assert.ok(!od.pluginLog.join("\n").includes("tname-not-for-logs"), "the log does not");
    assert.match(od.pluginLog.join("\n"), /run action core\.live \(settings source, url, secret\) down/);
    od.removeKey(secret);
  });

  await check("HubDeck's folder set in the plugin's global settings", async () => {
    const other = await new FakeHubDeck({ folder: join(scratch, "other"), token: "other-hubdeck-token-0123456" }).start();
    await folderFromPage({ hubdeckFolder: other.folder });
    assert.ok(other.previews.length > 0, "pictures from the other HubDeck");
    const n = other.runs.length;
    await od.press(action);
    await od.until(() => other.runs.length >= n + 2, "runs at the other HubDeck");
    const lists = await listsFor(binding, { type: "lists", fresh: true });
    assert.equal(lists.folder, other.folder);
    await folderFromPage({});
    await other.stop();
  });

  await check("the settings page's script errors reach the plugin's log", async () => {
    const logged = od.pluginLog.length;
    od.fromPage(binding, { type: "pageError", message: "TypeError: x is undefined (pi.js:10)" });
    await od.until(() => logSince(logged).includes("settings page error: TypeError"), "the line");
  });

  await check("a key that goes away is forgotten; nothing is sent for it", async () => {
    od.removeKey(knob);
    await sleep(100);
    const sent = od.received.length;
    await folderFromPage({ hubdeckFolder: hub.folder });
    await sleep(100);
    assert.ok(!od.received.slice(sent).some((m) => m.context === knob));
  });

  await check("every message the plugin sent is one OpenDeck takes, and the token is never logged", async () => {
    assert.deepEqual(od.dropped, []);
    for (const token of [hub.token, "a-new-token-after-new-data-000", "the-token-hubdeck-has-now-0000", "other-hubdeck-token-0123456", "not-this-hubdecks-token-at-all"]) {
      assert.ok(!od.pluginLog.join("\n").includes(token), "not in the plugin's log");
      assert.ok(!od.logMessages.join("\n").includes(token), "not in OpenDeck's log");
      assert.ok(![...od.instances.values()].some((i) => JSON.stringify(i.settings).includes(token)), "not in a key's settings");
    }
    assert.ok(hub.requests.every((r) => !r.path.includes("token")));
  });

  await check("OpenDeck closes the connection: the plugin stops", async () => {
    for (const client of od.server.clients) client.close();
    await od.until(() => od.exited, "the plugin to exit");
    assert.equal(od.exited.code, 0);
  });

  console.log(`\nAll ${step} end-to-end checks passed.`);
} catch (e) {
  console.error(`\nnot ok ${step}:`, e);
  console.error("\nThe plugin's log:\n" + od.pluginLog.map((l) => "  " + l).join("\n"));
  process.exitCode = 1;
} finally {
  await od.stop();
  await hub.stop();
  rmSync(scratch, { recursive: true, force: true });
}
