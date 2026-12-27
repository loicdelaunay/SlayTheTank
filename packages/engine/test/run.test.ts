/** La partie autour du combat. Le combat est simulé (gagné ou perdu d'un clic) : le vrai est couvert par sim.test.ts. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Action, ApplyResult, CombatState, EventDef, GameEvent, NodeKind, PlayerRun, RelicDef, RunEffect, RunState } from '../src/types.ts';

const L = (t: string): { fr: string; en: string } => ({ fr: t, en: t });

vi.mock('../src/combat.ts', () => ({
  startCombat(s: RunState, encounter: string, kind: CombatState['kind'], ev: GameEvent[]): void {
    s.phase = 'combat';
    s.combat = {
      encounter, kind, turn: 1, side: 'players', enemies: [], nextEnemy: 1,
      players: s.players.map((p) => ({
        playerId: p.id,
        unit: { id: `p:${p.id}`, side: 'player', def: p.tank, hp: p.hp, maxHp: p.maxHp, armor: 6, baseArmor: 6, tempArmor: 0, plating: 0, statuses: {}, alive: true },
        energy: 3, hand: [], draw: [], discard: [], exhaust: [], powers: [], mods: {}, hookState: {}, stance: 'mobile', stanceUsed: false,
        parts: 0, turrets: [], ready: false, crossfired: [], counters: {},
      })),
    };
    ev.push({ e: 'combatStart', encounter });
  },
  // « ready » gagne le combat ; « stance » détruit le tank du joueur.
  applyCombatAction(s: RunState, id: string, action: Action): void {
    const me = s.combat!.players.find((c) => c.playerId === id)!;
    if (action.t === 'stance') { me.unit.hp = 0; me.unit.alive = false; }
    if (action.t === 'ready') for (const c of s.combat!.players) c.ready = true;
  },
  forceReadyCombat(s: RunState): void { for (const c of s.combat!.players) c.ready = true; },
  removePlayerFromCombat(s: RunState, id: string): void { s.combat!.players = s.combat!.players.filter((c) => c.playerId !== id); },
  combatOutcome: (s: RunState): 'won' | 'lost' | null =>
    s.combat!.players.every((c) => !c.unit.alive) ? 'lost' : s.combat!.players.every((c) => c.ready) ? 'won' : null,
  legalCombatActions: (): Action[] => [{ t: 'ready', on: true }],
}));

const { applyAction, createRun, forceReady, removePlayer } = await import('../src/run.ts');
const { legalActions } = await import('../src/legal.ts');
const { registerForTest, TANKS, CARDS, ENCOUNTERS, RELICS } = await import('../src/registry.ts');
const { EngineError } = await import('../src/errors.ts');
const { reachable } = await import('../src/map.ts');

function freeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(freeze); }
  return v;
}
const start = (n = 1, difficulty = 0, seed = 'essai'): RunState => freeze(createRun({
  seed, difficulty, players: (['billard', 'rempart', 'casemate', 'demonteur'] as const).slice(0, n).map((tank, i) => ({ id: `j${i + 1}`, name: `Joueur ${i + 1}`, tank })),
}).state);
const act = (s: RunState, action: Action, id = 'j1'): RunState => freeze(applyAction(s, id, action).state);
const code = (f: () => unknown): string => {
  try { f(); } catch (e) { if (e instanceof EngineError) return e.code; throw e; }
  return 'accepté';
};
const me = (s: RunState, id = 'j1'): PlayerRun => s.players.find((p) => p.id === id)!;
/** Copie modifiable, pour poser une situation. */
const tweak = (s: RunState, f: (s: RunState) => void): RunState => { const c = structuredClone(s); f(c); return freeze(c); };

/** Remplace la première salle par une salle du genre voulu et y entre. */
function enter(s: RunState, kind: NodeKind): RunState {
  let t = tweak(s, (c) => { for (const n of reachable(c.map, c.nodeId)) n.kind = kind; });
  const node = reachable(t.map, t.nodeId)[0]!.id;
  for (const p of t.players) t = act(t, { t: 'vote', node }, p.id);
  return t;
}
const allContinue = (s: RunState): RunState => s.players.reduce((t, p) => act(t, { t: 'continue' }, p.id), s);

