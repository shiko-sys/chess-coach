// Phase 12, step 36 (TRAINER_PLAN.md): the Learn page (#today/learn). The units, costliest first, and the open one:
// 1. the idea in words, 2. worked examples from my games (the lesson's moves step on a board), 3. the practice block,
// played in Today's puzzle player (today.js startPractice), and where I stand (learn.js progress, from the answer log).
// Step 38: 4. take it to games: a focus game against the bot (Play, laptop), and whether the mistake got rarer in my
// real games since I started the unit (proof.js unitLine).
// Step 39: one path. The units in a row as a path (done / now / next, learn.js pathStates), and the path's next part
// (nextStep) joins Today's 20 minutes as a lesson.

import * as api from "../api.js";
import { el, fmtDate, quoted } from "../dom.js";
import { t } from "../i18n.js";
import { Board } from "../board.js";
import { lessonBox, puzzleLesson } from "../lesson.js";
import { checkMark } from "../motion.js";
import * as L from "../learn.js";
import * as PR from "../proof.js";

// Every puzzle the log can name: this week's sets and the kept copies of the Lichess ones answered before.
export function knownPuzzles(trainer) {
  return new Map([...Object.values((trainer.state && trainer.state.keep) || {}), ...trainer.items].map((p) => [p.id, p]));
}

export function unitsOf(ctx, trainer) {
  return L.orderUnits(ctx.data && ctx.data.skills, [...knownPuzzles(trainer).values()]);
}

// Step 39: the path: the units in order, where I stand in each, this device's read marks and each unit's state.
function pathOf(ctx, trainer) {
  const known = knownPuzzles(trainer), log = trainer.state.log || [];
  const units = L.orderUnits(ctx.data && ctx.data.skills, [...known.values()]);
  const prog = new Map(units.map((u) => [u.key, L.progress(u, log, known)]));
  const marks = L.readMarks();
  const states = L.pathStates(units, (u) => prog.get(u.key).learned,
    (u) => Boolean((marks[u.key] || {}).idea) || prog.get(u.key).tried > 0);
  const now = (states.find((s) => s.state === "now") || {}).unit || null;
  return { known, log, units, prog, marks, states, now };
}

// The path's unit to work on now and its next part, for Today's 20 minutes: {unit, part}, or null (nothing to learn).
export function nextStep(ctx, trainer) {
  const P = pathOf(ctx, trainer);
  if (!P.now) return null;
  const part = L.nextPart(P.marks[P.now.key] || {}, P.prog.get(P.now.key), L.examples(P.now, [...P.known.values()]).length > 0);
  return part ? { unit: P.now.key, part } : null;
}

// A new practice block for a unit: on the laptop more Lichess puzzles of its themes join from the local file.
export async function newBlock(ctx, trainer, unit) {
  const known = knownPuzzles(trainer);
  let extra = [];
  if (!api.PHONE) {
    const have = [...known.keys()].filter((id) => id.startsWith("lichess:"));
    try { extra = (await api.post("/api/learn/practice", { groups: unit.groups, n: L.BLOCK, exclude: have })).items || []; } catch (e) { extra = []; }
  }
  const skip = L.examples(unit, [...known.values()]).map((p) => p.id);
  return L.practiceSet(unit, [...known.values(), ...extra], { st: (p) => trainer.st(p), log: trainer.state.log || [],
    near: (list, k) => trainer.near(list, k), skip });
}

