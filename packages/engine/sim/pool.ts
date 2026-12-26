/** Joue des parties en parallèle : un fil par cœur, chacun demande la partie suivante dès qu'il a fini la sienne. */
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { TANKS } from '../src/registry.ts';
import type { TankId } from '../src/types.ts';
import { playGame } from './game.ts';
import type { GameOptions, GameRecord } from './game.ts';

export type Job = Omit<GameOptions, 'onStep'>;
export type Played = { job: Job; record: GameRecord } | { job: Job; error: string };

function play(job: Job): Played {
  try { return { job, record: playGame(job) }; } catch (e) { return { job, error: e instanceof Error ? e.stack ?? e.message : String(e) }; }
}

export const cores = (): number => availableParallelism();
export function playAll(jobs: Job[], threads = cores()): Promise<Played[]> {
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
if (!isMainThread && (workerData as { sim?: boolean } | null)?.sim) {
  parentPort!.on('message', (m: { index: number; job: Job }) => parentPort!.postMessage({ index: m.index, played: play(m.job) }));
}

export const TANK_IDS = Object.keys(TANKS) as TankId[];
/** Équipe de `players` tanks : celle donnée, complétée par les tanks suivants dans l'ordre. */
export function teamOf(from: readonly TankId[], players: number): TankId[] {
  const start = TANK_IDS.indexOf(from.at(-1)!);
  return Array.from({ length: Math.max(players, from.length) }, (_, i) => from[i] ?? TANK_IDS[(start + i - from.length + 1) % TANK_IDS.length]!);
}