let undo: () => void = () => {};
afterEach(() => { undo(); undo = () => {}; });
const event = (effects: RunEffect[], more: Partial<EventDef['options'][number]> = {}): EventDef => ({
  id: 'test-event', acts: [1, 2, 3], title: L('t'), text: L('x'), art: '',
  options: [{ label: L('a'), effects, result: L('résultat'), ...more }, { label: L('partir'), effects: [], result: L('parti') }],
});
/** Entre dans un événement de test et choisit la première option. */
function runEvent(effects: RunEffect[], s = start()): RunState {
  undo();
  undo = registerForTest({ events: [event(effects)] });
  const inside = tweak(enter(s, 'event'), (c) => { for (const p of c.players) p.event = { id: 'test-event' }; });
  return act(inside, { t: 'event', option: 0 });
}
const relic = (id: string, more: Partial<RelicDef>): RelicDef => ({ id, name: L(id), rarity: 'event', art: '', ...more });
const give = (s: RunState, ...defs: RelicDef[]): RunState => {
  undo();
  undo = registerForTest({ relics: defs });
  return tweak(s, (c) => { for (const p of c.players) for (const d of defs) p.relics.push({ id: d.id }); });
};

describe('départ', () => {
  it('donne le deck, l\'artefact et la ferraille du tank', () => {
    const { state, events } = createRun({ seed: 'a', difficulty: 0, players: [{ id: 'x', name: 'X', tank: 'rempart' }] });
    const p = me(state, 'x');
    expect(p).toMatchObject({ hp: TANKS.rempart.maxHp, maxHp: TANKS.rempart.maxHp, scrap: 99, potions: [null, null, null], done: false });
    expect(p.deck.map((c) => c.id)).toEqual(TANKS.rempart.deck);
    expect(new Set(p.deck.map((c) => c.uid)).size).toBe(p.deck.length);
    expect(p.relics.map((r) => r.id)).toEqual([TANKS.rempart.relic]);
    expect(state).toMatchObject({ phase: 'map', act: 1, floor: 0, nodeId: null });
    expect(events.map((e) => e.e)).toEqual(expect.arrayContaining(['runStart', 'actStart', 'relicGained']));
  });
  it('applique la difficulté', () => {
    expect(me(start(1, 5)).hp).toBe(me(start(1, 5)).maxHp);
    expect(me(start(1, 6)).hp).toBe(Math.ceil(me(start(1, 6)).maxHp * 0.9));
    expect(me(start(1, 8)).deck.some((c) => c.id === 'malus-rouille')).toBe(false);
    expect(me(start(1, 9)).deck.filter((c) => c.id === 'malus-rouille')).toHaveLength(1);
  });
  it('refuse une équipe impossible', () => {
    const p = { id: 'x', name: 'X', tank: 'billard' as const };
    for (const [difficulty, players] of [[0, []], [0, [p, p]], [11, [p]], [1.5, [p]], [0, [1, 2, 3, 4, 5].map((i) => ({ ...p, id: `${i}` }))]] as const) {
      expect(code(() => createRun({ seed: 'a', difficulty, players: [...players] }))).toBe('bad-request');
    }
  });
});

describe('route', () => {
  it('ne modifie jamais l\'état reçu (état gelé) et refuse les coups impossibles', () => {
    const s = start();
    expect(code(() => applyAction(s, 'inconnu', { t: 'continue' }))).toBe('unknown-player');
    expect(code(() => act(s, { t: 'vote', node: '1-5-0' }))).toBe('bad-node');
    expect(code(() => act(s, { t: 'continue' }))).toBe('bad-phase');
    expect(code(() => act(s, { t: 'ready', on: true }))).toBe('bad-phase');
    const inside = act(s, { t: 'vote', node: reachable(s.map, null)[0]!.id });
    expect(inside).toMatchObject({ phase: 'combat', floor: 1, totalFloors: 1 });
    expect(code(() => act(inside, { t: 'vote', node: s.map.nodes[0]!.id }))).toBe('bad-phase');
  });
  it('suit la majorité, attend tout le monde, et tire au sort en cas d\'égalité', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const s = start(3, 0, `vote-${i}`);
      const [a, b] = reachable(s.map, null).map((n) => n.id);
      let t = act(s, { t: 'vote', node: a! }, 'j1');
      t = act(t, { t: 'vote', node: b! }, 'j2');
      expect(t.phase).toBe('map');
      t = act(t, { t: 'vote', node: a! }, 'j2'); // un vote se change
      expect(act(t, { t: 'vote', node: b! }, 'j3').nodeId).toBe(a);

      const two = start(2, 0, `vote-${i}`);
      const [c, d] = reachable(two.map, null).map((n) => n.id);
      const tie = act(act(two, { t: 'vote', node: c! }, 'j1'), { t: 'vote', node: d! }, 'j2');
      seen.add(tie.nodeId === c ? 'premier' : 'second');
      expect([c, d]).toContain(tie.nodeId);
      expect(tie.players.every((p) => p.vote === undefined)).toBe(true);
    }
    expect(seen.size).toBe(2);
  });
});

