// Puzzles: from your own games (puzzles.py picks and checks them) and themed Lichess puzzles near your level
// (lichess.py); this file plays them. Every day: the repeats that are due first, then new puzzles from your games (half
// of them from your most common mistake, mixed so the theme can't be guessed), then Lichess puzzles near your puzzle
// rating. When a puzzle comes back is decided by FSRS (ts-fsrs, lib/ts-fsrs.umd.js): from your answers it estimates
// how fast you forget, and brings a puzzle back while you'd still solve it 9 times in 10. Lichess puzzles also move your
// puzzle rating (Glicko-2, the system Lichess uses). Progress: the app's data folder (puzzle_progress.json), or the
// phone's storage. The old progress (1/3/7-day repeats, version 1) is converted the first time and kept as it was.
//
// "Mistakes you haven't made yet" (trainer step 6, foresight_bot.bat) come after your own new puzzles: positions you
// often reach where Gojo bot thinks you'd likely play a move Stockfish calls a mistake; every move there was checked.
// Then your endgames (trainer step 10): positions of 5 pieces or fewer where your move changed the tablebase result;
// the right answers are the moves that keep it.
//
// Puzzle ids "<game>:<ply>:<kind>", "lichess:<id>" and "foresight:<position>" never change, so saved progress always
// finds its puzzle.
//
// The calculation trainer (trainer step 21): a puzzle of 3+ half-moves (your own, after you tried it, or one of the
// week's Lichess calculation set) with the board kept at its start; the first 2, 4 or 6 half-moves of its solution are
// written as text and you find the next move in your head. Id "calc:<puzzle id>:<half-moves>". Your level (how many
// half-moves) is worked out from the log, so both devices agree: CALC_UP right in a row at a level moves it up,
// CALC_DOWN wrong in a row moves it down (new puzzles only).
//
// "What does he want?" (trainer step 29, chess_coach/deep.py): a critical position of mine (one move holds) where he has
// a real threat. First his move (p.threat: his legal moves as if it were his turn, the right ones, his line and what it
// does), then mine (p.right). Id "threat:<game>:<ply>"; right = both right; the log keeps the first part as `h`.

import * as api from "./api.js";

export const WAIT = [1, 3, 7];   // the old repeats (progress version 1): used to convert it
const LOG_DAYS = 182;
export const RETENTION = 0.9;    // a puzzle comes back while you'd still solve it 9 times in 10
export const LEARNED_DAYS = 21;  // a puzzle you'd still remember after 3 weeks counts as learned
const FAST_SECONDS = 10;         // a repeat solved this fast was easy
export const START_RATING = { r: 1500, rd: 350, vol: 0.06, n: 0 };
const two = (h) => String(h).padStart(2, "0");

export const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

export function day(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return dayOf(d);
}

// ---------------------------------------------------------------- FSRS cards (saved with their dates as text)
const FSRS = globalThis.FSRS;
let scheduler = null;
function fsrs() {  // no fuzz and no same-day steps: both devices give the same answer the same day
  scheduler = scheduler || FSRS.fsrs(FSRS.generatorParameters({ request_retention: RETENTION, enable_fuzz: false, enable_short_term: false }));
  return scheduler;
}
const asCard = (c) => ({ ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined });
const plainCard = (c) => JSON.parse(JSON.stringify(c));
export const dueDay = (entry) => dayOf(new Date(entry.c.due));
export const isLearned = (entry) => Boolean(entry && entry.c && entry.c.stability >= LEARNED_DAYS);
// One review of a card on the same schedule (the play-out trainer's positions use it): right = "good", wrong = "again".
export function reviewCard(card, right, now = new Date()) {
  const grade = right ? FSRS.Rating.Good : FSRS.Rating.Again;
  return plainCard(fsrs().next(card ? asCard(card) : FSRS.createEmptyCard(now), now, grade).card);
}

// ---------------------------------------------------------------- the puzzle rating: Glicko-2 (Glickman, 2012)
// One Lichess puzzle = one game against a player of the puzzle's rating; score 1 = solved.
export function glicko(player, opponent, score, tau = 0.5) {
  const SCALE = 173.7178;
  const mu = (player.r - 1500) / SCALE, phi = player.rd / SCALE, sigma = player.vol;
  const muJ = (opponent.r - 1500) / SCALE, phiJ = opponent.rd / SCALE;
  const g = 1 / Math.sqrt(1 + (3 * phiJ * phiJ) / (Math.PI * Math.PI));
  const E = 1 / (1 + Math.exp(-g * (mu - muJ)));
  const v = 1 / (g * g * E * (1 - E));
  const delta = v * g * (score - E);
  const a = Math.log(sigma * sigma);
  const f = (x) => (Math.exp(x) * (delta * delta - phi * phi - v - Math.exp(x))) / (2 * (phi * phi + v + Math.exp(x)) ** 2) - (x - a) / (tau * tau);
  let A = a, B;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else { let k = 1; while (f(a - k * tau) < 0) k += 1; B = a - k * tau; }
  let fA = f(A), fB = f(B);
  while (Math.abs(B - A) > 1e-6) {
    const C = A + ((A - B) * fA) / (fB - fA), fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA /= 2;
    B = C; fB = fC;
  }
  const sigmaNew = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + sigmaNew * sigmaNew);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * g * (score - E);
  return { r: 1500 + SCALE * muNew, rd: Math.max(40, Math.min(350, SCALE * phiNew)), vol: sigmaNew };
}

