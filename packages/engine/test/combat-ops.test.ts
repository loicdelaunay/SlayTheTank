/** Chaque op, compteur, condition et limite de hook. */
import { describe, expect, it } from 'vitest';
import type { Cond, Counter, Effect, Trigger, Val } from '../src/types.ts';
import {
  act, card, code, endTurn, enemy, events, fight, foe, force, gunner, leave, mate, mods, move, pick, play, potion, power, relic, seat, segments, shotCard, tweak,
} from './combat-lab.ts';

const blank = card([]);
const D = ['demonteur'] as ['demonteur'];
/** Joue une carte d'effets et renvoie le résultat. */
const cast = (effects: Effect[], prep: Parameters<typeof tweak>[1] = () => {}, o: Parameters<typeof fight>[0] = {}, target?: string) => {
  const id = card(effects, { target: target ? 'enemy' : 'none', innate: true });
  return play(tweak(fight({ tanks: D, ...o, deck: [id, ...(o.deck ?? [])] }), prep), id, target);
};

describe('jouer une carte', () => {
  it('coûte son énergie, rejoint la défausse ; refus sans énergie, injouable, hors main', () => {
    const two = card([], { cost: 2 });
    const no = card([], { cost: 'unplayable' });
    const l = play(fight({ deck: [two, two, no] }), two);
    expect(seat(l)).toMatchObject({ energy: 1 });
    expect(seat(l).discard.map((c) => c.id)).toEqual([two]);
    expect(code(() => play(l, two))).toBe('no-energy');
    expect(code(() => play(l, no))).toBe('unplayable');
    expect(code(() => act(l, { t: 'vote', node: 'x' }))).toBe('bad-phase');
    expect(code(() => act(l, { t: 'ready', on: true }, 'inconnu'))).toBe('unknown-player');
  });
  it('Épuise, Système (disparaît), Panne', () => {
    const burn = card([], { exhaust: true });
    const sys = card([], { type: 'system' });
    let l = fight({ deck: [burn, sys] });
    l = play(play(l, burn), sys);
    expect(seat(l)).toMatchObject({ hand: [], discard: [] });
    expect(seat(l).exhaust.map((c) => c.id)).toEqual([burn]);
  });
  it('coût X : dépense tout, x = énergie ; rendue gratuite, elle compte sans dépenser', () => {
    const x = card([{ op: 'plating', n: { base: 1, per: 2, of: 'x' }, to: 'self' }], { cost: 'X' });
    const l = play(fight({ deck: [x] }), x);
    expect(seat(l)).toMatchObject({ energy: 0, unit: { plating: 7 } });
    const free = play(tweak(fight({ deck: [x] }), (s) => { s.combat!.players[0]!.hand[0]!.costThisTurn = 0; }), x);
    expect(seat(free)).toMatchObject({ energy: 3, unit: { plating: 7 } });
  });
  it('cible unique déduite ; carte d’allié : un autre joueur, soi-même en solo', () => {
    const gift = card([{ op: 'plating', n: 5, to: 'target' }], { target: 'ally' });
    expect(seat(play(fight({ deck: [gift] }), gift)).unit.plating).toBe(5);
    const duo = fight({ tanks: ['demonteur', 'demonteur'], deck: [gift] });
    expect(code(() => play(duo, gift, 'p:j1'))).toBe('bad-target');
    expect(seat(play(duo, gift, 'p:j2'), 'j2').unit.plating).toBe(5);
    const all = card([], { target: 'enemy' });
    expect(code(() => play(fight({ deck: [all], enemies: [foe(), foe()] }), all))).toBe('bad-target');
  });
  it('100 cartes par tour au plus', () => {
    const l = tweak(fight({ deck: [blank] }), (s) => { s.combat!.players[0]!.counters.cardsThisTurn = 100; });
    expect(code(() => play(l, blank))).toBe('unplayable');
  });
  it('un amélioré remplace les champs de `up`', () => {
    const id = card([{ op: 'plating', n: 5, to: 'self' }], { cost: 1, up: { cost: 0, effects: [{ op: 'plating', n: 8, to: 'self' }] } });
    const l = play(fight({ deck: [`${id}+`] }), id);
    expect(seat(l)).toMatchObject({ energy: 3, unit: { plating: 8 } });
  });
});

