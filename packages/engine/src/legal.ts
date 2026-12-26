/** Actions acceptées pour un joueur, pour les bots et les tests. */
import type { Action, PendingChoice, RunState } from './types.ts';
import { legalCombatActions } from './combat.ts';
import { potionDef } from './registry.ts';
import { reachable } from './map.ts';
import { eventOptions, restOptions } from './rooms.ts';
import { buyRefusal } from './shop.ts';

/**
 * Réponses à un choix : chaque carte seule si une suffit, sinon des groupes de cartes voisines.
 * Toutes sont valables, mais les combinaisons ne sont pas toutes énumérées (il y en aurait trop).
 */
export function choiceActions(pending: PendingChoice): Action[] {
  const uids = pending.options.map((o) => o.uid);
  const out: Action[] = [];
  const answer = (picked: string[]): void => { out.push({ t: 'choose', id: pending.id, uids: picked }); };
  if (pending.min === 0) answer([]);
  for (let size = Math.max(1, pending.min); size <= Math.min(pending.max, uids.length); size++) {
    for (let i = 0; i + size <= uids.length; i++) answer(uids.slice(i, i + size));
  }
  return out;
}

export function legalActions(state: RunState, playerId: string): Action[] {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return [];
  if (state.phase === 'combat') return legalCombatActions(state, playerId);
  if (state.phase === 'victory' || state.phase === 'defeat') return [];

  const out: Action[] = [];
  p.potions.forEach((id, slot) => { if (id) out.push({ t: 'tossPotion', slot }); });
  if (p.pending) return [...choiceActions(p.pending), ...out];
  p.potions.forEach((id, slot) => { if (id && potionDef(id).anytime) out.push({ t: 'potion', slot }); });
  if (p.done) return out;

  if (state.phase === 'map') {
    for (const n of reachable(state.map, state.nodeId)) out.push({ t: 'vote', node: n.id });
    return out;
  }
  p.rewards?.forEach((r, index) => {
    if (r.taken || (r.kind === 'potion' && !p.potions.includes(null))) return;
    if (!r.ids || r.ids.length === 1) out.push({ t: 'takeReward', index });
    else r.ids.forEach((_, pick) => out.push({ t: 'takeReward', index, pick }));
  });
  p.shop?.forEach((item, index) => { if (!buyRefusal(p, item)) out.push({ t: 'buy', index }); });
  if (state.phase === 'rest') for (const option of restOptions(p)) out.push({ t: 'rest', option });
  const options = eventOptions(p);
  for (const option of options) out.push({ t: 'event', option });
  if (options.length === 0) out.push({ t: 'continue' });
  return out;
}
