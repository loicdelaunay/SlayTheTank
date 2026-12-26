/** Prévisions : mêmes chiffres que la résolution, sans toucher à l'état, et utilisables sur une vue. */
import { describe, expect, it } from 'vitest';
import type { Effect, RunState, ShotPreview } from '../src/types.ts';
import { describeCard } from '../src/describe.ts';
import { cardNumbers, previewIntent, previewShot } from '../src/preview.ts';
import { CARDS } from '../src/registry.ts';
import { viewFor } from '../src/view.ts';
import { act, card, endTurn, enemy, fight, foe, gunner, mods, move, play, potion, relic, seat, segments, shotCard, tweak } from './combat-lab.ts';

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
    expect(look(l, shell, 'e:2')).toEqual({ segments: [
      { to: 'e:2', facing: 'front', pen: 7, armor: 9, chance: 30, dmg: 9, reach: 100, why: 'aimed' },
      { to: 'e:1', facing: 'flank', pen: 7, armor: 1, chance: 100, dmg: 4, reach: 70, why: 'bounce' },
    ] });
  });
  it('Traversée à 100 %, through à chance partielle : les deux branches', () => {
    const l = fight({ enemies: [foe(), foe({ armor: 9 })], deck: [shell] });
    expect(brief(look(l, shell, 'e:1'))).toEqual([['e:1', 'aimed', 'front', 100, 9, 100], ['e:2', 'through', 'front', 30, 9, 100], ['e:1', 'bounce', 'flank', 100, 4, 70], ['e:2', 'through', 'front', 40, 4, 70]]);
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
    expect(look(l, shell, 'e:1')!.segments[0]).toEqual({ to: 'e:1', facing: 'flank', pen: 8, armor: 4, chance: 70, dmg: 10, reach: 100, why: 'aimed', crossfire: true });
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

describe('previewIntent', () => {
  it('dégâts, PEN, nombre d’obus, chance par joueur visé et Renfort', () => {
    const foeId = foe({ moves: [move('fire', [{ op: 'plating', n: 7, to: 'self' }, { op: 'shot', dmg: 8, pen: 7, hits: 3 }], 'attackDefend')], startStatuses: { puissance: 2 } });
    const l = fight({ tanks: D, enemies: [foeId] });
    expect(previewIntent(viewFor(l.s, 'j1'), 'e:1')).toEqual({ kind: 'attackDefend', targets: ['j1'], plating: 7, shots: { dmg: 10, pen: 7, hits: 3, chance: { j1: 60 } } });
    expect(segments(endTurn(l))[0]).toMatchObject({ pen: 7, chance: 60 });
  });
  it('compte la fin de tour du joueur : une charge de Déchenillé expire avant le tir', () => {
    const l = tweak(fight({ tanks: D, enemies: [gunner({ pen: 6 })] }), (s) => { s.combat!.players[0]!.unit.statuses = { dechenille: 1 }; });
    expect(previewIntent(l.s, 'e:1').shots!.chance).toEqual({ j1: 50 });
    const m = tweak(l, (s) => { s.combat!.players[0]!.unit.statuses = { dechenille: 2, fumigene: 2 }; });
    expect(previewIntent(m.s, 'e:1').shots!.chance).toEqual({ j1: 60 });
    expect(segments(endTurn(m))[0]!.chance).toBe(60);
  });
  it('posture du Rempart, tir sur tous en coop, et coup sans obus', () => {
    const l = fight({ tanks: ['rempart', 'demonteur'], enemies: [gunner({ pen: 8, dmg: 20, to: 'foes' }), foe({ moves: [move('w', [{ op: 'status', id: 'aveugle', n: 1, to: 'target' }], 'debuff')] })] });
    expect(previewIntent(viewFor(l.s, 'j2'), 'e:1')).toEqual({ kind: 'attack', targets: ['j1', 'j2'], shots: { dmg: 25, pen: 8, hits: 1, chance: { j1: 50, j2: 70 } } });
    expect(previewIntent(act(l, { t: 'stance', is: 'face' }).s, 'e:1').shots!.chance.j1).toBe(20);
    expect(previewIntent(l.s, 'e:2')).toEqual({ kind: 'debuff', targets: enemy(l, 2).targets });
  });
  it('un ennemi détruit n’annonce rien', () => {
    const l = tweak(fight({ enemies: [gunner({}), foe()] }), (s) => { s.combat!.enemies[0]!.alive = false; });
    expect(previewIntent(l.s, 'e:1')).toEqual({ kind: 'unknown', targets: [] });
  });
});

describe('cardNumbers', () => {
  it('sans combat : valeurs imprimées ; en combat : modificateurs et compteurs', () => {
    const mix = card([{ op: 'shot', dmg: 9, pen: 5, onPierce: [{ op: 'plating', n: 4, to: 'self' }] }, { op: 'damage', n: { base: 1, per: 1, of: 'plating' }, to: 'target' }], { type: 'shot', target: 'enemy', cost: 1 });
    const inst = { uid: 'x', id: mix, up: false };
    expect(cardNumbers(null, 'j1', inst)).toEqual({ dmg: [9, 1], pen: [5], plating: [4], base: { dmg: [9, 1], pen: [5], plating: [4] }, cost: { base: 1, now: 1 } });
    const l = tweak(fight({ tanks: D, deck: [mix], relics: [relic({ mods: { pen: 1 } })] }), (s) => {
      Object.assign(s.combat!.players[0]!.unit, { plating: 6, statuses: { puissance: 3, enraye: 1, dessoude: 1, visee: 2 } });
      s.combat!.players[0]!.hand[0]!.costThisTurn = 0;
    });
    expect(cardNumbers(viewFor(l.s, 'j1'), 'j1', seat(l).hand[0]!)).toEqual({
      dmg: [9, 7], pen: [8], plating: [3], base: { dmg: [9, 7], pen: [5], plating: [4] }, cost: { base: 1, now: 0 },
    });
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
