// The Maia ladder (extras step 15): base Maia-3 at 1100, 1200 ... 1900 in Play; a win opens the next level and earns
// its badge. The badges are drawn here in SVG (no pictures, so nothing to license): a medal per level, bronze for
// 1100-1300, silver for 1400-1600, gold for 1700-1900, with 1-3 stars inside each metal. The log is ladder.json
// (app/ladder.py); play.js plays the games.

import { el, helpButton, n, svgEl } from "./dom.js";
import { t } from "./i18n.js";

export const LEVELS = [1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900];
// light, mid, dark, ink (the number on the metal)
const TIERS = [["#f3c08a", "#c47a3d", "#7c4519", "#3f2008"], ["#f7fafc", "#b5c0cb", "#66717d", "#27303a"],
  ["#fff0a8", "#e7b416", "#946500", "#3d2a00"]];
let uid = 0;

const star = (cx, cy, r) => Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5, d = i % 2 ? r * 0.45 : r;
  return `${(cx + d * Math.cos(a)).toFixed(2)},${(cy + d * Math.sin(a)).toFixed(2)}`;
}).join(" ");

// One badge: "won" (shiny metal), "next" (the metal's outline, softly glowing) or "locked" (gray, a lock).
export function badge(elo, state) {
  const i = Math.max(0, LEVELS.indexOf(elo)), [light, mid, dark, ink] = TIERS[Math.floor(i / 3)], id = "lb" + ++uid;
  const won = state === "won";
  const svg = svgEl("svg", { viewBox: "0 0 64 80", class: "lb lb-" + state, "aria-hidden": "true",
    style: `--lb-light:${light};--lb-mid:${mid};--lb-dark:${dark}` });
  const defs = svgEl("defs"), metal = svgEl("radialGradient", { id: id + "m", cx: "34%", cy: "28%", r: "80%" });
  for (const [offset, color] of [[0, light], [0.55, mid], [1, dark]]) metal.append(svgEl("stop", { offset, "stop-color": color }));
  defs.append(metal);
  svg.append(defs,
    svgEl("polygon", { class: "lb-rib", points: "14,0 27,0 39,32 26,32", fill: "#0b9fb5" }),
    svgEl("polygon", { class: "lb-rib", points: "37,0 50,0 38,32 25,32", fill: "#4b47c4" }),
    svgEl("circle", { class: "lb-disc", cx: 32, cy: 52, r: 26, fill: won ? `url(#${id}m)` : "none", stroke: dark, "stroke-width": 2.5 }),
    svgEl("circle", { class: "lb-ring", cx: 32, cy: 52, r: 20.5, fill: "none", stroke: "rgba(255,255,255,.6)", "stroke-width": 1.4,
      "stroke-dasharray": state === "next" ? "3 2.4" : null }));
  if (state === "locked") {
    svg.append(svgEl("rect", { class: "lb-lock", x: 27.5, y: 35, width: 9, height: 7, rx: 1.5 }),
      svgEl("path", { class: "lb-lock", d: "M29.5 35v-2.2a2.5 2.5 0 0 1 5 0V35", fill: "none" }));
  } else {
    const count = (i % 3) + 1;
    for (let k = 0; k < count; k++) svg.append(svgEl("polygon", { class: "lb-star", points: star(32 + (k - (count - 1) / 2) * 9, 39, 3.6), fill: ink }));
  }
  const num = svgEl("text", { class: "lb-num", x: 32, y: 61, "text-anchor": "middle", fill: ink });
  num.textContent = String(elo);
  svg.append(num);
  if (won) svg.append(svgEl("ellipse", { cx: 22, cy: 40, rx: 9, ry: 4.5, fill: "#fff", opacity: 0.32, transform: "rotate(-32 22 40)" }));
  return svg;
}

export const stateOf = (level) => (level.wins ? "won" : level.open ? "next" : "locked");

// The ladder in Play's setup: the headline (the next level to beat), the 9 badges (an open one can be picked: the next
// one, or a level already won to play it again), and one line about the picked level. last = the game just finished.
export function ladderBox({ data, level, last, onPick, onLocked, helpVars }) {
  const levels = data.levels || [];
  const picked = levels.find((lv) => lv.elo === level) || levels[0];
  const out = [];
  if (last) {
    const line = last.badge ? t("play.ladder.won_new", { elo: last.elo }) + (data.next ? " " + t("play.ladder.opened", { elo: data.next }) : "")
      : t("play.ladder." + (last.outcome === "win" ? "won_again" : last.outcome === "draw" ? "drew" : "lost"), { elo: last.elo });
    out.push(el("p", "pz-verdict " + (last.outcome === "win" ? "good" : last.outcome === "draw" ? "" : "bad"), line));
  }
  out.push(el("div", "ladder-head",
    el("b", null, data.next ? t("play.ladder.next", { elo: data.next }) : t("play.ladder.all_done"), " ", helpButton("ladder", helpVars)),
    el("span", "chip accent", t("play.ladder.badges", { won: n(data.won || 0), all: n(LEVELS.length) }))));
  const grid = el("div", "ladder");
  for (const lv of levels) {
    const state = stateOf(lv);
    const button = el("button", { type: "button", class: "ladder-step" + (last && last.badge === lv.elo ? " fresh" : ""),
      "aria-pressed": String(lv.elo === picked.elo), "aria-label": t("play.ladder.label." + state, { elo: lv.elo }),
      title: t("play.ladder.label." + state, { elo: lv.elo }) }, badge(lv.elo, state));
    button.addEventListener("click", () => (lv.open ? onPick(lv.elo) : onLocked(lv.elo - 100)));
    grid.append(button);
  }
  out.push(grid);
  if (picked) {
    const p = picked;
    out.push(el("p", "fine", p.wins ? t("play.ladder.picked_won", { elo: p.elo, wins: n(p.wins), games: n(p.games), moves: n(Math.ceil((p.fastest || 0) / 2)) })
      : p.games ? t("play.ladder.picked_tries", { elo: p.elo, games: n(p.games), draws: n(p.draws) }) : t("play.ladder.picked_first", { elo: p.elo })));
  }
  return el("div", "ladder-box", ...out);
}
