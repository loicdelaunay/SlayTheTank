/** Résolution d'un obus : SPEC § 3.1. */
import { describe, expect, it } from 'vitest';
import {
  act, card, endTurn, enemy, events, fight, foe, gunner, mate, mods, move, play, power, seat, segments, shotCard, tweak, withSeed,
} from './combat-lab.ts';

const heavy = foe({ hp: [60, 60], armor: 9 });
const light = foe({ hp: [26, 26], armor: 3 });

describe('exemple de référence', () => {
  const shell = shotCard({ dmg: 9, pen: 7 }, { cost: 1 });
  const make = (seed: string) => fight({ tanks: ['demonteur'], enemies: [light, heavy], deck: [shell, shell], seed });

  it('30 % sur la Forteresse ; un ricochet use, repart sur le Flanc du voisin de gauche, puis 40 %', () => {
    const hit = withSeed((seed) => play(make(seed), shell, 'e:2'), (l) => segments(l)[0]!.result === 'ricochet');
    const [first, second, ...rest] = segments(hit);
    expect(rest).toEqual([]);
    expect(first).toEqual({ from: 'p:j1', to: 'e:2', facing: 'front', pen: 7, armor: 9, chance: 30, result: 'ricochet', dmg: 0, absorbed: 0, kill: false, why: 'aimed' });
    expect(second).toEqual({ from: 'e:2', to: 'e:1', facing: 'flank', pen: 7, armor: 1, chance: 100, result: 'pierce', dmg: 4, absorbed: 0, kill: false, why: 'bounce' });
    expect(enemy(hit, 2)).toMatchObject({ hp: 60, armor: 8 });
    expect(enemy(hit, 1)).toMatchObject({ hp: 22, armor: 3 });
    expect(segments(play(hit, shell, 'e:2'))[0]!.chance).toBe(40);
  });
  it('percée : dégâts pleins, pas d’usure, pas de rebond', () => {
    const hit = withSeed((seed) => play(make(seed), shell, 'e:2'), (l) => segments(l)[0]!.result === 'pierce');
    expect(segments(hit)).toHaveLength(1);
    expect(enemy(hit, 2)).toMatchObject({ hp: 51, armor: 9 });
    expect(enemy(hit, 1).hp).toBe(26);
  });
  it('la chance annoncée est la fréquence observée', () => {
    let pierced = 0;
    for (let i = 0; i < 600; i++) if (segments(play(make(`f${i}`), shell, 'e:2'))[0]!.result === 'pierce') pierced++;
    expect(pierced / 600).toBeGreaterThan(0.24);
    expect(pierced / 600).toBeLessThan(0.36);
  });
  it('les événements suivent l’ordre : carte, obus, usure', () => {
    const hit = withSeed((seed) => play(make(seed), shell, 'e:2'), (l) => segments(l)[0]!.result === 'ricochet');
    expect(hit.ev.map((e) => e.e)).toEqual(['cardPlayed', 'shot', 'armor', 'parts']);
    expect(events(hit, 'armor')).toEqual([{ e: 'armor', unit: 'e:2', n: -1, reason: 'wear' }]);
  });
});

