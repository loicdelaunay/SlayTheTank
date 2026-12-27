/** Prévisions : mêmes chiffres que la résolution, sans toucher à l'état, et utilisables sur une vue. */
import { describe, expect, it } from 'vitest';
import type { Effect, RunState, ShotPreview, TankId } from '../src/types.ts';
import { describeCard, describeEnemyTraits, describeMove, plainText } from '../src/describe.ts';
import { cardNumbers, previewDamage, previewIntent, previewShot, traceShot, traitNumbers } from '../src/preview.ts';
import { CARDS } from '../src/registry.ts';
import { viewFor } from '../src/view.ts';
import {
  act, card, endTurn, enemy, events, fight, foe, gunner, mate, mods, move, play, potion, relic, seat, segments, shotCard, tweak,
} from './combat-lab.ts';

const D = ['demonteur'] as ['demonteur'];
const uid = (l: ReturnType<typeof fight>, id: string): string => seat(l).hand.find((c) => c.id === id)!.uid;
const look = (l: ReturnType<typeof fight>, id: string, target?: string): ShotPreview | null => {
  const before = structuredClone(l.s);
  const out = previewShot(viewFor(l.s, 'j1'), 'j1', uid(l, id), target);
  expect(previewShot(l.s, 'j1', uid(l, id), target)).toEqual(out); // une vue et l'état disent la même chose
  expect(l.s).toEqual(before);
  return out;
};
const brief = (p: ShotPreview | null) => p?.segments.map((x) => [x.to, x.why, x.facing, x.chance, x.dmg, x.reach]);

