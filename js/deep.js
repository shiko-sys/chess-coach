// Trainer step 29, the long calculation (Today > Think deep, laptop only): critical positions of my games where
// Stockfish's best line is long and forcing (chess_coach/deep.py, app_data "deep.calc"). I play the whole line I see on
// a board that stays put; Stockfish says how many half-moves of it stay sound (app/deep.py). Solved = at least the
// forcing part of Stockfish's line (`need`). This file keeps the tries in the data folder (deep_progress.json) and
// brings back the positions I didn't solve, on the puzzles' FSRS schedule, like the play-outs (playout.js).
//
// Progress: { v: 1, p: { id: { c: FSRS card or null, tries, best, pos } }, log: [try] }; a try: { d: day, t: time, id,
// depth, n: half-moves played, need, ok, first: 1 for a position's first try, practice: 1 for another try the same day }.
// A position solved at its first try is done (no card). A failed one gets a card, and while it has one, each try on or
// after its due day moves it: solved = "good", not = "again". Another try before then is practice: logged, nothing moves.

import * as api from "./api.js";
import { day, dueDay, reviewCard } from "./puzzles.js";

const LOG_DAYS = 400;  // the depth by month needs a year

export const empty = () => ({ v: 1, p: {}, log: [] });

export async function loadState() {
  if (api.PHONE) return empty();
  try {
    const saved = await api.get("/api/deep");
    return saved && saved.v === 1 && saved.p && Array.isArray(saved.log) ? { ...empty(), ...saved } : empty();
  } catch {
    return empty();
  }
}

let saving = Promise.resolve();
export function saveState(state) {  // one save at a time, in order
  const copy = JSON.parse(JSON.stringify(state));
  saving = saving.then(() => api.post("/api/deep", copy)).catch(() => {});
  return saving;
}

const isDue = (entry, today) => Boolean(entry && entry.c && dueDay(entry) <= today);

// The positions in the order they are offered: the failed ones due again (oldest due first), then the new ones (newest
// game first).
export function queue(data, state) {
  const today = day();
  const due = Object.values(state.p).filter((e) => e.pos && isDue(e, today))
    .sort((a, b) => dueDay(a).localeCompare(dueDay(b))).map((e) => e.pos);
  const fresh = (((data && data.deep) || {}).calc || []).filter((pos) => !state.p[pos.id]);
  return { due, fresh };
}

export const triesToday = (state) => state.log.filter((e) => e.d === day()).length;

// One try: `depth` sound half-moves of the `played` I entered. Returns { ok, first, practice, due }.
export function record(state, pos, depth, played, now = new Date()) {
  const today = day(), ok = depth >= pos.need;
  const entry = state.p[pos.id] || { c: null, tries: 0, best: 0 };
  const first = !entry.tries, due = isDue(entry, today);
  if (first) entry.c = ok ? null : reviewCard(null, false, now);
  else if (due) entry.c = reviewCard(entry.c, ok, now);
  entry.tries += 1;
  entry.best = Math.max(entry.best || 0, depth);
  entry.pos = pos;
  state.p[pos.id] = entry;
  const practice = !first && !due;
  state.log.push({ d: today, t: now.getTime(), id: pos.id, depth, n: played, need: pos.need, ok: ok ? 1 : 0,
    ...(first ? { first: 1 } : {}), ...(practice ? { practice: 1 } : {}) });
  const oldest = day(-LOG_DAYS);
  state.log = state.log.filter((e) => e.d >= oldest);
  return { ok, first, practice, due: entry.c ? dueDay(entry) : null };
}

// My calculation depth by month: the mean sound half-moves of the positions' first tries, [[month, mean, tries]]
// (log: this device's tries, or the phone's copy [[day, depth, need]] from data.json "deep_log").
export function depthByMonth(log) {
  const by = {};
  for (const e of log || []) {
    const [d, depth, first] = Array.isArray(e) ? [e[0], e[1], true] : [e.d, e.depth, e.first];
    if (!first || typeof depth !== "number" || !d) continue;
    const m = d.slice(0, 7);
    (by[m] = by[m] || []).push(depth);
  }
  return Object.keys(by).sort().map((m) => [m, Math.round((10 * by[m].reduce((a, b) => a + b, 0)) / by[m].length) / 10, by[m].length]);
}

// The mean depth of the first tries from `from` (a day, "YYYY-MM-DD") on, or null: { mean, tries }.
export function depthSince(log, from) {
  const got = (log || []).map((e) => (Array.isArray(e) ? [e[0], e[1], true] : [e.d, e.depth, e.first]))
    .filter(([d, depth, first]) => first && typeof depth === "number" && d >= from).map(([, depth]) => depth);
  return got.length ? { mean: Math.round((10 * got.reduce((a, b) => a + b, 0)) / got.length) / 10, tries: got.length } : null;
}
