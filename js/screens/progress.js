// Progress: are you getting better? Ratings (results and rating over time), My skills (one score per skill, extras
// step 25: screens/skills.js), Trends (your big mistakes and the other
// tracked numbers week by week against your coach's goals), Coach's notes (the monthly notes and this week's note),
// and Puzzles (your progress by theme and week, and the play-out trainer's week by week on the laptop).

import * as MS from "../milestones.js";
import * as RUN from "../session.js";
import * as api from "../api.js";
import { cap, el, fixed, fmtDate, helpButton, n, pct } from "../dom.js";
import { t } from "../i18n.js";
import { notesOf } from "../coach.js";
import { CALC_DEPTHS, CALC_DOWN, CALC_UP, Trainer, addDays, calcLevel, day, isLearned, monday } from "../puzzles.js";
import * as PO from "../playout.js";
import { loadCharts, scopeOf, scopeSwitch, showSections, subnav } from "../sections.js";
import { drawWrapped } from "../wrapped.js";
import * as SK from "./skills.js";
import { daysCard } from "../days.js";
import { popNumbers } from "../motion.js";

const SUBS = ["ratings", "skills", "trends", "compare", "coach", "puzzles", "wrapped"];
let ctx = null;
let charts = [];

export function leave() {
  charts.forEach((c) => c.destroy());
  charts = [];
}

export async function render(main, context, sub) {
  ctx = context;
  leave();
  if (!ctx.data) {
    main.append(el("header", "top", el("div", null, el("h1", null, t("nav.progress")))),
      el("div", "card empty-state", el("h2", null, t("app.not_ready")), el("p", null, t("app.not_ready_text"))));
    return;
  }
  const page = SUBS.includes(sub) ? sub : "ratings";
  const right = el("div", "top-right");
  const content = el("div");
  const vars = { year: (ctx.data.wrapped && ctx.data.wrapped.year) || new Date().getFullYear() };  // Wrapped's tab
  main.append(el("header", "top", el("div", null, el("p", "kicker", t("progress.kicker")), el("h1", null, t("progress.titles." + page, vars))), right),
    subnav(t("nav.progress"), SUBS, ["ratings", "compare", "coach"], page, (id) => t("progress.tabs." + id, vars), (id) => ctx.go("progress", id)));
  if (page === "ratings") {
    main.append(milestonesCard(ctx));  // 2026-12-12: milestones, first
    const days = daysCard(ctx); if (days) main.append(days);  // extras step 18: my chess days
  }
  main.append(content);
  ctx.redraw = () => { main.replaceChildren(); render(main, ctx, page); };
  if (page === "puzzles") return drawPuzzles(content);
  if (page === "compare") return drawCompare(content);
  if (page === "wrapped") return drawWrapped(content, ctx.data);
  if (page === "skills") {  // extras step 25: My skills (the time-class switch picks the games)
    right.append(scopeSwitch(ctx, () => SK.draw(content, ctx)));
    return SK.draw(content, ctx);
  }
  if (page === "trends") {
    right.append(scopeSwitch(ctx, () => drawTrends(content)));
    return drawTrends(content);
  }
  right.append(scopeSwitch(ctx, () => drawPage(content, page)));
  await drawPage(content, page);
}

