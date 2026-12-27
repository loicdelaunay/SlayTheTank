/** Déroulé du tour, altérations, ennemis et coop : SPEC § 3.2 et 3.3. */
import { describe, expect, it } from 'vitest';
import type { StatusId } from '../src/types.ts';
import { combatOutcome } from '../src/combat.ts';
import { previewIntent } from '../src/preview.ts';
import {
  act, card, code, endTurn, enemy, events, fight, foe, force, gunner, leave, mate, mods, move, play, potion, power, relic, runState, seat, segments, shotCard, tweak,
} from './combat-lab.ts';

const blank = card([]);
const status = (id: StatusId, n: number) => (s: ReturnType<typeof runState>) => { s.combat!.players[0]!.unit.statuses[id] = n; };

describe('ouverture', () => {
  it('annonce les ennemis, pioche 5 cartes, 3 énergies, puis combatStart et turnStart', () => {
    const r = relic({ hooks: [{ on: 'combatStart', do: [{ op: 'draw', n: 1 }, { op: 'energy', n: 1 }] }, { on: 'turnStart', do: [{ op: 'plating', n: 2, to: 'self' }] }] });
    const l = fight({ deck: Array(12).fill(blank), relics: [r], enemies: [gunner({})] });
    expect(l.s.phase).toBe('combat');
    expect(seat(l)).toMatchObject({ energy: 4, ready: false, stance: 'mobile' });
    expect(seat(l).hand).toHaveLength(6);
    expect(seat(l).unit).toMatchObject({ plating: 2, armor: 120, baseArmor: 120 });
    expect(enemy(l)).toMatchObject({ move: 'fire', targets: ['j1'], id: 'e:1' });
    expect(l.ev.map((e) => e.e)).toEqual(['combatStart', 'turnStart', 'draw', 'relicTrigger', 'draw', 'energy', 'relicTrigger', 'plating']);
  });
  it('startPlating et mods.armor valent dès le premier tour ; les Innées sont en main', () => {
    const innate = card([], { innate: true });
    const l = fight({ relics: [relic({ mods: { startPlating: 6, armor: 40, energy: 1, draw: 1 } })], deck: [...Array(15).fill(blank), innate] });
    expect(seat(l).unit).toMatchObject({ plating: 6, armor: 160, baseArmor: 160 });
    expect(seat(l).energy).toBe(4);
    expect(seat(l).hand).toHaveLength(6);
    expect(seat(l).hand.map((c) => c.id)).toContain(innate);
  });
});

describe('fin de tour', () => {
  it('défausse la main, sauf Conservées ; Volatile s’épuise ; la pioche se remélange', () => {
    const keep = card([], { retain: true });
    const gone = card([], { ethereal: true });
    const l = endTurn(fight({ deck: [keep, gone, blank, blank, blank] }));
    expect(seat(l).exhaust.map((c) => c.id)).toEqual([gone]);
    expect(seat(l).hand).toHaveLength(4); // la Conservée + 3 remélangées
    expect(seat(l).hand[0]!.id).toBe(keep);
    expect(events(l, 'exhaust')).toHaveLength(1);
    expect(l.s.combat).toMatchObject({ turn: 2, side: 'players' });
  });
  it('retainHand garde tout, sauf Volatile ; la main reste plafonnée à 10', () => {
    const gone = card([], { ethereal: true });
    const l = endTurn(endTurn(endTurn(fight({ deck: [...Array(20).fill(blank), gone], relics: [relic({ mods: { retainHand: 1 } })] }))));
    expect(seat(l).hand).toHaveLength(10);
  });
  it('ordre : hooks turnEnd, Soudure, Réparation, pannes en main, Volatile, durées', () => {
    const rust = card([], { cost: 'unplayable', type: 'malus', ethereal: true, inHand: [{ on: 'turnEnd', do: [{ op: 'loseHp', n: 1, to: 'self' }] }] });
    const l = endTurn(tweak(
      fight({ tanks: ['demonteur'], deck: [rust], relics: [relic({ hooks: [{ on: 'turnEnd', do: [{ op: 'energy', n: 1 }] }] })] }),
      (s) => { const u = s.combat!.players[0]!.unit; u.statuses = { soudure: 3, reparation: 2, enraye: 1 }; u.hp = 40; },
    ));
    const mine = l.ev.slice(1, l.ev.findIndex((e) => e.e === 'turnStart'));
    expect(mine.map((e) => (e.e === 'status' ? `${e.id}${e.n}` : e.e))).toEqual(
      ['relicTrigger', 'energy', 'plating', 'heal', 'reparation-1', 'damage', 'exhaust', 'enraye-1']);
    expect(seat(l).unit).toMatchObject({ hp: 41, statuses: { soudure: 3, reparation: 1 } });
    // L'énergie gagnée après coup vaut pour le tour suivant.
    expect(seat(l).energy).toBe(4);
    expect(seat(endTurn(l)).energy).toBe(4);
  });
  it('« Prêt » bloque les autres actions et s’annule', () => {
    const l = act(fight({ tanks: ['casemate', 'billard'], deck: [blank] }), { t: 'ready', on: true });
    expect(code(() => play(l, blank))).toBe('not-your-turn');
    expect(code(() => act(l, { t: 'ready', on: true }))).toBe('already-done');
    const back = act(l, { t: 'ready', on: false });
    expect(events(back, 'ready')).toEqual([{ e: 'ready', player: 'j1', on: false }]);
    expect(play(back, blank).s.combat!.turn).toBe(1);
    expect(act(act(back, { t: 'ready', on: true }, 'j2'), { t: 'ready', on: true }).s.combat!.turn).toBe(2);
  });
});

