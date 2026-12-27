/**
 * Banc d'essai d'un seul combat : npm run sim:combat -- --tank casemate --enemy a1b-presse --runs 40 [--log] [--deck id,id+,...]
 * Rejoue la même rencontre avec les deux bots, coque pleine et paquet de départ (ou donné), et compare PV perdus et victoires.
 * Avec --log, raconte le premier combat coup par coup : c'est là qu'on voit si le bot joue bien.
 */
import type { Action, CardInst, RunState, TankId } from '../src/types.ts';
import { startCombat } from '../src/combat.ts';
import { CARDS, encounterDef, ENCOUNTERS } from '../src/registry.ts';
import { applyAction, createRun } from '../src/run.ts';
import { readArgs } from './args.ts';
import { makePilot } from './game.ts';
import type { BotName } from './game.ts';
import { DEFAULT_TACTICS } from './tactician.ts';
import type { TacticianOptions } from './tactician.ts';

export interface Trial { tanks: TankId[]; encounter: string; seed: string; bot: BotName; deck?: { id: string; up: boolean }[]; relics?: string[]; difficulty?: number; tactics?: TacticianOptions; log?: (line: string) => void; hp?: number }
export interface TrialResult { won: boolean; lost: number; turns: number; /** PV retirés aux ennemis à chaque tour. */ dealt: number[] }

export function fight(o: Trial): TrialResult {
  const s: RunState = structuredClone(createRun({ seed: o.seed, difficulty: o.difficulty ?? 0, players: o.tanks.map((tank, i) => ({ id: `b${i}`, name: 'B', tank })) }).state);
  for (const p of s.players) {
    if (o.deck) p.deck = o.deck.map((c, i): CardInst => ({ uid: `d${i}`, ...c }));
    for (const id of o.relics ?? []) p.relics.push({ id });
    if (o.hp) p.hp = Math.round(p.maxHp * o.hp);
  }
  const { kind, act } = encounterDef(o.encounter);
  s.act = act;
  const ev: never[] = [];
  startCombat(s, o.encounter, kind === 'boss' ? 'boss' : kind === 'elite' ? 'elite' : 'combat', ev);
  const before = s.players.map((p) => p.hp);
  const pilot = makePilot(o.bot, o.tactics);
  let state = s;
  let turns = 1;
  let shown = 0;
  const dealt: number[] = [];
  while (state.phase === 'combat') {
    for (const p of state.players) {
      const c = state.combat;
      if (!c) break;
      if (o.log && c.turn !== shown) {
        shown = c.turn;
        o.log(`\n== tour ${c.turn}`);
        for (const e of c.enemies) if (e.alive) o.log(`   ${e.id} ${e.def} ${e.hp}/${e.maxHp} bl${e.armor} rf${e.plating} ${JSON.stringify(e.statuses)} -> ${e.move}`);
      }
      const action: Action | null = pilot(state, p.id);
      if (!action) continue;
      if (o.log) {
        const seat = c.players.find((q) => q.playerId === p.id)!;
        const card = action.t === 'play' ? seat.hand.find((h) => h.uid === action.card) : undefined;
        if (action.t === 'play' || action.t === 'ready') {
          o.log(` ${p.id} PV${seat.unit.hp} bl${seat.unit.armor} rf${seat.unit.plating} E${seat.energy} ${JSON.stringify(seat.unit.statuses)} main[${seat.hand.map((h) => CARDS[h.id]!.name.fr + (h.up ? '+' : '')).join(', ')}]`);
        }
        o.log(`    -> ${card ? `${CARDS[card.id]!.name.fr}${card.up ? '+' : ''} ${(action as { target?: string }).target ?? ''}` : JSON.stringify(action)}`);
      }
      const r = applyAction(state, p.id, action);
      const foes = new Set(c.enemies.map((e) => e.id));
      for (const e of r.events) {
        const n = e.e === 'shot' ? e.segments.reduce((sum, g) => sum + (foes.has(g.to) ? g.dmg : 0), 0) : e.e === 'damage' && foes.has(e.unit) ? e.n : 0;
        if (n > 0) dealt[c.turn - 1] = (dealt[c.turn - 1] ?? 0) + n;
      }
      if (o.log) for (const e of r.events) if (e.e === 'shot') o.log(`       ${e.segments.map((g) => `${g.to} ${g.chance}% ${g.result === 'pierce' ? `perce ${g.dmg}(${g.absorbed})` : 'ricoche'}${g.kill ? ' DETRUIT' : ''}`).join(' > ')}`);
      state = r.state;
      if (state.combat) turns = state.combat.turn;
    }
  }
  const lost = state.players.reduce((n, p, i) => n + before[i]! - (state.phase === 'defeat' ? 0 : p.hp), 0) / state.players.length;
  return { won: state.phase !== 'defeat', lost, turns, dealt: Array.from(dealt, (n) => n ?? 0) };
}

if (process.argv[1]?.endsWith('lab.ts')) {
  const { args, number } = readArgs(process.argv.slice(2), ['tank', 'enemy', 'runs', 'log', 'deck', 'bot', 'relics', 'difficulty', 'particles', 'beam', 'seed']);
  const tanks = (args.get('tank') ?? 'casemate').split(',') as TankId[];
  const wanted = (args.get('enemy') ?? 'a1b-presse').split(',');
  const list = wanted.flatMap((w) => Object.keys(ENCOUNTERS).filter((id) => id.startsWith(w)));
  const deck = args.get('deck')?.split(',').map((x) => ({ id: x.replace('+', ''), up: x.endsWith('+') }));
  const tactics = { particles: number('particles', DEFAULT_TACTICS.particles, 1, 32), beam: number('beam', DEFAULT_TACTICS.beam, 1, 64) };
  const runs = number('runs', 30, 1, 10_000);
  const relics = args.get('relics')?.split(',');
  const difficulty = number('difficulty', 0, 0, 10);
  const seed = args.get('seed') ?? 'labo';
  const base = { tanks, difficulty, tactics, ...(deck ? { deck } : {}), ...(relics ? { relics } : {}) };
  if (args.has('log')) fight({ ...base, encounter: list[0]!, seed: `${seed}-0`, bot: (args.get('bot') ?? 'tacticien') as BotName, log: (l) => console.log(l) });
  else {
    for (const encounter of list) {
      const cells = (['glouton', 'tacticien'] as const).map((bot) => {
        const t0 = performance.now();
        const all = Array.from({ length: runs }, (_, i) => fight({ ...base, encounter, seed: `${seed}-${i}`, bot }));
        const avg = (f: (r: TrialResult) => number): string => (all.reduce((n, r) => n + f(r), 0) / runs).toFixed(1);
        return `${bot.slice(0, 5)} PV-${avg((r) => r.lost).padStart(5)} gagné ${avg((r) => (r.won ? 100 : 0)).padStart(5)}% tours ${avg((r) => r.turns).padStart(4)} ${((performance.now() - t0) / runs).toFixed(0).padStart(4)}ms`;
      });
      console.log(encounter.padEnd(30), cells.join('  |  '));
    }
  }
}
