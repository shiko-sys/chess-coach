// Chess Coach service worker: lets the phone app open without internet, and quickly on a slow connection.
// - The numbers (data.json): network first, but when saved numbers exist, never wait more than 3 seconds for the
//   network: then the saved numbers show, and the download keeps going in the background and replaces the saved copy,
//   so the next opening shows the new ones. The very first visit (nothing saved yet) waits for the network.
// - Everything else (the screens, styles, text, pieces, Chart.js, icons): saved at install, then cache first.
//   chess_coach/site.py fills in VERSION from those files, so when one of them changes, this file changes too and the
//   phone downloads them again. A page visit gets the saved index.html (with internet, a newer one when there is).
const VERSION = "b1bd6df51e1c";
const CACHE = "chess-coach-" + VERSION;
const DATA = "./data.json";
const FILES = ["./", "./index.html", "./app.css", "./js/api.js", "./js/board.js", "./js/cat.js", "./js/celebrate.js", "./js/coach.js", "./js/daily.js", "./js/days.js", "./js/deep.js", "./js/dom.js", "./js/i18n.js", "./js/ladder.js", "./js/learn.js", "./js/lesson.js", "./js/look.js", "./js/main.js", "./js/milestones.js", "./js/motion.js", "./js/plans.js", "./js/playout.js", "./js/proof.js", "./js/puzzles.js", "./js/report.js", "./js/screens/after_opening.js", "./js/screens/analysis.js", "./js/screens/deep.js", "./js/screens/endgames.js", "./js/screens/explorer.js", "./js/screens/fit.js", "./js/screens/guess.js", "./js/screens/learn.js", "./js/screens/loss.js", "./js/screens/plans.js", "./js/screens/play.js", "./js/screens/progress.js", "./js/screens/repertoire.js", "./js/screens/review.js", "./js/screens/scout.js", "./js/screens/session.js", "./js/screens/settings.js", "./js/screens/skills.js", "./js/screens/sprint.js", "./js/screens/today.js", "./js/sections.js", "./js/session.js", "./js/sound.js", "./js/stars.js", "./js/stylecard.js", "./js/sync.js", "./js/three.js", "./js/update.js", "./js/why.js", "./js/wrapped.js", "./lib/jsQR.js", "./lib/jsQR.LICENSE.txt", "./lib/qrcode-generator.js", "./lib/ts-fsrs.LICENSE.txt", "./lib/ts-fsrs.umd.js", "./licenses.json", "./pieces/cburnett/bB.svg", "./pieces/cburnett/bK.svg", "./pieces/cburnett/bN.svg", "./pieces/cburnett/bP.svg", "./pieces/cburnett/bQ.svg", "./pieces/cburnett/bR.svg", "./pieces/cburnett/wB.svg", "./pieces/cburnett/wK.svg", "./pieces/cburnett/wN.svg", "./pieces/cburnett/wP.svg", "./pieces/cburnett/wQ.svg", "./pieces/cburnett/wR.svg", "./pieces/celtic/bB.svg", "./pieces/celtic/bK.svg", "./pieces/celtic/bN.svg", "./pieces/celtic/bP.svg", "./pieces/celtic/bQ.svg", "./pieces/celtic/bR.svg", "./pieces/celtic/wB.svg", "./pieces/celtic/wK.svg", "./pieces/celtic/wN.svg", "./pieces/celtic/wP.svg", "./pieces/celtic/wQ.svg", "./pieces/celtic/wR.svg", "./pieces/chessnut/bB.svg", "./pieces/chessnut/bK.svg", "./pieces/chessnut/bN.svg", "./pieces/chessnut/bP.svg", "./pieces/chessnut/bQ.svg", "./pieces/chessnut/bR.svg", "./pieces/chessnut/wB.svg", "./pieces/chessnut/wK.svg", "./pieces/chessnut/wN.svg", "./pieces/chessnut/wP.svg", "./pieces/chessnut/wQ.svg", "./pieces/chessnut/wR.svg", "./pieces/fantasy/bB.svg", "./pieces/fantasy/bK.svg", "./pieces/fantasy/bN.svg", "./pieces/fantasy/bP.svg", "./pieces/fantasy/bQ.svg", "./pieces/fantasy/bR.svg", "./pieces/fantasy/wB.svg", "./pieces/fantasy/wK.svg", "./pieces/fantasy/wN.svg", "./pieces/fantasy/wP.svg", "./pieces/fantasy/wQ.svg", "./pieces/fantasy/wR.svg", "./pieces/firi/bB.svg", "./pieces/firi/bK.svg", "./pieces/firi/bN.svg", "./pieces/firi/bP.svg", "./pieces/firi/bQ.svg", "./pieces/firi/bR.svg", "./pieces/firi/wB.svg", "./pieces/firi/wK.svg", "./pieces/firi/wN.svg", "./pieces/firi/wP.svg", "./pieces/firi/wQ.svg", "./pieces/firi/wR.svg", "./pieces/kiwen-suwi/bB.svg", "./pieces/kiwen-suwi/bK.svg", "./pieces/kiwen-suwi/bN.svg", "./pieces/kiwen-suwi/bP.svg", "./pieces/kiwen-suwi/bQ.svg", "./pieces/kiwen-suwi/bR.svg", "./pieces/kiwen-suwi/wB.svg", "./pieces/kiwen-suwi/wK.svg", "./pieces/kiwen-suwi/wN.svg", "./pieces/kiwen-suwi/wP.svg", "./pieces/kiwen-suwi/wQ.svg", "./pieces/kiwen-suwi/wR.svg", "./pieces/letter/bB.svg", "./pieces/letter/bK.svg", "./pieces/letter/bN.svg", "./pieces/letter/bP.svg", "./pieces/letter/bQ.svg", "./pieces/letter/bR.svg", "./pieces/letter/wB.svg", "./pieces/letter/wK.svg", "./pieces/letter/wN.svg", "./pieces/letter/wP.svg", "./pieces/letter/wQ.svg", "./pieces/letter/wR.svg", "./pieces/LICENSES.md", "./pieces/merida/bB.svg", "./pieces/merida/bK.svg", "./pieces/merida/bN.svg", "./pieces/merida/bP.svg", "./pieces/merida/bQ.svg", "./pieces/merida/bR.svg", "./pieces/merida/wB.svg", "./pieces/merida/wK.svg", "./pieces/merida/wN.svg", "./pieces/merida/wP.svg", "./pieces/merida/wQ.svg", "./pieces/merida/wR.svg", "./pieces/mpchess/bB.svg", "./pieces/mpchess/bK.svg", "./pieces/mpchess/bN.svg", "./pieces/mpchess/bP.svg", "./pieces/mpchess/bQ.svg", "./pieces/mpchess/bR.svg", "./pieces/mpchess/wB.svg", "./pieces/mpchess/wK.svg", "./pieces/mpchess/wN.svg", "./pieces/mpchess/wP.svg", "./pieces/mpchess/wQ.svg", "./pieces/mpchess/wR.svg", "./pieces/papercut/bB.svg", "./pieces/papercut/bK.svg", "./pieces/papercut/bN.svg", "./pieces/papercut/bP.svg", "./pieces/papercut/bQ.svg", "./pieces/papercut/bR.svg", "./pieces/papercut/wB.svg", "./pieces/papercut/wK.svg", "./pieces/papercut/wN.svg", "./pieces/papercut/wP.svg", "./pieces/papercut/wQ.svg", "./pieces/papercut/wR.svg", "./pieces/pirouetti/bB.svg", "./pieces/pirouetti/bK.svg", "./pieces/pirouetti/bN.svg", "./pieces/pirouetti/bP.svg", "./pieces/pirouetti/bQ.svg", "./pieces/pirouetti/bR.svg", "./pieces/pirouetti/wB.svg", "./pieces/pirouetti/wK.svg", "./pieces/pirouetti/wN.svg", "./pieces/pirouetti/wP.svg", "./pieces/pirouetti/wQ.svg", "./pieces/pirouetti/wR.svg", "./pieces/pixel/bB.svg", "./pieces/pixel/bK.svg", "./pieces/pixel/bN.svg", "./pieces/pixel/bP.svg", "./pieces/pixel/bQ.svg", "./pieces/pixel/bR.svg", "./pieces/pixel/wB.svg", "./pieces/pixel/wK.svg", "./pieces/pixel/wN.svg", "./pieces/pixel/wP.svg", "./pieces/pixel/wQ.svg", "./pieces/pixel/wR.svg", "./pieces/rhosgfx/bB.svg", "./pieces/rhosgfx/bK.svg", "./pieces/rhosgfx/bN.svg", "./pieces/rhosgfx/bP.svg", "./pieces/rhosgfx/bQ.svg", "./pieces/rhosgfx/bR.svg", "./pieces/rhosgfx/wB.svg", "./pieces/rhosgfx/wK.svg", "./pieces/rhosgfx/wN.svg", "./pieces/rhosgfx/wP.svg", "./pieces/rhosgfx/wQ.svg", "./pieces/rhosgfx/wR.svg", "./pieces/shapes/bB.svg", "./pieces/shapes/bK.svg", "./pieces/shapes/bN.svg", "./pieces/shapes/bP.svg", "./pieces/shapes/bQ.svg", "./pieces/shapes/bR.svg", "./pieces/shapes/wB.svg", "./pieces/shapes/wK.svg", "./pieces/shapes/wN.svg", "./pieces/shapes/wP.svg", "./pieces/shapes/wQ.svg", "./pieces/shapes/wR.svg", "./pieces/spatial/bB.svg", "./pieces/spatial/bK.svg", "./pieces/spatial/bN.svg", "./pieces/spatial/bP.svg", "./pieces/spatial/bQ.svg", "./pieces/spatial/bR.svg", "./pieces/spatial/wB.svg", "./pieces/spatial/wK.svg", "./pieces/spatial/wN.svg", "./pieces/spatial/wP.svg", "./pieces/spatial/wQ.svg", "./pieces/spatial/wR.svg", "./pieces/totoy/bB.svg", "./pieces/totoy/bK.svg", "./pieces/totoy/bN.svg", "./pieces/totoy/bP.svg", "./pieces/totoy/bQ.svg", "./pieces/totoy/bR.svg", "./pieces/totoy/wB.svg", "./pieces/totoy/wK.svg", "./pieces/totoy/wN.svg", "./pieces/totoy/wP.svg", "./pieces/totoy/wQ.svg", "./pieces/totoy/wR.svg", "./report.css", "./text/ar.json", "./text/en.json", "./vendor/chart.js-LICENSE.md", "./vendor/chart.umd.min.js", "./apple-touch-icon.png", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./icon.svg", "./manifest.webmanifest", "./preview.png"];
const NETWORK_TIMEOUT_MS = 3000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("chess-coach-") && name !== CACHE && name !== "chess-coach-data")
        .map((name) => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;  // links to chess.com etc. go straight to the internet
  if (url.pathname.endsWith("/data.json")) {
    const download = downloadData(request);
    event.waitUntil(download.saved.catch(() => {}));  // keep going until the new numbers are saved
    event.respondWith(dataResponse(download.response));
  } else if (request.mode === "navigate") {
    event.respondWith(page(request));
  } else {
    event.respondWith(cacheFirst(request));
  }
});

// The numbers live in their own cache, so a new version of the screens doesn't throw the saved numbers away.
function downloadData(request) {
  const response = fetch(request.url, { cache: "no-cache" });  // ask GitHub whether they changed
  const saved = response.then((fresh) => {
    if (!fresh.ok) return;
    const copy = fresh.clone();
    return caches.open("chess-coach-data").then((cache) => cache.put(DATA, copy));
  });
  return { response, saved };
}

async function dataResponse(download) {
  const saved = await (await caches.open("chess-coach-data")).match(DATA);
  if (!saved) return download.catch(() => Response.error());
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS); });
  try {
    const fresh = await Promise.race([download, timeout]);
    return fresh && fresh.ok ? fresh : saved;
  } catch (error) {
    return saved;  // no internet
  } finally {
    clearTimeout(timer);
  }
}

async function page(request) {
  const saved = await caches.match("./index.html");
  try {
    const fresh = await Promise.race([fetch(request), new Promise((resolve) => setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS))]);
    if (fresh && fresh.ok && !fresh.redirected) return fresh;
  } catch (error) { /* no internet */ }
  return saved || fetch(request);
}

async function cacheFirst(request) {
  const saved = await caches.match(request, { ignoreSearch: true });
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}
