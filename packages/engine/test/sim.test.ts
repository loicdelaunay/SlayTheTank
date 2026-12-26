/** Parties complètes jouées par le bot, avec le vrai combat et le vrai contenu. */
import { describe, expect, it } from 'vitest';
import type { GameEvent, RunState, TankId } from '../src/types.ts';
import { legalActions } from '../src/legal.ts';
import { TANKS } from '../src/registry.ts';
import { applyAction, createRun, forceReady, removePlayer } from '../src/run.ts';
import { viewFor } from '../src/view.ts';
import { botAction } from '../sim/bot.ts';
import { playGame } from '../sim/game.ts';

const IDS = Object.keys(TANKS) as TankId[];
const team = (tank: TankId, n: number): TankId[] => Array.from({ length: n }, (_, i) => IDS[(IDS.indexOf(tank) + i) % IDS.length]!);
const cases = IDS.flatMap((tank) => [1, 2, 3, 4].map((n) => [tank, n] as const));

const start = (tanks: TankId[], seed: string, difficulty = 0): RunState => createRun({
  seed, difficulty, players: tanks.map((tank, i) => ({ id: `j${i}`, name: 'J', tank })),
}).state;

/** Invariants vrais après n'importe quelle action. */
function check(s: RunState): void {
  for (const p of s.players) {
    if (p.hp < 0 || p.hp > p.maxHp || !Number.isInteger(p.hp)) throw new Error(`PV hors bornes : ${p.hp}/${p.maxHp}`);
    if (p.scrap < 0 || !Number.isInteger(p.scrap)) throw new Error(`ferraille : ${p.scrap}`);
    if (new Set(p.deck.map((c) => c.uid)).size !== p.deck.length) throw new Error('uid en double dans le deck');
  }
  for (const u of [...(s.combat?.enemies ?? []), ...(s.combat?.players ?? []).map((p) => p.unit)]) {
    const bad = [u.hp, u.armor, u.plating].some((n) => !Number.isInteger(n) || n < 0) || u.hp > u.maxHp;
    if (bad || (u.alive && u.hp <= 0)) throw new Error(`unité incohérente : ${JSON.stringify(u)}`);
  }
}

describe('parties complètes', () => {
  it.each(cases)('%s à %i va au bout', (tank, n) => {
    let step = 0;
    const game = playGame({
      // Les deux difficultés extrêmes sont couvertes pour chaque tank et chaque taille d'équipe.
      seed: `complet-${n}`, tanks: team(tank, n), difficulty: (IDS.indexOf(tank) + n) % 2 ? 0 : 10,
      onStep: ({ state, events }) => {
        check(state);
        // L'aller-retour JSON est coûteux : une action sur treize suffit pour croiser toutes les phases.
        if (step++ % 13 === 0) {
          expect(JSON.parse(JSON.stringify(state))).toStrictEqual(state);
          expect(JSON.parse(JSON.stringify(events))).toStrictEqual(events);
        }
      },
    });
    expect(game.totalFloors).toBeGreaterThan(0);
    expect(game.won || game.killedBy).toBeTruthy();
  });

  /** Coque démesurée, réparée avant chaque action : la partie traverse les trois actes, donc aussi le contenu tardif. */
  it.each([...IDS.map((tank) => [tank, 1] as const), ['billard', 4] as const])('%s à %i, increvable, bat les trois boss', (tank, n) => {
    let s = start(team(tank, n), `increvable-${n}`);
    const bosses = new Set<string>();
    for (let step = 0; s.phase !== 'victory'; step++) {
      if (step > 30_000) throw new Error(`trop long : acte ${s.act}, salle ${s.floor}, ${s.phase} ${s.combat?.encounter ?? ''}`);
      s = structuredClone(s);
      for (const p of s.players) p.hp = p.maxHp = 5000;
      for (const p of s.combat?.players ?? []) p.unit.hp = p.unit.maxHp = 5000;
      const p = s.players.find((q) => botAction(s, q.id))!;
      s = applyAction(s, p.id, botAction(s, p.id)!).state;
      expect(s.phase, `défaite contre ${s.combat?.encounter ?? ''}`).not.toBe('defeat');
      if (s.combat?.kind === 'boss') bosses.add(s.combat.encounter);
      if (step % 25 === 0) { check(s); expect(JSON.parse(JSON.stringify(s))).toStrictEqual(s); }
    }
    expect(bosses.size).toBe(3);
    expect(s).toMatchObject({ act: 3, floor: 16, totalFloors: 48 });
  });

  it('rejoue exactement la même partie avec la même graine', () => {
    const log = (seed: string): string[] => {
      const out: string[] = [];
      playGame({ seed, tanks: ['billard', 'demonteur'], difficulty: 2, onStep: ({ state, events }) => { out.push(JSON.stringify([events, state.rng])); } });
      return out;
    };
    const a = log('meme');
    expect(log('meme')).toEqual(a);
    expect(log('autre')).not.toEqual(a);
  });

  it('continue après une sauvegarde JSON, à l\'identique', () => {
    const next = (s: RunState): { state: RunState; events: GameEvent[] } => {
      const p = s.players.find((x) => botAction(s, x.id))!;
      return applyAction(s, p.id, botAction(s, p.id)!);
    };
    let live = start(['demonteur'], 'sauvegarde');
    let saved = structuredClone(live);
    for (let i = 0; i < 250 && live.phase !== 'defeat' && live.phase !== 'victory'; i++) {
      live = next(live).state;
      saved = JSON.parse(JSON.stringify(next(saved).state)) as RunState;
      expect(saved).toStrictEqual(live);
    }
  });
});