describe('ops', () => {
  it('damage passe par le Renfort, pure l’ignore ; l’événement dit la source', () => {
    const l = cast([{ op: 'damage', n: 6, to: 'target' }, { op: 'damage', n: 6, to: 'target', pure: true }, { op: 'damage', n: 2, to: 'self' }], () => {}, { enemies: [foe({ startPlating: 4 })] }, 'e:1');
    expect(enemy(l)).toMatchObject({ hp: 92, plating: 0 });
    expect(events(l, 'damage').map(({ n, absorbed, source }) => [n, absorbed, source])).toEqual([[2, 4, 'direct'], [6, 0, 'direct'], [2, 0, 'self']]);
    expect(mate(l).stats).toMatchObject({ dmgDealt: 8, dmgTaken: 2 });
  });
  it('plating négatif retire du Renfort, jamais sous 0', () => {
    expect(seat(cast([{ op: 'plating', n: 5, to: 'self' }, { op: 'plating', n: -9, to: 'self' }])).unit.plating).toBe(0);
  });
  it('tear et armor négatif : compteurs, statistiques, déclencheur tear avec x', () => {
    const magnet = relic({ hooks: [{ on: 'tear', do: [{ op: 'plating', n: { per: 0.1, of: 'x' }, to: 'self' }] }] });
    const l = cast([{ op: 'tear', n: 60, to: 'target' }, { op: 'armor', n: -180, to: 'target', dur: 'combat' }], () => {}, { enemies: [foe({ armor: 100 })], relics: [magnet] }, 'e:1');
    expect(enemy(l).armor).toBe(0);
    expect(events(l, 'armor').map((e) => [e.n, e.reason])).toEqual([[-60, 'tear'], [-40, 'tear']]);
    expect(seat(l)).toMatchObject({ parts: 5, unit: { plating: 10 }, counters: { tornThisTurn: 100, tornThisCombat: 100 } });
    expect(mate(l).stats.torn).toBe(100);
  });
  it('retirer son propre blindage n’est pas un arrachage', () => {
    const l = cast([{ op: 'armor', n: -40, to: 'self', dur: 'combat' }]);
    expect(seat(l)).toMatchObject({ parts: 0, unit: { armor: 80 } });
    expect(events(l, 'armor')).toEqual([{ e: 'armor', unit: 'p:j1', n: -40, reason: 'effect' }]);
  });
  it('heal plafonné, loseHp hors Renfort, energy bornée à 0', () => {
    const l = cast([{ op: 'heal', n: 50, to: 'self' }, { op: 'loseHp', n: 4, to: 'self' }, { op: 'energy', n: -9 }], (s) => { Object.assign(s.combat!.players[0]!.unit, { hp: 60, plating: 9 }); });
    expect(seat(l)).toMatchObject({ energy: 0, unit: { hp: 70, plating: 9 } });
    expect(events(l, 'heal')[0]!.n).toBe(14);
  });
  it('draw : remélange la défausse, s’arrête à 10 cartes ou piles vides ; négatif : au tour suivant', () => {
    const l = cast([{ op: 'draw', n: 8 }], () => {}, { deck: Array(6).fill(blank) });
    expect(seat(l).hand).toHaveLength(6);
    const m = cast([{ op: 'draw', n: -2 }], () => {}, { deck: Array(12).fill(blank) });
    expect(seat(m).hand).toHaveLength(4);
    expect(seat(endTurn(m)).hand).toHaveLength(3);
    expect(seat(endTurn(endTurn(m))).hand).toHaveLength(5);
  });
  it('hook « remélange » : une fois par remélange', () => {
    const page = relic({ hooks: [{ on: 'shuffled', do: [{ op: 'draw', n: 2 }] }] });
    const l = endTurn(fight({ deck: Array(8).fill(blank), relics: [page] }));
    expect(seat(l).hand).toHaveLength(7);
    expect(events(l, 'relicTrigger')).toHaveLength(1);
  });
  it('spendParts, spendAllParts et parts', () => {
    const l = cast([
      { op: 'parts', n: 5 },
      { op: 'spendParts', n: 3, then: [{ op: 'plating', n: 1, to: 'self' }], else: [{ op: 'plating', n: 50, to: 'self' }] },
      { op: 'spendParts', n: 3, then: [{ op: 'plating', n: 50, to: 'self' }], else: [{ op: 'plating', n: 2, to: 'self' }] },
      { op: 'spendAllParts', then: [{ op: 'plating', n: { per: 10, of: 'x' }, to: 'self' }] },
    ]);
    expect(seat(l)).toMatchObject({ parts: 0, unit: { plating: 23 } });
    expect(events(l, 'parts').map((e) => e.n)).toEqual([5, -3, -2]);
  });
  it('addCard : main pleine → défausse, pioche → position tirée, upgraded', () => {
    const extra = card([], { up: { cost: 0 } });
    const l = cast([
      { op: 'addCard', card: extra, n: 12, where: 'hand' }, { op: 'addCard', card: extra, where: 'draw', upgraded: true }, { op: 'addCard', card: extra, n: 2, where: 'discard' },
    ]);
    expect(seat(l).hand).toHaveLength(10);
    expect(seat(l).draw).toMatchObject([{ id: extra, up: true }]);
    expect(events(l, 'cardAdded').map((e) => e.where)).toEqual([...Array(10).fill('hand'), 'discard', 'discard', 'draw', 'discard', 'discard']);
    const uids = [seat(l).hand, seat(l).draw, seat(l).discard].flat().map((c) => c.uid);
    expect(new Set(uids).size).toBe(uids.length);
  });
  it('un ennemi ajoute des pannes : target ou foes', () => {
    const l = endTurn(fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ moves: [move('dirt', [{ op: 'addCard', card: blank, n: 2, where: 'discard', to: 'foes' }])] })] }));
    expect(l.s.combat!.players.map((p) => p.discard.length + p.hand.length)).toEqual([2, 2]);
  });
  it('mod s’additionne et dure le combat ; armor s’applique aussitôt', () => {
    const l = cast([mods({ draw: 1, energy: 1, armor: 40 }), mods({ draw: 1, retainHand: 1 })], () => {}, { deck: Array(20).fill(blank) });
    expect(seat(l).mods).toEqual({ draw: 2, energy: 1, armor: 40, retainHand: 1 });
    expect(seat(l).unit.armor).toBe(160);
    expect(seat(endTurn(l))).toMatchObject({ energy: 4 });
  });
  it('repeat, if/else et borne de sécurité', () => {
    const l = cast([
      { op: 'repeat', n: 3, do: [{ op: 'plating', n: 2, to: 'self' }] },
      { op: 'if', c: { k: 'counter', of: 'plating', gte: 6 }, then: [{ op: 'heal', n: 1, to: 'self' }], else: [{ op: 'loseHp', n: 9, to: 'self' }] },
      { op: 'repeat', n: 9999, do: [{ op: 'status', id: 'puissance', n: 1, to: 'self' }] },
    ]);
    expect(seat(l).unit).toMatchObject({ hp: 74, plating: 6, statuses: { puissance: 50 } });
  });
  it('summon et escape n’ont pas d’effet pour un joueur', () => {
    const l = cast([{ op: 'summon', enemy: foe() }, { op: 'escape' }]);
    expect(l.s.combat!.enemies).toHaveLength(1);
    expect(seat(l).unit.alive).toBe(true);
  });
  it('`if` sur la cible : un ennemi qui vise deux joueurs les juge séparément', () => {
    const cruel = foe({ moves: [move('bite', [{ op: 'if', c: { k: 'counter', of: 'targetArmor', lte: 3 }, then: [{ op: 'damage', n: 10, to: 'target' }] }])] });
    const l = tweak(fight({ tanks: ['demonteur', 'demonteur', 'demonteur'], enemies: [cruel] }), (s) => {
      s.combat!.enemies[0]!.targets = ['j1', 'j2'];
      s.combat!.players[1]!.unit.armor = 2;
    });
    expect(endTurn(l).s.combat!.players.map((p) => 74 - p.unit.hp)).toEqual([0, 15, 0]); // 10 × 1,5
  });
});