describe('fin de combat', () => {
  it('donne à chacun son butin et rend 1 PV à un tank détruit', () => {
    let s = enter(start(2), 'combat');
    s = act(s, { t: 'stance', is: 'face' }, 'j2');
    s = act(s, { t: 'ready', on: true });
    expect(s.phase).toBe('reward');
    expect(s.combat).toBeUndefined();
    expect(me(s, 'j2').hp).toBe(1);
    for (const p of s.players) {
      expect(p.rewards!.map((r) => r.kind)).toEqual(expect.arrayContaining(['scrap', 'card']));
      expect(new Set(p.rewards!.find((r) => r.kind === 'card')!.ids).size).toBe(3);
      expect(CARDS[p.rewards!.find((r) => r.kind === 'card')!.ids![0]!]!.pool).toBe(p.tank);
    }
    s = act(s, { t: 'continue' }, 'j1');
    expect(s.phase).toBe('reward');
    expect(code(() => act(s, { t: 'takeReward', index: 0 }, 'j1'))).toBe('already-done');
    s = act(s, { t: 'continue' }, 'j2');
    expect(s).toMatchObject({ phase: 'map' });
    expect(s.players.every((p) => p.rewards === undefined && !p.done)).toBe(true);
  });
  it('prend chaque butin une seule fois', () => {
    let s = act(enter(start(), 'elite'), { t: 'ready', on: true });
    expect(me(s).stats.elites).toBe(1);
    const at = (kind: string): number => me(s).rewards!.findIndex((r) => r.kind === kind);
    const before = me(s);
    const scrap = before.rewards![at('scrap')]!.n!;
    expect(scrap).toBeGreaterThanOrEqual(25);
    expect(scrap).toBeLessThanOrEqual(35);
    s = act(s, { t: 'takeReward', index: at('scrap') });
    expect(me(s).scrap).toBe(99 + scrap);
    expect(me(s).stats.scrapEarned).toBe(scrap);
    expect(code(() => act(s, { t: 'takeReward', index: at('scrap') }))).toBe('already-done');
    expect(code(() => act(s, { t: 'takeReward', index: at('card') }))).toBe('bad-choice');
    expect(code(() => act(s, { t: 'takeReward', index: 99 }))).toBe('bad-request');
    const id = me(s).rewards![at('card')]!.ids![2];
    s = act(s, { t: 'takeReward', index: at('card'), pick: 2 });
    expect(me(s).deck.at(-1)!.id).toBe(id);
    expect(me(s).deck).toHaveLength(before.deck.length + 1);
  });
  it('perd la partie quand toute l\'équipe est détruite, en gardant la rencontre fatale', () => {
    let s = enter(start(2), 'combat');
    s = act(s, { t: 'stance', is: 'face' }, 'j1');
    const { state, events } = applyAction(s, 'j2', { t: 'stance', is: 'face' });
    expect(state.phase).toBe('defeat');
    expect(state.combat?.encounter).toBe(state.seenEncounters.at(-1));
    expect(events.at(-1)).toEqual({ e: 'runEnd', won: false });
    expect(legalActions(state, 'j1')).toEqual([]);
    expect(code(() => act(state, { t: 'continue' }))).toBe('bad-phase');
  });
});

