import { useLayoutEffect, useState, useSyncExternalStore, type RefObject } from 'react';

/**
 * Taille du texte de règles d'une carte : la plus grande qui tient, mesurée une fois par texte. Tout étant en `em`,
 * une mesure vaut pour toutes les largeurs. À partir de ROOMY, l'illustration cède de la place au texte (card.css).
 */
export const LEVELS = 8;
export const ROOMY = 3;
const NAMES = Array.from({ length: LEVELS }, (_, i) => `fit-${i}`);
export const fitClass = (level: number): string => `${NAMES[level]}${level >= ROOMY ? ' roomy' : ''}`;

/** Point de départ d'après la longueur, avant toute mesure. Une grappe est plus étroite qu'une boîte. */
export function guessLevel(chars: number, type: string): number {
  const n = chars * (type === 'maneuver' ? 1.36 : 1);
  return n > 230 ? 6 : n > 185 ? 5 : n > 150 ? 4 : n > 112 ? 3 : n > 88 ? 2 : n > 62 ? 1 : 0;
}

const known = new Map<string, number>();
const listeners = new Set<() => void>();
const fontReady = (): boolean => typeof document === 'undefined' || !document.fonts || document.fonts.check('16px Archivo');
let waiting = false;
/** Tant que la police n'est pas là, une mesure ne vaut rien : on la refait à son arrivée. */
function subscribe(f: () => void): () => void {
  listeners.add(f);
  if (!waiting && !fontReady()) {
    waiting = true;
    void document.fonts.load('16px Archivo').finally(() => { waiting = false; listeners.forEach((g) => g()); });
  }
  return () => listeners.delete(f);
}

function measure(card: HTMLElement): number | null {
  const box = card.querySelector<HTMLElement>('.card-text'), text = box?.querySelector('p');
  if (!box || !text || box.clientHeight === 0) return null;
  const before = card.className, base = before.replace(/ ?\bfit-\d\b| ?\broomy\b/g, '');
  let level = 0;
  for (; level < LEVELS - 1; level++) {
    card.className = `${base} ${fitClass(level)}`;
    if (text.offsetHeight <= box.clientHeight && text.scrollWidth <= box.clientWidth) break;
  }
  card.className = before;
  return level;
}

/** `text` nul : rien à ajuster (carte sans texte de règles). */
export function useCardFit(card: RefObject<HTMLElement | null>, type: string, text: string | null): number {
  const ready = useSyncExternalStore(subscribe, fontReady, () => true), key = `${type}|${text}`;
  const [own, setOwn] = useState<{ key: string; level: number } | null>(null);
  useLayoutEffect(() => {
    if (text === null || !card.current || known.has(key)) return;
    const level = measure(card.current);
    if (level === null) return;
    if (ready) known.set(key, level);
    setOwn({ key, level });
  }, [key, text, ready, card]);
  return known.get(key) ?? (own?.key === key ? own.level : guessLevel(text?.length ?? 0, type));
}
