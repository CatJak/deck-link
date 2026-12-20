# Handoff

State on 2026-12-19 (late evening, the owner's time): Deck Link 0.4.1, on `main`.

**Where it stands, in short:** the Stream Deck XL's keys go dead in StreamController on the
owner's machine. It is not Deck Link: it happens with the plugin removed. Followed down to USB
on the real machine: the deck is awake, StreamController's reader runs, the kernel delivers the
deck's reports, and the report the deck sends when a key is pressed has no key marked. Why the
deck does that while StreamController holds it is not known; drawing keys (adding an action in
StreamController's window) or restarting StreamController brings the keys back for a while.
Deck Link gained a diagnostic on the way (`threads.txt`, with a press watch). Nothing else in
Deck Link changed, and the 0.4.1 OpenDeck settings page has still not been tried by the owner.
**Next session, as the owner decided at the end of this one:** write the pull request that
lets Deck Link work with the main HubDeck project ("writing the PR to have the extension work
on the main project for hubdeck"). That is HubDeck's `run`, on `feature/run-action` of
`github.com/CatJak/hubdeck` (fafc702 when last touched), proposed to
`github.com/Przemotar/hubdeck`; see "HubDeck's side" below for what the branch holds and how it
was checked. To do first there: see whether the main project's `main` has moved since 28acdaf
and whether the branch still applies and passes its checks on top of it; read the main
project's contributing notes and pull request template, if it has them; then draft the title
and text (the earlier draft of the proposal was only in conversation and is not in a file).
The owner's rules hold: nothing about AI in it, the plan first, and the pull request is opened
only when the owner says so. This is the owner asking for the pull request, so the earlier "no
pull requests until everything is done" is met for HubDeck's side; it was not said for Deck
Link's own repository. The owner declined a bug report to StreamController for now, and stopped
the research into the dead keys before it reported. The entries below are in the order found,
newest first.

- **0.3.0 passed the owner's test** on their real MasterHUB and Stream Deck on 2026-12-19. In the
  owner's words: "it passed the test it works great".
- **What happened on the owner's computer on 2026-12-19, and what it was.** After updating and
  trying StreamController, the owner found OpenDeck showing only **HubDeck (Deck Link)** and not
  their Stream Deck XL. Cause, found late: StreamController holds a Stream Deck through libusb,
  which takes it from the kernel's `usbhid` driver that OpenDeck needs. It was then killed
  (`flatpak kill`, advised here, wrongly), which left the XL with `Driver=[none]`; a bind of
  `usbhid` by hand timed out; `authorized` 0 then 1 on the device brought it back (the owner: "I
  now see the deck"). Seen on the owner's machine: `lsusb -t`, OpenDeck's log (no line about any
  Stream Deck, Deck Link loaded without error), its settings (`disableelgato` false). Read in
  source: how each app opens a deck. Before that was found, three wrong guesses cost the owner
  time, and the OpenDeck plugin was put back to 0.4.0 (ce404a9) and then, at the owner's word
  once the cause was known, brought back to 0.4.1 (the commit after it). **Lessons:** nothing
  here ever ran with a real Stream Deck, so two apps wanting one deck never showed up; ask for
  the app's own log and `lsusb -t` before guessing; never advise killing StreamController. The
  README ("One Stream Deck, one app") and `docs/TESTING.md` (steps 1 and 17) now say it.
- **The 0.4.1 page of the OpenDeck plugin has still not run on the owner's computer.** It was
  changed without the owner asking for it (they asked for StreamController's rework: "We were
  not working on this"). Do not change a plugin the owner did not name.
- **"Actions stop working on stream controller after one action is done"** (the owner,
  2026-12-19). What the owner's log and answers showed: a StreamController key with a **HubDeck
  action** ran its push (HubDeck took it), then nothing more arrived, no release, no later
  press, no error line; **every key of the Stream Deck XL was dead** until StreamController was
  started again. Five presses in a row had worked just before; then it stopped at the next one,
  and again after one press with the action alone on a key.
  **Not reproduced here**: with StreamController 1.5.0-beta.16 from source and its stand-in
  Stream Deck XL, 17 presses (quick, held, fast, an action and a control of a profile) all sent
  push and release. So it needs a real deck.
  **A suspect, fixed, not proven to be the cause**: at every press the plugin asked the deck for
  its serial number (`_on_own_deck`), on its own thread, without the deck's lock, at the moment
  StreamController draws the pressed key. On a stand-in deck that is a stored text; on a real
  Stream Deck it is a USB request. The deck library (`StreamDeck`, `_read`) stops listening for
  keys and closes the deck on any transport error, without a log line, which is what the
  owner's log looks like. Now the plugin tells its own deck by its controller's class
  (`HubDeckController`; not by the deck's class, StreamController wraps decks in `RotatedDeck`),
  and the one other place that needs a serial number (`sc_deck.py`, `_serial`) asks each deck
  once, with the deck's lock held, and keeps the answer. A test holds the press path free of
  such requests.
  Checked: `npm test` (40 Python tests now); in StreamController from source with stand-in
  decks, 7 presses sent 7 pushes and 7 releases, no serial request came from a Deck Link thread
  during them, Deck Link's own deck was still told apart, and 9 name lookups asked each of the 3
  decks once. **The owner's Stream Deck XL showed that the stop is not gone** (next entry).
- **The dead keys happen without Deck Link: seen by the owner on their machine.** The owner:
  "basic actions like print text fail until I add a new action to the deck and this is with
  hubdeck not even started", and then, after moving Deck Link's plugin out of StreamController's
  plugins folder and starting StreamController again: "with the plugin not installled it is
  doing the same thing". So this symptom (the XL on page 'First' with its pictures, a press of
  Write Text does nothing until an action is added to the deck in StreamController's window) is
  StreamController's or its own plugins', not Deck Link's. `flatpak history`: StreamController
  was **installed** (not updated) on 2026-12-19 at 01:04, from Flathub's stable branch, version
  1.5.0-beta.16, commit af353a16, built 2026-10-28; so the owner has had it for less than a day.
  Not known: why StreamController does it, whether it is a known bug there, and whether the
  first report ("Actions stop working on stream controller after one action is done", every key
  dead after a HubDeck action's press) was this same thing. The entries below are the search
  that led here; read them as that.
- **The owner's press watch capture (21:44:28 to 21:44:36, the plugin at 908187a, in the
  Flatpak, Python 3.13, the real XL): no key report reaches the deck library.** So the press
  watch runs in the real Flatpak. Asked to hold the dead keys during the watch, the owner's
  capture has, in 794 looks: `last_key_states` never changing (layer 1: none), `press_state`
  never changing (layer 2: none), the reading thread alive in its poll sleep (`StreamDeck.py`
  line 252), told to run, 0 reconnects, still `Thread-5`; the transport's handle set, path
  `1-5.2.4:1.0`; the key callback the right one; page 'First' the page cache's object (sticky
  page: the serial-named one, which has no actions); four Write Text actions (keys 0x0, 2x0,
  0x1, 1x1), each ready, on this page and deck, Key Down mapped, no backend waited for,
  OSPlugin's keyboard set. **So, if keys were held during those 8 seconds (not confirmed by the
  owner in words), the press is lost below StreamController's Python: hidapi's libusb backend,
  USB, the Flatpak or the kernel.** Not Deck Link, not the page, not the actions. What brings
  the keys back, per the owner: adding an action in the window (which draws keys, so writes to
  the deck) or a restart. Not known: why. Next read-only look, while the keys are dead: the
  device's runtime power state and the kernel's lines for it:

  ```bash
  for f in control runtime_status autosuspend_delay_ms; do echo "$f: $(cat /sys/bus/usb/devices/1-5.2.4/power/$f)"; done; journalctl -k -b --no-pager | grep -i "1-5.2.4\|usbfs\|xhci_hcd" | tail -n 40
  ```
- **The kernel's side, from the owner (read-only, after the capture):** the XL (`1-5.2.4`) has
  `power/control: on`, `runtime_status: active`: it was not put to sleep. The kernel's log has
  `usb 1-5.2.4: reset high-speed USB device number 22 using xhci_hcd` a few seconds before each
  start of StreamController (19:00:49, 19:01:16, 19:01:39, 19:02:00, 19:02:24, 19:02:51,
  19:09:06, 19:25:20, 21:20:55, 21:21:48, 21:24:54): that is StreamController itself
  (`main.py:907` calls `reset_all_decks()`, which does `device.reset()`; read in source). **No
  kernel line at all between the last start (21:24:54) and the capture with dead keys (21:44):**
  no reset, stall or disconnect. One coincidence, not explained: at 14:44:47 the kernel reset
  two MasterHUB modules (`1-1.1.4.3`, `1-1.1.1.1`) and in the same second StreamController's
  reader on the XL got `Failed to read in report (-1)`. Still not known: whether the deck sends
  no reports or the Flatpak's hidapi does not ask for them. What would tell (not read-only: it
  loads the kernel's `usbmon` until the next boot, and needs sudo): `sudo modprobe usbmon`,
  then while holding XL keys `sudo timeout 10 cat /sys/kernel/debug/usb/usbmon/1u | grep
  ":1:022:" | tail -n 40` (022 is the XL's device number from `lsusb`). Lines `S Ii` without
  `C Ii`: reports are asked for and the deck or a hub does not deliver; `C Ii` with data: the
  kernel delivers and the loss is in hidapi; no `Ii` line: nothing asks. A research subagent on
  Fedora 45 KDE, hidapi and StreamController's tracker was stopped by the owner before it
  reported; there is no result from it.
- **USB traffic, from the owner** (the debugfs usbmon file is refused: kernel lockdown is
  `integrity`; `/dev/usbmon1` with `tcpdump` works): 10 s of `sudo timeout 10 tcpdump -l -t -n
  -i usbmon1 | sort | uniq -c` while pressing XL keys with the keys dead gave, for the deck
  (bus 1, device 22): 27 control transfers on endpoint 0, **15 `USB INTERRUPT SUBMIT from
  1:22:1` and 15 `USB INTERRUPT COMPLETE to 1:22:1`**, nothing on endpoint 2. tcpdump's
  "from/to" here follow the kind of event, not the direction. Their status and data were not
  seen, so it is **likely, not proven,** that these are key reports the kernel delivers to
  StreamController's process; if so, they are lost between hidapi's libusb backend and the
  Python library's read. Next: the same capture with `-x` filtered to those lines (the usbmon
  header is the first 64 bytes; an XL key report starts `01 00 20 00` and then one byte per
  key), together with a press watch in the same seconds.
- **The deck's own reports say no key is down** (the owner's combined capture: `tcpdump -x` on
  `/dev/usbmon1` and the press watch over the same seconds, keys dead, the owner asked to press
  and release XL keys). Ten completed interrupt transfers from the deck were shown, each with
  data `01 00 20 00` and then **all zero bytes** (an XL key report is that header and one byte
  per key); the press watch in those seconds: `last_key_states` never changing. So **nothing is
  lost in hidapi or in StreamController's Python: the reports arrive and carry no pressed key.**
  **Confirmed by a second capture (22:02):** with the deck untouched for 6 s, one completion and
  no data (hidapi's 5 s read timeout). With one key pressed and held: exactly one report, at the
  press, `01 00 20 00` and all zeros, then nothing until the next 5 s timeout. So the deck sends
  a report when a key goes down, and that report marks no key. (Shown: the first 48 bytes of
  that report and the first 96 of the ten before; a report is 512 bytes, so a mark beyond byte
  96 is not excluded, though the XL's 32 keys are bytes 4 to 35.)
  This corrects the two entries below it (the "likely lost between hidapi and the library" and
  the "never came in from the deck" readings). Not confirmed: that these reports come from the
  presses (and not by themselves); asked for: a count with the deck untouched, and the hex with
  one key held. Not known: why the deck reports no keys while StreamController holds it, and
  why drawing keys (adding an action in the window) or a restart brings them back.
- **A press watch in the listing** (StreamController plugin only: `decklink/threads.py`,
  `main.py`; written by an Opus subagent at extra high effort, reviewed here). When `threads.txt`
  is answered the plugin first looks at fields every 0.01 s for 8 s, then writes the listing:
  per deck other than Deck Link's own, the library's `last_key_states` (layer 1),
  `ControllerKey.press_state` and `down_start_time` (layer 2), threads named
  `own_actions_event_callback` (layer 3, weak: most end within a millisecond), a timeline, the
  key callback and what it hands presses to, the transport's handle as a field, how often the
  transport's and the deck's locks were held, and **what a press of each key would run now**
  (action class and id, `on_ready_called`, whether its page, deck and key are this one, its
  event assigners, whether a backend is waited for, OSPlugin's keyboard `ui`). No settings, no
  label texts, no serial numbers; nothing is called that asks the deck (`get_own_actions` and
  `get_alive` are not used: `is_open()` takes the transport's lock). Checked: `npm test` exits
  0 (50 Python tests, 10 of them for the listing); in StreamController 1.5.0-beta.16 from
  source with a scripted XL (Python 3.14, no USB), one capture with working keys showed every
  held key at layers 1 and 2 and the actions as ready, one on a page without actions said "no
  key has an action now". **Not run in the Flatpak, on Python 3.13 or with the real XL**; the
  first, shorter listing did run in the owner's Flatpak. In that setup, with Deck Link installed
  and HubDeck's side not running, Write Text got 44 of 45 presses from the start in each of
  window shown, `-b` and `--daemon-only`: the owner's "fails until an action is added" was not
  reproduced. For the owner, while the keys are dead, holding each dead key about a second
  during the wait:

  ```bash
  F=~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink; touch $F/threads.txt; sleep 12; cat $F/threads-listing.txt
  ```

  **Next:** read the owner's listing. Nothing at layer 1 for a held key: it never came in from
  the deck (USB, hidapi, the Flatpak). At 1 but not 2: lost between the library and
  StreamController. "key down handled" at 2: look at what that key would run. It is
  StreamController's fault either way; the listing is for a report to StreamController.
- **After d5fdd30 the keys still stop** ("it is still freezing with stream controller", the
  owner, the evening of 2026-12-19 their time). **No cause is known.** What the owner's machine
  showed, from three read-only commands:
  - The installed plugin and `~/Programs/deck-link-main` both have the d5fdd30 change.
  - Between 19:00 and 19:09 StreamController was started six times and quit five times after 12
    to 21 seconds. In none of those runs does `logs.log` or the journal
    (`journalctl --user`, which has StreamController's output: 349 lines with "Deck Link") hold
    a Python error, a deck error or a warning. So no uncaught error ended the reading thread,
    and the deck library reported no transport error.
  - Earlier that day, at 14:44:47 (before d5fdd30 was pushed, 23:18 UTC): `Read thread of deck
    1-5.2.4:1.0 hit a transport error, trying to reconnect: Failed to read in report (-1)`, once.
    Nothing like it after the fix.
  - At 18:57:57, at a quit: `Thread own_actions_tick did not exit in time` (some action's
    `on_tick` had not come back after 5 s; the log does not say whose).
  - In the run that started at 19:02:53 the XL's page **First** loaded Write Text and two Change
    Page actions, and **no HubDeck action**; HubDeck was not running then (`does not answer on
    port 38605`; the MasterHUB's modules had no driver in `lsusb -t`). **The owner has not yet
    said which key was pressed before the stop, or whether StreamController's window still
    answered.** Ask again; the assumption that it follows a HubDeck action's press is not held
    up by this log.
  - `lsusb`: Dev 022 is the Stream Deck XL (`0fd9:006c`), on `usbfs` while StreamController ran;
    no MK.2 was plugged in.

  Read in StreamController 1.5.0-beta.16 and `streamcontroller-streamdeck` 0.2.1 (not run): a
  press is handled on the deck's reading thread (`ControllerKey.event_callback`, which also
  draws the key under `_render_lock`); an error there other than a `TransportError` would end
  that thread with a traceback on stderr only; the library's own lines do reach `logs.log`
  (`src/backend/Logger.py`, `intercept_stdlib_logging`); presses are dropped without a line
  while `allow_interaction` is false or the screensaver shows. A thread that waits for ever
  writes nothing anywhere, and that is what is left.
- **A diagnostic for it, in the StreamController plugin only** (`decklink/threads.py`, started
  from `main.py`): an empty file `threads.txt` in the plugin's folder is answered within a few
  seconds with `threads-listing.txt` next to it: for each deck whether presses are let through,
  whether the screensaver shows and whether its reading, picture and tick threads are alive
  (fields read from memory, nothing asked of the deck), then every thread with the lines of code
  it is in. The version stays 0.4.1 (the three manifests share it, and the other two plugins
  were not to be touched): the installed copy is told by `decklink/threads.py` being there.
  Checked: `npm test` (exit 0; 44 Python tests, 4 of them new: a thread held on a lock is shown
  at the line it waits on); the plugin's real `main.py` loaded with stand-ins for
  StreamController's modules made the listing from a `threads.txt`. **Not run inside
  StreamController** (no GTK for Python in that session's container) **and never against a real
  stop.** For the owner, while the keys are dead and before StreamController is quit:

  ```bash
  F=~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink; touch $F/threads.txt; sleep 12; cat $F/threads-listing.txt
  ```

  `docs/TESTING.md` has it at the top, with what to run if no listing comes. **Next:** read the
  owner's listing before offering any cause. Look first at the deck's lines (`allow_interaction`,
  screensaver, reading thread alive or ended), then at where the reading thread and
  `MediaPlayerThread` stand.
- **The owner's first listing (19:26:02, the plugin at 2417d84, in the Flatpak): nothing is
  stuck.** So the diagnostic runs in the real Flatpak, and a thread that waits for ever is ruled
  out for that moment. All 38 threads were where they wait when idle: the XL's reading thread
  in its sleep between reads (`StreamDeck.py` line 252), both `MediaPlayerThread`s on their wake
  event, `tick_actions` asleep, the main thread in GTK's loop, Deck Link's link thread in `recv`.
  The XL: presses let through, no screensaver, reading thread alive and told to run (it is
  `Thread-5`, the first one made, so no reconnect in that run). **No `DeckLinkRuns` thread**:
  every HubDeck action has one for as long as it is on a page (`KeyRuns`), so that run had no
  HubDeck action on any loaded page, as the 19:02:53 log said. What is not known: whether the
  keys were dead at that second, which key the owner presses, and what "freezing" looks like to
  them. **Answered after that listing** (asked as a form with choices; plain questions had gone
  unanswered four times): what stops is **the Stream Deck XL's keys**; the keys **were dead**
  when the listing was taken; and, in the owner's words, "It stops working when hubdeck is
  connected but it used to not do that until I added a command to hubdeck". So: the XL's keys
  die while StreamController is linked to HubDeck, since a HubDeck control was set to run
  something (Deck Link's deck had Change Page and CPU Usage on its page in that run), with every
  thread idle and the XL's reading thread polling. Not known: which HubDeck control and action
  the "command" is, and whether a press still reaches the library (its `last_key_states`, not in
  the listing) or is lost above it. Ruled out by reading StreamController's source: its page
  cache does not drop an active page (`clear_old_cached_pages`). **Not reproduced and no cause
  known.** The owner asked that any coding task be done by an Opus subagent at extra high effort.
- **A way to get the same symptom, found with stand-ins; not shown to be the owner's cause.**
  An Opus subagent ran StreamController 1.5.0-beta.16 from source (an Ubuntu 26.04 chroot,
  Python 3.14, GTK 4.22, under Xvfb; DeckPlugin 14924f3, OSPlugin b7c719b; the repository's
  plugin unchanged) with a real `StreamDeckXL` library object on a scripted HID transport (so
  presses go through the library's reader loop; no USB, hidapi, firmware or Flatpak) and a
  stand-in for HubDeck's side of the link. Plain presses, linking, picks and HubDeck's presses
  of Deck Link's deck left the XL working (26 of 26, 90 of 91). The XL's keys went dead, with
  no thread stuck and only an INFO line, in these cases:
  - **Change Page on Deck Link's deck with its deck set to the XL, run from HubDeck, showing a
    page that has no actions** (DeckPlugin `main.py`: `get_deck_controller_to_use` by
    `deck_number`, then `controller.load_page(page)`; a newly picked Change Page defaults to the
    first page in the list, and the page named after the deck's serial sorts before "First").
    The XL goes blank and every press finds no action (`get_all_actions_for_input` returns []).
    Deck Link's own log line for a refused page tells the user to "set that action's deck to
    your own Stream Deck", which leads there.
  - **The same with a return timeout**: after it, DeckPlugin loads the page the action sits on,
    Deck Link's own page, on the XL, and it stays.
  - The XL's own Change Page key to an empty page does the same with no HubDeck at all.

  **What speaks against it for the owner:** their listing at 19:26:02, taken with the keys dead,
  has the XL on page **'First'**, which has actions. So this is not confirmed. What would
  settle it: `grep "Loading page"` in `logs.log` (every page change is logged at INFO with the
  deck), the file of Deck Link's page (`settings/plugins/io_github_catjak_decklink/HubDeck (Deck
  Link).json`: whether its Change Page has `deck_number`, `selected_page`, `return_timeout`),
  the Change Page settings of `pages/First.json` (not Write Text's: its settings hold the text
  it types), and whether the dead XL is blank or keeps its pictures.
  **The owner then answered that the dead XL shows "Same pictures, no reaction"** (not blank,
  not other keys). With the listing's page 'First', that rules these cases out for the owner:
  **the cause is still unknown.** Next, if the owner agrees: have the listing watch for a few
  seconds while the owner presses XL keys, reading from memory only, at three places: the
  library's `last_key_states` (did the report arrive), each `ControllerKey.press_state` (did
  StreamController's key get it), and threads named `own_actions_event_callback` (were the
  page's actions called). That tells at which layer the press is lost.
  A diff for `sc_deck.py` only was written and **not applied** (it watches `Signals.ChangePage`:
  puts a deck back when it is given Deck Link's page, logs when a deck lands on a page without
  actions, and warns in the refused-page line); it is not in the repository, and whether Deck
  Link should do any of that is the owner's decision. The chroot and the diff were in that
  session's scratch folder and are gone with it.
- **A grep to avoid on the owner's machine:** `econnect` matches the lines of their KDE Connect
  plugin for HubDeck in the journal. HubDeck logs to the journal as `hubdeck[pid]`,
  StreamController as `flatpak[pid]`.
- **The owner's copy of Deck Link is `~/Programs/deck-link-main`** (the name of a downloaded
  zip, so probably no git there): give copy commands with that path, and "download main again"
  instead of `git pull`.
- **New in 0.4.1** (see [0.4.1](#041-the-settings-in-streamcontroller-every-kind-of-setting-the-run-switch-the-folders)):
  the settings of **HubDeck action** in StreamController were reworked after the owner's review
  ("not flexible at all when it comes to setting values of the hubdeck keys and commands");
  every kind of setting a HubDeck action has gets a field of its own in both apps; all three
  plugins say so when HubDeck's `run` switch is off; the repository has one folder per app.
- **Since 0.4.0: StreamController, in both directions.** A StreamController key or dial runs a
  HubDeck control or any HubDeck action (a third plugin, `io_github_catjak_decklink`, in Python);
  a HubDeck control runs a StreamController action (the HubDeck plugin's action, renamed
  **OpenDeck or StreamController action**, same id, chooses the app). Built and checked against
  StreamController 1.5.0-beta.16 from source; the Flatpak was not run.
- **The owner's StreamController** is the Flatpak `com.core447.StreamController`, version
  1.5.0-beta.16, which is exactly the plugin's `minimum-app-version` (StreamController accepts it:
  seen in the run).
- **Next:** the owner switches HubDeck's `run` on (step 1), then tries `docs/TESTING.md` steps 1
  to 17 (StreamController, the version and the Flatpak's sandbox first; steps 5, 6 and 9 have
  what is new), and steps 18, 20, 22, 26, 31, 32 and 38 to see that OpenDeck still works. The
  copy commands changed with the folders (step 2).
- **The owner's Stream Decks are an XL and an MK.2: keys only.** Nothing that starts from a
  dial of a Stream Deck (the steps marked "Stream Deck + only") can be tried on their hardware.
  Those paths ran only against a stand-in deck in OpenDeck and a fake Stream Deck + in
  StreamController from source. A MasterHUB dial or knob running an OpenDeck or StreamController
  action goes through Deck Link's own deck and needs no Stream Deck +.

## HubDeck's side

HubDeck's `run` is on `feature/run-action` of `github.com/CatJak/hubdeck` at fafc702: the main
project's 0.2.8 (`github.com/Przemotar/hubdeck`, merged in), `run`, `run` opening the system
monitor off the deck, and the switch for `run` (below). It is the branch meant for the pull request to the main project, and the
one to build and test now. No pull request is opened until everything is done (the owner,
2026-12-17). The fork's `main` is the main project's `main` (28acdaf).
`personal/multi-hub-linux` is still on 0.2.5 and will be given up once multi-hub is in the main
project; `run` on a second hub (`h2/keys.0`) is only there until then.

HubDeck's own steps for `run`: `docs/RUN-TESTING.md` on `personal/multi-hub-linux`, steps 1 to 4
and 6 to 8. Step 5 (the second hub) and step 9 (the log) are not for this branch. In step 8:
`{"action": "core.monitor"}` should open the system's monitor, and
`{"action": "core.monitor", "params": {"press": "next"}}` should answer `400` with
"core.monitor shows its values on its own control".

### A switch for `run`, off by default (2026-12-19)

The owner asked for `run` to be optional, so it is easier for the main project to take, and chose
off by default. Built as one commit on top of `feature/run-action` (fafc702, "api: `run` is off
until the user switches it on in Settings > Plugins"); the owner then asked for it to be pushed.
Deck Link 0.4.1 was built and checked against a build of that commit.

- Setting `apiRun` in HubDeck's `settings.json` (left out while off). Switch: Settings > Plugins,
  under Advanced, "Let other programs run your controls and actions". Takes effect at once.
- While off, every `run` is refused before it is read: `403` over HTTP, `error` on the WebSocket,
  with a message that names the switch. `GET /api/state` has `apiRun`. An empty
  `POST /api/run {}` answers 403 (off), 400 (on) or 202 (a HubDeck without `run`).
- Checked on 2026-12-19 on that commit: `cargo fmt --check`, `cargo test -p mh-protocol
  -p mh-device -p hubdeck` (393 + 14 + 15 passed), the window's typecheck and its 36 tests, run
  twice (by the one who built it, who also ran clippy, and again in review). In a test copy
  under Xvfb the switch was clicked in the real window: off refuses, on runs at once, kept over
  a restart (seen by the builder; the screenshot of the switch was looked at in review).
- **What it means for Deck Link, done in 0.4.1:** with `run` off, the settings of a **HubDeck
  action** in OpenDeck and in StreamController say so in a box at the top, with the switch's name
  and place; a press alerts and logs one line until presses go through again; the HubDeck
  plugin's page has a note too. Nothing has to be restarted or refreshed after switching on. See
  [0.4.1](#041-the-settings-in-streamcontroller-every-kind-of-setting-the-run-switch-the-folders).
  `check:hubdeck` and `check:hubdeck-deck` need `"apiRun": true` in the test copy's
  `settings.json` before it starts (there is no API call to switch it on, on purpose); they look
  first and stop with that instruction.
- **The proposal to the main project** was drafted in conversation (what the switch opens for
  the user: shortcuts and scripts, automation, other decks, holds and turns; Deck Link as one
  example) and put aside by the owner until after their test. It is not in a file.

### HubDeck's `run`, checked on 2026-12-17

Checked without a deck, on `feature/run-action` at 4b624b9 (the same files as the
commit tested):

- `cargo fmt --check`, `cargo clippy --keep-going -p hubdeck --all-targets -- -D warnings`,
  `cargo test -p mh-protocol -p mh-device -p hubdeck` (392 + 14 + 15 passed), the window's
  typecheck and its 36 tests: all pass.
- A test copy (0.2.8, `HUBDECK_AUTOMATION`, one hub of virtual modules, under Xvfb) answered
  `POST /api/run` as `RUN-TESTING.md` says for steps 1 to 4, 7 and 8, and for the system monitor.
  A test copy does not carry actions out: it logs them.

Two things 0.2.7 changed that `run` now documents (HubDeck `docs/PLUGINS.md`, "Running an
action"): what a Stream Deck plugin sets for a run on no control (a title, a picture, a dial's
feedback) is not drawn, and a two-state action there stays in its first state.

## 0.4.1: the settings in StreamController, every kind of setting, the `run` switch, the folders

### What the owner said, and what was found

The owner, on 2026-12-19, of the StreamController plugin: "There's a huge discrepancy in the
quality of the stream controller plugin compared to the others, it is not flexible at all when it
comes to setting values of the hubdeck keys and commands this is incomplete as far as I'm
concerned". And of the folders: "the plugin folder names ... are not clear or human readable for
a regular user". Found in 0.4.0:

1. The list was a scrolled box fixed at 320 px, and the picked action's settings were below it,
   outside what the window shows without scrolling: they looked as if they were missing.
2. A setting's help was only a tooltip, a text of several lines had one line, and a kind without
   a field of its own was JSON in a one-line entry.
3. In both plugins only 8 of HubDeck's 18 kinds of settings had a real field.
4. **Pick an action** was drawn across Deck Link's icon on the key and could not be read.
5. The settings did not learn of anything by themselves: a status showed only on opening or
   **Refresh**.
6. A pick under **Already set in HubDeck** has nothing to set, in either plugin. That is as
   meant (the key does what the control does in HubDeck). HubDeck's lists do carry each control's
   action and its settings, and its API can change a control (`POST
   /api/profiles/<id>/controls`), so showing or changing them from the key's settings would be
   possible; Deck Link does not, because it would change the owner's HubDeck profile from another
   app's window. A question for the owner, below.

### Built

- **One description of each setting's field for both plugins**: `lib/hubdeck-fields.mjs`
  (`fieldOf`) and the same in Python, `decklink/hubdeck_fields.py`; a test holds the two
  together on HubDeck's real catalog. Each of HubDeck's kinds (`ParamKind` in its `actions.rs`)
  has its field; the README's "The settings of a HubDeck action" has the table. Lists come from
  HubDeck where its API has them (`/api/catalog`, `/api/profiles`, `/api/apps`, `/api/games`,
  `/api/spotify/playlists`); a chosen picture goes to HubDeck with `POST /api/images`.
- **What HubDeck's API does not offer, so it is typed** (with a line under the field that says
  so, and **Pick…** offering the names the owner's own profiles already use): audio devices,
  MIDI outputs, the names a connected service knows (OBS, Streamlabs, Home Assistant, Twitch), a
  city search for a place, and saving a token (a `secret` holds the name HubDeck gave the token;
  only HubDeck's window can put one into the system's password store). No macro recorder for
  steps and no thumbnails of HubDeck's pictures either. These are Tauri commands of HubDeck's
  window only. OpenDeck's page cannot ask for a file's path (a web page gets a file's content,
  not its path), so **Open**'s target is typed or picked there; StreamController has **Browse…**.
- **A token is never shown back or logged**: a password field, **Set (not shown)** once set, the
  value in no page after it is opened again and in no log line (`paramsForLog` names the settings
  that are set, never their values). Tests check both plugins.
- **StreamController's settings** (`decklink/hubdeck_action.py`, `hubdeck_form.py`,
  `form_values.py`): a status box only when something is wrong; **Runs** with HubDeck's picture;
  the lists open while nothing is picked, as tall as what they list up to the room the window
  has, folded away once something is picked (**Change…**, **Hide the lists**); the picked
  action's form right under **Runs** with help under each field; HubDeck's data folder in an
  expander. Under the Flatpak a chosen file's document-portal path is turned into the real one
  (the file's attribute `user.document-portal.host-path`; known from the portal's description
  and tried only in a unit test with a stand-in for the attribute, as the Flatpak did not run
  here: step 6 of `docs/TESTING.md` settles it. If the attribute cannot be read, the form says
  so and stores nothing).
- **Key faces in StreamController**: Deck Link's sign above, **Not set** or the pick's short name
  under it in a size that can be read on a 72 px key; HubDeck's picture when there is one.
- **Settings that learn by themselves**: a press that HubDeck refuses, or that finds HubDeck
  away, tells an open settings page (both plugins), which then asks again until it is well. So
  `run` switched off or HubDeck quit shows within seconds of a press, and goes by itself.
- **The `run` switch**: 403 is told apart from a HubDeck without `run` (202) in
  `lib/hubdeck.mjs` and `decklink/hubdeck.py`; the HubDeck plugin reads `apiRun` from
  `GET /api/state` (`lib/run-switch.mjs`) for a note on its page and one log line per change.
  `test/fake-hubdeck.mjs` has the switch; `check:hubdeck` and `check:hubdeck-deck` stop with the
  instruction when it is off.
- **The OpenDeck page**: the same fields; **Its settings ↓** in the **Runs** row (OpenDeck's
  panel is about 255 px tall, and the form is below the list); it asks OpenDeck for the key's
  settings when it opens (OpenDeck hands a reloaded page the settings it had when it drew the
  key).
- **Folders**: `for-opendeck/`, `for-hubdeck/`, `for-streamcontroller/` in the repository, each
  holding the plugin under the name its app needs. The installed names did not change, because
  each app ties a key to its plugin through that name (OpenDeck: the folder's name is the id
  stored in every key, `src-tauri/src/plugins/mod.rs`, `shared.rs`, `store/profiles.rs`;
  StreamController: `plugins.<folder>.main` and the settings path, `PluginManager.py`,
  `PluginBase.py`; HubDeck: the id is the manifest's `UUID`, but it installs and serves a plugin
  as `<id>.sdPlugin`, `sdplugins.rs`, `plugins.rs`). An update is the same copy from the new
  place; nothing to delete, nothing to pick again.
- **Version 0.4.1** in the three manifests and `package.json`. The versions the halves ask of
  each other (`NEEDS`, `SC_NEEDS`, `NEEDS_HUBDECK_HALF`) stay 0.4.0: nothing in the links
  changed.
- Nothing was copied from StreamController or its plugins.

### Checked for 0.4.1 (2026-12-19)

- `npm test`: 26 unit tests, 32 end-to-end checks, 40 deck checks, 39 Python tests, 16
  StreamController checks (stand-ins).
- A real HubDeck test copy (the 0.2.8 debug build of `feature/run-action` at fafc702, under
  Xvfb, `apiRun` on): `node test/hubdeck-check.mjs` 24 passed, 0 failed, 5 skipped (one hub);
  `node test/hubdeck-deck-check.mjs` 20 passed, 0 failed. With `run` off both stop with the
  instruction (exit 2).
- **StreamController 1.5.0-beta.16 from source** under Xvfb, with a fake Stream Deck XL and a
  fake Stream Deck +, against that HubDeck: a script inside StreamController picked each of
  HubDeck's 82 actions in the open settings of a key and of a dial, as a click on its row does,
  and set each of the 141 settings through its field: none with a problem, the widest form 382
  of the 427 px the window gives, no traceback. By mouse: a control picked, a program and a file
  picked, a key combination recorded, a picture given to HubDeck, a double click on the key that
  ran it in HubDeck. `run` off and on, HubDeck quit and started: said within seconds of a press,
  one log line each, recovered without **Refresh**.
- **OpenDeck 2.14.3** (built from source) with the page in its real panel: 17 actions that
  between them have every kind of setting, picked and compared with StreamController's form
  field for field; values stored by OpenDeck; a token not shown back; the `run` box and its
  going. Presses for the `run` box were made with the plugin's own process against the stand-in
  OpenDeck and the real HubDeck, not in OpenDeck's window.
- **HubDeck's own window**: the plugin's page showed the note while `run` was off and dropped it
  by itself; one log line each way.
- **Not run**: StreamController's Flatpak (so: the document portal, the sandbox), any real Stream
  Deck, a real HubDeck deck, OpenDeck from Flathub. The owner's XL and MK.2 have no dials: the
  dial's settings ran only on the fake Stream Deck +.

**Run again in review, before the push** (2026-12-19): `npm test` (same counts, exit 0); a fresh
HubDeck test copy of the same build with `apiRun` on: `hubdeck-check` 24 passed, 0 failed, 5
skipped, `hubdeck-deck-check` 20 passed, 0 failed; with `apiRun` off both stopped with the
instruction (exit 2) and an empty `POST /api/run` answered 403. The StreamController and OpenDeck
runs above were not repeated in review: their screenshots were looked at and the code read.
Two changes came out of it: one check in `test/e2e-sc.mjs` now waits for the deck's size too
(it failed once in about seven runs, reading the size between two messages; eight runs in a row
passed after), and the stand-in catalog has 82 actions instead of 84.

### Open points (0.4.1)

Questions for the owner:

- Should a pick under **Already set in HubDeck** show what the control is set to (read only), or
  let it be changed from the key's settings? HubDeck's API allows both; changing would write to
  the HubDeck profile.
- For the main project: lists of audio devices, MIDI outputs and a connected service's names,
  a city search and saving a token are only in HubDeck's window. A route in HubDeck's local API
  for each (for example `GET /api/audio/devices`, `GET /api/midi/ports`,
  `GET /api/named?what=...`, `GET /api/places?q=...`, `POST /api/secrets`; none of these exists)
  would let these fields be lists here too. Wanted?

Seen and left:

- In OpenDeck, a key whose pick has no picture (HubDeck away) gets its title drawn by OpenDeck
  across Deck Link's icon; OpenDeck places titles itself. StreamController's face was changed,
  OpenDeck's not.
- HubDeck's faces for its own controls (**Pick an action**, **No OpenDeck**) are as they were.
- Some of HubDeck's help texts speak of its own window ("Search for a city", "Drag the picture
  in a preview"); they are shown as HubDeck gives them.
- **Hotkey**'s fields for a turn show on a key too, as HubDeck's catalog lists them.
- Deck Link's own HubDeck action is listed under **Any HubDeck action** (the loop guard stops it
  from running in circles).
- A fader's control is offered to a key when its action takes a press.
- `run` switched off while a settings page is open is noticed at the next press, on opening or
  **Refresh**, not by polling. The HubDeck plugin's page does poll (every 4 s while off).
- OpenDeck's status says "a press of this key" on a dial too.
- Two StreamController decks that show the same page do not redraw each other's key until the
  page is loaded again (StreamController's own behaviour).
- OpenDeck asks `openactionapi.github.io` for something when it starts, also with its update
  check off (its own behaviour; nothing of Deck Link).

## 0.4.0: StreamController in both directions

### Built

- **The StreamController plugin**, `io_github_catjak_decklink/` (since 0.4.1 in
  `for-streamcontroller/`; the folder name is its id;
  StreamController imports a plugin as `plugins.<folder>.main`). Python, using only what
  StreamController brings (the standard library, `gi`, Pillow, loguru, StreamController's own
  modules; all in its Flatpak's manifest and `pypi-requirements.yaml`). No pip installs.
  - **HubDeck action** for keys and dials: settings below it in StreamController's window with
    **Already set in HubDeck** and **Any HubDeck action** (HubDeck's pictures in both), the picked
    action's own settings right below, **Find**, **Refresh**, HubDeck's data folder. The key shows
    HubDeck's picture; without one, its name on Deck Link's icon, never a bare key number. A push
    and a release go to HubDeck as `down` and `up`, a dial's turns as `turn`.
  - Ports of the OpenDeck plugin's HubDeck client, lists and key runs (`decklink/hubdeck*.py`);
    the link (`decklink/link.py`, the same protocol as `lib/link.mjs`, proof word
    `streamcontroller`); the deck's side of the link (`decklink/deck_side.py`).
  - **The deck "HubDeck (Deck Link)"** in StreamController (`decklink/sc_deck.py`): a Stream Deck +
    without hardware (StreamController's `FakeDeck` with its model emulation of 1.5.0-beta.16),
    4 x 8 keys and 4 dials, its page kept in
    `<data>/settings/plugins/io_github_catjak_decklink/HubDeck (Deck Link).json`. Copies of the
    owner's keys and new actions are put there, as on OpenDeck's deck.
  - States said once each in StreamController's log (`Deck Link: ...`): HubDeck not running, not
    found, back; HubDeck's plugin missing, too old, found; linked, closed. A `status.json` every
    5 s for HubDeck's plugin to read (with the time: a Flatpak's process ids mean nothing outside
    it).
  - **StreamController too old**: StreamController turns the plugin off itself
    (`PluginBase.register`). The plugin then logs one plain line and keeps writing its status file,
    so HubDeck's page says **too old for Deck Link** with the Flatpak's update, kill and run
    commands. An older 1.5.0 beta is let through by StreamController (it compares only `1.5.0`):
    one line in the log, one on HubDeck's page.
  - **Flatpak**: reads `/.flatpak-info`; if the network or the home folder was taken away by an
    override, the settings and the log name the `flatpak override` command that gives it back.
- **The HubDeck plugin**: a second link file, `deck-link/streamcontroller/link.json`; an **App** row
  at the top of the settings page (OpenDeck, StreamController, each with how its link stands;
  chosen by itself until the owner clicks); the tabs **Already set in StreamController** and
  **Any StreamController action**; a StreamController action's settings as fields with **Save in
  StreamController**; every state message for StreamController (`lib/words.mjs`); whose control a
  page is for comes from HubDeck's own events (a HubDeck defect, below). OpenDeck's path is as it
  was; it needs the OpenDeck plugin 0.4.0 (one version for all three).
- **The OpenDeck plugin**: only the version and one log line's wording; it leaves controls set to
  StreamController alone.
- **Loop guard** on both decks: a **HubDeck action** on Deck Link's deck that would run a HubDeck
  control set to **OpenDeck or StreamController action** is not run, with one log line.
- **Docs**: README section "StreamController" (Flatpak first), "Licences and credits";
  `docs/TESTING.md` steps 1 to 17.
- **Nothing copied** from other projects. Read: StreamController (GPL-3.0-or-later, Core447) at
  0f43996 and the tag 1.5.0-beta.16 (745b494); OSPlugin b7c719b and DeckPlugin 14924f3 (GPL-3.0,
  Core447); PluginTemplate cb4f505 (MIT, Core447); streamcontroller-opendeck c13e9bb (GPL-3.0,
  nekename), which registers StreamController's decks in OpenDeck as `sd-<serial>` and would show
  Deck Link's deck there too, with no clash of ids.

### Verified, and how

**Against stand-ins** (`npm test`): 23 unit tests, 27 end-to-end checks (OpenDeck plugin), 39 deck
checks (HubDeck plugin), 29 Python tests (`test/sc/test_plugin.py`: the StreamController plugin's
lists against the OpenDeck plugin's fixtures, its HubDeck client and key runs, its link against
`lib/link.mjs` run with Node, its deck side, the version rules, the status file while turned off),
16 StreamController checks (`test/e2e-sc.mjs`: the real HubDeck plugin under the stand-in HubDeck
host with the Python plugin's link and deck side). All pass.

**Against the real HubDeck test copy** (0.2.8 debug build of `feature/run-action` at 4b624b9,
`HUBDECK_AUTOMATION`, one hub of virtual modules, Xvfb), with StreamController linked to the same
HubDeck plugin the whole time: `node test/hubdeck-check.mjs` 24 passed, 0 failed, 5 skipped (hub
2); `node test/hubdeck-deck-check.mjs` 20 passed, 0 failed. When the check stopped HubDeck's plugin,
StreamController's side linked again by itself. The link token was in no log and no status file.

**Against real StreamController from source** (1.5.0-beta.16: most at 0f43996, which differs from
the tag only in parts the plugin does not use; the last run at the tag itself), in an Ubuntu 26.04
root under Xvfb, one stand-in Stream Deck + (its developer setting), OSPlugin and DeckPlugin
installed, the data folder at `~/.var/app/com.core447.StreamController/data` of a test home, as for
the Flatpak; the plugin installed by copying its folder; set up through StreamController's window
and HubDeck's; against the HubDeck test copy:

- Direction A: **HubDeck action** in the chooser under **Deck Link**; **Already set in HubDeck**
  with pictures, **Find**; Play (HubDeck's picture on the key), a counter (three presses, 5 to 8
  on HubDeck); **Any HubDeck action** Go to page with its page set (HubDeck turned to it, also at
  the tag); a dial set to Volume (turns +1 and -1, push); HubDeck stopped (the message, the
  warning sign, one log line for three presses) and back ("answers again"); HubDeck's folder not
  found; HubDeck's plugin 0.3.0 (direction A still runs); the loop (four presses, one line, also
  at the tag).
- Direction B: every **App** state (OpenDeck not found; StreamController's plugin not installed,
  with StreamController stopped and running; not loaded because put in while running; too old,
  its manifest set to 0.3.9; does not find HubDeck's plugin; not running; StreamController too
  old, at the tag with `minimum-app-version` raised to 1.6.0: turned off, our line, the status
  heartbeat, "too old for Deck Link" on HubDeck's page, "Install missing plugin" in
  StreamController, the status file removed at quit); a copy of an **Easy Run Command** key run
  from a HubDeck key; **Any**: Easy Run Command with its command typed in HubDeck's page and saved
  in StreamController, run (also at the tag); a knob on Adjust Brightness; a knob on a dial of
  Deck Link's deck running HubDeck's Volume (+2 gave two runs, -1 one; also at the tag); a held
  key let go when HubDeck's plugin stopped; StreamController quit and back; HubDeck quit and back;
  HubDeck's plugin replaced by 0.3.0 (one line, no deck) and then 0.4.0 in the same folder (seen
  without a restart of StreamController); keys no control uses taken off after a minute.
- Screenshots: `sc-01` to `sc-22` (StreamController's window) and `hubdeck-01` to `hubdeck-24`
  (Deck Link's page in HubDeck's window), kept with the test files, not in the repository.

Six defects found in that run and fixed, each with a test: the status file written by two
threads at once; HubDeck's reused settings page (below); **Any** for a knob landing on a key;
HubDeck's plugin replaced in place not noticed until StreamController restarted; the "not loaded"
message not saying to restart StreamController; a StreamController too old for the plugin said
only in its own log.

### Only read in source (the Flatpak)

StreamController's Flatpak could not be installed here (Flathub not reachable). Read in its
manifest (`com.core447.StreamController.yml`, the same at 0f43996 and the tag) and its source, not
run; `docs/TESTING.md` step 4 has the commands that settle each on the owner's computer:

- Its rights: `--filesystem=home` and `--share=network` (so `~/.local/share/dev.hubdeck.app` is
  readable inside and `127.0.0.1` is the host's).
- The paths: HubDeck's `api-token`, `api-http-port` and `deck-link/streamcontroller/link.json` are
  read inside at the same paths as outside; the plugin's `status.json` in
  `~/.var/app/com.core447.StreamController/data/plugins/io_github_catjak_decklink/` is written
  inside and read outside, the same file. Inside, `XDG_DATA_HOME` is the app's own data folder, so
  the plugin looks for HubDeck there first and in `~/.local/share/dev.hubdeck.app` second (tested
  with a stand-in environment).
- "Is it running" from outside: the status file's time, else the process name `StreamControlle`
  (`setproctitle`, in the Flatpak's Python modules); seen from source only.
- The Python modules the plugin imports are in the Flatpak (GNOME 50 runtime, PyGObject 3.56.3,
  pillow 12.3.0, loguru 0.7.3, streamcontroller-streamdeck 0.2.1).
- Started at login: `flatpak run --command=/app/bin/launch.sh com.core447.StreamController
  --daemon-only` (its autostart file).

### Not verified

- Anything on the owner's computer; StreamController's Flatpak at all.
- A real Stream Deck or Stream Deck + under StreamController, and a real HubDeck deck with
  StreamController (the test copy's presses came from its test input).
- StreamController started with `--daemon-only` (at login): which plugins it loads was read in
  source only.
- A StreamController older than 1.5.0-beta.16 (shown by raising the plugin's minimum instead); an
  older 1.5.0 beta.
- HubDeck without `run` with StreamController (stand-in only); the screen lock.
- Actions of StreamController plugins other than OSPlugin's and DeckPlugin's from HubDeck's page.

### Found outside Deck Link (not fixed here)

- **HubDeck**: its window reuses a plugin's settings page for the next control set to the same
  action and keeps the first control's settings in it (`app/src/components/Inspector.tsx`,
  `SdInspector`, `first`); Deck Link takes the control from HubDeck's events instead. HubDeck reads
  plugin manifests only when it starts (after a plugin folder is replaced it still says the old
  version started and lists the old action names until it restarts). HubDeck's preview of a
  binding is its look, not a plugin's live picture.
- **StreamController**: it shows **Install missing plugin** for the actions of a plugin it turned
  off itself, and its notification offers **Update All** (the store's plugins) when the app is what
  is too old; it compares versions without `-beta.N`; DeckPlugin's **Adjust Brightness** says
  "good on a dial" in its `actions.json` but acts only on a press.

### Open points (0.4.0)

Questions for the owner:

- StreamController started at login runs without its window and loads only the plugins its pages
  use (only the decks' default pages, where set). Is it acceptable that HubDeck's controls reach
  StreamController only after its window was opened once, or when one of those pages has a
  **HubDeck action**? (Not solved; HubDeck's page says so. Writing StreamController's
  `default-pages` to force it was ruled out.)
- The HubDeck action is now called **OpenDeck or StreamController action** (same id; controls set
  in 0.3.0 keep working). Is the name right? It is in one place: `Actions[0].Name` of the HubDeck
  plugin's `manifest.json`.
- Deck Link's deck shows in StreamController's window and its list of decks like a real deck. Fine?

Other points:

- Deck Link's deck is fixed at 4 x 8 keys and 4 dials; a pick past that says the deck is full.
- A copied **Change Page** that names no deck tries to change Deck Link's deck, which stays on its
  own page (one log line); the owner sets that action's deck to their Stream Deck.
- **Any StreamController action** has no pictures (StreamController gives plugins no icon per
  action); fields for an action's settings come from its plugin's `actions.json`, so an action
  without one is set up in StreamController's window.
- While the screen is locked, StreamController ignores presses on every deck (its setting, on by
  default: `LockScreenManager.py`, `DeckController.py`).
- [streamcontroller-opendeck](https://github.com/nekename/streamcontroller-opendeck), if the owner
  installs it, would also show Deck Link's StreamController deck in OpenDeck.

## What the owner reported about 0.2.0 on 2026-12-19, and what was found

The owner tried 0.2.0 on the real decks (HubDeck on Linux). In their words: "None of the buttons
work", the HubDeck plugin is "really barebones" and "nowhere as refined as the plugin in
opendeck"; "it showed every key I added as empty"; "It couldn't even pull the key's name or what
it did it told me to look at the deck". They also want to use, from HubDeck's deck, OpenDeck
actions that are on no key of theirs yet. The Stream Deck side ("the plugin in opendeck") worked
well for them.

Their HubDeck log had, for the plugin: started, connected, `Deck Link 0.2.0 started (Node
v22.23.4); OpenDeck's Deck Link plugin links on port 40171.` and `OpenDeck's Deck Link plugin
linked.`, and nothing after that.

What that rules out, on their machine: HubDeck not starting the plugin, Node missing or too old,
the plugin not registering, and the two plugins not reaching each other (also through Flatpak, if
OpenDeck is one). What it leaves: 0.2.0's **OpenDeck key** pressed a key of the extra deck
**HubDeck (Deck Link)**, by its number. The owner's actions are on their Stream Deck's profiles,
not on that deck, so its keys were empty: the title `Key N: empty` is what 0.2.0 showed for such
a key, a press of it did nothing in OpenDeck, and 0.2.0 logged nothing for it. That fits every
line of the report and the silent log. It was not proven on their machine, and nothing else was
found: here, in the real builds, 0.2.0's keys did run once an action was on the deck's key.

What was tried here for each way the owner's test could have differed from `docs/TESTING.md`:

| What | Result |
| --- | --- |
| A literal install on a clean home, plugin copied, HubDeck restarted | Ruled out as a cause: the plugin started, registered and linked here, and the owner's log shows the same. |
| A real key against the test input (`POST /api/test/input`) | Only read in source: both go through the same path of HubDeck's engine to the plugin (0.2.8 and 0.2.5). Not tried: there is no deck here. |
| Node not found by HubDeck, or too old | Ruled out by the owner's log (`Node v22.23.4`). |
| Two hubs (`personal/multi-hub-linux`) | Only read in source. 0.2.0 drew no picture for hub 2's dial (`h2/dial`); the new plugin knows it (unit test). |
| Settings stored by the window, not by the API | Seen for the new plugin in HubDeck's real window: its settings are `{}` until something is picked, and it shows **Pick an action** then. How the window stored 0.2.0's dropdown was not looked at again. |
| OpenDeck from Flathub | Ruled out as a cause of the dead presses by the owner's log (linked). The paths the new settings page reads there were not tried. |
| Start order | Ruled out: both orders link, in the stand-ins and in the real builds. |

So the rebuild does two things about it. The owner no longer fills a second deck: they pick their
own keys, or any action, by name in HubDeck, and Deck Link puts them on its deck by itself. And
the chain is no longer silent: the settings page and HubDeck's log say for each control what it
runs, when its last press was and what became of it, and which step is missing when one is.

## What was verified, and how

### Milestone 1 (2026-12-17)

**Against stand-ins** (`npm test`: 9 unit tests, 27 end-to-end checks). The plugin process is
started as OpenDeck starts it (`test/fake-opendeck.mjs`, modelled on OpenDeck's source: the
files are named at its top) and talks to a stand-in HubDeck that answers with what a real HubDeck
test copy answered (`test/fake-hubdeck.mjs`, `test/fixtures/`). Covered: registration, pictures,
the settings page's lists, presses of a control and of an action with their exact bodies, the
release after the push, a dial, HubDeck down, restarted on a new port, a new token, a wrong
token, a HubDeck without `run`, a refused run, the folder setting, the token never logged.

**Against a real HubDeck test copy** (`npm run check:hubdeck -- <folder>`, HubDeck 0.2.5 from
`personal/multi-hub-linux` at c44e738, `HUBDECK_AUTOMATION`, two hubs of virtual modules, under
Xvfb). The plugin, driven by the stand-in OpenDeck, listed the real catalog and profiles (pages,
gestures, hub 2, a plugin's action), got real 72 x 72 pictures (240 x 240 for the dial), and its
presses really turned pages, switched profiles and a hub-2 page, read back through
`GET /api/state`. A timer of a profile not on the deck was refused with HubDeck's reason; a dial
turn reached HubDeck. All 29 checks passed.

**Against real OpenDeck** (2.14.3 built from source at 42d777d, debug build with the frontend
built in, under Xvfb, with its config and logs in a scratch folder). There was no Stream Deck,
so a small device plugin made for the test stood in for one: it declared a `DeviceNamespace`,
registered a 3 x 5 deck with two dials (`registerDevice`), sent `keyDown`/`keyUp`/
`encoderChange`/`encoderDown`/`encoderUp` on request, and recorded the pictures OpenDeck sent
it. Deck Link's keys were placed by writing OpenDeck's profile file before the start; the
settings page was driven through WebKit's remote inspector (`WEBKIT_INSPECTOR_HTTP_SERVER`).
Seen there:

- OpenDeck started `node plugin.mjs`; the plugin registered and got `willAppear` for every key.
- OpenDeck drew HubDeck's pictures on the keys and sent them to the deck; a key with nothing
  picked showed the plugin's icon.
- Presses of the deck's keys reached HubDeck as `down` and `up`; page and profile changes were
  read back from HubDeck. A refused run and a key with nothing picked showed OpenDeck's alert.
  A dial's turn and push reached HubDeck.
- The settings page loaded in OpenDeck's panel (one page per key, all at once), got the lists,
  and showed the problem when HubDeck was down. Picking an action, setting its page, and picking
  a control were stored by OpenDeck (read back from its profile file) and ran on the next press.
  **Refresh** worked. At 300 px wide the page stayed tidy.
- HubDeck quit and started again on a new port while OpenDeck ran: the next press went through.
  OpenDeck started before HubDeck: the keys got their pictures about 12 seconds after HubDeck
  came up, without a press.
- Installing as a copy, as a link (403 for icons and settings page without developer mode, fine
  with it), and from a zip through OpenDeck's install command.

Two changes came from that run: the settings page scrolled itself down to the picked row, hiding
the search and tabs in OpenDeck's short panel (now only the list scrolls, and the list fits the
panel's height); fallback titles were too wide at OpenDeck's default title size (now 8
characters a line).

**Not verified**: a real Stream Deck or Stream Deck +, push-to-talk (a test copy doesn't carry it
out; the push and release order is tested against the stand-in only), a Multi Action, OpenDeck
from Flathub, macOS and Windows, the message for a Node older than 22, OpenDeck versions other
than 2.14.3.

### Milestone 2 as first built (0.2.0, 2026-12-18)

A plugin in HubDeck's own format (`io.github.catjak.decklink.hubdeckPlugin`) with two actions,
**OpenDeck key** and **OpenDeck dial**, each a dropdown of key numbers of the deck **HubDeck
(Deck Link)**, which the owner had to fill in OpenDeck's window. It passed the stand-ins, a real
HubDeck test copy and real OpenDeck here (the details are in this file at commit a9ff8c5), and
was given up after the owner's try (above). What is kept from it: the deck in OpenDeck, the link
between the two plugins, the two rules against loops.

### Milestone 2 rebuilt (0.3.0, 2026-12-19)

How it is built:

- **HubDeck's half is a Stream Deck-format plugin**, `io.github.catjak.decklink.for-hubdeck.sdPlugin`
  (UUID `io.github.catjak.decklink.for-hubdeck`), with one action, **OpenDeck action**
  (`...for-hubdeck.opendeck`), and a settings page. HubDeck runs such plugins
  (`app/src-tauri/src/engine/sdplugins.rs`): it starts `node plugin.mjs -port ... -pluginUUID ...
  -registerEvent ... -info ...`, shows the settings page in a frame of its panel, and passes
  `willAppear`, `keyDown`/`keyUp`, `dialDown`/`dialUp`/`dialRotate`, `setImage`, `setTitle`,
  `setSettings` and `sendToPlugin`/`sendToPropertyInspector`. A plugin in HubDeck's own format
  gets a form HubDeck draws from its manifest and no page of its own, which is why the format
  changed. OpenDeck's half keeps its folder and action id, so keys set in 0.1 and 0.2 stay.
- **Each half knows its app.** HubDeck tells a plugin of one device with the id `hubdeck`. The
  OpenDeck half started by HubDeck, and the HubDeck half started by anything else, say so in the
  log and on their keys (**For OpenDeck**, **For HubDeck**) and do nothing else.
- **Picking.** The HubDeck plugin asks the OpenDeck plugin for two lists (`list`): the keys and
  dials of every profile of every deck but Deck Link's own, read from OpenDeck's profile files
  with their titles, a line of their settings and their pictures; and the actions of the
  installed plugins, read from their manifests. Keys that run Deck Link's own **HubDeck action**
  are left out and counted.
- **Running a picked action: a copy on Deck Link's deck.** Three ways were looked at. (i) Running
  the existing key itself: OpenDeck has no message for a plugin to press a key of a deck another
  plugin or OpenDeck itself drives (`src-tauri/src/events/inbound/`: `keyDown` is taken only for
  a device of the sender's own namespace), so this is not possible. (ii) A copy on the deck
  **HubDeck (Deck Link)**: OpenDeck has no message that makes an instance either, but it reads a
  deck's profile files when the deck registers. So Deck Link deregisters its deck (OpenDeck saves
  it), writes the deck's profile file with the new instance in it, and registers the deck under
  its next id (`vd-hubdeck-2`, `-3`, ...), because OpenDeck's window reads a deck's profile only
  the first time it sees an id; with the same id the new key ran but had no picture (tried in
  2.14.3). The files of ids no longer in use are removed. This is what 0.3.0 does. (iii) The
  owner drags actions onto the deck by hand: kept as the fallback, under **Deck Link's deck in
  OpenDeck**.
- **Only Deck Link's own deck's files are written**, never another deck's (unit test), and only
  when OpenDeck's `settings.json` names a version 2.14 or later 2.x, the format checked against
  2.14.3's source and files. Otherwise the plugin links, says why at the top of the page, and
  offers only (iii).
- **Places on the deck are managed by Deck Link.** 3 x 8 keys and 4 dials at first, more rows and
  dials as needed (up to 31 rows and 32 dials, OpenDeck's limits). The same original picked twice
  shares one copy. A place Deck Link made that no HubDeck control uses any more (asked from
  HubDeck's API) is taken off at the next pick, not within its first minute, and not when HubDeck
  did not answer. What the owner dragged there is never taken off.
- **A picked action's settings** show in HubDeck's page: the action's own settings page is
  fetched from OpenDeck's web server and connected to OpenDeck as OpenDeck's window would
  connect it (`registerPropertyInspector` for the copy's context). OpenDeck takes one such
  connection per action, and its window opens one for every action of the deck it shows; so
  while the window shows Deck Link's deck, HubDeck's page says so instead.
- **What is said.** The page's top message has a wording for every state (`lib/words.mjs`); the
  plugin logs a state once when it changes, a control's pick once, its first press that went
  through once, and a press that cannot go through once per reason. OpenDeck seen starting is not
  called a problem for 12 s. A press that cannot go through shows a warning sign on the control
  for 0.7 s (HubDeck only logs a plugin's `showAlert`).
- **The link file moved** to `<HubDeck's data folder>/deck-link/link.json`: HubDeck's file server
  gives every file of a plugin's folder to any local program, and the token must not be there.
- **No loops**, as before: a key or dial of Deck Link's deck is held while any HubDeck control
  holds it, and a **HubDeck action** on Deck Link's deck that would run Deck Link's own HubDeck
  action is not run.

**Against stand-ins** (`npm test`: 23 unit tests, 27 end-to-end checks of milestone 1, 39 deck
checks, all passed). `test/fake-hubdeck.mjs` hosts the HubDeck plugin as HubDeck's
`sdplugins.rs` does (the arguments, `-info`, which messages go where, pictures refused when too
big, look messages dropped for controls that left the screen) and plays the settings panel
(`FakePage`); `test/fake-opendeck.mjs` plays OpenDeck with a config folder of real profile files,
its window (which decks it has read, which settings pages it holds) and its web server. Covered
by `test/e2e-deck.mjs`: every state message, both start orders, either side restarted, a pick
from each list, presses, holds, a two-state action, two controls on one key, the dial, a knob, a
key on a dial and a dial on a key, controls of a page, of hub 2 and of a hold gesture, the first
press logged once, the settings page's data (shown, held by OpenDeck's window, none, a copy),
**Update from the original**, an action dragged onto the deck, an action taken off it, the deck
growing past 24 picks, originals gone or broken, OpenDeck not answering while the deck is changed
(put back as it was), the loop on a key and a dial, the deck asleep, the HubDeck plugin crashing
while a key is held, places taken off and kept, an OpenDeck version not checked (nothing
written), a wrong token, another program on the port, milestone 1 beside it, each half in the
wrong app, the 0.2 folder still installed, and no token in any log or status file.

**Against a real HubDeck test copy** (0.2.8 debug build from `feature/run-action` at 4b624b9,
`HUBDECK_AUTOMATION`, one hub of virtual modules, Xvfb; the plugin copied into its `plugins/`
before HubDeck started):

- `npm run check:hubdeck -- <data folder>`: 24 passed, 0 failed, 5 skipped (the hub-2 checks).
- `npm run check:hubdeck-deck -- <data folder> <pictures folder>`: 20 passed, 0 failed. The real
  OpenDeck plugin, driven by the stand-in OpenDeck, against the plugin HubDeck started: HubDeck
  lists the action, `link.json` outside the served folder and 0600, pictures on HubDeck's keys
  read back with `GET /api/deck/keys`, holds, two-state pictures, two controls, the dial and a
  knob, an action gone, the first press logged once, the loop, the plugin killed and started
  again by HubDeck, OpenDeck's side stopped (one line for three presses), no token in the logs.

**Against real OpenDeck and the real HubDeck test copy at once** (OpenDeck 2.14.3 at 42d777d,
debug build, with the starter pack and a stand-in Stream Deck + whose profiles held a **Run
Command** key, a **Toggle Action** of two commands, a **HubDeck action** and a **Run Command**
dial, and a second profile; both apps under Xvfb at twice the pixels; each window driven through
WebKit's remote inspector, HubDeck's controls pressed with `POST /api/test/input`). Seen:

- Installed by copying the folder and starting HubDeck: `Stream Deck plugin
  io.github.catjak.decklink.for-hubdeck 0.3.0 started`, `connected`, `Deck Link 0.3.0 started`.
  With 0.2's folder beside it: its line in both logs and the red box in the page; gone after the
  folder was deleted and HubDeck restarted.
- A key set to **OpenDeck action** in HubDeck's window (click, **Change**, **Deck Link**). The
  settings page in HubDeck's panel: 305 px wide in the 344 px panel, 273 px in the 312 px panel
  HubDeck uses under 1180 px of window. At both widths nothing was drawn past the edge and
  HubDeck did not have to make the page smaller (it shrinks a page when anything is). The first
  try at 273 px found a button that was too wide; it wraps now.
- Each message at the top: OpenDeck not found, the OpenDeck plugin not installed, too old (0.2.0),
  OpenDeck not running, linked.
- **Already set in OpenDeck** listed the four set keys and dials of the two profiles with their
  titles and pictures, and left out the **HubDeck action** key. Picked: the **Run Command** key
  (down and up each ran at the push and the release), the **Toggle Action** on two HubDeck keys
  (first, second, first, second action, whichever key was pressed), the dial for HubDeck's dial
  and a knob (turns of 3, -2 and 1, the knob's push and release), and a key of the profile
  OpenDeck was not showing.
- **Any OpenDeck action**: **Run Command** picked with one click, its two commands typed into its
  own settings page inside HubDeck's page, saved by OpenDeck (read back from the profile file)
  and run at the next press; **Open URL** the same way.
- OpenDeck's pictures on HubDeck's key screen (read back with `GET /api/deck/keys`), **No
  OpenDeck** on every such key while OpenDeck was away, **Pick again** after the action was
  deleted in OpenDeck's window.
- The loop: a **HubDeck action** dragged onto Deck Link's deck in OpenDeck's window and set to a
  HubDeck key that runs an OpenDeck action, then picked for another HubDeck key: three presses,
  nothing ran, one line. While OpenDeck's window showed Deck Link's deck, HubDeck's page said that
  the window has the settings open.
- Milestone 1 beside it: a key of the stand-in Stream Deck set to a HubDeck key that runs an
  OpenDeck action, in OpenDeck's own settings page: held, it ran the command's down, let go, its
  up, and it showed HubDeck's picture.
- HubDeck quit and started (twice), OpenDeck quit and started (twice, once with its window
  hidden: picks and presses worked with the window hidden), HubDeck's plugin stopped by hand
  (HubDeck started it again after 4 s): linked again each time within seconds, the deck under the
  same id, pictures back. A place no control used any more was used for the next pick.
- Each folder in the wrong app: one line each, naming the right folder.

**Only read in source, not tried**: a real key press reaching a Stream Deck-format plugin (the
test input goes the same way through HubDeck's engine); HubDeck on `personal/multi-hub-linux`
(0.2.5 has the same plugin host and settings frame; hub 2's controls come as `h2/...`, which the
stand-in covers); HubDeck's **Install a Stream Deck plugin...** button as another way to install
(it takes a `.streamDeckPlugin` or `.zip` of the folder); HubDeck's plugins folder and log on a
normal Linux install, macOS and Windows; where OpenDeck from Flathub keeps its config and logs.

**Not verified**: anything on the owner's machine; a real HubDeck deck (the pictures on real
keys and the round dial, real presses); a real Stream Deck beside it; the deck growing past 24
places, an OpenDeck version outside 2.14 to 2.x, and a broken original in real OpenDeck (the
stand-ins cover them); the settings pages of OpenDeck plugins other than the starter pack's inside
HubDeck's page; OpenDeck from Flathub, macOS and Windows; keyboard focus with a real keyboard
(the order and Enter on a row were checked through the inspector).

**A second run on 2026-12-19, of the committed 0.3.0**, on a fresh HubDeck test copy (the 0.2.8
debug build of `feature/run-action`, under Xvfb, the plugin installed by copying its folder):
`npm test` passed (23 unit tests, 27 + 39 checks, stand-ins); `node test/hubdeck-deck-check.mjs`
20 passed, 0 failed (real HubDeck, stand-in OpenDeck); `node test/hubdeck-check.mjs` 24 passed,
0 failed, 5 skipped (one hub), once HubDeck's `plugins/example-counter` was in the test copy's
plugins folder: without it one check of the lists fails, as it asks for that plugin. The runs
with a real OpenDeck above were not repeated; their screenshots were looked at.

**A second run on 2026-12-19, of the committed 0.4.0**, before it went to `main`: `npm test`
passed (23 unit tests, 27 + 39 checks, 29 Python tests, 16 StreamController checks; stand-ins);
on a fresh HubDeck test copy (the 0.2.8 debug build of `feature/run-action`, under Xvfb, the
plugin and HubDeck's `plugins/example-counter` copied in) `node test/hubdeck-deck-check.mjs`
20 passed, 0 failed, and `node test/hubdeck-check.mjs` 24 passed, 0 failed, 5 skipped (one hub).
The run in the real StreamController was not repeated; its screenshots were looked at, and the
plugin's code was read for what it writes: its own status file, its own page file, its own
settings, and through StreamController only the page of Deck Link's own deck.

## Next steps

**0.4.1 on the owner's computer.** One Stream Deck is held by one app at a time (README, "One
Stream Deck, one app"): quit StreamController from its menu before the OpenDeck steps. Switch
HubDeck's `run` on first (`docs/TESTING.md`, step 1).
Then steps 1 to 17 (StreamController; step 4 settles what was only read in the Flatpak's source;
steps 5, 6 and 9 have the new settings, the fields and the `run` switch), then steps 18, 20, 22,
26, 31, 32 and 38 (OpenDeck still works). Copy all three plugin folders again, from their new
places (step 2).

**After that**: the answers to the questions under "Open points (0.4.1)" and "Open points
(0.4.0)"; then, once everything is done, the pull request of HubDeck's `feature/run-action` and Deck Link's `main`.

## Open points

Milestone 2 (0.3.0):

- **A copy does not follow its original.** Changing the key on the Stream Deck later does not
  change what HubDeck runs until **Update from the original** is pressed, and a toggle's state is
  the copy's own. Following by itself would need OpenDeck to tell plugins of changes to other
  plugins' keys, which it does not.
- **OpenDeck's window and the settings of Deck Link's deck.** While the window shows the deck
  **HubDeck (Deck Link)**, it holds the settings pages of that deck's actions, and HubDeck's page
  can only say so. Not looked at: whether OpenDeck's window, showing that deck, jumps to another
  deck when a pick in HubDeck gives the deck its next id.
- **The inner actions of a Multi Action or Toggle Action** cannot be set from HubDeck's page (its
  page says the action has no settings); they are set on the original key in OpenDeck, then
  **Update from the original**.
- **An action's own settings page runs inside Deck Link's page**, with that page's origin
  (HubDeck's file server), not OpenDeck's. It is code of a plugin the owner installed in OpenDeck,
  and it was needed so that Deck Link's page can make the call OpenDeck's window makes
  (`connectElgatoStreamDeckSocket`). A page that fetches its own files with requests the browser
  checks by origin may not work there; the starter pack's pages do.
- **The deck's id changes with every pick** (`vd-hubdeck-2`, ...). The profile files of the last
  two ids are kept, older ones removed. OpenDeck's own per-device settings for the deck (a
  brightness, a chosen profile) start anew with each id.
- **Only the profile Deck Link's deck shows is carried to its next id** (read in
  `lib/deck.mjs`, `#change`; not tried). Another profile made for that deck in OpenDeck's window
  is removed with the older ids' files, two picks later.
- **Above 1200 px of height HubDeck's panel stops growing the page** (`Inspector.tsx`), and the
  rest scrolls inside the page. The two sections at the bottom open one at a time to stay under
  it; a very tall settings page of an action can still pass it.
- **OpenDeck's built-in pictures** (the icon of Toggle Action and Multi Action) are inside
  OpenDeck's program, not in a file, so those rows of **Already set in OpenDeck** have an empty
  square; the picture OpenDeck draws shows once the key is picked.
- **HubDeck gives a Stream Deck-format plugin no short alert** (`showAlert` is only logged at
  debug level: `engine/mod.rs`), so a press that cannot go through draws a warning sign for 0.7 s
  with `setImage`. How that looks on the real deck is not seen.
- **HubDeck does not keep a plugin's own output** (stdout, stderr). The plugin's lines before it
  joins HubDeck (an old Node, not started by HubDeck) are lost there; it also writes them to
  `status.json` in its folder. After joining, its lines are in HubDeck's log.
- **HubDeck's file server gives every file of a plugin's folder to any local program.** That is
  why the link file is not in the plugin's folder. `status.json` and `debug.txt` there hold no
  secret.
- **HubDeck tells Stream Deck-format plugins that Linux is `mac`**, and only starts a plugin whose
  manifest lists `mac` under `OS` on Linux (`sdplugins.rs`). The manifest lists both, and the
  plugin uses Node's own `process.platform`.
- **Which `node` HubDeck takes** (`sdplugins.rs`, `find_node`): the first on the `PATH` it was
  started with, then `/usr/local/bin`, `/usr/bin`, Volta, `~/.local/bin` and nvm's versions
  (sorted as text, so 9 comes before 22), then one in HubDeck's data folder; fnm is not looked
  for. It does not check the version: with an older Node first, the plugin stops and says so in
  `status.json`. The owner's log shows Node 22 was found there.
- **Whether OpenDeck runs is seen on Linux only** (from `/proc`); on macOS and Windows the page
  says "OpenDeck is not running" also when it runs without having started Deck Link's plugin.
- **OpenDeck opens a key's settings page when its window loads, not when the key is clicked**, so
  the lists of **HubDeck action** can be as old as the window; **Refresh** reads them again. Seen
  in the real build; milestone 1 was left as it is.

Earlier points that still stand:

- **A System monitor set to show its next value** is refused off the deck like a timer; the list
  does not mark it "only on HubDeck's deck" yet.
- **HubDeck kills its plugins with SIGKILL** when it stops them (`engine/plugins.rs`, `stop`), so
  the HubDeck plugin cannot remove its `link.json` then. The old file does no harm (the OpenDeck
  plugin's connection is refused, one log line) and the next start replaces it.
- **OpenDeck doesn't start a plugin again that stopped on its own** (2.14.3: no such code in
  `src-tauri/src/plugins/mod.rs`; tried). HubDeck's controls then say **No OpenDeck** until
  OpenDeck restarts, or Deck Link is reloaded under **Plugins** (developer mode).
- **The device namespace `vd`.** OpenDeck keeps one plugin per namespace and a later plugin with
  the same one takes it over silently (`plugins/mod.rs`: `DEVICE_NAMESPACES.insert`). Which
  namespaces other device plugins use was not looked up.
- **HubDeck adds up queued turns** of a control (`engine/mod.rs`, `coalesce_turns`): +3 and -1
  sent quickly reach OpenDeck as +2. `check:hubdeck-deck` spaces its turns 300 ms for that.
- **Two OpenDecks at once** (say a native one and a Flatpak one) would take turns on the link: a
  newer OpenDeck plugin that proves itself takes the place of the older, which tries again 3 s
  later.
- **HubDeck's `docs/PLUGINS.md` names no plugins folder for Linux.** The README here gives the one
  read in HubDeck's source.
- **Pictures of a HubDeck action don't follow HubDeck live.** They are drawn when a key appears,
  its settings change or **Refresh** is pressed. Following HubDeck's state would need HubDeck to
  tell of changes, or polling.
- **72 x 72 pictures** look soft on OpenDeck's 144 x 144 keys. HubDeck draws keys at 72
  (`render.rs`, `KEY_PX`); a bigger size would need a change in HubDeck's `preview`.
- **On a dial** OpenDeck's `$X1` layout shows the action's name ("HubDeck action") above
  HubDeck's picture. A layout of Deck Link's own could drop it.
- **An action picked under "Any HubDeck action" runs on hub 1** (HubDeck's `run` with
  `{action}`: `engine/run.rs`, "an action runs on hub 1"); for hub 2, pick a control of hub 2.
- **A fader's slide** is not sent; only presses and turns.
- **OpenDeck tells Node plugins `"platform": "windows"`** in `-info`, even on Linux (OpenDeck
  `src-tauri/src/plugins/mod.rs` calls `make_info(..., true)` for Node). Deck Link uses Node's
  own `process.platform` instead.
- **Neither settings page has an automated test of how it looks.** What the pages send and get is
  tested against the stand-ins; how they look was checked by hand in real OpenDeck and in
  HubDeck's real window.
- **Flatpak**: the plugins folder path is inferred from OpenDeck's paths, and that the host's
  `node` can reach OpenDeck's and HubDeck's `127.0.0.1` ports is assumed. The owner's log shows
  the two plugins linking on their machine, whichever way OpenDeck is installed there.
