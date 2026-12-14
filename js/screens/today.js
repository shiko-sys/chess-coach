// Today: today's puzzles and the one thing to work on (the first weakness of the coach's notes and its number),
// with today's tasks from the coach's weekly plan. "Start puzzles" opens the puzzle board (#today/puzzles).

import { celebrate } from "../celebrate.js";
import * as api from "../api.js";
import { ago, arText, el, fixed, fmtDate, helpButton, iso, n, pct, quoted, svgEl, toast, toggle } from "../dom.js";
import { has, locale, openingAr, t } from "../i18n.js";
import { Board } from "../board.js";
import { didToday } from "../daily.js";
import { apply, blindPick, CALC_DEPTHS, CALC_DOWN, CALC_UP, calcItem, calcLevel, calcParts, day, finishLine, numbered, payloadState,
  placement, position, reviewCard, dueDay, startPuzzle, syncPayload, Trainer } from "../puzzles.js";
import { look } from "../look.js";
import { readCodes, showCodes } from "../sync.js";
import { beatDrop, HARD_PUZZLE, play as playSound } from "../sound.js";
import { threatText, whyText } from "../why.js";
import { lessonBox, moveText, pieceAt, puzzleLesson, reviewLesson, wantLesson } from "../lesson.js";
import * as AN from "./analysis.js";
import * as SP from "./sprint.js";
import * as DS from "./deep.js";
import * as DP from "../deep.js";
import { grew, laptopXp, reactRow, todayRow, XP, xpInfo } from "../cat.js";
import * as RUN from "../session.js";
import { loadProof } from "../proof.js";
import * as SS from "./session.js";
import { trainerOf } from "./skills.js";
import { ruleKey, threeThings, titleKey, trend } from "../three.js";
import { checkMark, shake, swapText } from "../motion.js";
import * as L from "../learn.js";
import * as LN from "./learn.js";

let ctx = null;
let trainer = null;
let trainerItems = null;
let trainerChoices = null;  // the repertoire choices the trainer was made with (trainer step 20)
let cur = null;          // the puzzle on the board (puzzles.startPuzzle)
let board = null;
let timer = null;
let lastAt = 0;
let keyHandler = null;
let blindTimer = null;   // blind puzzles: the countdown until the pieces go
let laptop = null;       // extras step 17: the cat's XP from the laptop-only trainers (cat.js laptopXp)
let xp = null;           // and everything the cat shows (cat.js xpInfo)
let deepState = null;    // trainer step 29: the long calculation's tries (deep.js), for Today's steps
let sessionLog = null;   // trainer step 31: Today's 20 minutes, the session log (session.js)

export function leave() {
  SP.leave();
  DS.leave();
  if (board) board.destroy();
  board = null;
  clearTimeout(timer);
  clearInterval(blindTimer);
  if (keyHandler) document.removeEventListener("keydown", keyHandler);
  keyHandler = null;
}

async function getTrainer() {
  if (ctx.quizDirty && ctx.data && !api.PHONE) {  // trainer step 13: a pop quiz missed in Play since the numbers were read
    ctx.quizDirty = false;
    try { ctx.data.quiz_puzzles = (await api.get("/api/coach/quiz_puzzles")).items; trainer = null; } catch (e) { /* next start */ }
  }
  const items = ctx.data && ctx.data.puzzles ? ctx.data.puzzles.items : null;
  if (!trainer || trainerItems !== items || trainerChoices !== ctx.data.repertoire_choices) {
    trainer = await new Trainer(ctx.data).load();
    trainerItems = items;
    trainerChoices = ctx.data.repertoire_choices;
    // a new calculation puzzle is made from its source (calcNew), so it isn't in the list until it's answered
    const known = (id) => trainer.items.some((p) => p.id === id) || (id.startsWith("calc:") && trainer.calcNew().some((p) => p.id === id));
    if (cur && !known(cur.p.id)) cur = null;
  }
  return trainer;
}

function leftToday() {
  const plan = trainer.plan();
  return plan.due.length + plan.fresh.length;
}

function refreshCount() {
  ctx.setCount(leftToday());
}

export async function render(main, context, sub) {
  ctx = context;
  if (!ctx.data) {
    main.append(el("header", "top", el("div", null, el("h1", null, t("today.title")))),
      el("div", "card empty-state", el("h2", null, t("app.not_ready")), el("p", null, t("app.not_ready_text"))));
    return;
  }
  await getTrainer();
  refreshCount();
  laptop = await laptopXp(ctx);
  xp = xpInfo(trainer.state, laptop);
  if (sub !== "puzzles" && sub !== "learn") practice = null;  // phase 12: a practice block ends when Today is left
  if (sub === "learn") return LN.render(main, ctx, trainer, startPractice);  // phase 12, step 36: learn the idea first
  if (sub === "puzzles") return renderPlayer(main);
  if (sub === "sprint" && SP.available(ctx)) return SP.render(main, ctx, trainer);  // extras step 24
  if (sub === "deep" && DS.available(ctx)) return DS.render(main, ctx);  // trainer step 29: think deep
  if (sub === "session") return SS.render(main, ctx);  // trainer step 31: Today's 20 minutes, its summary
  deepState = DS.available(ctx) ? await DP.loadState() : null;
  await loadProof(ctx);  // trainer step 31 (b): which trainers help (the session's time, its chips)
  sessionLog = await RUN.loadLog();
  renderOverview(main);
}

// ---------------------------------------------------------------- the overview
function greeting() {
  const h = new Date().getHours();
  return t("today.greeting." + (h < 12 ? "morning" : h < 18 ? "afternoon" : "evening"));
}

function headerRight() {
  if (api.PHONE) return el("div", "top-right", el("span", "status", el("i", "dot-ok"), t("sync.last", { when: ago(ctx.data.generated) })));
  const button = el("button", { class: "btn", type: "button" }, t("update.now"));
  const dot = el("i"), words = el("span");
  const status = el("span", "status", dot, words);
  const draw = (state) => {
    const u = state.update || {};
    button.disabled = Boolean(u.running);
    swapText(button, u.running ? t("update.running") : t("update.now"));  // the words swap in place (2026-12-12)
    const finished = u.finished || ctx.data.generated;
    dot.className = u.running ? "dot-run" : u.state === "failed" ? "dot-bad" : "dot-ok";
    words.className = u.running ? "busy-text" : "";  // kept between polls, so its light keeps passing
    words.textContent = u.running ? t("update.steps." + (u.key || "start")) : t("sync.last", { when: ago(finished) });
  };
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const answer = await api.post("/api/update");
      ctx.state.update = answer.update;
      draw(ctx.state);
      toast(t("update.background"));
      ctx.pollSoon();
    } catch (error) {
      toast(error.status === 409 ? t("update.busy") : error.message, true);
      button.disabled = false;
    }
  });
  const listener = (state) => { if (button.isConnected) draw(state); else ctx.onStatus.delete(listener); };
  ctx.onStatus.add(listener);
  draw(ctx.state);
  return el("div", "top-right", status, button);
}

// 2026-12-12: one short chess fact a day (the language file's list, the same one all day, a new one tomorrow).
function factLine(now) {
  const list = t("today.fact.list");
  if (!Array.isArray(list) || !list.length) return null;
  const dayNumber = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400000);
  return el("p", "fact", el("span", "fact-lbl", "★ " + t("today.fact.label")), " ", list[dayNumber % list.length]);
}

function renderOverview(main) {
  const now = new Date();
  main.append(el("header", "top",
    el("div", null, el("p", "kicker", `${now.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" })} · ${greeting()}`),
      el("h1", null, t("today.title")), factLine(now)),
    headerRight()));
  main.append(el("div", "today", stepsCard(), threeCard(), puzzlesCard(), trainersCard(), habitCard()));
}