// 2026-12-12: calm medals (milestones.js): reached ones with their day, the next ones with how far to go.
function milestonesCard(context) {
  const head = el("div", "card-head", el("div", null, el("h2", null, t("milestones.title")), el("p", "sub", t("milestones.sub"))));
  const card = el("article", "card milestones", head);
  const grid = el("div", "ms-grid");
  card.append(grid);
  (async () => {
    const puzzles = await api.puzzleState().catch(() => null);
    const ladder = api.PHONE ? null : await api.get("/api/ladder").then((d) => d.games || []).catch(() => null);
    const runs = api.PHONE ? null : await RUN.loadLog().then((log) => log.runs || []).catch(() => null);
    const list = MS.milestones({ data: context.data, puzzles, ladder, runs }).slice(0, 12);
    grid.replaceChildren(...list.map((m) => {
      const label = { rating: String(m.vars.n), games: m.vars.n >= 1000 ? m.vars.n / 1000 + "K" : String(m.vars.n), play_streak: m.vars.n + "d",
        puzzles: String(m.vars.n), ladder: String(m.vars.n), session: "20" }[m.key] || "";
      const medal = el("span", "ms-medal" + (m.day ? " got" : ""), label);
      const title = t("milestones." + m.key, { ...m.vars, tc: m.vars.tc ? cap(m.vars.tc) : "" });
      const sub = m.day ? fmtDate(m.day) : t("milestones.to_go", { have: n(Math.round(m.have)), need: n(m.need) });
      const bar = m.day ? null : el("i", "ms-bar", el("i", { style: { width: Math.max(4, Math.min(100, (m.have / m.need) * 100)) + "%" } }));
      return el("div", "ms" + (m.day ? " got" : ""), medal, el("div", null, el("b", null, title), el("span", null, sub), bar));
    }));
    if (!list.length) card.hidden = true;
    // polish 2026-12-12: the medals I have, overlapping like a group of faces; they spread out under the mouse
    const got = list.filter((m) => m.day);
    if (got.length > 1) {
      const group = el("div", { class: "ms-group", "aria-hidden": "true" },
        ...got.slice(0, 5).map((m, i) => {
          const row = grid.children[list.indexOf(m)];
          return el("span", { class: "ms-medal got", title: row.querySelector("b").textContent, style: { zIndex: 10 - i } }, row.querySelector(".ms-medal").textContent);
        }),
        got.length > 5 ? el("span", "ms-more", "+" + (got.length - 5)) : null);
      head.append(group);
    }
    popNumbers(card);
  })();
  return card;
}

async function drawPage(box, page) {
  if (page === "ratings") await showSections(box, ctx, ["overview"], ["renderOverview", "renderRatings"]);
  else await showSections(box, ctx, ["coach"], ["renderCoach"]);
}

// ---------------------------------------------------------------- Me vs others (trainer step 8)
// One number of the comparison as text: per 100 moves, a share, or accuracy points.
function cmpValue(unit, value) {
  if (value == null) return "–";
  return unit === "pct" ? value + "%" : String(value);
}

function cmpHelp(key, rules) {
  const k = ["opening", "middlegame", "endgame"].includes(key) ? "cmp_blunders" : "cmp_" + key;
  return helpButton(k, { low: rules.open[0], high: rules.open[1], win: rules.winning, s: rules.time_trouble });
}

function drawCompare(box) {
  const c = ctx.data.compare;
  if (!c || !Object.keys(c.by_class || {}).length) {
    box.replaceChildren(el("div", "card empty-state", el("h2", null, t("compare.none_title")), el("p", null, t("compare.none"))));
    return;
  }
  const out = [el("p", "note", t("compare.intro", { days: c.rules.days }))];
  const gapsCard = el("article", "card", el("div", "card-head", el("h2", null, t("compare.gaps")), helpButton("compare")));
  if (c.gaps.length) {
    const list = el("ol", "cmp-gaps");
    for (const g of c.gaps) {
      const unit = g.unit === "per100" ? " " + t("compare.units.per100") : "";
      list.append(el("li", null, t("compare.gap_line", { metric: t("compare.metrics." + g.key), tc: t("scopes." + g.tc), me: cmpValue(g.unit, g.me) + unit,
        who: t("compare.who." + g.against).toLowerCase(), them: cmpValue(g.unit, g[g.against]) + unit })));
    }
    gapsCard.append(list);
  } else gapsCard.append(el("p", "fine", t("compare.no_gap")));
  out.push(gapsCard);
  // and where I do better ("fix the bad, build on the good", the user on 2026-12-04)
  const goodCard = el("article", "card", el("div", "card-head", el("h2", null, t("compare.strengths"))));
  const good = c.strengths || [];
  if (good.length) {
    const list = el("ol", "cmp-gaps cmp-good");
    for (const g of good) {
      const unit = g.unit === "per100" ? " " + t("compare.units.per100") : "";
      list.append(el("li", null, t("compare.gap_line", { metric: t("compare.metrics." + g.key), tc: t("scopes." + g.tc), me: cmpValue(g.unit, g.me) + unit,
        who: t("compare.who." + g.against).toLowerCase(), them: cmpValue(g.unit, g[g.against]) + unit })));
    }
    goodCard.append(list);
  } else goodCard.append(el("p", "fine", t("compare.no_strength")));
  out.push(goodCard);
  if (!c.by_class.bullet) out.push(el("p", "pz-note", t("compare.no_bullet")));
  for (const [tc, part] of Object.entries(c.by_class)) {
    const mark = (side) => {
      if (!side || side.z == null || Math.abs(side.z) < c.rules.min_z) return null;
      return el("span", "chip " + (side.z > 0 ? "bad" : "good"), t(side.z > 0 ? "compare.worse" : "compare.better"));
    };
    const cell = (m, side) => el("td", "r", cmpValue(m.unit, side ? side.value : null), " ", mark(side));
    const head = el("tr", null, el("th", null, t("compare.cols.metric")), el("th", "r", t("compare.cols.me")),
      el("th", "r", t("compare.cols.level", { r: n(part.ratings.level) })), el("th", "r", t("compare.cols.target", { r: n(part.ratings.target) })));
    const rows = part.metrics.map((m) => el("tr", null,
      el("td", null, t("compare.metrics." + m.key), m.unit === "per100" ? el("small", null, " " + t("compare.units.per100")) : null, " ", cmpHelp(m.key, c.rules)),
      el("td", "r", el("b", null, cmpValue(m.unit, m.me.value))), cell(m, m.level), cell(m, m.target)));
    out.push(el("article", "card", el("h2", null, t("scopes." + tc)), el("div", "table-wrap", el("table", "data", el("thead", null, head), el("tbody", null, ...rows))),
      el("p", "fine", t("compare.sample", { me: n(part.games.me), level: n(part.games.level), target: n(part.games.target) }))));
  }
  box.replaceChildren(...out);
}

