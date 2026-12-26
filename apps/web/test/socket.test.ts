import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WS_CLOSE, type ClientMsg, type ServerMsg } from '@angle-mort/server/protocol';
import { GameSocket, PING, type SocketStatus } from '../src/net/socket.ts';

/** Prise réseau factice : on choisit ce qui passe et ce qui se perd. */
class FakeWs {
  static readonly CONNECTING = 0; static readonly OPEN = 1; static readonly CLOSED = 3;
  static all: FakeWs[] = [];
  readyState = 0; sent: ClientMsg[] = [];
  onopen: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null; onclose: ((e: { code: number }) => void) | null = null;
  constructor() { FakeWs.all.push(this); }
  send(s: string): void { this.sent.push(JSON.parse(s) as ClientMsg); }
  close(): void { this.readyState = 3; }
  up(): void { this.readyState = 1; this.onopen?.(); }
  down(code: number): void { this.readyState = 3; this.onclose?.({ code }); }
  says(m: ServerMsg): void { this.onmessage?.({ data: JSON.stringify(m) }); }
}
const last = (): FakeWs => FakeWs.all.at(-1)!;

let status: SocketStatus[] = [], got: ServerMsg[] = [];
let online = (): void => undefined, sock: GameSocket;
beforeEach(() => {
  vi.useFakeTimers();
  FakeWs.all = []; status = []; got = [];
  vi.stubGlobal('WebSocket', FakeWs);
  vi.stubGlobal('location', { protocol: 'https:', host: 'jeu.test' });
  vi.stubGlobal('addEventListener', (name: string, f: () => void) => { if (name === 'online') online = f; });
  vi.stubGlobal('document', { hidden: false, addEventListener: () => undefined });
  sock = new GameSocket((m) => got.push(m), (s) => status.push(s));
  sock.attach('K7PQ4N');
  last().up();
});
afterEach(() => { sock.close(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('connexion de partie', () => {
  it('rouvre en quelques secondes une connexion morte au retour du réseau, et se rattache', () => {
    const dead = last();
    online();
    expect(dead.sent.at(-1)).toEqual({ m: 'ping' });
    vi.advanceTimersByTime(PING.checkMs - 1);
    expect(FakeWs.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWs.all).toHaveLength(2);
    last().up();
    expect(last().sent).toEqual([{ m: 'attach', code: 'K7PQ4N' }]);
    expect(status.at(-1)).toBe('open');
    // Un dernier message de l'ancienne connexion ne compte plus.
    dead.says({ m: 'pong' });
    expect(got).toEqual([]);
  });
  it('garde une connexion qui répond', () => {
    online();
    last().says({ m: 'pong' });
    vi.advanceTimersByTime(PING.checkMs * 2);
    expect(FakeWs.all).toHaveLength(1);
  });
  it('repère seul une connexion muette au battement suivant', () => {
    vi.advanceTimersByTime(PING.everyMs + PING.beatMs);
    expect(FakeWs.all).toHaveLength(2);
  });
  it('raccourcit une vérification déjà lancée, sans renvoyer de ping', () => {
    vi.advanceTimersByTime(PING.everyMs);
    sock.check();
    expect(last().sent.filter((m) => m.m === 'ping')).toHaveLength(1);
    vi.advanceTimersByTime(PING.checkMs);
    expect(FakeWs.all).toHaveLength(2);
  });
  it('tient la pause demandée après trop de messages, même si le réseau ou l’onglet revient', () => {
    last().down(WS_CLOSE.policy);
    expect(status.at(-1)).toBe('busy');
    vi.advanceTimersByTime(2000);
    online(); online();
    sock.attach('K7PQ4N');
    expect(FakeWs.all).toHaveLength(1);
    vi.advanceTimersByTime(PING.longWaitMs * 1.2);
    expect(FakeWs.all).toHaveLength(2);
    last().up();
    expect(last().sent).toEqual([{ m: 'attach', code: 'K7PQ4N' }]);
    // La pause est finie : une simple coupure se rouvre aussitôt que le réseau revient.
    last().down(1006);
    online();
    expect(FakeWs.all).toHaveLength(3);
  });
  it('ne rouvre pas quand la session est tombée, et attend quand le serveur est saturé', () => {
    last().down(WS_CLOSE.tooMany);
    vi.advanceTimersByTime(8000);
    expect(FakeWs.all).toHaveLength(1);
    vi.advanceTimersByTime(PING.longWaitMs);
    expect(FakeWs.all).toHaveLength(2);
    last().up();
    last().down(WS_CLOSE.unauthorized);
    vi.advanceTimersByTime(60_000);
    expect(FakeWs.all).toHaveLength(2);
    expect(status.at(-1)).toBe('denied');
  });
});
