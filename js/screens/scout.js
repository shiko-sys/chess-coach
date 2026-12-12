// Get ready for an opponent (extras step 27, Review > Get ready, laptop): type a chess.com username; a background job
// (chess_coach/scout.py) fetches their public games of the last 6 months, shows what they play as White and Black with
// their scores, their results by time class and hour, how their games end and "what to play" (my repertoire against
// their most played moves), then a quick Stockfish check of their newest 50 games gives their big mistakes by phase next
// to mine. Kept in the data folder (scout\), never on the phone site.

import * as api from "../api.js";
import { duration, el, fmtDate, helpButton, n, toast } from "../dom.js";
import { has, openingAr, t } from "../i18n.js";
import { inputWithClear, shake, swapText } from "../motion.js";

let ctx = null, box = null, poll = 0, shown = null, lastState = null;

export function leave() {
  clearTimeout(poll);
  poll = 0;
}

const name = (family) => openingAr(family) || family;
const pctOf = (x, total) => (total ? Math.round((100 * x) / total) : 0);
const reason = (why) => { const key = "scout.reasons." + String(why).toLowerCase().replace(/[^a-z0-9]+/g, "_"); return has(key) ? t(key) : why; };

export async function draw(container, context) {
  ctx = context;
  box = container;
  leave();
  box.replaceChildren(el("div", "card", el("p", "fine", t("app.loading"))));
  await refresh(true);
}

async function refresh(first = false) {
  let st = null;
  try { st = await api.get("/api/scout/status"); } catch (error) { box.replaceChildren(el("div", "card", el("p", "fine", error.message))); return; }
  if (!box.isConnected) return;
  const job = st.job || {};
  const finished = lastState === "running" && !job.running;
  lastState = job.running ? "running" : job.state;
  if (first && !shown && job.user && (job.running || job.state === "done")) shown = job.user;
  if (first && !shown && st.saved.length) shown = st.saved[0].user;
  if (finished && job.state === "done" && job.user) shown = job.user;
  if (finished && job.state === "failed") toast(job.error || t("scout.failed"), true);
  let data = null;
  if (shown) { try { data = await api.get("/api/scout?user=" + encodeURIComponent(shown)); } catch (error) { data = null; } }
  if (!box.isConnected) return;
  box.replaceChildren(startCard(st), ...(data ? report(data, job) : []));
  clearTimeout(poll);
  if (job.running) poll = setTimeout(() => refresh(), 1500);
}

function startCard(st) {
  const job = st.job || {};
  const input = el("input", { class: "input", type: "text", placeholder: t("scout.placeholder"), autocomplete: "off", spellcheck: "false",
    maxlength: "40", "aria-label": t("scout.placeholder") });
  const go = el("button", { class: "btn primary", type: "submit", disabled: job.running || null }, t("scout.go"));
  const form = el("form", "sc-form", inputWithClear(input, t("scout.clear")), go);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const user = input.value.trim();
    if (!user) return;
    go.disabled = true;
    swapText(go, t("scout.checking"));
    try {
      await api.post("/api/scout/start", { username: user });
      shown = user;
      lastState = "running";
      refresh();
    } catch (error) {
      toast(error.message, true);
      shake(input);
      go.disabled = false;
      swapText(go, t("scout.go"));
    }
  });
  const card = el("article", "card sc-start",
    el("div", "card-head", el("div", null, el("h2", null, t("scout.title")), el("p", "sub", t("scout.sub"))), helpButton("scout")), form);
  if (job.running) {
    const step = job.key === "fetch" ? t("scout.step_fetch", { done: n(job.done || 0), total: n(job.total || 0) })
      : job.key === "stockfish" ? t("scout.step_sf", { done: n(job.done || 0), total: n(job.total || 0) }) + (job.eta ? " · " + t("update.left", { time: duration(job.eta) }) : "")
      : t("scout.step_summary");
    const share = job.total ? job.done / job.total : null;
    card.append(el("div", "sc-job", el("b", null, t("scout.running", { user: job.user || "" })), el("span", null, step),
      el("div", "bar" + (share == null ? " indeterminate" : ""), el("i", { style: { width: Math.round((share || 0) * 100) + "%" } })),
      el("p", "fine", t("scout.keeps_going"))));
  }
  if (st.saved.length) {
    card.append(el("div", "sc-saved", el("span", "lbl", t("scout.saved")), ...st.saved.map((s) =>
      el("button", { type: "button", class: "chip" + (shown && s.user.toLowerCase() === shown.toLowerCase() ? " accent" : ""),
        onclick: () => { shown = s.user; refresh(); } }, `${s.user} · ${n(s.games)}`))));
  }
  return card;
}

