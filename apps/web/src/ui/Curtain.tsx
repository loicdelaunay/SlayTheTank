import { useEffect, useRef, useState, type ReactNode } from 'react';
import { sfx } from '../audio/audio.ts';
import { motionReduced } from '../store/settings.ts';

/** Moment où les bandes couvrent tout l'écran, et durée totale, en ms. Mêmes valeurs que `.curtain` dans feel.css. */
export const CURTAIN = { cover: 230, total: 560 } as const;

/**
 * Change d'écran sous un passage de bandes peintes. `id` nomme l'écran : tant qu'il ne change pas, le contenu passe tel quel ;
 * sinon l'ancien reste affiché jusqu'à ce que les bandes le cachent.
 */
export function Curtain<T>({ id, value, children }: { id: string; value: T; children: (value: T, id: string) => ReactNode }) {
  const kept = useRef({ id, value }), [, redraw] = useState(0), [run, setRun] = useState(0);
  if (kept.current.id === id) kept.current = { id, value };
  const latest = useRef({ id, value });
  latest.current = { id, value };
  useEffect(() => {
    if (kept.current.id === id) return;
    const swap = (): void => { kept.current = latest.current; redraw((n) => n + 1); };
    // Premier écran de la partie, onglet caché ou mouvement réduit : on change sans mise en scène.
    if (!kept.current.id || motionReduced() || document.hidden) { swap(); return; }
    sfx('swish');
    setRun((n) => n + 1);
    const t = setTimeout(swap, CURTAIN.cover);
    return () => clearTimeout(t);
  }, [id]);
  useEffect(() => { if (!run) return; const t = setTimeout(() => setRun(0), CURTAIN.total); return () => clearTimeout(t); }, [run]);
  return <>{children(kept.current.value, kept.current.id)}{run > 0 && <div key={run} className="curtain" aria-hidden="true"><i /><i /><i /></div>}</>;
}
