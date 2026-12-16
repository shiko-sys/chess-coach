// Trainer step 31: Today's 20 minutes, the one obvious start on Today (the user, 2026-12-04: "I don't know where to
// start"). Today's top card shows the session's parts (ui/js/session.js picks them) with one Start button; each part
// opens its trainer with a run bar on top (part n of N, the time left, Next part / End); the session ends with a summary
// (#today/session). The run is time-based: a part with nothing left in it can be skipped with Next.

import { celebrate } from "../celebrate.js";
import * as api from "../api.js";
import { el, helpButton, n } from "../dom.js";
import { t } from "../i18n.js";
import { Trainer } from "../puzzles.js";
import * as DP from "../deep.js";
import * as RUN from "../session.js";
import { proofFactor, proofLine } from "../proof.js";
import { checkMark } from "../motion.js";
import { available as deepReady } from "./deep.js";
import { available as sprintReady } from "./sprint.js";
import { nextStep } from "./learn.js";
import { BLOCK } from "../learn.js";

let ticker = 0;  // the run bar's clock

// What this device can run now, what is due, and what each skill costs me (My skills' time class).
export function inputs(ctx, trainer, deepState) {
  const d = ctx.data || {}, P = api.PHONE, plan = trainer.plan();
  const S = d.skills || {}, tc = S.default, cost = ((S.cost || {})[tc] || {}).skills || {};
  const plans = ((d.plans || {}).openings || []).some((o) => (o.quiz || []).length);
  const bot = !P && Boolean((ctx.state.bot || {}).installed) && Boolean(d.playout);
  const deepQ = deepState && deepReady(ctx) ? DP.queue(d, deepState) : null;
  const learn = nextStep(ctx, trainer);  // phase 12, step 39: the Learn path's next part
  const have = {
    puzzles: trainer.items.length > 0, deep: Boolean(deepQ && (deepQ.due.length || deepQ.fresh.length)), plans,
    after: Boolean((d.after_opening || {}).items && d.after_opening.items.length), endgames: !P && Boolean(d.endgames),
    finish: bot, save: bot, sprint: sprintReady(ctx), learn: Boolean(learn),
  };
  const costs = Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, v.points || 0]));
  const factor = Object.fromEntries(Object.keys(RUN.TRAINERS).map((k) => [k, proofFactor(ctx, k)]));
  return { have, costs, due: { puzzles: plan.due.length, deep: deepQ ? deepQ.due.length : 0 }, factor, tc, learn };
}

// A part's name: a lesson says its unit (step 39; a finished run's log row keeps only "Lesson").
export const partName = (p) => (p.key === "learn" && p.unit
  ? t("session.parts.learn_unit", { name: t("learn.units." + p.unit + ".title") }) : t("session.parts." + p.key));

function whyText(p) {
  if (p.key === "learn") return t("session.why.learn_" + p.part, { n: BLOCK });
  if (p.key === "puzzles" && p.due) return t("session.why.due_puzzles", { n: n(p.due) });
  if (p.key === "deep" && p.due) return t("session.why.due_deep", { n: n(p.due) });
  if (p.key === "deep") return t("session.why.deep", { n: p.cost == null ? "?" : p.cost });
  if (p.cost) return t("session.why.cost", { skill: t("skills.names." + p.skill), n: p.cost });
  return t("session.why.plain");
}

export function goPart(ctx, run) {
  const p = RUN.current(run);
  if (!p) return ctx.go("today", "session");
  const tr = RUN.TRAINERS[p.key];
  if (tr.flag) ctx[tr.flag] = true;
  if (p.key === "learn") ctx.learnUnit = p.unit;  // the lesson opens its unit
  ctx.go(tr.go[0], tr.go[1]);
}

function start(ctx, parts) {
  const run = RUN.newRun(parts);
  RUN.keepRun(run);
  goPart(ctx, run);
}

async function end(ctx, run, done = false) {
  if (done) celebrate({ big: true });  // every part of today's run is done
  RUN.finish(run);
  RUN.keepRun(null);
  await RUN.saveLog({ runs: [RUN.logRow(run)] });
  ctx.lastRun = run;
  ctx.go("today", "session");
}