// ---------------------------------------------------------------- what was found
function report(d, job) {
  const out = [];
  const busy = job.running && job.user && job.user.toLowerCase() === d.username.toLowerCase();
  // one headline: who they are; then a strength and a weak spot side by side
  const head = el("article", "card sc-head",
    el("div", "card-head", el("div", null, el("h2", null, d.username),
      el("p", "sub", t("scout.head_sub", { n: n(d.games), from: fmtDate(d.first), to: fmtDate(d.last), when: fmtDate(d.fetched) })))),
    el("div", "split", ...["white", "black"].map((c) => {
      const s = d.by_color[c];
      return el("div", null, el("span", "lbl", t("scout.as_" + c)), el("b", null, s.games ? `${s.score}%` : "–"),
        el("small", null, s.games ? " " + t("scout.wdl", { w: n(s.win), d: n(s.draw), l: n(s.loss) }) : ""));
    })));
  const sums = keyPoints(d);
  if (sums.length) head.append(el("div", "sc-points", ...sums));
  out.push(head);
  out.push(openingsCard(d), whenCard(d), mistakesCard(d, busy), linesCard(d));
  return out;
}

function keyPoints(d) {
  const all = [];
  for (const c of ["white", "black"]) for (const o of d.openings[c] || []) if (o.games >= 5) all.push({ ...o, color: c });
  const out = [];
  if (all.length >= 2) {
    const best = all.reduce((a, o) => (o.score > a.score ? o : a)), worst = all.reduce((a, o) => (o.score < a.score ? o : a));
    if (best !== worst) {
      out.push(el("p", "sk-good", "▲ " + t("scout.their_best", { opening: name(best.family), color: t("scout.as_" + best.color).toLowerCase(), p: best.score, n: n(best.games) })));
      out.push(el("p", "sk-weak", "▼ " + t("scout.their_worst", { opening: name(worst.family), color: t("scout.as_" + worst.color).toLowerCase(), p: worst.score, n: n(worst.games) })));
    }
  }
  const losses = d.endings.loss || [], lost = losses.reduce((a, [, k]) => a + k, 0);
  const time = losses.find(([why]) => why === "timeout");
  if (time && lost >= 10 && time[1] / lost >= 0.25) out.push(el("p", "sk-weak", "⏱ " + t("scout.lose_on_time", { p: pctOf(time[1], lost) })));
  return out;
}

function openingsCard(d) {
  const col = (c) => el("div", null, el("h3", null, t("scout.as_" + c)), ...(d.openings[c] || []).map((o) =>
    el("div", "sc-bar", el("span", "sc-fam", name(o.family)), el("span", "sc-n", n(o.games)),
      el("span", "sc-track", el("i", { style: { width: (o.score || 0) + "%" } })), el("b", null, `${o.score}%`))));
  return el("article", "card", el("div", "card-head", el("h2", null, t("scout.openings")), helpButton("scout_openings")),
    el("div", "sc-cols", col("white"), col("black")));
}

