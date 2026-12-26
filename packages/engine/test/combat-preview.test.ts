/** Prévisions : mêmes chiffres que la résolution, sans toucher à l'état, et utilisables sur une vue. */
import { describe, expect, it } from 'vitest';
import type { Effect, RunState, ShotPreview, TankId } from '../src/types.ts';
import { describeCard, describeEnemyTraits, describeMove, plainText } from '../src/describe.ts';
import { cardNumbers, previewIntent, previewShot, traceShot, traitNumbers } from '../src/preview.ts';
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
  const shell = shotCard({ dmg: 9, pen: 7 });
  it('exemple de référence', () => {
    const l = fight({ tanks: D, enemies: [foe({ armor: 3 }), foe({ armor: 9 })], deck: [shell] });
    expect(look(l, shell, 'e:2')).toEqual({ shells: 1, expected: 5.5, segments: [
      { from: 'p:j1', to: 'e:2', facing: 'front', pen: 7, armor: 9, chance: 30, dmg: 9, reach: 100, why: 'aimed' },
      { from: 'e:2', to: 'e:1', facing: 'flank', pen: 7, armor: 1, chance: 100, dmg: 4, reach: 70, why: 'bounce' },
    ] });
  });
  it('Traversée à 100 %, through à chance partielle : les deux branches', () => {
    const l = fight({ enemies: [foe(), foe({ armor: 9 })], deck: [shell] });
    expect(brief(look(l, shell, 'e:1'))).toEqual([['e:1', 'aimed', 'front', 100, 9, 100], ['e:2', 'through', 'front', 30, 9, 100], ['e:1', 'bounce', 'flank', 100, 4, 70], ['e:2', 'through', 'front', 40, 4, 70]]);
    expect(look(l, shell, 'e:1')!.segments.map((x) => x.from)).toEqual(['p:j1', 'e:1', 'e:2', 'e:1']);
    const drill = shotCard({ dmg: 9, pen: 7, mods: { through: true } });
    const m = fight({ tanks: D, enemies: [foe({ armor: 9 }), foe()], deck: [drill] });
    expect(brief(look(m, drill, 'e:1'))).toEqual([['e:1', 'aimed', 'front', 30, 9, 100], ['e:2', 'through', 'front', 100, 9, 30], ['e:2', 'bounce', 'flank', 100, 4, 70]]);
  });
  it('Billard seul contre un ennemi : l’usure se lit dans la chaîne', () => {
    const l = fight({ tanks: ['billard'], enemies: [foe({ armor: 10 })], deck: [shell] });
    expect(brief(look(l, shell, 'e:1'))).toEqual([
      ['e:1', 'aimed', 'front', 20, 9, 100], ['e:1', 'bounce', 'flank', 80, 11, 80], ['e:1', 'bounce', 'flank', 80, 13, 16], ['e:1', 'bounce', 'flank', 90, 15, 3],
    ]);
  });
  it('Renfort, Fissuré, Fumigène, Visée et tir croisé compris', () => {
    const l = tweak(fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ armor: 9, startPlating: 3, startStatuses: { fissure: 1, fumigene: 1 } })], deck: [shell] }), (s) => {
      s.combat!.enemies[0]!.touchedBy = ['j2'];
      s.combat!.players[0]!.unit.statuses.visee = 1;
    });
    expect(look(l, shell, 'e:1')!.segments[0]).toEqual({ from: 'p:j1', to: 'e:1', facing: 'flank', pen: 8, armor: 4, chance: 70, dmg: 10, reach: 100, why: 'aimed', crossfire: true });
  });
  it('compte ce que la carte fait avant de tirer, et l’énergie d’une carte X', () => {
    const combo = card([
      { op: 'tear', n: 3, to: 'target' }, { op: 'status', id: 'visee', n: 1, to: 'self' }, { op: 'spendParts', n: 2, then: [{ op: 'shot', dmg: { per: 5, of: 'x' }, pen: 5 }] },
    ], { cost: 'X', type: 'shot', target: 'enemy' });
    const l = fight({ tanks: D, enemies: [foe({ armor: 9 })], deck: [combo] });
    expect(look(l, combo, 'e:1')!.segments[0]).toMatchObject({ armor: 6, pen: 6, chance: 50, dmg: 15 });
    expect(segments(play(l, combo, 'e:1'))[0]).toMatchObject({ armor: 6, pen: 6, chance: 50 });
  });
  it('tir sur tous : une chaîne par ennemi ; au hasard : la cible survolée', () => {
    const all = shotCard({ dmg: 5, pen: 99, to: 'foes' }, { target: 'none' });
    const any = shotCard({ dmg: 5, pen: 99, to: 'randomFoe' }, { target: 'none' });
    const l = fight({ tanks: D, enemies: [foe(), foe()], deck: [all, any] });
    expect(brief(look(l, all))!.map((x) => x[0])).toEqual(['e:1', 'e:2']);
    expect(look(l, any)).toBeNull();
    expect(brief(look(l, any, 'e:2'))!.map((x) => x[0])).toEqual(['e:2']);
  });
  it('null sans tir, sans cible valable, hors combat ; marche pour un ravitaillement', () => {
    const none = card([{ op: 'plating', n: 3, to: 'self' }], { target: 'enemy' });
    const flask = potion([{ op: 'shot', dmg: 18, pen: 8 }], 'enemy');
    const l = fight({ tanks: D, enemies: [foe({ armor: 9 })], deck: [none, shell], potions: [flask] });
    expect(look(l, none, 'e:1')).toBeNull();
    expect(look(l, shell)).toBeNull();
    expect(look(l, shell, 'e:7')).toBeNull();
    expect(previewShot(l.s, 'j1', { potion: 0 }, 'e:1')!.segments[0]).toMatchObject({ chance: 40, dmg: 18 });
    expect(previewShot(l.s, 'j1', { potion: 1 }, 'e:1')).toBeNull();
    const { combat: _fini, ...rest } = l.s;
    expect(previewShot(rest as RunState, 'j1', uid(l, shell), 'e:1')).toBeNull();
  });
  it('les probabilités annoncées sont celles qu’on observe', () => {
    const make = (seed: string) => fight({ tanks: ['billard'], enemies: [foe({ armor: 6 }), foe({ armor: 12 })], deck: [shell], seed });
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
    const burst = shotCard({ dmg: 3, pen: 3, hits: 6 });
    const l = tweak(fight({ tanks: ['billard'], enemies: [foe({ armor: 3 })], deck: [burst] }), (s) => { s.combat!.players[0]!.unit.statuses.visee = 8; });
    const p = look(l, burst, 'e:1')!;
    expect(p.segments[0]).toMatchObject({ pen: 11, chance: 100 });
    expect(p).toMatchObject({ shells: 6, next: { pen: 3, chance: 50 } });
    expect(segments(play(l, burst, 'e:1')).filter((x) => x.why === 'aimed').slice(0, 2).map((x) => x.pen)).toEqual([11, 3]);
    // Un seul obus, ou des obus tous pareils : rien à préciser.
    const single = shotCard({});
    expect(look(fight({ enemies: [foe()], deck: [single] }), single, 'e:1')).not.toHaveProperty('next');
    expect(look(fight({ tanks: D, enemies: [foe({ armor: 3 })], deck: [burst] }), burst, 'e:1')).not.toHaveProperty('next');
  });
  it('un second tir de la même carte compte aussi ; le tir croisé, lui, ne sert qu’une fois', () => {
    const twice = card([{ op: 'shot', dmg: 8, pen: 5 }, { op: 'shot', dmg: 8, pen: 5 }], { type: 'shot', target: 'enemy' });
    const l = tweak(fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ armor: 8 })], deck: [twice] }), (s) => { s.combat!.enemies[0]!.touchedBy = ['j2']; });
    expect(look(l, twice, 'e:1')).toMatchObject({ shells: 2, segments: [{ facing: 'flank', chance: 60 }], next: { pen: 5, chance: 20 } });
  });
  it('un tir promis à une issue qu’on ne connaît pas n’est pas annoncé', () => {
    const maybe = card([{ op: 'shot', dmg: 5, pen: 5 }, { op: 'if', c: { k: 'lastShot', is: 'pierce' }, then: [{ op: 'shot', dmg: 50, pen: 99 }] }], { type: 'shot', target: 'enemy' });
    expect(look(fight({ tanks: D, enemies: [foe({ armor: 5 })], deck: [maybe] }), maybe, 'e:1')).toMatchObject({ shells: 1, expected: 2.5 });
  });
  it('les dégâts moyens annoncés sont ceux qu’on observe, rebonds, usure, Renfort et report compris', () => {
    const line = [foe({ armor: 6, hp: [20, 20] }), foe({ armor: 9, hp: [40, 40], startPlating: 6 }), foe({ armor: 2, hp: [12, 12] })];
    const cases: [TankId, string, string | undefined][] = [
      ['billard', shotCard({ dmg: 3, pen: 3, hits: 6 }), 'e:2'],
      ['casemate', shotCard({ dmg: 30, pen: 9 }), 'e:2'],
      ['demonteur', shotCard({ dmg: 9, pen: 6, hits: 4 }), 'e:3'],
      ['casemate', shotCard({ dmg: 8, pen: 7, to: 'foes' }, { target: 'none' }), undefined],
    ];
    const N = 900;
    for (const [tank, id, target] of cases) {
      const make = (seed: string) => tweak(fight({ tanks: [tank], enemies: line, deck: [id], seed }), (s) => { s.combat!.players[0]!.unit.statuses.visee = 4; });
      const { expected } = look(make('x'), id, target)!;
      let sum = 0;
      for (let i = 0; i < N; i++) sum += mate(play(make(`d${i}`), id, target)).stats.dmgDealt;
      expect(Math.abs(sum / N - expected), `${tank} : ${expected} annoncés, ${(sum / N).toFixed(1)} observés`).toBeLessThan(Math.max(0.8, expected * 0.06));
    }
  });
  it('ce que la carte fait après son tir ne déteint pas sur la prévision de ce tir', () => {
    const crack = card([{ op: 'shot', dmg: 10, pen: 99 }, { op: 'status', id: 'fissure', n: 2, to: 'target' }, { op: 'status', id: 'puissance', n: 5, to: 'self' }], { type: 'shot', target: 'enemy' });
    const l = fight({ tanks: D, enemies: [foe()], deck: [crack] });
    expect(look(l, crack, 'e:1')).toMatchObject({ segments: [{ dmg: 10 }], expected: 10 });
    expect(segments(play(l, crack, 'e:1'))[0]!.dmg).toBe(10);
  });
  it('traceShot : la même prévision, sans les dégâts moyens', () => {
    const shell = shotCard({});
    const l = fight({ tanks: D, enemies: [foe({ armor: 9 }), foe()], deck: [shell] });
    const { expected: _moyenne, ...rest } = look(l, shell, 'e:1')!;
    expect(traceShot(l.s, 'j1', uid(l, shell), 'e:1')).toEqual(rest);
  });
});

