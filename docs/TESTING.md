# Trying Deck Link with real decks

These are the steps for the first try on real decks. Steps 1 to 13 try a Stream Deck key in
OpenDeck running HubDeck's actions. Steps 14 to 20 try the other way: HubDeck's own controls, on
HubDeck's deck, running OpenDeck's actions (they need no Stream Deck). Deck Link has so far only
run against stand-ins, OpenDeck with a stand-in deck, and a HubDeck test copy (see the README's
"Tested on"). Each step says what should happen; note anything that doesn't, and send the logs
with your notes (step 21).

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

The first line should be `Deck Link 0.2.0 starting (Node v22...`. In OpenDeck, the list on the
right should have a group **Deck Link** with **HubDeck action**. Until step 14 the log also says
once that HubDeck's Deck Link plugin is not installed: that is expected.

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

From here on, HubDeck's controls run OpenDeck's actions. Copy Deck Link's HubDeck plugin into
HubDeck's plugins folder, and turn on its debug lines too:

```bash
mkdir -p ~/.local/share/dev.hubdeck.app/plugins
```

```bash
cp -r ~/deck-link/io.github.catjak.decklink.hubdeckPlugin ~/.local/share/dev.hubdeck.app/plugins/
```

```bash
touch ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.hubdeckPlugin/debug.txt
```

Quit HubDeck and start it again. Then:

```bash
grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log | tail -n 5
```

It should show `plugin io.github.catjak.decklink 0.2.0 started`, then
`plugin io.github.catjak.decklink: Deck Link 0.2.0 started (Node v22...)`, and, as OpenDeck is
running, `OpenDeck's Deck Link plugin linked.` a few seconds later.

OpenDeck needs no restart. Its Deck Link log (the terminal of step 3) should say, within a few
seconds: `HubDeck's Deck Link plugin found in ...`, `added the deck "HubDeck (Deck Link)" to
OpenDeck (3 x 8 keys, 4 dials, id vd-hubdeck).` and `linked to HubDeck's Deck Link plugin`.

## 15. A key held from HubDeck

1. In OpenDeck's window, open the list of decks at the top left. **HubDeck (Deck Link)** should
   be there besides the Stream Deck. Choose it: it should show 3 rows of 8 keys and a row of 4
   dials, without scrolling.
2. Drag **Run Command** (group **OpenDeck**) onto its first key. In its settings, set **Key down**
   to `echo down` and **Key up** to `echo up`, and tick **Show on key**.
3. In HubDeck, set a key to **OpenDeck key** (group **Deck Link**) and leave it on **Key 1: row 1,
   column 1**.
4. The HubDeck key should show OpenDeck's picture of that key: Run Command's icon.
5. Hold the HubDeck key for a few seconds. Its title should be `down` while you hold it, and `up`
   once you let go, on HubDeck's key and on OpenDeck's key alike.

Note how OpenDeck's picture looks on HubDeck's key: OpenDeck draws it at 144 x 144 and HubDeck
scales it to its key.

## 16. A Toggle Action, and two HubDeck keys on one key

1. In OpenDeck, drag **Toggle Action** onto the deck's second key. Click it and drag two actions
   into it, for example two **Run Command**s with **Key down** set to `notify-send one` and
   `notify-send two`.
2. Right-click the key and pick **Edit**. Set **Text** to `One` for **State 1** and to `Two` for
   **State 2**.
3. In HubDeck, set two keys to **OpenDeck key**, both on **Key 2: row 1, column 2**. Both should
   show `One`.
4. Press one: the first action runs, and both HubDeck keys should show `Two`. Press the other: the
   second runs, and both show `One` again.

## 17. A dial

1. In OpenDeck, drag **Run Command** onto the deck's first dial. Set **Dial rotate** to `echo %d`,
   **Dial down** to `echo pushed`, and tick **Show on key**.
2. In HubDeck, set the round dial to **OpenDeck dial** on **Dial 1**. It should show OpenDeck's
   picture of that dial.
3. Turn it one way, then the other, and push it. The number should follow the turns (negative
   the other way), and a push should show `pushed`. Note how the picture looks on HubDeck's
   round dial.

## 18. A key that would press itself

1. In HubDeck, set a key to **OpenDeck key** on **Key 3: row 1, column 3**.
2. In OpenDeck, put **HubDeck action** on the deck's third key and pick, under **Already set in
   HubDeck**, the HubDeck key you just set.
3. Press the HubDeck key twice. Nothing should run: OpenDeck's key, and the HubDeck key with it,
   show OpenDeck's alert, and Deck Link's log in OpenDeck has one line (not two) ending in
   `is HubDeck's OpenDeck key, which would press this deck again; not run.`
4. Pick something else for that **HubDeck action**, for example **Multimedia** under **Any
   HubDeck action**. Press the HubDeck key: now it runs, as from a Stream Deck key.

## 19. One side away

1. Quit OpenDeck from its tray icon. HubDeck's keys set to OpenDeck keys should show
   `Key 1: no OpenDeck` and so on. Press one three times: HubDeck's log has one line ending in
   `Presses go nowhere until it is.`, not three.
2. Start OpenDeck. Within a few seconds, without a press, HubDeck's keys show OpenDeck's pictures
   again.
3. Quit HubDeck. In OpenDeck, the deck stays, with its keys. Deck Link's log says
   `the link to HubDeck's Deck Link plugin closed; trying again.`, then one line ending in
   `is HubDeck running?`, not more while you wait.
4. Start HubDeck. Deck Link's log says `linked to HubDeck's Deck Link plugin`, and HubDeck's keys
   show OpenDeck's pictures without a press.

## 20. OpenDeck's profiles, and sleep

1. In OpenDeck, with the deck **HubDeck (Deck Link)** chosen, make a second profile for it (the
   profile list under the deck's name, **Edit...**) and switch to it. HubDeck's keys should show
   `Key 1: empty` and so on. Switch back: the pictures come back.
2. If OpenDeck lets decks sleep (**Settings**, the sleep timeout), let it sleep, then press a
   HubDeck key set to an OpenDeck key. Its action should run at that first press.

## 21. Send back

Turn the debug lines off again:

```bash
rm ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin/debug.txt
```

```bash
rm ~/.local/share/dev.hubdeck.app/plugins/io.github.catjak.decklink.hubdeckPlugin/debug.txt
```

Send your notes with the OpenDeck plugin's log of the test:

```bash
cp ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log ~/deck-link-test.log
```

and the HubDeck plugin's lines of HubDeck's log:

```bash
grep "io.github.catjak.decklink" ~/.local/share/dev.hubdeck.app/logs/hubdeck.log > ~/deck-link-hubdeck.log
```

The logs hold control ids, profile ids and HubDeck's messages, never HubDeck's token or the
link's token. OpenDeck starts a new log each time it starts, so copy it before restarting
OpenDeck.
