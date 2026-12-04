// Review > After the opening (trainer step 9): positions I reach at moves 10-16 of my most played openings, what 2200+
// players chose there (Lichess Elite Database) and Stockfish's verdict, as a quiz: "what would you play here?". Right =
// a move strong players chose that Stockfish doesn't punish (chess_coach/after_opening.py). No theory text. Works on the
// phone too: every verdict was computed by the update.

import { PHONE } from "../api.js";
import { el, helpButton, n, pct } from "../dom.js";
import { openingAr, t } from "../i18n.js";
import { Board } from "../board.js";
import { play as playSound } from "../sound.js";
import * as AN from "./analysis.js";
import { sharedTrainer } from "./today.js";
import { XP } from "../cat.js";

let ctx = null;
let board = null;
let at = 0;          // the position being asked (index in the list)
let answer = null;   // {uci, san} once answered
const score = { right: 0, done: 0 };

export function leave() {
  if (board) board.destroy();
  board = null;
}

const opening = (name) => openingAr(name) || name;

export function draw(box, context) {
  ctx = context;
  leave();
  const data = ctx.data.after_opening;
  if (!data || !data.items || !data.items.length) {
    box.replaceChildren(el("div", "card empty-state", el("h2", null, t("ao.none_title")), el("p", null, t("ao.none"))));
    return;
  }
  const list = (color) => (data.openings[color] || []).map(opening).join(document.documentElement.dir === "rtl" ? "، " : ", ");
  const intro = el("article", "card", el("p", null, t("ao.intro", { from: data.rules.from, to: data.rules.to })),
    el("p", "fine", t("ao.openings", { white: list("white"), black: list("black") })));
  const boardBox = el("div", "pz-board");
  const panel = el("div", "card pz-panel");
  box.replaceChildren(intro, el("div", "pz-layout", boardBox, panel));
  board = new Board(boardBox);
  at = at % data.items.length;
  show(panel);
}

function item() {
  const items = ctx.data.after_opening.items;
  return items[at % items.length];
}

function show(panel = document.querySelector(".pz-panel")) {
  const p = item();
  board.setFlip(p.color === "black");
  board.set({ fen: p.board, last: p.last });
  if (!answer) board.enable(p.legal.map(([u]) => u), onMove);
  else board.disable();
  panel.replaceChildren(...(answer ? after(p) : before(p)));
}

function meta(p) {
  return el("p", "pz-meta", t("ao.meta", { n: n(p.games), opening: opening(p.opening) }));
}

// Whose moves these are (trainer step 19): the 2200+ players, or the Lichess players at my target level.
function whose(p, kind) {
  const win = ctx.data.after_opening.rules.target;
  const range = win ? `${win[0]}-${win[1]}` : "";
  return p.source === "target" ? t("ao.target_" + kind, { n: n(p.strong_games), range }) : t("ao.strong_" + kind, { n: n(p.strong_games) });
}

function before(p) {
  const color = t("puzzles." + p.color);
  return [
    el("span", "chip", t("review.tabs.after")),
    el("p", "pz-prompt", t("ao.prompt")),
    el("p", "pz-turn", t("puzzles.to_move", { color, move: p.move_number })),
    meta(p),
    p.moved ? el("p", "pz-note", t("ao.moved", { n: p.target_move })) : null,
    el("p", "pz-note", whose(p, "chip")),
    el("div", "pz-actions", el("button", { class: "btn", type: "button", onclick: () => finish(null) }, t("ao.show"))),
  ].filter(Boolean);
}

function onMove(uci) {
  finish(uci);
}

