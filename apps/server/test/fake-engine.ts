import type { Action, ApplyResult, CardInst, CombatState, GameEvent, PlayerRun, RunState, RunView, Unit } from '@angle-mort/engine';
import type { GameEngine } from '../src/game/engine.ts';

/**
 * Moteur minimal pour tester le serveur sans dépendre des règles : trois combats à la suite, un ennemi à 20 PV
 * par joueur, chaque carte lui retire 10 PV. Le deuxième est une élite, le troisième un boss.
 * `die` : jouer cette carte détruit son propre tank.
 */
class FakeError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'EngineError';
    this.code = code;
  }
}
const FLOORS = 3;
const KINDS = ['combat', 'elite', 'boss'] as const;
const hidden = (_card: CardInst, i: number): CardInst => ({ uid: `h${i}`, id: 'hidden', up: false });
const card = (s: RunState, id: string): CardInst => ({ uid: `c${s.uid++}`, id, up: false });

function unit(id: string, side: Unit['side'], def: string, hp: number): Unit {
  return { id, side, def, hp, maxHp: hp, armor: 5, baseArmor: 5, tempArmor: 0, plating: 0, statuses: {}, alive: true };
}

function deal(s: RunState, c: CombatState, ev: GameEvent[]): void {
  ev.push({ e: 'turnStart', turn: c.turn, side: 'players' });
  for (const p of c.players) {
    p.ready = false;
    p.hand = [card(s, 'secret-shot'), card(s, 'secret-shot'), card(s, 'die')];
    ev.push({ e: 'draw', player: p.playerId, n: 3 });
    ev.push({ e: 'cardAdded', player: p.playerId, card: p.hand[0]!, where: 'hand' });
  }
}

function openCombat(s: RunState, ev: GameEvent[]): void {
  s.floor++;
  s.totalFloors++;
  s.nodeId = `n${s.floor}`;
  s.visited.push(s.nodeId);
  s.seenEncounters.push(`encounter-${s.floor}`);
  s.phase = 'combat';
  for (const p of s.players) { delete p.vote; p.done = false; }
  s.combat = {
    encounter: `encounter-${s.floor}`, kind: KINDS[s.floor - 1]!, turn: 1, side: 'players', nextEnemy: 2,
    enemies: [{ ...unit('e:1', 'enemy', 'moustique', 20 * s.players.length), side: 'enemy', move: 'm', history: [], phase: 0, targets: [], touchedBy: [], hookState: [] }],
    players: s.players.map((p) => ({
      playerId: p.id, unit: unit(`p:${p.id}`, 'player', p.tank, p.hp), energy: 3, hand: [], draw: [card(s, 'z-card'), card(s, 'a-card')], discard: [], exhaust: [],
      powers: [], mods: {}, hookState: {}, stance: 'mobile', stanceUsed: false, parts: 0, turrets: [], ready: false, crossfired: [], counters: {},
    })),
  };
  ev.push({ e: 'combatStart', encounter: s.combat.encounter });
  deal(s, s.combat, ev);
}

function advance(s: RunState, ev: GameEvent[]): void {
  const c = s.combat;
  if (s.phase === 'map' && s.players.every((p) => p.vote)) openCombat(s, ev);
  else if (s.phase === 'combat' && c) {
    const alive = c.players.filter((p) => p.unit.alive);
    if (!alive.length) end(s, false, ev);
    else if (c.enemies.every((e) => !e.alive)) {
      ev.push({ e: 'combatEnd', won: true });
      for (const { stats } of s.players) {
        if (c.kind === 'elite') stats.elites++;
        if (c.kind === 'boss') stats.bosses++;
      }
      delete s.combat;
      if (s.floor === FLOORS) end(s, true, ev);
      else {
        s.phase = 'reward';
        for (const p of s.players) p.rewards = [{ kind: 'card', ids: ['reward-a', 'reward-b'] }, { kind: 'relic', ids: ['relic-seen'] }];
      }
    } else if (alive.every((p) => p.ready)) {
      c.turn++;
      deal(s, c, ev);
    }
  } else if (s.phase === 'reward' && s.players.every((p) => p.done)) {
    s.phase = 'map';
    for (const p of s.players) { p.done = false; delete p.rewards; }
  }
}
function end(s: RunState, won: boolean, ev: GameEvent[]): void {
  s.phase = won ? 'victory' : 'defeat';
  ev.push({ e: 'runEnd', won });
}

