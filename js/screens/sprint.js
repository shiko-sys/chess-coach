// Puzzle sprint (extras step 24): Lichess puzzles in a race, our own name and look. Three ways to play: 3 minutes,
// 5 minutes, or 3 mistakes and out (no clock). The first puzzle is 600 under my puzzle rating and every solve makes the
// next one 40 harder; a miss keeps it as hard and costs 10 seconds (or one of the 3 lives). It never moves my puzzle
// rating or my repeats: after the run, "Add to my puzzles" puts a missed one on the schedule (from tomorrow). The laptop
// asks the app for a new set every time (POST /api/sprint); the phone plays the fixed set in its data.json (site.py).
// The best per way to play and every run are kept with the puzzle progress (puzzles.js, state.sprint), so they sync.
// Today opens it (#today/sprint) and hands over its trainer.

import { celebrate } from "../celebrate.js";
import * as api from "../api.js";
import { el, fixed, helpButton, n, toast } from "../dom.js";
import { t } from "../i18n.js";
import { swapText } from "../motion.js";
import { Board, START_FEN } from "../board.js";
import { apply, bestLine, finishLine, numbered, placement, SPRINT, sprintPick, sprintStart, startPuzzle } from "../puzzles.js";
import { look, SPEEDS } from "../look.js";
import { beatDrop, HARD_PUZZLE, play as playSound } from "../sound.js";
import { face, grew, laptopXp, reactRow, XP, xpInfo } from "../cat.js";

const MODE_KEY = "chess-coach-sprint-mode";  // the way to play picked last, in this browser
const MISS_MS = 1300;                        // a miss shows the right move this long (the clock waits)

let ctx = null, trainer = null, board = null, panel = null, boardBox = null;
let S = null;          // the run: { mode, secs, items, used, start, solved, missed, top, results, ... }
let tick = 0, wait = 0, keyHandler = null;
let mode = "3";
let cat = null, laptop = null;  // extras step 17: the cat next to the race (cat.js), and the laptop's part of its XP

// The sprint needs Lichess puzzles: the laptop's download (this week's set shows it's there), the phone's set.
export function available(context) {
  const d = context.data || {};
  return api.PHONE ? Boolean(d.sprint && (d.sprint.items || []).length) : Boolean(((d.puzzles || {}).lichess || []).length);
}

export function helpVars(tr) {
  const r = tr.rating().r;
  return { below: SPRINT.below, rating: n(Math.round(r)), start: n(sprintStart(r)), step: SPRINT.step, penalty: SPRINT.penalty,
    floor: n(SPRINT.floor) };
}

export const bestOf = (tr) => Math.max(0, ...Object.values(tr.sprint().best || {}).map((b) => b[1]));

export function leave() {
  clearInterval(tick);
  clearTimeout(wait);
  if (board) board.destroy();
  board = null;
  if (keyHandler) document.removeEventListener("keydown", keyHandler);
  keyHandler = null;
  if (S && S.running) S = null;  // a run left in the middle isn't kept
}

export function render(main, context, tr) {
  ctx = context;
  trainer = tr;
  try { mode = localStorage.getItem(MODE_KEY) || mode; } catch (e) { /* the first way to play */ }
  if (!SPRINT.modes.some(([m]) => m === mode)) mode = "3";
  main.append(el("header", "top",
    el("div", null, el("p", "kicker", t("sprint.kicker")), el("h1", null, t("sprint.title"))),
    el("div", "top-right", el("button", { class: "btn small ghost", type: "button", onclick: () => ctx.go("today") }, t("puzzles.back")))));
  boardBox = el("div", "pz-board sp-board");
  panel = el("div", "card pz-panel sp-panel");
  main.append(el("div", "pz-layout", boardBox, panel));
  board = new Board(boardBox);
  cat = null;
  laptopXp(ctx).then((x) => { laptop = x; if (cat) cat.stage(xpInfo(trainer.state, laptop).stage); }).catch(() => {});
  keyHandler = (event) => {
    if (!S || !S.view || (event.target.closest && event.target.closest("input, select, textarea"))) return;
    if (event.key === "ArrowLeft") { showAt(S.view, S.view.at - 1); event.preventDefault(); }
    if (event.key === "ArrowRight") { showAt(S.view, S.view.at + 1); event.preventDefault(); }
  };
  document.addEventListener("keydown", keyHandler);
  if (S && S.done) {
    drawDone();
    if (S.view) showAt(S.view, S.view.at);
  } else drawPick();
}

