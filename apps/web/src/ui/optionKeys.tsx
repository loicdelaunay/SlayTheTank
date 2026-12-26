import { useEffect } from 'react';

/** Numéro du raccourci d'un choix, affiché seulement avec une souris (donc un clavier). */
export const Key = ({ n }: { n: number | undefined }) => (n === undefined || n > 10 ? null : <kbd className="opt-key" aria-hidden="true">{n % 10}</kbd>);
export const digitOf = (e: Pick<KeyboardEvent, 'code' | 'key'>): number | null => { const d = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1] ?? /^(\d)$/.exec(e.key)?.[1]; return d === undefined ? null : Number(d) || 10; };
/** Raccourci à ignorer : combinaison du navigateur, touche tenue, ou texte en cours de saisie. */
export const notForUs = (e: KeyboardEvent): boolean => e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target instanceof HTMLInputElement && e.target.type !== 'radio');

const seen = (el: HTMLElement): boolean => el.getClientRects().length > 0 && !(el as HTMLButtonElement).disabled;
/** Avant de réagir à Entrée sur un nouvel écran : la touche qui a fini le combat ne doit rien valider ici. */
const SETTLE_MS = 700;

/**
 * Hors combat : 1 à 0 prennent le choix portant `data-key`, Entrée active `data-confirm` puis `data-next`.
 * `scene` : change à chaque écran.
 */
export function useOptionKeys(scene: string | null): void {
  useEffect(() => {
    const since = performance.now();
    const key = (e: KeyboardEvent): void => {
      if (notForUs(e)) return;
      const dialogs = document.querySelectorAll<HTMLElement>('dialog[open]'), root: ParentNode = dialogs[dialogs.length - 1] ?? document, n = digitOf(e);
      if (n !== null) {
        const el = [...root.querySelectorAll<HTMLElement>(`[data-key="${n}"]`)].find(seen);
        if (el) { e.preventDefault(); el.click(); }
      } else if (e.key === 'Enter' && performance.now() - since > SETTLE_MS && !(e.target as Element | null)?.closest?.('button, a, input, summary')) {
        const el = [...root.querySelectorAll<HTMLElement>('[data-confirm]'), ...root.querySelectorAll<HTMLElement>('[data-next]')].find(seen);
        if (el) { e.preventDefault(); el.click(); }
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [scene]);
}
