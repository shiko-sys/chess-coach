// Move sounds, made here with the Web Audio API: a short wooden "tock" (a burst of noise through a band-pass filter
// plus a low thump). No sound files, so nothing to license. Settings > Look turns them on or off and sets the volume.

import { look } from "./look.js";

let audio = null;

// The sound styles (Settings > Look, 2026-12-12): "wood" (the tock below), "soft" (round sine taps) and "retro" (8-bit
// square blips). Off is the Sounds switch.
export const SOUND_PACKS = ["wood", "soft", "retro"];

function ctx() {
  audio = audio || new AudioContext();
  if (audio.state === "suspended") audio.resume();
  return audio;
}

// One tone: type, start and end pitch, loudness, length (s), start time offset.
function tone(type, from, to, loud, length, at = 0) {
  const a = ctx(), t = a.currentTime + at;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t + length);
  g.gain.setValueAtTime(0.0008, t);
  g.gain.exponentialRampToValueAtTime(loud, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0008, t + length);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + length + 0.02);
}

export function play(kind = "move") {
  const { sound, volume, sounds } = look();
  if (!sound || !volume) return;
  try {
    if (sounds === "soft") {  // round taps: a low sine, a higher one for a capture, a bell for check and the end
      tone("sine", kind === "capture" ? 330 : 440, kind === "capture" ? 250 : 380, volume * 0.5, 0.16);
      if (kind === "check" || kind === "end") tone("sine", kind === "end" ? 784 : 988, kind === "end" ? 784 : 988, volume * 0.22, 0.5, 0.03);
      return;
    }
    if (sounds === "retro") {  // 8-bit blips
      tone("square", kind === "capture" ? 330 : 523, kind === "capture" ? 196 : 523, volume * 0.12, 0.07);
      if (kind === "capture") tone("square", 196, 98, volume * 0.1, 0.08, 0.06);
      if (kind === "check" || kind === "end") for (const [i, f] of [[0, 659], [1, 880]]) tone("square", f, f, volume * 0.1, 0.08, 0.06 + i * 0.08);
      return;
    }
    const a = ctx();
    const t = a.currentTime;
    const loud = volume * (kind === "capture" ? 1.25 : 1);
    const length = 0.055;
    const buffer = audio.createBuffer(1, Math.floor(audio.sampleRate * length), audio.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / samples.length, 5);
    const noise = audio.createBufferSource();
    noise.buffer = buffer;
    const band = audio.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = kind === "capture" ? 1250 : kind === "check" ? 2400 : 1750;
    band.Q.value = 2.5;
    const g1 = audio.createGain();
    g1.gain.setValueAtTime(loud * 0.9, t);
    g1.gain.exponentialRampToValueAtTime(0.0008, t + length);
    noise.connect(band).connect(g1).connect(audio.destination);
    noise.start(t);
    const osc = audio.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(kind === "capture" ? 150 : 210, t);
    osc.frequency.exponentialRampToValueAtTime(70, t + 0.09);
    const g2 = audio.createGain();
    g2.gain.setValueAtTime(loud * 0.55, t);
    g2.gain.exponentialRampToValueAtTime(0.0008, t + 0.11);
    osc.connect(g2).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.13);
    if (kind === "check" || kind === "end") {
      const ping = audio.createOscillator();
      ping.type = "triangle";
      ping.frequency.setValueAtTime(kind === "end" ? 660 : 880, t + 0.02);
      const g3 = audio.createGain();
      g3.gain.setValueAtTime(loud * 0.18, t + 0.02);
      g3.gain.exponentialRampToValueAtTime(0.0008, t + 0.35);
      ping.connect(g3).connect(audio.destination);
      ping.start(t + 0.02);
      ping.stop(t + 0.36);
    }
  } catch (e) { /* no audio on this device */ }
}

// A short rising chime for the moments worth a small celebration (celebrate.js), in the chosen sound style.
export function chime() {
  const { sound, volume, sounds } = look();
  if (!sound || !volume) return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5];  // C E G C
    const type = sounds === "retro" ? "square" : sounds === "soft" ? "sine" : "triangle";
    const loud = volume * (sounds === "retro" ? 0.08 : 0.22);
    notes.forEach((f, i) => tone(type, f, f, loud, sounds === "retro" ? 0.1 : 0.45, i * 0.085));
  } catch (e) { /* no audio on this device */ }
}

