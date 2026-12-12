// Review > Analysis board (trainer step 23): any position (a pasted FEN or PGN, or the position of another board's
// "Analyze"), moves with side lines (a move tree), Stockfish live with its 3 best lines and an eval bar (its own copy,
// one thread, at most 10 s a position so the laptop stays cool), the tablebase with 5 pieces or fewer and the opening
// explorer (me, 2200+, my level, my target level). Copy FEN and PGN. Laptop only: the page doesn't know chess rules,
// app/analysis.py does.
//
//   AN.open(ctx, { moves: ["e2e4", ...], fen?, at?, flip? })   another board's "Analyze" (at: half-moves along the
//   AN.open(ctx, { text: "1. e4 c6 2. d4", at: "end" })        main line, a number or "end"; default the start)

import * as api from "../api.js";
import { el, helpButton, n, pct, toast, toggle } from "../dom.js";
import { has, t } from "../i18n.js";
import { Board, START_FEN } from "../board.js";
import { scopeOf } from "../sections.js";
import { iconButton, swapIcon } from "../motion.js";

const ROWS = 12;        // explorer rows shown
const POLL_MS = 400;    // how often Stockfish's lines are read while it thinks
const WAIT_MS = 150;    // a position must stay this long before Stockfish starts on it (an arrow key held down)

let ctx = null;
let board = null;
let keys = null;
let ui = null;
let pending = null;     // a position sent by another board's "Analyze"
let token = 0;          // the position on screen: answers for an older one are dropped
let timer = 0;
// The tree, kept while the app is open. Node 0 = the start; a node = {uci, san, fen, parent, kids, ply, pos}, a parent
// always before its children, kids[0] = the main line.
const tree = { nodes: [], at: 0, flip: false, engine: true };

export function open(context, setup) {
  pending = setup;
  context.go("review", "analysis");
}

export function leave() {
  clearTimeout(timer);
  token++;
  if (board) {
    board.destroy();
    api.post("/api/analysis/stop").catch(() => {});
  }
  board = null;
  ui = null;
  if (keys) document.removeEventListener("keydown", keys);
  keys = null;
}

// Review's time-class switch changed: "You" in the explorer comes from those games now.
export function refresh() {
  for (const node of tree.nodes) node.pos = null;
  if (board) visit(tree.at);
}

export function draw(box, context) {
  leave();
  ctx = context;
  ui = { fill: el("i"), score: el("span", "an-score"), lines: el("div", "an-lines"), meta: el("span", "pz-meta"),
    moves: el("div", "an-moves"), say: el("p", "pz-note"), tb: el("div", "an-tb"), ex: el("div", "an-ex") };
  ui.bar = el("div", { class: "an-bar", role: "img" }, ui.fill, ui.score);
  const boardBox = el("div", "pz-board");
  const text = el("textarea", { class: "an-paste", rows: 4, dir: "ltr", spellcheck: "false", placeholder: t("analysis.paste_hint") });
  box.replaceChildren(el("section", "card an-card",
    el("div", "ex-head", el("div", null, el("h2", null, t("analysis.title")), el("p", "sub", t("analysis.sub")))),
    el("div", "pz-layout an-layout",
      el("div", "an-left", ui.bar, boardBox),
      el("div", "ex-panel",
        el("div", "an-box",
          el("div", "an-head", el("label", "an-switch", toggle(tree.engine, (on) => { tree.engine = on; think(token); }), " ",
            el("b", null, t("analysis.engine"))), helpButton("an_engine"), ui.meta),
          ui.lines),
        ui.say, ui.moves, nav(), ui.tb, ui.ex,
        el("details", "an-load", el("summary", null, t("analysis.paste")), text,
          el("div", "pz-actions",
            el("button", { class: "btn small primary", type: "button", onclick: () => setup({ text: text.value }) }, t("analysis.load")),
            el("button", { class: "btn small", type: "button", onclick: () => setup({ fen: START_FEN }) }, t("analysis.new"))))))));
  board = new Board(boardBox);
  keys = (event) => {
    if (!board || event.target.closest("input, textarea, select") || event.altKey || event.ctrlKey) return;
    const backKey = document.documentElement.dir === "rtl" ? "ArrowRight" : "ArrowLeft";
    const fwdKey = backKey === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
    const actions = { [backKey]: back, [fwdKey]: forward, Home: () => visit(0), End: end };
    if (actions[event.key]) { event.preventDefault(); actions[event.key](); }
  };
  document.addEventListener("keydown", keys);
  const s = pending;
  pending = null;
  if (s) setup(s);
  else if (!tree.nodes.length) setup({ fen: START_FEN });
  else visit(tree.at);
}

