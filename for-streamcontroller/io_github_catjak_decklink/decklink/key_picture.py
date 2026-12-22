# HubDeck's picture of a key, sharp on any key size. HubDeck answers `POST /api/preview` with a PNG
# of 72 x 72 and with the drawing it was made from, an SVG (HubDeck: app/src-tauri/src/engine/api.rs
# `preview`, render.rs `key_svg`). StreamController scales a picture to the deck's keys (96 x 96 on a
# Stream Deck XL, 120 x 120 on a +), so the drawing is drawn here, larger than any key.
#
# With librsvg, which GNOME's runtime has and so StreamController's Flatpak: CairoSVG, which
# StreamController itself uses, leaves out the shadow of a label over a picture and draws a label's
# dark edge over its letters.

import base64
import ctypes
import html
import io
import os
import re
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
# How far the drawing may be from HubDeck's PNG at the PNG's size, the mean over all bytes (0 to 255).
MOST_OFF = 6.0
# An emoji standing as a key's icon (render.rs `emoji_mark`).
EMOJI = re.compile(r'<text x="([\d.-]+)" y="([\d.-]+)" font-size="([\d.]+)" text-anchor="middle" font-family="([^"]*Emoji)">([^<]*)</text>')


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
        return sum(abs(m - n) for m, n in zip(a, b)) / len(a)


def png_bytes(surface):
    out = io.BytesIO()
    surface.write_to_png(out)
    return out.getvalue()


class KeyPictures:
    """What keys show for HubDeck's answers: the drawing, or HubDeck's own PNG where it cannot be drawn."""

    def __init__(self, log, debug=None):
        self._log = log
        self._debug = debug or (lambda line: None)
        self._thread = ThreadPoolExecutor(max_workers=1, thread_name_prefix="DeckLinkDraw")
        self._drawer = None
        # why nothing can be drawn here (no librsvg), once that is known
        self._cannot = None

    def png_of(self, answer):
        """The picture for HubDeck's answer `{screen, svg, png}`, as a PNG's bytes."""
        png = base64.b64decode(answer["png"])
        # the dial's picture is 240 x 240, larger than any key
        if self._cannot or answer.get("screen") != "key" or not isinstance(answer.get("svg"), str):
            return png
        try:
            return self._thread.submit(self._draw, answer["svg"], png).result(DRAW_FOR_S)
        except Exception as e:  # noqa: BLE001 - HubDeck's own picture will do
            self._debug(f"a key gets HubDeck's 72 x 72 picture: {e!r}")
            return png

    def _draw(self, svg, png):
        if self._drawer is None:
            try:
                self._drawer = _Drawer()
            except Exception as e:  # noqa: BLE001
                self._cannot = str(e) or repr(e)
                self._log(f"Keys show HubDeck's pictures at 72 x 72, a little soft on large keys: librsvg cannot be used here ({self._cannot}).")
                raise
        # drawn small it must be HubDeck's own picture: librsvg leaves out what it cannot draw (a font's
        # emoji, a kind of picture) without a word
        off = self._drawer.difference(self._drawer.draw(svg, KEY), png)
        if off > MOST_OFF:
            raise ValueError(f"the drawing comes out differently here ({off:.1f} of 255)")
        return png_bytes(self._drawer.draw(svg, SIZE))
