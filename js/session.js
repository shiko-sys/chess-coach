// Trainer step 31: Today's 20 minutes, one daily session instead of many screens. This file is the logic (the screens
// are in screens/session.js): which trainers the session picks and for how long, the run itself (time-based parts), and
// the session log (the runs, the losses I reviewed, when each trainer was first used), kept in session_log.json on the
// laptop (GET/POST /api/session) and in this browser's storage on the phone.
//
// The pick: what is due first (the puzzles' repeats, half a minute each, 2-8 minutes; Think deep's lines due again, 3
// minutes), then the trainers of the skills that cost me most (My skills' cost, chess_coach/skills.py), 3 at most, each
// 3+ minutes, the rest of the minutes split by cost x the proof's factor (a trainer whose mistakes didn't fall after a
// fair trial gets half, ui/js/proof.js). Think deep trains the same middlegame mistakes as the puzzles (calculation),
// so it shares tactics' cost. Phase 12, step 39: the Learn path's next part (a lesson) comes right after what is due.

import * as api from "./api.js";
import { addDays, day, dayOf } from "./puzzles.js";

export const MINUTES = 20;
export const DUE_SECONDS = 30;        // a repeat takes about half a minute
export const DUE_MIN = 2, DUE_MAX = 8; // the minutes of the puzzles' repeats
export const DEEP_DUE = 3;            // the minutes of Think deep's lines due again
export const PART_MIN = 3;            // no part shorter than this
export const SKILL_PARTS = 3;         // the costliest skills' trainers, at most this many
export const DEEP_SHARE = 0.75;       // Think deep's weight: this much of tactics' cost
export const SLOW = 0.5;              // the factor of a trainer whose mistakes didn't fall after a fair trial
export const LEARN_MIN = { idea: 3, examples: 4, practice: 6 };  // step 39: the lesson's next part, in minutes
export const KEEP_RUNS = 400;
const RUN_KEY = "chess-coach-run";
const LOG_KEY = "chess-coach-session";

// Each trainer: the skill whose cost it works on, where it opens, and the ctx flag that starts it there.
export const TRAINERS = {
  puzzles: { skill: "tactics", go: ["today", "puzzles"] },
  deep: { skill: "tactics", go: ["today", "deep"] },
  plans: { skill: "openings", go: ["review", "plans"], flag: "planQuiz" },
  after: { skill: "openings", go: ["review", "after"] },
  endgames: { skill: "endgames", go: ["play", "endgames"] },
  finish: { skill: "converting", go: ["play", "finish"] },
  save: { skill: "defending", go: ["play", "save"] },
  sprint: { skill: "time", go: ["today", "sprint"] },
  learn: { skill: "tactics", go: ["today", "learn"] },  // phase 12, step 39: the path's next lesson (only when given)
};

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Whole minutes for these weights that add up to `total`, each at least `least` (largest remainders).
export function split(weights, total, least = PART_MIN) {
  const keys = Object.keys(weights);
  if (!keys.length) return {};
  const spare = total - least * keys.length;
  const sum = keys.reduce((a, k) => a + weights[k], 0);
  const raw = keys.map((k) => [k, sum > 0 ? (spare * weights[k]) / sum : spare / keys.length]);
  const out = Object.fromEntries(raw.map(([k, v]) => [k, least + Math.floor(v)]));
  let left = total - Object.values(out).reduce((a, b) => a + b, 0);
  for (const [k] of [...raw].sort((a, b) => (b[1] % 1) - (a[1] % 1))) {
    if (left <= 0) break;
    out[k] += 1;
    left -= 1;
  }
  return out;
}

// The session's parts, in order: [{key, skill, min, due, weight, cost}]. have = {trainer: true} (what this device can
// run), costs = {skill: points per 100 games}, due = {puzzles: n, deep: n}, factor = {trainer: 1 or SLOW}.
// Step 39: learn = {unit, part}, the Learn path's next part (screens/learn.js nextStep): a lesson of LEARN_MIN minutes
// right after what is due, carrying its unit and part.
export function pick({ have, costs = {}, due = {}, factor = {}, minutes = MINUTES, learn = null }) {
  const known = Object.values(costs).some((v) => v > 0);
  const weight = (key) => {
    const c = known ? costs[TRAINERS[key].skill] || 0 : 1;
    return c * (key === "deep" ? DEEP_SHARE : 1) * (factor[key] == null ? 1 : factor[key]);
  };
  const fixed = {};
  if (have.puzzles && due.puzzles) fixed.puzzles = clamp(Math.ceil((due.puzzles * DUE_SECONDS) / 60), DUE_MIN, DUE_MAX);
  if (have.deep && due.deep) fixed.deep = DEEP_DUE;
  if (have.learn && learn && LEARN_MIN[learn.part]) fixed.learn = LEARN_MIN[learn.part];
  // one trainer per skill (the first this device has, in TRAINERS' order), except tactics: the puzzles and Think deep
  const bySkill = {};
  for (const key of Object.keys(TRAINERS)) {
    if (key === "learn" || !have[key] || weight(key) <= 0) continue;
    const s = key === "deep" ? "calculation" : TRAINERS[key].skill;
    if (!bySkill[s]) bySkill[s] = key;
  }
  const ranked = Object.values(bySkill).sort((a, b) => weight(b) - weight(a));
  let chosen = ranked.slice(0, SKILL_PARTS);
  for (const key of Object.keys(fixed)) if (!chosen.includes(key)) chosen.push(key);
  const rest = minutes - Object.values(fixed).reduce((a, b) => a + b, 0);
  // the parts that only get a share need PART_MIN each: drop the lightest until they fit
  const sharing = () => chosen.filter((k) => !fixed[k]);
  while (sharing().length && rest < PART_MIN * sharing().length) {
    const lightest = sharing().sort((a, b) => weight(a) - weight(b))[0];
    chosen = chosen.filter((k) => k !== lightest);
  }
  const out = chosen.map((key) => ({ key, skill: TRAINERS[key].skill, min: fixed[key] || PART_MIN,
    due: key === "puzzles" || key === "deep" ? due[key] || 0 : 0, weight: Math.round(weight(key) * 10) / 10,
    cost: known ? costs[TRAINERS[key].skill] || 0 : null, ...(key === "learn" ? { unit: learn.unit, part: learn.part } : {}) }));
  // the minutes left go where the weight is (due parts too: due and costly is worth more); the lesson keeps its own
  // time unless it is the only part
  const given = out.reduce((a, p) => a + p.min, 0);
  const sharers = out.some((p) => p.key !== "learn") ? out.filter((p) => p.key !== "learn") : out;
  const extra = split(Object.fromEntries(sharers.map((p) => [p.key, weight(p.key)])), Math.max(0, minutes - given), 0);
  for (const p of out) p.min += extra[p.key] || 0;
  return out.sort((a, b) => (b.due > 0) - (a.due > 0) || (b.key === "learn") - (a.key === "learn") || b.weight - a.weight);
}

