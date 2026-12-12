// Extras step 17: the cat. An original cat drawn here in SVG code (no picture files), in the app and on the phone. It
// grows with XP, and XP is never stored: it is counted again from the logs every time, so whatever the sync carries,
// both devices show the same cat. Today's puzzles, the puzzle sprint and After the opening's quiz are in the puzzle
// progress both devices share (puzzles.js); the trainers only the laptop has (play-outs, the pop quiz, the Maia
// ladder, guess the move, endgames, the coach in Play, scouting, thinking deep) come from chess_coach/xp.py: GET /api/xp in the app,
// data.json's "xp" on the phone. It looks sleepy after SLEEPY_DAYS days without training, celebrates a streak of
// PARTY_STREAK+ days, and reacts a little in Play and the puzzles: happy on a good find, shocked on a blunder.
// Settings > Look turns it off.

import * as api from "./api.js";
import { el, helpButton, n } from "./dom.js";
import { t } from "./i18n.js";
import { day, dayOf } from "./puzzles.js";

// XP for each thing done. The laptop's part is the same table in chess_coach/xp.py (a test checks it).
export const XP = {
  puzzle_right: 10, puzzle_wrong: 2,     // Today's puzzles, every kind: each answer ("show the answer" = wrong)
  sprint_solved: 3,                      // the puzzle sprint: each puzzle solved
  opening_right: 6, opening_wrong: 2,    // After the opening's quiz: a position's first answer of the day
  playout_try: 5, playout_won: 20,       // Finish the job / Save the game
  quiz_right: 10, quiz_wrong: 2,         // Play's pop quiz and the habit questions
  ladder_game: 5, ladder_win: 25, ladder_badge: 50,  // the Maia ladder (a level's first win = its badge)
  guess_game: 2,                         // guess the move: a finished game, plus its points
  endgame_try: 5, endgame_done: 20,      // Play > Endgames
  coach_game: 10,                        // a game of 10+ moves with the coach next to me
  scout: 10,                             // a player scouted (Review > Get ready)
  deep_try: 5, deep_solved: 15,          // Think deep (trainer step 29): every try, and a bonus when solved
};
export const STAGES = [0, 150, 500, 1500, 4000, 10000];  // the XP where each of the cat's 6 stages starts
export const SLEEPY_DAYS = 3;   // days without any training: the cat dozes off
export const PARTY_STREAK = 3;  // days in a row (today included): the cat celebrates
const GOOD_FIND = 15;           // Play: his move gave me this many points of winning chances, and my move kept them
const SOURCES = ["puzzles", "sprint", "opening", "playout", "quiz", "ladder", "guess", "endgame", "coach", "scout", "deep"];
const KEY = "chess-coach-cat";  // this device's last stage seen, for "your cat grew"

const sum = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- XP from the logs
let laptopCache = null, laptopAt = 0;
export async function laptopXp(ctx) {  // {days: {day: {source: xp}}} of the laptop-only trainers
  if (api.PHONE) return (ctx.data && ctx.data.xp) || null;
  if (!laptopCache || Date.now() - laptopAt > 3000) {
    try { laptopCache = await api.get("/api/xp"); laptopAt = Date.now(); } catch (e) { /* the server is closing */ }
  }
  return laptopCache;
}

