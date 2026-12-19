// What the HubDeck check (hubdeck-check.mjs) sets up in a HubDeck *test copy* through its local
// API: a page, gestures, keys of hub 2 (only on a HubDeck with more than one hub), a second
// profile, a plugin's action. Only actions that a test copy really carries out are used for what
// is read back (pages and profiles: HubDeck: app/src-tauri/src/engine/exec.rs, `TEST_COPY_RUNS`).

import { readFileSync } from "node:fs";
import { join } from "node:path";

export const DESK = "Everyday desk";
export const STREAM = "Deck Link check: Stream";

export function api(folder) {
  const token = readFileSync(join(folder, "api-token"), "utf8").trim();
  const port = Number(readFileSync(join(folder, "api-http-port"), "utf8").trim());
  const call = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let answer;
    try {
      answer = JSON.parse(text);
    } catch {
      answer = text;
    }
    return { status: r.status, answer };
  };
  return { port, get: (path) => call("GET", path), post: (path, body) => call("POST", path, body ?? {}) };
}

/**
 * Whether the HubDeck at `folder` is a test copy: only a test copy has `POST /api/test/input`
 * (HubDeck: api.rs), which answers an empty body with "kind is missing". A real HubDeck takes the
 * path for a plugin event and answers otherwise.
 */
export async function isTestCopy(hub) {
  const { status, answer } = await hub.post("test/input", {});
  return status === 400 && typeof answer?.error === "string" && answer.error.includes("kind is missing");
}

/**
 * Why the checks cannot run as HubDeck's `run` switch stands, or "" when it is on. HubDeck runs
 * nothing for other programs until "Let other programs run your controls and actions" is switched
 * on in its Settings > Plugins, under Advanced (setting `apiRun`, off in a fresh HubDeck);
 * `GET /api/state` says how it stands (`apiRun`).
 */
export async function runSwitchProblem(hub, folder) {
  const { status, answer } = await hub.get("state");
  if (status !== 200) return `${folder}: HubDeck answered ${status} to GET /api/state.`;
  if (answer?.apiRun === true) return "";
  if (answer?.apiRun === false) {
    return [
      `${folder}: this HubDeck does not let other programs run anything yet, and every check here needs it.`,
      `Switch on "Let other programs run your controls and actions" in its window: Settings > Plugins, under Advanced. Nothing has to be restarted; then run this again.`,
      `(For a test copy that is not running: put "apiRun": true into ${join(folder, "settings.json")} before it starts.)`,
    ].join("\n");
  }
  return `${folder}: this HubDeck says nothing about its \`run\` switch (no apiRun in GET /api/state): it is a build from before the switch. The checks are for a HubDeck with it.`;
}

/**
 * Whether HubDeck has hubs of their own: the multi-hub HubDeck (`personal/multi-hub-linux`) lists
 * what each hub shows as `shown` in `GET /api/profiles` and `GET /api/state` (engine/mod.rs
 * `State::shown`, api.rs there); a HubDeck without multi-hub (0.2.8) has no `shown` and refuses a
 * control of hub 2.
 */
export function hasHubs(index) {
  return Boolean(index && typeof index.shown === "object" && index.shown !== null);
}

async function must(what, result) {
  const r = await result;
  if (r.status !== 200) throw new Error(`${what}: HubDeck answered ${r.status} ${JSON.stringify(r.answer)}`);
  return r.answer;
}

/** Set up the profiles the check uses; returns their ids and whether there are hubs. Safe to run again. */
export async function setUpWorld(hub) {
  let index = await must("GET profiles", hub.get("profiles"));
  const desk = index.profiles.find((p) => p.name === DESK);
  if (!desk) throw new Error(`the test copy has no profile "${DESK}" (a fresh test copy starts with it)`);
  let stream = index.profiles.find((p) => p.name === STREAM);
  if (!stream) {
    const made = await must("create the second profile", hub.post("profiles", { name: STREAM }));
    stream = { id: made.profile?.id ?? made.id };
    index = await must("GET profiles", hub.get("profiles"));
    stream = index.profiles.find((p) => p.name === STREAM);
  }
  const deskProfile = await must("GET desk", hub.get(`profiles/${desk.id}`));
  if (!(deskProfile.pages ?? []).some((p) => p.id === "tools")) await must("add page tools", hub.post(`profiles/${desk.id}/pages`, { name: "Tools", id: "tools" }));
  const set = (profile, control, binding) => must(`set ${control}`, hub.post(`profiles/${profile}/controls`, { control, binding }));
  await set(desk.id, "keys.13", { action: "core.page", params: { page: "tools" }, look: { label: "Tools page", icon: "layers" } });
  await set(desk.id, "keys.14", { action: "core.profile", params: { profile: stream.id }, look: { label: "To Stream" } });
  await set(desk.id, "tools/keys.0", { action: "core.page", params: { page: "" }, look: { label: "Back" } });
  await set(desk.id, "tools/keys.0:hold", { action: "core.page", params: { page: "" }, look: { label: "Back (hold)" } });
  await set(desk.id, "keys.12:double", { action: "core.media", params: { command: "next" }, look: { label: "Next (double)" } });
  const hubs = hasHubs(index);
  if (hubs) {
    await set(desk.id, "h2/keys.0", { action: "core.page", params: { page: "tools" }, look: { label: "Hub 2 tools" } });
    await set(desk.id, "h2/tools/keys.1", { action: "core.page", params: { page: "" }, look: { label: "Hub 2 back" } });
  }
  await set(desk.id, "keys.11", { action: "dev.hubdeck.example-counter/count", params: { start: 5 }, look: { label: "Counter" } }).catch(() => null);
  await set(desk.id, "knobs.2", { action: "", look: { led: "#ff0000" } });
  await set(stream.id, "keys.2", { action: "core.page", params: { page: "tools" }, look: { label: "Desk tools" } });
  await set(stream.id, "keys.4", { action: "core.profile", params: { profile: desk.id }, look: { label: "To desk" } });
  await set(stream.id, "keys.5", { action: "core.timer", params: { minutes: 5 }, look: { label: "Timer" } });
  return { desk: desk.id, stream: stream.id, hubs };
}