// ---------------------------------------------------------------- Trends
async function drawTrends(box) {
  leave();
  await loadCharts();
  const scope = scopeOf(ctx);
  const classes = scope === "all" ? ctx.data.time_classes.filter((tc) => ctx.data.scopes[tc].progress) : [scope];
  const notes = notesOf(ctx.data) || {};
  box.replaceChildren(el("p", "note", t("progress.trends_intro")));
  for (const tc of classes) {
    const P = ctx.data.scopes[tc] && ctx.data.scopes[tc].progress;
    if (!P || !P.weeks || !P.weeks.length) continue;
    const targets = (notes[tc] && notes[tc].targets) || {};
    const card = el("section", "card trend-card");
    card.append(el("h2", null, t("scopes." + tc)));
    const grid = el("div", "grid-3");
    grid.append(
      trendChart(P.weeks, (w) => (w.late_moves ? (w.late_blunders / w.late_moves) * 100 : null), targets.late_blunders,
        t("progress.chart_blunders"), "trend_blunders", (v) => v.toFixed(1), "lower", (w) => w.late_moves < 300),
      trendChart(P.weeks, (w) => (w.winning ? (w.converted / w.winning) * 100 : null), targets.converted,
        t("progress.chart_converted"), "trend_converted", (v) => Math.round(v) + "%", "higher", (w) => w.winning < (ctx.data.settings.small_sample_winning || 20)),
      trendChart(P.weeks, (w) => (w.games ? (w.abandoned / w.games) * 100 : null), targets.abandoned,
        t("progress.chart_abandoned"), "trend_abandoned", (v) => Math.round(v) + "%", "lower", (w) => w.games < 30));
    card.append(grid);
    box.append(card);
  }
}

function trendChart(weeks, valueOf, goal, title, helpKey, format, better, isSmall) {
  const values = weeks.map(valueOf);
  const last = [...values].reverse().find((v) => v != null);
  const reached = goal != null && last != null && (better === "lower" ? last <= goal : last >= goal);
  const head = el("div", "trend-head", el("span", "lbl", title, helpButton(helpKey)),
    el("span", "trend-now", last != null ? format(last) : "–"),
    el("span", "chip " + (goal == null ? "" : reached ? "good" : "bad"), goal == null ? t("progress.no_goal") : t("progress.goal", { goal: format(goal) })));
  const canvasBox = el("div", "trend-chart");
  const box = el("div", "trend", head, canvasBox);
  if (!window.Chart) return box;
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const canvas = el("canvas", { role: "img", "aria-label": title });
  canvasBox.append(canvas);
  const labels = weeks.map((w) => fmtDate(w.week, { day: "numeric", month: "short" }));
  const datasets = [{ data: values, borderColor: css("--accent"), backgroundColor: css("--accent"), borderWidth: 2, tension: 0.3,
    pointRadius: weeks.map((w) => (isSmall(w) ? 2 : 3)), pointBackgroundColor: weeks.map((w) => (isSmall(w) ? css("--muted") : css("--accent"))), spanGaps: true }];
  if (goal != null) datasets.push({ data: weeks.map(() => goal), borderColor: css("--good"), borderDash: [6, 5], borderWidth: 1.5, pointRadius: 0 });
  charts.push(new Chart(canvas, {
    type: "line",
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => (c.datasetIndex ? t("progress.goal", { goal: format(c.raw) }) : format(c.raw)),
        title: (items) => t("progress.week_of", { date: fmtDate(weeks[items[0].dataIndex].week) }) } } },
      scales: {
        x: { grid: { display: false }, ticks: { color: css("--muted"), maxRotation: 0, autoSkip: true, maxTicksLimit: 6, font: { size: 10 } } },
        y: { grid: { color: css("--grid") }, ticks: { color: css("--muted"), font: { size: 10 }, callback: (v) => format(v) } },
      },
    },
  }));
  return box;
}

