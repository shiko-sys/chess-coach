// Review > Plans (trainer step 30, phase 10): for my main openings, the pawn structures I reach most after the opening
// (the pawns on the c, d and e files after move 10), the plans 2200+ players follow from the same pawns (their pawn
// breaks and piece routes in the Lichess Elite Database, checked by Stockfish), model games, and a quiz "what's the plan
// here?" from my own games (chess_coach/plans.py; the logic in ../plans.js). Facts only, no theory text. Works on the
// phone too: the update computed every verdict.

import { PHONE } from "../api.js";
import { el, fixed, helpButton, n, pct, seg } from "../dom.js";
import { openingAr, t } from "../i18n.js";
import { Board } from "../board.js";
import { play as playSound } from "../sound.js";
import * as AN from "./analysis.js";
import { sharedTrainer } from "./today.js";
import { XP } from "../cat.js";
import { judge, planArrows, positions, quizOrder, withPiece } from "../plans.js";

let ctx = null;
let box = null;
let pick = 0;        // the opening shown
let boards = [];     // the boards on the page (destroyed when it's left)
let quiz = null;     // {data, opening, items, at, answer, right, done, board, panel} while the quiz runs
let view = null;     // {data, opening, struct, game, fens, at, board, panel} while a model game is shown

export function leave() {
  for (const b of boards) b.destroy();
  boards = [];
}

const data = () => ctx.data.plans;
const name = (o) => openingAr(o.family) || o.family;
const colorName = (color) => t("puzzles." + color);
const label = (ply, san) => `${Math.floor(ply / 2) + 1}${ply % 2 ? "..." : "."} ${san}`;

function newBoard(parent) {
  const b = new Board(parent);
  boards.push(b);
  return b;
}

// A card in Review > Openings (laptop and phone).
export function teaser(context) {
  const d = context.data && context.data.plans;
  if (!d || !(d.openings || []).length) return null;
  return el("article", "card pl-teaser", el("div", "card-head", el("div", null, el("h2", null, t("plans.title")),
    el("p", "sub", t("plans.teaser"))), el("button", { class: "btn", type: "button", onclick: () => context.go("review", "plans") }, t("plans.open"))));
}

export function draw(container, context) {
  ctx = context;
  box = container;
  leave();
  const d = data();
  if (!d || !(d.openings || []).length) {
    box.replaceChildren(el("div", "card empty-state", el("h2", null, t("plans.none_title")), el("p", null, t("plans.none"))));
    return;
  }
  pick = Math.min(pick, d.openings.length - 1);
  if (ctx.planQuiz) {  // trainer step 31: Today's 20 minutes starts the quiz
    ctx.planQuiz = false;
    return startQuiz(true);
  }
  if (quiz && quiz.data === d) return drawQuiz();
  if (view && view.data === d) return drawGame();
  drawList();
}

// ---------------------------------------------------------------- the structures of one opening
function drawList() {
  leave();
  quiz = view = null;
  const d = data(), o = d.openings[pick];
  const head = el("article", "card pl-head",
    el("p", null, t("plans.intro", { move: d.rules.ply / 2 }), " ", helpButton("plans_struct")),
    d.openings.length > 1 ? seg(d.openings.map((x, i) => [i, `${name(x)} · ${colorName(x.color)}`]), pick, (i) => { pick = i; drawList(); }) : null,
    el("div", "pl-start",
      el("button", { class: "btn primary", type: "button", disabled: !o.quiz.length, onclick: startQuiz }, t("plans.quiz_start", { n: o.quiz.length })),
      helpButton("plans_quiz", { cost: d.rules.cost, margin: d.rules.margin })),
    o.quiz.length ? null : el("p", "fine", t("plans.quiz_wait")));
  const cards = o.structs.map((s) => structCard(o, s));
  box.replaceChildren(head, ...cards, d.pending ? el("p", "fine", t("plans.pending", { n: n(d.pending) })) : "");
}

