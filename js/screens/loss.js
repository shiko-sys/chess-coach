// Phase 12, step 40 (TRAINER_PLAN.md): learn from my losses. Above a lost game in Review > My games (the laptop), three
// guided questions (learn.js lossQuestions): where it turned (the answer shows that move on the board), what I missed
// there, and which rule would have saved it; the answer opens that unit on the Learn page.

import { el } from "../dom.js";
import { t } from "../i18n.js";
import { checkMark } from "../motion.js";

const ELSE = "else";  // "something else": the turning move's type has no unit

// g: the game (/api/game), q: its questions, show(k): my move k on the board (the position before it, both arrows).
export function lossCard(ctx, g, q, show) {
  const box = el("article", "card loss-q");
  const steps = ["turn", "missed", ...(q.unit ? ["rule"] : [])];
  const mv = (k) => `${Math.ceil((k + 1) / 2)}${(k + 1) % 2 ? "." : "..."} ${g.moves[k].san}`;
  const pct = (x) => Math.round(x) + "%";
  const name = (key) => t("learn.units." + key + ".title");
  const tm = g.moves[q.turn];
  const turn = { move: mv(q.turn), before: pct(tm.before), after: pct(tm.after) };
  const label = (ctx.data && ctx.data.motif_labels && ctx.data.motif_labels[tm.motif]) || (q.unit ? name(q.unit) : "");
  const best = tm.best_san ? " " + t("loss.best", { move: tm.best_san }) : "";
  let at = 0;

  const frame = (title, ...rest) => box.replaceChildren(
    el("div", "loss-head", el("p", "ln-step", t("loss.kicker"), " · ", t("loss.of", { at: at + 1, n: steps.length })),
      el("button", { class: "link", type: "button", onclick: () => box.remove() }, t("loss.not_now"))),
    el("h3", null, title), ...rest.filter(Boolean));
  const openButton = (key) => el("button", { class: "btn primary", type: "button",
    onclick: () => { ctx.learnUnit = key; ctx.go("today", "learn"); } }, t("loss.open", { name: name(key) }));
  const showButton = (k) => el("button", { class: "btn", type: "button", onclick: () => show(k) }, t("loss.show", { move: mv(k) }));

  // what comes after an answer: the next question, or at the end the lesson to open
  function after() {
    if (at + 1 < steps.length) {
      return el("div", "pz-actions", el("button", { class: "btn primary", type: "button", onclick: () => { at += 1; draw(); } }, t("loss.next")));
    }
    if (q.unit) return el("div", "pz-actions", openButton(q.unit));
    if (q.other) {
      return el("div", null, el("p", "loss-fb", t("loss.other", { move: mv(q.other.k), name: name(q.other.unit) })),
        el("div", "pz-actions", showButton(q.other.k), openButton(q.other.unit)));
    }
    return el("p", "fine", t("loss.none"));
  }

  // a question with its choices as buttons: a tap answers (the right one gets a check, a wrong pick is struck through),
  // then the words and what comes next
  function ask(title, values, text, right, words, kind = "") {
    const result = el("div", "loss-after");
    const buttons = values.map((v) => el("button", { type: "button", class: "btn loss-opt" + kind, onclick: () => {
      buttons.forEach((b, i) => {
        b.disabled = true;
        if (values[i] === right) { b.classList.add("right"); b.prepend(checkMark()); }
      });
      if (v !== right) buttons[values.indexOf(v)].classList.add("wrong");
      result.replaceChildren(el("p", "loss-fb" + (v === right ? " good" : ""), words(v === right, v)), after());
    } }, text(v)));
    frame(title, el("div", "loss-opts" + kind, ...buttons), result);
  }

  function draw() {
    const step = steps[at];
    if (step === "turn" && q.choices.length < 2) {  // one move to choose from: say it
      frame(t("loss.q_turn"), el("p", "loss-fb", t("loss.turn_only", turn)), el("div", "pz-actions", showButton(q.turn)), after());
    } else if (step === "turn") {
      ask(t("loss.q_turn"), q.choices, mv, q.turn, (right, k) => {
        show(q.turn);
        const m = g.moves[k];
        return right ? t("loss.turn_right", turn) : t("loss.turn_wrong", { ...turn, picked: mv(k), was: pct(m.before), now: pct(m.after) });
      });
    } else if (step === "missed") {
      ask(t("loss.q_missed", { move: turn.move }), [...q.options, ELSE], (v) => (v === ELSE ? t("loss.else") : name(v)), q.unit || ELSE,
        (right) => (q.unit ? t(right ? "loss.missed_right" : "loss.missed_wrong", { label, name: name(q.unit) })
          : t(right ? "loss.else_right" : "loss.else_wrong")) + best);
    } else {
      ask(t("loss.q_rule"), q.rules, (key) => t("learn.units." + key + ".rule"), q.unit,
        (right) => t(right ? "loss.rule_right" : "loss.rule_wrong", { name: name(q.unit) }), " loss-rule");
    }
  }

  draw();
  return box;
}
