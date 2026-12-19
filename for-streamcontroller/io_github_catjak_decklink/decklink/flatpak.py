# StreamController as a Flatpak (com.core447.StreamController): what its sandbox lets Deck Link do.
# Flatpak writes /.flatpak-info into every sandbox, an ini file whose [Context] says what the app
# may use (`shared=network;ipc;`, `filesystems=home;...`). StreamController's manifest asks for
# `--share=network` and `--filesystem=home` (com.core447.StreamController.yml in its source), which
# is all Deck Link needs: HubDeck's files in ~/.local/share/dev.hubdeck.app and 127.0.0.1. A user
# override can take either away; then these say which command gives it back.

import configparser
import os

FLATPAK_ID = "com.core447.StreamController"
NETWORK_COMMAND = f"flatpak override --user --share=network {FLATPAK_ID}"
FOLDER_COMMAND = f"flatpak override --user --filesystem=~/.local/share/dev.hubdeck.app:ro {FLATPAK_ID}"


def flatpak_info(path="/.flatpak-info"):
    """`{app, network, filesystems}` inside a Flatpak, None outside one."""
    if not os.path.exists(path):
        return None
    parser = configparser.ConfigParser(interpolation=None)
    try:
        parser.read(path, encoding="utf-8")
    except (OSError, configparser.Error):
        return {"app": "", "network": None, "filesystems": []}
    shared = [s for s in parser.get("Context", "shared", fallback="").split(";") if s]
    filesystems = [s for s in parser.get("Context", "filesystems", fallback="").split(";") if s]
    return {"app": parser.get("Application", "name", fallback=""), "network": "network" in shared, "filesystems": filesystems}


def hint(info, problem):
    """What to run when the sandbox is in the way of a problem of the HubDeck client ("no-folder", "not-running"), or None."""
    if not info:
        return None
    if info.get("network") is False and problem in ("not-running", "timeout"):
        return f"StreamController's Flatpak may not use the network, which Deck Link needs to reach HubDeck on 127.0.0.1. Allow it with: {NETWORK_COMMAND} — then restart StreamController."
    if problem == "no-folder":
        return f"StreamController runs as a Flatpak: if HubDeck's data folder is ~/.local/share/dev.hubdeck.app and was not found, StreamController may not be allowed to read it. Allow it with: {FOLDER_COMMAND} — then restart StreamController."
    return None