// ---------------------------------------------------------------- Puzzles
async function drawPuzzles(box) {
  const trainer = await new Trainer(ctx.data).load();
  const playouts = await playoutCard();
  const coached = await coachCard();
  const labels = ctx.data.motif_labels || {};
  const st = (p) => trainer.st(p);
  const tried = trainer.items.filter(st);
  if (!tried.length) {
    box.replaceChildren(el("div", "card empty-state", el("p", null, t("progress.pz_none"))), playouts || "", coached || "");
    return;
  }
  const groups = new Map();
  const theme = (p) => (["lichess", "foresight", "endgame", "rep", "calc"].includes(p.kind) ? p.kind : p.motif || "untyped");
  for (const p of trainer.items) {
    const g = groups.get(theme(p)) || { set: 0, tried: 0, first: 0, learning: 0, learned: 0 };
    const s = st(p);
    g.set += 1;
    if (s) {
      g.tried += 1;
      g.first += s.first === 1;
      g.learning += !isLearned(s);
      g.learned += isLearned(s);
    }
    groups.set(theme(p), g);
  }
  const total = { set: 0, tried: 0, first: 0, learning: 0, learned: 0 };
  for (const g of groups.values()) for (const k in total) total[k] += g[k];
  const first = (g) => (g.tried ? `${t("progress.of", { a: n(g.first), b: n(g.tried) })} · ${pct(g.first / g.tried)}` : "–");
  const name = (key) => (key === "untyped" ? t("progress.untyped") : key === "lichess" ? t("progress.lichess_row")
    : key === "foresight" ? t("progress.foresight_row") : key === "endgame" ? t("progress.endgame_row")
    : key === "rep" ? t("progress.rep_row") : key === "calc" ? t("progress.calc_row") : labels[key] || key) + (key === trainer.set.top_motif ? t("progress.top") : "");
  const rows = [...groups.entries()].sort((a, b) => b[1].set - a[1].set || b[1].tried - a[1].tried)
    .map(([key, g]) => el("tr", null, el("td", null, name(key)), el("td", "r", first(g)), el("td", "r", n(g.learning)), el("td", "r", n(g.learned)), el("td", "r", n(g.set))));
  rows.push(el("tr", "total", el("td", null, t("progress.all_themes")), el("td", "r", first(total)), el("td", "r", n(total.learning)),
    el("td", "r", n(total.learned)), el("td", "r", n(total.set))));
  const th = (key, r, helpKey) => el("th", r ? "r" : null, t("progress.cols." + key), helpKey ? helpButton(helpKey) : null);
  const byTheme = el("table", "data", el("thead", null, el("tr", null, th("theme"), th("first", true, "pz_first"), th("back", true, "pz_due"),
    th("learned", true, "pz_learned"), th("set", true))), el("tbody", null, ...rows));
  const log = trainer.state.log || [];
  const firsts = log.filter((e) => e.f);
  const thisWeek = monday(day());
  const weekRows = [];
  for (let back = 7; back >= 0; back--) {
    const start = addDays(thisWeek, -7 * back), next = addDays(start, 7);
    const inside = firsts.filter((e) => e.d >= start && e.d < next);
    const right = inside.filter((e) => e.r).length;
    weekRows.push(el("tr", null, el("td", null, `${fmtDate(start, { day: "numeric", month: "short" })} – ${fmtDate(addDays(start, 6), { day: "numeric", month: "short" })}`),
      el("td", "r", n(inside.length)), el("td", "r", inside.length ? `${n(right)} · ${pct(right / inside.length)}` : "–")));
  }
  const byWeek = el("table", "data", el("thead", null, el("tr", null, th("week"), th("tried", true), th("right", true))), el("tbody", null, ...weekRows));
  const since = log.length ? log.reduce((a, e) => (e.d < a ? e.d : a), log[0].d) : null;
  const rating = trainer.state.rating;
  const ratingCard = el("section", "card", el("h2", null, t("progress.pz_rating"), " ", helpButton("pz_rating")),
    rating ? el("p", "big-num", n(Math.round(rating.r)), el("small", null, ` ± ${n(Math.round(rating.rd))} · ${t("progress.pz_rating_count", { n: n(rating.n || 0) })}`))
      : el("p", "note", t("progress.pz_rating_none")));
  const calc = calcLevel(log);  // trainer step 21: the calculation trainer's level, from the same log
  ratingCard.append(el("p", "note", t("progress.calc_level", { level: calc.level, max: CALC_DEPTHS.length, n: calc.depth }), " ",
    helpButton("calc", { up: CALC_UP, down: CALC_DOWN })));
  box.replaceChildren(
    ratingCard,
    el("section", "card", el("h2", null, t("progress.pz_by_theme")), el("div", "table-wrap", byTheme)),
    el("section", "card", el("h2", null, t("progress.pz_weeks")), el("div", "table-wrap", byWeek),
      el("p", "note", (since ? t("progress.log_since", { date: fmtDate(since) }) + " " : "") + t("progress.pz_note"))),
    playouts || "", coached || "");
}