function nav() {
  const b = (text, label, fn) => el("button", { class: "btn small", type: "button", "aria-label": label, title: label, onclick: fn }, text);
  return el("div", "pz-actions",
    b("⏮", t("review.start"), () => visit(0)), b("◀", t("review.prev"), back), b("▶", t("review.next"), forward),
    b("⏭", t("review.end"), end), b(t("analysis.flip"), t("analysis.flip"), flip),
    b(t("analysis.delete"), t("analysis.delete_title"), removeHere),
    iconButton("copy", t("analysis.copy_fen"), { class: "btn small", onclick: (e) => copyFen(e.currentTarget) }),
    iconButton("copy", t("analysis.copy_pgn"), { class: "btn small", onclick: (e) => copyPgn(e.currentTarget) }));
}

// ---------------------------------------------------------------- the tree
const plyOf = (fen) => {
  const [, turn, , , , full] = fen.split(" ");
  return (Math.max(1, Number(full) || 1) - 1) * 2 + (turn === "b" ? 1 : 0);
};

function add(parent, uci, san, fen) {
  const p = tree.nodes[parent];
  const found = p.kids.find((k) => tree.nodes[k].uci === uci);
  if (found != null) return found;
  tree.nodes.push({ uci, san, fen, parent, kids: [], ply: p.ply + 1, pos: null });
  p.kids.push(tree.nodes.length - 1);
  return tree.nodes.length - 1;
}

// A new tree: {text} (a pasted FEN or PGN) or {fen, moves} (another board's line); at = where to stand on its main line.
async function setup(s) {
  let r;
  try {
    r = await api.post("/api/analysis/load", s.text != null ? { text: s.text } : { fen: s.fen || START_FEN, moves: s.moves || [] });
  } catch (e) {
    toast(e.message || String(e), true);
    return;
  }
  if (!board) return;
  tree.nodes = [{ uci: null, san: null, fen: r.fen, parent: -1, kids: [], ply: plyOf(r.fen), pos: null }];
  const map = [0];
  for (const m of r.nodes) map.push(add(map[m.parent], m.uci, m.san, m.fen));
  tree.flip = s.flip != null ? Boolean(s.flip) : r.fen.split(" ")[1] === "b";
  let i = 0;
  const steps = s.at === "end" ? Infinity : Number(s.at) || 0;
  for (let k = 0; k < steps && tree.nodes[i].kids.length; k++) i = tree.nodes[i].kids[0];
  if (r.cut) toast(t("analysis.cut"), true);
  visit(i);
}

async function visit(i, animate = false) {
  if (!board || !tree.nodes[i]) return;
  tree.at = i;
  const node = tree.nodes[i], mine = ++token;
  clearTimeout(timer);
  drawMoves();
  const tc = scopeOf(ctx);
  if (!node.pos || node.pos.tc !== tc) {
    try {
      node.pos = { ...(await api.post("/api/analysis/pos", { fen: node.fen, tc })), tc };
    } catch (e) {
      if (mine === token && ui) ui.say.textContent = e.message || String(e);
      return;
    }
    if (mine !== token || !board) return;
  }
  show(node, animate);
  timer = setTimeout(() => think(mine), WAIT_MS);
}

async function play(uci) {
  const node = tree.nodes[tree.at];
  const kid = node.kids.find((k) => tree.nodes[k].uci === uci);
  if (kid != null) return visit(kid, true);
  const mine = ++token, tc = scopeOf(ctx);
  board.disable();
  let r;
  try {
    r = await api.post("/api/analysis/pos", { fen: node.fen, uci, tc });
  } catch (e) {
    toast(e.message || String(e), true);
    if (mine === token) visit(tree.at);
    return;
  }
  if (mine !== token || !board) return;
  const i = add(tree.at, uci, r.san, r.fen);
  tree.nodes[i].pos = { ...r, tc };
  visit(i, true);
}

