// Play: a game against Gojo bot (Maia-3 trained on your moves), base Maia-3 at a chosen rating, or the blind test
// (one of the two, hidden; two questions after the game). The play-out trainer (trainer step 5, #play/finish and
// #play/save) uses the same board: a position of your own games, played to the end against base Maia-3 or Gojo bot,
// with an optional clock; playout.js keeps the attempts and the schedule. The bot runs in its own process (app/bot.py);
// the board sends your moves and draws its answers. The coach next to me (trainer step 22, app/play_coach.py) checks my
// moves in normal games before they go to the bot. The Maia ladder (extras step 15, ladder.js, app/ladder.py) is one more
// opponent: base Maia-3 at 1100-1900, a win opens the next level; no coach and no pop quiz there, an optional clock.
// Phase 12, step 38: a focus game (from a unit of the Learn page, ctx.focus): the coach is on and watches only the unit's
// pattern (its "Sure?" card and the pop quiz), the unit's question stays in view, and a short summary follows the game.

import { celebrate } from "../celebrate.js";
import * as api from "../api.js";
import { el, fmtDate, helpButton, n, pct, quoted, seg, toast, toggle } from "../dom.js";
import { t } from "../i18n.js";
import { Board, kingSquare } from "../board.js";
import { animMs, look } from "../look.js";
import { apply, placement, position, reviewCard } from "../puzzles.js";
import { markToday } from "../daily.js";
import { beatDrop, play as playSound } from "../sound.js";
import { face, laptopXp, playMood, xpInfo } from "../cat.js";
import * as PO from "../playout.js";
import * as LD from "../ladder.js";
import * as EG from "./endgames.js";
import { lessonBox, sureLesson, threatLesson } from "../lesson.js";
import * as L from "../learn.js";
import * as PR from "../proof.js";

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
let coach = null;     // the coach's counts for the game on the board: { id, moves, stopped, back, big, pending, threat }
let quiz = null;      // the pop quiz of the game on the board (trainer step 13): { id, count, active }
let sent = null;      // my move, on the board before the server (and the coach) answered
let landsAt = 0;      // when my move's slide ends (performance.now): the bot's answer waits for it, then PAUSE
const PAUSE = 100;    // ms between my piece landing and his move (he answered while mine still slid: the user disliked it)
const QUIZ_MAX = 2;   // quizzes a game
const QUIZ_MARGIN = 5;  // a punishing move within this many points of Stockfish's is right (the puzzles')
const QUIZ_HABIT = 0.25;  // how often a quiz is a habit question instead (when there is one for it)
let ladder = null;      // the Maia ladder (extras step 15): { data: /api/ladder, last: the game just finished }
let ladderGame = null;  // the ladder game on the board: { id, elo, clock, saved }
let catClock = false;  // the cat is watching my low clock
let catFace = null;     // extras step 17: the cat in the game card (cat.js face)
let catPrev = null;     // { id, after }: my winning chances after my last move, for the cat's "good find"
let focusGame = null;   // phase 12, step 38: the focus game on the board: { id, unit }
// the ladder's clocks: only mine runs (the bot answers at once), as in the play-outs; style = the bot's time class
// (base Maia-3 gets the same rating input in each, so it only names the game)
const LADDER_CLOCKS = { off: [0, 0, "rapid"], "600+0": [600, 0, "rapid"], "180+2": [180, 2, "blitz"], "60+0": [60, 0, "bullet"] };