export function addDays(dayText, n) {
  const d = new Date(dayText + "T00:00:00");
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function monday(dayText) {
  return addDays(dayText, -((new Date(dayText + "T00:00:00").getDay() + 6) % 7));
}

function hash(text) {  // FNV-1a: a pseudo-random number per text, the same every time
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Blind puzzles (trainer step 16, built in step 21): about 1 puzzle in `every` is played blind, picked by its id and
// the day, so the choice doesn't change when the page is drawn again. Calculation puzzles are blind already.
export function blindPick(p, every) {
  return Boolean(every) && p.kind !== "calc" && hash(`${day()}:blind:${p.id}`) % every === 0;
}

// ---------------------------------------------------------------- the calculation trainer (trainer step 21)
export const CALC_DEPTHS = [2, 4, 6];  // the half-moves written as text at levels 1, 2 and 3
export const CALC_UP = 5;              // right in a row (new puzzles) to move up a level
export const CALC_DOWN = 3;            // wrong in a row to move down
const isCalcId = (id) => id.startsWith("calc:");

export function calcParts(id) {  // "calc:lichess:abc:4" -> ["lichess:abc", 4]
  const cut = id.lastIndexOf(":");
  return [id.slice(5, cut), Number(id.slice(cut + 1))];
}

// The level from the answers in the log (first tries of calculation puzzles, oldest first): { level, run, miss, depth }.
export function calcLevel(log) {
  let level = 1, run = 0, miss = 0;
  for (const e of [...(log || [])].filter((x) => x.f && isCalcId(x.id)).sort((a, b) => a.t - b.t)) {
    if (calcParts(e.id)[1] !== CALC_DEPTHS[level - 1]) continue;
    if (e.r) {
      run += 1; miss = 0;
      if (run >= CALC_UP && level < CALC_DEPTHS.length) { level += 1; run = 0; }
    } else {
      miss += 1; run = 0;
      if (miss >= CALC_DOWN && level > 1) { level -= 1; miss = 0; }
    }
  }
  return { level, run, miss, depth: CALC_DEPTHS[level - 1] };
}

// A puzzle as a calculation puzzle: its solution's best line for `depth` half-moves, then the step after it (its legal
// moves, right answers and branches come from the puzzle's solution tree). null when the solution is shorter.
export function calcItem(src, depth) {
  let node = src.tree ? { ...src.tree, legal: src.legal, lines: src.lines } : null;
  const shown = [];
  while (node && shown.length < depth) {
    const branch = node.branches && node.branches[node.best];
    if (!branch || !branch.next || branch.line.length < 2) return null;
    shown.push(branch.line[0], branch.line[1]);
    node = branch.next;
  }
  if (!node || !node.legal || !node.right) return null;
  const { tree, legal, right, lines, reply, reply_san, explain, ...rest } = src;
  const best = node.branches && node.branches[node.best];
  return { ...rest, id: `calc:${src.id}:${depth}`, kind: "calc", src: src.id, src_kind: src.kind, depth, shown,
    legal: node.legal, right: node.right, lines: node.lines || [[node.best, null, null]],
    reply: best && best.line[1] ? best.line[1][0] : null, reply_san: best && best.line[1] ? best.line[1][1] : null,
    tree: node.branches ? { right: node.right, best: node.best, branches: node.branches } : undefined };
}

// ---------------------------------------------------------------- the puzzle sprint (extras step 24)
// Lichess puzzles in a race (screens/sprint.js): the first one `below` under my puzzle rating (not under `floor`, the
// easiest we keep: lichess.py's SPRINT_BELOW and PUZZLE_RATINGS), every solve makes the next one `step` harder, a miss
// keeps it as hard and costs `penalty` seconds (timed) or one of the `lives`. It never moves the puzzle rating or a card:
// only the best per way to play and a short record of every run are kept (state.sprint), and they sync like the answers.
export const SPRINT = { below: 600, floor: 800, step: 40, penalty: 10, lives: 3, keepRuns: 400,
  modes: [["3", 180], ["5", 300], ["lives", 0]] };  // [way to play, seconds (0 = no clock)]

export const sprintStart = (rating) => Math.max(SPRINT.floor, Math.round((rating || START_RATING.r) - SPRINT.below));

// The next puzzle: one not used yet with a rating near `target` (a random one within half a band of 50), else the
// closest.
export function sprintPick(items, used, target, rand = Math.random) {
  const free = items.filter((p) => !used.has(p.id));
  if (!free.length) return null;
  const near = free.filter((p) => Math.abs(p.rating - target) <= 25);
  if (near.length) return near[Math.floor(rand() * near.length)];
  return free.reduce((a, b) => (Math.abs(b.rating - target) < Math.abs(a.rating - target) ? b : a));
}

// A best = [time, solved, missed, hardest solved]: more solved wins, then the harder top.
const betterRun = (a, b) => !b || a[1] > b[1] || (a[1] === b[1] && a[3] > b[3]);

// Two sprint records joined: the better best per way to play, every run once (by its time).
export function mergeSprint(a, b) {
  if (!a && !b) return null;
  const best = { ...((a && a.best) || {}) };
  for (const [mode, run] of Object.entries((b && b.best) || {})) if (betterRun(run, best[mode])) best[mode] = run;
  const seen = new Set(), runs = [];
  for (const run of [...((a && a.runs) || []), ...((b && b.runs) || [])].sort((x, y) => x[0] - y[0])) {
    if (!seen.has(run[0])) { seen.add(run[0]); runs.push(run); }
  }
  return { best, runs: runs.slice(-SPRINT.keepRuns) };
}

// ---------------------------------------------------------------- positions (the page doesn't know chess rules:
// Python sent every legal move with the puzzle)
export function position(placement) {
  const pos = {};
  placement.split("/").forEach((row, i) => {
    let file = 0;
    for (const ch of row) {
      if (ch >= "1" && ch <= "8") { file += Number(ch); continue; }
      pos[String.fromCharCode(97 + file) + (8 - i)] = ch;
      file++;
    }
  });
  return pos;
}

export function placement(pos) {
  const rows = [];
  for (let rank = 8; rank >= 1; rank--) {
    let row = "", empty = 0;
    for (let file = 0; file < 8; file++) {
      const ch = pos[String.fromCharCode(97 + file) + rank];
      if (!ch) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += ch;
    }
    rows.push(row + (empty || ""));
  }
  return rows.join("/");
}

// The position after a legal move: castling moves the rook, en passant removes the pawn, a promotion puts the piece.
export function apply(pos, uci) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4), piece = pos[from];
  const next = { ...pos };
  delete next[from];
  if ((piece === "P" || piece === "p") && from[0] !== to[0] && !pos[to]) delete next[to[0] + from[1]];
  if ((piece === "K" || piece === "k") && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2) {
    const [rookFrom, rookTo] = to[0] === "g" ? ["h", "f"] : ["a", "d"];
    next[rookTo + from[1]] = next[rookFrom + from[1]];
    delete next[rookFrom + from[1]];
  }
  next[to] = uci[4] ? (piece === "P" ? uci[4].toUpperCase() : uci[4]) : piece;
  return next;
}

