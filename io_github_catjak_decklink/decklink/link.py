# The link between Deck Link's StreamController plugin and Deck Link's HubDeck plugin: the client
# side of lib/link.mjs (which both Node plugins share), in Python with the standard library only.
#
# - The connection: TCP on 127.0.0.1, one JSON object per line.
# - Where to find it: HubDeck's Deck Link plugin listens on a port the system picks and writes the
#   port and a new random token to `link.json` in the folder `deck-link/streamcontroller` of HubDeck's
#   data folder, readable by this user only. This side reads the file and connects; it reads the
#   file again until it is connected, and after the connection ends.
# - The token never crosses the connection: the listener sends a random nonce, this side answers
#   HMAC-SHA256(token, "streamcontroller:" + nonce) and a nonce of its own, and the listener answers
#   HMAC-SHA256(token, "hubdeck:" + that nonce). Each side so knows that the other read the same
#   file. ("opendeck:" is OpenDeck's plugin's side: the two never take each other's place.)

import hashlib
import hmac
import json
import os
import secrets
import socket
import threading

LINK_FILE = "link.json"
LINK_VERSION = 1
SIDE = "streamcontroller"

# Longest line taken (a picture is a data URI).
MAX_LINE = 8_000_000
HANDSHAKE_S = 3.0


def proof(token, side, nonce):
    """The answer that proves knowing the token, for one side and the other side's nonce."""
    return hmac.new(str(token).encode("utf-8"), f"{side}:{nonce}".encode("utf-8"), hashlib.sha256).hexdigest()


def same_text(a, b):
    return hmac.compare_digest(str(a or "").encode("utf-8"), str(b or "").encode("utf-8"))


class LinkClient:
    """
    Finds `link.json` (`find()` gives its path, or None), connects, proves itself and checks the
    other side's proof; when that fails or the connection ends, it tries again every `retry`
    seconds. Calls `on_up(info)`, `on_down()` and `on_message(message)` from its own thread. `log` is
    told of changes only, never of each try.
    """

    def __init__(self, find, log=None, retry=3.0, side=SIDE, on_up=None, on_down=None, on_message=None):
        self._find = find
        self._log = log or (lambda line: None)
        self._retry = retry
        self._side = side
        self.on_up = on_up
        self.on_down = on_down
        self.on_message = on_message
        self._socket = None
        self._up = False
        self._stopped = False
        self._said = None
        self._wake = threading.Event()
        self._send_lock = threading.Lock()
        self._thread = None

    @property
    def connected(self):
        return self._up

    def start(self):
        self._stopped = False
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._loop, name="DeckLinkLink", daemon=True)
        self._thread.start()

    def soon(self):
        """Try now instead of at the next turn (e.g. HubDeck's folder setting changed)."""
        self._wake.set()

    def close(self):
        self._stopped = True
        self._wake.set()
        s = self._socket
        if s is not None:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            try:
                s.close()
            except OSError:
                pass

    def send(self, message):
        s = self._socket
        if not self._up or s is None:
            return
        data = (json.dumps(message, separators=(",", ":")) + "\n").encode("utf-8")
        try:
            with self._send_lock:
                s.sendall(data)
        except OSError:
            pass

    def _say(self, key, line):
        if self._said == key:
            return
        self._said = key
        if line:
            self._log(line)

    def _loop(self):
        while not self._stopped:
            try:
                self._attempt()
            except Exception as e:  # noqa: BLE001 - the loop goes on whatever one try did
                self._say(f"error:{e}", f"link: {e}")
            if self._stopped:
                break
            self._wake.wait(self._retry)
            self._wake.clear()

    def _attempt(self):
        path = self._find()
        if not path:
            self._say("no-plugin", None)
            return
        try:
            with open(path, "r", encoding="utf-8") as f:
                found = json.load(f)
        except (OSError, ValueError):
            self._say(f"no-file:{path}", f"HubDeck's Deck Link plugin is installed but not running (no {path}): is HubDeck running?")
            return
        port = found.get("port") if isinstance(found, dict) else None
        token = found.get("token") if isinstance(found, dict) else None
        if not isinstance(port, int) or isinstance(port, bool) or port < 1 or port > 65535 or not isinstance(token, str) or not token:
            self._say(f"bad-file:{path}", f"{path} has no port or no token; waiting for HubDeck to start its Deck Link plugin again.")
            return
        self._connect(port, token, path)

    def _connect(self, port, token, path):
        try:
            s = socket.create_connection(("127.0.0.1", port), timeout=HANDSHAKE_S)
        except OSError as e:
            self._say(f"down:{port}", f"HubDeck's Deck Link plugin does not answer on port {port} ({e.strerror or e}): is HubDeck running?")
            return
        s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        mine = secrets.token_hex(16)
        buffer = b""
        proven = False
        try:
            while True:
                try:
                    chunk = s.recv(65536)
                except socket.timeout:
                    if not proven:
                        self._say(f"quiet:{port}", f"the program on port {port} did not answer as HubDeck's Deck Link plugin does; not linked.")
                        return
                    continue
                except OSError:
                    break
                if not chunk:
                    break
                buffer += chunk
                if len(buffer) > MAX_LINE and b"\n" not in buffer:
                    self._log("link: a line too long from HubDeck's side; dropped.")
                    break
                while b"\n" in buffer:
                    line, buffer = buffer.split(b"\n", 1)
                    if not line.strip():
                        continue
                    try:
                        m = json.loads(line.decode("utf-8"))
                    except ValueError:
                        self._log("link: not JSON from HubDeck's side; dropped.")
                        continue
                    if not isinstance(m, dict) or not isinstance(m.get("type"), str):
                        self._log("link: not a message from HubDeck's side; dropped.")
                        continue
                    if proven:
                        self._deliver(m)
                        continue
                    if m["type"] == "refused":
                        self._say(f"refused:{path}", f"HubDeck's Deck Link plugin on port {port} refused the link: the token in {path} is not its own (an old copy of the file?); trying again.")
                        return
                    if m["type"] == "hello" and isinstance(m.get("nonce"), str):
                        hello = {"type": "hello", "version": LINK_VERSION, "nonce": mine, "proof": proof(token, self._side, m["nonce"])}
                        s.sendall((json.dumps(hello) + "\n").encode("utf-8"))
                        continue
                    if m["type"] == "welcome" and same_text(m.get("proof"), proof(token, "hubdeck", mine)):
                        proven = True
                        s.settimeout(None)
                        self._socket = s
                        self._up = True
                        self._said = None
                        self._log(f"linked to HubDeck's Deck Link plugin (port {port}).")
                        if self.on_up:
                            self.on_up({"version": m.get("version")})
                        continue
                    self._say(f"proof:{port}", f"the program on port {port} did not prove it is HubDeck's Deck Link plugin; not linked.")
                    return
        finally:
            try:
                s.close()
            except OSError:
                pass
            if proven:
                self._socket = None
                self._up = False
                self._said = None
                if not self._stopped:
                    self._log("the link to HubDeck's Deck Link plugin closed; trying again.")
                if self.on_down:
                    self.on_down()

    def _deliver(self, m):
        if not self.on_message:
            return
        try:
            self.on_message(m)
        except Exception as e:  # noqa: BLE001 - a message that could not be handled must not end the link
            self._log(f"from HubDeck: {e!r}")


def link_file(data_folder):
    """Where HubDeck's Deck Link plugin writes the link file for StreamController."""
    return os.path.join(data_folder, "deck-link", SIDE, LINK_FILE)
