/** Progression vue du client : ce qui est verrouillé, ce qui vient ensuite, et le détail d'un gain d'expérience. */
import { levelForXp, MAX_TANK_LEVEL, TRACKS, unlockedBy, unlocksBetween, XP, xpForRun, type TankId, type TankXp, type TrackStep } from '@angle-mort/engine';
import type { HistoryRun, RunProgress } from '@angle-mort/server/protocol';

/** Une pièce à débloquer : carte ou artefact. */
export interface Piece { kind: 'card' | 'relic'; id: string }
export interface Lock { tank: TankId; level: number }

export const piecesOf = (s: Pick<TrackStep, 'cards' | 'relics'>): Piece[] => [...s.cards.map((id): Piece => ({ kind: 'card', id })), ...s.relics.map((id): Piece => ({ kind: 'relic', id }))];
export const xpOf = (xp: TankXp | undefined, tank: TankId): number => xp?.[tank] ?? 0;
/** Prochain niveau qui débloque quelque chose, ou undefined une fois au sommet. */
export const nextStep = (tank: TankId, xp: number): TrackStep | undefined => TRACKS[tank].find((s) => s.level > levelForXp(xp));
/** Ce qui retient cet élément pour ce compte, ou undefined s'il est ouvert. */
export function lockOf(id: string, xp: TankXp | undefined): Lock | undefined {
  const at = unlockedBy(id);
  return at && levelForXp(xpOf(xp, at.tank)) < at.level ? at : undefined;
}
/** On nomme ce qui est à portée (niveau suivant) et le grand prix du dernier niveau ; entre les deux, « ? » garde la surprise. */
export const isNamed = (at: Lock, xp: number): boolean => at.level <= levelForXp(xp) + 1 || at.level === MAX_TANK_LEVEL;
export const paintedCount = (tank: TankId, xp: number): { done: number; all: number } => {
  const count = (steps: readonly TrackStep[]): number => steps.reduce((n, s) => n + s.cards.length + s.relics.length, 0);
  return { done: count(TRACKS[tank].filter((s) => s.level <= levelForXp(xp))), all: count(TRACKS[tank]) };
};

// ─── Fin de partie ────────────────────────────────────────────────────────────────────────────────
/** Salles d'un acte, boss compris (SPEC § 4). */
const FLOORS = 16;
export interface XpLine { key: 'floors' | 'elites' | 'bosses' | 'win' | 'bonus'; n: number; xp: number }
/**
 * Détail du gain, ligne par ligne. null si le calcul ne retombe pas sur le total du serveur :
 * mieux vaut alors le total seul qu'une addition fausse.
 */
export function xpLines(run: HistoryRun, gained: number): XpLine[] | null {
  const floors = (run.act - 1) * FLOORS + run.floor, { elites, bosses } = run.stats;
  if (xpForRun({ floors, elites, bosses, won: run.won, difficulty: run.difficulty }) !== gained) return null;
  const base: XpLine[] = [
    { key: 'floors', n: floors, xp: floors * XP.floor }, { key: 'elites', n: elites, xp: elites * XP.elite },
    { key: 'bosses', n: bosses, xp: bosses * XP.boss }, { key: 'win', n: Number(run.won), xp: run.won ? XP.win : 0 },
  ];
  const lines = base.filter((x) => x.n > 0);
  const bonus = gained - lines.reduce((s, x) => s + x.xp, 0);
  return bonus > 0 ? [...lines, { key: 'bonus', n: run.difficulty, xp: bonus }] : lines;
}
export type Reveal = { kind: 'piece'; piece: Piece; level: number } | { kind: 'tier'; tier: number };
/** Ce qu'on dévoile à la fin, dans l'ordre des niveaux, puis le nouveau palier. Seul compte ce que le serveur annonce. */
export function reveals(p: RunProgress | undefined, tier: number | undefined): Reveal[] {
  const out: Reveal[] = [];
  if (p) {
    const said = new Set([...p.cards, ...p.relics]);
    for (const s of unlocksBetween(p.tank, p.xpBefore, p.xpAfter)) for (const piece of piecesOf(s)) if (said.delete(piece.id)) out.push({ kind: 'piece', piece, level: s.level });
    // Élément annoncé mais absent de la piste de ce client : montré quand même, au niveau atteint.
    for (const id of said) out.push({ kind: 'piece', piece: { kind: p.relics.includes(id) ? 'relic' : 'card', id }, level: p.levelAfter });
  }
  if (tier !== undefined) out.push({ kind: 'tier', tier });
  return out;
}
/** Tous les paliers sous le plus haut ouvert ont été gagnés ; le dernier n'en ouvre pas d'autre, seul `best` dit s'il l'est. */
export const tierWon = (n: number, open: number, best = -1): boolean => n < open || n <= best;
/** Compte tel qu'il est après cette partie : les autres tanks gardent leur niveau, celui-ci vient du résultat (le compte n'est peut-être pas encore relu). */
export const xpAfterRun = (saved: TankXp | undefined, p: Pick<RunProgress, 'tank' | 'xpAfter'>): TankXp => ({ ...saved, [p.tank]: Math.max(p.xpAfter, xpOf(saved, p.tank)) });
