/** Erreur destinée à l'utilisateur : message affiché tel quel, sans pile d'appels. */
export class UserError extends Error {}

/** Retire tout ce qui ressemble à un secret avant affichage ou enregistrement. */
export const redact = (s: string): string =>
  s
    .replace(/-----BEGIN[\s\S]*?(?:-----END[^-]*-----|$)/g, '[clé masquée]')
    .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, '[jeton masqué]')
    .replace(/\bya29\.[\w.-]+/g, '[jeton masqué]')
    .replace(/\bBearer\s+[^\s"']+/gi, 'Bearer [jeton masqué]');

export const messageOf = (e: unknown): string => redact(e instanceof Error ? e.message : String(e));