export function leave() {
  EG.leave();
  if (board) board.destroy();
  board = null;
  clearInterval(ticker);
  ticker = null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const trainer = () => view !== "game";
const inLadder = () => Boolean(ladderGame && S && ladderGame.id === S.id);

export async function render(main, context, sub) {
  ctx = context;
  view = PO.KINDS.includes(sub) || sub === "endgames" ? sub : "game";
  if (S && S.playout && !S.over && po && po.pos) view = po.pos.kind;  // a play-out still going: back to it
  if (S && S.playout !== trainer()) S = null;  // a finished game of the other view
  if (!S || S.over) clock = null;  // a clock of a finished game (ladder or play-out) doesn't follow to the next screen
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
    coach: el("div", { class: "card play-ask", hidden: true }),
    quiz: el("div", { class: "card play-ask", hidden: true }),
    focus: el("div", { class: "card play-ask play-focus", hidden: true }),
    score: el("p", "note"),
    newButton: el("button", { class: "btn primary", type: "button", disabled: true }, t("play.new")),
    endButton: el("button", { class: "btn", type: "button", disabled: true }, t("play.end")),
    info: el("p", "fine"),
    trainer: el("div", "card play-setup"),
  };
  parts.newButton.addEventListener("click", newGame);
  parts.endButton.addEventListener("click", endGame);
  catFace = look().cat ? face(0) : null;  // extras step 17: it reacts to my moves in normal games and to every result
  if (catFace) api.puzzleState().then((st) => laptopXp(ctx).then((x) => { if (catFace) catFace.stage(xpInfo(st, x).stage); })).catch(() => {});
  const game = el("div", "card play-game", el("div", "play-status-row", parts.status, catFace ? catFace.el : null), parts.who, parts.clock, parts.moves);
  const panel = el("div", "play-panel", views, game, parts.focus, parts.quiz, parts.coach, parts.ask);
  main.append(el("div", "play-layout", boardBox, panel));
  board = new Board(boardBox);
  if (trainer()) {
    await renderTrainer(panel);
    draw(false);  // the position and its choices while the bot wakes up
  } else {
    if (!ladder) ladder = await api.get("/api/ladder").then((data) => ({ data, last: null })).catch(() => null);
    if (!board) return;  // left Play meanwhile
    renderGameSetup(panel, bot);
    board.set({ fen: S ? S.board : undefined, last: S ? S.last : null });
  }
  if (S) draw(false);
  try {
    info = await api.post("/api/play/info");
    if (!trainer()) {
      parts.info.append(t("play.ready", { model: info.fine_tuned || "–", book: n(info.book_positions) }), " ", helpButton("book"));
      drawScore(info.score);
      if (parts.drawLadder) parts.drawLadder();  // the ladder's help gets the resign rule
      if (!S) parts.status.textContent = t("play.press_new");
      if (ctx.quizMe) { ctx.quizMe = false; if (!S || S.over) newGame(); }  // Today's "Quiz me" (trainer step 13)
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
    style: settings.style || tuned.style, level: null, clock: "off" };
  if (ctx.quizMe && bot.model) choice.mode = "fine";  // Today's "Quiz me": a game against Gojo bot
  if (choice.mode === "ladder" && !ladder) choice.mode = "maia";
  if (focusUnit() && (choice.mode === "blind" || choice.mode === "ladder")) choice.mode = bot.model ? "fine" : "maia";  // tests
  const opponents = el("div", "opponents");
  const drawOpponents = () => {
    opponents.replaceChildren(...["fine", "blind", "maia", "ladder"].map((mode) => {
      const [title, line] = t("play.opponents." + mode, { model: bot.model || "?", elo: settings.maia_elo });
      const disabled = (mode === "ladder" ? !ladder : mode !== "maia" && !bot.model) || (Boolean(focusUnit()) && (mode === "blind" || mode === "ladder"));
      const card = el("button", { type: "button", class: "opponent", "aria-pressed": String(choice.mode === mode), disabled: disabled || null },
        el("b", null, title, mode === "blind" ? helpButton("blind") : null), el("span", null, line));
      card.addEventListener("click", () => { choice.mode = mode; drawOpponents(); drawLadder(); });
      return card;
    }));
  };
  drawOpponents();
  // the choices, one big button, and the rest folded (the user on 2026-12-04: "too much"); during a game only the game
  // shows (draw() hides this), with "End the game" in it
  parts.newButton.classList.add("big");
  const coachRows = [
    el("div", "play-row", el("span", "lbl", t("play.coach.switch")),
      toggle((ctx.state.settings.training || {}).play_coach, (on) => ctx.saveSettings({ training: { play_coach: on } }).then(() => draw(false)).catch(() => {}),
        { "aria-label": t("play.coach.switch") }), helpButton("play_coach")),
    el("div", "play-row", el("span", "lbl", t("play.quiz.switch")),
      toggle((ctx.state.settings.training || {}).pop_quiz, (on) => ctx.saveSettings({ training: { pop_quiz: on } }).then(() => draw(false)).catch(() => {}),
        { "aria-label": t("play.quiz.switch") }), helpButton("pop_quiz"))];
  const noCoach = el("p", "fine", t("play.ladder.no_coach"));
  const more = el("details", "play-more", el("summary", null, t("play.more")), ...coachRows, noCoach, parts.info);
  const styleRow = el("div", "play-row", el("span", "lbl", t("play.style")),
    seg(["bullet", "blitz", "rapid"].map((s) => [s, t("play.styles." + s)]), choice.style, (s) => (choice.style = s)));
  const clockRow = el("div", "play-row", el("span", "lbl", t("play.ladder.clock"), " ", helpButton("ladder_clock")),
    seg(Object.keys(LADDER_CLOCKS).map((c) => [c, t("play.ladder.clocks." + c)]), choice.clock, (c) => (choice.clock = c)));
  parts.ladderBox = el("div");
  // the ladder's parts show only when it's the opponent (and the style, the coach and the quiz hide)
  parts.drawLadder = drawLadder;
  function drawLadder() {
    const on = choice.mode === "ladder" && Boolean(ladder);
    parts.ladderBox.hidden = !on;
    clockRow.hidden = !on;
    styleRow.hidden = on;
    noCoach.hidden = !on;
    for (const row of coachRows) row.hidden = on;
    if (parts.scoreCard) parts.scoreCard.hidden = on || Boolean(S && !S.over);  // the blind test's score
    if (!on) { parts.newButton.textContent = t(focusUnit() ? "learn.focus.start" : "play.new"); return; }
    const data = ladder.data, open = (elo) => (data.levels.find((lv) => lv.elo === elo) || {}).open;
    if (!open(choice.level)) choice.level = data.next || LD.LEVELS[LD.LEVELS.length - 1];
    parts.newButton.textContent = t("play.ladder.start", { elo: choice.level });
    const levels = (ctx.data && ctx.data.playout && ctx.data.playout.levels) || {};
    parts.ladderBox.replaceChildren(LD.ladderBox({ data, level: choice.level, last: ladder.last,
      onPick: (elo) => { choice.level = elo; ladder.last = null; drawLadder(); },
      onLocked: (elo) => toast(t("play.ladder.locked", { elo })),
      helpVars: { below: info && info.resign ? info.resign.below : 2, moves: info && info.resign ? info.resign.moves : 5,
        bullet: levels.bullet || "–", blitz: levels.blitz || "–", rapid: levels.rapid || "–" } }));
  }
  parts.setup = el("div", "card play-setup",
    el("h3", null, t("play.opponent")), opponents, parts.ladderBox,
    el("div", "play-row", el("span", "lbl", t("play.color")),
      seg(["white", "black", "random"].map((c) => [c, t("play.colors." + c)]), choice.color, (c) => (choice.color = c))),
    styleRow, clockRow, parts.newButton, more);
  parts.scoreCard = el("div", "card", parts.score);
  panel.querySelector(".play-game").append(el("div", "pz-actions", parts.endButton));
  parts.focusSetup = focusSetup();
  panel.append(...(parts.focusSetup ? [parts.focusSetup] : []), parts.setup, parts.scoreCard);
  drawLadder();
}

// ---------------------------------------------------------------- phase 12, step 38: the focus game
const focusUnit = () => (ctx && ctx.focus ? L.unitByKey(ctx.focus) : null);
const isFocus = () => Boolean(focusGame && S && focusGame.id === S.id);
const unitName = (unit) => t("learn.units." + unit.key + ".title");

// Before the game: what a focus game is, the unit's question, and "Not now" (a normal game again).
function focusSetup() {
  const unit = focusUnit();
  if (!unit) return null;
  return el("div", "card play-ask play-focus",
    el("h3", null, t("learn.focus.setup_title", { name: unitName(unit) })),
    el("p", null, t("learn.focus.setup_sub")),
    el("p", "focus-ask hang", ...quoted(t("learn.units." + unit.key + ".ask"))),
    el("div", "pz-actions", el("button", { class: "btn small ghost", type: "button",
      onclick: () => { ctx.focus = null; ctx.go("play"); } }, t("learn.focus.not_now"))));
}

// After the game: the coach's counts for the pattern, the proof in my real games, another game or back to the lesson.
function drawFocus() {
  const box = parts.focus, f = isFocus() ? focusGame : null;
  box.hidden = !(f && S.over);
  if (box.hidden) return;
  const c = coach && coach.id === S.id ? coach : null, s = L.focusSummary(c);
  const proof = el("p", "proof early", "…");
  PR.loadProof(ctx).then(() => proof.replaceWith(PR.unitLine(ctx, f.unit))).catch(() => proof.remove());
  box.replaceChildren(...[el("h3", null, t("learn.focus.after_title", { name: unitName(f.unit) })),
    s.came || s.moves ? el("p", "focus-sum " + (s.kept ? "bad" : "good"), t(s.came ? "learn.focus.came" : "learn.focus.clean", s))
      : el("p", "fine", t("learn.focus.no_moves")),
    s.other ? el("p", "fine", t("learn.focus.other", s)) : null, proof,
    el("div", "pz-actions",
      el("button", { class: "btn primary", type: "button", disabled: busy || null, onclick: () => { ctx.focus = f.unit.key; newGame(); } },
        t("learn.focus.again")),
      el("button", { class: "btn", type: "button", onclick: () => { ctx.learnUnit = f.unit.key; ctx.go("today", "learn"); } },
        t("learn.back")))].filter(Boolean));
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
    const onLadder = choice.mode === "ladder" && Boolean(ladder);
    const [secs, inc, style] = LADDER_CLOCKS[choice.clock] || LADDER_CLOCKS.off;
    // a ladder game: base Maia-3 at the picked level, resigning when lost (as in the play-outs)
    S = await api.post("/api/play/new", onLadder ? { mode: "maia", elo: choice.level, color: choice.color, style, resign: true }
      : { mode: choice.mode, color: choice.color, style: choice.style });
    ladderGame = onLadder ? { id: S.id, elo: choice.level, clock: choice.clock, saved: false } : null;
    focusGame = focusUnit() && !onLadder && choice.mode !== "blind" ? { id: S.id, unit: focusUnit() } : null;
    if (focusGame) PR.markUnitStarted(ctx, focusGame.unit).catch(() => {});
    catPrev = null;
    if (catFace) catFace.mood("idle", 0);
    clock = onLadder && secs ? { left: secs, inc, since: null } : null;
    if (onLadder) ladder.last = null;
    draw(false);
    if (S.to_move === "bot") {
      await sleep(300);
      S = await api.post("/api/play/bot", { id: S.id });
      draw(true);
    }
    // the coach's Stockfish starts with the game, not with my first move (that move waited half a second for it)
    if ((coachOn() || catWatch()) && S.to_move === "user" && S.legal.length) api.post("/api/coach/check", { fen: S.fen, uci: S.legal[0][0] }).catch(() => {});
  });
}

