/** Ce qui se juge sur tout le contenu à la fois : noms, typographie, durées qui servent vraiment, cartes qui tourneraient sans fin. */
import { describe, expect, it } from 'vitest';
import type { Effect, GameEvent, L10n, RunState, StatusId, TankId } from '../src/types.ts';
import { applyCombatAction, combatOutcome, legalCombatActions, startCombat } from '../src/combat.ts';
import { describeEventOption, plainText } from '../src/describe.ts';
import { CARDS, ENCOUNTERS, ENEMIES, EVENTS, POTIONS, RELICS, TANKS } from '../src/registry.ts';
import { previewIntent } from '../src/preview.ts';
import { createRun, forceReady } from '../src/run.ts';
import { STATUSES } from '../src/statuses.ts';
import { viewFor } from '../src/view.ts';

const LANGS = ['fr', 'en'] as const;

/** Un combat réel avec le paquet donné (`+` : carte peinte). */
function battle(tank: TankId, encounter: string, deck: string[], relics: string[] = [], seed = 'global'): RunState {
  const { state } = createRun({ seed, difficulty: 0, players: [{ id: 'j1', name: 'Essai', tank }] });
  const p = state.players[0]!;
  p.deck = deck.map((id, i) => ({ uid: `d${i}`, id: id.replace('+', ''), up: id.endsWith('+') }));
  p.relics = relics.map((id) => ({ id }));
  startCombat(state, encounter, 'combat', []);
  return state;
}

