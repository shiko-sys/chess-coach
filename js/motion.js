// Small motion for the whole app (the polish of 2026-12-12, TRAINER_PLAN.md "Polish"): numbers whose digits rise in,
// text and icons that swap in place, a check that draws itself, a shake for a wrong answer, an input whose text
// dissolves when it is cleared, a skeleton while a screen loads, and a gentle 3D tilt for the style card. Calm on
// purpose, and with Windows' "reduce motion" (prefers-reduced-motion) every helper gives its end state at once.

import { el, svgEl } from "./dom.js";

export const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// CSS custom properties on an element (el()'s style object can't set them).
function vars(node, values) {
  for (const [key, value] of Object.entries(values)) node.style.setProperty(key, value);
  return node;
}

// ---------------------------------------------------------------- number pop-in
// A number's characters ("1,208" -> ["1", ",", "2", "0", "8"]), or null for text that isn't one number: digits with
// their separators, a sign, and a short unit at the end (%, K, d).
const NUMBER = /^[+\-−]?\d[\d,.]*(?:%|K|k|d)?$/;
export function digitsOf(text) {
  const s = String(text ?? "").trim();
  return NUMBER.test(s) ? [...s] : null;
}

// The digits of a number rise in one after another. Only the element's first text node is touched (a <small> unit
// after it stays); while the digits move, screen readers get the whole number from the label, and when they are done
// the plain text comes back.
export function popDigits(node, delay = 0) {
  if (!node || node.dataset.popped) return false;
  const first = node.firstChild;
  if (!first || first.nodeType !== 3) return false;
  const chars = digitsOf(first.textContent);
  if (!chars) return false;
  node.dataset.popped = "1";
  if (still()) return true;
  const shown = el("span", { class: "pop-num", role: "img", "aria-label": first.textContent.trim() },
    ...chars.map((ch, i) => el("i", { style: { animationDelay: delay + i * 45 + "ms" } }, ch)));
  first.replaceWith(shown);
  setTimeout(() => { if (shown.isConnected) shown.replaceWith(first); }, delay + chars.length * 45 + 700);
  return true;
}

// Every number worth a pop on a screen: Today's big count and its three small ones, the stat cards, the medals.
export const POP = ".big-num, .split b, .stat .val, .ms-medal.got, .sk-score b, .sp-score";
export function popNumbers(root) {
  if (!root) return;
  let k = 0;
  for (const node of root.querySelectorAll(POP)) if (popDigits(node, Math.min(k, 6) * 60)) k += 1;
}

// ---------------------------------------------------------------- text state swap
// A button's (or a line's) text changes in place: the new words rise in and a button eases to its new width.
export function swapText(node, text) {
  if (!node || node.textContent === text) return;
  if (still() || !node.isConnected) { node.textContent = text; return; }
  const before = node.getBoundingClientRect().width;
  node.replaceChildren(el("span", "swap-in", text));
  const after = node.getBoundingClientRect().width;
  if (node.tagName === "BUTTON" && before && after && Math.abs(before - after) > 1 && node.animate) {
    node.animate([{ width: before + "px" }, { width: after + "px" }], { duration: 260, easing: "cubic-bezier(.2, .7, .2, 1)" });
  }
}

