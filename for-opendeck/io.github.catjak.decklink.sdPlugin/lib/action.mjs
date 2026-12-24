// The "HubDeck action" on an OpenDeck key or dial: the one place that knows both sides. It keeps
// what each key picked, shows HubDeck's picture of it, runs it at a press, and answers the
// settings page.
//
// OpenDeck's messages to a plugin and their fields: src-tauri/src/events/outbound/ (will_appear.rs,
// keypad.rs, encoder.rs, settings.rs, property_inspector.rs). A key's settings come with every
// event; the settings page's `setSettings` reaches the plugin as `didReceiveSettings`
// (src-tauri/src/events/inbound/settings.rs).

import { existsSync } from "node:fs";

import { isDeckLinkAction, isOwnDeck } from "./deck.mjs";
import { UNREACHABLE } from "./hubdeck.mjs";
import { paramsForLog, pickLists } from "./hubdeck-fields.mjs";
import { actionGroups, bindingGroups, choices, lookOf, pickOf, runBody, shortTitle } from "./hubdeck-lists.mjs";
import { keyPicture } from "./key-picture.mjs";

export const ACTION_UUID = "io.github.catjak.decklink.hubdeck";

/** How long the lists for the settings page are reused (OpenDeck loads the page of every key of a profile at once). */
const LISTS_FOR_MS = 5000;
const CATALOG_FOR_MS = 60000;
/** How long a profile read to check a press on Deck Link's own deck is reused. */
const PROFILE_FOR_MS = 3000;
/** How long HubDeck's lists of programs, games and playlists are reused. */
const PICK_LISTS_FOR_MS = 60000;
/**
 * How a dial shows HubDeck's picture: as large as fits, with a title typed in OpenDeck's window over
 * it, as on a key. The title in the file is a space, because OpenDeck writes the action's name where
 * a layout has an empty one (OpenDeck: src-tauri/src/encoder_layouts.rs, `get_encoder_image`).
 */
const PICTURE_LAYOUT = "layouts/dial.json";
/** How it shows anything else: OpenDeck's own layout, as in the manifest, a title above 48 x 48. */
const PLAIN_LAYOUT = "$X1";
/** The largest picture the settings page may send through OpenDeck to give to HubDeck. */
const MAX_PICTURE_FROM_PAGE = 8 * 1024 * 1024;

function describe(pick) {
  if (!pick) return "nothing";
  return pick.type === "binding" ? `${pick.control} of profile ${pick.profile}` : `action ${pick.action}`;
}

/** A key's own name in log lines: its place in OpenDeck, without the profile. */
function keyName(context) {
  // device.profile.controller.position.index; a profile's name may hold dots itself
  const parts = String(context).split(".");
  const [controller, position, index] = parts.slice(-3);
  const device = parts[0];
  const where = controller === "Encoder" ? `dial ${Number(position) + 1}` : `key ${Number(position) + 1}`;
  return `${where}${Number(index) ? ` (in a multi action)` : ""} on ${device}`;
}

export class HubDeckKeys {
  #od;
  #hd;
  #log;
  #debugFile;
  #debugCheckedAt = 0;
  #debugOn = false;
  #debugAlways = false;
  /** context -> { settings, controller, seq, chain, down, said, layout } */
  #keys = new Map();
  #catalog = null;
  #catalogAt = 0;
  #catalogLoading = null;
  #lists = null;
  #listsAt = 0;
  #listsLoading = null;
  /** while keys wait for HubDeck: the timer that asks whether it answers yet */
  #watch = null;
  #watchMs;
  /** profile id -> { at, loading } read to check presses on that deck */
  #profiles = new Map();
  /** "context pick" already logged as refused, so a key held to it is logged once */
  #refused = new Set();
  /** why HubDeck takes no run at all ("run-off", "no-run"), said once until a run goes through again */
  #noRuns = null;
  /** HubDeck's programs and games, as it gave them: `[apps, games]` */
  #pickLists = null;
  #pickListsAt = 0;
  #pickListsLoading = null;
  /** Spotify's playlists, once a settings page showed a field for them */
  #playlists = null;
  #playlistsAt = 0;
  #playlistsLoading = null;

