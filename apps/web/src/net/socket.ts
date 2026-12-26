import type { ClientMsg, ServerMsg } from '@angle-mort/server/protocol';

export type SocketStatus = 'idle' | 'connecting' | 'open' | 'lost';

/**
 * WebSocket de partie : reconnexion automatique avec délai croissant, battement régulier,
 * et ré-attachement au salon à chaque ouverture.
 */
export class GameSocket {
  private ws: WebSocket | null = null;
  private code: string | null = null;
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private beat: ReturnType<typeof setInterval> | undefined;
  private lastSeen = 0;
  private readonly onMessage: (m: ServerMsg) => void;
  private readonly onStatus: (s: SocketStatus) => void;

  constructor(onMessage: (m: ServerMsg) => void, onStatus: (s: SocketStatus) => void) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    // Au retour d'un téléphone en veille, on n'attend pas le prochain battement.
    addEventListener('online', () => this.retryNow());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.retryNow(); });
  }

  attach(code: string): void {
    this.code = code;
    if (this.ws?.readyState === WebSocket.OPEN) this.send({ m: 'attach', code });
    else if (!this.ws) this.open();
  }
  /** Quitte le flux sans rien demander au serveur. */
  close(): void {
    this.code = null;
    this.stop();
    this.onStatus('idle');
  }
  send(m: ClientMsg): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(m));
    return true;
  }
  retryNow(): void {
    if (!this.code) return;
    if (this.ws?.readyState === WebSocket.OPEN) { this.send({ m: 'ping' }); return; }
    if (this.ws?.readyState === WebSocket.CONNECTING) return;
    this.tries = 0;
    this.stop();
    this.open();
  }

  private open(): void {
    clearTimeout(this.timer);
    this.onStatus(this.tries ? 'lost' : 'connecting');
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0;
      this.lastSeen = performance.now();
      this.onStatus('open');
      if (this.code) this.send({ m: 'attach', code: this.code });
      this.beat = setInterval(() => {
        if (performance.now() - this.lastSeen > 45_000) ws.close();
        else this.send({ m: 'ping' });
      }, 15_000);
    };
    ws.onmessage = (ev) => {
      this.lastSeen = performance.now();
      let m: ServerMsg;
      try { m = JSON.parse(String(ev.data)) as ServerMsg; } catch { return; }
      this.onMessage(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      clearInterval(this.beat);
      this.ws = null;
      if (!this.code) return;
      this.onStatus('lost');
      const wait = Math.min(8000, 400 * 2 ** this.tries++) * (0.8 + Math.random() * 0.4);
      this.timer = setTimeout(() => this.open(), wait);
    };
  }
  private stop(): void {
    clearTimeout(this.timer);
    clearInterval(this.beat);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}