// ---------------------------------------------------------------- Today's top card
// extra: rows under the parts (Today's other steps), cat: the cat's row; log: the session log (done today?);
// risk: my days in a row end tonight unless I train today.
export function card(ctx, { trainer, deepState, log, streak = 0, risk = false, extra = [], cat = null }) {
  const parts = RUN.pick(inputs(ctx, trainer, deepState));
  const active = RUN.activeRun(), done = RUN.runsOn(log || RUN.emptyLog());
  const total = parts.reduce((a, p) => a + p.min, 0);
  const box = el("article", "card steps session" + (done.length && !active ? " all-done" : ""));
  box.append(el("div", "steps-head",
    el("div", null, el("h2", null, t("session.title", { n: RUN.MINUTES })),
      el("p", "sub", active ? t("session.sub_active", { at: active.at + 1, of: active.parts.length })
        : done.length ? t("session.sub_done", { min: Math.round(done.reduce((a, r) => a + r.parts.reduce((b, p) => b + p[2], 0), 0) / 60) })
          : t("session.sub")),
      risk && streak > 1 ? el("p", "urgent", t("today.steps.streak_risk", { n: streak })) : null),  // urgency in words (2026-12-12)
    el("div", "steps-right", streak > 1 ? el("span", "streak", t("today.steps.streak", { n: streak })) : null, helpButton("session", { n: RUN.MINUTES }))));
  if (!parts.length) {
    box.append(el("p", "fine", t("session.none")));
  } else {
    box.append(el("ol", "step-list", ...parts.map((p, i) => el("li", "step" + (active && active.at > i ? " done" : "") + (active && active.at === i ? " next" : ""),
      el("span", "step-num", active && active.at > i ? checkMark() : String(i + 1)),
      el("div", "step-text", el("b", null, partName(p), el("span", "run-min", " · " + t("session.min", { n: p.min }))),
        el("span", null, whyText(p)), proofLine(ctx, p.key, { short: true, chip: true }) || "")))));
    const go = active ? () => goPart(ctx, active) : () => start(ctx, parts);
    box.append(el("div", "session-go",
      el("button", { class: "btn primary big", type: "button", onclick: go },
        active ? t("session.continue") : done.length ? t("session.again", { n: total }) : t("session.start", { n: total })),
      done.length && !active ? el("span", "chip good", checkMark(), t("session.done_today")) : null));
  }
  if (extra.length) box.append(el("div", "session-extra", ...extra));
  if (cat) box.append(cat);
  return box;
}

// ---------------------------------------------------------------- the run bar (main.js draws it after every screen)
// A bar fixed at the bottom of the window (document.body, outside the screen: a screen that redraws itself keeps it).
export function runBar(ctx, main, screen, sub) {
  clearInterval(ticker);
  document.querySelectorAll(".run-bar").forEach((b) => b.remove());
  document.body.classList.remove("has-run");
  const run = RUN.activeRun();
  if (!run || (screen === "today" && (!sub || sub === "session"))) return;
  const p = RUN.current(run), tr = RUN.TRAINERS[p.key];
  const here = p.key === "learn" ? screen === "today" && (sub === "learn" || sub === "puzzles")  // its practice block too
    : screen === tr.go[0] && (sub || "") === tr.go[1];
  const time = el("b", "run-time"), fill = el("i"), next = el("button", { class: "btn small", type: "button" });
  const bar = el("div", "run-bar",
    el("div", "run-head", el("span", "run-title", t("session.bar", { n: RUN.MINUTES, at: run.at + 1, of: run.parts.length })),
      el("b", "run-part", partName(p)), time),
    el("i", "run-track", fill),
    el("div", "run-buttons", here ? null : el("button", { class: "btn small ghost", type: "button", onclick: () => goPart(ctx, run) }, t("session.back")),
      next, el("button", { class: "btn small ghost", type: "button", onclick: () => end(ctx, run) }, t("session.end"))));
  const last = run.at === run.parts.length - 1;
  next.textContent = last ? t("session.finish") : t("session.next");
  next.addEventListener("click", () => {
    if (RUN.advance(run)) return end(ctx, run, true);
    RUN.keepRun(run);
    goPart(ctx, run);
  });
  const draw = () => {
    if (!bar.isConnected) { clearInterval(ticker); return; }
    const left = RUN.secondsLeft(run), whole = p.min * 60;
    const m = Math.floor(Math.abs(left) / 60), s = String(Math.abs(left) % 60).padStart(2, "0");
    time.textContent = left >= 0 ? `${m}:${s}` : t("session.over", { t: `${m}:${s}` });
    fill.style.width = Math.min(100, Math.max(0, Math.round((100 * (whole - left)) / whole))) + "%";
    const up = left <= 0;
    bar.classList.toggle("up", up);
    next.classList.toggle("primary", up);
    if (up && !last) next.textContent = t("session.time_up");
  };
  draw();
  ticker = setInterval(draw, 1000);
  document.body.append(bar);
  document.body.classList.add("has-run");
}