// "Where do I start?" (the user, 2026-12-04): Today's 20 minutes (trainer step 31, screens/session.js) is the one start:
// its parts picked from every trainer by what costs me most and what is due, one Start button. Under it the weekly game
// plan (step 31 c: longer games, every loss reviewed, the stop rules my games show), ticked; before its first update,
// the old steps: a game against the bot (laptop) and a look at a game in Review.
function stepsCard() {
  const did = didToday();
  const extra = SS.weekRows(ctx, sessionLog) || [  // trainer step 31 (c): the weekly game plan, else the old steps
    api.PHONE ? null : extraStep("play", Boolean(did.played), () => ctx.go("play")),
    extraStep("review", Boolean(did.reviewed), () => ctx.go("review", api.PHONE ? "mistakes" : "games")),
  ].filter(Boolean);
  return SS.card(ctx, { trainer, deepState, log: sessionLog, streak: xp.streak, risk: !(xp.today > 0), extra,  // the cat counts the days in a row
    cat: look().cat ? todayRow(xp, grew(xp)) : null });  // extras step 17: the cat, its XP and its stage
}

function extraStep(key, done, go) {
  return el("div", "session-row" + (done ? " done" : ""), el("span", "step-num", done ? checkMark() : "•"),
    el("div", "step-text", el("b", null, t("today.steps." + key)), el("span", null, t("today.steps." + key + "_sub"))),
    el("button", { class: "btn small", type: "button", onclick: go }, done ? t("today.steps.again") : t("today.steps.go")));
}

// Trainer step 13: a habit question missed in Play's pop quiz comes back here when its FSRS card is due
// (quiz_habits.json); the question and its right answer are the newest update's (chess_coach/quiz.py).
function habitQuestion(h) {
  return h.kind === "share" ? t("play.quiz.habit_share", { type: (ctx.data.motif_labels || {})[h.motif] || h.motif })
    : t("play.quiz.habit_tilt", { tc: t("scopes." + h.tc) });
}

function habitCard() {
  if (api.PHONE || !(ctx.data.quiz || []).length) return null;
  const card = el("article", { class: "card", hidden: true });
  api.get("/api/coach/habits").then(({ cards }) => {
    const questions = new Map(ctx.data.quiz.map((q) => [q.id, q]));
    const id = Object.keys(cards || {}).find((k) => questions.has(k) && cards[k].c && dueDay(cards[k]) <= day());
    if (!id) return;
    const h = questions.get(id);
    const head = el("div", "card-head", el("div", null, el("h2", null, t("today.habit_title")), el("p", "sub", t("today.habit_sub"))),
      helpButton("pop_habit"));
    const pick = (choice) => {
      const right = choice === h.right, next = reviewCard(cards[id].c, right);
      api.post("/api/coach/habits", { id, card: next, right }).catch(() => {});  // right: the answer counts for the cat
      card.replaceChildren(head, el("p", null, habitQuestion(h)),
        el("p", "pz-verdict " + (right ? "good" : "bad"), t(right ? "play.quiz.habit_right" : "play.quiz.habit_wrong", { value: h.right })),
        el("p", "pz-note", t("today.habit_again", { date: fmtDate(next.due) })));
    };
    card.replaceChildren(head, el("p", null, habitQuestion(h)),
      el("div", "pz-actions", ...h.choices.map((c) => el("button", { class: "btn", type: "button", onclick: () => pick(c) }, c))));
    card.hidden = false;
  }).catch(() => {});
  return card;
}

function puzzlesCard() {
  const plan = trainer.plan(), set = trainer.set;
  const left = plan.due.length + plan.fresh.length, done = trainer.doneToday();
  const card = el("article", "card");
  card.append(el("div", "card-head", el("div", null, el("h2", null, t("today.puzzles")), el("p", "sub", t("today.puzzles_sub"))),
    helpButton("pz_today")));
  if (!trainer.items.length) {
    card.append(el("p", "fine", t("today.none")));
    return card;
  }
  const next = plan.due[0] || plan.fresh[0];
  const mini = el("div", "mini" + (left > 1 ? " pz-stack" : ""));  // more than one left: a small stack that fans out
  const info = el("div");
  if (next) {
    const b = new Board(mini, { coords: false, flip: next.color === "black" });
    b.set({ fen: next.board, last: next.last });
    const review = trainer.st(next);
    mini.append(el("span", "tag", el("i", { style: { background: KIND_COLORS[next.kind] } }),
      t("kinds." + next.kind + ".label") + (review ? " · " + t("puzzles.review") : "")));
    info.append(
      el("div", "big-num", n(left), el("small", null, t("today.count"))),
      el("div", "split",
        el("div", null, el("span", "lbl", t("today.new"), helpButton("pz_new", { per_day: set.new_per_day, days: set.days })), el("b", null, n(plan.fresh.length))),
        el("div", null, el("span", "lbl", t("today.due"), helpButton("pz_due")), el("b", null, n(plan.due.length))),
        el("div", null, el("span", "lbl", t("today.done")), el("b", null, n(done)))),
      el("div", "bar", el("i", { style: { width: Math.max(2, Math.round((done / Math.max(1, done + left)) * 100)) + "%" } })),
      el("button", { class: "btn primary big", type: "button", onclick: () => ctx.go("today", "puzzles") }, done ? t("today.continue") : t("today.start")),
      el("p", "fine", firstLine(next)));
  } else {
    const waiting = trainer.waiting();
    mini.append(el("div", "done-mark", checkMark("big")));
    info.append(el("div", "big-num done-title", t("today.all_done")),
      el("p", "fine", waiting.length ? t("today.all_done_sub", { when: waiting[0] === day(1) ? t("today.tomorrow") : fmtDate(waiting[0]) }) : t("today.no_reviews")));
    if (plan.unseen.length) {
      info.append(el("button", { class: "btn primary big", type: "button", onclick: () => { trainer.moreToday(); ctx.go("today", "puzzles"); } },
        t("puzzles.more", { n: Math.min(set.new_per_day, plan.unseen.length) })));
    }
  }
  card.append(...[el("div", "pz", mini, info), syncRow(), blindRow(), sprintRow()].filter(Boolean));  // append() writes a null as "null"
  if (set.top_motif && ctx.data.motif_labels && ctx.data.motif_labels[set.top_motif]) {
    const motif = ctx.data.motif_labels[set.top_motif].toLowerCase();
    card.append(el("div", "pz-foot", el("span", "spark", "✦"),
      el("span", null, t("today.motif", { motif })), helpButton("top_motif", { motif })));
  }
  return card;
}

// Puzzle progress between the phone and the laptop (trainer step 4): the phone shows its new answers as QR codes, the
// laptop reads them with its camera. The laptop's answers reach the phone with every publish.
function syncRow() {
  const button = api.PHONE
    ? el("button", { class: "btn small", type: "button", onclick: () => showCodes(syncPayload(trainer.state, ctx.data.puzzle_progress)).catch((e) => toast(e.message, true)) }, t("psync.send"))
    : el("button", { class: "btn small", type: "button", onclick: () => readCodes(fromPhone) }, t("psync.get"));
  return el("div", "pz-sync", button, helpButton("psync"));
}

// Extras step 24: the puzzle sprint, a race with Lichess puzzles (it never moves the rating or the repeats).
function sprintRow() {
  if (!SP.available(ctx)) return null;
  const best = SP.bestOf(trainer);
  return el("div", "pz-sync", el("button", { class: "btn small", type: "button", onclick: () => ctx.go("today", "sprint") }, "⚡ " + t("sprint.title")),
    el("span", "fine", best ? t("sprint.best_any", { n: n(best) }) : t("sprint.sub")), helpButton("sprint", SP.helpVars(trainer)));
}

// Blind puzzles (trainer step 16, built in step 21): the same switch as in Settings > Look, which also sets how often
// and how long the pieces stay.
function blindRow() {
  const L = look();
  return el("div", "pz-sync", toggle(L.blind, (on) => ctx.saveSettings({ look: { blind: on } }).catch((e) => toast(e.message, true)),
    { "aria-label": t("today.blind") }), el("span", null, t("today.blind")),
  helpButton("blind_pz", { every: L.blind_every, secs: L.blind_secs }));
}