describe('noms et textes', () => {
  const named: [string, L10n][] = [
    ...[CARDS, RELICS, POTIONS, ENEMIES, TANKS, STATUSES].flatMap((dict) => Object.values(dict).map((d): [string, L10n] => [d.id, d.name])),
    ...Object.values(EVENTS).map((e): [string, L10n] => [e.id, e.title]),
  ];
  it('chaque nom ne désigne qu’une chose dans tout le jeu', () => {
    for (const lang of LANGS) {
      const owners = new Map<string, string[]>();
      for (const [id, name] of named) owners.set(name[lang].toLowerCase(), [...(owners.get(name[lang].toLowerCase()) ?? []), id]);
      expect([...owners].filter(([, ids]) => ids.length > 1), lang).toEqual([]);
    }
  });
  it('typographie : apostrophes et guillemets courbes, espaces insécables, partout', () => {
    const bad: string[] = [];
    const read = (v: unknown, path: string): void => {
      if (!v || typeof v !== 'object') return;
      const { fr, en } = v as Partial<L10n>;
      if (typeof fr === 'string' && typeof en === 'string') {
        if (/['"]| [;:!?%»]|« /.test(fr)) bad.push(`${path} : ${fr}`);
        if (/['"]|\u00A0| [;:!?%]/.test(en)) bad.push(`${path} : ${en}`);
        return;
      }
      for (const [key, sub] of Object.entries(v)) read(sub, `${path}.${key}`);
    };
    read({ CARDS, RELICS, POTIONS, ENEMIES, EVENTS, TANKS }, '');
    expect(bad).toEqual([]);
  });
  it('un choix d’événement ne répète jamais deux fois la même phrase', () => {
    for (const lang of LANGS) for (const e of Object.values(EVENTS)) for (const o of e.options) {
      const said = plainText(describeEventOption(o, lang)).split(/(?<=\.) /);
      expect(new Set(said).size, `${e.id} : ${said.join(' ')}`).toBe(said.length);
    }
  });
});

describe('durées', () => {
  const grants = (effects: readonly Effect[], id: StatusId): boolean => effects.some((fx) => fx.op === 'status' && fx.id === id && (fx.to === 'self' || fx.to === 'team'));
  /** Pose l'effet, passe le tour et rend les événements du tour ennemi et du début du suivant. */
  function live(tank: TankId, use: (s: RunState) => void): { s: RunState; events: GameEvent[] } {
    const s = battle(tank, 'a1e-herisson', Array<string>(5).fill(`${tank}-renfort`));
    use(s);
    const events: GameEvent[] = [];
    applyCombatAction(s, 'j1', { t: 'ready', on: true }, events);
    return { s, events };
  }
  const sources: [string, StatusId, ReturnType<typeof live>][] = (['fumigene', 'blocage'] as const).flatMap((id) => [
    ...Object.values(CARDS).filter((c) => grants(c.effects, id)).flatMap((c) => [false, true].map((up): [string, StatusId, ReturnType<typeof live>] => {
      const tank = c.pool in TANKS ? c.pool as TankId : 'casemate';
      return [c.id + (up ? '+' : ''), id, live(tank, (s) => {
        const seat = s.combat!.players[0]!;
        seat.hand = [{ uid: 'essai', id: c.id, up }];
        applyCombatAction(s, 'j1', { t: 'play', card: 'essai' }, []);
      })];
    })),
    ...Object.values(POTIONS).filter((p) => grants(p.effects, id)).map((p): [string, StatusId, ReturnType<typeof live>] => [p.id, id, live('casemate', (s) => {
      s.players[0]!.potions[0] = p.id;
      applyCombatAction(s, 'j1', { t: 'potion', slot: 0 }, []);
    })]),
  ]);

  it('Fumigène et Arc-boutement servent pendant le tour ennemi qui suit', () => {
    expect(sources.length).toBeGreaterThan(8);
    for (const [label, id, { events }] of sources) {
      if (id === 'fumigene') {
        const aimed = events.flatMap((e) => (e.e === 'shot' ? e.segments.filter((x) => x.why === 'aimed') : []));
        expect(aimed.length, label).toBeGreaterThan(0);
        for (const x of aimed) expect(x.chance, label).toBe(Math.max(0, 100 - 2 * Math.max(0, x.armor - x.pen)));
      } else expect(events.some((e) => e.e === 'plating' && e.unit === 'p:j1' && e.n < 0), label).toBe(false);
    }
  });
  it('le nombre affiché est celui des tours qu’il reste à couvrir : à zéro, plus rien ne protège', () => {
    for (const [label, id, { s }] of sources) {
      const left = s.combat!.players[0]!.unit.statuses[id] ?? 0;
      expect(left, label).toBe(label.startsWith('potion-') ? 1 : 0);
    }
  });
});

describe('aucune carte ne tourne sans fin', () => {
  it('Bille fétiche : au plus six par tour, même contre un Blindage qui ne s’use pas', () => {
    for (const encounter of ['a3n-galerie-des-glaces', 'a3w-eclats-de-chrome', 'a3n-sous-les-projecteurs']) for (const card of ['billard-bille-fetiche', 'billard-bille-fetiche+']) {
      for (let g = 0; g < 12; g++) {
        const s = battle('billard', encounter, [card], [], `bille-${g}`);
        const seat = s.combat!.players[0]!;
        seat.unit.statuses.aveugle = 1; // PEN trop basse : tout ricoche
        let played = 0;
        while (!combatOutcome(s) && seat.hand[0] && played < 60) {
          applyCombatAction(s, 'j1', { t: 'play', card: seat.hand[0].uid, target: s.combat!.enemies.find((e) => e.alive)!.id }, []);
          played++;
        }
        expect(played, `${encounter}, graine ${g}`).toBeLessThanOrEqual(6);
        expect(combatOutcome(s)).toBeNull();
      }
    }
  });
  it('Série en cours, cartes gratuites et petit paquet : le tour s’arrête bien avant la limite de sécurité', () => {
    const deck = [...Array<string>(4).fill('billard-tir'), 'billard-renfort', 'billard-renfort', 'billard-special-1', 'billard-special-2',
      'neutral-goutte-d-huile', 'neutral-goutte-d-huile', 'billard-serie-en-cours+', 'malus-rouille'];
    let most = 0;
    for (let g = 0; g < 20; g++) {
      const s = battle('billard', 'a2b-coucou', deck, ['billard-craie', 'evt-notice-manquante'], `serie-${g}`);
      const me = s.combat!.players[0]!;
      for (let turn = 1; turn <= 6 && !combatOutcome(s); turn++) {
        me.unit.hp = me.unit.maxHp;
        for (let n = 0; !combatOutcome(s); n++) {
          // Le Système d'abord, puis ce qui est gratuit, puis le reste.
          const rank = (uid: string): number => { const c = CARDS[me.hand.find((h) => h.uid === uid)!.id]!; return c.type === 'system' ? 0 : c.cost === 0 ? 1 : 2; };
          const plays = legalCombatActions(s, 'j1').flatMap((a) => (a.t === 'play' ? [a] : [])).sort((a, b) => rank(a.card) - rank(b.card));
          if (!plays[0]) break;
          applyCombatAction(s, 'j1', plays[0], []);
          most = Math.max(most, n + 1);
        }
        if (!combatOutcome(s)) applyCombatAction(s, 'j1', { t: 'ready', on: true }, []);
      }
    }
    expect(most).toBeLessThanOrEqual(20);
  });
  it('Série en cours : au plus trois fois par tour, quel que soit le nombre de cartes jouées', () => {
    for (const card of ['billard-serie-en-cours', 'billard-serie-en-cours+']) {
      const s = battle('billard', 'a2b-coucou', [card, ...Array<string>(4).fill('billard-tir')]);
      const seat = s.combat!.players[0]!;
      applyCombatAction(s, 'j1', { t: 'play', card: seat.hand.find((c) => c.id === 'billard-serie-en-cours')!.uid }, []);
      seat.hand = Array.from({ length: 40 }, (_, i) => ({ uid: `v${i}`, id: 'neutral-coup-de-tournevis', up: false }));
      const events: GameEvent[] = [];
      for (let i = 0; i < 40; i++) applyCombatAction(s, 'j1', { t: 'play', card: `v${i}`, target: 'e:1' }, events);
      expect(events.filter((e) => e.e === 'status' && e.id === 'elan' && e.n > 0), card).toHaveLength(3);
    }
  });
});

describe('intentions annoncées', () => {
  /** Joue chaque rencontre en passant son tour, sur un tank increvable, et compare l'annonce au tour ennemi qui suit. */
  it('disent ce qui arrive : dégâts directs et Renfort de chaque ennemi, premier obus du premier à tirer', () => {
    const wrong = new Set<string>();
    let checked = 0;
    for (const { id } of Object.values(ENCOUNTERS)) for (const armor of [3, 6]) {
      const s = battle('demonteur', id, ['malus-rouille', ...Array<string>(6).fill('demonteur-renfort')], [], `annonce-${armor}`);
      for (let turn = 1; turn <= 7 && !combatOutcome(s); turn++) {
        const me = s.combat!.players[0]!.unit;
        Object.assign(me, { hp: 3000, maxHp: 3000, armor, plating: turn % 2 ? 14 : 4 });
        if (turn === 3) for (const e of s.combat!.enemies) e.statuses.visee = 2;
        const view = viewFor(s, 'j1');
        const plans = s.combat!.enemies.filter((e) => e.alive).map((e) => ({ e, move: ENEMIES[e.def]!.moves.find((m) => m.id === e.move)!, plan: previewIntent(view, e.id) }));
        const events: GameEvent[] = [];
        applyCombatAction(s, 'j1', { t: 'ready', on: true }, events);
        const acts = events.flatMap((e, i) => (e.e === 'enemyMove' ? [{ unit: e.unit, at: i }] : []));
        const end = events.findLastIndex((e) => e.e === 'turnStart' && e.side === 'players');
        acts.forEach(({ unit, at }, k) => {
          const { e, move, plan } = plans.find((x) => x.e.id === unit)!;
          const seen = events.slice(at, acts[k + 1]?.at ?? (end > at ? end : undefined));
          const sum = (f: (x: GameEvent) => number): number => seen.reduce((n, x) => n + f(x), 0);
          const check = (what: string, said: unknown, real: unknown): void => { checked++; if (said !== real) wrong.add(`${id}, ${e.def}/${move.id}, ${what} : ${String(said)} annoncé, ${String(real)} réel`); };
          check('directs', plan.direct?.j1 ?? 0, sum((x) => (x.e === 'damage' && x.source === 'direct' && x.unit === me.id ? x.n + x.absorbed : 0)));
          // Une condition sur la cible peut basculer à cause des jets des voisins de gauche.
          if (plan.plating !== undefined && (k === 0 || !move.effects.some((fx) => fx.op === 'if'))) check('Renfort', plan.plating, sum((x) => (x.e === 'plating' && x.unit === unit && x.n > 0 ? x.n : 0)));
          const shot = seen.find((x) => x.e === 'shot' && x.shooter === unit);
          const hit = shot?.e === 'shot' ? shot.segments[0]! : undefined;
          check('tire', plan.shots !== undefined, hit !== undefined);
          if (k > 0 || !hit || !plan.shots) return;
          const { first, dmg } = plan.shots;
          check('PEN', first?.pen ?? plan.shots.pen, hit.pen);
          check('chance', first?.chance ?? plan.shots.chance.j1, hit.chance);
          if (hit.result === 'pierce') check('dégâts', dmg, hit.dmg + hit.absorbed);
        });
      }
    }
    expect([...wrong]).toEqual([]);
    expect(checked).toBeGreaterThan(2000);
  });
});

describe('joueur absent', () => {
  it('aucun événement passé de force ne lui coûte quoi que ce soit', () => {
    for (const def of Object.values(EVENTS)) for (const tank of Object.keys(TANKS) as TankId[]) for (const rich of [false, true]) {
      const { state } = createRun({ seed: `absent-${def.id}`, difficulty: 0, players: [{ id: 'a', name: 'A', tank }] });
      state.phase = 'event';
      state.nodeId = state.map.nodes[0]!.id;
      const before = state.players[0]!;
      before.event = { id: def.id };
      before.hp = 40;
      if (rich) before.scrap = 500;
      const after = forceReady(state, 'a').state.players[0]!;
      const label = `${def.id}, ${tank}`;
      expect(after.deck.filter((c) => CARDS[c.id]!.pool === 'malus'), label).toEqual([]);
      expect(after.deck.length, label).toBeGreaterThanOrEqual(before.deck.length);
      expect(after.hp, label).toBeGreaterThanOrEqual(40);
      expect(after.maxHp, label).toBeGreaterThanOrEqual(before.maxHp);
      expect(after.scrap, label).toBeGreaterThanOrEqual(before.scrap);
      expect(after.relics.slice(0, 1), label).toEqual(before.relics);
      expect(after.done || after.event === undefined, label).toBe(true);
    }
  });
  it('connaît encore toutes les rencontres citées ici', () => {
    for (const id of ['a1e-herisson', 'a2b-coucou', 'a3n-galerie-des-glaces', 'a3w-eclats-de-chrome', 'a3n-sous-les-projecteurs']) expect(ENCOUNTERS[id], id).toBeDefined();
  });
});
