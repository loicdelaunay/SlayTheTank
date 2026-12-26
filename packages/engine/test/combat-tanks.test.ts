/** Règles propres aux quatre tanks : SPEC § 3.4. */
import { describe, expect, it } from 'vitest';
import {
  act, card, code, endTurn, enemy, events, fight, foe, gunner, mate, play, relic, seat, segments, shotCard, tweak, withSeed,
} from './combat-lab.ts';

const blank = card([]);

describe('Casemate', () => {
  const sure = shotCard({ dmg: 9, pen: 10 });
  it('Traversée : à 100 %, l’obus continue sur l’Avant de l’ennemi suivant à droite, à pleins dégâts', () => {
    const l = play(fight({ enemies: [foe({ armor: 1 }), foe({ armor: 5 }), foe()], deck: [sure] }), sure, 'e:1');
    expect(segments(l).map((x) => [x.from, x.to, x.why, x.facing, x.armor, x.dmg])).toEqual([
      ['p:j1', 'e:1', 'aimed', 'front', 1, 9], ['e:1', 'e:2', 'through', 'front', 5, 9], ['e:2', 'e:3', 'through', 'front', 0, 9],
    ]);
  });
  it('rien à droite : l’obus s’arrête ; sous 100 %, il ne traverse pas', () => {
    expect(segments(play(fight({ enemies: [foe(), foe()], deck: [sure] }), sure, 'e:2'))).toHaveLength(1);
    const risky = shotCard({ dmg: 9, pen: 4 });
    const l = withSeed((seed) => play(fight({ enemies: [foe(), foe()], deck: [risky], seed }), risky, 'e:1'), (x) => segments(x)[0]!.result === 'pierce');
    expect(segments(l)).toHaveLength(1);
    expect(segments(l)[0]!.chance).toBe(90);
  });
  it('un ricochet après la traversée rebondit normalement', () => {
    const l = play(fight({ enemies: [foe(), foe({ armor: 40 })], deck: [sure] }), sure, 'e:1');
    expect(segments(l).map((x) => [x.to, x.why, x.dmg])).toEqual([['e:1', 'aimed', 9], ['e:2', 'through', 0], ['e:1', 'bounce', 4], ['e:2', 'through', 0]]);
  });
  it('Affût : 2 Visée par énergie non dépensée', () => {
    const two = card([], { cost: 2 });
    expect(seat(endTurn(fight({}))).unit.statuses.visee).toBe(6);
    expect(seat(endTurn(play(fight({ deck: [two] }), two))).unit.statuses.visee).toBe(2);
  });
});

describe('Billard', () => {
  const miss = shotCard({ dmg: 9, pen: 0, mods: { force: 'ricochet' } });
  it('Carambolage : 3 rebonds, 100 % des dégâts, +2 par rebond', () => {
    const soft = shotCard({ dmg: 9, pen: 7 });
    const l = play(fight({ tanks: ['billard'], enemies: [foe({ armor: 40 }), foe({ armor: 0 })], deck: [soft] }), soft, 'e:1');
    expect(segments(l).map((x) => [x.to, x.dmg])).toEqual([['e:1', 0], ['e:2', 11]]);
    const m = play(fight({ tanks: ['billard'], enemies: [foe({ armor: 40 }), foe({ armor: 40 })], deck: [miss] }), miss, 'e:1');
    expect(segments(m).map((x) => x.to)).toEqual(['e:1', 'e:2', 'e:1', 'e:2']);
    expect(enemy(m, 1).armor).toBe(38);
  });
  it('sans voisin, l’obus revient sur le Flanc de la même cible', () => {
    const shell = shotCard({ dmg: 9, pen: 5 });
    const l = play(fight({ tanks: ['billard'], enemies: [foe({ armor: 10 })], deck: [shell] }), shell, 'e:1');
    // Avant 10 : 0 % ; usé à 9, Flanc 4 : 60 %.
    expect(segments(l).slice(0, 2).map((x) => [x.from, x.to, x.why, x.facing, x.chance])).toEqual([
      ['p:j1', 'e:1', 'aimed', 'front', 0], ['e:1', 'e:1', 'bounce', 'flank', 60],
    ]);
  });
});

