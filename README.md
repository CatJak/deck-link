# Deck Link

An [OpenDeck](https://github.com/nekename/OpenDeck) plugin that lets a Stream Deck key run a
[HubDeck](https://github.com/CatJak/hubdeck) action. Put **HubDeck action** on a key, pick in its
settings what it runs, and a press does what that HubDeck control or action does. The key shows
HubDeck's own picture of it.

With Deck Link's second plugin, for HubDeck, it also works the other way: HubDeck's own controls
press the keys of a deck that Deck Link adds to OpenDeck, so they can run any OpenDeck action.

What works now (version 0.2.0):

- A key runs either a control already set in one of HubDeck's profiles (a key, a page key, a
  hold or double press, a key of hub 2) or any action from HubDeck's list, with its settings.
- A press sends HubDeck a push and a release, as its own keys do, so an action that acts while
  the key is held (push-to-talk) gets both.
- On a Stream Deck +, a dial can hold the action too: turning sends the turns, pushing presses.
- The key shows HubDeck's picture of what it runs.
- When HubDeck isn't running, a press shows OpenDeck's alert on the key and the key shows the
  plugin's icon with a title. When HubDeck starts again, the pictures come back by themselves.
- HubDeck's controls on OpenDeck's keys: Deck Link adds a deck called **HubDeck (Deck Link)** to
  OpenDeck, with 24 keys and 4 dials. Put any OpenDeck action on its keys. In HubDeck, a control
  set to **OpenDeck key** presses one of them (a hold holds it) and shows the picture OpenDeck
  draws for it; **OpenDeck dial** turns and pushes one of its dials. See
  [HubDeck's controls on OpenDeck's keys](#hubdecks-controls-on-opendecks-keys).

Planned, not built yet:

- The same for [StreamController](https://github.com/StreamController/StreamController).

## Contents

- [Install](#install)
- [What you need](#what-you-need)
- [Tested on](#tested-on)
- [Using it](#using-it)
- [Limits](#limits)
- [If something doesn't work](#if-something-doesnt-work)
- [HubDeck's controls on OpenDeck's keys](#hubdecks-controls-on-opendecks-keys)
- [Development](#development)
- [License](#license)

## Install

The plugin is the folder `io.github.catjak.decklink.sdPlugin`. It needs no build step: copy it
into OpenDeck's plugins folder and restart OpenDeck.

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
  request and do nothing; Deck Link sees that and its settings page says so. HubDeck's controls on
  OpenDeck's keys need no `run`, only HubDeck's plugins: they were tried with `feature/run-action`
  (0.2.8); the main project's 0.2.8 has the same plugin code.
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
- HubDeck's controls on OpenDeck's keys (0.2.0): the same OpenDeck 2.14.3 and a HubDeck 0.2.8
  test copy from `feature/run-action` (commit 4b624b9, one hub of virtual modules), running at
  the same time. HubDeck started Deck Link's HubDeck plugin; OpenDeck showed the deck **HubDeck
  (Deck Link)** with its 3 rows of 8 keys and 4 dials. HubDeck's keys, pressed through the test
  copy's test input, ran OpenDeck's **Run Command** (it wrote a file at the push and at the
  release; held 1.5 s, the OpenDeck key stayed down as long) and **Toggle Action**, and HubDeck's
  dial turned and pushed a dial's **Run Command**. OpenDeck's pictures (the title Run Command set,
  the toggle's two states, OpenDeck's alert) came to HubDeck's keys without a press. HubDeck quit
  and started again, OpenDeck quit and started again (once with its window hidden), and the deck
  fell asleep in OpenDeck: each time it came back by itself.

Not tried: a real Stream Deck or Stream Deck +, a Multi Action, OpenDeck from Flathub, other
distributions, macOS and Windows (the plugin is written for them, but has never run there), a
real HubDeck deck showing OpenDeck's pictures (the test copy's pictures were read back through its
API).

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

## HubDeck's controls on OpenDeck's keys

This half works the other way round: a HubDeck control runs an OpenDeck action. Deck Link's
OpenDeck plugin adds a deck to OpenDeck, **HubDeck (Deck Link)**, with 3 rows of 8 keys and a row
of 4 dials. Anything OpenDeck offers can go on its keys: OpenDeck's own actions, other plugins'
actions, a Multi Action. In HubDeck, a control set to **OpenDeck key** presses one of those keys
and shows the picture OpenDeck draws for it; **OpenDeck dial** turns and pushes one of the dials.

It needs a second plugin, for HubDeck: the folder `io.github.catjak.decklink.hubdeckPlugin`. The
two plugins find each other by themselves, whichever starts first, and again after either
restarts.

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
cp -r ~/deck-link/io.github.catjak.decklink.hubdeckPlugin ~/.local/share/dev.hubdeck.app/plugins/
```

Then quit and start HubDeck. HubDeck starts the plugin with `node`, so Node 22 or later must be
where HubDeck finds it (on the `PATH`). In HubDeck, the actions **OpenDeck key** and **OpenDeck
dial** appear in a group called **Deck Link**.

OpenDeck's Deck Link plugin must be 0.2.0 or later: copy it again as under [Install](#install)
and restart OpenDeck. It looks for the HubDeck plugin in the plugins folder of the HubDeck data
folder it uses (found by itself, or the one set at the bottom of a **HubDeck action**'s settings
page). Once it finds it, the deck **HubDeck (Deck Link)** is in OpenDeck's list of decks, at the
top left of its window. Until then OpenDeck gets no extra deck, and Deck Link's log says once
where it looked.

To update, pull, copy both folders again and restart both apps.

### Using it

1. In OpenDeck, choose the deck **HubDeck (Deck Link)** at the top left, and put an action on one
   of its keys as on any deck: for example OpenDeck's **Run Command**.
2. In HubDeck, set a control to **OpenDeck key** (group **Deck Link**) and pick the key. Keys
   count from the top left, 8 to a row: **Key 9: row 2, column 1** is the first key of the second
   row.
3. The HubDeck control shows OpenDeck's picture of that key, with its title. Press it: OpenDeck
   runs the key's action. Holding it holds the OpenDeck key down until you let go, so an action
   that acts on the release gets it then.
4. **OpenDeck dial** does the same for one of the 4 dials: turning turns it, pushing pushes it.
   It can sit on HubDeck's dial, a knob or a key.

When the OpenDeck key's picture changes (a title, a state, OpenDeck's alert), the HubDeck control
changes with it, without a press.

Several HubDeck controls may press the same OpenDeck key. While one holds it down, another's push
does not press it again; it goes up when the last one lets go.

The deck has its own profiles in OpenDeck, as any deck: switch the deck's profile in OpenDeck and
HubDeck's controls show and run that profile's keys.

What a HubDeck control shows instead of a picture:

| It shows | Why |
| --- | --- |
| **Key 5: empty** | That OpenDeck key has no action (in the deck's current profile). |
| **Key 5: no OpenDeck** | OpenDeck is not running, or its Deck Link is older than 0.2.0. A press goes nowhere; HubDeck's log says so once, not at every press. |
| **Pick a key** (or **Pick a dial**) | Nothing picked in the control's settings yet. |

**HubDeck action** keys on this deck are refused when they would press this deck again: a
**HubDeck action** that runs a control set to **OpenDeck key** or **OpenDeck dial** (directly,
or through a control of a profile) would go round in circles. Its key shows OpenDeck's alert and
Deck Link's log says why, once. A **HubDeck action** that runs anything else works on this deck
as on any other.

### Limits of this half

- **24 keys and 4 dials**, always: as much as OpenDeck's window shows without scrolling.
- **OpenDeck's window shows no sign when HubDeck isn't running.** The deck stays in OpenDeck,
  with its keys, while OpenDeck runs, so you can set it up before HubDeck starts. Its actions
  still run from OpenDeck's window.
- **Pictures are OpenDeck's**, 144 x 144 for a key and 200 x 100 for a dial, which HubDeck scales
  to its own keys; a key's picture on HubDeck's round dial, and a dial's on a key, are shown
  whole on black.
- **Knobs, and a key's hold or double press,** show nothing of OpenDeck's: HubDeck draws no
  picture of their own there.
- **A fader's slide** is not sent.
- **Quick turns may arrive added up.** HubDeck adds up turns of a control that wait to be
  handled, so two quick turns of +3 and -1 can reach OpenDeck as one turn of +2.
- **If Deck Link stops inside OpenDeck on its own, OpenDeck doesn't start it again** (seen with
  OpenDeck 2.14.3). HubDeck's controls then say "no OpenDeck" until OpenDeck is restarted, or
  Deck Link is reloaded under **Plugins** (with developer mode on).

### If something doesn't work here

1. Read Deck Link's log in OpenDeck (the same as [above](#if-something-doesnt-work)). It says
   whether it found HubDeck's plugin, added the deck, and linked:

   ```bash
   grep -i "deck\|link" ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
   ```

   `linked to HubDeck's Deck Link plugin` means both halves talk. `installed but not running`
   means HubDeck, or its plugin, is not running.
2. Read HubDeck's log. The plugin's lines start with `plugin io.github.catjak.decklink:`:

   ```bash
   grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 20
   ```

   `OpenDeck's Deck Link plugin linked.` means both halves talk.
3. For more detail, put a file named `debug.txt` in the HubDeck plugin's folder (and in the
   OpenDeck plugin's folder, as above). Delete it to turn the lines off again.

The HubDeck plugin writes `link.json` in its folder: the port it listens on (127.0.0.1 only) and
a random token, readable by your user only. OpenDeck's plugin reads it to connect. The token
never goes over the connection or into a log; each side proves it read the same file. A new one
is made at each start of the plugin. When HubDeck kills the plugin (as it does when it quits), an
old `link.json` may stay behind; it does no harm, and the next start replaces it.

## Development

Both plugins are plain Node (22 or later, no npm packages), and the settings page plain HTML,
CSS and JavaScript. The OpenDeck plugin, `io.github.catjak.decklink.sdPlugin`:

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
  `encoderUp` for it). It keeps the last picture OpenDeck sent for each key and dial
  (`setImage`) and passes it on to HubDeck.
- `lib/link.mjs`: the link to the HubDeck plugin.

The HubDeck plugin, `io.github.catjak.decklink.hubdeckPlugin`:

- `manifest.json`: the two actions, **OpenDeck key** (`key`, which key) and **OpenDeck dial**
  (`dial`, which dial).
- `plugin.mjs`: what HubDeck starts (HubDeck's `docs/PLUGINS.md`). It joins HubDeck's WebSocket
  and the link.
- `lib/keys.mjs`: HubDeck's controls set to the two actions: their presses and turns, their
  pictures and titles, and the rule that holds a key down until the last control lets go.
- `lib/link.mjs`: the same file as in the OpenDeck plugin (a test checks), so each folder works
  on its own.

A press sends HubDeck `POST /api/run` with `{profile, control}` or `{action, params}`, and
`"kind": "down"` on the push and `"kind": "up"` on the release; a dial's turn sends
`"kind": "turn"` with the ticks as `value`. A picture comes from `POST /api/preview`.

The link is TCP on `127.0.0.1`, one JSON object per line. The HubDeck plugin listens on a port the
system picks and writes it to `link.json` with a token; the OpenDeck plugin reads that file and
connects, and each side proves with HMAC-SHA256 over a nonce that it knows the token. Then the
OpenDeck plugin sends `{type: "deck"}` (its keys and dials) and `{type: "image", control, index,
image}` for each picture, and the HubDeck plugin sends `{type: "key", index, down}` and
`{type: "dial", index, event, ticks}`. The comment at the top of `lib/link.mjs` has the details.

Settings for tests and unusual setups, as environment variables of OpenDeck:
`DECKLINK_HUBDECK_FOLDER` names HubDeck's data folder, `DECKLINK_DEBUG=1` turns the debug lines
on, `DECKLINK_WATCH_MS` sets how often keys waiting for HubDeck ask whether it is there
(15000 by default), and `DECKLINK_LINK_MS` how often the OpenDeck plugin tries the link while it
is down (3000 by default). `DECKLINK_DEBUG=1` works for the HubDeck plugin too, as an environment
variable of HubDeck.

The tests start the plugin as OpenDeck does, against a stand-in OpenDeck and a stand-in HubDeck
that answers as a real HubDeck test copy did (`test/fixtures`). For the deck, they also start the
HubDeck plugin as HubDeck does, under a stand-in of HubDeck's plugin host
(`test/fake-hubdeck.mjs`, `test/e2e-deck.mjs`; the HubDeck and OpenDeck source files they follow
are named at their top):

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

A third check runs the deck against a real HubDeck test copy: it installs the HubDeck plugin there
(asking for a restart of HubDeck the first time), sets up a profile of HubDeck's controls set to
OpenDeck's keys, and runs the OpenDeck plugin against the stand-in OpenDeck. The pictures on
HubDeck's keys are read back with `GET /api/deck/keys`; a second folder, if given, keeps them:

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
