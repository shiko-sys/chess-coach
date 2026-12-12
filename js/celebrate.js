// A small celebration for the moments worth one (2026-12-12): Today's 20 minutes finished, a hard puzzle solved, a
// Brilliant move played, a Maia ladder level beaten. A one-second burst of light in the accent color from a point
// (the screen's middle by default), a few paper pieces in the accent's shades that tumble out of it (a confetti burst,
// not a rain) and a short chime in the chosen sound style. Calm on purpose, no neon; with "reduce motion" on
// (Windows' animation setting) only the chime.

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
  const papers = Array.from({ length: big ? 18 : 10 }, (_, i) => {  // the confetti: up and out, then they flutter down
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, speed = (big ? 5.4 : 4.4) * (0.6 + Math.random() * 0.5);
    return { x: ox, y: oy, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, w: 5 + Math.random() * 4, h: 2.5 + Math.random() * 2,
      turn: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 0.35, phase: Math.random() * 6.3,
      color: [base, colors[1], colors[2], "#edf0f4"][i % 4] };
  });
  const start = performance.now(), life = big ? 1100 : 850;
  let last = start;
  const frame = (now) => {
    const k = (now - start) / life;
    // the motion follows the clock, not the frame count: the same burst on a 60 Hz and a 144 Hz screen (2026-12-12)
    const f = Math.min(3, Math.max(0, (now - last) / (1000 / 60)));
    last = now;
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
      s.x += s.vx * f;
      s.y += s.vy * f;
      s.vy += 0.09 * f;  // a little gravity
      s.vx *= Math.pow(0.985, f);
      g.globalAlpha = Math.max(0, 1 - k * k);
      g.fillStyle = s.color;
      g.beginPath();
      g.arc(s.x, s.y, s.r * (1 - k * 0.5), 0, Math.PI * 2);
      g.fill();
    }
    for (const c of papers) {
      c.x += (c.vx + Math.sin(c.phase + k * 9) * 0.6) * f;  // a little flutter from side to side
      c.y += c.vy * f;
      c.vy += 0.16 * f;
      c.vx *= Math.pow(0.97, f);
      c.vy *= Math.pow(0.985, f);
      c.turn += c.spin * f;
      g.globalAlpha = Math.max(0, 1 - k * k * k);
      g.fillStyle = c.color;
      g.save();
      g.translate(c.x, c.y);
      g.rotate(c.turn);
      g.scale(1, Math.cos(c.turn * 1.7));  // the paper turns over: it looks thinner, then wide again
      g.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      g.restore();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
