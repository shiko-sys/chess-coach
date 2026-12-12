// The style card (2026-12-12): my chess style on one picture, from what the app measured (opening_fit's style next to
// players at my level, the skills, my ratings, the openings that fit me). Opened from my card in the sidebar; drawn
// on a canvas in the accent color, so the same drawing is shown and saved (Wrapped's saving: <data>\wrapped on the
// laptop, the share sheet or a download on the phone).

import { el, n, pct } from "./dom.js";
import { isRtl, t } from "./i18n.js";
import { accentOf, look, mix } from "./look.js";
import { saveFiles } from "./wrapped.js";
import { tilt } from "./motion.js";

const W = 1080, H = 1350;

// What the card says: { name, style, lines: [[label, value]], openings: [[label, name]] }.
export function cardFacts(data) {
  const F = data.opening_fit || {}, me = F.style, lv = F.overall, out = { name: data.player || "", lines: [], openings: [] };
  let style = "balanced";
  if (me && lv && me.white && me.black) {
    const longEdge = ((me.white.score_long || 0) + (me.black.score_long || 0)) / 2 - (me.white.score + me.black.score) / 2;
    const earlyMine = (me.white.early_win + me.black.early_win) / 2, earlyLevel = (lv.white.early_win + lv.black.early_win) / 2;
    style = longEdge >= 0.05 ? "long" : earlyMine > earlyLevel * 1.15 ? "fast" : "balanced";
    out.lines.push([t("style_card.long"), pct(((me.white.score_long || 0) + (me.black.score_long || 0)) / 2)]);
    out.lines.push([t("style_card.early"), `${pct((me.white.early_loss + me.black.early_loss) / 2)} (${t("style_card.level")} ${pct((lv.white.early_loss + lv.black.early_loss) / 2)})`]);
  }
  out.style = style;
  const ratings = (data.ratings || {}).current || {}, story = (data.ratings || {}).story || {};
  const tcs = Object.keys(story).sort((a, b) => (story[b].games || 0) - (story[a].games || 0)).slice(0, 2);
  if (tcs.length) out.lines.push([t("style_card.ratings"), tcs.map((tc) => `${t("scopes." + tc)} ${n(ratings[tc])}`).join(" · ")]);
  for (const [group, label] of [["e4", "fit.groups.e4"], ["d4", "fit.groups.d4"], ["white", "fit.groups.white"]]) {
    const id = (F.picks || {})[group];
    if (id) out.openings.push([t(label), t("fit.names." + id).replace(/[⁦⁩]/g, "")]);
  }
  return out;
}

// The card on a canvas.
export function draw(data) {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d"), rtl = isRtl(), base = accentOf(look()), f = cardFacts(data);
  const x0 = rtl ? W - 90 : 90, align = rtl ? "right" : "left";
  g.direction = rtl ? "rtl" : "ltr";
  g.textAlign = align;
  g.fillStyle = "#121417";
  g.fillRect(0, 0, W, H);
  const top = g.createLinearGradient(0, 0, W, 520);
  top.addColorStop(0, mix(base, "#0f1214", 0.35));
  top.addColorStop(1, mix(base, "#0f1214", 0.8));
  g.fillStyle = top;
  g.fillRect(0, 0, W, 520);
  g.fillStyle = mix(base, "#ffffff", 0.6);
  g.font = "600 34px 'Segoe UI', sans-serif";
  g.fillText(t("style_card.kicker"), x0, 120);
  g.fillStyle = "#ffffff";
  g.font = "500 84px Georgia, 'Segoe UI', serif";
  g.fillText(f.name, x0, 220);
  g.font = "600 52px 'Segoe UI', sans-serif";
  g.fillText(t("style_card.styles." + f.style), x0, 330);
  g.font = "400 32px 'Segoe UI', sans-serif";
  g.fillStyle = "#d7e0e3";
  wrap(g, t("style_card.style_says." + f.style), x0, 390, W - 180, 44);
  let y = 600;
  for (const [label, value] of [...f.lines, ...f.openings]) {
    g.fillStyle = "#8e98a2";
    g.font = "500 30px 'Segoe UI', sans-serif";
    g.fillText(label, x0, y);
    g.fillStyle = "#edf1f4";
    g.font = "600 40px 'Segoe UI', sans-serif";
    g.fillText(value, x0, y + 50);
    y += 102;
    if (y > H - 170) break;
  }
  g.fillStyle = base;
  g.fillRect(rtl ? W - 90 - 120 : 90, H - 96, 120, 8);
  g.fillStyle = "#8e98a2";
  g.font = "500 28px 'Segoe UI', sans-serif";
  g.fillText(t("style_card.footer", { date: new Date().toLocaleDateString() }), x0, H - 50);
  return c;
}

function wrap(g, text, x, y, width, lh) {
  let line = "";
  for (const word of String(text).split(" ")) {
    const test = line ? line + " " + word : word;
    if (g.measureText(test).width > width && line) { g.fillText(line, x, y); y += lh; line = word; } else line = test;
  }
  if (line) g.fillText(line, x, y);
}

// The card in a window over the app, with Save and Close.
export function open(data) {
  const canvas = draw(data);
  canvas.className = "sc-canvas";
  const close = () => layer.remove();
  const save = async () => {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const day = new Date().toISOString().slice(0, 10);
    await saveFiles([{ name: `chess-style-${day}.png`, blob }], day.slice(0, 4)).catch(() => {});
  };
  const card = el("div", "sc-tilt", canvas);
  tilt(card);  // polish 2026-12-12: it leans toward the mouse, like a card in the hand
  const layer = el("div", { class: "sc-layer", onclick: (e) => { if (e.target === layer) close(); } },
    el("div", "sc-box", card, el("div", "pz-actions",
      el("button", { class: "btn primary", type: "button", onclick: save }, t("style_card.save")),
      el("button", { class: "btn", type: "button", onclick: close }, t("style_card.close")))));
  document.body.append(layer);
}