async function fromPhone(payload) {
  const remote = payloadState(payload);
  const have = new Set(trainer.items.map((p) => p.id));
  const lost = Object.keys(remote.p).filter((id) => !have.has(id));
  const calcs = lost.filter((id) => id.startsWith("calc:lichess:"));  // calculation puzzles made from Lichess puzzles
  const missing = [...new Set([...lost.filter((id) => id.startsWith("lichess:")), ...calcs.map((id) => calcParts(id)[0])])].map((id) => id.slice(8));
  if (missing.length) {  // Lichess puzzles tried on the phone: the laptop makes them from its own download
    const answer = await api.get("/api/lichess?ids=" + encodeURIComponent(missing.join(",")));
    const byId = new Map((answer.items || []).map((p) => [p.id, p]));
    remote.keep = Object.fromEntries(lost.filter((id) => byId.has(id)).map((id) => [id, byId.get(id)]));
    for (const id of calcs) {
      const [src, depth] = calcParts(id), item = byId.has(src) ? calcItem(byId.get(src), depth) : null;
      if (item) remote.keep[id] = item;
    }
  }
  const got = trainer.merge(remote);
  await trainer.save();
  refreshCount();
  ctx.go("today");
  return { n: got.added + (got.ao || 0), runs: got.runs || 0 };  // runs: the puzzle sprint's (24); ao: After the opening (17)
}

const KIND_COLORS = { missed: "var(--brilliant)", instead: "var(--bad)", punish: "var(--great)", lichess: "var(--accent)",
  foresight: "var(--warn)", endgame: "var(--good)", rep: "var(--win)", calc: "var(--tc-blitz)", quiz: "var(--great)",
  threat: "var(--tc-rapid)" };

// The line under Today's puzzle card about the first puzzle: its game, or for a Lichess puzzle its rating and theme.
function firstLine(next) {
  if (next.kind === "calc") return t("today.first_calc", { n: next.depth });
  if (next.kind === "lichess") return t("today.first_lichess", { rating: n(next.rating), theme: t("lichess.groups." + next.group) });
  if (next.kind === "foresight") return next.games ? t("today.first_foresight", { n: n(next.games) }) : t("today.first_foresight_li", { n: n(next.lichess) });
  if (next.kind === "rep") return t("today.first_rep", { n: n(next.games), move: next.move_number });
  if (next.kind === "quiz") return t("today.first_quiz", { bot: next.bot || "?", move: next.blunder_san || "?" });
  const days = Math.round((new Date(day() + "T00:00:00") - new Date(next.date + "T00:00:00")) / 86400000);
  const when = days === 0 ? "today" : days === 1 ? "yesterday" : "on " + fmtDate(next.date, { day: "numeric", month: "short" });
  return t("today.first", { tc: next.time_class, when, opponent: next.opponent,
    rating: next.opp_rating ? ` (${n(next.opp_rating)})` : "", color: t("puzzles." + next.color) });
}

// Phase 11 (step 34): "3 things this week" (ui/js/three.js): the three skills that cost me most in my main time class,
// each with what it is, why it matters (a number from my games and one of them opened at that move) and how to work on
// it (a rule and the trainer's button), with a strength next to them. It replaces the coach's old focus and plan cards.
function threeCard() {
  const S = ctx.data.skills, three = S && S.cost ? threeThings(S) : null;
  if (!three) return null;
  const units = LN.unitsOf(ctx, trainer);  // phase 12: a tactics item whose pattern has a unit opens it
  const learnable = (it) => { const u = it.key === "tactics" && it.type ? L.unitOfMotif(it.type[0]) : null; return u && units.includes(u) ? u : null; };
  const labels = ctx.data.motif_labels || {}, tc = t("scopes." + three.tc);
  const card = el("article", "card three");
  card.append(el("div", "card-head", el("div", null, el("h2", null, t("three.title")),
    el("p", "sub", t("three.sub", { tc, days: S.rules.days }))), helpButton("skill_cost", { days: S.rules.days })));
  const list = el("ol", "three-list");
  three.items.forEach((it, i) => {
    const why = [t("three.why", { points: fixed(it.points, 1), tc })];
    if (it.key === "openings" && it.family) why.push(t("three.why_family", { family: openingAr(it.family[0]) || it.family[0], share: it.family[1] }));
    else if (it.type && it.type[0] !== "other") why.push(t("three.why_type", { type: String(labels[it.type[0]] || it.type[0]).toLowerCase(), share: it.type[1] }));
    const ex = it.example, go = trainerOf(it.key, ctx);
    const exText = ex ? t("three.example", { date: fmtDate(ex.date, { day: "numeric", month: "short" }),
      move: `${Math.ceil(ex.ply / 2)}${ex.ply % 2 ? "." : "..."} ${ex.san}` }) : null;
    const exNode = !ex ? null : api.PHONE ? el("p", "fine", exText) : el("button", { class: "link three-game", type: "button",
      onclick: () => { ctx.openGame = { id: ex.id, ply: ex.ply }; ctx.go("review", "games"); } }, exText);
    list.append(el("li", "three-item",
      el("div", "three-what", el("span", "three-num", String(i + 1)),
        el("div", null, el("h3", null, t(titleKey(it))), el("span", "three-skill", t("skills.names." + it.key)))),
      el("div", "three-why", el("span", "three-lbl", t("three.why_label")), ...why.map((w) => el("p", null, w)), exNode),
      trendBox(trend(S, three.tc, it.key)),
      el("div", "three-how", el("span", "three-lbl", t("three.how_label")), el("p", "hang", ...quoted(t(ruleKey(it, has)))),
        el("div", "three-go",
          go ? el("button", { class: "btn small primary", type: "button", onclick: () => ctx.go(go[0], go[1]) }, t("skills.go." + go[2].split(".").pop())) : null,
          learnable(it) ? el("button", { class: "btn small", type: "button",  // phase 12: learn the idea behind it first
            onclick: () => { ctx.learnUnit = learnable(it).key; ctx.go("today", "learn"); } }, t("three.learn")) : null))));
  });
  card.append(list);
  const st = three.strength;
  if (st) card.append(el("p", "three-strength", el("span", "chip good", t("three.strength")), " ",
    st.score != null ? t("three.strength_score", { skill: t("skills.names." + st.key), score: Math.round(st.score) })
      : t("three.strength_cost", { skill: t("skills.names." + st.key), points: fixed(st.points, 1), tc })));
  return card;
}

// The last 8 weeks of a skill as small bars (lower is better), the newest on the end.
function trendBox(weeks) {
  const known = weeks.filter((w) => w.rate != null);
  if (known.length < 3) return null;
  const top = Math.max(...known.map((w) => w.rate)) || 1;
  const svg = svgEl("svg", { viewBox: "0 0 80 24", class: "three-spark", "aria-hidden": "true" });
  weeks.forEach((w, i) => {
    if (w.rate == null) return;
    const h = Math.max(2, Math.round((w.rate / top) * 22));
    svg.append(svgEl("rect", { x: i * 10 + 1, y: 24 - h, width: 7, height: h, rx: 1.5, class: i === weeks.length - 1 ? "now" : "" }));
  });
  return el("div", "three-trend", svg, el("span", null, t("three.trend")));
}

// Phase 11 (step 34): every trainer in one place, by what it trains (the rarely used ones lived on many screens).
const TRAINER_GROUPS = [
  ["tactics", [["learn", "today", "learn"], ["puzzles", "today", "puzzles"], ["sprint", "today", "sprint"], ["deep", "today", "deep"]]],
  ["openings", [["repertoire", "review", "openings"], ["after", "review", "after"], ["plans", "review", "plans"], ["guess", "review", "guess"]]],
  ["endgames", [["finish", "play", "finish"], ["save", "play", "save"], ["endgames", "play", "endgames"]]],
  ["games", [["ladder", "play", ""], ["quiz", "play", ""], ["scout", "review", "scout"], ["analysis", "review", "analysis"]]],
];

// Trainer step 13: a game against Gojo bot with the pop quiz switched on.
const quizMe = () => ctx.saveSettings({ training: { pop_quiz: true } }).then(() => { ctx.quizMe = true; ctx.go("play"); }).catch(() => {});

