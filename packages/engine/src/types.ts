/**
 * Contrat de types d'Angle Mort. Tout le contenu (cartes, artefacts, ennemis, événements) est décrit
 * en DONNÉES avec ces types ; le moteur les interprète et `describe.ts` en déduit les textes FR/EN.
 * Règles détaillées : docs/SPEC.md. L'état est du JSON pur (aucune classe, fonction, Map ou Date).
 */

// ─── Bases ────────────────────────────────────────────────────────────────────────────────────────
export type Lang = 'fr' | 'en';
export type L10n = Record<Lang, string>;
export type TankId = 'casemate' | 'billard' | 'rempart' | 'demonteur';
export type Facing = 'front' | 'flank';

export type StatusId =
  // bonus
  | 'puissance' // +X dégâts par obus
  | 'calibrage' // +X PEN par obus
  | 'visee' // +X PEN sur le prochain obus, puis consommé
  | 'reactif' // blindage réactif : quand un obus te perce, son tireur perd X PV
  | 'fumigene' // les obus qui te visent ont -20 points de % de percer ; -1 au DÉBUT du tour de ton camp : X = tours adverses couverts
  | 'reparation' // soigne X à la fin du tour, puis -1
  | 'vernis' // annule la prochaine altération négative
  | 'soudure' // +X Renfort à la fin du tour
  | 'blocage' // le Renfort ne disparaît pas au début du tour, puis -1 : X = débuts de tour couverts
  // altérations négatives ; « -1 par tour » : à la fin du tour du porteur
  | 'fissure' // subit +50 % de dégâts des obus qui percent ; -1 par tour
  | 'enraye' // inflige -25 % de dégâts d'obus ; -1 par tour
  | 'dessoude' // gagne -25 % de Renfort ; -1 par tour
  | 'incendie' // perd X PV en début de tour (ignore blindage et Renfort), puis -1
  | 'dechenille' // les obus le frappent sur le Flanc ; -1 par tour
  | 'aveugle' // -40 mm de PEN sur ses obus ; -1 par tour
  // propres aux joueurs
  | 'cadence' // buff : X obus de plus à chaque rafale de petit calibre, jusqu'à la fin du combat
  | 'elan' // buff : +X dégâts par obus, disparaît à la fin du tour
  // posés sur les ennemis
  | 'breche' // chaque perforation en laisse une : +10 % de dégâts d'obus subis, jusqu'à la fin du combat
  | 'mine'; // explosent toutes quand l'ennemi agit

/**
 * Types d'obus (SPEC § 3.1). ap = Perforant (défaut), apcr = Sous-calibré, heat = Charge creuse, he = Explosif,
 * fire = Incendiaire, mg = Petit calibre.
 */
export type Ammo = 'ap' | 'apcr' | 'heat' | 'he' | 'fire' | 'mg';
/** Tourelles posées à côté du tank : elles tirent à la fin du tour, puis gagnent en puissance. */
export type TurretKind = 'gatling' | 'mortier' | 'chalumeau' | 'treuil';
export interface TurretInst { uid: string; kind: TurretKind; level: number }

/** Grandeurs lisibles par les effets. `target*` se rapporte à la cible courante de l'effet. */
export type Counter =
  | 'hand' | 'draw' | 'discard' | 'exhaust'
  | 'cardsThisTurn' // cartes jouées ce tour, celle en cours comprise
  | 'shotsThisTurn' // cartes de type shot jouées ce tour, celle en cours comprise
  | 'piercesThisTurn' | 'ricochetsThisTurn' // impacts causés par mes obus
  | 'piercesThisCombat' | 'ricochetsThisCombat'
  | 'tornThisTurn' | 'tornThisCombat' // points de blindage arrachés aux ennemis par moi
  | 'armor' | 'plating' | 'parts' | 'energy' | 'hp' | 'missingHp'
  | 'turn' | 'enemies' | 'allies' // allies = autres joueurs en vie
  | 'turrets' // tourelles posées
  | 'minesThisCombat' // mines qui ont explosé
  | 'relics' | 'x' // x = énergie dépensée par une carte de coût 'X'
  | 'targetArmor' | 'targetPlating' | 'targetMissingHp'
  | `self:${StatusId}` | `target:${StatusId}`;

