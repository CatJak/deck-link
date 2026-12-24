# HubDeck's picture of a key, sharp on any key size. HubDeck answers `POST /api/preview` with a PNG
# of 72 x 72 and with the drawing it was made from, an SVG (HubDeck: app/src-tauri/src/engine/api.rs
# `preview`, render.rs `key_svg`). StreamController scales a picture to the deck's keys (96 x 96 on a
# Stream Deck XL, 120 x 120 on a +), so the drawing is drawn here, larger than any key.
#
# With librsvg, which GNOME's runtime has and so StreamController's Flatpak: CairoSVG, which
# StreamController itself uses, leaves out the shadow of a label over a picture and draws a label's
# dark edge over its letters.

import base64
import collections
import ctypes
import hashlib
import html
import io
import os
import re
import threading
from concurrent.futures import ThreadPoolExecutor

# The size a key is drawn at; StreamController scales it down.
SIZE = 288
# The size of HubDeck's PNG of a key, and of the drawing's own units.
KEY = 72
# HubDeck's own font, which only HubDeck has. Any other font it draws with is the computer's.
FONT_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "fonts", "IBMPlexSans-SemiBold.ttf")
# How long a key waits for its drawing before HubDeck's PNG is shown instead. At a start all keys of
# a page are drawn one after the other (some hundredths of a second each).
DRAW_FOR_S = 15.0
# How much of what was drawn is kept: a drawing is 5 to 20 kB, one with a photograph 150 kB.
KEPT_BYTES = 16 * 1024 * 1024
# How far the drawing may be from HubDeck's PNG at the PNG's size, the mean over all bytes (0 to 255).
MOST_OFF = 6.0
# The same for a line of its words, as `label_difference` tells it: up to 0.15 for the right words,
# 0.4 and more for the same in another font, 0.8 and more for others.
MOST_OFF_LABEL = 0.35
# An emoji standing as a key's icon (render.rs `emoji_mark`).
EMOJI = re.compile(r'<text x="([\d.-]+)" y="([\d.-]+)" font-size="([\d.]+)" text-anchor="middle" font-family="([^"]*Emoji)">([^<]*)</text>')
# The drawing's other words: the label and the badge (render.rs `text`).
WORDS = re.compile(r"<text\b[^>]*>[^<]*</text>")
# What a computer's emoji font draws in colour, or may: the emoji themselves and the signs among
# which Unicode has some (clocks, media signs, weather, hands, check marks, stars).
COLOURED = re.compile("[\u231a\u231b\u23e9-\u23fa\u25b6\u25c0\u2600-\u27bf\u2b00-\u2bff\u3030\u303d\u3297\u3299\u20e3\ufe0f\U0001f000-\U0001faff]")

# A drawing to try librsvg with.
TRIAL = f'<svg xmlns="http://www.w3.org/2000/svg" width="{KEY}" height="{KEY}" viewBox="0 0 {KEY} {KEY}"><rect width="{KEY}" height="{KEY}" fill="#000"/><text x="36" y="40" font-family="IBM Plex Sans" font-weight="600" font-size="12" fill="#fff" text-anchor="middle">Key</text></svg>'
# What is missing when librsvg cannot be used, by a word of the error: what it is, and its packages.
MISSING = (
    # PyGObject says so only when something is drawn, not when it is loaded
    ("foreign", "PyGObject's part for cairo is missing (the package python3-gi-cairo, on Fedora python3-gobject)"),
    ("Rsvg", "librsvg is missing (the package gir1.2-rsvg-2.0, on Fedora librsvg2)"),
    ("cairo", "pycairo is missing (the package python3-cairo)"),
)


def emoji_in_words(svg):
    """Whether a drawing's label or badge holds an emoji: librsvg fills letters with one colour, an emoji's too."""
    return any(COLOURED.search(html.unescape(words)) for words in WORDS.findall(EMOJI.sub("", svg)))


