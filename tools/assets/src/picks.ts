import { existsSync, readFileSync } from 'node:fs';
import { UserError } from './errors.ts';
import { writeJson } from './files.ts';
import { isRecord, str } from './json.ts';

/** Choix retenu pour un élément : la prise, et ses retouches de publication. */
export interface Choice {
  take: string; flip?: true; loop?: [number, number];
  /** Petites zones à repeindre avant publication (logo sur un pot...) : gauche, haut, largeur, hauteur, en fraction de l'image. S'écrit à la main dans picks.json. */
  patch?: [number, number, number, number][];
}
/** Image de référence d'une famille, rangée dans le seau. */
export interface Reference { object: string; mime: string; from: string }

/** Fichier versionné picks.json : prises choisies et références de style. */
export class Picks {
  readonly path: string;
  readonly picks: Map<string, Choice>;
  readonly refs: Map<string, Reference[]>;

  private constructor(path: string, picks: Map<string, Choice>, refs: Map<string, Reference[]>) { this.path = path; this.picks = picks; this.refs = refs; }

  static open(path: string): Picks {
    if (!existsSync(path)) return new Picks(path, new Map(), new Map());
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { raw = null; }
    if (!isRecord(raw) || !isRecord(raw.picks) || !isRecord(raw.refs)) throw new UserError(`Fichier de choix illisible : ${path}. Restaurez-le depuis git.`);
    return new Picks(path,
      new Map(Object.entries(raw.picks).filter(([, v]) => str(v, 'take')) as [string, Choice][]),
      new Map(Object.entries(raw.refs).filter(([, v]) => Array.isArray(v)) as [string, Reference[]][]));
  }
  save(): void {
    const sorted = <T>(m: Map<string, T>): Record<string, T> => Object.fromEntries([...m].sort(([a], [b]) => (a < b ? -1 : 1)));
    writeJson(this.path, { refs: sorted(this.refs), picks: sorted(this.picks) });
  }
  refsOf(family: string): Reference[] { return this.refs.get(family) ?? []; }
}

const SYNTAX = 'Écriture attendue : <clé>=<prise>, avec en option :flip (miroir) ou :loop=<début>-<fin> en secondes. Exemples : enemy/moustique=b001-2:flip music/menu=m004-1:loop=3.2-98.5 card/x=none';

/** « enemy/moustique=b001-2:flip » → clé et choix ; « =none » retire le choix. */
export function parsePick(text: string): { key: string; pick: Choice | null } {
  const m = /^([a-z]+\/[\w-]+)=([a-z]\d+-\d+|none)((?::[^:]+)*)$/.exec(text.trim());
  if (!m?.[1] || !m[2]) throw new UserError(`Choix incompris : « ${text} ». ${SYNTAX}`);
  if (m[2] === 'none') return { key: m[1], pick: null };
  const pick: Choice = { take: m[2] };
  for (const opt of (m[3] ?? '').split(':').filter(Boolean)) {
    const loop = /^loop=(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(opt);
    if (opt === 'flip') pick.flip = true;
    else if (loop && Number(loop[2]) > Number(loop[1])) pick.loop = [Number(loop[1]), Number(loop[2])];
    else throw new UserError(`Option incomprise : « ${opt} ». ${SYNTAX}`);
  }
  return { key: m[1], pick };
}