/** Valeur fixe, ou base + per × compteur (arrondie vers le bas, jamais négative, plafonnée à max). */
export type Val = number | { base?: number; per: number; of: Counter; max?: number };

export type Cond =
  | { k: 'counter'; of: Counter; gte?: number; lte?: number }
  | { k: 'cardType'; is: CardType } // carte qui déclenche le hook
  | { k: 'cardCost'; gte?: number; lte?: number }
  | { k: 'stance'; is: Stance }
  | { k: 'lastShot'; is: 'pierce' | 'ricochet' } // issue du dernier impact PRINCIPAL de la carte en cours
  | { k: 'targetIntent'; is: IntentKind }
  | { k: 'targetTouchedByAlly' } // tir croisé possible
  | { k: 'solo' } // un seul joueur dans la partie
  | { k: 'not'; c: Cond }
  | { k: 'all'; cs: Cond[] }
  | { k: 'any'; cs: Cond[] };

/**
 * Destinataires, du point de vue de l'unité qui agit :
 *  target      cible choisie (carte), visée par l'intention (ennemi) ou fournie par le déclencheur (hook)
 *  self        soi-même
 *  foes        toutes les unités adverses en vie ; randomFoe = une au hasard
 *  allies      les autres unités de son camp ; team = tout son camp, soi compris
 *  owner       joueur choisi avec une carte de cible 'ally'  (alias lisible de target pour les alliés)
 */
export type To = 'target' | 'self' | 'foes' | 'randomFoe' | 'allies' | 'team';

export interface ShotMods {
  /** Rebonds supplémentaires (un obus rebondit 1 fois par défaut). */
  bounces?: number;
  /** Dégâts gardés à chaque rebond, en % (défaut 50 ; Billard 100). */
  bounceDmgPct?: number;
  /** Bonus appliqués à l'obus après chaque rebond. */
  bounceDmg?: number;
  bouncePen?: number;
  /** Blindage arraché en plus sur un impact qui ricoche / qui perce. */
  tearOnRicochet?: number;
  tearOnPierce?: number;
  /** Ignore le Renfort de la cible. */
  ignorePlating?: boolean;
  /** Frappe le Flanc d'office. */
  flank?: boolean;
  /** Traverse vers l'ennemi suivant s'il perce, quelle que soit la chance. */
  through?: boolean;
  /** Ricoche toujours (chance forcée à 0) ou perce toujours (forcée à 100). */
  force?: 'ricochet' | 'pierce';
}

