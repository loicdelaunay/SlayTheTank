import { create } from 'zustand';
import type { Action, GameEvent, RunView } from '@angle-mort/engine';
import type { AwayVote, ClientMsg, HistoryRun, LobbyState, ServerMsg, SignalId } from '@angle-mort/server/protocol';
import { GameSocket, type SocketStatus } from '../net/socket.ts';

/** Lot d'événements à animer. `after` est la vue qui en résulte. */
export interface Batch { id: number; events: GameEvent[]; after: RunView; by?: string }
export interface Bubble { key: number; from: string; id: SignalId; target?: string }
export interface Hover { card: string | null; target: string | null }
export interface LogLine { key: number; turn: number; ev: GameEvent }

/** Canal vers une partie : le serveur, ou le moteur local du mode démo. */
export interface Transport { attach(code: string): void; send(m: ClientMsg): boolean; close(): void }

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
  result: { run: HistoryRun; unlocked?: number } | null;
  /** Actions envoyées et pas encore confirmées. */
  waiting: number[];
  replaced: boolean;
  /** Dernier refus : l'interface le traduit et l'affiche. */
  refusal: { key: number; code: string } | null;
  lobbyError: string | null;
}

const EMPTY: GameStore = {
  code: null, socket: 'idle', lobby: null, view: null, rev: 0, stage: null, queue: [], votes: [], hovers: {}, bubbles: [], log: [], unitDefs: {},
  result: null, waiting: [], replaced: false, refusal: null, lobbyError: null,
};
export const useGame = create<GameStore>(() => EMPTY);
const { setState: set, getState: get } = useGame;

let nextKey = 1;
let nextSeq = Date.now() % 1e9; // croissant d'une page à l'autre pour le même compte
const MAX_LOG = 400;

const hasCombat = (v: RunView | null): boolean => !!v?.combat;

export function receive(m: ServerMsg): void {
  const s = get();
  switch (m.m) {
    case 'lobby': {
      const restarted = m.lobby.status === 'waiting' && s.lobby?.status !== 'waiting';
      set({ lobby: m.lobby, lobbyError: null, ...(restarted && { view: null, stage: null, queue: [], result: null, votes: [], hovers: {}, log: [] }) });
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
        stage: m.view.combat ? m.view : animate ? s.stage : null,
        queue: fresh ? [] : animate ? [...s.queue, { id: nextKey++, events: m.events, after: m.view, ...(m.by !== undefined && { by: m.by }) }] : s.queue,
        log: [...(newCombat || (fresh && !m.view.combat) ? [] : s.log), ...lines].slice(-MAX_LOG),
        unitDefs: defs,
        ...(m.view.phase !== s.view?.phase && { hovers: {} }),
      });
      break;
    }
    case 'ack': set({ waiting: s.waiting.filter((n) => n !== m.seq) }); break;
    case 'reject': set({ waiting: s.waiting.filter((n) => n !== m.seq), refusal: { key: nextKey++, code: m.code } }); break;
    case 'awayVote': set({ votes: m.votes }); break;
    case 'signal': {
      const key = nextKey++;
      set({ bubbles: [...s.bubbles.filter((b) => b.from !== m.from), { key, from: m.from, id: m.id, ...(m.target !== undefined && { target: m.target }) }] });
      setTimeout(() => set((x) => ({ bubbles: x.bubbles.filter((b) => b.key !== key) })), 4000);
      break;
    }
    case 'hover': set({ hovers: { ...s.hovers, [m.from]: { card: m.card, target: m.target } } }); break;
    case 'result': set({ result: { run: m.run, ...(m.unlocked !== undefined && { unlocked: m.unlocked }) } }); break;
    case 'error': set({ lobbyError: m.code }); break;
    case 'replaced': set({ replaced: true }); transport.close(); break;
    case 'pong': break;
  }
}

/** Créé au premier usage : le mode démo peut le remplacer avant. */
let transport: Transport = lazySocket();
function lazySocket(): Transport {
  let real: GameSocket | null = null;
  const sock = (): GameSocket => (real ??= new GameSocket(receive, (socket) => set({ socket, ...(socket !== 'open' && { waiting: [] }) })));
  return { attach: (c) => sock().attach(c), send: (m) => sock().send(m), close: () => real?.close() };
}
export const setTransport = (t: Transport): void => { transport = t; };

export function attach(code: string): void {
  if (get().code !== code) set({ ...EMPTY, socket: get().socket, code });
  else set({ replaced: false, lobbyError: null });
  transport.attach(code);
}
export function detach(): void {
  transport.close();
  set({ ...EMPTY });
}
export const send = (m: ClientMsg): boolean => transport.send(m);
export function act(action: Action): boolean {
  const seq = ++nextSeq;
  if (!transport.send({ m: 'act', seq, action })) return false;
  set((s) => ({ waiting: [...s.waiting, seq] }));
  return true;
}
/** Un lot est animé (ou passé) : on libère la vue de combat quand il n'en reste plus. */
export function batchDone(id: number): void {
  set((s) => {
    const queue = s.queue.filter((b) => b.id !== id);
    return { queue, ...(queue.length === 0 && !s.view?.combat && { stage: null }) };
  });
}
export const skipAnimations = (): void => set((s) => ({ queue: [], ...(!s.view?.combat && { stage: null }) }));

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
