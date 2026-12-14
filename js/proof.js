// Trainer step 31 (b): proof that a trainer helps. Each trainer works on one skill's mistakes; since the day I first
// used it, did those mistakes fall in my real games? My skills' weekly counts (chess_coach/skills.py `weeks`: per time
// class, each skill's [bad, out of] week by week) give the rate before the start (the 13 weeks before) and since (from
// the first Monday on or after it). Time class by time class, the old rate on the new chances gives what was expected
// (as step 13's tilt check): observed against expected, z = (O - E) / sqrt(E). Fell (z <= -1.96), rose (z >= 1.96),
// about the same (30+ expected), or too early. The session (session.js) gives half the time to a trainer that didn't
// help after a fair trial. Each trainer's first day comes from its logs and is kept in the session log once found
// (the puzzle log keeps 182 days only).

import * as api from "./api.js";
import { el, fmtDate, helpButton } from "./dom.js";
import { t } from "./i18n.js";
import { addDays, day, dayOf, monday, Trainer } from "./puzzles.js";
import * as DP from "./deep.js";
import * as LR from "./learn.js";
import * as PO from "./playout.js";
import * as RUN from "./session.js";

export const SKILL = { puzzles: "tactics", sprint: "tactics", deep: "tactics", plans: "openings", after: "openings",
  endgames: "endgames", finish: "converting", save: "defending" };
export const BEFORE_WEEKS = 13;
export const MIN_EXPECTED = 30;  // a fair trial: the old rate expects this many mistakes since the start,
export const MIN_WEEKS = 4;      // over at least this many weeks (training takes weeks to show)
export const Z = 1.96;
const PER_GAME = new Set(["converting", "defending"]);  // shares of games; the others per 100 moves

// The verdict for one skill since a start day: weeks = skills.weeks ({tc: [[monday, {skill: [bad, n]}]]}).
export function verdict(weeks, skill, start, today = day()) {
  if (!weeks || !skill || !start) return null;
  const from = monday(start) === start ? start : addDays(monday(start), 7);  // the first Monday on or after the start
  const early = addDays(from, -7 * BEFORE_WEEKS);
  let O = 0, E = 0, badB = 0, nB = 0, nS = 0;
  for (const rows of Object.values(weeks)) {
    let b = 0, n = 0, bs = 0, ns = 0;
    for (const [m, counts] of rows) {
      const c = counts[skill];
      if (!c) continue;
      if (m >= from) { bs += c[0]; ns += c[1]; } else if (m >= early) { b += c[0]; n += c[1]; }
    }
    if (!n || !ns) continue;  // a time class needs both sides
    O += bs;
    E += (ns * b) / n;
    badB += b; nB += n; nS += ns;
  }
  const spanned = Math.max(0, Math.floor((Date.parse(today) - Date.parse(from)) / (7 * 86400000)) + 1);
  const out = { skill, start, from, weeks: spanned, observed: O, expected: Math.round(E * 10) / 10, since: nS, before: nB,
    rateBefore: nB ? Math.round((1000 * badB) / nB) / 10 : null, rateSince: nS ? Math.round((1000 * O) / nS) / 10 : null };
  if (E < MIN_EXPECTED || spanned < MIN_WEEKS) return { ...out, verdict: "early", ratio: null, z: null };
  const z = (O - E) / Math.sqrt(E);
  return { ...out, ratio: Math.round((O / E) * 100) / 100, z: Math.round(z * 100) / 100, verdict: z <= -Z ? "fell" : z >= Z ? "rose" : "same" };
}

// ---------------------------------------------------------------- the trainers' first days
const firstDay = (times) => (times.length ? dayOf(new Date(Math.min(...times))) : null);

// {trainer: "YYYY-MM-DD"} found in the logs this device has.
export async function foundStarts(ctx) {
  const tr = await new Trainer(ctx.data).load();
  const log = tr.state.log || [], ao = tr.state.ao || [];
  const out = {
    puzzles: firstDay(log.map((e) => e.t)),
    sprint: firstDay(((tr.state.sprint || {}).runs || []).map((r) => r[0])),
    plans: firstDay(ao.filter((a) => String(a[1]).startsWith("pl:")).map((a) => a[0])),
    after: firstDay(ao.filter((a) => String(a[1]).startsWith("ao:")).map((a) => a[0])),
    endgames: firstDay(log.filter((e) => e.id.endsWith(":endgame")).map((e) => e.t)),
  };
  if (api.PHONE) {
    out.deep = firstDay((ctx.data.deep_log || []).map((e) => new Date(e[0] + "T12:00:00").getTime()));
  } else {
    try { out.deep = firstDay(((await DP.loadState()).log || []).map((e) => e.t).filter(Boolean)); } catch (e) { /* none */ }
    try {
      const po = await PO.loadState();
      for (const kind of PO.KINDS) out[kind] = firstDay((po.log || []).filter((e) => e.k === kind).map((e) => e.t));
    } catch (e) { /* none */ }
    try {
      const eg = await api.get("/api/endgame/progress");
      const days = Object.values((eg && eg.p) || {}).map((p) => p.last).filter(Boolean).sort();
      if (days.length && (!out.endgames || days[0] < out.endgames)) out.endgames = days[0];
    } catch (e) { /* none */ }
  }
  return Object.fromEntries(Object.entries(out).filter(([, d]) => d));
}