// ─── Effets de combat ─────────────────────────────────────────────────────────────────────────────
export type Effect =
  /** Tir d'obus. `hits` obus successifs, chacun avec son jet. onX : effets par impact concerné. */
  | {
      op: 'shot'; dmg: Val; pen: Val; ammo?: Ammo; hits?: Val; to?: 'target' | 'foes' | 'randomFoe';
      mods?: ShotMods; onPierce?: Effect[]; onRicochet?: Effect[]; onKill?: Effect[];
    }
  /** Dégâts directs sans jet, qui passent par le Renfort (ou l'ignorent avec `pure`). */
  | { op: 'damage'; n: Val; to: To; pure?: boolean }
  | { op: 'plating'; n: Val; to: To } // Renfort
  /** Blindage. n > 0 gagne, n < 0 arrache. 'turn' : jusqu'au début de son prochain tour. */
  | { op: 'armor'; n: Val; to: To; dur: 'turn' | 'combat' }
  /** Arrache n points de blindage (déclenche armorTorn, donne des Pièces au Démonteur). */
  | { op: 'tear'; n: Val; to: To }
  | { op: 'status'; id: StatusId; n: Val; to: To }
  | { op: 'cleanse'; to: To } // retire toutes les altérations négatives
  | { op: 'heal'; n: Val; to: To }
  | { op: 'loseHp'; n: Val; to: 'self' }
  | { op: 'draw'; n: Val; to?: 'self' | 'team' | 'target' | 'allies' }
  | { op: 'energy'; n: Val; to?: 'self' | 'team' | 'target' | 'allies' }
  | { op: 'parts'; n: Val } // gagne des Pièces (Démonteur)
  /** Dépense n Pièces ; si possible fait `then`, sinon `else`. */
  | { op: 'spendParts'; n: number; then: Effect[]; else?: Effect[] }
  /** Dépense TOUTES les Pièces ; dans `then`, le compteur 'x' vaut le nombre dépensé. */
  | { op: 'spendAllParts'; then: Effect[] }
  | { op: 'addCard'; card: string; n?: number; where: 'hand' | 'draw' | 'discard'; to?: 'self' | 'target' | 'foes'; upgraded?: boolean }
  /** Choix dans la main (ouvre un PendingChoice). `n` cartes ; `random` = sans choix. */
  | { op: 'handPick'; action: 'exhaust' | 'discard' | 'upgrade' | 'retain' | 'toDrawTop' | 'copy' | 'free'; n: number; random?: boolean }
  /** Choisit n cartes d'une pile et les met en main. */
  | { op: 'pilePick'; from: 'draw' | 'discard' | 'exhaust'; n: number; type?: CardType }
  /** Propose 3 cartes au hasard du paquet donné, en ajoute une en main (coût 0 ce tour si `free`). */
  | { op: 'discover'; pool: CardPool; type?: CardType; free?: boolean }
  | { op: 'stance'; is: Stance }
  /** Pose une tourelle ; `level` remplace son niveau de départ. Sans place libre, elle renforce celle du même genre. */
  | { op: 'turret'; kind: TurretKind; level?: Val; n?: number }
  /** Toutes les tourelles (ou celles d'un genre) gagnent n niveaux, ou voient leur niveau multiplié. */
  | { op: 'turretGrow'; n: Val; kind?: TurretKind; times?: boolean }
  | { op: 'turretFire'; kind?: TurretKind } // tirent tout de suite
  | { op: 'detonate'; to: To } // fait exploser les mines tout de suite
  /** Ajoute un pouvoir permanent (jusqu'à la fin du combat) au porteur. */
  | { op: 'power'; hook: Hook }
  | { op: 'mod'; mods: Mods } // modificateur passif jusqu'à la fin du combat
  | { op: 'if'; c: Cond; then: Effect[]; else?: Effect[] }
  | { op: 'repeat'; n: Val; do: Effect[] }
  // réservés aux ennemis
  | { op: 'summon'; enemy: string; n?: number }
  | { op: 'escape' };

export type Trigger =
  | 'combatStart' | 'turnStart' | 'turnEnd' | 'combatWon'
  | 'cardPlayed' // contexte : la carte ; target = sa cible éventuelle
  | 'pierce' | 'ricochet' // un de MES obus perce / ricoche (tout impact) ; target = unité frappée
  | 'pierced' | 'deflect' // un obus me perce / ricoche sur moi ; target = le tireur
  | 'kill' // target = unité détruite
  | 'tear' // j'arrache du blindage ; compteur 'x' = mm arrachés
  | 'mine' // mes mines explosent ; target = l'ennemi, 'x' = nombre de mines
  | 'hpLost' // je perds des PV ; 'x' = PV perdus
  | 'platingGained' | 'exhausted' | 'shuffled' | 'potionUsed'
  | 'crossfire' // je profite d'un tir croisé
  | 'allyDown'; // un allié est mis hors combat

export interface Hook {
  on: Trigger;
  if?: Cond;
  /** Se déclenche une fois sur N (compteur affiché sur l'artefact). */
  every?: number;
  /** Nombre maximal de déclenchements par tour / par combat. */
  perTurn?: number;
  perCombat?: number;
  /** Pour turnStart/turnEnd : uniquement au tour N. */
  onTurn?: number;
  do: Effect[];
}

/** Modificateurs passifs, additionnés entre artefacts, tank, pouvoirs et difficulté. */
export interface Mods {
  energy?: number; draw?: number; maxHand?: number;
  pen?: number; dmg?: number; flankPen?: number;
  /** Points de % ajoutés au bonus de chaque Brèche, et de chaque palier de surperforation. */
  breachPct?: number; overpenPct?: number;
  mineDmg?: number;
  /** Rebonds permis après avoir percé (sinon un obus qui perce s'arrête). */
  pierceBounces?: number;
  /** Les Incendies de mes ennemis ne diminuent plus. */
  keepFire?: 1;
  bounces?: number; bounceDmgPct?: number; bounceDmg?: number; bouncePen?: number;
  tearOnRicochet?: number; tearOnPierce?: number;
  /** Ajouté au point d'usure subi quand un obus ricoche sur moi : -1 = aucune usure, +1 = 2 points par ricochet. */
  wear?: number;
  armor?: number;
  platingKept?: number; // Renfort conservé au maximum au début du tour
  startPlating?: number;
  /** Hors combat */
  potionSlots?: number; shopPct?: number; rewardCards?: number; restHealPct?: number;
  scrapPct?: number; combatHeal?: number; upgradedRewardsPct?: number;
  noRestHeal?: 1; noScrap?: 1; retainHand?: 1;
}

