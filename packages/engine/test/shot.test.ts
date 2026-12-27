/** Résolution d'un obus : SPEC § 3.1. */
import { describe, expect, it } from 'vitest';
import {
  act, card, endTurn, enemy, events, fight, foe, gunner, mate, mods, move, play, power, seat, segments, shotCard, tweak, withSeed,
} from './combat-lab.ts';

const heavy = foe({ hp: [60, 60], armor: 180 });
const light = foe({ hp: [26, 26], armor: 60 });

describe('exemple de référence', () => {
  const shell = shotCard({ dmg: 9, pen: 140 }, { cost: 1 });
  const make = (seed: string) => fight({ tanks: ['demonteur'], enemies: [light, heavy], deck: [shell, shell], seed });

  it('20 % sur la Forteresse ; un ricochet use, repart sur le Flanc du voisin de gauche, puis 60 %', () => {
    const hit = withSeed((seed) => play(make(seed), shell, 'e:2'), (l) => segments(l)[0]!.result === 'ricochet');
    const [first, second, ...rest] = segments(hit);
    expect(rest).toEqual([]);
    expect(first).toEqual({ from: 'p:j1', to: 'e:2', facing: 'front', pen: 140, armor: 180, chance: 20, result: 'ricochet', dmg: 0, absorbed: 0, kill: false, why: 'aimed', ammo: 'apcr' });
    expect(second).toEqual({ from: 'e:2', to: 'e:1', facing: 'flank', pen: 140, armor: 30, chance: 100, result: 'pierce', dmg: 4, absorbed: 0, kill: false, why: 'bounce', ammo: 'apcr' });
    expect(enemy(hit, 2)).toMatchObject({ hp: 60, armor: 160 });
    expect(enemy(hit, 1)).toMatchObject({ hp: 22, armor: 60 });
    expect(segments(play(hit, shell, 'e:2'))[0]!.chance).toBe(60);
  });
  it('percée : dégâts pleins, pas d’usure, pas de rebond', () => {
    const hit = withSeed((seed) => play(make(seed), shell, 'e:2'), (l) => segments(l)[0]!.result === 'pierce');
    expect(segments(hit)).toHaveLength(1);
    expect(enemy(hit, 2)).toMatchObject({ hp: 51, armor: 180 });
    expect(enemy(hit, 1).hp).toBe(26);
  });
  it('la chance annoncée est la fréquence observée', () => {
    let pierced = 0;
    for (let i = 0; i < 600; i++) if (segments(play(make(`f${i}`), shell, 'e:2'))[0]!.result === 'pierce') pierced++;
    expect(pierced / 600).toBeGreaterThan(0.14);
    expect(pierced / 600).toBeLessThan(0.26);
  });
  it('les événements suivent l’ordre : carte, obus, usure', () => {
    const hit = withSeed((seed) => play(make(seed), shell, 'e:2'), (l) => segments(l)[0]!.result === 'ricochet');
    expect(hit.ev.map((e) => e.e)).toEqual(['cardPlayed', 'shot', 'armor', 'parts', 'status']);
    expect(events(hit, 'armor')).toEqual([{ e: 'armor', unit: 'e:2', n: -20, reason: 'wear' }]);
  });
});

