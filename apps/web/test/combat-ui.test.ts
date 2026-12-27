import { describe, expect, it } from 'vitest';
import { applyAction, createRun, ENEMIES, POTIONS, viewFor, type IntentPreview, type RunState, type ShotPreview, type TankId } from '@angle-mort/engine';
import { translate, type I18n } from '../src/i18n/index.ts';
import { pickSegments, placeChips, shellsEach, type Rect } from '../src/combat/chips.ts';
import { nextTip, placeBubble, type CoachScene } from '../src/combat/coach.ts';
import { END_GATE, hush, newGate, pressEnd } from '../src/combat/endgate.ts';
import { MIN_TOUCH, needsTwoRows, placeBig, planHand } from '../src/combat/handLayout.ts';
import { wearOf } from '../src/combat/UnitView.tsx';
import { layoutStage, plateAt } from '../src/combat/layout.ts';
import { aimOf, toBeats } from '../src/combat/playback.ts';
import { logLine } from '../src/combat/Log.tsx';
import { enemyName, moveName } from '../src/combat/names.ts';
import { cardTarget, mustAim, potionTarget, targetsOf } from '../src/combat/targeting.ts';
import { threatOn } from '../src/combat/threat.ts';
import { ahead, onRoad, planMap, spotOf } from '../src/screens/mapLayout.ts';
import { tipsOn } from '../src/store/settings.ts';
import { fitClass, guessLevel, LEVELS, ROOMY } from '../src/ui/cardFit.ts';
import { sameShape } from '../src/ui/RichText.tsx';

const fr: I18n = { lang: 'fr', t: (k, p) => translate('fr', k, p), l: (x) => x?.fr ?? '' };
const TANKS: TankId[] = ['casemate', 'billard', 'rempart', 'demonteur'];
const fight = (n: number): RunState => {
  let s = createRun({ seed: 'ui', difficulty: 0, players: TANKS.slice(0, n).map((tank, i) => ({ id: `u${i}`, name: `J${i}`, tank })) }).state;
  const node = s.map.nodes.find((x) => x.floor === 1)!.id;
  for (const p of s.players) s = applyAction(s, p.id, { t: 'vote', node }).state;
  return s;
};

describe('ravitaillements en combat', () => {
  it.each([1, 2])('à %i joueur(s), chacun se consomme sans clavier : tout de suite, ou sur une cible montrée', (n) => {
    const s = fight(n), kinds = new Set<string>();
    for (const id of Object.keys(POTIONS)) {
      const with1 = structuredClone(s);
      with1.players[0]!.potions = [id, null, null];
      const c = viewFor(with1, 'u0').combat!, you = c.players[0]!, kind = potionTarget(id), ids = targetsOf(kind, c, you);
      kinds.add(kind);
      // Sans cible à choisir, « Utiliser » suffit : le moteur doit accepter l'action telle quelle.
      if (!mustAim(kind, ids)) expect(ids.length, id).toBeLessThanOrEqual(1);
      else expect(ids.length, id).toBeGreaterThan(0);
      for (const target of ids.length ? ids : [undefined]) {
        const after = applyAction(with1, 'u0', { t: 'potion', slot: 0, ...(target && { target }) }).state;
        expect(after.players[0]!.potions[0], id).toBeNull();
      }
    }
    expect([...kinds].sort()).toEqual(['ally', 'enemy', 'none']);
  });
  it('un ravitaillement pour allié part aussitôt sur soi quand on joue seul, et se vise à trois', () => {
    const solo = viewFor(fight(1), 'u0').combat!, trio = viewFor(fight(3), 'u0').combat!;
    expect(targetsOf('ally', solo, solo.players[0]!)).toEqual(['p:u0']);
    expect(mustAim('ally', targetsOf('ally', solo, solo.players[0]!))).toBe(false);
    expect(mustAim('ally', targetsOf('ally', trio, trio.players[0]!))).toBe(true);
    expect(cardTarget(undefined)).toBe('none');
  });
});

