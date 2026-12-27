import { create } from 'zustand';
import type { Action, GameEvent, RunView } from '@angle-mort/engine';
import type { AwayVote, ClientMsg, HistoryRun, LobbyState, RunProgress, ServerMsg, SignalId } from '@angle-mort/server/protocol';
import { clearCursors, putCursor } from './cursors.ts';
import { GameSocket, type SocketStatus } from '../net/socket.ts';

/** Lot d'événements à animer. `after` est la vue qui en résulte. */
export interface Batch { id: number; events: GameEvent[]; after: RunView; by?: string }
export interface Bubble { key: number; from: string; id: SignalId; target?: string }
export interface Hover { card: string | null; target: string | null }
export interface LogLine { key: number; turn: number; ev: GameEvent }

/** Canal vers une partie : le serveur, ou le moteur local du mode démo. */
export interface Transport {
  attach(code: string): void; send(m: ClientMsg): boolean; close(): void;
  /** Demande un signe de vie au serveur ; sans réponse, la connexion est rouverte. */
  check?(): void;
}

interface GameStore {
  code: string | null;
  socket: SocketStatus;
  lobby: LobbyState | null;
  /** État qui fait foi. */
  view: RunView | null;
  rev: number;
  /** Dernière vue de combat, montrée jusqu'à la fin des animations. */
  stage: RunView | null;
  queue: Batch[];
  votes: AwayVote[];
  hovers: Record<string, Hover>;
  bubbles: Bubble[];
  log: LogLine[];
  /** Noms des unités vues dans ce combat (les invoqués et détruits compris). */
  unitDefs: Record<string, string>;
  result: { run: HistoryRun; unlocked?: number; progress?: RunProgress } | null;
  /** Le joueur a demandé à rejouer : son bilan se ferme dès que le salon rouvre. Sinon il reste lu jusqu'au bout, même si un allié est plus pressé. */
  again: boolean;
  /** Actions envoyées et pas encore confirmées. */
  waiting: number[];
  /** Une action attend sa confirmation depuis trop longtemps. */
  slow: boolean;
  /** La connexion est tombée pendant une action : on ne sait pas si elle est passée. */
  dropped: boolean;
  replaced: boolean;
  /** Dernier refus : l'interface le traduit et l'affiche. */
  refusal: { key: number; code: string } | null;
  lobbyError: string | null;
}

const EMPTY: GameStore = {
  code: null, socket: 'idle', lobby: null, view: null, rev: 0, stage: null, queue: [], votes: [], hovers: {}, bubbles: [], log: [], unitDefs: {},
  result: null, again: false, waiting: [], slow: false, dropped: false, replaced: false, refusal: null, lobbyError: null,
};
export const useGame = create<GameStore>(() => EMPTY);
const { setState: set, getState: get } = useGame;

let nextKey = 1;
let nextSeq = Date.now() % 1e9; // croissant d'une page à l'autre pour le même compte
const MAX_LOG = 400;

/** Délai sans confirmation au-delà duquel on prévient le joueur et on vérifie la connexion. */
export const SLOW_MS = 4000;
let slowTimer: ReturnType<typeof setTimeout> | undefined;
function setWaiting(waiting: number[]): void {
  clearTimeout(slowTimer);
  set({ waiting, ...(waiting.length === 0 && { slow: false }) });
  if (waiting.length > 0) slowTimer = setTimeout(() => { if (get().waiting.length > 0) { set({ slow: true }); transport.check?.(); } }, SLOW_MS);
}
const refuse = (code: string): void => set({ refusal: { key: nextKey++, code } });
/** Connexion coupée : les actions en attente n'auront plus de réponse. */
export function onSocket(socket: SocketStatus): void {
  const lost = socket !== 'open' && get().waiting.length > 0;
  set({ socket, ...(lost && { dropped: true }) });
  if (lost) setWaiting([]);
}

const hasCombat = (v: RunView | null): boolean => !!v?.combat;
/** Un combat est en cours. Après une défaite, `combat` reste dans la vue : seule la phase fait foi. */
export const fighting = (v: RunView | null): boolean => !!v?.combat && v.phase === 'combat';