// ─── Cartes ───────────────────────────────────────────────────────────────────────────────────────
export type CardPool = TankId | 'neutral' | 'malus' | 'token';
export type Rarity = 'starter' | 'common' | 'uncommon' | 'rare' | 'special';
/** shot = Tir, maneuver = Manœuvre, system = Système (pouvoir), malus = Panne. */
export type CardType = 'shot' | 'maneuver' | 'system' | 'malus';
/** enemy : une cible ennemie ; ally : un autre joueur (soi-même en solo) ; none : pas de cible à choisir. */
export type CardTarget = 'enemy' | 'ally' | 'none';

export interface CardBody {
  cost: number | 'X' | 'unplayable';
  target: CardTarget;
  effects: Effect[];
  /** Déclenché tant que la carte est en main (pannes, cartes à effet passif). */
  inHand?: Hook[];
  exhaust?: boolean; // Épuise
  ethereal?: boolean; // s'épuise si encore en main en fin de tour
  retain?: boolean; // Conservée
  innate?: boolean; // Innée : dans la main de départ
}

export interface CardDef extends CardBody {
  id: string; // kebab-case, préfixé par le paquet : 'casemate-obus-perforant'
  name: L10n;
  pool: CardPool;
  rarity: Rarity;
  type: CardType;
  /** Ce qui change une fois la carte peinte (améliorée). Absent = non améliorable. */
  up?: Partial<CardBody>;
  /** N'apparaît dans les récompenses qu'à partir de 2 joueurs. */
  coopOnly?: boolean;
  /** Phrase d'ambiance facultative. */
  flavor?: L10n;
  /** Sujet de l'illustration, en ANGLAIS, sans style ni texte : sert de prompt à la génération d'image. */
  art: string;
}

export interface CardInst {
  uid: string;
  id: string;
  up: boolean;
  /** Surcharges temporaires de combat. */
  cost?: number;
  costThisTurn?: number;
  retainOnce?: boolean;
}

// ─── Artefacts, consommables ──────────────────────────────────────────────────────────────────────
/** gun : canon choisi après un boss. */
export type RelicRarity = 'starter' | 'common' | 'uncommon' | 'rare' | 'boss' | 'shop' | 'event' | 'gun';

export interface RelicDef {
  id: string;
  name: L10n;
  rarity: RelicRarity;
  /** Réservé à un tank. */
  tank?: TankId;
  coopOnly?: boolean;
  hooks?: Hook[];
  mods?: Mods;
  onPickup?: RunEffect[];
  /** Texte seulement si la génération automatique ne suffit pas. */
  text?: L10n;
  flavor?: L10n;
  art: string;
}
export interface RelicInst { id: string; count?: number; used?: boolean }

export interface PotionDef {
  id: string;
  name: L10n;
  rarity: 'common' | 'uncommon' | 'rare';
  target: CardTarget;
  effects: Effect[];
  /** Utilisable hors combat (soin...). */
  anytime?: RunEffect[];
  art: string;
}

// ─── Ennemis ──────────────────────────────────────────────────────────────────────────────────────
export type IntentKind = 'attack' | 'defend' | 'buff' | 'debuff' | 'attackDebuff' | 'attackDefend' | 'summon' | 'escape' | 'stunned' | 'unknown';

export interface MoveDef {
  id: string;
  name: L10n;
  intent: IntentKind;
  /** Point de vue de l'ennemi : target = joueur(s) visé(s), foes = tous les joueurs. */
  effects: Effect[];
}
export type AiDef =
  | { kind: 'cycle'; seq: string[]; loopFrom?: number }
  | { kind: 'random'; first?: string; moves: { move: string; w: number; maxRow?: number }[] }
  /** Passe à la phase suivante quand les PV descendent SOUS le seuil (en %) ; phases triées décroissantes. */
  | { kind: 'phases'; phases: { belowPct: number; ai: AiDef; onEnter?: Effect[] }[] };