// Trainer step 22: the games played with the coach next to me, week by week. The big mistakes I tried (before any
// take-back) per 100 of my moves should fall if the coach helps.
async function coachCard() {
  if (api.PHONE) return null;
  let games = [];
  try { games = (await api.get("/api/coach/stats")).games || []; } catch (error) { return null; }
  const card = el("section", "card", el("h2", null, t("progress.coach_title"), " ", helpButton("coach_stats")));
  const thisWeek = monday(day()), rows = [];
  for (let back = 7; back >= 0; back--) {
    const start = addDays(thisWeek, -7 * back), next = addDays(start, 7);
    const inside = games.filter((g) => g.day >= start && g.day < next);
    if (!inside.length) continue;
    const sum = (key) => inside.reduce((a, g) => a + (g[key] || 0), 0), moves = sum("moves");
    rows.push(el("tr", null, el("td", null, `${fmtDate(start, { day: "numeric", month: "short" })} – ${fmtDate(addDays(start, 6), { day: "numeric", month: "short" })}`),
      el("td", "r", n(inside.length)), el("td", "r", n(moves)), el("td", "r", moves ? fixed((sum("big") / moves) * 100, 1) : "–"),
      el("td", "r", n(sum("stopped"))), el("td", "r", n(sum("back")))));
  }
  if (!rows.length) {
    card.append(el("p", "note", t("progress.coach_none")));
    return card;
  }
  const th = (key, r) => el("th", r ? "r" : null, t("progress.cols." + key));
  card.append(el("div", "table-wrap", el("table", "data", el("thead", null, el("tr", null, th("week"), th("coach_games", true),
    th("coach_moves", true), th("coach_big", true), th("coach_stopped", true), th("coach_back", true))), el("tbody", null, ...rows))));
  return card;
}

// The play-out trainer (trainer step 5), week by week: positions finished / saved of the tries that counted.
async function playoutCard() {
  if (api.PHONE || !ctx.data.playout) return null;
  const state = await PO.loadState();
  if (!(state.log || []).length) return null;
  const cell = (c) => (c.tried ? `${n(c.ok)}/${n(c.tried)} · ${pct(c.ok / c.tried)}` : "–");
  const short = { day: "numeric", month: "short" };
  const rows = PO.weeks(state).map((w) => el("tr", null,
    el("td", null, `${fmtDate(w.start, short)} – ${fmtDate(addDays(w.start, 6), short)}`), ...PO.KINDS.map((k) => el("td", "r", cell(w[k])))));
  const table = el("table", "data", el("thead", null, el("tr", null, el("th", null, t("progress.cols.week")),
    ...PO.KINDS.map((k) => el("th", "r", t("progress.cols." + k))))), el("tbody", null, ...rows));
  return el("section", "card", el("h2", null, t("progress.po_weeks"), " ", helpButton("po_weeks")), el("div", "table-wrap", table),
    el("p", "note", t("progress.po_note")));
}

