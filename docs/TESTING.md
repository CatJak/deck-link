# Trying Deck Link with a real Stream Deck

These are the steps for the first try on a real deck. Deck Link has so far only run against
OpenDeck with a stand-in deck (see the README's "Tested on"). Each step says what should happen;
note anything that doesn't, and send the plugin's log with your notes (step 14).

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
answers `{"ok":true}`, this HubDeck has no `run`: install a build of `personal/multi-hub-linux`
or `feature/run-action` first.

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

The first line should be `Deck Link 0.1.0 starting (Node v22...`. In OpenDeck, the list on the
right should have a group **Deck Link** with **HubDeck action**.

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

## 14. Send back

Turn the debug lines off again:

```bash
rm ~/.config/opendeck/plugins/io.github.catjak.decklink.sdPlugin/debug.txt
```

Send your notes with the plugin's log of the test:

```bash
cp ~/.local/share/opendeck/logs/plugins/io.github.catjak.decklink.sdPlugin.log ~/deck-link-test.log
```

The log holds control ids, profile ids and HubDeck's messages, never HubDeck's token. OpenDeck
starts a new log each time it starts, so copy it before restarting OpenDeck.
