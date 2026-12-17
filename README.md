# Deck Link

An [OpenDeck](https://github.com/nekename/OpenDeck) plugin that lets a Stream Deck key run a
[HubDeck](https://github.com/CatJak/hubdeck) action. Put **HubDeck action** on a key, pick in its
settings what it runs, and a press does what that HubDeck control or action does. The key shows
HubDeck's own picture of it.

What works now (version 0.1.0):

- A key runs either a control already set in one of HubDeck's profiles (a key, a page key, a
  hold or double press, a key of hub 2) or any action from HubDeck's list, with its settings.
- A press sends HubDeck a push and a release, as its own keys do, so an action that acts while
  the key is held (push-to-talk) gets both.
- On a Stream Deck +, a dial can hold the action too: turning sends the turns, pushing presses.
- The key shows HubDeck's picture of what it runs.
- When HubDeck isn't running, a press shows OpenDeck's alert on the key and the key shows the
  plugin's icon with a title. When HubDeck starts again, the pictures come back by themselves.

Planned, not built yet:

- HubDeck's own controls running OpenDeck's actions, through a deck that Deck Link would add to
  OpenDeck.
- The same for [StreamController](https://github.com/StreamController/StreamController).

## Contents

- [Install](#install)
- [What you need](#what-you-need)
- [Tested on](#tested-on)
- [Using it](#using-it)
- [Limits](#limits)
- [If something doesn't work](#if-something-doesnt-work)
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
- **A HubDeck that has `run`**: a build of the `personal/multi-hub-linux` or `feature/run-action`
  branch of [github.com/CatJak/hubdeck](https://github.com/CatJak/hubdeck) (HubDeck 0.2.5). Other
  HubDeck builds take the request and do nothing; Deck Link sees that and its settings page says
  so.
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

Not tried: a real Stream Deck or Stream Deck +, a Multi Action, OpenDeck from Flathub, other
distributions, macOS and Windows (the plugin is written for them, but has never run there).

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

## Development

The plugin is plain Node (22 or later, no npm packages) and plain HTML, CSS and JavaScript for
the settings page:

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

A press sends HubDeck `POST /api/run` with `{profile, control}` or `{action, params}`, and
`"kind": "down"` on the push and `"kind": "up"` on the release; a dial's turn sends
`"kind": "turn"` with the ticks as `value`. A picture comes from `POST /api/preview`.

Three settings for tests and unusual setups, as environment variables of OpenDeck:
`DECKLINK_HUBDECK_FOLDER` names HubDeck's data folder, `DECKLINK_DEBUG=1` turns the debug lines
on, and `DECKLINK_WATCH_MS` sets how often keys waiting for HubDeck ask whether it is there
(15000 by default).

The tests start the plugin as OpenDeck does, against a stand-in OpenDeck and a stand-in HubDeck
that answers as a real HubDeck test copy did (`test/fixtures`):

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

## License

Copyright (C) 2026 CatJak

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, version 3.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
[GNU General Public License](LICENSE) for more details.