export function render(main, ctx, trainer, startPractice) {
  const { known, units, prog, marks, states, now } = pathOf(ctx, trainer);
  main.append(el("header", "top", el("div", null, el("p", "kicker", t("learn.kicker")), el("h1", null, t("learn.title"))),
    el("div", "top-right", el("button", { class: "btn small ghost", type: "button", onclick: () => ctx.go("today") }, t("puzzles.back")))));
  if (!units.length) {
    main.append(el("div", "card empty-state", el("p", null, t("learn.none"))));
    return;
  }
  const asked = L.unitByKey(ctx.learnUnit);
  const unit = asked && units.includes(asked) ? asked : now || units[0];
  ctx.learnUnit = unit.key;
  const read = marks[unit.key] || {};
  const shown = L.examples(unit, [...known.values()]);
  const p = prog.get(unit.key), stage = L.stage(read, p, shown.length > 0);
  const redraw = () => ctx.go("today", "learn");

  // the units as a path, costliest first (step 39): learned ones carry a check, the one I'm on says "now", the one after
  // it "next"; the open one is filled
  main.append(el("ol", { class: "ln-path", "aria-label": t("learn.path") }, ...states.map(({ unit: u, state }, i) =>
    el("li", null, el("button", { type: "button", class: "ln-unit " + state, "aria-current": u === unit ? "step" : null,
      onclick: () => { ctx.learnUnit = u.key; redraw(); } },
    state === "done" ? checkMark() : el("span", "ln-num", String(i + 1)),
    el("span", null, t("learn.units." + u.key + ".title")),
    state === "now" || state === "next" ? el("span", "ln-state", t("learn.state." + state)) : null)))));

  const idea = t("learn.units." + unit.key + ".idea");
  main.append(el("article", "card ln-card" + (stage === "idea" ? " now" : ""),
    el("p", "ln-step", t("learn.step_idea")),
    el("h2", null, t("learn.units." + unit.key + ".title")),
    ...(Array.isArray(idea) ? idea : [idea]).map((text) => el("p", "ln-text", text)),
    el("div", "ln-ask", el("span", "ln-lbl", t("learn.ask")), el("p", "hang", ...quoted(t("learn.units." + unit.key + ".ask")))),
    el("p", "ln-rule", el("span", "ln-lbl", t("learn.rule")), " ", t("learn.units." + unit.key + ".rule")),
    read.idea ? el("p", "ln-done", checkMark(), t("learn.read")) : el("div", "pz-actions",
      el("button", { class: "btn primary", type: "button", onclick: () => { L.markRead(unit.key, "idea"); PR.markUnitStarted(ctx, unit); redraw(); } }, t("learn.got_it")))));

  const examples = el("article", "card ln-card" + (stage === "examples" ? " now" : ""),
    el("p", "ln-step", t("learn.step_examples")), el("h2", null, t("learn.examples_title")),
    el("p", "sub", shown.length ? t("learn.examples_sub") : t("learn.no_examples")));
  for (const ex of shown) examples.append(exampleBox(ex));
  if (shown.length) {
    examples.append(read.examples ? el("p", "ln-done", checkMark(), t("learn.seen")) : el("div", "pz-actions",
      el("button", { class: "btn primary", type: "button", onclick: () => { L.markRead(unit.key, "examples"); redraw(); } }, t("learn.seen_them"))));
  }
  main.append(examples);

  const start = el("button", { class: "btn primary", type: "button" }, t("learn.start", { n: L.BLOCK }));
  start.addEventListener("click", async () => {
    start.disabled = true;
    const list = await newBlock(ctx, trainer, unit);
    if (!list.length) { start.disabled = false; start.after(el("p", "fine", t("learn.empty_block"))); return; }
    PR.markUnitStarted(ctx, unit);
    startPractice(unit, list);
  });
  main.append(el("article", "card ln-card" + (stage === "practice" ? " now" : "") + (p.learned ? " learned" : ""),
    el("p", "ln-step", t("learn.step_practice")), el("h2", null, t("learn.practice_title")),
    el("p", "sub", t("learn.practice_sub", { n: L.BLOCK })),
    el("p", "ln-score", p.last ? t("learn.last", { last: p.last, right: p.right }) : t("learn.no_answers")),
    p.learned ? el("p", "ln-done", checkMark(), t("learn.learned")) : el("p", "fine", t("learn.need", { need: L.NEED, n: L.BLOCK })),
    el("div", "pz-actions", start)));

  // 4. take it to games (step 38): a focus game where the coach watches only this pattern (laptop), and the proof
  const proof = el("p", "proof early", "…");
  PR.loadProof(ctx).then(() => proof.replaceWith(PR.unitLine(ctx, unit))).catch(() => proof.remove());
  const play = api.PHONE ? el("p", "fine", t("learn.focus.phone")) : el("div", "pz-actions",
    el("button", { class: "btn" + (stage === "learned" ? " primary" : ""), type: "button",
      onclick: () => { ctx.focus = unit.key; ctx.go("play"); } }, t("learn.focus.play")));
  main.append(el("article", "card ln-card" + (stage === "learned" ? " now" : ""),
    el("p", "ln-step", t("learn.step_games")), el("h2", null, t("learn.games_title")),
    el("p", "sub", t("learn.games_sub")), proof, play));
  if (!api.PHONE) {
    api.get("/api/coach/stats").then((stats) => {
      const f = L.focusGames(stats && stats.games, unit);
      if (f.n && play.isConnected) play.before(el("p", "fine", t("learn.focus.games", f)));
    }).catch(() => {});
  }
}

// A worked example: my game's position before the mistake on a board, what happened, and the lesson in words; a click on
// one of the lesson's moves shows the position before it, with the move as an arrow.
function exampleBox(p) {
  const boardBox = el("div", "ln-board");
  const board = new Board(boardBox, { coords: false, flip: (p.my_color || p.color) === "black" });  // from my side
  const start = { fen: p.board, last: p.last };
  board.set(start);
  // as Today's puzzles say it: "instead" = the move I played here, "punish" = my blunder just before (the solver is him)
  const move = p.kind === "punish" ? p.blunder_san || "?"
    : `${p.move_number}${p.color === "white" ? "." : "..."} ${p.played_san || "?"}`;
  const story = t(p.kind === "punish" ? "learn.story_punish" : "learn.story_instead",
    { opponent: p.opponent || "?", date: p.date ? fmtDate(p.date) : "?", move });
  const lesson = puzzleLesson(p, p.explain);
  return el("div", "ln-example", boardBox,
    el("div", "ln-example-text", el("p", "ln-story", story),
      lesson ? lessonBox(lesson, { title: false, maxSteps: 6, onShow: (s) => board.set(s || start) }) : null,
      el("button", { class: "link", type: "button", onclick: () => board.set(start) }, t("learn.back_to_start"))));
}
