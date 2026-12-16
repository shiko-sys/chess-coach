// Phase 12, step 36 (TRAINER_PLAN.md): learn the idea first, then practise it. A unit is one pattern family of my
// mistakes (motifs.py's types; Lichess puzzles by their theme group). It shows the idea in words, two worked examples
// from my games, and a practice block: BLOCK puzzles of the pattern in a row, played in Today's puzzle player. Its
// progress comes from the answer log, which the phone and the laptop already share: learned when NEED of the last BLOCK
// answers on its puzzles were right. Only the "read" marks are new, kept per device (localStorage).

import { day, dueDay } from "./puzzles.js";
import { mainClass } from "./three.js";

export const UNITS = [
  { key: "loose", motifs: ["hanging", "hanging_pawn", "capture_missed"], groups: ["hanging"] },
  { key: "mate", motifs: ["mate_allowed", "mate_missed", "back_rank"], groups: ["mate", "back_rank"] },
  { key: "fork", motifs: ["fork_allowed", "fork_missed"], groups: ["fork"] },
  { key: "pin", motifs: ["pin_allowed", "pin_missed", "skewer_allowed", "skewer_missed"], groups: ["pin", "skewer"] },
  { key: "discovered", motifs: ["discovered_allowed", "discovered_missed"], groups: ["discovered"] },
  { key: "trapped", motifs: ["trapped_allowed", "trapped_missed"], groups: ["trapped"] },
];
export const BLOCK = 8;        // puzzles in a practice block
export const NEED = 6;         // right among the last BLOCK answers: the unit is learned
export const OWN_FIRST = 5;    // my own (and "not yet made") puzzles before the Lichess ones in a block
export const EXAMPLES = 2;     // worked examples from my games
const MINE = ["instead", "punish", "missed", "foresight", "quiz"];  // puzzles judged by their mistake type
const EXAMPLE_KINDS = ["instead", "punish"];  // my own mistake, with its lesson

export const unitByKey = (key) => UNITS.find((u) => u.key === key) || null;
export const unitOfMotif = (motif) => UNITS.find((u) => u.motifs.includes(motif)) || null;

// Does a puzzle train the unit? Mine by their mistake type, Lichess ones by their theme group.
export function belongs(unit, p) {
  if (!unit || !p) return false;
  if (p.kind === "lichess") return unit.groups.includes(p.group);
  return MINE.includes(p.kind) && unit.motifs.includes(p.motif);
}

// The units with puzzles to practise, costliest first: their share of the tactics cost in my main time class
// (skills.py, the same numbers as "3 things this week"), then the number of their puzzles.
export function orderUnits(S, items) {
  const tc = S && S.cost ? mainClass(S) : null;
  const tactics = tc && S.cost[tc] && S.cost[tc].skills && S.cost[tc].skills.tactics;
  const types = (tactics && tactics.types) || [];
  return UNITS.map((unit) => ({
    unit,
    share: types.filter(([type]) => unit.motifs.includes(type)).reduce((a, [, share]) => a + share, 0),
    count: items.filter((p) => belongs(unit, p)).length,
  })).filter((u) => u.count > 0).sort((a, b) => b.share - a.share || b.count - a.count).map((u) => u.unit);
}

// Worked examples: my own mistakes of the pattern that have a lesson in words (explain.py "v": 2), newest game first.
export function examples(unit, items, n = EXAMPLES) {
  return dedupe(items.filter((p) => belongs(unit, p) && EXAMPLE_KINDS.includes(p.kind) && p.explain && p.explain.v === 2))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(a.id).localeCompare(String(b.id)))
    .slice(0, n);
}

// The practice block: the unit's puzzles due again (the repeats' schedule), then new ones of mine (newest game first)
// up to OWN_FIRST, then Lichess ones (`near` picks them near my puzzle rating), then more of mine, then the ones I got
// wrong last time. Never a worked example (`skip`): its answer was just shown.
export function practiceSet(unit, items, { st = () => null, log = [], near = (list, k) => list.slice(0, k), skip = [],
  n = BLOCK, today = day() } = {}) {
  const pool = dedupe(items.filter((p) => belongs(unit, p) && !skip.includes(p.id)));
  const lastRight = new Map(log.map((e) => [e.id, e.r]));
  const isDue = (p) => { const s = st(p); return Boolean(s && s.c && dueDay(s) <= today); };
  const due = pool.filter(isDue).sort((a, b) => new Date(st(a).c.due) - new Date(st(b).c.due));
  const newMine = pool.filter((p) => !st(p) && p.kind !== "lichess")
    .sort((a, b) => (b.kind !== "foresight") - (a.kind !== "foresight") || String(b.date || "").localeCompare(String(a.date || "")));
  const newLichess = near(pool.filter((p) => !st(p) && p.kind === "lichess"), n);
  const wrong = pool.filter((p) => st(p) && !isDue(p) && lastRight.get(p.id) === 0);
  const out = [];
  for (const list of [due, newMine.slice(0, OWN_FIRST), newLichess, newMine.slice(OWN_FIRST), wrong]) {
    for (const p of list) if (out.length < n && !out.includes(p)) out.push(p);
  }
  return out;
}

