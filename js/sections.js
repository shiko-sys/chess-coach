// The number sections of the old report inside Review and Progress (js/report.js): loading Chart.js, making the
// sections' frames, drawing them for one time control, the "?" next to every section and number card, and jumping to a
// number the coach's notes cite.

import { pieceUrl } from "./look.js";
import { createReport, MARKUP } from "./report.js";
import { el, helpButton, openingNode } from "./dom.js";
import { english, factText, has, reportLocale, t, T } from "./i18n.js";
import { swapText } from "./motion.js";

let chartsReady = null;
let made = null;
let madeFor = null;

// The tabs of Review and Progress: the main ones, the rest behind "More" ("too many tabs", the user on 2026-12-04).
// The page you are on always shows; "More" opens the others in the same row: its + turns into a × and the tabs grow
// out of it one after another (polish 2026-12-12).
export function subnav(label, ids, main, page, textOf, go) {
  const tab = (id) => el("button", { type: "button", "aria-current": id === page ? "page" : null, onclick: () => go(id) }, textOf(id));
  const nav = el("nav", { class: "subnav", "aria-label": label }, ...ids.filter((id) => main.includes(id) || id === page).map(tab));
  const rest = ids.filter((id) => !main.includes(id) && id !== page).map(tab);
  if (rest.length) {
    rest.forEach((b) => { b.hidden = true; });
    const words = el("span", null, t("app.more_tabs", { n: rest.length }));
    const more = el("button", { type: "button", class: "subnav-more", "aria-expanded": "false" },
      el("span", { class: "more-plus", "aria-hidden": "true" }), words);
    more.addEventListener("click", () => {
      const show = rest[0].hidden;
      rest.forEach((b, i) => {
        b.hidden = !show;
        b.classList.remove("tab-in");
        if (show) { void b.offsetWidth; b.style.animationDelay = (rest.length - 1 - i) * 40 + "ms"; b.classList.add("tab-in"); }
      });
      more.setAttribute("aria-expanded", String(show));
      swapText(words, show ? t("app.fewer_tabs") : t("app.more_tabs", { n: rest.length }));
    });
    nav.append(...rest, more);
  }
  return nav;
}

// Chart.js (vendor/chart.umd.min.js, MIT) is loaded the first time a section needs it.
export function loadCharts() {
  if (window.Chart) return Promise.resolve();
  if (!chartsReady) {
    chartsReady = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "vendor/chart.umd.min.js";
      script.onload = resolve;
      script.onerror = resolve;  // the tables still work without charts
      document.head.append(script);
    });
  }
  return chartsReady;
}

// Where each section lives in the app: [screen, sub-page].
const HOME = {
  results: ["progress", "ratings"], ratings: ["progress", "ratings"],
  accuracy: ["review", "mistakes"], phases: ["review", "mistakes"], clock: ["review", "mistakes"], motifs: ["review", "mistakes"],
  best: ["review", "best"], reel: ["review", "best"], missed: ["review", "best"],
  openings: ["review", "openings"], drops: ["review", "openings"],
  endings: ["review", "habits"], ends: ["review", "habits"], hours: ["review", "habits"], tilt: ["review", "habits"],
  "rating-diff": ["review", "habits"],
};

function hooks(ctx) {
  return {
    pieceUrl,
    T,
    factText,
    opening: openingNode,
    locale: reportLocale(),
    go(next) {
      if (next && next.scope) setScope(ctx, next.scope);
      if (ctx.redraw) ctx.redraw();
    },
    goToFact(id, fact) {
      const [screen, sub] = HOME[fact.section] || ["progress", "coach"];
      if (fact.scope) setScope(ctx, fact.scope);
      ctx.afterRender = () => {
        const target = document.querySelector(`[data-facts~="${CSS.escape(id)}"]`) || document.getElementById(`sec-${fact.section}`);
        if (!target) return;
        for (let part = target.closest(".folded"); part; part = part.parentElement.closest(".folded")) part.classList.remove("folded");
        const item = target.closest(".coach-item");
        if (item) item.classList.add("open");
        target.scrollIntoView({ behavior: "smooth", block: target.tagName === "SECTION" ? "start" : "center" });
        target.classList.remove("flash");
        void target.offsetWidth;
        target.classList.add("flash");
      };
      ctx.go(screen, sub);
    },
  };
}

export function report(ctx) {
  if (!made || madeFor !== ctx.data) {
    if (made) made.destroyCharts();
    made = createReport(ctx.data, hooks(ctx));
    madeFor = ctx.data;
  }
  return made;
}

export function scopeOf(ctx) {
  if (!ctx.scope) {
    try { ctx.scope = localStorage.getItem("chess-coach-scope") || "all"; } catch (e) { ctx.scope = "all"; }
  }
  if (ctx.data && !ctx.data.scopes[ctx.scope]) ctx.scope = "all";
  return ctx.scope;
}

export function setScope(ctx, scope) {
  ctx.scope = scope;
  try { localStorage.setItem("chess-coach-scope", scope); } catch (e) { /* fine */ }
}

