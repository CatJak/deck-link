# Deck Link

Deck Link connects [HubDeck](https://github.com/Przemotar/hubdeck), made by Przemek Tarkowski, with
[OpenDeck](https://github.com/nekename/OpenDeck) and
[StreamController](https://github.com/StreamController/StreamController) on the same computer, in
both directions. It is made of three plugins, one for each app:

- **OpenDeck**: put **HubDeck action** on a Stream Deck key or dial and choose what it runs. A
  press triggers that HubDeck control or action, and the key shows HubDeck's own picture for it.
- **StreamController**: the same, for StreamController's keys and dials.
- **HubDeck**: set a control to **OpenDeck or StreamController action**, choose the app, and pick
  either a key you already set up there or any action from that app's plugins. A press runs it in
  that app, and the HubDeck control shows that app's picture for it.

Current version: 0.4.1.

Each app gets its own plugin. To install one, copy its folder and restart the app; nothing needs to
be built.

| App | Copy this folder | Into (on Linux) | Adds |
| --- | --- | --- | --- |
| OpenDeck | `for-opendeck/io.github.catjak.decklink.sdPlugin` | `~/.config/opendeck/plugins/` | **HubDeck action** |
| HubDeck | `for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin` | `~/.local/share/dev.hubdeck.app/plugins/` | **OpenDeck or StreamController action** |
| StreamController | `for-streamcontroller/io_github_catjak_decklink` | `~/.var/app/com.core447.StreamController/data/plugins/` | **HubDeck action** |

[Requirements](#requirements) says what each app needs, and [Installation](#installation) has the
commands and the folders of other setups.

![OpenDeck with a Stream Deck XL: a key set to HubDeck action runs HubDeck's "Ring my phone"](docs/images/opendeck-hubdeck-action.webp)

In OpenDeck, a Stream Deck XL key runs HubDeck's **Ring my phone** (from HubDeck's KDE Connect
plugin), picked under **Any HubDeck action**.

![HubDeck with a key set to OpenDeck or StreamController action, running a Stream Deck XL key from OpenDeck](docs/images/hubdeck-opendeck-action.webp)

In HubDeck, a key set to **OpenDeck or StreamController action** runs the Stream Deck XL's
**Settings** key from OpenDeck and shows its picture.

## Features

- A Stream Deck key can run a control from one of your HubDeck profiles (a key, a page key, a
  hold or double-press gesture, or a key on a second hub with `personal/multi-hub-linux`) or any
  action from HubDeck's catalog, with its settings.
- Presses are sent as a push and a release, like HubDeck's own keys, so hold actions such as
  push-to-talk work.
- On a Stream Deck +, dials work too: turns are sent as turns, and pushing the dial presses it.
- Keys show HubDeck's picture of what they run. While HubDeck isn't running, a press shows the
  app's alert and the key falls back to Deck Link's icon with a short title; the pictures come back
  by themselves when HubDeck starts.
- In the other direction, a HubDeck control can run a key or dial from your OpenDeck or
  StreamController profiles (chosen from a list with its name, what it does and its picture), or a
  new action from any installed plugin, set up from HubDeck's own settings panel.
- Every kind of setting a HubDeck action has gets a proper field, in both OpenDeck and
  StreamController (see [Settings of a HubDeck action](#settings-of-a-hubdeck-action)).
- All three plugins tell you when HubDeck's `run` switch is off, and name the switch.

## Contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Running HubDeck from a Stream Deck](#running-hubdeck-from-a-stream-deck)
- [Running OpenDeck or StreamController from HubDeck](#running-opendeck-or-streamcontroller-from-hubdeck)
- [StreamController](#streamcontroller)
- [One Stream Deck, one app](#one-stream-deck-one-app)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Credits](#credits)
- [License](#license)

## Requirements

- **OpenDeck 2.14.3** for the OpenDeck plugin. It was tested with a source build made shortly
  after the 2.14.3 release (commit 42d777d); other versions haven't been tried.
- **StreamController 1.5.0-beta.16 or later** for the StreamController plugin. See
  [StreamController](#streamcontroller).
- **Node 22 or later**, installed on the system where OpenDeck and HubDeck can find it as `node`
  (`sudo dnf install nodejs` on Fedora). OpenDeck itself only needs Node 20, but Deck Link needs
  22. With Node 20 or 21 the plugin stops and says so in its log; with no Node or an older one,
  OpenDeck doesn't start the plugin at all and says why in its own log
  (`~/.local/share/opendeck/logs/`). No npm packages are needed at run time. The StreamController
  plugin is Python and doesn't need Node.
- **HubDeck 0.2.9 or later**, the first version with `run`, which lets other programs run
  HubDeck's controls and actions. An older HubDeck accepts the request and does nothing, which
  Deck Link detects and its settings page says so. A second hub needs the
  `personal/multi-hub-linux` branch (HubDeck 0.2.5) of the fork
  [github.com/CatJak/hubdeck](https://github.com/CatJak/hubdeck), which has `run` too.
  The other direction (HubDeck controls running OpenDeck or StreamController actions) doesn't need
  `run`, only a HubDeck that runs Stream Deck plugins.
- **HubDeck's `run` switch turned on.** HubDeck only lets other programs run its controls once you
  allow it, and the switch starts off. In HubDeck, open **Settings > Plugins** and, under
  **Advanced**, turn on **"Let other programs run your controls and actions"**. It takes effect
  immediately. While it's off, a **HubDeck action** key only shows an alert, and the settings pages
  of all three plugins say why. The `personal/multi-hub-linux` build has no switch; `run` is always
  on there.
- **HubDeck running on the same computer, as the same user.** Deck Link talks to it only on
  `127.0.0.1`, using the API token HubDeck keeps in its data folder.

## Installation

Copy each plugin's folder into its app's plugins folder, as in the [table above](#deck-link).

Keep the folder names as they are. OpenDeck uses the folder name as the plugin's id and stores
it in every key, so with a renamed folder the keys you've already set up lose their plugin
(OpenDeck removes them from the profile when it loads it). StreamController keeps the plugin's
settings under its folder name. And in every app, the next update would install a second copy
next to a renamed folder. In the apps themselves, all three plugins are called **Deck Link**.

You only need the plugins for the apps you use: the OpenDeck or StreamController plugin on its own
lets Stream Deck keys run HubDeck; the HubDeck plugin is needed only for the other direction. If a
plugin ends up in the wrong app, it says so in that app's log and on its keys (**For OpenDeck** or
**For HubDeck**).

**Upgrading from 0.4.0 or earlier:** the plugins moved into the `for-...` folders of this
repository, so the copy commands changed. The installed folder names are the same as before, so
nothing needs to be deleted and no keys need to be set up again: pull, copy from the new location,
and restart the app.

Get the code:

```bash
git clone https://github.com/CatJak/deck-link ~/deck-link
```

### OpenDeck (rpm, deb or AppImage)

```bash
cp -r ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/
```

Quit OpenDeck and start it again. **HubDeck action** shows up in the action list on the right, in
the **Deck Link** group.

To update, pull and copy again, then restart OpenDeck:

```bash
git -C ~/deck-link pull
```

```bash
cp -r ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/
```

You can also install it from a zip with OpenDeck's **Plugins** > **Install from file**, then
restart OpenDeck so existing keys get their pictures. To make the zip:

```bash
cd ~/deck-link/for-opendeck
```

```bash
zip -r ~/deck-link.streamDeckPlugin io.github.catjak.decklink.sdPlugin
```

### OpenDeck from Flathub

The plugins folder is inside the Flatpak's data:

```bash
cp -r ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.var/app/me.amankhanna.opendeck/config/opendeck/plugins/
```

OpenDeck's Flatpak runs Node plugins outside its sandbox (`flatpak-spawn --host node`), so Node has
to be installed on the system itself, not as a Flatpak. The plugin then finds HubDeck the same way
as without Flatpak. This setup hasn't been tested yet.

### OpenDeck with a symlink (for development)

A symbolic link instead of a copy works if:

- the link has the folder's own name, `io.github.catjak.decklink.sdPlugin`, and
- **Enable developer mode** is on in OpenDeck's **Settings**. Without it, OpenDeck doesn't serve the
  icons and settings page of a plugin whose files are outside its config folder
  (`~/.config/opendeck`): keys show a broken image and the settings page stays empty, although
  presses still work.

```bash
ln -s ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin
```

OpenDeck's Flatpak can't see the link's target unless an override gives it access to that folder;
use a copy there.

### HubDeck

HubDeck's plugins folder is inside its data folder:

| System | HubDeck's plugins folder |
| --- | --- |
| Linux | `~/.local/share/dev.hubdeck.app/plugins/` (or `$XDG_DATA_HOME/dev.hubdeck.app/plugins/`) |
| macOS | `~/Library/Application Support/dev.hubdeck.app/plugins/` |
| Windows | `%APPDATA%\dev.hubdeck.app\plugins\` |

On Linux:

```bash
mkdir -p ~/.local/share/dev.hubdeck.app/plugins
```

```bash
cp -r ~/deck-link/for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin ~/.local/share/dev.hubdeck.app/plugins/
```

Then quit HubDeck and start it again. HubDeck starts the plugin with `node`, so Node 22 or later
must be somewhere HubDeck finds it. The action, **OpenDeck or StreamController action**, is in the
**Deck Link** group (click a control, press **Change** if it already has an action, then
**Deck Link**). It was called **OpenDeck action**
up to 0.3.0; the id is the same, so controls set up with it keep working.

The OpenDeck and StreamController plugins must be 0.4.0 or later for the HubDeck plugin to link
with them. It's simplest to keep all three at the same version. To update, pull, copy the folders
again over the installed ones, and restart the apps.

If you had Deck Link 0.2 installed, remove its old HubDeck plugin, which was a different kind of
plugin in a folder of its own:

```bash
rm -r ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.hubdeckPlugin
```

While that folder is still there, both plugins mention it in their logs and HubDeck's settings
page shows it in a red box. Controls set to its **OpenDeck key** or **OpenDeck dial** actions no
longer do anything; set them to **OpenDeck or StreamController action** and pick again.

### StreamController

See [Installing the StreamController plugin](#installing-the-streamcontroller-plugin).

## Running HubDeck from a Stream Deck

This works the same way in OpenDeck and StreamController; the StreamController specifics are under
[StreamController](#streamcontroller).

1. Drag **HubDeck action** onto a key.
2. Click the key. Its settings appear below the deck.
3. Choose what it runs:
   - **Already set in HubDeck** lists the controls of your HubDeck profiles, by profile, hub and
     page. The key then does whatever that control does in HubDeck, and keeps following it when
     you change the control there.
   - **Any HubDeck action** lists HubDeck's actions, grouped the way HubDeck groups them (a
     plugin's actions under the plugin's name). The action's settings appear below the list;
     **Its settings ↓** in the **Runs** row jumps there.
4. **Find** filters the list. **Refresh** reloads HubDeck's lists and redraws the key.

A key picked from **Already set in HubDeck** has nothing to configure here: to change what it does,
change the control in HubDeck. Deck Link only reads your HubDeck profiles; it never changes them.

The key's picture comes from HubDeck. To change it, change the control in HubDeck, or right-click
the key in OpenDeck and choose **Edit** to set your own picture and title, which take priority
over Deck Link's.

### Settings of a HubDeck action

An action picked under **Any HubDeck action** has the same settings as in HubDeck's own window,
and each kind of setting gets a field that suits it, in both OpenDeck and StreamController.
HubDeck's help text for each setting is shown under its field. Changes are saved immediately;
there's no save button.

| Kind of setting | Field | Where the choices come from |
| --- | --- | --- |
| Choice from a fixed list | Drop-down | HubDeck's action catalog |
| Number | Number field with HubDeck's minimum, maximum and step | HubDeck's catalog |
| Single-line text | Text field; a colour (`#rrggbb`) also gets a colour picker | Typed |
| Multi-line text | Text box | Typed |
| Profile | Drop-down | HubDeck's profiles |
| Page | Drop-down (**The main page** and the pages by name) | The pages of HubDeck's profiles |
| File, folder, program or URL | Text field, **Pick…** for installed programs, and **Browse…** for a file in StreamController | HubDeck's list of installed programs; StreamController's file chooser. OpenDeck's settings page can't get a file's path from a file chooser, so there the path is typed. |
| Game | Text field with **Pick…** | The games HubDeck found on this computer; a launcher link can be typed |
| Program by process name | Text field with **Pick…** | Programs HubDeck has seen running, and installed ones |
| Key combination | Text field, **Record** and **Special key…** | Typed or recorded; the special keys are HubDeck's (F13 to F24, media keys and so on) |
| Picture | The picture's name, **Choose…** and **Remove** | A chosen file (PNG, JPEG, GIF, WebP or SVG) is uploaded to HubDeck, which stores it and returns its name. HubDeck takes SVGs up to 2 MB and other pictures up to about 11 MB (its request limit is 16 MB, and the picture is sent base64-encoded); OpenDeck's page stops at 8 MB. |
| Pet position | Three numbers: size, horizontal and vertical offset | Typed; shown once the pet has a picture |
| Multi-action steps | A list of steps: add, pick the step's action and its settings, a delay and a condition, reorder, remove | HubDeck's actions that take a press |
| Dial modes | The same kind of list, with a name per mode | HubDeck's actions that take a turn |
| Spotify playlist | Text field with **Pick…** | Your playlists while Spotify is connected in HubDeck; otherwise typed |
| Audio device | Text field with **Pick…** | **Typed**: HubDeck doesn't offer other programs a list of devices. **Pick…** suggests the names your HubDeck profiles already use. |
| MIDI output | The same | **Typed**, for the same reason |
| Scene, source, light or other name from a connected service (OBS, Streamlabs, Home Assistant, Twitch) | The same | **Typed**, exactly as the service names it, for the same reason |
| Place (for the weather) | The same, written as `Name\|latitude\|longitude`, for example `Berlin\|52.52\|13.41` | **Typed**: the city search is only in HubDeck's window |
| Token or password | Password field. Once set it shows **Set (not shown)**; the value is never displayed again and never logged | **Typed.** HubDeck keeps tokens in the system's password store, and only its own window can save a new one; the field holds the name HubDeck gave it. |
| Anything Deck Link doesn't know yet | The value as JSON, in a multi-line box | Typed |

Where a value has to be typed because HubDeck has no list for other programs, the line under the
field says so. For those, and for any new token, the easier way is to set the action up on a
control in HubDeck's own window, which has all the lists, and then pick that control under
**Already set in HubDeck**.

### Limitations

- **Pictures don't update live.** They're drawn when the key appears, when its settings change and
  on **Refresh**. A counter, timer or light that changes in HubDeck doesn't change on the key.
- **A few pictures are still 72 x 72.** Keys show HubDeck's drawing, which is sharp at any size. If
  that drawing is over 1 MB, because the key shows a large photo, or if it holds an animated PNG or
  WebP, the key gets HubDeck's 72 x 72 picture instead, which looks a little soft on a Stream Deck
  XL or +. A GIF shows its first frame.
- **Timers, clocks and pomodoros** only work on HubDeck's own controls, so they aren't offered
  under **Any HubDeck action**. A control set to one is listed with a warning: it only runs while
  its profile is on HubDeck's deck; otherwise the key shows an alert and the log says why.
- **A hold or double-press gesture runs as a normal press.** The key runs the action HubDeck has
  bound to that gesture; the Stream Deck key itself doesn't do holds or double presses.
- **Page keys change HubDeck's own pages.** Pages belong to a profile, so every hub showing that
  profile follows.
- **Actions from Any HubDeck action run on hub 1.** For hub 2, pick one of its controls under
  **Already set in HubDeck**.
- **On a dial**, OpenDeck shows the action's name above a small (48 x 48) copy of HubDeck's
  picture. Turns are sent; a fader's slide isn't.
- **One HubDeck per computer.** Its data folder is found automatically
  (`~/.local/share/dev.hubdeck.app` on Linux); a different one can be set at the bottom of the
  settings.

## Running OpenDeck or StreamController from HubDeck

This direction needs the HubDeck plugin as well as the plugin for the app you want to run actions
in. The two plugins find each other on their own, whichever app starts first, and reconnect after
either one restarts. This section covers OpenDeck; the StreamController differences are under
[HubDeck controls running StreamController actions](#hubdeck-controls-running-streamcontroller-actions).

1. In HubDeck, click a control (press **Change** if it already has an action) and choose
   **OpenDeck or StreamController action** in the **Deck Link** group. Its settings appear in HubDeck's panel on the right.
2. **App** at the top chooses between OpenDeck and StreamController and shows the link status of
   each. If only one is linked, it's chosen automatically.
3. The message at the top says **Linked to OpenDeck** when both plugins are connected. Otherwise
   it says what's missing and what to do (see
   [Troubleshooting](#hubdeck-controls-running-opendeck-or-streamcontroller-actions)).
4. Pick what the control runs:
   - **Already set in OpenDeck** lists the keys and dials of your OpenDeck profiles, by deck and
     profile, each with its position, title, action and plugin name, a summary of its settings and
     OpenDeck's picture. The profile OpenDeck is currently showing is marked.
   - **Any OpenDeck action** lists the actions of every plugin installed in OpenDeck, with their
     icons. One click creates a new instance for this control.
5. **Runs** now shows what you picked with OpenDeck's live picture, and the HubDeck control shows
   that picture too. Pressing the control runs the action in OpenDeck; holding it holds the key
   down in OpenDeck until you let go.
6. Below the lists, the picked action's own settings page appears, as its OpenDeck plugin draws it
   (for example, **Run Command**'s commands). What you enter there is saved in OpenDeck.

**Find** filters by name, position, plugin or deck. **Refresh** reloads OpenDeck's lists and checks
again for anything missing.

Dials can be picked for HubDeck's dial, a knob or a key, and keys for a dial: a turn reaches
OpenDeck as a turn and a push as a push.

### How it works: a copy on Deck Link's own deck

OpenDeck doesn't let a plugin press a key that belongs to another deck, so Deck Link adds a deck of
its own, **HubDeck (Deck Link)**, and puts each picked action on a free key or dial of it. You
never need to open that deck. It starts with 3 rows of 8 keys and 4 dials and grows as needed; a
slot whose HubDeck control is gone or set to something else gets reused.

So a pick from **Already set in OpenDeck** runs a **copy** of that key, with the settings it had
when you picked it. The key on your Stream Deck stays as it is, and changing one later doesn't
change the other: **Update from the original** under **Runs** copies the key again. A toggle keeps
its own state in the copy. Two HubDeck controls that pick the same OpenDeck key share one copy,
and its state.

The deck appears in OpenDeck's deck list at the top left. Actions you drag onto it there can also
be picked in HubDeck, under **Deck Link's deck in OpenDeck** at the bottom of the settings.

A **HubDeck action** on Deck Link's own deck isn't run if it would press that deck again (that is,
if it runs a HubDeck control set to **OpenDeck or StreamController action**), because it would
loop. The key shows an alert and the log says why, once. For the same reason, Stream Deck keys
that run a **HubDeck action** aren't offered in HubDeck's list.

### What the HubDeck control shows

When it can't show OpenDeck's picture, the control shows Deck Link's icon with a title:

| Title | Meaning |
| --- | --- |
| **Pick an action** | Nothing has been picked in the control's settings yet. |
| **No OpenDeck** | The two plugins aren't linked. Presses go nowhere; HubDeck's log says so once. |
| **Pick again** | The action is no longer where it was in OpenDeck (it was deleted in OpenDeck's window), or a different one is there. |
| **For OpenDeck** | This is the OpenDeck plugin, installed in HubDeck by mistake. |

A press that can't go through also shows a warning sign on the control for a moment (HubDeck has
no alert of its own for plugins), and the settings page shows under **Runs** when the last press
happened and what came of it.

### Limitations

- **A copy, not the original key** (see above).
- **Deck Link writes one kind of OpenDeck file**: the profile of its own deck, **HubDeck (Deck
  Link)**, in OpenDeck's config folder, never a Stream Deck's. It only does so with OpenDeck 2.14
  and later 2.x, the versions whose file format it was checked against. With other versions the
  settings page says so and nothing is written; you can still drag actions onto the deck yourself
  and pick them under **Deck Link's deck in OpenDeck**.
- **While OpenDeck's window shows the deck HubDeck (Deck Link)**, OpenDeck holds the settings pages
  of its actions itself, and HubDeck's page can't show them. The page says so; switch OpenDeck's
  window to another deck and press **Refresh**.
- **Multi Action and Toggle Action** have to be set up on a key in OpenDeck (that's where their
  inner actions are set) and then picked under **Already set in OpenDeck**. They aren't offered
  under **Any OpenDeck action**.
- **An action's settings page is its plugin's own page**, made for OpenDeck's wider panel. It's
  fitted into HubDeck's panel and scaled down if it needs more room.
- **Pictures are OpenDeck's**, 144 x 144 for a key and 200 x 100 for a dial, scaled to HubDeck's
  screens. A key's picture on HubDeck's round dial, or a dial's picture on a key, is shown whole
  on black.
- **Knobs, and a key's hold or double-press gesture,** don't show OpenDeck's picture: HubDeck draws
  no picture there.
- **A fader's slide** isn't sent.
- **Quick turns can arrive combined.** HubDeck adds up queued turns of a control, so +3 and -1 in
  quick succession can reach OpenDeck as a single +2.
- **If Deck Link stops inside OpenDeck, OpenDeck doesn't restart it.** HubDeck's controls then show
  **No OpenDeck** until OpenDeck is restarted, or Deck Link is reloaded under **Plugins** (with
  developer mode on).

### The link between the plugins

The HubDeck plugin writes `deck-link/link.json` to HubDeck's data folder, next to the plugins
folder. It holds the port the plugin listens on (on `127.0.0.1` only) and a random token, and only
your user can read it. It isn't kept in the plugin's own folder because HubDeck serves the files
in a plugin's folder to any program on the computer. The other plugins read it to connect. The
token is never sent over the connection or logged; each side proves it read the same file, and a
new token is made every time the plugin starts.

## StreamController

The StreamController plugin, in `for-streamcontroller`, does in StreamController what the OpenDeck
plugin does in OpenDeck. Together with the HubDeck plugin it also lets HubDeck controls run
StreamController actions:

- **A StreamController key or dial runs HubDeck.** Put **HubDeck action** on it and pick a HubDeck
  control or any HubDeck action. The key shows HubDeck's picture; a press sends a push and a
  release, and a dial sends its turns.
- **A HubDeck control runs StreamController.** Set it to **OpenDeck or StreamController action**
  in HubDeck, choose **StreamController** under **App**, and pick a key already set up in
  StreamController or any action from its plugins.

OpenDeck and StreamController can both be linked to HubDeck at the same time, but each Stream Deck
can only be used by one of them at a time: see [One Stream Deck, one app](#one-stream-deck-one-app).

The plugin is written in Python and only uses what StreamController ships with, so it needs
neither Node nor extra packages.

### StreamController requirements

- **StreamController 1.5.0-beta.16 or later**, either the Flatpak (`com.core447.StreamController`
  from Flathub) or run from source. To check the Flatpak's version:

  ```bash
  flatpak info com.core447.StreamController
  ```

  `Version:` must be 1.5.0-beta.16 or later. An older StreamController can't load the plugin: see
  [If StreamController is too old](#if-streamcontroller-is-too-old).
- **HubDeck with `run`, and the `run` switch on**, as under [Requirements](#requirements).
- For HubDeck controls running StreamController actions: **the HubDeck plugin 0.4.0 or later**
  (see [HubDeck](#hubdeck)).

### Installing the StreamController plugin

Deck Link isn't in StreamController's plugin store, so copy the folder into StreamController's
plugins folder. For the Flatpak that's `~/.var/app/com.core447.StreamController/data/plugins/`,
and StreamController run from source uses the same folder unless told otherwise:

```bash
mkdir -p ~/.var/app/com.core447.StreamController/data/plugins
```

```bash
cp -r ~/deck-link/for-streamcontroller/io_github_catjak_decklink ~/.var/app/com.core447.StreamController/data/plugins/
```

Then restart StreamController. It loads plugins at startup (or, if it was started at login
without its window, when the window is first opened), and closing its window may leave it running
in the background, so quit it with **Quit** in its main menu (top right) and start it again:

```bash
flatpak run com.core447.StreamController
```

When run from source, stop it and start `main.py` again as usual. If StreamController's data
folder was moved (**Data path** in its settings, or `--data` on the command line), use that
folder's `plugins/` instead.

To update, pull, copy the folder again with the same command and restart StreamController. Your
keys keep their settings.

Keep the folder name `io_github_catjak_decklink`: StreamController loads a plugin by its folder
name and stores the plugin's settings under it. In StreamController's window the plugin is called
**Deck Link**.

The Flatpak needs no extra permissions: StreamController's Flatpak can already read your home
folder and use the network, which covers HubDeck's folder `~/.local/share/dev.hubdeck.app` and
`127.0.0.1`. If those permissions were removed (with `flatpak override` or a tool such as
Flatseal), the plugin says so in its settings and in StreamController's log, along with the
command that restores them:

```bash
flatpak override --user --share=network com.core447.StreamController
```

```bash
flatpak override --user --filesystem=~/.local/share/dev.hubdeck.app:ro com.core447.StreamController
```

To see your current overrides:

```bash
flatpak override --user --show com.core447.StreamController
```

### Using it in StreamController

1. In StreamController's window, click a key or dial, **Add Action**, then **HubDeck action**
   under **Deck Link**.
2. Its settings appear below it:
   - A box describing the problem, only when there is one (HubDeck not running, its `run` switch
     off and so on; see
     [Troubleshooting StreamController](#troubleshooting-streamcontroller)).
   - **Runs**: what the key runs, with HubDeck's picture, or **Nothing yet**.
   - The lists, open while nothing is picked: **Find**, **Refresh**, and the tabs **Already set in
     HubDeck** and **Any HubDeck action**, as in OpenDeck. The lists grow with their contents, up
     to part of the window, and scroll beyond that.
3. Pick something. The lists fold away, and for a pick from **Any HubDeck action** the action's
   settings appear right under **Runs**: one field per setting with HubDeck's help text under it,
   the same fields as in OpenDeck (see
   [Settings of a HubDeck action](#settings-of-a-hubdeck-action)). **Change…** in the **Runs** row
   opens the lists again at the current pick; **Hide the lists** folds them away.
4. Press the key, or turn and push the dial.

In StreamController, file fields have **Browse…**, which opens the system's file chooser, and
picture fields have **Choose…**. Under the Flatpak a chosen file comes through the sandbox's
document portal; Deck Link stores the file's real path, which is what HubDeck needs.

**HubDeck's data folder** at the bottom stays empty for the usual location
(`~/.local/share/dev.hubdeck.app`); set it only if your HubDeck keeps its data elsewhere.

What a key shows:

| Key shows | Meaning |
| --- | --- |
| HubDeck's picture | What it runs, as HubDeck draws it. |
| Deck Link's icon with **Not set** | Nothing picked yet. |
| Deck Link's icon with a short name | HubDeck didn't provide a picture (it isn't running, or its folder wasn't found). The settings say why. The picture comes back by itself with HubDeck. |
| A warning sign, briefly | A press that didn't go through. The log says why, once. |

### HubDeck controls running StreamController actions

In HubDeck, set a control to **OpenDeck or StreamController action** (click it, press **Change**
if it already has an action, then **Deck Link**) and click **StreamController** under **App**. If only StreamController is linked,
it's chosen automatically. Then, as with OpenDeck:

- **Already set in StreamController** lists the keys and dials of your StreamController pages, by
  page, with their pictures. A pick runs a **copy** of that key; **Update from the original**
  copies it again after you change the key in StreamController.
- **Any StreamController action** lists the actions of StreamController's plugins, by plugin. One
  click creates a new one for this control. Its settings appear as fields below the lists, with
  **Save in StreamController**. Settings an action doesn't describe have to be set in
  StreamController's window, on Deck Link's deck.

The copies and new actions live on a deck Deck Link adds to StreamController, **HubDeck (Deck
Link)**, with 4 rows of 8 keys and 4 dials. It shows up in StreamController's window like a Stream
Deck, but you never need to open it. A key there that no HubDeck control uses any more is removed
at a later pick, though never within its first minute.

A press of the HubDeck key is held in StreamController until you let go; a dial's or knob's turn
reaches StreamController as a turn and a push as a push. A control that can't reach
StreamController shows **Not linked** (instead of **No OpenDeck**), **Pick an action** or **Pick
again**.

As with OpenDeck, a **HubDeck action** on Deck Link's deck that would press that deck again isn't
run: the key shows a warning sign and the log says why, once. Keys that run a **HubDeck action**
aren't offered under **Already set in StreamController** (a line under the list counts them), and
**HubDeck action** isn't offered under **Any StreamController action**.

### StreamController limitations

- **StreamController started at login runs without its window** (its autostart uses
  `--daemon-only`) **and only loads the plugins its pages use** (if a default page is set for any
  deck in its page manager, only the default pages count). Keys with a **HubDeck action** work then, because
  their page uses Deck Link. HubDeck controls, however, only reach StreamController once its window
  has been opened, or if one of your pages has a **HubDeck action**. HubDeck's settings page says
  so. This is from reading StreamController's source; it hasn't been tried.
- **Deck Link's deck appears in StreamController's window and deck list.** Leave it on its own
  page: if asked to show another page it stays put, and the log says so once. A copied **Change
  Page** action changes the page of the deck it names, so set its deck to your own Stream Deck.
- **A copy, not the original key**, as with OpenDeck. A copy doesn't follow its original until
  **Update from the original**, and a two-state action keeps its own state.
- **Any StreamController action has no pictures**: StreamController has no picture per action
  that it could pass on (an action's icon is a GTK widget, a generic one for most actions). **Already set in StreamController** shows a key's picture as
  StreamController currently draws it if its page is on a deck, otherwise the key's own image, if
  any.
- **What an action does with a turn is up to its plugin.** DeckPlugin's **Adjust Brightness**, for
  example, ignores turns and only reacts to a press.
- **While the screen is locked**, StreamController ignores presses on all decks, including Deck
  Link's (its lock-screen setting, on by default).
- **Pictures don't update live**, as with OpenDeck: a counter shows HubDeck's key face, not the
  count.
- **Sharp pictures need librsvg.** Deck Link draws HubDeck's keys with it, and it's part of the
  runtime StreamController's Flatpak uses. A StreamController run from source needs it on the
  computer, with its GObject bindings (`Rsvg-2.0.typelib`). Without it keys show HubDeck's 72 x 72
  picture, a little soft on a Stream Deck XL or +, and StreamController's log says so once.
- **[streamcontroller-opendeck](https://github.com/nekename/streamcontroller-opendeck)**, a separate
  plugin that shows StreamController's decks in OpenDeck, would show Deck Link's deck there too, as
  one more deck. Deck Link doesn't depend on it.

### If StreamController is too old

Deck Link needs StreamController 1.5.0-beta.16 or later. With an older version:

- **1.4.x up to 1.5.0-beta.8** can't load the plugin at all, because they lack modules it uses.
  StreamController's log has `Error importing plugin io_github_catjak_decklink: No module named
  ...` and no line from Deck Link. Keys with a **HubDeck action** offer to install the missing
  plugin; that asks StreamController's store, which doesn't have Deck Link, and fails. Don't press
  the bin icon next to it: that deletes the action from the key. HubDeck's settings page says that
  StreamController is running but hasn't loaded Deck Link's plugin.
- **1.5.0-beta.9 to 1.5.0-beta.15** load the plugin, because StreamController compares only the
  numbers before `-beta` with the plugin's `minimum-app-version`, but they haven't been tested:
  Deck Link's deck relies on the deck emulation added in 1.5.0-beta.16. The plugin logs that
  StreamController is older than the version it was made for, and HubDeck's settings page adds a
  line about it.

Update StreamController, then quit it from its menu and start it again:

```bash
flatpak update com.core447.StreamController
```

```bash
flatpak run com.core447.StreamController
```

## One Stream Deck, one app

OpenDeck and StreamController can't share a Stream Deck. This comes from how the two apps open
the device, not from Deck Link.

- OpenDeck opens a Stream Deck through the kernel's HID driver (`usbhid`, via hidraw).
  StreamController opens it through libusb, which detaches it from that driver.
- So **while StreamController is running, OpenDeck doesn't list the deck**. OpenDeck's window then
  shows only **HubDeck (Deck Link)**, which is Deck Link's own deck and not a Stream Deck, and its
  log doesn't mention a Stream Deck at all.
- **Quit StreamController from its own menu** before using the deck in OpenDeck. Closing its window
  may not be enough (it keeps running in the background if you chose to keep it running), and
  killing it (`flatpak kill`, `kill`) can leave the deck with no driver at all, so OpenDeck still
  won't see it.
- If both apps start at login, they'll compete for the deck.

**If OpenDeck no longer sees the deck**, look it up:

```bash
lsusb -t
```

The Stream Deck is a `Human Interface Device` line:

- `Driver=usbhid`: the kernel has it and OpenDeck can open it; restart OpenDeck.
- `Driver=usbfs`: a program holds it through libusb (StreamController, if it's running).
- `Driver=[none]`: nothing has it; hand it back to the kernel as below.

The device's path is its bus and ports in that tree: `Bus 001`, then `Port 005`, `Port 002`,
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

The last command should print a path ending in `usbhid`; then restart OpenDeck. Unplugging the
deck for ten seconds has the same effect.

## Troubleshooting

### HubDeck actions in OpenDeck

**OpenDeck shows only "HubDeck (Deck Link)" and not your Stream Deck:** that isn't Deck Link.
StreamController is running and holding the deck, or was killed and left it without a driver. See
[One Stream Deck, one app](#one-stream-deck-one-app).

1. Read the plugin's log. OpenDeck keeps it with its own logs and starts a new one each time it
   starts:

   ```bash
   tail -n 50 ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
   ```

   With OpenDeck from Flathub:

   ```bash
   tail -n 50 ~/.var/app/me.amankhanna.opendeck/data/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
   ```

   The first line says which Node version runs the plugin. A press HubDeck refuses is logged with
   HubDeck's reason. HubDeck stopping and coming back is logged once each, not on every press.

2. Look at the top of the key's settings:

   | Message | What to do |
   | --- | --- |
   | HubDeck is not running | Start HubDeck, then press **Refresh**. |
   | HubDeck's data folder was not found | Start HubDeck once. If it keeps its data elsewhere, set the folder under **HubDeck's data folder**. |
   | HubDeck refused Deck Link's token | The folder in use belongs to a different HubDeck; check **HubDeck's data folder**. |
   | HubDeck does not let other programs run anything yet | HubDeck's `run` switch is off. In HubDeck, open **Settings > Plugins** and, under **Advanced**, turn on **"Let other programs run your controls and actions"**. No restart needed; the message clears by itself within a few seconds. |
   | This HubDeck cannot run actions for other decks | This HubDeck build has no `run`: see [Requirements](#requirements). |

   The settings page notices the switch going off at the next key press, when it's opened, and on
   **Refresh**. The log gets one line when it's off, however often the key is pressed, and one when
   presses go through again.

3. Check that your HubDeck has `run`. This asks it to run nothing:

   ```bash
   curl -s -X POST -H "Authorization: Bearer $(cat ~/.local/share/dev.hubdeck.app/api-token)" -d '{}' "http://127.0.0.1:$(cat ~/.local/share/dev.hubdeck.app/api-http-port)/api/run"
   ```

   `{"error":"give a control (a binding stored in a profile) or an action"}` means it has `run`
   and the switch is on. An answer that names the switch (status 403; add `-i` to see it) means it
   has `run` but the switch is off. `{"ok":true}` means this HubDeck has no `run` at all.

4. For more detail, turn on debug logging by creating a file named `debug.txt` in the plugin's
   folder. The plugin picks it up within a few seconds, no restart needed:

   ```bash
   touch ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin/debug.txt
   ```

   The log then also shows each key as it appears, each run request (without the token) and what
   the settings page shows. Delete the file to turn it off.

5. Keys with a broken image and an empty settings page, but presses still work: the plugin is a
   symlink and OpenDeck's developer mode is off. See
   [OpenDeck with a symlink](#opendeck-with-a-symlink-for-development).

The plugin reads HubDeck's token from HubDeck's data folder and never writes it to the log, the
key's settings or the settings page.

### HubDeck controls running OpenDeck or StreamController actions

1. Look at the top of the control's settings page in HubDeck, and open **What Deck Link checks**
   at the bottom. It lists each step from HubDeck to the action with a tick or a cross: HubDeck
   started the plugin, the other app's plugin is installed, the app is running and started it, the
   two are linked, what this control runs, and its last press.
2. Read HubDeck's log. The plugin's lines start with `plugin io.github.catjak.decklink.for-hubdeck:`:

   ```bash
   grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 30
   ```

   `Stream Deck plugin io.github.catjak.decklink.for-hubdeck 0.4.1 started` means HubDeck started
   it, `Deck Link 0.4.1 started (Node v22...)` that it connected to HubDeck, and `OpenDeck's Deck
   Link plugin linked.` that both plugins are talking. Each control logs once what it was set to,
   and once that its first press went through. A press that can't go through is logged with the
   reason, once.
3. Read Deck Link's log in OpenDeck (see [above](#hubdeck-actions-in-opendeck)):

   ```bash
   grep -i "deck\|link" ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
   ```

   `linked to HubDeck's Deck Link plugin` means both plugins are talking. `installed but not
   running` means HubDeck, or its plugin, isn't running. A line like `put Run Command on key 1 of
   the deck ...` is written for each pick made in HubDeck.
4. For more detail, create `debug.txt` in the HubDeck plugin's folder too (and in the OpenDeck
   plugin's folder, as above). Delete it to turn the extra lines off:

   ```bash
   touch ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/debug.txt
   ```

The message at the top of the settings page, for OpenDeck:

| Message | What to do |
| --- | --- |
| Linked to OpenDeck 2.14.3. | Nothing; pick an action. |
| OpenDeck was not found on this computer | Install OpenDeck and Deck Link's OpenDeck plugin. The line below names the folders that were checked. |
| Deck Link's OpenDeck plugin is not installed in OpenDeck | Copy the folder it names into the plugins folder it names, and restart OpenDeck. |
| Deck Link's OpenDeck plugin is version ..., too old | Copy this version's folder over it and restart OpenDeck. |
| OpenDeck is not running | Start OpenDeck. |
| OpenDeck is running, but it has not started Deck Link's plugin | Node 22 or later is missing where OpenDeck looks for it. With Node 20 or 21 the plugin's log (named in the line below) says so; with no Node or an older one, OpenDeck's own log in `~/.local/share/opendeck/logs/` does. |
| OpenDeck's Deck Link plugin is running but has not linked with HubDeck yet | Wait a few seconds. If it stays, the line below says where that plugin looks for HubDeck. |
| Linked to OpenDeck ..., but Deck Link puts nothing on its deck by itself here | This OpenDeck stores its profiles in a format Deck Link wasn't checked against. Drag actions onto the deck **HubDeck (Deck Link)** in OpenDeck's window and pick them under **Deck Link's deck in OpenDeck**. |

And for StreamController:

| Message | What to do |
| --- | --- |
| Linked to StreamController ... | Nothing; pick an action. |
| StreamController was not found on this computer | Install StreamController and this plugin, and start StreamController. |
| Deck Link's StreamController plugin is not installed | Copy the folder as described above and restart StreamController. |
| Deck Link's StreamController plugin is version ..., too old | Copy this version's folder over it and restart StreamController. |
| StreamController ... turned Deck Link's plugin off | StreamController refused this version of the plugin. If the page says StreamController is a newer major version, Deck Link is too old for it; otherwise see [If StreamController is too old](#if-streamcontroller-is-too-old). |
| StreamController is running, but it has not loaded Deck Link's plugin | Open StreamController's window once. If the plugin was copied in while StreamController was running, restart it. |
| StreamController's Deck Link plugin is running but has not linked with HubDeck yet | Wait a few seconds. If it stays, the line below says where that plugin looked for HubDeck. |
| StreamController is not running | Start StreamController. |

### Troubleshooting StreamController

1. Read StreamController's log. Deck Link's lines start with `Deck Link:`:

   ```bash
   grep "Deck Link" ~/.var/app/com.core447.StreamController/data/logs/logs.log | tail -n 30
   ```

   `Deck Link 0.4.1 loaded (StreamController 1.5.0-beta.16).` means StreamController loaded it,
   `HubDeck found in ... (port ...)` that it reaches HubDeck, `linked to HubDeck's Deck Link
   plugin` that HubDeck controls can run StreamController actions, and `added the deck "HubDeck
   (Deck Link)"` that Deck Link's deck is there. Each change is logged once, not on every press.
   StreamController writes your home folder as `~` in its log.
2. Look at the top of a **HubDeck action**'s settings in StreamController:

   | Message | What to do |
   | --- | --- |
   | HubDeck's data folder was not found | Start HubDeck once. If it keeps its data elsewhere, set **HubDeck's data folder**. Under the Flatpak, see the command it names. |
   | HubDeck is not running | Start HubDeck, then press **Refresh**. |
   | HubDeck refused Deck Link's token | The folder in use belongs to a different HubDeck; check **HubDeck's data folder**. |
   | HubDeck does not let other programs run anything yet | HubDeck's `run` switch is off. In HubDeck, open **Settings > Plugins** and, under **Advanced**, turn on **"Let other programs run your controls and actions"**. No restart needed; the message clears by itself within a few seconds. |
   | This HubDeck cannot run actions for other decks | This HubDeck build has no `run`: see [Requirements](#requirements). |

3. For more detail, create a file named `debug.txt` in the plugin's folder; it's picked up within a
   few seconds. Delete it to turn the extra lines off:

   ```bash
   touch ~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink/debug.txt
   ```

The plugin reads HubDeck's token and the link file `deck-link/streamcontroller/link.json` from
HubDeck's data folder. Neither token is written to StreamController's log, a key's settings, the
plugin's status file or any page.

### Stream Deck keys stop responding in StreamController

With StreamController 1.5.0-beta.16 and a Stream Deck XL, the deck's keys have been seen to stop
responding until StreamController is restarted or an action is added in its window. It also
happens with Deck Link's plugin removed, so the cause is outside Deck Link, and StreamController's
log has nothing about it.

To see how far a press gets, the StreamController plugin can list what every thread of
StreamController is doing. **While the keys are unresponsive, and before quitting
StreamController**, run:

```bash
F=~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink; touch $F/threads.txt; sleep 12; cat $F/threads-listing.txt
```

**During those 12 seconds, hold each unresponsive key down for about a second, one after
another.** For 8 seconds the plugin watches how far each press gets: whether the deck library saw
the key, whether StreamController's key object got it, and what pressing each key would run. Then
it writes `threads-listing.txt`, which starts with `Deck Link: what each thread is doing` and
covers each deck and every thread with the code it's in, and removes `threads.txt` so it can be
asked again. If the file only says when the watch ends, it was read too early; run `cat` again a
few seconds later.

The listing contains no tokens, no key settings or texts, and no serial numbers. The plugin only
reads what is in memory; it doesn't ask the deck anything or change anything in StreamController.

## Development

The OpenDeck and HubDeck plugins are plain Node (22 or later, no npm packages) with settings pages
in plain HTML, CSS and JavaScript. Both are Stream Deck-format plugins: OpenDeck runs that format,
and so does HubDeck (`app/src-tauri/src/engine/sdplugins.rs` in HubDeck). The StreamController
plugin is Python, like StreamController's own plugins, and only uses what StreamController ships
with: the standard library, GTK 4 and libadwaita through `gi`, Pillow, loguru, the `StreamDeck`
library and StreamController's own modules.

### Layout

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
  inside it, or HubDeck's PNG.
- `lib/deck.mjs`: Deck Link's deck in OpenDeck (`DeviceNamespace` `vd`, `registerDevice`, then
  `keyDown`/`keyUp` and `encoderChange`/`encoderDown`/`encoderUp`), the lists it gives HubDeck,
  and placing picked actions on free keys. It keeps the last picture OpenDeck sent for each key and
  dial and passes it on.
- `lib/opendeck-files.mjs`: reads OpenDeck's profiles and plugin manifests for the lists, and
  writes the one file Deck Link writes, its own deck's profile.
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
  [Stream Deck keys stop responding in StreamController](#stream-deck-keys-stop-responding-in-streamcontroller).

### How the pieces talk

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
side proves with HMAC-SHA256 over a nonce that it knows the token. The OpenDeck plugin then sends
`{type: "deck"}` (its keys and dials), `{type: "slots"}` (what's on them) and
`{type: "image", control, index, image}` for each picture, and answers `list` (the two lists),
`place` (put a pick on the deck) and `inspect` (how to reach an action's settings page). The HubDeck
plugin sends `{type: "key", index, down}` and `{type: "dial", index, event, ticks}` and gets
`{type: "pressed", ok}` back for each. The comments at the top of `lib/link.mjs` and
`lib/deck.mjs` have the details.

Putting a pick on the deck: OpenDeck has no message that lets a plugin create an action on a key,
but it reads a deck's profile files when the deck registers. So Deck Link unregisters its deck
(`deregisterDevice`; OpenDeck saves it), writes the deck's profile file with the new action in it,
and registers the deck again under a new id (`vd-hubdeck-2`, `-3`, ...), because OpenDeck's window
only reads a deck's profile the first time it sees its id.

Each plugin writes a small `status.json` to its own folder while it runs (version, process id,
what it found of the other side), which the other plugins read to explain what's missing. The
StreamController plugin's includes a timestamp instead of relying on its process id, which means
nothing outside the Flatpak sandbox.

### Environment variables

For tests and unusual setups. Set them in the environment of the app that starts the plugin
(OpenDeck, HubDeck or StreamController). OpenDeck's Flatpak doesn't pass its environment on to
Node plugins, so they have no effect there.

| Variable | Read by | Effect |
| --- | --- | --- |
| `DECKLINK_HUBDECK_FOLDER` | OpenDeck and StreamController plugins | HubDeck's data folder |
| `DECKLINK_DEBUG=1` | All three plugins | Debug lines on, like `debug.txt` |
| `DECKLINK_WATCH_MS` | OpenDeck plugin | How often keys waiting for HubDeck check whether it's back (default 15000) |
| `DECKLINK_LINK_MS` | OpenDeck plugin | How often it retries the link while it's down (default 3000) |
| `DECKLINK_YOUNG_MS` | OpenDeck plugin | How long a key made for HubDeck is kept although no control uses it yet (default 60000) |
| `DECKLINK_OPENDECK_FOLDER` | OpenDeck and HubDeck plugins | OpenDeck's config folder |
| `DECKLINK_SETTLE_MS` | HubDeck plugin | How long OpenDeck may take to start its plugin before the settings page calls it a problem (default 12000) |
| `DECKLINK_PROC` | HubDeck plugin | A folder read in place of `/proc` to see whether OpenDeck or StreamController is running |
| `DECKLINK_STREAMCONTROLLER_FOLDER` | HubDeck plugin | StreamController's data folder |
| `DECKLINK_RUN_SWITCH_MS` | HubDeck plugin | How long it trusts its last reading of the `run` switch (default 2500) |

### Tests

The tests start the OpenDeck plugin the way OpenDeck does, against a stand-in OpenDeck and a
stand-in HubDeck that answers as a real HubDeck test copy did (`test/fixtures`). For the HubDeck
plugin they also play HubDeck's plugin host and settings panel (`test/fake-hubdeck.mjs`,
`test/e2e-deck.mjs`; the HubDeck and OpenDeck source files they follow are named at the top of
each).

```bash
npm install
```

```bash
npm test
```

`npm test` also runs the StreamController plugin's tests (`test/sc/test_plugin.py`, standard
library only) and `test/e2e-sc.mjs`, which runs the HubDeck plugin against the StreamController
plugin's link and deck side, without StreamController itself. These need `python3` (3.10 or
later); without it they're skipped with a message. To run only the Python tests:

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

## Credits

Deck Link was written from scratch; no code, images or text from other projects are included, apart
from one font: IBM Plex Sans SemiBold (Copyright © 2017 IBM Corp.), which HubDeck draws its keys with
and Deck Link needs to draw them the same. It's in the `fonts` folders of the OpenDeck and
StreamController plugins, under the SIL Open Font License 1.1 (`OFL.txt` next to it).
These projects were studied to learn how the apps behave, and are named in code comments where
Deck Link follows what they do:

| Project | Licence | Holder | Used for |
| --- | --- | --- | --- |
| [StreamController](https://github.com/StreamController/StreamController) | GPL-3.0-or-later | Core447 | Source read for the plugin API, deck emulation, version check and Flatpak manifest; run from source for testing. |
| [OSPlugin](https://github.com/StreamController/OSPlugin) and [DeckPlugin](https://github.com/StreamController/DeckPlugin) | GPL-3.0 | Core447 | Installed in StreamController for testing; read for what their actions do. Not part of Deck Link. |
| [PluginTemplate](https://github.com/StreamController/PluginTemplate) | MIT | Core447 | Read for the layout of a StreamController plugin. |
| [streamcontroller-opendeck](https://github.com/nekename/streamcontroller-opendeck) | GPL-3.0 | nekename | Read to see how it and Deck Link would interact (see [StreamController limitations](#streamcontroller-limitations)). |
| [OpenDeck](https://github.com/nekename/OpenDeck) | GPL-3.0-or-later | Aman Khanna (nekename) | Source read for the plugin API and file formats; run from source for testing. |
| [HubDeck](https://github.com/Przemotar/hubdeck) | MIT or Apache-2.0 | The HubDeck contributors; made by Przemek Tarkowski ([Przemotar](https://github.com/Przemotar)) | Source read for its API, plugin host and files; run as a test copy for testing. |

The icons in the three plugin folders were made for Deck Link, and the names of its plugins,
actions and deck are its own. The StreamController plugin's `attribution.json` says the same.

## License

Copyright (C) 2026 CatJak

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, version 3.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
[GNU General Public License](LICENSE) for more details.
