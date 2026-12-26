import type { FastifyBaseLogger } from 'fastify';

/** Ce que les services attendent d'un journal (celui de Fastify convient). */
export type Logger = Pick<FastifyBaseLogger, 'debug' | 'info' | 'warn' | 'error'>;
