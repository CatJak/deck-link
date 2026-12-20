# Deck Link

Deck Link connects [HubDeck](https://github.com/CatJak/hubdeck) with
[OpenDeck](https://github.com/nekename/OpenDeck) and with
[StreamController](https://github.com/StreamController/StreamController) on one computer, both
ways. It is three plugins, one for each app:

- **In OpenDeck**: put **HubDeck action** on a Stream Deck key, pick in its settings what it runs,
  and a press does what that HubDeck control or action does. The key shows HubDeck's own picture
  of it.
- **In StreamController**: the same, with **HubDeck action** on a key or dial. See
  [StreamController](#streamcontroller).
- **In HubDeck**: set a control to **OpenDeck or StreamController action**, choose the app, pick in
  its settings a key that is already set there or any action of its plugins, and a press runs it
  in that app. The control shows that app's picture of it.

What works now (version 0.4.1):

- A key runs either a control already set in one of HubDeck's profiles (a key, a page key, a
  hold or double press, a key of hub 2) or any action from HubDeck's list, with its settings.
- A press sends HubDeck a push and a release, as its own keys do, so an action that acts while
  the key is held (push-to-talk) gets both.
- On a Stream Deck +, a dial can hold the action too: turning sends the turns, pushing presses.
- The key shows HubDeck's picture of what it runs.
- When HubDeck isn't running, a press shows OpenDeck's alert on the key and the key shows the
  plugin's icon with a title. When HubDeck starts again, the pictures come back by themselves.
- The other way: a HubDeck control set to **OpenDeck or StreamController action** runs a key or
  dial that is set in one of OpenDeck's profiles (picked from a list with its name, what it does
  and its picture), or a new action of any plugin installed in OpenDeck, set up in HubDeck's own
  settings panel. See
  [HubDeck's controls running OpenDeck's actions](#hubdecks-controls-running-opendecks-actions).
- Since 0.4.0: all of this with StreamController too, in both directions. See
  [StreamController](#streamcontroller).
- New in 0.4.1: every kind of setting a HubDeck action has gets a field of its own in both
  settings pages (see [The settings of a HubDeck action](#the-settings-of-a-hubdeck-action)), the
  settings in StreamController are laid out anew, and all three plugins say so when HubDeck's
  `run` switch is off (see [What you need](#what-you-need)).

## Contents

- [Install](#install)
- [What you need](#what-you-need)
- [Tested on](#tested-on)
- [Using it](#using-it)
- [Limits](#limits)
- [If something doesn't work](#if-something-doesnt-work)
- [HubDeck's controls running OpenDeck's actions](#hubdecks-controls-running-opendecks-actions)
- [StreamController](#streamcontroller)
- [Development](#development)
- [Licences and credits](#licences-and-credits)
- [License](#license)

## Install

Deck Link is three plugins, one in a folder for each app. Copy what is inside the app's folder
into that app's plugins folder; none needs a build step:

| For | Copy this | Into | Gives |
| --- | --- | --- | --- |
| OpenDeck | `for-opendeck/io.github.catjak.decklink.sdPlugin` | OpenDeck's plugins folder | **HubDeck action** in OpenDeck |
| HubDeck | `for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin` | HubDeck's plugins folder | **OpenDeck or StreamController action** in HubDeck |
| StreamController | `for-streamcontroller/io_github_catjak_decklink` | StreamController's plugins folder | **HubDeck action** in StreamController |

The long names inside are the plugins' ids. Each app finds its plugin by that name and stores it
in every key set to the plugin, so the copied folder must keep it: renamed, the keys you have set
would no longer find their plugin, and a later update would leave a second copy beside the first.
In the apps' own windows all three are called **Deck Link**.

This part installs the first one. The second is under
[Install the HubDeck plugin](#install-the-hubdeck-plugin), the third under
[Install the StreamController plugin](#install-the-streamcontroller-plugin). A folder put into the
wrong app says so in that app's log and on its key (**For OpenDeck** or **For HubDeck**).

Coming from 0.4.0 or earlier: the plugins moved into the `for-...` folders of this repository, so
the copy commands below changed. The installed folders are named as before, so nothing has to be
deleted and no key has to be set again: pull, copy from the new place, restart the app.

Get it:

```bash
git clone https://github.com/CatJak/deck-link ~/deck-link
```

### OpenDeck installed natively (rpm, deb, AppImage)

Copy the folder:

```bash
cp -r ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/
```

Then quit and start OpenDeck. **HubDeck action** appears in the list on the right, in a group
called **Deck Link**.

To update, pull, copy again and restart OpenDeck:

```bash
git -C ~/deck-link pull
```

```bash
cp -r ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/
```

Instead of copying, OpenDeck can install the folder from a zip: in OpenDeck, **Plugins**, then
**Install from file**. Make the zip with:

```bash
cd ~/deck-link/for-opendeck
```

```bash
zip -r ~/deck-link.streamDeckPlugin io.github.catjak.decklink.sdPlugin
```

### OpenDeck from Flathub

The plugins folder is inside the Flatpak's own folder:

```bash
cp -r ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.var/app/me.amankhanna.opendeck/config/opendeck/plugins/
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
ln -s ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin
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
- **HubDeck's `run` switched on.** A HubDeck of the `feature/run-action` branch lets other
  programs run its controls and actions only when you allow it, and a fresh HubDeck starts with
  the switch off. In HubDeck, open **Settings > Plugins**, and under **Advanced** switch on
  **"Let other programs run your controls and actions"**. Nothing has to be restarted. While it
  is off, a press of a **HubDeck action** key does nothing but show the app's alert, and all
  three plugins' settings pages say so and name the switch; the note goes by itself when the
  switch is on. HubDeck's controls running OpenDeck's or StreamController's actions do not need
  it. (The `personal/multi-hub-linux` build has no such switch; its `run` is always on.)
- **HubDeck running on the same computer, as the same user.** Deck Link talks to it only on
  `127.0.0.1`, with the token HubDeck keeps in its data folder.
- For the StreamController plugin: **StreamController 1.5.0-beta.16 or later**; see
  [StreamController](#streamcontroller).

## Tested on

**Version 0.3.0 passed the owner's test with a real Stream Deck and a real HubDeck (MasterHUB) on
2026-12-19**, OpenDeck in both directions. The StreamController half (since 0.4.0) and what is new
in 0.4.1 have not met a real deck yet; [docs/TESTING.md](docs/TESTING.md) has the steps.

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
  plugins folder; HubDeck started it and listed **OpenDeck action** (the name in 0.3.0). A key was
  set to it in HubDeck's own window, and its settings page was used in HubDeck's panel at both widths the
  panel has (344 and 312 px; the page gets 305 and 273 px): every message at the top, both lists
  with OpenDeck's pictures, **Find**, a pick from each list, the picked action's own settings typed
  into there. HubDeck's keys, pressed through the test copy's test input, then ran a copy of a
  **Run Command** key of the stand-in deck (it wrote a file at the push and another at the
  release), a copy of a **Toggle Action** shared by two HubDeck keys (its two actions in turn), a
  key of a profile OpenDeck was not showing, and a new **Run Command** made from HubDeck; the dial
  turned a copy of a dial, and a knob turned and pushed it. OpenDeck's pictures came to HubDeck's
  key screen. A key that would press itself was not run. HubDeck quit and started again, OpenDeck quit and
  started again (once with its window hidden), and HubDeck's plugin was stopped by hand: each
  time the two linked again by themselves. Each folder was also put into the wrong app once.

- StreamController (0.4.0): **StreamController 1.5.0-beta.16 from source** (the tag
  `1.5.0-beta.16`; before it the commit 0f43996, which differs only in parts Deck Link does not
  use), in an Ubuntu 26.04 root under Xvfb, with one stand-in **Stream Deck +** of its own (its
  developer setting for fake decks), OSPlugin and DeckPlugin installed, against a HubDeck 0.2.8
  test copy as above. Its data folder was `~/.var/app/com.core447.StreamController/data`, as for
  the Flatpak. The plugin was installed by copying its folder; everything was set up through
  StreamController's own window and HubDeck's. StreamController's keys and dial ran HubDeck
  controls and actions (a page key, a counter, Volume turned and pushed) with HubDeck's pictures;
  HubDeck's keys and knobs ran StreamController's **Easy Run Command** (a copy of a key, and a new
  one set up from HubDeck's page) and a dial of Deck Link's deck; every state of both settings
  pages was seen (not installed, too old, not running, not loaded, not found, turned off,
  linked); each app quit and came back in both orders, and HubDeck's plugin was replaced by an
  older and then the newer version, each time linking again by itself. OpenDeck's checks against
  the same HubDeck passed again with StreamController linked at the same time.
- The settings and the `run` switch (0.4.1): the same StreamController from source under Xvfb, now
  with a stand-in **Stream Deck XL** and a stand-in **Stream Deck +**, the same OpenDeck 2.14.3,
  and a HubDeck 0.2.8 test copy from `feature/run-action` (commit fafc702, the one with the `run`
  switch). In StreamController's own window, with the settings of a key of the XL open and then
  those of a dial of the +, a script inside StreamController picked each of the 82 actions that
  HubDeck had, as a click on its row does, and set each of their 141 settings through its field:
  every setting got the field of its kind, kept what was set, and fitted the width the window
  gives. By mouse and keyboard there: a control picked from the list, a program and a file
  picked, a key combination recorded, a picture chosen and given to HubDeck, and a double click
  on the key, which ran it in HubDeck. In OpenDeck's panel the page listed HubDeck's actions; 17
  of them, which between them have every kind of setting, were picked there and looked at beside
  StreamController's form; a typed value, a pick and two steps were stored by OpenDeck, and a
  token typed there was neither in the page after it was opened again nor in a log. With
  HubDeck's `run` switched off and on again, and with HubDeck stopped and started again, the
  settings of both plugins and the page in HubDeck's own window said so and recovered by
  themselves, with one line in each log. The presses for that came from StreamController's own
  handling of a key press; for OpenDeck they were made with the plugin's own process against the
  stand-in OpenDeck and the real HubDeck test copy, not in OpenDeck's window.

Not tried: a real Stream Deck (XL, MK.2 or +) under StreamController, a real HubDeck deck with
StreamController (the test copy's key screen was read back through its API, and its presses came
from its test input), **StreamController's Flatpak** (Flathub could not be reached; the paths
and rights were checked in its source, and [docs/TESTING.md](docs/TESTING.md) has the commands
that settle them), StreamController started at login without its window, a Multi Action,
OpenDeck from Flathub, other distributions, macOS and Windows (the Node plugins are written for
them, but have never run there), OpenDeck versions other than 2.14.3.

The plugins' own tests (`npm test`) run them against stand-ins for OpenDeck, StreamController and
HubDeck. They show that the plugins do what they are meant to do, not that they work on your
system.

## Using it

1. Drag **HubDeck action** onto a key.
2. Click the key. Its settings show below the deck.
3. Pick what it runs:
   - **Already set in HubDeck**: the controls of HubDeck's profiles, by profile, hub and page.
     The key then does whatever that control does in HubDeck, and follows it when you change it
     there.
   - **Any HubDeck action**: HubDeck's actions, grouped as HubDeck groups them (a plugin's
     actions under the plugin's name). Its settings show below the list; **Its settings ↓** in
     the **Runs** row at the top goes there.
4. Type in **Find** to narrow the list. **Refresh** reads HubDeck's lists again and redraws the
   key.

### The settings of a HubDeck action

An action picked under **Any HubDeck action** has the settings HubDeck's own window has for it,
and each kind of setting gets a field made for it, the same in OpenDeck's page and in
StreamController's. HubDeck's help text for a setting is written under its field. What is set is
stored at once; there is no save button.

| Kind of setting | The field | Where the choices come from |
| --- | --- | --- |
| A choice from a fixed list | A list | HubDeck's catalog of actions |
| A number | A number field with HubDeck's smallest, largest and step | HubDeck's catalog |
| Text, one line | A text field; a colour (`#rrggbb`) also gets a colour picker | Typed |
| Text, several lines | A text box of several lines | Typed |
| A profile | A list | HubDeck's profiles |
| A page | A list (**The main page** and the pages by name) | The pages of HubDeck's profiles |
| A file, folder, program or address | A text field, **Pick…** with the installed programs, and in StreamController **Browse…** for a file | HubDeck's list of installed programs; a file chooser in StreamController. OpenDeck's page cannot open a file chooser that gives a path, so there the path is typed. |
| A game | A text field with **Pick…** | The games HubDeck found on this computer; a launcher's link can be typed |
| A program by the name it runs under | A text field with **Pick…** | The programs HubDeck saw running and the installed ones |
| A key combination | A text field, **Record** (press the keys) and **Special key…** | Typed or recorded; the special keys are HubDeck's (F13 to F24, media keys and such) |
| A picture | The picture's name, **Choose…** for a file and **Remove** | A chosen file (PNG, JPEG, GIF, WebP, SVG; up to 15 MB) is given to HubDeck, which keeps it and gives its name back |
| A pet's fit | Three numbers side by side: size, left and right, up and down | Typed; shown once the pet has a picture |
| The steps of a multi action | A list: add a step, pick its action, set that action's own settings, a wait before it and a condition, move it up or down, remove it | HubDeck's actions that take a press |
| The modes of a dial | The same kind of list, with a name for each mode | HubDeck's actions that take a turn |
| A Spotify playlist | A text field with **Pick…** | Your playlists, while Spotify is connected in HubDeck; otherwise typed |
| An audio device | A text field with **Pick…** | **Typed**: HubDeck gives other programs no list of them. **Pick…** offers the names your HubDeck profiles already use. |
| A MIDI output | The same | **Typed**, for the same reason |
| A scene, source, light or other name of a connected service (OBS, Streamlabs, Home Assistant, Twitch) | The same | **Typed**, exactly as the service has it, for the same reason |
| A place (for the weather) | The same; written `Name\|latitude\|longitude`, e.g. `Berlin\|52.52\|13.41` | **Typed**: the city search is only in HubDeck's window |
| A token or password | A password field. Once set it shows **Set (not shown)**; it is never shown again and never logged | **Typed.** HubDeck keeps the token itself in the system's password store and only its own window can save one; the field holds the name HubDeck gave it. |
| A kind Deck Link does not know yet | Its value as JSON, in a box of several lines | Typed |

Where a field is typed because HubDeck has no list for other programs, the line under it says
so. The easier way for those (and the only one for a new token): set the action up on a control
in HubDeck's own window, which has all the lists, and pick that control under **Already set in
HubDeck**.

A pick under **Already set in HubDeck** has nothing to set here: the key does what the control
does in HubDeck, with the settings it has there. To change them, change the control in HubDeck's
own window; the key follows. Deck Link reads HubDeck's profiles and never changes them.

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

**OpenDeck shows only "HubDeck (Deck Link)" and not your Stream Deck:** that is not Deck Link.
StreamController is running and holds the deck, or was killed and left it without a driver. See
[One Stream Deck, one app](#one-stream-deck-one-app).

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
   | HubDeck does not let other programs run anything yet | HubDeck's `run` switch is off. In HubDeck, open **Settings > Plugins**, and under **Advanced** switch on **"Let other programs run your controls and actions"**. Nothing has to be restarted; the note goes by itself within a few seconds. |
   | This HubDeck cannot run actions for other decks | HubDeck is a build without `run`: see [What you need](#what-you-need). |

   The page learns that the switch went off at the next press of a key, when it is opened and on
   **Refresh**. The log has one line for it however often the key is pressed, and one when presses
   go through again.

3. Check that this HubDeck has `run`. This asks it to run nothing:

   ```bash
   curl -s -X POST -H "Authorization: Bearer $(cat ~/.local/share/dev.hubdeck.app/api-token)" -d '{}' "http://127.0.0.1:$(cat ~/.local/share/dev.hubdeck.app/api-http-port)/api/run"
   ```

   `{"error":"give a control (a binding stored in a profile) or an action"}` means it has `run`
   and the switch is on. An answer that names the switch (status 403; add `-i` to see it) means
   it has `run` and the switch is off: see [What you need](#what-you-need). `{"ok":true}` means
   this HubDeck has no `run` at all.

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
plugins: the one for OpenDeck (above) and the one for HubDeck, which is in the folder
`for-hubdeck`. The two find each other by themselves, whichever app starts first, and again after
either restarts.

In HubDeck, a control set to **OpenDeck or StreamController action** has a settings page like
the one of **HubDeck action** in OpenDeck: a message at the top that says whether the two are
linked, what the control runs, **Find**, **Refresh**, and two lists to pick from.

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
cp -r ~/deck-link/for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin ~/.local/share/dev.hubdeck.app/plugins/
```

If Deck Link 0.2 was installed, delete its HubDeck plugin. It was a different kind of plugin, in
a folder of its own, and this version does not use it:

```bash
rm -r ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.hubdeckPlugin
```

Then quit and start HubDeck. HubDeck starts the plugin with `node`, so Node 22 or later must be
where HubDeck finds it. In HubDeck, **OpenDeck or StreamController action** appears in a group
called **Deck Link** (click a control, **Change**, **Deck Link**).

OpenDeck's Deck Link plugin must be 0.4.0 or later: copy it again as under [Install](#install)
and restart OpenDeck. The same for StreamController's (see
[Install the StreamController plugin](#install-the-streamcontroller-plugin)). The three are best
kept at the same version.

The action was called **OpenDeck action** up to 0.3.0. It has the same id, so controls set to it
keep working.

To update, pull, copy both folders again and restart both apps. The copy goes over the folder
that is there, under the same name; nothing has to be deleted first.

While the old 0.2 folder is still in HubDeck's plugins folder, both plugins say so in their logs
and the settings page shows it in a red box. Controls that were set to its **OpenDeck key** or
**OpenDeck dial** do nothing any more: set them to **OpenDeck or StreamController action** and
pick again.

### Using it

1. In HubDeck, click a control, press **Change** and pick **OpenDeck or StreamController action**
   (group **Deck Link**). Its settings show in HubDeck's panel on the right. **App** at the top
   chooses OpenDeck or StreamController, and says how the link to each stands; with only one of
   them linked, the page chooses it by itself. This part is about OpenDeck; StreamController's is
   under [StreamController](#streamcontroller).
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

While HubDeck's `run` switch is off, this page has a note above its lists: keys of OpenDeck and
StreamController set to **HubDeck action** do nothing until **"Let other programs run your
controls and actions"** is switched on in HubDeck's **Settings > Plugins**, under **Advanced**
(see [What you need](#what-you-need)). What this control runs does not need the switch. The note
goes by itself a few seconds after the switch is on, and HubDeck's log has one line when the
switch is found off and one when it is on again.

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
runs a HubDeck control set to **OpenDeck or StreamController action**): it would go round in
circles. Its key shows OpenDeck's alert and Deck Link's log in OpenDeck says why, once. Keys of your Stream Deck that run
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

   `Stream Deck plugin io.github.catjak.decklink.for-hubdeck 0.4.1 started` means HubDeck started
   it; `Deck Link 0.4.1 started (Node v22...)` that it joined HubDeck; `OpenDeck's Deck Link plugin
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

## StreamController

Deck Link's third plugin, in the folder `for-streamcontroller`, does in
[StreamController](https://github.com/StreamController/StreamController) what the first does in
OpenDeck, and with Deck Link's HubDeck plugin it also lets HubDeck's controls run
StreamController's actions:

- **A StreamController key or dial runs HubDeck.** Put **HubDeck action** on it and pick a
  HubDeck control or any HubDeck action. The key shows HubDeck's picture of it; a press sends a
  push and a release, a dial's turn sends turns.
- **A HubDeck control runs StreamController.** Set it to **OpenDeck or StreamController action**
  in HubDeck, choose **StreamController** under **App**, and pick a key that is already set in
  StreamController or any action of its plugins.

OpenDeck and StreamController can both be linked to HubDeck at the same time, or only one of
them. **A Stream Deck itself belongs to one of the two apps at a time**: see
[One Stream Deck, one app](#one-stream-deck-one-app). The plugin is
written in Python and uses only what StreamController brings with it; it needs no Node and no
extra packages.

### One Stream Deck, one app

This is how the two apps are built; Deck Link has no part in it and cannot change it.

- OpenDeck opens a Stream Deck through the kernel's HID driver (`usbhid`, as hidraw).
  StreamController opens it through libusb, which takes the deck away from that driver. (Read in
  both apps' source: OpenDeck's `hidapi` with its default hidraw backend, StreamController's
  `StreamDeck` library with `libhidapi-libusb`.)
- So **while StreamController runs, OpenDeck does not list the deck**. OpenDeck's window then
  shows only **HubDeck (Deck Link)**, which is Deck Link's own deck and not a Stream Deck, and its
  log has no line about a Stream Deck at all.
- **Quit StreamController from its own menu** before you use the deck in OpenDeck. Closing its
  window is not enough (it keeps running), and killing it (`flatpak kill`, `kill`) leaves the deck
  with no driver at all, so OpenDeck still does not see it.
- Both apps can be set to start at login. If both are, they take the deck from each other.

**A deck OpenDeck does not see any more.** Look for it:

```bash
lsusb -t
```

The Stream Deck is a `Human Interface Device` line. `Driver=usbhid`: the kernel has it and
OpenDeck can open it (restart OpenDeck). `Driver=usbfs`: a program holds it through libusb
(StreamController, if it runs). `Driver=[none]`: nobody has it; hand it back to the kernel. The
deck's path is its bus and ports from that tree: `Bus 001`, then `Port 005`, `Port 002`,
`Port 004` is `1-5.2.4`. With that path:

```bash
echo 0 | sudo tee /sys/bus/usb/devices/1-5.2.4/authorized
```

```bash
echo 1 | sudo tee /sys/bus/usb/devices/1-5.2.4/authorized
```

```bash
readlink /sys/bus/usb/devices/1-5.2.4:1.0/driver
```

The last one should print a path that ends in `usbhid`; then restart OpenDeck. Unplugging the
deck's own cable for ten seconds does the same. This is what brought a Stream Deck XL back on
2026-12-19, on the one computer it happened on; binding `usbhid` by hand
(`/sys/bus/usb/drivers/usbhid/bind`) timed out there.

### What you need

- **StreamController 1.5.0-beta.16 or later.** As a Flatpak (`com.core447.StreamController`,
  from Flathub) or run from source. The Flatpak's version:

  ```bash
  flatpak info com.core447.StreamController
  ```

  The line `Version:` must say 1.5.0-beta.16 or later. An older StreamController turns the plugin
  off when it starts: see [If StreamController is too old](#if-streamcontroller-is-too-old).
- **HubDeck with `run`, and its `run` switch on**, on the same computer and as the same user, as
  under [What you need](#what-you-need).
- For HubDeck's controls running StreamController's actions: **Deck Link's HubDeck plugin 0.4.0
  or later** in HubDeck (see [Install the HubDeck plugin](#install-the-hubdeck-plugin)).

### Install the StreamController plugin

Deck Link is not in StreamController's store; copy its folder into StreamController's plugins
folder. For the Flatpak (`com.core447.StreamController`, from Flathub) that is
`~/.var/app/com.core447.StreamController/data/plugins/`, and a StreamController run from source
uses the same folder unless it was told another:

```bash
mkdir -p ~/.var/app/com.core447.StreamController/data/plugins
```

```bash
cp -r ~/deck-link/for-streamcontroller/io_github_catjak_decklink ~/.var/app/com.core447.StreamController/data/plugins/
```

Then quit StreamController and start it again. It loads plugins when it starts, so a plugin put
in while it runs is not seen until then. Closing its window may leave it running in the
background: quit it with **Quit** in its main menu (top right), or with:

```bash
flatpak kill com.core447.StreamController
```

and start it again:

```bash
flatpak run com.core447.StreamController
```

From source, stop it and start `main.py` again as you usually do. If StreamController's data
folder was moved (its settings `data-path`, or `--data` on the command line), use that folder's
`plugins/` instead.

To update: pull, copy the folder again with the same command, quit and start StreamController.
The copy goes over the folder that is there; the keys you have set stay as they are.

The folder's name, `io_github_catjak_decklink`, must stay: StreamController loads a plugin by its
folder's name and keeps the plugin's own settings under it. In StreamController's window the
plugin is **Deck Link**.

The Flatpak needs no extra rights for Deck Link: StreamController's Flatpak may read your home
folder and use the network, which covers HubDeck's folder `~/.local/share/dev.hubdeck.app` and
`127.0.0.1`. Only if those rights were taken away (with `flatpak override` or a tool such as
Flatseal), the plugin says so in its settings and in StreamController's log, with the command that
gives the right back. They are:

```bash
flatpak override --user --share=network com.core447.StreamController
```

```bash
flatpak override --user --filesystem=~/.local/share/dev.hubdeck.app:ro com.core447.StreamController
```

To see what overrides there are:

```bash
flatpak override --user --show com.core447.StreamController
```

### Using it in StreamController

1. In StreamController's window, click a key or a dial, **Add Action**, then **HubDeck action**
   under **Deck Link**.
2. Its settings show below it, from the top:
   - A box that says what is wrong, only when something is (HubDeck not running, its `run` switch
     off and so on; the table under
     [If something doesn't work with StreamController](#if-something-doesnt-work-with-streamcontroller)).
   - **Runs**: what the key runs, with HubDeck's picture of it, or **Nothing yet**.
   - The lists to pick from, open while nothing is picked: **Find**, **Refresh**, and the tabs
     **Already set in HubDeck** and **Any HubDeck action**, as in OpenDeck (see
     [Using it](#using-it)). The lists take the room they need, up to a part of the window, and
     scroll inside it.
3. Pick. The lists fold away, and for a pick from **Any HubDeck action** that action's settings
   stand right under **Runs**, titled with its name: one field for each setting, with HubDeck's
   help under it, the same fields as in OpenDeck's page (see
   [The settings of a HubDeck action](#the-settings-of-a-hubdeck-action)). What is set is stored at
   once. **Change…** in the **Runs** row opens the lists again, at what is picked; **Hide the
   lists** folds them away.
4. Press the key. A dial turns and pushes what it runs.

In StreamController the field for a file has **Browse…**, which opens the system's file chooser,
and the field for a picture **Choose…**. Under the Flatpak a chosen file comes through the
sandbox's document portal; Deck Link stores the file's real path, which is what HubDeck opens.

At the bottom, **HubDeck's data folder** is empty for the usual place
(`~/.local/share/dev.hubdeck.app`); set it only for a HubDeck that keeps its data elsewhere.

What a key shows:

| It shows | Why |
| --- | --- |
| HubDeck's picture | What it runs, as HubDeck draws it. |
| Deck Link's sign with **Not set** under it | Nothing picked yet. |
| Deck Link's sign with a short name under it | HubDeck did not give a picture (it is not running, or its folder was not found). The settings say why. HubDeck's picture comes back by itself when HubDeck does. |
| A warning sign for a moment | A press that did not go through. The log says why, once. |

### HubDeck's controls running StreamController's actions

In HubDeck, set a control to **OpenDeck or StreamController action** (click it, **Change**,
**Deck Link**). On its settings page, **App** at the top says how the link to each app stands;
click **StreamController**. With only StreamController linked, the page chooses it by itself.
Then, as for OpenDeck (see [Using it](#using-it-1)):

- **Already set in StreamController**: the keys and dials of StreamController's pages, by page,
  with their pictures. A pick runs a **copy** of that key; **Update from the original** copies it
  again after you change the key in StreamController.
- **Any StreamController action**: the actions of StreamController's plugins, by plugin. One
  click makes a new one for this control. Its settings show as fields under the lists, with
  **Save in StreamController**; what an action does not describe is set in StreamController's
  window, on the deck below.

The copies and new actions live on a deck Deck Link adds to StreamController, **HubDeck (Deck
Link)**: 4 rows of 8 keys and 4 dials, filled by Deck Link. It shows in StreamController's window
like a Stream Deck; you never have to open it. A key there that no HubDeck control uses any more
is taken off at a later pick, not within its first minute.

A HubDeck key's press is held in StreamController until you let go; a dial's or a knob's turn goes
to StreamController as a turn, a push as a push. A control that cannot reach StreamController
shows **Not linked** (instead of **No OpenDeck**), **Pick an action** or **Pick again**.

A **HubDeck action** on Deck Link's deck that would press that deck again (it runs a HubDeck
control set to **OpenDeck or StreamController action**) is not run: the key shows the warning
sign and the log says why, once. For the same reason, keys that run a **HubDeck action** are not
offered under **Already set in StreamController** (a line under the list counts them), and
**HubDeck action** is not under **Any StreamController action**.

### Limits with StreamController

- **StreamController started at login runs without its window** (its autostart uses
  `--daemon-only`) **and loads only the plugins its pages use** (only a deck's default page
  counts, where one is set in its page manager). Keys with a **HubDeck action** work then, because
  a page uses Deck Link. HubDeck's controls reach StreamController only once its window has been
  opened once, or if one of your pages has a **HubDeck action**. HubDeck's page says so. Read in
  StreamController's source, not tried.
- **Deck Link's deck shows in StreamController's window and in its list of decks.** Leave it on
  its own page: asked to show another page, it stays on Deck Link's page, and the log says so
  once. A copied **Change Page** action changes the page of the deck it names; set it to your own
  Stream Deck in its settings.
- **A copy, not the key itself**, as with OpenDeck. A copy does not follow its original until
  **Update from the original**; a two-state action keeps its own state.
- **The list Any StreamController action has no pictures.** StreamController gives no icon per
  action to a plugin. **Already set in StreamController** shows a key's picture as
  StreamController draws it now if its page is on a deck, else the key's own image, else none.
- **What an action does with a turn is up to its plugin.** DeckPlugin's **Adjust Brightness**,
  for one, does nothing on a turn (its plugin acts only on a press).
- **While the computer's screen is locked**, StreamController ignores presses on all its decks,
  Deck Link's too (its setting for the lock screen, on by default; read in StreamController's
  source, not tried).
- **The picture on a StreamController key doesn't follow HubDeck live**, as with OpenDeck: a
  counter shows the look HubDeck gives its key, not the count.
- **[streamcontroller-opendeck](https://github.com/nekename/streamcontroller-opendeck)**, a
  separate plugin that shows StreamController's decks in OpenDeck, would show Deck Link's deck in
  OpenDeck too, as one more deck. Nothing of Deck Link depends on it.

### If StreamController is too old

StreamController checks a plugin's `minimum-app-version` when it starts. Deck Link asks for
1.5.0-beta.16. StreamController compares only the numbers before `-beta`, so 1.5.0-beta.16 itself
and any later version load it.

An older one, say 1.4.x, turns the plugin off:

- StreamController's log says: `Plugin io_github_catjak_decklink is not compatible with this
  version of StreamController. Please update StreamController! ... Disabling plugin.`, and Deck
  Link's own line under it: `Deck Link: StreamController ... turned Deck Link 0.4.1 off: Deck Link
  needs StreamController 1.5.0-beta.16 or later. Update StreamController, then quit it and start it
  again.`
- A notification says that a plugin has been disabled because it is no longer compatible, with
  **Update All**. That updates plugins from the store, not StreamController, and Deck Link is not
  in the store.
- In StreamController's window, a key with a **HubDeck action** shows **Install missing plugin**
  where its action was. That asks the store too, and says **Install failed**. Don't press the bin beside it: it
  deletes the action from the key.
- HubDeck's page says **StreamController: too old for Deck Link**, with the commands.

Update StreamController, quit it and start it again:

```bash
flatpak update com.core447.StreamController
```

```bash
flatpak kill com.core447.StreamController
```

```bash
flatpak run com.core447.StreamController
```

An older 1.5.0 beta loads the plugin (it counts as 1.5.0), but was not checked: Deck Link's deck
needs StreamController's deck emulation of 1.5.0-beta.16. The plugin then logs that
StreamController is older than it was made for, and HubDeck's page adds a line.

### If something doesn't work with StreamController

1. Read StreamController's log. Deck Link's lines start with `Deck Link:`:

   ```bash
   grep "Deck Link" ~/.var/app/com.core447.StreamController/data/logs/logs.log | tail -n 30
   ```

   `Deck Link 0.4.1 loaded (StreamController 1.5.0-beta.16).` means StreamController loaded it.
   `HubDeck found in ... (port ...)` that it reaches HubDeck. `linked to HubDeck's Deck Link plugin`
   that HubDeck's controls can run StreamController's actions. `added the deck "HubDeck (Deck
   Link)"` that the deck is there. Each change is logged once, not at every press.
   StreamController writes your home folder as `~` in its log.
2. Look at the top of a **HubDeck action**'s settings in StreamController:

   | It says | What to do |
   | --- | --- |
   | HubDeck's data folder was not found | Start HubDeck once. If its data is somewhere else, set **HubDeck's data folder**. Under the Flatpak, see the command it names. |
   | HubDeck is not running | Start HubDeck, then press **Refresh**. |
   | HubDeck refused Deck Link's token | The folder in use belongs to another HubDeck: check **HubDeck's data folder**. |
   | HubDeck does not let other programs run anything yet | HubDeck's `run` switch is off. In HubDeck, open **Settings > Plugins**, and under **Advanced** switch on **"Let other programs run your controls and actions"**. Nothing has to be restarted; the note goes by itself within a few seconds. |
   | This HubDeck cannot run actions for other decks | HubDeck is a build without `run`: see [What you need](#what-you-need). |

3. Look at **App** and the top of the settings page in HubDeck:

   | It says | What to do |
   | --- | --- |
   | Linked to StreamController ... | Nothing: pick. |
   | StreamController was not found on this computer | Install StreamController and this plugin, start StreamController. |
   | Deck Link's StreamController plugin is not installed | Copy the folder as above, restart StreamController. |
   | Deck Link's StreamController plugin is version ..., too old | Copy the folder of this version over it, restart StreamController. |
   | StreamController ... turned Deck Link's plugin off | StreamController is too old: see [above](#if-streamcontroller-is-too-old). If the page says it is a newer major version, Deck Link is too old for it. |
   | StreamController is running, but it has not loaded Deck Link's plugin | Open StreamController's window once. If the plugin was copied in while StreamController ran, quit and start it. |
   | StreamController's Deck Link plugin is running but has not linked with HubDeck yet | Wait a few seconds. If it stays, the line under it says where that plugin looked for HubDeck's. |
   | StreamController is not running | Start StreamController. |

   **What Deck Link checks** at the bottom lists each step with a tick or a cross.
4. For more detail, put a file named `debug.txt` in the plugin's folder; it is noticed within a
   few seconds. Delete it to turn the lines off:

   ```bash
   touch ~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink/debug.txt
   ```
5. If the Stream Deck's keys stop answering in StreamController and its log has no line about it,
   ask what every thread of StreamController is doing, **while the keys are dead and before
   StreamController is quit**. An empty file named `threads.txt` in the plugin's folder asks;
   within a few seconds the answer is in `threads-listing.txt` next to it, and `threads.txt` is
   gone, so it can be asked again:

   ```bash
   F=~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink; touch $F/threads.txt; sleep 12; cat $F/threads-listing.txt
   ```

   **During those 12 seconds, hold the keys that do not answer down for about a second each,
   one after another.** For 8 seconds the plugin watches how far each press gets: whether the
   deck library saw the key, whether StreamController's key got it, and what a press of each
   key would run now. Then it writes the listing: it starts with `Deck Link: what each thread
   is doing` and the time, says how to read the three layers, then for each deck what was seen
   and what each key's actions are, then every thread with the lines of code it is in. While
   the watch still runs the file only says when it ends. The listing holds no token, none of a
   key's settings or texts and no serial number. The plugin only reads what Python holds in
   memory; it asks the deck nothing and changes nothing in StreamController.

The plugin reads HubDeck's token and the link file `deck-link/streamcontroller/link.json` in
HubDeck's data folder. Neither token is written to StreamController's log, to a key's settings, to
its status file or to a page.

## Development

The OpenDeck and HubDeck plugins are plain Node (22 or later, no npm packages), and their
settings pages plain HTML, CSS and JavaScript. Both are Stream Deck-format plugins: OpenDeck runs
that format, and HubDeck runs it too (HubDeck's `app/src-tauri/src/engine/sdplugins.rs`). The
StreamController plugin is Python, as StreamController's plugins are, and uses only what
StreamController brings: Python's standard library, GTK 4 and libadwaita through `gi`, Pillow,
loguru and StreamController's own modules (all in its Flatpak, `com.core447.StreamController.yml`
and `pypi-requirements.yaml` in its source).

The repository has one folder for each app, and in it the plugin under the name that app needs:

| Folder here | The plugin in it | Why that name |
| --- | --- | --- |
| `for-opendeck/` | `io.github.catjak.decklink.sdPlugin` | OpenDeck takes a plugin's id from its folder's name and stores it in every key (`src-tauri/src/plugins/mod.rs`, `shared.rs`, `store/profiles.rs` in its source). |
| `for-hubdeck/` | `io.github.catjak.decklink.for-hubdeck.sdPlugin` | HubDeck takes the id from the manifest's `UUID`, but installs a plugin as `<id>.sdPlugin` and looks for its files there (`app/src-tauri/src/engine/sdplugins.rs`, `plugins.rs`), so another name would make a second copy at the next install. |
| `for-streamcontroller/` | `io_github_catjak_decklink` | StreamController imports a plugin as `plugins.<folder>.main` and keeps its settings under the folder's name (`src/backend/PluginManager/PluginManager.py`, `PluginBase.py`); the name has to be a Python name, so no dots or dashes. |

The OpenDeck plugin, `for-opendeck/io.github.catjak.decklink.sdPlugin`:

- `plugin.mjs`: what OpenDeck starts. It joins the parts below.
- `lib/hubdeck.mjs`: HubDeck's local API (finding its folder, port and token, the requests, trying
  once more when HubDeck restarted). It knows nothing of OpenDeck, so other decks can use it.
- `lib/hubdeck-lists.mjs`: HubDeck's profiles and catalog made into the settings page's lists,
  what a pick sends, short titles. Nothing of OpenDeck either.
- `lib/hubdeck-fields.mjs`: what field each kind of HubDeck setting gets and where its choices
  come from (`fieldOf`), the names the user's profiles already use, HubDeck's lists of programs,
  games and playlists. The settings page draws from these descriptions, and the StreamController
  plugin has the same in Python; a test holds the two together.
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

The HubDeck plugin, `for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin`:

- `manifest.json`: one action, **OpenDeck or StreamController action**, for keys and dials.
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
- `lib/run-switch.mjs`: how HubDeck's `run` switch stands (`GET /api/state`, `apiRun`), for the
  note on the settings page and one line in the log per change.
- `lib/link.mjs`: the same file as in the OpenDeck plugin (a test checks), so each folder works
  on its own.
- `pi/`: the settings page, in the same style as the OpenDeck plugin's. It talks only to its
  plugin (`sendToPlugin {type: "state" | "lists" | "pick" | "inspect"}`); the one exception is the
  picked action's own settings page, which is its OpenDeck plugin's page, fetched from OpenDeck's
  web server and connected to OpenDeck as OpenDeck's window would. A control's settings hold
  where the action is on Deck Link's deck and what it is (`{control, index, action, name, plugin,
  title, from}`); never a token.

The StreamController plugin, `for-streamcontroller/io_github_catjak_decklink` (the folder's name
is also its id: StreamController imports a plugin as `plugins.<folder>.main`):

- `manifest.json`: id, version, `minimum-app-version` and `app-version` (`1.5.0-beta.16`);
  `attribution.json`; `locales/en_US.json`; `assets/` (Deck Link's own icons).
- `main.py`: the plugin (`PluginBase`): registers **HubDeck action**, starts the link and the deck,
  logs as `Deck Link: ...` in StreamController's log, and stops on StreamController's quit.
- `decklink/hubdeck.py`, `hubdeck_lists.py`, `hubdeck_keys.py`: the same as the OpenDeck plugin's
  `lib/hubdeck.mjs`, `lib/hubdeck-lists.mjs` and the presses of `lib/action.mjs`, in Python.
- `decklink/hubdeck_action.py`: **HubDeck action** (`ActionCore`), its events, its key face and
  its settings (GTK): the status box, **Runs**, the lists, the picked action's form.
- `decklink/hubdeck_fields.py`: the same as `lib/hubdeck-fields.mjs`, in Python;
  `decklink/hubdeck_form.py`: the GTK form drawn from those descriptions;
  `decklink/form_values.py`: what the form needs that is not GTK (key names for a recorded key
  combination, a file's real path under the Flatpak's document portal, numbers and defaults), so
  the tests can run it without GTK.
- `decklink/link.py`: the link to the HubDeck plugin, the same protocol as `lib/link.mjs`, with
  its own proof word (`streamcontroller`).
- `decklink/deck_side.py`: the deck's side of the link (as `lib/deck.mjs`), the status file and
  the version checks; `decklink/sc_deck.py`: the deck **HubDeck (Deck Link)** in StreamController
  (a Stream Deck + without hardware, 4 x 8 keys and 4 dials, whose page is kept in
  `<data>/settings/plugins/io_github_catjak_decklink/`); `decklink/flatpak.py`: what the
  Flatpak's sandbox allows (`/.flatpak-info`).

The HubDeck plugin keeps one link per app: `deck-link/link.json` for OpenDeck and
`deck-link/streamcontroller/link.json` for StreamController, in HubDeck's data folder. Its
`lib/streamcontroller-side.mjs` reads what can be seen of StreamController while the two are not
linked (the plugin's folder and its `status.json`, StreamController's process name), and
`lib/apps.mjs` sends each control's events to the app it is set to.

A press of a **HubDeck action** sends HubDeck `POST /api/run` with `{profile, control}` or
`{action, params}`, and `"kind": "down"` on the push and `"kind": "up"` on the release; a dial's
turn sends `"kind": "turn"` with the ticks as `value`. A picture comes from `POST /api/preview`.
HubDeck answers `run` with 403 while its switch is off (setting `apiRun`, also in
`GET /api/state`), with 202 if it is a build without `run`. For the fields, the plugins read
`GET /api/apps`, `/api/games` and `/api/spotify/playlists`, and give a chosen picture to HubDeck
with `POST /api/images`. They change nothing else in HubDeck: no profile, no setting.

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

All plugins write a small `status.json` into their own folder while they run (version, process
id, what they found of the other), which the other reads to say what is missing. The
StreamController plugin's has the time instead of trusting its process id, which means nothing
outside a Flatpak's sandbox.

Settings for tests and unusual setups, as environment variables of OpenDeck:
`DECKLINK_HUBDECK_FOLDER` names HubDeck's data folder, `DECKLINK_DEBUG=1` turns the debug lines
on, `DECKLINK_WATCH_MS` sets how often keys waiting for HubDeck ask whether it is there
(15000 by default), `DECKLINK_LINK_MS` how often the OpenDeck plugin tries the link while it
is down (3000 by default), and `DECKLINK_YOUNG_MS` how long a key made for HubDeck is kept though
no control uses it yet (60000 by default). As environment variables of HubDeck:
`DECKLINK_OPENDECK_FOLDER` names OpenDeck's config folder (both plugins take it),
`DECKLINK_DEBUG=1` as above, `DECKLINK_SETTLE_MS` how long OpenDeck may take to start its plugin
before the settings page calls that a problem (12000 by default), `DECKLINK_PROC` the folder
read in place of `/proc` to see whether OpenDeck or StreamController runs, and
`DECKLINK_STREAMCONTROLLER_FOLDER` StreamController's data folder, and `DECKLINK_RUN_SWITCH_MS`
how long the HubDeck plugin trusts what it last read of the `run` switch (2500 by default). As an
environment variable of StreamController: `DECKLINK_DEBUG=1`.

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

`npm test` also runs the StreamController plugin's tests (`test/sc/test_plugin.py`, standard
library only) and `test/e2e-sc.mjs`, which runs the HubDeck plugin against the StreamController
plugin's link and deck side, without StreamController. They need `python3` (3.10 or later); without
it they are skipped and say so. The Python tests alone:

```bash
python3 -m unittest discover -s test/sc
```

A second check runs the plugin against a real HubDeck test copy, started with
`HUBDECK_AUTOMATION=<folder>`. It changes that HubDeck's profiles, so it refuses a HubDeck that
is not a test copy. The test copy's `run` switch must be on: the check looks first and stops with
the instruction if it is off. Switch it on in the test copy's window, or put `"apiRun": true`
into `settings.json` in its data folder before it starts. Give the check the test copy's data
folder:

```bash
npm run check:hubdeck -- /path/to/test-copy-data
```

A HubDeck with one hub skips the checks of hub 2 and says so.

A third check runs HubDeck's half against a real HubDeck test copy: it installs the HubDeck plugin
there (asking for a restart of HubDeck the first time), sets up a profile of HubDeck's controls
set to **OpenDeck or StreamController action**, and runs the OpenDeck plugin against the stand-in
OpenDeck. The pictures on HubDeck's keys are read back with `GET /api/deck/keys`; a second folder, if given,
keeps them:

```bash
npm run check:hubdeck-deck -- /path/to/test-copy-data /path/to/pictures
```

## Licences and credits

Deck Link is CatJak's own work, under the licence below. No code, pictures or text were copied
into it from other projects. These were read to learn how the apps behave, and are named in
comments where Deck Link follows what they do:

| Project | Licence | Holder | Used how |
| --- | --- | --- | --- |
| [StreamController](https://github.com/StreamController/StreamController) | GPL-3.0-or-later | Core447 | Its source read for the plugin API, the deck emulation, the version check and the Flatpak manifest; run from source in the tests. |
| [OSPlugin](https://github.com/StreamController/OSPlugin) and [DeckPlugin](https://github.com/StreamController/DeckPlugin) | GPL-3.0 | Core447 | Installed in StreamController for the tests (their actions were picked from HubDeck); read for what their actions do. Not part of Deck Link. |
| [PluginTemplate](https://github.com/StreamController/PluginTemplate) | MIT | Core447 | Read for the layout of a StreamController plugin. |
| [streamcontroller-opendeck](https://github.com/nekename/streamcontroller-opendeck) | GPL-3.0 | nekename | Read to see how it and Deck Link would meet (see [Limits with StreamController](#limits-with-streamcontroller)). |
| [OpenDeck](https://github.com/nekename/OpenDeck) | GPL-3.0 | nekename | Its source read for the plugin API and its files; run from source in the tests. |
| [HubDeck](https://github.com/CatJak/hubdeck) | MIT or Apache-2.0 | The HubDeck contributors | Its source read for its API, its plugin host and its files; run as a test copy in the tests. |

The icons in the three plugin folders were made for Deck Link. The names Deck Link uses for its
plugins, actions and deck are its own. StreamController's plugin has the same in its
`attribution.json`.

## License

Copyright (C) 2026 CatJak

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, version 3.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
[GNU General Public License](LICENSE) for more details.
