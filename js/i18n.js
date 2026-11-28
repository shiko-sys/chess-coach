// All the app's text comes from one file per language (ui/text/en.json, ui/text/ar.json), so the app can be
// translated. t("settings.look.theme") -> the text; t("update.positions", { done: 5, total: 9 }) fills in {done}.
// The old report's sections (js/report.js) keep their English in the code and ask T("Win rate"): the language file's
// "report" map gives the translation ({0}, {1} are the numbers the code fills in). A text with no translation shows the
// English, so nothing is ever missing.

let TEXT = {};
let ENGLISH = {};
let REPORT = {};
let LANG = "en";
export const LANGUAGES = [["en", "English"], ["ar", "العربية (مصري)"]];
const RTL = new Set(["ar"]);

function merge(base, extra) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [key, value] of Object.entries(extra || {})) {
    out[key] = value && typeof value === "object" && !Array.isArray(value) && base && typeof base[key] === "object"
      ? merge(base[key], value) : value;
  }
  return out;
}

async function fetchText(lang) {
  const response = await fetch(`text/${lang}.json`, { cache: "no-cache" });
  if (!response.ok) throw new Error(`text/${lang}.json: ${response.status}`);
  return response.json();
}

export async function loadText(lang = "en") {
  ENGLISH = await fetchText("en");
  let own = {};
  if (lang !== "en") {
    try { own = await fetchText(lang); } catch (e) { lang = "en"; }
  }
  TEXT = merge(ENGLISH, own);
  REPORT = own.report || {};
  REVERSE = null;
  LANG = lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = RTL.has(lang) ? "rtl" : "ltr";
}

export function lang() {
  return LANG;
}

export function isRtl() {
  return RTL.has(LANG);
}

// Dates in the language, always with Western digits (8,214 and 28 نوفمبر).
export function locale() {
  return LANG === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
}

export function reportLocale() {
  return LANG === "ar" ? "ar-EG-u-nu-latn" : "en-US";  // the old report wrote "Apr 13, 2026"
}

function lookup(key) {
  let node = TEXT;
  for (const part of key.split(".")) {
    if (node == null || typeof node !== "object") return undefined;
    node = node[part];
  }
  return node;
}

export function fill(text, vars) {
  if (!vars) return String(text);
  if (Array.isArray(vars)) return String(text).replace(/\{(\d+)\}/g, (all, k) => (vars[k] != null ? vars[k] : all));
  return String(text).replace(/\{(\w+)\}/g, (all, name) => (vars[name] != null ? vars[name] : all));
}

// The text for a key, with {name} filled in from vars. A missing key shows itself, so it is easy to spot.
export function t(key, vars) {
  const value = lookup(key);
  if (value == null) return key;
  if (Array.isArray(value)) return value.map((v) => fill(v, vars));
  if (typeof value === "object") return value;
  return fill(value, vars);
}

export function has(key) {
  return lookup(key) != null;
}

// The old sections' texts: the translation of this English text, or the English itself.
export function T(text, vars) {
  const source = String(text);
  return fill((LANG !== "en" && REPORT[source]) || source, vars);
}

// The English a translated section text came from: the "?" next to a number card finds its meaning by it.
let REVERSE = null;
export function english(text) {
  if (LANG === "en") return text;
  if (!REVERSE) REVERSE = Object.fromEntries(Object.entries(REPORT).map(([source, own]) => [own, source]));
  return REVERSE[text] || text;
}

// Opening names in Arabic (trainer step 1): the Arabic name of the opening's family (the language file's "openings":
// the longest family the name starts with), or null in English and for a family the list doesn't have.
export function openingAr(name) {
  if (LANG === "en" || !name) return null;
  const map = TEXT.openings || {};
  let family = null;
  for (const key of Object.keys(map)) if (name.startsWith(key) && (!family || key.length > family.length)) family = key;
  return family ? map[family] : null;
}

// The coach's facts (the chips under the notes) have English labels and value names made by facts.py. Fixed ones are
// in the "report" map; the ones with a date, a time class or an opening in them follow these patterns, with the words
// in the language file's "facts" part. The numbers stay as they are.
const FACT_RULES = [
  [/^(\d+\+\d+) games$/, "games_of", (m) => [m[1]]],
  [/^(Bullet|Blitz|Rapid|Daily) rating$/, "tc_rating", (m) => [scopeWord(m[1])]],
  [/^(Bullet|Blitz|Rapid|Daily), (\w+ \d{4})( \(starting rating still settling\))?$/, "tc_month",
    (m) => [scopeWord(m[1]), monthWord(m[2]) + (m[3] ? t("facts.settling") : "")]],
  [/^(Bullet|Blitz|Rapid|Daily): your rating story$/, "rating_story", (m) => [scopeWord(m[1])]],
  [/^(Bullet|Blitz|Rapid|Daily) rating at the end of (\w+ \d{4})$/, "rating_end", (m) => [scopeWord(m[1]), monthWord(m[2])]],
  [/^(.+) \(as (White|Black)\)$/, "as_color", (m) => [openingAr(m[1]) || m[1], T(`as ${m[2]}`)]],
  [/^Coach's notes: (.+)$/, "coach", (m) => [factText(m[1])]],
  [/^Last 4 weeks \((.+) – (.+)\)$/, "last4", (m) => [dayWord(m[1]), dayWord(m[2])]],
  [/^The 4 weeks before \((.+) – (.+)\)$/, "before4", (m) => [dayWord(m[1]), dayWord(m[2])]],
  [/^The 4 weeks up to the week of (.+?) \((.+) – (.+)\)$/, "upto", (m) => [dayWord(m[1]), dayWord(m[2]), dayWord(m[3])]],
  [/^(.+): (Winning|Losing|About equal) when it ended$/, "ended", (m) => [factText(m[1]), t(`facts.state.${m[2]}`)]],
  [/^(.+) left \(moves after the opening\)$/, "left", (m) => [secondsWord(m[1])]],
];

const scopeWord = (name) => t(`scopes.${name.toLowerCase()}`);

function monthWord(text) {  // "August 2026"
  const date = new Date(`1 ${text}`);
  return isNaN(date) ? text : date.toLocaleDateString(locale(), { month: "long", year: "numeric" });
}

function dayWord(text) {  // "Oct 19, 2026"
  const date = new Date(text);
  return isNaN(date) ? text : date.toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
}

function secondsWord(text) {  // "Under 3 s", "30 s or more", "20–30 s"
  let m = text.match(/^Under (.+)$/);
  if (m) return t("facts.under", [secondsWord(m[1])]);
  m = text.match(/^(.+) or more$/);
  if (m) return t("facts.or_more", [secondsWord(m[1])]);
  m = text.match(/^([\d–]+) s$/);
  if (m) return t(Number(m[1].split("–").pop()) <= 10 ? "facts.seconds_few" : "facts.seconds_many", [m[1]]);
  return text;
}

export function factText(text) {
  if (LANG === "en" || text == null) return text;
  const source = String(text);
  if (REPORT[source]) return REPORT[source];
  for (const [pattern, key, parts] of FACT_RULES) {
    const m = source.match(pattern);
    if (m) return t(`facts.${key}`, parts(m));
  }
  return source;
}
