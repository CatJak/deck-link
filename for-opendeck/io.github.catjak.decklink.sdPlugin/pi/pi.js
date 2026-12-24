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
    /** the row of the list the keyboard was last on (its `rowId`): Tab comes back to it */
    row: null,
    reported: false,
    /** HubDeck's programs, games and playlists, which come a moment after the lists */
    more: null,
    /** the "Pick…" lists of the form shown, to fill again when `more` comes */
    pickers: [],
    /** pictures being given to HubDeck: request id -> what to do with the answer */
    pictures: {},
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
    "no-folder": "HubDeck's data folder was not found. Start HubDeck once on this computer, or set its folder at the bottom of this page. This page asks again by itself.",
    "not-running": "HubDeck is not running. Start it: this page notices by itself.",
    timeout: "HubDeck did not answer in time. This page asks again by itself.",
    token: "HubDeck refused Deck Link's token: the data folder in use may belong to another HubDeck. Check the folder at the bottom of this page.",
    "bad-answer": "Something that is not HubDeck answers on HubDeck's port. Restart HubDeck.",
  };
  // the switch as HubDeck's window names it, and where it is (lib/hubdeck.mjs, RUN_SWITCH)
  const RUN_SWITCH = "Let other programs run your controls and actions";
  const RUN_SWITCH_PLACE = "Settings > Plugins, under Advanced";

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
    if (lists.run === "off") {
      box.classList.add("bad");
      box.append("HubDeck does not let other programs run anything yet, so a press of this key does nothing. In HubDeck, open ", el("b", { text: RUN_SWITCH_PLACE }), " and switch on ", el("b", { text: `"${RUN_SWITCH}"` }), ". Nothing has to be restarted: this page notices by itself.");
      box.hidden = false;
      return;
    }
    if (lists.run === "none" || lists.hasRun === false) {
      box.append("This HubDeck is too old to run anything for other decks: it has no ", el("code", { text: "run" }), ". You can pick here, but presses do nothing until HubDeck is a build with ", el("code", { text: "run" }), " (see Deck Link's README).");
      box.hidden = false;
      return;
    }
    box.hidden = true;
  }

  /** While something is in the way, ask again now and then, so that the page recovers by itself. */
  function watch() {
    const lists = page.lists;
    if (!lists || document.hidden) return;
    if (!lists.ok) askLists(false);
    else if (lists.run === "off") toPlugin({ type: "run" });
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
      if (found && (found.item.fields || []).length) {
        // the settings stand under the lists, out of sight in a short panel: one click goes there
        // (the page's own scroll: scrollIntoView would move the app's window around it too)
        box.append(" ", el("button", { type: "button", class: "to-form", text: "Its settings ↓", onclick: () => window.scrollTo({ top: $("form").offsetTop - 6, behavior: "smooth" }) }));
      }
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
        tabindex: "-1",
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
    row.rowId = attrs.id;
    row.addEventListener("focus", () => stopAt(row));
    return row;
  }

  /** The whole list is one stop for Tab, at this row; the arrow keys go on from there (`moveInList`). */
  function stopAt(row) {
    for (const other of $("list").querySelectorAll(".item")) other.tabIndex = -1;
    row.tabIndex = 0;
    page.row = row.rowId;
  }

  function moveInList(e) {
    const list = $("list");
    const rows = [...list.querySelectorAll(".item")];
    const at = rows.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (at < 0 || to === undefined || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const row = rows[Math.max(0, Math.min(rows.length - 1, to))];
    // clear of the group's heading, which stays at the top of the list and would cover it
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
    const heading = list.querySelector(".group").offsetHeight;
    if (top < heading) list.scrollTop += top - heading;
    else if (top + row.offsetHeight > list.clientHeight) list.scrollTop += top + row.offsetHeight - list.clientHeight;
    row.focus();
  }

  function showList() {
    const list = $("list");
    const note = $("hidden-note");
    const focused = list.contains(document.activeElement);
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
            { id: `${item.profile} ${item.control}`, selected, title: `${item.control}: ${item.action}`, onpick: () => pickBinding(item) },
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
      if (h.nothing) parts.push(h.nothing === 1 ? "1 control that runs nothing" : `${h.nothing} controls that run nothing`);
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
          const row = itemRow({ id: item.action, selected, title: item.description || item.action, onpick: () => pickAction(item) }, item.name, el("small", { text: item.description }));
          list.append(row);
          if (selected) selectedRow = row;
          shown++;
        }
      }
      note.textContent = lists.actions.hidden ? "Not listed: timers, clocks and pomodoros, which HubDeck runs only on its own deck." : "";
    }
    if (!shown) list.append(el("div", { class: "empty", text: page.query ? "Nothing matches." : page.tab === "bindings" ? "No controls are set in HubDeck's profiles." : "HubDeck lists no actions." }));
    const rows = [...list.querySelectorAll(".item")];
    const stop = rows.find((r) => r.rowId === page.row) || selectedRow || rows[0];
    if (stop) {
      stop.tabIndex = 0;
      // the rows are new ones after a pick: the keyboard stays where it was
      if (focused) stop.focus({ preventScroll: true });
    }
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
  //
  // Every setting comes with its field already worked out by the plugin (`fields` of an action in
  // the lists; lib/hubdeck-fields.mjs says what each means). The page only draws them.

  /** The largest picture sent through OpenDeck to the plugin (lib/action.mjs, MAX_PICTURE_FROM_PAGE). */
  const MAX_PICTURE = 8 * 1024 * 1024;

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function shownNow(field, params) {
    if (field.needs && !String(params[field.needs] ?? "").trim()) return false;
    if (!Array.isArray(field.when)) return true;
    return field.when[1].includes(String(params[field.when[0]] ?? ""));
  }

  /** What a field picks from, as `{value, label}`. */
  function listOf(from) {
    const choices = (page.lists && page.lists.ok && page.lists.choices) || {};
    const plain = (list) => (Array.isArray(list) ? list : []).map((v) => ({ value: String(v), label: String(v) }));
    if (from === "profiles") return (choices.profiles || []).map((p) => ({ value: p.id, label: p.name }));
    if (from === "pages") return (choices.pages || []).map((p) => ({ value: p.id, label: `${p.name} (${p.profile})` }));
    if (from === "specialKeys") return plain(choices.specialKeys);
    if (typeof from === "string" && from.startsWith("used:")) return plain((choices.used || {})[from.slice(5)]);
    if (from === "programs" || from === "apps" || from === "games" || from === "playlists") return (page.more && Array.isArray(page.more[from]) ? page.more[from] : []).map((i) => ({ value: String(i.value), label: String(i.label) }));
    return [];
  }

  function defaultsOf(item) {
    const params = {};
    for (const p of (item && item.params) || []) if (p && typeof p.key === "string") params[p.key] = p.default === undefined ? "" : clone(p.default);
    return params;
  }

  function setParam(key, value, later) {
    page.settings = { ...page.settings, params: { ...(page.settings.params || {}), [key]: value } };
    clearTimeout(saveTimers[key]);
    if (later) saveTimers[key] = setTimeout(saveSettings, 400);
    else saveSettings();
  }

  /** A list to pick from; a stored value the list does not have stays, so nothing is lost. */
  function choiceField(id, options, value, set, empty) {
    const select = el("select", { id, onchange: () => set(select.value) });
    if (empty != null) select.append(el("option", { value: "", text: empty }));
    for (const o of options) select.append(el("option", { value: o.value, text: o.label }));
    const now = String(value ?? "");
    if (![...select.options].some((o) => o.value === now)) select.append(el("option", { value: now, text: now }));
    select.value = now;
    return select;
  }

  /** "Pick…" beside a typed field: fills it from a list; hidden while the list is empty. Lists that come later fill it then. */
  function pickFor(input, from, set, label) {
    const select = el("select", { class: "pick", "aria-label": label });
    const fill = () => {
      const items = listOf(from);
      select.replaceChildren(el("option", { value: "", text: label }));
      for (const i of items) select.append(el("option", { value: i.value, text: i.label }));
      select.hidden = !items.length;
      select.value = "";
    };
    select.addEventListener("change", () => {
      if (!select.value) return;
      input.value = select.value;
      set(select.value);
      select.value = "";
    });
    fill();
    page.pickers.push({ node: select, fill });
    return select;
  }

  /**
   * Spotify's playlists come only once a field for them is seen (not in the page of a key that is
   * not shown, which OpenDeck loads as well): asking for them holds HubDeck up (lib/action.mjs).
   */
  function askPlaylistsOnceSeen(node) {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      toPlugin({ type: "playlists" });
    });
    observer.observe(node);
  }

  function textField(id, field, value, set) {
    const input = el("input", { id, type: "text", spellcheck: "false", autocomplete: "off" });
    input.value = value == null ? "" : String(value);
    input.addEventListener("input", () => set(input.value, true));
    const line = el("div", { class: "with-pick" }, input);
    if (field.color) {
      const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : "#808080");
      const color = el("input", { type: "color", class: "color", "aria-label": `${field.label}: pick a colour` });
      color.value = hex(input.value);
      color.addEventListener("input", () => {
        input.value = color.value;
        set(color.value, true);
      });
      input.addEventListener("input", () => (color.value = hex(input.value)));
      line.append(color);
    }
    if (field.from) line.append(pickFor(input, field.from, (v) => set(v), "Pick…"));
    if (field.from === "playlists") askPlaylistsOnceSeen(input);
    return line;
  }

  /** The name HubDeck takes for a pressed key (HubDeck: engine/hotkey.rs, `parse`), or null for a key it has no name for. */
  function hotkeyName(e) {
    const k = e.key;
    if (k === "Control" || k === "Shift" || k === "Alt" || k === "Meta" || k === "OS" || k === "AltGraph") return null;
    const named = { " ": "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Esc: "Escape" };
    if (named[k]) return named[k];
    if (k.length === 1) return /[a-z0-9]/i.test(k) ? k.toUpperCase() : null;
    return /^(F([1-9]|1[0-9]|2[0-4])|Escape|Enter|Tab|Backspace|Delete|Home|End|PageUp|PageDown|Insert|CapsLock|NumLock|ScrollLock|Pause|PrintScreen)$/.test(k) ? k : null;
  }

  function hotkeyField(id, field, value, set) {
    const input = el("input", { id, type: "text", spellcheck: "false", autocomplete: "off" });
    input.value = value == null ? "" : String(value);
    const record = el("button", { type: "button", text: "Record", title: "Then press the keys" });
    let recording = false;
    const stop = () => {
      recording = false;
      record.textContent = "Record";
      input.placeholder = "";
    };
    record.addEventListener("click", () => {
      recording = !recording;
      record.textContent = recording ? "Stop" : "Record";
      input.placeholder = recording ? "Press the keys…" : "";
      if (recording) input.focus();
    });
    input.addEventListener("keydown", (e) => {
      if (!recording) return;
      e.preventDefault();
      const key = hotkeyName(e);
      if (!key) return;
      const keys = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Win", key].filter(Boolean).join("+");
      input.value = keys;
      set(keys);
      stop();
    });
    input.addEventListener("blur", () => setTimeout(() => recording && document.activeElement !== record && stop(), 0));
    input.addEventListener("input", () => set(input.value, true));
    return el("div", { class: "with-pick" }, input, record, pickFor(input, field.from, (v) => set(v), "Special key…"));
  }

  /** Typed, never shown again: the page does not put the stored value back into the field. */
  function secretField(id, value, set) {
    const has = () => Boolean(String(value ?? ""));
    const input = el("input", { id, type: "password", autocomplete: "off", spellcheck: "false", placeholder: has() ? "Set (not shown)" : "Not set" });
    const clear = el("button", { type: "button", text: "Clear" });
    clear.hidden = !has();
    input.addEventListener("input", () => {
      if (!input.value) return;
      value = input.value;
      set(input.value, true);
      clear.hidden = false;
    });
    clear.addEventListener("click", () => {
      value = "";
      input.value = "";
      input.placeholder = "Not set";
      clear.hidden = true;
      set("");
    });
    return el("div", { class: "with-pick" }, input, clear);
  }

  function pictureField(id, value, set) {
    const input = el("input", { id, type: "text", spellcheck: "false", autocomplete: "off", placeholder: "None" });
    input.value = value == null ? "" : String(value);
    const file = el("input", { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp,image/svg+xml,.png,.jpg,.jpeg,.gif,.webp,.svg", hidden: true });
    const choose = el("button", { type: "button", text: "Choose a picture…" });
    const remove = el("button", { type: "button", text: "Remove" });
    const said = el("div", { class: "hint" });
    remove.hidden = !input.value;
    input.addEventListener("input", () => {
      remove.hidden = !input.value;
      set(input.value, true);
    });
    choose.addEventListener("click", () => file.click());
    remove.addEventListener("click", () => {
      input.value = "";
      remove.hidden = true;
      set("");
    });
    file.addEventListener("change", () => {
      const picked = file.files && file.files[0];
      file.value = "";
      if (!picked) return;
      if (picked.size > MAX_PICTURE) {
        said.textContent = `${picked.name} is larger than ${MAX_PICTURE / 1048576} MB; set a larger picture in HubDeck's own window.`;
        return;
      }
      const svg = /\.svg$/i.test(picked.name) || picked.type === "image/svg+xml";
      const reader = new FileReader();
      reader.onerror = () => (said.textContent = `${picked.name} could not be read.`);
      reader.onload = () => {
        const requestId = `p${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
        said.textContent = `Giving ${picked.name} to HubDeck…`;
        page.pictures[requestId] = (answer) => {
          if (!answer.ok) {
            said.textContent = `HubDeck did not take ${picked.name}: ${answer.message}`;
            return;
          }
          input.value = answer.name;
          remove.hidden = false;
          said.textContent = `HubDeck keeps ${picked.name} as ${answer.name}.`;
          set(answer.name);
        };
        toPlugin(svg ? { type: "picture", id: requestId, svg: String(reader.result) } : { type: "picture", id: requestId, base64: String(reader.result).split("base64,").pop() });
      };
      if (svg) reader.readAsText(picked);
      else reader.readAsDataURL(picked);
    });
    return el("div", {}, el("div", { class: "with-pick" }, input, choose, remove, file), said);
  }

  function numberInput(id, min, max, step, value, set) {
    const input = el("input", { id, type: "number", min, max, step: step == null ? "any" : step });
    input.value = value ?? "";
    input.addEventListener("change", () => {
      const n = Number(input.value);
      if (input.value !== "" && Number.isFinite(n)) set(n);
    });
    return input;
  }

  /** Numbers side by side, kept as one object. */
  function fitField(id, field, value, set) {
    const now = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
    const box = el("div", { class: "parts" });
    (field.parts || []).forEach(([key, label, min, max, step], i) => {
      const input = numberInput(i ? `${id}-${key}` : id, min, max, step, now[key], (n) => {
        now[key] = Math.max(min, Math.min(max, n));
        set({ ...now });
      });
      box.append(el("label", { class: "part" }, el("span", { text: label }), input));
    });
    return box;
  }

  /** The value as JSON, for a kind of setting this page has no field for. */
  function jsonField(id, value, set) {
    const area = el("textarea", { id, class: "json", rows: "3", spellcheck: "false" });
    area.value = JSON.stringify(value === undefined ? null : value, null, 1);
    area.addEventListener("input", () => {
      try {
        const parsed = JSON.parse(area.value);
        area.classList.remove("invalid");
        set(parsed, true);
      } catch (e) {
        area.classList.add("invalid");
      }
    });
    return area;
  }

  /**
   * The steps of a multi action (`{action, params, delay, when}`) or the modes of a dial
   * (`{label, action, params}`): each with the settings of its own action. What else a step or a
   * mode holds is kept as it is.
   */
  function nestedField(id, field, value, set, depth) {
    const steps = field.widget === "steps";
    const items = Array.isArray(value) ? clone(value).filter((i) => i && typeof i === "object") : [];
    const actions = ((page.lists && page.lists.ok && page.lists.choices && page.lists.choices[steps ? "steps" : "modes"]) || []).filter((a) => findAction(a.action));
    const box = el("div", { class: "nested", id });
    const commit = (later) => set(clone(items), later);
    const noun = steps ? "step" : "mode";

    const draw = () => {
      box.replaceChildren();
      items.forEach((item, i) => {
        if (!item.params || typeof item.params !== "object" || Array.isArray(item.params)) item.params = {};
        const found = findAction(item.action);
        const action = choiceField(null, actions.map((a) => ({ value: a.action, label: a.label })), item.action, (id2) => {
          const next = findAction(id2);
          item.action = id2;
          item.params = defaultsOf(next && next.item);
          if (!steps && next && (!item.label || (found && item.label === found.item.name))) item.label = next.item.name;
          commit();
          draw();
        });
        action.setAttribute("aria-label", `The action of ${noun} ${i + 1}`);
        const tool = (text, title, disabled, onclick) => el("button", { type: "button", class: "mini", text, title, "aria-label": `${title} (${noun} ${i + 1})`, disabled, onclick });
        const move = (by) => {
          items.splice(i + by, 0, items.splice(i, 1)[0]);
          commit();
          draw();
        };
        const head = el(
          "div",
          { class: "nested-head" },
          el("span", { class: "n", text: String(i + 1) }),
          action,
          steps ? tool("↑", "Move up", i === 0, () => move(-1)) : null,
          steps ? tool("↓", "Move down", i === items.length - 1, () => move(1)) : null,
          tool("✕", "Remove", false, () => {
            items.splice(i, 1);
            commit();
            draw();
          }),
        );
        const body = el("div", { class: "nested-body" });
        if (steps) {
          const wait = numberInput(null, 0, 10000, 50, Number(item.delay) || 0, (n) => {
            item.delay = Math.max(0, Math.min(10000, Math.round(n)));
            commit();
          });
          const when = choiceField(null, (field.conditions || [["", "Always"]]).map(([v, label]) => ({ value: v, label })), item.when || "", (v) => {
            if (v) item.when = v;
            else delete item.when;
            commit();
          });
          body.append(fieldRowOf("Wait first (ms)", wait), fieldRowOf("Runs", when));
        } else {
          const name = el("input", { type: "text", spellcheck: "false" });
          name.value = typeof item.label === "string" ? item.label : "";
          name.addEventListener("input", () => {
            item.label = name.value;
            commit(true);
          });
          body.append(fieldRowOf("Name", name));
        }
        if (found && depth < 2) {
          const inner = found.item.fields.filter((f) => f.widget !== field.widget && f.widget !== "steps" && f.widget !== "modes");
          const refresh = buildFields(
            body,
            inner,
            () => item.params,
            (key, v, later) => {
              item.params = { ...item.params, [key]: v };
              commit(later);
              refresh();
            },
            depth + 1,
            `${id}-${i}`,
          );
        } else if (!found) {
          body.append(el("div", { class: "hint", text: `HubDeck has no action ${item.action} (a plugin removed?).` }));
        }
        box.append(el("div", { class: "nested-item" }, head, body));
      });
      if (!items.length) box.append(el("div", { class: "hint", text: steps ? "No steps yet: this runs nothing." : "No modes yet: this turns nothing." }));
      const add = el("button", { type: "button", class: "add", text: steps ? "Add a step" : "Add a mode" });
      add.disabled = !actions.length;
      add.addEventListener("click", () => {
        const first = actions.find((a) => a.action === (steps ? "core.hotkey" : "core.volume")) || actions[0];
        const found = findAction(first.action);
        items.push(steps ? { action: first.action, params: defaultsOf(found.item), delay: items.length ? 100 : 0 } : { label: found.item.name, action: first.action, params: defaultsOf(found.item) });
        commit();
        draw();
      });
      box.append(add);
    };
    draw();
    return box;
  }

  function fieldRowOf(label, control, id) {
    return el("div", { class: "item-row" }, el("label", { class: "row-label", for: id || null, text: label }), el("div", { class: "row-value" }, control));
  }

  /** One setting: its label, its field, a line on what to type and HubDeck's own help. */
  function fieldRow(field, value, set, depth, idPrefix) {
    const id = `${idPrefix}-${field.key}`;
    let control;
    let wide = false;
    if (field.widget === "choice") {
      const options = field.from ? listOf(field.from) : (field.options || []).map(([v, label]) => ({ value: v, label }));
      control = choiceField(id, options, value, (v) => set(v), field.from ? field.empty : null);
    } else if (field.widget === "number") control = numberInput(id, field.min, field.max, field.step, value, (n) => set(n));
    else if (field.widget === "lines") {
      control = el("textarea", { id, rows: "3" });
      control.value = value == null ? "" : String(value);
      control.addEventListener("input", () => set(control.value, true));
    } else if (field.widget === "text") control = textField(id, field, value, set);
    else if (field.widget === "hotkey") control = hotkeyField(id, field, value, set);
    else if (field.widget === "secret") control = secretField(id, value, set);
    else if (field.widget === "picture") control = pictureField(id, value, set);
    else if (field.widget === "fit") control = fitField(id, field, value, set);
    else if (field.widget === "steps" || field.widget === "modes") {
      control = nestedField(id, field, value, set, depth);
      wide = true;
    } else control = jsonField(id, value, set);
    const row = el(
      "div",
      { class: wide ? "item-row wide" : "item-row", "data-param": field.key },
      el("label", { class: "row-label", for: id, text: field.widget === "json" ? `${field.label} (as JSON)` : field.label }),
      el("div", { class: "row-value" }, control, field.hint ? el("div", { class: "hint", text: field.hint }) : null, field.help ? el("div", { class: "help", text: field.help }) : null),
    );
    row.fieldDef = field;
    return row;
  }

  /** Draws `fields` into `container`; returns what hides and shows them as the settings change. */
  function buildFields(container, fields, params, set, depth, idPrefix) {
    const rows = [];
    for (const field of fields) {
      const row = fieldRow(field, params()[field.key], (value, later) => set(field.key, value, later), depth, idPrefix);
      rows.push(row);
      container.append(row);
    }
    const refresh = () => {
      for (const row of rows) row.hidden = !shownNow(row.fieldDef, params() || {});
    };
    refresh();
    return refresh;
  }

  function showForm() {
    const form = $("form");
    form.replaceChildren();
    page.pickers = [];
    if (!pickedAction()) {
      form.hidden = true;
      return;
    }
    const found = findAction(page.settings.action);
    if (!found) {
      if (!page.lists || !page.lists.ok) {
        form.hidden = true;
        return;
      }
    }
    const fields = found ? found.item.fields || [] : [];
    form.append(el("h2", { text: found ? `${found.item.name}: its settings` : "Its settings" }));
    if (found && !fields.length) form.append(el("div", { class: "note", text: "This action has no settings." }));
    const refresh = buildFields(
      form,
      fields,
      () => page.settings.params || {},
      (key, value, later) => {
        setParam(key, value, later);
        refresh();
      },
      0,
      "param",
    );
    form.hidden = false;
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
    if (m.event === "sendToPropertyInspector" && m.payload && m.payload.type === "more") {
      page.more = m.payload;
      page.pickers = page.pickers.filter((p) => p.node.isConnected);
      for (const p of page.pickers) p.fill();
    } else if (m.event === "sendToPropertyInspector" && m.payload && m.payload.type === "picture") {
      const done = page.pictures[m.payload.id];
      delete page.pictures[m.payload.id];
      if (done) done(m.payload);
    } else if (m.event === "sendToPropertyInspector" && m.payload && m.payload.type === "away") {
      // a press found HubDeck gone while this page was open
      if (page.lists && page.lists.ok) askLists(false);
    } else if (m.event === "sendToPropertyInspector" && m.payload && m.payload.type === "run") {
      if (page.lists && page.lists.ok && m.payload.run && m.payload.run !== page.lists.run) {
        page.lists = { ...page.lists, run: m.payload.run, hasRun: m.payload.run !== "none" };
        showStatus();
      }
    } else if (m.event === "sendToPropertyInspector" && m.payload && m.payload.type === "lists") {
      // asked again while HubDeck was away: nothing to draw anew while it still is
      const same = page.lists && !page.lists.ok && !m.payload.ok && page.lists.problem === m.payload.problem && page.lists.message === m.payload.message;
      page.lists = m.payload;
      if (!same) render();
      if (!page.reported && page.lists.ok) {
        page.reported = true;
        const count = (groups) => groups.reduce((n, g) => n + g.items.length, 0);
        toPlugin({ type: "pageShown", bindings: count(page.lists.bindings.groups), actions: count(page.lists.actions.groups) });
      }
    } else if (m.event === "didReceiveSettings" && m.context === page.uuid) {
      const settings = (m.payload && m.payload.settings) || {};
      // what the page itself just stored comes back unchanged: the fields stay as they are
      if (JSON.stringify(settings) === JSON.stringify(page.settings)) return;
      page.settings = settings;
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
    $("list").addEventListener("keydown", moveInList);
    $("refresh").addEventListener("click", () => {
      page.lists = null;
      render();
      askLists(true);
    });
    for (const tab of ["bindings", "actions"]) {
      $(`tab-${tab}`).addEventListener("click", () => {
        page.tab = tab;
        page.row = null;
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
      // what the app holds now: the settings handed over with the page can be older (OpenDeck
      // keeps the ones it had when it drew the key)
      send({ event: "getSettings", context: uuid });
      askLists(false);
    });
    socket.addEventListener("message", onMessage);
    setInterval(watch, 4000);
  }

  /** Called by OpenDeck (and the Stream Deck software) once the page has loaded. */
  window.connectElgatoStreamDeckSocket = function (port, uuid, registerEvent, info, actionInfo) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => start(port, uuid, registerEvent, actionInfo));
    else start(port, uuid, registerEvent, actionInfo);
  };
})();