// {day: {source: xp}} from the puzzle progress (`state`) and the laptop's part.
export function xpDays(state, laptop) {
  const days = {}, s = state || {};
  const add = (d, source, xp) => { if (!d || !xp) return; const o = days[d] || (days[d] = {}); o[source] = (o[source] || 0) + xp; };
  for (const e of s.log || []) add(e.d, "puzzles", e.r ? XP.puzzle_right : XP.puzzle_wrong);
  const seen = new Set();
  for (const [time, id, right] of s.ao || []) {
    const d = dayOf(new Date(time));
    if (seen.has(d + "|" + id)) continue;  // a position counts once a day
    seen.add(d + "|" + id);
    add(d, "opening", right ? XP.opening_right : XP.opening_wrong);
  }
  // the days older than the log keep their counts (puzzles.js prune); a day in both keeps the bigger XP
  for (const [d, [answers = 0, right = 0, aoRight = 0, aoWrong = 0]] of Object.entries(s.past || {})) {
    const puzzles = right * XP.puzzle_right + (answers - right) * XP.puzzle_wrong;
    const opening = aoRight * XP.opening_right + aoWrong * XP.opening_wrong;
    const o = days[d] || (days[d] = {});
    if (puzzles > (o.puzzles || 0)) o.puzzles = puzzles;
    if (opening > (o.opening || 0)) o.opening = opening;
  }
  for (const run of (s.sprint && s.sprint.runs) || []) add(dayOf(new Date(run[0])), "sprint", (run[2] || 0) * XP.sprint_solved);
  for (const [d, o] of Object.entries((laptop && laptop.days) || {})) {
    for (const [source, xp] of Object.entries(o || {})) add(d, source, Number(xp) || 0);
  }
  return days;
}

// Everything the cat shows: the XP (total, by trainer, today, this week), the stage, the days in a row and the days off.
export function xpInfo(state, laptop) {
  const days = xpDays(state, laptop), by = {};
  let total = 0;
  for (const o of Object.values(days)) for (const [source, xp] of Object.entries(o)) { total += xp; by[source] = (by[source] || 0) + xp; }
  const active = new Set(Object.keys(days).filter((d) => sum(days[d]) > 0));
  const today = day(), last = [...active].sort().pop() || null;
  const off = last ? Math.round((new Date(today + "T12:00:00") - new Date(last + "T12:00:00")) / 86400000) : null;
  let i = active.has(today) ? 0 : -1, streak = 0;
  while (active.has(day(i))) { streak += 1; i -= 1; }
  let week = 0;
  for (let k = 0; k < 7; k++) week += sum(days[day(-k)]);
  const stage = STAGES.filter((x) => total >= x).length - 1;
  return { total, by, days, active, last, off, streak, stage, from: STAGES[stage], next: STAGES[stage + 1] ?? null,
    today: sum(days[today]), week };
}

// True once, when the cat has reached a stage this device hasn't shown yet (the first look only remembers it).
export function grew(info) {
  let seen = null;
  try { seen = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { /* no storage: never a party */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ stage: info.stage })); } catch (e) { /* as above */ } };
  if (!seen || typeof seen.stage !== "number") { keep(); return false; }
  if (info.stage !== seen.stage) keep();
  return info.stage > seen.stage;
}

export function todayMood(info) {
  if (info.off != null && info.off >= SLEEPY_DAYS) return "sleepy";
  if (info.today > 0 && info.streak >= PARTY_STREAK) return "party";
  return info.today > 0 ? "happy" : "idle";
}

// ---------------------------------------------------------------- the drawing
const C = { fur: "#f2a65a", dark: "#d9822f", belly: "#ffe6c7", line: "#5e3a1c", ear: "#f6a5a0", eye: "#2a2320", nose: "#e27c7f" };
const BODY = [0.74, 0.84, 0.92, 1, 1, 1];  // a kitten is mostly head: the body grows faster than the head
const HEAD = [0.86, 0.9, 0.95, 1, 1, 1];
const TAIL = [0.55, 0.8, 0.9, 1, 1, 1];

// 2026-12-12: what the cat wears for the time of year: a lantern (fanous) in Ramadan (the Islamic calendar's month 9, from
// the browser's own calendar data), a knit hat in winter (December to February). null the rest of the year.
export function season(date = new Date()) {
  try {
    const month = Number(new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { month: "numeric" }).format(date).replace(/\D/g, ""));
    if (month === 9) return "ramadan";
  } catch (e) { /* no Islamic calendar here */ }
  return [11, 0, 1].includes(date.getMonth()) ? "winter" : null;
}