// The unit's answers in the log (oldest first): every answer on one of its puzzles, wherever it was given (Today's
// puzzles count too: it is the same pattern). `known` maps a puzzle id to the puzzle (Lichess ones from the kept copies).
export function answers(unit, log, known) {
  return (log || []).filter((e) => belongs(unit, known.get(e.id)));
}

// Where I stand: answers so far, the last BLOCK of them and how many were right, learned or not.
export function progress(unit, log, known) {
  const all = answers(unit, log, known), last = all.slice(-BLOCK);
  const right = last.filter((e) => e.r).length;
  return { tried: all.length, last: last.length, right, learned: last.length >= BLOCK && right >= NEED };
}

// The unit to work on now: the first (costliest) one not learned yet, else the first.
export function current(units, isLearned) {
  return units.find((u) => !isLearned(u)) || units[0] || null;
}

// Step 39: a unit's next part: read the idea, see the examples (when it has some), practise; null once learned.
export function nextPart(read, prog, hasExamples = true) {
  if (prog && prog.learned) return null;
  if (!(read || {}).idea) return "idea";
  if (hasExamples && !read.examples) return "examples";
  return "practice";
}

// A unit's stage: its next part, or learned.
export const stage = (read, prog, hasExamples = true) => nextPart(read, prog, hasExamples) || "learned";

// Step 39: the units as one path, in their order: done (learned), now (the one I'm on: the first I started and haven't
// learned, else the first not learned), next (the first other one not learned), later (the rest). A unit I started
// stays "now" when the costs move another one ahead of it.
export function pathStates(units, isLearned, isStarted = () => false) {
  const open = units.filter((u) => !isLearned(u));
  const now = open.find(isStarted) || open[0] || null;
  const next = open.find((u) => u !== now) || null;
  return units.map((unit) => ({ unit, state: unit === now ? "now" : unit === next ? "next" : isLearned(unit) ? "done" : "later" }));
}

// ---------------------------------------------------------------- step 37: say it before you play it
// The question before the move, from the puzzle's facts. In my own mistake ("instead": I am to move) his threat as if
// it were his turn (explain.py's threat line): tap his piece or the square it wants. Else, when the answer takes
// something, the piece I can win: tap it. null without either (the caller leaves out calculation and blind puzzles).
// pos: square -> FEN letter (puzzles.js position).
export function sayQuestion(p, pos) {
  const th = p && p.explain && p.explain.threat;
  if (p && p.kind === "instead" && th && !th.none && Array.isArray(th.moves) && th.moves.length && th.fen) {
    const [uci, san] = th.moves[0];
    return { kind: "his", answers: [uci.slice(0, 2), uci.slice(2, 4)], uci, san, fen: th.fen };
  }
  const mover = p && p.color === "black" ? "b" : "w";
  const theirs = (ch) => Boolean(ch) && (ch === ch.toUpperCase() ? "w" : "b") !== mover;
  const takes = ((p && p.right) || []).filter((u) => theirs((pos || {})[u.slice(2, 4)]));
  if (!takes.length) return null;
  return { kind: "mine", answers: [...new Set(takes.map((u) => u.slice(2, 4)))], uci: takes[0] };
}

// A wrong move in a block brings a similar position: one more puzzle of the pattern joins the block's end, at most
// MORE_LATER times a block.
export const MORE_LATER = 3;

// ---------------------------------------------------------------- step 38: take it to games
// The day I started a unit (my first "Got it", practice block or focus game) is kept in the session log under this key.
export const startKey = (unit) => "unit:" + unit.key;