function structCard(o, s) {
  const boardBox = el("div", "pz-board pl-board");
  const board = newBoard(boardBox);
  board.setFlip(o.color === "black");
  const mineSide = o.color === "white" ? "w" : "b";
  let on = 0;
  const showPlan = (list, i) => {
    const p = list[i];
    if (!p) return board.set({ fen: s.pawns });
    const letter = p.side === "w" ? p.piece.toUpperCase() : p.piece.toLowerCase();
    board.set({ fen: withPiece(s.pawns, p.moves[0][0], letter), arrows: planArrows(p, 0, p.side === mineSide ? "" : "bad") });
  };
  const mine = planTable(s.plans, true, (i) => { on = i; showPlan(s.plans, i); mark(mine, i); mark(his, -1); });
  const his = planTable(s.his, false, (i) => { showPlan(s.his, i); mark(his, i); mark(mine, -1); });
  mark(mine, on);
  showPlan(s.plans, on);
  const better = s.score >= s.elite_score;
  const more = el("div", { class: "pl-more", hidden: true },
    el("h3", null, t("plans.his_plans", { color: colorName(o.color === "white" ? "black" : "white") })),
    s.his.length ? his : el("p", "fine", t("plans.his_none")),
    el("h3", null, t("plans.models"), " ", helpButton("plans_models")),
    s.models.length ? el("ul", "pl-models", ...s.models.map((g) => modelRow(o, s, g))) : el("p", "fine", t("plans.models_none")));
  const toggle = el("button", { class: "link", type: "button", onclick: () => {
    more.hidden = !more.hidden;
    toggle.textContent = more.hidden ? t("plans.more") : t("plans.less");
  } }, t("plans.more"));
  return el("article", "card pl-struct",
    el("div", "card-head", el("div", null,
      el("h2", null, t("plans.struct_title", { share: pct(s.share), opening: name(o) })),
      el("p", "sub", el("span", "pl-key", s.key), " · ", t("plans.struct_sub", { n: n(s.games), elite: n(s.elite) }), " ", helpButton("plans_elite"))),
      el("span", "chip " + (better ? "good" : "warn"), t(better ? "plans.score_good" : "plans.score_bad"))),
    el("div", "pl-struct-body", boardBox, el("div", null,
      el("h3", null, t("plans.your_plans", { color: colorName(o.color) })), mine,
      el("p", "pz-meta", t("plans.score", { mine: pct(s.score), color: colorName(o.color), elite: pct(s.elite_score) }), " ",
        helpButton("plans_score")),
      toggle, more)));

  function mark(table, i) {
    table.querySelectorAll("tbody tr").forEach((tr, k) => tr.classList.toggle("on", k === i));
  }
}

function planTable(plans, mine, onPick) {
  const verdict = (sf) => (!sf ? el("span", "fine", t("plans.unchecked"))
    : el("span", "chip " + (sf.verdict === "holds" ? "good" : "warn"), sf.verdict === "holds" ? t("plans.holds") : t("plans.costs", { n: fixed(sf.cost) })));
  const you = (p) => {
    if (p.mine == null) return "–";
    if (!mine) return pct(p.mine);
    if (p.mine >= 0.8 * p.share) return el("span", { class: "chip good", title: t("plans.strong_plan") }, pct(p.mine));
    if (p.mine < 0.5 * p.share) return el("span", { class: "chip warn", title: t("plans.weak_plan") }, pct(p.mine));
    return pct(p.mine);
  };
  const head = el("tr", null, el("th", null, t("plans.cols.plan")),
    el("th", "r", t("plans.cols.elite"), " ", helpButton("plans_share")),
    el("th", "r", t("plans.cols.move"), " ", helpButton("plans_move")),
    el("th", "r", t("plans.cols.sf"), " ", helpButton("plans_sf", { n: data().rules.samples, margin: data().rules.margin })),
    el("th", "r", t(mine ? "plans.cols.you" : "plans.cols.opp"), " ", helpButton(mine ? "plans_you" : "plans_opp")));
  const rows = plans.map((p, i) => el("tr", { class: "clickable", onclick: () => onPick(i) },
    el("td", null, el("b", { dir: "ltr" }, p.name), el("span", "pl-kind", t("plans.kind." + p.kind))),
    el("td", "r", `${pct(p.share)} (${n(p.games)})`), el("td", "r", String(p.move)), el("td", "r", verdict(p.sf)), el("td", "r", you(p))));
  return el("div", "table-wrap", el("table", "data pl-plans", el("thead", null, head), el("tbody", null, ...rows)));
}

