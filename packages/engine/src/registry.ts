/** Contenu du jeu en dictionnaires par id. Un id en double ou une référence inconnue lève une erreur dès le chargement. */
import type {
  CardBody, CardDef, CardInst, EncounterDef, EnemyDef, EventDef, PotionDef, RelicDef, TankDef, TankId,
} from './types.ts';
import cardsCasemate from './content/cards-casemate.ts';
import cardsBillard from './content/cards-billard.ts';
import cardsRempart from './content/cards-rempart.ts';
import cardsDemonteur from './content/cards-demonteur.ts';
import cardsNeutral from './content/cards-neutral.ts';
import relics from './content/relics.ts';
import potions from './content/potions.ts';
import enemies from './content/enemies.ts';
import encounters from './content/encounters.ts';
import events from './content/events.ts';
import tanks from './content/tanks.ts';

function index<T extends { id: string }>(what: string, ...lists: readonly (readonly T[])[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const list of lists) {
    for (const def of list) {
      if (Object.hasOwn(out, def.id)) throw new Error(`${what} en double : ${def.id}`);
      out[def.id] = def;
    }
  }
  return out;
}

export const CARDS: Record<string, CardDef> = index<CardDef>(
  'carte', cardsCasemate, cardsBillard, cardsRempart, cardsDemonteur, cardsNeutral,
);
export const RELICS: Record<string, RelicDef> = index<RelicDef>('artefact', relics);
export const POTIONS: Record<string, PotionDef> = index<PotionDef>('ravitaillement', potions);
export const ENEMIES: Record<string, EnemyDef> = index<EnemyDef>('ennemi', enemies);
export const ENCOUNTERS: Record<string, EncounterDef> = index<EncounterDef>('rencontre', encounters);
export const EVENTS: Record<string, EventDef> = index<EventDef>('événement', events);
export const TANKS: Record<TankId, TankDef> = index<TankDef>('tank', tanks) as Record<TankId, TankDef>;

function lookup<T>(what: string, dict: Record<string, T>, id: string): T {
  const def = Object.hasOwn(dict, id) ? dict[id] : undefined;
  if (def === undefined) throw new Error(`${what} inconnu : ${id}`);
  return def;
}
export const cardDef = (id: string): CardDef => lookup('carte', CARDS, id);
export const relicDef = (id: string): RelicDef => lookup('artefact', RELICS, id);
export const potionDef = (id: string): PotionDef => lookup('ravitaillement', POTIONS, id);
export const enemyDef = (id: string): EnemyDef => lookup('ennemi', ENEMIES, id);
export const encounterDef = (id: string): EncounterDef => lookup('rencontre', ENCOUNTERS, id);
export const tankDef = (id: string): TankDef => lookup('tank', TANKS as Record<string, TankDef>, id);

/** Corps effectif d'une carte : la base, surchargée par `up` si elle est peinte. */
export function cardBody(card: Pick<CardInst, 'id' | 'up'>): CardBody {
  const def = cardDef(card.id);
  return card.up && def.up ? { ...def, ...def.up } : def;
}
export const isUpgradable = (card: Pick<CardInst, 'id' | 'up'>): boolean => !card.up && cardDef(card.id).up !== undefined;

export interface TestContent {
  cards?: CardDef[]; relics?: RelicDef[]; potions?: PotionDef[]; enemies?: EnemyDef[];
  encounters?: EncounterDef[]; events?: EventDef[]; tanks?: TankDef[];
}
/** Ajoute ou remplace du contenu pour un test. Renvoie la fonction qui remet le registre dans l'état d'avant. */
export function registerForTest(content: TestContent): () => void {
  const undo: (() => void)[] = [];
  const put = <T extends { id: string }>(dict: Record<string, T>, defs: T[] | undefined): void => {
    for (const def of defs ?? []) {
      const before = Object.hasOwn(dict, def.id) ? dict[def.id] : undefined;
      undo.push(() => { if (before) dict[def.id] = before; else delete dict[def.id]; });
      dict[def.id] = def;
    }
  };
  put(CARDS, content.cards);
  put(RELICS, content.relics);
  put(POTIONS, content.potions);
  put(ENEMIES, content.enemies);
  put(ENCOUNTERS, content.encounters);
  put(EVENTS, content.events);
  put(TANKS as Record<string, TankDef>, content.tanks);
  return () => { for (const f of undo.reverse()) f(); };
}