function eyes(mood) {
  if (mood === "clock") {  // eyes up to the clock, a worried mouth (Play: my clock is running low)
    return `<ellipse cx="52" cy="46" rx="4.3" ry="5.6" fill="${C.eye}"/><ellipse cx="72" cy="46" rx="4.3" ry="5.6" fill="${C.eye}"/>
      <circle cx="53.6" cy="43.6" r="1.6" fill="#fff"/><circle cx="73.6" cy="43.6" r="1.6" fill="#fff"/>
      <path d="M55 64q5-3.4 10 0" fill="none" stroke="${C.line}" stroke-width="1.6" stroke-linecap="round"/>`;
  }
  if (mood === "happy" || mood === "party") {
    return `<path d="M45.2 50.5q4.8-6.5 9.6 0M65.2 50.5q4.8-6.5 9.6 0" fill="none" stroke="${C.eye}" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M53.5 61.5q6.5 8 13 0z" fill="#b5474f" stroke="${C.line}" stroke-width="1.4" stroke-linejoin="round"/>
      <circle cx="43.5" cy="58.5" r="3.6" fill="#f48a8a" opacity=".55"/><circle cx="76.5" cy="58.5" r="3.6" fill="#f48a8a" opacity=".55"/>`;
  }
  if (mood === "shocked") {
    return `<circle cx="50" cy="48.5" r="6.4" fill="#fff" stroke="${C.eye}" stroke-width="1.6"/><circle cx="70" cy="48.5" r="6.4" fill="#fff" stroke="${C.eye}" stroke-width="1.6"/>
      <circle cx="50" cy="49" r="2.3" fill="${C.eye}"/><circle cx="70" cy="49" r="2.3" fill="${C.eye}"/>
      <ellipse cx="60" cy="64.5" rx="3.3" ry="4.2" fill="#7a2f36" stroke="${C.line}" stroke-width="1.2"/>
      <path d="M86 32q-3.6 5 0 7.2q3.6-2.2 0-7.2z" fill="#8fd8ff" stroke="${C.line}" stroke-width=".8"/>`;
  }
  if (mood === "sleepy") {
    return `<path d="M45 50q5 3.8 10 0M65 50q5 3.8 10 0" fill="none" stroke="${C.eye}" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M57.5 63q2.5 1.6 5 0" fill="none" stroke="${C.line}" stroke-width="1.6" stroke-linecap="round"/>`;
  }
  return `<g class="cat-eyes"><ellipse cx="50" cy="49" rx="4.3" ry="5.6" fill="${C.eye}"/><ellipse cx="70" cy="49" rx="4.3" ry="5.6" fill="${C.eye}"/>
      <circle cx="51.6" cy="47" r="1.6" fill="#fff"/><circle cx="71.6" cy="47" r="1.6" fill="#fff"/></g>
    <path d="M60 60c0 3-4 4.2-6.3 2.2M60 60c0 3 4 4.2 6.3 2.2" fill="none" stroke="${C.line}" stroke-width="1.6" stroke-linecap="round"/>`;
}

