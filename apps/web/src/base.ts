/**
 * Dossier où le jeu est servi : '' à la racine d'un domaine, '/slaythetank' sous un site existant.
 * Le même paquet convient aux deux : le code construit vit dans <dossier>/build/, il lit donc le dossier dans sa propre adresse.
 */
export const baseOf = (script: string): string => new URL('../', script).pathname.replace(/\/$/, '');
export const BASE = import.meta.env.PROD ? baseOf(import.meta.url) : '';
/** Adresse interne du jeu (/coop) → adresse du navigateur (/slaythetank/coop). */
export const url = (path: string): string => BASE + path;
/** Et l'inverse. */
export const inner = (pathname: string, base = BASE): string => (base && (pathname === base || pathname.startsWith(`${base}/`)) ? pathname.slice(base.length) || '/' : pathname);
