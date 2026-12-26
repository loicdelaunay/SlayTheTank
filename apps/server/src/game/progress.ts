import { levelForXp, unlocksBetween, xpForRun, type PlayerRun, type RunState, type TankId } from '@angle-mort/engine';
import type { RunProgress } from '../protocol.ts';

/**
 * Expérience que cette fin de partie rapporte au joueur. Abandonner sans avoir fini une seule salle ne rapporte rien :
 * sinon, il suffirait de relancer des parties en boucle.
 */
export function runXp(s: RunState, p: PlayerRun, end: { won: boolean; abandoned: boolean }): number {
  const cleared = s.phase === 'map' || s.phase === 'reward' ? s.totalFloors : s.totalFloors - 1;
  if (end.abandoned && cleared < 1) return 0;
  return xpForRun({ floors: s.totalFloors, elites: p.stats.elites, bosses: p.stats.bosses, won: end.won, difficulty: s.difficulty });
}

/** Niveaux avant et après, et tout ce que débloquent ceux qui ont été franchis. */
export function progressOf(tank: TankId, xpBefore: number, xpAfter: number): RunProgress {
  const steps = unlocksBetween(tank, xpBefore, xpAfter);
  return {
    tank, xpBefore, xpAfter, levelBefore: levelForXp(xpBefore), levelAfter: levelForXp(xpAfter),
    cards: steps.flatMap((s) => s.cards), relics: steps.flatMap((s) => s.relics),
  };
}