describe('Rempart', () => {
  it('Renvoi : l’obus repart vers son tireur, 50 % des dégâts, sur le Flanc, PEN de l’obus', () => {
    const cannon = gunner({ dmg: 21, pen: 8, mods: { force: 'ricochet' } }, { armor: 4 });
    const l = endTurn(fight({ tanks: ['rempart'], enemies: [cannon, foe()] }));
    expect(segments(l)).toEqual([
      { from: 'e:1', to: 'p:j1', facing: 'front', pen: 8, armor: 8, chance: 0, result: 'ricochet', dmg: 0, absorbed: 0, kill: false, why: 'aimed' },
      { from: 'p:j1', to: 'e:1', facing: 'flank', pen: 8, armor: 2, chance: 100, result: 'pierce', dmg: 10, absorbed: 0, kill: false, why: 'return' },
    ]);
    expect(seat(l).unit).toMatchObject({ hp: 84, armor: 7 });
    expect(mate(l).stats).toMatchObject({ pierces: 1, dmgDealt: 10 });
  });
  it('un renvoi qui ricoche use le tireur, puis se perd ; les bonus de rebond du Rempart s’appliquent', () => {
    const cannon = gunner({ dmg: 20, pen: 1, mods: { force: 'ricochet' } }, { armor: 40 });
    const l = endTurn(fight({ tanks: ['rempart'], enemies: [cannon, foe()] }));
    expect(segments(l).map((x) => x.why)).toEqual(['aimed', 'return']);
    expect(enemy(l).armor).toBe(39);
    const spring = relic({ mods: { bounceDmg: 3, bouncePen: 90, bounceDmgPct: 25 } });
    expect(segments(endTurn(fight({ tanks: ['rempart'], enemies: [cannon], relics: [spring] })))[1]).toMatchObject({ pen: 91, dmg: 18 });
  });
  it('tuer le tireur par renvoi compte comme une victime et stoppe sa rafale', () => {
    const cannon = gunner({ dmg: 20, pen: 8, hits: 3, mods: { force: 'ricochet' } }, { hp: [10, 10] });
    const l = endTurn(fight({ tanks: ['rempart'], enemies: [cannon, foe()] }));
    expect(segments(l)).toHaveLength(2);
    expect(enemy(l).alive).toBe(false);
    expect(mate(l).stats.kills).toBe(1);
  });
  it('Postures : face +3 à l’Avant et Flanc à 0, une fois par tour ; mobile +1 carte', () => {
    const l = fight({ tanks: ['rempart'], deck: Array(20).fill(blank) });
    expect(seat(l).hand).toHaveLength(6);
    const face = act(l, { t: 'stance', is: 'face' });
    expect(seat(face)).toMatchObject({ stance: 'face', stanceUsed: true, unit: { armor: 11 } });
    expect(code(() => act(face, { t: 'stance', is: 'mobile' }))).toBe('already-done');
    const next = endTurn(face);
    expect(seat(next).hand).toHaveLength(5);
    const back = act(next, { t: 'stance', is: 'mobile' });
    expect(seat(back).unit.armor).toBe(8);
    const stuck = tweak(fight({ tanks: ['rempart'], enemies: [gunner({ pen: 0, dmg: 1 })] }), (s) => { s.combat!.players[0]!.unit.statuses.dechenille = 2; });
    expect(segments(endTurn(stuck))[0]).toMatchObject({ facing: 'flank', armor: 4 });
    expect(segments(endTurn(act(stuck, { t: 'stance', is: 'face' })))[0]).toMatchObject({ facing: 'flank', armor: 0 });
  });
  it('op stance : gratuit et sans limite ; sans effet pour un autre tank', () => {
    const turn = card([{ op: 'stance', is: 'face' }]);
    const l = play(fight({ tanks: ['rempart'], deck: [turn] }), turn);
    expect(seat(l)).toMatchObject({ stance: 'face', stanceUsed: false });
    expect(events(l, 'stance')).toHaveLength(1);
    const m = fight({ tanks: ['casemate'], deck: [turn] });
    expect(seat(play(m, turn)).stance).toBe('mobile');
    expect(code(() => act(m, { t: 'stance', is: 'face' }))).toBe('bad-request');
  });
  it('quitter `face` après usure ne rend pas le blindage négatif', () => {
    const l = tweak(act(fight({ tanks: ['rempart'] }), { t: 'stance', is: 'face' }), (s) => { const p = s.combat!.players[0]!; p.unit.armor = 1; p.stanceUsed = false; });
    expect(seat(act(l, { t: 'stance', is: 'mobile' })).unit.armor).toBe(0);
  });
});

describe('Démonteur', () => {
  it('Récupération : 1 Pièce par point arraché, par lui ou un allié ; gardées d’un tour à l’autre', () => {
    const miss = shotCard({ pen: 0, mods: { force: 'ricochet', tearOnRicochet: 1 } });
    const l = play(fight({ tanks: ['casemate', 'demonteur'], enemies: [foe({ armor: 9 })], deck: [miss] }), miss, 'e:1');
    expect(l.s.combat!.players.map((p) => p.parts)).toEqual([0, 2]);
    expect(seat(endTurn(l), 'j2').parts).toBe(2);
  });
  it('l’usure subie par les joueurs ne rapporte rien ; un Démonteur détruit ne ramasse rien', () => {
    const l = endTurn(fight({ tanks: ['demonteur'], enemies: [gunner({ pen: 0 })] }));
    expect(seat(l)).toMatchObject({ parts: 0, unit: { armor: 5 } });
    const pry = card([{ op: 'tear', n: 3, to: 'foes' }]);
    const m = play(tweak(fight({ tanks: ['casemate', 'demonteur'], enemies: [foe({ armor: 9 })], deck: [pry] }), (s) => {
      Object.assign(s.combat!.players[1]!.unit, { alive: false, hp: 0 });
    }), pry);
    expect(seat(m, 'j2').parts).toBe(0);
  });
  it('tornThisCombat compte les siens, pas ceux de l’allié', () => {
    const pry = card([{ op: 'tear', n: 3, to: 'foes' }]);
    const l = play(fight({ tanks: ['casemate', 'demonteur'], enemies: [foe({ armor: 9 })], deck: [pry] }), pry);
    expect(seat(l).counters.tornThisCombat).toBe(3);
    expect(seat(l, 'j2').counters.tornThisCombat).toBeUndefined();
  });
});