describe('valeurs, compteurs et conditions', () => {
  const read = (n: Val, prep: Parameters<typeof tweak>[1] = () => {}, o: Parameters<typeof fight>[0] = {}): number =>
    seat(cast([{ op: 'plating', n, to: 'self' }], prep, o, 'e:1')).unit.plating;

  it('base + per × compteur, arrondi en dessous, jamais négatif, plafonné', () => {
    expect(read({ base: 1, per: 0.5, of: 'hp' })).toBe(38);
    expect(read({ base: 1, per: -2, of: 'hp' })).toBe(0);
    expect(read({ per: 1, of: 'hp', max: 9 })).toBe(9);
  });
  it('chaque compteur', () => {
    const r = relic({});
    const setup: Parameters<typeof tweak>[1] = (s) => {
      const p = s.combat!.players[0]!;
      Object.assign(p.unit, { hp: 60, plating: 0, statuses: { puissance: 4 } });
      p.parts = 6;
      p.exhaust = [{ uid: 'z', id: blank, up: false }];
      p.discard = [{ uid: 'y', id: blank, up: false }, { uid: 'w', id: blank, up: false }];
      p.counters = { piercesThisTurn: 1, ricochetsThisTurn: 2, piercesThisCombat: 3, ricochetsThisCombat: 4, tornThisTurn: 5, tornThisCombat: 6, cardsThisTurn: 7 };
      Object.assign(s.combat!.enemies[0]!, { hp: 90, plating: 8, armor: 100, statuses: { fissure: 3 } });
    };
    const want: Partial<Record<Counter, number>> = {
      hand: 4, draw: 2, discard: 2, exhaust: 1, cardsThisTurn: 8, shotsThisTurn: 0, piercesThisTurn: 1, ricochetsThisTurn: 2, piercesThisCombat: 3,
      ricochetsThisCombat: 4, tornThisTurn: 5, tornThisCombat: 6, armor: 120, plating: 0, parts: 6, energy: 3, hp: 60, missingHp: 14, turn: 1, enemies: 2, allies: 0,
      relics: 1, x: 0, targetArmor: 100, targetPlating: 8, targetMissingHp: 10, 'self:puissance': 4, 'target:fissure': 3,
    };
    for (const [of, n] of Object.entries(want)) {
      const got = read({ per: 1, of: of as Counter }, setup, { enemies: [foe(), foe()], deck: Array(6).fill(blank), relics: [r] });
      expect([of, got]).toEqual([of, n]);
    }
  });
  it('chaque condition', () => {
    const yes = (c: Cond, prep: Parameters<typeof tweak>[1] = () => {}, o: Parameters<typeof fight>[0] = {}): boolean =>
      seat(cast([{ op: 'if', c, then: [{ op: 'plating', n: 1, to: 'self' }] }], prep, o, 'e:1')).unit.plating === 1;
    const attacker = { enemies: [gunner({})] };
    expect(yes({ k: 'targetIntent', is: 'attack' }, undefined, attacker)).toBe(true);
    expect(yes({ k: 'targetIntent', is: 'defend' }, undefined, attacker)).toBe(false);
    expect(yes({ k: 'solo' })).toBe(true);
    expect(yes({ k: 'cardType', is: 'maneuver' })).toBe(true);
    expect(yes({ k: 'cardCost', lte: 0 })).toBe(true);
    expect(yes({ k: 'cardCost', gte: 1 })).toBe(false);
    expect(yes({ k: 'targetTouchedByAlly' })).toBe(false);
    expect(yes({ k: 'targetTouchedByAlly' }, (s) => { s.combat!.enemies[0]!.touchedBy = ['autre']; })).toBe(true);
    expect(yes({ k: 'not', c: { k: 'solo' } })).toBe(false);
    expect(yes({ k: 'all', cs: [{ k: 'solo' }, { k: 'cardCost', gte: 1 }] })).toBe(false);
    expect(yes({ k: 'any', cs: [{ k: 'solo' }, { k: 'cardCost', gte: 1 }] })).toBe(true);
    expect(yes({ k: 'stance', is: 'mobile' })).toBe(false); // réservé au Rempart
    expect(yes({ k: 'stance', is: 'mobile' }, undefined, { tanks: ['rempart'] })).toBe(true);
    expect(yes({ k: 'lastShot', is: 'pierce' })).toBe(false);
  });
});