describe('fin de tour', () => {
  it('ne répond pas à la question avant qu’on ait pu la lire, ni deux fois de suite', () => {
    const g = newGate();
    expect(pressEnd(g, 1000, true)).toBe('ask');
    expect(pressEnd(g, 1000 + END_GATE.readMs - 1, true)).toBe('wait'); // double clic
    expect(pressEnd(g, 1000 + END_GATE.readMs, true)).toBe('end');
    expect(pressEnd(g, 1000 + END_GATE.readMs + 50, false)).toBe('wait');
    expect(pressEnd(g, 1000 + END_GATE.readMs + END_GATE.quietMs, false)).toBe('end');
  });
  it('se tait juste après « Tirer » ou l’annonce d’un tour', () => {
    const g = newGate();
    hush(g, 500);
    expect(pressEnd(g, 600, false)).toBe('wait');
    expect(pressEnd(g, 500 + END_GATE.quietMs, true)).toBe('ask');
  });
});

describe('main', () => {
  const card = 94, big = 183;
  it('passe sur deux rangs quand une carte n’offre plus 44 px au doigt', () => {
    expect(needsTwoRows(5, 374, card)).toBe(false);
    expect(needsTwoRows(10, 374, card)).toBe(true);
    for (const w of [344, 374, 412]) for (let n = 1; n <= 10; n++) {
      const two = needsTwoRows(n, w, card), box = two ? { w, h: 216, card: 75, big } : { w, h: 136, card, big }, plan = planHand(n, box, two ? 2 : 1);
      if (n > 1) expect(plan.step, `${n} cartes sur ${w} px`).toBeGreaterThanOrEqual(two ? 64 : MIN_TOUCH);
      for (let i = 0; i < n; i++) {
        expect(plan.left(i)).toBeGreaterThanOrEqual(-0.5);
        expect(plan.left(i) + box.card).toBeLessThanOrEqual(w + 0.5);
      }
    }
  });
  it('retrouve la carte sous le doigt, sur un rang comme sur deux', () => {
    for (const [n, rows, box] of [[5, 1, { w: 374, h: 136, card, big }], [9, 2, { w: 374, h: 216, card: 75, big }]] as const) {
      const plan = planHand(n, box, rows);
      for (let i = 0; i < n; i++) expect(plan.at(plan.left(i) + 5, box.h - plan.up(i) - 20)).toBe(i);
    }
    expect(planHand(0, { w: 374, h: 136, card, big }, 1).at(10, 10)).toBe(-1);
  });
  it('agrandit une carte dans l’écran, et hors du camp adverse sur un téléphone couché', () => {
    const box = { w: 606, h: 105, card: 74, big: 144 };
    for (const left of [0, 300, 532]) {
      const x = placeBig(left, box, null) - (box.big - box.card) / 2;
      expect(x).toBeGreaterThanOrEqual(-5); expect(x + box.big).toBeLessThanOrEqual(box.w + 5);
      const y = placeBig(left, box, [40, 236]) - (box.big - box.card) / 2;
      expect(y).toBeGreaterThanOrEqual(40); expect(y + box.big).toBeLessThanOrEqual(236);
    }
    for (const foes of [1, 2, 3, 4]) for (const allies of [0, 3]) {
      const s = layoutStage(844, 234, 1, allies, Array.from({ length: foes }, () => 1));
      expect(s.foesLeft - Math.max(0, ...s.allies.map((a) => a.x + a.w)), `${foes} ennemis, ${allies} alliés`).toBeGreaterThan(big * 0.8);
    }
  });
  it('garde le format debout quand deux rangs de cartes réduisent le terrain', () => {
    expect(layoutStage(360, 326, 1, 0, [1, 1]).portrait).toBe(true);
    expect(layoutStage(844, 234, 1, 0, [1, 1]).portrait).toBe(false);
  });
});