  /**
   * `opendeck`: an OpenDeck (lib/opendeck.mjs); `hubdeck`: a HubDeck (lib/hubdeck.mjs);
   * `log(line)`: the plugin's log; `debugFile`: while this file exists, more is logged;
   * `watchMs`: while HubDeck can't be reached and keys show no picture of it, how often to ask
   * whether it answers yet (OpenDeck may start before HubDeck, at login).
   */
  constructor({ opendeck, hubdeck, log, debugFile = null, debug = false, watchMs = 15000 }) {
    this.#od = opendeck;
    this.#hd = hubdeck;
    this.#watchMs = watchMs;
    hubdeck.onBack = () => {
      this.#stopWatching();
      this.#allPictures().catch((e) => this.#log(`pictures: ${e?.stack ?? e}`));
    };
    this.#log = log;
    this.#debugFile = debugFile;
    this.#debugAlways = debug;
    const on = (event, handler) =>
      opendeck.on(event, (m) => {
        try {
          const done = handler.call(this, m);
          if (done && typeof done.catch === "function") done.catch((e) => this.#log(`${event}: ${e?.stack ?? e}`));
        } catch (e) {
          this.#log(`${event}: ${e?.stack ?? e}`);
        }
      });
    on("willAppear", this.#willAppear);
    on("willDisappear", this.#willDisappear);
    on("didReceiveSettings", this.#didReceiveSettings);
    on("keyDown", (m) => this.#press(m, "down"));
    on("keyUp", (m) => this.#press(m, "up"));
    on("dialDown", (m) => this.#press(m, "down"));
    on("dialUp", (m) => this.#press(m, "up"));
    on("dialRotate", this.#turn);
    on("sendToPlugin", this.#fromSettingsPage);
    on("didReceiveGlobalSettings", this.#globalSettings);
    on("systemDidWakeUp", () => this.#allPictures());
  }

  #debug(line) {
    if (this.#debugFile && Date.now() - this.#debugCheckedAt > 3000) {
      this.#debugCheckedAt = Date.now();
      this.#debugOn = existsSync(this.#debugFile);
    }
    if (this.#debugOn || this.#debugAlways) this.#log(`debug: ${line}`);
  }

  /** The key of a message, made if OpenDeck never told of it (a missed willAppear); its settings as the message has them. */
  #key(m) {
    let key = this.#keys.get(m.context);
    if (!key) {
      key = { settings: {}, controller: "Keypad", seq: 0, chain: Promise.resolve(), down: null, said: new Set() };
      this.#keys.set(m.context, key);
    }
    const payload = m.payload ?? {};
    if (payload.settings && typeof payload.settings === "object") key.settings = payload.settings;
    if (typeof payload.controller === "string") key.controller = payload.controller;
    return key;
  }

  #willAppear(m) {
    this.#key(m).layout = null; // OpenDeck may have read its profile anew, with the manifest's layout
    this.#debug(`willAppear ${keyName(m.context)}: ${describe(pickOf(this.#keys.get(m.context).settings))}`);
    return this.#picture(m.context);
  }

  /**
   * A key that goes away while it is held (another profile shown, its action taken off) is let go
   * of here: OpenDeck sends its release to nobody (outbound/keypad.rs `key_up`: only to the key
   * the push went to; encoder.rs `dial_press`: to what the dial shows by then).
   */
  #willDisappear(m) {
    const key = this.#keys.get(m.context);
    this.#keys.delete(m.context);
    if (key) return this.#release(m.context, key);
  }

  #didReceiveSettings(m) {
    this.#key(m);
    this.#debug(`settings of ${keyName(m.context)}: ${describe(pickOf(this.#keys.get(m.context).settings))}`);
    return this.#picture(m.context);
  }

  // ---------- pressing ----------

  /**
   * A push (`down`) and a release (`up`), as two runs: an action that hears the release (push to
   * talk) gets both, any other one does its work at the push and HubDeck ignores the release
   * (HubDeck: run.rs, `check`: `up` gives no event to an action that does not hear releases).
   * Runs of one key go out one after the other, so the release never overtakes its push. A
   * release follows only a push HubDeck took or may have taken, with the push's pick.
   */
  #press(m, kind) {
    const key = this.#key(m);
    const context = m.context;
    if (kind === "down") {
      this.#release(context, key); // a push whose release never came
      const pick = pickOf(key.settings);
      if (!pick) {
        this.#od.showAlert(context);
        if (this.#sayNow(context, "nothing")) this.#log(`${keyName(context)}: nothing picked yet; pick what it runs in its settings.`);
        return;
      }
      key.down = { pick, taken: false };
      const down = key.down;
      key.chain = key.chain.then(async () => {
        if (await this.#echoes(m, pick)) return;
        down.taken = await this.#run(context, pick, "down");
      });
    } else return this.#release(context, key);
    return key.chain;
  }

  /** The release of a key's push, if one is out. */
  #release(context, key) {
    const down = key.down;
    key.down = null;
    if (!down) return;
    key.chain = key.chain.then(async () => {
      if (down.taken) await this.#run(context, down.pick, "up");
    });
    return key.chain;
  }

  /** A dial turned: `turn` with the ticks as detents (HubDeck takes -127..127, not 0). */
  #turn(m) {
    const key = this.#key(m);
    const pick = pickOf(key.settings);
    const ticks = Math.max(-127, Math.min(127, Math.trunc(Number(m.payload?.ticks) || 0)));
    if (!pick || !ticks) return;
    const inputs = key.settings.inputs;
    if (Array.isArray(inputs) && !inputs.includes("turn")) {
      this.#debug(`${keyName(m.context)}: turned, but ${describe(pick)} does not turn`);
      return;
    }
    key.chain = key.chain.then(async () => {
      if (!(await this.#echoes(m, pick))) await this.#run(m.context, pick, "turn", ticks);
    });
    return key.chain;
  }

  /**
   * On Deck Link's own deck (lib/deck.mjs; its id changes as actions are put on it), a key may not
   * run HubDeck's Deck Link action: that presses this deck again, and a key set to press itself
   * would go round for ever (a turn has no held state to stop it). Such a press is not run: the key
   * shows the alert, and it is logged once per key and pick. When HubDeck can't tell what a binding
   * runs, the press goes on (HubDeck's Deck Link plugin also ignores a control that presses an
   * OpenDeck key it already holds).
   */
  async #echoes(m, pick) {
    const device = m.device ?? String(m.context).split(".")[0];
    if (!isOwnDeck(device)) return false;
    let action = pick.action;
    if (pick.type === "binding") {
      try {
        action = (await this.#profileNow(pick.profile))?.controls?.[pick.control]?.action;
      } catch {
        return false;
      }
    }
    if (!isDeckLinkAction(action)) return false;
    this.#od.showAlert(m.context);
    const seen = `${m.context} ${JSON.stringify(pick)}`;
    if (!this.#refused.has(seen)) {
      this.#refused.add(seen);
      const line = `${keyName(m.context)}: ${describe(pick)} is HubDeck's Deck Link action, which would press this deck again; not run.`;
      this.#log(line);
      this.#od.logMessage(line);
    }
    return true;
  }

  #profileNow(id) {
    const had = this.#profiles.get(id);
    if (had && Date.now() - had.at < PROFILE_FOR_MS) return had.loading;
    const loading = this.#hd.profile(id);
    this.#profiles.set(id, { at: Date.now(), loading });
    loading.catch(() => this.#profiles.delete(id));
    return loading;
  }

  /**
   * HubDeck takes no run at all: `run` is switched off in its settings, or it is a build without
   * it. Said once, not at every press, and once more when runs go through again.
   */
  #runsStand(kind, message) {
    if (this.#noRuns === kind) return;
    const was = this.#noRuns;
    this.#noRuns = kind;
    const line = kind ? `HubDeck takes no presses: ${message}` : was === "run-off" ? "HubDeck's `run` is switched on: presses go through again." : "HubDeck takes presses again.";
    this.#log(line);
    this.#od.logMessage(line);
  }

  /** Whether `what` went wrong with a press of this key is news for the log: true once per key. */
  #sayNow(context, what) {
    const said = this.#keys.get(context)?.said;
    if (said?.has(what)) return false;
    said?.add(what);
    return true;
  }

  /**
   * One run; true when HubDeck took it, or may have: it runs a request that waited too long all the
   * same, once its turn comes (HubDeck: plugins.rs `serve_http`, one request after the other). A
   * failure shows the alert on the key and is logged once (until a run of the key goes through).
   */
  async #run(context, pick, kind, value) {
    const body = runBody(pick, kind, value);
    // never an action's settings themselves in the log: one of them may name a token
    this.#debug(`run ${pick.type === "binding" ? `${body.control} of profile ${body.profile}` : `action ${body.action} (${paramsForLog(body.params)})`} ${kind}${kind === "turn" ? ` ${value}` : ""}`);
    try {
      await this.#hd.run(body);
      this.#runsStand(null);
      const said = this.#keys.get(context)?.said;
      for (const what of said ?? []) if (what.startsWith("failed ")) said.delete(what);
      return true;
    } catch (e) {
      this.#od.showAlert(context);
      if (e?.kind === "run-off" || e?.kind === "no-run") {
        this.#runsStand(e.kind, e.message);
        // an open settings page of this key says so too, without being asked
        const run = e.kind === "run-off" ? "off" : "none";
        if (this.#lists) this.#lists = { ...this.#lists, run, hasRun: run !== "none" };
        this.#od.sendToPropertyInspector(context, { type: "run", run });
        return false;
      }
      // HubDeck down is logged once by the HubDeck client, not at every press
      if (UNREACHABLE.has(e?.kind)) {
        // an open settings page of this key asks for the lists again, and says so
        this.#lists = null;
        this.#od.sendToPropertyInspector(context, { type: "away" });
      } else if (this.#sayNow(context, `failed ${describe(pick)} ${e?.message ?? e}`)) {
        const line = `${keyName(context)}: ${describe(pick)} (${kind}) failed: ${e?.message ?? e}`;
        this.#log(line);
        this.#od.logMessage(line);
      }
      return e?.kind === "timeout";
    }
  }

  // ---------- the key's picture ----------

  async #catalogNow() {
    if (this.#catalog && Date.now() - this.#catalogAt < CATALOG_FOR_MS) return this.#catalog;
    this.#catalogLoading ??= this.#hd
      .catalog()
      .then((catalog) => {
        this.#catalog = catalog;
        this.#catalogAt = Date.now();
        return catalog;
      })
      .finally(() => (this.#catalogLoading = null));
    return this.#catalogLoading;
  }

  /** HubDeck's picture of a pick: `{screen, svg, png}`. */
  async #preview(pick) {
    if (pick.type === "binding") {
      try {
        return await this.#hd.preview({ profile: pick.profile, control: pick.control });
      } catch (e) {
        // knobs, faders and rollers have no screen: their binding's own look, drawn as a key
        if (e?.kind !== "refused" || e?.status !== 400) throw e;
        const [profile, catalog] = await Promise.all([this.#hd.profile(pick.profile), this.#catalogNow()]);
        const binding = profile?.controls?.[pick.control];
        const def = catalog?.actions?.find((a) => a.id === binding?.action);
        return await this.#hd.preview({ look: lookOf(def, binding) });
      }
    }
    const catalog = await this.#catalogNow();
    const def = catalog?.actions?.find((a) => a.id === pick.action);
    if (!def) throw new Error(`HubDeck has no action ${pick.action}`);
    return await this.#hd.preview({ look: lookOf(def, null) });
  }

  /**
   * Show HubDeck's picture of what the key picked; without one (nothing picked, HubDeck not
   * running, the binding gone) the action's own icon and a title.
   */
  async #picture(context) {
    const key = this.#keys.get(context);
    if (!key) return;
    const seq = ++key.seq;
    const current = () => this.#keys.get(context) === key && key.seq === seq;
    const pick = pickOf(key.settings);
    const label = typeof key.settings.label === "string" ? key.settings.label : "";
    if (!pick) {
      this.#dialLayout(context, key, PLAIN_LAYOUT);
      this.#od.setImage(context, "");
      this.#od.setTitle(context, "");
      return;
    }
    try {
      const picture = keyPicture(await this.#preview(pick), key.controller);
      if (!current()) return;
      this.#dialLayout(context, key, PICTURE_LAYOUT);
      this.#od.setImage(context, picture);
      this.#od.setTitle(context, "");
    } catch (e) {
      if (!current()) return;
      this.#dialLayout(context, key, PLAIN_LAYOUT);
      this.#od.setImage(context, "");
      this.#od.setTitle(context, shortTitle(label || (pick.type === "binding" ? pick.control : pick.action)));
      this.#debug(`no picture for ${keyName(context)} (${describe(pick)}): ${e?.message ?? e}`);
      if (UNREACHABLE.has(e?.kind)) this.#watchForHubDeck();
    }
  }

  #dialLayout(context, key, layout) {
    if (key.controller !== "Encoder" || key.layout === layout) return;
    key.layout = layout;
    this.#od.setFeedbackLayout(context, layout);
  }

  /** Ask now and then whether HubDeck answers; when it does, `onBack` draws every key again. */
  #watchForHubDeck() {
    if (this.#watch || !(this.#watchMs > 0)) return;
    this.#watch = setInterval(() => {
      if (!this.#keys.size) return this.#stopWatching();
      this.#hd.state().catch(() => {});
    }, this.#watchMs);
    this.#watch.unref?.();
  }

  #stopWatching() {
    clearInterval(this.#watch);
    this.#watch = null;
  }

  #allPictures() {
    return Promise.all([...this.#keys.keys()].map((context) => this.#picture(context)));
  }

  // ---------- the settings page ----------

  /** HubDeck's lists for the settings page (one load for many pages asking at once). */
  async #listsNow(fresh) {
    if (this.#listsLoading) return this.#listsLoading;
    if (!fresh && this.#lists && Date.now() - this.#listsAt < LISTS_FOR_MS) return this.#lists;
    this.#listsLoading = (async () => {
      const [catalog, index] = await Promise.all([this.#hd.catalog(), this.#hd.profiles()]);
      this.#catalog = catalog;
      this.#catalogAt = Date.now();
      const wanted = (index?.profiles ?? []).filter((p) => !p.draft);
      const loaded = await Promise.all(wanted.map((p) => this.#hd.profile(p.id).then((profile) => [p.id, profile], () => null)));
      const profiles = new Map(loaded.filter(Boolean));
      const run = await this.#hd.runState();
      if (run === "on") this.#runsStand(null);
      const lists = {
        type: "lists",
        ok: true,
        folder: await this.#hd.folder(),
        // "on", "off" (switched off in HubDeck's settings) or "none" (a HubDeck without `run`)
        run,
        hasRun: run !== "none",
        bindings: bindingGroups(index, profiles, catalog),
        actions: actionGroups(catalog),
        choices: choices(index, profiles, catalog),
      };
      this.#lists = lists;
      this.#listsAt = Date.now();
      return lists;
    })().finally(() => (this.#listsLoading = null));
    return this.#listsLoading;
  }

  /**
   * HubDeck's programs and games for the fields that pick from them; each list that cannot be read
   * is left empty (its field is typed then). Asked after the lists, so that a slow one never holds
   * the page up.
   */
  #pickListsNow(fresh) {
    if (this.#pickListsLoading) return this.#pickListsLoading;
    if (!fresh && this.#pickLists && Date.now() - this.#pickListsAt < PICK_LISTS_FOR_MS) return Promise.resolve();
    const none = () => null;
    this.#pickListsLoading = Promise.all([this.#hd.apps().catch(none), this.#hd.games().catch(none)])
      .then((lists) => {
        this.#pickLists = lists;
        this.#pickListsAt = Date.now();
      })
      .finally(() => (this.#pickListsLoading = null));
    return this.#pickListsLoading;
  }

  /**
   * Spotify's playlists, for a field that a settings page shows, and only then: HubDeck asks
   * Spotify each time and waits up to 6 s for it (HubDeck: api.rs, `/api/spotify/playlists`), and
   * its local API answers nothing else meanwhile, a press neither (plugins.rs, `serve_http`).
   */
  #playlistsNow() {
    if (this.#playlistsLoading) return this.#playlistsLoading;
    if (Date.now() - this.#playlistsAt < PICK_LISTS_FOR_MS) return Promise.resolve();
    this.#playlistsLoading = this.#hd
      .playlists()
      .then((playlists) => {
        this.#playlists = playlists;
        this.#playlistsAt = Date.now();
      }, () => {})
      .finally(() => (this.#playlistsLoading = null));
    return this.#playlistsLoading;
  }

  /** What the settings page's fields pick from, as far as it was asked for. */
  #more() {
    const [apps, games] = this.#pickLists ?? [];
    return { type: "more", ...pickLists(apps, games, this.#playlists) };
  }

  /** A picture chosen in the settings page, given to HubDeck; the page gets its name there, or why not. */
  async #pictureFromPage(m) {
    const payload = m.payload ?? {};
    const answer = { type: "picture", id: payload.id, ok: false };
    try {
      const data = typeof payload.svg === "string" ? payload.svg : typeof payload.base64 === "string" ? payload.base64 : "";
      if (!data) throw new Error("the page sent no picture");
      if (data.length > (MAX_PICTURE_FROM_PAGE * 4) / 3 + 64) throw new Error(`the picture is larger than ${MAX_PICTURE_FROM_PAGE / 1048576} MB; set a larger one in HubDeck's own window`);
      answer.name = await this.#hd.addImage(typeof payload.svg === "string" ? { svg: data } : { base64: data });
      answer.ok = true;
    } catch (e) {
      answer.message = e?.message ?? String(e);
    }
    this.#od.sendToPropertyInspector(m.context, answer);
  }

  async #fromSettingsPage(m) {
    const payload = m.payload ?? {};
    if (payload.type === "run") {
      // the page asks again while `run` is switched off, to notice the switch by itself
      let run = null;
      try {
        run = await this.#hd.runState();
        if (run === "on") this.#runsStand(null);
        if (this.#lists) this.#lists = { ...this.#lists, run, hasRun: run !== "none" };
      } catch {
        /* HubDeck away: the page asks for the lists and says so */
      }
      this.#od.sendToPropertyInspector(m.context, { type: "run", run });
    } else if (payload.type === "picture") {
      await this.#pictureFromPage(m);
    } else if (payload.type === "playlists") {
      await this.#playlistsNow();
      this.#od.sendToPropertyInspector(m.context, this.#more());
    } else if (payload.type === "lists") {
      if (payload.fresh) this.#playlistsAt = 0;
      let answer;
      try {
        answer = await this.#listsNow(Boolean(payload.fresh));
      } catch (e) {
        answer = { type: "lists", ok: false, problem: e?.kind ?? "error", message: e?.message ?? String(e), looked: this.#hd.candidates() };
        if (!e?.kind) this.#log(`lists for the settings page: ${e?.stack ?? e}`);
      }
      this.#od.sendToPropertyInspector(m.context, answer);
      this.#debug(`lists sent to the settings page of ${keyName(m.context)} (${answer.ok ? "ok" : answer.problem})`);
      // Refresh on the page: the key's picture too, for a binding changed in HubDeck since
      if (payload.fresh) await this.#picture(m.context);
      if (answer.ok) {
        await this.#pickListsNow(Boolean(payload.fresh));
        this.#od.sendToPropertyInspector(m.context, this.#more());
      }
    } else if (payload.type === "pageError") {
      this.#log(`settings page error: ${String(payload.message).slice(0, 500)}`);
    } else if (payload.type === "pageShown") {
      this.#debug(`settings page of ${keyName(m.context)} shows ${payload.bindings} bindings and ${payload.actions} actions`);
    }
  }

  #globalSettings(m) {
    const folder = m.payload?.settings?.hubdeckFolder;
    // they come at each start (plugin.mjs asks for them), when the keys are being drawn already
    if (!this.#hd.setFolder(typeof folder === "string" ? folder.trim() : "")) return;
    this.#lists = null;
    this.#catalog = null;
    this.#pickLists = null;
    this.#playlists = null;
    this.#playlistsAt = 0;
    return this.#allPictures();
  }
}
