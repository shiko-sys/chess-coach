// Extras step 18: a GitHub-style calendar of my chess days, on Progress's first page (app and phone): one square per day
// for the last 53 weeks, darker the more I played: my games (the update counts them: chess_coach/chess_days.py,
// data.calendar) and my puzzles (Today's answers and the sprint's puzzles, from the puzzle progress both devices share;
// its log keeps 182 days, older days keep their count in `past`). A tap on a day says what it held.

import * as api from "./api.js";
import { el, fmtDate, helpButton, n, svgEl } from "./dom.js";
import { locale, t } from "./i18n.js";
import { addDays, day, dayOf, monday } from "./puzzles.js";

const WEEKS = 53, CELL = 12, GAP = 3, TOP = 16;

function puzzleDays(state) {
  const out = {};
  const add = (d, k) => { if (d && k) out[d] = (out[d] || 0) + k; };
  const logged = {};
  for (const e of (state && state.log) || []) logged[e.d] = (logged[e.d] || 0) + 1;
  for (const [d, counts] of Object.entries((state && state.past) || {})) logged[d] = Math.max(logged[d] || 0, counts[0] || 0);
  for (const [d, k] of Object.entries(logged)) add(d, k);
  for (const run of (state && state.sprint && state.sprint.runs) || []) add(dayOf(new Date(run[0])), (run[2] || 0) + (run[3] || 0));
  return out;
}

function levels(totals) {  // the day's shade (1-4) by where it falls among my days with chess (quartiles, as GitHub)
  const sorted = totals.filter((x) => x > 0).sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] || 1;
  const cuts = [q(0.25), q(0.5), q(0.75)];
  return (x) => (!x ? 0 : x <= cuts[0] ? 1 : x <= cuts[1] ? 2 : x <= cuts[2] ? 3 : 4);
}

export function daysCard(ctx) {
  const cal = ctx.data && ctx.data.calendar;
  if (!cal) return null;  // before the next update
  const card = el("article", "card days-card");
  api.puzzleState().catch(() => null).then((state) => draw(card, cal, puzzleDays(state || {})));
  return card;
}

function draw(card, cal, puzzles) {
  const today = day(), start = addDays(monday(today), -7 * (WEEKS - 1));
  const games = cal.games || {}, list = [];
  for (let d = start; d <= today; d = addDays(d, 1)) {
    const g = d <= cal.to ? games[d] || 0 : 0, p = puzzles[d] || 0;
    list.push({ d, g, p, total: g + p });
  }
  const shade = levels(list.map((x) => x.total));
  const year = list.slice(-365), active = year.filter((x) => x.total > 0).length;
  let best = 0, run = 0;
  for (const x of list) { run = x.total ? run + 1 : 0; best = Math.max(best, run); }
  let now = 0;
  for (let i = list.length - 1; i >= 0 && (list[i].total || (i === list.length - 1)); i--) if (list[i].total) now += 1;
  const width = WEEKS * (CELL + GAP), height = TOP + 7 * (CELL + GAP);
  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, width, height, class: "days-grid", role: "img",
    "aria-label": t("progress.days.title") });
  let month = "";
  const info = el("p", "days-info", t("progress.days.tap"));
  list.forEach((x, i) => {
    const week = Math.floor(i / 7), row = i % 7, cx = week * (CELL + GAP), cy = TOP + row * (CELL + GAP);
    const m = x.d.slice(0, 7);
    if (row === 0 && m !== month && week < WEEKS - 2) {  // a month's name over its first week
      month = m;
      const label = svgEl("text", { x: cx, y: 11, class: "days-month" });
      label.textContent = new Date(x.d + "T12:00:00").toLocaleDateString(locale(), { month: "short" });
      svg.append(label);
    }
    const rect = svgEl("rect", { x: cx, y: cy, width: CELL, height: CELL, rx: 3, class: "lv" + shade(x.total) + (x.d === today ? " today" : "") });
    const title = svgEl("title");
    title.textContent = dayText(x);
    rect.append(title);
    rect.addEventListener("click", () => { info.textContent = dayText(x); });
    svg.append(rect);
  });
  const scroll = el("div", { class: "days-scroll", dir: "ltr" }, svg);
  const legend = el("div", "days-legend", el("span", null, t("progress.days.less")),
    ...[0, 1, 2, 3, 4].map((k) => el("i", "lv" + k)), el("span", null, t("progress.days.more")));
  card.replaceChildren(
    el("div", "card-head", el("div", null, el("h2", null, t("progress.days.title")),
      el("p", "sub", t("progress.days.sub", { n: n(active), best: n(best), now: n(now) }))), helpButton("chess_days")),
    scroll, el("div", "days-foot", info, legend));
  requestAnimationFrame(() => { scroll.scrollLeft = scroll.scrollWidth; });  // the newest weeks in view on a phone
}

function dayText(x) {
  const when = fmtDate(x.d);
  if (!x.total) return t("progress.days.none", { date: when });
  return t("progress.days.day", { date: when, games: n(x.g), puzzles: n(x.p) });
}
