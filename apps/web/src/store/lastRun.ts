/** Dernière partie jouée dans ce navigateur : au rechargement, on distingue une partie finie d'un code faux. */
const KEY = 'angle-mort-run';
export function rememberRun(code: string): void {
  try { localStorage.setItem(KEY, code); } catch { /* stockage refusé : on s'en passe */ }
}
export function wasPlaying(code: string): boolean {
  try { return localStorage.getItem(KEY) === code; } catch { return false; }
}