// The cat at a stage (0-5) in a mood (idle, happy, shocked, sleepy, party), as SVG text (viewBox 120 x 120).
export function catSvg(stage, mood = "idle", outfit = season()) {
  const s = Math.max(0, Math.min(STAGES.length - 1, stage | 0));
  const bs = BODY[s], hs = HEAD[s], tl = TAIL[s], dy = (1 - bs) * 42;
  const L = `stroke="${C.line}" stroke-width="2.2" stroke-linejoin="round"`;
  const tail = `M79 105C97 104 107 ${97 - 14 * tl} 100 ${104 - 40 * tl}`;
  const neck = s >= 3  // a scarf in the app's colors from stage 4, a collar with a bell at stage 3
    ? `<path d="M42 71q18 9 36 0l1.5 6.5q-19.5 10-39 0z" fill="#0b9fb5" stroke="${C.line}" stroke-width="1.6" stroke-linejoin="round"/>
       <path d="M48 74.5l2 6M56 76.3l1 6.2M64 76.3l-.6 6" stroke="#fff" stroke-opacity=".45" stroke-width="1.6"/>
       <path d="M66 77l5 15-7 1.6-3.2-14.6z" fill="#4b47c4" stroke="${C.line}" stroke-width="1.4" stroke-linejoin="round"/>`
    : s === 2 ? `<path d="M44 74q16 7 32 0" fill="none" stroke="#d94848" stroke-width="4.5" stroke-linecap="round"/>
       <circle cx="60" cy="79" r="3.6" fill="#ffd24a" stroke="${C.line}" stroke-width="1.3"/><path d="M58.4 79.6h3.2" stroke="${C.line}" stroke-width="1"/>` : "";
  const glasses = s >= 4 ? `<g fill="none" stroke="#3b2b1d" stroke-width="1.8"><circle cx="50" cy="49" r="7.4"/><circle cx="70" cy="49" r="7.4"/>
       <path d="M57.4 48.5q2.6-2 5.2 0M42.6 47.5l-6-2M77.4 47.5l6-2"/></g>` : "";
  const crown = s >= 5 ? `<path d="M47 29l1.8-13 6.4 7.4 4.8-10.4 4.8 10.4 6.4-7.4 1.8 13z" fill="#ffd24a" stroke="${C.line}" stroke-width="1.6" stroke-linejoin="round"/>
       <circle cx="60" cy="22.5" r="1.8" fill="#e5484d"/>` : "";
  const hat = mood === "party" ? `<g transform="rotate(-18 47 27)"><path d="M47 6L37 30h20z" fill="#8b7cf6" stroke="${C.line}" stroke-width="1.6" stroke-linejoin="round"/>
       <path d="M42.5 18l6 3M40.5 24l9 4" stroke="#ffd24a" stroke-width="2" stroke-linecap="round"/><circle cx="47" cy="6" r="3.2" fill="#ffd24a" stroke="${C.line}" stroke-width="1.2"/></g>` : "";
  const extra = mood === "sleepy"
    ? `<g class="cat-zz" fill="none" stroke="#9fd7ff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path class="z1" d="M90 34h7l-7 8h7"/><path class="z2" d="M101 16h5.5l-5.5 6h5.5"/></g>`
    : mood === "shocked" ? `<g class="cat-bang"><path d="M104 14v13" stroke="#ff5b5b" stroke-width="4.4" stroke-linecap="round"/><circle cx="104" cy="34.5" r="2.6" fill="#ff5b5b"/></g>`
    : mood === "party" ? `<g class="cat-confetti"><rect x="12" y="22" width="6" height="3" rx="1" fill="#ffd24a"/><rect x="100" y="30" width="6" height="3" rx="1" fill="#ff6fae"/>
       <circle cx="22" cy="46" r="2.2" fill="#17cde7"/><circle cx="106" cy="54" r="2.2" fill="#9ad73c"/><rect x="18" y="66" width="5" height="3" rx="1" fill="#8b7cf6"/>
       <circle cx="98" cy="12" r="2" fill="#ffa24a"/></g>` : "";
  const tilt = mood === "sleepy" ? " rotate(-7 60 74)" : "";
  const beanie = outfit === "winter" && !hat && s < 5  // a knit hat with a pompom (the crown and the party hat win)
    ? `<path d="M36.5 36q2-17 23.5-17t23.5 17q-23.5-6.5-47 0z" fill="#c9483f" stroke="${C.line}" stroke-width="1.6" stroke-linejoin="round"/>
       <path d="M36 36.5q24-7 48 0l-.4 4.2q-23.6-6.6-47.2 0z" fill="#f3efe6" stroke="${C.line}" stroke-width="1.4" stroke-linejoin="round"/>
       <circle cx="60" cy="17.5" r="4.6" fill="#f3efe6" stroke="${C.line}" stroke-width="1.4"/>` : "";
  const lantern = outfit === "ramadan"  // a fanous beside the cat, with a warm glow
    ? `<g class="cat-fanous"><circle cx="101" cy="86" r="13" fill="#ffcf6b" opacity=".18"/>
       <path d="M101 66v5" stroke="${C.line}" stroke-width="1.6" stroke-linecap="round"/>
       <path d="M95 71h12l-2 4h-8z" fill="#d4a13a" stroke="${C.line}" stroke-width="1.3" stroke-linejoin="round"/>
       <path d="M96 75h10l2.5 12-2.5 7h-10l-2.5-7z" fill="#ffd56b" stroke="${C.line}" stroke-width="1.4" stroke-linejoin="round"/>
       <path d="M101 75v19M96.5 87h9" stroke="#b0412e" stroke-width="1.2"/><path d="M97 94h8l-1.5 3h-5z" fill="#d4a13a" stroke="${C.line}" stroke-width="1.2" stroke-linejoin="round"/></g>` : "";
  const clock = mood === "clock" ? `<g class="cat-clock"><circle cx="100" cy="22" r="9" fill="#fff" stroke="${C.line}" stroke-width="1.8"/>
       <path d="M100 16.5V22l4 2.4" fill="none" stroke="#d94848" stroke-width="1.8" stroke-linecap="round"/></g>` : "";
  return `<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false"><g class="cat-all">
    <g transform="translate(60 114) scale(${bs}) translate(-60 -114)">
      <g class="cat-tail"><path d="${tail}" fill="none" stroke="${C.line}" stroke-width="11" stroke-linecap="round"/>
        <path d="${tail}" fill="none" stroke="${C.fur}" stroke-width="6.6" stroke-linecap="round"/></g>
      <path d="M39 110C35 90 43 71 60 71S85 90 81 110z" fill="${C.fur}" ${L}/>
      <path d="M51 110C49 96 53 84 60 84S71 96 69 110z" fill="${C.belly}"/>
      <path d="M42 87q4 2 7 0M78 87q-4 2-7 0M41 96q4 2 7 0M79 96q-4 2-7 0" fill="none" stroke="${C.dark}" stroke-width="2" stroke-linecap="round"/>
      <ellipse cx="50" cy="110" rx="8.5" ry="5" fill="${C.belly}" ${L}/><ellipse cx="70" cy="110" rx="8.5" ry="5" fill="${C.belly}" ${L}/>
      ${neck}
    </g>
    <g transform="translate(0 ${dy.toFixed(1)}) translate(60 51) scale(${hs}) translate(-60 -51)${tilt}">
      <path d="M35 47L37 21l18 13z" fill="${C.fur}" ${L}/><path d="M85 47L83 21 65 34z" fill="${C.fur}" ${L}/>
      <path d="M39.5 40l1-12 9 7z" fill="${C.ear}"/><path d="M80.5 40l-1-12-9 7z" fill="${C.ear}"/>
      <ellipse cx="60" cy="51" rx="28" ry="23.5" fill="${C.fur}" ${L}/>
      <path d="M60 28.5v7M52.5 30l1.6 6M67.5 30l-1.6 6" stroke="${C.dark}" stroke-width="2.4" stroke-linecap="round"/>
      <ellipse cx="60" cy="61" rx="12.5" ry="8.2" fill="${C.belly}"/>
      <path d="M46 59H33M46 62.5l-12 3.5M74 59h13M74 62.5l12 3.5" stroke="${C.line}" stroke-width="1.2" stroke-linecap="round" opacity=".5"/>
      ${eyes(mood)}
      <path d="M57 56.5h6l-3 3.4z" fill="${C.nose}" stroke="${C.line}" stroke-width="1" stroke-linejoin="round"/>
      ${glasses}${crown}${hat}${beanie}
    </g></g>${extra}${lantern}${clock}</svg>`;
}

