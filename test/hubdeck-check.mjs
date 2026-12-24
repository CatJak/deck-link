// The plugin against a real HubDeck *test copy* (not part of `npm test`): the plugin process,
// driven by the fake OpenDeck, lists the real catalog and profiles, shows a real picture, and its
// presses really turn a page or switch a profile, read back through `GET /api/state`.
//
//   node test/hubdeck-check.mjs <the test copy's data folder>
//
// It sets up profiles in that HubDeck (test/hubdeck-world.mjs), so it refuses a HubDeck that is
// not a test copy (`HUBDECK_AUTOMATION=<folder>`, see HubDeck's app/src-tauri/src/automation.rs).
// The checks of hub 2 run only on a HubDeck with hubs (multi-hub); elsewhere they are skipped and
// say so. The example counter plugin (HubDeck's plugins/example-counter) is expected in the test
// copy's plugins folder.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { FakeOpenDeck, PLUGIN_UUID, copyPlugin } from "./fake-opendeck.mjs";
import { api, isTestCopy, runSwitchProblem, setUpWorld, DESK, STREAM } from "./hubdeck-world.mjs";
import { keyPicture } from "../for-opendeck/io.github.catjak.decklink.sdPlugin/lib/key-picture.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const folder = process.argv[2] ? resolve(process.argv[2]) : "";
if (!folder) {
  console.error("usage: node test/hubdeck-check.mjs <HubDeck test copy's data folder>");
  process.exit(2);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

let failed = 0;
let passed = 0;
let skipped = 0;
function report(ok, what, detail) {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail === undefined ? "" : `\n      ${detail}`}`);
}
function skip(what, why) {
  skipped++;
  console.log(`SKIP  ${what}\n      ${why}`);
}

const ids = await setUpWorld(hub);
console.log(`test copy at ${folder}, API on port ${hub.port}; profiles: ${DESK} = ${ids.desk}, ${STREAM} = ${ids.stream}; ${ids.hubs ? "hubs (multi-hub)" : "no hubs: the checks of hub 2 are skipped"}`);
const NO_HUBS = "this HubDeck has no hubs of their own (no `shown` in GET /api/profiles)";
const state = async () => (await hub.get("state")).answer;
// what hub 2 shows: listed as "2", or as "0" (every hub not listed) when no profile names it
const hub2 = (s) => s.shown?.["2"] ?? s.shown?.["0"];
// start from the desk on its main page, on both hubs
await hub.post("profiles/" + ids.desk + "/activate");
await hub.post("run", { action: "core.page", params: { page: "" } });
await sleep(300);

const scratch = mkdtempSync(join(tmpdir(), "decklink-check-"));
const od = await new FakeOpenDeck({ quiet: true }).start();
od.spawnPlugin({ folder: copyPlugin(join(here, "..", "for-opendeck", PLUGIN_UUID), join(scratch, PLUGIN_UUID)), env: { DECKLINK_HUBDECK_FOLDER: folder, DECKLINK_OPENDECK_FOLDER: join(folder, "no-opendeck-here"), DECKLINK_DEBUG: "1" } });
await od.until(() => od.registered, "the plugin to register");

try {
  // ---- pictures ----
  const keys = {
    toolsPage: od.addKey({ position: 0, settings: { profile: ids.desk, control: "keys.13", label: "Tools page", inputs: ["press"] } }),
    back: od.addKey({ position: 1, settings: { profile: ids.desk, control: "tools/keys.0:hold", label: "Back (hold)", inputs: ["press"] } }),
    toStream: od.addKey({ position: 2, settings: { profile: ids.desk, control: "keys.14", label: "To Stream", inputs: ["press"] } }),
    actionPage: od.addKey({ position: 3, settings: { action: "core.page", params: { page: "tools" }, label: "Go to page", inputs: ["press"] } }),
    actionDesk: od.addKey({ position: 4, settings: { action: "core.profile", params: { profile: ids.desk }, label: "Switch profile", inputs: ["press"] } }),
    ...(ids.hubs ? { hub2: od.addKey({ position: 5, settings: { profile: ids.desk, control: "h2/keys.0", label: "Hub 2 tools", inputs: ["press"] } }) } : {}),
    timer: od.addKey({ position: 6, settings: { profile: ids.stream, control: "keys.5", label: "Timer", inputs: ["press", "turn"] } }),
    dial: od.addKey({ position: 0, controller: "Encoder", settings: { profile: ids.desk, control: "dial", label: "Volume", inputs: ["press", "turn", "slide"] } }),
  };
  await od.until(() => Object.values(keys).every((k) => od.images[k] !== undefined), "a picture on every key", 15000);
  if (!ids.hubs) skip("picture of hub2 (h2/keys.0)", NO_HUBS);
  for (const [name, context] of Object.entries(keys)) {
    const image = od.images[context];
    const pick = od.instances.get(context).settings;
    // a key: HubDeck's drawing; the dial: HubDeck's PNG
    const [, kind, data] = /^data:image\/(svg\+xml|png);base64,(.+)$/.exec(image) ?? [];
    const bytes = Buffer.from(data ?? "", "base64");
    let size = null;
    if (kind === "png" && bytes.subarray(1, 4).toString() === "PNG") size = `PNG, ${bytes.readUInt32BE(16)} x ${bytes.readUInt32BE(20)}`;
    const root = kind === "svg+xml" && /^<svg [^>]*width="(\d+)" height="(\d+)"/.exec(bytes.toString());
    if (root) size = `SVG, ${root[1]} x ${root[2]}`;
    const wanted = pick.control === "dial" ? "PNG, 240 x 240" : "SVG, 288 x 288";
    // a binding's picture must be HubDeck's picture of that binding, not a stand-in drawn from its look
    const own = pick.control ? await hub.post("preview", { profile: pick.profile, control: pick.control }) : null;
    const same = !own || (own.status === 200 && image === keyPicture(own.answer));
    const why = own && !same ? `; HubDeck's own picture of ${pick.control}: ${own.status} ${own.status === 200 ? `${own.answer.png.length} base64 characters, not the same` : JSON.stringify(own.answer)}` : "";
    report(size === wanted && same, `picture of ${name}: HubDeck's ${wanted.slice(0, 3)}${own ? " of that binding" : ""}`, size ? `${size} px, ${bytes.length} bytes${why}` : `got ${JSON.stringify(image.slice(0, 40))}, title ${JSON.stringify(od.titles[context])}`);
  }

  // ---- the settings page's lists ----
  od.fromPage(keys.toolsPage, { type: "lists" });
  await od.until(() => od.toPI[keys.toolsPage]?.length, "the lists", 15000);
  const lists = od.toPI[keys.toolsPage][0];
  report(lists.ok && lists.hasRun, "lists: HubDeck reached, it has run", `ok=${lists.ok} hasRun=${lists.hasRun} folder=${lists.folder}`);
  const groups = lists.bindings?.groups ?? [];
  console.log("      binding groups: " + groups.map((g) => `${g.title}${g.place ? " / " + g.place : ""} (${g.items.length})`).join(", "));
  const find = (control, profile = ids.desk) => groups.flatMap((g) => g.items.map((i) => ({ ...i, place: g.place }))).find((i) => i.control === control && i.profile === profile);
  for (const [control, name, place] of [
    ["keys.13", "Key 14", ""],
    ["tools/keys.0:hold", "Key 1 · hold", "Page Tools"],
    ["keys.12:double", "Key 13 · double press", ""],
    ["h2/keys.0", "Key 1", "Hub 2"],
    ["h2/tools/keys.1", "Key 2", "Hub 2 · page Tools"],
    ["keys.11", "Key 12", ""],
  ]) {
    if (control.startsWith("h2/") && !ids.hubs) {
      skip(`lists: ${control} shown as "${name}" under "${place}"`, NO_HUBS);
      continue;
    }
    const item = find(control);
    report(item?.name === name && item?.place === place, `lists: ${control} shown as "${name}"${place ? ` under "${place}"` : ""}`, item ? `name "${item.name}", place "${item.place}", label "${item.label}", action "${item.action}"` : "not listed");
  }
  const actionGroups = lists.actions?.groups ?? [];
  console.log(`      ${actionGroups.length} action groups, ${actionGroups.reduce((n, g) => n + g.items.length, 0)} actions; first "${actionGroups[0]?.title}"`);
  const plugin = actionGroups.find((g) => g.items.some((i) => i.action === "dev.hubdeck.example-counter/count"));
  report(plugin?.plugin === true && plugin.title === "Example: counter", "lists: a plugin's actions in a group of their own", plugin ? `"${plugin.title}": ${plugin.items.map((i) => i.action).join(", ")}` : `no group has the example counter (is plugins/example-counter in the test copy's plugins folder?); plugin groups: ${actionGroups.filter((g) => g.plugin).map((g) => g.title).join(", ") || "none"}`);
  report(lists.actions?.hidden === 3, "lists: timer, clock and pomodoro left out of the actions", `hidden ${lists.actions?.hidden}`);
  report(!JSON.stringify(lists).includes(readFileSync(join(folder, "api-token"), "utf8").trim()), "lists: no token in what the settings page gets");

  // ---- presses, read back ----
  const press = async (key) => {
    const runs = od.pluginLog.length;
    await od.press(key, 60);
    await sleep(700);
    return od.pluginLog.slice(runs);
  };
  let s = await state();
  report(s.page == null, "before: the desk on its main page", `active ${s.active}, page ${s.page}`);

  await press(keys.toolsPage);
  s = await state();
  report(s.page === "tools", "press of the desk's keys.13 (a page key): hub 1 shows page tools", `page ${JSON.stringify(s.page)}`);

  await press(keys.back);
  s = await state();
  report(s.page == null, "press of tools/keys.0:hold (a gesture on a page): back to the main page", `page ${JSON.stringify(s.page)}`);

  await press(keys.actionPage);
  s = await state();
  report(s.page === "tools", "press of the action core.page {page: tools}: page tools", `page ${JSON.stringify(s.page)}`);
  await hub.post("run", { action: "core.page", params: { page: "" } });
  await sleep(300);

  if (ids.hubs) {
    await press(keys.hub2);
    s = await state();
    // pages belong to the profile, so hub 1 follows while it shows the same profile (HubDeck:
    // engine/mod.rs `set_page`)
    report(hub2(s)?.page === "tools", "press of h2/keys.0 (a key of hub 2): hub 2 shows page tools", `hub 1 page ${JSON.stringify(s.page)}, hub 2 ${JSON.stringify(hub2(s))}`);
    await hub.post("run", { profile: ids.desk, control: "h2/tools/keys.1" });
    await sleep(300);
    s = await state();
    report(hub2(s) !== undefined && hub2(s).page == null, "hub 2's own back key (h2/tools/keys.1, run directly): main page again", `hub 2 ${JSON.stringify(hub2(s))}`);
  } else {
    skip("press of h2/keys.0 (a key of hub 2): hub 2 shows page tools", NO_HUBS);
    skip("hub 2's own back key (h2/tools/keys.1, run directly): main page again", NO_HUBS);
  }

  await press(keys.toStream);
  s = await state();
  report(s.active === ids.stream, "press of keys.14 (core.profile): the Stream profile is active", `active ${s.active}`);

  await press(keys.actionDesk);
  s = await state();
  report(s.active === ids.desk, "press of the action core.profile {profile: desk}: the desk is active again", `active ${s.active}`);

  const alerts = od.alerts[keys.timer] ?? 0;
  const lines = await press(keys.timer);
  report((od.alerts[keys.timer] ?? 0) === alerts + 1 && lines.some((l) => l.includes("core.timer shows on its own control")), "press of Stream's timer (off the deck): HubDeck refuses, the key alerts, its reason is logged", lines.filter((l) => !l.includes("debug:")).join(" | "));

  // a turn of the desk's dial: core.volume, which a test copy does not carry out but answers
  const logFile = join(folder, "logs", "hubdeck.log");
  const before = readFileSync(logFile, "utf8").length;
  od.dialRotate(keys.dial, 2);
  await sleep(800);
  const hubLog = readFileSync(logFile, "utf8").slice(before);
  report((od.alerts[keys.dial] ?? 0) === 0 && /test copy: core\.volume not run/.test(hubLog), "turn of the dial (core.volume): HubDeck took it (a test copy logs it instead of changing the volume)", hubLog.split("\n").filter((l) => l.includes("core.volume")).slice(-1)[0]?.trim());

  report(od.dropped.length === 0, "OpenDeck would take every message the plugin sent", JSON.stringify(od.dropped.slice(0, 2)));
} catch (e) {
  report(false, "the check itself", e?.stack ?? String(e));
} finally {
  await od.stop();
  rmSync(scratch, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
console.log(failed ? `${failed} FAILED` : "all passed");
process.exitCode = failed ? 1 : 0;