function whenCard(d) {
  const classes = Object.entries(d.by_class).map(([tc, s]) => el("div", "sc-row", el("b", null, t("scopes." + tc)),
    el("span", null, t("scout.class_line", { n: n(s.games), p: s.score, w: n(s.win), d: n(s.draw), l: n(s.loss) })),
    el("span", "fine", s.rating ? t("scout.rating", { r: n(s.rating) }) : "")));
  const most = Math.max(1, ...d.by_hour.map(([, k]) => k));
  const hours = new Map(d.by_hour.map(([h, k, s]) => [h, [k, s]]));
  const bars = el("div", "sc-hours", ...Array.from({ length: 24 }, (_, h) => {
    const [k, s] = hours.get(h) || [0, null];
    return el("i", { class: s == null ? "none" : s >= 55 ? "good" : s <= 45 ? "bad" : "", style: { height: Math.max(4, Math.round((k / most) * 56)) + "px" },
      title: k ? t("scout.hour_title", { h, n: n(k), p: s }) : String(h) });
  }));
  const ends = (key) => {
    const list = d.endings[key] || [], total = list.reduce((a, [, k]) => a + k, 0);
    return total ? el("p", null, el("b", null, t("scout.ends_" + key) + " "), list.slice(0, 4).map(([why, k]) => `${reason(why)} ${pctOf(k, total)}%`).join(" · ")) : null;
  };
  return el("article", "card", el("div", "card-head", el("h2", null, t("scout.when")), helpButton("scout_when")),
    el("div", "sc-rows", ...classes), el("p", "lbl", t("scout.by_hour")), bars, el("div", "sc-hour-axis", el("span", null, "0"), el("span", null, "12"), el("span", null, "23")),
    ends("win"), ends("loss"), ends("draw"));
}

function mistakesCard(d, busy) {
  const card = el("article", "card", el("div", "card-head", el("h2", null, t("scout.mistakes")), helpButton("scout_mistakes", { games: 50 })));
  const a = d.analysis;
  if (!a) {
    card.append(el("p", "fine", busy ? t("scout.checking_games") : t("scout.no_check")));
    return card;
  }
  const per100 = (c, k) => (c && c.open[k] >= 30 ? ((100 * c.blunders[k]) / c.open[k]).toFixed(1) : "–");
  const rows = [];
  for (const [tc, them] of Object.entries(a.them)) {
    const me = (d.me || {})[tc];
    rows.push(el("tr", null, el("th", { colspan: 3 }, `${t("scopes." + tc)} · ${t("scout.their_games", { n: n(them.games) })}`)));
    ["opening", "middlegame", "endgame"].forEach((phase, k) => {
      const v1 = per100(them, k), v2 = per100(me, k);
      const worse = v1 !== "–" && v2 !== "–" && Number(v1) > Number(v2) * 1.15, better = v1 !== "–" && v2 !== "–" && Number(v1) < Number(v2) * 0.87;
      rows.push(el("tr", null, el("td", null, t("compare.metrics." + phase)), el("td", "r", el("b", { class: worse ? "sc-hi" : better ? "sc-lo" : "" }, v1)), el("td", "r", v2)));
    });
  }
  card.append(el("div", "table-wrap", el("table", "data", el("thead", null, el("tr", null, el("th", null, t("scout.per100")),
    el("th", "r", t("scout.them")), el("th", "r", t("scout.me")))), el("tbody", null, ...rows))),
  el("p", "fine", t("scout.check_note", { games: n(a.games), positions: n(a.positions), nodes: n(a.nodes) })));
  return card;
}

function linesCard(d) {
  const card = el("article", "card", el("div", "card-head", el("h2", null, t("scout.what_to_play")), helpButton("scout_lines")));
  for (const mine of ["white", "black"]) {
    const lines = (d.lines || {})[mine] || [];
    card.append(el("h3", null, t("scout.me_as_" + mine)));
    if (!lines.length) { card.append(el("p", "fine", t("scout.no_lines"))); continue; }
    for (const line of lines) {
      const chips = line.plies.map((p, i) => {
        const no = Math.floor(i / 2) + 1, text = i % 2 === 0 ? `${no}. ${p.san}` : (i === 0 ? `${no}... ${p.san}` : p.san);
        return el("span", { class: "sc-ply " + (p.who === "me" ? "me" : "them"),
          title: p.who === "me" ? t("scout.ply_me", { n: n(p.games), p: p.score }) : t("scout.ply_them", { n: n(p.games), share: p.share, p: p.score }) },
        text, p.who === "them" ? el("small", null, ` ${p.share}%`) : p.fix ? el("small", null, " ✓") : null);
      });
      card.append(el("div", "sc-line", ...chips, el("span", "fine", " " + t("scout.end_" + line.end))));
    }
  }
  card.append(el("p", "fine", t("scout.lines_note")));
  return card;
}