// A line of Stockfish's, up to the move clicked, goes into the tree.
function addLine(moves) {
  let i = tree.at;
  for (const [uci, san, fen] of moves) i = add(i, uci, san, fen);
  visit(i, moves.length === 1);
}

function back() {
  const p = tree.nodes[tree.at].parent;
  if (p >= 0) visit(p);
}

function forward() {
  const k = tree.nodes[tree.at].kids[0];
  if (k != null) visit(k, true);
}

function end() {
  let i = tree.at;
  while (tree.nodes[i].kids.length) i = tree.nodes[i].kids[0];
  visit(i);
}

function flip() {
  tree.flip = !tree.flip;
  visit(tree.at);
}

// Delete the move on the board and everything after it.
function removeHere() {
  if (tree.at === 0) return;
  const gone = new Set([tree.at]);
  for (let i = tree.at + 1; i < tree.nodes.length; i++) if (gone.has(tree.nodes[i].parent)) gone.add(i);
  const parent = tree.nodes[tree.at].parent, map = new Map(), kept = [];
  tree.nodes.forEach((node, i) => { if (!gone.has(i)) { map.set(i, kept.length); kept.push(node); } });
  for (const node of kept) {
    node.parent = node.parent >= 0 ? map.get(node.parent) : -1;
    node.kids = node.kids.filter((k) => !gone.has(k)).map((k) => map.get(k));
  }
  tree.nodes = kept;
  visit(map.get(parent));
}

async function copy(text, done, button = null) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
    if (button) swapIcon(button, "check");  // the copy icon turns into a check for a moment
  } catch (e) {
    toast(e.message || String(e), true);
  }
}

function copyFen(button) {
  copy(tree.nodes[tree.at].fen, t("analysis.copied_fen"), button);
}

async function copyPgn(button) {
  try {
    const r = await api.post("/api/analysis/pgn", { fen: tree.nodes[0].fen, nodes: tree.nodes.slice(1).map((m) => [m.uci, m.parent]) });
    copy(r.pgn, t("analysis.copied_pgn"), button);
  } catch (e) {
    toast(e.message || String(e), true);
  }
}

// ---------------------------------------------------------------- drawing
const side = (turn) => t("puzzles." + turn);

function moveLabel(ply, san, number) {
  if (ply % 2 === 1) return `${Math.ceil(ply / 2)}. ${san}`;
  return number ? `${ply / 2}... ${san}` : san;
}

function show(node, animate) {
  const p = node.pos;
  board.setFlip(tree.flip);
  board.set({ fen: p.board, last: node.uci, check: p.check, arrows: [] }, { animate });
  if (p.over) board.disable();
  else board.enable(p.legal.map(([u]) => u), play);
  ui.bar.classList.toggle("flip", tree.flip);
  const reason = p.over ? (has("review.ends." + p.over.reason) ? t("review.ends." + p.over.reason) : p.over.reason) : "";
  ui.say.replaceChildren(p.over ? t("analysis.ended", { result: p.over.result, reason }) : t("analysis.to_move", { side: side(p.turn) }));
  drawLines(null, node);
  drawTb(p);
  drawEx(p);
}

function drawMoves() {
  const out = [el("button", { class: "an-mv" + (tree.at === 0 ? " on" : ""), type: "button", onclick: () => visit(0) }, t("explorer.start"))];
  const line = (first, into, number) => {
    let i = first;
    while (i != null) {
      const node = tree.nodes[i], at = i;
      into.push(el("button", { class: "an-mv" + (i === tree.at ? " on" : ""), type: "button", onclick: () => visit(at) },
        moveLabel(node.ply, node.san, number)));
      number = false;
      const parent = tree.nodes[node.parent];
      if (parent.kids[0] === i && parent.kids.length > 1) {
        for (const k of parent.kids.slice(1)) {
          const branch = [];
          line(k, branch, true);
          into.push(el("span", "an-var", "(", ...branch, ")"));
        }
        number = true;
      }
      i = node.kids.length ? node.kids[0] : null;
    }
  };
  if (tree.nodes[0].kids.length) line(tree.nodes[0].kids[0], out, true);
  else out.push(el("span", "an-none", t("analysis.no_moves")));
  ui.moves.replaceChildren(el("div", { class: "an-tree", dir: "ltr" }, ...out));
  const on = ui.moves.querySelector(".an-mv.on");
  if (on) on.scrollIntoView({ block: "nearest" });
}

