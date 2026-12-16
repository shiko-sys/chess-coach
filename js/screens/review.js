// Review: your games and what they say. My games (every game, move by move, with its verdicts and Stockfish's move),
// Mistakes, Openings, Best moves and Habits (the old report's sections, the same numbers, js/report.js).
// Trainer step 7: "Review my last game" (this month's games, Stockfish on the new ones, then the newest game at its first
// key moment), the key moments of a game, "Try again" at a mistake and "Why is this a mistake?" (app/review_tools.py).
// Phase 12, step 40: above a lost game, three questions that end in its lesson (screens/loss.js).

import { face, laptopXp, xpInfo } from "../cat.js";
import { look } from "../look.js";
import * as api from "../api.js";
import { el, fmtDate, fmtTime, helpButton, n, openingNode, seg, svgEl, toast } from "../dom.js";
import { has, t } from "../i18n.js";
import { whyText } from "../why.js";
import { lessonBox, reviewLesson } from "../lesson.js";
import * as FIT from "./fit.js";
import * as AN from "./analysis.js";
import * as AO from "./after_opening.js";
import * as EX from "./explorer.js";
import * as REP from "./repertoire.js";
import * as GU from "./guess.js";
import * as SC from "./scout.js";
import * as PL from "./plans.js";
import { Board } from "../board.js";
import { scopeOf, scopeSwitch, showSections, subnav } from "../sections.js";
import { markToday } from "../daily.js";
import { markReviewed } from "../session.js";
import { lossQuestions } from "../learn.js";
import { lossCard } from "./loss.js";

// How a game ended ("timeout"), in the app's language; chess.com's own word when there is no text for it.
const endWord = (end) => (!end ? "" : has("review.ends." + end) ? t("review.ends." + end) : end);

const SUBS = api.PHONE ? ["mistakes", "openings", "after", "plans", "best", "habits"] : ["games", "mistakes", "openings", "after", "plans", "guess", "scout", "best", "habits", "analysis"];
const SECTIONS = {
  mistakes: [["mistakes"], ["renderAccuracy", "renderPhases", "renderClock", "renderMotifs"]],
  openings: [["openings"], ["renderOpenings", "renderDrops"]],
  best: [["best_stats", "best_reel", "best_missed"], ["renderBest", "renderReel", "renderMissed"]],
  habits: [["endings", "habits"], ["renderEndings", "renderEnds", "renderHours", "renderTilt", "renderRatingDiff"]],
};

let ctx = null;
let board = null;
let keyHandler = null;
const list = { games: [], total: 0, result: "", tc: null };
let open = null;   // the game in the viewer
let at = 0;        // how many of its moves are on the board

export function leave() {
  AN.leave();
  GU.leave();
  SC.leave();
  AO.leave();
  PL.leave();
  EX.leave();
  if (board) board.destroy();
  board = null;
  if (keyHandler) document.removeEventListener("keydown", keyHandler);
  keyHandler = null;
}

