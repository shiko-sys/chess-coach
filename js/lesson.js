// Phase 11, step 33: every explanation as a short lesson, in words (TRAINER_PLAN.md). Python sends facts, never
// sentences: moves as [uci, SAN] from the position they start in, the pattern with its pieces and squares, the
// material at the end of the line (motifs.line_facts, explain.py). This module writes them in the app's language
// (ui/text/*.json, "lesson"; Arabic picks the feminine words for الطابية) and draws them: up to four parts (his
// threat, why my move fails, the right idea, a rule for next time), each line's moves in words with the SAN small
// beside, and a click on a move shows the position before it on the board with the move as an arrow.

import { el, quoted } from "./dom.js";
import { fill, isRtl, t, T } from "./i18n.js";
import { apply, placement, position } from "./puzzles.js";

const LETTER = { king: "k", queen: "q", rook: "r", bishop: "b", knight: "n", pawn: "p" };
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const PART_ICONS = { threat: "⚠", fail: "✗", idea: "💡", rule: "★" };

const letterOf = (name) => LETTER[name] || String(name || "").toLowerCase();
const isFem = (letter) => (t("lesson.fem") || []).includes(letter);
const gOf = (letter) => (isFem(letter) ? "f" : "m");
const colorOf = (ch) => (ch === ch.toUpperCase() ? "w" : "b");
export const turnOf = (fen) => (String(fen || "").split(" ")[1] === "b" ? "b" : "w");
export const other = (side) => (side === "w" ? "b" : "w");
const pctText = (x) => (x == null ? "–" : Math.round(x) + "%");
const upper = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);  // a sentence that starts with "your ..."

// A text that may depend on the gender of the words in it: a string, or { m, f } (two words: { mm, mf, fm, ff }),
// picked by g ("m", "f", "mf", ...). English has plain strings.
export function tg(key, g, vars) {
  const value = t(key);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return fill(value[g] || value[g[0]] || value.m || value.mm || "", vars);
  }
  return t(key, vars);
}

const pieceWord = (letter, whose) => t(`lesson.${whose}.${letter}`);  // whose: your | his | the
const on = (target) => (target ? t("lesson.on", { piece: pieceWord(letterOf(target[1]), "the"), square: target[0] }) : "");
const whoseOf = (side, me) => (side === me ? "your" : "his");
// A piece on its square in words ("his rook on e8"; ch: its FEN letter, me: "w" | "b"). Phase 12, step 37.
export const pieceAt = (ch, square, me) => (ch ? t("lesson.on", { piece: pieceWord(ch.toLowerCase(), whoseOf(colorOf(ch), me)), square }) : square);
const times = (n) => (n === 1 ? t("lesson.times.one") : n === 2 ? t("lesson.times.two") : t("lesson.times.many", { n }));
const counted = (letter, n) => (n === 1 ? t("lesson.a." + letter) : n === 2 ? t("lesson.two." + letter) : t("lesson.many." + letter, { n }));

// One move in words, from the position before it (pos: square -> FEN letter). me: "w" | "b", whose "your" it is.
// check: false leaves out ", check" when the sentence says it itself.
function wordsAt(pos, uci, san, me, { check = true } = {}) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4), ch = pos[from];
  if (!ch) return san;
  const letter = ch.toLowerCase(), side = colorOf(ch), mine = side === me, g = gOf(letter);
  let text;
  if (String(san).startsWith("O-O")) {
    text = t(`lesson.mv.castle_${String(san).startsWith("O-O-O") ? "q" : "k"}_${mine ? "me" : "him"}`);
  } else {
    const ep = letter === "p" && from[0] !== to[0] && !pos[to];
    const victim = pos[to] ? pos[to].toLowerCase() : ep ? "p" : null;
    const promo = uci[4] ? t("lesson.a." + uci[4]) : "";
    const key = ep ? "ep" : promo ? (victim ? "promo_take" : "promo") : victim ? "take" : "go";
    text = tg("lesson.mv." + key, g, { piece: pieceWord(letter, whoseOf(side, me)), to, promo,
      victim: victim ? pieceWord(victim, "the") : "", sq: ep ? to[0] + from[1] : to });
  }
  if (check && String(san).includes("#")) text += tg("lesson.mv.mate", g);
  else if (check && String(san).includes("+")) text += tg("lesson.mv.check", g);
  return text;
}

