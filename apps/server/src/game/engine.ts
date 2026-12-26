import type { Action, ApplyResult, CardInst, GameEvent, RunState, RunView, TankId } from '@angle-mort/engine';

/** Ce que le serveur utilise du moteur. Injectable : les tests des salons tournent avec un moteur minimal. */
export interface GameEngine {
  /** `locked` : cartes et artefacts que ce joueur n'a pas encore débloqués, jamais proposés. */
  createRun(o: { seed: string; difficulty: number; players: { id: string; name: string; tank: TankId; locked?: readonly string[] }[] }): ApplyResult;
  applyAction(state: RunState, playerId: string, action: Action): ApplyResult;
  forceReady(state: RunState, playerId: string): ApplyResult;
  removePlayer(state: RunState, playerId: string): ApplyResult;
  viewFor(state: RunState, playerId: string): RunView;
}

export const TANK_IDS = ['casemate', 'billard', 'rempart', 'demonteur'] as const satisfies readonly TankId[];
export const MAX_DIFFICULTY = 10;

/** Code d'un refus normal du moteur (EngineError), null pour une vraie panne. */
export function engineErrorCode(err: unknown): string | null {
  if (!(err instanceof Error) || err.name !== 'EngineError') return null;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

export const isOver = (s: RunState): boolean => s.phase === 'victory' || s.phase === 'defeat';

/** La partie attend-elle encore quelque chose de ce joueur ? */
export function isAwaited(s: RunState, playerId: string): boolean {
  const p = s.players.find((x) => x.id === playerId);
  if (!p || isOver(s)) return false;
  if (p.pending) return true;
  if (s.phase === 'map') return !p.vote;
  if (s.phase === 'combat') {
    const c = s.combat?.players.find((x) => x.playerId === playerId);
    return !!c && c.unit.alive && !c.ready;
  }
  return !p.done;
}

/** Sans l'uid, qui retrouverait la carte dans le paquet ou la défausse de l'allié, tous deux publics. */
const FACE_DOWN: CardInst = { uid: 'hidden', id: 'hidden', up: false };

/**
 * Événements montrés à un joueur. Tout est public à la table, sauf une carte qui rejoint la main ou la
 * pioche d'un allié : comme dans les vues, elle reste face cachée.
 */
export function eventsFor(events: GameEvent[], playerId: string): GameEvent[] {
  return events.map((ev) =>
    ev.e === 'cardAdded' && ev.player !== playerId && (ev.where === 'hand' || ev.where === 'draw') ? { ...ev, card: FACE_DOWN } : ev,
  );
}

/** Vue envoyée à un joueur : ce que ses alliés n'ont pas encore débloqué ne regarde qu'eux. */
export function viewOf(engine: GameEngine, state: RunState, playerId: string): RunView {
  const view = engine.viewFor(state, playerId);
  return { ...view, players: view.players.map(({ locked, ...p }) => (locked && p.id === playerId ? { ...p, locked } : p)) };
}

export interface Seen {
  card: Set<string>;
  relic: Set<string>;
  enemy: Set<string>;
  potion: Set<string>;
}
export type SeenKind = keyof Seen;

/** Ajoute à `seen` tout ce que ce joueur a sous les yeux ; renvoie les nouveautés (pour la collection). */
export function discover(s: RunState, playerId: string, seen: Seen): { kind: SeenKind; id: string }[] {
  const fresh: { kind: SeenKind; id: string }[] = [];
  const add = (kind: SeenKind, id: string | null | undefined): void => {
    if (!id || id === 'hidden' || seen[kind].has(id)) return;
    seen[kind].add(id);
    fresh.push({ kind, id });
  };
  const p = s.players.find((x) => x.id === playerId);
  if (!p) return fresh;
  for (const c of p.deck) add('card', c.id);
  for (const c of p.pending?.options ?? []) add('card', c.id);
  for (const r of p.relics) add('relic', r.id);
  for (const id of p.potions) add('potion', id);
  for (const r of p.rewards ?? []) {
    const kind = r.kind === 'card' ? 'card' : r.kind === 'potion' ? 'potion' : r.kind === 'scrap' ? null : 'relic';
    if (kind) for (const id of r.ids ?? []) add(kind, id);
  }
  for (const i of p.shop ?? []) if (i.kind !== 'remove') add(i.kind, i.id);
  const c = s.combat?.players.find((x) => x.playerId === playerId);
  for (const pile of c ? [c.hand, c.discard, c.exhaust] : []) for (const card of pile) add('card', card.id);
  for (const e of s.combat?.enemies ?? []) add('enemy', e.def);
  return fresh;
}
