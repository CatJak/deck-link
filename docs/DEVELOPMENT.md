# Development

The OpenDeck and HubDeck plugins are plain Node (22 or later, no npm packages) with settings pages
in plain HTML, CSS and JavaScript. Both are Stream Deck-format plugins: OpenDeck runs that format,
and so does HubDeck (`app/src-tauri/src/engine/sdplugins.rs` in HubDeck). The StreamController
plugin is Python, like StreamController's own plugins, and only uses what StreamController ships
with: the standard library, GTK 4 and libadwaita through `gi`, Pillow, loguru, the `StreamDeck`
library and StreamController's own modules.

## Layout

| Folder | Plugin | Why that name |
| --- | --- | --- |
| `for-opendeck/` | `io.github.catjak.decklink.sdPlugin` | OpenDeck uses the folder name as the plugin id and stores it in every key (`src-tauri/src/plugins/mod.rs`, `shared.rs`, `store/profiles.rs`). |
| `for-hubdeck/` | `io.github.catjak.decklink.for-hubdeck.sdPlugin` | HubDeck takes the id from the manifest's `UUID`, but installs a plugin under the name of the `.sdPlugin` folder it comes in (`engine/sdplugins.rs`, `plugins.rs`), so a copy under another name would sit next to this one after the next install. |
| `for-streamcontroller/` | `io_github_catjak_decklink` | StreamController imports a plugin as `plugins.<folder>.main` and keeps its settings under the folder name (`PluginManager.py`, `PluginBase.py`), so the name can't contain dots. |

OpenDeck plugin (`for-opendeck/io.github.catjak.decklink.sdPlugin`):

- `plugin.mjs`: the entry point OpenDeck starts; wires up the modules below.
- `lib/hubdeck.mjs`: HubDeck's local API client (finding its data folder, port and token; requests;
  retrying after HubDeck restarts). Independent of OpenDeck.
- `lib/hubdeck-lists.mjs`: turns HubDeck's profiles and catalog into the settings page's lists,
  builds run requests and short titles. Independent of OpenDeck.
- `lib/hubdeck-fields.mjs`: which field each kind of HubDeck setting gets and where its choices
  come from (`fieldOf`). The StreamController plugin has a Python twin, and a test keeps the two in
  sync.
- `lib/opendeck.mjs`: the OpenDeck side (its WebSocket and plugin messages). Independent of
  HubDeck.
- `lib/action.mjs`: the **HubDeck action**: keys, presses, pictures and the settings page's
  requests.
- `lib/key-picture.mjs`: what a key shows: HubDeck's drawing (SVG) with HubDeck's font from `fonts/`
  inside it, or HubDeck's PNG. A dial always gets the PNG: OpenDeck draws dials itself and knows no
  font inside an SVG.
- `layouts/dial.json`: how a dial shows HubDeck's picture.
- `lib/deck.mjs`: Deck Link's deck in OpenDeck (`DeviceNamespace` `vd`, `registerDevice`, then
  `keyDown`/`keyUp` and `encoderChange`/`encoderDown`/`encoderUp`), the lists it gives HubDeck,
  and placing picked actions on free keys. It keeps the last picture OpenDeck sent for each key and
  dial and passes it on.
- `lib/opendeck-files.mjs`: reads OpenDeck's profiles and plugin manifests for the lists, and
  writes the files of Deck Link's own deck (its profiles, their pictures and which one is shown).
- `lib/link.mjs`: the link to the HubDeck plugin.
- `pi/`: the settings page. It never talks to HubDeck directly: it asks the plugin for the lists
  (`sendToPlugin {type: "lists"}`), receives them through `sendToPropertyInspector`, and saves a
  pick with `setSettings`. A key's settings hold `{profile, control}` or `{action, params}`, plus a
  label and what the pick supports (press, turn); never the token.

HubDeck plugin (`for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin`):

- `manifest.json`: one action, **OpenDeck or StreamController action**, for keys and dials.
- `plugin.mjs`: the entry point HubDeck starts; connects to HubDeck's WebSocket and opens the links.
- `lib/host.mjs`: the HubDeck side (Stream Deck-format plugin messages).
- `lib/controls.mjs`: HubDeck controls set to the action: presses and turns, pictures and titles,
  holding a key down until the last control lets go, what gets logged once, and the settings
  page's requests.
- `lib/apps.mjs`: sends each control's events to the app it's set to.
- `lib/words.mjs`: all user-facing messages: the status at the top of the settings page, control
  titles, the **What Deck Link checks** list.
