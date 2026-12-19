# Deck Link

Deck Link connects [OpenDeck](https://github.com/nekename/OpenDeck) and
[HubDeck](https://github.com/CatJak/hubdeck) on one computer. It is two plugins, one for each app:

- **In OpenDeck**: put **HubDeck action** on a Stream Deck key, pick in its settings what it runs,
  and a press does what that HubDeck control or action does. The key shows HubDeck's own picture
  of it.
- **In HubDeck**: set a control to **OpenDeck action**, pick in its settings a key that is already
  set in OpenDeck or any action of OpenDeck's plugins, and a press runs it in OpenDeck. The
  control shows OpenDeck's picture of it.

What works now (version 0.3.0):

- A key runs either a control already set in one of HubDeck's profiles (a key, a page key, a
  hold or double press, a key of hub 2) or any action from HubDeck's list, with its settings.
- A press sends HubDeck a push and a release, as its own keys do, so an action that acts while
  the key is held (push-to-talk) gets both.
- On a Stream Deck +, a dial can hold the action too: turning sends the turns, pushing presses.
- The key shows HubDeck's picture of what it runs.
- When HubDeck isn't running, a press shows OpenDeck's alert on the key and the key shows the
  plugin's icon with a title. When HubDeck starts again, the pictures come back by themselves.
- The other way: a HubDeck control set to **OpenDeck action** runs a key or dial that is set in
  one of OpenDeck's profiles (picked from a list with its name, what it does and its picture), or
  a new action of any plugin installed in OpenDeck, set up in HubDeck's own settings panel. See
  [HubDeck's controls running OpenDeck's actions](#hubdecks-controls-running-opendecks-actions).

Planned, not built yet:

- The same for [StreamController](https://github.com/StreamController/StreamController).

## Contents

- [Install](#install)
- [What you need](#what-you-need)
- [Tested on](#tested-on)
- [Using it](#using-it)
- [Limits](#limits)
- [If something doesn't work](#if-something-doesnt-work)
- [HubDeck's controls running OpenDeck's actions](#hubdecks-controls-running-opendecks-actions)
- [Development](#development)
- [License](#license)

## Install

Deck Link is two folders. Each goes into its own app's plugins folder, and neither needs a build
step:

| Folder | Goes into | Gives |
| --- | --- | --- |
| `io.github.catjak.decklink.sdPlugin` | OpenDeck's plugins folder | **HubDeck action** in OpenDeck |
| `io.github.catjak.decklink.for-hubdeck.sdPlugin` | HubDeck's plugins folder | **OpenDeck action** in HubDeck |

This part installs the first one. The second is under
[Install the HubDeck plugin](#install-the-hubdeck-plugin). A folder put into the wrong app says
so in that app's log and on its key (**For OpenDeck** or **For HubDeck**).

Get it:

```bash
git clone https://github.com/CatJak/deck-link ~/deck-link
```

### OpenDeck installed natively (rpm, deb, AppImage)

Copy the folder:

```bash
cp -r ~/deck-link/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/
```

Then quit and start OpenDeck. **HubDeck action** appears in the list on the right, in a group
called **Deck Link**.

To update, pull, copy again and restart OpenDeck:

```bash
git -C ~/deck-link pull
```

```bash
cp -r ~/deck-link/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/
```

Instead of copying, OpenDeck can install the folder from a zip: in OpenDeck, **Plugins**, then
**Install from file**. Make the zip with:

```bash
cd ~/deck-link
```

```bash
zip -r ~/deck-link.streamDeckPlugin io.github.catjak.decklink.sdPlugin
```

### OpenDeck from Flathub

The plugins folder is inside the Flatpak's own folder:

```bash
cp -r ~/deck-link/io.github.catjak.decklink.sdPlugin ~/.var/app/me.amankhanna.opendeck/config/opendeck/plugins/
```

OpenDeck's Flatpak starts Node plugins outside its sandbox (`flatpak-spawn --host node`), so
Node must be installed on the computer itself, not as a Flatpak (OpenDeck's README says the
same). The plugin then runs outside the sandbox and finds HubDeck as it would without Flatpak.
This path has not been tried; see [Tested on](#tested-on).

### A link instead of a copy (for working on the plugin)

A symbolic link works, with two conditions:

- The link must have the folder's own name, `io.github.catjak.decklink.sdPlugin`. OpenDeck
  names the plugin after the folder the link points to, and after the link in other places.
- OpenDeck's **Settings**, **Enable developer mode** must be on. Without it OpenDeck does not
  serve the icons and the settings page of a plugin that lives outside its plugins folder: the
  keys show a broken picture and the settings page stays empty, though presses still work.

```bash
ln -s ~/deck-link/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin
```

Under Flatpak the sandbox may not see the folder the link points to. Copy there instead.

## What you need

- **OpenDeck.** Tried with 2.14.3. Older versions have not been tried.
- **Node 22 or later**, installed on the computer, where OpenDeck finds it as `node`
  (`sudo dnf install nodejs` on Fedora). OpenDeck itself takes Node 20, but Deck Link needs 22;
  with an older Node it stops and its log says so. No npm packages are needed to run it.
- **A HubDeck that has `run`**: a build of the `feature/run-action` branch (HubDeck 0.2.8) or the
  `personal/multi-hub-linux` branch (HubDeck 0.2.5) of
  [github.com/CatJak/hubdeck](https://github.com/CatJak/hubdeck). Other HubDeck builds take the
  request and do nothing; Deck Link sees that and its settings page says so. HubDeck's controls
  running OpenDeck's actions need no `run`, only a HubDeck that runs Stream Deck plugins: tried
  with `feature/run-action` (0.2.8).
- **HubDeck running on the same computer, as the same user.** Deck Link talks to it only on
  `127.0.0.1`, with the token HubDeck keeps in its data folder.

## Tested on

**Not yet with a real Stream Deck.** [docs/TESTING.md](docs/TESTING.md) has the steps for that.

What was tried, on one Linux computer (Ubuntu 24.04, Node 22.23.5), with no screen (Xvfb):

- **OpenDeck 2.14.3**, built from source (commit 42d777d), with a stand-in deck: a small device
  plugin made for the test, which OpenDeck treats like any deck it drives (it is not part of
  this repository). OpenDeck started Deck Link, sent it the keys, drew HubDeck's pictures on
  them and sent those to the deck. Presses of the deck's keys went through OpenDeck to HubDeck.
  The settings page loaded in OpenDeck's panel, listed HubDeck's controls and actions, and a pick
  there (an action with its page setting, then a control) was stored by OpenDeck and ran on the
  next press.
- **HubDeck 0.2.5** from `personal/multi-hub-linux` (commit c44e738), a *test copy*
  (`HUBDECK_AUTOMATION`) with two hubs of virtual modules. Pages, profiles and a hub-2 page key
  really changed in HubDeck; other actions are only logged by a test copy, not carried out.
- HubDeck stopped while OpenDeck ran: the key showed OpenDeck's alert. HubDeck started again on a
  new port: the next press went through. OpenDeck started first and HubDeck later, as at login:
  the keys got HubDeck's pictures about 12 seconds after HubDeck came up, without a press.
- Installing: a copy, a link (with and without developer mode, as described above) and the zip
  (through OpenDeck's own install command, not by clicking through its file dialog).
- HubDeck's controls running OpenDeck's actions (0.3.0): the same OpenDeck 2.14.3 and a HubDeck
  0.2.8 test copy from `feature/run-action` (commit 4b624b9, one hub of virtual modules), running
  at the same time. The HubDeck plugin was installed by copying its folder into the test copy's
  plugins folder; HubDeck started it and listed **OpenDeck action**. A key was set to it in
  HubDeck's own window, and its settings page was used in HubDeck's panel at both widths the
  panel has (344 and 312 px; the page gets 305 and 273 px): every message at the top, both lists
  with OpenDeck's pictures, **Find**, a pick from each list, the picked action's own settings typed
  into there. HubDeck's keys, pressed through the test copy's test input, then ran a copy of a
  **Run Command** key of the stand-in deck (it wrote a file at the push and another at the
  release), a copy of a **Toggle Action** shared by two HubDeck keys (its two actions in turn), a
  key of a profile OpenDeck was not showing, and a new **Run Command** made from HubDeck; the dial
  turned a copy of a dial, and a knob turned and pushed it. OpenDeck's pictures came to HubDeck's key screen.
  A key that would press itself was not run. HubDeck quit and started again, OpenDeck quit and
  started again (once with its window hidden), and HubDeck's plugin was stopped by hand: each
  time the two linked again by themselves. Each folder was also put into the wrong app once.

Not tried: a real Stream Deck or Stream Deck +, a real HubDeck deck (the test copy's key screen
was read back through its API, and its presses came from its test input), a Multi Action,
OpenDeck from Flathub, other distributions, macOS and Windows (both plugins are written for them,
but have never run there), OpenDeck versions other than 2.14.3.

The plugin's own tests (`npm test`) run it against stand-ins for OpenDeck and HubDeck. They show
that the plugin does what it is meant to do, not that it works on your system.

## Using it

1. Drag **HubDeck action** onto a key.
2. Click the key. Its settings show below the deck.
3. Pick what it runs:
   - **Already set in HubDeck**: the controls of HubDeck's profiles, by profile, hub and page.
     The key then does whatever that control does in HubDeck, and follows it when you change it
     there.
   - **Any HubDeck action**: HubDeck's actions, grouped as HubDeck groups them (a plugin's
     actions under the plugin's name). Its settings show below the list.
4. Type in **Find** to narrow the list. **Refresh** reads HubDeck's lists again and redraws the
   key.

A key's picture is HubDeck's. To change it, change the control in HubDeck, or right-click the
key in OpenDeck and pick **Edit** to set your own picture and title there; OpenDeck's own
picture and title come before Deck Link's.

## Limits

- **The picture doesn't follow HubDeck live.** It is drawn when the key appears, when its
  settings change and on **Refresh**. A counter, a timer or a light that changes in HubDeck
  doesn't change on the key.
- **Pictures are 72 x 72** (a dial's are 240 x 240), as HubDeck draws them, and OpenDeck scales
  them up: a little soft on big keys.
- **Timers, clocks and pomodoros aren't offered.** HubDeck shows them only on its own controls.
  A control set to one is listed with a warning: it runs only while that profile is on HubDeck's
  deck; otherwise the key alerts and the log says why.
- **A hold or double press runs as a press.** The key runs the action that HubDeck has bound to
  that gesture; OpenDeck's key doesn't hold or double press.
- **A page key turns HubDeck's own pages.** Pages belong to a profile, so every hub that shows
  that profile follows (HubDeck works this way).
- **An action from "Any HubDeck action" runs on hub 1.** For hub 2, pick a control of hub 2
  under "Already set in HubDeck".
- **On a dial**, OpenDeck shows the action's name above HubDeck's picture. Turns go to HubDeck as
  turns; a fader's sliding is not sent.
- **One HubDeck**, on this computer. Its data folder is found by itself (`~/.local/share/dev.hubdeck.app`
  on Linux); another one can be set at the bottom of the settings page.

## If something doesn't work

1. Read the plugin's log. OpenDeck keeps it with its own logs, new at each start:

   ```bash
   tail -n 50 ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
   ```

   With OpenDeck from Flathub:

   ```bash
   tail -n 50 ~/.var/app/me.amankhanna.opendeck/data/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
   ```

   The first line says which Node runs it. A press HubDeck refuses is logged with HubDeck's
   reason. HubDeck stopping and coming back is logged once each, not at every press.

2. Look at the top of the key's settings page. It says what is wrong:

   | It says | What to do |
   | --- | --- |
   | HubDeck is not running | Start HubDeck, then press **Refresh**. |
   | HubDeck's data folder was not found | Start HubDeck once. If its data is somewhere else, set the folder under **HubDeck's data folder**. |
   | HubDeck refused Deck Link's token | The folder in use belongs to another HubDeck: check the folder under **HubDeck's data folder**. |
   | This HubDeck cannot run actions for other decks | HubDeck is a build without `run`: see [What you need](#what-you-need). |

3. Check that this HubDeck has `run`. This asks it to run nothing:

   ```bash
   curl -s -X POST -H "Authorization: Bearer $(cat ~/.local/share/dev.hubdeck.app/api-token)" -d '{}' "http://127.0.0.1:$(cat ~/.local/share/dev.hubdeck.app/api-http-port)/api/run"
   ```

   `{"error":"give a control (a binding stored in a profile) or an action"}` means it has `run`.
   `{"ok":true}` means it hasn't.

4. For more detail, turn on the debug lines. They are on while a file named `debug.txt` is in
   the plugin's folder; the plugin notices it within a few seconds, no restart needed:

   ```bash
   touch ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin/debug.txt
   ```

   The log then also has each key that appears, each request to run (without the token) and
   what the settings page shows. Delete the file to turn them off.

5. Keys with a broken picture and an empty settings page, but presses work: the plugin is a link
   and OpenDeck's developer mode is off. See [Install](#a-link-instead-of-a-copy-for-working-on-the-plugin).

The token in HubDeck's folder is read by the plugin only. It is never written to the log, to the
key's settings or to the settings page.

## HubDeck's controls running OpenDeck's actions

This half works the other way round: a HubDeck control runs an OpenDeck action. It needs both
plugins: the one for OpenDeck (above) and the one for HubDeck, the folder
`io.github.catjak.decklink.for-hubdeck.sdPlugin`. The two find each other by themselves,
whichever app starts first, and again after either restarts.

In HubDeck, a control set to **OpenDeck action** has a settings page like the one of **HubDeck
action** in OpenDeck: a message at the top that says whether the two are linked, what the control
runs, **Find**, **Refresh**, and two lists to pick from.

### Install the HubDeck plugin

Copy the folder into HubDeck's plugins folder, inside HubDeck's data folder, and restart HubDeck:

| System | HubDeck's plugins folder |
| --- | --- |
| Linux | `~/.local/share/dev.hubdeck.app/plugins/` (with `XDG_DATA_HOME` set: `$XDG_DATA_HOME/dev.hubdeck.app/plugins/`) |
| macOS | `~/Library/Application Support/dev.hubdeck.app/plugins/` |
| Windows | `%APPDATA%\dev.hubdeck.app\plugins\` |

HubDeck's `docs/PLUGINS.md` names the macOS and Windows folders. The Linux one is where HubDeck
keeps its data on Linux (its `api-token` is there too); a HubDeck test copy uses
`<its folder>/plugins/`.

On Linux:

```bash
mkdir -p ~/.local/share/dev.hubdeck.app/plugins
```

```bash
cp -r ~/deck-link/io.github.catjak.decklink.for-hubdeck.sdPlugin ~/.local/share/dev.hubdeck.app/plugins/
```

If Deck Link 0.2 was installed, delete its HubDeck plugin. It was a different kind of plugin, in
a folder of its own, and this version does not use it:

```bash
rm -r ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.hubdeckPlugin
```

Then quit and start HubDeck. HubDeck starts the plugin with `node`, so Node 22 or later must be
where HubDeck finds it. In HubDeck, **OpenDeck action** appears in a group called **Deck Link**
(click a control, **Change**, **Deck Link**).

OpenDeck's Deck Link plugin must be 0.3.0 too: copy it again as under [Install](#install) and
restart OpenDeck.

To update, pull, copy both folders again and restart both apps.

While the old 0.2 folder is still in HubDeck's plugins folder, both plugins say so in their logs
and the settings page shows it in a red box. Controls that were set to its **OpenDeck key** or
**OpenDeck dial** do nothing any more: set them to **OpenDeck action** and pick again.

### Using it

1. In HubDeck, click a control, press **Change** and pick **OpenDeck action** (group **Deck
   Link**). Its settings show in HubDeck's panel on the right.
2. The top says **Linked to OpenDeck** when both plugins talk. Otherwise it says what is missing
   and what to do (the table below).
3. Pick what the control runs:
   - **Already set in OpenDeck**: the keys and dials of OpenDeck's profiles, by deck and profile,
     each with its place, its title, the action's name and plugin, a line of what it does, and
     OpenDeck's picture of it. The profile OpenDeck shows now is marked.
   - **Any OpenDeck action**: the actions of the plugins installed in OpenDeck, by plugin, each
     with its icon and what OpenDeck says it does. One click makes a new one for this control.
4. **Runs** then shows what was picked, with OpenDeck's live picture of it, and the HubDeck
   control shows that picture too. Press the control: OpenDeck runs the action. Holding it holds
   it down in OpenDeck until you let go.
5. Under the lists, the picked action's own settings show, as its OpenDeck plugin draws them
   (**Run Command**'s commands, for example). What you type there is saved in OpenDeck.

**Find** narrows the list by name, place, plugin or deck. **Refresh** asks OpenDeck for its lists
again and looks again for what is missing.

A dial can be picked for HubDeck's dial, a knob or a key, and a key for a dial: a dial's turn
goes to OpenDeck as a turn, a push as a push.

What a pick from **Already set in OpenDeck** means: HubDeck's control runs a **copy** of that key,
with the settings the key had when you picked it. The key on your Stream Deck stays as it is.
Changing one later does not change the other; **Update from the original** under **Runs** copies
the key again. A two-state action (a toggle) keeps its own state in the copy. Two HubDeck controls
that pick the same OpenDeck key share one copy, and its state.

Where the copies live: Deck Link adds a deck of its own to OpenDeck, **HubDeck (Deck Link)**, and
puts each picked action on a free key or dial of it by itself. You never have to open that deck.
It starts with 3 rows of 8 keys and 4 dials and grows as more is picked; a place whose HubDeck
control is gone or set to something else is used again. In OpenDeck's window the deck is in the
list of decks at the top left; an action you drag onto it there can be picked in HubDeck too,
under **Deck Link's deck in OpenDeck** at the bottom of the settings page.

What a HubDeck control shows instead of OpenDeck's picture (the plugin's icon with a title):

| It shows | Why |
| --- | --- |
| **Pick an action** | Nothing picked in the control's settings yet. |
| **No OpenDeck** | The two plugins are not linked. A press goes nowhere; HubDeck's log says so once, not at every press. |
| **Pick again** | OpenDeck no longer has the action where it was (it was deleted in OpenDeck's window), or has another one there. |
| **For OpenDeck** | This is the folder for OpenDeck, put into HubDeck by mistake. |

A press that cannot go through also shows a warning sign on the control for a moment (HubDeck draws
no alert of its own for a plugin), and the settings page says under **Runs** when the last press
was and what became of it.

What the top of the settings page says:

| It says | What to do |
| --- | --- |
| Linked to OpenDeck 2.14.3. | Nothing: pick. |
| OpenDeck was not found on this computer | Install OpenDeck and Deck Link's OpenDeck plugin. The line under it names the folders it looked in. |
| Deck Link's OpenDeck plugin is not installed in OpenDeck | Copy the folder it names into the plugins folder it names, restart OpenDeck. |
| Deck Link's OpenDeck plugin is version ..., too old | Copy the folder of this version over it, restart OpenDeck. |
| OpenDeck is not running | Start OpenDeck. |
| OpenDeck is running, but it has not started Deck Link's plugin | Node 22 or later is missing where OpenDeck looks for it; the line under it names the plugin's log. |
| OpenDeck's Deck Link plugin is running but has not linked with HubDeck yet | Wait a few seconds. If it stays, the line under it says where that plugin looks for HubDeck's. |
| Linked to OpenDeck ..., but Deck Link puts nothing on its deck by itself here | This OpenDeck keeps its profiles in a way Deck Link was not checked with. Drag actions onto the deck **HubDeck (Deck Link)** in OpenDeck's window and pick them under **Deck Link's deck in OpenDeck**. |

**What Deck Link checks**, at the bottom of the page, lists every step from HubDeck to the action
with a tick or a cross: HubDeck started the plugin, the OpenDeck plugin is installed, OpenDeck
runs and started it, the two are linked, what this control runs, and its last press.

A **HubDeck action** is refused on Deck Link's own deck when it would press that deck again (it
runs a HubDeck control set to **OpenDeck action**): it would go round in circles. Its key shows
OpenDeck's alert and Deck Link's log in OpenDeck says why, once. Keys of your Stream Deck that run
a HubDeck action are not offered in HubDeck's list for the same reason.

### Limits of this half

- **A copy, not the key itself.** OpenDeck has no way for a plugin to press a key of another
  deck, so HubDeck runs a copy (see above).
- **Deck Link writes one kind of file of OpenDeck's**: the profile of its own deck, **HubDeck
  (Deck Link)**, in OpenDeck's config folder, never a Stream Deck's. It does so only with OpenDeck
  2.14 and later 2.x, the versions whose files it was checked with; with another version the top
  of the settings page says so and nothing is written.
- **While OpenDeck's window shows the deck HubDeck (Deck Link)**, OpenDeck has the settings of its
  actions open itself, and HubDeck's page cannot show them. It says so; choose another deck in
  OpenDeck's window and press **Refresh**.
- **Multi Action and Toggle Action** are made on a key in OpenDeck (their inner actions are set
  there) and then picked under **Already set in OpenDeck**; they are not under **Any OpenDeck
  action**.
- **The settings page of an action is its plugin's own page**, made for OpenDeck's wider panel. It
  is fitted to HubDeck's panel; a page that needs more room is made smaller.
- **Pictures are OpenDeck's**, 144 x 144 for a key and 200 x 100 for a dial, which HubDeck scales
  to its own keys; a key's picture on HubDeck's round dial, and a dial's on a key, are shown
  whole on black.
- **Knobs, and a key's hold or double press,** show nothing of OpenDeck's: HubDeck draws no
  picture of their own there.
- **A fader's slide** is not sent.
- **Quick turns may arrive added up.** HubDeck adds up turns of a control that wait to be
  handled, so two quick turns of +3 and -1 can reach OpenDeck as one turn of +2.
- **If Deck Link stops inside OpenDeck on its own, OpenDeck doesn't start it again** (seen with
  OpenDeck 2.14.3). HubDeck's controls then say **No OpenDeck** until OpenDeck is restarted, or
  Deck Link is reloaded under **Plugins** (with developer mode on).

### If something doesn't work here

1. Look at the top of the control's settings page in HubDeck, and open **What Deck Link checks**
   at its bottom: it names the step that is missing.
2. Read HubDeck's log. The plugin's lines start with `plugin io.github.catjak.decklink.for-hubdeck:`:

   ```bash
   grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 30
   ```

   `Stream Deck plugin io.github.catjak.decklink.for-hubdeck 0.3.0 started` means HubDeck started
   it; `Deck Link 0.3.0 started (Node v22...)` that it joined HubDeck; `OpenDeck's Deck Link plugin
   linked.` that both halves talk. Each control that is set logs once what it was set to, and once
   that its first press went through to OpenDeck. A press that cannot go through is logged with
   the reason, once, not at every press.
3. Read Deck Link's log in OpenDeck (the same as [above](#if-something-doesnt-work)):

   ```bash
   grep -i "deck\|link" ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
   ```

   `linked to HubDeck's Deck Link plugin` means both halves talk. `installed but not running`
   means HubDeck, or its plugin, is not running. `put Run Command on key 1 of the deck ...` is
   written for each pick made in HubDeck.
4. For more detail, put a file named `debug.txt` in the HubDeck plugin's folder (and in the
   OpenDeck plugin's folder, as above). Delete it to turn the lines off again:

   ```bash
   touch ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/debug.txt
   ```

The HubDeck plugin writes `deck-link/link.json` in HubDeck's data folder, next to the plugins
folder: the port it listens on (127.0.0.1 only) and a random token, readable by your user only.
It is not in the plugin's own folder, because HubDeck serves the files of a plugin's folder to
any program on the computer. OpenDeck's plugin reads it to connect. The token never goes over the
connection or into a log; each side proves it read the same file. A new one is made at each start
of the plugin.

## Development

Both plugins are plain Node (22 or later, no npm packages), and their settings pages plain HTML,
CSS and JavaScript. Both are Stream Deck-format plugins: OpenDeck runs that format, and HubDeck
runs it too (HubDeck's `app/src-tauri/src/engine/sdplugins.rs`).

The OpenDeck plugin, `io.github.catjak.decklink.sdPlugin`:

- `plugin.mjs`: what OpenDeck starts. It joins the parts below.
- `lib/hubdeck.mjs`: HubDeck's local API (finding its folder, port and token, the requests, trying
  once more when HubDeck restarted). It knows nothing of OpenDeck, so other decks can use it.
- `lib/hubdeck-lists.mjs`: HubDeck's profiles and catalog made into the settings page's lists,
  what a pick sends, short titles. Nothing of OpenDeck either.
- `lib/opendeck.mjs`: OpenDeck's side (its WebSocket, the messages a plugin sends). Nothing of
  HubDeck.
- `lib/action.mjs`: the **HubDeck action**: keys, presses, pictures, the settings page's
  requests.
- `pi/`: the settings page. It never talks to HubDeck: it asks the plugin for the lists
  (`sendToPlugin {type: "lists"}`), gets them with `sendToPropertyInspector`, and stores a pick
  with `setSettings`. A key's settings hold `{profile, control}` or `{action, params}`, plus a
  label and what the pick can do (press, turn); never the token.
- `lib/deck.mjs`: the deck **HubDeck (Deck Link)** in OpenDeck (`DeviceNamespace` `vd` in the
  manifest, `registerDevice`, then `keyDown`/`keyUp` and `encoderChange`/`encoderDown`/
  `encoderUp` for it), the lists it gives HubDeck, and putting a picked action on a free key. It
  keeps the last picture OpenDeck sent for each key and dial (`setImage`) and passes it on.
- `lib/opendeck-files.mjs`: OpenDeck's own files: reading its profiles and its plugins'
  manifests for the lists, and writing the one file Deck Link writes, the profile of its own deck.
- `lib/link.mjs`: the link to the HubDeck plugin.

The HubDeck plugin, `io.github.catjak.decklink.for-hubdeck.sdPlugin`:

- `manifest.json`: one action, **OpenDeck action**, for keys and dials.
- `plugin.mjs`: what HubDeck starts. It joins HubDeck's WebSocket and the link.
- `lib/host.mjs`: HubDeck's side (the messages of a Stream Deck-format plugin).
- `lib/controls.mjs`: HubDeck's controls set to the action: their presses and turns, their
  pictures and titles, the rule that holds a key down until the last control lets go, what is
  logged once, and the settings page's requests.
- `lib/words.mjs`: every message: the state at the top of the settings page, what a control
  stands for, the list of what Deck Link checks.
- `lib/opendeck-side.mjs`: what can be seen of OpenDeck while the two are not linked (is it
  installed, is the OpenDeck plugin there and new enough, does it run). Only reads files.
- `lib/pictures.mjs`: OpenDeck's pictures fitted to HubDeck's screens.
- `lib/link.mjs`: the same file as in the OpenDeck plugin (a test checks), so each folder works
  on its own.
- `pi/`: the settings page, in the same style as the OpenDeck plugin's. It talks only to its
  plugin (`sendToPlugin {type: "state" | "lists" | "pick" | "inspect"}`); the one exception is the
  picked action's own settings page, which is its OpenDeck plugin's page, fetched from OpenDeck's
  web server and connected to OpenDeck as OpenDeck's window would. A control's settings hold
  where the action is on Deck Link's deck and what it is (`{control, index, action, name, plugin,
  title, from}`); never a token.

A press of a **HubDeck action** sends HubDeck `POST /api/run` with `{profile, control}` or
`{action, params}`, and `"kind": "down"` on the push and `"kind": "up"` on the release; a dial's
turn sends `"kind": "turn"` with the ticks as `value`. A picture comes from `POST /api/preview`.

The link is TCP on `127.0.0.1`, one JSON object per line. The HubDeck plugin listens on a port the
system picks and writes it to `<HubDeck's data folder>/deck-link/link.json` with a token; the
OpenDeck plugin reads that file and connects, and each side proves with HMAC-SHA256 over a nonce
that it knows the token. Then the OpenDeck plugin sends `{type: "deck"}` (its keys and dials),
`{type: "slots"}` (what is on them) and `{type: "image", control, index, image}` for each
picture, and answers `list` (the two lists), `place` (put a pick on the deck) and `inspect` (how
to reach an action's settings page); the HubDeck plugin sends `{type: "key", index, down}` and
`{type: "dial", index, event, ticks}`, and gets `{type: "pressed", ok}` back for each. The
comments at the top of `lib/link.mjs` and `lib/deck.mjs` have the details.

How a pick gets onto the deck: OpenDeck has no message that lets a plugin make an action on a
key, but it reads a deck's profile files when the deck registers. So Deck Link takes its own deck
away (`deregisterDevice`; OpenDeck saves it), writes the deck's profile file with the new action
in it, and registers the deck again under its next id (`vd-hubdeck-2`, `-3`, ...), because
OpenDeck's window reads a deck's profile only the first time it sees an id.

Both plugins write a small `status.json` into their own folder while they run (version, process
id, what they found of the other), which the other reads to say what is missing.

Settings for tests and unusual setups, as environment variables of OpenDeck:
`DECKLINK_HUBDECK_FOLDER` names HubDeck's data folder, `DECKLINK_DEBUG=1` turns the debug lines
on, `DECKLINK_WATCH_MS` sets how often keys waiting for HubDeck ask whether it is there
(15000 by default), `DECKLINK_LINK_MS` how often the OpenDeck plugin tries the link while it
is down (3000 by default), and `DECKLINK_YOUNG_MS` how long a key made for HubDeck is kept though
no control uses it yet (60000 by default). As environment variables of HubDeck:
`DECKLINK_OPENDECK_FOLDER` names OpenDeck's config folder (both plugins take it),
`DECKLINK_DEBUG=1` as above, `DECKLINK_SETTLE_MS` how long OpenDeck may take to start its plugin
before the settings page calls that a problem (12000 by default), and `DECKLINK_PROC` the folder
read in place of `/proc` to see whether OpenDeck runs.

The tests start the OpenDeck plugin as OpenDeck does, against a stand-in OpenDeck and a stand-in
HubDeck that answers as a real HubDeck test copy did (`test/fixtures`). For HubDeck's half they
also start the HubDeck plugin as HubDeck starts a Stream Deck-format plugin, under a stand-in of
HubDeck's plugin host that also plays HubDeck's settings panel (`test/fake-hubdeck.mjs`,
`test/e2e-deck.mjs`; the HubDeck and OpenDeck source files they follow are named at their top):

```bash
npm install
```

```bash
npm test
```

A second check runs the plugin against a real HubDeck test copy, started with
`HUBDECK_AUTOMATION=<folder>`. It changes that HubDeck's profiles, so it refuses a HubDeck that
is not a test copy. Give it the test copy's data folder:

```bash
npm run check:hubdeck -- /path/to/test-copy-data
```

A HubDeck with one hub skips the checks of hub 2 and says so.

A third check runs HubDeck's half against a real HubDeck test copy: it installs the HubDeck plugin
there (asking for a restart of HubDeck the first time), sets up a profile of HubDeck's controls
set to **OpenDeck action**, and runs the OpenDeck plugin against the stand-in OpenDeck. The
pictures on HubDeck's keys are read back with `GET /api/deck/keys`; a second folder, if given,
keeps them:

```bash
npm run check:hubdeck-deck -- /path/to/test-copy-data /path/to/pictures
```

## License

Copyright (C) 2026 CatJak

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, version 3.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
[GNU General Public License](LICENSE) for more details.