describe('actes', () => {
  const beatBoss = (s: RunState, hp: number): ApplyResult => {
    const inside = tweak(enter(s, 'boss'), (c) => { c.combat!.players[0]!.unit.hp = hp; });
    return applyAction(inside, 'j1', { t: 'ready', on: true });
  };
  it('propose cartes rares et artefacts de boss, puis soigne et change d\'acte', () => {
    for (const [difficulty, pct] of [[0, 0.75], [5, 0.5]] as const) {
      let s = freeze(beatBoss(start(1, difficulty), 10).state);
      const cards = me(s).rewards!.find((r) => r.kind === 'card')!;
      expect(cards.ids!.map((id) => CARDS[id]!.rarity)).toEqual(['rare', 'rare', 'rare']);
      const relics = me(s).rewards!.find((r) => r.kind === 'bossRelic')!;
      expect(relics.ids!.map((id) => RELICS[id]!.rarity)).toEqual(['boss', 'boss', 'boss']);
      s = act(s, { t: 'continue' });
      expect(s).toMatchObject({ act: 2, floor: 0, nodeId: null, phase: 'map', map: { act: 2 } });
      expect(ENCOUNTERS[s.map.bossEncounter]).toMatchObject({ act: 2, kind: 'boss' });
      expect(me(s).hp).toBe(10 + Math.ceil((me(s).maxHp - 10) * pct));
    }
  });
  it('gagne la partie après le boss de l\'acte 3', () => {
    const { state, events } = beatBoss(tweak(start(), (c) => { c.act = 3; }), 10);
    expect(state.phase).toBe('victory');
    expect(me(state).stats.bosses).toBe(1);
    expect(events.at(-1)).toEqual({ e: 'runEnd', won: true });
  });
  it('ouvre chaque acte par 3 rencontres faibles, sans répéter la même à la suite', () => {
    for (let seed = 0; seed < 25; seed++) {
      let s = start(1, 0, `rencontres-${seed}`);
      const kinds: string[] = [];
      for (let k = 0; k < 9; k++) {
        s = enter(s, 'combat');
        kinds.push(ENCOUNTERS[s.combat!.encounter]!.kind);
        s = allContinue(act(s, { t: 'ready', on: true }));
      }
      expect(kinds).toEqual(['weak', 'weak', 'weak', ...Array<string>(6).fill('normal')]);
      s.seenEncounters.forEach((id, i) => { if (i) expect(id).not.toBe(s.seenEncounters[i - 1]); });
    }
  });
});

describe('repos', () => {
  const resting = (): RunState => tweak(enter(start(), 'rest'), (c) => { c.players[0]!.hp = 10; });
  it('répare, récupère ou peint, une seule fois', () => {
    let s = act(resting(), { t: 'rest', option: 'repair' });
    expect(me(s).hp).toBe(10 + Math.floor(me(s).maxHp * 0.3));
    expect(code(() => act(s, { t: 'rest', option: 'scavenge' }))).toBe('already-done');
    expect(me(act(resting(), { t: 'rest', option: 'scavenge' })).scrap).toBe(139);

    s = act(resting(), { t: 'rest', option: 'paint' });
    const { id, options } = me(s).pending!;
    expect(options.every((o) => !o.up)).toBe(true);
    expect(code(() => act(s, { t: 'continue' }))).toBe('pending-choice');
    expect(code(() => act(s, { t: 'choose', id: 'autre', uids: [] }))).toBe('bad-choice');
    expect(code(() => act(s, { t: 'choose', id, uids: options.map((o) => o.uid) }))).toBe('bad-choice');
    const painted = act(s, { t: 'choose', id, uids: [options[0]!.uid] });
    expect(me(painted).deck.find((c) => c.uid === options[0]!.uid)!.up).toBe(true);
    expect(me(painted).pending).toBeUndefined();
    // Ne rien choisir annule : une autre action reste possible.
    const undone = act(s, { t: 'choose', id, uids: [] });
    expect(me(act(undone, { t: 'rest', option: 'scavenge' })).scrap).toBe(139);
  });
  it('suit les artefacts', () => {
    const s = give(resting(), relic('t-repos', { mods: { restHealPct: 20 } }));
    expect(me(act(s, { t: 'rest', option: 'repair' })).hp).toBe(10 + Math.floor(me(s).maxHp * 0.5));
    const t = give(resting(), relic('t-sans', { mods: { noRestHeal: 1 } }));
    expect(code(() => act(t, { t: 'rest', option: 'repair' }))).toBe('bad-request');
    expect(legalActions(t, 'j1')).not.toContainEqual({ t: 'rest', option: 'repair' });
  });
});

