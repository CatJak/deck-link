# Progress: Deck Link 0.4.0, StreamController in both directions (not finished)

Written 2026-12-19, when work stopped at the owner's request. Everything below is on the branch
`wip/streamcontroller`; `main` is still 0.3.0 (5ef7c4f). No pull request is opened until everything
is done (the owner, 2026-12-17).

The goal: a StreamController key or dial runs a HubDeck control or any HubDeck action (direction
A), and a HubDeck control runs a StreamController action (direction B), with the same tabs as for
OpenDeck: "Already set in ..." and "Any ... action". Version 0.4.0.

## 1. State of the work

Nothing of this branch has run in the real StreamController yet. `npm test` passes again (see 4).

### Step log (newest last)

- Step 1 done: `npm test` green again (23 unit, 27 + 39 end-to-end checks, stand-ins). Changes:
  version 0.4.0 in the tests; the HubDeck half now asks for Deck Link's OpenDeck plugin 0.4.0
  (`NEEDS`, opendeck-side.mjs; the repository keeps one version for all halves); the deck test
  gives the HubDeck half an empty StreamController folder (`DECKLINK_STREAMCONTROLLER_FOLDER`);
  the start line and the OpenDeck half's loop-guard line in the tests follow the new wording
  ("HubDeck's Deck Link action", as the HubDeck action is renamed); the real-HubDeck deck check
  reads the action's name from the manifest. The action's name is in one place now:
  `Actions[0].Name` of the HubDeck half's manifest.json (words.mjs reads it). No OpenDeck
  behaviour changed.
- Step 2 done (not yet looked at in a real HubDeck): the HubDeck settings page for both apps
  (`pi/pi.js`, `pi/index.html`, `pi/pi.css`): an "App" row with "OpenDeck" and
  "StreamController", each saying how its link stands ("linked", "not found", "Deck Link not
  installed", "not running", "not linked", "· this control"); the page asks both apps for their
  state, chooses the app by itself (the control's pick; else the only one linked; else the only
  one installed) until the owner clicks one; tabs, lists, notes and the deck list name the chosen
  app; a group without a place has no " · "; StreamController copies say "A copy of Row 1 · key 2
  of the page Main."; a StreamController action's settings are fields (a list for `values`, a
  tick box for booleans, numbers, JSON for objects, text) with "Save in StreamController"
  (`configure`). The daemon-only limit is said in the StreamController deck note and in "What
  Deck Link checks". `npm test` still passes (23, 27, 39).
- Step 3 done (stand-ins only, no StreamController): tests of the StreamController plugin.
  `test/sc/test_plugin.py` (27 Python tests, standard library only): its HubDeck lists against
  the OpenDeck plugin's (the same fixtures through both, Node run beside it); its HubDeck client
  against a Python stand-in of HubDeck's API (`test/sc/standin.py`, the twin of
  `fake-hubdeck.mjs`): folders, quit and return on another port, wrong token, no `run`, Flatpak
  hints; key runs (down and up in order, release only after a push HubDeck took, turns, nothing
  picked, failures and the loop guard each logged once); the link against the HubDeck half's own
  `lib/link.mjs` (linked both ways, OpenDeck's proof word refused once, the token in no log); the
  deck side with a stand-in deck (HubDeck's plugin missing / too old / found, presses and turns,
  letting go when the link ends, "Already set" and "Any" picks, own action refused, full deck,
  keys no HubDeck control uses taken off, settings seen and changed). `test/e2e-sc.mjs` (16
  checks): the real HubDeck half under `FakePluginHost` with the Python plugin's real link, client
  and deck side (`test/sc/standin_plugin.py`, stand-in deck): every state of the page (not found,
  not installed, too old, not running, running without the plugin), linked, both tabs, a set pick
  and an "any" pick on the dial, press / hold / release, turns, the picture, settings seen and
  changed, a StreamController key running a HubDeck control, the loop guard (one line),
  StreamController quitting and coming back, HubDeck's plugin dying while a key is held (let go,
  one line), StreamController first and HubDeck later on a new port, OpenDeck's controls
  untouched, no token in any log or status file. Both are in `npm test` now (e2e-sc runs the
  Python tests first; it skips with a line when there is no `python3`). One fix from them:
  `status.json` is written again right after the deck is added (it said `deck: false` for up to
  5 s). `npm test`: 23 unit, 27, 39, 27 Python, 16 StreamController checks, all pass.