/** Silhouette du tank provisoire dessiné en SVG, et indice pour l'image finale. */
export interface TankLook {
  size: 's' | 'm' | 'l' | 'xl';
  hull: 'light' | 'boxy' | 'sloped' | 'long' | 'bunker' | 'halftrack' | 'cart' | 'legs' | 'train';
  turret: 'none' | 'dome' | 'box' | 'cone' | 'wide' | 'tower' | 'twin' | 'casemate' | 'crane' | 'dish' | 'silo';
  gun: 'none' | 'short' | 'long' | 'huge' | 'twin' | 'rockets' | 'mortar' | 'flame' | 'autocannon' | 'drill' | 'claw';
  paint: string; // hex principal
  accent: string; // hex secondaire
  camo?: 'none' | 'stripes' | 'blotch' | 'splinter' | 'bare' | 'primer' | 'rust';
  extras?: ('antenna' | 'jerrycans' | 'skirts' | 'flag' | 'spikes' | 'chimney' | 'tarp' | 'plow' | 'tools' | 'lights' | 'putty' | 'sprue')[];
}

export interface EnemyDef {
  id: string;
  name: L10n;
  act: 1 | 2 | 3;
  tier: 'normal' | 'elite' | 'boss' | 'minion';
  hp: [number, number];
  armor: number;
  startStatuses?: Partial<Record<StatusId, number>>;
  startPlating?: number;
  hooks?: Hook[];
  mods?: Mods;
  moves: MoveDef[];
  ai: AiDef;
  look: TankLook;
  art: string;
}
export interface EncounterDef {
  id: string;
  act: 1 | 2 | 3;
  /** weak = 3 premiers combats de l'acte. */
  kind: 'weak' | 'normal' | 'elite' | 'boss';
  enemies: string[]; // de gauche à droite, 1 à 4
  w?: number;
}

// ─── Hors combat ──────────────────────────────────────────────────────────────────────────────────
export type RunEffect =
  | { op: 'scrap'; n: number }
  | { op: 'heal'; n?: number; pct?: number }
  | { op: 'hurt'; n?: number; pct?: number }
  | { op: 'maxHp'; n: number }
  | { op: 'relic'; id?: string; rarity?: RelicRarity }
  | { op: 'loseRelic' } // au hasard, jamais l'artefact de départ
  /** Sans emplacement libre, il rejoint le butin de la salle (`rewards`), à prendre une fois de la place faite. */
  | { op: 'potion'; id?: string }
  | { op: 'gainCard'; id: string; upgraded?: boolean }
  | { op: 'cardReward'; pool?: CardPool; rarity?: Rarity; upgraded?: boolean }
  /** Opérations sur le deck : `random` sinon le joueur choisit. */
  | { op: 'deck'; action: 'upgrade' | 'remove' | 'transform' | 'duplicate'; n: number; random?: boolean }
  | { op: 'chance'; pct: number; then: RunEffect[]; else?: RunEffect[]; thenText?: L10n; elseText?: L10n };

export type RunCond =
  | { k: 'scrap'; gte: number }
  | { k: 'hp'; gt: number }
  | { k: 'hasRelics'; gte: number } // sans compter l'artefact de départ
  | { k: 'hasPotion' }
  | { k: 'upgradable' }
  | { k: 'tank'; is: TankId };

export interface EventDef {
  id: string;
  acts: (1 | 2 | 3)[];
  title: L10n;
  text: L10n;
  /** Les conséquences sont décrites automatiquement sous le libellé. */
  options: { label: L10n; if?: RunCond; effects: RunEffect[]; result: L10n }[];
  art: string;
}

export type Stance = 'face' | 'mobile';

export interface TankDef {
  id: TankId;
  name: L10n;
  role: L10n; // « Chasseur de chars »
  pitch: L10n; // une ou deux phrases
  signature: L10n; // la règle propre, complète et exacte
  maxHp: number;
  armor: number;
  energy: number;
  mods: Mods;
  hooks: Hook[];
  deck: string[]; // ids, avec répétitions
  relic: string;
  look: TankLook;
  art: string;
}