// A cat that can change its mood for a moment (Play, the puzzles): face(stage).mood("happy").
export function face(stage = 0, size = "small") {
  const box = el("span", "cat cat-" + size);
  let current = stage, timer = 0, shown = null;
  const show = (mood) => {
    shown = mood;
    box.className = `cat cat-${size} ${mood}`;
    box.innerHTML = catSvg(current, mood);
  };
  show("idle");
  return {
    el: box,
    mood(mood, ms = 2600) {  // ms 0: it stays
      clearTimeout(timer);
      show(mood);
      if (ms) timer = setTimeout(() => show("idle"), ms);
    },
    stage(s) { if (s !== current) { current = s; show(shown); } },
  };
}

// ---------------------------------------------------------------- Today: the cat under today's steps
const stageName = (s) => t("cat.stages")[s] || "";

export function todayRow(info, grewNow = false) {
  const mood = grewNow ? "party" : todayMood(info);
  const name = stageName(info.stage);
  const say = grewNow ? t("cat.say.grew", { name }) : mood === "sleepy" ? t("cat.say.sleepy", { n: info.off })
    : mood === "party" ? t("cat.say.party", { n: info.streak }) : mood === "happy" ? t("cat.say.happy", { xp: n(info.today) })
    : info.total ? t("cat.say.idle") : t("cat.say.new");
  const share = info.next ? (info.total - info.from) / (info.next - info.from) : 1;
  const cat = face(info.stage, "big");
  cat.mood(mood, 0);
  const more = el("div", { class: "cat-more", hidden: true });
  const row = el("div", "cat-today",
    el("button", { class: "cat-btn", type: "button", "aria-label": t("cat.more"), "aria-expanded": "false" }, cat.el),
    el("div", "cat-text",
      el("b", null, say),
      el("span", null, t("cat.level", { name, xp: n(info.total) }), info.next ? " · " + t("cat.to_next", { n: n(info.next - info.total), name: stageName(info.stage + 1) }) : ""),
      el("span", "cat-bar", el("i", { style: { width: Math.round(Math.max(0.03, share) * 100) + "%" } }))),
    helpButton("cat", { sleepy: SLEEPY_DAYS, party: PARTY_STREAK }));
  const button = row.querySelector(".cat-btn");
  button.addEventListener("click", () => {
    more.hidden = !more.hidden;
    button.setAttribute("aria-expanded", String(!more.hidden));
    if (!more.hidden && !more.firstChild) more.append(...details(info));
  });
  return el("div", "cat-wrap", row, more);
}