// One move in words: m = { fen, uci, san } (fen: the position before it, a whole FEN or just the placement).
export function moveText(m, me, options) {
  if (!m || !m.uci || !m.fen) return m && m.san ? m.san : "";
  return wordsAt(position(String(m.fen).split(" ")[0]), m.uci, m.san || m.uci, me, options);
}

// A line as steps: [{ uci, san, text, side, before, after }] (before / after: square -> letter), from
// line = { fen, moves: [[uci, san], ...] }.
export function steps(line, me) {
  if (!line || !line.fen || !line.moves) return [];
  let pos = position(String(line.fen).split(" ")[0]);
  const out = [];
  for (const [uci, san] of line.moves) {
    const ch = pos[uci.slice(0, 2)];
    if (!ch) break;
    const before = pos;
    pos = apply(pos, uci);
    out.push({ uci, san, side: colorOf(ch), text: wordsAt(before, uci, san, me), before, after: pos });
  }
  return out;
}

// What a line's material means for me: mat = motifs.material for `side` (who moves first in the line). would: it
// hasn't happened (his threat).
export function materialText(mat, side, me, { would = false } = {}) {
  if (!mat || mat.mate) return "";
  const mine = side === me;
  const won = mine ? mat.won : mat.lost, lost = mine ? mat.lost : mat.won;  // from my side
  const join = (parts) => parts.join(t("lesson.and"));
  const traded = join((mat.traded || []).map((l) => t("lesson.trade." + l)));
  if (!won && !lost) return traded && !would ? t("lesson.mat.only_traded", { trades: traded }) : "";
  const value = (c) => Object.entries(c || {}).reduce((s, [l, n]) => s + VALUE[l] * n, 0);
  const words = (c) => join(Object.entries(c).map(([l, n]) => counted(l, n)));
  const balance = value(won) - value(lost);
  const lead = (would ? t("lesson.mat.would") : "") + (traded ? t("lesson.mat.after_trade", { trades: traded })
    : would ? "" : t("lesson.mat.in_the_end"));
  if (balance > 0) return lead + (lost ? t("lesson.mat.win_for", { won: words(won), lost: words(lost) }) : t("lesson.mat.win", { won: words(won) }));
  if (balance < 0) return lead + (won ? t("lesson.mat.lose_for", { won: words(won), lost: words(lost) }) : t("lesson.mat.lose", { lost: words(lost) }));
  return lead + t("lesson.mat.even", { won: words(won), lost: words(lost) });
}

// What a line does (motifs.line_facts: motif, targets, index, moves, mate) as one sentence around its key move.
export function lineSentence(L, me) {
  const st = steps(L, me);
  if (!st.length) return "";
  const at = Math.max(0, Math.min(L.index || 0, st.length - 1));
  const key = st[at], keyLetter = (key.before[key.uci.slice(0, 2)] || "p").toLowerCase();
  const move = key.text, first = st[0].text;
  const targets = L.targets || [], a = targets[0], b = targets[1];
  const gA = a ? gOf(letterOf(a[1])) : "m";
  switch (L.motif) {
    case "mate": return t(L.mate ? "lesson.line.mate_n" : "lesson.line.mate", { move: first, n: L.mate });
    case "back_rank": return t("lesson.line.back_rank", { move: first });
    case "hanging": return tg("lesson.line.hanging", gA, { move });
    case "fork": return tg("lesson.line.fork", gOf(keyLetter), { move, a: on(a), b: on(b) });
    case "pin": return tg("lesson.line.pin", gA, { move, a: on(a), b: on(b) });
    case "skewer": return tg("lesson.line.skewer", gOf(keyLetter) + gA, { move, a: on(a), b: on(b) });
    case "discovered": {
      const lp = L.square && key.after[L.square] ? pieceWord(key.after[L.square].toLowerCase(), whoseOf(colorOf(key.after[L.square]), me)) : "";
      return t("lesson.line.discovered", { move, piece: lp, square: L.square || "", target: on(a) });
    }
    case "trapped": return tg("lesson.line.trapped", gA, { move, a: on(a) });
    case "tactic": return t("lesson.line.tactic", { move });
    default: return t("lesson.line.none", { move: first });
  }
}

