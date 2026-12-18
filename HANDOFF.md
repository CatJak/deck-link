# Handoff

State on 2026-12-18: milestones 1 and 2 are done (Deck Link 0.2.0), and neither has been tried on
real decks. Milestone 1: a Stream Deck key in OpenDeck runs a HubDeck control or action, shows
HubDeck's picture of it, and has a settings page to pick it. Milestone 2: Deck Link adds a deck to
OpenDeck, **HubDeck (Deck Link)**, and a second plugin, for HubDeck, lets HubDeck's controls press
its keys and turn its dials and shows OpenDeck's pictures of them. The next thing to do is the
test below, on the real decks.

## HubDeck's side, and what to test next

HubDeck's `run` is on `feature/run-action` of `github.com/CatJak/hubdeck` at 4b624b9: the main
project's 0.2.8 (`github.com/Przemotar/hubdeck`, merged in), `run`, and `run` opening the system
monitor off the deck. It is the branch meant for the pull request to the main project, and the
one to build and test now. No pull request is opened until everything is done (the owner,
2026-12-17). The fork's `main` is the main project's `main` (28acdaf).
`personal/multi-hub-linux` is still on 0.2.5 and will be given up once multi-hub is in the main
project; `run` on a second hub (`h2/keys.0`) is only there until then.

On the real deck, with a build of `feature/run-action`:

1. HubDeck's own steps for `run`: `docs/RUN-TESTING.md` on `personal/multi-hub-linux`, steps 1 to
   4 and 6 to 8. Step 5 (the second hub) and step 9 (the log) are not for this branch. New in
   step 8: `{"action": "core.monitor"}` should open the system's monitor, and
   `{"action": "core.monitor", "params": {"press": "next"}}` should answer `400` with
   "core.monitor shows its values on its own control".
2. Then `docs/TESTING.md` here: steps 1 to 13 for milestone 1 (a Stream Deck), steps 14 to 20
   for milestone 2 (HubDeck's deck; Deck Link's HubDeck plugin is installed in step 14).

Checked on 2026-12-17 without a deck, on `feature/run-action` at 4b624b9 (the same files as the
commit tested):

- `cargo fmt --check`, `cargo clippy --keep-going -p hubdeck --all-targets -- -D warnings`,
  `cargo test -p mh-protocol -p mh-device -p hubdeck` (392 + 14 + 15 passed), the window's
  typecheck and its 36 tests: all pass.
- A test copy (0.2.8, `HUBDECK_AUTOMATION`, one hub of virtual modules, under Xvfb) answered
  `POST /api/run` as `RUN-TESTING.md` says for steps 1 to 4, 7 and 8, and for the system monitor.
  A test copy does not carry actions out: it logs them.
- `npm test` here: 9 unit tests and 27 end-to-end checks pass (stand-ins only).
- `npm run check:hubdeck` against that test copy stops before its first check: it sets up a key
  of hub 2, which a HubDeck with one hub refuses. With those two set-up calls skipped in a
  scratch copy, 26 checks passed and 3 failed, all three about hub 2. The lists, pictures (72 x
  72, 240 x 240 for the dial), presses, the refused timer and the `POST /api/run {}` answer are
  as before on 0.2.8. (Fixed on 2026-12-18: the check now sets up and checks hub 2 only when
  HubDeck has one; see "What was verified" below.)

Two things 0.2.7 changed that `run` now documents (HubDeck `docs/PLUGINS.md`, "Running an
action"): what a Stream Deck plugin sets for a run on no control (a title, a picture, a dial's
feedback) is not drawn, and a two-state action there stays in its first state.

## What was verified, and how

### Milestone 1 (2026-12-17)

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

### Milestone 2 (2026-12-18)

How it is built:

- **The deck.** The OpenDeck plugin declares `"DeviceNamespace": "vd"` and registers the device
  `vd-hubdeck`, **HubDeck (Deck Link)**: 3 rows of 8 keys and 4 dials, type 7 (`lib/deck.mjs`).
  3 x 8 and a row of dials is as much as OpenDeck's window shows without scrolling
  (`DeviceView.svelte`); 4 x 8 with dials would scroll. It is registered once the HubDeck plugin
  is found in HubDeck's data folder, and stays while OpenDeck runs, HubDeck or not, so its keys
  can be set up any time. The plugin keeps the last picture OpenDeck sent for each key and dial
  and passes them on.
