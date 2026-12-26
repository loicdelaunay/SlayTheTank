import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Écrit d'un bloc : jamais de fichier à moitié écrit après une coupure. */
export function writeAtomic(path: string, data: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}
export const writeJson = (path: string, value: unknown): void => writeAtomic(path, `${JSON.stringify(value, null, 1)}\n`);