const landMs = () => Math.max(160, (SPEEDS[look().speed] || 0) + 110);  // a move has landed (Settings > Look's speed)
const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const arrow = (uci, kind = "", dashed = false) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), kind, dashed });

// ---------------------------------------------------------------- the start: pick a way to play
function drawPick() {
  S = null;
  ctx.busyScreen = false;
  board.disable();
  board.setFlip(false);
  board.set({ fen: START_FEN });
  const best = trainer.sprint().best || {};
  const vars = helpVars(trainer);
  const rules = el("p", "pz-note");
  const setRules = () => rules.replaceChildren(t(mode === "lives" ? "sprint.rules_lives" : "sprint.rules_time", vars), " ",
    helpButton("sprint", vars));
  const tiles = el("div", "sp-modes", ...SPRINT.modes.map(([m]) => {
    const b = best[m];
    const tile = el("button", { type: "button", class: "sp-mode", "aria-pressed": String(m === mode) },
      el("b", null, t("sprint.modes." + m)), el("span", null, b ? t("sprint.best", { n: n(b[1]) }) : t("sprint.no_best")));
    tile.addEventListener("click", () => {
      mode = m;
      try { localStorage.setItem(MODE_KEY, m); } catch (e) { /* fine */ }
      tiles.querySelectorAll(".sp-mode").forEach((x) => x.setAttribute("aria-pressed", String(x === tile)));
      setRules();
    });
    return tile;
  }));
  setRules();
  const go = el("button", { class: "btn primary big", type: "button" }, t("sprint.start"));
  go.addEventListener("click", () => start(go));
  panel.replaceChildren(
    el("div", "sp-hero", el("span", "sp-bolt", "⚡"),
      el("div", null, el("h2", null, t("sprint.pick_title")), el("p", "sub", t("sprint.pick_sub", vars)))),
    tiles, go, rules);
}

// ---------------------------------------------------------------- the run
async function start(button) {
  const rating = trainer.rating().r;
  let set = null;
  button.disabled = true;
  swapText(button, t("sprint.loading"));
  if (api.PHONE) set = ctx.data.sprint;
  else {
    const puzzles = ctx.data.puzzles || {};  // this week's sets stay for Today
    const exclude = [...(puzzles.lichess || []), ...(puzzles.calc || [])].map((p) => p.id.replace(/^lichess:/, ""));
    try { set = await api.post("/api/sprint", { rating, exclude }); } catch (error) { set = { error: error.message }; }
  }
  if (!board) return;  // left meanwhile
  const tried = new Set(Object.keys(trainer.state.p));
  const items = ((set && set.items) || []).filter((p) => !tried.has(p.id));
  if (!items.length) {
    button.disabled = false;
    button.textContent = t("sprint.start");
    toast((set && set.error) || t("sprint.none"), true);
    return;
  }
  const secs = SPRINT.modes.find(([m]) => m === mode)[1];
  const now = Date.now();
  S = { mode, secs, items, used: new Set(), start: sprintStart(rating), solved: 0, missed: 0, top: 0, results: [], running: true,
    t0: now, endAt: secs ? now + secs * 1000 : 0, pausedAt: 0, cur: null };
  ctx.busyScreen = true;
  drawRun();
  nextPuzzle();
  clearInterval(tick);
  tick = setInterval(drawClock, 200);
}

function nextPuzzle() {
  if (!S || !S.running) return;
  const p = sprintPick(S.items, S.used, S.start + S.solved * SPRINT.step);
  if (!p) { endRun("empty"); return; }
  S.used.add(p.id);
  const c = startPuzzle(p);
  S.cur = c;
  board.setFlip(p.color === "black");
  board.disable();
  // the opponent's move first (the position before it comes with the sprint's puzzles), then mine to find
  board.set({ fen: p.before || p.board, last: null });
  drawStatus();
  clearTimeout(wait);
  wait = setTimeout(() => {
    if (!S || S.cur !== c || !board) return;
    board.set({ fen: p.board, last: p.last }, { animate: Boolean(p.before), sound: true });
    board.enable(c.node.legal.map(([u]) => u), onMove);
    c.t0 = Date.now();
  }, p.before ? 220 : 0);
}

