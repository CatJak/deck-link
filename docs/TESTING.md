# Trying Deck Link with real decks

These are the steps for trying Deck Link on real decks. Steps 1 to 13 try a Stream Deck key in
OpenDeck running HubDeck's actions. Steps 14 to 22 try the other way: HubDeck's own controls, on
HubDeck's deck, running OpenDeck's actions. Deck Link 0.3.0 has so far only run against stand-ins,
OpenDeck with a stand-in deck, and a HubDeck test copy (see the README's "Tested on"). Each step
says what should happen; note anything that doesn't, and send the logs with your notes (step 23).

The paths are for OpenDeck installed natively. With OpenDeck from Flathub, use
`~/.var/app/me.amankhanna.opendeck/config/opendeck/` for `~/.config/opendeck/` and
`~/.var/app/me.amankhanna.opendeck/data/opendeck/` for `~/.local/share/opendeck/`.

## 1. Check what is needed

Node must be 22 or later:

```bash
node --version
```

HubDeck must be running and be a build with `run`. This asks it to run nothing:

```bash
curl -s -X POST -H "Authorization: Bearer $(cat ~/.local/share/dev.hubdeck.app/api-token)" -d '{}' "http://127.0.0.1:$(cat ~/.local/share/dev.hubdeck.app/api-http-port)/api/run"
```

It should answer `{"error":"give a control (a binding stored in a profile) or an action"}`. If it
answers `{"ok":true}`, this HubDeck has no `run`: install a build of `feature/run-action` (HubDeck
0.2.8) first.

Note OpenDeck's version: **Settings** in OpenDeck shows it.

## 2. Install the plugin

Get Deck Link (or pull, if you have it already):

```bash
git clone https://github.com/CatJak/deck-link ~/deck-link
```

Copy the plugin into OpenDeck's plugins folder:

```bash
cp -r ~/deck-link/io.github.catjak.decklink.sdPlugin ~/.config/opendeck/plugins/
```

Turn on the plugin's debug lines for this test (an empty file named `debug.txt` in its folder):

```bash
touch ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin/debug.txt
```

Quit OpenDeck from its tray icon (**Quit**; closing the window may only hide it) and start it
again.

## 3. Check that the plugin started

```bash
head -n 5 ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
```

The first line should be `Deck Link 0.3.0 starting (Node v22...`. In OpenDeck, the list on the
right should have a group **Deck Link** with **HubDeck action**. Until step 14 the log also says
once that HubDeck's Deck Link plugin is not installed (or that HubDeck still has Deck Link 0.2's
plugin): that is expected.

Keep the log open in a second terminal for the next steps:

```bash
tail -f ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log
```

## 4. A control already set in HubDeck

1. Drag **HubDeck action** onto a key of the Stream Deck in OpenDeck.
2. Click that key. Its settings show below the deck. The top should not show a red message.
3. On **Already set in HubDeck**, pick a key of the profile HubDeck shows that goes to a page
   (its action is **Go to page**).
4. The key on the Stream Deck should now show the same picture as that key in HubDeck.
5. Press it. HubDeck's deck should turn to that page. The log shows two `run` lines, `down` and
   `up`.

Note how the picture looks on the real key: HubDeck draws it at 72 x 72 and OpenDeck scales it.

## 5. Any HubDeck action

1. Put **HubDeck action** on another key and click it.
2. On **Any HubDeck action**, type `multimedia` in **Find** and pick **Multimedia**.
3. Under **Multimedia: its settings**, leave **Command** on **Play / pause**.
4. Start some music, then press the key. The music should pause; press again to play.

## 6. Push to talk

1. Put **HubDeck action** on a key, pick **Microphone mute** under **Any HubDeck action**, and set
   **Press** to **Push to talk (hold to speak)**.
2. Hold the key: the microphone should be on while you hold it, and off when you let go.

## 7. A dial (Stream Deck + only)

1. Drag **HubDeck action** onto a dial and click it.
2. Pick **Volume** under **Any HubDeck action** (or a dial of a HubDeck profile).
3. Turn the dial: the computer's volume should change. Push it: it should do what a push of
   that dial does in HubDeck.

## 8. Something HubDeck refuses

1. On a key, pick a timer (**Timer**) bound in a profile that HubDeck is *not* showing. The list
   marks every timer, clock and pomodoro "only on HubDeck's deck".
