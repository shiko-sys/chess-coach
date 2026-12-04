// Play > Endgames (trainer step 10): a position of 5 pieces or fewer played against perfect defense; the Syzygy
// tablebase judges every move and plays the other side (app/endgames.py). Two lists: my own endgames (where my move in a
// game changed the result) and the must-know set. A move that changes the result ends the try: the tablebase says
// what it became. A win needs a mate; a draw is held after enough moves (or when the game ends drawn).

import * as api from "../api.js";
import { el, fmtDate, helpButton, n, toast } from "../dom.js";
import { t } from "../i18n.js";
import { Board } from "../board.js";
import * as AN from "./analysis.js";
import { play as playSound } from "../sound.js";

let ctx = null;
let board = null;
let host = null;      // the panel
let switcher = null;  // Play's view switch, shown above the lists
let prog = null;      // endgame_progress.json: { v: 1, p: { id: { tries, ok, last } } }
let G = null;         // the try on the board

export function leave() {
  if (board) board.destroy();
  board = null;
}

const placement = (fen) => fen.split(" ")[0];
const data = () => ctx.data && ctx.data.endgames;
const mine = () => (ctx.data && ctx.data.puzzles && ctx.data.puzzles.endgame) || [];

export async function render(main, context, views) {
  ctx = context;
  leave();
  switcher = views;
  const boardBox = el("div", "play-board");
  host = el("div", "play-panel");
  main.append(el("div", "play-layout", boardBox, host));
  board = new Board(boardBox);
  if (!data()) {
    host.append(switcher, el("div", "card empty-state", el("h2", null, t("eg.none_title")), el("p", null, t("eg.none"))));
    return;
  }
  if (!prog) prog = await api.get("/api/endgame/progress").catch(() => ({ v: 1, p: {} }));
  if (G && !G.done) draw(); else showList();
}

function mark(id) {
  const p = prog.p[id];
  return p ? el("span", "chip " + (p.ok ? "good" : ""), p.ok ? t("eg.done_mark") : t("eg.tries", { n: n(p.tries) })) : null;
}

function showList() {
  G = null;
  board.set({ fen: "8/8/8/8/8/8/8/8" });
  board.disable();
  const row = (item, title, sub) => el("button", { type: "button", class: "opponent", onclick: () => start(item) },
    el("b", null, title, " ", mark(item.id)), el("span", null, sub));
  const own = mine();
  const ownCard = el("div", "card play-setup", el("div", "card-head", el("h2", null, t("eg.mine")), helpButton("tablebase")),
    el("p", "fine", t("eg.mine_sub")),
    ...(own.length ? own.slice(0, 40).map((p) => row(p, `${p.material} · ${t("eg.results." + p.tb.goal)} → ${t("eg.results." + p.tb.after)}`,
      t("eg.game_line", { date: fmtDate(p.date), opponent: p.opponent, tc: p.time_class })))
      : [el("p", "fine", t("eg.mine_none"))]));
  const mustCard = el("div", "card play-setup", el("h2", null, t("eg.must")),
    ...data().must.map((m) => row(m, t("eg.must_names." + m.key), `${m.material} · ${t("eg.goal." + m.goal)}`)));
  host.replaceChildren(switcher, ownCard, mustCard);
}

async function start(item) {
  const fen = item.fen;
  try {
    const s = await api.post("/api/endgame/start", { fen });
    G = { item, fen: s.fen, goal: item.tb ? item.tb.goal : item.goal, color: item.color || (fen.split(" ")[1] === "w" ? "white" : "black"),
      legal: s.legal, moves: [], mine: 0, busy: false, done: null, last: null, arrow: null, note: null };
    draw();
  } catch (error) {
    toast(error.message, true);
  }
}

function title() {
  const item = G.item;
  return item.key ? t("eg.must_names." + item.key) : `${item.material} · ${fmtDate(item.date)}`;
}