function onMove(uci, { dropped } = {}) {
  if (clock && clock.since != null) {  // my clock: the time of this move, then the increment
    clock.left -= (performance.now() - clock.since) / 1000;
    clock.since = null;
    if (clock.left <= 0) { flag(); return; }
    clock.left += clock.inc;
  }
  showMine(uci, dropped);
  const q = quiz && S && quiz.id === S.id ? quiz : null;
  if (q && q.active && q.active.answer) q.active = null;  // the last quiz's verdict goes with my next move
  if (q && q.active && q.active.kind === "punish") { judgePunish(uci, dropped); return; }
  if (coachOn()) { checkMove(uci, dropped); return; }
  if (catWatch()) { const id = S.id; api.post("/api/coach/check", { fen: S.fen, uci }).then((v) => catReact(v, id)).catch(() => {}); }
  send(uci, dropped);
}

// Extras step 17: the cat reacts to my moves in normal games only (the ladder, the play-outs and the blind test are
// tests): shocked at a big mistake, happy at a good find (cat.js playMood). Extras step 18: a Brilliant by the Best
// moves section's rules gets the beat-drop (and a party). With the coach off, the coach's short Stockfish check runs on
// the side for them (with the cat or the sounds on), so neither my move nor the bot waits for it.
const catWatch = () => (Boolean(catFace) || look().sound) && !trainer() && Boolean(S) && !S.over && !S.playout && S.mode !== "blind"
  && !inLadder();