function onMove(uci, { dropped } = {}) {
  if (!S || !S.running || !S.cur) return;
  const c = S.cur, node = c.node, was = c.pos;
  const legal = node.legal.find(([u]) => u === uci);
  c.pos = apply(c.pos, uci);
  c.moves.push({ uci, san: legal ? legal[1] : uci, who: "you" });
  const right = node.right.includes(uci);
  const branch = right && node.branches ? node.branches[uci] : null;
  board.disable();
  if (!right) { miss(c, was, uci); return; }
  const more = Boolean(branch && branch.next && branch.line.length > 1);
  board.set({ fen: placement(c.pos), last: uci }, { animate: !dropped, sound: more });
  if (more) {  // his reply, then my next move
    clearTimeout(wait);
    wait = setTimeout(() => {
      if (!S || S.cur !== c || !board) return;
      const [reply, replySan] = branch.line[1];
      c.pos = apply(c.pos, reply);
      c.moves.push({ uci: reply, san: replySan, who: "reply" });
      c.node = branch.next;
      c.step += 1;
      board.set({ fen: placement(c.pos), last: reply }, { animate: true, sound: true });
      board.enable(c.node.legal.map(([u]) => u), onMove);
    }, landMs());
    return;
  }
  S.results.push({ p: c.p, right: true, secs: (Date.now() - c.t0) / 1000 });
  S.solved += 1;
  S.top = Math.max(S.top, c.p.rating);
  const hard = c.p.rating >= trainer.rating().r + HARD_PUZZLE;  // extras step 18: 200+ above my puzzle rating
  if (hard) { beatDrop(); celebrate(); }
  else playSound("end");
  flash("good");
  if (cat) cat.mood(hard ? "party" : "happy", hard ? 1500 : 900);
  drawStatus();
  clearTimeout(wait);
  wait = setTimeout(nextPuzzle, landMs());
}

// A miss: my move in red, the right one in green for a moment while the clock waits; 10 seconds off the clock, or a life.
function miss(c, was, uci) {
  const best = bestLine(c, c.node)[0];
  S.results.push({ p: c.p, right: false, uci, san: c.moves[c.moves.length - 1].san, best: best[1], step: c.step,
    secs: (Date.now() - c.t0) / 1000 });
  S.missed += 1;
  S.pausedAt = Date.now();
  if (S.secs) S.endAt -= SPRINT.penalty * 1000;
  board.set({ fen: placement(was), last: null, arrows: [arrow(uci, "bad", true), arrow(best[0])] });
  playSound("move");
  flash("bad");
  if (cat) cat.mood("shocked", 1200);
  drawStatus();
  const out = S.secs ? S.endAt - S.pausedAt <= 0 : S.missed >= SPRINT.lives;
  clearTimeout(wait);
  wait = setTimeout(() => {
    if (!S || !S.running) return;
    if (S.pausedAt) { S.endAt += Date.now() - S.pausedAt; S.pausedAt = 0; }
    if (out) endRun(S.secs ? "time" : "lives");
    else nextPuzzle();
  }, MISS_MS);
}

function flash(kind) {
  if (!boardBox) return;
  boardBox.classList.remove("sp-good", "sp-bad");
  void boardBox.offsetWidth;
  boardBox.classList.add(kind === "good" ? "sp-good" : "sp-bad");
}

