// My skills (extras step 25, Progress > My skills, app and phone): one score per skill, each the share of my games (or
// puzzles) where that skill held, over the last 90 days: openings, tactics, calculation, endgames, converting, defending
// and time. A radar drawn in SVG (now, and the 90 days before as a dashed line), the trend by month, a "what does this
// mean?" on each, my level's and the target's numbers where Me vs others has them, and a button to each skill's
// trainer. The game numbers come with the update (chess_coach/skills.py); the puzzle ones (the puzzle rating, the
// calculation trainer's level) from this device's puzzle progress, so both devices agree after a sync.

import * as api from "../api.js";
import { el, fmtDate, helpButton, n, svgEl } from "../dom.js";
import { t } from "../i18n.js";
import { CALC_DEPTHS, Trainer, calcLevel, calcParts, ratingFromLog } from "../puzzles.js";
import { scopeOf } from "../sections.js";
import { available as sprintReady } from "./sprint.js";

const ORDER = ["openings", "tactics", "calculation", "endgames", "converting", "defending", "time"];
const COMPARE = { openings: "opening", tactics: "middlegame", endgames: "endgame", converting: "convert", time: "time_trouble" };
const DAY = 86400000;

let ctx = null;

const share = (c, min) => (c && c[1] >= min ? Math.round((100 * c[0]) / c[1]) : null);
const mean = (xs) => { const v = xs.filter((x) => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
const isCalc = (e) => e.f && e.id.startsWith("calc:");

// The share of the Lichess puzzle set (by rating) I'd solve with this puzzle rating: each puzzle as a game against a
// player of its rating (the Elo expectation).
function solveShare(r, hist) {
  if (r == null || !hist || !hist.length) return null;
  let total = 0, sum = 0;
  for (const [rating, count] of hist) { total += count; sum += count / (1 + 10 ** ((rating - r) / 400)); }
  return total ? Math.round((100 * sum) / total) : null;
}

// The calculation trainer (trainer step 21): each level is a third of the scale, filled by the share of first tries
// right at that level in the period. null before its first calculation puzzle.
function calcScore(log, from, until) {
  const upTo = log.filter((e) => e.t < until);
  if (!upTo.some(isCalc)) return null;
  const lv = calcLevel(upTo);
  const tries = upTo.filter((e) => isCalc(e) && e.t >= from && calcParts(e.id)[1] === lv.depth);
  const right = tries.filter((e) => e.r).length;
  return { score: Math.round(((lv.level - 1 + (tries.length ? right / tries.length : 0)) / CALC_DEPTHS.length) * 100), lv, right, tries: tries.length };
}

function monthRange(key) {
  const [y, m] = key.split("-").map(Number);
  return [new Date(y, m - 1, 1).getTime(), new Date(y, m, 1).getTime()];
}

function trainerOf(key) {
  const P = api.PHONE, bot = !P && Boolean((ctx.state.bot || {}).installed) && Boolean(ctx.data.playout);
  const go = {
    openings: P ? ["review", "after", "go.after"] : ["review", "openings", "go.openings"],
    tactics: ["today", "puzzles", "go.puzzles"],
    calculation: ["today", "puzzles", "go.puzzles"],
    endgames: P ? ["today", "puzzles", "go.puzzles"] : ["play", "endgames", "go.endgames"],
    converting: bot ? ["play", "finish", "go.finish"] : null,
    defending: bot ? ["play", "save", "go.save"] : null,
    time: sprintReady(ctx) ? ["today", "sprint", "go.sprint"] : null,
  }[key];
  return go;
}

// Every skill: its score now and before, by month, the line under it and its details.
function skills(S, trainer, scope) {
  const part = S.scopes[scope], min = S.rules.min_games, days = S.rules.days;
  const now = Date.now(), cut = now - days * DAY, cut2 = now - 2 * days * DAY;
  const log = [...(trainer.state.log || [])].sort((a, b) => a.t - b.t);
  const rating = trainer.state.rating;
  const ratingThen = (until) => ratingFromLog(log.filter((e) => e.t < until));
  const oldest = log.length ? log[0].t : now;
  const months = part.months.map(([m]) => m);
  const out = [];
  for (const key of ORDER) {
    const s = { key, months: [] };
    if (key === "calculation") {
      const c = calcScore(log, cut, now), b = calcScore(log, cut2, cut);
      s.now = c ? c.score : null;
      s.before = b ? b.score : null;
      s.line = c ? t("skills.line.calculation", { level: c.lv.level, max: CALC_DEPTHS.length, n: c.lv.depth })
        : t("skills.line.calculation_none");
      s.more = c ? [t("skills.more.calculation", { right: n(c.right), tries: n(c.tries), n: c.lv.depth, days })] : [];
      for (const m of months) {
        const [from, until] = monthRange(m);
        const v = until > oldest ? calcScore(log, from, until) : null;
        s.months.push([m, v ? v.score : null]);
      }
    } else {
      const c = part.now[key];
      const games = share(c, min);
      if (key === "tactics") {
        const puzzles = rating ? solveShare(rating.r, S.puzzles) : null;
        s.now = mean([games, puzzles]);
        s.before = mean([share(part.before[key], min), solveShare((ratingThen(cut) || {}).r, S.puzzles)]);
        s.more = [rating ? t("skills.more.puzzles", { r: n(Math.round(rating.r)), p: puzzles, count: n((S.puzzles || []).reduce((a, x) => a + x[1], 0)) })
          : t("skills.more.no_rating")];
        for (const [m, tl] of part.months) {
          const [, until] = monthRange(m);
          const r = until > oldest ? ratingThen(until) : null;
          s.months.push([m, mean([share(tl[key], min), r ? solveShare(r.r, S.puzzles) : null])]);
        }
      } else {
        s.now = games;
        s.before = share(part.before[key], min);
        s.more = [];
        for (const [m, tl] of part.months) s.months.push([m, share(tl[key], min)]);
      }
      const lineKey = key === "endgames" && S.endgames !== "tablebase" ? "endgames_blunders" : key;
      s.line = c && c[1] >= min ? t("skills.line." + lineKey, { p: games, k: n(c[0]), n: n(c[1]) })
        : t("skills.line.few", { n: n((c && c[1]) || 0), min });
      if (key === "openings" && ctx.data.repertoire) {
        const r = ctx.data.repertoire, left = r.left || {};
        s.more.push(t("skills.more.repertoire", { flagged: n((r.counts || {}).flagged || 0), left: n(left.games || 0),
          checked: n(left.checked || 0), days: left.days || 7 }));
      }
      s.more.push(...compareLines(key, scope));
    }
    s.go = trainerOf(key);
    out.push(s);
  }
  return out;
}

// Me vs others (trainer step 8): my number and those of players at my level and at the target, per time class.
function compareLines(key, scope) {
  const c = ctx.data.compare, metric = COMPARE[key];
  if (!c || !metric) return [];
  const out = [];
  for (const [tc, part] of Object.entries(c.by_class || {})) {
    if (scope !== "all" && tc !== scope) continue;
    const m = part.metrics.find((x) => x.key === metric);
    if (!m) continue;
    const v = (side) => (side && side.value != null ? side.value + (m.unit === "pct" ? "%" : "") : "–");
    out.push(t("skills.more.compare", { metric: t("compare.metrics." + metric), tc: t("scopes." + tc), me: v(m.me), level: v(m.level),
      target: v(m.target), unit: m.unit === "per100" ? " " + t("compare.units.per100") : "" }));
  }
  return out;
}

// ---------------------------------------------------------------- drawing
export async function draw(box, context) {
  ctx = context;
  const S = ctx.data.skills;
  if (!S || !S.scopes || !S.scopes.all) {
    box.replaceChildren(el("div", "card empty-state", el("h2", null, t("skills.none_title")), el("p", null, t("skills.none"))));
    return;
  }
  const trainer = await new Trainer(ctx.data).load();
  const scope = S.scopes[scopeOf(ctx)] ? scopeOf(ctx) : "all";
  const list = skills(S, trainer, scope);
  box.replaceChildren(el("p", "note", t("skills.intro", { days: S.rules.days })), radarCard(list, S.rules.days, scope), listCard(list));
}

function radarCard(list, days, scope) {
  const known = list.filter((s) => s.now != null);
  const best = known.reduce((a, s) => (!a || s.now > a.now ? s : a), null);
  const worst = known.reduce((a, s) => (!a || s.now < a.now ? s : a), null);
  const card = el("article", "card sk-card");
  card.append(el("div", "card-head", el("div", null, el("h2", null, t("skills.title")),
    el("p", "sub", t("skills.radar_sub", { days, scope: t("scopes." + scope) }))), helpButton("skills", { days })));
  card.append(el("div", "sk-radar-box", radar(list)));
  if (best && worst && best !== worst) {
    card.append(el("p", "sk-sum", el("span", "sk-good", "▲ " + t("skills.best", { skill: t("skills.names." + best.key), n: best.now })),
      el("span", "sk-weak", "▼ " + t("skills.worst", { skill: t("skills.names." + worst.key), n: worst.now }))));
  }
  return card;
}

function radar(list) {
  const W = 540, H = 370, cx = 270, cy = 190, R = 120, N = list.length;
  const ang = (i) => -Math.PI / 2 + (2 * Math.PI * i) / N;
  const pt = (i, v) => [cx + Math.cos(ang(i)) * R * (v / 100), cy + Math.sin(ang(i)) * R * (v / 100)];
  const poly = (vals) => vals.map((v, i) => pt(i, v || 0).map((x) => x.toFixed(1)).join(",")).join(" ");
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "sk-radar", role: "img",
    "aria-label": list.map((s) => `${t("skills.names." + s.key)} ${s.now == null ? "–" : s.now}`).join(", ") });
  const defs = svgEl("defs"), grad = svgEl("linearGradient", { id: "sk-fill", x1: "0", y1: "0", x2: "1", y2: "1" });
  grad.append(svgEl("stop", { offset: "0", "stop-color": "#0b9fb5" }), svgEl("stop", { offset: "1", "stop-color": "#8b7cf6" }));
  defs.append(grad);
  svg.append(defs);
  for (const v of [25, 50, 75, 100]) svg.append(svgEl("polygon", { points: poly(list.map(() => v)), class: "sk-ring" }));
  list.forEach((s, i) => { const [x, y] = pt(i, 100); svg.append(svgEl("line", { x1: cx, y1: cy, x2: x, y2: y, class: "sk-axis" })); });
  if (list.filter((s) => s.before != null).length >= 3) svg.append(svgEl("polygon", { points: poly(list.map((s) => s.before)), class: "sk-before" }));
  svg.append(svgEl("polygon", { points: poly(list.map((s) => s.now)), class: "sk-now" }));
  list.forEach((s, i) => {
    if (s.now != null) { const [x, y] = pt(i, s.now); svg.append(svgEl("circle", { cx: x, cy: y, r: 4, class: "sk-dot" })); }
    const [x, y] = pt(i, 122), c = Math.cos(ang(i));
    const anchor = c > 0.3 ? "start" : c < -0.3 ? "end" : "middle";
    const dy = Math.sin(ang(i)) < -0.5 ? -14 : Math.sin(ang(i)) > 0.5 ? 6 : -4;
    const name = svgEl("text", { x, y: y + dy, "text-anchor": anchor, class: "sk-label" });
    name.textContent = t("skills.names." + s.key);
    const val = svgEl("text", { x, y: y + dy + 17, "text-anchor": anchor, class: "sk-val" + (s.now == null ? " none" : "") });
    val.textContent = s.now == null ? "–" : String(s.now);
    svg.append(name, val);
  });
  return svg;
}

