// My skills (extras step 25, Progress > My skills, app and phone): one score per skill, each the share of my games (or
// puzzles) where that skill held, over the last 90 days: openings, tactics, calculation, endgames, converting, defending
// and time. A radar drawn in SVG (now, and the 90 days before as a dashed line), the trend by month, a "what does this
// mean?" on each, my level's and the target's numbers where Me vs others has them, and a button to each skill's
// trainer. The game numbers come with the update (chess_coach/skills.py); the puzzle ones (the puzzle rating, the
// calculation trainer's level) from this device's puzzle progress, so both devices agree after a sync.
// Trainer step 29: calculation also counts my long calculation's depth (the laptop's deep_progress.json; the phone's
// copy in data.json) and his threat found in "What does he want?" (the puzzle log's `h`); the thinking time in my real
// games (critical moves against easy ones, chess_coach/deep.py) has its own card.
// Trainer step 31: one time class at a time (the most played by default). The 6 game skills are scored against the
// players of Me vs others (skills.py calibrate: 50 = players at my level, 75 = at the target; their shapes on the
// radar), with how sure each score is, and listed by what each costs me in my own games (points of winning chances per
// 100 games), the why under each (the cost by judgement, the blunders' types, the openings, the phases, example games
// opened at the move). The puzzle skills (tactics in puzzles, calculation) have their own card: nobody else's puzzle
// data, so they aren't calibrated. Without Me vs others' data the old page (shares of games) stays.

import * as api from "../api.js";
import { el, fmtDate, helpButton, n, svgEl } from "../dom.js";
import { openingAr, t } from "../i18n.js";
import { CALC_DEPTHS, Trainer, calcLevel, calcParts, isThreat, ratingFromLog } from "../puzzles.js";
import { scopeOf } from "../sections.js";
import { available as sprintReady } from "./sprint.js";
import * as DP from "../deep.js";
import { AIM, available as deepReady } from "./deep.js";
import { loadProof, proofLine } from "../proof.js";

const ORDER = ["openings", "tactics", "calculation", "endgames", "converting", "defending", "time"];
export const GAME = ["openings", "tactics", "endgames", "converting", "defending", "time"];  // step 31: the radar's
const COMPARE = { openings: "opening", tactics: "middlegame", endgames: "endgame", converting: "convert", time: "time_trouble" };
const DAY = 86400000;

let ctx = null;