describe('hooks', () => {
  const gain: Effect[] = [{ op: 'plating', n: 1, to: 'self' }];

  it('every, perTurn, perCombat, onTurn ; le compte « every » et `used` se lisent sur l’artefact', () => {
    const third = relic({ hooks: [{ on: 'cardPlayed', every: 3, do: gain }] });
    let l = fight({ deck: Array(5).fill(blank), relics: [third] });
    for (let i = 0; i < 5; i++) l = play(l, blank);
    expect(seat(l).unit.plating).toBe(1);
    expect(mate(l).relics[0]!.count).toBe(2);

    const once = relic({ hooks: [{ on: 'cardPlayed', perCombat: 1, do: gain }] });
    const twice = relic({ hooks: [{ on: 'cardPlayed', perTurn: 2, do: gain }] });
    l = fight({ deck: Array(5).fill(blank), relics: [once, twice] });
    for (let i = 0; i < 4; i++) l = play(l, blank);
    expect(seat(l).unit.plating).toBe(3);
    expect(mate(l).relics.map((r) => r.used)).toEqual([true, undefined]);
    l = play(play(play(endTurn(l), blank), blank), blank);
    expect(seat(l).unit.plating).toBe(2);

    const second = relic({ hooks: [{ on: 'turnStart', onTurn: 2, do: gain }] });
    l = fight({ relics: [second] });
    expect(seat(l).unit.plating).toBe(0);
    l = endTurn(l);
    expect(seat(l).unit.plating).toBe(1);
    expect(seat(endTurn(l)).unit.plating).toBe(0);
  });
  it('un compte entamé reprend au combat suivant', () => {
    const third = relic({ hooks: [{ on: 'turnStart', every: 3, do: gain }] });
    const l = fight({ relics: [third] });
    expect(mate(l).relics[0]!.count).toBe(1);
    expect(mate(endTurn(l)).relics[0]!.count).toBe(2);
  });
  it('un pouvoir ne réagit pas à la carte qui l’installe', () => {
    const sys = card([power({ on: 'cardPlayed', do: gain })], { type: 'system' });
    const l = play(fight({ deck: [sys, blank] }), sys);
    expect(seat(l).unit.plating).toBe(0);
    expect(seat(play(l, blank)).unit.plating).toBe(1);
  });
  it('cardType et cardCost décrivent la carte qui déclenche', () => {
    const picky = relic({ hooks: [{ on: 'cardPlayed', if: { k: 'all', cs: [{ k: 'cardType', is: 'shot' }, { k: 'cardCost', gte: 1 }] }, do: gain }] });
    const shot = shotCard({ ammo: 'apcr', pen: 990 }, { cost: 1 });
    let l = fight({ deck: [shot, blank], relics: [picky] });
    l = play(l, blank);
    expect(seat(l).unit.plating).toBe(0);
    expect(seat(play(l, shot, 'e:1')).unit.plating).toBe(1);
  });
  it('les cartes en main réagissent, même pendant le tour ennemi', () => {
    const jam = card([], { cost: 'unplayable', type: 'malus', inHand: [{ on: 'cardPlayed', if: { k: 'cardType', is: 'maneuver' }, do: [{ op: 'loseHp', n: 1, to: 'self' }] }] });
    expect(seat(play(fight({ tanks: D, deck: [jam, blank] }), blank)).unit.hp).toBe(73);
    const brittle = card([], { cost: 'unplayable', retain: true, inHand: [{ on: 'pierced', perTurn: 3, do: [{ op: 'loseHp', n: 1, to: 'self' }] }] });
    expect(seat(endTurn(fight({ tanks: D, deck: [brittle], enemies: [gunner({ dmg: 2, hits: 5 })] }))).unit.hp).toBe(61);
  });
  it('chaque déclencheur se produit', () => {
    const seen = (on: Trigger, run: (id: string) => ReturnType<typeof fight>): boolean => {
      const id = relic({ hooks: [{ on, do: gain }] });
      return run(id).ev.some((e) => e.e === 'relicTrigger' && e.id === id);
    };
    const hit = shotCard({ dmg: 5, ammo: 'apcr', pen: 990 });
    const miss = shotCard({ mods: { force: 'ricochet' } });
    const burn = card([], { exhaust: true });
    const flask = potion([{ op: 'draw', n: 1 }]);
    const one = (id: string, more: Parameters<typeof fight>[0] = {}) => fight({ tanks: D, relics: [id], ...more });
    const cases: [Trigger, (id: string) => ReturnType<typeof fight>][] = [
      ['combatStart', (r) => one(r)], ['turnStart', (r) => one(r)], ['turnEnd', (r) => endTurn(one(r))],
      ['combatWon', (r) => play(one(r, { deck: [hit], enemies: [foe({ hp: [1, 1] })] }), hit, 'e:1')],
      ['cardPlayed', (r) => play(one(r, { deck: [blank] }), blank)],
      ['pierce', (r) => play(one(r, { deck: [hit] }), hit, 'e:1')],
      ['ricochet', (r) => play(one(r, { deck: [miss] }), miss, 'e:1')],
      ['pierced', (r) => endTurn(one(r, { enemies: [gunner({})] }))],
      ['deflect', (r) => endTurn(one(r, { enemies: [gunner({ pen: 0 })] }))],
      ['hpLost', (r) => endTurn(one(r, { enemies: [gunner({})] }))],
      ['kill', (r) => play(one(r, { deck: [hit], enemies: [foe({ hp: [1, 1] }), foe()] }), hit, 'e:1')],
      ['tear', (r) => play(one(r, { deck: [miss], enemies: [foe({ armor: 40 })] }), miss, 'e:1')],
      ['exhausted', (r) => play(one(r, { deck: [burn] }), burn)],
      ['shuffled', (r) => endTurn(one(r, { deck: [blank] }))],
      ['potionUsed', (r) => act(one(r, { potions: [flask] }), { t: 'potion', slot: 0 })],
    ];
    for (const [on, run] of cases) expect([on, seen(on, run)]).toEqual([on, true]);
    const plated = relic({ hooks: [{ on: 'platingGained', perTurn: 1, do: [{ op: 'draw', n: 1 }] }] });
    const plate = card(gain);
    expect(events(play(one(plated, { deck: [plate] }), plate), 'relicTrigger')).toHaveLength(1);
  });
  it('une boucle de déclencheurs s’arrête', () => {
    const loop = relic({ hooks: [{ on: 'platingGained', do: gain }, { on: 'platingGained', do: gain }] });
    const plate = card(gain);
    const l = play(fight({ deck: [plate], relics: [loop] }), plate);
    expect(seat(l).unit.plating).toBeGreaterThan(50);
    expect(seat(l).unit.plating).toBeLessThanOrEqual(501);
    const deep = relic({ hooks: [{ on: 'platingGained', do: gain }] });
    expect(seat(play(fight({ deck: [plate], relics: [deep] }), plate)).unit.plating).toBe(51); // 50 déclenchements imbriqués
  });
});