// ---------------------------------------------------------------- the trainer: today's plan and the answers
function emptyState() {
  return { v: 2, p: {}, day: "", fresh: 0, freshTop: 0, freshLi: 0, freshFs: 0, freshEg: 0, freshRp: 0, freshCa: 0, freshTh: 0, extra: 0, log: [], keep: {}, rating: null, sprint: null,
    ao: [], past: {} };  // extras step 17: After the opening's answers, and what the days older than the log held
}

// Answers older than LOG_DAYS leave the log, but what they were stays, per day: past[day] = [answers, right, After the
// opening right, After the opening wrong], so the cat's XP (cat.js) and the chess-days calendar never go down. For a
// day both devices know, the bigger counts win (never added: the same answers may be in both).
export const maxDay = (a, b) => [0, 1, 2, 3].map((i) => Math.max((a || [])[i] || 0, (b || [])[i] || 0));
function prune(state) {
  const oldest = day(-LOG_DAYS), gone = {}, seen = new Set();
  const box = (d) => gone[d] || (gone[d] = [0, 0, 0, 0]);
  for (const e of state.log || []) if (e.d < oldest) { const g = box(e.d); g[0] += 1; g[1] += e.r ? 1 : 0; }
  for (const [t, id, r] of state.ao || []) {
    const d = dayOf(new Date(t));
    if (d >= oldest || seen.has(d + "|" + id)) continue;  // a position counts once a day
    seen.add(d + "|" + id);
    box(d)[r ? 2 : 3] += 1;
  }
  state.past = { ...(state.past || {}) };
  for (const [d, g] of Object.entries(gone)) state.past[d] = maxDay(state.past[d], g);
  // trainer step 28: the Lichess answers leaving the log stay in the puzzle rating's base (state.base, the rating after
  // them; t = the newest of them), because a sync works the rating out again from the log
  const leaving = (state.log || []).filter((e) => e.d < oldest && e.pr && !(state.base && e.t <= state.base.t));
  if (leaving.length) state.base = { ...ratingFromLog(leaving, state.base), t: Math.max(...leaving.map((e) => e.t)) };
  state.log = (state.log || []).filter((e) => e.d >= oldest);
  state.ao = (state.ao || []).filter(([t]) => dayOf(new Date(t)) >= oldest);
}

const isLichess = (id) => id.startsWith("lichess:");
const isForesight = (id) => id.startsWith("foresight:");
const isEndgame = (id) => id.endsWith(":endgame");
const isRep = (id) => id.startsWith("rep:");
const isQuiz = (id) => id.startsWith("quiz:");  // trainer step 13: a pop quiz answered wrong in Play
export const isThreat = (id) => id.startsWith("threat:");  // trainer step 29: "What does he want?"
const isOther = (id) => isLichess(id) || isForesight(id) || isEndgame(id) || isRep(id) || isCalcId(id) || isQuiz(id) || isThreat(id);  // not one of my own

// Trainer step 20: my keep / fix choices (repertoire.json, newer than the numbers) decide the move a repertoire card asks
// for: "fix" = the suggested move, "keep" = my own.
export function repCards(cards, choices) {
  return cards.map((p) => {
    const c = choices && choices[p.id];
    if (!c || !c.choice) return p;
    const move = c.choice === "fix" ? c.move : p.main[0];
    if (!p.legal.some(([u]) => u === move) || p.right[0] === move) return { ...p, choice: c.choice };
    return { ...p, choice: c.choice, right: [move], lines: [...p.lines].sort((a, b) => (a[0] !== move) - (b[0] !== move)),
      reply: null, reply_san: null };
  });
}

export class Trainer {
  constructor(data) {
    const puzzles = (data && data.puzzles) || {};
    this.own = puzzles.items || [];
    this.foresight = puzzles.foresight || [];  // mistakes you haven't made yet (puzzles.foresight_items)
    this.endgame = puzzles.endgame || [];  // my endgames, judged by the tablebase (endgames.page_item)
    this.rep = repCards(puzzles.repertoire || [], data && data.repertoire_choices);  // my opening repertoire (step 20)
    this.pool = puzzles.lichess || [];  // today's Lichess set (lichess.page_pool)
    this.calcPool = puzzles.calc || [];  // this week's Lichess calculation set (lichess.calc_pool, step 21)
    this.quiz = (data && data.quiz_puzzles) || [];  // the pop quiz's wrong answers (laptop: quiz_puzzles.json, step 13)
    this.threatPool = puzzles.threat || [];  // "What does he want?" in my critical positions (deep.threat_items, step 29)
    this.set = Object.assign({ new_per_day: 10, lichess_per_day: 5, lichess_window: 150, margin: 5, days: 60, blunders: 150,
      keep_days: 183, open_win_chance: [20, 80], top_motif: null, top_share: 0.5, max_moves: 3, foresight_per_day: 3,
      endgame_per_day: 2, rep_per_day: 3, calc_per_day: 3, threat_per_day: 2 },
    puzzles.settings || {});
    this.laptop = (data && data.puzzle_progress) || null;  // on the phone: the laptop's progress at its last publish
    this.state = emptyState();
    this.lichess = this.pool.slice();
    this.calc = [];  // the calculation puzzles tried (new ones: calcNew)
    this.threat = this.threatPool.slice();
    this.items = [...this.own, ...this.foresight, ...this.rep, ...this.endgame, ...this.quiz, ...this.threat, ...this.lichess];
  }