2. Press it. The key should show OpenDeck's alert for a moment, and the log a line ending in
   HubDeck's reason (`core.timer shows on its own control: ...`).

## 9. HubDeck stopped and started again

1. Quit HubDeck.
2. Press a Deck Link key. It should show the alert; the log says `HubDeck is not running` once,
   not at every press.
3. Click the key: its settings say "HubDeck is not running".
4. Start HubDeck.
5. Press the key: it should work, with no alert, and the log says `HubDeck answers again`.
   Press **Refresh** in its settings: the lists come back.

## 10. OpenDeck before HubDeck (as at login)

1. Quit HubDeck and OpenDeck.
2. Start OpenDeck. The Deck Link keys show the plugin's icon with a short title.
3. Start HubDeck. Within about 15 seconds, without a press, the keys should show HubDeck's
   pictures again.

## 11. In a Multi Action

1. Drag OpenDeck's **Multi Action** onto a key, and put **HubDeck action** inside it, set to the
   page key of step 4.
2. Press the key. HubDeck should turn the page, as in step 4.

## 12. A control changed in HubDeck

1. In HubDeck, change the label or icon of the control picked in step 4.
2. Click the Deck Link key in OpenDeck and press **Refresh**. The key's picture should change.
3. Press it: it runs what the control does now.

## 13. The settings page itself

Make OpenDeck's window narrow and wide, and look at a key's settings: nothing should overlap or
run off the side, and the list should fit the panel. Try **Find** with a word of a control's
label.

## 14. Install the HubDeck plugin