describe('ravitaillements', () => {
  it('potion : effet, emplacement vidé, cible vérifiée ; tossPotion à tout moment', () => {
    const acid = potion([{ op: 'tear', n: 60, to: 'target' }], 'enemy');
    const l = fight({ potions: [acid, acid], enemies: [foe({ armor: 100 }), foe()] });
    expect(code(() => act(l, { t: 'potion', slot: 0 }))).toBe('bad-target');
    expect(code(() => act(l, { t: 'potion', slot: 2, target: 'e:1' }))).toBe('bad-request');
    const m = act(l, { t: 'potion', slot: 0, target: 'e:1' });
    expect(enemy(m).armor).toBe(40);
    expect(mate(m).potions).toEqual([null, acid, null]);
    expect(events(m, 'potionUsed')).toEqual([{ e: 'potionUsed', player: 'j1', id: acid, target: 'e:1' }]);
    expect(mate(act(m, { t: 'tossPotion', slot: 1 })).potions).toEqual([null, null, null]);
    expect(code(() => act(m, { t: 'tossPotion', slot: 0 }))).toBe('bad-request');
  });
});

describe('choix de cartes', () => {
  const up = card([], { up: { cost: 0 } });
  const cards = [blank, up, card([], { cost: 2 }), card([], { cost: 1 })];
  const ask = (fx: Effect, extra: string[] = cards) => {
    const id = card([fx, { op: 'plating', n: 3, to: 'self' }], { exhaust: true });
    const l = play(fight({ tanks: D, deck: [id, ...extra] }), id);
    return { l, id };
  };

  it('suspend la suite, bloque les autres actions, puis reprend', () => {
    const { l, id } = ask({ op: 'handPick', action: 'discard', n: 1 });
    expect(mate(l).pending).toMatchObject({ kind: 'hand', action: 'discard', min: 1, max: 1 });
    expect(mate(l).pending!.options).toHaveLength(4);
    expect(seat(l).unit.plating).toBe(0);
    expect(seat(l).exhaust).toEqual([]);
    expect(code(() => play(l, blank))).toBe('pending-choice');
    expect(code(() => act(l, { t: 'ready', on: true }))).toBe('pending-choice');
    expect(code(() => pick(l, []))).toBe('bad-choice');
    expect(code(() => pick(l, ['nope']))).toBe('bad-choice');
    expect(code(() => act(l, { t: 'choose', id: 'vieux', uids: [] }))).toBe('bad-choice');
    const m = pick(l, 0);
    expect(mate(m).pending).toBeUndefined();
    expect(seat(m)).toMatchObject({ unit: { plating: 3 } });
    expect(seat(m).hand).toHaveLength(3);
    expect(seat(m).discard).toHaveLength(1);
    expect(seat(m).exhaust.map((c) => c.id)).toEqual([id]);
  });
  it('chaque action de handPick', () => {
    const go = (action: Extract<Effect, { op: 'handPick' }>['action'], wanted: string) => {
      const { l } = ask({ op: 'handPick', action, n: 1 });
      const options = mate(l).pending?.options;
      return options ? pick(l, [options.find((o) => o.id === wanted)!.uid]) : l;
    };
    expect(seat(go('exhaust', blank)).exhaust).toHaveLength(2);
    expect(seat(go('upgrade', up)).hand.find((c) => c.id === up)!.up).toBe(true); // une seule améliorable : sans question
    expect(seat(go('toDrawTop', blank)).draw.at(-1)!.id).toBe(blank);
    expect(seat(go('copy', blank)).hand.filter((c) => c.id === blank)).toHaveLength(2);
    expect(seat(go('free', cards[2]!)).hand.find((c) => c.id === cards[2])!.costThisTurn).toBe(0);
    const kept = go('retain', blank);
    expect(seat(kept).hand.find((c) => c.id === blank)!.retainOnce).toBe(true);
    const next = endTurn(kept);
    expect(seat(next).hand[0]).toEqual({ uid: seat(next).hand[0]!.uid, id: blank, up: false });
  });
  it('sans décision à prendre, rien ne s’ouvre : pas de carte, tout le monde pris, ou au hasard', () => {
    expect(mate(ask({ op: 'handPick', action: 'discard', n: 1 }, []).l).pending).toBeUndefined();
    const all = ask({ op: 'handPick', action: 'exhaust', n: 9 }).l;
    expect(seat(all).exhaust).toHaveLength(5);
    const random = ask({ op: 'handPick', action: 'discard', n: 2, random: true }).l;
    expect(seat(random).discard).toHaveLength(2);
    expect(seat(random).unit.plating).toBe(3);
  });
  it('pilePick prend dans une pile, filtre par type, et trie la pioche', () => {
    const shot = shotCard({});
    const id = card([{ op: 'pilePick', from: 'draw', n: 1, type: 'shot' }], { innate: true });
    const l = play(fight({ deck: [id, ...Array(8).fill(blank), shot, shot, shot, shot, shot, shot] }), id);
    const { pending } = mate(l);
    expect(pending).toMatchObject({ kind: 'pile', action: 'take', from: 'draw' });
    expect(pending!.options.every((o) => o.id === shot)).toBe(true);
    const m = pick(l, 0);
    expect(seat(m).hand.map((c) => c.uid)).toContain(pending!.options[0]!.uid);
    expect(seat(m).draw).toHaveLength(seat(l).draw.length - 1);
  });
  it('discover propose 3 cartes différentes du paquet, gratuites ce tour si free', () => {
    const { l } = ask({ op: 'discover', pool: 'token', free: true });
    expect(new Set(mate(l).pending!.options.map((o) => o.id)).size).toBe(3);
    const m = pick(l, 1);
    expect(seat(m).hand.at(-1)).toMatchObject({ id: mate(l).pending!.options[1]!.id, costThisTurn: 0 });
    expect(seat(endTurn(m)).hand.every((c) => c.costThisTurn === undefined)).toBe(true);
  });
  it('deux choix à la suite, au milieu d’un repeat et d’un if', () => {
    const id = card([
      { op: 'repeat', n: 2, do: [{ op: 'if', c: { k: 'solo' }, then: [{ op: 'handPick', action: 'exhaust', n: 1 }, { op: 'energy', n: 1 }] }] },
      { op: 'plating', n: 4, to: 'self' },
    ]);
    let l = play(fight({ deck: [id, blank, blank, blank, blank] }), id);
    l = pick(l, 0);
    expect(seat(l).energy).toBe(4);
    expect(mate(l).pending).toBeDefined();
    l = pick(l, 0);
    expect(seat(l)).toMatchObject({ energy: 5, unit: { plating: 4 } });
  });
  it('un choix en fin de tour suspend le tour de tous ; un choix en début de tour ne bloque que soi', () => {
    const late = relic({ hooks: [{ on: 'turnEnd', do: [{ op: 'handPick', action: 'retain', n: 1 }] }] });
    const ready = (l: ReturnType<typeof fight>) => act(act(l, { t: 'ready', on: true }), { t: 'ready', on: true }, 'j2');
    const l = ready(fight({ tanks: ['demonteur', 'demonteur'], relics: [late], deck: Array(9).fill(blank) }));
    expect(l.s.combat!.turn).toBe(1);
    expect(code(() => act(l, { t: 'ready', on: false }, 'j2'))).toBe('not-your-turn');
    expect(pick(l, 0).s.combat!.turn).toBe(2);
    expect(seat(pick(l, 0)).hand).toHaveLength(6);
    expect(force(l).s.combat!.turn).toBe(2);
    expect(leave(l, 'j1').s.combat!.turn).toBe(2);

    const early = relic({ hooks: [{ on: 'turnStart', do: [{ op: 'handPick', action: 'discard', n: 1 }] }] });
    const m = fight({ tanks: ['demonteur', 'demonteur'], relics: [early], deck: Array(9).fill(blank) });
    expect(play(m, blank, undefined, 'j2').s.combat!.turn).toBe(1);
    const n = act(m, { t: 'ready', on: true }, 'j2');
    expect(act(pick(n, 0), { t: 'ready', on: true }).s.combat!.turn).toBe(2);
    expect(force(n).s.combat!.turn).toBe(2);
  });
  it('un tir suspendu entre deux obus reprend au bon endroit', () => {
    const id = card([{ op: 'shot', dmg: 4, ammo: 'apcr', pen: 990, hits: 2, onPierce: [{ op: 'handPick', action: 'discard', n: 1 }] }], { target: 'enemy', type: 'shot' });
    const l = play(fight({ tanks: D, deck: [id, blank, blank, blank, blank] }), id, 'e:1');
    expect(enemy(l).hp).toBe(96);
    const m = pick(l, 0);
    expect(enemy(m).hp).toBe(92);
    expect(segments(m)).toHaveLength(1);
    expect(seat(pick(m, 0)).discard).toHaveLength(3);
  });
});