function spark(months) {
  const pts = months.filter(([, v]) => v != null);
  const svg = svgEl("svg", { viewBox: "0 0 120 34", class: "sk-spark", "aria-hidden": "true" });
  if (pts.length < 2) return svg;
  const vals = pts.map(([, v]) => v);
  let lo = Math.max(0, Math.min(...vals) - 5), hi = Math.min(100, Math.max(...vals) + 5);
  if (hi - lo < 12) { const mid = (hi + lo) / 2; lo = Math.max(0, mid - 6); hi = Math.min(100, mid + 6); }
  const x = (i) => 4 + (112 * i) / Math.max(1, months.length - 1), y = (v) => 30 - (26 * (v - lo)) / Math.max(1, hi - lo);
  let path = "", pen = false;
  months.forEach(([, v], i) => {
    if (v == null) { pen = false; return; }
    path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  svg.append(svgEl("path", { d: path, class: "sk-spark-line" }));
  const last = months.map(([, v], i) => [v, i]).filter(([v]) => v != null).pop();
  svg.append(svgEl("circle", { cx: x(last[1]), cy: y(last[0]), r: 2.6, class: "sk-spark-dot" }));
  const title = svgEl("title");
  title.textContent = months.filter(([, v]) => v != null).map(([m, v]) => `${fmtDate(m + "-01", { month: "short" })} ${v}`).join(" · ");
  svg.append(title);
  return svg;
}

function listCard(list) {
  const card = el("article", "card sk-list");
  card.append(el("div", "card-head", el("h2", null, t("skills.list_title", { n: list.length }))));
  for (const s of list) {
    const delta = s.now != null && s.before != null ? s.now - s.before : null;
    const more = el("div", { class: "sk-more", hidden: true }, ...s.more.map((line) => el("p", null, line)));
    const toggle = s.more.length ? el("button", { class: "link", type: "button", onclick: () => {
      more.hidden = !more.hidden;
      toggle.textContent = more.hidden ? t("skills.show_more") : t("skills.show_less");
    } }, t("skills.show_more")) : null;
    card.append(el("div", "sk-row",
      el("div", "sk-main",
        el("div", "sk-name", el("b", null, t("skills.names." + s.key)), " ", helpButton("skill_" + s.key)),
        el("div", "sk-score", el("b", null, s.now == null ? "–" : String(s.now)),
          el("i", "sk-bar", el("i", { style: { width: (s.now || 0) + "%" } }))),
        el("span", { class: "sk-delta " + (delta > 0 ? "up" : delta < 0 ? "down" : ""), title: t("skills.delta_title") },
          delta == null ? "" : delta > 0 ? "▲ " + delta : delta < 0 ? "▼ " + -delta : "="),
        spark(s.months),
        s.go ? el("button", { class: "btn small", type: "button", onclick: () => ctx.go(s.go[0], s.go[1]) }, t("skills." + s.go[2])) : el("span")),
      el("p", "sk-line", s.line, toggle ? " " : null, toggle), more));
  }
  return card;
}
