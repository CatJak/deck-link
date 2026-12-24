// One HubDeck action for two apps: a control set to "OpenDeck or StreamController action" runs an
// action of OpenDeck or of StreamController, as its settings say (`app`, lib/words.mjs `appOf`).
// Each app has its own Controls (lib/controls.mjs) and link; this file gives each Controls a host
// of its own that hears only the controls of its app, so that Controls itself knows of one app.
//
// - Presses, turns and a control's coming and going go to the Controls of the control's app. When
//   a control's settings change to the other app (picked in the settings page), the first Controls
//   is told the control went away (it lets go of what the control held), the other one that it came.
//   The end of a press is different: HubDeck sends it to what was pressed, with the settings that had
//   then, whatever the control shows by now (HubDeck: engine/mod.rs `on_input`, `held`). It goes to
//   the app of those settings and says nothing about whose the control is.
// - A settings page talks to both: it shows how the link to each app stands, and lists the actions
//   of the app chosen in it. What the page sends names the app (`app`); what goes back to the page
//   is marked with the app it comes from, and each `state` carries how both links stand (`apps`).
//   A page's question how HubDeck's `run` switch stands (lib/run-switch.mjs) is answered here: it
//   is about HubDeck, not about one of the apps. An open page asks it now and then; when the
//   plugin has not heard of the page (HubDeck does not announce an open page again to a plugin that
//   started again), both Controls answer as if the page had asked how things stand.

import { EventEmitter } from "node:events";

import { appOf } from "./words.mjs";

/** Events that concern one control, and go to the Controls of its app. */
const OWN = ["willAppear", "willDisappear", "didReceiveSettings", "keyDown", "keyUp", "dialDown", "dialUp", "dialRotate"];
/** Those of them that end a press. */
const ENDS = ["keyUp", "dialUp"];
/** Events that go to both: a control's settings page, and the label the user gave a control. */
const BOTH = ["propertyInspectorDidAppear", "propertyInspectorDidDisappear", "titleParametersDidChange"];

export class Apps {
  #host;
  #log;
  /** app id -> its EventEmitter (the host its Controls listens to) */
  #parts = new Map();
  /** context -> app id of the control */
  #owner = new Map();
  /** context -> "Keypad" or "Encoder", as HubDeck's events say */
  #controllers = new Map();
  /** app id -> () => summary of where its link stands */
  #summaries = new Map();
  /** contexts whose settings page is open */
  #pages = new Set();
  /** how HubDeck's `run` switch stands (lib/run-switch.mjs `RunSwitch`), if given */
  #run;