describe('prévision de tir', () => {
  const seg = (to: string, why: ShotPreview['segments'][number]['why'], reach: number): ShotPreview['segments'][number] => ({ from: 'p:a', to, why, reach, facing: 'front', pen: 5, armor: 3, chance: 70, dmg: 6 });
  it('montre d’abord chaque cible directe d’un tir sur tous', () => {
    const all = [seg('e:1', 'aimed', 100), seg('e:2', 'through', 70), seg('e:2', 'bounce', 30), seg('e:3', 'through', 20), seg('e:2', 'aimed', 100), seg('e:3', 'through', 60), seg('e:3', 'aimed', 100)];
    const shown = pickSegments(all);
    expect(shown.slice(0, 3).map((s) => [s.to, s.why])).toEqual([['e:1', 'aimed'], ['e:2', 'aimed'], ['e:3', 'aimed']]);
    expect(shown.slice(3).map((s) => s.reach)).toEqual([70, 60]);
    expect(pickSegments(all.slice(0, 4))).toEqual(all.slice(0, 4)); // tir simple : ordre du trajet
  });
  it('compte les obus reçus par chaque cible', () => {
    expect(shellsEach({ segments: [seg('e:1', 'aimed', 100), seg('e:2', 'bounce', 30)], shells: 3 })).toBe(3);
    expect(shellsEach({ segments: [seg('e:1', 'aimed', 100), seg('e:2', 'aimed', 100)], shells: 4 })).toBe(2);
  });
  it('pose les étiquettes sans cacher les plaques ni se recouvrir (844 × 390)', () => {
    const plates: Rect[] = [370, 495, 620, 745].map((x) => ({ x, y: 50, w: 92, h: 60 })), impacts = plates.map((p) => ({ x: p.x + 40, y: 140 }));
    const out = placeChips(impacts, { w: 92, h: 42 }, { w: 844, h: 234 }, plates), hit = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    expect(out).toHaveLength(4);
    for (const [i, c] of out.entries()) {
      for (const p of plates) expect(hit(c, p)).toBe(false);
      for (const o of out.slice(i + 1)) expect(hit(c, o)).toBe(false);
    }
  });
});

describe('menace annoncée', () => {
  const shots = (dmg: number, hits: number, chance: number, first?: number): Pick<IntentPreview, 'shots'> => ({ shots: { dmg, hits, pen: 5, chance: { a: chance }, ...(first !== undefined && { first: { player: 'a', pen: 7, chance: first } }) } });
  it('ignore un obus qui ne peut pas percer', () => {
    expect(threatOn([shots(11, 1, 0)], 'a')).toEqual({ max: 0, mean: 0 });
    expect(threatOn([shots(11, 1, 0), shots(10, 2, 50)], 'a')).toEqual({ max: 20, mean: 10 });
  });
  it('compte à part le premier obus aidé par la Visée, les dégâts directs, et pas ceux des autres', () => {
    expect(threatOn([shots(10, 2, 0, 20)], 'a')).toEqual({ max: 10, mean: 2 });
    expect(threatOn([{ direct: { a: 4, b: 9 } }], 'a')).toEqual({ max: 4, mean: 4 });
    expect(threatOn([shots(10, 1, 50)], 'b')).toEqual({ max: 0, mean: 0 });
  });
});

describe('noms et journal', () => {
  const foe = Object.values(ENEMIES).find((e) => e.moves.length > 0)!;
  it('numérote les ennemis identiques par ordre d’arrivée, sans renommer personne', () => {
    const defs = { 'e:1': foe.id, 'e:10': foe.id };
    expect(enemyName({ 'e:1': foe.id }, 'e:1', fr.l)).toBe(foe.name.fr);
    expect([enemyName(defs, 'e:1', fr.l), enemyName(defs, 'e:10', fr.l)]).toEqual([`${foe.name.fr} A`, `${foe.name.fr} B`]);
    expect(enemyName({ ...defs, 'e:9': foe.id }, 'e:1', fr.l)).toBe(`${foe.name.fr} A`);
    expect(enemyName(defs, 'e:7', fr.l)).toBe('');
  });
  it('dit quel ennemi agit et ce qu’il fait', () => {
    const defs: Record<string, string> = { 'e:1': foe.id, 'e:2': foe.id }, move = foe.moves[0]!;
    const line = logLine({ e: 'enemyMove', unit: 'e:2', move: move.id }, fr, (u) => enemyName(defs, u, fr.l), (u, m) => moveName(defs[u], m, fr.l));
    expect(line).toBe(`${foe.name.fr} B : ${move.name.fr}.`);
    expect(logLine({ e: 'enemyMove', unit: 'e:2', move: 'inconnu' }, fr, () => 'X', () => '')).toBe('X agit.');
  });
});

