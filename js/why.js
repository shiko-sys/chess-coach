// "Why is this a mistake?" as sentences in the app's language. The facts come from app/review_tools.py (a mistake of
// mine in Review) or from trainer step 6's puzzles (a mistake I'd likely make: puzzles.foresight_items); both have the
// same shape, read by motifs.py. Shared by Review and Today.

import { t, T } from "./i18n.js";

// f: the facts; labels: the mistake types' names (ctx.data.motif_labels). drop: the first sentence's text key;
// best: say what was better (a puzzle has already shown it).
export function whyText(f, labels, { drop = "review.why.drop", best = true } = {}) {
  const piece = (name) => t("review.why.pieces." + name);
  const on = (target) => (target ? t("review.why.on", { piece: piece(target[1]), square: target[0] }) : "");
  const out = [t(drop, { move: `${f.number} ${f.move}`, before: Math.round(f.before) + "%", after: Math.round(f.after) + "%" })];  // rounded like the move info
  const a = f.allowed || {}, line = a.line || "";
  const said = { mate: "a_mate", back_rank: "a_mate", fork: "a_fork", pin: "a_pin", skewer: "a_skewer", discovered: "a_discovered",
    trapped: "a_trapped", tactic: "a_tactic", hanging: "a_hanging" }[a.motif] || (a.mate ? "a_mate" : "a_none");
  const targets = a.targets || [];
  out.push(t("review.why." + said, { line, reply: a.reply || line, a: on(targets[0]), b: on(targets[1]),
    piece: targets[0] ? piece(targets[0][1]) : "", square: targets[0] ? targets[0][0] : "" }));
  if (said !== "a_mate" && a.gain >= 1) out.push(t("review.why.a_gain", { n: a.gain }));
  const m = f.missed || {};
  if (best && f.best) {
    if (m.motif === "mate" || m.motif === "back_rank" || m.mate) out.push(t("review.why.m_mate", { best: f.best, line: m.line }));
    else if (m.gain >= 1) out.push(t("review.why.m_gain", { best: f.best, n: m.gain, line: m.line }));
    else out.push(t("review.why.best", { best: f.best }));
  }
  if (f.type && f.type !== "other" && labels[f.type]) out.push(t("review.why.type", { label: T(labels[f.type]) }));
  return out;
}