describe('événements', () => {
  it('oblige à choisir avant de continuer et n\'accepte qu\'une option ouverte', () => {
    undo = registerForTest({ events: [event([], { if: { k: 'scrap', gte: 1000 } })] });
    const s = tweak(enter(start(), 'event'), (c) => { c.players[0]!.event = { id: 'test-event' }; });
    expect(code(() => act(s, { t: 'continue' }))).toBe('pending-choice');
    expect(code(() => act(s, { t: 'event', option: 0 }))).toBe('bad-choice');
    const t = act(s, { t: 'event', option: 1 });
    expect(me(t).event).toMatchObject({ chosen: 1, outcome: L('parti') });
    expect(code(() => act(t, { t: 'event', option: 1 }))).toBe('already-done');
    expect(act(t, { t: 'continue' }).phase).toBe('map');
  });
  it('applique ferraille, PV et PV max', () => {
    const s = tweak(start(), (c) => { c.players[0]!.hp = 20; });
    expect(me(runEvent([{ op: 'scrap', n: 30 }], s)).scrap).toBe(129);
    expect(me(runEvent([{ op: 'scrap', n: -500 }], s)).scrap).toBe(0);
    expect(me(runEvent([{ op: 'heal', n: 5 }], s)).hp).toBe(25);
    expect(me(runEvent([{ op: 'heal', pct: 100 }], s)).hp).toBe(me(s).maxHp);
    expect(me(runEvent([{ op: 'hurt', n: 7 }], s)).hp).toBe(13);
    expect(me(runEvent([{ op: 'hurt', pct: 100 }], s)).hp).toBe(1); // jamais sous 1 PV hors combat
    expect(me(runEvent([{ op: 'maxHp', n: 6 }], s))).toMatchObject({ hp: 26, maxHp: me(s).maxHp + 6 });
    expect(me(runEvent([{ op: 'maxHp', n: -6 }], start()))).toMatchObject({ hp: me(s).maxHp - 6, maxHp: me(s).maxHp - 6 });
  });
  it('enchaîne les effets après un choix dans le deck', () => {
    const s = runEvent([{ op: 'deck', action: 'remove', n: 2 }, { op: 'scrap', n: 10 }, { op: 'deck', action: 'duplicate', n: 1 }, { op: 'scrap', n: 1 }]);
    const n = me(s).deck.length;
    expect(me(s).scrap).toBe(99);
    const first = me(s).pending!;
    expect(first).toMatchObject({ kind: 'deck', action: 'remove', min: 2, max: 2 });
    const t = act(s, { t: 'choose', id: first.id, uids: first.options.slice(0, 2).map((o) => o.uid) });
    expect(me(t)).toMatchObject({ scrap: 109, pending: { action: 'duplicate' } });
    expect(me(t).deck).toHaveLength(n - 2);
    const second = me(t).pending!;
    const u = act(t, { t: 'choose', id: second.id, uids: [second.options[0]!.uid] });
    expect(me(u).scrap).toBe(110);
    expect(me(u).deck).toHaveLength(n - 1);
    expect(new Set(me(u).deck.map((c) => c.uid)).size).toBe(n - 1);
  });
  it('transforme, peint et retire au hasard', () => {
    const before = start();
    const t = runEvent([{ op: 'deck', action: 'transform', n: 1, random: true }]);
    const added = me(t).deck.filter((c) => !me(before).deck.some((o) => o.uid === c.uid));
    expect(added).toHaveLength(1);
    expect(CARDS[added[0]!.id]!.pool).toBe('billard');
    expect(['common', 'uncommon', 'rare']).toContain(CARDS[added[0]!.id]!.rarity);
    expect(me(runEvent([{ op: 'deck', action: 'upgrade', n: 2, random: true }])).deck.filter((c) => c.up)).toHaveLength(2);
    expect(me(runEvent([{ op: 'deck', action: 'remove', n: 1, random: true }])).deck).toHaveLength(me(before).deck.length - 1);
  });
  it('propose des cartes, qu\'on peut refuser', () => {
    const s = runEvent([{ op: 'cardReward', pool: 'neutral', rarity: 'rare', upgraded: true }, { op: 'scrap', n: 1 }]);
    const { id, options, kind } = me(s).pending!;
    expect(kind).toBe('cardReward');
    expect(options.map((o) => [CARDS[o.id]!.pool, CARDS[o.id]!.rarity, o.up])).toEqual(Array(3).fill(['neutral', 'rare', true]));
    expect(me(act(s, { t: 'choose', id, uids: [options[1]!.uid] })).deck.at(-1)).toEqual(options[1]);
    const no = act(s, { t: 'choose', id, uids: [] });
    expect(me(no).deck).toHaveLength(me(start()).deck.length);
    expect(me(no).scrap).toBe(100);
  });
  it('raconte l\'issue d\'un tirage', () => {
    const fx = (pct: number): RunEffect[] => [{ op: 'chance', pct, then: [{ op: 'scrap', n: 50 }], else: [{ op: 'hurt', n: 5 }], thenText: L('gagné'), elseText: L('perdu') }];
    expect(me(runEvent(fx(100)))).toMatchObject({ scrap: 149, event: { outcome: L('gagné') } });
    const lost = me(runEvent(fx(0)));
    expect(lost).toMatchObject({ scrap: 99, hp: lost.maxHp - 5, event: { outcome: L('perdu') } });
  });
  it('un ravitaillement gagné les mains pleines attend dans le butin de la salle, puis se perd en le disant', () => {
    const full = tweak(start(), (c) => { c.players[0]!.potions = ['potion-cafe-froid', 'potion-pansement', null]; });
    const s = runEvent([{ op: 'scrap', n: -40 }, { op: 'potion' }, { op: 'potion', id: 'potion-colle-rapide' }], full);
    expect(me(s).potions.every(Boolean)).toBe(true); // le premier a trouvé sa place
    expect(me(s).rewards).toEqual([{ kind: 'potion', ids: ['potion-colle-rapide'] }]);
    expect(code(() => act(s, { t: 'takeReward', index: 0 }))).toBe('bad-request');
    expect(legalActions(s, 'j1')).not.toContainEqual({ t: 'takeReward', index: 0 });
    // Une place libérée : il se prend comme un butin ordinaire.
    const taken = act(act(s, { t: 'tossPotion', slot: 0 }), { t: 'takeReward', index: 0 });
    expect(me(taken).potions[0]).toBe('potion-colle-rapide');
    expect(applyAction(taken, 'j1', { t: 'continue' }).events).toEqual([]);
    // Parti sans faire de place : il est perdu, et un événement le dit.
    const left = applyAction(s, 'j1', { t: 'continue' });
    expect(left.events).toEqual([{ e: 'potionLost', player: 'j1', id: 'potion-colle-rapide' }]);
    expect(me(left.state).rewards).toBeUndefined();
    // Perdre l'artefact qui offrait un emplacement plein ne détruit pas non plus son contenu en silence.
    const caseId = 'relic-valise-en-mousse';
    const packed = tweak(start(), (c) => { c.players[0]!.relics.push({ id: caseId }); c.players[0]!.potions = Array(4).fill('potion-cafe-froid') as string[]; });
    const robbed = runEvent([{ op: 'loseRelic' }], packed);
    expect(me(robbed).potions).toHaveLength(3);
    expect(me(robbed).rewards).toEqual([{ kind: 'potion', ids: ['potion-cafe-froid'] }]);
  });
  it('un artefact qui contient un ravitaillement le laisse aussi dans la salle si la place manque', () => {
    undo = registerForTest({ relics: [relic('t-trousse', { onPickup: [{ op: 'potion', id: 'potion-cafe-froid' }] })] });
    const loot = tweak(act(enter(start(), 'elite'), { t: 'ready', on: true }), (c) => {
      c.players[0]!.potions = Array(3).fill('potion-pansement') as string[];
      c.players[0]!.rewards = [{ kind: 'relic', ids: ['t-trousse'] }];
    });
    expect(me(act(loot, { t: 'takeReward', index: 0 })).rewards).toEqual([{ kind: 'relic', ids: ['t-trousse'], taken: true }, { kind: 'potion', ids: ['potion-cafe-froid'] }]);
    const shop = tweak(enter(start(), 'shop'), (c) => {
      c.players[0]!.potions = Array(3).fill('potion-pansement') as string[];
      c.players[0]!.shop = [{ kind: 'relic', id: 't-trousse', price: 1 }];
    });
    expect(me(act(shop, { t: 'buy', index: 0 })).rewards).toEqual([{ kind: 'potion', ids: ['potion-cafe-froid'] }]);
  });
  it('donne et retire artefacts et ravitaillements', () => {
    const s = runEvent([{ op: 'relic' }, { op: 'relic', rarity: 'rare' }, { op: 'potion' }]);
    expect(me(s).relics).toHaveLength(3);
    expect(RELICS[me(s).relics[2]!.id]!.rarity).toBe('rare');
    expect(me(s).potions.filter(Boolean).length).toBeGreaterThanOrEqual(1);
    const t = runEvent([{ op: 'loseRelic' }, { op: 'loseRelic' }]);
    expect(me(t).relics.map((r) => r.id)).toEqual([TANKS.billard.relic]);
  });
});