  async load() {
    try {
      const saved = await api.puzzleState();
      if (saved && saved.v === 2 && saved.p && typeof saved.p === "object") {
        this.state = Object.assign(emptyState(), saved);
      } else if (saved && saved.v === 1 && saved.p && typeof saved.p === "object") {
        this.state = convert(saved);
        this.save();  // the old progress stays as it was: puzzle_progress.v1.json, or the phone's ".v1" copy
      }
    } catch (e) { /* no progress yet */ }
    this.mergeItems();
    if (api.PHONE && this.laptop && this.laptop.v === 2) {  // what was answered on the laptop (trainer step 4)
      const got = this.merge(this.laptop);
      if (got.taken || got.added) this.save();
    }
    return this;
  }

  // Another device's progress joins this one (trainer step 4): per puzzle the newest review wins, the logs of answers
  // are joined, and the puzzle rating is recomputed from them, so both devices end the same.
  merge(remote) {
    const got = mergeProgress(this.state, remote);
    this.state = got.state;
    this.mergeItems();
    this.recount();
    return got;
  }

  // Today's counts of new puzzles, from the joined log (a puzzle started on the other device counts too).
  recount() {
    const today = day(), byId = new Map(this.items.map((p) => [p.id, p]));
    const firsts = (this.state.log || []).filter((e) => e.d === today && e.f);
    if (this.state.day !== today) Object.assign(this.state, { day: today, extra: 0 });
    this.state.fresh = firsts.filter((e) => !isOther(e.id)).length;
    this.state.freshLi = firsts.filter((e) => isLichess(e.id)).length;
    this.state.freshFs = firsts.filter((e) => isForesight(e.id)).length;
    this.state.freshEg = firsts.filter((e) => isEndgame(e.id)).length;
    this.state.freshRp = firsts.filter((e) => isRep(e.id)).length;
    this.state.freshCa = firsts.filter((e) => isCalcId(e.id)).length;
    this.state.freshTh = firsts.filter((e) => isThreat(e.id)).length;
    this.state.freshTop = this.set.top_motif ? firsts.filter((e) => (byId.get(e.id) || {}).motif === this.set.top_motif).length : 0;
  }

  // Your puzzles, then the Lichess ones: those you've tried are kept with your progress, so they can come back after
  // the day's Lichess set has changed.
  mergeItems() {
    const ids = new Set([...this.own, ...this.foresight, ...this.rep, ...this.endgame, ...this.quiz].map((p) => p.id));
    const keep = this.state.keep || {};
    this.lichess = [];
    this.threat = [];  // "What does he want?": the ones tried are kept too (the newest critical positions change)
    for (const p of [...this.threatPool, ...Object.values(keep).filter((x) => x.kind === "threat")]) {
      if (!ids.has(p.id)) { ids.add(p.id); this.threat.push(p); }
    }
    for (const p of [...Object.values(keep), ...this.pool]) {
      if (p.kind !== "calc" && p.kind !== "threat" && !ids.has(p.id)) { ids.add(p.id); this.lichess.push(p); }
    }
    // the calculation puzzles tried: a kept one (from a Lichess puzzle), else made again from my own puzzle
    const sources = new Map([...this.own, ...this.calcPool].map((p) => [p.id, p]));
    this.calc = [];
    for (const id of Object.keys(this.state.p)) {
      if (!isCalcId(id)) continue;
      const [src, depth] = calcParts(id);
      const item = keep[id] || (sources.has(src) ? calcItem(sources.get(src), depth) : null);
      if (item) this.calc.push(item);
    }
    this.items = [...this.own, ...this.foresight, ...this.rep, ...this.endgame, ...this.quiz, ...this.threat, ...this.calc, ...this.lichess];
  }

  // The puzzles that were used for calculation (by their own id): they don't come as normal new puzzles, and the
  // other way round.
  calcUsed() {
    return new Set(Object.keys(this.state.p).filter(isCalcId).map((id) => calcParts(id)[0]));
  }

  // New calculation puzzles at my level: the week's Lichess set for that level and my own puzzles I haven't tried
  // (the oldest games first: new puzzles from my games start from the newest), taking turns (who goes first changes
  // with each puzzle tried).
  calcNew(used = this.calcUsed()) {
    const { level, depth } = calcLevel(this.state.log);
    const made = (list) => list.map((src) => calcItem(src, depth)).filter(Boolean);
    const li = made(this.calcPool.filter((p) => p.level === level && !used.has(p.id)));
    const own = made(this.own.filter((p) => !this.st(p) && !used.has(p.id) && p.tree).reverse());
    const [first, second] = used.size % 2 ? [own, li] : [li, own];
    const out = [];
    for (let i = 0; i < Math.max(li.length, own.length); i++) out.push(...[first[i], second[i]].filter(Boolean));
    return out;
  }

