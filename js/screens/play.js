// Play: a game against Gojo bot (Maia-3 trained on your moves), base Maia-3 at a chosen rating, or the blind test
// (one of the two, hidden; two questions after the game). The play-out trainer (trainer step 5, #play/finish and
// #play/save) uses the same board: a position of your own games, played to the end against base Maia-3 or Gojo bot,
// with an optional clock; playout.js keeps the attempts and the schedule. The bot runs in its own process (app/bot.py);
// the board sends your moves and draws its answers.

import * as api from "../api.js";
import { el, fmtDate, helpButton, n, pct, seg, toast } from "../dom.js";
import { t } from "../i18n.js";
import { Board, kingSquare } from "../board.js";
import { play as playSound } from "../sound.js";
import * as PO from "../playout.js";
import * as EG from "./endgames.js";

let ctx = null;
let board = null;
let S = null;         // the server's state of the game on the board
let busy = false;
let guess = null;     // blind test: the answer to the first question
let choice = null;    // { mode, color, style }
let info = null;      // /api/play/info: the model, the book, the blind score
let parts = null;
let view = "game";    // "game", or a play-out kind: "finish" / "save"
let po = null;        // the trainer: { state, pos, skipped, clockMode, playing, result }
let clock = null;     // a play-out's clock: { left (seconds), inc, since (ms) }
let ticker = null;