function modelRow(o, s, g) {
  const moves = Math.ceil(g.moves.length / 2);
  return el("li", null, el("span", null, t("plans.model_row", { white: g.white, black: g.black, result: g.result, moves: n(moves) }),
    " · ", el("bdi", "fine", g.opening || "")),
  el("button", { class: "btn", type: "button", onclick: () => watch(o, s, g) }, t("plans.watch")));
}

// ---------------------------------------------------------------- the quiz: "what's the plan here?"
async function startQuiz(auto = false) {
  const d = data();
  let ao = [];
  try { ao = (await sharedTrainer(ctx)).state.ao || []; } catch (error) { ao = []; }
  if (auto) {  // the opening with the most positions never answered (step 31)
    const seen = new Set(ao.map((a) => a[1]));
    const counts = d.openings.map((x, i) => [(x.quiz || []).length ? (x.quiz || []).filter((q) => !seen.has(q.id)).length : -1, i]);
    const best = counts.sort((a, b) => b[0] - a[0])[0];
    if (best && best[0] >= 0) pick = best[1];
  }
  const o = d.openings[pick];
  quiz = { data: d, opening: o, items: quizOrder(o.quiz, ao), at: 0, answer: null, right: 0, done: 0 };
  drawQuiz();
  window.scrollTo(0, 0);
}

const current = () => quiz.items[quiz.at % quiz.items.length];

function drawQuiz() {
  leave();
  const boardBox = el("div", "pz-board"), panel = el("div", "card pz-panel");
  box.replaceChildren(el("div", "pz-layout", boardBox, panel));
  quiz.board = newBoard(boardBox);
  quiz.panel = panel;
  showQuiz();
}

function showQuiz() {
  const q = quiz, p = current();
  q.board.setFlip(p.color === "black");
  if (q.answer) {
    q.board.disable();
    q.board.set(answerState(p, q.answer));
  } else {
    q.board.set({ fen: p.board, last: p.last });
    q.board.enable(p.legal.map(([u]) => u), (uci) => answer(uci));
  }
  q.panel.replaceChildren(...(q.answer ? after(p) : before(p)));
}

function before(p) {
  const q = quiz, o = q.opening, s = o.structs[p.struct];
  return [
    el("span", "chip", t("plans.chip")),
    el("p", "pz-prompt", t("plans.prompt")),
    el("p", "pz-turn", t("puzzles.to_move", { color: colorName(p.color), move: p.move })),
    el("p", "pz-note", t("plans.hint")),
    el("p", "pz-meta", t("plans.from_game", { opening: name(o), share: pct(s.share) }), " ", el("span", "pl-key", s.key)),
    el("div", "pz-actions", el("button", { class: "btn", type: "button", onclick: () => answer(null) }, t("plans.show")),
      el("button", { class: "btn", type: "button", onclick: drawList }, t("plans.back"))),
    el("p", "pz-meta", t("plans.count", { at: n(q.at % q.items.length + 1), total: n(q.items.length) })),
  ];
}