  save() {  // one save at a time, in order: two quick answers can't arrive the wrong way round
    this.saving = (this.saving || Promise.resolve()).then(() => api.savePuzzleState(this.state)).catch(() => {});
    return this.saving;
  }

  st(p) {
    return this.state.p[p.id];
  }

  rating() {
    return this.state.rating || START_RATING;
  }

  // Today's plan: the repeats that are due (oldest first), then new puzzles from your games (newest games first) up to
  // the day's number, then mistakes you haven't made yet (the most useful first), then Lichess puzzles near your puzzle
  // rating.
  plan() {
    const today = day();
    if (this.state.day !== today) Object.assign(this.state, { day: today, fresh: 0, freshTop: 0, freshLi: 0, freshFs: 0, freshEg: 0, freshRp: 0, freshCa: 0, freshTh: 0, extra: 0 });
    // a repertoire position I left in a game after my last answer there comes back today (trainer step 20)
    const left = (p, s) => p.left_day && p.left_day > dayOf(new Date(s.c.last_review || 0));
    const due = this.items.filter((p) => { const s = this.st(p); return s && s.c && (dueDay(s) <= today || left(p, s)); })
      .sort((a, b) => new Date(this.st(a).c.due) - new Date(this.st(b).c.due));
    const used = this.calcUsed();
    const unseenOwn = this.own.filter((p) => !this.st(p) && !used.has(p.id)), unseenLi = this.lichess.filter((p) => !this.st(p));
    const unseenFs = this.foresight.filter((p) => !this.st(p) && !p.old);
    const unseenEg = this.endgame.filter((p) => !this.st(p));
    const unseenRp = this.rep.filter((p) => !this.st(p));
    const unseenCa = this.calcNew(used);
    const unseenQz = this.quiz.filter((p) => !this.st(p));  // a pop quiz missed in Play: first, with no daily limit
    const unseenTh = this.threat.filter((p) => !this.st(p));  // trainer step 29: newest critical positions first
    // phase 11: an opening I chose to learn first (Review > Openings), then the positions I just left, then the rest
    const learnRp = unseenRp.filter((p) => p.learn), leftRp = unseenRp.filter((p) => p.left && !p.learn),
      otherRp = unseenRp.filter((p) => !p.left && !p.learn);
    const extra = this.state.extra || 0, limit = this.set.new_per_day + extra;
    const liLimit = this.set.lichess_per_day + Math.round(extra / 2);
    const fsLimit = this.set.foresight_per_day + Math.round(extra / 3);
    const egLimit = this.set.endgame_per_day + Math.round(extra / 5);
    const rpLimit = this.set.rep_per_day + Math.round(extra / 3);
    const caLimit = this.set.calc_per_day + Math.round(extra / 3);
    const thLimit = this.set.threat_per_day + Math.round(extra / 5);
    const ownFresh = this.fresh(unseenOwn, limit, Math.max(0, limit - this.state.fresh), today);
    const pickedOwn = new Set(ownFresh.map((p) => p.id));  // a puzzle that is new today as itself isn't a calculation one too
    const fresh = [...unseenQz, ...ownFresh,
      ...unseenTh.slice(0, Math.max(0, thLimit - (this.state.freshTh || 0))),
      ...unseenFs.slice(0, Math.max(0, fsLimit - (this.state.freshFs || 0))),
      ...[...learnRp, ...leftRp, ...otherRp].slice(0, Math.max(0, rpLimit - (this.state.freshRp || 0))),
      ...unseenEg.slice(0, Math.max(0, egLimit - (this.state.freshEg || 0))),
      ...unseenCa.filter((p) => !pickedOwn.has(p.src)).slice(0, Math.max(0, caLimit - (this.state.freshCa || 0))),
      ...this.near(unseenLi, Math.max(0, liLimit - (this.state.freshLi || 0)))];
    return { due, unseen: [...unseenQz, ...unseenOwn, ...unseenTh, ...unseenFs, ...unseenRp, ...unseenEg, ...unseenCa.filter((p) => p.src_kind === "lichess"), ...unseenLi], fresh };
  }

  fresh(unseen, limit, left, today) {
    const top = this.set.top_motif;
    if (!top || !left) return unseen.slice(0, left);
    const tops = unseen.filter((p) => p.motif === top), others = unseen.filter((p) => p.motif !== top);
    const topLeft = Math.max(0, Math.round(limit * this.set.top_share) - (this.state.freshTop || 0));
    let pickTop = tops.slice(0, Math.min(topLeft, left));
    const pickOther = others.slice(0, left - pickTop.length);
    if (pickTop.length + pickOther.length < left) pickTop = tops.slice(0, left - pickOther.length);
    return [...pickTop, ...pickOther].sort((a, b) => hash(today + a.id) - hash(today + b.id));
  }

  // Lichess puzzles within lichess_window of your puzzle rating, in the set's order (it mixes the themes of your
  // mistakes), then the closest others.
  near(list, n) {
    if (!n) return [];
    const r = this.rating().r, w = this.set.lichess_window;
    const close = list.filter((p) => Math.abs(p.rating - r) <= w);
    const rest = list.filter((p) => Math.abs(p.rating - r) > w).sort((a, b) => Math.abs(a.rating - r) - Math.abs(b.rating - r));
    return [...close, ...rest].slice(0, n);
  }

  next() {
    const plan = this.plan();
    return plan.due[0] || plan.fresh[0] || null;
  }

  doneToday() {
    const today = day();
    return (this.state.log || []).filter((e) => e.d === today).length;
  }