describe('artefacts hors combat', () => {
  it('interrompt le butin quand un artefact demande un choix', () => {
    undo = registerForTest({ relics: [relic('t-peinture', { onPickup: [{ op: 'deck', action: 'upgrade', n: 2 }, { op: 'maxHp', n: 5 }] })] });
    let s = tweak(act(enter(start(), 'elite'), { t: 'ready', on: true }), (c) => { c.players[0]!.rewards = [{ kind: 'relic', ids: ['t-peinture'] }]; });
    s = act(s, { t: 'takeReward', index: 0 });
    const { id, options } = me(s).pending!;
    expect(code(() => act(s, { t: 'continue' }))).toBe('pending-choice');
    s = act(s, { t: 'choose', id, uids: options.slice(0, 2).map((o) => o.uid) });
    expect(me(s).maxHp).toBe(TANKS.billard.maxHp + 5);
    expect(me(s).deck.filter((c) => c.up)).toHaveLength(2);
  });
  it('modifie ferraille, cartes proposées, soin de fin de combat et emplacements', () => {
    let s = give(start(), relic('t-mods', { mods: { scrapPct: 50, rewardCards: 1, combatHeal: 6 } }));
    s = tweak(enter(s, 'combat'), (c) => { c.combat!.players[0]!.unit.hp = 20; });
    s = act(s, { t: 'ready', on: true });
    expect(me(s).hp).toBe(26);
    expect(me(s).rewards!.find((r) => r.kind === 'card')!.ids).toHaveLength(4);
    const n = me(s).rewards![0]!.n!;
    expect(me(act(s, { t: 'takeReward', index: 0 })).scrap).toBe(99 + Math.floor(n * 1.5));

    const poor = act(enter(give(start(), relic('t-pauvre', { mods: { noScrap: 1 } })), 'combat'), { t: 'ready', on: true });
    expect(me(poor).rewards!.some((r) => r.kind === 'scrap')).toBe(false);

    undo();
    undo = registerForTest({ relics: [relic('t-caisse', { mods: { potionSlots: 2 } })], events: [event([{ op: 'relic', id: 't-caisse' }])] });
    const box = act(tweak(enter(start(), 'event'), (c) => { c.players[0]!.event = { id: 'test-event' }; }), { t: 'event', option: 0 });
    expect(me(box).potions).toEqual([null, null, null, null, null]);
  });
});