// ---------------------------------------------------------------- the run
export function newRun(parts, now = Date.now()) {
  return { day: dayOf(new Date(now)), start: now, at: 0, partStart: now, parts: parts.map((p) => ({ ...p, spent: 0 })) };
}

export const current = (run) => (run && run.at < run.parts.length ? run.parts[run.at] : null);

export function secondsLeft(run, now = Date.now()) {  // in the current part (negative: over its time)
  const p = current(run);
  return p ? Math.round(p.min * 60 - p.spent - (now - run.partStart) / 1000) : 0;
}

export function advance(run, now = Date.now()) {  // the current part ends; true when the run is over
  const p = current(run);
  if (p) p.spent = Math.round(p.spent + (now - run.partStart) / 1000);
  run.at += 1;
  run.partStart = now;
  if (run.at >= run.parts.length) run.end = now;
  return Boolean(run.end);
}

export function finish(run, now = Date.now()) {  // ends the run now (the rest of the parts get no time)
  while (!run.end) advance(run, now);
  return run;
}

export const logRow = (run) => ({ day: run.day, start: run.start, end: run.end, parts: run.parts.map((p) => [p.key, p.min, p.spent]) });

export function activeRun() {
  try {
    const run = JSON.parse(localStorage.getItem(RUN_KEY) || "null");
    if (run && !run.end && run.day === day()) return run;
  } catch (e) { /* no storage: no run carried between screens */ }
  return null;
}

export function keepRun(run) {
  try {
    if (run && !run.end) localStorage.setItem(RUN_KEY, JSON.stringify(run));
    else localStorage.removeItem(RUN_KEY);
  } catch (e) { /* as above */ }
}

// ---------------------------------------------------------------- the session log
export const emptyLog = () => ({ v: 1, runs: [], reviewed: {}, started: {} });

// A change joins the log: runs by their start (the last KEEP_RUNS), the reviewed games and the trainers' first days
// keep the earliest day. app/session.py does the same on the laptop.
export function mergeLog(log, patch) {
  const out = { ...emptyLog(), ...(log || {}) };
  out.runs = [...(out.runs || [])];
  out.reviewed = { ...(out.reviewed || {}) };
  out.started = { ...(out.started || {}) };
  for (const r of (patch && patch.runs) || []) {
    if (!out.runs.some((x) => x.start === r.start)) out.runs.push(r);
  }
  out.runs = out.runs.sort((a, b) => a.start - b.start).slice(-KEEP_RUNS);
  for (const [k, d] of Object.entries((patch && patch.reviewed) || {})) if (!out.reviewed[k] || d < out.reviewed[k]) out.reviewed[k] = d;
  for (const [k, d] of Object.entries((patch && patch.started) || {})) if (!out.started[k] || d < out.started[k]) out.started[k] = d;
  return out;
}

export async function loadLog() {
  if (!api.PHONE) {
    try { return mergeLog(emptyLog(), await api.get("/api/session")); } catch (e) { return emptyLog(); }
  }
  try { return mergeLog(emptyLog(), JSON.parse(localStorage.getItem(LOG_KEY) || "null")); } catch (e) { return emptyLog(); }
}

export async function saveLog(patch) {
  if (!api.PHONE) {
    try { return mergeLog(emptyLog(), await api.post("/api/session", patch)); } catch (e) { return null; }
  }
  try {
    const next = mergeLog(JSON.parse(localStorage.getItem(LOG_KEY) || "null"), patch);
    localStorage.setItem(LOG_KEY, JSON.stringify(next));
    return next;
  } catch (e) { return null; }
}

export const runsOn = (log, d = day()) => (log.runs || []).filter((r) => r.day === d && r.end);

// The weekly game plan (step 31 c): a loss opened in Review > My games counts as reviewed today.
export function markReviewed(id) {
  return saveLog({ reviewed: { [id]: day() } });
}

// A loss reviewed on time: by the day after it was played (the nightly update brings evening games the next morning).
export const onTime = (loss, reviewed) => Boolean(reviewed && reviewed <= addDays(loss.day, 1));

export const addDay = (d, k) => addDays(d, k);
