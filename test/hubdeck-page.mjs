// The settings page of Deck Link's HubDeck plugin (pi/index.html and pi/pi.js) without a browser:
// the page's own script runs on a small stand-in for a document, with a clock the test moves and a
// socket whose other end is the test. It has only what pi.js uses, and nothing is laid out: how the
// page looks, and what a browser does with focus and scrolling, needs a real browser.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const pi = join(dirname(fileURLToPath(import.meta.url)), "..", "for-hubdeck", "io.github.catjak.decklink.for-hubdeck.sdPlugin", "pi");
const VOID = new Set(["meta", "link", "input", "br", "hr", "img", "base"]);

/** An element's own style: what is set is kept as it is, and what was set as `!important`. */
class Style {
  #important = new Set();
  setProperty(name, value, priority = "") {
    this[name.replace(/-(.)/g, (_, c) => c.toUpperCase())] = value;
    if (priority === "important") this.#important.add(name);
    else this.#important.delete(name);
  }
  getPropertyPriority(name) {
    return this.#important.has(name) ? "important" : "";
  }
}

class Element {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = tag.toUpperCase();
    this.parentNode = null;
    this.childNodes = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.style = new Style();
    this.value = "";
    this.checked = false;
    this.open = false;
    this.offsetTop = 0;
    this.offsetHeight = 20;
    this.clientHeight = 260;
    this.scrollHeight = 100;
    this.scrollWidth = 100;
    this.scrollTop = 0;
    if (tag === "iframe") {
      this.contentDocument = new Document(this);
      this.contentWindow = { innerWidth: 300, document: this.contentDocument };
    }
    const element = this;
    this.classList = {
      list: () => element.className.split(/\s+/).filter(Boolean),
      contains: (name) => this.classList.list().includes(name),
      add: (name) => this.classList.toggle(name, true),
      remove: (name) => this.classList.toggle(name, false),
      toggle(name, on = !this.contains(name)) {
        element.className = [...this.list().filter((n) => n !== name), ...(on ? [name] : [])].join(" ");
      },
    };
  }

  get children() {
    return this.childNodes.filter((n) => n instanceof Element);
  }
  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return node === this.ownerDocument.documentElement;
  }
  get className() {
    return this.getAttribute("class") ?? "";
  }
  set className(value) {
    this.setAttribute("class", value);
  }
  get id() {
    return this.getAttribute("id") ?? "";
  }
  set id(value) {
    this.setAttribute("id", value);
  }
  get title() {
    return this.getAttribute("title") ?? "";
  }
  get hidden() {
    return this.attributes.has("hidden");
  }
  set hidden(on) {
    if (on) this.setAttribute("hidden", "");
    else this.attributes.delete("hidden");
  }
  get textContent() {
    return this.childNodes.map((n) => (n instanceof Element ? n.textContent : n)).join("");
  }
  set textContent(text) {
    this.replaceChildren(String(text));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === "value") this.value = String(value);
    if (name === "checked") this.checked = true;
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node instanceof Element) {
        node.remove();
        node.parentNode = this;
      }
      this.childNodes.push(node instanceof Element ? node : String(node));
      // a frame put into the page loads
      if (node instanceof Element && node.tagName === "IFRAME" && node.srcdoc !== undefined && this.isConnected) this.ownerDocument.frameLoads?.(node);
    }
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.childNodes = this.parentNode.childNodes.filter((n) => n !== this);
    this.parentNode = null;
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  replaceWith(node) {
    const at = this.parentNode.childNodes.indexOf(this);
    node.remove();
    this.parentNode.childNodes[at] = node;
    node.parentNode = this.parentNode;
    this.parentNode = null;
  }

  /** Every element below this one, in the order of the page. */
  all() {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  /** `.class`, `tag`, `[name="value"]` and these together; no spaces. */
  querySelectorAll(selector) {
    const parts = [...selector.matchAll(/\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]|^([a-z][\w-]*)/g)];
    return this.all().filter((e) => parts.every(([, name, attribute, value, tag]) => (name ? e.classList.contains(name) : attribute ? e.attributes.has(attribute) && (value === undefined || e.getAttribute(attribute) === value) : e.tagName === tag.toUpperCase())));
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  addEventListener(type, listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  /** An event as the browser would send it, up to the document; the event, to look at `defaultPrevented`. */
  dispatch(type, props = {}) {
    const event = { type, target: this, defaultPrevented: false, preventDefault: () => (event.defaultPrevented = true), ...props };
    const bubbles = !["focus", "load", "toggle"].includes(type);
    for (let node = this; node; node = bubbles ? node.parentNode : null) for (const listener of node.listeners.get(type) ?? []) listener.call(node, event);
    return event;
  }
  click() {
    this.dispatch("click");
  }
  focus() {
    const doc = this.ownerDocument;
    if (!this.isConnected) return;
    const had = doc.activeElement === this;
    doc.focused = this;
    // for the page around it, the focus is on the frame
    if (doc.frame) doc.frame.ownerDocument.focused = doc.frame;
    if (had) return;
    this.dispatch("focus");
    this.dispatch("focusin");
  }
}

class Document {
  /** `frame`: the frame it is shown in, if any. */
  constructor(frame = null) {
    this.frame = frame;
    this.documentElement = new Element(this, "html");
    this.head = new Element(this, "head");
    this.body = new Element(this, "body");
    this.documentElement.append(this.head, this.body);
    this.readyState = "complete";
    this.hidden = false;
    this.focused = null;
  }
  get activeElement() {
    return this.focused?.isConnected ? this.focused : this.body;
  }
  createElement(tag) {
    return new Element(this, tag);
  }
  getElementById(id) {
    return this.documentElement.all().find((e) => e.id === id) ?? null;
  }
  querySelector(selector) {
    return this.documentElement.querySelector(selector);
  }
  querySelectorAll(selector) {
    return this.documentElement.querySelectorAll(selector);
  }
  addEventListener() {}

  /** The elements of a page's body, from its HTML. */
  read(html) {
    let into = this.body;
    const body = /<body>([^]*)<\/body>/.exec(html)[1];
    for (const [, close, tag, attributes, text] of body.matchAll(/<(\/?)([a-z][\w-]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g)) {
      if (text !== undefined) {
        if (text.trim()) into.append(text);
      } else if (close) into = into.parentNode;
      else {
        const element = this.createElement(tag);
        for (const [, name, value] of attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) element.setAttribute(name, value ?? "");
        into.append(element);
        if (!VOID.has(tag)) into = element;
      }
    }
    return this;
  }
}

export class SettingsPage {
  /** `settings`, `controller`: the control's, as HubDeck gives them to the page. */
  constructor({ settings = {}, controller = "Keypad" } = {}) {
    this.now = 1_000_000;
    this.timers = [];
    /** what the page sent over its socket, in order */
    this.sent = [];
    /** answers of `fetch` by address: a text (null: none) */
    this.files = new Map();
    /** what the settings pages of OpenDeck's actions were connected with, in order */
    this.connected = [];
    this.document = new Document().read(readFileSync(join(pi, "index.html"), "utf8"));
    this.document.frameLoads = (frame) => {
      frame.contentDocument.baseURI = /<base href="([^"]*)">/.exec(frame.srcdoc)?.[1] ?? "about:srcdoc";
      // a webview without windows of its own to open
      frame.contentWindow.open = () => null;
      frame.contentWindow.connectElgatoStreamDeckSocket = (...args) => this.connected.push({ frame, args });
      this.#timer(() => frame.dispatch("load"), 1);
    };
    const page = this;
    class Socket {
      static OPEN = 1;
      constructor() {
        this.readyState = 0;
        this.listeners = {};
        page.socket = this;
      }
      addEventListener(type, listener) {
        this.listeners[type] = listener;
      }
      send(text) {
        page.sent.push(JSON.parse(text));
      }
    }
    const window = {
      document: this.document,
      location: { href: "http://127.0.0.1:1/io.github.catjak.decklink.for-hubdeck/pi/index.html" },
      innerWidth: 305,
      addEventListener() {},
      WebSocket: Socket,
      URL,
      fetch: async (url) => {
        const text = this.files.get(String(url)) ?? null;
        return { ok: text !== null, status: text === null ? 404 : 200, text: async () => text, json: async () => JSON.parse(text) };
      },
      setTimeout: (run, ms = 0) => this.#timer(run, ms),
      setInterval: (run, ms) => this.#timer(run, ms, ms),
      clearTimeout: (id) => (this.timers = this.timers.filter((t) => t.id !== id)),
      clearInterval: (id) => (this.timers = this.timers.filter((t) => t.id !== id)),
      clock: () => this.now,
    };
    window.window = window;
    vm.createContext(window);
    vm.runInContext("Date.now = clock", window);
    vm.runInContext(readFileSync(join(pi, "pi.js"), "utf8"), window, { filename: "pi.js" });
    window.connectElgatoStreamDeckSocket(1, "page-token", "registerPropertyInspector", "{}", JSON.stringify({ action: "x.opendeck", context: "keys.0", payload: { settings, controller } }));
    this.socket.readyState = 1;
    this.socket.listeners.open();
  }

  #timer(run, ms, every = 0) {
    const id = (this.lastTimer = (this.lastTimer ?? 0) + 1);
    this.timers.push({ id, run, at: this.now + ms, every });
    return id;
  }

  /** Let `ms` go by, with what the page does in it. */
  async pass(ms) {
    const settle = async () => {
      for (let i = 0; i < 20; i++) await null;
    };
    const end = this.now + ms;
    await settle();
    for (;;) {
      const due = this.timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      this.now = due.at;
      if (due.every) due.at += due.every;
      else this.timers = this.timers.filter((t) => t !== due);
      due.run();
      await settle();
    }
    this.now = end;
  }

  /** The plugin sends the page something (`sendToPropertyInspector`). */
  give(payload) {
    this.socket.listeners.message({ data: JSON.stringify({ event: "sendToPropertyInspector", payload }) });
  }

  /** What the page asked the plugin since `from`, by type if given. */
  asked(type, from = 0) {
    return this.sent
      .slice(from)
      .filter((m) => m.event === "sendToPlugin" && (!type || m.payload.type === type))
      .map((m) => m.payload);
  }

  $(id) {
    return this.document.getElementById(id);
  }
  /** The rows of a list (`list` or `deck-list`), which is a document of its own. */
  rows(id = "list") {
    return this.$(id).contentDocument.querySelectorAll(".item");
  }
}