describe('altérations', () => {
  it('Renfort perdu au début du tour, sauf Arc-boutement et platingKept', () => {
    const plated = (o: Parameters<typeof fight>[0], n?: number) => endTurn(tweak(fight(o), (s) => {
      const u = s.combat!.players[0]!.unit; u.plating = 10; if (n) u.statuses.blocage = n;
    }));
    expect(seat(plated({})).unit.plating).toBe(0);
    const once = plated({}, 1); // sert, puis perd 1
    expect(seat(once).unit).toMatchObject({ plating: 10, statuses: {} });
    expect(seat(endTurn(once)).unit.plating).toBe(0);
    const braced = plated({}, 2);
    expect(seat(braced).unit).toMatchObject({ plating: 10, statuses: { blocage: 1 } });
    expect(seat(endTurn(braced)).unit.plating).toBe(10);
    expect(seat(endTurn(endTurn(braced))).unit.plating).toBe(0);
    expect(seat(plated({ relics: [relic({ mods: { platingKept: 4 } })] })).unit.plating).toBe(4);
  });
  it('le Renfort qu’un ennemi donne à son camp protège aussi ses voisins de droite', () => {
    const giver = foe({ moves: [move('mur', [{ op: 'plating', n: 12, to: 'team' }], 'defend')] });
    const l = endTurn(fight({ enemies: [foe(), giver, foe()] }));
    expect([1, 2, 3].map((n) => enemy(l, n).plating)).toEqual([12, 12, 12]);
    expect([1, 2, 3].map((n) => enemy(endTurn(l), n).plating)).toEqual([12, 12, 12]); // perdu puis redonné, jamais cumulé
  });
  it('X Fumigène couvre X tours adverses en entier, des deux côtés', () => {
    const smoke = card([{ op: 'status', id: 'fumigene', n: 1, to: 'self' }]);
    const l = play(fight({ tanks: ['demonteur'], enemies: [gunner({ dmg: 1, pen: 120, hits: 2 })], deck: [smoke] }), smoke);
    const first = endTurn(l);
    expect(segments(first).map((x) => x.pen)).toEqual([80, 80]);
    expect(seat(first).unit.statuses).toEqual({}); // affiché tant qu'il protège, pas plus
    expect(segments(endTurn(first)).map((x) => x.pen)).toEqual([120, 120]);

    // Un ennemi : à droite comme à gauche de celui qui enfume, tout le prochain tour des joueurs.
    const shell = shotCard({ dmg: 1, pen: 100, mods: { bounces: -1 } });
    const quiet = foe({ armor: 100 });
    const fogger = foe({ armor: 100, moves: [move('fumer', [{ op: 'status', id: 'fumigene', n: 1, to: 'team' }], 'buff'), move('wait', [])] });
    const m = endTurn(fight({ tanks: ['demonteur'], enemies: [quiet, fogger, quiet], deck: [shell, shell, shell, shell, shell] }));
    for (const id of ['e:1', 'e:2', 'e:3']) expect(segments(play(m, shell, id))[0]!.chance, id).toBe(20);
    const n = endTurn(m);
    for (const id of ['e:1', 'e:2', 'e:3']) expect(segments(play(n, shell, id))[0]!.chance, id).toBe(100);
  });
  it('blindage temporaire : gagné ou arraché, il revient à la normale ; l’usure reste', () => {
    const up = card([{ op: 'armor', n: 60, to: 'self', dur: 'turn' }]);
    const l = play(fight({ deck: [up], enemies: [gunner({ dmg: 1, mods: { force: 'ricochet' } })] }), up);
    expect(seat(l).unit).toMatchObject({ armor: 180, tempArmor: 60 });
    const after = endTurn(l);
    expect(segments(after)[0]!.armor).toBe(180);
    expect(seat(after).unit).toMatchObject({ armor: 100, tempArmor: 0 });
    expect(events(after, 'armor').map((e) => [e.n, e.reason])).toEqual([[-20, 'wear'], [-60, 'expire']]);
    const pry = card([{ op: 'armor', n: -60, to: 'target', dur: 'turn' }], { target: 'enemy' });
    const m = play(fight({ deck: [pry], enemies: [foe({ armor: 40 })] }), pry, 'e:1');
    expect(enemy(m).armor).toBe(0);
    expect(enemy(endTurn(m)).armor).toBe(40);
  });
  it('Incendie : perte de X au début du tour, hors Renfort, puis -1 ; des deux côtés', () => {
    const lit = tweak(fight({ enemies: [foe()] }), (s) => {
      Object.assign(s.combat!.players[0]!.unit, { plating: 20, statuses: { incendie: 3 } });
      s.combat!.enemies[0]!.statuses.incendie = 2;
    });
    const l = endTurn(lit);
    expect(seat(l).unit).toMatchObject({ hp: 69, statuses: { incendie: 2 } });
    expect(enemy(l)).toMatchObject({ hp: 98, statuses: { incendie: 1 } });
    expect(enemy(endTurn(endTurn(l))).statuses.incendie).toBeUndefined();
  });
  it('ce que l’Incendie détruit revient à qui l’a mis : statistiques et « quand tu détruis un ennemi »', () => {
    const torch = card([{ op: 'status', id: 'incendie', n: 9, to: 'target' }], { target: 'enemy' });
    const party = relic({ hooks: [{ on: 'kill', do: [{ op: 'status', id: 'puissance', n: 1, to: 'self' }] }] });
    const start = play(fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ hp: [3, 3] }), foe()], deck: [torch], relics: [party] }), torch, 'e:1');
    const l = endTurn(start);
    expect(enemy(l).alive).toBe(false);
    expect(mate(l).stats).toMatchObject({ kills: 1, dmgDealt: 7 }); // 3 PV × 1,9 à deux joueurs
    expect(mate(l, 'j2').stats).toMatchObject({ kills: 0, dmgDealt: 0 });
    expect(seat(l).unit.statuses.puissance).toBe(1);
    // L'incendiaire parti, le feu continue sans auteur.
    const gone = endTurn(leave(start, 'j1'));
    expect(enemy(gone).alive).toBe(false);
    expect(mate(gone, 'j2').stats.kills).toBe(0);
    // Un feu qu'on s'inflige n'appartient à personne d'autre.
    const oops = card([{ op: 'status', id: 'incendie', n: 2, to: 'self' }]);
    expect(mate(endTurn(play(fight({ tanks: ['demonteur'], deck: [oops] }), oops))).stats).toMatchObject({ dmgTaken: 2, dmgDealt: 0 });
  });
  it('Vernis annule une altération négative par charge ; cleanse retire tout ce qui est négatif', () => {
    const mess = card([{ op: 'status', id: 'fissure', n: 2, to: 'self' }, { op: 'status', id: 'aveugle', n: 1, to: 'self' }, { op: 'status', id: 'puissance', n: 2, to: 'self' }]);
    const l = play(tweak(fight({ deck: [mess] }), status('vernis', 1)), mess);
    expect(seat(l).unit.statuses).toEqual({ aveugle: 1, puissance: 2 });
    expect(events(l, 'blockedByVernis')).toEqual([{ e: 'blockedByVernis', unit: 'p:j1', id: 'fissure' }]);
    const wash = card([{ op: 'cleanse', to: 'self' }]);
    const m = play(tweak(fight({ deck: [wash] }), (s) => { s.combat!.players[0]!.unit.statuses = { incendie: 3, enraye: 1, puissance: 1, calibrage: -40 }; }), wash);
    expect(seat(m).unit.statuses).toEqual({ puissance: 1 });
  });
  it('Dessoudé : -25 % de Renfort gagné', () => {
    const plate = card([{ op: 'plating', n: 10, to: 'self' }]);
    expect(seat(play(tweak(fight({ deck: [plate] }), status('dessoude', 1)), plate)).unit.plating).toBe(7);
  });
  it('une altération posée par un ennemi n’est décomptée qu’à la fin du tour suivant du joueur', () => {
    const l = endTurn(fight({ tanks: ['demonteur'], enemies: [foe({ moves: [move('glue', [{ op: 'status', id: 'enraye', n: 1, to: 'target' }], 'debuff'), move('wait', [])] })] }));
    expect(seat(l).unit.statuses).toEqual({ enraye: 1 });
    expect(seat(endTurn(l)).unit.statuses).toEqual({});
  });
  it('les durées d’un ennemi tombent à la fin de son tour', () => {
    const l = tweak(fight({ enemies: [foe()] }), (s) => { s.combat!.enemies[0]!.statuses = { fissure: 2, dechenille: 1, puissance: 3 }; });
    expect(enemy(endTurn(l)).statuses).toEqual({ fissure: 1, puissance: 3 });
  });
});

