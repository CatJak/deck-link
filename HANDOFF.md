# Handoff

State on 2026-12-17: milestone 1 is done and not yet tried on a real Stream Deck. A Stream Deck
key in OpenDeck runs a HubDeck control or action, shows HubDeck's picture of it, and has a
settings page to pick it. The next thing to do is `docs/TESTING.md` on the real deck.

## What was verified, and how

**Against stand-ins** (`npm test`: 9 unit tests, 27 end-to-end checks). The plugin process is
started as OpenDeck starts it (`test/fake-opendeck.mjs`, modelled on OpenDeck's source: the
files are named at its top) and talks to a stand-in HubDeck that answers with what a real HubDeck
test copy answered (`test/fake-hubdeck.mjs`, `test/fixtures/`). Covered: registration, pictures,
the settings page's lists, presses of a control and of an action with their exact bodies, the
release after the push, a dial, HubDeck down, restarted on a new port, a new token, a wrong
token, a HubDeck without `run`, a refused run, the folder setting, the token never logged.

**Against a real HubDeck test copy** (`npm run check:hubdeck -- <folder>`, HubDeck 0.2.5 from
`personal/multi-hub-linux` at c44e738, `HUBDECK_AUTOMATION`, two hubs of virtual modules, under
Xvfb). The plugin, driven by the stand-in OpenDeck, listed the real catalog and profiles (pages,
gestures, hub 2, a plugin's action), got real 72 x 72 pictures (240 x 240 for the dial), and its
presses really turned pages, switched profiles and a hub-2 page, read back through
`GET /api/state`. A timer of a profile not on the deck was refused with HubDeck's reason; a dial
turn reached HubDeck. All 29 checks passed.

**Against real OpenDeck** (2.14.3 built from source at 42d777d, debug build with the frontend
built in, under Xvfb, with its config and logs in a scratch folder). There was no Stream Deck,
so a small device plugin made for the test stood in for one: it declared a `DeviceNamespace`,
registered a 3 x 5 deck with two dials (`registerDevice`), sent `keyDown`/`keyUp`/
`encoderChange`/`encoderDown`/`encoderUp` on request, and recorded the pictures OpenDeck sent
it. Deck Link's keys were placed by writing OpenDeck's profile file before the start; the
settings page was driven through WebKit's remote inspector (`WEBKIT_INSPECTOR_HTTP_SERVER`).
Seen there:

- OpenDeck started `node plugin.mjs`; the plugin registered and got `willAppear` for every key.
- OpenDeck drew HubDeck's pictures on the keys and sent them to the deck; a key with nothing
  picked showed the plugin's icon.
- Presses of the deck's keys reached HubDeck as `down` and `up`; page and profile changes were
  read back from HubDeck. A refused run and a key with nothing picked showed OpenDeck's alert.
  A dial's turn and push reached HubDeck.
- The settings page loaded in OpenDeck's panel (one page per key, all at once), got the lists,
  and showed the problem when HubDeck was down. Picking an action, setting its page, and picking
  a control were stored by OpenDeck (read back from its profile file) and ran on the next press.
  **Refresh** worked. At 300 px wide the page stayed tidy.
- HubDeck quit and started again on a new port while OpenDeck ran: the next press went through.
  OpenDeck started before HubDeck: the keys got their pictures about 12 seconds after HubDeck
  came up, without a press.
- Installing as a copy, as a link (403 for icons and settings page without developer mode, fine
  with it), and from a zip through OpenDeck's install command.

Two changes came from that run: the settings page scrolled itself down to the picked row, hiding
the search and tabs in OpenDeck's short panel (now only the list scrolls, and the list fits the
panel's height); fallback titles were too wide at OpenDeck's default title size (now 8
characters a line).

**Not verified**: a real Stream Deck or Stream Deck +, push-to-talk (a test copy doesn't carry it
out; the push and release order is tested against the stand-in only), a Multi Action, OpenDeck
from Flathub, macOS and Windows, the message for a Node older than 22, OpenDeck versions other
than 2.14.3.

## Next steps

**Milestone 2: HubDeck's controls run OpenDeck's actions.** Deck Link adds a deck to OpenDeck
(`DeviceNamespace` in the manifest, `registerDevice`, then `keyDown`/`keyUp` and
`encoderChange` for that deck; OpenDeck sends back each key's picture as `setImage`: OpenDeck
`src-tauri/src/events/inbound/devices.rs`, `outbound/devices.rs`). A HubDeck control would press
a key of that deck. The OpenDeck side was exercised already by the stand-in deck above.

**Milestone 3: StreamController.** An adapter for StreamController next to `lib/opendeck.mjs`,
using `lib/hubdeck.mjs` and `lib/hubdeck-lists.mjs` as they are (neither knows OpenDeck).
StreamController's plugins are written in Python (not checked here), so this is likely a small
Python plugin that talks to the same HubDeck API, or to Deck Link's Node code.

## Open points

- **How a HubDeck control reaches Deck Link (milestone 2).** HubDeck starts its own plugins; it is
  not known whether a process started by OpenDeck can join HubDeck as a plugin, or whether a
  separate small HubDeck plugin should forward presses to Deck Link. Read HubDeck's
  `docs/PLUGINS.md` and `engine/plugins.rs` first.
- **Pictures don't follow HubDeck live.** They are drawn when a key appears, its settings change
  or **Refresh** is pressed. Following HubDeck's state would need HubDeck to tell of changes, or
  polling.
- **72 x 72 pictures** look soft on OpenDeck's 144 x 144 keys. HubDeck draws keys at 72
  (`render.rs`, `KEY_PX`); a bigger size would need a change in HubDeck's `preview`.
- **On a dial** OpenDeck's `$X1` layout shows the action's name ("HubDeck action") above
  HubDeck's picture. A layout of Deck Link's own could drop it.
- **An action picked under "Any HubDeck action" runs on hub 1** (HubDeck's `run` with
  `{action}`: `engine/run.rs`, "an action runs on hub 1"); for hub 2, pick a control of hub 2.
- **A fader's slide** is not sent; only presses and turns.
- **OpenDeck tells Node plugins `"platform": "windows"`** in `-info`, even on Linux (OpenDeck
  `src-tauri/src/plugins/mod.rs` calls `make_info(..., true)` for Node). Deck Link uses Node's
  own `process.platform` instead.
- **The settings page has no automated test.** It was checked by hand in real OpenDeck. A test
  would need the stand-in OpenDeck to take settings page connections too.
- **Flatpak**: the plugins folder path is inferred from OpenDeck's paths, and that the host's
  `node` can reach OpenDeck's and HubDeck's `127.0.0.1` ports is assumed. Not tried.
