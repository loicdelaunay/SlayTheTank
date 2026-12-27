/** API publique du moteur (SPEC § 6). Le serveur et le web n’importent que ce fichier. */
export * from './types.ts';
export { EngineError } from './errors.ts';

// La partie
export { applyAction, createRun, forceReady, removePlayer } from './run.ts';
export type { CreateRunOptions } from './run.ts';
export { HIDDEN_CARD, viewFor } from './view.ts';
export { legalActions } from './legal.ts';
export { reachable } from './map.ts';
export { eventOptions, restHeal, restOptions } from './rooms.ts';
export { MAX_DIFFICULTY } from './difficulty.ts';
export { OVERDRIVE } from './balance.ts';

// Prévisions, sans tirage
export { cardNumbers, previewDamage, previewIntent, previewShot, traitNumbers } from './preview.ts';
export type { CardNumbers } from './preview.ts';

// Contenu, par id
export { CARDS, cardBody, ENCOUNTERS, ENEMIES, EVENTS, isUpgradable, POTIONS, RELICS, TANKS } from './registry.ts';
// Textes (dont describeCard, describeRelic, describePotion, describeEventOption, describeStatus, describeMove, describeMods, KEYWORDS)
export * from './describe.ts';
export { STATUSES } from './statuses.ts';
export type { StatusDef } from './statuses.ts';
export * from './progression.ts';
export { leaningOf, STYLES, styleOf } from './content/styles.ts';
export type { DeckStyle } from './content/styles.ts';
export { SHOT, TURRET } from './balance.ts';
