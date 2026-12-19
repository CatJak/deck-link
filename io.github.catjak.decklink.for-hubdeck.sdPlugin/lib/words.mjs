// The words Deck Link's HubDeck plugin uses for where things stand: the message at the top of the
// settings page, the list of what it checks, and what a control's last press did. They are made
// here, not in the page, so that the log and the page say the same and tests can read them.

import { join } from "node:path";

import { NEEDS, OPENDECK_HALF } from "./opendeck-side.mjs";

/** The name of the deck Deck Link's OpenDeck plugin adds to OpenDeck. */
export const DECK_NAME = "HubDeck (Deck Link)";

const clock = (at) => new Date(at).toTimeString().slice(0, 8);

export const placeName = (control, index) => `${control === "dial" ? "dial" : "key"} ${Number(index) + 1}`;

/**
 * Where OpenDeck keeps its log of Deck Link's plugin, told from its config folder: OpenDeck's logs
 * are in its data folder (Tauri's `app_log_dir`), `~/.local/share/opendeck/logs` on Linux, also
 * inside a Flatpak's own folder; `~/Library/Logs/opendeck` on macOS; `%LOCALAPPDATA%\opendeck\logs`
 * on Windows.
 */
export function pluginLog(config, platform = process.platform) {
  const file = join("plugins", `${OPENDECK_HALF}.log`);
  const text = String(config ?? "");
  if (platform === "win32") return join("%LOCALAPPDATA%", "opendeck", "logs", file);
  if (platform === "darwin") return join("~", "Library", "Logs", "opendeck", file);
  const flatpak = /^(.*[/\\]\.var[/\\]app[/\\][^/\\]+)[/\\]config[/\\]opendeck$/.exec(text);
  if (flatpak) return join(flatpak[1], "data", "opendeck", "logs", file);
  const home = /^(.*)[/\\]\.config[/\\]opendeck$/.exec(text);
  return join(home ? home[1] : "~", ".local", "share", "opendeck", "logs", file);
}

/**
 * Where the link stands: `{code, level: "ok" | "warn" | "bad", text, more: [lines]}`.
 * `facts`: `{version, linked, hello, side}`; `hello` is what OpenDeck's plugin said when it linked
 * (`{version, opendeck, place, why}`), `side` what lib/opendeck-side.mjs saw (null: not looked yet),
 * with `fresh: true` while what it saw running was first seen a moment ago.
 */
export function statusOf({ version, linked, hello, side }) {
  if (linked) {
    const opendeck = hello?.opendeck ? `OpenDeck ${hello.opendeck}` : "OpenDeck";
    if (hello && hello.place === false) {
      return {
        code: "linked-manual",
        level: "warn",
        text: `Linked to ${opendeck}, but Deck Link puts nothing on its deck by itself here: ${hello.why || "this OpenDeck keeps its profiles another way"}.`,
        more: [`Drag the actions you want onto the deck "${DECK_NAME}" in OpenDeck's window, then pick them under "Deck Link's deck in OpenDeck" below.`],
      };
    }
    return { code: "linked", level: "ok", text: `Linked to ${opendeck}.`, more: [] };
  }
  if (!side) return { code: "looking", level: "warn", text: "Looking for OpenDeck…", more: [] };
  const plugins = side.config ? join(side.config, "plugins") : null;
  if (!side.config) {
    return {
      code: "no-opendeck",
      level: "bad",
      text: "OpenDeck was not found on this computer. Install OpenDeck and Deck Link's OpenDeck plugin, start OpenDeck, then press Refresh.",
      more: [`Looked in: ${side.looked.join(", ")}`],
    };
  }
  if (side.half === "missing") {
    return {
      code: "half-missing",
      level: "bad",
      text: `Deck Link's OpenDeck plugin is not installed in OpenDeck. Put the folder ${OPENDECK_HALF} into ${plugins}, restart OpenDeck, then press Refresh.`,
      more: [],
    };
  }
  if (side.half === "old") {
    return {
      code: "half-old",
      level: "bad",
      text: `Deck Link's OpenDeck plugin is version ${side.halfVersion || "?"}, too old for this one (${version}). Replace the folder ${OPENDECK_HALF} in ${plugins} with the one of Deck Link ${NEEDS} or later, restart OpenDeck, then press Refresh.`,
      more: [],
    };
  }
  // OpenDeck starts its plugins a moment after it starts itself, and the two plugins link a moment
  // after that: no alarm while that moment lasts
  if (side.fresh && side.running === "app") return { code: "looking", level: "warn", text: "OpenDeck is running; waiting for it to start Deck Link's plugin…", more: [] };
  if (side.fresh && side.running === "plugin") return { code: "looking", level: "warn", text: "OpenDeck's Deck Link plugin is running; waiting for it to link…", more: [] };
  if (side.running === "plugin") {
    const w = side.waiting;
    const more =
      w && !w.plugin && Array.isArray(w.looked)
        ? [`It does not find this plugin: it looked in ${w.looked.join(", ")}. If HubDeck keeps its data somewhere else, set "HubDeck's data folder" in the settings of a Deck Link key in OpenDeck.`]
        : ["It links within a few seconds of starting. Press Refresh."];
    return { code: "not-linked", level: "warn", text: "OpenDeck's Deck Link plugin is running but has not linked with HubDeck yet.", more };
  }
  if (side.running === "app") {
    return {
      code: "not-started",
      level: "bad",
      text: "OpenDeck is running, but it has not started Deck Link's plugin. It needs Node 22 or later where OpenDeck finds it. Restart OpenDeck, then press Refresh.",
      more: [`OpenDeck's log of the plugin: ${pluginLog(side.config)}`],
    };
  }
  return { code: "not-running", level: "bad", text: "OpenDeck is not running. Start it, then press Refresh.", more: [] };
}

