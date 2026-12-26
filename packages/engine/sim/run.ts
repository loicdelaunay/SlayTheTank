/**
 * Simulateur : npm run sim -- --runs 200 --tank billard --players 1 --difficulty 0 --json
 * Joue des parties complètes avec un bot, réparties sur les cœurs disponibles, puis imprime un rapport d'équilibrage.
 *   --tank   un tank, « all » (défaut) ou une équipe : billard,rempart
 *   --bot    « tacticien » (défaut) ou « glouton », l'ancien bot, pour comparer
 *   --seed   préfixe des graines (défaut : sim)   --top  longueur des tableaux   --jobs  nombre de processus légers
 *   --particles, --beam  profondeur de calcul du tacticien
 * Le tableau complet par tank, taille d'équipe et difficulté : npm run bilan (sim/bilan.ts).
 */
import type { TankId } from '../src/types.ts';
import { TANKS } from '../src/registry.ts';
import { readArgs } from './args.ts';
import type { BotName } from './game.ts';
import { cores, playAll, TANK_IDS, teamOf } from './pool.ts';
import type { Job } from './pool.ts';
import { report, round } from './report.ts';
import type { Report } from './report.ts';
import { DEFAULT_TACTICS } from './tactician.ts';

// ─── Arguments ────────────────────────────────────────────────────────────────────────────────────
interface Options { runs: number; teams: TankId[][]; difficulty: number; json: boolean; seed: string; top: number; jobs: number; bot: BotName; particles: number; beam: number }

function parseArgs(argv: readonly string[]): Options {
  const { args, number } = readArgs(argv, ['runs', 'tank', 'players', 'difficulty', 'json', 'seed', 'top', 'jobs', 'bot', 'particles', 'beam']);
  const players = number('players', 1, 1, 4);
  const names = (args.get('tank') ?? 'all').split(',') as TankId[];
  const all = names.length === 1 && (names[0] as string) === 'all';
  for (const name of all ? [] : names) if (!TANK_IDS.includes(name)) throw new Error(`tank inconnu : ${name} (${TANK_IDS.join(', ')}, all)`);
  const bot = (args.get('bot') ?? 'tacticien') as BotName;
  if (bot !== 'tacticien' && bot !== 'glouton') throw new Error('--bot attend tacticien ou glouton');
  return {
    runs: number('runs', 100, 1, 100_000), teams: all ? TANK_IDS.map((t) => teamOf([t], players)) : [teamOf(names, players)],
    difficulty: number('difficulty', 0, 0, 10), json: args.has('json'), seed: args.get('seed') ?? 'sim',
    top: number('top', 12, 1, 500), jobs: number('jobs', cores(), 1, 64), bot,
    particles: number('particles', DEFAULT_TACTICS.particles, 1, 32), beam: number('beam', DEFAULT_TACTICS.beam, 1, 64),
  };
}

// ─── Impression ───────────────────────────────────────────────────────────────────────────────────
const line = (cells: (string | number)[], widths: number[]): string =>
  `  ${cells.map((c, i) => (i === 0 ? String(c).padEnd(widths[i]!) : String(c).padStart(widths[i]!))).join(' ')}`;
function print(title: string, r: Report, top: number): void {
  const w = [34, 8, 9, 9, 6, 5, 9, 6, 9];
  const out = [
    `\n${title}`,
    `  victoires ${r.winPct} % [${r.ci.join(' ; ')}]   boss I ${r.bossesBeaten.act1} %   boss II ${r.bossesBeaten.act2} %   mort en moyenne à la salle ${r.deathFloor} sur 48   ${r.actionsPerRun} actions par partie`,
    `  tours : combat ${r.turns.combat}, élite ${r.turns.elite}, boss ${r.turns.boss}   partie gagnée ${r.wonTurns} tours, ${r.wonMinutes} min   paquet final ${r.deckSize} cartes`,
    `  morts : ${Object.entries(r.killedBy).slice(0, top).map(([id, n]) => `${id} ${n}`).join(', ') || 'aucune'}`,
    '', line(['rencontre', 'combats', 'PV avant', 'perdus %', 'tours', 'max', 'blindage', 'morts', '% acte'], w),
    ...r.encounters.map((e) => line([e.id, e.fights, e.startPct, e.lostPct, e.turns, e.long, e.armorLeft, e.deaths, e.actPct], w)),
  ];
  for (const [label, all] of [['cartes', r.cards], ['artefacts de boss', r.bossRelics], ['artefacts', r.relics]] as const) {
    const enough = all.filter((x) => (label === 'cartes' ? x.offered : x.runs) >= Math.max(3, r.runs * 0.04));
    const shown = enough.length > top * 2 ? [...enough.slice(0, top), ...enough.slice(-top)] : enough;
    const cw = [34, 8, 8, 8, 12, 14];
    out.push('', line([`${label} (extrêmes)`, 'proposé', 'pris %', 'parties', 'victoires %', 'écart (pts)'], cw),
      ...shown.map((x) => line([x.name, x.offered, x.offered ? x.pickPct : '-', x.runs, x.winPct, `${x.edge > 0 ? '+' : ''}${x.edge} ± ${x.edgeError}`], cw)));
  }
  console.log(out.join('\n'));
}

async function main(): Promise<void> {
  const o = parseArgs(process.argv.slice(2));
  const tactics = { particles: o.particles, beam: o.beam };
  const jobs = o.teams.flatMap((tanks) => Array.from({ length: o.runs }, (_, i): Job => ({ seed: `${o.seed}-${i}`, tanks, difficulty: o.difficulty, bot: o.bot, tactics })));
  const started = performance.now();
  const played = await playAll(jobs, o.jobs);
  const seconds = round((performance.now() - started) / 1000);
  const failures = played.flatMap((x) => ('error' in x ? [{ ...x.job, error: x.error }] : []));
  const results = o.teams.map((tanks) => ({
    tanks, difficulty: o.difficulty, bot: o.bot, ...report(played.flatMap((x) => (x.job.tanks.join() === tanks.join() && 'record' in x ? [x.record] : []))),
  }));
  if (o.json) console.log(JSON.stringify({ seconds, failures, results }, null, 1));
  else {
    for (const r of results) print(`${r.tanks.map((t) => TANKS[t].name.fr).join(' + ')}, difficulté ${r.difficulty}, ${r.runs} parties, bot ${o.bot}`, r, o.top);
    console.log(`\n${jobs.length} parties en ${seconds} s, ${failures.length} en erreur`);
  }
  if (failures.length) {
    for (const f of failures.slice(0, 5)) console.error(`\nERREUR graine ${f.seed} (${f.tanks.join(', ')}) : ${f.error}`);
    process.exitCode = 1;
  }
}
await main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