describe('ennemis', () => {
  it('cycle avec loopFrom, puis maxRow et first en aléatoire', () => {
    const moves = ['a', 'b', 'c'].map((m) => move(m, []));
    let l = fight({ enemies: [foe({ moves, ai: { kind: 'cycle', seq: ['a', 'b', 'c'], loopFrom: 1 } })] });
    const seen = [enemy(l).move];
    for (let i = 0; i < 5; i++) { l = endTurn(l); seen.push(enemy(l).move); }
    expect(seen).toEqual(['a', 'b', 'c', 'b', 'c', 'b']);

    l = fight({ enemies: [foe({ moves, ai: { kind: 'random', first: 'c', moves: [{ move: 'a', w: 9, maxRow: 2 }, { move: 'b', w: 1, maxRow: 1 }] } })] });
    const row = [enemy(l).move];
    for (let i = 0; i < 40; i++) { l = endTurn(l); row.push(enemy(l).move); }
    expect(row[0]).toBe('c');
    expect(row.join('')).not.toMatch(/aaa|bb/);
    expect(row.slice(1)).not.toContain('c');
  });
  it('phases : seuil strict, onEnter, l’action annoncée reste due puis le nouveau cycle commence', () => {
    const boss = foe({
      moves: ['a', 'b', 'c'].map((m) => move(m, [])),
      ai: { kind: 'phases', phases: [{ belowPct: 100, ai: { kind: 'cycle', seq: ['a', 'b'] } }, { belowPct: 50, ai: { kind: 'cycle', seq: ['c', 'a'] }, onEnter: [{ op: 'plating', n: 7, to: 'self' }] }] },
    });
    const hit = card([{ op: 'damage', n: 50, to: 'foes' }]);
    const l = play(fight({ enemies: [boss], deck: [hit, hit] }), hit);
    expect(enemy(l)).toMatchObject({ hp: 50, phase: 0 });
    const m = play(tweak(l, (s) => { s.combat!.enemies[0]!.hp = 90; }), hit);
    expect(enemy(m)).toMatchObject({ hp: 40, phase: 1, plating: 7, move: 'a' });
    expect(events(m, 'phase')).toEqual([{ e: 'phase', unit: 'e:1', n: 1 }]);
    const n = endTurn(m);
    expect(events(n, 'enemyMove')[0]!.move).toBe('a');
    expect(enemy(n).move).toBe('c');
  });
  it('invocations : à droite, au plus 5 en vie, sans agir le tour même', () => {
    const minion = gunner({ dmg: 1 }, { id: 't-minion' });
    const nest = foe({ moves: [move('call', [{ op: 'summon', enemy: minion, n: 3 }], 'summon')] });
    const l = endTurn(fight({ enemies: [nest] }));
    expect(l.s.combat!.enemies.map((e) => e.id)).toEqual(['e:1', 'e:2', 'e:3', 'e:4']);
    expect(segments(l)).toHaveLength(0);
    expect(enemy(l, 2)).toMatchObject({ move: 'fire', targets: ['j1'] });
    expect(l.s.combat!.enemies.length).toBe(4);
    const m = endTurn(l);
    expect(segments(m)).toHaveLength(3);
    expect(m.s.combat!.enemies.filter((e) => e.alive)).toHaveLength(5);
  });
  it('fuite et autodestruction : ni victime ni butin, le combat se gagne', () => {
    const runner = foe({ moves: [move('flee', [{ op: 'escape' }], 'escape')] });
    const l = endTurn(fight({ enemies: [runner] }));
    expect(events(l, 'escape')).toHaveLength(1);
    expect(combatOutcome(l.s)).toBe('won');
    expect(events(l, 'combatEnd')).toEqual([{ e: 'combatEnd', won: true }]);
    const bomb = foe({ moves: [move('boom', [{ op: 'damage', n: 12, to: 'allies' }, { op: 'loseHp', n: 999, to: 'self' }])] });
    const m = endTurn(fight({ enemies: [bomb, foe()] }));
    expect(enemy(m, 1).alive).toBe(false);
    expect(enemy(m, 2).hp).toBe(88);
    expect(mate(m).stats.kills).toBe(0);
  });
  it('pouvoirs et modificateurs gagnés par un ennemi', () => {
    const smith = foe({
      moves: [move('forge', [mods({ dmg: 4, armor: 40 }), power({ on: 'deflect', do: [{ op: 'damage', n: 2, to: 'target' }] })], 'buff'), move('fire', [{ op: 'shot', dmg: 5, ammo: 'apcr', pen: 990 }])],
    });
    const miss = shotCard({ mods: { force: 'ricochet' } });
    const l = endTurn(fight({ enemies: [smith], deck: [miss] }));
    expect(enemy(l).armor).toBe(40);
    const m = play(l, miss, 'e:1');
    expect(seat(m).unit.hp).toBe(70);
    expect(segments(endTurn(m))[0]!.dmg).toBe(9);
  });
  it('un ennemi réagit aux cartes jouées, épuisées et aux ravitaillements', () => {
    const spy = foe({ hooks: [
      { on: 'cardPlayed', every: 2, do: [{ op: 'status', id: 'puissance', n: 1, to: 'self' }] }, { on: 'exhausted', do: [{ op: 'damage', n: 3, to: 'target' }] },
      { on: 'potionUsed', do: [{ op: 'plating', n: 5, to: 'self' }] },
    ] });
    const burn = card([], { exhaust: true });
    let l = fight({ tanks: ['demonteur'], enemies: [spy], deck: [blank, burn], potions: [potion([])] });
    l = act(play(play(l, blank), burn), { t: 'potion', slot: 0 });
    expect(enemy(l)).toMatchObject({ statuses: { puissance: 1 }, plating: 5 });
    expect(seat(l).unit.hp).toBe(71);
  });
  it('difficulté : dégâts, PV, blindage et PEN selon le rang', () => {
    const boss = gunner({ dmg: 20, pen: 120 }, { tier: 'boss', hp: [100, 100], armor: 100 });
    const normal = gunner({ dmg: 20, pen: 120 });
    const l = fight({ enemies: [boss, normal], difficulty: 10 });
    expect(enemy(l, 1)).toMatchObject({ maxHp: 120, armor: 120 });
    expect(enemy(l, 2)).toMatchObject({ maxHp: 120, armor: 20 });
    const hits = segments(endTurn(tweak(l, (s) => { s.combat!.players[0]!.unit.statuses.dechenille = 2; })));
    expect(hits.map((x) => x.pen)).toEqual([140, 140]);
    expect(hits.filter((x) => x.result === 'pierce').every((x) => x.dmg === 23)).toBe(true);
  });
});