### Written; run only with stand-ins (step 3), not yet in StreamController

The StreamController plugin, folder `io_github_catjak_decklink/` (the folder name is also its id:
StreamController imports a plugin as `plugins.<folder>.main`, so the name must be a Python
identifier, and in its daemon-only mode it finds plugins to load by the id in action ids, which must
match the folder):

- `main.py`: the plugin (`DeckLink(PluginBase)`). Registers the action "HubDeck action"
  (`io_github_catjak_decklink::HubDeckAction`, keys and dials, not touchscreen); makes the HubDeck
  client, the deck and the link; starts the link once `gl.deck_manager` exists (plugins load before
  the decks, see 2.1); redraws keys when HubDeck comes back; stops on StreamController's `AppQuit`
  signal. Keeps `hubdeck-folder` and `made` in the plugin's settings. Debug lines with a file
  `debug.txt` in the folder or `DECKLINK_DEBUG=1`. Logs go to StreamController's log
  (`<data>/logs/logs.log`) as `Deck Link: ...`. Stops early if StreamController disabled the
  plugin (`self.registered` false).
- `manifest.json` (version 0.4.0, minimum-app-version and app-version `1.5.0-beta.16`),
  `attribution.json` (CatJak, GPL-3.0-only), `locales/en_US.json` (empty, only so StreamController
  does not warn), `assets/key.png`, `assets/action.png` (rendered from Deck Link's own
  `icons/key.svg` and `icons/action.svg`; no logo of another project).
- `decklink/hubdeck.py`: port of the OpenDeck half's `lib/hubdeck.mjs` (HubDeck's HTTP API on
  127.0.0.1 with the bearer token from `api-token`, port from `api-http-port`; `http.client`, not
  urllib, so proxy variables are not used; one log line per change of health).
- `decklink/hubdeck_lists.py`: port of `lib/hubdeck-lists.mjs` (groups, picks, run bodies, looks).
- `decklink/hubdeck_keys.py`: what a HubDeck action key does, without StreamController:
  `HubDeckService` (catalog, lists, pictures, cached) and `KeyRuns` (one worker thread per key;
  down/up/turn in order; release only after a push HubDeck took; turns clamped to ±127; loop guard
  on Deck Link's own deck, logged once; failures logged once; `ran()` callback to redraw after a
  run).
- `decklink/hubdeck_action.py`: the ActionCore subclass (EventAssigners: Key/Dial DOWN → down, UP →
  up, Dial TURN_CW/TURN_CCW → turn ±1), HubDeck's picture with `set_media(image=...)`, fallback
  `assets/key.png` plus a short label, `show_error(1)` for a press that went nowhere; and the GTK
  settings area below the action (`get_custom_config_area`): status with plain fixes, "Runs" with
  HubDeck's picture, Find and Refresh, toggle tabs "Already set in HubDeck" / "Any HubDeck action",
  a list with HubDeck's pictures loaded in the background, the picked action's own parameters
  (Adw.ComboRow / SpinRow / EntryRow, JSON for unknown types, `when` visibility), HubDeck's data
  folder.
- `decklink/link.py`: the link client in Python, the same handshake as `lib/link.mjs` with the
  proof word `streamcontroller` instead of `opendeck`; reads
  `<HubDeck data>/deck-link/streamcontroller/link.json`; the token is never logged.
