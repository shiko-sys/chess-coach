// Trainer step 29: Think deep (Today's steps, #today/deep, laptop only), the long calculation. A critical position of my
// games (one move holds, and Stockfish's best line is long and forcing: chess_coach/deep.py) on a board that stays put:
// I play the whole line I see, my moves and his answers, as far as I can, by squares (board.blind; app/deep.py gives the
// legal moves of the position in my head). Then Stockfish judges every half-move (sound = it costs its side less than
// 10 points of winning chances) and the depth is the sound half-moves in a row. Solved = at least the forcing part of
// Stockfish's line; the others come back on the FSRS schedule (deep.js). My depth by month is in My skills.

import * as api from "../api.js";
import { el, fmtDate, helpButton, n, toast } from "../dom.js";
import { t } from "../i18n.js";
import { Board } from "../board.js";
import { addDays, apply, day, numbered, placement, position } from "../puzzles.js";
import { play as playSound } from "../sound.js";
import * as DP from "../deep.js";
import * as AN from "./analysis.js";
import { lessonBox, moveText, rulePart, steps as lessonSteps } from "../lesson.js";

export const AIM = [16, 20];  // the aim: 8-10 moves again (the user's words), in half-moves

let ctx = null, board = null, panel = null, state = null, S = null, keyHandler = null;

// The laptop has it once an update has looked for the positions (the phone has no Stockfish to judge).
export const available = (context) => !api.PHONE && Boolean((context.data || {}).deep);

export function leave() {
  if (board) board.destroy();
  board = null;
  if (keyHandler) document.removeEventListener("keydown", keyHandler);
  keyHandler = null;
}

export async function render(main, context) {
  ctx = context;
  main.append(el("header", "top",
    el("div", null, el("p", "kicker", t("deep.kicker")), el("h1", null, t("deep.title"))),
    el("div", "top-right", el("button", { class: "btn small ghost", type: "button", onclick: () => ctx.go("today") }, t("puzzles.back")))));
  const boardBox = el("div", "pz-board");
  panel = el("div", "card pz-panel");
  main.append(el("div", "pz-layout", boardBox, panel));
  board = new Board(boardBox);
  state = await DP.loadState();
  if (!S || S.verdict || !ctx.data.deep) next();
  keyHandler = (event) => {
    if (!S || !S.verdict || (event.target.closest && event.target.closest("input, select, textarea"))) return;
    if (event.key === "ArrowLeft") { stepTo(S.at - 1); event.preventDefault(); }
    if (event.key === "ArrowRight") { stepTo(S.at + 1); event.preventDefault(); }
  };
  document.addEventListener("keydown", keyHandler);
  draw();
}

function next() {
  const q = DP.queue(ctx.data, state);
  const pos = q.due[0] || q.fresh[0] || null;
  S = pos ? { pos, moves: [], sans: [], legal: null, end: null, full: false, busy: false, verdict: null, at: 0,
    review: Boolean(state.p[pos.id]), t0: Date.now() } : null;
  if (S) loadLegal();
}

// The line so far, checked by the app: each move's SAN and the legal moves of the position it leads to.
async function loadLegal() {
  const s = S;
  s.busy = true;
  try {
    const got = await api.post("/api/deep/legal", { fen: s.pos.fen, moves: s.moves });
    if (S !== s) return;
    Object.assign(s, { sans: got.san, legal: got.legal, end: got.end, full: got.full });
  } catch (error) {
    toast(error.message, true);
    if (S === s && s.moves.length) s.moves.pop();
  }
  s.busy = false;
  if (S === s && board) draw();
}

function onMove(uci) {
  if (!S || S.busy || S.verdict) return;
  S.moves.push(uci);
  playSound("move");
  loadLegal();
  draw();
}

function takeBack() {
  if (!S || S.busy || !S.moves.length) return;
  S.moves.pop();
  loadLegal();
  draw();
}

// Stockfish on the whole line; "I don't see it" = nothing played (depth 0, Stockfish's line shown).
async function check(nothing = false) {
  const s = S;
  if (!s || s.busy) return;
  if (nothing) s.moves = [];
  s.busy = true;
  s.judging = true;
  draw();
  try {
    const verdict = nothing ? { steps: [], depth: 0, line: s.pos.line, end: null }
      : await api.post("/api/deep/judge", { fen: s.pos.fen, moves: s.moves });
    if (S !== s) return;
    s.verdict = verdict;
    s.result = DP.record(state, s.pos, verdict.depth, s.moves.length);
    DP.saveState(state);
    s.positions = [position(s.pos.board)];
    for (const step of verdict.steps) s.positions.push(apply(s.positions[s.positions.length - 1], step.uci));
    s.at = Math.min(verdict.depth, verdict.steps.length);  // the position where it slipped (or the end)
    playSound(s.result.ok ? "end" : "move");
  } catch (error) {
    toast(error.message, true);
  }
  s.busy = false;
  s.judging = false;
  if (S === s && board) draw();
}

