// HubDeck's controls set to "OpenDeck key" or "OpenDeck dial": what each one presses on the deck
// Deck Link's OpenDeck plugin adds to OpenDeck, who holds which key down, and the pictures OpenDeck
// sends for that deck's keys and dials.
//
// HubDeck's side (in HubDeck's source: docs/PLUGINS.md, app/src-tauri/src/engine/plugins.rs and
// the `on_plugin` of engine/mod.rs): `willAppear` and `willDisappear` tell which controls set to
// this plugin's actions are on screen (`willAppear` comes again when a control's settings change);
// `keyDown`, `keyUp` and `dialRotate` come with the control's settings, also for a control run by
// HubDeck's `run` from elsewhere (context `run.…`, never on screen). `setImage` takes a data URI
// (png, jpeg, gif, webp or svg+xml, under 4,000,000 characters; anything else clears the picture)
// and null gives back the control's own icon; `setTitle` "" shows no label, null the profile's;
// `setState` true shows the control's "on" look. HubDeck has no short alert sign for a control.

/** HubDeck refuses longer pictures (engine/images.rs `safe_data_uri`). */
const MAX_IMAGE = 3_900_000;
/** How long a press that went nowhere shows the control's "on" look. */
const FLASH_MS = 600;

/** The deck until OpenDeck's plugin says otherwise: 3 rows of 8 keys and 4 dials (lib/deck.mjs there). */
const DECK = { keys: 24, dials: 4 };

/** What a control's settings press: `{ control: "key" | "dial", index }` (index from 0), or null. */
export function targetOf(action, settings) {
  const control = action === "dial" ? "dial" : action === "key" ? "key" : null;
  if (!control) return null;
  const n = Number(settings?.[control]);
  if (!Number.isInteger(n) || n < 1) return null;
  return { control, index: n - 1 };
}

/**
 * The screen a context draws on: "key" (a 72 px key, `keys.4` or `<page>/keys.4`), "dial" (the round
 * 240 px dial screen, `dial` or `dial.1`), or null: knobs, rollers and faders have no screen, a
 * `:hold` or `:double` gesture is drawn as its key, and a `run.…` context is on no control.
 */
export function screenOf(context) {
  const id = String(context);
  if (id.includes(":") || id.startsWith("run.")) return null;
  const base = id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id;
  if (/^keys\.\d+$/.test(base)) return "key";
  if (/^dial(\.\d+)?$/.test(id)) return "dial";
  return null;
}

const SAFE = /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,/;

/**
 * OpenDeck's picture for a HubDeck screen. HubDeck fills a key or the round dial with a picture and
 * cuts what sticks out (render.rs: `xMidYMid slice`), so what is not the same shape is put on black
 * whole: a dial's 200 x 100 strip on a square key; a key, or a dial's strip, inside the round dial.
 */
export function fitted(image, from, screen) {
  if (typeof image !== "string" || !image.startsWith("data:image/")) return null;
  let out = image;
  if (from === "key" && screen === "dial") out = framed(image, 240, 35, 35, 170, 170);
  else if (from === "dial" && screen === "key") out = framed(image, 144, 0, 36, 144, 72);
  else if (from === "dial" && screen === "dial") out = framed(image, 240, 13, 66, 214, 107);
  else if (!SAFE.test(image)) out = framed(image, 144, 0, 0, 144, 144);
  return out.length <= MAX_IMAGE ? out : null;
}