export async function render(main, context, sub) {
  ctx = context;
  if (!ctx.data) {
    main.append(el("header", "top", el("div", null, el("h1", null, t("nav.review")))),
      el("div", "card empty-state", el("h2", null, t("app.not_ready")), el("p", null, t("app.not_ready_text"))));
    return;
  }
  const page = SUBS.includes(sub) ? sub : SUBS[0];
  const tabs = subnav(t("nav.review"), SUBS, ["games", "mistakes", "openings", "analysis"], page, (id) => t("review.tabs." + id),
    (id) => { open = null; ctx.go("review", id); });
  const content = el("div");
  const right = el("div", "top-right");
  main.append(el("header", "top", el("div", null, el("p", "kicker", t("review.kicker")), el("h1", null, t("review.titles." + page))), right),
    tabs, content);
  ctx.redraw = () => render(Object.assign(main, { innerHTML: "" }), ctx, page);
  if (page === "games") {
    if (ctx.openGame) {  // trainer step 31: another screen opens one game at a move (My skills' example games)
      open = { id: ctx.openGame.id, at: ctx.openGame.ply };
      ctx.openGame = null;
    }
    right.append(scopeSwitch(ctx, () => { list.games = []; open = null; drawGames(content); }));
    return drawGames(content);
  }
  if (page === "after") return AO.draw(content, ctx);  // trainer step 9: its own data, no time-class switch
  if (page === "plans") return PL.draw(content, ctx);  // trainer step 30: plans in my structures (laptop and phone)
  if (page === "guess") return GU.draw(content, ctx);  // extras step 26: guess the move in strong games (laptop)
  if (page === "scout") return SC.draw(content, ctx);  // extras step 27: get ready for an opponent (laptop)
  if (page === "analysis") {  // trainer step 23: the switch picks my games for the explorer's "You"
    right.append(scopeSwitch(ctx, () => AN.refresh()));
    return AN.draw(content, ctx);
  }
  let sections = content;
  if (page === "openings" && !api.PHONE) {  // trainer steps 19-20: the opening explorer and my repertoire (laptop only)
    const explorer = el("div"), repertoire = el("div"), fit = el("div");
    sections = el("div");
    const guess = GU.teaser(ctx);  // extras step 26: strong games in my openings
    const plans = PL.teaser(ctx);  // trainer step 30: plans in the structures I reach
    content.append(fit, explorer, repertoire, ...(plans ? [plans] : []), ...(guess ? [guess] : []), sections);
    EX.draw(explorer, ctx);
    REP.draw(repertoire, ctx, EX.show);
    FIT.draw(fit, ctx, EX.show);  // phase 11 step 35: openings that fit me, first
  } else if (page === "openings") {  // the phone: openings that fit me and the plans card above the numbers
    const plans = PL.teaser(ctx), fit = el("div");
    FIT.draw(fit, ctx, null);
    sections = el("div");
    content.append(fit, ...(plans ? [plans] : []), sections);
  }
  right.append(scopeSwitch(ctx, () => { EX.refresh(); drawSections(sections, page); }));
  await drawSections(sections, page);
}

async function drawSections(box, page) {
  const [keys, renders] = SECTIONS[page];
  await showSections(box, ctx, keys, renders);
}

// ---------------------------------------------------------------- My games: the list
async function drawGames(box) {
  leave();
  if (open) return drawGame(box);
  const scope = scopeOf(ctx);
  const tc = scope === "all" ? null : scope;
  if (list.tc !== tc) { list.games = []; list.tc = tc; }
  const results = seg([["", t("review.all_results")], ["win", t("review.results.win")], ["loss", t("review.results.loss")], ["draw", t("review.results.draw")]],
    list.result, (value) => { list.result = value; list.games = []; drawGames(box); });
  const tableBox = el("div", "table-wrap");
  const more = el("button", { class: "btn", type: "button" }, t("review.more"));
  const count = el("span", "note");
  const last = api.PHONE ? null : el("button", { class: "btn primary small", type: "button", onclick: () => reviewLast(box, last) },
    t("review.last.button"));
  box.replaceChildren(el("div", "card", el("div", "games-head", results, last ? el("span", null, last, " ", helpButton("review_last")) : null, count),
    tableBox, el("div", "pz-actions", more)));
  async function load() {
    more.disabled = true;
    const params = new URLSearchParams({ offset: list.games.length, limit: 50 });
    if (tc) params.set("tc", tc);
    if (list.result) params.set("result", list.result);
    const answer = await api.get("/api/games?" + params);
    list.games.push(...answer.games);
    list.total = answer.total;
    drawTable();
  }
  function drawTable() {
    const rows = list.games.map((g) => {
      const tr = el("tr", "clickable",
        el("td", null, fmtDate(g.when, { day: "numeric", month: "short" }), el("span", "muted", " " + fmtTime(g.when))),
        el("td", null, g.opponent, el("span", "muted", ` (${n(g.opp_rating)})`)),
        el("td", null, el("span", "chip " + (g.result === "win" ? "good" : g.result === "loss" ? "bad" : ""), t("review.result_word." + g.result)),
          el("span", "muted", " " + endWord(g.end))),
        el("td", "r", g.accuracy != null ? g.accuracy.toFixed(1) : el("span", "muted", t("review.not_checked"))),
        el("td", "r", g.blunders != null ? el("span", g.blunders ? "bad-text" : "", n(g.blunders)) : "–"),
        el("td", "r", (g.brilliant ? "‼ " + g.brilliant + "  " : "") + (g.great ? "! " + g.great : "") || "–"),
        el("td", null, openingNode(g.opening)));
      tr.addEventListener("click", () => { open = { id: g.id }; drawGames(box); });
      return tr;
    });
    const head = (key, r, helpKey) => el("th", r ? "r" : null, t("review.cols." + key), helpKey ? helpButton(helpKey) : null);
    tableBox.replaceChildren(el("table", "data", el("thead", null, el("tr", null, head("date"), head("opponent"), head("result"),
      head("accuracy", true, "accuracy_game"), head("mistakes", true, "blunders_game"), head("best", true, "best_game"), head("opening"))),
      el("tbody", null, ...rows)));
    count.textContent = t("review.count", { shown: n(list.games.length), total: n(list.total) });
    more.hidden = list.games.length >= list.total;
    more.disabled = false;
  }
  more.addEventListener("click", load);
  if (list.games.length) drawTable(); else await load();
}

