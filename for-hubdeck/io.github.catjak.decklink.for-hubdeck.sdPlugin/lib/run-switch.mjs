// HubDeck's switch "Let other programs run your controls and actions" (its Settings > Plugins,
// under Advanced; setting `apiRun`, off in a fresh HubDeck). While it is off, HubDeck refuses every
// `run` of its local API: a key of OpenDeck or of StreamController set to "HubDeck action" does
// nothing. Nothing in this half needs the switch (a HubDeck control runs the other app's action
// through Deck Link's own link), but this half is the one inside HubDeck, where the switch is: its
// settings page says when the switch is off, and HubDeck's log says so once.
//
// How it stands is HubDeck's word: `GET /api/state` of its local API (`apiRun`), asked with the
// token HubDeck keeps in its data folder for the programs of this computer. The token goes into
// the request and nowhere else.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const RUN_SWITCH = "Let other programs run your controls and actions";
export const RUN_SWITCH_PLACE = "Settings > Plugins, under Advanced";

/**
 * "on", "off", or "unknown" (a HubDeck from before the switch, or its API did not answer).
 * `folder`: HubDeck's data folder.
 */
export async function readRunSwitch(folder, { fetch = globalThis.fetch, timeoutMs = 2000 } = {}) {
  try {
    const [port, token] = await Promise.all([readFile(join(folder, "api-http-port"), "utf8"), readFile(join(folder, "api-token"), "utf8")]);
    if (!/^\d+$/.test(port.trim()) || !token.trim()) return "unknown";
    const response = await fetch(`http://127.0.0.1:${port.trim()}/api/state`, { headers: { Authorization: `Bearer ${token.trim()}` }, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return "unknown";
    const state = await response.json();
    return state?.apiRun === true ? "on" : state?.apiRun === false ? "off" : "unknown";
  } catch {
    return "unknown";
  }
}

/** The line for HubDeck's log when the switch is found off, and when it is on again. */
export function runSwitchLine(now, was) {
  if (now === "off") return `HubDeck's switch "${RUN_SWITCH}" is off: keys of OpenDeck and StreamController set to "HubDeck action" do nothing until it is on (HubDeck's ${RUN_SWITCH_PLACE}; nothing has to be restarted). HubDeck's own controls are not affected.`;
  if (now === "on" && was === "off") return `HubDeck's switch "${RUN_SWITCH}" is on: keys of OpenDeck and StreamController set to "HubDeck action" run again.`;
  return "";
}

/** How the switch stands, asked at most every `forMs`, with one line in the log per change. */
export class RunSwitch {
  #folder;
  #log;
  #read;
  #forMs;
  #stand = "unknown";
  #at = 0;
  #asking = null;

  constructor({ folder, log = () => {}, read = readRunSwitch, forMs = 2500 }) {
    this.#folder = folder;
    this.#log = log;
    this.#read = read;
    this.#forMs = forMs;
  }

  /** As last heard, without asking. */
  get stand() {
    return this.#stand;
  }

  async now() {
    if (this.#asking) return this.#asking;
    if (this.#at && Date.now() - this.#at < this.#forMs) return this.#stand;
    this.#asking = (async () => {
      const stand = await this.#read(this.#folder);
      const was = this.#stand;
      // HubDeck's API not answering for a moment is no news about the switch
      if (stand !== "unknown" || was === "unknown") this.#stand = stand;
      this.#at = Date.now();
      this.#asking = null;
      const line = this.#stand !== was ? runSwitchLine(this.#stand, was) : "";
      if (line) this.#log(line);
      return this.#stand;
    })();
    return this.#asking;
  }
}
