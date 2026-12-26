/**
 * Bilan d'équilibrage : npm run bilan -- --runs 300
 * Joue toutes les cases importantes (tanks en solo à trois difficultés, équipes de 2 à 4) et imprime les tableaux de docs/EQUILIBRAGE.md.
 *   --runs   parties par case (défaut 300 ; une case de coop réunit plusieurs équipes et se les partage)
 *   --only   préfixe de cases à jouer : solo-0, solo-5, solo-10, coop-2, coop-3, coop-4… (séparées par des virgules)
 *   --seed   préfixe des graines   --bot  tacticien (défaut) ou glouton   --json  rapport complet au lieu des tableaux
 */
import type { TankId } from '../src/types.ts';
import { ENCOUNTERS, TANKS } from '../src/registry.ts';
import { readArgs } from './args.ts';
import type { BotName } from './game.ts';
import { cores, playAll, TANK_IDS } from './pool.ts';
import type { Job } from './pool.ts';
import { pct, report, round } from './report.ts';
import type { ItemStat, Report } from './report.ts';

interface Case { id: string; label: string; difficulty: number; teams: TankId[][] }
const pairs = TANK_IDS.flatMap((a, i) => TANK_IDS.slice(i + 1).map((b): TankId[] => [a, b]));
const trios = TANK_IDS.map((out) => TANK_IDS.filter((t) => t !== out));
const CASES: Case[] = [
  ...[0, 5, 10].flatMap((difficulty) => TANK_IDS.map((t): Case => ({ id: `solo-${difficulty}-${t}`, label: TANKS[t].name.fr, difficulty, teams: [[t]] }))),
  { id: 'coop-2-0', label: '2 joueurs (6 duos)', difficulty: 0, teams: pairs },
  { id: 'coop-3-0', label: '3 joueurs (4 trios)', difficulty: 0, teams: trios },
  { id: 'coop-4-0', label: '4 joueurs', difficulty: 0, teams: [TANK_IDS] },
];

const { args, number } = readArgs(process.argv.slice(2), ['runs', 'only', 'seed', 'bot', 'json', 'jobs']);
const runs = number('runs', 300, 1, 100_000);
const only = args.get('only')?.split(',');
const seed = args.get('seed') ?? 'bilan';
const bot = (args.get('bot') ?? 'tacticien') as BotName;
const cases = CASES.filter((c) => !only || only.some((x) => c.id.startsWith(x)));

const jobs = cases.flatMap((c) => Array.from({ length: runs }, (_, i): Job & { of: string } => ({
  of: c.id, seed: `${seed}-${i}`, tanks: c.teams[i % c.teams.length]!, difficulty: c.difficulty, bot,
})));
const started = performance.now();
const played = await playAll(jobs, number('jobs', cores(), 1, 64));
const errors = played.filter((x) => 'error' in x);
const games = new Map(cases.map((c) => [c.id, played.flatMap((x) => ((x.job as Job & { of: string }).of === c.id && 'record' in x ? [x.record] : []))]));
const reports = new Map(cases.map((c) => [c.id, report(games.get(c.id)!)]));

const row = (cells: (string | number)[]): string => `| ${cells.join(' | ')} |`;
const table = (head: string[], rows: (string | number)[][]): string => [row(head), row(head.map((_, i) => (i ? '---:' : '---'))), ...rows.map(row)].join('\n');
const fr = (n: number): string => String(n).replace('.', ',');

function wins(list: Case[]): string {
  return table(['Case', 'Parties', 'Victoires', 'IC 95 %', 'Boss I', 'Boss II', 'Tours : combat / élite / boss', 'Partie gagnée'], list.map((c) => {
    const r = reports.get(c.id)!;
    return [c.label, r.runs, `**${fr(r.winPct)} %**`, `${fr(r.ci[0])} – ${fr(r.ci[1])}`, `${fr(r.bossesBeaten.act1)} %`, `${fr(r.bossesBeaten.act2)} %`,
      `${fr(r.turns.combat)} / ${fr(r.turns.elite)} / ${fr(r.turns.boss)}`, r.wins ? `${Math.round(r.wonTurns)} tours, ${Math.round(r.wonMinutes)} min` : '–'];
  }));
}
/** Part des morts de l'acte causée par chaque rencontre, toutes parties solo de difficulté 0 réunies à poids égal. */
function deadliest(r: Report): string {
  return [1, 2, 3].map((act) => {
    const list = r.encounters.filter((e) => e.act === act && e.deaths > 0).sort((a, b) => b.deaths - a.deaths);
    const total = list.reduce((n, e) => n + e.deaths, 0);
    return table([`Acte ${act} (${total} morts)`, 'Genre', 'Combats', 'PV perdus', 'Tours', 'Part des morts'], list.slice(0, 6).map((e) =>
      [e.id.replace(/^a\d\w-/, ''), { weak: 'début', normal: 'combat', elite: 'élite', boss: 'boss' }[ENCOUNTERS[e.id]!.kind], e.fights, `${fr(e.lostPct)} %`, fr(e.turns), `${fr(pct(e.deaths, total))} %`]));
  }).join('\n\n');
}
const items = (list: ItemStat[], least: number): string => {
  const sure = list.filter((x) => x.offered >= least);
  const line = (x: ItemStat): (string | number)[] => [x.name, x.offered, `${fr(x.pickPct)} %`, `${x.edge > 0 ? '+' : ''}${fr(x.edge)} ± ${fr(x.edgeError)}`];
  return table(['Nom', 'Proposé', 'Pris', 'Écart de victoires (points)'], [...sure.slice(0, 8).map(line), ['…', '', '', ''], ...sure.slice(-8).map(line)]);
};

if (args.has('json')) console.log(JSON.stringify({ seed, runs, bot, reports: Object.fromEntries(reports) }, null, 1));
else {
  const out: string[] = [];
  for (const d of [0, 5, 10]) {
    const list = cases.filter((c) => c.id.startsWith(`solo-${d}-`));
    if (list.length) out.push(`### Solo, difficulté ${d}\n\n${wins(list)}`);
  }
  const coop = cases.filter((c) => c.id.startsWith('coop'));
  if (coop.length) out.push(`### Coop, difficulté 0\n\n${wins(coop)}`);
  const solo0 = cases.filter((c) => c.id.startsWith('solo-0-'));
  if (solo0.length) {
    const all = solo0.flatMap((c) => games.get(c.id)!);
    const r = report(all);
    out.push(`### Rencontres les plus meurtrières (solo, difficulté 0)\n\n${deadliest(r)}`);
    out.push(`### Cartes : extrêmes (solo, difficulté 0)\n\n${items(r.cards, all.length * 0.03)}`);
    out.push(`### Artefacts : extrêmes (solo, difficulté 0)\n\n${items(r.relics.map((x) => ({ ...x, pickPct: x.winPct })), all.length * 0.03).replace('| Pris |', '| Victoires |').replace('Proposé', 'Possédé')}`);
  }
  console.log(out.join('\n\n'));
  console.log(`\n${jobs.length} parties en ${round((performance.now() - started) / 1000)} s, ${errors.length} en erreur, bot ${bot}, graines ${seed}-0 à ${seed}-${runs - 1}`);
}
if (errors.length) { console.error(errors.slice(0, 3)); process.exitCode = 1; }
