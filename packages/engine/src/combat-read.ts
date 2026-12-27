/** Lecture de l'état de combat : unités, modificateurs, compteurs, valeurs et conditions. Ne modifie rien. */
import type {
  CardBody, CardInst, CombatPlayer, CombatState, Cond, Counter, EnemyDef, EnemyUnit, Mods, PlayerRun, StatusId, Unit, Val,
} from './types.ts';
import type { EnemyInPlay, ReadState, Scope } from './combat-types.ts';
import { byPlayers, COOP } from './balance.ts';
import { enemyScaling } from './difficulty.ts';
import { cardBody, cardDef, enemyDef, RELICS, tankDef } from './registry.ts';

// ─── Unités ───────────────────────────────────────────────────────────────────────────────────────
export const unitId = (playerId: string): string => `p:${playerId}`;

export function combatOf(s: ReadState): CombatState {
  if (!s.combat) throw new Error('aucun combat en cours');
  return s.combat;
}
export const enemyById = (c: CombatState, id: string): EnemyInPlay | undefined => c.enemies.find((e) => e.id === id);
/** Joueur en combat, retrouvé par id d'unité. */
export const tankById = (c: CombatState, id: string): CombatPlayer | undefined => c.players.find((p) => p.unit.id === id);
export const seatOf = (c: CombatState, playerId: string): CombatPlayer | undefined => c.players.find((p) => p.playerId === playerId);
export const unitById = (c: CombatState, id: string): Unit | undefined => enemyById(c, id) ?? tankById(c, id)?.unit;

export const livingEnemies = (c: CombatState): EnemyUnit[] => c.enemies.filter((e) => e.alive);
export const livingPlayers = (c: CombatState): CombatPlayer[] => c.players.filter((p) => p.unit.alive);
/** Toutes les unités d'un camp, détruites comprises, dans l'ordre de position. */
export const sideOf = (c: CombatState, side: Unit['side']): Unit[] => (side === 'enemy' ? c.enemies : c.players.map((p) => p.unit));
export const foesOf = (c: CombatState, unit: Unit): Unit[] => sideOf(c, unit.side === 'enemy' ? 'player' : 'enemy').filter((u) => u.alive);
export const alliesOf = (c: CombatState, unit: Unit): Unit[] => sideOf(c, unit.side).filter((u) => u.alive && u.id !== unit.id);

/** Première unité en vie à droite, dans le même camp. */
export function rightOf(c: CombatState, unit: Unit): Unit | undefined {
  const line = sideOf(c, unit.side);
  return line.slice(line.findIndex((u) => u.id === unit.id) + 1).find((u) => u.alive);
}
/** Voisin annoncé (SPEC 3.1) : premier en vie à droite, sinon à gauche. */
export function neighbourOf(c: CombatState, unit: Unit): Unit | undefined {
  const line = sideOf(c, unit.side);
  return rightOf(c, unit) ?? line.slice(0, line.findIndex((u) => u.id === unit.id)).findLast((u) => u.alive);
}

// ─── Modificateurs ────────────────────────────────────────────────────────────────────────────────
export const statusOf = (unit: Unit, id: StatusId): number => unit.statuses[id] ?? 0;
export const runPlayer = (s: ReadState, playerId: string): PlayerRun | undefined => s.players.find((p) => p.id === playerId);

/** Somme d'un modificateur : tank, artefacts et pouvoirs d'un joueur ; fiche, difficulté et pouvoirs d'un ennemi. */
export function modOf(s: ReadState, unit: Unit, key: keyof Mods): number {
  const c = combatOf(s);
  if (unit.side === 'enemy') {
    const def = enemyDef(unit.def);
    const extra = key === 'pen' ? enemyScaling(s.difficulty, def.tier).pen : 0;
    return (def.mods?.[key] ?? 0) + (enemyById(c, unit.id)?.mods?.[key] ?? 0) + extra;
  }
  const seat = tankById(c, unit.id);
  let sum = (tankDef(unit.def).mods[key] ?? 0) + (seat?.mods[key] ?? 0);
  for (const relic of (seat && runPlayer(s, seat.playerId)?.relics) ?? []) sum += RELICS[relic.id]?.mods?.[key] ?? 0;
  return sum;
}
/** Multiplicateurs, en %, des dégâts d'un ennemi : nombre de joueurs et difficulté. */
export function enemyDmgPcts(s: ReadState, def: EnemyDef): number[] {
  return [
    Math.round(byPlayers(COOP.enemyDmg, combatOf(s).players.length) * 100),
    Math.round(enemyScaling(s.difficulty, def.tier).dmg * 100),
  ];
}
/** n × chaque pourcentage, arrondi en dessous une seule fois ; calcul en entiers, donc sans dérive. */
export function scale(n: number, pcts: readonly number[]): number {
  let num = n;
  let den = 1;
  for (const pct of pcts) { num *= pct; den *= 100; }
  return Math.floor(num / den);
}