// Review my last game: the quick update (app/jobs.py), then the newest game at its first key moment.
async function reviewLast(box, button) {
  button.disabled = true;
  try {
    const answer = await api.post("/api/update", { quick: true });
    ctx.state.update = answer.update;
    toast(t("review.last.started"));
    ctx.pollSoon();
    const done = await new Promise((resolve) => {
      const listener = (state) => {
        const u = state.update || {};
        if (!u.running) { ctx.onStatus.delete(listener); resolve(u); }
      };
      ctx.onStatus.add(listener);
    });
    if (done.state === "failed") throw new Error(done.error || "failed");
    const newest = await api.get("/api/games?limit=1");
    list.games = [];
    if (newest.games.length) {
      open = { id: newest.games[0].id, jump: true };
      at = 0;
      if (box.isConnected) drawGames(box);
    }
  } catch (error) {
    toast(error.status === 409 ? t("update.busy") : t("review.last.failed", { error: error.message }), true);
  }
  button.disabled = false;
}

// The key moments: my biggest drops in winning chances (blunders and mistakes), at most KEY_MOMENTS, in game order.
const KEY_MOMENTS = 4;
function keyMoments(moves) {
  return moves.map((m, k) => ({ m, k })).filter(({ m }) => m.me && ["blunder", "mistake"].includes(m.verdict) && m.before != null)
    .sort((a, b) => (b.m.before - b.m.after) - (a.m.before - a.m.after)).slice(0, KEY_MOMENTS).sort((a, b) => a.k - b.k);
}

// ---------------------------------------------------------------- My games: one game, move by move
const VERDICT_MARK = { blunder: "??", mistake: "?", inaccuracy: "?!", brilliant: "!!", great: "!", missed: "" };
const VERDICT_CLASS = { blunder: "v-blunder", mistake: "v-mistake", inaccuracy: "v-inaccuracy", brilliant: "v-brilliant", great: "v-great" };

function verdictOf(m) {
  if (m.special === "brilliant" || m.special === "great") return m.special;
  return m.verdict;
}