function trainersCard() {
  const bot = !api.PHONE && Boolean((ctx.state.bot || {}).installed);
  const can = (key, screen) => {
    if (api.PHONE && (screen === "play" || ["guess", "scout", "analysis", "deep"].includes(key))) return false;
    if (key === "learn") return LN.unitsOf(ctx, trainer).length > 0;  // phase 12, step 36
    if (key === "sprint") return SP.available(ctx);
    if (key === "deep") return DS.available(ctx);
    if (["finish", "save"].includes(key)) return bot && Boolean(ctx.data.playout);
    if (key === "ladder" || key === "quiz" || key === "endgames") return bot || (key === "endgames" && !api.PHONE);
    return true;
  };
  const groups = TRAINER_GROUPS.map(([group, list]) => [group, list.filter(([key, screen]) => can(key, screen))]).filter(([, list]) => list.length);
  if (!groups.length) return null;
  return el("article", "card trainers",
    el("div", "card-head", el("div", null, el("h2", null, t("today.trainers.title")), el("p", "sub", t("today.trainers.sub")))),
    ...groups.map(([group, list]) => el("div", "tr-group", el("span", "tr-lbl", t("today.trainers.groups." + group)),
      el("div", "tr-tiles", ...list.map(([key, screen, sub]) => el("button", { class: "tr-tile", type: "button",
        onclick: () => (key === "quiz" ? quizMe() : sub ? ctx.go(screen, sub) : ctx.go(screen)) }, t("today.trainers.names." + key)))))),
    el("p", "tr-foot", el("button", { class: "link", type: "button", onclick: () => ctx.go("progress", "coach") }, t("today.trainers.notes"))));
}

// ---------------------------------------------------------------- the puzzle board
let headLine = null;
// Phase 12, step 36: a unit's practice block in this player: its puzzles in order, then the block's result.
// asked / said: step 37's questions before the move and how many I got; added: similar positions that joined the block.
let practice = null;  // { unit, list, at (answered), right, was (learned before the block), asked, said, added }

const newPractice = (unit, list, was) => ({ unit, list, at: 0, right: 0, was, asked: 0, said: 0, added: 0 });

export function startPractice(unit, list) {
  const was = L.progress(unit, trainer.state.log || [], LN.knownPuzzles(trainer)).learned;
  practice = newPractice(unit, list, was);
  cur = null;
  ctx.go("today", "puzzles");
}

function renderPlayer(main) {
  headLine = el("span", "chip accent");
  const back = practice ? () => { practice = null; ctx.go("today", "learn"); } : () => ctx.go("today");
  main.append(el("header", "top",
    el("div", null, el("p", "kicker", practice ? t("learn.practice_kicker") : t("puzzles.kicker")),
      el("h1", null, practice ? t("learn.units." + practice.unit.key + ".title") : t("today.puzzles"))),
    el("div", "top-right", headLine, el("button", { class: "btn small ghost", type: "button", onclick: back }, practice ? t("learn.back") : t("puzzles.back")))));
  const boardBox = el("div", "pz-board");
  const panel = el("div", "card pz-panel");
  main.append(el("div", "pz-layout", boardBox, panel));
  board = new Board(boardBox);
  if (!cur || (cur.answer && cur.seen)) loadNext();
  if (cur) cur.seen = Boolean(cur.answer);
  if (cur && cur.blind && !cur.blind.hidden) cur.blind.started = false;  // the countdown starts again
  keyHandler = (event) => {
    if (!cur || !cur.answer || (event.target.closest && event.target.closest("input, select, textarea"))) return;
    if (event.key === "ArrowLeft") { stepTo(cur.at - 1); event.preventDefault(); }
    if (event.key === "ArrowRight") { stepTo(cur.at + 1); event.preventDefault(); }
  };
  document.addEventListener("keydown", keyHandler);
  draw(panel, boardBox);
}

function loadNext() {
  const p = practice ? practice.list[practice.at] || null : trainer.next();
  cur = p ? startPuzzle(p) : null;
  if (cur && p.kind === "threat") cur.th = { done: false };  // trainer step 29: his threat first, then my move
  const lk = look();
  if (cur && lk.blind && blindPick(p, lk.blind_every)) cur.blind = { secs: lk.blind_secs, left: lk.blind_secs, hidden: false };
  // phase 12, step 37: in a practice block, say it before you play it (learn.js sayQuestion)
  const say = cur && practice && !cur.blind && p.kind !== "calc" ? L.sayQuestion(p, position(p.board)) : null;
  if (say) cur.say = { ...say, done: false };
  lastAt = 0;
}

// A blind puzzle: the pieces stay for a few seconds (Settings > Look), then only the squares and coordinates stay.
function startBlind() {
  const c = cur;
  clearInterval(blindTimer);
  c.blind.started = true;
  c.blind.left = c.blind.secs;
  blindTimer = setInterval(() => {
    if (cur !== c || !board || c.answer) { clearInterval(blindTimer); return; }
    c.blind.left -= 1;
    const note = document.querySelector(".pz-blind-left");
    if (c.blind.left > 0) { if (note) note.textContent = t("puzzles.blind_left", { n: c.blind.left }); return; }
    hidePieces();
  }, 1000);
}

function hidePieces() {
  clearInterval(blindTimer);
  if (!cur || !cur.blind) return;
  cur.blind.hidden = true;
  cur.t0 = Date.now();
  draw();
}

function updateHead() {
  if (!headLine) return;
  const done = trainer.doneToday(), left = leftToday();
  headLine.textContent = practice ? t("learn.block_head", { at: Math.min(practice.at + 1, practice.list.length), n: practice.list.length })
    : t("puzzles.progress", { done: n(done), total: n(done + left) });
  refreshCount();
}

function draw(panel = document.querySelector(".pz-panel"), boardBox = document.querySelector(".pz-board")) {
  updateHead();
  ctx.busyScreen = Boolean(cur && !cur.answer);
  if (!cur) {
    boardBox.hidden = true;
    panel.replaceChildren(...doneCard());
    return;
  }
  boardBox.hidden = false;
  drawBoard(false);
  panel.replaceChildren(...(cur.answer ? afterPanel() : beforePanel()));
  if (cur.blind && !cur.blind.hidden && !cur.blind.started && !cur.answer) startBlind();
}

// Before the answer a calculation puzzle shows its start (the written moves are played in your head) and a blind one,
// once the pieces have gone, an empty board; both take moves by squares (board.blind).
function drawBoard(animate) {
  const p = cur.p, calc = p.kind === "calc";
  board.setFlip(p.color === "black");
  const hidden = Boolean(cur.blind && cur.blind.hidden);
  board.blind = !cur.answer && (calc || hidden);
  if (!cur.answer) {
    const shown = calc ? cur.start : hidden ? {} : cur.pos;
    board.set({ fen: placement(shown), last: calc ? p.last : cur.last, arrows: hidden ? [] : [...threatArrows(cur), ...sayArrows(cur)],
      marks: sayMarks(cur) }, { animate: animate && !hidden, sound: animate });
    if (cur.busy || (cur.blind && !hidden)) board.disable();
    else if (cur.say && !cur.say.done) board.pick(onSay);  // phase 12, step 37
    else if (cur.th && !cur.th.done) board.enable(p.threat.legal.map(([u]) => u), onThreat);
    else board.enable(cur.node.legal.map(([u]) => u), onMove);
    return;
  }
  board.disable();
  const pos = cur.positions[cur.at];
  const prev = cur.line[cur.at - 1];
  const lastUci = prev ? prev.uci : p.last;
  const state = { fen: placement(pos), arrows: [], marks: {} };
  if (lastUci) {
    if (prev && prev.who === "you") state.marks = { [lastUci.slice(0, 2)]: "good", [lastUci.slice(2, 4)]: "good" };
    else state.last = lastUci;
  }
  const next = cur.line[cur.at];
  const arrow = (uci, kind, dashed) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), kind, dashed });
  if (cur.wrong && cur.at === cur.wrong.at) {
    state.arrows.push(arrow(cur.wrong.uci, "bad", true));
    if (next) state.arrows.push(arrow(next.uci, "", false));
    if (p.mistake && cur.at === 0 && cur.wrong.uci !== p.mistake) state.arrows.push(arrow(p.mistake, "bad", true));
  } else if (p.mistake && cur.at === 0) {  // a mistake you haven't made yet: the likely mistake, and the answer
    state.arrows.push(arrow(p.mistake, "bad", true));
    if (next) state.arrows.push(arrow(next.uci, "", false));
  } else if (next) {
    state.arrows.push(arrow(next.uci, cur.at % 2 === 0 ? "" : "mine", cur.at % 2 === 1));
  }
  board.set(state, { animate, sound: animate });
}

// Trainer step 29, "What does he want?": his move as if it were his turn, judged; then the board takes my move, with
// his real threat drawn (and my guess, when it was another move).
function onThreat(uci) {
  if (!cur || !cur.th || cur.th.done) return;
  const c = cur, th = c.p.threat;
  c.th = { done: true, uci, right: th.right.includes(uci), san: (th.legal.find(([u]) => u === uci) || [uci, uci])[1] };
  playSound(c.th.right ? "end" : "move");
  drawBoard(false);
  document.querySelector(".pz-panel").replaceChildren(...beforePanel());
}