function drawRun() {
  const stop = el("button", { class: "btn ghost small", type: "button", onclick: () => endRun("stop") }, t("sprint.stop"));
  cat = look().cat ? face(xpInfo(trainer.state, laptop).stage) : null;  // it cheers each solve, gasps at each miss
  panel.replaceChildren(
    el("div", "sp-top", el("span", "chip accent", "⚡ " + t("sprint.modes." + S.mode)), cat ? cat.el : null, helpButton("sprint", helpVars(trainer))),
    el("div", "sp-race",
      el("div", "sp-gauge", el("span", "lbl", t(S.secs ? "sprint.time_left" : "sprint.lives_left")), el("div", "sp-clock")),
      el("div", "sp-gauge", el("span", "lbl", t("sprint.solved")), el("div", "sp-score big-num"))),
    el("p", "pz-turn sp-turn"), el("div", "sp-track"), el("div", "pz-actions", stop));
  drawStatus();
}

function drawClock() {
  if (!S || !S.running || !panel) return;
  const box = panel.querySelector(".sp-clock");
  if (!box) return;
  if (!S.secs) {
    box.replaceChildren(...Array.from({ length: SPRINT.lives }, (_, i) => el("i", "sp-life" + (i < S.missed ? " lost" : ""))));
    return;
  }
  const left = S.endAt - (S.pausedAt || Date.now());
  box.textContent = clock(left);
  box.classList.toggle("low", left <= 10000);
  if (left <= 0 && !S.pausedAt) endRun("time");
}

function drawStatus() {
  if (!S || !panel) return;
  drawClock();
  const score = panel.querySelector(".sp-score"), turn = panel.querySelector(".sp-turn"), track = panel.querySelector(".sp-track");
  if (score) score.textContent = n(S.solved);
  if (turn && S.cur) {
    turn.textContent = t("sprint.to_move", { color: t("puzzles." + S.cur.p.color), rating: n(S.cur.p.rating) });
  }
  if (track) {
    track.replaceChildren(...S.results.slice(-24).map((r) => el("i", { class: r.right ? "good" : "bad", title: n(r.p.rating) })));
  }
}

function endRun(why) {
  if (!S || !S.running) return;
  clearInterval(tick);
  clearTimeout(wait);
  if (board) board.disable();
  S.running = false;
  S.done = true;
  S.why = why;
  S.cur = null;
  S.secsUsed = Math.round((Date.now() - S.t0) / 1000);
  S.saved = trainer.saveSprint(S.mode, S.solved, S.missed, S.top, S.secsUsed);
  ctx.busyScreen = false;
  if (board) drawDone();
}

// ---------------------------------------------------------------- after the run
function drawDone() {
  const missed = S.results.filter((r) => !r.right && !trainer.st(r.p));
  const best = S.saved.best;
  const old = S.saved.old, mine = (trainer.sprint().best || {})[S.mode];
  const answered = S.results.length;
  const out = [
    el("div", "sp-top", el("span", "chip accent", "⚡ " + t("sprint.modes." + S.mode)), helpButton("sprint", helpVars(trainer))),
    el("p", "pz-verdict " + (best ? "good" : ""), t("sprint.end." + S.why)),
    ...catDone(best),
    el("div", "big-num", n(S.solved), el("small", null, t("sprint.solved_n"))),
    best ? el("p", "sp-best", "★ " + t("sprint.new_best") + (old ? " · " + t("sprint.old_best", { n: n(old[1]) }) : ""))
      : el("p", "pz-note", mine ? t("sprint.your_best", { n: n(mine[1]) }) : ""),
    el("div", "split",
      el("div", null, el("span", "lbl", t("sprint.top")), el("b", null, S.top ? n(S.top) : "–")),
      el("div", null, el("span", "lbl", t("sprint.misses")), el("b", null, n(S.missed))),
      el("div", null, el("span", "lbl", t("sprint.pace")), el("b", null, answered ? fixed(S.results.reduce((a, r) => a + r.secs, 0) / answered, 1) : "–"))),
  ];
  if (S.results.length) {
    out.push(el("p", "pz-note", t("sprint.list")),
      el("div", "sp-list", ...S.results.map((r, i) => el("button", { type: "button", class: "chip sp-chip " + (r.right ? "good" : "bad") + (S.view && S.view.i === i ? " on" : ""),
        onclick: () => view(i) }, (r.right ? "✓ " : "✗ ") + n(r.p.rating)))));
  }
  if (S.view) out.push(...viewPanel());
  const actions = el("div", "pz-actions");
  if (missed.length) {
    actions.append(el("button", { class: "btn", type: "button", onclick: () => addAll(missed) }, t("sprint.add_all", { n: missed.length })));
  }
  actions.append(el("button", { class: "btn primary", type: "button", onclick: again }, t("sprint.again")),
    el("button", { class: "btn ghost", type: "button", onclick: () => { S = null; drawPick(); } }, t("sprint.other")));
  out.push(actions);
  panel.replaceChildren(...out);
  if (!S.view) {
    board.setFlip(false);
    board.set({ fen: START_FEN });
  }
}

