// What a HubDeck control shows: OpenDeck's picture fitted to the control's screen, a short title
// while there is none, and a sign for a press that went nowhere.
//
// HubDeck's side (app/src-tauri/src/engine/render.rs, images.rs): a plugin's picture fills a key
// (72 px) or the round dial screen (240 px) and what sticks out is cut (`xMidYMid slice`); a data
// URI of 4,000,000 characters or more is refused (`safe_data_uri`).

/** HubDeck refuses longer pictures. */
const MAX_IMAGE = 3_900_000;

/**
 * The screen a context draws on: "key" (`keys.4`, `tools/keys.4` on a page, `h2/keys.4` on a
 * second hub), "dial" (the round dial screen, `dial` or `dial.1`, also after a page or hub), or
 * null: knobs, rollers and faders have no screen, a `:hold` or `:double` gesture is drawn as its
 * key's own action, and a `run.…` context is on no control.
 */
export function screenOf(context) {
  const id = String(context);
  if (id.includes(":") || id.startsWith("run.")) return null;
  const base = id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id;
  if (/^keys\.\d+$/.test(base)) return "key";
  if (/^dial(\.\d+)?$/.test(base)) return "dial";
  return null;
}

const SAFE = /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,/;

/**
 * OpenDeck's picture for a HubDeck screen. What is not the same shape is put on black whole: a
 * dial's 200 x 100 strip on a square key; a key, or a dial's strip, inside the round dial.
 * `from`: "key" or "dial", what OpenDeck drew it for. Null when it cannot be shown.
 */
export function fitted(image, from, screen) {
  if (typeof image !== "string" || !image.startsWith("data:image/")) return null;
  let out = image;
  if (from === "key" && screen === "dial") out = framed(image, 240, 35, 35, 170, 170);
  else if (from === "dial" && screen === "key") out = framed(image, 144, 0, 36, 144, 72);
  else if (from === "dial" && screen === "dial") out = framed(image, 240, 13, 66, 214, 107);
  else if (!SAFE.test(image)) out = framed(image, 144, 0, 0, 144, 144);
  return out.length <= MAX_IMAGE ? out : null;
}

const svgUri = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

function framed(image, size, x, y, w, h) {
  return svgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
      `<rect width="${size}" height="${size}" fill="#000"/>` +
      `<image x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet" xlink:href="${image.replace(/"/g, "%22")}"/></svg>`,
  );
}

/**
 * The sign a control shows for a moment when its press could not go through. HubDeck only writes
 * a plugin's `showAlert` to its debug log, so the plugin draws the sign itself.
 */
export function alertPicture(screen) {
  const size = screen === "dial" ? 240 : 144;
  const s = size / 144;
  return svgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
      `<rect width="${size}" height="${size}" fill="#1d1c24"/>` +
      `<g transform="scale(${s})"><path d="M72 30 L118 110 H26 Z" fill="none" stroke="#f2b36b" stroke-width="9" stroke-linejoin="round"/>` +
      `<path d="M72 60 V84" stroke="#f2b36b" stroke-width="9" stroke-linecap="round"/><circle cx="72" cy="98" r="5.5" fill="#f2b36b"/></g></svg>`,
  );
}

const oneLine = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

/** A short title for a key: at most three lines of eight characters, as Deck Link's OpenDeck plugin writes on its keys. */
export function shortTitle(text, width = 8, lines = 3) {
  const words = oneLine(text).split(" ").filter(Boolean);
  const out = [];
  let line = "";
  for (let word of words) {
    while (word.length > width) {
      if (line) {
        out.push(line);
        line = "";
      }
      out.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += " " + word;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length > lines) {
    out.length = lines;
    out[lines - 1] = out[lines - 1].slice(0, width - 1) + "…";
  }
  return out.join("\n");
}
