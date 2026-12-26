import { LIMITS } from '../protocol.ts';

/** Lettres latines (accents compris), chiffres, et espace . _ - ' à l'intérieur, jamais deux de suite. */
const SHAPE = /^[\p{Script=Latin}\p{Nd}]+(?:[ ._'-][\p{Script=Latin}\p{Nd}]+)*$/u;

/** Pseudos qui feraient passer un joueur pour l'équipe du jeu. */
const RESERVED = ['admin', 'administrator', 'administrateur', 'moderator', 'moderateur', 'anglemort', 'support', 'system', 'systeme', 'staff', 'hidden'];

/**
 * Filtre volontairement raisonnable : il écarte les insultes et propos haineux évidents en français et en
 * anglais, sans prétendre tout attraper. `ANYWHERE` : reconnu même collé à autre chose. `WORD` : mots courts qui
 * apparaissent dans des mots innocents (« concombre », « bitume »), refusés seulement s'ils sont isolés.
 */
const ANYWHERE = [
  'encule', 'connard', 'connasse', 'salope', 'salaud', 'putain', 'filsdepute', 'niquetamere', 'niktamere', 'pedophile', 'pedofil',
  'nigger', 'nigga', 'bougnoul', 'youpin', 'chinetoque', 'tarlouze', 'tapette', 'tantouze', 'faggot', 'tranny', 'wetback',
  'fuck', 'motherf', 'bitch', 'whore', 'slut', 'asshole', 'cocksuck', 'dickhead', 'bastard', 'wanker', 'violeur',
  'hitler', 'himmler', 'nazi', 'heilh', 'siegheil', 'kkk', 'whitepower', 'gestapo', 'holocaust', 'daesh', 'alqaida', 'pornhub', 'suckmy',
];
const WORD = [
  'con', 'conne', 'cons', 'pute', 'putes', 'bite', 'bites', 'cul', 'chatte', 'couille', 'couilles', 'pd', 'pede', 'gouine', 'fdp', 'ntm', 'tg', 'merde',
  'negre', 'negro', 'bicot', 'kike', 'spic', 'chink', 'gook', 'coon', 'paki', 'dyke', 'fag', 'cunt', 'cock', 'dick', 'pussy', 'tits', 'ass', 'anal', 'penis',
  'vagin', 'porn', 'porno', 'sex', 'sexe', 'rape', 'rapist', 'viol', 'retard', 'kys', 'ss', 'shit', 'cum', 'twat', 'nique', 'nik',
];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b' };

const strip = (s: string): string =>
  s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/[œŒ]/g, 'oe').replace(/[æÆ]/g, 'ae').replace(/[øØ]/g, 'o').replace(/[ıİ]/g, 'i').toLowerCase();
/** « c0nn4rd » se lit « connard » ; un nombre seul (« Joueur 55 ») reste un nombre. */
const unleet = (word: string): string => (/\p{L}/u.test(word) ? word.replace(/[0134578]/g, (c) => LEET[c] ?? c) : word);
/** Lettres étirées (« fuuuck », « connnard ») ramenées à une ou deux ; les doubles normales ne bougent pas. */
const shorten = (s: string, to: '$1' | '$1$1'): string => s.replace(/(.)\1{2,}/g, to);

/** Clé d'unicité : « Élan-7 », « elan 7 » et « ELAN7 » sont le même pseudo. */
export const nameKey = (name: string): string => strip(name).replace(/[^\p{L}\p{N}]/gu, '');

export function isOffensive(name: string): boolean {
  // Séparateurs et changements de casse (« GrosCon ») délimitent les mots.
  const words = name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').split(/[ ._'-]+/).map(strip);
  const flat = words.map(unleet).join('');
  const spellings = [flat, shorten(flat, '$1'), shorten(flat, '$1$1')];
  if (ANYWHERE.some((w) => spellings.some((s) => s.includes(w)))) return true;
  const bare = (w: string): string => w.replace(/^\d+|\d+$/g, ''); // « con75 »
  return [...spellings, bare(words.join('')), ...words.flatMap((w) => [bare(w), unleet(w)])].some((w) => WORD.includes(w));
}

/** Nettoie un pseudo, ou renvoie null s'il est refusé. */
export function cleanName(raw: string): string | null {
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  const length = [...name].length;
  if (length < LIMITS.nameMin || length > LIMITS.nameMax) return null;
  if (!SHAPE.test(name)) return null;
  const key = nameKey(name);
  if (key.length < LIMITS.nameMin || RESERVED.includes(unleet(key)) || RESERVED.includes(key)) return null;
  return isOffensive(name) ? null : name;
}
