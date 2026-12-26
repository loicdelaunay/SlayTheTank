import { AppError } from '../errors.ts';

interface Rule {
  max: number;
  windowMs: number;
}

/**
 * Compteurs par clé (compte, adresse, IP) en fenêtre fixe, en mémoire : le serveur est seul à tourner.
 * Sert aux limites que @fastify/rate-limit ne couvre pas : par compte, sur les échecs seulement, et WebSocket.
 */
export class Limiter {
  #hits = new Map<string, { n: number; resetAt: number }>();
  readonly #scale: number;
  constructor(scale = 1) {
    this.#scale = scale;
  }

  /** Compte un passage et lève `rate-limited` au-delà du maximum. */
  hit(key: string, rule: Rule): void {
    if (!this.allow(key, rule)) throw new AppError('rate-limited', { retryAfterSec: this.#retryAfter(key) });
  }

  /** Comme `hit`, mais renvoie faux au lieu de lever. */
  allow(key: string, rule: Rule): boolean {
    const now = Date.now();
    let e = this.#hits.get(key);
    if (!e || e.resetAt <= now) this.#hits.set(key, (e = { n: 0, resetAt: now + rule.windowMs }));
    e.n++;
    return e.n <= rule.max * this.#scale;
  }

  /** Le maximum est-il déjà atteint ? Ne compte rien. */
  reached(key: string, rule: Rule): boolean {
    const e = this.#hits.get(key);
    return !!e && e.resetAt > Date.now() && e.n >= rule.max * this.#scale;
  }

  clear(key: string): void {
    this.#hits.delete(key);
  }

  /** Oublie les fenêtres terminées. */
  sweep(): void {
    const now = Date.now();
    for (const [k, e] of this.#hits) if (e.resetAt <= now) this.#hits.delete(k);
  }

  #retryAfter(key: string): number {
    return Math.max(1, Math.ceil(((this.#hits.get(key)?.resetAt ?? 0) - Date.now()) / 1000));
  }
}