// The unit's mistakes in my real games week by week, from My skills' weekly counts (skills.py: "m:<type>": [my
// blunders of the type, my open moves]), in the shape proof.js verdict() reads: {tc: [[monday, {unit key: [bad, out
// of]}]]}. Weeks counted before the types were (no "typed") are left out.
export function unitWeeks(weeks, unit) {
  const out = {};
  for (const [tc, rows] of Object.entries(weeks || {})) {
    out[tc] = (rows || []).filter(([, c]) => c && c.typed).map(([monday, c]) =>
      [monday, { [unit.key]: [unit.motifs.reduce((a, k) => a + ((c["m:" + k] || [0])[0] || 0), 0), c.typed[1]] }]);
  }
  return out;
}

export const hasTypes = (weeks) => Object.values(weeks || {}).some((rows) => (rows || []).some(([, c]) => c && c.typed));

// In a focus game the coach watches one pattern: a move it flags (play_coach.py's check) stops me only when its
// mistake type is one of the unit's.
export const watches = (unit, type) => Boolean(unit && type && unit.motifs.includes(type));

// A focus game's summary from the coach's counts: the times its card stopped me, the moves I took back, the ones I
// played anyway, and the big mistakes of other kinds it let go.
export function focusSummary(c) {
  const came = (c && c.stopped) || 0, fixed = Math.min(came, (c && c.back) || 0);
  return { came, fixed, kept: came - fixed, moves: (c && c.moves) || 0, other: (c && c.other) || 0 };
}

// The focus games of a unit in the coach's game log (/api/coach/stats): how many, and their counts added up.
export function focusGames(games, unit) {
  const mine = (games || []).filter((g) => g && g.focus === unit.key);
  const sum = (k) => mine.reduce((a, g) => a + (Number(g[k]) || 0), 0);
  return { n: mine.length, came: sum("stopped"), fixed: Math.min(sum("stopped"), sum("back")),
    last: mine.length ? mine[mine.length - 1].day : null };
}

// ---------------------------------------------------------------- step 40: learn from my losses
// The three questions after a lost game (Review > My games). Where it turned: my move with the biggest drop in winning
// chances (TURN_MIN points at least); the choices: it and my next biggest drops, in game order. What I missed there: the
// unit of its mistake type (motifs.py) among other units, or "something else" when its type has none. Which rule would
// have saved it: the same units' rules. When the turning move has no unit, my next mistake that has one is offered
// (`other`). seed (the game's id) keeps a game's questions the same every time it is opened.
export const TURN_MIN = 10;
export const LOSS_CHOICES = 3;
const turnAround = (list, s) => list.map((x, i) => list[(i + s) % list.length]);

export function lossQuestions(moves, seed = 0) {
  const drop = (m) => (m.before == null || m.after == null ? 0 : m.before - m.after);
  const mine = (moves || []).map((m, k) => ({ m, k })).filter(({ m }) => m.me && drop(m) > 0)
    .sort((a, b) => drop(b.m) - drop(a.m) || a.k - b.k);
  if (!mine.length || drop(mine[0].m) < TURN_MIN) return null;
  const turn = mine[0].k, unit = unitOfMotif(moves[turn].motif);
  const s = Math.abs(Math.trunc(Number(seed))) || 0;
  const rest = UNITS.filter((u) => u !== unit);
  const picked = turnAround(rest, s % rest.length).slice(0, unit ? 2 : 3);
  const hit = unit ? null : mine.slice(1).find(({ m }) => unitOfMotif(m.motif));
  return {
    turn, choices: mine.slice(0, LOSS_CHOICES).map((x) => x.k).sort((a, b) => a - b), unit: unit ? unit.key : null,
    options: turnAround(unit ? [unit, ...picked] : picked, s).map((u) => u.key),
    rules: unit ? turnAround([unit, ...picked], s + 1).map((u) => u.key) : [],
    other: hit ? { k: hit.k, unit: unitOfMotif(hit.m.motif).key } : null,
  };
}

// ---------------------------------------------------------------- the "read" marks (per device)
const READ_KEY = "chess-coach-learn";
export function readMarks(store = globalThis.localStorage) {
  try { return JSON.parse((store && store.getItem(READ_KEY)) || "{}") || {}; } catch (e) { return {}; }
}
export function markRead(unitKey, part, store = globalThis.localStorage) {
  const marks = readMarks(store);
  marks[unitKey] = { ...(marks[unitKey] || {}), [part]: 1 };
  try { if (store) store.setItem(READ_KEY, JSON.stringify(marks)); } catch (e) { /* private mode: it shows again */ }
  return marks;
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((p) => p && !seen.has(p.id) && seen.add(p.id));
}