// Draw sections: keys of MARKUP (the frames), then the render functions, for the current time control.
export async function showSections(box, ctx, keys, renders) {
  await loadCharts();
  const R = report(ctx);
  R.destroyCharts();
  const scope = scopeOf(ctx);
  R.setScope(scope);
  box.className = "report";
  box.innerHTML = keys.map((key) => MARKUP[key]).join("");  // the frames: fixed markup, no data in it
  translateStatic(box);
  const S = ctx.data.scopes[scope];
  for (const name of renders) R[name](S);
  R.fitTallLabels();
  addHelp(box);
  fold(box);
}

// Long pages fold (the user on 2026-12-04: "too much text"). On a page of several sections, the ones after the first
// show just their title and one line until the title is clicked. The coach's notes (one long section) fold by their
// parts instead: the summary, the weaknesses and the strengths stay open, each weakness or strength cut to its first
// lines until clicked. What you open or close stays so (this browser).
const FOLD_KEY = "chess-coach-folds";

function foldState() {
  try { return JSON.parse(localStorage.getItem(FOLD_KEY) || "{}"); } catch (e) { return {}; }
}

function foldKey(head) {
  return location.hash.split("?")[0] + "|" + (head.firstChild ? head.firstChild.textContent : head.textContent).trim().slice(0, 60);
}

function setFold(part, folded) {
  part.classList.toggle("folded", folded);
  const state = foldState();
  state[foldKey(part.firstElementChild)] = folded;
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(state)); } catch (e) { /* it just won't be remembered */ }
}

function fold(box) {
  const state = foldState();
  const cards = [...box.children].filter((c) => c.classList.contains("card") && c.firstElementChild && c.firstElementChild.tagName === "H2");
  if (cards.length > 1 && box.innerText.length > 3000) {  // (a short page, like Progress > Ratings, stays as it is)
    cards.forEach((card, i) => {
      card.classList.add("folding");
      const saved = state[foldKey(card.firstElementChild)];
      card.classList.toggle("folded", saved === undefined ? i > 0 : saved);
    });
  }
  const notes = box.querySelector("#coach-body");
  if (!notes) return;
  let group = null, first = true;
  for (const child of [...notes.children]) {  // an h3 and what follows it, up to the next h3, become one part
    if (child.tagName === "H3") {
      group = el("div", "fold-group");
      child.before(group);
      group.append(child);
      continue;
    }
    if (group) group.append(child);
  }
  for (const part of notes.querySelectorAll(":scope > .fold-group")) {
    const saved = state[foldKey(part.firstElementChild)];
    part.classList.toggle("folded", saved === undefined ? !(first || part.querySelector(".coach-items")) : saved);
    first = false;
  }
  notes.querySelectorAll(".coach-item .claim").forEach((claim) => claim.classList.add("clamp"));
}

document.addEventListener("click", (event) => {
  if (event.target.closest("button, a, input, select, summary, .chips")) return;
  const head = event.target.closest(".report .card.folding > h2, .fold-group > h3");
  if (head) { setFold(head.parentElement, !head.parentElement.classList.contains("folded")); return; }
  const item = event.target.closest(".coach-item");
  if (item && item.querySelector(".claim.clamp")) item.classList.toggle("open");
});

// The frames' fixed words (titles, "Show as table", ...) in the app's language.
function translateStatic(box) {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue.trim();
    if (text && /[A-Za-z]{2,}/.test(text)) {
      const key = text.replace(/\s+/g, " ");  // the markup wraps long lines: the key has single spaces
      const translated = T(key);
      if (translated !== key) node.nodeValue = node.nodeValue.replace(text, translated);
    }
  }
}

// The "?" next to every section title and every number card whose meaning has a text.
export function addHelp(box) {
  for (const section of box.querySelectorAll("section[id^='sec-']")) {
    const key = section.id.slice(4);
    const title = section.querySelector("h2");
    if (title && has("sections." + key) && !title.querySelector(".help")) {
      const [name, text] = t("sections." + key);
      title.append(" ", helpButton({ title: name, text }));
    }
  }
  for (const label of box.querySelectorAll(".kpi .label")) {
    const key = english(label.textContent.trim()).toLowerCase();  // the labels may be translated; the keys are English
    if (has("terms." + key) && !label.querySelector(".help")) {
      const [name, text] = t("terms." + key);
      label.append(" ", helpButton({ title: name, text }));
    }
  }
}

export function scopeSwitch(ctx, onChange) {
  const scopes = ["all", ...ctx.data.time_classes];
  const box = el("div", { class: "seg", role: "group", "aria-label": t("review.scope") });
  for (const s of scopes) {
    const b = el("button", { type: "button", "aria-pressed": String(s === scopeOf(ctx)) }, t("scopes." + s));
    b.addEventListener("click", () => {
      setScope(ctx, s);
      box.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      onChange(s);
    });
    box.append(b);
  }
  return box;
}

window.addEventListener("resize", () => { if (made) made.fitTallLabels(); });
