// Puzzle progress from the phone to the laptop (trainer step 4). The laptop's progress reaches the phone with every
// publish (site.py puts it in data.json); the other way, the phone shows its new answers as QR codes, a few in turn
// when they don't fit in one, and the laptop reads them with its webcam. No server, no account: nothing leaves the two
// devices. If the camera can't be used, the phone copies the same message as text and the laptop takes it pasted.
//
// A message: the phone's new answers (puzzles.syncPayload) as JSON, packed (deflate) and written in base64url.
// One code holds "CC1|<message id>|<k>|<n>|<part k of n>"; the text form is "CC1:<the whole message>".

import { el, toast } from "./dom.js";
import { t } from "./i18n.js";
import { iconButton, swapIcon } from "./motion.js";

const PART = 480;     // characters per code: small enough for a laptop webcam to read off a phone screen
const SHOW_MS = 900;  // how long each code stays on the phone

function script(src) {  // the QR libraries are loaded only when they are needed
  if (document.querySelector(`script[src="${src}"]`)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(src));
    document.head.append(s);
  });
}

export async function pack(payload) {
  const stream = new Blob([JSON.stringify(payload)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function unpack(text) {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64 + "===".slice((b64.length + 3) % 4));
  const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const payload = JSON.parse(await new Response(stream).text());
  if (!payload || payload.v !== 1 || !Array.isArray(payload.p) || !Array.isArray(payload.l)) throw new Error("not a message");
  return payload;
}

// The codes' texts for a packed message, each "CC1|<message id>|<k>|<n>|<part k of n>" (tests/js/test_sync.js).
export function codeTexts(text, id = Math.random().toString(36).slice(2, 6)) {
  const parts = [];
  for (let i = 0; i < text.length; i += PART) parts.push(text.slice(i, i + PART));
  return parts.map((part, k) => `CC1|${id}|${k + 1}|${parts.length}|${part}`);
}

// One code read on the laptop: its part joins `got` ({id, parts, n}; a new message id starts again). false when it isn't
// one of these codes, else the whole message's text once every part is there, else null.
export function joinCode(got, data) {
  const m = /^CC1\|(\w+)\|(\d+)\|(\d+)\|(.*)$/s.exec(data || "");
  if (!m) return false;
  const [, id, k, n, part] = m;
  if (id !== got.id || !got.parts) Object.assign(got, { id, parts: new Map() });
  got.parts.set(Number(k), part);
  got.n = Number(n);
  return got.parts.size === got.n ? [...got.parts.keys()].sort((a, b) => a - b).map((key) => got.parts.get(key)).join("") : null;
}

function modal(title, ...content) {
  const back = el("div", "modal-back");
  const close = () => { back.remove(); document.removeEventListener("keydown", onKey); back.dispatchEvent(new Event("closed")); };
  const onKey = (event) => { if (event.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  back.append(el("div", { class: "card modal", role: "dialog", "aria-label": title },
    el("div", "card-head", el("h2", null, title), el("button", { class: "btn small ghost", type: "button", onclick: close }, t("psync.close"))),
    ...content));
  back.addEventListener("click", (event) => { if (event.target === back) close(); });
  document.body.append(back);
  return { back, close };
}

// ---------------------------------------------------------------- on the phone: show the codes
export async function showCodes(payload) {
  if (!payload.p.length && !payload.l.length && !payload.s && !payload.a && !payload.d) {  // s: the sprint (24), a: After the opening (17), d: older days (28)
    toast(t("psync.nothing"));
    return;
  }
  const text = await pack(payload);
  await script("lib/qrcode-generator.js");
  const codes = codeTexts(text);
  const svgs = codes.map((code) => {
    const qr = globalThis.qrcode(0, "L");
    qr.addData(code, "Byte");
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  });
  const box = el("div", "qr-box"), count = el("p", "pz-note");
  const copy = iconButton("copy", t("psync.copy"), { class: "btn" });
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText("CC1:" + text); toast(t("psync.copied")); swapIcon(copy, "check"); } catch (e) { toast(e.message, true); }
  });
  const answers = payload.l.length;
  const { back } = modal(t("psync.send_title"), el("p", null, t("psync.send_hint", { n: answers })), box, count,
    el("div", "pz-actions", copy));
  let k = 0;
  const show = () => {
    box.innerHTML = svgs[k];
    count.textContent = codes.length > 1 ? t("psync.code_of", { k: k + 1, n: codes.length }) : "";
    k = (k + 1) % svgs.length;
  };
  show();
  const timer = codes.length > 1 ? setInterval(show, SHOW_MS) : null;
  back.addEventListener("closed", () => clearInterval(timer));
}

// ---------------------------------------------------------------- on the laptop: read them
// onMessage(payload) adds the answers and says how many; the window closes when it returns.
export function readCodes(onMessage) {
  const video = el("video", { autoplay: true, playsinline: true, muted: true, class: "qr-video" });
  const status = el("p", "pz-note", t("psync.starting"));
  const paste = el("textarea", { class: "input", rows: 3, placeholder: t("psync.paste"), dir: "ltr" });
  const add = el("button", { class: "btn", type: "button" }, t("psync.add"));
  const { back, close } = modal(t("psync.get_title"), el("p", null, t("psync.get_hint")), video, status,
    el("p", "fine", t("psync.or_paste")), paste, el("div", "pz-actions", add));
  let stream = null, timer = null, done = false;
  const got = {};  // the parts of the message being read (joinCode)
  const finish = async (payload) => {
    if (done) return;
    done = true;
    try {
      const got = await onMessage(payload);  // the answers added, or { n, runs } with the puzzle sprint's runs
      const counts = typeof got === "number" ? { n: got, runs: 0 } : got;
      toast(t(counts.runs ? "psync.done_sprint" : "psync.done", counts));
      close();
    } catch (error) {
      done = false;
      toast(error.message, true);
    }
  };
  add.addEventListener("click", async () => {
    const text = paste.value.trim().replace(/^CC1:/, "");
    try { await finish(await unpack(text)); } catch (e) { toast(t("psync.bad"), true); }
  });
  back.addEventListener("closed", () => {
    clearTimeout(timer);
    if (stream) stream.getTracks().forEach((track) => track.stop());
  });
  (async () => {
    try {
      await script("lib/jsQR.js");
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (!back.isConnected) { stream.getTracks().forEach((track) => track.stop()); return; }
      video.srcObject = stream;
      status.textContent = t("psync.looking");
    } catch (error) {
      status.textContent = t("psync.no_camera", { why: error.message || error.name });
      return;
    }
    const canvas = document.createElement("canvas"), g = canvas.getContext("2d", { willReadFrequently: true });
    const look = async () => {
      if (!back.isConnected || done) return;
      if (video.readyState >= 2 && video.videoWidth) {
        const scale = Math.min(1, 960 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        g.drawImage(video, 0, 0, canvas.width, canvas.height);
        const image = g.getImageData(0, 0, canvas.width, canvas.height);
        const code = globalThis.jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
        const whole = code ? joinCode(got, code.data) : false;
        if (whole !== false) {
          status.textContent = t("psync.read_of", { k: got.parts.size, n: got.n });
          if (whole) {
            try {
              await finish(await unpack(whole));
            } catch (e) { got.parts.clear(); status.textContent = t("psync.bad"); }
          }
        }
      }
      timer = setTimeout(look, 150);
    };
    look();
  })();
}