// ─── État de partie ───────────────────────────────────────────────────────────────────────────────
export type NodeKind = 'combat' | 'elite' | 'rest' | 'shop' | 'event' | 'treasure' | 'boss';
export interface MapNode { id: string; floor: number; col: number; kind: NodeKind; next: string[] }
export interface ActMap { act: 1 | 2 | 3; nodes: MapNode[]; bossEncounter: string }

export type Phase = 'map' | 'combat' | 'reward' | 'shop' | 'rest' | 'event' | 'treasure' | 'victory' | 'defeat';

export interface Reward {
  kind: 'scrap' | 'card' | 'relic' | 'potion' | 'bossRelic' | 'gun';
  n?: number; // ferraille
  ids?: string[]; // cartes ou artefacts proposés
  upgraded?: boolean[];
  taken?: boolean;
}
export interface ShopItem { kind: 'card' | 'relic' | 'potion' | 'remove'; id?: string; upgraded?: boolean; price: number; sold?: boolean; sale?: boolean }

/** Choix de cartes en attente, en combat (main, piles) ou hors combat (deck). Bloque les autres actions du joueur. */
export interface PendingChoice {
  id: string;
  kind: 'hand' | 'pile' | 'discover' | 'deck' | 'cardReward';
  action: string; // exhaust, upgrade, remove, take...
  from?: 'draw' | 'discard' | 'exhaust';
  options: CardInst[];
  min: number;
  max: number;
  /** Effets restants à résoudre après le choix (interne au moteur, retiré des vues). */
  resume?: unknown;
}

export interface PlayerRun {
  id: string;
  name: string;
  tank: TankId;
  hp: number;
  maxHp: number;
  scrap: number;
  deck: CardInst[];
  relics: RelicInst[];
  potions: (string | null)[];
  /** Écran individuel de la salle en cours. `rewards` : aussi, dans toute salle, les ravitaillements gagnés sans emplacement libre. */
  rewards?: Reward[];
  shop?: ShopItem[];
  event?: { id: string; chosen?: number; outcome?: L10n };
  rest?: { done?: string };
  pending?: PendingChoice;
  vote?: string; // id du nœud voté
  done: boolean; // a cliqué « Continuer » dans la salle en cours
  removals: number; // suppressions déjà achetées (prix croissant)
  /** Cartes et artefacts que ce compte n'a pas encore débloqués : jamais proposés à ce joueur (progression.ts). */
  locked?: string[];
  stats: RunStats;
}
export interface RunStats {
  dmgDealt: number; dmgTaken: number; pierces: number; ricochets: number; bestHit: number;
  kills: number; elites: number; bosses: number; torn: number; crossfires: number; cardsPlayed: number;
  scrapEarned: number;
}

export interface Unit {
  id: string; // 'p:<playerId>' ou 'e:<n>'
  side: 'player' | 'enemy';
  def: string; // TankId ou id d'ennemi
  hp: number;
  maxHp: number;
  armor: number; // blindage avant actuel (peut être modifié en combat)
  baseArmor: number;
  tempArmor: number; // part de `armor` qui expire au début de son prochain tour
  plating: number; // Renfort
  statuses: Partial<Record<StatusId, number>>;
  /** Dernière unité qui a posé Incendie ici : ce que le feu détruit lui revient. */
  burnedBy?: string;
  /** Dernière unité qui a posé une mine ici. */
  minedBy?: string;
  alive: boolean;
}

export interface EnemyUnit extends Unit {
  side: 'enemy';
  move: string; // id du MoveDef annoncé
  history: string[];
  phase: number;
  targets: string[]; // ids des joueurs visés
  touchedBy: string[]; // joueurs qui l'ont touché ce tour (tir croisé)
  hookState: HookState[];
}
/** Suivi des limites d'un hook : total = déclencheurs vus, turn/combat = activations. */
export interface HookState { total: number; turn: number; combat: number }

export interface CombatPlayer {
  playerId: string;
  unit: Unit;
  energy: number;
  hand: CardInst[];
  draw: CardInst[];
  discard: CardInst[];
  exhaust: CardInst[];
  powers: { source: string; hook: Hook; state: HookState }[];
  mods: Mods; // modificateurs acquis pendant le combat
  hookState: Record<string, HookState>; // clé '<relicId|tank>:<index>'
  stance: Stance;
  stanceUsed: boolean; // changement gratuit du tour déjà utilisé
  parts: number; // Pièces du Démonteur
  turrets: TurretInst[];
  ready: boolean;
  crossfired: string[]; // ennemis déjà frappés en tir croisé ce tour
  counters: Partial<Record<Counter, number>>;
}