function answerState(p, a) {
  const s = quiz.opening.structs[p.struct];
  const arrows = [];
  for (const c of p.cands) if (c[5]) arrows.push(...planArrows(s.plans[c[2]], c[3]));
  const marks = {};
  if (a.uci) {
    const kind = a.right ? "good" : "bad";
    marks[a.uci.slice(0, 2)] = kind;
    marks[a.uci.slice(2, 4)] = kind;
    if (!a.right) arrows.push({ from: a.uci.slice(0, 2), to: a.uci.slice(2, 4), kind: "bad", dashed: true });
  }
  return { fen: p.board, last: a.uci ? null : p.last, arrows, marks };
}

function answer(uci) {
  const q = quiz, p = current();
  const verdict = judge(p, uci);
  q.answer = { uci, ...verdict };
  if (uci) {
    q.done += 1;
    q.right += verdict.right ? 1 : 0;
  }
  playSound(verdict.right ? "end" : "move");
  showQuiz();
  if (uci) {  // like After the opening's: a position's first answer of the day counts for the cat's XP
    const a = q.answer;
    sharedTrainer(ctx).then((tr) => {
      if (!tr.answerOpening(p.id, a.right) || quiz !== q || q.answer !== a) return;
      const line = q.panel.querySelector(".pz-verdict");
      if (line) line.append(" ", el("b", "xp-gain", "+" + (a.right ? XP.opening_right : XP.opening_wrong) + " XP"));
    }).catch(() => {});
  }
}

function after(p) {
  const q = quiz, a = q.answer, s = q.opening.structs[p.struct];
  const ply = 2 * (p.move - 1) + (p.color === "white" ? 0 : 1);
  const plan = (c) => s.plans[c[2]];
  const what = (c) => t(plan(c).kind === "break" ? "plans.break_name" : "plans.route_name", { name: plan(c).name });
  const out = [el("span", "chip", t("plans.chip")),
    el("p", "pz-verdict " + (a.right ? "good" : "bad"), a.uci ? t(a.right ? "plans.right" : "plans.wrong") : t("puzzles.shown"))];
  if (a.uci) {
    const san = label(ply, (p.legal.find(([u]) => u === a.uci) || [a.uci, a.uci])[1]);
    out.push(el("p", null, a.right ? t("plans.good", { move: san, plan: what(a.cand), share: pct(plan(a.cand).share) })
      : a.cand ? t("plans.not_now", { move: san, plan: what(a.cand), cost: fixed(a.cand[4]) })
        : t("plans.not_plan", { move: san })));
  }
  out.push(el("p", "pz-note", el("b", null, t("plans.answers")), " ", helpButton("plans_quiz", { cost: q.data.rules.cost, margin: q.data.rules.margin })));
  out.push(el("ul", "pl-answers", ...p.cands.filter((c) => c[5]).map((c) => el("li", null, el("b", { dir: "ltr" }, label(ply, c[1])), " · ",
    t("plans.answer_row", { plan: what(c), share: pct(plan(c).share), cost: fixed(c[4]) })))));
  const others = p.cands.filter((c) => !c[5]);
  if (others.length) {
    out.push(el("p", "pz-note", t("plans.also", { moves: others.map((c) => `${label(ply, c[1])} (${t("plans.costs", { n: fixed(c[4]) })})`).join(", ") })));
  }
  if (p.played) out.push(el("p", "pz-note", t("plans.yours", { move: label(ply, p.played[1]) })));
  out.push(el("p", "pz-meta", t("plans.quiz_score", { right: n(q.right), done: n(q.done) })));
  out.push(el("div", "pz-actions",
    el("button", { class: "btn primary", type: "button", onclick: nextQuiz }, t("plans.next")),
    el("button", { class: "btn", type: "button", onclick: drawList }, t("plans.back")),
    PHONE ? null : el("button", { class: "btn", type: "button", onclick: () => AN.open(ctx, { text: p.path, at: "end", flip: p.color === "black" }) }, t("analysis.open"))));
  return out;
}