describe('chance et facettes', () => {
  const wall = (armor: number, more = {}) => foe({ armor, ...more });
  const chanceOf = (o: Parameters<typeof fight>[0], id: string, prep: Parameters<typeof tweak>[1] = () => {}): number =>
    segments(play(tweak(fight(o), prep), id, 'e:1'))[0]!.chance;
  const ap = shotCard({ pen: 100 });

  it('100 % dès que la PEN atteint le blindage, −2 points par mm manquant, jamais sous 0', () => {
    for (const [armor, chance] of [[100, 100], [101, 98], [125, 50], [140, 20], [150, 0], [280, 0], [0, 100]] as const) {
      expect(chanceOf({ enemies: [wall(armor)], deck: [ap] }, ap)).toBe(chance);
    }
  });
  it('Flanc : moitié du blindage arrondie en dessous, par le mod flank ou Déchenillé', () => {
    const side = shotCard({ pen: 100, mods: { flank: true } });
    expect(segments(play(fight({ enemies: [wall(231)], deck: [side] }), side, 'e:1'))[0]).toMatchObject({ facing: 'flank', armor: 115, chance: 70 });
    const stuck = foe({ armor: 180, startStatuses: { dechenille: 2 } });
    expect(segments(play(fight({ enemies: [stuck], deck: [ap] }), ap, 'e:1'))[0]).toMatchObject({ facing: 'flank', armor: 90 });
  });
  it('Calibrage, Visée, Aveuglé et modificateurs de PEN s’additionnent', () => {
    expect(chanceOf({ enemies: [wall(180)], deck: [ap] }, ap, (s) => { s.combat!.players[0]!.unit.statuses = { calibrage: 40, visee: 60, aveugle: 1 }; })).toBe(60);
    const gun = card([mods({ pen: 20, flankPen: 60 })]);
    const ready = play(fight({ enemies: [wall(130)], deck: [gun, ap] }), gun);
    expect(segments(play(ready, ap, 'e:1'))[0]).toMatchObject({ pen: 120, chance: 80 });
  });
  it('flankPen ne compte que sur le Flanc', () => {
    const gun = card([mods({ flankPen: 60 })]);
    const side = shotCard({ pen: 100, mods: { flank: true } });
    expect(segments(play(play(fight({ enemies: [wall(360)], deck: [gun, side] }), gun), side, 'e:1'))[0]).toMatchObject({ pen: 160, chance: 60 });
  });
  it('Fumigène retire 40 mm de PEN', () => {
    expect(chanceOf({ enemies: [wall(80, { startStatuses: { fumigene: 1 } })], deck: [ap] }, ap)).toBe(60);
  });
  it('force prime sur tout', () => {
    const miss = shotCard({ ammo: 'apcr', pen: 990, mods: { force: 'ricochet' } });
    const sure = shotCard({ pen: 0, mods: { force: 'pierce' } });
    const l = fight({ enemies: [wall(180, { startStatuses: { fumigene: 1 } })], deck: [miss, sure] });
    expect(segments(play(l, miss, 'e:1'))[0]).toMatchObject({ chance: 0, result: 'ricochet' });
    expect(segments(play(l, sure, 'e:1'))[0]).toMatchObject({ chance: 100, result: 'pierce' });
  });
});