describe('coop', () => {
  const trio = { tanks: ['demonteur', 'casemate', 'billard'] as ['demonteur', 'casemate', 'billard'] };

  it('PV × [1 ; 2,4 ; 3,9 ; 5,6], blindage inchangé', () => {
    const e = foe({ hp: [40, 40], armor: 100 });
    const four = ['demonteur', 'casemate', 'billard', 'rempart'] as const;
    expect([1, 2, 3, 4].map((n) => enemy(fight({ tanks: four.slice(0, n), enemies: [e] })).maxHp)).toEqual([40, 96, 156, 224]);
    expect(enemy(fight({ tanks: [...four], enemies: [e] })).armor).toBe(100);
  });
  it('cibles [1 ; 2 ; 2 ; 3] différentes, réparties entre ennemis ; dégâts × [1 ; 1,1 ; 1,5 ; 1,45]', () => {
    const g = gunner({ dmg: 20 });
    const duo = fight({ tanks: ['demonteur', 'demonteur'], enemies: [g, g] });
    for (const n of [1, 2]) expect(new Set(enemy(duo, n).targets)).toEqual(new Set(['j1', 'j2']));
    expect(segments(endTurn(duo)).map((x) => x.dmg)).toEqual([22, 22, 22, 22]);
    const three = fight({ ...trio, enemies: [g, g] });
    expect(enemy(three, 1).targets).toHaveLength(2);
    expect(new Set([...enemy(three, 1).targets, ...enemy(three, 2).targets]).size).toBe(3); // le second préfère qui n'est pas encore visé
    expect(segments(endTurn(three)).map((x) => x.dmg)).toEqual([30, 30, 30, 30]);
    const four = fight({ tanks: ['demonteur', 'casemate', 'billard', 'rempart'], enemies: [g] });
    expect(new Set(enemy(four).targets).size).toBe(3);
    expect(segments(endTurn(four)).map((x) => x.dmg)).toEqual([29, 29, 29]);
  });
  it('tir croisé : le premier obus sur un ennemi touché par un allié frappe le Flanc, une fois par tour', () => {
    const shell = shotCard({ dmg: 1, pen: 100 });
    const thanks = relic({ hooks: [{ on: 'crossfire', do: [{ op: 'plating', n: 4, to: 'team' }] }] });
    const l = fight({ tanks: ['demonteur', 'demonteur'], enemies: [foe({ armor: 600 })], deck: [shell, shell, shell], relics: [thanks] });
    const a = play(l, shell, 'e:1');
    expect(segments(a)[0]).toMatchObject({ facing: 'front' });
    expect(enemy(a).touchedBy).toEqual(['j1']);
    const b = play(a, shell, 'e:1', 'j2');
    expect(segments(b)[0]).toMatchObject({ facing: 'flank', crossfire: true });
    expect(mate(b, 'j2').stats.crossfires).toBe(1);
    expect(segments(play(b, shell, 'e:1', 'j2'))[0]!.facing).toBe('front');
    const c = play(b, shell, 'e:1');
    expect(segments(c)[0]).toMatchObject({ facing: 'flank', crossfire: true });
    expect(seat(c, 'j2').unit.plating).toBe(4);
    const next = endTurn(c);
    expect(enemy(next).touchedBy).toEqual([]);
    expect(segments(play(next, shell, 'e:1', 'j2'))[0]!.facing).toBe('front');
  });
  it('une cible hors combat est remplacée ; le combat continue sans le tank détruit', () => {
    const l = fight({ tanks: ['demonteur', 'demonteur'], enemies: [gunner({ dmg: 8 })] });
    const target = enemy(l).targets[0]!;
    const down = tweak(l, (s) => { Object.assign(s.combat!.players.find((p) => p.playerId === target)!.unit, { alive: false, hp: 0 }); });
    const after = endTurn(down);
    expect(segments(after)[0]!.to).toBe(`p:${target === 'j1' ? 'j2' : 'j1'}`);
    expect(after.s.combat!.turn).toBe(2);
    expect(code(() => act(after, { t: 'ready', on: true }, target))).toBe('dead');
  });
  it('allyDown, défaite quand tous sont détruits, puis plus aucune action', () => {
    const grief = relic({ hooks: [{ on: 'allyDown', do: [{ op: 'status', id: 'puissance', n: 2, to: 'self' }] }] });
    const all = gunner({ dmg: 500, to: 'foes' });
    const l = tweak(fight({ tanks: ['demonteur', 'demonteur'], enemies: [gunner({ dmg: 500 })], relics: [grief] }), (s) => { s.combat!.enemies[0]!.targets = ['j2']; });
    const m = endTurn(l);
    expect(seat(m).unit.statuses.puissance).toBe(2);
    expect(combatOutcome(m.s)).toBeNull();
    const lost = endTurn(fight({ tanks: ['demonteur', 'demonteur'], enemies: [all] }));
    expect(combatOutcome(lost.s)).toBe('lost');
    expect(events(lost, 'combatEnd')).toEqual([{ e: 'combatEnd', won: false }]);
    expect(lost.s.players.map((p) => p.hp)).toEqual([0, 0]);
    expect(code(() => act(lost, { t: 'ready', on: true }))).toBe('bad-phase');
  });
  it('quand un joueur quitte le combat, les PV des ennemis suivent la nouvelle taille d’équipe', () => {
    const l = fight({ tanks: ['demonteur', 'casemate', 'billard', 'rempart'], enemies: [foe({ hp: [100, 100] }), foe({ hp: [1, 1] })] });
    const hurt = tweak(l, (s) => { s.combat!.enemies[0]!.hp = 280; }); // la moitié de 560
    const two = leave(leave(hurt, 'j4'), 'j3');
    expect(enemy(two)).toMatchObject({ maxHp: 240, hp: 120 }); // arrondi à chaque départ
    const alone = leave(two, 'j2');
    expect(enemy(alone)).toMatchObject({ maxHp: 100, hp: 50 });
    expect(enemy(alone, 2)).toMatchObject({ maxHp: 1, hp: 1 });
  });
  it('un joueur retiré ne bloque ni le tour ni les cibles', () => {
    const l = act(fight({ tanks: ['demonteur', 'demonteur'], enemies: [gunner({ dmg: 8 })] }), { t: 'ready', on: true });
    const m = leave(l, 'j2');
    expect(m.s.combat!.players.map((p) => p.playerId)).toEqual(['j1']);
    expect(m.s.combat!.turn).toBe(2);
    expect(segments(m)[0]).toMatchObject({ to: 'p:j1', dmg: 8 });
    expect(combatOutcome(leave(m, 'j1').s)).toBe('lost');
  });
  it('forceReady met prêt l’absent et finit le tour si les autres le sont', () => {
    const l = act(fight({ tanks: ['demonteur', 'demonteur'] }), { t: 'ready', on: true });
    expect(force(l, 'j2').s.combat!.turn).toBe(2);
    expect(force(force(l, 'j2'), 'j2').s.combat!.players[1]!.ready).toBe(true);
  });
  it('un bonus à durée offert en fin de tour vaut autant pour tous, quel que soit l’ordre des joueurs', () => {
    const smoke = relic({ hooks: [{ on: 'turnEnd', do: [{ op: 'status', id: 'fumigene', n: 2, to: 'team' }] }] });
    const l = endTurn(tweak(fight({ tanks: ['demonteur', 'demonteur'] }), (s) => { s.players[1]!.relics = [{ id: smoke }]; }));
    expect(l.s.combat!.players.map((p) => p.unit.statuses.fumigene)).toEqual([1, 1]);
  });
  it('énergie et pioche offertes à l’équipe au début du tour ne sont pas écrasées', () => {
    const gift = relic({ hooks: [{ on: 'turnStart', do: [{ op: 'energy', n: 1, to: 'team' }, { op: 'draw', n: 1, to: 'team' }] }] });
    const l = endTurn(fight({ tanks: ['demonteur', 'demonteur'], relics: [gift], deck: Array(20).fill(blank) }));
    expect(l.s.combat!.players.map((p) => [p.energy, p.hand.length])).toEqual([[4, 6], [4, 6]]);
  });
});