describe('chance et facettes', () => {
  const wall = (armor: number, more = {}) => foe({ armor, ...more });
  const chanceOf = (o: Parameters<typeof fight>[0], id: string, prep: Parameters<typeof tweak>[1] = () => {}): number =>
    segments(play(tweak(fight(o), prep), id, 'e:1'))[0]!.chance;
  const ap = shotCard({ pen: 5 });

  it('50 % à égalité, 10 points par point d’écart, bornée à 0 et 100', () => {
    for (const [armor, chance] of [[5, 50], [7, 30], [3, 70], [10, 0], [14, 0], [0, 100]] as const) {
      expect(chanceOf({ enemies: [wall(armor)], deck: [ap] }, ap)).toBe(chance);
    }
  });
  it('Flanc : moitié du blindage arrondie en dessous, par le mod flank ou Déchenillé', () => {
    const side = shotCard({ pen: 5, mods: { flank: true } });
    expect(segments(play(fight({ enemies: [wall(9)], deck: [side] }), side, 'e:1'))[0]).toMatchObject({ facing: 'flank', armor: 4, chance: 60 });
    const stuck = foe({ armor: 9, startStatuses: { dechenille: 2 } });
    expect(segments(play(fight({ enemies: [stuck], deck: [ap] }), ap, 'e:1'))[0]).toMatchObject({ facing: 'flank', armor: 4 });
  });
  it('Calibrage, Visée, Aveuglé et modificateurs de PEN s’additionnent', () => {
    expect(chanceOf({ enemies: [wall(9)], deck: [ap] }, ap, (s) => { s.combat!.players[0]!.unit.statuses = { calibrage: 2, visee: 3, aveugle: 1 }; })).toBe(40);
    const gun = card([mods({ pen: 1, flankPen: 3, pierceChance: 5 })]);
    const ready = play(fight({ enemies: [wall(6)], deck: [gun, ap] }), gun);
    expect(segments(play(ready, ap, 'e:1'))[0]).toMatchObject({ pen: 6, chance: 55 });
  });
  it('flankPen ne compte que sur le Flanc', () => {
    const gun = card([mods({ flankPen: 3 })]);
    const side = shotCard({ pen: 5, mods: { flank: true } });
    expect(segments(play(play(fight({ enemies: [wall(9)], deck: [gun, side] }), gun), side, 'e:1'))[0]).toMatchObject({ pen: 8, chance: 90 });
  });
  it('Fumigène retire 20 points, incomingChance en ajoute', () => {
    expect(chanceOf({ enemies: [wall(5, { startStatuses: { fumigene: 1 } })], deck: [ap] }, ap)).toBe(30);
    expect(chanceOf({ enemies: [wall(5, { mods: { incomingChance: 15 } })], deck: [ap] }, ap)).toBe(65);
  });
  it('force prime sur tout', () => {
    const miss = shotCard({ pen: 99, mods: { force: 'ricochet' } });
    const sure = shotCard({ pen: 0, mods: { force: 'pierce' } });
    const l = fight({ enemies: [wall(9, { startStatuses: { fumigene: 1 } })], deck: [miss, sure] });
    expect(segments(play(l, miss, 'e:1'))[0]).toMatchObject({ chance: 0, result: 'ricochet' });
    expect(segments(play(l, sure, 'e:1'))[0]).toMatchObject({ chance: 100, result: 'pierce' });
  });
});

describe('dégâts', () => {
  const sure = shotCard({ dmg: 9, pen: 99 });
  const dealt = (enemyId: string, prep: Parameters<typeof tweak>[1] = () => {}) =>
    play(tweak(fight({ tanks: ['demonteur'], enemies: [enemyId], deck: [sure] }), prep), sure, 'e:1');

  it('un seul arrondi, à la fin : (9 + 2) × 0,75 × 1,5 = 12', () => {
    const l = dealt(foe({ startStatuses: { fissure: 1 } }), (s) => { s.combat!.players[0]!.unit.statuses = { puissance: 2, enraye: 1 }; });
    expect(segments(l)[0]!.dmg).toBe(12);
  });
  it('le Renfort absorbe d’abord ; ignorePlating passe outre', () => {
    const l = dealt(foe({ startPlating: 5 }));
    expect(segments(l)[0]).toMatchObject({ dmg: 4, absorbed: 5 });
    expect(enemy(l)).toMatchObject({ hp: 96, plating: 0 });
    const acid = shotCard({ dmg: 9, pen: 99, mods: { ignorePlating: true } });
    const m = play(fight({ enemies: [foe({ startPlating: 5 })], deck: [acid] }), acid, 'e:1');
    expect(enemy(m)).toMatchObject({ hp: 91, plating: 5 });
  });
  it('Blindage réactif : le tireur perd des PV, sans passer par son Renfort', () => {
    const l = dealt(foe({ startStatuses: { reactif: 3 } }), (s) => { s.combat!.players[0]!.unit.plating = 10; });
    expect(seat(l).unit).toMatchObject({ hp: 71, plating: 10 });
    expect(mate(l).hp).toBe(71);
    expect(events(l, 'damage')).toEqual([{ e: 'damage', unit: 'p:j1', n: 3, absorbed: 0, source: 'reactif' }]);
  });
  it('dmg est plafonné aux PV restants ; mort, kill et statistiques', () => {
    const l = dealt(foe({ hp: [5, 5] }));
    expect(segments(l)[0]).toMatchObject({ dmg: 5, kill: true });
    expect(l.ev.map((e) => e.e)).toEqual(['cardPlayed', 'shot', 'death', 'combatEnd']);
    expect(mate(l).stats).toMatchObject({ kills: 1, dmgDealt: 5, bestHit: 5, pierces: 1, cardsPlayed: 1 });
  });
});