function catReact(verdict, id, mood = null) {
  if (!verdict || !S || S.id !== id || !catWatch()) return;
  const before = catPrev && catPrev.id === id ? catPrev.after : null;
  catPrev = { id, after: verdict.after };
  if (verdict.brilliant) { beatDrop(); celebrate({ big: true }); }
  const m = verdict.brilliant ? "party" : mood || playMood(verdict, before);
  if (m && catFace) catFace.mood(m);
}

// My move is on the board, with its sound, the moment I make it. The board used to wait for the server and the coach's
// check (0.1-0.5 s), then 250 ms more before asking the bot: now he is asked at once and his move shows once mine has
// landed, PAUSE later.
function showMine(uci, dropped) {
  sent = uci;
  landsAt = performance.now() + (dropped ? 0 : animMs());
  board.set({ fen: placement(apply(position(S.board), uci)), last: uci }, { animate: !dropped, sound: true });
  board.disable();
}

function send(uci, dropped) {
  if (busy) { sent = null; draw(false); return; }  // (never: the board takes no move while busy)
  const counted = coachOn() ? coachGame() : null;
  sent = uci;
  run(async () => {
    try { S = await api.post("/api/play/move", { id: S.id, uci }); } finally { sent = null; }
    if (counted) { counted.moves += 1; counted.threat = null; }
    draw(false);  // my move is there already
    if (S.to_move === "bot") {
      const before = S.fen;
      const next = await api.post("/api/play/bot", { id: S.id });  // he thinks while my piece slides
      await sleep(Math.max(0, landsAt + PAUSE - performance.now()));
      S = next;
      draw(true);
      await maybeQuiz(before);
    }
    if (counted) saveCoach(counted);
  });
}