/** A `state` as lib/controls.mjs sends it: OpenDeck linked, `slot` picked for the control (null: nothing). */
export function stateOf({ app = "opendeck", linked = true, slot = null, slots = slot ? [slot] : [], last = null, ...extra } = {}) {
  const name = app === "opendeck" ? "OpenDeck" : "StreamController";
  const status = linked ? { code: "linked", level: "ok", text: `Linked to ${name}.`, more: [] } : { code: "not-running", level: "bad", text: `${name} is not running. Start it, then press Refresh.`, more: [] };
  const settings = slot ? { ...(app === "opendeck" ? {} : { app }), control: slot.control, index: slot.index, action: slot.action, name: slot.name } : {};
  const summary = (id) => ({ id, name, linked: linked && id === app, code: linked && id === app ? "linked" : "not-running", installed: id === app });
  return {
    type: "state",
    app,
    version: "0.4.1",
    linked,
    status,
    chain: [],
    place: linked,
    deck: { id: "vd-hubdeck", keys: 24, dials: 4, columns: 8, name: "HubDeck (Deck Link)" },
    slots,
    slotsKnown: linked,
    apps: { opendeck: summary("opendeck"), streamcontroller: summary("streamcontroller") },
    control: {
      context: "keys.0",
      controller: "Keypad",
      settings,
      standing: slot ? (linked ? { code: "ok", text: `Runs "${slot.name}".` } : { code: "away", text: `${name} is not linked.` }) : { code: "nothing", text: "Nothing picked yet." },
      slot,
      last,
    },
    ...extra,
  };
}

/** The app's lists as its plugin answers them: `set` names of keys of another deck, `any` names of actions. */
export function listsOf({ app = "opendeck", set = [], any = [] } = {}) {
  return {
    type: "lists",
    app,
    ok: true,
    images: [],
    set: { groups: [{ device: "sd-TEST", title: "Test deck", place: "Default", shown: true, connected: true, items: set.map((name, position) => ({ device: "sd-TEST", profile: "Default", controller: "Keypad", position, action: `a.${name}`, name, title: "", plugin: "Stand-in", summary: "", where: `Key ${position + 1}`, image: null })) }], hidden: { own: 0, unreadable: 0 } },
    any: { groups: [{ title: "Home", plugin: "Stand-in", items: any.map((name) => ({ plugin: "stand-in.sdPlugin", action: `a.${name}`, name, tooltip: "", controllers: ["Keypad"], image: null })) }] },
  };
}
