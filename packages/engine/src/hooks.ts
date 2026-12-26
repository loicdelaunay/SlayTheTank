/**
 * Déclencheurs portés par une unité : tank, artefacts, pouvoirs et cartes en main pour un joueur ; fiche et pouvoirs
 * pour un ennemi. Chaque hook est désigné par une clé stable, seule trace gardée dans l'état :
 * `tank:0`, `<artefact>:0`, `power:3`, `card:<uid>:0`, `def:0`.
 */
import type { Cond, GameEvent, Hook, HookState, RelicInst, RunState, Trigger, Unit } from './types.ts';
import type { Reader } from './combat-read.ts';
import { combatOf, enemyById, runPlayer, tankById, test } from './combat-read.ts';
import { cardBody, CARDS, enemyDef, RELICS, tankDef } from './registry.ts';

/** `hand` : cartes en main seulement ; `gear` : tout le reste. */
export type HookFilter = 'hand' | 'gear';

export function hookKeys(s: RunState, unit: Unit, on: Trigger, only?: HookFilter): string[] {
  const c = combatOf(s);
  const keys: string[] = [];
  const add = (prefix: string, hooks: readonly Hook[] | undefined): void => {
    hooks?.forEach((h, i) => { if (h.on === on) keys.push(`${prefix}:${i}`); });
  };
  const seat = tankById(c, unit.id);
  if (!seat) {
    add('def', enemyDef(unit.def).hooks);
    enemyById(c, unit.id)?.powers?.forEach((p, i) => { if (p.hook.on === on) keys.push(`power:${i}`); });
    return keys;
  }
  if (only !== 'hand') {
    add('tank', tankDef(unit.def).hooks);
    for (const relic of runPlayer(s, seat.playerId)?.relics ?? []) add(relic.id, RELICS[relic.id]?.hooks);
    seat.powers.forEach((p, i) => { if (p.hook.on === on) keys.push(`power:${i}`); });
  }
  // Une carte masquée (main d'un allié dans une vue) n'est pas dans le registre : elle ne déclenche rien ici.
  if (only !== 'gear') for (const card of seat.hand) if (CARDS[card.id]) add(`card:${card.uid}`, cardBody(card).inHand);
  return keys;
}

export interface FoundHook { hook: Hook; source: string; state: HookState; relic?: RelicInst; player?: string }

const fresh = (total = 0): HookState => ({ total, turn: 0, combat: 0 });

/** Retrouve un hook et son suivi. undefined s'il a disparu (carte qui n'est plus en main). */
export function findHook(s: RunState, unit: Unit, key: string): FoundHook | undefined {
  const c = combatOf(s);
  const cut = key.lastIndexOf(':');
  const owner = key.slice(0, cut);
  const index = Number(key.slice(cut + 1));
  const seat = tankById(c, unit.id);
  if (owner === 'power') {
    const power = (seat ?? enemyById(c, unit.id))?.powers?.[index];
    return power && { hook: power.hook, source: power.source, state: power.state };
  }
  if (!seat) {
    const foe = enemyById(c, unit.id);
    const hook = enemyDef(unit.def).hooks?.[index];
    return foe && hook && { hook, source: unit.def, state: (foe.hookState[index] ??= fresh()) };
  }
  let hook: Hook | undefined;
  let source = owner;
  let relic: RelicInst | undefined;
  if (owner === 'tank') { hook = tankDef(unit.def).hooks[index]; source = unit.def; }
  else if (owner.startsWith('card:')) {
    const card = seat.hand.find((h) => h.uid === owner.slice(5));
    if (!card) return undefined;
    hook = cardBody(card).inHand?.[index];
    source = card.id;
  } else {
    relic = runPlayer(s, seat.playerId)?.relics.find((r) => r.id === owner);
    hook = RELICS[owner]?.hooks?.[index];
  }
  if (!hook) return undefined;
  // Le suivi n'est enregistré que s'il sert. « Une fois sur N » reprend le compte affiché sur l'artefact.
  const limited = hook.every !== undefined || hook.perTurn !== undefined || hook.perCombat !== undefined;
  const state = seat.hookState[key] ?? fresh(hook.every !== undefined ? relic?.count : 0);
  if (limited) seat.hookState[key] = state;
  return { hook, source, state, player: seat.playerId, ...(relic ? { relic } : {}) };
}

/** Vérifie condition et limites, met le suivi à jour, signale l'artefact. Vrai si le hook s'active. */
export function claimHook(r: Reader, turn: number, found: FoundHook, ev: GameEvent[]): boolean {
  const { hook, state, relic } = found;
  if (hook.onTurn !== undefined && hook.onTurn !== turn) return false;
  if (hook.if && !test(r, hook.if as Cond)) return false;
  if (hook.perTurn !== undefined && state.turn >= hook.perTurn) return false;
  if (hook.perCombat !== undefined && state.combat >= hook.perCombat) return false;
  state.total++;
  if (hook.every !== undefined) {
    if (relic) relic.count = state.total % hook.every;
    if (state.total % hook.every !== 0) return false;
  }
  state.turn++;
  state.combat++;
  if (relic && found.player) {
    if (hook.perCombat !== undefined && state.combat >= hook.perCombat) relic.used = true;
    ev.push({ e: 'relicTrigger', player: found.player, id: relic.id });
  }
  return true;
}
