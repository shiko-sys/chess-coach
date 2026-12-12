// A small celebration for the moments worth one (2026-12-12): Today's 20 minutes finished, a hard puzzle solved, a
// Brilliant move played, a Maia ladder level beaten. A one-second burst of light in the accent color from a point
// (the screen's middle by default) and a short chime in the chosen sound style. Calm on purpose: no confetti rain, no
// neon; with "reduce motion" on (Windows' animation setting) only the chime.

import { accentOf, look, mix } from "./look.js";
import { chime } from "./sound.js";

export function celebrate({ x = null, y = null, big = false } = {}) {
  chime();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !document.body) return;
  const canvas = document.createElement("canvas");
  canvas.className = "celebrate";
  const w = window.innerWidth, h = window.innerHeight, scale = window.devicePixelRatio || 1;
  canvas.width = w * scale;
  canvas.height = h * scale;
  document.body.append(canvas);
  const g = canvas.getContext("2d");
  g.scale(scale, scale);
  const base = accentOf(look()), colors = [base, mix(base, "#ffffff", 0.45), mix(base, "#ffffff", 0.8)];
  const ox = x ?? w / 2, oy = y ?? h * 0.42, count = big ? 46 : 26;
  const sparks = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4, speed = (big ? 4.2 : 3.2) * (0.55 + Math.random() * 0.6);
    return { x: ox, y: oy, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 1.2, r: 1.6 + Math.random() * 2.2,
      color: colors[i % colors.length] };
  });
  const start = performance.now(), life = big ? 1100 : 850;
  const frame = (now) => {
    const k = (now - start) / life;
    g.clearRect(0, 0, w, h);
    if (k >= 1) { canvas.remove(); return; }
    // a soft ring of light that widens and fades
    g.globalAlpha = Math.max(0, 0.35 * (1 - k));
    g.strokeStyle = colors[1];
    g.lineWidth = 2;
    g.beginPath();
    g.arc(ox, oy, 18 + k * (big ? 150 : 100), 0, Math.PI * 2);
    g.stroke();
    for (const s of sparks) {
      s.x += s.vx;
      s.y += s.vy;
      s.vy += 0.09;  // a little gravity
      s.vx *= 0.985;
      g.globalAlpha = Math.max(0, 1 - k * k);
      g.fillStyle = s.color;
      g.beginPath();
      g.arc(s.x, s.y, s.r * (1 - k * 0.5), 0, Math.PI * 2);
      g.fill();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