export interface CombatState {
  encounter: string;
  kind: 'combat' | 'elite' | 'boss';
  turn: number;
  side: 'players' | 'enemies';
  players: CombatPlayer[];
  enemies: EnemyUnit[]; // ordre = position de gauche à droite ; les détruits restent avec alive=false
  nextEnemy: number;
}

export interface RunState {
  v: 1;
  seed: string;
  rng: Record<string, number>; // un flux par usage : map, shot, shuffle, ai, reward, shop, event, misc
  difficulty: number; // 0 à 10
  act: 1 | 2 | 3;
  floor: number; // salle dans l'acte, 0 avant la première
  totalFloors: number;
  map: ActMap;
  nodeId: string | null;
  visited: string[];
  phase: Phase;
  players: PlayerRun[];
  combat?: CombatState;
  seenEncounters: string[];
  seenEvents: string[];
  relicPool: string[][]; // par joueur, dans l'ordre des joueurs
  uid: number; // prochain identifiant de carte
  endless?: false;
}

/** Vue d'un joueur : même forme, sans rien qui permette de tricher (voir view.ts). */
export type RunView = Omit<RunState, 'seed' | 'rng' | 'relicPool'> & { you: string };

// ─── Actions et événements ────────────────────────────────────────────────────────────────────────
export type Action =
  | { t: 'vote'; node: string }
  | { t: 'play'; card: string; target?: string } // uid de carte, id d'unité
  | { t: 'potion'; slot: number; target?: string }
  | { t: 'tossPotion'; slot: number }
  | { t: 'stance'; is: Stance }
  | { t: 'ready'; on: boolean }
  | { t: 'choose'; id: string; uids: string[] } // répond au PendingChoice
  | { t: 'takeReward'; index: number; pick?: number } // pick = index dans ids
  | { t: 'buy'; index: number }
  | { t: 'rest'; option: 'repair' | 'paint' | 'scavenge' }
  | { t: 'event'; option: number }
  | { t: 'continue' }; // quitte la salle ; la carte revient quand tous l'ont fait

export type EngineErrorCode =
  | 'not-your-turn' | 'bad-phase' | 'unknown-player' | 'no-energy' | 'bad-target' | 'unplayable'
  | 'not-in-hand' | 'pending-choice' | 'bad-choice' | 'not-enough-scrap' | 'already-done' | 'bad-node' | 'dead' | 'bad-request';

export interface ShotSegment {
  from: string; // unité d'où part ce segment (tireur, puis unité où l'obus a rebondi)
  to: string;
  facing: Facing;
  pen: number;
  armor: number; // valeur opposée au jet
  chance: number; // 0 à 100
  result: 'pierce' | 'ricochet';
  dmg: number; // PV perdus ; un Explosif en inflige aussi sans percer
  absorbed: number; // par le Renfort
  kill: boolean;
  crossfire?: boolean;
  why: 'aimed' | 'bounce' | 'through' | 'return'; // tir visé, rebond, traversée, renvoi du Rempart
  ammo?: Ammo; // absent = perforant
  /** Paliers de surperforation atteints. */
  over?: number;
}