// ---------------------------------------------------------------- the parts
// finish(parts): the parts that exist, each sentence starting with a capital ("your knight ..." -> "Your knight ...").
const finish = (parts) => parts.filter(Boolean).map((p) => ({ ...p, text: (p.text || []).filter(Boolean).map(upper) }));
// A part: { key: "threat" | "fail" | "idea" | "rule", title (a lesson.parts key), text: [sentences], steps, arrow }.

// What he threatened (his best line if it were his turn, motifs.line_facts; { check } or { none }).
export function threatPart(T, me) {
  if (!T) return null;
  if (T.check) return { key: "threat", title: "threat", text: [t("lesson.threat.check")] };
  const st = steps(T, me);
  if (T.none || !T.motif) {
    return { key: "threat", title: "threat", text: [st.length ? t("lesson.threat.none_move", { move: st[0].text }) : t("lesson.threat.none")],
      steps: st.slice(0, 1), arrow: "bad" };
  }
  return { key: "threat", title: "threat", steps: st, arrow: "bad",
    text: [t("lesson.threat.if", { sentence: lineSentence(T, me) }), materialText(T.material, turnOf(T.fen), me, { would: true })] };
}

// Why my move fails: the move, what it cost, and his answer (the punishing line's facts). would: a move I'd likely
// play (the foresight puzzles), not one I played.
export function failPart(move, drop, A, me, { would = false, missed = false } = {}) {
  const text = [];
  const said = move ? moveText(move, me) : "";
  if (said) {
    const key = would ? "lesson.fail.would" : missed ? "lesson.fail.played_missed" : "lesson.fail.played";
    text.push(drop ? t(key, { move: said, before: pctText(drop[0]), after: pctText(drop[1]) }) : t(key + "_plain", { move: said }));
  }
  let st = [];
  if (A && A.moves && A.moves.length) {
    st = steps(A, me);
    text.push(A.motif ? t("lesson.fail.answer", { sentence: lineSentence(A, me) }) : t("lesson.fail.no_tactic", { move: st[0] ? st[0].text : "" }));
    text.push(materialText(A.material, turnOf(A.fen), me));
  }
  return text.length ? { key: "fail", title: would ? "fail_would" : "fail", text, steps: st, arrow: "bad" } : null;
}

// The right idea from Stockfish's best line (motifs.line_facts from the position before my move), with the best move.
export function ideaPart(best, M, keep, me) {
  if (!best || !best.uci) return null;
  const said = moveText(best, me);
  const st = M ? steps(M, me) : [];
  const text = [];
  if (M && M.motif && M.motif !== "tactic") {
    text.push(!M.index ? t("lesson.idea.better_line", { sentence: lineSentence(M, me) })
      : t("lesson.idea.better_then", { move: said, sentence: lineSentence(M, me) }));
    text.push(materialText(M.material, turnOf(M.fen), me));
  } else {
    text.push(keep != null ? t("lesson.idea.better_keep", { move: said, chances: pctText(keep) }) : t("lesson.idea.better", { move: said }));
    if (M && M.motif === "tactic") text.push(materialText(M.material, turnOf(M.fen), me));
  }
  return { key: "idea", title: "idea", text, steps: st.length ? st : [{ uci: best.uci, san: best.san, side: me, text: said,
    before: position(String(best.fen).split(" ")[0]) }], arrow: "good" };
}

// One rule for next time: by the mistake's type (motifs.main_type), else the general one.
export function rulePart(type, extra = []) {
  const key = type && t("lesson.rule." + type) !== "lesson.rule." + type ? type : "other";
  return { key: "rule", title: "rule", text: [...extra, t("lesson.rule." + key)] };
}

