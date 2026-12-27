/** Règles propres aux quatre tanks : SPEC § 3.4. */
import { describe, expect, it } from 'vitest';
import {
  act, card, code, endTurn, enemy, events, fight, foe, gunner, mate, play, relic, seat, segments, shotCard, tweak, withSeed,
} from './combat-lab.ts';

const blank = card([]);

describe('Casemate', () => {
  const sure = shotCard({ dmg: 9, pen: 200 });
  it('Traversée : avec 100 mm de marge, l’obus continue sur l’Avant de l’ennemi suivant à droite, à pleins dégâts', () => {
    const l = play(fight({ enemies: [foe({ armor: 20 }), foe({ armor: 100 }), foe()], deck: [sure] }), sure, 'e:1');
    expect(segments(l).map((x) => [x.from, x.to, x.why, x.facing, x.armor, x.dmg])).toEqual([
      ['p:j1', 'e:1', 'aimed', 'front', 20, 9], ['e:1', 'e:2', 'through', 'front', 100, 9], ['e:2', 'e:3', 'through', 'front', 0, 9],
    ]);
  });
  it('rien à droite : l’obus s’arrête ; sous 100 mm de marge, il ne traverse pas', () => {
    expect(segments(play(fight({ enemies: [foe(), foe()], deck: [sure] }), sure, 'e:2'))).toHaveLength(1);
    const risky = shotCard({ dmg: 9, pen: 80 });
    const l = withSeed((seed) => play(fight({ enemies: [foe({ armor: 50 }), foe()], deck: [risky], seed }), risky, 'e:1'), (x) => segments(x)[0]!.result === 'pierce');
    expect(segments(l)).toHaveLength(1);
    expect(segments(l)[0]!.chance).toBe(100);
  });
  it('un ricochet après la traversée rebondit normalement', () => {
    const l = play(fight({ enemies: [foe(), foe({ armor: 800 })], deck: [sure] }), sure, 'e:1');
    expect(segments(l).map((x) => [x.to, x.why, x.dmg])).toEqual([['e:1', 'aimed', 9], ['e:2', 'through', 0], ['e:1', 'bounce', 4], ['e:2', 'through', 0]]);
  });
  it('Affût : 40 mm de Visée par énergie non dépensée', () => {
    const two = card([], { cost: 2 });
    expect(seat(endTurn(fight({}))).unit.statuses.visee).toBe(120);
    expect(seat(endTurn(play(fight({ deck: [two] }), two))).unit.statuses.visee).toBe(40);
  });
});

describe('Billard', () => {
  const miss = shotCard({ dmg: 9, pen: 0, mods: { force: 'ricochet' } });
  it('Carambolage : 3 rebonds, 100 % des dégâts, +2 par rebond', () => {
    const soft = shotCard({ dmg: 9, pen: 140 });
    const l = play(fight({ tanks: ['billard'], enemies: [foe({ armor: 800 }), foe({ armor: 0 })], deck: [soft] }), soft, 'e:1');
    expect(segments(l).map((x) => [x.to, x.dmg])).toEqual([['e:1', 0], ['e:2', 11]]);
    const m = play(fight({ tanks: ['billard'], enemies: [foe({ armor: 800 }), foe({ armor: 800 })], deck: [miss] }), miss, 'e:1');
    expect(segments(m).map((x) => x.to)).toEqual(['e:1', 'e:2', 'e:1', 'e:2']);
    expect(enemy(m, 1).armor).toBe(760);
  });
  it('sans voisin, l’obus revient sur le Flanc de la même cible', () => {
    const shell = shotCard({ dmg: 9, pen: 100 });
    const l = play(fight({ tanks: ['billard'], enemies: [foe({ armor: 300 })], deck: [shell] }), shell, 'e:1');
    // Avant 300 : 0 % ; usé à 280, Flanc 140 : 20 %.
    expect(segments(l).slice(0, 2).map((x) => [x.from, x.to, x.why, x.facing, x.chance])).toEqual([
      ['p:j1', 'e:1', 'aimed', 'front', 0], ['e:1', 'e:1', 'bounce', 'flank', 20],
    ]);
  });
});

