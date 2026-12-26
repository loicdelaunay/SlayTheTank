/** Intentions des ennemis : choix du prochain coup et des joueurs visés (SPEC § 3.2 et 3.3). */
import type { AiDef, Effect, EnemyUnit, MoveDef, RunState } from './types.ts';
import { byPlayers, COOP } from './balance.ts';
import { combatOf, livingEnemies, livingPlayers, unitId } from './combat-read.ts';
import { enemyDef } from './registry.ts';
import { pick, shuffle, weighted } from './rng.ts';

export function moveOf(enemy: EnemyUnit): MoveDef {
  const move = enemyDef(enemy.def).moves.find((m) => m.id === enemy.move);
  if (!move) throw new Error(`action inconnue : ${enemy.def} / ${enemy.move}`);
  return move;
}

/** Vrai si un des effets agit sur le ou les joueurs visés (les suites d'un obus suivent leur obus). */
export function usesTarget(effects: readonly Effect[]): boolean {
  return effects.some((fx) => {
    switch (fx.op) {
      case 'shot': return (fx.to ?? 'target') === 'target';
      case 'if': return usesTarget(fx.then) || usesTarget(fx.else ?? []);
      case 'repeat': return usesTarget(fx.do);
      case 'spendParts': return usesTarget(fx.then) || usesTarget(fx.else ?? []);
      case 'spendAllParts': return usesTarget(fx.then);
      default: return 'to' in fx && fx.to === 'target';
    }
  });
}

/** Longueur de la série en cours d'une même action. */
function streak(history: readonly string[], move: string): number {
  let n = 0;
  while (n < history.length && history[history.length - 1 - n] === move) n++;
  return n;
}

function nextMove(s: RunState, enemy: EnemyUnit, ai: AiDef): string {
  const { history } = enemy; // actions déjà annoncées dans la phase en cours
  if (ai.kind === 'cycle') {
    const from = Math.min(ai.loopFrom ?? 0, ai.seq.length - 1);
    const i = history.length < ai.seq.length ? history.length : from + ((history.length - from) % (ai.seq.length - from));
    return ai.seq[i]!;
  }
  if (ai.kind === 'random') {
    if (ai.first !== undefined && history.length === 0) return ai.first;
    const fresh = ai.moves.filter((m) => m.maxRow === undefined || streak(history, m.move) < m.maxRow);
    return weighted(s, 'ai', fresh.length > 0 ? fresh : ai.moves, (m) => m.w)!.move;
  }
  const phase = ai.phases[Math.min(enemy.phase, ai.phases.length - 1)];
  if (!phase) throw new Error(`phases absentes : ${enemy.def}`);
  return nextMove(s, enemy, phase.ai);
}

/** Joueurs différents en vie, d'abord ceux que les autres ennemis visent le moins ; égalité : tirage. */
function pickTargets(s: RunState, enemy: EnemyUnit): string[] {
  const c = combatOf(s);
  const count = byPlayers(COOP.targets, c.players.length);
  const alive = livingPlayers(c).map((p) => p.playerId);
  if (alive.length <= count) return alive;
  const pressure = (id: string): number => livingEnemies(c).filter((e) => e.id !== enemy.id && e.targets.includes(id)).length;
  return shuffle(s, 'ai', alive).sort((a, b) => pressure(a) - pressure(b)).slice(0, count);
}

export function announce(s: RunState, enemy: EnemyUnit): void {
  enemy.move = nextMove(s, enemy, enemyDef(enemy.def).ai);
  enemy.history.push(enemy.move);
  enemy.targets = usesTarget(moveOf(enemy).effects) ? pickTargets(s, enemy) : [];
}

export function announceAll(s: RunState): void {
  const alive = livingEnemies(combatOf(s));
  for (const e of alive) e.targets = [];
  for (const e of alive) announce(s, e);
}

/** Remplace les cibles hors combat par d'autres joueurs en vie. Renvoie les ids d'unités visées. */
export function lockTargets(s: RunState, enemy: EnemyUnit): string[] {
  const c = combatOf(s);
  const alive = livingPlayers(c).map((p) => p.playerId);
  const kept = enemy.targets.filter((id) => alive.includes(id));
  while (kept.length < enemy.targets.length) {
    const other = pick(s, 'ai', alive.filter((id) => !kept.includes(id)));
    if (other === undefined) break;
    kept.push(other);
  }
  enemy.targets = kept;
  return kept.map(unitId);
}
