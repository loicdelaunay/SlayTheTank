import type { EngineErrorCode } from './types.ts';

/** Action refusée : l'état n'est pas modifié (applyAction travaille sur une copie). */
export class EngineError extends Error {
  readonly code: EngineErrorCode;
  constructor(code: EngineErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'EngineError';
    this.code = code;
  }
}