describe('dégâts', () => {
  const sure = shotCard({ dmg: 9, ammo: 'apcr', pen: 990 });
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
    const acid = shotCard({ dmg: 9, ammo: 'apcr', pen: 990, mods: { ignorePlating: true } });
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
  const wall = foe({ armor: 80 });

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
    const m = shotCard({ dmg: 10, pen: 0, mods: { bounces: 1, bounceDmgPct: 80, bounceDmg: 1, bouncePen: 40 } });
    const l = play(fight({ tanks: ['demonteur'], enemies: [foe({ armor: 600 }), foe({ armor: 600 }), foe({ armor: 180 })], deck: [m] }), m, 'e:1');
    // 10 → 9 → 8 ; PEN 0 → 40 → 80 ; blindage 180 → Flanc 90 : 80 %.
    expect(segments(l).map((x) => [x.to, x.pen, x.chance])).toEqual([['e:1', 0, 0], ['e:2', 40, 0], ['e:3', 80, 80]]);
    expect(segments(withSeed((seed) => play(fight({ tanks: ['demonteur'], enemies: [foe({ armor: 600 }), foe({ armor: 600 }), foe({ armor: 180 })], deck: [m], seed }), m, 'e:1'),
      (x) => segments(x)[2]!.result === 'pierce'))[2]!.dmg).toBe(8);
  });
  it('usure : +tearOnRicochet, + wear de la cible (-20 l’annule), jamais sous 0', () => {
    const m = miss({ tearOnRicochet: 40 });
    expect(enemy(play(fight({ enemies: [wall], deck: [m] }), m, 'e:1')).armor).toBe(20);
    const plain = miss();
    expect(enemy(play(fight({ enemies: [foe({ armor: 80, mods: { wear: -20 } })], deck: [plain] }), plain, 'e:1')).armor).toBe(80);
    expect(enemy(play(fight({ enemies: [foe({ armor: 80, mods: { wear: 20 } })], deck: [plain] }), plain, 'e:1')).armor).toBe(40);
    expect(enemy(play(fight({ enemies: [foe({ armor: 0 })], deck: [plain] }), plain, 'e:1')).armor).toBe(0);
  });
  it('tearOnPierce arrache après la percée', () => {
    const m = shotCard({ dmg: 1, ammo: 'apcr', pen: 990, mods: { tearOnPierce: 40 } });
    const l = play(fight({ enemies: [wall], deck: [m] }), m, 'e:1');
    expect(segments(l)[0]!.armor).toBe(80);
    expect(enemy(l).armor).toBe(40);
    expect(events(l, 'armor')).toEqual([{ e: 'armor', unit: 'e:1', n: -40, reason: 'tear' }]);
  });
  it('through traverse vers la droite quelle que soit la chance', () => {
    const m = shotCard({ dmg: 5, pen: 140, mods: { through: true } });
    const l = withSeed((seed) => play(fight({ tanks: ['demonteur'], enemies: [foe({ armor: 140 }), foe()], deck: [m], seed }), m, 'e:1'), (x) => segments(x)[0]!.result === 'pierce');
    expect(segments(l).map((x) => [x.to, x.why, x.facing])).toEqual([['e:1', 'aimed', 'front'], ['e:2', 'through', 'front']]);
    expect(enemy(l, 2).hp).toBe(95);
  });
});

describe('obus multiples', () => {
  it('résolus l’un après l’autre ; la cible morte, le reste vise le voisin annoncé', () => {
    const burst = shotCard({ dmg: 4, ammo: 'apcr', pen: 990, hits: 4 });
    const l = play(fight({ tanks: ['demonteur'], enemies: [foe(), foe({ hp: [6, 6] }), foe()], deck: [burst] }), burst, 'e:2');
    expect(events(l, 'shot')).toHaveLength(4);
    expect(segments(l).map((x) => x.to)).toEqual(['e:2', 'e:2', 'e:3', 'e:3']);
    expect(enemy(l, 3).hp).toBe(92);
  });
  it('la Visée ne sert qu’au premier obus', () => {
    const burst = shotCard({ dmg: 1, pen: 100, hits: 2 });
    const l = play(tweak(fight({ enemies: [foe({ armor: 100 })], deck: [burst] }), (s) => { s.combat!.players[0]!.unit.statuses.visee = 100; }), burst, 'e:1');
    expect(segments(l).filter((x) => x.why === 'aimed').map((x) => x.pen)).toEqual([200, 100]);
    expect(seat(l).unit.statuses.visee).toBeUndefined();
    expect(events(l, 'status').filter((e) => e.id === 'visee')).toEqual([{ e: 'status', unit: 'p:j1', id: 'visee', n: -100 }]);
  });
  it('to foes : un obus par ennemi et par salve ; randomFoe : une cible tirée à chaque obus', () => {
    const all = shotCard({ dmg: 3, ammo: 'apcr', pen: 990, hits: 2, to: 'foes' }, { target: 'none' });
    const l = play(fight({ tanks: ['demonteur'], enemies: [foe(), foe({ hp: [3, 3] }), foe()], deck: [all] }), all);
    expect(segments(l).map((x) => x.to)).toEqual(['e:1', 'e:2', 'e:3', 'e:1', 'e:3']);
    const any = shotCard({ dmg: 1, ammo: 'apcr', pen: 990, hits: 20, to: 'randomFoe' }, { target: 'none' });
    const m = play(fight({ tanks: ['demonteur'], enemies: [foe(), foe()], deck: [any] }), any);
    expect(new Set(segments(m).map((x) => x.to))).toEqual(new Set(['e:1', 'e:2']));
    expect(segments(m)).toHaveLength(20);
  });
  it('onPierce, onRicochet et onKill suivent chaque impact ; lastShot lit l’impact principal', () => {
    const smart = card([
      { op: 'shot', dmg: 9, pen: 0, mods: { force: 'ricochet' }, onRicochet: [{ op: 'plating', n: 2, to: 'self' }], onPierce: [{ op: 'plating', n: 100, to: 'self' }] },
      { op: 'if', c: { k: 'lastShot', is: 'ricochet' }, then: [{ op: 'heal', n: 5, to: 'self' }] },
    ], { target: 'enemy', type: 'shot' });
    const l = play(tweak(fight({ tanks: ['demonteur'], enemies: [foe({ armor: 180 }), foe({ armor: 180 })], deck: [smart] }), (s) => { s.combat!.players[0]!.unit.hp = 50; }), smart, 'e:1');
    expect(seat(l).unit).toMatchObject({ plating: 4, hp: 55 }); // deux ricochets : 2 × 2 Renfort
    const finisher = shotCard({ dmg: 9, ammo: 'apcr', pen: 990, onKill: [{ op: 'energy', n: 2 }] });
    const k = play(fight({ tanks: ['demonteur'], enemies: [foe({ hp: [9, 9] }), foe()], deck: [finisher] }), finisher, 'e:1');
    expect(seat(k).energy).toBe(5);
  });
});

