/**
 * Garde-fou de la fin de tour : une touche tenue, un double clic ou un doigt qui rebondit ne doivent jamais
 * finir deux tours, ni répondre à la question « il te reste de l'Énergie » avant qu'on ait pu la lire.
 */
export const END_GATE = { readMs: 350, quietMs: 600 } as const;
export interface EndGate { /** La question est affichée depuis cet instant. */ askedAt: number | null; /** Aucune fin de tour avant cet instant. */ quietUntil: number }
export const newGate = (): EndGate => ({ askedAt: null, quietUntil: 0 });

/** Un appui sur « Fin de tour ». `ask` : il faut d'abord poser la question. */
export function pressEnd(g: EndGate, now: number, mustAsk: boolean): 'wait' | 'ask' | 'end' {
  if (now < g.quietUntil) return 'wait';
  if (mustAsk && g.askedAt === null) { g.askedAt = now; return 'ask'; }
  if (mustAsk && now - g.askedAt! < END_GATE.readMs) return 'wait';
  g.askedAt = null;
  g.quietUntil = now + END_GATE.quietMs;
  return 'end';
}
/** Une carte vient de partir, ou un tour de commencer : le bouton se tait un instant. */
export const hush = (g: EndGate, now: number): void => { g.askedAt = null; g.quietUntil = Math.max(g.quietUntil, now + END_GATE.quietMs); };
