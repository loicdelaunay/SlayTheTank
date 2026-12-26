/**
 * Simulateur : npm run sim -- --runs 200 --tank billard --players 1 --difficulty 0 --json
 * Joue des parties complètes avec le bot, réparties sur les cœurs disponibles, puis imprime un rapport d'équilibrage.
 *   --tank   un tank, « all » (défaut) ou une équipe : billard,rempart
 *   --seed   préfixe des graines (défaut : sim)   --top  longueur des tableaux   --jobs  nombre de processus légers
 */
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { TankId } from '../src/types.ts';
import { CARDS, RELICS, TANKS } from '../src/registry.ts';
import { playGame } from './bot.ts';
import type { GameRecord } from './bot.ts';

interface Job { seed: string; tanks: TankId[]; difficulty: number }
type Played = { job: Job; record: GameRecord } | { job: Job; error: string };

function play(job: Job): Played {
  try { return { job, record: playGame(job) }; } catch (e) { return { job, error: e instanceof Error ? e.stack ?? e.message : String(e) }; }
}

// ─── Arguments ────────────────────────────────────────────────────────────────────────────────────
const TANK_IDS = Object.keys(TANKS) as TankId[];
interface Options { runs: number; teams: TankId[][]; difficulty: number; json: boolean; seed: string; top: number; jobs: number }

function parseArgs(argv: readonly string[]): Options {
  const args = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z]+)(?:=(.*))?$/.exec(argv[i]!);
    if (!m) throw new Error(`argument inconnu : ${argv[i]}`);
    const next = argv[i + 1];
    args.set(m[1]!, m[2] ?? (next !== undefined && !next.startsWith('--') ? (i++, next) : 'true'));
  }
  const known = ['runs', 'tank', 'players', 'difficulty', 'json', 'seed', 'top', 'jobs'];
  for (const key of args.keys()) if (!known.includes(key)) throw new Error(`option inconnue : --${key} (${known.join(', ')})`);
  const number = (key: string, fallback: number, min: number, max: number): number => {
    const n = Number(args.get(key) ?? fallback);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`--${key} attend un entier de ${min} à ${max}`);
    return n;
  };
  const players = number('players', 1, 1, 4);
  const names = (args.get('tank') ?? 'all').split(',') as TankId[];
  const all = names.length === 1 && (names[0] as string) === 'all';
  for (const name of all ? [] : names) if (!TANK_IDS.includes(name)) throw new Error(`tank inconnu : ${name} (${TANK_IDS.join(', ')}, all)`);
  // Une équipe incomplète est complétée par les tanks suivants, dans l'ordre.
  const team = (from: readonly TankId[]): TankId[] => {
    const start = TANK_IDS.indexOf(from.at(-1)!);
    return Array.from({ length: Math.max(players, from.length) }, (_, i) => from[i] ?? TANK_IDS[(start + i - from.length + 1) % TANK_IDS.length]!);
  };
  return {
    runs: number('runs', 100, 1, 100_000), teams: all ? TANK_IDS.map((t) => team([t])) : [team(names)],
    difficulty: number('difficulty', 0, 0, 10), json: args.has('json'), seed: args.get('seed') ?? 'sim',
    top: number('top', 12, 1, 500), jobs: number('jobs', availableParallelism(), 1, 64),
  };
}

// ─── Rapport ──────────────────────────────────────────────────────────────────────────────────────
const round = (n: number, digits = 1): number => Number(n.toFixed(digits));
const mean = (list: readonly number[]): number => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const pct = (n: number, of: number): number => (of ? round((100 * n) / of) : 0);
const countBy = (list: readonly string[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const x of list) out[x] = (out[x] ?? 0) + 1;
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]));
};

/** Pour une carte ou un artefact : proposé, pris, et victoires des parties qui finissent avec. */
interface ItemStat { id: string; name: string; offered: number; pickPct: number; runs: number; winPct: number }
function itemStats(games: readonly GameRecord[], owned: (g: GameRecord) => string[][], name: (id: string) => string | undefined): ItemStat[] {
  const offered = countBy(games.flatMap((g) => g.offered));
  const taken = countBy(games.flatMap((g) => g.taken));
  const held = countBy(games.flatMap((g) => owned(g).flat()));
  const won = countBy(games.filter((g) => g.won).flatMap((g) => owned(g).flat()));
  return [...new Set([...Object.keys(offered), ...Object.keys(held)])].flatMap((id) => {
    const label = name(id);
    if (label === undefined) return [];
    return [{ id, name: label, offered: offered[id] ?? 0, pickPct: pct(taken[id] ?? 0, offered[id] ?? 0), runs: held[id] ?? 0, winPct: pct(won[id] ?? 0, held[id] ?? 0) }];
  }).sort((a, b) => b.winPct - a.winPct || b.runs - a.runs);
}

