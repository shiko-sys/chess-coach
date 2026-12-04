// Review > Openings: the opening explorer (trainer step 19). Play through your openings move by move: next to each of
// your moves, what 2200+ players play there (and the Lichess players at your target level), from one position index
// by transposition (chess_coach/explorer.py, explorer_data.bat) and your own games. Laptop only: the app reads the
// index on demand (GET /api/explorer).

import * as api from "../api.js";
import { el, helpButton, n, pct } from "../dom.js";
import { t } from "../i18n.js";
import { Board } from "../board.js";
import { scopeOf } from "../sections.js";
import * as AN from "./analysis.js";

const ROWS = 12;           // moves shown before "show all"
const ARROW_SHARE = 0.1;   // a strong players' move gets an arrow when they chose it this often (at most 3)

let ctx = null;
let board = null;
let panel = null;
let keys = null;
let token = 0;
let all = false;
const at = { color: "white", moves: [], redo: [] };  // kept while the app is open

export function leave() {
  if (board) board.destroy();
  board = null;
  panel = null;
  if (keys) document.removeEventListener("keydown", keys);
  keys = null;
}

export function draw(box, context) {
  leave();
  ctx = context;
  const sides = el("div", { class: "seg", role: "group" }, ...["white", "black"].map((color) => {
    const b = el("button", { type: "button", "aria-pressed": String(at.color === color) }, t("explorer." + color));
    b.addEventListener("click", () => {
      sides.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      at.color = color;
      load();
    });
    return b;
  }));
  const boardBox = el("div", "pz-board");
  panel = el("div", "ex-panel");
  box.replaceChildren(el("section", "card ex-card",
    el("div", "ex-head", el("div", null, el("h2", null, t("explorer.title"), " ", helpButton("ex_what")),
      el("p", "sub", t("explorer.sub"))), sides),
    el("div", "pz-layout ex-layout", boardBox, panel)));
  board = new Board(boardBox);
  keys = (event) => {
    if (!board || event.target.closest("input, textarea, select") || event.altKey || event.ctrlKey) return;
    const back = document.documentElement.dir === "rtl" ? "ArrowRight" : "ArrowLeft";
    const fwd = back === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
    if (event.key === back) { event.preventDefault(); goBack(); }
    if (event.key === fwd) { event.preventDefault(); goForward(); }
  };
  document.addEventListener("keydown", keys);
  load();
}

// The time-class switch of Review changed: my moves come from those games now.
export function refresh() {
  if (board) load();
}

// Open a line on the explorer's board (My repertoire's "Show in the explorer", trainer step 20).
export function show(moves, color) {
  if (!board) return;
  at.color = color;
  at.moves = moves.slice();
  at.redo = [];
  all = false;
  const card = panel.closest(".ex-card");
  card.querySelectorAll(".ex-head .seg button").forEach((b, i) => b.setAttribute("aria-pressed", String((i === 0) === (color === "white"))));
  load();
  card.scrollIntoView({ behavior: "smooth", block: "start" });
}

function play(uci) {
  at.redo = at.redo[0] === uci ? at.redo.slice(1) : [];
  at.moves = [...at.moves, uci];
  all = false;
  load(true);
}

function goTo(length) {
  if (length === at.moves.length) return;
  at.redo = [...at.moves.slice(length), ...(length < at.moves.length ? at.redo : [])];
  at.moves = at.moves.slice(0, length);
  all = false;
  load();
}

function goBack() {
  if (at.moves.length) goTo(at.moves.length - 1);
}

function goForward() {
  if (at.redo.length) play(at.redo[0]);
}

async function load(animate = false) {
  const mine = ++token;
  let r;
  try {
    r = await api.get(`/api/explorer?moves=${at.moves.join(",")}&tc=${encodeURIComponent(scopeOf(ctx))}`);
  } catch (e) {
    if (mine === token && panel) panel.replaceChildren(el("p", "empty", e.message || String(e)));
    return;
  }
  if (mine !== token || !board) return;
  const myTurn = r.turn === at.color;
  const strong = r.sources.strong;
  const arrows = (strong ? strong.moves.filter((m) => m[2] / strong.games >= ARROW_SHARE).slice(0, 3) : [])
    .map(([u]) => ({ from: u.slice(0, 2), to: u.slice(2, 4), kind: "", dashed: false }));
  const usual = (myTurn ? r.sources.me : r.sources.opp);
  if (usual && !arrows.some((a) => a.from + a.to === usual.moves[0][0].slice(0, 4))) {
    const u = usual.moves[0][0];
    arrows.push({ from: u.slice(0, 2), to: u.slice(2, 4), kind: "mine", dashed: true });
  }
  board.setFlip(at.color === "black");
  board.set({ fen: r.board, last: at.moves[at.moves.length - 1] || null, check: r.check, arrows }, { animate });
  if (r.over) board.disable();
  else board.enable(r.legal.map(([u]) => u), play);
  panel.replaceChildren(...content(r, myTurn));
}

// My score after a move, from my side (a draw = half a win).
function myScore(games, white, draws) {
  const score = (white + draws / 2) / games;
  return at.color === "white" ? score : 1 - score;
}

