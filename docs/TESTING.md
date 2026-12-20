# Trying Deck Link with real decks

Deck Link 0.4.1. Version 0.3.0 passed the owner's test with a real Stream Deck in OpenDeck and a
real HubDeck (MasterHUB) on 2026-12-19. Since 0.4.0 there is StreamController, in both
directions; it has run only from source, with stand-in decks, against a HubDeck test copy (see
the README's "Tested on"). StreamController's Flatpak has not run at all. New in 0.4.1: the
settings of a **HubDeck action** in StreamController are laid out anew, every kind of setting of
a HubDeck action has a field of its own in both apps, and all three plugins say so when
HubDeck's `run` switch is off.

- Steps 1 to 17 try StreamController: a StreamController key running HubDeck (steps 5 to 9),
  HubDeck's controls running StreamController's actions (steps 10 to 16), and both apps with
  HubDeck at once (step 17).
- Steps 18 to 39 are the OpenDeck steps that 0.3.0 passed. After updating, steps 18, 20, 22, 26,
  31, 32 and 38 are enough to see that OpenDeck still works and has what is new; the rest only if
  something looks wrong.
- Step 40 says what to send back.

Each step says what should happen; note anything that doesn't.

**Before the first press, HubDeck's `run` switch must be on** (step 1). A fresh HubDeck has it
off, and then no key of OpenDeck or StreamController runs anything in HubDeck.

Steps 8 and 13 need a Stream Deck + (a deck with dials). With a Stream Deck XL or MK.2, skip step
8 and do step 13 with HubDeck's dial or a knob as its item 3 says.

Coming from 0.4.0: the plugins are in new folders of the repository (`for-opendeck`,
`for-hubdeck`, `for-streamcontroller`), so step 2's copy commands changed. The folders they copy
are named as before and go over the installed ones; nothing has to be deleted and no key has to
be set again.

The commands are for StreamController's Flatpak (`com.core447.StreamController`). Run from
source, StreamController keeps its data in the same folder,
`~/.var/app/com.core447.StreamController/data/`, unless it was started with `--data`; quit and
start it as you usually do instead of `flatpak kill` and `flatpak run`, and skip step 4.

## If the Stream Deck's keys stop answering in StreamController

Reported by the owner with a real Stream Deck XL. The owner saw it with Deck Link's plugin
taken out too, so it is StreamController's own; it has not happened with a stand-in deck, and
StreamController's log has no line about it. What tells is how far a press gets. So, **while the
keys are dead and before StreamController is quit**:

```bash
F=~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink; touch $F/threads.txt; sleep 12; cat $F/threads-listing.txt
```

**During the 12 seconds, hold the keys that do not answer down for about a second each, one
after another** (start with the one you tried last). The plugin watches for 8 seconds how far
each press gets, then writes the listing.

What should happen: text that starts with `Deck Link: what each thread is doing` and the time,
then `Press watch: 8 s`, a few lines on how to read it, and for your Stream Deck a part named
`press watch` with three numbered layers and `what a press of each key would run now`. Send all
of it. If the text only says that the press watch runs until a time, it was read too early:
run `cat` on the file again a few seconds later.

If `cat` says there is no such file, the plugin did not answer. This shows whether the copy that
has the listing is installed (it should print the file's name) and the plugin's last lines:

```bash
F=~/.var/app/com.core447.StreamController/data; ls $F/plugins/io_github_catjak_decklink/decklink/threads.py; grep "Deck Link" $F/logs/logs.log | tail -n 5
```

## 1. Check what is needed

**One Stream Deck, one app.** While StreamController runs it holds your Stream Decks, and
OpenDeck does not list them (it then shows only **HubDeck (Deck Link)**). Before the OpenDeck
steps (18 and later), quit StreamController from its own menu: closing its window is not enough,
and killing it leaves the deck without a driver. If OpenDeck still does not show a deck, the
README's "One Stream Deck, one app" has the commands that hand it back.

StreamController must be 1.5.0-beta.16 or later:

```bash
flatpak info com.core447.StreamController
```

The line `Version:` should say `1.5.0-beta.16` (or later). Run from source:

```bash
git -C ~/StreamController describe --tags
```

(with the folder of your copy of StreamController). If it is older, StreamController turns Deck
Link's plugin off at step 3: its log says `Plugin io_github_catjak_decklink is not compatible with
this version of StreamController. Please update StreamController! ... Disabling plugin.`, and under
it `Deck Link: StreamController ... turned Deck Link 0.4.1 off: Deck Link needs StreamController
1.5.0-beta.16 or later.`; a notification says a plugin has been disabled; keys with a **HubDeck
action** show **Install missing plugin** in StreamController's window (don't press the bin beside
it: it deletes the action); HubDeck's page says **StreamController: too old for Deck Link**. Then
update it:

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

If it answers `{"ok":true}`, this HubDeck has no `run`: install a build of `feature/run-action`
(HubDeck 0.2.8) first.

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

Copy the HubDeck plugin again (0.4.0 or later is needed for StreamController; 0.4.1 has the note
about the `run` switch):

```bash
mkdir -p ~/.local/share/dev.hubdeck.app/plugins
```

```bash
cp -r ~/deck-link/for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin ~/.local/share/dev.hubdeck.app/plugins/
```

If you use OpenDeck too, copy its plugin again (the HubDeck plugin links only with an OpenDeck
plugin 0.4.0 or later; keep the three at one version):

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
StreamController and start it again:

```bash
flatpak kill com.core447.StreamController
```

```bash
flatpak run com.core447.StreamController
```

## 3. Check that StreamController loaded the plugin

```bash
grep "Deck Link" ~/.var/app/com.core447.StreamController/data/logs/logs.log | tail -n 20
```

It should show, from this start:

- `Deck Link: Deck Link 0.4.1 loaded (StreamController 1.5.0-beta.16).`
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

## 4. The Flatpak's sandbox

These settle what was only read in StreamController's source. Each should answer as said; if one
doesn't, note what it printed.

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

Note how the picture looks on the real key, and whether anything of the settings is cut off or
hard to find at the size your StreamController window has.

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
8. **Volume**: **Step** is a number field with arrows that keeps to HubDeck's range.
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
    40 has the commands that collect them; `grep` them for it). **Clear** takes it away again.
    With **From** on **The weather**, **Place** is typed as `Name|latitude|longitude`.

## 7. Push to talk

1. Put **HubDeck action** on a key, pick **Microphone mute** under **Any HubDeck action**, and set
   **Press** to **Push to talk (hold to speak)**.
2. Hold the key: the microphone should be on while you hold it, and off when you let go.

## 8. A dial (Stream Deck + only)

1. In StreamController's window, click a dial, **Add Action**, **HubDeck action**.
2. Pick **Volume** under **Any HubDeck action** (or a dial of a HubDeck profile).
3. Turn the dial: the computer's volume should change. Push it: it should do what a push of
   that dial does in HubDeck. The dial's part of the screen shows HubDeck's picture.

## 9. HubDeck's `run` switched off, and HubDeck stopped and started again

1. With the settings of the key of step 5 open in StreamController's window: in HubDeck, open
   **Settings > Plugins** and, under **Advanced**, switch **"Let other programs run your controls
   and actions"** off.
2. Press the key of step 5 three times. It should show a warning sign each time and HubDeck
   should not turn its page. The log has one line about it, not three: `HubDeck takes no
   presses: HubDeck's switch "Let other programs run your controls and actions" is off. ...`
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

1. In HubDeck, click a key, press **Change**, and pick **OpenDeck or StreamController action** in
   the group **Deck Link** (it was called **OpenDeck action** in 0.3.0).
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

## 15. One side away

1. Quit StreamController (`flatpak kill com.core447.StreamController`). HubDeck's keys set to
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

## 18. OpenDeck: check what is needed

From here on, the steps are OpenDeck's. 0.3.0 passed them; after the update to 0.4.1, steps 18, 20,
22, 26, 31, 32 and 38 are enough to see that OpenDeck still works with HubDeck and has what is
new. The paths are for OpenDeck
installed natively. With OpenDeck from Flathub, use
`~/.var/app/me.amankhanna.opendeck/config/opendeck/` for `~/.config/opendeck/` and
`~/.var/app/me.amankhanna.opendeck/data/opendeck/` for `~/.local/share/opendeck/`.

Node must be 22 or later:

```bash
node --version
```

HubDeck must be running and be a build with `run`. This asks it to run nothing:

```bash
curl -s -X POST -H "Authorization: Bearer $(cat ~/.local/share/dev.hubdeck.app/api-token)" -d '{}' "http://127.0.0.1:$(cat ~/.local/share/dev.hubdeck.app/api-http-port)/api/run"
```

It should answer `{"error":"give a control (a binding stored in a profile) or an action"}`. If it
answers that `run` is switched off, switch it on as in step 1 (HubDeck's **Settings > Plugins**,
under **Advanced**, **"Let other programs run your controls and actions"**). If it answers
`{"ok":true}`, this HubDeck has no `run`: install a build of `feature/run-action` (HubDeck 0.2.8)
first.

Note OpenDeck's version: **Settings** in OpenDeck shows it.

## 19. OpenDeck: install the plugin

Get Deck Link (or pull, if you have it already):

```bash
git clone https://github.com/CatJak/deck-link ~/deck-link
```

Copy the plugin into OpenDeck's plugins folder:

```bash
cp -r ~/deck-link/for-opendeck/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/
```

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

The first line should be `Deck Link 0.4.1 starting (Node v22...`. In OpenDeck, the list on the
right should have a group **Deck Link** with **HubDeck action**. While HubDeck's Deck Link plugin
is not installed (step 2 and step 31 install it), the log also says so once (or that HubDeck
still has Deck Link 0.2's plugin): that is expected.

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

Note how the picture looks on the real key: HubDeck draws it at 72 x 72 and OpenDeck scales it.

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

## 24. A dial (Stream Deck + only)

1. Drag **HubDeck action** onto a dial and click it.
2. Pick **Volume** under **Any HubDeck action** (or a dial of a HubDeck profile).
3. Turn the dial: the computer's volume should change. Push it: it should do what a push of
   that dial does in HubDeck.

## 25. Something HubDeck refuses

1. On a key, pick a timer (**Timer**) bound in a profile that HubDeck is *not* showing. The list
   marks every timer, clock and pomodoro "only on HubDeck's deck".
2. Press it. The key should show OpenDeck's alert for a moment, and the log a line ending in
   HubDeck's reason (`core.timer shows on its own control: ...`).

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
2. Start OpenDeck. The Deck Link keys show the plugin's icon with a short title.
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

Make OpenDeck's window narrow and wide, and look at a key's settings: nothing should overlap or
run off the side, and the list should fit the panel. Try **Find** with a word of a control's
label.

## 31. OpenDeck: install the HubDeck plugin

From here on, HubDeck's controls run OpenDeck's actions. OpenDeck's Deck Link plugin must be the
one of this version (step 19 copied it; its log's first line says `Deck Link 0.4.1 starting`).

If Deck Link 0.2's HubDeck plugin is installed, delete it first. This version does not use it:

```bash
rm -r ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.hubdeckPlugin
```

Copy Deck Link's HubDeck plugin into HubDeck's plugins folder, and turn on its debug lines too:

```bash
mkdir -p ~/.local/share/dev.hubdeck.app/plugins
```

```bash
cp -r ~/deck-link/for-hubdeck/io.github.catjak.decklink.for-hubdeck.sdPlugin ~/.local/share/dev.hubdeck.app/plugins/
```

```bash
touch ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/debug.txt
```

Quit HubDeck and start it again. Then:

```bash
grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 8
```

It should show `Stream Deck plugin io.github.catjak.decklink.for-hubdeck 0.4.1 started`,
`plugin io.github.catjak.decklink.for-hubdeck connected`, then
`plugin io.github.catjak.decklink.for-hubdeck: Deck Link 0.4.1 started (Node v22...)`, and, as
OpenDeck is running, `OpenDeck's Deck Link plugin linked.` a few seconds later. A line about
`Deck Link 0.2's HubDeck plugin is still installed` means the old folder is still there.

OpenDeck needs no restart if it runs the 0.4.1 plugin already. Its Deck Link log (the terminal of
step 20) should say, within a few seconds: `HubDeck's Deck Link plugin found in ...`,
`added the deck "HubDeck (Deck Link)" to OpenDeck (3 x 8 keys, 4 dials, id vd-hubdeck).` and
`linked to HubDeck's Deck Link plugin`.

## 32. The settings page in HubDeck

1. In HubDeck, click a key, press **Change**, and pick **OpenDeck or StreamController action** in
   the group **Deck Link**. If the old plugin was installed, the group must no longer have
   **OpenDeck key** and **OpenDeck dial**.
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
2. In HubDeck, in the settings of the key of step 32, press **Refresh** and pick that key under
   **Already set in OpenDeck**.
3. **Runs** should show its title, **Run Command**, a line with its commands, **A copy of Key ...
   of ...**, and OpenDeck's picture. The HubDeck key should show the same picture.
4. Under the lists, **Run Command: its settings** should show the two commands, as in OpenDeck.
5. Hold the HubDeck key for a few seconds: `down` should be notified at the push and `up` when
   you let go. HubDeck's log (the command of step 31) has one line
   `first press went through to OpenDeck`, however often you press.
6. Press the same key on the Stream Deck: it still works by itself.

Note how OpenDeck's picture looks on HubDeck's key: OpenDeck draws it at 144 x 144 and HubDeck
scales it to its key.

## 34. An action that is on no Stream Deck key

1. In HubDeck, set another key to **OpenDeck or StreamController action**, choose **OpenDeck**
   under **App**, and pick **Run Command** under **Any OpenDeck action**. One click should do:
   **Runs** says **Made for HubDeck by Deck Link.**
2. Under the lists, type `notify-send made-in-hubdeck` into **Key down**. You should not have to
   open OpenDeck's window.
3. Press the HubDeck key: the notification should come.
4. Do the same with an action of another OpenDeck plugin you use. Note whether its settings page
   is usable in HubDeck's panel.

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

## 38. One side away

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

## 39. The settings page's width, and the keyboard

1. With a control set to **OpenDeck or StreamController action** selected, make HubDeck's window
   narrow (under about 1180 wide, HubDeck's panel gets narrower) and wide, once with each app
   chosen under **App**. Nothing should overlap or run off the side, and the page should not
   scroll sideways. **What Deck Link checks** says how wide the page is at
   each.
2. Press Tab through the page: **Find**, **Refresh**, the two tabs, the list. In the list, Tab
   moves from row to row and Enter or Space picks.

## 40. Send back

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

Send your notes with Deck Link's lines of StreamController's log:

```bash
grep "Deck Link" ~/.var/app/com.core447.StreamController/data/logs/logs.log > ~/deck-link-streamcontroller.log
```

the OpenDeck plugin's log of the test, if you tried OpenDeck:

```bash
cp ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log ~/deck-link-test.log
```

and the HubDeck plugin's lines of HubDeck's log:

```bash
grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log > ~/deck-link-hubdeck.log
```

If something did not work, also copy what **What Deck Link checks** says in the settings of the
control that did not work, and the output of step 4.

The logs hold control ids, profile ids, page names, the names and places of OpenDeck's and
StreamController's actions and HubDeck's messages, never HubDeck's token or a link's token.
OpenDeck starts a new log each time it starts, so copy it before restarting OpenDeck;
StreamController starts a new log every 3 days and keeps the old ones beside it (`logs.*.log`).
