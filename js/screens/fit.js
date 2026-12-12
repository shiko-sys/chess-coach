// Phase 11, step 35: openings that fit my style, instead of the Caro-Kann (chess_coach/opening_fit.py), at the top of
// Review > Openings. My style from my own games (how I score in long games, how often I lose early, next to players at
// my level), the picks against 1.e4 and 1.d4 and as White with why each fits, the special situations, every candidate
// to compare, the honest limits, and "Learn it": the choice (app/fit.py) brings the opening's learning cards into my
// repertoire cards (Today's puzzles) and my old answer's cards go. The phone shows the same, read only.

import * as api from "../api.js";
import { el, helpButton, n, pct, toast } from "../dom.js";
import { t } from "../i18n.js";
import { icon } from "../motion.js";

const GROUPS = ["e4", "d4", "white"];
const PARENT = { e4: ["black", ["e2e4"]], d4: ["black", ["d2d4"]], white: ["white", []] };  // as opening_fit.PARENTS

// My repertoire cards with a chosen opening's learning cards (as opening_fit.merge_cards, for the answer of a choice):
// a new choice drops the side's old cards (my old answer and earlier learning cards) and brings the new ones first;
// "stop" drops only the learning cards (my own come back with the next update if they were dropped).
export function mergeCards(mine, group, cards) {
  const [color, prefix] = PARENT[group];
  const side = (c) => c.color === color && prefix.every((u, i) => (c.moves || [])[i] === u);
  return [...cards, ...(mine || []).filter((c) => !side(c) || (!cards.length && !c.learn))];
}

// The laptop's live choice (opening_choice.json) when it is newer than the numbers: the card shows it and the learning
// cards of what changed are merged at once (main.js calls this whenever the numbers are loaded).
export async function sync(ctx) {
  const F = ctx.data && ctx.data.opening_fit;
  if (api.PHONE || !F) return;
  try {
    const live = await api.get("/api/fit/choice");
    const was = F.choice || {}, puzzles = ctx.data.puzzles || (ctx.data.puzzles = {});
    for (const group of GROUPS) {
      if ((was[group] || null) === (live.choice[group] || null)) continue;
      puzzles.repertoire = mergeCards(puzzles.repertoire, group, (live.cards || {})[group] || []);
    }
    F.choice = live.choice;
  } catch (error) { /* the numbers' choice stays */ }
}

const score = (x) => (x == null ? "–" : pct(x, 1));
const name = (id) => t("fit.names." + id);
let justChosen = null;  // the opening just picked: its heart pops once (polish 2026-12-12)

export function draw(box, ctx, show) {
  const F = ctx.data.opening_fit;
  if (!F || !F.rows) { box.replaceChildren(); return; }
  const card = el("article", "card fit");
  card.append(el("div", "card-head", el("div", null, el("h2", null, t("fit.title")), el("p", "sub", t("fit.sub"))), helpButton("fit")));
  const st = styleBox(F);
  if (st) card.append(st);
  card.append(el("div", "fit-picks", ...GROUPS.map((g) => pickBox(F, g, ctx, box, show)).filter(Boolean)));
  if (F.picks.e4 === "modern" && F.picks.d4 === "d4_g6") card.append(el("p", "fit-note", t("fit.same_setup")));
  const special = (F.special || []).map((s) => specialLine(F, s)).filter(Boolean);
  if (special.length) card.append(el("div", "fit-special", el("p", "three-lbl", t("fit.special_title")), el("ul", null, ...special)));
  card.append(honest(ctx, F), compare(F));
  box.replaceChildren(card);
}

// My style, from my own games next to players at my level (an estimate, said so).
function styleBox(F) {
  const me = F.style, lv = F.overall;
  if (!me || !lv || !me.white || !me.black) return null;
  const lines = [
    t("fit.style_long", { w: score(me.white.score_long), b: score(me.black.score_long), lw: score(lv.white.score_long), lb: score(lv.black.score_long) }),
    t("fit.style_loss", { w: score(me.white.early_loss), b: score(me.black.early_loss), lw: score(lv.white.early_loss), lb: score(lv.black.early_loss) }),
  ];
  const strong = (me.black.score_long || 0) > me.black.score && (me.white.score_long || 0) > me.white.score;
  const losing = me.black.early_loss > lv.black.early_loss && me.white.early_loss > lv.white.early_loss;
  lines.push(t(strong && losing ? "fit.style_fit" : "fit.style_fit_plain"));
  return el("div", "fit-style", el("p", "three-lbl", t("fit.style_title", { n: n(F.rules.style_games) }), " ", helpButton("fit_style")),
    ...lines.map((x, i) => el("p", i === lines.length - 1 ? "fit-verdict" : null, x)));
}

function pickBox(F, group, ctx, box, show) {
  const id = F.picks[group];
  if (!id) return null;
  const r = F.rows[id], w = (F.why || {})[group] || {}, chosen = (F.choice || {})[group] === id;
  const cur = F.current[group] && F.current[group] !== id ? F.rows[F.current[group]] : null;
  const facts = [
    [t("fit.level"), score(r.level.score) + (cur ? " " + t("fit.vs_now", { name: name(cur.id), score: score(cur.level.score) }) : ""), "fit_level"],
    [t("fit.loss"), t("fit.vs_avg", { v: score(r.level.early_loss), avg: score(w.avg_loss) }), "fit_early"],
    [t("fit.long"), t("fit.vs_avg", { v: score(r.level.long), avg: score(w.avg_long) }), null],
    [t("fit.strong"), score(r.strong.score), null],
    [t("fit.theory"), r.theory.moves != null ? t("fit.theory_value", { moves: n(r.theory.moves), positions: n(r.theory.positions) }) : "–", "fit_theory"],
    [t("fit.mine"), r.mine ? t("fit.mine_value", { n: n(r.mine.games), score: score(r.mine.score) }) : t("fit.mine_none"), null],
  ];
  return el("div", "fit-pick" + (chosen ? " chosen" : ""),
    el("p", "fit-group", t("fit.groups." + group)), el("h3", null, name(id)),
    el("p", "fit-fitline", t("fit.fit_line", { fit: score(r.fit) }), " ", helpButton("fit_score")),
    el("dl", "fit-facts", ...facts.flatMap(([k, v, help]) => [el("dt", null, k, help ? " " : "", help ? helpButton(help) : null), el("dd", null, v)])),
    actions(F, group, id, chosen, ctx, box, show));
}