// ---------------------------------------------------------------- drawing
function draw() {
  ctx.busyScreen = Boolean(S && !S.verdict && S.moves.length);
  if (!S) {
    board.box.hidden = true;
    panel.replaceChildren(...emptyPanel());
    return;
  }
  board.box.hidden = false;
  drawBoard();
  panel.replaceChildren(...(S.verdict ? afterPanel() : beforePanel()));
}

const arrow = (uci, kind = "", dashed = false) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), kind, dashed });

function drawBoard() {
  const s = S, p = s.pos;
  board.setFlip(p.color === "black");
  if (!s.verdict) {  // the start stays: the line is played in my head
    board.blind = true;
    board.set({ fen: p.board, last: p.last });
    if (s.busy || s.end || s.full || !s.legal) board.disable();
    else board.enable(s.legal.map(([u]) => u), onMove);
    return;
  }
  board.blind = false;
  board.disable();
  const steps = s.verdict.steps, prev = steps[s.at - 1], here = steps[s.at];
  const shown = { fen: placement(s.positions[s.at]), arrows: [], last: prev ? prev.uci : p.last };
  if (here && !here.sound && s.at === s.verdict.depth) {  // where it slipped: what was played, and Stockfish's move
    shown.arrows.push(arrow(here.uci, "bad", true));
    if (here.best) shown.arrows.push(arrow(here.best));
  } else if (!steps.length && p.line.length) shown.arrows.push(arrow(p.line[0][0]));
  board.set(shown);
}

function tag() {
  return el("span", "chip", el("i", { class: "kind-dot", style: { background: "var(--tc-blitz)" } }),
    t("deep.tag") + (S.review ? " · " + t("puzzles.review") : ""));
}

function metaLine(p) {
  return t("puzzles.meta", { tc: p.time_class.charAt(0).toUpperCase() + p.time_class.slice(1), control: p.control,
    date: fmtDate(p.date), opponent: p.opponent, rating: p.opp_rating ? ` (${n(p.opp_rating)})` : "" });
}

const moves = (half) => (half / 2).toLocaleString(undefined, { maximumFractionDigits: 1 });

function beforePanel() {
  const s = S, p = s.pos, mine = s.moves.length % 2 === 0;
  const me = t("puzzles." + p.color), him = t("puzzles." + (p.color === "white" ? "black" : "white"));
  const hint = el("p", "pz-hint", s.judging ? t("deep.judging") : s.busy ? t("puzzles.answering") : s.end ? t("deep.end_" + s.end)
    : s.full ? t("deep.full", { n: s.moves.length }) : t("puzzles.tap_from"));
  board.onSelect = (square, why) => {
    if (s.busy || s.verdict) return;
    hint.textContent = square ? t("puzzles.tap_to", { square }) : why === "illegal" ? t("deep.illegal") : t("puzzles.tap_from");
  };
  const played = s.sans.map((san, i) => numbered({ p, line: s.sans.map((x) => ({ san: x })) }, i));
  return [
    tag(),
    el("p", "pz-prompt", t("deep.prompt"), " ", helpButton("deep_line", { sound: (ctx.data.deep.rules || {}).sound || 10 })),
    el("p", "pz-note", t("deep.need", { n: p.need, moves: moves(p.need) })),
    el("p", "pz-meta", metaLine(p)),
    el("p", "pz-written", el("b", null, t("deep.your_line")), " ", played.length ? played.join(" ") : t("deep.empty")),
    s.end || s.full ? null : el("p", "pz-turn", mine ? t("deep.turn_me", { color: me }) : t("deep.turn_him", { color: him })),
    hint,
    el("div", "pz-actions",
      el("button", { class: "btn primary", type: "button", onclick: () => check(), disabled: s.busy || !s.moves.length || null }, t("deep.check")),
      s.moves.length ? el("button", { class: "btn", type: "button", onclick: takeBack, disabled: s.busy || null }, t("deep.take_back"))
        : el("button", { class: "btn", type: "button", onclick: () => check(true), disabled: s.busy || null }, t("deep.no_idea"))),
  ];
}