/**
 * What a control's settings stand for now: `{code, text}`.
 * `nothing`: nothing picked; `away`: not linked; `waiting`: linked, the deck's list not here yet;
 * `empty`: its place on Deck Link's deck has no action any more; `other`: another action is there;
 * `ok`.
 */
export function standingOf({ target, settings, linked, slotsKnown, slot }) {
  if (!target) return { code: "nothing", text: "Nothing picked yet." };
  // by the title its key has in OpenDeck, as the settings page names it, else by the action's name
  const named = String(settings?.title ?? "").replace(/\s+/g, " ").trim() || settings?.name;
  const what = named ? `"${named}"` : "its action";
  if (!linked) return { code: "away", text: `OpenDeck is not linked, so ${what} cannot run.` };
  if (!slotsKnown) return { code: "waiting", text: "Waiting for OpenDeck's list of its deck." };
  const place = `${placeName(target.control, target.index)} of the deck "${DECK_NAME}"`;
  if (!slot) return { code: "empty", text: `OpenDeck has no action any more where ${what} was (${place}): pick it again.` };
  if (settings?.action && slot.action !== settings.action) return { code: "other", text: `OpenDeck has another action ("${slot.name}") where ${what} was (${place}): pick again.` };
  return { code: "ok", text: `Runs "${slot.name}" on ${place} in OpenDeck.` };
}

/** The label a control shows while it has no picture of OpenDeck's. */
export const TITLES = { nothing: "Pick an\naction", away: "No\nOpenDeck", empty: "Pick\nagain", other: "Pick\nagain" };

/** What the last press of a control did, as one line. */
export function pressLine(last) {
  if (!last) return "No press since HubDeck started.";
  return `${clock(last.at)}: ${last.text}`;
}

/**
 * What Deck Link checks, in order: `[{ok: true | false | null, text}]` (null: not reached, or not
 * known). `facts` as for `statusOf`, plus `node`, `since` (when the link came up), `standing`,
 * `last` and `old` (the folder of Deck Link 0.2's HubDeck plugin, if it is still installed).
 */
export function chainOf({ version, node, linked, since, hello, side, standing, last, old }) {
  const chain = [{ ok: true, text: `HubDeck started Deck Link's plugin (${version}, Node ${node}).` }];
  if (linked) {
    chain.push({ ok: true, text: `Deck Link's OpenDeck plugin is installed in OpenDeck${hello?.version ? ` (${hello.version})` : ""}.` });
    chain.push({ ok: true, text: `OpenDeck${hello?.opendeck ? ` ${hello.opendeck}` : ""} is running and started it.` });
    chain.push({ ok: true, text: `The two plugins are linked${since ? ` (since ${clock(since)})` : ""}.` });
  } else {
    const installed = side ? side.half === "ok" : null;
    chain.push({
      ok: installed,
      text: !side
        ? "Deck Link's OpenDeck plugin: not looked for yet."
        : side.half === "ok"
          ? `Deck Link's OpenDeck plugin is installed in OpenDeck (${side.halfVersion}, ${side.halfFolder}).`
          : side.half === "old"
            ? `Deck Link's OpenDeck plugin is too old (${side.halfVersion || "?"} in ${side.halfFolder}; ${NEEDS} or later is needed).`
            : `Deck Link's OpenDeck plugin is not installed in OpenDeck (looked in ${side.looked.join(", ")}).`,
    });
    const running = !installed ? null : side.running === "plugin" ? true : side.running === "unknown" ? null : false;
    chain.push({
      ok: running,
      text: running ? "OpenDeck is running and started it." : running === false ? (side.running === "app" ? "OpenDeck is running, but has not started Deck Link's plugin." : "OpenDeck is not running.") : "OpenDeck running: not known.",
    });
    chain.push({ ok: running ? false : null, text: "The two plugins are not linked." });
  }
  if (standing) chain.push({ ok: standing.code === "ok" ? true : standing.code === "waiting" || (standing.code === "away" && !linked) ? null : false, text: `This control: ${standing.text}` });
  chain.push({ ok: last ? last.ok : null, text: `Last press: ${pressLine(last)}` });
  if (old) chain.push({ ok: false, text: `Deck Link 0.2's HubDeck plugin is still installed (${old}): delete that folder and restart HubDeck. Controls set to its "OpenDeck key" or "OpenDeck dial" do nothing with this version: set them to "OpenDeck action".` });
  return chain;
}