const share = (c, min) => (c && c[1] >= min ? Math.round((100 * c[0]) / c[1]) : null);
const mean = (xs) => { const v = xs.filter((x) => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
const isCalc = (e) => e.f && e.id.startsWith("calc:");
const isThreatTry = (e) => e.f && isThreat(e.id) && e.h != null;  // trainer step 29: his threat, the first try
// a try's time: the laptop keeps it; the phone's copy has only the day (its start)
const tryTime = (e) => (Array.isArray(e) ? new Date(e[0] + "T00:00:00").getTime() : e.t || new Date(e.d + "T00:00:00").getTime());

// Trainer step 29: the long calculation's mean depth (first tries) as a score, the aim's top (20 half-moves) = 100; and
// the share of "What does he want?" first tries where I found his threat.
function depthScore(deepLog, from, until) {
  const got = (deepLog || []).filter((e) => (Array.isArray(e) || e.first) && typeof (Array.isArray(e) ? e[1] : e.depth) === "number")
    .filter((e) => tryTime(e) >= from && tryTime(e) < until).map((e) => (Array.isArray(e) ? e[1] : e.depth));
  if (!got.length) return null;
  const mean = got.reduce((a, b) => a + b, 0) / got.length;
  return { score: Math.min(100, Math.round((100 * mean) / AIM[1])), mean: Math.round(mean * 10) / 10, tries: got.length };
}

function threatShare(log, from, until) {
  const tries = log.filter((e) => isThreatTry(e) && e.t >= from && e.t < until);
  return tries.length ? { score: Math.round((100 * tries.filter((e) => e.h).length) / tries.length), found: tries.filter((e) => e.h).length, tries: tries.length } : null;
}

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

export function trainerOf(key, context = ctx) {
  const P = api.PHONE, bot = !P && Boolean((context.state.bot || {}).installed) && Boolean(context.data.playout);
  const go = {
    openings: P ? ["review", "after", "go.after"] : ["review", "openings", "go.openings"],
    tactics: ["today", "puzzles", "go.puzzles"],
    calculation: deepReady(context) ? ["today", "deep", "go.deep"] : ["today", "puzzles", "go.puzzles"],
    endgames: P ? ["today", "puzzles", "go.puzzles"] : ["play", "endgames", "go.endgames"],
    converting: bot ? ["play", "finish", "go.finish"] : null,
    defending: bot ? ["play", "save", "go.save"] : null,
    time: sprintReady(context) ? ["today", "sprint", "go.sprint"] : null,
  }[key];
  return go;
}

// The puzzle skills: tactics in puzzles (the puzzle rating as the share of the Lichess set I'd solve) and calculation
// (the calculation trainer, the long calculation's depth, his threat found). Each with now, before, by month and lines.
function puzzleSkills(S, trainer, deepLog, months) {
  const days = S.rules.days, now = Date.now(), cut = now - days * DAY, cut2 = now - 2 * days * DAY;
  const log = [...(trainer.state.log || [])].sort((a, b) => a.t - b.t);
  const rating = trainer.state.rating;
  const ratingThen = (until) => ratingFromLog(log.filter((e) => e.t < until), trainer.state.base);  // step 28: the pruned answers
  const oldest = log.length ? log[0].t : now;
  const tactics = { key: "tactics", months: [] }, calc = { key: "calculation", months: [] };
  tactics.now = rating ? solveShare(rating.r, S.puzzles) : null;
  tactics.before = solveShare((ratingThen(cut) || {}).r, S.puzzles);
  tactics.line = rating ? t("skills.more.puzzles", { r: n(Math.round(rating.r)), p: tactics.now, count: n((S.puzzles || []).reduce((a, x) => a + x[1], 0)) })
    : t("skills.more.no_rating");
  tactics.more = [];
  for (const m of months) {
    const [, until] = monthRange(m);
    const r = until > oldest ? ratingThen(until) : null;
    tactics.months.push([m, r ? solveShare(r.r, S.puzzles) : null]);
  }
  const c = calcScore(log, cut, now), b = calcScore(log, cut2, cut);
  const d = depthScore(deepLog, cut, now), db = depthScore(deepLog, cut2, cut);
  const h = threatShare(log, cut, now), hb = threatShare(log, cut2, cut);
  calc.now = mean([c && c.score, d && d.score, h && h.score]);
  calc.before = mean([b && b.score, db && db.score, hb && hb.score]);
  calc.line = d ? t("skills.line.calc_depth", { n: d.mean, moves: Math.round(d.mean * 5) / 10, low: AIM[0] / 2, high: AIM[1] / 2 })
    : c ? t("skills.line.calculation", { level: c.lv.level, max: CALC_DEPTHS.length, n: c.lv.depth })
    : h ? t("skills.more.threat", { found: n(h.found), tries: n(h.tries), days }) : t("skills.line.calculation_none");
  calc.more = c ? [t("skills.more.calculation", { right: n(c.right), tries: n(c.tries), n: c.lv.depth, days })] : [];
  if (d) calc.more.push(t("skills.more.calc_depth", { n: d.mean, tries: n(d.tries), days, low: AIM[0], high: AIM[1] }));
  if (h) calc.more.push(t("skills.more.threat", { found: n(h.found), tries: n(h.tries), days }));
  const depths = DP.depthByMonth(deepLog);
  if (depths.length) calc.more.push(t("skills.more.calc_months", { list: depths.slice(-6).map(([m, v]) => `${fmtDate(m + "-01", { month: "short" })} ${v}`).join(" · ") }));
  for (const m of months) {
    const [from, until] = monthRange(m);
    const v = until > oldest ? calcScore(log, from, until) : null;
    const dm = depthScore(deepLog, from, until), hm = threatShare(log, from, until);
    calc.months.push([m, mean([v && v.score, dm && dm.score, hm && hm.score])]);
  }
  tactics.go = trainerOf("tactics");
  calc.go = trainerOf("calculation");
  return { tactics, calc };
}

// Every skill of the old page (no Me vs others data): its score now and before, by month, the line under it and its
// details.
function skills(S, trainer, scope, deepLog) {
  const part = S.scopes[scope], min = S.rules.min_games;
  const months = part.months.map(([m]) => m);
  const { tactics: tp, calc } = puzzleSkills(S, trainer, deepLog, months);
  const out = [];
  for (const key of ORDER) {
    if (key === "calculation") { out.push(calc); continue; }
    const s = { key, months: [] };
    const c = part.now[key];
    const games = share(c, min);
    if (key === "tactics") {
      s.now = mean([games, tp.now]);
      s.before = mean([share(part.before[key], min), tp.before]);
      s.more = [tp.line];
      part.months.forEach(([m, tl], i) => s.months.push([m, mean([share(tl[key], min), tp.months[i][1]])]));
    } else {
      s.now = games;
      s.before = share(part.before[key], min);
      s.more = [];
      for (const [m, tl] of part.months) s.months.push([m, share(tl[key], min)]);
    }
    const lineKey = key === "endgames" && S.endgames !== "tablebase" ? "endgames_blunders" : key;
    s.line = c && c[1] >= min ? t("skills.line." + lineKey, { p: games, k: n(c[0]), n: n(c[1]) })
      : t("skills.line.few", { n: n((c && c[1]) || 0), min });
    if (key === "openings") s.more.push(...repertoireLines());
    s.more.push(...compareLines(key, scope));
    s.go = trainerOf(key);
    out.push(s);
  }
  return out;
}

function repertoireLines() {
  if (!ctx.data.repertoire) return [];
  const r = ctx.data.repertoire, left = r.left || {};
  return [t("skills.more.repertoire", { flagged: n((r.counts || {}).flagged || 0), left: n(left.games || 0),
    checked: n(left.checked || 0), days: left.days || 7 })];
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

// ---------------------------------------------------------------- step 31: the calibrated game skills
// Each game skill of one time class: its calibrated score (with how sure), the target's mark, before, by month, the
// cost (points per 100 games) and the why.
export function gameSkills(S, tc) {
  const C = S.calibrated[tc], cost = ((S.cost || {})[tc] || { skills: {} }).skills;
  return GAME.map((key) => {
    const cal = C.now[key];
    return { key, cal, now: cal ? cal.score : null, before: C.before[key], target: C.target[key],
      months: C.months.map(([m, v]) => [m, v[key]]), cost: cost[key] || null };
  });
}

// The skills ranked by what they cost me: the costliest first (a skill with no cost data last).
export const byCost = (list) => [...list].sort((a, b) => ((b.cost && b.cost.points) || 0) - ((a.cost && a.cost.points) || 0));

const shareList = (pairs, name) => pairs.map(([k, v]) => `${name(k)} ${v}%`).join(", ");

function whyLines(s, S) {
  const c = s.cost, out = [];
  if (!c) return out;
  const L = ctx.data.motif_labels || {}, lang = document.documentElement.lang === "ar";
  if (c.by.length) out.push(t("skills.cal.why.by", { list: shareList(c.by, (k) => t("skills.cal.judgements." + k)) }));
  if (c.types.length) out.push(t("skills.cal.why.types", { list: shareList(c.types, (k) => (L[k] || k).toLowerCase()) }));
  if (c.families.length) out.push(t("skills.cal.why.families", { list: shareList(c.families, (k) => (lang ? openingAr(k) : k)) }));
  if (c.phases.length) out.push(t("skills.cal.why.phases", { list: shareList(c.phases, (k) => t("skills.cal.phases." + k)) }));
  if (c.flags) out.push(t("skills.cal.why.flags", { n: n(c.flags) }));
  if (c.slips && c.slips[1]) out.push(t("skills.cal.why.slips", { k: n(c.slips[0]), n: n(c.slips[1]), pieces: S.rules.pieces }));
  return out;
}

// Example games: the costliest moves, each opened at that move in Review > My games (the laptop; the phone only lists).
function examples(s) {
  const list = (s.cost && s.cost.examples) || [];
  if (!list.length) return null;
  const box = el("div", "sk-ex", el("p", null, t("skills.cal.why.examples")));
  for (const e of list) {
    const move = `${Math.ceil(e.ply / 2)}${e.ply % 2 ? "." : "..."} ${e.san}`;
    const label = t("skills.cal.example", { date: fmtDate(e.date, { day: "numeric", month: "short" }), opp: e.opp, rating: e.rating || "?", move, points: e.points });
    box.append(api.PHONE ? el("p", "fine", label) : el("button", { class: "btn small ghost", type: "button", onclick: () => {
      ctx.openGame = { id: e.id, ply: e.ply };
      ctx.go("review", "games");
    } }, label));
  }
  return box;
}

function rateLine(s) {
  const c = s.cal;
  if (!c) return t("skills.cal.few", { min: ctx.data.skills.rules.min_chances[s.key] });
  return t("skills.cal.rate." + s.key, { rate: c.rate, level: c.level_rate, target: c.target_rate });
}

function calRadarCard(list, S, tc) {
  const C = S.calibrated[tc], known = list.filter((s) => s.now != null);
  const best = known.reduce((a, s) => (!a || s.now > a.now ? s : a), null);
  const worst = known.reduce((a, s) => (!a || s.now < a.now ? s : a), null);
  const card = el("article", "card sk-card");
  card.append(el("div", "card-head", el("div", null, el("h2", null, t("skills.title")),
    el("p", "sub", t("skills.cal.radar_sub", { days: S.rules.days, tc: t("scopes." + tc) }))), helpButton("skill_cal", { step: S.rules.step })));
  card.append(el("div", "sk-radar-box", radar(list, { level: true, target: list.map((s) => s.target) })));
  card.append(el("p", "sk-legend",
    el("span", null, el("i", "sk-sw you"), t("skills.cal.legend_you")),
    el("span", null, el("i", "sk-sw level"), t("skills.cal.legend_level", { r: n(C.ratings.level || 0) })),
    el("span", null, el("i", "sk-sw target"), t("skills.cal.legend_target", { r: n(C.ratings.target || 0) }))));
  if (best && worst && best !== worst) {
    card.append(el("p", "sk-sum", el("span", "sk-good", "▲ " + t("skills.best", { skill: t("skills.names." + best.key), n: best.now })),
      el("span", "sk-weak", "▼ " + t("skills.worst", { skill: t("skills.names." + worst.key), n: worst.now }))));
  }
  return card;
}

function calListCard(list, S, tc) {
  const card = el("article", "card sk-list");
  const games = ((S.cost || {})[tc] || {}).games || 0;
  card.append(el("div", "card-head", el("div", null, el("h2", null, t("skills.cal.list_title")),
    el("p", "sub", t("skills.cal.list_sub", { days: S.rules.days, n: n(games) }))), helpButton("skill_cost", { days: S.rules.days })));
  for (const s of byCost(list)) {
    const delta = s.now != null && s.before != null ? s.now - s.before : null;
    const go = trainerOf(s.key);
    const more = el("div", { class: "sk-more", hidden: true }, ...whyLines(s, S).map((line) => el("p", null, line)),
      ...(s.key === "openings" ? repertoireLines() : []).map((line) => el("p", null, line)));
    const ex = examples(s);
    if (ex) more.append(ex);
    const toggle = more.childNodes.length ? el("button", { class: "link", type: "button", onclick: () => {
      more.hidden = !more.hidden;
      toggle.textContent = more.hidden ? t("skills.cal.why_open") : t("skills.show_less");
    } }, t("skills.cal.why_open")) : null;
    const bar = el("i", "sk-bar", el("i", { style: { width: (s.now || 0) + "%" } }), el("b", { class: "sk-mark level", style: { insetInlineStart: "50%" } }));
    if (s.target != null) bar.append(el("b", { class: "sk-mark target", style: { insetInlineStart: s.target + "%" } }));
    const points = s.cost ? s.cost.points : null;
    card.append(el("div", "sk-row",
      el("div", "sk-main",
        el("div", "sk-name", el("b", null, t("skills.names." + s.key)), " ", helpButton("skillc_" + s.key, { tt: S.rules.time_trouble, winning: S.rules.winning }),
          el("span", "sk-cost" + (points >= 20 ? " big" : ""), points ? t("skills.cal.cost", { n: points }) : t("skills.cal.cost_none"))),
        el("div", "sk-score", el("b", null, s.now == null ? "–" : String(s.now)),
          s.cal ? el("span", { class: "sk-pm " + s.cal.word, title: t("skills.cal.words." + s.cal.word) }, "±" + s.cal.pm) : null, bar),
        el("span", { class: "sk-delta " + (delta > 0 ? "up" : delta < 0 ? "down" : ""), title: t("skills.delta_title") },
          delta == null ? "" : delta > 0 ? "▲ " + delta : delta < 0 ? "▼ " + -delta : "="),
        spark(s.months),
        go ? el("button", { class: "btn small", type: "button", onclick: () => ctx.go(go[0], go[1]) }, t("skills." + go[2])) : el("span")),
      el("p", "sk-line", rateLine(s), s.cal && s.cal.word !== "sure" ? " " + t("skills.cal.words_line." + s.cal.word,
        { n: t("skills.cal.units." + (["converting", "defending"].includes(s.key) ? "games" : "moves"), { n: n(s.cal.n) }) }) : "",
        toggle ? " " : null, toggle),
      proofLine(ctx, s.key, { short: true }) || "", more));
  }
  return card;
}

function puzzleCard(S, trainer, deepLog, months) {
  const { tactics, calc } = puzzleSkills(S, trainer, deepLog, months);
  const card = el("article", "card sk-list");
  card.append(el("div", "card-head", el("div", null, el("h2", null, t("skills.cal.puzzles_title")),
    el("p", "sub", t("skills.cal.puzzles_sub"))), helpButton("skill_puzzles")));
  for (const s of [tactics, calc]) {
    const delta = s.now != null && s.before != null ? s.now - s.before : null;
    const more = el("div", { class: "sk-more", hidden: true }, ...s.more.map((line) => el("p", null, line)));
    const toggle = s.more.length ? el("button", { class: "link", type: "button", onclick: () => {
      more.hidden = !more.hidden;
      toggle.textContent = more.hidden ? t("skills.show_more") : t("skills.show_less");
    } }, t("skills.show_more")) : null;
    card.append(el("div", "sk-row",
      el("div", "sk-main",
        el("div", "sk-name", el("b", null, t(s.key === "tactics" ? "skills.cal.tactics_puzzles" : "skills.names.calculation")), " ",
          helpButton(s.key === "tactics" ? "skill_tactics" : "skill_calculation")),
        el("div", "sk-score", el("b", null, s.now == null ? "–" : String(s.now)), el("i", "sk-bar", el("i", { style: { width: (s.now || 0) + "%" } }))),
        el("span", { class: "sk-delta " + (delta > 0 ? "up" : delta < 0 ? "down" : ""), title: t("skills.delta_title") },
          delta == null ? "" : delta > 0 ? "▲ " + delta : delta < 0 ? "▼ " + -delta : "="),
        spark(s.months),
        s.go ? el("button", { class: "btn small", type: "button", onclick: () => ctx.go(s.go[0], s.go[1]) }, t("skills." + s.go[2])) : el("span")),
      el("p", "sk-line", s.line, toggle ? " " : null, toggle),
      proofLine(ctx, s.key === "tactics" ? "tactics" : "calculation", { short: true }) || "", more));
  }
  return card;
}

// ---------------------------------------------------------------- drawing
// One time class (step 31): the one picked at the top of Progress, or my most played one when it says "All games".
export function pickClass(S, scope) {
  const classes = Object.keys(S.calibrated || {}).filter((tc) => S.scopes[tc]);
  return { classes, tc: classes.includes(scope) ? scope : classes.includes(S.default) ? S.default : classes[0] };
}

export async function draw(box, context) {
  ctx = context;
  const S = ctx.data.skills;
  if (!S || !S.scopes || !S.scopes.all) {
    box.replaceChildren(el("div", "card empty-state", el("h2", null, t("skills.none_title")), el("p", null, t("skills.none"))));
    return;
  }
  const trainer = await new Trainer(ctx.data).load();
  await loadProof(ctx);  // step 31 (b): does each skill's trainer help?
  const deepLog = api.PHONE ? ctx.data.deep_log || [] : (await DP.loadState()).log;  // step 29: the long calculation
  const { tc } = pickClass(S, scopeOf(ctx));
  if (!tc) {  // no Me vs others yet: the shares of games, as before step 31
    const scope = S.scopes[scopeOf(ctx)] ? scopeOf(ctx) : "all";
    const list = skills(S, trainer, scope, deepLog);
    box.replaceChildren(el("p", "note", t("skills.intro", { days: S.rules.days })), el("p", "note", t("skills.cal.uncal")),
      radarCard(list, S.rules.days, scope), listCard(list), thinkingCard(scope) || "");
    return;
  }
  const list = gameSkills(S, tc);
  const C = S.calibrated[tc];
  const months = C.months.map(([m]) => m);
  box.replaceChildren(
    el("p", "note", t("skills.cal.intro", { tc: t("scopes." + tc), level: n(C.ratings.level || 0), target: n(C.ratings.target || 0) }),
      scopeOf(ctx) === "all" ? " " + t("skills.cal.most_played") : ""),
    calRadarCard(list, S, tc), calListCard(list, S, tc), puzzleCard(S, trainer, deepLog, months), thinkingCard(tc) || "");
}

// ---------------------------------------------------------------- trainer step 29: thinking time in my real games
// The median seconds I take on critical moves (one move holds) and on easy ones (several good moves), per time class,
// over the last 90 days, and by month for one time class. Playing by feel = critical moves as fast as easy ones.
export const thinkRatio = (c) => (c && c.critical[1] && c.easy[1] ? Math.round((10 * c.critical[1]) / c.easy[1]) / 10 : null);
export const thinkWord = (r) => (r == null ? null : r < 1.2 ? "feel" : r < 1.8 ? "some" : "real");

function thinkingCard(scope) {
  const T = (ctx.data.deep || {}).thinking;
  if (!T || !T.scopes) return null;
  const min = T.rules.min_moves;
  const enough = (c) => c && c.critical[0] >= min && c.easy[0] >= min;
  const classes = Object.keys(T.scopes).filter((tc) => (scope === "all" || tc === scope) && enough(T.scopes[tc].now));
  const card = el("article", "card sk-list");
  card.append(el("div", "card-head", el("div", null, el("h2", null, t("skills.think.title")),
    el("p", "sub", t("skills.think.sub", { days: T.rules.days }))), helpButton("thinking", { easy: T.rules.easy, critical: T.rules.critical,
    low: T.rules.open[0], high: T.rules.open[1], tt: T.rules.time_trouble, opening: T.rules.opening })));
  if (!classes.length) {
    card.append(el("p", "fine", t("skills.think.few", { n: min })));
  } else {
    const rows = classes.map((tc) => ({ tc, c: T.scopes[tc].now, r: thinkRatio(T.scopes[tc].now) }));
    const best = rows.reduce((a, x) => (!a || x.r > a.r ? x : a), null), worst = rows.reduce((a, x) => (!a || x.r < a.r ? x : a), null);
    card.append(el("p", "sk-sum", el("span", "sk-weak", "▼ " + t("skills.think.head", { tc: t("scopes." + worst.tc), r: worst.r,
      word: t("skills.think.words." + thinkWord(worst.r)) })),
    el("span", "sk-good", "▲ " + (best !== worst && thinkWord(best.r) !== "feel" ? t("skills.think.best", { tc: t("scopes." + best.tc), r: best.r })
      : t("skills.think.fast", { tc: t("scopes." + worst.tc), easy: worst.c.easy[1] })))));
    for (const { tc, c, r } of rows) {
      const before = thinkRatio(T.scopes[tc].before);
      card.append(el("div", "sk-row", el("div", "sk-main",
        el("div", "sk-name", el("b", null, t("scopes." + tc))),
        el("div", "sk-score", el("b", null, r + "×"), el("i", "sk-bar", el("i", { style: { width: Math.min(100, Math.round((r / 3) * 100)) + "%" } }))),
        el("span", { class: "sk-delta " + (before != null && r > before ? "up" : before != null && r < before ? "down" : ""), title: t("skills.delta_title") },
          before == null ? "" : r > before ? "▲" : r < before ? "▼" : "="),
        thinkSpark(T.scopes[tc].months, min), el("span")),
      el("p", "sk-line", t("skills.think.line", { crit: c.critical[1], easy: c.easy[1], n: n(c.critical[0]), m: n(c.easy[0]) }))));
    }
  }
  if (T.pending) card.append(el("p", "pz-meta", t("skills.think.pending", { n: n(T.pending) })));
  return card;
}

function thinkSpark(months, min) {  // the ratio by month (months with enough moves)
  return spark(months.map(([m, c]) => [m, c.critical[0] >= min && c.easy[0] >= min && thinkRatio(c) != null ? Math.round(thinkRatio(c) * 100) : null]),
    { top: 1000, fmt: (v) => v / 100 + "×" });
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

// shapes (step 31): level = the ring at 50 (players at my level), target = the target players' points; without them the
// 90 days before as a dashed line.
function radar(list, shapes = null) {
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
  if (shapes) {
    if (shapes.level) svg.append(svgEl("polygon", { points: poly(list.map(() => 50)), class: "sk-level" }));
    if (shapes.target && shapes.target.filter((v) => v != null).length >= 3) svg.append(svgEl("polygon", { points: poly(shapes.target), class: "sk-target" }));
  } else if (list.filter((s) => s.before != null).length >= 3) svg.append(svgEl("polygon", { points: poly(list.map((s) => s.before)), class: "sk-before" }));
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

function spark(months, { top = 100, fmt = (v) => v } = {}) {  // top: the scale's end; fmt: a value in the tooltip
  const pts = months.filter(([, v]) => v != null);
  const svg = svgEl("svg", { viewBox: "0 0 120 34", class: "sk-spark", "aria-hidden": "true" });
  if (pts.length < 2) return svg;
  const vals = pts.map(([, v]) => v);
  let lo = Math.max(0, Math.min(...vals) - 5), hi = Math.min(top, Math.max(...vals) + 5);
  if (hi - lo < 12) { const mid = (hi + lo) / 2; lo = Math.max(0, mid - 6); hi = Math.min(top, mid + 6); }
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
  title.textContent = months.filter(([, v]) => v != null).map(([m, v]) => `${fmtDate(m + "-01", { month: "short" })} ${fmt(v)}`).join(" · ");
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
