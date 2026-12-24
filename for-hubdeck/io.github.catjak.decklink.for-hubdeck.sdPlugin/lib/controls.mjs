// HubDeck's controls set to "OpenDeck or StreamController action", for one of the two apps: what
// each one runs in that app, who holds which key down, the pictures the app sends, and what the
// control's settings page is told. There is one of these for OpenDeck and one for StreamController
// (plugin.mjs); lib/apps.mjs gives each the controls whose settings name its app.
//
// An action of the app that a control runs lives on a key or dial of the deck Deck Link's plugin
// adds to that app ("HubDeck (Deck Link)"). The owner never has to open that deck: picking in the
// settings page makes the app's plugin put the action there by itself (lib/deck.mjs of the
// OpenDeck plugin, decklink/deck_side.py of the StreamController plugin) and the control's
// settings then say where it is:
//   `{app, control: "key" | "dial", index, action, name, plugin, title, from}`
// (`app` "streamcontroller", or none for OpenDeck; `index` from 0; `action` the app's id of the
// action, so that a control never runs something else that came to be at that place; `name`,
// `plugin`, `title` and `from` are for people). Below, "OpenDeck" in names stands for either app.
//
// Over the link (lib/link.mjs) the app's plugin sends `hello`, `deck` (its size), `slots` (what is
// on it), `image` (a key's picture), `pressed` (what became of a press) and the answers `lists`,
// `placed`, `inspector` and (StreamController's) `configured`; this side sends `hello`, `key`,
// `dial`, `list`, `place`, `inspect` and (to StreamController's) `configure`.
//
// The settings page (pi/pi.js) talks only to this file: `sendToPlugin {type}` with `state`,
// `lists`, `pick`, `update`, `inspect`, `configure`, `pageShown` and `pageError`; answers and news
// go back with `sendToPropertyInspector`.

import { alertPicture, fitted, screenOf, shortTitle } from "./pictures.mjs";
import { APPS, DECK_NAME, appOf, placeName, standingOf } from "./words.mjs";

/** How long a control shows the sign of a press that went nowhere. */
const ALERT_MS = 700;
/** How long OpenDeck's plugin gets for an answer (putting an action on its deck takes OpenDeck a moment). */
const ANSWER_MS = 15_000;
/** How often OpenDeck's side is looked at while not linked: with a settings page open, and without. */
const LOOK_OPEN_MS = 4000;
const LOOK_MS = 30_000;
/** how long OpenDeck may take to start its plugin, and the plugin to link, before that is called a problem */
const SETTLE_MS = 12_000;

/** The deck until OpenDeck's plugin says otherwise. */
const DECK = { id: "", keys: 24, dials: 4, columns: 8, name: DECK_NAME };

/** What a control's settings run: `{control: "key" | "dial", index}` (index from 0), or null. */
export function targetOf(settings) {
  const control = settings?.control === "dial" ? "dial" : settings?.control === "key" ? "key" : null;
  const index = Number(settings?.index);
  if (!control || settings?.index == null || !Number.isInteger(index) || index < 0) return null;
  return { control, index };
}

const slotKey = (target) => `${target.control}:${target.index}`;

