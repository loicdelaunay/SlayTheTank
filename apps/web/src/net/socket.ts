import { url } from '../base.ts';
import { WS_CLOSE, type ClientMsg, type ServerMsg } from '@angle-mort/server/protocol';

/** `denied` : la session est tombée, rouvrir ne servirait à rien. `busy` : le serveur demande une pause avant de rouvrir. */
export type SocketStatus = 'idle' | 'connecting' | 'open' | 'lost' | 'busy' | 'denied';

/** Battement régulier, et délais laissés au serveur pour y répondre. */
export const PING = { everyMs: 15_000, beatMs: 8000, checkMs: 3000, longWaitMs: 15_000 } as const;

/**
 * WebSocket de partie : reconnexion automatique avec délai croissant, battement régulier,
 * et ré-attachement au salon à chaque ouverture.
 */
export class GameSocket {
  private ws: WebSocket | null = null;
  private code: string | null = null;
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Pas de nouvelle ouverture avant cet instant, même si le joueur ou le réseau revient. */
  private notBefore = 0;
  private beat: ReturnType<typeof setInterval> | undefined;
  /** Vérification en cours : sans aucune réponse à `at`, la connexion est tenue pour morte. */
  private probe: { at: number; timer: ReturnType<typeof setTimeout> } | null = null;
  private readonly onMessage: (m: ServerMsg) => void;
  private readonly onStatus: (s: SocketStatus) => void;

  constructor(onMessage: (m: ServerMsg) => void, onStatus: (s: SocketStatus) => void) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    // Au retour d'un téléphone en veille ou d'un changement de réseau, on n'attend pas le prochain battement.
    addEventListener('online', () => this.retryNow());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.retryNow(); });
  }

  attach(code: string): void {
    this.code = code;
    if (this.ws?.readyState === WebSocket.OPEN) this.send({ m: 'attach', code });
    else if (!this.ws && !this.holding()) this.open();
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
  /**
   * Une connexion coupée sans prévenir (Wi-Fi vers 4G, veille) reste « ouverte » et avale tout. On demande donc
   * une réponse : si rien n'arrive dans le délai, on rouvre.
   */
  check(within: number = PING.checkMs): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const at = performance.now() + within;
    if (this.probe) {
      if (this.probe.at <= at) return;
      clearTimeout(this.probe.timer);
    } else this.send({ m: 'ping' });
    this.probe = { at, timer: setTimeout(() => this.reopen(), within) };
  }
  retryNow(): void {
    if (!this.code || this.holding()) return;
    if (this.ws?.readyState === WebSocket.OPEN) this.check();
    else if (this.ws?.readyState !== WebSocket.CONNECTING) this.reopen();
  }

  /** Vrai pendant la pause demandée par le serveur ; l'ouverture est alors prévue pour la fin de la pause. */
  private holding(): boolean {
    const left = this.notBefore - performance.now();
    if (left <= 0) return false;
    this.onStatus('busy');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.open(), left);
    return true;
  }
  private reopen(): void {
    if (!this.code) return;
    this.stop();
    this.tries = 0;
    this.open();
  }
  private open(): void {
    clearTimeout(this.timer);
    this.onStatus(this.tries ? 'lost' : 'connecting');
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${url('/ws')}`);
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.tries = 0;
      this.onStatus('open');
      if (this.code) this.send({ m: 'attach', code: this.code });
      this.beat = setInterval(() => this.check(PING.beatMs), PING.everyMs);
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return; // dernier souffle d'une connexion déjà remplacée
      this.settle();
      let m: ServerMsg;
      try { m = JSON.parse(String(ev.data)) as ServerMsg; } catch { return; }
      this.onMessage(m);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      clearInterval(this.beat);
      this.settle();
      this.ws = null;
      if (!this.code) return;
      if (ev.code === WS_CLOSE.unauthorized) { this.code = null; this.onStatus('denied'); return; }
      const busy = ev.code === WS_CLOSE.tooMany || ev.code === WS_CLOSE.policy;
      this.onStatus(busy ? 'busy' : 'lost');
      const wait = (busy ? PING.longWaitMs : Math.min(8000, 400 * 2 ** this.tries)) * (0.8 + Math.random() * 0.4);
      this.tries++;
      if (busy) this.notBefore = performance.now() + wait;
      this.timer = setTimeout(() => this.open(), wait);
    };
  }
  private settle(): void {
    if (this.probe) clearTimeout(this.probe.timer);
    this.probe = null;
  }
  private stop(): void {
    clearTimeout(this.timer);
    clearInterval(this.beat);
    this.settle();
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}
