// Guess the move (extras step 26, Review > Guess the move, laptop): 2200+ games that start with one of my openings
// (chess_coach/guess.py picks them at every update), seen from the side that won. The book (the moves my repertoire
// covers) is played out, then I guess each of the winner's moves: 3 points for his move, 2 when Stockfish rates mine as
// good, 1 when it's playable, else 0 (app/guess.py judges with the app's Stockfish). The score against the most
// possible, and my best per opening (guess.json in the data folder: every finished game).

import * as api from "../api.js";
import { el, helpButton, n, pct, toast } from "../dom.js";
import { openingAr, t } from "../i18n.js";
import { Board } from "../board.js";
import { look, SPEEDS } from "../look.js";
import { apply, placement, position } from "../puzzles.js";
import { play as playSound } from "../sound.js";
import * as AN from "./analysis.js";

let ctx = null, box = null, board = null, G = null, log = { games: [] }, timer = 0;

export function leave() {
  clearTimeout(timer);
  if (board) board.destroy();
  board = null;
  G = null;
}

const games = () => (ctx.data.guess && ctx.data.guess.games) || [];
const keyOf = (g) => `${g.color}|${g.family}`;
const name = (family) => openingAr(family) || family;
const landMs = () => Math.max(180, (SPEEDS[look().speed] || 0) + 140);
const arrow = (uci, kind = "", dashed = false) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), kind, dashed });

// "4. Ng5", "4... d5", or "d5" right after White's move in a written line.
function label(i, san, first) {
  const no = Math.floor(i / 2) + 1;
  return i % 2 === 0 ? `${no}. ${san}` : first ? `${no}... ${san}` : san;
}
const line = (moves, from, to) => moves.slice(from, to).map((m, k) => label(from + k, m[1], k === 0)).join(" ");

// My best per opening (way to play it): the best share of the most possible, from the log.
function bests() {
  const out = {};
  for (const e of log.games || []) {
    const k = `${e.color}|${e.family}`, share = e.most ? e.points / e.most : 0;
    if (!out[k] || share > out[k].share) out[k] = { share, points: e.points, most: e.most };
  }
  return out;
}
const played = () => new Set((log.games || []).map((e) => e.id));

// A strong game in my openings for the opening list (Review > Openings shows it too).
export function teaser(context) {
  if (api.PHONE || !(context.data.guess && (context.data.guess.games || []).length)) return null;
  return el("article", "card gu-teaser", el("div", "card-head", el("div", null, el("h2", null, t("guess.title")),
    el("p", "sub", t("guess.teaser"))), el("button", { class: "btn", type: "button", onclick: () => context.go("review", "guess") }, t("guess.open"))));
}

export async function draw(container, context) {
  ctx = context;
  box = container;
  leave();
  if (!games().length) {
    box.replaceChildren(el("div", "card empty-state", el("h2", null, t("guess.none_title")), el("p", null, t("guess.none"))));
    return;
  }
  try { log = await api.get("/api/guess"); } catch (error) { log = { games: [] }; }
  drawList();
}

// ---------------------------------------------------------------- the openings
function drawList() {
  leave();
  const seen = played(), best = bests(), list = games();
  const next = list.find((g) => !seen.has(g.id)) || list[0];
  const toGuess = (g) => g.san.slice(g.book).filter((_, k) => (g.book + k) % 2 === (g.color === "white" ? 0 : 1)).length;
  const hero = el("article", "card gu-hero",
    el("div", "card-head", el("div", null, el("h2", null, t("guess.title")), el("p", "sub", t("guess.sub"))),
      helpButton("guess", { book: (ctx.data.guess.rules || {}).book || 6 })),
    el("p", "gu-next", t("guess.next_line", { opening: name(next.family), color: t("guess.as." + next.color), n: toGuess(next) })),
    el("button", { class: "btn primary big", type: "button", onclick: () => start(next) }, t("guess.next")));
  const groups = new Map();
  for (const g of list) {
    if (!groups.has(keyOf(g))) groups.set(keyOf(g), []);
    groups.get(keyOf(g)).push(g);
  }
  const rows = [...groups.values()].map((gs) => {
    const g0 = gs[0], b = best[keyOf(g0)], done = gs.filter((g) => seen.has(g.id)).length;
    const pickOne = gs.find((g) => !seen.has(g.id)) || gs[0];
    return el("div", "gu-row",
      el("div", "gu-name", el("b", null, name(g0.family)), el("span", null, t("guess.as." + g0.color))),
      el("span", "gu-count", t("guess.row", { n: n(gs.length), played: n(done) })),
      el("span", "gu-best" + (b ? "" : " none"), b ? t("guess.best", { p: pct(b.share) }) : t("guess.no_best")),
      el("button", { class: "btn small", type: "button", onclick: () => start(pickOne) }, t("guess.play")));
  });
  box.replaceChildren(hero, el("article", "card", el("h2", null, t("guess.openings")), el("div", "gu-rows", ...rows)));
}