function nextQuiz() {
  quiz.at += 1;
  quiz.answer = null;
  showQuiz();
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- a model game, move by move
function watch(o, s, g) {
  view = { data: data(), opening: o, struct: s, game: g, fens: positions(g.moves.map((m) => m[0])), at: g.start };
  drawGame();
  window.scrollTo(0, 0);
}

function sanText(moves) {
  return moves.map(([, san], i) => (i % 2 ? san : `${i / 2 + 1}. ${san}`)).join(" ");
}

function drawGame() {
  leave();
  const boardBox = el("div", "pz-board"), panel = el("div", "card pz-panel pl-game");
  box.replaceChildren(el("div", "pz-layout", boardBox, panel));
  view.board = newBoard(boardBox);
  view.board.setFlip(view.opening.color === "black");
  view.panel = panel;
  showMove();
}

function goTo(at) {
  view.at = Math.max(0, Math.min(view.game.moves.length, at));
  showMove();
}

function showMove() {
  const v = view, g = v.game, s = v.struct;
  const planAt = (ply) => (g.marks.find(([at]) => at === ply) || [])[1];
  const last = v.at > 0 ? g.moves[v.at - 1][0] : null;
  const marked = v.at > 0 ? planAt(v.at - 1) : undefined;
  const marks = marked != null && last ? { [last.slice(0, 2)]: "good", [last.slice(2, 4)]: "good" } : {};
  v.board.set({ fen: v.fens[v.at], last, marks }, { animate: true });
  const list = el("div", "an-moves pl-moves");
  g.moves.forEach(([, san], i) => {
    if (i < g.start) return;
    const plan = planAt(i);
    list.append(el("button", { class: "an-mv" + (plan != null ? " pl-mark" : "") + (i === v.at - 1 ? " on" : ""), type: "button", dir: "ltr",
      title: plan != null ? t("plans.plan_move", { plan: s.plans[plan].name }) : null, onclick: () => goTo(i + 1) },
    i % 2 === 0 || i === g.start ? label(i, san) : san));
  });
  const now = v.at > 0 ? label(v.at - 1, g.moves[v.at - 1][1]) : "";
  v.panel.replaceChildren(
    el("span", "chip", t("plans.game_chip")),
    el("h3", null, t("plans.model_row", { white: g.white, black: g.black, result: g.result, moves: n(Math.ceil(g.moves.length / 2)) })),
    el("p", "fine", el("bdi", null, g.opening || ""), g.date ? ` · ${g.date}` : ""),
    el("p", "pz-note", t("plans.game_from", { move: Math.floor(g.start / 2) + 1 }), " ", helpButton("plans_models")),
    el("p", null, el("b", { dir: "ltr" }, now), marked != null ? el("span", "chip good pl-plan-chip", t("plans.plan_move", { plan: s.plans[marked].name })) : ""),
    el("div", "pl-nav",
      el("button", { class: "btn", type: "button", "aria-label": t("plans.start"), onclick: () => goTo(g.start) }, "⏮"),
      el("button", { class: "btn", type: "button", "aria-label": t("plans.prev"), onclick: () => goTo(v.at - 1) }, "◀"),
      el("button", { class: "btn primary", type: "button", "aria-label": t("plans.next_move"), onclick: () => goTo(v.at + 1) }, "▶"),
      el("button", { class: "btn", type: "button", "aria-label": t("plans.end"), onclick: () => goTo(g.moves.length) }, "⏭")),
    list,
    el("p", "pz-meta", t("plans.before", { path: sanText(g.moves.slice(0, g.start)) })),
    el("div", "pz-actions", el("button", { class: "btn", type: "button", onclick: drawList }, t("plans.back")),
      PHONE ? null : el("button", { class: "btn", type: "button", onclick: () => AN.open(ctx, { text: sanText(g.moves), at: v.at, flip: view.opening.color === "black" }) }, t("analysis.open"))));
  const on = list.querySelector(".on");
  if (on) on.scrollIntoView({ block: "nearest" });
}