function framed(image, size, x, y, w, h) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<rect width="${size}" height="${size}" fill="#000"/>` +
    `<image x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet" xlink:href="${image.replace(/"/g, "%22")}"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

const nameOf = (target) => `${target.control === "dial" ? "Dial" : "Key"} ${target.index + 1}`;
const slot = (target) => `${target.control}:${target.index}`;

export class OpenDeckKeys {
  #send;
  #link;
  #log;
  #debug;
  #deck = { ...DECK };
  /** context -> { action, target, shown: { image, title } as last sent } for the controls on screen */
  #controls = new Map();
  /** "key:3" -> the picture OpenDeck sent (null: nothing on that key); none yet: not known */
  #pictures = new Map();
  /** "key:3" -> the contexts holding it down; it goes down with the first and up with the last */
  #holders = new Map();
  /** context -> the "key:3" it holds down */
  #holding = new Map();
  /** context -> timer of its "on" look after a press that went nowhere */
  #flashes = new Map();
  /** a press went nowhere since the link ended (logged once until it is back) */
  #saidAway = false;
  /** contexts whose missing pick was logged */
  #saidPick = new Set();

  /**
   * `send(message)`: to HubDeck; `link`: the LinkServer (lib/link.mjs) OpenDeck's plugin connects
   * to; `log(line)`: the plugin's log; `debug(line)`: more, while debugging is on.
   */
  constructor({ send, link, log, debug = () => {} }) {
    this.#send = send;
    this.#link = link;
    this.#log = log;
    this.#debug = debug;
    link.on("up", () => this.#linked());
    link.on("down", () => this.#unlinked());
    link.on("message", (m) => {
      try {
        this.#fromOpenDeck(m);
      } catch (e) {
        this.#log(`from OpenDeck: ${e?.stack ?? e}`);
      }
    });
  }

  /** A message from HubDeck. */
  heard(m) {
    const context = typeof m?.context === "string" ? m.context : "";
    switch (m?.event) {
      case "willAppear":
        this.#controls.set(context, { action: m.action, target: targetOf(m.action, m.settings), shown: null });
        this.#draw(context);
        break;
      case "willDisappear":
        // a control that left the screen can't be let go of by hand any more
        this.#release(context);
        this.#controls.delete(context);
        this.#saidPick.delete(context);
        break;
      case "keyDown":
        this.#down(context, m);
        break;
      case "keyUp":
        this.#release(context);
        break;
      case "dialRotate":
        this.#turn(context, m);
        break;
      case "error":
        this.#log(`HubDeck: ${m.message}`);
        break;
      default:
        this.#debug(`from HubDeck: ${m?.event}`);
    }
  }

  // ---------- presses ----------

  #down(context, m) {
    if (this.#holding.has(context)) {
      // a press of a control that already holds its key (HubDeck's control runs through OpenDeck back to itself)
      this.#debug(`${context}: down again while it holds ${this.#holding.get(context)}; ignored`);
      return;
    }
    const target = targetOf(m.action, m.settings);
    if (!this.#reachable(context, target, m.action)) return;
    const name = slot(target);
    let holders = this.#holders.get(name);
    if (!holders) this.#holders.set(name, (holders = new Set()));
    holders.add(context);
    this.#holding.set(context, name);
    if (holders.size > 1) {
      this.#debug(`${context}: ${nameOf(target)} is held already; not pressed again`);
      return;
    }
    this.#debug(`${context}: ${nameOf(target)} down`);
    this.#link.send(target.control === "key" ? { type: "key", index: target.index, down: true } : { type: "dial", index: target.index, event: "down" });
  }

  /** The control let go (or left the screen): its key goes up if nothing else holds it. */
  #release(context) {
    const name = this.#holding.get(context);
    if (!name) return;
    this.#holding.delete(context);
    const holders = this.#holders.get(name);
    holders?.delete(context);
    if (holders?.size) return;
    this.#holders.delete(name);
    const [control, index] = name.split(":");
    this.#debug(`${context}: ${control} ${Number(index) + 1} up`);
    this.#link.send(control === "key" ? { type: "key", index: Number(index), down: false } : { type: "dial", index: Number(index), event: "up" });
  }

  #turn(context, m) {
    const target = targetOf(m.action, m.settings);
    const ticks = Math.trunc(Number(m.ticks) || 0);
    if (!ticks) return;
    if (target?.control === "key") return this.#debug(`${context}: turned, but it presses a key`);
    if (!this.#reachable(context, target, m.action)) return;
    this.#link.send({ type: "dial", index: target.index, event: "turn", ticks });
  }

  /** Whether a press of this control can go to OpenDeck; if not, it shows and is logged once. */
  #reachable(context, target, action) {
    const max = target?.control === "dial" ? this.#deck.dials : this.#deck.keys;
    if (!target || target.index >= max) {
      this.#flash(context);
      if (!this.#saidPick.has(context)) {
        this.#saidPick.add(context);
        this.#log(
          target
            ? `${context}: OpenDeck's deck has no ${nameOf(target).toLowerCase()} (it has ${max}); pick another in the control's settings.`
            : `${context}: no OpenDeck ${action === "dial" ? "dial" : "key"} picked; pick one in the control's settings.`,
        );
      }
      return false;
    }
    if (!this.#link.connected) {
      this.#flash(context);
      if (!this.#saidAway) {
        this.#saidAway = true;
        this.#log(`${context}: ${nameOf(target)} not pressed: OpenDeck's Deck Link plugin is not linked (is OpenDeck running, with Deck Link 0.2 or later?). Presses go nowhere until it is.`);
      }
      return false;
    }
    return true;
  }

  /** The control's "on" look for a moment: the press went nowhere. */
  #flash(context) {
    if (!screenOf(context)) return;
    clearTimeout(this.#flashes.get(context));
    this.#send({ event: "setState", context, state: true });
    const timer = setTimeout(() => {
      this.#flashes.delete(context);
      this.#send({ event: "setState", context, state: false });
    }, FLASH_MS);
    timer.unref?.();
    this.#flashes.set(context, timer);
  }

  // ---------- the link and OpenDeck's pictures ----------

  #linked() {
    this.#saidAway = false;
    this.#pictures.clear();
    this.#log("OpenDeck's Deck Link plugin linked.");
    this.#drawAll();
  }

  #unlinked() {
    // OpenDeck's plugin lets go of what it holds itself when the link ends
    this.#holders.clear();
    this.#holding.clear();
    this.#pictures.clear();
    this.#log("OpenDeck's Deck Link plugin went away; HubDeck's OpenDeck keys and dials wait for it.");
    this.#drawAll();
  }

  #fromOpenDeck(m) {
    if (m.type === "deck") {
      const keys = Number(m.keys);
      const dials = Number(m.dials);
      if (Number.isInteger(keys) && keys >= 0) this.#deck.keys = keys;
      if (Number.isInteger(dials) && dials >= 0) this.#deck.dials = dials;
      this.#debug(`OpenDeck's deck: ${this.#deck.keys} keys, ${this.#deck.dials} dials`);
      this.#drawAll();
    } else if (m.type === "image") {
      const control = m.control === "dial" ? "dial" : "key";
      const index = Number(m.index);
      if (!Number.isInteger(index) || index < 0) return;
      const name = `${control}:${index}`;
      this.#pictures.set(name, typeof m.image === "string" ? m.image : null);
      for (const [context, c] of this.#controls) if (c.target && slot(c.target) === name) this.#draw(context);
    } else {
      this.#debug(`from OpenDeck: unknown message ${m.type}`);
    }
  }

  #drawAll() {
    for (const context of this.#controls.keys()) this.#draw(context);
  }

  /** Show on a control what OpenDeck shows on its key, or why there is nothing to show. */
  #draw(context) {
    const c = this.#controls.get(context);
    const screen = screenOf(context);
    if (!c || !screen) return;
    const t = c.target;
    let image = null;
    let title;
    if (!t) title = c.action === "dial" ? "Pick a dial" : "Pick a key";
    else if (t.index >= (t.control === "dial" ? this.#deck.dials : this.#deck.keys)) title = `No ${nameOf(t).toLowerCase()}`;
    else if (!this.#link.connected) title = `${nameOf(t)}: no OpenDeck`;
    else if (!this.#pictures.has(slot(t))) title = nameOf(t);
    else if (this.#pictures.get(slot(t)) === null) title = `${nameOf(t)}: empty`;
    else {
      image = fitted(this.#pictures.get(slot(t)), t.control, screen);
      title = image ? "" : `${nameOf(t)}: picture too big`;
    }
    const was = c.shown;
    if (!was || was.image !== image) this.#send({ event: "setImage", context, image });
    if (!was || was.title !== title) this.#send({ event: "setTitle", context, title });
    c.shown = { image, title };
  }
}