- **The HubDeck plugin**, `io.github.catjak.decklink.hubdeckPlugin` (plain Node 22, no packages):
  manifest id `io.github.catjak.decklink`, actions `key` (**OpenDeck key**, param `key` 1 to 24)
  and `dial` (**OpenDeck dial**, param `dial` 1 to 4). A push sends key down, the release key up;
  a turn its ticks; a dial's push down and up. A control on a screen (a key, a page key, the dial)
  gets OpenDeck's picture by `setImage` at `willAppear` and at each new picture; a key's picture
  on the round dial, and a dial's strip on a key, are put whole on black (an SVG around the
  JPEG).
- **The link** (`lib/link.mjs`, the same file in both folders): TCP on 127.0.0.1, a JSON object a
  line. The HubDeck plugin listens on a port the system picks and writes `link.json` (port, a
  random token, its pid; mode 0600, written to a temporary file and renamed) in its own folder.
  The OpenDeck plugin finds that folder in HubDeck's data folder by the manifest's id, reads the
  file, connects, and both prove with HMAC-SHA256 over a nonce of the other's that they know the
  token; the token never crosses the connection and is never logged. The OpenDeck plugin tries
  again every 3 s (`DECKLINK_LINK_MS`) and logs only changes; HubDeck starts its plugin again
  after a crash, on a new port with a new token. Both sides log one line when the other goes away,
  and a press while OpenDeck's side is away gives one line in HubDeck's log, not one per press;
  the HubDeck control's title says `Key N: no OpenDeck`.
- **No loops.** Two rules. (1) In the HubDeck plugin, a key or dial of OpenDeck's deck is held
  while any HubDeck control holds it: down with the first, up with the last; a control already
  holding it is not counted twice. (2) In the OpenDeck plugin, a **HubDeck action** on the deck
  `vd-hubdeck` whose pick is one of Deck Link's own HubDeck actions (directly, or a control of a
  profile bound to one) is not run: OpenDeck's alert, and one log line per key and pick. Rule 2
  also stops a turn going round, which rule 1 cannot.

