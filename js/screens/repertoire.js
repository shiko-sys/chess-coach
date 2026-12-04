// Review > Openings > My repertoire (trainer step 20): the move I play most in each position I reach (recent games count
// more), as long as I have 3+ games there (chess_coach/repertoire.py). The flagged ones (Stockfish: it costs 10+ points
// of my winning chances, or 2200+ players clearly score better with another move) come with a suggested fix: keep mine
// or play the fix (repertoire.json, POST /api/repertoire). Every position is a card in Today's puzzles (puzzles.js kind
// "rep"), which asks for the move I picked. Laptop only: the choice is saved in the data folder.

import * as api from "../api.js";
import { el, fixed, helpButton, n, pct, toast } from "../dom.js";
import { t } from "../i18n.js";
import * as AN from "./analysis.js";

let ctx = null;
let box = null;
let onShow = null;
let color = "white";
let showAll = false;
const FIRST = 3;  // flagged moves shown before "show more"

export function draw(container, context, show) {
  ctx = context;
  box = container;
  onShow = show;
  const cards = (ctx.data.puzzles && ctx.data.puzzles.repertoire) || [];
  if (!ctx.data.repertoire || !cards.length) {
    box.replaceChildren();
    return;
  }
  render();
}

const choices = () => ctx.data.repertoire_choices || {};
const label = (c, san) => `${c.move_number}${c.color === "white" ? "." : "..."} ${san}`;

function render() {
  const rep = ctx.data.repertoire;
  const cards = ctx.data.puzzles.repertoire.filter((c) => c.color === color);
  const flagged = cards.filter((c) => c.flag && c.fix);
  const sides = el("div", { class: "seg", role: "group" }, ...["white", "black"].map((side) =>
    el("button", { type: "button", "aria-pressed": String(side === color), onclick: () => { color = side; render(); } },
      t("explorer." + side))));
  const out = [el("div", "ex-head", el("div", null, el("h2", null, t("rep.title"), " ", helpButton("rep_what")),
    el("p", "sub", t("rep.sub"))), sides)];
  out.push(el("p", "pz-meta", t("rep.counts", { n: n(cards.length), flagged: n(flagged.length) })));
  const gone = rep.left || {};
  if (gone.checked) {
    const most = Object.entries(gone.moves || {}).sort((a, b) => b[1] - a[1])[0];
    out.push(el("p", "pz-note", t("rep.left", { games: n(gone.games), checked: n(gone.checked), days: gone.days, move: most ? most[0] : "?" })));
  }
  // the first few flagged moves, the rest on a click (the user on 2026-12-04: "too much text")
  const shown = showAll ? flagged : flagged.slice(0, FIRST);
  out.push(flagged.length ? el("div", "rep-list", ...shown.map(item)) : el("p", "empty", t("rep.none_flagged")));
  if (flagged.length > FIRST) {
    out.push(el("button", { class: "btn small ghost", type: "button", onclick: () => { showAll = !showAll; render(); } },
      showAll ? t("explorer.fewer") : t("explorer.more", { n: n(flagged.length - FIRST) })));
  }
  out.push(el("details", "rep-all", el("summary", null, t("rep.all", { n: n(cards.length) })), table(cards)));
  box.replaceChildren(el("section", "card rep-card", ...out));
}

function item(c) {
  const choice = (choices()[c.id] || {}).choice;
  const [, san, games, score] = c.main;
  const pick = (text, value, primary) => el("button", { class: "btn small" + (choice === value ? " primary" : ""), type: "button",
    "aria-pressed": String(choice === value), onclick: () => save(c, value) }, text);
  return el("article", "rep-item" + (choice ? " decided" : ""),
    el("p", "pz-meta", c.path || t("explorer.start")),
    el("p", null, t("rep.you_play", { move: label(c, san), n: n(games), score: pct(score) })),
    el("p", null, el("span", "chip bad", c.flag === "cost" ? t("rep.flag_cost", { n: fixed(c.cost, 0) }) : t("rep.flag_score")), " ",
      el("b", null, t("rep.suggest", { move: label(c, c.fix[1]) }))),
    el("p", "pz-meta", c.strong.length ? t("puzzles.rep_strong", { moves: c.strong.map(([, s, , share]) => `${s} ${pct(share)}`).join(" · "),
      n: n(c.strong_games) }) : t("rep.no_strong")),
    el("div", "pz-actions", pick(t("rep.keep", { move: san }), "keep"), pick(t("rep.fix", { move: c.fix[1] }), "fix"),
      el("button", { class: "btn small ghost", type: "button", onclick: () => onShow && onShow(c.moves, c.color) }, t("rep.show")),
      el("button", { class: "btn small ghost", type: "button", onclick: () => AN.open(ctx, { moves: c.moves, at: "end", flip: c.color === "black" }) },
        t("analysis.open"))));
}

function table(cards) {
  const head = el("tr", null, ...["pos", "move", "games", "score", "strong", "verdict"].map((k, i) =>
    el("th", i > 1 && i < 4 ? "r" : null, t("rep.cols." + k))));
  const rows = cards.map((c) => {
    const [, san, games, score] = c.main;
    const top = c.strong[0];
    const verdict = c.flag && c.fix ? el("span", "chip bad", c.flag === "cost" ? t("rep.flag_cost", { n: fixed(c.cost, 0) }) : t("rep.flag_score"))
      : el("span", "chip good", t("rep.ok"));
    const tr = el("tr", { class: "ex-row", tabindex: "0", title: t("rep.show") },
      el("td", { dir: "ltr" }, c.path ? c.path.split(" ").slice(-3).join(" ") : t("explorer.start")),
      el("td", null, el("b", null, label(c, san))), el("td", "r", n(games)), el("td", "r", pct(score)),
      el("td", null, top ? `${top[1]} ${pct(top[3])}` : "–"), el("td", null, verdict));
    tr.addEventListener("click", () => onShow && onShow(c.moves, c.color));
    tr.addEventListener("keydown", (event) => { if (event.key === "Enter" && onShow) onShow(c.moves, c.color); });
    return tr;
  });
  return el("div", "table-wrap", el("table", "data ex-table", el("thead", null, head), el("tbody", null, ...rows)));
}

async function save(c, choice) {
  const now = choices()[c.id];
  const clear = now && now.choice === choice;  // a second click on the same choice clears it
  try {
    const r = await api.post("/api/repertoire", { id: c.id, choice: clear ? null : choice, move: choice === "fix" ? c.fix[0] : c.main[0] });
    ctx.data.repertoire_choices = r.choices;  // a new object: Today's trainer is made again with it
    toast(t(clear ? "rep.cleared" : "rep.saved_" + choice));
    render();
  } catch (e) {
    toast(e.message || String(e), true);
  }
}