// Phase 12, step 37: the answer to "say it first": one tap; the move's time starts after it.
function onSay(square) {
  const c = cur;
  if (!c || !c.say || c.say.done) return;
  c.say.done = true;
  c.say.right = c.say.answers.includes(square);
  if (practice) { practice.asked += 1; if (c.say.right) practice.said += 1; }
  playSound(c.say.right ? "end" : "move");
  c.t0 = Date.now();
  drawBoard(false);
  document.querySelector(".pz-panel").replaceChildren(...beforePanel());
}

const sayArrows = (c) => (c.say && c.say.done && c.say.kind === "his"
  ? [{ from: c.say.uci.slice(0, 2), to: c.say.uci.slice(2, 4), kind: "bad", dashed: true }] : []);
const sayMarks = (c) => (c.say && c.say.done && c.say.kind === "mine" ? Object.fromEntries(c.say.answers.map((sq) => [sq, "good"])) : {});

function sayPanel() {
  const c = cur, p = c.p;
  return [tag(p, trainer.st(p)), el("p", "pz-prompt", t("learn.say." + c.say.kind)),
    el("p", "pz-turn", t("puzzles.to_move", { color: t("puzzles." + p.color), move: moveNumber(c) })), el("p", "pz-meta", metaLine(p)),
    el("p", "pz-hint", t("learn.say.tap")),
    el("div", "pz-actions", el("button", { class: "btn", type: "button", onclick: () => { c.say = null; draw(); } }, t("learn.say.skip")))];
}

// What the tap said, in words: his threat as a move ("his queen takes the pawn on f7, check"), my target as a piece.
function sayResult(c) {
  const s = c.say, p = c.p, solver = p.color === "black" ? "b" : "w";
  if (s.kind === "his") {
    const move = moveText({ fen: s.fen, uci: s.uci, san: s.san }, solver);
    return el("p", "pz-note say-" + (s.right ? "good" : "bad"), t(s.right ? "learn.say.right_his" : "learn.say.wrong_his", { move }));
  }
  const pos = position(p.board), targets = s.answers.map((sq) => pieceAt(pos[sq], sq, solver)).join(t("learn.say.or"));
  return el("p", "pz-note say-" + (s.right ? "good" : "bad"), t(s.right ? "learn.say.right_mine" : "learn.say.wrong_mine", { piece: targets }));
}

function threatArrows(c) {
  if (!c.th || !c.th.done) return [];
  const th = c.p.threat, arrow = (uci, kind, dashed) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), kind, dashed });
  return [arrow(th.best, "bad", false), ...(c.th.uci && c.th.uci !== th.best ? [arrow(c.th.uci, "", true)] : [])];
}

function onMove(uci, { dropped } = {}) {
  if (!cur) return;
  const c = cur, node = c.node;
  const legal = node.legal.find(([u]) => u === uci);
  c.pos = apply(c.pos, uci);
  c.moves.push({ uci, san: legal ? legal[1] : uci, who: "you" });
  c.last = uci;
  const right = node.right.includes(uci);
  const branch = right && node.branches ? node.branches[uci] : null;
  if (c.p.kind === "calc") { finish(right, uci, branch); return; }  // one move to find
  const hidden = Boolean(c.blind && c.blind.hidden);  // a blind puzzle: the board stays empty, the moves are written
  board.set({ fen: placement(hidden ? {} : c.pos), last: uci }, { animate: !dropped && !hidden, sound: true });
  if (branch && branch.next && branch.line.length > 1) {
    c.busy = true;
    board.disable();
    document.querySelector(".pz-panel").replaceChildren(...beforePanel());
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (cur !== c || !board) return;
      const [reply, replySan] = branch.line[1];
      c.pos = apply(c.pos, reply);
      c.moves.push({ uci: reply, san: replySan, who: "reply" });
      c.last = reply;
      c.node = branch.next;
      c.step += 1;
      c.busy = false;
      c.hint = null;
      board.set({ fen: placement(hidden ? {} : c.pos), last: reply }, { animate: !hidden, sound: true });
      board.enable(c.node.legal.map(([u]) => u), onMove);
      document.querySelector(".pz-panel").replaceChildren(...beforePanel());
    }, 650);
    return;
  }
  finish(right, uci, branch);
}

function finish(right, uci, branch) {
  clearInterval(blindTimer);
  const rating = trainer.rating().r;
  const th = cur.th ? Boolean(cur.th.right) : null, both = right && th !== false;  // "What does he want?": both parts
  const result = trainer.answer(cur.p, both, (Date.now() - cur.t0) / 1000, { blind: Boolean(cur.blind), threat: th });
  if (practice && practice.list[practice.at] && practice.list[practice.at].id === cur.p.id) {  // phase 12: the block moves on
    practice.at += 1;
    if (both) practice.right += 1;
    else if (practice.added < L.MORE_LATER) {  // step 37: a similar position joins the end of the block
      const known = LN.knownPuzzles(trainer), have = practice.list.map((x) => x.id);
      const skip = [...have, ...L.examples(practice.unit, [...known.values()]).map((x) => x.id)];
      const more = L.practiceSet(practice.unit, [...known.values()], { st: (x) => trainer.st(x), log: trainer.state.log || [],
        near: (list, k) => trainer.near(list, k), skip, n: 1 })[0];
      if (more) { practice.list.push(more); practice.added += 1; cur.moreLater = true; }
    }
  }
  cur.answer = { uci, right: both, move: right, before: result.before, after: result.after, rating: result.rating, calc: result.calc };
  // extras step 18: a hard puzzle solved (a Lichess one 200+ above my puzzle rating), or the Brilliant I missed in my
  // game found (its puzzle): the beat-drop
  const above = cur.p.rating ? Math.round(cur.p.rating - rating) : 0;
  cur.answer.hard = both && (cur.p.kind === "missed" || above >= HARD_PUZZLE) ? { above: cur.p.kind === "missed" ? 0 : above } : null;
  if (look().cat) {  // extras step 17: the cat reacts, once (the panel can be drawn again)
    const info = xpInfo(trainer.state, laptop);
    cur.answer.cat = { stage: info.stage, mood: cur.answer.hard ? "party" : both ? "happy" : uci ? "shocked" : "idle",
      xp: both ? XP.puzzle_right : XP.puzzle_wrong, grewTo: grew(info) ? info.stage : null };
  }
  finishLine(cur, right, uci, branch);
  lastAt = cur.at;
  if (cur.answer.hard) { beatDrop(); celebrate({ big: true }); }
  else playSound(both ? "end" : "move");
  draw();
  if (uci && !both) shake(document.querySelector(".pz-board"));  // a wrong move: the board gives a small shake
}

function giveUp() {
  clearTimeout(timer);
  cur.busy = false;
  finish(false, null, null);
}

function stepTo(at) {
  if (!cur || !cur.answer) return;
  const next = Math.max(0, Math.min(cur.line.length, at));
  const forward = next === lastAt + 1;
  cur.at = next;
  lastAt = next;
  drawBoard(forward);
  const stepper = document.querySelector(".pz-stepper");
  if (stepper) stepper.replaceWith(makeStepper());
}

function metaLine(p) {
  if (p.kind === "calc") return metaLine({ ...p, kind: p.src_kind });  // the puzzle it was made from
  if (p.kind === "rep") return t("puzzles.meta_rep", { n: n(p.games), opening: p.opening ? " · " + (openingAr(p.opening) || p.opening) : "" });
  if (p.kind === "quiz") return t("puzzles.meta_quiz", { date: fmtDate(p.date), bot: p.bot || "?" });
  if (p.kind === "lichess") return t("puzzles.meta_lichess", { rating: n(p.rating), theme: t("lichess.groups." + p.group) });
  if (p.kind === "foresight") {
    const opening = p.opening ? " · " + (openingAr(p.opening) || p.opening) : "";
    return p.games ? t("puzzles.meta_foresight", { n: n(p.games), opening }) : t("puzzles.meta_foresight_li", { n: n(p.lichess), opening });
  }
  return t("puzzles.meta", { tc: p.time_class.charAt(0).toUpperCase() + p.time_class.slice(1), control: p.control,
    date: fmtDate(p.date), opponent: p.opponent, rating: p.opp_rating ? ` (${n(p.opp_rating)})` : "" });
}