describe('surrégime', () => {
  it('au tour 12, puis à chaque tour, tous les ennemis gagnent 2 Puissance et 40 mm de Calibrage, et on l’annonce', () => {
    const at = (turn: number) => endTurn(tweak(fight({ enemies: [gunner({ dmg: 1, pen: 20 }), foe()] }), (s) => { s.combat!.turn = turn - 1; }));
    expect(events(at(11), 'overdrive')).toEqual([]);
    expect(enemy(at(11)).statuses).toEqual({});
    const l = at(12);
    expect(events(l, 'overdrive')).toEqual([{ e: 'overdrive', turn: 12 }]);
    for (const n of [1, 2]) expect(enemy(l, n).statuses).toEqual({ puissance: 2, calibrage: 40 });
    expect(enemy(endTurn(l)).statuses).toEqual({ puissance: 4, calibrage: 80 });
    expect(previewIntent(l.s, 'e:1').shots).toMatchObject({ dmg: 3, pen: 60 }); // compris dans l'intention affichée
  });
  it('le gain accélère : 1, 1, 2, 3 fois', () => {
    let l = fight({ enemies: [foe()], tanks: ['demonteur'] });
    const power: number[] = [];
    while (l.s.combat!.turn < 15) { l = endTurn(l); power.push(enemy(l).statuses.puissance ?? 0); }
    expect(power.slice(-5)).toEqual([0, 2, 4, 8, 14]);
  });
  it('des tourelles atelier qui grandissent à chaque tour ne rendent pas intouchable', () => {
    let l = tweak(fight({ tanks: ['demonteur'], enemies: [gunner({ dmg: 5, pen: 60 })] }), (s) => {
      s.combat!.players[0]!.turrets = [1, 2, 3, 4].map((n) => ({ uid: `a${n}`, kind: 'treuil' as const, level: 20 }));
    });
    let turns = 0;
    while (!combatOutcome(l.s) && turns++ < 60) l = endTurn(l);
    expect(combatOutcome(l.s)).toBe('lost');
  });
  it('un tank imprenable qui ne fait rien finit par tomber', () => {
    let l = tweak(fight({ tanks: ['rempart'], enemies: [gunner({ dmg: 5, pen: 60 })], relics: [relic({ mods: { wear: -20 } }), relic({ hooks: [{ on: 'turnStart', do: [{ op: 'plating', n: 40, to: 'self' }] }] })] }), (s) => {
      s.combat!.players[0]!.unit.armor = 20;
    });
    let turns = 0;
    while (!combatOutcome(l.s) && turns++ < 80) l = endTurn(l);
    expect(combatOutcome(l.s)).toBe('lost');
  });
});

