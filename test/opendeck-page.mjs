// The settings page of Deck Link's OpenDeck plugin (pi/index.html and pi/pi.js) without a browser:
// the page's own script runs on a small stand-in for a document, to see what it asks the plugin for,
// what it puts where and where the focus goes. It has only what pi.js uses, and nothing is laid out:
// how the page looks has to be seen in a browser.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pi = join(dirname(fileURLToPath(import.meta.url)), "..", "for-opendeck", "io.github.catjak.decklink.sdPlugin", "pi");
const VOID = new Set(["input", "meta", "link", "img", "br"]);

class Element {
  constructor(page, tag) {
    this.page = page;
    this.tag = tag;
    this.attributes = {};
    this.children = [];
    this.parent = null;
    this.listeners = {};
    this.value = "";
    this.scrollTop = 0;
    this.offsetTop = this.offsetHeight = this.clientHeight = 0;
    this.classList = {
      has: (name) => this.className.split(" ").includes(name),
      add: (name) => void (this.classList.has(name) || (this.className = `${this.className} ${name}`.trim())),
      remove: (name) => void (this.className = this.className.split(" ").filter((c) => c !== name).join(" ")),
    };
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name === "value") this.value = String(value);
  }
  getAttribute(name) {
    return this.attributes[name] ?? null;
  }
  get className() {
    return this.attributes.class ?? "";
  }
  set className(value) {
    this.attributes.class = value;
  }
  get id() {
    return this.attributes.id ?? "";
  }
  get hidden() {
    return "hidden" in this.attributes;
  }
  set hidden(on) {
    if (on) this.attributes.hidden = "";
    else delete this.attributes.hidden;
  }
  get tabIndex() {
    return Number(this.attributes.tabindex ?? (["button", "input", "select", "textarea", "summary"].includes(this.tag) ? 0 : -1));
  }
  set tabIndex(n) {
    this.attributes.tabindex = String(n);
  }
  get options() {
    return this.children;
  }
  get isConnected() {
    return this === this.page.root || Boolean(this.parent?.isConnected);
  }
  /** Seen: connected, with nothing around it hidden. */
  get shown() {
    return this === this.page.root || (!this.hidden && Boolean(this.parent?.shown));
  }
  get textContent() {
    return this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join("");
  }
  set textContent(text) {
    this.replaceChildren(...(text === "" ? [] : [String(text)]));
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node instanceof Element) {
        node.parent?.children.splice(node.parent.children.indexOf(node), 1);
        node.parent = this;
        this.children.push(node);
      } else this.children.push(String(node));
    }
  }
  replaceChildren(...nodes) {
    for (const child of this.children) if (child instanceof Element) child.parent = null;
    this.children = [];
    this.append(...nodes);
    // as in a browser: what had the focus and is gone has it no more
    if (!this.page.active.isConnected) this.page.active = this.page.root;
  }
  contains(node) {
    for (let n = node; n; n = n.parent) if (n === this) return true;
    return false;
  }
  /** Every element under this one that `test` takes, in the page's order. */
  all(test) {
    return this.children.flatMap((c) => (c instanceof Element ? [...(test(c) ? [c] : []), ...c.all(test)] : []));
  }
  querySelectorAll(selector) {
    const [, tag, name, attribute, value] = /^([a-z]*)(?:\.([\w-]+))?(?:\[([\w-]+)="([^"]*)"\])?$/.exec(selector);
    return this.all((n) => (!tag || n.tag === tag) && (!name || n.classList.has(name)) && (!attribute || n.attributes[attribute] === value));
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  addEventListener(type, handler) {
    (this.listeners[type] ??= []).push(handler);
  }
  /** Sends an event here and to what is around it; the event, with `defaultPrevented`. */
  fire(type, fields = {}) {
    const event = { type, target: this, defaultPrevented: false, preventDefault: () => (event.defaultPrevented = true), stopPropagation: () => {}, ...fields };
    for (let n = this; n; n = n.parent) for (const handler of n.listeners[type] ?? []) handler.call(n, event);
    return event;
  }
  click() {
    this.fire("click");
  }
  focus() {
    if (!this.isConnected || this.page.active === this) return;
    this.page.active = this;
    for (const handler of this.listeners.focus ?? []) handler.call(this, { type: "focus", target: this });
  }
  getBoundingClientRect() {
    return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
}

/** The elements of a simple HTML file, under `root`. */
function read(html, root, page) {
  let at = root;
  for (const [, comment, end, tag, attributes, text] of html.matchAll(/(<!--.*?-->|<!doctype[^>]*>)|<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gis)) {
    if (comment) continue;
    if (text !== undefined) {
      if (text.trim()) at.append(text.trim());
    } else if (end) at = at.parent;
    else {
      const node = new Element(page, tag);
      for (const [, name, value] of attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) node.setAttribute(name, value ?? "");
      at.append(node);
      if (!VOID.has(tag) && !attributes.trim().endsWith("/")) at = node;
    }
  }
}

/**
 * The page, started as OpenDeck starts it for one key:
 * `sent`: what it sent to the plugin (`sendToPlugin`); `messages`: everything it sent to OpenDeck;
 * `receive(message)`: a message from OpenDeck; `fromPlugin(payload)`: an answer of the plugin;
 * `$(id)`; `active`: what has the focus; `see()`: what is shown now is seen (IntersectionObserver).
 */
export function settingsPage({ settings = {}, controller = "Keypad", uuid = "key" } = {}) {
  const page = { messages: [], sent: [], observers: [] };
  page.root = new Element(page, "#document");
  page.active = page.root;
  read(readFileSync(join(pi, "index.html"), "utf8"), page.root, page);
  page.$ = (id) => page.root.all((n) => n.id === id)[0] ?? null;

  const windowListeners = {};
  const window = { addEventListener: (type, handler) => (windowListeners[type] ??= []).push(handler), scrollTo: () => {} };
  const document = {
    readyState: "complete",
    hidden: false,
    getElementById: page.$,
    createElement: (tag) => new Element(page, tag),
    addEventListener: () => {},
    get activeElement() {
      return page.active;
    },
  };
  class WebSocket {
    static OPEN = 1;
    readyState = 1;
    listeners = {};
    constructor() {
      page.socket = this;
    }
    addEventListener(type, handler) {
      this.listeners[type] = handler;
    }
    send(text) {
      const message = JSON.parse(text);
      page.messages.push(message);
      if (message.event === "sendToPlugin") page.sent.push(message.payload);
    }
  }
  class IntersectionObserver {
    constructor(seen) {
      this.seen = seen;
      this.nodes = new Set();
      page.observers.push(this);
    }
    observe(node) {
      this.nodes.add(node);
    }
    disconnect() {
      this.nodes.clear();
    }
  }
  const names = { window, document, WebSocket, IntersectionObserver, setInterval: () => 0 };
  new Function(...Object.keys(names), readFileSync(join(pi, "pi.js"), "utf8"))(...Object.values(names));

  page.see = () => {
    for (const observer of page.observers) {
      const entries = [...observer.nodes].map((target) => ({ target, isIntersecting: target.shown }));
      if (entries.length) observer.seen(entries, observer);
    }
  };
  page.receive = (message) => page.socket.listeners.message({ data: JSON.stringify(message) });
  page.fromPlugin = (payload) => page.receive({ event: "sendToPropertyInspector", context: uuid, payload });
  window.connectElgatoStreamDeckSocket(1, uuid, "registerPropertyInspector", "{}", JSON.stringify({ action: "io.github.catjak.decklink.hubdeck", context: uuid, payload: { settings, controller } }));
  page.socket.listeners.open();
  return page;
}
