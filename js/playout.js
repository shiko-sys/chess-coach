// The play-out trainer (trainer step 5): positions of your own games where you stayed clearly winning and didn't win
// ("Finish the job"), or were clearly losing and lost ("Save the game"), played to the end against a bot in Play.
// playout.py picks them from the saved evals (app_data.json "playout"); this file keeps your attempts in the data
// folder (playout_progress.json) and brings back the ones you failed, on the puzzles' FSRS schedule.
//
// Progress: { v: 1, p: { id: { c: FSRS card or null, tries, wins, pos } }, log: [attempt], opts: { bot, elo } }.
// A position finished (or saved) at its first try is done: no card. A failed one gets a card, and while it has one,
// each try on or after its due day moves it: done = "good", not done = "again". Another try the same day is practice:
// it is logged with n: 0 and changes neither the schedule nor the weekly rate.

import * as api from "./api.js";
import { addDays, day, dueDay, monday, reviewCard } from "./puzzles.js";

export const KINDS = ["finish", "save"];
const LOG_DAYS = 366;

const empty = () => ({ v: 1, p: {}, log: [], opts: { bot: "maia", elo: null } });

export async function loadState() {
  if (api.PHONE) return empty();
  try {
    const saved = await api.get("/api/playout");
    return saved && saved.v === 1 ? { ...empty(), ...saved, opts: { ...empty().opts, ...(saved.opts || {}) } } : empty();
  } catch {
    return empty();
  }
}

let saving = Promise.resolve();
export function saveState(state) {  // one save at a time, in order, so a quick second save can't be overwritten
  const copy = JSON.parse(JSON.stringify(state));
  saving = saving.then(() => api.post("/api/playout", copy)).catch(() => {});
  return saving;
}

const isDue = (entry, today) => Boolean(entry && entry.c && dueDay(entry) <= today);

// The positions of one kind in the order they are offered: the failed ones due again (oldest due first), then the new
// ones (newest game first).
export function queue(data, state, kind) {
  const today = day();
  const due = Object.values(state.p).filter((e) => e.pos && e.pos.kind === kind && isDue(e, today))
    .sort((a, b) => dueDay(a).localeCompare(dueDay(b))).map((e) => e.pos);
  const fresh = ((data && data.playout && data.playout[kind]) || []).filter((pos) => !state.p[pos.id]);
  return { due, fresh };
}

export function dueCount(state) {
  const today = day();
  return Object.values(state.p).filter((e) => isDue(e, today)).length;
}

export function nextDue(state) {  // the first day a failed position comes back, or null
  const days = Object.values(state.p).filter((e) => e.c).map(dueDay).sort();
  return days[0] || null;
}

// Done? Finish the job = a win; save the game = a draw or a win. `over` = the bot server's { result, reason }.
export function success(kind, over, userColor) {
  const mine = userColor === "white" ? "1-0" : "0-1";
  return over.result === mine || (kind === "save" && over.result === "1/2-1/2");
}

// The clock a position starts with by default: the one I had then when the game was lost on time, else none.
export const defaultClock = (pos) => (pos.kind === "finish" && pos.time_end && pos.clock != null ? "game" : "off");

// Count one finished play-out. Returns { ok, counted, due }: due = the day it comes back, or null when it's done.
export function record(state, pos, over, userColor, extra = {}) {
  const now = new Date(), today = day();
  const ok = success(pos.kind, over, userColor);
  const before = state.p[pos.id];
  const counted = !before || isDue(before, today);
  const entry = before ? { ...before, pos } : { c: null, tries: 0, wins: 0, pos };
  if (counted && (entry.c || !ok)) entry.c = reviewCard(entry.c, ok, now);
  entry.tries += 1;
  entry.wins += ok ? 1 : 0;
  state.p[pos.id] = entry;
  state.log = (state.log || []).filter((e) => e.d >= addDays(today, -LOG_DAYS));
  state.log.push({ t: now.getTime(), d: today, id: pos.id, k: pos.kind, ok: ok ? 1 : 0, n: counted ? 1 : 0,
    r: over.result, why: over.reason, ...extra });
  saveState(state);
  return { ok, counted, due: entry.c ? dueDay(entry) : null };
}

// Week by week (Monday to Sunday), the last `count` weeks: counted tries and successes per kind.
export function weeks(state, count = 8) {
  const counted = (state.log || []).filter((e) => e.n);
  const thisWeek = monday(day());
  const rows = [];
  for (let back = count - 1; back >= 0; back--) {
    const start = addDays(thisWeek, -7 * back), end = addDays(start, 7);
    const inside = counted.filter((e) => e.d >= start && e.d < end);
    const row = { start };
    for (const kind of KINDS) {
      const mine = inside.filter((e) => e.k === kind);
      row[kind] = { tried: mine.length, ok: mine.filter((e) => e.ok).length };
    }
    rows.push(row);
  }
  return rows;
}
