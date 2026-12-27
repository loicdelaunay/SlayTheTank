/** Une partie complète jouée par des bots, et ce qu'on en retient pour les rapports. */
import type { Action, ApplyResult, RunState, TankId } from '../src/types.ts';
import { combatOf, seatOf } from '../src/combat-read.ts';
import { lockedIds } from '../src/progression.ts';
import { applyAction, createRun } from '../src/run.ts';
import { botAction as greedyAction } from './bot.ts';
import { roomMove } from './strategist.ts';
import { combatMove, DEFAULT_TACTICS } from './tactician.ts';
import type { TacticianOptions, TurnPlan } from './tactician.ts';

/** Décide pour un joueur ; null s'il n'a rien à faire. */
export type Pilot = (s: RunState, playerId: string) => Action | null;
/** `tacticien` : le juge de l'équilibrage. `glouton` : l'ancien bot, gardé comme point de comparaison. */
export type BotName = 'tacticien' | 'glouton';

/** Un pilote garde la mémoire d'UNE partie : en créer un par partie. */
export function makePilot(name: BotName, tactics: TacticianOptions = DEFAULT_TACTICS): Pilot {
  if (name === 'glouton') return greedyAction;
  const plans = new Map<string, TurnPlan>();
  return (s, id) => {
    const p = s.players.find((x) => x.id === id);
    if (!p) return null;
    if (s.phase !== 'combat') return roomMove(s, p);
    const me = seatOf(combatOf(s), id);
    if (!p.pending && (!me?.unit.alive || me.ready)) return null;
    return combatMove(s, id, plans, tactics);
  };
}

export interface GameOptions {
  seed: string;
  tanks: TankId[];
  difficulty: number;
  bot?: BotName;
  /** Compte neuf : cartes et artefacts à débloquer absents des butins (progression.ts). */
  fresh?: boolean;
  tactics?: TacticianOptions;
  /** Appelé après chaque action (tests). */
  onStep?: (r: ApplyResult, by: string, action: Action) => void;
}
export interface FightRecord {
  encounter: string; kind: string; act: number; floor: number; turns: number;
  /** PV perdus et PV à l'entrée, en moyenne par joueur, en % du maximum. */
  lostPct: number; startPct: number;
  /** Blindage moyen des joueurs à la fin, usure comprise. */
  armorLeft: number;
}
export interface GameRecord {
  seed: string;
  won: boolean;
  act: number;
  floor: number;
  totalFloors: number;
  actions: number;
  /** Tours de joueur joués dans toute la partie (un tour simultané compte une fois), et salles visitées. */
  turns: number;
  rooms: number;
  killedBy?: string;
  fights: FightRecord[];
  /** Cartes et artefacts proposés, puis pris, avec la salle (1 à 48) du choix. */
  offered: { id: string; at: number }[];
  taken: { id: string; at: number }[];
  decks: string[][]; // ids finaux, sans doublon, par joueur
  relics: string[][];
  deckSize: number;
}
const MAX_ACTIONS = 40_000;
const mean = (list: readonly number[]): number => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);

export function playGame(o: GameOptions): GameRecord {
  let { state } = createRun({ seed: o.seed, difficulty: o.difficulty, players: o.tanks.map((tank, i) => ({ id: `bot${i + 1}`, name: `Bot ${i + 1}`, tank, ...(o.fresh ? { locked: lockedIds({}) } : {}) })) });
  const pilot = makePilot(o.bot ?? 'glouton', o.tactics);
  const rec: GameRecord = {
    seed: o.seed, won: false, act: 1, floor: 0, totalFloors: 0, actions: 0, turns: 0, rooms: 0, fights: [], offered: [], taken: [], decks: [], relics: [], deckSize: 0,
  };
  let hpBefore: number[] = [];
  let turns = 0;
  let armorLeft = 0;
  while (state.phase !== 'victory' && state.phase !== 'defeat') {
    let moved = false;
    // Chacun joue tout son tour à la suite, en commençant par un joueur différent à chaque fois ; hors combat, une action chacun.
    const first = state.combat ? state.combat.turn % state.players.length : 0;
    const order = state.players.map((_, i) => state.players[(first + i) % state.players.length]!.id);
    for (let i = 0; i < order.length; i++) {
      const id = order[i]!;
      const action = pilot(state, id);
      if (!action) continue;
      if (state.phase === 'combat') i--; // il rejouera tant qu'il n'est pas prêt
      moved = true;
      const before = state;
      if (action.t === 'takeReward') {
        const r = before.players.find((p) => p.id === id)!.rewards![action.index]!;
        if (r.kind === 'card' || r.kind === 'bossRelic' || r.kind === 'gun') rec.taken.push({ id: r.ids![action.pick ?? 0]!, at: before.totalFloors });
      }
      const result = applyAction(state, id, action);
      state = result.state;
      o.onStep?.(result, id, action);
      if (++rec.actions > MAX_ACTIONS) throw new Error(`partie sans fin : ${o.seed}, acte ${state.act}, salle ${state.floor}, ${state.phase}`);

      if (state.combat) { turns = state.combat.turn; armorLeft = mean(state.combat.players.filter((p) => p.unit.alive).map((p) => p.unit.armor)); }
      if (before.phase === 'map' && state.nodeId !== before.nodeId) { hpBefore = before.players.map((p) => p.hp); turns = state.combat?.turn ?? 1; }
      const fight = (before.combat ?? state.combat)?.encounter;
      if (fight && (before.phase === 'combat' || before.phase === 'map') && state.phase !== 'combat') {
        const kind = before.combat?.kind ?? 'combat';
        rec.fights.push({
          encounter: fight, kind, act: before.act, floor: before.totalFloors, turns, armorLeft,
          lostPct: 100 * mean(state.players.map((p, i) => ((hpBefore[i] ?? p.hp) - (state.phase === 'defeat' ? 0 : p.hp)) / p.maxHp)),
          startPct: 100 * mean(state.players.map((p, i) => (hpBefore[i] ?? p.hp) / p.maxHp)),
        });
        rec.turns += turns;
        for (const p of state.players) {
          for (const r of p.rewards ?? []) if (r.kind === 'card' || r.kind === 'bossRelic' || r.kind === 'gun') rec.offered.push(...(r.ids ?? []).map((x) => ({ id: x, at: before.totalFloors })));
        }
      }
    }
    if (!moved && state.phase !== 'victory' && state.phase !== 'defeat') throw new Error(`partie bloquée : ${o.seed}, acte ${state.act}, salle ${state.floor}, ${state.phase}`);
  }
  return {
    ...rec,
    won: state.phase === 'victory',
    act: state.act, floor: state.floor, totalFloors: state.totalFloors, rooms: state.visited.length,
    ...(state.phase === 'defeat' ? { killedBy: state.seenEncounters.at(-1) ?? 'inconnu' } : {}),
    decks: state.players.map((p) => [...new Set(p.deck.map((c) => c.id))]),
    relics: state.players.map((p) => p.relics.map((r) => r.id)),
    deckSize: mean(state.players.map((p) => p.deck.length)),
  };
}
