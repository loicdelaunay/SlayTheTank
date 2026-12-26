import { cardBody, CARDS, POTIONS, type CardInst, type CombatPlayer, type RunView } from '@angle-mort/engine';

export type TargetKind = 'enemy' | 'ally' | 'none';
export const cardTarget = (card: CardInst | undefined): TargetKind => (card && CARDS[card.id] ? cardBody(card).target : 'none');
export const potionTarget = (id: string | null | undefined): TargetKind => POTIONS[id ?? '']?.target ?? 'none';

/** Cibles permises, comme le moteur : « allié » désigne un autre joueur en vie, ou soi-même quand on est seul. */
export function targetsOf(kind: TargetKind, c: NonNullable<RunView['combat']>, you: CombatPlayer): string[] {
  if (kind === 'enemy') return c.enemies.filter((e) => e.alive).map((e) => e.id);
  if (kind === 'none') return [];
  const others = c.players.filter((p) => p !== you && p.unit.alive).map((p) => p.unit.id);
  return others.length ? others : [you.unit.id];
}
/** Faut-il montrer une cible du doigt ? Sinon l'effet peut partir tout de suite. Un tir se vise toujours, pour voir son trajet. */
export const mustAim = (kind: TargetKind, ids: readonly string[]): boolean => kind === 'enemy' || ids.length > 1;