  // Count an answer (right = every step right; "Show the answer" counts as wrong), let FSRS set when the puzzle comes
  // back, move the puzzle rating for a Lichess puzzle (not when it was played blind: that's a harder game), save.
  // Wrong = "again"; right = "good"; a repeat right in under FAST_SECONDS = "easy".
  answer(p, right, seconds = null, { blind = false, threat = null } = {}) {
    const before = this.st(p);
    const now = new Date();
    const R = FSRS.Rating;
    const grade = !right ? R.Again : before && seconds != null && seconds < FAST_SECONDS ? R.Easy : R.Good;
    const card = fsrs().next(before ? asCard(before.c) : FSRS.createEmptyCard(now), now, grade).card;
    const after = { c: plainCard(card), first: before ? before.first : right ? 1 : 0, tries: ((before && before.tries) || 0) + 1 };
    const lichess = p.kind === "lichess", foresight = p.kind === "foresight", endgame = p.kind === "endgame", rep = p.kind === "rep";
    const calc = p.kind === "calc", level = calc ? calcLevel(this.state.log) : null, isTh = p.kind === "threat";
    if (!before && lichess) this.state.freshLi = (this.state.freshLi || 0) + 1;
    if (!before && foresight) this.state.freshFs = (this.state.freshFs || 0) + 1;
    if (!before && endgame) this.state.freshEg = (this.state.freshEg || 0) + 1;
    if (!before && rep) this.state.freshRp = (this.state.freshRp || 0) + 1;
    if (!before && calc) this.state.freshCa = (this.state.freshCa || 0) + 1;
    if (!before && isTh) this.state.freshTh = (this.state.freshTh || 0) + 1;
    if (!before && !isOther(p.id)) {
      this.state.fresh += 1;
      if (p.motif && p.motif === this.set.top_motif) this.state.freshTop = (this.state.freshTop || 0) + 1;
    }
    this.state.p[p.id] = after;
    const entry = { t: now.getTime(), d: day(), id: p.id, r: right ? 1 : 0, f: before ? 0 : 1, g: grade };
    if (isTh && threat != null) entry.h = threat ? 1 : 0;  // trainer step 29: his threat found (the first part)
    let rating = null;
    if (lichess || (calc && p.src_kind === "lichess") || isTh) {  // kept, so it can come back after the set changed
      this.state.keep = this.state.keep || {};
      this.state.keep[p.id] = p;
    }
    if (lichess && !blind) {
      const old = this.rating();
      this.state.rating = { ...glicko(old, { r: p.rating, rd: p.rd || 80 }, right ? 1 : 0), n: (old.n || 0) + 1 };
      rating = { before: old, after: this.state.rating };
      Object.assign(entry, { pr: p.rating, prd: p.rd || 80 });
    }
    prune(this.state);
    this.state.log.push(entry);
    if (calc && !before) this.mergeItems();  // it joins the puzzles tried
    this.save();
    return { before, after: { ...after, due: dueDay(after), learned: isLearned(after), fresh: !before }, rating,
      calc: calc ? { before: level, after: calcLevel(this.state.log) } : null };
  }

  moreToday() {
    this.state.extra = (this.state.extra || 0) + this.set.new_per_day;
    this.save();
  }

  // Extras step 17: After the opening's quiz (Review) counts for the cat's XP. A position's first answer of the day
  // joins state.ao as [time, id, right]; true when it counted.
  answerOpening(id, right) {
    const today = day();
    if ((this.state.ao || []).some(([t, i]) => i === id && dayOf(new Date(t)) === today)) return false;
    prune(this.state);
    this.state.ao.push([Date.now(), id, right ? 1 : 0]);
    this.save();
    return true;
  }

  // ---------------------------------------------------------------- the puzzle sprint (extras step 24)
  sprint() {
    return this.state.sprint || { best: {}, runs: [] };
  }

  // A finished sprint joins the record: { best: a new best for its way to play?, old: the best before }.
  saveSprint(mode, solved, missed, top, secs) {
    const now = Date.now(), s = this.sprint(), old = s.best[mode] || null, run = [now, solved, missed, top];
    const best = solved > 0 && betterRun(run, old);
    this.state.sprint = mergeSprint(s, { best: best ? { [mode]: run } : {}, runs: [[now, mode, solved, missed, top, secs]] });
    this.save();
    return { best, old };
  }

  // A Lichess puzzle missed in a sprint goes on the schedule as a new card due tomorrow (no answer in the log: the
  // sprint doesn't count, so the puzzle rating and today's numbers stay as they were).
  addLater(p) {
    if (this.st(p)) return false;
    const due = new Date(day(1) + "T00:00:00");
    this.state.p[p.id] = { c: plainCard({ ...FSRS.createEmptyCard(due), due }), first: 0, tries: 0 };
    this.state.keep = this.state.keep || {};
    this.state.keep[p.id] = p;
    this.mergeItems();
    this.save();
    return true;
  }

  waiting() {
    const today = day();
    return this.items.map((p) => this.st(p)).filter((s) => s && s.c).map(dueDay).filter((d) => d > today).sort();
  }
}

// ---------------------------------------------------------------- sync between the laptop and the phone (step 4)
const reviewed = (entry) => new Date((entry && entry.c && entry.c.last_review) || 0).getTime();
const answerKey = (e) => `${e.id}|${e.t}`;

// The puzzle rating from the log: every Lichess puzzle in the order it was answered, after `base` (the rating of the
// answers that already left the log: prune) when there is one.
export function ratingFromLog(log, base = null) {
  let rating = base ? { r: base.r, rd: base.rd, vol: base.vol, n: base.n || 0 } : null;
  for (const e of [...(log || [])].sort((a, b) => a.t - b.t)) {
    if (!e.pr || (base && e.t <= base.t)) continue;
    const old = rating || START_RATING;
    rating = { ...glicko(old, { r: e.pr, rd: e.prd || 80 }, e.r ? 1 : 0), n: (old.n || 0) + 1 };
  }
  return rating;
}