class _Drawer:
    """
    librsvg and the fonts it draws with. Made and used on one thread only, as Pango wants of its
    fonts, and with a list of fonts of its own: librsvg takes the thread's fonts, so HubDeck's font
    is added without a change to the fonts StreamController's window draws with at that moment.
    """

    def __init__(self):
        import cairo
        import gi

        gi.require_version("Pango", "1.0")
        gi.require_version("PangoCairo", "1.0")
        gi.require_version("Rsvg", "2.0")
        from gi.repository import Pango, PangoCairo, Rsvg

        self.cairo = cairo
        self.Pango = Pango
        self.PangoCairo = PangoCairo
        self.Rsvg = Rsvg
        self.fonts = PangoCairo.FontMap.new()
        self._add_font()
        self.fonts.set_default()

    def _add_font(self):
        fontconfig = ctypes.CDLL("libfontconfig.so.1")
        pango = ctypes.CDLL("libpangoft2-1.0.so.0")
        fontconfig.FcInitLoadConfigAndFonts.restype = ctypes.c_void_p
        fontconfig.FcConfigAppFontAddFile.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
        pango.pango_fc_font_map_set_config.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        pango.pango_fc_font_map_set_config.restype = None
        ctypes.pythonapi.PyCapsule_GetPointer.argtypes = [ctypes.py_object, ctypes.c_char_p]
        ctypes.pythonapi.PyCapsule_GetPointer.restype = ctypes.c_void_p
        config = fontconfig.FcInitLoadConfigAndFonts()
        if not config or not fontconfig.FcConfigAppFontAddFile(config, os.fsencode(FONT_FILE)):
            raise RuntimeError(f"cannot read the font {FONT_FILE}")
        pointer = ctypes.pythonapi.PyCapsule_GetPointer(self.fonts.__gpointer__, None)
        pango.pango_fc_font_map_set_config(pointer, config)

    def draw(self, svg, size):
        """The drawing at `size` px square, as a cairo surface."""
        surface = self.cairo.ImageSurface(self.cairo.FORMAT_ARGB32, size, size)
        area = self.Rsvg.Rectangle()
        area.x = area.y = 0
        area.width = area.height = size
        svg = EMOJI.sub(self._emoji, svg)
        self.Rsvg.Handle.new_from_data(svg.encode("utf-8")).render_document(self.cairo.Context(surface), area)
        surface.flush()
        return surface

    def _emoji(self, found):
        """An emoji as a picture in its place: librsvg fills letters with one colour, an emoji's too."""
        x, y, size = (float(n) for n in found.group(1, 2, 3))
        scale = SIZE / KEY
        font = self.Pango.FontDescription()
        font.set_family(found.group(4))
        font.set_absolute_size(size * scale * self.Pango.SCALE)
        layout = self.Pango.Layout.new(self.fonts.create_context())
        layout.set_font_description(font)
        layout.set_text(html.unescape(found.group(5)), -1)
        width, height = layout.get_pixel_size()
        surface = self.cairo.ImageSurface(self.cairo.FORMAT_ARGB32, max(1, width), max(1, height))
        self.PangoCairo.show_layout(self.cairo.Context(surface), layout)
        left, top = x - width / scale / 2, y - layout.get_baseline() / self.Pango.SCALE / scale
        return f'<image href="data:image/png;base64,{base64.b64encode(png_bytes(surface)).decode()}" x="{left}" y="{top}" width="{width / scale}" height="{height / scale}"/>'

    def difference(self, surface, png):
        """How far a surface is from a PNG of the same size: 0 (the same) to 255, the mean over all its bytes."""
        other = self.cairo.ImageSurface.create_from_png(io.BytesIO(png))
        if (other.get_width(), other.get_height(), other.get_format()) != (surface.get_width(), surface.get_height(), surface.get_format()):
            return 255.0
        a, b = bytes(surface.get_data()), bytes(other.get_data())
        return off(a, b) / len(a)

    def label_difference(self, surface, svg, png):
        """
        How far the words of a drawing are from the ones in a PNG of the same size, whatever their
        size and colours: 0 for the same, about 1 when the picture is no nearer to the PNG than
        without any words. The line that is furthest off counts; 0 for a drawing without words.
        """
        svg = EMOJI.sub(self._emoji, svg)
        if not WORDS.search(svg):
            return 0.0
        bare = self.draw(WORDS.sub("", svg), surface.get_width())
        other = self.cairo.ImageSurface.create_from_png(io.BytesIO(png))
        a, b, c = (bytes(s.get_data()) for s in (surface, bare, other))
        if a == b:
            return 1.0  # the words do not show here at all
        stride = surface.get_stride()
        worst, drawn, without = 0.0, 0, 0
        for at in range(0, len(a) + 1, stride):
            row = slice(at, at + stride)
            if a[row] != b[row]:
                drawn += off(a[row], c[row])
                without += off(b[row], c[row])
            elif drawn or without:
                # the line ended above
                worst, drawn, without = max(worst, drawn / max(1, without)), 0, 0
        return worst


