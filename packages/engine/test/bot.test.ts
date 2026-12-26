/** Le tacticien, juge de l'équilibrage : il doit jouer juste, sans tricher et toujours pareil. */
import { describe, expect, it } from 'vitest';
import type { RunState, TankId } from '../src/types.ts';
import { startCombat } from '../src/combat.ts';
import { TANKS } from '../src/registry.ts';
import { createRun } from '../src/run.ts';
import { makePilot, playGame } from '../sim/game.ts';
import { fight } from '../sim/lab.ts';
import { wilson } from '../sim/report.ts';
import { copyFight, planTurn } from '../sim/tactician.ts';

const IDS = Object.keys(TANKS) as TankId[];
function battle(tank: TankId, encounter: string, seed = 'essai'): RunState {
  const s = structuredClone(createRun({ seed, difficulty: 0, players: [{ id: 'j1', name: 'J', tank }] }).state);
  startCombat(s, encounter, 'combat', []);
  return s;
}

describe('tacticien', () => {
  it('ne lit ni la graine, ni les tirages à venir, ni l’ordre de la pioche', () => {
    for (const tank of IDS) {
      const s = battle(tank, 'a1n-forteresse-et-moustique');
      const other: RunState = { ...structuredClone(s), seed: 'tout autre graine', rng: { shot: 12345, shuffle: 6789, misc: 4, ai: 5 } };
      other.combat!.players[0]!.draw.reverse();
      expect(planTurn(other, 'j1'), tank).toEqual(planTurn(s, 'j1'));
    }
  });
  it('ne modifie pas l’état qu’on lui montre', () => {
    const s = battle('rempart', 'a1n-poste-d-observation');
    const before = structuredClone(s);
    planTurn(s, 'j1');
    expect(s).toEqual(before);
    const copy = copyFight(s, true);
    copy.combat!.players[0]!.hand.pop();
    copy.combat!.enemies[0]!.statuses.fissure = 3;
    copy.combat!.players[0]!.draw[0]!.up = true;
    expect(s).toEqual(before);
  });
  it('achève un ennemi à sa portée plutôt que de le laisser tirer', () => {
    const s = battle('casemate', 'a1w-premier-feu');
    const [foe, other] = s.combat!.enemies;
    Object.assign(other!, { hp: 0, alive: false });
    Object.assign(foe!, { hp: 5, armor: 0 });
    const [first] = planTurn(s, 'j1').path;
    expect(first).toMatchObject({ t: 'play', target: foe!.id });
  });
  it('perd moins de PV que l’ancien bot, sur les mêmes combats', () => {
    const lost = (bot: 'tacticien' | 'glouton'): number => {
      let sum = 0;
      for (const tank of IDS) for (const encounter of ['a1w-premier-feu', 'a1n-forteresse-et-moustique', 'a1e-chantier']) {
        for (let i = 0; i < 4; i++) sum += fight({ tanks: [tank], encounter, seed: `duel-${i}`, bot }).lost;
      }
      return sum;
    };
    expect(lost('tacticien')).toBeLessThan(lost('glouton'));
  });
  it('joue des parties entières, seul ou à deux, et rejoue la même avec la même graine', () => {
    for (const tanks of [['demonteur'], ['billard', 'rempart']] as TankId[][]) {
      const game = (): unknown => playGame({ seed: 'entiere', tanks, difficulty: 0, bot: 'tacticien', tactics: { particles: 2, beam: 2 } });
      const a = game();
      expect(a).toMatchObject({ seed: 'entiere' });
      expect(game()).toEqual(a);
    }
  });
  it('n’a rien à dire quand ce n’est pas à lui', () => {
    const s = battle('billard', 'a1w-premier-feu');
    s.combat!.players[0]!.ready = true;
    expect(makePilot('tacticien')(s, 'j1')).toBeNull();
    expect(makePilot('tacticien')(s, 'inconnu')).toBeNull();
  });
});

describe('statistiques', () => {
  it('intervalle de Wilson', () => {
    expect(wilson(0, 0)).toEqual([0, 100]);
    const [lo, hi] = wilson(90, 300);
    expect(lo).toBeCloseTo(25.1, 0);
    expect(hi).toBeCloseTo(35.4, 0);
  });
});