/** A control's place on HubDeck's deck, without the profile that may stand before it (`#renamed`). */
const placeOf = (context) => context.replace(/^run\.[^/]*\//, "");

export class Controls {
  #host;
  #link;
  #app;
  #log;
  #debug;
  #look;
  #version;
  #node;
  #deck = { ...DECK };
  /** context -> { action, controller, settings, target, shown, last, saidFirst } */
  #controls = new Map();
  /** context -> the label the user gave the control in HubDeck ("": none). HubDeck tells it when it changes only, so it is kept when the control goes. */
  #labels = new Map();
  /** contexts whose settings page is open */
  #pages = new Set();
  /** "key:3" -> what OpenDeck's plugin says is there */
  #slots = new Map();
  #slotsKnown = false;
  /** "key:3" -> the picture OpenDeck sent (null: none) */
  #pictures = new Map();
  /** "key:3" -> the contexts holding it down; it goes down with the first and up with the last */
  #holders = new Map();
  /** context -> the "key:3" it holds down */
  #holding = new Map();
  /** context -> timer of its sign for a press that went nowhere */
  #alerts = new Map();
  /** what was logged once and is not logged again until it is over */
  #said = new Set();
  /** what OpenDeck's plugin said when it linked */
  #hello = null;
  #since = 0;
  /** what was last seen of OpenDeck's side while not linked */
  #side = null;
  #statusSaid = "";
  /** what was last seen running on OpenDeck's side, and since when */
  #running = { what: "", at: 0 };
  #settleMs;
  #lookTimer = null;
  #looking = null;
  /** id -> { resolve, timer } of what OpenDeck's plugin was asked */
  #asked = new Map();
  #nextId = 1;
  #lists = null;
  #listsAt = 0;

  /**
   * `host`: the connection to HubDeck (lib/host.mjs, or its part for one app from lib/apps.mjs);
   * `link`: the LinkServer the app's plugin connects to; `app`: which app (`APPS` of
   * lib/words.mjs); `look()`: what lib/opendeck-side.mjs or lib/streamcontroller-side.mjs sees;
   * `log(line)`; `debug(line)`: more, while debugging is on.
   */
  constructor({ host, link, look, version, app = APPS.opendeck, node = process.version, settleMs = SETTLE_MS, log, debug = () => {} }) {
    this.#settleMs = settleMs;
    this.#host = host;
    this.#link = link;
    this.#app = app;
    this.#look = look;
    this.#version = version;
    this.#node = node;
    this.#log = log;
    this.#debug = debug;
    link.on("up", () => this.#linked());
    link.on("down", () => this.#unlinked());
    link.on("message", (m) => {
      try {
        this.#fromOpenDeck(m);
      } catch (e) {
        this.#log(`from ${this.#app.name}: ${e?.stack ?? e}`);
      }
    });
    const on = (event, handler) =>
      host.on(event, (m) => {
        try {
          handler.call(this, typeof m?.context === "string" ? m.context : "", m);
        } catch (e) {
          this.#log(`${event}: ${e?.stack ?? e}`);
        }
      });
    on("willAppear", (context, m) => {
      this.#known(context, m);
      this.#draw(context);
      this.#tell(context);
    });
    on("willDisappear", (context) => {
      // a control that left the screen can't be let go of by hand any more
      this.#release(context, null);
      clearTimeout(this.#alerts.get(context));
      this.#alerts.delete(context);
      this.#controls.delete(context);
    });
    on("didReceiveSettings", (context, m) => {
      this.#known(context, m);
      this.#draw(context);
      this.#tell(context);
    });
    on("titleParametersDidChange", (context, m) => {
      this.#labels.set(context, String(m.payload?.title ?? "").trim());
      this.#draw(context);
    });
    on("keyDown", this.#down);
    on("dialDown", this.#down);
    on("keyUp", this.#release);
    on("dialUp", this.#release);
    on("dialRotate", this.#turn);
    on("propertyInspectorDidAppear", (context) => {
      this.#pages.add(context);
      this.#lookSoon(0);
    });
    on("propertyInspectorDidDisappear", (context) => this.#pages.delete(context));
    on("sendToPlugin", this.#fromPage);
  }

  /** Start looking at the app's side (until the link is up). */
  start() {
    this.#lookSoon(0);
  }

  // ---------- the controls ----------

  /** The control of a message from HubDeck, with the settings the message carries. */
  #known(context, m) {
    const settings = m?.payload?.settings && typeof m.payload.settings === "object" ? m.payload.settings : null;
    let c = this.#controls.get(context);
    if (!c) {
      c = { action: m?.action ?? "", controller: m?.payload?.controller === "Encoder" ? "Encoder" : "Keypad", settings: settings ?? {}, target: null, shown: null, last: null, saidFirst: false };
      this.#controls.set(context, c);
    } else if (settings && JSON.stringify(settings) !== JSON.stringify(c.settings)) {
      c.settings = settings;
      c.saidFirst = false;
      this.#said.delete(`pick ${context}`);
    }
    c.target = targetOf(c.settings);
    return c;
  }

  #standing(c) {
    return standingOf({ target: c.target, settings: c.settings, linked: this.#link.connected, slotsKnown: this.#slotsKnown, slot: c.target ? this.#slots.get(slotKey(c.target)) : null, app: this.#app.name });
  }

  #once(key, line) {
    if (this.#said.has(key)) return;
    this.#said.add(key);
    this.#log(line);
  }

  // ---------- presses ----------

  #down(context, m) {
    const c = this.#known(context, m);
    if (this.#holding.has(context)) {
      // a press of a control that already holds its key (HubDeck's control runs through the app back to itself)
      this.#debug(`${context}: down again while it holds ${this.#holding.get(context)}; ignored`);
      return;
    }
    if (!this.#reachable(context, c)) return;
    const name = slotKey(c.target);
    let holders = this.#holders.get(name);
    if (!holders) this.#holders.set(name, (holders = new Set()));
    holders.add(context);
    this.#holding.set(context, name);
    const slot = this.#slots.get(name);
    const place = placeName(c.target.control, c.target.index);
    if (holders.size > 1) {
      c.last = { at: Date.now(), ok: true, text: `"${slot.name}" (${place} of ${this.#app.name}'s deck) is held down by another control already; it stays down until both let go.` };
      this.#debug(`${context}: ${name} is held already; not pressed again`);
    } else {
      // `waits`: the app's plugin has not said yet what became of it
      c.last = { at: Date.now(), ok: true, waits: true, text: `sent to ${this.#app.name} ("${slot.name}", ${place} of its deck).` };
      this.#debug(`${context}: ${name} down`);
      this.#link.send(c.target.control === "key" ? { type: "key", index: c.target.index, down: true } : { type: "dial", index: c.target.index, event: "down" });
    }
    this.#tell(context);
  }

  /** The control let go (`m`: HubDeck's message) or left the screen: its key goes up if nothing else holds it. */
  #release(context, m) {
    if (m && !this.#holding.has(context)) context = this.#renamed(context, m);
    const name = this.#holding.get(context);
    if (!name) return;
    this.#holding.delete(context);
    const holders = this.#holders.get(name);
    holders?.delete(context);
    if (holders?.size) return;
    this.#holders.delete(name);
    const [control, index] = name.split(":");
    this.#debug(`${context}: ${name} up`);
    this.#link.send(control === "key" ? { type: "key", index: Number(index), down: false } : { type: "dial", index: Number(index), event: "up" });
  }

  /**
   * Who holds the key a release is for, when the control that let go holds none. A control another
   * deck runs is `run.<profile>/keys.3` while its profile is off HubDeck's deck and `keys.3` while
   * it is on it (HubDeck: run.rs `check`), so when HubDeck changes profiles during the press, the
   * push and the release name it differently. They are the same press when the place is the same
   * and the release's settings run the key that is held.
   */
  #renamed(context, m) {
    const target = targetOf(m.payload?.settings);
    const place = placeOf(context);
    if (target) for (const [holder, name] of this.#holding) if (placeOf(holder) === place && (holder === place || context === place) && name === slotKey(target)) return holder;
    return context;
  }

  #turn(context, m) {
    const c = this.#known(context, m);
    const ticks = Math.trunc(Number(m.payload?.ticks) || 0);
    if (!ticks) return;
    if (c.target?.control === "key") {
      if (this.#standing(c).code === "ok") this.#once(`turn ${context}`, `${context}: turned, but "${this.#slots.get(slotKey(c.target)).name}" is on a key of ${this.#app.name}'s deck, which can only be pressed. Turning does nothing.`);
      return;
    }
    if (!this.#reachable(context, c)) return;
    if (!c.saidFirst) {
      c.saidFirst = true;
      this.#log(`${context}: first turn sent to ${this.#app.name} ("${this.#slots.get(slotKey(c.target)).name}", ${placeName("dial", c.target.index)} of its deck).`);
    }
    this.#link.send({ type: "dial", index: c.target.index, event: "turn", ticks });
  }

  /** Whether a press of this control can go to the app; if not, it shows on the control and is logged once. */
  #reachable(context, c) {
    const standing = this.#standing(c);
    if (standing.code === "ok") return true;
    this.#failed(context, c, standing.code === "waiting" ? `${this.#app.name}'s list of its deck is not here yet.` : standing.text, this.#app.titles[standing.code]);
    if (standing.code === "away") this.#once("away", `${context}: not run: ${this.#app.name}'s Deck Link plugin is not linked. Presses go nowhere until it is; the settings page of the control says what is missing.`);
    else this.#once(`pick ${context}`, `${context}: not run: ${standing.text}`);
    return false;
  }

  /** A press that went nowhere: a sign on the control for a moment (`words` on HubDeck's dial for one without a screen), and a line for the settings page. */
  #failed(context, c, text, words = "Not run") {
    c.last = { at: Date.now(), ok: false, text: `not run: ${text}` };
    this.#tell(context);
    const screen = screenOf(context);
    if (!screen) {
      // a control another deck runs (`run.…`) is on no control of HubDeck's: HubDeck drops what is set for it
      if (!context.startsWith("run.")) this.#host.setFeedback(context, words.replace("\n", " "));
      return;
    }
    clearTimeout(this.#alerts.get(context));
    this.#host.setImage(context, alertPicture(screen));
    this.#host.setTitle(context, "");
    c.shown = null;
    const timer = setTimeout(() => {
      this.#alerts.delete(context);
      this.#draw(context);
    }, ALERT_MS);
    timer.unref?.();
    this.#alerts.set(context, timer);
  }

  // ---------- the link and what the app's plugin says ----------

  #linked() {
    this.#said.delete("away");
    this.#pictures.clear();
    this.#slots.clear();
    this.#slotsKnown = false;
    this.#hello = null;
    this.#since = Date.now();
    this.#lists = null;
    clearTimeout(this.#lookTimer);
    this.#link.send({ type: "hello", version: this.#version });
    this.#log(`${this.#app.name}'s Deck Link plugin linked.`);
    this.#statusSaid = "linked";
    this.#drawAll();
    this.#tellAll();
  }

  #unlinked() {
    // the app's plugin lets go of what it holds itself when the link ends
    this.#holders.clear();
    this.#holding.clear();
    this.#pictures.clear();
    this.#slots.clear();
    this.#slotsKnown = false;
    this.#hello = null;
    this.#lists = null;
    for (const [id, asked] of this.#asked) {
      clearTimeout(asked.timer);
      asked.resolve({ ok: false, problem: "away", message: `${this.#app.name}'s Deck Link plugin went away.` });
      this.#asked.delete(id);
    }
    this.#log(`${this.#app.name}'s Deck Link plugin went away; HubDeck's ${this.#app.name} actions wait for it.`);
    this.#drawAll();
    for (const context of this.#pages) this.#host.sendToPropertyInspector(context, { type: "pictures", images: {} });
    this.#tellAll();
    this.#lookSoon(1000);
  }

  #fromOpenDeck(m) {
    if (m.type === "image") {
      const control = m.control === "dial" ? "dial" : "key";
      const index = Number(m.index);
      if (!Number.isInteger(index) || index < 0) return;
      const name = `${control}:${index}`;
      const image = typeof m.image === "string" ? m.image : null;
      this.#pictures.set(name, image);
      for (const [context, c] of this.#controls) if (c.target && slotKey(c.target) === name) this.#draw(context);
      for (const context of this.#pages) this.#host.sendToPropertyInspector(context, { type: "picture", name, image });
    } else if (m.type === "deck") {
      const keys = Number(m.keys);
      const dials = Number(m.dials);
      if (Number.isInteger(keys) && keys >= 0) this.#deck.keys = keys;
      if (Number.isInteger(dials) && dials >= 0) this.#deck.dials = dials;
      if (Number.isInteger(Number(m.columns)) && Number(m.columns) > 0) this.#deck.columns = Number(m.columns);
      if (typeof m.name === "string" && m.name) this.#deck.name = m.name;
      this.#deck.id = typeof m.id === "string" ? m.id : "";
      this.#debug(`${this.#app.name}'s deck: ${this.#deck.keys} keys, ${this.#deck.dials} dials`);
    } else if (m.type === "slots") {
      this.#slots.clear();
      for (const slot of Array.isArray(m.slots) ? m.slots : []) {
        const target = targetOf(slot);
        if (target && typeof slot.action === "string") this.#slots.set(slotKey(target), { ...slot, name: String(slot.name ?? slot.action) });
      }
      this.#slotsKnown = true;
      this.#debug(`${this.#app.name}'s deck has ${this.#slots.size} actions`);
      for (const [context, c] of this.#controls) if (this.#standing(c).code === "ok") this.#said.delete(`pick ${context}`);
      this.#drawAll();
      this.#tellAll();
    } else if (m.type === "hello") {
      // the app's version: `opendeck` from OpenDeck's plugin, `app` from StreamController's
      const app = String(m.opendeck ?? m.app ?? "");
      this.#hello = { version: String(m.version ?? ""), opendeck: app, app, place: m.place !== false, why: String(m.why ?? "") };
      this.#debug(`${this.#app.name}'s Deck Link plugin is ${this.#hello.version}, ${this.#app.name} ${app || "of an unknown version"}`);
      if (!this.#hello.place) this.#log(`${this.#app.name}'s plugin puts nothing on its deck by itself: ${this.#hello.why}. Actions dragged onto the deck "${this.#deck.name}" in ${this.#app.name}'s window can still be picked.`);
      this.#tellAll();
    } else if (m.type === "pressed") {
      this.#pressed(m);
    } else if (m.type === "lists" || m.type === "placed" || m.type === "inspector" || m.type === "configured") {
      const asked = this.#asked.get(m.id);
      if (!asked) return this.#debug(`from ${this.#app.name}: an answer nobody waits for (${m.type} ${m.id})`);
      this.#asked.delete(m.id);
      clearTimeout(asked.timer);
      asked.resolve(m);
    } else {
      this.#debug(`from ${this.#app.name}: unknown message ${m.type}`);
    }
  }

  /** What became of a press in the app's plugin: `{control, index, ok, why}`; `why`, if given, is a sentence for the user. */
  #pressed(m) {
    const name = `${m.control === "dial" ? "dial" : "key"}:${Number(m.index)}`;
    for (const [context, c] of this.#controls) {
      if (!c.target || slotKey(c.target) !== name || !c.last?.waits) continue;
      const place = placeName(c.target.control, c.target.index);
      if (m.ok) {
        c.last = { at: Date.now(), ok: true, text: `${this.#app.name}'s plugin passed it on to "${m.name ?? c.settings.name ?? "the action"}" (${place} of its deck).` };
        if (!c.saidFirst) {
          c.saidFirst = true;
          this.#log(`${context}: first press went through to ${this.#app.name} ("${m.name ?? c.settings.name ?? "?"}", ${place} of its deck).`);
        }
        this.#tell(context);
      } else {
        const why = typeof m.why === "string" ? m.why.trim() : "";
        this.#once(`pick ${context}`, why ? `${context}: not run: ${why}` : `${context}: pressed, but ${this.#app.name} has no action on ${place} of its deck any more: pick it again in the control's settings.`);
        this.#failed(context, c, why || `${this.#app.name} has no action on ${place} of its deck any more.`, why ? undefined : this.#app.titles.empty);
      }
    }
  }

  /** Ask the app's plugin; resolves with its answer, or with `{ok: false, problem, message}`. */
  #ask(message) {
    if (!this.#link.connected) return Promise.resolve({ ok: false, problem: "away", message: `${this.#app.name}'s Deck Link plugin is not linked.` });
    const id = this.#nextId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.#asked.delete(id);
        resolve({ ok: false, problem: "timeout", message: `${this.#app.name}'s Deck Link plugin did not answer in time.` });
      }, ANSWER_MS);
      timer.unref?.();
      this.#asked.set(id, { resolve, timer });
      this.#link.send({ ...message, id });
    });
  }

  // ---------- the app's side while not linked ----------

  #lookSoon(ms) {
    clearTimeout(this.#lookTimer);
    if (this.#link.connected) return;
    this.#lookTimer = setTimeout(() => this.#lookNow(), ms);
    this.#lookTimer.unref?.();
  }

  #lookNow() {
    this.#looking ??= Promise.resolve()
      .then(() => this.#look())
      .then((side) => {
        if (side) {
          if (side.running !== this.#running.what) this.#running = { what: side.running, at: Date.now() };
          side.fresh = Date.now() - this.#running.at < this.#settleMs;
        }
        this.#side = side;
      })
      .catch((e) => this.#debug(`looking at ${this.#app.name}'s side: ${e?.message ?? e}`))
      .then(() => {
        this.#looking = null;
        if (this.#link.connected) return;
        const status = this.#status();
        const said = `${status.code} ${status.text}`;
        if (said !== this.#statusSaid) {
          this.#statusSaid = said;
          if (status.code !== "looking") this.#log([status.text, ...status.more].join(" "));
          this.#tellAll();
        }
        const next = this.#pages.size ? LOOK_OPEN_MS : LOOK_MS;
        this.#lookSoon(status.code === "looking" ? Math.min(next, Math.max(200, this.#settleMs / 4)) : next);
      });
    return this.#looking;
  }

  #status() {
    return this.#app.statusOf({ version: this.#version, linked: this.#link.connected, hello: this.#hello, side: this.#side });
  }

  /** Where the link to this app stands, for the settings pages of all controls (lib/apps.mjs). */
  summary() {
    const status = this.#status();
    return { id: this.#app.id, name: this.#app.name, linked: this.#link.connected, code: status.code, level: status.level, text: status.text, installed: this.#link.connected || this.#side?.half === "ok" };
  }

  // ---------- what the controls show ----------

  #drawAll() {
    for (const context of this.#controls.keys()) this.#draw(context);
  }

  /** Show on a control what the app shows for its action, or the plugin's own picture and a few words. */
  #draw(context) {
    const c = this.#controls.get(context);
    const screen = screenOf(context);
    if (!c || !screen || this.#alerts.has(context)) return;
    const standing = this.#standing(c);
    let image = "";
    let title = this.#app.titles[standing.code] ?? shortTitle(c.settings.name || this.#app.name);
    if (standing.code === "ok") {
      const picture = this.#pictures.get(slotKey(c.target));
      const fit = picture ? fitted(picture, c.target.control, screen) : null;
      if (fit) {
        image = fit;
        // none, so that the label the user gave the control in HubDeck stays. Without one, HubDeck
        // writes the profile's name on a dial (HubDeck: engine/mod.rs, "look.label.is_none()").
        title = screen === "dial" && !this.#labels.get(context) ? "" : null;
      } else title = shortTitle(this.#slots.get(slotKey(c.target)).name);
    }
    const was = c.shown;
    if (!was || was.image !== image) this.#host.setImage(context, image);
    if (!was || was.title !== title) this.#host.setTitle(context, title);
    c.shown = { image, title };
  }

  // ---------- the settings page ----------

  #tellAll() {
    for (const context of this.#pages) this.#tell(context);
  }

  /** The state of everything, for the settings page of one control. */
  #tell(context) {
    if (!this.#pages.has(context)) return;
    this.#host.sendToPropertyInspector(context, this.stateFor(context));
  }

  stateFor(context) {
    const c = this.#controls.get(context);
    const linked = this.#link.connected;
    const standing = c ? this.#standing(c) : null;
    const facts = { version: this.#version, node: this.#node, linked, since: this.#since, hello: this.#hello, side: this.#side, standing, last: c?.last ?? null };
    return {
      type: "state",
      app: this.#app.id,
      version: this.#version,
      linked,
      status: this.#status(),
      chain: this.#app.chainOf(facts),
      place: linked && this.#hello?.place !== false,
      deck: { ...this.#deck },
      slots: [...this.#slots.values()],
      slotsKnown: this.#slotsKnown,
      control: c ? { context, controller: c.controller, settings: c.settings, target: c.target, standing, slot: c.target ? (this.#slots.get(slotKey(c.target)) ?? null) : null, last: c.last } : null,
    };
  }

  #fromPage(context, m) {
    const p = m.payload && typeof m.payload === "object" ? m.payload : {};
    // a page that is open when the plugin starts again is not announced a second time
    this.#pages.add(context);
    const answer = (payload) => this.#host.sendToPropertyInspector(context, payload);
    const picked = (work) =>
      work.then(answer, (e) => {
        this.#log(`pick: ${e?.stack ?? e}`);
        answer({ type: "picked", ok: false, problem: "error", message: String(e?.message ?? e) });
      });
    switch (p.type) {
      case "state":
        // a control is this app's once its settings say so (lib/apps.mjs); until then the page only hears how the link stands.
        // What HubDeck said of the control (`owner`) counts before the page's settings, which may be another control's.
        if (!this.#controls.has(context) && (p.owner ?? appOf(p.settings)) === this.#app.id) this.#known(context, { action: m.action, payload: { settings: p.settings, controller: p.controller } });
        if (this.#link.connected || !p.fresh) {
          answer(this.stateFor(context));
          answer({ type: "pictures", images: Object.fromEntries([...this.#pictures].filter(([, image]) => image)) });
          if (!this.#link.connected) this.#lookSoon(0);
        } else {
          clearTimeout(this.#lookTimer);
          this.#lookNow().then(() => answer(this.stateFor(context)));
        }
        break;
      case "lists":
        this.#listsFor(Boolean(p.fresh)).then((lists) => answer({ ...lists, type: "lists" }));
        break;
      case "pick":
        picked(this.#pick(context, p));
        break;
      case "update": {
        const c = this.#controls.get(context);
        const slot = c?.target ? this.#slots.get(slotKey(c.target)) : null;
        if (!slot?.from) return answer({ type: "picked", ok: false, problem: "gone", message: "This action is not a copy of another key." });
        picked(this.#pick(context, { kind: "set", source: { device: slot.from.device, profile: slot.from.profile, controller: slot.from.controller, position: slot.from.position, action: slot.action }, again: c.target }));
        break;
      }
      case "inspect": {
        // `n`: which of the page's questions this answers, for one that asked again meanwhile
        const c = this.#controls.get(context);
        if (!c?.target) return answer({ type: "inspector", ok: false, problem: "nothing", message: "Nothing picked yet.", n: p.n });
        this.#ask({ type: "inspect", control: c.target.control, index: c.target.index }).then((a) => answer({ ...a, type: "inspector", id: undefined, n: p.n, control: c.target.control, index: c.target.index }));
        break;
      }
      case "configure": {
        // settings of an action on StreamController's deck, changed in the page (OpenDeck's are its own page's)
        const c = this.#controls.get(context);
        if (!c?.target) return answer({ type: "inspector", ok: false, problem: "nothing", message: "Nothing picked yet." });
        const values = p.values && typeof p.values === "object" && !Array.isArray(p.values) ? p.values : {};
        this.#ask({ type: "configure", control: c.target.control, index: c.target.index, number: Number(p.number) || 0, values }).then((a) => answer({ ...a, type: "inspector", id: undefined, control: c.target.control, index: c.target.index, saved: a.ok }));
        break;
      }
      case "pageShown":
        this.#debug(`settings page of ${context} shown: ${p.set ?? "?"} set in ${this.#app.name}, ${p.any ?? "?"} actions of its plugins listed, ${p.width ?? "?"} px wide`);
        break;
      case "pageError":
        this.#log(`settings page: ${String(p.message ?? "").slice(0, 500)}`);
        break;
      default:
        this.#debug(`from the settings page: ${p.type}`);
    }
  }

  /** The app's lists (what is set on its decks, and its plugins' actions), kept for a few seconds. */
  async #listsFor(fresh) {
    if (!fresh && this.#lists && Date.now() - this.#listsAt < 10_000) return this.#lists;
    const lists = await this.#ask({ type: "list" });
    if (lists.ok) {
      this.#lists = lists;
      this.#listsAt = Date.now();
    }
    return lists;
  }

  /**
   * The page picked something for a control: `{kind: "set", source}` (a key of another deck),
   * `{kind: "any", plugin, action}` (an action of a plugin) or `{kind: "deck", control, index}`
   * (what is on Deck Link's deck already). The first two make the app's plugin put it on the deck.
   */
  async #pick(context, p) {
    // a control first met here (it was the other app's until now): its place as HubDeck said it (lib/apps.mjs)
    const c = this.#controls.get(context) ?? this.#known(context, { payload: { controller: p.controller } });
    let slot;
    // what the app's plugin has to say about a pick that went well
    let note;
    if (p.kind === "deck") {
      const target = targetOf(p);
      slot = target ? this.#slots.get(slotKey(target)) : null;
      if (!slot) return { type: "picked", ok: false, problem: "gone", message: `${this.#app.name} has no action there any more.` };
    } else {
      const ask = p.kind === "set" ? { type: "place", kind: "set", source: p.source, again: p.again } : { type: "place", kind: "any", plugin: p.plugin, action: p.action, prefer: c.controller === "Encoder" ? "dial" : "key" };
      const placed = await this.#ask(ask);
      if (!placed.ok) return { type: "picked", ok: false, problem: placed.problem ?? "error", message: placed.message ?? `${this.#app.name}'s plugin could not put it on its deck.` };
      if (typeof placed.note === "string" && placed.note) note = placed.note;
      slot = placed.slot ?? this.#slots.get(`${placed.control}:${placed.index}`);
      if (!slot) return { type: "picked", ok: false, problem: "dropped", message: `${this.#app.name} did not keep the action on Deck Link's deck.` };
      // the deck's list as it is now, before the control is drawn with its new settings
      if (!this.#slots.has(`${slot.control}:${slot.index}`)) this.#slots.set(`${slot.control}:${slot.index}`, slot);
    }
    // OpenDeck's controls say no `app`, as they did before StreamController came
    const settings = { ...(this.#app.id === "opendeck" ? {} : { app: this.#app.id }), control: slot.control, index: slot.index, action: slot.action, name: slot.name, plugin: slot.plugin ?? "", title: slot.title ?? "", from: slot.from ?? null };
    c.settings = settings;
    c.target = targetOf(settings);
    c.saidFirst = false;
    c.last = null;
    this.#said.delete(`pick ${context}`);
    this.#host.setSettings(context, settings);
    this.#draw(context);
    this.#tell(context);
    this.#log(`${context}: set to "${slot.name}"${slot.plugin ? ` (${slot.plugin})` : ""}, ${placeName(slot.control, slot.index)} of the deck "${this.#deck.name}" in ${this.#app.name}.`);
    return { type: "picked", ok: true, control: slot.control, index: slot.index, ...(note ? { note } : {}) };
  }
}