describe('Rempart', () => {
  it('Renvoi : l’obus repart vers son tireur, 50 % des dégâts, sur le Flanc, PEN de l’obus', () => {
    const cannon = gunner({ dmg: 21, pen: 160, mods: { force: 'ricochet' } }, { armor: 80 });
    const l = endTurn(fight({ tanks: ['rempart'], enemies: [cannon, foe()] }));
    expect(segments(l)).toEqual([
      { from: 'e:1', to: 'p:j1', facing: 'front', pen: 160, armor: 160, chance: 0, result: 'ricochet', dmg: 0, absorbed: 0, kill: false, why: 'aimed' },
      { from: 'p:j1', to: 'e:1', facing: 'flank', pen: 160, armor: 40, chance: 100, result: 'pierce', dmg: 15, absorbed: 0, kill: false, why: 'return', over: 2 },
    ]);
    expect(seat(l).unit).toMatchObject({ hp: 84, armor: 140 });
    expect(mate(l).stats).toMatchObject({ pierces: 1, dmgDealt: 15 });
  });
  it('un renvoi qui ricoche use le tireur, puis se perd ; les bonus de rebond du Rempart s’appliquent', () => {
    const cannon = gunner({ dmg: 20, pen: 20, mods: { force: 'ricochet' } }, { armor: 800 });
    const l = endTurn(fight({ tanks: ['rempart'], enemies: [cannon, foe()] }));
    expect(segments(l).map((x) => x.why)).toEqual(['aimed', 'return']);
    expect(enemy(l).armor).toBe(780);
    const spring = relic({ mods: { bounceDmg: 3, bouncePen: 380, bounceDmgPct: 25 } });
    expect(segments(endTurn(fight({ tanks: ['rempart'], enemies: [cannon], relics: [spring] })))[1]).toMatchObject({ pen: 400, dmg: 18 });
  });
  it('tuer le tireur par renvoi compte comme une victime et stoppe sa rafale', () => {
    const cannon = gunner({ dmg: 20, pen: 160, hits: 3, mods: { force: 'ricochet' } }, { hp: [10, 10] });
    const l = endTurn(fight({ tanks: ['rempart'], enemies: [cannon, foe()] }));
    expect(segments(l)).toHaveLength(2);
    expect(enemy(l).alive).toBe(false);
    expect(mate(l).stats.kills).toBe(1);
  });
  it('Postures : face +40 mm à l’Avant et Flanc à 0, une fois par tour ; mobile +1 carte', () => {
    const l = fight({ tanks: ['rempart'], deck: Array(20).fill(blank) });
    expect(seat(l).hand).toHaveLength(6);
    const face = act(l, { t: 'stance', is: 'face' });
    expect(seat(face)).toMatchObject({ stance: 'face', stanceUsed: true, unit: { armor: 200 } });
    expect(code(() => act(face, { t: 'stance', is: 'mobile' }))).toBe('already-done');
    const next = endTurn(face);
    expect(seat(next).hand).toHaveLength(5);
    const back = act(next, { t: 'stance', is: 'mobile' });
    expect(seat(back).unit.armor).toBe(160);
    const stuck = tweak(fight({ tanks: ['rempart'], enemies: [gunner({ pen: 0, dmg: 1 })] }), (s) => { s.combat!.players[0]!.unit.statuses.dechenille = 2; });
    expect(segments(endTurn(stuck))[0]).toMatchObject({ facing: 'flank', armor: 80 });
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
  it('Récupération : 1 Pièce par tranche de 20 mm arrachés, par lui ou un allié ; gardées d’un tour à l’autre', () => {
    const miss = shotCard({ pen: 0, mods: { force: 'ricochet', tearOnRicochet: 20 } });
    const l = play(fight({ tanks: ['casemate', 'demonteur'], enemies: [foe({ armor: 180 })], deck: [miss] }), miss, 'e:1');
    expect(l.s.combat!.players.map((p) => p.parts)).toEqual([0, 2]);
    expect(seat(endTurn(l), 'j2').parts).toBe(2);
  });
  it('l’usure subie par les joueurs ne rapporte rien ; un Démonteur détruit ne ramasse rien', () => {
    const l = endTurn(fight({ tanks: ['demonteur'], enemies: [gunner({ pen: 0 })] }));
    expect(seat(l)).toMatchObject({ parts: 0, unit: { armor: 100 } });
    const pry = card([{ op: 'tear', n: 60, to: 'foes' }]);
    const m = play(tweak(fight({ tanks: ['casemate', 'demonteur'], enemies: [foe({ armor: 180 })], deck: [pry] }), (s) => {
      Object.assign(s.combat!.players[1]!.unit, { alive: false, hp: 0 });
    }), pry);
    expect(seat(m, 'j2').parts).toBe(0);
  });
  it('tornThisCombat compte les siens, pas ceux de l’allié', () => {
    const pry = card([{ op: 'tear', n: 60, to: 'foes' }]);
    const l = play(fight({ tanks: ['casemate', 'demonteur'], enemies: [foe({ armor: 180 })], deck: [pry] }), pry);
    expect(seat(l).counters.tornThisCombat).toBe(60);
    expect(seat(l, 'j2').counters.tornThisCombat).toBeUndefined();
  });
});
