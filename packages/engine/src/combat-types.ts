/** Types internes du combat. Tout ce qui peut finir dans PendingChoice.resume est du JSON pur. */
import type {
  CardInst, CardType, CombatPlayer, Effect, EnemyUnit, GameEvent, Mods, RunState, Trigger,
} from './types.ts';

/** Ce dont la lecture seule a besoin : convient à RunState comme à RunView. */
export type ReadState = Pick<RunState, 'players' | 'difficulty' | 'combat'>;

export type Power = CombatPlayer['powers'][number];
/** Un ennemi peut lui aussi gagner des pouvoirs et des modificateurs (ops `power` et `mod`). */
export type EnemyInPlay = EnemyUnit & { powers?: Power[]; mods?: Mods };

/** Contexte d'un effet : qui agit, sur qui, avec quel compteur `x`. */
export interface Ctx {
  actor: string; // id d'unité
  targets: string[]; // ids d'unités ; un ennemi peut viser plusieurs joueurs
  x: number;
  scope: number; // indice dans Exec.scopes
  depth: number; // déclenchements imbriqués
  source: string; // carte, artefact ou ravitaillement d'origine
  turret?: string; // tiré par cette tourelle
}
/** Mémoire partagée par tous les effets d'une même carte. */
export interface Scope { card?: CardInst; paid?: number; last?: 'pierce' | 'ricochet' }

export type ShotEffect = Extract<Effect, { op: 'shot' }>;
/** Obus restant à tirer. target null = un adversaire au hasard ; strict = perdu si la cible n'est plus là. */
export interface Salvo { target: string | null; hits: number; strict?: boolean }

/** Étapes du déroulé d'un tour (voir combat-turn.ts). */
export type Step =
  | 'refresh' | 'draw' // début du tour d'un joueur
  | 'upkeep' | 'turrets' | 'endHand' | 'endClean' | 'decay' // fin du tour d'une unité
  | 'enemySide' | 'enemyStart' | 'enemyMove' | 'enemyEnd' | 'newTurn';

export type PickAction = Extract<Effect, { op: 'handPick' }>['action'];
export type PickSource = { from: 'hand'; action: PickAction } | { from: 'pile'; pile: 'draw' | 'discard' | 'exhaust' } | { from: 'discover'; free: boolean };

export type Frame =
  | { t: 'fx'; fx: Effect[]; c: Ctx }
  | { t: 'repeat'; left: number; fx: Effect[]; c: Ctx }
  | { t: 'shells'; eff: ShotEffect; plan: Salvo[]; c: Ctx }
  | { t: 'trigger'; on: Trigger; unit: string; c: Ctx; only?: 'hand' | 'gear' }
  | { t: 'hook'; key: string; on: Trigger; unit: string; c: Ctx }
  | { t: 'phase'; unit: string }
  | { t: 'turret'; player: string; uid: string; end: boolean }
  | { t: 'cardDone'; card: CardInst; type: CardType; exhaust: boolean; hooks: string[]; c: Ctx }
  | { t: 'potionDone'; c: Ctx }
  | { t: 'picked'; player: string; pick: PickSource; cards: CardInst[]; c: Ctx }
  | { t: 'step'; step: Step; unit: string };

/** Partie sauvegardée d'une exécution : une pile de tâches, la prochaine à la fin. */
export interface Suspended {
  stack: Frame[];
  scopes: Scope[];
  /** Joueur dont c'est l'action. null = déroulé du tour : tout le monde attend. */
  owner: string | null;
  /** Déclenchements encore permis. */
  budget: number;
}
export interface Exec extends Suspended {
  s: RunState;
  ev: GameEvent[];
  /** Suites de la tâche en cours, dans l'ordre ; posées sur la pile quand elle se termine. */
  after: Frame[];
  halted: boolean;
  /** Prévision : les choix se règlent au hasard au lieu de s'ouvrir. */
  auto?: boolean;
}
