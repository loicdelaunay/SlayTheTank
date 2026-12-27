import { CARDS, ENEMIES, EVENTS, POTIONS, RELICS, TANKS, type EnemyDef, type L10n } from '@angle-mort/engine';
import { createHash } from 'node:crypto';
import { UserError } from './errors.ts';
import { TRACKS, type TrackDef } from './music.ts';
import { BACKGROUNDS, TERRAINS, FAMILIES, imagePrompt, lookFacts, type Family } from './style.ts';

/** Une image à produire. `key` est la clé du manifeste : « card/casemate-tir », « bg/1-combat ». */
export interface Asset { key: string; family: Family; id: string; label: string; subject: string; facts: string; /** Cadrage propre, à la place de celui de la famille. */ framing?: string }

const RANK: Record<EnemyDef['tier'], string> = { normal: '', minion: '', elite: ' An elite: more imposing and more elaborate than ordinary vehicles.', boss: ' A boss: the most spectacular build of all, unmistakable silhouette.' };

/** Ennemis dont le champ `art` décrit une matière plutôt qu'une maquette peinte : leur camouflage provisoire ne doit pas passer dans la consigne. */
export const RAW_MATERIAL: ReadonlySet<string> = new Set(['capsule', 'briquet', 'carton-pate', 'repasseuse', 'gigogne', 'chrome', 'nez-de-laiton', 'socle', 'tesson']);

/** Tous les visuels attendus, lus dans le contenu du moteur (champ `art`). */
export function imageAssets(): Asset[] {
  const of = (family: Family, defs: { id: string; name: L10n; art: string }[], facts: (id: string) => string = () => ''): Asset[] =>
    defs.map((d) => ({ key: `${family}/${d.id}`, family, id: d.id, label: d.name.fr, subject: d.art, facts: facts(d.id) }));
  return [
    ...of('tank', Object.values(TANKS), (id) => lookFacts(TANKS[id as keyof typeof TANKS].look)),
    ...of('enemy', Object.values(ENEMIES), (id) => { const e = ENEMIES[id]; return e ? lookFacts(e.look, RAW_MATERIAL.has(id)) + RANK[e.tier] : ''; }),
    ...of('card', Object.values(CARDS)),
    ...of('relic', Object.values(RELICS)),
    ...of('potion', Object.values(POTIONS)),
    ...of('event', Object.values(EVENTS).map((e) => ({ id: e.id, name: e.title, art: e.art }))),
    ...BACKGROUNDS.map((b): Asset => ({ key: `bg/${b.id}`, family: 'bg', id: b.id, label: `${b.scene === 'title' ? 'Écran-titre' : `Acte ${b.act}, ${b.scene}`}`, subject: b.subject, facts: '', ...(b.framing && { framing: b.framing }) })),
    ...TERRAINS.map((b): Asset => ({ key: `terrain/${b.act}`, family: 'terrain', id: String(b.act), label: `Carte de l’acte ${b.act}`, subject: b.subject, facts: '' })),
  ];
}
export const musicAssets = (): TrackDef[] => TRACKS;

export const promptOf = (a: Asset, n: number): string => imagePrompt(a.family, a.subject, a.facts, n, a.framing);
const short = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 8);
/** Empreinte de la consigne et des références : si le sujet ou le style change, l'image est à refaire. */
export const promptHash = (a: Asset, refs: readonly string[] = []): string => short([promptOf(a, 1), ...refs].join('\n'));
export const trackHash = (t: TrackDef): string => short(t.prompt);

/** Motif de sélection : « card », « enemy/*, tank/* », « card/casemate-* ». Vide = tout. */
export function matcher(pattern: string | undefined): (key: string) => boolean {
  const parts = (pattern ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return () => true;
  const res = parts.map((p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}${p.includes('/') ? '' : '/.*'}$`));
  return (key) => res.some((r) => r.test(key));
}
export function select<T>(all: T[], keyOf: (t: T) => string, pattern: string | undefined): T[] {
  const hit = matcher(pattern), out = all.filter((t) => hit(keyOf(t)));
  if (!out.length) throw new UserError(`Aucun élément ne correspond à « ${pattern ?? ''} ». Exemples : card, enemy/*, card/casemate-*, relic/billard-craie.`);
  return out;
}
/** Motif de la commande « music » : « boss-2 », « map-* », avec ou sans « music/ » devant. */
export function selectTracks(all: TrackDef[], pattern: string | undefined): TrackDef[] {
  const full = pattern?.split(',').map((s) => s.trim()).filter(Boolean).map((s) => (s === 'music' || s.startsWith('music/') ? s : `music/${s}`)).join(',');
  const hit = matcher(full), out = all.filter((t) => hit(`music/${t.id}`));
  if (!out.length) throw new UserError(`Aucun morceau ne correspond à « ${pattern ?? ''} ». Morceaux : ${all.map((t) => t.id).join(', ')}.`);
  return out;
}

const SAMPLE: Record<Family, number> = { card: 2, enemy: 3, tank: 2, relic: 1, potion: 1, event: 1, bg: 1, terrain: 1 };
/** Sujets de la maquette validée par le client (docs/da/maquette-reference.png) : on compare à l'identique. */
const LANDMARKS = ['enemy/moustique', 'enemy/forteresse', 'bg/1-combat'];
/** Planche test : 12 sujets variés, toujours les mêmes, répartis sur toutes les familles. */
export function sampleOf(all: Asset[]): Asset[] {
  return FAMILIES.flatMap((f) => {
    const first = all.filter((a) => a.family === f && LANDMARKS.includes(a.key)), others = all.filter((a) => a.family === f && !LANDMARKS.includes(a.key));
    const n = Math.min(SAMPLE[f] - first.length, others.length);
    return [...first, ...Array.from({ length: n }, (_, i) => others[Math.floor(((i + 0.5) * others.length) / n)]).filter((a) => a !== undefined)];
  });
}