describe('previewIntent', () => {
  it('dégâts, PEN, nombre d’obus, chance par joueur visé et Renfort', () => {
    const foeId = foe({ moves: [move('fire', [{ op: 'plating', n: 7, to: 'self' }, { op: 'shot', dmg: 8, pen: 7, hits: 3 }], 'attackDefend')], startStatuses: { puissance: 2 } });
    const l = fight({ tanks: D, enemies: [foeId] });
    expect(previewIntent(viewFor(l.s, 'j1'), 'e:1')).toEqual({
      kind: 'attackDefend', targets: ['j1'], plating: 7, shots: { dmg: 10, pen: 7, hits: 3, chance: { j1: 60 } },
      numbers: { dmg: [10], pen: [7], plating: [7], first: [null] },
    });
    expect(segments(endTurn(l))[0]).toMatchObject({ pen: 7, chance: 60 });
  });
  it('compte la fin de tour du joueur : une charge de Déchenillé expire avant le tir', () => {
    const l = tweak(fight({ tanks: D, enemies: [gunner({ pen: 6 })] }), (s) => { s.combat!.players[0]!.unit.statuses = { dechenille: 1 }; });
    expect(previewIntent(l.s, 'e:1').shots!.chance).toEqual({ j1: 50 });
    const m = tweak(l, (s) => { s.combat!.players[0]!.unit.statuses = { dechenille: 2, fumigene: 2 }; });
    expect(previewIntent(m.s, 'e:1').shots!.chance).toEqual({ j1: 60 });
    expect(segments(endTurn(m))[0]!.chance).toBe(60);
  });
  it('compte aussi ce qui arrive au joueur en fin de tour : Panne en main, pouvoirs ; vaut depuis la vue de chacun', () => {
    const rust = card([], { cost: 'unplayable', type: 'malus', ethereal: true, inHand: [{ on: 'turnEnd', do: [{ op: 'armor', n: -1, to: 'self', dur: 'combat' }] }] });
    const l = fight({ tanks: ['demonteur', 'demonteur'], enemies: [gunner({ pen: 6, to: 'foes' })], decks: [[rust], []] });
    expect(previewIntent(viewFor(l.s, 'j1'), 'e:1').shots!.chance).toEqual({ j1: 60, j2: 50 });
    expect(segments(endTurn(l)).map((x) => x.chance)).toEqual([60, 50]);
    expect(previewIntent(viewFor(l.s, 'j2'), 'e:1').shots!.chance).toEqual({ j1: 50, j2: 50 }); // la main d'un allié reste secrète
  });
  it('posture du Rempart, tir sur tous en coop, et coup sans obus', () => {
    const l = fight({ tanks: ['rempart', 'demonteur'], enemies: [gunner({ pen: 8, dmg: 20, to: 'foes' }), foe({ moves: [move('w', [{ op: 'status', id: 'aveugle', n: 1, to: 'target' }], 'debuff')] })] });
    expect(previewIntent(viewFor(l.s, 'j2'), 'e:1')).toEqual({
      kind: 'attack', targets: ['j1', 'j2'], shots: { dmg: 22, pen: 8, hits: 1, chance: { j1: 50, j2: 70 } }, numbers: { dmg: [22], pen: [8], plating: [], first: [null] },
    });
    expect(previewIntent(act(l, { t: 'stance', is: 'face' }).s, 'e:1').shots!.chance.j1).toBe(20);
    expect(previewIntent(l.s, 'e:2')).toEqual({ kind: 'debuff', targets: enemy(l, 2).targets, numbers: { dmg: [], pen: [], plating: [], first: [] } });
  });
  it('un ennemi détruit n’annonce rien', () => {
    const l = tweak(fight({ enemies: [gunner({}), foe()] }), (s) => { s.combat!.enemies[0]!.alive = false; });
    expect(previewIntent(l.s, 'e:1')).toEqual({ kind: 'unknown', targets: [], numbers: { dmg: [], pen: [], plating: [], first: [] } });
  });
  it('salve avec Visée : la PEN de tous les obus, et celle du premier à part', () => {
    const l = fight({ tanks: D, enemies: [gunner({ dmg: 7, pen: 5, hits: 2 }, { startStatuses: { visee: 2 } })] });
    const plan = previewIntent(l.s, 'e:1');
    expect(plan.shots).toEqual({ dmg: 7, pen: 5, hits: 2, chance: { j1: 40 }, first: { player: 'j1', pen: 7, chance: 60 } });
    expect(plan.numbers).toMatchObject({ pen: [5], first: [7] });
    expect(segments(endTurn(l)).map((x) => x.pen)).toEqual([7, 5]);
    expect(previewIntent(fight({ tanks: D, enemies: [gunner({ pen: 5 }, { startStatuses: { visee: 2 } })] }).s, 'e:1').shots).toMatchObject({ pen: 7, chance: { j1: 60 } });
  });
  it('dégâts directs : à l’échelle de l’équipe, annoncés, et chaque nombre à sa place dans le texte', () => {
    const crunch: Effect[] = [
      { op: 'if', c: { k: 'counter', of: 'targetArmor', lte: 3 }, then: [{ op: 'damage', n: 14, to: 'target' }] }, { op: 'shot', dmg: 30, pen: 9 },
    ];
    const l = tweak(fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ moves: [move('croquer', crunch)], startStatuses: { puissance: 5 } })] }), (s) => {
      for (const p of s.combat!.players) p.unit.armor = 3;
    });
    const plan = previewIntent(l.s, 'e:1');
    const [who] = plan.targets;
    expect(plan).toMatchObject({ direct: { [who!]: 15 }, shots: { dmg: 38 }, numbers: { dmg: [15, 38], pen: [9] } });
    expect(plainText(describeMove({ effects: crunch }, 'fr', plan.numbers)).replaceAll('\u00A0', ' '))
      .toBe('Si la cible a au plus 3 Blindage : inflige 15 dégâts directs. Inflige 38 dégâts, PEN 9.');
    const hits = endTurn(l);
    expect(events(hits, 'damage')[0]).toMatchObject({ n: 15, source: 'direct' });
    // Blindage entier : la morsure n'aura pas lieu.
    expect(previewIntent(tweak(l, (s) => { for (const p of s.combat!.players) p.unit.armor = 6; }).s, 'e:1')).not.toHaveProperty('direct');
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
      moves: [move('copie', [{ op: 'if', c: { k: 'counter', of: 'targetPlating', gte: 10 }, then: [{ op: 'plating', n: 20, to: 'self' }], else: [{ op: 'plating', n: 8, to: 'self' }] }, { op: 'shot', dmg: 1, pen: 1 }])],
      startStatuses: { soudure: 3 },
    });
    const l = tweak(fight({ tanks: D, enemies: [copycat] }), (s) => { s.combat!.players[0]!.unit.plating = 14; });
    expect(previewIntent(l.s, 'e:1').plating).toBe(23);
    expect(enemy(endTurn(l)).plating).toBe(23);
    expect(previewIntent(tweak(l, (s) => { s.combat!.players[0]!.unit.plating = 9; }).s, 'e:1').plating).toBe(11);
  });
  it('compte ce que feront à coup sûr les ennemis de gauche, pas ceux de droite, ni leurs tirs', () => {
    const judge = foe({ moves: [move('note', [{ op: 'status', id: 'fissure', n: 2, to: 'target' }, { op: 'status', id: 'puissance', n: 2, to: 'allies' }, { op: 'tear', n: 2, to: 'target' }], 'debuff')] });
    const l = fight({ tanks: D, enemies: [judge, gunner({ dmg: 18, pen: 6 })] });
    const plan = previewIntent(l.s, 'e:2');
    expect(plan.shots).toMatchObject({ dmg: 30, chance: { j1: 70 } });
    const [hit] = segments(endTurn(l));
    expect(hit).toMatchObject({ pen: 6, armor: 4, chance: 70 });
    if (hit!.result === 'pierce') expect(hit!.dmg).toBe(30);
    expect(previewIntent(fight({ tanks: D, enemies: [gunner({ dmg: 18, pen: 6 }), judge] }).s, 'e:1').shots).toMatchObject({ dmg: 18, chance: { j1: 50 } });
    // Un tir de gauche peut ricocher : l'usure qu'il causerait n'est pas promise.
    expect(previewIntent(fight({ tanks: D, enemies: [gunner({ pen: 1 }), gunner({ pen: 6 })] }).s, 'e:2').shots!.chance).toEqual({ j1: 50 });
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
    const mix = card([{ op: 'shot', dmg: 9, pen: 5, onPierce: [{ op: 'plating', n: 4, to: 'self' }] }, { op: 'damage', n: { base: 1, per: 1, of: 'plating' }, to: 'target' }], { type: 'shot', target: 'enemy', cost: 1 });
    const inst = { uid: 'x', id: mix, up: false };
    expect(cardNumbers(null, 'j1', inst)).toEqual({ dmg: [9, 1], pen: [5], plating: [4], first: [null], base: { dmg: [9, 1], pen: [5], plating: [4] }, cost: { base: 1, now: 1 } });
    const l = tweak(fight({ tanks: D, deck: [mix], relics: [relic({ mods: { pen: 1 } })] }), (s) => {
      Object.assign(s.combat!.players[0]!.unit, { plating: 6, statuses: { puissance: 3, enraye: 1, dessoude: 1, visee: 2 } });
      s.combat!.players[0]!.hand[0]!.costThisTurn = 0;
    });
    expect(cardNumbers(viewFor(l.s, 'j1'), 'j1', seat(l).hand[0]!)).toEqual({
      dmg: [9, 7], pen: [8], plating: [3], first: [null], base: { dmg: [9, 7], pen: [5], plating: [4] }, cost: { base: 1, now: 0 },
    });
  });
  it('Visée : comptée si elle sert à tout le tir, sinon annoncée pour le premier obus seulement', () => {
    const aimed = (effects: Effect[], more: Parameters<typeof card>[1] = {}) => {
      const id = card(effects, { type: 'shot', target: 'enemy', ...more });
      const l = tweak(fight({ tanks: D, enemies: [foe(), foe()], deck: [id] }), (s) => { s.combat!.players[0]!.unit.statuses.visee = 8; });
      const nums = cardNumbers(l.s, 'j1', seat(l).hand[0]!);
      return { pen: nums.pen, first: nums.first, text: plainText(describeCard({ id, up: false }, 'fr', nums)).replaceAll('\u00A0', ' ') };
    };
    expect(aimed([{ op: 'shot', dmg: 9, pen: 3 }])).toEqual({ pen: [11], first: [null], text: 'Inflige 9 dégâts, PEN 11.' });
    expect(aimed([{ op: 'shot', dmg: 3, pen: 3, hits: 6 }])).toEqual({ pen: [3], first: [11], text: 'Tire 6 obus de 3 dégâts, PEN 3 (1er obus : PEN 11).' });
    expect(aimed([{ op: 'shot', dmg: 6, pen: 6, to: 'foes' }], { target: 'none' })).toEqual({ pen: [6], first: [14], text: 'Inflige 6 dégâts à tous les ennemis, PEN 6 (1er obus : PEN 14).' });
    expect(aimed([{ op: 'shot', dmg: 8, pen: 5 }, { op: 'shot', dmg: 8, pen: 5 }])).toMatchObject({ pen: [13, 5], first: [null, null] });
    // Deux branches : une seule sera tirée, chacune garde la Visée ; un pouvoir tirera un autre jour.
    expect(aimed([{ op: 'if', c: { k: 'solo' }, then: [{ op: 'shot', dmg: 1, pen: 1 }], else: [{ op: 'shot', dmg: 1, pen: 2 }] }, { op: 'shot', dmg: 1, pen: 3 }]).pen).toEqual([9, 10, 3]);
    expect(aimed([{ op: 'power', hook: { on: 'turnEnd', do: [{ op: 'shot', dmg: 1, pen: 4, to: 'randomFoe' }] } }, { op: 'shot', dmg: 1, pen: 1 }]).pen).toEqual([4, 9]);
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
    const all: Effect[] = [{ op: 'spendAllParts', then: [{ op: 'shot', dmg: { base: 6, per: 3, of: 'x' }, pen: 6 }] }];
    const id = card([mods({}), ...all], { target: 'enemy' });
    const l = tweak(fight({ tanks: D, deck: [id] }), (s) => { s.combat!.players[0]!.parts = 4; });
    expect(cardNumbers(l.s, 'j1', seat(l).hand[0]!).dmg).toEqual([18]);
  });
});
