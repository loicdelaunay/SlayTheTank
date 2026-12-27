/** Mines et tourelles : SPEC § 3.5. */
import { describe, expect, it } from 'vitest';
import type { Effect } from '../src/types.ts';
import { card, endTurn, enemy, events, fight, foe, gunner, mods, play, power, seat } from './combat-lab.ts';

const lay = (n: number): string => card([{ op: 'status', id: 'mine', n, to: 'target' }], { target: 'enemy' });
const D = ['demonteur'] as ['demonteur'];

describe('mines', () => {
  it('explosent toutes juste avant que l’ennemi agisse, 10 dégâts chacune, en ignorant le blindage', () => {
    const three = lay(3);
    const l = play(fight({ tanks: D, enemies: [gunner({ dmg: 1 }, { armor: 300, startPlating: 5 })], deck: [three] }), three, 'e:1');
    expect(enemy(l)).toMatchObject({ hp: 100, statuses: { mine: 3 } });
    const after = endTurn(l);
    // Le Renfort de départ est perdu au début du tour ennemi.
    expect(enemy(after).hp).toBe(70);
    expect(enemy(after).statuses.mine).toBeUndefined();
    const order = after.ev.map((e) => e.e);
    expect(order.indexOf('damage')).toBeLessThan(order.indexOf('shot'));
  });
  it('un ennemi détruit par une mine n’agit pas', () => {
    const one = lay(1);
    const l = endTurn(play(fight({ tanks: D, enemies: [gunner({ dmg: 9 }, { hp: [10, 10] }), foe()], deck: [one] }), one, 'e:1'));
    expect(enemy(l, 1).alive).toBe(false);
    expect(events(l, 'shot')).toHaveLength(0);
  });
  it('mineDmg les renforce, le détonateur les double puis les fait sauter, et `mine` compte les explosions', () => {
    const two = lay(2), powder = card([mods({ mineDmg: 5 })]);
    const chain = card([power({ on: 'mine', do: [{ op: 'damage', n: { per: 1, of: 'x' }, to: 'foes' }] })], { type: 'system' });
    const boom = card([{ op: 'status', id: 'mine', n: { per: 1, of: 'target:mine' }, to: 'target' }, { op: 'detonate', to: 'target' }], { target: 'enemy' });
    const l = play(play(play(play(fight({ tanks: D, enemies: [foe(), foe()], deck: [two, powder, chain, boom] }), powder), chain), two, 'e:1'), boom, 'e:1');
    expect(enemy(l, 1).hp).toBe(100 - 4 * 15 - 4);
    expect(enemy(l, 2).hp).toBe(96);
    expect(seat(l).counters.minesThisCombat).toBe(4);
  });
});

describe('tourelles', () => {
  const deploy = (fx: Partial<Extract<Effect, { op: 'turret' }>>): string => card([{ op: 'turret', kind: 'gatling', ...fx }], { type: 'system' });
  it('la Gatling tire à la fin du tour, un obus de plus à chaque fois', () => {
    const gat = deploy({});
    const one = endTurn(play(fight({ tanks: D, enemies: [foe()], deck: [gat] }), gat));
    expect(events(one, 'shot')).toHaveLength(3);
    expect(enemy(one).hp).toBe(94);
    expect(seat(one).turrets).toMatchObject([{ kind: 'gatling', level: 4 }]);
    expect(events(endTurn(one), 'shot')).toHaveLength(4);
  });
  it('le tir de tourelle ne consomme pas la Visée, et profite de la Cadence et de la Puissance', () => {
    const gat = deploy({}), ready = card([{ op: 'status', id: 'visee', n: 100, to: 'self' }, { op: 'status', id: 'cadence', n: 2, to: 'self' }, { op: 'status', id: 'puissance', n: 1, to: 'self' }]);
    const l = endTurn(play(play(fight({ tanks: D, enemies: [foe()], deck: [gat, ready] }), gat), ready));
    expect(events(l, 'shot')).toHaveLength(5);
    expect(enemy(l).hp).toBe(85);
    expect(seat(l).unit.statuses.visee).toBe(100);
  });
  it('mortier, chalumeau et atelier ; toutes tirent sur ordre sans progresser', () => {
    const all = card([{ op: 'turret', kind: 'mortier' }, { op: 'turret', kind: 'chalumeau' }, { op: 'turret', kind: 'treuil' }], { type: 'system' });
    const fire = card([{ op: 'turretFire' }]);
    const l = play(play(fight({ tanks: D, enemies: [foe()], deck: [all, fire] }), all), fire);
    expect(enemy(l)).toMatchObject({ hp: 93, statuses: { incendie: 2 } });
    expect(seat(l).unit.plating).toBe(4);
    expect(seat(l).turrets.map((t) => t.level)).toEqual([7, 2, 4]);
    expect(seat(endTurn(l)).turrets.map((t) => t.level)).toEqual([10, 3, 5]);
  });
  it('quatre places : au-delà, la nouvelle renforce la plus faible du même genre ; niveaux ajoutés et doublés', () => {
    const three = deploy({ n: 3 }), torch = deploy({ kind: 'chalumeau' }), more = deploy({ level: 5 });
    const grow = card([{ op: 'turretGrow', n: 1 }]), twice = card([{ op: 'turretGrow', n: 2, times: true, kind: 'gatling' }]);
    let l = fight({ tanks: D, enemies: [foe()], deck: [three, torch, more, grow, twice] });
    for (const id of [three, torch, more]) l = play(l, id);
    expect(seat(l).turrets.map((t) => [t.kind, t.level])).toEqual([['gatling', 8], ['gatling', 3], ['gatling', 3], ['chalumeau', 2]]);
    l = play(play(l, grow), twice);
    expect(seat(l).turrets.map((t) => t.level)).toEqual([18, 8, 8, 3]);
  });
});

describe('Élan et feu', () => {
  it('l’Élan ajoute des dégâts puis disparaît à la fin du tour', () => {
    const rush = card([{ op: 'status', id: 'elan', n: 4, to: 'self' }]);
    const l = endTurn(play(fight({ tanks: D, deck: [rush] }), rush));
    expect(seat(l).unit.statuses.elan).toBeUndefined();
  });
  it('keepFire : l’Incendie des ennemis ne diminue plus', () => {
    const burn = card([{ op: 'status', id: 'incendie', n: 5, to: 'foes' }]), keep = card([mods({ keepFire: 1 })]);
    expect(enemy(endTurn(play(fight({ tanks: D, deck: [burn] }), burn)))).toMatchObject({ hp: 95, statuses: { incendie: 4 } });
    expect(enemy(endTurn(play(play(fight({ tanks: D, deck: [burn, keep] }), keep), burn)))).toMatchObject({ hp: 95, statuses: { incendie: 5 } });
  });
});
