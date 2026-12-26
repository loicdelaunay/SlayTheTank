import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAction, createRun, viewFor, type GameEvent, type RunState } from '@angle-mort/engine';
import type { ClientMsg } from '@angle-mort/server/protocol';
import { act, attach, batchDone, detach, onSocket, receive, sendHover, setTransport, SLOW_MS, useGame } from '../src/store/game.ts';

let sent: ClientMsg[] = [], checks = 0;
const run = (): RunState => createRun({ seed: 'store', difficulty: 0, players: [{ id: 'a', name: 'A', tank: 'casemate' }] }).state;
const push = (s: RunState, rev: number, events: GameEvent[] = [], full = false): void => receive({ m: 'state', rev, view: viewFor(s, 'a'), events, ...(full && { full }) });

beforeEach(() => {
  sent = []; checks = 0;
  setTransport({ attach: (code) => { sent.push({ m: 'attach', code }); }, send: (m) => { sent.push(m); return true; }, close: () => undefined, check: () => { checks++; } });
  detach();
  attach('K7PQ4N');
});

describe('réception des états', () => {
  it('redemande tout si une révision manque, et ignore les anciennes', () => {
    const s = run();
    push(s, 4, [], true);
    push(s, 6);
    expect(sent.at(-1)).toEqual({ m: 'sync' });
    expect(useGame.getState().rev).toBe(4);
    sent = [];
    push(s, 3);
    expect(sent).toEqual([]);
    push(s, 5);
    expect(useGame.getState().rev).toBe(5);
  });
  it('n’anime rien après une reconnexion, mais anime un combat qui commence', () => {
    const s = run(), r = applyAction(s, 'a', { t: 'vote', node: s.map.nodes.find((n) => n.floor === 1)!.id });
    push(s, 1, [], true);
    push(r.state, 2, r.events);
    expect(useGame.getState().queue).toHaveLength(1);
    push(r.state, 9, r.events, true);
    expect(useGame.getState().queue).toHaveLength(0);
    expect(useGame.getState().stage?.combat).toBeDefined();
  });
  it('garde le terrain affiché jusqu’à la dernière animation, sans retarder l’état réel', () => {
    const s = run(), r = applyAction(s, 'a', { t: 'vote', node: s.map.nodes.find((n) => n.floor === 1)!.id });
    push(r.state, 1, [], true);
    const { combat: _combat, ...rest } = structuredClone(r.state);
    push({ ...rest, phase: 'reward' } as RunState, 2, [{ e: 'combatEnd', won: true }]);
    const g = useGame.getState();
    expect(g.view?.phase).toBe('reward');
    expect(g.stage?.combat).toBeDefined();
    batchDone(g.queue[0]!.id);
    expect(useGame.getState().stage).toBeNull();
  });
});

describe('actions', () => {
  it('suit les actions en attente jusqu’à l’accusé ou au refus', () => {
    act({ t: 'ready', on: true }); act({ t: 'ready', on: false });
    const [a = 0, b = 0] = sent.flatMap((m) => (m.m === 'act' ? [m.seq] : []));
    expect(b).toBeGreaterThan(a);
    receive({ m: 'ack', seq: a });
    receive({ m: 'reject', seq: b, code: 'no-energy' });
    expect(useGame.getState().waiting).toEqual([]);
    expect(useGame.getState().refusal?.code).toBe('no-energy');
  });
  it('prévient quand une action reste sans réponse, et vérifie la connexion', () => {
    vi.useFakeTimers();
    act({ t: 'ready', on: true });
    vi.advanceTimersByTime(SLOW_MS - 1);
    expect(useGame.getState().slow).toBe(false);
    vi.advanceTimersByTime(1);
    expect(useGame.getState().slow).toBe(true);
    expect(checks).toBe(1);
    receive({ m: 'ack', seq: useGame.getState().waiting[0]! });
    expect(useGame.getState().slow).toBe(false);
    vi.advanceTimersByTime(SLOW_MS * 2);
    expect(checks).toBe(1);
    vi.useRealTimers();
  });
  it('dit qu’une action a pu se perdre, une fois la partie revenue', () => {
    act({ t: 'ready', on: true });
    onSocket('lost');
    expect(useGame.getState()).toMatchObject({ waiting: [], dropped: true, refusal: null });
    onSocket('open');
    push(run(), 7, [], true);
    expect(useGame.getState().refusal?.code).toBe('lost-action');
    expect(useGame.getState().dropped).toBe(false);
  });
  it('refuse tout de suite une action quand la connexion est coupée', () => {
    setTransport({ attach: () => undefined, send: () => false, close: () => undefined });
    expect(act({ t: 'ready', on: true })).toBe(false);
    expect(useGame.getState().refusal?.code).toBe('network');
  });
  it('n’envoie pas la carte envisagée quand on joue seul', () => {
    push(run(), 1, [], true);
    sent = [];
    sendHover('c1', 'e:1');
    expect(sent).toEqual([]);
  });
});