// ---------------------------------------------------------------- the pop quiz (trainer step 13)
// Normal games against a bot (not the blind test, not a play-out): when the bot's move is a big mistake of a kind I often
// make (app/play_coach.py), a card asks "What did he do wrong?" (the board waits) or "Find the move that punishes it"
// (my next move is the answer). At most QUIZ_MAX a game; a wrong answer becomes a puzzle in Today.
const quizOn = () => !trainer() && Boolean((ctx.state.settings.training || {}).pop_quiz) && Boolean(S) && !S.over && !S.playout && S.mode !== "blind"
  && !inLadder();  // the ladder is a test (extras step 15)

function quizGame() {
  if (!quiz || quiz.id !== S.id) quiz = { id: S.id, count: 0, active: null };
  return quiz;
}

const quizWaits = () => Boolean(quiz && S && quiz.id === S.id && quiz.active && quiz.active.kind !== "punish" && !quiz.active.answer);

async function maybeQuiz(before) {
  if (!quizOn() || S.to_move !== "user" || !S.last) return;
  const q = quizGame();
  if (q.count >= QUIZ_MAX) return;
  let r = null;
  try { r = await api.post("/api/coach/quiz", { fen: before, uci: S.last, ...(isFocus() ? { only: focusGame.unit.motifs } : {}) }); } catch (error) { return; }
  if (!r || !r.quiz || !S || S.over || q.id !== S.id) return;
  q.count += 1;
  // sometimes a habit question (its answer is one of my numbers, made by the update: chess_coach/quiz.py): the share of
  // my blunders of this very type, else my win rate after 2 losses in a row in this game's time class
  const habits = (ctx.data && ctx.data.quiz) || [];
  const habit = habits.find((h) => h.id === "share:" + r.quiz.type) || habits.find((h) => h.id === "tilt:" + S.style) || null;
  const kind = habit && Math.random() < QUIZ_HABIT ? "habit" : Math.random() < 0.5 ? "what" : "punish";
  q.active = { ...r.quiz, fen: before, uci: S.last, at: S.moves.length, kind, habit: kind === "habit" ? habit : null, answer: null };
}

function saveQuiz(a) {
  api.post("/api/coach/quiz_answer", { fen: a.fen, uci: a.uci, kind: a.kind, type: a.habit ? a.habit.id : a.type,
    right: a.answer.right, game: S ? S.id : "", bot: botName() }).catch(() => {});
  if (a.answer.right) return;
  if (a.habit) api.post("/api/coach/habits", { id: a.habit.id, card: reviewCard(null, false) }).catch(() => {});  // back in Today
  else ctx.quizDirty = true;  // Today reads the quiz puzzles again
}

function pickHabit(choice) {
  const a = quiz && quiz.active;
  if (!a || a.answer || !a.habit) return;
  a.answer = { pick: choice, right: choice === a.habit.right };
  saveQuiz(a);
  draw(false);
}

// A habit question's words (today.js has the same for its card): the share of my blunders of a type, or my win rate
// after 2 losses in a row in a time class.
function habitQuestion(h, labels) {
  return h.kind === "share" ? t("play.quiz.habit_share", { type: (labels && labels[h.motif]) || h.motif })
    : t("play.quiz.habit_tilt", { tc: t("scopes." + h.tc) });
}

function pickWhat(type) {
  const a = quiz && quiz.active;
  if (!a || a.answer) return;
  a.answer = { pick: type, right: type === a.type };
  if (catFace && a.answer.right) catFace.mood("happy");
  saveQuiz(a);
  draw(false);
}

async function judgePunish(uci, dropped) {
  const a = quiz.active;
  busy = true;
  draw(false);
  let verdict = null;
  try { verdict = await api.post("/api/coach/check", { fen: S.fen, uci }); } catch (error) { /* no answer: the move just goes */ }
  busy = false;
  if (verdict) {
    a.answer = { uci, san: (S.legal.find(([u]) => u === uci) || [uci, uci])[1], right: verdict.loss <= QUIZ_MARGIN };
    catReact(verdict, S.id, a.answer.right ? "happy" : null);  // finding the punishment is a good find
    saveQuiz(a);
  } else quiz.active = null;
  send(uci, dropped);
}

