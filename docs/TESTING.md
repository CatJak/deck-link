# Testing Deck Link with real hardware

A step-by-step test plan for Deck Link with a real Stream Deck and a real HubDeck deck.

If Deck Link worked for you before, [After updating to 0.4.2](#after-updating-to-042) is enough: one
list with everything that is different in that version. [The whole test plan](#the-whole-test-plan)
follows it.

## After updating to 0.4.2

One list, from top to bottom, for Fedora with OpenDeck from the rpm, StreamController from Flathub
and a Stream Deck XL. Each step says what to do and what you should see. If you see something else,
run the command of that part, or the one in the step, keep what it prints, and go on with the next
step. The step numbers here are those of this list.

### Install

If your clone isn't in `~/deck-link`, use its folder in these commands. Get the branch:

```bash
git -C ~/deck-link fetch
```

```bash
git -C ~/deck-link switch fix/review
```

```bash
git -C ~/deck-link pull
```

Copy the three plugins over the installed ones:

```bash
cp -r ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/
```

```bash
cp -r ~/deck-link/for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin ~/.local/share/dev.hubdeck.app/plugins/
```

```bash
cp -r ~/deck-link/for-streamcontroller/io_github_catjak_decklink ~/.var/app/com.core447.StreamController/data/plugins/
```

Turn on the debug lines in all three logs, for the case that a step fails:

```bash
touch ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin/debug.txt ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/debug.txt ~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink/debug.txt
```

Quit all three apps: OpenDeck and HubDeck with **Quit** in their tray icons, StreamController with
**Quit** in its main menu. Start HubDeck and OpenDeck. **Leave StreamController closed until step
17**: while it runs, OpenDeck can't have the Stream Deck.

### Push to talk and copied keys, in OpenDeck

If a step up to step 16 fails, run this before you restart OpenDeck, which starts a new log each
time:

```bash
tail -n 40 ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log; grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 40
```

1. **The version.** The first command prints `Deck Link 0.4.2 starting (Node v22...`, the second
   `Deck Link 0.4.2 started (Node v22...` (or a later Node). Another version means that the copy or
   the restart is missing.

   ```bash
   head -n 1 ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
   ```

   ```bash
   grep "Deck Link 0.* started (Node" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 1
   ```

2. **Push to talk while the profile changes.** In OpenDeck, put **HubDeck action** on a key of the
   Stream Deck, pick **Microphone mute** under **Any HubDeck action** and set **Press** to **Push to
   talk (hold to speak)**. Hold the key: the microphone is on. Let go: it's off. The Stream Deck
   needs a second profile for the rest: in the list of profiles at the top left, choose **Edit...**,
   type a name, press **Create**, and choose the first profile again. Now hold the key, and while
   you hold it choose the second profile in OpenDeck's window. The microphone goes off at once and
   stays off when you let go.

3. **A key you just set up is copied as it is now.** In OpenDeck, put **Run Command** on a free key
   of the Stream Deck, with **Key down** `notify-send down` and **Key up** `notify-send up`. At
   once, choose the deck **HubDeck (Deck Link)** at the top left of OpenDeck's window. In HubDeck,
   set a key to **OpenDeck or StreamController action** (under **All actions**, in **Deck Link**; the
   one under **Already in this profile** copies another key), choose **OpenDeck**, press **Refresh**
   and pick that key under **Already set in OpenDeck**. Hold the HubDeck key: `down` is notified. Let
   go: `up`.

4. **HubDeck changes its profile while a Stream Deck key holds one of its controls.** This needs a
   second profile in HubDeck. In OpenDeck, put **HubDeck action** on another key of the Stream Deck,
   press **Refresh** and pick the HubDeck key of step 3 under **Already set in HubDeck** (it's listed
   by its place and as **OpenDeck or StreamController action**). In HubDeck, choose the other profile. Hold the Stream Deck key: `down` is notified. While you hold
   it, choose the first profile in HubDeck. Let go: `up` is notified. Press it once more: `down` and
   `up` come again.

5. **Copied keys survive a second profile.** In OpenDeck, choose the deck **HubDeck (Deck Link)**
   and make a profile `Second` for it, as in step 2. Put **Run Command** on its first key, with
   **Key down** `notify-send second`. In HubDeck, set two more keys to an OpenDeck action, each to
   another key of your Stream Deck. OpenDeck's window goes back to the Stream Deck after each pick;
   that's normal.
   - Under **Runs**, both say that the action does not run yet, and that it runs once you choose
     "Default".
   - Press the HubDeck key of step 3 and the two new ones. Each shows a warning sign for a moment,
     and nothing runs, `second` neither.
   - In OpenDeck, choose the deck **HubDeck (Deck Link)** again and its profile **Default**, and
     wait a second. Press the three HubDeck keys again: each runs its own action.
   - Choose `Second`: your **Run Command** is still there. Then choose **Default** and leave it so.

   If not, run this instead. It may list two folders; the one with the higher number is in use:

   ```bash
   ls -R ~/.config/opendeck/profiles/vd-hubdeck*; tail -n 40 ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
   ```

6. **Every other HubDeck control once.** 0.4.1 could lose copies, and the update can't bring them
   back. Click each HubDeck control that runs an OpenDeck action and look at **Runs**. If it names
   something else than you picked, or says to pick again, pick the action again.

### The rest with OpenDeck

7. **The keyboard in OpenDeck's settings page.** Put **HubDeck action** on a new key and click into
   **Find**. Press Tab four times: the list has the frame. The arrow keys, Home and End move in it,
   Enter picks and the frame stays on that row. One more Tab leaves the list.

8. **A refused press is logged once.** In HubDeck, set a key to **Timer** and then choose another
   profile. In OpenDeck, press **Refresh** in the settings of the key of step 7 and pick that timer
   under **Already set in HubDeck**. Press the key three times: it shows an alert each time. This
   prints `1`:

   ```bash
   grep -c "core.timer shows on its own control" ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
   ```

9. **An emoji in a title.** In HubDeck, type the **Label** `Discord🚀` (no space) for a key that has
   an action. In OpenDeck, press **Refresh** in the settings of a **HubDeck action** key and pick
   that key. Quit HubDeck, then quit OpenDeck and start it again. The key shows Deck Link's icon
   with the title `Discord🚀`. HubDeck's plugin has stopped too, so this prints `0`:

   ```bash
   pgrep -fc "decklink[.]for-hubdeck"
   ```

   Start HubDeck: within 15 seconds all keys show their pictures again, as sharp as before.

10. **A dial, only with a Stream Deck +.** Put **HubDeck action** on a dial and pick a HubDeck
    control. HubDeck's picture is as high as the dial's part of the strip, with its label in
    HubDeck's font. Type a title for the dial in OpenDeck: it stands over the picture.

### In HubDeck's window

11. **Your own label.** Click the HubDeck key of step 3 and type a **Label**: it stands over
    OpenDeck's picture. Empty it: only the picture is left. If HubDeck's dial runs an OpenDeck
    action and has no label, no profile name stands on it.

12. **Refresh twice.** Scroll the same key's settings down until **Refresh** is just below the top
    edge, and double-click it: the page doesn't move under the pointer, and the two commands are
    there once, not twice. Change **Key up** to something else and press **Refresh**: the change is
    still there. Change it back to `notify-send up`.

13. **The keyboard in HubDeck's settings page.** Set a new key to **OpenDeck or StreamController
    action** as in step 3, choose **OpenDeck**, click into **Find** and press Tab four times: the
    list has the frame. The arrow keys, Home and End move in it, Enter picks and the frame stays on
    that row. One more Tab leaves the list. The second line of the picked row is easy to read.

14. **A link in an action's settings.** For the same key, pick **Simulate Input** under **Any
    OpenDeck action** and click a blue **here** at the end of its settings. The page opens in your
    browser.

15. **HubDeck's plugin starts again while its page is open.** Leave the settings of that key open
    and stop the plugin with this command:

    ```bash
    kill "$(grep -o '"pid": [0-9]*' ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/status.json | grep -o '[0-9]*$')"
    ```

    HubDeck starts it again after about 5 seconds. The page may go on saying **Linked to OpenDeck**.
    After about 25 seconds a pick works, without closing the page.

16. **A hold gesture without OpenDeck.** HubDeck's dial must run something of HubDeck's own for
    this, such as **Volume**. Give a HubDeck key a hold action (**+ Add a hold action**, then
    **OpenDeck or StreamController action**) and pick something of OpenDeck's. Quit OpenDeck from
    its tray icon and hold the HubDeck key: HubDeck's dial says **No OpenDeck** for a moment. A knob
    that runs an OpenDeck action says it when you press it.

### StreamController

OpenDeck is closed since step 16, so StreamController can take the Stream Deck. Start
StreamController from the menu, and choose your Stream Deck at the top of its window.

If a step from here on fails, run this:

```bash
grep "Deck Link" ~/.var/app/com.core447.StreamController/data/logs/logs.log | tail -n 40; grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 20
```

17. **The version, and a press.** This prints a line that ends in `Deck Link 0.4.2 loaded
    (StreamController 1.5.0-beta.16).` (or your version of it):

    ```bash
    grep "loaded (StreamController" ~/.var/app/com.core447.StreamController/data/logs/logs.log | tail -n 1
    ```

    Press a Stream Deck key with a **HubDeck action**: it works. If it doesn't, and the log says
    `belongs to another user of this computer` while HubDeck runs, run this too:

    ```bash
    flatpak run --command=sh com.core447.StreamController -c 'id -u; grep " 0A " /proc/net/tcp'
    ```

18. **Push to talk.** Set a key up as in step 2.
    - Hold it, choose another page for the Stream Deck in StreamController's window, and let go. The
      microphone goes off within a second after that. Go back to the first page.
    - Hold it and lock the screen from the keyboard. The microphone goes off within a second, and at
      the latest when you let go.
    - Hold it and pull out the Stream Deck's USB plug. The microphone goes off within a second. Plug
      it in again.
    - Tap the key quickly a few times. The microphone is off after each tap.

19. **Changing pages.** Go back and forth between two pages with **HubDeck action** keys. No key
    goes blank before its picture shows.

20. **An emoji on a key.** Put **HubDeck action** on a key and pick the HubDeck key with the label
    `Discord🚀` of step 9. The emoji has its colours, and this picture is a little soft. The other
    keys are sharp.

21. **Unplug and plug in again**, five times. The keys come back each time and work. Then press none
    for ten seconds and run this. It prints `0`:

    ```bash
    F=~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink; touch $F/threads.txt; sleep 15; grep -o DeckLinkRuns $F/threads-listing.txt | wc -l
    ```

22. **Rotation of Deck Link's deck.** In HubDeck, set a key to an action of StreamController and
    press it: it runs. In StreamController's window, choose the deck **HubDeck (Deck Link)**, open
    **Deck Settings** and set **Rotation** to 90°. Press the HubDeck key: it runs the same action.
    Set **Rotation** back to 0°.

23. **Spotify, only if it's connected in HubDeck.** Pick **Add to playlist** for a key under **Any
    HubDeck action**. **Pick…** appears beside **Playlist** a moment after the field, and offers
    your playlists.

24. **A press that fails.** In HubDeck, open **Settings > Plugins** and, under **Advanced**, switch
    **"Let other programs run your controls and actions"** off. Press a key with a **HubDeck
    action**: a warning sign shows for about a second, then the key's picture is back. Switch it on
    again.

25. **One HubDeck key, two apps.** Start OpenDeck too; it shows only **HubDeck (Deck Link)** now. In
    HubDeck's other profile, set the key at the place of the one of step 3 to an action of
    StreamController. Go back to the first profile and hold the key of step 3: `down` is notified.
    While you hold it, choose the other profile. `up` is notified at the latest when you let go, and
    the key shows StreamController's picture and keeps it. If not, run the command above step 1.

Turn the debug lines off again:

```bash
rm ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin/debug.txt ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/debug.txt ~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink/debug.txt
```

Not in this list, because it can't be seen on this computer or in normal use: the messages for macOS
and Windows, another user's program on HubDeck's port, a flood of connections on the link, a missing
`python3-gi-cairo`, a deck that OpenDeck puts to sleep while a key is held, a HubDeck that takes
more than 4 seconds to answer, and work in the background that is no longer done twice.

## The whole test plan

- Steps 1 to 17 cover StreamController: a StreamController key running HubDeck (steps 5 to 9),
  HubDeck controls running StreamController actions (steps 10 to 16), and both apps linked to
  HubDeck at once (step 17).
- Steps 18 to 42 cover OpenDeck.
- After an update, step 7 in StreamController and steps 18, 20 to 23, 26, 31, 32 and 38 in OpenDeck
  are enough to check that both still work; do the rest only if something looks wrong.
- Step 43 collects the logs.

Each step says what should happen. Write down anything that doesn't.

**Before the first press, HubDeck's `run` switch must be on** (step 1). A fresh HubDeck has it
off, and then no OpenDeck or StreamController key runs anything in HubDeck.

Steps 8 and 13 need a Stream Deck + (a deck with dials). With a Stream Deck XL or MK.2, skip step
8, and for step 13 use HubDeck's dial or a knob as its item 3 describes.

The commands are for StreamController's Flatpak (`com.core447.StreamController`). When run from
source, StreamController keeps its data in the same folder,
`~/.var/app/com.core447.StreamController/data/`, unless it was started with `--data`; quit and
start it the way you usually do instead of using `flatpak run`, and skip step 4.

Whenever a step says to quit StreamController, use **Quit** in its main menu. Closing the window
may leave it running, and killing it can leave the Stream Deck without a driver (see the README's
[One Stream Deck, one app](../README.md#one-stream-deck-one-app)).

If the Stream Deck's keys stop responding in StreamController during these steps, see the README's
[Stream Deck keys stop responding in StreamController](../README.md#stream-deck-keys-stop-responding-in-streamcontroller)
before quitting StreamController, and include the listing it produces with your notes.

## 1. Check the requirements

**One Stream Deck, one app.** While StreamController runs it holds your Stream Decks, and
OpenDeck does not list them (it then shows only **HubDeck (Deck Link)**). Before the OpenDeck
steps (18 and later), quit StreamController from its own menu: closing its window is not enough,
and killing it can leave the deck without a driver. If OpenDeck still does not show a deck, the
README's "One Stream Deck, one app" has the commands that hand it back.

StreamController must be 1.5.0-beta.16 or later:

```bash
flatpak info com.core447.StreamController
```

The line `Version:` should say `1.5.0-beta.16` (or later). Run from source:

```bash
git -C ~/StreamController describe --tags
```

(with the folder of your copy of StreamController). If it is older than 1.5.0-beta.9,
StreamController can't load Deck Link's plugin at step 3: its log says `Error importing plugin
io_github_catjak_decklink: No module named ...`, and keys with a **HubDeck action** offer to
install the missing plugin (don't press the bin icon next to it: it deletes the action). 1.5.0-beta.9
to 1.5.0-beta.15 load the plugin but haven't been tested. See the README's
[If StreamController is too old](../README.md#if-streamcontroller-is-too-old). Then update it:

```bash
flatpak update com.core447.StreamController
```

HubDeck must be running and be a build with `run`. This asks it to run nothing:

```bash
curl -s -X POST -H "Authorization: Bearer $(cat ~/.local/share/dev.hubdeck.app/api-token)" -d '{}' "http://127.0.0.1:$(cat ~/.local/share/dev.hubdeck.app/api-http-port)/api/run"
```

It should answer `{"error":"give a control (a binding stored in a profile) or an action"}`. That
means HubDeck has `run` and its switch is on.

If it answers that `run` is switched off (the answer names the switch), switch it on: in HubDeck,
open **Settings > Plugins**, and under **Advanced** switch on **"Let other programs run your
controls and actions"**. Nothing has to be restarted. Run the command again: it should now answer
as above. Step 9 switches it off once on purpose, to see what the plugins say.

If it answers `{"ok":true}`, this HubDeck has no `run`: install HubDeck 0.2.9 or later first.

Node must be 22 or later, for Deck Link's HubDeck plugin:

```bash
node --version
```

## 2. Install or update Deck Link's plugins

Get Deck Link, or pull if you have it already:

```bash
git clone https://github.com/CatJak/deck-link ~/deck-link
```

```bash
git -C ~/deck-link pull
```

Copy the StreamController plugin into StreamController's plugins folder:

```bash
mkdir -p ~/.var/app/com.core447.StreamController/data/plugins
```

```bash
cp -r ~/deck-link/for-streamcontroller/io_github_catjak_decklink ~/.var/app/com.core447.StreamController/data/plugins/
```

Copy the HubDeck plugin into HubDeck's plugins folder:

```bash
mkdir -p ~/.local/share/dev.hubdeck.app/plugins
```

```bash
cp -r ~/deck-link/for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin ~/.local/share/dev.hubdeck.app/plugins/
```

If you use OpenDeck too, copy its plugin again. Keep the three at one version:

```bash
cp -r ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/
```

Turn on the debug lines for this test (an empty file named `debug.txt` in each plugin's folder):

```bash
touch ~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink/debug.txt
```

```bash
touch ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/debug.txt
```

Quit HubDeck and start it again (and OpenDeck, if you use it, from its tray icon). Quit
StreamController from its menu and start it again:

```bash
flatpak run com.core447.StreamController
```

## 3. Check that StreamController loaded the plugin

```bash
grep "Deck Link" ~/.var/app/com.core447.StreamController/data/logs/logs.log | tail -n 20
```

It should show, from this start:

- `Deck Link: Deck Link 0.4.2 loaded (StreamController 1.5.0-beta.16).`
- `Deck Link: HubDeck's Deck Link plugin found in ~/.local/share/dev.hubdeck.app/plugins/...`
- `Deck Link: added the deck "HubDeck (Deck Link)" to StreamController (4 x 8 keys, 4 dials); ...`
- `Deck Link: linked to HubDeck's Deck Link plugin (port ...).`

StreamController writes your home folder as `~` in its log. In StreamController's window, the list
of decks at the top has **HubDeck (Deck Link)** beside your Stream Deck. HubDeck's log says
`StreamController's Deck Link plugin linked.`:

```bash
grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 8
```

Keep StreamController's log open in a second terminal for the next steps:

```bash
tail -f ~/.var/app/com.core447.StreamController/data/logs/logs.log | grep --line-buffered "Deck Link"
```

## 4. The Flatpak sandbox

These check that StreamController's sandbox lets the plugin do what it needs. Each should answer as
said; if one doesn't, note what it printed.

StreamController's rights. The list should have `shared=network;ipc;` and `filesystems=` with
`home` in it:

```bash
flatpak info --show-permissions com.core447.StreamController
```

Your own overrides. Nothing here should say `!network` or take `home` away (`!home`); empty is
fine:

```bash
flatpak override --user --show com.core447.StreamController
```

HubDeck's files, seen from inside the sandbox. Both should be listed, `link.json` as
`-rw-------` and yours:

```bash
flatpak run --command=ls com.core447.StreamController -l ~/.local/share/dev.hubdeck.app/api-http-port ~/.local/share/dev.hubdeck.app/deck-link/streamcontroller/link.json
```

`127.0.0.1` from inside the sandbox: this reads only the port from the link file and connects to
it (nothing is sent). It should print `reached`:

```bash
flatpak run --command=python3 com.core447.StreamController -c "import socket,json,os; p=json.load(open(os.path.expanduser('~/.local/share/dev.hubdeck.app/deck-link/streamcontroller/link.json')))['port']; socket.create_connection(('127.0.0.1',p),2).close(); print('reached')"
```

The Python modules the plugin uses, from inside. It should print `ok`:

```bash
flatpak run --command=python3 com.core447.StreamController -c "import PIL, loguru, StreamDeck, gi; gi.require_version('Gtk', '4.0'); gi.require_version('Adw', '1'); from gi.repository import Gtk, Adw; print('ok')"
```

StreamController seen from outside, by its process name. It should print `StreamControlle` (Linux
keeps 15 letters of a name):

```bash
cat /proc/*/comm 2>/dev/null | grep StreamControll
```

The plugin's status file, written inside and read by HubDeck's plugin outside. It should say a
few seconds old, `linked`, and a `flatpak` part with `'network': True`:

```bash
python3 -c "import json,os,time; d=json.load(open(os.path.expanduser('~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink/status.json'))); print(round(time.time()-d['at']/1000), 's old;', 'linked' if d['linked'] else 'not linked;', 'flatpak:', d['flatpak'])"
```

## 5. A control already set in HubDeck, on a StreamController key

1. In StreamController's window, choose your Stream Deck at the top, click a key, **Add Action**,
   and pick **HubDeck action** under **Deck Link**.
2. The key on the Stream Deck shows Deck Link's sign with **Not set** under it. Note whether both
   can be read on the real key.
3. Its settings show below it. The top should not show a red message. Under it **Runs** says
   **Nothing yet: pick it below.**, and the lists are open right under that: **Find**,
   **Refresh**, and the tabs **Already set in HubDeck** and **Any HubDeck action**.
4. On **Already set in HubDeck**, pick a key of the profile HubDeck shows that goes to a page
   (its action is **Go to page**). The log says `... set to ...` once.
5. The lists fold away. **Runs** names the control, where it is, and shows HubDeck's picture of
   it. There is nothing to set for it here: the key does what the control does in HubDeck.
   **Change…** in that row opens the lists again, at the control that is picked; **Hide the
   lists** folds them away.
6. The key on the Stream Deck should now show the same picture as that key in HubDeck.
7. Press it. HubDeck's deck should turn to that page. The log shows two `run` lines, `down` and
   `up`.
8. Go back and forth between two pages with **HubDeck action** keys. No key should go blank before
   its picture shows.

The picture should be sharp: the edges of its icon and letters clean, not blurred, also on the large
keys of a Stream Deck XL or +. Compare a few kinds of keys with HubDeck's own: an app's icon, an
emoji (a key whose label has an emoji shows HubDeck's 72 x 72 picture, in the right colours but
softer), a label over a picture. If they are all blurred, look for
`Keys show HubDeck's own pictures, 72 x 72` in the log; the line says why.

Note also whether anything of the settings is cut off or hard to find at the size your
StreamController window has.

## 6. Any HubDeck action, its settings, Find and Refresh

1. Put **HubDeck action** on another key and click it.
2. On **Any HubDeck action**, type `multimedia` in **Find** and pick **Multimedia**.
3. The lists fold away and **Multimedia: its settings** stands right under **Runs**, with
   HubDeck's help under each field. Leave **Command** on **Play / pause**.
4. Start some music, then press the key. The music should pause; press again to play.
5. Press **Change…**, change the label of a HubDeck control in HubDeck, then press **Refresh**:
   the list shows the new label.

Then the fields, each on a key of its own or one after the other on this one (**Change…**, pick,
look). What is set is stored at once; click another key and this one again to see that it was
kept. Note any field that is cut off, hard to use or says something that is not so:

6. **Open** (group **System**): **Pick…** beside **What to open** lists the programs installed
   on this computer; pick one. **Browse…** opens the system's file chooser; choose a file. The
   field should then hold the file's real path (under your home folder), not one under
   `/run/user/.../doc/`. Press the key: the file opens.
7. **Hotkey**: press **Record** and then a key combination, for example Ctrl+Shift+M; the field
   should say `Ctrl+Shift+M`. **Special key…** offers HubDeck's special keys.
8. **Volume**: **Step per detent (%)** is a number field with arrows that keeps to HubDeck's range.
9. **Audio device** (or an OBS action, if you use OBS with HubDeck): the device's name is typed,
   and the line under the field says that HubDeck gives other programs no list of them. If one
   of your HubDeck controls already uses such a name, **Pick…** offers it.
10. **Multi action**: **Add a step**, pick an action for it, set that action's own settings, a
    wait and a condition; add a second step and move it up. Press the key: the steps run in
    order.
11. **Dial pet** (it has a picture): **Choose a picture…** and pick a picture file. The field
    then holds the name HubDeck gave the picture, and three numbers for its fit appear.
12. **Live value** with **From** on **A web address**: **Token** is a password field, and what
    you type shows as dots. Type a word you will recognise, click another key and this one
    again: the field is empty and says **Set (not shown)**. That word should be in no log (step
    43 has the commands that collect them; `grep` them for it). **Clear** takes it away again.
    With **From** on **The weather**, **Place** is typed as `Name|latitude|longitude`.
13. **Add to playlist** (group **Spotify**), if Spotify is connected in HubDeck: **Pick…** appears
    beside **Playlist** a moment after the field, and offers your playlists.

## 7. Push to talk

1. Put **HubDeck action** on a key, pick **Microphone mute** under **Any HubDeck action**, and set
   **Press** to **Push to talk (hold to speak)**.
2. Hold the key: the microphone should be on while you hold it, and off when you let go.
3. Hold the key, and while you hold it choose another page for the deck in StreamController's
   window. The microphone should stay on until you let go, and be off within a second after that.
4. Hold the key and lock the screen. The microphone should be off within a second.
5. Hold the key and pull out the Stream Deck's USB plug. The microphone should be off within a
   second. Plug it in again.
6. Tap the key quickly a few times. The microphone should be off after each tap.

If the microphone stays on, press the key once to switch it off, and collect the logs (step 43).

## 8. A dial (Stream Deck + only)

1. In StreamController's window, click a dial, **Add Action**, **HubDeck action**.
2. Pick **Volume** under **Any HubDeck action** (or a dial of a HubDeck profile).
3. Turn the dial: the computer's volume should change. Push it: it should do what a push of
   that dial does in HubDeck. The dial's part of the screen shows HubDeck's picture.

## 9. HubDeck's `run` switched off, and HubDeck stopped and started again

1. With the settings of the key of step 5 open in StreamController's window: in HubDeck, open
   **Settings > Plugins** and, under **Advanced**, switch **"Let other programs run your controls
   and actions"** off.
2. Press the key of step 5 three times. It should show a warning sign each time, for about a second,
   and then its picture again, and HubDeck should not turn its page. The log has one line about it,
   not three: `HubDeck takes no presses: HubDeck's switch "Let other programs run your controls and
   actions" is off. ...`
3. Within a few seconds the top of the key's settings says, in a box, that HubDeck does not let
   other programs run anything yet, and names the switch and **Settings > Plugins, under
   Advanced**. The lists and what the key runs are still there.
4. In HubDeck, click a control set to **OpenDeck or StreamController action**, if you have one
   already (else come back to this after step 10): its settings page has a note about the switch
   above its lists, and HubDeck's log has one line that the switch is off (the command of step
   3).
5. Switch it on again. Within a few seconds, without a press or **Refresh**, the box in
   StreamController and the note in HubDeck are gone. Press the key: it works, and the log says
   ``HubDeck's `run` is switched on: presses go through again.`` once.
6. Quit HubDeck.
7. Press the key of step 5. It should show a warning sign for a moment; the log says once that
   HubDeck is not running, not at every press. The keys show Deck Link's sign with their names
   under it, never `Key 1` or the like. Note whether the names can be read on the real keys.
8. Click the key: its settings say `HubDeck is not running. Start it, then press Refresh.`
   **Runs** still names what was picked.
9. Start HubDeck. Within a few seconds the log says `HubDeck answers again` (at the next press,
   or by itself), and `linked to HubDeck's Deck Link plugin`. The keys show HubDeck's pictures
   again and the settings their lists, without **Refresh**. Press the key: it works.

## 10. HubDeck's settings page with StreamController

1. In HubDeck, click a key (press **Change** if it already has an action) and pick **OpenDeck or
   StreamController action** in the group **Deck Link**.
2. At the top, **App** shows **OpenDeck** and **StreamController**, each with how its link stands.
   **StreamController** should say **linked**. Click it.
3. The top should say `Linked to StreamController 1.5.0-beta.16.`, in green.
4. **Already set in StreamController** lists the keys and dials of StreamController's pages, by
   page, with their pictures; a page a deck shows says so beside its name. The keys of steps 5 to 8
   (they run a **HubDeck action**) are left out, and a line under the list says how many.
5. **Any StreamController action** lists the actions of StreamController's plugins, by plugin
   (without pictures).
6. Open **What Deck Link checks** at the bottom: every line should have a tick. Note what its
   line about StreamController after a login says (step 16 tries it).

## 11. A key already set in StreamController, run and held from HubDeck

1. On your Stream Deck in StreamController's window, set a key to OSPlugin's **Hotkey**: record a
   letter as its keys and turn on **Repeat while holding**, if there is none yet. Try it on the
   Stream Deck with a text editor open.
2. In HubDeck, in the settings of the key of step 10 (StreamController chosen), press
   **Refresh** and pick that key under **Already set in StreamController**.
3. **Runs** should show it with **copy of ...**, and StreamController's picture. The HubDeck key
   shows the same picture. StreamController's log says
   `put Hotkey on key ... of the deck "HubDeck (Deck Link)" (a copy of ...)`.
4. In StreamController's window, choose the deck **HubDeck (Deck Link)** at the top: the copy is
   on the key the log named. Choose your Stream Deck again.
5. With the text editor focused, hold the HubDeck key for two seconds: the letter repeats while
   you hold it and stops when you let go. HubDeck's log has one line
   `first press went through to StreamController`, however often you press.
6. Press the original key on the Stream Deck: it still works by itself.
7. Choose the deck **HubDeck (Deck Link)** again, open **Deck Settings** and set **Rotation** to
   90°. Hold the HubDeck key: it still types the letter. The log has one line that the
   `rotation setting does nothing on it`. Set it back to 0° and choose your Stream Deck.

## 12. Any StreamController action, set up in HubDeck

1. In HubDeck, set another key to **OpenDeck or StreamController action**, choose
   **StreamController**, and pick OSPlugin's **Easy Run Command** under **Any StreamController
   action**. One click should do.
2. Under the lists, its settings show as fields. Type `notify-send made-in-hubdeck` into
   **command** and press **Save in StreamController**. You should not have to open
   StreamController's window. (If the page says the action does not say what its settings are,
   set it up in StreamController's window on the deck **HubDeck (Deck Link)**, where the page
   says.)
3. Press the HubDeck key: the notification should come.
4. Do the same with an action of another StreamController plugin you use. Note whether its
   settings show as fields.

## 13. A HubDeck dial or knob

1. If a plugin you use has a StreamController action that does something when a dial turns (a
   volume, for example), set it on a dial of your Stream Deck + in StreamController's window. In
   HubDeck, set the round dial (or a knob) to **OpenDeck or StreamController action**, choose
   **StreamController**, and pick that dial under **Already set in StreamController**.
2. Turn it one way, then the other, and push it: StreamController's action should follow.
3. Without such an action: in StreamController's window, choose the deck **HubDeck (Deck Link)**,
   put **HubDeck action** on a free dial, and pick **Volume** under **Any HubDeck action**. In
   HubDeck, pick that dial for the round dial under **Deck Link's deck in StreamController** at
   the bottom of the settings. Turning HubDeck's dial should change the volume (HubDeck to
   StreamController and back).

## 14. A key that would press itself

1. In StreamController's window, choose the deck **HubDeck (Deck Link)**. Put **HubDeck action**
   on a free key of it and pick, under **Already set in HubDeck** (press **Refresh**), the HubDeck
   key of step 11.
2. In HubDeck, set a key to **OpenDeck or StreamController action**, choose
   **StreamController**, open **Deck Link's deck in StreamController** at the bottom, and pick
   that **HubDeck action**.
3. Press that HubDeck key twice. Nothing should run, and StreamController's log has one line (not
   two) ending in `which would press this deck again; not run.`
4. Choose your Stream Deck again in StreamController's window.

## 15. One side offline

1. Quit StreamController from its menu. HubDeck's keys set to
   StreamController should show Deck Link's icon with **Not linked**. Press one three times:
   HubDeck's log has one line about it, not three. The settings page says `StreamController is not
   running. Start it, then press Refresh.`
2. Start StreamController (`flatpak run com.core447.StreamController`). Within a few seconds,
   without a press, the page says `Linked to StreamController`, the keys show StreamController's
   pictures, and the keys of steps 11 and 12 work again.
3. Quit HubDeck. StreamController's log says
   `the link to HubDeck's Deck Link plugin closed; trying again.`, then one line ending in
   `is HubDeck running?`, not more while you wait.
4. Start HubDeck. StreamController's log says `linked to HubDeck's Deck Link plugin`, and HubDeck's
   keys show StreamController's pictures without a press.
5. Quit both. Start StreamController first, then HubDeck, and once more the other way round:
   each time they should link within a few seconds.
6. Unplug the Stream Deck and plug it in again, five times. Its keys come back each time and work.
   Then don't press any for ten seconds, and count the threads that keys left behind. It should
   print `0`:

   ```bash
   F=~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink; touch $F/threads.txt; sleep 15; grep -o DeckLinkRuns $F/threads-listing.txt | wc -l
   ```

## 16. After a login

StreamController started at login runs without its window and loads only the plugins its pages
use. This step shows what that means on your computer.

1. Log out and log in again (or quit StreamController and start it as its autostart does:
   `flatpak run --command=/app/bin/launch.sh com.core447.StreamController --daemon-only`). Don't
   open StreamController's window.
2. Press a Stream Deck key of step 5: it should work (your page uses Deck Link, so it was
   loaded).
3. Press the HubDeck key of step 12: it should work too, for the same reason. If it doesn't,
   look at the top of its settings page in HubDeck and note what it says.
4. Open StreamController's window. Everything works.

StreamController looks for plugins to load only on the pages your decks start with, if you chose
a default page for a deck in its page manager, else on all your pages. Without a **HubDeck action**
there, item 3 is expected to fail until the window is opened once; the page says so.

## 17. OpenDeck and StreamController at once

Only if you use both. Both apps run and both are linked to HubDeck, but each Stream Deck is held
by StreamController while it runs, so OpenDeck shows only **HubDeck (Deck Link)** during this
step. That is enough here: HubDeck's controls reach OpenDeck through that deck.

1. In HubDeck, **App** shows both as **linked**.
2. One HubDeck key set to an OpenDeck action (step 33) and one to a StreamController action (step
   12): both run. A key's **App** says ` · this control` beside the app it runs in.
3. Switching **App** on a control that already runs something shows the other app's lists; a pick
   there moves the control to that app.
4. In one HubDeck profile, set a key to the OpenDeck action of step 33. In another profile, set the
   same key to a StreamController action. Hold the key, and while you hold it choose the other
   profile in HubDeck's window. `up` is notified at the latest when you let go, and the key shows
   StreamController's picture and keeps it.

## 18. OpenDeck: check the requirements

From here on, the steps are for OpenDeck. After an update, steps 18, 20 to 23, 26, 31, 32 and 38 are
enough to check that OpenDeck still works with HubDeck, and step 7 that StreamController does. The
paths are for OpenDeck installed natively. With OpenDeck from Flathub, use
`~/.var/app/me.amankhanna.opendeck/config/opendeck/` for `~/.config/opendeck/` and
`~/.var/app/me.amankhanna.opendeck/data/opendeck/` for `~/.local/share/opendeck/`.

The README's [Requirements](../README.md#requirements) must be met: Node 22 or later, and a HubDeck
with `run`, switched on. Step 1 has the commands that check both.

Note OpenDeck's version: **Settings** in OpenDeck shows it.

## 19. OpenDeck: install the plugin

Install or update the plugin as in the README's
[OpenDeck (rpm, deb or AppImage)](../README.md#opendeck-rpm-deb-or-appimage).

Turn on the plugin's debug lines for this test (an empty file named `debug.txt` in its folder):

```bash
touch ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin/debug.txt
```

Quit OpenDeck from its tray icon (**Quit**; closing the window may only hide it) and start it
again.

## 20. Check that the plugin started

```bash
head -n 5 ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
```

The first line should be `Deck Link 0.4.2 starting (Node v22...`. In OpenDeck, the list on the
right should have a group **Deck Link** with **HubDeck action**. While HubDeck's Deck Link plugin
is not installed (step 2 and step 31 install it), the log also says so once: that is expected.

Keep the log open in a second terminal for the next steps:

```bash
tail -f ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
```

## 21. A control already set in HubDeck

1. Drag **HubDeck action** onto a key of the Stream Deck in OpenDeck.
2. Click that key. Its settings show below the deck. The top should not show a red message.
3. On **Already set in HubDeck**, pick a key of the profile HubDeck shows that goes to a page
   (its action is **Go to page**).
4. The key on the Stream Deck should now show the same picture as that key in HubDeck.
5. Press it. HubDeck's deck should turn to that page. The log shows two `run` lines, `down` and
   `up`.

The picture should be sharp, on the key and in OpenDeck's window: the edges of its icon and letters
clean, not blurred, and the letters in the same font as in HubDeck. Compare a few kinds of keys with
HubDeck's own: an app's icon, an emoji, a label over a picture. Then quit OpenDeck and start it
again: the pictures should be back, just as sharp.

## 22. Any HubDeck action

1. Put **HubDeck action** on another key and click it.
2. On **Any HubDeck action**, type `multimedia` in **Find** and pick **Multimedia**.
3. Under **Multimedia: its settings**, leave **Command** on **Play / pause**. The settings are
   below the list; **Its settings ↓** in the **Runs** row at the top goes there.
4. Start some music, then press the key. The music should pause; press again to play.
5. The fields are the same as in StreamController (step 6, items 6 to 12), with one difference:
   **Open** has no **Browse…** here, because OpenDeck's page cannot ask the system for a file's
   path; a path is typed or a program picked with **Pick…**. If you tried them in
   StreamController, try two or three here (**Hotkey** with **Record**, **Multi action**, **Dial
   pet** with **Choose a picture…**) and note any that differ.

## 23. Push to talk

1. Put **HubDeck action** on a key, pick **Microphone mute** under **Any HubDeck action**, and set
   **Press** to **Push to talk (hold to speak)**.
2. Hold the key: the microphone should be on while you hold it, and off when you let go.
3. Hold the key, and while you hold it choose another profile for the deck in OpenDeck's window.
   The microphone should be off at once: OpenDeck does not tell Deck Link when you let go.

If the microphone stays on, press the key once to switch it off, and collect the logs (step 43).

## 24. A dial (Stream Deck + only)

1. Drag **HubDeck action** onto a dial and click it.
2. Pick **Volume** under **Any HubDeck action** (or a dial of a HubDeck profile).
3. Turn the dial: the computer's volume should change. Push it: it should do what a push of
   that dial does in HubDeck.
4. HubDeck's picture is as high as the dial's part of the strip, with its label in HubDeck's font.
   Type a title for the dial in OpenDeck's window: it stands over the picture.

## 25. Something HubDeck refuses

1. On a key, pick a timer (**Timer**) bound in a profile that HubDeck is *not* showing. The list
   marks every timer, clock and pomodoro "only on HubDeck's deck".
2. Press it three times. The key should show OpenDeck's alert for a moment each time. The log has
   one line about it, not three, ending in HubDeck's reason
   (`core.timer shows on its own control: ...`).
3. The same goes for a key set to go to a page of a profile HubDeck is *not* showing, and for
   **System monitor** with **A press** on **Shows the next value** (`no page ... in the active
   profile`, `core.monitor shows its values on its own control: ...`).

## 26. HubDeck's `run` switched off, and HubDeck stopped and started again

1. With a Deck Link key's settings open in OpenDeck: in HubDeck, open **Settings > Plugins** and,
   under **Advanced**, switch **"Let other programs run your controls and actions"** off.
2. Press the key three times. It should show OpenDeck's alert each time and nothing should run in
   HubDeck. The log has one line about it, not three: `HubDeck takes no presses: HubDeck's switch
   "Let other programs run your controls and actions" is off. ...`
3. The top of the key's settings says, in a box, that HubDeck does not let other programs run
   anything yet, and names the switch and where it is. The lists are still there.
4. Switch it on again. Within a few seconds, without a press or **Refresh**, the box is gone.
   Press the key: it works, and the log says ``HubDeck's `run` is switched on: presses go through
   again.`` once.
5. Quit HubDeck.
6. Press a Deck Link key. It should show the alert; the log says `HubDeck is not running` once,
   not at every press.
7. Click the key: its settings say "HubDeck is not running".
8. Start HubDeck.
9. Press the key: it should work, with no alert, and the log says `HubDeck answers again`.
   Press **Refresh** in its settings: the lists come back.

## 27. OpenDeck before HubDeck (as at login)

1. Quit HubDeck and OpenDeck.
2. Start OpenDeck. The Deck Link keys show the plugin's icon with a short title. A key picked when
   its HubDeck control had the label `Discord🚀` (no space) shows it whole, with the emoji.
3. Start HubDeck. Within about 15 seconds, without a press, the keys should show HubDeck's
   pictures again.

## 28. In a Multi Action

1. Drag OpenDeck's **Multi Action** onto a key, and put **HubDeck action** inside it, set to the
   page key of step 21.
2. Press the key. HubDeck should turn the page, as in step 21.

## 29. A control changed in HubDeck

1. In HubDeck, change the label or icon of the control picked in step 21.
2. Click the Deck Link key in OpenDeck and press **Refresh**. The key's picture should change.
3. Press it: it runs what the control does now.

## 30. The settings page itself

Make OpenDeck's window as narrow as it goes and then wide, and look at a key's settings: nothing should overlap or
run off the side, and the list should fit the panel. Try **Find** with a word of a control's
label.

Then the keyboard: click into **Find** and press Tab. The fourth press reaches the list. The arrow
keys, Home and End move in it, Enter picks and the keyboard stays on that row, and one more Tab
leaves the list.

## 31. OpenDeck: install the HubDeck plugin

From here on, HubDeck's controls run OpenDeck's actions. OpenDeck's Deck Link plugin must be the
one of this version (step 19 copied it; its log's first line says `Deck Link 0.4.2 starting`).

Step 2 installed Deck Link's HubDeck plugin and turned on its debug lines. If you skipped it,
install the plugin as in the README's [HubDeck](../README.md#hubdeck); the command for the debug
lines is in step 2. Then:

```bash
grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 8
```

It should show `Stream Deck plugin io.github.catjak.decklink.for-hubdeck 0.4.2 started`,
`plugin io.github.catjak.decklink.for-hubdeck connected`, then
`plugin io.github.catjak.decklink.for-hubdeck: Deck Link 0.4.2 started (Node v22...)`, and, as
OpenDeck is running, `OpenDeck's Deck Link plugin linked.` a few seconds later.

OpenDeck needs no restart if it runs the 0.4.2 plugin already. Its Deck Link log (the terminal of
step 20) should say, within a few seconds: `HubDeck's Deck Link plugin found in ...`,
`added the deck "HubDeck (Deck Link)" to OpenDeck (3 x 8 keys, 4 dials, id vd-hubdeck).` and
`linked to HubDeck's Deck Link plugin`.

## 32. The settings page in HubDeck

1. In HubDeck, click a key (press **Change** if it already has an action) and pick **OpenDeck or
   StreamController action** in the group **Deck Link**.
2. The key's settings show in HubDeck's panel on the right. Under **App**, click **OpenDeck**.
   The top should say `Linked to OpenDeck` with OpenDeck's version, in green.
3. **Already set in OpenDeck** should list the keys and dials of your Stream Deck's profiles, by
   deck and profile: each with its place (**Key 3**), its title, the action's name and plugin, and
   OpenDeck's picture. The profile the Stream Deck shows is marked **shown now**. Keys that run a
   **HubDeck action** are left out, and a line under the list says how many.
4. **Any OpenDeck action** should list the actions of every plugin installed in OpenDeck, with
   their icons.
5. Type a word of a key's title in **Find**: the list narrows. Empty it again.
6. Open **What Deck Link checks** at the bottom: every line should have a tick, and the last one
   says how wide the page is. Note that number.
7. The HubDeck key itself shows the plugin's icon with **Pick an action** until something is
   picked.

## 33. A key already set in OpenDeck, held from HubDeck

1. On the Stream Deck in OpenDeck, set a key to **Run Command** (group **OpenDeck**) with **Key
   down** `notify-send down` and **Key up** `notify-send up`, if there is none yet.
2. If you just changed that key, choose the deck **HubDeck (Deck Link)** in OpenDeck's window first.
   While the window has the key's settings open, HubDeck gets them as OpenDeck last saved them, up
   to half a minute ago, and a line under **Runs** says so. In HubDeck, in the settings of the key
   of step 32, press **Refresh** and pick that key under **Already set in OpenDeck**.
3. **Runs** should show its title, **Run Command**, a line with its commands, **A copy of Key ...
   of ...**, and OpenDeck's picture. The HubDeck key should show the same picture.
4. Under the lists, **Run Command: its settings** should show the two commands, as in OpenDeck.
5. Hold the HubDeck key for a few seconds: `down` should be notified at the push and `up` when
   you let go. HubDeck's log (the command of step 31) has one line
   `first press went through to OpenDeck`, however often you press.
6. Press the same key on the Stream Deck: it still works by itself.
7. Type a **Label** for the HubDeck key in HubDeck: it stands over OpenDeck's picture. Empty it
   again: only the picture is left.

Note how OpenDeck's picture looks on HubDeck's key: OpenDeck draws it at 144 x 144 and HubDeck
scales it to its key.

## 34. An action that is on no Stream Deck key

1. In HubDeck, set another key to **OpenDeck or StreamController action**, choose **OpenDeck**
   under **App**, and pick **Run Command** under **Any OpenDeck action**. One click should do:
   **Runs** says **Made for HubDeck by Deck Link.**
2. Under the lists, type `notify-send made-in-hubdeck` into **Key down**. You should not have to
   open OpenDeck's window.
3. Press the HubDeck key: the notification should come.
4. Double-click **Refresh**: the action's settings are there once, and a change in them is still
   there after another **Refresh**.
5. Do the same with an action of another OpenDeck plugin you use. Note whether its settings page
   is usable in HubDeck's panel.
6. Pick **Simulate Input** (group **OpenDeck**) for a key and click a blue **here** at the end of
   its settings: the page opens in your browser.

## 35. A Toggle Action, and two HubDeck keys on one key

1. On the Stream Deck in OpenDeck, drag **Toggle Action** onto a key. Click it and drag two
   actions into it, for example two **Run Command**s with **Key down** set to `notify-send one`
   and `notify-send two`.
2. In HubDeck, set two keys to **OpenDeck or StreamController action** (with **OpenDeck** under
   **App**) and pick that key for both (press **Refresh** first).
3. Press one: the first action runs. Press the other: the second runs. Both HubDeck keys show the
   same picture.

## 36. A dial

1. On a dial of the Stream Deck + in OpenDeck (or, without one: in OpenDeck's window, on a dial of
   the deck **HubDeck (Deck Link)**), set **Run Command** with **Dial rotate** `notify-send %d` and
   **Dial down** `notify-send pushed`.
2. In HubDeck, set the round dial to **OpenDeck or StreamController action** (with **OpenDeck**
   under **App**) and pick that dial (under **Already set in OpenDeck**, or under **Deck Link's
   deck in OpenDeck** at the bottom).
3. Turn it one way, then the other, and push it. The number should follow the turns (negative
   the other way), and a push should notify `pushed`. Note how the picture looks on HubDeck's
   round dial.

## 37. A key that would press itself

1. In OpenDeck's window, choose the deck **HubDeck (Deck Link)** at the top left. It shows what
   you picked so far. Drag **HubDeck action** onto a free key of it and pick, under **Already set
   in HubDeck** (press **Refresh**), the HubDeck key of step 33.
2. In HubDeck, set a key to **OpenDeck or StreamController action** (with **OpenDeck** under
   **App**), open **Deck Link's deck in OpenDeck** at the bottom of its settings, and pick that
   **HubDeck action**.
3. Press that HubDeck key twice. Nothing should run, and Deck Link's log in OpenDeck has one line
   (not two) ending in `which would press this deck again; not run.`
4. While OpenDeck's window shows the deck **HubDeck (Deck Link)**, the settings of a picked action
   do not show in HubDeck: the page says that OpenDeck's own window has them open. Choose the
   Stream Deck in OpenDeck's window again and press **Refresh** in HubDeck: they show.
5. In OpenDeck's window, delete that **HubDeck action** from the deck **HubDeck (Deck Link)**
   (right-click, **Delete**). The HubDeck key should show **Pick again**, and its settings say
   that OpenDeck has no action there any more.

## 38. One side offline

1. Quit OpenDeck from its tray icon. HubDeck's keys set to OpenDeck actions should show the
   plugin's icon with **No OpenDeck**. Press one three times: HubDeck's log has one line ending
   in `the settings page of the control says what is missing.`, not three.
2. Click one of them in HubDeck: the top of its settings says `OpenDeck is not running. Start it,
   then press Refresh.`, and **Runs** still names what was picked.
3. Start OpenDeck. Within a few seconds, without a press, HubDeck's keys show OpenDeck's pictures
   again, and the page says `Linked to OpenDeck`.
4. Quit HubDeck. Deck Link's log in OpenDeck says
   `the link to HubDeck's Deck Link plugin closed; trying again.`, then one line ending in
   `is HubDeck running?`, not more while you wait.
5. Start HubDeck. Deck Link's log in OpenDeck says `linked to HubDeck's Deck Link plugin`, and
   HubDeck's keys show OpenDeck's pictures without a press.
6. Quit both. Start OpenDeck first, then HubDeck, and once more the other way round: each time
   the pictures should be there within a few seconds.
7. In HubDeck, give a key a hold action (**+ Add a hold action**, then **OpenDeck or
   StreamController action**) and pick something of OpenDeck's. Quit OpenDeck and hold that key:
   HubDeck's dial says **No OpenDeck** for a moment. A knob set to an OpenDeck action says it when
   it's pressed. Start OpenDeck again.
8. Leave a control's settings open in HubDeck and stop Deck Link's plugin:

   ```bash
   kill "$(grep -o '"pid": [0-9]*' ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/status.json | grep -o '[0-9]*$')"
   ```

   HubDeck starts it again after a few seconds. Within about 25 seconds the page says **Linked to
   OpenDeck** again, and a pick works without closing the page.

## 39. The settings page's width, and the keyboard

1. With a control set to **OpenDeck or StreamController action** selected, make HubDeck's window
   narrow (under about 1180 wide, HubDeck's panel gets narrower) and wide, once with each app
   chosen under **App**. Nothing should overlap or run off the side, and the page should not
   scroll sideways. **What Deck Link checks** says how wide the page is at
   each.
2. Press Tab through the page: **Find**, **Refresh**, the two tabs, the list. A list is one stop:
   the arrow keys, Home and End move in it, Enter or Space picks, and the frame stays on the row you
   picked. One more Tab leaves the list.

## 40. HubDeck changes its profile while a Stream Deck key holds one of its controls

This needs a second profile in HubDeck.

1. In OpenDeck, put **HubDeck action** on a Stream Deck key and pick, under **Already set in
   HubDeck** (press **Refresh**), the HubDeck key of step 33, which notifies `down` and `up`.
2. In HubDeck, choose a profile other than the one with that key.
3. Hold the Stream Deck key: `down` is notified. While you hold it, choose the key's own profile in
   HubDeck. Let go: `up` is notified.
4. Press the Stream Deck key again: `down` and `up` come again.
5. The other way round: with the key's own profile shown, hold the Stream Deck key and choose the
   other profile. `up` comes at the latest when you let go.

The same works from a **HubDeck action** in StreamController.

## 41. A second profile on Deck Link's deck in OpenDeck

1. In HubDeck, have two keys that run an OpenDeck action (those of steps 33 and 34 will do).
2. In OpenDeck's window, choose the deck **HubDeck (Deck Link)** at the top left. In the list of
   profiles under it, choose **Edit...**, type `Second` and press **Create**. Put **Run Command** on
   the first key of that profile, with **Key down** `notify-send second`.
3. In HubDeck, pick an OpenDeck action for two more keys. **Runs** says for each that it does not
   run yet, because it is on the profile "Default" and OpenDeck shows "Second". (OpenDeck's window
   goes back to your Stream Deck after a pick. That is expected.)
4. Press the four HubDeck keys: each shows a warning sign for a moment and nothing runs. **Runs**
   says which profile to choose.
5. In OpenDeck, choose the deck **HubDeck (Deck Link)** and its profile **Default** again, and wait
   a second. The four HubDeck keys run their own actions.
6. Choose `Second` once more: your **Run Command** is still there. Then choose **Default** and leave
   it so.

## 42. A key changed in OpenDeck just before the pick

1. In OpenDeck, put **Run Command** on a free key of the Stream Deck and type `notify-send fresh`
   into **Key down**.
2. At once, choose the deck **HubDeck (Deck Link)** in OpenDeck's window, which closes the settings
   of that key. In HubDeck, press **Refresh** and pick that key for a HubDeck key.
3. Press the HubDeck key: `fresh` is notified.
4. In OpenDeck, click the Stream Deck's key again and change the command to `notify-send fresher`.
   At once, press **Update from the original** in HubDeck: a line under **Runs** says that
   OpenDeck's own window has the settings of that key open. Wait half a minute and press it again:
   the HubDeck key notifies `fresher`.

## 43. Collect the logs

Turn the debug lines off again:

```bash
rm ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin/debug.txt
```

```bash
rm ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/debug.txt
```

```bash
rm ~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink/debug.txt
```

Collect Deck Link's lines of StreamController's log:

```bash
grep "Deck Link" ~/.var/app/com.core447.StreamController/data/logs/logs.log > ~/deck-link-streamcontroller.log
```

the OpenDeck plugin's log, if you tested OpenDeck:

```bash
cp ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log ~/deck-link-test.log
```

and the HubDeck plugin's lines of HubDeck's log:

```bash
grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log > ~/deck-link-hubdeck.log
```

Keep them with your notes. If something didn't work, also copy what **What Deck Link checks**
says in the settings of the control that didn't work, and the output of step 4.

The logs contain control ids, profile ids, page names, the names and positions of OpenDeck and
StreamController actions, and HubDeck's messages; never HubDeck's token or a link token.
OpenDeck starts a new log each time it starts, so copy it before restarting OpenDeck;
StreamController starts a new log every 3 days and keeps the old ones beside it (`logs.*.log`).