  /** `host`: the connection to HubDeck (lib/host.mjs); `ids`: the apps, e.g. ["opendeck", "streamcontroller"]. */
  constructor({ host, ids, run = null, log = () => {} }) {
    this.#host = host;
    this.#log = log;
    this.#run = run;
    for (const id of ids) this.#parts.set(id, new EventEmitter());
    for (const event of OWN) host.on(event, (m) => this.#own(event, m));
    for (const event of BOTH) host.on(event, (m) => this.#both(event, m));
    host.on("propertyInspectorDidAppear", (m) => this.#pages.add(m?.context));
    host.on("propertyInspectorDidDisappear", (m) => this.#pages.delete(m?.context));
    host.on("sendToPlugin", (m) => this.#fromPage(m));
  }

  /** The host for the Controls of one app. */
  hostFor(id) {
    const part = this.#parts.get(id);
    const host = this.#host;
    return {
      on: (event, handler) => part.on(event, handler),
      setImage: (context, image) => {
        if (this.#owner.get(context) === id) host.setImage(context, image);
      },
      setTitle: (context, title) => {
        if (this.#owner.get(context) === id) host.setTitle(context, title);
      },
      setFeedback: (context, words) => {
        if (this.#owner.get(context) === id) host.setFeedback(context, words);
      },
      setSettings: (context, settings) => {
        this.#claim(context, appOf(settings), { context, payload: { settings } });
        host.setSettings(context, settings);
      },
      sendToPropertyInspector: (context, payload) => {
        const marked = { ...payload, app: id };
        if (payload?.type === "state") marked.apps = this.summaries();
        host.sendToPropertyInspector(context, marked);
      },
      logMessage: (line) => host.logMessage(line),
    };
  }

  /** `summary()` of one app's Controls, for every settings page. */
  summarize(id, summary) {
    this.#summaries.set(id, summary);
  }

  summaries() {
    const out = {};
    for (const [id, summary] of this.#summaries) {
      try {
        out[id] = summary();
      } catch (e) {
        this.#log(`how the link to ${id} stands: ${e?.message ?? e}`);
      }
    }
    return out;
  }

  /** The app of a control; when that changes, the old app's Controls hears the control went away. */
  #claim(context, id, m) {
    const was = this.#owner.get(context);
    if (was === id) return;
    this.#owner.set(context, id);
    if (was) this.#parts.get(was)?.emit("willDisappear", { event: "willDisappear", context, action: m?.action, payload: m?.payload ?? {} });
  }

  #own(event, m) {
    const context = typeof m?.context === "string" ? m.context : "";
    if (m?.payload?.controller === "Encoder" || m?.payload?.controller === "Keypad") this.#controllers.set(context, m.payload.controller);
    const settings = m?.payload?.settings;
    if (ENDS.includes(event)) {
      const pressed = settings && typeof settings === "object" ? appOf(settings) : (this.#owner.get(context) ?? "opendeck");
      this.#parts.get(pressed)?.emit(event, m);
      return;
    }
    // a message with the control's settings says its app; others go where the control is
    if (settings && typeof settings === "object") {
      const id = appOf(settings);
      const was = this.#owner.get(context);
      this.#claim(context, id, m);
      // the new app's Controls meets the control as it appears
      if (was && was !== id && event !== "willAppear" && event !== "willDisappear") this.#parts.get(id)?.emit("willAppear", { ...m, event: "willAppear" });
    } else if (!this.#owner.has(context)) {
      this.#owner.set(context, "opendeck");
    }
    const id = this.#owner.get(context);
    this.#parts.get(id)?.emit(event, m);
    if (event === "willDisappear") this.#owner.delete(context);
  }

  #both(event, m) {
    for (const part of this.#parts.values()) part.emit(event, m);
  }

  #fromPage(m) {
    const context = typeof m?.context === "string" ? m.context : "";
    if (m?.payload?.type === "run") {
      Promise.resolve(this.#run ? this.#run.now() : "unknown").then(
        (run) => this.#host.sendToPropertyInspector(context, { type: "run", run }),
        () => {},
      );
      if (this.#pages.has(context)) return;
      this.#pages.add(context);
      for (const app of this.#parts.keys()) this.#fromPage({ ...m, payload: { ...m.payload, type: "state", app } });
      return;
    }
    const wanted = m?.payload?.app;
    // the page names the app it means; a page of Deck Link 0.3 does not, and means OpenDeck
    const id = this.#parts.has(wanted) ? wanted : (this.#owner.get(context) ?? "opendeck");
    // Whose the control is, as HubDeck's own events said. The settings a page sends may be another
    // control's: HubDeck's window keeps the first settings of a settings page it reuses for the next
    // control set to the same action (HubDeck: app/src/components/Inspector.tsx `SdInspector`,
    // `first`), so a page can open with the settings of the control selected before.
    // The control's place (key or dial) is HubDeck's word too, for a control the app meets at a pick.
    const owner = this.#owner.get(context);
    const controller = this.#controllers.get(context);
    const message = m?.payload && typeof m.payload === "object" ? { ...m, payload: { ...m.payload, ...(owner ? { owner } : {}), ...(controller ? { controller } : {}) } } : m;
    this.#parts.get(id)?.emit("sendToPlugin", message);
  }
}