// Of two devices' bases, the one that has seen more answers (the newer, then the longer).
const laterBase = (a, b) => (!a ? b || null : !b ? a : b.t > a.t || (b.t === a.t && (b.n || 0) > (a.n || 0)) ? b : a);

// `remote` joins `local`: per puzzle the card with the newest review wins, the answers of both logs are kept once, the
// Lichess puzzles tried on either side are kept, and the rating is recomputed from the joined log.
export function mergeProgress(local, remote) {
  const state = Object.assign(emptyState(), local, { p: { ...local.p } });
  let taken = 0;
  for (const [id, theirs] of Object.entries((remote && remote.p) || {})) {
    if (!theirs || !theirs.c) continue;
    const mine = state.p[id];
    if (!mine || !mine.c || reviewed(theirs) > reviewed(mine)) { state.p[id] = theirs; taken += 1; }
  }
  const known = new Set((local.log || []).map(answerKey));
  const added = ((remote && remote.log) || []).filter((e) => !known.has(answerKey(e)));
  state.log = [...(local.log || []), ...added].sort((a, b) => a.t - b.t);
  state.keep = { ...((remote && remote.keep) || {}), ...(local.keep || {}) };
  const base = laterBase(local.base, remote && remote.base);  // trainer step 28
  if (base) state.base = base;
  if (added.some((e) => e.pr) || (base && base !== local.base)) state.rating = ratingFromLog(state.log, base);
  const runs = ((local.sprint && local.sprint.runs) || []).length;
  state.sprint = mergeSprint(local.sprint, remote && remote.sprint);  // extras step 24: the sprint's bests and runs
  const aoKey = (a) => a[0] + "|" + a[1], haveAo = new Set((local.ao || []).map(aoKey));  // extras step 17
  const newAo = ((remote && remote.ao) || []).filter((a) => !haveAo.has(aoKey(a)));
  state.ao = [...(local.ao || []), ...newAo].sort((a, b) => a[0] - b[0]);
  state.past = { ...(local.past || {}) };
  for (const [d, g] of Object.entries((remote && remote.past) || {})) state.past[d] = maxDay(state.past[d], g);
  return { state, taken, added: added.length, ao: newAo.length, runs: ((state.sprint && state.sprint.runs) || []).length - runs };
}

// What the phone sends to the laptop: the puzzles it reviewed after the laptop's copy (the published progress), as
// short arrays, and the answers in its log the laptop doesn't have. Lichess puzzles go as ids: the laptop has them all.
const minutes = (d) => (d ? Math.round(new Date(d).getTime() / 60000) : 0);
const four = (x) => Math.round((x || 0) * 10000) / 10000;
const reviewedAt = (entry) => (entry && entry.c && entry.c.last_review) || 0;

export function syncPayload(state, laptop) {
  const theirs = (laptop && laptop.p) || {};
  const known = new Set(((laptop && laptop.log) || []).map(answerKey));
  const p = [];
  for (const [id, e] of Object.entries(state.p || {})) {
    // to the minute, as the message carries the times: the laptop's copy of a card the phone sent says 19:30:00 for
    // the phone's 19:30:20, and must not make the phone send it again every time (trainer step 28's tests)
    if (!e.c || (theirs[id] && minutes(reviewedAt(theirs[id])) >= minutes(reviewedAt(e)))) continue;
    const c = e.c;
    p.push([id, minutes(c.due), four(c.stability), four(c.difficulty), c.elapsed_days || 0, c.scheduled_days || 0,
      c.learning_steps || 0, c.reps || 0, c.lapses || 0, c.state || 0, minutes(c.last_review), e.first || 0, e.tries || 1]);
  }
  const l = (state.log || []).filter((e) => !known.has(answerKey(e)))
    .map((e) => [e.id, e.t, e.r, e.f, e.g || 0, e.pr || 0, e.prd || 0, ...(e.h != null ? [e.h] : [])]);  // h: step 29
  const out = { v: 1, p, l };
  const sent = new Set((((laptop && laptop.sprint) || {}).runs || []).map((r) => r[0]));  // extras step 24
  const runs = ((state.sprint && state.sprint.runs) || []).filter((r) => !sent.has(r[0]));
  if (runs.length) out.s = { b: state.sprint.best || {}, r: runs };
  const sentAo = new Set(((laptop && laptop.ao) || []).map((a) => a[0] + "|" + a[1]));  // extras step 17
  const ao = (state.ao || []).filter((a) => !sentAo.has(a[0] + "|" + a[1]));
  if (ao.length) out.a = ao;
  // trainer step 28: the days older than the log where the phone counted more than the laptop has (answers the phone
  // kept past 182 days without sending them), so both devices count the same XP
  const theirPast = (laptop && laptop.past) || {};
  const past = Object.entries(state.past || {}).filter(([d, g]) => (g || []).some((x, i) => (x || 0) > ((theirPast[d] || [])[i] || 0)));
  if (past.length) out.d = Object.fromEntries(past);
  return out;
}

export function payloadState(payload) {  // the phone's message back in the shape of a progress, for mergeProgress
  const p = {};
  for (const [id, due, stability, difficulty, elapsed, scheduled, steps, reps, lapses, st, last, first, tries] of payload.p || []) {
    p[id] = { c: { due: new Date(due * 60000).toISOString(), stability, difficulty, elapsed_days: elapsed, scheduled_days: scheduled,
      learning_steps: steps, reps, lapses, state: st, last_review: last ? new Date(last * 60000).toISOString() : undefined }, first, tries };
  }
  const log = (payload.l || []).map(([id, t, r, f, g, pr, prd, h]) => ({ id, t, d: dayOf(new Date(t)), r, f, g, ...(pr ? { pr, prd } : {}),
    ...(h != null ? { h } : {}) }));
  const sprint = payload.s ? { best: payload.s.b || {}, runs: payload.s.r || [] } : null;  // extras step 24
  return { p, log, sprint, ao: payload.a || [], past: payload.d || {} };  // ao: After the opening's answers (17), past (28)
}