describe('rebonds', () => {
  const miss = (more = {}) => shotCard({ dmg: 9, pen: 0, mods: { force: 'ricochet', ...more } });
  const wall = foe({ armor: 4 });

  it('le voisin annoncé est à droite, sinon à gauche ; les détruits sont ignorés', () => {
    const m = miss();
    const l = fight({ enemies: [wall, wall, wall], deck: [m] });
    expect(segments(play(l, m, 'e:1')).map((x) => x.to)).toEqual(['e:1', 'e:2']);
    expect(segments(play(l, m, 'e:3')).map((x) => x.to)).toEqual(['e:3', 'e:2']);
    const gap = tweak(l, (s) => { s.combat!.enemies[1]!.alive = false; });
    expect(segments(play(gap, m, 'e:1')).map((x) => x.to)).toEqual(['e:1', 'e:3']);
  });
  it('sans voisin, l’obus est perdu', () => {
    const m = miss();
    expect(segments(play(fight({ enemies: [wall], deck: [m] }), m, 'e:1'))).toHaveLength(1);
  });
  it('bounces, bounceDmgPct, bounceDmg et bouncePen se cumulent à chaque rebond', () => {
    const m = shotCard({ dmg: 10, pen: 0, mods: { bounces: 1, bounceDmgPct: 80, bounceDmg: 1, bouncePen: 2 } });
    const l = play(fight({ tanks: ['demonteur'], enemies: [foe({ armor: 30 }), foe({ armor: 30 }), foe({ armor: 4 })], deck: [m] }), m, 'e:1');
    // 10 → 9 → 8 ; PEN 0 → 2 → 4 ; blindage 4 → Flanc 2 : 70 %.
    expect(segments(l).map((x) => [x.to, x.pen, x.chance])).toEqual([['e:1', 0, 0], ['e:2', 2, 0], ['e:3', 4, 70]]);
    expect(segments(withSeed((seed) => play(fight({ tanks: ['demonteur'], enemies: [foe({ armor: 30 }), foe({ armor: 30 }), foe({ armor: 4 })], deck: [m], seed }), m, 'e:1'),
      (x) => segments(x)[2]!.result === 'pierce'))[2]!.dmg).toBe(8);
  });
  it('usure : +tearOnRicochet, + wear de la cible (-1 l’annule), jamais sous 0', () => {
    const m = miss({ tearOnRicochet: 2 });
    expect(enemy(play(fight({ enemies: [wall], deck: [m] }), m, 'e:1')).armor).toBe(1);
    const plain = miss();
    expect(enemy(play(fight({ enemies: [foe({ armor: 4, mods: { wear: -1 } })], deck: [plain] }), plain, 'e:1')).armor).toBe(4);
    expect(enemy(play(fight({ enemies: [foe({ armor: 4, mods: { wear: 1 } })], deck: [plain] }), plain, 'e:1')).armor).toBe(2);
    expect(enemy(play(fight({ enemies: [foe({ armor: 0 })], deck: [plain] }), plain, 'e:1')).armor).toBe(0);
  });
  it('tearOnPierce arrache après la percée', () => {
    const m = shotCard({ dmg: 1, pen: 99, mods: { tearOnPierce: 2 } });
    const l = play(fight({ enemies: [wall], deck: [m] }), m, 'e:1');
    expect(segments(l)[0]!.armor).toBe(4);
    expect(enemy(l).armor).toBe(2);
    expect(events(l, 'armor')).toEqual([{ e: 'armor', unit: 'e:1', n: -2, reason: 'tear' }]);
  });
  it('through traverse vers la droite quelle que soit la chance', () => {
    const m = shotCard({ dmg: 5, pen: 7, mods: { through: true } });
    const l = withSeed((seed) => play(fight({ tanks: ['demonteur'], enemies: [foe({ armor: 7 }), foe()], deck: [m], seed }), m, 'e:1'), (x) => segments(x)[0]!.result === 'pierce');
    expect(segments(l).map((x) => [x.to, x.why, x.facing])).toEqual([['e:1', 'aimed', 'front'], ['e:2', 'through', 'front']]);
    expect(enemy(l, 2).hp).toBe(95);
  });
});