function details(info) {
  const names = t("cat.sources");
  const list = SOURCES.filter((s) => info.by[s]).sort((a, b) => info.by[b] - info.by[a])
    .map((s) => el("span", "chip", `${names[s] || s} ${n(info.by[s])}`));
  const stages = STAGES.map((x, i) => el("span", "cat-stage" + (i === info.stage ? " on" : i < info.stage ? " done" : ""),
    el("b", null, stageName(i)), n(x)));
  return [el("p", null, t("cat.recent", { today: n(info.today), week: n(info.week) })),
    list.length ? el("div", "cat-sources", ...list) : el("p", null, t("cat.none")),
    el("div", "cat-stages", ...stages)];
}

// A cat that reacts to an answer, with the XP it brought: [cat] "+10 XP".
export function reactRow(stage, mood, xp, grewTo = null) {
  const cat = face(stage, "small");
  cat.mood(grewTo != null ? "party" : mood, grewTo != null ? 0 : 3200);
  return el("div", "cat-react", cat.el, el("b", "xp-gain", "+" + n(xp) + " XP"),
    grewTo != null ? el("span", null, t("cat.say.grew", { name: stageName(grewTo) })) : null);
}

// Play's "good find": his last move gave me GOOD_FIND+ points (my chances before my move against after my last one)
// and my move kept them. A blunder = the coach's big mistake (a move costing 20+ points).
export function playMood(verdict, before) {
  if (!verdict) return null;
  if (verdict.big) return "shocked";
  if (before != null && verdict.before - before >= GOOD_FIND && verdict.loss <= 3) return "happy";
  return null;
}
