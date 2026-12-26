import type { ErrorCode } from './protocol.ts';

const STATUS: Record<ErrorCode, number> = {
  'bad-request': 400,
  unauthorized: 401,
  forbidden: 403,
  'not-found': 404,
  'rate-limited': 429,
  'server-error': 500,
  'email-taken': 409,
  'name-taken': 409,
  'bad-name': 400,
  'weak-password': 400,
  'bad-credentials': 401,
  'email-unverified': 403,
  'bad-token': 400,
  'no-mail': 503,
  'lobby-full': 409,
  'lobby-started': 409,
  'already-in-lobby': 409,
  'not-host': 403,
  'not-ready': 409,
  'difficulty-locked': 403,
  'run-active': 409,
};

/** Refus attendu, renvoyé tel quel au client (HTTP ou WebSocket). */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryAfterSec: number | undefined;
  constructor(code: ErrorCode, opts: { status?: number; retryAfterSec?: number } = {}) {
    super(code);
    this.name = 'AppError';
    this.code = code;
    this.status = opts.status ?? STATUS[code];
    this.retryAfterSec = opts.retryAfterSec;
  }
}

/** Forme journalisable d'une erreur : ni paramètres SQL, ni valeurs en conflit, ni adresse e-mail. */
export function safeError(err: unknown): { type: string; code?: string; message: string; stack?: string } {
  if (!(err instanceof Error)) return { type: typeof err, message: 'erreur non standard' };
  const code = (err as { code?: unknown }).code;
  const scrub = (s: string) => s.replace(/[^\s@"'<>()]+@[^\s@"'<>()]+/g, '<adresse>');
  return {
    type: err.name,
    ...(typeof code === 'string' ? { code } : {}),
    message: scrub(err.message),
    ...(err.stack ? { stack: scrub(err.stack) } : {}),
  };
}