**Against stand-ins** (`npm test`: 16 unit tests, 27 end-to-end checks of milestone 1, 25 deck
checks, all passed). `test/fake-opendeck.mjs` now also plays OpenDeck's side of a device plugin
and `test/fake-hubdeck.mjs` HubDeck's plugin host (`FakePluginHost`); the OpenDeck and HubDeck
source files they follow are named at their top. `test/e2e-deck.mjs` covers: not installed (one
line, no deck), both start orders, either side restarted (the HubDeck plugin crashed while a key
was held: OpenDeck's key let go, a new port, pictures back without a press; OpenDeck stopped and
started), link token wrong or missing (one line on each side, then linked again once the file is
right), a program on the port that isn't Deck Link, a press while OpenDeck's side is away (one
line for three presses), pictures before and after `willAppear`, hold and release order, a
two-state action's new picture on two controls, two controls on one key, a key with no action, a
control with nothing picked, dial turns and pushes, a knob, the loop (refused, one line, the
alert's picture reaching HubDeck) and a dial loop, a **HubDeck action** that is not a loop, the
deck asleep, the whole deck cleared, milestone 1's key beside the deck, HubDeck closing the
plugin's connection (it stops and removes `link.json`), and no token (the link's, HubDeck's API
token, the plugin host's) in any log.

**Against a real HubDeck test copy** (0.2.8 debug build from `feature/run-action` at 4b624b9,
`HUBDECK_AUTOMATION`, one hub of virtual modules, Xvfb; the HubDeck plugin copied into its
`plugins/` and HubDeck restarted):

- `npm run check:hubdeck -- <data folder>`: 24 passed, 0 failed, 5 skipped (the hub-2 checks).
- `npm run check:hubdeck-deck -- <data folder> <pictures folder>`: 19 passed, 0 failed. The real
  OpenDeck plugin, driven by the stand-in OpenDeck, against the real HubDeck plugin host: HubDeck
  started the plugin (its lines in HubDeck's log), `link.json` 0600, pictures on HubDeck's keys
  read back with `GET /api/deck/keys` (the colours of the stand-in's pictures found on the right
  keys), holds, two-state pictures, two controls, an empty key, the dial and a knob, the loop,
  HubDeck restarted (the plugin killed with SIGKILL and started again, linked on a new port),
  OpenDeck's side stopped (titles `no OpenDeck`, one line for three presses).
- `POST /api/preview` with the fitted SVGs: HubDeck's renderer draws them as meant (a key on the
  dial, a dial's strip on a key and on the dial).

**Against real OpenDeck and the real HubDeck test copy at once** (OpenDeck 2.14.3 at 42d777d,
debug build, the starter pack built from its tree; both under Xvfb; OpenDeck pointed at the test
copy with `DECKLINK_HUBDECK_FOLDER`). Actions were put on the deck through OpenDeck's own window
commands (`create_instance`, `set_state`, through WebKit's remote inspector) and their settings
through a settings page connection (`setSettings`); HubDeck's controls were pressed with
`POST /api/test/input`, and its pictures read back with `GET /api/deck/keys`. Seen:

- OpenDeck's window lists **HubDeck (Deck Link)** and shows 3 x 8 keys and 4 dials without
  scrolling, with its own profile **Default**.
- Pictures came to HubDeck's keys without a press: Run Command's icon, Toggle Action's state
  title, the picture of a **HubDeck action** (HubDeck's own picture of `core.run`), `Key 4: empty`.
- HubDeck key held 1.5 s: Run Command wrote `down` 47 ms after the push and `up` 45 ms after the
  release; HubDeck's key showed OpenDeck's pressed picture with the title `Down`, then `Up`.
- Toggle Action: pressed from one HubDeck key and then another set to the same OpenDeck key, it
  ran its first, then its second action; both HubDeck keys showed `Two`, then `One`.
- HubDeck's dial (+3, -1, push) and a knob (+2, push) ran Run Command's rotate with `3`, `-1`,
  `2`, and its down and up. OpenDeck's dial picture (200 x 100) showed on a HubDeck key set to
  **OpenDeck dial**.
- The loop (OpenDeck key 3 holding **HubDeck action** set to the HubDeck key that presses OpenDeck
  key 3): three presses, one line in Deck Link's log (also in OpenDeck's log through
  `logMessage`), and OpenDeck's alert picture on HubDeck's key.
- Milestone 1 beside it: a **HubDeck action** for `core.run` on the deck ran when pressed from a
  HubDeck key and when pressed in OpenDeck's window (`trigger_virtual_press`): the test copy logged
  both runs (`core.run not run (it would act on this computer)`, as a test copy does).
- HubDeck quit: Deck Link logged the link closed and then once that HubDeck's plugin was not
  running; the deck stayed in OpenDeck with its keys, and its actions still ran from OpenDeck's
  window. HubDeck started: linked 2 s after its plugin started, pictures back without a press.
- The deck's profile switched in OpenDeck to a new empty one: HubDeck's keys showed `empty`; back
  to **Default**: the pictures came back.
- OpenDeck quit: HubDeck's keys showed `Key N: no OpenDeck`, three presses gave one line.
  OpenDeck started with its window hidden (`--hide`): linked at once, and pictures (also new ones
  after presses) came while the window stayed hidden.
- OpenDeck's sleep timeout set to 1 minute: the deck slept; the first press from HubDeck woke it
  and ran the action.
- Deck Link's process inside OpenDeck stopped by hand: OpenDeck did not start it again; the deck
  stayed in its list. **Plugins**, reload (`reload_plugin`): the deck was added again, linked,
  pictures back.

**Only read in source, not tried**: the HubDeck plugin on the main project's 0.2.8 (its plugin
code, `engine/plugins.rs`, is the same as on `feature/run-action`); HubDeck's plugins folder and
log on a normal (not test copy) Linux install (`~/.local/share/dev.hubdeck.app/plugins/`, `logs/
hubdeck.log`: Tauri's `app_data_dir` and `app_log_dir`), and on macOS and Windows.

**Not verified**: HubDeck's real deck showing OpenDeck's pictures (keys and the round dial) and
taking real presses; the round dial's picture at all (HubDeck has no way to read it back; it was
checked through `POST /api/preview` and on a key); a Stream Deck beside the deck in OpenDeck;
OpenDeck from Flathub, macOS and Windows; how the HubDeck control looks during the 600 ms it is
set to its second state when a press goes nowhere.

## Next steps

**Milestone 2 on the real decks.** `docs/TESTING.md`, steps 14 to 20.

**Milestone 3: StreamController.** An adapter for StreamController next to `lib/opendeck.mjs`,
using `lib/hubdeck.mjs` and `lib/hubdeck-lists.mjs` as they are (neither knows OpenDeck).
StreamController's plugins are written in Python (not checked here), so this is likely a small
Python plugin that talks to the same HubDeck API, or to Deck Link's Node code.

## Open points

- **A System monitor set to show its next value** is refused off the deck like a timer; the list
  does not mark it "only on HubDeck's deck" yet.
- Done on 2026-12-18: `npm run check:hubdeck` sets up and checks hub 2 only when HubDeck has one
  (`shown` in `GET /api/profiles`), finds the plugin group by the example counter's action, and
  skips the hub-2 checks (and says so) on a HubDeck with one hub; the hub-2 picture check now
  needs HubDeck's own picture of that control, so it cannot pass on a fallback.
- Done on 2026-12-18: how a HubDeck control reaches Deck Link. As planned from HubDeck's source
  (a process started by OpenDeck cannot join HubDeck as a plugin; an API client hears every
  control but cannot keep a picture to one profile's control), it is a HubDeck plugin of Deck
  Link's own, linked to the OpenDeck plugin (milestone 2 above).

Milestone 2:

- **HubDeck kills its plugins with SIGKILL** when it stops them (`engine/plugins.rs`, `stop`; seen
  as `stopped (signal: 9 (SIGKILL))` in its log), so the HubDeck plugin cannot remove its
  `link.json` then. The old file does no harm (the OpenDeck plugin's connection is refused, one
  log line) and the next start replaces it.
- **OpenDeck doesn't start a plugin again that stopped on its own** (2.14.3: no such code in
  `src-tauri/src/plugins/mod.rs`; tried). HubDeck's controls then say `no OpenDeck` until OpenDeck
  restarts, or Deck Link is reloaded under **Plugins** (developer mode).
- **The device namespace `vd`.** OpenDeck keeps one plugin per namespace and a later plugin with
  the same one takes it over silently (`plugins/mod.rs`: `DEVICE_NAMESPACES.insert`). Which
  namespaces other device plugins use was not looked up.
- **OpenDeck's window shows no sign when HubDeck is away.** OpenDeck has `deregisterDevice`, but
  the deck is kept on purpose, so its keys can be set up any time; only Deck Link's log tells.
- **HubDeck adds up queued turns** of a control (`engine/mod.rs`, `coalesce_turns`): +3 and -1
  sent quickly reach OpenDeck as +2. `check:hubdeck-deck` spaces its turns 300 ms for that.
- **HubDeck draws no short alert** (its `flash` event, a Stream Deck plugin's `showAlert`, is only
  logged at debug level: `engine/mod.rs`, `on_plugin`), so a press that goes nowhere sets the
  control to its second state for 600 ms instead. How that looks on the real deck is not seen.
- **A HubDeck defect, read in source, not reported yet:** HubDeck keeps what a native plugin set
  for a control by control id and drops it only when a shown control leaves the screen; unlike
  Stream Deck plugins (`sdplugins.rs`, `late`), there is no check for a `setImage` that arrives
  after `willDisappear`, so such a picture is kept and shown on whatever binding later has that
  control id. Deck Link sends nothing for a control after its `willDisappear`, but a message in
  flight can still cross.
- **HubDeck doesn't put a plugin's own output in its log** (stdout and stderr are HubDeck's own).
  The HubDeck plugin's lines before it joins HubDeck (an old Node, not started by HubDeck) go
  there; after that they are in HubDeck's log through its `log` event.
- **Two OpenDecks at once** (say a native one and a Flatpak one) would take turns on the link: a
  newer OpenDeck plugin that proves itself takes the place of the older, which tries again 3 s
  later.
- **HubDeck's `docs/PLUGINS.md` names no plugins folder for Linux.** The README here gives the one
  read in HubDeck's source.
- Once, right after OpenDeck reloaded Deck Link, a request of milestone 1's to the HubDeck test copy
  (a debug build) took over 4 s; the key came back 15 s later at its next check. Seen once, cause
  not looked into.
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