// Review's "Why is this a mistake?" (app/review_tools.py) and the foresight puzzles (would: the same facts for a move
// I'd likely play). Facts made before phase 11 (no "v") have no moves to say: null, the caller keeps the old sentences.
export function reviewLesson(f, { would = false, best = true, labels = {} } = {}) {
  if (!f || !f.fen || !f.uci) return null;
  const me = turnOf(f.fen);
  const move = { fen: f.fen, uci: f.uci, san: f.move };
  const parts = [threatPart(f.threat, me), failPart(move, [f.before, f.after], f.allowed, me, { would })];
  if (best && f.best_uci && f.best_uci !== f.uci) {  // the saved line can come from another search: only when it starts with it
    const M = f.missed && f.missed.moves && f.missed.moves.length && f.missed.moves[0][0] === f.best_uci ? f.missed : null;
    parts.push(ideaPart({ fen: f.fen, uci: f.best_uci, san: f.best }, M, f.before, me));
  }
  const label = f.type && f.type !== "other" && labels[f.type] ? T(labels[f.type]) : "";
  parts.push(rulePart(f.type, label ? [t("review.why.type", { label })] : []));
  return finish(parts);
}

// Play's "What does he threaten?" (play_coach.threat: { facts, uci, san } or { check } or { none }).
export function threatLesson(answer) {
  if (!answer) return [];
  if (answer.check) return finish([threatPart({ check: true }, "w")]);
  const f = answer.facts;
  if (!f || !f.fen) return finish([threatPart({ none: true }, "w")]);
  return finish([threatPart(f.motif ? f : { ...f, none: true }, other(turnOf(f.fen)))]);
}

// Play's "Sure?" (play_coach.check): what he threatened, what my move allows, the rule; the right move stays mine
// to find in a live game.
export function sureLesson(v) {
  if (!v || !v.fen) return [];
  const me = turnOf(v.fen);
  const threat = v.threat && (v.threat.check || v.threat.motif) ? threatPart(v.threat, me) : null;
  const fail = failPart({ fen: v.fen, uci: v.uci, san: v.san || v.uci }, [v.before, v.after], v.allowed, me);
  return finish([threat, fail, rulePart(v.type)]);
}

// "What does he want?" (deep.threat_items): his threat, the move that holds (and his answer), the rule.
export function wantLesson(p) {
  const f = p && p.threat && p.threat.facts;
  if (!f || !f.fen) return null;
  const me = p.color === "black" ? "b" : "w";
  const right = p.right[0], san = ((p.legal || []).find(([u]) => u === right) || [right, right])[1];
  const st = steps({ fen: `${p.board} ${me}`, moves: [[right, san], ...(p.reply ? [[p.reply, p.reply_san]] : [])] }, me);
  return finish([threatPart(f.motif ? f : { ...f, none: true }, me),
    { key: "idea", title: "idea", text: [t("lesson.idea.holds", { move: st[0] ? st[0].text : san })], steps: st, arrow: "good" },
    rulePart("threat")]);
}

// ---------------------------------------------------------------- Today's puzzles (explain.py, "v": 2)
const PZ = "lesson.pz.";

// p: the puzzle (its color is the solver's); e: p.explain. In a "punish" puzzle I play my opponent's side: "your"
// stays my real side, so the solver's pieces are "his".
export function puzzleLesson(p, e) {
  if (!e || e.v !== 2) return null;
  const solver = p.color === "black" ? "b" : "w";
  const me = p.kind === "punish" ? other(solver) : solver;
  const parts = [threatPart(e.threat, me), puzzleGame(e.game, me), puzzleIdea(e.idea, e.escape, solver, me)];
  const clue = puzzleClue(e.clue, me);
  parts.push({ key: "rule", title: "rule", text: [clue, t("lesson.question." + (e.question || "blunder"))].filter(Boolean),
    steps: e.clue && e.clue.line ? steps(e.clue.line, me) : null, arrow: "bad" });
  return finish(parts);
}

function puzzleGame(g, me) {
  if (!g) return null;
  if (g.k === "punish") {
    const text = [];
    if (g.move) text.push(g.drop ? t(PZ + "punish", { move: moveText(g.move, me), before: pctText(g.drop[0]), after: pctText(g.drop[1]) })
      : t(PZ + "punish_plain", { move: moveText(g.move, me) }));
    text.push(!g.reply ? t(PZ + "punish_end") : t(PZ + (g.found ? "punish_found" : "punish_missed"), { move: moveText(g.reply, me) }));
    return { key: "fail", title: "fail", text };
  }
  return failPart(g.move, g.drop, g.allowed, me, { missed: g.missed });
}

