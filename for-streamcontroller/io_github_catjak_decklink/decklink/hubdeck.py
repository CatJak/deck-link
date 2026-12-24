# The HubDeck side of Deck Link's StreamController plugin: where HubDeck keeps its local API's port
# and token, and the HTTP calls the plugin makes (catalog, profiles, preview, run). The same as
# lib/hubdeck.mjs of the OpenDeck plugin, in Python; nothing here knows about StreamController.
#
# HubDeck writes `api-token` and `api-http-port` into its data folder when it starts (HubDeck:
# app/src-tauri/src/engine/plugins.rs, `start`). The folder is Tauri's app data folder for the
# identifier `dev.hubdeck.app` (app/src-tauri/tauri.conf.json).
#
# Only the standard library: http.client talks to 127.0.0.1 directly and never through a proxy set
# in the environment (urllib would).

import http.client
import json
import os
import socket
import sys
import threading

HUBDECK_ID = "dev.hubdeck.app"

# The environment variable that names HubDeck's data folder (for tests and unusual setups).
FOLDER_ENV = "DECKLINK_HUBDECK_FOLDER"


def default_folders(env=None, platform=None, home=None):
    """
    Where HubDeck's data folder may be, most likely first. On Linux both `$XDG_DATA_HOME` and
    `~/.local/share` are tried: StreamController's Flatpak sets `XDG_DATA_HOME` to a folder of its
    own (`~/.var/app/com.core447.StreamController/data`) while HubDeck runs outside it, and the
    Flatpak may read the whole home folder (its manifest has `--filesystem=home`).
    """
    env = os.environ if env is None else env
    platform = sys.platform if platform is None else platform
    home = home or os.path.expanduser("~")
    if platform.startswith("win"):
        return [os.path.join(env["APPDATA"], HUBDECK_ID)] if env.get("APPDATA") else []
    if platform == "darwin":
        return [os.path.join(home, "Library", "Application Support", HUBDECK_ID)]
    folders = []
    if env.get("XDG_DATA_HOME"):
        folders.append(os.path.join(env["XDG_DATA_HOME"], HUBDECK_ID))
    folders.append(os.path.join(home, ".local", "share", HUBDECK_ID))
    seen = []
    for folder in folders:
        if folder not in seen:
            seen.append(folder)
    return seen


def _as_listed(address, family):
    """An address as /proc/net/tcp and tcp6 write it: each four bytes as one number of this computer, in hex."""
    raw = socket.inet_pton(family, address)
    return "".join(f"{int.from_bytes(raw[i:i + 4], sys.byteorder):08X}" for i in range(0, len(raw), 4))


# Who hears a connection to 127.0.0.1: a program that listens there, or on every address.
_HEARS = {
    "tcp": {_as_listed("127.0.0.1", socket.AF_INET), _as_listed("0.0.0.0", socket.AF_INET)},
    "tcp6": {_as_listed("::ffff:127.0.0.1", socket.AF_INET6), _as_listed("::", socket.AF_INET6)},
}


def another_user_listens(port, folder="/proc/net", uid=None):
    """
    Whether what listens on this port of 127.0.0.1 belongs to another user of this computer, from
    Linux's lists of sockets (Documentation/networking/proc_net_tcp.rst: the local address, the
    state, 0A for listening, and the socket's user). False when they do not say: another system, no
    such list, nothing that listens there. In a Flatpak this user has the same number as outside,
    and all others are shown as 65534 (user_namespaces(7), "overflow").
    """
    end = f":{port:04X}"
    others = False
    for name, hears in _HEARS.items():
        try:
            with open(os.path.join(folder, name), encoding="ascii", errors="replace") as f:
                for line in f:
                    if end not in line:
                        continue
                    fields = line.split()
                    if len(fields) > 7 and fields[3] == "0A" and fields[1].endswith(end) and fields[1][:-len(end)] in hears:
                        if int(fields[7]) == (os.getuid() if uid is None else uid):
                            return False
                        others = True
        except (OSError, ValueError):
            continue
    return others


