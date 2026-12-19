# Progress: Deck Link 0.4.0, StreamController in both directions

Started 2026-12-19, when work stopped at the owner's request; brought up to date after each step
since. The work was done on the branch `wip/streamcontroller` and is on `main` since 2026-12-19;
`HANDOFF.md` is the current state, this file the record of how the work went.
No pull request is opened until everything is done (the owner, 2026-12-17).

The goal: a StreamController key or dial runs a HubDeck control or any HubDeck action (direction
A), and a HubDeck control runs a StreamController action (direction B), with the same tabs as for
OpenDeck: "Already set in ..." and "Any ... action". Version 0.4.0.

The owner's StreamController (answer to section 7, 2026-12-19): the Flatpak
`com.core447.StreamController`, version 1.5.0-beta.16, exactly this plugin's
`minimum-app-version`. The Flatpak is the main case; from source is the second.

## 1. State of the work

All six steps of section 6 are done: both directions ran in the real StreamController from
source (the tag 1.5.0-beta.16 at the end) against a real HubDeck test copy, the real HubDeck checks
of the OpenDeck path pass on this branch, and README, docs/TESTING.md and HANDOFF.md are written for
0.4.0. The Flatpak itself was not run (section 2.3); docs/TESTING.md step 4 has the commands that
settle it on the owner's computer. What is left is the owner's test (HANDOFF.md, "Next steps")
and the open questions of section 7.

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
- Step 2 done: the HubDeck settings page for both apps (`pi/pi.js`, `pi/index.html`,
  `pi/pi.css`): an "App" row with "OpenDeck" and "StreamController", each saying how its link
  stands; the page chooses the app by itself (the control's pick; else the only one linked; else
  the only one installed) until the owner clicks one; tabs, lists, notes and the deck list name the
  chosen app; a StreamController action's settings are fields with "Save in StreamController"
  (`configure`). The daemon-only limit is said in the deck note and in "What Deck Link checks".
- Step 3 done (stand-ins): `test/sc/test_plugin.py` (Python, standard library only) and
  `test/e2e-sc.mjs` (the real HubDeck half under `FakePluginHost` with the Python plugin's real
  link, client and deck side, `test/sc/standin_plugin.py`); both in `npm test`.
- Step 4 done: the real StreamController run (section 4 lists what ran, section 8 the
  screenshots). Fixes it brought, each with a test:
  1. `status.json`: the heartbeat and the link's thread wrote it at once
     (`[Errno 2] ... status.json.<pid>.tmp`); now one lock and `write_json` (deck_side.py).
  2. HubDeck's window keeps the first settings of a settings page it reuses for the next control
     set to the same action (HubDeck: app/src/components/Inspector.tsx, `SdInspector`, `first`),
     so the page opened for keys.3 sent keys.0's settings. The HubDeck half now takes whose
     control it is from HubDeck's own events (`owner`, `controller`, lib/apps.mjs) before the
     page's settings (lib/controls.mjs). A HubDeck defect, worked around here.
  3. "Any StreamController action" picked for a knob went onto a key of Deck Link's deck: the
     page now sends the control's kind with the pick (pi.js), and a control met first at a pick
     takes it (controls.mjs `#pick`).
  4. HubDeck's Deck Link plugin replaced by a newer version in the same folder (0.3.0 by 0.4.0,
     which is what the owner will do) was not noticed until StreamController restarted, because
     the first find was kept. It is looked for again at each try now (deck_side.py `_link_path`;
     the Python test no longer resets the cache by hand).
  5. The page's "running, but it has not loaded Deck Link's plugin" now also says to quit and
     start StreamController if the plugin was put in while it ran (StreamController loads plugins
     at start and when its window first opens: main.py `load_plugins`, src/app.py).
  6. StreamController older than the plugin's `minimum-app-version` turns the plugin off
     (PluginBase.py `register`); that was only in StreamController's log. The plugin now writes a
     status file saying so while StreamController runs (main.py `_disabled_heartbeat`), and
     HubDeck's page shows "StreamController: too old for Deck Link" with the Flatpak's update,
     kill and run commands; "too new" for a newer major version. StreamController compares only
     the base version ("1.5.0" of "1.5.0-beta.16", `_get_parsed_base_version`), so an older 1.5.0
     beta loads the plugin: the plugin logs one line then, and the page adds a line when linked.
  `npm test` after step 4: 23 unit tests, 27 end-to-end checks, 39 deck checks, 29 Python tests,
  16 StreamController checks, all pass.