describe('previewShot', () => {
  const shell = shotCard({ dmg: 9, pen: 140 });
  it('exemple de référence', () => {
    const l = fight({ tanks: D, enemies: [foe({ armor: 60 }), foe({ armor: 180 })], deck: [shell] });
    expect(look(l, shell, 'e:2')).toEqual({ shells: 1, expected: 5, after: { 'e:1': { pierce: 100, miss: 96 }, 'e:2': { pierce: 91, miss: 100 } }, segments: [
      { from: 'p:j1', to: 'e:2', facing: 'front', pen: 140, armor: 180, chance: 20, dmg: 9, reach: 100, why: 'aimed', ammo: 'apcr' },
      { from: 'e:2', to: 'e:1', facing: 'flank', pen: 140, armor: 30, chance: 100, dmg: 4, reach: 80, why: 'bounce', ammo: 'apcr' },
    ] });
  });
  it('Traversée avec 100 mm de marge, through à chance partielle : les deux branches', () => {
    const l = fight({ enemies: [foe(), foe({ armor: 180 })], deck: [shell] });
    expect(brief(look(l, shell, 'e:1'))).toEqual([['e:1', 'aimed', 'front', 100, 9, 100], ['e:2', 'through', 'front', 20, 9, 100], ['e:1', 'bounce', 'flank', 100, 4, 80], ['e:2', 'through', 'front', 60, 4, 80]]);
    expect(look(l, shell, 'e:1')!.segments.map((x) => x.from)).toEqual(['p:j1', 'e:1', 'e:2', 'e:1']);
    const drill = shotCard({ dmg: 9, pen: 140, mods: { through: true } });
    const m = fight({ tanks: D, enemies: [foe({ armor: 180 }), foe()], deck: [drill] });
    expect(brief(look(m, drill, 'e:1'))).toEqual([['e:1', 'aimed', 'front', 20, 9, 100], ['e:2', 'through', 'front', 100, 9, 20], ['e:2', 'bounce', 'flank', 100, 4, 80]]);
  });
  it('Billard seul contre un ennemi : l’usure se lit dans la chaîne', () => {
    const l = fight({ tanks: ['billard'], enemies: [foe({ armor: 360 })], deck: [shell] });
    expect(brief(look(l, shell, 'e:1'))).toEqual([
      ['e:1', 'aimed', 'front', 0, 9, 100], ['e:1', 'bounce', 'flank', 40, 11, 100], ['e:1', 'bounce', 'flank', 60, 13, 60], ['e:1', 'bounce', 'flank', 80, 15, 24],
    ]);
  });
  it('Renfort, Fissuré, Fumigène, Visée et tir croisé compris', () => {
    const l = tweak(fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ armor: 180, startPlating: 3, startStatuses: { fissure: 1, fumigene: 1 } })], deck: [shell] }), (s) => {
      s.combat!.enemies[0]!.touchedBy = ['j2'];
      s.combat!.players[0]!.unit.statuses.visee = 20;
    });
    expect(look(l, shell, 'e:1')!.segments[0]).toEqual({ from: 'p:j1', to: 'e:1', facing: 'flank', pen: 120, armor: 90, chance: 100, dmg: 10, reach: 100, why: 'aimed', crossfire: true, ammo: 'apcr' });
  });
  it('compte ce que la carte fait avant de tirer, et l’énergie d’une carte X', () => {
    const combo = card([
      { op: 'tear', n: 60, to: 'target' }, { op: 'status', id: 'visee', n: 20, to: 'self' }, { op: 'spendParts', n: 2, then: [{ op: 'shot', dmg: { per: 5, of: 'x' }, pen: 100 }] },
    ], { cost: 'X', type: 'shot', target: 'enemy' });
    const l = fight({ tanks: D, enemies: [foe({ armor: 180 })], deck: [combo] });
    expect(look(l, combo, 'e:1')!.segments[0]).toMatchObject({ armor: 120, pen: 120, chance: 100, dmg: 15 });
    expect(segments(play(l, combo, 'e:1'))[0]).toMatchObject({ armor: 120, pen: 120, chance: 100 });
  });
  it('tir sur tous : une chaîne par ennemi ; au hasard : la cible survolée', () => {
    const all = shotCard({ dmg: 5, ammo: 'apcr', pen: 990, to: 'foes' }, { target: 'none' });
    const any = shotCard({ dmg: 5, ammo: 'apcr', pen: 990, to: 'randomFoe' }, { target: 'none' });
    const l = fight({ tanks: D, enemies: [foe(), foe()], deck: [all, any] });
    expect(brief(look(l, all))!.map((x) => x[0])).toEqual(['e:1', 'e:2']);
    expect(look(l, any)).toBeNull();
    expect(brief(look(l, any, 'e:2'))!.map((x) => x[0])).toEqual(['e:2']);
  });
  it('null sans tir, sans cible valable, hors combat ; marche pour un ravitaillement', () => {
    const none = card([{ op: 'plating', n: 3, to: 'self' }], { target: 'enemy' });
    const flask = potion([{ op: 'shot', dmg: 18, pen: 160 }], 'enemy');
    const l = fight({ tanks: D, enemies: [foe({ armor: 180 })], deck: [none, shell], potions: [flask] });
    expect(look(l, none, 'e:1')).toBeNull();
    expect(look(l, shell)).toBeNull();
    expect(look(l, shell, 'e:7')).toBeNull();
    expect(previewShot(l.s, 'j1', { potion: 0 }, 'e:1')!.segments[0]).toMatchObject({ chance: 60, dmg: 18 });
    expect(previewShot(l.s, 'j1', { potion: 1 }, 'e:1')).toBeNull();
    const { combat: _fini, ...rest } = l.s;
    expect(previewShot(rest as RunState, 'j1', uid(l, shell), 'e:1')).toBeNull();
  });
  it('les probabilités annoncées sont celles qu’on observe', () => {
    const make = (seed: string) => fight({ tanks: ['billard'], enemies: [foe({ armor: 120 }), foe({ armor: 240 })], deck: [shell], seed });
    const plan = look(make('x'), shell, 'e:2')!.segments;
    const seen = plan.map(() => ({ reached: 0, pierced: 0 }));
    const N = 800;
    for (let i = 0; i < N; i++) segments(play(make(`p${i}`), shell, 'e:2')).forEach((x, k) => {
      expect([x.to, x.chance, x.facing]).toEqual([plan[k]!.to, plan[k]!.chance, plan[k]!.facing]);
      seen[k]!.reached++;
      if (x.result === 'pierce') seen[k]!.pierced++;
    });
    plan.forEach((x, k) => {
      expect(Math.abs((seen[k]!.reached / N) * 100 - x.reach)).toBeLessThan(6);
      if (seen[k]!.reached > 100) expect(Math.abs((seen[k]!.pierced / seen[k]!.reached) * 100 - x.chance)).toBeLessThan(10);
    });
  });
});