- `decklink/deck_side.py`: port of `LinkedDeck` (lib/deck.mjs of the OpenDeck half) without
  StreamController imports: finds HubDeck's Deck Link plugin (needs 0.4.0, says so once if older or
  missing, and about 0.2's plugin), adds the deck once it is found, sends `hello` (with `app`: the
  StreamController version), `deck`, `image`, `slots`, `pressed`; answers `list`, `place`,
  `inspect` and the new `configure`; lets go of held keys when the link ends; status file every
  5 s (`status.json` in the plugin folder: version, time, linked, StreamController version,
  where it looked for HubDeck, daemon-only, Flatpak network).
- `decklink/sc_deck.py`: the deck "HubDeck (Deck Link)" in StreamController (see 2.2): a FakeDeck
  subclass (Stream Deck +, fixed 4 x 8 keys, 4 dials, serial `decklink-hubdeck`) whose pictures go
  to HubDeck; a DeckController subclass that only ever shows Deck Link's own page file
  (`<data>/settings/plugins/io_github_catjak_decklink/HubDeck (Deck Link).json`, outside the pages
  folder, screen saver off) and logs once when asked to show another page; presses through
  `controller.event_callback`; the lists for HubDeck's page (pages by name, pictures of shown pages
  as drawn now, else the key's own image; every registered plugin's actions with descriptions and
  settings from `actions.json`); put / take / inspect / configure changing the page the way
  StreamController's own assistant does; watches the page file to resend `slots`; adds the deck
  again if StreamController drops it.
- `decklink/flatpak.py`: reads `/.flatpak-info`; the exact `flatpak override` commands.

HubDeck half (`io.github.catjak.decklink.for-hubdeck.sdPlugin`), changed:

- `lib/link.mjs` (same file copied to the OpenDeck half): `LinkServer` and `LinkClient` take
  `side` (proof word, default `opendeck`) and `peer` (name in log lines, default `OpenDeck`).
  OpenDeck behaviour unchanged.
- `lib/streamcontroller-side.mjs` (new): StreamController's data folders, whether Deck Link's
  StreamController plugin is installed, its version, whether it runs (status file younger than
  20 s, else a process whose `comm` is `StreamControlle`/`StreamController`), Flatpak facts.
- `lib/words.mjs`: `standingOf` takes `app`; new `scStatusOf`, `scChainOf`, `SC_TITLES`
  (away: "Not\nlinked"), `scLog`, `flatpakHint`, `APPS`, `appOf`, `ACTION_NAME`. OpenDeck texts
  unchanged except the 0.2 line, which now names the renamed action.
- `lib/controls.mjs`: one class for either app (`app` option); "OpenDeck" in texts is the app's
  name; settings get `app: "streamcontroller"` for StreamController (none for OpenDeck, as in 0.3);
  `summary()`; page message `configure`; answer `configured`.
- `lib/apps.mjs` (new): routes HubDeck's events by the control's `app`, gives each Controls its own
  host, tells the old app a control went away when it is picked for the other, marks every message
  to the page with `app` and every `state` with `apps` (how both links stand).
- `plugin.mjs`: a second LinkServer in `deck-link/streamcontroller` (OpenDeck's stays in
  `deck-link`), two Controls, the router.
- `manifest.json`: 0.4.0; action renamed "OpenDeck or StreamController action" (same UUID, so
  existing controls keep working).

OpenDeck half: `lib/deck.mjs` `#used` skips controls whose params say `app: "streamcontroller"`;
`lib/action.mjs` loop-guard line says "HubDeck's Deck Link action"; manifest 0.4.0.
`package.json` and `package-lock.json` 0.4.0.

### Not started

- The run in the real StreamController (section 5) with screenshots of every state of both
  settings UIs, and the run of both directions against a real HubDeck test copy.