// The old progress (version 1: repeats after 1, 3 and 7 days) as FSRS cards. Each puzzle's answers in the log are
// replayed (a first-try success counts as easy: the old schedule never showed it again); a puzzle whose answers are
// older than the log starts from its box. A converted puzzle that is already due comes back within the next week,
// spread out, instead of all at once.
export function convert(old) {
  const R = FSRS.Rating;
  const state = Object.assign(emptyState(), { day: old.day || "", fresh: old.fresh || 0, freshTop: old.freshTop || 0,
    extra: old.extra || 0, migrated: { from: 1, on: day() } });
  state.log = (old.log || []).map((e) => ({ ...e, t: new Date(e.d + "T12:00:00").getTime(), g: e.r ? (e.f ? R.Easy : R.Good) : R.Again }));
  const history = {};
  for (const e of state.log) (history[e.id] = history[e.id] || []).push(e);
  const today = day();
  for (const [id, s] of Object.entries(old.p)) {
    const answers = (history[id] || []).sort((a, b) => a.t - b.t);
    let card = null;
    for (const e of answers) card = fsrs().next(card || FSRS.createEmptyCard(new Date(e.t)), new Date(e.t), e.g).card;
    if (!card) card = boxCard(id, s);
    if (dayOf(card.due) <= today) card.due = new Date(day(1 + (hash(id) % 7)) + "T08:00:00");
    const first = s.s === "done" || (answers.length && answers[0].f && answers[0].r) ? 1 : 0;
    state.p[id] = { c: plainCard(card), first, tries: s.tries || answers.length || 1 };
  }
  return state;
}

function boxCard(id, s) {  // a puzzle with no answer left in the log: a card with the memory its box stood for
  const box = typeof s.s === "number";
  const days = box ? WAIT[Math.min(Math.max(s.s, 1), WAIT.length) - 1] : s.s === "learned" ? 30 : 8;
  const due = box && s.due ? new Date(s.due + "T08:00:00") : new Date(day(1 + (hash(id) % (days > 8 ? 30 : 14))) + "T08:00:00");
  const last = new Date(due.getTime() - days * 86400000);
  return { ...FSRS.createEmptyCard(last), due, stability: days, difficulty: 5, reps: box ? s.s : 2,
    lapses: box || s.s === "learned" ? 1 : 0, state: FSRS.State.Review, last_review: last, scheduled_days: days };
}

// ---------------------------------------------------------------- one puzzle on the board
// node: the step being solved (the first position, or a later step of the solution tree); moves: what was played so
// far. After the end, line + positions + at drive the back and next buttons. A calculation puzzle starts with its
// written half-moves already played (pos), while the board still shows `start`.
export function startPuzzle(p) {
  const start = position(p.board);
  let pos = start;
  const moves = (p.shown || []).map(([uci, san]) => { pos = apply(pos, uci); return { uci, san, who: "shown" }; });
  return { p, node: { right: p.right, legal: p.legal, lines: p.lines, branches: p.tree ? p.tree.branches : null,
    best: p.tree ? p.tree.best : null },
    step: 1, moves, start, pos, last: p.last, busy: false, answer: null, line: null, positions: null, at: 0,
    wrong: null, t0: Date.now() };
}

// The answer's whole line from a step: the best answer and its reply at every step of the tree, then the rest.
export function bestLine(c, node) {
  const move = node.best || (node.lines || []).map(([u]) => u).find((u) => node.right.includes(u)) || node.right[0];
  const branch = node.branches && node.branches[move];
  if (branch) return branch.next && branch.line.length > 1 ? [...branch.line.slice(0, 2), ...bestLine(c, branch.next)] : branch.line;
  const p = c.p, san = (node.legal.find(([u]) => u === move) || [move, move])[1];
  return move === p.lines[0][0] && p.reply ? [[move, san], [p.reply, p.reply_san]] : [[move, san]];
}

// The puzzle is over: set up the line for the stepper. Solved: your moves and the replies, then the rest of the line.
// Missed: up to the step you missed, then the right answer and its line from there.
export function finishLine(c, right, uci, branch) {
  const tagged = (pairs, first) => pairs.map(([u, s], i) => ({ uci: u, san: s, who: i === 0 ? first : "rest" }));
  if (right) {
    const tail = branch ? tagged(branch.line.slice(1), "rest")
      : uci === c.p.lines[0][0] && c.p.reply ? [{ uci: c.p.reply, san: c.p.reply_san, who: "rest" }] : [];
    c.line = [...c.moves, ...tail];
    c.at = c.moves.length;
  } else {
    const before = uci ? c.moves.slice(0, -1) : c.moves.slice();
    c.wrong = uci ? { uci, san: c.moves[c.moves.length - 1].san, at: before.length } : null;
    c.line = [...before, ...tagged(bestLine(c, c.node), "answer")];
    c.at = before.length;
  }
  c.positions = [c.start];
  for (const m of c.line) c.positions.push(apply(c.positions[c.positions.length - 1], m.uci));
}

// "14. Nb5", "14... Nxa2": the line's moves numbered from the puzzle's first move.
export function numbered(c, i) {
  const m = c.line[i], white = c.p.color === "white", n0 = c.p.move_number;
  if (white) return i % 2 === 0 ? `${n0 + i / 2}. ${m.san}` : m.san;
  if (i === 0) return `${n0}... ${m.san}`;
  return i % 2 === 1 ? `${n0 + (i + 1) / 2}. ${m.san}` : m.san;
}