// Loads (once a minute at most) every trainer's first day: the session log's, joined with what the logs show now.
export async function loadProof(ctx, force = false) {
  if (!ctx.data) return null;
  if (ctx.proof && !force && Date.now() - ctx.proof.at < 60000) return ctx.proof;
  const log = await RUN.loadLog();
  let found = {};
  try { found = await foundStarts(ctx); } catch (e) { found = {}; }
  const started = { ...log.started };
  const newer = {};
  for (const [k, d] of Object.entries(found)) if (!started[k] || d < started[k]) { started[k] = d; newer[k] = d; }
  if (Object.keys(newer).length) RUN.saveLog({ started: newer });
  ctx.proof = { at: Date.now(), started };
  return ctx.proof;
}

export function proofOf(ctx, key) {
  const S = (ctx.data || {}).skills, start = ctx.proof && ctx.proof.started[key];
  return S && S.weeks && start ? verdict(S.weeks, SKILL[key], start) : null;
}

// The session's factor: half the time when the mistakes didn't fall after a fair trial.
export function proofFactor(ctx, key) {
  const v = proofOf(ctx, key);
  return v && (v.verdict === "same" || v.verdict === "rose") ? RUN.SLOW : 1;
}

const fmtRate = (skill, r) => (r == null ? "–" : PER_GAME.has(skill) ? r + "%" : String(r));

// A line (or a short chip) for a trainer or a skill: My skills passes a skill, which shows its trainer with the most
// chances since the start.
export function proofLine(ctx, key, { short = false, chip = false } = {}) {
  let trainer = SKILL[key] ? key : null;
  if (!trainer) {  // a skill: its trainers, the one that started first
    const keys = Object.keys(SKILL).filter((k) => SKILL[k] === (key === "calculation" ? "tactics" : key) && ctx.proof && ctx.proof.started[k]);
    if (key === "calculation") keys.splice(0, keys.length, ...keys.filter((k) => k === "deep"));
    trainer = keys.sort((a, b) => (ctx.proof.started[a] < ctx.proof.started[b] ? -1 : 1))[0];
  }
  const v = trainer ? proofOf(ctx, trainer) : null;
  if (!v) return null;
  const vars = { date: fmtDate(v.start, { day: "numeric", month: "short" }), trainer: t("session.parts." + trainer),
    what: t("proof.what." + v.skill), before: fmtRate(v.skill, v.rateBefore), since: fmtRate(v.skill, v.rateSince),
    unit: PER_GAME.has(v.skill) ? "" : " " + t("proof.per100"), n: v.since, need: MIN_EXPECTED, weeks: v.weeks, min: MIN_WEEKS };
  const mark = { fell: "▼", rose: "▲", same: "=", early: "…" }[v.verdict];
  const text = t((short ? "proof.short." : "proof.long.") + v.verdict, vars);
  return el(chip ? "span" : "p", { class: "proof " + v.verdict + (chip ? " chip" : ""), title: short ? t("proof.long." + v.verdict, vars) : null },
    mark + " " + text, short ? null : helpButton("proof", { weeks: BEFORE_WEEKS, need: MIN_EXPECTED, min: MIN_WEEKS }));
}

// ---------------------------------------------------------------- phase 12, step 38: a unit's proof
// The unit's mistake types in my real games (learn.js unitWeeks, from skills.py's weekly counts) since I started it
// (the session log's "unit:<key>", kept by markUnitStarted).
export function unitVerdict(ctx, unit) {
  const S = (ctx.data || {}).skills, start = unit && ctx.proof && ctx.proof.started[LR.startKey(unit)];
  return S && S.weeks && start ? verdict(LR.unitWeeks(S.weeks, unit), unit.key, start) : null;
}

export function unitLine(ctx, unit) {
  const S = (ctx.data || {}).skills;
  if (!S || !LR.hasTypes(S.weeks)) return el("p", "proof early", "… " + t("learn.proof.update"));
  const v = unitVerdict(ctx, unit);
  if (!v) return el("p", "proof early", "… " + t("learn.proof.none"));
  const vars = { date: fmtDate(v.start, { day: "numeric", month: "short" }), before: fmtRate("", v.rateBefore),
    since: fmtRate("", v.rateSince), n: v.since, weeks: v.weeks, min: MIN_WEEKS };
  const mark = { fell: "▼", rose: "▲", same: "=", early: "…" }[v.verdict];
  return el("p", "proof " + v.verdict, mark + " " + t("learn.proof." + v.verdict, vars), " ",
    helpButton("proof", { weeks: BEFORE_WEEKS, need: MIN_EXPECTED, min: MIN_WEEKS }));
}

// The day I start a unit joins the session log (the earliest day stays).
export async function markUnitStarted(ctx, unit) {
  if (!unit) return;
  const key = LR.startKey(unit);
  if (ctx.proof && ctx.proof.started[key]) return;
  const log = await RUN.saveLog({ started: { [key]: day() } });
  if (log && ctx.proof) ctx.proof.started = { ...ctx.proof.started, [key]: log.started[key] };
}

// Each trainer's screen: the line under its header (main.js calls this after every screen).
export async function mount(ctx, main, screen, sub) {
  const key = Object.keys(RUN.TRAINERS).find((k) => RUN.TRAINERS[k].go[0] === screen && RUN.TRAINERS[k].go[1] === (sub || ""));
  if (!key || !SKILL[key]) return;
  await loadProof(ctx);
  const line = proofLine(ctx, key);
  const head = main.querySelector("header.top");
  if (line && head && head.isConnected) head.after(line);
}