export function receive(m: ServerMsg): void {
  const s = get();
  switch (m.m) {
    case 'lobby': {
      const restarted = m.lobby.status === 'waiting' && s.lobby?.status !== 'waiting';
      const closes = (restarted && s.again) || (m.lobby.status === 'playing' && s.lobby?.status === 'waiting');
      set({ lobby: m.lobby, lobbyError: null, ...(restarted && { view: null, stage: null, queue: [], again: false, votes: [], hovers: {}, log: [] }), ...(closes && { result: null }) });
      break;
    }
    case 'state': {
      if (!m.full && s.view && m.rev !== s.rev + 1) {
        if (m.rev > s.rev) transport.send({ m: 'sync' });
        return;
      }
      const fresh = m.full || !s.view;
      const newCombat = !!m.view.combat && (!hasCombat(s.view) || s.view?.nodeId !== m.view.nodeId);
      const animate = !fresh && m.events.length > 0 && (hasCombat(s.view) || !!m.view.combat);
      const defs = { ...(newCombat ? {} : s.unitDefs) };
      for (const e of m.view.combat?.enemies ?? []) defs[e.id] = e.def;
      const turn = m.view.combat?.turn ?? s.view?.combat?.turn ?? 0;
      const lines = m.view.combat || hasCombat(s.view) ? m.events.map((ev): LogLine => ({ key: nextKey++, turn: ev.e === 'turnStart' ? ev.turn : turn, ev })) : [];
      set({
        view: m.view, rev: m.rev,
        stage: fighting(m.view) ? m.view : animate ? s.stage : null,
        queue: fresh ? [] : animate ? [...s.queue, { id: nextKey++, events: m.events, after: m.view, ...(m.by !== undefined && { by: m.by }) }] : s.queue,
        log: [...(newCombat || (fresh && !m.view.combat) ? [] : s.log), ...lines].slice(-MAX_LOG),
        unitDefs: defs,
        ...(m.view.phase !== s.view?.phase && { hovers: {} }),
      });
      if (m.full && s.dropped) { set({ dropped: false }); refuse('lost-action'); }
      break;
    }
    case 'ack': setWaiting(s.waiting.filter((n) => n !== m.seq)); break;
    case 'reject': setWaiting(s.waiting.filter((n) => n !== m.seq)); refuse(m.code); break;
    case 'awayVote': set({ votes: m.votes }); break;
    case 'signal': {
      const key = nextKey++;
      set({ bubbles: [...s.bubbles.filter((b) => b.from !== m.from), { key, from: m.from, id: m.id, ...(m.target !== undefined && { target: m.target }) }] });
      setTimeout(() => set((x) => ({ bubbles: x.bubbles.filter((b) => b.key !== key) })), 4000);
      break;
    }
    case 'hover': set({ hovers: { ...s.hovers, [m.from]: { card: m.card, target: m.target } } }); break;
    case 'cursor': putCursor(m.from, m.at); break;
    case 'result': set({ result: { run: m.run, ...(m.unlocked !== undefined && { unlocked: m.unlocked }), ...(m.progress && { progress: m.progress }) } }); break;
    case 'error': set({ lobbyError: m.code }); break;
    case 'replaced': set({ replaced: true }); transport.close(); break;
    case 'pong': break;
  }
}

/** Créé au premier usage : le mode démo peut le remplacer avant. */
let transport: Transport = lazySocket();
function lazySocket(): Transport {
  let real: GameSocket | null = null;
  const sock = (): GameSocket => (real ??= new GameSocket(receive, onSocket));
  return { attach: (c) => sock().attach(c), send: (m) => sock().send(m), close: () => real?.close(), check: () => real?.check() };
}
export const setTransport = (t: Transport): void => { transport = t; };

export function attach(code: string): void {
  if (get().code !== code) set({ ...EMPTY, socket: get().socket, code });
  else set({ replaced: false, lobbyError: null });
  transport.attach(code);
}
export function detach(): void {
  clearCursors();
  clearTimeout(slowTimer);
  transport.close();
  set({ ...EMPTY });
}
export const send = (m: ClientMsg): boolean => transport.send(m);
/** « Rejouer ensemble » : rouvre le salon, ou y entre si un allié l'a déjà rouvert. */
export function playAgain(): void {
  if (get().lobby?.status === 'waiting') set({ result: null });
  else if (transport.send({ m: 'lobby', op: 'again' })) set({ again: true });
}
export function act(action: Action): boolean {
  const seq = ++nextSeq;
  if (!transport.send({ m: 'act', seq, action })) { refuse('network'); return false; }
  setWaiting([...get().waiting, seq]);
  return true;
}
/** Un lot est animé (ou passé) : on libère la vue de combat quand il n'en reste plus. */
export function batchDone(id: number): void {
  set((s) => {
    const queue = s.queue.filter((b) => b.id !== id);
    return { queue, ...(queue.length === 0 && !fighting(s.view) && { stage: null }) };
  });
}
export const skipAnimations = (): void => set((s) => ({ queue: [], ...(!fighting(s.view) && { stage: null }) }));

let hoverTimer: ReturnType<typeof setTimeout> | undefined;
let lastHover = '';
/** Montre aux alliés la carte envisagée, au plus toutes les 120 ms. Inutile seul. */
export function sendHover(card: string | null, target: string | null): void {
  if ((get().view?.players.length ?? 1) < 2) return;
  const key = `${card}|${target}`;
  if (key === lastHover) return;
  lastHover = key;
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => transport.send({ m: 'hover', card, target }), 120);
}
