// Deck Link's settings page for one key. It never talks to HubDeck itself: it asks the plugin
// for HubDeck's lists (`sendToPlugin {type: "lists"}`) and the plugin answers with
// `sendToPropertyInspector`. Picking stores the key's settings with `setSettings`.
//
// OpenDeck loads this page in a frame and calls `connectElgatoStreamDeckSocket(port, uuid,
// registerEvent, info, actionInfo)` once it has loaded (OpenDeck: src-tauri/src/plugins/webserver.rs
// and src/components/PropertyInspectorView.svelte); the page then registers with
// `{event: registerEvent, uuid}` and sends with its `uuid` as `context`
// (src-tauri/src/events/inbound/mod.rs, `process_incoming_message_pi`).

/* exported connectElgatoStreamDeckSocket */

(function () {
  "use strict";

  const page = {
    socket: null,
    uuid: "",
    action: "",
    controller: "Keypad",
    settings: {},
    global: {},
    lists: null,
    tab: "bindings",
    query: "",
    reported: false,
  };
  const saveTimers = {};

  const $ = (id) => document.getElementById(id);

  function send(message) {
    if (page.socket && page.socket.readyState === WebSocket.OPEN) page.socket.send(JSON.stringify(message));
  }

  function toPlugin(payload) {
    send({ event: "sendToPlugin", action: page.action, context: page.uuid, payload });
  }

  function saveSettings() {
    send({ event: "setSettings", context: page.uuid, payload: page.settings });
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

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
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

  // ---------- what the key can do ----------

  /** A key is pressed; a dial is pressed and turned. */
  function usable(inputs) {
    const list = Array.isArray(inputs) ? inputs : [];
    return page.controller === "Encoder" ? list.includes("press") || list.includes("turn") : list.includes("press");
  }

  function matches(...texts) {
    if (!page.query) return true;
    const words = page.query.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = texts.filter(Boolean).join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  }

  function pickedBinding() {
    return typeof page.settings.control === "string" && typeof page.settings.profile === "string" && page.settings.control && page.settings.profile;
  }

  function pickedAction() {
    return !pickedBinding() && typeof page.settings.action === "string" && page.settings.action;
  }

  function findBinding() {
    if (!page.lists || !page.lists.ok) return null;
    for (const group of page.lists.bindings.groups) {
      for (const item of group.items) if (item.profile === page.settings.profile && item.control === page.settings.control) return { group, item };
    }
    return null;
  }

  function findAction(id) {
    if (!page.lists || !page.lists.ok) return null;
    for (const group of page.lists.actions.groups) for (const item of group.items) if (item.action === id) return { group, item };
    return null;
  }

  // ---------- the top: status and what is picked ----------

  const PROBLEMS = {
    "no-folder": "HubDeck's data folder was not found. Start HubDeck once on this computer, or set its folder at the bottom of this page, then press Refresh.",
    "not-running": "HubDeck is not running. Start it, then press Refresh.",
    timeout: "HubDeck did not answer in time. Press Refresh to ask again.",
    token: "HubDeck refused Deck Link's token: the data folder in use may belong to another HubDeck. Check the folder at the bottom of this page, then press Refresh.",
    "bad-answer": "Something that is not HubDeck answers on HubDeck's port. Restart HubDeck, then press Refresh.",
  };

  function showStatus() {
    const box = $("status");
    const lists = page.lists;
    box.replaceChildren();
    box.className = "status";
    if (!lists) {
      box.hidden = true;
      return;
    }
    if (!lists.ok) {
      box.classList.add("bad");
      box.append(PROBLEMS[lists.problem] || `Deck Link could not read HubDeck's lists: ${lists.message}`);
      if (lists.problem === "no-folder" && Array.isArray(lists.looked)) box.append(el("div", { class: "note", text: `Looked in: ${lists.looked.join(", ")}` }));
      box.hidden = false;
      return;
    }
    if (!lists.hasRun) {
      box.append("This HubDeck cannot run actions for other decks: it has no ", el("code", { text: "run" }), ". You can pick here, but presses do nothing until HubDeck is a build with ", el("code", { text: "run" }), " (see Deck Link's README).");
      box.hidden = false;
      return;
    }
    box.hidden = true;
  }

  function showPicked() {
    const box = $("picked");
    box.replaceChildren();
    const s = page.settings;
    if (pickedBinding()) {
      const found = findBinding();
      if (found) {
        const where = [found.group.title, found.group.place, found.item.name].filter(Boolean).join(" › ");
        box.append(`${found.item.label} `, el("span", { class: "note", text: `(${where})` }));
        if (found.item.onlyOnDeck) box.append(el("div", { class: "note warn", text: "Runs only while this profile is on HubDeck's deck." }));
      } else {
        box.append(`${s.label || s.control} `, el("span", { class: "note", text: `(${s.control})` }));
        if (page.lists && page.lists.ok) box.append(el("div", { class: "gone", text: "Not found in HubDeck any more: pick it again." }));
      }
    } else if (pickedAction()) {
      const found = findAction(s.action);
      box.append(`${found ? found.item.name : s.label || s.action} `, el("span", { class: "note", text: `(${found ? found.group.title : s.action})` }));
      if (page.lists && page.lists.ok && !found) box.append(el("div", { class: "gone", text: "HubDeck has no such action any more (a plugin removed?)." }));
    } else {
      box.textContent = "Nothing yet: pick it below.";
    }
  }

  // ---------- the list ----------

  function itemRow(attrs, name, what, extra) {
    const row = el(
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
      el("span", { class: "name", text: name }),
      el("span", { class: "what" }, what, extra),
    );
    return row;
  }

  function showList() {
    const list = $("list");
    const note = $("hidden-note");
    list.replaceChildren();
    note.textContent = "";
    const lists = page.lists;
    if (!lists) {
      list.append(el("div", { class: "empty", text: "Asking HubDeck…" }));
      return;
    }
    if (!lists.ok) {
      list.append(el("div", { class: "empty", text: "No lists while HubDeck can't be reached." }));
      return;
    }
    let shown = 0;
    let selectedRow = null;
    if (page.tab === "bindings") {
      for (const group of lists.bindings.groups) {
        const items = group.items.filter((i) => usable(i.inputs) && matches(i.label, i.name, i.action, i.control, group.title, group.place));
        if (!items.length) continue;
        list.append(
          el(
            "div",
            { class: "group", title: [group.title, group.place].filter(Boolean).join(" · ") },
            group.title,
            group.place ? el("span", { class: "place", text: ` · ${group.place}` }) : null,
            group.active ? el("span", { class: "tag", text: "on the deck" }) : null,
          ),
        );
        for (const item of items) {
          const selected = page.settings.profile === item.profile && page.settings.control === item.control;
          const row = itemRow(
            { selected, title: `${item.control}: ${item.action}`, onpick: () => pickBinding(item) },
            item.name,
            item.label,
            item.label !== item.action ? el("small", { text: item.action }) : null,
          );
          if (item.onlyOnDeck) row.querySelector(".what").append(el("small", { class: "warn", text: "only on HubDeck's deck" }));
          list.append(row);
          if (selected) selectedRow = row;
          shown++;
        }
      }
      const h = lists.bindings.hidden || {};
      const parts = [];
      if (h.nothing) parts.push(`${h.nothing} control${h.nothing === 1 ? "" : "s"} that run nothing`);
      if (h.unknown) parts.push(`${h.unknown} whose action HubDeck doesn't have (a plugin not installed?)`);
      if (h.drafts) parts.push(`${h.drafts} draft profile${h.drafts === 1 ? "" : "s"}`);
      note.textContent = parts.length ? `Not listed: ${parts.join(", ")}.` : "";
    } else {
      for (const group of lists.actions.groups) {
        const items = group.items.filter((i) => usable(i.inputs) && matches(i.name, i.description, i.action, group.title));
        if (!items.length) continue;
        list.append(el("div", { class: "group" }, group.title, group.plugin ? el("span", { class: "tag", text: "plugin" }) : null));
        for (const item of items) {
          const selected = pickedAction() && page.settings.action === item.action;
          const row = itemRow({ selected, title: item.description || item.action, onpick: () => pickAction(item) }, item.name, el("small", { text: item.description }));
          list.append(row);
          if (selected) selectedRow = row;
          shown++;
        }
      }
      note.textContent = lists.actions.hidden ? "Not listed: timers, clocks and pomodoros, which HubDeck runs only on its own deck." : "";
    }
    if (!shown) list.append(el("div", { class: "empty", text: page.query ? "Nothing matches." : page.tab === "bindings" ? "No controls are set in HubDeck's profiles." : "HubDeck lists no actions." }));
    if (selectedRow && !page.scrolled) {
      page.scrolled = true;
      // only the list scrolls: scrollIntoView would also scroll the page itself in OpenDeck's
      // short panel and hide the search and tabs above the list
      const top = selectedRow.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
      if (top + selectedRow.offsetHeight > list.clientHeight) list.scrollTop = Math.max(0, top - list.clientHeight / 3);
    }
  }

  // ---------- picking ----------

  function pickBinding(item) {
    page.settings = { profile: item.profile, control: item.control, label: item.label, inputs: item.inputs };
    saveSettings();
    render();
  }

  function pickAction(item) {
    const params = {};
    for (const p of item.params) if (p && typeof p.key === "string") params[p.key] = p.default === undefined ? "" : p.default;
    page.settings = { action: item.action, params, label: item.name, inputs: item.inputs };
    saveSettings();
    render();
  }

  // ---------- the action's settings ----------

  const TEXT_HINTS = {
    target: "A file, a folder, a program or a URL",
    hotkey: "e.g. Ctrl+Shift+F13",
    app: "A program's name, e.g. spotify",
  };

  function shownNow(param, params) {
    if (!Array.isArray(param.when) || param.when.length < 2) return true;
    const [other, values] = param.when;
    return Array.isArray(values) && values.map(String).includes(String(params[other] ?? ""));
  }

  function setParam(key, value, later) {
    page.settings = { ...page.settings, params: { ...(page.settings.params || {}), [key]: value } };
    clearTimeout(saveTimers[key]);
    if (later) saveTimers[key] = setTimeout(saveSettings, 400);
    else saveSettings();
    refreshVisibility();
  }

  function finite(n) {
    return typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e15;
  }

  /** One param's field: a form field for the types HubDeck's plugins use and profiles and pages; JSON for the others. */
  function field(param, value) {
    const id = `param-${param.key}`;
    const type = param.type;
    if (type === "select") {
      const options = Array.isArray(param.options) ? param.options : [];
      const select = el("select", { id, onchange: () => setParam(param.key, select.value) });
      for (const [v, label] of options) select.append(el("option", { value: v, text: label }));
      if (!options.some(([v]) => String(v) === String(value))) select.append(el("option", { value: String(value ?? ""), text: String(value ?? "") }));
      select.value = String(value ?? "");
      return select;
    }
    if (type === "number") {
      const input = el("input", { id, type: "number", min: finite(param.min) ? param.min : null, max: finite(param.max) ? param.max : null, step: finite(param.step) ? param.step : "any" });
      input.value = value ?? "";
      input.addEventListener("change", () => {
        const n = Number(input.value);
        if (input.value !== "" && Number.isFinite(n)) setParam(param.key, n);
      });
      return input;
    }
    if (type === "text" && param.multiline) {
      const area = el("textarea", { id, rows: "3" });
      area.value = value ?? "";
      area.addEventListener("input", () => setParam(param.key, area.value, true));
      return area;
    }
    if (type === "text" || type === "target" || type === "hotkey" || type === "app") {
      const input = el("input", { id, type: "text", placeholder: TEXT_HINTS[type] || null, spellcheck: "false" });
      input.value = value ?? "";
      input.addEventListener("input", () => setParam(param.key, input.value, true));
      return input;
    }
    if (type === "profile" || type === "page") {
      const select = el("select", { id, onchange: () => setParam(param.key, select.value) });
      const choices = (page.lists && page.lists.ok && page.lists.choices) || { profiles: [], pages: [] };
      if (type === "profile") {
        select.append(el("option", { value: "", text: "—" }));
        for (const p of choices.profiles) select.append(el("option", { value: p.id, text: p.name }));
      } else {
        select.append(el("option", { value: "", text: "The main page" }));
        for (const p of choices.pages) select.append(el("option", { value: p.id, text: `${p.name} (${p.profile})` }));
      }
      if (![...select.options].some((o) => o.value === String(value ?? ""))) select.append(el("option", { value: String(value ?? ""), text: String(value ?? "") }));
      select.value = String(value ?? "");
      return select;
    }
    // anything else (lists of steps, devices, names a service knows...): its value as JSON
    const area = el("textarea", { id, class: "json", rows: "2", spellcheck: "false" });
    area.value = JSON.stringify(value === undefined ? null : value);
    area.addEventListener("input", () => {
      try {
        const parsed = JSON.parse(area.value);
        area.classList.remove("invalid");
        setParam(param.key, parsed, true);
      } catch (e) {
        area.classList.add("invalid");
      }
    });
    return area;
  }

  function refreshVisibility() {
    const form = $("form");
    const params = page.settings.params || {};
    for (const row of form.querySelectorAll("[data-param]")) {
      const param = row.paramDef;
      row.hidden = !shownNow(param, params);
    }
  }

  function showForm() {
    const form = $("form");
    form.replaceChildren();
    if (!pickedAction()) {
      form.hidden = true;
      return;
    }
    const found = findAction(page.settings.action);
    const params = page.settings.params || {};
    if (!found) {
      if (!page.lists || !page.lists.ok) {
        form.hidden = true;
        return;
      }
    }
    const defs = found ? found.item.params : [];
    form.append(el("h2", { text: found ? `${found.item.name}: its settings` : "Its settings" }));
    if (found && !defs.length) form.append(el("div", { class: "note", text: "This action has no settings." }));
    for (const param of defs) {
      if (!param || typeof param.key !== "string") continue;
      const known = ["select", "number", "text", "target", "hotkey", "app", "profile", "page"].includes(param.type);
      const label = known ? param.label : `${param.label} (as JSON)`;
      const row = el("div", { class: "item-row", "data-param": param.key }, el("label", { class: "row-label", for: `param-${param.key}`, text: label }), el("div", { class: "row-value" }, field(param, params[param.key]), param.help ? el("div", { class: "help", text: param.help }) : null));
      row.paramDef = param;
      form.append(row);
    }
    form.hidden = false;
    refreshVisibility();
  }

  // ---------- the whole page ----------

  function render() {
    showStatus();
    showPicked();
    for (const tab of ["bindings", "actions"]) $(`tab-${tab}`).setAttribute("aria-selected", page.tab === tab ? "true" : "false");
    showList();
    showForm();
    const lists = page.lists;
    $("folder-note").textContent = lists && lists.ok && lists.folder ? `In use: ${lists.folder}` : "Leave empty to look in the usual place (~/.local/share/dev.hubdeck.app on Linux).";
  }

  function askLists(fresh) {
    toPlugin({ type: "lists", fresh: Boolean(fresh) });
  }

  function onMessage(event) {
    let m;
    try {
      m = JSON.parse(event.data);
    } catch (e) {
      return;
    }
    if (m.event === "sendToPropertyInspector" && m.payload && m.payload.type === "lists") {
      page.lists = m.payload;
      render();
      if (!page.reported && page.lists.ok) {
        page.reported = true;
        const count = (groups) => groups.reduce((n, g) => n + g.items.length, 0);
        toPlugin({ type: "pageShown", bindings: count(page.lists.bindings.groups), actions: count(page.lists.actions.groups) });
      }
    } else if (m.event === "didReceiveSettings" && m.context === page.uuid) {
      page.settings = (m.payload && m.payload.settings) || {};
      render();
    } else if (m.event === "didReceiveGlobalSettings") {
      page.global = (m.payload && m.payload.settings) || {};
      $("folder").value = typeof page.global.hubdeckFolder === "string" ? page.global.hubdeckFolder : "";
    }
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
    page.tab = pickedAction() ? "actions" : "bindings";

    $("search").addEventListener("input", () => {
      page.query = $("search").value.trim();
      showList();
    });
    $("refresh").addEventListener("click", () => {
      page.lists = null;
      render();
      askLists(true);
    });
    for (const tab of ["bindings", "actions"]) {
      $(`tab-${tab}`).addEventListener("click", () => {
        page.tab = tab;
        page.scrolled = false;
        render();
      });
    }
    $("folder-save").addEventListener("click", () => {
      page.global = { ...page.global, hubdeckFolder: $("folder").value.trim() };
      send({ event: "setGlobalSettings", context: page.uuid, payload: page.global });
      page.lists = null;
      render();
      askLists(true);
    });
    render();

    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    page.socket = socket;
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ event: registerEvent, uuid }));
      send({ event: "getGlobalSettings", context: uuid });
      askLists(false);
    });
    socket.addEventListener("message", onMessage);
  }

  /** Called by OpenDeck (and the Stream Deck software) once the page has loaded. */
  window.connectElgatoStreamDeckSocket = function (port, uuid, registerEvent, info, actionInfo) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => start(port, uuid, registerEvent, actionInfo));
    else start(port, uuid, registerEvent, actionInfo);
  };
})();