function finish(uci) {
  const p = item();
  const san = uci ? (p.legal.find(([u]) => u === uci) || [uci, uci])[1] : null;
  answer = { uci, san, right: Boolean(uci && p.right.includes(uci)) };
  score.done += 1;
  score.right += answer.right ? 1 : 0;
  playSound(answer.right ? "end" : "move");
  const arrows = p.strong.filter((s) => s[5] === "good").map(([u]) => ({ from: u.slice(0, 2), to: u.slice(2, 4), kind: "", dashed: false }));
  const state = { fen: p.board, arrows, marks: {} };
  if (uci) {
    state.marks = { [uci.slice(0, 2)]: answer.right ? "good" : "bad", [uci.slice(2, 4)]: answer.right ? "good" : "bad" };
    if (!answer.right) arrows.push({ from: uci.slice(0, 2), to: uci.slice(2, 4), kind: "bad", dashed: true });
  } else state.last = p.last;
  board.disable();
  board.set(state);
  document.querySelector(".pz-panel").replaceChildren(...after(p));
  if (uci) {  // extras step 17: a position's first answer of the day counts for the cat's XP (in the puzzle progress)
    const a = answer;
    sharedTrainer(ctx).then((tr) => {
      if (!tr.answerOpening(p.id, a.right) || answer !== a) return;
      const verdict = document.querySelector(".pz-panel .pz-verdict");
      if (verdict) verdict.append(" ", el("b", "xp-gain", "+" + (a.right ? XP.opening_right : XP.opening_wrong) + " XP"));
    }).catch(() => {});
  }
}

function after(p) {
  const a = answer, label = (san) => `${p.move_number}${p.color === "white" ? "." : "..."} ${san}`;
  const out = [el("span", "chip", t("review.tabs.after"))];
  const chosen = a.uci && p.strong.find(([u]) => u === a.uci);
  out.push(el("p", "pz-verdict " + (a.right ? "good" : "bad"), a.uci ? t(a.right ? "ao.right" : "ao.wrong") : t("puzzles.shown")));
  if (a.uci) {
    out.push(el("p", null, a.right ? t("ao.good", { move: label(a.san) })
      : chosen ? t("ao.punished", { move: label(a.san) }) : t("ao.not_strong", { move: label(a.san) })));
  }
  const verdict = (v) => (v ? el("span", "chip " + (v === "good" ? "good" : "bad"), t("ao.verdict." + v)) : "–");
  const head = el("tr", null, el("th", null, t("ao.cols.move")), el("th", "r", t("ao.cols.chosen"), " ", helpButton("ao_chosen")),
    el("th", "r", t("ao.cols.sf"), " ", helpButton("ao_sf")));
  const rows = p.strong.map(([u, san, count, share, win, v]) => el("tr", u === a.uci ? "mine" : null,
    el("td", null, el("b", null, san)), el("td", "r", `${pct(share)} (${n(count)})`),
    el("td", "r", win == null ? "" : pct(win / 100) + " ", verdict(v))));
  out.push(el("p", "pz-note", el("b", null, whose(p, "title"))),
    el("div", "table-wrap", el("table", "data", el("thead", null, head), el("tbody", null, ...rows))));
  if (p.mine.length) {
    const mine = p.mine.slice(0, 3).map(([, san, count, , v]) => t("ao.your_move", { san, n: n(count) }) + (v ? ` · ${t("ao.verdict." + v)}` : ""));
    out.push(el("p", "pz-note", t("ao.yours", { moves: mine.join(" — ") })));
  }
  if (p.moved) out.push(el("p", "pz-note", t("ao.moved", { n: p.target_move })));
  if (p.path) out.push(el("p", "pz-meta", t("ao.path", { path: p.path })));
  out.push(meta(p), el("p", "pz-meta", t("ao.score", { right: n(score.right), done: n(score.done) })));
  out.push(el("div", "pz-actions", el("button", { class: "btn primary", type: "button", onclick: next }, t("ao.next")),
    PHONE ? null : el("button", { class: "btn", type: "button", onclick: () => AN.open(ctx, p.path
      ? { text: p.path, at: "end", flip: p.color === "black" }
      : { fen: `${p.board} ${p.color === "white" ? "w" : "b"} KQkq - 0 1`, flip: p.color === "black" }) }, t("analysis.open"))));
  return out;
}

function next() {
  at = (at + 1) % ctx.data.after_opening.items.length;
  answer = null;
  show();
  window.scrollTo(0, 0);
}
