// HubDeck's picture of a key, sharp on any key size. HubDeck answers `POST /api/preview` with a PNG
// of 72 x 72 and with the drawing it was made from, an SVG (HubDeck: app/src-tauri/src/engine/api.rs
// `preview`, render.rs `key_svg`). OpenDeck's window draws a key on a canvas of 144 x 144, 192 x 192
// on a Stream Deck XL (DeviceView.svelte, src/lib/rendererHelper.ts), and takes an SVG as well as a
// PNG, so it gets the drawing.
// A dial is not drawn by the window but by OpenDeck itself (src-tauri/src/encoder_layouts.rs, with
// the crate streamdeck-strip-render), whose SVG renderer has three fonts of its own, takes none
// from the drawing and leaves out the pictures in it. A dial gets the PNG.

import { readFileSync } from "node:fs";

/** The size the drawing asks to be drawn at: no smaller than any key OpenDeck draws. */
const SIZE = 288;
/**
 * The longest drawing sent. It holds the key's own picture as HubDeck stores it, up to 15 MB, and
 * OpenDeck keeps what it gets with the key and passes it to its window at every change.
 */
const MAX_DRAWING = 1024 * 1024;
/** HubDeck's own font (render.rs `FONT_FAMILY`), which only HubDeck has. Any other font it draws with is the computer's. */
const FONT = "IBM Plex Sans";
const FONT_FILE = new URL("../fonts/IBMPlexSans-SemiBold.woff2", import.meta.url);

let fontRule = null;
/** An SVG shown as a picture may load nothing from outside, so the font goes into it. */
function fontInside() {
  fontRule ??= `<style>@font-face{font-family:"${FONT}";font-weight:600;src:url(data:font/woff2;base64,${readFileSync(FONT_FILE).toString("base64")})}</style>`;
  return fontRule;
}

/** A GIF's first frame alone, as a GIF; null for one that cannot be read. */
function firstFrame(gif) {
  const pastBlocks = (at) => {
    while (gif[at]) at += gif[at] + 1;
    return at + 1;
  };
  const colours = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let at = 13 + colours(gif[10]);
  while (gif[at] === 0x21) at = pastBlocks(at + 2);
  if (gif[at] !== 0x2c) return null;
  at = pastBlocks(at + 11 + colours(gif[at + 9]));
  return at < gif.length ? Buffer.concat([gif.subarray(0, at), Buffer.from([0x3b])]) : null;
}

/** Whether a PNG or WebP is an animation (its chunk `acTL`; the animation flag of its chunk `VP8X`). */
function moves(kind, bytes) {
  if (kind === "png") return bytes.subarray(0, Math.max(0, bytes.indexOf("IDAT"))).includes("acTL");
  return bytes.subarray(12, 16).toString() === "VP8X" && (bytes[20] & 2) !== 0;
}

/**
 * The drawing with nothing in it that moves, or null. HubDeck's picture of an animation is its
 * first frame; in OpenDeck's window it would play, and the key would keep the frame of that moment.
 */
function still(svg) {
  let can = true;
  const held = svg.replace(/data:image\/(gif|png|webp);base64,([A-Za-z0-9+/=]+)/g, (uri, kind, data) => {
    const bytes = Buffer.from(data, "base64");
    const frame = kind === "gif" ? firstFrame(bytes) : moves(kind, bytes) ? null : bytes;
    if (!frame) can = false;
    return kind === "gif" && frame ? `data:image/gif;base64,${frame.toString("base64")}` : uri;
  });
  return can ? held : null;
}

/** The drawing of a key at SIZE with its font, or null when the PNG has to do. */
export function sharpKey(drawing) {
  if (typeof drawing !== "string" || !drawing.endsWith("</svg>")) return null;
  const svg = still(drawing);
  if (!svg || svg.length > MAX_DRAWING) return null;
  const root = /^<svg\b[^>]*>/.exec(svg)?.[0];
  if (!root || !/\sviewBox="/.test(root) || !/\swidth="/.test(root) || !/\sheight="/.test(root)) return null;
  const sized = root.replace(/\swidth="[^"]*"/, ` width="${SIZE}"`).replace(/\sheight="[^"]*"/, ` height="${SIZE}"`);
  return sized + (svg.includes(`font-family="${FONT}"`) ? fontInside() : "") + svg.slice(root.length);
}

/**
 * What a key shows for HubDeck's answer `{screen, svg, png}`, as a `data:` URI: a key's drawing, or
 * HubDeck's PNG (the dial's, 240 x 240, is larger than any key; a drawing that is too long or moves).
 * `controller`: OpenDeck's word for where it is shown, "Keypad" or "Encoder" (a dial: always the PNG).
 */
export function keyPicture({ screen, svg, png }, controller = "Keypad") {
  let sharp = null;
  try {
    if (screen === "key" && controller !== "Encoder") sharp = sharpKey(svg);
  } catch {
    // the font's file is gone: the PNG it is
  }
  return sharp ? `data:image/svg+xml;base64,${Buffer.from(sharp).toString("base64")}` : `data:image/png;base64,${png}`;
}
