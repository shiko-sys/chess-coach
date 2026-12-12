// Milestones (2026-12-12): calm medals in Progress, each with the day it was reached or how far there is to go.
// Everything comes from what the app already keeps: the ratings by day (app_data.ratings), the games by day
// (app_data.calendar), my puzzle answers (the puzzle progress: past days + the log), the Maia ladder's games
// (ladder.json, laptop) and Today's 20 minutes runs (session_log.json, laptop). Nothing new is saved.

const RATING_STEP = 100;
const GAME_MARKS = [1000, 5000, 10000, 25000];
const PUZZLE_MARKS = [50, 250, 1000, 2500];
const STREAK_MARKS = [7, 30, 100];

const dayOf = (iso) => String(iso || "").slice(0, 10);

// The first day a running total reaches each mark: [[mark, day or null], ...] from {day: count} (days in any order).
export function reached(byDay, marks) {
  const days = Object.keys(byDay || {}).sort();
  const out = marks.map((m) => [m, null]);
  let total = 0;
  for (const d of days) {
    total += byDay[d] || 0;
    for (const row of out) if (!row[1] && total >= row[0]) row[1] = d;
  }
  return { marks: out, total };
}

// The longest run of days in a row with something on it, and the day it reached each mark.
export function streaks(byDay, marks) {
  const days = Object.keys(byDay || {}).filter((d) => byDay[d] > 0).sort();
  const out = marks.map((m) => [m, null]);
  let run = 0, best = 0, prev = null;
  for (const d of days) {
    run = prev && (Date.parse(d) - Date.parse(prev)) === 86400000 ? run + 1 : 1;
    prev = d;
    best = Math.max(best, run);
    for (const row of out) if (!row[1] && run >= row[0]) row[1] = d;
  }
  return { marks: out, best };
}

// Each 100-point mark a time class's rating crossed (above where it started), with its first day, and the next one.
export function ratingMarks(ratings, tc) {
  const days = (ratings && ratings.days) || [], series = ((ratings && ratings.series) || {})[tc] || [];
  const first = series.find((v) => v != null);
  if (first == null) return null;
  const crossed = [];
  let next = (Math.floor(first / RATING_STEP) + 1) * RATING_STEP;
  series.forEach((v, i) => {
    while (v != null && v >= next) { crossed.push([next, days[i]]); next += RATING_STEP; }
  });
  return { crossed, next, now: (ratings.current || {})[tc] ?? series[series.length - 1] };
}

// Puzzle answers by day: the days the log no longer keeps (past) and the log itself (the bigger count wins a day).
export function puzzleDays(state) {
  const out = {};
  for (const [d, counts] of Object.entries((state && state.past) || {})) out[d] = (counts || [])[0] || 0;
  const fromLog = {};
  for (const a of (state && state.log) || []) {
    const d = a.d || (a.t ? new Date(a.t).toISOString().slice(0, 10) : "");
    if (d) fromLog[d] = (fromLog[d] || 0) + 1;
  }
  for (const [d, n] of Object.entries(fromLog)) out[d] = Math.max(out[d] || 0, n);
  return out;
}

// The medals: [{ key, vars, day (reached) or null, have, need }], reached ones first (newest first), then the next ones.
export function milestones({ data, puzzles = null, ladder = null, runs = null }) {
  const out = [];
  const tcs = Object.entries(((data.ratings || {}).story) || {}).sort((a, b) => (b[1].games || 0) - (a[1].games || 0)).map(([tc]) => tc);
  for (const tc of tcs.slice(0, 2)) {  // my two most played time classes
    const r = ratingMarks(data.ratings, tc);
    if (!r) continue;
    for (const [mark, day] of r.crossed.slice(-2)) out.push({ key: "rating", vars: { tc, n: mark }, day, have: mark, need: mark });
    out.push({ key: "rating", vars: { tc, n: r.next }, day: null, have: r.now, need: r.next });
  }
  const games = reached((data.calendar || {}).games, GAME_MARKS);
  pushMarks(out, "games", games.marks, games.total);
  const playing = streaks((data.calendar || {}).games, STREAK_MARKS);
  pushMarks(out, "play_streak", playing.marks, playing.best);
  if (puzzles) {
    const solved = reached(puzzleDays(puzzles), PUZZLE_MARKS);
    pushMarks(out, "puzzles", solved.marks, solved.total);
  }
  if (ladder && ladder.length) {
    const wins = {};
    for (const g of ladder) if (g.outcome === "win" && (!wins[g.elo] || g.time < wins[g.elo])) wins[g.elo] = g.time;
    const won = Object.keys(wins).map(Number).sort((a, b) => a - b);
    for (const elo of won.slice(-2)) out.push({ key: "ladder", vars: { n: elo }, day: dayOf(wins[elo]), have: 1, need: 1 });
    const nextElo = (won.length ? won[won.length - 1] : 1000) + 100;
    if (nextElo <= 1900) out.push({ key: "ladder", vars: { n: nextElo }, day: null, have: 0, need: 1 });
  }
  if (runs) {
    const full = runs.filter((r) => r && r.parts && r.parts.length).map((r) => dayOf(new Date(r.start).toISOString())).sort();
    out.push({ key: "session", vars: {}, day: full[0] || null, have: full.length ? 1 : 0, need: 1 });
  }
  const done = out.filter((m) => m.day).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));  // ties keep their order
  const next = out.filter((m) => !m.day).sort((a, b) => b.have / b.need - a.have / a.need);
  return [...done, ...next];
}

// The last two marks reached and the next one (of a list of [mark, day]).
function pushMarks(out, key, marks, have) {
  const got = marks.filter(([, d]) => d), nextMark = marks.find(([, d]) => !d);
  for (const [n, day] of got.slice(-2)) out.push({ key, vars: { n }, day, have: n, need: n });
  if (nextMark) out.push({ key, vars: { n: nextMark[0] }, day: null, have, need: nextMark[0] });
}