// ---------------------------------------------------------------- one game
async function start(g) {
  leave();
  let got = null;
  try { got = await api.post("/api/guess/game", { san: g.san, color: g.color }); } catch (error) { toast(error.message, true); return; }
  if (!box.isConnected) return;
  const boardBox = el("div", "pz-board"), panel = el("div", "card pz-panel gu-panel");
  box.replaceChildren(el("div", "pz-layout", boardBox, panel));
  board = new Board(boardBox, { flip: g.color === "black" });
  G = { g, moves: got.moves, fens: got.fens, turns: got.turns, at: Math.min(g.book, got.moves.length), points: 0, most: 0,
    guesses: [], verdict: null, busy: false, panel };
  board.set({ fen: G.fens[G.at], last: G.at ? G.moves[G.at - 1][0] : null });
  advance();
}

const mine = (i) => (i % 2 === 0) === (G.g.color === "white");

// Play the other side's moves until it's the winner's turn, then wait for my guess.
function advance() {
  if (!G || !board) return;
  if (G.at >= G.moves.length) { finish(); return; }
  if (!mine(G.at)) {
    const i = G.at;
    G.at += 1;
    board.disable();
    drawPanel();
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!G || !board) return;
      board.set({ fen: G.fens[i + 1], last: G.moves[i][0] }, { animate: true, sound: true });
      timer = setTimeout(advance, landMs());
    }, 250);
    return;
  }
  const turn = G.turns[String(G.at)];
  if (!turn) { finish(); return; }
  api.post("/api/guess/best", { fen: turn.fen }).catch(() => {});  // Stockfish looks while I think
  board.enable(turn.legal.map(([u]) => u), onGuess);
  drawPanel();
}

async function onGuess(uci, { dropped } = {}) {
  if (!G || G.busy) return;
  const i = G.at, his = G.moves[i], turn = G.turns[String(i)], same = uci === his[0];
  G.busy = true;
  board.disable();
  board.set({ fen: same ? G.fens[i + 1] : placement(apply(position(G.fens[i]), uci)), last: uci }, { animate: !dropped, sound: true });
  let r = { points: 3, san: his[1] };  // his own move: 3 points, no need to ask Stockfish
  if (!same) {
    drawPanel(t("guess.judging"));
    try { r = await api.post("/api/guess/judge", { fen: turn.fen, uci, his: his[0] }); } catch (error) {
      toast(error.message, true);
      if (!G || G.at !== i) return;
      G.busy = false;
      board.set({ fen: G.fens[i], last: i ? G.moves[i - 1][0] : null });
      board.enable(turn.legal.map(([u]) => u), onGuess);
      drawPanel();
      return;
    }
  }
  if (!G || G.at !== i || !board) return;
  score(i, r.points, r.san, r.best, uci);
}

function showHis() {
  if (!G || G.busy || G.at >= G.moves.length || !mine(G.at)) return;
  board.disable();
  score(G.at, 0, null, null, null);
}

// Count a guess and show the verdict; a move that wasn't his goes back (a dashed arrow) and his comes in; the game goes on.
function score(i, points, san, best, uci) {
  const his = G.moves[i], who = label(i, his[1], true), myLabel = san ? label(i, san, true) : null;
  G.points += points;
  G.most += 3;
  G.guesses.push({ i, points, mine: san, his: his[1] });
  G.verdict = { points, text: !san ? t("guess.shown", { his: who })
    : points === 3 ? t("guess.his", { move: who })
    : points === 2 ? t("guess.good", { move: myLabel, his: who })
    : t(points === 1 ? "guess.playable" : "guess.bad", { move: myLabel, his: who, best: best ? label(i, best, true) : "?" }) };
  playSound(points >= 2 ? "end" : "move");
  G.at = i + 1;
  G.busy = false;
  drawPanel();
  clearTimeout(timer);
  if (uci === his[0]) { timer = setTimeout(advance, landMs()); return; }
  board.set({ fen: G.fens[i], last: null, arrows: uci ? [arrow(uci, "bad", true)] : [] });
  timer = setTimeout(() => {
    if (!G || !board || G.at !== i + 1) return;
    board.set({ fen: G.fens[i + 1], last: his[0], arrows: uci ? [arrow(uci, "bad", true)] : [] }, { animate: true, sound: true });
    timer = setTimeout(advance, landMs() + 700);
  }, 380);
}