function draw() {
  board.setFlip(G.color === "black");
  const state = { fen: placement(G.fen), last: G.last, arrows: G.arrow ? [G.arrow] : [] };
  board.set(state, { animate: true });
  if (!G.done && !G.busy) board.enable(G.legal.map(([u]) => u), onMove);
  else board.disable();
  const rules = data().rules;
  const line = G.moves.map((m) => m.san).join(" ");
  const status = G.done
    ? el("p", "pz-verdict " + (G.done.ok ? "good" : "bad"), G.done.ok ? t("eg.right") : t("eg.wrong"))
    : el("p", "pz-prompt", t("eg.goal." + G.goal) + " · " + t("eg.your_turn", { color: t("puzzles." + G.color).toLowerCase() }));
  const out = [el("span", "chip", title()), status];
  if (G.done) out.push(el("p", null, G.done.text));
  else if (G.note) out.push(el("p", "pz-note", G.note));
  if (!G.done && G.goal === "draw") out.push(el("p", "fine", t("eg.draw_count", { n: n(G.mine), of: n(rules.draw_moves) })));
  if (line) out.push(el("p", "play-moves", line));
  const buttons = el("div", "pz-actions");
  if (!G.done) buttons.append(el("button", { class: "btn", type: "button", onclick: showBest, disabled: G.busy || null }, t("eg.best")));
  buttons.append(el("button", { class: "btn" + (G.done ? " primary" : ""), type: "button", onclick: () => start(G.item) }, t("eg.start")),
    el("button", { class: "btn", type: "button", onclick: () => AN.open(ctx, { fen: G.fen, flip: G.color === "black" }) }, t("analysis.open")),
    el("button", { class: "btn ghost", type: "button", onclick: showList }, t("eg.back")));
  out.push(buttons, el("p", "fine", t("eg.judge"), " ", helpButton("tablebase")));
  host.replaceChildren(el("div", "card play-game", ...out));
}

async function showBest() {
  try {
    const best = await api.post("/api/endgame/best", { fen: G.fen });
    G.arrow = { from: best.uci.slice(0, 2), to: best.uci.slice(2, 4), kind: "", dashed: false };
    G.note = t("eg.best_is", { move: best.san });
    G.usedHelp = true;
    draw();
  } catch (error) {
    toast(error.message, true);
  }
}

async function onMove(uci) {
  if (G.busy) return;
  G.busy = true;
  G.arrow = null;
  G.note = null;
  board.disable();
  const rules = data().rules;
  try {
    const r = await api.post("/api/endgame/move", { fen: G.fen, uci });
    G.moves.push({ san: r.san, who: "you" });
    G.mine += 1;
    G.fen = r.fen;
    G.legal = r.legal;
    G.last = r.reply ? r.reply.uci : uci;
    if (r.reply) G.moves.push({ san: r.reply.san, who: "tb" });
    const res = (k) => t("eg.results." + k);
    if (!r.kept) {
      finish(false, t("eg.changed", { move: r.san, from: res(r.before), to: res(r.after) }));
    } else if (r.over) {
      const decisive = r.over.result !== "1/2-1/2";
      finish(G.goal === "win" ? decisive : !decisive || r.over.result !== (G.color === "white" ? "0-1" : "1-0"),
        G.goal === "win" ? t("eg.won") : t("eg.drawn"));
    } else if (G.goal === "draw" && G.mine >= rules.draw_moves) {
      finish(true, t("eg.held", { n: n(G.mine) }));
    } else if (G.goal === "win" && G.mine >= rules.win_moves) {
      finish(false, t("eg.too_slow", { n: n(G.mine) }));
    } else {
      G.note = t("eg.kept", { move: r.san, result: res(r.after) });
    }
    playSound(G.done ? (G.done.ok ? "end" : "move") : "move");
  } catch (error) {
    toast(error.message, true);
  }
  G.busy = false;
  draw();
}

function finish(ok, text) {
  G.done = { ok: ok && !G.usedHelp, text: text + (ok && G.usedHelp ? " " + t("eg.with_help") : "") };
  const id = G.item.id;
  const p = prog.p[id] || { tries: 0, ok: false, last: null };
  p.tries += 1;
  p.ok = p.ok || G.done.ok;
  p.last = new Date().toISOString().slice(0, 10);
  prog.p[id] = p;
  api.post("/api/endgame/progress", prog).catch(() => {});
}