function tag(p, review) {
  return el("span", "chip", el("i", { class: "kind-dot", style: { background: KIND_COLORS[p.kind] } }),
    t("kinds." + p.kind + ".label") + (review ? " · " + t("puzzles.review") : ""));
}

// The move being found: a calculation puzzle's comes after its written half-moves.
const moveNumber = (c) => c.p.move_number + (c.p.kind === "calc" ? c.p.depth / 2 : c.step - 1);
const writtenMoves = (c, moves) => moves.map((m, i) => numbered({ p: c.p, line: moves }, i)).join(" ");

function beforePanel() {
  const c = cur, p = c.p, calc = p.kind === "calc";
  if (c.say && !c.say.done) return sayPanel();  // phase 12, step 37
  if (c.th && !c.th.done) return threatPanel();
  const color = t("puzzles." + p.color);
  const hidden = Boolean(c.blind && c.blind.hidden), squares = calc || hidden;
  const prompt = calc ? t("kinds.calc.prompt", { n: p.depth }) : c.step > 1 ? t("puzzles.keep_going", { step: c.step, max: trainer.set.max_moves })
    : p.kind === "threat" ? t("kinds.threat.prompt_move") : t("kinds." + p.kind + ".prompt");
  const hint = c.busy ? t("puzzles.answering") : c.blind && !hidden ? t("puzzles.blind_look")
    : squares ? t("puzzles.tap_from") : t("puzzles.tap_piece", { color: color.toLowerCase() });
  const out = [tag(p, trainer.st(p)), ...(c.th ? threatResult(c) : []), ...(c.say ? [sayResult(c)] : []), el("p", "pz-prompt", prompt)];
  if (calc) out.push(el("p", "pz-written", el("b", null, t("puzzles.calc_after")), " ", writtenMoves(c, c.moves)));
  out.push(el("p", "pz-turn", t("puzzles.to_move", { color, move: moveNumber(c) })), el("p", "pz-meta", metaLine(p)));
  if (c.blind && !hidden) {
    out.push(el("p", "pz-written", el("b", null, t("puzzles.blind_title")), " ",
      el("span", "pz-blind-left", t("puzzles.blind_left", { n: c.blind.left })), " ", helpButton("blind_pz", { every: look().blind_every, secs: c.blind.secs })));
  } else if (hidden) {
    out.push(el("p", "pz-written", el("b", null, t("puzzles.blind_title")), " ",
      c.moves.length ? t("puzzles.blind_moves", { moves: writtenMoves(c, c.moves) }) : t("puzzles.blind_go")));
  }
  out.push(hintLine(hint, color, squares));
  const actions = el("div", "pz-actions");
  if (c.blind && !hidden) actions.append(el("button", { class: "btn primary", type: "button", onclick: hidePieces }, t("puzzles.blind_ready")));
  actions.append(el("button", { class: "btn", type: "button", onclick: giveUp, disabled: c.busy || null }, t("puzzles.show")));
  out.push(actions);
  return out;
}

// Trainer step 29: the first part of "What does he want?": his pieces move, as if it were his turn.
function threatPanel() {
  const c = cur, p = c.p, his = t("puzzles." + (p.color === "white" ? "black" : "white"));
  return [tag(p, trainer.st(p)), el("p", "pz-prompt", t("kinds.threat.prompt"), " ", helpButton("threat_pz")),
    el("p", "pz-turn", t("puzzles.threat_turn", { color: his })), el("p", "pz-meta", metaLine(p)),
    hintLine(t("puzzles.tap_piece", { color: his.toLowerCase() }), his),
    el("div", "pz-actions", el("button", { class: "btn", type: "button", onclick: giveUp }, t("puzzles.show")))];
}

// What he wants, in the words of Play's "What does he threaten?", and whether my move on his side was it.
function threatWords(p) {
  const lesson = wantLesson(p);  // phase 11: in words
  return lesson ? lesson[0].text.filter(Boolean) : threatText({ facts: p.threat.facts, san: p.threat.san });
}

function threatResult(c) {
  const th = c.p.threat;  // his move has no number: it is "as if it were his turn"
  const said = c.th.right ? t("puzzles.threat_right", { move: c.th.san }) : t("puzzles.threat_wrong", { move: th.san, mine: c.th.san });
  return [el("p", "pz-verdict " + (c.th.right ? "good" : "bad"), said), ...threatWords(c.p).map((line) => el("p", "pz-note", line))];
}

// The hint under the prompt follows the board: pick up a piece, put it down, or "that piece can't move". With moves by
// squares (calculation, blind): the square picked, or "that move isn't possible".
function hintLine(text, color, squares = false) {
  const line = el("p", "pz-hint", text);
  if (board) {
    board.onSelect = (square, why) => {
      if (cur && cur.busy) return;
      if (squares) {
        line.textContent = square ? t("puzzles.tap_to", { square }) : why === "illegal" ? t("puzzles.illegal") : t("puzzles.tap_from");
        return;
      }
      line.textContent = square ? t("puzzles.tap_square") : why === "no-move" ? t("puzzles.no_move")
        : t("puzzles.tap_piece", { color: color.toLowerCase() });
    };
  }
  return line;
}