function drawQuiz() {
  const box = parts.quiz, a = quiz && S && quiz.id === S.id ? quiz.active : null;
  box.hidden = !a;
  if (!a) return;
  const label = (k) => (ctx.data && ctx.data.motif_labels && ctx.data.motif_labels[k]) || k;
  const ply = (S.start_ply || 0) + a.at - 1;
  const move = ply % 2 === 0 ? `${ply / 2 + 1}. ${a.san}` : `${(ply + 1) / 2}... ${a.san}`;
  const out = [el("h3", null, t("play.quiz.title"), " ", helpButton("pop_quiz")), el("p", null, t("play.quiz.he_played", { bot: botName(), move }))];
  if (a.kind === "habit") {
    const h = a.habit;
    out.push(el("p", "pz-verdict", habitQuestion(h, ctx.data && ctx.data.motif_labels), " ", helpButton("pop_habit")));
    if (!a.answer) out.push(el("div", "pz-actions", ...h.choices.map((c) => el("button", { class: "btn", type: "button", onclick: () => pickHabit(c) }, c))));
    else {
      out.push(el("p", "pz-verdict " + (a.answer.right ? "good" : "bad"), t(a.answer.right ? "play.quiz.habit_right" : "play.quiz.habit_wrong", { value: h.right })),
        el("p", "note", t("play.quiz.type_was", { type: label(a.type) })));
      if (!a.answer.right) out.push(el("p", "fine", t("play.quiz.habit_later")));
    }
  } else if (a.kind === "what" && !a.answer) {
    out.push(el("p", "pz-verdict", t("play.quiz.what")), el("div", "pz-actions", ...a.choices.slice().sort((x, y) => label(x).localeCompare(label(y)))
      .map((k) => el("button", { class: "btn", type: "button", onclick: () => pickWhat(k) }, label(k)))));
  } else if (a.kind === "what") {
    out.push(el("p", "pz-verdict " + (a.answer.right ? "good" : "bad"), a.answer.right ? t("play.quiz.right") : t("play.quiz.wrong_what", { type: label(a.type) })),
      el("p", "note", t("play.quiz.now_punish")));
  } else if (!a.answer) {
    out.push(el("p", "pz-verdict", t("play.quiz.punish")));
  } else {
    out.push(el("p", "pz-verdict " + (a.answer.right ? "good" : "bad"),
      a.answer.right ? t("play.quiz.right_punish", { move: a.answer.san }) : t("play.quiz.wrong_punish", { move: a.answer.san, best: a.best_san })),
      el("p", "note", t("play.quiz.type_was", { type: label(a.type) })));
  }
  if (a.answer && !a.answer.right && a.kind !== "habit") out.push(el("p", "fine", t("play.quiz.to_today")));
  out.push(el("p", "fine", t("play.quiz.count", { n: quiz.count, max: QUIZ_MAX })));
  box.replaceChildren(...out);
}

function endGame() {
  run(async () => {
    S = await api.post("/api/play/end", { id: S.id });
    if (coach && coach.id === S.id) saveCoach(coach);
  });
}

// ---------------------------------------------------------------- the coach next to me (trainer step 22)
// Normal games only: the play-outs count for their schedule, and the ladder is a test. Before my move goes to the bot,
// the app's Stockfish checks it; a big mistake (20+ points of my winning chances) or a piece left hanging brings the
// card "Sure?". "What does he threaten?" shows his best move if it were his turn. The counts per game are saved for
// Progress (coach_games.json).
const coachOn = () => !trainer() && Boolean(S) && !S.over && !S.playout && !inLadder()
  && (Boolean((ctx.state.settings.training || {}).play_coach) || isFocus());  // a focus game has its coach on

function coachGame() {
  if (!coach || coach.id !== S.id) coach = { id: S.id, moves: 0, stopped: 0, back: 0, big: 0, pending: null, threat: null };
  return coach;
}

function saveCoach(c) {
  if (!S || c.id !== S.id) return;
  api.post("/api/coach/game", { id: c.id, mode: S.mode, style: S.style, result: S.over ? S.over.result : "",
    moves: c.moves, stopped: c.stopped, back: c.back, big: c.big, focus: isFocus() ? focusGame.unit.key : undefined }).catch(() => {});
}