function edit(state: RunState, playerId: string, fn: (s: RunState, p: PlayerRun, ev: GameEvent[]) => void): ApplyResult {
  const s = structuredClone(state);
  const p = s.players.find((x) => x.id === playerId);
  if (!p) throw new FakeError('unknown-player');
  const ev: GameEvent[] = [];
  fn(s, p, ev);
  advance(s, ev);
  return { state: s, events: ev };
}

export const fakeEngine: GameEngine = {
  createRun({ seed, difficulty, players }) {
    const s: RunState = {
      v: 1, seed, rng: { shot: 1 }, difficulty, act: 1, floor: 0, totalFloors: 0, map: { act: 1, nodes: [], bossEncounter: 'boss' }, nodeId: null, visited: [],
      phase: 'map', players: [], seenEncounters: [], seenEvents: [], relicPool: [['future-relic']], uid: 1,
    };
    s.players = players.map(({ id, name, tank, locked }) => ({
      id, name, tank, ...(locked?.length ? { locked: [...locked] } : {}), hp: 50, maxHp: 50, scrap: 99, deck: [card(s, 'starter-shot'), card(s, 'starter-plate')], relics: [{ id: 'starter-relic' }], potions: ['glue', null, null],
      done: false, removals: 0,
      stats: { dmgDealt: 0, dmgTaken: 0, pierces: 0, ricochets: 0, bestHit: 0, kills: 0, elites: 0, bosses: 0, torn: 0, crossfires: 0, cardsPlayed: 0, scrapEarned: 0 },
    }));
    return { state: s, events: [{ e: 'runStart' }] };
  },
  applyAction: (state, playerId, action: Action) =>
    edit(state, playerId, (s, p, ev) => {
      const me = s.combat?.players.find((x) => x.playerId === playerId);
      if (action.t === 'vote' && s.phase === 'map') p.vote = action.node;
      else if (action.t === 'continue' && s.phase === 'reward') p.done = true;
      else if (action.t === 'ready' && me) me.ready = action.on;
      else if (action.t === 'play' && s.combat && me) {
        const played = me.hand.find((c) => c.uid === action.card);
        if (!played) throw new FakeError('not-in-hand');
        if (action.target === 'boom') throw new TypeError('panne du moteur');
        me.hand = me.hand.filter((c) => c !== played);
        me.discard.push(played);
        ev.push({ e: 'cardPlayed', player: playerId, card: played });
        p.stats.cardsPlayed++;
        if (played.id === 'die') me.unit.alive = false;
        else {
          const foe = s.combat.enemies[0]!;
          foe.hp -= 10;
          foe.alive = foe.hp > 0;
        }
      } else throw new FakeError('bad-phase');
    }),
  forceReady: (state, playerId) =>
    edit(state, playerId, (s, p) => {
      const me = s.combat?.players.find((x) => x.playerId === playerId);
      if (me) me.ready = true;
      else if (s.phase === 'map') p.vote = 'forced';
      else p.done = true;
    }),
  removePlayer: (state, playerId) =>
    edit(state, playerId, (s) => {
      s.players = s.players.filter((x) => x.id !== playerId);
      if (s.combat) s.combat.players = s.combat.players.filter((x) => x.playerId !== playerId);
    }),
  viewFor(state, playerId) {
    const { seed: _s, rng: _r, relicPool: _p, combat, ...open } = state;
    const view: RunView = { ...open, you: playerId };
    if (combat) {
      view.combat = {
        ...combat,
        players: combat.players.map((c) => ({
          ...c,
          draw: c.playerId === playerId ? [...c.draw].sort((a, b) => (a.id < b.id ? -1 : 1)) : c.draw.map(hidden),
          hand: c.playerId === playerId ? c.hand : c.hand.map(hidden),
        })),
      };
    }
    return view;
  },
};