describe('obus multiples', () => {
  it('résolus l’un après l’autre ; la cible morte, le reste vise le voisin annoncé', () => {
    const burst = shotCard({ dmg: 4, pen: 99, hits: 4 });
    const l = play(fight({ tanks: ['demonteur'], enemies: [foe(), foe({ hp: [6, 6] }), foe()], deck: [burst] }), burst, 'e:2');
    expect(events(l, 'shot')).toHaveLength(4);
    expect(segments(l).map((x) => x.to)).toEqual(['e:2', 'e:2', 'e:3', 'e:3']);
    expect(enemy(l, 3).hp).toBe(92);
  });
  it('la Visée ne sert qu’au premier obus', () => {
    const burst = shotCard({ dmg: 1, pen: 5, hits: 2 });
    const l = play(tweak(fight({ enemies: [foe({ armor: 5 })], deck: [burst] }), (s) => { s.combat!.players[0]!.unit.statuses.visee = 5; }), burst, 'e:1');
    expect(segments(l).filter((x) => x.why === 'aimed').map((x) => x.pen)).toEqual([10, 5]);
    expect(seat(l).unit.statuses.visee).toBeUndefined();
    expect(events(l, 'status')).toEqual([{ e: 'status', unit: 'p:j1', id: 'visee', n: -5 }]);
  });
  it('to foes : un obus par ennemi et par salve ; randomFoe : une cible tirée à chaque obus', () => {
    const all = shotCard({ dmg: 3, pen: 99, hits: 2, to: 'foes' }, { target: 'none' });
    const l = play(fight({ tanks: ['demonteur'], enemies: [foe(), foe({ hp: [3, 3] }), foe()], deck: [all] }), all);
    expect(segments(l).map((x) => x.to)).toEqual(['e:1', 'e:2', 'e:3', 'e:1', 'e:3']);
    const any = shotCard({ dmg: 1, pen: 99, hits: 20, to: 'randomFoe' }, { target: 'none' });
    const m = play(fight({ tanks: ['demonteur'], enemies: [foe(), foe()], deck: [any] }), any);
    expect(new Set(segments(m).map((x) => x.to))).toEqual(new Set(['e:1', 'e:2']));
    expect(segments(m)).toHaveLength(20);
  });
  it('onPierce, onRicochet et onKill suivent chaque impact ; lastShot lit l’impact principal', () => {
    const smart = card([
      { op: 'shot', dmg: 9, pen: 0, mods: { force: 'ricochet' }, onRicochet: [{ op: 'plating', n: 2, to: 'self' }], onPierce: [{ op: 'plating', n: 100, to: 'self' }] },
      { op: 'if', c: { k: 'lastShot', is: 'ricochet' }, then: [{ op: 'heal', n: 5, to: 'self' }] },
    ], { target: 'enemy', type: 'shot' });
    const l = play(tweak(fight({ tanks: ['demonteur'], enemies: [foe({ armor: 9 }), foe({ armor: 9 })], deck: [smart] }), (s) => { s.combat!.players[0]!.unit.hp = 50; }), smart, 'e:1');
    expect(seat(l).unit).toMatchObject({ plating: 4, hp: 55 }); // deux ricochets : 2 × 2 Renfort
    const finisher = shotCard({ dmg: 9, pen: 99, onKill: [{ op: 'energy', n: 2 }] });
    const k = play(fight({ tanks: ['demonteur'], enemies: [foe({ hp: [9, 9] }), foe()], deck: [finisher] }), finisher, 'e:1');
    expect(seat(k).energy).toBe(5);
  });
});

describe('obus ennemis', () => {
  it('un obus qui ricoche sur un joueur est perdu ; le blindage du joueur s’use', () => {
    const l = endTurn(fight({ tanks: ['demonteur', 'casemate'], enemies: [gunner({ dmg: 10, pen: 0, mods: { force: 'ricochet', bounces: 3 } })] }));
    expect(segments(l).map((x) => [x.to, x.why])).toEqual([['p:j1', 'aimed'], ['p:j2', 'aimed']]); // un obus par joueur visé, aucun rebond
    expect(l.s.combat!.players.map((p) => p.unit.armor)).toEqual([5, 5]);
  });
  it('un obus de joueur ne touche jamais un joueur', () => {
    const wild = shotCard({ pen: 0, mods: { force: 'ricochet', bounces: 5 } });
    const l = play(fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ armor: 9 })], deck: [wild] }), wild, 'e:1');
    expect(segments(l).every((x) => x.to.startsWith('e:'))).toBe(true);
  });
  it('un tireur tué par le Blindage réactif s’arrête', () => {
    const l = endTurn(tweak(fight({ enemies: [gunner({ dmg: 5, hits: 4 }, { hp: [4, 4] }), foe()] }), (s) => { s.combat!.players[0]!.unit.statuses.reactif = 2; }));
    expect(segments(l)).toHaveLength(2);
    expect(enemy(l, 1).alive).toBe(false);
    expect(mate(l).stats.kills).toBe(1);
  });
  it('un hook sur percée peut tirer à son tour', () => {
    const echo = card([power({ on: 'pierce', perTurn: 1, do: [{ op: 'shot', dmg: 2, pen: 99, to: 'target' }] })], { type: 'system' });
    const sure = shotCard({ dmg: 9, pen: 99 });
    const l = play(play(fight({ tanks: ['demonteur'], enemies: [foe()], deck: [echo, sure] }), echo), sure, 'e:1');
    expect(enemy(l).hp).toBe(89);
    expect(events(l, 'shot')).toHaveLength(2);
  });
  it('refuse une cible inconnue, détruite ou alliée', () => {
    const sure = shotCard({});
    const l = fight({ enemies: [foe({ moves: [move('x', [], 'stunned')] }), foe()], deck: [sure] });
    expect(() => play(l, sure, 'e:9')).toThrow('bad-target');
    expect(() => play(l, sure, 'p:j1')).toThrow('bad-target');
    expect(() => act(l, { t: 'play', card: 'nope', target: 'e:1' })).toThrow('not-in-hand');
  });
});
