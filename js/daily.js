// What I did today, for Today's steps (the user, 2026-12-04: "I don't know where to start"): a game against the bot,
// a look at a game in Review. Kept in this browser (the laptop app and the phone each have their own); the puzzles
// step reads the trainer itself.

import { day } from "./puzzles.js";

const KEY = "chess-coach-today";

export function didToday() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (saved.day === day()) return saved;
  } catch (e) { /* no storage: the steps just stay open */ }
  return { day: day() };
}

export function markToday(what) {
  const saved = didToday();
  if (saved[what]) return;
  saved[what] = true;
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) { /* as above */ }
}
