// Phase 11, step 34: "3 things this week" inside Today (TRAINER_PLAN.md). The three game skills that cost me most in
// my main time class (chess_coach/skills.py: winning chances given away per 100 games over the last 90 days), each with
// what it is, why it matters (its cost, its main mistake type or opening, a game opened at that move) and how to work
// on it (one rule and the trainer's button), next to a strength: every weakness comes with a strength (2026-12-04).
// Nothing new is computed in Python: the costs, types, openings and example games are already in app_data's skills.

export const SKILLS = ["openings", "tactics", "endgames", "converting", "defending", "time"];

// The time class the card is about: skills.py's default (the most played), else the one with the most games.
export function mainClass(S) {
  const cost = (S && S.cost) || {};
  if (cost[S.default] && cost[S.default].skills) return S.default;
  return Object.keys(cost).sort((a, b) => (cost[b].games || 0) - (cost[a].games || 0))[0] || null;
}

// The three costliest skills (points > 0), costliest first; { tc, games, items, strength } or null without data.
export function threeThings(S) {
  const tc = mainClass(S);
  if (!tc) return null;
  const C = S.cost[tc];
  const items = Object.entries(C.skills || {})
    .filter(([key, c]) => SKILLS.includes(key) && c && c.points > 0)
    .sort((a, b) => b[1].points - a[1].points)
    .slice(0, 3)
    .map(([key, c]) => ({ key, points: c.points, type: (c.types || [])[0] || null, family: (c.families || [])[0] || null,
      example: (c.examples || [])[0] || null }));
  return items.length ? { tc, games: C.games || 0, items, strength: strengthOf(S, tc, items.map((i) => i.key)) } : null;
}

// The strength next to them: the best calibrated score of the time class (50 = my level), else the cheapest skill
// that has moves to judge. Never one of the three.
export function strengthOf(S, tc, not = []) {
  const now = S.calibrated && S.calibrated[tc] && S.calibrated[tc].now;
  if (now) {
    const best = SKILLS.filter((k) => !not.includes(k) && now[k] && now[k].score != null)
      .sort((a, b) => now[b].score - now[a].score)[0];
    if (best) return { key: best, score: now[best].score };
  }
  const skills = (S.cost[tc] || {}).skills || {};
  const cheap = SKILLS.filter((k) => !not.includes(k) && skills[k] && skills[k].moves > 0)
    .sort((a, b) => skills[a].points - skills[b].points)[0];
  return cheap ? { key: cheap, points: skills[cheap].points } : null;
}

// The rule's text key: tactics by its main mistake type when the lesson has a rule for it, else by skill.
export function ruleKey(item, has) {
  if (item.key === "tactics" && item.type && has("lesson.rule." + item.type[0])) return "lesson.rule." + item.type[0];
  return "three.rule." + item.key;
}

// The title's text key: a piece left hanging gets its own title (my most common blunder).
export function titleKey(item) {
  if (item.key === "tactics" && item.type && (item.type[0] === "hanging" || item.type[0] === "hanging_pawn")) {
    return "three.what.hanging";
  }
  return "three.what." + item.key;
}

// Progress I can see: the skill's rate of costly moves week by week (skills.py's weeks: [bad, chances] per skill), the
// last n weeks, oldest first; null for a week with fewer than `least` chances (too few to say).
export function trend(S, tc, key, n = 8, least = 10) {
  const weeks = ((S && S.weeks) || {})[tc] || [];
  return weeks.slice(-n).map(([week, skills]) => {
    const v = (skills || {})[key];
    return { week, rate: v && v[1] >= least ? v[0] / v[1] : null };
  });
}