function report(games: readonly GameRecord[]) {
  const lost = games.filter((g) => !g.won);
  const fights = new Map<string, GameRecord['fights']>();
  for (const f of games.flatMap((g) => g.fights)) fights.set(f.encounter, [...(fights.get(f.encounter) ?? []), f]);
  const deaths = countBy(lost.map((g) => g.killedBy ?? 'inconnu'));
  return {
    runs: games.length,
    winPct: pct(games.length - lost.length, games.length),
    bossesBeaten: { act1: pct(games.filter((g) => g.act > 1).length, games.length), act2: pct(games.filter((g) => g.act > 2).length, games.length) },
    deathFloor: round(mean(lost.map((g) => g.totalFloors))),
    deathsByAct: countBy(lost.map((g) => `acte ${g.act}`)),
    actionsPerRun: Math.round(mean(games.map((g) => g.actions))),
    killedBy: deaths,
    encounters: [...fights].map(([id, list]) => ({
      id, kind: list[0]!.kind, fights: list.length, lostPct: round(mean(list.map((f) => f.lostPct))), turns: round(mean(list.map((f) => f.turns))), deaths: deaths[id] ?? 0,
    })).sort((a, b) => a.id.localeCompare(b.id)),
    cards: itemStats(games, (g) => g.decks, (id) => CARDS[id]?.name.fr),
    relics: itemStats(games, (g) => g.relics, (id) => RELICS[id]?.name.fr),
  };
}
type Report = ReturnType<typeof report>;

const line = (cells: (string | number)[], widths: number[]): string =>
  `  ${cells.map((c, i) => (i === 0 ? String(c).padEnd(widths[i]!) : String(c).padStart(widths[i]!))).join(' ')}`;
function print(title: string, r: Report, top: number): void {
  const out = [
    `\n${title}`,
    `  victoires ${r.winPct} %   boss I ${r.bossesBeaten.act1} %   boss II ${r.bossesBeaten.act2} %   mort en moyenne à la salle ${r.deathFloor} sur 48   ${r.actionsPerRun} actions par partie`,
    `  morts : ${Object.entries(r.killedBy).slice(0, top).map(([id, n]) => `${id} ${n}`).join(', ') || 'aucune'}`,
    '', line(['rencontre', 'combats', 'PV perdus %', 'tours', 'morts'], [34, 8, 12, 7, 6]),
    ...r.encounters.map((e) => line([e.id, e.fights, e.lostPct, e.turns, e.deaths], [34, 8, 12, 7, 6])),
  ];
  for (const [label, all] of [['cartes', r.cards], ['artefacts', r.relics]] as const) {
    const enough = all.filter((x) => x.runs >= Math.max(3, r.runs * 0.04));
    const shown = enough.length > top * 2 ? [...enough.slice(0, top), ...enough.slice(-top)] : enough;
    out.push('', line([`${label} (extrêmes)`, 'proposé', 'pris %', 'parties', 'victoires %'], [34, 8, 12, 7, 12]),
      ...shown.map((x) => line([x.name, x.offered, x.offered ? x.pickPct : '-', x.runs, x.winPct], [34, 8, 12, 7, 12])));
  }
  console.log(out.join('\n'));
}

// ─── Répartition ──────────────────────────────────────────────────────────────────────────────────
/** Les fils demandent leur prochaine partie : une partie longue ne retarde pas les autres. */
function runAll(jobs: Job[], threads: number): Promise<Played[]> {
  if (threads === 1 || jobs.length < 4) return Promise.resolve(jobs.map(play));
  const done: Played[] = Array<Played>(jobs.length);
  let next = 0;
  return Promise.all(Array.from({ length: Math.min(threads, jobs.length) }, () => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { sim: true } });
    const feed = (): void => { if (next < jobs.length) worker.postMessage({ index: next, job: jobs[next++] }); else { void worker.terminate(); resolve(); } };
    worker.on('message', (m: { index: number; played: Played }) => { done[m.index] = m.played; feed(); });
    worker.on('error', reject);
    feed();
  }))).then(() => done);
}

async function main(): Promise<void> {
  const o = parseArgs(process.argv.slice(2));
  const jobs = o.teams.flatMap((tanks) => Array.from({ length: o.runs }, (_, i): Job => ({ seed: `${o.seed}-${i}`, tanks, difficulty: o.difficulty })));
  const started = performance.now();
  const played = await runAll(jobs, o.jobs);
  const seconds = round((performance.now() - started) / 1000);
  const failures = played.flatMap((x) => ('error' in x ? [{ ...x.job, error: x.error }] : []));
  const results = o.teams.map((tanks) => {
    const mine = played.flatMap((x) => (x.job.tanks === tanks || x.job.tanks.join() === tanks.join() ? ('record' in x ? [x.record] : []) : []));
    return { tanks, difficulty: o.difficulty, ...report(mine) };
  });
  if (o.json) console.log(JSON.stringify({ seconds, failures, results }, null, 1));
  else {
    for (const r of results) print(`${r.tanks.map((t) => TANKS[t].name.fr).join(' + ')}, difficulté ${r.difficulty}, ${r.runs} parties`, r, o.top);
    console.log(`\n${jobs.length} parties en ${seconds} s, ${failures.length} en erreur`);
  }
  if (failures.length) {
    for (const f of failures.slice(0, 5)) console.error(`\nERREUR graine ${f.seed} (${f.tanks.join(', ')}) : ${f.error}`);
    process.exitCode = 1;
  }
}

if (isMainThread) await main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
else if ((workerData as { sim?: boolean } | null)?.sim) {
  parentPort!.on('message', (m: { index: number; job: Job }) => parentPort!.postMessage({ index: m.index, played: play(m.job) }));
}