// Extras step 18: the beat-drop, for a hard puzzle solved (200+ above my puzzle rating; HARD_PUZZLE) or a Brilliant (the
// Best moves section's rules: a missed Brilliant found in its puzzle, or played in Play). Made here too: a riser (noise
// and a saw sweeping up), then the drop: a sub-bass boom falling in pitch, a clap, a minor stab and a short beat.
export const HARD_PUZZLE = 200;

export function beatDrop() {
  const { sound, volume } = look();
  if (!sound || !volume) return;
  try {
    audio = audio || new AudioContext();
    if (audio.state === "suspended") audio.resume();
    const t0 = audio.currentTime + 0.02, rise = 0.42, t1 = t0 + rise, sr = audio.sampleRate;
    const out = audio.createGain();
    out.gain.value = volume * 0.85;
    out.connect(audio.destination);
    const noise = audio.createBuffer(1, Math.floor(sr * 0.5), sr);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const env = (node, at, peak, end, from = 0.0008) => {  // a gain that jumps to peak at `at` and dies out by `end`
      const g = audio.createGain();
      g.gain.setValueAtTime(from, at);
      g.gain.exponentialRampToValueAtTime(peak, at + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0008, end);
      node.connect(g).connect(out);
      return g;
    };
    // the riser
    const hiss = audio.createBufferSource();
    hiss.buffer = noise;
    const sweep = audio.createBiquadFilter();
    sweep.type = "bandpass";
    sweep.Q.value = 5;
    sweep.frequency.setValueAtTime(350, t0);
    sweep.frequency.exponentialRampToValueAtTime(7000, t1);
    const hg = audio.createGain();
    hg.gain.setValueAtTime(0.002, t0);
    hg.gain.exponentialRampToValueAtTime(0.32, t1 - 0.01);
    hg.gain.linearRampToValueAtTime(0, t1);
    hiss.connect(sweep).connect(hg).connect(out);
    hiss.start(t0, 0, rise);
    const saw = audio.createOscillator();
    saw.type = "sawtooth";
    saw.frequency.setValueAtTime(196, t0);
    saw.frequency.exponentialRampToValueAtTime(784, t1);
    const soft = audio.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 2400;
    const sg = audio.createGain();
    sg.gain.setValueAtTime(0.001, t0);
    sg.gain.exponentialRampToValueAtTime(0.1, t1 - 0.01);
    sg.gain.linearRampToValueAtTime(0, t1);
    saw.connect(soft).connect(sg).connect(out);
    saw.start(t0);
    saw.stop(t1);
    // the drop: boom, hat, boom, hat + clap (a beat of 0.24 s)
    const boom = (at, loud) => {
      const o = audio.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(150, at);
      o.frequency.exponentialRampToValueAtTime(42, at + 0.32);
      env(o, at, loud, at + 0.7);
      o.start(at);
      o.stop(at + 0.72);
    };
    const hit = (at, freq, q, loud, len) => {  // a burst of noise: a clap (mid) or a hat (high)
      const s = audio.createBufferSource();
      s.buffer = noise;
      const f = audio.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = freq;
      f.Q.value = q;
      env(s.connect(f), at, loud, at + len);
      s.start(at, 0, len + 0.02);
    };
    boom(t1, 0.95);
    for (const dt of [0, 0.011, 0.022]) hit(t1 + dt, 1400, 1.1, 0.45, 0.13);
    for (const f of [220, 261.63, 329.63]) {  // A minor, square waves through a closing low-pass
      const o = audio.createOscillator();
      o.type = "square";
      o.frequency.value = f;
      const lp = audio.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(3200, t1);
      lp.frequency.exponentialRampToValueAtTime(260, t1 + 0.55);
      env(o.connect(lp), t1, 0.06, t1 + 0.6);
      o.start(t1);
      o.stop(t1 + 0.62);
    }
    hit(t1 + 0.24, 8000, 0.8, 0.18, 0.05);
    boom(t1 + 0.48, 0.7);
    hit(t1 + 0.72, 8000, 0.8, 0.18, 0.05);
    for (const dt of [0, 0.011]) hit(t1 + 0.72 + dt, 1400, 1.1, 0.32, 0.12);
  } catch (e) { /* no audio on this device */ }
}