describe('bulles du premier combat', () => {
  const quiet: CoachScene = { calm: true, preview: null, aiming: false, worn: null, shooter: null, plating: 0, ending: false };
  const shot: ShotPreview = { shells: 1, expected: 5, segments: [{ from: 'p:a', to: 'e:1', why: 'aimed', reach: 100, facing: 'front', pen: 5, armor: 3, chance: 70, dmg: 9 }, { from: 'e:1', to: 'e:2', why: 'bounce', reach: 30, facing: 'flank', pen: 5, armor: 1, chance: 90, dmg: 4 }] };
  it('attend le moment où chaque bulle sert, et ne la montre qu’une fois', () => {
    expect(nextTip(quiet, [])).toBeNull();
    expect(nextTip({ ...quiet, shooter: 'e:1' }, [])).toEqual({ id: 'intent', unit: 'e:1' });
    expect(nextTip({ ...quiet, preview: shot }, ['intent'])?.id).toBe('pierce');
    expect(nextTip({ ...quiet, preview: shot }, ['pierce'])?.id).toBe('bounce');
    expect(nextTip({ ...quiet, preview: shot, shooter: 'e:1' }, ['pierce', 'bounce'])).toBeNull(); // pas d'autre sujet pendant qu'on vise
    expect(nextTip({ ...quiet, worn: 'e:1', shooter: 'e:1' }, [])).toEqual({ id: 'wear', unit: 'e:1' });
    expect(nextTip({ ...quiet, plating: 5 }, [])?.id).toBe('plating');
    expect(nextTip({ ...quiet, ending: true }, ['plating'])).toBeNull();
    expect(nextTip({ ...quiet, calm: false, worn: 'e:1', plating: 5 }, [])).toBeNull();
  });
  it('va aux débutants, sauf choix contraire', () => {
    expect(tipsOn(null, { casemate: 0, billard: 0 })).toBe(true);
    expect(tipsOn(null, { casemate: 2 })).toBe(false);
    expect(tipsOn(true, { casemate: 2 })).toBe(true);
    expect(tipsOn(false, {})).toBe(false);
  });
  it('se pose dans le terrain sans cacher ce qu’elle explique', () => {
    for (const [W, H] of [[844, 234], [390, 560], [1440, 560]] as const) for (const x of [4, W / 2, W - 110]) for (const y of [4, H / 2, H - 40]) {
      const anchor = { x, y, w: 100, h: 34 }, size = { w: 300, h: 118 }, p = placeBubble(anchor, size, { w: W, h: H }, []);
      expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x + size.w).toBeLessThanOrEqual(W); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y + size.h).toBeLessThanOrEqual(H);
      expect(p.x < anchor.x + anchor.w && anchor.x < p.x + size.w && p.y < anchor.y + anchor.h && anchor.y < p.y + size.h, `${W}×${H} ${x},${y}`).toBe(false);
    }
  });
});