// ---------------------------------------------------------------- #today/session: the summary, or where the run is
export async function render(main, ctx) {
  const run = RUN.activeRun();
  main.append(el("header", "top", el("div", null, el("p", "kicker", t("session.kicker")), el("h1", null, t("session.title", { n: RUN.MINUTES })))));
  if (run) {
    const p = RUN.current(run);
    main.append(el("article", "card", el("h2", null, t("session.now", { at: run.at + 1, of: run.parts.length, part: partName(p) })),
      el("div", "pz-actions", el("button", { class: "btn primary", type: "button", onclick: () => goPart(ctx, run) }, t("session.continue")),
        el("button", { class: "btn ghost", type: "button", onclick: () => end(ctx, run) }, t("session.end")))));
    return;
  }
  const log = await RUN.loadLog();
  const last = ctx.lastRun || (RUN.runsOn(log).slice(-1)[0] ? fromRow(RUN.runsOn(log).slice(-1)[0]) : null);
  if (!last) {
    main.append(el("article", "card empty-state", el("h2", null, t("session.nothing")),
      el("button", { class: "btn primary", type: "button", onclick: () => ctx.go("today") }, t("session.to_today"))));
    return;
  }
  const trainer = await new Trainer(ctx.data).load();
  const answers = (trainer.state.log || []).filter((e) => e.t >= last.start && e.t <= last.end);
  const quiz = (trainer.state.ao || []).filter(([time]) => time >= last.start && time <= last.end);
  const right = answers.filter((e) => e.r).length + quiz.filter((a) => a[2]).length;
  const spent = last.parts.reduce((a, p) => a + p.spent, 0);
  const card = el("article", "card steps session session-sum");
  card.append(el("div", "card-head", el("div", null, el("h2", null, t("session.sum_title")),
    el("p", "sub", t("session.sum_sub", { min: Math.max(1, Math.round(spent / 60)), n: n(answers.length + quiz.length), right: n(right) })))));
  card.append(el("ol", "step-list", ...last.parts.map((p) => el("li", "step" + (p.spent ? " done" : ""),
    el("span", "step-num", p.spent ? checkMark() : "–"),
    el("div", "step-text", el("b", null, partName(p)),
      el("span", null, t("session.spent", { spent: Math.round(p.spent / 60), min: p.min })))))));
  card.append(el("div", "pz-actions", el("button", { class: "btn primary", type: "button", onclick: () => ctx.go("today") }, t("session.to_today"))));
  main.append(el("div", "today", card));
  ctx.lastRun = null;
}

const fromRow = (r) => ({ start: r.start, end: r.end, parts: r.parts.map(([key, min, spent]) => ({ key, min, spent })) });

// ---------------------------------------------------------------- step 31 (c): the weekly game plan, ticked
// Three rows under the session (chess_coach/game_plan.py): longer games this week against the goal, every loss of today
// and yesterday reviewed (opened in Review > My games; the laptop), and the stop rules my own games show (or none).
export function weekRows(ctx, log) {
  const G = (ctx.data || {}).game_plan;
  if (!G) return null;
  const reviewed = (log || RUN.emptyLog()).reviewed || {};
  const today = G.today, yesterday = RUN.addDay(today, -1);
  const row = (state, title, sub, button = null, help = null) => el("div", "session-row " + state,
    el("span", "step-num", state === "done" ? checkMark() : state === "broken" ? "!" : "•"),
    el("div", "step-text", el("b", null, title, help ? " " : null, help), el("span", null, sub)), button);
  const out = [el("p", "week-head", t("week.title", { from: fmtDay(G.week) }), " ", helpButton("game_plan", { goal: G.goal, avg: G.avg,
    weeks: G.rules.goal_weeks, min: G.rules.min_goal, max: G.rules.max_goal, days: G.rules.stop_days, z: G.rules.min_z }))];
  out.push(row(G.long >= G.goal ? "done" : "", t("week.long", { n: n(G.long), goal: n(G.goal) }),
    G.bullet_share != null ? t("week.long_sub", { p: G.bullet_share }) : t("week.long_sub_plain")));
  const due = G.losses.filter((l) => l.day === today || l.day === yesterday);
  const left = due.filter((l) => !reviewed[l.id]);
  const week = G.losses.filter((l) => l.day >= G.week), ok = week.filter((l) => RUN.onTime(l, reviewed[l.id])).length;
  const next = left[0];
  out.push(row(!left.length ? "done" : "", due.length ? t("week.losses", { done: n(due.length - left.length), n: n(due.length) }) : t("week.no_losses"),
    (api.PHONE ? t("week.losses_phone") + " " : "") + t("week.losses_sub", { ok: n(ok), n: n(week.length) }),
    next && !api.PHONE ? el("button", { class: "btn small", type: "button", onclick: () => {
      ctx.openGame = { id: next.id, ply: 0 };
      ctx.go("review", "games");
    } }, t("week.review_next")) : null));
  const shown = G.stop.filter((r) => r.shown);
  if (!shown.length) {
    const checked = G.stop.map((r) => t("week.rule_names." + r.key) + " ×" + (r.ratio == null ? "–" : r.ratio)).join(", ");
    out.push(row("done", t("week.no_rule"), t("week.no_rule_sub", { list: checked })));
  }
  for (const r of shown) {
    out.push(row(r.broken ? "broken" : "done", t("week.rule." + r.key, { n: G.rules.long_session - 1 }),
      (r.broken ? t("week.broken", { n: n(r.broken) }) : t("week.kept")) + " " + t("week.rule_why." + r.key,
        { ratio: r.ratio, z: r.z, n: G.rules.long_session })));
  }
  return out;
}

const fmtDay = (d) => new Date(d + "T12:00:00").toLocaleDateString(document.documentElement.lang || "en", { day: "numeric", month: "short" });