- README.md (install and use; "Licences and credits"), docs/TESTING.md (numbered steps, each
  command in its own `bash` block), HANDOFF.md (0.4.0; record that 0.3.0 passed on the owner's
  real MasterHUB and Stream Deck on 2026-12-19, in the owner's words "it passed the test it works
  great"; built / verified / not verified / next / open points; keep the no-pull-request line).

## 2. Findings from the sources

StreamController read at commit 0f43996 (2026-09-21; reports `app_version` 1.5.0-beta.16). Its
`src/backend/DeckManagement`, `PageManagement` and `PluginManager` are identical to the tag
`1.5.0-beta.16`. `FakeDeck` before beta.16 (beta.15) is a fixed 2 x 4 deck without the model
emulation this plugin uses, so 1.5.0-beta.16 is the minimum. Licence: GPL-3.0-or-later (file
headers "Author: Core447"). Also read: OSPlugin b7c719b and DeckPlugin 14924f3 (GPL-3.0,
attribution Core447; both have `actions.json`), PluginTemplate cb4f505 (MIT, "Copyright (c) 2023
Core447").

### 2.1 Plugins, events, drawing, threads

- Loading: `PluginManager.load_plugins` imports `plugins.<folder>.main` (line 110), then makes an
  object of each `PluginBase` subclass (`init_plugins`). `PluginBase.register()` reads
  `manifest.json` (`id`, `name`, `github`, `version`, `minimum-app-version`, `app-version`); the
  major of `app-version` must equal StreamController's, else the plugin is disabled. A second
  plugin with the same `name` is refused. Plugin settings: `<data>/settings/plugins/<folder>/
  settings.json` (`{"file-version": "2.0", "settings": {...}}`).
- Order at start (main.py): `create_global_objects` loads plugins and builds `action_index`, then
  `load()` makes `gl.deck_manager` and loads the decks, then the GTK app runs. So a plugin cannot
  add a deck in its `__init__`; this plugin waits for `gl.deck_manager` and then uses
  `GLib.idle_add`.
- Daemon-only (`--daemon-only`, which StreamController's autostart uses, both the Flatpak portal
  and the desktop file): only plugins whose ids appear in action ids of the default pages (or of
  all pages in `<data>/pages` when no default pages are set) are loaded at start
  (`get_referenced_plugin_ids_from_pages`, main.py lines 162-205); the rest load when the window
  is opened (`app.py` `ensure_ui_services`). So direction B alone works after login only once
  StreamController's window was opened, or if one of the owner's pages has a "HubDeck action".
  Not solved; the HubDeck page says so (`not-started` text). Never write `default-pages`: it
  changes what loads.
- Actions: `ActionHolder(plugin_base, action_core, action_id_suffix, action_name, icon,
  action_support, description, settings_schema)`; id `<plugin id>::<suffix>`. `ActionCore`:
  `on_ready`, `set_media(image=PIL)` (returns unless the action is present and has image control),
  `set_label`/`set_center_label`, `show_error(duration)`, `get_settings`/`set_settings` (saves the
  page), `get_custom_config_area()` (a GTK widget appended below the action in the window,
  ActionConfigurator.py line 225), `add_event_assigner(EventAssigner(id, ui_label, callback,
  default_events))`. Events: `Input.Key.Events.DOWN/UP/SHORT_UP/HOLD_START/HOLD_STOP`,
  `Input.Dial.Events.DOWN/UP/TURN_CW/TURN_CCW/...`. Methods that draw raise unless `on_ready` was
  called (`raise_error_if_not_ready`). `on_removed_from_cache` is called when a page reload drops
  the object.
- Threads: the deck's reader thread calls `DeckController.event_callback(identifier, ...)`
  (line 933); StreamController's own key grid calls it from the main thread
  (`KeyGrid.simulate_press`: True, then False after 100 ms; DialBox: TURN ±1, PUSH 1/0), and
  `trigger_action` from a thread of its own. Action handlers run on threads of their own. Page
  changes ("Must run on the main thread") are done like `InputConfigurator.apply_spec`
  (src/backend/AI/InputConfigurator.py lines 541-597): change `page.dict`, `page.save()`,
  `page.load()`, `page.reload_similar_pages(identifier=..., reload_self=True)` on GTK's main
  thread. Signals other than `AppQuit` are delivered with `GLib.idle_add`.
- Keys: `ControllerKey.event_callback(press_state)` (line 3241). Dials:
  `ControllerDial.event_callback` (line 3801): PUSH True/False → DOWN and HOLD_STOP or SHORT_UP,
  UP; TURN gives one TURN_CW/TURN_CCW per call whatever its value, so n ticks are n calls. Key
  index to coordinates row by row (`Index_To_Coords`, line 3152): `x = index % cols`,
  `y = index // cols`, identifier `"xxy"`.
- Drawing: `MediaPlayerSetImageTask` calls `deck.set_key_image(index, native JPEG)` (line 278);
  the Stream Deck + strip: `deck.set_touchscreen_image(native, x_pos, y_pos, width, height)`
  (line 189), 800 x 100, one quarter per dial (`get_dial_image_area`, line 3619). Current images:
  `ControllerKey.get_current_image()` (3285), `ControllerDialState.get_rendered_touch_image()`
  (4144).
- `actions.json` at a plugin's root (`{"plugin": {...}, "actions": {"<suffix or id>":
  {description, requirements, settings: {key: {type, required, default, description, example,
  values}}}}}`), read by src/backend/AI/ActionDocs.py; `ActionHolder.settings_schema` is the same
  in code. Many plugins have neither; their settings can only be set in StreamController's window.

### 2.2 Direction B: a HubDeck control runs a StreamController action

- No API runs another key's action off-screen. Pressing the owner's own key in place needs its
  page shown on a deck (DeckPlugin's emulate actions switch pages), and building `Page` objects
  for no deck is unsafe: actions call `self.get_input()` → `deck_controller.get_input(...)` on the
  deck they think they are on (ActionCore.py line 122).
- What works by the source (not yet run): an extra deck. `DeckManager.add_newly_connected_deck`
  (line 247) takes any object with a StreamDeck's methods; `Subclasses/FakeDeck.py` emulates a
  model without hardware (`emulated_class`, beta.16). Deck Link's deck subclasses it and keeps the
  pictures; its DeckController subclass loads only Deck Link's page. "Already set" copies a key's
  dict from the owner's page (`page_manager.get_page_data`) onto that page; "Any" puts a new
  `{"id": <action id>, "settings": {}}` there; both with the apply_spec sequence. Each copy is then
  a normal action object of its plugin on a normal deck.
- Risks found: a copied "Change Page" (DeckPlugin main.py lines 164-187) changes the page of its
  own deck unless it names a deck: Deck Link's controller refuses other pages and logs once.
  WindowGrabber only switches decks listed in a page's settings. While the screen is locked
  StreamController ignores presses (`allow_interaction`), HubDeck's too. The screen saver is off on
  Deck Link's page (a press during it would only wake the deck). `DeckManager.on_resumed` (used
  only with `beta-resume-mode` off) drops decks it cannot find on USB: Deck Link adds its deck
  again. The deck shows in StreamController's window and page list as any deck does.
- Pictures for "Already set": pages shown on a deck now give their keys as drawn; others give the
  key's own image file if it has one, else none.
- `RemoteDeckManager` is an unauthenticated HTTP server on 0.0.0.0:8765 for development; not used.

### 2.3 Flatpak

StreamController's manifest in its source (`com.core447.StreamController.yml`) has
`--filesystem=home` and `--share=network` (and `--device=all`, several `--talk-name`s). So the
plugin can read `~/.local/share/dev.hubdeck.app` and reach 127.0.0.1 without an override. Inside
the Flatpak `XDG_DATA_HOME` is `~/.var/app/com.core447.StreamController/data`, so `hubdeck.py`
tries `~/.local/share/dev.hubdeck.app` explicitly. StreamController's data folder is
`~/.var/app/com.core447.StreamController/data` in the Flatpak and from source alike (globals.py),
unless `data-path` in `~/.var/app/com.core447.StreamController/static/settings.json` or `--data`.
If a user override removes access, the commands are
`flatpak override --user --share=network com.core447.StreamController` and
`flatpak override --user --filesystem=~/.local/share/dev.hubdeck.app:ro com.core447.StreamController`
(in `decklink/flatpak.py`; not tested in a real Flatpak). Process ids inside a Flatpak are of its
own namespace, so the HubDeck half judges "running" by the status file's time, and by
`/proc/*/comm` = `StreamControlle` (StreamController sets its title with `setproctitle`; Linux
keeps 15 characters). The Flathub manifest itself could not be fetched (Flathub blocked here).

### 2.4 nekename/streamcontroller-opendeck

https://github.com/nekename/streamcontroller-opendeck, read at c13e9bb (2025-11-26). Licence
GPL-3.0 (LICENSE.md; attribution.json: copyright "nekename"). Manifest id `me_amankhanna_opendeck`,
name "OpenDeck for StreamController", action "OpenDeck Button" (suffix `OpenDeckButton`). It
connects to OpenDeck at `ws://<LAN address>:57116` as `opendeck_alternative_elgato_implementation`
and, on every `ChangePage` signal, registers each StreamController deck with OpenDeck as device
`"sd-" + serial`, named `deck_type() + " (StreamController)"`. With both installed it would also
register Deck Link's StreamController deck in OpenDeck, as `sd-decklink-hubdeck` named
"HubDeck (Deck Link) (StreamController)". No clash with Deck Link's OpenDeck ids `vd-hubdeck*`
(OpenDeck half `isOwnDeck` matches `^vd-hubdeck(-\d+)?$` only) and none with our id/name/action
(`io_github_catjak_decklink`, "Deck Link", "HubDeck action"). Not a defect to fix; worth one line
in the README.

## 3. Copied or adapted passages

None. Everything in the StreamController plugin was written for Deck Link; the Python files are
ports of Deck Link's own JavaScript (same author, same licence). Nothing was copied from
streamcontroller-opendeck, StreamController, OSPlugin, DeckPlugin or PluginTemplate; their code
was only read to learn the APIs. The README's "Licences and credits" still has to name them as
read references with their licences (2.4 and the top of 2).

## 4. What was run

- Stand-ins: `npm test` passes on this branch (step 3): 23 unit tests, 27 end-to-end checks of
  the OpenDeck half, 39 deck checks, 27 Python tests of the StreamController plugin, 16
  StreamController end-to-end checks (stand-in deck, real HubDeck half).
- The Python files: `decklink/deck_side.py`, `link.py`, `hubdeck.py`, `hubdeck_keys.py`,
  `hubdeck_lists.py`, `flatpak.py` run in those tests; `main.py`, `sc_deck.py` and
  `hubdeck_action.py` need StreamController and have not run yet.
- Real HubDeck test copy: not run on this branch. On 0.3.0: `node test/hubdeck-check.mjs <data>`
  24 passed / 5 skipped, `node test/hubdeck-deck-check.mjs <data>` 20 passed.
- Real StreamController: started from source (commit above) under Xvfb with one fake Stream
  Deck +, three times, without Deck Link's plugin: its window, the welcome dialog and "No Pages
  Available" showed; nothing of this plugin was run in it yet.

## 5. How the real StreamController run was set up (to rebuild it)

The host had no GTK 4 / libadwaita new enough for StreamController (it needs Adw 1.7 or later),
and Flathub could not be reached, so StreamController ran from source in an Ubuntu 26.04
("resolute") root made with debootstrap, under Xvfb.

1. `debootstrap resolute <root> http://archive.ubuntu.com/ubuntu`; apt sources `main universe`
   plus `resolute-updates`; remove any apt proxy file that breaks signatures.
2. In the root: `apt-get install python3 python3-venv python3-pip python3-dev python3-gi
   gir1.2-gtk-4.0 gir1.2-adw-1 gir1.2-xdp-1.0 gir1.2-xdpgtk4-1.0 libdbus-1-dev build-essential
   git xdotool imagemagick x11-utils dbus` (GTK 4.22.4, Adw 1.9.1, Python 3.14.4).
3. `git clone https://github.com/StreamController/StreamController` (commit 0f43996);
   `python3 -m venv --system-site-packages /opt/scvenv`; `/opt/scvenv/bin/pip install -r req.txt`
   where req.txt is its `requirements.txt` without PyGObject, pycairo, memray, the stubs,
   pipenv, virtualenv, meson, patchelf, build, installer and pip-review.
4. A runner that enters the root with private bind mounts of /proc, /sys, /dev, /dev/pts, the
   scratch folder and /tmp/.X11-unix (`unshare --mount --propagation private` + `chroot`, clean
   env), then: `HOME=<scratch>/sc/home DISPLAY=:99 GDK_BACKEND=x11 XDG_RUNTIME_DIR=<scratch>/sc/
   runtime NO_AT_BRIDGE=1 GSK_RENDERER=cairo LIBGL_ALWAYS_SOFTWARE=1 dbus-run-session --
   /opt/scvenv/bin/python main.py --devel --data <scratch>/sc/data` from the StreamController
   folder. `Xvfb :99 -screen 0 1920x1080x24 -nolisten tcp` on the host.
5. A fake deck: `<data>/settings/settings.json` =
   `{"dev": {"n-fake-decks": 1, "fake-deck-types": ["Stream Deck +"]}}`.
6. Install plugins as a user would: copy `io_github_catjak_decklink/` (and OSPlugin / DeckPlugin
   for real actions to pick) into `<data>/plugins/`.
7. HubDeck test copy: HubDeck's debug build (`/home/user/hubdeck`, branch feature/run-action,
   `target/debug/hubdeck`) started with HOME and XDG folders under a test root,
   `HUBDECK_AUTOMATION=<root>/data`, `HUBDECK_VIRTUAL_MODULES=base@6.1.4.4,keys@6.2.3,dial@6.1.3.4,
   knobs@6.1.4.3,rollers@6.3.3,faders@6.3.4`, `HUBDECK_NO_GPU=1`,
   `WEBKIT_DISABLE_COMPOSITING_MODE=1`, `DISPLAY=:99`, under `dbus-run-session`; plugins copied
   into `<root>/data/plugins` before start (the checks also need HubDeck's
   `plugins/example-counter`). To let StreamController's plugin find it at the usual place, link
   `<sc HOME>/.local/share/dev.hubdeck.app` to `<root>/data` (or set the folder in the action's
   settings). Run tests with `TMPDIR` in the scratch folder.

## 6. Next steps, in order

1. (done) Fix the tests for 0.4.0 and the rename; make `npm test` green again.
2. (done) Write the HubDeck settings page changes.
3. (done) Python unit tests and a Node e2e test of the StreamController path with stand-ins, in
   `npm test`.
4. Rebuild the StreamController run (section 5); install the plugin; fix what breaks at import
   and start; check the deck "HubDeck (Deck Link)" appears, presses, turns and pictures reach
   HubDeck, "Already set" and "Any" put actions on it, `configure` saves settings; direction A
   through StreamController's own window (bind "HubDeck action", pick in both tabs, press with
   StreamController's key grid, dial scroll and double-click); loop guard (one log line); both
   orders of starting; either app quitting and coming back; HubDeck plugin too old; HubDeck not
   running. Screenshots of every state of both settings UIs with descriptive names.
5. The real HubDeck checks again (`hubdeck-check` 24/5, `hubdeck-deck-check` 20), with the
   renamed action.
6. README, docs/TESTING.md, HANDOFF.md (section 1); then small commits by topic.

## 7. Open questions for the owner

- Which StreamController do you run (Flatpak from Flathub, or from source), and which version
  (StreamController: Settings or About)? This plugin needs 1.5.0-beta.16 or later.
- StreamController started at login runs without its window and loads only the plugins its pages
  use. Is it acceptable that HubDeck's controls reach StreamController only after its window has
  been opened once, or after one of your pages has a "HubDeck action"? (No way around it was found
  that leaves your pages and settings untouched.)
- The HubDeck action is renamed "OpenDeck or StreamController action" (same id, existing controls
  keep working). Is that name right for you?
- Deck Link's deck shows in StreamController's window and page list like a real deck. Fine?
