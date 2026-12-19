# Handoff

State on 2026-12-19: Deck Link 0.3.0. Milestone 1 is as it was: a Stream Deck key in OpenDeck runs
a HubDeck control or action, shows HubDeck's picture of it, and has a settings page to pick it.
Milestone 2, HubDeck's controls running OpenDeck's actions, was rebuilt after the owner's first
try on a real deck (below): HubDeck's half is now a Stream Deck-format plugin with a settings page
of its own, where a key that is already set in OpenDeck, or any action of OpenDeck's plugins, is
picked by name and picture. 0.3.0 has not been tried on real decks. The next thing to do is the
test below.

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
2. Then `docs/TESTING.md` here: steps 1 to 13 for milestone 1 (a Stream Deck), steps 14 to 22
   for milestone 2 (HubDeck's deck). Step 14 deletes Deck Link 0.2's HubDeck plugin folder and
   installs the new one; both of Deck Link's folders must be copied again, as both changed.

Checked on 2026-12-17 without a deck, on `feature/run-action` at 4b624b9 (the same files as the
commit tested):

- `cargo fmt --check`, `cargo clippy --keep-going -p hubdeck --all-targets -- -D warnings`,
  `cargo test -p mh-protocol -p mh-device -p hubdeck` (392 + 14 + 15 passed), the window's
  typecheck and its 36 tests: all pass.
- A test copy (0.2.8, `HUBDECK_AUTOMATION`, one hub of virtual modules, under Xvfb) answered
  `POST /api/run` as `RUN-TESTING.md` says for steps 1 to 4, 7 and 8, and for the system monitor.
  A test copy does not carry actions out: it logs them.

Two things 0.2.7 changed that `run` now documents (HubDeck `docs/PLUGINS.md`, "Running an
action"): what a Stream Deck plugin sets for a run on no control (a title, a picture, a dial's
feedback) is not drawn, and a two-state action there stays in its first state.

## What the owner reported on 2026-12-19, and what was found

The owner tried 0.2.0 on the real decks (HubDeck on Linux). In their words: "None of the buttons
work", the HubDeck plugin is "really barebones" and "nowhere as refined as the plugin in
opendeck"; "it showed every key I added as empty"; "It couldn't even pull the key's name or what
it did it told me to look at the deck". They also want to use, from HubDeck's deck, OpenDeck
actions that are on no key of theirs yet. The Stream Deck side ("the plugin in opendeck") worked
well for them.

Their HubDeck log had, for the plugin: started, connected, `Deck Link 0.2.0 started (Node
v22.23.4); OpenDeck's Deck Link plugin links on port 40171.` and `OpenDeck's Deck Link plugin
linked.`, and nothing after that.

What that rules out, on their machine: HubDeck not starting the plugin, Node missing or too old,
the plugin not registering, and the two plugins not reaching each other (also through Flatpak, if
OpenDeck is one). What it leaves: 0.2.0's **OpenDeck key** pressed a key of the extra deck
**HubDeck (Deck Link)**, by its number. The owner's actions are on their Stream Deck's profiles,
not on that deck, so its keys were empty: the title `Key N: empty` is what 0.2.0 showed for such
a key, a press of it did nothing in OpenDeck, and 0.2.0 logged nothing for it. That fits every
line of the report and the silent log. It was not proven on their machine, and nothing else was
found: here, in the real builds, 0.2.0's keys did run once an action was on the deck's key.

What was tried here for each way the owner's test could have differed from `docs/TESTING.md`:

| What | Result |
| --- | --- |
| A literal install on a clean home, plugin copied, HubDeck restarted | Ruled out as a cause: the plugin started, registered and linked here, and the owner's log shows the same. |
| A real key against the test input (`POST /api/test/input`) | Only read in source: both go through the same path of HubDeck's engine to the plugin (0.2.8 and 0.2.5). Not tried: there is no deck here. |
| Node not found by HubDeck, or too old | Ruled out by the owner's log (`Node v22.23.4`). |
| Two hubs (`personal/multi-hub-linux`) | Only read in source. 0.2.0 drew no picture for hub 2's dial (`h2/dial`); the new plugin knows it (unit test). |
| Settings stored by the window, not by the API | Seen for the new plugin in HubDeck's real window: its settings are `{}` until something is picked, and it shows **Pick an action** then. How the window stored 0.2.0's dropdown was not looked at again. |
| OpenDeck from Flathub | Ruled out as a cause of the dead presses by the owner's log (linked). The paths the new settings page reads there were not tried. |
| Start order | Ruled out: both orders link, in the stand-ins and in the real builds. |

So the rebuild does two things about it. The owner no longer fills a second deck: they pick their
own keys, or any action, by name in HubDeck, and Deck Link puts them on its deck by itself. And
the chain is no longer silent: the settings page and HubDeck's log say for each control what it
runs, when its last press was and what became of it, and which step is missing when one is.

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

### Milestone 2 as first built (0.2.0, 2026-12-18)

A plugin in HubDeck's own format (`io.github.catjak.decklink.hubdeckPlugin`) with two actions,
**OpenDeck key** and **OpenDeck dial**, each a dropdown of key numbers of the deck **HubDeck
(Deck Link)**, which the owner had to fill in OpenDeck's window. It passed the stand-ins, a real
HubDeck test copy and real OpenDeck here (the details are in this file at commit a9ff8c5), and
was given up after the owner's try (above). What is kept from it: the deck in OpenDeck, the link
between the two plugins, the two rules against loops.

### Milestone 2 rebuilt (0.3.0, 2026-12-19)

How it is built:

- **HubDeck's half is a Stream Deck-format plugin**, `io.github.catjak.decklink.for-hubdeck.sdPlugin`
  (UUID `io.github.catjak.decklink.for-hubdeck`), with one action, **OpenDeck action**
  (`...for-hubdeck.opendeck`), and a settings page. HubDeck runs such plugins
  (`app/src-tauri/src/engine/sdplugins.rs`): it starts `node plugin.mjs -port ... -pluginUUID ...
  -registerEvent ... -info ...`, shows the settings page in a frame of its panel, and passes
  `willAppear`, `keyDown`/`keyUp`, `dialDown`/`dialUp`/`dialRotate`, `setImage`, `setTitle`,
  `setSettings` and `sendToPlugin`/`sendToPropertyInspector`. A plugin in HubDeck's own format
  gets a form HubDeck draws from its manifest and no page of its own, which is why the format
  changed. OpenDeck's half keeps its folder and action id, so keys set in 0.1 and 0.2 stay.
- **Each half knows its app.** HubDeck tells a plugin of one device with the id `hubdeck`. The
  OpenDeck half started by HubDeck, and the HubDeck half started by anything else, say so in the
  log and on their keys (**For OpenDeck**, **For HubDeck**) and do nothing else.
- **Picking.** The HubDeck plugin asks the OpenDeck plugin for two lists (`list`): the keys and
  dials of every profile of every deck but Deck Link's own, read from OpenDeck's profile files
  with their titles, a line of their settings and their pictures; and the actions of the
  installed plugins, read from their manifests. Keys that run Deck Link's own **HubDeck action**
  are left out and counted.
- **Running a picked action: a copy on Deck Link's deck.** Three ways were looked at. (i) Running
  the existing key itself: OpenDeck has no message for a plugin to press a key of a deck another
  plugin or OpenDeck itself drives (`src-tauri/src/events/inbound/`: `keyDown` is taken only for
  a device of the sender's own namespace), so this is not possible. (ii) A copy on the deck
  **HubDeck (Deck Link)**: OpenDeck has no message that makes an instance either, but it reads a
  deck's profile files when the deck registers. So Deck Link deregisters its deck (OpenDeck saves
  it), writes the deck's profile file with the new instance in it, and registers the deck under
  its next id (`vd-hubdeck-2`, `-3`, ...), because OpenDeck's window reads a deck's profile only
  the first time it sees an id; with the same id the new key ran but had no picture (tried in
  2.14.3). The files of ids no longer in use are removed. This is what 0.3.0 does. (iii) The
  owner drags actions onto the deck by hand: kept as the fallback, under **Deck Link's deck in
  OpenDeck**.
- **Only Deck Link's own deck's files are written**, never another deck's (unit test), and only
  when OpenDeck's `settings.json` names a version 2.14 or later 2.x, the format checked against
  2.14.3's source and files. Otherwise the plugin links, says why at the top of the page, and
  offers only (iii).
- **Places on the deck are managed by Deck Link.** 3 x 8 keys and 4 dials at first, more rows and
  dials as needed (up to 31 rows and 32 dials, OpenDeck's limits). The same original picked twice
  shares one copy. A place Deck Link made that no HubDeck control uses any more (asked from
  HubDeck's API) is taken off at the next pick, not within its first minute, and not when HubDeck
  did not answer. What the owner dragged there is never taken off.
- **A picked action's settings** show in HubDeck's page: the action's own settings page is
  fetched from OpenDeck's web server and connected to OpenDeck as OpenDeck's window would
  connect it (`registerPropertyInspector` for the copy's context). OpenDeck takes one such
  connection per action, and its window opens one for every action of the deck it shows; so
  while the window shows Deck Link's deck, HubDeck's page says so instead.
- **What is said.** The page's top message has a wording for every state (`lib/words.mjs`); the
  plugin logs a state once when it changes, a control's pick once, its first press that went
  through once, and a press that cannot go through once per reason. OpenDeck seen starting is not
  called a problem for 12 s. A press that cannot go through shows a warning sign on the control
  for 0.7 s (HubDeck only logs a plugin's `showAlert`).
- **The link file moved** to `<HubDeck's data folder>/deck-link/link.json`: HubDeck's file server
  gives every file of a plugin's folder to any local program, and the token must not be there.
- **No loops**, as before: a key or dial of Deck Link's deck is held while any HubDeck control
  holds it, and a **HubDeck action** on Deck Link's deck that would run Deck Link's own HubDeck
  action is not run.

**Against stand-ins** (`npm test`: 23 unit tests, 27 end-to-end checks of milestone 1, 39 deck
checks, all passed). `test/fake-hubdeck.mjs` hosts the HubDeck plugin as HubDeck's
`sdplugins.rs` does (the arguments, `-info`, which messages go where, pictures refused when too
big, look messages dropped for controls that left the screen) and plays the settings panel
(`FakePage`); `test/fake-opendeck.mjs` plays OpenDeck with a config folder of real profile files,
its window (which decks it has read, which settings pages it holds) and its web server. Covered
by `test/e2e-deck.mjs`: every state message, both start orders, either side restarted, a pick
from each list, presses, holds, a two-state action, two controls on one key, the dial, a knob, a
key on a dial and a dial on a key, controls of a page, of hub 2 and of a hold gesture, the first
press logged once, the settings page's data (shown, held by OpenDeck's window, none, a copy),
**Update from the original**, an action dragged onto the deck, an action taken off it, the deck
growing past 24 picks, originals gone or broken, OpenDeck not answering while the deck is changed
(put back as it was), the loop on a key and a dial, the deck asleep, the HubDeck plugin crashing
while a key is held, places taken off and kept, an OpenDeck version not checked (nothing
written), a wrong token, another program on the port, milestone 1 beside it, each half in the
wrong app, the 0.2 folder still installed, and no token in any log or status file.

**Against a real HubDeck test copy** (0.2.8 debug build from `feature/run-action` at 4b624b9,
`HUBDECK_AUTOMATION`, one hub of virtual modules, Xvfb; the plugin copied into its `plugins/`
before HubDeck started):

- `npm run check:hubdeck -- <data folder>`: 24 passed, 0 failed, 5 skipped (the hub-2 checks).
- `npm run check:hubdeck-deck -- <data folder> <pictures folder>`: 20 passed, 0 failed. The real
  OpenDeck plugin, driven by the stand-in OpenDeck, against the plugin HubDeck started: HubDeck
  lists the action, `link.json` outside the served folder and 0600, pictures on HubDeck's keys
  read back with `GET /api/deck/keys`, holds, two-state pictures, two controls, the dial and a
  knob, an action gone, the first press logged once, the loop, the plugin killed and started
  again by HubDeck, OpenDeck's side stopped (one line for three presses), no token in the logs.

**Against real OpenDeck and the real HubDeck test copy at once** (OpenDeck 2.14.3 at 42d777d,
debug build, with the starter pack and a stand-in Stream Deck + whose profiles held a **Run
Command** key, a **Toggle Action** of two commands, a **HubDeck action** and a **Run Command**
dial, and a second profile; both apps under Xvfb at twice the pixels; each window driven through
WebKit's remote inspector, HubDeck's controls pressed with `POST /api/test/input`). Seen:

- Installed by copying the folder and starting HubDeck: `Stream Deck plugin
  io.github.catjak.decklink.for-hubdeck 0.3.0 started`, `connected`, `Deck Link 0.3.0 started`.
  With 0.2's folder beside it: its line in both logs and the red box in the page; gone after the
  folder was deleted and HubDeck restarted.
- A key set to **OpenDeck action** in HubDeck's window (click, **Change**, **Deck Link**). The
  settings page in HubDeck's panel: 305 px wide in the 344 px panel, 273 px in the 312 px panel
  HubDeck uses under 1180 px of window. At both widths nothing was drawn past the edge and
  HubDeck did not have to make the page smaller (it shrinks a page when anything is). The first
  try at 273 px found a button that was too wide; it wraps now.
- Each message at the top: OpenDeck not found, the OpenDeck plugin not installed, too old (0.2.0),
  OpenDeck not running, linked.
- **Already set in OpenDeck** listed the four set keys and dials of the two profiles with their
  titles and pictures, and left out the **HubDeck action** key. Picked: the **Run Command** key
  (down and up each ran at the push and the release), the **Toggle Action** on two HubDeck keys
  (first, second, first, second action, whichever key was pressed), the dial for HubDeck's dial
  and a knob (turns of 3, -2 and 1, the knob's push and release), and a key of the profile
  OpenDeck was not showing.
- **Any OpenDeck action**: **Run Command** picked with one click, its two commands typed into its
  own settings page inside HubDeck's page, saved by OpenDeck (read back from the profile file)
  and run at the next press; **Open URL** the same way.
- OpenDeck's pictures on HubDeck's key screen (read back with `GET /api/deck/keys`), **No
  OpenDeck** on every such key while OpenDeck was away, **Pick again** after the action was
  deleted in OpenDeck's window.
- The loop: a **HubDeck action** dragged onto Deck Link's deck in OpenDeck's window and set to a
  HubDeck key that runs an OpenDeck action, then picked for another HubDeck key: three presses,
  nothing ran, one line. While OpenDeck's window showed Deck Link's deck, HubDeck's page said that
  the window has the settings open.
- Milestone 1 beside it: a key of the stand-in Stream Deck set to a HubDeck key that runs an
  OpenDeck action, in OpenDeck's own settings page: held, it ran the command's down, let go, its
  up, and it showed HubDeck's picture.
- HubDeck quit and started (twice), OpenDeck quit and started (twice, once with its window
  hidden: picks and presses worked with the window hidden), HubDeck's plugin stopped by hand
  (HubDeck started it again after 4 s): linked again each time within seconds, the deck under the
  same id, pictures back. A place no control used any more was used for the next pick.
- Each folder in the wrong app: one line each, naming the right folder.

**Only read in source, not tried**: a real key press reaching a Stream Deck-format plugin (the
test input goes the same way through HubDeck's engine); HubDeck on `personal/multi-hub-linux`
(0.2.5 has the same plugin host and settings frame; hub 2's controls come as `h2/...`, which the
stand-in covers); HubDeck's **Install a Stream Deck plugin...** button as another way to install
(it takes a `.streamDeckPlugin` or `.zip` of the folder); HubDeck's plugins folder and log on a
normal Linux install, macOS and Windows; where OpenDeck from Flathub keeps its config and logs.

**Not verified**: anything on the owner's machine; a real HubDeck deck (the pictures on real
keys and the round dial, real presses); a real Stream Deck beside it; the deck growing past 24
places, an OpenDeck version outside 2.14 to 2.x, and a broken original in real OpenDeck (the
stand-ins cover them); the settings pages of OpenDeck plugins other than the starter pack's inside
HubDeck's page; OpenDeck from Flathub, macOS and Windows; keyboard focus with a real keyboard
(the order and Enter on a row were checked through the inspector).

**A second run on 2026-12-19, of the committed 0.3.0**, on a fresh HubDeck test copy (the 0.2.8
debug build of `feature/run-action`, under Xvfb, the plugin installed by copying its folder):
`npm test` passed (23 unit tests, 27 + 39 checks, stand-ins); `node test/hubdeck-deck-check.mjs`
20 passed, 0 failed (real HubDeck, stand-in OpenDeck); `node test/hubdeck-check.mjs` 24 passed,
0 failed, 5 skipped (one hub), once HubDeck's `plugins/example-counter` was in the test copy's
plugins folder: without it one check of the lists fails, as it asks for that plugin. The runs
with a real OpenDeck above were not repeated; their screenshots were looked at.

## Next steps

**0.3.0 on the real decks.** `docs/TESTING.md`: steps 1 to 13 again if wanted (milestone 1 did
not change, but its plugin folder did: copy it again), then steps 14 to 22.

**Milestone 3: StreamController.** An adapter for StreamController next to `lib/opendeck.mjs`,
using `lib/hubdeck.mjs` and `lib/hubdeck-lists.mjs` as they are (neither knows OpenDeck).
StreamController's plugins are written in Python (not checked here), so this is likely a small
Python plugin that talks to the same HubDeck API, or to Deck Link's Node code.

## Open points

Milestone 2 (0.3.0):

- **A copy does not follow its original.** Changing the key on the Stream Deck later does not
  change what HubDeck runs until **Update from the original** is pressed, and a toggle's state is
  the copy's own. Following by itself would need OpenDeck to tell plugins of changes to other
  plugins' keys, which it does not.
- **OpenDeck's window and the settings of Deck Link's deck.** While the window shows the deck
  **HubDeck (Deck Link)**, it holds the settings pages of that deck's actions, and HubDeck's page
  can only say so. Not looked at: whether OpenDeck's window, showing that deck, jumps to another
  deck when a pick in HubDeck gives the deck its next id.
- **The inner actions of a Multi Action or Toggle Action** cannot be set from HubDeck's page (its
  page says the action has no settings); they are set on the original key in OpenDeck, then
  **Update from the original**.
- **An action's own settings page runs inside Deck Link's page**, with that page's origin
  (HubDeck's file server), not OpenDeck's. It is code of a plugin the owner installed in OpenDeck,
  and it was needed so that Deck Link's page can make the call OpenDeck's window makes
  (`connectElgatoStreamDeckSocket`). A page that fetches its own files with requests the browser
  checks by origin may not work there; the starter pack's pages do.
- **The deck's id changes with every pick** (`vd-hubdeck-2`, ...). The profile files of the last
  two ids are kept, older ones removed. OpenDeck's own per-device settings for the deck (a
  brightness, a chosen profile) start anew with each id.
- **Only the profile Deck Link's deck shows is carried to its next id** (read in
  `lib/deck.mjs`, `#change`; not tried). Another profile made for that deck in OpenDeck's window
  is removed with the older ids' files, two picks later.
- **Above 1200 px of height HubDeck's panel stops growing the page** (`Inspector.tsx`), and the
  rest scrolls inside the page. The two sections at the bottom open one at a time to stay under
  it; a very tall settings page of an action can still pass it.
- **OpenDeck's built-in pictures** (the icon of Toggle Action and Multi Action) are inside
  OpenDeck's program, not in a file, so those rows of **Already set in OpenDeck** have an empty
  square; the picture OpenDeck draws shows once the key is picked.
- **HubDeck gives a Stream Deck-format plugin no short alert** (`showAlert` is only logged at
  debug level: `engine/mod.rs`), so a press that cannot go through draws a warning sign for 0.7 s
  with `setImage`. How that looks on the real deck is not seen.
- **HubDeck does not keep a plugin's own output** (stdout, stderr). The plugin's lines before it
  joins HubDeck (an old Node, not started by HubDeck) are lost there; it also writes them to
  `status.json` in its folder. After joining, its lines are in HubDeck's log.
- **HubDeck's file server gives every file of a plugin's folder to any local program.** That is
  why the link file is not in the plugin's folder. `status.json` and `debug.txt` there hold no
  secret.
- **HubDeck tells Stream Deck-format plugins that Linux is `mac`**, and only starts a plugin whose
  manifest lists `mac` under `OS` on Linux (`sdplugins.rs`). The manifest lists both, and the
  plugin uses Node's own `process.platform`.
- **Which `node` HubDeck takes** (`sdplugins.rs`, `find_node`): the first on the `PATH` it was
  started with, then `/usr/local/bin`, `/usr/bin`, Volta, `~/.local/bin` and nvm's versions
  (sorted as text, so 9 comes before 22), then one in HubDeck's data folder; fnm is not looked
  for. It does not check the version: with an older Node first, the plugin stops and says so in
  `status.json`. The owner's log shows Node 22 was found there.
- **Whether OpenDeck runs is seen on Linux only** (from `/proc`); on macOS and Windows the page
  says "OpenDeck is not running" also when it runs without having started Deck Link's plugin.
- **OpenDeck opens a key's settings page when its window loads, not when the key is clicked**, so
  the lists of **HubDeck action** can be as old as the window; **Refresh** reads them again. Seen
  in the real build; milestone 1 was left as it is.

Earlier points that still stand:

- **A System monitor set to show its next value** is refused off the deck like a timer; the list
  does not mark it "only on HubDeck's deck" yet.
- **HubDeck kills its plugins with SIGKILL** when it stops them (`engine/plugins.rs`, `stop`), so
  the HubDeck plugin cannot remove its `link.json` then. The old file does no harm (the OpenDeck
  plugin's connection is refused, one log line) and the next start replaces it.
- **OpenDeck doesn't start a plugin again that stopped on its own** (2.14.3: no such code in
  `src-tauri/src/plugins/mod.rs`; tried). HubDeck's controls then say **No OpenDeck** until
  OpenDeck restarts, or Deck Link is reloaded under **Plugins** (developer mode).
- **The device namespace `vd`.** OpenDeck keeps one plugin per namespace and a later plugin with
  the same one takes it over silently (`plugins/mod.rs`: `DEVICE_NAMESPACES.insert`). Which
  namespaces other device plugins use was not looked up.
- **HubDeck adds up queued turns** of a control (`engine/mod.rs`, `coalesce_turns`): +3 and -1
  sent quickly reach OpenDeck as +2. `check:hubdeck-deck` spaces its turns 300 ms for that.
- **Two OpenDecks at once** (say a native one and a Flatpak one) would take turns on the link: a
  newer OpenDeck plugin that proves itself takes the place of the older, which tries again 3 s
  later.
- **HubDeck's `docs/PLUGINS.md` names no plugins folder for Linux.** The README here gives the one
  read in HubDeck's source.
- **Pictures of a HubDeck action don't follow HubDeck live.** They are drawn when a key appears,
  its settings change or **Refresh** is pressed. Following HubDeck's state would need HubDeck to
  tell of changes, or polling.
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
- **Neither settings page has an automated test of how it looks.** What the pages send and get is
  tested against the stand-ins; how they look was checked by hand in real OpenDeck and in
  HubDeck's real window.
- **Flatpak**: the plugins folder path is inferred from OpenDeck's paths, and that the host's
  `node` can reach OpenDeck's and HubDeck's `127.0.0.1` ports is assumed. The owner's log shows
  the two plugins linking on their machine, whichever way OpenDeck is installed there.