describe('obus multiples', () => {
  it('compte les obus, et dit ce que valent les suivants quand la Visée ne sert qu’au premier', () => {
    const burst = shotCard({ dmg: 3, pen: 60, hits: 6 });
    const l = tweak(fight({ tanks: ['billard'], enemies: [foe({ armor: 90 })], deck: [burst] }), (s) => { s.combat!.players[0]!.unit.statuses.visee = 160; });
    const p = look(l, burst, 'e:1')!;
    expect(p.segments[0]).toMatchObject({ pen: 220, chance: 100 });
    expect(p).toMatchObject({ shells: 6, next: { pen: 60, chance: 40 } });
    expect(segments(play(l, burst, 'e:1')).filter((x) => x.why === 'aimed').slice(0, 2).map((x) => x.pen)).toEqual([220, 60]);
    // Un seul obus, ou des obus tous pareils : rien à préciser.
    const single = shotCard({});
    expect(look(fight({ enemies: [foe()], deck: [single] }), single, 'e:1')).not.toHaveProperty('next');
    expect(look(fight({ tanks: D, enemies: [foe({ armor: 60 })], deck: [burst] }), burst, 'e:1')).not.toHaveProperty('next');
  });
  it('un second tir de la même carte compte aussi ; le tir croisé, lui, ne sert qu’une fois', () => {
    const twice = card([{ op: 'shot', dmg: 8, pen: 100 }, { op: 'shot', dmg: 8, pen: 100 }], { type: 'shot', target: 'enemy' });
    const l = tweak(fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ armor: 130 })], deck: [twice] }), (s) => { s.combat!.enemies[0]!.touchedBy = ['j2']; });
    expect(look(l, twice, 'e:1')).toMatchObject({ shells: 2, segments: [{ facing: 'flank', chance: 100 }], next: { pen: 100, chance: 40 } });
  });
  it('un tir promis à une issue qu’on ne connaît pas n’est pas annoncé', () => {
    const maybe = card([{ op: 'shot', dmg: 5, pen: 100 }, { op: 'if', c: { k: 'lastShot', is: 'pierce' }, then: [{ op: 'shot', dmg: 50, ammo: 'apcr', pen: 990 }] }], { type: 'shot', target: 'enemy' });
    expect(look(fight({ tanks: D, enemies: [foe({ armor: 125 })], deck: [maybe] }), maybe, 'e:1')).toMatchObject({ shells: 1, expected: 2.5 });
  });
  it('les dégâts moyens annoncés sont ceux qu’on observe, rebonds, usure, Renfort et report compris', () => {
    const line = [foe({ armor: 120, hp: [20, 20] }), foe({ armor: 180, hp: [40, 40], startPlating: 6 }), foe({ armor: 40, hp: [12, 12] })];
    const cases: [TankId, string, string | undefined][] = [
      ['billard', shotCard({ dmg: 3, pen: 60, hits: 6 }), 'e:2'],
      ['casemate', shotCard({ dmg: 30, pen: 180 }), 'e:2'],
      ['demonteur', shotCard({ dmg: 9, pen: 120, hits: 4 }), 'e:3'],
      ['casemate', shotCard({ dmg: 8, pen: 140, to: 'foes' }, { target: 'none' }), undefined],
    ];
    const N = 900;
    for (const [tank, id, target] of cases) {
      const make = (seed: string) => tweak(fight({ tanks: [tank], enemies: line, deck: [id], seed }), (s) => { s.combat!.players[0]!.unit.statuses.visee = 80; });
      const { expected } = look(make('x'), id, target)!;
      let sum = 0;
      for (let i = 0; i < N; i++) sum += mate(play(make(`d${i}`), id, target)).stats.dmgDealt;
      expect(Math.abs(sum / N - expected), `${tank} : ${expected} annoncés, ${(sum / N).toFixed(1)} observés`).toBeLessThan(Math.max(0.8, expected * 0.06));
    }
  });
  it('ce que la carte fait après son tir ne déteint pas sur la prévision de ce tir', () => {
    const crack = card([{ op: 'shot', dmg: 10, ammo: 'apcr', pen: 990 }, { op: 'status', id: 'fissure', n: 2, to: 'target' }, { op: 'status', id: 'puissance', n: 5, to: 'self' }], { type: 'shot', target: 'enemy' });
    const l = fight({ tanks: D, enemies: [foe()], deck: [crack] });
    expect(look(l, crack, 'e:1')).toMatchObject({ segments: [{ dmg: 10 }], expected: 10 });
    expect(segments(play(l, crack, 'e:1'))[0]!.dmg).toBe(10);
  });
  it('PV restants : si tout perce, et si seul le sûr perce ; rebonds, Brèches et destruction compris', () => {
    const risky = shotCard({ dmg: 10, pen: 100 });
    const l = fight({ tanks: D, enemies: [foe({ armor: 120, hp: [30, 30] }), foe({ hp: [30, 30] })], deck: [risky] });
    // 60 % de percer le premier ; sinon l'obus file sur le second, à moitié dégâts.
    expect(look(l, risky, 'e:1')!.after).toEqual({ 'e:1': { pierce: 20, miss: 30 }, 'e:2': { pierce: 30, miss: 25 } });
    const burst = shotCard({ dmg: 10, pen: 100, hits: 3 });
    expect(look(fight({ tanks: D, enemies: [foe({ hp: [40, 40] })], deck: [burst] }), burst, 'e:1')!.after).toEqual({ 'e:1': { pierce: 7 } }); // 10 + 11 + 12
    expect(look(fight({ tanks: D, enemies: [foe({ hp: [9, 9] })], deck: [risky] }), risky, 'e:1')!.after).toEqual({ 'e:1': { pierce: 0 } });
  });
  it('previewDamage : dégâts directs et mines, sans obus', () => {
    const boom = card([{ op: 'status', id: 'mine', n: 2, to: 'target' }, { op: 'detonate', to: 'target' }], { target: 'enemy' }), quiet = card([{ op: 'draw', n: 1 }]);
    const l = fight({ tanks: D, enemies: [foe({ hp: [50, 50] }), foe()], deck: [boom, quiet] }), before = structuredClone(l.s);
    expect(previewDamage(viewFor(l.s, 'j1'), 'j1', uid(l, boom), 'e:1')).toEqual({ 'e:1': { pierce: 30 } });
    expect(previewDamage(l.s, 'j1', uid(l, quiet))).toBeNull();
    expect(l.s).toEqual(before);
  });
  it('traceShot : la même prévision, sans les dégâts moyens', () => {
    const shell = shotCard({});
    const l = fight({ tanks: D, enemies: [foe({ armor: 180 }), foe()], deck: [shell] });
    const { expected: _moyenne, after: _pv, ...rest } = look(l, shell, 'e:1')!;
    expect(traceShot(l.s, 'j1', uid(l, shell), 'e:1')).toEqual(rest);
  });
});

