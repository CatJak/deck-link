// Deck Link's settings page for one HubDeck control. A control runs an action of OpenDeck or of
// StreamController; the page shows how the link to each stands and lists the actions of the one
// chosen at its top. It never talks to either app itself: it asks the plugin (`sendToPlugin
// {type, app}`: `state`, `lists`, `pick`, `update`, `inspect`, `configure`) and the plugin answers
// with `sendToPropertyInspector`, each answer marked with its app (lib/controls.mjs,
// lib/apps.mjs). The one exception is an OpenDeck action's own settings page, which is OpenDeck's
// to serve and to talk to (see `embed`); a StreamController action's settings are fields here,
// from what the action says about them (`scForm`).
//
// HubDeck loads this page in a frame of its inspector and calls `connectElgatoStreamDeckSocket(port,
// uuid, registerEvent, info, actionInfo)` once it has loaded; it makes the frame as tall as what the
// page draws, measured element by element (HubDeck: app/src-tauri/src/engine/sdplugins.rs,
// `CONNECT_SCRIPT`). A list that scrolls inside the page would be measured at its full length, so
// each list is a frame of its own, which HubDeck measures as one box.

/* exported connectElgatoStreamDeckSocket */

(function () {
  "use strict";

  const APPS = ["opendeck", "streamcontroller"];
  const NAMES = { opendeck: "OpenDeck", streamcontroller: "StreamController" };

  /** After this long the plugin has not answered: its own questions to an app end sooner (lib/controls.mjs `ANSWER_MS`). */
  const GIVE_UP_MS = 20000;
  /** How long after the last answer the page keeps its height: what came is laid out by then, and a double click is over. */
  const SETTLED_MS = 1000;
  /** What stands above Refresh and changes with what the plugin says. */
  const ABOVE = ["status", "picked"];

  const page = {
    socket: null,
    uuid: "",
    action: "",
    controller: "Keypad",
    settings: {},
    /** the app whose actions are listed; chosen by the page until the owner picks one at the top */
    app: "opendeck",
    appChosen: false,
    /** app -> the last `state` from its part of the plugin */
    states: {},
    /** how both links stand (`apps` of every state) */
    apps: {},
    lists: null,
    /** app -> "key:3" -> that app's picture */
    pictures: { opendeck: {}, streamcontroller: {} },
    tab: "set",
    query: "",
    /** the apps whose state was asked for and has not come */
    waiting: new Set(),
    busy: "",
    /** counts the picks, so that only the last one is given up */
    picks: 0,
    problem: "",
    /** what the app's plugin said about the last pick, which went well */
    note: "",
    drawn: {},
    /** list -> the row (its `data-key`) the focus was on last */
    at: {},
    formKey: "",
    /** counts the times the picked action's settings were asked for: an answer to an earlier time, or a page still loading for it, is not shown */
    formAsked: 0,
    /** when they were asked for, while no answer has come (0: nothing is waited for) */
    formSince: 0,
    /** after Refresh: the height the page keeps for a moment (`hold`; 0: none), and the timer that ends it */
    held: 0,
    letGo: 0,
    reported: false,
    answered: false,
  };

  const $ = (id) => document.getElementById(id);

  function send(message) {
    if (page.socket && page.socket.readyState === WebSocket.OPEN) page.socket.send(JSON.stringify(message));
  }

  function toPlugin(payload, app = page.app) {
    send({ event: "sendToPlugin", action: page.action, context: page.uuid, payload: { ...payload, app } });
  }

  /**
   * Ask how an app's side stands. HubDeck drops what a page sends while the plugin is not connected
   * (HubDeck: engine/plugins.rs), so it is asked again until it is answered (`watch`).
   */
  function askState(app, fresh = false) {
    page.waiting.add(app);
    toPlugin({ type: "state", fresh, settings: page.settings, controller: page.controller }, app);
  }

  /** How HubDeck's `run` switch stands. A plugin that started again while the page was open hears of the page by this. */
  const askRun = () => toPlugin({ type: "run", settings: page.settings, controller: page.controller });

  const appName = (app = page.app) => NAMES[app] || NAMES.opendeck;
  /** The app the control's settings name (none: OpenDeck). */
  const settingsApp = () => (page.settings && page.settings.app === "streamcontroller" ? "streamcontroller" : "opendeck");
  const pickedSomething = () => Boolean(page.settings) && (page.settings.control === "key" || page.settings.control === "dial");
  /** The state of the app chosen at the top. */
  const current = () => page.states[page.app] || null;
  const pictures = (app = page.app) => page.pictures[app] || {};

  // script errors go to the plugin's log, where they can be found later
  function reportError(message) {
    try {
      toPlugin({ type: "pageError", message: String(message).slice(0, 500) });
    } catch (e) {
      /* nothing more to do */
    }
  }
  window.addEventListener("error", (e) => reportError(`${e.message} (${e.filename || "?"}:${e.lineno || "?"})`));
  window.addEventListener("unhandledrejection", (e) => reportError(e.reason && e.reason.stack ? e.reason.stack : e.reason));

  /** An element of `doc` (the page, or the document of one of its list frames). */
  function make(doc, tag, attrs, ...children) {
    const node = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const child of children) if (child != null) node.append(child);
    return node;
  }
  const el = (tag, attrs, ...children) => make(document, tag, attrs, ...children);

  /** The app's picture of a key or dial, or an empty box of the same size. */
  function thumb(doc, image, dial, big) {
    const cls = `thumb${dial ? " dial" : ""}${big ? " big" : ""}`;
    return typeof image === "string" && image.startsWith("data:image/") ? make(doc, "img", { class: cls, src: image, alt: "" }) : make(doc, "span", { class: cls });
  }

  function matches(...texts) {
    if (!page.query) return true;
    const words = page.query.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = texts.filter(Boolean).join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  }

  /** The control as the app of its settings sees it. */
  const control = () => (page.states[settingsApp()] && page.states[settingsApp()].control) || null;
  const slotNow = () => (control() && control().standing && control().standing.code === "ok" ? control().slot : null);
  /** The picked slot, when the lists shown are of its app (to mark it in them). */
  const slotHere = () => (page.app === settingsApp() ? slotNow() : null);
  const placeOf = (c, index) => `${c === "dial" ? "Dial" : "Key"} ${Number(index) + 1}`;

  function sameSource(from, item) {
    return Boolean(from) && from.device === item.device && from.profile === item.profile && from.controller === item.controller && Number(from.position) === Number(item.position);
  }

  /** Where a slot of Deck Link's deck came from, in words. */
  function origin(slot, app) {
    const state = page.states[app];
    const deck = state ? state.deck.name : "HubDeck (Deck Link)";
    if (slot.from && app === "streamcontroller") return `A copy of ${slot.from.where || "a key"} of the page ${slot.from.profile}.`;
    if (slot.from) return `A copy of ${slot.from.where || "a key"} of ${slot.from.deviceName || slot.from.device}, profile ${slot.from.profile}.`;
    if (slot.made) return "Made for HubDeck by Deck Link.";
    return `Put on the deck "${deck}" in ${appName(app)}'s window.`;
  }

  // ---------- the top: the apps, where the link stands, and what is picked ----------

  /** A few words on where the link to an app stands, for its button at the top. */
  function linkWords(summary) {
    if (!summary) return { text: "…", level: "" };
    if (summary.linked) return { text: "linked", level: "ok" };
    const code = summary.code;
    if (code === "looking") return { text: "looking…", level: "" };
    if (code === "no-opendeck" || code === "no-app") return { text: "not found", level: "" };
    if (code === "half-missing") return { text: "Deck Link not installed", level: "" };
    if (code === "half-old") return { text: "Deck Link too old", level: "bad" };
    if (code === "app-old") return { text: "too old for Deck Link", level: "bad" };
    if (code === "app-new") return { text: "too new for Deck Link", level: "bad" };
    if (code === "not-running") return { text: "not running", level: "" };
    return { text: "not linked", level: "bad" };
  }

  function showApps() {
    for (const app of APPS) {
      $(`app-${app}`).setAttribute("aria-selected", page.app === app ? "true" : "false");
      const words = linkWords(page.apps[app]);
      const runs = pickedSomething() && settingsApp() === app ? " · this control" : "";
      const box = $(`app-${app}-link`);
      box.textContent = words.text + runs;
      box.className = `app-link${words.level ? ` ${words.level}` : ""}`;
    }
  }

  function showStatus() {
    const box = $("status");
    const state = current();
    box.replaceChildren();
    box.className = "status";
    showApps();
    if (page.silent) {
      box.classList.add("bad");
      box.append(page.silent);
      return;
    }
    if (!state) {
      box.append(page.answered ? `Asking Deck Link's plugin about ${appName()}…` : "Asking Deck Link's plugin…");
      return;
    }
    const status = state.status;
    if (status.level !== "warn") box.classList.add(status.level);
    box.append(status.text);
    for (const line of status.more || []) box.append(el("div", { class: "note", text: line }));
    if (pickedSomething() && settingsApp() !== page.app) box.append(el("div", { class: "note", text: `This control runs an action of ${appName(settingsApp())} (see "Runs"). Picking here sets it to an action of ${appName()} instead.` }));
  }

  // HubDeck's switch as its window names it, and where it is (lib/run-switch.mjs)
  const RUN_SWITCH = "Let other programs run your controls and actions";
  const RUN_SWITCH_PLACE = "Settings > Plugins, under Advanced";

  /** HubDeck's `run` switch is off: said here, in HubDeck's own window, where the switch is. */
  function showRun() {
    const box = $("run-note");
    box.replaceChildren();
    box.hidden = page.run !== "off";
    if (box.hidden) return;
    box.append("HubDeck does not let other programs run anything yet: keys of OpenDeck and StreamController set to \"HubDeck action\" do nothing. Open ", el("b", { text: RUN_SWITCH_PLACE }), " in HubDeck and switch on ", el("b", { text: `"${RUN_SWITCH}"` }), ".");
    box.append(el("div", { class: "note", text: "What this control runs does not need the switch. Nothing has to be restarted: this note goes by itself." }));
  }

  /**
   * Every few seconds: what was not answered is asked again. And how the switch stands: often while
   * it is off, so that the note goes by itself; now and then otherwise.
   */
  function watch() {
    if (document.hidden) return;
    for (const app of page.waiting) askState(app);
    if (page.formSince && Date.now() - page.formSince > GIVE_UP_MS) {
      page.formKey = "";
      showForm();
    }
    page.runTicks = (page.runTicks || 0) + 1;
    if (page.run === "off" || page.runTicks % 5 === 0) askRun();
  }

  function showPicked() {
    const box = $("picked");
    box.replaceChildren();
    const c = control();
    if (page.busy) {
      box.append(el("div", { class: "busy", text: page.busy }));
      return;
    }
    const s = (c && c.settings) || page.settings || {};
    const app = settingsApp();
    const owner = page.states[app];
    const standing = c && c.standing;
    if (!standing || standing.code === "nothing") {
      box.append(pickedSomething() && !owner ? `An action of ${appName(app)}; asking Deck Link's plugin about it…` : c || !current() ? "Nothing yet: pick it below." : "Nothing yet.");
    } else if (standing.code === "ok") {
      const slot = c.slot;
      const about = el("div", { class: "about" }, el("div", { class: "title", text: slot.title || slot.name }), el("div", { class: "note one", text: joined(slot.title ? slot.name : null, slot.plugin, appName(app)) }));
      if (slot.summary) about.append(el("div", { class: "note one", text: slot.summary, title: slot.summary }));
      about.append(el("div", { class: "note", text: origin(slot, app) }));
      if (slot.from && owner && owner.place) {
        about.append(
          el("button", {
            type: "button",
            text: "Update from the original",
            title: `Copy that key again, as it is set in ${appName(app)} now`,
            onclick: () => {
              working(app === "streamcontroller" ? `Copying ${slot.from.where || "the key"} of the page ${slot.from.profile} again…` : `Copying ${slot.from.where || "the key"} of ${slot.from.deviceName || slot.from.device} again…`);
              toPlugin({ type: "update" }, app);
              render();
            },
          }),
        );
      }
      const picture = thumb(document, pictures(app)[`${slot.control}:${slot.index}`], slot.control === "dial", true);
      picture.id = "picked-picture";
      box.append(el("div", { class: "now" }, picture, about));
    } else {
      box.append(el("div", { class: "title", text: s.title || s.name || `An action of ${appName(app)}` }));
      if (s.name) box.append(el("div", { class: "note one", text: joined(s.title ? s.name : null, s.plugin) }));
      box.append(el("div", { class: standing.code === "waiting" ? "note" : "gone", text: standing.text }));
    }
    if (c && c.last) {
      // not said twice when the line above already says why
      const same = !c.last.ok && c.last.text === `not run: ${standing.text}`;
      box.append(el("div", { class: c.last.ok ? "note" : "gone", text: `Last press ${new Date(c.last.at).toTimeString().slice(0, 8)}: ${same ? "not run." : c.last.text}` }));
    }
    if (page.problem || page.note) box.append(el("div", { class: "gone", text: page.problem || page.note }));
  }

  // ---------- the lists (each in a frame of its own) ----------

  /** The document of a list frame once it is ready, with the page's styles. */
  function listDoc(id) {
    const frame = $(id);
    const doc = frame.contentDocument;
    if (!doc || !doc.body) return null;
    if (!doc.getElementById("styles")) {
      doc.head.append(make(doc, "link", { id: "styles", rel: "stylesheet", href: new URL("pi.css", location.href).href }));
      doc.documentElement.lang = "en";
      doc.body.className = "list-body";
      doc.body.setAttribute("role", "listbox");
      doc.body.setAttribute("aria-label", frame.title);
      doc.body.addEventListener("focusin", (e) => stopAt(id, doc, e.target));
      doc.body.addEventListener("keydown", (e) => moveIn(doc, e));
    }
    return doc;
  }

  /** A list is one stop for Tab, at this row; the others are reached from it with the arrow keys, Home and End. */
  function stopAt(id, doc, row) {
    if (!row.classList.contains("item")) return;
    page.at[id] = row.getAttribute("data-key");
    for (const old of doc.querySelectorAll('.item[tabindex="0"]')) old.setAttribute("tabindex", "-1");
    row.setAttribute("tabindex", "0");
  }

  function moveIn(doc, e) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const rows = [...doc.querySelectorAll(".item")];
    const at = rows.indexOf(e.target);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    if (!rows[to]) return;
    rows[to].focus();
    showRow(doc, rows[to]);
  }

  /** Scroll a list as little as needed to have a row in view, below the name of its group, which stays at the top. */
  function showRow(doc, row) {
    const view = doc.documentElement;
    const group = doc.querySelector(".group");
    const top = row.offsetTop - (group ? group.offsetHeight : 0);
    const bottom = row.offsetTop + row.offsetHeight;
    if (top < view.scrollTop) view.scrollTop = top;
    else if (bottom > view.scrollTop + view.clientHeight) view.scrollTop = bottom - view.clientHeight;
  }

  /**
   * A list was drawn anew: Tab comes to the row the focus was on, else to the picked one, else to
   * the first. If the focus was in the list, it is on that row again (returned; null: it was not).
   */
  function drawnList(id, doc, picked) {
    const rows = [...doc.querySelectorAll(".item")];
    const row = rows.find((r) => r.getAttribute("data-key") === page.at[id]) || picked || rows[0];
    if (!row) return null;
    row.setAttribute("tabindex", "0");
    if (document.activeElement !== $(id)) return null;
    row.focus({ preventScroll: true });
    return row;
  }

  /** A list frame is as tall as its rows, up to `max`; past that it scrolls. */
  function sizeList(id, max) {
    const frame = $(id);
    const doc = frame.contentDocument;
    if (!doc || !doc.body) return;
    const height = Math.min(max, Math.max(34, Math.ceil(doc.body.scrollHeight)));
    if (frame.style.height !== `${height}px`) frame.style.height = `${height}px`;
  }

  /** A row of a list: the picture, then a line with where it is and its name, and a second line with more. */
  function itemRow(doc, attrs, picture, name, what, more, tag) {
    return make(
      doc,
      "div",
      {
        class: "item",
        role: "option",
        tabindex: "-1",
        "data-key": attrs.key,
        "aria-selected": attrs.selected ? "true" : "false",
        title: attrs.title,
        onclick: attrs.onpick,
        onkeydown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            attrs.onpick();
          }
        },
      },
      picture,
      make(
        doc,
        "div",
        { class: "text" },
        make(doc, "div", { class: "line" }, name ? make(doc, "span", { class: "name", text: name }) : null, make(doc, "span", { class: "what", text: what }), tag ? make(doc, "span", { class: "tag", text: tag }) : null),
        more ? make(doc, "div", { class: "more", text: more }) : null,
      ),
    );
  }

  const joined = (...parts) => parts.filter(Boolean).join(" · ");

  function showList() {
    const lists = page.lists && page.lists.app === page.app ? page.lists : null;
    const state = current();
    const slot = slotHere();
    const name = appName();
    // drawn again only when what it shows changed: a list keeps its place while news comes in
    const key = JSON.stringify([page.app, page.tab, page.query, lists && lists.stamp, state && state.linked, state && state.place, Boolean(page.busy), slot && [slot.control, slot.index, slot.action, slot.from]]);
    const doc = listDoc("list");
    if (!doc || page.drawn.list === key) return;
    page.drawn.list = key;
    const note = $("hidden-note");
    doc.body.replaceChildren();
    doc.body.classList.toggle("waits", Boolean(page.busy));
    note.textContent = "";
    const empty = (text) => doc.body.append(make(doc, "div", { class: "empty", text }));
    if (!state) empty("Asking Deck Link's plugin…");
    else if (!state.linked) empty(`No lists while ${name} is not linked.`);
    else if (!lists) empty(`Asking ${name}…`);
    else if (!lists.ok) empty(`${name}'s lists could not be read: ${lists.message || lists.problem}`);
    else {
      let shown = 0;
      let selectedRow = null;
      const picture = (n) => (Number.isInteger(n) ? lists.images[n] : null);
      if (page.tab === "set") {
        for (const group of lists.set.groups) {
          const items = group.items.filter((i) => matches(i.where, i.name, i.title, i.plugin, i.summary, group.title, group.place));
          if (!items.length) continue;
          doc.body.append(
            make(
              doc,
              "div",
              { class: "group", title: joined(group.title, group.place) },
              group.title,
              group.place ? make(doc, "span", { class: "place", text: ` · ${group.place}` }) : null,
              group.shown ? make(doc, "span", { class: "tag", text: "shown now" }) : null,
              group.connected ? null : make(doc, "span", { class: "tag", text: "not connected" }),
            ),
          );
          for (const item of items) {
            const selected = Boolean(slot) && slot.action === item.action && sameSource(slot.from, item);
            const row = itemRow(
              doc,
              { selected, key: JSON.stringify([item.device, item.profile, item.controller, item.position]), title: [item.where, item.title, item.name, item.plugin, item.summary].filter(Boolean).join(" · "), onpick: () => pick({ kind: "set", source: { device: item.device, profile: item.profile, controller: item.controller, position: item.position, action: item.action } }, item.title || item.name) },
              thumb(doc, picture(item.image), item.controller === "Encoder"),
              item.where,
              item.title || item.name,
              joined(item.title ? item.name : null, item.plugin, item.summary),
            );
            doc.body.append(row);
            if (selected) selectedRow = row;
            shown++;
          }
        }
        const h = lists.set.hidden || {};
        const parts = [];
        if (h.own) parts.push(`${h.own} key${h.own === 1 ? "" : "s"} that run${h.own === 1 ? "s" : ""} a HubDeck action (HubDeck would run itself)`);
        const kind = page.app === "streamcontroller" ? "page" : "profile";
        if (h.unreadable) parts.push(`${h.unreadable} ${kind}${h.unreadable === 1 ? "" : "s"} Deck Link cannot read`);
        note.textContent = parts.length ? `Not listed: ${parts.join(", ")}.` : "";
      } else {
        for (const group of lists.any.groups) {
          const items = group.items.filter((i) => matches(i.name, i.tooltip, group.title, group.plugin));
          if (!items.length) continue;
          doc.body.append(make(doc, "div", { class: "group", title: group.plugin }, group.title, group.plugin && group.plugin !== group.title ? make(doc, "span", { class: "place", text: ` · ${group.plugin}` }) : null));
          for (const item of items) {
            const selected = Boolean(slot) && slot.made && !slot.from && slot.action === item.action;
            const keysOnly = !item.controllers.includes("Encoder");
            const dialsOnly = !item.controllers.includes("Keypad");
            const row = itemRow(
              doc,
              { selected, key: JSON.stringify([item.plugin, item.action]), title: [item.name, item.tooltip].filter(Boolean).join(": "), onpick: () => pick({ kind: "any", plugin: item.plugin, action: item.action }, item.name) },
              thumb(doc, picture(item.image), false),
              null,
              item.name,
              item.tooltip,
              dialsOnly ? "dial" : page.controller === "Encoder" && keysOnly ? "press only" : null,
            );
            doc.body.append(row);
            if (selected) selectedRow = row;
            shown++;
          }
        }
        note.textContent =
          page.app === "streamcontroller"
            ? 'Not listed: Deck Link\'s own action, and actions for neither keys nor dials. A key with several actions or states: make it in StreamController\'s window, then pick it under "Already set in StreamController".'
            : "Not listed: Deck Link's own action, what a plugin hides from OpenDeck's list, and Multi Action and Toggle Action (make those on a key in OpenDeck, then pick the key under \"Already set in OpenDeck\").";
      }
      if (!state.place) note.textContent = `Deck Link puts nothing on its deck by itself here, so nothing can be picked in this list. Use "Deck Link's deck in ${name}" below.`;
      if (!shown) empty(page.query ? "Nothing matches." : page.tab === "set" ? (page.app === "streamcontroller" ? "No keys or dials are set on StreamController's pages." : "No keys or dials are set in OpenDeck's profiles.") : `${name}'s plugins list no actions.`);
      const focused = drawnList("list", doc, selectedRow);
      if (focused) setTimeout(() => showRow(doc, focused), 60);
      else if (selectedRow) {
        // after the styles have been applied: only the list scrolls, the page stays where it is
        setTimeout(() => {
          const top = selectedRow.offsetTop;
          const view = doc.documentElement.clientHeight;
          if (top + selectedRow.offsetHeight > view) doc.documentElement.scrollTop = Math.max(0, top - view / 3);
        }, 60);
      }
    }
    sizeList("list", 264);
    setTimeout(() => sizeList("list", 264), 80);
  }

  /** What is on Deck Link's deck in the app, with the app's pictures as they are now. */
  function showDeck() {
    const state = current();
    const slot = slotHere();
    const name = appName();
    const key = JSON.stringify([page.app, state && state.linked, state && state.slots, state && state.deck, Boolean(page.busy), slot && [slot.control, slot.index], page.query]);
    const doc = listDoc("deck-list");
    $("deck-summary").textContent = `Deck Link's deck in ${name}`;
    $("deck-note").textContent =
      `Deck Link keeps the ${name} actions that HubDeck runs on a deck of its own in ${name}, "${state ? state.deck.name : "HubDeck (Deck Link)"}", and fills it by itself. An action dragged onto that deck in ${name}'s window can be picked here too.` +
      (page.app === "streamcontroller" ? " After a login, StreamController runs without its window and loads Deck Link's plugin only once its window has been opened, or if one of its pages has a \"HubDeck action\" (only a deck's default page counts, where one is set); until then HubDeck's controls cannot reach it." : "");
    if (!doc || page.drawn.deck === key) return;
    page.drawn.deck = key;
    doc.body.replaceChildren();
    doc.body.classList.toggle("waits", Boolean(page.busy));
    let selectedRow = null;
    if (!state || !state.linked) doc.body.append(make(doc, "div", { class: "empty", text: `Not known while ${name} is not linked.` }));
    else if (!state.slots.length) doc.body.append(make(doc, "div", { class: "empty", text: "Nothing is on it yet." }));
    else {
      const keys = state.slots.filter((s) => s.control === "key").length;
      const dials = state.slots.length - keys;
      doc.body.append(make(doc, "div", { class: "group" }, state.deck.name, make(doc, "span", { class: "place", text: ` · ${keys} of ${state.deck.keys} keys, ${dials} of ${state.deck.dials} dials used` })));
      for (const s of state.slots) {
        if (!matches(s.name, s.title, s.plugin, s.summary, placeOf(s.control, s.index))) continue;
        const selected = Boolean(slot) && slot.control === s.control && slot.index === s.index;
        const picture = thumb(doc, pictures()[`${s.control}:${s.index}`], s.control === "dial");
        picture.setAttribute("data-slot", `${s.control}:${s.index}`);
        const from = s.from ? (page.app === "streamcontroller" ? `copy of ${s.from.where}, page ${s.from.profile}` : `copy of ${s.from.where}, ${s.from.deviceName}`) : s.made ? "" : `put there in ${name}`;
        const row = itemRow(
          doc,
          { selected, key: `${s.control}:${s.index}`, title: [placeOf(s.control, s.index), s.title, s.name, s.plugin, origin(s, page.app)].filter(Boolean).join(" · "), onpick: () => pick({ kind: "deck", control: s.control, index: s.index }, s.title || s.name) },
          picture,
          placeOf(s.control, s.index),
          s.title || s.name,
          joined(s.title ? s.name : null, s.plugin, from),
        );
        doc.body.append(row);
        if (selected) selectedRow = row;
      }
      drawnList("deck-list", doc, selectedRow);
    }
    sizeList("deck-list", 200);
    setTimeout(() => sizeList("deck-list", 200), 80);
  }

  /** A picture of an app changed: only the pictures on the page change. */
  function showPicture(app, name) {
    const slot = slotNow();
    if (slot && app === settingsApp() && `${slot.control}:${slot.index}` === name) showPicked();
    if (app !== page.app) return;
    const doc = $("deck-list").contentDocument;
    const old = doc && doc.querySelector(`[data-slot="${name}"]`);
    if (old) {
      const now = thumb(doc, pictures()[name], name.startsWith("dial"));
      now.setAttribute("data-slot", name);
      old.replaceWith(now);
    }
  }

  function showChain() {
    const list = $("chain");
    list.replaceChildren();
    const state = current();
    if (!state) return;
    for (const link of state.chain) list.append(el("li", { class: link.ok === true ? "yes" : link.ok === false ? "no" : "", text: link.text }));
    list.append(el("li", { text: `Deck Link ${state.version}; this page is ${window.innerWidth} px wide.` }));
  }

  // ---------- Refresh ----------

  /**
   * Refresh empties the lists and the picked action's settings until they come again. HubDeck makes
   * its frame of the page as high as the page (HubDeck: app/src-tauri/src/engine/sdplugins.rs
   * `drawnEdges`), so a shorter page slid down under the pointer, and the second click of a double
   * click pressed another button, "Update from the original" among them. The page keeps its height,
   * and what stands above the button keeps its own, until the answers are there.
   */
  function hold() {
    const last = $("checks");
    page.held = Math.max(page.held, last.offsetTop + last.offsetHeight);
    $("hold").style.height = `${page.held}px`;
    // HubDeck measures again when the body's own height changes, and gives it `min-height: 0
    // !important` (`narrow` in its CONNECT_SCRIPT): without this it would keep the held height
    document.body.style.setProperty("min-height", `${page.held}px`, "important");
    for (const id of ABOVE) $(id).style.minHeight = `${$(id).offsetHeight}px`;
    endHold(GIVE_UP_MS);
  }

  function endHold(ms) {
    clearTimeout(page.letGo);
    page.letGo = setTimeout(letGo, ms);
  }

  function letGo() {
    if (!page.held) return;
    clearTimeout(page.letGo);
    page.held = 0;
    $("hold").style.height = document.body.style.minHeight = "";
    for (const id of ABOVE) $(id).style.minHeight = "";
  }

  /** Something was answered: when nothing is waited for any more, the page may soon have its own height again. */
  function answered() {
    if (page.held && !page.formSince && (page.lists || !(current() && current().linked))) endHold(SETTLED_MS);
  }

  // ---------- picking ----------

  /** A pick is under way: the page takes no other until it is answered, or has waited long enough. */
  function working(text) {
    letGo();
    page.busy = text;
    page.problem = "";
    page.note = "";
    const pick = ++page.picks;
    setTimeout(() => {
      if (!page.busy || pick !== page.picks) return;
      page.busy = "";
      page.problem = "Deck Link's plugin did not answer. Pick it again.";
      // it may have been picked all the same
      for (const app of APPS) askState(app);
      render();
    }, GIVE_UP_MS);
  }

  function pick(what, label) {
    if (page.busy) return;
    const state = current();
    if (what.kind !== "deck" && !(state && state.place)) return;
    working(what.kind === "deck" ? `Setting it to "${label}"…` : `Putting "${label}" on Deck Link's deck in ${appName()}…`);
    toPlugin({ type: "pick", controller: page.controller, ...what });
    render();
  }

  // ---------- the picked action's own settings ----------

  /**
   * The settings page of the picked action is its plugin's own page, served by OpenDeck's web
   * server and talking to OpenDeck itself, as it does inside OpenDeck's window (OpenDeck:
   * src-tauri/src/plugins/webserver.rs, src/components/PropertyInspectorView.svelte). OpenDeck's
   * window calls the page's `connectElgatoStreamDeckSocket` through a script its server adds; here
   * the page is fetched (the server allows any origin) and put into a frame of this page's own
   * origin, with its address as the base of what it loads, so this page can make the same call.
   * A window it opens (a help page, a login) is one HubDeck does not show; HubDeck opens web
   * addresses in the browser for a settings page that asks (`openUrl`; HubDeck:
   * app/src-tauri/src/engine/sdplugins.rs `from_inspector`), as OpenDeck's window does.
   */
  async function embed(box, a) {
    const asked = page.formAsked;
    const response = await fetch(a.url);
    if (!response.ok) throw new Error(`OpenDeck's web server answered ${response.status} for the settings page`);
    const html = await response.text();
    if (asked !== page.formAsked) return;
    // its address as the base of what it loads, and fields no wider than the panel, as HubDeck
    // does for the settings pages it shows itself (`narrow` in its CONNECT_SCRIPT)
    const base =
      `<base href="${a.url.slice(0, a.url.lastIndexOf("/") + 1).replace(/"/g, "%22")}">` +
      "<style>html,body{overflow-x:hidden!important;min-height:0!important;height:auto!important}" +
      ":root{--sdpi-width:min(224px,calc(100vw - 132px))!important}" +
      ".sdpi-wrapper,.localbody{overflow:visible!important;height:auto!important;min-height:0!important;width:auto!important;max-width:100%!important}" +
      "select,input,textarea,.sdpi-item-value{max-width:100%!important;min-width:0!important;box-sizing:border-box}.sdpi-item{max-width:100%}</style>";
    const frame = el("iframe", { title: `${a.name}: its settings in OpenDeck` });
    frame.srcdoc = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (head) => head + base) : base + html;
    frame.addEventListener("load", () => {
      const inner = frame.contentWindow;
      inner.open = (address) => {
        try {
          const { protocol, href } = new URL(address || "", frame.contentDocument.baseURI);
          if (address && (protocol === "https:" || protocol === "http:")) send({ event: "openUrl", payload: { url: href } });
        } catch (e) {
          /* not an address */
        }
        return null;
      };
      const connect = inner.connectOpenActionSocket || inner.connectElgatoStreamDeckSocket;
      if (typeof connect !== "function") {
        box.append(el("div", { class: "gone", text: "This settings page cannot be shown here. Set the action up in OpenDeck." }));
        return;
      }
      connect(a.port, a.context, a.registerEvent, JSON.stringify(a.info), JSON.stringify(a.actionInfo));
      // as tall as what it holds, up to a limit (it scrolls past that), and made smaller when it is still too wide
      const size = () => {
        if (!frame.isConnected) return clearInterval(timer);
        const doc = frame.contentDocument;
        if (!doc || !doc.body) return;
        const wide = doc.documentElement.scrollWidth;
        if (!doc.body.style.zoom && wide > inner.innerWidth + 2) {
          doc.body.style.width = `${wide}px`;
          doc.body.style.zoom = String(inner.innerWidth / wide);
        }
        const zoom = parseFloat(doc.body.style.zoom || "1");
        const height = Math.min(520, Math.max(60, Math.ceil(Math.max(doc.body.scrollHeight, doc.documentElement.offsetHeight) * zoom) + 2));
        if (Math.abs(height - frame.offsetHeight) > 1) frame.style.height = `${height}px`;
      };
      const timer = setInterval(size, 400);
      size();
    });
    box.append(frame);
  }

  function showForm() {
    const form = $("form");
    const slot = slotNow();
    const app = settingsApp();
    const state = page.states[app];
    if (!slot || page.busy) {
      if (!page.busy) {
        form.hidden = true;
        form.replaceChildren();
        page.formKey = "";
        page.formAsked++;
        page.formSince = 0;
      }
      return;
    }
    const key = `${app}:${state.deck.id || ""}:${slot.control}:${slot.index}:${slot.action}`;
    if (page.formKey === key) return;
    page.formKey = key;
    page.formAsked++;
    page.formSince = 0;
    form.replaceChildren(el("h2", { text: `${slot.name}: its settings` }));
    form.hidden = false;
    if (!slot.settings) {
      form.append(el("div", { class: "note", text: "This action has no settings." }));
      return;
    }
    form.append(el("div", { id: "form-note", class: "note", text: `Asking ${appName(app)}…` }));
    page.formSince = Date.now();
    toPlugin({ type: "inspect", n: page.formAsked }, app);
  }

  /** A StreamController action's setting as a field: what the action says of it (`actions.json`, or its ActionHolder). */
  function scField(field, value) {
    const type = String(field.type || "").toLowerCase();
    const id = `field-${Math.random().toString(36).slice(2)}`;
    const box = el("div", { class: "field" });
    const label = el("label", { for: id, text: `${field.key}${field.required ? " (needed)" : ""}` });
    let input;
    let read;
    if (Array.isArray(field.values) && field.values.length) {
      const values = [...field.values];
      if (value != null && !values.some((v) => String(v) === String(value))) values.unshift(value);
      input = el("select", { id }, ...values.map((v) => el("option", { value: String(v), text: String(v), selected: String(v) === String(value) })));
      read = () => values.find((v) => String(v) === input.value);
    } else if (type.includes("bool")) {
      input = el("input", { id, type: "checkbox", checked: value === true || value === "true" });
      read = () => input.checked;
      box.append(input, el("label", { for: id, text: label.textContent, style: "display:inline" }));
      if (field.description) box.append(el("div", { class: "note", text: field.description }));
      return { box, read };
    } else if (/^(int|integer|number|float|double)$/.test(type)) {
      input = el("input", { id, type: "number", value: value == null ? "" : String(value), placeholder: field.example == null ? null : String(field.example), step: type.startsWith("int") ? "1" : "any" });
      read = () => (input.value.trim() === "" ? undefined : Number(input.value));
    } else if (/^(object|array|dict|list|json)$/.test(type) || (value != null && typeof value === "object")) {
      input = el("textarea", { id, rows: "3", spellcheck: "false" });
      input.value = value == null ? "" : JSON.stringify(value, null, 1);
      read = () => {
        if (input.value.trim() === "") return undefined;
        try {
          box.classList.remove("wrong");
          return JSON.parse(input.value);
        } catch (e) {
          box.classList.add("wrong");
          throw new Error(`${field.key} is not JSON`);
        }
      };
    } else {
      input = el("input", { id, type: "text", value: value == null ? "" : String(value), placeholder: field.example == null ? null : String(field.example), spellcheck: "false" });
      read = () => input.value;
    }
    box.append(label, input);
    if (field.description) box.append(el("div", { class: "note", text: field.description }));
    return { box, read };
  }

  /** The settings of the actions on a StreamController key, as fields, saved in StreamController with `configure`. */
  function scForm(a, note) {
    const form = $("form");
    const where = `${a.deck ? `the deck "${a.deck}"` : "Deck Link's deck"}, ${a.where || "its key"}`;
    note.textContent = (a.copy ? "These are the settings of the copy HubDeck runs; the original key in StreamController keeps its own." : "The settings of this action on Deck Link's deck in StreamController; they are saved there.") + (a.saved ? " Saved." : "");
    form.querySelectorAll(".sc-action").forEach((n) => n.remove());
    for (const action of a.actions || []) {
      const part = el("div", { class: "sc-action" });
      if ((a.actions || []).length > 1) part.append(el("h3", { text: action.name }));
      if (!action.known) {
        part.append(el("div", { class: "gone", text: `StreamController does not have this action's plugin (${action.id}) any more.` }));
      } else if (!action.fields.length) {
        part.append(el("div", { class: "note", text: `${action.name} does not say what its settings are. Set it up in StreamController's window: ${where}.` }));
      } else {
        const fields = action.fields.map((field) => ({ field, ...scField(field, field.key in (action.settings || {}) ? action.settings[field.key] : field.default) }));
        for (const f of fields) part.append(f.box);
        const said = el("span", { class: "note" });
        const save = el("button", {
          type: "button",
          text: "Save in StreamController",
          onclick: () => {
            const values = {};
            try {
              for (const f of fields) {
                const value = f.read();
                if (value !== undefined) values[f.field.key] = value;
              }
            } catch (e) {
              said.textContent = e.message;
              return;
            }
            said.textContent = "Saving…";
            toPlugin({ type: "configure", number: action.number, values }, "streamcontroller");
          },
        });
        part.append(el("div", { class: "buttons" }, save, said));
        part.append(el("div", { class: "note", text: `Anything else about it is set in StreamController's window: ${where}.` }));
      }
      form.append(part);
    }
  }

  function showInspector(a) {
    const form = $("form");
    const slot = slotNow();
    const note = $("form-note");
    // `n` as asked; the answer to a save ("configure") has none
    if (a.n != null && a.n !== page.formAsked) return;
    if (!slot || !note || a.app !== settingsApp() || a.control !== slot.control || a.index !== slot.index) return;
    page.formSince = 0;
    if (a.app === "streamcontroller") {
      if (!a.ok) {
        note.className = "gone";
        note.textContent = `StreamController did not give this action's settings (${a.message || a.problem}). Set it up in StreamController's window: the deck "${page.states.streamcontroller.deck.name}", ${placeOf(slot.control, slot.index).toLowerCase()}.`;
        return;
      }
      note.className = "note";
      scForm(a, note);
      return;
    }
    const where = `${placeOf(slot.control, slot.index).toLowerCase()} of the deck "${page.states.opendeck.deck.name}"`;
    if (!a.ok) {
      note.className = "gone";
      note.textContent = `OpenDeck did not give this action's settings page (${a.message || a.problem}). Set it up in OpenDeck: ${where}.`;
    } else if (a.none) {
      note.textContent = "This action has no settings.";
    } else if (a.held) {
      note.className = "gone";
      note.textContent = `OpenDeck's own window shows the deck "${page.states.opendeck.deck.name}" and has this action's settings open. Set it up there (${where}), or choose another deck in OpenDeck's window and press Refresh.`;
    } else {
      note.textContent = a.copy ? "These are the settings of the copy HubDeck runs; the original key in OpenDeck keeps its own." : "The settings of this action, as its OpenDeck plugin shows them. They are saved in OpenDeck.";
      embed(form, a).catch((e) => {
        note.className = "gone";
        note.textContent = `The settings page could not be loaded (${e && e.message ? e.message : e}). Set the action up in OpenDeck: ${where}.`;
      });
    }
  }

  // ---------- the whole page ----------

  function render() {
    showStatus();
    showPicked();
    $("tab-set").textContent = `Already set in ${appName()}`;
    $("tab-any").textContent = `Any ${appName()} action`;
    for (const tab of ["set", "any"]) $(`tab-${tab}`).setAttribute("aria-selected", page.tab === tab ? "true" : "false");
    showList();
    showDeck();
    showChain();
    showForm();
  }

  function askLists(fresh) {
    toPlugin({ type: "lists", fresh: Boolean(fresh) });
  }

  /** Until the owner chooses at the top: the app of the control's pick; else the only one linked; else the only one with Deck Link installed. */
  function chooseApp() {
    if (page.appChosen) return;
    let app = page.app;
    if (pickedSomething()) app = settingsApp();
    else {
      const linked = APPS.filter((a) => page.apps[a] && page.apps[a].linked);
      const installed = APPS.filter((a) => page.apps[a] && page.apps[a].installed);
      if (linked.length === 1) app = linked[0];
      else if (!linked.length && installed.length === 1) app = installed[0];
    }
    if (app !== page.app) switchTo(app, false);
  }

  function switchTo(app, chosen) {
    if (chosen) page.appChosen = true;
    if (app === page.app) return;
    page.app = app;
    letGo();
    page.lists = null;
    page.drawn = {};
    page.problem = "";
    page.note = "";
    const state = current();
    if (state && state.linked) askLists(false);
    else if (!state) askState(app);
  }

  function onState(state) {
    const app = state.app === "streamcontroller" ? "streamcontroller" : "opendeck";
    const was = page.states[app];
    page.answered = true;
    page.silent = "";
    page.waiting.delete(app);
    page.states[app] = state;
    if (state.apps) page.apps = state.apps;
    if (state.control) page.settings = state.control.settings || {};
    chooseApp();
    if (app === page.app) {
      // linked now and not before: the app's lists can be asked for
      if (state.linked && (!was || !was.linked || !page.lists)) {
        if (was && !was.linked) page.lists = null;
        askLists(false);
      }
      if (!state.linked) page.lists = null;
      // without the lists that pick by themselves, the deck's own list is the way
      if (state.linked && !state.place) $("deck").open = true;
    }
    if (!state.linked) page.pictures[app] = {};
    render();
  }

  function onMessage(event) {
    let m;
    try {
      m = JSON.parse(event.data);
    } catch (e) {
      return;
    }
    if (m.event === "didReceiveSettings") {
      page.settings = (m.payload && m.payload.settings) || {};
      return;
    }
    if (m.event !== "sendToPropertyInspector" || !m.payload) return;
    const p = m.payload;
    // what the plugin sends is marked with its app (lib/apps.mjs); a 0.3 plugin only had OpenDeck
    const app = p.app === "streamcontroller" ? "streamcontroller" : "opendeck";
    if (p.type === "run") {
      if (p.run !== page.run) {
        page.run = p.run;
        showRun();
      }
    } else if (p.type === "state") onState(p);
    else if (p.type === "pictures") {
      page.pictures[app] = p.images || {};
      page.drawn.deck = "";
      render();
    } else if (p.type === "picture") {
      if (p.image) pictures(app)[p.name] = p.image;
      else delete pictures(app)[p.name];
      showPicture(app, p.name);
    } else if (p.type === "lists") {
      if (app !== page.app) return;
      page.lists = { ...p, app, stamp: Date.now() };
      render();
      if (!page.reported && p.ok) {
        page.reported = true;
        const count = (groups) => groups.reduce((n, g) => n + g.items.length, 0);
        toPlugin({ type: "pageShown", set: count(p.set.groups), any: count(p.any.groups), width: window.innerWidth });
      }
    } else if (p.type === "picked") {
      page.busy = "";
      page.problem = p.ok ? "" : `Not picked: ${p.message || p.problem}`;
      page.note = (p.ok && p.note) || "";
      page.formKey = "";
      if (p.ok) askLists(true);
      render();
    } else if (p.type === "inspector") {
      showInspector(p);
    }
    answered();
  }

  /** The plugin did not answer: say why, from what it wrote down when it started. */
  function silent() {
    if (page.answered) return;
    const say = (text) => {
      if (page.answered) return;
      page.silent = text;
      showStatus();
    };
    fetch(new URL("../status.json", location.href))
      .then((r) => (r.ok ? r.json() : null))
      .then((status) => {
        if (status && status.problem) say(`${status.message} Then restart HubDeck.`);
        else if (status) say("Deck Link's plugin does not answer. Restart HubDeck; if this stays, HubDeck's log says more (see Deck Link's README).");
        else say("HubDeck has not started Deck Link's plugin. It needs Node 22 or later where HubDeck finds it; HubDeck's log says more (see Deck Link's README). Restart HubDeck after installing Node.");
      })
      .catch(() => say("Deck Link's plugin does not answer. Restart HubDeck."));
  }

  function start(port, uuid, registerEvent, actionInfo) {
    page.uuid = uuid;
    let info = {};
    try {
      info = typeof actionInfo === "string" ? JSON.parse(actionInfo) : actionInfo || {};
    } catch (e) {
      info = {};
    }
    page.action = info.action || "";
    page.settings = (info.payload && info.payload.settings) || {};
    page.controller = (info.payload && info.payload.controller) || "Keypad";
    if (pickedSomething()) page.app = settingsApp();

    $("search").addEventListener("input", () => {
      page.query = $("search").value.trim();
      showList();
      showDeck();
    });
    $("refresh").addEventListener("click", () => {
      hold();
      page.lists = null;
      page.busy = "";
      page.problem = "";
      page.note = "";
      page.formKey = "";
      page.answered = false;
      render();
      for (const app of APPS) askState(app, app === page.app);
      askRun();
      if (current() && current().linked) askLists(true);
      setTimeout(silent, 2500);
    });
    for (const app of APPS) {
      $(`app-${app}`).addEventListener("click", () => {
        switchTo(app, true);
        render();
      });
    }
    for (const tab of ["set", "any"]) {
      $(`tab-${tab}`).addEventListener("click", () => {
        page.tab = tab;
        render();
      });
    }
    for (const id of ["list", "deck-list"]) $(id).addEventListener("load", () => {
      page.drawn = {};
      render();
    });
    $("deck").addEventListener("toggle", () => sizeList("deck-list", 200));
    // one of the two at a time: HubDeck shows a settings page up to 1200 px high and the rest would scroll inside it
    for (const [one, other] of [["deck", "checks"], ["checks", "deck"]]) {
      $(one).addEventListener("toggle", () => {
        if ($(one).open) $(other).open = false;
      });
    }
    render();

    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    page.socket = socket;
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ event: registerEvent, uuid }));
      for (const app of APPS) askState(app);
      askRun();
      setInterval(watch, 4000);
      setTimeout(silent, 2500);
    });
    socket.addEventListener("message", onMessage);
  }

  /** Called by HubDeck once the page has loaded. */
  window.connectElgatoStreamDeckSocket = function (port, uuid, registerEvent, info, actionInfo) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => start(port, uuid, registerEvent, actionInfo));
    else start(port, uuid, registerEvent, actionInfo);
  };
})();