function puzzleIdea(d, escape, solver, me) {
  if (!d) return null;
  const st = steps(d.line, me);
  const at = Math.max(0, Math.min(d.at || 0, st.length - 1));
  const key = st[at];
  const vars = { before: "", piece: "", square: d.square || "", move: key ? key.text : "", target: on(d.target),
    a: on((d.targets || [])[0]), b: on((d.targets || [])[1]), front: on((d.targets || [])[0]), back: on((d.targets || [])[1]),
    victim: on((d.targets || [])[0]) };
  let g = "m";
  if (d.piece) {
    const letter = letterOf(d.piece);
    vars.piece = pieceWord(letter, whoseOf(solver, me));
    g = gOf(letter);
  }
  if (d.at > 0) vars.before = t(PZ + "after", { moves: st.slice(0, d.at).map((s) => s.text).join(t("lesson.then")) });
  const text = [tg(PZ + "idea." + d.k, g, vars)];
  if (escape) text.push(puzzleEscape(escape));
  if (!(d.wins && d.wins.mate)) text.push(materialText(d.wins, solver, me));
  if (d.win != null) text.push(t(PZ + (solver === me ? "win_you" : "win_him") + (d.sac ? "_sac" : ""), { pct: pctText(d.win) }));
  return { key: "idea", title: "idea", text, steps: st, arrow: "good" };
}

function puzzleEscape(x) {
  const two = (a, b) => (a ? gOf(letterOf(a[1])) : "m") + (b ? gOf(letterOf(b[1])) : "m");
  const vars = { n: x.n, target: on(x.target), front: on(x.front), back: on(x.back), victim: on(x.victim),
    attackers: times(x.attackers), defenders: times(x.defenders) };
  const g = x.front ? two(x.front, x.back) : two(x.target || x.victim || x.back, null);
  return tg(PZ + "escape." + x.k, g, vars);
}

function puzzleClue(c, me) {
  if (!c) return "";
  const named = (target) => (target ? pieceWord(letterOf(target[1]), "the") : "");
  const move = c.move ? moveText(c.move, me) : "";
  switch (c.k) {
    case "blunder_line": return t(PZ + "clue.blunder_line", { move }) + (c.loss ? " " + materialText(c.loss, turnOf(c.line.fen), me) : "");
    case "hang_free": case "hang_cheap": case "hang_outnumbered": {
      const taker = c.taker ? on(c.taker) : t(PZ + "opponent");
      const victim = c.victim ? letterOf(c.victim[1]) : "p", takerLetter = c.taker ? letterOf(c.taker[1]) : "n";
      const vars = { move, victim: on(c.victim), taker, cheap: on(c.cheap), cheap_bare: named(c.cheap),
        defenders: times(c.defenders), attackers: times(c.attackers) };
      const who = c.k === "hang_cheap" && c.cheap ? letterOf(c.cheap[1]) : takerLetter;
      return tg(PZ + "clue." + c.k + (c.put ? "_put" : "_left"), gOf(who) + gOf(victim), vars);
    }
    case "allowed": return t(PZ + "clue.allowed", { move, sentence: c.allowed ? lineSentence(c.allowed, me) : "" });
    case "king_squares": return t(PZ + "clue.king_squares_" + (c.n === 1 ? "1" : c.n === 2 ? "2" : "n"), { king: c.king, n: c.n });
    case "same_line": case "same_diagonal": case "fork_squares":
      return t(PZ + "clue." + c.k, { a: on(c.a), b: on(c.b), square: c.square || "" });
    case "blocker":
      return tg(PZ + "clue.blocker", gOf(letterOf(c.mover[1])), { mover: on(c.mover), line_piece: on(c.line_piece) });
    case "came_to": case "loose": case "loose_free": case "stuck": {
      const target = c.target || ["", "pawn"];
      return tg(PZ + "clue." + c.k, gOf(letterOf(target[1])), { target: on(target), piece: named(target), square: target[0] });
    }
    case "had_check": case "had_capture": return t(PZ + "clue." + c.k, { move });
    default: return t(PZ + "clue." + c.k, { square: c.square || "", king: c.king || "" });
  }
}

