/** Mise en place d'un combat : unités, pioches, coups d'ouverture. */
import type { CombatPlayer, CombatState, EnemyUnit, PlayerRun, RunState } from './types.ts';
import { byPlayers, COOP } from './balance.ts';
import { combatOf, modOf, unitId } from './combat-read.ts';
import { enemyScaling } from './difficulty.ts';
import { cardBody, enemyDef, tankDef } from './registry.ts';
import { int, shuffle } from './rng.ts';

/** Crée un ennemi (sans intention) : PV tirés puis multipliés par le nombre de joueurs et la difficulté. */
export function spawnEnemy(s: RunState, id: string): EnemyUnit {
  const c = combatOf(s);
  const def = enemyDef(id);
  const harder = enemyScaling(s.difficulty, def.tier);
  const base = int(s, 'ai', def.hp[0], def.hp[1]);
  const hp = Math.max(1, Math.round(base * byPlayers(COOP.enemyHp, c.players.length) * harder.hp));
  const armor = Math.max(0, def.armor + harder.armor + (def.mods?.armor ?? 0));
  return {
    id: `e:${c.nextEnemy++}`, side: 'enemy', def: id, hp, maxHp: hp, armor, baseArmor: armor, tempArmor: 0,
    plating: (def.startPlating ?? 0) + (def.mods?.startPlating ?? 0), statuses: { ...def.startStatuses }, alive: true,
    move: '', history: [], phase: 0, targets: [], touchedBy: [],
    hookState: (def.hooks ?? []).map(() => ({ total: 0, turn: 0, combat: 0 })),
  };
}

function seat(p: PlayerRun): CombatPlayer {
  const def = tankDef(p.tank);
  return {
    playerId: p.id,
    unit: {
      id: unitId(p.id), side: 'player', def: p.tank, hp: p.hp, maxHp: p.maxHp, armor: def.armor, baseArmor: def.armor, tempArmor: 0,
      plating: 0, statuses: {}, alive: p.hp > 0,
    },
    energy: 0, hand: [], draw: [], discard: [], exhaust: [], powers: [], mods: {}, hookState: {},
    stance: 'mobile', stanceUsed: false, parts: 0, turrets: [], ready: false, crossfired: [], counters: {},
  };
}

/** Installe l'état : joueurs, pioches mélangées (cartes Innées sur le dessus), ennemis de gauche à droite. */
export function setUp(s: RunState, encounter: string, kind: CombatState['kind'], enemies: readonly string[]): CombatState {
  const c: CombatState = { encounter, kind, turn: 1, side: 'players', players: s.players.map(seat), enemies: [], nextEnemy: 1 };
  s.combat = c;
  s.phase = 'combat';
  for (const p of c.players) {
    const run = s.players.find((x) => x.id === p.playerId)!;
    for (const relic of run.relics) delete relic.used;
    p.unit.armor = Math.max(0, p.unit.armor + modOf(s, p.unit, 'armor'));
    p.unit.baseArmor = p.unit.armor;
    p.unit.plating = Math.max(0, modOf(s, p.unit, 'startPlating'));
    const deck = shuffle(s, 'shuffle', run.deck.map(({ uid, id, up }) => ({ uid, id, up })));
    p.draw = [...deck.filter((card) => !cardBody(card).innate), ...deck.filter((card) => cardBody(card).innate)];
  }
  for (const id of enemies) c.enemies.push(spawnEnemy(s, id));
  return c;
}