describe('absents et abandons', () => {
  it('forceReady débloque chaque genre de salle', () => {
    for (const kind of ['combat', 'elite', 'shop', 'rest', 'event', 'treasure'] as const) {
      let s = enter(start(2, 0, `absent-${kind}`), kind);
      if (s.phase === 'combat') s = freeze(forceReady(s, 'j2').state);
      s = freeze(forceReady(s, 'j2').state);
      expect(me(s, 'j2').done, kind).toBe(true);
      s = freeze(forceReady(s, 'j1').state);
      expect(s.phase, kind).toBe('map');
      const voted = forceReady(s, 'j2').state;
      expect(me(voted, 'j2').vote).toBeDefined();
    }
  });
  it('choisit pour un absent la première option sans contrepartie, ou aucune', () => {
    const pass = (options: RunEffect[][]): PlayerRun => {
      undo();
      undo = registerForTest({ events: [{ ...event([]), options: options.map((effects) => ({ label: L('x'), effects, result: L('y') })) }] });
      const s = tweak(enter(start(2), 'event'), (c) => { for (const p of c.players) p.event = { id: 'test-event' }; });
      return me(forceReady(s, 'j2').state, 'j2');
    };
    const rust: RunEffect = { op: 'gainCard', id: 'malus-rouille' };
    expect(pass([[{ op: 'scrap', n: 99 }, rust], [{ op: 'hurt', n: 1 }], [{ op: 'heal', n: 5 }], [{ op: 'scrap', n: 5 }]])).toMatchObject({ event: { chosen: 2 }, done: true, scrap: 99 });
    // Un tirage qui peut mal tourner, un choix dans le deck fait au hasard : pas en son absence.
    const none = pass([[{ op: 'chance', pct: 99, then: [{ op: 'scrap', n: 50 }], else: [rust] }], [{ op: 'deck', action: 'remove', n: 1 }], [{ op: 'loseRelic' }, { op: 'relic' }], [{ op: 'maxHp', n: -1 }]]);
    expect(none.event).toEqual({ id: 'test-event' });
    expect(none.done).toBe(true);
    expect(none.deck).toHaveLength(10);
  });
  it('ramasse le butin sans choix d\'un absent', () => {
    const s = enter(start(2), 'treasure');
    const t = forceReady(s, 'j2').state;
    expect(me(t, 'j2').relics.length).toBe(2);
    expect(me(t, 'j2').scrap).toBeGreaterThan(99);
  });
  it('un départ ne bloque ni le vote, ni la salle, ni le combat', () => {
    const s = start(3);
    const node = reachable(s.map, null)[0]!.id;
    const waiting = act(act(s, { t: 'vote', node }, 'j1'), { t: 'vote', node }, 'j2');
    const gone = removePlayer(waiting, 'j3').state;
    expect(gone.phase).toBe('combat');
    expect(gone.players.map((p) => p.id)).toEqual(['j1', 'j2']);
    expect(gone.relicPool).toHaveLength(2);

    let room = enter(start(2), 'shop');
    room = act(room, { t: 'continue' }, 'j1');
    expect(removePlayer(room, 'j2').state.phase).toBe('map');

    const fight = act(enter(start(2), 'combat'), { t: 'stance', is: 'face' }, 'j1');
    expect(removePlayer(fight, 'j2').state.phase).toBe('defeat'); // seul un tank détruit reste
  });
  it('le départ du dernier joueur termine la partie sans l\'effacer', () => {
    const { state, events } = removePlayer(start(), 'j1');
    expect(state.phase).toBe('defeat');
    expect(state.players).toHaveLength(1);
    expect(events).toEqual([{ e: 'runEnd', won: false }]);
  });
  it('garde les tirages des joueurs restants après un départ', () => {
    const s = enter(start(3), 'combat');
    const won = (t: RunState): RunState => applyAction(t, t.players[0]!.id, { t: 'ready', on: true }).state;
    const full = won(s);
    const less = won(removePlayer(s, 'j1').state);
    expect(me(less, 'j2').rewards).toEqual(me(full, 'j2').rewards);
    expect(me(less, 'j3').rewards).toEqual(me(full, 'j3').rewards);
  });
});