describe('previewIntent', () => {
  it('dégâts, PEN, nombre d’obus, chance par joueur visé et Renfort', () => {
    const foeId = foe({ moves: [move('fire', [{ op: 'plating', n: 7, to: 'self' }, { op: 'shot', dmg: 8, pen: 100, hits: 3 }], 'attackDefend')], startStatuses: { puissance: 2 } });
    const l = fight({ tanks: D, enemies: [foeId] });
    expect(previewIntent(viewFor(l.s, 'j1'), 'e:1')).toEqual({
      kind: 'attackDefend', targets: ['j1'], plating: 7, shots: { dmg: 10, pen: 100, hits: 3, chance: { j1: 60 } },
      numbers: { dmg: [10], pen: [100], plating: [7], first: [null] },
    });
    expect(segments(endTurn(l))[0]).toMatchObject({ pen: 100, chance: 60 });
  });
  it('compte la fin de tour du joueur : une charge de Déchenillé expire avant le tir', () => {
    const l = tweak(fight({ tanks: D, enemies: [gunner({ pen: 100 })] }), (s) => { s.combat!.players[0]!.unit.statuses = { dechenille: 1 }; });
    expect(previewIntent(l.s, 'e:1').shots!.chance).toEqual({ j1: 60 });
    const m = tweak(l, (s) => { s.combat!.players[0]!.unit.statuses = { dechenille: 2, fumigene: 2 }; });
    expect(previewIntent(m.s, 'e:1').shots!.chance).toEqual({ j1: 100 });
    expect(segments(endTurn(m))[0]!.chance).toBe(100);
  });
  it('compte aussi ce qui arrive au joueur en fin de tour : Panne en main, pouvoirs ; vaut depuis la vue de chacun', () => {
    const rust = card([], { cost: 'unplayable', type: 'malus', ethereal: true, inHand: [{ on: 'turnEnd', do: [{ op: 'armor', n: -20, to: 'self', dur: 'combat' }] }] });
    const l = fight({ tanks: ['demonteur', 'demonteur'], enemies: [gunner({ pen: 100, to: 'foes' })], decks: [[rust], []] });
    expect(previewIntent(viewFor(l.s, 'j1'), 'e:1').shots!.chance).toEqual({ j1: 100, j2: 60 });
    expect(segments(endTurn(l)).map((x) => x.chance)).toEqual([100, 60]);
    expect(previewIntent(viewFor(l.s, 'j2'), 'e:1').shots!.chance).toEqual({ j1: 60, j2: 60 }); // la main d'un allié reste secrète
  });
  it('posture du Rempart, tir sur tous en coop, et coup sans obus', () => {
    const l = fight({ tanks: ['rempart', 'demonteur'], enemies: [gunner({ pen: 140, dmg: 20, to: 'foes' }), foe({ moves: [move('w', [{ op: 'status', id: 'aveugle', n: 1, to: 'target' }], 'debuff')] })] });
    expect(previewIntent(viewFor(l.s, 'j2'), 'e:1')).toEqual({
      kind: 'attack', targets: ['j1', 'j2'], shots: { dmg: 22, pen: 140, hits: 1, chance: { j1: 60, j2: 100 } }, numbers: { dmg: [22], pen: [140], plating: [], first: [null] },
    });
    expect(previewIntent(act(l, { t: 'stance', is: 'face' }).s, 'e:1').shots!.chance.j1).toBe(0);
    expect(previewIntent(l.s, 'e:2')).toEqual({ kind: 'debuff', targets: enemy(l, 2).targets, numbers: { dmg: [], pen: [], plating: [], first: [] } });
  });
  it('un ennemi détruit n’annonce rien', () => {
    const l = tweak(fight({ enemies: [gunner({}), foe()] }), (s) => { s.combat!.enemies[0]!.alive = false; });
    expect(previewIntent(l.s, 'e:1')).toEqual({ kind: 'unknown', targets: [], numbers: { dmg: [], pen: [], plating: [], first: [] } });
  });
  it('salve avec Visée : la PEN de tous les obus, et celle du premier à part', () => {
    const l = fight({ tanks: D, enemies: [gunner({ dmg: 7, pen: 100, hits: 2 }, { startStatuses: { visee: 40 } })] });
    const plan = previewIntent(l.s, 'e:1');
    expect(plan.shots).toEqual({ dmg: 7, pen: 100, hits: 2, chance: { j1: 60 }, first: { player: 'j1', pen: 140, chance: 100 } });
    expect(plan.numbers).toMatchObject({ pen: [100], first: [140] });
    expect(segments(endTurn(l)).map((x) => x.pen)).toEqual([140, 100]);
    expect(previewIntent(fight({ tanks: D, enemies: [gunner({ pen: 100 }, { startStatuses: { visee: 40 } })] }).s, 'e:1').shots).toMatchObject({ pen: 140, chance: { j1: 100 } });
  });
  it('dégâts directs : à l’échelle de l’équipe, annoncés, et chaque nombre à sa place dans le texte', () => {
    const crunch: Effect[] = [
      { op: 'if', c: { k: 'counter', of: 'targetArmor', lte: 60 }, then: [{ op: 'damage', n: 14, to: 'target' }] }, { op: 'shot', dmg: 30, pen: 180 },
    ];
    const l = tweak(fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ moves: [move('croquer', crunch)], startStatuses: { puissance: 5 } })] }), (s) => {
      for (const p of s.combat!.players) p.unit.armor = 60;
    });
    const plan = previewIntent(l.s, 'e:1');
    const [who] = plan.targets;
    expect(plan).toMatchObject({ direct: { [who!]: 15 }, shots: { dmg: 38 }, numbers: { dmg: [15, 38], pen: [180] } });
    expect(plainText(describeMove({ effects: crunch }, 'fr', plan.numbers)).replaceAll('\u00A0', ' '))
      .toBe('Si la cible a au plus 60 mm de Blindage : inflige 15 dégâts directs. Inflige 38 dégâts, PEN 180 mm.');
    const hits = endTurn(l);
    expect(events(hits, 'damage')[0]).toMatchObject({ n: 15, source: 'direct' });
    // Blindage entier : la morsure n'aura pas lieu.
    expect(previewIntent(tweak(l, (s) => { for (const p of s.combat!.players) p.unit.armor = 120; }).s, 'e:1')).not.toHaveProperty('direct');
  });
  it('réactions d’un ennemi : leurs dégâts directs suivent aussi la taille de l’équipe', () => {
    const ball = foe({ hooks: [{ on: 'deflect', do: [{ op: 'damage', n: 4, to: 'target' }] }] });
    const l = fight({ tanks: ['demonteur', 'demonteur', 'demonteur'], enemies: [ball] });
    expect(traitNumbers(l.s, 'e:1').dmg).toEqual([6]); // 4 × 1,5
    expect(plainText(describeEnemyTraits(ball, 'fr', traitNumbers(l.s, 'e:1')))).toContain('inflige 6 dégâts directs au tireur');
    const miss = shotCard({ mods: { force: 'ricochet' } });
    const m = play(tweak(l, (s) => { s.combat!.players[0]!.hand = [{ uid: 'z', id: miss, up: false }]; }), miss, 'e:1');
    expect(events(m, 'damage')).toMatchObject([{ unit: 'p:j1', n: 6 }]);
  });
  it('une condition sur la cible est jugée sur le joueur visé, et la Soudure s’ajoute au Renfort annoncé', () => {
    const copycat = foe({
      moves: [move('copie', [{ op: 'if', c: { k: 'counter', of: 'targetPlating', gte: 10 }, then: [{ op: 'plating', n: 20, to: 'self' }], else: [{ op: 'plating', n: 8, to: 'self' }] }, { op: 'shot', dmg: 1, pen: 20 }])],
      startStatuses: { soudure: 3 },
    });
    const l = tweak(fight({ tanks: D, enemies: [copycat] }), (s) => { s.combat!.players[0]!.unit.plating = 14; });
    expect(previewIntent(l.s, 'e:1').plating).toBe(23);
    expect(enemy(endTurn(l)).plating).toBe(23);
    expect(previewIntent(tweak(l, (s) => { s.combat!.players[0]!.unit.plating = 9; }).s, 'e:1').plating).toBe(11);
  });
  it('compte ce que feront à coup sûr les ennemis de gauche, pas ceux de droite, ni leurs tirs', () => {
    const judge = foe({ moves: [move('note', [{ op: 'status', id: 'fissure', n: 2, to: 'target' }, { op: 'status', id: 'puissance', n: 2, to: 'allies' }, { op: 'tear', n: 40, to: 'target' }], 'debuff')] });
    const l = fight({ tanks: D, enemies: [judge, gunner({ dmg: 18, pen: 60 })] });
    const plan = previewIntent(l.s, 'e:2');
    expect(plan.shots).toMatchObject({ dmg: 30, chance: { j1: 60 } });
    const [hit] = segments(endTurn(l));
    expect(hit).toMatchObject({ pen: 60, armor: 80, chance: 60 });
    if (hit!.result === 'pierce') expect(hit!.dmg).toBe(30);
    expect(previewIntent(fight({ tanks: D, enemies: [gunner({ dmg: 18, pen: 60 }), judge] }).s, 'e:1').shots).toMatchObject({ dmg: 18, chance: { j1: 0 } });
    // Un tir de gauche peut ricocher : l'usure qu'il causerait n'est pas promise.
    expect(previewIntent(fight({ tanks: D, enemies: [gunner({ pen: 20 }), gunner({ pen: 120 })] }).s, 'e:2').shots!.chance).toEqual({ j1: 100 });
  });
  it('un ennemi que le feu achèvera montre quand même ce qu’il prépare ; un voisin déjà condamné n’aide plus', () => {
    const cheer = foe({ hp: [2, 2], moves: [move('hourra', [{ op: 'status', id: 'puissance', n: 5, to: 'allies' }], 'buff')] });
    const l = tweak(fight({ tanks: D, enemies: [cheer, gunner({ dmg: 10 })] }), (s) => { for (const e of s.combat!.enemies) { e.hp = 2; e.statuses.incendie = 3; } });
    expect(previewIntent(l.s, 'e:2').shots).toMatchObject({ dmg: 10 }); // il ne tirera pas, mais son plan reste lisible
    const m = tweak(l, (s) => { s.combat!.enemies[1]!.statuses = {}; });
    expect(previewIntent(m.s, 'e:2').shots).toMatchObject({ dmg: 10 });
    expect(segments(endTurn(m))[0]).toMatchObject({ dmg: 10 });
  });
});

