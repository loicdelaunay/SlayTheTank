/**
 * Vue d'un joueur : l'état sans rien qui permette de tricher. Sont retirés la graine, les flux aléatoires et la
 * réserve d'artefacts ; sa pioche est triée ; la main et la pioche des alliés ne montrent que leur taille (leur paquet
 * étant public, l'une trahirait l'autre), et leurs choix en attente sont retirés.
 */
import type { CardInst, CombatPlayer, PendingChoice, PlayerRun, RunState, RunView } from './types.ts';
import { EngineError } from './errors.ts';

export const HIDDEN_CARD = 'hidden';

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** Ordre stable qui ne dépend que du contenu, jamais de la position dans la pile. */
const sorted = (cards: readonly CardInst[]): CardInst[] =>
  [...cards].sort((a, b) => compare(a.id, b.id) || Number(a.up) - Number(b.up) || compare(a.uid, b.uid));
/** Carte face cachée. Son uid ne dit que sa place : le vrai se retrouverait dans le paquet, qui est public. */
const hidden = (_carte: CardInst, i: number): CardInst => ({ uid: `h${i}`, id: HIDDEN_CARD, up: false });

function pendingView({ resume: _interne, ...choice }: PendingChoice): PendingChoice {
  // Les cartes à choisir dans la pioche sont présentées triées, pour ne pas en trahir l'ordre.
  return choice.from === 'draw' ? { ...choice, options: sorted(choice.options) } : choice;
}
function playerView(p: PlayerRun, mine: boolean): PlayerRun {
  const { pending, ...rest } = p;
  return mine && pending ? { ...rest, pending: pendingView(pending) } : rest;
}
const combatPlayerView = (c: CombatPlayer, mine: boolean): CombatPlayer => (mine
  ? { ...c, draw: sorted(c.draw) }
  : {
    ...c, draw: c.draw.map(hidden), hand: c.hand.map(hidden),
    // Le suivi d'un hook de carte en main (« card:<uid>:0 ») nommerait cette carte.
    hookState: Object.fromEntries(Object.entries(c.hookState).filter(([key]) => !key.startsWith('card:'))),
  });

export function viewFor(state: RunState, playerId: string): RunView {
  if (!state.players.some((p) => p.id === playerId)) throw new EngineError('unknown-player');
  const { seed: _graine, rng: _flux, relicPool: _reserve, combat, players, ...open } = state;
  return {
    ...open,
    you: playerId,
    players: players.map((p) => playerView(p, p.id === playerId)),
    ...(combat ? { combat: { ...combat, players: combat.players.map((c) => combatPlayerView(c, c.playerId === playerId)) } } : {}),
  };
}