def off(a, b):
    return sum(abs(m - n) for m, n in zip(a, b))


def png_bytes(surface):
    out = io.BytesIO()
    surface.write_to_png(out)
    return out.getvalue()


class Kept:
    """Pictures by what they are of: the ones used last, up to `size` bytes together."""

    def __init__(self, size=KEPT_BYTES):
        self._size = size
        self._bytes = 0
        self._pictures = collections.OrderedDict()
        self._lock = threading.Lock()

    def get(self, of):
        """The picture's bytes, or None when it is not kept."""
        with self._lock:
            if of in self._pictures:
                self._pictures.move_to_end(of)
            return self._pictures.get(of)

    def put(self, of, picture):
        with self._lock:
            self._bytes += len(picture) - len(self._pictures.pop(of, b""))
            self._pictures[of] = picture
            while self._bytes > self._size:
                self._bytes -= len(self._pictures.popitem(last=False)[1])


class KeyPictures:
    """What keys show for HubDeck's answers: the drawing, or HubDeck's own PNG where it cannot be drawn."""

    def __init__(self, log, debug=None):
        self._log = log
        self._debug = debug or (lambda line: None)
        self._thread = ThreadPoolExecutor(max_workers=1, thread_name_prefix="DeckLinkDraw")
        self._drawer = None
        # the drawings made, by the hash of their SVG; empty for one that comes out wrong here
        self._kept = Kept()
        # why nothing can be drawn here (no librsvg), once that is known
        self._cannot = None

    def png_of(self, answer):
        """The picture for HubDeck's answer `{screen, svg, png}`, as a PNG's bytes."""
        png = base64.b64decode(answer["png"])
        # the dial's picture is 240 x 240, larger than any key
        if self._cannot or answer.get("screen") != "key" or not isinstance(answer.get("svg"), str):
            return png
        if emoji_in_words(answer["svg"]):
            self._debug("a key gets HubDeck's 72 x 72 picture: an emoji in its label would lose its colours")
            return png
        name = hashlib.sha256(answer["svg"].encode("utf-8")).digest()
        drawn = self._kept.get(name)
        if drawn is None:
            try:
                drawn = self._thread.submit(self._draw_once, name, answer["svg"], png).result(DRAW_FOR_S)
            except Exception as e:  # noqa: BLE001 - HubDeck's own picture will do
                self._debug(f"a key gets HubDeck's 72 x 72 picture: {e!r}")
        return drawn or png

    def _draw_once(self, name, svg, png):
        # another key with the same drawing was before this one
        drawn = self._kept.get(name)
        if drawn is None:
            try:
                drawn = self._draw(svg, png)
            except Exception:
                self._kept.put(name, b"")
                raise
            self._kept.put(name, drawn)
        return drawn

    def try_drawing(self):
        """One drawing before any key needs one, so that the log says it when keys cannot be drawn here. Returns at once."""
        self._thread.submit(self._ready)

    def _ready(self):
        """Makes the drawer and draws one picture with it, the first time; says once what is missing."""
        if self._cannot:
            raise RuntimeError(self._cannot)
        if self._drawer is None:
            try:
                drawer = _Drawer()
                drawer.draw(TRIAL, KEY)
                self._drawer = drawer
            except Exception as e:  # noqa: BLE001
                error = repr(e)
                self._cannot = next((what for word, what in MISSING if word in error), "librsvg cannot be used here")
                self._log(f"Keys show HubDeck's own pictures, 72 x 72 and a little soft on large keys, because they cannot be drawn sharp here: {self._cannot}. Python says: {error}")
                raise

    def _draw(self, svg, png):
        self._ready()
        # drawn small it must be HubDeck's own picture: librsvg leaves out what it cannot draw (a kind
        # of picture) without a word
        small = self._drawer.draw(svg, KEY)
        far = self._drawer.difference(small, png)
        if far > MOST_OFF:
            raise ValueError(f"the drawing comes out differently here ({far:.1f} of 255)")
        # and its words HubDeck's words: they are too small a part of the picture to count above, and
        # another font or a letter this computer has no font for is easily missed
        far = self._drawer.label_difference(small, svg, png)
        if far > MOST_OFF_LABEL:
            raise ValueError(f"its label comes out differently here ({far:.2f}, 1 for no label at all)")
        return png_bytes(self._drawer.draw(svg, SIZE))