describe('partie complète avec combats simulés', () => {
  /** Joue des actions au hasard (déterministe) jusqu'à la fin. */
  function random(n: number, seed: number): { state: RunState; log: string } {
    let x = seed + 1;
    const rand = (k: number): number => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return Math.floor((x / 2 ** 32) * k); };
    let s = start(n, seed % 11, `hasard-${seed}`);
    let log = '';
    for (let step = 0; s.phase !== 'victory' && s.phase !== 'defeat'; step++) {
      if (step > 5000) throw new Error(`partie sans fin (${s.phase}, acte ${s.act}, salle ${s.floor})`);
      const moves = s.players.map((p) => ({ id: p.id, actions: legalActions(s, p.id).filter((a) => a.t !== 'tossPotion') })).filter((m) => m.actions.length);
      expect(moves.length, `personne ne peut jouer en ${s.phase}`).toBeGreaterThan(0);
      const { id, actions } = moves[rand(moves.length)]!;
      const r = applyAction(s, id, actions[rand(actions.length)]!);
      log += JSON.stringify(r.events);
      // Aller-retour JSON : rien d'indéfini, de fonctionnel ou de partagé dans l'état.
      expect(JSON.parse(JSON.stringify(r.state))).toStrictEqual(r.state);
      s = freeze(r.state);
    }
    return { state: s, log };
  }
  it.each([1, 2, 3, 4])('va jusqu\'à la victoire à %i', (n) => {
    for (let seed = 0; seed < 4; seed++) {
      const { state } = random(n, seed);
      expect(state).toMatchObject({ phase: 'victory', act: 3, floor: 16, totalFloors: 48 });
      expect(state.players.every((p) => p.stats.bosses === 3 && p.hp >= 1)).toBe(true);
    }
  });
  it('est déterministe', () => {
    expect(random(2, 5)).toEqual(random(2, 5));
  });
});