class HubDeckError(Exception):
    """
    Something that went wrong talking to HubDeck. `kind` says what: `no-folder` (no data folder with
    a token), `not-running` (nothing answers on the port), `timeout`, `token` (HubDeck refused the
    token), `no-run` (a HubDeck without `run`), `run-off` (`run` is switched off in HubDeck's
    settings), `refused` (HubDeck answered 400 or 404: it cannot run that), `http` (another answer),
    `bad-answer` (not HubDeck's JSON). The message is for people and never holds the token. `about`:
    what the log says once and not again until something else is wrong (the kind, if not given).
    """

    def __init__(self, kind, message, status=None, answer=None, about=None):
        super().__init__(message)
        self.kind = kind
        self.about = about or kind
        self.status = status
        self.answer = answer


# The switch for `run` in HubDeck's window, as HubDeck names it (HubDeck: app/src/i18n.ts,
# `plugins.run`), and where it is.
RUN_SWITCH = "Let other programs run your controls and actions"
RUN_SWITCH_PLACE = "Settings > Plugins, under Advanced"
RUN_OFF = f"HubDeck's switch \"{RUN_SWITCH}\" is off. Switch it on in HubDeck's {RUN_SWITCH_PLACE}; nothing has to be restarted."
NO_RUN = "This HubDeck has no `run` (it took the request and did nothing): it needs a build with `run`."

# Kinds that mean HubDeck could not be reached at all (as opposed to an answer it gave).
UNREACHABLE = {"no-folder", "not-running", "timeout", "token"}