From here on, HubDeck's controls run OpenDeck's actions. OpenDeck's Deck Link plugin must be the
one of this version (step 2 copied it; its log's first line says `Deck Link 0.3.0 starting`).

If Deck Link 0.2's HubDeck plugin is installed, delete it first. This version does not use it:

```bash
rm -r ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.hubdeckPlugin
```

Copy Deck Link's HubDeck plugin into HubDeck's plugins folder, and turn on its debug lines too:

```bash
mkdir -p ~/.local/share/dev.hubdeck.app/plugins
```

```bash
cp -r ~/deck-link/io.github.catjak.decklink.for-hubdeck.sdPlugin ~/.local/share/dev.hubdeck.app/plugins/
```

```bash
touch ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/debug.txt
```

Quit HubDeck and start it again. Then:

```bash
grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 8
```

It should show `Stream Deck plugin io.github.catjak.decklink.for-hubdeck 0.3.0 started`,
`plugin io.github.catjak.decklink.for-hubdeck connected`, then
`plugin io.github.catjak.decklink.for-hubdeck: Deck Link 0.3.0 started (Node v22...)`, and, as
OpenDeck is running, `OpenDeck's Deck Link plugin linked.` a few seconds later. A line about
`Deck Link 0.2's HubDeck plugin is still installed` means the old folder is still there.

OpenDeck needs no restart if it runs the 0.3.0 plugin already. Its Deck Link log (the terminal of
step 3) should say, within a few seconds: `HubDeck's Deck Link plugin found in ...`,
`added the deck "HubDeck (Deck Link)" to OpenDeck (3 x 8 keys, 4 dials, id vd-hubdeck).` and
`linked to HubDeck's Deck Link plugin`.

## 15. The settings page in HubDeck

1. In HubDeck, click a key, press **Change**, and pick **OpenDeck action** in the group **Deck
   Link**. If the old plugin was installed, the group must no longer have **OpenDeck key** and
   **OpenDeck dial**.
2. The key's settings show in HubDeck's panel on the right. The top should say
   `Linked to OpenDeck` with OpenDeck's version, in green.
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

## 16. A key already set in OpenDeck, held from HubDeck

1. On the Stream Deck in OpenDeck, set a key to **Run Command** (group **OpenDeck**) with **Key
   down** `notify-send down` and **Key up** `notify-send up`, if there is none yet.
2. In HubDeck, in the settings of the key of step 15, press **Refresh** and pick that key under
   **Already set in OpenDeck**.
3. **Runs** should show its title, **Run Command**, a line with its commands, **A copy of Key ...
   of ...**, and OpenDeck's picture. The HubDeck key should show the same picture.
4. Under the lists, **Run Command: its settings** should show the two commands, as in OpenDeck.
5. Hold the HubDeck key for a few seconds: `down` should be notified at the push and `up` when
   you let go. HubDeck's log (the command of step 14) has one line
   `first press went through to OpenDeck`, however often you press.
6. Press the same key on the Stream Deck: it still works by itself.

Note how OpenDeck's picture looks on HubDeck's key: OpenDeck draws it at 144 x 144 and HubDeck
scales it to its key.

## 17. An action that is on no Stream Deck key

1. In HubDeck, set another key to **OpenDeck action** and pick **Run Command** under **Any
   OpenDeck action**. One click should do: **Runs** says **Made for HubDeck by Deck Link.**
2. Under the lists, type `notify-send made-in-hubdeck` into **Key down**. You should not have to
   open OpenDeck's window.
3. Press the HubDeck key: the notification should come.
4. Do the same with an action of another OpenDeck plugin you use. Note whether its settings page
   is usable in HubDeck's panel.

## 18. A Toggle Action, and two HubDeck keys on one key

1. On the Stream Deck in OpenDeck, drag **Toggle Action** onto a key. Click it and drag two
   actions into it, for example two **Run Command**s with **Key down** set to `notify-send one`
   and `notify-send two`.
2. In HubDeck, set two keys to **OpenDeck action** and pick that key for both (press **Refresh**
   first).
3. Press one: the first action runs. Press the other: the second runs. Both HubDeck keys show the
   same picture.

## 19. A dial

1. On a dial of the Stream Deck + in OpenDeck (or, without one: in OpenDeck's window, on a dial of
   the deck **HubDeck (Deck Link)**), set **Run Command** with **Dial rotate** `notify-send %d` and
   **Dial down** `notify-send pushed`.
2. In HubDeck, set the round dial to **OpenDeck action** and pick that dial (under **Already set
   in OpenDeck**, or under **Deck Link's deck in OpenDeck** at the bottom).
3. Turn it one way, then the other, and push it. The number should follow the turns (negative
   the other way), and a push should notify `pushed`. Note how the picture looks on HubDeck's
   round dial.

## 20. A key that would press itself

1. In OpenDeck's window, choose the deck **HubDeck (Deck Link)** at the top left. It shows what
   you picked so far. Drag **HubDeck action** onto a free key of it and pick, under **Already set
   in HubDeck** (press **Refresh**), the HubDeck key of step 16.
2. In HubDeck, set a key to **OpenDeck action**, open **Deck Link's deck in OpenDeck** at the
   bottom of its settings, and pick that **HubDeck action**.
3. Press that HubDeck key twice. Nothing should run, and Deck Link's log in OpenDeck has one line
   (not two) ending in `which would press this deck again; not run.`
4. While OpenDeck's window shows the deck **HubDeck (Deck Link)**, the settings of a picked action
   do not show in HubDeck: the page says that OpenDeck's own window has them open. Choose the
   Stream Deck in OpenDeck's window again and press **Refresh** in HubDeck: they show.
5. In OpenDeck's window, delete that **HubDeck action** from the deck **HubDeck (Deck Link)**
   (right-click, **Delete**). The HubDeck key should show **Pick again**, and its settings say
   that OpenDeck has no action there any more.

## 21. One side away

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

## 22. The settings page's width, and the keyboard

1. With a control set to **OpenDeck action** selected, make HubDeck's window narrow (under about
   1180 wide, HubDeck's panel gets narrower) and wide. Nothing should overlap or run off the side,
   and the page should not scroll sideways. **What Deck Link checks** says how wide the page is at
   each.
2. Press Tab through the page: **Find**, **Refresh**, the two tabs, the list. In the list, Tab
   moves from row to row and Enter or Space picks.

## 23. Send back

Turn the debug lines off again:

```bash
rm ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin/debug.txt
```

```bash
rm ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.for-hubdeck.sdPlugin/debug.txt
```

Send your notes with the OpenDeck plugin's log of the test:

```bash
cp ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log ~/deck-link-test.log
```

and the HubDeck plugin's lines of HubDeck's log:

```bash
grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log > ~/deck-link-hubdeck.log
```

If something did not work, also copy what **What Deck Link checks** says in the settings of the
control that did not work.

The logs hold control ids, profile ids, the names and places of OpenDeck's actions and HubDeck's
messages, never HubDeck's token or the link's token. OpenDeck starts a new log each time it
starts, so copy it before restarting OpenDeck.