function afterPanel() {
  const c = cur, p = c.p, a = c.answer;
  const white = p.color === "white";
  const moveNo = moveNumber(c);
  const label = (san) => `${moveNo}${white ? "." : "..."} ${san}`;
  const lines = c.node.lines || p.lines;
  const out = [tag(p, a.before)];
  let verdict, detail = null;
  if (a.right) {
    verdict = [t("puzzles.right"), "good"];
    detail = c.step > 1 ? t("puzzles.found_all", { n: c.step })
      : p.kind === "calc" ? t("puzzles.calc_right", { move: label(c.moves[c.moves.length - 1].san), n: p.depth })
      : p.kind === "foresight" ? t("puzzles.fs_right", { move: label(c.moves[0].san) })
      : p.kind === "rep" ? t(p.learn ? "puzzles.learn_right" : "puzzles.rep_right", { move: label(c.moves[0].san) })
      : p.kind === "endgame" ? t("puzzles.eg_right", { move: label(c.moves[0].san), result: t("eg.results." + p.tb.goal) })
      : p.right.length > 1 ? t("puzzles.one_of_two", { move: label(c.moves[0].san) }) : t("puzzles.best", { move: label(c.moves[0].san) });
  } else if (a.uci == null) {
    verdict = [t("puzzles.shown"), "bad"];
  } else {
    verdict = [t("puzzles.wrong"), "bad"];
    const line = lines.find(([u]) => u === a.uci);
    const where = c.step > 1 ? t("puzzles.step", { step: c.step }) : "";
    const tbResult = p.kind === "endgame" && line ? ({ 100: "win", 50: "draw", 0: "loss" })[line[2]] : null;
    detail = tbResult ? el("span", null, t("puzzles.eg_wrong", { move: label(c.wrong.san), result: t("eg.results." + tbResult) }), " ", helpButton("tablebase"))
      : el("span", null, where + (line
      ? t("puzzles.kept", { move: label(c.wrong.san), mine: pct(line[2] / 100), best: pct(lines[0][2] / 100) })
      : t("puzzles.worse", { move: label(c.wrong.san) })), " ", line ? helpButton("win_chance") : null);
  }
  if (p.kind === "threat") {  // trainer step 29: his threat, then my move; right = both
    verdict = a.right ? [t("puzzles.right"), "good"] : !c.th.done ? [t("puzzles.shown"), "bad"]
      : a.move ? [t("puzzles.threat_half"), "bad"] : [t("puzzles.wrong"), "bad"];
    const mine = label((p.legal.find(([u]) => u === p.right[0]) || [0, "?"])[1]);
    detail = a.move ? t("puzzles.best", { move: label(c.moves[0].san) })
      : a.uci != null ? t("puzzles.threat_stop", { move: label(c.wrong.san), right: mine }) : t("puzzles.threat_stop_shown", { right: mine });
  }
  if (p.kind === "rep" && a.uci != null && !a.right) {  // not a mistake: just not the move of my repertoire
    detail = t(p.learn ? "puzzles.learn_wrong" : "puzzles.rep_wrong", { move: label(c.wrong.san), right: label((p.legal.find(([u]) => u === p.right[0]) || [0, "?"])[1]) });
  }
  out.push(el("p", "pz-verdict " + verdict[1], verdict[1] === "good" ? checkMark("verdict-check") : null, verdict[0]));  // the check draws itself
  if (c.moreLater) out.push(el("p", "pz-note", t("learn.more_later")));  // phase 12, step 37
  if (a.cat) out.push(reactRow(a.cat.stage, a.cat.mood, a.cat.xp, a.cat.grewTo));
  if (a.hard && a.hard.above) out.push(el("p", "pz-note", t("puzzles.hard_one", { n: n(a.hard.above) })));  // the beat-drop's why
  if (detail) out.push(el("p", null, detail));
  if (p.motif && p.kind !== "foresight" && ctx.data.motif_labels && ctx.data.motif_labels[p.motif]) {
    out.push(el("p", "pz-note", t("puzzles.theme", { motif: ctx.data.motif_labels[p.motif] }) +
      (p.motif === trainer.set.top_motif ? t("puzzles.your_top") : "")));
  }
  if (c.blind) out.push(el("p", "pz-note", t(p.kind === "lichess" ? "puzzles.blind_done_li" : "puzzles.blind_done")));
  if (p.kind === "calc") out.push(calcBox(p, a));
  else if (p.kind === "threat") out.push(threatBox(p, c));
  else if (p.kind === "lichess") {
    out.push(el("p", "pz-note", t("puzzles.theme", { motif: t("lichess.groups." + p.group) })));
    if (a.rating) {
      const now = Math.round(a.rating.after.r), change = now - Math.round(a.rating.before.r);
      out.push(el("p", "pz-note", t("puzzles.rating_now", { r: n(now), change: (change > 0 ? "+" : "") + change }), " ", helpButton("pz_rating")));
    }
  } else if (p.kind === "foresight") out.push(foresightBox(p, a));
  else if (p.kind === "rep") out.push(repBox(p));
  else if (p.explain) out.push(explainBox(p));
  else {
    const story = p.kind === "endgame"
      ? t("puzzles.eg_story", { move: label(p.played_san || "?"), from: t("eg.results." + p.tb.goal), to: t("eg.results." + p.tb.after) })
      : p.kind === "missed" ? t("puzzles.story_missed", { move: label(p.played_san || "?") })
      : p.kind === "instead" ? t("puzzles.story_instead", { move: label(p.played_san || "?") })
      : p.kind === "quiz" ? t("puzzles.story_quiz", { move: p.blunder_san || "?" })
      : t("puzzles.story_punish", { move: p.blunder_san || "?" });
    out.push(el("p", "pz-note", story));
  }
  out.push(makeStepper(), el("p", "pz-note", scheduleText(a.after)), el("p", "pz-meta", metaLine(p)));
  if (p.link) out.push(el("p", null, el("button", { class: "link", type: "button", style: { marginTop: 0 }, onclick: () => api.openOutside(p.link) },
    t((p.src_kind || p.kind) === "lichess" ? "puzzles.lichess_link" : "puzzles.chesscom"))));
  out.push(el("div", "pz-actions", el("button", { class: "btn primary", type: "button", onclick: () => { loadNext(); draw(); window.scrollTo(0, 0); } }, t("puzzles.next")),
    api.PHONE ? null : el("button", { class: "btn", type: "button", onclick: () => AN.open(ctx, analyzeSetup(c)) }, t("analysis.open"))));
  return out;
}

// Trainer step 23: the puzzle's start and its whole line on the analysis board, at the move on the stepper. The puzzle
// only knows where the pieces stand: castling is allowed where king and rook are still home (app/analysis.py drops
// what can't be), and en passant after the move that led here.
function analyzeSetup(c) {
  const p = c.p, last = p.last || "", piece = c.start[last.slice(2, 4)];
  const ep = (piece === "P" || piece === "p") && last[0] === last[2] && Math.abs(last[1] - last[3]) === 2
    ? last[0] + (Number(last[1]) + Number(last[3])) / 2 : "-";
  const fen = `${p.board} ${p.color === "white" ? "w" : "b"} KQkq ${ep} 0 ${p.move_number || 1}`;
  return { fen, moves: (c.line || []).map((m) => m.uci), at: c.at || 0, flip: p.color === "black" };
}

// Trainer step 6: the mistake this position was picked for: how often Gojo bot thinks you'd play it, and what
// Stockfish's answer does (the review's "Why" sentences), then how you get here.
function foresightBox(p, a) {
  const label = `${p.move_number}${p.color === "white" ? "." : "..."} ${p.why.move}`;
  const box = el("div", "pz-foresight");
  box.append(el("p", null, el("b", null, t(a.uci === p.mistake ? "puzzles.fs_same" : "puzzles.fs_title")), " ",
    t("puzzles.fs_likely", { move: label, p: pct(p.prob) }), " ", helpButton("foresight")));
  const right = p.right && p.right[0];
  const lesson = p.why && p.why.allowed && p.why.allowed.fen ? reviewLesson({ ...p.why, fen: `${p.board} ${p.color === "black" ? "b" : "w"}`,
    uci: p.mistake, best_uci: right, best: right ? (p.legal.find(([u]) => u === right) || [right, right])[1] : null },
  { would: true, labels: ctx.data.motif_labels || {} }) : null;
  if (lesson) box.append(lessonBox(lesson, { onShow: showOnBoard, title: false }));
  else for (const line of whyText(p.why, ctx.data.motif_labels || {}, { drop: "puzzles.fs_drop", best: false })) box.append(el("p", null, line));
  if (p.path) box.append(el("p", "pz-meta", t("puzzles.fs_path", { path: p.path })));
  return box;
}

// Trainer step 29: what he wanted (and my guess), and the move I played in the game.
function threatBox(p, c) {
  const box = el("div", "pz-foresight"), th = p.threat;
  box.append(el("p", null, el("b", null, t("puzzles.threat_title")), " ", c.th.done
    ? (c.th.right ? t("puzzles.threat_found", { move: c.th.san }) : t("puzzles.threat_wrong", { move: th.san, mine: c.th.san }))
    : t("puzzles.threat_was", { move: th.san }), " ", helpButton("threat_pz")));
  const lesson = wantLesson(p);
  if (lesson) box.append(lessonBox(lesson, { onShow: showOnBoard, title: false }));
  else for (const line of threatWords(p)) box.append(el("p", null, line));
  if (p.played_san) box.append(el("p", "pz-meta", t("puzzles.threat_game", { move: `${p.move_number}${p.color === "white" ? "." : "..."} ${p.played_san}` })));
  return box;
}

// Trainer step 21: my calculation level (how many half-moves are written before the move to find), and how far it is
// to the next one; the stepper below starts from the board I saw, so the written moves can be replayed.
function calcBox(p, a) {
  const box = el("div", "pz-foresight");
  const lv = a.calc ? a.calc.after : calcLevel(trainer.state.log);
  const up = a.calc && a.calc.after.level > a.calc.before.level, down = a.calc && a.calc.after.level < a.calc.before.level;
  box.append(el("p", null, el("b", null, t("puzzles.calc_level", { level: lv.level, max: CALC_DEPTHS.length, n: lv.depth })), " ",
    helpButton("calc", { up: CALC_UP, down: CALC_DOWN })));
  if (up) box.append(el("p", null, t("puzzles.calc_up", { n: lv.depth })));
  else if (down) box.append(el("p", null, t("puzzles.calc_down", { n: lv.depth })));
  else if (lv.level < CALC_DEPTHS.length) box.append(el("p", "pz-meta", t("puzzles.calc_next", { run: lv.run, up: CALC_UP })));
  else box.append(el("p", "pz-meta", t("puzzles.calc_top")));
  if (p.depth !== lv.depth) box.append(el("p", "pz-meta", t("puzzles.calc_this", { n: p.depth })));
  box.append(el("p", "pz-meta", t("puzzles.calc_replay")));
  return box;
}