async function drawGame(box) {
  if (!open.moves) {
    const start = open.at, gid = open.id;  // trainer step 31: open at this half-move
    open = await api.get("/api/game?id=" + gid);
    if (start != null) at = start;
    if (open.result === "loss") markReviewed(gid);  // the weekly game plan: every loss reviewed
  }
  markToday("reviewed");  // Today's third step
  const g = open;
  at = Math.min(at || 0, g.moves.length);
  const boardBox = el("div", "game-board");
  const info = el("div", "game-info");
  const movesBox = el("div", "game-moves");
  const chart = el("div", "game-chart");
  const moments = el("div", "key-moments");
  const tools = el("div", "review-tools");   // Try again / Why, under a mistake of mine
  let trying = null;                          // the mistake being tried again: { k, legal }
  const resultWord = t("review.result_word." + g.result);
  // phase 12, step 40: after a lost game, three questions (where it turned, what I missed, which rule)
  const lossQ = g.result === "loss" && g.analyzed ? lossQuestions(g.moves, g.id) : null;
  box.replaceChildren(
    el("div", "game-top", el("button", { class: "btn small ghost", type: "button", onclick: () => { open = null; at = 0; drawGames(box); } }, t("review.back")),
      el("div", null, el("h2", null, t("review.vs", { opponent: g.opponent, rating: n(g.opp_rating) })),
        el("p", "sub", t("review.you_played", { color: t("puzzles." + (g.color === "white" ? "white" : "black")), tc: cap(g.time_class), control: g.control || "",
          when: `${fmtDate(g.when)} ${fmtTime(g.when)}` }))),
      el("span", "chip " + (g.result === "win" ? "good" : g.result === "loss" ? "bad" : ""), t("review.ended", { result: resultWord, end: endWord(g.end) })),
      el("button", { class: "link", type: "button", style: { marginTop: 0 }, onclick: () => api.openOutside(g.url) }, t("review.open"))),
    ...(lossQ ? [lossCard(ctx, g, lossQ, (k) => step(k + 1))] : []),
    el("div", "game-layout", boardBox, el("div", "card game-panel", chart, moments, info, tools, movesBox, navButtons())));
  board = new Board(boardBox, { flip: g.color === "black" });
  // 2026-12-12: the cat watches the game with me: shocked at my blunders, happy at my great and brilliant moves
  const cat = look().cat ? face(0) : null;
  if (cat) {
    boardBox.classList.add("has-cat");
    boardBox.append(el("div", "review-cat", cat.el));
    api.puzzleState().then((st) => laptopXp(ctx).then((x) => cat.stage(xpInfo(st, x).stage))).catch(() => {});
  }
  if (!g.analyzed) info.append(el("p", "note", t("review.no_analysis")));
  drawChart(chart);
  drawMoves(movesBox);
  drawMoments();
  if (open.jump) {  // Review my last game: start at its first key moment
    open.jump = false;
    const first = keyMoments(g.moves)[0];
    if (first) at = first.k + 1;
  }
  show(false);
  keyHandler = (event) => {
    if (event.target.closest && event.target.closest("input, select, textarea")) return;
    if (event.key === "ArrowLeft") { step(at - 1); event.preventDefault(); }
    if (event.key === "ArrowRight") { step(at + 1); event.preventDefault(); }
  };
  document.addEventListener("keydown", keyHandler);

  function navButtons() {
    const b = (text, label, fn) => el("button", { class: "btn small", type: "button", "aria-label": label, onclick: fn }, text);
    return el("div", "pz-actions",
      b("⏮", t("review.start"), () => step(0)), b("◀", t("review.prev"), () => step(at - 1)),
      b("▶", t("review.next"), () => step(at + 1)), b("⏭", t("review.end"), () => step(g.moves.length)),
      el("button", { class: "btn small", type: "button", onclick: nextMistake }, t("review.next_mistake")),
      api.PHONE ? null : el("button", { class: "btn small", type: "button", onclick: analyze }, t("analysis.open")));
  }
  function analyze() {  // trainer step 23: the whole game on the analysis board, at the position on screen
    const m = g.moves[at - 1];
    const before = m && m.best && ["blunder", "mistake", "inaccuracy"].includes(m.verdict);  // show() draws the position before it
    AN.open(ctx, { moves: g.moves.map((x) => x.uci), at: before ? at - 1 : at, flip: g.color === "black" });
  }
  function nextMistake() {
    const i = g.moves.findIndex((m, k) => k + 1 > at && m.me && ["blunder", "mistake"].includes(m.verdict));
    if (i >= 0) step(i + 1);
  }
  function step(next) {
    trying = null;
    board.disable();
    const target = Math.max(0, Math.min(g.moves.length, next));
    const forward = target === at + 1;
    at = target;
    show(forward);
  }
  function show(animate) {
    const m = g.moves[at - 1];
    const v = m ? verdictOf(m) : null;
    const before = at >= 2 ? g.moves[at - 2].fen : g.start;
    if (m && m.best && ["blunder", "mistake", "inaccuracy"].includes(m.verdict)) {
      // a mistake: the position before it, your move dashed red and Stockfish's move as the arrow
      board.set({ fen: before, last: at >= 2 ? g.moves[at - 2].uci : null,
        arrows: [{ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), kind: "bad", dashed: true }, { from: m.best.slice(0, 2), to: m.best.slice(2, 4) }] });
    } else {
      board.set({ fen: m ? m.fen : g.start, last: m ? m.uci : null, marks: m && (v === "brilliant" || v === "great") ? { [m.uci.slice(2, 4)]: "good" } : {},
        check: m && m.check ? findKing(m.fen, (at % 2) === 0) : null }, { animate, sound: animate });
    }
    info.replaceChildren();
    if (cat) cat.mood(m && m.me && v === "blunder" ? "shocked" : m && m.me && (v === "brilliant" || v === "great") ? "happy" : "idle", 0);
    if (!g.analyzed) info.append(el("p", "note", t("review.no_analysis")));
    if (m) {
      const number = `${Math.ceil(at / 2)}${at % 2 ? "." : "..."} ${m.san}`;
      info.append(el("div", "game-move", el("b", null, number), v ? el("span", "chip " + (VERDICT_CLASS[v] || ""), t("review.verdicts." + v)) : null,
        m.motif && ctx.data.motif_labels && ctx.data.motif_labels[m.motif] ? el("span", "muted", " " + ctx.data.motif_labels[m.motif]) : null));
      if (m.before != null) {
        const mine = (x) => Math.round(m.me ? x : 100 - x) + "%";
        info.append(el("p", null, t("review.chance", { before: mine(m.before), after: mine(m.after) }), " ", helpButton("win_chance")));
      }
      if (m.best_san && v && ["blunder", "mistake", "inaccuracy"].includes(m.verdict)) info.append(el("p", "game-best", t("review.best_was", { move: m.best_san })));
    }
    info.append(el("p", "note", t("review.move_of", { n: at, total: g.moves.length })));
    drawTools();
    movesBox.querySelectorAll(".mv").forEach((node) => node.classList.toggle("on", Number(node.dataset.at) === at));
    const current = movesBox.querySelector(".mv.on");
    if (current) current.scrollIntoView({ block: "nearest" });
  }
  function drawMoments() {
    if (!g.analyzed) return;
    const list2 = keyMoments(g.moves);
    const mine = (m, x) => Math.round(m.me ? x : 100 - x) + "%";
    moments.replaceChildren(el("div", "lbl", t("review.key.title"), " ", helpButton("key_moments")),
      list2.length ? el("div", "chips", ...list2.map(({ m, k }) => el("button", { type: "button", class: "chip " + VERDICT_CLASS[m.verdict],
        onclick: () => step(k + 1) }, `${Math.ceil((k + 1) / 2)}${(k + 1) % 2 ? "." : "..."} ${m.san}${VERDICT_MARK[m.verdict]} ${mine(m, m.before)} → ${mine(m, m.after)}`)))
        : el("p", "note", t("review.key.none")));
  }
  function drawTools() {  // under one of my mistakes: Try again and Why
    tools.replaceChildren();
    const k = at - 1, m = g.moves[k];
    if (!m || !m.me || !["blunder", "mistake"].includes(m.verdict) || api.PHONE) return;
    const why = el("div", "why-box");
    const tryButton = el("button", { class: "btn small", type: "button", onclick: () => startTry(k) }, t("review.try.button"));
    const whyButton = el("button", { class: "btn small", type: "button", onclick: async () => {
      whyButton.disabled = true;
      why.replaceChildren(el("p", "note busy-text", t("review.why.loading")));
      try {
        const facts = await api.get(`/api/why?id=${g.id}&ply=${m.ply}`);
        // phase 11: a short lesson in words; a click on one of its moves shows it on this board (the game's own
        // buttons bring the game back)
        const lesson = reviewLesson(facts, { labels: ctx.data.motif_labels || {} });
        if (lesson) why.replaceChildren(lessonBox(lesson, { onShow: (shown) => { if (!trying) board.set(shown); } }));
        else why.replaceChildren(...whyText(facts, ctx.data.motif_labels || {}).map((line) => el("p", null, line)));
      } catch (error) {
        why.replaceChildren(el("p", "note", error.message));
      }
    } }, t("review.why.button"));
    tools.append(el("div", "pz-actions", tryButton, helpButton("try_again"), whyButton, helpButton("why")), why);
  }
  async function startTry(k) {
    const m = g.moves[k];
    const pos = await api.get(`/api/try?id=${g.id}&ply=${m.ply}`);
    trying = { k };
    board.set({ fen: pos.board, last: k >= 1 ? g.moves[k - 1].uci : null });  // no arrows: no spoiler
    const say = el("p", "note", t("review.try.prompt", { played: m.san }));
    tools.replaceChildren(say);
    board.enable(pos.legal.map(([u]) => u), async (uci) => {
      board.disable();
      say.textContent = t("review.try.thinking");
      say.classList.add("busy-text");
      try {
        const v = await api.post("/api/judge", { id: g.id, ply: m.ply, uci });
        say.classList.remove("busy-text");
        if (!trying || trying.k !== k) return;
        const loss = n(Math.round(v.loss));
        const key = v.same ? "same" : v.good ? "good" : v.better ? "better" : "worse";
        say.replaceChildren(el("span", "pz-verdict " + (v.good ? "good" : "bad"), t("review.try." + key, { move: v.san, loss })));
        tools.append(el("div", "pz-actions",
          el("button", { class: "btn small", type: "button", onclick: () => startTry(k) }, t("review.try.again")),
          el("button", { class: "btn small", type: "button", onclick: () => step(k + 1) }, t("review.try.answer"))));
      } catch (error) {
        say.classList.remove("busy-text");
        say.textContent = error.message;
      }
    });
  }
  function drawMoves(container) {
    const rows = [];
    for (let i = 0; i < g.moves.length; i += 2) {
      const cell = (k) => {
        const m = g.moves[k];
        if (!m) return el("span");
        const v = verdictOf(m);
        const b = el("button", { type: "button", class: "mv" + (m.me ? " me" : "") + (v ? " " + VERDICT_CLASS[v] : ""), "data-at": k + 1,
          onclick: () => step(k + 1) }, m.san + (v ? VERDICT_MARK[v] || "" : ""));
        return b;
      };
      rows.push(el("span", "mv-n", `${i / 2 + 1}.`), cell(i), cell(i + 1));
    }
    container.replaceChildren(...rows);
  }
  function drawChart(container) {
    const points = g.moves.map((m) => (m.after == null ? null : (m.me ? m.after : 100 - m.after)));
    if (!points.some((p) => p != null)) return;
    const w = 300, h = 60, dx = w / Math.max(1, points.length);
    const svg = svgEl("svg", { viewBox: `0 0 ${w} ${h}`, class: "chance", preserveAspectRatio: "none", role: "img", "aria-label": t("review.chart") });
    let d = `M 0 ${h / 2}`;
    points.forEach((p, i) => { if (p != null) d += ` L ${(i + 1) * dx} ${h - (p / 100) * h}`; });
    svg.append(svgEl("rect", { x: 0, y: 0, width: w, height: h / 2, class: "chance-top" }));
    svg.append(svgEl("path", { d: d + ` L ${w} ${h / 2} Z`, class: "chance-area" }), svgEl("path", { d, class: "chance-line" }));
    svg.append(svgEl("line", { x1: 0, x2: w, y1: h / 2, y2: h / 2, class: "chance-mid" }));
    g.moves.forEach((m, i) => {
      const v = verdictOf(m);
      if (m.me && (v === "blunder" || v === "mistake")) {
        svg.append(svgEl("circle", { cx: (i + 1) * dx, cy: h - ((m.me ? m.after : 100 - m.after) / 100) * h, r: 2.6, class: "dot-" + v }));
      }
    });
    svg.addEventListener("click", (event) => {
      const box2 = svg.getBoundingClientRect();
      step(Math.round(((event.clientX - box2.left) / box2.width) * points.length));
    });
    container.append(el("div", "lbl", t("review.chart"), helpButton("win_chance")), svg);
  }
}

function findKing(fen, white) {
  const rows = fen.split("/");
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (ch >= "1" && ch <= "8") { f += Number(ch); continue; }
      if (ch === (white ? "K" : "k")) return String.fromCharCode(97 + f) + (8 - r);
      f++;
    }
  }
  return null;
}

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
