// Settings > Look: light or dark, the board's colors, the pieces, the highlight colors, how fast pieces move.
// Applying the look sets CSS variables on <html>, so every board in the app changes at once.

export const DEFAULT_LOOK = { theme: "dark", board: "classic", pieces: "cburnett", last: "sun", sel: "sun", arrow: "green",
  speed: "normal", sound: true, volume: 0.6, coords: true, dots: true,
  blind: false, blind_every: 5, blind_secs: 10,  // the same as chess_coach/profile.py (blind puzzles: trainer step 21)
  cat: true,  // the cat mascot (extras step 17)
  accent: "",  // the buttons' color, "#rrggbb" (empty: the app's teal); every shade of it follows (app.css)
  sounds: "wood", motion: "smooth" };  // the sound style (sound.js) and how pieces move (board.js), 2026-12-12

// [id, light square, dark square]: the app's own colors.
export const BOARDS = [
  ["classic", "#ecd6b0", "#b2865f"], ["walnut", "#e3c9a0", "#8a5c3e"], ["sea", "#dce7f0", "#6b8fb3"],
  ["forest", "#e6ecd6", "#779461"], ["slate", "#dde2e7", "#7a8592"], ["aqua", "#d6f0f3", "#3f9daf"],
  ["rose", "#f1dfdf", "#c08890"], ["night", "#5b6e7f", "#2f3e4b"],
  ["starry", "#34448a", "#151d4a"],  // extras step 18: on a live board the stars shine through these (stars.js, app.css)
  // 2026-12-12: more of the app's own colors, and one that follows the accent color
  ["mint", "#e6f3ec", "#5f9d80"], ["sand", "#f1e4c8", "#c39b69"], ["lavender", "#ebe6f5", "#8c78ba"],
  ["coral", "#f6e2da", "#cf7f69"], ["ice", "#eef3f7", "#8fa9c0"], ["charcoal", "#8b939b", "#4b525a"],
  ["accent", null, null],  // boardColors(): from the accent color
];
export const DEFAULT_ACCENT = "#23807d";
// The accent colors offered as swatches (any other through the color picker).
export const ACCENTS = [["teal", "#23807d"], ["blue", "#2f6fdf"], ["violet", "#7a5af8"], ["green", "#2e9b5f"],
  ["orange", "#d9822b"], ["red", "#d64545"], ["pink", "#d6457f"], ["gold", "#b8902a"]];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
export const mix = (a, b, share) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * share));  // share of b
export const isHex = (x) => /^#[0-9a-f]{6}$/i.test(x || "");
function luminance(color) {
  const [r, g, b] = rgb(color).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const inkOn = (color) => (luminance(color) > 0.4 ? "#111417" : "#ffffff");  // text on a button of this color
export const accentOf = (l = current) => (isHex(l.accent) ? l.accent : DEFAULT_ACCENT);

// A board's [light, dark] squares; the accent board is made from the accent color.
export function boardColors(id, l = current) {
  if (id === "accent") {
    const a = accentOf(l);
    return [mix(a, "#ffffff", 0.8), mix(a, "#000000", 0.08)];
  }
  const board = BOARDS.find((b) => b[0] === id) || BOARDS[0];
  return [board[1], board[2]];
}
// [id, swatch, last-move fill, picked-up fill]
export const HIGHLIGHTS = [
  ["sun", "#ffd246", "rgba(255, 210, 70, .42)", "rgba(255, 210, 70, .66)"],
  ["aqua", "#17cde7", "rgba(23, 205, 231, .34)", "rgba(23, 205, 231, .55)"],
  ["lime", "#9ad73c", "rgba(150, 215, 60, .40)", "rgba(150, 215, 60, .62)"],
  ["coral", "#ff7d69", "rgba(255, 125, 105, .38)", "rgba(255, 125, 105, .60)"],
  ["lilac", "#a082ff", "rgba(160, 130, 255, .36)", "rgba(160, 130, 255, .58)"],
];
export const ARROWS = [["green", "#3ccf91"], ["aqua", "#17cde7"], ["blue", "#4c8dff"], ["orange", "#ffa24a"], ["pink", "#ff6fae"]];
// a move's slide (ms). Lichess's 120/250/500 felt too fast at normal and too slow at slow (the user, 2026-12-04).
export const SPEEDS = { off: 0, fast: 150, normal: 300, slow: 400 };

// The piece sets in ui/pieces (from github.com/lichess-org/lila, public/piece; licenses in ui/licenses.json).
export const PIECE_SETS = [
  ["cburnett", "Classic"], ["merida", "Merida"], ["chessnut", "Chessnut"], ["mpchess", "MPChess"], ["fantasy", "Fantasy"],
  ["celtic", "Celtic"], ["spatial", "Spatial"], ["firi", "Firi"], ["kiwen-suwi", "Kiwen-suwi"], ["pixel", "Pixel"],
  ["letter", "Letter"], ["shapes", "Shapes"], ["rhosgfx", "RhosGFX"],
  ["pirouetti", "Pirouetti"], ["totoy", "Totoy"], ["papercut", "Papercut"],  // 2026-12-12
];

let current = { ...DEFAULT_LOOK };
const listeners = new Set();

export function look() {
  return current;
}

// "wN" / "bQ" -> the picture of that piece in the chosen set
export function pieceUrl(code, set = current.pieces) {
  return `pieces/${set}/${code}.svg`;
}

export function animMs() {
  return SPEEDS[current.speed] ?? SPEEDS.normal;
}

export function isDark() {
  return current.theme === "dark" || (current.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
}

export function applyLook(next) {
  current = { ...DEFAULT_LOOK, ...(next || {}) };
  const root = document.documentElement;
  root.dataset.theme = isDark() ? "dark" : "light";
  const [light, dark] = boardColors(current.board);
  root.style.setProperty("--sq-l", light);
  root.style.setProperty("--sq-d", dark);
  if (isHex(current.accent)) {  // the user's accent color, and the text that reads on it
    root.style.setProperty("--accent-base", current.accent);
    root.style.setProperty("--btn-ink", inkOn(current.accent));
  } else {
    root.style.removeProperty("--accent-base");
    root.style.removeProperty("--btn-ink");
  }
  root.style.setProperty("--hl-last", (HIGHLIGHTS.find((h) => h[0] === current.last) || HIGHLIGHTS[0])[2]);
  root.style.setProperty("--hl-sel", (HIGHLIGHTS.find((h) => h[0] === current.sel) || HIGHLIGHTS[0])[3]);
  root.style.setProperty("--arrow-good", (ARROWS.find((a) => a[0] === current.arrow) || ARROWS[0])[1]);
  root.style.setProperty("--anim", animMs() + "ms");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = isDark() ? "#121417" : "#f2f3f4";  // the page's own background (app.css --bg), so the bar blends in
  for (const fn of listeners) fn(current);
}

// Boards that show pieces redraw when the piece set changes.
export function onLookChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (current.theme === "system") applyLook(current); });