// Trainer step 20: a position of my opening repertoire: my move there and my score, the verdict when it is flagged (and
// my keep / fix choice), what 2200+ players play there, and how I get here.
function repBox(p) {
  const box = el("div", "pz-foresight");
  const label = (san) => `${p.move_number}${p.color === "white" ? "." : "..."} ${san}`;
  const [, san, games, score] = p.main;
  if (p.learn) {  // phase 11 step 35: a card of an opening I chose to learn (Review > Openings)
    const top = p.strong.find(([u]) => u === p.right[0]);
    box.append(el("p", null, el("b", null, t("puzzles.learn_title", { name: t("fit.names." + p.learn) })), " ",
      top ? t("puzzles.learn_main", { move: label(san), share: pct(top[3]), n: n(p.strong_games) }) : t("puzzles.learn_plain", { move: label(san) }), " ",
      helpButton("fit")));
    if (p.strong.length > 1) box.append(el("p", "pz-meta", t("puzzles.rep_strong", { moves: p.strong.map(([, s, , share]) => `${s} ${pct(share)}`).join(" · "), n: n(p.strong_games) })));
    if (p.path) box.append(el("p", "pz-meta", t("puzzles.fs_path", { path: p.path })));
    return box;
  }
  box.append(el("p", null, el("b", null, t("puzzles.rep_title")), " ",
    t("puzzles.rep_main", { move: label(san), n: n(games), score: pct(score) }), " ", helpButton("rep")));
  if (p.flag && p.fix) {
    box.append(el("p", null, p.flag === "cost" ? t("puzzles.rep_cost", { move: label(san), n: fixed(p.cost, 0), fix: label(p.fix[1]) })
      : t("puzzles.rep_score", { move: label(san), fix: label(p.fix[1]) })));
    box.append(el("p", "pz-meta", p.choice ? t("puzzles.rep_chose_" + p.choice, { move: label(p.choice === "fix" ? p.fix[1] : san) })
      : t("puzzles.rep_decide")));
  }
  if (p.strong.length) {
    box.append(el("p", null, t("puzzles.rep_strong", { moves: p.strong.map(([, s, , share]) => `${s} ${pct(share)}`).join(" · "), n: n(p.strong_games) })));
  }
  if (p.left) box.append(el("p", "pz-meta", t("puzzles.rep_left", { n: n(p.left) })));
  if (p.path) box.append(el("p", "pz-meta", t("puzzles.fs_path", { path: p.path })));
  return box;
}

// Phase 11: a lesson click shows the position before one of its moves, with the move as an arrow; the stepper's
// buttons bring the puzzle's line back.
const showOnBoard = (shown) => { if (board && cur && cur.answer) board.set(shown); };

function explainBox(p) {
  const lesson = puzzleLesson(p, p.explain);  // phase 11: the four parts in words, in the app's language
  if (lesson) return lessonBox(lesson, { onShow: showOnBoard });
  const e = p.explain;  // made before phase 11 (until the next update): the old Arabic sentences
  const box = el("div", { class: "pz-explain", dir: "rtl", lang: "ar" });
  for (const key of ["idea", "escape", "game", "clue"]) {
    if (!e[key]) continue;
    const para = el("p", null, el("b", null, t("puzzles.explain." + key) + ": "));
    iso(para, e[key]);
    box.append(para);
  }
  if (e.question) box.append(iso(el("p", "q"), e.question));
  return box;
}

function makeStepper() {
  const c = cur;
  const nav = el("div", "pz-nav");
  for (const [text, name, at] of [["⏮", "start", () => 0], ["◀", "back_step", () => c.at - 1], ["▶", "next_step", () => c.at + 1],
    ["⏭", "end", () => c.line.length]]) {
    nav.append(el("button", { class: "btn small", type: "button", "aria-label": t("puzzles." + name), onclick: () => stepTo(at()) }, text));
  }
  const list = el("div", "pz-moves");
  c.line.forEach((m, i) => list.append(el("button", { type: "button", class: "pz-move" + (m.who === "you" ? " you" : "") + (i === c.at - 1 ? " on" : ""),
    onclick: () => stepTo(i + 1) }, numbered(c, i))));
  return el("div", "pz-stepper", nav, list);
}

// When the puzzle comes back, as FSRS set it.
function scheduleText(after) {
  const days = Math.max(1, Math.round((new Date(after.due + "T00:00:00") - new Date(day() + "T00:00:00")) / 86400000));
  const when = days === 1 ? t("puzzles.tomorrow") : t("puzzles.in_days", { n: days });
  if (after.learned) return t("puzzles.learned", { when });
  if (after.fresh && after.first) return t("puzzles.done_first", { when });
  return when;
}

// Phase 12, step 36: the end of a practice block: how it went, whether the pattern is learned now, and what's next.
function practiceDone() {
  const unit = practice.unit;
  const prog = L.progress(unit, trainer.state.log || [], LN.knownPuzzles(trainer));
  const units = LN.unitsOf(ctx, trainer);
  const nextUnit = units.slice(units.indexOf(unit) + 1).find((u) => !L.progress(u, trainer.state.log || [], LN.knownPuzzles(trainer)).learned);
  if (prog.learned && !practice.was) { practice.was = true; celebrate(); }  // learned in this block: a small celebration
  const again = el("button", { class: "btn" + (prog.learned ? "" : " primary"), type: "button", onclick: async () => {
    again.disabled = true;
    const list = await LN.newBlock(ctx, trainer, unit);
    if (!list.length) { again.disabled = false; again.after(el("p", "pz-note", t("learn.empty_block"))); return; }
    practice = newPractice(unit, list, prog.learned);
    loadNext();
    draw();
  } }, t("learn.again", { n: L.BLOCK }));
  return [el("div", "pz-done-big", t("learn.block_done", { right: practice.right, n: practice.list.length })),
    el("p", "pz-note", prog.learned ? t("learn.block_learned") : t("learn.block_more", { need: L.NEED, n: L.BLOCK })),
    practice.asked ? el("p", "pz-note", t("learn.block_said", { said: practice.said, asked: practice.asked })) : null,
    el("div", "pz-actions",
      prog.learned && nextUnit ? el("button", { class: "btn primary", type: "button",
        onclick: () => { practice = null; ctx.learnUnit = nextUnit.key; ctx.go("today", "learn"); } },
        t("learn.next_unit", { name: t("learn.units." + nextUnit.key + ".title") })) : null,
      again,
      el("button", { class: "btn ghost", type: "button", onclick: () => { practice = null; ctx.go("today", "learn"); } }, t("learn.back")))];
}

function doneCard() {
  if (practice) return practiceDone();
  const plan = trainer.plan(), set = trainer.set;
  const waiting = trainer.waiting();
  const out = [el("div", "pz-done-big", plan.unseen.length || waiting.length ? t("today.all_done") : t("puzzles.all_solved"))];
  out.push(el("p", "pz-note", waiting.length
    ? t("today.all_done_sub", { when: waiting[0] === day(1) ? t("today.tomorrow") : fmtDate(waiting[0]) }) : t("today.no_reviews")));
  if (plan.unseen.length) {
    out.push(el("p", "pz-note", t("puzzles.waiting", { n: n(plan.unseen.length), per_day: n(set.new_per_day) })));
    out.push(el("div", "pz-actions", el("button", { class: "btn primary", type: "button", onclick: () => { trainer.moreToday(); loadNext(); draw(); } },
      t("puzzles.more", { n: Math.min(set.new_per_day, plan.unseen.length) }))));
  } else {
    out.push(el("p", "pz-note", t("puzzles.no_new")));
  }
  if (SP.available(ctx)) out.push(el("p", "pz-note", t("sprint.after_today")));  // extras step 24
  out.push(el("div", "pz-actions", SP.available(ctx) ? el("button", { class: "btn", type: "button", onclick: () => ctx.go("today", "sprint") }, "⚡ " + t("sprint.title")) : null,
    el("button", { class: "btn ghost", type: "button", onclick: () => ctx.go("today") }, t("puzzles.back"))));
  return out;
}

// The one trainer of this app run, for other screens that answer into the same progress (extras step 17: After the
// opening's quiz): a second copy could save over this one's answers.
export async function sharedTrainer(context) {
  ctx = ctx || context;
  return getTrainer();
}

// Today's count on the sidebar badge, without opening Today.
export async function countToday(context) {
  ctx = context;
  if (!ctx.data) return 0;
  await getTrainer();
  return leftToday();
}