// The number from White's side: +1.3, -0.4, #3 (White mates in 3), #-2.
function evalText(line) {
  if (line.mate != null) return `#${line.mate}`;
  const text = (line.cp / 100).toFixed(1);
  return Number(text) === 0 ? "0.0" : `${line.cp > 0 ? "+" : ""}${text}`;
}

function setBar(line) {
  const win = line ? line.win : 50;
  ui.fill.style.height = `${win}%`;
  ui.score.textContent = line ? evalText(line) : "";
  const whiteEnd = tree.flip ? "top" : "bottom", ahead = win >= 50 ? whiteEnd : whiteEnd === "top" ? "bottom" : "top";
  ui.score.className = "an-score " + (win >= 50 ? "w" : "b");
  ui.score.style.top = ahead === "top" ? "4px" : "";
  ui.score.style.bottom = ahead === "bottom" ? "4px" : "";
  ui.bar.setAttribute("aria-label", t("analysis.bar", { white: pct(win / 100) }));
  ui.bar.title = t("analysis.bar", { white: pct(win / 100) });
}

// Stockfish's best move as an arrow (not while a piece is being dragged: the board would drop it).
function setArrow(uci) {
  const want = uci ? [{ from: uci.slice(0, 2), to: uci.slice(2, 4) }] : [];
  if (JSON.stringify(board.state.arrows || []) === JSON.stringify(want) || board.promo || board.box.querySelector(".drag")) return;
  board.state.arrows = want;
  board.draw();
}

function drawLines(r, node) {
  if (!ui) return;
  const over = node && node.pos && node.pos.over;
  if (!tree.engine || over || !r || !r.lines.length) {
    ui.lines.replaceChildren(el("p", "pz-note" + (tree.engine && !over ? " busy-text" : ""), t(!tree.engine ? "analysis.engine_off" : over ? "analysis.no_lines" : "analysis.thinking")));
    ui.meta.textContent = "";
    setBar(null);
    if (board) setArrow(null);
    return;
  }
  setBar(r.lines[0]);
  setArrow(r.lines[0].moves[0][0]);
  ui.meta.textContent = t(r.done ? "analysis.depth_done" : "analysis.depth", { depth: r.depth, secs: r.secs });
  ui.lines.replaceChildren(...r.lines.map((line) => el("div", "an-line",
    el("span", "chip an-eval", evalText(line)),
    el("span", { class: "an-pv", dir: "ltr" }, ...line.moves.map(([, san], k) => {
      // on press, not on click: the lines are redrawn while Stockfish thinks, and a click needs the same button twice
      const pick = () => addLine(line.moves.slice(0, k + 1));
      return el("button", { class: "an-pvm", type: "button", onpointerdown: (e) => { if (e.button === 0) pick(); },
        onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } } },
        moveLabel(node.ply + k + 1, san, k === 0));
    })))));
}

async function think(mine) {
  if (mine !== token || !board) return;
  const node = tree.nodes[tree.at];
  if (!tree.engine || (node.pos && node.pos.over)) {
    api.post("/api/analysis/stop").catch(() => {});
    drawLines(null, node);
    return;
  }
  drawLines(null, node);
  let id;
  try {
    ({ id } = await api.post("/api/analysis/engine", { fen: node.fen }));
  } catch (e) {
    if (mine === token && ui) ui.lines.replaceChildren(el("p", "pz-note", e.message || String(e)));
    return;
  }
  while (mine === token && board) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    if (mine !== token || !board || !tree.engine) return;
    let r;
    try {
      r = await api.get("/api/analysis/engine?id=" + id);
    } catch (e) {
      return;
    }
    if (mine !== token || !board || r.gone) return;
    drawLines(r, node);
    if (r.done) return;
  }
}