// Extras step 17: the cat after the run, with the XP the solved puzzles brought (once: drawDone runs again on a click).
function catDone(best) {
  if (!look().cat || !S.solved) return [];
  if (!S.cat) {
    const info = xpInfo(trainer.state, laptop);
    S.cat = { stage: info.stage, grewTo: grew(info) ? info.stage : null };
  }
  return [reactRow(S.cat.stage, best ? "party" : "happy", S.solved * XP.sprint_solved, S.cat.grewTo)];
}

function again() {  // the same way to play, at once
  S = null;
  drawPick();
  const go = panel.querySelector(".btn.primary.big");
  if (go) start(go);
}

// One puzzle of the run on the board: its whole solution from the start (◀ ▶ or the arrow keys).
function view(i) {
  const r = S.results[i];
  const c = startPuzzle(r.p);
  finishLine(c, false, null, null);
  c.i = i;
  c.r = r;
  S.view = c;
  board.setFlip(r.p.color === "black");
  drawDone();
  showAt(c, 0);
}

function viewPanel() {
  const c = S.view, r = c.r, out = [];
  const label = (san) => `${c.p.move_number + (r.step || 1) - 1}${c.p.color === "white" ? "." : "..."} ${san}`;
  out.push(el("p", null, r.right ? t("sprint.solved_it", { s: fixed(r.secs, 1) })
    : t("sprint.you_played", { move: label(r.san), right: label(r.best) })));
  const nav = el("div", "pz-nav");
  for (const [text, name, at] of [["⏮", "start", () => 0], ["◀", "back_step", () => c.at - 1], ["▶", "next_step", () => c.at + 1],
    ["⏭", "end", () => c.line.length]]) {
    nav.append(el("button", { class: "btn small", type: "button", "aria-label": t("puzzles." + name), onclick: () => showAt(c, at()) }, text));
  }
  const list = el("div", "pz-moves");
  c.line.forEach((m, k) => list.append(el("button", { type: "button", class: "pz-move" + (k === c.at - 1 ? " on" : ""),
    onclick: () => showAt(c, k + 1) }, numbered(c, k))));
  out.push(el("div", "pz-stepper", nav, list));
  const row = el("div", "pz-actions");
  if (!r.right) {
    const added = Boolean(trainer.st(r.p));
    row.append(el("button", { class: "btn", type: "button", disabled: added || null, onclick: () => {
      if (trainer.addLater(r.p)) toast(t("sprint.added"));
      drawDone();
    } }, added ? t("sprint.added_already") : t("sprint.add")));
  }
  if (r.p.link) row.append(el("button", { class: "link", type: "button", style: { marginTop: 0 }, onclick: () => api.openOutside(r.p.link) }, t("puzzles.lichess_link")));
  out.push(row);
  return out;
}

function showAt(c, at) {
  if (!board || S.view !== c) return;
  c.at = Math.max(0, Math.min(c.line.length, at));
  const prev = c.line[c.at - 1], next = c.line[c.at];
  const state = { fen: placement(c.positions[c.at]), last: prev ? prev.uci : c.p.last, arrows: [] };
  if (next) state.arrows.push(arrow(next.uci, c.at % 2 === 0 ? "" : "mine", c.at % 2 === 1));
  board.set(state, { animate: true, sound: false });
  panel.querySelectorAll(".pz-move").forEach((b, k) => b.classList.toggle("on", k === c.at - 1));
}

function addAll(missed) {
  let added = 0;
  for (const r of missed) if (trainer.addLater(r.p)) added += 1;
  toast(t("sprint.added_n", { n: added }));
  drawDone();
}