function content(r, myTurn) {
  const out = [path(r)];
  const mineKey = myTurn ? "me" : "opp";
  const mine = r.sources[mineKey], strong = r.sources.strong, target = r.sources.target;
  const win = r.windows && r.windows.target;
  const range = win ? `${win[0]}-${win[1]}` : "";
  out.push(el("p", "ex-turn", el("span", "chip " + (myTurn ? "accent" : ""), t(myTurn ? "explorer.your_move" : "explorer.their_move"))));
  if (!r.ready) out.push(el("p", "pz-note", t("explorer.not_ready")));
  // the rows: my moves first (most played), then the strong players' moves
  const rows = new Map();
  const add = (source, key) => (source ? source.moves : []).forEach(([uci, san, games, white, draws]) => {
    const row = rows.get(uci) || { uci, san };
    row[key] = { games, white, draws, share: games / source.games };
    rows.set(uci, row);
  });
  add(mine, "mine");
  add(strong, "strong");
  add(target, "target");
  const sorted = [...rows.values()].sort((a, b) => ((b.mine || {}).games || 0) - ((a.mine || {}).games || 0)
    || ((b.strong || {}).games || 0) - ((a.strong || {}).games || 0) || ((b.target || {}).games || 0) - ((a.target || {}).games || 0));
  if (!sorted.length) {
    out.push(el("p", "empty", t(r.moves.length >= r.plies ? "explorer.too_deep" : "explorer.nothing")));
    return out.concat(nav(r));
  }
  const shown = all ? sorted : sorted.slice(0, ROWS);
  const head = el("tr", null,
    el("th", null, t("explorer.cols.move")),
    el("th", "r", t(myTurn ? "explorer.cols.you" : "explorer.cols.opp"), " ", helpButton(myTurn ? "ex_you" : "ex_opp")),
    el("th", "r", t("explorer.cols.strong"), " ", helpButton("ex_strong")),
    target || range ? el("th", "r", range || t("explorer.cols.target"), " ", helpButton("ex_target", { range })) : null);
  const strongGames = strong ? strong.games : 0;
  const body = shown.map((row) => {
    const m = row.mine, s = row.strong, g = row.target;
    const youCell = m ? el("td", "r", el("b", null, n(m.games)), el("span", "ex-n", ` · ${pct(myScore(m.games, m.white, m.draws))}`)) : el("td", "r ex-n", "–");
    const shareCell = (x, total) => x ? el("td", "r ex-share",
      el("span", "ex-bar", el("i", { style: `width:${Math.max(3, Math.round(x.share * 100))}%` })),
      el("span", null, pct(x.share)), el("span", "ex-n", ` (${n(x.games)})`))
      : el("td", "r ex-n", total >= 10 ? t("explorer.never") : "–");
    const flag = m && !s && strongGames >= 10 ? el("span", "chip warn ex-flag", t("explorer.not_theirs")) : null;
    const tr = el("tr", { class: "ex-row" + (m ? " mine" : ""), tabindex: "0", title: t("explorer.play_it", { san: row.san }) },
      el("td", null, el("b", null, row.san), flag ? " " : null, flag), youCell, shareCell(s, strongGames),
      target || range ? shareCell(g, target ? target.games : 0) : null);
    tr.addEventListener("click", () => play(row.uci));
    tr.addEventListener("keydown", (event) => { if (event.key === "Enter") play(row.uci); });
    return tr;
  });
  out.push(el("div", "table-wrap", el("table", "data ex-table", el("thead", null, head), el("tbody", null, ...body))));
  if (sorted.length > ROWS) {
    out.push(el("button", { class: "btn ex-more", type: "button", onclick: () => { all = !all; load(); } },
      all ? t("explorer.fewer") : t("explorer.more", { n: n(sorted.length - ROWS) })));
  }
  const counts = [];
  if (mine) counts.push(t("explorer.games_mine", { n: n(mine.games) }));
  else counts.push(t("explorer.games_none"));
  counts.push(strong ? t("explorer.games_strong", { n: n(strong.games) }) : t("explorer.strong_none"));
  if (target) counts.push(t("explorer.games_target", { n: n(target.games), range }));
  out.push(el("p", "pz-meta", counts.join(" · ")));
  if (r.moves.length >= r.plies) out.push(el("p", "pz-note", t("explorer.too_deep")));
  return out.concat(nav(r));
}

function path(r) {
  const box = el("div", "ex-path");
  box.append(el("button", { class: "ex-step" + (r.moves.length ? "" : " now"), type: "button", onclick: () => goTo(0) }, t("explorer.start")));
  r.sans.forEach((san, i) => {
    const label = i % 2 === 0 ? `${i / 2 + 1}. ${san}` : (i === 0 ? `1... ${san}` : san);
    box.append(el("button", { class: "ex-step" + (i === r.sans.length - 1 ? " now" : ""), type: "button", dir: "ltr",
      onclick: () => goTo(i + 1) }, label));
  });
  return box;
}

function nav(r) {
  return [el("div", "pz-actions",
    el("button", { class: "btn", type: "button", disabled: r.moves.length ? null : "", onclick: goBack }, t("explorer.back")),
    el("button", { class: "btn", type: "button", disabled: at.redo.length ? null : "", onclick: goForward }, t("explorer.forward")),
    el("button", { class: "btn", type: "button", disabled: r.moves.length ? null : "", onclick: () => goTo(0) }, t("explorer.reset")),
    el("button", { class: "btn", type: "button", onclick: () => AN.open(ctx, { moves: at.moves, at: "end", flip: at.color === "black" }) },
      t("analysis.open")))];
}