export function leave() {
  EG.leave();
  if (board) board.destroy();
  board = null;
  clearInterval(ticker);
  ticker = null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const trainer = () => view !== "game";

export async function render(main, context, sub) {
  ctx = context;
  view = PO.KINDS.includes(sub) || sub === "endgames" ? sub : "game";
  if (S && S.playout && !S.over && po && po.pos) view = po.pos.kind;  // a play-out still going: back to it
  if (S && S.playout !== trainer()) S = null;  // a finished game of the other view
  const heading = view === "endgames" ? "eg.title" : trainer() ? "playout.title" : "play.title";
  main.append(el("header", "top", el("div", null, el("p", "kicker", t("play.kicker")), el("h1", null, t(heading)))));
  if (api.PHONE) {
    main.append(el("div", "card empty-state", el("p", null, t("play.phone"))));
    return;
  }
  const views = seg([["game", t("playout.views.game")], ["finish", t("playout.finish")], ["save", t("playout.save")],
    ["endgames", t("playout.views.endgames")]], view, (v) => {
    if (S && !S.over) { toast(t("playout.finish_first"), true); ctx.go("play", view === "game" ? null : view); return; }
    S = null;
    ctx.go("play", v === "game" ? null : v);
  });
  if (view === "endgames") return EG.render(main, ctx, views);  // trainer step 10: the tablebase, no bot needed
  const bot = ctx.state.bot || {};
  if (!bot.installed) {
    main.append(el("div", "card empty-state", el("p", null, t("play.not_installed"))));
    return;
  }
  const boardBox = el("div", "play-board");
  parts = {
    status: el("div", "play-status", t("play.waking")),
    who: el("p", "play-who"),
    clock: el("div", { class: "po-clock", hidden: true }),
    moves: el("div", "play-moves"),
    ask: el("div", { class: "card play-ask", hidden: true }),
    score: el("p", "note"),
    newButton: el("button", { class: "btn primary", type: "button", disabled: true }, t("play.new")),
    endButton: el("button", { class: "btn", type: "button", disabled: true }, t("play.end")),
    info: el("p", "fine"),
    trainer: el("div", "card play-setup"),
  };
  parts.newButton.addEventListener("click", newGame);
  parts.endButton.addEventListener("click", endGame);
  const game = el("div", "card play-game", parts.status, parts.who, parts.clock, parts.moves);
  const panel = el("div", "play-panel", views, game, parts.ask);
  main.append(el("div", "play-layout", boardBox, panel));
  board = new Board(boardBox);
  if (trainer()) {
    await renderTrainer(panel);
    draw(false);  // the position and its choices while the bot wakes up
  } else {
    renderGameSetup(panel, bot);
    board.set({ fen: S ? S.board : undefined, last: S ? S.last : null });
  }
  if (S) draw(false);
  try {
    info = await api.post("/api/play/info");
    if (!trainer()) {
      parts.info.append(t("play.ready", { model: info.fine_tuned || "–", book: n(info.book_positions) }), " ", helpButton("book"));
      drawScore(info.score);
      if (!S) parts.status.textContent = t("play.press_new");
    } else if (!S) parts.status.textContent = t("playout.press_start");
    parts.newButton.disabled = false;
    draw(false);
  } catch (error) {
    parts.status.textContent = error.message;
  }
}

function renderGameSetup(panel, bot) {
  const settings = ctx.state.settings.bot, tuned = ctx.state.tuned_bot;
  choice = choice || { mode: settings.opponent === "maia" || !bot.model ? "maia" : "fine", color: "white",
    style: settings.style || tuned.style };
  const opponents = el("div", "opponents");
  const drawOpponents = () => {
    opponents.replaceChildren(...["fine", "blind", "maia"].map((mode) => {
      const [title, line] = t("play.opponents." + mode, { model: bot.model || "?", elo: settings.maia_elo });
      const disabled = mode !== "maia" && !bot.model;
      const card = el("button", { type: "button", class: "opponent", "aria-pressed": String(choice.mode === mode), disabled: disabled || null },
        el("b", null, title, mode === "blind" ? helpButton("blind") : null), el("span", null, line));
      card.addEventListener("click", () => { choice.mode = mode; drawOpponents(); });
      return card;
    }));
  };
  drawOpponents();
  const setup = el("div", "card play-setup",
    el("h3", null, t("play.opponent")), opponents,
    el("div", "play-row", el("span", "lbl", t("play.color")),
      seg(["white", "black", "random"].map((c) => [c, t("play.colors." + c)]), choice.color, (c) => (choice.color = c))),
    el("div", "play-row", el("span", "lbl", t("play.style")),
      seg(["bullet", "blitz", "rapid"].map((s) => [s, t("play.styles." + s)]), choice.style, (s) => (choice.style = s))),
    el("div", "pz-actions", parts.newButton, parts.endButton), parts.info);
  panel.append(setup, el("div", "card", parts.score));
}

async function run(task) {
  if (busy) return;
  busy = true;
  draw(false);
  try { await task(); } catch (error) { toast(error.message, true); }
  busy = false;
  draw(false);
}

function newGame() {
  run(async () => {
    guess = null;
    S = await api.post("/api/play/new", { mode: choice.mode, color: choice.color, style: choice.style });
    draw(false);
    if (S.to_move === "bot") {
      await sleep(300);
      S = await api.post("/api/play/bot", { id: S.id });
      draw(true);
    }
  });
}

function onMove(uci, { dropped } = {}) {
  if (clock && clock.since != null) {  // my clock: the time of this move, then the increment
    clock.left -= (performance.now() - clock.since) / 1000;
    clock.since = null;
    if (clock.left <= 0) { flag(); return; }
    clock.left += clock.inc;
  }
  run(async () => {
    S = await api.post("/api/play/move", { id: S.id, uci });
    draw(!dropped);
    if (S.to_move === "bot") {
      await sleep(250);
      S = await api.post("/api/play/bot", { id: S.id });
      draw(true);
    }
  });
}

function endGame() {
  run(async () => { S = await api.post("/api/play/end", { id: S.id }); });
}

function flag() {
  clock.left = 0;
  clock.since = null;
  run(async () => { S = await api.post("/api/play/end", { id: S.id, reason: "timeout" }); });
}

function answer(likeMe) {
  run(async () => {
    S = await api.post("/api/play/answer", { id: S.id, guess, like_me: likeMe });
    if (S.score) drawScore(S.score);
  });
}

function botName() {
  return S && S.bot !== "hidden" ? S.bot : t("play.opponents.blind")[0];
}

function statusText() {
  if (!S) return t(trainer() ? "playout.press_start" : "play.press_new");
  if (S.over) {
    const r = S.over.result, mine = S.user_color === "white" ? "1-0" : "0-1";
    const what = r === "*" ? t("play.ended") : r === "1/2-1/2" ? t("play.draw") : r === mine ? t("play.won") : t("play.lost", { bot: botName() });
    const reasons = t("play.reasons");
    return `${what} (${reasons[S.over.reason] || S.over.reason})`;
  }
  return S.to_move === "user" ? (S.check ? t("play.check") : t("play.your_move")) : t("play.thinking", { bot: botName() });
}

let lastOver = false;
function draw(animate) {
  if (!parts || !board) return;
  ctx.busyScreen = Boolean(S && !S.over);
  parts.status.textContent = statusText();
  parts.newButton.disabled = busy || !info;
  parts.endButton.disabled = busy || !S || Boolean(S.over);
  if (trainer()) drawTrainer();
  if (!S) return;
  const whiteToMove = S.turn ? S.turn === "white" : S.moves.length % 2 === 0;
  board.setFlip(S.user_color === "black");
  board.set({ fen: S.board, last: S.last, check: S.check ? kingSquare(S.board, whiteToMove) : null }, { animate, sound: animate });
  if (S.to_move === "user" && !busy) board.enable(S.legal.map(([u]) => u), onMove);
  else board.disable();
  if (S.over && !lastOver) playSound("end");
  lastOver = Boolean(S.over);
  const style = t("play.styles." + S.style);
  const source = S.source && !S.playout ? " · " + (S.source === "book" ? t("play.from_book") : t("play.from_model")) : "";
  const name = S.bot === "hidden" ? t("play.hidden") : S.bot;
  parts.who.textContent = (S.mode === "maia" ? t("play.who_maia", { bot: name }) : t("play.who", { bot: name, style })) + source;
  const list = [], start = S.start_ply || 0;
  S.moves.forEach((san, i) => {
    const ply = start + i;  // half-moves from the start of the game
    if (ply % 2 === 0) list.push(el("b", null, `${ply / 2 + 1}.`));
    else if (i === 0) list.push(el("b", null, `${(ply + 1) / 2}…`));
    list.push(el("span", null, san));
  });
  parts.moves.replaceChildren(...list);
  parts.moves.scrollTop = parts.moves.scrollHeight;
  if (!trainer()) drawAsk();
}

function drawAsk() {
  const box = parts.ask;
  box.hidden = !(S && (S.ask || (S.mode === "blind" && S.answer)));
  if (box.hidden) return;
  const buttons = (items) => el("div", "pz-actions", ...items.map(([label, onClick]) =>
    el("button", { class: "btn", type: "button", disabled: busy || null, onclick: onClick }, label)));
  if (S.answer) {
    const it = S.answer.secret === "fine" ? t("play.fine") : t("play.base");
    box.replaceChildren(el("p", "pz-verdict " + (S.answer.correct ? "good" : "bad"),
      t("play.it_was", { it, right: S.answer.correct ? t("play.right") : t("play.wrong") })));
    return;
  }
  if (!guess) {
    box.replaceChildren(el("h3", null, t("play.q1")),
      buttons([[t("play.base"), () => { guess = "base"; drawAsk(); }], [t("play.fine"), () => { guess = "fine"; drawAsk(); }]]));
  } else {
    box.replaceChildren(el("p", "note", t("play.your_guess", { guess: guess === "fine" ? t("play.fine") : t("play.base") })),
      el("h3", null, t("play.q2")), buttons([[t("play.yes"), () => answer(true)], [t("play.no"), () => answer(false)]]));
  }
}

function drawScore(score) {
  if (!score || !parts) return;
  const p = score.per_model;
  parts.score.textContent = score.games
    ? t("play.score", { right: n(score.right), games: n(score.games), base: `${p.base.like_me}/${p.base.games}`, fine: `${p.fine.like_me}/${p.fine.games}` })
    : t("play.score_none");
}

// ---------------------------------------------------------------- the play-out trainer
const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
const evalText = (cp) => (Math.abs(cp) >= 9000 ? t(cp > 0 ? "playout.mate_for" : "playout.mate_against", { n: 10000 - Math.abs(cp) })
  : (cp > 0 ? "+" : cp < 0 ? "−" : "") + (Math.abs(cp) / 100).toFixed(1));

async function renderTrainer(panel) {
  const data = ctx.data && ctx.data.playout;
  if (!data) {
    panel.append(el("div", "card empty-state", el("p", null, t("playout.no_data"))));
    return;
  }
  if (!po) po = { state: await PO.loadState(), pos: null, skipped: new Set(), clockMode: "off", playing: null, result: null };
  if (!S || !S.playout || S.over && po.result && (!po.pos || po.pos.kind !== view)) pick();
  panel.append(parts.trainer, curveCard(data));
}

function eloFor(pos) {
  const levels = (ctx.data.playout && ctx.data.playout.levels) || {};
  return po.state.opts.elo || levels[pos.tc] || ctx.state.settings.bot.maia_elo;
}

function pick(skip) {  // the next position of this kind; skip = pass the one on the board
  if (skip && po.pos) po.skipped.add(po.pos.id);
  const q = PO.queue(ctx.data, po.state, view);
  let list = [...q.due, ...q.fresh];
  if (list.length && list.every((p) => po.skipped.has(p.id))) po.skipped.clear();  // all skipped: round again
  list = list.filter((p) => !po.skipped.has(p.id));
  po.pos = list[0] || null;
  po.result = null;
  po.playing = null;
  po.clockMode = po.pos ? PO.defaultClock(po.pos) : "off";
  S = null;
  clock = null;
  if (board) board.disable();
  if (board && po.pos) {
    board.setFlip(po.pos.color === "black");
    board.set({ fen: po.pos.board, last: po.pos.last });
  }
}

function startPlayout() {
  const pos = po.pos;
  run(async () => {
    const gojo = po.state.opts.bot === "gojo" && Boolean((ctx.state.bot || {}).model);
    const elo = eloFor(pos);
    S = await api.post("/api/play/new", { mode: gojo ? "fine" : "maia", elo: gojo ? undefined : elo, style: pos.tc, game: pos.game, ply: pos.ply });
    po.playing = { bot: gojo ? "gojo" : "maia", elo: gojo ? null : elo, clock: po.clockMode === "game" ? 1 : 0 };
    po.result = null;
    clock = po.clockMode === "game" ? { left: pos.clock, inc: pos.inc, since: null } : null;
  });
}

function tickClock() {
  if (!clock || !parts) return;
  const running = clock.since != null;
  const left = running ? clock.left - (performance.now() - clock.since) / 1000 : clock.left;
  parts.clock.hidden = false;
  parts.clock.textContent = mmss(left);
  parts.clock.classList.toggle("low", left < 10);
  if (running && left <= 0) flag();
}

function drawTrainer() {
  if (!po || !ctx.data || !ctx.data.playout) return;
  const box = parts.trainer, pos = po.pos;
  // the clock: it runs on my turns only
  if (clock && S && !S.over && S.to_move === "user" && !busy && clock.since == null) clock.since = performance.now();
  if (clock && (!S || S.over || S.to_move !== "user")) clock.since = null;
  clearInterval(ticker);
  ticker = clock && S && !S.over ? setInterval(tickClock, 200) : null;
  parts.clock.hidden = !clock;
  if (clock) tickClock();
  if (S && S.over && S.playout && po.playing && !po.result) {  // the play-out just ended: count it
    po.result = PO.record(po.state, pos, S.over, S.user_color, po.playing);
  }
  const head = el("div", "card-head", el("div", null, el("h3", null, t("playout." + view)), el("p", "sub", t("playout." + view + "_sub"))),
    helpButton("playout_" + view, { t: ctx.data.playout.threshold, low: 100 - ctx.data.playout.threshold, moves: ctx.data.playout.moves }));
  const q = PO.queue(ctx.data, po.state, view);
  const counts = el("p", "fine", t("playout.queue", { due: n(q.due.length), fresh: n(q.fresh.length) }));
  if (!pos) {
    const next = PO.nextDue(po.state);
    box.replaceChildren(head, el("p", null, next ? t("playout.all_done", { when: fmtDate(next) }) : t("playout.none")), counts);
    return;
  }
  const result = t("playout.results." + pos.result), reasons = t("play.reasons"), ends = t("review.ends");
  const facts = el("div", "po-info",
    el("p", null, t("playout.from", { tc: t("scopes." + pos.tc), opponent: pos.opponent, rating: pos.opp_rating || "?",
      date: fmtDate(pos.date), move: pos.move })),
    el("p", null, t("playout.then", { eval: evalText(pos.eval), chance: pct(pos.win / 100), result, reason: ends[pos.end] || pos.end })));
  const playing = Boolean(S && !S.over);
  const gojoOk = Boolean((ctx.state.bot || {}).model);
  const opts = po.state.opts;
  const level = ((ctx.data.playout.levels || {})[pos.tc]) || ctx.state.settings.bot.maia_elo;
  const elo = el("select", { disabled: playing || busy || null, "aria-label": t("playout.rating") },
    el("option", { value: "" }, t("playout.level", { elo: level })),
    ...Array.from({ length: 17 }, (_, i) => 800 + 100 * i).map((r) => el("option", { value: String(r) }, String(r))));
  elo.value = opts.elo ? String(opts.elo) : "";
  elo.addEventListener("change", () => { opts.elo = elo.value ? Number(elo.value) : null; PO.saveState(po.state); });
  const who = seg([["maia", t("playout.maia")], ["gojo", t("playout.gojo")]], gojoOk ? opts.bot : "maia", (b) => {
    opts.bot = b === "gojo" && gojoOk ? "gojo" : "maia";
    PO.saveState(po.state);
    draw(false);
  });
  const clocks = [["off", t("playout.clock_off")]];
  if (pos.clock != null) clocks.push(["game", t("playout.clock_game", { time: mmss(pos.clock), inc: pos.inc })]);
  const clockSeg = seg(clocks, po.clockMode, (c) => { po.clockMode = c; });
  for (const s of [who, clockSeg]) s.querySelectorAll("button").forEach((b) => { b.disabled = playing || busy; });
  if (!gojoOk) who.querySelectorAll("button")[1].disabled = true;
  const controls = el("div", "play-setup",
    el("div", "play-row", el("span", "lbl", t("playout.opponent"), " ", helpButton("playout_resign", info && info.resign ? info.resign : { below: 2, moves: 5 })),
      who, opts.bot === "maia" || !gojoOk ? elo : null),
    el("div", "play-row", el("span", "lbl", t("playout.clock"), " ", helpButton("playout_clock")), clockSeg));
  const button = (label, onClick, primary) => el("button", { class: "btn" + (primary ? " primary" : ""), type: "button", disabled: busy || !info || null, onclick: onClick }, label);
  let actions, verdict = null;
  if (playing) {
    actions = el("div", "pz-actions", button(t("playout.give_up"), endGame));
  } else if (S && S.over && po.result) {
    const r = po.result, over = S.over;
    const what = over.result === "1/2-1/2" ? t("playout.results.draw") : r.ok ? t("playout.results.win") : t("playout.results.loss");
    const line = over.result === "*" ? t("playout.failed_gave_up")
      : t(r.ok ? "playout.done_" + view : "playout.failed", { result: what, reason: reasons[over.reason] || over.reason });
    const after = !r.counted ? t("playout.practice") : r.due ? t(r.ok ? "playout.keep" : "playout.back", { when: fmtDate(r.due) }) : t("playout.gone");
    verdict = el("div", null, el("p", "pz-verdict " + (r.ok ? "good" : "bad"), line), el("p", "note", after));
    actions = el("div", "pz-actions", button(t("playout.again"), () => startPlayout()), button(t("playout.next"), () => { pick(); draw(false); }, true));
  } else {
    actions = el("div", "pz-actions", button(t("playout.start"), () => startPlayout(), true), button(t("playout.skip"), () => { pick(true); draw(false); }));
  }
  const link = el("button", { class: "link", type: "button", onclick: () => api.openOutside(pos.url) }, t("playout.open"));
  box.replaceChildren(head, facts, verdict || controls, actions, el("div", "po-foot", counts, link));
}

function curveCard(data) {
  const classes = ["bullet", "blitz", "rapid"];
  const cell = (pair, count) => el("td", { class: "r", title: pair && pair[0] ? n(pair[0]) : null },
    pair && pair[0] ? pct(pair[1] / pair[0]) + (count ? ` · ${n(pair[0])}` : "") : "–");
  const rows = data.curve.map((row) => el("tr", row.t === data.threshold ? "total" : null,
    el("td", null, `${row.t}%+`), cell([row.games, row.won], true), ...classes.map((tc) => cell(row.classes[tc]))));
  const chosen = data.curve.find((row) => row.t === data.threshold) || { games: 0, won: 0 };
  const table = el("table", "data", el("thead", null, el("tr", null, el("th", null, t("playout.cols.chance")), el("th", "r", t("playout.cols.all")),
    ...classes.map((tc) => el("th", "r", t("scopes." + tc))))), el("tbody", null, ...rows));
  return el("div", "card",
    el("div", "card-head", el("h3", null, t("playout.curve")), helpButton("playout_curve", { moves: data.moves, rate: pct(data.rate) })),
    el("div", "table-wrap", table),
    el("p", "note", t("playout.curve_note", { t: data.threshold, rate: chosen.games ? pct(chosen.won / chosen.games) : "–",
      games: n(chosen.games), low: 100 - data.threshold, finish: n(data.counts.finish), save: n(data.counts.save) })));
}
