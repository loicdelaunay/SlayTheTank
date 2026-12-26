import type { IntentPreview } from '@angle-mort/engine';

/** Dégâts annoncés contre un joueur, avant son Renfort : au pire (tout ce qui peut percer perce) et en moyenne. */
export function threatOn(intents: Iterable<Pick<IntentPreview, 'shots' | 'direct'>>, you: string): { max: number; mean: number } {
  let max = 0, mean = 0;
  for (const { shots, direct } of intents) {
    const sure = direct?.[you] ?? 0, chance = shots?.chance[you];
    max += sure; mean += sure;
    if (!shots || chance === undefined) continue;
    // `first` : seul le premier obus profite de la Visée ; `chance` vaut pour les suivants.
    const lead = shots.first?.player === you ? shots.first.chance : chance, odds = Array.from({ length: shots.hits }, (_, i) => (i === 0 ? lead : chance));
    for (const o of odds) { if (o > 0) max += shots.dmg; mean += (shots.dmg * o) / 100; }
  }
  return { max, mean: Math.round(mean) };
}