describe('cardNumbers', () => {
  it('sans combat : valeurs imprimées ; en combat : modificateurs et compteurs', () => {
    const mix = card([{ op: 'shot', dmg: 9, pen: 100, onPierce: [{ op: 'plating', n: 4, to: 'self' }] }, { op: 'damage', n: { base: 1, per: 1, of: 'plating' }, to: 'target' }], { type: 'shot', target: 'enemy', cost: 1 });
    const inst = { uid: 'x', id: mix, up: false };
    expect(cardNumbers(null, 'j1', inst)).toEqual({ dmg: [9, 1], pen: [100], plating: [4], first: [null], base: { dmg: [9, 1], pen: [100], plating: [4] }, cost: { base: 1, now: 1 } });
    const l = tweak(fight({ tanks: D, deck: [mix], relics: [relic({ mods: { pen: 20 } })] }), (s) => {
      Object.assign(s.combat!.players[0]!.unit, { plating: 6, statuses: { puissance: 3, enraye: 1, dessoude: 1, visee: 40 } });
      s.combat!.players[0]!.hand[0]!.costThisTurn = 0;
    });
    expect(cardNumbers(viewFor(l.s, 'j1'), 'j1', seat(l).hand[0]!)).toEqual({
      dmg: [9, 7], pen: [160], plating: [3], first: [null], base: { dmg: [9, 7], pen: [100], plating: [4] }, cost: { base: 1, now: 0 },
    });
  });
  it('Visée : comptée si elle sert à tout le tir, sinon annoncée pour le premier obus seulement', () => {
    const aimed = (effects: Effect[], more: Parameters<typeof card>[1] = {}) => {
      const id = card(effects, { type: 'shot', target: 'enemy', ...more });
      const l = tweak(fight({ tanks: D, enemies: [foe(), foe()], deck: [id] }), (s) => { s.combat!.players[0]!.unit.statuses.visee = 160; });
      const nums = cardNumbers(l.s, 'j1', seat(l).hand[0]!);
      return { pen: nums.pen, first: nums.first, text: plainText(describeCard({ id, up: false }, 'fr', nums)).replaceAll('\u00A0', ' ') };
    };
    expect(aimed([{ op: 'shot', dmg: 9, pen: 60 }])).toEqual({ pen: [220], first: [null], text: 'Perforant. Inflige 9 dégâts, PEN 220 mm.' });
    expect(aimed([{ op: 'shot', dmg: 3, pen: 60, hits: 6 }])).toEqual({ pen: [60], first: [220], text: 'Perforant. Tire 6 obus de 3 dégâts, PEN 60 mm (1er obus : 220 mm).' });
    expect(aimed([{ op: 'shot', dmg: 6, pen: 120, to: 'foes' }], { target: 'none' })).toEqual({ pen: [120], first: [280], text: 'Perforant. Inflige 6 dégâts à tous les ennemis, PEN 120 mm (1er obus : 280 mm).' });
    expect(aimed([{ op: 'shot', dmg: 8, pen: 100 }, { op: 'shot', dmg: 8, pen: 100 }])).toMatchObject({ pen: [260, 100], first: [null, null] });
    // Deux branches : une seule sera tirée, chacune garde la Visée ; un pouvoir tirera un autre jour.
    expect(aimed([{ op: 'if', c: { k: 'solo' }, then: [{ op: 'shot', dmg: 1, pen: 20 }], else: [{ op: 'shot', dmg: 1, pen: 40 }] }, { op: 'shot', dmg: 1, pen: 60 }]).pen).toEqual([180, 200, 60]);
    expect(aimed([{ op: 'power', hook: { on: 'turnEnd', do: [{ op: 'shot', dmg: 1, pen: 80, to: 'randomFoe' }] } }, { op: 'shot', dmg: 1, pen: 20 }]).pen).toEqual([80, 180]);
  });
  it('suit l’ordre de lecture de describeCard, pour toutes les cartes du jeu', () => {
    const fixed = (effects: unknown): boolean => !JSON.stringify(effects).includes('"per"');
    let checked = 0;
    for (const def of Object.values(CARDS)) {
      if (def.id.startsWith('t-card') || !fixed([def.effects, def.inHand])) continue;
      const inst = { uid: 'x', id: def.id, up: false };
      expect([def.id, describeCard(inst, 'fr', cardNumbers(null, 'j1', inst))]).toEqual([def.id, describeCard(inst, 'fr')]);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });
  it('une carte qui dépense ses Pièces compte celles qu’on a', () => {
    const all: Effect[] = [{ op: 'spendAllParts', then: [{ op: 'shot', dmg: { base: 6, per: 3, of: 'x' }, pen: 120 }] }];
    const id = card([mods({}), ...all], { target: 'enemy' });
    const l = tweak(fight({ tanks: D, deck: [id] }), (s) => { s.combat!.players[0]!.parts = 4; });
    expect(cardNumbers(l.s, 'j1', seat(l).hand[0]!).dmg).toEqual([18]);
  });
});