- Step 5 done: the real HubDeck checks against the same test copy, with StreamController running
  and linked to the same HubDeck plugin the whole time: `node test/hubdeck-check.mjs <data>` 24
  passed, 0 failed, 5 skipped (hub 2: this HubDeck build has no hubs of its own);
  `node test/hubdeck-deck-check.mjs <data> <pictures>` 20 passed, 0 failed (the renamed action
  listed by its manifest name; when the check stopped HubDeck's plugin, StreamController's side
  linked again by itself on the new port). The current link token is in no log and no status file.
- Step 6 under way (docs). Found while writing them: started without its window, StreamController
  looks for the plugins to load only on the decks' default pages when any is set, else on all
  pages (main.py `get_referenced_plugin_ids_from_pages`). The HubDeck page's two lines about it
  (words.mjs `scChainOf`, pi.js deck note) say so now. `npm test` again: 23 unit tests, 27 + 39
  end-to-end checks, 29 Python tests, 16 StreamController checks, all pass.
- Step 6, README and docs/TESTING.md done. README: the three plugins, a section "StreamController"
  (what you need with `flatpak info`, install into the Flatpak's plugins folder with `flatpak
  kill` / `flatpak run`, the two `flatpak override` commands, using it, HubDeck's controls running
  StreamController's actions, limits, what a too old StreamController looks like, what to do when
  something doesn't work), "Tested on" for 0.4.0, the plugin's files under Development, and
  "Licences and credits" (nothing copied; what was read, with licences and holders). The action's
  old name stays where it describes 0.3.0. docs/TESTING.md: steps 1 to 17 for StreamController,
  the version check first and the Flatpak checks of 2.3 as step 4; OpenDeck's steps follow as 18
  to 39, with the ones that show OpenDeck still works named; step 40 what to send back.
- Step 6, HANDOFF.md done: state 0.4.0; 0.3.0 passed on the owner's MasterHUB and Stream Deck on
  2026-12-19 ("it passed the test it works great"); the owner's StreamController (Flatpak
  1.5.0-beta.16); built, verified by kind, only read in source (the Flatpak), not verified, found
  outside Deck Link, open points and next steps; the line that no pull request is opened until
  everything is done is kept.

### What exists

The StreamController plugin, folder `io_github_catjak_decklink/` (the folder name is also its id:
StreamController imports a plugin as `plugins.<folder>.main`, so the name must be a Python
identifier, and in its daemon-only mode it finds plugins to load by the id in action ids, which must
match the folder):

- `main.py`: the plugin (`DeckLink(PluginBase)`). Registers the action "HubDeck action"
  (`io_github_catjak_decklink::HubDeckAction`, keys and dials, not touchscreen); makes the HubDeck
  client, the deck and the link; starts the link once `gl.deck_manager` exists; redraws keys when
  HubDeck comes back; stops on StreamController's `AppQuit` signal. Keeps `hubdeck-folder` and
  `made` in the plugin's settings. Debug lines with a file `debug.txt` in the folder or
  `DECKLINK_DEBUG=1`. Logs go to StreamController's log (`<data>/logs/logs.log`) as
  `Deck Link: ...`. When StreamController turned it off: one line and the status heartbeat only.
- `manifest.json` (version 0.4.0, `minimum-app-version` and `app-version` `1.5.0-beta.16`),
  `attribution.json` (CatJak, GPL-3.0-only), `locales/en_US.json`, `assets/key.png`,
  `assets/action.png` (rendered from Deck Link's own icons; no logo of another project).
- `decklink/hubdeck.py`, `hubdeck_lists.py`, `hubdeck_keys.py`: ports of the OpenDeck half's
  HubDeck client, lists and key runs. `hubdeck_action.py`: the ActionCore subclass and its GTK
  settings area. `link.py`: the link client (proof word `streamcontroller`). `deck_side.py`: the
  deck's side of the link (port of `LinkedDeck`), status file, version checks. `sc_deck.py`: the
  deck "HubDeck (Deck Link)" (FakeDeck subclass, Stream Deck +, 4 x 8 keys, 4 dials, serial
  `decklink-hubdeck`; its own page file
  `<data>/settings/plugins/io_github_catjak_decklink/HubDeck (Deck Link).json`). `flatpak.py`:
  reads `/.flatpak-info`; the `flatpak override` commands.

HubDeck half (`io.github.catjak.decklink.for-hubdeck.sdPlugin`): `lib/link.mjs` (`side`, `peer`),
`lib/streamcontroller-side.mjs` (new; also `SC_APP_NEEDS` and `appAtLeast`), `lib/words.mjs`
(StreamController texts), `lib/controls.mjs` (one class for either app), `lib/apps.mjs` (new
router; `owner` and `controller` from HubDeck's events), `plugin.mjs` (a second LinkServer in
`deck-link/streamcontroller`), `pi/` (section above), `manifest.json` (0.4.0; the action renamed
"OpenDeck or StreamController action", same UUID).

OpenDeck half: `lib/deck.mjs` `#used` skips controls whose params say `app: "streamcontroller"`;
`lib/action.mjs` loop-guard line says "HubDeck's Deck Link action"; manifest 0.4.0.

## 2. Findings from the sources

StreamController read at commit 0f43996 (2026-09-21). The owner runs the tag 1.5.0-beta.16
(745b494): between the two only `src/backend/WindowGrabber` (KDE, a new MangoWM integration), the
store's pages, `GtkHelper.OriginalURL` (renamed `URLRow`, store only) and README changed; nothing
the plugin uses (main.py, globals.py, DeckManagement, PageManagement, PluginManager,
ActionConfigurator, InputConfigurator.py, ActionDocs.py, Signals, FakeDeck are the same). The last real run used the
tag. `FakeDeck` before beta.16 (beta.15) is a fixed 2 x 4 deck without the model emulation this
plugin uses, so 1.5.0-beta.16 is the minimum. Licence: GPL-3.0-or-later. Also read: OSPlugin
b7c719b and DeckPlugin 14924f3 (GPL-3.0), PluginTemplate cb4f505 (MIT).

### 2.1 Plugins, events, drawing, threads

- Loading: `PluginManager.load_plugins` imports `plugins.<folder>.main`, then makes an object of
  each `PluginBase` subclass (`init_plugins`). `PluginBase.register()` reads `manifest.json`.
  The version check (`is_app_version_matching`): the base version of `minimum-app-version` must
  not be newer than the base version of StreamController's (`1.5.0-beta.16` → `1.5.0` on both
  sides, so the owner's exact version passes; seen in the run), and the major of `app-version`
  must equal StreamController's. Otherwise: a warning in the log ("... Please update
  StreamController! ... Disabling plugin."), the plugin goes to `disabled_plugins` with reason
  `app-out-of-date` or `plugin-out-of-date`, a desktop notification "1 plugin has been disabled
  because it is no longer compatible with the current app version" with "Update All", and keys
  with its actions show "Install missing plugin" in the window (seen in the run).
- Order at start (main.py): plugins load before `gl.deck_manager` exists; the plugin waits and
  adds its deck with `GLib.idle_add`.
- Daemon-only (`--daemon-only`; the Flatpak's autostart file runs `flatpak run
  --command=/app/bin/launch.sh com.core447.StreamController --daemon-only`): only plugins whose ids
  appear in action ids of the pages are loaded at start, of the decks' default pages only if any
  is set in `settings/pages.json` (main.py `get_referenced_plugin_ids_from_pages`); the rest load
  when the window is opened (src/app.py "Load remaining plugins"). So
  direction B alone works after login only once the window was opened, or if one of the owner's
  pages has a "HubDeck action". Not solved; the page says so. Never write `default-pages`.
- Actions, events, threads, drawing, `actions.json`: as before (ActionHolder, ActionCore,
  EventAssigner; `DeckController.event_callback`; KeyGrid double-click is a press, DialBox scroll
  a turn of ±1 and double-click a push; MediaPlayer `set_key_image` and the + strip).

### 2.2 Direction B

An extra deck (FakeDeck subclass) carries copies of the owner's keys ("Already set") or new
actions ("Any"); each is a normal action object on a normal deck. Ran as written (section 4).
Risks as before: a copied "Change Page" is held to Deck Link's page (logged once); screen lock
ignores presses; the deck shows in StreamController's window and page list.

### 2.3 Flatpak (the owner's case)

Read in StreamController's source (its `com.core447.StreamController.yml`, the same at 0f43996 and
1.5.0-beta.16) and checked against it; the Flatpak itself was NOT run (Flathub is blocked here). The
Flathub build was not fetched, so the repository's manifest stands for it.

- Sandbox rights: `--filesystem=home`, `--share=network` (plus `--device=all`, talk names).
  `--share=network` keeps the host's network namespace, so 127.0.0.1 is the same inside and out.
- Paths, both resolving to the same real file (Flatpak mounts the home folder and the app's own
  `~/.var/app/<id>` at their own paths):

  | File | Written by | Read by |
  |---|---|---|
  | `~/.local/share/dev.hubdeck.app/api-token`, `api-http-port` | HubDeck | the SC plugin (inside) |
  | `~/.local/share/dev.hubdeck.app/deck-link/streamcontroller/link.json` (0600) | HubDeck's Deck Link plugin | the SC plugin (inside) |
  | `~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/manifest.json` | HubDeck (install) | the SC plugin (inside), for the version |
  | `~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink/status.json` | the SC plugin (inside) | HubDeck's Deck Link plugin (outside) |
  | `~/.var/app/com.core447.StreamController/data/logs/logs.log` | StreamController | the owner; named on HubDeck's page |

  Inside the sandbox `XDG_DATA_HOME` is `~/.var/app/com.core447.StreamController/data`, so
  `hubdeck.py` tries `$XDG_DATA_HOME/dev.hubdeck.app` first and `~/.local/share/dev.hubdeck.app`
  second (`default_folders`; tested with a stand-in environment). StreamController's own
  `DATA_PATH` is `~/.var/app/com.core447.StreamController/data` from source too (globals.py), so
  the from-source run used the same layout under its HOME.
- "Is it running", from outside: the status file's time (5 s heartbeat, fresh for 20 s); pids
  inside the sandbox mean nothing outside. Else `/proc/*/comm` = `StreamControlle`:
  StreamController calls `setproctitle` (main.py; `setproctitle` 1.3.7 is in the Flatpak's
  pypi-requirements.yaml); seen working from source, not in the Flatpak.
- Python the plugin imports: the standard library (json, os, threading, time, socket, hmac,
  hashlib, secrets, http.client, configparser, base64, io, re, queue, copy, weakref, sys), `gi`
  (Gtk 4, Adw, Gdk, GLib, Pango from the GNOME 50 runtime; PyGObject 3.56.3 in
  pypi-requirements.yaml), `PIL` (pillow 12.3.0), `loguru` (0.7.3), `StreamDeck`
  (streamcontroller-streamdeck 0.2.1), and StreamController's own `src.*` and `globals`. All are
  in the Flatpak's pypi-requirements.yaml / runtime. No pip install.
- If a user override takes rights away: `flatpak override --user --share=network
  com.core447.StreamController`, `flatpak override --user
  --filesystem=~/.local/share/dev.hubdeck.app:ro com.core447.StreamController` (flatpak.py; the
  plugin reads `/.flatpak-info` and says which one is needed). Note: `:ro` is enough; the plugin
  only reads HubDeck's folder.
- Only read in source, to be settled on the owner's machine (commands go into docs/TESTING.md):
  the Flatpak's version (`flatpak info com.core447.StreamController`), its rights
  (`flatpak info --show-permissions com.core447.StreamController`, `flatpak override --user
  --show com.core447.StreamController`), the link file seen from inside (`flatpak run
  --command=ls com.core447.StreamController -l ~/.local/share/dev.hubdeck.app/deck-link/
  streamcontroller/`), 127.0.0.1 from inside (a one-line Python connect to the port in
  link.json), the modules from inside (`flatpak run --command=python3
  com.core447.StreamController -c "import PIL, loguru, StreamDeck, gi"`), the process name seen
  from outside (`cat /proc/*/comm | grep StreamControll`), quitting and starting
  (`flatpak kill com.core447.StreamController`, `flatpak run com.core447.StreamController`).

### 2.4 nekename/streamcontroller-opendeck

https://github.com/nekename/streamcontroller-opendeck, read at c13e9bb (2025-11-26). Licence
GPL-3.0 (LICENSE.md; attribution.json: copyright "nekename"). It registers every StreamController
deck with OpenDeck as `"sd-" + serial`; with both installed it would also register Deck Link's
deck in OpenDeck as `sd-decklink-hubdeck`, "HubDeck (Deck Link) (StreamController)". No clash with
Deck Link's ids. One line in the README.

## 3. Copied or adapted passages

None. Everything in the StreamController plugin was written for Deck Link; the Python files are
ports of Deck Link's own JavaScript (same author, same licence). Nothing was copied from
streamcontroller-opendeck, StreamController, OSPlugin, DeckPlugin or PluginTemplate; their code
was only read to learn the APIs. The README's "Licences and credits" still has to name them as
read references with their licences.

## 4. What was run

- Stand-ins (`npm test`, after step 4): 23 unit tests, 27 end-to-end checks of the OpenDeck half,
  39 deck checks, 29 Python tests, 16 StreamController end-to-end checks; all pass.
- Real StreamController from source under Xvfb, one fake Stream Deck +, its data under its HOME
  as a user's (`~/.var/app/com.core447.StreamController/data`), the plugin installed by copying
  the folder into `plugins/`, bound through StreamController's own window with xdotool; against a
  real HubDeck test copy (section 5). Commit 0f43996 for most of it; the tag 1.5.0-beta.16 at the
  end (marked "tag"). Direction A:
  - "HubDeck action" in the action chooser under "Deck Link"; with HubDeck's folder unset the
    action showed "HubDeck's data folder was not found" and the log one line; after setting it
    the lists came.
  - "Already set in HubDeck" with HubDeck's pictures; Find "count" filtered; picked Play (key
    shows HubDeck's picture), Counter (three presses took HubDeck's counter from 5 to 8, read on
    HubDeck's key panel; the StreamController key shows the binding's look, not the count:
    HubDeck's preview of a binding is its look).
  - "Any HubDeck action" → Go to page with its Page list set to "Tools"; a press turned HubDeck's
    page to tools (`GET /api/state`); again at the tag.
  - Dial: Volume; three scrolls up = turn +1 three times, two down = -1 twice, double-click =
    push; HubDeck logged `core.volume` each time; the strip shows HubDeck's Volume picture.
  - HubDeck stopped: Refresh shows "HubDeck is not running. Start it, then press Refresh.", the
    keys show their names on Deck Link's own picture (never "Key N"), three presses gave the alert
    and one log line in all. HubDeck started again: SC said "HubDeck answers again" once.
  - HubDeck's Deck Link plugin too old (0.3.0, from `main`): direction A still ran (Play).
  - The loop: a key of Deck Link's deck set to HubDeck's keys.0 (an "OpenDeck or StreamController
    action"): four presses, the alert each time, one log line, nothing run; again at the tag.
- Direction B (same run):
  - The App row: "OpenDeck not found", "StreamController linked"; the states "Deck Link not
    installed" (StreamController stopped, and running), "not linked: running but has not loaded
    Deck Link's plugin" (plugin put in while it ran), "Deck Link too old" (its manifest set to
    0.3.9 to see it), "not linked: does not find this plugin" (HubDeck's folder cleared in SC),
    "not running", "too old for Deck Link" (tag, `minimum-app-version` set to 1.6.0 to see it).
  - "Already set in StreamController": Easy Run Command of page Main copied onto Deck Link's
    deck; its settings form; keys.0 runs it (a line in a file each time); HubDeck's key shows
    StreamController's picture. Deck Link's own keys are left out of the list with a line.
  - "Any StreamController action" on a key (keys.14): Easy Run Command put on a free key; the
    command typed in HubDeck's page and saved with "Save in StreamController" (it is in the page
    file); a press ran it; again at the tag. On a knob: Adjust Brightness on dial 1; turns are
    sent, but DeckPlugin's Adjust Brightness does nothing on a turn (its actions.json says "Good on
    a dial"; its main.py implements only the key press).
  - Deck Link's deck list: knobs.1 set to dial 2 of the deck, where a "HubDeck action" runs
    HubDeck's Volume: a turn of +2 gave two `core.volume` runs, -1 one (HubDeck → SC → HubDeck);
    again at the tag.
  - A held key when HubDeck's plugin was stopped: SC "let go of Key 1: HubDeck went away while
    they were held." and linked again by itself on the new port.
  - StreamController quit from its menu: HubDeck "went away", then "not running"; keys.0 three
    presses, one line; the status file was removed. Started again: linked by itself, the deck as
    it was, keys.0 ran.
  - HubDeck stopped while SC ran: SC "the link ... closed; trying again", then "installed but
    not running" once. HubDeck started later with 0.3.0's plugin: SC "is version 0.3.0; it links
    to StreamController from version 0.4.0 on ..." once, no deck added. 0.4.0 put in the same
    folder: SC found it and added the deck without a restart (fix 4); after HubDeck restarted its
    plugin, linked. keys.0's settings survived 0.3.0 (profile file unchanged).
  - Keys no HubDeck control uses were taken off the deck at the next pick (after 60 s).
  - Tag 1.5.0-beta.16: loaded with no version line ("Deck Link 0.4.0 loaded (StreamController
    1.5.0-beta.16)"), linked; keys.0, keys.14 and the knob ran.
- Real HubDeck checks (step 5): `hubdeck-check` 24 passed / 5 skipped, `hubdeck-deck-check` 20
  passed, the same as 0.3.0, with StreamController linked at the same time.
- Not run: the Flatpak (2.3), StreamController started with `--daemon-only` at login, a real
  Stream Deck under StreamController, a StreamController older than 1.5.0-beta.16 (shown by
  raising the plugin's minimum instead), HubDeck without `run` (stand-in only).

Findings outside Deck Link (to report, not fixed here): HubDeck's window reuses a settings page
with the first control's settings (fix 2); HubDeck reads plugin manifests only when it starts
(after a plugin folder is replaced it still says "0.3.0 started" and lists 0.3.0's action names
until HubDeck restarts); HubDeck's binding preview is the binding's look, not a plugin's live
picture. StreamController shows "Install missing plugin" for the actions of a plugin it turned
off, and its notification offers "Update All" when the app is what is too old; it compares
versions without "-beta.N".

## 5. How the real StreamController run was set up (to rebuild it)

The host had no GTK 4 / libadwaita new enough for StreamController (it needs Adw 1.7 or later),
and Flathub could not be reached, so StreamController ran from source in an Ubuntu 26.04
("resolute") root made with debootstrap, under Xvfb.

1. `debootstrap resolute <root> http://archive.ubuntu.com/ubuntu`; apt sources `main universe`
   plus `resolute-updates`.
2. In the root: `apt-get install python3 python3-venv python3-pip python3-dev python3-gi
   gir1.2-gtk-4.0 gir1.2-adw-1 gir1.2-xdp-1.0 gir1.2-xdpgtk4-1.0 libdbus-1-dev build-essential
   git xdotool imagemagick x11-utils dbus` (GTK 4.22.4, Adw 1.9.1, Python 3.14.4).
3. `git clone https://github.com/StreamController/StreamController`, `git checkout
   1.5.0-beta.16`; `python3 -m venv --system-site-packages /opt/scvenv`; `pip install -r req.txt`
   (its `requirements.txt` without PyGObject, pycairo, memray, the stubs, pipenv, virtualenv,
   meson, patchelf, build, installer and pip-review).
4. A runner that enters the root with private bind mounts (`unshare --mount` + `chroot`, clean
   env), then `HOME=<test root>/home DISPLAY=:99 GDK_BACKEND=x11 XDG_RUNTIME_DIR=... NO_AT_BRIDGE=1
   GSK_RENDERER=cairo LIBGL_ALWAYS_SOFTWARE=1 dbus-run-session -- /opt/scvenv/bin/python main.py
   --devel` (no `--data`: the data folder is `<HOME>/.var/app/com.core447.StreamController/data`
   as for a user; `--devel` keeps the store from updating plugins). `Xvfb :99 -screen 0
   1920x1080x24 -nolisten tcp` on the host. Environment variables do not pass the clean env:
   debug lines come from a `debug.txt` in the plugin folder.
5. A fake deck: `<data>/settings/settings.json` =
   `{"dev": {"n-fake-decks": 1, "fake-deck-types": ["Stream Deck +"]}}`.
6. Plugins installed as a user would: `io_github_catjak_decklink/`, OSPlugin, DeckPlugin copied
   into `<data>/plugins/`.
7. HubDeck test copy: HubDeck's debug build (`/home/user/hubdeck`, `target/debug/hubdeck`) with
   HOME and XDG folders under the same test root, `HUBDECK_AUTOMATION=<root>/data`,
   `HUBDECK_VIRTUAL_MODULES=base@6.1.4.4,keys@6.2.3,dial@6.1.3.4,knobs@6.1.4.3,rollers@6.3.3,
   faders@6.3.4`, `HUBDECK_NO_GPU=1`, `WEBKIT_DISABLE_COMPOSITING_MODE=1`,
   `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:<port>` (to drive its window), under
   `dbus-run-session`; its frontend served on localhost:1460 from `app/dist`; Deck Link's HubDeck
   half and `example-counter` in `<root>/data/plugins`. The test copy's data is not at
   `~/.local/share/dev.hubdeck.app`, so HubDeck's data folder was set in the HubDeck action's
   settings in StreamController. Inputs through `POST /api/test/input`. `TMPDIR` in the scratch
   folder.

## 6. Next steps, in order

1. (done) Fix the tests for 0.4.0 and the rename; make `npm test` green again.
2. (done) Write the HubDeck settings page changes.
3. (done) Python unit tests and a Node e2e test of the StreamController path with stand-ins.
4. (done) The real StreamController run with screenshots (sections 4 and 8).
5. (done) The real HubDeck checks again: 24 passed / 5 skipped and 20 passed.
6. (done) README (Flatpak first, "Licences and credits"), docs/TESTING.md (StreamController
   steps 1 to 17, the version first, the Flatpak checks as step 4), HANDOFF.md (0.4.0).

## 7. Questions for the owner

- Answered 2026-12-19: StreamController is the Flatpak, version 1.5.0-beta.16.
- Open: StreamController started at login runs without its window and loads only the plugins its
  pages use. Is it acceptable that HubDeck's controls reach StreamController only after its
  window has been opened once, or after one of your pages has a "HubDeck action"?
- Open: the HubDeck action is renamed "OpenDeck or StreamController action" (same id, existing
  controls keep working). Is that name right for you? (Assumed yes; the name is in one place.)
- Open: Deck Link's deck shows in StreamController's window and page list like a real deck. Fine?

## 8. Screenshots of the run

In the scratch folder of the test run, `streamcontroller/` (not in the repository):
`sc-01` … `sc-22` (StreamController's window: the chooser, every state of the "HubDeck action"
settings, picks in both tabs, the dial, Deck Link's deck, the loop alert, HubDeck not running,
HubDeck's folder not found, HubDeck's plugin too old, the plugin missing or turned off) and
`hubdeck-01` … `hubdeck-24` (Deck Link's settings page in HubDeck's window, alone and with the
whole window: every App state, both tabs, the settings form, the deck list, What Deck Link checks).