describe('fin de combat', () => {
  it('combatWon se déclenche une fois ; les PV sont recopiés ; les PV des morts valent 0', () => {
    const cure = relic({ hooks: [{ on: 'combatWon', do: [{ op: 'heal', n: 6, to: 'self' }] }] });
    const kill = card([{ op: 'damage', n: 999, to: 'foes' }]);
    const l = play(tweak(fight({ tanks: ['demonteur', 'demonteur'], relics: [cure], deck: [kill] }), (s) => {
      s.combat!.players[0]!.unit.hp = 30;
      Object.assign(s.combat!.players[1]!.unit, { hp: 0, alive: false });
    }), kill);
    expect(l.s.players.map((p) => p.hp)).toEqual([36, 0]);
    expect(events(l, 'combatEnd')).toEqual([{ e: 'combatEnd', won: true }]);
    expect(l.ev.at(-1)!.e).toBe('combatEnd');
  });
  it('tuer le dernier ennemi en fin de tour arrête le tour', () => {
    const turret = relic({ hooks: [{ on: 'turnEnd', do: [{ op: 'damage', n: 999, to: 'foes' }] }] });
    const l = endTurn(fight({ relics: [turret], enemies: [gunner({ dmg: 50 })] }));
    expect(combatOutcome(l.s)).toBe('won');
    expect(l.s.combat!.turn).toBe(1);
    expect(events(l, 'enemyMove')).toEqual([]);
  });
});