// ---------------------------------------------------------------- icons
const ICONS = {
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
  check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  heart: '<path d="M12 20.3s-7.5-4.6-7.5-10.1A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.5 2.6c0 5.5-7.5 10.1-7.5 10.1z"/>',
};
export function icon(name, cls = "") {
  const span = el("span", { class: ("ico " + cls).trim(), "aria-hidden": "true" });
  span.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[name]}</svg>`;
  return span;
}

function named(name, cls = "") {
  const node = icon(name, cls);
  node.dataset.name = name;
  return node;
}

// A button's icon turns into another for a moment (copy -> check), then back to its own.
export function swapIcon(button, name, ms = 1600) {
  const old = button.querySelector(".ico");
  if (!old) return;
  if (!button.dataset.icon) button.dataset.icon = old.dataset.name || "";
  const home = button.dataset.icon;
  old.replaceWith(named(name, "ico-in"));
  clearTimeout(button._iconTimer);
  button._iconTimer = setTimeout(() => {
    const now = button.querySelector(".ico");
    if (now && home) now.replaceWith(named(home, "ico-in"));
  }, ms);
}

// A button with an icon before its words: iconButton("copy", "Copy", { class: "btn" }).
export function iconButton(name, text, attrs = {}) {
  return el("button", { type: "button", ...attrs }, named(name), el("span", null, text));
}

// ---------------------------------------------------------------- the check that draws itself
export function checkMark(cls = "") {
  const svg = svgEl("svg", { viewBox: "0 0 24 24", class: ("check-draw " + cls).trim(), "aria-hidden": "true" });
  svg.append(svgEl("path", { d: "M5 12.5l4.2 4.2L19 7", pathLength: "1" }));
  return svg;
}

// ---------------------------------------------------------------- the shake of a wrong answer
export function shake(node) {
  if (!node || still()) return;
  node.classList.remove("shake-x");
  void node.offsetWidth;
  node.classList.add("shake-x");
  node.addEventListener("animationend", () => node.classList.remove("shake-x"), { once: true });
}

// ---------------------------------------------------------------- an input cleared with a dissolve
// The input sits in a .clear-box (inputWithClear makes one); its letters drift apart and fade, then it is empty.
export function dissolve(input, done) {
  const text = input.value;
  const finish = () => { input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); if (done) done(); };
  const box = input.closest(".clear-box");
  if (!text || still() || !box) { finish(); input.focus(); return; }
  const cs = getComputedStyle(input);
  const layer = el("span", { class: "dissolve", "aria-hidden": "true", dir: input.dir || cs.direction },
    ...[...text].map((ch, i) => vars(el("i", { style: { animationDelay: Math.min(i * 22, 300) + "ms" } }, ch === " " ? "\u00a0" : ch),
      { "--dx": ((i * 37) % 11) - 5 + "px", "--dy": -4 - ((i * 53) % 9) + "px" })));
  Object.assign(layer.style, { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
    letterSpacing: cs.letterSpacing, paddingInlineStart: cs.paddingInlineStart, paddingInlineEnd: cs.paddingInlineEnd,
    borderWidth: cs.borderTopWidth });
  box.append(layer);
  input.classList.add("clearing");
  finish();
  input.focus();
  setTimeout(() => { layer.remove(); input.classList.remove("clearing"); }, 700);
}

// An input with a small × that clears it with a dissolve; the × shows only while there is text.
export function inputWithClear(input, label) {
  const x = el("button", { type: "button", class: "clear-x", "aria-label": label, hidden: !input.value }, "×");
  const sync = () => { x.hidden = !input.value; };
  input.addEventListener("input", sync);
  x.addEventListener("click", () => dissolve(input, sync));
  return el("span", "clear-box", input, x);
}

// ---------------------------------------------------------------- skeletons
// The shape of a screen while it loads: a header, then cards with bars. Each bar's light passes a little later and
// slower than the one before it (an organic shimmer, not a metronome).
const SHAPES = {
  today: [["hero", [38, 62, 0, 88, 80, 72, 0, 100]], ["row3", [46, 80, 70, 58]], ["card", [30, 70, 90, 55]]],
  review: [["tabs"], ["card", [34, 80, 92, 76, 60]], ["card", [28, 70, 84]]],
  progress: [["tabs"], ["medals"], ["card", [30, 76, 90, 64]]],
  play: [["split", [40, 70, 55]]],
  settings: [["card", [30, 64, 80, 70, 56, 74]]],
};
export function skeleton(screen, label) {
  let k = 0;
  const bar = (w, cls = "") => {
    const i = k++;
    return vars(el("i", { class: ("skel-bar " + cls).trim(), style: { width: w + "%" } }),
      { "--d": (i * 0.11).toFixed(2) + "s", "--t": (2.1 + ((i * 7) % 5) * 0.12).toFixed(2) + "s" });
  };
  const lines = (list) => list.map((w, i) => (w ? bar(w, i === 0 ? "title" : "") : el("i", "skel-gap")));
  const card = (list, cls = "") => el("div", ("skel-card " + cls).trim(), ...lines(list));
  const head = el("div", "skel-head", bar(18, "small"), bar(30, "h1"));  // first: the light starts at the top
  const parts = (SHAPES[screen] || SHAPES.settings).map(([kind, list]) => {
    if (kind === "hero") return card(list, "hero");
    if (kind === "row3") return el("div", "skel-row", card(list), card(list), card(list));
    if (kind === "tabs") return el("div", "skel-tabs", bar(9, "pill"), bar(11, "pill"), bar(8, "pill"), bar(10, "pill"));
    if (kind === "medals") return el("div", "skel-card", bar(26, "title"), el("div", "skel-medals", ...[0, 1, 2, 3].map(() => el("div", null, bar(100, "round"), bar(70)))));
    if (kind === "split") return el("div", "skel-row two", el("div", "skel-card board"), card(list));
    return card(list);
  });
  return el("div", { class: "skel", role: "status", "aria-label": label }, head, ...parts);
}

// ---------------------------------------------------------------- 3D tilt
// A card leans a few degrees toward the pointer, with a soft light where the pointer is; it eases back when the
// pointer leaves. Mouse and pen only (a finger scrolls), and nothing with "reduce motion".
export function tiltAngles(x, y, width, height, max = 6) {
  const nx = Math.max(-1, Math.min(1, (x / width) * 2 - 1)), ny = Math.max(-1, Math.min(1, (y / height) * 2 - 1));
  return { rx: +(-ny * max).toFixed(2), ry: +(nx * max).toFixed(2), gx: Math.round(((nx + 1) / 2) * 100), gy: Math.round(((ny + 1) / 2) * 100) };
}

export function tilt(node, max = 6) {
  if (!node || still()) return;
  node.classList.add("tilt-3d");
  node.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    const r = node.getBoundingClientRect();
    const a = tiltAngles(event.clientX - r.left, event.clientY - r.top, r.width, r.height, max);
    node.style.setProperty("--rx", a.rx + "deg");
    node.style.setProperty("--ry", a.ry + "deg");
    node.style.setProperty("--gx", a.gx + "%");
    node.style.setProperty("--gy", a.gy + "%");
    node.classList.add("tilting");
  });
  node.addEventListener("pointerleave", () => {
    node.classList.remove("tilting");
    node.style.setProperty("--rx", "0deg");
    node.style.setProperty("--ry", "0deg");
  });
}