function drawPanel(busyLine) {
  if (!G) return;
  const g = G.g, p = G.panel;
  const out = [
    el("div", "sp-top", el("span", "chip accent", `${name(g.family)} · ${t("guess.as." + g.color)}`), helpButton("guess", { book: (ctx.data.guess.rules || {}).book || 6 })),
    el("p", "pz-meta", t("guess.players", { white: n(g.white), black: n(g.black), result: g.result, date: (g.date || "").replace(/\./g, "-") })),
    el("p", "pz-written", el("b", null, t("guess.book")), " ", line(G.moves, 0, g.book)),
  ];
  if (G.at < G.moves.length && mine(G.at) && !busyLine) {
    out.push(el("p", "pz-prompt", t("guess.prompt", { n: Math.floor(G.at / 2) + 1, color: t("puzzles." + g.color) })));
  }
  if (busyLine) out.push(el("p", "pz-hint", busyLine));
  if (G.verdict) out.push(el("p", "gu-verdict p" + G.verdict.points, G.verdict.text));
  out.push(el("div", "sp-race",
    el("div", "sp-gauge", el("span", "lbl", t("guess.score")), el("div", "sp-score big-num", n(G.points))),
    el("div", "sp-gauge", el("span", "lbl", t("guess.most")), el("div", "gu-most", n(G.most)))));
  if (G.guesses.length) out.push(el("div", "gu-chips", ...G.guesses.map((x) => el("span", { class: "gu-pt p" + x.points, title: x.mine || "" },
    `${label(x.i, x.his, true)} ${x.points}`))));
  const actions = el("div", "pz-actions");
  if (G.at < G.moves.length && mine(G.at)) actions.append(el("button", { class: "btn", type: "button", disabled: G.busy || null, onclick: showHis }, t("guess.show")));
  actions.append(el("button", { class: "btn ghost", type: "button", onclick: () => drawList() }, t("guess.back")));
  out.push(actions);
  p.replaceChildren(...out);
}

async function finish() {
  if (!G) return;
  const g = G.g, game = G;
  board.disable();
  const before = bests()[keyOf(g)];
  if (G.most) {
    try {
      log = await api.post("/api/guess", { id: g.id, family: g.family, color: g.color, points: G.points, most: G.most,
        guesses: G.guesses.length, t: new Date().toISOString() });
    } catch (error) { toast(error.message, true); }
  }
  if (G !== game) return;
  const share = G.most ? G.points / G.most : 0, isBest = G.most && (!before || share > before.share);
  const seen = played(), list = games();
  const next = list.find((x) => !seen.has(x.id) && x.id !== g.id) || list.find((x) => x.id !== g.id);
  const out = [
    el("div", "sp-top", el("span", "chip accent", `${name(g.family)} · ${t("guess.as." + g.color)}`)),
    el("p", "pz-verdict good", t(g.complete ? "guess.end_complete" : "guess.end_cut", { result: g.result })),
    el("div", "big-num", n(G.points), el("small", null, t("guess.of_most", { most: n(G.most) }))),
    el("p", isBest ? "sp-best" : "pz-note", isBest ? "★ " + t("guess.new_best", { opening: name(g.family) })
      : before ? t("guess.your_best", { opening: name(g.family), p: pct(before.share) }) : ""),
    el("p", "pz-note", t("guess.total", { p: n(G.points), most: n(G.most), pct: pct(share) })),
    el("div", "gu-chips", ...G.guesses.map((x) => el("span", { class: "gu-pt p" + x.points, title: x.mine || "" }, `${label(x.i, x.his, true)} ${x.points}`))),
    el("div", "pz-actions",
      next ? el("button", { class: "btn primary", type: "button", onclick: () => start(next) }, t("guess.next")) : null,
      el("button", { class: "btn", type: "button", onclick: () => AN.open(ctx, { moves: game.moves.map((m) => m[0]), at: game.moves.length,
        flip: g.color === "black" }) }, t("analysis.open")),
      el("button", { class: "btn ghost", type: "button", onclick: () => drawList() }, t("guess.back"))),
  ];
  G.panel.replaceChildren(...out);
}