describe('obus ennemis', () => {
  it('un obus qui ricoche sur un joueur est perdu ; le blindage du joueur s’use', () => {
    const l = endTurn(fight({ tanks: ['demonteur', 'casemate'], enemies: [gunner({ dmg: 10, pen: 0, mods: { force: 'ricochet', bounces: 3 } })] }));
    expect(segments(l).map((x) => [x.to, x.why])).toEqual([['p:j1', 'aimed'], ['p:j2', 'aimed']]); // un obus par joueur visé, aucun rebond
    expect(l.s.combat!.players.map((p) => p.unit.armor)).toEqual([100, 100]);
  });
  it('un obus de joueur ne touche jamais un joueur', () => {
    const wild = shotCard({ pen: 0, mods: { force: 'ricochet', bounces: 5 } });
    const l = play(fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ armor: 180 })], deck: [wild] }), wild, 'e:1');
    expect(segments(l).every((x) => x.to.startsWith('e:'))).toBe(true);
  });
  it('un tireur tué par le Blindage réactif s’arrête', () => {
    const l = endTurn(tweak(fight({ enemies: [gunner({ dmg: 5, hits: 4 }, { hp: [4, 4] }), foe()] }), (s) => { s.combat!.players[0]!.unit.statuses.reactif = 2; }));
    expect(segments(l)).toHaveLength(2);
    expect(enemy(l, 1).alive).toBe(false);
    expect(mate(l).stats.kills).toBe(1);
  });
  it('un hook sur percée peut tirer à son tour', () => {
    const echo = card([power({ on: 'pierce', perTurn: 1, do: [{ op: 'shot', dmg: 2, ammo: 'apcr', pen: 990, to: 'target' }] })], { type: 'system' });
    const sure = shotCard({ dmg: 9, ammo: 'apcr', pen: 990 });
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

describe('types d’obus et Brèches', () => {
  const one = (fx: Parameters<typeof shotCard>[0], armor: number, prep: Parameters<typeof tweak>[1] = () => {}, tanks: ['demonteur'] | ['billard'] = ['demonteur']) => {
    const id = shotCard(fx);
    return play(tweak(fight({ tanks, enemies: [foe({ armor })], deck: [id] }), prep), id, 'e:1');
  };
  it('Perforant : +25 % de dégâts par tranche de 50 mm au-dessus du blindage ; un Sous-calibré n’en profite pas', () => {
    expect(segments(one({ dmg: 20, pen: 149, ammo: 'ap' }, 100))[0]).toMatchObject({ dmg: 20 });
    expect(segments(one({ dmg: 20, pen: 150, ammo: 'ap' }, 100))[0]).toMatchObject({ dmg: 25, over: 1 });
    expect(segments(one({ dmg: 20, pen: 300, ammo: 'ap' }, 100))[0]).toMatchObject({ dmg: 40, over: 4 });
    expect(segments(one({ dmg: 20, pen: 300, ammo: 'apcr' }, 100))[0]!.dmg).toBe(20);
  });
  it('chaque percée laisse une Brèche, et chaque Brèche ajoute 10 % ; deux pour une Charge creuse, aucune pour un petit calibre', () => {
    const holes = (ammo: 'ap' | 'heat' | 'mg') => enemy(one({ dmg: 1, pen: 100, ammo }, 100)).statuses.breche;
    expect([holes('ap'), holes('heat'), holes('mg')]).toEqual([1, 2, undefined]);
    expect(segments(one({ dmg: 20, pen: 100 }, 100, (s) => { s.combat!.enemies[0]!.statuses.breche = 5; }))[0]!.dmg).toBe(30);
  });
  it('Explosif : la moitié des dégâts sans percer, 20 mm arrachés à chaque impact, aucun rebond', () => {
    const l = one({ dmg: 20, pen: 0, ammo: 'he' }, 200, () => {}, ['billard']);
    expect(segments(l)).toHaveLength(1);
    expect(segments(l)[0]).toMatchObject({ result: 'ricochet', dmg: 10 });
    expect(enemy(l)).toMatchObject({ hp: 90, armor: 160 }); // usure et arrachage
    expect(enemy(one({ dmg: 20, pen: 200, ammo: 'he' }, 200))).toMatchObject({ hp: 80, armor: 180 });
  });
  it('Charge creuse : ignore le Renfort et ne rebondit pas', () => {
    expect(enemy(one({ dmg: 20, pen: 200, ammo: 'heat' }, 200, (s) => { s.combat!.enemies[0]!.plating = 15; }))).toMatchObject({ hp: 80, plating: 15 });
    expect(segments(one({ dmg: 20, pen: 0, ammo: 'heat' }, 200, () => {}, ['billard']))).toHaveLength(1);
  });
  it('Incendiaire : 2 Incendie, plus un par Brèche déjà ouverte s’il perce', () => {
    const fire = (pen: number) => enemy(one({ dmg: 1, pen, ammo: 'fire' }, 200, (s) => { s.combat!.enemies[0]!.statuses.breche = 3; })).statuses.incendie;
    expect([fire(0), fire(200)]).toEqual([2, 5]);
  });
  it('petit calibre : la Cadence allonge la rafale, un ricochet n’use que 5 mm', () => {
    const l = one({ dmg: 1, pen: 0, hits: 3, ammo: 'mg' }, 200, (s) => { s.combat!.players[0]!.unit.statuses.cadence = 2; });
    expect(segments(l)).toHaveLength(5);
    expect(enemy(l).armor).toBe(175);
  });
  it('pierceBounces : un obus qui a percé peut encore rebondir', () => {
    const magic = card([mods({ pierceBounces: 1 })]), sure = shotCard({ dmg: 10, pen: 500 });
    const l = play(play(fight({ tanks: ['billard'], enemies: [foe({ armor: 100 })], deck: [magic, sure] }), magic), sure, 'e:1');
    expect(segments(l).map((x) => [x.why, x.facing, x.dmg])).toEqual([['aimed', 'front', 10], ['bounce', 'flank', 13]]); // (10 + 2) × 1,1
  });
});