function afterPanel() {
  const s = S, p = s.pos, v = s.verdict, r = s.result;
  const slip = v.steps[v.depth];
  const out = [tag(),
    el("div", "big-num", n(v.depth), el("small", null, v.depth >= 4 ? t("deep.sound_half", { moves: moves(v.depth) }) : t("deep.sound_half_short"))),
    el("p", "pz-verdict " + (r.ok ? "good" : "bad"), r.ok ? t("deep.solved") : t("deep.not_yet", { need: p.need })),
    el("p", null, t("deep.depth_line", { n: v.depth, need: p.need, played: s.moves.length }), " ", helpButton("deep_depth", { sound: (ctx.data.deep.rules || {}).sound || 10 }))];
  // Phase 11: where the line slipped and Stockfish's line, in words; a click on a move shows it on the board.
  const me = p.color === "black" ? "b" : "w", parts = [];
  if (slip) {
    const who = v.depth % 2 === 0 ? "me" : "him", here = placement(s.positions[v.depth]);
    const said = moveText({ fen: here, uci: slip.uci, san: slip.san }, me);
    const best = slip.best ? moveText({ fen: here, uci: slip.best, san: slip.best_san }, me) : "?";
    parts.push({ key: "fail", title: "fail", arrow: who === "me" ? "good" : "bad",
      text: [t("deep.slip_" + who + "_w", { move: said, loss: Math.round(slip.loss), best }), slip.line && slip.line.length ? t("deep.slip_line_w") : ""],
      steps: slip.line && slip.line.length ? lessonSteps({ fen: here, moves: slip.line.slice(0, 8) }, me) : [] });
  } else if (!r.ok && v.steps.length) {
    out.push(el("p", "pz-note", t("deep.short", { n: v.depth, need: p.need })));
  }
  parts.push({ key: "idea", title: "idea", arrow: "good", text: [t("deep.sf_line_w")],
    steps: lessonSteps({ fen: p.board, moves: (p.line || []).slice(0, Math.max(p.need + 2, 8)) }, me) });
  if (slip) parts.push(rulePart(v.depth % 2 === 0 ? "deep_me" : "deep_him"));
  out.push(lessonBox(parts, { onShow: (shown) => board.set(shown), title: false }));
  if (p.played_san) out.push(el("p", "pz-meta", t("deep.game", { move: numbered({ p, line: [{ san: p.played_san }] }, 0), loss: Math.round(p.loss) })));
  const month = DP.depthSince(state.log, day().slice(0, 8) + "01");
  if (month) out.push(el("p", "pz-meta", t("deep.month", { n: moves(month.mean), half: month.mean, tries: n(month.tries), low: AIM[0] / 2, high: AIM[1] / 2 })));
  if (v.steps.length) out.push(stepper());
  out.push(el("p", "pz-note", r.due ? t("deep.again", { when: r.due === addDays(day(), 1) ? t("today.tomorrow") : fmtDate(r.due) })
    : r.practice ? t("deep.practice") : t("deep.done")));
  out.push(el("p", null, el("button", { class: "link", type: "button", style: { marginTop: 0 }, onclick: () => api.openOutside(p.link) }, t("puzzles.chesscom"))));
  out.push(el("div", "pz-actions",
    el("button", { class: "btn primary", type: "button", onclick: () => { next(); draw(); window.scrollTo(0, 0); } }, t("deep.next")),
    el("button", { class: "btn", type: "button", onclick: () => { S = { ...S, moves: [], sans: [], verdict: null, result: null, at: 0, review: true }; loadLegal(); draw(); } }, t("deep.again_btn")),
    el("button", { class: "btn", type: "button", onclick: () => AN.open(ctx, { fen: p.fen, moves: v.steps.map((x) => x.uci), at: s.at, flip: p.color === "black" }) }, t("analysis.open"))));
  return out;
}

function stepper() {
  const s = S, steps = s.verdict.steps;
  const nav = el("div", "pz-nav");
  for (const [text, name, at] of [["⏮", "start", () => 0], ["◀", "back_step", () => s.at - 1], ["▶", "next_step", () => s.at + 1],
    ["⏭", "end", () => steps.length]]) {
    nav.append(el("button", { class: "btn small", type: "button", "aria-label": t("puzzles." + name), onclick: () => stepTo(at()) }, text));
  }
  const line = { p: s.pos, line: steps.map((x) => ({ san: x.san })) };
  const list = el("div", "pz-moves");
  steps.forEach((x, i) => list.append(el("button", { type: "button", onclick: () => stepTo(i + 1),
    class: "pz-move " + (i < s.verdict.depth ? "dp-sound" : i === s.verdict.depth ? "dp-slip" : "dp-after") + (i === s.at - 1 ? " on" : "") },
  numbered(line, i))));
  return el("div", "pz-stepper", nav, list);
}

function stepTo(at) {
  if (!S || !S.verdict) return;
  S.at = Math.max(0, Math.min(S.verdict.steps.length, at));
  drawBoard();
  const old = panel.querySelector(".pz-stepper");
  if (old) old.replaceWith(stepper());
}

function emptyPanel() {
  const any = ((ctx.data.deep || {}).calc || []).length || Object.keys((state && state.p) || {}).length;
  const waiting = Object.values((state && state.p) || {}).filter((e) => e.c).map((e) => e.c.due.slice(0, 10)).sort()[0];
  return [el("h2", null, any ? t("deep.all_done") : t("deep.none_title")),
    el("p", "fine", any ? (waiting ? t("deep.all_done_sub", { when: fmtDate(waiting) }) : t("deep.no_reviews")) : t("deep.none")),
    el("div", "pz-actions", el("button", { class: "btn primary", type: "button", onclick: () => ctx.go("today") }, t("puzzles.back")))];
}