// ─── Valeurs, compteurs, conditions ───────────────────────────────────────────────────────────────
export interface Reader { s: ReadState; actor: Unit; target?: Unit | undefined; x: number; scope?: Scope | undefined }

const TALLIES: readonly Counter[] = [
  'cardsThisTurn', 'shotsThisTurn', 'piercesThisTurn', 'ricochetsThisTurn', 'piercesThisCombat', 'ricochetsThisCombat', 'tornThisTurn', 'tornThisCombat', 'minesThisCombat',
];
export const TURN_TALLIES = TALLIES.filter((k) => k.endsWith('ThisTurn'));

export function readCounter(r: Reader, of: Counter): number {
  const { actor, target } = r;
  const c = combatOf(r.s);
  if (of.startsWith('self:')) return statusOf(actor, of.slice(5) as StatusId);
  if (of.startsWith('target:')) return target ? statusOf(target, of.slice(7) as StatusId) : 0;
  const seat = tankById(c, actor.id);
  if (TALLIES.includes(of)) return seat?.counters[of] ?? 0;
  switch (of) {
    case 'hand': case 'draw': case 'discard': case 'exhaust': return seat?.[of].length ?? 0;
    case 'parts': case 'energy': return seat?.[of] ?? 0;
    case 'armor': case 'plating': case 'hp': return actor[of];
    case 'missingHp': return actor.maxHp - actor.hp;
    case 'turrets': return seat?.turrets.length ?? 0;
    case 'turn': return c.turn;
    case 'enemies': return foesOf(c, actor).length;
    case 'allies': return alliesOf(c, actor).length;
    case 'relics': return (seat && runPlayer(r.s, seat.playerId)?.relics.length) ?? 0;
    case 'x': return r.x;
    case 'targetArmor': return target?.armor ?? 0;
    case 'targetPlating': return target?.plating ?? 0;
    case 'targetMissingHp': return target ? target.maxHp - target.hp : 0;
    default: throw new Error(`compteur inconnu : ${of}`);
  }
}

export function readVal(r: Reader, v: Val): number {
  if (typeof v === 'number') return Math.trunc(v);
  const n = Math.floor((v.base ?? 0) + v.per * readCounter(r, v.of));
  return Math.max(0, Math.min(v.max ?? Infinity, n));
}

const within = (n: number, c: { gte?: number; lte?: number }): boolean => n >= (c.gte ?? -Infinity) && n <= (c.lte ?? Infinity);
export const typeOf = (card: Pick<CardInst, 'id'>): string => cardDef(card.id).type;

export function test(r: Reader, cond: Cond): boolean {
  const c = combatOf(r.s);
  switch (cond.k) {
    case 'counter': return within(readCounter(r, cond.of), cond);
    case 'cardType': return r.scope?.card !== undefined && typeOf(r.scope.card) === cond.is;
    case 'cardCost': return r.scope?.paid !== undefined && within(r.scope.paid, cond);
    case 'stance': return r.actor.def === 'rempart' && tankById(c, r.actor.id)?.stance === cond.is;
    case 'lastShot': return r.scope?.last === cond.is;
    case 'targetIntent': {
      const foe = r.target && enemyById(c, r.target.id);
      return foe !== undefined && enemyDef(foe.def).moves.find((m) => m.id === foe.move)?.intent === cond.is;
    }
    case 'targetTouchedByAlly': return r.target !== undefined && touchedByAlly(c, r.actor, r.target);
    case 'solo': return r.s.players.length === 1;
    case 'not': return !test(r, cond.c);
    case 'all': return cond.cs.every((x) => test(r, x));
    case 'any': return cond.cs.some((x) => test(r, x));
  }
}

/** Un autre joueur a touché cet ennemi pendant ce tour. */
export function touchedByAlly(c: CombatState, actor: Unit, target: Unit): boolean {
  const me = tankById(c, actor.id)?.playerId;
  return me !== undefined && (enemyById(c, target.id)?.touchedBy.some((id) => id !== me) ?? false);
}
/** Le prochain obus de `actor` sur `target` serait un tir croisé (SPEC § 1). */
export function crossfireReady(c: CombatState, actor: Unit, target: Unit): boolean {
  return touchedByAlly(c, actor, target) && !tankById(c, actor.id)!.crossfired.includes(target.id);
}

/** Coût courant d'une carte. Une carte injouable le reste ; une carte « X » rendue gratuite coûte 0. */
export function costOf(card: CardInst): CardBody['cost'] {
  const { cost } = cardBody(card);
  return cost === 'unplayable' ? cost : card.costThisTurn ?? card.cost ?? cost;
}
