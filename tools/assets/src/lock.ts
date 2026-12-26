import { randomBytes } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { UserError } from './errors.ts';

/** Une seule commande à la fois touche au registre. Le verrou d'un processus mort est repris. */
export async function withLock<T>(work: string, fn: () => Promise<T>): Promise<T> {
  mkdirSync(work, { recursive: true });
  const path = resolve(work, '.lock'), owner = `${process.pid} ${randomBytes(6).toString('hex')}`, draft = `${path}.${owner.replace(' ', '.')}`;
  // Le verrou est posé déjà rempli, par un lien : la pose échoue s'il existe, et personne ne peut le lire vide.
  writeFileSync(draft, owner);
  try {
    if (!claim(draft, path) && !(clearDead(draft, path) && claim(draft, path))) throw new UserError(`Une autre commande est en cours. Attendez sa fin (ou supprimez les fichiers « .lock » de ${work} si ce n’est plus le cas).`);
    try { return await fn(); } finally { if (read(path) === owner) rmSync(path, { force: true }); }
  } finally {
    rmSync(draft, { force: true });
  }
}

function claim(draft: string, path: string): boolean {
  try { linkSync(draft, path); return true; } catch (e) { if (isCode(e, 'EEXIST')) return false; throw e; }
}
/**
 * Retire le verrou d'un processus mort. Un second verrou garde ce passage : sinon, deux commandes qui ont lu le même
 * verrou périmé pourraient se suivre ici, et la seconde retirerait le verrou tout neuf de la première.
 */
function clearDead(draft: string, path: string): boolean {
  const guard = `${path}.reprise`;
  if (alive(read(path)) || !claim(draft, guard)) return false;
  try {
    const content = read(path);
    if (alive(content)) return false;
    if (content !== null) rmSync(path, { force: true }); // déjà libéré : ne rien toucher, un autre peut le prendre à l'instant
    return true;
  } finally { rmSync(guard, { force: true }); }
}
const read = (path: string): string | null => { try { return readFileSync(path, 'utf8'); } catch (e) { if (isCode(e, 'ENOENT')) return null; throw e; } };
/** Vrai si le verrou lu appartient à un processus en vie. */
function alive(content: string | null): boolean {
  const pid = Number(content?.split(' ')[0]);
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return isCode(e, 'EPERM'); }
}
const isCode = (e: unknown, code: string): boolean => e instanceof Error && 'code' in e && e.code === code;