async function checkMove(uci, dropped) {
  const c = coachGame();
  busy = true;
  c.checking = true;
  draw(false);
  let verdict = null;
  try { verdict = await api.post("/api/coach/check", { fen: S.fen, uci }); } catch (error) { /* no answer: the move just goes */ }
  busy = false;
  c.checking = false;
  if (verdict && verdict.big) c.big += 1;
  catReact(verdict, S.id);
  if (!verdict || !verdict.flag) { send(uci, dropped); return; }
  if (isFocus() && !L.watches(focusGame.unit, verdict.type)) { c.other = (c.other || 0) + 1; send(uci, dropped); return; }  // step 38
  c.stopped += 1;
  c.pending = { uci, verdict, why: false };
  sent = null;
  saveCoach(c);
  draw(false);
}

function coachAnswer(playIt) {
  const c = coach, pending = c && c.pending;
  if (!pending) return;
  c.pending = null;
  if (playIt) { send(pending.uci, false); return; }
  c.back += 1;
  saveCoach(c);
  draw(false);
}

async function askThreat() {
  const c = coachGame(), ply = S.moves.length;
  try {
    const answer = await api.post("/api/coach/threat", { fen: S.fen });
    if (S && c.id === S.id && S.moves.length === ply) c.threat = { ...answer, ply };
  } catch (error) { toast(error.message, true); }
  draw(false);
}