def _read_text(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""


class HubDeck:
    """
    A client of one HubDeck's local HTTP API on 127.0.0.1. Safe to use from several threads.

    - `folder`: HubDeck's data folder, or empty to look for it (`DECKLINK_HUBDECK_FOLDER`, then
      `default_folders`).
    - `log(line)`: told when HubDeck stops or starts answering, once per change, never per request.
    - `on_back`: called when HubDeck answers again after it could not be reached.
    - `sockets`: where Linux lists the TCP sockets.
    """

    def __init__(self, folder="", env=None, log=None, platform=None, home=None, sockets="/proc/net"):
        self._folder = folder or ""
        self._env = os.environ if env is None else env
        self._log = log or (lambda line: None)
        self._platform = platform
        self._home = home
        self._sockets = sockets
        self._conn = None
        self._health = None
        self._lock = threading.Lock()
        self.on_back = None

    def set_folder(self, folder):
        """Use another data folder from now on (empty: look for it)."""
        folder = folder or ""
        with self._lock:
            if folder == self._folder:
                return
            self._folder = folder
            self._conn = None
            self._health = None

    def candidates(self):
        """The folders looked at, in order."""
        if self._folder:
            return [self._folder]
        if self._env.get(FOLDER_ENV):
            return [self._env[FOLDER_ENV]]
        return default_folders(env=self._env, platform=self._platform, home=self._home)

    def folder(self):
        """The data folder in use: the first candidate that has HubDeck's token (None: none has)."""
        for folder in self.candidates():
            if os.path.exists(os.path.join(folder, "api-token")):
                return folder
        return None

    def _read(self):
        folder = self.folder()
        if not folder:
            raise HubDeckError("no-folder", f"HubDeck's data folder was not found (looked in {', '.join(self.candidates())}). Start HubDeck once, or set its folder in Deck Link's settings.")
        token = _read_text(os.path.join(folder, "api-token"))
        port_text = _read_text(os.path.join(folder, "api-http-port"))
        if not token:
            raise HubDeckError("no-folder", f"HubDeck's token file in {folder} is empty or unreadable.")
        try:
            port = int(port_text)
        except ValueError:
            port = 0
        if port < 1 or port > 65535:
            raise HubDeckError("not-running", f"HubDeck's port file in {folder} is missing or wrong: is HubDeck running?")
        return {"folder": folder, "port": port, "token": token}

    def _healthy(self, conn):
        back = False
        with self._lock:
            if self._health != "ok":
                back = self._health is not None
                if back:
                    self._log(f"HubDeck answers again (port {conn['port']}).")
                else:
                    self._log(f"HubDeck found in {conn['folder']} (port {conn['port']}).")
            self._health = "ok"
        if back and self.on_back:
            try:
                self.on_back()
            except Exception as e:  # noqa: BLE001 - a listener's mistake must not break the request
                self._log(f"after HubDeck came back: {e!r}")

    def away(self):
        """Whether the last request found HubDeck not answering (False before the first one)."""
        with self._lock:
            return self._health not in (None, "ok")

    def _unhealthy(self, error):
        with self._lock:
            if self._health != error.about:
                self._log(str(error))
            self._health = error.about

    def _send(self, conn, method, path, body, timeout):
        # The port is HubDeck's only while it runs. When it has quit, any program of any user may
        # listen there, and the token would go to it with the request. This user's own programs can
        # read the token's file anyway.
        if another_user_listens(conn["port"], self._sockets):
            raise HubDeckError("not-running", f"HubDeck is not running. Port {conn['port']}, where it was, belongs to another user of this computer: nothing is sent to it.", about="another-user")
        headers = {"Authorization": f"Bearer {conn['token']}"}
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        client = http.client.HTTPConnection("127.0.0.1", conn["port"], timeout=timeout)
        try:
            client.request(method, path, body=data, headers=headers)
            response = client.getresponse()
            text = response.read().decode("utf-8", "replace")
            status = response.status
        except TimeoutError:
            raise HubDeckError("timeout", f"HubDeck did not answer within {timeout:g} s (port {conn['port']}).") from None
        except OSError:
            raise HubDeckError("not-running", f"HubDeck is not running (nothing answers on port {conn['port']}).") from None
        except http.client.HTTPException:
            raise HubDeckError("bad-answer", f"Port {conn['port']} does not answer as HubDeck does. Is another program on HubDeck's old port?") from None
        finally:
            client.close()
        try:
            answer = json.loads(text) if text else {}
        except ValueError:
            raise HubDeckError("bad-answer", f"Port {conn['port']} does not answer as HubDeck does (status {status}, not JSON). Is another program on HubDeck's old port?", status=status) from None
        if status == 401:
            raise HubDeckError("token", f"HubDeck refused the token in {conn['folder']} (401). Is that folder this HubDeck's?", status=401, answer=answer)
        return status, answer

    def request(self, method, path, body=None, timeout=4.0):
        """
        One request; `(status, answer)` for any answer HubDeck gives except 401. HubDeck gets a new
        port at each start, and a new token when its data is new: when nothing answers, or the token
        is refused, the files are read again and, if they changed, the request is sent once more. A
        request that timed out is not sent again (it may have been carried out).
        """
        conn = self._conn
        try:
            if conn is None:
                conn = self._conn = self._read()
            result = self._send(conn, method, path, body, timeout)
            self._healthy(conn)
            return result
        except HubDeckError as first:
            if first.kind not in ("not-running", "token", "bad-answer", "no-folder"):
                self._unhealthy(first)
                raise
            try:
                fresh = self._read()
            except HubDeckError as e:
                self._conn = None
                self._unhealthy(e)
                raise
            if conn is not None and fresh == conn:
                self._unhealthy(first)
                raise
            self._conn = fresh
            try:
                result = self._send(fresh, method, path, body, timeout)
            except HubDeckError as second:
                self._unhealthy(second)
                raise
            self._healthy(fresh)
            return result

    def _get(self, path):
        status, answer = self.request("GET", path)
        if status != 200:
            reason = answer.get("error") if isinstance(answer, dict) else None
            raise HubDeckError("http", f"HubDeck answered {status} to GET {path}: {reason or 'no reason given'}", status=status, answer=answer)
        return answer

    def catalog(self):
        """`GET /api/catalog`: `{actions: [{id, name, group, description, inputs, params, icon}], ...}`."""
        return self._get("/api/catalog")

    def profiles(self):
        """`GET /api/profiles`: `{profiles: [{id, name, hubs, draft, ...}], active, home, shown}`."""
        return self._get("/api/profiles")

    def profile(self, profile_id):
        """`GET /api/profiles/<id>`: the whole profile, `{id, name, pages?, controls: {<control>: binding}}`."""
        from urllib.parse import quote

        return self._get(f"/api/profiles/{quote(str(profile_id), safe='')}")

    def state(self):
        """`GET /api/state`: profiles, the active one, its page, what each hub shows."""
        return self._get("/api/state")

    def preview(self, body):
        """
        `POST /api/preview`: HubDeck's picture of a binding (`{profile, control}`) or of a look
        (`{look}`), as `{screen, svg, png}` with `png` in base64.
        """
        status, answer = self.request("POST", "/api/preview", body, timeout=8.0)
        if status == 200 and isinstance(answer, dict) and isinstance(answer.get("png"), str):
            return answer
        reason = answer.get("error") if isinstance(answer, dict) else None
        raise HubDeckError("refused" if status in (400, 404) else "http", reason or f"HubDeck answered {status} to preview", status=status, answer=answer)

    def apps(self):
        """`GET /api/apps`: `{installed: [{name, target, exe, source}], recent: [{exe, title, running}]}`."""
        return self._get("/api/apps")

    def games(self):
        """`GET /api/games`: `[{name, target, exe, source}]`."""
        return self._get("/api/games")

    def playlists(self):
        """`GET /api/spotify/playlists`: `{connected, playlists: [{name, playlist}]}`; HubDeck may ask Spotify first, so it gets longer."""
        status, answer = self.request("GET", "/api/spotify/playlists", timeout=8.0)
        if status != 200:
            raise HubDeckError("http", f"HubDeck answered {status} to GET /api/spotify/playlists", status=status, answer=answer)
        return answer

    def add_image(self, body):
        """
        `POST /api/images`: gives HubDeck a picture to keep (`{base64}`: a PNG, JPEG, GIF or WebP
        file; `{svg}`: an SVG's text) and returns the name HubDeck gave it.
        """
        status, answer = self.request("POST", "/api/images", body, timeout=15.0)
        if status == 200 and isinstance(answer, dict) and isinstance(answer.get("name"), str) and answer["name"]:
            return answer["name"]
        reason = answer.get("error") if isinstance(answer, dict) else None
        raise HubDeckError("refused" if status == 400 else "http", reason or f"HubDeck answered {status} to a picture", status=status, answer=answer)

    def run(self, body):
        """
        `POST /api/run`. HubDeck answers 200 once it has taken the run, 400 or 404 when it cannot
        run it (its reason in `error`), 403 while `run` is switched off in its settings. A HubDeck
        without `run` takes any `POST /api/<event>` with 202 (a generic route that does nothing with
        it), so 202 means "this HubDeck has no run".
        """
        status, answer = self.request("POST", "/api/run", body, timeout=4.0)
        if status == 200:
            return answer
        if status == 202:
            raise HubDeckError("no-run", NO_RUN, status=status, answer=answer)
        if status == 403:
            raise HubDeckError("run-off", RUN_OFF, status=status, answer=answer)
        reason = answer.get("error") if isinstance(answer, dict) else None
        raise HubDeckError("refused" if status in (400, 404) else "http", reason or f"HubDeck answered {status}", status=status, answer=answer)

    def run_state(self):
        """
        How `run` stands in this HubDeck, without running anything: an empty run is refused with
        400 by one that has it switched on ("on"), with 403 by one that has it switched off ("off"),
        and taken with 202 by one that has no `run` at all ("none") (HubDeck: engine/run.rs, `check`).
        """
        status, _ = self.request("POST", "/api/run", {}, timeout=4.0)
        return "none" if status == 202 else "off" if status == 403 else "on"

    def has_run(self):
        """Whether this HubDeck has `run`, switched on or not."""
        return self.run_state() != "none"
