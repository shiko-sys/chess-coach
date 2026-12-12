// Extras step 18: the starry-night board (Settings > Look > Board colors > Starry night). Each board gets one small canvas
// behind its squares with a few dozen stars that twinkle; one timer redraws them all (30 frames a second), it stops while
// the window is hidden, and with Windows' reduce-motion the stars stay still. The squares let them shine through (app.css).

const SIZE = 240;      // the canvas's own pixels (CSS stretches it over the board)
const STARS = 42;
const FRAME_MS = 33;   // 30 frames a second: a smooth twinkle (under 24 looks choppy), still light for 42 stars
const skies = new Set();
let timer = 0, seed = 1;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function random() {  // a small seeded generator, so each board's sky is fixed while it lives
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
}

function makeStars() {
  const out = [];
  for (let i = 0; i < STARS; i++) {
    const big = random() < 0.15;
    out.push({ x: random() * SIZE, y: random() * SIZE, r: big ? 1.3 + random() * 0.6 : 0.5 + random() * 0.6,
      base: 0.55 + random() * 0.45, speed: 0.6 + random() * 1.6, phase: random() * 6.3,
      color: random() < 0.25 ? "#ffe9b0" : random() < 0.5 ? "#c9d8ff" : "#ffffff" });
  }
  return out;
}

function paint(sky, time) {
  const g = sky.canvas.getContext("2d");
  if (!g) return;
  g.clearRect(0, 0, SIZE, SIZE);
  const calm = still();
  for (const s of sky.stars) {
    const alpha = calm ? s.base : s.base * (0.6 + 0.4 * Math.sin(time * s.speed + s.phase));
    g.globalAlpha = Math.max(0.08, alpha);
    g.fillStyle = s.color;
    g.beginPath();
    g.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    g.fill();
    if (s.r > 1.2) {  // a soft cross on the bright ones
      g.globalAlpha *= 0.45;
      g.fillRect(s.x - s.r * 2.6, s.y - 0.35, s.r * 5.2, 0.7);
      g.fillRect(s.x - 0.35, s.y - s.r * 2.6, 0.7, s.r * 5.2);
    }
  }
}

function frame() {
  timer = 0;
  if (document.hidden) return;  // visibilitychange starts it again
  const time = performance.now() / 1000;
  for (const sky of skies) {
    if (!sky.canvas.isConnected && sky.drawn) { skies.delete(sky); continue; }  // its board left the page
    sky.drawn = true;
    paint(sky, time);
  }
  if (skies.size && !still()) timer = setTimeout(frame, FRAME_MS);
}

// A new sky for a board: the canvas to put behind its squares.
export function sky() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  canvas.className = "sky";
  canvas.setAttribute("aria-hidden", "true");
  const item = { canvas, stars: makeStars(), drawn: false };
  paint(item, performance.now() / 1000);
  skies.add(item);
  if (!timer) timer = setTimeout(frame, FRAME_MS);
  return canvas;
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !timer && skies.size) frame();
});