/** Événements émis dans l'ordre, pour animer et journaliser. */
export type GameEvent =
  | { e: 'runStart' } | { e: 'actStart'; act: number }
  | { e: 'enterNode'; node: string; kind: NodeKind }
  | { e: 'combatStart'; encounter: string }
  | { e: 'turnStart'; turn: number; side: 'players' | 'enemies' }
  | { e: 'overdrive'; turn: number } // Surrégime : le combat s'éternise, tous les ennemis se renforcent
  | { e: 'cardPlayed'; player: string; card: CardInst; target?: string }
  | { e: 'potionUsed'; player: string; id: string; target?: string }
  | { e: 'enemyMove'; unit: string; move: string }
  | { e: 'shot'; shooter: string; segments: ShotSegment[]; turret?: string }
  | { e: 'turret'; player: string; uid: string; kind: TurretKind; level: number; what: 'deploy' | 'grow' | 'fire' }
  | { e: 'damage'; unit: string; n: number; absorbed: number; source: 'direct' | 'incendie' | 'reactif' | 'self' | 'mine' }
  | { e: 'heal'; unit: string; n: number }
  | { e: 'plating'; unit: string; n: number }
  | { e: 'armor'; unit: string; n: number; reason: 'wear' | 'tear' | 'effect' | 'expire' }
  | { e: 'status'; unit: string; id: StatusId; n: number } // n = variation
  | { e: 'blockedByVernis'; unit: string; id: StatusId }
  | { e: 'draw'; player: string; n: number }
  | { e: 'energy'; player: string; n: number }
  | { e: 'parts'; player: string; n: number }
  | { e: 'exhaust'; player: string; card: CardInst }
  | { e: 'cardAdded'; player: string; card: CardInst; where: 'hand' | 'draw' | 'discard' | 'deck' }
  | { e: 'relicTrigger'; player: string; id: string }
  | { e: 'stance'; player: string; is: Stance }
  | { e: 'summon'; unit: string } | { e: 'escape'; unit: string }
  | { e: 'death'; unit: string }
  | { e: 'phase'; unit: string; n: number }
  | { e: 'ready'; player: string; on: boolean }
  | { e: 'combatEnd'; won: boolean }
  | { e: 'relicGained'; player: string; id: string }
  | { e: 'potionLost'; player: string; id: string } // aucun emplacement libre
  | { e: 'runEnd'; won: boolean };

export interface ApplyResult { state: RunState; events: GameEvent[] }

export interface HpForecast { pierce: number; miss?: number }
/** Prévision affichée avant de jouer : segments probables, sans tirage. */
export interface ShotPreview {
  /** Trajet du PREMIER obus ; pour un tir sur tous, une chaîne par ennemi. */
  segments: {
    from: string; // unité d'où part ce segment : le tireur, puis celle qui a fait rebondir l'obus ou qu'il a traversée
    to: string; facing: Facing; pen: number; armor: number; chance: number;
    dmg: number; // dégâts si l'obus perce, Renfort et altérations compris
    /** Probabilité que l'obus arrive jusqu'à ce segment, en %. */
    reach: number;
    why: ShotSegment['why'];
    crossfire?: boolean;
    ammo?: Ammo; over?: number;
    /** Dégâts infligés même sans percer (Explosif). */
    graze?: number;
  }[];
  /**
   * PV restants de chaque ennemi touché, une fois tous les obus tirés : `pierce` si chaque obus qui peut percer perce, `miss` si seuls
   * percent ceux qui en sont sûrs (absent quand c'est pareil). Absent si une cible est tirée au sort.
   */
  after?: Record<string, HpForecast>;
  /** Obus que la carte va tirer en tout, tous ennemis compris. */
  shells: number;
  /** PEN et chance de l'obus suivant sur la même cible, quand elles diffèrent du premier (Visée et tir croisé ne servent qu'une fois). */
  next?: { pen: number; chance: number };
  /**
   * PV retirés en moyenne aux ennemis par tous les obus de la carte : rebonds, usure et report sur le voisin compris, mais pas les
   * effets annexes (« à chaque ricochet… », artefacts). Au dixième.
   */
  expected: number;
}

/** Valeurs en cours d'un texte de règles, dans l'ordre de lecture des effets : à passer telles quelles à describe*. */
export interface LiveNumbers {
  dmg: number[]; // tirs et dégâts directs réunis
  pen: number[];
  plating: number[];
  /** Pour chaque valeur de `pen` : PEN du premier obus s'il est le seul à profiter de la Visée, sinon null. */
  first: (number | null)[];
}
/** Ce qu'un ennemi va faire, effets certains de ses voisins de gauche compris (ils agissent avant lui). */
export interface IntentPreview {
  kind: IntentKind;
  targets: string[];
  /** `pen` et `chance` (par joueur visé) valent pour tous les obus ; `first` : le premier, quand la Visée n'aide que lui. */
  shots?: {
    dmg: number; pen: number; hits: number; chance: Record<string, number>;
    first?: { player: string; pen: number; chance: number };
  };
  /** Dégâts directs que recevra chaque joueur, avant Renfort. */
  direct?: Record<string, number>;
  /** Renfort que son action lui donne, Soudure de fin de tour comprise. */
  plating?: number;
  /** Valeurs en cours, pour describeMove. */
  numbers: LiveNumbers;
}
