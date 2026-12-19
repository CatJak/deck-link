// Deck Link's settings page for one HubDeck control. It never talks to OpenDeck itself: it asks
// the plugin (`sendToPlugin {type}`: `state`, `lists`, `pick`, `update`, `inspect`) and the plugin
// answers with `sendToPropertyInspector` (lib/controls.mjs). The one exception is the picked
// action's own settings page, which is OpenDeck's to serve and to talk to (see `embed`).
//
// HubDeck loads this page in a frame of its inspector and calls `connectElgatoStreamDeckSocket(port,
// uuid, registerEvent, info, actionInfo)` once it has loaded; it makes the frame as tall as what the
// page draws, measured element by element (HubDeck: app/src-tauri/src/engine/sdplugins.rs,
// `CONNECT_SCRIPT`). A list that scrolls inside the page would be measured at its full length, so
// each list is a frame of its own, which HubDeck measures as one box.

/* exported connectElgatoStreamDeckSocket */

(function () {
  "use strict";

  const page = {
    socket: null,
    uuid: "",
    action: "",
    controller: "Keypad",
    settings: {},
    state: null,
    lists: null,
    pictures: {},
    tab: "set",
    query: "",
    busy: "",
    problem: "",
    drawn: {},
    formKey: "",
    reported: false,
    answered: false,
  };

  const $ = (id) => document.getElementById(id);

  function send(message) {
    if (page.socket && page.socket.readyState === WebSocket.OPEN) page.socket.send(JSON.stringify(message));
  }

  function toPlugin(payload) {
    send({ event: "sendToPlugin", action: page.action, context: page.uuid, payload });
  }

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

  /** OpenDeck's picture of a key or dial, or an empty box of the same size. */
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

  const control = () => (page.state && page.state.control) || null;
  const slotNow = () => (control() && control().standing && control().standing.code === "ok" ? control().slot : null);
  const placeOf = (c, index) => `${c === "dial" ? "Dial" : "Key"} ${Number(index) + 1}`;

  function sameSource(from, item) {
    return Boolean(from) && from.device === item.device && from.profile === item.profile && from.controller === item.controller && Number(from.position) === Number(item.position);
  }

  /** Where a slot of Deck Link's deck came from, in words. */
  function origin(slot) {
    if (slot.from) return `A copy of ${slot.from.where || "a key"} of ${slot.from.deviceName || slot.from.device}, profile ${slot.from.profile}.`;
    if (slot.made) return "Made for HubDeck by Deck Link.";
    return `Put on the deck "${page.state.deck.name}" in OpenDeck's window.`;
  }

  // ---------- the top: where the link stands, and what is picked ----------

  function showStatus() {
    const box = $("status");
    const state = page.state;
    box.replaceChildren();
    box.className = "status";
    if (!state) {
      box.append(page.answered ? "Asking Deck Link's plugin…" : page.silent || "Asking Deck Link's plugin…");
      if (page.silent) box.classList.add("bad");
      return;
    }
    const status = state.status;
    if (status.level !== "warn") box.classList.add(status.level);
    box.append(status.text);
    for (const line of status.more || []) box.append(el("div", { class: "note", text: line }));
    const old = $("old");
    old.hidden = !state.old;
    if (state.old) old.textContent = `Deck Link 0.2's HubDeck plugin is still installed (${state.old}). Delete that folder and restart HubDeck: controls set to its "OpenDeck key" or "OpenDeck dial" do nothing with this version.`;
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
    const standing = c && c.standing;
    if (!standing || standing.code === "nothing") {
      box.append(c || !page.state ? "Nothing yet: pick it below." : "Nothing yet.");
    } else if (standing.code === "ok") {
      const slot = c.slot;
      const about = el("div", { class: "about" }, el("div", { class: "title", text: slot.title || slot.name }), el("div", { class: "note one", text: joined(slot.title ? slot.name : null, slot.plugin) }));
      if (slot.summary) about.append(el("div", { class: "note one", text: slot.summary, title: slot.summary }));
      about.append(el("div", { class: "note", text: origin(slot) }));
      if (slot.from && page.state.place) {
        about.append(
          el("button", {
            type: "button",
            text: "Update from the original",
            title: "Copy that key again, as it is set in OpenDeck now",
            onclick: () => {
              page.busy = `Copying ${slot.from.where || "the key"} of ${slot.from.deviceName || slot.from.device} again…`;
              page.problem = "";
              toPlugin({ type: "update" });
              render();
            },
          }),
        );
      }
      const picture = thumb(document, page.pictures[`${slot.control}:${slot.index}`], slot.control === "dial", true);
      picture.id = "picked-picture";
      box.append(el("div", { class: "now" }, picture, about));
    } else {
      box.append(el("div", { class: "title", text: s.title || s.name || "An OpenDeck action" }));
      if (s.name) box.append(el("div", { class: "note one", text: joined(s.title ? s.name : null, s.plugin) }));
      box.append(el("div", { class: standing.code === "waiting" ? "note" : "gone", text: standing.text }));
    }
    if (c && c.last) {
      // not said twice when the line above already says why
      const same = !c.last.ok && c.last.text === `not run: ${standing.text}`;
      box.append(el("div", { class: c.last.ok ? "note" : "gone", text: `Last press ${new Date(c.last.at).toTimeString().slice(0, 8)}: ${same ? "not run." : c.last.text}` }));
    }
    if (page.problem) box.append(el("div", { class: "gone", text: page.problem }));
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
    }
    return doc;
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
        tabindex: "0",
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
    const lists = page.lists;
    const state = page.state;
    const slot = slotNow();
    // drawn again only when what it shows changed: a list keeps its place while news comes in
    const key = JSON.stringify([page.tab, page.query, lists && lists.stamp, state && state.linked, state && state.place, Boolean(page.busy), slot && [slot.control, slot.index, slot.action, slot.from]]);
    const doc = listDoc("list");
    if (!doc || page.drawn.list === key) return;
    page.drawn.list = key;
    const note = $("hidden-note");
    doc.body.replaceChildren();
    doc.body.classList.toggle("waits", Boolean(page.busy));
    note.textContent = "";
    const empty = (text) => doc.body.append(make(doc, "div", { class: "empty", text }));
    if (!state) empty("Asking Deck Link's plugin…");
    else if (!state.linked) empty("No lists while OpenDeck is not linked.");
    else if (!lists) empty("Asking OpenDeck…");
    else if (!lists.ok) empty(`OpenDeck's lists could not be read: ${lists.message || lists.problem}`);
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
              { class: "group", title: `${group.title} · ${group.place}` },
              group.title,
              make(doc, "span", { class: "place", text: ` · ${group.place}` }),
              group.shown ? make(doc, "span", { class: "tag", text: "shown now" }) : null,
              group.connected ? null : make(doc, "span", { class: "tag", text: "not connected" }),
            ),
          );
          for (const item of items) {
            const selected = Boolean(slot) && slot.action === item.action && sameSource(slot.from, item);
            const row = itemRow(
              doc,
              { selected, title: [item.where, item.title, item.name, item.plugin, item.summary].filter(Boolean).join(" · "), onpick: () => pick({ kind: "set", source: { device: item.device, profile: item.profile, controller: item.controller, position: item.position, action: item.action } }, item.title || item.name) },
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
        if (h.unreadable) parts.push(`${h.unreadable} profile${h.unreadable === 1 ? "" : "s"} Deck Link cannot read`);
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
              { selected, title: [item.name, item.tooltip].filter(Boolean).join(": "), onpick: () => pick({ kind: "any", plugin: item.plugin, action: item.action }, item.name) },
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
        note.textContent = "Not listed: Deck Link's own action, what a plugin hides from OpenDeck's list, and Multi Action and Toggle Action (make those on a key in OpenDeck, then pick the key under \"Already set in OpenDeck\").";
      }
      if (!state.place) note.textContent = `Deck Link puts nothing on its deck by itself here, so nothing can be picked in this list. Use "Deck Link's deck in OpenDeck" below.`;
      if (!shown) empty(page.query ? "Nothing matches." : page.tab === "set" ? "No keys or dials are set in OpenDeck's profiles." : "OpenDeck's plugins list no actions.");
      if (selectedRow) {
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

  /** What is on Deck Link's deck in OpenDeck, with OpenDeck's pictures as they are now. */
  function showDeck() {
    const state = page.state;
    const slot = slotNow();
    const key = JSON.stringify([state && state.linked, state && state.slots, state && state.deck, Boolean(page.busy), slot && [slot.control, slot.index], page.query]);
    const doc = listDoc("deck-list");
    $("deck-note").textContent = `Deck Link keeps the OpenDeck actions that HubDeck runs on a deck of its own in OpenDeck, "${state ? state.deck.name : "HubDeck (Deck Link)"}", and fills it by itself. An action dragged onto that deck in OpenDeck's window can be picked here too.`;
    if (!doc || page.drawn.deck === key) return;
    page.drawn.deck = key;
    doc.body.replaceChildren();
    doc.body.classList.toggle("waits", Boolean(page.busy));
    if (!state || !state.linked) doc.body.append(make(doc, "div", { class: "empty", text: "Not known while OpenDeck is not linked." }));
    else if (!state.slots.length) doc.body.append(make(doc, "div", { class: "empty", text: "Nothing is on it yet." }));
    else {
      const keys = state.slots.filter((s) => s.control === "key").length;
      const dials = state.slots.length - keys;
      doc.body.append(make(doc, "div", { class: "group" }, state.deck.name, make(doc, "span", { class: "place", text: ` · ${keys} of ${state.deck.keys} keys, ${dials} of ${state.deck.dials} dials used` })));
      for (const s of state.slots) {
        if (!matches(s.name, s.title, s.plugin, s.summary, placeOf(s.control, s.index))) continue;
        const selected = Boolean(slot) && slot.control === s.control && slot.index === s.index;
        const picture = thumb(doc, page.pictures[`${s.control}:${s.index}`], s.control === "dial");
        picture.setAttribute("data-slot", `${s.control}:${s.index}`);
        doc.body.append(
          itemRow(
            doc,
            { selected, title: [placeOf(s.control, s.index), s.title, s.name, s.plugin, origin(s)].filter(Boolean).join(" · "), onpick: () => pick({ kind: "deck", control: s.control, index: s.index }, s.title || s.name) },
            picture,
            placeOf(s.control, s.index),
            s.title || s.name,
            joined(s.title ? s.name : null, s.plugin, s.from ? `copy of ${s.from.where}, ${s.from.deviceName}` : s.made ? "" : "put there in OpenDeck"),
          ),
        );
      }
    }
    sizeList("deck-list", 200);
    setTimeout(() => sizeList("deck-list", 200), 80);
  }

  /** A picture of OpenDeck's changed: only the pictures on the page change. */
  function showPicture(name) {
    const slot = slotNow();
    if (slot && `${slot.control}:${slot.index}` === name) showPicked();
    const doc = $("deck-list").contentDocument;
    const old = doc && doc.querySelector(`[data-slot="${name}"]`);
    if (old) {
      const now = thumb(doc, page.pictures[name], name.startsWith("dial"));
      now.setAttribute("data-slot", name);
      old.replaceWith(now);
    }
  }

  function showChain() {
    const list = $("chain");
    list.replaceChildren();
    if (!page.state) return;
    for (const link of page.state.chain) list.append(el("li", { class: link.ok === true ? "yes" : link.ok === false ? "no" : "", text: link.text }));
    list.append(el("li", { text: `Deck Link ${page.state.version}; this page is ${window.innerWidth} px wide.` }));
  }

  // ---------- picking ----------

  function pick(what, label) {
    if (page.busy) return;
    if (what.kind !== "deck" && !(page.state && page.state.place)) return;
    page.busy = what.kind === "deck" ? `Setting it to "${label}"…` : `Putting "${label}" on Deck Link's deck in OpenDeck…`;
    page.problem = "";
    toPlugin({ type: "pick", ...what });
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
   */
  async function embed(box, a) {
    const response = await fetch(a.url);
    if (!response.ok) throw new Error(`OpenDeck's web server answered ${response.status} for the settings page`);
    const html = await response.text();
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
    const state = page.state;
    if (!slot || page.busy) {
      if (!page.busy) {
        form.hidden = true;
        form.replaceChildren();
        page.formKey = "";
      }
      return;
    }
    const key = `${state.deck.id || ""}:${slot.control}:${slot.index}:${slot.action}`;
    if (page.formKey === key) return;
    page.formKey = key;
    form.replaceChildren(el("h2", { text: `${slot.name}: its settings` }));
    form.hidden = false;
    if (!slot.settings) {
      form.append(el("div", { class: "note", text: "This action has no settings." }));
      return;
    }
    form.append(el("div", { id: "form-note", class: "note", text: "Asking OpenDeck…" }));
    toPlugin({ type: "inspect" });
  }

  function showInspector(a) {
    const form = $("form");
    const slot = slotNow();
    const note = $("form-note");
    if (!slot || !note || a.control !== slot.control || a.index !== slot.index) return;
    const where = `${placeOf(slot.control, slot.index).toLowerCase()} of the deck "${page.state.deck.name}"`;
    if (!a.ok) {
      note.className = "gone";
      note.textContent = `OpenDeck did not give this action's settings page (${a.message || a.problem}). Set it up in OpenDeck: ${where}.`;
    } else if (a.none) {
      note.textContent = "This action has no settings.";
    } else if (a.held) {
      note.className = "gone";
      note.textContent = `OpenDeck's own window shows the deck "${page.state.deck.name}" and has this action's settings open. Set it up there (${where}), or choose another deck in OpenDeck's window and press Refresh.`;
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
    for (const tab of ["set", "any"]) $(`tab-${tab}`).setAttribute("aria-selected", page.tab === tab ? "true" : "false");
    showList();
    showDeck();
    showChain();
    showForm();
  }

  function askLists(fresh) {
    toPlugin({ type: "lists", fresh: Boolean(fresh) });
  }

  function onState(state) {
    const was = page.state;
    page.answered = true;
    page.state = state;
    if (state.control) page.settings = state.control.settings || {};
    // linked now and not before: OpenDeck's lists can be asked for
    if (state.linked && (!was || !was.linked || !page.lists)) {
      if (was && !was.linked) page.lists = null;
      askLists(false);
    }
    if (!state.linked) {
      page.lists = null;
      page.pictures = {};
    }
    // without the lists that pick by themselves, the deck's own list is the way
    if (state.linked && !state.place) $("deck").open = true;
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
    if (p.type === "state") onState(p);
    else if (p.type === "pictures") {
      page.pictures = p.images || {};
      page.drawn.deck = "";
      render();
    } else if (p.type === "picture") {
      if (p.image) page.pictures[p.name] = p.image;
      else delete page.pictures[p.name];
      showPicture(p.name);
    } else if (p.type === "lists") {
      page.lists = { ...p, stamp: Date.now() };
      render();
      if (!page.reported && p.ok) {
        page.reported = true;
        const count = (groups) => groups.reduce((n, g) => n + g.items.length, 0);
        toPlugin({ type: "pageShown", set: count(p.set.groups), any: count(p.any.groups), width: window.innerWidth });
      }
    } else if (p.type === "picked") {
      page.busy = "";
      page.problem = p.ok ? "" : `Not picked: ${p.message || p.problem}`;
      page.formKey = "";
      if (p.ok) askLists(true);
      render();
    } else if (p.type === "inspector") {
      showInspector(p);
    }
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

    $("search").addEventListener("input", () => {
      page.query = $("search").value.trim();
      showList();
      showDeck();
    });
    $("refresh").addEventListener("click", () => {
      page.lists = null;
      page.problem = "";
      page.formKey = "";
      render();
      toPlugin({ type: "state", fresh: true, settings: page.settings, controller: page.controller });
      if (page.state && page.state.linked) askLists(true);
    });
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
      toPlugin({ type: "state", settings: page.settings, controller: page.controller });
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