function actions(F, group, id, chosen, ctx, box, show) {
  const row = el("div", "pz-actions");
  if (!api.PHONE && chosen) {  // the chosen one says so, with a heart that pops right after the click
    row.append(el("span", "chip good liked" + (justChosen === id ? " like-pop" : ""), icon("heart"), t("fit.learning")));
    if (justChosen === id) justChosen = null;
  }
  if (!api.PHONE) {
    row.append(el("button", { class: "btn small" + (chosen ? "" : " primary"), type: "button", onclick: () => choose(F, group, chosen ? null : id, ctx, box, show) },
      t(chosen ? "fit.stop" : "fit.learn")));
    if (show) row.append(el("button", { class: "btn small", type: "button", onclick: () => show(F.rows[id].ucis || [], F.rows[id].color) }, t("fit.explore")));
  } else if (chosen) row.append(el("span", "chip good", t("fit.learning")));
  return row;
}

async function choose(F, group, id, ctx, box, show) {
  try {
    const answer = await api.post("/api/fit/choice", { group, id });
    F.choice = answer.choice;
    const puzzles = ctx.data.puzzles || (ctx.data.puzzles = {});
    puzzles.repertoire = mergeCards(puzzles.repertoire, group, answer.cards);
    ctx.data.repertoire_choices = { ...(ctx.data.repertoire_choices || {}) };  // Today's puzzles are made again
    toast(id ? t("fit.chosen", { name: name(id), n: n(answer.cards.length) }) : t("fit.stopped"));
    justChosen = id;
    draw(box, ctx, show);
  } catch (error) { toast(error.message, true); }
}

function specialLine(F, s) {
  const r = F.rows[s.ids[0]];
  if (!r) return null;
  const vars = { a: name(s.ids[0]), b: s.ids[1] ? name(s.ids[1]) : "", sa: score(r.level.score),
    sb: s.ids[1] ? score(F.rows[s.ids[1]].level.score) : "", win: score(r.level.early_win), loss: score(r.level.early_loss),
    moves: n((r.theory || {}).moves), reach: score(r.reach) };
  return el("li", null, el("b", null, t("fit.special." + s.k + "_title")), " ", t("fit.special." + s.k, vars));
}

// What the picks can't know, said plainly (the task's four limits, with my numbers where there are some).
function honest(ctx, F) {
  const S = ctx.data.skills || {}, tc = S.default, open = ((((S.cost || {})[tc] || {}).skills || {}).openings) || null;
  const hanging = open ? (open.types || []).filter(([k]) => k === "hanging" || k === "hanging_pawn").reduce((a, [, v]) => a + v, 0) : null;
  const caro = F.rows.caro && F.rows.caro.mine;
  const items = [t("fit.honest.style"), t("fit.honest.new"),
    hanging != null ? t("fit.honest.hanging", { share: hanging, caro: caro ? t("fit.mine_value", { n: n(caro.games), score: pct(caro.score, 1) }) : "–" })
      : t("fit.honest.hanging_plain"),
    t("fit.honest.dip")];
  return el("details", "fit-honest", el("summary", null, t("fit.honest_title")), el("ul", null, ...items.map((x) => el("li", null, x))));
}

// Every candidate, group by group, the best fit for me first (lines inside another answer: how often I'd get them).
function compare(F) {
  const box = el("details", "fit-compare", el("summary", null, t("fit.compare_title")));
  for (const group of GROUPS) {
    const ids = Object.keys(F.rows).filter((id) => F.rows[id].group === group && F.rows[id].level.games)
      .sort((a, b) => ((F.rows[b].fit ?? F.rows[b].level.score) || 0) - ((F.rows[a].fit ?? F.rows[a].level.score) || 0));
    box.append(el("p", "three-lbl", t("fit.groups." + group)),
      el("div", "fit-scroll", el("table", "fit-table", el("tr", null, el("th", null, ""), el("th", null, t("fit.fit_short")), el("th", null, t("fit.level_short")),
        el("th", null, t("fit.loss_short")), el("th", null, t("fit.long_short")), el("th", null, t("fit.theory_short")), el("th", null, t("fit.mine_short"))),
      ...ids.map((id) => {
        const r = F.rows[id];
        const label = r.reach != null ? [name(id), el("small", null, " " + t("fit.reach", { reach: score(r.reach) }))] : [name(id)];
        return el("tr", F.picks[group] === id ? "pick" : null, el("td", null, ...label), el("td", null, score(r.fit)),
          el("td", null, score(r.level.score) + ` (${n(r.level.games)})`), el("td", null, score(r.level.early_loss)), el("td", null, score(r.level.long)),
          el("td", null, r.theory.moves != null ? n(r.theory.moves) : "–"), el("td", null, r.mine ? `${n(r.mine.games)} · ${score(r.mine.score)}` : "–"));
      }))));
  }
  return box;
}
