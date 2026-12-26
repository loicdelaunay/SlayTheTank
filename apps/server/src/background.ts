import type { Logger } from './log.ts';
import { safeError } from './errors.ts';

/** Tâches lancées sans bloquer la réponse (e-mails). On peut attendre leur fin à l'arrêt et dans les tests. */
export class Background {
  #running = new Set<Promise<void>>();
  readonly #log: Logger;
  constructor(log: Logger) {
    this.#log = log;
  }

  run(name: string, fn: () => Promise<void>): void {
    const p: Promise<void> = fn()
      .catch((err: unknown) => this.#log.error({ err: safeError(err), task: name }, 'tâche de fond en échec'))
      .finally(() => this.#running.delete(p));
    this.#running.add(p);
  }

  async idle(): Promise<void> {
    while (this.#running.size) await Promise.all(this.#running);
  }
}