describe('coups légaux et joueurs absents, en vrai combat', () => {
  it('accepte toute action annoncée par legalActions', () => {
    let s = start(team('casemate', 2), 'legal');
    let x = 7;
    const rand = (k: number): number => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return Math.floor((x / 2 ** 32) * k); };
    for (let step = 0; step < 400 && s.phase !== 'defeat' && s.phase !== 'victory'; step++) {
      const moves = s.players.flatMap((p) => legalActions(s, p.id).map((action) => ({ id: p.id, action })));
      expect(moves.length).toBeGreaterThan(0);
      for (const m of moves) expect(() => applyAction(s, m.id, m.action), JSON.stringify(m)).not.toThrow();
      // Les tours avancent : on évite d'annuler un « Prêt » ou de jeter ses ravitaillements.
      const useful = moves.filter(({ action: a }) => a.t !== 'tossPotion' && !(a.t === 'ready' && !a.on));
      const m = useful[rand(useful.length)] ?? moves[0]!;
      s = applyAction(s, m.id, m.action).state;
      for (const p of s.players) viewFor(s, p.id);
    }
  });

  it('forceReady seul mène toujours la partie à son terme', () => {
    let s = start(team('casemate', 2), 'absents');
    let steps = 0;
    while (s.phase !== 'defeat' && s.phase !== 'victory') {
      if (++steps > 3000) throw new Error(`bloqué en ${s.phase}, salle ${s.floor}`);
      for (const p of [...s.players]) if (s.phase !== 'defeat' && s.phase !== 'victory') s = forceReady(s, p.id).state;
    }
    expect(s.phase).toBe('defeat');
  });

  it('un joueur qui part à n\'importe quel moment ne bloque pas les autres', () => {
    for (let quitAt = 1; quitAt < 120; quitAt += 9) {
      let s = start(team('casemate', 3), `depart-${quitAt}`);
      for (let step = 0; step < quitAt + 60 && s.phase !== 'defeat' && s.phase !== 'victory'; step++) {
        if (step === quitAt) s = removePlayer(s, 'j1').state;
        const p = s.players.find((q) => botAction(s, q.id));
        if (s.phase === 'defeat') break;
        expect(p, `bloqué en ${s.phase} après le départ`).toBeDefined();
        s = applyAction(s, p!.id, botAction(s, p!.id)!).state;
      }
    }
  });
});
