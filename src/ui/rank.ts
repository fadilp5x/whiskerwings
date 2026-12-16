import type { Profile } from "../game/catalog";

export const RANKS = ["Kitten Cadet", "Whisker Rookie", "Sky Scout", "Bold Aviator", "Island Ace", "Storm Chaser", "Legend of the North"];
const STEPS = [0, 150, 400, 800, 1500, 2600, 4200];

/** Pilot XP is derived only from stats the game already tracks, so it always matches what the player actually did. */
export function pilotXp(p: Profile | undefined, awards: number): number {
  if (!p) return awards * 40;
  const s = p.stats;
  return Math.round(s.coinsEarned + s.kills * 8 + s.structures * 20 + s.raidsWon * 60 + s.bestWave * 30 + awards * 40);
}

export function rankInfo(xp: number) {
  let i = 0;
  while (i < STEPS.length - 1 && xp >= STEPS[i + 1]) i++;
  const lo = STEPS[i], hi = STEPS[i + 1] ?? STEPS[i];
  return { level: i + 1, title: RANKS[i], xp, lo, hi, pct: hi === lo ? 1 : Math.min(1, (xp - lo) / (hi - lo)), maxed: i === STEPS.length - 1 };
}