- `lib/opendeck-side.mjs` and `lib/streamcontroller-side.mjs`: what can be seen of each app while
  it isn't linked (is it installed, is its plugin there and new enough, is it running). They only
  read files.
- `lib/pictures.mjs`: fits OpenDeck's pictures to HubDeck's screens.
- `lib/run-switch.mjs`: reads HubDeck's `run` switch (`apiRun` in `GET /api/state`) for the
  settings page's note and one log line per change.
- `lib/link.mjs`: identical to the OpenDeck plugin's copy (a test checks this), so each folder
  works on its own.
- `pi/`: the settings page. It only talks to its plugin (`sendToPlugin {type: "state" | "lists" |
  "pick" | "inspect"}`). The exception is the picked action's own settings page, which is fetched
  from OpenDeck's web server and connected to OpenDeck the way OpenDeck's window does it. A
  control's settings hold where its action sits on Deck Link's deck and what it is (`{control,
  index, action, name, plugin, title, from}`); never a token.

StreamController plugin (`for-streamcontroller/io_github_catjak_decklink`):

- `manifest.json` (id, version, `minimum-app-version` and `app-version`), `attribution.json`,
  `locales/en_US.json` and `assets/` (Deck Link's icons).
- `main.py`: the plugin (`PluginBase`). Registers **HubDeck action**, starts the link and the deck,
  logs as `Deck Link: ...` in StreamController's log, and stops when StreamController quits.
- `decklink/hubdeck.py`, `hubdeck_lists.py`, `hubdeck_keys.py`: Python versions of the OpenDeck
  plugin's `lib/hubdeck.mjs`, `lib/hubdeck-lists.mjs` and the press handling in `lib/action.mjs`.
- `decklink/hubdeck_action.py`: **HubDeck action** (`ActionCore`): events, key face and the GTK
  settings (status box, **Runs**, lists, the picked action's form).
- `decklink/key_picture.py`: draws HubDeck's keys sharp, from HubDeck's drawing (SVG) with librsvg
  and HubDeck's font from `assets/fonts/`.
- `decklink/hubdeck_fields.py`: the Python twin of `lib/hubdeck-fields.mjs`.
  `decklink/hubdeck_form.py` draws the GTK form from those descriptions, and
  `decklink/form_values.py` holds the parts that don't need GTK (key names for recorded shortcuts,
  a file's real path behind the Flatpak document portal, numbers and defaults), so tests can run
  without GTK.
- `decklink/link.py`: the link to the HubDeck plugin, the same protocol as `lib/link.mjs` with its
  own proof word (`streamcontroller`).
- `decklink/deck_side.py`: the deck side of the link (like `lib/deck.mjs`), the status file and the
  version checks. `decklink/sc_deck.py`: Deck Link's deck in StreamController (a Stream Deck +
  without hardware, 4 x 8 keys and 4 dials, its page kept in
  `<data>/settings/plugins/io_github_catjak_decklink/`). `decklink/flatpak.py`: what the Flatpak
  sandbox allows (`/.flatpak-info`). `decklink/threads.py`: the thread listing described under
  [Stream Deck keys stop responding in StreamController](../README.md#stream-deck-keys-stop-responding-in-streamcontroller).

## How the pieces talk

A press of a **HubDeck action** sends HubDeck `POST /api/run` with `{profile, control}` or
`{action, params}`, with `"kind": "down"` on the push and `"kind": "up"` on the release; a dial
turn sends `"kind": "turn"` with the ticks as `value`. Pictures come from `POST /api/preview`,
which answers with a key's drawing (SVG) and a PNG of 72 x 72: keys show the drawing, the lists
and settings the PNG. HubDeck answers `run` with 403 while its switch is off (setting `apiRun`,
also shown in `GET /api/state`) and with 202 if the build has no `run`. For the settings, the
plugins read `/api/catalog`, `/api/profiles`, `/api/apps`, `/api/games` and
`/api/spotify/playlists`, and upload a chosen picture with `POST /api/images`. They change
nothing else in HubDeck: no profiles, no settings.

The link between the plugins is TCP on `127.0.0.1`, one JSON object per line. The HubDeck plugin
listens on a port the system picks and writes it, with a token, to
`<HubDeck's data folder>/deck-link/link.json` (for StreamController,
`deck-link/streamcontroller/link.json`). The other plugin reads the file and connects, and each
side proves with HMAC-SHA256 over a nonce that it knows the token. Until a program has proved it, it
may send 4 KB, and the first line that isn't the link's own closes the connection. At most 64
connections may wait for that proof.

The OpenDeck plugin then sends `{type: "deck"}` (its keys and dials), `{type: "slots"}` (what's on
them) and `{type: "image", control, index, image}` for each picture, and answers `list` (the two
lists), `place` (put a pick on the deck) and `inspect` (how to reach an action's settings page). The
HubDeck plugin sends `{type: "key", index, down}` and `{type: "dial", index, event, ticks}` and gets
`{type: "pressed", ok}` back for each push. The answer to `place` may hold a `note` and `pressed` a
`why`, each a sentence for the user. The comments at the top of `lib/link.mjs` and `lib/deck.mjs`
have the details.

Putting a pick on the deck: OpenDeck has no message that lets a plugin create an action on a key,
but it reads a deck's profile files when the deck registers. So Deck Link unregisters its deck
(`deregisterDevice`; OpenDeck saves it), copies all the deck's profiles and pictures to a new id
(`vd-hubdeck-2`, `-3`, ...), with the new action in **Default**, and registers the deck again under
that id, because OpenDeck's window only reads a deck's profile the first time it sees its id.

Each plugin writes a small `status.json` to its own folder while it runs (version, process id,
what it found of the other side), which the other plugins read to explain what's missing. The
StreamController plugin's includes a timestamp instead of relying on its process id, which means
nothing outside the Flatpak sandbox.

## Environment variables

For unusual setups. Set them in the environment of the app that starts the plugin (OpenDeck,
HubDeck or StreamController). OpenDeck's Flatpak doesn't pass its environment on to Node plugins,
so they have no effect there.

| Variable | Read by | Effect |
| --- | --- | --- |
| `DECKLINK_HUBDECK_FOLDER` | OpenDeck and StreamController plugins | HubDeck's data folder |
| `DECKLINK_DEBUG=1` | All three plugins | Debug lines on, like `debug.txt` |
| `DECKLINK_OPENDECK_FOLDER` | OpenDeck and HubDeck plugins | OpenDeck's config folder |
| `DECKLINK_STREAMCONTROLLER_FOLDER` | HubDeck plugin | StreamController's data folder |

## Tests

The tests start the OpenDeck plugin the way OpenDeck does, against a stand-in OpenDeck and a
stand-in HubDeck that answers as a real HubDeck test copy did (`test/fixtures`). For the HubDeck
plugin they also play HubDeck's plugin host and settings panel (`test/fake-hubdeck.mjs`,
`test/e2e-deck.mjs`; the HubDeck and OpenDeck source files they follow are named at the top of
each). `test/hubdeck-page.mjs` and `test/opendeck-page.mjs` run the scripts of the two settings pages
without a browser, for the unit tests.

```bash
npm install
```

```bash
npm test
```

`npm test` first reads every JavaScript and Python file for syntax errors (`test/syntax.mjs`), then
runs the suites one after the other. They can also run at the same time in one checkout: each runs
the plugins from a copy in a temporary folder. GitHub runs `npm test` for every push and pull
request (`.github/workflows/test.yml`), on Linux with Node 22 and 24 and Python 3.10 and 3.14.

It also runs the StreamController plugin's tests (`test/sc/test_plugin.py`, standard library only)
and `test/e2e-sc.mjs`, which runs the HubDeck plugin against the StreamController plugin's link and
deck side, without StreamController itself. `test/sc/standin_app.py` has stand-ins
for StreamController and GTK, so that `main.py`, `hubdeck_action.py` and `sc_deck.py` can be loaded
without either. These tests need `python3` (3.10 or later); without it they're skipped with a
message. Two of them draw keys and are skipped if that Python can't use librsvg, as on GitHub. To run only the
Python tests:

```bash
python3 -m unittest discover -s test/sc
```

Two more checks run against a real HubDeck test copy, started with `HUBDECK_AUTOMATION=<folder>`.
They change that HubDeck's profiles, so they refuse to run against a HubDeck that isn't a test
copy. The test copy's `run` switch must be on: switch it on in its window, or put
`"apiRun": true` into `settings.json` in its data folder before starting it. The checks stop with
that instruction if it's off.

The first runs the OpenDeck plugin against the test copy. A HubDeck with only one hub skips the
hub-2 checks and says so:

```bash
npm run check:hubdeck -- /path/to/test-copy-data
```

The second runs the HubDeck plugin: it installs the plugin into the test copy (asking for a
HubDeck restart the first time), sets up a profile of controls set to **OpenDeck or
StreamController action**, and drives the OpenDeck plugin against the stand-in OpenDeck. It reads
the pictures on HubDeck's keys back with `GET /api/deck/keys` (HubDeck only draws them while its
window is open), and saves them to a second folder if you give one:

```bash
npm run check:hubdeck-deck -- /path/to/test-copy-data /path/to/pictures
```