function drawCoach() {
  const box = parts.coach, c = coach && S && coach.id === S.id ? coach : null;
  box.hidden = !(coachOn() || (c && (c.stopped || c.back)));
  if (box.hidden) return;
  const out = [el("h3", null, t("play.coach.title"), " ", helpButton("play_coach"))];
  if (isFocus() && !S.over) {  // phase 12, step 38: what the coach watches, and the question to ask before every move
    out.push(el("p", "focus-watch", t("learn.focus.watching", { name: unitName(focusGame.unit) })),
      el("p", "focus-ask hang", ...quoted(t("learn.units." + focusGame.unit.key + ".ask"))));
  }
  if (c && c.pending) {
    const lesson = c.pending.why ? sureLesson(c.pending.verdict) : [];  // phase 11: "Why?" (the right move stays yours to find)
    out.push(el("p", "pz-verdict bad", t("play.coach.sure")),
      el("div", "pz-actions", el("button", { class: "btn", type: "button", onclick: () => coachAnswer(true) }, t("play.coach.play_it")),
        el("button", { class: "btn primary", type: "button", onclick: () => coachAnswer(false) }, t("play.coach.take_back")),
        c.pending.verdict && c.pending.verdict.fen ? el("button", { class: "btn", type: "button",
          onclick: () => { c.pending.why = !c.pending.why; draw(false); } }, t(c.pending.why ? "play.coach.why_hide" : "play.coach.why")) : null));
    if (lesson.length) out.push(lessonBox(lesson, { title: false }));
  } else if (c && c.checking) {
    out.push(el("p", "note busy-text", t("play.coach.checking")));
  } else if (coachOn() && S.to_move === "user") {
    if (c && c.threat && c.threat.ply === S.moves.length) out.push(lessonBox(threatLesson(c.threat), { title: false }));
    else out.push(el("button", { class: "btn", type: "button", disabled: busy || null, onclick: askThreat }, t("play.coach.threat")));
  }
  if (c && (c.moves || c.stopped)) out.push(el("p", "fine", t("play.coach.counts", { moves: n(c.moves), stopped: n(c.stopped), back: n(c.back) })));
  box.replaceChildren(...out);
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
  parts.status.classList.toggle("busy-text", Boolean(S && !S.over && S.to_move !== "user"));  // the bot thinks (2026-12-12)
  parts.newButton.disabled = busy || !info;
  parts.endButton.disabled = busy || !S || Boolean(S.over);
  const playing = Boolean(S && !S.over);
  if (parts.setup) parts.setup.hidden = playing;
  if (parts.focusSetup) parts.focusSetup.hidden = playing || !focusUnit();
  if (parts.scoreCard) parts.scoreCard.hidden = playing || (choice && choice.mode === "ladder");
  parts.endButton.hidden = !playing;
  runClock();
  if (trainer()) drawTrainer();
  if (!S) return;
  if (S.over && inLadder() && !ladderGame.saved) saveLadder();
  const whiteToMove = S.turn ? S.turn === "white" : S.moves.length % 2 === 0;
  board.setFlip(S.user_color === "black");
  const c = coach && coach.id === S.id ? coach : null;
  const mine = c && c.pending ? c.pending.uci : sent;  // my move waits for "Play it" / "Take it back" (step 22) or the server
  if (mine) {
    const why = c && c.pending && c.pending.why && c.pending.verdict && c.pending.verdict.allowed;  // his answer, as an arrow
    const reply = why && why.moves && why.moves[0] ? why.moves[0][0] : null;
    board.set({ fen: placement(apply(position(S.board), mine)), last: mine,
      arrows: reply ? [{ from: reply.slice(0, 2), to: reply.slice(2, 4), kind: "bad", dashed: true }] : [] });
    board.disable();
  } else {
    const threat = c && c.threat && c.threat.uci && c.threat.ply === S.moves.length ? c.threat.uci : null;  // "What does he threaten?"
    board.set({ fen: S.board, last: S.last, check: S.check ? kingSquare(S.board, whiteToMove) : null,
      arrows: threat ? [{ from: threat.slice(0, 2), to: threat.slice(2, 4), kind: "bad", dashed: true }] : [] }, { animate, sound: animate });
    if (S.to_move === "user" && !busy && !quizWaits()) board.enable(S.legal.map(([u]) => u), onMove);
    else board.disable();
  }
  if (S.over && !lastOver) {
    playSound("end");
    if (catFace) catFace.mood(S.over.result === (S.user_color === "white" ? "1-0" : "0-1") ? "party" : "idle", 0);  // a win: a party
    if (S.moves.length >= 10) markToday("played");  // Today's second step
  }
  lastOver = Boolean(S.over);
  const style = t("play.styles." + S.style);
  const source = S.source && !S.playout ? " · " + (S.source === "book" ? t("play.from_book") : t("play.from_model")) : "";
  const name = S.bot === "hidden" ? t("play.hidden") : S.bot;
  parts.who.textContent = inLadder() ? t("play.ladder.who", { elo: ladderGame.elo })
    : (S.mode === "maia" ? t("play.who_maia", { bot: name }) : t("play.who", { bot: name, style })) + source;
  const list = [], start = S.start_ply || 0;
  S.moves.forEach((san, i) => {
    const ply = start + i;  // half-moves from the start of the game
    if (ply % 2 === 0) list.push(el("b", null, `${ply / 2 + 1}.`));
    else if (i === 0) list.push(el("b", null, `${(ply + 1) / 2}…`));
    list.push(el("span", null, san));
  });
  parts.moves.replaceChildren(...list);
  parts.moves.scrollTop = parts.moves.scrollHeight;
  if (!trainer()) { drawAsk(); drawCoach(); drawQuiz(); drawFocus(); }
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

// A finished ladder game joins the log once (app/ladder.py); a first win at a level earns its badge and picks the next.
async function saveLadder() {
  const g = ladderGame;
  g.saved = true;
  const mine = S.user_color === "white" ? "1-0" : "0-1";
  try {
    const data = await api.post("/api/ladder", { id: g.id, elo: g.elo, color: S.user_color, result: S.over.result,
      reason: S.over.reason, plies: S.moves.length, clock: g.clock });
    const outcome = S.over.result === "1/2-1/2" ? "draw" : S.over.result === mine ? "win" : "loss";
    const aborted = S.over.result === "*" && S.moves.length < 2;  // ended before it started: not logged (app/ladder.py)
    ladder = { data, last: aborted ? null : { elo: g.elo, outcome, badge: data.new_badge } };
    if (data.new_badge) celebrate({ big: true });  // a ladder level beaten for the first time
    if (data.new_badge && data.next) choice.level = data.next;
  } catch (error) {
    toast(error.message, true);
  }
  if (parts && parts.drawLadder) parts.drawLadder();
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
    if (catFace) catFace.mood("idle", 0);
  });
}

function tickClock() {
  if (!clock || !parts) return;
  const running = clock.since != null;
  const left = running ? clock.left - (performance.now() - clock.since) / 1000 : clock.left;
  parts.clock.hidden = false;
  parts.clock.textContent = mmss(left);
  parts.clock.classList.toggle("low", left < 10);
  if (catFace && running && left < 10 !== catClock) {  // 2026-12-12: the cat watches my clock when it runs low
    catClock = left < 10;
    catFace.mood(catClock ? "clock" : "idle", 0);
  }
  if (running && left <= 0) flag();
}

// My clock (a play-out's, or a ladder game's): it runs on my turns only.
function runClock() {
  if (clock && S && !S.over && S.to_move === "user" && !busy && clock.since == null) clock.since = performance.now();
  if (clock && (!S || S.over || S.to_move !== "user")) clock.since = null;
  clearInterval(ticker);
  ticker = clock && S && !S.over ? setInterval(tickClock, 200) : null;
  parts.clock.hidden = !clock;
  if (clock) tickClock();
}

function drawTrainer() {
  if (!po || !ctx.data || !ctx.data.playout) return;
  const box = parts.trainer, pos = po.pos;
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