describe('carte de l’acte', () => {
  const nodes = createRun({ seed: 'carte', difficulty: 0, players: [{ id: 'a', name: 'A', tank: 'casemate' }] }).state.map.nodes;
  it('monte du départ au boss, sans salle rognée ni collée à sa voisine, dans tous les formats', () => {
    for (const w of [320, 374, 560, 818, 1200]) {
      const m = planMap(w), at = nodes.map((n, i) => ({ n, ...spotOf(n, m, (i * 379) % 1024) }));
      expect(m.hit).toBeGreaterThanOrEqual(44);
      for (const p of at) { expect(p.x - m.node / 2).toBeGreaterThan(2); expect(p.x + m.node / 2).toBeLessThan(m.cross - 2); expect(p.y).toBeGreaterThan(20); expect(p.y).toBeLessThan(m.long - 40); }
      for (const p of at) for (const q of at) if (p.n.id < q.n.id && p.n.kind !== 'boss' && q.n.kind !== 'boss') expect(Math.hypot(p.x - q.x, p.y - q.y), `${w} ${p.n.id} ${q.n.id}`).toBeGreaterThanOrEqual(m.node);
      for (const p of at) for (const id of p.n.next) expect(at.find((q) => q.n.id === id)!.y).toBeLessThan(p.y);
    }
  });
  it('ne garde ouvertes que les salles encore atteignables', () => {
    const first = nodes.find((n) => n.floor === 1)!, left = ahead(nodes, first.id);
    expect(ahead(nodes, null).size).toBe(nodes.length);
    expect(left.has(first.id)).toBe(true);
    expect(left.size).toBeLessThan(nodes.length);
    expect(nodes.filter((n) => n.kind === 'boss').every((n) => left.has(n.id))).toBe(true);
  });
  it('fait suivre la route au tank, d’une salle à l’autre', () => {
    const a = { x: 10, y: 200 }, b = { x: 90, y: 100 };
    expect(onRoad(a, b, 0)).toEqual(a); expect(onRoad(a, b, 1)).toEqual(b); expect(onRoad(a, b, 0.5)).toEqual({ x: 50, y: 150 });
  });
});

describe('texte des cartes', () => {
  it('part d’une taille plausible, et cède de la place au texte long avant de rétrécir', () => {
    expect(guessLevel(20, 'shot')).toBe(0);
    expect(guessLevel(400, 'maneuver')).toBeLessThan(LEVELS);
    expect(guessLevel(120, 'maneuver')).toBeGreaterThanOrEqual(ROOMY);
    expect(fitClass(ROOMY - 1)).not.toContain('roomy');
    expect(fitClass(ROOMY)).toBe(`fit-${ROOMY} roomy`);
  });
  it('ne compare deux versions que si leurs valeurs se correspondent', () => {
    expect(sameShape('Inflige {dmg:9}, PEN {pen:5}.', 'Inflige {dmg:11}, PEN {pen:7}. **Épuise**.')).toBe(true);
    expect(sameShape('Gagne {plating:5}.', 'Pioche 1. Inflige {dmg:5}.')).toBe(false);
  });
});

describe('plaque au-dessus des images détourées', () => {
  const slot = { y: 200, h: 200, compact: false };
  it('suit la hauteur réelle de l’engin', () => {
    const low = plateAt(slot, { w: 900, h: 320 }, true), tall = plateAt(slot, { w: 640, h: 640 }, true);
    expect(low).toBeLessThan(0.75);
    expect(tall).toBeGreaterThan(0.98);
  });
  it('reste sous la barre du haut quand le terrain est bas', () => {
    expect(plateAt({ y: 104, h: 200, compact: false }, { w: 640, h: 640 }, true)).toBeCloseTo(0.87);
    expect(plateAt(slot, { w: 640, h: 640 }, false)).toBeCloseTo(0.87);
  });
});

describe('tour ennemi à l’écran', () => {
  const seg = { from: 'e:1', to: 'p:a', facing: 'front', pen: 6, armor: 6, chance: 50, result: 'pierce', dmg: 9, absorbed: 0, why: 'aimed' } as const;
  it('annonce la cible du premier obus, sans déborder sur l’ennemi suivant', () => {
    const beats = toBeats([
      { e: 'turnStart', turn: 1, side: 'enemies' }, { e: 'enemyMove', unit: 'e:2', move: 'x' }, { e: 'plating', unit: 'e:2', n: 6 },
      { e: 'enemyMove', unit: 'e:1', move: 'y' }, { e: 'shot', shooter: 'e:1', segments: [seg] }, { e: 'turnStart', turn: 2, side: 'players' },
    ] as Parameters<typeof toBeats>[0]);
    expect(beats.map((_, i) => aimOf(beats, i))).toEqual([null, null, null, 'p:a', null, null]);
  });
});

it('montre les dégâts par paliers, du neuf à la casse', () => {
  expect([100, 76, 75, 51, 50, 26, 25, 0].map((hp) => wearOf(hp, 100))).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  expect(wearOf(0, 0)).toBe(3);
});