function drawTb(p) {
  if (!p.tb) { ui.tb.replaceChildren(); return; }
  const head = el("h3", null, t("analysis.tb_title"), " ", helpButton("tablebase"));
  if (!p.tb.ready) { ui.tb.replaceChildren(head, el("p", "pz-note", t("analysis.tb_missing"))); return; }
  const cls = { win: "good", loss: "bad", draw: "" };
  ui.tb.replaceChildren(head,
    el("p", null, t("analysis.tb_result", { side: side(p.turn), result: t("eg.results." + p.tb.result) })),
    el("p", "pz-meta", t("analysis.tb_moves")),
    el("div", { class: "chips", dir: "ltr" }, ...p.tb.moves.map(([uci, san, res]) =>
      el("button", { class: "chip " + (cls[res] || ""), type: "button", onclick: () => play(uci) }, `${san} · ${t("eg.results." + res)}`))));
}

function drawEx(p) {
  const src = p.explorer || {}, white = p.turn === "white";
  const range = (key) => (p.windows && p.windows[key] ? p.windows[key].join("-") : "");
  const rows = new Map();
  const put = (source, key) => (source ? source.moves : []).forEach(([uci, san, games, w, d]) => {
    const row = rows.get(uci) || { uci, san };
    row[key] = { games, w, d, share: games / source.games };
    rows.set(uci, row);
  });
  put(src.me, "me");
  put(src.strong, "strong");
  put(src.level, "level");
  put(src.target, "target");
  const head = el("h3", null, t("analysis.ex_title"));
  if (!rows.size) {
    ui.ex.replaceChildren(head, el("p", "pz-note", p.ready ? t("analysis.ex_none") : t("explorer.not_ready")));
    return;
  }
  const g = (row, key) => (row[key] || {}).games || 0;
  const sorted = [...rows.values()].sort((a, b) => g(b, "me") - g(a, "me") || g(b, "strong") - g(a, "strong")
    || g(b, "level") - g(a, "level") || g(b, "target") - g(a, "target")).slice(0, ROWS);
  const cell = (x, total) => (x ? el("td", "r ex-share", el("span", "ex-bar", el("i", { style: `width:${Math.max(3, Math.round(x.share * 100))}%` })),
    el("span", null, pct(x.share)), el("span", "ex-n", ` (${n(x.games)})`)) : el("td", "r ex-n", total >= 10 ? t("explorer.never") : "–"));
  const score = (m) => { const s = (m.w + m.d / 2) / m.games; return white ? s : 1 - s; };
  const total = (key) => (src[key] ? src[key].games : 0);
  const th = (label, help, vars) => el("th", "r", label, " ", helpButton(help, vars));
  const table = el("table", "data ex-table",
    el("thead", null, el("tr", null, el("th", null, t("explorer.cols.move")), th(t("explorer.cols.you"), "ex_you"),
      th(t("explorer.cols.strong"), "ex_strong"), th(range("level") || t("analysis.level"), "ex_level", { range: range("level") }),
      th(range("target") || t("explorer.cols.target"), "ex_target", { range: range("target") }))),
    el("tbody", null, ...sorted.map((row) => {
      const m = row.me;
      const tr = el("tr", { class: "ex-row" + (m ? " mine" : ""), tabindex: "0", title: t("explorer.play_it", { san: row.san }) },
        el("td", null, el("b", null, row.san)),
        m ? el("td", "r", el("b", null, n(m.games)), el("span", "ex-n", ` · ${pct(score(m))}`)) : el("td", "r ex-n", "–"),
        cell(row.strong, total("strong")), cell(row.level, total("level")), cell(row.target, total("target")));
      tr.addEventListener("click", () => play(row.uci));
      tr.addEventListener("keydown", (event) => { if (event.key === "Enter") play(row.uci); });
      return tr;
    })));
  ui.ex.replaceChildren(head, el("div", "table-wrap", table));
}