// ---------------------------------------------------------------- the DOM
// The lesson's box: its parts in order, each a title and its sentences; a part with a line lists its moves in words
// (the SAN small beside). With onShow, a click on a move calls onShow({ fen: placement, last, arrows }) to draw the
// position before it, with the move as an arrow, on the screen's own board; onShow(null) when the list is closed.
// maxSteps (phase 12, the Learn page's worked examples): a longer line shows its first moves and a link to the rest.
export function lessonBox(parts, { onShow = null, title = true, maxSteps = 0 } = {}) {
  const box = el("div", { class: "lesson", dir: isRtl() ? "rtl" : "ltr" });
  if (title) box.append(el("p", "lesson-kicker", t("lesson.title")));
  for (const part of parts.filter(Boolean)) {
    const head = el("h4", null, el("span", { class: "lesson-ico", "aria-hidden": "true" }, PART_ICONS[part.key] || ""), t("lesson.parts." + part.title));
    const sec = el("section", "lesson-part lesson-" + part.key, head);
    const lines = (part.text || []).filter(Boolean);
    lines.forEach((line, i) => sec.append(part.key === "rule" && i === lines.length - 1  // the rule itself, in quote marks
      ? el("p", "hang", ...quoted(line)) : el("p", null, line)));
    if (part.steps && part.steps.length) sec.append(stepList(part, onShow, maxSteps));
    box.append(sec);
  }
  return box;
}

function stepList(part, onShow, maxSteps = 0) {
  const list = el("ol", "lesson-steps");
  const buttons = [];
  const rest = [];  // the moves past maxSteps, behind "the whole line"
  const show = (i) => {
    if (more && more.isConnected && i >= maxSteps) more.click();  // stepped past the first moves: the whole line shows
    buttons.forEach((b, k) => b.classList.toggle("on", k === i));
    const s = part.steps[i];
    onShow({ fen: placement(s.before), last: i > 0 ? part.steps[i - 1].uci : null,
      arrows: [{ from: s.uci.slice(0, 2), to: s.uci.slice(2, 4), kind: s.side === part.steps[0].side ? part.arrow || "" : (part.arrow === "bad" ? "" : "bad") }] });
    const board = window.innerWidth <= 980 && document.querySelector(".board");  // one column: the board is above
    if (board && board.getBoundingClientRect().bottom < 40) board.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  part.steps.forEach((s, i) => {
    const words = el("span", "lesson-words", upper(s.text));
    const san = el("span", { class: "lesson-san", dir: "ltr" }, s.san);
    const item = onShow ? el("button", { type: "button", class: "lesson-step", onclick: () => show(i) }, words, san)
      : el("span", "lesson-step", words, san);
    buttons.push(item);
    const li = el("li", null, item);
    if (maxSteps && i >= maxSteps) { li.hidden = true; rest.push(li); }
    list.append(li);
  });
  const more = rest.length ? el("button", { class: "link lesson-more", type: "button", onclick: () => {
    rest.forEach((li) => { li.hidden = false; });
    more.remove();
  } }, t("lesson.whole_line", { n: part.steps.length })) : null;
  if (!onShow) return more ? el("div", "lesson-line", list, more) : list;
  let at = -1;
  const step = (d) => { at = Math.max(0, Math.min(part.steps.length - 1, at + d)); show(at); };
  buttons.forEach((b, i) => b.addEventListener("click", () => { at = i; }));
  const nav = el("div", "lesson-nav",
    el("button", { class: "btn small", type: "button", "aria-label": t("puzzles.back_step"), onclick: () => step(-1) }, isRtl() ? "▶" : "◀"),
    el("button", { class: "btn small", type: "button", "aria-label": t("puzzles.next_step"), onclick: () => step(1) }, isRtl() ? "◀" : "▶"),
    el("span", "lesson-hint", t("lesson.step_hint")));
  return el("div", "lesson-line", nav, list, more);
}
